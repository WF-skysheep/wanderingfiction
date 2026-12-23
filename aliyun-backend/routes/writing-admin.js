const { v5: uuidv5 } = require('uuid');
const {
  MAX_CONTINUATION_LENGTH,
  MAX_HANDOFF_NOTE_LENGTH,
  MAX_MESSAGE_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  nowIso,
  parseInteger,
  fail,
  checkMaxLength,
  checkMaxEffectiveLength,
  cleanMessageData,
  visibleName,
} = require('../wf-shared');

function encodeRfc5987(value) {
  return encodeURIComponent(String(value || ''))
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function registerWritingAdminRoutes(app, ctx) {
  const {
    db,
    requireAuth,
    requireAdmin,
    writingWriteLimiter,
    writingDraftSnapshot,
    writingDraftConflict,
    saveWritingDraft,
    deleteWritingDraft,
    notifyUser,
    notifyProjectParticipants,
    notifyProjectSubscribers,
    getUserMessages,
    writeAudit,
    notifyUserByProject,
    claimProjectTx,
    continueProjectTx,
    releaseExpiredWriterLocks,
    syncUserWritingAwards,
    projectHasOtherAuthors,
    snapshotProjectLegacyWorldbookNotesByOwner,
    syncWorldbookLegacyLinkedProject,
    getProjectBoostFields,
    triggerLinkedLifeTasks,
  } = ctx;

  function changedWriter(req, project) {
    if (req.body?.ifLockVersion === undefined || req.body.ifLockVersion === project.lock_version) return null;
    return { ok: false, code: 409, error: '续写状态已变化，请查看最新正文和执笔人，再确认操作' };
  }

  function completeProjectHandler(req, res, { adminMode = false } = {}) {
    const completeTx = db.transaction(() => {
      const project = db
        .prepare('SELECT id, name, creator_id, status, current_writer_id, lock_version FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return { ok: false, code: 404, error: '项目不存在' };
      const can = adminMode || req.user.role === 'admin' || project.creator_id === req.user.id;
      if (!can) return { ok: false, code: 403, error: '仅创建者或管理员可完成项目' };
      if (project.status === 'completed') {
        return { ok: true, alreadyCompleted: true, project };
      }
      const stale = changedWriter(req, project);
      if (stale) return stale;

      const t = nowIso();
      db.prepare(
        `UPDATE projects
         SET status = 'completed',
             current_writer_id = NULL,
             claimed_at = NULL,
             lock_version = CASE WHEN current_writer_id IS NOT NULL THEN lock_version + 1 ELSE lock_version END,
             updated_at = ?
         WHERE id = ?`
      ).run(t, project.id);
      // Closing the public story ends the turn, but does not discard anyone's private writing.

      if (adminMode || (req.user.role === 'admin' && project.creator_id !== req.user.id)) {
        writeAudit(req.user.id, 'force_complete_project', 'project', project.id, {});
      }
      return { ok: true, alreadyCompleted: false, project };
    });

    const outcome = completeTx.immediate();
    if (!outcome.ok) return fail(res, outcome.code, outcome.error);
    if (outcome.alreadyCompleted) {
      return res.json({ ok: true, alreadyCompleted: true });
    }

    const { project } = outcome;
    const writer = project.current_writer_id;
    if (writer && writer !== req.user.id) {
      notifyUser(writer, req.user.id,
        `《${project.name}》已完结，续写权已释放。保存过的续写草稿可在作品页取回。`,
        { projectId: project.id, kind: 'project', title: '执笔中的作品已完结', action: 'project' });
    }
    notifyProjectParticipants(
      project.id,
      req.user.id,
      adminMode
        ? `管理员已将《${project.name}》标记为完结。`
        : `${req.user.username} 已将《${project.name}》标记为完结。`,
      {
        kind: 'project',
        title: '项目已经完结',
        action: 'project',
      }, [writer]
    );
    notifyProjectSubscribers(
      project.id,
      req.user.id,
      `你追更的《${project.name}》已经完结。`,
      {
        kind: 'project',
        title: '追更作品已经完结',
        action: 'project',
      }, [writer]
    );
    return res.json({ ok: true });
  }

  function reopenProjectHandler(req, res) {
    const reopenTx = db.transaction(() => {
      const project = db
        .prepare('SELECT id, name, status FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return { ok: false, code: 404, error: '项目不存在' };
      if (project.status === 'in_progress') {
        return { ok: true, alreadyOpen: true, project };
      }

      db.prepare('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?')
        .run('in_progress', nowIso(), project.id);
      writeAudit(req.user.id, 'reopen_project', 'project', project.id, {});
      return { ok: true, alreadyOpen: false, project };
    });

    const outcome = reopenTx.immediate();
    if (!outcome.ok) return fail(res, outcome.code, outcome.error);
    if (outcome.alreadyOpen) {
      return res.json({ ok: true, alreadyOpen: true });
    }

    const { project } = outcome;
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
    return res.json({ ok: true });
  }

  function deleteProjectHandler(req, res, { adminMode = false } = {}) {
    const deleteTx = db.transaction(() => {
      const project = db
        .prepare('SELECT id, creator_id, worldbook_id, lock_version FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return { ok: false, code: 404, error: '项目不存在' };

      const isAdminAction = adminMode || req.user.role === 'admin';
      if (!isAdminAction && project.creator_id !== req.user.id) {
        return { ok: false, code: 403, error: '普通用户只能删除自己创建的项目' };
      }
      const stale = changedWriter(req, project);
      if (stale) return stale;
      if (!isAdminAction && projectHasOtherAuthors(project.id)) {
        return { ok: false, code: 409, error: '该作品已有多作者参与接力，不可由个人直接删除' };
      }

      db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
      if (project.worldbook_id) {
        syncWorldbookLegacyLinkedProject(project.worldbook_id);
      }
      if (isAdminAction) {
        writeAudit(req.user.id, 'force_delete_project', 'project', project.id, {});
      }
      return { ok: true, project, isAdminAction };
    });

    const outcome = deleteTx.immediate();
    if (!outcome.ok) return fail(res, outcome.code, outcome.error);

    if (outcome.isAdminAction && outcome.project.creator_id && outcome.project.creator_id !== req.user.id) {
      notifyUser(
        outcome.project.creator_id,
        req.user.id,
        adminMode ? '管理员已强制删除你的项目。' : '管理员已删除你的流浪小说项目。',
        {
          kind: 'project',
          title: '项目已删除',
        }
      );
    }
    return res.json({ ok: true });
  }

  function parsePagination(req, res, maxLimit = 500) {
    const rawLimit = req.query.limit === undefined ? 200 : parseInteger(req.query.limit);
    const rawOffset = req.query.offset === undefined ? 0 : parseInteger(req.query.offset);
    if (rawLimit === null || rawLimit < 1 || rawLimit > maxLimit) {
      fail(res, 400, '分页大小无效');
      return null;
    }
    if (rawOffset === null || rawOffset < 0) {
      fail(res, 400, '分页偏移无效');
      return null;
    }
    const query = String(req.query.q || '').trim().slice(0, MAX_PROJECT_NAME_LENGTH);
    return { limit: rawLimit, offset: rawOffset, query };
  }

  const validReceipt = key => typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);
  const receiptId = (req, key) => uuidv5(JSON.stringify([
    'wf-continuation', req.params.id, req.user.id, key,
  ]), uuidv5.URL);

  app.get('/wf/api/projects/:id/draft', requireAuth, (req, res) => {
    const project = db.prepare('SELECT id, lock_version FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    const snapshot = writingDraftSnapshot(req.user.id, project);
    const { requestId } = req.query;
    if (requestId != null) {
      if (!validReceipt(requestId)) return fail(res, 400, '续写请求编号不正确');
      snapshot.publishedContinuationId = db.prepare(
        'SELECT id FROM continuations WHERE id = ? AND project_id = ? AND author_id = ?'
      ).get(receiptId(req, requestId), project.id, req.user.id)?.id || null;
    }
    return res.set('Cache-Control', 'no-store').json(snapshot);
  });

  app.post('/wf/api/projects/:id/draft', requireAuth, writingWriteLimiter, (req, res) => {
    const content = String(req.body?.content || '');
    if (checkMaxEffectiveLength(res, content, MAX_CONTINUATION_LENGTH, '续写内容')) return;

    const draftTx = db.transaction(() => {
      releaseExpiredWriterLocks(req.params.id, { force: true });
      const project = db
        .prepare('SELECT id, status, current_writer_id, lock_version FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return { ok: false, code: 404, error: '项目不存在' };
      if (project.status === 'completed') return { ok: false, code: 409, error: '项目已完成，不可保存续写草稿' };
      if (project.current_writer_id !== req.user.id) {
        return { ok: false, code: 409, error: '只有当前执笔者可以同步这份续写草稿' };
      }
      const conflict = writingDraftConflict(req.user.id, req.body?.ifVersion, project);
      if (conflict) return { conflict };
      if (!content.trim()) deleteWritingDraft(req.user.id, 'continuation', project.id);
      else saveWritingDraft({ ownerId: req.user.id, type: 'continuation', projectId: project.id, content });
      return { ok: true, ...writingDraftSnapshot(req.user.id, project) };
    });

    const result = draftTx.immediate();
    if (result.conflict) return res.status(409).json(result.conflict);
    if (!result.ok) return fail(res, result.code, result.error);
    return res.json(result);
  });

  app.delete('/wf/api/projects/:id/draft', requireAuth, (req, res) => {
    const result = db.transaction(() => {
      const project = db.prepare('SELECT id, lock_version FROM projects WHERE id = ?').get(req.params.id);
      if (project) {
        const conflict = writingDraftConflict(req.user.id, req.body?.ifVersion, project);
        if (conflict) return conflict;
      }
      deleteWritingDraft(req.user.id, 'continuation', req.params.id);
      return { ok: true };
    }).immediate();
    return res.status(result.ok ? 200 : 409).json(result);
  });

  app.post('/wf/api/projects/:id/claim', requireAuth, writingWriteLimiter, (req, res) => {
    const result = claimProjectTx(req.params.id, req.user.id);
    if (!result.ok) return fail(res, result.code, result.error);
    return res.json({ ok: true });
  });

  app.post('/wf/api/projects/:id/continue', requireAuth, writingWriteLimiter, (req, res) => {
    const content = String(req.body?.content || '').trim();
    if (checkMaxEffectiveLength(res, content, MAX_CONTINUATION_LENGTH, '续写内容')) return;
    const handoffNote = content ? String(req.body?.handoffNote || '').trim() : '';
    if (handoffNote && checkMaxLength(res, handoffNote, MAX_HANDOFF_NOTE_LENGTH, '交接便签')) return;
    const rawInviteUserId = content && req.body?.inviteUserId ? String(req.body.inviteUserId).trim() : '';
    let invitedUser = null;
    if (rawInviteUserId) {
      if (rawInviteUserId === req.user.id) return fail(res, 400, '不能向自己递笔');
      invitedUser = db
        .prepare('SELECT id, username FROM users WHERE id = ? AND deleted_at IS NULL')
        .get(rawInviteUserId);
      if (!invitedUser) return fail(res, 404, '要递笔的笔友不存在');
    }
    const requestId = req.body?.requestId;
    if (requestId != null && (!content || !validReceipt(requestId))) return fail(res, 400, '续写请求编号不正确');
    const result = continueProjectTx(
      req.params.id,
      req.user.id,
      content,
      req.body?.ifVersion,
      req.body?.clearDraft === true,
      requestId ? receiptId(req, requestId) : null,
      { handoffNote, inviteUserId: invitedUser ? invitedUser.id : null }
    );
    if (result.conflict) return res.status(409).json(result.conflict);
    if (!result.ok) return fail(res, result.code, result.error);
    let newlyUnlockedAwards = [];
    let syncedLifeTasks = [];
    if (result.added && !result.replay) {
      newlyUnlockedAwards = syncUserWritingAwards(req.user.id, { notify: true }).newlyUnlocked;
      syncedLifeTasks = triggerLinkedLifeTasks(req.user.id, 'novel_publish');
      const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(req.params.id);
      if (project) {
        const senderProfile = db
          .prepare('SELECT display_name FROM creator_profiles WHERE user_id = ?')
          .get(req.user.id);
        const senderLabel = visibleName({
          author_display_name: senderProfile?.display_name,
          author_name: req.user.username,
        });
        const excluded = invitedUser ? [invitedUser.id] : [];
        if (invitedUser) {
          const inviteText = `${senderLabel} 写完了《${project.name}》第 ${result.seq || ''} 段，向你递笔邀请接下一棒${handoffNote ? `（附便签：${handoffNote}）` : ''}。`;
          notifyUser(
            invitedUser.id,
            req.user.id,
            inviteText,
            {
              kind: 'continuation',
              emailDigestKind: 'handoff',
              title: '笔友向你递笔',
              projectId: project.id,
              action: 'project',
              targetId: result.continuationId,
            }
          );
        }
        const updateText = `${senderLabel} 为《${project.name}》提交了新的续写，接力笔已经释放。`;
        notifyProjectParticipants(
          project.id,
          req.user.id,
          updateText,
          {
            kind: 'continuation',
            title: '故事有了新段落',
            action: 'project',
            targetId: result.continuationId,
          },
          excluded
        );
        notifyProjectSubscribers(
          project.id,
          req.user.id,
          updateText,
          {
            kind: 'continuation',
            title: '追更作品有了新段落',
            action: 'project',
            targetId: result.continuationId,
          },
          excluded
        );
      }
    }
    return res.json({
      ok: true,
      addedContent: result.added,
      newlyUnlockedAwards,
      syncedLifeTasks,
      invitedUser: invitedUser ? { id: invitedUser.id, username: invitedUser.username } : null,
    });
  });

  app.post('/wf/api/projects/:id/complete', requireAuth, (req, res) => {
    return completeProjectHandler(req, res, { adminMode: false });
  });

  app.post('/wf/api/projects/:id/reopen', requireAdmin, (req, res) => {
    return reopenProjectHandler(req, res);
  });

  app.delete('/wf/api/projects/:id', requireAuth, (req, res) => {
    return deleteProjectHandler(req, res, { adminMode: false });
  });

  app.delete('/wf/api/continuations/:id', requireAuth, writingWriteLimiter, (req, res) => {
    const deleteLineTx = db.transaction(() => {
      const line = db
        .prepare(
          `SELECT c.id, c.project_id, c.author_id, c.seq,
                  p.status AS project_status, p.current_writer_id
           FROM continuations c
           JOIN projects p ON p.id = c.project_id
           WHERE c.id = ?`
        )
        .get(req.params.id);
      if (!line) return { ok: false, code: 404, error: '续写不存在' };

      if (req.user.role === 'admin') {
        db.prepare('DELETE FROM continuations WHERE id = ?').run(line.id);
        db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(nowIso(), line.project_id);
        writeAudit(req.user.id, 'delete_any_continuation', 'continuation', line.id, { projectId: line.project_id });
        return { ok: true };
      }

      if (line.author_id !== req.user.id) {
        return { ok: false, code: 403, error: '只能删除自己的续写' };
      }
      if (line.project_status === 'completed') {
        return { ok: false, code: 409, error: '项目已完结，不可删除正文段落' };
      }

      releaseExpiredWriterLocks(line.project_id, { force: true });
      const freshProject = db
        .prepare('SELECT current_writer_id FROM projects WHERE id = ?')
        .get(line.project_id);
      if (freshProject?.current_writer_id && freshProject.current_writer_id !== req.user.id) {
        return { ok: false, code: 409, error: '当前有其他作者正在执笔，暂不可删除最后一段' };
      }

      const countRow = db
        .prepare('SELECT COUNT(*) AS c FROM continuations WHERE project_id = ?')
        .get(line.project_id);
      if (Number(line.seq) === 1 || Number(countRow?.c || 0) <= 1) {
        return { ok: false, code: 409, error: '开篇第一段不可直接删除，如需移除整个作品请删除项目' };
      }

      const latest = db
        .prepare('SELECT id FROM continuations WHERE project_id = ? ORDER BY seq DESC LIMIT 1')
        .get(line.project_id);
      if (!latest || latest.id !== line.id) {
        return { ok: false, code: 409, error: '该续写已被后续覆盖，不能删除' };
      }

      db.prepare('DELETE FROM continuations WHERE id = ?').run(line.id);
      db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(nowIso(), line.project_id);
      return { ok: true };
    });

    const outcome = deleteLineTx.immediate();
    if (!outcome.ok) return fail(res, outcome.code, outcome.error);
    return res.json({ ok: true });
  });

  app.get('/wf/api/messages/unread-count', requireAuth, (req, res) => {
    cleanMessageData(db);
    const row = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND is_read = 0').get(req.user.id);
    res.json({ unreadCount: row.c });
  });

  app.get('/wf/api/messages', requireAuth, (req, res) => {
    cleanMessageData(db);
    const page = parsePagination(req, res, 200);
    if (!page) return;
    const unreadOnly = req.query.unread === '1';
    const messages = getUserMessages(req.user.id, { ...page, unreadOnly });
    // Only count outside this page when the current response cannot tell us the totals.
    const counts = page.offset || messages.length >= page.limit
      ? db.prepare(`SELECT COUNT(*) AS total, COUNT(CASE WHEN is_read = 0 THEN 1 END) AS unread
          FROM messages WHERE user_id = ?`).get(req.user.id)
      : { total: messages.length, unread: messages.filter(message => !message.isRead).length };
    res.json({ messages, unreadCount: counts.unread, total: unreadOnly ? counts.unread : counts.total });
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

  app.get('/wf/api/admin/users', requireAdmin, (req, res) => {
    const page = parsePagination(req, res);
    if (!page) return;
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.role, u.created_at,
                (SELECT COUNT(*) FROM projects p WHERE p.creator_id = u.id) AS project_count
         FROM users u
         WHERE u.deleted_at IS NULL AND (@query = '' OR instr(lower(u.username), lower(@query)) > 0)
         ORDER BY u.created_at DESC, u.id
         LIMIT @limit OFFSET @offset`
      )
      .all(page);
    res.json({ users });
  });

  app.post('/wf/api/admin/messages', requireAdmin, (req, res) => {
    const toUserId = String(req.body?.toUserId || '');
    const content = String(req.body?.content || '').trim();
    if (!toUserId) return fail(res, 400, 'toUserId 不能为空');
    if (!content) return fail(res, 400, '消息内容不能为空');
    if (checkMaxLength(res, content, MAX_MESSAGE_LENGTH, '消息内容')) return;

    const user = db.prepare('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL').get(toUserId);
    if (!user) return fail(res, 404, '用户不存在');

    notifyUser(toUserId, req.user.id, content, {
      kind: 'system',
      title: '管理员通知',
    });

    writeAudit(req.user.id, 'send_message', 'user', toUserId, { content });
    res.json({ ok: true });
  });

  app.delete('/wf/api/admin/users/:id', requireAdmin, (req, res) => {
    const tx = db.transaction(() => {
      const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(req.params.id);
      if (!user) return { ok: false, code: 404, error: '用户不存在' };
      if (user.role === 'admin') return { ok: false, code: 400, error: '不能删除管理员账号' };

      snapshotProjectLegacyWorldbookNotesByOwner(user.id);

      db.prepare(
        `UPDATE projects
         SET current_writer_id = NULL, claimed_at = NULL, lock_version = lock_version + 1, updated_at = ?
         WHERE current_writer_id = ?`
      ).run(nowIso(), user.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
      writeAudit(req.user.id, 'delete_user', 'user', user.id, {});
      return { ok: true };
    });
    const outcome = tx.immediate();
    if (!outcome.ok) return fail(res, outcome.code, outcome.error);
    res.json({ ok: true });
  });

  app.get('/wf/api/admin/projects', requireAdmin, (req, res) => {
    const page = parsePagination(req, res);
    if (!page) return;
    releaseExpiredWriterLocks();
    const rows = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.created_at, p.updated_at, p.current_writer_id, p.lock_version, p.is_pinned, p.pinned_at,
                u.username AS creator_name, w.username AS writer_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id
         LEFT JOIN users w ON w.id = p.current_writer_id
         WHERE @query = '' OR instr(lower(p.name), lower(@query)) > 0
            OR instr(lower(u.username), lower(@query)) > 0
            OR instr(lower(w.username), lower(@query)) > 0
         ORDER BY p.is_pinned DESC, p.pinned_at ASC,
                  (EXISTS(SELECT 1 FROM project_boosts b
                           WHERE b.project_id = p.id AND b.revoked_at IS NULL
                             AND b.expires_at > datetime('now', '+8 hours'))) DESC,
                  (SELECT b.started_at FROM project_boosts b
                    WHERE b.project_id = p.id AND b.revoked_at IS NULL
                      AND b.expires_at > datetime('now', '+8 hours')
                    ORDER BY b.started_at DESC, b.rowid DESC LIMIT 1) DESC,
                  p.updated_at DESC, p.id
         LIMIT @limit OFFSET @offset`
      )
      .all(page);
    const boostMap = getProjectBoostFields(rows.map((row) => row.id));
    res.json({
      projects: rows.map((row) => {
        const fields = boostMap.get(row.id) || {};
        return {
          ...row,
          activeBoost: fields.activeBoost || null,
          boostCooldownUntil: fields.boostCooldownUntil || null,
        };
      }),
    });
  });

  app.delete('/wf/api/admin/projects/:id', requireAdmin, (req, res) => {
    return deleteProjectHandler(req, res, { adminMode: true });
  });

  app.post('/wf/api/admin/projects/:id/complete', requireAdmin, (req, res) => {
    return completeProjectHandler(req, res, { adminMode: true });
  });

  app.post('/wf/api/admin/projects/:id/reopen', requireAdmin, (req, res) => {
    return reopenProjectHandler(req, res);
  });

  app.post('/wf/api/admin/projects/:id/release-writer', requireAdmin, (req, res) => {
    const releaseTx = db.transaction(() => {
      releaseExpiredWriterLocks(req.params.id, { force: true });
      const project = db
        .prepare('SELECT id, name, current_writer_id FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return { ok: false, code: 404, error: '项目不存在' };
      if (!project.current_writer_id) return { ok: false, code: 409, error: '当前项目没有用户持有续写权' };

      const releasedUser = db
        .prepare('SELECT id, username FROM users WHERE id = ?')
        .get(project.current_writer_id);

      const updated = db.prepare(
        `UPDATE projects
         SET current_writer_id = NULL, claimed_at = NULL, lock_version = lock_version + 1, updated_at = ?
         WHERE id = ? AND current_writer_id = ?`
      ).run(nowIso(), project.id, project.current_writer_id);
      if (updated.changes !== 1) {
        return { ok: false, code: 409, error: '当前项目续写权状态已变化，请刷新后重试' };
      }

      writeAudit(req.user.id, 'force_release_writer', 'project', project.id, {
        releasedUserId: project.current_writer_id,
        releasedUsername: releasedUser?.username || null,
      });

      return {
        ok: true,
        projectId: project.id,
        releasedUserId: project.current_writer_id,
        releasedUsername: releasedUser?.username || null,
      };
    });

    const outcome = releaseTx.immediate();
    if (!outcome.ok) return fail(res, outcome.code, outcome.error);

    notifyUser(
      outcome.releasedUserId,
      req.user.id,
      '管理员已强制释放你当前持有的续写权，请重新进入项目领取。',
      {
        kind: 'project',
        title: '续写权已释放',
        projectId: outcome.projectId,
        action: 'project',
      }
    );

    res.json({
      ok: true,
      releasedUserId: outcome.releasedUserId,
      releasedUsername: outcome.releasedUsername,
    });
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

    const filename = encodeRfc5987(project.name + '.txt');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="novel.txt"; filename*=UTF-8''${filename}`);
    res.send(chunks.join('\n'));
  });

  app.get('/wf/api/admin/audit-logs', requireAdmin, (_req, res) => {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200').all();
    res.json({ logs });
  });
}

module.exports = { registerWritingAdminRoutes };
