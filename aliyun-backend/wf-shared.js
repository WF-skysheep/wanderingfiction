const SESSION_DAYS = 14;
const WRITER_LOCK_TIMEOUT_HOURS = 24;
const MESSAGE_RETENTION_DAYS = 30;
const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MESSAGE_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MAX_USERNAME_LENGTH = 40;
const MAX_PASSWORD_LENGTH = 128;
const MAX_PASSWORD_BYTES = 72;
const DUMMY_PASSWORD_HASH = '$2b$12$CjILk.u./TgXOrXLZ5DKouEPYBYNPotqdMphDL3k8bgWrPSUgPItS';
const MAX_PROJECT_NAME_LENGTH = 80;
const MAX_CONTINUATION_LENGTH = 12000;
const MAX_CONTINUATION_RAW_LENGTH = 24000;
const MAX_CONTINUATION_REVISION_NOTE_LENGTH = 500;
const MAX_HANDOFF_NOTE_LENGTH = 80;
const MAX_CONTINUATION_REVIEW_LENGTH = 1200;
const MAX_CONTINUATION_REVIEWS = 2000;
const MAX_RECRUITMENT_PITCH_LENGTH = 1200;
const MAX_RECRUITMENT_ROLES = 8;
const MAX_RECRUITMENT_ROLE_LENGTH = 30;
const MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH = 800;
const MAX_PROJECT_TEAM_MEMBERS = 20;
const MAX_CREATOR_DISPLAY_NAME_LENGTH = 40;
const MAX_CREATOR_BIO_LENGTH = 500;
const MAX_CREATOR_SPECIALTIES = 8;
const MAX_CREATOR_SPECIALTY_LENGTH = 20;
const MAX_AI_REQUIREMENT_LENGTH = 800;
const MAX_MESSAGE_LENGTH = 1200;
const MAX_WORLDBOOK_TITLE_LENGTH = 80;
const MAX_WORLDBOOK_SHORT_FIELD_LENGTH = 120;
const MAX_WORLDBOOK_TEXT_LENGTH = 8000;
const MAX_WORLD_ENTRY_TITLE_LENGTH = 80;
const MAX_WORLD_ENTRY_CONTENT_LENGTH = 8000;
const MAX_WORLD_KEYWORD_LENGTH = 40;
const MAX_WORLD_RELATION_LABEL_LENGTH = 80;
const MAX_WORLD_RELATION_DESCRIPTION_LENGTH = 1200;
const MAX_WORLDBOOK_REVISION_NOTE_LENGTH = 200;
const MAX_WORLDBOOK_PROPOSAL_REASON_LENGTH = 400;
const MAX_PACA_TASKS_PER_DAY = 50;
const MAX_PACA_TASK_TITLE_LENGTH = 120;
const MAX_PACA_TASK_DESCRIPTION_LENGTH = 2000;
const MAX_PACA_CHECK_LENGTH = 4000;
const MAX_PACA_REWARD_LENGTH = 500;
const MAX_PACA_REPORT_LENGTH = 12000;
const MAX_SITE_ASSISTANT_QUESTION_LENGTH = 1200;
const MAX_SITE_ASSISTANT_MESSAGE_LENGTH = 1200;
const MAX_SITE_ASSISTANT_HISTORY_LENGTH = 8;
const MAX_SITE_ASSISTANT_ANSWER_LENGTH = 6000;
const SITE_ASSISTANT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SITE_ASSISTANT_CACHE_MAX_ENTRIES = 200;
const PACA_REWARD_THRESHOLDS = [60, 80, 100];
// 人生进度条（life）：主线 / 支线 / 日常三条轨道各自计分，积分与生命商店奖励按轨道一一对应、互不通用。
const LIFE_TRACKS = ['main', 'side', 'daily'];
const LIFE_TRACK_LABELS = { main: '主线', side: '支线', daily: '日常' };
const LIFE_NODE_KINDS = ['goal', 'task'];
const LIFE_REPEAT_MODES = ['once', 'daily'];
const LIFE_AUTO_TRIGGERS = ['', 'novel_publish', 'practice_grade'];
const LIFE_AUTO_TRIGGER_LABELS = {
  '': '不联动',
  novel_publish: '发布小说正文',
  practice_grade: '完成练笔批改',
};
const MAX_LIFE_NODES_PER_USER = 2000;
const MAX_LIFE_NODE_DEPTH = 10;
const MAX_LIFE_TITLE_LENGTH = 120;
const MAX_LIFE_DESCRIPTION_LENGTH = 2000;
const MAX_LIFE_POINTS = 100000;
const MAX_LIFE_DAY_ITEMS = 100;
const MAX_LIFE_REWARDS_PER_USER = 300;
const MAX_LIFE_REWARD_COST = 1000000;
const MAX_LIFE_REWARD_STOCK = 100000;
const MAX_LIFE_HISTORY_ITEMS = 60;
const LIFE_MIN_DATE_KEY = '2000-01-01';
const LIFE_MAX_DATE_KEY = '2100-12-31';
const WORLD_ENTRY_CATEGORIES = new Set(['character', 'location', 'faction', 'timeline', 'rule']);
const WORLDBOOK_RETIRED_MESSAGE = '流浪世界书已下线转为只读归档，不再支持新建或修改';
const CREATOR_COLLABORATION_STATUSES = new Set(['open', 'selective', 'unavailable']);
const CREATOR_COLLABORATION_LABELS = {
  open: '欢迎合作',
  selective: '看项目而定',
  unavailable: '暂不合作',
};
const COLLABORATION_REQUEST_LABELS = {
  application: '加入申请',
  invitation: '合作邀请',
};
const COLLABORATION_REQUEST_STATUS_LABELS = {
  pending: '待处理',
  accepted: '已接受',
  declined: '已拒绝',
  withdrawn: '已撤回',
};
const NOTIFICATION_KINDS = new Set([
  'system',
  'collaboration',
  'comments',
  'revision',
  'continuation',
  'project',
  'worldbook',
  'worldbook_proposal',
  'award',
  'gift',
  'boost',
]);
const NOTIFICATION_KIND_LABELS = {
  system: '系统通知',
  collaboration: '协作通知',
  comments: '段落评论',
  revision: '修订通知',
  continuation: '续写通知',
  project: '项目通知',
  worldbook: '历史世界书',
  worldbook_proposal: '历史世界书',
  award: '写作勋章',
  gift: '赞赏赠礼',
  boost: '作品置顶',
};
const NOTIFICATION_ACTIONS = new Set([
  '',
  'community',
  'project',
  'comments',
  'revisions',
  'worldbook',
  'awards',
]);
const NOTIFICATION_ACTION_LABELS = {
  community: '处理协作',
  project: '打开项目',
  comments: '查看段落评论',
  revisions: '查看修订',
  worldbook: '打开项目',
  awards: '查看勋章',
};
const WRITING_AWARD_CATALOG = Object.freeze([
  {
    key: 'words_500',
    track: 'words',
    threshold: 500,
    unit: '字',
    title: '初试锋芒',
    tier: 'bronze',
    description: '落笔成章，点燃第一盏故事之灯。',
  },
  {
    key: 'words_2000',
    track: 'words',
    threshold: 2000,
    unit: '字',
    title: '夜航执笔',
    tier: 'bronze',
    description: '两千字成篇，航线已在墨迹间展开。',
  },
  {
    key: 'words_5000',
    track: 'words',
    threshold: 5000,
    unit: '字',
    title: '行文成卷',
    tier: 'silver',
    description: '五千字积微成著，世界初具回声。',
  },
  {
    key: 'words_10000',
    track: 'words',
    threshold: 10000,
    unit: '字',
    title: '万字灯塔',
    tier: 'gold',
    description: '跨越万字长阶，字句自成星图。',
  },
  {
    key: 'words_30000',
    track: 'words',
    threshold: 30000,
    unit: '字',
    title: '长夜织梦',
    tier: 'gold',
    description: '三万字绵延不绝，已筑一座文字孤岛。',
  },
  {
    key: 'words_50000',
    track: 'words',
    threshold: 50000,
    unit: '字',
    title: '五万星轨',
    tier: 'vermilion',
    description: '五万字成书气象，接力宇宙因你辽阔。',
  },
  {
    key: 'words_100000',
    track: 'words',
    threshold: 100000,
    unit: '字',
    title: '十万史官',
    tier: 'vermilion',
    description: '十万字铭刻正典，铸就流浪地厚重编年。',
  },
  {
    key: 'words_250000',
    track: 'words',
    threshold: 250000,
    unit: '字',
    title: '长河铸典',
    tier: 'obsidian',
    description: '二十五万字如大河奔涌，自成一部长卷巨著。',
  },
  {
    key: 'words_500000',
    track: 'words',
    threshold: 500000,
    unit: '字',
    title: '半百传世',
    tier: 'obsidian',
    description: '五十万字终成不朽史诗，流浪地星空永志其名。',
  },
  {
    key: 'streak_3',
    track: 'streak',
    threshold: 3,
    unit: '天',
    title: '三日不辍',
    tier: 'bronze',
    description: '连续三日落笔，让灵感成为习惯。',
  },
  {
    key: 'streak_7',
    track: 'streak',
    threshold: 7,
    unit: '天',
    title: '七夜长明',
    tier: 'silver',
    description: '一周日日有声，案头之灯未曾熄灭。',
  },
  {
    key: 'streak_14',
    track: 'streak',
    threshold: 14,
    unit: '天',
    title: '双周巡航',
    tier: 'gold',
    description: '十四日恒常创作，步履稳健如潮汐。',
  },
  {
    key: 'streak_30',
    track: 'streak',
    threshold: 30,
    unit: '天',
    title: '月轮守笔',
    tier: 'gold',
    description: '三十日笔耕不歇，以恒心写就长篇。',
  },
  {
    key: 'streak_90',
    track: 'streak',
    threshold: 90,
    unit: '天',
    title: '一季长灯',
    tier: 'vermilion',
    description: '连续九十日伏案不移，四季流转墨色不褪。',
  },
  {
    key: 'streak_180',
    track: 'streak',
    threshold: 180,
    unit: '天',
    title: '半载星霜',
    tier: 'vermilion',
    description: '一百八十日昼夜相续，已把写作活成呼吸。',
  },
  {
    key: 'streak_365',
    track: 'streak',
    threshold: 365,
    unit: '天',
    title: '周岁恒星',
    tier: 'obsidian',
    description: '整整三百六十五日从未断笔，你是流浪地永不落幕的恒星。',
  },
]);
const WRITING_AWARD_MAP = new Map(WRITING_AWARD_CATALOG.map((item) => [item.key, item]));
const WORLD_CATEGORY_LABELS = {
  character: '人物',
  location: '地点',
  faction: '阵营',
  timeline: '时间线',
  rule: '规则',
};
const CONTINUATION_REVISION_STATS = `
  (SELECT COUNT(*) FROM continuation_revisions rv WHERE rv.continuation_id = c.id) AS revision_count,
  (SELECT MAX(rv.created_at) FROM continuation_revisions rv WHERE rv.continuation_id = c.id) AS revised_at`;
