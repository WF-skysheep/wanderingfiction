const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');
const { createAIProvider } = require('./ai-provider');
const { createRateLimiter } = require('./rate-limit');
const { createStAuthHandler } = require('./st-bridge');
const { getSiteKnowledge } = require('./site-knowledge');

const SESSION_DAYS = 14;
const MESSAGE_RETENTION_DAYS = 30;
const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MESSAGE_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MAX_USERNAME_LENGTH = 40;
const MAX_PROJECT_NAME_LENGTH = 80;
const MAX_CONTINUATION_LENGTH = 12000;
const MAX_HANDOFF_FIELD_LENGTH = 800;
const MAX_CONTINUATION_REVISION_NOTE_LENGTH = 500;
const MAX_CONTINUATION_REVISIONS = 100;
const MAX_REVISION_LINKED_REVIEWS = 50;
const MAX_COLLABORATION_BRIEF_LENGTH = 2000;
const MAX_PROJECT_DISCUSSION_LENGTH = 1200;
const MAX_PROJECT_DISCUSSIONS = 1000;
const MAX_PROJECT_DISCUSSION_REPLY_LENGTH = 800;
const MAX_PROJECT_DISCUSSION_REPLIES = 200;
const MAX_PROJECT_DISCUSSION_OUTCOME_LENGTH = 1200;
const MAX_CONTINUATION_REVIEW_LENGTH = 1200;
const MAX_CONTINUATION_REVIEWS = 2000;
const MAX_RECRUITMENT_PITCH_LENGTH = 1200;
const MAX_RECRUITMENT_ROLES = 8;
const MAX_RECRUITMENT_ROLE_LENGTH = 30;
const MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH = 800;
const MAX_PROJECT_TEAM_MEMBERS = 20;
const MAX_PROJECT_TASKS = 200;
const MAX_PROJECT_TASK_TITLE_LENGTH = 120;
const MAX_PROJECT_TASK_DESCRIPTION_LENGTH = 2000;
const MAX_PROJECT_OUTLINE_NODES = 200;
const MAX_PROJECT_OUTLINE_TITLE_LENGTH = 120;
const MAX_PROJECT_OUTLINE_DESCRIPTION_LENGTH = 2000;
const MAX_CREATOR_DISPLAY_NAME_LENGTH = 40;
const MAX_CREATOR_BIO_LENGTH = 500;
const MAX_CREATOR_SPECIALTIES = 8;
const MAX_CREATOR_SPECIALTY_LENGTH = 20;
const MAX_PROJECT_FEEDBACK_LENGTH = 600;
const MAX_PROJECT_FEEDBACK_RESPONSE_LENGTH = 600;
const MAX_PROJECT_FEEDBACK_PER_PROJECT = 1000;
const MAX_PROJECT_FEEDBACK_PER_USER = 30;
const MAX_AI_REQUIREMENT_LENGTH = 800;
const MAX_MESSAGE_LENGTH = 1200;
const MAX_BOOK_TITLE_LENGTH = 160;
const MAX_BOOK_AUTHOR_LENGTH = 120;
const MAX_FILE_NAME_LENGTH = 180;
const MAX_LIBRARY_FILE_BYTES = 35 * 1024 * 1024;
const MAX_WORLDBOOK_TITLE_LENGTH = 80;
const MAX_WORLDBOOK_SHORT_FIELD_LENGTH = 120;
const MAX_WORLDBOOK_TEXT_LENGTH = 8000;
const MAX_WORLD_ENTRY_TITLE_LENGTH = 80;
const MAX_WORLD_ENTRY_CONTENT_LENGTH = 8000;
const MAX_WORLD_KEYWORD_LENGTH = 40;
const MAX_WORLD_RELATION_LABEL_LENGTH = 80;
const MAX_WORLD_RELATION_DESCRIPTION_LENGTH = 1200;
const MAX_PACA_TASKS_PER_DAY = 50;
const MAX_PACA_TASK_TITLE_LENGTH = 120;
const MAX_PACA_TASK_DESCRIPTION_LENGTH = 2000;
const MAX_PACA_CHECK_LENGTH = 4000;
const MAX_PACA_REWARD_LENGTH = 500;
const MAX_PACA_REPORT_LENGTH = 12000;
const MAX_KEEPER_CATEGORIES = 200;
const MAX_KEEPER_ITEMS = 2000;
const MAX_KEEPER_CATEGORY_NAME_LENGTH = 60;
const MAX_KEEPER_ITEM_NAME_LENGTH = 120;
const MAX_KEEPER_DESCRIPTION_LENGTH = 4000;
const MAX_KEEPER_REASON_LENGTH = 1000;
const MAX_SITE_ASSISTANT_QUESTION_LENGTH = 1200;
const MAX_SITE_ASSISTANT_MESSAGE_LENGTH = 1200;
const MAX_SITE_ASSISTANT_HISTORY_LENGTH = 8;
const MAX_SITE_ASSISTANT_ANSWER_LENGTH = 6000;
const SITE_ASSISTANT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SITE_ASSISTANT_CACHE_MAX_ENTRIES = 200;
const PACA_REWARD_THRESHOLDS = [60, 80, 100];
const WORLD_ENTRY_CATEGORIES = new Set(['character', 'location', 'faction', 'timeline', 'rule']);
const PROJECT_DISCUSSION_CATEGORIES = new Set(['idea', 'plot', 'character', 'continuity', 'world']);
const PROJECT_DISCUSSION_LABELS = {
  idea: '灵感',
  plot: '情节',
  character: '人物',
  continuity: '衔接',
  world: '世界设定',
};
const PROJECT_DISCUSSION_STATUSES = new Set(['open', 'adopted', 'closed']);
const PROJECT_DISCUSSION_STATUS_LABELS = {
  open: '讨论中',
  adopted: '已采纳',
  closed: '已关闭',
};
const CONTINUATION_REVIEW_CATEGORIES = new Set([
  'continuity',
  'character',
  'plot',
  'world',
  'style',
  'highlight',
]);
const CONTINUATION_REVIEW_LABELS = {
  continuity: '衔接',
  character: '人物',
  plot: '情节',
  world: '世界设定',
  style: '文风',
  highlight: '亮点',
};
const CREATOR_COLLABORATION_STATUSES = new Set(['open', 'selective', 'unavailable']);
const CREATOR_COLLABORATION_LABELS = {
  open: '欢迎合作',
  selective: '看项目而定',
  unavailable: '暂不合作',
};
const PROJECT_FEEDBACK_CATEGORIES = new Set([
  'highlight',
  'question',
  'inspiration',
  'suggestion',
]);
const PROJECT_FEEDBACK_LABELS = {
  highlight: '喜欢的亮点',
  question: '想继续了解',
  inspiration: '联想到的灵感',
  suggestion: '建设性建议',
};
const PROJECT_FEEDBACK_DISCUSSION_CATEGORIES = {
  highlight: 'idea',
  question: 'plot',
  inspiration: 'idea',
  suggestion: 'idea',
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
const PROJECT_TASK_STATUSES = new Set(['todo', 'in_progress', 'done']);
const PROJECT_TASK_STATUS_LABELS = {
  todo: '待开始',
  in_progress: '进行中',
  done: '已完成',
};
const PROJECT_OUTLINE_STATUSES = new Set(['planned', 'writing', 'drafted']);
const PROJECT_OUTLINE_STATUS_LABELS = {
  planned: '待写',
  writing: '创作中',
  drafted: '已落稿',
};
const NOTIFICATION_KINDS = new Set([
  'system',
  'collaboration',
  'task',
  'discussion',
  'review',
  'revision',
  'continuation',
  'project',
  'feedback',
]);
const NOTIFICATION_KIND_LABELS = {
  system: '系统通知',
  collaboration: '协作通知',
  task: '任务通知',
  discussion: '讨论通知',
  review: '评审通知',
  revision: '修订通知',
  continuation: '续写通知',
  project: '项目通知',
  feedback: '回响通知',
};
const NOTIFICATION_ACTIONS = new Set([
  '',
  'community',
  'project',
  'discussions',
  'reviews',
  'revisions',
  'tasks',
  'outline',
]);
const NOTIFICATION_ACTION_LABELS = {
  community: '处理协作',
  project: '打开项目',
  discussions: '查看讨论',
  reviews: '查看评审',
  revisions: '查看修订',
  tasks: '查看任务',
  outline: '查看大纲',
};
const WORLD_CATEGORY_LABELS = {
  character: '人物',
  location: '地点',
  faction: '阵营',
  timeline: '时间线',
  rule: '规则',
};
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

let lastSessionCleanupAt = 0;
let lastMessageCleanupAt = 0;

function nowIso() {
  return formatBeijingTime(new Date());
}

function beijingEpochMs(value) {
  const timestamp = Date.parse(String(value || '').trim().replace(' ', 'T') + '+08:00');
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function plusDays(days) {
  return formatBeijingTime(new Date(Date.now() + days * 24 * 60 * 60 * 1000));
}

function beijingDateKey() {
  return nowIso().slice(0, 10);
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
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

function normalizeKeeperLocation(value) {
  return String(value || '').trim() === 'home' ? 'home' : 'items';
}

function normalizeKeeperDateTime(value) {
  const text = String(value || '').trim().replace('T', ' ');
  const match = text.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match || !isValidDateKey(match[1])) return '';
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = Number(match[4] || 0);
  if (hour > 23 || minute > 59 || second > 59) return '';
  return `${match[1]} ${match[2]}:${match[3]}:${String(second).padStart(2, '0')}`;
}

function formatBeijingTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  return BEIJING_DATE_TIME_FORMATTER.format(d).replace(',', '');
}

function fail(res, status, error) {
  return res.status(status).json({ error });
}

function checkMaxLength(res, value, maxLength, label) {
  if (String(value || '').length <= maxLength) return false;
  fail(res, 400, `${label}不能超过 ${maxLength} 个字符`);
  return true;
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

function normalizeHandoff(value, trim = true) {
  const source = value && typeof value === 'object' ? value : {};
  const normalize = (field) => {
    const text = String(field || '');
    return trim ? text.trim() : text;
  };
  return {
    progress: normalize(source.progress),
    openThreads: normalize(source.openThreads),
    nextSuggestion: normalize(source.nextSuggestion),
  };
}

function hasHandoffContent(handoff) {
  return Boolean(
    handoff &&
    (handoff.progress || handoff.openThreads || handoff.nextSuggestion)
  );
}

function mapContinuationHandoff(row) {
  return normalizeHandoff({
    progress: row?.handoff_progress,
    openThreads: row?.handoff_threads,
    nextSuggestion: row?.handoff_suggestion,
  });
}

function isValidBase64(value) {
  const normalized = String(value || '').replace(/\s+/g, '');
  if (!normalized || normalized.length % 4 !== 0) return false;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(normalized);
}

function cleanMessageData(db, force = false) {
  const now = Date.now();
  if (!force && now - lastMessageCleanupAt < MESSAGE_CLEANUP_INTERVAL_MS) return;
  lastMessageCleanupAt = now;
  const threshold = new Date(now - MESSAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
  db.prepare('DELETE FROM messages WHERE is_read = 1 AND read_at IS NOT NULL AND read_at < ?').run(threshold);
}

function cleanExpiredSessions(db, force = false) {
  const now = Date.now();
  if (!force && now - lastSessionCleanupAt < SESSION_CLEANUP_INTERVAL_MS) return;
  lastSessionCleanupAt = now;
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso());
}

function visibleName(row) {
  if (!row) return '已删除用户';
  return row.username || row.author_name || row.creator_name || row.writer_name || '已删除用户';
}

function sanitizeFileName(name) {
  const base = String(name || 'book').replace(/[\\/:*?"<>|]+/g, '_').trim();
  return base || 'book';
}

function extractExt(fileName) {
  const idx = fileName.lastIndexOf('.');
  if (idx < 0 || idx === fileName.length - 1) return '';
  return fileName.slice(idx + 1).replace(/[^a-zA-Z0-9]+/g, '').toLowerCase();
}

function parseKeywords(value) {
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
        values = trimmed.split(/[,，]/);
      }
    } else {
      values = trimmed.split(/[,，]/);
    }
  }
  return Array.from(new Set(
    values
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .map((item) => item.slice(0, MAX_WORLD_KEYWORD_LENGTH))
  )).slice(0, 12);
}

function normalizeCreatorSpecialties(value) {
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
        values = trimmed.split(/[,，、]/);
      }
    } else {
      values = trimmed.split(/[,，、]/);
    }
  }
  return Array.from(new Set(
    values
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .map((item) => item.slice(0, MAX_CREATOR_SPECIALTY_LENGTH))
  )).slice(0, MAX_CREATOR_SPECIALTIES);
}

function normalizeRecruitmentRoles(value) {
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
        values = trimmed.split(/[,，、]/);
      }
    } else {
      values = trimmed.split(/[,，、]/);
    }
  }
  return Array.from(new Set(
    values
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .map((item) => item.slice(0, MAX_RECRUITMENT_ROLE_LENGTH))
  )).slice(0, MAX_RECRUITMENT_ROLES);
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

