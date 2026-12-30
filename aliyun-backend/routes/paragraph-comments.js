const { v4: uuidv4, v5: uuidv5 } = require('uuid');
const { moderationReason } = require('./admin-content');
const {
  checkMaxLength,
  compactTextPreview,
  fail,
  MAX_CONTINUATION_REVIEW_LENGTH,
  MAX_CONTINUATION_REVIEWS,
  nowIso,
} = require('../wf-shared');

const MAX_COMMENT_REPLY_DEPTH = 20;

function registerParagraphCommentsRoutes(app, { db, requireAuth, requireAdmin, communityWriteLimiter, notifyUser, writeAudit }) {
  const writeLimit = communityWriteLimiter || ((_req, _res, next) => next());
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
    COALESCE(u.username, '已删除用户') AS authorName, u.role AS authorRole, c.content, c.created_at AS createdAt
    FROM (${sources}) c LEFT JOIN users u ON u.id = c.author_id
    WHERE c.source = 1 OR c.content <> '' OR ${reviewHasReplies}
    ORDER BY c.created_at, c.source, c.pos`);
  const countComments = db.prepare('SELECT COUNT(*) AS c FROM paragraph_comments WHERE continuation_id = ?');
  const lookup = db.prepare(`SELECT id, parentId, author_id, content, source FROM (${sources}) WHERE id = @id`);
  const insert = db.prepare(`INSERT INTO paragraph_comments
    (id, continuation_id, author_id, parent_comment_id, parent_review_id, content, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);

  const existingComment = db.prepare(`SELECT author_id, content, COALESCE(parent_comment_id, parent_review_id) AS parentId
    FROM paragraph_comments WHERE id = ? AND continuation_id = ?`);
  const moderated = db.prepare("SELECT 1 FROM audit_logs WHERE action='remove_comment' AND target_id=? LIMIT 1");
  const saveComment = db.transaction((projectId, continuationId, user, content, parentId, requestId) => {
    const line = paragraph.get(projectId, continuationId);
    if (!line) return { ok: false, code: 404, error: '正文段落不存在' };
    // A lost response and a retry must not insert a second row or notify the recipient twice.
    const id = requestId
      ? uuidv5(JSON.stringify(['wf-comment', user.id, projectId, continuationId, requestId]), uuidv5.URL)
      : uuidv4();
    if (requestId) {
      const prior = existingComment.get(id, line.id);
      if (prior) {
        if (prior.author_id === user.id && prior.content === content && prior.parentId === parentId) return { ok: true, id };
        return { ok: false, code: 409, error: '本次评论已处理，请核对评论区后再发布' };
      }
      // A retry after moderation must not recreate a deleted leaf.
      if (moderated.get(id)) return { ok: false, code: 409, error: '本次评论已被管理员移除' };
    }
    if (Number(countComments.get(line.id).c || 0) >= MAX_CONTINUATION_REVIEWS) {
      return { ok: false, code: 409, error: `单段最多保存 ${MAX_CONTINUATION_REVIEWS} 条评论` };
    }
    const parent = parentId == null ? null : lookup.get({ project: line.project_id, paragraph: line.id, id: parentId });
    if (parentId != null && !parent?.content) {
      return { ok: false, code: 404, error: '段落内未找到要回复的评论' };
    }
    if (parent) {
      let depth = 1;
      let cursor = parent.parentId;
      while (cursor && depth <= MAX_COMMENT_REPLY_DEPTH) {
        const ancestor = lookup.get({ project: line.project_id, paragraph: line.id, id: cursor });
        if (!ancestor) break;
        depth += 1;
        cursor = ancestor.parentId;
      }
      if (depth > MAX_COMMENT_REPLY_DEPTH) {
        return { ok: false, code: 400, error: '评论回复层级过深，请在更早楼层下回复' };
      }
    }

    insert.run(id, line.id, user.id, parent?.source === 1 ? parent.id : null,
      parent?.source === 0 ? parent.id : null, content, nowIso());
    const recipient = parent ? parent.author_id : line.author_id;
    if (recipient && recipient !== user.id) {
      notifyUser(recipient, user.id,
        `${user.username} 在《${line.name}》第 ${line.seq} 段${parent ? '回复了你的评论' : '发表了评论'}：${compactTextPreview(content, 80)}`,
        { kind: 'comments', title: parent ? '段落评论有新回复' : '段落有新评论', projectId: line.project_id, action: 'comments', targetId: line.id, commentId: id });
    }
    return { ok: true, id };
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
    WHERE kind='review' AND action='reviews' AND project_id=? AND target_id=? AND from_admin_id IS ?`);
  // Prefer the exact notice. Only old rows without an id need the excerpt fallback.
  const redactCommentScoped = db.prepare(`UPDATE messages SET content='这条段落评论已撤回。'
    WHERE id = (
      SELECT id FROM messages
      WHERE kind='comments' AND action='comments' AND project_id=@project AND target_id=@paragraph
        AND from_admin_id IS @author AND (@recipient IS NULL OR user_id=@recipient)
        AND (comment_id=@id OR (comment_id IS NULL AND substr(CAST(content AS BLOB), -length(@ending))=@ending))
      ORDER BY (comment_id IS NOT NULL) DESC, created_at DESC, rowid DESC
      LIMIT 1
    )`);
  const withdraw = db.transaction((project, paragraphId, id, userId, moderation = null) => {
    const line = paragraph.get(project, paragraphId);
    if (!line) return { ok: false, code: 404, error: '正文段落不存在' };
    const key = { project, paragraph: paragraphId, id };
    let item = lookup.get(key);
    if (!item?.content) return { ok: false, code: 404, error: '评论不存在或已撤回' };
    if (moderation) {
      const { source, reason } = moderation;
      if (source !== (item.source === 0 ? 'review' : 'comment')) {
        return { ok: false, code: 409, error: '评论来源不符，请刷新后核对' };
      }
      writeAudit(userId, 'remove_comment', source, id, {
        projectId: project, continuationId: paragraphId, authorId: item.author_id, reason,
      });
      if (item.author_id && item.author_id !== userId) {
        notifyUser(item.author_id, userId,
          `管理员移除了你在《${line.name}》第 ${line.seq} 段的评论。理由为「${reason}」。如有异议，可前往「反馈与申诉」。`,
          { kind: 'system', title: '评论已被管理员移除', projectId: project, action: 'comments', targetId: paragraphId });
      }
    } else if (item.author_id !== userId) {
      return { ok: false, code: 403, error: '只能删除自己发表的评论' };
    }
    if (item.source === 0) {
      redactReview.run(project, id, item.author_id);
    } else {
      const parent = item.parentId ? lookup.get({ ...key, id: item.parentId }) : null;
      const recipient = parent ? parent.author_id : line.author_id;
      redactCommentScoped.run({
        id, project,
        paragraph: paragraphId,
        author: item.author_id,
        recipient: recipient || null,
        ending: Buffer.from(`${item.parentId ? '回复了你的评论' : '发表了评论'}：${compactTextPreview(item.content, 80)}`),
      });
    }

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
    return { ok: true };
  });

  app.delete(`${path}/:commentId`, requireAuth, writeLimit, (req, res) => {
    const { id, continuationId, commentId } = req.params;
    const result = withdraw.immediate(id, continuationId, commentId, req.user.id);
    if (!result.ok) return fail(res, result.code, result.error);
    return res.json({ ok: true });
  });

  // Keep the author's DELETE scoped to their own comment. Staff must use
  // a separate route so removal always has a reason, audit and notification.
  app.post('/wf/api/admin/comments/:id/remove', requireAdmin, writeLimit, (req, res) => {
    const reason = moderationReason(req, res);
    if (!reason) return;
    const { projectId, continuationId, source } = req.body;
    if (typeof projectId !== 'string' || typeof continuationId !== 'string' ||
        !['review', 'comment'].includes(source)) return fail(res, 400, '请核对评论所属作品、段落和来源');
    const result = withdraw.immediate(projectId, continuationId, req.params.id, req.user.id, { source, reason });
    if (!result.ok) return fail(res, result.code, result.error);
    return res.json({ ok: true });
  });

  app.get(path, requireAuth, (req, res) => {
    const { id, continuationId } = req.params;
    const line = paragraph.get(id, continuationId);
    if (!line) return fail(res, 404, '正文段落不存在');
    return res.json({ continuationSeq: line.seq, comments: comments.all({ project: id, paragraph: continuationId }).map(({authorRole,...row}) => ({
      ...row, ...(authorRole === 'admin' ? { authorIsAdmin: true } : {}), deleted: row.content === '', canDelete: row.content !== '' && row.authorId === req.user.id,
    })) });
  });

  app.post(path, requireAuth, writeLimit, (req, res) => {
    const { id, continuationId } = req.params;
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content) return fail(res, 400, '评论内容不能为空');
    if (checkMaxLength(res, content, MAX_CONTINUATION_REVIEW_LENGTH, '评论内容')) return;
    const rawParentId = req.body?.parentId;
    if (rawParentId != null && (typeof rawParentId !== 'string' || !rawParentId.trim())) {
      return fail(res, 400, '回复目标无效');
    }
    const parentId = rawParentId == null ? null : rawParentId.trim();
    const requestId = req.body?.requestId;
    if (requestId != null && (typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId))) {
      return fail(res, 400, '评论请求标识无效');
    }
    const result = saveComment.immediate(id, continuationId, req.user, content, parentId, requestId);
    if (!result.ok) return fail(res, result.code, result.error);
    return res.json({ ok: true, id: result.id });
  });
}

module.exports = { registerParagraphCommentsRoutes };