const BEIJING_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const dbCleanupState = new WeakMap();

function getCleanupState(db) {
  let state = dbCleanupState.get(db);
  if (!state) {
    state = { lastSessionCleanupAt: 0, lastMessageCleanupAt: 0 };
    dbCleanupState.set(db, state);
  }
  return state;
}

function resolveWriterLockTimeoutMs(rawHours) {
  const parsed = Number(rawHours);
  const hours = Number.isFinite(parsed) && parsed > 0 ? parsed : WRITER_LOCK_TIMEOUT_HOURS;
  return Math.round(hours * 60 * 60 * 1000);
}

function nowIso() {
  return formatBeijingTime(new Date());
}

function beijingEpochMs(value) {
  const raw = String(value || '').trim();
  if (!raw) return 0;
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)
    ? raw.replace(' ', 'T')
    : `${raw.replace(' ', 'T')}+08:00`;
  const timestamp = Date.parse(iso);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function plusDays(days) {
  return formatBeijingTime(new Date(Date.now() + days * 24 * 60 * 60 * 1000));
}

function beijingDateKey() {
  return nowIso().slice(0, 10);
}

function beijingDateKeyFromTimestamp(value) {
  const ms = beijingEpochMs(value);
  if (!ms) return '';
  return formatBeijingTime(new Date(ms)).slice(0, 10);
}

