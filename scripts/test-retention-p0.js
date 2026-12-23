'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { createAIProvider } = require('../aliyun-backend/ai-provider');
const { createEmailProvider } = require('../aliyun-backend/email-provider');
const { beijingDateKey } = require('../aliyun-backend/wf-shared');

async function request(baseUrl, reqPath, options = {}) {
  const response = await fetch(baseUrl + reqPath, {
    method: options.method || 'GET',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { response, data, status: response.status };
}

function cookieFrom(response) {
  const raw = response.headers.get('set-cookie') || '';
  return raw.split(';')[0];
}

async function registerUser(baseUrl, db, username, email) {
  const reg = await request(baseUrl, '/wf/api/auth/register', {
    method: 'POST',
    body: { username, password: 'Password123!' },
  });
  assert.equal(reg.status, 200, `register ${username}: ${JSON.stringify(reg.data)}`);
  const login = await request(baseUrl, '/wf/api/auth/login', {
    method: 'POST',
    body: { username, password: 'Password123!' },
  });
  assert.equal(login.status, 200, `login ${username}: ${JSON.stringify(login.data)}`);
  const cookie = cookieFrom(login.response);
  if (email) {
    db.prepare('UPDATE users SET email = ?, email_normalized = ? WHERE id = ?')
      .run(email, email.toLowerCase(), login.data.user.id);
  }
  return { user: login.data.user, cookie };
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-p0-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const db = openDatabase(dbPath);
  runMigrations(db);

  const emailProvider = createEmailProvider({ WF_EMAIL_PROVIDER: 'mock' });
  const aiProvider = createAIProvider({ WF_AI_PROVIDER: 'mock' });
  const app = createApp({
    db,
    aiProvider,
    emailProvider,
    requireRegisterEmail: false,
    requireEmailBinding: false,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const alice = await registerUser(baseUrl, db, 'alice_p0', 'alice@example.com');
    const bob = await registerUser(baseUrl, db, 'bob_p0', 'bob@example.com');
    const carol = await registerUser(baseUrl, db, 'carol_p0', 'carol@example.com');

    // ========== P0-3: Life auto-trigger setup ==========
    const today = beijingDateKey();
    const badTrigger = await request(baseUrl, `/wf/api/life/day/${today}/daily`, {
      method: 'POST',
      headers: { Cookie: alice.cookie },
      body: { title: '坏联动', points: 10, repeat: 'daily', autoTrigger: 'invalid_trigger' },
    });
    assert.equal(badTrigger.status, 400);

    const novelDaily = await request(baseUrl, `/wf/api/life/day/${today}/daily`, {
      method: 'POST',
      headers: { Cookie: alice.cookie },
      body: { title: '每日写小说', points: 15, repeat: 'daily', autoTrigger: 'novel_publish' },
    });
    assert.equal(novelDaily.status, 200);
    assert.equal(novelDaily.data.day.items[0].autoTrigger, 'novel_publish');

    const practiceDaily = await request(baseUrl, `/wf/api/life/day/${today}/daily`, {
      method: 'POST',
      headers: { Cookie: alice.cookie },
      body: { title: '每日练笔一题', points: 20, repeat: 'daily', autoTrigger: 'practice_grade' },
    });
    assert.equal(practiceDaily.status, 200);

    // Create a story -> should auto-complete '每日写小说' ONLY (not practice task)
    const createStory = await request(baseUrl, '/wf/api/projects', {
      method: 'POST',
      headers: { Cookie: alice.cookie },
      body: {
        name: '夜雨渡口',
        openingMode: 'manual',
        openingText: '雨水从青石码头一路滚进江面，渡船的油灯在雾里微微晃动，像一枚不肯熄灭的旧印章。',
      },
    });
    assert.equal(createStory.status, 200);
    assert.equal(createStory.data.syncedLifeTasks.length, 1);
    assert.equal(createStory.data.syncedLifeTasks[0].title, '每日写小说');
    assert.equal(createStory.data.syncedLifeTasks[0].points, 15);
    const projectId = createStory.data.projectId;

    // Verify life day earned & completion state updated, while ink balance stayed 0 (strict economy isolation)
    const lifeDayAfterNovel = await request(baseUrl, `/wf/api/life/day/${today}`, {
      headers: { Cookie: alice.cookie },
    });
    assert.equal(lifeDayAfterNovel.status, 200);
    assert.equal(lifeDayAfterNovel.data.day.earned.daily, 15);
    const novelItem = lifeDayAfterNovel.data.day.items.find((i) => i.title === '每日写小说');
    const practiceItem = lifeDayAfterNovel.data.day.items.find((i) => i.title === '每日练笔一题');
    assert.ok(novelItem.doneAt, 'novel_publish linked task should be done');
    assert.equal(practiceItem.doneAt, null, 'practice_grade linked task should still be pending');

    // Submit a practice attempt -> should auto-complete '每日练笔一题'
    const practiceHome = await request(baseUrl, '/wf/api/practice/home', {
      headers: { Cookie: alice.cookie },
    });
    assert.equal(practiceHome.status, 200);
    const promptId = practiceHome.data.dailyPrompts[0].id;
    const practiceText = '钟楼的指针停在九点一刻，雨水顺着铁栏杆滑落，在石阶上砸出细密的回声。她攥紧衣袖里的半截旧票根，忽然听见身后传来熟悉的脚步声。那人没有打伞，肩头湿透，却仍像三年前一样先把热茶递了过来，低声问她还记不记得这班末班车。' +
      '站台尽头的雾色慢慢散开，远处铁轨传来低沉的震动，两人在昏黄的灯光里对视片刻，谁也没有先提那封未曾寄出的信。';
    const gradeRes = await request(baseUrl, `/wf/api/practice/prompts/${promptId}/submit`, {
      method: 'POST',
      headers: { Cookie: alice.cookie },
      body: { content: practiceText },
    });
    assert.equal(gradeRes.status, 200, JSON.stringify(gradeRes.data));
    assert.equal(gradeRes.data.syncedLifeTasks.length, 1);
    assert.equal(gradeRes.data.syncedLifeTasks[0].title, '每日练笔一题');
    assert.equal(gradeRes.data.syncedLifeTasks[0].points, 20);

    const lifeDayAfterPractice = await request(baseUrl, `/wf/api/life/day/${today}`, {
      headers: { Cookie: alice.cookie },
    });
    assert.equal(lifeDayAfterPractice.data.day.earned.daily, 35);
    const aliceShop = await request(baseUrl, '/wf/api/life/shop', {
      headers: { Cookie: alice.cookie },
    });
    assert.equal(aliceShop.data.wallet.daily, 35);

    // ========== P0-4: Cloud reading progress & paragraph applause ==========
    const detail1 = await request(baseUrl, `/wf/api/projects/${projectId}`, {
      headers: { Cookie: bob.cookie },
    });
    assert.equal(detail1.status, 200);
    const line1Id = detail1.data.project.continuations[0].id;

    // Bob subscribes to story & saves reading progress at line 1 (read to end)
    await request(baseUrl, `/wf/api/projects/${projectId}/subscription`, {
      method: 'POST',
      headers: { Cookie: bob.cookie },
      body: {},
    });
    const saveProgress = await request(baseUrl, `/wf/api/projects/${projectId}/reading-progress`, {
      method: 'PUT',
      headers: { Cookie: bob.cookie },
      body: {
        continuationId: line1Id,
        segmentIndex: 0,
        paragraphIndex: 0,
        offsetRatio: 1,
        endContinuationId: line1Id,
      },
    });
    assert.equal(saveProgress.status, 200);
    assert.equal(saveProgress.data.unreadContinuationCount, 0);

    // Applause: Alice cannot applaud her own line
    const selfApplause = await request(baseUrl, `/wf/api/continuations/${line1Id}/applause`, {
      method: 'POST',
      headers: { Cookie: alice.cookie },
      body: {},
    });
    assert.equal(selfApplause.status, 400);

    // Bob applauds line 1 -> count 1, does NOT queue email digest
    const bobApplause1 = await request(baseUrl, `/wf/api/continuations/${line1Id}/applause`, {
      method: 'POST',
      headers: { Cookie: bob.cookie },
      body: {},
    });
    assert.equal(bobApplause1.status, 200);
    assert.equal(bobApplause1.data.applauded, true);
    assert.equal(bobApplause1.data.applauseCount, 1);
    const queuedAfterApplause = db.prepare('SELECT COUNT(*) AS n FROM email_digest_queue').get().n;
    assert.equal(queuedAfterApplause, 0, 'applause must not spam email digest queue');

    // Toggle off and back on
    const bobApplauseOff = await request(baseUrl, `/wf/api/continuations/${line1Id}/applause`, {
      method: 'POST',
      headers: { Cookie: bob.cookie },
      body: {},
    });
    assert.equal(bobApplauseOff.data.applauded, false);
    assert.equal(bobApplauseOff.data.applauseCount, 0);
    await request(baseUrl, `/wf/api/continuations/${line1Id}/applause`, {
      method: 'POST',
      headers: { Cookie: bob.cookie },
      body: {},
    });

    // ========== P0-2: Handoff invite & handoff note ==========
    const claimBob = await request(baseUrl, `/wf/api/projects/${projectId}/claim`, {
      method: 'POST',
      headers: { Cookie: bob.cookie },
      body: {},
    });
    assert.equal(claimBob.status, 200);

    const invitees = await request(baseUrl, `/wf/api/projects/${projectId}/relay-invitees`, {
      headers: { Cookie: bob.cookie },
    });
    assert.equal(invitees.status, 200);
    assert.ok(invitees.data.candidates.some((c) => c.id === alice.user.id));
    assert.ok(!invitees.data.candidates.some((c) => c.id === bob.user.id));

    // Reject too-long handoff note (>80 chars)
    const tooLongNote = await request(baseUrl, `/wf/api/projects/${projectId}/continue`, {
      method: 'POST',
      headers: { Cookie: bob.cookie },
      body: { content: '测试续写内容', handoffNote: '字'.repeat(81) },
    });
    assert.equal(tooLongNote.status, 400);

    // Reject self invite
    const selfInvite = await request(baseUrl, `/wf/api/projects/${projectId}/continue`, {
      method: 'POST',
      headers: { Cookie: bob.cookie },
      body: { content: '测试续写内容', inviteUserId: bob.user.id },
    });
    assert.equal(selfInvite.status, 400);

    // Bob publishes continuation with handoffNote + invites Carol
    const contRes = await request(baseUrl, `/wf/api/projects/${projectId}/continue`, {
      method: 'POST',
      headers: { Cookie: bob.cookie },
      body: {
        content: '船夫抬眼看了一眼岸边的旧钟，慢悠悠把竹篙点进黑水里，说今晚最后一位客人还没上船。',
        handoffNote: '这里埋了旧怀表的伏笔，下一棒可以揭晓来客身份。',
        inviteUserId: carol.user.id,
      },
    });
    assert.equal(contRes.status, 200);
    assert.equal(contRes.data.invitedUser.id, carol.user.id);

    // Carol views detail BEFORE claiming -> sees hasNote=true & invitedUserId=carol, but note is hidden until claim
    const carolBeforeClaim = await request(baseUrl, `/wf/api/projects/${projectId}`, {
      headers: { Cookie: carol.cookie },
    });
    assert.equal(carolBeforeClaim.data.project.latestHandoff.hasNote, true);
    assert.equal(carolBeforeClaim.data.project.latestHandoff.invitedUserId, carol.user.id);
    assert.equal(carolBeforeClaim.data.project.latestHandoff.note, '');

    // Carol claims pen -> NOW sees the handoff note
    const claimCarol = await request(baseUrl, `/wf/api/projects/${projectId}/claim`, {
      method: 'POST',
      headers: { Cookie: carol.cookie },
      body: {},
    });
    assert.equal(claimCarol.status, 200);
    const carolAfterClaim = await request(baseUrl, `/wf/api/projects/${projectId}`, {
      headers: { Cookie: carol.cookie },
    });
    assert.equal(
      carolAfterClaim.data.project.latestHandoff.note,
      '这里埋了旧怀表的伏笔，下一棒可以揭晓来客身份。'
    );

    // Check unreadContinuationCount for Bob (was at line 1, now 2 lines exist -> unread = 1)
    const bobLobby = await request(baseUrl, '/wf/api/projects?summary=1', {
      headers: { Cookie: bob.cookie },
    });
    const bobProjSummary = bobLobby.data.projects.find((p) => p.id === projectId);
    assert.equal(bobProjSummary.unreadContinuationCount, 1);
    const bobSubs = await request(baseUrl, '/wf/api/community/subscriptions', {
      headers: { Cookie: bob.cookie },
    });
    assert.equal(bobSubs.data.subscriptions[0].unreadContinuationCount, 1);

    // Clear reading progress works
    const clearProg = await request(baseUrl, `/wf/api/projects/${projectId}/reading-progress`, {
      method: 'DELETE',
      headers: { Cookie: bob.cookie },
    });
    assert.equal(clearProg.status, 200);

    // ========== P0-1: Email digest, preferences, unsubscribe, weekly letter ==========
    // Bob's continuation queued digest events for Alice (creator) and Carol (handoff invitee)
    const flushRes = await app.emailDigest.flushEventDigests({ force: true });
    assert.equal(flushRes.sentUsers, 2);
    const carolEmail = emailProvider.sentEmails.find((e) => e.to === 'carol@example.com');
    assert.ok(carolEmail, 'Carol should receive handoff digest email');
    assert.match(carolEmail.subject, /递笔/);
    assert.match(carolEmail.text, /一键退订/);

    // Verify one-click unsubscribe via token in email
    const tokenMatch = carolEmail.text.match(/token=([a-f0-9]+)/i);
    assert.ok(tokenMatch, 'unsubscribe token should be in email text');
    const unsubRes = await request(
      baseUrl,
      `/wf/api/email/unsubscribe?token=${tokenMatch[1]}&scope=events&format=json`
    );
    assert.equal(unsubRes.status, 200);
    assert.equal(unsubRes.data.eventDigestEnabled, false);
    assert.equal(unsubRes.data.weeklyLetterEnabled, true);

    // Invalid token returns 400
    const badUnsub = await request(baseUrl, '/wf/api/email/unsubscribe?token=invalid_token_12345&format=json');
    assert.equal(badUnsub.status, 400);

    // Profile exposes emailPreferences and POST updates it
    const carolProfile = await request(baseUrl, '/wf/api/community/profile?projects=0', {
      headers: { Cookie: carol.cookie },
    });
    assert.equal(carolProfile.data.emailPreferences.emailBound, true);
    assert.equal(carolProfile.data.emailPreferences.eventDigestEnabled, false);
    assert.equal(carolProfile.data.emailPreferences.weeklyLetterEnabled, true);

    const updatePrefs = await request(baseUrl, '/wf/api/community/email-preferences', {
      method: 'POST',
      headers: { Cookie: carol.cookie },
      body: { eventDigestEnabled: true, weeklyLetterEnabled: false },
    });
    assert.equal(updatePrefs.status, 200);
    assert.equal(updatePrefs.data.emailPreferences.eventDigestEnabled, true);
    assert.equal(updatePrefs.data.emailPreferences.weeklyLetterEnabled, false);

    // Weekly letter: sends to Alice & Bob (who had activity), skips Carol (disabled) and deduplicates same week
    const weekly1 = await app.emailDigest.sendWeeklyLetters({ force: true, weekKey: '2026-W52' });
    assert.equal(weekly1.sentUsers, 2);
    const aliceWeekly = emailProvider.sentEmails.find(
      (e) => e.to === 'alice@example.com' && e.purpose === 'weekly_letter'
    );
    assert.ok(aliceWeekly, 'Alice should receive weekly letter');
    assert.match(aliceWeekly.text, /流浪小说/);
    assert.match(aliceWeekly.text, /练笔工坊/);
    assert.match(aliceWeekly.text, /人生进度条/);
    assert.ok(
      !emailProvider.sentEmails.some((e) => e.to === 'carol@example.com' && e.purpose === 'weekly_letter'),
      'Carol disabled weekly letter so should not receive it'
    );
    const weekly2 = await app.emailDigest.sendWeeklyLetters({ force: true, weekKey: '2026-W52' });
    assert.equal(weekly2.sentUsers, 0, 'Weekly letter must not duplicate in the same week');

    console.log('P0 retention test passed.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
