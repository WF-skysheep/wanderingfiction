'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const Database = require('better-sqlite3');
const { runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { beijingDateKey } = require('../aliyun-backend/wf-shared');

test('私人日记按账号与日期隔离，校验版本并随删除清理历史', async t => {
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
  const a = await login('diarist'), b = await login('second'), unbound = await login('waiting', false);
  db.prepare("UPDATE users SET role='admin' WHERE username='second'").run();
  const day = '2024-02-29', url = '/journal/' + day, read = '/journal?date=' + day;
  const data = { title:'门外的树', content:'  今天，\n🌿\n  ', ifVersion:null };
  const initial = await request(a, 'GET', '/journal');
  assert.deepEqual(initial, { date:beijingDateKey(), today:beijingDateKey(), entry:null, days:[] });
  await request(null, 'GET', read, null, 401);
  await request(null, 'PUT', url, data, 401);
  await request(null, 'GET', url + '/versions', null, 401);
  await request(unbound, 'GET', read, null, 403);
  await request(unbound, 'PUT', url, data, 403);
  await request(a, 'PUT', url, data, 409, { 'X-WF-Account':'someone-else' });
  for (const invalid of ['2023-02-29', '2024-04-31', '2024-00-03', '2024-1-2', '0000-01-01', '9999-01-01']) {
    await request(a, 'GET', '/journal?date=' + invalid, null, 400);
    await request(a, 'PUT', '/journal/' + invalid, data, 400);
  }
  for (const invalid of [{ content:'x'.repeat(100001) }, { title:'a'.repeat(181) }, { title:'', content:' ' },
    { title:'\0' }, { content:5 }, { ifVersion:undefined }]) {
    await request(a, 'PUT', url, { ...data, ...invalid }, 400);
  }
  const { entry:first } = await request(a, 'PUT', url, data);
  assert.equal(first.content, data.content);
  assert.equal((await request(a, 'PUT', url, data)).entry.version, first.version);
  assert.deepEqual((await request(a, 'GET', read)).entry, first);
  assert.deepEqual((await request(b, 'GET', read + '&user_id=diarist')).days, []);
  assert.equal((await request(b, 'GET', read)).entry, null);
  await request(b, 'DELETE', url, { ifVersion:first.version }, 409);
  const theirs = await request(b, 'PUT', url, { ...data, title:'', content:'同一天的另一篇' });
  await request(a, 'PUT', '/journal/2024-03-01', { ...data, content:'第二天' });
  assert.deepEqual((await request(a, 'GET', read)).days, [day, '2024-03-01']);
  let latest = first;
  for (let i = 1; i <= 12; i++) {
    latest = (await request(a, 'PUT', url, { ...data, content:'修改 ' + i, ifVersion:latest.version, manual:true })).entry;
  }
  runMigrations(db);
  const conflict = await request(a, 'PUT', url, { ...data, ifVersion:first.version }, 409);
  assert.equal(conflict.code, 'JOURNAL_CHANGED');
  assert.deepEqual(conflict.entry, latest);
  await request(a, 'DELETE', url, { ifVersion:first.version }, 409);
  await request(a, 'DELETE', url, { ifVersion:null }, 400);
  assert.deepEqual((await request(b, 'GET', url + '/versions')).versions, []);
  const { versions } = await request(a, 'GET', url + '/versions');
  assert.equal(versions.length, 10);
  assert.equal(versions[0].content, '修改 11');
  await request(a, 'DELETE', url, { ifVersion:latest.version });
  assert.deepEqual((await request(a, 'GET', url + '/versions')).versions, []);
  assert.equal((await request(a, 'GET', read)).entry, null);
  const recreated = await request(a, 'PUT', url, data);
  assert.notEqual(recreated.entry.version, first.version);
  await request(a, 'DELETE', url, { ifVersion:first.version }, 409);
  await request(a, 'PUT', url, { ...data, content:'又一次', ifVersion:recreated.entry.version });
  db.prepare("DELETE FROM users WHERE username='diarist'").run();
  assert.equal(db.prepare('SELECT count(*) FROM journal_versions').pluck().get(), 0);
  assert.equal(db.prepare('SELECT count(*) FROM journal_entries').pluck().get(), 1);
  assert.deepEqual((await request(b, 'GET', read)).entry, theirs.entry);
  assert.deepEqual(db.pragma('foreign_key_check'), []);
});
