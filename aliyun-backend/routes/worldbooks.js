const { v4: uuidv4 } = require('uuid');
const {
  MAX_PROJECT_NAME_LENGTH,
  MAX_CONTINUATION_LENGTH,
  MAX_AI_REQUIREMENT_LENGTH,
  MAX_WORLDBOOK_TITLE_LENGTH,
  MAX_WORLDBOOK_SHORT_FIELD_LENGTH,
  MAX_WORLDBOOK_TEXT_LENGTH,
  MAX_WORLD_ENTRY_TITLE_LENGTH,
  MAX_WORLD_ENTRY_CONTENT_LENGTH,
  MAX_WORLD_RELATION_LABEL_LENGTH,
  MAX_WORLD_RELATION_DESCRIPTION_LENGTH,
  MAX_WORLDBOOK_REVISION_NOTE_LENGTH,
  MAX_WORLDBOOK_PROPOSAL_REASON_LENGTH,
  WORLD_ENTRY_CATEGORIES,
  WORLD_CATEGORY_LABELS,
  nowIso,
  parseInteger,
  fail,
  asyncHandler,
  countEffectiveChars,
  checkMaxLength,
  checkMaxEffectiveLength,
  parseKeywords,
  buildWorldInfoEntry,
} = require('../wf-shared');

