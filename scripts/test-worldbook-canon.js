'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { createAIProvider } = require('../aliyun-backend/ai-provider');

async function req(baseUrl, urlPath, { method = 'GET', cookie = '', body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch {}
  const setCookie = response.headers.get('set-cookie') || '';
  return { response, data, text, cookie: setCookie ? setCookie.split(';')[0] : '' };
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-wb-archive-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const db = openDatabase(dbPath);
  runMigrations(db);
  const app = createApp({
    db,
    provider: createAIProvider({ WF_AI_PROVIDER: 'mock' }),
    siteRoot: path.resolve(__dirname, '..'),
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Register & login alice (legacy owner), bob (other reader/writer), admin
    await req(baseUrl, '/wf/api/auth/register', { method: 'POST', body: { username: 'alice', password: 'password123' } });
    const aliceLogin = await req(baseUrl, '/wf/api/auth/login', { method: 'POST', body: { username: 'alice', password: 'password123' } });
    const aliceCookie = aliceLogin.cookie;
    const aliceId = aliceLogin.data.user.id;

    await req(baseUrl, '/wf/api/auth/register', { method: 'POST', body: { username: 'bob', password: 'password123' } });
    const bobLogin = await req(baseUrl, '/wf/api/auth/login', { method: 'POST', body: { username: 'bob', password: 'password123' } });
    const bobCookie = bobLogin.cookie;

    await req(baseUrl, '/wf/api/auth/register', { method: 'POST', body: { username: 'admin_u', password: 'password123' } });
    db.prepare("UPDATE users SET role = 'admin' WHERE username = 'admin_u'").run();
    const adminCookie = (await req(baseUrl, '/wf/api/auth/login', { method: 'POST', body: { username: 'admin_u', password: 'password123' } })).cookie;

    // 1. New novel creation works cleanly without worldbook, and rejects worldbookId / createWorldbook with 410
    const cleanProjRes = await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: '纯正文新小说', openingMode: 'manual', openingText: '雨落在石阶上。' },
    });
    assert.equal(cleanProjRes.response.status, 200);
    const cleanProjId = cleanProjRes.data.projectId;
    const cleanDetail = await req(baseUrl, `/wf/api/projects/${cleanProjId}`, { cookie: bobCookie });
    assert.equal(cleanDetail.response.status, 200);
    assert.equal(cleanDetail.data.project.legacyWorldbookNote, '');
    assert.equal(cleanDetail.data.project.worldbook, null);

    assert.equal((await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: '试图挂载', openingMode: 'manual', openingText: '测试', worldbookId: 'wb-legacy-1' },
    })).response.status, 410);
    assert.equal((await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: '试图一步建书', openingMode: 'manual', openingText: '测试', createWorldbook: { title: '不应创建' } },
    })).response.status, 410);

    // 2. Seed historical worldbooks (1 linked to a novel, 1 standalone) directly in DB and re-run idempotent migrations
    const wbLinkedId = 'wb-legacy-linked';
    const wbStandaloneId = 'wb-legacy-standalone';
    const e1 = 'entry-legacy-1';
    const e2 = 'entry-legacy-2';
    const relId = 'rel-legacy-1';
    const legacyProjId = (await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: '雾港旧作', openingMode: 'manual', openingText: '顾闻提灯走上钟楼。' },
    })).data.projectId;

    const now = '2026-12-06 01:00:00';
    db.prepare(
      `INSERT INTO worldbooks (id, owner_id, title, genre, tone, premise, core_conflict, world_rules, linked_project_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(wbLinkedId, aliceId, '雾港编年史', '海岸悬疑', '克制', '潮汐带来旧音。', '钟楼失窃案。', '涨潮夜不可登塔。', legacyProjId, now, now);
    db.prepare(
      `INSERT INTO worldbooks (id, owner_id, title, genre, tone, premise, core_conflict, world_rules, linked_project_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
    ).run(wbStandaloneId, aliceId, '未关联草稿世界', '奇幻', '', '漂浮在云上的旧集市。', '', '', now, now);
    db.prepare(
      `INSERT INTO worldbook_entries (id, worldbook_id, category, title, content, keywords, sort_order, created_at, updated_at)
       VALUES (?, ?, 'character', '顾闻', '第七任守夜人。', '["守夜人","提灯"]', 0, ?, ?)`
    ).run(e1, wbLinkedId, now, now);
    db.prepare(
      `INSERT INTO worldbook_entries (id, worldbook_id, category, title, content, keywords, sort_order, created_at, updated_at)
       VALUES (?, ?, 'character', '周伯', '港口老邮差。', '["邮差"]', 1, ?, ?)`
    ).run(e2, wbLinkedId, now, now);
    db.prepare(
      `INSERT INTO worldbook_relations (id, worldbook_id, source_entry_id, target_entry_id, label, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, '暗中托付', '递交火漆印章。', ?, ?)`
    ).run(relId, wbLinkedId, e1, e2, now, now);
    db.prepare('UPDATE projects SET worldbook_id = ?, worldbook_linked_at = ? WHERE id = ?').run(wbLinkedId, now, legacyProjId);

    // Run idempotent migrations -> snapshots legacy_worldbook_note onto linked project
    runMigrations(db);
    const snapRow = db.prepare('SELECT legacy_worldbook_title, legacy_worldbook_note FROM projects WHERE id = ?').get(legacyProjId);
    assert.equal(snapRow.legacy_worldbook_title, '雾港编年史');
    assert.ok(snapRow.legacy_worldbook_note.includes('原世界书：《雾港编年史》'));
    assert.ok(snapRow.legacy_worldbook_note.includes('潮汐带来旧音。'));
    assert.ok(snapRow.legacy_worldbook_note.includes('顾闻（关键词：守夜人、提灯）'));
    assert.ok(snapRow.legacy_worldbook_note.includes('顾闻 → 周伯（暗中托付）：递交火漆印章。'));

    // 3. Any logged-in reader (including Bob) sees the read-only legacy note on the historically linked project
    const legacyDetailForBob = await req(baseUrl, `/wf/api/projects/${legacyProjId}`, { cookie: bobCookie });
    assert.equal(legacyDetailForBob.response.status, 200);
    assert.equal(legacyDetailForBob.data.project.legacyWorldbookTitle, '雾港编年史');
    assert.ok(legacyDetailForBob.data.project.legacyWorldbookNote.includes('第七任守夜人'));
    assert.equal(legacyDetailForBob.data.project.worldbook, null);

    // 4. All worldbook write / delete / attach / proposal / AI routes are retired with 410
    for (const [method, endpoint, body] of [
      ['POST', '/wf/api/worldbooks', { title: '新世界书' }],
      ['POST', `/wf/api/worldbooks/${wbLinkedId}`, { title: '改名' }],
      ['DELETE', `/wf/api/worldbooks/${wbStandaloneId}`, undefined],
      ['POST', `/wf/api/worldbooks/${wbLinkedId}/publication`, { isPublic: true }],
      ['POST', `/wf/api/worldbooks/${wbLinkedId}/entries`, { category: 'character', title: '新人物' }],
      ['POST', `/wf/api/worldbooks/${wbLinkedId}/entries/${e1}`, { content: '改写' }],
      ['DELETE', `/wf/api/worldbooks/${wbLinkedId}/entries/${e1}`, undefined],
      ['POST', `/wf/api/worldbooks/${wbLinkedId}/relations`, { sourceEntryId: e1, targetEntryId: e2, label: '关联' }],
      ['POST', `/wf/api/worldbooks/${wbLinkedId}/relations/${relId}`, { label: '改关系' }],
      ['DELETE', `/wf/api/worldbooks/${wbLinkedId}/relations/${relId}`, undefined],
      ['POST', `/wf/api/worldbooks/${wbLinkedId}/proposals`, { projectId: legacyProjId, category: 'character', title: '建议', content: '内容' }],
      ['POST', `/wf/api/worldbooks/${wbLinkedId}/proposals/fake-id/review`, { decision: 'accept' }],
      ['DELETE', `/wf/api/worldbooks/${wbLinkedId}/proposals/fake-id`, undefined],
      ['POST', `/wf/api/worldbooks/${wbLinkedId}/ai-assist`, { mode: 'review', requirement: '检查' }],
      ['POST', `/wf/api/projects/${cleanProjId}/worldbook`, { worldbookId: wbStandaloneId }],
    ]) {
      const r = await req(baseUrl, endpoint, { method, cookie: aliceCookie, body });
      assert.equal(r.response.status, 410, `${method} ${endpoint} must return 410`);
    }

    // 5. Strict owner-only read-only archive + TXT/JSON export
    assert.equal((await req(baseUrl, '/wf/api/worldbooks')).response.status, 401);
    assert.equal((await req(baseUrl, '/wf/api/public/worldbooks')).response.status, 401);
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbLinkedId}`)).response.status, 401);

    // Owner Alice reads list, detail, JSON export, TXT export
    const aliceList = await req(baseUrl, '/wf/api/worldbooks', { cookie: aliceCookie });
    assert.equal(aliceList.response.status, 200);
    assert.equal(aliceList.data.archived, true);
    assert.equal(aliceList.data.worldbooks.length, 2);
    assert.ok(aliceList.data.worldbooks.every((b) => b.canEdit === false && b.archived === true));

    const aliceDetail = await req(baseUrl, `/wf/api/worldbooks/${wbLinkedId}`, { cookie: aliceCookie });
    assert.equal(aliceDetail.response.status, 200);
    assert.equal(aliceDetail.data.archived, true);
    assert.equal(aliceDetail.data.worldbook.canEdit, false);
    assert.equal(aliceDetail.data.entries.length, 2);
    assert.equal(aliceDetail.data.relations.length, 1);
    assert.ok(aliceDetail.data.plainText.includes('雾港编年史'));

    const exportJson = await req(baseUrl, `/wf/api/worldbooks/${wbLinkedId}/export`, { cookie: aliceCookie });
    assert.equal(exportJson.response.status, 200);
    assert.equal(exportJson.data.name, '雾港编年史');
    assert.equal(exportJson.data.extensions.wanderingFiction.archived, true);

    const exportTxt = await req(baseUrl, `/wf/api/worldbooks/${wbLinkedId}/export?format=txt`, { cookie: aliceCookie });
    assert.equal(exportTxt.response.status, 200);
    assert.ok(exportTxt.response.headers.get('content-type').includes('text/plain'));
    assert.ok(exportTxt.text.includes('原世界书：《雾港编年史》'));
    assert.ok(exportTxt.text.includes('顾闻 → 周伯（暗中托付）：递交火漆印章。'));

    // Non-owner Bob cannot view Alice's archive or public shelf
    const bobList = await req(baseUrl, '/wf/api/worldbooks', { cookie: bobCookie });
    assert.equal(bobList.response.status, 200);
    assert.deepEqual(bobList.data.worldbooks, []);
    const bobPublic = await req(baseUrl, '/wf/api/public/worldbooks', { cookie: bobCookie });
    assert.equal(bobPublic.response.status, 200);
    assert.deepEqual(bobPublic.data.worldbooks, []);
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbLinkedId}`, { cookie: bobCookie })).response.status, 403);
    assert.equal((await req(baseUrl, `/wf/api/public/worldbooks/${wbLinkedId}`, { cookie: bobCookie })).response.status, 403);
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbLinkedId}/export`, { cookie: bobCookie })).response.status, 403);
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbLinkedId}/revisions`, { cookie: bobCookie })).response.status, 403);
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbLinkedId}/proposals`, { cookie: bobCookie })).response.status, 403);

    // 6. Self profile exposes archivedWorldbookCount only to self (never to others)
    const aliceSelfProfile = await req(baseUrl, '/wf/api/community/profile', { cookie: aliceCookie });
    assert.equal(aliceSelfProfile.data.profile.archivedWorldbookCount, 2);
    const bobSelfProfile = await req(baseUrl, '/wf/api/community/profile', { cookie: bobCookie });
    assert.equal(bobSelfProfile.data.profile.archivedWorldbookCount, 0);
    const bobViewingAlice = await req(baseUrl, `/wf/api/community/creators/${aliceId}`, { cookie: bobCookie });
    assert.equal(bobViewingAlice.data.profile.archivedWorldbookCount, undefined);

    // 7. Collaboration room returns empty worldbooks array (team-only, Android-safe)
    const collab = await req(baseUrl, `/wf/api/projects/${legacyProjId}/collaboration`, { cookie: bobCookie });
    assert.equal(collab.response.status, 200);
    assert.deepEqual(collab.data.collaboration.worldbooks, []);

    // 8. Deleting Alice succeeds (no retired canon lock block) while preserving the project's legacyWorldbookNote snapshot
    const delAlice = await req(baseUrl, `/wf/api/admin/users/${aliceId}`, { method: 'DELETE', cookie: adminCookie });
    assert.equal(delAlice.response.status, 200);
    const legacyDetailAfterDelete = await req(baseUrl, `/wf/api/projects/${legacyProjId}`, { cookie: bobCookie });
    assert.equal(legacyDetailAfterDelete.response.status, 200);
    assert.equal(legacyDetailAfterDelete.data.project.legacyWorldbookTitle, '雾港编年史');
    assert.ok(legacyDetailAfterDelete.data.project.legacyWorldbookNote.includes('第七任守夜人'));

    console.log('worldbook retirement & read-only archive test passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
