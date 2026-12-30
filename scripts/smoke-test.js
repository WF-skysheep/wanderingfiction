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
  const mainPages = ['home.html', 'study.html', 'shelf.html', 'things.html', 'wf.html', 'practice.html', 'life.html'];
  for (const fileName of mainPages) {
    const html = fs.readFileSync(path.join(siteRoot, fileName), 'utf8');
    assert.ok(html.includes('src="./site-config.js?v=comma3"'), `${fileName} 跳到正文脚本缓存号不一致`);
    assert.ok(html.includes('site-assistant.css') && html.includes('src="./site-assistant.js?v=reply3"'), `${fileName} 助手页面标题脚本版本不一致`);
    assert.doesNotMatch(html, /<details\b(?! class="relay-postscript">)/i, `${fileName} 含折叠入口`);
    assert.ok(html.includes('src="./site-notices.js?v=entry19"'), `${fileName} 账号恢复脚本缓存号不一致`);
    assert.ok(html.includes('src="./site-notice-targets.js?v=1"') &&
      html.indexOf('site-notice-targets.js') < html.indexOf('site-notices.js'), `${fileName} 通知定位脚本顺序不一致`);
    assert.ok(html.includes('href="./site-writing.css?v=20261220-light1"'), `${fileName} 公共页头样式缓存号不一致`);
    if (fileName === 'life.html' || fileName === 'practice.html') {
      assert.ok(html.includes('src="./site-tabs.js?v=4"'), `${fileName} 分区定位脚本版本不一致`);
      assert.ok(html.includes('src="./site-workspace.js?v=2"'), `${fileName} 缺少工作区登录入口`);
      assert.doesNotMatch(html, /<script[^>]*\ssrc="\.\/(?:practice|life|site-practice-[a-z-]+)\.js\?/, '访客不应提前加载工作区');
    }
    if (fileName === 'things.html') {
      assert.ok(html.includes('href="./things.css?v=3"') && html.includes('src="./things.js?v=2"') &&
        html.includes('src="./site-thing-drafts.js?v=1"') &&
        html.indexOf('site-thing-drafts.js') < html.indexOf('things.js'), '无用之物先加载本机暂存模块');
    }
    if (fileName === 'practice.html') {
      assert.ok(html.includes('data-src="./practice.js?v=20"') && html.includes('href="./practice.css?v=20"') && html.includes('id="workbench" data-tab-anchor'),
        '练笔题首定位与分区导航配套升级');
      for (const name of ['drafts', 'ledger']) assert.ok(html.includes(`./site-practice-${name}.js?v=${name === 'ledger' ? 2 : 1}`));
    }
    assert.doesNotMatch(html, /site-(?:flow|theme|art)\.(?:css|js)/, `${fileName} 加载了后续版本的界面资源`);
    assert.doesNotMatch(html, /href\s*=\s*["'][^"']*(?:library\.html|keeper\.html|tavern-login\.html|www\.wanderingfiction\.xyz)/, `${fileName} 包含已下线功能的入口`);
    assert.doesNotMatch(html, /href\s*=\s*["'][^"']*worldbook\.html/i, `${fileName} 不应包含流浪世界书公开入口`);
    assert.doesNotMatch(html, /流浪世界书/, `${fileName} 不应展示流浪世界书公开入口文案`);
    assert.ok(html.includes('data-wf-page='), `${fileName} 缺少页面界面标识`);
    if (['wf.html', 'practice.html', 'life.html'].includes(fileName)) {
      assert.ok(html.includes('src="./site-account.js?v=4"'), `${fileName} 缺少统一账号操作`);
      if (fileName === 'wf.html') assert.doesNotMatch(html, /site-tabs\.js/);
    }
  }
  const coverHtml = fs.readFileSync(path.join(siteRoot, 'index.html'), 'utf8');
  assert.ok(coverHtml.includes('edition.js?v=10') && coverHtml.includes('edition.css?v=7'));
  assert.doesNotMatch(coverHtml, /home-header|site-account|site-assistant|site-notices|我的书房|练笔工坊|人生进度条|两碗饭|wf\.html/);
  assert.match(fs.readFileSync(path.join(siteRoot, 'edition.js'), 'utf8'), /public\/stories\?featured=1/);
  const hubHtml = fs.readFileSync(path.join(siteRoot, 'home.html'), 'utf8');
  const studyHtml = fs.readFileSync(path.join(siteRoot, 'study.html'), 'utf8');
  for (const html of [hubHtml, studyHtml]) {
    assert.equal(html.split('./journey.js?v=7"').length, 2, '主页和书房使用相同版本的读写进度脚本');
    assert.ok(html.indexOf('./journey.js') < html.indexOf('./comma-shell.js') &&
      html.indexOf('./comma-shell.js') < html.indexOf('./site-notices.js'), '进度和书房先于会话核实加载');
    assert.doesNotMatch(html, /(?:hub\.(?:css|js)|class="way"|deskLinks|工具与账号|书房快捷入口)/);
  }
  assert.match(hubHtml, /data-journey="front"/);
  assert.match(hubHtml, /id="novelTitle">流浪小说/);
  assert.match(hubHtml, /class="serial-print" href="\.\/wf\.html".*进入作品大厅/);
  assert.doesNotMatch(hubHtml, /novel-links|接力广场|追更动态/);
  for (const scope of ['mine', 'subscribed']) assert.ok(studyHtml.includes('scope=' + scope));
  assert.equal((hubHtml.match(/class="route-list"/g) || []).length, 2, '主页只保留创作和生活两组其他入口');
  assert.doesNotMatch(hubHtml, /id="studyDesk"|id="privateDay"|id="thingCard"|公开书架/);
  assert.match(studyHtml, /data-journey="study"/);
  assert.match(studyHtml, /id="studyDesk"/);
  assert.doesNotMatch(studyHtml, /class="novel-links"|href="[^"]*#(?:works|activity)"/);
  for (const id of ['homeWriting', 'homePractice', 'homeTasks']) {
    assert.equal(studyHtml.split('id="' + id + '"').length, 2, '书房独立展示进度 ' + id);
  }
  const homeHtml = fs.readFileSync(path.join(siteRoot, 'shelf.html'), 'utf8');
  const entryConfig = fs.readFileSync(path.join(siteRoot, 'aliyun-backend/deploy/wanderingfiction.production.nginx.conf'), 'utf8');
  for (const shortPath of ['/1', '/1/']) {
    assert.ok(entryConfig.includes('location = ' + shortPath + ' {\n    rewrite ^ /shelf.html last;'), shortPath + ' 直接打开公共读者页');
  }
  assert.ok(homeHtml.indexOf('<base href="/">') > 0 && homeHtml.indexOf('<base href="/">') < homeHtml.indexOf('<link'),
    '尾斜杠地址也必须从站点根目录读取样式和跳转');
  assert.equal(hubHtml.split('href="./things.html"').length, 2, '主页直接打开独立的无用之物征集页，入口唯一');
  assert.doesNotMatch(homeHtml, /shelf-more|cf-jump|home-nav/);
  assert.ok(homeHtml.includes('href="./home.css?v=comma18"'), '书架样式需要有明确缓存版本');
  const lifeHtml = fs.readFileSync(path.join(siteRoot, 'life.html'), 'utf8');
  assert.ok(lifeHtml.includes('href="./life.css?v=37"'), '人生进度条工作台样式需要有明确缓存版本');
  assert.ok(lifeHtml.includes('data-src="./life.js?v=43"'), '人生进度条逻辑更新需要升级脚本缓存版本');
  const novelHtml = fs.readFileSync(path.join(siteRoot, 'wf.html'), 'utf8');
  assert.doesNotMatch(novelHtml, /site-novel-tabs\.js|id="mainNav"/);
  assert.ok(fs.readFileSync(path.join(siteRoot, 'wf.js'), 'utf8').includes('site-gifts.js?v=2'));
  assert.ok(novelHtml.includes('href="./wf.css?v=69"'), '小说工作台样式需要有明确缓存版本');
  assert.ok(novelHtml.includes('src="./wf.js?v=99"'), '登录回跳和小说工作台脚本需要有明确缓存版本');
  assert.doesNotMatch(homeHtml, /id="privateDay"|class="day-link"/, '访客大厅和公开阅读不再重复书房的进度');
  assert.doesNotMatch(coverHtml, /readOn|阅读全文/);
  assert.doesNotMatch(homeHtml, /site-relay-trial|id="trial|试写/);
  assert.ok(homeHtml.includes('src="./home.js?v=17"'), '公开阅读与书架需明确脚本版本');
  assert.ok(homeHtml.includes('id="openBook"') && homeHtml.includes('id="meet"') && homeHtml.includes('site-focus.js?v=2'));
  for (const asset of ['home.js', 'comma-shell.js']) {
    assert.ok(homeHtml.indexOf('./' + asset) < homeHtml.indexOf('./site-notices.js'), asset + ' 应先订阅账号核实结果');
  }
  const homeStyles = fs.readFileSync(path.join(siteRoot, 'home.css'), 'utf8');
  assert.doesNotMatch(homeStyles, /\.pause::after/, '标题只渲染文字本身，避免双重逗号');
  const punctuation = fs.readFileSync(path.join(siteRoot, 'docs/brand/marks/wf-comma.woff2'));
  assert.equal(punctuation.toString('ascii', 0, 4), 'wOF2');
  assert.ok(punctuation.length < 4096, '逗号专字应保持轻量');
  const sharedStyle = fs.readFileSync(path.join(siteRoot, 'comma-shell.css'), 'utf8');
  assert.match(sharedStyle, /@font-face\s*\{[^}]*wf-comma\.woff2\?v=2[^}]*unicode-range:U\+002C,U\+FE10,U\+FE50,U\+FF0C;/);
  for (const imageName of ['rail', 'door', 'note', 'place', 'comb', 'bowl']) {
    const cover = 'docs/brand/covers/' + imageName + '.svg';
    const svg = fs.readFileSync(path.join(siteRoot, cover), 'utf8');
    assert.ok(Buffer.byteLength(svg) < 220 * 1024 && /<svg\b/.test(svg), cover + ' 需为轻量插图');
    if (imageName !== 'bowl') assert.ok(fs.readFileSync(path.join(siteRoot, 'home.js'), 'utf8').includes("'" + imageName + "'"));
  }
  const archiveHtml = fs.readFileSync(path.join(siteRoot, 'worldbook.html'), 'utf8');
  assert.ok(archiveHtml.includes('src="./worldbook.js?v=17"'), '归档页邮箱提示脚本版本不一致');
  assert.ok(archiveHtml.includes('src="./site-assistant.js?v=reply3"'), '归档页助手脚本缓存号不一致');
  assert.ok(archiveHtml.includes('src="./site-config.js?v=comma3"'), '归档页跳到正文脚本缓存号不一致');
  assert.ok(archiveHtml.includes('href="./site-writing.css?v=20261220-light1"'), '归档页公共页头样式缓存号不一致');
  assert.ok(archiveHtml.includes('src="./site-notices.js?v=entry19"'), '归档页账号恢复脚本缓存号不一致');
  assert.ok(archiveHtml.includes('src="./site-notice-targets.js?v=1"'), '归档页缺少通知定位脚本');
  assert.ok(archiveHtml.includes('name="robots" content="noindex, nofollow"'), 'worldbook.html 归档页缺少防收录 meta');
  assert.ok(archiveHtml.includes('data-wf-page="worldbook"'), 'worldbook.html 缺少页面标识');
  assert.doesNotMatch(archiveHtml, /<nav class="home-nav"[\s\S]*?worldbook\.html[\s\S]*?<\/nav>/i, 'worldbook.html 顶部导航不应再列出流浪世界书');
  const siteKnowledge = getSiteKnowledge(siteRoot, { forceRefresh: true });
  assert.equal(siteKnowledge.pageCount, mainPages.length + 4, '包括独立书房的主站页面均纳入知识库');
  const journalPage = fs.readFileSync(path.join(siteRoot, 'journal.html'), 'utf8');
  assert.match(journalPage, /journal\.js\?v=1/);
  assert.match(journalPage, /journal\.css\?v=2/);
  assert.doesNotMatch(journalPage, /site-assistant|site-notices/);
  assert.ok(hubHtml.includes('data-target="journal.html"') && studyHtml.includes('href="./journal.html"'));
  const supportPage = fs.readFileSync(path.join(siteRoot, 'help.html'), 'utf8');
  assert.match(supportPage, /noindex, nofollow/);
  assert.match(supportPage, /help\.js\?v=1/);
  assert.match(supportPage, /help\.css\?v=2/);
  assert.doesNotMatch(supportPage, /site-assistant|site-notices|site-photos/);
  assert.match(novelHtml, /href="help\.html#review"/);
  assert.doesNotMatch(coverHtml, /help\.html|反馈与申诉/);
  assert.doesNotMatch(siteKnowledge.text, /A\s*股模拟盘|->\s*trade\//i, '全站 AI 助手扫描知识不应暴露 A 股模拟盘入口');
  assert.doesNotMatch(siteKnowledge.text, /->\s*worldbook\.html/i, '全站 AI 助手扫描知识不应暴露世界书导航链接');
  const writingTheme = fs.readFileSync(path.join(siteRoot, 'site-writing.css'), 'utf8');
  assert.ok(writingTheme.includes('school-of-athens-bg-mobile.jpg'), '创作主题缺少手机端轻量背景');
  for (const [name, maxBytes] of [['school-of-athens-bg-1366.webp', 180000], ['school-of-athens-bg-mobile.webp', 70000]]) {
    assert.ok(writingTheme.includes(`./${name}?v=1`) && writingTheme.includes(name.replace(/(?:-1366)?\.webp$/, '.jpg')), '背景图缺少版本或兼容格式');
    const bytes = fs.readFileSync(path.join(siteRoot, name));
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    assert.ok(bytes.length < maxBytes, `${name} 超出首屏体积预算`);
  }
  assert.ok(fs.statSync(path.join(siteRoot, 'site-ui.css')).size < 8 * 1024);
  const tokenSheet = fs.readFileSync(path.join(siteRoot, 'site-tokens.css'), 'utf8');
  assert.ok(tokenSheet.includes('--wf-primary:'), '令牌源缺少主强调色定义');
  assert.ok(!fs.existsSync(path.join(siteRoot, 'trade')), '已下线的模拟盘目录不应重新发布');
  // PACA 旧址只跳转到清单，其余页面共用同一版基础样式。
  for (const page of [...mainPages, 'worldbook.html']) {
    const html = fs.readFileSync(path.join(siteRoot, page), 'utf8');
    assert.doesNotMatch(html, /(?:href|src)\s*=\s*["'](?:[^"']*\/)?trade(?:[/?#"'\s])/i, `${page} 不应引用模拟盘`);
    assert.doesNotMatch(html, /A\s*股模拟盘/i, `${page} 不应展示模拟盘入口文案`);
    assert.equal(html.split('comma-shell.css?v=7"').length, 2, page + ' 公共字体版本一致');
    assert.equal(html.split('./docs/brand/marks/wf-comma.woff2?v=2"').length, 2, page + ' 预加载彩色逗号');
    assert.equal(html.split('./comma-shell.js?v=15"').length, 2);
    assert.equal(html.split('journey.css?v=8"').length, 2, page + ' 统一导航样式缓存号');
    assert.equal(html.split('class="journey-nav"').length, 2, page + ' 只有一组全站导航');
    assert.match(html, /class="journey-nav"[^>]*>[\s\S]*?href="\.\/home\.html"[^>]*>主页<\/a>\s*<a href="\.\/study\.html"[^>]*>书房<\/a>\s*<\/nav>/);
    assert.doesNotMatch(html, /class="cf-book"|name="wf-local"|\/__preview/, page + ' 正式模板不含旧书房弹窗或本机体验入口');
    for (const name of ['docs/brand/marks/wf-comma.svg']) {
      assert.equal(html.split('./' + name + '?v=1"').length, 2, page + ' 应加载一份 ' + name);
    }
    for (const sheet of ['site-tokens', 'site-ui', 'site-motion']) {
      assert.equal(html.split(sheet + '.css').length, 2, `${page} 应加载一份 ${sheet}.css`);
      assert.ok(html.includes(`href="./${sheet}.css?v=20261228-main1"`), `${page} 的 ${sheet}.css 路径或缓存版本不一致`);
    }
  }
  // 断点收敛：全站仅保留 660 / 720 / 940 / 1160 四档
  const styleFiles = [
    'site-ui.css', 'site-motion.css', 'site-writing.css', 'home.css', 'wf.css', 'worldbook.css', 'life.css', 'practice.css',
    'site-assistant.css',
  ];
  const allowedBreakpoints = new Set(['660', '720', '940', '1160']);
  for (const styleFile of styleFiles) {
    const text = fs.readFileSync(path.join(siteRoot, styleFile), 'utf8');
    for (const match of text.matchAll(/@media \(max-width:\s*([0-9]+)px\)/g)) {
      assert.ok(
        allowedBreakpoints.has(match[1]),
        `${styleFile} 出现未收敛的断点 ${match[1]}`
      );
    }
  }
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

  const legacyTradeDb = openDatabase(path.join(tmpDir, 'wf-legacy-trade.db'));
  legacyTradeDb.pragma('secure_delete = FAST');
  legacyTradeDb.exec(`
    CREATE TABLE trade_sim_accounts (key TEXT PRIMARY KEY);
    CREATE TABLE trade_journal_days (data TEXT);
    CREATE TABLE trade_market_briefs (data TEXT);
    CREATE TABLE trade_report_news (date TEXT, data TEXT);
    CREATE INDEX trade_report_news_date ON trade_report_news(date);
    INSERT INTO trade_sim_accounts VALUES ('test');
    INSERT INTO trade_journal_days VALUES ('journal');
    INSERT INTO trade_market_briefs VALUES ('brief');
    INSERT INTO trade_report_news VALUES ('2026-12-01', 'news');
    CREATE TABLE trade_unrelated (data TEXT);
    INSERT INTO trade_unrelated VALUES ('keep');
    ANALYZE;
  `);
  for (let pass = 0; pass < 2; pass++) {
    runMigrations(legacyTradeDb);
    assert.deepEqual(legacyTradeDb.prepare(
      "SELECT name FROM sqlite_master WHERE tbl_name GLOB 'trade_*'"
    ).pluck().all(), ['trade_unrelated']);
    assert.equal(legacyTradeDb.prepare('SELECT data FROM trade_unrelated').pluck().get(), 'keep');
    assert.equal(legacyTradeDb.prepare(
      "SELECT COUNT(*) FROM sqlite_stat1 WHERE tbl GLOB 'trade_*' AND tbl <> 'trade_unrelated'"
    ).pluck().get(), 0);
    assert.equal(legacyTradeDb.pragma('secure_delete', { simple: true }), 2);
    assert.deepEqual(legacyTradeDb.pragma('foreign_key_check'), []);
  }
  legacyTradeDb.close();

  // Rehearse an old snapshot, including a failed delete and a same-title survivor.
  const retiredDb = openDatabase(path.join(tmpDir, 'wf-retired-projects.db'));
  retiredDb.exec(fs.readFileSync(path.join(siteRoot, 'aliyun-backend/migrations/001_init.sql'), 'utf8'));
  retiredDb.pragma('secure_delete = FAST');
  retiredDb.exec("INSERT INTO users(id,username,password_hash,created_at) VALUES('owner','owner','test','test')");
  for (const id of ['09e16803-fa1e-448c-ac2d-864bbed45a4d', '99c64e34-d9b5-479b-9ac6-8dba2479a3d7', 'keep']) {
    retiredDb.prepare("INSERT INTO projects(id,name,is_pinned,created_at,updated_at) VALUES(?, '同名', 1, 'test', 'test')").run(id);
    retiredDb.prepare('INSERT INTO project_lobby_exclusions(project_id) VALUES(?)').run(id);
    retiredDb.prepare("INSERT INTO continuations(id,project_id,content,seq,created_at) VALUES(?,?,?,1,'test')").run('line-' + id, id, id);
    retiredDb.prepare("INSERT INTO messages(id,project_id,user_id,content,created_at) VALUES(?,?,'owner','test','test')").run(id, id);
    retiredDb.prepare("INSERT INTO audit_logs(id,target_id,target_type,action,created_at) VALUES(?,?,'project','pin_project','test')").run(id, id);
  }
  retiredDb.exec("CREATE TRIGGER stop_purge BEFORE DELETE ON projects BEGIN SELECT RAISE(ABORT,'stop purge'); END");
  assert.throws(() => runMigrations(retiredDb), /stop purge/);
  assert.equal(retiredDb.pragma('secure_delete', { simple: true }), 2);
  for (const table of ['messages', 'audit_logs', 'projects', 'continuations', 'project_lobby_exclusions']) {
    assert.equal(retiredDb.prepare('SELECT COUNT(*) FROM ' + table).pluck().get(), 3);
  }
  retiredDb.exec('DROP TRIGGER stop_purge');
  for (let pass = 0; pass < 2; pass++) {
    runMigrations(retiredDb);
    for (const [table, key] of Object.entries({ projects:'id', continuations:'project_id',
      project_lobby_exclusions:'project_id', messages:'project_id', audit_logs:'target_id' })) {
      assert.deepEqual(retiredDb.prepare('SELECT ' + key + ' FROM ' + table).pluck().all(), ['keep']);
    }
    assert.equal(retiredDb.pragma('secure_delete', { simple: true }), 2);
    assert.deepEqual(retiredDb.pragma('foreign_key_check'), []);
  }
  retiredDb.close();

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
    INSERT INTO users (id, username, password_hash, role, created_at)
    VALUES ('u-1', 'legacy_user', 'hash', 'user', '2026-01-01T00:00:00.000Z');
    INSERT INTO projects (id, name, status, creator_id, created_at, updated_at)
    VALUES ('p-1', '旧作品', 'in_progress', 'u-1', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    INSERT INTO project_feedback (id, project_id, author_id, category, content, created_at, updated_at)
    VALUES ('legacy-fb-1', 'p-1', 'u-1', 'highlight', '历史回响将被清空', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  `);
  runMigrations(legacyFeedbackDb);
  legacyFeedbackDb.prepare(
    `INSERT INTO messages (id, user_id, from_admin_id, content, kind, title, project_id, action, target_id, created_at)
     VALUES ('legacy-msg-fb', 'u-1', 'u-1', '将被清空', 'feedback', '作品收到新回响', 'p-1', 'project', 'legacy-fb-1', '2026-01-01T00:00:00.000Z')`
  ).run();
  runMigrations(legacyFeedbackDb);
  assert.equal(legacyFeedbackDb.prepare('SELECT COUNT(*) AS count FROM project_feedback').get().count, 0);
  assert.equal(legacyFeedbackDb.prepare('SELECT COUNT(*) AS count FROM project_feedback_supports').get().count, 0);
  assert.equal(legacyFeedbackDb.prepare("SELECT COUNT(*) AS count FROM messages WHERE kind = 'feedback'").get().count, 0);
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
    for (const retired of ['discussionConsensus','writingContext','continuationReviews','continuationHandoffs','collaborativeOutline','projectFeedback']) assert.ok(!(retired in result.data));
    assert.equal(result.data.projectSubscriptions, true);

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
    assert.equal(result.data.pageCount, mainPages.length + 4);
    assert.deepEqual([...result.data.pages].sort(), [...mainPages, 'index.html', 'studio.html', 'journal.html', 'help.html'].sort());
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
    assert.equal(result.data.role, 'user');
    db.prepare("UPDATE users SET role = 'admin' WHERE username = 'admin'").run();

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
        content: '　跨设备 保存的\n故事开头。 ',
        aiRequirement: '',
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.draft.title, '云端开篇');
    assert.ok(result.data.draft.updatedAtEpochMs > 0);

    const openingEndpoint = '/wf/api/writing-drafts/opening';
    const initialVersion = result.data.version;
    const snapshot = await request(baseUrl, openingEndpoint, { headers: { Cookie: cookie } });
    assert.equal(snapshot.data.version, initialVersion);
    assert.equal(snapshot.response.headers.get('cache-control'), 'no-store');
    const updatedDraft = await request(baseUrl, openingEndpoint, {
      method: 'POST', headers: { Cookie: cookie },
      body: { openingMode: 'manual', title: '云端开篇', content: '下一台设备的内容。', ifVersion: initialVersion },
    });
    assert.equal(updatedDraft.response.status, 200);
    assert.notEqual(updatedDraft.data.version, initialVersion);
    for (const [method, url, body] of [
      ['POST', openingEndpoint, { title: '过期页面写入' }],
      ['POST', openingEndpoint, { content: '' }],
      ['DELETE', openingEndpoint, {}],
      ['POST', '/wf/api/projects', { name: '过期页面发布', openingMode: 'manual', openingText: '未确认的开篇。' }],
    ]) {
      const stale = await request(baseUrl, url, {
        method, headers: { Cookie: cookie }, body: { ...body, ifVersion: initialVersion },
      });
      assert.equal(stale.response.status, 409);
      assert.equal(stale.data.code, 'OPENING_DRAFT_CHANGED');
      assert.equal(stale.data.draft.content, '下一台设备的内容。');
      assert.equal(stale.data.version, updatedDraft.data.version);
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM projects WHERE name = '过期页面发布'").get().n, 0);

    // 12000 effective chars with extra whitespace must be accepted; 12001 effective chars rejected.
    const validLongDraft = await request(baseUrl, '/wf/api/writing-drafts/opening', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        openingMode: 'manual',
        title: '长稿上限校验',
        content: `${'文'.repeat(6000)}\n　 ${'字'.repeat(6000)}`,
        aiRequirement: '',
      },
    });
    assert.equal(validLongDraft.response.status, 200);
    const overLongDraft = await request(baseUrl, '/wf/api/writing-drafts/opening', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        openingMode: 'manual',
        title: '超长校验',
        content: '字'.repeat(12001),
        aiRequirement: '',
      },
    });
    assert.equal(overLongDraft.response.status, 400);
    result = await request(baseUrl, '/wf/api/writing-drafts/opening', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: {
        openingMode: 'manual',
        title: '云端开篇',
        content: '　跨设备 保存的\n故事开头。 ',
        aiRequirement: '',
      },
    });
    assert.equal(result.response.status, 200);

    result = await request(baseUrl, '/wf/api/creator/workspace', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.workspace.openingDraft.title, '云端开篇');
    assert.equal(result.data.workspace.openingDraft.characterCount, 11);
    assert.equal(result.data.workspace.openingDraft.preview, '跨设备 保存的 故事开头。');
    assert.equal(
      Object.prototype.hasOwnProperty.call(result.data.workspace.openingDraft, 'content'),
      false
    );
    assert.equal(result.data.workspace.activeWriting.length, 0);
    assert.equal(result.data.workspace.todayPaca.totals.taskCount, 0);
    const openingLobby = await request(baseUrl, '/wf/api/creator/workspace?view=lobby', { headers: { Cookie: cookie } });
    assert.deepEqual(Object.keys(openingLobby.data.workspace).sort(), ['activeWriting', 'openingDraft', 'writingAwards']);
    assert.deepEqual(openingLobby.data.workspace.openingDraft, {
      updatedAtEpochMs: result.data.workspace.openingDraft.updatedAtEpochMs,
    });

    result = await request(baseUrl, '/wf/api/flow/summary', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.flow.steps.length, 3);
    assert.deepEqual(
      result.data.flow.steps.map((step) => step.id),
      ['worldbook', 'novel', 'paca']
    );
    assert.equal(result.data.flow.next, 'paca');

    result = await request(baseUrl, '/wf/api/writing-drafts/opening', {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.draft.content, '　跨设备 保存的\n故事开头。 ');

    const requestId = 'a123bcde'.repeat(4);
    const createOpening = (overrides = {}) => request(baseUrl, '/wf/api/projects', {
      method: 'POST', headers: { Cookie: cookie },
      body: { name: '冒烟测试', openingMode: 'manual', openingText: '　第一 段。\n ', requestId, ...overrides },
    });
    const checkReceipt = () => request(baseUrl, openingEndpoint + '?requestId=' + requestId, { headers: { Cookie: cookie } });
    assert.equal((await createOpening({ requestId: 'bad' })).response.status, 400);
    assert.equal((await checkReceipt()).data.publishedProjectId, null);
    const [first, second] = await Promise.all([createOpening(), createOpening()]);
    const projectId = first.data.projectId;
    assert.ok(projectId);
    assert.equal(second.data.projectId, projectId);
    const receipt = await checkReceipt();
    assert.equal(receipt.data.publishedProjectId, projectId);
    assert.equal(receipt.data.draft, null);
    assert.equal(receipt.response.headers.get('cache-control'), 'no-store');
    await request(baseUrl, openingEndpoint, {
      method: 'POST', headers: { Cookie: cookie }, body: { content: '下一本的草稿' },
    });
    const replay = await createOpening({ ifVersion: 'none' });
    assert.equal(replay.data.projectId, projectId);
    assert.deepEqual(replay.data.newlyUnlockedAwards, []);
    assert.equal((await createOpening({ openingText: '不同内容。' })).response.status, 409);
    assert.equal((await checkReceipt()).data.draft.content, '下一本的草稿');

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
    const smokeProjSummary = result.data.projects.find((item) => item.id === projectId);
    assert.equal(smokeProjSummary.characterCount, 4);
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
    const writingLobby = await request(baseUrl, '/wf/api/creator/workspace?view=lobby', { headers: { Cookie: cookie } });
    assert.deepEqual(writingLobby.data.workspace.activeWriting,
      [{ projectId, projectName: result.data.workspace.activeWriting[0].projectName }]);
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

    // Worldbook write endpoints are retired (410); seed a historical record directly in DB to verify read-only archive + export
    result = await request(baseUrl, '/wf/api/worldbooks', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { title: '雾港世界书' },
    });
    assert.equal(result.response.status, 410);

    const worldbookId = 'legacy-smoke-wb';
    const characterId = 'legacy-smoke-char';
    const locationId = 'legacy-smoke-loc';
    const relationId = 'legacy-smoke-rel';
    const ownerRow = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
    const seedTime = '2026-12-06 01:00:00';
    db.prepare(
      `INSERT INTO worldbooks (id, owner_id, title, genre, tone, premise, core_conflict, world_rules, linked_project_id, created_at, updated_at)
       VALUES (?, ?, '雾港世界书', '都市奇幻', '克制、悬疑', '一座只在雨夜出现的港口城市。', '居民必须用记忆换取通行权。', '日出后所有外来者会忘记港口。', ?, ?, ?)`
    ).run(worldbookId, ownerRow.id, projectId, seedTime, seedTime);
    db.prepare(
      `INSERT INTO worldbook_entries (id, worldbook_id, category, title, content, keywords, sort_order, created_at, updated_at)
       VALUES (?, ?, 'character', '守灯人', '负责点亮雾港最后一盏灯，知道城市消失的原因。', '["守灯人","灯塔"]', 0, ?, ?)`
    ).run(characterId, worldbookId, seedTime, seedTime);
    db.prepare(
      `INSERT INTO worldbook_entries (id, worldbook_id, category, title, content, keywords, sort_order, created_at, updated_at)
       VALUES (?, ?, 'location', '旧灯塔', '位于港口尽头，地下保存着被交易的记忆。', '["旧灯塔","港口"]', 1, ?, ?)`
    ).run(locationId, worldbookId, seedTime, seedTime);
    db.prepare(
      `INSERT INTO worldbook_relations (id, worldbook_id, source_entry_id, target_entry_id, label, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, '守护', '守灯人从不允许陌生人进入地下室。', ?, ?)`
    ).run(relationId, worldbookId, characterId, locationId, seedTime, seedTime);
    db.prepare('UPDATE projects SET worldbook_id = ?, worldbook_linked_at = ? WHERE id = ?').run(worldbookId, seedTime, projectId);
    runMigrations(db);

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.archived, true);
    assert.equal(result.data.worldbook.canEdit, false);
    assert.equal(result.data.entries.length, 2);
    assert.equal(result.data.relations.length, 1);

    const publicWorldbooksPath = '/wf/api/public/worldbooks';
    const publicWorldbookPath = `${publicWorldbooksPath}/${worldbookId}`;
    const publicationPath = `/wf/api/worldbooks/${worldbookId}/publication`;
    // Unauthenticated guests cannot view any worldbooks.
    result = await request(baseUrl, publicWorldbooksPath);
    assert.equal(result.response.status, 401);
    result = await request(baseUrl, publicWorldbookPath);
    assert.equal(result.response.status, 401);
    result = await request(baseUrl, publicationPath, { method: 'POST', body: { isPublic: true } });
    assert.equal(result.response.status, 401);
    result = await request(baseUrl, publicationPath, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { isPublic: true },
    });
    assert.equal(result.response.status, 410);
    result = await request(baseUrl, publicWorldbooksPath, {
      headers: { Cookie: cookie },
    });
    assert.deepEqual(result.data.worldbooks, []);
    result = await request(baseUrl, publicWorldbookPath, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.headers.get('cache-control'), 'no-store');
    assert.equal(result.data.worldbook.title, '雾港世界书');

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    for (const key of ['brief','tasks','outline','discussions','reviewTargets','taskCounts','reviewCount']) assert.ok(!(key in result.data.collaboration));
    assert.deepEqual(result.data.collaboration.worldbooks, []);

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}/ai-assist`, {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { mode: 'entry', category: 'faction', requirement: '补充组织' },
    });
    assert.equal(result.response.status, 410);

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
    assert.equal(continuationNotice.targetId, db.prepare('SELECT id FROM continuations WHERE project_id=? ORDER BY seq DESC LIMIT 1').get(projectId).id);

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
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.total, 0);
    assert.deepEqual(result.data.feedback, []);

    for (const retiredReq of [
      { path: `/wf/api/projects/${readerProjectId}/feedback`, method: 'POST', body: { category: 'highlight', content: '已下线。' } },
      { path: `/wf/api/projects/${readerProjectId}/feedback/old-fb/response`, method: 'POST', body: { response: '已下线。' } },
      { path: `/wf/api/projects/${readerProjectId}/feedback/old-fb/helpful`, method: 'POST' },
      { path: `/wf/api/projects/${readerProjectId}/feedback/old-fb/helpful`, method: 'DELETE' },
      { path: `/wf/api/projects/${readerProjectId}/feedback/old-fb`, method: 'DELETE' },
    ]) {
      result = await request(baseUrl, retiredReq.path, {
        method: retiredReq.method,
        headers: { Cookie: observerCookie },
        body: retiredReq.body,
      });
      assert.equal(result.response.status, 410);
    }

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.project.feedbackCount, 0);

    result = await request(baseUrl, `/wf/api/community/creators/${adminUserId}`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.profile.stats.feedback, 0);
    assert.equal(result.data.profile.stats.helpfulFeedback, 0);
    assert.ok(!result.data.activities.some((activity) => activity.type === 'feedback'));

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
        message.targetId === db.prepare('SELECT id FROM continuations WHERE project_id=? ORDER BY seq DESC LIMIT 1').get(readerProjectId).id &&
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
    // 创作者主页的作品列表同时包含「我发起」与「我参与续写」的作品，并按 updated_at 倒序；
    // 冒烟测试里两部作品的 updated_at 常落在同一秒（秒级精度），次序由 id 兜底，因此只断言包含关系。
    const readerOwnProject = result.data.projects.find((project) => project.id === readerProjectId);
    assert.ok(readerOwnProject, '创作者主页应包含我发起的作品');
    assert.equal(readerOwnProject.isCreator, true);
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


    // Archived worldbook is strictly owner-only; reader receives 403 on worldbook archive,
    // while still reading the snapshotted legacyWorldbookNote on the linked project.
    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 403);

    result = await request(baseUrl, publicationPath, {
      method: 'POST',
      headers: { Cookie: readerCookie },
      body: { isPublic: false },
    });
    assert.equal(result.response.status, 410);
    result = await request(baseUrl, publicWorldbookPath);
    assert.equal(result.response.status, 401);
    result = await request(baseUrl, publicWorldbookPath, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 403);

    result = await request(baseUrl, `/wf/api/projects/${projectId}`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.project.legacyWorldbookTitle, '雾港世界书');
    assert.ok(result.data.project.legacyWorldbookNote.includes('守灯人'));

    result = await request(baseUrl, `/wf/api/projects/${projectId}/collaboration`, {
      headers: { Cookie: readerCookie },
    });
    assert.equal(result.response.status, 200);
    assert.deepEqual(result.data.collaboration.worldbooks, []);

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

    // Worldbook delete endpoint is retired (410); archive remains frozen & intact.
    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}/entries/${characterId}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 410);

    result = await request(baseUrl, `/wf/api/worldbooks/${worldbookId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.archived, true);
    assert.equal(result.data.entries.length, 2);
    assert.equal(result.data.relations.length, 1);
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

    result = await request(baseUrl, `/wf/api/projects/${readerProjectId}/feedback`, {
      headers: { Cookie: cookie },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.data.total, 0);
    assert.deepEqual(result.data.feedback, []);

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
