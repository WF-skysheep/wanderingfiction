'use strict';

// 练笔工坊 + 墨滴权益体系路由模块。
// 约定：所有写积分 / 解锁 / 置顶 / 赠礼均在 db.transaction(...).immediate() 内原子完成；
// 所有业务路由使用 requireAuth / requireAdmin；远程 AI 失败一律 503，不扣次数、不发假墨滴。

const { createHash } = require('node:crypto');
const { v4: uuidv4, v5: uuidv5 } = require('uuid');
const {
  DAILY_PROMPT_SLOTS,
  MAX_PRACTICE_ATTEMPTS_PER_PROMPT,
  MIN_PRACTICE_EFFECTIVE_CHARS,
  MAX_PRACTICE_EFFECTIVE_CHARS,
  MAX_PRACTICE_RAW_CHARS,
  MAX_PRACTICE_INSPIRATION_LENGTH,
  DEFAULT_MAX_DAILY_PRACTICE_GRADES,
  DEFAULT_MAX_DAILY_CUSTOM_PROMPTS,
  PROJECT_BOOST_COOLDOWN_HOURS,
  MAX_DAILY_GIFT_INK_TO_SAME_AUTHOR,
  MAX_GIFT_MESSAGE_LENGTH,
  BUILTIN_THEMES,
  THEME_PERKS,
  TITLE_PERKS,
  NAMECARD_PERKS,
  BOOST_TIERS,
  GIFT_CATALOG,
  PRACTICE_GENRE_LABELS,
  PRACTICE_SKILL_LABELS,
  PRACTICE_DIFFICULTY_LABELS,
  PRACTICE_DIFFICULTY_MULTIPLIERS,
  gradeFromScore,
  computePracticeInk,
  findPerk,
  findBoostTier,
  findGift,
  describeTitlePerk,
  describeNamecardPerk,
  giftReturnInk,
  isValidPracticeGenre,
  isValidPracticeSkill,
  isValidPracticeDifficulty,
  resolveDailyPromptPlan,
  practiceCatalogPayload,
} = require('../practice-catalog');
const {
  MAX_CONTINUATION_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  nowIso,
  beijingDateKey,
  beijingEpochMs,
  formatBeijingTime,
  fail,
  asyncHandler,
  parseInteger,
  countEffectiveChars,
  checkMaxLength,
} = require('../wf-shared');

// 站内时间统一为北京时间字符串，SQL 侧用同一口径比较置顶是否生效。
const ACTIVE_BOOST_CONDITION = "b.revoked_at IS NULL AND b.expires_at > datetime('now', '+8 hours')";
const AI_PROMPT_UNAVAILABLE = 'AI 出题服务暂时繁忙，请稍后重试';
const AI_GRADE_UNAVAILABLE = 'AI 批改服务暂时繁忙，已为你保留草稿，请稍后重试';

function aiErrorMessage(error, fallback) {
  return error && error.name === 'PracticeAIUnavailableError' && error.message
    ? String(error.message)
    : fallback;
}

function roundOneDecimal(value) {
  return Math.round(Number(value || 0) * 10) / 10;
}

