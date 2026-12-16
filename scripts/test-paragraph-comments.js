const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../aliyun-backend/wf-app');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { MAX_CONTINUATION_REVIEWS, MAX_CONTINUATION_REVIEW_LENGTH } = require('../aliyun-backend/wf-shared');

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-comments-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  let server;
  try {
    // Populate the old schema first; verify real upgrade and repeated startup.
    db.exec(fs.readFileSync(path.join(__dirname, '../aliyun-backend/migrations/001_init.sql'), 'utf8'));
    const t = '2000-01-01 12:00:00';
    for (const user of ['writer', 'alice', 'bob']) {
      db.prepare(`INSERT INTO users (id,username,password_hash,created_at) VALUES (?,?, 'fixture',?)`).run(user, user, t);
      db.prepare(`INSERT INTO sessions VALUES (?, ?, ?, '2999-01-01 00:00:00')`).run(user, user, t);
    }
    const addProject = db.prepare(`INSERT INTO projects (id,name,creator_id,created_at,updated_at) VALUES (?,?,'writer',?,?)`);
    addProject.run('p', 'P', t, t);
    addProject.run('other', 'Other', t, t);
    const addParagraph = db.prepare(`INSERT INTO continuations (id,project_id,author_id,content,seq,created_at) VALUES (?,?,'writer','Body',?,?)`);
    addParagraph.run('c', 'p', 1, t);
    addParagraph.run('sibling', 'p', 2, t);
    addParagraph.run('unrelated', 'other', 1, t);
    const addReview = db.prepare(`INSERT INTO continuation_reviews
      (id,project_id,continuation_id,author_id,category,content,status,created_at,updated_at)
      VALUES (?,'p',?,'alice','plot','Legacy','resolved',?,?)`);
    addReview.run('legacy', 'c', t, t);
    const oldReview = db.prepare(`SELECT * FROM continuation_reviews WHERE id = 'legacy'`).get();
    runMigrations(db);
    runMigrations(db);
    assert.deepEqual(db.prepare(`SELECT * FROM continuation_reviews WHERE id = 'legacy'`).get(), oldReview);
    const app = createApp({ db, corsOrigin: 'http://127.0.0.1', siteRoot: dir, aiProvider: { name: 'test' } });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
    const base = `http://127.0.0.1:${server.address().port}`;
    const endpoint = '/wf/api/projects/p/continuations/c/comments';
    async function request({ url = endpoint, method = 'GET', user = 'alice', body, status = 200 } = {}) {
      const response = await fetch(base + url, { method,
        headers: { ...(user ? { Cookie: `wf_sid=${user}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(response.status, status, `${method} ${url}`);
      return response.json();
    }
    const post = (user, body, extra = {}) => request({ method: 'POST', user, body, ...extra });
    assert.deepEqual((await request()).comments.map(({ id, parentId, content, authorName, createdAt }) =>
      ({ id, parentId, content, authorName, createdAt })),
    [{ id: 'legacy', parentId: null, content: 'Legacy', authorName: 'alice', createdAt: t }]);
    await request({ user: null, status: 401 });
    await post(null, { content: 'guest' }, { status: 401 });
    for (const url of [endpoint.replace('/c/', '/missing/'), endpoint.replace('/p/', '/other/')]) {
      await request({ url, status: 404 });
      await post('alice', { content: 'wrong target' }, { url, status: 404 });
    }
    for (const content of [' ', {}, 'x'.repeat(MAX_CONTINUATION_REVIEW_LENGTH + 1)]) {
      await post('alice', { content }, { status: 400 });
    }
    // Fill the legacy project-wide quota on another paragraph; new comments are independent.
    db.transaction(() => {
      for (let i = 1; i < MAX_CONTINUATION_REVIEWS; i++) addReview.run(`full-${i}`, 'sibling', t, t);
    })();
    const requestId = '1'.repeat(32);
    await post('alice', { content: 'Root', requestId: 'bad' }, { status: 400 });
    const root = (await post('alice', { content: '  Root  ', requestId })).id;
    assert.equal((await post('alice', { content: 'Root', requestId })).id, root);
    await post('alice', { content: 'Edited', requestId }, { status: 409 });
    const child = (await post('bob', { content: 'Child', parentId: root, requestId })).id;
    assert.notEqual(child, root, 'same key from another account is a distinct operation');
    assert.equal((await post('bob', { content: 'Child', parentId: root, requestId })).id, child);
    await post('bob', { content: 'Child', requestId }, { status: 409 });
    const grandchild = (await post('alice', { content: 'Grandchild', parentId: child })).id;
    const legacyReply = (await post('bob', { content: 'Reply to old review', parentId: 'legacy' })).id;
    for (const parentId of ['full-1', 'missing']) await post('bob', { content: 'Wrong parent', parentId }, { status: 404 });
    await post('alice', { content: 'Wrong parent', parentId: child }, { url: endpoint.replace('/c/', '/sibling/'), status: 404 });
    const { comments } = await request();
    assert.deepEqual(comments.map(x => [x.id, x.parentId, x.content]), [
      ['legacy', null, 'Legacy'], [root, null, 'Root'], [child, root, 'Child'],
      [grandchild, child, 'Grandchild'], [legacyReply, 'legacy', 'Reply to old review'],
    ]);
    assert.deepEqual((await request()).comments, comments);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM continuation_reviews').get().n, MAX_CONTINUATION_REVIEWS);
    const notifications = db.prepare(`SELECT user_id, action, target_id FROM messages WHERE project_id='p' ORDER BY rowid`).all();
    assert.deepEqual(notifications.map(x => [x.user_id, x.action, x.target_id]), [
      ['writer', 'comments', 'c'], ['alice', 'comments', 'c'], ['bob', 'comments', 'c'], ['alice', 'comments', 'c'],
    ]);
    const inbox = await request({ user: 'bob', url: '/wf/api/messages' });
    assert.equal(inbox.messages.length, 1);
    assert.equal(inbox.messages[0].commentId, grandchild);
    assert.equal(inbox.messages[0].targetId, 'c');
    assert.equal((await request()).continuationSeq, 1);
    assert.equal(inbox.unreadCount, 1);
    const unreadInbox = await request({ user: 'bob', url: '/wf/api/messages?unread=1' });
    assert.deepEqual(unreadInbox, inbox);
    const endOfInbox = await request({ user: 'bob', url: '/wf/api/messages?limit=1&offset=1' });
    assert.deepEqual(endOfInbox, { messages: [], unreadCount: 1, total: 1 });
    const { kind, kindLabel, action, actionLabel, targetId, projectId } = inbox.messages[0];
    assert.deepEqual([kind, kindLabel, action, actionLabel, targetId, projectId],
      ['comments', '段落评论', 'comments', '查看段落评论', 'c', 'p']);
    // A DB writer bypassing the HTTP checks still cannot link two paragraphs.
    const insertWrongParent = db.prepare(`INSERT INTO paragraph_comments
      (id, continuation_id, parent_review_id, parent_comment_id, content, created_at)
      VALUES ('invalid', 'sibling', ?, ?, 'invalid', ?)`);
    for (const parents of [['legacy', null], [null, root]]) {
      assert.throws(() => insertWrongParent.run(...parents, t), { code: 'SQLITE_CONSTRAINT_FOREIGNKEY' });
    }
    const legacyUrl = '/wf/api/projects/p/collaboration/reviews/legacy';
    for (const [method,url] of [['DELETE',legacyUrl], ['POST',`${legacyUrl}/resolve`]]) {
      assert.equal((await fetch(base + url, {method, headers:{Cookie: `wf_sid=alice`}})).status, 404);
    }
    assert.deepEqual((await request()).comments, comments);
    const remove = (id, user = 'alice', status = 200, url = endpoint) =>
      request({ method: 'DELETE', user, status, url: `${url}/${id}` });
    const leafText = 'withdrawn leaf text\u0000after null';
    const leaf = (await post('alice', { content: leafText })).id;
    // Even the project owner / site admin cannot withdraw another author's comment.
    db.prepare(`UPDATE users SET role='admin' WHERE id='writer'`).run();
    await remove(leaf, 'writer', 403);
    await remove(leaf, null, 401);
    await remove(leaf, 'alice', 404, endpoint.replace('/c/', '/sibling/'));
    await remove(leaf, 'alice', 404, endpoint.replace('/p/', '/other/'));
    const get = async (id, user) => (await request({ user })).comments.find(x => x.id === id);
    for (const [id, author] of [[leaf, 'alice'], ['legacy', 'alice'], [child, 'bob']]) {
      assert.equal((await get(id, author)).canDelete, true);
      assert.equal((await get(id, 'writer')).canDelete, false);
      assert.equal((await get(id, author)).deleted, false);
    }
    await remove(leaf);
    await remove(leaf, 'alice', 404);
    assert.ok(!(await request()).comments.some(x => x.id === leaf));
    assert.equal(db.prepare('SELECT id FROM paragraph_comments WHERE id=?').get(leaf), undefined);
    assert.ok(!JSON.stringify(await request({ url: '/wf/api/messages', user: 'writer' })).includes('withdrawn leaf text'));
    // With descendants, keep the stable parent link but destroy the original text.
    for (const [id, author, survivor, parentId] of [[root, 'alice', child, null], [child, 'bob', grandchild, root], ['legacy', 'alice', legacyReply, null]]) {
      await remove(id, 'writer', 403);
      await remove(id, author);
      const tomb = await get(id, author);
      assert.deepEqual([tomb.content, tomb.deleted, tomb.canDelete, tomb.parentId], ['', true, false, parentId]);
      assert.equal((await get(survivor)).parentId, id);
      await post('writer', { content: 'late reply', parentId: id }, { status: 404 });
      await remove(id, author, 404);
    }
    assert.equal((await get(grandchild)).content, 'Grandchild');
    assert.equal((await get(legacyReply)).content, 'Reply to old review');
    // Replies to a live descendant remain possible. Once the branch is empty,
    // obsolete tombstones must not show as standalone comments.
    const later = (await post('bob', { content: 'later', parentId: grandchild })).id;
    await remove(later, 'bob');
    await remove(grandchild);
    assert.ok(!(await get(root)) && !(await get(child)));
    await remove(legacyReply, 'bob');
    assert.ok(!(await get('legacy')));

    // Identical comments can be withdrawn in any order. A notice targets
    // one row, even when author, recipient, paragraph and timestamp match.
    const sameText = '重复的留言';
    const sameA = (await post('alice', { content: sameText })).id;
    const sameB = (await post('alice', { content: sameText })).id;
    const readNotice = db.prepare('SELECT content FROM messages WHERE comment_id = ?');
    await remove(sameA);
    assert.equal(readNotice.get(sameA).content, '这条段落评论已撤回。');
    assert.ok(readNotice.get(sameB).content.includes(sameText));
    db.prepare('UPDATE messages SET comment_id = NULL WHERE comment_id = ?').run(sameB);
    await remove(sameB);
    assert.ok(!JSON.stringify(await request({ url: '/wf/api/messages', user: 'writer' })).includes(sameText));

    const makeOld = content => {
      const id = require('node:crypto').randomUUID();
      addReview.run(id, 'c', t, t);
      db.prepare('UPDATE continuation_reviews SET content=? WHERE id=?').run(content,id);
      db.prepare(`INSERT INTO messages(id,user_id,from_admin_id,kind,action,project_id,target_id,content,created_at)
        VALUES (?,'writer','alice','review','reviews','p',?,?,?)`).run(id,id,content,t);
      return id;
    };
    const oldLeaf = makeOld('old notification excerpt');
    const oldNotice = (await request({ url:'/wf/api/messages', user:'writer' })).messages.find(m => m.id === oldLeaf);
    assert.deepEqual([oldNotice.action,oldNotice.targetId,oldNotice.commentId], ['comments','c',oldLeaf]);
    await remove(oldLeaf);
    assert.equal(db.prepare('SELECT id FROM continuation_reviews WHERE id=?').get(oldLeaf), undefined);
    assert.ok(!JSON.stringify(await request({ url: '/wf/api/messages', user: 'writer' })).includes('old notification excerpt'));
    // A legacy leaf may still be linked to history. Withdrawal must not cascade that link.
    db.prepare(`INSERT INTO continuation_revisions (id,project_id,continuation_id,before_content,after_content,note,created_at)
      VALUES ('v','p','c','before','after','note',?)`).run(t);
    const id = makeOld('revision-linked excerpt');
    db.prepare(`INSERT INTO continuation_revision_reviews VALUES ('v',?,?)`).run(id, t);
    await remove(id, 'writer', 403);
    await remove(id);
    assert.equal(db.prepare(`SELECT content FROM continuation_reviews WHERE id=?`).get(id).content, '');
    assert.ok(db.prepare(`SELECT 1 FROM continuation_revision_reviews WHERE revision_id='v' AND review_id=?`).get(id));
    assert.ok(!(await get(id)));
    const oldMissing = (await request({ url:'/wf/api/messages', user:'writer' })).messages.find(m => m.id === id);
    assert.deepEqual([oldMissing.action,oldMissing.targetId], ['project','']);
    db.prepare(`DELETE FROM projects WHERE id='p'`).run();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM paragraph_comments').get().n, 0);
    assert.deepEqual(db.pragma('foreign_key_check'), []);
    // The old 200-row cap must not leave an unread badge that cannot be opened.
    const insertNotice = db.prepare(`INSERT INTO messages(id,user_id,content,created_at,is_read)
      VALUES (?,'bob','系统消息','2099-01-01 00:00:00',?)`);
    for (let i = 0; i < 204; i++) insertNotice.run('notice-' + i, Number(i > 0));
    const readPage = query => request({ user: 'bob', url: '/wf/api/messages' + query });
    const firstPage = await readPage('');
    assert.equal(firstPage.messages.length, 200);
    assert(firstPage.messages.every(m => m.isRead));
    const lastPage = await readPage('?offset=200&limit=20');
    assert.equal(lastPage.messages[3].id, 'notice-0');
    const filtered = await readPage('?unread=1');
    assert.equal(filtered.messages[0].id, 'notice-0');
    assert.equal(filtered.total, firstPage.unreadCount);
    assert.equal(lastPage.total, firstPage.total);
    for (const query of ['?limit=201', '?offset=-1', '?offset=abc']) {
      await request({ user: 'bob', url: '/wf/api/messages' + query, status: 400 });
    }
    console.log('paragraph comments test passed');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
