// 大厅筛选、传话和接笔通知。旧客户端的广场接口、合写记录和资料也继续可用。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');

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

function assertStaticGuard() {
  const root = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'wf.html'), 'utf8');
  for (const removed of ['btnAwards', 'awardsModal', 'communitySpecialties', 'communityDiscoverPanel']) {
    assert.ok(!html.includes(removed), `wf.html 仍包含已移除的 ${removed}`);
  }
  for (const required of ['全部作品', '等待接力', '我在追更', '我参与的', '给下一位作者留言', 'wf.css?v=69', 'wf.js?v=99']) {
    assert.ok(html.includes(required), `wf.html 缺少 ${required}`);
  }
  for (const tab of ['all', 'open', 'subscribed', 'mine']) {
    assert.ok(html.includes(`data-lobby-scope="${tab}"`), `wf.html 缺少 ${tab} 标签`);
  }
  assert.ok(!html.includes('创作者社区'), 'wf.html 不应再出现旧「创作者社区」文案');
  assert.ok(html.includes('id="communityCreatorDetail"'), 'wf.html 缺少作者主页容器');
  assert.doesNotMatch(html, /communitySections|data-community-tab|接力广场|追更动态/);
}

async function main() {
  assertStaticGuard();

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-plaza-'));
  const dbPath = path.join(tmpDir, 'wf.db');
  const db = openDatabase(dbPath);
  runMigrations(db);
  const app = createApp({
    db,
    aiProvider: { name: 'test' },
    requireRegisterEmail: false,
    requireEmailBinding: false,
    maxRegistrationsPerIp24h: 100,
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const register = async (username) => {
      let res = await request(baseUrl, '/wf/api/auth/register', {
        method: 'POST',
        body: { username, password: 'password123' },
      });
      assert.equal(res.response.status, 200, JSON.stringify(res.data));
      res = await request(baseUrl, '/wf/api/auth/login', {
        method: 'POST',
        body: { username, password: 'password123' },
      });
      assert.equal(res.response.status, 200, JSON.stringify(res.data));
      return { cookie: res.response.headers.get('set-cookie'), id: res.data.user.id, name: username };
    };

    const A = await register('plaza_author');
    const B = await register('plaza_relay');
    const C = await register('plaza_reader');
    const summaries = async (account, params) => {
      const path = '/wf/api/projects?' + new URLSearchParams({summary: 1, ...params});
      const result = await request(baseUrl, path, {headers: { Cookie: account.cookie }});
      assert.equal(result.response.status, 200);
      return result.data;
    };
    const matchingIds = async (account, scope, q = '') =>
      (await summaries(account, {scope, q})).projects.map(item => item.id);

    // 未登录一律 401
    let res = await request(baseUrl, '/wf/api/community/plaza');
    assert.equal(res.response.status, 401);

    // A 发起两部作品：P1 会被 B 接力，P2 之后会被完结
    const openingA = `${'起'.repeat(120)}铜摆闷响。`;
    res = await request(baseUrl, '/wf/api/projects', {
      method: 'POST',
      headers: { Cookie: A.cookie },
      body: { name: '雾港奇案', openingMode: 'manual', openingText: openingA },
    });
    assert.equal(res.response.status, 200, JSON.stringify(res.data));
    const p1 = res.data.projectId;

    const openingP2 = `${'灯'.repeat(40)}回声渐远。`;
    res = await request(baseUrl, '/wf/api/projects', {
      method: 'POST',
      headers: { Cookie: A.cookie },
      body: { name: '灯塔回声', openingMode: 'manual', openingText: openingP2 },
    });
    assert.equal(res.response.status, 200, JSON.stringify(res.data));
    const p2 = res.data.projectId;

    res = await request(baseUrl, `/wf/api/projects/${p1}`, { headers: { Cookie: A.cookie } });
    assert.equal(res.response.status, 200);
    const p1OpeningId = res.data.project.continuations.find((line) => line.seq === 1).id;

    // 空笔作品出现在「等你接力」，字段齐全
    res = await request(baseUrl, '/wf/api/community/plaza', { headers: { Cookie: C.cookie } });
    assert.equal(res.response.status, 200);
    assert.ok(Array.isArray(res.data.openRelayProjects));
    assert.ok(Array.isArray(res.data.recentRelays));
    assert.ok(res.data.openRelayProjects.length <= 12);
    assert.ok(res.data.recentRelays.length <= 24);
    const p2Card = res.data.openRelayProjects.find((item) => item.id === p2);
    assert.ok(p2Card, '空笔作品应出现在等你接力');
    assert.equal(p2Card.name, '灯塔回声');
    assert.equal(p2Card.creatorId, A.id);
    assert.equal(p2Card.creatorName, A.name);
    assert.equal(p2Card.continuationCount, 1);
    assert.equal(p2Card.totalWords, 45);
    assert.equal(p2Card.lastAuthorId, A.id);
    assert.equal(p2Card.lastAuthorName, A.name);
    assert.equal(p2Card.lastAuthorAward, null);
    assert.equal(p2Card.isSubscribed, false);
    assert.equal(p2Card.endingSnippet, openingP2, '不超过引子长度时原样返回结尾引子');

    // B 领笔后 P1 立即从「等你接力」消失（绝不自动锁笔之外的正常领笔行为）
    res = await request(baseUrl, `/wf/api/projects/${p1}/claim`, {
      method: 'POST',
      headers: { Cookie: B.cookie },
    });
    assert.equal(res.response.status, 200);
    res = await request(baseUrl, '/wf/api/community/plaza', { headers: { Cookie: C.cookie } });
    assert.ok(!res.data.openRelayProjects.some((item) => item.id === p1), '已被领取续写权的作品不应出现在等你接力');
    assert.ok(res.data.openRelayProjects.some((item) => item.id === p2));
    assert.deepEqual(await matchingIds(C, 'open'), [p2]);
    assert.deepEqual(await matchingIds(B, 'mine'), [], '只领取续写权不等于已发表');
    assert.deepEqual(await matchingIds(A, 'open', '雾港'), [], '搜索不能绕过领笔条件');

    // B 提交续写（提交后执笔权自动释放），并佩戴称号
    const relayB = `${'潮'.repeat(600)}灯塔熄灭。`;
    res = await request(baseUrl, `/wf/api/projects/${p1}/continue`, {
      method: 'POST',
      headers: { Cookie: B.cookie },
      body: { content: relayB },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.addedContent, true);

    res = await request(baseUrl, '/wf/api/writing-awards/equip', {
      method: 'POST',
      headers: { Cookie: B.cookie },
      body: { awardKey: 'words_500' },
    });
    assert.equal(res.response.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.equippedAward.key, 'words_500');

    // 固定时间戳，确保排序断言稳定
    db.prepare('UPDATE continuations SET created_at = ? WHERE project_id = ? AND seq = 1')
      .run('2026-01-01 10:00:00', p1);
    db.prepare('UPDATE continuations SET created_at = ? WHERE project_id = ? AND seq = 2')
      .run('2026-01-01 11:00:00', p1);
    db.prepare('UPDATE continuations SET created_at = ? WHERE project_id = ? AND seq = 1')
      .run('2026-01-02 10:00:00', p2);

    res = await request(baseUrl, `/wf/api/projects/${p1}`, { headers: { Cookie: C.cookie } });
    const p1RelayId = res.data.project.continuations.find((line) => line.seq === 2).id;

    res = await request(baseUrl, '/wf/api/community/plaza', { headers: { Cookie: C.cookie } });
    assert.equal(res.response.status, 200);
    assert.deepEqual(
      res.data.openRelayProjects.map((item) => item.id),
      [p2, p1],
      '等你接力按最新续写时间倒序'
    );
    const p1Card = res.data.openRelayProjects.find((item) => item.id === p1);
    assert.equal(p1Card.continuationCount, 2);
    assert.equal(p1Card.totalWords, 125 + 605);
    assert.equal(p1Card.lastContinuationId, p1RelayId);
    assert.equal(p1Card.lastAuthorId, B.id);
    assert.equal(p1Card.lastAuthorName, B.name);
    assert.equal(p1Card.lastAuthorAward.key, 'words_500');
    assert.equal(p1Card.lastAuthorAward.title, '初试锋芒');
    assert.equal(p1Card.lastUpdatedAt, '2026-01-01 11:00:00');
    assert.ok(p1Card.endingSnippet.startsWith('…'), '超长结尾引子以省略号开头');
    assert.ok(p1Card.endingSnippet.endsWith('灯塔熄灭。'), '结尾引子取最后一段正文末尾');
    assert.equal(p1Card.endingSnippet.length, 91);
    assert.equal(p1Card.isSubscribed, false);

    // 最新段落：最新倒序 + 摘录 + 有效字数 + 佩戴称号
    const recent = res.data.recentRelays;
    assert.deepEqual(recent.map((item) => item.projectId), [p2, p1, p1]);
    assert.deepEqual(recent.map((item) => item.seq), [1, 2, 1]);
    const bRelay = recent.find((item) => item.authorId === B.id);
    assert.equal(bRelay.id, p1RelayId);
    assert.equal(bRelay.projectName, '雾港奇案');
    assert.equal(bRelay.projectStatus, 'in_progress');
    assert.equal(bRelay.wordCount, 605);
    assert.equal(bRelay.authorName, B.name);
    assert.equal(bRelay.authorAward.key, 'words_500');
    assert.equal(bRelay.isOpenForRelay, true);
    assert.equal(bRelay.createdAt, '2026-01-01 11:00:00');
    assert.equal(bRelay.excerpt, '潮'.repeat(120));
    const aOpening = recent.find((item) => item.id === p1OpeningId);
    assert.equal(aOpening.authorId, A.id);
    assert.equal(aOpening.authorAward, null);
    assert.equal(aOpening.wordCount, 125);
    assert.equal(aOpening.excerpt, '起'.repeat(120));

    // 追更标记按查看者区分
    res = await request(baseUrl, `/wf/api/projects/${p1}/subscription`, {
      method: 'POST',
      headers: { Cookie: C.cookie },
    });
    assert.equal(res.response.status, 200);
    res = await request(baseUrl, '/wf/api/community/plaza', { headers: { Cookie: C.cookie } });
    assert.equal(res.data.openRelayProjects.find((item) => item.id === p1).isSubscribed, true);
    res = await request(baseUrl, '/wf/api/community/plaza', { headers: { Cookie: A.cookie } });
    assert.equal(res.data.openRelayProjects.find((item) => item.id === p1).isSubscribed, false);

    // 已完结作品不出现在「等你接力」，接力流里也不再标记空笔待续
    res = await request(baseUrl, `/wf/api/projects/${p2}/complete`, {
      method: 'POST',
      headers: { Cookie: A.cookie },
    });
    assert.equal(res.response.status, 200);
    res = await request(baseUrl, '/wf/api/community/plaza', { headers: { Cookie: C.cookie } });
    assert.ok(!res.data.openRelayProjects.some((item) => item.id === p2), '已完结作品不应出现在等你接力');
    const completedRelay = res.data.recentRelays.find((item) => item.projectId === p2);
    assert.equal(completedRelay.projectStatus, 'completed');
    assert.equal(completedRelay.isOpenForRelay, false);

    // 大厅在分页前按登录者筛选。书名、创建者与四个视图可组合，摘要绝不返回正文。
    assert.deepEqual(await matchingIds(C, 'open', 'PLAZA_AUTHOR'), [p1]);
    assert.deepEqual(await matchingIds(C, 'subscribed'), [p1]);
    assert.deepEqual(await matchingIds(B, 'subscribed'), []);
    assert.deepEqual(await matchingIds(B, 'mine', '雾港'), [p1]);
    assert.equal((await summaries(B, {scope: 'mine', q: '雾港'})).projects[0].myCount, 1, '只统计自己已发表的段落');
    assert.equal('myCount' in (await summaries(A, {scope: 'all'})).projects[0], false);
    assert.deepEqual(await matchingIds(C, 'mine'), []);
    assert.deepEqual(await matchingIds(A, 'all', '灯塔'), [p2]);
    assert.deepEqual(await matchingIds(A, 'mine', '%_'), []);
    const mine = {scope: 'mine', limit: 1, q: 'plaza_author'};
    const firstPage = await summaries(A, mine);
    const secondPage = await summaries(A, {...mine, page: 2});
    assert.equal(firstPage.hasMore, true);
    assert.equal(secondPage.hasMore, false);
    assert.deepEqual([firstPage.projects[0].myCount, secondPage.projects[0].myCount], [1, 1], '翻页后仍包含自己的开篇数');
    assert.equal('continuations' in firstPage.projects[0], false);
    assert.deepEqual(new Set([firstPage.projects[0].id, secondPage.projects[0].id]), new Set([p1, p2]));
    const invalid = await request(baseUrl, '/wf/api/projects?summary=1&scope=unknown', {headers: { Cookie: A.cookie }});
    assert.equal(invalid.response.status, 400);

    // 撤下置顶作品不占分页名额，同名作品、个人创作记录和原文仍在。
    db.prepare('UPDATE projects SET is_pinned=1, name=? WHERE id=?').run('灯塔回声', p1);
    db.prepare('INSERT INTO project_lobby_exclusions(project_id) VALUES (?)').run(p1);
    const lobby = await summaries(A, { limit: 1, q: '灯塔' });
    assert.deepEqual(lobby.projects.map(p => p.id), [p2]);
    assert.equal(lobby.hasMore, false);
    assert.deepEqual(await matchingIds(A, 'open'), []);
    assert.deepEqual(await matchingIds(C, 'subscribed'), []);
    assert.deepEqual(await matchingIds(A, 'mine'), [p2]);
    assert.deepEqual((await summaries(B, { scope: 'mine', trackOrder: 1 })).projects.map(p => p.id), [p1]);
    const member = { headers: { Cookie: C.cookie } };
    const full = await request(baseUrl, '/wf/api/projects?q=plaza_author', member);
    assert.deepEqual(full.data.projects.map(p => p.id), [p2]);
    const direct = (await request(baseUrl, '/wf/api/projects/' + p1, member)).data.project;
    assert.equal(direct.hiddenFromLobby, true);
    assert.equal(direct.continuations.length, 2);
    db.prepare('DELETE FROM project_lobby_exclusions WHERE project_id=?').run(p1);
    db.prepare('UPDATE projects SET is_pinned=0, name=? WHERE id=?').run('雾港奇案', p1);

    // 合写记录
    res = await request(baseUrl, `/wf/api/community/creators/${A.id}`, { headers: { Cookie: B.cookie } });
    assert.equal(res.response.status, 200);
    assert.deepEqual(res.data.coWrittenProjects.map((item) => item.id), [p1]);
    assert.equal(res.data.coWrittenProjects[0].name, '雾港奇案');
    assert.equal(res.data.coWrittenProjects[0].status, 'in_progress');
    assert.equal(res.data.coWrittenProjects[0].myCount, 1);
    assert.equal(res.data.coWrittenProjects[0].theirCount, 1);
    assert.ok(res.data.coWrittenProjects[0].updatedAt);
    // 兼容字段保持不变（安卓 v1.1.26）
    assert.ok(Array.isArray(res.data.projects));
    assert.ok(Array.isArray(res.data.activities));
    assert.equal(res.data.profile.id, A.id);

    res = await request(baseUrl, `/wf/api/community/creators/${B.id}`, { headers: { Cookie: B.cookie } });
    assert.deepEqual(res.data.coWrittenProjects, [], '查看自己时返回空合写列表');
    res = await request(baseUrl, `/wf/api/community/creators/${A.id}`, { headers: { Cookie: C.cookie } });
    assert.deepEqual(res.data.coWrittenProjects, [], '未合写时返回空合写列表');
    res = await request(baseUrl, `/wf/api/community/creators/${C.id}`, { headers: { Cookie: A.cookie } });
    assert.deepEqual(res.data.coWrittenProjects, []);
    res = await request(baseUrl, '/wf/api/community/creators/does-not-exist', { headers: { Cookie: A.cookie } });
    assert.equal(res.response.status, 404);

    // projects 覆盖「我发起或参与续写」
    res = await request(baseUrl, `/wf/api/community/creators/${B.id}`, { headers: { Cookie: A.cookie } });
    assert.deepEqual(res.data.projects.map((item) => item.id), [p1], 'B 参与续写的作品应出现在其作品列表');
    res = await request(baseUrl, '/wf/api/community/profile', { headers: { Cookie: B.cookie } });
    assert.deepEqual(res.data.projects.map((item) => item.id), [p1]);
    assert.equal(res.data.projects[0].myCount, 1);
    assert.equal(res.data.projects[0].isCreator, false);
    res = await request(baseUrl, '/wf/api/community/profile', { headers: { Cookie: A.cookie } });
    assert.deepEqual(res.data.projects.map((item) => item.id).sort(), [p1, p2].sort());
    assert.equal(res.data.projects.find((item) => item.id === p1).isCreator, true);
    assert.equal(res.data.projects.find((item) => item.id === p1).myCount, 1);

    // 极简资料：旧客户端完整参数仍按原校验保存
    res = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: A.cookie },
      body: {
        displayName: '林叙',
        bio: '海岸悬疑作者',
        specialties: ['悬疑', '推理'],
        collaborationStatus: 'selective',
      },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.profile.displayName, '林叙');
    assert.deepEqual(res.data.profile.specialties, ['悬疑', '推理']);
    assert.equal(res.data.profile.collaborationStatus, 'selective');
    assert.ok(Array.isArray(res.data.projects));

    // 新版只提交笔名与签名：既有 specialties / collaborationStatus 必须保留
    res = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: A.cookie },
      body: { displayName: '林叙·夜航', bio: '一句话签名' },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.profile.displayName, '林叙·夜航');
    assert.equal(res.data.profile.bio, '一句话签名');
    assert.deepEqual(res.data.profile.specialties, ['悬疑', '推理']);
    assert.equal(res.data.profile.collaborationStatus, 'selective');

    res = await request(baseUrl, '/wf/api/community/profile', { headers: { Cookie: A.cookie } });
    assert.deepEqual(res.data.profile.specialties, ['悬疑', '推理']);
    assert.equal(res.data.profile.collaborationStatus, 'selective');
    assert.ok(Array.isArray(res.data.projects), '旧版仍包含作品');
    const previous = res.data.profile;
    for (const method of ['GET', 'POST']) {
      const compact = await request(baseUrl, '/wf/api/community/profile?projects=0', {
        method, headers: { Cookie: A.cookie },
        body: method === 'POST' ? { displayName: previous.displayName, bio: previous.bio } : undefined,
      });
      assert.equal(compact.response.status, 200);
      assert.ok(!('projects' in compact.data));
      assert.equal(compact.data.profile.displayName, previous.displayName);
      assert.deepEqual(compact.data.profile.specialties, previous.specialties);
    }

    // 长度上限不放宽
    res = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: A.cookie },
      body: { displayName: '林叙', bio: '长'.repeat(501) },
    });
    assert.equal(res.response.status, 400);
    res = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: A.cookie },
      body: { displayName: '名'.repeat(41), bio: 'ok' },
    });
    assert.equal(res.response.status, 400);

    // 非法合作状态 / 超量擅长方向仍然拦截
    res = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: A.cookie },
      body: { displayName: '林叙', bio: 'ok', collaborationStatus: 'bogus' },
    });
    assert.equal(res.response.status, 400);
    res = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: A.cookie },
      body: { displayName: '林叙', bio: 'ok', specialties: Array.from({ length: 9 }, (_, i) => `方向${i}`) },
    });
    assert.equal(res.response.status, 400);

    // 旧客户端传空数组仍按原行为写入
    res = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: A.cookie },
      body: { displayName: '林叙', bio: '签名', specialties: [], collaborationStatus: 'open' },
    });
    assert.equal(res.response.status, 200);
    assert.deepEqual(res.data.profile.specialties, []);
    assert.equal(res.data.profile.collaborationStatus, 'open');

    // 从未写过名片的新用户：默认 '[]' / 'open'
    res = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: C.cookie },
      body: { displayName: '', bio: '' },
    });
    assert.equal(res.response.status, 200);
    assert.deepEqual(res.data.profile.specialties, []);
    assert.equal(res.data.profile.collaborationStatus, 'open');
    assert.equal(res.data.profile.displayName, C.name);

    // 广场作者名优先展示 display_name
    res = await request(baseUrl, '/wf/api/community/plaza', { headers: { Cookie: C.cookie } });
    assert.equal(res.data.openRelayProjects.find((item) => item.id === p1).creatorName, '林叙');

    // 既有社区接口保持可用（安卓 v1.1.26 兼容）
    res = await request(baseUrl, '/wf/api/community/creators?query=%E6%9E%97%E5%8F%99', { headers: { Cookie: C.cookie } });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.total, 1);
    res = await request(baseUrl, '/wf/api/community/subscriptions', { headers: { Cookie: C.cookie } });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.total, 1);
    res = await request(baseUrl, '/wf/api/community/feed', { headers: { Cookie: C.cookie } });
    assert.equal(res.response.status, 200);
    assert.ok(Array.isArray(res.data.activities));
    res = await request(baseUrl, '/wf/api/community/collaboration', { headers: { Cookie: A.cookie } });
    assert.equal(res.response.status, 200);

    // 旧通知可定位到百条之外的申请，仍然只能查看原本有权读取的本项目请求。
    const addRequest = db.prepare(`INSERT INTO project_collaboration_requests
      (id,project_id,requester_id,recipient_id,request_type,role,status,created_at,updated_at)
      VALUES (?,?,?,?,'application','校对','declined',?,?)`);
    db.transaction(() => {
      for (let i = 0; i < 101; i++) {
        const stamp = new Date(Date.UTC(2000, 0, i + 1)).toISOString();
        addRequest.run('request_' + i, p1, B.id, A.id, stamp, stamp);
      }
    })();
    const requestsFor = async (project, viewer, target = '') => {
      const query = target ? '?requestId=' + encodeURIComponent(target) : '';
      const result = await request(baseUrl, `/wf/api/projects/${project}/collaboration${query}`,
        { headers: { Cookie: viewer.cookie } });
      assert.equal(result.response.status, 200);
      return result.data.collaboration.requests.map(row => row.id);
    };
    const latest = await requestsFor(p1, A);
    assert.equal(latest.length, 100);
    assert.ok(!latest.includes('request_0'));
    for (const viewer of [A, B]) {
      const selected = await requestsFor(p1, viewer, 'request_0');
      assert.equal(selected.length, 100);
      assert.equal(selected[0], 'request_0');
    }
    assert.deepEqual(await requestsFor(p1, C, 'request_0'), []);
    assert.deepEqual(await requestsFor(p2, A, 'request_0'), []);

    // 管理台按用户名、书名与当前执笔人检索，再翻页。旧客户端不带查询参数时保持原格式。
    const adminGet = (kind, cookie, params = {}) => request(baseUrl,
      '/wf/api/admin/' + kind + '?' + new URLSearchParams(params), { headers: { Cookie: cookie } });
    assert.equal((await adminGet('users', A.cookie, { q: 'plaza' })).response.status, 403);
    assert.equal((await adminGet('projects', B.cookie, { q: 'plaza' })).response.status, 403);
    db.prepare("UPDATE users SET role='admin' WHERE id=?").run(C.id);
    const insertUser = db.prepare("INSERT INTO users (id,username,password_hash,created_at) VALUES (?,?,'fixture',?)");
    const insertProject = db.prepare("INSERT INTO projects (id,name,creator_id,current_writer_id,created_at,updated_at) VALUES (?,?,?,?,?,?)");
    const oldDate = '2001-01-01T00:00:00.000Z';
    db.transaction(() => {
      for (let i = 0; i <= 205; i++) {
        const key = String(i).padStart(3, '0');
        insertUser.run('test_user_' + key, 'guest_' + key, oldDate);
        insertProject.run('test_book_' + key, '管理测试' + key, 'test_user_' + key, null, oldDate, oldDate);
      }
      insertProject.run('test_author', '测试%作品', A.id, 'test_user_205', oldDate, oldDate);
      db.prepare("UPDATE projects SET claimed_at=? WHERE id='test_author'").run(new Date().toISOString());
    })();
    const legacyUsers = await adminGet('users', C.cookie);
    assert.deepEqual(Object.keys(legacyUsers.data), ['users']);
    assert.equal(legacyUsers.data.users.length, 200);
    assert.equal(legacyUsers.data.users.some(row => row.username === 'guest_205'), false);
    const byUsername = await adminGet('users', C.cookie, { q: ' GUEST_205 ' });
    assert.deepEqual(byUsername.data.users.map(row => row.username), ['guest_205']);
    assert.ok(!('password_hash' in byUsername.data.users[0]));
    const ids = async params => (await adminGet('projects', C.cookie, params)).data.projects.map(row => row.id);
    assert.equal((await ids({})).length, 200);
    assert.deepEqual(await ids({ q: '管理测试', limit: 2, offset: 204 }), ['test_book_204', 'test_book_205']);
    assert.deepEqual(await ids({ q: 'guest_205' }), ['test_author', 'test_book_205']);
    assert.deepEqual(await ids({ q: '测试%' }), ['test_author']);
    assert.equal((await adminGet('projects', C.cookie, { q: '管理测试', limit: 0 })).response.status, 400);

    // A 发起，B 不关注、不入队，C 同时是订阅者和接笔人。
    const send = async (user, endpoint, body, status = 200) => {
      const { response, data } = await request(baseUrl, '/wf/api/' + endpoint, {
        headers: { Cookie:user.cookie }, method:body ? 'POST' : 'GET', body,
      });
      assert.equal(response.status, status, endpoint + ' ' + JSON.stringify(data));
      return data;
    };
    const initialNote = '门外会是谁？<门铃>';
    const openingDraft = 'writing-drafts/opening';
    const initial = await send(A, openingDraft, { title:'末班车', relayNote:initialNote });
    assert.equal((await send(A, openingDraft)).draft.relayNote, initialNote);
    assert.equal((await send(B, openingDraft)).draft, null);
    const changed = await send(A, openingDraft, {title:'末班车', relayNote:'灯还亮着', ifVersion:initial.version});
    assert.notEqual(changed.version, initial.version);
    await send(A, openingDraft, {title:'末班车', relayNote:initialNote, ifVersion:initial.version}, 409);
    const compatible = await send(A, openingDraft, {title:'末班车', content:'脚步声。'});
    assert.equal(compatible.draft.relayNote, '灯还亮着', '旧客户端更新正文不抹掉已保存的留言');
    await send(A, openingDraft, {relayNote:'长'.repeat(161)}, 400);
    const opening = {name:'末班车', openingMode:'manual', openingText:'脚步声。', relayNote:initialNote, requestId:'a'.repeat(32)};
    const { projectId:id } = await send(A, 'projects', opening);
    assert.equal((await send(A, 'projects', opening)).projectId, id);
    await send(A, 'projects', {...opening, relayNote:'重复请求里换了内容'}, 409);
    const root = 'projects/' + id;
    const getBook = async user => (await send(user, root)).project;
    const messages = async user => (await send(user, 'messages')).messages
      .filter(m => m.kind === 'continuation' && m.projectId === id);
    const firstLine = (await getBook(B)).continuations[0];
    assert.equal(firstLine.relayNote, initialNote);
    assert.equal(firstLine.content, opening.openingText);
    assert.equal((await summaries(B, {scope:'open',q:'末班车'})).projects[0].relayNote, initialNote);
    assert.equal((await send(A, openingDraft)).draft, null);
    await send(C, root + '/subscription', {});
    await send(B, root + '/claim', {});
    const draft = root + '/draft';
    const { version } = await send(B, draft);
    const note = '窗帘后面的人是谁？';
    const saved = await send(B, draft, {content:'', relayNote:note, readingChoice:{approve:false}, ifVersion:version, release:true});
    assert.ok(saved.released);
    assert.equal((await send(B, draft)).draft.relayNote, note);
    assert.equal((await send(A, draft)).draft, null);
    assert.deepEqual(await messages(A), []);
    assert.ok(!JSON.stringify(await getBook(C)).includes(note));
    await send(B, root + '/claim', {});
    const publish = {content:'钟响了。', relayNote:note, requestId:'b'.repeat(32)};
    await send(B, root + '/continue', {...publish,relayNote:'长'.repeat(161)}, 400);
    await send(B, root + '/continue', publish);
    await send(B, root + '/continue', publish);
    await send(B, root + '/continue', {...publish,relayNote:'换了留言'},409);
    assert.equal((await send(B, draft)).draft, null);
    const second = (await getBook(C)).continuations.at(-1);
    assert.equal(second.relayNote, note);
    const [reply] = await messages(A);
    assert.equal((await messages(A)).length, 1);
    assert.equal(reply.title, '你的故事有了下文');
    assert.equal(reply.actionLabel, '看看下文');
    assert.equal(reply.relayCount, 1);
    assert.equal(reply.previousEnd, opening.openingText);
    assert.equal(reply.nextStart, publish.content);
    assert.equal(reply.targetId, second.id);
    assert.deepEqual(await messages(B), []);
    const [following] = await messages(C);
    assert.equal(following.relayReply, false);
    assert.equal(following.title, '追更作品有了新段落');
    const next = async (author,content) => {
      await send(author, root + '/claim', {});
      await send(author, root + '/continue', {content});
    };
    await next(C, '门开了。');
    const [directReply] = await messages(B);
    assert.equal(directReply.previousEnd, publish.content, '未入队、未订阅的上一笔作者同样收到下文');
    assert.equal(directReply.nextStart, '门开了。');
    const merged = await messages(A);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].relayCount, 2);
    assert.equal(merged[0].targetId, second.id, '后续普通更新保留直接接笔的段落');
    await send(A, 'messages/' + reply.id + '/read', {});
    await next(B, '一把旧伞。');
    const after = await messages(C);
    assert.equal(after.length, 1);
    assert.equal(after[0].relayCount, 2);
    assert.ok(after[0].relayReply);
    assert.equal(after[0].nextStart, '一把旧伞。');
    assert.equal((await messages(A)).length, 2, '读过之后再来新段落应另发通知');
    await next(B, '还是那条街。');
    assert.deepEqual(await messages(B), [directReply], '自己的续写不通知自己');

    const page = 'community/creators/' + A.id + '?view=writing';
    assert.equal((await request(baseUrl, '/wf/api/' + page)).response.status, 401);
    const profile = await send(B, page);
    assert.equal(profile.projects.find(item => item.id === id).shared, 1);
    assert.equal((await send(A, page)).projects.find(item => item.id === id).shared, 0);
    assert.equal(profile.writings.find(item => item.projectId === id).lineId, firstLine.id);
    assert.doesNotMatch(JSON.stringify(profile), /relayNote|门铃|activities|awards|followers/);
    await send(A, page + '&page=0', undefined, 400);
    assert.deepEqual(await matchingIds(A, 'together', '末班车'), []);
    await send(A, root + '/complete', {});
    const completed = await getBook(B);
    assert.match(completed.completedAt, /^\d{4}-\d\d-\d\d /);
    assert.equal(completed.continuations.length, 5);
    assert.deepEqual(await matchingIds(B, 'together', '末班车'), [id]);
    const solo = await send(A, 'projects', { name:'只写一笔', openingMode:'manual', openingText:'一个人走。' });
    await send(A, 'projects/' + solo.projectId + '/complete', {});
    assert.deepEqual(await matchingIds(A, 'together', '只写一笔'), []);
    db.prepare('INSERT INTO project_lobby_exclusions(project_id) VALUES (?)').run(id);
    assert.deepEqual(await matchingIds(B, 'together', '末班车'), []);
    const hidden = await send(C, page);
    assert.ok(!hidden.projects.some(item => item.id === id) && !hidden.writings.some(item => item.projectId === id));
    db.prepare('DELETE FROM project_lobby_exclusions WHERE project_id=?').run(id);
    db.prepare("UPDATE users SET role='admin' WHERE id=?").run(C.id);
    await send(C, root + '/reopen', {});
    assert.equal((await getBook(A)).completedAt, undefined);
    assert.deepEqual(await matchingIds(A, 'together', '末班车'), []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('relay plaza test passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
