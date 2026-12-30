'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { createApp } = require('../aliyun-backend/wf-app');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { MAX_MESSAGE_LENGTH, plusDays } = require('../aliyun-backend/wf-shared');

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-admin-dashboard-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  let server;
  try {
    runMigrations(db);
    const day = offset => plusDays(offset).slice(0, 10);
    const today = day(0);
    const password = randomUUID();
    const hash = bcrypt.hashSync(password, 4);
    const addUser = db.prepare(`INSERT INTO users (id,username,password_hash,role,created_at,deleted_at)
      VALUES (@name,@name,@hash,@role,@created,@deleted)`);
    function seed(name, role, offset, deleted = null) {
      addUser.run({ name, role, hash, created: plusDays(offset), deleted });
    }
    seed('publisher', 'admin', -32);
    seed('editor', 'admin', -4);
    seed('reviewer', 'admin', -2);
    seed('reader', 'user', 0);
    seed('closed', 'user', 0, plusDays(0));
    db.exec(`
      INSERT INTO projects(id,name,creator_id,created_at,updated_at) VALUES ('p','Story','reader','2025','2025');
      INSERT INTO continuations(id,project_id,author_id,content,seq,created_at)
        VALUES ('l1','p','reader','Opening',1,'2025'),('l2','p','editor','Continuation',2,'2025');
      INSERT INTO support_threads VALUES ('open','reader','feedback','pending',1,1),
        ('done','reader','appeal','answered',2,2),('gone','reader',NULL,'withdrawn',1,3);
    `);
    db.prepare('INSERT INTO site_traffic(day,views,active) VALUES(?,7,2)').run(day(-2));
    db.prepare("INSERT INTO active_web_accounts(day,user_id) VALUES(?,'reader')").run(day(-2));
    runMigrations(db);
    const app = createApp({ db, siteRoot: dir, requireEmailBinding: false, aiProvider: { name: 'test' } });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
    const base = 'http://127.0.0.1:' + server.address().port + '/wf/api';
    const cookies = new Map();
    for (const label of ['publisher', 'editor', 'reviewer', 'reader', 'another-device']) {
      const username = label === 'another-device' ? 'reader' : label;
      const r = await fetch(base + '/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
      });
      assert.equal(r.status, 200);
      cookies.set(label, r.headers.get('set-cookie').split(';')[0]);
    }
    async function request(url, actor, body, status = 200, method = body ? 'POST' : 'GET') {
      const r = await fetch(base + url, {
        method, headers: { ...(actor ? { Cookie: cookies.get(actor) } : {}), 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(r.status, status, method + ' ' + url + ' as ' + actor);
      assert.equal(r.headers.get('cache-control'), 'no-store');
      return r.json();
    }

    const dashboard = '/admin/dashboard';
    const broadcasts = '/admin/broadcasts';
    const visit = actor => request('/site/visit', actor, { pageView: true });
    const read = () => request(dashboard, 'publisher');
    const history = () => request(broadcasts, 'publisher');
    const send = (actor, data, status = 200) => request(broadcasts, actor, data, status);
    const remove = (id, status = 200) => request(broadcasts + '/' + id, 'publisher', null, status, 'DELETE');
    const item = {
      id: randomUUID(), title: '来写一段', body: '新的故事\n欢迎接力。', banner: true, inbox: true,
      expectedUsers: 4, expectedBanner: null,
    };
    for (const [actor, status] of [[null, 401], ['reader', 403]]) {
      await request(dashboard, actor, null, status);
      await request(broadcasts, actor, null, status);
      await send(actor, item, status);
      await request(broadcasts + '/' + item.id, actor, null, status, 'DELETE');
    }
    await request('/site/visit', null, { pageView: 'true' }, 400);
    const initial = await read();
    const { projects, lines, pending, users, admins, start } = initial;
    assert.deepEqual({ projects, lines, pending, users, admins, start },
      { projects: 1, lines: 2, pending: 1, users: 4, admins: 3, start: day(-2) });
    assert.equal(initial.days.length, 30);
    assert.deepEqual(initial.days.map(x => x.day), Array.from({ length: 30 }, (_, i) => day(i - 29)));
    assert.deepEqual(initial.days.at(-5), { day: day(-4), joined: 1, active: null, views: null });
    assert.deepEqual(initial.days.at(-3), { day: day(-2), joined: 1, active: 2, views: 7 });
    assert.deepEqual(initial.days.at(-2), { day: day(-1), joined: 0, active: 0, views: 0 });
    assert.deepEqual(initial.days.at(-1), { day: today, joined: 1, active: 0, views: 0 });
    // Page views count reloads and guests. Active members deduplicate across sessions and devices.
    for (const actor of [null, null, 'reader', 'reader', 'another-device', 'editor']) {
      assert.deepEqual(await visit(actor), { banner: null });
    }
    const after = await read();
    assert.deepEqual(after.days.at(-1), { day: today, joined: 1, active: 2, views: 6 });
    assert.deepEqual(after.days.at(-3), initial.days.at(-3));
    assert.deepEqual(db.prepare('SELECT * FROM active_web_accounts ORDER BY user_id').all(), [
      { day: today, user_id: 'editor' }, { day: today, user_id: 'reader' },
    ]);
    assert.deepEqual(await history(), { items: [], users: 4, banner: null });

    // Invalid requests consume the per-admin send budget, without affecting a different publisher.
    for (const bad of [{ id: 'invalid' }, { title: ' ' }, { title: 'a\nb' }, { body: 'x'.repeat(MAX_MESSAGE_LENGTH + 1) },
      { banner: false, inbox: false }, { inbox: 1 }]) {
      await send('reviewer', { ...item, ...bad }, 400);
    }
    await send('reviewer', item, 429);
    assert.equal((await history()).items.length, 0);
    const deliveries = db.prepare('SELECT user_id,kind,title,content FROM messages WHERE title=? ORDER BY user_id');
    const audit = db.prepare(`SELECT action,admin_id,target_id,details FROM audit_logs WHERE target_type='broadcast' ORDER BY rowid`);
    // A late registration invalidates the preview and must not partially replace a banner or send any messages.
    seed('newcomer', 'user', 0);
    await send('publisher', item, 409);
    assert.deepEqual(deliveries.all(item.title), []);
    assert.deepEqual(audit.all(), []);
    const first = { ...item, expectedUsers: 5 };
    const attempts = await Promise.all([send('publisher', first), send('publisher', first)]);
    assert.deepEqual(attempts, [{ ok: true, sent: 5 }, { ok: true, sent: 5 }]);
    const recipients = ['editor', 'newcomer', 'publisher', 'reader', 'reviewer'];
    assert.deepEqual(deliveries.all(first.title), recipients.map(user_id => ({
      user_id, kind: 'system', title: first.title, content: first.body,
    })));
    const published = await history();
    assert.equal(published.items.length, 1);
    assert.equal(published.items[0].username, 'publisher');
    assert.equal(published.items[0].sent, 5);
    const banner = { id: first.id, created_at: published.items[0].created_at, title: first.title, body: first.body };
    assert.deepEqual(published.banner, banner);
    assert.deepEqual((await read()).banner, banner);
    assert.deepEqual(await visit(null), { banner });
    assert.deepEqual(await visit('reader'), { banner });
    await send('editor', first, 409);
    await send('publisher', { ...first, body: '不同内容' }, 409);
    const second = { ...first, id: randomUUID(), title: '新公告', inbox: false };
    await send('editor', second, 409);
    assert.deepEqual((await history()).banner, banner);
    assert.equal(audit.all().length, 1);
    assert.deepEqual(await send('editor', { ...second, expectedBanner: first.id }), { ok: true, sent: 0 });
    assert.deepEqual(deliveries.all(second.title), []);
    await remove(first.id, 409);
    // A late replay acknowledges the original result without bringing an old banner back.
    assert.deepEqual(await send('publisher', first), { ok: true, sent: 5 });
    assert.equal((await visit(null)).banner.id, second.id);
    const inboxOnly = { ...first, id: randomUUID(), title: '仅站内消息', banner: false };
    assert.deepEqual(await send('editor', inboxOnly), { ok: true, sent: 5 });
    assert.equal((await read()).banner.id, second.id);
    await remove(inboxOnly.id, 409);
    assert.deepEqual(await remove(second.id), { ok: true });
    await remove(second.id, 409);
    assert.deepEqual(await visit(null), { banner: null });
    const final = await history();
    assert.equal(final.banner, null);
    assert.deepEqual(final.items.map(x => [x.id, !!x.removed_at, x.sent]), [
      [inboxOnly.id, false, 5], [second.id, true, 0], [first.id, true, 5],
    ]);
    const inbox = (await request('/messages', 'reader')).messages;
    assert.deepEqual(inbox.map(m => m.title).sort(), [inboxOnly.title, first.title].sort());
    assert.equal(deliveries.all(first.title).length, 5);
    assert.equal(deliveries.all(inboxOnly.title).length, 5);
    const logs = audit.all();
    assert.deepEqual(logs.map(log => [log.action, log.admin_id, log.target_id]), [
      ['publish_broadcast', 'publisher', first.id],
      ['publish_broadcast', 'editor', second.id],
      ['publish_broadcast', 'editor', inboxOnly.id],
      ['unpublish_banner', 'publisher', second.id],
    ]);
    assert.equal(JSON.parse(logs[1].details).replaced, first.id);
    const archive = db.prepare(`INSERT INTO admin_broadcasts(id,title,body,banner,sent,created_at)
      VALUES (?,'历史','已发送',0,1,?)`);
    for (let i = 0; i < 31; i++) archive.run('history-' + i, plusDays(0));
    const recent = (await history()).items;
    assert.equal(recent.length, 30);
    assert.equal(recent[0].id, 'history-30');
    assert.equal(recent.at(-1).id, 'history-1');
    db.exec("UPDATE users SET role='user' WHERE id='publisher'");
    await request(dashboard, 'publisher', null, 403);
    await send('publisher', item, 403);
    assert.deepEqual(db.pragma('foreign_key_check'), []);
    console.log('Admin dashboard, visits and broadcasts passed.');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