function dateKeyToDayNumber(dateKey) {
  if (!isValidDateKey(dateKey)) return null;
  const [year, month, day] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / (24 * 60 * 60 * 1000));
}

function computeWritingStreaks(dateKeys, todayKey = beijingDateKey()) {
  const uniqueDays = Array.from(
    new Set(
      (dateKeys || [])
        .map((key) => dateKeyToDayNumber(key))
        .filter((num) => Number.isInteger(num))
    )
  ).sort((a, b) => a - b);
  if (!uniqueDays.length) {
    return { currentStreak: 0, longestStreak: 0, activeDaysCount: 0 };
  }
  let longestStreak = 1;
  let run = 1;
  for (let i = 1; i < uniqueDays.length; i += 1) {
    if (uniqueDays[i] === uniqueDays[i - 1] + 1) {
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 1;
    }
  }
  const todayNum = dateKeyToDayNumber(todayKey);
  const lastDay = uniqueDays[uniqueDays.length - 1];
  let currentStreak = 0;
  if (todayNum !== null && (lastDay === todayNum || lastDay === todayNum - 1)) {
    currentStreak = 1;
    for (let i = uniqueDays.length - 2; i >= 0; i -= 1) {
      if (uniqueDays[i] === uniqueDays[i + 1] - 1) currentStreak += 1;
      else break;
    }
  }
  return {
    currentStreak,
    longestStreak,
    activeDaysCount: uniqueDays.length,
  };
}

