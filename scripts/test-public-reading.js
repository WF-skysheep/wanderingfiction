'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const Database = require('better-sqlite3');
const { runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { grantReading } = require('../aliyun-backend/routes/public-reading');
const { seed, sampleStoryIds } = require('./comma-preview/seed');

test('公开书架只展示每位作者同意的当前版本，私有数据始终留在工作区', async t => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  const server = createApp({
    db, aiProvider: { name: 'test' }, requireEmailBinding: false, requireRegisterEmail: false,
    writerLockTimeoutMs: 6 * 3600000,
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/wf/api';
  async function request(path, cookie, body, status = 200) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(cookie && { cookie }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    assert.equal(response.status, status, path + ' ' + JSON.stringify(data));
    if (path.startsWith('/public/')) assert.equal(response.headers.get('cache-control'), 'no-store');
    if (path === '/auth/login') return response.headers.get('set-cookie').split(';')[0];
    return data;
  }
  const login = async username => {
    const fields = { username, password: 'OnlyInTest123' };
    await request('/auth/register', null, fields);
    return request('/auth/login', null, fields);
  };
  const a = await login('first_writer');
  const b = await login('next_writer');
  const visitor = await login('only_reader');
  const admin = await login('editor');
  db.prepare("UPDATE users SET role = 'admin' WHERE username = 'editor'").run();
  const openingText = '在屋里，静静等着，远处传来了敲门声。';
  const second = '她在数，究竟是第二声、第三声，还是第一声的回音。';
  const { projectId: id } = await request('/projects', a, { name: '门口', openingMode: 'manual', openingText, relayNote:'仅站内看见的传话' });
  const path = '/projects/' + id;
  const access = async who => (await request(path, who)).project.publicReading;
  const stories = '/public/stories';
  const publicPath = stories + '/' + id;
  const picks = stories + '?featured=1';
  const feature = (actor, featured, status = 200) => request('/admin/featured/' + id, actor, { featured }, status);
  const grant = async (who, byline, version, status = 200) =>
    request(path + '/public-reading', who, { approve: true, byline, version }, status);
  const empty = async () => {
    assert.deepEqual(await request('/public/spotlight'), { story: null });
    assert.deepEqual(await request(stories), { stories: [], hasMore: false });
    assert.deepEqual(await request(picks), { stories: [], hasMore: false });
    await request(publicPath, null, null, 404);
    assert.deepEqual(await request('/public/encounter'), { story: null, hasMore: false });
  };

  await empty();
  await request(path, null, null, 401);
  await request(stories + '?page=-1', null, null, 400);
  await request(stories + '?featured=yes', null, null, 400);
  for (const url of [stories, '/public/encounter']) {
    await request(url + '?filter=private', null, null, 400);
    await request(url + '?q=a&q=b', null, null, 400);
    await request(url + '?q=' + '字'.repeat(81), null, null, 400);
  }
  await request('/public/encounter?except=bad%2Fpath', null, null, 400);
  await request('/public/encounter?omit=a&omit=b', null, null, 400);
  await feature(null, true, 401);
  await feature(a, true, 403);
  await feature(admin, true, 404);
  await feature(admin, '1', 400);
  assert.equal(await access(visitor), null);
  const first = await access(a);
  assert.equal(first.total, 1);
  assert.equal(first.agreed, 0);
  await grant(null, '甲', first.version, 401);
  await grant(visitor, '甲', first.version, 403);
  await grant(a, '  ', first.version, 400);
  await grant(a, '换\n行', first.version, 400);
  await grant(a, '新'.repeat(25), first.version, 400);
  await grant(a, '甲', undefined, 409);
  await request(path + '/public-reading', a, { approve: 'yes' }, 400);
  assert.equal((await grant(a, '门内', first.version)).published, true);
  assert.equal((await grant(a, '门内', first.version)).agreed, 1);
  await grant(a, '意外修改', first.version, 409);
  await feature(admin, true);
  assert.equal((await request(publicPath)).featured, true);
  for (const path of [publicPath, stories, '/public/encounter']) {
    assert.doesNotMatch(JSON.stringify(await request(path)), /relayNote|relay_note|仅站内看见的传话/);
  }
  db.prepare('INSERT INTO project_lobby_exclusions(project_id) VALUES (?)').run(id);
  runMigrations(db);
  assert.deepEqual(await request(stories), { stories: [], hasMore: false });
  assert.deepEqual(await request('/public/encounter'), { story: null, hasMore: false });
  assert.equal((await request(publicPath)).id, id, '从大厅撤下不影响已获许可的原链接');
  assert.equal((await request(picks)).stories[0].id, id, '编辑精选独立于大厅');
  db.prepare('DELETE FROM project_lobby_exclusions WHERE project_id=?').run(id);
  await request(path + '/claim', b, {});
  assert.equal((await request(publicPath)).available, false);
  assert.equal((await request(stories)).stories[0].available, false);
  await request(path + '/draft', b, { content: '这句还没有决定公开。' });
  const held = await request(publicPath);
  assert.equal(held.relay, undefined);
  assert.equal((await request('/public/encounter?filter=open')).story, null);
  assert.equal(held.lines[0].byline, '门内', '领取续写权不改变正文');
  assert.equal(held.lines.length, 1);
  assert.doesNotMatch(JSON.stringify(held), /这句还没有决定公开|next_writer/);
  assert.doesNotMatch(JSON.stringify(await request(stories)), /这句还没有决定公开|next_writer/);
  await request(path + '/continue', b, { content: second });
  await empty();
  await grant(a, '门内', first.version, 409);

  const current = await access(b);
  assert.equal(current.total, 2);
  assert.equal(current.agreed, 1, '旧段落的许可继续有效，旧客户端未提交授权的续写不外显');
  assert.equal(current.byline, '', '不返回其他作者的署名选择');
  await empty();
  assert.equal((await grant(b, '门外', current.version)).published, true);
  assert.equal((await access(a)).byline, '门内', '开篇作者不需要重复授权');
  assert.deepEqual(await request(stories), { stories: [{
    id, title: '门口', status: 'in_progress', available: true, sample: false, featured: false, excerpt: openingText,
    authorCount: 2, lineCount: 2, bylines: ['门内', '门外'],
  }], hasMore: false });
  const visible = await request(publicPath);
  assert.deepEqual(Object.keys(visible).sort(), ['available', 'featured', 'id', 'lines', 'relay', 'sample', 'status', 'title']);
  assert.deepEqual(visible.relay, { timeoutHours: 6, limit: 12000 });
  await request(stories + '?activity=bad', null, null, 400);
  const recent = (await request(stories + '?activity=1')).stories[0].latest;
  assert.deepEqual(recent, { seq: 2, byline: '门外', createdAt: visible.lines[1].createdAt });
  const invitation = await request('/public/encounter?filter=open');
  assert.equal(invitation.hasMore, false);
  assert.deepEqual(invitation.story, {
    id, title: '门口', status: 'in_progress', available: true, sample: false, featured: false,
    seq: 2, byline: '门外', excerpt: second,
  });
  assert.equal((await request('/public/encounter')).story.byline, '门内');
  assert.equal((await request(stories + '?q=first_writer')).stories.length, 0);
  assert.equal((await request(stories + '?q=门外')).stories[0].id, id);
  assert.equal((await request(stories + '?q=门口')).stories[0].id, id);
  assert.equal((await request(stories + '?q=%25')).stories.length, 0);
  for (const line of visible.lines) assert.deepEqual(Object.keys(line).sort(), ['byline', 'content', 'createdAt', 'seq']);
  assert.deepEqual(visible.lines.map(line => [line.byline, line.content]), [['门内', openingText], ['门外', second]]);
  assert.doesNotMatch(JSON.stringify(visible), /first_writer|next_writer|only_reader/);

  // Editorial placement does not inherit from a paid/pinned placement or vice versa.
  db.prepare(`INSERT INTO project_boosts
    (id, project_id, booster_id, tier_key, cost_ink, started_at, expires_at, created_at)
    SELECT 'test-boost', ?, id, 'boost_24h', 200, '2020-01-01 00:00:00', '2099-01-01 00:00:00',
           '2020-01-01 00:00:00' FROM users WHERE username = 'first_writer'`).run(id);
  assert.deepEqual(await request(picks), { stories: [], hasMore: false });
  await request('/admin/projects/' + id + '/pin', admin, {});
  assert.deepEqual(await request(picks), { stories: [], hasMore: false });
  await feature(a, true, 403);
  assert.deepEqual(await feature(admin, true), { featured: true });
  assert.deepEqual(await feature(admin, true), { featured: true });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'feature_story' AND target_id = ?")
    .get(id).n, 2, '重复设置不增加相同版本的审计记录');
  assert.equal((await request(picks)).stories[0].content, openingText);
  assert.equal((await request(stories)).stories[0].featured, true);
  const slots = '/admin/featured/' + id + '/columns';
  const columns = async () => (await request(picks + '&columns=1')).columns;
  await request(slots, null, null, 401);
  await request(slots, b, null, 403);
  const options = await request(slots, admin);
  const choice = { week: options.week, slot: 'turn', seq: 2, remove: false, version: options.options[1].version };
  await request(slots, a, choice, 403);
  await request(slots, admin, { ...choice, week: '2001-04-02' }, 409);
  await request(slots, admin, { ...choice, version: 'stale' }, 409);
  await request(slots, admin, { ...choice, seq: 1 }, 400);
  assert.equal((await columns()).opening.excerpt, openingText);
  assert.equal((await columns()).turn, null);
  const manual = { ...choice, slot:'opening', seq:1, version:options.options[0].version };
  await request(slots, admin, manual);
  // Simulate an old, fully authorized work with a new administrative timestamp.
  const firstId = db.prepare("SELECT id FROM users WHERE username='first_writer'").pluck().get();
  const oldDate = '2020-01-02 00:00:00';
  db.prepare(`INSERT INTO projects (id, name, creator_id, created_at, updated_at)
    VALUES ('idle', '等一封信', ?, ?, datetime('now'))`).run(firstId, oldDate);
  db.prepare(`INSERT INTO continuations (id, project_id, author_id, content, seq, created_at)
    VALUES ('idle-line', 'idle', ?, '桥上没有人。', 1, ?)`).run(firstId, oldDate);
  grantReading(db, 'idle', firstId, '桥边', oldDate);
  assert.equal((await columns()).waiting, null, '公开授权不会自动成为编辑推荐');
  await request('/admin/featured/idle', admin, {featured:true});
  const waiting = (await columns()).waiting;
  assert.equal(waiting.id, 'idle');
  assert.ok(waiting.days >= 7);
  assert.equal(waiting.byline, '桥边');
  db.prepare("UPDATE projects SET current_writer_id=? WHERE id='idle'").run(firstId);
  assert.equal((await columns()).waiting, null, '有人执笔即退出等待栏目');
  db.prepare("DELETE FROM projects WHERE id='idle'").run();
  await request(slots, admin, { ...manual, remove:true });
  await request(slots, admin, choice);
  const board = await columns();
  assert.equal(board.turn.before.excerpt, openingText);
  assert.equal(board.turn.excerpt, second);
  assert.equal(board.turn.byline, '门外');
  assert.doesNotMatch(JSON.stringify(board), /first_writer|next_writer|仅站内|author_id|authorId|version/);
  await request(slots, admin, { ...choice, remove: true });
  assert.equal((await columns()).turn, null);
  await request(slots, admin, choice);
  const setIssue = (who, issue, status) => request('/admin/featured/' + id + '/issue', who, { issue }, status);
  assert.deepEqual(await request('/public/spotlight'), { story: null }, '普通置顶和助力不会自动入选某一期');
  await setIssue(null, 1, 401);
  await setIssue(a, 1, 403);
  for (const value of ['1', 1.1, 0, 10000, undefined]) await setIssue(admin, value, 400);
  assert.deepEqual(await setIssue(admin, 1), { issue: 1, spotlight: true });
  assert.deepEqual(await setIssue(admin, 1), { issue: 1, spotlight: true });
  assert.equal((await request('/public/spotlight')).story.byline, '门内');
  assert.equal((await request(publicPath + '?next=1')).nextId, null, '不指向未授权稿件或当前作品');
  assert.deepEqual(await request('/public/encounter?omit=' + id), { story: null, hasMore: false });
  assert.equal((await request('/public/encounter?except=' + id)).story.id, id);
  assert.equal((await request(picks)).stories[0].issue, 1);
  assert.equal((await request(stories)).stories[0].spotlight, true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='feature_story_issue'").get().n, 1);
  const changePhoto = (photo, status = 200) =>
    request('/admin/featured/' + id, admin, { featured: true, photo }, status);
  for (const value of ['', null, 1, ['cat'], 'cat.jpg', '../gate', 'https://example.invalid/']) {
    await changePhoto(value, 400);
  }
  assert.equal((await request(publicPath)).photo, undefined);
  // A different timestamp ensures this check detects changes even in the same second.
  db.prepare("UPDATE public_reading_features SET selected_at = '2021-02-01 00:00:00' WHERE project_id = ?").run(id);
  const readSelection = () => db.prepare('SELECT selected_by, selected_at FROM public_reading_features WHERE project_id = ?').get(id);
  const before = readSelection();
  assert.deepEqual(await changePhoto('gate'), { featured: true, photo: 'gate' });
  assert.equal((await request(picks)).stories[0].photo, 'gate');
  assert.equal((await request(publicPath)).photo, 'gate');
  assert.deepEqual(await feature(admin, true), { featured: true, photo: 'gate' }, '旧界面重复选入，保留配图');
  await changePhoto('cat');
  await changePhoto('cat');
  assert.deepEqual(readSelection(), before, '换图保留精选次序与原编辑');
  assert.equal((await request(publicPath)).photo, 'cat');
  assert.equal((await request(stories)).stories[0].photo, 'cat');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'feature_story_photo' AND target_id = ?")
    .get(id).n, 2);
  assert.equal((await request(publicPath)).featured, true);
  await request('/admin/projects/' + id + '/unpin', admin, {});
  assert.deepEqual(await request('/public/spotlight'), { story: null });
  assert.equal((await request(publicPath)).spotlight, false);
  await setIssue(admin, null);
  assert.equal((await request(publicPath)).featured, true);
  assert.deepEqual(await feature(admin, false), { featured: false });
  assert.equal((await request(publicPath)).featured, false);
  assert.equal((await columns()).turn, null);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM editorial_picks').get().n, 0);
  assert.equal(db.prepare("SELECT cost_ink FROM project_boosts WHERE id = 'test-boost'").get().cost_ink, 200);
  assert.equal((await request(publicPath)).photo, undefined, '撤销精选同时取消配图');
  await changePhoto('angler');
  assert.equal((await request(publicPath)).photo, 'angler', '首次精选也可指定配图');
  await request('/admin/projects/' + id + '/pin', admin, {});
  await setIssue(admin, 1);
  assert.equal((await request('/public/spotlight')).story.id, id);
  await request(slots, admin, choice);
  await request(path + '/public-reading', b, { approve: false });
  await empty();
  const retracted = await columns();
  assert.ok(!retracted.opening && !retracted.waiting && !retracted.turn);
  await request(slots, admin, choice, 409);
  await setIssue(admin, 2, 404);
  await grant(b, '门外', current.version);
  assert.equal((await request(publicPath)).lines.length, 2);
  assert.equal((await request(publicPath)).featured, false, '撤回后再次授权不能直接恢复精选');
  await feature(admin, true);
  db.prepare('UPDATE continuations SET content = ? WHERE project_id = ? AND seq = 2').run('改稿后。', id);
  await empty();
  assert.equal((await access(a)).agreed, 0);
  await grant(b, '门外', current.version, 409);
  const edited = await access(a);
  await grant(a, '门内', edited.version);
  await grant(b, '门外', edited.version);
  assert.equal((await request(publicPath)).featured, false, '改稿后再次授权不能直接恢复精选');
  db.prepare('UPDATE projects SET name = ? WHERE id = ?').run('新标题', id);
  await empty();
  assert.equal((await access(a)).agreed, 0);
  const renamed = await access(a);
  await grant(a, '门内', renamed.version);
  await grant(b, '门外', renamed.version);
  db.prepare('UPDATE users SET deleted_at = ? WHERE username = ?').run(new Date().toISOString(), 'next_writer');
  await empty();
  assert.equal((await access(a)).eligible, false);
  db.prepare('UPDATE users SET deleted_at = NULL WHERE username = ?').run('next_writer');
  assert.equal((await access(a)).eligible, true);
  assert.equal((await access(a)).agreed, 1, '旧同意不会随账号恢复自动生效');
  await empty();
  db.prepare('DELETE FROM continuations WHERE project_id = ? AND seq = 2').run(id);
  assert.equal((await access(a)).agreed, 0);
  await empty();

  const ai = await request('/projects', a, { name: '番外', openingMode: 'ai', openingText, aiRequirement: '私人提示词' });
  const aiPath = '/projects/' + ai.projectId;
  const { project } = await request(aiPath, a);
  assert.equal(project.continuations[0].ai, true);
  await request(aiPath + '/public-reading', a, { approve: true, byline: '开篇人', version: project.publicReading.version });
  const aiVisible = await request(stories + '/' + ai.projectId);
  assert.equal(aiVisible.lines[0].ai, true);
  assert.doesNotMatch(JSON.stringify(aiVisible), /私人提示词|first_writer/);
  assert.equal((await request(stories)).stories[0].ai, true);
  assert.equal((await request('/public/encounter')).story.ai, true);
  db.prepare('UPDATE continuations SET ai_assisted = NULL WHERE project_id = ?').run(ai.projectId);
  await empty();
});

test('预览样篇只初始化一次，旧库改稿及撤回决定不被覆盖，分页以整部作品为单位', async t => {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  seed(db);
  const server = createApp({ db, sampleStoryIds, aiProvider: { name: 'test' } }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/wf/api/public/stories';
  const read = async (suffix = '') => {
    const response = await fetch(base + suffix);
    assert.equal(response.status, 200);
    return response.json();
  };
  const shelf = await read();
  assert.equal(shelf.stories.length, 6);
  const picks = await read('?featured=1');
  assert.deepEqual(picks.stories.map(story => [story.title, story.photo]), [
    ['沿线停靠', 'cape'], ['门背后', 'gate'], ['两碗饭', 'bench'],
    ['理发', 'angler'], ['第五小节', 'window'], ['验房', 'cat'],
  ]);
  assert.equal(picks.stories.every(story => story.featured && story.sample && story.content), true);
  assert.equal(picks.stories[0].content, (await read('/preview-train')).lines[0].content);
  db.exec("DELETE FROM public_reading_features WHERE project_id = 'preview-key'");
  seed(db);
  assert.equal((await read('?featured=1')).stories.length, 5, '重启不恢复编辑已撤销的精选');
  assert.ok(shelf.stories.every(story => story.sample && story.lineCount === 3));
  assert.equal((await read('/preview-bowls')).photo, 'bench');
  assert.equal(shelf.stories.find(story => story.id === 'preview-comb').available, false);
  const key = shelf.stories.find(story => story.id === 'preview-key');
  assert.equal(key.authorCount, 2);
  assert.deepEqual(key.bylines, ['远站台', '白榆']);
  assert.equal(key.latest, undefined);
  const updated = (await read('?activity=1')).stories.find(story => story.id === key.id);
  const lastLine = (await read('/preview-key')).lines.at(-1);
  assert.deepEqual(updated.latest, { seq: 3, byline: '远站台', createdAt: lastLine.createdAt },
    '同一个人写了第一、三笔，按最后一笔取署名与时间');
  const visible = await read('/preview-train');
  assert.equal(visible.sample, true);
  assert.equal('nextId' in visible, false, '默认接口保留原契约');
  const another = (await read('/preview-train?next=1')).nextId;
  assert.ok(another !== visible.id && shelf.stories.some(item => item.id === another));
  assert.deepEqual(visible.lines.map(line => line.byline), ['白榆', '编辑室', '远站台']);
  assert.doesNotMatch(JSON.stringify(visible), /preview-writer|售票员的视角|站台上等候的人/);

  // Re-create a pre-upgrade demo with edits and a renamed story.
  db.exec(`DELETE FROM public_reading_consents;
    DELETE FROM schema_migrations WHERE key IN ('demo-public-shelf-v1', 'demo-featured-photos-v1');
    UPDATE continuations SET content = '已有用户修改' WHERE id = 'preview-key-3';
    UPDATE projects SET name = '改名' WHERE id = 'preview-train';`);
  seed(db);
  assert.equal((await read()).stories.length, 4);
  assert.deepEqual((await read('?featured=1')).stories.map(item => item.id), ['preview-bowls', 'preview-comb', 'preview-music', 'preview-flat']);
  db.exec("DELETE FROM public_reading_consents WHERE project_id = 'preview-music' AND author_id = 'preview-writer'");
  runMigrations(db);
  seed(db);
  const after = await read();
  assert.equal(after.stories.length, 3);
  for (const id of ['preview-key', 'preview-train', 'preview-music']) {
    assert.equal((await fetch(base + '/' + id)).status, 404);
  }
  assert.equal(db.prepare("SELECT content FROM continuations WHERE id = 'preview-key-3'").get().content, '已有用户修改');
  for (let i = 0; i < 20; i++) {
    const id = 'fresh-' + i;
    const author = 'preview-writer';
    const at = '2020-01-01 04:30:00';
    db.prepare('INSERT INTO projects (id, name, creator_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, '短篇', author, at, at);
    db.prepare('INSERT INTO continuations (id, project_id, author_id, content, seq, created_at) VALUES (?, ?, ?, ?, 1, ?)')
      .run(id + '-1', id, author, '壹'.repeat(120), at);
    grantReading(db, id, author, '落款', at);
  }
  const first = await read('?page=1');
  const second = await read('?page=2');
  assert.equal(first.stories.length, 20);
  assert.equal(first.hasMore, true);
  assert.equal(second.stories.length, 3);
  assert.equal(second.hasMore, false);
  const all = first.stories.concat(second.stories);
  assert.equal(new Set(all.map(story => story.id)).size, 23);
  assert.equal(all.filter(story => !story.sample && story.excerpt.length === 96).length, 20);
  db.prepare("UPDATE projects SET status = 'completed' WHERE id = 'fresh-9'").run();
  const complete = await read('?filter=ended');
  assert.ok(complete.stories.some(item => item.id === 'fresh-9'), '先筛选再分页，最后一页的完结作品也能找到');
  assert.ok(complete.stories.every(item => item.status === 'completed'));
  assert.equal((await read('?filter=ended&q=落款')).stories.length, 1);
  assert.equal((await read('?filter=open&q=落款')).stories.length, 19);
  // Only two completed works should qualify, so exclusion forces the page-two result.
  db.prepare("UPDATE projects SET status = 'in_progress' WHERE id = 'preview-comb'").run();
  const next = await (await fetch(base.replace('/stories', '/encounter') + '?filter=ended&except=preview-bowls')).json();
  assert.equal(next.hasMore, true);
  assert.equal(next.story.id, 'fresh-9', '换篇可选到第二页而且不重复');
  assert.equal(next.story.excerpt, '壹'.repeat(96) + '…');
});

test('旧版署名仅转换一次，缺少许可的旧稿不被补签，且不再丢失其他人的旧许可', t => {
  const db = new Database(':memory:');
  t.after(() => db.close());
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  seed(db);
  // Model an 008 database with one missing author and one fully withdrawn work.
  db.exec(`DELETE FROM public_reading_consents WHERE project_id='preview-bowls'
      OR (project_id='preview-key' AND author_id='preview-writer');
    DROP VIEW public_reading_stories;
    DROP TABLE public_reading_line_grants;
    DELETE FROM schema_migrations WHERE key='reading-by-line-v1';
    CREATE TRIGGER public_reading_on_append AFTER INSERT ON continuations BEGIN
      DELETE FROM public_reading_consents WHERE project_id=NEW.project_id;
    END;`);
  const expected = db.prepare(`SELECT c.id FROM continuations c JOIN public_reading_consents r
    ON c.project_id=r.project_id AND c.author_id=r.author_id ORDER BY c.id`).pluck().all();
  assert.ok(expected.length > 0 && expected.length < db.prepare('SELECT count(*) FROM continuations').pluck().get());
  runMigrations(db);
  const signed = () => db.prepare('SELECT continuation_id FROM public_reading_line_grants ORDER BY continuation_id').pluck().all();
  assert.deepEqual(signed(), expected);
  const missing = () => db.prepare("SELECT count(*) FROM public_reading_editions WHERE id IN ('preview-key','preview-bowls')").pluck().get();
  assert.equal(missing(), 0);
  db.exec(`INSERT INTO continuations(id,project_id,author_id,seq,content,created_at)
    SELECT 'unapproved-extra',project_id,author_id,25,'旧客户端写入',created_at
    FROM continuations WHERE project_id='preview-train' AND seq=1`);
  runMigrations(db);
  assert.equal(missing(), 0);
  assert.deepEqual(signed(), expected);
  assert.equal(db.prepare("SELECT count(*) FROM public_reading_editions WHERE id='preview-train'").pluck().get(), 0);
  assert.deepEqual(db.pragma('foreign_key_check'), []);
});

test('旧 004 库仅为仍精选的原样篇补图，保留顺序、撤下、撤权与后续换图', t => {
  const db = new Database(':memory:');
  t.after(() => db.close());
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  seed(db);
  db.exec(`DELETE FROM schema_migrations WHERE key = 'demo-featured-photos-v1';
    DELETE FROM public_reading_consents WHERE project_id = 'preview-bowls';
    DELETE FROM public_reading_features WHERE project_id IN ('preview-music', 'preview-flat');
    DELETE FROM public_reading_features WHERE project_id = 'preview-key';
    DELETE FROM public_reading_consents WHERE project_id = 'preview-comb' AND author_id = 'preview-writer';
    DROP VIEW public_reading_lines;
    DROP VIEW public_reading_editions;
    ALTER TABLE public_reading_features DROP COLUMN photo;`);
  const grants = () => db.prepare('SELECT * FROM public_reading_consents ORDER BY project_id, author_id').all();
  const remaining = grants();
  const feature = db.prepare('SELECT selected_at FROM public_reading_features WHERE project_id = ?').get('preview-train');
  runMigrations(db);
  seed(db);
  assert.deepEqual(grants(), remaining);
  const chosen = () => db.prepare('SELECT project_id, selected_at, photo FROM public_reading_features').all();
  assert.deepEqual(chosen(), [{ project_id: 'preview-train', selected_at: feature.selected_at, photo: 'cape' }]);
  assert.throws(() => db.exec("UPDATE public_reading_features SET photo = 'not-allowed'"), /CHECK/);
  db.exec("UPDATE public_reading_features SET photo = 'gate'");
  runMigrations(db);
  seed(db);
  assert.deepEqual(chosen(), [{ project_id: 'preview-train', selected_at: feature.selected_at, photo: 'gate' }]);
});

test('仅完整的原样演示《无用之物》一次性更名为《门背后》，保留授权、配图和阅读链接', t => {
  const db = new Database(':memory:');
  t.after(() => db.close());
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  seed(db);
  const state = () => ({
    project: db.prepare("SELECT * FROM projects WHERE id = 'preview-key'").get(),
    published: db.prepare("SELECT * FROM public_reading_stories WHERE id = 'preview-key'").get(),
    grants: db.prepare('SELECT * FROM public_reading_consents ORDER BY project_id, author_id').all(),
    features: db.prepare('SELECT * FROM public_reading_features ORDER BY selected_at DESC').all(),
    lines: db.prepare("SELECT * FROM continuations WHERE project_id = 'preview-key' ORDER BY seq").all(),
    drafts: db.prepare("SELECT * FROM writing_drafts WHERE project_id = 'preview-key'").all(),
    subscriptions: db.prepare("SELECT * FROM project_subscriptions WHERE project_id = 'preview-key'").all(),
    message: db.prepare("SELECT * FROM messages WHERE id = 'preview-message-2'").get(),
  });
  const expected = state();
  assert.equal(expected.published.title, '门背后');
  assert.match(expected.message.content, /《门背后》/);
  assert.match(expected.lines[0].content, /「无用之物」/);
  // Build the previous fixture only in memory. The ordinary title trigger
  // clears grants, so reinsert the original rows when recreating that fixture.
  function oldFixture() {
    db.exec(`UPDATE projects SET name = '无用之物' WHERE id = 'preview-key';
      UPDATE messages SET content = '远站台 续写了你关注的《无用之物》。' WHERE id = 'preview-message-2'`);
    for (const row of expected.grants) if (row.project_id === 'preview-key')
      grantReading(db, row.project_id, row.author_id, row.byline, row.agreed_at);
    db.prepare(`INSERT INTO public_reading_features (project_id, selected_by, selected_at, photo)
      VALUES (@project_id, @selected_by, @selected_at, @photo)`)
      .run(expected.features.find(row => row.project_id === 'preview-key'));
  }
  db.exec("DELETE FROM schema_migrations WHERE key = 'demo-door-title-v1'");
  oldFixture();
  const old = state();
  for (const [label, change] of [
    ['撤回授权', "DELETE FROM public_reading_consents WHERE project_id = 'preview-key' AND author_id = 'preview-writer'"],
    ['撤下精选', "DELETE FROM public_reading_features WHERE project_id = 'preview-key'"],
    ['重新授权', "UPDATE public_reading_consents SET agreed_at = '2020-01-01' WHERE project_id = 'preview-key'"],
    ['改变署名', "UPDATE public_reading_consents SET byline = '自定义' WHERE project_id = 'preview-key'"],
    ['更换配图', "UPDATE public_reading_features SET photo = 'cat' WHERE project_id = 'preview-key'"],
    ['换回配图', `INSERT INTO audit_logs (id, action, target_type, target_id, created_at)
      VALUES ('log', 'feature_story_photo', 'project', 'preview-key', '2020-01-01')`],
    ['编辑修订', `INSERT INTO continuation_revisions (id, project_id, continuation_id, editor_id,
      before_content, after_content, note, created_at) VALUES
      ('rev', 'preview-key', 'preview-key-3', 'preview-writer', '甲', '乙', '', '2020-01-01')`],
    ['改动正文', "UPDATE continuations SET content = '修改' WHERE id = 'preview-key-1'"],
    ['追加续写', `INSERT INTO continuations (id, project_id, author_id, content, seq, created_at)
      VALUES ('new', 'preview-key', 'preview-writer', '第四笔', 4, '2020-01-01')`],
    ['私人改名', "UPDATE projects SET name = '自己的标题' WHERE id = 'preview-key'"],
    ['手动重选', "UPDATE public_reading_features SET selected_at = '2020-01-01' WHERE project_id = 'preview-key'"],
    ['交接调整', "UPDATE continuations SET handoff_threads = '记得这把钥匙' WHERE id = 'preview-key-2'"],
    ['已在续写', "UPDATE projects SET lock_version = 1 WHERE id = 'preview-key'"],
    ['非演示作者', "UPDATE users SET email_normalized = 'personal@example.invalid' WHERE id = 'preview-writer'"],
  ]) {
    db.exec('SAVEPOINT changed');
    db.exec(change);
    const before = state();
    seed(db);
    assert.deepEqual(state(), before, label);
    db.exec('ROLLBACK TO changed; RELEASE changed');
  }
  db.exec(`SAVEPOINT fault;
    CREATE TRIGGER deny_restore BEFORE INSERT ON public_reading_features WHEN NEW.project_id = 'preview-key'
    BEGIN SELECT RAISE(ABORT, 'reject restore'); END`);
  assert.throws(() => seed(db), /reject restore/);
  assert.deepEqual(state(), old, '异常时连同标题和授权一起回滚');
  db.exec('ROLLBACK TO fault; RELEASE fault');
  seed(db);
  assert.deepEqual(state(), expected);
  oldFixture();
  seed(db);
  assert.deepEqual(state(), old, '只执行一次');
});

test('站方原刊与首评只刊发一次，优先于已有置顶，授权撤回不影响站内接力', async t => {
  const { readIssue, publishIssue } = require('./first-issue');
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  seed(db);
  db.prepare("UPDATE projects SET is_pinned=1,pinned_at=created_at WHERE id IN ('preview-train','preview-key')").run();
  const original = db.prepare('SELECT id,pinned_at FROM projects WHERE is_pinned=1 ORDER BY pinned_at').all();
  assert.throws(() => readIssue('残稿'), /文案格式/);
  const copy = '【正文】\n《试刊》｜WF 流浪小说 第一期\n\n车站。\n\n「来了吗？」\n\n——\n\n交笔。\n\n回哪儿？\n\n#文学\n\n【首条评论】\n「下一站。」';
  const article = readIssue(copy);
  const server = createApp({ db, aiProvider: { name: 'test' }, requireEmailBinding: false,
    requireRegisterEmail: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const base = 'http://127.0.0.1:' + server.address().port + '/wf/api/';
  const actor = { username: 'issue_editor', password: require('node:crypto').randomUUID() };
  const auth = url => fetch(base + 'auth/' + url, { method: 'POST', body: JSON.stringify(actor),
    headers: { 'Content-Type': 'application/json' } });
  assert.equal((await auth('register')).status, 200);
  const cookie = (await auth('login')).headers.get('set-cookie').split(';')[0];
  const get = async url => {
    const response = await fetch(base + url, url.startsWith('public/') ? {} : { headers: { cookie } });
    assert.equal(response.status, 200, url);
    return response.json();
  };
  const editor = actor.username;
  const publish = () => publishIssue(db, article, { editor });
  assert.equal(publish(), false, '普通账号不得刊发');
  db.prepare("UPDATE users SET role='admin' WHERE username=?").run(editor);
  db.exec("CREATE TRIGGER interrupt_issue BEFORE INSERT ON public_reading_features BEGIN SELECT RAISE(ABORT, 'interrupted'); END");
  assert.throws(publish, /interrupted/);
  assert.equal(db.prepare('SELECT count(*) n FROM projects WHERE relay_issue=1').get().n, 0, '失败不留下半篇稿');
  db.exec('DROP TRIGGER interrupt_issue');
  assert.equal(publish(), true);
  const id = 'wf-xhs-01';
  assert.equal(publish(), false);
  runMigrations(db);
  const story = await get('public/stories/' + id);
  assert.equal(story.lines.length, 1);
  assert.equal(story.lines[0].content, '车站。\n\n「来了吗？」');
  assert.equal(story.lines[0].byline, 'WF 流浪小说');
  assert.equal(db.prepare('SELECT content FROM paragraph_comments WHERE continuation_id=?').get(id + '-1').content, '「下一站。」');
  assert.equal((await get('public/spotlight')).story.id, id);
  for (const path of ['public/stories', 'public/stories?featured=1', 'public/stories?filter=open']) {
    assert.equal((await get(path)).stories[0].id, id);
  }
  for (const path of ['projects?summary=1', 'projects']) {
    assert.deepEqual((await get(path)).projects.slice(0, 3).map(p => p.id), [id, ...original.map(p => p.id)]);
  }
  const plaza = async () => (await get('community/plaza')).openRelayProjects;
  assert.equal((await plaza())[0].id, id);
  assert.equal((await plaza())[0].isPinned, true);
  db.prepare('UPDATE projects SET current_writer_id=creator_id WHERE id=?').run(id);
  assert.equal((await get('public/spotlight')).story.available, false);
  assert.ok(!(await plaza()).some(item => item.id === id));
  db.prepare('UPDATE projects SET current_writer_id=NULL WHERE id=?').run(id);
  db.prepare('DELETE FROM public_reading_consents WHERE project_id=?').run(id);
  assert.equal((await get('public/spotlight')).story, null);
  assert.equal((await plaza())[0].id, id);
  assert.equal(publish(), false, '不因重启或重复执行恢复撤回的授权');
  assert.deepEqual(db.prepare('SELECT id,pinned_at FROM projects WHERE is_pinned=1 AND id<>? ORDER BY pinned_at').all(id), original);
});

test('单独保留首期只公开第一笔，续写、局部同意、搜索、撤回和重启不能扩大权限', async t => {
  const { publishIssue, retainOpening } = require('./first-issue');
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  const server = createApp({ db, aiProvider: { name: 'test' }, requireEmailBinding: false,
    requireRegisterEmail: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const base = 'http://127.0.0.1:' + server.address().port + '/wf/api/';
  const request = async (path, cookie, data, status = 200) => {
    const response = await fetch(base + path, {
      method: data ? 'POST' : 'GET',
      headers: { ...(cookie ? { cookie } : {}), 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    });
    const body = await response.json();
    assert.equal(response.status, status, path + ' ' + JSON.stringify(body));
    return path === 'auth/login' ? response.headers.get('set-cookie').split(';')[0] : body;
  };
  const account = async username => {
    const fields = { username, password: require('node:crypto').randomUUID() };
    await request('auth/register', null, fields);
    return request('auth/login', null, fields);
  };
  const id = 'wf-xhs-01', route = 'projects/' + id, url = 'public/stories/' + id;
  const editor = 'issue_author';
  const owner = await account(editor), other = await account('another_writer');
  db.prepare("UPDATE users SET role='admin' WHERE username=?").run(editor);
  const article = { name: '正好相反', opening: '隔离库第一笔。', comment: '不公开的评论。', question: '谁呢？' };
  const original = () => retainOpening(db, article, { editor });
  assert.equal(original(), false);
  assert.ok(publishIssue(db, article, { editor }));
  const before = await request(url);
  assert.equal(retainOpening(db, { ...article, opening: '其他稿' }, { editor }), false);
  assert.equal(retainOpening(db, article, { editor: 'another_writer' }), false);
  assert.ok(original());
  assert.equal(original(), false);
  runMigrations(db);
  assert.deepEqual(await request(url), before, '无人续写时公开版完全不变');
  const permission = async user => (await request(route, user)).project.publicReading;
  const sign = async (user, byline) => request(route + '/public-reading', user,
    { approve: true, byline, version: (await permission(user)).version });
  const revoke = user => request(route + '/public-reading', user, { approve: false });
  assert.equal((await permission(owner)).retainedByline, 'WF 流浪小说');
  // Exercise irreversible changes inside disposable SQLite savepoints.
  for (const sql of [
    "UPDATE projects SET name='新名' WHERE id='wf-xhs-01'",
    "UPDATE continuations SET content='别的开篇' WHERE seq=1",
    "UPDATE users SET deleted_at='2026-01-01' WHERE username='issue_author'",
    "DELETE FROM continuations WHERE seq=1",
    "DELETE FROM projects WHERE id='wf-xhs-01'",
  ]) {
    db.exec('SAVEPOINT edit');
    db.exec(sql);
    assert.equal(db.prepare('SELECT count(*) n FROM retained_openings').get().n, 0, sql);
    assert.equal(db.prepare('SELECT count(*) n FROM public_reading_editions').get().n, 0, sql);
    db.exec('ROLLBACK TO edit; RELEASE edit');
  }
  const launch = route + '/start-writing';
  const trialPage = await request(url + '?next=1&trial=1');
  const trial = { version: trialPage.trialVersion, content: '只写给自己。' };
  assert.match(trial.version, /^[0-9a-f]{64}$/);
  const holder = () => db.prepare('SELECT current_writer_id FROM projects WHERE id=?').pluck().get(id);
  assert.equal(holder(), null);
  const pen = url + '/pen';
  assert.deepEqual(await request(pen), { state: 'open', version: trial.version });
  await request(launch, null, trial, 401);
  await request(launch, other, { ...trial, content: '很'.repeat(12001) }, 400);
  await request(launch, other, { ...trial, content: [] }, 400);
  await request(launch, other, { ...trial, version: 'f'.repeat(64) }, 409);
  assert.equal(holder(), null, '校验失败不占笔');
  await request(launch, other, trial);
  await request(launch, other, trial);
  assert.equal((await request(route + '/draft', other)).draft.content, trial.content);
  assert.equal((await request(launch, owner, trial, 409)).code, 'PEN_BUSY');
  assert.deepEqual(await request(pen), { state: 'held', version: trial.version });
  assert.deepEqual(await request(pen, owner), { state: 'held', version: trial.version });
  assert.deepEqual(await request(pen, other), { state: 'mine', version: trial.version });
  db.exec('SAVEPOINT overdue');
  const stillHolding = holder();
  db.prepare("UPDATE projects SET claimed_at='2020-01-01 00:00:00' WHERE id=?").run(id);
  assert.equal((await request(pen, owner)).state, 'held', '同步时间比接笔时间新');
  db.prepare("UPDATE writing_drafts SET updated_at='2020-01-01 00:00:00' WHERE project_id=?").run(id);
  assert.equal((await request(pen, other)).state, 'open');
  assert.equal(holder(), stillHolding, '只读查询不改动笔权状态');
  db.exec('ROLLBACK TO overdue; RELEASE overdue');
  assert.equal((await request(route + '/draft', owner)).draft, null);
  assert.doesNotMatch(JSON.stringify(await request(url + '?trial=1')), /只写给自己/);
  db.exec('SAVEPOINT handoff');
  const draftPath = route + '/draft';
  const privateText = '这段私稿，\n  先放在这里。';
  const release = { content: privateText, release: true, readingChoice: { approve: true, byline: '私稿笔名' },
    ifVersion: (await request(draftPath, other)).version };
  const desk = async who => (await request('creator/workspace?view=drafts', who)).workspace.drafts;
  assert.equal((await desk(other))[0].writing, 1);
  for (const bad of [{ content: ' \n' }, { readingChoice: null }, { release: 'true' }, { ifVersion: undefined }]) {
    await request(draftPath, other, { ...release, ...bad }, 400);
  }
  await request(draftPath, owner, release, 409);
  await request(draftPath, other, { ...release, ifVersion: 'stale' }, 409);
  assert.equal(holder(), stillHolding);
  assert.equal((await request(draftPath, other)).draft.content, trial.content);
  const kept = await request(draftPath, other, release);
  assert.equal(kept.released, true);
  assert.equal(holder(), null);
  assert.equal(kept.draft.content, privateText);
  assert.deepEqual(kept.draft.readingChoice, release.readingChoice);
  assert.equal(kept.version, (await request(draftPath, other)).version);
  assert.equal(Number(kept.version.split(':')[0]), Number(release.ifVersion.split(':')[0]) + 1);
  assert.deepEqual(await desk(other), [{ projectId: id, projectName: article.name,
    writing: 0, chars: privateText.replace(/\s/g, '').length }]);
  assert.deepEqual(await desk(owner), []);
  assert.deepEqual((await request(url)).lines, before.lines);
  assert.equal((await request(pen, owner)).state, 'open');
  await request(route + '/claim', owner, {});
  await request(draftPath, other, release, 409);
  assert.equal((await request(draftPath, owner)).draft, null);
  assert.doesNotMatch(JSON.stringify(await request(route, owner)), /这段私稿|私稿笔名/);
  assert.deepEqual((await request(url)).lines, before.lines);
  await request(route + '/continue', owner, { content: '' });
  await request(route + '/claim', other, {});
  await request(draftPath, other, release, 409);
  assert.equal(holder(), stillHolding, '旧请求不能让出下一轮的笔');
  assert.equal((await request(draftPath, other)).draft.content, privateText);
  assert.equal(db.prepare('SELECT count(*) FROM public_reading_line_grants').pluck().get(), 1);
  db.exec('ROLLBACK TO handoff; RELEASE handoff');
  await request(route + '/continue', other, { content: '' });
  assert.equal((await request(launch, other, { ...trial, content: '不覆盖。' }, 409)).code, 'KEEP_DRAFT');
  assert.equal(holder(), null, '原稿有冲突时不占笔');
  await request(launch, other, { ...trial, content: '' });
  assert.equal((await request(route + '/draft', other)).draft.content, trial.content);
  const publish = route + '/continue';
  const share = { content: '经同意的第二笔。', requestId: 'a'.repeat(32),
    publicReading: { approve: true, byline: '笔名' } };
  for (const bad of [null, { approve: 'true' }, { approve: true, byline: '名\n字' },
    { approve: true, byline: '甲'.repeat(25) }, { approve: true, byline: [] }]) {
    await request(publish, other, { ...share, publicReading: bad }, 400);
  }
  const saved = await request(route + '/draft', other);
  assert.equal(saved.draft.content, trial.content);
  const noShare = await request(route + '/draft', other, { content: trial.content, readingChoice: { approve: false },
    ifVersion: saved.version });
  assert.deepEqual(noShare.draft.readingChoice, { approve: false });
  assert.notEqual(noShare.version, saved.version);
  await request(route + '/draft', other, { content: trial.content, readingChoice: { approve: 'true' } }, 400);
  await request(publish, other, { ...share, ifVersion: saved.version }, 409);
  await request(route + '/draft', other, { content: trial.content });
  assert.deepEqual((await request(route + '/draft', other)).draft.readingChoice, { approve: false }, '旧端同步不重置公开偏好');
  assert.equal(db.prepare('SELECT count(*) FROM public_reading_line_grants').pluck().get(), 1, '偏好和草稿都不是授权');
  db.exec('SAVEPOINT allowed');
  await request(publish, other, share);
  await request(publish, other, share);
  const fresh = await request(url + '?trial=1');
  assert.deepEqual(fresh.lines.map(x => [x.byline, x.content]), [['WF 流浪小说', article.opening], ['笔名', share.content]]);
  assert.equal(fresh.featured && fresh.spotlight && fresh.available, true);
  assert.notEqual(trial.version, fresh.trialVersion);
  assert.equal((await request(launch, owner, trial, 409)).code, 'READ_AGAIN');
  assert.equal((await request('public/spotlight')).story.id, id);
  await request(route + '/claim', other, {});
  await request(publish, other, { content: '第三笔只在站内。', publicReading: { approve: false } });
  await request(route + '/claim', other, {});
  await request(publish, other, { content: '第四笔允许公开。', publicReading: { approve: true } });
  assert.deepEqual((await permission(other)).allowed, [2,4]);
  assert.deepEqual((await request(url)).lines, before.lines, '后续同意不能代替此前同作者的不同意');
  assert.equal((await sign(other, '笔名')).published, true);
  assert.equal((await request(url)).lines.length, 4);
  const grants = await permission(other);
  assert.deepEqual(grants.revocable.map(line => line.seq), [2, 3, 4]);
  const onlyMiddle = { approve: false, lineId: grants.revocable[1].id };
  await request(route + '/public-reading', owner, onlyMiddle, 403);
  await request(route + '/public-reading', other, { ...onlyMiddle, lineId: null }, 400);
  await request(route + '/public-reading', other, { ...onlyMiddle, approve: true, version: grants.version, byline: '笔名' }, 400);
  assert.equal((await request(url)).lines.length, 4);
  const reduced = await request(route + '/public-reading', other, onlyMiddle);
  assert.deepEqual(reduced.allowed, [2, 4]);
  assert.deepEqual((await request(url)).lines, before.lines, '只撤一笔也要撤下全文');
  assert.equal((await permission(owner)).retainedByline, 'WF 流浪小说');
  assert.equal((await sign(other, '笔名')).published, true);
  await revoke(other);
  await request(publish, other, share);
  assert.deepEqual((await request(url)).lines, before.lines, '重放提交不得恢复作者撤回的许可');
  db.exec('ROLLBACK TO allowed; RELEASE allowed');
  await request(publish, other, { content: '隐去第二笔。', publicReading: { approve: false } });
  assert.equal((await request(url + '?trial=1')).trialVersion, undefined);
  await request(pen, other, null, 404);
  assert.equal((await request(launch, other, trial, 409)).code, 'READ_AGAIN');
  assert.equal(holder(), null, '旁人已接笔后不能凭旧开篇占笔');
  await request(route + '/claim', owner, {});
  await request(route + '/continue', owner, { content: '隐去同一作者的第三笔。' });
  runMigrations(db);
  assert.deepEqual((await permission(owner)).allowed, [1], '重启不能替原作者签署未授权后续');
  assert.equal((await permission(owner)).agreed, 0);
  assert.equal((await permission(other)).retainedByline, undefined);
  assert.equal((await sign(other, '暂未公开的笔名')).openingOnly, true);
  const onlyFirst = async () => {
    const page = await request(url + '?next=1');
    const feed = await request('public/stories?activity=1');
    assert.deepEqual(feed.stories[0].latest, { seq: 1, byline: 'WF 流浪小说', createdAt: before.lines[0].createdAt });
    assert.doesNotMatch(JSON.stringify(feed), /隐去|暂未公开|不公开的评论|another_writer|issue_author/);
    assert.equal(page.openingOnly, true);
    assert.equal(page.nextId, null);
    assert.deepEqual(page.lines, before.lines);
    for (const path of ['public/stories', 'public/stories?featured=1', 'public/stories?filter=open',
      'public/spotlight', 'public/encounter', 'public/encounter?filter=open']) {
      const result = await request(path);
      const post = result.story || result.stories[0];
      assert.equal(post.openingOnly, true, path);
      assert.equal(post.excerpt, article.opening);
      if (result.stories) {
        assert.equal(result.stories.length, 1);
        assert.deepEqual(post.bylines, ['WF 流浪小说']);
        assert.equal(post.lineCount, 1);
        assert.equal(post.authorCount, 1);
      }
      assert.doesNotMatch(JSON.stringify(result), /隐去|暂未公开|不公开的评论|another_writer|issue_author/);
    }
    assert.deepEqual((await request('public/stories?q=暂未公开')).stories, []);
    assert.equal((await request('public/encounter?q=暂未公开')).story, null);
  };
  await onlyFirst();
  await revoke(other);
  await onlyFirst();
  await request('admin/featured/' + id, owner, { featured: false });
  assert.equal((await request('public/spotlight')).story, null);
  assert.equal((await request(url)).openingOnly, true);
  await request('admin/featured/' + id, owner, { featured: true, photo: 'cape' });
  assert.equal((await request('public/spotlight')).story.photo, 'cape');
  assert.equal((await sign(owner, 'WF 流浪小说')).published, false);
  await onlyFirst();
  assert.equal((await sign(other, '新作者')).published, true);
  assert.equal((await request(url)).lines.length, 3);
  assert.equal((await request(url)).featured, false, '全票通过不会自动精选新全文');
  await revoke(other);
  await onlyFirst();
  await revoke(owner);
  runMigrations(db);
  assert.equal(original(), false);
  assert.equal((await request('public/spotlight')).story, null);
  assert.deepEqual((await request('public/stories')).stories, []);
  await request(url, null, null, 404);
  assert.equal((await request(route, other)).project.continuations.length, 3);
  assert.equal((await request(route, other)).project.isPinned, true);
  assert.equal(db.pragma('foreign_key_check').length, 0);
});
