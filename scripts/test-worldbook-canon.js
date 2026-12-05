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
  return { response, data, cookie: setCookie ? setCookie.split(';')[0] : '' };
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-wb-canon-'));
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
    // Register & login creator (alice) and relay writer (bob)
    await req(baseUrl, '/wf/api/auth/register', { method: 'POST', body: { username: 'alice', password: 'password123' } });
    const aliceCookie = (await req(baseUrl, '/wf/api/auth/login', { method: 'POST', body: { username: 'alice', password: 'password123' } })).cookie;
    await req(baseUrl, '/wf/api/auth/register', { method: 'POST', body: { username: 'bob', password: 'password123' } });
    const bobCookie = (await req(baseUrl, '/wf/api/auth/login', { method: 'POST', body: { username: 'bob', password: 'password123' } })).cookie;

    // 1. Alice creates a worldbook + entries + relation
    const wbRes = await req(baseUrl, '/wf/api/worldbooks', {
      method: 'POST',
      cookie: aliceCookie,
      body: { title: '雾港宇宙', genre: '海岸悬疑', premise: '潮汐带来旧音。', worldRules: '不可在涨潮夜登塔。' },
    });
    assert.equal(wbRes.response.status, 200);
    const wbId = wbRes.data.id;

    const e1 = (await req(baseUrl, `/wf/api/worldbooks/${wbId}/entries`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { category: 'character', title: '顾闻', keywords: '守夜人,提灯', content: '第七任守夜人。' },
    })).data.id;
    const e2 = (await req(baseUrl, `/wf/api/worldbooks/${wbId}/entries`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { category: 'character', title: '周伯', keywords: '邮差', content: '老邮差。' },
    })).data.id;
    const relId = (await req(baseUrl, `/wf/api/worldbooks/${wbId}/relations`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { sourceEntryId: e1, targetEntryId: e2, label: '暗中托付', description: '递交火漆印章。' },
    })).data.id;

    // 2. Guests are strictly blocked (401); logged-in Bob sees Alice's worldbook immediately without any publish switch
    assert.equal((await req(baseUrl, '/wf/api/public/worldbooks')).response.status, 401);
    assert.equal((await req(baseUrl, `/wf/api/public/worldbooks/${wbId}`)).response.status, 401);
    const bobAll = await req(baseUrl, '/wf/api/public/worldbooks', { cookie: bobCookie });
    assert.equal(bobAll.response.status, 200);
    assert.equal(bobAll.data.worldbooks.length, 1);
    assert.equal(bobAll.data.worldbooks[0].id, wbId);
    const bobRead = await req(baseUrl, `/wf/api/worldbooks/${wbId}`, { cookie: bobCookie });
    assert.equal(bobRead.response.status, 200);
    assert.equal(bobRead.data.worldbook.canEdit, false);

    // 3. 1-to-many universe mounting (strictly owner-only)
    const p1 = (await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: '雾港正传', openingMode: 'manual', openingText: '顾闻提灯走上钟楼。', worldbookId: wbId },
    })).data.projectId;
    const p2 = (await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: '雾港外传', openingMode: 'manual', openingText: '周伯在码头等待。', worldbookId: wbId },
    })).data.projectId;
    const pOneStep = await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: aliceCookie,
      body: {
        name: '一步建书测试',
        openingMode: 'manual',
        openingText: '新世界开篇。',
        createWorldbook: { title: '独立新世界', worldRules: '时间倒流。' },
      },
    });
    assert.equal(pOneStep.response.status, 200);
    assert.ok(pOneStep.data.worldbookId);

    // Bob CANNOT mount Alice's worldbook to Bob's project
    const bobOwn = (await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: bobCookie,
      body: { name: 'Bob 的作品', openingMode: 'manual', openingText: '开篇。', worldbookId: wbId },
    }));
    assert.equal(bobOwn.response.status, 400);

    // Detail of p1 embeds worldbook, entries, relations, and sibling p2
    const p1Detail = await req(baseUrl, `/wf/api/projects/${p1}`, { cookie: bobCookie });
    assert.equal(p1Detail.response.status, 200);
    assert.equal(p1Detail.data.project.worldbook.id, wbId);
    assert.equal(p1Detail.data.project.worldbook.canonLocked, false);
    assert.equal(p1Detail.data.project.worldbook.siblingProjects.length, 1);
    assert.equal(p1Detail.data.project.worldbook.siblingProjects[0].id, p2);

    // Before others continue, Alice can freely detach & re-attach p2 without lock
    assert.equal((await req(baseUrl, `/wf/api/projects/${p2}/worldbook`, { method: 'POST', cookie: aliceCookie, body: { worldbookId: '' } })).response.status, 200);
    assert.equal((await req(baseUrl, `/wf/api/projects/${p2}/worldbook`, { method: 'POST', cookie: aliceCookie, body: { worldbookId: wbId } })).response.status, 200);

    // 4. Bob continues p1 -> triggers Canon Lock!
    assert.equal((await req(baseUrl, `/wf/api/projects/${p1}/claim`, { method: 'POST', cookie: bobCookie })).response.status, 200);
    assert.equal((await req(baseUrl, `/wf/api/projects/${p1}/continue`, { method: 'POST', cookie: bobCookie, body: { content: '铜摆响起三声，周伯递来火漆印章。' } })).response.status, 200);

    // Canon Lock enforcement checks:
    // Cannot delete worldbook, entries, or relations (409)
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbId}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 409);
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbId}/entries/${e1}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 409);
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbId}/relations/${relId}`, { method: 'DELETE', cookie: aliceCookie })).response.status, 409);
    // Cannot detach or swap worldbook on p1 (409)
    assert.equal((await req(baseUrl, `/wf/api/projects/${p1}/worldbook`, { method: 'POST', cookie: aliceCookie, body: { worldbookId: '' } })).response.status, 409);

    // Editing overview / entry / relation WITHOUT revisionNote -> 400
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbId}`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { title: '雾港宇宙', worldRules: '涨潮夜登塔会失忆。' },
    })).response.status, 400);
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbId}/entries/${e1}`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { content: '第七任守夜人，原港务局制图员。' },
    })).response.status, 400);

    // Editing WITH revisionNote -> 200, writes revision diff & notifies Bob
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbId}/entries/${e1}`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { content: '第七任守夜人，原港务局制图员。', revisionNote: '补充顾闻过往职业背景' },
    })).response.status, 200);

    // Adding NEW entry is still allowed freely while canon-locked
    const e3 = await req(baseUrl, `/wf/api/worldbooks/${wbId}/entries`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { category: 'location', title: '钟楼顶层', keywords: '铜摆', content: '雾港最高处。' },
    });
    assert.equal(e3.response.status, 200);

    // Verify revision recorded & Bob notified
    const revs = await req(baseUrl, `/wf/api/worldbooks/${wbId}/revisions`, { cookie: bobCookie });
    assert.equal(revs.data.revisions.length, 1);
    assert.equal(revs.data.revisions[0].note, '补充顾闻过往职业背景');
    assert.equal(revs.data.revisions[0].before.content, '第七任守夜人。');
    assert.equal(revs.data.revisions[0].after.content, '第七任守夜人，原港务局制图员。');

    const bobMsgs = await req(baseUrl, '/wf/api/messages', { cookie: bobCookie });
    assert.ok(bobMsgs.data.messages.some((m) => m.kind === 'worldbook' && m.title.includes('修订')));

    // 5. One-time retroactive attach (null -> wbId) on an existing story with other authors
    const pRetro = (await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: '存量补挂测试', openingMode: 'manual', openingText: '开篇尚未挂世界书。' },
    })).data.projectId;
    await req(baseUrl, `/wf/api/projects/${pRetro}/claim`, { method: 'POST', cookie: bobCookie });
    await req(baseUrl, `/wf/api/projects/${pRetro}/continue`, { method: 'POST', cookie: bobCookie, body: { content: 'Bob 的接力段。' } });
    // One-time attach succeeds
    const retroRes = await req(baseUrl, `/wf/api/projects/${pRetro}/worldbook`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { worldbookId: wbId },
    });
    assert.equal(retroRes.response.status, 200);
    assert.equal(retroRes.data.canonLocked, true);
    // Subsequent detach fails with 409
    assert.equal((await req(baseUrl, `/wf/api/projects/${pRetro}/worldbook`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { worldbookId: '' },
    })).response.status, 409);

    // 6. Writer entry proposal lifecycle (new_entry + append_entry + accept + withdraw)
    const propAppend = await req(baseUrl, `/wf/api/worldbooks/${wbId}/proposals`, {
      method: 'POST',
      cookie: bobCookie,
      body: {
        projectId: p1,
        proposalType: 'append_entry',
        targetEntryId: e2,
        content: '持有停航船“北辰号”火漆印章。',
        keywords: '北辰号,火漆',
        reason: '第 2 段剧情新增细节',
      },
    });
    assert.equal(propAppend.response.status, 200);
    const propWithdraw = await req(baseUrl, `/wf/api/worldbooks/${wbId}/proposals`, {
      method: 'POST',
      cookie: bobCookie,
      body: {
        projectId: p1,
        proposalType: 'new_entry',
        category: 'faction',
        title: '守夜人公会',
        content: '掌管雾港钟楼。',
      },
    });
    assert.equal(propWithdraw.response.status, 200);
    assert.equal((await req(baseUrl, `/wf/api/worldbooks/${wbId}/proposals/${propWithdraw.data.id}`, {
      method: 'DELETE',
      cookie: bobCookie,
    })).response.status, 200);

    // Alice accepts append_entry proposal -> updates e2 + records revision + notifies Bob
    const acceptRes = await req(baseUrl, `/wf/api/worldbooks/${wbId}/proposals/${propAppend.data.id}/review`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { decision: 'accept', reviewNote: '设定非常契合' },
    });
    assert.equal(acceptRes.response.status, 200);
    assert.equal(acceptRes.data.status, 'accepted');

    const wbAfter = await req(baseUrl, `/wf/api/worldbooks/${wbId}`, { cookie: aliceCookie });
    const updatedE2 = wbAfter.data.entries.find((e) => e.id === e2);
    assert.ok(updatedE2.content.includes('北辰号'));
    assert.ok(updatedE2.keywords.includes('北辰号'));

    const bobMsgsAfter = await req(baseUrl, '/wf/api/messages', { cookie: bobCookie });
    assert.ok(bobMsgsAfter.data.messages.some((m) => m.kind === 'worldbook_proposal' && m.title.includes('已采纳')));

    // 7. Android v1.1.24 backward compatibility
    const collab = await req(baseUrl, `/wf/api/projects/${p1}/collaboration`, { cookie: bobCookie });
    assert.equal(collab.response.status, 200);
    assert.equal(collab.data.collaboration.worldbooks.length, 1);
    assert.equal(collab.data.collaboration.worldbooks[0].id, wbId);
    const legacyPub = await req(baseUrl, `/wf/api/worldbooks/${wbId}/publication`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { isPublic: false },
    });
    assert.equal(legacyPub.response.status, 200);
    assert.equal(legacyPub.data.isPublic, true);

    console.log('worldbook canon lock & strong-link test passed');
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
