'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const Database = require('better-sqlite3');
const { runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');

test('私稿与灵感按账号隔离，处理并发、长稿、重试、历史与删除', async t => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  const app = createApp({ db, aiProvider:{ name:'test' }, requireEmailBinding:true, requireRegisterEmail:false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/wf/api';
  async function request(cookie, method, path, body, status = 200, headers = {}) {
    const response = await fetch(base + path, {
      method, headers: { ...(cookie && { cookie }), ...(body && { 'Content-Type':'application/json' }), ...headers },
      body: body && JSON.stringify(body),
    });
    assert.equal(response.status, status, method + ' ' + path);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (path === '/auth/login') return response.headers.get('set-cookie').split(';')[0];
    return response.json();
  }
  async function login(username, bound = true) {
    const data = { username, password:randomUUID() };
    await request(null, 'POST', '/auth/register', data);
    if (bound) db.prepare('UPDATE users SET email_normalized=? WHERE username=?').run(username + '@example.invalid', username);
    return request(null, 'POST', '/auth/login', data);
  }
  const a = await login('novelist'), b = await login('second'), unbound = await login('waiting', false);
  db.prepare("UPDATE users SET role='admin' WHERE username='second'").run();
  const id = randomUUID(), url = '/studio/' + id;
  const draft = {
    kind:'book', title:'窗外', author:'作者', goal:2500, active:1, materials:{ outline:'大纲', people:'甲乙' },
    pages:[{ title:'甲', text:'一 章', memo:'下章写雨' }, { title:'乙', text:'🌧️' }],
    owner:'other', id:'no', privateExtra:'drop',
  };
  const create = { draft, ifVersion:null };
  await request(null, 'GET', '/studio', null, 401);
  await request(null, 'PUT', url, create, 401);
  await request(unbound, 'GET', url, null, 403);
  await request(unbound, 'PUT', url, create, 403);
  await request(a, 'PUT', url, create, 409, { 'X-WF-Account':'other' });
  await request(a, 'PUT', '/studio/no', create, 400);
  await request(a, 'PUT', url, { draft }, 400);
  for (const patch of [{ kind:'journal' }, { pages:[] }, { pages:[{ title:'', text:'', memo:'x'.repeat(601) }] },
    { active:3 }, { title:[] }, { goal:-1 }]) {
    await request(a, 'PUT', url, { ...create, draft:{ ...draft, ...patch } }, 400);
  }
  const initial = await request(a, 'PUT', url, create);
  assert.deepEqual(await request(a, 'PUT', url, create), initial);
  const { works } = await request(a, 'GET', '/studio');
  assert.deepEqual(works, [{ ...initial, id, title:'窗外', kind:'book', words:4, chapters:2 }]);
  const { entry } = await request(a, 'GET', url);
  assert.deepEqual(entry.draft.materials, draft.materials);
  assert.equal(entry.draft.pages[0].memo, '下章写雨');
  assert.equal(entry.draft.owner, undefined);
  assert.equal(entry.draft.privateExtra, undefined);
  const history = url + '/versions';
  assert.equal((await request(b, 'GET', url)).entry, null);
  assert.deepEqual((await request(b, 'GET', '/studio')).works, []);
  assert.deepEqual((await request(b, 'GET', history)).versions, []);
  assert.equal((await request(b, 'GET', history + '/' + initial.updatedAt)).draft, null);
  assert.deepEqual((await request(a, 'GET', history + '/' + initial.updatedAt)).draft, entry.draft);
  const note = { ...draft, kind:'note', category:'人物' };
  const other = await request(b, 'PUT', url, { ...create, draft:note });
  assert.equal((await request(b, 'GET', url)).entry.draft.category, '人物');
  assert.equal((await request(a, 'GET', url)).entry.draft.kind, 'book');
  const update = { ifVersion:initial.version, draft:{ ...draft, title:'长篇', pages:[draft.pages[0], { title:'', text:'风'.repeat(400000) }] } };
  let ack = await request(a, 'PUT', url, update);
  assert.equal((await request(a, 'GET', '/studio')).works[0].words, 400002);
  await request(a, 'PUT', url, { ...create, ifVersion:initial.version }, 409);
  await request(a, 'DELETE', url, { ifVersion:initial.version }, 409);
  await request(a, 'DELETE', url, { ifVersion:null }, 400);
  for (let i = 0; i < 12; i++) {
    ack = await request(a, 'PUT', url, { ifVersion:ack.version, draft:{ ...draft, title:'第' + i + '稿' }, label:'手动保存' });
  }
  assert.equal((await request(a, 'GET', history)).versions.length, 10);
  await request(a, 'DELETE', url, { ifVersion:ack.version });
  assert.deepEqual((await request(a, 'GET', '/studio')).works, []);
  assert.equal((await request(a, 'GET', url)).entry, null);
  assert.deepEqual((await request(a, 'GET', history)).versions, []);
  await request(a, 'PUT', url, create, 409);
  await request(a, 'PUT', url, { ...create, ifVersion:ack.version }, 409);
  assert.equal((await request(b, 'GET', url)).entry.version, other.version);
});
