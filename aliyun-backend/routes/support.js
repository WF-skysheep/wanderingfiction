'use strict';

const { validate: isUuid } = require('uuid');
const { fail, parseInteger } = require('../wf-shared');

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.trim().replace(/\r\n?/g, '\n');
  if (text.length > max * 2 || Array.from(text).length > max ||
      /[\p{Cc}\p{Cs}]/u.test(text.replace(/[\t\n]/g, '')) || !/[^\s\p{Cf}]/u.test(text)) return '';
  return text;
}

function registerSupportRoutes(app, { db, requireAuth, requireAdmin, communityWriteLimiter }) {
  const personal = '/wf/api/support';
  const inbox = '/wf/api/admin/support';
  const missing = { status: 404, error: '找不到这条记录。' };
  const stale = { status: 409, error: '记录已更新，请重新查看。' };
  const respond = (res, result) => result.error ? fail(res, result.status, result.error) : res.json(result);
  const rowById = db.prepare('SELECT * FROM support_threads WHERE id=?');
  const entry = db.prepare('SELECT * FROM support_entries WHERE thread_id=? AND seq=?');
  const append = db.prepare('INSERT INTO support_entries (thread_id,seq,content,basis,reviewed_by,created_at) VALUES (?,?,?,?,?,?)');
  const create = db.prepare('INSERT INTO support_threads (id,owner_id,kind,status,version,updated_at) VALUES (?,?,?,\'pending\',1,?)');
  const move = db.prepare('UPDATE support_threads SET status=?, version=version+1, updated_at=? WHERE id=?');
  const fields = 't.id,t.kind,t.status,t.version,t.updated_at AS updatedAt';
  const select = 'SELECT ' + fields + ',substr(e.content,1,48) AS summary FROM support_threads t ' +
    'JOIN support_entries e ON e.thread_id=t.id AND e.seq=1 ';
  const mine = db.prepare(select + "WHERE t.owner_id=? AND t.status<>'withdrawn' ORDER BY t.updated_at DESC,t.id LIMIT 13 OFFSET ?");
  const pending = db.prepare(select + "WHERE t.status='pending' ORDER BY t.updated_at,t.id LIMIT 13 OFFSET ?");
  const answered = db.prepare(select + "WHERE t.status='answered' ORDER BY t.updated_at DESC,t.id DESC LIMIT 13 OFFSET ?");
  function list(admin) {
    return (req, res) => {
      const page = req.query.page === undefined ? 1 : parseInteger(req.query.page);
      if (!page || page < 1 || page > 1000000) return fail(res, 400, '页码无效。');
      const queue = req.query.status ?? 'pending';
      if (admin && !['pending', 'answered'].includes(queue)) return fail(res, 400, '请选择处理状态。');
      const offset = (page - 1) * 12;
      const items = admin ? (queue === 'answered' ? answered : pending).all(offset) : mine.all(req.user.id, offset);
      res.json({ items: items.slice(0, 12), hasMore: items.length > 12 });
    };
  }
  const messages = db.prepare('SELECT seq,content,basis,created_at AS createdAt FROM support_entries ' +
    'WHERE thread_id=? AND seq<? ORDER BY seq DESC LIMIT 21');
  const name = db.prepare('SELECT username FROM users WHERE id=?');
  function read(admin) {
    return (req, res) => {
      const row = rowById.get(req.params.id);
      if (!row || row.status === 'withdrawn' || (!admin && row.owner_id !== req.user.id))
        return fail(res, 404, missing.error);
      const before = req.query.before === undefined ? row.version + 1 : parseInteger(req.query.before);
      if (!before || before < 1 || before > row.version + 1) return fail(res, 400, '记录位置无效。');
      const entries = messages.all(row.id, before);
      res.json({
        id: row.id, kind: row.kind, status: row.status, version: row.version, updatedAt: row.updated_at,
        entries: entries.slice(0, 20).reverse(), hasEarlier: entries.length > 20,
        ...(admin ? { from: name.get(row.owner_id).username, own: row.owner_id === req.user.id } : {}),
      });
    };
  }
  app.get(personal, requireAuth, list(false));
  app.get(personal + '/:id', requireAuth, read(false));
  app.get(inbox, requireAdmin, list(true));
  app.get(inbox + '/:id', requireAdmin, read(true));

  // The client keeps the same id for an uncertain submission. A withdrawn
  // thread retains a receipt without its text, so a late retry cannot reopen it.
  const begin = db.transaction((owner, id, kind, content) => {
    const old = rowById.get(id);
    if (old) {
      if (old.owner_id !== owner || old.kind !== kind || entry.get(id, 1)?.content !== content) return stale;
      return { id };
    }
    const now = Date.now();
    create.run(id, owner, kind, now);
    append.run(id, 1, content, null, null, now);
    return { id };
  });
  app.post(personal, requireAuth, communityWriteLimiter, (req, res) => {
    const { id, kind } = req.body || {};
    if (typeof id !== 'string' || !isUuid(id) || !['feedback', 'report', 'appeal'].includes(kind))
      return fail(res, 400, '请检查反馈类型和编号。');
    const content = cleanText(req.body.content, 2000);
    if (!content) return fail(res, 400, '请在 2000 字以内说明情况。');
    respond(res, begin.immediate(req.user.id, id, kind, content));
  });

  // Each answer includes its grounds. Neither side can change an earlier turn
  // or answer a newer entry using a form that still shows the old one.
  const follow = db.transaction((actor, id, version, content, basis) => {
    const row = rowById.get(id);
    const staff = basis !== null;
    if (!row || row.status === 'withdrawn' || (!staff && row.owner_id !== actor)) return missing;
    if (staff && row.owner_id === actor) return { status: 403, error: '请由其他管理员处理自己的反馈。' };
    if (row.version !== version) {
      const old = entry.get(id, version + 1);
      return old && old.content === content && old.basis === basis && old.reviewed_by === (staff ? actor : null)
        ? { id } : stale;
    }
    if (row.status !== (staff ? 'pending' : 'answered')) return stale;
    const now = Math.max(Date.now(), row.updated_at + 1);
    append.run(id, version + 1, content, basis, staff ? actor : null, now);
    move.run(staff ? 'answered' : 'pending', now, id);
    return { id };
  });
  function answer(staff) {
    return (req, res) => {
      const { version } = req.body || {};
      if (!Number.isSafeInteger(version) || version < 1) return fail(res, 400, '请重新打开记录。');
      const content = cleanText(req.body.content, 2000);
      const basis = staff ? cleanText(req.body.basis, 600) : null;
      if (!content || (staff && !basis))
        return fail(res, 400, staff ? '请填写处理意见和依据。' : '请说明需要复核的地方。');
      respond(res, follow.immediate(req.user.id, req.params.id, version, content, basis));
    };
  }
  app.post(personal + '/:id/appeal', requireAuth, communityWriteLimiter, answer(false));
  app.post(inbox + '/:id/reply', requireAdmin, communityWriteLimiter, answer(true));

  const withdraw = db.transaction((owner, id) => {
    const row = rowById.get(id);
    if (!row || row.owner_id !== owner) return missing;
    if (row.status === 'withdrawn') return { ok: true };
    if (row.status !== 'pending' || row.version !== 1) return stale;
    db.prepare('DELETE FROM support_entries WHERE thread_id=?').run(id);
    db.prepare("UPDATE support_threads SET kind=NULL,status='withdrawn',updated_at=? WHERE id=?").run(Date.now(), id);
    return { ok: true };
  });
  app.post(personal + '/:id/withdraw', requireAuth, communityWriteLimiter, (req, res) => {
    if (req.body?.version !== 1) return fail(res, 400, '只能撤回尚未回复的初次提交。');
    respond(res, withdraw.immediate(req.user.id, req.params.id));
  });
}

module.exports = { registerSupportRoutes };
