const {
  checkMaxEffectiveLength,
  fail,
  MAX_CONTINUATION_LENGTH,
  MAX_CONTINUATION_REVISION_NOTE_LENGTH,
  parseInteger,
} = require('../wf-shared');

function moderationReason(req, res) {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().replace(/\r\n?/g, '\n') : '';
  if (!/[^\s\p{Cf}]/u.test(reason) || /[\p{Cc}\p{Cs}]/u.test(reason.replace(/[\n\t]/g, '')) ||
      reason.length > MAX_CONTINUATION_REVISION_NOTE_LENGTH) {
    fail(res, 400, `请填写 1 至 ${MAX_CONTINUATION_REVISION_NOTE_LENGTH} 字的处理理由`);
    return null;
  }
  return reason;
}

function page(req, res) {
  const limit = parseInteger(req.query.limit ?? 20);
  const offset = parseInteger(req.query.offset ?? 0);
  const q = req.query.q ?? '';
  if (limit === null || limit < 1 || limit > 100 || offset === null || offset < 0 ||
      typeof q !== 'string' || q.length > 200) {
    fail(res, 400, '请检查分页参数和搜索内容');
    return null;
  }
  return { q: q.trim(), take: limit + 1, offset };
}

function registerAdminContent(app, { db, requireAdmin, writingWriteLimiter, reviseContinuationTx }) {
  // The two sources share one stable page order. Omit empty placeholders left
  // in a thread after withdrawal. Do not return any private writing drafts.
  const comments = db.prepare(`SELECT m.id, m.source, p.id AS projectId, p.name AS projectName,
      c.id AS continuationId, c.seq, m.author_id AS authorId,
      COALESCE(u.username, '已删除用户') AS authorName, m.parentId, m.content, m.created_at AS createdAt
    FROM (
      SELECT 'comment' AS source, id, continuation_id, author_id, content, created_at,
        COALESCE(parent_comment_id, parent_review_id) AS parentId, rowid AS pos
        FROM paragraph_comments WHERE content <> ''
      UNION ALL
      SELECT 'review', id, continuation_id, author_id, content, created_at, NULL, rowid
        FROM continuation_reviews WHERE content <> ''
    ) m
    JOIN continuations c ON c.id = m.continuation_id
    JOIN projects p ON p.id = c.project_id
    LEFT JOIN users u ON u.id = m.author_id
    WHERE (@project = '' OR p.id = @project)
      AND (@q = '' OR instr(lower(p.name),lower(@q)) OR instr(lower(u.username),lower(@q))
           OR instr(lower(m.content),lower(@q)))
    ORDER BY m.created_at DESC, m.source, m.pos DESC
    LIMIT @take OFFSET @offset`);
  app.get('/wf/api/admin/comments', requireAdmin, (req, res) => {
    const params = page(req, res);
    if (!params) return;
    const project = req.query.projectId ?? '';
    if (typeof project !== 'string') return fail(res, 400, '作品编号无效');
    const rows = comments.all({ ...params, project });
    const hasMore = rows.length === params.take;
    if (hasMore) rows.pop();
    res.json({ comments: rows, hasMore });
  });

  const lines = db.prepare(`SELECT c.id, c.seq, c.author_id AS authorId,
      COALESCE(u.username, '已删除用户') AS authorName, c.content, c.created_at AS createdAt,
      (SELECT COUNT(*) FROM continuation_revisions WHERE continuation_id = c.id) AS revisionCount
    FROM continuations c LEFT JOIN users u ON u.id = c.author_id
    WHERE c.project_id = @project AND (@q = '' OR CAST(c.seq AS TEXT) = @q
        OR instr(lower(u.username),lower(@q)) OR instr(lower(c.content),lower(@q)))
    ORDER BY c.seq LIMIT @take OFFSET @offset`);
  const projectExists = db.prepare('SELECT 1 FROM projects WHERE id = ?');
  app.get('/wf/api/admin/projects/:id/lines', requireAdmin, (req, res) => {
    const params = page(req, res);
    if (!params) return;
    if (!projectExists.get(req.params.id)) return fail(res, 404, '作品不存在');
    const rows = lines.all({ ...params, project: req.params.id });
    const hasMore = rows.length === params.take;
    if (hasMore) rows.pop();
    res.json({ lines: rows, hasMore });
  });

  app.post('/wf/api/admin/projects/:id/lines/:lineId/revise', requireAdmin, writingWriteLimiter, (req, res) => {
    const note = moderationReason(req, res);
    if (!note) return;
    const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
    if (!content || content.includes('\0')) return fail(res, 400, '请填写有效的正文内容');
    if (checkMaxEffectiveLength(res, content, MAX_CONTINUATION_LENGTH, '正文内容')) return;
    const baseRevisionCount = parseInteger(req.body.baseRevisionCount);
    if (baseRevisionCount === null || baseRevisionCount < 0) return fail(res, 400, '请刷新后核对修订版本');
    const result = reviseContinuationTx({
      projectId: req.params.id, continuationId: req.params.lineId, editor: req.user,
      content, note, baseRevisionCount, adminMode: true,
    });
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, revisionId: result.revisionId, revisionCount: result.revisionCount });
  });
}

module.exports = { registerAdminContent, moderationReason };