function getWritingAwardMeta(awardKey) {
  const key = String(awardKey || '').trim();
  const item = WRITING_AWARD_MAP.get(key);
  if (!item) return null;
  return {
    key: item.key,
    track: item.track,
    threshold: item.threshold,
    unit: item.unit,
    title: item.title,
    tier: item.tier,
    description: item.description,
  };
}

function isValidDateKey(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

function isValidMonthKey(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})$/);
  return Boolean(match && Number(match[2]) >= 1 && Number(match[2]) <= 12);
}

function parseInteger(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^[+-]?\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function isValidUsername(value) {
  const s = String(value || '');
  if (s.length < 2 || s.length > MAX_USERNAME_LENGTH) return false;
  if (/[\x00-\x1f\x7f\u200B-\u200D\uFEFF]/.test(s)) return false;
  return true;
}

function checkMaxPasswordBytes(res, password, label = '密码') {
  const bytes = Buffer.byteLength(String(password || ''), 'utf8');
  if (bytes <= MAX_PASSWORD_BYTES) return false;
  fail(res, 400, `${label} UTF-8 编码长度不能超过 ${MAX_PASSWORD_BYTES} 字节`);
  return true;
}

function formatBeijingTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  return BEIJING_DATE_TIME_FORMATTER.format(d).replace(',', '');
}

function fail(res, status, error) {
  return res.status(status).json({ error });
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function isUniqueConstraintError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return code === 'SQLITE_CONSTRAINT_UNIQUE' || /UNIQUE constraint failed/i.test(message);
}

function countEffectiveChars(value) {
  return String(value || '').replace(/\s+/g, '').length;
}