function encodeRfc5987(value) {
  return encodeURIComponent(String(value || ''))
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function allowRateLimit(limiter, req, res) {
  let allowed = false;
  limiter(req, res, () => {
    allowed = true;
  });
  return allowed && !res.headersSent;
}

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function registerWorldbookRoutes(app, ctx) {
  const {
    db,
    provider,
    aiLimiter,
    communityWriteLimiter,
    writingWriteLimiter,
    requireAuth,
    mapWritingDraft,
    getWritingDraft,
    saveWritingDraft,
    deleteWritingDraft,
    notifyUser,
    getWorldbookById,
    getOwnedWorldbook,
    mapWorldbook,
    getWorldbookEntries,
    getWorldbookRelations,
    getWorldbookCanonState,
    getWorldbookCanonStatesBatch,
    syncWorldbookLegacyLinkedProject,
    recordWorldbookRevision,
    notifyWorldbookCollaborators,
    getWorldbookRevisions,
    getWorldbookProposals,
    attachProjectWorldbookTx,
    touchWorldbook,
    validateLinkedProject,
    getOwnedWorldEntry,
    getOwnedWorldRelation,
    buildWorldbookAIContext,
    syncUserWritingAwards,
  } = ctx;

  function serveWorldbookDetail(req, res) {
    res.set('Cache-Control', 'no-store');
    const row = getWorldbookById(req.params.id);
    if (!row) return fail(res, 404, '世界书不存在');
    const canon = getWorldbookCanonState(row.id);
    const mapped = mapWorldbook(row);
    return res.json({
      worldbook: {
        ...mapped,
        authorName: mapped.ownerName,
        canEdit: row.owner_id === req.user.id,
        canonLocked: canon.locked,
        lockedProjectNames: canon.lockedProjectNames,
        linkedProjects: canon.linkedProjects,
        revisionsCount: canon.revisionsCount,
        pendingProposalCount: canon.pendingProposalCount,
      },
      entries: getWorldbookEntries(row.id),
      relations: getWorldbookRelations(row.id),
    });
  }

  app.post('/wf/api/projects', requireAuth, asyncHandler(async (req, res) => {
    let name = String(req.body?.name || '').trim();
    const openingMode = String(req.body?.openingMode || '').trim();
    const openingText = String(req.body?.openingText || '').trim();
    const aiRequirement = String(req.body?.aiRequirement || '').trim();
    const requestedWorldbookId = String(req.body?.worldbookId || '').trim();
    const createWorldbook = req.body?.createWorldbook && typeof req.body.createWorldbook === 'object'
      ? req.body.createWorldbook
      : null;

    if (!['ai', 'manual'].includes(openingMode)) return fail(res, 400, 'openingMode 必须是 ai 或 manual');
    if (name && checkMaxLength(res, name, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (openingText && checkMaxEffectiveLength(res, openingText, MAX_CONTINUATION_LENGTH, '开头内容')) return;

    if (requestedWorldbookId && createWorldbook) {
      return fail(res, 400, '不能同时指定已有世界书和新建世界书');
    }
    if (requestedWorldbookId && !getOwnedWorldbook(requestedWorldbookId, req.user.id)) {
      return fail(res, 400, '只能挂载自己创建的世界书');
    }

    let newBookPayload = null;
    if (createWorldbook) {
      const wbTitle = String(createWorldbook.title || '').trim();
      const wbGenre = String(createWorldbook.genre || '').trim();
      const wbTone = String(createWorldbook.tone || '').trim();
      const wbPremise = String(createWorldbook.premise || '').trim();
      const wbRules = String(createWorldbook.worldRules || '').trim();
      if (!wbTitle) return fail(res, 400, '新建世界书名称不能为空');
      if (checkMaxLength(res, wbTitle, MAX_WORLDBOOK_TITLE_LENGTH, '世界书名称')) return;
      if (checkMaxLength(res, wbGenre, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '题材')) return;
      if (checkMaxLength(res, wbTone, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '气质')) return;
      if (checkMaxLength(res, wbPremise, MAX_WORLDBOOK_TEXT_LENGTH, '世界前提')) return;
      if (checkMaxLength(res, wbRules, MAX_WORLDBOOK_TEXT_LENGTH, '世界规则')) return;
      newBookPayload = { title: wbTitle, genre: wbGenre, tone: wbTone, premise: wbPremise, worldRules: wbRules };
    }

    let firstParagraph = openingText;
    if (openingMode === 'ai') {
      if (aiRequirement) {
        if (checkMaxLength(res, aiRequirement, MAX_AI_REQUIREMENT_LENGTH, '创作要求')) return;
        if (!name || !firstParagraph) {
          if (!allowRateLimit(aiLimiter, req, res)) return;
          const draft = await provider.generateProjectDraft(aiRequirement);
          name = String(name || draft.title || '').trim();
          firstParagraph = String(firstParagraph || draft.opening || '').trim();
        }
      } else {
        if (!name) return fail(res, 400, '请填写项目名或 AI 创作要求');
        if (!firstParagraph) {
          if (!allowRateLimit(aiLimiter, req, res)) return;
          firstParagraph = String((await provider.generateOpening(name)) || '').trim();
        }
      }
    }
    if (!name) return fail(res, 400, '项目名不能为空');
    if (checkMaxLength(res, name, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    const trimmedOpening = String(firstParagraph || '').trim();
    if (!trimmedOpening) return fail(res, 400, '开头内容不能为空');
    if (checkMaxEffectiveLength(res, trimmedOpening, MAX_CONTINUATION_LENGTH, '开头内容')) return;

    const projectId = uuidv4();
    const t = nowIso();
    let finalWorldbookId = requestedWorldbookId || null;

    const tx = db.transaction(() => {
      if (requestedWorldbookId && !getOwnedWorldbook(requestedWorldbookId, req.user.id)) {
        throw httpError(400, '只能挂载自己创建的世界书');
      }

      if (newBookPayload) {
        finalWorldbookId = uuidv4();
        db.prepare(
          `INSERT INTO worldbooks
           (id, owner_id, title, genre, tone, premise, core_conflict, world_rules, linked_project_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, '', ?, NULL, ?, ?)`
        ).run(
          finalWorldbookId,
          req.user.id,
          newBookPayload.title,
          newBookPayload.genre,
          newBookPayload.tone,
          newBookPayload.premise,
          newBookPayload.worldRules,
          t,
          t
        );
      }

      db.prepare(
        `INSERT INTO projects
         (id, name, status, creator_id, current_writer_id, worldbook_id, worldbook_linked_at, lock_version, created_at, updated_at)
         VALUES (?, ?, 'in_progress', ?, NULL, ?, ?, 0, ?, ?)`
      ).run(projectId, name, req.user.id, finalWorldbookId, finalWorldbookId ? t : null, t, t);

      if (finalWorldbookId) {
        syncWorldbookLegacyLinkedProject(finalWorldbookId);
        touchWorldbook(finalWorldbookId);
      }

      db.prepare(
        'INSERT INTO continuations (id, project_id, author_id, content, effective_chars, seq, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
      ).run(uuidv4(), projectId, req.user.id, trimmedOpening, countEffectiveChars(trimmedOpening), t);
      deleteWritingDraft(req.user.id, 'opening');
    });

    try {
      tx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }

    const awardSync = syncUserWritingAwards(req.user.id, { notify: true });
    res.json({
      ok: true,
      projectId,
      worldbookId: finalWorldbookId || '',
      opening: trimmedOpening,
      newlyUnlockedAwards: awardSync.newlyUnlocked,
    });
  }));

  app.post('/wf/api/ai/opening', requireAuth, aiLimiter, asyncHandler(async (req, res) => {
    const name = String(req.body?.name || '').trim() || '流浪小说';
    if (checkMaxLength(res, name, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    const opening = String((await provider.generateOpening(name)) || '').trim();
    if (checkMaxEffectiveLength(res, opening, MAX_CONTINUATION_LENGTH, '开头内容')) return;
    return res.json({ opening, provider: provider.name });
  }));

  app.post('/wf/api/ai/project-draft', requireAuth, aiLimiter, asyncHandler(async (req, res) => {
    const requirement = String(req.body?.requirement || '').trim();
    if (!requirement) return fail(res, 400, '请填写 AI 创作要求');
    if (checkMaxLength(res, requirement, MAX_AI_REQUIREMENT_LENGTH, '创作要求')) return;
    const draft = await provider.generateProjectDraft(requirement);
    if (checkMaxLength(res, draft.title, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (checkMaxEffectiveLength(res, draft.opening, MAX_CONTINUATION_LENGTH, '开头内容')) return;
    return res.json({ title: draft.title, opening: draft.opening, provider: provider.name });
  }));

  app.get('/wf/api/writing-drafts/opening', requireAuth, (req, res) => {
    return res.json({
      draft: mapWritingDraft(getWritingDraft(req.user.id, 'opening')),
    });
  });

  app.post('/wf/api/writing-drafts/opening', requireAuth, writingWriteLimiter, (req, res) => {
    const openingMode = String(req.body?.openingMode || 'manual').trim();
    const title = String(req.body?.title || '');
    const content = String(req.body?.content || '');
    const aiRequirement = String(req.body?.aiRequirement || '');
    if (!['manual', 'ai'].includes(openingMode)) {
      return fail(res, 400, 'openingMode 必须是 ai 或 manual');
    }
    if (checkMaxLength(res, title, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (checkMaxEffectiveLength(res, content, MAX_CONTINUATION_LENGTH, '开头内容')) return;
    if (checkMaxLength(res, aiRequirement, MAX_AI_REQUIREMENT_LENGTH, '创作要求')) return;
    if (!title && !content && !aiRequirement) {
      deleteWritingDraft(req.user.id, 'opening');
      return res.json({ ok: true, draft: null });
    }
    const draft = saveWritingDraft({
      ownerId: req.user.id,
      type: 'opening',
      openingMode,
      title,
      content,
      aiRequirement,
    });
    return res.json({ ok: true, draft: mapWritingDraft(draft) });
  });

  app.delete('/wf/api/writing-drafts/opening', requireAuth, (req, res) => {
    deleteWritingDraft(req.user.id, 'opening');
    return res.json({ ok: true });
  });

  app.get('/wf/api/worldbooks/projects', requireAuth, (req, res) => {
    const projects = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.worldbook_id, p.created_at, p.updated_at,
                EXISTS(
                  SELECT 1 FROM continuations c
                  WHERE c.project_id = p.id
                    AND c.author_id IS NOT NULL
                    AND c.author_id IS NOT p.creator_id
                ) AS has_other_authors
         FROM projects p
         WHERE p.creator_id = ?
         ORDER BY p.updated_at DESC
         LIMIT 200`
      )
      .all(req.user.id)
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        worldbookId: row.worldbook_id || '',
        hasOtherAuthors: Number(row.has_other_authors || 0) === 1,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    res.json({ projects });
  });

  app.get('/wf/api/worldbooks', requireAuth, (req, res) => {
    const rows = db
      .prepare(
        `SELECT w.id, w.owner_id, w.title, w.genre, w.tone, w.premise, w.core_conflict, w.world_rules,
                w.linked_project_id, w.created_at, w.updated_at, p.name AS linked_project_name,
                u.username AS owner_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS owner_display_name,
                (SELECT COUNT(*) FROM worldbook_entries e WHERE e.worldbook_id = w.id) AS entry_count,
                (SELECT COUNT(*) FROM worldbook_relations r WHERE r.worldbook_id = w.id) AS relation_count
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         LEFT JOIN users u ON u.id = w.owner_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE w.owner_id = ?
         ORDER BY w.updated_at DESC
         LIMIT 200`
      )
      .all(req.user.id);
    const canonMap = getWorldbookCanonStatesBatch(rows.map((r) => r.id), { includeCounts: true });
    res.json({
      worldbooks: rows.map((row) => {
        const canon = canonMap.get(row.id) || {
          linkedProjects: [],
          locked: false,
          lockedProjectNames: [],
          revisionsCount: 0,
          pendingProposalCount: 0,
        };
        return {
          ...mapWorldbook(row),
          canEdit: true,
          entryCount: Number(row.entry_count || 0),
          relationCount: Number(row.relation_count || 0),
          linkedProjects: canon.linkedProjects,
          linkedProjectCount: canon.linkedProjects.length,
          canonLocked: canon.locked,
          lockedProjectNames: canon.lockedProjectNames,
          revisionsCount: canon.revisionsCount,
          pendingProposalCount: canon.pendingProposalCount,
        };
      }),
    });
  });

  app.post('/wf/api/worldbooks', requireAuth, writingWriteLimiter, (req, res) => {
    const title = String(req.body?.title || '').trim();
    const genre = String(req.body?.genre || '').trim();
    const tone = String(req.body?.tone || '').trim();
    const premise = String(req.body?.premise || '').trim();
    const coreConflict = String(req.body?.coreConflict || '').trim();
    const worldRules = String(req.body?.worldRules || '').trim();
    const linkedProjectId = String(req.body?.linkedProjectId || '').trim();
    if (!title) return fail(res, 400, '世界书名称不能为空');
    if (checkMaxLength(res, title, MAX_WORLDBOOK_TITLE_LENGTH, '世界书名称')) return;
    if (checkMaxLength(res, genre, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '题材')) return;
    if (checkMaxLength(res, tone, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '气质')) return;
    if (checkMaxLength(res, premise, MAX_WORLDBOOK_TEXT_LENGTH, '世界前提')) return;
    if (checkMaxLength(res, coreConflict, MAX_WORLDBOOK_TEXT_LENGTH, '核心冲突')) return;
    if (checkMaxLength(res, worldRules, MAX_WORLDBOOK_TEXT_LENGTH, '世界规则')) return;

    const id = uuidv4();
    const t = nowIso();
    const createTx = db.transaction(() => {
      if (linkedProjectId && !validateLinkedProject(linkedProjectId, req.user.id)) {
        throw httpError(400, '只能关联自己创建的流浪小说');
      }
      db.prepare(
        `INSERT INTO worldbooks
         (id, owner_id, title, genre, tone, premise, core_conflict, world_rules, linked_project_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      ).run(id, req.user.id, title, genre, tone, premise, coreConflict, worldRules, t, t);

      if (linkedProjectId) {
        const attach = attachProjectWorldbookTx(linkedProjectId, req.user, id);
        if (!attach.ok) {
          throw httpError(attach.code, attach.error);
        }
      }
    });
    try {
      createTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }
    res.json({ ok: true, id });
  });

  // All worldbooks are open to logged-in users; unauthenticated guests receive 401.
  app.get('/wf/api/public/worldbooks', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const pageSize = 18;
    const page = req.query.page === undefined ? 1 : parseInteger(req.query.page);
    if (page === null || page < 1) {
      return fail(res, 400, '页码无效');
    }
    const offset = (page - 1) * pageSize;
    if (!Number.isSafeInteger(offset)) {
      return fail(res, 400, '页码无效');
    }

    const query = String(req.query.q || '').trim().slice(0, MAX_WORLDBOOK_TITLE_LENGTH);
    const rows = db.prepare(
      `SELECT w.id, w.owner_id, w.title, w.genre, w.tone, w.premise, w.updated_at,
              u.username AS author_name,
              COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name,
              (SELECT COUNT(*) FROM worldbook_entries e WHERE e.worldbook_id = w.id) AS entry_count,
              (SELECT COUNT(*) FROM worldbook_relations r WHERE r.worldbook_id = w.id) AS relation_count
       FROM worldbooks w
       JOIN users u ON u.id = w.owner_id AND u.deleted_at IS NULL
       LEFT JOIN creator_profiles cp ON cp.user_id = u.id
       WHERE ? = '' OR instr(lower(w.title), lower(?)) > 0
         OR instr(lower(w.genre), lower(?)) > 0
         OR instr(lower(u.username), lower(?)) > 0
         OR instr(lower(COALESCE(cp.display_name, '')), lower(?)) > 0
       ORDER BY w.updated_at DESC, w.id DESC
       LIMIT ? OFFSET ?`
    ).all(query, query, query, query, query, pageSize + 1, offset);
    const pageRows = rows.slice(0, pageSize);
    const canonMap = getWorldbookCanonStatesBatch(pageRows.map((r) => r.id), { includeCounts: false });
    return res.json({
      worldbooks: pageRows.map((row) => {
        const canon = canonMap.get(row.id) || { linkedProjects: [], locked: false };
        return {
          id: row.id,
          ownerId: row.owner_id,
          title: row.title,
          genre: row.genre || '',
          tone: row.tone || '',
          premise: row.premise || '',
          authorName: row.author_display_name || row.author_name,
          canEdit: row.owner_id === req.user.id,
          entryCount: Number(row.entry_count || 0),
          relationCount: Number(row.relation_count || 0),
          linkedProjects: canon.linkedProjects,
          linkedProjectCount: canon.linkedProjects.length,
          canonLocked: canon.locked,
          updatedAt: row.updated_at,
        };
      }),
      hasMore: rows.length > pageSize,
    });
  });

  app.get('/wf/api/public/worldbooks/:id', requireAuth, serveWorldbookDetail);

  // Retired private/public toggle: all worldbooks are visible to logged-in users.
  app.post('/wf/api/worldbooks/:id/publication', requireAuth, (req, res) => {
    const book = getOwnedWorldbook(req.params.id, req.user.id);
    if (!book) return fail(res, 404, '世界书不存在');
    return res.json({ ok: true, isPublic: true, deprecated: true });
  });

  app.get('/wf/api/worldbooks/:id', requireAuth, serveWorldbookDetail);

  app.post('/wf/api/worldbooks/:id', requireAuth, writingWriteLimiter, (req, res) => {
    const revisionNote = String(req.body?.revisionNote || '').trim();
    const hasLinkedProjectParam = req.body?.linkedProjectId !== undefined;
    const requestedLinkedProjectId = hasLinkedProjectParam ? String(req.body.linkedProjectId || '').trim() : '';
    if (checkMaxLength(res, revisionNote, MAX_WORLDBOOK_REVISION_NOTE_LENGTH, '修订说明')) return;

    const updateTx = db.transaction(() => {
      const current = getOwnedWorldbook(req.params.id, req.user.id);
      if (!current) throw httpError(404, '世界书不存在');

      const title = req.body?.title === undefined ? current.title : String(req.body.title || '').trim();
      const genre = req.body?.genre === undefined ? (current.genre || '') : String(req.body.genre || '').trim();
      const tone = req.body?.tone === undefined ? (current.tone || '') : String(req.body.tone || '').trim();
      const premise = req.body?.premise === undefined ? (current.premise || '') : String(req.body.premise || '').trim();
      const coreConflict = req.body?.coreConflict === undefined ? (current.core_conflict || '') : String(req.body.coreConflict || '').trim();
      const worldRules = req.body?.worldRules === undefined ? (current.world_rules || '') : String(req.body.worldRules || '').trim();

      if (!title) throw httpError(400, '世界书名称不能为空');
      if (title.length > MAX_WORLDBOOK_TITLE_LENGTH) throw httpError(400, `世界书名称不能超过 ${MAX_WORLDBOOK_TITLE_LENGTH} 字`);
      if (genre.length > MAX_WORLDBOOK_SHORT_FIELD_LENGTH) throw httpError(400, `题材不能超过 ${MAX_WORLDBOOK_SHORT_FIELD_LENGTH} 字`);
      if (tone.length > MAX_WORLDBOOK_SHORT_FIELD_LENGTH) throw httpError(400, `气质不能超过 ${MAX_WORLDBOOK_SHORT_FIELD_LENGTH} 字`);
      if (premise.length > MAX_WORLDBOOK_TEXT_LENGTH) throw httpError(400, `世界前提不能超过 ${MAX_WORLDBOOK_TEXT_LENGTH} 字`);
      if (coreConflict.length > MAX_WORLDBOOK_TEXT_LENGTH) throw httpError(400, `核心冲突不能超过 ${MAX_WORLDBOOK_TEXT_LENGTH} 字`);
      if (worldRules.length > MAX_WORLDBOOK_TEXT_LENGTH) throw httpError(400, `世界规则不能超过 ${MAX_WORLDBOOK_TEXT_LENGTH} 字`);

      const overviewChanged =
        title !== current.title ||
        genre !== (current.genre || '') ||
        tone !== (current.tone || '') ||
        premise !== (current.premise || '') ||
        coreConflict !== (current.core_conflict || '') ||
        worldRules !== (current.world_rules || '');

      if (hasLinkedProjectParam) {
        const currentLegacy = String(current.linked_project_id || '');
        if (requestedLinkedProjectId && requestedLinkedProjectId !== currentLegacy) {
          const attach = attachProjectWorldbookTx(requestedLinkedProjectId, req.user, current.id);
          if (!attach.ok) throw httpError(attach.code, attach.error);
        } else if (!requestedLinkedProjectId && currentLegacy) {
          const detach = attachProjectWorldbookTx(currentLegacy, req.user, '');
          if (!detach.ok) throw httpError(detach.code, detach.error);
        }
      }

      // Recompute canon state AFTER any link/unlink inside this transaction so a
      // single request cannot attach a multi-author novel and bypass canon lock.
      const canon = getWorldbookCanonState(current.id);
      if (canon.locked && overviewChanged && !revisionNote) {
        throw httpError(400, '该世界书已进入正典防篡改保护，修改总览设定必须填写修订说明');
      }

      let notifyInfo = null;
      if (overviewChanged) {
        db.prepare(
          `UPDATE worldbooks
           SET title = ?, genre = ?, tone = ?, premise = ?, core_conflict = ?, world_rules = ?, updated_at = ?
           WHERE id = ? AND owner_id = ?`
        ).run(title, genre, tone, premise, coreConflict, worldRules, nowIso(), current.id, req.user.id);

        if (canon.locked) {
          recordWorldbookRevision({
            worldbookId: current.id,
            targetType: 'overview',
            targetId: current.id,
            targetTitle: title,
            editorId: req.user.id,
            action: 'update',
            before: {
              title: current.title,
              genre: current.genre || '',
              tone: current.tone || '',
              premise: current.premise || '',
              coreConflict: current.core_conflict || '',
              worldRules: current.world_rules || '',
            },
            after: { title, genre, tone, premise, coreConflict, worldRules },
            note: revisionNote,
          });
          notifyInfo = {
            worldbookId: current.id,
            title,
            projectId: canon.lockedProjectIds[0] || null,
          };
        }
      }
      return { canonLocked: canon.locked, notifyInfo };
    });

    let outcome;
    try {
      outcome = updateTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }

    if (outcome.notifyInfo) {
      notifyWorldbookCollaborators(
        outcome.notifyInfo.worldbookId,
        req.user.id,
        `${req.user.username} 修订了正典世界书《${outcome.notifyInfo.title}》的世界总览。修订说明：${revisionNote}`,
        {
          kind: 'worldbook',
          title: '正典世界书总览已修订',
          projectId: outcome.notifyInfo.projectId,
          action: 'worldbook',
          targetId: outcome.notifyInfo.worldbookId,
        }
      );
    }
    res.json({ ok: true, canonLocked: outcome.canonLocked });
  });

  app.delete('/wf/api/worldbooks/:id', requireAuth, (req, res) => {
    const deleteTx = db.transaction(() => {
      const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
      if (!worldbook) throw httpError(404, '世界书不存在');
      const canon = getWorldbookCanonState(worldbook.id);
      if (canon.locked) {
        throw httpError(409, '该世界书已作为多作者接力作品的正典设定生效，不可删除');
      }
      db.prepare('DELETE FROM worldbooks WHERE id = ? AND owner_id = ?').run(worldbook.id, req.user.id);
    });
    try {
      deleteTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }
    res.json({ ok: true });
  });

  app.post('/wf/api/worldbooks/:id/entries', requireAuth, writingWriteLimiter, (req, res) => {
    const category = String(req.body?.category || '').trim();
    const title = String(req.body?.title || '').trim();
    const content = String(req.body?.content || '').trim();
    const keywords = parseKeywords(req.body?.keywords);
    if (!WORLD_ENTRY_CATEGORIES.has(category)) return fail(res, 400, '设定分类无效');
    if (!title) return fail(res, 400, '设定标题不能为空');
    if (checkMaxLength(res, title, MAX_WORLD_ENTRY_TITLE_LENGTH, '设定标题')) return;
    if (checkMaxLength(res, content, MAX_WORLD_ENTRY_CONTENT_LENGTH, '设定内容')) return;

    const id = uuidv4();
    const createEntryTx = db.transaction(() => {
      const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
      if (!worldbook) throw httpError(404, '世界书不存在');
      const count = db.prepare('SELECT COUNT(*) AS c FROM worldbook_entries WHERE worldbook_id = ?').get(worldbook.id).c;
      if (count >= 300) throw httpError(409, '单本世界书最多保存 300 条设定');

      const nextOrder = db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM worldbook_entries WHERE worldbook_id = ? AND category = ?')
        .get(worldbook.id, category).n;
      const t = nowIso();
      db.prepare(
        `INSERT INTO worldbook_entries
         (id, worldbook_id, category, title, content, keywords, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, worldbook.id, category, title, content, JSON.stringify(keywords), nextOrder, t, t);
      touchWorldbook(worldbook.id);
    });
    try {
      createEntryTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }
    res.json({ ok: true, id });
  });

  app.post('/wf/api/worldbooks/:id/entries/:entryId', requireAuth, writingWriteLimiter, (req, res) => {
    const revisionNote = String(req.body?.revisionNote || '').trim();
    if (checkMaxLength(res, revisionNote, MAX_WORLDBOOK_REVISION_NOTE_LENGTH, '修订说明')) return;

    let parsedSortOrder = null;
    if (req.body?.sortOrder !== undefined) {
      const parsed = parseInteger(req.body.sortOrder);
      if (parsed === null) return fail(res, 400, '排序值无效');
      parsedSortOrder = Math.max(-10000, Math.min(10000, parsed));
    }

    const tx = db.transaction(() => {
      const entry = getOwnedWorldEntry(req.params.entryId, req.params.id, req.user.id);
      if (!entry) throw httpError(404, '设定条目不存在');
      const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
      if (!worldbook) throw httpError(404, '世界书不存在');

      const category = req.body?.category === undefined ? entry.category : String(req.body.category || '').trim();
      const title = req.body?.title === undefined ? entry.title : String(req.body.title || '').trim();
      const content = req.body?.content === undefined ? (entry.content || '') : String(req.body.content || '').trim();
      const prevKeywords = parseKeywords(entry.keywords);
      const keywords = req.body?.keywords === undefined ? prevKeywords : parseKeywords(req.body.keywords);
      const sortOrder = parsedSortOrder === null ? Number(entry.sort_order || 0) : parsedSortOrder;

      if (!WORLD_ENTRY_CATEGORIES.has(category)) throw httpError(400, '设定分类无效');
      if (!title) throw httpError(400, '设定标题不能为空');
      if (title.length > MAX_WORLD_ENTRY_TITLE_LENGTH) throw httpError(400, `设定标题不能超过 ${MAX_WORLD_ENTRY_TITLE_LENGTH} 字`);
      if (content.length > MAX_WORLD_ENTRY_CONTENT_LENGTH) throw httpError(400, `设定内容不能超过 ${MAX_WORLD_ENTRY_CONTENT_LENGTH} 字`);

      const substantiveChanged =
        category !== entry.category ||
        title !== entry.title ||
        content !== (entry.content || '') ||
        JSON.stringify(keywords) !== JSON.stringify(prevKeywords);

      const canon = getWorldbookCanonState(req.params.id);
      if (canon.locked && substantiveChanged && !revisionNote) {
        throw httpError(400, '该世界书已进入正典防篡改保护，修订已有词条必须填写修订说明');
      }

      db.prepare(
        `UPDATE worldbook_entries
         SET category = ?, title = ?, content = ?, keywords = ?, sort_order = ?, updated_at = ?
         WHERE id = ? AND worldbook_id = ?`
      ).run(category, title, content, JSON.stringify(keywords), sortOrder, nowIso(), entry.id, req.params.id);
      touchWorldbook(req.params.id);

      let notifyInfo = null;
      if (canon.locked && substantiveChanged) {
        recordWorldbookRevision({
          worldbookId: req.params.id,
          targetType: 'entry',
          targetId: entry.id,
          targetTitle: title,
          editorId: req.user.id,
          action: 'update',
          before: {
            category: entry.category,
            title: entry.title,
            content: entry.content || '',
            keywords: prevKeywords,
          },
          after: { category, title, content, keywords },
          note: revisionNote,
        });
        notifyInfo = {
          worldbookTitle: worldbook.title,
          entryTitle: title,
          projectId: canon.lockedProjectIds[0] || null,
        };
      }
      return notifyInfo;
    });

    let notifyInfo = null;
    try {
      notifyInfo = tx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }

    if (notifyInfo) {
      notifyWorldbookCollaborators(
        req.params.id,
        req.user.id,
        `${req.user.username} 修订了正典世界书《${notifyInfo.worldbookTitle}》的词条「${notifyInfo.entryTitle}」。修订说明：${revisionNote}`,
        {
          kind: 'worldbook',
          title: '正典词条已修订',
          projectId: notifyInfo.projectId,
          action: 'worldbook',
          targetId: req.params.id,
        }
      );
    }
    res.json({ ok: true });
  });

  app.delete('/wf/api/worldbooks/:id/entries/:entryId', requireAuth, (req, res) => {
    const deleteEntryTx = db.transaction(() => {
      const entry = getOwnedWorldEntry(req.params.entryId, req.params.id, req.user.id);
      if (!entry) throw httpError(404, '设定条目不存在');
      const canon = getWorldbookCanonState(req.params.id);
      if (canon.locked) {
        throw httpError(409, '该世界书已进入正典防篡改保护，已有词条不可删除；如需调整请填写修订说明保留变更记录');
      }
      db.prepare('DELETE FROM worldbook_entries WHERE id = ? AND worldbook_id = ?').run(entry.id, req.params.id);
      touchWorldbook(req.params.id);
    });
    try {
      deleteEntryTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }
    res.json({ ok: true });
  });

  app.post('/wf/api/worldbooks/:id/relations', requireAuth, writingWriteLimiter, (req, res) => {
    const sourceEntryId = String(req.body?.sourceEntryId || '').trim();
    const targetEntryId = String(req.body?.targetEntryId || '').trim();
    const label = String(req.body?.label || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!sourceEntryId || !targetEntryId || sourceEntryId === targetEntryId) {
      return fail(res, 400, '请选择两个不同的设定条目');
    }
    if (!label) return fail(res, 400, '关系名称不能为空');
    if (checkMaxLength(res, label, MAX_WORLD_RELATION_LABEL_LENGTH, '关系名称')) return;
    if (checkMaxLength(res, description, MAX_WORLD_RELATION_DESCRIPTION_LENGTH, '关系说明')) return;

    const id = uuidv4();
    const createRelTx = db.transaction(() => {
      const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
      if (!worldbook) throw httpError(404, '世界书不存在');
      const count = db.prepare('SELECT COUNT(*) AS c FROM worldbook_relations WHERE worldbook_id = ?').get(worldbook.id).c;
      if (count >= 600) throw httpError(409, '单本世界书最多保存 600 条关系');
      if (!getOwnedWorldEntry(sourceEntryId, worldbook.id, req.user.id) ||
          !getOwnedWorldEntry(targetEntryId, worldbook.id, req.user.id)) {
        throw httpError(400, '关系条目不属于当前世界书');
      }
      const t = nowIso();
      db.prepare(
        `INSERT INTO worldbook_relations
         (id, worldbook_id, source_entry_id, target_entry_id, label, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, worldbook.id, sourceEntryId, targetEntryId, label, description, t, t);
      touchWorldbook(worldbook.id);
    });
    try {
      createRelTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }
    res.json({ ok: true, id });
  });

  app.post('/wf/api/worldbooks/:id/relations/:relationId', requireAuth, writingWriteLimiter, (req, res) => {
    const revisionNote = String(req.body?.revisionNote || '').trim();
    if (checkMaxLength(res, revisionNote, MAX_WORLDBOOK_REVISION_NOTE_LENGTH, '修订说明')) return;

    const tx = db.transaction(() => {
      const relation = getOwnedWorldRelation(req.params.relationId, req.params.id, req.user.id);
      if (!relation) throw httpError(404, '关系不存在');
      const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
      if (!worldbook) throw httpError(404, '世界书不存在');

      const sourceEntryId = req.body?.sourceEntryId === undefined
        ? relation.source_entry_id
        : String(req.body.sourceEntryId || '').trim();
      const targetEntryId = req.body?.targetEntryId === undefined
        ? relation.target_entry_id
        : String(req.body.targetEntryId || '').trim();
      const label = req.body?.label === undefined ? relation.label : String(req.body.label || '').trim();
      const description = req.body?.description === undefined
        ? (relation.description || '')
        : String(req.body.description || '').trim();

      if (!sourceEntryId || !targetEntryId || sourceEntryId === targetEntryId) {
        throw httpError(400, '请选择两个不同的设定条目');
      }
      const sourceEntry = getOwnedWorldEntry(sourceEntryId, req.params.id, req.user.id);
      const targetEntry = getOwnedWorldEntry(targetEntryId, req.params.id, req.user.id);
      if (!sourceEntry || !targetEntry) {
        throw httpError(400, '关系条目不属于当前世界书');
      }
      if (!label) throw httpError(400, '关系名称不能为空');
      if (label.length > MAX_WORLD_RELATION_LABEL_LENGTH) throw httpError(400, `关系名称不能超过 ${MAX_WORLD_RELATION_LABEL_LENGTH} 字`);
      if (description.length > MAX_WORLD_RELATION_DESCRIPTION_LENGTH) throw httpError(400, `关系说明不能超过 ${MAX_WORLD_RELATION_DESCRIPTION_LENGTH} 字`);

      const changed =
        sourceEntryId !== relation.source_entry_id ||
        targetEntryId !== relation.target_entry_id ||
        label !== relation.label ||
        description !== (relation.description || '');
      const canon = getWorldbookCanonState(req.params.id);
      if (canon.locked && changed && !revisionNote) {
        throw httpError(400, '该世界书已进入正典防篡改保护，修改关系设定必须填写修订说明');
      }

      const prevSource = db.prepare('SELECT title FROM worldbook_entries WHERE id = ?').get(relation.source_entry_id);
      const prevTarget = db.prepare('SELECT title FROM worldbook_entries WHERE id = ?').get(relation.target_entry_id);
      db.prepare(
        `UPDATE worldbook_relations
         SET source_entry_id = ?, target_entry_id = ?, label = ?, description = ?, updated_at = ?
         WHERE id = ? AND worldbook_id = ?`
      ).run(sourceEntryId, targetEntryId, label, description, nowIso(), relation.id, req.params.id);
      touchWorldbook(req.params.id);

      let notifyInfo = null;
      if (canon.locked && changed) {
        const relTitle = `${sourceEntry.title} → ${targetEntry.title}`;
        recordWorldbookRevision({
          worldbookId: req.params.id,
          targetType: 'relation',
          targetId: relation.id,
          targetTitle: relTitle,
          editorId: req.user.id,
          action: 'update',
          before: {
            sourceTitle: prevSource?.title || '',
            targetTitle: prevTarget?.title || '',
            label: relation.label,
            description: relation.description || '',
          },
          after: {
            sourceTitle: sourceEntry.title,
            targetTitle: targetEntry.title,
            label,
            description,
          },
          note: revisionNote,
        });
        notifyInfo = {
          worldbookTitle: worldbook.title,
          relTitle,
          label,
          projectId: canon.lockedProjectIds[0] || null,
        };
      }
      return notifyInfo;
    });

    let notifyInfo = null;
    try {
      notifyInfo = tx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }

    if (notifyInfo) {
      notifyWorldbookCollaborators(
        req.params.id,
        req.user.id,
        `${req.user.username} 修订了正典世界书《${notifyInfo.worldbookTitle}》的关系「${notifyInfo.relTitle} · ${notifyInfo.label}」。修订说明：${revisionNote}`,
        {
          kind: 'worldbook',
          title: '正典关系设定已修订',
          projectId: notifyInfo.projectId,
          action: 'worldbook',
          targetId: req.params.id,
        }
      );
    }
    res.json({ ok: true });
  });

  app.delete('/wf/api/worldbooks/:id/relations/:relationId', requireAuth, (req, res) => {
    const deleteRelTx = db.transaction(() => {
      const relation = getOwnedWorldRelation(req.params.relationId, req.params.id, req.user.id);
      if (!relation) throw httpError(404, '关系不存在');
      const canon = getWorldbookCanonState(req.params.id);
      if (canon.locked) {
        throw httpError(409, '该世界书已进入正典防篡改保护，已有关系不可删除；如需调整请填写修订说明保留变更记录');
      }
      db.prepare('DELETE FROM worldbook_relations WHERE id = ? AND worldbook_id = ?').run(relation.id, req.params.id);
      touchWorldbook(req.params.id);
    });
    try {
      deleteRelTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }
    res.json({ ok: true });
  });

  // ===== 正典修订历史 =====
  app.get('/wf/api/worldbooks/:id/revisions', requireAuth, (req, res) => {
    const worldbook = getWorldbookById(req.params.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const parsedLimit = req.query.limit === undefined ? 60 : parseInteger(req.query.limit);
    const limit = parsedLimit === null ? 60 : parsedLimit;
    res.json({
      revisions: getWorldbookRevisions(worldbook.id, limit),
    });
  });

  // ===== 词条补充建议（续写者提议 → 创建者审阅采纳） =====
  app.get('/wf/api/worldbooks/:id/proposals', requireAuth, (req, res) => {
    const worldbook = getWorldbookById(req.params.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    res.json({
      proposals: getWorldbookProposals(worldbook.id, req.user),
    });
  });

  app.post('/wf/api/worldbooks/:id/proposals', requireAuth, communityWriteLimiter, (req, res) => {
    const rawProposalType = req.body?.proposalType === undefined || req.body?.proposalType === ''
      ? 'new_entry'
      : String(req.body.proposalType).trim();
    if (!['new_entry', 'append_entry'].includes(rawProposalType)) {
      return fail(res, 400, '建议类型无效');
    }
    const proposalType = rawProposalType;
    const projectId = String(req.body?.projectId || '').trim();
    const targetEntryId = proposalType === 'append_entry' ? String(req.body?.targetEntryId || '').trim() : '';
    const content = String(req.body?.content || '').trim();
    const keywords = parseKeywords(req.body?.keywords);
    const reason = String(req.body?.reason || '').trim();
    if (!content) return fail(res, 400, '请填写建议补充的词条内容');
    if (checkMaxLength(res, content, MAX_WORLD_ENTRY_CONTENT_LENGTH, '词条内容')) return;
    if (checkMaxLength(res, reason, MAX_WORLDBOOK_PROPOSAL_REASON_LENGTH, '建议说明')) return;

    const id = uuidv4();
    const createProposalTx = db.transaction(() => {
      const worldbook = getWorldbookById(req.params.id);
      if (!worldbook) throw httpError(404, '世界书不存在');
      if (worldbook.owner_id === req.user.id) {
        throw httpError(400, '你是这本世界书的创建者，可以直接编辑词条，无需提交建议');
      }

      const project = db.prepare('SELECT id, name, worldbook_id FROM projects WHERE id = ?').get(projectId);
      if (!project || project.worldbook_id !== worldbook.id) {
        throw httpError(400, '请从绑定了该世界书的作品发起词条建议');
      }

      const pendingCount = db
        .prepare("SELECT COUNT(*) AS c FROM worldbook_proposals WHERE worldbook_id = ? AND proposer_id = ? AND status = 'pending'")
        .get(worldbook.id, req.user.id).c;
      if (pendingCount >= 20) {
        throw httpError(409, '你在这本世界书待审阅的建议已达上限（20 条），请待创建者处理后再提');
      }

      let targetEntry = null;
      if (proposalType === 'append_entry') {
        targetEntry = db
          .prepare('SELECT id, category, title, content, keywords FROM worldbook_entries WHERE id = ? AND worldbook_id = ?')
          .get(targetEntryId, worldbook.id);
        if (!targetEntry) throw httpError(404, '要补充的目标词条不存在');
      }

      const category = proposalType === 'append_entry'
        ? targetEntry.category
        : String(req.body?.category || '').trim();
      const title = proposalType === 'append_entry'
        ? targetEntry.title
        : String(req.body?.title || '').trim();

      if (!WORLD_ENTRY_CATEGORIES.has(category)) throw httpError(400, '设定分类无效');
      if (!title) throw httpError(400, '词条标题不能为空');
      if (title.length > MAX_WORLD_ENTRY_TITLE_LENGTH) {
        throw httpError(400, `词条标题不能超过 ${MAX_WORLD_ENTRY_TITLE_LENGTH} 字`);
      }

      const t = nowIso();
      db.prepare(
        `INSERT INTO worldbook_proposals
         (id, worldbook_id, project_id, proposer_id, proposal_type, target_entry_id,
          category, title, content, keywords, reason, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).run(
        id,
        worldbook.id,
        project.id,
        req.user.id,
        proposalType,
        targetEntry ? targetEntry.id : null,
        category,
        title,
        content,
        JSON.stringify(keywords),
        reason,
        t
      );

      return { worldbook, project, targetEntry, category, title };
    });

    let created;
    try {
      created = createProposalTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }

    const actionText = proposalType === 'append_entry'
      ? `建议补充已有词条「${created.targetEntry.title}」`
      : `建议新增${WORLD_CATEGORY_LABELS[created.category] || ''}词条「${created.title}」`;
    notifyUser(
      created.worldbook.owner_id,
      req.user.id,
      `${req.user.username} 在《${created.project.name}》中为世界书《${created.worldbook.title}》${actionText}，等待你的审阅。`,
      {
        kind: 'worldbook_proposal',
        title: '收到新的词条补充建议',
        projectId: created.project.id,
        action: 'worldbook',
        targetId: created.worldbook.id,
      }
    );
    res.json({ ok: true, id });
  });

  app.post('/wf/api/worldbooks/:id/proposals/:proposalId/review', requireAuth, (req, res) => {
    const decision = String(req.body?.decision || '').trim();
    if (!['accept', 'reject'].includes(decision)) return fail(res, 400, 'decision 必须是 accept 或 reject');
    const reviewNote = String(req.body?.reviewNote || '').trim();
    if (checkMaxLength(res, reviewNote, MAX_WORLDBOOK_REVISION_NOTE_LENGTH, '审阅说明')) return;

    const reviewTx = db.transaction(() => {
      const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
      if (!worldbook) throw httpError(404, '世界书不存在或无权审阅');
      const proposal = db
        .prepare('SELECT * FROM worldbook_proposals WHERE id = ? AND worldbook_id = ?')
        .get(req.params.proposalId, worldbook.id);
      if (!proposal) throw httpError(404, '词条建议不存在');
      if (proposal.status !== 'pending') throw httpError(409, '该条建议已被处理');

      const editedTitle = req.body?.editedTitle === undefined
        ? proposal.title
        : String(req.body.editedTitle || '').trim();
      const editedContent = req.body?.editedContent === undefined
        ? proposal.content
        : String(req.body.editedContent || '').trim();
      const editedKeywords = req.body?.editedKeywords === undefined
        ? parseKeywords(proposal.keywords)
        : parseKeywords(req.body.editedKeywords);
      if (decision === 'accept') {
        if (!editedTitle) throw httpError(400, '采纳词条标题不能为空');
        if (!editedContent) throw httpError(400, '采纳词条内容不能为空');
        if (editedTitle.length > MAX_WORLD_ENTRY_TITLE_LENGTH) {
          throw httpError(400, `词条标题不能超过 ${MAX_WORLD_ENTRY_TITLE_LENGTH} 字`);
        }
        if (editedContent.length > MAX_WORLD_ENTRY_CONTENT_LENGTH) {
          throw httpError(400, `词条内容不能超过 ${MAX_WORLD_ENTRY_CONTENT_LENGTH} 字`);
        }
      }

      const t = nowIso();
      let createdEntryId = '';
      const canon = getWorldbookCanonState(worldbook.id);
      let canonCollaboratorNotice = null;

      const proposalUpdated = db.prepare(
        `UPDATE worldbook_proposals
         SET status = ?, reviewer_id = ?, review_note = ?, reviewed_at = ?
         WHERE id = ? AND worldbook_id = ? AND status = 'pending'`
      ).run(decision === 'accept' ? 'accepted' : 'rejected', req.user.id, reviewNote, t, proposal.id, worldbook.id);
      if (proposalUpdated.changes !== 1) {
        throw httpError(409, '该条建议已被处理');
      }

      if (decision === 'accept') {
        if (proposal.proposal_type === 'append_entry') {
          if (!proposal.target_entry_id) {
            throw httpError(404, '目标词条已不存在，无法追加');
          }
          const target = db
            .prepare('SELECT * FROM worldbook_entries WHERE id = ? AND worldbook_id = ?')
            .get(proposal.target_entry_id, worldbook.id);
          if (!target) {
            throw httpError(404, '目标词条已不存在，无法追加');
          }
          const prevKeywords = parseKeywords(target.keywords);
          const mergedKeywords = Array.from(new Set([...prevKeywords, ...editedKeywords])).slice(0, 12);
          const mergedContent = req.body?.editedContent !== undefined
            ? editedContent
            : [target.content, editedContent].filter(Boolean).join('\n\n');
          if (mergedContent.length > MAX_WORLD_ENTRY_CONTENT_LENGTH) {
            throw httpError(400, `合并后的词条内容超出上限（${MAX_WORLD_ENTRY_CONTENT_LENGTH} 字）`);
          }
          db.prepare(
            `UPDATE worldbook_entries
             SET title = ?, content = ?, keywords = ?, updated_at = ?
             WHERE id = ? AND worldbook_id = ?`
          ).run(editedTitle, mergedContent, JSON.stringify(mergedKeywords), t, target.id, worldbook.id);
          createdEntryId = target.id;

          recordWorldbookRevision({
            worldbookId: worldbook.id,
            targetType: 'entry',
            targetId: target.id,
            targetTitle: editedTitle,
            editorId: req.user.id,
            action: 'accept_proposal',
            before: {
              category: target.category,
              title: target.title,
              content: target.content || '',
              keywords: prevKeywords,
            },
            after: {
              category: target.category,
              title: editedTitle,
              content: mergedContent,
              keywords: mergedKeywords,
            },
            note: reviewNote || `采纳词条补充建议：${proposal.reason || '剧情补充'}`,
          });

          if (canon.locked) {
            canonCollaboratorNotice = {
              title: '正典词条已补充更新',
              content: `${req.user.username} 采纳补充建议并更新了正典世界书《${worldbook.title}》的词条「${editedTitle}」。`,
            };
          }
        } else {
          const count = db.prepare('SELECT COUNT(*) AS c FROM worldbook_entries WHERE worldbook_id = ?').get(worldbook.id).c;
          if (count >= 300) {
            throw httpError(409, '单本世界书最多保存 300 条设定');
          }
          const nextOrder = db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM worldbook_entries WHERE worldbook_id = ? AND category = ?')
            .get(worldbook.id, proposal.category).n;
          createdEntryId = uuidv4();
          db.prepare(
            `INSERT INTO worldbook_entries
             (id, worldbook_id, category, title, content, keywords, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            createdEntryId,
            worldbook.id,
            proposal.category,
            editedTitle,
            editedContent,
            JSON.stringify(editedKeywords),
            nextOrder,
            t,
            t
          );
          recordWorldbookRevision({
            worldbookId: worldbook.id,
            targetType: 'entry',
            targetId: createdEntryId,
            targetTitle: editedTitle,
            editorId: req.user.id,
            action: 'accept_proposal',
            before: {},
            after: {
              category: proposal.category,
              title: editedTitle,
              content: editedContent,
              keywords: editedKeywords,
            },
            note: reviewNote || `采纳新增词条建议：${proposal.reason || '剧情新增'}`,
          });

          if (canon.locked) {
            canonCollaboratorNotice = {
              title: '正典世界书新增词条',
              content: `${req.user.username} 采纳建议并在正典世界书《${worldbook.title}》新增词条「${editedTitle}」。`,
            };
          }
        }
        touchWorldbook(worldbook.id);
      }

      return { worldbook, proposal, editedTitle, createdEntryId, canonCollaboratorNotice };
    });

    let outcome;
    try {
      outcome = reviewTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }

    const { worldbook, proposal, editedTitle, createdEntryId, canonCollaboratorNotice } = outcome;
    if (canonCollaboratorNotice) {
      notifyWorldbookCollaborators(
        worldbook.id,
        req.user.id,
        canonCollaboratorNotice.content,
        {
          kind: 'worldbook',
          title: canonCollaboratorNotice.title,
          projectId: proposal.project_id,
          action: 'worldbook',
          targetId: worldbook.id,
        },
        proposal.proposer_id ? [proposal.proposer_id] : []
      );
    }

    if (proposal.proposer_id && proposal.proposer_id !== req.user.id) {
      const msgText = decision === 'accept'
        ? `${req.user.username} 已采纳你为世界书《${worldbook.title}》提交的词条建议「${editedTitle}」${reviewNote ? `。说明：${reviewNote}` : '。'}`
        : `${req.user.username} 未采纳你为世界书《${worldbook.title}》提交的词条建议「${proposal.title}」${reviewNote ? `。说明：${reviewNote}` : '。'}`;
      notifyUser(proposal.proposer_id, req.user.id, msgText, {
        kind: 'worldbook_proposal',
        title: decision === 'accept' ? '词条补充建议已采纳' : '词条补充建议未采纳',
        projectId: proposal.project_id,
        action: 'worldbook',
        targetId: worldbook.id,
      });
    }

    res.json({ ok: true, status: decision === 'accept' ? 'accepted' : 'rejected', entryId: createdEntryId });
  });

  app.delete('/wf/api/worldbooks/:id/proposals/:proposalId', requireAuth, (req, res) => {
    const withdrawTx = db.transaction(() => {
      const proposal = db
        .prepare('SELECT id, proposer_id, status FROM worldbook_proposals WHERE id = ? AND worldbook_id = ?')
        .get(req.params.proposalId, req.params.id);
      if (!proposal) throw httpError(404, '词条建议不存在');
      if (proposal.proposer_id !== req.user.id) throw httpError(403, '只能撤回自己提交的词条建议');
      if (proposal.status !== 'pending') throw httpError(409, '该条建议已被处理，不可撤回');
      const updated = db
        .prepare("UPDATE worldbook_proposals SET status = 'withdrawn', reviewed_at = ? WHERE id = ? AND worldbook_id = ? AND status = 'pending'")
        .run(nowIso(), proposal.id, req.params.id);
      if (updated.changes !== 1) throw httpError(409, '该条建议已被处理，不可撤回');
    });
    try {
      withdrawTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      throw error;
    }
    res.json({ ok: true });
  });

  app.post('/wf/api/worldbooks/:id/ai-assist', requireAuth, aiLimiter, asyncHandler(async (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const mode = req.body?.mode === 'review' ? 'review' : 'entry';
    const category = WORLD_ENTRY_CATEGORIES.has(req.body?.category) ? req.body.category : 'character';
    const requirement = String(req.body?.requirement || '').trim();
    if (mode === 'entry' && !requirement) return fail(res, 400, '请填写希望补充的设定');
    if (checkMaxLength(res, requirement, MAX_AI_REQUIREMENT_LENGTH, 'AI 要求')) return;
    if (typeof provider.assistWorldbook !== 'function') return fail(res, 503, '当前 AI 服务不支持世界书辅助');
    const entries = getWorldbookEntries(worldbook.id);
    const relations = getWorldbookRelations(worldbook.id);
    const result = await provider.assistWorldbook({
      mode,
      category,
      requirement,
      context: buildWorldbookAIContext(worldbook, entries, relations),
    });
    if (result?.mode === 'review') {
      return res.json({ mode: 'review', review: String(result.review || '').slice(0, 4000), provider: provider.name });
    }
    const entry = result?.entry || {};
    return res.json({
      mode: 'entry',
      entry: {
        category: WORLD_ENTRY_CATEGORIES.has(entry.category) ? entry.category : category,
        title: String(entry.title || '').slice(0, MAX_WORLD_ENTRY_TITLE_LENGTH),
        content: String(entry.content || '').slice(0, MAX_WORLD_ENTRY_CONTENT_LENGTH),
        keywords: parseKeywords(entry.keywords),
      },
      provider: provider.name,
    });
  }));

  app.get('/wf/api/worldbooks/:id/export', requireAuth, (req, res) => {
    const worldbook = getWorldbookById(req.params.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const entries = getWorldbookEntries(worldbook.id);
    const relations = getWorldbookRelations(worldbook.id);
    const canon = getWorldbookCanonState(worldbook.id);
    const relationsBySource = new Map();
    for (const relation of relations) {
      if (!relationsBySource.has(relation.sourceEntryId)) relationsBySource.set(relation.sourceEntryId, []);
      relationsBySource.get(relation.sourceEntryId).push(relation);
    }

    const exportEntries = {};
    const linkedNames = canon.linkedProjects.map((p) => p.name).join('、');
    const overview = [
      `世界书：${worldbook.title}`,
      worldbook.genre ? `题材：${worldbook.genre}` : '',
      worldbook.tone ? `气质：${worldbook.tone}` : '',
      worldbook.premise ? `世界前提：${worldbook.premise}` : '',
      worldbook.core_conflict ? `核心冲突：${worldbook.core_conflict}` : '',
      worldbook.world_rules ? `世界规则：${worldbook.world_rules}` : '',
      linkedNames ? `关联小说：${linkedNames}` : '',
    ].filter(Boolean).join('\n');
    exportEntries[0] = buildWorldInfoEntry(0, {
      keys: [],
      comment: `${worldbook.title} · 世界总览`,
      content: overview,
      constant: true,
    });

    entries.forEach((entry, index) => {
      const relationLines = (relationsBySource.get(entry.id) || []).map((relation) =>
        `${entry.title}与${relation.targetTitle}的关系：${relation.label}${relation.description ? `，${relation.description}` : ''}`
      );
      const content = [
        `${WORLD_CATEGORY_LABELS[entry.category] || '设定'}：${entry.title}`,
        entry.content,
        ...relationLines,
      ].filter(Boolean).join('\n');
      const uid = index + 1;
      exportEntries[uid] = buildWorldInfoEntry(uid, {
        keys: entry.keywords.length ? entry.keywords : [entry.title],
        comment: `${WORLD_CATEGORY_LABELS[entry.category] || '设定'} · ${entry.title}`,
        content,
        constant: entry.category === 'rule',
      });
    });

    const payload = {
      name: worldbook.title,
      entries: exportEntries,
      extensions: {
        wanderingFiction: {
          worldbookId: worldbook.id,
          exportedAt: nowIso(),
          linkedProjectId: worldbook.linked_project_id || null,
          linkedProjectIds: canon.linkedProjects.map((p) => p.id),
        },
      },
    };
    const filename = encodeRfc5987(`${worldbook.title}-世界书.json`);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="worldbook.json"; filename*=UTF-8''${filename}`);
    res.send(JSON.stringify(payload, null, 2));
  });
}

module.exports = { registerWorldbookRoutes };
