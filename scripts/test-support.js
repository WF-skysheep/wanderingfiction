'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const Database = require('better-sqlite3');
const { runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');

test('反馈与申诉 · 仅本人和管理员可见，撤回、答复与复核都按版本处理', async t => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  const server = createApp({
    db, aiProvider: { name: 'test' }, requireRegisterEmail: false, requireEmailBinding: true,
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/wf/api/';
  async function send(path, cookie, data, expected = 200, headers = {}) {
    const res = await fetch(base + path, {
      method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
      headers: { ...(cookie && { cookie }), ...(data && { 'Content-Type': 'application/json' }), ...headers },
    });
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.status, expected, path);
    if (path === 'auth/login') return res.headers.get('set-cookie').split(';')[0];
    return res.json();
  }
  async function account(username, role) {
    const input = { username, password: randomUUID() };
    await send('auth/register', null, input);
    if (role) db.prepare('UPDATE users SET email_normalized=?,role=? WHERE username=?')
      .run(username + '@example.invalid', role, username);
    return send('auth/login', null, input);
  }
  const owner = await account('first_writer', 'user');
  const other = await account('next_writer', 'user');
  const admin = await account('reviewer', 'admin');
  const unbound = await account('unverified');
  const inbox = 'admin/support';
  const content = '《旧票》下的评论里，出现了私人信息。';
  const report = { id: randomUUID(), kind: 'report', content };
  const url = 'support/' + report.id;
  const staff = 'admin/' + url;
  const reply = { version: 1, content: '请提供评论时间。', basis: '同名作品较多，需核对原文。' };
  const appeal = { version: 2, content: '是昨日的第二条，请复核。' };
  const post = (path, user, body, status) => send(path, user, body, status);
  const get = (path, user, status) => send(path, user, null, status);
  for (const [actor, status] of [[null, 401], [unbound, 403]]) {
    await get('support', actor, status);
    await post('support', actor, report, status);
  }
  await send('support', owner, report, 409, { 'X-WF-Account': 'changed' });
  await get('support?page=1&page=2', owner, 400);
  await get(inbox + '?status=withdrawn', admin, 400);
  for (const change of [{ content: '\u200b' }, { content: '。'.repeat(2001) }, { content: 'a\0b' },
    { content: ['x'] }, { kind: 'reply' }, { id: 'none' }]) {
    await post('support', owner, { ...report, ...change }, 400);
  }
  const countNotices = () => db.prepare('SELECT COUNT(*) FROM messages').pluck().get();
  const notices = countNotices();
  const self = { id: randomUUID(), kind: 'appeal', content: '请复核我的处理' };
  await post('support', admin, self);
  assert.equal((await get(inbox + '/' + self.id, admin)).own, true);
  await post(inbox + '/' + self.id + '/reply', admin, reply, 403);
  await post('support/' + self.id + '/withdraw', admin, { version: 1 });
  await get(inbox + '/' + self.id, admin, 404);
  await post('support', owner, report);
  await post('support', owner, report);
  await post('support', owner, { ...report, content: '覆盖' }, 409);
  await post('support', other, report, 409);
  assert.equal((await get('support', owner)).items.length, 1);
  assert.equal((await get('support', other)).items.length, 0);
  assert.equal((await get('support', admin)).items.length, 0);
  assert.equal((await get(inbox, admin)).items.length, 1);
  assert.equal((await get(staff, admin)).from, 'first_writer');
  for (const path of [inbox, staff]) await get(path, other, 403);
  await get(url, other, 404);
  await post(url + '/withdraw', other, { version: 1 }, 404);
  await post(staff + '/reply', owner, reply, 403);
  await post(url + '/appeal', owner, { ...appeal, version: 1 }, 409);
  await post(staff + '/reply', admin, { ...reply, basis: '  ' }, 400);
  await post(staff + '/reply', admin, { ...reply, content: '' }, 400);
  await post(staff + '/reply', admin, reply);
  await post(staff + '/reply', admin, reply);
  await post(staff + '/reply', admin, { ...reply, content: '替换回复' }, 409);
  await post(url + '/withdraw', owner, { version: 1 }, 409);
  assert.equal((await get(inbox, admin)).items.length, 0);
  assert.equal((await get(inbox + '?status=answered', admin)).items.length, 1);
  const answered = await get(url, owner);
  assert.equal(answered.entries[1].basis, reply.basis);
  assert.doesNotMatch(JSON.stringify(answered), /reviewer|email|first_writer|reviewed_by|owner_id/);
  await post(url + '/appeal', other, appeal, 404);
  await post(url + '/appeal', owner, appeal);
  await post(url + '/appeal', owner, appeal);
  await post(staff + '/reply', admin, { ...reply, content: '迟到的回复' }, 409);
  runMigrations(db);
  assert.equal((await get(staff, admin)).version, 3);
  assert.equal((await get(inbox, admin)).items[0].status, 'pending');
  for (let version = 3; version < 23; version += 2) {
    await post(staff + '/reply', admin, { ...reply, version });
    await post(url + '/appeal', owner, { ...appeal, version: version + 1 });
  }
  const thread = await get(url, owner);
  assert.equal(thread.hasEarlier, true);
  assert.equal(thread.entries.length, 20);
  const start = await get(url + '?before=' + thread.entries[0].seq, owner);
  assert.deepEqual(start.entries.map(note => note.content), [content, reply.content, appeal.content]);
  assert.equal(start.hasEarlier, false);
  await get(staff + '?before=0', admin, 400);
  const temporary = { ...report, id: randomUUID(), content: '专用临时反馈' };
  const path = 'support/' + temporary.id;
  await post('support', other, temporary);
  await post(path + '/withdraw', other, { version: 1 });
  await post(path + '/withdraw', other, { version: 1 });
  await get('admin/' + path, admin, 404);
  await get(path, other, 404);
  assert.equal(db.prepare('SELECT COUNT(*) FROM support_entries WHERE thread_id=?').pluck().get(temporary.id), 0);
  await post('admin/' + path + '/reply', admin, reply, 404);
  await post('support', other, temporary, 409);
  // Each rapid reply advances this thread's timestamp by at least 1 ms.
  // Start the later page of fixtures strictly after that logical timestamp.
  const previous = db.prepare('SELECT updated_at FROM support_threads WHERE id=?').pluck().get(report.id);
  while (Date.now() <= previous) await new Promise(resolve => setTimeout(resolve, previous - Date.now() + 1));
  for (let i = 0; i < 13; i++) await post('support', other, { id: randomUUID(), kind: 'feedback', content: '翻页' + i });
  assert.equal((await get('support', other)).hasMore, true);
  assert.equal((await get('support?page=2', other)).items.length, 1);
  assert.equal((await get(inbox, admin)).items[0].id, report.id);
  assert.equal(countNotices(), notices);
  assert.equal(db.prepare('SELECT COUNT(*) FROM project_feedback').pluck().get(), 0);
  db.prepare("DELETE FROM users WHERE username IN ('first_writer','next_writer','reviewer')").run();
  assert.equal(db.prepare('SELECT COUNT(*) FROM support_threads').pluck().get(), 0);
  assert.equal(db.prepare('SELECT COUNT(*) FROM support_entries').pluck().get(), 0);
  assert.deepEqual(db.pragma('foreign_key_check'), []);
});
