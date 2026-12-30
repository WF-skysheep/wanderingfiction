const { createHash } = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const { createAIProvider } = require('./ai-provider');
const { createEmailProvider } = require('./email-provider');
const { maskEmail } = require('./email-auth');
const { createRateLimiter } = require('./rate-limit');
const {
  MAX_PROJECT_TEAM_MEMBERS,
  MAX_MESSAGE_LENGTH,
  SITE_ASSISTANT_CACHE_TTL_MS,
  SITE_ASSISTANT_CACHE_MAX_ENTRIES,
  PACA_REWARD_THRESHOLDS,
  CREATOR_COLLABORATION_STATUSES,
  CREATOR_COLLABORATION_LABELS,
  COLLABORATION_REQUEST_LABELS,
  COLLABORATION_REQUEST_STATUS_LABELS,
  NOTIFICATION_KINDS,
  NOTIFICATION_KIND_LABELS,
  NOTIFICATION_ACTIONS,
  NOTIFICATION_ACTION_LABELS,
  WRITING_AWARD_CATALOG,
  WRITING_AWARD_MAP,
  WORLD_CATEGORY_LABELS,
  resolveWriterLockTimeoutMs,
  nowIso,
  beijingEpochMs,
  beijingDateKey,
  beijingDateKeyFromTimestamp,
  computeWritingStreaks,
  getWritingAwardMeta,
  formatBeijingTime,
  fail,
  countEffectiveChars,
  compactTextPreview,
  cleanExpiredSessions,
  normalizeCreatorSpecialties,
  normalizeRecruitmentRoles,
  mapWorldEntry,
  formatWorldbookPlainText,
} = require('./wf-shared');
const { registerAuthAssistantRoutes } = require('./routes/auth-assistant');
const { registerCommunityRoutes } = require('./routes/community');
const { registerWorldbookRoutes } = require('./routes/worldbooks');
const { registerPacaRoutes } = require('./routes/paca');
const { registerLifeRoutes, getTodayCounts } = require('./routes/life');
const { registerStudioRoutes } = require('./routes/studio');
const { registerJournalRoutes } = require('./routes/journal');
const { registerPublicReadingRoutes, grantReading } = require('./routes/public-reading');
const { registerThingRoutes } = require('./routes/things');
const { registerSupportRoutes } = require('./routes/support');
const { registerProjectsCollaborationRoutes } = require('./routes/projects-collaboration');
const { registerAdminAccounts } = require('./routes/admin-accounts');
const { registerAdminContent } = require('./routes/admin-content');
const { registerDashboard } = require('./routes/admin-dashboard');
const { registerWritingAdminRoutes } = require('./routes/writing-admin');
const {
  DEFAULT_MAX_DAILY_PRACTICE_GRADES,
  DEFAULT_MAX_DAILY_CUSTOM_PROMPTS,
  PROJECT_BOOST_COOLDOWN_HOURS,
  MAX_DAILY_GIFT_INK_TO_SAME_AUTHOR,
} = require('./practice-catalog');
const {
  registerPracticeRoutes,
  getInkBalance,
  getUserPreferences,
  getCreatorPerkFields,
  getProjectBoostFields,
  getContinuationGiftSummaries,
  getPracticeOverview,
} = require('./routes/practice');

