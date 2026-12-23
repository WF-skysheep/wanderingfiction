'use strict';

const crypto = require('node:crypto');
const { v4: uuidv4 } = require('uuid');
const {
  buildEventDigestEmail,
  buildWeeklyLetterEmail,
} = require('./email-provider');
const {
  nowIso,
  beijingDateKey,
  beijingDateKeyFromTimestamp,
  beijingEpochMs,
} = require('./wf-shared');

function shiftDateKey(dateKey, deltaDays) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

const DIGEST_ALLOWED_KINDS = new Set(['continuation', 'comments', 'gift', 'handoff']);
const DEFAULT_SITE_URL = 'https://wanderingfiction.xyz';
const DEFAULT_API_BASE_URL = 'https://api.wanderingfiction.xyz';
const DEFAULT_BATCH_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_EVENT_COOLDOWN_MS = 2 * 60 * 60 * 1000;
const DEFAULT_SCHEDULER_INTERVAL_MS = 10 * 60 * 1000;

function resolveSiteUrl(env = process.env) {
  return String(env?.WF_PUBLIC_SITE_URL || DEFAULT_SITE_URL).trim().replace(/\/+$/, '') || DEFAULT_SITE_URL;
}

function resolveApiUrl(env = process.env) {
  return String(env?.WF_PUBLIC_API_URL || DEFAULT_API_BASE_URL).trim().replace(/\/+$/, '') || DEFAULT_API_BASE_URL;
}

function generateUnsubscribeToken() {
  return crypto.randomBytes(24).toString('hex');
}

function beijingNowParts(now = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(formatter.formatToParts(now).map((p) => [p.type, p.value]));
  return {
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday,
    hour: Number(parts.hour || 0),
  };
}

function beijingWeekKey(dateKey = beijingDateKey()) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function ensureUserEmailPreferences(db, userId) {
  if (!userId) return null;
  let row = db.prepare('SELECT * FROM user_email_preferences WHERE user_id = ?').get(userId);
  if (row) return row;
  const token = generateUnsubscribeToken();
  const t = nowIso();
  db.prepare(
    `INSERT OR IGNORE INTO user_email_preferences
       (user_id, event_digest_enabled, weekly_letter_enabled, unsubscribe_token, last_event_email_at, last_weekly_week_key, updated_at)
     VALUES (?, 1, 1, ?, NULL, '', ?)`
  ).run(userId, token, t);
  row = db.prepare('SELECT * FROM user_email_preferences WHERE user_id = ?').get(userId);
  return row || null;
}

function getEmailPreferences(db, userId) {
  const user = db.prepare('SELECT email, email_normalized FROM users WHERE id = ? AND deleted_at IS NULL').get(userId);
  if (!user) return null;
  const row = ensureUserEmailPreferences(db, userId);
  return {
    emailBound: Boolean(user.email_normalized && user.email),
    eventDigestEnabled: row ? Number(row.event_digest_enabled) === 1 : true,
    weeklyLetterEnabled: row ? Number(row.weekly_letter_enabled) === 1 : true,
    updatedAt: row?.updated_at || '',
  };
}

function updateEmailPreferences(db, userId, { eventDigestEnabled, weeklyLetterEnabled } = {}) {
  const current = ensureUserEmailPreferences(db, userId);
  if (!current) return null;
  const nextEvent = eventDigestEnabled === undefined
    ? Number(current.event_digest_enabled) === 1
    : Boolean(eventDigestEnabled);
  const nextWeekly = weeklyLetterEnabled === undefined
    ? Number(current.weekly_letter_enabled) === 1
    : Boolean(weeklyLetterEnabled);
  const t = nowIso();
  db.prepare(
    `UPDATE user_email_preferences
     SET event_digest_enabled = ?, weekly_letter_enabled = ?, updated_at = ?
     WHERE user_id = ?`
  ).run(nextEvent ? 1 : 0, nextWeekly ? 1 : 0, t, userId);
  return getEmailPreferences(db, userId);
}

