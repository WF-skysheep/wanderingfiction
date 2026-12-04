const {
  MAX_CONTINUATION_LENGTH,
  MAX_HANDOFF_FIELD_LENGTH,
  MAX_MESSAGE_LENGTH,
  nowIso,
  fail,
  asyncHandler,
  checkMaxLength,
  normalizeHandoff,
  hasHandoffContent,
  cleanMessageData,
} = require('../wf-shared');

function registerWritingAdminRoutes(app, ctx) {
  const {
    db,
    provider,
    aiLimiter,
    requireAuth,
    requireAdmin,
    mapWritingDraft,
    getWritingDraft,
    saveWritingDraft,
    deleteWritingDraft,
    validateWritableOutlineNode,
    notifyUser,
    notifyProjectParticipants,
    notifyProjectSubscribers,
    getUserMessages,
    writeAudit,
    notifyUserByProject,
    getProjectWritingContext,
    buildWritingContextAIText,
    claimProjectTx,
    continueProjectTx,
  } = ctx;

  app.get('/wf/api/projects/:id/writing-context', requireAuth, (req, res) => {
    const context = getProjectWritingContext(req.params.id, req.user);
    if (!context) return fail(res, 404, '项目不存在');
    return res.json({ context });
  });

  app.post(
    '/wf/api/projects/:id/handoff-draft',
    aiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const project = db
        .prepare('SELECT id, status, current_writer_id FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return fail(res, 404, '项目不存在');
      if (project.status === 'completed') return fail(res, 409, '项目已完成，不可生成交接单');
      if (project.current_writer_id !== req.user.id) {
        return fail(res, 409, '只有当前执笔者可以生成交接单');
      }
      const content = String(req.body?.content || '').trim();
      if (!content) return fail(res, 400, '请先写下本次续写正文');
      if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '续写内容')) return;
      if (typeof provider.generateContinuationHandoff !== 'function') {
        return fail(res, 503, '当前 AI 服务不支持整理交接单');
      }
      const context = getProjectWritingContext(project.id, req.user);
      const handoff = normalizeHandoff(await provider.generateContinuationHandoff({
        content,
        context: buildWritingContextAIText(context),
      }));
      if (!hasHandoffContent(handoff)) return fail(res, 502, 'AI 未生成有效交接单');
      return res.json({ handoff, provider: provider.name });
    })
  );

  app.get('/wf/api/projects/:id/draft', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    return res.json({
      draft: mapWritingDraft(
        getWritingDraft(req.user.id, 'continuation', project.id)
      ),
    });
  });

  app.post('/wf/api/projects/:id/draft', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, status, current_writer_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (project.status === 'completed') return fail(res, 409, '项目已完成，不可保存续写草稿');
    if (project.current_writer_id !== req.user.id) {
      return fail(res, 409, '只有当前执笔者可以同步这份续写草稿');
    }
    const content = String(req.body?.content || '');
    if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '续写内容')) return;
    const handoff = normalizeHandoff(req.body?.handoff, false);
    const outlineNodeId = String(req.body?.outlineNodeId || '').trim();
    const completeOutlineNode = req.body?.completeOutlineNode === true;
    if (checkMaxLength(res, handoff.progress, MAX_HANDOFF_FIELD_LENGTH, '本段推进')) return;
    if (checkMaxLength(res, handoff.openThreads, MAX_HANDOFF_FIELD_LENGTH, '未解线索')) return;
    if (checkMaxLength(res, handoff.nextSuggestion, MAX_HANDOFF_FIELD_LENGTH, '下一棒建议')) return;
    const outlineValidation = validateWritableOutlineNode(
      project.id,
      outlineNodeId,
      completeOutlineNode
    );
    if (!outlineValidation.ok) return fail(res, 400, outlineValidation.error);
    if (!content && !hasHandoffContent(handoff) && !outlineNodeId) {
      deleteWritingDraft(req.user.id, 'continuation', project.id);
      return res.json({ ok: true, draft: null });
    }
    const draft = saveWritingDraft({
      ownerId: req.user.id,
      type: 'continuation',
      projectId: project.id,
      content,
      handoff,
      outlineNodeId: outlineValidation.node?.id || null,
      completeOutlineNode,
    });
    return res.json({ ok: true, draft: mapWritingDraft(draft) });
  });

  app.delete('/wf/api/projects/:id/draft', requireAuth, (req, res) => {
    deleteWritingDraft(req.user.id, 'continuation', req.params.id);
    return res.json({ ok: true });
  });

  app.post('/wf/api/projects/:id/claim', requireAuth, (req, res) => {
    const result = claimProjectTx(req.params.id, req.user.id);
    if (!result.ok) return fail(res, result.code, result.error);
    return res.json({ ok: true });
  });

  app.post('/wf/api/projects/:id/continue', requireAuth, (req, res) => {
    const content = String(req.body?.content || '').trim();
    if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '续写内容')) return;
    const handoff = normalizeHandoff(req.body?.handoff);
    const outlineNodeId = String(req.body?.outlineNodeId || '').trim();
    const completeOutlineNode = req.body?.completeOutlineNode === true;
    if (checkMaxLength(res, handoff.progress, MAX_HANDOFF_FIELD_LENGTH, '本段推进')) return;
    if (checkMaxLength(res, handoff.openThreads, MAX_HANDOFF_FIELD_LENGTH, '未解线索')) return;
    if (checkMaxLength(res, handoff.nextSuggestion, MAX_HANDOFF_FIELD_LENGTH, '下一棒建议')) return;
    if (!content && hasHandoffContent(handoff)) {
      return fail(res, 400, '交接单需要随正文一起提交');
    }
    if (!content && (outlineNodeId || completeOutlineNode)) {
      return fail(res, 400, '大纲节点需要随正文一起提交');
    }
    const result = continueProjectTx(
      req.params.id,
      req.user.id,
      content,
      handoff,
      outlineNodeId,
      completeOutlineNode
    );
    if (!result.ok) return fail(res, result.code, result.error);
    if (result.added) {
      const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
      if (project) {
        const linkedOutline = result.outlineNodeId
          ? db.prepare('SELECT title FROM project_outline_nodes WHERE id = ?')
            .get(result.outlineNodeId)
          : null;
        const updateText = `${req.user.username} 为《${project.name}》提交了新的续写` +
          `${linkedOutline
            ? `，${result.completedOutlineNode ? '完成' : '推进'}了大纲节点“${linkedOutline.title}”`
            : ''}，接力笔已经释放。`;
        notifyProjectParticipants(
          project.id,
          req.user.id,
          updateText,
          {
            kind: 'continuation',
            title: '故事有了新段落',
            action: 'project',
          }
        );
        notifyProjectSubscribers(
          project.id,
          req.user.id,
          updateText,
          {
            kind: 'continuation',
            title: '追更作品有了新段落',
            action: 'project',
          }
        );
      }
    }
    return res.json({
      ok: true,
      addedContent: result.added,
      outlineNodeId: result.outlineNodeId,
      completedOutlineNode: result.completedOutlineNode,
    });
  });

  app.post('/wf/api/projects/:id/complete', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id, name, creator_id, status FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const can = req.user.role === 'admin' || project.creator_id === req.user.id;
    if (!can) return fail(res, 403, '仅创建者或管理员可完成项目');

    db.prepare('UPDATE projects SET status = ?, current_writer_id = NULL, updated_at = ? WHERE id = ?').run(
      'completed',
      nowIso(),
      project.id
    );
    db.prepare(
      `DELETE FROM writing_drafts
       WHERE draft_type = 'continuation' AND project_id = ?`
    ).run(project.id);
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `${req.user.username} 已将《${project.name}》标记为完结。`,
      {
        kind: 'project',
        title: '项目已经完结',
        action: 'project',
      }
    );
    notifyProjectSubscribers(
      project.id,
      req.user.id,
      `你追更的《${project.name}》已经完结。`,
      {
        kind: 'project',
        title: '追更作品已经完结',
        action: 'project',
      }
    );

    if (req.user.role === 'admin' && project.creator_id) {
      writeAudit(req.user.id, 'force_complete_project', 'project', project.id, {});
    }

    res.json({ ok: true });
  });

  app.post('/wf/api/projects/:id/reopen', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    db.prepare('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?').run('in_progress', nowIso(), project.id);
    writeAudit(req.user.id, 'reopen_project', 'project', project.id, {});
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `管理员已将《${project.name}》重新开放续写。`,
      {
        kind: 'project',
        title: '项目已重新开放',
        action: 'project',
      }
    );
    notifyProjectSubscribers(
      project.id,
      req.user.id,
      `你追更的《${project.name}》已重新开放续写。`,
      {
        kind: 'project',
        title: '追更作品重新开放',
        action: 'project',
      }
    );
    res.json({ ok: true });
  });

  app.delete('/wf/api/projects/:id', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id, creator_id FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '普通用户只能删除自己创建的项目');
    }

    const creatorId = project.creator_id;
    db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
    if (req.user.role === 'admin') {
      writeAudit(req.user.id, 'force_delete_project', 'project', project.id, {});
      if (creatorId) {
        notifyUser(creatorId, req.user.id, '管理员已删除你的流浪小说项目。', {
          kind: 'project',
          title: '项目已删除',
        });
      }
    }
    return res.json({ ok: true });
  });

  app.delete('/wf/api/continuations/:id', requireAuth, (req, res) => {
    const line = db.prepare(
      'SELECT id, project_id, author_id, outline_node_id, seq FROM continuations WHERE id = ?'
    ).get(req.params.id);
    if (!line) return fail(res, 404, '续写不存在');

    const removeLine = db.transaction(() => {
      db.prepare('DELETE FROM continuations WHERE id = ?').run(line.id);
      if (!line.outline_node_id) return;
      const remaining = Number(
        db.prepare(
          'SELECT COUNT(*) AS count FROM continuations WHERE outline_node_id = ?'
        ).get(line.outline_node_id).count || 0
      );
      if (remaining === 0) {
        db.prepare(
          `UPDATE project_outline_nodes
           SET status = CASE WHEN status = 'drafted' THEN 'writing' ELSE status END,
               updated_at = ?
           WHERE id = ? AND project_id = ?`
        ).run(nowIso(), line.outline_node_id, line.project_id);
      }
    });

    if (req.user.role === 'admin') {
      removeLine();
      writeAudit(req.user.id, 'delete_any_continuation', 'continuation', line.id, { projectId: line.project_id });
      return res.json({ ok: true });
    }

    if (line.author_id !== req.user.id) return fail(res, 403, '只能删除自己的续写');

    const latest = db.prepare('SELECT id FROM continuations WHERE project_id = ? ORDER BY seq DESC LIMIT 1').get(line.project_id);
    if (!latest || latest.id !== line.id) {
      return fail(res, 409, '该续写已被后续覆盖，不能删除');
    }

    removeLine();
    return res.json({ ok: true });
  });

  app.get('/wf/api/messages/unread-count', requireAuth, (req, res) => {
    cleanMessageData(db);
    const row = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND is_read = 0').get(req.user.id);
    res.json({ unreadCount: row.c });
  });

  app.get('/wf/api/messages', requireAuth, (req, res) => {
    cleanMessageData(db);
    res.json({ messages: getUserMessages(req.user.id) });
  });

  app.post('/wf/api/messages/:id/read', requireAuth, (req, res) => {
    const result = db.prepare(
      `UPDATE messages
       SET is_read = 1, read_at = COALESCE(read_at, ?)
       WHERE id = ? AND user_id = ?`
    ).run(nowIso(), req.params.id, req.user.id);
    if (!result.changes) return fail(res, 404, '消息不存在');
    res.json({ ok: true });
  });

  app.post('/wf/api/messages/mark-all-read', requireAuth, (req, res) => {
    db.prepare('UPDATE messages SET is_read = 1, read_at = ? WHERE user_id = ? AND is_read = 0').run(nowIso(), req.user.id);
    res.json({ ok: true });
  });

  app.get('/wf/api/admin/users', requireAdmin, (_req, res) => {
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.created_at,
                (SELECT COUNT(*) FROM projects p WHERE p.creator_id = u.id) AS project_count
         FROM users u
         ORDER BY u.created_at DESC`
      )
      .all();
    res.json({ users });
  });

  app.post('/wf/api/admin/messages', requireAdmin, (req, res) => {
    const toUserId = String(req.body?.toUserId || '');
    const content = String(req.body?.content || '').trim();
    if (!toUserId) return fail(res, 400, 'toUserId 不能为空');
    if (!content) return fail(res, 400, '消息内容不能为空');
    if (checkMaxLength(res, content, MAX_MESSAGE_LENGTH, '消息内容')) return;

    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(toUserId);
    if (!user) return fail(res, 404, '用户不存在');

    notifyUser(toUserId, req.user.id, content, {
      kind: 'system',
      title: '管理员通知',
    });

    writeAudit(req.user.id, 'send_message', 'user', toUserId, { content });
    res.json({ ok: true });
  });

  app.delete('/wf/api/admin/users/:id', requireAdmin, (req, res) => {
    const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id);
    if (!user) return fail(res, 404, '用户不存在');
    if (user.role === 'admin') return fail(res, 400, '不能删除管理员账号');

    const tx = db.transaction(() => {
      db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
      writeAudit(req.user.id, 'delete_user', 'user', user.id, {});
    });
    tx();
    res.json({ ok: true });
  });

  app.get('/wf/api/admin/projects', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.created_at, p.updated_at, p.current_writer_id, p.is_pinned, p.pinned_at,
                u.username AS creator_name, w.username AS writer_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id
         LEFT JOIN users w ON w.id = p.current_writer_id
         ORDER BY p.is_pinned DESC, p.pinned_at ASC, p.updated_at DESC`
      )
      .all();
    res.json({ projects: rows });
  });

  app.delete('/wf/api/admin/projects/:id', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, creator_id FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    const creatorId = project.creator_id;
    db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
    writeAudit(req.user.id, 'force_delete_project', 'project', project.id, {});
    if (creatorId) {
      notifyUser(creatorId, req.user.id, '管理员已强制删除你的项目。', {
        kind: 'project',
        title: '项目已删除',
      });
    }
    res.json({ ok: true });
  });

  app.post('/wf/api/admin/projects/:id/complete', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    db.prepare('UPDATE projects SET status = ?, current_writer_id = NULL, updated_at = ? WHERE id = ?').run('completed', nowIso(), project.id);
    db.prepare(
      `DELETE FROM writing_drafts
       WHERE draft_type = 'continuation' AND project_id = ?`
    ).run(project.id);
    writeAudit(req.user.id, 'force_complete_project', 'project', project.id, {});
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `管理员已将《${project.name}》标记为完结。`,
      {
        kind: 'project',
        title: '项目已经完结',
        action: 'project',
      }
    );
    notifyProjectSubscribers(
      project.id,
      req.user.id,
      `你追更的《${project.name}》已经完结。`,
      {
        kind: 'project',
        title: '追更作品已经完结',
        action: 'project',
      }
    );
    res.json({ ok: true });
  });

  app.post('/wf/api/admin/projects/:id/reopen', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    db.prepare('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?').run('in_progress', nowIso(), project.id);
    writeAudit(req.user.id, 'reopen_project', 'project', project.id, {});
    notifyProjectParticipants(
      project.id,
      req.user.id,
      `管理员已将《${project.name}》重新开放续写。`,
      {
        kind: 'project',
        title: '项目已重新开放',
        action: 'project',
      }
    );
    notifyProjectSubscribers(
      project.id,
      req.user.id,
      `你追更的《${project.name}》已重新开放续写。`,
      {
        kind: 'project',
        title: '追更作品重新开放',
        action: 'project',
      }
    );
    res.json({ ok: true });
  });

  app.post('/wf/api/admin/projects/:id/release-writer', requireAdmin, (req, res) => {
    const project = db
      .prepare('SELECT id, name, current_writer_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (!project.current_writer_id) return fail(res, 409, '当前项目没有用户持有续写权');

    const releasedUser = db
      .prepare('SELECT id, username FROM users WHERE id = ?')
      .get(project.current_writer_id);

    db.prepare(
      'UPDATE projects SET current_writer_id = NULL, lock_version = lock_version + 1, updated_at = ? WHERE id = ?'
    ).run(nowIso(), project.id);

    writeAudit(req.user.id, 'force_release_writer', 'project', project.id, {
      releasedUserId: project.current_writer_id,
      releasedUsername: releasedUser?.username || null,
    });

    notifyUser(
      project.current_writer_id,
      req.user.id,
      '管理员已强制释放你当前持有的续写权，请重新进入项目领取。',
      {
        kind: 'project',
        title: '续写权已释放',
        projectId: project.id,
        action: 'project',
      }
    );

    res.json({ ok: true, releasedUserId: project.current_writer_id, releasedUsername: releasedUser?.username || null });
  });

  app.post('/wf/api/admin/projects/:id/pin', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, creator_id, is_pinned FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (Number(project.is_pinned) === 1) return res.json({ ok: true, pinned: true });

    db.prepare('UPDATE projects SET is_pinned = 1, pinned_at = ?, updated_at = ? WHERE id = ?')
      .run(nowIso(), nowIso(), project.id);

    writeAudit(req.user.id, 'pin_project', 'project', project.id, {});
    notifyUserByProject(project.id, req.user.id, '管理员已将你的项目置顶。');
    res.json({ ok: true, pinned: true });
  });

  app.post('/wf/api/admin/projects/:id/unpin', requireAdmin, (req, res) => {
    const project = db.prepare('SELECT id, creator_id, is_pinned FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (Number(project.is_pinned) !== 1) return res.json({ ok: true, pinned: false });

    db.prepare('UPDATE projects SET is_pinned = 0, pinned_at = NULL, updated_at = ? WHERE id = ?')
      .run(nowIso(), project.id);

    writeAudit(req.user.id, 'unpin_project', 'project', project.id, {});
    notifyUserByProject(project.id, req.user.id, '管理员已取消你项目的置顶状态。');
    res.json({ ok: true, pinned: false });
  });

  app.get('/wf/api/projects/:id/export.txt', requireAdmin, (req, res) => {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.created_at, u.username AS creator_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id
         WHERE p.id = ?`
      )
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    const lines = db
      .prepare(
        `SELECT c.content, c.created_at, u.username AS author_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id
         WHERE c.project_id = ?
         ORDER BY c.seq ASC`
      )
      .all(project.id);

    const chunks = [];
    chunks.push('项目名: ' + project.name);
    chunks.push('状态: ' + project.status);
    chunks.push('创建者: ' + (project.creator_name || '已删除用户'));
    chunks.push('创建时间: ' + project.created_at);
    chunks.push('');
    chunks.push('续写内容:');
    lines.forEach((line, index) => {
      chunks.push('[' + (index + 1) + '] 作者: ' + (line.author_name || '已删除用户'));
      chunks.push('时间: ' + line.created_at);
      chunks.push('内容: ' + line.content);
      chunks.push('');
    });

    const filename = encodeURIComponent(project.name + '.txt');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + filename);
    res.send(chunks.join('\n'));
  });

  app.get('/wf/api/admin/audit-logs', requireAdmin, (_req, res) => {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200').all();
    res.json({ logs });
  });
}

module.exports = { registerWritingAdminRoutes };