function createApp({
  db,
  aiProvider,
  emailProvider,
  requireRegisterEmail,
  requireEmailBinding,
  maxRegistrationsPerIp24h,
  corsOrigin,
  siteRoot,
  writerLockTimeoutMs,
  maxDailyPracticeGrades,
  maxDailyCustomPrompts,
  projectBoostCooldownHours,
  maxDailyGiftInkToSameAuthor,
  sampleStoryIds,
} = {}) {
  if (!db) throw new Error('db is required');
  if (typeof db.function === 'function') {
    db.function('effective_char_count', { deterministic: true }, (text) =>
      text == null ? 0 : countEffectiveChars(text)
    );
  }
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  const provider = aiProvider || createAIProvider(process.env);
  const mailProvider = emailProvider || createEmailProvider(process.env);
  // 注册是否强制邮箱唯一认证：显式参数 > 环境变量 > 线上生产或已配置发信时强制。
  // 本地跑既有测试脚本（未传 emailProvider 且非 production）默认关闭，保证历史脚本零改动全绿。
  const envRequireRegisterEmail = String(process.env.WF_REQUIRE_REGISTER_EMAIL || '').trim().toLowerCase();
  const resolvedRequireRegisterEmail = typeof requireRegisterEmail === 'boolean'
    ? requireRegisterEmail
    : (envRequireRegisterEmail === 'true' || envRequireRegisterEmail === '1'
      ? true
      : (envRequireRegisterEmail === 'false' || envRequireRegisterEmail === '0'
        ? false
        : (String(process.env.NODE_ENV || '').toLowerCase() === 'production' || mailProvider.configured === true)));
  // 普通用户强制绑定邮箱：显式参数 > 环境变量 > 跟随注册邮箱验证开关。
  const envRequireEmailBinding = String(process.env.WF_REQUIRE_EMAIL_BINDING || '').trim().toLowerCase();
  const resolvedRequireEmailBinding = typeof requireEmailBinding === 'boolean'
    ? requireEmailBinding
    : (envRequireEmailBinding === 'true' || envRequireEmailBinding === '1'
      ? true
      : (envRequireEmailBinding === 'false' || envRequireEmailBinding === '0'
        ? false
        : resolvedRequireRegisterEmail));
  const resolvedMaxRegPerIp24h = Number(maxRegistrationsPerIp24h ?? process.env.WF_MAX_REGISTRATIONS_PER_IP_24H) || 2;
  const resolvedSiteRoot = path.resolve(siteRoot || process.env.WF_SITE_ROOT || path.join(__dirname, '..'));
  const resolvedWriterLockTimeoutMs =
    Number.isFinite(Number(writerLockTimeoutMs)) && Number(writerLockTimeoutMs) > 0
      ? Number(writerLockTimeoutMs)
      : resolveWriterLockTimeoutMs(process.env.WF_WRITER_LOCK_TIMEOUT_HOURS);
  const writerLockTimeoutHours = Math.max(
    1,
    Math.round((resolvedWriterLockTimeoutMs / (60 * 60 * 1000)) * 10) / 10
  );
  // 练笔工坊与墨滴权益的可测试安全阀：显式参数 > 领域默认值。
  const resolvedMaxDailyPracticeGrades =
    Number.isFinite(Number(maxDailyPracticeGrades)) && Number(maxDailyPracticeGrades) > 0
      ? Math.trunc(Number(maxDailyPracticeGrades))
      : DEFAULT_MAX_DAILY_PRACTICE_GRADES;
  const resolvedMaxDailyCustomPrompts =
    Number.isFinite(Number(maxDailyCustomPrompts)) && Number(maxDailyCustomPrompts) > 0
      ? Math.trunc(Number(maxDailyCustomPrompts))
      : DEFAULT_MAX_DAILY_CUSTOM_PROMPTS;
  const resolvedProjectBoostCooldownHours =
    Number.isFinite(Number(projectBoostCooldownHours)) && Number(projectBoostCooldownHours) >= 0
      ? Number(projectBoostCooldownHours)
      : PROJECT_BOOST_COOLDOWN_HOURS;
  const resolvedMaxDailyGiftInkToSameAuthor =
    Number.isFinite(Number(maxDailyGiftInkToSameAuthor)) && Number(maxDailyGiftInkToSameAuthor) > 0
      ? Math.trunc(Number(maxDailyGiftInkToSameAuthor))
      : MAX_DAILY_GIFT_INK_TO_SAME_AUTHOR;

  // 限流：认证接口按 IP 防暴力破解；登录后写接口与 AI 接口优先按用户 ID 限流避免共享 NAT 误伤。
  const userOrIpKey = (req) => (req.user?.id ? `u:${req.user.id}` : '');
  const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 40, message: '登录尝试过于频繁，请稍后再试' });
  const aiLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 15, keyGenerator: userOrIpKey, message: 'AI 请求过于频繁，请稍后再试' });
  const assistantLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20, message: 'AI 助手请求过于频繁，请稍后再试' });
  const captchaLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30, message: '图形验证码获取过于频繁，请稍后再试' });
  const emailCodeLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 10, message: '验证码发送过于频繁，请稍后再试' });
  const communityWriteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 45,
    keyGenerator: userOrIpKey,
    message: '社区互动过于频繁，请稍后再试',
  });
  const writingWriteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 120,
    keyGenerator: userOrIpKey,
    message: '写作与编辑操作过于频繁，请稍后再试',
  });
  const assistantResponseCache = new Map();
  const assistantInFlight = new Map();
  const sessionById = db.prepare(
    `SELECT s.id, s.user_id, s.expires_at, u.username, u.role, u.email, u.email_normalized
     FROM sessions s
     JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL
     WHERE s.id = ?`
  );
  const deleteSession = db.prepare('DELETE FROM sessions WHERE id = ?');
  function assistantCacheKey(knowledgeVersion, currentPath, currentTitle, android, question) {
    const normalizedQuestion = String(question || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('zh-CN');
    return `${provider.name}\n${knowledgeVersion}\n${android ? 'android' : 'web'}\n${currentPath}\n${currentTitle}\n${normalizedQuestion}`;
  }

  function getCachedAssistantAnswer(key) {
    const cached = assistantResponseCache.get(key);
    if (!cached) return '';
    if (cached.expiresAt <= Date.now()) {
      assistantResponseCache.delete(key);
      return '';
    }
    return cached.answer;
  }

  function cacheAssistantAnswer(key, answer) {
    const now = Date.now();
    for (const [cachedKey, cached] of assistantResponseCache) {
      if (cached.expiresAt <= now) assistantResponseCache.delete(cachedKey);
    }
    while (assistantResponseCache.size >= SITE_ASSISTANT_CACHE_MAX_ENTRIES) {
      assistantResponseCache.delete(assistantResponseCache.keys().next().value);
    }
    assistantResponseCache.set(key, {
      answer,
      expiresAt: now + SITE_ASSISTANT_CACHE_TTL_MS,
    });
  }

  app.use('/wf/api/studio', express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    res.header('X-Content-Type-Options', 'nosniff');
    res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.path.startsWith('/wf/api')) {
      res.header('Cache-Control', 'no-store');
    }
    next();
  });
  const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  const rawSameSite = String(process.env.WF_COOKIE_SAMESITE || 'lax').trim().toLowerCase();
  const cookieSameSite = ['lax', 'strict', 'none'].includes(rawSameSite) ? rawSameSite : 'lax';
  const cookieSecure = cookieSameSite === 'none'
    ? true
    : String(process.env.WF_COOKIE_SECURE || (isProd ? 'true' : 'false')).trim().toLowerCase() !== 'false';
  const cookieDomain = String(process.env.WF_COOKIE_DOMAIN || '').trim() || undefined;

  const corsOrigins = new Set(String(corsOrigin || '').split(',').map(value => value.trim())
    .filter(value => /^https?:\/\//.test(value)));
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    const allowed = Boolean(origin && corsOrigins.has(origin));
    res.vary('Origin');
    if (allowed) {
      res.header('Access-Control-Allow-Origin', origin);
      res.header('Access-Control-Allow-Credentials', 'true');
      res.header('Access-Control-Allow-Headers', 'Content-Type, X-WF-Account');
      res.header('Access-Control-Expose-Headers', 'X-WF-Account');
      res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.status(allowed ? 204 : 403).end();
    if (!['GET', 'HEAD'].includes(req.method)) {
      const host = req.get('Host');
      const selfOrigin = host ? `${req.protocol}://${host}` : '';
      if (origin && !allowed && origin !== selfOrigin) {
        return fail(res, 403, '跨域请求来源未授权');
      }
      const secFetchSite = String(req.get('Sec-Fetch-Site') || '').trim().toLowerCase();
      if (secFetchSite === 'cross-site' && !allowed) {
        return fail(res, 403, '跨域请求来源未授权');
      }
      if (!origin) {
        const referer = req.get('Referer');
        if (referer) {
          let refOrigin = '';
          try { refOrigin = new URL(referer).origin; } catch { refOrigin = ''; }
          if (!refOrigin || (!corsOrigins.has(refOrigin) && refOrigin !== selfOrigin)) {
            return fail(res, 403, '跨域请求来源未授权');
          }
        }
      }
      const contentType = String(req.get('Content-Type') || '').trim().toLowerCase();
      if (contentType && !contentType.startsWith('application/json')) {
        return fail(res, 415, '请求内容类型必须为 application/json');
      }
    }
    next();
  });

  function attachUser(req, _res, next) {
    cleanExpiredSessions(db);
    const sessionId = req.cookies.wf_sid;
    req.user = null;
    if (!sessionId) return next();

    const session = sessionById.get(sessionId);
    if (!session) return next();
    if (session.expires_at < nowIso()) {
      deleteSession.run(session.id);
      return next();
    }

    // 只暴露脱敏邮箱与是否已绑定，完整邮箱不进入公开接口
    req.user = {
      id: session.user_id,
      username: session.username,
      role: session.role,
      emailBound: Boolean(session.email_normalized),
      emailMasked: session.email ? maskEmail(session.email) : null,
    };
    return next();
  }

  const EMAIL_BIND_REQUIRED_CODE = 'EMAIL_BIND_REQUIRED';
  const EMAIL_BIND_REQUIRED_WEB = '请先绑定主流邮箱后再使用本站功能';
  const EMAIL_BIND_REQUIRED_ANDROID = '请先在网页端（wanderingfiction.xyz/wf.html）登录后绑定主流邮箱，再回到 App 使用';

  // 登录和每次会话读取都使用数据库中的角色。管理员豁免不改变实际绑定状态。
  function needsEmailBinding(user) {
    return resolvedRequireEmailBinding && user.role !== 'admin' && !user.emailBound;
  }

  function isAndroidClient(req) {
    return /WanderingFictionAndroid/.test(String(req.get('user-agent') || ''));
  }

  function rejectUnboundEmail(req, res) {
    return res.status(403).json({
      error: isAndroidClient(req) ? EMAIL_BIND_REQUIRED_ANDROID : EMAIL_BIND_REQUIRED_WEB,
      code: EMAIL_BIND_REQUIRED_CODE,
    });
  }

  // 仅校验登录态：绑定邮箱、查询绑定状态、退出登录等门禁白名单路由使用
  function requireSession(req, res, next) {
    if (!req.user) return fail(res, 401, '请先登录');
    return next();
  }

  function requireAuth(req, res, next) {
    if (!req.user) return fail(res, 401, '请先登录');
    if (needsEmailBinding(req.user)) return rejectUnboundEmail(req, res);
    return next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user) return fail(res, 401, '请先登录');
    if (needsEmailBinding(req.user)) return rejectUnboundEmail(req, res);
    if (req.user.role !== 'admin') return fail(res, 403, '仅管理员可操作');
    return next();
  }

  function mapWritingDraft(row) {
    if (!row) return null;
    return {
      id: row.id,
      type: row.draft_type,
      projectId: row.project_id || '',
      openingMode: row.opening_mode || 'manual',
      title: row.title || '',
      content: row.content || '',
      aiRequirement: row.ai_requirement || '',
      ...(row.relay_note ? { relayNote:row.relay_note } : {}),
      // A private preference is not a grant. Only /continue grants the submitted line.
      ...(row.reading_choice ? { readingChoice: JSON.parse(row.reading_choice) } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      updatedAtEpochMs: beijingEpochMs(row.updated_at),
    };
  }

  function getWritingDraft(ownerId, type, projectId = '') {
    if (type === 'opening') {
      return db
        .prepare(
          `SELECT *
           FROM writing_drafts
           WHERE owner_id = ? AND draft_type = 'opening' AND project_id IS NULL`
        )
        .get(ownerId);
    }
    return db
      .prepare(
        `SELECT *
         FROM writing_drafts
         WHERE owner_id = ? AND draft_type = 'continuation' AND project_id = ?`
      )
      .get(ownerId, projectId);
  }

  // The stored timestamps have second precision. Compare the exact saved fields
  // and row identity, and scope a continuation to its current turn at the pen.
  function writingDraftSnapshot(ownerId, project = null) {
    const draft = mapWritingDraft(project
      ? getWritingDraft(ownerId, 'continuation', project.id)
      : getWritingDraft(ownerId, 'opening'));
    const contentVersion = draft ? createHash('sha256').update(JSON.stringify([
      draft.id, draft.openingMode, draft.title, draft.content, draft.aiRequirement,
      ...(draft.readingChoice ? [draft.readingChoice] : []),
      ...(draft.relayNote ? [draft.relayNote] : []),
    ])).digest('hex') : 'none';
    const version = project ? project.lock_version + ':' + contentVersion : contentVersion;
    return { draft, version };
  }

  function writingDraftConflict(ownerId, ifVersion, project = null) {
    if (ifVersion === undefined) return null; // older browser / Android
    const snapshot = writingDraftSnapshot(ownerId, project);
    if (ifVersion === snapshot.version) return null;
    return {
      code: project ? 'CONTINUATION_DRAFT_CHANGED' : 'OPENING_DRAFT_CHANGED',
      error: '账号草稿已有变化，请先选择使用哪一版',
      ...snapshot,
    };
  }

  const saveWritingDraftTx = db.transaction(({
    ownerId,
    type,
    projectId = null,
    openingMode = 'manual',
    title = '',
    content = '',
    aiRequirement = '',
    readingChoice = null,
    relayNote = null,
  }) => {
    const t = nowIso();
    if (type === 'opening') {
      db.prepare(
        `INSERT INTO writing_drafts
         (id, owner_id, draft_type, project_id, opening_mode, title, content, ai_requirement, created_at, updated_at, relay_note)
         VALUES (?, ?, 'opening', NULL, ?, ?, ?, ?, ?, ?, COALESCE(?, ''))
         ON CONFLICT(owner_id) WHERE draft_type = 'opening' DO UPDATE SET
           opening_mode = excluded.opening_mode,
           title = excluded.title,
           content = excluded.content,
           ai_requirement = excluded.ai_requirement,
           relay_note = COALESCE(?, writing_drafts.relay_note),
           updated_at = excluded.updated_at`
      ).run(uuidv4(), ownerId, openingMode, title, content, aiRequirement, t, t, relayNote, relayNote);
      return getWritingDraft(ownerId, 'opening', '');
    }
    db.prepare(
      `INSERT INTO writing_drafts
       (id, owner_id, draft_type, project_id, opening_mode, title, content, ai_requirement, created_at, updated_at, reading_choice, relay_note)
       VALUES (?, ?, 'continuation', ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, ''))
       ON CONFLICT(owner_id, project_id) WHERE draft_type = 'continuation' DO UPDATE SET
         opening_mode = excluded.opening_mode,
         title = excluded.title,
         content = excluded.content,
         ai_requirement = excluded.ai_requirement,
         reading_choice = COALESCE(excluded.reading_choice, writing_drafts.reading_choice),
         relay_note = COALESCE(?, writing_drafts.relay_note),
         updated_at = excluded.updated_at`
    ).run(uuidv4(), ownerId, projectId, openingMode, title, content, aiRequirement, t, t,
      readingChoice ? JSON.stringify(readingChoice) : null, relayNote, relayNote);
    return getWritingDraft(ownerId, 'continuation', projectId || '');
  });

  function saveWritingDraft(params) {
    return saveWritingDraftTx.immediate(params);
  }

  function deleteWritingDraft(ownerId, type, projectId = '') {
    if (type === 'opening') {
      db.prepare(
        `DELETE FROM writing_drafts
         WHERE owner_id = ? AND draft_type = 'opening' AND project_id IS NULL`
      ).run(ownerId);
      return;
    }
    db.prepare(
      `DELETE FROM writing_drafts
       WHERE owner_id = ? AND draft_type = 'continuation' AND project_id = ?`
    ).run(ownerId, projectId);
  }

  function formatAwardBadge(awardKey) {
    const meta = getWritingAwardMeta(awardKey);
    if (!meta) return null;
    return {
      key: meta.key,
      track: meta.track,
      threshold: meta.threshold,
      unit: meta.unit,
      title: meta.title,
      tier: meta.tier,
      description: meta.description,
    };
  }

  function getUserWritingMetrics(userId) {
    const rows = db
      .prepare(
        `SELECT COALESCE(effective_chars, effective_char_count(content)) AS words, created_at
         FROM continuations
         WHERE author_id = ?`
      )
      .all(userId);
    const todayKey = beijingDateKey();
    let totalWords = 0;
    let todayWords = 0;
    const dateKeys = [];
    for (const row of rows) {
      const words = Number(row.words || 0);
      totalWords += words;
      if (words > 0) {
        const dayKey = beijingDateKeyFromTimestamp(row.created_at);
        if (dayKey) {
          dateKeys.push(dayKey);
          if (dayKey === todayKey) todayWords += words;
        }
      }
    }
    const streaks = computeWritingStreaks(dateKeys, todayKey);
    return {
      totalWords,
      todayWords,
      paragraphCount: rows.length,
      activeDaysCount: streaks.activeDaysCount,
      currentStreak: streaks.currentStreak,
      longestStreak: streaks.longestStreak,
    };
  }

  const insertAwardStmt = db.prepare(
    `INSERT OR IGNORE INTO creator_writing_awards
     (user_id, award_key, unlocked_at, unlocked_words, unlocked_streak)
     VALUES (?, ?, ?, ?, ?)`
  );
  const existingAwardKeysStmt = db.prepare(
    'SELECT award_key FROM creator_writing_awards WHERE user_id = ?'
  );

  const syncUserWritingAwardsTx = db.transaction((userId, notify) => {
    const metrics = getUserWritingMetrics(userId);
    const existingKeys = new Set(existingAwardKeysStmt.all(userId).map((r) => r.award_key));
    const unlockedAt = nowIso();
    const newlyUnlocked = [];
    for (const award of WRITING_AWARD_CATALOG) {
      if (existingKeys.has(award.key)) continue;
      const hit =
        award.track === 'words'
          ? metrics.totalWords >= award.threshold
          : metrics.longestStreak >= award.threshold;
      if (!hit) continue;
      const info = insertAwardStmt.run(
        userId,
        award.key,
        unlockedAt,
        metrics.totalWords,
        metrics.longestStreak
      );
      if (info.changes > 0) {
        newlyUnlocked.push({
          ...formatAwardBadge(award.key),
          unlockedAt,
          unlockedWords: metrics.totalWords,
          unlockedStreak: metrics.longestStreak,
        });
      }
    }
    if (notify && newlyUnlocked.length) {
      const names = newlyUnlocked.map((item) => `「${item.title}」`).join('、');
      notifyUser(
        userId,
        null,
        `恭喜解锁写作勋章${names}，现已可在「写作勋章」中佩戴展示。`,
        {
          kind: 'award',
          title: newlyUnlocked.length === 1 ? `解锁写作称号：${newlyUnlocked[0].title}` : `解锁 ${newlyUnlocked.length} 枚写作勋章`,
          action: 'awards',
          targetId: newlyUnlocked[0].key,
        }
      );
    }
    return { metrics, newlyUnlocked };
  });

  function syncUserWritingAwards(userId, { notify = true } = {}) {
    if (!userId) {
      return {
        metrics: {
          totalWords: 0,
          todayWords: 0,
          paragraphCount: 0,
          activeDaysCount: 0,
          currentStreak: 0,
          longestStreak: 0,
        },
        newlyUnlocked: [],
      };
    }
    return syncUserWritingAwardsTx.immediate(userId, notify);
  }

  function getUserWritingAwardsPayload(userId) {
    const metrics = getUserWritingMetrics(userId);
    const unlockedRows = db
      .prepare(
        `SELECT award_key, unlocked_at, unlocked_words, unlocked_streak
         FROM creator_writing_awards
         WHERE user_id = ?`
      )
      .all(userId);
    const unlockedMap = new Map(unlockedRows.map((row) => [row.award_key, row]));
    const profileRow = db
      .prepare('SELECT equipped_award_key FROM creator_profiles WHERE user_id = ?')
      .get(userId);
    const rawEquipped = String(profileRow?.equipped_award_key || '').trim();
    const equippedKey = rawEquipped && unlockedMap.has(rawEquipped) && WRITING_AWARD_MAP.has(rawEquipped)
      ? rawEquipped
      : '';
    const awards = WRITING_AWARD_CATALOG.map((item) => {
      const unlockedRow = unlockedMap.get(item.key);
      const currentValue = item.track === 'words' ? metrics.totalWords : metrics.longestStreak;
      const progressPct = unlockedRow
        ? 100
        : Math.max(0, Math.min(99, Math.floor((currentValue / item.threshold) * 100)));
      return {
        key: item.key,
        track: item.track,
        threshold: item.threshold,
        unit: item.unit,
        title: item.title,
        tier: item.tier,
        description: item.description,
        unlocked: Boolean(unlockedRow),
        unlockedAt: unlockedRow?.unlocked_at || '',
        unlockedWords: Number(unlockedRow?.unlocked_words || 0),
        unlockedStreak: Number(unlockedRow?.unlocked_streak || 0),
        equipped: equippedKey === item.key,
        currentValue,
        remaining: unlockedRow ? 0 : Math.max(0, item.threshold - currentValue),
        progressPct,
      };
    });
    const nextWordAward = awards.find((item) => item.track === 'words' && !item.unlocked) || null;
    const nextStreakAward = awards.find((item) => item.track === 'streak' && !item.unlocked) || null;
    const unlockedCount = awards.filter((item) => item.unlocked).length;
    return {
      summary: {
        ...metrics,
        unlockedCount,
        totalCount: WRITING_AWARD_CATALOG.length,
        equippedAward: equippedKey ? formatAwardBadge(equippedKey) : null,
        nextWordAward,
        nextStreakAward,
      },
      awards,
    };
  }

  function mapCreatorProfile(row, viewerId, extra = {}) {
    if (!row) return null;
    const collaborationStatus = CREATOR_COLLABORATION_STATUSES.has(row.collaboration_status)
      ? row.collaboration_status
      : 'open';
    const equippedAward = extra.equippedAward !== undefined
      ? extra.equippedAward
      : (row.equipped_award_key ? formatAwardBadge(row.equipped_award_key) : null);
    const words = extra.metrics ? extra.metrics.totalWords : Number(row.word_count || 0);
    const currentStreak = extra.metrics ? extra.metrics.currentStreak : 0;
    const longestStreak = extra.metrics ? extra.metrics.longestStreak : 0;
    const profile = {
      id: row.id,
      username: row.username,
      displayName: row.display_name || row.username,
      bio: row.bio || '',
      specialties: normalizeCreatorSpecialties(row.specialties),
      collaborationStatus,
      collaborationStatusLabel: CREATOR_COLLABORATION_LABELS[collaborationStatus],
      equippedAward,
      equippedPracticeTitle: extra.equippedPracticeTitle || null,
      equippedNamecard: extra.equippedNamecard || null,
      receivedGiftsCount: Number(extra.receivedGiftsCount || 0),
      receivedGiftsInk: Number(extra.receivedGiftsInk || 0),
      unlockedAwardCount: extra.unlockedAwardCount !== undefined
        ? extra.unlockedAwardCount
        : Number(row.unlocked_award_count || 0),
      isSelf: row.id === viewerId,
      isFollowing: Boolean(row.is_following),
      stats: {
        projects: Number(row.project_count || 0),
        contributions: Number(row.contribution_count || 0),
        words,
        currentStreak,
        longestStreak,
        feedback: 0,
        helpfulFeedback: 0,
        followers: Number(row.follower_count || 0),
        following: Number(row.following_count || 0),
      },
      createdAt: row.created_at,
      updatedAt: row.profile_updated_at || '',
    };
    if (Array.isArray(extra.awards)) {
      profile.awards = extra.awards;
    }
    if (extra.inkBalance !== undefined) {
      profile.inkBalance = Number(extra.inkBalance || 0);
    }
    if (extra.archivedWorldbookCount !== undefined) {
      profile.archivedWorldbookCount = Number(extra.archivedWorldbookCount || 0);
    }
    return profile;
  }

  function getCreatorProfile(userId, viewerId) {
    const row = db
      .prepare(
        `SELECT u.id, u.username, u.created_at,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS display_name,
                COALESCE(cp.bio, '') AS bio,
                COALESCE(cp.specialties, '[]') AS specialties,
                COALESCE(cp.collaboration_status, 'open') AS collaboration_status,
                cp.updated_at AS profile_updated_at,
                EXISTS(
                  SELECT 1 FROM creator_follows cf
                  WHERE cf.follower_id = ? AND cf.followed_id = u.id
                ) AS is_following,
                (SELECT COUNT(*) FROM projects p WHERE p.creator_id = u.id) AS project_count,
                (SELECT COUNT(*) FROM continuations c WHERE c.author_id = u.id) AS contribution_count,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.followed_id = u.id) AS follower_count,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.follower_id = u.id) AS following_count
         FROM users u
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE u.id = ? AND u.deleted_at IS NULL`
      )
      .get(viewerId, userId);
    if (!row) return null;
    const awardData = getUserWritingAwardsPayload(row.id);
    const unlockedAwards = awardData.awards.filter((item) => item.unlocked);
    const archivedWorldbookCount = row.id === viewerId
      ? Number(db.prepare('SELECT COUNT(*) AS c FROM worldbooks WHERE owner_id = ?').get(row.id)?.c || 0)
      : undefined;
    const perkFields = getCreatorPerkFields(db, [row.id]).get(row.id) || {};
    return mapCreatorProfile(row, viewerId, {
      metrics: awardData.summary,
      equippedAward: awardData.summary.equippedAward,
      unlockedAwardCount: unlockedAwards.length,
      awards: unlockedAwards,
      archivedWorldbookCount,
      equippedPracticeTitle: perkFields.equippedPracticeTitle,
      equippedNamecard: perkFields.equippedNamecard,
      receivedGiftsCount: perkFields.receivedGiftsCount,
      receivedGiftsInk: perkFields.receivedGiftsInk,
      inkBalance: row.id === viewerId ? getInkBalance(db, row.id) : undefined,
    });
  }

  // 我发起或参与续写的作品：创作者本人发起的作品 + 我在其中写过任何一段的作品。
  // 安卓 v1.1.26 仍只读 id/name/status/continuationCount/authorCount 等既有字段，新增字段均为增量。
  function getCreatorProjects(userId) {
    return db
      .prepare(
        `SELECT p.id, p.name, p.status, p.created_at, p.updated_at,
                COUNT(c.id) AS continuation_count,
                COUNT(DISTINCT c.author_id) AS author_count,
                (p.creator_id = ?) AS is_creator,
                (SELECT COUNT(*) FROM continuations mine
                 WHERE mine.project_id = p.id AND mine.author_id = ?) AS my_count
         FROM projects p
         LEFT JOIN continuations c ON c.project_id = p.id
         WHERE p.creator_id = ?
            OR EXISTS (
              SELECT 1 FROM continuations joined
              WHERE joined.project_id = p.id AND joined.author_id = ?
            )
         GROUP BY p.id
         ORDER BY p.updated_at DESC, p.id DESC
         LIMIT 24`
      )
      .all(userId, userId, userId, userId)
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        continuationCount: Number(row.continuation_count || 0),
        authorCount: Number(row.author_count || 0),
        isCreator: row.is_creator === 1,
        myCount: Number(row.my_count || 0),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function getCreatorActivities({ viewerId, creatorId = '', limit = 50 }) {
  const scope = creatorId
      ? 'a.actor_id = ?'
      : `(a.actor_id IN (
           SELECT followed_id FROM creator_follows WHERE follower_id = ?
           UNION SELECT ?
         ) OR a.project_id IN (
           SELECT project_id FROM project_subscriptions WHERE subscriber_id = ?
         ))`;
    const params = creatorId
      ? [creatorId, limit]
      : [viewerId, viewerId, viewerId, limit];
    return db
      .prepare(
        `WITH activity AS (
           SELECT 'project' AS type, p.creator_id AS actor_id, p.id AS project_id,
                  p.name AS project_name, '' AS summary, '' AS category, p.created_at
           FROM projects p
           WHERE p.creator_id IS NOT NULL
           UNION ALL
           SELECT 'continuation', c.author_id, c.project_id, p.name,
                  SUBSTR(c.content, 1, 180), '', c.created_at
           FROM continuations c
           JOIN projects p ON p.id = c.project_id
           WHERE c.author_id IS NOT NULL
           UNION ALL
           SELECT 'revision', rv.editor_id, rv.project_id, p.name,
                  SUBSTR(rv.note, 1, 180), '', rv.created_at
           FROM continuation_revisions rv
           JOIN projects p ON p.id = rv.project_id
           WHERE rv.editor_id IS NOT NULL
           UNION ALL
           SELECT 'recruitment', p.creator_id, p.id, p.name,
                  SUBSTR(pr.pitch, 1, 180), pr.roles, pr.updated_at
           FROM project_recruitment pr
           JOIN projects p ON p.id = pr.project_id
           WHERE pr.is_open = 1
             AND p.status = 'in_progress'
             AND p.creator_id IS NOT NULL
         )
         SELECT a.type, a.actor_id, a.project_id, a.project_name, a.summary,
                a.category, a.created_at,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS actor_name
         FROM activity a
         JOIN users u ON u.id = a.actor_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE ${scope}
         ORDER BY a.created_at DESC, a.type ASC, a.project_id ASC
         LIMIT ?`
      )
      .all(...params)
      .map((row) => {
        let verb = `开启了《${row.project_name}》`;
        if (row.type === 'continuation') verb = `续写了《${row.project_name}》`;
        if (row.type === 'revision') verb = `修订了《${row.project_name}》的正文`;
        let summary = row.summary || '';
        if (row.type === 'recruitment') {
          verb = `为《${row.project_name}》开放了共创招募`;
          if (!summary) {
            const roles = normalizeRecruitmentRoles(row.category);
            summary = roles.length ? `正在寻找：${roles.join('、')}` : '';
          }
        }
        return {
          type: row.type,
          actorId: row.actor_id,
          actorName: row.actor_name,
          verb,
          projectId: row.project_id,
          projectName: row.project_name,
          summary,
          createdAt: row.created_at,
        };
      });
  }

  function listCreators(viewerId, query, limit, offset) {
    const escaped = String(query || '').trim().replace(/[\\%_]/g, '\\$&');
    const like = `%${escaped}%`;
    const searchArgs = [escaped, like, like, like, like];
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.created_at,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS display_name,
                COALESCE(cp.bio, '') AS bio,
                COALESCE(cp.specialties, '[]') AS specialties,
                COALESCE(cp.collaboration_status, 'open') AS collaboration_status,
                cp.updated_at AS profile_updated_at,
                EXISTS(
                  SELECT 1 FROM creator_follows cf
                  WHERE cf.follower_id = ? AND cf.followed_id = u.id
                ) AS is_following,
                (SELECT COUNT(*) FROM projects p WHERE p.creator_id = u.id) AS project_count,
                (SELECT COUNT(*) FROM continuations c WHERE c.author_id = u.id) AS contribution_count,
                COALESCE((SELECT SUM(COALESCE(c.effective_chars, effective_char_count(c.content))) FROM continuations c WHERE c.author_id = u.id), 0) AS word_count,
                (SELECT COUNT(*) FROM creator_writing_awards a WHERE a.user_id = u.id) AS unlocked_award_count,
                CASE
                  WHEN COALESCE(cp.equipped_award_key, '') <> ''
                    AND EXISTS(
                      SELECT 1 FROM creator_writing_awards a
                      WHERE a.user_id = u.id AND a.award_key = cp.equipped_award_key
                    )
                  THEN cp.equipped_award_key
                  ELSE ''
                END AS equipped_award_key,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.followed_id = u.id) AS follower_count,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.follower_id = u.id) AS following_count
         FROM users u
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE u.deleted_at IS NULL
           AND (? = '' OR
             u.username LIKE ? ESCAPE '\\' OR
             cp.display_name LIKE ? ESCAPE '\\' OR
             cp.bio LIKE ? ESCAPE '\\' OR
             cp.specialties LIKE ? ESCAPE '\\')
         ORDER BY CASE WHEN u.id = ? THEN 0 ELSE 1 END,
                  CASE COALESCE(cp.collaboration_status, 'open')
                    WHEN 'open' THEN 0 WHEN 'selective' THEN 1 ELSE 2 END,
                  follower_count DESC, contribution_count DESC, u.created_at ASC
         LIMIT ? OFFSET ?`
      )
      .all(viewerId, ...searchArgs, viewerId, limit, offset);
    const total = db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM users u
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE u.deleted_at IS NULL
           AND (? = '' OR
             u.username LIKE ? ESCAPE '\\' OR
             cp.display_name LIKE ? ESCAPE '\\' OR
             cp.bio LIKE ? ESCAPE '\\' OR
             cp.specialties LIKE ? ESCAPE '\\')`
      )
      .get(...searchArgs).count;
    const perkMap = getCreatorPerkFields(db, rows.map((row) => row.id));
    return {
      creators: rows.map((row) => {
        const fields = perkMap.get(row.id) || {};
        return mapCreatorProfile(row, viewerId, {
          equippedPracticeTitle: fields.equippedPracticeTitle,
          equippedNamecard: fields.equippedNamecard,
          receivedGiftsCount: fields.receivedGiftsCount,
          receivedGiftsInk: fields.receivedGiftsInk,
          inkBalance: row.id === viewerId ? getInkBalance(db, row.id) : undefined,
        });
      }),
      total: Number(total || 0),
      limit,
      offset,
    };
  }

  function listRecruitments(user, query, limit, offset) {
    const viewerId = user.id;
    const escaped = String(query || '').trim().replace(/[\\%_]/g, '\\$&');
    const like = `%${escaped}%`;
    const searchArgs = [escaped, like, like, like, like, like];
    const select = `
      SELECT p.id AS project_id, p.name AS project_name, p.creator_id,
             pr.pitch, pr.roles, pr.updated_at,
             u.username AS creator_username,
             COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS creator_name,
             (SELECT COUNT(*) + 1 FROM project_team_members tm
              WHERE tm.project_id = p.id) AS team_count,
             (SELECT COUNT(*) FROM continuations c
              WHERE c.project_id = p.id) AS continuation_count,
             EXISTS(
               SELECT 1 FROM project_team_members tm
               WHERE tm.project_id = p.id AND tm.user_id = ?
             ) AS is_team_member,
             EXISTS(
               SELECT 1 FROM project_collaboration_requests r
               WHERE r.project_id = p.id
                 AND r.requester_id = ?
                 AND r.request_type = 'application'
                 AND r.status = 'pending'
             ) AS has_pending_application
      FROM project_recruitment pr
      JOIN projects p ON p.id = pr.project_id
      JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
      LEFT JOIN creator_profiles cp ON cp.user_id = u.id
      WHERE pr.is_open = 1
        AND p.status = 'in_progress'
        AND (? = '' OR
          p.name LIKE ? ESCAPE '\\' OR
          pr.pitch LIKE ? ESCAPE '\\' OR
          pr.roles LIKE ? ESCAPE '\\' OR
          u.username LIKE ? ESCAPE '\\' OR
          cp.display_name LIKE ? ESCAPE '\\')
    `;
    const rows = db
      .prepare(
        `${select}
         ORDER BY pr.updated_at DESC, p.updated_at DESC, p.id ASC
         LIMIT ? OFFSET ?`
      )
      .all(viewerId, viewerId, ...searchArgs, limit, offset);
    const total = Number(
      db
        .prepare(
          `SELECT COUNT(*) AS count
           FROM project_recruitment pr
           JOIN projects p ON p.id = pr.project_id
           JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
           LEFT JOIN creator_profiles cp ON cp.user_id = u.id
           WHERE pr.is_open = 1
             AND p.status = 'in_progress'
             AND (? = '' OR
               p.name LIKE ? ESCAPE '\\' OR
               pr.pitch LIKE ? ESCAPE '\\' OR
               pr.roles LIKE ? ESCAPE '\\' OR
               u.username LIKE ? ESCAPE '\\' OR
               cp.display_name LIKE ? ESCAPE '\\')`
        )
        .get(...searchArgs).count || 0
    );
    return {
      recruitments: rows.map((row) => {
        const teamCount = Number(row.team_count || 0);
        const isOwner = row.creator_id === viewerId;
        const canManage = user.role === 'admin' || isOwner;
        const isTeamMember = row.is_team_member === 1;
        const hasPendingApplication = row.has_pending_application === 1;
        return {
          projectId: row.project_id,
          projectName: row.project_name,
          creatorId: row.creator_id,
          creatorName: row.creator_name || row.creator_username,
          creatorUsername: row.creator_username,
          pitch: row.pitch || '',
          roles: normalizeRecruitmentRoles(row.roles),
          teamCount,
          teamCapacity: MAX_PROJECT_TEAM_MEMBERS,
          continuationCount: Number(row.continuation_count || 0),
          isOwner,
          canManage,
          isTeamMember,
          hasPendingApplication,
          canApply: !canManage &&
            !isTeamMember &&
            !hasPendingApplication &&
            teamCount < MAX_PROJECT_TEAM_MEMBERS,
          updatedAt: row.updated_at,
        };
      }),
      total,
      limit,
      offset,
    };
  }

  function listProjectSubscriptions(userId) {
    return db
      .prepare(
        `SELECT p.id AS project_id, p.name AS project_name, p.status,
                p.creator_id, p.updated_at, ps.created_at AS subscribed_at,
                u.username AS creator_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username, '已删除用户')
                  AS creator_name,
                COUNT(DISTINCT c.id) AS continuation_count,
                COUNT(DISTINCT c.author_id) AS author_count,
                COALESCE(SUM(COALESCE(c.effective_chars, effective_char_count(c.content))), 0) AS character_count,
                (SELECT COUNT(*) FROM project_subscriptions project_stats
                 WHERE project_stats.project_id = p.id) AS subscriber_count,
                (SELECT SUBSTR(latest.content, 1, 400) FROM continuations latest
                 WHERE latest.project_id = p.id
                 ORDER BY latest.seq DESC LIMIT 1) AS latest_content
         FROM project_subscriptions ps
         JOIN projects p ON p.id = ps.project_id
         LEFT JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         LEFT JOIN continuations c ON c.project_id = p.id
         WHERE ps.subscriber_id = ?
         GROUP BY p.id, ps.subscriber_id
         ORDER BY p.updated_at DESC, ps.created_at DESC, p.id ASC
         LIMIT 200`
      )
      .all(userId)
      .map((row) => ({
        projectId: row.project_id,
        projectName: row.project_name,
        status: row.status,
        creatorId: row.creator_id || '',
        creatorName: row.creator_name || row.creator_username || '已删除用户',
        continuationCount: Number(row.continuation_count || 0),
        authorCount: Number(row.author_count || 0),
        characterCount: Number(row.character_count || 0),
        subscriberCount: Number(row.subscriber_count || 0),
        latestPreview: compactTextPreview(row.latest_content, 180),
        subscribedAt: row.subscribed_at,
        updatedAt: row.updated_at,
      }));
  }

  function collaborationDisplayName(row, prefix) {
    return row[`${prefix}_display_name`] || row[`${prefix}_username`] || '已删除用户';
  }

  function mapCollaborationRequest(row, user) {
    const canManage = user.role === 'admin' || row.project_creator_id === user.id;
    const pending = row.status === 'pending';
    return {
      id: row.id,
      projectId: row.project_id,
      projectName: row.project_name,
      requestType: row.request_type,
      requestTypeLabel: COLLABORATION_REQUEST_LABELS[row.request_type] || '合作请求',
      role: row.role || '协作者',
      message: row.message || '',
      status: row.status,
      statusLabel: COLLABORATION_REQUEST_STATUS_LABELS[row.status] || row.status,
      requesterId: row.requester_id,
      requesterName: collaborationDisplayName(row, 'requester'),
      recipientId: row.recipient_id,
      recipientName: collaborationDisplayName(row, 'recipient'),
      canRespond: pending && (
        (row.request_type === 'application' && canManage) ||
        (row.request_type === 'invitation' && row.recipient_id === user.id)
      ),
      canWithdraw: pending && row.requester_id === user.id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      respondedAt: row.responded_at || '',
    };
  }

  function collaborationRequestSelect(whereClause, prioritizeTarget = false) {
    return `
      SELECT r.*, p.name AS project_name, p.creator_id AS project_creator_id,
             ru.username AS requester_username,
             COALESCE(NULLIF(TRIM(rcp.display_name), ''), ru.username) AS requester_display_name,
             tu.username AS recipient_username,
             COALESCE(NULLIF(TRIM(tcp.display_name), ''), tu.username) AS recipient_display_name
      FROM project_collaboration_requests r
      JOIN projects p ON p.id = r.project_id
      JOIN users ru ON ru.id = r.requester_id AND ru.deleted_at IS NULL
      JOIN users tu ON tu.id = r.recipient_id AND tu.deleted_at IS NULL
      LEFT JOIN creator_profiles rcp ON rcp.user_id = ru.id
      LEFT JOIN creator_profiles tcp ON tcp.user_id = tu.id
      WHERE ${whereClause}
      ORDER BY ${prioritizeTarget ? '(r.id = ?) DESC,' : ''}
               CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,
               r.updated_at DESC, r.created_at DESC, r.id DESC
    `;
  }

  function getProjectRecruitment(projectId) {
    const row = db
      .prepare(
        `SELECT is_open, pitch, roles, updated_at
         FROM project_recruitment
         WHERE project_id = ?`
      )
      .get(projectId);
    return {
      isOpen: row?.is_open === 1,
      pitch: row?.pitch || '',
      roles: normalizeRecruitmentRoles(row?.roles || '[]'),
      updatedAt: row?.updated_at || '',
    };
  }

  function getProjectTeam(project) {
    const members = [];
    if (project.creator_id) {
      members.push({
        userId: project.creator_id,
        displayName: project.creator_display_name || project.creator_name || '已删除用户',
        username: project.creator_name || '',
        role: '发起人',
        isOwner: true,
        joinedAt: project.created_at || '',
      });
    }
    const rows = db
      .prepare(
        `SELECT tm.user_id, tm.role, tm.joined_at, u.username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS display_name
         FROM project_team_members tm
         JOIN users u ON u.id = tm.user_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE tm.project_id = ?
         ORDER BY tm.joined_at ASC`
      )
      .all(project.id);
    for (const row of rows) {
      if (row.user_id === project.creator_id) continue;
      members.push({
        userId: row.user_id,
        displayName: row.display_name || row.username,
        username: row.username,
        role: row.role || '协作者',
        isOwner: false,
        joinedAt: row.joined_at,
      });
    }
    return members;
  }

  function getProjectCollaborationRequests(project, user, requestId) {
    const canManage = user.role === 'admin' || project.creator_id === user.id;
    const where = canManage
      ? 'r.project_id = ?'
      : 'r.project_id = ? AND (r.requester_id = ? OR r.recipient_id = ?)';
    const params = canManage
      ? [project.id]
      : [project.id, user.id, user.id];
    // A notification can refer to a request outside the first 100. Prioritize it only
    // within the same project and the viewer's usual visibility constraints.
    if (requestId) params.push(requestId);
    return db
      .prepare(`${collaborationRequestSelect(where, Boolean(requestId))} LIMIT 100`)
      .all(...params)
      .map((row) => mapCollaborationRequest(row, user));
  }

  function getCollaborationCenter(user) {
    const memberships = db
      .prepare(
        `SELECT p.id AS project_id, p.name AS project_name, p.status,
                '发起人' AS role, 1 AS is_owner, p.created_at AS joined_at
         FROM projects p
         WHERE p.creator_id = ?
         UNION ALL
         SELECT p.id, p.name, p.status, tm.role, 0, tm.joined_at
         FROM project_team_members tm
         JOIN projects p ON p.id = tm.project_id
         WHERE tm.user_id = ? AND p.creator_id IS NOT ?
         ORDER BY joined_at DESC`
      )
      .all(user.id, user.id, user.id)
      .map((row) => ({
        projectId: row.project_id,
        projectName: row.project_name,
        projectStatus: row.status,
        role: row.role || '协作者',
        isOwner: row.is_owner === 1,
        joinedAt: row.joined_at,
      }));
    const requests = db
      .prepare(`${collaborationRequestSelect(
        'r.requester_id = ? OR r.recipient_id = ?'
      )} LIMIT 100`)
      .all(user.id, user.id)
      .map((row) => mapCollaborationRequest(row, user));
    const ownedProjects = db
      .prepare(
        `SELECT p.id, p.name, p.status,
                COALESCE(pr.is_open, 0) AS recruitment_open
         FROM projects p
         LEFT JOIN project_recruitment pr ON pr.project_id = p.id
         WHERE p.creator_id = ?
         ORDER BY p.updated_at DESC`
      )
      .all(user.id)
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        recruitmentOpen: row.recruitment_open === 1,
      }));
    return {
      memberships,
      incomingRequests: requests.filter(
        (request) => request.recipientId === user.id && request.status === 'pending'
      ),
      outgoingRequests: requests.filter((request) => request.requesterId === user.id),
      history: requests.filter((request) => request.status !== 'pending').slice(0, 50),
      ownedProjects,
    };
  }

  const insertMessageStmt = db.prepare(
    `INSERT INTO messages
     (id, user_id, from_admin_id, content, kind, title, project_id, action, target_id, comment_id,
      is_read, created_at, read_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL)`
  );

  function notifyUser(userId, senderId, content, metadata = {}) {
    if (!userId || !content) return;
    const kind = NOTIFICATION_KINDS.has(metadata.kind) ? metadata.kind : 'system';
    const action = NOTIFICATION_ACTIONS.has(metadata.action) ? metadata.action : '';
    insertMessageStmt.run(
      uuidv4(),
      userId,
      senderId || null,
      String(content).slice(0, MAX_MESSAGE_LENGTH),
      kind,
      String(metadata.title || '').trim().slice(0, 120),
      metadata.projectId || null,
      action,
      String(metadata.targetId || '').trim().slice(0, 120),
      action === 'comments' ? metadata.commentId || null : null,
      nowIso()
    );
  }

  const notifyUsersBatchTx = db.transaction((recipientIds, senderId, content, metadata) => {
    for (const userId of recipientIds) {
      notifyUser(userId, senderId, content, metadata);
    }
  });

  function notifyUsersBatch(recipientIds, senderId, content, metadata = {}) {
    const ids = Array.from(new Set((recipientIds || []).filter(Boolean)));
    if (!ids.length || !content) return;
    if (db.inTransaction) {
      for (const userId of ids) notifyUser(userId, senderId, content, metadata);
      return;
    }
    notifyUsersBatchTx.immediate(ids, senderId, content, metadata);
  }

  function projectParticipantIds(projectId) {
    return db
      .prepare(
        `SELECT creator_id AS user_id
         FROM projects
         WHERE id = ? AND creator_id IS NOT NULL
         UNION
         SELECT user_id
         FROM project_team_members
         WHERE project_id = ?`
      )
      .all(projectId, projectId)
      .map((row) => row.user_id)
      .filter(Boolean);
  }

  function notifyProjectParticipants(projectId, senderId, content, metadata = {}, excluded = []) {
    const skipped = new Set([senderId, ...excluded].filter(Boolean));
    const recipients = projectParticipantIds(projectId).filter((userId) => !skipped.has(userId));
    notifyUsersBatch(recipients, senderId, content, { ...metadata, projectId });
  }

  function notifyProjectSubscribers(projectId, senderId, content, metadata = {}, excluded = []) {
    const skipped = new Set([
      senderId,
      ...projectParticipantIds(projectId),
      ...excluded,
    ].filter(Boolean));
    const subscribers = db
      .prepare(
        `SELECT subscriber_id
         FROM project_subscriptions
         WHERE project_id = ?
         ORDER BY created_at ASC`
      )
      .all(projectId)
      .map((row) => row.subscriber_id)
      .filter((userId) => !skipped.has(userId));
    notifyUsersBatch(subscribers, senderId, content, { ...metadata, projectId });
  }

  // Run inside the successful write transaction. An author can take part
  // without ever subscribing or joining the team. Keep their direct reply
  // addressable even if another update arrives before they open the bell.
  const pendingRelay = db.prepare(`SELECT id,relay_parent_id FROM messages
    WHERE project_id=? AND user_id=? AND is_read=0 AND relay_count>0`);
  const addRelay = db.prepare(`INSERT INTO messages
    (id,user_id,from_admin_id,content,kind,title,project_id,action,target_id,is_read,created_at,relay_parent_id,relay_count)
    VALUES(?,?,?,?,'continuation',?,?,'project',?,0,?,?,1)`);
  const updateRelay = db.prepare(`UPDATE messages SET from_admin_id=?,content=?,title=?,target_id=?,
    created_at=?,relay_parent_id=?,relay_count=relay_count+1 WHERE id=?`);
  const moreRelay = db.prepare('UPDATE messages SET relay_count=relay_count+1,created_at=? WHERE id=?');
  function notifyNextLine(projectId, senderId, lineId, seq, now) {
    const previous = db.prepare('SELECT id,author_id FROM continuations WHERE project_id=? AND seq=?')
      .get(projectId, seq - 1);
    const project = db.prepare('SELECT name FROM projects WHERE id=?').get(projectId);
    const readers = db.prepare('SELECT subscriber_id FROM project_subscriptions WHERE project_id=?').pluck().all(projectId);
    const team = new Set(projectParticipantIds(projectId));
    const recipients = new Set([...team, ...readers, previous?.author_id]);
    recipients.delete(senderId);
    const author = db.prepare(`SELECT COALESCE(NULLIF(cp.display_name,''),u.username)
      FROM users u LEFT JOIN creator_profiles cp ON cp.user_id=u.id WHERE u.id=?`).pluck().get(senderId);
    for (const id of recipients) {
      if (!id) continue;
      const parentId = id === previous?.author_id ? previous.id : null;
      const pending = pendingRelay.get(projectId, id);
      if (pending?.relay_parent_id && !parentId) {
        moreRelay.run(now, pending.id);
        continue;
      }
      const title = parentId ? '你的故事有了下文' : team.has(id) ? '故事有了新段落' : '追更作品有了新段落';
      const content = parentId ? `${author} 接着你的第 ${seq - 1} 段，写下了《${project.name}》的第 ${seq} 段。`
        : `${author} 写下了《${project.name}》的第 ${seq} 段。`;
      if (pending) updateRelay.run(senderId, content, title, lineId, now, parentId, pending.id);
      else addRelay.run(uuidv4(), id, senderId, content, title, projectId, lineId, now, parentId);
    }
  }

  function mapMessage(row) {
    const legacyReview = row.action === 'reviews';
    const kind = legacyReview && row.review_paragraph ? 'comments' :
      NOTIFICATION_KINDS.has(row.kind) ? row.kind : 'system';
    const action = legacyReview && row.review_paragraph ? 'comments' :
      NOTIFICATION_ACTIONS.has(row.action) ? row.action : row.project_name ? 'project' : '';
    const senderName = row.sender_display_name || row.sender_username ||
      (row.from_admin_id ? '已删除用户' : '系统');
    const reply = Boolean(row.relay_parent_id);
    const updates = Number(row.relay_count);
    return {
      id: row.id,
      title: row.title || NOTIFICATION_KIND_LABELS[kind],
      content: row.content,
      kind,
      kindLabel: NOTIFICATION_KIND_LABELS[kind],
      projectId: row.project_id || '',
      projectName: row.project_name || '',
      action,
      actionLabel: reply ? '看看下文' : updates ? '读这一段' : NOTIFICATION_ACTION_LABELS[action] || '',
      ...(updates ? { relayCount:updates, relayReply:reply, relaySeq:row.relay_seq,
        previousEnd: (row.previous_end || '').trim(), nextStart: (row.next_start || '').trim() } : {}),
      // Keep targetId as the paragraph for older clients.
      ...(action === 'comments' ? { commentId: legacyReview ? row.target_id : row.comment_id || '' } : {}),
      targetId: legacyReview && row.review_paragraph ? row.review_paragraph :
        NOTIFICATION_ACTIONS.has(row.action) ? row.target_id || '' : '',
      isRead: row.is_read === 1,
      createdAt: row.created_at,
      readAt: row.read_at,
      senderName,
      fromAdminName: senderName,
    };
  }

  function getUserMessages(userId, { unreadOnly = false, limit = 200, offset = 0 } = {}) {
    const safeLimit = Math.max(1, Math.min(200, Math.trunc(Number(limit)) || 200));
    return db
      .prepare(
        `SELECT m.id, m.from_admin_id, m.content, m.kind, m.title, m.project_id,
                m.action, m.target_id, m.comment_id, m.is_read, m.created_at, m.read_at,
                m.relay_parent_id, m.relay_count, following.seq AS relay_seq,
                substr(previous.content,-48) AS previous_end, substr(following.content,1,64) AS next_start,
                u.username AS sender_username,
                cp.display_name AS sender_display_name,
                p.name AS project_name, review.continuation_id AS review_paragraph
         FROM messages m
         LEFT JOIN users u ON u.id = m.from_admin_id
         LEFT JOIN creator_profiles cp ON cp.user_id = m.from_admin_id
         LEFT JOIN projects p ON p.id = m.project_id
         LEFT JOIN continuations previous ON previous.id=m.relay_parent_id AND previous.project_id=m.project_id
         LEFT JOIN continuations following ON m.relay_count>0 AND following.id=m.target_id AND following.project_id=m.project_id
         LEFT JOIN continuation_reviews review ON m.action='reviews' AND review.id=m.target_id AND review.project_id=p.id AND review.content <> ''
         WHERE m.user_id = ? ${unreadOnly ? 'AND m.is_read = 0' : ''}
         ORDER BY m.created_at DESC, m.rowid DESC
         LIMIT ? OFFSET ?`
      )
      .all(userId, safeLimit, offset)
      .map(mapMessage);
  }

  function writeAudit(adminId, action, targetType, targetId, details) {
    db.prepare(
      'INSERT INTO audit_logs (id, admin_id, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uuidv4(), adminId, action, targetType, targetId || null, details ? JSON.stringify(details) : null, nowIso());
  }

  function notifyUserByProject(projectId, adminId, content) {
    const row = db.prepare('SELECT creator_id FROM projects WHERE id = ?').get(projectId);
    if (!row || !row.creator_id) return;
    notifyUser(row.creator_id, adminId, content, {
      kind: 'project',
      title: '项目状态更新',
      projectId,
      action: 'project',
    });
  }

  function getWorldbookById(worldbookId) {
    return db
      .prepare(
        `SELECT w.id, w.owner_id, w.title, w.genre, w.tone, w.premise, w.core_conflict, w.world_rules,
                w.linked_project_id, w.created_at, w.updated_at,
                p.name AS linked_project_name,
                u.username AS owner_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS owner_display_name
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         LEFT JOIN users u ON u.id = w.owner_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE w.id = ?`
      )
      .get(worldbookId);
  }

  function getOwnedWorldbook(worldbookId, userId) {
    const row = getWorldbookById(worldbookId);
    if (!row || row.owner_id !== userId) return null;
    return row;
  }

  function mapWorldbook(row) {
    return {
      id: row.id,
      ownerId: row.owner_id || '',
      ownerName: row.owner_display_name || row.owner_username || row.owner_name || '已删除用户',
      title: row.title,
      genre: row.genre || '',
      tone: row.tone || '',
      premise: row.premise || '',
      coreConflict: row.core_conflict || '',
      worldRules: row.world_rules || '',
      linkedProjectId: row.linked_project_id || '',
      linkedProjectName: row.linked_project_name || '',
      isPublic: true,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function projectHasOtherAuthors(projectId) {
    const row = db
      .prepare(
        `SELECT EXISTS(
           SELECT 1 FROM continuations c
           JOIN projects p ON p.id = c.project_id
           WHERE c.project_id = ?
             AND c.author_id IS NOT NULL
             AND c.author_id IS NOT p.creator_id
         ) AS has_others`
      )
      .get(projectId);
    return Number(row?.has_others || 0) === 1;
  }

  function getWorldbookCanonState(worldbookId) {
    const linkedProjects = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.created_at, p.updated_at,
                (SELECT COUNT(*) FROM continuations c WHERE c.project_id = p.id) AS continuation_count,
                EXISTS(
                  SELECT 1 FROM continuations c
                  WHERE c.project_id = p.id
                    AND c.author_id IS NOT NULL
                    AND c.author_id IS NOT p.creator_id
                ) AS has_other_authors
         FROM projects p
         WHERE p.worldbook_id = ?
         ORDER BY p.updated_at DESC, p.id DESC`
      )
      .all(worldbookId)
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        creatorId: row.creator_id || '',
        continuationCount: Number(row.continuation_count || 0),
        hasOtherAuthors: Number(row.has_other_authors || 0) === 1,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    const lockedProjects = linkedProjects.filter((p) => p.hasOtherAuthors);
    const counts = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM worldbook_revisions WHERE worldbook_id = ?) AS revisions_count,
           (SELECT COUNT(*) FROM worldbook_proposals WHERE worldbook_id = ? AND status = 'pending') AS pending_proposal_count`
      )
      .get(worldbookId, worldbookId);
    return {
      linkedProjects,
      locked: lockedProjects.length > 0,
      lockedProjectIds: lockedProjects.map((p) => p.id),
      lockedProjectNames: lockedProjects.map((p) => p.name),
      revisionsCount: Number(counts?.revisions_count || 0),
      pendingProposalCount: Number(counts?.pending_proposal_count || 0),
    };
  }

  function getWorldbookCanonStatesBatch(worldbookIds, { includeCounts = true } = {}) {
    const ids = Array.from(new Set((worldbookIds || []).filter(Boolean)));
    const result = new Map();
    for (const id of ids) {
      result.set(id, {
        linkedProjects: [],
        locked: false,
        lockedProjectIds: [],
        lockedProjectNames: [],
        revisionsCount: 0,
        pendingProposalCount: 0,
      });
    }
    if (!ids.length) return result;

    const placeholders = ids.map(() => '?').join(', ');
    const projectRows = db
      .prepare(
        `SELECT p.id, p.worldbook_id, p.name, p.status, p.creator_id, p.created_at, p.updated_at,
                (SELECT COUNT(*) FROM continuations c WHERE c.project_id = p.id) AS continuation_count,
                EXISTS(
                  SELECT 1 FROM continuations c
                  WHERE c.project_id = p.id
                    AND c.author_id IS NOT NULL
                    AND c.author_id IS NOT p.creator_id
                ) AS has_other_authors
         FROM projects p
         WHERE p.worldbook_id IN (${placeholders})
         ORDER BY p.updated_at DESC, p.id DESC`
      )
      .all(...ids);

    for (const row of projectRows) {
      const bucket = result.get(row.worldbook_id);
      if (!bucket) continue;
      const hasOtherAuthors = Number(row.has_other_authors || 0) === 1;
      bucket.linkedProjects.push({
        id: row.id,
        name: row.name,
        status: row.status,
        creatorId: row.creator_id || '',
        continuationCount: Number(row.continuation_count || 0),
        hasOtherAuthors,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      });
      if (hasOtherAuthors) {
        bucket.locked = true;
        bucket.lockedProjectIds.push(row.id);
        bucket.lockedProjectNames.push(row.name);
      }
    }

    if (includeCounts) {
      const revRows = db
        .prepare(
          `SELECT worldbook_id, COUNT(*) AS c
           FROM worldbook_revisions
           WHERE worldbook_id IN (${placeholders})
           GROUP BY worldbook_id`
        )
        .all(...ids);
      for (const row of revRows) {
        const bucket = result.get(row.worldbook_id);
        if (bucket) bucket.revisionsCount = Number(row.c || 0);
      }

      const propRows = db
        .prepare(
          `SELECT worldbook_id, COUNT(*) AS c
           FROM worldbook_proposals
           WHERE worldbook_id IN (${placeholders}) AND status = 'pending'
           GROUP BY worldbook_id`
        )
        .all(...ids);
      for (const row of propRows) {
        const bucket = result.get(row.worldbook_id);
        if (bucket) bucket.pendingProposalCount = Number(row.c || 0);
      }
    }

    return result;
  }

  function syncWorldbookLegacyLinkedProject(worldbookId) {
    if (!worldbookId) return;
    const latest = db
      .prepare('SELECT id FROM projects WHERE worldbook_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1')
      .get(worldbookId);
    db.prepare('UPDATE worldbooks SET linked_project_id = ? WHERE id = ?').run(latest?.id || null, worldbookId);
  }

  function recordWorldbookRevision({
    worldbookId,
    targetType,
    targetId = null,
    targetTitle = '',
    editorId,
    action = 'update',
    before = {},
    after = {},
    note = '',
  }) {
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO worldbook_revisions
       (id, worldbook_id, target_type, target_id, target_title, editor_id, action, before_json, after_json, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      worldbookId,
      targetType,
      targetId || null,
      String(targetTitle || '').slice(0, 120),
      editorId || null,
      action,
      JSON.stringify(before || {}),
      JSON.stringify(after || {}),
      String(note || '').trim().slice(0, 200),
      t
    );
    return id;
  }

  function notifyWorldbookCollaborators(worldbookId, actorId, text, meta = {}, excluded = []) {
    const skipped = new Set([actorId, ...excluded].filter(Boolean));
    const recipients = db
      .prepare(
        `SELECT DISTINCT c.author_id AS user_id
         FROM continuations c
         JOIN projects p ON p.id = c.project_id
         WHERE p.worldbook_id = ?
           AND c.author_id IS NOT NULL`
      )
      .all(worldbookId)
      .map((row) => row.user_id)
      .filter((userId) => !skipped.has(userId));
    notifyUsersBatch(recipients, actorId, text, {
      kind: meta.kind || 'worldbook',
      title: meta.title || '正典世界书已修订',
      projectId: meta.projectId || null,
      action: meta.action || 'worldbook',
      targetId: meta.targetId || worldbookId,
    });
  }

  function getWorldbookRevisions(worldbookId, limit = 60) {
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 60));
    return db
      .prepare(
        `SELECT r.id, r.worldbook_id, r.target_type, r.target_id, r.target_title,
                r.editor_id, r.action, r.before_json, r.after_json, r.note, r.created_at,
                u.username AS editor_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS editor_display_name
         FROM worldbook_revisions r
         LEFT JOIN users u ON u.id = r.editor_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE r.worldbook_id = ?
         ORDER BY r.created_at DESC, r.rowid DESC
         LIMIT ?`
      )
      .all(worldbookId, safeLimit)
      .map((row) => {
        let before = {};
        let after = {};
        try { before = JSON.parse(row.before_json || '{}'); } catch {}
        try { after = JSON.parse(row.after_json || '{}'); } catch {}
        return {
          id: row.id,
          worldbookId: row.worldbook_id,
          targetType: row.target_type,
          targetId: row.target_id || '',
          targetTitle: row.target_title || '',
          editorId: row.editor_id || '',
          editorName: row.editor_display_name || row.editor_username || '已删除用户',
          action: row.action,
          before,
          after,
          note: row.note || '',
          createdAt: row.created_at,
        };
      });
  }

  function getWorldbookProposals(worldbookId, viewer) {
    const book = db.prepare('SELECT owner_id FROM worldbooks WHERE id = ?').get(worldbookId);
    const isOwner = Boolean(book && viewer && book.owner_id === viewer.id);
    return db
      .prepare(
        `SELECT pr.id, pr.worldbook_id, pr.project_id, pr.proposer_id, pr.proposal_type,
                pr.target_entry_id, pr.category, pr.title, pr.content, pr.keywords,
                pr.reason, pr.status, pr.reviewer_id, pr.review_note, pr.created_at, pr.reviewed_at,
                p.name AS project_name,
                e.title AS target_entry_title,
                pu.username AS proposer_username,
                COALESCE(NULLIF(TRIM(pcp.display_name), ''), pu.username) AS proposer_display_name,
                ru.username AS reviewer_username,
                COALESCE(NULLIF(TRIM(rcp.display_name), ''), ru.username) AS reviewer_display_name
         FROM worldbook_proposals pr
         LEFT JOIN projects p ON p.id = pr.project_id
         LEFT JOIN worldbook_entries e ON e.id = pr.target_entry_id
         LEFT JOIN users pu ON pu.id = pr.proposer_id AND pu.deleted_at IS NULL
         LEFT JOIN creator_profiles pcp ON pcp.user_id = pu.id
         LEFT JOIN users ru ON ru.id = pr.reviewer_id AND ru.deleted_at IS NULL
         LEFT JOIN creator_profiles rcp ON rcp.user_id = ru.id
         WHERE pr.worldbook_id = ?
         ORDER BY CASE pr.status WHEN 'pending' THEN 0 ELSE 1 END ASC, pr.created_at DESC, pr.rowid DESC
         LIMIT 120`
      )
      .all(worldbookId)
      .map((row) => ({
        id: row.id,
        worldbookId: row.worldbook_id,
        projectId: row.project_id,
        projectName: row.project_name || '已删除作品',
        proposerId: row.proposer_id || '',
        proposerName: row.proposer_display_name || row.proposer_username || '已删除用户',
        proposalType: row.proposal_type,
        targetEntryId: row.target_entry_id || '',
        targetEntryTitle: row.target_entry_title || '',
        category: row.category,
        title: row.title,
        content: row.content,
        keywords: parseKeywords(row.keywords),
        reason: row.reason || '',
        status: row.status,
        reviewerId: row.reviewer_id || '',
        reviewerName: row.reviewer_id ? (row.reviewer_display_name || row.reviewer_username || '已删除用户') : '',
        reviewNote: row.review_note || '',
        createdAt: row.created_at,
        reviewedAt: row.reviewed_at || '',
        canReview: isOwner && row.status === 'pending',
        canWithdraw: Boolean(viewer && row.proposer_id === viewer.id && row.status === 'pending'),
      }));
  }

  function getProjectLegacyWorldbookNote(projectRow) {
    if (!projectRow) return null;
    const storedNote = String(projectRow.legacy_worldbook_note || '').trim();
    const storedTitle = String(projectRow.legacy_worldbook_title || '').trim();
    if (storedNote) {
      return {
        title: storedTitle || String(projectRow.worldbook_title || '').trim(),
        note: storedNote,
      };
    }
    const wbId = projectRow.worldbook_id || '';
    if (!wbId) return null;
    const book = getWorldbookById(wbId);
    if (!book) return null;
    const entries = getWorldbookEntries(book.id);
    const relations = getWorldbookRelations(book.id);
    const note = formatWorldbookPlainText(book, entries, relations);
    if (!note) return null;
    return {
      title: String(book.title || '').trim(),
      note,
    };
  }

  function snapshotProjectLegacyWorldbookNotesByOwner(ownerId) {
    const rows = db
      .prepare(
        `SELECT p.id AS project_id, w.id AS worldbook_id, w.title, w.genre, w.tone,
                w.premise, w.core_conflict, w.world_rules
         FROM projects p
         JOIN worldbooks w ON w.id = p.worldbook_id
         WHERE w.owner_id = ?
           AND COALESCE(p.legacy_worldbook_note, '') = ''`
      )
      .all(ownerId);
    if (!rows.length) return;
    const updateStmt = db.prepare(
      `UPDATE projects
       SET legacy_worldbook_title = ?, legacy_worldbook_note = ?
       WHERE id = ? AND COALESCE(legacy_worldbook_note, '') = ''`
    );
    const cache = new Map();
    for (const row of rows) {
      let formatted = cache.get(row.worldbook_id);
      if (!formatted) {
        const entries = getWorldbookEntries(row.worldbook_id);
        const relations = getWorldbookRelations(row.worldbook_id);
        formatted = {
          title: String(row.title || '').trim(),
          note: formatWorldbookPlainText(row, entries, relations),
        };
        cache.set(row.worldbook_id, formatted);
      }
      if (formatted.note) {
        updateStmt.run(formatted.title, formatted.note, row.project_id);
      }
    }
  }

  function getProjectWorldbookPayload(projectRow, viewer) {
    const wbId = projectRow?.worldbook_id || '';
    if (!wbId) return null;
    const book = getWorldbookById(wbId);
    if (!book) return null;
    const canon = getWorldbookCanonState(book.id);
    const entries = getWorldbookEntries(book.id);
    const relations = getWorldbookRelations(book.id);
    const siblingProjects = canon.linkedProjects.filter((p) => p.id !== projectRow.id);
    return {
      ...mapWorldbook(book),
      canEdit: Boolean(viewer && book.owner_id === viewer.id),
      canonLocked: canon.locked,
      lockedProjectNames: canon.lockedProjectNames,
      entryCount: entries.length,
      relationCount: relations.length,
      revisionsCount: canon.revisionsCount,
      pendingProposalCount: canon.pendingProposalCount,
      linkedProjects: canon.linkedProjects,
      siblingProjects,
      entries,
      relations,
    };
  }

  const attachProjectWorldbookTxInner = db.transaction((projectId, user, worldbookId) => {
    const project = db
      .prepare('SELECT id, name, creator_id, worldbook_id FROM projects WHERE id = ?')
      .get(projectId);
    if (!project) return { ok: false, code: 404, error: '项目不存在' };
    if (project.creator_id !== user.id) {
      return { ok: false, code: 403, error: '只有小说创建者可以挂载或调整世界书' };
    }
    const targetId = String(worldbookId || '').trim() || null;
    const prevId = project.worldbook_id || null;
    if (prevId === targetId) {
      return { ok: true, changed: false, worldbookId: targetId };
    }
    const hasOthers = projectHasOtherAuthors(project.id);
    if (hasOthers && prevId) {
      return {
        ok: false,
        code: 409,
        error: '该作品已有其他作者续写且已绑定世界书，为保护正典契约不可解绑或换绑',
      };
    }
    let targetBook = null;
    if (targetId) {
      targetBook = getOwnedWorldbook(targetId, user.id);
      if (!targetBook) {
        return { ok: false, code: 400, error: '只能挂载自己创建的世界书' };
      }
    }
    const t = nowIso();
    db.prepare('UPDATE projects SET worldbook_id = ?, worldbook_linked_at = ?, updated_at = ? WHERE id = ?').run(
      targetId,
      targetId ? t : null,
      t,
      project.id
    );
    if (prevId) syncWorldbookLegacyLinkedProject(prevId);
    if (targetId) {
      syncWorldbookLegacyLinkedProject(targetId);
      touchWorldbook(targetId);
    }
    if (hasOthers && !prevId && targetBook) {
      recordWorldbookRevision({
        worldbookId: targetBook.id,
        targetType: 'binding',
        targetId: project.id,
        targetTitle: project.name,
        editorId: user.id,
        action: 'attach_project',
        before: { projectId: project.id, worldbookId: null },
        after: { projectId: project.id, worldbookId: targetBook.id, worldbookTitle: targetBook.title },
        note: `为已有续写作品《${project.name}》补挂正典世界书《${targetBook.title}》`,
      });
      const relayAuthorIds = db
        .prepare('SELECT DISTINCT author_id FROM continuations WHERE project_id = ? AND author_id IS NOT NULL')
        .all(project.id)
        .map((r) => r.author_id);
      const recipients = Array.from(new Set([...projectParticipantIds(project.id), ...relayAuthorIds]))
        .filter((uid) => uid && uid !== user.id);
      notifyUsersBatch(
        recipients,
        user.id,
        `${user.username} 为《${project.name}》补挂了正典世界书《${targetBook.title}》，后续续写可参考其中设定，该世界书已进入正典防篡改保护。`,
        {
          kind: 'worldbook',
          title: '作品已补挂正典世界书',
          projectId: project.id,
          action: 'worldbook',
          targetId: targetBook.id,
        }
      );
    }
    return {
      ok: true,
      changed: true,
      worldbookId: targetId,
      canonLocked: hasOthers && Boolean(targetId),
    };
  });

  function attachProjectWorldbookTx(projectId, user, worldbookId) {
    return db.inTransaction
      ? attachProjectWorldbookTxInner(projectId, user, worldbookId)
      : attachProjectWorldbookTxInner.immediate(projectId, user, worldbookId);
  }

  function getWorldbookEntries(worldbookId) {
    return db
      .prepare(
        `SELECT id, category, title, content, keywords, sort_order, created_at, updated_at
         FROM worldbook_entries
         WHERE worldbook_id = ?
         ORDER BY CASE category
           WHEN 'character' THEN 1
           WHEN 'location' THEN 2
           WHEN 'faction' THEN 3
           WHEN 'timeline' THEN 4
           WHEN 'rule' THEN 5
           ELSE 6 END,
           sort_order ASC, created_at ASC`
      )
      .all(worldbookId)
      .map(mapWorldEntry);
  }

  function getWorldbookRelations(worldbookId) {
    return db
      .prepare(
        `SELECT r.id, r.source_entry_id, r.target_entry_id, r.label, r.description, r.created_at, r.updated_at,
                s.title AS source_title, t.title AS target_title
         FROM worldbook_relations r
         JOIN worldbook_entries s ON s.id = r.source_entry_id
         JOIN worldbook_entries t ON t.id = r.target_entry_id
         WHERE r.worldbook_id = ?
         ORDER BY r.created_at ASC`
      )
      .all(worldbookId)
      .map((row) => ({
        id: row.id,
        sourceEntryId: row.source_entry_id,
        sourceTitle: row.source_title,
        targetEntryId: row.target_entry_id,
        targetTitle: row.target_title,
        label: row.label,
        description: row.description || '',
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  // Return the working text and its optimistic version token from the same SQLite snapshot.
  const getContinuationRevisionContext = db.transaction((projectId, continuationId, user) => {
    const continuation = db
      .prepare(
        `SELECT c.id, c.project_id, c.author_id, c.content, c.seq, c.created_at,
                p.name AS project_name,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM continuations c
         JOIN projects p ON p.id = c.project_id
         LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE c.id = ? AND c.project_id = ?`
      )
      .get(continuationId, projectId);
    if (!continuation) return null;

    const revisionRows = db
      .prepare(
        `SELECT rv.id, rv.editor_id, rv.note, rv.created_at,
                effective_char_count(rv.before_content) AS before_length,
                effective_char_count(rv.after_content) AS after_length,
                SUBSTR(rv.before_content, 1, 180) AS before_preview,
                SUBSTR(rv.after_content, 1, 180) AS after_preview,
                u.username AS editor_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS editor_display_name
         FROM continuation_revisions rv
         LEFT JOIN users u ON u.id = rv.editor_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE rv.project_id = ? AND rv.continuation_id = ?
         ORDER BY rv.created_at DESC, rv.rowid DESC`
      )
      .all(projectId, continuationId);
    const revisions = revisionRows.map((row) => ({
      id: row.id,
      editorId: row.editor_id || '',
      editorName: row.editor_display_name || row.editor_username || '已删除用户',
      note: row.note,
      beforeLength: Number(row.before_length || 0),
      afterLength: Number(row.after_length || 0),
      beforePreview: compactTextPreview(row.before_preview, 180),
      afterPreview: compactTextPreview(row.after_preview, 180),
      createdAt: row.created_at,
    }));
    return {
      projectId: continuation.project_id,
      projectName: continuation.project_name,
      continuationId: continuation.id,
      continuationSeq: Number(continuation.seq || 0),
      authorId: continuation.author_id || '',
      authorName: continuation.author_display_name ||
        continuation.author_username ||
        '已删除用户',
      currentContent: continuation.content,
      revisionCount: revisions.length,
      canEdit: continuation.author_id === user.id,
      createdAt: continuation.created_at,
      revisions,
    };
  });

  function getProjectCollaboration(projectId, user, requestId = '') {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.worldbook_id,
                p.created_at, u.username AS creator_name,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS creator_display_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE p.id = ?`
      )
      .get(projectId);
    if (!project) return null;

    const worldbooks = [];

    const recruitment = getProjectRecruitment(project.id);
    const team = getProjectTeam(project);
    const requests = getProjectCollaborationRequests(project, user, requestId);
    const isTeamMember = team.some((member) => member.userId === user.id);
    const pendingApplication = requests.find(
      (request) =>
        request.requestType === 'application' &&
        request.requesterId === user.id &&
        request.status === 'pending'
    ) || null;
    const canManageTeam = user.role === 'admin' || project.creator_id === user.id;
    return {
      projectId: project.id,
      projectName: project.name,
      canManageTeam,
      worldbooks,
      recruitment,
      team,
      requests,
      isTeamMember,
      pendingApplication,
      canApply: project.status === 'in_progress' &&
        recruitment.isOpen &&
        !canManageTeam &&
        !isTeamMember &&
        !pendingApplication &&
        team.length < MAX_PROJECT_TEAM_MEMBERS,
    };
  }

  function touchWorldbook(worldbookId) {
    db.prepare('UPDATE worldbooks SET updated_at = ? WHERE id = ?').run(nowIso(), worldbookId);
  }

  function validateLinkedProject(projectId, userId) {
    if (!projectId) return null;
    return db.prepare('SELECT id, name FROM projects WHERE id = ? AND creator_id = ?').get(projectId, userId) || null;
  }

  function getOwnedWorldEntry(entryId, worldbookId, userId) {
    return db
      .prepare(
        `SELECT e.*
         FROM worldbook_entries e
         JOIN worldbooks w ON w.id = e.worldbook_id
         WHERE e.id = ? AND e.worldbook_id = ? AND w.owner_id = ?`
      )
      .get(entryId, worldbookId, userId);
  }

  function getOwnedWorldRelation(relationId, worldbookId, userId) {
    return db
      .prepare(
        `SELECT r.*
         FROM worldbook_relations r
         JOIN worldbooks w ON w.id = r.worldbook_id
         WHERE r.id = ? AND r.worldbook_id = ? AND w.owner_id = ?`
      )
      .get(relationId, worldbookId, userId);
  }

  function buildWorldbookAIContext(worldbook, entries, relations) {
    const chunks = [
      `世界书：${worldbook.title}`,
      `类型：${worldbook.genre || '未填写'}`,
      `气质：${worldbook.tone || '未填写'}`,
      `前提：${worldbook.premise || '未填写'}`,
      `核心冲突：${worldbook.core_conflict || '未填写'}`,
      `规则：${worldbook.world_rules || '未填写'}`,
    ];
    for (const entry of entries.slice(0, 120)) {
      chunks.push(`[${WORLD_CATEGORY_LABELS[entry.category] || entry.category}] ${entry.title}：${entry.content}`);
    }
    for (const relation of relations.slice(0, 200)) {
      chunks.push(`[关系] ${relation.sourceTitle} —${relation.label}→ ${relation.targetTitle}：${relation.description}`);
    }
    return chunks.join('\n').slice(0, 14000);
  }

  function getOwnedPacaDay(date, userId) {
    return db
      .prepare(
        `SELECT *
         FROM paca_days
         WHERE plan_date = ? AND owner_id = ?`
      )
      .get(date, userId);
  }

  function ensurePacaDay(date, userId) {
    const existing = getOwnedPacaDay(date, userId);
    if (existing) return existing;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT OR IGNORE INTO paca_days
       (id, owner_id, plan_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, userId, date, t, t);
    return getOwnedPacaDay(date, userId);
  }

  function mapPacaTaskRow(row) {
    return {
      id: row.id,
      title: row.title,
      description: row.description || '',
      plannedScore: Number(row.planned_score || 0),
      actualScore: row.actual_score === null ? null : Number(row.actual_score),
      completedAt: row.completed_at || '',
      evaluation: row.evaluation || '',
      reflection: row.reflection || '',
      improvement: row.improvement || '',
      sortOrder: Number(row.sort_order || 0),
      elapsedSeconds: Number(row.elapsed_seconds || 0),
      actionSessionCount: Number(row.action_session_count || 0),
      activeSessionId: row.active_session_id || '',
      activeStartedAt: row.active_started_at || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getPacaTasks(dayId) {
    if (!dayId) return [];
    return db
      .prepare(
        `SELECT t.*,
                COALESCE(agg.elapsed_seconds, 0) AS elapsed_seconds,
                COALESCE(agg.action_session_count, 0) AS action_session_count,
                agg.active_session_id,
                agg.active_started_at
         FROM paca_tasks t
         LEFT JOIN (
           SELECT task_id,
                  SUM(CASE WHEN ended_at IS NOT NULL THEN duration_seconds ELSE 0 END) AS elapsed_seconds,
                  SUM(CASE WHEN ended_at IS NOT NULL THEN 1 ELSE 0 END) AS action_session_count,
                  MAX(CASE WHEN ended_at IS NULL THEN id END) AS active_session_id,
                  MAX(CASE WHEN ended_at IS NULL THEN started_at END) AS active_started_at
           FROM paca_action_sessions
           WHERE task_id IN (SELECT id FROM paca_tasks WHERE day_id = ?)
           GROUP BY task_id
         ) agg ON agg.task_id = t.id
         WHERE t.day_id = ?
         ORDER BY t.sort_order ASC, t.created_at ASC`
      )
      .all(dayId, dayId)
      .map(mapPacaTaskRow);
  }

  function getPacaTasksBatch(dayIds) {
    const ids = Array.from(new Set((dayIds || []).filter(Boolean)));
    const map = new Map();
    for (const id of ids) map.set(id, []);
    if (!ids.length) return map;
    const placeholders = ids.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT t.*,
                COALESCE(agg.elapsed_seconds, 0) AS elapsed_seconds,
                COALESCE(agg.action_session_count, 0) AS action_session_count,
                agg.active_session_id,
                agg.active_started_at
         FROM paca_tasks t
         LEFT JOIN (
           SELECT task_id,
                  SUM(CASE WHEN ended_at IS NOT NULL THEN duration_seconds ELSE 0 END) AS elapsed_seconds,
                  SUM(CASE WHEN ended_at IS NOT NULL THEN 1 ELSE 0 END) AS action_session_count,
                  MAX(CASE WHEN ended_at IS NULL THEN id END) AS active_session_id,
                  MAX(CASE WHEN ended_at IS NULL THEN started_at END) AS active_started_at
           FROM paca_action_sessions
           WHERE task_id IN (SELECT id FROM paca_tasks WHERE day_id IN (${placeholders}))
           GROUP BY task_id
         ) agg ON agg.task_id = t.id
         WHERE t.day_id IN (${placeholders})
         ORDER BY t.sort_order ASC, t.created_at ASC`
      )
      .all(...ids, ...ids);
    for (const row of rows) {
      const bucket = map.get(row.day_id);
      if (bucket) bucket.push(mapPacaTaskRow(row));
    }
    return map;
  }

  function pacaReadiness(day, tasks) {
    const plannedScore = tasks.reduce((sum, task) => sum + task.plannedScore, 0);
    const hasActiveTimer = tasks.some((task) => task.activeSessionId);
    const plan = tasks.length > 0 && plannedScore === 100;
    const action = plan && !hasActiveTimer && tasks.every((task) =>
      task.actualScore !== null && task.actionSessionCount > 0
    );
    const check = tasks.length > 0 && tasks.every((task) =>
      task.evaluation.trim() && task.reflection.trim() && task.improvement.trim()
    );
    const award = Boolean(
      day &&
      String(day.reward_60 || '').trim() &&
      String(day.reward_80 || '').trim() &&
      String(day.reward_100 || '').trim()
    );
    return {
      plan,
      action,
      check,
      award,
      complete: plan && action && check && award,
    };
  }

  function buildPacaDayPayload(day, date, preloadedTasks = null) {
    const tasks = Array.isArray(preloadedTasks) ? preloadedTasks : getPacaTasks(day?.id);
    const plannedScore = tasks.reduce((sum, task) => sum + task.plannedScore, 0);
    const actualScore = tasks.reduce((sum, task) => sum + (task.actualScore === null ? 0 : task.actualScore), 0);
    const elapsedSeconds = tasks.reduce((sum, task) => sum + task.elapsedSeconds, 0);
    const readiness = pacaReadiness(day, tasks);
    const activeTask = tasks.find((task) => task.activeSessionId) || null;
    const isFuture = date > beijingDateKey();
    return {
      id: day?.id || '',
      date,
      isFuture,
      tasks,
      totals: {
        plannedScore,
        actualScore,
        elapsedSeconds,
        taskCount: tasks.length,
        scoredTaskCount: tasks.filter((task) => task.actualScore !== null).length,
        checkedTaskCount: tasks.filter((task) =>
          task.evaluation.trim() && task.reflection.trim() && task.improvement.trim()
        ).length,
      },
      readiness,
      activeTimer: activeTask ? {
        sessionId: activeTask.activeSessionId,
        taskId: activeTask.id,
        taskTitle: activeTask.title,
        startedAt: activeTask.activeStartedAt,
        elapsedSeconds: activeTask.elapsedSeconds,
      } : null,
      awards: PACA_REWARD_THRESHOLDS.map((threshold) => ({
        threshold,
        description: String(day?.[`reward_${threshold}`] || ''),
        unlocked: actualScore >= threshold,
        claimedAt: String(day?.[`claimed_${threshold}_at`] || ''),
      })),
      report: String(day?.daily_report || ''),
      reportGeneratedAt: String(day?.report_generated_at || ''),
      canGenerateReport: readiness.complete && !isFuture,
      createdAt: String(day?.created_at || ''),
      updatedAt: String(day?.updated_at || ''),
    };
  }

  function computeLockExpiresAt(project, draftUpdatedAt = '') {
    if (!project || project.status !== 'in_progress' || !project.current_writer_id) {
      return { claimedAt: null, lockExpiresAt: null };
    }
    const claimedAt = project.claimed_at || project.updated_at || null;
    const lastActiveMs = Math.max(
      beijingEpochMs(claimedAt),
      beijingEpochMs(draftUpdatedAt || project.writer_draft_updated_at)
    );
    return {
      claimedAt,
      lockExpiresAt: lastActiveMs > 0
        ? formatBeijingTime(new Date(lastActiveMs + resolvedWriterLockTimeoutMs))
        : null,
    };
  }

  const selectExpiredLockByProjectStmt = db.prepare(
    `SELECT p.id, p.name, p.current_writer_id, p.claimed_at, p.updated_at,
            d.updated_at AS draft_updated_at
     FROM projects p
     LEFT JOIN writing_drafts d
       ON d.owner_id = p.current_writer_id
      AND d.draft_type = 'continuation'
      AND d.project_id = p.id
     WHERE p.id = ? AND p.status = 'in_progress' AND p.current_writer_id IS NOT NULL`
  );
  const selectAllExpiredLocksStmt = db.prepare(
    `SELECT p.id, p.name, p.current_writer_id, p.claimed_at, p.updated_at,
            d.updated_at AS draft_updated_at
     FROM projects p
     LEFT JOIN writing_drafts d
       ON d.owner_id = p.current_writer_id
      AND d.draft_type = 'continuation'
      AND d.project_id = p.id
     WHERE p.status = 'in_progress' AND p.current_writer_id IS NOT NULL`
  );
  const releaseLockUpdateStmt = db.prepare(
    `UPDATE projects
     SET current_writer_id = NULL, claimed_at = NULL, lock_version = lock_version + 1, updated_at = ?
     WHERE id = ? AND current_writer_id = ? AND status = 'in_progress'`
  );

  // Called inside the same immediate transaction as the write. A failed
  // handoff must roll back the write as well.
  function releaseWritingPen(projectId, ownerId, at = nowIso()) {
    if (releaseLockUpdateStmt.run(at, projectId, ownerId).changes !== 1) {
      throw new Error('未能移交续写权');
    }
  }

  function expiredSince(row, nowMs) {
    const activeAt = row.draft_updated_at && beijingEpochMs(row.draft_updated_at) > beijingEpochMs(row.claimed_at || row.updated_at)
      ? row.draft_updated_at
      : (row.claimed_at || row.updated_at);
    const activeMs = beijingEpochMs(activeAt);
    return activeMs > 0 && nowMs - activeMs >= resolvedWriterLockTimeoutMs ? activeAt : null;
  }

  // Checking the pen must never reserve it, release a lock, or send a notice.
  function penState(projectId, viewer) {
    const row = selectExpiredLockByProjectStmt.get(projectId);
    if (!row || expiredSince(row, Date.now())) return 'open';
    return row.current_writer_id === viewer ? 'mine' : 'held';
  }

  let lastGlobalLockSweepMs = 0;
  const GLOBAL_LOCK_SWEEP_INTERVAL_MS = Math.min(3000, Math.max(200, Math.floor(resolvedWriterLockTimeoutMs / 4)));

  const releaseExpiredWriterLocksTx = db.transaction((projectId = '') => {
    const nowMs = Date.now();
    const candidates = projectId
      ? selectExpiredLockByProjectStmt.all(projectId)
      : selectAllExpiredLocksStmt.all();

    const released = [];
    const nowText = nowIso();
    for (const row of candidates) {
      const lastActiveText = expiredSince(row, nowMs);
      if (!lastActiveText) continue;

      const updated = releaseLockUpdateStmt.run(nowText, row.id, row.current_writer_id);
      if (!updated.changes) continue;

      released.push({ projectId: row.id, userId: row.current_writer_id });
      writeAudit(null, 'writer_lock_auto_released', 'project', row.id, {
        releasedUserId: row.current_writer_id,
        lastActiveAt: lastActiveText,
        timeoutHours: writerLockTimeoutHours,
      });
      notifyUser(
        row.current_writer_id,
        null,
        `《${row.name}》超过 ${writerLockTimeoutHours} 小时未继续编辑，续写权已自动释放给其他作者；你未提交的草稿仍保存在账号中。`,
        {
          kind: 'project',
          title: '续写权已超时自动释放',
          projectId: row.id,
          action: 'project',
        }
      );
    }
    return released;
  });

  function releaseExpiredWriterLocks(projectId = '', { force = false } = {}) {
    if (!projectId && !force) {
      const nowMs = Date.now();
      if (nowMs - lastGlobalLockSweepMs < GLOBAL_LOCK_SWEEP_INTERVAL_MS) {
        return [];
      }
      lastGlobalLockSweepMs = nowMs;
    }
    if (db.inTransaction) return releaseExpiredWriterLocksTx(projectId);
    // Avoid acquiring write lock if no candidate is actually expired.
    const candidates = projectId
      ? selectExpiredLockByProjectStmt.all(projectId)
      : selectAllExpiredLocksStmt.all();
    const nowMs = Date.now();
    const hasExpired = candidates.some(row => expiredSince(row, nowMs));
    if (!hasExpired) return [];
    return releaseExpiredWriterLocksTx.immediate(projectId);
  }

  function getHomeOverview(userId) {
    const date = beijingDateKey();
    // 仅扫描作者在相邻日期内的记录。旧时间戳可能带时区，与勋章统计一样按北京时间归日。
    const recent = db.prepare(
      `SELECT created_at, COALESCE(effective_chars, effective_char_count(content)) AS words
         FROM continuations
        WHERE author_id = ? AND created_at >= date(?, '-1 day') AND created_at < date(?, '+2 days')`
    );
    let todayWords = 0;
    for (const row of recent.iterate(userId, date, date)) {
      if (beijingDateKeyFromTimestamp(row.created_at) === date) todayWords += Number(row.words || 0);
    }
    return {
      date,
      todayWords,
      day: getTodayCounts(db, userId, date),
      practice: getPracticeOverview(db, userId),
    };
  }

  function getCreatorWorkspace(user, view = '') {
    releaseExpiredWriterLocks();
    if (view === 'drafts') {
      // The desk needs a private index, never the manuscript or its byline.
      const openingDraft = db.prepare(`SELECT title FROM writing_drafts
        WHERE owner_id = ? AND draft_type = 'opening' AND project_id IS NULL`).get(user.id);
      const drafts = db.prepare(`SELECT p.id AS projectId, p.name AS projectName,
          p.current_writer_id IS ? AND p.status = 'in_progress' AS writing,
          effective_char_count(COALESCE(d.content, '')) AS chars
        FROM projects p LEFT JOIN writing_drafts d ON d.project_id = p.id
          AND d.draft_type = 'continuation' AND d.owner_id = ?
        WHERE (p.current_writer_id = ? AND p.status = 'in_progress') OR d.id IS NOT NULL
        ORDER BY COALESCE(d.updated_at, p.updated_at) DESC, p.id`).all(user.id, user.id, user.id);
      return { openingDraft: openingDraft || null, drafts };
    }
    // The default response is shared with the private desk and existing clients.
    // In the lobby only read the titles needed to reopen each draft.
    if (view === 'lobby') {
      const opening = db.prepare(`SELECT updated_at FROM writing_drafts
        WHERE owner_id = ? AND draft_type = 'opening' AND project_id IS NULL`).get(user.id);
      const activeWriting = db.prepare(`SELECT p.id AS projectId, p.name AS projectName
        FROM projects p LEFT JOIN writing_drafts d ON d.project_id = p.id
          AND d.draft_type = 'continuation' AND d.owner_id = p.current_writer_id
        WHERE p.current_writer_id = ? AND p.status = 'in_progress'
        ORDER BY COALESCE(d.updated_at, p.updated_at) DESC, p.id`).all(user.id);
      return {
        writingAwards: getUserWritingAwardsPayload(user.id).summary,
        activeWriting,
        openingDraft: opening ? { updatedAtEpochMs: beijingEpochMs(opening.updated_at) } : null,
      };
    }
    const date = beijingDateKey();
    const openingDraft = getWritingDraft(user.id, 'opening');
    const activeWriting = db
      .prepare(
        `SELECT p.id AS project_id, p.name AS project_name, p.status AS status,
                p.current_writer_id AS current_writer_id, p.claimed_at AS claimed_at,
                p.updated_at AS project_updated_at,
                d.content AS draft_content, d.updated_at AS draft_updated_at,
                COUNT(c.id) AS continuation_count,
                COALESCE(SUM(COALESCE(c.effective_chars, effective_char_count(c.content))), 0) AS character_count
         FROM projects p
         LEFT JOIN writing_drafts d
           ON d.owner_id = ?
          AND d.draft_type = 'continuation'
          AND d.project_id = p.id
         LEFT JOIN continuations c ON c.project_id = p.id
         WHERE p.current_writer_id = ? AND p.status = 'in_progress'
         GROUP BY p.id, d.id
         ORDER BY COALESCE(d.updated_at, p.updated_at) DESC`
      )
      .all(user.id, user.id)
      .map((row) => {
        const lockInfo = computeLockExpiresAt(
          {
            status: row.status,
            current_writer_id: row.current_writer_id,
            claimed_at: row.claimed_at,
            updated_at: row.project_updated_at,
          },
          row.draft_updated_at
        );
        return {
          projectId: row.project_id,
          projectName: row.project_name,
          projectUpdatedAt: row.project_updated_at,
          claimedAt: lockInfo.claimedAt,
          lockExpiresAt: lockInfo.lockExpiresAt,
          continuationCount: Number(row.continuation_count || 0),
          characterCount: Number(row.character_count || 0),
          draftCharacterCount: countEffectiveChars(row.draft_content),
          draftPreview: compactTextPreview(row.draft_content),
          draftUpdatedAt: row.draft_updated_at || '',
          draftUpdatedAtEpochMs: beijingEpochMs(row.draft_updated_at),
        };
      });
    const pacaDay = buildPacaDayPayload(getOwnedPacaDay(date, user.id), date);
    const unreadCount = Number(
      db.prepare(
        'SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND is_read = 0'
      ).get(user.id).c || 0
    );
    const unreadMessages = getUserMessages(user.id, { unreadOnly: true, limit: 3 });
    const writingAwards = getUserWritingAwardsPayload(user.id).summary;

    return {
      date,
      generatedAt: nowIso(),
      writingAwards,
      openingDraft: openingDraft ? {
        title: openingDraft.title || '',
        openingMode: openingDraft.opening_mode || 'manual',
        characterCount: countEffectiveChars(openingDraft.content),
        preview: compactTextPreview(openingDraft.content),
        updatedAt: openingDraft.updated_at,
        updatedAtEpochMs: beijingEpochMs(openingDraft.updated_at),
      } : null,
      activeWriting,
      todayPaca: {
        date,
        totals: pacaDay.totals,
        readiness: pacaDay.readiness,
        activeTimer: pacaDay.activeTimer,
        tasks: pacaDay.tasks.slice(0, 5).map((task) => ({
          id: task.id,
          title: task.title,
          plannedScore: task.plannedScore,
          actualScore: task.actualScore,
          elapsedSeconds: task.elapsedSeconds,
          activeSessionId: task.activeSessionId,
        })),
      },
      unreadCount,
      unreadMessages,
    };
  }

  function getFlowSummary(user) {
    const date = beijingDateKey();
    const workspace = getCreatorWorkspace(user);
    const collaboration = getCollaborationCenter(user);
    const pacaTotals = workspace.todayPaca.totals;
    const worldbooks = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE
                  WHEN w.linked_project_id IS NOT NULL
                    OR EXISTS(SELECT 1 FROM projects p WHERE p.worldbook_id = w.id)
                  THEN 1 ELSE 0 END), 0) AS linked
         FROM worldbooks w
         WHERE w.owner_id = ?`
      )
      .get(user.id);
    const topMemberships = collaboration.memberships.slice(0, 20);
    const projectIds = topMemberships.map((p) => p.projectId);
    const boundProjectSet = new Set();
    if (projectIds.length) {
      const ph = projectIds.map(() => '?').join(', ');
      const boundRows = db
        .prepare(`SELECT id FROM projects WHERE id IN (${ph}) AND worldbook_id IS NOT NULL`)
        .all(...projectIds);
      for (const r of boundRows) boundProjectSet.add(r.id);
    }
    const projectStats = topMemberships.map((project) => ({
      id: project.projectId,
      name: project.projectName,
      role: project.role,
      status: project.projectStatus,
      worldbookCount: boundProjectSet.has(project.projectId) ? 1 : 0,
    }));
    const activeProjectCount = projectStats.filter((p) => p.status === 'in_progress').length;
    const focusId = workspace.activeWriting[0]?.projectId ||
      projectStats[0]?.id || '';
    const focusProject = projectStats.find((project) => project.id === focusId) || null;

    return {
      date,
      next: focusProject ? 'novel' : 'paca',
      steps: [
        {
          id: 'worldbook',
          phase: '归档',
          label: '历史世界书',
          detail: `${Number(worldbooks.total || 0)} 本历史归档（只读）`,
          count: Number(worldbooks.total || 0),
        },
        {
          id: 'novel',
          phase: '创作',
          label: '流浪小说',
          detail: `${activeProjectCount} 部进行中 · 共 ${projectStats.length} 部作品`,
          count: projectStats.length,
        },
        {
          id: 'paca',
          phase: '行动',
          label: 'PACA',
          detail: `${pacaTotals.actualScore} / ${pacaTotals.plannedScore} 分 · ${pacaTotals.taskCount} 项`,
          count: pacaTotals.taskCount,
        },
      ],
      focusProject,
      projects: projectStats,
    };
  }

  function getOwnedPacaTask(taskId, date, userId) {
    return db
      .prepare(
        `SELECT t.*, d.plan_date, d.owner_id
         FROM paca_tasks t
         JOIN paca_days d ON d.id = t.day_id
         WHERE t.id = ? AND d.plan_date = ? AND d.owner_id = ?`
      )
      .get(taskId, date, userId);
  }

  function invalidatePacaReport(dayId) {
    db.prepare(
      `UPDATE paca_days
       SET daily_report = NULL, report_generated_at = NULL, updated_at = ?
       WHERE id = ?`
    ).run(nowIso(), dayId);
  }

  function getUserActivePacaTimer(userId) {
    return db
      .prepare(
        `SELECT s.id, s.started_at, t.id AS task_id, t.title AS task_title, d.plan_date
         FROM paca_action_sessions s
         JOIN paca_tasks t ON t.id = s.task_id
         JOIN paca_days d ON d.id = t.day_id
         WHERE d.owner_id = ? AND s.ended_at IS NULL
         ORDER BY s.started_at DESC
         LIMIT 1`
      )
      .get(userId);
  }

  function buildPacaReportContext(payload) {
    const lines = payload.tasks.flatMap((task, index) => [
      `任务 ${index + 1}：${task.title}`,
      `计划分值：${task.plannedScore}；实际得分：${task.actualScore === null ? '未评分' : task.actualScore}；累计用时：${task.elapsedSeconds} 秒`,
      task.description ? `任务说明：${task.description}` : '',
      `完成评估：${task.evaluation || '未填写'}`,
      `问题反思：${task.reflection || '未填写'}`,
      `改进计划：${task.improvement || '未填写'}`,
    ].filter(Boolean));
    lines.push('奖励设置：');
    for (const award of payload.awards) {
      lines.push(
        `${award.threshold} 分档：${award.description || '未设置'}；${award.unlocked ? '已解锁' : '未解锁'}；${award.claimedAt ? '已领取' : '未领取'}`
      );
    }
    return lines.join('\n').slice(0, 14000);
  }

  const claimProjectTxInner = db.transaction((projectId, userId) => {
    releaseExpiredWriterLocks(projectId, { force: true });
    const project = db
      .prepare('SELECT id, status, current_writer_id, claimed_at, updated_at FROM projects WHERE id = ?')
      .get(projectId);
    if (!project) return { ok: false, code: 404, error: '项目不存在' };
    if (project.status === 'completed') return { ok: false, code: 409, error: '项目已完成，不可续写' };
    if (project.current_writer_id === userId) {
      return { ok: true, claimedAt: project.claimed_at || project.updated_at, alreadyClaimed: true };
    }
    if (project.current_writer_id) {
      return { ok: false, code: 409, error: '当前已有其他用户持有续写权' };
    }

    const t = nowIso();
    const info = db.prepare(
      `UPDATE projects
       SET current_writer_id = ?, claimed_at = ?, lock_version = lock_version + 1, updated_at = ?
       WHERE id = ? AND status = 'in_progress' AND current_writer_id IS NULL`
    ).run(userId, t, t, projectId);
    if (!info.changes) {
      return { ok: false, code: 409, error: '当前已有其他用户持有续写权' };
    }

    return { ok: true, claimedAt: t };
  });

  function claimProjectTx(projectId, userId) {
    return claimProjectTxInner.immediate(projectId, userId);
  }

  const continueProjectTxInner = db.transaction((projectId, userId, content, ifVersion, clearDraft, receiptId, permission, relayNote) => {
    const safe = String(content || '').trim();
    // The first submission released the pen. A retry must not consume the next turn or its draft.
    if (receiptId) {
      const prior = db.prepare('SELECT content, relay_note FROM continuations WHERE id = ? AND project_id = ? AND author_id = ?')
        .get(receiptId, projectId, userId);
      if (prior) return prior.content === safe && prior.relay_note === relayNote
        ? { ok: true, added: true, replay: true }
        : { ok: false, code: 409, error: '这次提交已发表过，请先核对原文' };
    }
    releaseExpiredWriterLocks(projectId, { force: true });
    const project = db.prepare('SELECT id, status, current_writer_id, lock_version FROM projects WHERE id = ?').get(projectId);
    if (!project) return { ok: false, code: 404, error: '项目不存在' };
    if (project.status === 'completed') return { ok: false, code: 409, error: '项目已完成，不可续写' };
    if (project.current_writer_id !== userId) return { ok: false, code: 409, error: '你未持有续写权' };

    const conflict = writingDraftConflict(userId, ifVersion, project);
    if (conflict) return { ok: false, conflict };
    const t = nowIso();
    const continuationId = safe ? (receiptId || uuidv4()) : null;
    if (safe) {
      const signature = permission?.approve && db.prepare(
        'SELECT byline FROM public_reading_consents WHERE project_id=? AND author_id=?'
      ).pluck().get(projectId, userId);
      if (signature && permission.byline && permission.byline !== signature) {
        return { ok: false, code: 409, error: '公开署名已变化，请重新打开作品核对。' };
      }
      const nextSeqRow = db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS nextSeq FROM continuations WHERE project_id = ?').get(projectId);
      db.prepare(
        `INSERT INTO continuations
         (id, project_id, author_id, content, effective_chars, seq, created_at, relay_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        continuationId,
        projectId,
        userId,
        safe,
        countEffectiveChars(safe),
        nextSeqRow.nextSeq,
        t,
        relayNote
      );
      notifyNextLine(projectId, userId, continuationId, nextSeqRow.nextSeq, t);
      if (permission?.approve) {
        grantReading(db, projectId, userId, signature || permission.byline || '匿名', t, continuationId);
      } else {
        // Old clients have no consent control. Never opt them in silently.
        db.prepare('DELETE FROM public_reading_features WHERE project_id=?').run(projectId);
      }
    }
    if (safe || (clearDraft && ifVersion !== undefined)) deleteWritingDraft(userId, 'continuation', projectId);

    releaseWritingPen(projectId, userId, t);
    return {
      ok: true,
      added: Boolean(safe),
      continuationId,
    };
  });

  function continueProjectTx(projectId, userId, content, ifVersion, clearDraft = false, receiptId = null, permission = null, relayNote = '') {
    return continueProjectTxInner.immediate(projectId, userId, content, ifVersion, clearDraft, receiptId, permission, relayNote);
  }

  const reviseContinuationTxInner = db.transaction(({
    projectId,
    continuationId,
    editor,
    content,
    note,
    baseRevisionCount,
    adminMode = false,
  }) => {
    const continuation = db
      .prepare(
        `SELECT c.id, c.project_id, c.author_id, c.content, c.seq,
                p.name AS project_name
         FROM continuations c
         JOIN projects p ON p.id = c.project_id
         WHERE c.id = ? AND c.project_id = ?`
      )
      .get(continuationId, projectId);
    if (!continuation) return { ok: false, code: 404, error: '正文段落不存在' };
    if (adminMode && editor.role !== 'admin') return { ok: false, code: 403, error: '仅管理员可操作' };
    if (!adminMode && continuation.author_id !== editor.id) {
      return { ok: false, code: 403, error: '只能修订自己创作的段落' };
    }
    const currentRevisionCount = Number(
      db.prepare(
        'SELECT COUNT(*) AS count FROM continuation_revisions WHERE continuation_id = ?'
      ).get(continuation.id).count || 0
    );
    if (currentRevisionCount !== baseRevisionCount) {
      return {
        ok: false,
        code: 409,
        error: '该段落已在其他设备完成修订，请刷新后重新编辑',
      };
    }
    if (continuation.content === content) {
      return { ok: false, code: 409, error: '正文内容没有发生变化' };
    }

    const revisionId = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO continuation_revisions
       (id, project_id, continuation_id, editor_id, before_content, after_content, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      revisionId,
      projectId,
      continuation.id,
      editor.id,
      continuation.content,
      content,
      note,
      t
    );
    db.prepare('UPDATE continuations SET content = ?, effective_chars = ? WHERE id = ?')
      .run(content, countEffectiveChars(content), continuation.id);
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(t, projectId);
    // The same UPDATE invalidates public-reading grants for both kinds of edit.
    // The original author stays credited, and the editor owns the revision.
    if (adminMode) {
      writeAudit(editor.id, 'revise_continuation', 'continuation', continuation.id, {
        projectId, authorId: continuation.author_id, revisionId, reason: note,
      });
      if (continuation.author_id && continuation.author_id !== editor.id) {
        notifyUser(continuation.author_id, editor.id,
          `管理员修订了你在《${continuation.project_name}》第 ${continuation.seq} 段的正文。理由为「${note}」。如需公开全文，请重新核对授权。`,
          { kind: 'revision', title: '管理员修订了你的正文', projectId, action: 'revisions', targetId: continuation.id });
      }
    }
    return {
      ok: true,
      revisionId,
      revisionCount: currentRevisionCount + 1,
      continuation,
      createdAt: t,
    };
  });

  function reviseContinuationTx(params) {
    return reviseContinuationTxInner.immediate(params);
  }

  app.use('/wf/api', attachUser, (req, res, next) => {
    // The cookie alone establishes identity. A tab may only narrow a request to
    // the account its form was loaded for, never select another account.
    const account = req.user?.id || 'guest';
    res.set('X-WF-Account', account);
    const expected = req.get('X-WF-Account');
    if (expected !== undefined && expected !== account) {
      return res.status(409).json({ code: 'ACCOUNT_CHANGED', error: '登录状态已改变，请确认当前账号' });
    }
    next();
  });

  const routeContext = {
    db,
    provider,
    resolvedSiteRoot,
    authLimiter,
    aiLimiter,
    assistantLimiter,
    captchaLimiter,
    emailCodeLimiter,
    mailProvider,
    resolvedRequireRegisterEmail,
    resolvedRequireEmailBinding,
    needsEmailBinding,
    resolvedMaxRegPerIp24h,
    communityWriteLimiter,
    writingWriteLimiter,
    assistantInFlight,
    deleteSession,
    assistantCacheKey,
    getCachedAssistantAnswer,
    cacheAssistantAnswer,
    cookieSameSite,
    cookieSecure,
    cookieDomain,
    requireSession,
    requireAuth,
    requireAdmin,
    writingDraftSnapshot,
    writingDraftConflict,
    releaseWritingPen,
    mapWritingDraft,
    getWritingDraft,
    saveWritingDraft,
    deleteWritingDraft,
    getCreatorProfile,
    getCreatorProjects,
    getCreatorActivities,
    listCreators,
    listRecruitments,
    listProjectSubscriptions,
    getProjectRecruitment,
    getCollaborationCenter,
    notifyUser,
    notifyProjectParticipants,
    notifyProjectSubscribers,
    getUserMessages,
    writeAudit,
    notifyUserByProject,
    getWorldbookById,
    getOwnedWorldbook,
    mapWorldbook,
    getWorldbookEntries,
    getWorldbookRelations,
    projectHasOtherAuthors,
    getWorldbookCanonState,
    getWorldbookCanonStatesBatch,
    syncWorldbookLegacyLinkedProject,
    recordWorldbookRevision,
    notifyWorldbookCollaborators,
    getWorldbookRevisions,
    getWorldbookProposals,
    getProjectLegacyWorldbookNote,
    snapshotProjectLegacyWorldbookNotesByOwner,
    getProjectWorldbookPayload,
    attachProjectWorldbookTx,
    getContinuationRevisionContext,
    getProjectCollaboration,
    touchWorldbook,
    validateLinkedProject,
    getOwnedWorldEntry,
    getOwnedWorldRelation,
    buildWorldbookAIContext,
    getOwnedPacaDay,
    ensurePacaDay,
    getPacaTasks,
    getPacaTasksBatch,
    buildPacaDayPayload,
    getCreatorWorkspace,
    getHomeOverview,
    syncUserWritingAwards,
    getUserWritingAwardsPayload,
    getFlowSummary,
    getOwnedPacaTask,
    invalidatePacaReport,
    getUserActivePacaTimer,
    buildPacaReportContext,
    penState,
    claimProjectTx,
    continueProjectTx,
    reviseContinuationTx,
    releaseExpiredWriterLocks,
    computeLockExpiresAt,
    writerLockTimeoutHours,
    maxDailyPracticeGrades: resolvedMaxDailyPracticeGrades,
    maxDailyCustomPrompts: resolvedMaxDailyCustomPrompts,
    projectBoostCooldownHours: resolvedProjectBoostCooldownHours,
    maxDailyGiftInkToSameAuthor: resolvedMaxDailyGiftInkToSameAuthor,
    getInkBalance: (userId) => getInkBalance(db, userId),
    getUserPreferences: (userId) => getUserPreferences(db, userId),
    getCreatorPerkFields: (userIds) => getCreatorPerkFields(db, userIds),
    getProjectBoostFields: (projectIds) =>
      getProjectBoostFields(db, projectIds, resolvedProjectBoostCooldownHours),
    getContinuationGiftSummaries: (continuationIds) =>
      getContinuationGiftSummaries(db, continuationIds),
    getPracticeOverview: (userId) => getPracticeOverview(db, userId),
  };

  registerAdminAccounts(app, routeContext);
  registerAdminContent(app, routeContext);
  registerDashboard(app, routeContext);
  registerAuthAssistantRoutes(app, routeContext);
  registerCommunityRoutes(app, routeContext);
  registerWorldbookRoutes(app, routeContext);
  registerPacaRoutes(app, routeContext);
  registerLifeRoutes(app, routeContext);
  registerJournalRoutes(app, routeContext);
  registerStudioRoutes(app, routeContext);
  registerProjectsCollaborationRoutes(app, routeContext);
  registerPublicReadingRoutes(app, routeContext, sampleStoryIds);
  registerThingRoutes(app, routeContext);
  registerSupportRoutes(app, routeContext);
  registerWritingAdminRoutes(app, routeContext);
  registerPracticeRoutes(app, routeContext);

  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    const status = Number(err?.statusCode || err?.status) || 500;
    if (status >= 400 && status < 500) {
      let message = '请求格式错误';
      if (err?.type === 'entity.parse.failed') message = 'JSON 请求体格式无效';
      else if (err?.type === 'entity.too.large') message = '请求体超过大小限制';
      else if (err?.expose && err?.message) message = err.message;
      return res.status(status).json({ error: message });
    }
    console.error('[WF APP] unhandled route error:', err);
    return res.status(500).json({ error: '服务暂时不可用，请稍后重试' });
  });

  return app;
}

module.exports = { createApp };
