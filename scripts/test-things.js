'use strict';

// Run with node scripts/test-things.js. No preview database or session is used.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const Database = require('better-sqlite3');
const { runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');

async function fixture(t) {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  const server = createApp({
    db, requireRegisterEmail: false, requireEmailBinding: true, aiProvider: { name: 'test' },
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/wf/api';
  async function request(path, cookie, body, status = 200, headers = {}) {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(cookie && { cookie }), ...(body && { 'Content-Type': 'application/json' }), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.status, status, path);
    if (path === '/auth/login') return res.headers.get('set-cookie').split(';')[0];
    if (path.split('?')[0].endsWith('/photo') && status === 200) {
      assert.equal(res.headers.get('content-type'), 'image/jpeg');
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      return Buffer.from(await res.arrayBuffer());
    }
    return res.json();
  }
  async function account(username, bound = true) {
    const payload = { username, password: randomUUID() };
    await request('/auth/register', null, payload);
    if (bound) db.prepare('UPDATE users SET email_normalized=? WHERE username=?').run(username + '@example.invalid', username);
    return request('/auth/login', null, payload);
  }
  return { db, request, account };
}

const url = buffer => 'data:image/jpeg;base64,' + buffer.toString('base64');
const jpeg = readFileSync(join(__dirname, '..', 'school-of-athens-bg-mobile.jpg'));

test('无用之物 · 私稿、发表、撤回与删除只接受作者确认过的版本', async t => {
  const { db, request, account } = await fixture(t);
  const author = await account('private_author');
  const other = await account('visitor');
  const unbound = await account('unbound', false);
  db.prepare("UPDATE users SET role='admin' WHERE username='visitor'").run();
  const id = randomUUID(), path = '/things/' + id;
  const payload = { id, label: '   ', photo: url(jpeg), published: true, sample: true };
  const empty = { items: [], hasMore: false };
  await request('/things', null, payload, 401);
  await request('/things', unbound, payload, 403);
  await request('/things', author, payload, 409, { 'X-WF-Account': 'someone-else' });
  await request('/things?scope=mine', null, null, 401);
  await request('/things?scope=drafts', unbound, null, 403);
  assert.deepEqual(await request('/things'), empty);

  const { item: draft } = await request('/things', author, payload);
  assert.deepEqual(draft, {
    id, label: '', story: '', byline: '匿名', photo: true, published: false, updatedAt: draft.updatedAt,
  });
  assert.ok(Number.isFinite(Date.parse(draft.updatedAt)));
  assert.deepEqual((await request('/things', author, payload)).item, draft, '首次保存的响应丢失后重试');
  assert.deepEqual(await request('/things'), empty);
  assert.deepEqual(await request('/things?scope=mine', author), empty);
  assert.deepEqual(await request('/things?scope=drafts', other), empty);
  assert.deepEqual((await request('/things?scope=drafts', author)).items, [draft]);
  for (const viewer of [null, other]) await request(path + '/photo', viewer, null, 404);
  const photo = await request(path + '/photo', author);
  assert.ok(jpeg.includes('Exif') && jpeg.includes('NIKON'));
  assert.ok(!photo.includes('Exif') && !photo.includes('NIKON') && !photo.includes('JFIF'));
  assert.deepEqual(db.prepare('SELECT photo FROM things WHERE id=?').get(id).photo, photo);
  assert.deepEqual(photo.subarray(0, 2), Buffer.from([255, 216]));
  assert.deepEqual(photo.subarray(-2), Buffer.from([255, 217]));

  const act = (verb, actor, current, status) =>
    request(path + '/' + verb, actor, { updatedAt: current.updatedAt }, status);
  for (const verb of ['publish', 'withdraw', 'remove']) {
    await act(verb, null, draft, 401);
    await act(verb, other, draft, 404);
    await act(verb, author, {}, 400);
  }
  await request('/things', other, { id, label: '另一人' }, 404);
  await request('/things', author, { id, label: '未带版本' }, 409);
  const edit = { id, updatedAt: draft.updatedAt, label: '旧纸箱', story: '没有搬家。\r\n只是想收起来。', byline: '南来' };
  const { item: saved } = await request('/things', author, edit);
  assert.notEqual(saved.updatedAt, draft.updatedAt);
  assert.equal(saved.story, '没有搬家。\n只是想收起来。');
  assert.deepEqual((await request('/things', author, edit)).item, saved);
  assert.deepEqual(await request(path + '/photo', author), photo, '编辑文字保留照片');
  await request(path + '/photo?v=' + encodeURIComponent(draft.updatedAt), author, null, 404);
  assert.deepEqual(await request(path + '/photo?v=' + encodeURIComponent(saved.updatedAt), author), photo);
  await request('/things', author, { id, updatedAt: draft.updatedAt, label: saved.label }, 409);
  await request('/things', author, { ...edit, story: '旧稿' }, 409);
  await act('publish', author, draft, 409);
  await act('remove', author, draft, 409);
  const { item: live } = await act('publish', author, saved);
  assert.equal(live.published, true);
  assert.deepEqual((await act('publish', author, saved)).item, live);
  runMigrations(db);
  assert.deepEqual((await request('/things')).items, [live]);
  assert.doesNotMatch(JSON.stringify(await request('/things')), /private_author|owner|user|base64|Exif/);
  assert.deepEqual((await request('/things?scope=mine', author)).items, [live]);
  assert.deepEqual(await request('/things?scope=mine', other), empty);
  assert.deepEqual(await request('/things?scope=drafts', author), empty);
  assert.deepEqual(await request(path + '/photo'), photo);
  await request(path + '/photo?v=' + encodeURIComponent(saved.updatedAt), null, null, 404);
  assert.deepEqual(await request(path + '/photo?v=' + encodeURIComponent(live.updatedAt)), photo);
  await request('/things', author, { id, updatedAt: live.updatedAt, label: '不能直接改' }, 409);
  await act('remove', author, live, 409);
  await act('withdraw', other, live, 404);
  await act('withdraw', author, saved, 409);

  const { item: back } = await act('withdraw', author, live);
  assert.deepEqual((await act('withdraw', author, live)).item, back);
  assert.equal(back.published, false);
  assert.deepEqual(await request('/things'), empty);
  await request(path + '/photo', null, null, 404);
  await request(path + '/photo', other, null, 404);
  await act('publish', author, saved, 409);
  const { item: text } = await request('/things', author, { id, updatedAt: back.updatedAt, photo: '' });
  assert.equal(text.photo, false);
  await request(path + '/photo', author, null, 404);
  assert.deepEqual(await act('remove', author, text), { ok: true });
  assert.deepEqual(await act('remove', author, text), { ok: true });
  assert.deepEqual(await request('/things?scope=drafts', author), empty);
  await request('/things', author, edit, 404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM things').get().n, 0);
});

test('无用之物 · 只需一句话或照片，拒绝无效内容、超大照片和畸形 JPEG', async t => {
  const { request, account } = await fixture(t);
  const author = await account('one_line');
  const id = randomUUID();
  const write = (body, status = 400) => request('/things', author, { id, ...body }, status);
  await write({ label: '信封', id: 'not-an-id' });
  await write({ story: '只有故事' });
  await write({ label: ' \n ', photo: '' });
  await write({ label: '字'.repeat(181) });
  await write({ label: '一行\n多行' });
  await write({ label: '信封', story: '字'.repeat(5001) });
  await write({ label: '信封', byline: '字'.repeat(25) });
  await write({ label: '信封', byline: '笔\n名' });
  await write({ label: '信封', story: [] });
  await write({ photo: url(Buffer.alloc(600 * 1024 + 1)) }, 413);
  const tooWide = Buffer.from(jpeg);
  tooWide.writeUInt16BE(1601, tooWide.indexOf(Buffer.from([255, 192])) + 7);
  for (const photo of [
    'https://example.invalid/picture.jpg', 'data:image/png;base64,AAAA', 'data:image/jpeg;base64,????',
    url(Buffer.from([255, 216, 255, 217])), url(Buffer.from('<svg/>')), url(tooWide),
    url(jpeg.subarray(0, -2)), url(Buffer.concat([jpeg, Buffer.from('metadata'), Buffer.from([255, 217])])),
  ]) await write({ label: '信封', photo });
  const { item } = await write({ label: '🪁'.repeat(180), photo: '' }, 200);
  assert.equal(item.story, '');
  assert.equal(item.byline, '匿名');
  assert.equal(item.published, false);
  const { item: comment } = await write({
    updatedAt: item.updatedAt, label: '', story: '文'.repeat(5000), byline: '名'.repeat(24),
    photo: url(readFileSync(join(__dirname, '..', 'school-of-athens-home-mobile.jpg'))),
  }, 200);
  assert.ok(comment.photo);
  assert.ok(!(await request('/things/' + id + '/photo', author)).includes('Lavc'));
  await write({ updatedAt: comment.updatedAt, photo: '' });
});

test('无用之物 · 同时发表按编号稳定分页，公开、本人和草稿范围独立', async t => {
  const { db, request, account } = await fixture(t);
  const author = await account('page_owner');
  for (const query of ['page=0', 'page=-1', 'page=1.5', 'page=1&page=2', 'scope=unknown']) {
    await request('/things?' + query, null, null, 400);
  }
  const fill = db.prepare(`INSERT INTO things (id, owner_id, label, published, sample, updated_at)
    SELECT ?, id, '旧钥匙', ?, ?, '2024-01-01T00:00:00.000Z' FROM users WHERE username='page_owner'`);
  for (let i = 0; i < 14; i++) {
    fill.run('thing-' + i, 1, Number(i === 0));
    fill.run('draft-' + i, 0, 0);
  }
  for (const scope of ['public', 'mine', 'drafts']) {
    const list = n => request('/things?scope=' + scope + '&page=' + n, scope === 'public' ? null : author);
    const first = await list(1), second = await list(2);
    assert.equal(first.items.length, 12);
    assert.equal(first.hasMore, true);
    assert.equal(second.items.length, 2);
    assert.equal(second.hasMore, false);
    const entries = first.items.concat(second.items);
    assert.equal(new Set(entries.map(it => it.id)).size, 14);
    assert.equal(entries.filter(it => it.sample).length, scope === 'drafts' ? 0 : 1);
    assert.ok(entries.every(it => it.published === (scope !== 'drafts')));
    assert.deepEqual((await list(3)).items, []);
  }
  db.prepare("DELETE FROM users WHERE username='page_owner'").run();
  assert.deepEqual(await request('/things'), { items: [], hasMore: false });
});
