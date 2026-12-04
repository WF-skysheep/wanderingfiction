const { v4: uuidv4 } = require('uuid');
const {
  MAX_PROJECT_NAME_LENGTH,
  MAX_CONTINUATION_LENGTH,
  MAX_CONTINUATION_REVISION_NOTE_LENGTH,
  MAX_REVISION_LINKED_REVIEWS,
  MAX_COLLABORATION_BRIEF_LENGTH,
  MAX_PROJECT_DISCUSSION_LENGTH,
  MAX_PROJECT_DISCUSSIONS,
  MAX_PROJECT_DISCUSSION_REPLY_LENGTH,
  MAX_PROJECT_DISCUSSION_REPLIES,
  MAX_PROJECT_DISCUSSION_OUTCOME_LENGTH,
  MAX_CONTINUATION_REVIEW_LENGTH,
  MAX_CONTINUATION_REVIEWS,
  MAX_RECRUITMENT_PITCH_LENGTH,
  MAX_RECRUITMENT_ROLES,
  MAX_RECRUITMENT_ROLE_LENGTH,
  MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH,
  MAX_PROJECT_TEAM_MEMBERS,
  MAX_PROJECT_TASKS,
  MAX_PROJECT_TASK_TITLE_LENGTH,
  MAX_PROJECT_TASK_DESCRIPTION_LENGTH,
  MAX_PROJECT_OUTLINE_NODES,
  MAX_PROJECT_OUTLINE_TITLE_LENGTH,
  MAX_PROJECT_OUTLINE_DESCRIPTION_LENGTH,
  MAX_PACA_TASKS_PER_DAY,
  MAX_PACA_TASK_DESCRIPTION_LENGTH,
  PROJECT_DISCUSSION_CATEGORIES,
  PROJECT_DISCUSSION_LABELS,
  PROJECT_DISCUSSION_STATUSES,
  CONTINUATION_REVIEW_CATEGORIES,
  COLLABORATION_REQUEST_LABELS,
  PROJECT_TASK_STATUSES,
  PROJECT_TASK_STATUS_LABELS,
  PROJECT_OUTLINE_STATUSES,
  PROJECT_OUTLINE_STATUS_LABELS,
  CONTINUATION_REVISION_STATS,
  nowIso,
  isValidDateKey,
  parseInteger,
  fail,
  checkMaxLength,
  compactTextPreview,
  mapContinuationHandoff,
  visibleName,
  normalizeRecruitmentRoles,
} = require('../wf-shared');

