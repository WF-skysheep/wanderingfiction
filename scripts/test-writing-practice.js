const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { createAIProvider, PracticeAIUnavailableError } = require('../aliyun-backend/ai-provider');
const {
  gradeFromScore,
  computePracticeInk,
  resolveDailyPromptPlan,
  THEME_PERKS,
  TITLE_PERKS,
  NAMECARD_PERKS,
  BOOST_TIERS,
  GIFT_CATALOG,
  BUILTIN_THEMES,
  DAILY_PROMPT_SLOTS,
  MAX_PRACTICE_ATTEMPTS_PER_PROMPT,
  MIN_PRACTICE_EFFECTIVE_CHARS,
  MAX_PRACTICE_EFFECTIVE_CHARS,
  MAX_PRACTICE_RAW_CHARS,
  MAX_PRACTICE_INSPIRATION_LENGTH,
  MAX_DAILY_GIFT_INK_TO_SAME_AUTHOR,
  PROJECT_BOOST_COOLDOWN_HOURS,
} = require('../aliyun-backend/practice-catalog');
const { nowIso, beijingDateKey } = require('../aliyun-backend/wf-shared');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function startApp(db, options = {}) {
  const app = createApp({ db, ...options });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: 'http://127.0.0.1:' + port };
}

async function registerAndLogin(baseUrl, username) {
  const reg = await request(baseUrl, '/wf/api/auth/register', {
    method: 'POST',
    body: { username, password: 'password123' },
  });
  assert.equal(reg.status, 200, 'register failed: ' + JSON.stringify(reg.data));
  const login = await request(baseUrl, '/wf/api/auth/login', {
    method: 'POST',
    body: { username, password: 'password123' },
  });
  assert.equal(login.status, 200, 'login failed: ' + JSON.stringify(login.data));
  return { cookie: login.response.headers.get('set-cookie'), userId: login.data.user.id, username };
}

function seedInk(db, userId, amount) {
  const t = nowIso();
  db.prepare(
    'INSERT INTO ink_accounts (user_id, balance, total_earned, total_spent, updated_at) VALUES (?, ?, ?, 0, ?) ' +
    'ON CONFLICT(user_id) DO UPDATE SET balance = balance + excluded.balance, ' +
    'total_earned = total_earned + excluded.total_earned, updated_at = excluded.updated_at'
  ).run(userId, amount, amount, t);
  const balance = Number(db.prepare('SELECT balance FROM ink_accounts WHERE user_id = ?').get(userId).balance || 0);
  db.prepare(
    "INSERT INTO ink_ledger (id, user_id, delta, balance_after, kind, ref_type, ref_id, note, created_at) " +
    "VALUES (?, ?, ?, ?, 'admin_adjust', 'test', '', '测试注入', ?)"
  ).run(randomUUID(), userId, amount, balance, t);
  return balance;
}

function insertPrompt(db, { ownerId, difficulty = 'beginner', title = '测试题', passage, skill = 'general', genre = 'urban' }) {
  const id = randomUUID();
  db.prepare(
    'INSERT INTO practice_prompts ' +
    "(id, source, date_key, slot, owner_id, genre, skill, difficulty, inspiration, title, passage, focus_tip, created_at) " +
    "VALUES (?, 'custom', ?, 0, ?, ?, ?, ?, '', ?, ?, '训练要点：自然承接引文。', ?)"
  ).run(id, beijingDateKey(), ownerId, genre, skill, difficulty, title, passage, nowIso());
  return id;
}

function fixedGradeProvider(inner, score) {
  return {
    name: 'mock',
    generatePracticePrompt: (input) => inner.generatePracticePrompt(input),
    async gradePracticeSubmission(input) {
      const note = Number(input?.attemptNo) > 1 ? '相比上一稿有改进。' : '';
      return {
        score,
        grade: gradeFromScore(score),
        dimensions: { coherence: score, focus: score, imagery: score, emotion: score, pacing: score },
        summary: '固定评分测试',
        highlights: ['「亮句」——细节到位。'],
        suggestions: [{ quote: '原句', issue: '问题', advice: '建议' }],
        rewrites: [{ original: '原句', improved: '改写句', reason: '原因' }],
        progressNote: note,
      };
    },
  };
}

function countingProvider(inner) {
  const counts = { prompt: 0, grade: 0 };
  return {
    name: 'mock',
    counts,
    async generatePracticePrompt(input) {
      counts.prompt += 1;
      await sleep(40);
      return inner.generatePracticePrompt(input);
    },
    async gradePracticeSubmission(input) {
      counts.grade += 1;
      return inner.gradePracticeSubmission(input);
    },
  };
}

const WEAK_TAIL = '她下了车。街上很安静。她走了很久，才看见一盏灯。她想起很多年前的事，心里有点难过。她不知道自己该去哪里。' +
  '她在路口站了一会儿，然后继续往前走。路边的店铺都关着门。她想，也许明天会好一点。明天之后呢，她也不知道。她只是把铁盒抱得更紧了一些。';
const RICH_TAIL = '她终于还是按下了下车铃。车门打开的瞬间，冷风裹着江水的潮气灌进车厢，她把铁盒抱得更紧了一些。' +
  '桥头的路灯忽明忽暗，像是有人在远处一下一下地敲着开关。“这趟车早就不在那个站停了。”她在心里把司机的话又念了一遍，脚步却没有停。' +
  '站台早就拆了，原地只剩一块被磨得发亮的水泥台子，边缘还留着当年检票口的两道槽。她蹲下来，用指腹摸了摸那两道槽，指尖触到一片冰凉。' +
  '忽然听见身后有人踩碎了一地薄冰，那声音很轻，却让她握紧铁盒的手一下子出了汗。她没有回头，只是低声问了一句：“你也收到那张票了吗？”' +
  '风把她的声音吹散在对岸的黑暗里，没有人回答，只有桥下的水声忽然停了。她在原地站了很久，直到那盏灯重新亮起来。';

