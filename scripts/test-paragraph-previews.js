const assert = require('node:assert/strict');
const { test } = require('node:test');
const Database = require('better-sqlite3');
const { runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');

test('project detail batches the earliest two displayable roots and their first two direct replies', async () => {
  let reads = 0;
  const db = new Database(':memory:', { verbose(sql) {
    if (/^\s*(?:SELECT|WITH)\b/i.test(sql) && /\b(?:paragraph_comments|continuation_reviews)\b/i.test(sql)) reads++;
  } });
  let server;
  try {
    db.pragma('foreign_keys = ON');
    runMigrations(db);
    const t = '2020-01-01 00:00:00';
    db.prepare("INSERT INTO users (id,username,password_hash,created_at) VALUES ('u','读者','fixture',?)").run(t);
    db.prepare("INSERT INTO sessions VALUES ('reader','u',?,'2999-01-01 00:00:00')").run(t);
    const project = db.prepare('INSERT INTO projects (id,name,creator_id,created_at,updated_at) VALUES (?,?,\'u\',?,?)');
    const paragraph = db.prepare("INSERT INTO continuations (id,project_id,author_id,content,seq,created_at) VALUES (?,?,'u','正文',?,?)");
    for (const pid of ['one', 'two']) project.run(pid, pid, t, t);
    for (const [index, id] of ['busy', 'tie', 'empty', 'deleted'].entries()) paragraph.run(id, 'one', index + 1, t);
    paragraph.run('other', 'two', 1, t);
    const legacy = db.prepare(`INSERT INTO continuation_reviews
      (id,project_id,continuation_id,author_id,category,content,status,created_at,updated_at)
      VALUES (?,'one',?,NULL,'plot',?,'resolved',?,?)`);
    const comment = db.prepare(`INSERT INTO paragraph_comments
      (id,continuation_id,author_id,parent_review_id,parent_comment_id,content,created_at) VALUES (?,?,'u',?,?,?,?)`);
    const long = '🌲'.repeat(80) + '不应泄露后缀';
    legacy.run('old', 'busy', '旧评审', t, t);
    comment.run('root-a', 'busy', null, null, long, t);
    comment.run('root-b', 'busy', null, null, '新主评', t);
    for (let i = 0; i < 50; i++) comment.run(`earlier-${i}`, 'busy', 'old', null, '旧回复', t);
    comment.run('child', 'busy', null, 'earlier-0', long, t);
    comment.run('last', 'busy', null, 'child', '另一层回复', t);
    comment.run('tomb', 'busy', null, null, '', t);
    comment.run('a-first', 'busy', null, 'root-a', long, t);
    comment.run('a-hidden', 'busy', null, 'root-a', '', t);
    comment.run('a-third', 'busy', null, 'root-a', '第三条', '2021-01-01 00:00:00');
    comment.run('a-branch', 'busy', null, 'root-a', '', t);
    comment.run('a-grandchild', 'busy', null, 'a-branch', '不该预览的孙代', t);
    comment.run('b-first', 'busy', null, 'root-b', '乙一', t);
    comment.run('b-second', 'busy', null, 'root-b', '乙二', t);
    comment.run('b-third', 'busy', null, 'root-b', '乙三', t);
    legacy.run('legacy-tomb', 'tie', '', t, t);
    legacy.run('legacy-live', 'tie', '评审正文', t, t);
    comment.run('review-reply', 'tie', 'legacy-live', null, '评审回复', t);
    comment.run('only-tomb', 'deleted', null, null, '', t);
    comment.run('foreign', 'other', null, null, '另一作品私有测试文本', t);

    server = createApp({ db, aiProvider: { name: 'test' } }).listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
    async function get(suffix, { authenticated = true, status = 200 } = {}) {
      reads = 0;
      const res = await fetch(`http://127.0.0.1:${server.address().port}/wf/api/projects${suffix}`, {
        headers: authenticated ? { Cookie: 'wf_sid=reader' } : {},
      });
      assert.equal(res.status, status);
      return res.json();
    }
    await get('/one', { authenticated: false, status: 401 });
    assert.equal(reads, 0);
    await get('/missing', { status: 404 });
    assert.equal(reads, 0);
    const { project: detail } = await get('/one');
    const [busy, tie, empty, deleted] = detail.continuations;
    assert.equal(busy.commentCount, 61, 'count includes replies and legacy reviews but not tombstones');
    assert.equal(reads, 1, 'one scoped comment query for every paragraph in the detail');
    assert.equal(busy.rootCommentCount, 3, 'count displayable roots even when outside preview');
    const fields = row => [row.id, row.content, row.authorName, row.parentId, row.createdAt, row.deleted];
    assert.deepEqual(busy.commentPreview.map(fields), [
      ['old', '旧评审', '已删除用户', null, t, false], ['root-a', '🌲'.repeat(80), '读者', null, t, false],
    ]);
    assert.deepEqual(busy.commentPreview.map(x => [x.replyCount, x.replyPreview.map(fields)]), [
      [50, ['earlier-0','earlier-1'].map(id => [id,'旧回复','读者','old',t,false])],
      [3, [['a-first', '🌲'.repeat(80), '读者', 'root-a', t, false], ['a-branch', '', '读者', 'root-a', t, true]]],
    ]);
    assert.equal(tie.commentCount, 2);
    assert.equal(tie.rootCommentCount, 1);
    assert.deepEqual(tie.commentPreview.map(fields), [
      ['legacy-live', '评审正文', '已删除用户', null, t, false],
    ]);
    assert.deepEqual(tie.commentPreview[0].replyPreview.map(fields), [['review-reply', '评审回复', '读者', 'legacy-live', t, false]]);
    for (const line of [empty, deleted]) assert.deepEqual([line.commentCount, line.rootCommentCount, line.commentPreview], [0, 0, []]);
    assert.doesNotMatch(JSON.stringify(detail), /另一作品私有测试文本|不应泄露后缀|不该预览的孙代|only-tomb|legacy-tomb/);
    const stamp = db.prepare('UPDATE paragraph_comments SET created_at = ? WHERE id = ?');
    stamp.run('2021-01-01 00:00:00', 'earlier-1');
    const changed = (await get('/one')).project.continuations[0];
    assert.deepEqual(changed.commentPreview.map(x => x.id), ['old', 'root-a']);
    db.prepare("UPDATE continuation_reviews SET content='' WHERE id='legacy-live'").run();
    db.prepare("UPDATE paragraph_comments SET content='' WHERE id='root-a'").run();
    const [withBranch, onlyReply] = (await get('/one')).project.continuations;
    assert.deepEqual([withBranch.commentCount, withBranch.rootCommentCount], [60, 3]);
    assert.deepEqual(withBranch.commentPreview[1], { ...busy.commentPreview[1], content: '', deleted: true });
    assert.deepEqual([onlyReply.commentCount, onlyReply.rootCommentCount], [1, 1]);
    assert.deepEqual(onlyReply.commentPreview, [{ ...tie.commentPreview[0], content: '', deleted: true, replyCount: 1 }]);
    db.prepare("UPDATE paragraph_comments SET content='' WHERE id IN ('a-first', 'a-third', 'a-grandchild')").run();
    const afterBranchWithdrawal = (await get('/one')).project.continuations[0];
    assert.deepEqual([afterBranchWithdrawal.commentCount, afterBranchWithdrawal.rootCommentCount], [57, 2]);
    assert.deepEqual(afterBranchWithdrawal.commentPreview.map(x => [x.id, x.replyCount, x.replyPreview.map(r => r.id)]), [
      ['old', 50, ['earlier-0', 'earlier-2']], ['root-b', 3, ['b-first', 'b-second']],
    ]);
    for (const suffix of ['', '?summary=1']) {
      const list = await get(suffix);
      assert.equal(reads, 0, 'list routes do not query paragraph comments');
      assert.doesNotMatch(JSON.stringify(list), /"(?:commentCount|rootCommentCount|commentPreview)"/);
    }
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    db.close();
  }
});