function registerProjectsCollaborationRoutes(app, ctx) {
  const {
    db,
    requireAuth,
    getProjectRecruitment,
    canManageProject,
    isProjectTeamMember,
    mapProjectTask,
    getProjectTask,
    getProjectOutline,
    getProjectOutlineNode,
    validateProjectOutlineLinks,
    getProjectDiscussion,
    getProjectDiscussionReplies,
    notifyUser,
    projectParticipantIds,
    notifyProjectParticipants,
    notifyDiscussionAudience,
    writeAudit,
    getContinuationRevisionContext,
    getProjectCollaboration,
    getOwnedPacaDay,
    ensurePacaDay,
    getPacaTasks,
    buildPacaDayPayload,
    invalidatePacaReport,
    reviseContinuationTx,
  } = ctx;

  function mapContinuationRow(line) {
    return {
      id: line.id,
      authorId: line.author_id,
      authorName: visibleName(line),
      content: line.content,
      handoff: mapContinuationHandoff(line),
      outlineNode: line.outline_node_id ? {
        id: line.outline_node_id,
        title: line.outline_node_title || '共同大纲节点',
        status: line.outline_node_status || '',
        statusLabel: PROJECT_OUTLINE_STATUS_LABELS[line.outline_node_status] || '',
      } : null,
      seq: line.seq,
      revisionCount: Number(line.revision_count || 0),
      revisedAt: line.revised_at || '',
      createdAt: line.created_at,
    };
  }

  function mapProjectPayload(project, continuations) {
    const payload = {
      id: project.id,
      name: project.name,
      status: project.status,
      isPinned: Number(project.is_pinned) === 1,
      pinnedAt: project.pinned_at || null,
      creatorId: project.creator_id,
      creatorName: project.creator_name || '已删除用户',
      currentWriterId: project.current_writer_id,
      currentWriterName: project.writer_name || null,
      isSubscribed: Number(project.is_subscribed) === 1,
      subscriberCount: Number(project.subscriber_count || 0),
      feedbackCount: Number(project.feedback_count || 0),
      createdAt: project.created_at,
      updatedAt: project.updated_at,
    };
    if (Array.isArray(continuations)) {
      payload.continuations = continuations.map(mapContinuationRow);
    } else {
      payload.continuationCount = Number(project.continuation_count || 0);
      payload.characterCount = Number(project.character_count || 0);
      payload.authorCount = Number(project.author_count || 0);
    }
    return payload;
  }

  app.get('/wf/api/projects', requireAuth, (req, res) => {
    const isSummary = req.query.summary === '1';
    const defaultLimit = isSummary ? 100 : 50;
    const rawLimit = req.query.limit === undefined ? defaultLimit : parseInteger(req.query.limit);
    if (rawLimit === null || rawLimit < 1 || rawLimit > 200) {
      return fail(res, 400, '分页大小无效');
    }
    const limit = rawLimit;

    let offset = 0;
    let page = 1;
    if (req.query.offset !== undefined) {
      const parsedOffset = parseInteger(req.query.offset);
      if (parsedOffset === null || parsedOffset < 0) {
        return fail(res, 400, '分页偏移无效');
      }
      offset = parsedOffset;
      page = Math.floor(offset / limit) + 1;
    } else if (req.query.page !== undefined) {
      const parsedPage = parseInteger(req.query.page);
      if (parsedPage === null || parsedPage < 1) {
        return fail(res, 400, '页码无效');
      }
      page = parsedPage;
      offset = (page - 1) * limit;
    }

    const query = String(req.query.q || '').trim().slice(0, MAX_PROJECT_NAME_LENGTH);

    if (isSummary) {
      const rows = db
        .prepare(
          `SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id, p.is_pinned, p.pinned_at, p.created_at, p.updated_at,
                  cu.username AS creator_name, wu.username AS writer_name,
                  COUNT(c.id) AS continuation_count,
                  COALESCE(SUM(LENGTH(c.content)), 0) AS character_count,
                  (SELECT COUNT(*) FROM project_subscriptions ps
                   WHERE ps.project_id = p.id) AS subscriber_count,
                  (SELECT COUNT(*) FROM project_feedback feedback
                   WHERE feedback.project_id = p.id) AS feedback_count,
                  EXISTS(
                    SELECT 1 FROM project_subscriptions ps
                    WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                  ) AS is_subscribed,
                  COUNT(DISTINCT CASE
                    WHEN c.id IS NULL THEN NULL
                    ELSE COALESCE(c.author_id, 'deleted-user')
                  END) AS author_count
           FROM projects p
           LEFT JOIN users cu ON cu.id = p.creator_id
           LEFT JOIN users wu ON wu.id = p.current_writer_id
           LEFT JOIN continuations c ON c.project_id = p.id
           WHERE ? = '' OR instr(lower(p.name), lower(?)) > 0 OR instr(lower(COALESCE(cu.username, '')), lower(?)) > 0
           GROUP BY p.id
           ORDER BY p.is_pinned DESC, p.pinned_at ASC, p.updated_at DESC, p.id DESC
           LIMIT ? OFFSET ?`
        )
        .all(req.user.id, query, query, query, limit + 1, offset);
      const hasMore = rows.length > limit;
      const summaries = rows.slice(0, limit).map((project) => mapProjectPayload(project));
      return res.json({ projects: summaries, page, limit, hasMore });
    }

    const rows = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id, p.is_pinned, p.pinned_at, p.created_at, p.updated_at,
                cu.username AS creator_name, wu.username AS writer_name,
                (SELECT COUNT(*) FROM project_subscriptions ps
                 WHERE ps.project_id = p.id) AS subscriber_count,
                (SELECT COUNT(*) FROM project_feedback feedback
                 WHERE feedback.project_id = p.id) AS feedback_count,
                EXISTS(
                  SELECT 1 FROM project_subscriptions ps
                  WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                ) AS is_subscribed
         FROM projects p
         LEFT JOIN users cu ON cu.id = p.creator_id
         LEFT JOIN users wu ON wu.id = p.current_writer_id
         WHERE ? = '' OR instr(lower(p.name), lower(?)) > 0 OR instr(lower(COALESCE(cu.username, '')), lower(?)) > 0
         ORDER BY p.is_pinned DESC, p.pinned_at ASC, p.updated_at DESC, p.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(req.user.id, query, query, query, limit + 1, offset);
    const hasMore = rows.length > limit;
    const projects = rows.slice(0, limit);

    const continuationsByProject = new Map();
    let allLines = [];
    if (projects.length) {
      const projectIds = projects.map((project) => project.id);
      const placeholders = projectIds.map(() => '?').join(', ');
      allLines = db.prepare(
        `SELECT c.id, c.project_id, c.author_id, c.content, c.handoff_progress,
                c.handoff_threads, c.handoff_suggestion, c.outline_node_id,
                outline.title AS outline_node_title,
                outline.status AS outline_node_status, c.seq, c.created_at,
                COALESCE(rv.revision_count, 0) AS revision_count, rv.revised_at,
                u.username AS author_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id
         LEFT JOIN project_outline_nodes outline ON outline.id = c.outline_node_id
         LEFT JOIN (
           SELECT continuation_id, COUNT(*) AS revision_count, MAX(created_at) AS revised_at
           FROM continuation_revisions
           WHERE project_id IN (${placeholders})
           GROUP BY continuation_id
         ) rv ON rv.continuation_id = c.id
         WHERE c.project_id IN (${placeholders})
         ORDER BY c.project_id ASC, c.seq ASC`
      ).all(...projectIds, ...projectIds);
    }

    for (const line of allLines) {
      if (!continuationsByProject.has(line.project_id)) continuationsByProject.set(line.project_id, []);
      continuationsByProject.get(line.project_id).push(line);
    }

    const formatted = projects.map((project) =>
      mapProjectPayload(project, continuationsByProject.get(project.id) || [])
    );

    res.json({ projects: formatted, page, limit, hasMore });
  });

  app.get('/wf/api/projects/:id', requireAuth, (req, res) => {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id, p.is_pinned, p.pinned_at, p.created_at, p.updated_at,
                cu.username AS creator_name, wu.username AS writer_name,
                (SELECT COUNT(*) FROM project_subscriptions ps
                 WHERE ps.project_id = p.id) AS subscriber_count,
                (SELECT COUNT(*) FROM project_feedback feedback
                 WHERE feedback.project_id = p.id) AS feedback_count,
                EXISTS(
                  SELECT 1 FROM project_subscriptions ps
                  WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                ) AS is_subscribed
         FROM projects p
         LEFT JOIN users cu ON cu.id = p.creator_id
         LEFT JOIN users wu ON wu.id = p.current_writer_id
         WHERE p.id = ?`
      )
      .get(req.user.id, req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    const continuations = db
      .prepare(
        `SELECT c.id, c.project_id, c.author_id, c.content, c.handoff_progress,
                c.handoff_threads, c.handoff_suggestion, c.outline_node_id,
                outline.title AS outline_node_title,
                outline.status AS outline_node_status, c.seq, c.created_at,
                ${CONTINUATION_REVISION_STATS},
                u.username AS author_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id
         LEFT JOIN project_outline_nodes outline ON outline.id = c.outline_node_id
         WHERE c.project_id = ?
         ORDER BY c.seq ASC`
      )
      .all(project.id);
    return res.json({ project: mapProjectPayload(project, continuations) });
  });

  app.get(
    '/wf/api/projects/:id/continuations/:continuationId/revisions',
    requireAuth,
    (req, res) => {
      const revisionContext = getContinuationRevisionContext(
        req.params.id,
        req.params.continuationId,
        req.user
      );
      if (!revisionContext) return fail(res, 404, '正文段落不存在');
      return res.json({ revisionContext });
    }
  );

  app.get(
    '/wf/api/projects/:id/continuations/:continuationId/revisions/:revisionId',
    requireAuth,
    (req, res) => {
      const revisionContext = getContinuationRevisionContext(
        req.params.id,
        req.params.continuationId,
        req.user
      );
      if (!revisionContext) return fail(res, 404, '正文段落不存在');
      const revision = db
        .prepare(
          `SELECT rv.id, rv.editor_id, rv.before_content, rv.after_content,
                  rv.note, rv.created_at,
                  u.username AS editor_username,
                  COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS editor_display_name
           FROM continuation_revisions rv
           LEFT JOIN users u ON u.id = rv.editor_id AND u.deleted_at IS NULL
           LEFT JOIN creator_profiles cp ON cp.user_id = u.id
           WHERE rv.id = ? AND rv.project_id = ? AND rv.continuation_id = ?`
        )
        .get(req.params.revisionId, req.params.id, req.params.continuationId);
      if (!revision) return fail(res, 404, '修订记录不存在');
      const metadata = revisionContext.revisions.find((item) => item.id === revision.id);
      return res.json({
        revision: {
          ...(metadata || {}),
          id: revision.id,
          editorId: revision.editor_id || '',
          editorName: revision.editor_display_name ||
            revision.editor_username ||
            '已删除用户',
          note: revision.note,
          beforeContent: revision.before_content,
          afterContent: revision.after_content,
          createdAt: revision.created_at,
        },
      });
    }
  );

  app.post(
    '/wf/api/projects/:id/continuations/:continuationId/revisions',
    requireAuth,
    (req, res) => {
      const content = String(req.body?.content || '').trim();
      const note = String(req.body?.note || '').trim();
      const baseRevisionCount = Number(req.body?.baseRevisionCount);
      if (!content) return fail(res, 400, '修订后的正文不能为空');
      if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '正文内容')) return;
      if (!note) return fail(res, 400, '请填写本次修改说明');
      if (checkMaxLength(res, note, MAX_CONTINUATION_REVISION_NOTE_LENGTH, '修改说明')) return;
      if (!Number.isInteger(baseRevisionCount) || baseRevisionCount < 0) {
        return fail(res, 400, '修订版本号无效，请刷新后重试');
      }
      const rawReviewIds = req.body?.reviewIds;
      if (rawReviewIds !== undefined && !Array.isArray(rawReviewIds)) {
        return fail(res, 400, '关联评审格式无效');
      }
      const reviewIds = Array.from(new Set(
        (rawReviewIds || []).map((id) => String(id || '').trim()).filter(Boolean)
      ));
      if (reviewIds.length > MAX_REVISION_LINKED_REVIEWS) {
        return fail(res, 400, `每次修订最多关联 ${MAX_REVISION_LINKED_REVIEWS} 条评审`);
      }
      const result = reviseContinuationTx({
        projectId: req.params.id,
        continuationId: req.params.continuationId,
        editor: req.user,
        content,
        note,
        baseRevisionCount,
        reviewIds,
      });
      if (!result.ok) return fail(res, result.code, result.error);

      const reviewerIds = new Set(result.reviews.map((review) => review.author_id).filter(Boolean));
      const recipients = new Set([
        ...projectParticipantIds(req.params.id),
        ...reviewerIds,
        result.continuation.author_id,
      ].filter(Boolean));
      recipients.delete(req.user.id);
      for (const userId of recipients) {
        const reviewHandled = reviewerIds.has(userId);
        notifyUser(
          userId,
          req.user.id,
          reviewHandled
            ? `${req.user.username} 修订了《${result.continuation.project_name}》第 ${result.continuation.seq} 段，并关联了你提出的评审：${compactTextPreview(note, 80)}`
            : `${req.user.username} 修订了《${result.continuation.project_name}》第 ${result.continuation.seq} 段：${compactTextPreview(note, 80)}`,
          {
            kind: 'revision',
            title: reviewHandled ? '你的评审已关联修订' : '正文段落有新修订',
            projectId: req.params.id,
            action: 'revisions',
            targetId: result.continuation.id,
          }
        );
      }
      if (req.user.role === 'admin' && result.continuation.author_id !== req.user.id) {
        writeAudit(
          req.user.id,
          'revise_continuation',
          'continuation',
          result.continuation.id,
          { projectId: req.params.id, revisionId: result.revisionId }
        );
      }
      return res.json({
        ok: true,
        revisionId: result.revisionId,
        revisionCount: result.revisionCount,
        resolvedReviewCount: result.resolvedReviewCount,
        createdAt: result.createdAt,
      });
    }
  );

  app.get('/wf/api/projects/:id/collaboration', requireAuth, (req, res) => {
    const collaboration = getProjectCollaboration(req.params.id, req.user);
    if (!collaboration) return fail(res, 404, '项目不存在');
    return res.json({ collaboration });
  });

  app.post('/wf/api/projects/:id/collaboration/brief', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '只有项目创建者或管理员可以修改创作方向');
    }
    const brief = String(req.body?.brief || '').trim();
    if (checkMaxLength(res, brief, MAX_COLLABORATION_BRIEF_LENGTH, '创作方向')) return;
    db.prepare(
      'UPDATE projects SET collaboration_brief = ?, updated_at = ? WHERE id = ?'
    ).run(brief, nowIso(), project.id);
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 更新了《${project.name}》的创作方向。`,
      {
        kind: 'project',
        title: '创作方向已更新',
        action: 'project',
      }
    );
    if (req.user.role === 'admin' && project.creator_id !== req.user.id) {
      writeAudit(req.user.id, 'update_collaboration_brief', 'project', project.id, {});
    }
    return res.json({ ok: true, brief });
  });

  app.post('/wf/api/projects/:id/collaboration/outline', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, status, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const isTeamMember = isProjectTeamMember(project, req.user.id);
    const canManageOutline = project.status === 'in_progress' &&
      (canManageProject(project, req.user) || isTeamMember);
    if (!canManageOutline) {
      return fail(res, 403, '只有连载中的创作团队成员可以维护共同大纲');
    }

    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const status = String(req.body?.status || 'planned').trim();
    const linkedTaskId = String(req.body?.linkedTaskId || '').trim();
    const linkedDiscussionId = String(req.body?.linkedDiscussionId || '').trim();
    if (!title) return fail(res, 400, '大纲节点标题不能为空');
    if (checkMaxLength(res, title, MAX_PROJECT_OUTLINE_TITLE_LENGTH, '大纲节点标题')) return;
    if (checkMaxLength(
      res,
      description,
      MAX_PROJECT_OUTLINE_DESCRIPTION_LENGTH,
      '大纲节点说明'
    )) return;
    if (!PROJECT_OUTLINE_STATUSES.has(status)) {
      return fail(res, 400, '大纲节点状态无效');
    }
    const linkValidation = validateProjectOutlineLinks(
      project.id,
      linkedTaskId,
      linkedDiscussionId
    );
    if (!linkValidation.ok) return fail(res, 400, linkValidation.error);
    const count = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_outline_nodes WHERE project_id = ?')
        .get(project.id).count || 0
    );
    if (count >= MAX_PROJECT_OUTLINE_NODES) {
      return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_OUTLINE_NODES} 个大纲节点`);
    }

    const order = Number(
      db.prepare(
        'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM project_outline_nodes WHERE project_id = ?'
      ).get(project.id).next_order || 0
    );
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_outline_nodes
       (id, project_id, title, description, status, sort_order, linked_task_id,
        linked_discussion_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      project.id,
      title,
      description,
      status,
      order,
      linkedTaskId || null,
      linkedDiscussionId || null,
      req.user.id,
      t,
      t
    );
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 在《${project.name}》共同大纲中新增了“${title}”。`,
      {
        kind: 'project',
        title: '共同大纲有新节点',
        action: 'outline',
        targetId: id,
      }
    );
    const created = getProjectOutlineNode(project.id, id, req.user);
    return res.json({ ok: true, id, node: created.node });
  });

  app.post(
    '/wf/api/projects/:id/collaboration/outline/:nodeId',
    requireAuth,
    (req, res) => {
      const found = getProjectOutlineNode(req.params.id, req.params.nodeId, req.user);
      if (!found) return fail(res, 404, '大纲节点不存在');
      if (!found.canManageOutline) {
        return fail(res, 403, '只有连载中的创作团队成员可以维护共同大纲');
      }
      const body = req.body || {};
      const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
      const title = has('title') ? String(body.title || '').trim() : found.row.title;
      const description = has('description')
        ? String(body.description || '').trim()
        : (found.row.description || '');
      const status = has('status')
        ? String(body.status || '').trim()
        : found.row.status;
      const linkedTaskId = has('linkedTaskId')
        ? String(body.linkedTaskId || '').trim()
        : (found.row.linked_task_id || '');
      const linkedDiscussionId = has('linkedDiscussionId')
        ? String(body.linkedDiscussionId || '').trim()
        : (found.row.linked_discussion_id || '');
      if (!title) return fail(res, 400, '大纲节点标题不能为空');
      if (checkMaxLength(res, title, MAX_PROJECT_OUTLINE_TITLE_LENGTH, '大纲节点标题')) return;
      if (checkMaxLength(
        res,
        description,
        MAX_PROJECT_OUTLINE_DESCRIPTION_LENGTH,
        '大纲节点说明'
      )) return;
      if (!PROJECT_OUTLINE_STATUSES.has(status)) {
        return fail(res, 400, '大纲节点状态无效');
      }
      const linkValidation = validateProjectOutlineLinks(
        found.project.id,
        has('linkedTaskId') ? linkedTaskId : '',
        has('linkedDiscussionId') ? linkedDiscussionId : ''
      );
      if (!linkValidation.ok) return fail(res, 400, linkValidation.error);
      const t = nowIso();
      db.prepare(
        `UPDATE project_outline_nodes
         SET title = ?, description = ?, status = ?, linked_task_id = ?,
             linked_discussion_id = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`
      ).run(
        title,
        description,
        status,
        linkedTaskId || null,
        linkedDiscussionId || null,
        t,
        found.row.id,
        found.project.id
      );
      if (found.row.status !== status) {
        notifyProjectParticipants(
          found.project.id,
          req.user.id,
          `${req.user.username} 将《${found.project.name}》大纲节点“${title}”更新为${PROJECT_OUTLINE_STATUS_LABELS[status]}。`,
          {
            kind: 'project',
            title: '共同大纲进度已更新',
            action: 'outline',
            targetId: found.row.id,
          }
        );
      }
      const updated = getProjectOutlineNode(
        found.project.id,
        found.row.id,
        req.user
      );
      return res.json({ ok: true, node: updated.node });
    }
  );

  app.post(
    '/wf/api/projects/:id/collaboration/outline/:nodeId/move',
    requireAuth,
    (req, res) => {
      const found = getProjectOutlineNode(req.params.id, req.params.nodeId, req.user);
      if (!found) return fail(res, 404, '大纲节点不存在');
      if (!found.canManageOutline) {
        return fail(res, 403, '只有连载中的创作团队成员可以调整共同大纲');
      }
      const direction = String(req.body?.direction || '').trim();
      if (direction !== 'up' && direction !== 'down') {
        return fail(res, 400, '移动方向无效');
      }
      const ordered = db
        .prepare(
          `SELECT id
           FROM project_outline_nodes
           WHERE project_id = ?
           ORDER BY sort_order ASC, created_at ASC`
        )
        .all(found.project.id);
      const index = ordered.findIndex((item) => item.id === found.row.id);
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || targetIndex < 0 || targetIndex >= ordered.length) {
        return res.json({ ok: true, outline: getProjectOutline(found.project, req.user) });
      }
      [ordered[index], ordered[targetIndex]] = [ordered[targetIndex], ordered[index]];
      const t = nowIso();
      const updateOrder = db.prepare(
        `UPDATE project_outline_nodes
         SET sort_order = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`
      );
      db.transaction(() => {
        ordered.forEach((item, position) => {
          updateOrder.run(position, t, item.id, found.project.id);
        });
      })();
      return res.json({
        ok: true,
        outline: getProjectOutline(found.project, req.user),
      });
    }
  );

  app.delete(
    '/wf/api/projects/:id/collaboration/outline/:nodeId',
    requireAuth,
    (req, res) => {
      const found = getProjectOutlineNode(req.params.id, req.params.nodeId, req.user);
      if (!found) return fail(res, 404, '大纲节点不存在');
      if (!found.canManageOutline) {
        return fail(res, 403, '只有连载中的创作团队成员可以删除大纲节点');
      }
      if (found.node.linkedContinuationCount > 0) {
        return fail(res, 409, '该节点已有正文回填，可改为已落稿但不能删除');
      }
      db.prepare(
        'DELETE FROM project_outline_nodes WHERE id = ? AND project_id = ?'
      ).run(found.row.id, found.project.id);
      return res.json({ ok: true });
    }
  );

  app.post('/wf/api/projects/:id/collaboration/discussions', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const category = String(req.body?.category || '').trim();
    const content = String(req.body?.content || '').trim();
    if (!PROJECT_DISCUSSION_CATEGORIES.has(category)) {
      return fail(res, 400, '讨论分类无效');
    }
    if (!content) return fail(res, 400, '讨论内容不能为空');
    if (checkMaxLength(res, content, MAX_PROJECT_DISCUSSION_LENGTH, '讨论内容')) return;
    const count = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_discussions WHERE project_id = ?')
        .get(project.id).count || 0
    );
    if (count >= MAX_PROJECT_DISCUSSIONS) {
      return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_DISCUSSIONS} 条讨论`);
    }
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_discussions
       (id, project_id, author_id, category, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, project.id, req.user.id, category, content, t, t);
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 在《${project.name}》发布了${PROJECT_DISCUSSION_LABELS[category]}讨论：${compactTextPreview(content, 80)}`,
      {
        kind: 'discussion',
        title: '项目讨论有新消息',
        action: 'discussions',
        targetId: id,
      }
    );
    return res.json({ ok: true, id });
  });

  app.get(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId',
    requireAuth,
    (req, res) => {
      const found = getProjectDiscussion(req.params.id, req.params.discussionId, req.user);
      if (!found) return fail(res, 404, '讨论不存在');
      return res.json({
        discussion: {
          ...found.discussion,
          replies: getProjectDiscussionReplies(found.discussion.id, req.user),
        },
      });
    }
  );

  app.post(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId/support',
    requireAuth,
    (req, res) => {
      const found = getProjectDiscussion(req.params.id, req.params.discussionId, req.user);
      if (!found) return fail(res, 404, '讨论不存在');
      if (found.row.author_id === req.user.id) {
        return fail(res, 400, '不能支持自己发布的讨论');
      }
      const supported = req.body?.supported !== false;
      if (supported) {
        db.prepare(
          `INSERT OR IGNORE INTO project_discussion_supports
           (discussion_id, user_id, created_at)
           VALUES (?, ?, ?)`
        ).run(found.discussion.id, req.user.id, nowIso());
      } else {
        db.prepare(
          'DELETE FROM project_discussion_supports WHERE discussion_id = ? AND user_id = ?'
        ).run(found.discussion.id, req.user.id);
      }
      const updated = getProjectDiscussion(req.params.id, found.discussion.id, req.user);
      return res.json({ ok: true, discussion: updated.discussion });
    }
  );

  app.post(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId/replies',
    requireAuth,
    (req, res) => {
      const found = getProjectDiscussion(req.params.id, req.params.discussionId, req.user);
      if (!found) return fail(res, 404, '讨论不存在');
      if (found.discussion.status === 'closed') {
        return fail(res, 409, '这条讨论已关闭，不能继续回复');
      }
      const content = String(req.body?.content || '').trim();
      if (!content) return fail(res, 400, '回复内容不能为空');
      if (checkMaxLength(res, content, MAX_PROJECT_DISCUSSION_REPLY_LENGTH, '回复内容')) return;
      const count = Number(
        db.prepare(
          'SELECT COUNT(*) AS count FROM project_discussion_replies WHERE discussion_id = ?'
        ).get(found.discussion.id).count || 0
      );
      if (count >= MAX_PROJECT_DISCUSSION_REPLIES) {
        return fail(res, 409, `每条讨论最多保留 ${MAX_PROJECT_DISCUSSION_REPLIES} 条回复`);
      }

      const id = uuidv4();
      const t = nowIso();
      db.transaction(() => {
        db.prepare(
          `INSERT INTO project_discussion_replies
           (id, discussion_id, author_id, content, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(id, found.discussion.id, req.user.id, content, t, t);
        db.prepare('UPDATE project_discussions SET updated_at = ? WHERE id = ?')
          .run(t, found.discussion.id);
      })();
      notifyDiscussionAudience(
        found.discussion.projectId,
        found.discussion.id,
        req.user.id,
        `${req.user.username} 回复了《${found.discussion.projectName}》的${found.discussion.categoryLabel}讨论：${compactTextPreview(content, 80)}`,
        {
          kind: 'discussion',
          title: '项目讨论有新回复',
          action: 'discussions',
          targetId: found.discussion.id,
        }
      );
      const reply = getProjectDiscussionReplies(found.discussion.id, req.user)
        .find((item) => item.id === id);
      return res.json({ ok: true, id, reply });
    }
  );

  app.delete(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId/replies/:replyId',
    requireAuth,
    (req, res) => {
      const reply = db
        .prepare(
          `SELECT reply.id, reply.author_id, reply.discussion_id
           FROM project_discussion_replies reply
           JOIN project_discussions discussion ON discussion.id = reply.discussion_id
           WHERE reply.id = ? AND reply.discussion_id = ? AND discussion.project_id = ?`
        )
        .get(req.params.replyId, req.params.discussionId, req.params.id);
      if (!reply) return fail(res, 404, '回复不存在');
      if (req.user.role !== 'admin' && reply.author_id !== req.user.id) {
        return fail(res, 403, '只能删除自己的回复');
      }
      db.prepare('DELETE FROM project_discussion_replies WHERE id = ?').run(reply.id);
      if (req.user.role === 'admin' && reply.author_id !== req.user.id) {
        writeAudit(req.user.id, 'delete_project_discussion_reply', 'project_discussion_reply', reply.id, {
          projectId: req.params.id,
          discussionId: reply.discussion_id,
        });
      }
      return res.json({ ok: true });
    }
  );

  app.post(
    '/wf/api/projects/:id/collaboration/discussions/:discussionId/consensus',
    requireAuth,
    (req, res) => {
      const found = getProjectDiscussion(req.params.id, req.params.discussionId, req.user);
      if (!found) return fail(res, 404, '讨论不存在');
      if (!found.discussion.canManageConsensus) {
        return fail(res, 403, '只有项目创建者或管理员可以确认讨论结论');
      }

      const status = String(req.body?.status || '').trim();
      const outcome = String(req.body?.outcome || '').trim();
      const createTask = req.body?.createTask === true;
      const taskTitle = String(req.body?.taskTitle || '').trim();
      const taskDescription = String(req.body?.taskDescription || '').trim();
      const dueDate = String(req.body?.dueDate || '').trim();
      if (!PROJECT_DISCUSSION_STATUSES.has(status)) {
        return fail(res, 400, '讨论状态无效');
      }
      if (status === 'adopted' && !outcome) {
        return fail(res, 400, '采纳讨论时需要填写结论');
      }
      if (checkMaxLength(res, outcome, MAX_PROJECT_DISCUSSION_OUTCOME_LENGTH, '讨论结论')) return;
      if (createTask && status !== 'adopted') {
        return fail(res, 400, '只有采纳讨论时才能生成创作任务');
      }
      if (createTask && found.row.project_status !== 'in_progress') {
        return fail(res, 409, '已完成项目不能创建新任务');
      }
      if (checkMaxLength(res, taskTitle, MAX_PROJECT_TASK_TITLE_LENGTH, '任务名称')) return;
      if (checkMaxLength(res, taskDescription, MAX_PROJECT_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
      if (dueDate && !isValidDateKey(dueDate)) {
        return fail(res, 400, '截止日期格式应为 YYYY-MM-DD');
      }
      if (createTask && found.row.linked_task_id) {
        return fail(res, 409, '这条共识已经生成过创作任务');
      }

      if (createTask) {
        const taskCount = Number(
          db.prepare('SELECT COUNT(*) AS count FROM project_tasks WHERE project_id = ?')
            .get(found.discussion.projectId).count || 0
        );
        if (taskCount >= MAX_PROJECT_TASKS) {
          return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_TASKS} 个创作任务`);
        }
      }

      const t = nowIso();
      const existingConsensus = db
        .prepare(
          'SELECT linked_task_id FROM project_discussion_consensus WHERE discussion_id = ?'
        )
        .get(found.discussion.id);
      const newTaskId = createTask ? uuidv4() : '';
      const linkedTaskId = newTaskId || existingConsensus?.linked_task_id || null;
      const resolvedBy = status === 'open' ? null : req.user.id;
      const resolvedAt = status === 'open' ? null : t;
      const storedOutcome = status === 'open' ? '' : outcome;
      const defaultTaskTitle = `落实共识：${compactTextPreview(found.discussion.content, 42)}`;
      const finalTaskTitle = taskTitle || defaultTaskTitle;
      const defaultTaskDescription = [
        `来自《${found.discussion.projectName}》的${found.discussion.categoryLabel}讨论`,
        `讨论：${found.discussion.content}`,
        `共识：${outcome}`,
      ].join('\n');
      const finalTaskDescription = (taskDescription || defaultTaskDescription)
        .slice(0, MAX_PROJECT_TASK_DESCRIPTION_LENGTH);

      db.transaction(() => {
        if (newTaskId) {
          db.prepare(
            `INSERT INTO project_tasks
             (id, project_id, title, description, status, assignee_id, due_date, created_by,
              completed_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'todo', NULL, ?, ?, NULL, ?, ?)`
          ).run(
            newTaskId,
            found.discussion.projectId,
            finalTaskTitle,
            finalTaskDescription,
            dueDate || null,
            req.user.id,
            t,
            t
          );
        }
        db.prepare(
          `INSERT INTO project_discussion_consensus
           (discussion_id, status, outcome, resolved_by, linked_task_id, resolved_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(discussion_id) DO UPDATE SET
             status = excluded.status,
             outcome = excluded.outcome,
             resolved_by = excluded.resolved_by,
             linked_task_id = excluded.linked_task_id,
             resolved_at = excluded.resolved_at,
             updated_at = excluded.updated_at`
        ).run(
          found.discussion.id,
          status,
          storedOutcome,
          resolvedBy,
          linkedTaskId,
          resolvedAt,
          t
        );
        db.prepare('UPDATE project_discussions SET updated_at = ? WHERE id = ?')
          .run(t, found.discussion.id);
      })();

      const statusVerb = status === 'adopted'
        ? (newTaskId ? '采纳了讨论并生成创作任务' : '采纳了讨论')
        : (status === 'closed' ? '关闭了讨论' : '重新打开了讨论');
      notifyDiscussionAudience(
        found.discussion.projectId,
        found.discussion.id,
        req.user.id,
        `${req.user.username} 在《${found.discussion.projectName}》中${statusVerb}${storedOutcome ? `：${compactTextPreview(storedOutcome, 100)}` : '。'}`,
        {
          kind: newTaskId ? 'task' : 'discussion',
          title: newTaskId ? '讨论已转为创作任务' : '项目讨论状态已更新',
          action: newTaskId ? 'tasks' : 'discussions',
          targetId: newTaskId || found.discussion.id,
        }
      );

      const updated = getProjectDiscussion(req.params.id, found.discussion.id, req.user);
      const createdTask = newTaskId
        ? getProjectTask(found.discussion.projectId, newTaskId, req.user)
        : null;
      return res.json({
        ok: true,
        discussion: {
          ...updated.discussion,
          replies: getProjectDiscussionReplies(found.discussion.id, req.user),
        },
        task: createdTask
          ? mapProjectTask(createdTask.row, req.user, createdTask.isTeamMember)
          : null,
      });
    }
  );

  app.delete('/wf/api/projects/:id/collaboration/discussions/:discussionId', requireAuth, (req, res) => {
    const discussion = db
      .prepare(
        `SELECT id, project_id, author_id
         FROM project_discussions
         WHERE id = ? AND project_id = ?`
      )
      .get(req.params.discussionId, req.params.id);
    if (!discussion) return fail(res, 404, '讨论不存在');
    if (req.user.role !== 'admin' && discussion.author_id !== req.user.id) {
      return fail(res, 403, '只能删除自己的讨论');
    }
    db.prepare('DELETE FROM project_discussions WHERE id = ?').run(discussion.id);
    if (req.user.role === 'admin' && discussion.author_id !== req.user.id) {
      writeAudit(req.user.id, 'delete_project_discussion', 'project_discussion', discussion.id, {
        projectId: discussion.project_id,
      });
    }
    return res.json({ ok: true });
  });

  app.post('/wf/api/projects/:id/collaboration/reviews', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const continuationId = String(req.body?.continuationId || '').trim();
    const continuation = db
      .prepare(
        `SELECT id, project_id, author_id, seq
         FROM continuations
         WHERE id = ? AND project_id = ?`
      )
      .get(continuationId, project.id);
    if (!continuation) return fail(res, 404, '要评审的正文段落不存在');
    const category = String(req.body?.category || '').trim();
    const content = String(req.body?.content || '').trim();
    if (!CONTINUATION_REVIEW_CATEGORIES.has(category)) {
      return fail(res, 400, '评审分类无效');
    }
    if (!content) return fail(res, 400, '评审内容不能为空');
    if (checkMaxLength(res, content, MAX_CONTINUATION_REVIEW_LENGTH, '评审内容')) return;
    const count = Number(
      db.prepare('SELECT COUNT(*) AS count FROM continuation_reviews WHERE project_id = ?')
        .get(project.id).count || 0
    );
    if (count >= MAX_CONTINUATION_REVIEWS) {
      return fail(res, 409, `每个项目最多保留 ${MAX_CONTINUATION_REVIEWS} 条评审`);
    }

    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO continuation_reviews
       (id, project_id, continuation_id, author_id, category, content, status,
        resolved_by, resolved_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', NULL, NULL, ?, ?)`
    ).run(
      id,
      project.id,
      continuation.id,
      req.user.id,
      category,
      content,
      t,
      t
    );

    const recipients = new Set([
      ...projectParticipantIds(project.id),
      continuation.author_id,
    ].filter(Boolean));
    recipients.delete(req.user.id);
    for (const userId of recipients) {
      notifyUser(
        userId,
        req.user.id,
        `${req.user.username} 评审了《${project.name}》第 ${continuation.seq} 段：${compactTextPreview(content, 80)}`,
        {
          kind: 'review',
          title: '正文有新评审',
          projectId: project.id,
          action: 'reviews',
          targetId: id,
        }
      );
    }
    return res.json({ ok: true, id });
  });

  app.post(
    '/wf/api/projects/:id/collaboration/reviews/:reviewId/resolve',
    requireAuth,
    (req, res) => {
      const review = db
        .prepare(
          `SELECT r.id, r.project_id, r.author_id, r.status,
                  p.name AS project_name, p.creator_id,
                  c.author_id AS continuation_author_id, c.seq AS continuation_seq
           FROM continuation_reviews r
           JOIN projects p ON p.id = r.project_id
           JOIN continuations c
             ON c.id = r.continuation_id AND c.project_id = r.project_id
           WHERE r.id = ? AND r.project_id = ?`
        )
        .get(req.params.reviewId, req.params.id);
      if (!review) return fail(res, 404, '评审不存在');
      const canResolve = req.user.role === 'admin' ||
        review.creator_id === req.user.id ||
        review.continuation_author_id === req.user.id;
      if (!canResolve) return fail(res, 403, '只有段落作者、项目创建者或管理员可以处理评审');

      const resolved = req.body?.resolved !== false;
      const nextStatus = resolved ? 'resolved' : 'open';
      const t = nowIso();
      db.prepare(
        `UPDATE continuation_reviews
         SET status = ?, resolved_by = ?, resolved_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        nextStatus,
        resolved ? req.user.id : null,
        resolved ? t : null,
        t,
        review.id
      );
      if (review.author_id && review.author_id !== req.user.id && review.status !== nextStatus) {
        notifyUser(
          review.author_id,
          req.user.id,
          `《${review.project_name}》第 ${review.continuation_seq} 段的评审已${resolved ? '标记为解决' : '重新打开'}。`,
          {
            kind: 'review',
            title: resolved ? '评审已解决' : '评审已重新打开',
            projectId: review.project_id,
            action: 'reviews',
            targetId: review.id,
          }
        );
      }
      return res.json({
        ok: true,
        status: nextStatus,
        statusLabel: resolved ? '已解决' : '待处理',
      });
    }
  );

  app.delete(
    '/wf/api/projects/:id/collaboration/reviews/:reviewId',
    requireAuth,
    (req, res) => {
      const review = db
        .prepare(
          `SELECT id, project_id, author_id
           FROM continuation_reviews
           WHERE id = ? AND project_id = ?`
        )
        .get(req.params.reviewId, req.params.id);
      if (!review) return fail(res, 404, '评审不存在');
      if (req.user.role !== 'admin' && review.author_id !== req.user.id) {
        return fail(res, 403, '只能删除自己的评审');
      }
      db.prepare('DELETE FROM continuation_reviews WHERE id = ?').run(review.id);
      if (req.user.role === 'admin' && review.author_id !== req.user.id) {
        writeAudit(req.user.id, 'delete_continuation_review', 'continuation_review', review.id, {
          projectId: review.project_id,
        });
      }
      return res.json({ ok: true });
    }
  );

  app.post('/wf/api/projects/:id/collaboration/tasks', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, status, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const canManage = canManageProject(project, req.user);
    const teamMember = isProjectTeamMember(project, req.user.id);
    if (!canManage && !teamMember) return fail(res, 403, '只有创作团队成员可以创建任务');
    if (project.status !== 'in_progress') return fail(res, 409, '已完成项目不能创建新任务');

    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const dueDate = String(req.body?.dueDate || '').trim();
    const assigneeId = String(req.body?.assigneeId || '').trim() || null;
    if (!title) return fail(res, 400, '任务名称不能为空');
    if (checkMaxLength(res, title, MAX_PROJECT_TASK_TITLE_LENGTH, '任务名称')) return;
    if (checkMaxLength(res, description, MAX_PROJECT_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
    if (dueDate && !isValidDateKey(dueDate)) return fail(res, 400, '截止日期格式应为 YYYY-MM-DD');
    if (!canManage && assigneeId && assigneeId !== req.user.id) {
      return fail(res, 403, '团队成员只能把新任务分配给自己');
    }
    if (assigneeId && !isProjectTeamMember(project, assigneeId)) {
      return fail(res, 400, '只能把任务分配给当前创作团队成员');
    }
    const taskCount = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_tasks WHERE project_id = ?')
        .get(project.id).count || 0
    );
    if (taskCount >= MAX_PROJECT_TASKS) {
      return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_TASKS} 个创作任务`);
    }

    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_tasks
       (id, project_id, title, description, status, assignee_id, due_date, created_by,
        completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'todo', ?, ?, ?, NULL, ?, ?)`
    ).run(id, project.id, title, description, assigneeId, dueDate || null, req.user.id, t, t);
    if (assigneeId && assigneeId !== req.user.id) {
      notifyUser(
        assigneeId,
        req.user.id,
        `${req.user.username} 在《${project.name}》中向你分配了创作任务“${title}”。`,
        {
          kind: 'task',
          title: '新的创作任务',
          projectId: project.id,
          action: 'tasks',
          targetId: id,
        }
      );
    }
    const created = getProjectTask(project.id, id, req.user);
    return res.json({
      ok: true,
      id,
      task: mapProjectTask(created.row, req.user, created.isTeamMember),
    });
  });

  app.post('/wf/api/projects/:id/collaboration/tasks/:taskId', requireAuth, (req, res) => {
    const found = getProjectTask(req.params.id, req.params.taskId, req.user);
    if (!found) return fail(res, 404, '创作任务不存在');
    const { row, project, isTeamMember: teamMember } = found;
    const canManage = canManageProject(project, req.user);
    const canEditDetails = canManage || (teamMember && row.created_by === req.user.id);
    const canChangeStatus = canManage || (teamMember && row.assignee_id === req.user.id);
    const body = req.body || {};
    const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
    const changesDetails = has('title') || has('description') || has('dueDate');
    if (changesDetails && !canEditDetails) {
      return fail(res, 403, '只能由任务创建者或项目负责人修改任务内容');
    }
    if (has('assigneeId') && !canManage) {
      return fail(res, 403, '只有项目负责人可以重新分配任务');
    }
    if (has('status') && !canChangeStatus) {
      return fail(res, 403, '只有任务负责人或项目负责人可以推进任务状态');
    }

    const title = has('title') ? String(body.title || '').trim() : row.title;
    const description = has('description')
      ? String(body.description || '').trim()
      : row.description;
    const dueDate = has('dueDate') ? String(body.dueDate || '').trim() : (row.due_date || '');
    const assigneeId = has('assigneeId')
      ? (String(body.assigneeId || '').trim() || null)
      : (row.assignee_id || null);
    const status = has('status') ? String(body.status || '').trim() : row.status;
    if (!title) return fail(res, 400, '任务名称不能为空');
    if (checkMaxLength(res, title, MAX_PROJECT_TASK_TITLE_LENGTH, '任务名称')) return;
    if (checkMaxLength(res, description, MAX_PROJECT_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
    if (dueDate && !isValidDateKey(dueDate)) return fail(res, 400, '截止日期格式应为 YYYY-MM-DD');
    if (!PROJECT_TASK_STATUSES.has(status)) return fail(res, 400, '任务状态无效');
    if (assigneeId && !isProjectTeamMember(project, assigneeId)) {
      return fail(res, 400, '只能把任务分配给当前创作团队成员');
    }

    const assigneeChanged = (row.assignee_id || null) !== assigneeId;
    const statusChanged = row.status !== status;
    const t = nowIso();
    const completedAt = status === 'done' ? (row.completed_at || t) : null;
    db.transaction(() => {
      db.prepare(
        `UPDATE project_tasks
         SET title = ?, description = ?, status = ?, assignee_id = ?, due_date = ?,
             completed_at = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`
      ).run(
        title,
        description,
        status,
        assigneeId,
        dueDate || null,
        completedAt,
        t,
        row.id,
        project.id
      );
      if (assigneeChanged) {
        db.prepare('DELETE FROM project_task_paca_links WHERE project_task_id = ?').run(row.id);
      }
    })();
    if (assigneeChanged && assigneeId && assigneeId !== req.user.id) {
      notifyUser(
        assigneeId,
        req.user.id,
        `${req.user.username} 在《${project.name}》中向你分配了创作任务“${title}”。`,
        {
          kind: 'task',
          title: '创作任务已分配',
          projectId: project.id,
          action: 'tasks',
          targetId: row.id,
        }
      );
    }
    if (statusChanged) {
      notifyProjectParticipants(
        project.id,
        req.user.id,
        `${req.user.username} 将任务“${title}”更新为${PROJECT_TASK_STATUS_LABELS[status]}。`,
        {
          kind: 'task',
          title: '任务进度已更新',
          action: 'tasks',
          targetId: row.id,
        }
      );
    }
    const updated = getProjectTask(project.id, row.id, req.user);
    return res.json({
      ok: true,
      task: mapProjectTask(updated.row, req.user, updated.isTeamMember),
    });
  });

  app.post('/wf/api/projects/:id/collaboration/tasks/:taskId/claim', requireAuth, (req, res) => {
    const found = getProjectTask(req.params.id, req.params.taskId, req.user);
    if (!found) return fail(res, 404, '创作任务不存在');
    const { row, project, isTeamMember: teamMember } = found;
    if (!teamMember && !canManageProject(project, req.user)) {
      return fail(res, 403, '只有创作团队成员可以认领任务');
    }
    if (row.status === 'done') return fail(res, 409, '已完成任务不能重新认领');
    if (row.assignee_id && row.assignee_id !== req.user.id) {
      return fail(res, 409, '任务已经由其他成员负责');
    }
    const result = db.prepare(
      `UPDATE project_tasks
       SET assignee_id = ?, status = 'in_progress', completed_at = NULL, updated_at = ?
       WHERE id = ? AND project_id = ? AND (assignee_id IS NULL OR assignee_id = ?)
         AND status <> 'done'`
    ).run(req.user.id, nowIso(), row.id, project.id, req.user.id);
    if (!result.changes) return fail(res, 409, '任务状态已经变化，请刷新后重试');
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 认领了《${project.name}》中的任务“${row.title}”。`,
      {
        kind: 'task',
        title: '任务已被认领',
        action: 'tasks',
        targetId: row.id,
      }
    );
    const updated = getProjectTask(project.id, row.id, req.user);
    return res.json({
      ok: true,
      task: mapProjectTask(updated.row, req.user, updated.isTeamMember),
    });
  });

  app.delete('/wf/api/projects/:id/collaboration/tasks/:taskId', requireAuth, (req, res) => {
    const found = getProjectTask(req.params.id, req.params.taskId, req.user);
    if (!found) return fail(res, 404, '创作任务不存在');
    const { row, project, isTeamMember: teamMember } = found;
    const canDelete = canManageProject(project, req.user) ||
      (teamMember && row.created_by === req.user.id);
    if (!canDelete) return fail(res, 403, '只能由任务创建者或项目负责人删除任务');
    db.prepare('DELETE FROM project_tasks WHERE id = ? AND project_id = ?')
      .run(row.id, project.id);
    return res.json({ ok: true });
  });

  app.post(
    '/wf/api/projects/:id/collaboration/tasks/:taskId/paca',
    requireAuth,
    (req, res) => {
      const found = getProjectTask(req.params.id, req.params.taskId, req.user);
      if (!found) return fail(res, 404, '创作任务不存在');
      const { row, project, isTeamMember: teamMember } = found;
      if (!teamMember || row.assignee_id !== req.user.id) {
        return fail(res, 403, '只有当前任务负责人可以加入自己的 PACA');
      }
      if (row.status === 'done') return fail(res, 409, '已完成任务无需再加入 PACA');
      const date = String(req.body?.date || '').trim();
      const plannedScore = parseInteger(req.body?.plannedScore);
      if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
      if (plannedScore === null || plannedScore < 1 || plannedScore > 100) {
        return fail(res, 400, '任务分值应为 1 到 100 的整数');
      }
      const existingLink = db
        .prepare(
          `SELECT plan_date
           FROM project_task_paca_links
           WHERE project_task_id = ? AND user_id = ?`
        )
        .get(row.id, req.user.id);
      if (existingLink) {
        return fail(res, 409, `该任务已经加入 ${existingLink.plan_date} 的 PACA`);
      }
      const day = ensurePacaDay(date, req.user.id);
      const tasks = getPacaTasks(day.id);
      if (tasks.length >= MAX_PACA_TASKS_PER_DAY) {
        return fail(res, 409, `每天最多保存 ${MAX_PACA_TASKS_PER_DAY} 个任务`);
      }
      const total = tasks.reduce((sum, task) => sum + task.plannedScore, 0);
      if (total + plannedScore > 100) return fail(res, 409, '一天的计划总分不能超过 100 分');
      const nextOrder = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM paca_tasks WHERE day_id = ?')
        .get(day.id).n;
      const pacaTaskId = uuidv4();
      const t = nowIso();
      const sourceLine = `来自《${project.name}》协作任务`;
      const description = [sourceLine, String(row.description || '').trim()]
        .filter(Boolean)
        .join('\n')
        .slice(0, MAX_PACA_TASK_DESCRIPTION_LENGTH);
      try {
        db.transaction(() => {
          db.prepare(
            `INSERT INTO paca_tasks
             (id, day_id, title, description, planned_score, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            pacaTaskId,
            day.id,
            row.title,
            description,
            plannedScore,
            nextOrder,
            t,
            t
          );
          db.prepare(
            `INSERT INTO project_task_paca_links
             (project_task_id, paca_task_id, user_id, plan_date, created_at)
             VALUES (?, ?, ?, ?, ?)`
          ).run(row.id, pacaTaskId, req.user.id, date, t);
          invalidatePacaReport(day.id);
        })();
      } catch (error) {
        if (String(error?.message || '').includes('UNIQUE')) {
          return fail(res, 409, '该任务已经加入 PACA');
        }
        throw error;
      }
      return res.json({
        ok: true,
        id: pacaTaskId,
        date,
        day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date),
      });
    }
  );

  app.post('/wf/api/projects/:id/collaboration/recruitment', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '只有项目创建者或管理员可以设置招募');
    }
    const isOpen = req.body?.isOpen === true;
    const pitch = String(req.body?.pitch || '').trim();
    const rawRoles = Array.isArray(req.body?.roles)
      ? req.body.roles
      : String(req.body?.roles || '').split(/[,，、]/);
    const populatedRoles = rawRoles
      .map((item) => String(item || '').trim())
      .filter(Boolean);
    if (checkMaxLength(res, pitch, MAX_RECRUITMENT_PITCH_LENGTH, '招募说明')) return;
    if (populatedRoles.length > MAX_RECRUITMENT_ROLES) {
      return fail(res, 400, `招募角色最多填写 ${MAX_RECRUITMENT_ROLES} 项`);
    }
    if (populatedRoles.some((role) => role.length > MAX_RECRUITMENT_ROLE_LENGTH)) {
      return fail(res, 400, `每个招募角色不能超过 ${MAX_RECRUITMENT_ROLE_LENGTH} 个字符`);
    }
    const roles = normalizeRecruitmentRoles(populatedRoles);
    if (isOpen && !pitch && !roles.length) {
      return fail(res, 400, '开放招募时请填写招募说明或所需角色');
    }
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_recruitment
       (project_id, is_open, pitch, roles, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id) DO UPDATE SET
         is_open = excluded.is_open,
         pitch = excluded.pitch,
         roles = excluded.roles,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`
    ).run(project.id, isOpen ? 1 : 0, pitch, JSON.stringify(roles), req.user.id, t);
    if (req.user.role === 'admin' && project.creator_id !== req.user.id) {
      writeAudit(req.user.id, 'update_project_recruitment', 'project', project.id, {
        isOpen,
      });
    }
    return res.json({
      ok: true,
      recruitment: getProjectRecruitment(project.id),
    });
  });

  app.post('/wf/api/projects/:id/collaboration/applications', requireAuth, (req, res) => {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id,
                COALESCE(pr.is_open, 0) AS recruitment_open,
                COALESCE(pr.roles, '[]') AS recruitment_roles
         FROM projects p
         LEFT JOIN project_recruitment pr ON pr.project_id = p.id
         WHERE p.id = ?`
      )
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (!project.creator_id) return fail(res, 409, '项目当前没有可处理申请的创建者');
    if (project.creator_id === req.user.id) return fail(res, 400, '不能申请加入自己创建的项目');
    if (project.status !== 'in_progress') return fail(res, 409, '已完成项目不再接受申请');
    if (project.recruitment_open !== 1) return fail(res, 409, '项目当前没有开放招募');
    const member = db
      .prepare('SELECT 1 FROM project_team_members WHERE project_id = ? AND user_id = ?')
      .get(project.id, req.user.id);
    if (member) return fail(res, 409, '你已经在这个创作团队中');
    const teamCount = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_team_members WHERE project_id = ?')
        .get(project.id).count || 0
    ) + 1;
    if (teamCount >= MAX_PROJECT_TEAM_MEMBERS) return fail(res, 409, '创作团队人数已满');
    const existing = db
      .prepare(
        `SELECT 1 FROM project_collaboration_requests
         WHERE project_id = ? AND requester_id = ? AND request_type = 'application'
           AND status = 'pending'`
      )
      .get(project.id, req.user.id);
    if (existing) return fail(res, 409, '你已经提交过申请，请等待项目方处理');
    const offeredRoles = normalizeRecruitmentRoles(project.recruitment_roles);
    const role = String(req.body?.role || offeredRoles[0] || '协作者').trim();
    const message = String(req.body?.message || '').trim();
    if (!role) return fail(res, 400, '请选择希望承担的角色');
    if (checkMaxLength(res, role, MAX_RECRUITMENT_ROLE_LENGTH, '申请角色')) return;
    if (offeredRoles.length && !offeredRoles.includes(role)) {
      return fail(res, 400, '请选择项目正在招募的角色');
    }
    if (checkMaxLength(res, message, MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH, '申请说明')) return;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_collaboration_requests
       (id, project_id, requester_id, recipient_id, request_type, role, message,
        status, created_at, updated_at, responded_by, responded_at)
       VALUES (?, ?, ?, ?, 'application', ?, ?, 'pending', ?, ?, NULL, NULL)`
    ).run(id, project.id, req.user.id, project.creator_id, role, message, t, t);
    notifyUser(
      project.creator_id,
      req.user.id,
      `${req.user.username} 申请以“${role}”身份加入《${project.name}》创作团队。`,
      {
        kind: 'collaboration',
        title: '新的团队加入申请',
        projectId: project.id,
        action: 'community',
        targetId: id,
      }
    );
    return res.json({ ok: true, id });
  });

  app.post('/wf/api/projects/:id/collaboration/invitations', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, status, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '只有项目创建者或管理员可以发出邀请');
    }
    if (project.status !== 'in_progress') return fail(res, 409, '已完成项目不能邀请新成员');
    const targetUserId = String(req.body?.targetUserId || '').trim();
    if (!targetUserId) return fail(res, 400, '请选择要邀请的创作者');
    if (targetUserId === project.creator_id) return fail(res, 400, '项目创建者已经在团队中');
    const target = db
      .prepare(
        `SELECT u.id, u.username, COALESCE(cp.collaboration_status, 'open') AS collaboration_status
         FROM users u
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE u.id = ? AND u.deleted_at IS NULL`
      )
      .get(targetUserId);
    if (!target) return fail(res, 404, '创作者不存在');
    if (target.collaboration_status === 'unavailable') {
      return fail(res, 409, '对方当前标记为暂不合作');
    }
    const member = db
      .prepare('SELECT 1 FROM project_team_members WHERE project_id = ? AND user_id = ?')
      .get(project.id, target.id);
    if (member) return fail(res, 409, '对方已经在这个创作团队中');
    const teamCount = Number(
      db.prepare('SELECT COUNT(*) AS count FROM project_team_members WHERE project_id = ?')
        .get(project.id).count || 0
    ) + 1;
    if (teamCount >= MAX_PROJECT_TEAM_MEMBERS) return fail(res, 409, '创作团队人数已满');
    const existing = db
      .prepare(
        `SELECT 1 FROM project_collaboration_requests
         WHERE project_id = ? AND recipient_id = ? AND request_type = 'invitation'
           AND status = 'pending'`
      )
      .get(project.id, target.id);
    if (existing) return fail(res, 409, '已经向这位创作者发出邀请');
    const role = String(req.body?.role || '协作者').trim();
    const message = String(req.body?.message || '').trim();
    if (!role) return fail(res, 400, '请填写邀请角色');
    if (checkMaxLength(res, role, MAX_RECRUITMENT_ROLE_LENGTH, '邀请角色')) return;
    if (checkMaxLength(res, message, MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH, '邀请说明')) return;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_collaboration_requests
       (id, project_id, requester_id, recipient_id, request_type, role, message,
        status, created_at, updated_at, responded_by, responded_at)
       VALUES (?, ?, ?, ?, 'invitation', ?, ?, 'pending', ?, ?, NULL, NULL)`
    ).run(id, project.id, req.user.id, target.id, role, message, t, t);
    notifyUser(
      target.id,
      req.user.id,
      `${req.user.username} 邀请你以“${role}”身份加入《${project.name}》创作团队。`,
      {
        kind: 'collaboration',
        title: '新的创作团队邀请',
        projectId: project.id,
        action: 'community',
        targetId: id,
      }
    );
    return res.json({ ok: true, id });
  });

  app.post(
    '/wf/api/projects/:id/collaboration/requests/:requestId/respond',
    requireAuth,
    (req, res) => {
      const request = db
        .prepare(
          `SELECT r.*, p.name AS project_name, p.creator_id
           FROM project_collaboration_requests r
           JOIN projects p ON p.id = r.project_id
           WHERE r.id = ? AND r.project_id = ?`
        )
        .get(req.params.requestId, req.params.id);
      if (!request) return fail(res, 404, '合作请求不存在');
      if (request.status !== 'pending') return fail(res, 409, '这条合作请求已经处理');
      const canManage = req.user.role === 'admin' || request.creator_id === req.user.id;
      const canRespond = request.request_type === 'application'
        ? canManage
        : request.recipient_id === req.user.id;
      if (!canRespond) return fail(res, 403, '你不能处理这条合作请求');
      const decision = String(req.body?.decision || '').trim();
      if (!['accept', 'decline'].includes(decision)) {
        return fail(res, 400, '处理结果无效');
      }
      const newStatus = decision === 'accept' ? 'accepted' : 'declined';
      const memberId = request.request_type === 'application'
        ? request.requester_id
        : request.recipient_id;
      const t = nowIso();
      const tx = db.transaction(() => {
        if (newStatus === 'accepted') {
          const count = Number(
            db.prepare('SELECT COUNT(*) AS count FROM project_team_members WHERE project_id = ?')
              .get(request.project_id).count || 0
          ) + 1;
          if (count >= MAX_PROJECT_TEAM_MEMBERS) {
            const error = new Error('创作团队人数已满');
            error.statusCode = 409;
            throw error;
          }
          if (memberId !== request.creator_id) {
            db.prepare(
              `INSERT INTO project_team_members
               (project_id, user_id, role, added_by, joined_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(project_id, user_id) DO UPDATE SET
                 role = excluded.role`
            ).run(request.project_id, memberId, request.role || '协作者', req.user.id, t);
          }
          db.prepare(
            `UPDATE project_collaboration_requests
             SET status = 'declined', updated_at = ?, responded_by = ?, responded_at = ?
             WHERE project_id = ? AND id <> ? AND status = 'pending'
               AND (
                 (request_type = 'application' AND requester_id = ?) OR
                 (request_type = 'invitation' AND recipient_id = ?)
               )`
          ).run(t, req.user.id, t, request.project_id, request.id, memberId, memberId);
        }
        db.prepare(
          `UPDATE project_collaboration_requests
           SET status = ?, updated_at = ?, responded_by = ?, responded_at = ?
           WHERE id = ?`
        ).run(newStatus, t, req.user.id, t, request.id);
      });
      try {
        tx();
      } catch (error) {
        if (error.statusCode) return fail(res, error.statusCode, error.message);
        throw error;
      }
      notifyUser(
        request.requester_id,
        req.user.id,
        `你关于《${request.project_name}》的${COLLABORATION_REQUEST_LABELS[request.request_type]}已${newStatus === 'accepted' ? '接受' : '拒绝'}。`,
        {
          kind: 'collaboration',
          title: newStatus === 'accepted' ? '合作请求已接受' : '合作请求已拒绝',
          projectId: request.project_id,
          action: newStatus === 'accepted' ? 'project' : 'community',
          targetId: request.id,
        }
      );
      return res.json({ ok: true, status: newStatus });
    }
  );

  app.delete(
    '/wf/api/projects/:id/collaboration/requests/:requestId',
    requireAuth,
    (req, res) => {
      const request = db
        .prepare(
          `SELECT r.*, p.name AS project_name
           FROM project_collaboration_requests r
           JOIN projects p ON p.id = r.project_id
           WHERE r.id = ? AND r.project_id = ?`
        )
        .get(req.params.requestId, req.params.id);
      if (!request) return fail(res, 404, '合作请求不存在');
      if (request.requester_id !== req.user.id) return fail(res, 403, '只能撤回自己发出的请求');
      if (request.status !== 'pending') return fail(res, 409, '这条合作请求已经处理');
      const t = nowIso();
      db.prepare(
        `UPDATE project_collaboration_requests
         SET status = 'withdrawn', updated_at = ?, responded_by = ?, responded_at = ?
         WHERE id = ?`
      ).run(t, req.user.id, t, request.id);
      notifyUser(
        request.recipient_id,
        req.user.id,
        `${req.user.username} 已撤回关于《${request.project_name}》的合作请求。`,
        {
          kind: 'collaboration',
          title: '合作请求已撤回',
          projectId: request.project_id,
          action: 'community',
          targetId: request.id,
        }
      );
      return res.json({ ok: true });
    }
  );

  app.delete('/wf/api/projects/:id/collaboration/team/:userId', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '只有项目创建者或管理员可以管理团队');
    }
    if (req.params.userId === project.creator_id) return fail(res, 400, '不能移除项目发起人');
    let result;
    db.transaction(() => {
      db.prepare(
        `DELETE FROM project_task_paca_links
         WHERE project_task_id IN (
           SELECT id FROM project_tasks
           WHERE project_id = ? AND assignee_id = ? AND status <> 'done'
         )`
      ).run(project.id, req.params.userId);
      db.prepare(
        `UPDATE project_tasks
         SET assignee_id = NULL, status = 'todo', completed_at = NULL, updated_at = ?
         WHERE project_id = ? AND assignee_id = ? AND status <> 'done'`
      ).run(nowIso(), project.id, req.params.userId);
      result = db
        .prepare('DELETE FROM project_team_members WHERE project_id = ? AND user_id = ?')
        .run(project.id, req.params.userId);
    })();
    if (!result.changes) return fail(res, 404, '团队成员不存在');
    notifyUser(
      req.params.userId,
      req.user.id,
      `你已被移出《${project.name}》创作团队；公开接力与已有署名不受影响。`,
      {
        kind: 'collaboration',
        title: '创作团队成员变更',
        projectId: project.id,
        action: 'community',
      }
    );
    if (req.user.role === 'admin' && project.creator_id !== req.user.id) {
      writeAudit(req.user.id, 'remove_project_team_member', 'project', project.id, {
        userId: req.params.userId,
      });
    }
    return res.json({ ok: true });
  });
}

module.exports = { registerProjectsCollaborationRoutes };
