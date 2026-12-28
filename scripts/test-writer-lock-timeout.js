'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { createAIProvider } = require('../aliyun-backend/ai-provider');
const { formatBeijingTime } = require('../aliyun-backend/wf-shared');

async function listen(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
    server.on('error', reject);
  });
}

async function req(baseUrl, urlPath, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = response.headers.get('set-cookie');
  const nextCookie = setCookie ? setCookie.split(';')[0] : cookie;
  const data = await response.json().catch(() => ({}));
  return { response, data, cookie: nextCookie };
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-lock-timeout-'));
  const dbPath = path.join(tmpDir, 'lock.db');
  const db = openDatabase(dbPath);
  runMigrations(db);
  const app = createApp({
    db,
    aiProvider: createAIProvider({ WF_AI_PROVIDER: 'mock' }),
    siteRoot: path.resolve(__dirname, '..'),
    writerLockTimeoutMs: 2 * 60 * 60 * 1000, // 2 hours for deterministic testing
  });
  const { server, baseUrl } = await listen(app);

  try {
    // All inner pages return to the same hub, where life opens directly on today.
    const rootDir = path.resolve(__dirname, '..');
    const hub = fs.readFileSync(path.join(rootDir, 'home.html'), 'utf8');
    assert.match(hub, /<a href="\.\/wf\.html\?next=life\.html%23day" data-target="life\.html#day">人生进度条\s*<small>今日清单<\/small><\/a>/);
    for (const file of ['shelf.html', 'wf.html', 'worldbook.html', 'life.html']) {
      const html = fs.readFileSync(path.join(rootDir, file), 'utf8');
      assert.ok(html.includes('href="./home.html"'), `${file} must link back to the hub`);
    }

    // Register & login two writers
    await req(baseUrl, '/wf/api/auth/register', { method: 'POST', body: { username: 'alice', password: 'password123' } });
    const aliceLogin = await req(baseUrl, '/wf/api/auth/login', { method: 'POST', body: { username: 'alice', password: 'password123' } });
    const aliceCookie = aliceLogin.cookie;
    await req(baseUrl, '/wf/api/auth/register', { method: 'POST', body: { username: 'bob', password: 'password123' } });
    const bobLogin = await req(baseUrl, '/wf/api/auth/login', { method: 'POST', body: { username: 'bob', password: 'password123' } });
    const bobCookie = bobLogin.cookie;

    // Alice creates a project and claims lock
    const created = await req(baseUrl, '/wf/api/projects', {
      method: 'POST',
      cookie: aliceCookie,
      body: { name: '超时防死锁测试作品', openingMode: 'manual', openingText: '开篇正文。' },
    });
    assert.equal(created.response.status, 200);
    const projectId = created.data.projectId;

    const claimed = await req(baseUrl, `/wf/api/projects/${projectId}/claim`, { method: 'POST', cookie: aliceCookie });
    assert.equal(claimed.response.status, 200);

    const detail1 = await req(baseUrl, `/wf/api/projects/${projectId}`, { cookie: aliceCookie });
    assert.ok(detail1.data.project.claimedAt, 'claimedAt is exposed');
    assert.ok(detail1.data.project.lockExpiresAt, 'lockExpiresAt is exposed');
    assert.equal(detail1.data.project.writerLockTimeoutHours, 2);

    // Bob cannot claim while lock is fresh
    const bobBlocked = await req(baseUrl, `/wf/api/projects/${projectId}/claim`, { method: 'POST', cookie: bobCookie });
    assert.equal(bobBlocked.response.status, 409);

    const draftUrl = `/wf/api/projects/${projectId}/draft`;
    const submitUrl = `/wf/api/projects/${projectId}/continue`;
    const emptyVersion = (await req(baseUrl, draftUrl, { cookie: aliceCookie })).data.version;
    assert.ok(emptyVersion);
    // Alice saves a continuation draft; even if claimed_at is backdated >2h, fresh draft keeps lock alive
    const draftSave = await req(baseUrl, `/wf/api/projects/${projectId}/draft`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { content: '未提交的珍贵草稿' },
    });
    assert.equal(draftSave.response.status, 200);
    assert.notEqual(draftSave.data.version, emptyVersion);
    for (const [url, method, content] of [
      [draftUrl, 'POST', '过期稿'], [draftUrl, 'POST', ''], [draftUrl, 'DELETE', ''],
      [submitUrl, 'POST', '旧页试图交稿'], [submitUrl, 'POST', ''],
    ]) {
      const stale = await req(baseUrl, url, {
        method, cookie: aliceCookie, body: { content, ifVersion: emptyVersion, clearDraft: true },
      });
      assert.equal(stale.response.status, 409);
      assert.equal(stale.data.code, 'CONTINUATION_DRAFT_CHANGED');
      assert.equal(stale.data.draft.content, '未提交的珍贵草稿');
    }
    const unchanged = await req(baseUrl, `/wf/api/projects/${projectId}`, { cookie: aliceCookie });
    assert.equal(unchanged.data.project.continuations.length, 1);
    assert.equal(unchanged.data.project.currentWriterName, 'alice');
    const someoneElse = await req(baseUrl, draftUrl, { method: 'POST', cookie: bobCookie,
      body: { content: '他人不得同步', ifVersion: emptyVersion } });
    assert.equal(someoneElse.response.status, 409);
    assert.equal(someoneElse.data.draft, undefined);

    const threeHoursAgo = formatBeijingTime(new Date(Date.now() - 3 * 60 * 60 * 1000));
    db.prepare('UPDATE projects SET claimed_at = ?, updated_at = ? WHERE id = ?').run(threeHoursAgo, threeHoursAgo, projectId);

    const bobStillBlocked = await req(baseUrl, `/wf/api/projects/${projectId}/claim`, { method: 'POST', cookie: bobCookie });
    assert.equal(bobStillBlocked.response.status, 409, 'fresh draft keeps writer lock alive');

    // Once BOTH claimed_at and draft.updated_at exceed timeout, Bob can claim immediately
    db.prepare("UPDATE writing_drafts SET updated_at = ? WHERE project_id = ? AND draft_type = 'continuation'").run(threeHoursAgo, projectId);

    const bobClaimed = await req(baseUrl, `/wf/api/projects/${projectId}/claim`, { method: 'POST', cookie: bobCookie });
    assert.equal(bobClaimed.response.status, 200, 'expired lock auto-releases on claim');

    const detail2 = await req(baseUrl, `/wf/api/projects/${projectId}`, { cookie: bobCookie });
    assert.equal(detail2.data.project.currentWriterName, 'bob');

    // Alice's draft must still be preserved safely in her account
    const aliceDraft = await req(baseUrl, `/wf/api/projects/${projectId}/draft`, { cookie: aliceCookie });
    assert.equal(aliceDraft.data.draft?.content, '未提交的珍贵草稿', 'expired auto-release preserves draft');

    // Alice receives an auto-release notification
    const aliceMsgs = await req(baseUrl, '/wf/api/messages', { cookie: aliceCookie });
    assert.ok(
      aliceMsgs.data.messages.some((m) => String(m.title || '').includes('超时自动释放')),
      'previous writer receives timeout notification'
    );

    // An old tab cannot release or publish during the same account's next turn.
    const bobStart = (await req(baseUrl, draftUrl, { cookie: bobCookie })).data;
    assert.equal(bobStart.draft, null);
    const postBob = (url, body = {}) => req(baseUrl, url, { method: 'POST', cookie: bobCookie, body });
    assert.equal((await postBob(submitUrl, { content: '', ifVersion: bobStart.version })).response.status, 200);
    assert.equal((await postBob(`/wf/api/projects/${projectId}/claim`)).response.status, 200);
    assert.equal((await postBob(submitUrl, { content: '过期提交', ifVersion: bobStart.version })).response.status, 409);
    const bobCurrent = (await req(baseUrl, draftUrl, { cookie: bobCookie })).data;
    const erased = await postBob(draftUrl, { content: '手动清空的续写', ifVersion: bobCurrent.version });
    assert.equal(erased.response.status, 200);
    const released = await postBob(submitUrl, { content: '', clearDraft: true, ifVersion: erased.data.version });
    assert.equal(released.response.status, 200);
    assert.equal((await req(baseUrl, draftUrl, { cookie: bobCookie })).data.draft, null);
    assert.equal((await req(baseUrl, draftUrl, { cookie: aliceCookie })).data.draft.content, '未提交的珍贵草稿');

    // Only the same author, project and request can confirm a lost submission.
    const claimUrl = `/wf/api/projects/${projectId}/claim`;
    assert.equal((await postBob(claimUrl)).response.status, 200);
    const lastDraft = (await req(baseUrl, draftUrl, { cookie: bobCookie })).data;
    const submission = { content: '河面起了薄雾。', requestId: 'a3'.repeat(16), ifVersion: lastDraft.version };
    const receiptUrl = draftUrl + '?requestId=' + submission.requestId;
    const checkReceipt = async cookie => (await req(baseUrl, receiptUrl, { cookie })).data.publishedContinuationId;
    assert.equal(await checkReceipt(bobCookie), null);
    assert.equal((await postBob(submitUrl, { ...submission, requestId: 'invalid' })).response.status, 400);
    const sent = await postBob(submitUrl, submission);
    assert.equal(sent.data.addedContent, true);
    const published = await checkReceipt(bobCookie);
    assert.ok(published);
    assert.equal(await checkReceipt(aliceCookie), null);
    assert.equal((await postBob(submitUrl, { ...submission, content: '不同的正文' })).response.status, 409);
    assert.equal((await postBob(claimUrl)).response.status, 200);
    assert.equal((await postBob(draftUrl, { content: '本轮新写的正文' })).response.status, 200);
    const retry = await postBob(submitUrl, submission);
    assert.equal(retry.response.status, 200);
    assert.equal(retry.data.addedContent, true);
    assert.deepEqual(retry.data.newlyUnlockedAwards, []);
    assert.equal((await req(baseUrl, draftUrl, { cookie: bobCookie })).data.draft.content, '本轮新写的正文');
    assert.equal((await req(baseUrl, `/wf/api/projects/${projectId}`, { cookie: bobCookie })).data.project.currentWriterName, 'bob');
    assert.deepEqual(db.prepare('SELECT id FROM continuations WHERE project_id = ? AND content = ?')
      .all(projectId, submission.content), [{ id: published }]);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM messages WHERE kind = 'continuation' AND project_id = ?")
      .get(projectId).n, 1);

    // Completion ends the writing turn. Both writers retain their own private text.
    const storyPath = `/wf/api/projects/${projectId}`;
    const detail = async cookie => (await req(baseUrl, storyPath, { cookie })).data.project;
    const beforeClose = await detail(aliceCookie);
    assert.equal(beforeClose.hasMyContinuationDraft, true);
    assert.equal(typeof beforeClose.lockVersion, 'number');
    assert(!JSON.stringify(beforeClose).includes('本轮新写的正文'));
    const finish = ifLockVersion => req(baseUrl, storyPath + '/complete', {
      cookie: aliceCookie, method: 'POST', body: { ifLockVersion },
    });
    assert.equal((await finish(beforeClose.lockVersion - 1)).response.status, 409);
    assert.equal((await detail(bobCookie)).currentWriterName, 'bob');
    assert.equal((await postBob(storyPath + '/subscription')).response.status, 200);
    assert.equal((await finish(beforeClose.lockVersion)).response.status, 200);
    assert.equal((await finish(beforeClose.lockVersion)).data.alreadyCompleted, true);
    const closed = await detail(bobCookie);
    assert.equal(closed.status, 'completed');
    assert.equal(closed.currentWriterId, null);
    assert.equal(closed.hasMyContinuationDraft, true);
    assert(!JSON.stringify(closed).includes('未提交的珍贵草稿'));
    assert.equal((await req(baseUrl, draftUrl, { cookie: aliceCookie })).data.draft.content, '未提交的珍贵草稿');
    assert.equal((await req(baseUrl, draftUrl, { cookie: bobCookie })).data.draft.content, '本轮新写的正文');
    assert.equal((await postBob(draftUrl, { content: '不得更改' })).response.status, 409);
    assert.equal((await postBob(claimUrl)).response.status, 409);
    const notices = (await req(baseUrl, '/wf/api/messages', { cookie: bobCookie })).data.messages;
    assert.equal(notices.filter(m => m.projectId === projectId && m.title.includes('完结')).length, 1);

    // Verify Android v1.1.23 backward-compatible endpoints stay 200 OK
    for (const ep of [
      '/wf/api/flow/summary',
      '/wf/api/community/recruitments',
      '/wf/api/community/collaboration',
      `/wf/api/projects/${projectId}/feedback`,
    ]) {
      const check = await req(baseUrl, ep, { cookie: aliceCookie });
      assert.equal(check.response.status, 200, `Android-compatible endpoint ${ep} must stay 200`);
    }

    console.log('writer lock timeout & compatibility test passed');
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