function parseJsonArray(value) {
  try {
    const parsed = JSON.parse(String(value || '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------
// 墨滴账户
// ------------------------------------------------------------------
function getInkAccount(db, userId) {
  const row = db
    .prepare('SELECT balance, total_earned, total_spent FROM ink_accounts WHERE user_id = ?')
    .get(userId);
  return {
    balance: Number(row?.balance || 0),
    totalEarned: Number(row?.total_earned || 0),
    totalSpent: Number(row?.total_spent || 0),
  };
}

function getInkBalance(db, userId) {
  return getInkAccount(db, userId).balance;
}

function insertLedger(db, { userId, delta, balanceAfter, kind, refType = '', refId = '', note = '', createdAt }) {
  db.prepare(
    'INSERT INTO ink_ledger (id, user_id, delta, balance_after, kind, ref_type, ref_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(uuidv4(), userId, delta, balanceAfter, kind, refType, refId, note, createdAt);
}

function creditInk(db, { userId, amount, kind, refType, refId, note, createdAt }) {
  const delta = Math.max(0, Math.trunc(Number(amount) || 0));
  db.prepare(
    'INSERT INTO ink_accounts (user_id, balance, total_earned, total_spent, updated_at) VALUES (?, ?, ?, 0, ?) ' +
    'ON CONFLICT(user_id) DO UPDATE SET balance = balance + excluded.balance, ' +
    'total_earned = total_earned + excluded.total_earned, updated_at = excluded.updated_at'
  ).run(userId, delta, delta, createdAt);
  const balance = getInkBalance(db, userId);
  insertLedger(db, { userId, delta, balanceAfter: balance, kind, refType, refId, note, createdAt });
  return balance;
}

// 余额不足时返回 null，由调用方在事务内决定如何拒绝。
function debitInk(db, { userId, amount, kind, refType, refId, note, createdAt }) {
  const cost = Math.max(0, Math.trunc(Number(amount) || 0));
  const current = getInkBalance(db, userId);
  if (current < cost) return null;
  db.prepare(
    'UPDATE ink_accounts SET balance = balance - ?, total_spent = total_spent + ?, updated_at = ? WHERE user_id = ?'
  ).run(cost, cost, createdAt, userId);
  const balanceAfter = current - cost;
  insertLedger(db, { userId, delta: -cost, balanceAfter, kind, refType, refId, note, createdAt });
  return balanceAfter;
}

function mapLedgerRow(row) {
  return {
    id: row.id,
    delta: Number(row.delta || 0),
    balanceAfter: Number(row.balance_after || 0),
    kind: row.kind,
    refType: row.ref_type || '',
    refId: row.ref_id || '',
    note: row.note || '',
    createdAt: row.created_at,
  };
}

// ------------------------------------------------------------------
// 权益与装扮
// ------------------------------------------------------------------
function getUnlockedPerkKeys(db, userId) {
  return db
    .prepare('SELECT perk_key FROM user_unlocked_perks WHERE user_id = ? ORDER BY unlocked_at ASC, rowid ASC')
    .all(userId)
    .map((row) => row.perk_key);
}

function getUserPreferences(db, userId) {
  const profile = db
    .prepare('SELECT equipped_practice_title_key, equipped_namecard_key, active_theme_key FROM creator_profiles WHERE user_id = ?')
    .get(userId) || {};
  const unlockedRows = db
    .prepare('SELECT perk_key, perk_type FROM user_unlocked_perks WHERE user_id = ?')
    .all(userId);
  const unlockedSet = new Set(unlockedRows.map((row) => row.perk_key));
  const unlockedThemes = unlockedRows
    .filter((row) => row.perk_type === 'theme')
    .map((row) => row.perk_key);

  const rawTitle = String(profile.equipped_practice_title_key || '').trim();
  const titleKey = unlockedSet.has(rawTitle) && describeTitlePerk(rawTitle) ? rawTitle : '';
  const rawCard = String(profile.equipped_namecard_key || '').trim();
  const cardKey = unlockedSet.has(rawCard) && describeNamecardPerk(rawCard) ? rawCard : '';

  const rawTheme = String(profile.active_theme_key || '').trim();
  let activeTheme = '';
  if (BUILTIN_THEMES.includes(rawTheme)) {
    activeTheme = rawTheme;
  } else if (unlockedSet.has(rawTheme)) {
    const perk = findPerk(rawTheme);
    if (perk && perk.perkType === 'theme') activeTheme = rawTheme;
  }

  return {
    activeTheme,
    equippedPracticeTitleKey: titleKey,
    equippedPracticeTitle: titleKey ? describeTitlePerk(titleKey) : null,
    equippedNamecardKey: cardKey,
    equippedNamecard: cardKey ? describeNamecardPerk(cardKey) : null,
    unlockedThemes,
  };
}

// 社区作者卡 / 创作者列表的增量字段（批量查询，避免 N+1）。
function getCreatorPerkFields(db, userIds) {
  const ids = Array.from(new Set((userIds || []).filter(Boolean)));
  const result = new Map();
  for (const id of ids) {
    result.set(id, {
      equippedPracticeTitle: null,
      equippedNamecard: null,
      receivedGiftsCount: 0,
      receivedGiftsInk: 0,
    });
  }
  if (!ids.length) return result;
  const placeholders = ids.map(() => '?').join(', ');
  const profiles = db
    .prepare(
      'SELECT user_id, equipped_practice_title_key, equipped_namecard_key FROM creator_profiles WHERE user_id IN (' + placeholders + ')'
    )
    .all(...ids);
  const unlocked = db
    .prepare('SELECT user_id, perk_key, perk_type FROM user_unlocked_perks WHERE user_id IN (' + placeholders + ')')
    .all(...ids);
  const unlockedByUser = new Map();
  for (const row of unlocked) {
    if (!unlockedByUser.has(row.user_id)) unlockedByUser.set(row.user_id, new Set());
    unlockedByUser.get(row.user_id).add(row.perk_key);
  }
  for (const profile of profiles) {
    const fields = result.get(profile.user_id);
    if (!fields) continue;
    const owned = unlockedByUser.get(profile.user_id) || new Set();
    const titleKey = String(profile.equipped_practice_title_key || '').trim();
    const cardKey = String(profile.equipped_namecard_key || '').trim();
    if (owned.has(titleKey)) fields.equippedPracticeTitle = describeTitlePerk(titleKey);
    if (owned.has(cardKey)) fields.equippedNamecard = describeNamecardPerk(cardKey);
  }
  const giftRows = db
    .prepare(
      'SELECT recipient_id, COUNT(*) AS count, COALESCE(SUM(cost_ink), 0) AS ink ' +
      'FROM continuation_gifts WHERE recipient_id IN (' + placeholders + ') GROUP BY recipient_id'
    )
    .all(...ids);
  for (const row of giftRows) {
    const fields = result.get(row.recipient_id);
    if (!fields) continue;
    fields.receivedGiftsCount = Number(row.count || 0);
    fields.receivedGiftsInk = Number(row.ink || 0);
  }
  return result;
}

// ------------------------------------------------------------------
// 作品限时置顶
// ------------------------------------------------------------------
function getProjectBoostFields(db, projectIds, cooldownHours = PROJECT_BOOST_COOLDOWN_HOURS) {
  const ids = Array.from(new Set((projectIds || []).filter(Boolean)));
  const result = new Map();
  for (const id of ids) result.set(id, { activeBoost: null, boostCooldownUntil: null });
  if (!ids.length) return result;
  const placeholders = ids.map(() => '?').join(', ');
  const activeRows = db
    .prepare(
      'SELECT b.id, b.project_id, b.tier_key, b.booster_id, b.started_at, b.expires_at, ' +
      "COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS booster_name " +
      'FROM project_boosts b ' +
      'LEFT JOIN users u ON u.id = b.booster_id ' +
      'LEFT JOIN creator_profiles cp ON cp.user_id = b.booster_id ' +
      'WHERE b.project_id IN (' + placeholders + ') AND ' + ACTIVE_BOOST_CONDITION + ' ' +
      'ORDER BY b.started_at DESC, b.rowid DESC'
    )
    .all(...ids);
  for (const row of activeRows) {
    const fields = result.get(row.project_id);
    if (!fields || fields.activeBoost) continue;
    fields.activeBoost = {
      id: row.id,
      tierKey: row.tier_key,
      boosterId: row.booster_id,
      boosterName: row.booster_name || '已删除用户',
      startedAt: row.started_at,
      expiresAt: row.expires_at,
    };
  }
  const lastRows = db
    .prepare(
      'SELECT project_id, MAX(expires_at) AS last_expires_at FROM project_boosts ' +
      'WHERE project_id IN (' + placeholders + ') AND revoked_at IS NULL GROUP BY project_id'
    )
    .all(...ids);
  const cooldownMs = Math.max(0, Number(cooldownHours) || 0) * 60 * 60 * 1000;
  for (const row of lastRows) {
    const fields = result.get(row.project_id);
    if (!fields) continue;
    const untilMs = beijingEpochMs(row.last_expires_at) + cooldownMs;
    if (untilMs > Date.now()) fields.boostCooldownUntil = formatBeijingTime(new Date(untilMs));
  }
  return result;
}

// ------------------------------------------------------------------
// 段落文房赠礼
// ------------------------------------------------------------------
function getContinuationGiftSummaries(db, continuationIds) {
  const ids = Array.from(new Set((continuationIds || []).filter(Boolean)));
  const result = new Map();
  for (const id of ids) result.set(id, { totalCount: 0, totalInk: 0, items: [] });
  if (!ids.length) return result;
  const placeholders = ids.map(() => '?').join(', ');
  const rows = db
    .prepare(
      'SELECT continuation_id, gift_key, COUNT(*) AS count, COALESCE(SUM(cost_ink), 0) AS ink ' +
      'FROM continuation_gifts WHERE continuation_id IN (' + placeholders + ') ' +
      'GROUP BY continuation_id, gift_key'
    )
    .all(...ids);
  for (const row of rows) {
    const summary = result.get(row.continuation_id);
    if (!summary) continue;
    const gift = findGift(row.gift_key);
    summary.totalCount += Number(row.count || 0);
    summary.totalInk += Number(row.ink || 0);
    summary.items.push({
      giftKey: row.gift_key,
      label: gift ? gift.title : row.gift_key,
      badge: gift ? gift.badge : '',
      count: Number(row.count || 0),
    });
  }
  for (const summary of result.values()) {
    summary.items.sort((a, b) => b.count - a.count || a.giftKey.localeCompare(b.giftKey));
  }
  return result;
}

function getContinuationGiftSummary(db, continuationId) {
  const map = getContinuationGiftSummaries(db, [continuationId]);
  return map.get(continuationId) || { totalCount: 0, totalInk: 0, items: [] };
}

// ------------------------------------------------------------------
// 练笔工坊概览（供 /wf/api/auth/me?overview=1 增量返回）
// ------------------------------------------------------------------
function getPracticeOverview(db, userId, inkBalance = getInkBalance(db, userId)) {
  const dateKey = beijingDateKey();
  const row = db
    .prepare(
      'SELECT COUNT(*) AS c FROM practice_sessions s JOIN practice_prompts p ON p.id = s.prompt_id ' +
      "WHERE s.user_id = ? AND p.source = 'daily' AND p.date_key = ? AND s.attempt_count > 0"
    )
    .get(userId, dateKey);
  return {
    todayCompletedCount: Number(row?.c || 0),
    todayDailyTotal: DAILY_PROMPT_SLOTS,
    inkBalance,
  };
}

// ------------------------------------------------------------------
// 映射
// ------------------------------------------------------------------
function mapPracticePrompt(row) {
  if (!row) return null;
  return {
    id: row.id,
    source: row.source,
    dateKey: row.date_key || '',
    slot: Number(row.slot || 0),
    ownerId: row.owner_id || '',
    genre: row.genre,
    genreLabel: PRACTICE_GENRE_LABELS[row.genre] || row.genre,
    skill: row.skill,
    skillLabel: PRACTICE_SKILL_LABELS[row.skill] || row.skill,
    difficulty: row.difficulty,
    difficultyLabel: PRACTICE_DIFFICULTY_LABELS[row.difficulty] || row.difficulty,
    inkMultiplier: PRACTICE_DIFFICULTY_MULTIPLIERS[row.difficulty] ?? 1,
    maxInk: computePracticeInk(100, row.difficulty),
    inspiration: row.inspiration || '',
    title: row.title || '',
    passage: row.passage || '',
    focusTip: row.focus_tip || '',
    createdAt: row.created_at,
  };
}

// 时间戳只能精确到秒。沿用续写草稿的版本核对，稿次也参与，避免丢回执后重复送评。
function practiceDraftVersion(row) {
  if (!row) return 'none';
  return createHash('sha256').update(JSON.stringify([
    row.id, row.draft_content || '', Number(row.attempt_count || 0),
  ])).digest('hex');
}

function mapPracticeSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    promptId: row.prompt_id,
    draftContent: row.draft_content || '',
    draftVersion: practiceDraftVersion(row),
    attemptCount: Number(row.attempt_count || 0),
    bestScore: row.best_score === null || row.best_score === undefined ? null : Number(row.best_score),
    totalInkAwarded: Number(row.total_ink_awarded || 0),
    latestScore: row.latest_score === null || row.latest_score === undefined ? null : Number(row.latest_score),
    latestGrade: row.latest_grade || '',
    transferredAt: row.transferred_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPracticeAttempt(row) {
  if (!row) return null;
  return {
    id: row.id,
    sessionId: row.session_id,
    promptId: row.prompt_id,
    attemptNo: Number(row.attempt_no || 0),
    content: row.content,
    effectiveChars: Number(row.effective_chars || 0),
    score: Number(row.score || 0),
    grade: row.grade,
    dimensions: {
      coherence: Number(row.dim_coherence || 0),
      focus: Number(row.dim_focus || 0),
      imagery: Number(row.dim_imagery || 0),
      emotion: Number(row.dim_emotion || 0),
      pacing: Number(row.dim_pacing || 0),
    },
    summary: row.summary || '',
    highlights: parseJsonArray(row.highlights_json),
    suggestions: parseJsonArray(row.suggestions_json),
    rewrites: parseJsonArray(row.rewrites_json),
    progressNote: row.progress_note || '',
    earnedInk: Number(row.earned_ink || 0),
    targetInk: Number(row.target_ink || 0),
    createdAt: row.created_at,
  };
}

function mapGiftRow(row) {
  const gift = findGift(row.gift_key);
  return {
    id: row.id,
    projectId: row.project_id,
    continuationId: row.continuation_id,
    senderId: row.sender_id,
    senderName: row.sender_name || '已删除用户',
    recipientId: row.recipient_id,
    giftKey: row.gift_key,
    label: gift ? gift.title : row.gift_key,
    badge: gift ? gift.badge : '',
    costInk: Number(row.cost_ink || 0),
    authorReturnInk: Number(row.author_return_ink || 0),
    message: row.message || '',
    createdAt: row.created_at,
  };
}

function practiceStatus(session) {
  if (!session) return 'new';
  if (session.transferred_at) return 'transferred';
  if (Number(session.attempt_count || 0) > 0) return 'graded';
  if (String(session.draft_content || '').trim()) return 'draft';
  return 'new';
}

// ------------------------------------------------------------------
// 路由注册
// ------------------------------------------------------------------
function registerPracticeRoutes(app, ctx) {
  const {
    db,
    provider,
    requireAuth,
    requireAdmin,
    aiLimiter,
    writingWriteLimiter,
    communityWriteLimiter,
    notifyUser,
    writeAudit,
    saveWritingDraft,
    mapWritingDraft,
    writingDraftSnapshot,
  } = ctx;

  const maxDailyPracticeGrades = Number.isFinite(Number(ctx.maxDailyPracticeGrades)) && Number(ctx.maxDailyPracticeGrades) > 0
    ? Math.trunc(Number(ctx.maxDailyPracticeGrades))
    : DEFAULT_MAX_DAILY_PRACTICE_GRADES;
  const maxDailyCustomPrompts = Number.isFinite(Number(ctx.maxDailyCustomPrompts)) && Number(ctx.maxDailyCustomPrompts) > 0
    ? Math.trunc(Number(ctx.maxDailyCustomPrompts))
    : DEFAULT_MAX_DAILY_CUSTOM_PROMPTS;
  const projectBoostCooldownHours = Number.isFinite(Number(ctx.projectBoostCooldownHours)) && Number(ctx.projectBoostCooldownHours) >= 0
    ? Number(ctx.projectBoostCooldownHours)
    : PROJECT_BOOST_COOLDOWN_HOURS;
  const maxDailyGiftInkToSameAuthor = Number.isFinite(Number(ctx.maxDailyGiftInkToSameAuthor)) && Number(ctx.maxDailyGiftInkToSameAuthor) > 0
    ? Math.trunc(Number(ctx.maxDailyGiftInkToSameAuthor))
    : MAX_DAILY_GIFT_INK_TO_SAME_AUTHOR;

  // 进程内锁：每日出题按 dateKey single-flight；提交按 userId:promptId 防双击并发。
  const dailyPromptInFlight = new Map();
  const submitLocks = new Set();

  function countAiUsage(userId, dateKey, action) {
    return Number(
      db
        .prepare('SELECT COUNT(*) AS c FROM practice_ai_usage WHERE user_id = ? AND date_key = ? AND action = ?')
        .get(userId, dateKey, action).c || 0
    );
  }

  function getDailyAiUsage(userId, dateKey) {
    return {
      gradesUsed: countAiUsage(userId, dateKey, 'grade'),
      gradesLimit: maxDailyPracticeGrades,
      customPromptsUsed: countAiUsage(userId, dateKey, 'custom_prompt'),
      customPromptsLimit: maxDailyCustomPrompts,
    };
  }

  function loadDailyPrompts(dateKey) {
    return db
      .prepare("SELECT * FROM practice_prompts WHERE source = 'daily' AND date_key = ? ORDER BY slot ASC")
      .all(dateKey);
  }

  function loadSessionsByPromptIds(userId, promptIds) {
    const map = new Map();
    const ids = Array.from(new Set((promptIds || []).filter(Boolean)));
    if (!ids.length) return map;
    const placeholders = ids.map(() => '?').join(', ');
    const rows = db
      .prepare('SELECT * FROM practice_sessions WHERE user_id = ? AND prompt_id IN (' + placeholders + ')')
      .all(userId, ...ids);
    for (const row of rows) map.set(row.prompt_id, row);
    return map;
  }

  function loadPromptForUser(promptId, userId) {
    const row = db.prepare('SELECT * FROM practice_prompts WHERE id = ?').get(String(promptId || ''));
    if (!row) return { ok: false, status: 404, error: '题目不存在' };
    if (row.source === 'custom' && row.owner_id !== userId) {
      return { ok: false, status: 403, error: '无权访问他人的自选题' };
    }
    return { ok: true, row };
  }

  function getSession(userId, promptId) {
    return db
      .prepare('SELECT * FROM practice_sessions WHERE user_id = ? AND prompt_id = ?')
      .get(userId, promptId) || null;
  }

  function ensureSession(userId, promptId, timestamp, existing = getSession(userId, promptId)) {
    if (existing) return existing;
    db.prepare(
      'INSERT INTO practice_sessions (id, user_id, prompt_id, draft_content, attempt_count, total_ink_awarded, latest_grade, created_at, updated_at) ' +
      "VALUES (?, ?, ?, '', 0, 0, '', ?, ?)"
    ).run(uuidv4(), userId, promptId, timestamp, timestamp);
    return getSession(userId, promptId);
  }

  async function generateMissingDailyPrompts(dateKey, missingSlots) {
    const plan = resolveDailyPromptPlan(dateKey);
    let unavailable = false;
    for (const slot of missingSlots) {
      const planned = plan.find((item) => item.slot === slot);
      if (!planned) continue;
      if (typeof provider.generatePracticePrompt !== 'function') {
        unavailable = true;
        break;
      }
      let generated = null;
      try {
        generated = await provider.generatePracticePrompt({
          genre: planned.genre,
          skill: planned.skill,
          difficulty: planned.difficulty,
          inspiration: '',
          dateKey,
          slot,
          isDaily: true,
        });
      } catch (error) {
        console.error('[WF practice] daily prompt generation failed:', error?.message || String(error));
        unavailable = true;
        break;
      }
      const title = String(generated?.title || '').trim();
      const passage = String(generated?.passage || '').trim();
      const focusTip = String(generated?.focusTip || '').trim();
      if (!title || !passage || !focusTip) {
        unavailable = true;
        break;
      }
      db.prepare(
        'INSERT OR IGNORE INTO practice_prompts ' +
        "(id, source, date_key, slot, owner_id, genre, skill, difficulty, inspiration, title, passage, focus_tip, created_at) " +
        "VALUES (?, 'daily', ?, ?, NULL, ?, ?, ?, '', ?, ?, ?, ?)"
      ).run(uuidv4(), dateKey, slot, planned.genre, planned.skill, planned.difficulty, title, passage, focusTip, nowIso());
    }
    return { prompts: loadDailyPrompts(dateKey), unavailable };
  }

  function ensureDailyPrompts(dateKey) {
    const existing = loadDailyPrompts(dateKey);
    const missing = [];
    for (let slot = 1; slot <= DAILY_PROMPT_SLOTS; slot += 1) {
      if (!existing.some((row) => Number(row.slot) === slot)) missing.push(slot);
    }
    if (!missing.length) return Promise.resolve({ prompts: existing, unavailable: false });

    let entry = dailyPromptInFlight.get(dateKey);
    if (!entry) {
      const promise = generateMissingDailyPrompts(dateKey, missing);
      entry = { promise };
      dailyPromptInFlight.set(dateKey, entry);
      const cleanup = () => {
        if (dailyPromptInFlight.get(dateKey) === entry) dailyPromptInFlight.delete(dateKey);
      };
      promise.then(cleanup, cleanup);
    }
    return entry.promise;
  }

  function withSession(row, session) {
    return Object.assign(mapPracticePrompt(row), {
      session: mapPracticeSession(session),
      status: practiceStatus(session),
    });
  }

  // ---------------- 练笔工坊 ----------------
  app.get('/wf/api/practice/home', requireAuth, asyncHandler(async (req, res) => {
    const dateKey = beijingDateKey();
    const daily = await ensureDailyPrompts(dateKey);
    const customRows = db
      .prepare("SELECT * FROM practice_prompts WHERE source = 'custom' AND owner_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 12")
      .all(req.user.id);
    const promptIds = daily.prompts.concat(customRows).map((row) => row.id);
    const sessionMap = loadSessionsByPromptIds(req.user.id, promptIds);
    return res.json({
      dateKey,
      dailyPrompts: daily.prompts.map((row) => withSession(row, sessionMap.get(row.id) || null)),
      dailyUnavailable: Boolean(daily.unavailable),
      recentCustomPrompts: customRows.map((row) => withSession(row, sessionMap.get(row.id) || null)),
      inkBalance: getInkBalance(db, req.user.id),
      dailyAiUsage: getDailyAiUsage(req.user.id, dateKey),
      catalogs: practiceCatalogPayload(),
      constraints: {
        minChars: MIN_PRACTICE_EFFECTIVE_CHARS,
        maxChars: MAX_PRACTICE_EFFECTIVE_CHARS,
        maxAttempts: MAX_PRACTICE_ATTEMPTS_PER_PROMPT,
      },
    });
  }));

  app.post('/wf/api/practice/prompts/custom', requireAuth, aiLimiter, asyncHandler(async (req, res) => {
    const genre = String(req.body?.genre || '').trim();
    const skill = String(req.body?.skill || '').trim();
    const difficulty = String(req.body?.difficulty || '').trim();
    const inspiration = String(req.body?.inspiration ?? '');
    if (!isValidPracticeGenre(genre)) return fail(res, 400, '题材无效');
    if (!isValidPracticeSkill(skill)) return fail(res, 400, '训练专项无效');
    if (!isValidPracticeDifficulty(difficulty)) return fail(res, 400, '难度无效');
    if (checkMaxLength(res, inspiration, MAX_PRACTICE_INSPIRATION_LENGTH, '创作灵感')) return;
    if (typeof provider.generatePracticePrompt !== 'function') return fail(res, 503, AI_PROMPT_UNAVAILABLE);

    const dateKey = beijingDateKey();
    const usage = getDailyAiUsage(req.user.id, dateKey);
    if (usage.customPromptsUsed >= usage.customPromptsLimit) {
      return fail(res, 429, '今日自选出题次数已达上限，请明天再来');
    }

    let generated = null;
    try {
      generated = await provider.generatePracticePrompt({
        genre,
        skill,
        difficulty,
        inspiration: inspiration.trim(),
        dateKey,
        slot: 0,
        isDaily: false,
      });
    } catch (error) {
      console.error('[WF practice] custom prompt failed:', error?.message || String(error));
      return fail(res, 503, aiErrorMessage(error, AI_PROMPT_UNAVAILABLE));
    }
    const title = String(generated?.title || '').trim();
    const passage = String(generated?.passage || '').trim();
    const focusTip = String(generated?.focusTip || '').trim();
    if (!title || !passage || !focusTip) return fail(res, 503, AI_PROMPT_UNAVAILABLE);

    const createTx = db.transaction(() => {
      if (countAiUsage(req.user.id, dateKey, 'custom_prompt') >= maxDailyCustomPrompts) {
        return { ok: false, status: 429, error: '今日自选出题次数已达上限，请明天再来' };
      }
      const t = nowIso();
      const promptId = uuidv4();
      db.prepare(
        'INSERT INTO practice_prompts ' +
        "(id, source, date_key, slot, owner_id, genre, skill, difficulty, inspiration, title, passage, focus_tip, created_at) " +
        "VALUES (?, 'custom', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      ).run(promptId, dateKey, req.user.id, genre, skill, difficulty, inspiration.trim(), title, passage, focusTip, t);
      db.prepare(
        "INSERT INTO practice_ai_usage (id, user_id, date_key, action, created_at) VALUES (?, ?, ?, 'custom_prompt', ?)"
      ).run(uuidv4(), req.user.id, dateKey, t);
      const session = ensureSession(req.user.id, promptId, t);
      return { ok: true, promptId, session };
    });
    const outcome = createTx.immediate();
    if (!outcome.ok) return fail(res, outcome.status, outcome.error);

    const promptRow = db.prepare('SELECT * FROM practice_prompts WHERE id = ?').get(outcome.promptId);
    return res.json({
      ok: true,
      prompt: mapPracticePrompt(promptRow),
      session: mapPracticeSession(outcome.session),
      dailyAiUsage: getDailyAiUsage(req.user.id, dateKey),
    });
  }));

  function promptDetail(userId, row) {
    const session = getSession(userId, row.id);
    const attempts = db
      .prepare('SELECT * FROM practice_attempts WHERE user_id = ? AND prompt_id = ? ORDER BY attempt_no ASC')
      .all(userId, row.id)
      .map(mapPracticeAttempt);
    return {
      prompt: mapPracticePrompt(row),
      session: mapPracticeSession(session),
      attempts,
      inkBalance: getInkBalance(db, userId),
      dailyAiUsage: getDailyAiUsage(userId, beijingDateKey()),
    };
  }

  const saveDraftTx = db.transaction((userId, promptId, content, ifVersion) => {
    const current = getSession(userId, promptId);
    // 兼容旧网页和 Android。新网页即使第一次写入也传 'none'，核对和落盘在同一个事务中。
    if (ifVersion !== undefined && ifVersion !== practiceDraftVersion(current)) return null;
    const t = nowIso();
    const session = ensureSession(userId, promptId, t, current);
    db.prepare('UPDATE practice_sessions SET draft_content = ?, updated_at = ? WHERE id = ?')
      .run(content, t, session.id);
    return getSession(userId, promptId);
  });

  function draftConflict(res, userId, row) {
    return res.status(409).json({
      ok: false,
      code: 'PRACTICE_DRAFT_CHANGED',
      error: '账号中的练笔已有更新，请先核对草稿',
      ...promptDetail(userId, row),
    });
  }

  app.get('/wf/api/practice/prompts/:id', requireAuth, (req, res) => {
    const prompt = loadPromptForUser(req.params.id, req.user.id);
    if (!prompt.ok) return fail(res, prompt.status, prompt.error);
    return res.json(promptDetail(req.user.id, prompt.row));
  });

  app.put('/wf/api/practice/prompts/:id/draft', requireAuth, writingWriteLimiter, (req, res) => {
    const prompt = loadPromptForUser(req.params.id, req.user.id);
    if (!prompt.ok) return fail(res, prompt.status, prompt.error);
    const content = String(req.body?.content ?? '');
    if (content.length > MAX_PRACTICE_RAW_CHARS) {
      return fail(res, 400, '草稿总长度不能超过 ' + MAX_PRACTICE_RAW_CHARS + ' 个字符');
    }
    const session = saveDraftTx.immediate(req.user.id, prompt.row.id, content, req.body?.ifVersion);
    if (!session) return draftConflict(res, req.user.id, prompt.row);
    return res.json({ ok: true, session: mapPracticeSession(session) });
  });

  app.post('/wf/api/practice/prompts/:id/submit', requireAuth, aiLimiter, asyncHandler(async (req, res) => {
    const prompt = loadPromptForUser(req.params.id, req.user.id);
    if (!prompt.ok) return fail(res, prompt.status, prompt.error);

    const content = String(req.body?.content ?? '');
    if (content.length > MAX_PRACTICE_RAW_CHARS) {
      return fail(res, 400, '提交内容总长度不能超过 ' + MAX_PRACTICE_RAW_CHARS + ' 个字符');
    }
    const effectiveChars = countEffectiveChars(content);
    if (effectiveChars < MIN_PRACTICE_EFFECTIVE_CHARS || effectiveChars > MAX_PRACTICE_EFFECTIVE_CHARS) {
      return fail(res, 400, '练笔有效字数需在 ' + MIN_PRACTICE_EFFECTIVE_CHARS + ' 到 ' + MAX_PRACTICE_EFFECTIVE_CHARS + ' 字之间');
    }

    const lockKey = req.user.id + ':' + prompt.row.id;
    if (submitLocks.has(lockKey)) return fail(res, 409, '正在批改中，请稍候');

    const dateKey = beijingDateKey();
    const currentSession = getSession(req.user.id, prompt.row.id);
    const currentAttempts = Number(currentSession?.attempt_count || 0);
    if (currentAttempts >= MAX_PRACTICE_ATTEMPTS_PER_PROMPT) {
      return fail(res, 400, '本题已用完 ' + MAX_PRACTICE_ATTEMPTS_PER_PROMPT + ' 次提交机会');
    }
    const usage = getDailyAiUsage(req.user.id, dateKey);
    if (usage.gradesUsed >= usage.gradesLimit) {
      return fail(res, 429, '今日 AI 批改次数已达上限，请明天再来');
    }
    if (typeof provider.gradePracticeSubmission !== 'function') {
      return fail(res, 503, AI_GRADE_UNAVAILABLE);
    }

    // 先落盘保存草稿：即使 AI 报错，用户稿件也不会丢。
    const savedSession = saveDraftTx.immediate(req.user.id, prompt.row.id, content, req.body?.ifVersion);
    if (!savedSession) return draftConflict(res, req.user.id, prompt.row);
    // 此次送评已经保存过正文，失败后继续写作也要以这次落盘的版本为基准。
    const gradeUnavailable = (error) => res.status(503).json({
      error: aiErrorMessage(error, AI_GRADE_UNAVAILABLE),
      savedSession: mapPracticeSession(savedSession),
    });

    const previousAttemptRow = db
      .prepare('SELECT content, score, grade, attempt_no FROM practice_attempts WHERE session_id = ? ORDER BY attempt_no DESC LIMIT 1')
      .get(savedSession.id) || null;

    submitLocks.add(lockKey);
    try {
      let gradeResult = null;
      try {
        gradeResult = await provider.gradePracticeSubmission({
          prompt: {
            title: prompt.row.title,
            passage: prompt.row.passage,
            focusTip: prompt.row.focus_tip,
            skill: prompt.row.skill,
            difficulty: prompt.row.difficulty,
          },
          content,
          attemptNo: currentAttempts + 1,
          previousAttempt: previousAttemptRow
            ? {
              content: previousAttemptRow.content,
              score: Number(previousAttemptRow.score || 0),
              attemptNo: Number(previousAttemptRow.attempt_no || 0),
            }
            : null,
        });
      } catch (error) {
        console.error('[WF practice] grade failed:', error?.message || String(error));
        return gradeUnavailable(error);
      }

      const score = Number(gradeResult?.score);
      if (!Number.isFinite(score)) return gradeUnavailable();

      const submitTx = db.transaction(() => {
        const session = db
          .prepare('SELECT * FROM practice_sessions WHERE user_id = ? AND prompt_id = ?')
          .get(req.user.id, prompt.row.id);
        if (!session) return { ok: false, status: 409, error: '练笔会话已失效，请刷新后重试' };
        if (Number(session.attempt_count || 0) >= MAX_PRACTICE_ATTEMPTS_PER_PROMPT) {
          return { ok: false, status: 400, error: '本题已用完 ' + MAX_PRACTICE_ATTEMPTS_PER_PROMPT + ' 次提交机会' };
        }
        if (countAiUsage(req.user.id, dateKey, 'grade') >= maxDailyPracticeGrades) {
          return { ok: false, status: 429, error: '今日 AI 批改次数已达上限，请明天再来' };
        }

        const attemptNo = Number(session.attempt_count || 0) + 1;
        const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
        const grade = gradeFromScore(clampedScore);
        const dimensions = gradeResult?.dimensions && typeof gradeResult.dimensions === 'object'
          ? gradeResult.dimensions
          : {};
        const dim = (key) => {
          const value = Number(dimensions[key]);
          return Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : clampedScore;
        };
        const targetInk = computePracticeInk(clampedScore, prompt.row.difficulty);
        const deltaInk = Math.max(0, targetInk - Number(session.total_ink_awarded || 0));
        const t = nowIso();
        const attemptId = uuidv4();

        db.prepare(
          'INSERT INTO practice_attempts ' +
          '(id, session_id, user_id, prompt_id, attempt_no, content, effective_chars, score, grade, ' +
          'dim_coherence, dim_focus, dim_imagery, dim_emotion, dim_pacing, summary, highlights_json, ' +
          'suggestions_json, rewrites_json, progress_note, earned_ink, target_ink, created_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          attemptId,
          session.id,
          req.user.id,
          prompt.row.id,
          attemptNo,
          content,
          effectiveChars,
          clampedScore,
          grade,
          dim('coherence'),
          dim('focus'),
          dim('imagery'),
          dim('emotion'),
          dim('pacing'),
          String(gradeResult?.summary || '').slice(0, 800),
          JSON.stringify(Array.isArray(gradeResult?.highlights) ? gradeResult.highlights.slice(0, 3) : []),
          JSON.stringify(Array.isArray(gradeResult?.suggestions) ? gradeResult.suggestions.slice(0, 4) : []),
          JSON.stringify(Array.isArray(gradeResult?.rewrites) ? gradeResult.rewrites.slice(0, 2) : []),
          String(gradeResult?.progressNote || '').slice(0, 400),
          deltaInk,
          targetInk,
          t
        );

        const bestScore = Math.max(Number(session.best_score || 0), clampedScore);
        // 送评前已保存正文。等待期间另一页可能继续改稿，报告只更新评改结果。
        db.prepare(
          'UPDATE practice_sessions SET attempt_count = ?, best_score = ?, ' +
          'total_ink_awarded = total_ink_awarded + ?, latest_score = ?, latest_grade = ?, updated_at = ? WHERE id = ?'
        ).run(attemptNo, bestScore, deltaInk, clampedScore, grade, t, session.id);

        let inkBalance = getInkBalance(db, req.user.id);
        if (deltaInk > 0) {
          inkBalance = creditInk(db, {
            userId: req.user.id,
            amount: deltaInk,
            kind: 'practice_reward',
            refType: 'practice_attempt',
            refId: attemptId,
            note: '练笔工坊 · ' + (prompt.row.title || '每日练笔') + ' 第 ' + attemptNo + ' 稿',
            createdAt: t,
          });
        }

        db.prepare(
          "INSERT INTO practice_ai_usage (id, user_id, date_key, action, created_at) VALUES (?, ?, ?, 'grade', ?)"
        ).run(uuidv4(), req.user.id, dateKey, t);

        return {
          ok: true,
          attemptId,
          deltaInk,
          inkBalance,
          session: db.prepare('SELECT * FROM practice_sessions WHERE id = ?').get(session.id),
        };
      });

      const outcome = submitTx.immediate();
      if (!outcome.ok) return fail(res, outcome.status, outcome.error);

      const attemptRow = db.prepare('SELECT * FROM practice_attempts WHERE id = ?').get(outcome.attemptId);
      const syncedLifeTasks = typeof ctx.triggerLinkedLifeTasks === 'function'
        ? ctx.triggerLinkedLifeTasks(req.user.id, 'practice_grade')
        : [];
      return res.json({
        ok: true,
        attempt: mapPracticeAttempt(attemptRow),
        session: mapPracticeSession(outcome.session),
        deltaInk: outcome.deltaInk,
        inkBalance: outcome.inkBalance,
        practiceOverview: getPracticeOverview(db, req.user.id, outcome.inkBalance),
        dailyAiUsage: getDailyAiUsage(req.user.id, dateKey),
        syncedLifeTasks,
      });
    } finally {
      submitLocks.delete(lockKey);
    }
  }));

  app.post('/wf/api/practice/prompts/:id/transfer-opening', requireAuth, writingWriteLimiter, (req, res) => {
    const prompt = loadPromptForUser(req.params.id, req.user.id);
    if (!prompt.ok) return fail(res, prompt.status, prompt.error);

    const includePrompt = req.body?.includePrompt === undefined ? true : Boolean(req.body.includePrompt);
    const force = req.body?.force === true;
    const title = String(req.body?.title ?? '').trim();
    if (checkMaxLength(res, title, MAX_PROJECT_NAME_LENGTH, '标题')) return;

    const session = db
      .prepare('SELECT * FROM practice_sessions WHERE user_id = ? AND prompt_id = ?')
      .get(req.user.id, prompt.row.id) || null;
    const latestAttempt = session
      ? db
        .prepare('SELECT content FROM practice_attempts WHERE session_id = ? ORDER BY attempt_no DESC LIMIT 1')
        .get(session.id)
      : null;
    const body = String(latestAttempt?.content || session?.draft_content || '');
    if (!countEffectiveChars(body)) {
      return fail(res, 400, '暂无可转入的练笔内容，请先提交或保存草稿');
    }
    const content = includePrompt ? String(prompt.row.passage || '') + '\n\n' + body : body;
    if (countEffectiveChars(content) > MAX_CONTINUATION_LENGTH) {
      return fail(res, 400, '转入内容有效字数不能超过 ' + MAX_CONTINUATION_LENGTH + ' 字');
    }

    const result = db.transaction(() => {
      const { draft: existing, version } = writingDraftSnapshot(req.user.id);
      // 旧版客户端仅发送 force。网页确认针对上一次冲突里看见的版本，含纯创作要求。
      const expected = req.body?.ifOpeningVersion;
      const changed = force && expected !== undefined && expected !== version;
      if (changed || (!force && existing && [existing.content, existing.title, existing.aiRequirement]
        .some(value => String(value || '').trim()))) {
        return {
          error: changed ? '核对期间开篇草稿有变化，请重新确认' : '确认覆盖后再转入',
          conflict: true,
          openingVersion: version,
          existingTitle: existing?.title || '',
          existingPreview: String(existing?.content?.trim() || existing?.aiRequirement?.trim() || '').slice(0, 90),
        };
      }
      const draftRow = saveWritingDraft({
        ownerId: req.user.id,
        type: 'opening',
        openingMode: 'manual',
        title: title || prompt.row.title || '',
        content,
        aiRequirement: '',
      });
      const t = nowIso();
      const row = ensureSession(req.user.id, prompt.row.id, t);
      db.prepare('UPDATE practice_sessions SET transferred_at = ?, updated_at = ? WHERE id = ?')
        .run(t, t, row.id);
      return {
        ok: true,
        draft: mapWritingDraft(draftRow),
        session: mapPracticeSession(db.prepare('SELECT * FROM practice_sessions WHERE id = ?').get(row.id)),
      };
    }).immediate();
    return res.status(result.conflict ? 409 : 200).json(result);
  });

  function buildPracticeStats(userId) {
    const totalSessions = Number(
      db.prepare('SELECT COUNT(*) AS c FROM practice_sessions WHERE user_id = ?').get(userId).c || 0
    );
    const agg = db
      .prepare(
        'SELECT COUNT(*) AS attempts, AVG(score) AS avg_score, MAX(score) AS best_score, ' +
        'AVG(dim_coherence) AS coherence, AVG(dim_focus) AS focus, AVG(dim_imagery) AS imagery, ' +
        'AVG(dim_emotion) AS emotion, AVG(dim_pacing) AS pacing ' +
        'FROM practice_attempts WHERE user_id = ?'
      )
      .get(userId);
    const totalAttempts = Number(agg?.attempts || 0);
    const avgDimensions = {
      coherence: roundOneDecimal(agg?.coherence),
      focus: roundOneDecimal(agg?.focus),
      imagery: roundOneDecimal(agg?.imagery),
      emotion: roundOneDecimal(agg?.emotion),
      pacing: roundOneDecimal(agg?.pacing),
    };
    let weakestDimension = null;
    if (totalAttempts > 0) {
      weakestDimension = Object.keys(avgDimensions).reduce((min, key) => (
        avgDimensions[key] < avgDimensions[min] ? key : min
      ), 'coherence');
    }
    const inkRow = db
      .prepare("SELECT COALESCE(SUM(delta), 0) AS total FROM ink_ledger WHERE user_id = ? AND kind = 'practice_reward'")
      .get(userId);
    const recentTrend = db
      .prepare(
        'SELECT a.id, a.score, a.grade, a.attempt_no, a.created_at, p.title AS prompt_title ' +
        'FROM practice_attempts a JOIN practice_prompts p ON p.id = a.prompt_id ' +
        'WHERE a.user_id = ? ORDER BY a.created_at DESC, a.rowid DESC LIMIT 15'
      )
      .all(userId)
      .map((row) => ({
        attemptId: row.id,
        promptTitle: row.prompt_title || '',
        score: Number(row.score || 0),
        grade: row.grade,
        attemptNo: Number(row.attempt_no || 0),
        createdAt: row.created_at,
      }));
    return {
      totalSessions,
      totalAttempts,
      avgScore: totalAttempts > 0 ? roundOneDecimal(agg?.avg_score) : 0,
      bestScore: totalAttempts > 0 ? Number(agg?.best_score || 0) : 0,
      totalInkFromPractice: Number(inkRow?.total || 0),
      avgDimensions,
      weakestDimension,
      recentTrend,
    };
  }

  app.get('/wf/api/practice/history', requireAuth, (req, res) => {
    const rawLimit = parseInteger(req.query.limit);
    const rawOffset = parseInteger(req.query.offset);
    const limit = rawLimit === null ? 20 : Math.max(1, Math.min(50, rawLimit));
    const offset = rawOffset === null ? 0 : Math.max(0, rawOffset);

    const { scope = '', before = '', stamp = '' } = req.query;
    const summary = req.query.summary === '1';
    const conditions = ['user_id = ?'];
    if (scope === 'pending') conditions.push('attempt_count = 0 AND transferred_at IS NULL');
    else if (scope === 'graded') conditions.push('attempt_count > 0 AND transferred_at IS NULL');
    else if (scope === 'transferred') conditions.push('transferred_at IS NOT NULL');
    else if (scope !== '') return fail(res, 400, '档案筛选无效');
    if (typeof before !== 'string' || typeof stamp !== 'string' || (before && offset)) {
      return fail(res, 400, '档案翻页参数无效');
    }
    const countWhere = conditions.join(' AND ');
    const args = [req.user.id];
    if (before) {
      const anchor = db.prepare(`SELECT rowid AS seq, updated_at FROM practice_sessions WHERE ${countWhere} AND id = ?`)
        .get(req.user.id, before);
      if (!anchor || anchor.updated_at !== stamp) return fail(res, 409, '这份练笔已经更新，请重新读取档案');
      conditions.push('(updated_at, rowid) < (?, ?)');
      args.push(anchor.updated_at, anchor.seq);
    }
    const rows = db.prepare(`SELECT * FROM practice_sessions WHERE ${conditions.join(' AND ')}
      ORDER BY updated_at DESC, rowid DESC LIMIT ? OFFSET ?`).all(...args, limit + 1, offset);
    const sessionRows = rows.slice(0, limit);
    const total = Number(db.prepare(`SELECT COUNT(*) AS c FROM practice_sessions WHERE ${countWhere}`).get(req.user.id).c);
    const promptIds = sessionRows.map((row) => row.prompt_id);
    const promptMap = new Map();
    if (promptIds.length) {
      const placeholders = promptIds.map(() => '?').join(', ');
      const fields = summary ? 'id, title, created_at, genre, skill, difficulty' : '*';
      for (const row of db.prepare('SELECT ' + fields + ' FROM practice_prompts WHERE id IN (' + placeholders + ')').all(...promptIds)) {
        promptMap.set(row.id, row);
      }
    }
    const items = sessionRows
      .filter((row) => promptMap.has(row.prompt_id))
      .map((row) => {
        const item = withSession(promptMap.get(row.prompt_id), row);
        if (!summary) return item;
        // 列表用版本号识别多端改稿，需要读写时走单题详情，避免批量下发正文与草稿。
        const { id, title, createdAt, genreLabel, skillLabel, difficultyLabel, status, session } = item;
        delete session.draftContent;
        return { id, title, createdAt, genreLabel, skillLabel, difficultyLabel, status, session };
      });

    return res.json({
      items,
      total,
      hasMore: rows.length > limit,
      stats: summary && before ? undefined : buildPracticeStats(req.user.id),
    });
  });

  // ---------------- 墨滴账户与权益商城 ----------------
  app.get('/wf/api/ink/store', requireAuth, (req, res) => {
    const projectId = String(req.query.projectId || '').trim();
    const projectRows = db
      .prepare("SELECT id, name, status, updated_at FROM projects WHERE status = 'in_progress' ORDER BY updated_at DESC, id DESC LIMIT 20")
      .all();
    if (projectId && !projectRows.some((row) => row.id === projectId)) {
      const extra = db.prepare('SELECT id, name, status, updated_at FROM projects WHERE id = ?').get(projectId);
      if (extra) projectRows.unshift(extra);
    }
    const boostMap = getProjectBoostFields(db, projectRows.map((row) => row.id), projectBoostCooldownHours);
    const mapProject = (row) => {
      const fields = boostMap.get(row.id) || { activeBoost: null, boostCooldownUntil: null };
      return {
        id: row.id,
        name: row.name,
        status: row.status,
        updatedAt: row.updated_at,
        activeBoost: fields.activeBoost,
        boostCooldownUntil: fields.boostCooldownUntil,
        canBoost: row.status === 'in_progress' && !fields.activeBoost && !fields.boostCooldownUntil,
      };
    };
    const recentLedger = db
      .prepare('SELECT * FROM ink_ledger WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 20')
      .all(req.user.id)
      .map(mapLedgerRow);

    return res.json({
      account: getInkAccount(db, req.user.id),
      catalog: {
        themes: THEME_PERKS,
        titles: TITLE_PERKS,
        namecards: NAMECARD_PERKS,
        boosts: BOOST_TIERS,
        gifts: GIFT_CATALOG,
      },
      unlockedKeys: getUnlockedPerkKeys(db, req.user.id),
      preferences: getUserPreferences(db, req.user.id),
      recentLedger,
      projects: projectRows.map(mapProject),
      project: projectId && projectRows.some((row) => row.id === projectId)
        ? mapProject(projectRows.find((row) => row.id === projectId))
        : null,
    });
  });

  app.get('/wf/api/ink/ledger', requireAuth, (req, res) => {
    const rawLimit = parseInteger(req.query.limit);
    const rawOffset = parseInteger(req.query.offset);
    const limit = rawLimit === null ? 20 : Math.max(1, Math.min(100, rawLimit));
    const offset = rawOffset === null ? 0 : Math.max(0, rawOffset);
    const direction = req.query.direction ?? 'all';
    if (!['all', 'income', 'expense'].includes(direction)) return fail(res, 400, '流水类型无效');
    const before = String(req.query.before || '').trim();
    if (before && offset) return fail(res, 400, '翻页方式不能同时使用');
    const filter = direction === 'income' ? ' AND delta > 0' : direction === 'expense' ? ' AND delta < 0' : '';
    const scope = 'FROM ink_ledger WHERE user_id = ?' + filter;
    const sort = ' ORDER BY created_at DESC, rowid DESC';
    const userId = req.user.id;
    const page = db.transaction(() => {
      // 同秒收支按插入顺序。仅传记录 ID，服务端在该账号和筛选范围内找回边界。
      const edge = before ? db.prepare('SELECT created_at, rowid AS seq ' + scope + ' AND id = ?').get(userId, before) : null;
      if (before && !edge) return null;
      const boundary = edge ? ' AND (created_at, rowid) < (?, ?)' : '';
      const rows = db.prepare('SELECT * ' + scope + boundary + sort + ' LIMIT ? OFFSET ?')
        .all(userId, ...(edge ? [edge.created_at, edge.seq] : []), limit + 1, offset);
      const items = rows.slice(0, limit).map(mapLedgerRow);
      const hasMore = rows.length > limit;
      return {
        items, hasMore,
        total: db.prepare('SELECT COUNT(*) AS c ' + scope).get(userId).c,
        nextBefore: hasMore ? items[items.length - 1].id : null,
        latestId: db.prepare('SELECT id ' + scope + sort + ' LIMIT 1').get(userId)?.id || null,
        inkBalance: getInkBalance(db, userId),
      };
    })();
    if (!page) return fail(res, 409, '流水已更新，请从最新记录重新查看');
    res.set('Cache-Control', 'no-store');
    return res.json(page);
  });

  app.post('/wf/api/ink/perks/unlock', requireAuth, communityWriteLimiter, (req, res) => {
    const perkKey = String(req.body?.perkKey || '').trim();
    const perk = findPerk(perkKey);
    if (!perk) return fail(res, 400, '权益不存在');

    const unlockTx = db.transaction(() => {
      const owned = db
        .prepare('SELECT 1 FROM user_unlocked_perks WHERE user_id = ? AND perk_key = ?')
        .get(req.user.id, perk.key);
      if (owned) return { ok: false, status: 409, error: '该权益已解锁，无需重复购买' };
      if (getInkBalance(db, req.user.id) < perk.costInk) {
        return { ok: false, status: 400, error: '墨滴余额不足' };
      }
      const t = nowIso();
      const balance = debitInk(db, {
        userId: req.user.id,
        amount: perk.costInk,
        kind: 'perk_purchase',
        refType: 'perk',
        refId: perk.key,
        note: '解锁' + (perk.perkType === 'theme' ? '主题皮肤' : perk.perkType === 'title' ? '限定称号' : '名片装扮') + '「' + perk.title + '」',
        createdAt: t,
      });
      if (balance === null) return { ok: false, status: 400, error: '墨滴余额不足' };
      db.prepare(
        'INSERT INTO user_unlocked_perks (user_id, perk_key, perk_type, cost_ink, unlocked_at) VALUES (?, ?, ?, ?, ?)'
      ).run(req.user.id, perk.key, perk.perkType, perk.costInk, t);
      return { ok: true, balance };
    });

    const outcome = unlockTx.immediate();
    if (!outcome.ok) return fail(res, outcome.status, outcome.error);
    return res.json({
      ok: true,
      unlockedKey: perk.key,
      inkBalance: outcome.balance,
      unlockedKeys: getUnlockedPerkKeys(db, req.user.id),
    });
  });

  app.post('/wf/api/ink/perks/equip', requireAuth, communityWriteLimiter, (req, res) => {
    const type = String(req.body?.type || '').trim();
    const key = String(req.body?.key ?? '').trim();
    if (!['theme', 'title', 'namecard'].includes(type)) return fail(res, 400, '装扮类型无效');

    if (key) {
      if (type === 'theme') {
        if (!BUILTIN_THEMES.includes(key)) {
          const perk = findPerk(key);
          if (!perk || perk.perkType !== 'theme') return fail(res, 400, '主题不存在');
          const owned = db
            .prepare("SELECT 1 FROM user_unlocked_perks WHERE user_id = ? AND perk_key = ? AND perk_type = 'theme'")
            .get(req.user.id, key);
          if (!owned) return fail(res, 403, '尚未解锁该主题皮肤');
        }
      } else {
        const perk = findPerk(key);
        if (!perk || perk.perkType !== type) return fail(res, 400, type === 'title' ? '称号不存在' : '名片装扮不存在');
        const owned = db
          .prepare('SELECT 1 FROM user_unlocked_perks WHERE user_id = ? AND perk_key = ? AND perk_type = ?')
          .get(req.user.id, key, type);
        if (!owned) return fail(res, 403, type === 'title' ? '尚未解锁该限定称号' : '尚未解锁该名片装扮');
      }
    }

    const column = type === 'theme'
      ? 'active_theme_key'
      : (type === 'title' ? 'equipped_practice_title_key' : 'equipped_namecard_key');
    const t = nowIso();
    db.prepare(
      'INSERT INTO creator_profiles (user_id, ' + column + ', updated_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(user_id) DO UPDATE SET ' + column + ' = excluded.' + column + ', updated_at = excluded.updated_at'
    ).run(req.user.id, key, t);

    return res.json({ ok: true, preferences: getUserPreferences(db, req.user.id) });
  });

  // ---------------- 作品限时置顶 ----------------
  app.post('/wf/api/projects/:id/boost', requireAuth, communityWriteLimiter, (req, res) => {
    const tier = findBoostTier(req.body?.tierKey);
    if (!tier) return fail(res, 400, '置顶档位无效');

    const boostTx = db.transaction(() => {
      const project = db
        .prepare('SELECT id, name, status, creator_id FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return { ok: false, status: 404, error: '项目不存在' };
      if (project.status !== 'in_progress') {
        return { ok: false, status: 400, error: '已完结作品不可使用限时置顶' };
      }
      const active = db
        .prepare('SELECT id FROM project_boosts b WHERE b.project_id = ? AND ' + ACTIVE_BOOST_CONDITION + ' LIMIT 1')
        .get(project.id);
      if (active) {
        return { ok: false, status: 409, error: '该作品当前正在限时置顶中，暂不可叠加续期' };
      }
      const last = db
        .prepare(
          'SELECT expires_at FROM project_boosts WHERE project_id = ? AND revoked_at IS NULL ' +
          'ORDER BY expires_at DESC, rowid DESC LIMIT 1'
        )
        .get(project.id);
      if (last) {
        const cooldownUntilMs = beijingEpochMs(last.expires_at) + projectBoostCooldownHours * 60 * 60 * 1000;
        if (cooldownUntilMs > Date.now()) {
          return {
            ok: false,
            status: 409,
            error: '该作品刚结束限时置顶，冷却期内暂不可再次置顶',
            cooldownUntil: formatBeijingTime(new Date(cooldownUntilMs)),
          };
        }
      }
      if (getInkBalance(db, req.user.id) < tier.costInk) {
        return { ok: false, status: 400, error: '墨滴余额不足' };
      }

      const t = nowIso();
      const boostId = uuidv4();
      const expiresAt = formatBeijingTime(new Date(Date.now() + tier.hours * 60 * 60 * 1000));
      const balance = debitInk(db, {
        userId: req.user.id,
        amount: tier.costInk,
        kind: 'project_boost',
        refType: 'project_boost',
        refId: boostId,
        note: '为《' + project.name + '》使用' + tier.title,
        createdAt: t,
      });
      if (balance === null) return { ok: false, status: 400, error: '墨滴余额不足' };
      db.prepare(
        'INSERT INTO project_boosts ' +
        '(id, project_id, booster_id, tier_key, cost_ink, started_at, expires_at, revoked_at, revoked_by, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)'
      ).run(boostId, project.id, req.user.id, tier.key, tier.costInk, t, expiresAt, t);
      return {
        ok: true,
        project,
        balance,
        boost: {
          id: boostId,
          projectId: project.id,
          tierKey: tier.key,
          costInk: tier.costInk,
          startedAt: t,
          expiresAt,
        },
      };
    });

    const outcome = boostTx.immediate();
    if (!outcome.ok) {
      if (outcome.cooldownUntil) {
        return res.status(outcome.status).json({ error: outcome.error, cooldownUntil: outcome.cooldownUntil });
      }
      return fail(res, outcome.status, outcome.error);
    }

    if (outcome.project.creator_id && outcome.project.creator_id !== req.user.id) {
      notifyUser(
        outcome.project.creator_id,
        req.user.id,
        req.user.username + ' 为你的作品《' + outcome.project.name + '》使用了限时置顶。',
        {
          kind: 'boost',
          title: '作品获得限时置顶',
          projectId: outcome.project.id,
          action: 'project',
        }
      );
    }
    return res.json({ ok: true, boost: outcome.boost, inkBalance: outcome.balance });
  });

  app.post('/wf/api/admin/projects/:id/boost/revoke', requireAdmin, (req, res) => {
    const revokeTx = db.transaction(() => {
      const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
      if (!project) return { ok: false, status: 404, error: '项目不存在' };
      const rows = db
        .prepare('SELECT id, booster_id FROM project_boosts b WHERE b.project_id = ? AND ' + ACTIVE_BOOST_CONDITION)
        .all(project.id);
      if (!rows.length) return { ok: false, status: 404, error: '该项目当前没有生效中的限时置顶' };
      const t = nowIso();
      db.prepare(
        'UPDATE project_boosts SET revoked_at = ?, revoked_by = ? WHERE project_id = ? ' +
        "AND revoked_at IS NULL AND expires_at > datetime('now', '+8 hours')"
      ).run(t, req.user.id, project.id);
      writeAudit(req.user.id, 'revoke_project_boost', 'project', project.id, {
        boostIds: rows.map((row) => row.id),
        revokedAt: t,
      });
      return { ok: true, project, rows, revokedAt: t };
    });

    const outcome = revokeTx.immediate();
    if (!outcome.ok) return fail(res, outcome.status, outcome.error);

    for (const row of outcome.rows) {
      if (!row.booster_id || row.booster_id === req.user.id) continue;
      notifyUser(
        row.booster_id,
        req.user.id,
        '管理员已撤回你对《' + outcome.project.name + '》使用的限时置顶。',
        {
          kind: 'boost',
          title: '限时置顶已撤回',
          projectId: outcome.project.id,
          action: 'project',
        }
      );
    }
    return res.json({
      ok: true,
      revokedCount: outcome.rows.length,
      revokedAt: outcome.revokedAt,
      boostIds: outcome.rows.map((row) => row.id),
    });
  });

  // ---------------- 段落文房赠礼 ----------------
  // 赠礼记录本身就是回执。同一用户同一次赠礼重试时只能命中原记录。
  const validGiftRequest = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
  const giftReceiptId = (userId, id) => uuidv5(JSON.stringify(['wf-gift', userId, id]), uuidv5.URL);
  app.post('/wf/api/continuations/:id/gifts', requireAuth, communityWriteLimiter, (req, res) => {
    const requestId = req.body?.requestId;
    if (requestId != null && !validGiftRequest(requestId)) return fail(res, 400, '赠礼请求编号不正确');
    const giftId = requestId ? giftReceiptId(req.user.id, requestId) : uuidv4();
    const gift = findGift(req.body?.giftKey);
    if (!gift) return fail(res, 400, '赠礼类型无效');
    const message = String(req.body?.message ?? '');
    if (checkMaxLength(res, message, MAX_GIFT_MESSAGE_LENGTH, '赠言')) return;

    const giftTx = db.transaction(() => {
      if (requestId) {
        const prior = db.prepare('SELECT * FROM continuation_gifts WHERE id = ? AND sender_id = ?')
          .get(giftId, req.user.id);
        if (prior) {
          if (prior.continuation_id !== req.params.id || prior.gift_key !== gift.key || prior.message !== message.trim()) {
            return { ok: false, status: 409, error: '这笔赠礼已送达，内容与当前选择不同，请核对墨滴流水' };
          }
          return { ok: true, replayed: true, senderBalance: getInkBalance(db, req.user.id) };
        }
      }
      const cont = db
        .prepare(
          'SELECT c.id, c.project_id, c.author_id, u.deleted_at AS author_deleted_at ' +
          'FROM continuations c LEFT JOIN users u ON u.id = c.author_id WHERE c.id = ?'
        )
        .get(req.params.id);
      if (!cont) return { ok: false, status: 404, error: '段落不存在' };
      if (!cont.author_id || cont.author_deleted_at) {
        return { ok: false, status: 400, error: '该段落作者无法接收赠礼' };
      }
      if (cont.author_id === req.user.id) return { ok: false, status: 400, error: '不能给自己送礼' };

      const dateKey = beijingDateKey();
      const spentToday = Number(
        db
          .prepare(
            'SELECT COALESCE(SUM(cost_ink), 0) AS total FROM continuation_gifts ' +
            'WHERE sender_id = ? AND recipient_id = ? AND date_key = ?'
          )
          .get(req.user.id, cont.author_id, dateKey).total || 0
      );
      if (spentToday + gift.costInk > maxDailyGiftInkToSameAuthor) {
        return { ok: false, status: 429, error: '今日向该作者赠礼已达上限，明天再来支持吧' };
      }
      if (getInkBalance(db, req.user.id) < gift.costInk) {
        return { ok: false, status: 400, error: '墨滴余额不足' };
      }

      const t = nowIso();
      const returnInk = giftReturnInk(gift);
      const senderBalance = debitInk(db, {
        userId: req.user.id,
        amount: gift.costInk,
        kind: 'gift_sent',
        refType: 'continuation_gift',
        refId: giftId,
        note: '赠送「' + gift.title + '」',
        createdAt: t,
      });
      if (senderBalance === null) return { ok: false, status: 400, error: '墨滴余额不足' };
      creditInk(db, {
        userId: cont.author_id,
        amount: returnInk,
        kind: 'gift_received',
        refType: 'continuation_gift',
        refId: giftId,
        note: '收到「' + gift.title + '」回礼',
        createdAt: t,
      });
      db.prepare(
        'INSERT INTO continuation_gifts ' +
        '(id, project_id, continuation_id, sender_id, recipient_id, gift_key, cost_ink, author_return_ink, message, date_key, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        giftId,
        cont.project_id,
        cont.id,
        req.user.id,
        cont.author_id,
        gift.key,
        gift.costInk,
        returnInk,
        message.trim(),
        dateKey,
        t
      );
      notifyUser(cont.author_id, req.user.id, req.user.username + ' 赠予你的段落「' + gift.title + '」。', {
        kind: 'gift',
        title: '收到文房赠礼',
        projectId: cont.project_id,
        action: 'project',
        targetId: cont.id,
      });
      return { ok: true, senderBalance };
    });

    const outcome = giftTx.immediate();
    if (!outcome.ok) return fail(res, outcome.status, outcome.error);

    const giftRow = db
      .prepare(
        'SELECT g.*, COALESCE(NULLIF(TRIM(cp.display_name), \'\'), u.username) AS sender_name ' +
        'FROM continuation_gifts g ' +
        'LEFT JOIN users u ON u.id = g.sender_id ' +
        'LEFT JOIN creator_profiles cp ON cp.user_id = g.sender_id ' +
        'WHERE g.id = ?'
      )
      .get(giftId);
    return res.json({
      ok: true,
      replayed: Boolean(outcome.replayed),
      gift: mapGiftRow(giftRow),
      inkBalance: outcome.senderBalance,
      continuationGiftSummary: getContinuationGiftSummary(db, req.params.id),
    });
  });

  app.get('/wf/api/continuations/:id/gifts', requireAuth, (req, res) => {
    const cont = db.prepare('SELECT id FROM continuations WHERE id = ?').get(req.params.id);
    if (!cont) return fail(res, 404, '段落不存在');
    if (req.query.requestId !== undefined) {
      if (!validGiftRequest(req.query.requestId)) return fail(res, 400, '赠礼请求编号不正确');
      const receipt = db.prepare('SELECT id FROM continuation_gifts WHERE id = ? AND sender_id = ? AND continuation_id = ?')
        .get(giftReceiptId(req.user.id, req.query.requestId), req.user.id, cont.id);
      return res.set('Cache-Control', 'no-store').json({
        giftId: receipt?.id || null,
        inkBalance: getInkBalance(db, req.user.id),
        continuationGiftSummary: getContinuationGiftSummary(db, cont.id),
      });
    }
    const items = db
      .prepare(
        'SELECT g.*, COALESCE(NULLIF(TRIM(cp.display_name), \'\'), u.username) AS sender_name ' +
        'FROM continuation_gifts g ' +
        'LEFT JOIN users u ON u.id = g.sender_id ' +
        'LEFT JOIN creator_profiles cp ON cp.user_id = g.sender_id ' +
        'WHERE g.continuation_id = ? ORDER BY g.created_at DESC, g.rowid DESC LIMIT 30'
      )
      .all(cont.id)
      .map(mapGiftRow);
    return res.json({ summary: getContinuationGiftSummary(db, cont.id), items });
  });
}

module.exports = {
  registerPracticeRoutes,
  getInkAccount,
  getInkBalance,
  getUnlockedPerkKeys,
  getUserPreferences,
  getCreatorPerkFields,
  getProjectBoostFields,
  getContinuationGiftSummaries,
  getContinuationGiftSummary,
  getPracticeOverview,
};