function checkMaxLength(res, value, maxLength, label) {
  if (String(value || '').length <= maxLength) return false;
  fail(res, 400, `${label}不能超过 ${maxLength} 个字符`);
  return true;
}

function checkMaxEffectiveLength(
  res,
  value,
  maxLength,
  label,
  maxRawLength = MAX_CONTINUATION_RAW_LENGTH
) {
  const raw = String(value || '');
  if (countEffectiveChars(raw) > maxLength) {
    fail(res, 400, `${label}有效字数不能超过 ${maxLength} 字`);
    return true;
  }
  if (raw.length > maxRawLength) {
    fail(res, 400, `${label}总长度不能超过 ${maxRawLength} 个字符`);
    return true;
  }
  return false;
}

function normalizeAssistantAnswer(value) {
  return String(value || '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/`([^`\n]+)`/g, '$1')
    .trim();
}

function compactTextPreview(value, maxLength = 90) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function cleanMessageData(db, force = false) {
  const state = getCleanupState(db);
  const now = Date.now();
  if (!force && now - state.lastMessageCleanupAt < MESSAGE_CLEANUP_INTERVAL_MS) return;
  const threshold = formatBeijingTime(now - MESSAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  db.prepare('DELETE FROM messages WHERE is_read = 1 AND read_at IS NOT NULL AND read_at < ?').run(threshold);
  state.lastMessageCleanupAt = now;
}

function cleanExpiredSessions(db, force = false) {
  const state = getCleanupState(db);
  const now = Date.now();
  if (!force && now - state.lastSessionCleanupAt < SESSION_CLEANUP_INTERVAL_MS) return;
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso());
  state.lastSessionCleanupAt = now;
}

function visibleName(row) {
  if (!row) return '已删除用户';
  return row.username || row.author_name || row.creator_name || row.writer_name || '已删除用户';
}

function normalizeStringList(value, { splitRegex = /[,，、]/, maxItemLength, maxItems }) {
  let values = [];
  if (Array.isArray(value)) {
    values = value;
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        values = Array.isArray(parsed) ? parsed : [];
      } catch {
        values = trimmed.split(splitRegex);
      }
    } else if (trimmed) {
      values = trimmed.split(splitRegex);
    }
  }
  return Array.from(new Set(
    values
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .map((item) => item.slice(0, maxItemLength))
  )).slice(0, maxItems);
}

function parseKeywords(value) {
  return normalizeStringList(value, {
    splitRegex: /[,，]/,
    maxItemLength: MAX_WORLD_KEYWORD_LENGTH,
    maxItems: 12,
  });
}

function normalizeCreatorSpecialties(value) {
  return normalizeStringList(value, {
    splitRegex: /[,，、]/,
    maxItemLength: MAX_CREATOR_SPECIALTY_LENGTH,
    maxItems: MAX_CREATOR_SPECIALTIES,
  });
}

function normalizeRecruitmentRoles(value) {
  return normalizeStringList(value, {
    splitRegex: /[,，、]/,
    maxItemLength: MAX_RECRUITMENT_ROLE_LENGTH,
    maxItems: MAX_RECRUITMENT_ROLES,
  });
}