function unsubscribeByToken(db, token, scope = 'all') {
  const safeToken = String(token || '').trim();
  if (!safeToken || safeToken.length < 16 || safeToken.length > 128) {
    return { ok: false, error: '退订链接无效或已过期' };
  }
  const row = db
    .prepare(
      `SELECT p.*, u.username
       FROM user_email_preferences p
       JOIN users u ON u.id = p.user_id AND u.deleted_at IS NULL
       WHERE p.unsubscribe_token = ?`
    )
    .get(safeToken);
  if (!row) return { ok: false, error: '退订链接无效或已过期' };
  const safeScope = ['events', 'weekly', 'all'].includes(scope) ? scope : 'all';
  const nextEvent = safeScope === 'events' || safeScope === 'all' ? 0 : Number(row.event_digest_enabled);
  const nextWeekly = safeScope === 'weekly' || safeScope === 'all' ? 0 : Number(row.weekly_letter_enabled);
  db.prepare(
    `UPDATE user_email_preferences
     SET event_digest_enabled = ?, weekly_letter_enabled = ?, updated_at = ?
     WHERE user_id = ?`
  ).run(nextEvent, nextWeekly, nowIso(), row.user_id);
  return {
    ok: true,
    scope: safeScope,
    username: row.username,
    eventDigestEnabled: nextEvent === 1,
    weeklyLetterEnabled: nextWeekly === 1,
  };
}

