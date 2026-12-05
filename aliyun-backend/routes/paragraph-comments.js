const { v4: uuidv4 } = require('uuid');
const { checkMaxLength, compactTextPreview, fail, MAX_CONTINUATION_REVIEW_LENGTH, nowIso } = require('../wf-shared');

function registerParagraphCommentsRoutes(app, { db, requireAuth, notifyUser }) {
  const path = '/wf/api/projects/:id/continuations/:continuationId/comments';
  const paragraph = db.prepare(`SELECT c.id, c.project_id, c.author_id, c.seq, p.name
    FROM continuations c JOIN projects p ON p.id = c.project_id WHERE c.project_id = ? AND c.id = ?`);
  // Legacy reviews are read directly, not copied. rowid breaks ties within each
  // source in insertion order, so replies posted in the same second follow parents.
  const sources = `SELECT id, author_id, content, created_at, NULL AS parentId, 0 AS source, rowid AS pos
    FROM continuation_reviews WHERE project_id = @project AND continuation_id = @paragraph
    UNION ALL
    SELECT id, author_id, content, created_at, COALESCE(parent_comment_id, parent_review_id), 1, rowid
    FROM paragraph_comments WHERE continuation_id = @paragraph`;
  const reviewHasReplies = `EXISTS (SELECT 1 FROM paragraph_comments
    WHERE continuation_id = @paragraph AND parent_review_id = c.id)`;
  const comments = db.prepare(`SELECT c.id, c.parentId, c.author_id AS authorId,
    COALESCE(u.username, '已删除用户') AS authorName, c.content, c.created_at AS createdAt
    FROM (${sources}) c LEFT JOIN users u ON u.id = c.author_id
    WHERE c.source = 1 OR c.content <> '' OR ${reviewHasReplies}
    ORDER BY c.created_at, c.source, c.pos`);
  const lookup = db.prepare(`SELECT id, parentId, author_id, content, source FROM (${sources}) WHERE id = @id`);
  const insert = db.prepare(`INSERT INTO paragraph_comments
    (id, continuation_id, author_id, parent_comment_id, parent_review_id, content, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);

  const saveComment = db.transaction((line, user, content, parentId) => {
    const parent = parentId == null ? null : lookup.get({ project: line.project_id, paragraph: line.id, id: parentId });
    if (parentId != null && !parent?.content) return null;
    const id = uuidv4();
    insert.run(id, line.id, user.id, parent?.source === 1 ? parent.id : null,
      parent?.source === 0 ? parent.id : null, content, nowIso());
    const recipient = parent ? parent.author_id : line.author_id;
    if (recipient && recipient !== user.id) {
      notifyUser(recipient, user.id,
        `${user.username} 在《${line.name}》第 ${line.seq} 段${parent ? '回复了你的评论' : '发表了评论'}：${compactTextPreview(content, 80)}`,
        { kind: 'comments', title: parent ? '段落评论有新回复' : '段落有新评论', projectId: line.project_id, action: 'comments', targetId: line.id });
    }
    return id;
  });

  // Children use different foreign keys for legacy reviews and new comments.
  // Never delete a revision-linked review: its ON DELETE CASCADE would erase history.
  const persistence = ['continuation_reviews', 'paragraph_comments'].map((table, source) => ({
    children: db.prepare(`SELECT 1 FROM paragraph_comments WHERE continuation_id=? AND ${source ? 'parent_comment_id' : 'parent_review_id'}=? LIMIT 1`),
    blank: db.prepare(`UPDATE ${table} SET content='' WHERE continuation_id=? AND id=?`),
    drop: db.prepare(`DELETE FROM ${table} WHERE continuation_id=? AND id=?`),
  }));
  const linked = db.prepare('SELECT 1 FROM continuation_revision_reviews WHERE review_id=? LIMIT 1');
  const redactReview = db.prepare(`UPDATE messages SET content='这条评审已撤回。'
    WHERE kind='review' AND action='reviews' AND project_id=? AND target_id=? AND from_admin_id=?`);
  // Historical comment notifications target the paragraph, not the comment. Match the
  // literal excerpt, even after the project or author has been renamed.
  const redactComment = db.prepare(`UPDATE messages SET content='这条段落评论已撤回。'
    WHERE kind='comments' AND action='comments' AND project_id=@project AND target_id=@paragraph
      AND from_admin_id=@author AND substr(CAST(content AS BLOB), -length(@ending))=@ending`);
  const withdraw = db.transaction((project, paragraphId, id, userId) => {
    const key = { project, paragraph: paragraphId, id };
    let item = lookup.get(key);
    if (!item?.content) return 404;
    if (item.author_id !== userId) return 403;
    if (item.source === 0) redactReview.run(project, id, userId);
    else redactComment.run({ project, paragraph: paragraphId, author: userId,
      ending: Buffer.from(`${item.parentId ? '回复了你的评论' : '发表了评论'}：${compactTextPreview(item.content, 80)}`) });

    // Prune empty ancestors only after their final child goes away.
    while (item) {
      const store = persistence[item.source];
      if (store.children.get(paragraphId, item.id) || (item.source === 0 && linked.get(item.id))) {
        if (item.content) store.blank.run(paragraphId, item.id);
        break;
      }
      store.drop.run(paragraphId, item.id);
      item = item.parentId && lookup.get({ ...key, id: item.parentId });
      if (item?.content) break;
    }
    return 200;
  });

  function withdrawComment(res, project, paragraphId, id, userId) {
    const status = withdraw.immediate(project, paragraphId, id, userId);
    if (status === 404) return fail(res, status, '评论不存在或已撤回');
    if (status === 403) return fail(res, status, '只能删除自己发表的评论');
    return res.json({ ok: true });
  }

  app.delete(`${path}/:commentId`, requireAuth, (req, res) => {
    const { id, continuationId, commentId } = req.params;
    if (!paragraph.get(id, continuationId)) return fail(res, 404, '正文段落不存在');
    return withdrawComment(res, id, continuationId, commentId, req.user.id);
  });

  app.get(path, requireAuth, (req, res) => {
    const { id, continuationId } = req.params;
    if (!paragraph.get(id, continuationId)) return fail(res, 404, '正文段落不存在');
    return res.json({ comments: comments.all({ project: id, paragraph: continuationId }).map(row => ({
      ...row, deleted: row.content === '', canDelete: row.content !== '' && row.authorId === req.user.id,
    })) });
  });

  app.post(path, requireAuth, (req, res) => {
    const { id, continuationId } = req.params;
    const line = paragraph.get(id, continuationId);
    if (!line) return fail(res, 404, '正文段落不存在');
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content) return fail(res, 400, '评论内容不能为空');
    if (checkMaxLength(res, content, MAX_CONTINUATION_REVIEW_LENGTH, '评论内容')) return;
    const parentId = req.body?.parentId;
    if (parentId != null && (typeof parentId !== 'string' || !parentId.trim())) {
      return fail(res, 400, '回复目标无效');
    }
    const commentId = saveComment.immediate(line, req.user, content, parentId);
    if (!commentId) return fail(res, 404, '段落内未找到要回复的评论');
    return res.json({ id: commentId });
  });
}

module.exports = { registerParagraphCommentsRoutes };