function mapWorldEntry(row) {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    content: row.content,
    keywords: parseKeywords(row.keywords),
    sortOrder: Number(row.sort_order || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function formatWorldbookPlainText(book, entries = [], relations = []) {
  if (!book) return '';
  const blocks = [];
  const title = String(book.title || '').trim();
  const genre = String(book.genre || '').trim();
  const tone = String(book.tone || '').trim();
  const premise = String(book.premise || '').trim();
  const coreConflict = String(book.coreConflict ?? book.core_conflict ?? '').trim();
  const worldRules = String(book.worldRules ?? book.world_rules ?? '').trim();

  const headerLines = [];
  if (title) headerLines.push(`原世界书：《${title}》`);
  const metaParts = [];
  if (genre) metaParts.push(`题材：${genre}`);
  if (tone) metaParts.push(`气质：${tone}`);
  if (metaParts.length) headerLines.push(metaParts.join(' ｜ '));
  if (headerLines.length) blocks.push(headerLines.join('\n'));

  if (premise) blocks.push(`【世界前提】\n${premise}`);
  if (coreConflict) blocks.push(`【核心冲突】\n${coreConflict}`);
  if (worldRules) blocks.push(`【世界规则】\n${worldRules}`);

  const categoryOrder = ['character', 'location', 'faction', 'timeline', 'rule'];
  const grouped = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const cat = String(entry.category || 'character');
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat).push(entry);
  }
  for (const cat of categoryOrder) {
    const list = grouped.get(cat);
    if (!list || !list.length) continue;
    const catLabel = WORLD_CATEGORY_LABELS[cat] || '设定';
    const lines = list.map((entry) => {
      const kws = Array.isArray(entry.keywords) ? entry.keywords : parseKeywords(entry.keywords);
      const kwSuffix = kws.length ? `（关键词：${kws.join('、')}）` : '';
      const heading = `· ${String(entry.title || '').trim()}${kwSuffix}`;
      const body = String(entry.content || '').trim();
      return body ? `${heading}\n${body}` : heading;
    });
    blocks.push(`【${catLabel}】\n${lines.join('\n\n')}`);
  }

  const relList = Array.isArray(relations) ? relations : [];
  if (relList.length) {
    const relLines = relList.map((rel) => {
      const src = String(rel.sourceTitle ?? rel.source_title ?? '').trim();
      const tgt = String(rel.targetTitle ?? rel.target_title ?? '').trim();
      const label = String(rel.label || '').trim();
      const desc = String(rel.description || '').trim();
      return `· ${src} → ${tgt}${label ? `（${label}）` : ''}${desc ? `：${desc}` : ''}`;
    });
    blocks.push(`【关系】\n${relLines.join('\n')}`);
  }

  return blocks.join('\n\n').trim();
}

function buildWorldInfoEntry(uid, { keys, comment, content, constant = false }) {
  return {
    uid,
    key: keys,
    keysecondary: [],
    comment,
    content,
    constant,
    vectorized: false,
    selective: true,
    selectiveLogic: 0,
    addMemo: true,
    order: 100,
    position: 0,
    disable: false,
    ignoreBudget: false,
    excludeRecursion: false,
    preventRecursion: false,
    matchPersonaDescription: false,
    matchCharacterDescription: false,
    matchCharacterPersonality: false,
    matchCharacterDepthPrompt: false,
    matchScenario: false,
    matchCreatorNotes: false,
    delayUntilRecursion: 0,
    probability: 100,
    useProbability: true,
    depth: 4,
    outletName: '',
    group: '',
    groupOverride: false,
    groupWeight: 100,
    scanDepth: null,
    caseSensitive: null,
    matchWholeWords: null,
    useGroupScoring: null,
    automationId: '',
    role: null,
    sticky: null,
    cooldown: null,
    delay: null,
    displayIndex: uid,
  };
}

