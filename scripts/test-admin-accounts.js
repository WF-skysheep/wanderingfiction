'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { runMigrations } = require('../aliyun-backend/db');
const { nowIso } = require('../aliyun-backend/wf-shared');
const { createApp } = require('../aliyun-backend/wf-app');

async function setup(t, provider = {}) {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  const server = createApp({
    db, aiProvider: { name: 'test', ...provider }, requireEmailBinding: true,
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/wf/api/';
  async function request(cookie, url, body, status = 200, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + url, {
      method, body: body ? JSON.stringify(body) : undefined,
      headers: { ...(cookie && { cookie }), ...(body && { 'Content-Type': 'application/json' }) },
    });
    const value = await response.json();
    assert.equal(response.status, status, method + ' ' + url + ' ' + (value.error || ''));
    if (url === 'auth/login') value.cookie = response.headers.get('set-cookie').split(';')[0];
    return value;
  }
  const login = user => request(null, 'auth/login', { username: user.username, password: user.password });
  async function account(username, role) {
    const user = { id: randomUUID(), username, password: randomUUID() };
    const hash = await bcrypt.hash(user.password, 4);
    db.prepare(`INSERT INTO users(id,username,password_hash,role,email_normalized,created_at)
      VALUES(?,?,?,?,?,?)`).run(user.id, username, hash, role, username + '@example.invalid', nowIso());
    user.cookie = (await login(user)).cookie;
    return user;
  }
  const admin = await account('site_owner', 'admin');
  const user = await account('writer', 'user');
  const staff = (url, data, status) => request(admin.cookie, url, data, status);
  const api = (url, data, status, method) => request(user.cookie, url, data, status, method);
  const users = 'admin/users/';
  const endpoint = users + user.id + '/';
  const details = async () => (await staff('admin/users?q=writer')).users[0];
  return { db, admin, user, account, login, request, staff, api, details, users, endpoint };
}

test('账号管理 · 禁言与封禁对既有及新会话生效，释放占用，仍可撤回授权和申诉', async t => {
  const { db, admin, user, login, request, staff, api, details, users, endpoint } = await setup(t);
  const decision = { reason: '接力区广告', kind: 'mute', hours: 48 };
  const restrict = (body, status) => staff(endpoint + 'restriction', { ...decision, ...body }, status);
  await request(null, endpoint + 'restriction', decision, 401);
  await api(endpoint + 'restriction', decision, 403);
  await staff(users + admin.id + '/restriction', decision, 403);
  for (const invalid of [{ reason: '  ' }, { reason: '\u200b' }, { reason: 'x'.repeat(301) }, { kind: 'other' },
    { hours: false }, { hours: '0' }, { hours: undefined }, { hours: 1.1 }, { hours: -1 }, { hours: 8761 }])
    await restrict(invalid, 400);
  await restrict({ hours: 0 }, 409);
  const { projectId } = await api('projects', { name: '风', openingMode: 'manual', openingText: '北风来过' });
  const story = 'projects/' + projectId;
  await api(story + '/claim', {});
  await api(story + '/draft', { content: '私稿' });
  const before = Date.now();
  assert.equal((await restrict({})).released, 1);
  runMigrations(db);
  assert.equal(db.prepare('SELECT current_writer_id FROM projects WHERE id=?').pluck().get(projectId), null);
  const status = await details();
  assert.equal(status.mute.reason, decision.reason);
  assert.deepEqual((await staff('admin/users?scope=mute')).users.map(x=>x.id), [user.id]);
  assert.equal((await staff('admin/users?scope=ban')).users.length, 0);
  await staff('admin/users?scope=private',null,400);
  assert.ok(status.mute.until >= before + 48 * 3600000);
  assert.deepEqual((await api('auth/me')).mute, status.mute);
  assert.deepEqual((await login(user)).mute, status.mute);
  assert.equal((await api(story + '/draft')).draft.content, '私稿');
  for (const url of ['projects', 'PROJECTS/', story + '/claim', story + '/start-writing', story + '/continue',
    story + '/collaboration/recruitment', story + '/continuations/line/comments',
    story + '/continuations/line/revisions', story + '/boost', 'community/profile',
    'community/creators/x/follow', 'continuations/x/gifts', 'things/x/publish'])
    assert.equal((await api(url, {}, 403)).code, 'ACCOUNT_MUTED');
  await api(story + '/public-reading', { approve: true }, 403);
  await api(story + '/public-reading', { approve: false });
  await api('writing-drafts/opening', { title: '我的开篇', content: '私人草稿' });
  await api('journal/2020-01-01', { ifVersion: null, title: '', content: '私人日记' }, 200, 'PUT');
  await api('ink/perks/equip', { type: 'theme', key: 'paper' });
  await api('studio');
  await api('support', { id: randomUUID(), kind: 'appeal', content: '请核查' });
  await restrict({ hours: 0 });
  await api(story + '/claim', {});
  assert.equal((await restrict({ kind: 'ban', hours: null })).released, 1);
  const profile = await api('auth/me?overview=1');
  assert.deepEqual(profile.ban, { reason: decision.reason, until: null });
  assert.equal(profile.overview, undefined);
  assert.equal(profile.inkBalance, undefined);
  for (const url of ['messages', 'projects', 'studio', 'journal', 'writing-drafts/opening'])
    assert.equal((await api(url, null, 403)).code, 'ACCOUNT_BANNED');
  assert.equal((await api('projects', {}, 403)).code, 'ACCOUNT_BANNED');
  const session = await login(user);
  assert.deepEqual(session.ban, profile.ban);
  await request(session.cookie, 'projects', null, 403);
  await request(session.cookie, 'support', { id: randomUUID(), kind: 'appeal', content: '请核查限制' });
  await request(session.cookie, 'auth/logout', {});
  await request(session.cookie, 'projects', null, 401);
  await restrict({ kind: 'ban', hours: 0 });
  assert.equal((await api('auth/me')).ban, null);
  await restrict({ kind: 'ban', hours: 1 });
  db.prepare('UPDATE account_restrictions SET applied_at=1,until_ms=2 WHERE user_id=?').run(user.id);
  assert.equal((await api('auth/me')).ban, null);
  await api('projects');
  assert.deepEqual((await staff('admin/audit-logs')).logs.map(row => row.action),
    ['ban_user', 'unban_user', 'ban_user', 'unmute_user', 'mute_user']);
});

test('账号管理 · 任免要求原生权限和操作者密码，受任管理员不能自我提权或撤换他人', async t => {
  const { admin, user, login, request, staff, api, details, users, endpoint, account } = await setup(t);
  const peer = await account('operator', 'admin');
  const candidate = await account('next_member', 'user');
  const grant = { reason: '协助处理举报', password: admin.password, role: 'admin' };
  const revoke = { ...grant, role: 'user' };
  assert.equal((await staff('auth/me')).canManageRoles, true);
  await staff(users + admin.id + '/role', revoke, 403);
  await staff(users + peer.id + '/role', revoke, 403);
  await api(endpoint + 'role', grant, 403);
  await staff(endpoint + 'role', { ...grant, password: user.password }, 403);
  await staff(endpoint + 'role', { ...grant, password: '' }, 400);
  await staff(endpoint + 'role', { ...grant, role: 'owner' }, 400);
  const ban = { kind: 'ban', hours: null, reason: '重复广告' };
  await staff(endpoint + 'restriction', ban);
  await staff(endpoint + 'role', grant, 409);
  await staff(endpoint + 'restriction', { ...ban, hours: 0 });
  await staff(endpoint + 'role', grant);
  assert.equal((await details()).delegated, true);
  await api('admin/users', null, 401);
  const session = await login(user);
  assert.equal(session.user.role, 'admin');
  assert.equal(session.canManageRoles, false);
  await request(session.cookie, 'admin/users');
  for (const [target, role] of [[candidate.id, 'admin'], [admin.id, 'user']])
    await request(session.cookie, users + target + '/role', { ...grant, role, password: user.password }, 403);
  await staff(endpoint + 'role', revoke);
  await request(session.cookie, 'admin/users', null, 401);
  const regular = await login(user);
  assert.equal(regular.user.role, 'user');
  assert.equal((await details()).delegated, false);
  await request(regular.cookie, 'admin/users', null, 403);
  const audit = (await staff('admin/audit-logs')).logs;
  assert.equal(audit[0].action, 'revoke_admin');
  assert.equal(audit[1].action, 'grant_admin');
  assert.equal(JSON.stringify(audit).includes(admin.password), false);
});

test('账号管理 · 墨滴余额并发校验，账本和审计一致且不可为负', async t => {
  const { admin, db, user, staff, api, details, users, endpoint } = await setup(t);
  const change = { delta: 20, expectedBalance: 0, reason: '活动奖励' };
  const url = endpoint + 'ink';
  await api(url, change, 403);
  await staff(users + admin.id + '/ink', change, 403);
  for (const delta of ['1', 0, -1, 0.5, 100001]) await staff(url, { ...change, delta }, 400);
  assert.equal((await details()).inkBalance, 0);
  assert.equal((await staff(url, change)).inkBalance, 20);
  await staff(url, change, 409);
  await staff(url, { ...change, expectedBalance: 20, delta: -21 }, 400);
  await staff(url, { ...change, expectedBalance: 20, delta: -9, reason: '对账' });
  assert.equal((await details()).inkBalance, 11);
  assert.equal((await api('auth/me')).inkBalance, 11);
  const items = (await api('ink/ledger')).items;
  assert.deepEqual(items.map(row => [row.delta, row.balanceAfter, row.kind, row.note]),
    [[-9, 11, 'admin_adjust', '对账'], [20, 20, 'admin_adjust', change.reason]]);
  assert.equal((await staff('admin/audit-logs')).logs.length, 2);
  assert.equal(db.prepare('SELECT COUNT(*) FROM messages WHERE user_id=?').pluck().get(user.id), 2);
  assert.deepEqual(db.pragma('foreign_key_check'), []);
});

test('账号管理 · 生成开篇期间被禁言，返回后不再发布', async t => {
  let start, finish;
  const waiting = new Promise(resolve => { start = resolve; });
  const opening = new Promise(resolve => { finish = resolve; });
  const { staff, api, endpoint, db } = await setup(t, { generateOpening() { start(); return opening; } });
  const pending = api('projects', { openingMode: 'ai', name: '风' }, 403);
  await waiting;
  await staff(endpoint + 'restriction', { kind: 'mute', hours: 1, reason: '核实投稿来源' });
  finish('未发表');
  assert.equal((await pending).code, 'ACCOUNT_MUTED');
  assert.equal(db.prepare('SELECT count(*) FROM projects').pluck().get(), 0);
});
