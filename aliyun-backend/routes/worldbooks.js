const { v4: uuidv4, v5: uuidv5 } = require('uuid');
const { blockedBeforePublish } = require('./admin-accounts');
const {
  MAX_PROJECT_NAME_LENGTH,
  validRelayNote,
  MAX_CONTINUATION_LENGTH,
  MAX_AI_REQUIREMENT_LENGTH,
  WORLDBOOK_RETIRED_MESSAGE,
  WORLD_CATEGORY_LABELS,
  nowIso,
  parseInteger,
  fail,
  asyncHandler,
  countEffectiveChars,
  checkMaxLength,
  checkMaxEffectiveLength,
  formatWorldbookPlainText,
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

function registerWorldbookRoutes(app, ctx) {
  const {
    db,
    provider,
    aiLimiter,
    writingWriteLimiter,
    requireAuth,
    writingDraftSnapshot,
    writingDraftConflict,
    saveWritingDraft,
    deleteWritingDraft,
    getWorldbookById,
    mapWorldbook,
    getWorldbookEntries,
    getWorldbookRelations,
    getWorldbookCanonState,
    getWorldbookCanonStatesBatch,
    getWorldbookRevisions,
    syncUserWritingAwards,
  } = ctx;

  function loadOwnedArchiveWorldbook(req, res) {
    const row = getWorldbookById(req.params.id);
    if (!row) {
      fail(res, 404, '历史世界书不存在');
      return null;
    }
    if (row.owner_id !== req.user.id) {
      fail(res, 403, '历史世界书归档仅本人可查看');
      return null;
    }
    return row;
  }

  function serveOwnedArchiveDetail(req, res) {
    res.set('Cache-Control', 'no-store');
    const row = loadOwnedArchiveWorldbook(req, res);
    if (!row) return;
    const canon = getWorldbookCanonState(row.id);
    const mapped = mapWorldbook(row);
    const entries = getWorldbookEntries(row.id);
    const relations = getWorldbookRelations(row.id);
    const plainText = formatWorldbookPlainText(mapped, entries, relations);
    return res.json({
      archived: true,
      worldbook: {
        ...mapped,
        authorName: mapped.ownerName,
        canEdit: false,
        archived: true,
        canonLocked: true,
        lockedProjectNames: canon.lockedProjectNames,
        linkedProjects: canon.linkedProjects,
        revisionsCount: canon.revisionsCount,
        pendingProposalCount: 0,
        plainText,
      },
      entries,
      relations,
      plainText,
    });
  }

  const retiredWorldbookWrite = (_req, res) => fail(res, 410, WORLDBOOK_RETIRED_MESSAGE);

  // A receipt is just the existing project. No second copy of the draft is kept.
  const validReceipt = key => typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);
  const receiptId = (userId, key) => uuidv5(JSON.stringify(['wf-opening', userId, key]), uuidv5.URL);
  const priorOpening = db.prepare(`SELECT p.name, c.content, c.relay_note FROM projects p
    LEFT JOIN continuations c ON c.project_id = p.id AND c.seq = 1
    WHERE p.id = ? AND p.creator_id = ?`);

  app.post('/wf/api/projects', requireAuth, asyncHandler(async (req, res) => {
    const relayNote = req.body?.relayNote;
    if (!validRelayNote(relayNote)) return fail(res, 400, '给下一位作者的留言最多 160 字');
    let name = String(req.body?.name || '').trim();
    const openingMode = String(req.body?.openingMode || '').trim();
    const openingText = String(req.body?.openingText || '').trim();
    const aiRequirement = String(req.body?.aiRequirement || '').trim();
    const requestedWorldbookId = String(req.body?.worldbookId || '').trim();
    const createWorldbook = req.body?.createWorldbook && typeof req.body.createWorldbook === 'object'
      ? req.body.createWorldbook
      : null;

    if (requestedWorldbookId || createWorldbook) {
      return fail(res, 410, '流浪世界书已下线，新建小说不再支持挂载世界书');
    }
    if (!['ai', 'manual'].includes(openingMode)) return fail(res, 400, 'openingMode 必须是 ai 或 manual');
    if (name && checkMaxLength(res, name, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (openingText && checkMaxEffectiveLength(res, openingText, MAX_CONTINUATION_LENGTH, '开头内容')) return;

    const requestId = req.body?.requestId;
    if (requestId != null && !validReceipt(requestId)) return fail(res, 400, '创建请求编号不正确');
    if (requestId && openingMode === 'ai' && (!name || !openingText)) {
      return fail(res, 400, '请先确认生成的标题和开篇正文');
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

    const projectId = requestId ? receiptId(req.user.id, requestId) : uuidv4();
    if (openingMode === 'ai' && blockedBeforePublish(db, req.user.id, res)) return;
    const t = nowIso();

    const tx = db.transaction(() => {
      // Check before the draft version. The original publish consumed the old
      // draft and a different device may already have started the next one.
      const prior = requestId && priorOpening.get(projectId, req.user.id);
      if (prior) {
        return prior.name === name && prior.content === trimmedOpening && prior.relay_note === (relayNote || '').trim()
          ? { replay: true }
          : { error: '这次提交已创建作品，请先核对作品内容' };
      }
      const conflict = writingDraftConflict(req.user.id, req.body?.ifVersion);
      if (conflict) return conflict;
      db.prepare(
        `INSERT INTO projects
         (id, name, status, creator_id, current_writer_id, worldbook_id, worldbook_linked_at, lock_version, created_at, updated_at)
         VALUES (?, ?, 'in_progress', ?, NULL, NULL, NULL, 0, ?, ?)`
      ).run(projectId, name, req.user.id, t, t);

      db.prepare(
        'INSERT INTO continuations (id, project_id, author_id, content, effective_chars, seq, created_at, ai_assisted, relay_note) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)'
      ).run(uuidv4(), projectId, req.user.id, trimmedOpening, countEffectiveChars(trimmedOpening), t, openingMode === 'ai' ? 1 : 0, (relayNote || '').trim());
      deleteWritingDraft(req.user.id, 'opening');
    });

    const result = tx.immediate();
    if (result?.error) return res.status(409).json(result);

    const awardSync = result?.replay ? null : syncUserWritingAwards(req.user.id, { notify: true });
    res.json({
      ok: true,
      projectId,
      worldbookId: '',
      opening: trimmedOpening,
      newlyUnlockedAwards: awardSync?.newlyUnlocked || [],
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
    const snapshot = writingDraftSnapshot(req.user.id);
    const { requestId } = req.query;
    if (requestId != null) {
      if (!validReceipt(requestId)) return fail(res, 400, '创建请求编号不正确');
      const id = receiptId(req.user.id, requestId);
      snapshot.publishedProjectId = db.prepare('SELECT id FROM projects WHERE id = ? AND creator_id = ?')
        .get(id, req.user.id)?.id || null;
    }
    return res.set('Cache-Control', 'no-store').json(snapshot);
  });

  app.post('/wf/api/writing-drafts/opening', requireAuth, writingWriteLimiter, (req, res) => {
    const relayNote = req.body?.relayNote;
    if (!validRelayNote(relayNote)) return fail(res, 400, '给下一位作者的留言最多 160 字');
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
    const result = db.transaction(() => {
      const conflict = writingDraftConflict(req.user.id, req.body?.ifVersion);
      if (conflict) return conflict;
      if (!title && !content && !aiRequirement && !relayNote) deleteWritingDraft(req.user.id, 'opening');
      else saveWritingDraft({ ownerId: req.user.id, type: 'opening', openingMode, title, content, aiRequirement, relayNote });
      return { ok: true, ...writingDraftSnapshot(req.user.id) };
    }).immediate();
    return res.status(result.ok ? 200 : 409).json(result);
  });

  app.delete('/wf/api/writing-drafts/opening', requireAuth, (req, res) => {
    const result = db.transaction(() => {
      const conflict = writingDraftConflict(req.user.id, req.body?.ifVersion);
      if (conflict) return conflict;
      deleteWritingDraft(req.user.id, 'opening');
      return { ok: true };
    }).immediate();
    return res.status(result.ok ? 200 : 409).json(result);
  });

  // ===== 历史世界书只读归档接口（仅本人可见、严格只读） =====
  app.get('/wf/api/worldbooks/projects', requireAuth, (_req, res) => {
    res.json({ projects: [], archived: true });
  });

  app.get('/wf/api/worldbooks', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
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
    const canonMap = getWorldbookCanonStatesBatch(rows.map((r) => r.id), { includeCounts: false });
    res.json({
      archived: true,
      worldbooks: rows.map((row) => {
        const canon = canonMap.get(row.id) || {
          linkedProjects: [],
          locked: true,
          lockedProjectNames: [],
        };
        return {
          ...mapWorldbook(row),
          canEdit: false,
          archived: true,
          entryCount: Number(row.entry_count || 0),
          relationCount: Number(row.relation_count || 0),
          linkedProjects: canon.linkedProjects,
          linkedProjectCount: canon.linkedProjects.length,
          canonLocked: true,
          lockedProjectNames: canon.lockedProjectNames,
          revisionsCount: 0,
          pendingProposalCount: 0,
        };
      }),
    });
  });

  // 公开广场已随世界书下线收敛，保留空只读响应兼容旧版安卓客户端。
  app.get('/wf/api/public/worldbooks', requireAuth, (_req, res) => {
    res.set('Cache-Control', 'no-store');
    return res.json({ worldbooks: [], hasMore: false, archived: true });
  });

  app.get('/wf/api/public/worldbooks/:id', requireAuth, serveOwnedArchiveDetail);
  app.get('/wf/api/worldbooks/:id', requireAuth, serveOwnedArchiveDetail);

  app.get('/wf/api/worldbooks/:id/revisions', requireAuth, (req, res) => {
    const row = loadOwnedArchiveWorldbook(req, res);
    if (!row) return;
    const parsedLimit = req.query.limit === undefined ? 60 : parseInteger(req.query.limit);
    const limit = parsedLimit === null ? 60 : parsedLimit;
    return res.json({
      archived: true,
      revisions: getWorldbookRevisions(row.id, limit),
    });
  });

  app.get('/wf/api/worldbooks/:id/proposals', requireAuth, (req, res) => {
    const row = loadOwnedArchiveWorldbook(req, res);
    if (!row) return;
    return res.json({ archived: true, proposals: [] });
  });

  app.get('/wf/api/worldbooks/:id/export', requireAuth, (req, res) => {
    const worldbook = loadOwnedArchiveWorldbook(req, res);
    if (!worldbook) return;
    const entries = getWorldbookEntries(worldbook.id);
    const relations = getWorldbookRelations(worldbook.id);
    const format = String(req.query.format || 'json').trim().toLowerCase();

    if (format === 'txt') {
      const text = formatWorldbookPlainText(mapWorldbook(worldbook), entries, relations);
      const filename = encodeRfc5987(`${worldbook.title}-历史世界书.txt`);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="worldbook.txt"; filename*=UTF-8''${filename}`);
      return res.send(text);
    }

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
          archived: true,
          exportedAt: nowIso(),
          linkedProjectId: worldbook.linked_project_id || null,
          linkedProjectIds: canon.linkedProjects.map((p) => p.id),
        },
      },
    };
    const filename = encodeRfc5987(`${worldbook.title}-世界书.json`);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="worldbook.json"; filename*=UTF-8''${filename}`);
    return res.send(JSON.stringify(payload, null, 2));
  });

  // ===== 所有世界书写/删/提案/AI 接口均已退役 =====
  app.post('/wf/api/worldbooks', requireAuth, retiredWorldbookWrite);
  app.post('/wf/api/worldbooks/:id', requireAuth, retiredWorldbookWrite);
  app.delete('/wf/api/worldbooks/:id', requireAuth, retiredWorldbookWrite);
  app.post('/wf/api/worldbooks/:id/publication', requireAuth, retiredWorldbookWrite);
  app.post('/wf/api/worldbooks/:id/entries', requireAuth, retiredWorldbookWrite);
  app.post('/wf/api/worldbooks/:id/entries/:entryId', requireAuth, retiredWorldbookWrite);
  app.delete('/wf/api/worldbooks/:id/entries/:entryId', requireAuth, retiredWorldbookWrite);
  app.post('/wf/api/worldbooks/:id/relations', requireAuth, retiredWorldbookWrite);
  app.post('/wf/api/worldbooks/:id/relations/:relationId', requireAuth, retiredWorldbookWrite);
  app.delete('/wf/api/worldbooks/:id/relations/:relationId', requireAuth, retiredWorldbookWrite);
  app.post('/wf/api/worldbooks/:id/proposals', requireAuth, retiredWorldbookWrite);
  app.post('/wf/api/worldbooks/:id/proposals/:proposalId/review', requireAuth, retiredWorldbookWrite);
  app.delete('/wf/api/worldbooks/:id/proposals/:proposalId', requireAuth, retiredWorldbookWrite);
  app.post('/wf/api/worldbooks/:id/ai-assist', requireAuth, retiredWorldbookWrite);
}

module.exports = { registerWorldbookRoutes };
