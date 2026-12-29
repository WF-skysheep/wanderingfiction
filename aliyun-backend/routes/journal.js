'use strict';

const { randomUUID } = require('node:crypto');
const { beijingDateKey, fail } = require('../wf-shared');

function validDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      day < '0001-01-01' || day > beijingDateKey()) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

function registerJournalRoutes(app, { db, requireAuth, writingWriteLimiter }) {
  const read = db.prepare(
    'SELECT title, content, version, updated_at AS updatedAt FROM journal_entries WHERE user_id=? AND day=?'
  );
  const calendar = db.prepare('SELECT day FROM journal_entries WHERE user_id=? ORDER BY day').pluck();
  const versions = db.prepare(
    'SELECT title, content, updated_at AS updatedAt FROM journal_versions WHERE user_id=? AND day=? ORDER BY updated_at DESC'
  );
  const snapshot = db.prepare(
    'INSERT INTO journal_versions(user_id,day,title,content,updated_at) VALUES(?,?,?,?,?)'
  );
  const lastSnapshot = db.prepare(
    'SELECT max(updated_at) FROM journal_versions WHERE user_id=? AND day=?'
  ).pluck();
  const prune = db.prepare(`
    DELETE FROM journal_versions WHERE user_id=? AND day=? AND updated_at NOT IN
    (SELECT updated_at FROM journal_versions WHERE user_id=? AND day=? ORDER BY updated_at DESC LIMIT 10)
  `);
  const put = db.prepare(`
    INSERT INTO journal_entries(user_id,day,title,content,version,updated_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(user_id,day) DO UPDATE SET title=excluded.title, content=excluded.content,
      version=excluded.version, updated_at=excluded.updated_at
  `);
  const remove = db.prepare('DELETE FROM journal_entries WHERE user_id=? AND day=?');
  // A new random token on each write also protects a deleted and re-created date.
  const change = db.transaction((user, day, data, deleting) => {
    const current = read.get(user, day) || null;
    if (!deleting && current && current.title === data.title && current.content === data.content) {
      return { entry: current }; // Retry after a lost response.
    }
    if (data.ifVersion !== (current?.version ?? null)) return { conflict: true, entry: current };
    if (deleting) {
      remove.run(user, day);
      return { entry: null };
    }
    const time = Math.max(Date.now(), (current?.updatedAt || 0) + 1);
    if (current && (data.manual === true || time - current.updatedAt >= 300000 ||
        current.updatedAt - (lastSnapshot.get(user, day) || 0) >= 300000)) {
      snapshot.run(user, day, current.title, current.content, current.updatedAt);
      prune.run(user, day, user, day);
    }
    put.run(user, day, data.title, data.content, randomUUID(), time);
    return { entry: read.get(user, day) };
  });

  app.get('/wf/api/journal', requireAuth, (req, res) => {
    const today = beijingDateKey();
    const date = req.query.date === undefined ? today : req.query.date;
    if (!validDay(date)) return fail(res, 400, '请选择今天或更早的有效日期');
    res.json({ today, date, days: calendar.all(req.user.id), entry: read.get(req.user.id, date) || null });
  });

  app.get('/wf/api/journal/:day/versions', requireAuth, (req, res) => {
    if (!validDay(req.params.day)) return fail(res, 400, '日期无效');
    res.json({ versions: versions.all(req.user.id, req.params.day) });
  });

  function write(req, res) {
    const deleting = req.method === 'DELETE';
    const day = req.params.day;
    if (!validDay(day)) return fail(res, 400, '请选择今天或更早的有效日期');
    const { title, content, ifVersion } = req.body || {};
    if (!(ifVersion === null && !deleting) && (typeof ifVersion !== 'string' || !ifVersion)) {
      return fail(res, 400, '请先读取当天的日记');
    }
    if (!deleting && (typeof title !== 'string' || typeof content !== 'string' ||
        title.length > 180 || content.length > 100000 || /[\r\n\0]/.test(title) || content.includes('\0') ||
        (!title.trim() && !content.trim()))) {
      return fail(res, 400, '请填写标题或正文，标题最多 180 字，正文最多 10 万字');
    }
    const result = change.immediate(req.user.id, day, req.body, deleting);
    if (result.conflict) {
      return res.status(409).json({ code: 'JOURNAL_CHANGED', error: '这天的日记已在别处更新', entry: result.entry });
    }
    res.json(result);
  }
  app.put('/wf/api/journal/:day', requireAuth, writingWriteLimiter, write);
  app.delete('/wf/api/journal/:day', requireAuth, writingWriteLimiter, write);
}

module.exports = { registerJournalRoutes };