module.exports = {
  SESSION_DAYS,
  WRITER_LOCK_TIMEOUT_HOURS,
  resolveWriterLockTimeoutMs,
  MESSAGE_RETENTION_DAYS,
  SESSION_CLEANUP_INTERVAL_MS,
  MESSAGE_CLEANUP_INTERVAL_MS,
  MAX_USERNAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  MAX_PASSWORD_BYTES,
  DUMMY_PASSWORD_HASH,
  MAX_PROJECT_NAME_LENGTH,
  MAX_CONTINUATION_LENGTH,
  MAX_CONTINUATION_RAW_LENGTH,
  MAX_CONTINUATION_REVISION_NOTE_LENGTH,
  MAX_HANDOFF_NOTE_LENGTH,
  MAX_CONTINUATION_REVIEW_LENGTH,
  MAX_CONTINUATION_REVIEWS,
  MAX_RECRUITMENT_PITCH_LENGTH,
  MAX_RECRUITMENT_ROLES,
  MAX_RECRUITMENT_ROLE_LENGTH,
  MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH,
  MAX_PROJECT_TEAM_MEMBERS,
  MAX_CREATOR_DISPLAY_NAME_LENGTH,
  MAX_CREATOR_BIO_LENGTH,
  MAX_CREATOR_SPECIALTIES,
  MAX_CREATOR_SPECIALTY_LENGTH,
  MAX_AI_REQUIREMENT_LENGTH,
  MAX_MESSAGE_LENGTH,
  MAX_WORLDBOOK_TITLE_LENGTH,
  MAX_WORLDBOOK_SHORT_FIELD_LENGTH,
  MAX_WORLDBOOK_TEXT_LENGTH,
  MAX_WORLD_ENTRY_TITLE_LENGTH,
  MAX_WORLD_ENTRY_CONTENT_LENGTH,
  MAX_WORLD_KEYWORD_LENGTH,
  MAX_WORLD_RELATION_LABEL_LENGTH,
  MAX_WORLD_RELATION_DESCRIPTION_LENGTH,
  MAX_WORLDBOOK_REVISION_NOTE_LENGTH,
  MAX_WORLDBOOK_PROPOSAL_REASON_LENGTH,
  MAX_PACA_TASKS_PER_DAY,
  MAX_PACA_TASK_TITLE_LENGTH,
  MAX_PACA_TASK_DESCRIPTION_LENGTH,
  MAX_PACA_CHECK_LENGTH,
  MAX_PACA_REWARD_LENGTH,
  MAX_PACA_REPORT_LENGTH,
  MAX_SITE_ASSISTANT_QUESTION_LENGTH,
  MAX_SITE_ASSISTANT_MESSAGE_LENGTH,
  MAX_SITE_ASSISTANT_HISTORY_LENGTH,
  MAX_SITE_ASSISTANT_ANSWER_LENGTH,
  SITE_ASSISTANT_CACHE_TTL_MS,
  SITE_ASSISTANT_CACHE_MAX_ENTRIES,
  PACA_REWARD_THRESHOLDS,
  LIFE_TRACKS,
  LIFE_TRACK_LABELS,
  LIFE_NODE_KINDS,
  LIFE_REPEAT_MODES,
  LIFE_AUTO_TRIGGERS,
  LIFE_AUTO_TRIGGER_LABELS,
  MAX_LIFE_NODES_PER_USER,
  MAX_LIFE_NODE_DEPTH,
  MAX_LIFE_TITLE_LENGTH,
  MAX_LIFE_DESCRIPTION_LENGTH,
  MAX_LIFE_POINTS,
  MAX_LIFE_DAY_ITEMS,
  MAX_LIFE_REWARDS_PER_USER,
  MAX_LIFE_REWARD_COST,
  MAX_LIFE_REWARD_STOCK,
  MAX_LIFE_HISTORY_ITEMS,
  LIFE_MIN_DATE_KEY,
  LIFE_MAX_DATE_KEY,
  WORLD_ENTRY_CATEGORIES,
  WORLDBOOK_RETIRED_MESSAGE,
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
  CONTINUATION_REVISION_STATS,
  nowIso,
  beijingEpochMs,
  plusDays,
  beijingDateKey,
  beijingDateKeyFromTimestamp,
  computeWritingStreaks,
  getWritingAwardMeta,
  isValidDateKey,
  isValidMonthKey,
  parseInteger,
  isValidUsername,
  checkMaxPasswordBytes,
  formatBeijingTime,
  fail,
  asyncHandler,
  isUniqueConstraintError,
  countEffectiveChars,
  checkMaxLength,
  checkMaxEffectiveLength,
  normalizeAssistantAnswer,
  compactTextPreview,
  cleanMessageData,
  cleanExpiredSessions,
  visibleName,
  parseKeywords,
  normalizeCreatorSpecialties,
  normalizeRecruitmentRoles,
  mapWorldEntry,
  formatWorldbookPlainText,
  buildWorldInfoEntry,
};
