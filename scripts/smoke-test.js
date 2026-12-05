const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createApp } = require('../aliyun-backend/wf-app');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { getSiteKnowledge } = require('../aliyun-backend/site-knowledge');

async function request(baseUrl, pathName, options = {}) {
  const headers = { ...(options.headers || {}) };
  let body = options.body;
  if (body && typeof body !== 'string') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const response = await fetch(baseUrl + pathName, {
    method: options.method || 'GET',
    headers,
    body,
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  return { response, data };
}

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-smoke-'));
  const knowledgeFixtureDir = path.join(tmpDir, 'knowledge');
  fs.mkdirSync(knowledgeFixtureDir);
  fs.writeFileSync(
    path.join(knowledgeFixtureDir, 'demo.html'),
    '<!doctype html><title>测试页</title><main><h1>旧功能</h1><button>旧按钮</button></main>'
  );
  const oldKnowledge = getSiteKnowledge(knowledgeFixtureDir);
  fs.writeFileSync(
    path.join(knowledgeFixtureDir, 'demo.html'),
    '<!doctype html><title>测试页</title><main><h1>新功能</h1><button>开始新流程</button><p>这是自动学习的新说明。</p></main>'
  );
  fs.writeFileSync(
    path.join(knowledgeFixtureDir, '._deleted.html'),
    '<!doctype html><title>已删除功能的系统元数据</title>'
  );
  const newKnowledge = getSiteKnowledge(knowledgeFixtureDir);
  assert.notEqual(newKnowledge.version, oldKnowledge.version);
  assert.ok(newKnowledge.text.includes('开始新流程'));
  assert.equal(newKnowledge.pageCount, 1);
  assert.ok(!newKnowledge.text.includes('已删除功能的系统元数据'));

  const siteRoot = path.resolve(__dirname, '..');
  const mainPages = ['index.html', 'wf.html', 'worldbook.html', 'paca.html'];
  for (const fileName of mainPages) {
    const html = fs.readFileSync(path.join(siteRoot, fileName), 'utf8');
    assert.ok(html.includes('site-assistant.css') && html.includes('site-assistant.js'), `${fileName} 缺少 AI 助手`);
    assert.doesNotMatch(html, /<details\b/i, `${fileName} 含折叠入口`);
    assert.ok(html.includes('site-ui.css'), `${fileName} 缺少统一界面样式`);
    assert.ok(html.includes('site-writing.css'), `${fileName} 缺少创作主题样式`);
    assert.doesNotMatch(html, /site-(?:flow|theme|art)\.(?:css|js)/, `${fileName} 加载了后续版本的界面资源`);
    assert.doesNotMatch(html, /href\s*=\s*["'][^"']*(?:library\.html|keeper\.html|tavern-login\.html|www\.wanderingfiction\.xyz)/, `${fileName} 包含已下线功能的入口`);
    assert.ok(html.includes('data-wf-page='), `${fileName} 缺少页面界面标识`);
  }
  const writingTheme = fs.readFileSync(path.join(siteRoot, 'site-writing.css'), 'utf8');
  assert.ok(writingTheme.includes('school-of-athens-bg-mobile.jpg'), '创作主题缺少手机端轻量背景');
  assert.ok(fs.statSync(path.join(siteRoot, 'site-ui.css')).size < 8 * 1024);
  const mobileBackgroundPath = path.join(siteRoot, 'school-of-athens-bg-mobile.jpg');
  assert.ok(fs.statSync(mobileBackgroundPath).size < 150 * 1024);

  const legacyDb = openDatabase(path.join(tmpDir, 'wf-legacy-messages.db'));
  legacyDb.exec(`
    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      from_admin_id TEXT,
      content TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      read_at TEXT
    );
  `);
  runMigrations(legacyDb);
  const migratedMessageColumns = new Set(
    legacyDb.prepare('PRAGMA table_info(messages)').all().map((column) => column.name)
  );
  for (const columnName of ['kind', 'title', 'project_id', 'action', 'target_id']) {
    assert.ok(migratedMessageColumns.has(columnName), `旧消息表缺少迁移列 ${columnName}`);
  }
  legacyDb.close();

  const legacyOutlineDb = openDatabase(path.join(tmpDir, 'wf-legacy-outline.db'));
  legacyOutlineDb.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'in_progress',
      creator_id TEXT,
      current_writer_id TEXT,
      lock_version INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE continuations (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      author_id TEXT,
      content TEXT NOT NULL,
      handoff_progress TEXT NOT NULL DEFAULT '',
      handoff_threads TEXT NOT NULL DEFAULT '',
      handoff_suggestion TEXT NOT NULL DEFAULT '',
      seq INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(project_id, seq)
    );
    CREATE TABLE writing_drafts (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      draft_type TEXT NOT NULL,
      project_id TEXT,
      opening_mode TEXT NOT NULL DEFAULT 'manual',
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      ai_requirement TEXT NOT NULL DEFAULT '',
      handoff_progress TEXT NOT NULL DEFAULT '',
      handoff_threads TEXT NOT NULL DEFAULT '',
      handoff_suggestion TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  runMigrations(legacyOutlineDb);
  assert.ok(legacyOutlineDb.prepare('PRAGMA table_info(continuations)').all().some(
    (column) => column.name === 'outline_node_id'
  ));
  for (const columnName of ['outline_node_id', 'outline_complete']) {
    assert.ok(legacyOutlineDb.prepare('PRAGMA table_info(writing_drafts)').all().some(
      (column) => column.name === columnName
    ));
  }
  assert.ok(legacyOutlineDb.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_continuations_outline_node'"
  ).get());
  legacyOutlineDb.close();

  const legacyFeedbackDb = openDatabase(path.join(tmpDir, 'wf-legacy-feedback.db'));
  legacyFeedbackDb.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'in_progress',
      creator_id TEXT,
      current_writer_id TEXT,
      lock_version INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE project_feedback (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      author_id TEXT,
      category TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  runMigrations(legacyFeedbackDb);
  const migratedFeedbackColumns = new Set(
    legacyFeedbackDb.prepare('PRAGMA table_info(project_feedback)').all()
      .map((column) => column.name)
  );
  for (const columnName of [
    'creator_response',
    'responded_by',
    'responded_at',
    'linked_discussion_id',
    'linked_task_id',
  ]) {
    assert.ok(
      migratedFeedbackColumns.has(columnName),
      `旧回响表缺少迁移列 ${columnName}`
    );
  }
  for (const indexName of ['idx_project_feedback_discussion', 'idx_project_feedback_task']) {
    assert.ok(legacyFeedbackDb.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?"
    ).get(indexName), `旧回响表缺少迁移索引 ${indexName}`);
  }
  legacyFeedbackDb.close();

  const db = openDatabase(path.join(tmpDir, 'wf.db'));
  runMigrations(db);
  assert.ok(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'writing_drafts'"
  ).get());
  assert.ok(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_discussions'"
  ).get());
  assert.ok(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'continuation_reviews'"
  ).get());
  assert.ok(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'continuation_revisions'"
  ).get());
  assert.ok(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'continuation_revision_reviews'"
  ).get());
  assert.ok(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'creator_profiles'"
  ).get());
  assert.ok(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'creator_follows'"
  ).get());
  assert.ok(db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_subscriptions'"
  ).get());
  for (const tableName of [
    'project_feedback',
    'project_feedback_supports',
    'project_discussion_supports',
    'project_discussion_replies',
    'project_discussion_consensus',
    'project_recruitment',
    'project_team_members',
    'project_collaboration_requests',
    'project_tasks',
    'project_outline_nodes',
    'project_task_paca_links',
  ]) {
    assert.ok(db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    ).get(tableName), `${tableName} 未创建`);
  }
  const feedbackColumns = new Set(
    db.prepare('PRAGMA table_info(project_feedback)').all().map((column) => column.name)
  );
  for (const columnName of [
    'creator_response',
    'responded_by',
    'responded_at',
    'linked_discussion_id',
    'linked_task_id',
  ]) {
    assert.ok(feedbackColumns.has(columnName), `project_feedback 缺少 ${columnName}`);
  }
  assert.ok(db.prepare('PRAGMA table_info(projects)').all().some(
    (column) => column.name === 'collaboration_brief'
  ));
  for (const tableName of ['continuations', 'writing_drafts']) {
    const columns = new Set(
      db.prepare(`PRAGMA table_info(${tableName})`).all().map((column) => column.name)
    );
    for (const columnName of [
      'handoff_progress',
      'handoff_threads',
      'handoff_suggestion',
    ]) {
      assert.ok(columns.has(columnName), `${tableName} 缺少 ${columnName}`);
    }
  }
  assert.ok(db.prepare('PRAGMA table_info(continuations)').all().some(
    (column) => column.name === 'outline_node_id'
  ));
  for (const columnName of ['outline_node_id', 'outline_complete']) {
    assert.ok(db.prepare('PRAGMA table_info(writing_drafts)').all().some(
      (column) => column.name === columnName
    ), `writing_drafts 缺少 ${columnName}`);
  }
  const messageColumns = new Set(
    db.prepare('PRAGMA table_info(messages)').all().map((column) => column.name)
  );
  for (const columnName of ['kind', 'title', 'project_id', 'action', 'target_id']) {
    assert.ok(messageColumns.has(columnName), `消息表缺少 ${columnName}`);
  }

  let assistantCallCount = 0;

  const app = createApp({
    db,
    corsOrigin: 'http://127.0.0.1',
    siteRoot,
    aiProvider: {
      name: 'test',
      async generateOpening(name) {
        return `${name} 的测试开头。`;
      },
      async generateProjectDraft(requirement) {
        return {
          title: '测试草稿',
          opening: `根据${requirement}生成的测试开头。`,
        };
      },
      async assistWorldbook(input) {
        if (input.mode === 'review') {
          return { mode: 'review', review: '时间线清晰，建议补充阵营之间的资源冲突。' };
        }
        return {
          mode: 'entry',
          entry: {
            category: input.category,
            title: 'AI 测试条目',
            content: `根据${input.requirement}生成的世界设定。`,
            keywords: ['测试', '世界设定'],
          },
        };
      },
      async generatePacaReport(input) {
        return `${input.date} PACA 测试报告：计划 ${input.plannedScore} 分，实际 ${input.actualScore} 分。`;
      },
      async answerSiteAssistant(input) {
        assistantCallCount += 1;
        return `**测试助手**已读取知识版本 ${input.knowledgeVersion}，问题是：${input.question}`;
      },
    },
  });

  const { server, baseUrl } = await listen(app);
  try {
    let result = await request(baseUrl, '/wf/api/health', {
      headers: { Origin: 'http://127.0.0.1' },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.ok, true);
    assert.equal(result.response.headers.get('access-control-allow-origin'), 'http://127.0.0.1');
    const hostileOrigin = await request(baseUrl, '/wf/api/health', {
      headers: { Origin: 'https://attacker.example' },
    });
    assert.equal(hostileOrigin.response.status, 200);
    assert.equal(hostileOrigin.response.headers.get('access-control-allow-origin'), null);
    assert.equal(hostileOrigin.response.headers.get('access-control-allow-credentials'), null);
    const allowedPreflight = await request(baseUrl, '/wf/api/health', {
      method: 'OPTIONS',
      headers: { Origin: 'http://127.0.0.1' },
    });
    assert.equal(allowedPreflight.response.status, 204);
    const deniedPreflight = await request(baseUrl, '/wf/api/health', {
      method: 'OPTIONS',
      headers: { Origin: 'https://attacker.example' },
    });
    assert.equal(deniedPreflight.response.status, 403);
    const deniedCrossSiteWrite = await request(baseUrl, '/wf/api/assistant/chat', {
      method: 'POST',
      headers: { Origin: 'https://attacker.example' },
      body: { question: '跨站伪造写请求测试' },
    });
    assert.equal(deniedCrossSiteWrite.response.status, 403);
    const deniedNullOriginWrite = await request(baseUrl, '/wf/api/assistant/chat', {
      method: 'POST',
      headers: { Origin: 'null' },
      body: { question: '沙箱空来源写请求测试' },
    });
    assert.equal(deniedNullOriginWrite.response.status, 403);
    assert.equal(result.data.paca, true);
    assert.equal(result.data.assistant, true);
    assert.equal(result.data.writingDrafts, true);
    assert.equal(result.data.collaborationRooms, true);
    assert.equal(result.data.creatorCommunity, true);
    assert.equal(result.data.collaborationTeams, true);
    assert.equal(result.data.collaborationTasks, undefined);
    assert.equal(result.data.creatorWorkspace, true);
    assert.equal(result.data.creatorNotifications, true);
    assert.equal(result.data.collaborationRecruitmentBoard, true);
    assert.equal(result.data.paragraphComments, true);
    assert.equal(result.data.continuationRevisions, true);
    for (const retired of ['discussionConsensus','writingContext','continuationReviews','continuationHandoffs','collaborativeOutline']) assert.ok(!(retired in result.data));
    assert.equal(result.data.projectSubscriptions, true);
    assert.equal(result.data.projectFeedback, true);

    result = await request(baseUrl, '/wf/api/creator/workspace');
    assert.equal(result.response.status, 401);

    result = await request(baseUrl, '/wf/api/flow/summary');
    assert.equal(result.response.status, 401);

    result = await request(baseUrl, '/wf/api/community/recruitments');
    assert.equal(result.response.status, 401);

    result = await request(baseUrl, '/wf/api/community/subscriptions');
    assert.equal(result.response.status, 401);

    result = await request(baseUrl, '/wf/api/projects/missing/feedback');
    assert.equal(result.response.status, 401);

    result = await request(baseUrl, '/wf/api/projects/missing/feedback/missing/response', {
      method: 'POST',
      body: { response: '未登录回应。' },
    });
    assert.equal(result.response.status, 401);

    result = await request(baseUrl, '/wf/api/assistant/status');
    assert.equal(result.response.status, 200);
    assert.equal(result.data.provider, 'test');
    assert.equal(result.data.pageCount, mainPages.length);
    assert.deepEqual([...result.data.pages].sort(), [...mainPages].sort());
    assert.ok(result.data.knowledgeVersion);

    result = await request(baseUrl, '/wf/api/assistant/chat', {
      method: 'POST',
      body: {
        question: 'PACA 如何生成每日报告？',
        page: { path: '/paca.html', title: 'WF · PACA' },
        history: [{ role: 'user', content: '我已经完成计划。' }],
      },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.answer.includes('PACA 如何生成每日报告'));
    assert.ok(!result.data.answer.includes('**'));
    assert.equal(result.data.provider, 'test');
    assert.ok(result.data.knowledgeVersion);
    assert.equal(result.data.cached, false);

    result = await request(baseUrl, '/wf/api/assistant/chat', {
      method: 'POST',
      body: {
        question: '模块三是什么？',
        page: { path: '/index.html?from=test' },
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.cached, false);
    assert.equal(assistantCallCount, 2);

    result = await request(baseUrl, '/wf/api/assistant/chat', {
      method: 'POST',
      body: {
        question: '  模块三是什么？  ',
        page: { path: '/index.html#modules' },
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.cached, true);
    assert.equal(assistantCallCount, 2);

    result = await request(baseUrl, '/wf/api/assistant/chat', {
      method: 'POST',
      body: { question: '   ' },
    });
    assert.equal(result.response.status, 400);

    const overlongPassRegister = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      body: { username: 'overlong_user', password: 'x'.repeat(129) },
    });
    assert.equal(overlongPassRegister.response.status, 400);

    const raceRegistrations = await Promise.all([
      request(baseUrl, '/wf/api/auth/register', {
        method: 'POST',
        body: { username: 'race_writer', password: 'password123' },
      }),
      request(baseUrl, '/wf/api/auth/register', {
        method: 'POST',
        body: { username: 'race_writer', password: 'password123' },
      }),
    ]);
    assert.deepEqual(
      raceRegistrations.map((item) => item.response.status).sort((a, b) => a - b),
      [200, 409]
    );
    db.prepare("DELETE FROM users WHERE username = 'race_writer'").run();

    result = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      body: { username: 'admin', password: '123456' },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.role, 'admin');

    result = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: '123456' },
    });
    assert.equal(result.response.status, 200);
    const cookie = result.response.headers.get('set-cookie');
    assert.ok(cookie && cookie.includes('wf_sid='));
    assert.match(cookie, /SameSite=Lax/i);
    const adminUserId = result.data.user.id;

    // SQLite fixtures use the same Beijing wall-clock strings as message writes.
    const seedNotice = db.prepare(`INSERT INTO messages (id, user_id, content, is_read, created_at, read_at)
      VALUES (?, ?, 'retention test', ?, datetime('now', '+8 hours', '-40 days'),
              CASE WHEN ? THEN datetime('now', '+8 hours', '-30 days', ?) END)`);
    seedNotice.run('retention-expired', adminUserId, 1, 1, '-1 hour');
    seedNotice.run('retention-recent', adminUserId, 1, 1, '+1 hour');
    seedNotice.run('retention-unread', adminUserId, 0, 0, '-1 hour');
    const me = await request(baseUrl, '/wf/api/auth/me', { headers: { Cookie: cookie } });
    assert.equal(me.data.loggedIn, true);
    assert.deepEqual(db.prepare("SELECT id FROM messages WHERE id LIKE 'retention-%' ORDER BY id").pluck().all(),
      ['retention-recent', 'retention-unread']);
    db.prepare("DELETE FROM messages WHERE id LIKE 'retention-%'").run();

    result = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        displayName: '主编',
        bio: '擅长把零散灵感整理成可以接力的故事。',
        specialties: ['悬疑', '结构设计'],
        collaborationStatus: 'open',
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.profile.displayName, '主编');
    assert.deepEqual(result.data.profile.specialties, ['悬疑', '结构设计']);
    assert.equal(result.data.profile.collaborationStatusLabel, '欢迎合作');
    assert.equal(result.data.profile.isSelf, true);

    result = await request(baseUrl, '/wf/api/community/creators');
    assert.equal(result.response.status, 401);

    result = await request(baseUrl, `/wf/api/community/creators/${adminUserId}/follow`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 400);

    result = await request(baseUrl, '/wf/api/writing-drafts/opening', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        openingMode: 'manual',
        title: '云端开篇',
        content: '跨设备保存的故事开头。',
        aiRequirement: '',
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.draft.title, '云端开篇');
    assert.ok(result.data.draft.updatedAtEpochMs > 0);

    result = await request(baseUrl, '/wf/api/creator/workspace', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.workspace.openingDraft.title, '云端开篇');
    assert.equal(result.data.workspace.openingDraft.characterCount, 11);
    assert.equal(result.data.workspace.openingDraft.preview, '跨设备保存的故事开头。');
    assert.equal(
      Object.prototype.hasOwnProperty.call(result.data.workspace.openingDraft, 'content'),
      false
    );
    assert.equal(result.data.workspace.activeWriting.length, 0);
    assert.equal(result.data.workspace.todayPaca.totals.taskCount, 0);

    result = await request(baseUrl, '/wf/api/flow/summary', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.flow.steps.length, 3);
    assert.deepEqual(
      result.data.flow.steps.map((step) => step.id),
      ['worldbook', 'novel', 'paca']
    );
    assert.equal(result.data.flow.next, 'worldbook');

    result = await request(baseUrl, '/wf/api/writing-drafts/opening', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.draft.content, '跨设备保存的故事开头。');

    result = await request(baseUrl, '/wf/api/projects', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { name: '冒烟测试', openingMode: 'manual', openingText: '第一段。' },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.projectId);
    const projectId = result.data.projectId;

    result = await request(baseUrl, '/wf/api/writing-drafts/opening', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.draft, null);

    result = await request(baseUrl, '/wf/api/ai/project-draft', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { requirement: '一段关于夜航和旧车站的开头' },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.title, '测试草稿');
    assert.ok(result.data.opening.includes('旧车站'));

    result = await request(baseUrl, '/wf/api/projects', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        openingMode: 'ai',
        aiRequirement: '一段关于夜航和旧车站的开头',
      },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.projectId);

    result = await request(baseUrl, '/wf/api/projects', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.projects.length, 2);
    assert.equal(result.data.projects[0].continuations.length, 1);
    const fullProjectsBytes = Buffer.byteLength(JSON.stringify(result.data));

    result = await request(baseUrl, '/wf/api/projects?summary=1', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.projects.length, 2);
    assert.equal(result.data.projects[0].continuationCount, 1);
    assert.ok(result.data.projects[0].characterCount > 0);
    assert.equal(result.data.projects[0].authorCount, 1);
    assert.equal(
      Object.prototype.hasOwnProperty.call(result.data.projects[0], 'continuations'),
      false
    );
    assert.ok(Buffer.byteLength(JSON.stringify(result.data)) < fullProjectsBytes);
    assert.equal(result.data.hasMore, false);

    const pagedSummaryPage1 = await request(baseUrl, '/wf/api/projects?summary=1&limit=1&page=1', {
      headers: { Cookie: cookie },
    });
    assert.equal(pagedSummaryPage1.response.status, 200);
    assert.equal(pagedSummaryPage1.data.projects.length, 1);
    assert.equal(pagedSummaryPage1.data.hasMore, true);
    assert.equal(pagedSummaryPage1.data.page, 1);
    assert.equal(pagedSummaryPage1.data.limit, 1);

    const pagedSummaryPage2 = await request(baseUrl, '/wf/api/projects?summary=1&limit=1&page=2', {
      headers: { Cookie: cookie },
    });
    assert.equal(pagedSummaryPage2.response.status, 200);
    assert.equal(pagedSummaryPage2.data.projects.length, 1);
    assert.equal(pagedSummaryPage2.data.hasMore, false);
    assert.notEqual(pagedSummaryPage2.data.projects[0].id, pagedSummaryPage1.data.projects[0].id);

    const invalidProjectsLimit = await request(baseUrl, '/wf/api/projects?summary=1&limit=0', {
      headers: { Cookie: cookie },
    });
    assert.equal(invalidProjectsLimit.response.status, 400);

    result = await request(baseUrl, `/wf/api/projects/${projectId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.project.id, projectId);
    assert.equal(result.data.project.continuations.length, 1);
    const firstContinuationId = result.data.project.continuations[0].id;
    const firstContinuationContent = result.data.project.continuations[0].content;
    assert.equal(result.data.project.continuations[0].revisionCount, 0);

    for (const [method, route] of [
      ['POST', 'collaboration/brief'], ['POST', 'collaboration/outline'],
      ['POST', 'collaboration/outline/old'], ['POST', 'collaboration/outline/old/move'], ['DELETE', 'collaboration/outline/old'],
      ['POST', 'collaboration/discussions'], ['GET', 'collaboration/discussions/old'], ['DELETE', 'collaboration/discussions/old'],
      ['POST', 'collaboration/discussions/old/support'], ['POST', 'collaboration/discussions/old/replies'],
      ['DELETE', 'collaboration/discussions/old/replies/old'], ['POST', 'collaboration/discussions/old/consensus'],
      ['POST', 'collaboration/tasks'], ['POST', 'collaboration/tasks/old'], ['POST', 'collaboration/tasks/old/claim'],
      ['POST', 'collaboration/tasks/old/paca'], ['DELETE', 'collaboration/tasks/old'],
      ['POST', 'collaboration/reviews'], ['DELETE', 'collaboration/reviews/old'], ['POST', 'collaboration/reviews/old/resolve'],
      ['GET', 'writing-context'], ['POST', 'handoff-draft'], ['POST', 'feedback/old/convert'],
    ]) {
      const resp = await fetch(`${baseUrl}/wf/api/projects/${projectId}/${route}`, {method, headers: { Cookie: cookie }});
      assert.equal(resp.status, 404, `${method} ${route} must be retired`);
    }
    const firstOutlineNodeId = 'historical-outline';
    db.prepare(`INSERT INTO project_outline_nodes(id,project_id,title,created_at,updated_at) VALUES (?,?,'Old','2000','2000')`).run(firstOutlineNodeId,projectId);
    const historicalOutline = () => db.prepare('SELECT * FROM project_outline_nodes WHERE id=?').get(firstOutlineNodeId);
    const beforeOutline = historicalOutline();

    result = await request(baseUrl, `/wf/api/projects/${projectId}/claim`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, `/wf/api/projects/${projectId}/draft`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        content: '一段跨设备续写草稿。',
        handoff: {
          progress: '让站台时钟开始倒走。',
          openThreads: '时间异常的原因未知。',
          nextSuggestion: '从乘客注意到时钟继续。',
        },
        outlineNodeId: firstOutlineNodeId,
        completeOutlineNode: true,
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.draft.content, '一段跨设备续写草稿。');
    assert.ok(!('handoff' in result.data.draft) && !('outlineNodeId' in result.data.draft));
    assert.ok(result.data.draft.updatedAtEpochMs > 0);
    const draftMeta = db.prepare('SELECT handoff_progress,outline_node_id,outline_complete FROM writing_drafts WHERE project_id=?');
    assert.deepEqual(draftMeta.get(projectId), { handoff_progress:'', outline_node_id:null, outline_complete:0 });
    db.prepare(`UPDATE writing_drafts SET handoff_progress='old',outline_node_id=?,outline_complete=1 WHERE project_id=?`).run(firstOutlineNodeId,projectId);
    const savedMeta = draftMeta.get(projectId);
    result = await request(baseUrl, `/wf/api/projects/${projectId}/draft`, { method:'POST',headers:{Cookie:cookie},
      body:{content:'一段跨设备续写草稿。',handoff:{progress:'x'.repeat(2000)},outlineNodeId:'missing'} });
    assert.equal(result.response.status,200);
    assert.deepEqual(draftMeta.get(projectId),savedMeta);

    result = await request(baseUrl, `/wf/api/projects/${projectId}/draft`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.draft.content, '一段跨设备续写草稿。');

    result = await request(baseUrl, '/wf/api/creator/workspace', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.workspace.openingDraft, null);
    assert.equal(result.data.workspace.activeWriting.length, 1);
    assert.equal(result.data.workspace.activeWriting[0].projectId, projectId);
    assert.equal(result.data.workspace.activeWriting[0].draftCharacterCount, 10);
    assert.equal(result.data.workspace.activeWriting[0].draftPreview, '一段跨设备续写草稿。');
    assert.equal(
      Object.prototype.hasOwnProperty.call(result.data.workspace.activeWriting[0], 'content'),
      false
    );

    result = await request(baseUrl, `/wf/api/projects/${projectId}/continue`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        content: '正式提交的第二段。',
        handoff: {
          progress: '站台时钟开始倒走。',
          openThreads: '时间异常的原因未知。',
          nextSuggestion: '下一棒从乘客发现异常继续。',
        },
        outlineNodeId: firstOutlineNodeId,
        completeOutlineNode: true,
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.addedContent, true);

    result = await request(baseUrl, `/wf/api/projects/${projectId}/draft`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.draft, null);

    result = await request(baseUrl, '/wf/api/creator/workspace', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.workspace.activeWriting.length, 0);

    result = await request(baseUrl, `/wf/api/projects/${projectId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.project.continuations.length, 2);
    assert.ok(!('outlineNode' in result.data.project.continuations[1]));
    assert.deepEqual(historicalOutline(), beforeOutline);
    assert.deepEqual(db.prepare('SELECT handoff_progress,outline_node_id FROM continuations WHERE project_id=? AND seq=2').get(projectId), {handoff_progress:'',outline_node_id:null});
    for (const [method, retiredPath] of [
      ['GET', '/wf/api/library/books'], ['POST', '/wf/api/library/books'],
      ['GET', '/wf/api/keeper'], ['POST', '/wf/api/keeper/items'],
      ['GET', '/wf/api/keeper/export'], ['POST', '/wf/api/keeper/import'],
      ['GET', '/wf/api/auth/st-auth'],
    ]) {
      // Use an authenticated admin and check the status without assuming a JSON body.
      const retired = await fetch(baseUrl + retiredPath, { method, headers: { Cookie: cookie }, redirect: 'manual' });
      assert.equal(retired.status, 404, `${method} ${retiredPath} must be retired`);
    }
    for (const retiredPage of ['library.html', 'keeper.html', 'tavern-login.html']) {
      assert.ok(!fs.existsSync(path.join(siteRoot, retiredPage)), `${retiredPage} must be removed`);
    }

    result = await request(baseUrl, '/wf/api/worldbooks', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        title: '雾港世界书',
        genre: '都市奇幻',
        tone: '克制、悬疑',
        premise: '一座只在雨夜出现的港口城市。',
        coreConflict: '居民必须用记忆换取通行权。',
        worldRules: '日出后所有外来者会忘记港口。',
        linkedProjectId: projectId,
      },
    });
    assert.equal(result.response.status, 200);
    const worldbookId = result.data.id;
    assert.ok(worldbookId);

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}/entries`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        category: 'character',
        title: '守灯人',
        content: '负责点亮雾港最后一盏灯，知道城市消失的原因。',
        keywords: ['守灯人', '灯塔'],
      },
    });
    assert.equal(result.response.status, 200);
    const characterId = result.data.id;

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}/entries`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        category: 'location',
        title: '旧灯塔',
        content: '位于港口尽头，地下保存着被交易的记忆。',
        keywords: ['旧灯塔', '港口'],
      },
    });
    assert.equal(result.response.status, 200);
    const locationId = result.data.id;

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}/relations`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        sourceEntryId: characterId,
        targetEntryId: locationId,
        label: '守护',
        description: '守灯人从不允许陌生人进入地下室。',
      },
    });
    assert.equal(result.response.status, 200);
    const relationId = result.data.id;

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.worldbook.linkedProjectId, projectId);
    assert.equal(result.data.worldbook.isPublic, false);
    assert.equal(result.data.entries.length, 2);
    assert.equal(result.data.relations.length, 1);

    const publicWorldbooksPath = '/wf/api/public/worldbooks';
    const publicWorldbookPath = `${publicWorldbooksPath}/${worldbookId}`;
    const publicationPath = `/wf/api/worldbooks/${worldbookId}/publication`;
    result = await request(baseUrl, publicWorldbooksPath);
    assert.deepEqual(result.data.worldbooks, []);
    result = await request(baseUrl, publicWorldbookPath);
    assert.equal(result.response.status, 404);
    result = await request(baseUrl, publicationPath, { method: 'POST', body: { isPublic: true } });
    assert.equal(result.response.status, 401);
    result = await request(baseUrl, publicationPath, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { isPublic: 'true' },
    });
    assert.equal(result.response.status, 400);
    result = await request(baseUrl, publicationPath, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { isPublic: true },
    });
    assert.equal(result.data.isPublic, true);
    result = await request(baseUrl, `${publicWorldbooksPath}?q=${encodeURIComponent('雾港')}`);
    assert.deepEqual(result.data.worldbooks.map((book) => book.id), [worldbookId]);
    result = await request(baseUrl, `${publicWorldbooksPath}?q=missing`);
    assert.deepEqual(result.data.worldbooks, []);
    result = await request(baseUrl, publicWorldbookPath);
    assert.equal(result.response.headers.get('cache-control'), 'no-store');
    assert.equal(result.data.worldbook.title, '雾港世界书');
    assert.equal(result.data.worldbook.linkedProjectId, undefined);
    assert.equal(result.data.entries.length, 2);
    assert.equal(result.data.relations.length, 1);

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    for (const key of ['brief','tasks','outline','discussions','reviewTargets','taskCounts','reviewCount']) assert.ok(!(key in result.data.collaboration));
    assert.equal(result.data.collaboration.worldbooks.length, 1);
    assert.equal(result.data.collaboration.worldbooks[0].title, '雾港世界书');
    assert.equal(result.data.collaboration.worldbooks[0].entries.length, 2);
    assert.equal(result.data.collaboration.worldbooks[0].relations.length, 1);

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}/ai-assist`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { mode: 'entry', category: 'faction', requirement: '补充一个管理记忆交易的组织' },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.entry.title, 'AI 测试条目');
    assert.equal(result.data.entry.category, 'faction');

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}/ai-assist`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { mode: 'review', requirement: '检查时间线与阵营冲突' },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.review.includes('时间线'));

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}/export`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.entries['0'].constant);
    assert.ok(Array.isArray(result.data.entries['1'].key));
    assert.equal(result.data.name, '雾港世界书');

    const pacaDate = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        title: '完成核心开发',
        description: '完成 PACA 的后端与页面',
        plannedScore: 60,
      },
    });
    assert.equal(result.response.status, 200);
    const pacaTaskOne = result.data.id;

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        title: '执行回归测试',
        description: '验证完整流程',
        plannedScore: 40,
      },
    });
    assert.equal(result.response.status, 200);
    const pacaTaskTwo = result.data.id;
    assert.equal(result.data.day.totals.plannedScore, 100);
    assert.equal(result.data.day.readiness.plan, true);

    result = await request(baseUrl, '/wf/api/creator/workspace', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.workspace.date, pacaDate);
    assert.equal(result.data.workspace.todayPaca.totals.plannedScore, 100);
    assert.equal(result.data.workspace.todayPaca.tasks.length, 2);
    assert.equal(result.data.workspace.todayPaca.readiness.plan, true);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { title: '超额任务', plannedScore: 1 },
    });
    assert.equal(result.response.status, 409);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks/${pacaTaskOne}/timer/start`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.sessionId);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks/${pacaTaskTwo}/timer/start`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 409);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks/${pacaTaskOne}/timer/stop`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.durationSeconds >= 0);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks/${pacaTaskTwo}/timer/start`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks/${pacaTaskTwo}/timer/stop`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/report`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 409);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks/${pacaTaskOne}/score`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { actualScore: 50 },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks/${pacaTaskTwo}/score`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { actualScore: 35 },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.day.totals.actualScore, 85);
    assert.equal(result.data.day.readiness.action, true);

    for (const taskId of [pacaTaskOne, pacaTaskTwo]) {
      result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks/${taskId}/check`, {
        method: 'POST',
        headers: { Cookie: cookie },
        body: {
          evaluation: '主要目标已经完成。',
          reflection: '开始时间比计划稍晚。',
          improvement: '明天提前拆分任务并预留缓冲。',
        },
      });
      assert.equal(result.response.status, 200);
    }
    assert.equal(result.data.day.readiness.check, true);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/awards`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        reward60: '散步二十分钟',
        reward80: '看一部电影',
        reward100: '安排一次短途旅行',
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.day.readiness.award, true);
    assert.equal(result.data.day.canGenerateReport, true);
    assert.equal(result.data.day.awards.find((item) => item.threshold === 80).unlocked, true);
    assert.equal(result.data.day.awards.find((item) => item.threshold === 100).unlocked, false);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/awards/80/claim`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.day.awards.find((item) => item.threshold === 80).claimedAt);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/awards/100/claim`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 409);

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/report`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.report.includes('PACA 测试报告'));

    result = await request(baseUrl, `/wf/api/paca/archive?month=${pacaDate.slice(0, 7)}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.days.length, 1);
    assert.ok(result.data.days[0].reportGeneratedAt);

    result = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      body: { username: 'reader', password: '123456' },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      body: { username: 'reader', password: '123456' },
    });
    assert.equal(result.response.status, 200);
    const readerCookie = result.response.headers.get('set-cookie');
    const readerUserId = result.data.user.id;

    result = await request(baseUrl, '/wf/api/community/profile', {
      method: 'POST',
      headers: { Cookie: readerCookie },
      body: {
        displayName: '夜航员',
        bio: '喜欢接住前文细节，推进克制的都市奇幻故事。',
        specialties: '连续性、人物弧光',
        collaborationStatus: 'selective',
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.profile.displayName, '夜航员');
    assert.deepEqual(result.data.profile.specialties, ['连续性', '人物弧光']);
    assert.equal(result.data.profile.collaborationStatusLabel, '看项目而定');

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration/recruitment`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        isOpen: true,
        pitch: '寻找一位重视连续性的伙伴，一起推进旧车站之后的故事。',
        roles: ['续写伙伴', '世界观顾问'],
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.recruitment.isOpen, true);
    assert.deepEqual(result.data.recruitment.roles, ['续写伙伴', '世界观顾问']);

    result = await request(
      baseUrl,
      '/wf/api/community/recruitments?query=%E4%B8%96%E7%95%8C%E8%A7%82',
      { headers: { Cookie: readerCookie } }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.total, 1);
    assert.equal(result.data.recruitments[0].projectId, projectId);
    assert.equal(result.data.recruitments[0].creatorName, '主编');
    assert.deepEqual(result.data.recruitments[0].roles, ['续写伙伴', '世界观顾问']);
    assert.equal(result.data.recruitments[0].teamCount, 1);
    assert.equal(result.data.recruitments[0].canManage, false);
    assert.equal(result.data.recruitments[0].canApply, true);
    assert.equal(result.data.recruitments[0].hasPendingApplication, false);

    result = await request(baseUrl, '/wf/api/community/recruitments', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.recruitments[0].isOwner, true);
    assert.equal(result.data.recruitments[0].canManage, true);
    assert.equal(result.data.recruitments[0].canApply, false);

    result = await request(baseUrl, '/wf/api/community/feed', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.activities.some(
      (activity) =>
        activity.type === 'recruitment' &&
        activity.projectId === projectId &&
        activity.verb.includes('共创招募')
    ));

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.collaboration.canApply, true);
    assert.equal(result.data.collaboration.team.length, 1);
    assert.equal(result.data.collaboration.team[0].role, '发起人');
    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration/applications`, {
      method: 'POST',
      headers: { Cookie: readerCookie },
      body: {
        role: '续写伙伴',
        message: '我会先核对时间线，再承接旧车站的悬念。',
      },
    });
    assert.equal(result.response.status, 200);
    const applicationId = result.data.id;
    assert.ok(applicationId);

    result = await request(baseUrl, '/wf/api/community/recruitments', {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.recruitments[0].canApply, false);
    assert.equal(result.data.recruitments[0].hasPendingApplication, true);

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    const applicationNotice = result.data.messages.find(
      (message) => message.targetId === applicationId
    );
    assert.ok(applicationNotice);
    assert.equal(applicationNotice.kind, 'collaboration');
    assert.equal(applicationNotice.action, 'community');
    assert.equal(applicationNotice.projectId, projectId);
    assert.equal(applicationNotice.projectName, '冒烟测试');
    assert.equal(applicationNotice.senderName, '夜航员');
    assert.equal(applicationNotice.fromAdminName, '夜航员');

    result = await request(baseUrl, '/wf/api/creator/workspace', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.workspace.unreadMessages.some(
      (message) => message.id === applicationNotice.id
    ));

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration/applications`, {
      method: 'POST',
      headers: { Cookie: readerCookie },
      body: { role: '续写伙伴' },
    });
    assert.equal(result.response.status, 409);

    result = await request(baseUrl, '/wf/api/community/collaboration', {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.outgoingRequests.some(
      (requestItem) => requestItem.id === applicationId && requestItem.status === 'pending'
    ));

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/collaboration/requests/${applicationId}/respond`,
      {
        method: 'POST',
        headers: { Cookie: readerCookie },
        body: { decision: 'accept' },
      }
    );
    assert.equal(result.response.status, 403);

    result = await request(baseUrl, '/wf/api/community/collaboration', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.incomingRequests.some(
      (requestItem) => requestItem.id === applicationId && requestItem.canRespond
    ));
    assert.ok(result.data.ownedProjects.some(
      (projectItem) => projectItem.id === projectId && projectItem.recruitmentOpen
    ));

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/collaboration/requests/${applicationId}/respond`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
        body: { decision: 'accept' },
      }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.status, 'accepted');

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    const acceptedNotice = result.data.messages.find(
      (message) =>
        message.targetId === applicationId &&
        message.title === '合作请求已接受'
    );
    assert.ok(acceptedNotice);
    assert.equal(acceptedNotice.action, 'project');
    assert.equal(acceptedNotice.senderName, '主编');

    result = await request(
      baseUrl,
      `/wf/api/messages/${acceptedNotice.id}/read`,
      {
        method: 'POST',
        headers: { Cookie: readerCookie },
      }
    );
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(
      result.data.messages.find((message) => message.id === acceptedNotice.id).isRead,
      true
    );

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.collaboration.isTeamMember, true);
    assert.equal(result.data.collaboration.canApply, false);
    assert.ok(result.data.collaboration.team.some(
      (member) => member.userId === readerUserId && member.role === '续写伙伴'
    ));
    result = await request(baseUrl, '/wf/api/community/recruitments', {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.recruitments[0].isTeamMember, true);
    assert.equal(result.data.recruitments[0].hasPendingApplication, false);
    assert.equal(result.data.recruitments[0].canApply, false);

    result = await request(baseUrl, `/wf/api/projects/${projectId}/claim`, {
      method: 'POST',
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, `/wf/api/projects/${projectId}/continue`, {
      method: 'POST',
      headers: { Cookie: readerCookie },
      body: { content: '夜航员接住旧车站的线索，钟声再次从地下传来。' },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.addedContent, true);

    const projectAfterHandoff = await request(baseUrl, `/wf/api/projects/${projectId}`, {
      headers: { Cookie: cookie },
    });
    const readerLine = projectAfterHandoff.data.project.continuations.find(line => line.authorId === readerUserId);
    assert.ok(readerLine);
    const readerLineHistory = `/wf/api/projects/${projectId}/continuations/${readerLine.id}/revisions`;
    const adminView = await request(baseUrl, readerLineHistory, { headers: { Cookie: cookie } });
    assert.equal(adminView.data.revisionContext.canEdit, false);
    const deniedEdit = await request(baseUrl, readerLineHistory, {
      method: 'POST', headers: { Cookie: cookie },
      body: { content: '项目创建者兼管理员不能修改其他作者的续写。', note: '越权修订', baseRevisionCount: 0 },
    });
    assert.equal(deniedEdit.response.status, 403);
    const authorView = await request(baseUrl, readerLineHistory, { headers: { Cookie: readerCookie } });
    assert.equal(authorView.data.revisionContext.canEdit, true);
    assert.equal(authorView.data.revisionContext.revisionCount, 0);
    assert.equal(authorView.data.revisionContext.currentContent, readerLine.content);

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    // Team removal must not rewrite a historical task assignment.
    db.prepare(`INSERT INTO project_tasks(id,project_id,title,status,assignee_id,created_at,updated_at) VALUES ('old-task',?,'Old','in_progress',?,'2000','2000')`).run(projectId,readerUserId);
    const oldTask = () => db.prepare("SELECT * FROM project_tasks WHERE id='old-task'").get();
    const originalTask = oldTask();
    const continuationNotice = result.data.messages.find(
      (message) =>
        message.kind === 'continuation' &&
        message.projectId === projectId &&
        message.senderName === '夜航员'
    );
    assert.ok(continuationNotice);
    assert.equal(continuationNotice.action, 'project');

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/collaboration/team/${readerUserId}`,
      {
        method: 'DELETE',
        headers: { Cookie: cookie },
      }
    );
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(!result.data.collaboration.team.some(member => member.userId === readerUserId));
    assert.deepEqual(oldTask(),originalTask);
    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration/invitations`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        targetUserId: readerUserId,
        role: '世界观顾问',
        message: '希望你帮助检查时间异常设定是否自洽。',
      },
    });
    assert.equal(result.response.status, 200);
    const invitationId = result.data.id;
    assert.ok(invitationId);

    result = await request(baseUrl, '/wf/api/community/collaboration', {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.incomingRequests.some(
      (requestItem) =>
        requestItem.id === invitationId &&
        requestItem.requestType === 'invitation' &&
        requestItem.canRespond
    ));

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/collaboration/requests/${invitationId}/respond`,
      {
        method: 'POST',
        headers: { Cookie: readerCookie },
        body: { decision: 'accept' },
      }
    );
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, '/wf/api/community/collaboration', {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.memberships.some(
      (membership) =>
        membership.projectId === projectId &&
        membership.role === '世界观顾问' &&
        !membership.isOwner
    ));
    assert.ok(result.data.history.some(
      (requestItem) => requestItem.id === invitationId && requestItem.status === 'accepted'
    ));

    result = await request(baseUrl, '/wf/api/projects', {
      method: 'POST',
      headers: { Cookie: readerCookie },
      body: {
        name: '夜航员的新故事',
        openingMode: 'manual',
        openingText: '灯塔熄灭后，海面浮起了第二个月亮。',
      },
    });
    assert.equal(result.response.status, 200);
    const readerProjectId = result.data.projectId;
    assert.ok(readerProjectId);

    result = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      body: { username: 'observer', password: '123456' },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      body: { username: 'observer', password: '123456' },
    });
    assert.equal(result.response.status, 200);
    const observerCookie = result.response.headers.get('set-cookie');
    assert.ok(observerCookie && observerCookie.includes('wf_sid='));

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/feedback`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        category: 'invalid',
        content: '不应发布的无效回响。',
      },
    });
    assert.equal(result.response.status, 400);

    const feedbackContent = '灯塔熄灭与第二个月亮形成了清晰的视觉钩子，我很想知道海面之下藏着什么。';
    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/feedback`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        category: 'highlight',
        content: feedbackContent,
      },
    });
    assert.equal(result.response.status, 200);
    const projectFeedbackId = result.data.feedback.id;
    assert.equal(result.data.feedback.categoryLabel, '喜欢的亮点');
    assert.equal(result.data.feedback.authorName, '主编');
    assert.equal(result.data.feedback.canMarkHelpful, false);
    assert.equal(result.data.feedback.canDelete, true);
    assert.equal(result.data.feedback.canManage, true);
    assert.equal(result.data.feedback.creatorResponse, null);
    assert.ok(!('linkedAction' in result.data.feedback));

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/feedback/${projectFeedbackId}/response`,
      {
        method: 'POST',
        headers: { Cookie: observerCookie },
        body: { response: '旁观者不应能够代替创作者回应。' },
      }
    );
    assert.equal(result.response.status, 403);

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/feedback`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        category: 'highlight',
        content: feedbackContent,
      },
    });
    assert.equal(result.response.status, 409);

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/feedback`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.total, 1);
    assert.equal(result.data.feedback[0].id, projectFeedbackId);
    assert.equal(result.data.feedback[0].helpfulCount, 0);

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/feedback/${projectFeedbackId}/helpful`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
      }
    );
    assert.equal(result.response.status, 400);

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    const projectFeedbackNotice = result.data.messages.find(
      (message) => message.targetId === projectFeedbackId
    );
    assert.ok(projectFeedbackNotice);
    assert.equal(projectFeedbackNotice.kind, 'feedback');
    assert.equal(projectFeedbackNotice.action, 'project');
    assert.equal(projectFeedbackNotice.title, '作品收到新回响');
    assert.equal(projectFeedbackNotice.senderName, '主编');

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/feedback/${projectFeedbackId}/helpful`,
      {
        method: 'POST',
        headers: { Cookie: readerCookie },
      }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.isHelpful, true);
    assert.equal(result.data.helpfulCount, 1);

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/feedback/${projectFeedbackId}/helpful`,
      {
        method: 'POST',
        headers: { Cookie: readerCookie },
      }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.helpfulCount, 1);

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/feedback`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.feedback[0].isHelpful, true);
    assert.equal(result.data.feedback[0].canDelete, true);

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.project.feedbackCount, 1);

    result = await request(baseUrl, `/wf/api/community/creators/${adminUserId}`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.profile.stats.feedback, 1);
    assert.equal(result.data.profile.stats.helpfulFeedback, 1);
    assert.ok(result.data.activities.some(
      (activity) =>
        activity.type === 'feedback' &&
        activity.projectId === readerProjectId &&
        activity.summary.includes('第二个月亮')
    ));

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    const helpfulFeedbackNotice = result.data.messages.find(
      (message) =>
        message.targetId === projectFeedbackId &&
        message.title === '你的回响帮助了其他创作者'
    );
    assert.ok(helpfulFeedbackNotice);
    assert.equal(helpfulFeedbackNotice.kind, 'feedback');
    assert.equal(helpfulFeedbackNotice.senderName, '夜航员');

    const creatorResponse = '谢谢你的观察，下一段会沿着海面之下的线索继续推进。';
    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/feedback/${projectFeedbackId}/response`,
      {
        method: 'POST',
        headers: { Cookie: readerCookie },
        body: { response: creatorResponse },
      }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.feedback.creatorResponse.content, creatorResponse);
    assert.equal(result.data.feedback.creatorResponse.responderName, '夜航员');
    assert.equal(result.data.feedback.canManage, true);

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/feedback/${projectFeedbackId}/response`,
      {
        method: 'POST',
        headers: { Cookie: readerCookie },
        body: { response: creatorResponse },
      }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.feedback.creatorResponse.content, creatorResponse);

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    const responseNotices = result.data.messages.filter(
      (message) =>
        message.targetId === projectFeedbackId &&
        message.title === '作品创建者回应了你的回响'
    );
    assert.equal(responseNotices.length, 1);
    assert.equal(responseNotices[0].action, 'project');
    assert.equal(responseNotices[0].senderName, '夜航员');

    for (const target of ['discussion','task']) {
      const r = await fetch(`${baseUrl}/wf/api/projects/${readerProjectId}/feedback/${projectFeedbackId}/convert`, {method:'POST', headers:{Cookie:readerCookie, 'Content-Type':'application/json'}, body:JSON.stringify({target})});
      assert.equal(r.status,404);
    }
    const taskFeedbackContent = '可以把下一段拆成一个明确任务：先揭示潮汐与月亮之间的时间差。';
    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/feedback`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        category: 'suggestion',
        content: taskFeedbackContent,
      },
    });
    assert.equal(result.response.status, 200);
    const taskProjectFeedbackId = result.data.feedback.id;

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/feedback`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.total, 2);
    assert.ok(result.data.feedback.every(f => !('linkedAction' in f)));

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/subscription`,
      {
        method: 'POST',
        headers: { Cookie: readerCookie },
      }
    );
    assert.equal(result.response.status, 409);

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/subscription`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
      }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.isSubscribed, true);
    assert.equal(result.data.subscriberCount, 1);

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/subscription`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
      }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.subscriberCount, 1);

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.project.isSubscribed, true);
    assert.equal(result.data.project.subscriberCount, 1);

    result = await request(baseUrl, '/wf/api/community/subscriptions', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.total, 1);
    assert.equal(result.data.subscriptions[0].projectId, readerProjectId);
    assert.equal(result.data.subscriptions[0].creatorName, '夜航员');
    assert.equal(result.data.subscriptions[0].continuationCount, 1);
    assert.equal(result.data.subscriptions[0].subscriberCount, 1);

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/claim`, {
      method: 'POST',
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/continue`, {
      method: 'POST',
      headers: { Cookie: readerCookie },
      body: { content: '第二个月亮裂开一道缝，海风里传来陌生人的歌声。' },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.addedContent, true);

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.messages.some(
      (message) =>
        message.projectId === readerProjectId &&
        message.title === '追更作品有了新段落' &&
        message.senderName === '夜航员'
    ));

    result = await request(baseUrl, `/wf/api/community/creators/${readerUserId}/follow`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.profile.isFollowing, true);
    assert.equal(result.data.profile.stats.followers, 1);

    result = await request(baseUrl, '/wf/api/community/creators?query=%E5%A4%9C%E8%88%AA', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.total, 1);
    assert.equal(result.data.creators[0].id, readerUserId);
    assert.equal(result.data.creators[0].isFollowing, true);
    assert.equal(result.data.creators[0].stats.projects, 1);

    result = await request(baseUrl, `/wf/api/community/creators/${readerUserId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.profile.displayName, '夜航员');
    assert.equal(result.data.projects[0].id, readerProjectId);
    assert.ok(result.data.activities.some(
      (activity) => activity.type === 'project' && activity.projectId === readerProjectId
    ));

    result = await request(baseUrl, '/wf/api/community/feed', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.activities.some(
      (activity) => activity.actorId === readerUserId &&
        activity.projectId === readerProjectId
    ));

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/complete`, {
      method: 'POST',
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.messages.some(
      (message) =>
        message.projectId === readerProjectId &&
        message.title === '追更作品已经完结'
    ));


    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 404);

    result = await request(baseUrl, publicationPath, {
      method: 'POST',
      headers: { Cookie: readerCookie },
      body: { isPublic: false },
    });
    assert.equal(result.response.status, 404);
    result = await request(baseUrl, publicWorldbookPath);
    assert.equal(result.response.status, 200);
    result = await request(baseUrl, publicationPath, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { isPublic: false },
    });
    assert.equal(result.data.isPublic, false);
    result = await request(baseUrl, publicWorldbookPath);
    assert.equal(result.response.status, 404);
    result = await request(baseUrl, publicWorldbooksPath);
    assert.deepEqual(result.data.worldbooks, []);

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.collaboration.worldbooks[0].title, '雾港世界书');
    assert.equal(result.data.collaboration.worldbooks[0].entries.length, 2);

    const continuationReviewId = 'historical-review';
    db.prepare(`INSERT INTO continuation_reviews(id,project_id,continuation_id,author_id,category,content,created_at,updated_at)
      VALUES (?,?,?,?,'style','Old review','2000','2000')`).run(continuationReviewId, projectId, firstContinuationId, readerUserId);
    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/continuations/${firstContinuationId}/revisions`,
      { headers: { Cookie: readerCookie } }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.revisionContext.canEdit, false);
    assert.equal(result.data.revisionContext.revisionCount, 0);
    assert.equal(Object.hasOwn(result.data.revisionContext, 'openReviews'), false);
    assert.equal(Object.hasOwn(result.data.revisionContext, 'reviewCount'), false);

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/continuations/${firstContinuationId}/revisions`,
      {
        method: 'POST',
        headers: { Cookie: readerCookie },
        body: {
          content: '普通读者不应能改写别人的正文。',
          note: '越权修订',
          baseRevisionCount: 0,
          reviewIds: [continuationReviewId],
        },
      }
    );
    assert.equal(result.response.status, 403);

    const revisedOpening =
      `${firstContinuationContent}\n雨幕吞没了旧车站，只留下倒走的站台时钟。`;
    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/continuations/${firstContinuationId}/revisions`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
        body: {
          content: revisedOpening,
          note: '强化雨夜车站意象。',
          baseRevisionCount: 0,
          reviewIds: [continuationReviewId],
        },
      }
    );
    assert.equal(result.response.status, 200);
    const continuationRevisionId = result.data.revisionId;
    assert.equal(result.data.revisionCount, 1);
    assert.equal(Object.hasOwn(result.data, 'resolvedReviewCount'), false);
    const legacyLinks = () => db.prepare(
      'SELECT revision_id, review_id FROM continuation_revision_reviews WHERE review_id = ?'
    ).all(continuationReviewId);
    assert.deepEqual(legacyLinks(), []);

    // Existing installations can already contain links. A new revision must leave them untouched.
    db.prepare('INSERT INTO continuation_revision_reviews (revision_id, review_id, linked_at) VALUES (?, ?, ?)')
      .run(continuationRevisionId, continuationReviewId, new Date().toISOString());
    const historicalLinks = legacyLinks();

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/continuations/${firstContinuationId}/revisions`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
        body: {
          content: `${revisedOpening}过期修改`,
          note: '使用过期版本号不应覆盖新修订。',
          baseRevisionCount: 0,
          reviewIds: [],
        },
      }
    );
    assert.equal(result.response.status, 409);

    const finalOpening = `${revisedOpening}\n一声汽笛划破长夜。`;
    const revisionPath = `/wf/api/projects/${projectId}/continuations/${firstContinuationId}/revisions`;
    const secondSave = await request(baseUrl, revisionPath, {
      method: 'POST', headers: { Cookie: cookie },
      body: { content: finalOpening, note: '补入汽笛声。', baseRevisionCount: 1, reviewIds: 'ignored' },
    });
    assert.equal(secondSave.response.status, 200);
    assert.equal(secondSave.data.revisionCount, 2);
    assert.equal(Object.hasOwn(secondSave.data, 'resolvedReviewCount'), false);
    assert.deepEqual(legacyLinks(), historicalLinks);

    result = await request(baseUrl, `/wf/api/projects/${projectId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    const revisedLine = result.data.project.continuations.find(
      (line) => line.id === firstContinuationId
    );
    assert.equal(revisedLine.content, finalOpening);
    assert.equal(revisedLine.revisionCount, 2);
    assert.ok(revisedLine.revisedAt);

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/continuations/${firstContinuationId}/revisions`,
      { headers: { Cookie: readerCookie } }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.revisionContext.revisionCount, 2);
    assert.equal(Object.hasOwn(result.data.revisionContext, 'openReviews'), false);
    assert.deepEqual(result.data.revisionContext.revisions.map(rv => rv.id), [secondSave.data.revisionId, continuationRevisionId]);
    assert.ok(result.data.revisionContext.revisions.every(rv => !Object.hasOwn(rv, 'linkedReviews')));
    assert.ok(result.data.revisionContext.revisions[0].afterPreview.includes('雨幕'));
    assert.equal(
      Object.prototype.hasOwnProperty.call(
        result.data.revisionContext.revisions[0],
        'afterContent'
      ),
      false
    );

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/continuations/${firstContinuationId}/revisions/${continuationRevisionId}`,
      { headers: { Cookie: readerCookie } }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.revision.beforeContent, firstContinuationContent);
    assert.equal(result.data.revision.afterContent, revisedOpening);
    assert.equal(Object.hasOwn(result.data.revision, 'linkedReviews'), false);
    result = await request(baseUrl, `${revisionPath}/${secondSave.data.revisionId}`, { headers: { Cookie: readerCookie } });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.revision.beforeContent, revisedOpening);
    assert.equal(result.data.revision.afterContent, finalOpening);

    result = await request(baseUrl, '/wf/api/messages', {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    const revisionNotice = result.data.messages.find(
      (message) => message.targetId === firstContinuationId &&
        message.kind === 'revision'
    );
    assert.ok(revisionNotice);
    assert.equal(revisionNotice.action, 'revisions');
    assert.equal(revisionNotice.title, '正文段落有新修订');

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(!('reviews' in result.data.collaboration));
    assert.equal(db.prepare('SELECT status FROM continuation_reviews WHERE id=?').get(continuationReviewId).status, 'open');

    result = await request(baseUrl, '/wf/api/community/feed', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.activities.some(
      (activity) =>
        activity.type === 'revision' &&
        activity.projectId === projectId &&
        activity.summary.includes('雨夜车站意象')
    ));

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/continuations/${firstContinuationId}/comments/${continuationReviewId}`,
      {
        method: 'DELETE',
        headers: { Cookie: readerCookie },
      }
    );
    assert.equal(result.response.status, 200);

    result = await request(
      baseUrl,
      `/wf/api/projects/${projectId}/continuations/${firstContinuationId}/revisions`,
      { headers: { Cookie: cookie } }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.revisionContext.revisions.length, 2);
    assert.ok(result.data.revisionContext.revisions.every(rv => !Object.hasOwn(rv, 'linkedReviews')));

    result = await request(baseUrl, `/wf/api/paca/days/${pacaDate}/tasks/${pacaTaskOne}/score`, {
      method: 'POST',
      headers: { Cookie: readerCookie },
      body: { actualScore: 50 },
    });
    assert.equal(result.response.status, 404);

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}/entries/${characterId}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.entries.length, 1);
    assert.equal(result.data.relations.length, 0);
    assert.ok(relationId);

    result = await request(baseUrl, `/wf/api/community/creators/${readerUserId}/follow`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.profile.isFollowing, false);
    assert.equal(result.data.profile.stats.followers, 0);

    result = await request(baseUrl, '/wf/api/community/feed', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(result.data.activities.some(
      (activity) =>
        activity.actorId === readerUserId &&
        activity.projectId === readerProjectId
    ));

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/subscription`,
      {
        method: 'DELETE',
        headers: { Cookie: cookie },
      }
    );
    assert.equal(result.response.status, 200);
    assert.equal(result.data.isSubscribed, false);
    assert.equal(result.data.subscriberCount, 0);

    result = await request(baseUrl, '/wf/api/community/subscriptions', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.total, 0);

    result = await request(baseUrl, '/wf/api/community/feed', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.ok(!result.data.activities.some((activity) => activity.actorId === readerUserId));

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/feedback/${projectFeedbackId}`,
      {
        method: 'DELETE',
        headers: { Cookie: readerCookie },
      }
    );
    assert.equal(result.response.status, 200);

    result = await request(
      baseUrl,
      `/wf/api/projects/${readerProjectId}/feedback/${taskProjectFeedbackId}`,
      {
        method: 'DELETE',
        headers: { Cookie: readerCookie },
      }
    );
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/feedback`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.total, 0);

    // A long-lived paragraph can still be revised after 100 edits without losing its first version.
    const longHistoryIds = [];
    for (let n = 0; n <= 100; n++) {
      const save = await request(baseUrl, readerLineHistory, {
        method: 'POST', headers: { Cookie: readerCookie },
        body: { content: `${readerLine.content}\n${n + 1}`, note: '更新尾句', baseRevisionCount: n },
      });
      assert.equal(save.response.status, 200, `revision ${n + 1}: ${JSON.stringify(save.data)}`);
      longHistoryIds.push(save.data.revisionId);
    }
    const longHistory = await request(baseUrl, readerLineHistory, { headers: { Cookie: readerCookie } });
    assert.equal(longHistory.data.revisionContext.revisionCount, longHistoryIds.length);
    assert.deepEqual(longHistory.data.revisionContext.revisions.map(rv => rv.id), [...longHistoryIds].reverse());
    const firstEdit = await request(baseUrl, `${readerLineHistory}/${longHistoryIds[0]}`, { headers: { Cookie: readerCookie } });
    assert.equal(firstEdit.data.revision.beforeContent, readerLine.content);

    console.log('smoke test passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