function enqueueEmailEvent(db, { userId, kind, projectId = null, targetId = '', title = '', summary = '' } = {}) {
  if (!userId || !DIGEST_ALLOWED_KINDS.has(kind) || !summary) return false;
  const user = db
    .prepare('SELECT id, email, email_normalized FROM users WHERE id = ? AND deleted_at IS NULL')
    .get(userId);
  if (!user || !user.email || !user.email_normalized) return false;
  const prefs = ensureUserEmailPreferences(db, userId);
  if (!prefs || Number(prefs.event_digest_enabled) !== 1) return false;
  db.prepare(
    `INSERT INTO email_digest_queue
       (id, user_id, kind, project_id, target_id, title, summary, created_at, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  ).run(
    uuidv4(),
    userId,
    kind,
    projectId || null,
    String(targetId || '').trim().slice(0, 120),
    String(title || '').trim().slice(0, 120),
    String(summary || '').trim().slice(0, 300),
    nowIso()
  );
  return true;
}

async function flushPendingEventDigests(
  db,
  mailProvider,
  {
    siteUrl = resolveSiteUrl(),
    apiUrl = resolveApiUrl(),
    minAgeMs = DEFAULT_BATCH_WINDOW_MS,
    cooldownMs = DEFAULT_EVENT_COOLDOWN_MS,
    force = false,
  } = {}
) {
  if (!mailProvider || !mailProvider.configured || typeof mailProvider.sendEmail !== 'function') {
    return { sentUsers: 0, sentItems: 0, skipped: 'email_disabled' };
  }
  const nowMs = Date.now();
  const pendingRows = db
    .prepare(
      `SELECT q.id, q.user_id, q.kind, q.project_id, q.target_id, q.title, q.summary, q.created_at,
              u.email, u.username,
              COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS visible_name,
              p.event_digest_enabled, p.unsubscribe_token, p.last_event_email_at
       FROM email_digest_queue q
       JOIN users u ON u.id = q.user_id AND u.deleted_at IS NULL
       LEFT JOIN creator_profiles cp ON cp.user_id = u.id
       LEFT JOIN user_email_preferences p ON p.user_id = u.id
       WHERE q.sent_at IS NULL
         AND u.email IS NOT NULL AND u.email <> ''
         AND u.email_normalized IS NOT NULL AND u.email_normalized <> ''
       ORDER BY q.created_at ASC, q.rowid ASC`
    )
    .all();

  if (!pendingRows.length) return { sentUsers: 0, sentItems: 0 };

  const byUser = new Map();
  for (const row of pendingRows) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, []);
    byUser.get(row.user_id).push(row);
  }

  let sentUsers = 0;
  let sentItems = 0;

  for (const [userId, items] of byUser.entries()) {
    const first = items[0];
    const prefs = ensureUserEmailPreferences(db, userId);
    if (!prefs || Number(prefs.event_digest_enabled) !== 1) {
      // 用户已关闭回访邮件，清理待发队列避免堆积
      const mark = nowIso();
      const ids = items.map((item) => item.id);
      const ph = ids.map(() => '?').join(', ');
      db.prepare(`UPDATE email_digest_queue SET sent_at = ? WHERE id IN (${ph})`).run(mark, ...ids);
      continue;
    }

    if (!force) {
      const oldestMs = beijingEpochMs(first.created_at);
      if (oldestMs && nowMs - oldestMs < minAgeMs) continue;
      const lastSentMs = beijingEpochMs(prefs.last_event_email_at);
      if (lastSentMs && nowMs - lastSentMs < cooldownMs) continue;
    }

    const unsubscribeUrl = `${apiUrl}/wf/api/email/unsubscribe?token=${encodeURIComponent(prefs.unsubscribe_token)}&scope=events`;
    const mail = buildEventDigestEmail({
      username: first.visible_name || first.username,
      items: items.map((item) => ({
        kind: item.kind,
        projectId: item.project_id || '',
        targetId: item.target_id || '',
        title: item.title,
        summary: item.summary,
      })),
      siteUrl,
      unsubscribeUrl,
    });

    try {
      await mailProvider.sendEmail({
        to: first.email,
        subject: mail.subject,
        text: mail.text,
        purpose: 'event_digest',
        metadata: { userId, itemCount: items.length },
      });
      const sentTime = nowIso();
      const ids = items.map((item) => item.id);
      const ph = ids.map(() => '?').join(', ');
      db.transaction(() => {
        db.prepare(`UPDATE email_digest_queue SET sent_at = ? WHERE id IN (${ph})`).run(sentTime, ...ids);
        db.prepare('UPDATE user_email_preferences SET last_event_email_at = ?, updated_at = ? WHERE user_id = ?')
          .run(sentTime, sentTime, userId);
      }).immediate();
      sentUsers += 1;
      sentItems += items.length;
    } catch (err) {
      console.error('[EMAIL DIGEST] send failed for user', userId, err?.message || err);
    }
  }

  return { sentUsers, sentItems };
}

function collectWeeklyStats(db, userId, endDateKey) {
  const startDateKey = shiftDateKey(endDateKey, -6);
  const queryStart = shiftDateKey(startDateKey, -1);
  const queryEnd = shiftDateKey(endDateKey, 2);

  let novelWords = 0;
  let novelSegments = 0;
  const contRows = db
    .prepare(
      `SELECT created_at, COALESCE(effective_chars, effective_char_count(content)) AS words
       FROM continuations
       WHERE author_id = ? AND created_at >= ? AND created_at < ?`
    )
    .all(userId, queryStart, queryEnd);
  for (const row of contRows) {
    const dk = beijingDateKeyFromTimestamp(row.created_at);
    if (dk >= startDateKey && dk <= endDateKey) {
      novelWords += Number(row.words || 0);
      novelSegments += 1;
    }
  }

  const subUpdateRows = db
    .prepare(
      `SELECT c.created_at
       FROM project_subscriptions ps
       JOIN continuations c ON c.project_id = ps.project_id
       WHERE ps.subscriber_id = ? AND COALESCE(c.author_id, '') <> ?
         AND c.created_at >= ? AND c.created_at < ?`
    )
    .all(userId, userId, queryStart, queryEnd);
  let subscribedUpdates = 0;
  for (const row of subUpdateRows) {
    const dk = beijingDateKeyFromTimestamp(row.created_at);
    if (dk >= startDateKey && dk <= endDateKey) subscribedUpdates += 1;
  }

  let practiceAttempts = 0;
  let practiceInk = 0;
  const practiceRows = db
    .prepare(
      `SELECT created_at, earned_ink
       FROM practice_attempts
       WHERE user_id = ? AND created_at >= ? AND created_at < ?`
    )
    .all(userId, queryStart, queryEnd);
  for (const row of practiceRows) {
    const dk = beijingDateKeyFromTimestamp(row.created_at);
    if (dk >= startDateKey && dk <= endDateKey) {
      practiceAttempts += 1;
      practiceInk += Number(row.earned_ink || 0);
    }
  }

  const lifeDoneRows = db
    .prepare(
      `SELECT plan_date
       FROM life_day_items
       WHERE owner_id = ? AND done_at IS NOT NULL AND plan_date >= ? AND plan_date <= ?`
    )
    .all(userId, startDateKey, endDateKey);
  const activeDaySet = new Set(lifeDoneRows.map((row) => row.plan_date));
  const lifeDoneCount = lifeDoneRows.length;

  const milestoneRows = db
    .prepare(
      `SELECT title, completed_at
       FROM life_nodes
       WHERE owner_id = ? AND kind = 'goal' AND is_ongoing = 0 AND status = 'completed'
         AND completed_at IS NOT NULL AND completed_at >= ? AND completed_at < ?`
    )
    .all(userId, queryStart, queryEnd);
  const lifeMilestones = [];
  for (const row of milestoneRows) {
    const dk = beijingDateKeyFromTimestamp(row.completed_at);
    if (dk >= startDateKey && dk <= endDateKey) lifeMilestones.push(row.title);
  }

  return {
    startDateKey,
    endDateKey,
    novelWords,
    novelSegments,
    subscribedUpdates,
    practiceAttempts,
    practiceInk,
    lifeActiveDays: activeDaySet.size,
    lifeDoneCount,
    lifeMilestones,
  };
}

function fallbackWeeklyClosingNote(stats) {
  if (stats.novelWords > 0 && stats.lifeDoneCount > 0) {
    return '既推进了纸上的故事，也顾好了手边的日常，节奏稳健。';
  }
  if (stats.novelWords > 0 || stats.practiceAttempts > 0) {
    return '落笔成行便是积累，下周也请继续保持这份从容。';
  }
  if (stats.lifeDoneCount > 0) {
    return '把每一件小事安顿好，本身就是最扎实的进度条。';
  }
  return '追更的故事又有新段落，有空时不妨回来坐坐。';
}

async function sendWeeklyLetters(
  db,
  mailProvider,
  _aiProvider,
  {
    siteUrl = resolveSiteUrl(),
    apiUrl = resolveApiUrl(),
    weekKey = '',
    force = false,
  } = {}
) {
  if (!mailProvider || !mailProvider.configured || typeof mailProvider.sendEmail !== 'function') {
    return { sentUsers: 0, skipped: 'email_disabled' };
  }
  const nowParts = beijingNowParts();
  if (!force && (nowParts.weekday !== 'Sun' || nowParts.hour < 20)) {
    return { sentUsers: 0, skipped: 'outside_window' };
  }
  const targetWeekKey = weekKey || beijingWeekKey(nowParts.dateKey);
  const candidates = db
    .prepare(
      `SELECT u.id, u.username, u.email,
              COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS visible_name
       FROM users u
       LEFT JOIN creator_profiles cp ON cp.user_id = u.id
       WHERE u.deleted_at IS NULL
         AND u.email IS NOT NULL AND u.email <> ''
         AND u.email_normalized IS NOT NULL AND u.email_normalized <> ''`
    )
    .all();

  let sentUsers = 0;
  for (const user of candidates) {
    const prefs = ensureUserEmailPreferences(db, user.id);
    if (!prefs || Number(prefs.weekly_letter_enabled) !== 1) continue;
    if (prefs.last_weekly_week_key === targetWeekKey) continue;

    const stats = collectWeeklyStats(db, user.id, nowParts.dateKey);
    const hasSignal = stats.novelWords > 0 ||
      stats.subscribedUpdates > 0 ||
      stats.practiceAttempts > 0 ||
      stats.lifeDoneCount > 0 ||
      stats.lifeMilestones.length > 0;
    if (!hasSignal) continue;

    const weekLabel = `${stats.startDateKey} ~ ${stats.endDateKey}`;
    const unsubscribeUrl = `${apiUrl}/wf/api/email/unsubscribe?token=${encodeURIComponent(prefs.unsubscribe_token)}&scope=weekly`;
    const mail = buildWeeklyLetterEmail({
      username: user.visible_name || user.username,
      weekLabel,
      stats,
      closingNote: fallbackWeeklyClosingNote(stats),
      siteUrl,
      unsubscribeUrl,
    });

    try {
      await mailProvider.sendEmail({
        to: user.email,
        subject: mail.subject,
        text: mail.text,
        purpose: 'weekly_letter',
        metadata: { userId: user.id, weekKey: targetWeekKey },
      });
      db.prepare(
        'UPDATE user_email_preferences SET last_weekly_week_key = ?, updated_at = ? WHERE user_id = ?'
      ).run(targetWeekKey, nowIso(), user.id);
      sentUsers += 1;
    } catch (err) {
      console.error('[WEEKLY LETTER] send failed for user', user.id, err?.message || err);
    }
  }
  return { sentUsers, weekKey: targetWeekKey };
}

function startDigestScheduler(db, mailProvider, aiProvider, options = {}) {
  const intervalMs = Number(options.intervalMs) > 0 ? Number(options.intervalMs) : DEFAULT_SCHEDULER_INTERVAL_MS;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await flushPendingEventDigests(db, mailProvider, options);
      await sendWeeklyLetters(db, mailProvider, aiProvider, options);
    } catch (err) {
      console.error('[EMAIL DIGEST] scheduler tick error:', err?.message || err);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return {
    stop() {
      clearInterval(timer);
    },
    tick,
  };
}

module.exports = {
  DIGEST_ALLOWED_KINDS,
  beijingWeekKey,
  ensureUserEmailPreferences,
  getEmailPreferences,
  updateEmailPreferences,
  unsubscribeByToken,
  enqueueEmailEvent,
  flushPendingEventDigests,
  sendWeeklyLetters,
  collectWeeklyStats,
  startDigestScheduler,
};