async function main() {
  // ---------------------------------------------------------------
  // 1. 领域目录与墨滴换算（纯函数）
  // ---------------------------------------------------------------
  assert.equal(gradeFromScore(90), 'S');
  assert.equal(gradeFromScore(89), 'A');
  assert.equal(gradeFromScore(80), 'A');
  assert.equal(gradeFromScore(79), 'B');
  assert.equal(gradeFromScore(70), 'B');
  assert.equal(gradeFromScore(69), 'C');
  assert.equal(gradeFromScore(60), 'C');
  assert.equal(gradeFromScore(59), 'D');

  assert.equal(computePracticeInk(59, 'beginner'), 0);
  assert.equal(computePracticeInk(60, 'beginner'), 10);
  assert.equal(computePracticeInk(70, 'beginner'), 20);
  assert.equal(computePracticeInk(80, 'beginner'), 30);
  assert.equal(computePracticeInk(85, 'beginner'), 40);
  assert.equal(computePracticeInk(92, 'beginner'), 52);
  assert.equal(computePracticeInk(100, 'beginner'), 60);
  assert.equal(computePracticeInk(100, 'intermediate'), 72);
  assert.equal(computePracticeInk(100, 'challenge'), 90);
  assert.equal(computePracticeInk(70, 'intermediate'), 24);
  assert.equal(computePracticeInk(70, 'challenge'), 30);

  assert.equal(THEME_PERKS.length, 4);
  assert.equal(TITLE_PERKS.length, 5);
  assert.equal(NAMECARD_PERKS.length, 3);
  assert.equal(BOOST_TIERS.length, 2);
  assert.equal(GIFT_CATALOG.length, 4);
  assert.deepEqual([...BUILTIN_THEMES], ['night', 'paper']);
  assert.equal(MAX_PRACTICE_ATTEMPTS_PER_PROMPT, 3);
  assert.equal(MIN_PRACTICE_EFFECTIVE_CHARS, 100);
  assert.equal(MAX_PRACTICE_EFFECTIVE_CHARS, 1500);
  assert.equal(MAX_PRACTICE_RAW_CHARS, 4000);
  assert.equal(MAX_PRACTICE_INSPIRATION_LENGTH, 120);
  assert.equal(MAX_DAILY_GIFT_INK_TO_SAME_AUTHOR, 200);
  assert.equal(PROJECT_BOOST_COOLDOWN_HOURS, 24);

  const plan = resolveDailyPromptPlan('2026-12-17');
  assert.equal(plan.length, DAILY_PROMPT_SLOTS);
  assert.deepEqual(plan.map((item) => item.slot), [1, 2, 3]);
  assert.equal(new Set(plan.map((item) => item.genre)).size, 3, '每日三题题材各不相同');
  assert.equal(new Set(plan.map((item) => item.skill)).size, 3, '每日三题专项各不相同');
  assert.deepEqual(plan.map((item) => item.difficulty).sort(), ['beginner', 'challenge', 'intermediate']);
  assert.deepEqual(resolveDailyPromptPlan('2026-12-17'), plan, '同一日期确定性轮换');
  assert.notDeepEqual(resolveDailyPromptPlan('2026-12-18'), plan, '不同日期轮换不同');

  // ---------------------------------------------------------------
  // 2. 数据库与多应用实例
  // ---------------------------------------------------------------
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-practice-'));
  const db = openDatabase(path.join(tmpDir, 'wf.db'));
  runMigrations(db);
  runMigrations(db); // 迁移幂等

  const tables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (" +
    "'practice_prompts','practice_sessions','practice_attempts','practice_ai_usage','ink_accounts'," +
    "'ink_ledger','user_unlocked_perks','project_boosts','continuation_gifts')"
  ).all().map((row) => row.name).sort();
  assert.equal(tables.length, 9, '9 张新表齐备');
  const profileCols = db.prepare('PRAGMA table_info(creator_profiles)').all().map((row) => row.name);
  for (const column of ['equipped_practice_title_key', 'equipped_namecard_key', 'active_theme_key']) {
    assert.ok(profileCols.includes(column), 'creator_profiles 缺少列 ' + column);
  }

  const mockProvider = createAIProvider({ WF_AI_PROVIDER: 'mock' });
  const counting = countingProvider(mockProvider);
  const failingProvider = {
    name: 'deepseek',
    async generatePracticePrompt() {
      throw new PracticeAIUnavailableError('AI 出题服务暂时繁忙，请稍后重试');
    },
    async gradePracticeSubmission() {
      throw new PracticeAIUnavailableError('AI 批改服务暂时繁忙，已为你保留草稿，请稍后重试');
    },
  };

  const apps = [];
  const appMain = await startApp(db, { aiProvider: counting });
  const appOtherTab = await startApp(db, { aiProvider: counting });
  const appFail = await startApp(db, { aiProvider: failingProvider });
  const appTight = await startApp(db, { aiProvider: mockProvider, maxDailyPracticeGrades: 1, maxDailyCustomPrompts: 2 });
  const appFixed = await startApp(db, { aiProvider: fixedGradeProvider(mockProvider, 100), maxDailyPracticeGrades: 1000 });
  const appGate = await startApp(db, { aiProvider: mockProvider, requireEmailBinding: true });
  let releaseGrade = null;
  let gradeCallCount = 0;
  const appSlow = await startApp(db, {
    aiProvider: {
      name: 'mock',
      generatePracticePrompt: (input) => mockProvider.generatePracticePrompt(input),
      async gradePracticeSubmission(input) {
        gradeCallCount += 1;
        await new Promise((resolve) => { releaseGrade = resolve; });
        return mockProvider.gradePracticeSubmission(input);
      },
    },
  });
  apps.push(appMain, appOtherTab, appFail, appTight, appFixed, appGate, appSlow);

  try {
    const base = appMain.baseUrl;
    const scribe = await registerAndLogin(base, 'scribe');
    const scribe2 = await registerAndLogin(base, 'scribe_two');
    const author = await registerAndLogin(base, 'author_one');
    const patron = await registerAndLogin(base, 'patron_one');
    const admin = await registerAndLogin(base, 'admin_one');
    db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.userId);
    const h = (user) => ({ Cookie: user.cookie });

    // -------------------------------------------------------------
    // 3. 健康检查增量字段
    // -------------------------------------------------------------
    let res = await request(base, '/wf/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.writingPractice, true);
    assert.equal(res.data.inkPerks, true);

    // -------------------------------------------------------------
    // 4. 远程 AI 失败保护：503、保留草稿、不扣次数、不发假墨滴
    // -------------------------------------------------------------
    res = await request(appFail.baseUrl, '/wf/api/practice/home', { headers: h(scribe) });
    assert.equal(res.status, 200);
    assert.equal(res.data.dailyUnavailable, true, 'AI 不可用时必须显式标记');
    assert.deepEqual(res.data.dailyPrompts, []);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS c FROM practice_prompts WHERE source = 'daily'").get().c,
      0,
      '远程失败时不得把 mock 文案静默落库'
    );

    res = await request(appFail.baseUrl, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(scribe),
      body: { genre: 'urban', skill: 'general', difficulty: 'beginner', inspiration: '' },
    });
    assert.equal(res.status, 503);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS c FROM practice_ai_usage WHERE action = 'custom_prompt'").get().c,
      0,
      'AI 失败不得扣自选出题次数'
    );

    const failPromptId = insertPrompt(db, {
      ownerId: scribe.userId,
      difficulty: 'challenge',
      passage: '雨停的时候，巷子尽头亮起了一盏灯。',
    });
    const failContent = '他站在屋檐下，看着那盏灯慢慢靠近。' + RICH_TAIL;
    res = await request(appFail.baseUrl, '/wf/api/practice/prompts/' + failPromptId + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: failContent },
    });
    assert.equal(res.status, 503);
    const failedGradeVersion = res.data.savedSession.draftVersion;
    res = await request(appFail.baseUrl, '/wf/api/practice/prompts/' + failPromptId, { headers: h(scribe) });
    assert.equal(res.status, 200);
    assert.equal(res.data.session.draftVersion, failedGradeVersion, '送评失败后返回已保存的草稿版本');
    assert.equal(res.data.session.draftContent, failContent, 'AI 报错必须保留用户草稿');
    assert.equal(res.data.attempts.length, 0, 'AI 报错不得写入批改记录');
    assert.equal(res.data.dailyAiUsage.gradesUsed, 0, 'AI 报错不得扣日安全阀次数');
    assert.equal(res.data.inkBalance, 0, 'AI 报错绝不发假墨滴');
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM ink_ledger').get().c, 0);

    // 真实远程 provider（deepseek）默认使用 deepseek-flash + reasoning_effort=high，且不得回落 mock
    const originalFetch = global.fetch;
    try {
      const capturedBodies = [];
      global.fetch = async (url, init) => {
        capturedBodies.push({ url, body: JSON.parse(String(init?.body || '{}')) });
        return new Response('upstream boom', { status: 500 });
      };
      const remote = createAIProvider({ WF_AI_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: 'test-key' });
      assert.equal(remote.model, 'deepseek-flash');
      assert.equal(remote.reasoningEffort, 'high');
      await assert.rejects(
        () => remote.generatePracticePrompt({ genre: 'urban', skill: 'general', difficulty: 'beginner', dateKey: '2026-12-17', slot: 1, isDaily: true }),
        (error) => error.name === 'PracticeAIUnavailableError' && error.statusCode === 503
      );
      await assert.rejects(
        () => remote.gradePracticeSubmission({ prompt: { title: 't', passage: 'p', focusTip: 'f' }, content: 'c', attemptNo: 1 }),
        (error) => error.name === 'PracticeAIUnavailableError' && error.statusCode === 503
      );
      assert.equal(capturedBodies.length, 2);
      for (const reqInfo of capturedBodies) {
        assert.equal(reqInfo.url, 'https://api.deepseek.com/chat/completions');
        assert.equal(reqInfo.body.model, 'deepseek-flash');
        assert.equal(reqInfo.body.reasoning_effort, 'high');
        assert.deepEqual(reqInfo.body.thinking, { type: 'enabled' });
        assert.equal(reqInfo.body.temperature, undefined, 'thinking 模式不传 temperature');
        assert.ok(reqInfo.body.max_tokens >= 4096, 'thinking 模式需为推理链预留足够 max_tokens');
        assert.deepEqual(reqInfo.body.response_format, { type: 'json_object' });
      }
      global.fetch = async () => new Response(
        JSON.stringify({ choices: [{ message: { content: '这不是 JSON' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
      await assert.rejects(
        () => remote.gradePracticeSubmission({ prompt: { title: 't', passage: 'p', focusTip: 'f' }, content: 'c', attemptNo: 1 }),
        (error) => error.name === 'PracticeAIUnavailableError'
      );
    } finally {
      global.fetch = originalFetch;
    }

    // -------------------------------------------------------------
    // 5. 每日精选懒生成 + single-flight
    // -------------------------------------------------------------
    const homeCalls = await Promise.all([1, 2, 3, 4, 5].map(() =>
      request(base, '/wf/api/practice/home', { headers: h(scribe) })
    ));
    for (const call of homeCalls) {
      assert.equal(call.status, 200);
      assert.equal(call.data.dailyPrompts.length, 3);
      assert.equal(call.data.dailyUnavailable, false);
    }
    assert.equal(counting.counts.prompt, 3, '并发首访只应生成一次（每槽位一次）');
    assert.equal(
      db.prepare("SELECT COUNT(*) AS c FROM practice_prompts WHERE source = 'daily'").get().c,
      3
    );
    const dailyIds = homeCalls[0].data.dailyPrompts.map((item) => item.id);
    assert.deepEqual(homeCalls[4].data.dailyPrompts.map((item) => item.id), dailyIds);
    assert.equal(homeCalls[0].data.catalogs.genres.length, 6);
    assert.equal(homeCalls[0].data.catalogs.skills.length, 6);
    assert.equal(homeCalls[0].data.catalogs.difficulties.length, 3);
    for (const item of homeCalls[0].data.dailyPrompts) {
      const detail = await request(base, '/wf/api/practice/prompts/' + item.id, { headers: h(scribe) });
      const difficulty = homeCalls[0].data.catalogs.difficulties.find(d => d.key === item.difficulty);
      assert.equal(detail.data.prompt.inkMultiplier, difficulty.inkMultiplier, '独立读取练笔时倍率与目录一致');
      assert.equal(detail.data.prompt.maxInk, computePracticeInk(100, item.difficulty), '满分墨滴与结算一致');
    }
    assert.deepEqual(homeCalls[0].data.constraints, { minChars: 100, maxChars: 1500, maxAttempts: 3 });
    assert.equal(homeCalls[0].data.inkBalance, 0);
    assert.equal(homeCalls[0].data.dailyAiUsage.gradesLimit, 30);
    assert.equal(homeCalls[0].data.dailyAiUsage.customPromptsLimit, 15);

    res = await request(base, '/wf/api/practice/home', { headers: h(scribe) });
    assert.equal(counting.counts.prompt, 3, '已生成后不再重复调用 AI');

    // 每日三题难度各不相同
    const dailyRows = db.prepare("SELECT * FROM practice_prompts WHERE source = 'daily' ORDER BY slot").all();
    assert.deepEqual(dailyRows.map((row) => row.difficulty).sort(), ['beginner', 'challenge', 'intermediate']);

    // -------------------------------------------------------------
    // 6. 自选出题：参数校验、跨用户隔离
    // -------------------------------------------------------------
    res = await request(base, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(scribe),
      body: { genre: 'unknown', skill: 'general', difficulty: 'beginner' },
    });
    assert.equal(res.status, 400);
    res = await request(base, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(scribe),
      body: { genre: 'urban', skill: 'unknown', difficulty: 'beginner' },
    });
    assert.equal(res.status, 400);
    res = await request(base, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(scribe),
      body: { genre: 'urban', skill: 'general', difficulty: 'unknown' },
    });
    assert.equal(res.status, 400);
    res = await request(base, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(scribe),
      body: { genre: 'urban', skill: 'general', difficulty: 'beginner', inspiration: '灵'.repeat(121) },
    });
    assert.equal(res.status, 400);

    res = await request(base, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(scribe),
      body: { genre: 'suspense', skill: 'twist', difficulty: 'intermediate', inspiration: '旧车站的最后一班车' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.prompt.source, 'custom');
    assert.equal(res.data.prompt.ownerId, scribe.userId);
    assert.equal(res.data.prompt.difficulty, 'intermediate');
    assert.ok(res.data.prompt.passage.length > 100);
    assert.ok(res.data.prompt.focusTip.length > 0);
    assert.equal(res.data.session.attemptCount, 0);
    assert.equal(res.data.dailyAiUsage.customPromptsUsed, 1);
    const customPromptId = res.data.prompt.id;

    // 跨用户隔离
    res = await request(base, '/wf/api/practice/prompts/' + customPromptId, { headers: h(scribe2) });
    assert.equal(res.status, 403);
    res = await request(base, '/wf/api/practice/prompts/' + customPromptId + '/draft', {
      method: 'PUT',
      headers: h(scribe2),
      body: { content: '别人的题目' },
    });
    assert.equal(res.status, 403);
    res = await request(base, '/wf/api/practice/prompts/' + customPromptId + '/submit', {
      method: 'POST',
      headers: h(scribe2),
      body: { content: '别人的题目' + RICH_TAIL },
    });
    assert.equal(res.status, 403);
    res = await request(base, '/wf/api/practice/prompts/does-not-exist', { headers: h(scribe2) });
    assert.equal(res.status, 404);

    // 每日题目人人可见
    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0], { headers: h(scribe2) });
    assert.equal(res.status, 200);
    assert.equal(res.data.prompt.source, 'daily');

    // -------------------------------------------------------------
    // 7. 草稿保存与恢复 + 字数校验
    // -------------------------------------------------------------
    const dailyPrompt = (await request(base, '/wf/api/practice/prompts/' + dailyIds[0], { headers: h(scribe) })).data.prompt;
    const draftText = '草稿内容：' + dailyPrompt.passage.slice(0, 20) + WEAK_TAIL;
    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0] + '/draft', {
      method: 'PUT',
      headers: h(scribe),
      body: { content: draftText },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.session.draftContent, draftText);
    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0], { headers: h(scribe) });
    assert.equal(res.data.session.draftContent, draftText, '草稿可恢复');
    assert.equal(res.data.attempts.length, 0);
    const versionPath = '/wf/api/practice/prompts/' + dailyIds[0];
    const simultaneous = await Promise.all(['甲页初稿', '乙页初稿'].map(content =>
      request(base, versionPath + '/draft', { method: 'PUT', headers: h(scribe2), body: { content, ifVersion: 'none' } })
    ));
    assert.deepEqual(simultaneous.map(r => r.status).sort(), [200, 409], '初次并发保存只有一页可以创建草稿');
    assert.equal(simultaneous[0].data.session.draftContent, simultaneous[1].data.session.draftContent);
    const firstVersion = res.data.session.draftVersion;
    assert.ok(firstVersion, '读取账号草稿应带上版本');
    const saveVersion = (content, ifVersion) => request(base, versionPath + '/draft', {
      method: 'PUT', headers: h(scribe), body: { content, ifVersion },
    });
    const newText = '第二个页面保存的最新正文';
    const newer = await saveVersion(newText, firstVersion);
    assert.equal(newer.status, 200);
    assert.notEqual(newer.data.session.draftVersion, firstVersion);
    for (const oldVersion of [firstVersion, 'none']) {
      const stale = await saveVersion('', oldVersion);
      assert.equal(stale.status, 409, '旧编辑页不能清除新稿');
      assert.equal(stale.data.code, 'PRACTICE_DRAFT_CHANGED');
      assert.equal(stale.data.session.draftContent, newText);
      assert.equal(stale.data.session.draftVersion, newer.data.session.draftVersion);
    }
    const beforeGrades = counting.counts.grade;
    const staleSubmit = await request(appOtherTab.baseUrl, versionPath + '/submit', {
      method: 'POST', headers: h(scribe), body: { content: draftText + RICH_TAIL, ifVersion: firstVersion },
    });
    assert.equal(staleSubmit.status, 409);
    assert.equal(staleSubmit.data.code, 'PRACTICE_DRAFT_CHANGED');
    assert.equal(counting.counts.grade, beforeGrades, '冲突不调用 AI');
    assert.equal((await request(base, versionPath, { headers: h(scribe) })).data.session.draftContent, newText);
    assert.equal((await saveVersion(draftText, newer.data.session.draftVersion)).status, 200, '明确选择后允许按新版本保存');

    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0] + '/draft', {
      method: 'PUT',
      headers: h(scribe),
      body: { content: '字'.repeat(4001) },
    });
    assert.equal(res.status, 400);

    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0] + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: '字'.repeat(99) },
    });
    assert.equal(res.status, 400, '有效字数不足 100 应拒绝');
    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0] + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: '字'.repeat(1501) },
    });
    assert.equal(res.status, 400, '有效字数超过 1500 应拒绝');
    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0] + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: '字'.repeat(100) + ' '.repeat(4000) },
    });
    assert.equal(res.status, 400, '原始长度超过 4000 应拒绝');

    // -------------------------------------------------------------
    // 8. 提交评改：低分 0 墨滴 / 及格按难度倍率 / 修订补差 / 降分不扣 / 第 4 次拒绝
    // -------------------------------------------------------------
    const garbage = '啊'.repeat(220);
    const initial = await saveVersion(garbage, firstVersion);
    assert.equal(initial.status, 200);
    const submitInitial = origin => request(origin, versionPath + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: garbage, ifVersion: initial.data.session.draftVersion },
    });
    res = await submitInitial(base);
    assert.equal(res.status, 200);
    assert.ok(res.data.attempt.score < 60, '乱码应低于 60 分');
    assert.equal(res.data.attempt.grade, 'D');
    assert.equal(res.data.deltaInk, 0, '低于 60 分不发墨滴');
    assert.equal(res.data.inkBalance, 0);
    assert.equal(res.data.session.attemptCount, 1);
    assert.equal(res.data.practiceOverview.todayCompletedCount, 1, '从档案完成每日题后即使没加载题库也能刷新进度');
    assert.equal(res.data.dailyAiUsage.gradesUsed, 1);
    assert.equal(res.data.attempt.progressNote, '', '初稿进度说明为空');
    assert.equal(typeof res.data.attempt.dimensions.coherence, 'number');
    assert.ok(Array.isArray(res.data.attempt.highlights));
    assert.ok(Array.isArray(res.data.attempt.suggestions));
    assert.ok(Array.isArray(res.data.attempt.rewrites));
    const once = counting.counts.grade;
    const replay = await submitInitial(appOtherTab.baseUrl);
    assert.equal(replay.status, 409, '批改后即使正文相同，旧页面也不能重复消耗机会');
    assert.equal(replay.data.attempts.length, 1);
    assert.equal(replay.data.attempts[0].attemptNo, 1);
    assert.equal(counting.counts.grade, once);

    const weakContent = dailyPrompt.passage.slice(0, 40) + WEAK_TAIL;
    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0] + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: weakContent },
    });
    assert.equal(res.status, 200);
    const secondScore = res.data.attempt.score;
    assert.ok(secondScore >= 60, '正常续写应及格，实际 ' + secondScore);
    const expectedSecondInk = computePracticeInk(secondScore, dailyPrompt.difficulty);
    assert.equal(res.data.deltaInk, expectedSecondInk, '按难度倍率准确发放');
    assert.equal(res.data.attempt.targetInk, expectedSecondInk);
    assert.equal(res.data.inkBalance, expectedSecondInk);
    assert.equal(res.data.attempt.progressNote.length > 0, true, '第 2 稿应有进度说明');
    const balanceAfterSecond = res.data.inkBalance;

    const richContent = dailyPrompt.passage.slice(0, 60) + RICH_TAIL;
    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0] + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: richContent },
    });
    assert.equal(res.status, 200);
    const thirdScore = res.data.attempt.score;
    assert.ok(thirdScore > secondScore, '修订提分：' + thirdScore + ' > ' + secondScore);
    const expectedThirdTarget = computePracticeInk(thirdScore, dailyPrompt.difficulty);
    assert.equal(res.data.deltaInk, Math.max(0, expectedThirdTarget - expectedSecondInk), '修订只补发差额');
    assert.equal(res.data.inkBalance, expectedThirdTarget);
    assert.equal(res.data.session.totalInkAwarded, expectedThirdTarget);
    assert.equal(res.data.session.attemptCount, 3);
    assert.equal(res.data.session.bestScore, thirdScore);

    res = await request(base, '/wf/api/practice/prompts/' + dailyIds[0] + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: richContent },
    });
    assert.equal(res.status, 400, '第 4 次提交必须拒绝');

    // 修订降分不扣墨滴（另一道题验证）
    const downPromptId = insertPrompt(db, {
      ownerId: scribe.userId,
      difficulty: 'beginner',
      passage: '风从窗缝里挤进来，桌上的纸页轻轻翻了一下。',
    });
    res = await request(base, '/wf/api/practice/prompts/' + downPromptId + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: '风从窗缝里挤进来。' + RICH_TAIL },
    });
    assert.equal(res.status, 200);
    const highScore = res.data.attempt.score;
    const highInk = res.data.deltaInk;
    assert.ok(highScore >= 60);
    assert.equal(res.data.inkBalance, expectedThirdTarget + highInk);
    const balanceBeforeDown = res.data.inkBalance;

    res = await request(base, '/wf/api/practice/prompts/' + downPromptId + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: '风从窗缝里挤进来，桌上的纸页轻轻翻了一下。' + WEAK_TAIL },
    });
    assert.equal(res.status, 200);
    assert.ok(res.data.attempt.score < highScore, '降分修订');
    assert.equal(res.data.deltaInk, 0, '降分不扣墨滴');
    assert.equal(res.data.inkBalance, balanceBeforeDown, '余额不变');
    assert.equal(res.data.session.bestScore, highScore, '最高分保留');

    // -------------------------------------------------------------
    // 9. 并发提交同一稿：409
    // -------------------------------------------------------------
    const slowPromptId = insertPrompt(db, {
      ownerId: scribe.userId,
      difficulty: 'beginner',
      passage: '巷子口的灯忽明忽暗，像是有人在反复按着开关。',
    });
    const slowContent = '巷子口的灯忽明忽暗。' + RICH_TAIL;
    const pendingSubmit = request(appSlow.baseUrl, '/wf/api/practice/prompts/' + slowPromptId + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: slowContent },
    });
    for (let i = 0; i < 100 && gradeCallCount === 0; i += 1) await sleep(10);
    assert.equal(gradeCallCount, 1, '首个请求应进入 AI 批改');
    const concurrent = await request(appSlow.baseUrl, '/wf/api/practice/prompts/' + slowPromptId + '/submit', {
      method: 'POST',
      headers: h(scribe),
      body: { content: slowContent },
    });
    assert.equal(concurrent.status, 409);
    assert.equal(concurrent.data.error, '正在批改中，请稍候');
    const newerDraft = slowContent + '她把手插回口袋，转身走进另一条街。';
    const slowPath = '/wf/api/practice/prompts/' + slowPromptId;
    const duringGrade = await request(appSlow.baseUrl, slowPath + '/draft', {
      method: 'PUT', headers: h(scribe), body: { content: newerDraft },
    });
    assert.equal(duringGrade.status, 200);
    releaseGrade();
    const firstSubmit = await pendingSubmit;
    assert.equal(firstSubmit.status, 200);
    assert.equal(firstSubmit.data.session.attemptCount, 1);
    assert.equal(firstSubmit.data.attempt.content, slowContent, '报告始终对应提交的那一稿');
    assert.equal(firstSubmit.data.session.draftContent, newerDraft, '批改结束不得覆盖另一页刚保存的新稿');
    const afterGrade = await request(appSlow.baseUrl, slowPath, { headers: h(scribe) });
    assert.equal(afterGrade.data.session.draftContent, newerDraft, '回读草稿仍应为新稿');
    assert.equal(afterGrade.data.attempts[0].content, slowContent);
    const scribeBalance = firstSubmit.data.inkBalance;

    // -------------------------------------------------------------
    // 10. 日安全阀：批改 429 / 自选出题 429
    // -------------------------------------------------------------
    const tightUser = await registerAndLogin(appTight.baseUrl, 'tight_user');
    const tightPromptA = insertPrompt(db, {
      ownerId: tightUser.userId,
      passage: '他推开门，屋里没有人，只有一张空椅子。',
    });
    const tightPromptB = insertPrompt(db, {
      ownerId: tightUser.userId,
      passage: '她把最后一封信投进了邮筒。',
    });
    res = await request(appTight.baseUrl, '/wf/api/practice/prompts/' + tightPromptA + '/submit', {
      method: 'POST',
      headers: h(tightUser),
      body: { content: '他推开门，屋里没有人。' + RICH_TAIL },
    });
    assert.equal(res.status, 200);
    res = await request(appTight.baseUrl, '/wf/api/practice/prompts/' + tightPromptB + '/submit', {
      method: 'POST',
      headers: h(tightUser),
      body: { content: '她把最后一封信投进了邮筒。' + RICH_TAIL },
    });
    assert.equal(res.status, 429, '日 AI 评改安全阀触发');
    assert.equal(
      db.prepare('SELECT COUNT(*) AS c FROM practice_attempts WHERE prompt_id = ?').get(tightPromptB).c,
      0,
      '被安全阀拦截的提交不写批改记录'
    );

    res = await request(appTight.baseUrl, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(tightUser),
      body: { genre: 'urban', skill: 'general', difficulty: 'beginner' },
    });
    assert.equal(res.status, 200);
    res = await request(appTight.baseUrl, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(tightUser),
      body: { genre: 'urban', skill: 'general', difficulty: 'beginner' },
    });
    assert.equal(res.status, 200);
    res = await request(appTight.baseUrl, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(tightUser),
      body: { genre: 'urban', skill: 'general', difficulty: 'beginner' },
    });
    assert.equal(res.status, 429, '日自选出题上限触发');

    // -------------------------------------------------------------
    // 11. 无日积分天花板（提高安全阀后多次满分提交持续发墨滴）
    // -------------------------------------------------------------
    const fixedUser = await registerAndLogin(appFixed.baseUrl, 'fixed_user');
    let expectedFixedBalance = 0;
    const fixedDifficulties = ['beginner', 'intermediate', 'challenge', 'beginner', 'intermediate', 'challenge'];
    for (let i = 0; i < fixedDifficulties.length; i += 1) {
      const difficulty = fixedDifficulties[i];
      const promptId = insertPrompt(db, {
        ownerId: fixedUser.userId,
        difficulty,
        passage: '第 ' + (i + 1) + ' 题：他站在窗前，看着楼下的车流。',
      });
      res = await request(appFixed.baseUrl, '/wf/api/practice/prompts/' + promptId + '/submit', {
        method: 'POST',
        headers: h(fixedUser),
        body: { content: '他站在窗前，看着楼下的车流。' + RICH_TAIL },
      });
      assert.equal(res.status, 200, '第 ' + (i + 1) + ' 次提交不应被日上限拦截');
      assert.equal(res.data.attempt.score, 100);
      assert.equal(res.data.deltaInk, computePracticeInk(100, difficulty));
      expectedFixedBalance += res.data.deltaInk;
      assert.equal(res.data.inkBalance, expectedFixedBalance, '积分持续累计无天花板');
    }

    // -------------------------------------------------------------
    // 12. 练笔字数不计入流浪小说写作字数 / 连更勋章
    // -------------------------------------------------------------
    res = await request(base, '/wf/api/writing-awards/me', { headers: h(scribe) });
    assert.equal(res.status, 200);
    assert.equal(res.data.summary.totalWords, 0, '练笔不得计入小说有效字数');
    assert.equal(res.data.summary.paragraphCount, 0);
    assert.equal(res.data.summary.currentStreak, 0);
    assert.equal(res.data.summary.unlockedCount, 0);
    res = await request(base, '/wf/api/auth/me?overview=1', { headers: h(scribe) });
    assert.equal(res.data.overview.todayWords, 0, '练笔不得计入今日小说字数');
    assert.equal(res.data.overview.practice.todayDailyTotal, 3);
    assert.equal(typeof res.data.overview.practice.todayCompletedCount, 'number');
    assert.equal(res.data.overview.practice.inkBalance, scribeBalance);

    // -------------------------------------------------------------
    // 13. 一键转入流浪小说开篇草稿
    // -------------------------------------------------------------
    res = await request(base, '/wf/api/practice/prompts/' + downPromptId + '/transfer-opening', {
      method: 'POST',
      headers: h(scribe),
      body: { includePrompt: true, title: '我的练笔开篇' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.draft.type, 'opening');
    assert.equal(res.data.draft.openingMode, 'manual');
    assert.equal(res.data.draft.title, '我的练笔开篇');
    assert.ok(res.data.draft.content.includes('风从窗缝里挤进来'));
    assert.ok(res.data.session.transferredAt);

    res = await request(base, '/wf/api/practice/prompts/' + slowPromptId + '/transfer-opening', {
      method: 'POST',
      headers: h(scribe),
      body: { includePrompt: false },
    });
    assert.equal(res.status, 409, '已有非空开篇草稿时应冲突');
    assert.equal(res.data.conflict, true);
    assert.equal(res.data.existingTitle, '我的练笔开篇');
    const oldOpening = res.data.openingVersion;
    assert.ok(oldOpening);
    const openingPath = '/wf/api/writing-drafts/opening';
    const move = (extra = {}) => request(base, '/wf/api/practice/prompts/' + slowPromptId + '/transfer-opening', {
      method: 'POST', headers: h(scribe), body: { title: '待转入', ...extra },
    });
    const newerOpening = await request(base, openingPath, {
      method: 'POST', headers: h(scribe),
      body: { openingMode: 'ai', aiRequirement: '只写了创作要求', ifVersion: oldOpening },
    });
    assert.equal(newerOpening.status, 200);
    const justRequirements = await move();
    assert.equal(justRequirements.status, 409);
    assert.equal(justRequirements.data.existingPreview, '只写了创作要求');
    const stale = await move({ force: true, ifOpeningVersion: oldOpening });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.openingVersion, newerOpening.data.version);
    assert.equal((await request(base, openingPath, { headers: h(scribe) })).data.draft.aiRequirement, '只写了创作要求');
    assert.equal((await move({ force: true, ifOpeningVersion: stale.data.openingVersion })).status, 200);

    // 旧客户端仍能在确认后转入。
    res = await request(base, '/wf/api/practice/prompts/' + slowPromptId + '/transfer-opening', {
      method: 'POST',
      headers: h(scribe),
      body: { includePrompt: false, force: true, title: '覆盖后的开篇' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.draft.title, '覆盖后的开篇');
    assert.ok(!res.data.draft.content.includes('巷子口的灯忽明忽暗，像是有人在反复按着开关。'), 'includePrompt=false 时不带引文');

    res = await request(base, '/wf/api/writing-awards/me', { headers: h(scribe) });
    assert.equal(res.data.summary.totalWords, 0, '转入草稿不得污染小说字数与勋章');

    // -------------------------------------------------------------
    // 14. 个人练笔历史与五维成长统计
    // -------------------------------------------------------------
    res = await request(base, '/wf/api/practice/history?limit=2&offset=0', { headers: h(scribe) });
    assert.equal(res.status, 200);
    assert.equal(res.data.items.length, 2);
    assert.equal(res.data.hasMore, true);
    assert.ok(res.data.total >= 4);
    const stats = res.data.stats;
    assert.ok(stats.totalSessions >= 4);
    assert.equal(stats.totalAttempts, 6, '3 + 2 + 1 次提交');
    assert.ok(stats.bestScore >= 60);
    assert.ok(stats.avgScore > 0 && stats.avgScore <= 100);
    assert.equal(stats.totalInkFromPractice, scribeBalance);
    assert.deepEqual(Object.keys(stats.avgDimensions).sort(), ['coherence', 'emotion', 'focus', 'imagery', 'pacing']);
    assert.ok(['coherence', 'focus', 'imagery', 'emotion', 'pacing'].includes(stats.weakestDimension));
    assert.ok(stats.recentTrend.length <= 15);
    assert.equal(stats.recentTrend[0].attemptNo >= 1, true);
    assert.equal(typeof stats.recentTrend[0].promptTitle, 'string');
    res = await request(base, '/wf/api/practice/history?limit=50&offset=0', { headers: h(scribe) });
    assert.equal(res.data.items.length, res.data.total);
    assert.equal(res.data.hasMore, false);
    const allHistory = res.data.items;
    const historyPage = (query, user = scribe) =>
      request(base, '/wf/api/practice/history?summary=1&' + query, { headers: h(user) });
    const firstHistory = (await historyPage('limit=2')).data;
    assert.equal(firstHistory.items.length, 2);
    assert.equal(firstHistory.stats.totalAttempts, stats.totalAttempts);
    assert.ok('draftContent' in allHistory[0].session && 'passage' in allHistory[0]);
    assert.ok(!('draftContent' in firstHistory.items[0].session) && !('passage' in firstHistory.items[0]));
    assert.equal(firstHistory.items[0].session.draftVersion, allHistory[0].session.draftVersion);
    const lastHistory = firstHistory.items[1].session;
    const cursor = new URLSearchParams({ before: lastHistory.id, stamp: lastHistory.updatedAt });
    const tailHistory = (await historyPage(cursor.toString())).data;
    assert.equal(tailHistory.stats, undefined);
    assert.equal(tailHistory.hasMore, false);
    assert.deepEqual(tailHistory.items.map(i => i.id), allHistory.slice(2).map(i => i.id));
    assert.equal((await historyPage(cursor.toString(), scribe2)).status, 409);
    cursor.set('stamp', '2020-01-01 00:00:00');
    assert.equal((await historyPage(cursor.toString())).status, 409);
    assert.equal((await historyPage('scope=other')).status, 400);
    for (const [scope, statuses] of [['pending', ['new', 'draft']], ['graded', ['graded']], ['transferred', ['transferred']]]) {
      const filtered = (await historyPage('scope=' + scope)).data;
      const matching = allHistory.filter(row => statuses.includes(row.status));
      assert.equal(filtered.total, matching.length);
      assert.equal(filtered.stats.totalSessions, allHistory.length);
      assert.deepEqual(filtered.items.map(i => i.id), matching.map(i => i.id));
    }

    // -------------------------------------------------------------
    // 15. 墨滴商城：解锁、佩戴、卸下与全站联动
    // -------------------------------------------------------------
    res = await request(base, '/wf/api/ink/store', { headers: h(patron) });
    assert.equal(res.status, 200);
    assert.equal(res.data.account.balance, 0);
    assert.equal(res.data.catalog.themes.length, 4);
    assert.equal(res.data.catalog.titles.length, 5);
    assert.equal(res.data.catalog.namecards.length, 3);
    assert.equal(res.data.catalog.boosts.length, 2);
    assert.equal(res.data.catalog.gifts.length, 4);
    assert.deepEqual(res.data.unlockedKeys, []);
    assert.equal(res.data.preferences.activeTheme, '');
    assert.ok(Array.isArray(res.data.recentLedger));
    assert.ok(Array.isArray(res.data.projects));

    res = await request(base, '/wf/api/ink/perks/unlock', {
      method: 'POST',
      headers: h(patron),
      body: { perkKey: 'celadon' },
    });
    assert.equal(res.status, 400, '余额不足拒付');
    assert.equal(res.data.error, '墨滴余额不足');

    seedInk(db, patron.userId, 2000);
    res = await request(base, '/wf/api/ink/perks/unlock', {
      method: 'POST',
      headers: h(patron),
      body: { perkKey: 'not_a_perk' },
    });
    assert.equal(res.status, 400);

    res = await request(base, '/wf/api/ink/perks/unlock', {
      method: 'POST',
      headers: h(patron),
      body: { perkKey: 'celadon' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.unlockedKey, 'celadon');
    assert.equal(res.data.inkBalance, 2000 - 120);
    assert.deepEqual(res.data.unlockedKeys, ['celadon']);

    res = await request(base, '/wf/api/ink/perks/unlock', {
      method: 'POST',
      headers: h(patron),
      body: { perkKey: 'celadon' },
    });
    assert.equal(res.status, 409, '防重复解锁');

    res = await request(base, '/wf/api/ink/perks/unlock', {
      method: 'POST',
      headers: h(patron),
      body: { perkKey: 'title_twist_weaver' },
    });
    assert.equal(res.status, 200);
    res = await request(base, '/wf/api/ink/perks/unlock', {
      method: 'POST',
      headers: h(patron),
      body: { perkKey: 'card_gilded_folio' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.inkBalance, 2000 - 120 - 160 - 220);

    res = await request(base, '/wf/api/ink/ledger?limit=10', { headers: h(patron) });
    assert.equal(res.status, 200);
    assert.equal(res.data.items.length, 4);
    assert.equal(res.data.items[0].kind, 'perk_purchase');
    assert.equal(res.data.items[0].delta, -220);
    {
      const ledger = (query, who = patron) => request(base, '/wf/api/ink/ledger?' + query, { headers: h(who) });
      const page = (await ledger('direction=expense&limit=2')).data;
      assert.equal(page.total, 3);
      assert.equal(page.nextBefore, page.items[1].id);
      assert.equal(page.inkBalance, res.data.items[0].balanceAfter);
      assert.equal((await ledger('before=' + page.nextBefore, author)).status, 409);
      assert.equal((await ledger('direction=income&before=' + page.nextBefore)).status, 409);
      assert.equal((await ledger('direction=invalid')).status, 400);
      const more = (await ledger('direction=expense&before=' + page.nextBefore)).data;
      assert.deepEqual(more.items.map(i => i.delta), [-120]);
      assert.equal(more.nextBefore, null);
      assert.equal((await ledger('direction=income')).data.total, 1);
      assert.deepEqual((await ledger('offset=2')).data.items, res.data.items.slice(2), '兼容旧版偏移分页');
    }

    // 未解锁禁佩戴
    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'title', key: 'title_ink_sovereign' },
    });
    assert.equal(res.status, 403);
    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'title', key: 'unknown_title' },
    });
    assert.equal(res.status, 400);
    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'unknown', key: '' },
    });
    assert.equal(res.status, 400);
    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'theme', key: 'pine' },
    });
    assert.equal(res.status, 403, '未解锁的限定主题不可佩戴');

    // 内置免费主题可直接用
    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'theme', key: 'paper' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.preferences.activeTheme, 'paper');

    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'theme', key: 'celadon' },
    });
    assert.equal(res.status, 200);
    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'title', key: 'title_twist_weaver' },
    });
    assert.equal(res.status, 200);
    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'namecard', key: 'card_gilded_folio' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.preferences.equippedPracticeTitleKey, 'title_twist_weaver');
    assert.equal(res.data.preferences.equippedNamecardKey, 'card_gilded_folio');
    assert.deepEqual(res.data.preferences.unlockedThemes, ['celadon']);

    res = await request(base, '/wf/api/auth/me', { headers: h(patron) });
    assert.equal(res.data.inkBalance, 2000 - 120 - 160 - 220);
    assert.equal(res.data.preferences.activeTheme, 'celadon');
    assert.equal(res.data.preferences.equippedPracticeTitle.title, '悬念织手');
    assert.equal(res.data.preferences.equippedPracticeTitle.tier, 'silver');
    assert.equal(res.data.preferences.equippedNamecard.title, '鎏金书签');
    assert.equal(res.data.preferences.equippedNamecard.style, 'gilded');

    // -------------------------------------------------------------
    // 16. 作品限时置顶
    // -------------------------------------------------------------
    const createProject = async (user, name, openingText) => {
      const created = await request(base, '/wf/api/projects', {
        method: 'POST',
        headers: h(user),
        body: { name, openingMode: 'manual', openingText },
      });
      assert.equal(created.status, 200, JSON.stringify(created.data));
      return created.data.projectId;
    };
    const projectPlain = await createProject(author, '普通连载', '普通连载的开篇正文，夜里下着雨。');
    const projectPinned = await createProject(author, '管理员置顶连载', '置顶连载的开篇正文，灯塔亮着。');
    const projectBoosted = await createProject(author, '限时置顶连载', '限时置顶连载的开篇正文，海面起雾。');
    const projectDone = await createProject(author, '已完结作品', '已完结作品的开篇正文。');
    res = await request(base, '/wf/api/projects/' + projectDone + '/complete', { method: 'POST', headers: h(author) });
    assert.equal(res.status, 200);

    const listSerials = async (who, keyword) => {
      const result = await request(base, '/wf/api/projects?summary=1&serial=1&scope=mine&limit=1&q=' +
        encodeURIComponent(keyword), { headers: h(who) });
      assert.equal(result.status, 200);
      return result.data;
    };
    assert.equal((await listSerials(author, '已完结作品')).projects.length, 0);
    const serial = await listSerials(author, '普通连载');
    assert.equal(serial.projects[0].id, projectPlain);
    assert.equal(serial.hasMore, false);
    assert.equal((await listSerials(author, '连载')).hasMore, true);
    assert.equal((await listSerials(patron, '普通连载')).projects.length, 0);

    res = await request(base, '/wf/api/admin/projects/' + projectPinned + '/pin', { method: 'POST', headers: h(admin) });
    assert.equal(res.status, 200);

    res = await request(base, '/wf/api/projects/' + projectDone + '/boost', {
      method: 'POST',
      headers: h(patron),
      body: { tierKey: 'boost_24h' },
    });
    assert.equal(res.status, 400, '完结作品不可置顶');
    assert.equal(res.data.error, '已完结作品不可使用限时置顶');

    res = await request(base, '/wf/api/projects/' + projectBoosted + '/boost', {
      method: 'POST',
      headers: h(patron),
      body: { tierKey: 'unknown_tier' },
    });
    assert.equal(res.status, 400);

    const patronBalanceBeforeBoost = 2000 - 120 - 160 - 220;
    res = await request(base, '/wf/api/projects/' + projectBoosted + '/boost', {
      method: 'POST',
      headers: h(patron),
      body: { tierKey: 'boost_24h' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.boost.tierKey, 'boost_24h');
    assert.equal(res.data.inkBalance, patronBalanceBeforeBoost - 80);

    res = await request(base, '/wf/api/projects/' + projectBoosted + '/boost', {
      method: 'POST',
      headers: h(patron),
      body: { tierKey: 'boost_72h' },
    });
    assert.equal(res.status, 409, '生效期内不可叠加');
    assert.equal(res.data.error, '该作品当前正在限时置顶中，暂不可叠加续期');

    res = await request(base, '/wf/api/projects?limit=50', { headers: h(author) });
    assert.equal(res.status, 200);
    const order = res.data.projects.map((item) => item.id);
    const pinnedIndex = order.indexOf(projectPinned);
    const boostedIndex = order.indexOf(projectBoosted);
    const plainIndex = order.indexOf(projectPlain);
    assert.ok(pinnedIndex >= 0 && boostedIndex >= 0 && plainIndex >= 0);
    assert.ok(pinnedIndex < boostedIndex, '管理员置顶仍在限时置顶之上');
    assert.ok(boostedIndex < plainIndex, '限时置顶高于普通作品');
    const boostedProject = res.data.projects.find((item) => item.id === projectBoosted);
    assert.equal(boostedProject.activeBoost.tierKey, 'boost_24h');
    assert.equal(boostedProject.activeBoost.boosterId, patron.userId);
    assert.equal(typeof boostedProject.activeBoost.expiresAt, 'string');
    const plainProject = res.data.projects.find((item) => item.id === projectPlain);
    assert.equal(plainProject.activeBoost, null);

    res = await request(base, '/wf/api/projects?summary=1&limit=50', { headers: h(author) });
    const summaryOrder = res.data.projects.map((item) => item.id);
    assert.ok(summaryOrder.indexOf(projectPinned) < summaryOrder.indexOf(projectBoosted));
    assert.ok(summaryOrder.indexOf(projectBoosted) < summaryOrder.indexOf(projectPlain));

    res = await request(base, '/wf/api/projects/' + projectBoosted, { headers: h(author) });
    assert.equal(res.data.project.activeBoost.tierKey, 'boost_24h');
    assert.equal(res.data.project.continuations[0].authorPracticeTitle, null);

    res = await request(base, '/wf/api/admin/projects', { headers: h(admin) });
    const adminRow = res.data.projects.find((item) => item.id === projectBoosted);
    assert.equal(adminRow.activeBoost.tierKey, 'boost_24h');

    // 作者收到置顶通知
    res = await request(base, '/wf/api/messages', { headers: h(author) });
    const boostNotice = res.data.messages.find((item) => item.kind === 'boost');
    assert.ok(boostNotice, '作品创建者应收到置顶通知');
    assert.equal(boostNotice.action, 'project');
    assert.equal(boostNotice.kindLabel, '作品置顶');

    // 到期后 24h 冷却期内不可再置顶
    db.prepare("UPDATE project_boosts SET expires_at = datetime('now', '+8 hours', '-1 hour') WHERE project_id = ?")
      .run(projectBoosted);
    res = await request(base, '/wf/api/projects/' + projectBoosted + '/boost', {
      method: 'POST',
      headers: h(patron),
      body: { tierKey: 'boost_24h' },
    });
    assert.equal(res.status, 409, '冷却期内不可再置顶');
    assert.equal(typeof res.data.cooldownUntil, 'string');

    db.prepare("UPDATE project_boosts SET expires_at = datetime('now', '+8 hours', '-3 days') WHERE project_id = ?")
      .run(projectBoosted);
    res = await request(base, '/wf/api/projects/' + projectBoosted + '/boost', {
      method: 'POST',
      headers: h(patron),
      body: { tierKey: 'boost_72h' },
    });
    assert.equal(res.status, 200, '冷却期结束后可再次置顶');
    assert.equal(res.data.boost.tierKey, 'boost_72h');

    // 管理员撤回
    res = await request(base, '/wf/api/admin/projects/' + projectBoosted + '/boost/revoke', {
      method: 'POST',
      headers: h(patron),
    });
    assert.equal(res.status, 403, '非管理员不可撤回');
    res = await request(base, '/wf/api/admin/projects/' + projectBoosted + '/boost/revoke', {
      method: 'POST',
      headers: h(admin),
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.revokedCount, 1);
    const audit = db.prepare("SELECT * FROM audit_logs WHERE action = 'revoke_project_boost'").all();
    assert.equal(audit.length, 1);
    res = await request(base, '/wf/api/projects/' + projectBoosted, { headers: h(author) });
    assert.equal(res.data.project.activeBoost, null, '撤回后不再置顶');
    res = await request(base, '/wf/api/admin/projects/' + projectBoosted + '/boost/revoke', {
      method: 'POST',
      headers: h(admin),
    });
    assert.equal(res.status, 404, '无生效中置顶时返回 404');

    // -------------------------------------------------------------
    // 17. 段落文房赠礼
    // -------------------------------------------------------------
    res = await request(base, '/wf/api/projects/' + projectPlain, { headers: h(author) });
    const plainContinuationId = res.data.project.continuations[0].id;
    const authorBalanceBeforeGift = Number(
      db.prepare('SELECT balance FROM ink_accounts WHERE user_id = ?').get(author.userId)?.balance || 0
    );

    res = await request(base, '/wf/api/continuations/' + plainContinuationId + '/gifts', {
      method: 'POST',
      headers: h(author),
      body: { giftKey: 'gift_ink_drop' },
    });
    assert.equal(res.status, 400, '禁止自赏');
    assert.equal(res.data.error, '不能给自己送礼');

    res = await request(base, '/wf/api/continuations/' + plainContinuationId + '/gifts', {
      method: 'POST',
      headers: h(patron),
      body: { giftKey: 'unknown_gift' },
    });
    assert.equal(res.status, 400);
    res = await request(base, '/wf/api/continuations/' + plainContinuationId + '/gifts', {
      method: 'POST',
      headers: h(patron),
      body: { giftKey: 'gift_ink_drop', message: '话'.repeat(121) },
    });
    assert.equal(res.status, 400, '赠言超过 120 字符');

    const patronBalanceBeforeGift = Number(
      db.prepare('SELECT balance FROM ink_accounts WHERE user_id = ?').get(patron.userId).balance
    );
    const giftPath = '/wf/api/continuations/' + plainContinuationId + '/gifts';
    const giftIntent = { giftKey: 'gift_pine_inkstone', message: '写得好！', requestId: '91'.repeat(16) };
    const giftReceipt = user => request(base, giftPath + '?requestId=' + giftIntent.requestId, { headers: h(user) });
    assert.equal((await giftReceipt(patron)).data.giftId, null);
    res = await request(base, '/wf/api/continuations/' + plainContinuationId + '/gifts', {
      method: 'POST',
      headers: h(patron),
      body: giftIntent,
    });
    assert.equal(res.status, 200);
    assert.equal((await giftReceipt(patron)).data.giftId, res.data.gift.id);
    assert.equal((await giftReceipt(author)).data.giftId, null);
    const retryGift = body => request(base, giftPath, { method: 'POST', headers: h(patron), body });
    const repeats = await Promise.all([retryGift(giftIntent), retryGift(giftIntent)]);
    for (const retry of repeats) {
      assert.equal(retry.data.replayed, true);
      assert.equal(retry.data.gift.id, res.data.gift.id);
      assert.equal(retry.data.inkBalance, res.data.inkBalance);
    }
    assert.equal((await retryGift({ ...giftIntent, giftKey: 'gift_ink_drop' })).status, 409);
    assert.equal((await retryGift({ ...giftIntent, message: '不同赠言' })).status, 409);
    assert.equal((await retryGift({ ...giftIntent, requestId: 'invalid' })).status, 400);
    assert.equal(res.data.gift.costInk, 120);
    assert.equal(res.data.gift.authorReturnInk, 60);
    assert.equal(res.data.inkBalance, patronBalanceBeforeGift - 120, '赠送者扣全额');
    assert.equal(
      Number(db.prepare('SELECT balance FROM ink_accounts WHERE user_id = ?').get(author.userId).balance),
      authorBalanceBeforeGift + 60,
      '作者实得 50%'
    );
    assert.equal(res.data.continuationGiftSummary.totalCount, 1);
    assert.equal(res.data.continuationGiftSummary.totalInk, 120);
    assert.equal(res.data.continuationGiftSummary.items[0].badge, '砚');

    res = await request(base, '/wf/api/continuations/' + plainContinuationId + '/gifts', {
      method: 'POST',
      headers: h(patron),
      body: { giftKey: 'gift_vermilion_seal' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.continuationGiftSummary.totalCount, 2);
    assert.equal(res.data.continuationGiftSummary.totalInk, 180);

    res = await request(base, '/wf/api/continuations/' + plainContinuationId + '/gifts', {
      method: 'POST',
      headers: h(patron),
      body: { giftKey: 'gift_vermilion_seal' },
    });
    assert.equal(res.status, 429, '同日同人超 200 墨滴上限');
    assert.equal(res.data.error, '今日向该作者赠礼已达上限，明天再来支持吧');

    res = await request(base, '/wf/api/continuations/' + plainContinuationId + '/gifts', { headers: h(patron) });
    assert.equal(res.status, 200);
    assert.equal(res.data.summary.totalCount, 2);
    assert.equal(res.data.items.length, 2);
    assert.equal(res.data.items[0].senderId, patron.userId);

    res = await request(base, '/wf/api/projects/' + projectPlain, { headers: h(author) });
    assert.equal(res.data.project.continuations[0].giftSummary.totalCount, 2);
    assert.equal(res.data.project.continuations[0].giftSummary.totalInk, 180);

    res = await request(base, '/wf/api/messages', { headers: h(author) });
    const giftNotice = res.data.messages.find((item) => item.kind === 'gift');
    assert.equal(res.data.messages.filter(item => item.kind === 'gift' && item.projectId === projectPlain).length, 2);
    assert.ok(giftNotice, '作者应收到赠礼通知');
    assert.equal(giftNotice.kindLabel, '赞赏赠礼');
    assert.equal(giftNotice.action, 'project');
    assert.equal(giftNotice.projectId, projectPlain);

    // 作者收礼统计与佩戴称号在社区资料中可见
    res = await request(base, '/wf/api/community/creators/' + patron.userId, { headers: h(author) });
    assert.equal(res.status, 200);
    assert.equal(res.data.profile.equippedPracticeTitle.key, 'title_twist_weaver');
    assert.equal(res.data.profile.equippedNamecard.key, 'card_gilded_folio');
    assert.equal(res.data.profile.inkBalance, undefined, '他人资料不暴露墨滴余额');

    res = await request(base, '/wf/api/community/creators/' + author.userId, { headers: h(author) });
    assert.equal(res.data.profile.receivedGiftsCount, 2);
    assert.equal(res.data.profile.receivedGiftsInk, 180);
    assert.equal(typeof res.data.profile.inkBalance, 'number', '本人资料返回墨滴余额');

    res = await request(base, '/wf/api/community/creators', { headers: h(author) });
    const patronRow = res.data.creators.find((item) => item.id === patron.userId);
    assert.equal(patronRow.equippedPracticeTitle.key, 'title_twist_weaver');
    assert.equal(patronRow.equippedNamecard.key, 'card_gilded_folio');

    // 佩戴者在段落列表中同时展示写作勋章与限定称号（双称号并列）
    const patronProject = await createProject(patron, 'patron 的连载', '这是 patron 写的开篇正文。'.repeat(40));
    res = await request(base, '/wf/api/writing-awards/me', { headers: h(patron) });
    assert.ok(res.data.summary.totalWords >= 500);
    const unlockedAward = res.data.awards.find((item) => item.unlocked);
    assert.ok(unlockedAward, '发布足够正文后应解锁写作勋章');
    res = await request(base, '/wf/api/writing-awards/equip', {
      method: 'POST',
      headers: h(patron),
      body: { awardKey: unlockedAward.key },
    });
    assert.equal(res.status, 200);
    res = await request(base, '/wf/api/projects/' + patronProject, { headers: h(author) });
    const patronLine = res.data.project.continuations[0];
    assert.equal(patronLine.authorPracticeTitle.key, 'title_twist_weaver');
    assert.equal(patronLine.authorPracticeTitle.title, '悬念织手');
    assert.equal(patronLine.authorNamecard.key, 'card_gilded_folio');
    assert.equal(patronLine.authorNamecard.style, 'gilded');
    assert.equal(patronLine.authorAward.key, unlockedAward.key, '写作勋章与限定称号并列展示');

    // 卸下后全站同步清空
    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'title', key: '' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.preferences.equippedPracticeTitleKey, '');
    res = await request(base, '/wf/api/ink/perks/equip', {
      method: 'POST',
      headers: h(patron),
      body: { type: 'namecard', key: '' },
    });
    assert.equal(res.status, 200);
    res = await request(base, '/wf/api/auth/me', { headers: h(patron) });
    assert.equal(res.data.preferences.equippedPracticeTitle, null);
    assert.equal(res.data.preferences.equippedNamecard, null);
    res = await request(base, '/wf/api/projects/' + patronProject, { headers: h(author) });
    assert.equal(res.data.project.continuations[0].authorPracticeTitle, null);
    assert.equal(res.data.project.continuations[0].authorNamecard, null);

    // -------------------------------------------------------------
    // 18. 邮箱强制绑定门禁
    // -------------------------------------------------------------
    const gatedUser = await registerAndLogin(base, 'gated_user');
    for (const reqPath of ['/wf/api/practice/home', '/wf/api/ink/store', '/wf/api/practice/history']) {
      res = await request(appGate.baseUrl, reqPath, { headers: h(gatedUser) });
      assert.equal(res.status, 403, reqPath + ' 应被邮箱门禁拦截');
      assert.equal(res.data.code, 'EMAIL_BIND_REQUIRED');
    }
    res = await request(appGate.baseUrl, '/wf/api/practice/prompts/custom', {
      method: 'POST',
      headers: h(gatedUser),
      body: { genre: 'urban', skill: 'general', difficulty: 'beginner' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.data.code, 'EMAIL_BIND_REQUIRED');
    res = await request(appGate.baseUrl, '/wf/api/projects/' + projectPlain + '/boost', {
      method: 'POST',
      headers: h(gatedUser),
      body: { tierKey: 'boost_24h' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.data.code, 'EMAIL_BIND_REQUIRED');
    res = await request(appGate.baseUrl, '/wf/api/continuations/' + plainContinuationId + '/gifts', {
      method: 'POST',
      headers: h(gatedUser),
      body: { giftKey: 'gift_ink_drop' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.data.code, 'EMAIL_BIND_REQUIRED');

    // 未登录一律 401
    for (const reqPath of ['/wf/api/practice/home', '/wf/api/ink/store', '/wf/api/practice/history']) {
      res = await request(base, reqPath);
      assert.equal(res.status, 401, reqPath + ' 需要登录');
    }

    // 同一秒写入多笔，翻页前插入另一笔。续读只看上一笔以前，顶部余额取新值。
    {
      const reader = admin;
      const at = '2030-01-01 00:00:00';
      const put = db.prepare(`INSERT INTO ink_ledger (id,user_id,delta,balance_after,kind,created_at)
        VALUES (?, ?, 1, ?, 'admin_adjust', ?)`);
      for (let i = 1; i <= 40; i++) put.run('ink_' + i, reader.userId, i, at);
      const read = async before => (await request(base, '/wf/api/ink/ledger?limit=20' +
        (before ? '&before=' + before : ''), { headers: h(reader) })).data;
      const one = await read();
      put.run('ink_41', reader.userId, 41, at);
      db.prepare(`INSERT INTO ink_accounts(user_id,balance,total_earned,total_spent,updated_at)
        VALUES (?,41,41,0,?) ON CONFLICT(user_id) DO UPDATE SET balance=41,total_earned=41,total_spent=0`)
        .run(reader.userId,at);
      const two = await read(one.nextBefore);
      assert.equal(two.latestId, 'ink_41');
      assert.equal(two.inkBalance, 41);
      assert.deepEqual([...one.items, ...two.items].map(i => i.id), Array.from({length:40}, (_,i) => 'ink_' + (40 - i)));
    }
    console.log('writing practice & ink perks test passed');
  } finally {
    for (const app of apps) {
      await new Promise((resolve) => app.server.close(resolve));
    }
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
