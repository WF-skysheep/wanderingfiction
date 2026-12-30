const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { createApp } = require('../aliyun-backend/wf-app');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-admin-content-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  let server;
  try {
    runMigrations(db);
    const password = randomUUID();
    const hash = bcrypt.hashSync(password, 4);
    for (const username of ['editor', 'writer', 'reader']) {
      db.prepare(`INSERT INTO users (id,username,password_hash,role,created_at) VALUES (?,?,?,?,datetime('now'))`)
        .run(username, username, hash, username === 'editor' ? 'admin' : 'user');
    }
    db.exec(`
      INSERT INTO projects(id,name,creator_id,created_at,updated_at) VALUES
        ('p','雨声','writer','2025','2025'), ('other','Sunrise','reader','2025','2025');
      INSERT INTO continuations(id,project_id,author_id,content,seq,created_at) VALUES
        ('line','p','writer','旧正文',1,'2025'), ('second','p','reader','下一笔',2,'2025'),
        ('different','other','reader','遥远',1,'2025');
      INSERT INTO writing_drafts (id,owner_id,draft_type,project_id,content,created_at,updated_at)
        VALUES ('draft','writer','continuation','p','仅自己可见','2025','2025');
      INSERT INTO continuation_reviews(id,project_id,continuation_id,author_id,category,content,created_at,updated_at)
        VALUES ('old','p','line','reader','plot','旧评审','2025','2025'),
        ('elsewhere','other','different','writer','style','另一篇的评审','2025','2025');
      INSERT INTO messages(id,user_id,from_admin_id,kind,action,project_id,target_id,content,created_at)
        VALUES ('old-msg','writer','reader','review','reviews','p','old','旧评审','2025');
      INSERT INTO public_reading_consents VALUES ('p','writer','甲','2025'),('p','reader','乙','2025');
      INSERT INTO public_reading_line_grants VALUES ('line','p','writer','2025'), ('second','p','reader','2025');
      INSERT INTO public_reading_features(project_id,selected_by,selected_at) VALUES ('p','editor','2025');
      INSERT INTO editorial_picks VALUES ('opening','2025-04-07','p',1,'version');
    `);
    const app = createApp({ db, siteRoot: dir, requireEmailBinding: false, aiProvider: { name: 'test' } });
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
    const base = 'http://127.0.0.1:' + server.address().port + '/wf/api';
    const cookies = new Map();
    for (const username of ['editor', 'writer', 'reader']) {
      const r = await fetch(base + '/auth/login', {
        method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ username, password }),
      });
      assert.equal(r.status, 200);
      cookies.set(username, r.headers.get('set-cookie').split(';')[0]);
    }
    async function request(url, body, status = 200, user = 'editor', method = body ? 'POST' : 'GET') {
      const r = await fetch(base + url, {
        method, headers: { ...(user ? { Cookie: cookies.get(user) } : {}), 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(r.status, status, method + ' ' + url + ' as ' + user);
      return r.json();
    }

    const comments = '/admin/comments';
    const lines = '/admin/projects/p/lines';
    const revise = lines + '/line/revise';
    const paragraph = '/projects/p/continuations/line';
    const thread = paragraph + '/comments';
    const edit = { baseRevisionCount: 0, reason: '修正明显笔误', content: '新正文' };
    const remove = id => comments + '/' + id + '/remove';
    const decision = { projectId: 'p', continuationId: 'line', reason: '重复发言', source: 'comment' };
    const legacy = { ...decision, source: 'review' };
    for (const [url, body] of [[comments], [lines], [revise, edit], [remove('old'), legacy]]) {
      await request(url, body, 401, null);
      await request(url, body, 403, 'reader');
    }
    // No back door through the normal author's route, even using an admin cookie.
    await request(paragraph + '/revisions', { ...edit, note: edit.reason, adminMode: true }, 403);
    await request(thread + '/old', null, 403, 'editor', 'DELETE');
    await request(comments + '?limit=0', null, 400);
    await request(lines + '?offset=-1', null, 400);
    await request('/admin/projects/missing/lines', null, 404);
    const first = await request(lines + '?limit=1');
    assert.equal(first.hasMore, true);
    assert.equal(first.lines[0].revisionCount, 0);
    assert.equal(first.lines[0].authorName, 'writer');
    const second = await request(lines + '?limit=1&offset=1');
    assert.equal(second.hasMore, false);
    assert.equal(second.lines[0].id, 'second');
    assert.equal((await request(lines + '?q=READER')).lines[0].id, 'second');
    assert.equal((await request(lines + '?q=仅自己可见')).lines.length, 0);
    assert.equal((await request(lines + '?q=遥远')).lines.length, 0);

    const roots = await request(comments + '?q=评审&limit=1');
    const older = await request(comments + '?q=评审&limit=1&offset=1');
    assert.equal(roots.hasMore, true);
    assert.equal(older.hasMore, false);
    assert.deepEqual([roots.comments[0].id, older.comments[0].id].sort(), ['elsewhere', 'old']);
    assert.equal((await request(comments + '?q=Sunrise')).comments[0].id, 'elsewhere');
    assert.equal((await request(comments + '?q=Reader&projectId=p')).comments[0].source, 'review');
    const post = body => request(thread, body, 200, 'reader');
    const parent = (await post({ content: '重复发言一' })).id;
    const child = (await request(thread, { parentId: parent, content: '回复' }, 200, 'writer')).id;
    const body = { content: '重复发言二', requestId: '0'.repeat(32) };
    const leaf = (await post(body)).id;
    await request(remove(parent), { ...decision, reason: '  ' }, 400);
    await request(remove(parent), { ...decision, reason: '\u200b' }, 400);
    await request(remove(parent), { ...decision, continuationId: 'second' }, 404);
    await request(remove(parent), legacy, 409);
    assert.equal((await request(comments + '?q=雨声')).comments.length, 4);
    await request(remove(parent), decision);
    await request(remove(parent), decision, 404);
    const tree = (await request(thread)).comments;
    assert.equal(tree.find(c => c.id === parent).deleted, true);
    assert.equal(tree.find(c => c.id === child).parentId, parent);
    assert.deepEqual((await request(comments + '?q=重复发言')).comments.map(c => c.id), [leaf]);
    const notice = db.prepare('SELECT content FROM messages WHERE comment_id = ?');
    assert.equal(notice.get(parent).content, '这条段落评论已撤回。');
    assert.equal(notice.get(leaf).content.includes(body.content), true);
    await request(remove(leaf), decision);
    await request(thread, body, 409, 'reader');
    assert.equal((await request(comments + '?q=重复发言')).comments.length, 0);
    const inbox = await request('/messages', null, 200, 'reader');
    assert.equal(inbox.messages.filter(m => m.title === '评论已被管理员移除' && m.content.includes(decision.reason)).length, 2);

    // Deleted accounts have NULL foreign keys. Their notices still need redaction.
    db.exec(`
      INSERT INTO paragraph_comments(id,continuation_id,content,created_at)
        VALUES ('orphan','line','已注销用户的评论','2025');
      INSERT INTO messages(id,user_id,kind,action,project_id,target_id,comment_id,content,created_at)
        VALUES ('orphan-msg','writer','comments','comments','p','line','orphan','已注销用户的评论','2025');
    `);
    await request(remove('orphan'), decision);
    assert.equal(notice.get('orphan').content, '这条段落评论已撤回。');

    const count = table => db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n;
    assert.equal(count('public_reading_stories'), 1);
    await request(revise, { ...edit, reason:'' }, 400);
    await request(revise, { ...edit, reason: 'x'.repeat(501) }, 400);
    await request(revise, { ...edit, content: 'x'.repeat(12001) }, 400);
    await request(revise, { ...edit, content: '旧正文' }, 409);
    await request(revise, { ...edit, baseRevisionCount: -1 }, 400);
    await request(revise.replace('/p/', '/other/'), edit, 404);
    const result = await request(revise, edit);
    assert.equal(result.revisionCount, 1);
    await request(revise, { ...edit, content: '过时版本' }, 409);
    const changed = (await request(lines)).lines[0];
    assert.deepEqual([changed.content, changed.authorId, changed.revisionCount], [edit.content, 'writer', 1]);
    assert.equal(db.prepare('SELECT effective_chars FROM continuations WHERE id=?').get('line').effective_chars, 3);
    assert.equal(count('writing_drafts'), 1);
    for (const table of ['public_reading_stories','public_reading_line_grants','public_reading_features','editorial_picks']) {
      assert.equal(count(table), 0, table);
    }
    const versions = await request(paragraph + '/revisions/' + result.revisionId, null, 200, 'writer');
    const { beforeContent, afterContent, editorId, note } = versions.revision;
    assert.deepEqual([beforeContent, afterContent, editorId, note], ['旧正文', edit.content, 'editor', edit.reason]);
    const revisions = (await request('/messages', null, 200, 'writer')).messages.filter(m => m.action === 'revisions');
    assert.equal(revisions.length, 1);
    assert.equal(revisions[0].targetId, 'line');
    assert.equal(revisions[0].content.includes(edit.reason), true);

    db.prepare("INSERT INTO continuation_revision_reviews VALUES (?, 'old', '2025')").run(result.revisionId);
    await request(remove('old'), legacy);
    assert.equal(count('continuation_revision_reviews'), 1);
    assert.equal(db.prepare("SELECT content FROM continuation_reviews WHERE id='old'").get().content, '');
    assert.equal(db.prepare("SELECT content FROM messages WHERE id='old-msg'").get().content, '这条评审已撤回。');
    const logs = db.prepare(`SELECT * FROM audit_logs WHERE action IN ('remove_comment', 'revise_continuation')`).all();
    assert.equal(logs.length, 5);
    for (const row of logs) {
      assert.equal(row.admin_id, 'editor');
      assert.equal(JSON.parse(row.details).reason, row.action === 'remove_comment' ? decision.reason : edit.reason);
      assert(!row.details.includes('旧正文') && !row.details.includes(body.content));
    }
    db.exec("UPDATE users SET role='user' WHERE id='editor'");
    await request(comments, null, 403);
    await request(revise, edit, 403);
    assert.deepEqual(db.pragma('foreign_key_check'), []);
    console.log('Admin comments and revisions passed.');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
