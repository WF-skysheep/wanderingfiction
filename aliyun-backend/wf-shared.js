const bcrypt = require('bcryptjs');

const SESSION_DAYS = 14;
const MESSAGE_RETENTION_DAYS = 30;
const SESSION_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MESSAGE_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const MAX_USERNAME_LENGTH = 40;
const MAX_PASSWORD_LENGTH = 128;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('wf-nonexistent-user-timing-guard', 12);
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

function cleanMessageData(db, force = false) {
  const now = Date.now();
  if (!force && now - lastMessageCleanupAt < MESSAGE_CLEANUP_INTERVAL_MS) return;
  lastMessageCleanupAt = now;
  const threshold = formatBeijingTime(now - MESSAGE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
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
  MESSAGE_RETENTION_DAYS,
  SESSION_CLEANUP_INTERVAL_MS,
  MESSAGE_CLEANUP_INTERVAL_MS,
  MAX_USERNAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  DUMMY_PASSWORD_HASH,
  MAX_PROJECT_NAME_LENGTH,
  MAX_CONTINUATION_LENGTH,
  MAX_HANDOFF_FIELD_LENGTH,
  MAX_CONTINUATION_REVISION_NOTE_LENGTH,
  MAX_CONTINUATION_REVISIONS,
  MAX_REVISION_LINKED_REVIEWS,
  MAX_COLLABORATION_BRIEF_LENGTH,
  MAX_PROJECT_DISCUSSION_LENGTH,
  MAX_PROJECT_DISCUSSIONS,
  MAX_PROJECT_DISCUSSION_REPLY_LENGTH,
  MAX_PROJECT_DISCUSSION_REPLIES,
  MAX_PROJECT_DISCUSSION_OUTCOME_LENGTH,
  MAX_CONTINUATION_REVIEW_LENGTH,
  MAX_CONTINUATION_REVIEWS,
  MAX_RECRUITMENT_PITCH_LENGTH,
  MAX_RECRUITMENT_ROLES,
  MAX_RECRUITMENT_ROLE_LENGTH,
  MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH,
  MAX_PROJECT_TEAM_MEMBERS,
  MAX_PROJECT_TASKS,
  MAX_PROJECT_TASK_TITLE_LENGTH,
  MAX_PROJECT_TASK_DESCRIPTION_LENGTH,
  MAX_PROJECT_OUTLINE_NODES,
  MAX_PROJECT_OUTLINE_TITLE_LENGTH,
  MAX_PROJECT_OUTLINE_DESCRIPTION_LENGTH,
  MAX_CREATOR_DISPLAY_NAME_LENGTH,
  MAX_CREATOR_BIO_LENGTH,
  MAX_CREATOR_SPECIALTIES,
  MAX_CREATOR_SPECIALTY_LENGTH,
  MAX_PROJECT_FEEDBACK_LENGTH,
  MAX_PROJECT_FEEDBACK_RESPONSE_LENGTH,
  MAX_PROJECT_FEEDBACK_PER_PROJECT,
  MAX_PROJECT_FEEDBACK_PER_USER,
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
  WORLD_ENTRY_CATEGORIES,
  PROJECT_DISCUSSION_CATEGORIES,
  PROJECT_DISCUSSION_LABELS,
  PROJECT_DISCUSSION_STATUSES,
  PROJECT_DISCUSSION_STATUS_LABELS,
  CONTINUATION_REVIEW_CATEGORIES,
  CONTINUATION_REVIEW_LABELS,
  CREATOR_COLLABORATION_STATUSES,
  CREATOR_COLLABORATION_LABELS,
  PROJECT_FEEDBACK_CATEGORIES,
  PROJECT_FEEDBACK_LABELS,
  PROJECT_FEEDBACK_DISCUSSION_CATEGORIES,
  COLLABORATION_REQUEST_LABELS,
  COLLABORATION_REQUEST_STATUS_LABELS,
  PROJECT_TASK_STATUSES,
  PROJECT_TASK_STATUS_LABELS,
  PROJECT_OUTLINE_STATUSES,
  PROJECT_OUTLINE_STATUS_LABELS,
  NOTIFICATION_KINDS,
  NOTIFICATION_KIND_LABELS,
  NOTIFICATION_ACTIONS,
  NOTIFICATION_ACTION_LABELS,
  WORLD_CATEGORY_LABELS,
  CONTINUATION_REVISION_STATS,
  nowIso,
  beijingEpochMs,
  plusDays,
  beijingDateKey,
  isValidDateKey,
  isValidMonthKey,
  parseInteger,
  formatBeijingTime,
  fail,
  asyncHandler,
  isUniqueConstraintError,
  checkMaxLength,
  normalizeAssistantAnswer,
  compactTextPreview,
  normalizeHandoff,
  hasHandoffContent,
  mapContinuationHandoff,
  cleanMessageData,
  cleanExpiredSessions,
  visibleName,
  parseKeywords,
  normalizeCreatorSpecialties,
  normalizeRecruitmentRoles,
  mapWorldEntry,
  buildWorldInfoEntry,
};
