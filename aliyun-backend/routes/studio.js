'use strict';

const { randomUUID } = require('node:crypto');
const { fail } = require('../wf-shared');
const { pick } = require('../../studio-archive');

const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
function registerStudioRoutes(app, { db, requireAuth, writingWriteLimiter }) {
  const path = '/wf/api/studio';
  const list = db.prepare(`SELECT id,kind,title,words,chapters,version,updated_at AS updatedAt
    FROM studio_works WHERE user_id=? ORDER BY updated_at DESC`);
  const read = db.prepare('SELECT draft,version,updated_at AS updatedAt FROM studio_works WHERE user_id=? AND id=?');
  const history = db.prepare('SELECT at,label FROM studio_versions WHERE user_id=? AND id=? ORDER BY at DESC');
  const snapshot = db.prepare('SELECT draft FROM studio_versions WHERE user_id=? AND id=? AND at=?').pluck();
  const remember = db.prepare('INSERT INTO studio_versions(user_id,id,at,label,draft) VALUES(?,?,?,?,?)');
  const prune = db.prepare(`DELETE FROM studio_versions WHERE user_id=? AND id=? AND at NOT IN
    (SELECT at FROM studio_versions WHERE user_id=? AND id=? ORDER BY at DESC LIMIT 10)`);
  const put = db.prepare(`INSERT INTO studio_works(user_id,id,kind,title,words,chapters,draft,version,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET title=excluded.title, words=excluded.words,
    chapters=excluded.chapters, draft=excluded.draft, version=excluded.version, updated_at=excluded.updated_at`);
  const remove = db.prepare('DELETE FROM studio_works WHERE user_id=? AND id=?');
  const markRemoved = db.prepare('INSERT INTO studio_removed(user_id,id) VALUES(?,?)');
  const removed = db.prepare('SELECT 1 FROM studio_removed WHERE user_id=? AND id=?');

  app.get(path, requireAuth, (req, res) => res.json({ works: list.all(req.user.id) }));
  app.get(path + '/:id', requireAuth, (req, res) => {
    const row = read.get(req.user.id, req.params.id);
    res.json({ entry: row ? { ...row, draft: JSON.parse(row.draft) } : null });
  });
  app.get(path + '/:id/versions', requireAuth, (req, res) => {
    res.json({ versions: history.all(req.user.id, req.params.id) });
  });
  app.get(path + '/:id/versions/:at', requireAuth, (req, res) => {
    const draft = snapshot.get(req.user.id, req.params.id, req.params.at);
    res.json({ draft: draft ? JSON.parse(draft) : null });
  });

  const change = db.transaction((user, id, expected, draft, label) => {
    const current = read.get(user, id);
    const json = draft && JSON.stringify(draft);
    // The device may be retrying an upload whose response was lost.
    if (current && current.draft === json) {
      if (label && current.version === expected && history.get(user, id)?.at !== current.updatedAt) {
        remember.run(user, id, current.updatedAt, label, json);
        prune.run(user, id, user, id);
      }
      return { version: current.version, updatedAt: current.updatedAt };
    }
    if ((current?.version ?? null) !== expected || (!current && removed.get(user, id))) return null;
    if (!draft) {
      remove.run(user, id);
      markRemoved.run(user, id);
      return { deleted: true };
    }
    if (current && JSON.parse(current.draft).kind !== draft.kind) return null;
    const version = randomUUID(), time = Math.max(Date.now(), (current?.updatedAt || 0) + 1);
    const title = draft.title.trim() || (draft.kind === 'note' ? '未命名灵感' : '未命名稿件');
    const words = draft.pages.reduce((total, page) => total + page.words, 0);
    put.run(user, id, draft.kind, title, words, draft.pages.length, json, version, time);
    if (label || !current || time - (history.get(user, id)?.at || 0) >= 600000) {
      remember.run(user, id, time, label || (current ? '自动保存' : '初稿'), json);
      prune.run(user, id, user, id);
    }
    return { version, updatedAt: time };
  });
  function write(req, res) {
    const { ifVersion, label = '' } = req.body || {};
    const deleting = req.method === 'DELETE';
    if (!uuid(req.params.id) || !(uuid(ifVersion) || (!deleting && ifVersion === null))) {
      return fail(res, 400, '请先读取稿件的当前版本');
    }
    let draft = null;
    if (!deleting) {
      try { draft = pick(req.body.draft, true); } catch { return fail(res, 400, '稿件格式无效'); }
      if (!['book', 'note'].includes(draft.kind) || typeof label !== 'string' || label.length > 120) {
        return fail(res, 400, '稿件类型或版本名无效');
      }
    }
    const result = change.immediate(req.user.id, req.params.id, ifVersion, draft, label);
    if (!result) return res.status(409).json({ code: 'STUDIO_CHANGED', error: '稿件已在另一台设备修改或删除' });
    res.json(result);
  }
  app.put(path + '/:id', requireAuth, writingWriteLimiter, write);
  app.delete(path + '/:id', requireAuth, writingWriteLimiter, write);
}

module.exports = { registerStudioRoutes };
