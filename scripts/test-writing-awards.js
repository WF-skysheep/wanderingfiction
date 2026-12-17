const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const {
  WRITING_AWARD_CATALOG,
  beijingDateKey,
  computeWritingStreaks,
} = require('../aliyun-backend/wf-shared');

async function request(baseUrl, reqPath, options = {}) {
  const response = await fetch(`${baseUrl}${reqPath}`, {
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
  return { response, data };
}

function shiftDateKey(baseKey, deltaDays) {
  const [y, m, d] = baseKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

async function main() {
  // 1. Catalog invariants (up to 500,000 effective words and 365 streak days).
  const wordTiers = WRITING_AWARD_CATALOG.filter((item) => item.track === 'words');
  const streakTiers = WRITING_AWARD_CATALOG.filter((item) => item.track === 'streak');
  assert.equal(wordTiers.length, 9);
  assert.equal(streakTiers.length, 7);
  assert.equal(wordTiers[0].threshold, 500);
  assert.equal(wordTiers.at(-1).threshold, 500000);
  assert.equal(streakTiers[0].threshold, 3);
  assert.equal(streakTiers.at(-1).threshold, 365);

  // 2. Streak calculation unit tests (yesterday grace + 365-day continuous run).
  const today = beijingDateKey();
  const fullYearDays = Array.from({ length: 365 }, (_, i) => shiftDateKey(today, -365 + i));
  const fullYearStreak = computeWritingStreaks(fullYearDays, today);
  assert.equal(fullYearStreak.longestStreak, 365);
  assert.equal(fullYearStreak.currentStreak, 365); // ended yesterday -> still active today!
  const staleStreak = computeWritingStreaks([shiftDateKey(today, -5), shiftDateKey(today, -4), shiftDateKey(today, -3)], today);
  assert.equal(staleStreak.longestStreak, 3);
  assert.equal(staleStreak.currentStreak, 0);

  // 3. Full end-to-end DB migration backfill + live unlock + anti-abuse + equip propagation.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-awards-'));
  const dbPath = path.join(tmpDir, 'wf.db');
  let db = openDatabase(dbPath);
  runMigrations(db);

  // Seed a historical user + project + 3 consecutive days of continuations BEFORE re-running migration backfill.
  const userId = 'u-history';
  const projId = 'p-history';
  const d3 = `${shiftDateKey(today, -3)} 10:00:00`;
  const d2 = `${shiftDateKey(today, -2)} 14:30:00`;
  const d1 = `${shiftDateKey(today, -1)} 20:15:00`;
  db.prepare(
    `INSERT INTO users (id, username, password_hash, role, created_at)
     VALUES (?, 'hist_author', 'x', 'user', ?)`
  ).run(userId, d3);
  db.prepare(
    `INSERT INTO projects (id, name, status, creator_id, created_at, updated_at)
     VALUES (?, '历史长卷', 'in_progress', ?, ?, ?)`
  ).run(projId, userId, d3, d1);
  // 200 + 200 + 100 effective chars with spaces/full-width spaces/newlines = exactly 500 effective chars across 3 consecutive days.
  db.prepare(
    `INSERT INTO continuations (id, project_id, author_id, content, seq, created_at)
     VALUES (?, ?, ?, ?, 1, ?), (?, ?, ?, ?, 2, ?), (?, ?, ?, ?, 3, ?)`
  ).run(
    'c-h1', projId, userId, `　${'海'.repeat(200)}\n  `, d3,
    'c-h2', projId, userId, `  ${'风'.repeat(200)}\t`, d2,
    'c-h3', projId, userId, `${'灯'.repeat(100)}\n　`, d1
  );

  // Re-run migrations to verify silent idempotent historical backfill!
  runMigrations(db);
  const backfilled = db
    .prepare('SELECT award_key FROM creator_writing_awards WHERE user_id = ? ORDER BY award_key')
    .all(userId)
    .map((r) => r.award_key);
  assert.deepEqual(backfilled, ['streak_3', 'words_500']);
  // Historical backfill must NOT spam messages table.
  assert.equal(
    db.prepare("SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND kind = 'award'").get(userId).c,
    0
  );

  const app = createApp({ db, aiProvider: { name: 'test' } });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Health endpoint advertises writingAwards.
    let res = await request(baseUrl, '/wf/api/health');
    assert.equal(res.response.status, 200);
    assert.equal(res.data.writingAwards, true);

    // Unauthenticated access blocked.
    res = await request(baseUrl, '/wf/api/writing-awards/me');
    assert.equal(res.response.status, 401);

    // Register & login a live author.
    res = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      body: { username: 'novelist', password: 'password123' },
    });
    assert.equal(res.response.status, 200);
    res = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      body: { username: 'novelist', password: 'password123' },
    });
    assert.equal(res.response.status, 200);
    const cookie = res.response.headers.get('set-cookie');
    const novelistId = res.data.user.id;

    // Initial state: 0 words, 0 unlocked, next word award is words_500.
    res = await request(baseUrl, '/wf/api/writing-awards/me', { headers: { Cookie: cookie } });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.summary.totalWords, 0);
    assert.equal(res.data.summary.unlockedCount, 0);
    assert.equal(res.data.summary.totalCount, 16);
    assert.equal(res.data.summary.nextWordAward.key, 'words_500');
    assert.equal(res.data.summary.nextStreakAward.key, 'streak_3');

    // Cannot equip an unearned title (403) or unknown key (400).
    res = await request(baseUrl, '/wf/api/writing-awards/equip', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { awardKey: 'words_500000' },
    });
    assert.equal(res.response.status, 403);
    res = await request(baseUrl, '/wf/api/writing-awards/equip', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { awardKey: 'nonexistent_key' },
    });
    assert.equal(res.response.status, 400);

    // Create project with 450 effective chars + 200 spaces/newlines -> should NOT unlock words_500!
    res = await request(baseUrl, '/wf/api/projects', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        name: '星空航道',
        openingMode: 'manual',
        openingText: `${'星'.repeat(450)}${'　 \n'.repeat(60)}`,
      },
    });
    assert.equal(res.response.status, 200);
    const liveProjId = res.data.projectId;
    assert.deepEqual(res.data.newlyUnlockedAwards, []);

    const home = async () => (await request(baseUrl, '/wf/api/auth/me?overview=1', { headers: { Cookie: cookie } })).data.overview;
    assert.equal((await request(baseUrl, '/wf/api/auth/me', { headers: { Cookie: cookie } })).data.overview, undefined);
    const initialHome = await home();
    assert.equal(initialHome.date, today);
    assert.equal(initialHome.todayWords, 450);
    assert.deepEqual(initialHome.day, { total: 0, done: 0 });
    // 练笔工坊概览为纯增量字段：首页进度原有字段不变。
    assert.deepEqual(initialHome.practice, { todayCompletedCount: 0, todayDailyTotal: 3, inkBalance: 0 });
    const originalTime = db.prepare('SELECT created_at FROM continuations WHERE project_id = ?').get(liveProjId).created_at;
    const changeTime = db.prepare('UPDATE continuations SET created_at = ? WHERE project_id = ?');
    changeTime.run(shiftDateKey(today, -1) + 'T16:00:00Z', liveProjId);
    assert.equal((await home()).todayWords, 450, '北京零点');
    changeTime.run(today + 'T16:00:00Z', liveProjId);
    assert.equal((await home()).todayWords, 0, '北京时间明日');
    changeTime.run(originalTime, liveProjId);

    // Claim & continue with 1,600 effective chars -> crosses BOTH words_500 and words_2000 (total 2,050)!
    res = await request(baseUrl, `/wf/api/projects/${liveProjId}/claim`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(res.response.status, 200);
    res = await request(baseUrl, `/wf/api/projects/${liveProjId}/continue`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { content: `${'夜'.repeat(1600)}\n　` },
    });
    assert.equal(res.response.status, 200);
    assert.deepEqual(
      res.data.newlyUnlockedAwards.map((item) => item.key),
      ['words_500', 'words_2000']
    );

    // Verify notification created with kind='award' and action='awards'.
    res = await request(baseUrl, '/wf/api/messages', { headers: { Cookie: cookie } });
    assert.equal(res.response.status, 200);
    const awardMsgsBefore = res.data.messages.filter((m) => m.kind === 'award');
    assert.equal(awardMsgsBefore.length, 1);
    assert.equal(awardMsgsBefore[0].action, 'awards');

    // Anti-abuse: delete the last continuation (1,600 chars) -> totalWords drops to 450, unlocked awards stay intact.
    res = await request(baseUrl, `/wf/api/projects/${liveProjId}`, { headers: { Cookie: cookie } });
    const secondLineId = res.data.project.continuations[1].id;
    res = await request(baseUrl, `/wf/api/continuations/${secondLineId}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(res.response.status, 200);

    res = await request(baseUrl, '/wf/api/writing-awards/me', { headers: { Cookie: cookie } });
    assert.equal(res.data.summary.totalWords, 450);
    assert.equal(res.data.summary.unlockedCount, 2);

    // Republish 1,600 chars -> must NOT unlock words_500 / words_2000 a second time or send duplicate notification!
    await request(baseUrl, `/wf/api/projects/${liveProjId}/claim`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    res = await request(baseUrl, `/wf/api/projects/${liveProjId}/continue`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { content: '潮'.repeat(1600) },
    });
    assert.equal(res.response.status, 200);
    assert.deepEqual(res.data.newlyUnlockedAwards, []);
    res = await request(baseUrl, '/wf/api/messages', { headers: { Cookie: cookie } });
    assert.equal(res.data.messages.filter((m) => m.kind === 'award').length, 1);

    // Revise the second paragraph to 4,600 chars -> total reaches 5,050, unlocking words_5000 once!
    res = await request(baseUrl, `/wf/api/projects/${liveProjId}`, { headers: { Cookie: cookie } });
    const latestLineId = res.data.project.continuations[1].id;
    res = await request(
      baseUrl,
      `/wf/api/projects/${liveProjId}/continuations/${latestLineId}/revisions`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
        body: {
          content: '卷'.repeat(4600),
          note: '扩写高潮段落',
          baseRevisionCount: 0,
        },
      }
    );
    assert.equal(res.response.status, 200);
    assert.deepEqual(
      res.data.newlyUnlockedAwards.map((item) => item.key),
      ['words_5000']
    );

    // Equip words_5000 and verify propagation to workspace, community profile, creators list, and project continuations.
    res = await request(baseUrl, '/wf/api/writing-awards/equip', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { awardKey: 'words_5000' },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.equippedAward.key, 'words_5000');
    assert.equal(res.data.equippedAward.title, '行文成卷');

    res = await request(baseUrl, '/wf/api/creator/workspace', { headers: { Cookie: cookie } });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.workspace.writingAwards.totalWords, 5050);
    assert.equal(res.data.workspace.writingAwards.equippedAward.key, 'words_5000');
    assert.equal(res.data.workspace.writingAwards.nextWordAward.key, 'words_10000');

    res = await request(baseUrl, `/wf/api/community/creators/${novelistId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.profile.stats.words, 5050);
    assert.equal(res.data.profile.stats.currentStreak, 1);
    assert.equal(res.data.profile.equippedAward.key, 'words_5000');
    assert.deepEqual(
      res.data.profile.awards.map((item) => item.key),
      ['words_500', 'words_2000', 'words_5000']
    );

    res = await request(baseUrl, '/wf/api/community/creators', { headers: { Cookie: cookie } });
    assert.equal(res.response.status, 200);
    const listSelf = res.data.creators.find((c) => c.id === novelistId);
    assert.equal(listSelf.stats.words, 5050);
    assert.equal(listSelf.equippedAward.key, 'words_5000');

    res = await request(baseUrl, `/wf/api/projects/${liveProjId}`, { headers: { Cookie: cookie } });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.project.continuations[0].authorAward.key, 'words_5000');
    assert.equal(res.data.project.continuations[0].authorAward.title, '行文成卷');

    // Unequip title and verify clean removal.
    res = await request(baseUrl, '/wf/api/writing-awards/equip', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { awardKey: '' },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.equippedAward, null);

    res = await request(baseUrl, `/wf/api/projects/${liveProjId}`, { headers: { Cookie: cookie } });
    assert.equal(res.data.project.continuations[0].authorAward, null);

    console.log('writing awards test passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