function mapKeeperCategory(row) {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapKeeperItem(row) {
  return {
    id: row.id,
    categoryId: row.category_id || '',
    categoryName: row.category_name || '',
    name: row.name,
    description: row.description || '',
    storedAt: row.stored_at,
    location: normalizeKeeperLocation(row.location),
    optimizedAt: row.optimized_at || '',
    optimizedReason: row.optimized_reason || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildSillyTavernEntry(uid, { keys, comment, content, constant = false }) {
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

function createApp({ db, aiProvider, corsOrigin, siteRoot } = {}) {
  if (!db) throw new Error('db is required');
  const app = express();
  const provider = aiProvider || createAIProvider(process.env);
  const resolvedSiteRoot = path.resolve(siteRoot || process.env.WF_SITE_ROOT || path.join(__dirname, '..'));
  const libraryDir = path.resolve(process.env.WF_LIBRARY_DIR || path.join(process.cwd(), 'aliyun-backend', 'data', 'library'));
  fs.mkdirSync(libraryDir, { recursive: true });

  // 限流：认证接口防暴力破解；AI 生成接口防刷（会消耗上游 API 额度）。
  const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 40, message: '登录尝试过于频繁，请稍后再试' });
  const aiLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 15, message: 'AI 请求过于频繁，请稍后再试' });
  const assistantLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20, message: 'AI 助手请求过于频繁，请稍后再试' });
  const communityWriteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: '社区互动过于频繁，请稍后再试',
  });
  const assistantResponseCache = new Map();
  const assistantInFlight = new Map();
  const keeperStatements = {
    ownedCategory: db.prepare(
      'SELECT id, owner_id, name, created_at, updated_at FROM keeper_categories WHERE id = ? AND owner_id = ?'
    ),
    ownedItem: db.prepare(
      'SELECT * FROM keeper_items WHERE id = ? AND owner_id = ?'
    ),
    categories: db.prepare(
      `SELECT id, name, created_at, updated_at
       FROM keeper_categories
       WHERE owner_id = ?
       ORDER BY created_at ASC`
    ),
    items: db.prepare(
      `SELECT i.*, c.name AS category_name
       FROM keeper_items i
       LEFT JOIN keeper_categories c ON c.id = i.category_id AND c.owner_id = i.owner_id
       WHERE i.owner_id = ?
       ORDER BY i.stored_at DESC, i.created_at DESC`
    ),
  };

  function assistantCacheKey(knowledgeVersion, currentPath, question) {
    const normalizedQuestion = String(question || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('zh-CN');
    return `${provider.name}\n${knowledgeVersion}\n${currentPath}\n${normalizedQuestion}`;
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

  // 仅图书上传（base64，最大约 46MB）需要大请求体；其余接口收紧到 1MB 以缩小 DoS 面。
  const largeJson = express.json({ limit: '50mb' });
  const normalJson = express.json({ limit: '1mb' });
  app.use((req, res, next) => {
    if (req.method === 'POST' && req.path === '/wf/api/library/books') {
      return largeJson(req, res, next);
    }
    return normalJson(req, res, next);
  });
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.header('X-Content-Type-Options', 'nosniff');
    res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  const cookieSameSite = String(process.env.WF_COOKIE_SAMESITE || (isProd ? 'none' : 'lax')).toLowerCase();
  const cookieSecure = String(process.env.WF_COOKIE_SECURE || (isProd ? 'true' : 'false')).toLowerCase() !== 'false';
  // 配置为 .wanderingfiction.xyz 时，登录态在所有子域共享（流浪小说 / 图书馆 / AI 酒馆单点登录）
  const cookieDomain = String(process.env.WF_COOKIE_DOMAIN || '').trim() || undefined;

  app.use((req, res, next) => {
    const reqOrigin = String(req.headers.origin || '').trim();
    const allowList = String(corsOrigin || '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    let allowOrigin = '';
    if (!allowList.length) {
      allowOrigin = reqOrigin || '*';
    } else if (reqOrigin && allowList.includes(reqOrigin)) {
      allowOrigin = reqOrigin;
    } else {
      allowOrigin = allowList[0];
    }
    if (allowOrigin) {
      res.header('Access-Control-Allow-Origin', allowOrigin);
      res.header('Access-Control-Allow-Credentials', 'true');
      res.header('Access-Control-Allow-Headers', 'Content-Type');
      res.header('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
      res.header('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  async function attachUser(req, _res, next) {
    cleanExpiredSessions(db);
    const sessionId = req.cookies.wf_sid;
    req.user = null;
    if (!sessionId) return next();

    const session = db
      .prepare(
        `SELECT s.id, s.user_id, s.expires_at, u.username, u.role
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = ?`
      )
      .get(sessionId);

    if (!session) return next();
    if (session.expires_at < nowIso()) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
      return next();
    }

    req.user = {
      id: session.user_id,
      username: session.username,
      role: session.role,
    };
    return next();
  }

  function requireAuth(req, res, next) {
    if (!req.user) return fail(res, 401, '请先登录');
    return next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user) return fail(res, 401, '请先登录');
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
      handoff: mapContinuationHandoff(row),
      outlineNodeId: row.outline_node_id || '',
      completeOutlineNode: Number(row.outline_complete || 0) === 1,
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

  function saveWritingDraft({
    ownerId,
    type,
    projectId = null,
    openingMode = 'manual',
    title = '',
    content = '',
    aiRequirement = '',
    handoff = {},
    outlineNodeId = null,
    completeOutlineNode = false,
  }) {
    const safeHandoff = normalizeHandoff(handoff, false);
    const existing = getWritingDraft(ownerId, type, projectId || '');
    const t = nowIso();
    if (existing) {
      db.prepare(
        `UPDATE writing_drafts
         SET opening_mode = ?, title = ?, content = ?, ai_requirement = ?,
             handoff_progress = ?, handoff_threads = ?, handoff_suggestion = ?,
             outline_node_id = ?, outline_complete = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(
        openingMode,
        title,
        content,
        aiRequirement,
        safeHandoff.progress,
        safeHandoff.openThreads,
        safeHandoff.nextSuggestion,
        outlineNodeId || null,
        completeOutlineNode ? 1 : 0,
        t,
        existing.id
      );
      return getWritingDraft(ownerId, type, projectId || '');
    }
    const id = uuidv4();
    db.prepare(
      `INSERT INTO writing_drafts
       (id, owner_id, draft_type, project_id, opening_mode, title, content, ai_requirement,
        handoff_progress, handoff_threads, handoff_suggestion, outline_node_id,
        outline_complete, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      ownerId,
      type,
      projectId,
      openingMode,
      title,
      content,
      aiRequirement,
      safeHandoff.progress,
      safeHandoff.openThreads,
      safeHandoff.nextSuggestion,
      outlineNodeId || null,
      completeOutlineNode ? 1 : 0,
      t,
      t
    );
    return getWritingDraft(ownerId, type, projectId || '');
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

  function mapCreatorProfile(row, viewerId) {
    if (!row) return null;
    const collaborationStatus = CREATOR_COLLABORATION_STATUSES.has(row.collaboration_status)
      ? row.collaboration_status
      : 'open';
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name || row.username,
      bio: row.bio || '',
      specialties: normalizeCreatorSpecialties(row.specialties),
      collaborationStatus,
      collaborationStatusLabel: CREATOR_COLLABORATION_LABELS[collaborationStatus],
      isSelf: row.id === viewerId,
      isFollowing: Boolean(row.is_following),
      stats: {
        projects: Number(row.project_count || 0),
        contributions: Number(row.contribution_count || 0),
        discussions: Number(row.discussion_count || 0),
        feedback: Number(row.feedback_count || 0),
        helpfulFeedback: Number(row.feedback_helpful_count || 0),
        followers: Number(row.follower_count || 0),
        following: Number(row.following_count || 0),
      },
      createdAt: row.created_at,
      updatedAt: row.profile_updated_at || '',
    };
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
                (SELECT COUNT(*) FROM project_discussions d WHERE d.author_id = u.id) AS discussion_count,
                (SELECT COUNT(*) FROM project_feedback f WHERE f.author_id = u.id) AS feedback_count,
                (SELECT COUNT(*) FROM project_feedback_supports support
                 JOIN project_feedback f ON f.id = support.feedback_id
                 WHERE f.author_id = u.id) AS feedback_helpful_count,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.followed_id = u.id) AS follower_count,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.follower_id = u.id) AS following_count
         FROM users u
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE u.id = ? AND u.deleted_at IS NULL`
      )
      .get(viewerId, userId);
    return mapCreatorProfile(row, viewerId);
  }

  function getCreatorProjects(userId) {
    return db
      .prepare(
        `SELECT p.id, p.name, p.status, p.created_at, p.updated_at,
                COUNT(c.id) AS continuation_count,
                COUNT(DISTINCT c.author_id) AS author_count
         FROM projects p
         LEFT JOIN continuations c ON c.project_id = p.id
         WHERE p.creator_id = ?
         GROUP BY p.id
         ORDER BY p.updated_at DESC
         LIMIT 8`
      )
      .all(userId)
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        continuationCount: Number(row.continuation_count || 0),
        authorCount: Number(row.author_count || 0),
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
           SELECT 'discussion', d.author_id, d.project_id, p.name,
                  SUBSTR(d.content, 1, 180), d.category, d.created_at
           FROM project_discussions d
           JOIN projects p ON p.id = d.project_id
           WHERE d.author_id IS NOT NULL
           UNION ALL
           SELECT 'feedback', f.author_id, f.project_id, p.name,
                  SUBSTR(f.content, 1, 180), f.category, f.created_at
           FROM project_feedback f
           JOIN projects p ON p.id = f.project_id
           WHERE f.author_id IS NOT NULL
           UNION ALL
           SELECT 'consensus', consensus.resolved_by, discussion.project_id, p.name,
                  SUBSTR(consensus.outcome, 1, 180), '', consensus.resolved_at
           FROM project_discussion_consensus consensus
           JOIN project_discussions discussion ON discussion.id = consensus.discussion_id
           JOIN projects p ON p.id = discussion.project_id
           WHERE consensus.status = 'adopted'
             AND consensus.resolved_by IS NOT NULL
             AND consensus.resolved_at IS NOT NULL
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
        if (row.type === 'consensus') verb = `为《${row.project_name}》确认了创作共识`;
        if (row.type === 'discussion') {
          const label = PROJECT_DISCUSSION_LABELS[row.category] || '创作';
          verb = `在《${row.project_name}》发起了${label}讨论`;
        }
        if (row.type === 'feedback') {
          const label = PROJECT_FEEDBACK_LABELS[row.category] || '作品回响';
          verb = `为《${row.project_name}》留下了${label}`;
        }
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
                (SELECT COUNT(*) FROM project_discussions d WHERE d.author_id = u.id) AS discussion_count,
                (SELECT COUNT(*) FROM project_feedback f WHERE f.author_id = u.id) AS feedback_count,
                (SELECT COUNT(*) FROM project_feedback_supports support
                 JOIN project_feedback f ON f.id = support.feedback_id
                 WHERE f.author_id = u.id) AS feedback_helpful_count,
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
    return {
      creators: rows.map((row) => mapCreatorProfile(row, viewerId)),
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
                COALESCE(SUM(LENGTH(c.content)), 0) AS character_count,
                (SELECT COUNT(*) FROM project_subscriptions project_stats
                 WHERE project_stats.project_id = p.id) AS subscriber_count,
                (SELECT content FROM continuations latest
                 WHERE latest.project_id = p.id
                 ORDER BY latest.seq DESC LIMIT 1) AS latest_content
         FROM project_subscriptions ps
         JOIN projects p ON p.id = ps.project_id
         LEFT JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         LEFT JOIN continuations c ON c.project_id = p.id
         WHERE ps.subscriber_id = ?
         GROUP BY p.id, ps.subscriber_id
         ORDER BY p.updated_at DESC, ps.created_at DESC, p.id ASC`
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

  function getProjectFeedback(projectId, user, limit = 100) {
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 100));
    return db
      .prepare(
        `SELECT feedback.id, feedback.project_id, feedback.author_id,
                feedback.category, feedback.content, feedback.creator_response,
                feedback.responded_by, feedback.responded_at,
                feedback.linked_discussion_id, feedback.linked_task_id,
                feedback.created_at,
                feedback.updated_at, project.creator_id AS project_creator_id,
                author.username AS author_username,
                COALESCE(NULLIF(TRIM(profile.display_name), ''), author.username)
                  AS author_display_name,
                responder.username AS responder_username,
                COALESCE(NULLIF(TRIM(responder_profile.display_name), ''), responder.username)
                  AS responder_display_name,
                task.title AS linked_task_title,
                (SELECT COUNT(*) FROM project_feedback_supports support
                 WHERE support.feedback_id = feedback.id) AS helpful_count,
                EXISTS(
                  SELECT 1 FROM project_feedback_supports support
                  WHERE support.feedback_id = feedback.id AND support.user_id = ?
                ) AS is_helpful
         FROM project_feedback feedback
         JOIN projects project ON project.id = feedback.project_id
         LEFT JOIN users author
           ON author.id = feedback.author_id AND author.deleted_at IS NULL
         LEFT JOIN creator_profiles profile ON profile.user_id = author.id
         LEFT JOIN users responder
           ON responder.id = feedback.responded_by AND responder.deleted_at IS NULL
         LEFT JOIN creator_profiles responder_profile
           ON responder_profile.user_id = responder.id
         LEFT JOIN project_tasks task ON task.id = feedback.linked_task_id
         WHERE feedback.project_id = ?
         ORDER BY feedback.created_at DESC, feedback.id ASC
         LIMIT ${safeLimit}`
      )
      .all(user.id, projectId)
      .map((row) => ({
        id: row.id,
        projectId: row.project_id,
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
        category: PROJECT_FEEDBACK_CATEGORIES.has(row.category)
          ? row.category
          : 'highlight',
        categoryLabel: PROJECT_FEEDBACK_LABELS[row.category] || '作品回响',
        content: row.content,
        creatorResponse: row.creator_response ? {
          content: row.creator_response,
          responderId: row.responded_by || '',
          responderName: row.responder_display_name ||
            row.responder_username ||
            '已删除用户',
          respondedAt: row.responded_at || '',
        } : null,
        linkedAction: row.linked_discussion_id ? {
          type: 'discussion',
          id: row.linked_discussion_id,
          label: '已转为协作讨论',
        } : (row.linked_task_id ? {
          type: 'task',
          id: row.linked_task_id,
          label: row.linked_task_title
            ? `已转为任务：${row.linked_task_title}`
            : '已转为创作任务',
        } : null),
        helpfulCount: Number(row.helpful_count || 0),
        isHelpful: Number(row.is_helpful) === 1,
        canMarkHelpful: Boolean(row.author_id) && row.author_id !== user.id,
        canDelete: user.role === 'admin' ||
          row.author_id === user.id ||
          row.project_creator_id === user.id,
        canManage: user.role === 'admin' || row.project_creator_id === user.id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function getProjectFeedbackContext(projectId, feedbackId) {
    return db
      .prepare(
        `SELECT feedback.*, project.name AS project_name,
                project.status AS project_status,
                project.creator_id AS project_creator_id,
                author.username AS author_username,
                COALESCE(NULLIF(TRIM(profile.display_name), ''), author.username)
                  AS author_display_name
         FROM project_feedback feedback
         JOIN projects project ON project.id = feedback.project_id
         LEFT JOIN users author
           ON author.id = feedback.author_id AND author.deleted_at IS NULL
         LEFT JOIN creator_profiles profile ON profile.user_id = author.id
         WHERE feedback.id = ? AND feedback.project_id = ?`
      )
      .get(feedbackId, projectId);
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

  function collaborationRequestSelect(whereClause) {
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
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,
               r.updated_at DESC, r.created_at DESC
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

  function canManageProject(project, user) {
    return user.role === 'admin' || project.creator_id === user.id;
  }

  function isProjectTeamMember(project, userId) {
    if (!project || !userId) return false;
    if (project.creator_id === userId) return true;
    return Boolean(
      db.prepare('SELECT 1 FROM project_team_members WHERE project_id = ? AND user_id = ?')
        .get(project.id, userId)
    );
  }

  function projectTaskSelect(whereClause) {
    return `
      SELECT t.*, p.name AS project_name, p.status AS project_status,
             p.creator_id AS project_creator_id,
             au.username AS assignee_username,
             COALESCE(NULLIF(TRIM(acp.display_name), ''), au.username) AS assignee_display_name,
             cu.username AS task_creator_username,
             COALESCE(NULLIF(TRIM(ccp.display_name), ''), cu.username) AS task_creator_display_name,
             link.paca_task_id, link.plan_date AS paca_plan_date
      FROM project_tasks t
      JOIN projects p ON p.id = t.project_id
      LEFT JOIN users au ON au.id = t.assignee_id AND au.deleted_at IS NULL
      LEFT JOIN creator_profiles acp ON acp.user_id = au.id
      LEFT JOIN users cu ON cu.id = t.created_by AND cu.deleted_at IS NULL
      LEFT JOIN creator_profiles ccp ON ccp.user_id = cu.id
      LEFT JOIN project_task_paca_links link
        ON link.project_task_id = t.id AND link.user_id = ?
      WHERE ${whereClause}
    `;
  }

  function mapProjectTask(row, user, isTeamMember) {
    const project = {
      id: row.project_id,
      creator_id: row.project_creator_id,
    };
    const canManage = canManageProject(project, user);
    const assignedToViewer = row.assignee_id === user.id;
    const open = row.status !== 'done';
    return {
      id: row.id,
      projectId: row.project_id,
      projectName: row.project_name,
      projectStatus: row.project_status,
      title: row.title,
      description: row.description || '',
      status: row.status,
      statusLabel: PROJECT_TASK_STATUS_LABELS[row.status] || row.status,
      assigneeId: row.assignee_id || '',
      assigneeName: row.assignee_display_name || row.assignee_username || '',
      createdBy: row.created_by || '',
      creatorName: row.task_creator_display_name || row.task_creator_username || '已删除用户',
      dueDate: row.due_date || '',
      completedAt: row.completed_at || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      pacaLink: row.paca_task_id ? {
        taskId: row.paca_task_id,
        date: row.paca_plan_date,
      } : null,
      canAssign: canManage,
      canClaim: Boolean(isTeamMember && open && !row.assignee_id),
      canEditDetails: Boolean(canManage || (isTeamMember && row.created_by === user.id)),
      canChangeStatus: Boolean(canManage || (isTeamMember && assignedToViewer)),
      canDelete: Boolean(canManage || (isTeamMember && row.created_by === user.id)),
      canAddToPaca: Boolean(isTeamMember && open && assignedToViewer && !row.paca_task_id),
    };
  }

  function getProjectTasks(project, user, teamMember) {
    return db
      .prepare(
        `${projectTaskSelect('t.project_id = ?')}
         ORDER BY CASE t.status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END,
                  CASE WHEN t.due_date IS NULL OR t.due_date = '' THEN 1 ELSE 0 END,
                  t.due_date ASC, t.updated_at DESC
         LIMIT ${MAX_PROJECT_TASKS}`
      )
      .all(user.id, project.id)
      .map((row) => mapProjectTask(row, user, teamMember));
  }

  function getProjectTask(projectId, taskId, user) {
    const row = db
      .prepare(projectTaskSelect('t.project_id = ? AND t.id = ?'))
      .get(user.id, projectId, taskId);
    if (!row) return null;
    const project = {
      id: row.project_id,
      name: row.project_name,
      status: row.project_status,
      creator_id: row.project_creator_id,
    };
    return {
      row,
      project,
      isTeamMember: isProjectTeamMember(project, user.id),
    };
  }

  function projectOutlineSelect(whereClause) {
    return `
      SELECT outline.*, p.name AS project_name, p.status AS project_status,
             p.creator_id AS project_creator_id,
             creator.username AS creator_username,
             COALESCE(NULLIF(TRIM(profile.display_name), ''), creator.username)
               AS creator_display_name,
             task.title AS linked_task_title, task.status AS linked_task_status,
             discussion.content AS linked_discussion_content,
             consensus.status AS linked_discussion_status,
             consensus.outcome AS linked_discussion_outcome,
             (SELECT COUNT(*) FROM continuations continuation
              WHERE continuation.outline_node_id = outline.id) AS linked_continuation_count,
             (SELECT GROUP_CONCAT(continuation.seq, ',')
              FROM continuations continuation
              WHERE continuation.outline_node_id = outline.id) AS linked_continuation_seqs
      FROM project_outline_nodes outline
      JOIN projects p ON p.id = outline.project_id
      LEFT JOIN users creator
        ON creator.id = outline.created_by AND creator.deleted_at IS NULL
      LEFT JOIN creator_profiles profile ON profile.user_id = creator.id
      LEFT JOIN project_tasks task ON task.id = outline.linked_task_id
      LEFT JOIN project_discussions discussion ON discussion.id = outline.linked_discussion_id
      LEFT JOIN project_discussion_consensus consensus
        ON consensus.discussion_id = outline.linked_discussion_id
      WHERE ${whereClause}
    `;
  }

  function mapProjectOutlineNode(row, canManageOutline) {
    const status = PROJECT_OUTLINE_STATUSES.has(row.status) ? row.status : 'planned';
    const continuationSeqs = String(row.linked_continuation_seqs || '')
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0);
    return {
      id: row.id,
      projectId: row.project_id,
      title: row.title,
      description: row.description || '',
      status,
      statusLabel: PROJECT_OUTLINE_STATUS_LABELS[status],
      sortOrder: Number(row.sort_order || 0),
      linkedTask: row.linked_task_id ? {
        id: row.linked_task_id,
        title: row.linked_task_title || '创作任务',
        status: row.linked_task_status || '',
        statusLabel: PROJECT_TASK_STATUS_LABELS[row.linked_task_status] || '',
      } : null,
      linkedDiscussion: row.linked_discussion_id ? {
        id: row.linked_discussion_id,
        status: row.linked_discussion_status || '',
        outcome: row.linked_discussion_outcome || '',
        proposal: row.linked_discussion_content || '',
      } : null,
      linkedContinuationCount: Number(row.linked_continuation_count || 0),
      linkedContinuationSeqs: continuationSeqs,
      createdBy: row.created_by || '',
      creatorName: row.creator_display_name || row.creator_username || '已删除用户',
      canEdit: canManageOutline,
      canMove: canManageOutline,
      canDelete: canManageOutline && continuationSeqs.length === 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getProjectOutline(project, user, teamMember = null) {
    const isTeamMember = teamMember === null
      ? isProjectTeamMember(project, user.id)
      : teamMember;
    const canManageOutline = project.status === 'in_progress' &&
      (canManageProject(project, user) || isTeamMember);
    return db
      .prepare(
        `${projectOutlineSelect('outline.project_id = ?')}
         ORDER BY outline.sort_order ASC, outline.created_at ASC
         LIMIT ${MAX_PROJECT_OUTLINE_NODES}`
      )
      .all(project.id)
      .map((row) => mapProjectOutlineNode(row, canManageOutline));
  }

  function getProjectOutlineNode(projectId, outlineNodeId, user) {
    const row = db
      .prepare(projectOutlineSelect('outline.project_id = ? AND outline.id = ?'))
      .get(projectId, outlineNodeId);
    if (!row) return null;
    const project = {
      id: row.project_id,
      name: row.project_name,
      status: row.project_status,
      creator_id: row.project_creator_id,
    };
    const isTeamMember = isProjectTeamMember(project, user.id);
    const canManageOutline = project.status === 'in_progress' &&
      (canManageProject(project, user) || isTeamMember);
    return {
      row,
      project,
      isTeamMember,
      canManageOutline,
      node: mapProjectOutlineNode(row, canManageOutline),
    };
  }

  function validateProjectOutlineLinks(projectId, linkedTaskId, linkedDiscussionId) {
    if (linkedTaskId) {
      const task = db
        .prepare('SELECT id FROM project_tasks WHERE id = ? AND project_id = ?')
        .get(linkedTaskId, projectId);
      if (!task) return { ok: false, error: '关联的创作任务不存在' };
    }
    if (linkedDiscussionId) {
      const discussion = db
        .prepare(
          `SELECT discussion.id
           FROM project_discussions discussion
           JOIN project_discussion_consensus consensus
             ON consensus.discussion_id = discussion.id
            AND consensus.status = 'adopted'
           WHERE discussion.id = ? AND discussion.project_id = ?`
        )
        .get(linkedDiscussionId, projectId);
      if (!discussion) return { ok: false, error: '只能关联本项目已采纳的讨论结论' };
    }
    return { ok: true };
  }

  function validateWritableOutlineNode(projectId, outlineNodeId, completeOutlineNode) {
    if (!outlineNodeId) {
      return completeOutlineNode
        ? { ok: false, error: '请先选择要完成的大纲节点' }
        : { ok: true, node: null };
    }
    const node = db
      .prepare(
        `SELECT id, project_id, title, status
         FROM project_outline_nodes
         WHERE id = ? AND project_id = ?`
      )
      .get(outlineNodeId, projectId);
    if (!node) return { ok: false, error: '选择的大纲节点不存在' };
    if (node.status === 'drafted') {
      return { ok: false, error: '该大纲节点已经落稿，请选择待写或创作中的节点' };
    }
    return { ok: true, node };
  }

  function projectDiscussionSelect(whereClause) {
    return `
      SELECT d.id, d.project_id, d.author_id, d.category, d.content,
             d.created_at, d.updated_at,
             p.name AS project_name, p.status AS project_status,
             p.creator_id AS project_creator_id,
             au.username AS author_username,
             COALESCE(NULLIF(TRIM(acp.display_name), ''), au.username) AS author_display_name,
             COALESCE(dc.status, 'open') AS consensus_status,
             COALESCE(dc.outcome, '') AS consensus_outcome,
             dc.resolved_by, dc.resolved_at, dc.updated_at AS consensus_updated_at,
             dc.linked_task_id,
             ru.username AS resolver_username,
             COALESCE(NULLIF(TRIM(rcp.display_name), ''), ru.username) AS resolver_display_name,
             task.title AS linked_task_title, task.status AS linked_task_status,
             (SELECT COUNT(*) FROM project_discussion_supports support
              WHERE support.discussion_id = d.id) AS support_count,
             EXISTS(
               SELECT 1 FROM project_discussion_supports support
               WHERE support.discussion_id = d.id AND support.user_id = ?
             ) AS viewer_supported,
             (SELECT COUNT(*) FROM project_discussion_replies reply
              WHERE reply.discussion_id = d.id) AS reply_count
      FROM project_discussions d
      JOIN projects p ON p.id = d.project_id
      LEFT JOIN users au ON au.id = d.author_id AND au.deleted_at IS NULL
      LEFT JOIN creator_profiles acp ON acp.user_id = au.id
      LEFT JOIN project_discussion_consensus dc ON dc.discussion_id = d.id
      LEFT JOIN users ru ON ru.id = dc.resolved_by AND ru.deleted_at IS NULL
      LEFT JOIN creator_profiles rcp ON rcp.user_id = ru.id
      LEFT JOIN project_tasks task ON task.id = dc.linked_task_id
      WHERE ${whereClause}
    `;
  }

  function mapProjectDiscussion(row, user) {
    const status = PROJECT_DISCUSSION_STATUSES.has(row.consensus_status)
      ? row.consensus_status
      : 'open';
    const canManageConsensus = canManageProject({
      id: row.project_id,
      creator_id: row.project_creator_id,
    }, user);
    return {
      id: row.id,
      projectId: row.project_id,
      projectName: row.project_name,
      authorId: row.author_id || '',
      authorName: row.author_display_name || row.author_username || '已删除用户',
      category: row.category,
      categoryLabel: PROJECT_DISCUSSION_LABELS[row.category] || '讨论',
      content: row.content,
      status,
      statusLabel: PROJECT_DISCUSSION_STATUS_LABELS[status],
      outcome: row.consensus_outcome || '',
      resolvedBy: row.resolved_by || '',
      resolvedByName: row.resolver_display_name || row.resolver_username || '',
      resolvedAt: row.resolved_at || '',
      supportCount: Number(row.support_count || 0),
      replyCount: Number(row.reply_count || 0),
      isSupported: row.viewer_supported === 1,
      linkedTask: row.linked_task_id ? {
        id: row.linked_task_id,
        title: row.linked_task_title || '创作任务',
        status: row.linked_task_status || '',
        statusLabel: PROJECT_TASK_STATUS_LABELS[row.linked_task_status] || '',
      } : null,
      canSupport: Boolean(row.author_id && row.author_id !== user.id),
      canReply: status !== 'closed',
      canManageConsensus,
      canDelete: user.role === 'admin' || row.author_id === user.id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getProjectDiscussion(projectId, discussionId, user) {
    const row = db
      .prepare(projectDiscussionSelect('d.project_id = ? AND d.id = ?'))
      .get(user.id, projectId, discussionId);
    return row ? { row, discussion: mapProjectDiscussion(row, user) } : null;
  }

  function getProjectDiscussionReplies(discussionId, user) {
    return db
      .prepare(
        `SELECT reply.id, reply.discussion_id, reply.author_id, reply.content,
                reply.created_at, reply.updated_at,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM project_discussion_replies reply
         LEFT JOIN users u ON u.id = reply.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE reply.discussion_id = ?
         ORDER BY reply.created_at ASC, reply.rowid ASC
         LIMIT ${MAX_PROJECT_DISCUSSION_REPLIES}`
      )
      .all(discussionId)
      .map((row) => ({
        id: row.id,
        discussionId: row.discussion_id,
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
        content: row.content,
        canDelete: user.role === 'admin' || row.author_id === user.id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function getProjectDiscussions(projectId, user) {
    return db
      .prepare(
        `${projectDiscussionSelect('d.project_id = ?')}
         ORDER BY CASE COALESCE(dc.status, 'open')
                    WHEN 'open' THEN 0 WHEN 'adopted' THEN 1 ELSE 2 END,
                  d.updated_at DESC, d.created_at DESC
         LIMIT 100`
      )
      .all(user.id, projectId)
      .map((row) => mapProjectDiscussion(row, user));
  }

  function getAssignedProjectTasks(user) {
    return db
      .prepare(
        `${projectTaskSelect("t.assignee_id = ? AND t.status <> 'done'")}
         ORDER BY CASE t.status WHEN 'in_progress' THEN 0 ELSE 1 END,
                  CASE WHEN t.due_date IS NULL OR t.due_date = '' THEN 1 ELSE 0 END,
                  t.due_date ASC, t.updated_at DESC
         LIMIT 50`
      )
      .all(user.id, user.id)
      .map((row) => mapProjectTask(row, user, true));
  }

  function getProjectCollaborationRequests(project, user) {
    const canManage = user.role === 'admin' || project.creator_id === user.id;
    const where = canManage
      ? 'r.project_id = ?'
      : 'r.project_id = ? AND (r.requester_id = ? OR r.recipient_id = ?)';
    const params = canManage
      ? [project.id]
      : [project.id, user.id, user.id];
    return db
      .prepare(`${collaborationRequestSelect(where)} LIMIT 100`)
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
         WHERE tm.user_id = ? AND p.creator_id <> ?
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
      assignedTasks: getAssignedProjectTasks(user),
      memberships,
      incomingRequests: requests.filter(
        (request) => request.recipientId === user.id && request.status === 'pending'
      ),
      outgoingRequests: requests.filter((request) => request.requesterId === user.id),
      history: requests.filter((request) => request.status !== 'pending').slice(0, 50),
      ownedProjects,
    };
  }

  function notifyUser(userId, senderId, content, metadata = {}) {
    if (!userId || !content) return;
    const kind = NOTIFICATION_KINDS.has(metadata.kind) ? metadata.kind : 'system';
    const action = NOTIFICATION_ACTIONS.has(metadata.action) ? metadata.action : '';
    db.prepare(
      `INSERT INTO messages
       (id, user_id, from_admin_id, content, kind, title, project_id, action, target_id,
        is_read, created_at, read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL)`
    ).run(
      uuidv4(),
      userId,
      senderId || null,
      String(content).slice(0, MAX_MESSAGE_LENGTH),
      kind,
      String(metadata.title || '').trim().slice(0, 120),
      metadata.projectId || null,
      action,
      String(metadata.targetId || '').trim().slice(0, 120),
      nowIso()
    );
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
    for (const userId of projectParticipantIds(projectId)) {
      if (skipped.has(userId)) continue;
      notifyUser(userId, senderId, content, { ...metadata, projectId });
    }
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
      .all(projectId);
    for (const row of subscribers) {
      if (skipped.has(row.subscriber_id)) continue;
      notifyUser(row.subscriber_id, senderId, content, { ...metadata, projectId });
    }
  }

  function discussionAudienceIds(projectId, discussionId) {
    return db
      .prepare(
        `SELECT creator_id AS user_id
         FROM projects
         WHERE id = ? AND creator_id IS NOT NULL
         UNION
         SELECT user_id
         FROM project_team_members
         WHERE project_id = ?
         UNION
         SELECT author_id
         FROM project_discussions
         WHERE id = ? AND author_id IS NOT NULL
         UNION
         SELECT author_id
         FROM project_discussion_replies
         WHERE discussion_id = ? AND author_id IS NOT NULL`
      )
      .all(projectId, projectId, discussionId, discussionId)
      .map((row) => row.user_id)
      .filter(Boolean);
  }

  function notifyDiscussionAudience(
    projectId,
    discussionId,
    senderId,
    content,
    metadata = {}
  ) {
    for (const userId of discussionAudienceIds(projectId, discussionId)) {
      if (userId === senderId) continue;
      notifyUser(userId, senderId, content, { ...metadata, projectId });
    }
  }

  function mapMessage(row) {
    const kind = NOTIFICATION_KINDS.has(row.kind) ? row.kind : 'system';
    const action = NOTIFICATION_ACTIONS.has(row.action) ? row.action : '';
    const senderName = row.sender_display_name || row.sender_username ||
      (row.from_admin_id ? '已删除用户' : '系统');
    return {
      id: row.id,
      title: row.title || NOTIFICATION_KIND_LABELS[kind],
      content: row.content,
      kind,
      kindLabel: NOTIFICATION_KIND_LABELS[kind],
      projectId: row.project_id || '',
      projectName: row.project_name || '',
      action,
      actionLabel: NOTIFICATION_ACTION_LABELS[action] || '',
      targetId: row.target_id || '',
      isRead: row.is_read === 1,
      createdAt: row.created_at,
      readAt: row.read_at,
      senderName,
      fromAdminName: senderName,
    };
  }

  function getUserMessages(userId, { unreadOnly = false, limit = 200 } = {}) {
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 200));
    return db
      .prepare(
        `SELECT m.id, m.from_admin_id, m.content, m.kind, m.title, m.project_id,
                m.action, m.target_id, m.is_read, m.created_at, m.read_at,
                u.username AS sender_username,
                cp.display_name AS sender_display_name,
                p.name AS project_name
         FROM messages m
         LEFT JOIN users u ON u.id = m.from_admin_id
         LEFT JOIN creator_profiles cp ON cp.user_id = m.from_admin_id
         LEFT JOIN projects p ON p.id = m.project_id
         WHERE m.user_id = ? ${unreadOnly ? 'AND m.is_read = 0' : ''}
         ORDER BY m.created_at DESC
         LIMIT ${safeLimit}`
      )
      .all(userId)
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

  function getOwnedWorldbook(worldbookId, userId) {
    return db
      .prepare(
        `SELECT w.id, w.owner_id, w.title, w.genre, w.tone, w.premise, w.core_conflict, w.world_rules,
                w.linked_project_id, w.created_at, w.updated_at, p.name AS linked_project_name
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         WHERE w.id = ? AND w.owner_id = ?`
      )
      .get(worldbookId, userId);
  }

  function mapWorldbook(row) {
    return {
      id: row.id,
      title: row.title,
      genre: row.genre || '',
      tone: row.tone || '',
      premise: row.premise || '',
      coreConflict: row.core_conflict || '',
      worldRules: row.world_rules || '',
      linkedProjectId: row.linked_project_id || '',
      linkedProjectName: row.linked_project_name || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getOwnedKeeperCategory(categoryId, userId) {
    if (!categoryId) return null;
    return keeperStatements.ownedCategory.get(categoryId, userId) || null;
  }

  function getOwnedKeeperItem(itemId, userId) {
    return keeperStatements.ownedItem.get(itemId, userId) || null;
  }

  function buildKeeperSnapshot(userId) {
    const categories = keeperStatements.categories
      .all(userId)
      .map(mapKeeperCategory);
    const items = keeperStatements.items
      .all(userId)
      .map(mapKeeperItem);
    const monthlyByMonth = new Map();
    const summary = items.reduce((acc, item) => {
      const createdMonth = String(item.createdAt || '').slice(0, 7);
      if (createdMonth) {
        const row = monthlyByMonth.get(createdMonth) || { month: createdMonth, addedCount: 0, optimizedCount: 0 };
        row.addedCount += 1;
        monthlyByMonth.set(createdMonth, row);
      }
      const optimizedMonth = String(item.optimizedAt || '').slice(0, 7);
      if (optimizedMonth) {
        const row = monthlyByMonth.get(optimizedMonth) || { month: optimizedMonth, addedCount: 0, optimizedCount: 0 };
        row.optimizedCount += 1;
        monthlyByMonth.set(optimizedMonth, row);
      }
      if (item.optimizedAt) acc.history += 1;
      else if (item.location === 'home') acc.home += 1;
      else acc.items += 1;
      return acc;
    }, { items: 0, home: 0, history: 0, categories: categories.length });
    const monthly = Array.from(monthlyByMonth.values())
      .sort((a, b) => b.month.localeCompare(a.month));
    return { categories, items, monthly, summary };
  }

  function validateKeeperCategoryId(categoryId, userId) {
    const normalized = String(categoryId || '').trim();
    if (!normalized) return { id: null };
    const category = getOwnedKeeperCategory(normalized, userId);
    return category ? { id: category.id } : { error: '分类不存在' };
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

  function getContinuationReviews(project, user) {
    return db
      .prepare(
        `SELECT r.id, r.project_id, r.continuation_id, r.author_id, r.category,
                r.content, r.status, r.resolved_by, r.resolved_at,
                r.created_at, r.updated_at,
                c.seq AS continuation_seq, c.content AS continuation_content,
                c.author_id AS continuation_author_id,
                (SELECT GROUP_CONCAT(rr.revision_id)
                 FROM continuation_revision_reviews rr
                 WHERE rr.review_id = r.id) AS linked_revision_ids,
                au.username AS author_username,
                COALESCE(NULLIF(TRIM(acp.display_name), ''), au.username) AS author_display_name,
                tu.username AS target_author_username,
                COALESCE(NULLIF(TRIM(tcp.display_name), ''), tu.username) AS target_author_display_name,
                ru.username AS resolver_username,
                COALESCE(NULLIF(TRIM(rcp.display_name), ''), ru.username) AS resolver_display_name
         FROM continuation_reviews r
         JOIN continuations c
           ON c.id = r.continuation_id AND c.project_id = r.project_id
         LEFT JOIN users au ON au.id = r.author_id AND au.deleted_at IS NULL
         LEFT JOIN creator_profiles acp ON acp.user_id = au.id
         LEFT JOIN users tu ON tu.id = c.author_id AND tu.deleted_at IS NULL
         LEFT JOIN creator_profiles tcp ON tcp.user_id = tu.id
         LEFT JOIN users ru ON ru.id = r.resolved_by AND ru.deleted_at IS NULL
         LEFT JOIN creator_profiles rcp ON rcp.user_id = ru.id
         WHERE r.project_id = ?
         ORDER BY CASE r.status WHEN 'open' THEN 0 ELSE 1 END,
                  r.created_at DESC, r.rowid DESC
         LIMIT 200`
      )
      .all(project.id)
      .map((row) => {
        const status = row.status === 'resolved' ? 'resolved' : 'open';
        return {
          id: row.id,
          continuationId: row.continuation_id,
          continuationSeq: Number(row.continuation_seq || 0),
          targetAuthorId: row.continuation_author_id || '',
          targetAuthorName: row.target_author_display_name ||
            row.target_author_username ||
            '已删除用户',
          targetPreview: compactTextPreview(row.continuation_content, 160),
          authorId: row.author_id || '',
          authorName: row.author_display_name || row.author_username || '已删除用户',
          category: row.category,
          categoryLabel: CONTINUATION_REVIEW_LABELS[row.category] || '评审',
          content: row.content,
          status,
          statusLabel: status === 'resolved' ? '已解决' : '待处理',
          resolvedByName: row.resolver_display_name || row.resolver_username || '',
          canResolve: user.role === 'admin' ||
            project.creator_id === user.id ||
            row.continuation_author_id === user.id,
          canDelete: user.role === 'admin' || row.author_id === user.id,
          linkedRevisionIds: String(row.linked_revision_ids || '')
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean),
          resolvedAt: row.resolved_at || '',
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      });
  }

  function getContinuationReviewTargets(projectId) {
    return db
      .prepare(
        `SELECT c.id, c.seq, c.author_id, c.content,
                COALESCE(rv.revision_count, 0) AS revision_count,
                rv.revised_at,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         LEFT JOIN (
           SELECT continuation_id, COUNT(*) AS revision_count, MAX(created_at) AS revised_at
           FROM continuation_revisions
           GROUP BY continuation_id
         ) rv ON rv.continuation_id = c.id
         WHERE c.project_id = ?
         ORDER BY c.seq ASC`
      )
      .all(projectId)
      .map((row) => ({
        id: row.id,
        seq: Number(row.seq || 0),
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
        preview: compactTextPreview(row.content, 100),
        revisionCount: Number(row.revision_count || 0),
        revisedAt: row.revised_at || '',
      }));
  }

  function getContinuationRevisionContext(projectId, continuationId, user) {
    const continuation = db
      .prepare(
        `SELECT c.id, c.project_id, c.author_id, c.content, c.seq, c.created_at,
                p.name AS project_name, p.creator_id,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name,
                (SELECT COUNT(*) FROM continuation_revisions rv
                 WHERE rv.continuation_id = c.id) AS revision_count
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
                LENGTH(rv.before_content) AS before_length,
                LENGTH(rv.after_content) AS after_length,
                SUBSTR(rv.before_content, 1, 180) AS before_preview,
                SUBSTR(rv.after_content, 1, 180) AS after_preview,
                u.username AS editor_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS editor_display_name
         FROM continuation_revisions rv
         LEFT JOIN users u ON u.id = rv.editor_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE rv.project_id = ? AND rv.continuation_id = ?
         ORDER BY rv.created_at DESC, rv.rowid DESC
         LIMIT ${MAX_CONTINUATION_REVISIONS}`
      )
      .all(projectId, continuationId);
    const linkedRows = db
      .prepare(
        `SELECT link.revision_id, r.id, r.category, r.content, r.author_id,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM continuation_revision_reviews link
         JOIN continuation_revisions rv ON rv.id = link.revision_id
         JOIN continuation_reviews r ON r.id = link.review_id
         LEFT JOIN users u ON u.id = r.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE rv.project_id = ? AND rv.continuation_id = ?
         ORDER BY link.linked_at ASC`
      )
      .all(projectId, continuationId);
    const linkedByRevision = new Map();
    for (const row of linkedRows) {
      if (!linkedByRevision.has(row.revision_id)) linkedByRevision.set(row.revision_id, []);
      linkedByRevision.get(row.revision_id).push({
        id: row.id,
        category: row.category,
        categoryLabel: CONTINUATION_REVIEW_LABELS[row.category] || '评审',
        content: row.content,
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
      });
    }
    const revisions = revisionRows.map((row) => ({
      id: row.id,
      editorId: row.editor_id || '',
      editorName: row.editor_display_name || row.editor_username || '已删除用户',
      note: row.note,
      beforeLength: Number(row.before_length || 0),
      afterLength: Number(row.after_length || 0),
      beforePreview: compactTextPreview(row.before_preview, 180),
      afterPreview: compactTextPreview(row.after_preview, 180),
      linkedReviews: linkedByRevision.get(row.id) || [],
      createdAt: row.created_at,
    }));
    const openReviews = db
      .prepare(
        `SELECT r.id, r.category, r.content, r.author_id, r.created_at,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM continuation_reviews r
         LEFT JOIN users u ON u.id = r.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE r.project_id = ? AND r.continuation_id = ? AND r.status = 'open'
         ORDER BY r.created_at ASC, r.rowid ASC
         LIMIT ${MAX_REVISION_LINKED_REVIEWS}`
      )
      .all(projectId, continuationId)
      .map((row) => ({
        id: row.id,
        category: row.category,
        categoryLabel: CONTINUATION_REVIEW_LABELS[row.category] || '评审',
        content: row.content,
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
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
      revisionCount: Number(continuation.revision_count || 0),
      canEdit: user.role === 'admin' || continuation.author_id === user.id,
      createdAt: continuation.created_at,
      openReviews,
      revisions,
    };
  }

  function getProjectCollaboration(projectId, user) {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.collaboration_brief,
                p.created_at, u.username AS creator_name,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS creator_display_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE p.id = ?`
      )
      .get(projectId);
    if (!project) return null;

    const discussionStats = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN COALESCE(consensus.status, 'open') = 'open'
                    THEN 1 ELSE 0 END) AS open_count,
                SUM(CASE WHEN consensus.status = 'adopted'
                    THEN 1 ELSE 0 END) AS adopted_count
         FROM project_discussions discussion
         LEFT JOIN project_discussion_consensus consensus
           ON consensus.discussion_id = discussion.id
         WHERE discussion.project_id = ?`
      )
      .get(project.id);
    const discussions = getProjectDiscussions(project.id, user);
    const reviewCountRow = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_count
         FROM continuation_reviews
         WHERE project_id = ?`
      )
      .get(project.id);
    const reviews = getContinuationReviews(project, user);
    const reviewTargets = getContinuationReviewTargets(project.id);

    const worldbooks = db
      .prepare(
        `SELECT w.id, w.owner_id, w.title, w.genre, w.tone, w.premise, w.core_conflict,
                w.world_rules, w.linked_project_id, w.created_at, w.updated_at,
                p.name AS linked_project_name, u.username AS owner_name
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         LEFT JOIN users u ON u.id = w.owner_id
         WHERE w.linked_project_id = ?
         ORDER BY w.updated_at DESC`
      )
      .all(project.id)
      .map((row) => ({
        ...mapWorldbook(row),
        ownerName: row.owner_name || '已删除用户',
        canEdit: row.owner_id === user.id,
        entries: getWorldbookEntries(row.id),
        relations: getWorldbookRelations(row.id),
      }));

    const recruitment = getProjectRecruitment(project.id);
    const team = getProjectTeam(project);
    const requests = getProjectCollaborationRequests(project, user);
    const isTeamMember = team.some((member) => member.userId === user.id);
    const tasks = getProjectTasks(project, user, isTeamMember);
    const outline = getProjectOutline(project, user, isTeamMember);
    const pendingApplication = requests.find(
      (request) =>
        request.requestType === 'application' &&
        request.requesterId === user.id &&
        request.status === 'pending'
    ) || null;
    const canManageTeam = user.role === 'admin' || project.creator_id === user.id;
    const taskCounts = tasks.reduce(
      (counts, task) => {
        counts[task.status] += 1;
        return counts;
      },
      { todo: 0, in_progress: 0, done: 0 }
    );

    return {
      projectId: project.id,
      projectName: project.name,
      brief: String(project.collaboration_brief || ''),
      canEditBrief: canManageTeam,
      canManageTeam,
      discussionCount: Number(discussionStats.total || 0),
      openDiscussionCount: Number(discussionStats.open_count || 0),
      adoptedDiscussionCount: Number(discussionStats.adopted_count || 0),
      discussions,
      reviewCount: Number(reviewCountRow.total || 0),
      openReviewCount: Number(reviewCountRow.open_count || 0),
      reviews,
      reviewTargets,
      worldbooks,
      recruitment,
      team,
      tasks,
      taskCounts,
      outline,
      outlineCounts: outline.reduce(
        (counts, node) => {
          counts[node.status] += 1;
          return counts;
        },
        { planned: 0, writing: 0, drafted: 0 }
      ),
      requests,
      isTeamMember,
      canCreateTasks: project.status === 'in_progress' && (canManageTeam || isTeamMember),
      canManageOutline: project.status === 'in_progress' &&
        (canManageTeam || isTeamMember),
      pendingApplication,
      canApply: project.status === 'in_progress' &&
        recruitment.isOpen &&
        !canManageTeam &&
        !isTeamMember &&
        !pendingApplication &&
        team.length < MAX_PROJECT_TEAM_MEMBERS,
    };
  }

  function getProjectWritingContext(projectId, user) {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id,
                p.collaboration_brief, p.created_at,
                u.username AS creator_name,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS creator_display_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE p.id = ?`
      )
      .get(projectId);
    if (!project) return null;

    const latest = db
      .prepare(
        `SELECT c.id, c.author_id, c.content, c.handoff_progress, c.handoff_threads,
                c.handoff_suggestion, c.outline_node_id,
                outline.title AS outline_node_title,
                outline.status AS outline_node_status,
                c.seq, c.created_at,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         LEFT JOIN project_outline_nodes outline ON outline.id = c.outline_node_id
         WHERE c.project_id = ?
         ORDER BY c.seq DESC
         LIMIT 1`
      )
      .get(project.id);
    const adoptedDiscussions = db
      .prepare(
        `SELECT d.id, d.category, d.content, consensus.outcome, consensus.resolved_at,
                consensus.linked_task_id, task.title AS linked_task_title,
                task.status AS linked_task_status
         FROM project_discussions d
         JOIN project_discussion_consensus consensus
           ON consensus.discussion_id = d.id AND consensus.status = 'adopted'
         LEFT JOIN project_tasks task ON task.id = consensus.linked_task_id
         WHERE d.project_id = ?
         ORDER BY consensus.resolved_at DESC, consensus.updated_at DESC
         LIMIT 8`
      )
      .all(project.id)
      .map((row) => ({
        id: row.id,
        category: row.category,
        categoryLabel: PROJECT_DISCUSSION_LABELS[row.category] || '讨论',
        proposal: row.content,
        outcome: row.outcome || '',
        linkedTask: row.linked_task_id ? {
          id: row.linked_task_id,
          title: row.linked_task_title || '创作任务',
          status: row.linked_task_status || '',
          statusLabel: PROJECT_TASK_STATUS_LABELS[row.linked_task_status] || '',
        } : null,
        resolvedAt: row.resolved_at || '',
      }));
    const isTeamMember = isProjectTeamMember(project, user.id);
    const activeTasks = getProjectTasks(project, user, isTeamMember)
      .filter((task) =>
        task.status !== 'done' &&
        (!task.assigneeId || task.assigneeId === user.id)
      )
      .slice(0, 8);
    const outline = getProjectOutline(project, user, isTeamMember);
    const activeOutlineNode = outline.find((node) => node.status === 'writing') ||
      outline.find((node) => node.status === 'planned') ||
      null;
    const openReviews = db
      .prepare(
        `SELECT review.id, review.category, review.content, review.created_at,
                continuation.id AS continuation_id, continuation.seq AS continuation_seq,
                author.username AS author_username,
                COALESCE(NULLIF(TRIM(profile.display_name), ''), author.username)
                  AS author_display_name
         FROM continuation_reviews review
         JOIN continuations continuation
           ON continuation.id = review.continuation_id
          AND continuation.project_id = review.project_id
         LEFT JOIN users author
           ON author.id = review.author_id AND author.deleted_at IS NULL
         LEFT JOIN creator_profiles profile ON profile.user_id = author.id
         WHERE review.project_id = ?
           AND continuation.author_id = ?
           AND review.status = 'open'
         ORDER BY review.created_at DESC
         LIMIT 8`
      )
      .all(project.id, user.id)
      .map((row) => ({
        id: row.id,
        continuationId: row.continuation_id,
        continuationSeq: Number(row.continuation_seq || 0),
        category: row.category,
        categoryLabel: CONTINUATION_REVIEW_LABELS[row.category] || '评审',
        content: row.content,
        authorName: row.author_display_name || row.author_username || '已删除用户',
        createdAt: row.created_at,
      }));
    const entryStatement = db.prepare(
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
         sort_order ASC, created_at ASC
       LIMIT 12`
    );
    const worldbooks = db
      .prepare(
        `SELECT w.id, w.title, w.genre, w.tone, w.premise, w.core_conflict,
                w.world_rules, w.linked_project_id, w.created_at, w.updated_at,
                p.name AS linked_project_name,
                (SELECT COUNT(*) FROM worldbook_entries entry
                 WHERE entry.worldbook_id = w.id) AS entry_count
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         WHERE w.linked_project_id = ?
         ORDER BY w.updated_at DESC
         LIMIT 4`
      )
      .all(project.id)
      .map((row) => ({
        ...mapWorldbook(row),
        entryCount: Number(row.entry_count || 0),
        entries: entryStatement.all(row.id).map((entry) => ({
          id: entry.id,
          category: entry.category,
          categoryLabel: WORLD_CATEGORY_LABELS[entry.category] || '设定',
          title: entry.title,
          contentPreview: compactTextPreview(entry.content, 240),
        })),
      }));
    const latestHandoff = latest ? {
      continuationId: latest.id,
      continuationSeq: Number(latest.seq || 0),
      authorId: latest.author_id || '',
      authorName: latest.author_display_name ||
        latest.author_username ||
        '已删除用户',
      contentPreview: compactTextPreview(latest.content, 240),
      handoff: mapContinuationHandoff(latest),
      outlineNode: latest.outline_node_id ? {
        id: latest.outline_node_id,
        title: latest.outline_node_title || '共同大纲节点',
        status: latest.outline_node_status || '',
        statusLabel: PROJECT_OUTLINE_STATUS_LABELS[latest.outline_node_status] || '',
      } : null,
      createdAt: latest.created_at,
    } : null;

    return {
      projectId: project.id,
      projectName: project.name,
      status: project.status,
      canWrite: project.status === 'in_progress' && project.current_writer_id === user.id,
      brief: String(project.collaboration_brief || ''),
      latestHandoff,
      adoptedDiscussions,
      activeTasks,
      outline,
      activeOutlineNode,
      openReviews,
      worldbooks,
      counts: {
        adoptedDiscussions: adoptedDiscussions.length,
        activeTasks: activeTasks.length,
        outlineOpen: outline.filter((node) => node.status !== 'drafted').length,
        openReviews: openReviews.length,
        worldbooks: worldbooks.length,
      },
    };
  }

  function buildWritingContextAIText(context) {
    const lines = [
      `小说：${context.projectName}`,
      `创作方向：${context.brief || '未填写'}`,
    ];
    if (context.latestHandoff) {
      const latest = context.latestHandoff;
      lines.push(
        `最近正文：第 ${latest.continuationSeq} 段，${latest.authorName}，${latest.contentPreview}`
      );
      if (hasHandoffContent(latest.handoff)) {
        lines.push(
          `上一棒推进：${latest.handoff.progress || '未填写'}`,
          `上一棒未解线索：${latest.handoff.openThreads || '未填写'}`,
          `上一棒建议：${latest.handoff.nextSuggestion || '未填写'}`
        );
      }
    }
    if (context.activeOutlineNode) {
      lines.push(
        `当前大纲节点：${context.activeOutlineNode.title}` +
        `${context.activeOutlineNode.description
          ? `；${context.activeOutlineNode.description}`
          : ''}`
      );
    }
    for (const node of context.outline.slice(0, 12)) {
      lines.push(
        `共同大纲${node.statusLabel}：${node.title}` +
        `${node.description ? `；${node.description}` : ''}`
      );
    }
    for (const discussion of context.adoptedDiscussions) {
      lines.push(
        `已采纳${discussion.categoryLabel}：${discussion.outcome || discussion.proposal}`
      );
    }
    for (const task of context.activeTasks) {
      lines.push(
        `待办任务：${task.title}${task.description ? `；${task.description}` : ''}`
      );
    }
    for (const review of context.openReviews) {
      lines.push(
        `本人第 ${review.continuationSeq} 段待处理${review.categoryLabel}：${review.content}`
      );
    }
    for (const worldbook of context.worldbooks) {
      lines.push(
        `世界书《${worldbook.title}》：${worldbook.premise || worldbook.coreConflict || '未填写总览'}`
      );
      for (const entry of worldbook.entries) {
        lines.push(`${entry.categoryLabel}“${entry.title}”：${entry.contentPreview}`);
      }
    }
    return lines.join('\n').slice(0, 14000);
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

  function getPacaTasks(dayId) {
    if (!dayId) return [];
    return db
      .prepare(
        `SELECT t.*,
                COALESCE((
                  SELECT SUM(s.duration_seconds)
                  FROM paca_action_sessions s
                  WHERE s.task_id = t.id AND s.ended_at IS NOT NULL
                ), 0) AS elapsed_seconds,
                (
                  SELECT COUNT(*)
                  FROM paca_action_sessions s
                  WHERE s.task_id = t.id AND s.ended_at IS NOT NULL
                ) AS action_session_count,
                (
                  SELECT s.id
                  FROM paca_action_sessions s
                  WHERE s.task_id = t.id AND s.ended_at IS NULL
                  LIMIT 1
                ) AS active_session_id,
                (
                  SELECT s.started_at
                  FROM paca_action_sessions s
                  WHERE s.task_id = t.id AND s.ended_at IS NULL
                  LIMIT 1
                ) AS active_started_at,
                link.project_task_id AS source_project_task_id,
                pt.project_id AS source_project_id,
                p.name AS source_project_name,
                pt.status AS source_project_task_status
         FROM paca_tasks t
         LEFT JOIN project_task_paca_links link ON link.paca_task_id = t.id
         LEFT JOIN project_tasks pt ON pt.id = link.project_task_id
         LEFT JOIN projects p ON p.id = pt.project_id
         WHERE t.day_id = ?
         ORDER BY t.sort_order ASC, t.created_at ASC`
      )
      .all(dayId)
      .map((row) => ({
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
        sourceProjectTask: row.source_project_task_id ? {
          id: row.source_project_task_id,
          projectId: row.source_project_id,
          projectName: row.source_project_name,
          status: row.source_project_task_status,
          statusLabel: PROJECT_TASK_STATUS_LABELS[row.source_project_task_status] ||
            row.source_project_task_status,
        } : null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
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

  function buildPacaDayPayload(day, date) {
    const tasks = getPacaTasks(day?.id);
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

  function getCreatorWorkspace(user) {
    const date = beijingDateKey();
    const openingDraft = getWritingDraft(user.id, 'opening');
    const activeWriting = db
      .prepare(
        `SELECT p.id AS project_id, p.name AS project_name, p.updated_at AS project_updated_at,
                d.content AS draft_content, d.updated_at AS draft_updated_at,
                COUNT(c.id) AS continuation_count,
                COALESCE(SUM(LENGTH(c.content)), 0) AS character_count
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
      .map((row) => ({
        projectId: row.project_id,
        projectName: row.project_name,
        projectUpdatedAt: row.project_updated_at,
        continuationCount: Number(row.continuation_count || 0),
        characterCount: Number(row.character_count || 0),
        draftCharacterCount: String(row.draft_content || '').length,
        draftPreview: compactTextPreview(row.draft_content),
        draftUpdatedAt: row.draft_updated_at || '',
        draftUpdatedAtEpochMs: beijingEpochMs(row.draft_updated_at),
      }));
    const assignedTasks = getAssignedProjectTasks(user);
    const pacaDay = buildPacaDayPayload(getOwnedPacaDay(date, user.id), date);
    const unreadCount = Number(
      db.prepare(
        'SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND is_read = 0'
      ).get(user.id).c || 0
    );
    const unreadMessages = getUserMessages(user.id, { unreadOnly: true, limit: 3 });

    return {
      date,
      generatedAt: nowIso(),
      openingDraft: openingDraft ? {
        title: openingDraft.title || '',
        openingMode: openingDraft.opening_mode || 'manual',
        characterCount: String(openingDraft.content || '').length,
        preview: compactTextPreview(openingDraft.content),
        updatedAt: openingDraft.updated_at,
        updatedAtEpochMs: beijingEpochMs(openingDraft.updated_at),
      } : null,
      activeWriting,
      assignedTaskCount: assignedTasks.length,
      assignedTasks: assignedTasks.slice(0, 5),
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
          sourceProjectTask: task.sourceProjectTask,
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
    const pacaDay = buildPacaDayPayload(getOwnedPacaDay(date, user.id), date);
    const worldbooks = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN linked_project_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS linked
         FROM worldbooks
         WHERE owner_id = ?`
      )
      .get(user.id);
    const keeper = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN optimized_at IS NULL THEN 1 ELSE 0 END), 0) AS pending
         FROM keeper_items
         WHERE owner_id = ?`
      )
      .get(user.id);
    const library = db.prepare('SELECT COUNT(*) AS total FROM library_books').get();
    const projectStats = collaboration.memberships.slice(0, 20).map((project) => {
      const worldbookCount = db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM worldbooks
           WHERE owner_id = ? AND linked_project_id = ?`
        )
        .get(user.id, project.projectId).c;
      const openTaskCount = db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM project_tasks
           WHERE project_id = ? AND status <> 'done'`
        )
        .get(project.projectId).c;
      const pacaTaskCount = db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM project_task_paca_links link
           JOIN project_tasks task ON task.id = link.project_task_id
           WHERE link.user_id = ? AND link.plan_date = ? AND task.project_id = ?`
        )
        .get(user.id, date, project.projectId).c;
      return {
        id: project.projectId,
        name: project.projectName,
        role: project.role,
        status: project.projectStatus,
        worldbookCount: Number(worldbookCount || 0),
        openTaskCount: Number(openTaskCount || 0),
        pacaTaskCount: Number(pacaTaskCount || 0),
      };
    });
    const focusId = workspace.activeWriting[0]?.projectId ||
      workspace.assignedTasks[0]?.projectId ||
      pacaDay.tasks.find((task) => task.sourceProjectTask)?.sourceProjectTask?.projectId ||
      projectStats[0]?.id || '';
    const focusProject = projectStats.find((project) => project.id === focusId) || null;

    return {
      date,
      next: worldbooks.total === 0
        ? 'worldbook'
        : focusProject?.openTaskCount > 0 && pacaDay.totals.taskCount === 0
          ? 'paca'
          : focusProject
            ? 'novel'
            : 'keeper',
      steps: [
        {
          id: 'library',
          phase: '参考',
          label: '图书馆',
          detail: `${Number(library.total || 0)} 本可用参考`,
          count: Number(library.total || 0),
        },
        {
          id: 'worldbook',
          phase: '设定',
          label: '世界书',
          detail: `${Number(worldbooks.total || 0)} 本 · ${Number(worldbooks.linked || 0)} 本已关联`,
          count: Number(worldbooks.total || 0),
        },
        {
          id: 'tavern',
          phase: '试演',
          label: 'AI 酒馆',
          detail: '共用 WF 账号进入',
          count: null,
        },
        {
          id: 'novel',
          phase: '创作',
          label: '流浪小说',
          detail: `${projectStats.length} 部参与中的作品`,
          count: projectStats.length,
        },
        {
          id: 'paca',
          phase: '行动',
          label: 'PACA',
          detail: `${pacaDay.totals.actualScore} / ${pacaDay.totals.plannedScore} 分 · ${pacaDay.totals.taskCount} 项`,
          count: pacaDay.totals.taskCount,
        },
        {
          id: 'keeper',
          phase: '整理',
          label: '扶正器',
          detail: `${Number(keeper.pending || 0)} 件待整理`,
          count: Number(keeper.pending || 0),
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

  const claimProjectTx = db.transaction((projectId, userId) => {
    const project = db.prepare('SELECT id, status, current_writer_id FROM projects WHERE id = ?').get(projectId);
    if (!project) return { ok: false, code: 404, error: '项目不存在' };
    if (project.status === 'completed') return { ok: false, code: 409, error: '项目已完成，不可续写' };
    if (project.current_writer_id && project.current_writer_id !== userId) {
      return { ok: false, code: 409, error: '当前已有其他用户持有续写权' };
    }

    db.prepare(
      `UPDATE projects
       SET current_writer_id = ?, lock_version = lock_version + 1, updated_at = ?
       WHERE id = ? AND (current_writer_id IS NULL OR current_writer_id = ?)`
    ).run(userId, nowIso(), projectId, userId);

    return { ok: true };
  });

  const continueProjectTx = db.transaction((
    projectId,
    userId,
    content,
    handoff,
    outlineNodeId,
    completeOutlineNode
  ) => {
    const project = db.prepare('SELECT id, status, current_writer_id FROM projects WHERE id = ?').get(projectId);
    if (!project) return { ok: false, code: 404, error: '项目不存在' };
    if (project.status === 'completed') return { ok: false, code: 409, error: '项目已完成，不可续写' };
    if (project.current_writer_id !== userId) return { ok: false, code: 409, error: '你未持有续写权' };

    const safe = String(content || '').trim();
    if (safe) {
      const outlineValidation = validateWritableOutlineNode(
        projectId,
        outlineNodeId,
        completeOutlineNode
      );
      if (!outlineValidation.ok) {
        return { ok: false, code: 400, error: outlineValidation.error };
      }
      const safeHandoff = normalizeHandoff(handoff);
      const nextSeqRow = db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS nextSeq FROM continuations WHERE project_id = ?').get(projectId);
      db.prepare(
        `INSERT INTO continuations
         (id, project_id, author_id, content, handoff_progress, handoff_threads,
          handoff_suggestion, outline_node_id, seq, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uuidv4(),
        projectId,
        userId,
        safe,
        safeHandoff.progress,
        safeHandoff.openThreads,
        safeHandoff.nextSuggestion,
        outlineValidation.node?.id || null,
        nextSeqRow.nextSeq,
        nowIso()
      );
      if (outlineValidation.node) {
        db.prepare(
          `UPDATE project_outline_nodes
           SET status = ?, updated_at = ?
           WHERE id = ? AND project_id = ?`
        ).run(
          completeOutlineNode ? 'drafted' : 'writing',
          nowIso(),
          outlineValidation.node.id,
          projectId
        );
      }
      deleteWritingDraft(userId, 'continuation', projectId);
    }

    db.prepare('UPDATE projects SET current_writer_id = NULL, lock_version = lock_version + 1, updated_at = ? WHERE id = ?').run(nowIso(), projectId);
    return {
      ok: true,
      added: Boolean(safe),
      outlineNodeId: safe && outlineNodeId ? outlineNodeId : '',
      completedOutlineNode: Boolean(safe && outlineNodeId && completeOutlineNode),
    };
  });

  const reviseContinuationTx = db.transaction(({
    projectId,
    continuationId,
    editor,
    content,
    note,
    baseRevisionCount,
    reviewIds,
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
    if (editor.role !== 'admin' && continuation.author_id !== editor.id) {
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
    if (currentRevisionCount >= MAX_CONTINUATION_REVISIONS) {
      return {
        ok: false,
        code: 409,
        error: `每段正文最多保留 ${MAX_CONTINUATION_REVISIONS} 次修订`,
      };
    }
    if (continuation.content === content) {
      return { ok: false, code: 409, error: '正文内容没有发生变化' };
    }

    let reviews = [];
    if (reviewIds.length) {
      const placeholders = reviewIds.map(() => '?').join(', ');
      reviews = db
        .prepare(
          `SELECT id, author_id, status, category, content
           FROM continuation_reviews
           WHERE project_id = ? AND continuation_id = ?
             AND id IN (${placeholders})`
        )
        .all(projectId, continuation.id, ...reviewIds);
      if (reviews.length !== reviewIds.length) {
        return { ok: false, code: 400, error: '关联评审中包含无效项目' };
      }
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
    const insertLink = db.prepare(
      `INSERT INTO continuation_revision_reviews (revision_id, review_id, linked_at)
       VALUES (?, ?, ?)`
    );
    for (const review of reviews) {
      insertLink.run(revisionId, review.id, t);
    }
    const resolvedReviewIds = reviews
      .filter((review) => review.status === 'open')
      .map((review) => review.id);
    if (resolvedReviewIds.length) {
      const placeholders = resolvedReviewIds.map(() => '?').join(', ');
      db.prepare(
        `UPDATE continuation_reviews
         SET status = 'resolved', resolved_by = ?, resolved_at = ?, updated_at = ?
         WHERE id IN (${placeholders}) AND status = 'open'`
      ).run(editor.id, t, t, ...resolvedReviewIds);
    }
    db.prepare('UPDATE continuations SET content = ? WHERE id = ?')
      .run(content, continuation.id);
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(t, projectId);
    return {
      ok: true,
      revisionId,
      revisionCount: currentRevisionCount + 1,
      resolvedReviewCount: resolvedReviewIds.length,
      continuation,
      reviews,
      createdAt: t,
    };
  });

  app.use('/wf/api', attachUser);

  app.get('/wf/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'wf-server',
      aiProvider: provider.name,
      worldbooks: true,
      paca: true,
      keeper: true,
      assistant: true,
      writingDrafts: true,
      collaborationRooms: true,
      creatorCommunity: true,
      collaborationTeams: true,
      collaborationTasks: true,
      creatorWorkspace: true,
      creatorNotifications: true,
      collaborationRecruitmentBoard: true,
      continuationReviews: true,
      continuationRevisions: true,
      discussionConsensus: true,
      writingContext: true,
      continuationHandoffs: true,
      collaborativeOutline: true,
      projectSubscriptions: true,
      projectFeedback: true,
      feedbackWorkflow: true,
    });
  });

  app.get('/wf/api/assistant/status', (_req, res) => {
    try {
      const knowledge = getSiteKnowledge(resolvedSiteRoot);
      return res.json({
        ok: true,
        provider: provider.name,
        knowledgeVersion: knowledge.version,
        pages: knowledge.pages,
        pageCount: knowledge.pageCount,
      });
    } catch (error) {
      console.error('[WF assistant] knowledge scan failed:', error.message);
      return fail(res, 503, '助手知识库暂时不可用');
    }
  });

  app.post('/wf/api/assistant/chat', assistantLimiter, async (req, res) => {
    try {
      const question = String(req.body?.question || '').trim();
      if (!question) return fail(res, 400, '请输入你的问题');
      if (checkMaxLength(res, question, MAX_SITE_ASSISTANT_QUESTION_LENGTH, '问题')) return;
      if (typeof provider.answerSiteAssistant !== 'function') {
        return fail(res, 503, 'AI 助手暂时不可用');
      }

      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history = rawHistory
        .slice(-MAX_SITE_ASSISTANT_HISTORY_LENGTH)
        .map((message) => ({
          role: message?.role === 'assistant' ? 'assistant' : 'user',
          content: String(message?.content || '').trim().slice(0, MAX_SITE_ASSISTANT_MESSAGE_LENGTH),
        }))
        .filter((message) => message.content);
      const currentPath = String(req.body?.page?.path || req.body?.currentPath || '/')
        .split(/[?#]/)[0]
        .trim()
        .slice(0, 240);
      const currentTitle = String(req.body?.page?.title || req.body?.currentTitle || '').trim().slice(0, 160);
      const knowledge = getSiteKnowledge(resolvedSiteRoot);
      const cacheKey = history.length
        ? ''
        : assistantCacheKey(knowledge.version, currentPath, question);
      let answer = cacheKey ? getCachedAssistantAnswer(cacheKey) : '';
      let cached = Boolean(answer);

      if (!answer) {
        let pending = cacheKey ? assistantInFlight.get(cacheKey) : null;
        if (!pending) {
          pending = Promise.resolve(provider.answerSiteAssistant({
            question,
            currentPath,
            currentTitle,
            history,
            knowledge: knowledge.text,
            knowledgeVersion: knowledge.version,
          })).then((value) =>
            normalizeAssistantAnswer(value).slice(0, MAX_SITE_ASSISTANT_ANSWER_LENGTH)
          );
          if (cacheKey) assistantInFlight.set(cacheKey, pending);
        } else {
          cached = true;
        }

        try {
          answer = await pending;
          if (cacheKey && answer) cacheAssistantAnswer(cacheKey, answer);
        } finally {
          if (cacheKey && assistantInFlight.get(cacheKey) === pending) {
            assistantInFlight.delete(cacheKey);
          }
        }
      }
      if (!answer) return fail(res, 503, 'AI 助手暂时没有返回内容');

      return res.json({
        answer,
        provider: provider.name,
        knowledgeVersion: knowledge.version,
        cached,
      });
    } catch (error) {
      console.error('[WF assistant] request failed:', error.message);
      return fail(res, 503, 'AI 助手暂时不可用，请稍后再试');
    }
  });

  app.post('/wf/api/auth/register', authLimiter, async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!username || username.length < 2) return fail(res, 400, '用户名至少 2 个字符');
    if (checkMaxLength(res, username, MAX_USERNAME_LENGTH, '用户名')) return;
    if (password.length < 6) return fail(res, 400, '密码至少 6 位');

    const existed = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existed) return fail(res, 409, '用户名已存在');

    const hash = await bcrypt.hash(password, 12);
    const role = username === String(process.env.WF_ADMIN_USERNAME || 'admin') ? 'admin' : 'user';
    db.prepare('INSERT INTO users (id, username, password_hash, role, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL)').run(
      uuidv4(),
      username,
      hash,
      role,
      nowIso()
    );

    return res.json({ ok: true, role });
  });

  app.post('/wf/api/auth/login', authLimiter, async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    cleanExpiredSessions(db, true);
    const user = db.prepare('SELECT id, username, password_hash, role FROM users WHERE username = ?').get(username);

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return fail(res, 401, '用户名或密码错误');
    }

    const sid = uuidv4();
    db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
      sid,
      user.id,
      nowIso(),
      plusDays(SESSION_DAYS)
    );

    // 清掉可能存在的旧版 host-only cookie，避免新旧会话并存
    if (cookieDomain) {
      res.clearCookie('wf_sid', { httpOnly: true, sameSite: cookieSameSite, secure: cookieSecure });
    }
    res.cookie('wf_sid', sid, {
      httpOnly: true,
      sameSite: cookieSameSite,
      secure: cookieSecure,
      domain: cookieDomain,
      maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    });

    return res.json({ ok: true, user: { id: user.id, username: user.username, role: user.role } });
  });

  app.post('/wf/api/auth/logout', requireAuth, (req, res) => {
    const sid = req.cookies.wf_sid;
    if (sid) db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
    // 同时清除全域与 host-only 两种形态的 cookie
    res.clearCookie('wf_sid', { httpOnly: true, sameSite: cookieSameSite, secure: cookieSecure });
    if (cookieDomain) {
      res.clearCookie('wf_sid', { httpOnly: true, sameSite: cookieSameSite, secure: cookieSecure, domain: cookieDomain });
    }
    res.json({ ok: true });
  });

  // 供 nginx auth_request 调用：AI 角色酒馆（SillyTavern）使用 WF 账号登录
  app.get('/wf/api/auth/st-auth', createStAuthHandler(db));

  app.get('/wf/api/auth/me', (req, res) => {
    if (!req.user) return res.json({ loggedIn: false });
    cleanMessageData(db);
    const unread = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND is_read = 0').get(req.user.id).c;
    return res.json({ loggedIn: true, user: req.user, unreadCount: unread });
  });

  app.get('/wf/api/creator/workspace', requireAuth, (req, res) => {
    cleanMessageData(db);
    return res.json({ workspace: getCreatorWorkspace(req.user) });
  });

  app.get('/wf/api/flow/summary', requireAuth, (req, res) => {
    cleanMessageData(db);
    return res.json({ flow: getFlowSummary(req.user) });
  });

  app.get('/wf/api/community/profile', requireAuth, (req, res) => {
    res.json({ profile: getCreatorProfile(req.user.id, req.user.id) });
  });

  app.post('/wf/api/community/profile', requireAuth, (req, res) => {
    const displayName = String(req.body?.displayName || '').trim();
    const bio = String(req.body?.bio || '').trim();
    const collaborationStatus = String(req.body?.collaborationStatus || 'open').trim();
    const rawSpecialties = Array.isArray(req.body?.specialties)
      ? req.body.specialties
      : String(req.body?.specialties || '').split(/[,，、]/);
    const populatedSpecialties = rawSpecialties
      .map((item) => String(item || '').trim())
      .filter(Boolean);
    if (checkMaxLength(res, displayName, MAX_CREATOR_DISPLAY_NAME_LENGTH, '显示名')) return;
    if (checkMaxLength(res, bio, MAX_CREATOR_BIO_LENGTH, '个人简介')) return;
    if (populatedSpecialties.length > MAX_CREATOR_SPECIALTIES) {
      return fail(res, 400, `擅长方向最多填写 ${MAX_CREATOR_SPECIALTIES} 项`);
    }
    if (populatedSpecialties.some((item) => item.length > MAX_CREATOR_SPECIALTY_LENGTH)) {
      return fail(res, 400, `每项擅长方向不能超过 ${MAX_CREATOR_SPECIALTY_LENGTH} 个字符`);
    }
    if (!CREATOR_COLLABORATION_STATUSES.has(collaborationStatus)) {
      return fail(res, 400, '合作状态无效');
    }
    const specialties = normalizeCreatorSpecialties(populatedSpecialties);
    db.prepare(
      `INSERT INTO creator_profiles
       (user_id, display_name, bio, specialties, collaboration_status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         display_name = excluded.display_name,
         bio = excluded.bio,
         specialties = excluded.specialties,
         collaboration_status = excluded.collaboration_status,
         updated_at = excluded.updated_at`
    ).run(
      req.user.id,
      displayName,
      bio,
      JSON.stringify(specialties),
      collaborationStatus,
      nowIso()
    );
    res.json({ ok: true, profile: getCreatorProfile(req.user.id, req.user.id) });
  });

  app.get('/wf/api/community/creators', requireAuth, (req, res) => {
    const query = String(req.query?.query || '').trim().slice(0, 80);
    const requestedLimit = parseInteger(req.query?.limit);
    const requestedOffset = parseInteger(req.query?.offset);
    const limit = Math.max(1, Math.min(50, requestedLimit || 24));
    const offset = Math.max(0, Math.min(1000, requestedOffset || 0));
    res.json(listCreators(req.user.id, query, limit, offset));
  });

  app.get('/wf/api/community/recruitments', requireAuth, (req, res) => {
    const query = String(req.query?.query || '').trim().slice(0, 80);
    const requestedLimit = parseInteger(req.query?.limit);
    const requestedOffset = parseInteger(req.query?.offset);
    const limit = Math.max(1, Math.min(50, requestedLimit || 24));
    const offset = Math.max(0, Math.min(1000, requestedOffset || 0));
    res.json(listRecruitments(req.user, query, limit, offset));
  });

  app.get('/wf/api/community/subscriptions', requireAuth, (req, res) => {
    const subscriptions = listProjectSubscriptions(req.user.id);
    res.json({
      subscriptions,
      total: subscriptions.length,
    });
  });

  app.get('/wf/api/community/feed', requireAuth, (req, res) => {
    res.json({
      activities: getCreatorActivities({
        viewerId: req.user.id,
        limit: 60,
      }),
    });
  });

  app.get('/wf/api/community/collaboration', requireAuth, (req, res) => {
    res.json(getCollaborationCenter(req.user));
  });

  app.get('/wf/api/community/creators/:id', requireAuth, (req, res) => {
    const profile = getCreatorProfile(req.params.id, req.user.id);
    if (!profile) return fail(res, 404, '创作者不存在');
    return res.json({
      profile,
      projects: getCreatorProjects(profile.id),
      activities: getCreatorActivities({
        viewerId: req.user.id,
        creatorId: profile.id,
        limit: 30,
      }),
    });
  });

  app.post('/wf/api/community/creators/:id/follow', requireAuth, (req, res) => {
    if (req.params.id === req.user.id) return fail(res, 400, '不能关注自己');
    const target = getCreatorProfile(req.params.id, req.user.id);
    if (!target) return fail(res, 404, '创作者不存在');
    db.prepare(
      `INSERT OR IGNORE INTO creator_follows (follower_id, followed_id, created_at)
       VALUES (?, ?, ?)`
    ).run(req.user.id, target.id, nowIso());
    res.json({ ok: true, profile: getCreatorProfile(target.id, req.user.id) });
  });

  app.delete('/wf/api/community/creators/:id/follow', requireAuth, (req, res) => {
    if (req.params.id === req.user.id) return fail(res, 400, '不能取消关注自己');
    const target = getCreatorProfile(req.params.id, req.user.id);
    if (!target) return fail(res, 404, '创作者不存在');
    db.prepare(
      'DELETE FROM creator_follows WHERE follower_id = ? AND followed_id = ?'
    ).run(req.user.id, target.id);
    res.json({ ok: true, profile: getCreatorProfile(target.id, req.user.id) });
  });

  app.post('/wf/api/projects/:id/subscription', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (project.creator_id === req.user.id) {
      return fail(res, 409, '自己创建的作品会自动出现在创作工作台，无需追更');
    }
    db.prepare(
      `INSERT OR IGNORE INTO project_subscriptions
       (subscriber_id, project_id, created_at)
       VALUES (?, ?, ?)`
    ).run(req.user.id, project.id, nowIso());
    const subscriberCount = Number(
      db.prepare(
        'SELECT COUNT(*) AS count FROM project_subscriptions WHERE project_id = ?'
      ).get(project.id).count || 0
    );
    res.json({ ok: true, isSubscribed: true, subscriberCount });
  });

  app.delete('/wf/api/projects/:id/subscription', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    db.prepare(
      'DELETE FROM project_subscriptions WHERE subscriber_id = ? AND project_id = ?'
    ).run(req.user.id, project.id);
    const subscriberCount = Number(
      db.prepare(
        'SELECT COUNT(*) AS count FROM project_subscriptions WHERE project_id = ?'
      ).get(project.id).count || 0
    );
    res.json({ ok: true, isSubscribed: false, subscriberCount });
  });

  app.get('/wf/api/projects/:id/feedback', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const feedback = getProjectFeedback(project.id, req.user);
    const total = Number(
      db.prepare(
        'SELECT COUNT(*) AS count FROM project_feedback WHERE project_id = ?'
      ).get(project.id).count || 0
    );
    return res.json({ feedback, total });
  });

  app.post(
    '/wf/api/projects/:id/feedback',
    communityWriteLimiter,
    requireAuth,
    (req, res) => {
      const project = db
        .prepare('SELECT id, name FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return fail(res, 404, '项目不存在');
      const category = String(req.body?.category || '').trim();
      const content = String(req.body?.content || '').trim();
      if (!PROJECT_FEEDBACK_CATEGORIES.has(category)) {
        return fail(res, 400, '请选择有效的回响类型');
      }
      if (!content) return fail(res, 400, '请写下具体回响');
      if (checkMaxLength(res, content, MAX_PROJECT_FEEDBACK_LENGTH, '回响内容')) return;

      const projectCount = Number(
        db.prepare(
          'SELECT COUNT(*) AS count FROM project_feedback WHERE project_id = ?'
        ).get(project.id).count || 0
      );
      if (projectCount >= MAX_PROJECT_FEEDBACK_PER_PROJECT) {
        return fail(res, 409, '这部作品的回响已达到上限');
      }
      const userCount = Number(
        db.prepare(
          `SELECT COUNT(*) AS count
           FROM project_feedback
           WHERE project_id = ? AND author_id = ?`
        ).get(project.id, req.user.id).count || 0
      );
      if (userCount >= MAX_PROJECT_FEEDBACK_PER_USER) {
        return fail(res, 409, `每位创作者最多可为同一作品留下 ${MAX_PROJECT_FEEDBACK_PER_USER} 条回响`);
      }
      const duplicate = db
        .prepare(
          `SELECT id FROM project_feedback
           WHERE project_id = ? AND author_id = ? AND content = ?
           LIMIT 1`
        )
        .get(project.id, req.user.id, content);
      if (duplicate) return fail(res, 409, '相同的回响已经发布');

      const feedbackId = uuidv4();
      const createdAt = nowIso();
      db.prepare(
        `INSERT INTO project_feedback
         (id, project_id, author_id, category, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        feedbackId,
        project.id,
        req.user.id,
        category,
        content,
        createdAt,
        createdAt
      );
      notifyProjectParticipants(
        project.id,
        req.user.id,
        `${req.user.username} 为《${project.name}》留下了${PROJECT_FEEDBACK_LABELS[category]}：${compactTextPreview(content, 100)}`,
        {
          kind: 'feedback',
          title: '作品收到新回响',
          action: 'project',
          targetId: feedbackId,
        }
      );
      const feedback = getProjectFeedback(project.id, req.user)
        .find((item) => item.id === feedbackId);
      return res.json({ ok: true, feedback });
    }
  );

  app.post(
    '/wf/api/projects/:id/feedback/:feedbackId/response',
    communityWriteLimiter,
    requireAuth,
    (req, res) => {
      const feedback = getProjectFeedbackContext(
        req.params.id,
        req.params.feedbackId
      );
      if (!feedback) return fail(res, 404, '回响不存在');
      const canManage = req.user.role === 'admin' ||
        feedback.project_creator_id === req.user.id;
      if (!canManage) return fail(res, 403, '只有作品创建者或管理员可以回应回响');
      const response = String(req.body?.response || '').trim();
      if (!response) return fail(res, 400, '回应内容不能为空');
      if (checkMaxLength(
        res,
        response,
        MAX_PROJECT_FEEDBACK_RESPONSE_LENGTH,
        '回应内容'
      )) return;
      if (feedback.creator_response === response) {
        const current = getProjectFeedback(feedback.project_id, req.user)
          .find((item) => item.id === feedback.id);
        return res.json({ ok: true, feedback: current });
      }

      const respondedAt = nowIso();
      db.prepare(
        `UPDATE project_feedback
         SET creator_response = ?, responded_by = ?, responded_at = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`
      ).run(
        response,
        req.user.id,
        respondedAt,
        respondedAt,
        feedback.id,
        feedback.project_id
      );
      if (feedback.author_id && feedback.author_id !== req.user.id) {
        notifyUser(
          feedback.author_id,
          req.user.id,
          `${req.user.username} 回应了你为《${feedback.project_name}》留下的回响：${compactTextPreview(response, 120)}`,
          {
            kind: 'feedback',
            title: '作品创建者回应了你的回响',
            projectId: feedback.project_id,
            action: 'project',
            targetId: feedback.id,
          }
        );
      }
      if (req.user.role === 'admin' && feedback.project_creator_id !== req.user.id) {
        writeAudit(req.user.id, 'respond_project_feedback', 'project_feedback', feedback.id, {
          projectId: feedback.project_id,
        });
      }
      const updated = getProjectFeedback(feedback.project_id, req.user)
        .find((item) => item.id === feedback.id);
      return res.json({ ok: true, feedback: updated });
    }
  );

  app.post(
    '/wf/api/projects/:id/feedback/:feedbackId/convert',
    communityWriteLimiter,
    requireAuth,
    (req, res) => {
      const feedback = getProjectFeedbackContext(
        req.params.id,
        req.params.feedbackId
      );
      if (!feedback) return fail(res, 404, '回响不存在');
      const canManage = req.user.role === 'admin' ||
        feedback.project_creator_id === req.user.id;
      if (!canManage) {
        return fail(res, 403, '只有作品创建者或管理员可以转化回响');
      }
      const target = String(req.body?.target || '').trim();
      if (target !== 'discussion' && target !== 'task') {
        return fail(res, 400, '请选择转为协作讨论或创作任务');
      }
      if (feedback.linked_discussion_id || feedback.linked_task_id) {
        return fail(res, 409, '这条回响已经进入正式协作流程');
      }
      if (target === 'task' && feedback.project_status !== 'in_progress') {
        return fail(res, 409, '已完成项目不能创建新任务');
      }

      if (target === 'discussion') {
        const count = Number(
          db.prepare(
            'SELECT COUNT(*) AS count FROM project_discussions WHERE project_id = ?'
          ).get(feedback.project_id).count || 0
        );
        if (count >= MAX_PROJECT_DISCUSSIONS) {
          return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_DISCUSSIONS} 条讨论`);
        }
      } else {
        const count = Number(
          db.prepare(
            'SELECT COUNT(*) AS count FROM project_tasks WHERE project_id = ?'
          ).get(feedback.project_id).count || 0
        );
        if (count >= MAX_PROJECT_TASKS) {
          return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_TASKS} 个创作任务`);
        }
      }

      const linkedId = uuidv4();
      const t = nowIso();
      const authorName = feedback.author_display_name ||
        feedback.author_username ||
        '已删除用户';
      const feedbackLabel = PROJECT_FEEDBACK_LABELS[feedback.category] || '作品回响';
      const discussionCategory = PROJECT_FEEDBACK_DISCUSSION_CATEGORIES[feedback.category] ||
        'idea';
      const discussionContent = [
        `来自 ${authorName} 的${feedbackLabel}`,
        feedback.content,
      ].join('\n');
      const taskTitle = `跟进回响：${compactTextPreview(feedback.content, 42)}`
        .slice(0, MAX_PROJECT_TASK_TITLE_LENGTH);
      const taskDescription = [
        `来源：${authorName} 为《${feedback.project_name}》留下的${feedbackLabel}`,
        feedback.content,
      ].join('\n').slice(0, MAX_PROJECT_TASK_DESCRIPTION_LENGTH);

      db.transaction(() => {
        if (target === 'discussion') {
          db.prepare(
            `INSERT INTO project_discussions
             (id, project_id, author_id, category, content, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).run(
            linkedId,
            feedback.project_id,
            req.user.id,
            discussionCategory,
            discussionContent,
            t,
            t
          );
          db.prepare(
            `UPDATE project_feedback
             SET linked_discussion_id = ?, updated_at = ?
             WHERE id = ? AND project_id = ?`
          ).run(linkedId, t, feedback.id, feedback.project_id);
        } else {
          db.prepare(
            `INSERT INTO project_tasks
             (id, project_id, title, description, status, assignee_id, due_date,
              created_by, completed_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'todo', NULL, NULL, ?, NULL, ?, ?)`
          ).run(
            linkedId,
            feedback.project_id,
            taskTitle,
            taskDescription,
            req.user.id,
            t,
            t
          );
          db.prepare(
            `UPDATE project_feedback
             SET linked_task_id = ?, updated_at = ?
             WHERE id = ? AND project_id = ?`
          ).run(linkedId, t, feedback.id, feedback.project_id);
        }
      })();

      const action = target === 'discussion' ? 'discussions' : 'tasks';
      const title = target === 'discussion'
        ? '作品回响已转为协作讨论'
        : '作品回响已转为创作任务';
      const message = target === 'discussion'
        ? `${req.user.username} 将《${feedback.project_name}》的一条作品回响转为了协作讨论。`
        : `${req.user.username} 将《${feedback.project_name}》的一条作品回响转为了创作任务。`;
      notifyProjectParticipants(
        feedback.project_id,
        req.user.id,
        message,
        {
          kind: target === 'discussion' ? 'discussion' : 'task',
          title,
          action,
          targetId: linkedId,
        },
        [feedback.author_id]
      );
      if (feedback.author_id && feedback.author_id !== req.user.id) {
        notifyUser(
          feedback.author_id,
          req.user.id,
          `${req.user.username} 将你为《${feedback.project_name}》留下的${feedbackLabel}转为了${target === 'discussion' ? '协作讨论' : '创作任务'}。`,
          {
            kind: target === 'discussion' ? 'discussion' : 'task',
            title: '你的回响进入了正式协作',
            projectId: feedback.project_id,
            action,
            targetId: linkedId,
          }
        );
      }
      if (req.user.role === 'admin' && feedback.project_creator_id !== req.user.id) {
        writeAudit(req.user.id, 'convert_project_feedback', 'project_feedback', feedback.id, {
          projectId: feedback.project_id,
          target,
          linkedId,
        });
      }
      const updated = getProjectFeedback(feedback.project_id, req.user)
        .find((item) => item.id === feedback.id);
      return res.json({
        ok: true,
        feedback: updated,
        linkedAction: updated?.linkedAction || null,
      });
    }
  );

  app.delete(
    '/wf/api/projects/:id/feedback/:feedbackId',
    requireAuth,
    (req, res) => {
      const feedback = db
        .prepare(
          `SELECT feedback.id, feedback.author_id, project.creator_id
           FROM project_feedback feedback
           JOIN projects project ON project.id = feedback.project_id
           WHERE feedback.id = ? AND feedback.project_id = ?`
        )
        .get(req.params.feedbackId, req.params.id);
      if (!feedback) return fail(res, 404, '回响不存在');
      const canDelete = req.user.role === 'admin' ||
        feedback.author_id === req.user.id ||
        feedback.creator_id === req.user.id;
      if (!canDelete) return fail(res, 403, '你没有权限删除这条回响');
      db.prepare('DELETE FROM project_feedback WHERE id = ?').run(feedback.id);
      if (req.user.role === 'admin' && feedback.author_id !== req.user.id) {
        writeAudit(req.user.id, 'delete_project_feedback', 'project_feedback', feedback.id, {
          projectId: req.params.id,
        });
      }
      return res.json({ ok: true });
    }
  );

  app.post(
    '/wf/api/projects/:id/feedback/:feedbackId/helpful',
    communityWriteLimiter,
    requireAuth,
    (req, res) => {
      const feedback = db
        .prepare(
          `SELECT feedback.id, feedback.author_id, feedback.content,
                  project.id AS project_id, project.name AS project_name
           FROM project_feedback feedback
           JOIN projects project ON project.id = feedback.project_id
           WHERE feedback.id = ? AND feedback.project_id = ?`
        )
        .get(req.params.feedbackId, req.params.id);
      if (!feedback) return fail(res, 404, '回响不存在');
      if (!feedback.author_id) return fail(res, 409, '已删除用户的回响不能标记');
      if (feedback.author_id === req.user.id) {
        return fail(res, 400, '不能给自己的回响标记有帮助');
      }
      const result = db.prepare(
        `INSERT OR IGNORE INTO project_feedback_supports
         (feedback_id, user_id, created_at)
         VALUES (?, ?, ?)`
      ).run(feedback.id, req.user.id, nowIso());
      const helpfulCount = Number(
        db.prepare(
          `SELECT COUNT(*) AS count
           FROM project_feedback_supports
           WHERE feedback_id = ?`
        ).get(feedback.id).count || 0
      );
      if (result.changes) {
        notifyUser(
          feedback.author_id,
          req.user.id,
          `${req.user.username} 认为你为《${feedback.project_name}》留下的回响很有帮助：${compactTextPreview(feedback.content, 100)}`,
          {
            kind: 'feedback',
            title: '你的回响帮助了其他创作者',
            projectId: feedback.project_id,
            action: 'project',
            targetId: feedback.id,
          }
        );
      }
      return res.json({ ok: true, isHelpful: true, helpfulCount });
    }
  );

  app.delete(
    '/wf/api/projects/:id/feedback/:feedbackId/helpful',
    requireAuth,
    (req, res) => {
      const feedback = db
        .prepare(
          `SELECT id FROM project_feedback
           WHERE id = ? AND project_id = ?`
        )
        .get(req.params.feedbackId, req.params.id);
      if (!feedback) return fail(res, 404, '回响不存在');
      db.prepare(
        `DELETE FROM project_feedback_supports
         WHERE feedback_id = ? AND user_id = ?`
      ).run(feedback.id, req.user.id);
      const helpfulCount = Number(
        db.prepare(
          `SELECT COUNT(*) AS count
           FROM project_feedback_supports
           WHERE feedback_id = ?`
        ).get(feedback.id).count || 0
      );
      return res.json({ ok: true, isHelpful: false, helpfulCount });
    }
  );

  app.get('/wf/api/keeper', requireAuth, (req, res) => {
    res.json(buildKeeperSnapshot(req.user.id));
  });

  app.post('/wf/api/keeper/categories', requireAuth, (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) return fail(res, 400, '分类名称不能为空');
    if (checkMaxLength(res, name, MAX_KEEPER_CATEGORY_NAME_LENGTH, '分类名称')) return;
    const count = db
      .prepare('SELECT COUNT(*) AS total FROM keeper_categories WHERE owner_id = ?')
      .get(req.user.id).total;
    if (Number(count) >= MAX_KEEPER_CATEGORIES) {
      return fail(res, 409, `最多保存 ${MAX_KEEPER_CATEGORIES} 个分类`);
    }
    const duplicate = db
      .prepare('SELECT id FROM keeper_categories WHERE owner_id = ? AND name = ?')
      .get(req.user.id, name);
    if (duplicate) return fail(res, 409, '已经有同名分类');
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      'INSERT INTO keeper_categories (id, owner_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, req.user.id, name, t, t);
    res.json({ ok: true, id, ...buildKeeperSnapshot(req.user.id) });
  });

  app.post('/wf/api/keeper/categories/:id', requireAuth, (req, res) => {
    const category = getOwnedKeeperCategory(req.params.id, req.user.id);
    if (!category) return fail(res, 404, '分类不存在');
    const name = String(req.body?.name || '').trim();
    if (!name) return fail(res, 400, '分类名称不能为空');
    if (checkMaxLength(res, name, MAX_KEEPER_CATEGORY_NAME_LENGTH, '分类名称')) return;
    const duplicate = db
      .prepare('SELECT id FROM keeper_categories WHERE owner_id = ? AND name = ? AND id <> ?')
      .get(req.user.id, name, category.id);
    if (duplicate) return fail(res, 409, '已经有同名分类');
    db.prepare(
      'UPDATE keeper_categories SET name = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
    ).run(name, nowIso(), category.id, req.user.id);
    res.json({ ok: true, ...buildKeeperSnapshot(req.user.id) });
  });

  app.post('/wf/api/keeper/items', requireAuth, (req, res) => {
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();
    const location = normalizeKeeperLocation(req.body?.location);
    const storedAt = req.body?.storedAt
      ? normalizeKeeperDateTime(req.body.storedAt)
      : nowIso();
    const categoryResult = validateKeeperCategoryId(req.body?.categoryId, req.user.id);
    if (!name) return fail(res, 400, '物品名称不能为空');
    if (checkMaxLength(res, name, MAX_KEEPER_ITEM_NAME_LENGTH, '物品名称')) return;
    if (checkMaxLength(res, description, MAX_KEEPER_DESCRIPTION_LENGTH, '物品描述')) return;
    if (!storedAt) return fail(res, 400, '存入时间格式无效');
    if (categoryResult.error) return fail(res, 400, categoryResult.error);
    const count = db
      .prepare('SELECT COUNT(*) AS total FROM keeper_items WHERE owner_id = ?')
      .get(req.user.id).total;
    if (Number(count) >= MAX_KEEPER_ITEMS) {
      return fail(res, 409, `最多保存 ${MAX_KEEPER_ITEMS} 件物品`);
    }
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO keeper_items
       (id, owner_id, category_id, name, description, stored_at, location,
        optimized_at, optimized_reason, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '', ?, ?)`
    ).run(id, req.user.id, categoryResult.id, name, description, storedAt, location, t, t);
    res.json({ ok: true, id, ...buildKeeperSnapshot(req.user.id) });
  });

  app.post('/wf/api/keeper/items/:id', requireAuth, (req, res) => {
    const item = getOwnedKeeperItem(req.params.id, req.user.id);
    if (!item) return fail(res, 404, '物品不存在');
    const name = req.body?.name === undefined ? item.name : String(req.body.name || '').trim();
    const description = req.body?.description === undefined
      ? item.description
      : String(req.body.description || '').trim();
    const location = req.body?.location === undefined
      ? normalizeKeeperLocation(item.location)
      : normalizeKeeperLocation(req.body.location);
    const storedAt = req.body?.storedAt === undefined
      ? item.stored_at
      : normalizeKeeperDateTime(req.body.storedAt);
    const categoryResult = req.body?.categoryId === undefined
      ? { id: item.category_id || null }
      : validateKeeperCategoryId(req.body.categoryId, req.user.id);
    if (!name) return fail(res, 400, '物品名称不能为空');
    if (checkMaxLength(res, name, MAX_KEEPER_ITEM_NAME_LENGTH, '物品名称')) return;
    if (checkMaxLength(res, description, MAX_KEEPER_DESCRIPTION_LENGTH, '物品描述')) return;
    if (!storedAt) return fail(res, 400, '存入时间格式无效');
    if (categoryResult.error) return fail(res, 400, categoryResult.error);
    db.prepare(
      `UPDATE keeper_items
       SET category_id = ?, name = ?, description = ?, stored_at = ?, location = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(
      categoryResult.id,
      name,
      description,
      storedAt,
      location,
      nowIso(),
      item.id,
      req.user.id
    );
    res.json({ ok: true, ...buildKeeperSnapshot(req.user.id) });
  });

  app.post('/wf/api/keeper/items/:id/optimize', requireAuth, (req, res) => {
    const item = getOwnedKeeperItem(req.params.id, req.user.id);
    if (!item) return fail(res, 404, '物品不存在');
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return fail(res, 400, '请填写优化原因');
    if (checkMaxLength(res, reason, MAX_KEEPER_REASON_LENGTH, '优化原因')) return;
    if (!item.optimized_at) {
      const t = nowIso();
      db.prepare(
        `UPDATE keeper_items
         SET optimized_at = ?, optimized_reason = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`
      ).run(t, reason, t, item.id, req.user.id);
    }
    res.json({ ok: true, ...buildKeeperSnapshot(req.user.id) });
  });

  app.post('/wf/api/keeper/items/:id/restore', requireAuth, (req, res) => {
    const item = getOwnedKeeperItem(req.params.id, req.user.id);
    if (!item) return fail(res, 404, '物品不存在');
    db.prepare(
      `UPDATE keeper_items
       SET optimized_at = NULL, optimized_reason = '', updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(nowIso(), item.id, req.user.id);
    res.json({ ok: true, ...buildKeeperSnapshot(req.user.id) });
  });

  app.post('/wf/api/keeper/items/:id/transfer', requireAuth, (req, res) => {
    const item = getOwnedKeeperItem(req.params.id, req.user.id);
    if (!item) return fail(res, 404, '物品不存在');
    if (item.optimized_at) return fail(res, 409, '历史物品需要先恢复才能移动');
    const location = req.body?.location
      ? normalizeKeeperLocation(req.body.location)
      : (normalizeKeeperLocation(item.location) === 'home' ? 'items' : 'home');
    db.prepare(
      'UPDATE keeper_items SET location = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
    ).run(location, nowIso(), item.id, req.user.id);
    res.json({ ok: true, ...buildKeeperSnapshot(req.user.id) });
  });

  app.delete('/wf/api/keeper/items/:id', requireAuth, (req, res) => {
    const item = getOwnedKeeperItem(req.params.id, req.user.id);
    if (!item) return fail(res, 404, '物品不存在');
    db.prepare('DELETE FROM keeper_items WHERE id = ? AND owner_id = ?').run(item.id, req.user.id);
    res.json({ ok: true, ...buildKeeperSnapshot(req.user.id) });
  });

  app.get('/wf/api/keeper/export', requireAuth, (req, res) => {
    const snapshot = buildKeeperSnapshot(req.user.id);
    const payload = {
      format: 'wf-minimal-keeper',
      version: 1,
      exportedAt: nowIso(),
      categories: snapshot.categories.map((category) => ({
        id: category.id,
        name: category.name,
        createdAt: category.createdAt,
      })),
      items: snapshot.items.map((item) => ({
        id: item.id,
        categoryId: item.categoryId || null,
        name: item.name,
        description: item.description,
        storedAt: item.storedAt,
        location: item.location,
        optimizedAt: item.optimizedAt || null,
        optimizedReason: item.optimizedReason,
        createdAt: item.createdAt,
      })),
    };
    res.setHeader('Content-Disposition', `attachment; filename="minimal-keeper-${beijingDateKey()}.json"`);
    res.json(payload);
  });

  app.post('/wf/api/keeper/import', requireAuth, (req, res) => {
    const payload = req.body?.data || req.body;
    const rawCategories = Array.isArray(payload?.categories) ? payload.categories : null;
    const rawItems = Array.isArray(payload?.items) ? payload.items : null;
    if (!rawCategories || !rawItems) return fail(res, 400, '备份文件格式无效');
    if (rawCategories.length > MAX_KEEPER_CATEGORIES) {
      return fail(res, 400, `备份中的分类不能超过 ${MAX_KEEPER_CATEGORIES} 个`);
    }
    if (rawItems.length > MAX_KEEPER_ITEMS) {
      return fail(res, 400, `备份中的物品不能超过 ${MAX_KEEPER_ITEMS} 件`);
    }
    const imageKeys = new Set(['photo', 'photoPath', 'photoData', 'image', 'imageData', 'imageUrl']);
    if (rawItems.some((item) =>
      item && typeof item === 'object' && Object.keys(item).some((key) => imageKeys.has(key))
    )) {
      return fail(res, 400, '无图片版不能导入图片数据');
    }

    const categoryIdMap = new Map();
    const categories = [];
    for (let index = 0; index < rawCategories.length; index += 1) {
      const source = rawCategories[index] || {};
      const name = String(source.name || '').trim();
      if (!name) return fail(res, 400, `第 ${index + 1} 个分类缺少名称`);
      if (name.length > MAX_KEEPER_CATEGORY_NAME_LENGTH) {
        return fail(res, 400, `分类名称不能超过 ${MAX_KEEPER_CATEGORY_NAME_LENGTH} 个字符`);
      }
      const oldId = String(source.id || `category-${index}`);
      const id = uuidv4();
      categoryIdMap.set(oldId, id);
      categories.push({
        id,
        name,
        createdAt: normalizeKeeperDateTime(source.createdAt) || nowIso(),
      });
    }

    const items = [];
    for (let index = 0; index < rawItems.length; index += 1) {
      const source = rawItems[index] || {};
      const name = String(source.name || '').trim();
      const description = String(source.description || '').trim();
      const optimizedReason = String(source.optimizedReason || '').trim();
      const storedAt = normalizeKeeperDateTime(source.storedAt) || '';
      const optimizedAt = source.optimizedAt ? normalizeKeeperDateTime(source.optimizedAt) : '';
      const createdAt = normalizeKeeperDateTime(source.createdAt) || nowIso();
      if (!name) return fail(res, 400, `第 ${index + 1} 件物品缺少名称`);
      if (name.length > MAX_KEEPER_ITEM_NAME_LENGTH) {
        return fail(res, 400, `物品名称不能超过 ${MAX_KEEPER_ITEM_NAME_LENGTH} 个字符`);
      }
      if (description.length > MAX_KEEPER_DESCRIPTION_LENGTH) {
        return fail(res, 400, `物品描述不能超过 ${MAX_KEEPER_DESCRIPTION_LENGTH} 个字符`);
      }
      if (optimizedReason.length > MAX_KEEPER_REASON_LENGTH) {
        return fail(res, 400, `优化原因不能超过 ${MAX_KEEPER_REASON_LENGTH} 个字符`);
      }
      if (!storedAt) return fail(res, 400, `第 ${index + 1} 件物品的存入时间无效`);
      if (source.optimizedAt && !optimizedAt) {
        return fail(res, 400, `第 ${index + 1} 件物品的优化时间无效`);
      }
      const oldCategoryId = source.categoryId === null || source.categoryId === undefined
        ? ''
        : String(source.categoryId);
      items.push({
        id: uuidv4(),
        categoryId: categoryIdMap.get(oldCategoryId) || null,
        name,
        description,
        storedAt,
        location: normalizeKeeperLocation(source.location),
        optimizedAt: optimizedAt || null,
        optimizedReason: optimizedAt ? optimizedReason : '',
        createdAt,
      });
    }

    const importTx = db.transaction(() => {
      db.prepare('DELETE FROM keeper_items WHERE owner_id = ?').run(req.user.id);
      db.prepare('DELETE FROM keeper_categories WHERE owner_id = ?').run(req.user.id);
      const categoryInsert = db.prepare(
        'INSERT INTO keeper_categories (id, owner_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      );
      for (const category of categories) {
        categoryInsert.run(category.id, req.user.id, category.name, category.createdAt, nowIso());
      }
      const itemInsert = db.prepare(
        `INSERT INTO keeper_items
         (id, owner_id, category_id, name, description, stored_at, location,
          optimized_at, optimized_reason, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of items) {
        itemInsert.run(
          item.id,
          req.user.id,
          item.categoryId,
          item.name,
          item.description,
          item.storedAt,
          item.location,
          item.optimizedAt,
          item.optimizedReason,
          item.createdAt,
          nowIso()
        );
      }
    });
    importTx();
    res.json({ ok: true, ...buildKeeperSnapshot(req.user.id) });
  });

  app.post('/wf/api/projects', requireAuth, async (req, res) => {
    let name = String(req.body?.name || '').trim();
    const openingMode = String(req.body?.openingMode || '').trim();
    let openingText = String(req.body?.openingText || '').trim();
    const aiRequirement = String(req.body?.aiRequirement || '').trim();

    if (!['ai', 'manual'].includes(openingMode)) return fail(res, 400, 'openingMode 必须是 ai 或 manual');

    let firstParagraph = openingText;
    if (openingMode === 'ai') {
      if (aiRequirement) {
        if (checkMaxLength(res, aiRequirement, MAX_AI_REQUIREMENT_LENGTH, '创作要求')) return;
        const draft = await provider.generateProjectDraft(aiRequirement);
        name = String(name || draft.title || '').trim();
        firstParagraph = String(openingText || draft.opening || '').trim();
      } else {
        if (!name) return fail(res, 400, '请填写项目名或 AI 创作要求');
        firstParagraph = await provider.generateOpening(name);
      }
    }
    if (!name) return fail(res, 400, '项目名不能为空');
    if (checkMaxLength(res, name, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (!String(firstParagraph || '').trim()) return fail(res, 400, '开头内容不能为空');
    if (checkMaxLength(res, firstParagraph, MAX_CONTINUATION_LENGTH, '开头内容')) return;

    const projectId = uuidv4();
    const t = nowIso();

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO projects (id, name, status, creator_id, current_writer_id, lock_version, created_at, updated_at)
         VALUES (?, ?, 'in_progress', ?, NULL, 0, ?, ?)`
      ).run(projectId, name, req.user.id, t, t);

      db.prepare(
        'INSERT INTO continuations (id, project_id, author_id, content, seq, created_at) VALUES (?, ?, ?, ?, 1, ?)'
      ).run(uuidv4(), projectId, req.user.id, String(firstParagraph).trim(), t);
      deleteWritingDraft(req.user.id, 'opening');
    });

    tx();
    res.json({ ok: true, projectId, opening: String(firstParagraph).trim() });
  });

  app.post('/wf/api/ai/opening', aiLimiter, requireAuth, async (req, res) => {
    const name = String(req.body?.name || '').trim() || '流浪小说';
    if (checkMaxLength(res, name, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    const opening = await provider.generateOpening(name);
    return res.json({ opening, provider: provider.name });
  });

  app.post('/wf/api/ai/project-draft', aiLimiter, requireAuth, async (req, res) => {
    const requirement = String(req.body?.requirement || '').trim();
    if (!requirement) return fail(res, 400, '请填写 AI 创作要求');
    if (checkMaxLength(res, requirement, MAX_AI_REQUIREMENT_LENGTH, '创作要求')) return;
    const draft = await provider.generateProjectDraft(requirement);
    if (checkMaxLength(res, draft.title, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (checkMaxLength(res, draft.opening, MAX_CONTINUATION_LENGTH, '开头内容')) return;
    return res.json({ title: draft.title, opening: draft.opening, provider: provider.name });
  });

  app.get('/wf/api/writing-drafts/opening', requireAuth, (req, res) => {
    return res.json({
      draft: mapWritingDraft(getWritingDraft(req.user.id, 'opening')),
    });
  });

  app.post('/wf/api/writing-drafts/opening', requireAuth, (req, res) => {
    const openingMode = String(req.body?.openingMode || 'manual').trim();
    const title = String(req.body?.title || '');
    const content = String(req.body?.content || '');
    const aiRequirement = String(req.body?.aiRequirement || '');
    if (!['manual', 'ai'].includes(openingMode)) {
      return fail(res, 400, 'openingMode 必须是 ai 或 manual');
    }
    if (checkMaxLength(res, title, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '开头内容')) return;
    if (checkMaxLength(res, aiRequirement, MAX_AI_REQUIREMENT_LENGTH, '创作要求')) return;
    if (!title && !content && !aiRequirement) {
      deleteWritingDraft(req.user.id, 'opening');
      return res.json({ ok: true, draft: null });
    }
    const draft = saveWritingDraft({
      ownerId: req.user.id,
      type: 'opening',
      openingMode,
      title,
      content,
      aiRequirement,
    });
    return res.json({ ok: true, draft: mapWritingDraft(draft) });
  });

  app.delete('/wf/api/writing-drafts/opening', requireAuth, (req, res) => {
    deleteWritingDraft(req.user.id, 'opening');
    return res.json({ ok: true });
  });

  app.get('/wf/api/worldbooks/projects', requireAuth, (req, res) => {
    const projects = db
      .prepare(
        `SELECT id, name, status, created_at, updated_at
         FROM projects
         WHERE creator_id = ?
         ORDER BY updated_at DESC`
      )
      .all(req.user.id)
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    res.json({ projects });
  });

  app.get('/wf/api/worldbooks', requireAuth, (req, res) => {
    const rows = db
      .prepare(
        `SELECT w.id, w.owner_id, w.title, w.genre, w.tone, w.premise, w.core_conflict, w.world_rules,
                w.linked_project_id, w.created_at, w.updated_at, p.name AS linked_project_name,
                (SELECT COUNT(*) FROM worldbook_entries e WHERE e.worldbook_id = w.id) AS entry_count,
                (SELECT COUNT(*) FROM worldbook_relations r WHERE r.worldbook_id = w.id) AS relation_count
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         WHERE w.owner_id = ?
         ORDER BY w.updated_at DESC`
      )
      .all(req.user.id);
    res.json({
      worldbooks: rows.map((row) => ({
        ...mapWorldbook(row),
        entryCount: Number(row.entry_count || 0),
        relationCount: Number(row.relation_count || 0),
      })),
    });
  });

  app.post('/wf/api/worldbooks', requireAuth, (req, res) => {
    const title = String(req.body?.title || '').trim();
    const genre = String(req.body?.genre || '').trim();
    const tone = String(req.body?.tone || '').trim();
    const premise = String(req.body?.premise || '').trim();
    const coreConflict = String(req.body?.coreConflict || '').trim();
    const worldRules = String(req.body?.worldRules || '').trim();
    const linkedProjectId = String(req.body?.linkedProjectId || '').trim();
    if (!title) return fail(res, 400, '世界书名称不能为空');
    if (checkMaxLength(res, title, MAX_WORLDBOOK_TITLE_LENGTH, '世界书名称')) return;
    if (checkMaxLength(res, genre, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '题材')) return;
    if (checkMaxLength(res, tone, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '气质')) return;
    if (checkMaxLength(res, premise, MAX_WORLDBOOK_TEXT_LENGTH, '世界前提')) return;
    if (checkMaxLength(res, coreConflict, MAX_WORLDBOOK_TEXT_LENGTH, '核心冲突')) return;
    if (checkMaxLength(res, worldRules, MAX_WORLDBOOK_TEXT_LENGTH, '世界规则')) return;
    if (linkedProjectId && !validateLinkedProject(linkedProjectId, req.user.id)) {
      return fail(res, 400, '只能关联自己创建的流浪小说');
    }

    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO worldbooks
       (id, owner_id, title, genre, tone, premise, core_conflict, world_rules, linked_project_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.user.id, title, genre, tone, premise, coreConflict, worldRules, linkedProjectId || null, t, t);
    res.json({ ok: true, id });
  });

  app.get('/wf/api/worldbooks/:id', requireAuth, (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    res.json({
      worldbook: mapWorldbook(worldbook),
      entries: getWorldbookEntries(worldbook.id),
      relations: getWorldbookRelations(worldbook.id),
    });
  });

  app.post('/wf/api/worldbooks/:id', requireAuth, (req, res) => {
    const current = getOwnedWorldbook(req.params.id, req.user.id);
    if (!current) return fail(res, 404, '世界书不存在');
    const title = req.body?.title === undefined ? current.title : String(req.body.title || '').trim();
    const genre = req.body?.genre === undefined ? current.genre : String(req.body.genre || '').trim();
    const tone = req.body?.tone === undefined ? current.tone : String(req.body.tone || '').trim();
    const premise = req.body?.premise === undefined ? current.premise : String(req.body.premise || '').trim();
    const coreConflict = req.body?.coreConflict === undefined ? current.core_conflict : String(req.body.coreConflict || '').trim();
    const worldRules = req.body?.worldRules === undefined ? current.world_rules : String(req.body.worldRules || '').trim();
    const linkedProjectId = req.body?.linkedProjectId === undefined
      ? String(current.linked_project_id || '')
      : String(req.body.linkedProjectId || '').trim();
    if (!title) return fail(res, 400, '世界书名称不能为空');
    if (checkMaxLength(res, title, MAX_WORLDBOOK_TITLE_LENGTH, '世界书名称')) return;
    if (checkMaxLength(res, genre, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '题材')) return;
    if (checkMaxLength(res, tone, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '气质')) return;
    if (checkMaxLength(res, premise, MAX_WORLDBOOK_TEXT_LENGTH, '世界前提')) return;
    if (checkMaxLength(res, coreConflict, MAX_WORLDBOOK_TEXT_LENGTH, '核心冲突')) return;
    if (checkMaxLength(res, worldRules, MAX_WORLDBOOK_TEXT_LENGTH, '世界规则')) return;
    if (linkedProjectId && !validateLinkedProject(linkedProjectId, req.user.id)) {
      return fail(res, 400, '只能关联自己创建的流浪小说');
    }

    db.prepare(
      `UPDATE worldbooks
       SET title = ?, genre = ?, tone = ?, premise = ?, core_conflict = ?, world_rules = ?,
           linked_project_id = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(
      title,
      genre,
      tone,
      premise,
      coreConflict,
      worldRules,
      linkedProjectId || null,
      nowIso(),
      current.id,
      req.user.id
    );
    res.json({ ok: true });
  });

  app.delete('/wf/api/worldbooks/:id', requireAuth, (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    db.prepare('DELETE FROM worldbooks WHERE id = ? AND owner_id = ?').run(worldbook.id, req.user.id);
    res.json({ ok: true });
  });

  app.post('/wf/api/worldbooks/:id/entries', requireAuth, (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const count = db.prepare('SELECT COUNT(*) AS c FROM worldbook_entries WHERE worldbook_id = ?').get(worldbook.id).c;
    if (count >= 300) return fail(res, 409, '单本世界书最多保存 300 条设定');
    const category = String(req.body?.category || '').trim();
    const title = String(req.body?.title || '').trim();
    const content = String(req.body?.content || '').trim();
    const keywords = parseKeywords(req.body?.keywords);
    if (!WORLD_ENTRY_CATEGORIES.has(category)) return fail(res, 400, '设定分类无效');
    if (!title) return fail(res, 400, '设定标题不能为空');
    if (checkMaxLength(res, title, MAX_WORLD_ENTRY_TITLE_LENGTH, '设定标题')) return;
    if (checkMaxLength(res, content, MAX_WORLD_ENTRY_CONTENT_LENGTH, '设定内容')) return;

    const nextOrder = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM worldbook_entries WHERE worldbook_id = ? AND category = ?')
      .get(worldbook.id, category).n;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO worldbook_entries
       (id, worldbook_id, category, title, content, keywords, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, worldbook.id, category, title, content, JSON.stringify(keywords), nextOrder, t, t);
    touchWorldbook(worldbook.id);
    res.json({ ok: true, id });
  });

  app.post('/wf/api/worldbooks/:id/entries/:entryId', requireAuth, (req, res) => {
    const entry = getOwnedWorldEntry(req.params.entryId, req.params.id, req.user.id);
    if (!entry) return fail(res, 404, '设定条目不存在');
    const category = req.body?.category === undefined ? entry.category : String(req.body.category || '').trim();
    const title = req.body?.title === undefined ? entry.title : String(req.body.title || '').trim();
    const content = req.body?.content === undefined ? entry.content : String(req.body.content || '').trim();
    const keywords = req.body?.keywords === undefined ? parseKeywords(entry.keywords) : parseKeywords(req.body.keywords);
    const sortOrder = req.body?.sortOrder === undefined
      ? Number(entry.sort_order || 0)
      : Math.max(-10000, Math.min(10000, Number.parseInt(req.body.sortOrder, 10) || 0));
    if (!WORLD_ENTRY_CATEGORIES.has(category)) return fail(res, 400, '设定分类无效');
    if (!title) return fail(res, 400, '设定标题不能为空');
    if (checkMaxLength(res, title, MAX_WORLD_ENTRY_TITLE_LENGTH, '设定标题')) return;
    if (checkMaxLength(res, content, MAX_WORLD_ENTRY_CONTENT_LENGTH, '设定内容')) return;

    db.prepare(
      `UPDATE worldbook_entries
       SET category = ?, title = ?, content = ?, keywords = ?, sort_order = ?, updated_at = ?
       WHERE id = ? AND worldbook_id = ?`
    ).run(category, title, content, JSON.stringify(keywords), sortOrder, nowIso(), entry.id, req.params.id);
    touchWorldbook(req.params.id);
    res.json({ ok: true });
  });

  app.delete('/wf/api/worldbooks/:id/entries/:entryId', requireAuth, (req, res) => {
    const entry = getOwnedWorldEntry(req.params.entryId, req.params.id, req.user.id);
    if (!entry) return fail(res, 404, '设定条目不存在');
    db.prepare('DELETE FROM worldbook_entries WHERE id = ? AND worldbook_id = ?').run(entry.id, req.params.id);
    touchWorldbook(req.params.id);
    res.json({ ok: true });
  });

  app.post('/wf/api/worldbooks/:id/relations', requireAuth, (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const count = db.prepare('SELECT COUNT(*) AS c FROM worldbook_relations WHERE worldbook_id = ?').get(worldbook.id).c;
    if (count >= 600) return fail(res, 409, '单本世界书最多保存 600 条关系');
    const sourceEntryId = String(req.body?.sourceEntryId || '').trim();
    const targetEntryId = String(req.body?.targetEntryId || '').trim();
    const label = String(req.body?.label || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!sourceEntryId || !targetEntryId || sourceEntryId === targetEntryId) {
      return fail(res, 400, '请选择两个不同的设定条目');
    }
    if (!getOwnedWorldEntry(sourceEntryId, worldbook.id, req.user.id) ||
        !getOwnedWorldEntry(targetEntryId, worldbook.id, req.user.id)) {
      return fail(res, 400, '关系条目不属于当前世界书');
    }
    if (!label) return fail(res, 400, '关系名称不能为空');
    if (checkMaxLength(res, label, MAX_WORLD_RELATION_LABEL_LENGTH, '关系名称')) return;
    if (checkMaxLength(res, description, MAX_WORLD_RELATION_DESCRIPTION_LENGTH, '关系说明')) return;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO worldbook_relations
       (id, worldbook_id, source_entry_id, target_entry_id, label, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, worldbook.id, sourceEntryId, targetEntryId, label, description, t, t);
    touchWorldbook(worldbook.id);
    res.json({ ok: true, id });
  });

  app.post('/wf/api/worldbooks/:id/relations/:relationId', requireAuth, (req, res) => {
    const relation = getOwnedWorldRelation(req.params.relationId, req.params.id, req.user.id);
    if (!relation) return fail(res, 404, '关系不存在');
    const sourceEntryId = req.body?.sourceEntryId === undefined
      ? relation.source_entry_id
      : String(req.body.sourceEntryId || '').trim();
    const targetEntryId = req.body?.targetEntryId === undefined
      ? relation.target_entry_id
      : String(req.body.targetEntryId || '').trim();
    const label = req.body?.label === undefined ? relation.label : String(req.body.label || '').trim();
    const description = req.body?.description === undefined
      ? relation.description
      : String(req.body.description || '').trim();
    if (!sourceEntryId || !targetEntryId || sourceEntryId === targetEntryId) {
      return fail(res, 400, '请选择两个不同的设定条目');
    }
    if (!getOwnedWorldEntry(sourceEntryId, req.params.id, req.user.id) ||
        !getOwnedWorldEntry(targetEntryId, req.params.id, req.user.id)) {
      return fail(res, 400, '关系条目不属于当前世界书');
    }
    if (!label) return fail(res, 400, '关系名称不能为空');
    if (checkMaxLength(res, label, MAX_WORLD_RELATION_LABEL_LENGTH, '关系名称')) return;
    if (checkMaxLength(res, description, MAX_WORLD_RELATION_DESCRIPTION_LENGTH, '关系说明')) return;
    db.prepare(
      `UPDATE worldbook_relations
       SET source_entry_id = ?, target_entry_id = ?, label = ?, description = ?, updated_at = ?
       WHERE id = ? AND worldbook_id = ?`
    ).run(sourceEntryId, targetEntryId, label, description, nowIso(), relation.id, req.params.id);
    touchWorldbook(req.params.id);
    res.json({ ok: true });
  });

  app.delete('/wf/api/worldbooks/:id/relations/:relationId', requireAuth, (req, res) => {
    const relation = getOwnedWorldRelation(req.params.relationId, req.params.id, req.user.id);
    if (!relation) return fail(res, 404, '关系不存在');
    db.prepare('DELETE FROM worldbook_relations WHERE id = ? AND worldbook_id = ?').run(relation.id, req.params.id);
    touchWorldbook(req.params.id);
    res.json({ ok: true });
  });

  app.post('/wf/api/worldbooks/:id/ai-assist', aiLimiter, requireAuth, async (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const mode = req.body?.mode === 'review' ? 'review' : 'entry';
    const category = WORLD_ENTRY_CATEGORIES.has(req.body?.category) ? req.body.category : 'character';
    const requirement = String(req.body?.requirement || '').trim();
    if (mode === 'entry' && !requirement) return fail(res, 400, '请填写希望补充的设定');
    if (checkMaxLength(res, requirement, MAX_AI_REQUIREMENT_LENGTH, 'AI 要求')) return;
    if (typeof provider.assistWorldbook !== 'function') return fail(res, 503, '当前 AI 服务不支持世界书辅助');
    const entries = getWorldbookEntries(worldbook.id);
    const relations = getWorldbookRelations(worldbook.id);
    const result = await provider.assistWorldbook({
      mode,
      category,
      requirement,
      context: buildWorldbookAIContext(worldbook, entries, relations),
    });
    if (result?.mode === 'review') {
      return res.json({ mode: 'review', review: String(result.review || '').slice(0, 4000), provider: provider.name });
    }
    const entry = result?.entry || {};
    return res.json({
      mode: 'entry',
      entry: {
        category: WORLD_ENTRY_CATEGORIES.has(entry.category) ? entry.category : category,
        title: String(entry.title || '').slice(0, MAX_WORLD_ENTRY_TITLE_LENGTH),
        content: String(entry.content || '').slice(0, MAX_WORLD_ENTRY_CONTENT_LENGTH),
        keywords: parseKeywords(entry.keywords),
      },
      provider: provider.name,
    });
  });

  app.get('/wf/api/worldbooks/:id/export', requireAuth, (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const entries = getWorldbookEntries(worldbook.id);
    const relations = getWorldbookRelations(worldbook.id);
    const relationsBySource = new Map();
    for (const relation of relations) {
      if (!relationsBySource.has(relation.sourceEntryId)) relationsBySource.set(relation.sourceEntryId, []);
      relationsBySource.get(relation.sourceEntryId).push(relation);
    }

    const exportEntries = {};
    const overview = [
      `世界书：${worldbook.title}`,
      worldbook.genre ? `题材：${worldbook.genre}` : '',
      worldbook.tone ? `气质：${worldbook.tone}` : '',
      worldbook.premise ? `世界前提：${worldbook.premise}` : '',
      worldbook.core_conflict ? `核心冲突：${worldbook.core_conflict}` : '',
      worldbook.world_rules ? `世界规则：${worldbook.world_rules}` : '',
      worldbook.linked_project_name ? `关联小说：${worldbook.linked_project_name}` : '',
    ].filter(Boolean).join('\n');
    exportEntries[0] = buildSillyTavernEntry(0, {
      keys: [],
      comment: `${worldbook.title} · 世界总览`,
      content: overview,
      constant: true,
    });

    entries.forEach((entry, index) => {
      const relationLines = (relationsBySource.get(entry.id) || []).map((relation) =>
        `${entry.title}与${relation.targetTitle}的关系：${relation.label}${relation.description ? `，${relation.description}` : ''}`
      );
      const content = [
        `${WORLD_CATEGORY_LABELS[entry.category] || '设定'}：${entry.title}`,
        entry.content,
        ...relationLines,
      ].filter(Boolean).join('\n');
      const uid = index + 1;
      exportEntries[uid] = buildSillyTavernEntry(uid, {
        keys: entry.keywords.length ? entry.keywords : [entry.title],
        comment: `${WORLD_CATEGORY_LABELS[entry.category] || '设定'} · ${entry.title}`,
        content,
        constant: entry.category === 'rule',
      });
    });

    const payload = {
      name: worldbook.title,
      entries: exportEntries,
      extensions: {
        wanderingFiction: {
          worldbookId: worldbook.id,
          exportedAt: nowIso(),
          linkedProjectId: worldbook.linked_project_id || null,
        },
      },
    };
    const filename = encodeURIComponent(`${worldbook.title}-世界书.json`);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
    res.send(JSON.stringify(payload, null, 2));
  });

  app.get('/wf/api/paca/archive', requireAuth, (req, res) => {
    const month = String(req.query?.month || '').trim();
    if (!isValidMonthKey(month)) return fail(res, 400, '月份格式应为 YYYY-MM');
    const days = db
      .prepare(
        `SELECT *
         FROM paca_days
         WHERE owner_id = ? AND plan_date LIKE ?
         ORDER BY plan_date DESC`
      )
      .all(req.user.id, `${month}-%`)
      .map((day) => {
        const payload = buildPacaDayPayload(day, day.plan_date);
        return {
          id: day.id,
          date: day.plan_date,
          totals: payload.totals,
          readiness: payload.readiness,
          reportGeneratedAt: payload.reportGeneratedAt,
        };
      });
    res.json({ month, days });
  });

  app.get('/wf/api/paca/days/:date', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const day = getOwnedPacaDay(date, req.user.id);
    res.json({ day: buildPacaDayPayload(day, date) });
  });

  app.post('/wf/api/paca/days/:date/tasks', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const plannedScore = parseInteger(req.body?.plannedScore);
    if (!title) return fail(res, 400, '任务名称不能为空');
    if (checkMaxLength(res, title, MAX_PACA_TASK_TITLE_LENGTH, '任务名称')) return;
    if (checkMaxLength(res, description, MAX_PACA_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
    if (plannedScore === null || plannedScore < 1 || plannedScore > 100) {
      return fail(res, 400, '任务分值应为 1 到 100 的整数');
    }

    const day = ensurePacaDay(date, req.user.id);
    const tasks = getPacaTasks(day.id);
    if (tasks.length >= MAX_PACA_TASKS_PER_DAY) {
      return fail(res, 409, `每天最多保存 ${MAX_PACA_TASKS_PER_DAY} 个任务`);
    }
    const total = tasks.reduce((sum, task) => sum + task.plannedScore, 0);
    if (total + plannedScore > 100) return fail(res, 409, '一天的计划总分不能超过 100 分');
    const nextOrder = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM paca_tasks WHERE day_id = ?')
      .get(day.id).n;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO paca_tasks
       (id, day_id, title, description, planned_score, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, day.id, title, description, plannedScore, nextOrder, t, t);
    invalidatePacaReport(day.id);
    res.json({ ok: true, id, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const title = req.body?.title === undefined ? task.title : String(req.body.title || '').trim();
    const description = req.body?.description === undefined
      ? task.description
      : String(req.body.description || '').trim();
    const plannedScore = req.body?.plannedScore === undefined
      ? Number(task.planned_score)
      : parseInteger(req.body.plannedScore);
    const sortOrder = req.body?.sortOrder === undefined
      ? Number(task.sort_order || 0)
      : parseInteger(req.body.sortOrder);
    if (!title) return fail(res, 400, '任务名称不能为空');
    if (checkMaxLength(res, title, MAX_PACA_TASK_TITLE_LENGTH, '任务名称')) return;
    if (checkMaxLength(res, description, MAX_PACA_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
    if (plannedScore === null || plannedScore < 1 || plannedScore > 100) {
      return fail(res, 400, '任务分值应为 1 到 100 的整数');
    }
    if (sortOrder === null || sortOrder < -10000 || sortOrder > 10000) {
      return fail(res, 400, '任务排序无效');
    }
    if (task.actual_score !== null && Number(task.actual_score) > plannedScore) {
      return fail(res, 409, '新计划分值不能低于任务当前得分');
    }
    const otherTotal = db
      .prepare('SELECT COALESCE(SUM(planned_score), 0) AS total FROM paca_tasks WHERE day_id = ? AND id <> ?')
      .get(task.day_id, task.id).total;
    if (Number(otherTotal) + plannedScore > 100) return fail(res, 409, '一天的计划总分不能超过 100 分');
    db.prepare(
      `UPDATE paca_tasks
       SET title = ?, description = ?, planned_score = ?, sort_order = ?, updated_at = ?
       WHERE id = ? AND day_id = ?`
    ).run(title, description, plannedScore, sortOrder, nowIso(), task.id, task.day_id);
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.delete('/wf/api/paca/days/:date/tasks/:taskId', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const active = db
      .prepare('SELECT id FROM paca_action_sessions WHERE task_id = ? AND ended_at IS NULL')
      .get(task.id);
    if (active) return fail(res, 409, '请先结束该任务的计时');
    db.prepare('DELETE FROM paca_tasks WHERE id = ? AND day_id = ?').run(task.id, task.day_id);
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId/score', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date > beijingDateKey()) return fail(res, 409, '未来日期只能进行计划和奖励设置');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const active = db
      .prepare('SELECT id FROM paca_action_sessions WHERE task_id = ? AND ended_at IS NULL')
      .get(task.id);
    if (active) return fail(res, 409, '请先结束该任务的计时再评分');
    const reset = req.body?.actualScore === null || req.body?.actualScore === '';
    const actualScore = reset ? null : parseInteger(req.body?.actualScore);
    if (!reset && (actualScore === null || actualScore < 0 || actualScore > Number(task.planned_score))) {
      return fail(res, 400, `任务得分应为 0 到 ${task.planned_score} 的整数`);
    }
    db.prepare(
      `UPDATE paca_tasks
       SET actual_score = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND day_id = ?`
    ).run(actualScore, reset ? null : nowIso(), nowIso(), task.id, task.day_id);
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId/check', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date > beijingDateKey()) return fail(res, 409, '未来日期不能填写完成复盘');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const evaluation = String(req.body?.evaluation || '').trim();
    const reflection = String(req.body?.reflection || '').trim();
    const improvement = String(req.body?.improvement || '').trim();
    if (checkMaxLength(res, evaluation, MAX_PACA_CHECK_LENGTH, '完成评估')) return;
    if (checkMaxLength(res, reflection, MAX_PACA_CHECK_LENGTH, '问题反思')) return;
    if (checkMaxLength(res, improvement, MAX_PACA_CHECK_LENGTH, '改进计划')) return;
    db.prepare(
      `UPDATE paca_tasks
       SET evaluation = ?, reflection = ?, improvement = ?, updated_at = ?
       WHERE id = ? AND day_id = ?`
    ).run(evaluation, reflection, improvement, nowIso(), task.id, task.day_id);
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId/timer/start', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date !== beijingDateKey()) return fail(res, 409, '只能为今天的任务开始计时');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const current = getUserActivePacaTimer(req.user.id);
    if (current?.task_id === task.id) {
      return res.json({ ok: true, alreadyActive: true, sessionId: current.id });
    }
    if (current) {
      return fail(res, 409, `“${current.task_title}”正在计时，请先在 ${current.plan_date} 的档案中结束`);
    }
    const sessionId = uuidv4();
    const startedAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO paca_action_sessions
       (id, task_id, started_at, ended_at, duration_seconds, created_at)
       VALUES (?, ?, ?, NULL, 0, ?)`
    ).run(sessionId, task.id, startedAt, nowIso());
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, sessionId, startedAt });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId/timer/stop', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const session = db
      .prepare('SELECT id, started_at FROM paca_action_sessions WHERE task_id = ? AND ended_at IS NULL')
      .get(task.id);
    if (!session) return fail(res, 409, '该任务当前没有进行中的计时');
    const endedAt = new Date().toISOString();
    const durationSeconds = Math.max(0, Math.floor((Date.parse(endedAt) - Date.parse(session.started_at)) / 1000));
    db.prepare(
      `UPDATE paca_action_sessions
       SET ended_at = ?, duration_seconds = ?
       WHERE id = ? AND ended_at IS NULL`
    ).run(endedAt, durationSeconds, session.id);
    invalidatePacaReport(task.day_id);
    res.json({
      ok: true,
      durationSeconds,
      day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date),
    });
  });

  app.post('/wf/api/paca/days/:date/awards', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const day = ensurePacaDay(date, req.user.id);
    const reward60 = String(req.body?.reward60 ?? day.reward_60 ?? '').trim();
    const reward80 = String(req.body?.reward80 ?? day.reward_80 ?? '').trim();
    const reward100 = String(req.body?.reward100 ?? day.reward_100 ?? '').trim();
    if (checkMaxLength(res, reward60, MAX_PACA_REWARD_LENGTH, '60 分奖励')) return;
    if (checkMaxLength(res, reward80, MAX_PACA_REWARD_LENGTH, '80 分奖励')) return;
    if (checkMaxLength(res, reward100, MAX_PACA_REWARD_LENGTH, '100 分奖励')) return;
    db.prepare(
      `UPDATE paca_days
       SET reward_60 = ?, reward_80 = ?, reward_100 = ?,
           daily_report = NULL, report_generated_at = NULL, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(reward60, reward80, reward100, nowIso(), day.id, req.user.id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/awards/:threshold/claim', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    const threshold = parseInteger(req.params.threshold);
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date > beijingDateKey()) return fail(res, 409, '未来日期不能领取奖励');
    if (!PACA_REWARD_THRESHOLDS.includes(threshold)) return fail(res, 400, '奖励档位无效');
    const day = getOwnedPacaDay(date, req.user.id);
    if (!day) return fail(res, 404, '当天还没有 PACA 档案');
    const payload = buildPacaDayPayload(day, date);
    const award = payload.awards.find((item) => item.threshold === threshold);
    if (!award?.description) return fail(res, 409, '请先设置该档奖励');
    if (!award.unlocked) return fail(res, 409, `当日总分达到 ${threshold} 分后才能领取`);
    if (award.claimedAt) return res.json({ ok: true, alreadyClaimed: true, day: payload });
    const column = `claimed_${threshold}_at`;
    db.prepare(
      `UPDATE paca_days
       SET ${column} = ?, daily_report = NULL, report_generated_at = NULL, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(nowIso(), nowIso(), day.id, req.user.id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/report', aiLimiter, requireAuth, async (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date > beijingDateKey()) return fail(res, 409, '未来日期不能生成每日报告');
    const day = getOwnedPacaDay(date, req.user.id);
    if (!day) return fail(res, 404, '当天还没有 PACA 档案');
    const payload = buildPacaDayPayload(day, date);
    if (!payload.readiness.complete) {
      return fail(res, 409, '请先完成 Plan、Action、Check 和 Award 四个环节');
    }
    if (typeof provider.generatePacaReport !== 'function') {
      return fail(res, 503, '当前 AI 服务不支持 PACA 报告');
    }
    const report = String(await provider.generatePacaReport({
      date,
      plannedScore: payload.totals.plannedScore,
      actualScore: payload.totals.actualScore,
      context: buildPacaReportContext(payload),
    }) || '').trim().slice(0, MAX_PACA_REPORT_LENGTH);
    if (!report) return fail(res, 502, 'AI 未生成有效报告');
    const generatedAt = nowIso();
    db.prepare(
      `UPDATE paca_days
       SET daily_report = ?, report_generated_at = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(report, generatedAt, generatedAt, day.id, req.user.id);
    res.json({ ok: true, report, generatedAt, provider: provider.name });
  });

  function mapContinuationRow(line) {
    return {
      id: line.id,
      authorId: line.author_id,
      authorName: visibleName(line),
      content: line.content,
      handoff: mapContinuationHandoff(line),
      outlineNode: line.outline_node_id ? {
        id: line.outline_node_id,
        title: line.outline_node_title || '共同大纲节点',
        status: line.outline_node_status || '',
        statusLabel: PROJECT_OUTLINE_STATUS_LABELS[line.outline_node_status] || '',
      } : null,
      seq: line.seq,
      revisionCount: Number(line.revision_count || 0),
      revisedAt: line.revised_at || '',
      createdAt: line.created_at,
    };
  }

  function mapProjectPayload(project, continuations) {
    const payload = {
      id: project.id,
      name: project.name,
      status: project.status,
      isPinned: Number(project.is_pinned) === 1,
      pinnedAt: project.pinned_at || null,
      creatorId: project.creator_id,
      creatorName: project.creator_name || '已删除用户',
      currentWriterId: project.current_writer_id,
      currentWriterName: project.writer_name || null,
      isSubscribed: Number(project.is_subscribed) === 1,
      subscriberCount: Number(project.subscriber_count || 0),
      feedbackCount: Number(project.feedback_count || 0),
      createdAt: project.created_at,
      updatedAt: project.updated_at,
    };
    if (Array.isArray(continuations)) {
      payload.continuations = continuations.map(mapContinuationRow);
    } else {
      payload.continuationCount = Number(project.continuation_count || 0);
      payload.characterCount = Number(project.character_count || 0);
      payload.authorCount = Number(project.author_count || 0);
    }
    return payload;
  }

  app.get('/wf/api/projects', requireAuth, (req, res) => {
    if (req.query.summary === '1') {
      const summaries = db
        .prepare(
          `SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id, p.is_pinned, p.pinned_at, p.created_at, p.updated_at,
                  cu.username AS creator_name, wu.username AS writer_name,
                  COUNT(c.id) AS continuation_count,
                  COALESCE(SUM(LENGTH(c.content)), 0) AS character_count,
                  (SELECT COUNT(*) FROM project_subscriptions ps
                   WHERE ps.project_id = p.id) AS subscriber_count,
                  (SELECT COUNT(*) FROM project_feedback feedback
                   WHERE feedback.project_id = p.id) AS feedback_count,
                  EXISTS(
                    SELECT 1 FROM project_subscriptions ps
                    WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                  ) AS is_subscribed,
                  COUNT(DISTINCT CASE
                    WHEN c.id IS NULL THEN NULL
                    ELSE COALESCE(c.author_id, 'deleted-user')
                  END) AS author_count
           FROM projects p
           LEFT JOIN users cu ON cu.id = p.creator_id
           LEFT JOIN users wu ON wu.id = p.current_writer_id
           LEFT JOIN continuations c ON c.project_id = p.id
         GROUP BY p.id
         ORDER BY p.is_pinned DESC, p.pinned_at ASC, p.updated_at DESC`
        )
        .all(req.user.id)
        .map((project) => mapProjectPayload(project));
      return res.json({ projects: summaries });
    }

    const projects = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id, p.is_pinned, p.pinned_at, p.created_at, p.updated_at,
                cu.username AS creator_name, wu.username AS writer_name,
                (SELECT COUNT(*) FROM project_subscriptions ps
                 WHERE ps.project_id = p.id) AS subscriber_count,
                (SELECT COUNT(*) FROM project_feedback feedback
                 WHERE feedback.project_id = p.id) AS feedback_count,
                EXISTS(
                  SELECT 1 FROM project_subscriptions ps
                  WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                ) AS is_subscribed
         FROM projects p
         LEFT JOIN users cu ON cu.id = p.creator_id
         LEFT JOIN users wu ON wu.id = p.current_writer_id
         ORDER BY p.is_pinned DESC, p.pinned_at ASC, p.updated_at DESC`
      )
      .all(req.user.id);

    const continuationsByProject = new Map();
    const allLines = projects.length
      ? db.prepare(
        `SELECT c.id, c.project_id, c.author_id, c.content, c.handoff_progress,
                c.handoff_threads, c.handoff_suggestion, c.outline_node_id,
                outline.title AS outline_node_title,
                outline.status AS outline_node_status, c.seq, c.created_at,
                COALESCE(rv.revision_count, 0) AS revision_count, rv.revised_at,
                u.username AS author_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id
         LEFT JOIN project_outline_nodes outline ON outline.id = c.outline_node_id
         LEFT JOIN (
           SELECT continuation_id, COUNT(*) AS revision_count, MAX(created_at) AS revised_at
           FROM continuation_revisions
           GROUP BY continuation_id
         ) rv ON rv.continuation_id = c.id
         ORDER BY c.project_id ASC, c.seq ASC`
      ).all()
      : [];

    for (const line of allLines) {
      if (!continuationsByProject.has(line.project_id)) continuationsByProject.set(line.project_id, []);
      continuationsByProject.get(line.project_id).push(line);
    }

    const formatted = projects.map((project) =>
      mapProjectPayload(project, continuationsByProject.get(project.id) || [])
    );

    res.json({ projects: formatted });
  });

  app.get('/wf/api/projects/:id', requireAuth, (req, res) => {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id, p.is_pinned, p.pinned_at, p.created_at, p.updated_at,
                cu.username AS creator_name, wu.username AS writer_name,
                (SELECT COUNT(*) FROM project_subscriptions ps
                 WHERE ps.project_id = p.id) AS subscriber_count,
                (SELECT COUNT(*) FROM project_feedback feedback
                 WHERE feedback.project_id = p.id) AS feedback_count,
                EXISTS(
                  SELECT 1 FROM project_subscriptions ps
                  WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                ) AS is_subscribed
         FROM projects p
         LEFT JOIN users cu ON cu.id = p.creator_id
         LEFT JOIN users wu ON wu.id = p.current_writer_id
         WHERE p.id = ?`
      )
      .get(req.user.id, req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    const continuations = db
      .prepare(
        `SELECT c.id, c.project_id, c.author_id, c.content, c.handoff_progress,
                c.handoff_threads, c.handoff_suggestion, c.outline_node_id,
                outline.title AS outline_node_title,
                outline.status AS outline_node_status, c.seq, c.created_at,
                COALESCE(rv.revision_count, 0) AS revision_count, rv.revised_at,
                u.username AS author_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id
         LEFT JOIN project_outline_nodes outline ON outline.id = c.outline_node_id
         LEFT JOIN (
           SELECT continuation_id, COUNT(*) AS revision_count, MAX(created_at) AS revised_at
           FROM continuation_revisions
           GROUP BY continuation_id
         ) rv ON rv.continuation_id = c.id
         WHERE c.project_id = ?
         ORDER BY c.seq ASC`
      )
      .all(project.id);
    return res.json({ project: mapProjectPayload(project, continuations) });
  });

  app.get(
    '/wf/api/projects/:id/continuations/:continuationId/revisions',
    requireAuth,
    (req, res) => {
      const revisionContext = getContinuationRevisionContext(
        req.params.id,
        req.params.continuationId,
        req.user
      );
      if (!revisionContext) return fail(res, 404, '正文段落不存在');
      return res.json({ revisionContext });
    }
  );

  app.get(
    '/wf/api/projects/:id/continuations/:continuationId/revisions/:revisionId',
    requireAuth,
    (req, res) => {
      const revisionContext = getContinuationRevisionContext(
        req.params.id,
        req.params.continuationId,
        req.user
      );
      if (!revisionContext) return fail(res, 404, '正文段落不存在');
      const revision = db
        .prepare(
          `SELECT rv.id, rv.editor_id, rv.before_content, rv.after_content,
                  rv.note, rv.created_at,
                  u.username AS editor_username,
                  COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS editor_display_name
           FROM continuation_revisions rv
           LEFT JOIN users u ON u.id = rv.editor_id AND u.deleted_at IS NULL
           LEFT JOIN creator_profiles cp ON cp.user_id = u.id
           WHERE rv.id = ? AND rv.project_id = ? AND rv.continuation_id = ?`
        )
        .get(req.params.revisionId, req.params.id, req.params.continuationId);
      if (!revision) return fail(res, 404, '修订记录不存在');
      const metadata = revisionContext.revisions.find((item) => item.id === revision.id);
      return res.json({
        revision: {
          ...(metadata || {}),
          id: revision.id,
          editorId: revision.editor_id || '',
          editorName: revision.editor_display_name ||
            revision.editor_username ||
            '已删除用户',
          note: revision.note,
          beforeContent: revision.before_content,
          afterContent: revision.after_content,
          createdAt: revision.created_at,
        },
      });
    }
  );

  app.post(
    '/wf/api/projects/:id/continuations/:continuationId/revisions',
    requireAuth,
    (req, res) => {
      const content = String(req.body?.content || '').trim();
      const note = String(req.body?.note || '').trim();
      const baseRevisionCount = Number(req.body?.baseRevisionCount);
      if (!content) return fail(res, 400, '修订后的正文不能为空');
      if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '正文内容')) return;
      if (!note) return fail(res, 400, '请填写本次修改说明');
      if (checkMaxLength(res, note, MAX_CONTINUATION_REVISION_NOTE_LENGTH, '修改说明')) return;
      if (!Number.isInteger(baseRevisionCount) || baseRevisionCount < 0) {
        return fail(res, 400, '修订版本号无效，请刷新后重试');
      }
      const rawReviewIds = req.body?.reviewIds;
      if (rawReviewIds !== undefined && !Array.isArray(rawReviewIds)) {
        return fail(res, 400, '关联评审格式无效');
      }
      const reviewIds = Array.from(new Set(
        (rawReviewIds || []).map((id) => String(id || '').trim()).filter(Boolean)
      ));
      if (reviewIds.length > MAX_REVISION_LINKED_REVIEWS) {
        return fail(res, 400, `每次修订最多关联 ${MAX_REVISION_LINKED_REVIEWS} 条评审`);
      }
      const result = reviseContinuationTx({
        projectId: req.params.id,
        continuationId: req.params.continuationId,
        editor: req.user,
        content,
        note,
        baseRevisionCount,
        reviewIds,
      });
      if (!result.ok) return fail(res, result.code, result.error);

      const reviewerIds = new Set(result.reviews.map((review) => review.author_id).filter(Boolean));
      const recipients = new Set([
        ...projectParticipantIds(req.params.id),
        ...reviewerIds,
        result.continuation.author_id,
      ].filter(Boolean));
      recipients.delete(req.user.id);
      for (const userId of recipients) {
        const reviewHandled = reviewerIds.has(userId);
        notifyUser(
          userId,
          req.user.id,
          reviewHandled
            ? `${req.user.username} 修订了《${result.continuation.project_name}》第 ${result.continuation.seq} 段，并关联了你提出的评审：${compactTextPreview(note, 80)}`
            : `${req.user.username} 修订了《${result.continuation.project_name}》第 ${result.continuation.seq} 段：${compactTextPreview(note, 80)}`,
          {
            kind: 'revision',
            title: reviewHandled ? '你的评审已关联修订' : '正文段落有新修订',
            projectId: req.params.id,
            action: 'revisions',
            targetId: result.continuation.id,
          }
        );
      }
      if (req.user.role === 'admin' && result.continuation.author_id !== req.user.id) {
        writeAudit(
          req.user.id,
          'revise_continuation',
          'continuation',
          result.continuation.id,
          { projectId: req.params.id, revisionId: result.revisionId }
        );
      }
      return res.json({
        ok: true,
        revisionId: result.revisionId,
        revisionCount: result.revisionCount,
        resolvedReviewCount: result.resolvedReviewCount,
        createdAt: result.createdAt,
      });
    }
  );

  app.get('/wf/api/projects/:id/collaboration', requireAuth, (req, res) => {
    const collaboration = getProjectCollaboration(req.params.id, req.user);
    if (!collaboration) return fail(res, 404, '项目不存在');
    return res.json({ collaboration });
  });

  app.post('/wf/api/projects/:id/collaboration/brief', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '只有项目创建者或管理员可以修改创作方向');
    }
    const brief = String(req.body?.brief || '').trim();
    if (checkMaxLength(res, brief, MAX_COLLABORATION_BRIEF_LENGTH, '创作方向')) return;
    db.prepare(
      'UPDATE projects SET collaboration_brief = ?, updated_at = ? WHERE id = ?'
    ).run(brief, nowIso(), project.id);
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 更新了《${project.name}》的创作方向。`,
      {
        kind: 'project',
        title: '创作方向已更新',
        action: 'project',
      }
    );
    if (req.user.role === 'admin' && project.creator_id !== req.user.id) {
      writeAudit(req.user.id, 'update_collaboration_brief', 'project', project.id, {});
    }
    return res.json({ ok: true, brief });
  });

  app.post('/wf/api/projects/:id/collaboration/outline', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, status, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const isTeamMember = isProjectTeamMember(project, req.user.id);
    const canManageOutline = project.status === 'in_progress' &&
      (canManageProject(project, req.user) || isTeamMember);
    if (!canManageOutline) {
      return fail(res, 403, '只有连载中的创作团队成员可以维护共同大纲');
    }

    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const status = String(req.body?.status || 'planned').trim();
    const linkedTaskId = String(req.body?.linkedTaskId || '').trim();
    const linkedDiscussionId = String(req.body?.linkedDiscussionId || '').trim();
    if (!title) return fail(res, 400, '大纲节点标题不能为空');
    if (checkMaxLength(res, title, MAX_PROJECT_OUTLINE_TITLE_LENGTH, '大纲节点标题')) return;
    if (checkMaxLength(
      res,
      description,
      MAX_PROJECT_OUTLINE_DESCRIPTION_LENGTH,
      '大纲节点说明'
    )) return;
    if (!PROJECT_OUTLINE_STATUSES.has(status)) {
      return fail(res, 400, '大纲节点状态无效');
    }
    const linkValidation = validateProjectOutlineLinks(
      project.id,
      linkedTaskId,
      linkedDiscussionId
    );
    if (!linkValidation.ok) return fail(res, 400, linkValidation.error);
    const count = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_outline_nodes WHERE project_id = ?')
        .get(project.id).count || 0
    );
    if (count >= MAX_PROJECT_OUTLINE_NODES) {
      return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_OUTLINE_NODES} 个大纲节点`);
    }

    const order = Number(
      db.prepare(
        'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM project_outline_nodes WHERE project_id = ?'
      ).get(project.id).next_order || 0
    );
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_outline_nodes
       (id, project_id, title, description, status, sort_order, linked_task_id,
        linked_discussion_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      project.id,
      title,
      description,
      status,
      order,
      linkedTaskId || null,
      linkedDiscussionId || null,
      req.user.id,
      t,
      t
    );
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 在《${project.name}》共同大纲中新增了“${title}”。`,
      {
        kind: 'project',
        title: '共同大纲有新节点',
        action: 'outline',
        targetId: id,
      }
    );
    const created = getProjectOutlineNode(project.id, id, req.user);
    return res.json({ ok: true, id, node: created.node });
  });

  app.post(
    '/wf/api/projects/:id/collaboration/outline/:nodeId',
    requireAuth,
    (req, res) => {
      const found = getProjectOutlineNode(req.params.id, req.params.nodeId, req.user);
      if (!found) return fail(res, 404, '大纲节点不存在');
      if (!found.canManageOutline) {
        return fail(res, 403, '只有连载中的创作团队成员可以维护共同大纲');
      }
      const body = req.body || {};
      const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
      const title = has('title') ? String(body.title || '').trim() : found.row.title;
      const description = has('description')
        ? String(body.description || '').trim()
        : (found.row.description || '');
      const status = has('status')
        ? String(body.status || '').trim()
        : found.row.status;
      const linkedTaskId = has('linkedTaskId')
        ? String(body.linkedTaskId || '').trim()
        : (found.row.linked_task_id || '');
      const linkedDiscussionId = has('linkedDiscussionId')
        ? String(body.linkedDiscussionId || '').trim()
        : (found.row.linked_discussion_id || '');
      if (!title) return fail(res, 400, '大纲节点标题不能为空');
      if (checkMaxLength(res, title, MAX_PROJECT_OUTLINE_TITLE_LENGTH, '大纲节点标题')) return;
      if (checkMaxLength(
        res,
        description,
        MAX_PROJECT_OUTLINE_DESCRIPTION_LENGTH,
        '大纲节点说明'
      )) return;
      if (!PROJECT_OUTLINE_STATUSES.has(status)) {
        return fail(res, 400, '大纲节点状态无效');
      }
      const linkValidation = validateProjectOutlineLinks(
        found.project.id,
        has('linkedTaskId') ? linkedTaskId : '',
        has('linkedDiscussionId') ? linkedDiscussionId : ''
      );
      if (!linkValidation.ok) return fail(res, 400, linkValidation.error);
      const t = nowIso();
      db.prepare(
        `UPDATE project_outline_nodes
         SET title = ?, description = ?, status = ?, linked_task_id = ?,
             linked_discussion_id = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`
      ).run(
        title,
        description,
        status,
        linkedTaskId || null,
        linkedDiscussionId || null,
        t,
        found.row.id,
        found.project.id
      );
      if (found.row.status !== status) {
        notifyProjectParticipants(
          found.project.id,
          req.user.id,
          `${req.user.username} 将《${found.project.name}》大纲节点“${title}”更新为${PROJECT_OUTLINE_STATUS_LABELS[status]}。`,
          {
            kind: 'project',
            title: '共同大纲进度已更新',
            action: 'outline',
            targetId: found.row.id,
          }
        );
      }
      const updated = getProjectOutlineNode(
        found.project.id,
        found.row.id,
        req.user
      );
      return res.json({ ok: true, node: updated.node });
    }
  );

  app.post(
    '/wf/api/projects/:id/collaboration/outline/:nodeId/move',
    requireAuth,
    (req, res) => {
      const found = getProjectOutlineNode(req.params.id, req.params.nodeId, req.user);
      if (!found) return fail(res, 404, '大纲节点不存在');
      if (!found.canManageOutline) {
        return fail(res, 403, '只有连载中的创作团队成员可以调整共同大纲');
      }
      const direction = String(req.body?.direction || '').trim();
      if (direction !== 'up' && direction !== 'down') {
        return fail(res, 400, '移动方向无效');
      }
      const ordered = db
        .prepare(
          `SELECT id
           FROM project_outline_nodes
           WHERE project_id = ?
           ORDER BY sort_order ASC, created_at ASC`
        )
        .all(found.project.id);
      const index = ordered.findIndex((item) => item.id === found.row.id);
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || targetIndex < 0 || targetIndex >= ordered.length) {
        return res.json({ ok: true, outline: getProjectOutline(found.project, req.user) });
      }
      [ordered[index], ordered[targetIndex]] = [ordered[targetIndex], ordered[index]];
      const t = nowIso();
      const updateOrder = db.prepare(
        `UPDATE project_outline_nodes
         SET sort_order = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`
      );
      db.transaction(() => {
        ordered.forEach((item, position) => {
          updateOrder.run(position, t, item.id, found.project.id);
        });
      })();
      return res.json({
        ok: true,
        outline: getProjectOutline(found.project, req.user),
      });
    }
  );

  app.delete(
    '/wf/api/projects/:id/collaboration/outline/:nodeId',
    requireAuth,
    (req, res) => {
      const found = getProjectOutlineNode(req.params.id, req.params.nodeId, req.user);
      if (!found) return fail(res, 404, '大纲节点不存在');
      if (!found.canManageOutline) {
        return fail(res, 403, '只有连载中的创作团队成员可以删除大纲节点');
      }
      if (found.node.linkedContinuationCount > 0) {
        return fail(res, 409, '该节点已有正文回填，可改为已落稿但不能删除');
      }
      db.prepare(
        'DELETE FROM project_outline_nodes WHERE id = ? AND project_id = ?'
      ).run(found.row.id, found.project.id);
      return res.json({ ok: true });
    }
  );

  app.post('/wf/api/projects/:id/collaboration/discussions', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const category = String(req.body?.category || '').trim();
    const content = String(req.body?.content || '').trim();
    if (!PROJECT_DISCUSSION_CATEGORIES.has(category)) {
      return fail(res, 400, '讨论分类无效');
    }
    if (!content) return fail(res, 400, '讨论内容不能为空');
    if (checkMaxLength(res, content, MAX_PROJECT_DISCUSSION_LENGTH, '讨论内容')) return;
    const count = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_discussions WHERE project_id = ?')
        .get(project.id).count || 0
    );
    if (count >= MAX_PROJECT_DISCUSSIONS) {
      return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_DISCUSSIONS} 条讨论`);
    }
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_discussions
       (id, project_id, author_id, category, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, project.id, req.user.id, category, content, t, t);
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 在《${project.name}》发布了${PROJECT_DISCUSSION_LABELS[category]}讨论：${compactTextPreview(content, 80)}`,
      {
        kind: 'discussion',
        title: '项目讨论有新消息',
        action: 'discussions',
        targetId: id,
      }
    );
    return res.json({ ok: true, id });
  });

  app.get(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId',
    requireAuth,
    (req, res) => {
      const found = getProjectDiscussion(req.params.id, req.params.discussionId, req.user);
      if (!found) return fail(res, 404, '讨论不存在');
      return res.json({
        discussion: {
          ...found.discussion,
          replies: getProjectDiscussionReplies(found.discussion.id, req.user),
        },
      });
    }
  );

  app.post(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId/support',
    requireAuth,
    (req, res) => {
      const found = getProjectDiscussion(req.params.id, req.params.discussionId, req.user);
      if (!found) return fail(res, 404, '讨论不存在');
      if (found.row.author_id === req.user.id) {
        return fail(res, 400, '不能支持自己发布的讨论');
      }
      const supported = req.body?.supported !== false;
      if (supported) {
        db.prepare(
          `INSERT OR IGNORE INTO project_discussion_supports
           (discussion_id, user_id, created_at)
           VALUES (?, ?, ?)`
        ).run(found.discussion.id, req.user.id, nowIso());
      } else {
        db.prepare(
          'DELETE FROM project_discussion_supports WHERE discussion_id = ? AND user_id = ?'
        ).run(found.discussion.id, req.user.id);
      }
      const updated = getProjectDiscussion(req.params.id, found.discussion.id, req.user);
      return res.json({ ok: true, discussion: updated.discussion });
    }
  );

  app.post(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId/replies',
    requireAuth,
    (req, res) => {
      const found = getProjectDiscussion(req.params.id, req.params.discussionId, req.user);
      if (!found) return fail(res, 404, '讨论不存在');
      if (found.discussion.status === 'closed') {
        return fail(res, 409, '这条讨论已关闭，不能继续回复');
      }
      const content = String(req.body?.content || '').trim();
      if (!content) return fail(res, 400, '回复内容不能为空');
      if (checkMaxLength(res, content, MAX_PROJECT_DISCUSSION_REPLY_LENGTH, '回复内容')) return;
      const count = Number(
        db.prepare(
          'SELECT COUNT(*) AS count FROM project_discussion_replies WHERE discussion_id = ?'
        ).get(found.discussion.id).count || 0
      );
      if (count >= MAX_PROJECT_DISCUSSION_REPLIES) {
        return fail(res, 409, `每条讨论最多保留 ${MAX_PROJECT_DISCUSSION_REPLIES} 条回复`);
      }

      const id = uuidv4();
      const t = nowIso();
      db.transaction(() => {
        db.prepare(
          `INSERT INTO project_discussion_replies
           (id, discussion_id, author_id, content, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(id, found.discussion.id, req.user.id, content, t, t);
        db.prepare('UPDATE project_discussions SET updated_at = ? WHERE id = ?')
          .run(t, found.discussion.id);
      })();
      notifyDiscussionAudience(
        found.discussion.projectId,
        found.discussion.id,
        req.user.id,
        `${req.user.username} 回复了《${found.discussion.projectName}》的${found.discussion.categoryLabel}讨论：${compactTextPreview(content, 80)}`,
        {
          kind: 'discussion',
          title: '项目讨论有新回复',
          action: 'discussions',
          targetId: found.discussion.id,
        }
      );
      const reply = getProjectDiscussionReplies(found.discussion.id, req.user)
        .find((item) => item.id === id);
      return res.json({ ok: true, id, reply });
    }
  );

  app.delete(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId/replies/:replyId',
    requireAuth,
    (req, res) => {
      const reply = db
        .prepare(
          `SELECT reply.id, reply.author_id, reply.discussion_id
           FROM project_discussion_replies reply
           JOIN project_discussions discussion ON discussion.id = reply.discussion_id
           WHERE reply.id = ? AND reply.discussion_id = ? AND discussion.project_id = ?`
        )
        .get(req.params.replyId, req.params.discussionId, req.params.id);
      if (!reply) return fail(res, 404, '回复不存在');
      if (req.user.role !== 'admin' && reply.author_id !== req.user.id) {
        return fail(res, 403, '只能删除自己的回复');
      }
      db.prepare('DELETE FROM project_discussion_replies WHERE id = ?').run(reply.id);
      if (req.user.role === 'admin' && reply.author_id !== req.user.id) {
        writeAudit(req.user.id, 'delete_project_discussion_reply', 'project_discussion_reply', reply.id, {
          projectId: req.params.id,
          discussionId: reply.discussion_id,
        });
      }
      return res.json({ ok: true });
    }
  );

  app.post(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId/consensus',
    requireAuth,
    (req, res) => {
      const found = getProjectDiscussion(req.params.id, req.params.discussionId, req.user);
      if (!found) return fail(res, 404, '讨论不存在');
      if (!found.discussion.canManageConsensus) {
        return fail(res, 403, '只有项目创建者或管理员可以确认讨论结论');
      }

      const status = String(req.body?.status || '').trim();
      const outcome = String(req.body?.outcome || '').trim();
      const createTask = req.body?.createTask === true;
      const taskTitle = String(req.body?.taskTitle || '').trim();
      const taskDescription = String(req.body?.taskDescription || '').trim();
      const dueDate = String(req.body?.dueDate || '').trim();
      if (!PROJECT_DISCUSSION_STATUSES.has(status)) {
        return fail(res, 400, '讨论状态无效');
      }
      if (status === 'adopted' && !outcome) {
        return fail(res, 400, '采纳讨论时需要填写结论');
      }
      if (checkMaxLength(res, outcome, MAX_PROJECT_DISCUSSION_OUTCOME_LENGTH, '讨论结论')) return;
      if (createTask && status !== 'adopted') {
        return fail(res, 400, '只有采纳讨论时才能生成创作任务');
      }
      if (createTask && found.row.project_status !== 'in_progress') {
        return fail(res, 409, '已完成项目不能创建新任务');
      }
      if (checkMaxLength(res, taskTitle, MAX_PROJECT_TASK_TITLE_LENGTH, '任务名称')) return;
      if (checkMaxLength(res, taskDescription, MAX_PROJECT_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
      if (dueDate && !isValidDateKey(dueDate)) {
        return fail(res, 400, '截止日期格式应为 YYYY-MM-DD');
      }
      if (createTask && found.row.linked_task_id) {
        return fail(res, 409, '这条共识已经生成过创作任务');
      }

      if (createTask) {
        const taskCount = Number(
          db.prepare('SELECT COUNT(*) AS count FROM project_tasks WHERE project_id = ?')
            .get(found.discussion.projectId).count || 0
        );
        if (taskCount >= MAX_PROJECT_TASKS) {
          return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_TASKS} 个创作任务`);
        }
      }

      const t = nowIso();
      const existingConsensus = db
        .prepare(
          'SELECT linked_task_id FROM project_discussion_consensus WHERE discussion_id = ?'
        )
        .get(found.discussion.id);
      const newTaskId = createTask ? uuidv4() : '';
      const linkedTaskId = newTaskId || existingConsensus?.linked_task_id || null;
      const resolvedBy = status === 'open' ? null : req.user.id;
      const resolvedAt = status === 'open' ? null : t;
      const storedOutcome = status === 'open' ? '' : outcome;
      const defaultTaskTitle = `落实共识：${compactTextPreview(found.discussion.content, 42)}`;
      const finalTaskTitle = taskTitle || defaultTaskTitle;
      const defaultTaskDescription = [
        `来自《${found.discussion.projectName}》的${found.discussion.categoryLabel}讨论`,
        `讨论：${found.discussion.content}`,
        `共识：${outcome}`,
      ].join('\n');
      const finalTaskDescription = (taskDescription || defaultTaskDescription)
        .slice(0, MAX_PROJECT_TASK_DESCRIPTION_LENGTH);

      db.transaction(() => {
        if (newTaskId) {
          db.prepare(
            `INSERT INTO project_tasks
             (id, project_id, title, description, status, assignee_id, due_date, created_by,
              completed_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'todo', NULL, ?, ?, NULL, ?, ?)`
          ).run(
            newTaskId,
            found.discussion.projectId,
            finalTaskTitle,
            finalTaskDescription,
            dueDate || null,
            req.user.id,
            t,
            t
          );
        }
        db.prepare(
          `INSERT INTO project_discussion_consensus
           (discussion_id, status, outcome, resolved_by, linked_task_id, resolved_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(discussion_id) DO UPDATE SET
             status = excluded.status,
             outcome = excluded.outcome,
             resolved_by = excluded.resolved_by,
             linked_task_id = excluded.linked_task_id,
             resolved_at = excluded.resolved_at,
             updated_at = excluded.updated_at`
        ).run(
          found.discussion.id,
          status,
          storedOutcome,
          resolvedBy,
          linkedTaskId,
          resolvedAt,
          t
        );
        db.prepare('UPDATE project_discussions SET updated_at = ? WHERE id = ?')
          .run(t, found.discussion.id);
      })();

      const statusVerb = status === 'adopted'
        ? (newTaskId ? '采纳了讨论并生成创作任务' : '采纳了讨论')
        : (status === 'closed' ? '关闭了讨论' : '重新打开了讨论');
      notifyDiscussionAudience(
        found.discussion.projectId,
        found.discussion.id,
        req.user.id,
        `${req.user.username} 在《${found.discussion.projectName}》中${statusVerb}${storedOutcome ? `：${compactTextPreview(storedOutcome, 100)}` : '。'}`,
        {
          kind: newTaskId ? 'task' : 'discussion',
          title: newTaskId ? '讨论已转为创作任务' : '项目讨论状态已更新',
          action: newTaskId ? 'tasks' : 'discussions',
          targetId: newTaskId || found.discussion.id,
        }
      );

      const updated = getProjectDiscussion(req.params.id, found.discussion.id, req.user);
      const createdTask = newTaskId
        ? getProjectTask(found.discussion.projectId, newTaskId, req.user)
        : null;
      return res.json({
        ok: true,
        discussion: {
          ...updated.discussion,
          replies: getProjectDiscussionReplies(found.discussion.id, req.user),
        },
        task: createdTask
          ? mapProjectTask(createdTask.row, req.user, createdTask.isTeamMember)
          : null,
      });
    }
  );

  app.delete('/wf/api/projects/:id/collaboration/discussions/:discussionId', requireAuth, (req, res) => {
    const discussion = db
      .prepare(
        `SELECT id, project_id, author_id
         FROM project_discussions
         WHERE id = ? AND project_id = ?`
      )
      .get(req.params.discussionId, req.params.id);
    if (!discussion) return fail(res, 404, '讨论不存在');
    if (req.user.role !== 'admin' && discussion.author_id !== req.user.id) {
      return fail(res, 403, '只能删除自己的讨论');
    }
    db.prepare('DELETE FROM project_discussions WHERE id = ?').run(discussion.id);
    if (req.user.role === 'admin' && discussion.author_id !== req.user.id) {
      writeAudit(req.user.id, 'delete_project_discussion', 'project_discussion', discussion.id, {
        projectId: discussion.project_id,
      });
    }
    return res.json({ ok: true });
  });

  app.post('/wf/api/projects/:id/collaboration/reviews', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const continuationId = String(req.body?.continuationId || '').trim();
    const continuation = db
      .prepare(
        `SELECT id, project_id, author_id, seq
         FROM continuations
         WHERE id = ? AND project_id = ?`
      )
      .get(continuationId, project.id);
    if (!continuation) return fail(res, 404, '要评审的正文段落不存在');
    const category = String(req.body?.category || '').trim();
    const content = String(req.body?.content || '').trim();
    if (!CONTINUATION_REVIEW_CATEGORIES.has(category)) {
      return fail(res, 400, '评审分类无效');
    }
    if (!content) return fail(res, 400, '评审内容不能为空');
    if (checkMaxLength(res, content, MAX_CONTINUATION_REVIEW_LENGTH, '评审内容')) return;
    const count = Number(
      db.prepare('SELECT COUNT(*) AS count FROM continuation_reviews WHERE project_id = ?')
        .get(project.id).count || 0
    );
    if (count >= MAX_CONTINUATION_REVIEWS) {
      return fail(res, 409, `每个项目最多保留 ${MAX_CONTINUATION_REVIEWS} 条评审`);
    }

    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO continuation_reviews
       (id, project_id, continuation_id, author_id, category, content, status,
        resolved_by, resolved_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', NULL, NULL, ?, ?)`
    ).run(
      id,
      project.id,
      continuation.id,
      req.user.id,
      category,
      content,
      t,
      t
    );

    const recipients = new Set([
      ...projectParticipantIds(project.id),
      continuation.author_id,
    ].filter(Boolean));
    recipients.delete(req.user.id);
    for (const userId of recipients) {
      notifyUser(
        userId,
        req.user.id,
        `${req.user.username} 评审了《${project.name}》第 ${continuation.seq} 段：${compactTextPreview(content, 80)}`,
        {
          kind: 'review',
          title: '正文有新评审',
          projectId: project.id,
          action: 'reviews',
          targetId: id,
        }
      );
    }
    return res.json({ ok: true, id });
  });

  app.post(
    '/wf/api/projects/:id/collaboration/reviews/:reviewId/resolve',
    requireAuth,
    (req, res) => {
      const review = db
        .prepare(
          `SELECT r.id, r.project_id, r.author_id, r.status,
                  p.name AS project_name, p.creator_id,
                  c.author_id AS continuation_author_id, c.seq AS continuation_seq
           FROM continuation_reviews r
           JOIN projects p ON p.id = r.project_id
           JOIN continuations c
             ON c.id = r.continuation_id AND c.project_id = r.project_id
           WHERE r.id = ? AND r.project_id = ?`
        )
        .get(req.params.reviewId, req.params.id);
      if (!review) return fail(res, 404, '评审不存在');
      const canResolve = req.user.role === 'admin' ||
        review.creator_id === req.user.id ||
        review.continuation_author_id === req.user.id;
      if (!canResolve) return fail(res, 403, '只有段落作者、项目创建者或管理员可以处理评审');

      const resolved = req.body?.resolved !== false;
      const nextStatus = resolved ? 'resolved' : 'open';
      const t = nowIso();
      db.prepare(
        `UPDATE continuation_reviews
         SET status = ?, resolved_by = ?, resolved_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        nextStatus,
        resolved ? req.user.id : null,
        resolved ? t : null,
        t,
        review.id
      );
      if (review.author_id && review.author_id !== req.user.id && review.status !== nextStatus) {
        notifyUser(
          review.author_id,
          req.user.id,
          `《${review.project_name}》第 ${review.continuation_seq} 段的评审已${resolved ? '标记为解决' : '重新打开'}。`,
          {
            kind: 'review',
            title: resolved ? '评审已解决' : '评审已重新打开',
            projectId: review.project_id,
            action: 'reviews',
            targetId: review.id,
          }
        );
      }
      return res.json({
        ok: true,
        status: nextStatus,
        statusLabel: resolved ? '已解决' : '待处理',
      });
    }
  );

  app.delete(
    '/wf/api/projects/:id/collaboration/reviews/:reviewId',
    requireAuth,
    (req, res) => {
      const review = db
        .prepare(
          `SELECT id, project_id, author_id
           FROM continuation_reviews
           WHERE id = ? AND project_id = ?`
        )
        .get(req.params.reviewId, req.params.id);
      if (!review) return fail(res, 404, '评审不存在');
      if (req.user.role !== 'admin' && review.author_id !== req.user.id) {
        return fail(res, 403, '只能删除自己的评审');
      }
      db.prepare('DELETE FROM continuation_reviews WHERE id = ?').run(review.id);
      if (req.user.role === 'admin' && review.author_id !== req.user.id) {
        writeAudit(req.user.id, 'delete_continuation_review', 'continuation_review', review.id, {
          projectId: review.project_id,
        });
      }
      return res.json({ ok: true });
    }
  );

  app.post('/wf/api/projects/:id/collaboration/tasks', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, status, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const canManage = canManageProject(project, req.user);
    const teamMember = isProjectTeamMember(project, req.user.id);
    if (!canManage && !teamMember) return fail(res, 403, '只有创作团队成员可以创建任务');
    if (project.status !== 'in_progress') return fail(res, 409, '已完成项目不能创建新任务');

    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const dueDate = String(req.body?.dueDate || '').trim();
    const assigneeId = String(req.body?.assigneeId || '').trim() || null;
    if (!title) return fail(res, 400, '任务名称不能为空');
    if (checkMaxLength(res, title, MAX_PROJECT_TASK_TITLE_LENGTH, '任务名称')) return;
    if (checkMaxLength(res, description, MAX_PROJECT_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
    if (dueDate && !isValidDateKey(dueDate)) return fail(res, 400, '截止日期格式应为 YYYY-MM-DD');
    if (!canManage && assigneeId && assigneeId !== req.user.id) {
      return fail(res, 403, '团队成员只能把新任务分配给自己');
    }
    if (assigneeId && !isProjectTeamMember(project, assigneeId)) {
      return fail(res, 400, '只能把任务分配给当前创作团队成员');
    }
    const taskCount = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_tasks WHERE project_id = ?')
        .get(project.id).count || 0
    );
    if (taskCount >= MAX_PROJECT_TASKS) {
      return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_TASKS} 个创作任务`);
    }

    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_tasks
       (id, project_id, title, description, status, assignee_id, due_date, created_by,
        completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'todo', ?, ?, ?, NULL, ?, ?)`
    ).run(id, project.id, title, description, assigneeId, dueDate || null, req.user.id, t, t);
    if (assigneeId && assigneeId !== req.user.id) {
      notifyUser(
        assigneeId,
        req.user.id,
        `${req.user.username} 在《${project.name}》中向你分配了创作任务“${title}”。`,
        {
          kind: 'task',
          title: '新的创作任务',
          projectId: project.id,
          action: 'tasks',
          targetId: id,
        }
      );
    }
    const created = getProjectTask(project.id, id, req.user);
    return res.json({
      ok: true,
      id,
      task: mapProjectTask(created.row, req.user, created.isTeamMember),
    });
  });

  app.post('/wf/api/projects/:id/collaboration/tasks/:taskId', requireAuth, (req, res) => {
    const found = getProjectTask(req.params.id, req.params.taskId, req.user);
    if (!found) return fail(res, 404, '创作任务不存在');
    const { row, project, isTeamMember: teamMember } = found;
    const canManage = canManageProject(project, req.user);
    const canEditDetails = canManage || (teamMember && row.created_by === req.user.id);
    const canChangeStatus = canManage || (teamMember && row.assignee_id === req.user.id);
    const body = req.body || {};
    const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
    const changesDetails = has('title') || has('description') || has('dueDate');
    if (changesDetails && !canEditDetails) {
      return fail(res, 403, '只能由任务创建者或项目负责人修改任务内容');
    }
    if (has('assigneeId') && !canManage) {
      return fail(res, 403, '只有项目负责人可以重新分配任务');
    }
    if (has('status') && !canChangeStatus) {
      return fail(res, 403, '只有任务负责人或项目负责人可以推进任务状态');
    }

    const title = has('title') ? String(body.title || '').trim() : row.title;
    const description = has('description')
      ? String(body.description || '').trim()
      : row.description;
    const dueDate = has('dueDate') ? String(body.dueDate || '').trim() : (row.due_date || '');
    const assigneeId = has('assigneeId')
      ? (String(body.assigneeId || '').trim() || null)
      : (row.assignee_id || null);
    const status = has('status') ? String(body.status || '').trim() : row.status;
    if (!title) return fail(res, 400, '任务名称不能为空');
    if (checkMaxLength(res, title, MAX_PROJECT_TASK_TITLE_LENGTH, '任务名称')) return;
    if (checkMaxLength(res, description, MAX_PROJECT_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
    if (dueDate && !isValidDateKey(dueDate)) return fail(res, 400, '截止日期格式应为 YYYY-MM-DD');
    if (!PROJECT_TASK_STATUSES.has(status)) return fail(res, 400, '任务状态无效');
    if (assigneeId && !isProjectTeamMember(project, assigneeId)) {
      return fail(res, 400, '只能把任务分配给当前创作团队成员');
    }

    const assigneeChanged = (row.assignee_id || null) !== assigneeId;
    const statusChanged = row.status !== status;
    const t = nowIso();
    const completedAt = status === 'done' ? (row.completed_at || t) : null;
    db.transaction(() => {
      db.prepare(
        `UPDATE project_tasks
         SET title = ?, description = ?, status = ?, assignee_id = ?, due_date = ?,
             completed_at = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`
      ).run(
        title,
        description,
        status,
        assigneeId,
        dueDate || null,
        completedAt,
        t,
        row.id,
        project.id
      );
      if (assigneeChanged) {
        db.prepare('DELETE FROM project_task_paca_links WHERE project_task_id = ?').run(row.id);
      }
    })();
    if (assigneeChanged && assigneeId && assigneeId !== req.user.id) {
      notifyUser(
        assigneeId,
        req.user.id,
        `${req.user.username} 在《${project.name}》中向你分配了创作任务“${title}”。`,
        {
          kind: 'task',
          title: '创作任务已分配',
          projectId: project.id,
          action: 'tasks',
          targetId: row.id,
        }
      );
    }
    if (statusChanged) {
      notifyProjectParticipants(
        project.id,
        req.user.id,
        `${req.user.username} 将任务“${title}”更新为${PROJECT_TASK_STATUS_LABELS[status]}。`,
        {
          kind: 'task',
          title: '任务进度已更新',
          action: 'tasks',
          targetId: row.id,
        }
      );
    }
    const updated = getProjectTask(project.id, row.id, req.user);
    return res.json({
      ok: true,
      task: mapProjectTask(updated.row, req.user, updated.isTeamMember),
    });
  });

  app.post('/wf/api/projects/:id/collaboration/tasks/:taskId/claim', requireAuth, (req, res) => {
    const found = getProjectTask(req.params.id, req.params.taskId, req.user);
    if (!found) return fail(res, 404, '创作任务不存在');
    const { row, project, isTeamMember: teamMember } = found;
    if (!teamMember && !canManageProject(project, req.user)) {
      return fail(res, 403, '只有创作团队成员可以认领任务');
    }
    if (row.status === 'done') return fail(res, 409, '已完成任务不能重新认领');
    if (row.assignee_id && row.assignee_id !== req.user.id) {
      return fail(res, 409, '任务已经由其他成员负责');
    }
    const result = db.prepare(
      `UPDATE project_tasks
       SET assignee_id = ?, status = 'in_progress', completed_at = NULL, updated_at = ?
       WHERE id = ? AND project_id = ? AND (assignee_id IS NULL OR assignee_id = ?)
         AND status <> 'done'`
    ).run(req.user.id, nowIso(), row.id, project.id, req.user.id);
    if (!result.changes) return fail(res, 409, '任务状态已经变化，请刷新后重试');
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 认领了《${project.name}》中的任务“${row.title}”。`,
      {
        kind: 'task',
        title: '任务已被认领',
        action: 'tasks',
        targetId: row.id,
      }
    );
    const updated = getProjectTask(project.id, row.id, req.user);
    return res.json({
      ok: true,
      task: mapProjectTask(updated.row, req.user, updated.isTeamMember),
    });
  });

  app.delete('/wf/api/projects/:id/collaboration/tasks/:taskId', requireAuth, (req, res) => {
    const found = getProjectTask(req.params.id, req.params.taskId, req.user);
    if (!found) return fail(res, 404, '创作任务不存在');
    const { row, project, isTeamMember: teamMember } = found;
    const canDelete = canManageProject(project, req.user) ||
      (teamMember && row.created_by === req.user.id);
    if (!canDelete) return fail(res, 403, '只能由任务创建者或项目负责人删除任务');
    db.prepare('DELETE FROM project_tasks WHERE id = ? AND project_id = ?')
      .run(row.id, project.id);
    return res.json({ ok: true });
  });

  app.post(
    '/wf/api/projects/:id/collaboration/tasks/:taskId/paca',
    requireAuth,
    (req, res) => {
      const found = getProjectTask(req.params.id, req.params.taskId, req.user);
      if (!found) return fail(res, 404, '创作任务不存在');
      const { row, project, isTeamMember: teamMember } = found;
      if (!teamMember || row.assignee_id !== req.user.id) {
        return fail(res, 403, '只有当前任务负责人可以加入自己的 PACA');
      }
      if (row.status === 'done') return fail(res, 409, '已完成任务无需再加入 PACA');
      const date = String(req.body?.date || '').trim();
      const plannedScore = parseInteger(req.body?.plannedScore);
      if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
      if (plannedScore === null || plannedScore < 1 || plannedScore > 100) {
        return fail(res, 400, '任务分值应为 1 到 100 的整数');
      }
      const existingLink = db
        .prepare(
          `SELECT plan_date
           FROM project_task_paca_links
           WHERE project_task_id = ? AND user_id = ?`
        )
        .get(row.id, req.user.id);
      if (existingLink) {
        return fail(res, 409, `该任务已经加入 ${existingLink.plan_date} 的 PACA`);
      }
      const day = ensurePacaDay(date, req.user.id);
      const tasks = getPacaTasks(day.id);
      if (tasks.length >= MAX_PACA_TASKS_PER_DAY) {
        return fail(res, 409, `每天最多保存 ${MAX_PACA_TASKS_PER_DAY} 个任务`);
      }
      const total = tasks.reduce((sum, task) => sum + task.plannedScore, 0);
      if (total + plannedScore > 100) return fail(res, 409, '一天的计划总分不能超过 100 分');
      const nextOrder = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM paca_tasks WHERE day_id = ?')
        .get(day.id).n;
      const pacaTaskId = uuidv4();
      const t = nowIso();
      const sourceLine = `来自《${project.name}》协作任务`;
      const description = [sourceLine, String(row.description || '').trim()]
        .filter(Boolean)
        .join('\n')
        .slice(0, MAX_PACA_TASK_DESCRIPTION_LENGTH);
      try {
        db.transaction(() => {
          db.prepare(
            `INSERT INTO paca_tasks
             (id, day_id, title, description, planned_score, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            pacaTaskId,
            day.id,
            row.title,
            description,
            plannedScore,
            nextOrder,
            t,
            t
          );
          db.prepare(
            `INSERT INTO project_task_paca_links
             (project_task_id, paca_task_id, user_id, plan_date, created_at)
             VALUES (?, ?, ?, ?, ?)`
          ).run(row.id, pacaTaskId, req.user.id, date, t);
          invalidatePacaReport(day.id);
        })();
      } catch (error) {
        if (String(error?.message || '').includes('UNIQUE')) {
          return fail(res, 409, '该任务已经加入 PACA');
        }
        throw error;
      }
      return res.json({
        ok: true,
        id: pacaTaskId,
        date,
        day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date),
      });
    }
  );

  app.post('/wf/api/projects/:id/collaboration/recruitment', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '只有项目创建者或管理员可以设置招募');
    }
    const isOpen = req.body?.isOpen === true;
    const pitch = String(req.body?.pitch || '').trim();
    const rawRoles = Array.isArray(req.body?.roles)
      ? req.body.roles
      : String(req.body?.roles || '').split(/[,，、]/);
    const populatedRoles = rawRoles
      .map((item) => String(item || '').trim())
      .filter(Boolean);
    if (checkMaxLength(res, pitch, MAX_RECRUITMENT_PITCH_LENGTH, '招募说明')) return;
    if (populatedRoles.length > MAX_RECRUITMENT_ROLES) {
      return fail(res, 400, `招募角色最多填写 ${MAX_RECRUITMENT_ROLES} 项`);
    }
    if (populatedRoles.some((role) => role.length > MAX_RECRUITMENT_ROLE_LENGTH)) {
      return fail(res, 400, `每个招募角色不能超过 ${MAX_RECRUITMENT_ROLE_LENGTH} 个字符`);
    }
    const roles = normalizeRecruitmentRoles(populatedRoles);
    if (isOpen && !pitch && !roles.length) {
      return fail(res, 400, '开放招募时请填写招募说明或所需角色');
    }
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_recruitment
       (project_id, is_open, pitch, roles, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id) DO UPDATE SET
         is_open = excluded.is_open,
         pitch = excluded.pitch,
         roles = excluded.roles,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    ).run(project.id, isOpen ? 1 : 0, pitch, JSON.stringify(roles), req.user.id, t);
    if (req.user.role === 'admin' && project.creator_id !== req.user.id) {
      writeAudit(req.user.id, 'update_project_recruitment', 'project', project.id, {
        isOpen,
      });
    }
    return res.json({
      ok: true,
      recruitment: getProjectRecruitment(project.id),
    });
  });

  app.post('/wf/api/projects/:id/collaboration/applications', requireAuth, (req, res) => {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id,
                COALESCE(pr.is_open, 0) AS recruitment_open,
                COALESCE(pr.roles, '[]') AS recruitment_roles
         FROM projects p
         LEFT JOIN project_recruitment pr ON pr.project_id = p.id
         WHERE p.id = ?`
      )
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (!project.creator_id) return fail(res, 409, '项目当前没有可处理申请的创建者');
    if (project.creator_id === req.user.id) return fail(res, 400, '不能申请加入自己创建的项目');
    if (project.status !== 'in_progress') return fail(res, 409, '已完成项目不再接受申请');
    if (project.recruitment_open !== 1) return fail(res, 409, '项目当前没有开放招募');
    const member = db
      .prepare('SELECT 1 FROM project_team_members WHERE project_id = ? AND user_id = ?')
      .get(project.id, req.user.id);
    if (member) return fail(res, 409, '你已经在这个创作团队中');
    const teamCount = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_team_members WHERE project_id = ?')
        .get(project.id).count || 0
    ) + 1;
    if (teamCount >= MAX_PROJECT_TEAM_MEMBERS) return fail(res, 409, '创作团队人数已满');
    const existing = db
      .prepare(
        `SELECT 1 FROM project_collaboration_requests
         WHERE project_id = ? AND requester_id = ? AND request_type = 'application'
           AND status = 'pending'`
      )
      .get(project.id, req.user.id);
    if (existing) return fail(res, 409, '你已经提交过申请，请等待项目方处理');
    const offeredRoles = normalizeRecruitmentRoles(project.recruitment_roles);
    const role = String(req.body?.role || offeredRoles[0] || '协作者').trim();
    const message = String(req.body?.message || '').trim();
    if (!role) return fail(res, 400, '请选择希望承担的角色');
    if (checkMaxLength(res, role, MAX_RECRUITMENT_ROLE_LENGTH, '申请角色')) return;
    if (offeredRoles.length && !offeredRoles.includes(role)) {
      return fail(res, 400, '请选择项目正在招募的角色');
    }
    if (checkMaxLength(res, message, MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH, '申请说明')) return;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_collaboration_requests
       (id, project_id, requester_id, recipient_id, request_type, role, message,
        status, created_at, updated_at, responded_by, responded_at)
       VALUES (?, ?, ?, ?, 'application', ?, ?, 'pending', ?, ?, NULL, NULL)`
    ).run(id, project.id, req.user.id, project.creator_id, role, message, t, t);
    notifyUser(
      project.creator_id,
      req.user.id,
      `${req.user.username} 申请以“${role}”身份加入《${project.name}》创作团队。`,
      {
        kind: 'collaboration',
        title: '新的团队加入申请',
        projectId: project.id,
        action: 'community',
        targetId: id,
      }
    );
    return res.json({ ok: true, id });
  });

  app.post('/wf/api/projects/:id/collaboration/invitations', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, status, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '只有项目创建者或管理员可以发出邀请');
    }
    if (project.status !== 'in_progress') return fail(res, 409, '已完成项目不能邀请新成员');
    const targetUserId = String(req.body?.targetUserId || '').trim();
    if (!targetUserId) return fail(res, 400, '请选择要邀请的创作者');
    if (targetUserId === project.creator_id) return fail(res, 400, '项目创建者已经在团队中');
    const target = db
      .prepare(
        `SELECT u.id, u.username, COALESCE(cp.collaboration_status, 'open') AS collaboration_status
         FROM users u
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE u.id = ? AND u.deleted_at IS NULL`
      )
      .get(targetUserId);
    if (!target) return fail(res, 404, '创作者不存在');
    if (target.collaboration_status === 'unavailable') {
      return fail(res, 409, '对方当前标记为暂不合作');
    }
    const member = db
      .prepare('SELECT 1 FROM project_team_members WHERE project_id = ? AND user_id = ?')
      .get(project.id, target.id);
    if (member) return fail(res, 409, '对方已经在这个创作团队中');
    const teamCount = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_team_members WHERE project_id = ?')
        .get(project.id).count || 0
    ) + 1;
    if (teamCount >= MAX_PROJECT_TEAM_MEMBERS) return fail(res, 409, '创作团队人数已满');
    const existing = db
      .prepare(
        `SELECT 1 FROM project_collaboration_requests
         WHERE project_id = ? AND recipient_id = ? AND request_type = 'invitation'
           AND status = 'pending'`
      )
      .get(project.id, target.id);
    if (existing) return fail(res, 409, '已经向这位创作者发出邀请');
    const role = String(req.body?.role || '协作者').trim();
    const message = String(req.body?.message || '').trim();
    if (!role) return fail(res, 400, '请填写邀请角色');
    if (checkMaxLength(res, role, MAX_RECRUITMENT_ROLE_LENGTH, '邀请角色')) return;
    if (checkMaxLength(res, message, MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH, '邀请说明')) return;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_collaboration_requests
       (id, project_id, requester_id, recipient_id, request_type, role, message,
        status, created_at, updated_at, responded_by, responded_at)
       VALUES (?, ?, ?, ?, 'invitation', ?, ?, 'pending', ?, ?, NULL, NULL)`
    ).run(id, project.id, req.user.id, target.id, role, message, t, t);
    notifyUser(
      target.id,
      req.user.id,
      `${req.user.username} 邀请你以“${role}”身份加入《${project.name}》创作团队。`,
      {
        kind: 'collaboration',
        title: '新的创作团队邀请',
        projectId: project.id,
        action: 'community',
        targetId: id,
      }
    );
    return res.json({ ok: true, id });
  });

  app.post(
    '/wf/api/projects/:id/collaboration/requests/:requestId/respond',
    requireAuth,
    (req, res) => {
      const request = db
        .prepare(
          `SELECT r.*, p.name AS project_name, p.creator_id
           FROM project_collaboration_requests r
           JOIN projects p ON p.id = r.project_id
           WHERE r.id = ? AND r.project_id = ?`
        )
        .get(req.params.requestId, req.params.id);
      if (!request) return fail(res, 404, '合作请求不存在');
      if (request.status !== 'pending') return fail(res, 409, '这条合作请求已经处理');
      const canManage = req.user.role === 'admin' || request.creator_id === req.user.id;
      const canRespond = request.request_type === 'application'
        ? canManage
        : request.recipient_id === req.user.id;
      if (!canRespond) return fail(res, 403, '你不能处理这条合作请求');
      const decision = String(req.body?.decision || '').trim();
      if (!['accept', 'decline'].includes(decision)) {
        return fail(res, 400, '处理结果无效');
      }
      const newStatus = decision === 'accept' ? 'accepted' : 'declined';
      const memberId = request.request_type === 'application'
        ? request.requester_id
        : request.recipient_id;
      const t = nowIso();
      const tx = db.transaction(() => {
        if (newStatus === 'accepted') {
          const count = Number(
            db.prepare('SELECT COUNT(*) AS count FROM project_team_members WHERE project_id = ?')
              .get(request.project_id).count || 0
          ) + 1;
          if (count >= MAX_PROJECT_TEAM_MEMBERS) {
            const error = new Error('创作团队人数已满');
            error.statusCode = 409;
            throw error;
          }
          if (memberId !== request.creator_id) {
            db.prepare(
              `INSERT INTO project_team_members
               (project_id, user_id, role, added_by, joined_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(project_id, user_id) DO UPDATE SET
                 role = excluded.role`
            ).run(request.project_id, memberId, request.role || '协作者', req.user.id, t);
          }
          db.prepare(
            `UPDATE project_collaboration_requests
             SET status = 'declined', updated_at = ?, responded_by = ?, responded_at = ?
             WHERE project_id = ? AND id <> ? AND status = 'pending'
               AND (
                 (request_type = 'application' AND requester_id = ?) OR
                 (request_type = 'invitation' AND recipient_id = ?)
               )`
          ).run(t, req.user.id, t, request.project_id, request.id, memberId, memberId);
        }
        db.prepare(
          `UPDATE project_collaboration_requests
           SET status = ?, updated_at = ?, responded_by = ?, responded_at = ?
           WHERE id = ?`
        ).run(newStatus, t, req.user.id, t, request.id);
      });
      try {
        tx();
      } catch (error) {
        if (error.statusCode) return fail(res, error.statusCode, error.message);
        throw error;
      }
      notifyUser(
        request.requester_id,
        req.user.id,
        `你关于《${request.project_name}》的${COLLABORATION_REQUEST_LABELS[request.request_type]}已${newStatus === 'accepted' ? '接受' : '拒绝'}。`,
        {
          kind: 'collaboration',
          title: newStatus === 'accepted' ? '合作请求已接受' : '合作请求已拒绝',
          projectId: request.project_id,
          action: newStatus === 'accepted' ? 'project' : 'community',
          targetId: request.id,
        }
      );
      return res.json({ ok: true, status: newStatus });
    }
  );

  app.delete(
    '/wf/api/projects/:id/collaboration/requests/:requestId',
    requireAuth,
    (req, res) => {
      const request = db
        .prepare(
          `SELECT r.*, p.name AS project_name
           FROM project_collaboration_requests r
           JOIN projects p ON p.id = r.project_id
           WHERE r.id = ? AND r.project_id = ?`
        )
        .get(req.params.requestId, req.params.id);
      if (!request) return fail(res, 404, '合作请求不存在');
      if (request.requester_id !== req.user.id) return fail(res, 403, '只能撤回自己发出的请求');
      if (request.status !== 'pending') return fail(res, 409, '这条合作请求已经处理');
      const t = nowIso();
      db.prepare(
        `UPDATE project_collaboration_requests
         SET status = 'withdrawn', updated_at = ?, responded_by = ?, responded_at = ?
         WHERE id = ?`
      ).run(t, req.user.id, t, request.id);
      notifyUser(
        request.recipient_id,
        req.user.id,
        `${req.user.username} 已撤回关于《${request.project_name}》的合作请求。`,
        {
          kind: 'collaboration',
          title: '合作请求已撤回',
          projectId: request.project_id,
          action: 'community',
          targetId: request.id,
        }
      );
      return res.json({ ok: true });
    }
  );

  app.delete('/wf/api/projects/:id/collaboration/team/:userId', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '只有项目创建者或管理员可以管理团队');
    }
    if (req.params.userId === project.creator_id) return fail(res, 400, '不能移除项目发起人');
    let result;
    db.transaction(() => {
      db.prepare(
        `DELETE FROM project_task_paca_links
         WHERE project_task_id IN (
           SELECT id FROM project_tasks
           WHERE project_id = ? AND assignee_id = ? AND status <> 'done'
         )`
      ).run(project.id, req.params.userId);
      db.prepare(
        `UPDATE project_tasks
         SET assignee_id = NULL, status = 'todo', completed_at = NULL, updated_at = ?
         WHERE project_id = ? AND assignee_id = ? AND status <> 'done'`
      ).run(nowIso(), project.id, req.params.userId);
      result = db
        .prepare('DELETE FROM project_team_members WHERE project_id = ? AND user_id = ?')
        .run(project.id, req.params.userId);
    })();
    if (!result.changes) return fail(res, 404, '团队成员不存在');
    notifyUser(
      req.params.userId,
      req.user.id,
      `你已被移出《${project.name}》创作团队；公开接力与已有署名不受影响。`,
      {
        kind: 'collaboration',
        title: '创作团队成员变更',
        projectId: project.id,
        action: 'community',
      }
    );
    if (req.user.role === 'admin' && project.creator_id !== req.user.id) {
      writeAudit(req.user.id, 'remove_project_team_member', 'project', project.id, {
        userId: req.params.userId,
      });
    }
    return res.json({ ok: true });
  });

  app.get('/wf/api/projects/:id/writing-context', requireAuth, (req, res) => {
    const context = getProjectWritingContext(req.params.id, req.user);
    if (!context) return fail(res, 404, '项目不存在');
    return res.json({ context });
  });

  app.post(
    '/wf/api/projects/:id/handoff-draft',
    aiLimiter,
    requireAuth,
    async (req, res) => {
      const project = db
        .prepare('SELECT id, status, current_writer_id FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return fail(res, 404, '项目不存在');
      if (project.status === 'completed') return fail(res, 409, '项目已完成，不可生成交接单');
      if (project.current_writer_id !== req.user.id) {
        return fail(res, 409, '只有当前执笔者可以生成交接单');
      }
      const content = String(req.body?.content || '').trim();
      if (!content) return fail(res, 400, '请先写下本次续写正文');
      if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '续写内容')) return;
      if (typeof provider.generateContinuationHandoff !== 'function') {
        return fail(res, 503, '当前 AI 服务不支持整理交接单');
      }
      const context = getProjectWritingContext(project.id, req.user);
      const handoff = normalizeHandoff(await provider.generateContinuationHandoff({
        content,
        context: buildWritingContextAIText(context),
      }));
      if (!hasHandoffContent(handoff)) return fail(res, 502, 'AI 未生成有效交接单');
      return res.json({ handoff, provider: provider.name });
    }
  );

  app.get('/wf/api/projects/:id/draft', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    return res.json({
      draft: mapWritingDraft(
        getWritingDraft(req.user.id, 'continuation', project.id)
      ),
    });
  });

  app.post('/wf/api/projects/:id/draft', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, status, current_writer_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (project.status === 'completed') return fail(res, 409, '项目已完成，不可保存续写草稿');
    if (project.current_writer_id !== req.user.id) {
      return fail(res, 409, '只有当前执笔者可以同步这份续写草稿');
    }
    const content = String(req.body?.content || '');
    if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '续写内容')) return;
    const handoff = normalizeHandoff(req.body?.handoff, false);
    const outlineNodeId = String(req.body?.outlineNodeId || '').trim();
    const completeOutlineNode = req.body?.completeOutlineNode === true;
    if (checkMaxLength(res, handoff.progress, MAX_HANDOFF_FIELD_LENGTH, '本段推进')) return;
    if (checkMaxLength(res, handoff.openThreads, MAX_HANDOFF_FIELD_LENGTH, '未解线索')) return;
    if (checkMaxLength(res, handoff.nextSuggestion, MAX_HANDOFF_FIELD_LENGTH, '下一棒建议')) return;
    const outlineValidation = validateWritableOutlineNode(
      project.id,
      outlineNodeId,
      completeOutlineNode
    );
    if (!outlineValidation.ok) return fail(res, 400, outlineValidation.error);
    if (!content && !hasHandoffContent(handoff) && !outlineNodeId) {
      deleteWritingDraft(req.user.id, 'continuation', project.id);
      return res.json({ ok: true, draft: null });
    }
    const draft = saveWritingDraft({
      ownerId: req.user.id,
      type: 'continuation',
      projectId: project.id,
      content,
      handoff,
      outlineNodeId: outlineValidation.node?.id || null,
      completeOutlineNode,
    });
    return res.json({ ok: true, draft: mapWritingDraft(draft) });
  });

  app.delete('/wf/api/projects/:id/draft', requireAuth, (req, res) => {
    deleteWritingDraft(req.user.id, 'continuation', req.params.id);
    return res.json({ ok: true });
  });

  app.post('/wf/api/projects/:id/claim', requireAuth, (req, res) => {
    const result = claimProjectTx(req.params.id, req.user.id);
    if (!result.ok) return fail(res, result.code, result.error);
    return res.json({ ok: true });
  });

  app.post('/wf/api/projects/:id/continue', requireAuth, (req, res) => {
    const content = String(req.body?.content || '').trim();
    if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '续写内容')) return;
    const handoff = normalizeHandoff(req.body?.handoff);
    const outlineNodeId = String(req.body?.outlineNodeId || '').trim();
    const completeOutlineNode = req.body?.completeOutlineNode === true;
    if (checkMaxLength(res, handoff.progress, MAX_HANDOFF_FIELD_LENGTH, '本段推进')) return;
    if (checkMaxLength(res, handoff.openThreads, MAX_HANDOFF_FIELD_LENGTH, '未解线索')) return;
    if (checkMaxLength(res, handoff.nextSuggestion, MAX_HANDOFF_FIELD_LENGTH, '下一棒建议')) return;
    if (!content && hasHandoffContent(handoff)) {
      return fail(res, 400, '交接单需要随正文一起提交');
    }
    if (!content && (outlineNodeId || completeOutlineNode)) {
      return fail(res, 400, '大纲节点需要随正文一起提交');
    }
    const result = continueProjectTx(
      req.params.id,
      req.user.id,
      content,
      handoff,
      outlineNodeId,
      completeOutlineNode
    );
    if (!result.ok) return fail(res, result.code, result.error);
    if (result.added) {
      const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
      if (project) {
        const linkedOutline = result.outlineNodeId
          ? db.prepare('SELECT title FROM project_outline_nodes WHERE id = ?')
            .get(result.outlineNodeId)
          : null;
        const updateText = `${req.user.username} 为《${project.name}》提交了新的续写` +
          `${linkedOutline
            ? `，${result.completedOutlineNode ? '完成' : '推进'}了大纲节点“${linkedOutline.title}”`
            : ''}，接力笔已经释放。`;
        notifyProjectParticipants(
          project.id,
          req.user.id,
          updateText,
          {
            kind: 'continuation',
            title: '故事有了新段落',
            action: 'project',
          }
        );
        notifyProjectSubscribers(
          project.id,
          req.user.id,
          updateText,
          {
            kind: 'continuation',
            title: '追更作品有了新段落',
            action: 'project',
          }
        );
      }
    }
    return res.json({
      ok: true,
      addedContent: result.added,
      outlineNodeId: result.outlineNodeId,
      completedOutlineNode: result.completedOutlineNode,
    });
  });

  app.post('/wf/api/projects/:id/complete', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id, name, creator_id, status FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const can = req.user.role === 'admin' || project.creator_id === req.user.id;
    if (!can) return fail(res, 403, '仅创建者或管理员可完成项目');

    db.prepare('UPDATE projects SET status = ?, current_writer_id = NULL, updated_at = ? WHERE id = ?').run(
      'completed',
      nowIso(),
      project.id
    );
    db.prepare(
      `DELETE FROM writing_drafts
       WHERE draft_type = 'continuation' AND project_id = ?`
    ).run(project.id);
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 已将《${project.name}》标记为完结。`,
      {
        kind: 'project',
        title: '项目已经完结',
        action: 'project',
      }
    );
    notifyProjectSubscribers(
      project.id,
      req.user.id,
      `你追更的《${project.name}》已经完结。`,
      {
        kind: 'project',
        title: '追更作品已经完结',
        action: 'project',
      }
    );

    if (req.user.role === 'admin' && project.creator_id) {
      writeAudit(req.user.id, 'force_complete_project', 'project', project.id, {});
    }

    res.json({ ok: true });
  });

  app.post('/wf/api/projects/:id/reopen', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    db.prepare('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?').run('in_progress', nowIso(), project.id);
    writeAudit(req.user.id, 'reopen_project', 'project', project.id, {});
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `管理员已将《${project.name}》重新开放续写。`,
      {
        kind: 'project',
        title: '项目已重新开放',
        action: 'project',
      }
    );
    notifyProjectSubscribers(
      project.id,
      req.user.id,
      `你追更的《${project.name}》已重新开放续写。`,
      {
        kind: 'project',
        title: '追更作品重新开放',
        action: 'project',
      }
    );
    res.json({ ok: true });
  });

  app.delete('/wf/api/projects/:id', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id, creator_id FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '普通用户只能删除自己创建的项目');
    }

    const creatorId = project.creator_id;
    db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
    if (req.user.role === 'admin') {
      writeAudit(req.user.id, 'force_delete_project', 'project', project.id, {});
      if (creatorId) {
        notifyUser(creatorId, req.user.id, '管理员已删除你的流浪小说项目。', {
          kind: 'project',
          title: '项目已删除',
        });
      }
    }
    return res.json({ ok: true });
  });

  app.delete('/wf/api/continuations/:id', requireAuth, (req, res) => {
    const line = db.prepare(
      'SELECT id, project_id, author_id, outline_node_id, seq FROM continuations WHERE id = ?'
    ).get(req.params.id);
    if (!line) return fail(res, 404, '续写不存在');

    const removeLine = db.transaction(() => {
      db.prepare('DELETE FROM continuations WHERE id = ?').run(line.id);
      if (!line.outline_node_id) return;
      const remaining = Number(
        db.prepare(
          'SELECT COUNT(*) AS count FROM continuations WHERE outline_node_id = ?'
        ).get(line.outline_node_id).count || 0
      );
      if (remaining === 0) {
        db.prepare(
          `UPDATE project_outline_nodes
           SET status = CASE WHEN status = 'drafted' THEN 'writing' ELSE status END,
               updated_at = ?
           WHERE id = ? AND project_id = ?`
        ).run(nowIso(), line.outline_node_id, line.project_id);
      }
    });

    if (req.user.role === 'admin') {
      removeLine();
      writeAudit(req.user.id, 'delete_any_continuation', 'continuation', line.id, { projectId: line.project_id });
      return res.json({ ok: true });
    }

    if (line.author_id !== req.user.id) return fail(res, 403, '只能删除自己的续写');

    const latest = db.prepare('SELECT id FROM continuations WHERE project_id = ? ORDER BY seq DESC LIMIT 1').get(line.project_id);
    if (!latest || latest.id !== line.id) {
      return fail(res, 409, '该续写已被后续覆盖，不能删除');
    }

    removeLine();
    return res.json({ ok: true });
  });

  app.get('/wf/api/messages/unread-count', requireAuth, (req, res) => {
    cleanMessageData(db);
    const row = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND is_read = 0').get(req.user.id);
    res.json({ unreadCount: row.c });
  });

  app.get('/wf/api/messages', requireAuth, (req, res) => {
    cleanMessageData(db);
    res.json({ messages: getUserMessages(req.user.id) });
  });

  app.post('/wf/api/messages/:id/read', requireAuth, (req, res) => {
    const result = db.prepare(
      `UPDATE messages
       SET is_read = 1, read_at = COALESCE(read_at, ?)
       WHERE id = ? AND user_id = ?`
    ).run(nowIso(), req.params.id, req.user.id);
    if (!result.changes) return fail(res, 404, '消息不存在');
    res.json({ ok: true });
  });

  app.post('/wf/api/messages/mark-all-read', requireAuth, (req, res) => {
    db.prepare('UPDATE messages SET is_read = 1, read_at = ? WHERE user_id = ? AND is_read = 0').run(nowIso(), req.user.id);
    res.json({ ok: true });
  });

  app.get('/wf/api/admin/users', requireAdmin, (_req, res) => {
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.created_at,
                (SELECT COUNT(*) FROM projects p WHERE p.creator_id = u.id) AS project_count
         FROM users u
         ORDER BY u.created_at DESC`
      )
      .all();
    res.json({ users });
  });

  app.post('/wf/api/admin/messages', requireAdmin, (req, res) => {
    const toUserId = String(req.body?.toUserId || '');
    const content = String(req.body?.content || '').trim();
    if (!toUserId) return fail(res, 400, 'toUserId 不能为空');
    if (!content) return fail(res, 400, '消息内容不能为空');
    if (checkMaxLength(res, content, MAX_MESSAGE_LENGTH, '消息内容')) return;

    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(toUserId);
    if (!user) return fail(res, 404, '用户不存在');

    notifyUser(toUserId, req.user.id, content, {
      kind: 'system',
      title: '管理员通知',
    });

    writeAudit(req.user.id, 'send_message', 'user', toUserId, { content });
    res.json({ ok: true });
  });

  app.delete('/wf/api/admin/users/:id', requireAdmin, (req, res) => {
    const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id);
    if (!user) return fail(res, 404, '用户不存在');
    if (user.role === 'admin') return fail(res, 400, '不能删除管理员账号');

    const tx = db.transaction(() => {
      db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
      writeAudit(req.user.id, 'delete_user', 'user', user.id, {});
    });
    tx();
    res.json({ ok: true });
  });

  app.get('/wf/api/admin/projects', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.created_at, p.updated_at, p.current_writer_id, p.is_pinned, p.pinned_at,
                u.username AS creator_name, w.username AS writer_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id
         LEFT JOIN users w ON w.id = p.current_writer_id
         ORDER BY p.is_pinned DESC, p.pinned_at ASC, p.updated_at DESC`
      )
      .all();
    res.json({ projects: rows });
  });

  app.delete('/wf/api/admin/projects/:id', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, creator_id FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    const creatorId = project.creator_id;
    db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
    writeAudit(req.user.id, 'force_delete_project', 'project', project.id, {});
    if (creatorId) {
      notifyUser(creatorId, req.user.id, '管理员已强制删除你的项目。', {
        kind: 'project',
        title: '项目已删除',
      });
    }
    res.json({ ok: true });
  });

  app.post('/wf/api/admin/projects/:id/complete', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    db.prepare('UPDATE projects SET status = ?, current_writer_id = NULL, updated_at = ? WHERE id = ?').run('completed', nowIso(), project.id);
    db.prepare(
      `DELETE FROM writing_drafts
       WHERE draft_type = 'continuation' AND project_id = ?`
    ).run(project.id);
    writeAudit(req.user.id, 'force_complete_project', 'project', project.id, {});
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `管理员已将《${project.name}》标记为完结。`,
      {
        kind: 'project',
        title: '项目已经完结',
        action: 'project',
      }
    );
    notifyProjectSubscribers(
      project.id,
      req.user.id,
      `你追更的《${project.name}》已经完结。`,
      {
        kind: 'project',
        title: '追更作品已经完结',
        action: 'project',
      }
    );
    res.json({ ok: true });
  });

  app.post('/wf/api/admin/projects/:id/reopen', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    db.prepare('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?').run('in_progress', nowIso(), project.id);
    writeAudit(req.user.id, 'reopen_project', 'project', project.id, {});
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `管理员已将《${project.name}》重新开放续写。`,
      {
        kind: 'project',
        title: '项目已重新开放',
        action: 'project',
      }
    );
    notifyProjectSubscribers(
      project.id,
      req.user.id,
      `你追更的《${project.name}》已重新开放续写。`,
      {
        kind: 'project',
        title: '追更作品重新开放',
        action: 'project',
      }
    );
    res.json({ ok: true });
  });

  app.post('/wf/api/admin/projects/:id/release-writer', requireAdmin, (req, res) => {
    const project = db
      .prepare('SELECT id, name, current_writer_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (!project.current_writer_id) return fail(res, 409, '当前项目没有用户持有续写权');

    const releasedUser = db
      .prepare('SELECT id, username FROM users WHERE id = ?')
      .get(project.current_writer_id);

    db.prepare(
      'UPDATE projects SET current_writer_id = NULL, lock_version = lock_version + 1, updated_at = ? WHERE id = ?'
    ).run(nowIso(), project.id);

    writeAudit(req.user.id, 'force_release_writer', 'project', project.id, {
      releasedUserId: project.current_writer_id,
      releasedUsername: releasedUser?.username || null,
    });

    notifyUser(
      project.current_writer_id,
      req.user.id,
      '管理员已强制释放你当前持有的续写权，请重新进入项目领取。',
      {
        kind: 'project',
        title: '续写权已释放',
        projectId: project.id,
        action: 'project',
      }
    );

    res.json({ ok: true, releasedUserId: project.current_writer_id, releasedUsername: releasedUser?.username || null });
  });

  app.post('/wf/api/admin/projects/:id/pin', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, creator_id, is_pinned FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (Number(project.is_pinned) === 1) return res.json({ ok: true, pinned: true });

    db.prepare('UPDATE projects SET is_pinned = 1, pinned_at = ?, updated_at = ? WHERE id = ?')
      .run(nowIso(), nowIso(), project.id);

    writeAudit(req.user.id, 'pin_project', 'project', project.id, {});
    notifyUserByProject(project.id, req.user.id, '管理员已将你的项目置顶。');
    res.json({ ok: true, pinned: true });
  });

  app.post('/wf/api/admin/projects/:id/unpin', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, creator_id, is_pinned FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (Number(project.is_pinned) !== 1) return res.json({ ok: true, pinned: false });

    db.prepare('UPDATE projects SET is_pinned = 0, pinned_at = NULL, updated_at = ? WHERE id = ?')
      .run(nowIso(), project.id);

    writeAudit(req.user.id, 'unpin_project', 'project', project.id, {});
    notifyUserByProject(project.id, req.user.id, '管理员已取消你项目的置顶状态。');
    res.json({ ok: true, pinned: false });
  });

  app.get('/wf/api/projects/:id/export.txt', requireAdmin, (req, res) => {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.created_at, u.username AS creator_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id
         WHERE p.id = ?`
      )
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    const lines = db
      .prepare(
        `SELECT c.content, c.created_at, u.username AS author_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id
         WHERE c.project_id = ?
         ORDER BY c.seq ASC`
      )
      .all(project.id);

    const chunks = [];
    chunks.push('项目名: ' + project.name);
    chunks.push('状态: ' + project.status);
    chunks.push('创建者: ' + (project.creator_name || '已删除用户'));
    chunks.push('创建时间: ' + project.created_at);
    chunks.push('');
    chunks.push('续写内容:');
    lines.forEach((line, index) => {
      chunks.push('[' + (index + 1) + '] 作者: ' + (line.author_name || '已删除用户'));
      chunks.push('时间: ' + line.created_at);
      chunks.push('内容: ' + line.content);
      chunks.push('');
    });

    const filename = encodeURIComponent(project.name + '.txt');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + filename);
    res.send(chunks.join('\n'));
  });

  app.get('/wf/api/admin/audit-logs', requireAdmin, (_req, res) => {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200').all();
    res.json({ logs });
  });

  app.get('/wf/api/library/books', (req, res) => {
    const q = String(req.query?.q || '').trim().toLowerCase();
    const sort = String(req.query?.sort || 'az').toLowerCase();
    const orderBy = sort === 'za' ? 'UPPER(b.title) DESC' : 'UPPER(b.title) ASC';
    const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    const rows = db
      .prepare(
        `SELECT b.id, b.title, b.author, b.file_name, b.storage_key, b.mime_type, b.file_ext, b.size_bytes, b.created_at, b.updated_at,
                u.username AS uploader_name
         FROM library_books b
         LEFT JOIN users u ON u.id = b.uploaded_by
         WHERE (? = '' OR LOWER(b.title) LIKE ? ESCAPE '\\' OR LOWER(b.author) LIKE ? ESCAPE '\\')
         ORDER BY ${orderBy}, b.created_at DESC`
      )
      .all(q, like, like);

    res.json({
      books: rows.map((x) => ({
        id: x.id,
        title: x.title,
        author: x.author,
        fileName: x.file_name,
        mimeType: x.mime_type,
        fileExt: x.file_ext || '',
        sizeBytes: x.size_bytes,
        createdAt: x.created_at,
        updatedAt: x.updated_at,
        uploaderName: x.uploader_name || '管理员',
        downloadUrl: `/wf/api/library/books/${x.id}/download`,
        canDownload: Boolean(req.user),
      })),
    });
  });

  app.post('/wf/api/library/books', requireAdmin, (req, res) => {
    const title = String(req.body?.title || '').trim();
    const author = String(req.body?.author || '').trim();
    const fileNameRaw = String(req.body?.fileName || '').trim();
    const mimeType = String(req.body?.mimeType || 'application/octet-stream').trim();
    const base64Data = String(req.body?.base64Data || '').trim();
    if (!title) return fail(res, 400, '书名不能为空');
    if (checkMaxLength(res, title, MAX_BOOK_TITLE_LENGTH, '书名')) return;
    if (!author) return fail(res, 400, '作者不能为空');
    if (checkMaxLength(res, author, MAX_BOOK_AUTHOR_LENGTH, '作者')) return;
    if (!fileNameRaw) return fail(res, 400, '文件名不能为空');
    if (checkMaxLength(res, fileNameRaw, MAX_FILE_NAME_LENGTH, '文件名')) return;
    if (!base64Data) return fail(res, 400, '文件内容不能为空');
    if (!isValidBase64(base64Data)) return fail(res, 400, '文件编码错误');

    const fileName = sanitizeFileName(fileNameRaw);
    const ext = extractExt(fileName);
    const buffer = Buffer.from(base64Data, 'base64');

    if (buffer.length === 0) return fail(res, 400, '文件内容为空');
    if (buffer.length > MAX_LIBRARY_FILE_BYTES) return fail(res, 413, '单本图书最大 35MB');

    const id = uuidv4();
    const storageKey = `${id}${ext ? `.${ext}` : ''}`;
    const absPath = path.join(libraryDir, storageKey);

    try {
      fs.writeFileSync(absPath, buffer);
    } catch (error) {
      return fail(res, 500, `写入文件失败: ${String(error?.message || error)}`);
    }

    db.prepare(
      `INSERT INTO library_books
       (id, title, author, file_name, storage_key, mime_type, file_ext, size_bytes, uploaded_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, title, author, fileName, storageKey, mimeType, ext || null, buffer.length, req.user.id, nowIso(), nowIso());

    writeAudit(req.user.id, 'upload_library_book', 'library_book', id, {
      title,
      author,
      fileName,
      sizeBytes: buffer.length,
      mimeType,
    });

    res.json({ ok: true, id });
  });

  app.get('/wf/api/library/books/:id/download', requireAuth, (req, res) => {
    const book = db
      .prepare('SELECT id, file_name, storage_key FROM library_books WHERE id = ?')
      .get(req.params.id);
    if (!book) return fail(res, 404, '图书不存在');
    const absPath = path.join(libraryDir, book.storage_key);
    if (!fs.existsSync(absPath)) return fail(res, 404, '图书文件不存在');
    return res.download(absPath, book.file_name);
  });

  return app;
}

module.exports = { createApp };
