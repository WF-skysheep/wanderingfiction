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
  WORLD_ENTRY_CATEGORIES,
  WORLD_CATEGORY_LABELS,
  nowIso,
  fail,
  asyncHandler,
  checkMaxLength,
  parseKeywords,
  buildWorldInfoEntry,
} = require('../wf-shared');

function registerWorldbookRoutes(app, ctx) {
  const {
    db,
    provider,
    aiLimiter,
    requireAuth,
    mapWritingDraft,
    getWritingDraft,
    saveWritingDraft,
    deleteWritingDraft,
    getOwnedWorldbook,
    mapWorldbook,
    getWorldbookEntries,
    getWorldbookRelations,
    touchWorldbook,
    validateLinkedProject,
    getOwnedWorldEntry,
    getOwnedWorldRelation,
    buildWorldbookAIContext,
  } = ctx;

  app.post('/wf/api/projects', requireAuth, asyncHandler(async (req, res) => {
    let name = String(req.body?.name || '').trim();
    const openingMode = String(req.body?.openingMode || '').trim();
    let openingText = String(req.body?.openingText || '').trim();
    const aiRequirement = String(req.body?.aiRequirement || '').trim();

    if (!['ai', 'manual'].includes(openingMode)) return fail(res, 400, 'openingMode 必须是 ai 或 manual');

    let firstParagraph = openingText;
    if (openingMode === 'ai') {
      if (aiRequirement) {
        if (checkMaxLength(res, aiRequirement, MAX_AI_REQUIREMENT_LENGTH, '创作要求')) return;
        const draft = await provider.generateProjectDraft(aiRequirement);
        name = String(name || draft.title || '').trim();
        firstParagraph = String(openingText || draft.opening || '').trim();
      } else {
        if (!name) return fail(res, 400, '请填写项目名或 AI 创作要求');
        firstParagraph = await provider.generateOpening(name);
      }
    }
    if (!name) return fail(res, 400, '项目名不能为空');
    if (checkMaxLength(res, name, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (!String(firstParagraph || '').trim()) return fail(res, 400, '开头内容不能为空');
    if (checkMaxLength(res, firstParagraph, MAX_CONTINUATION_LENGTH, '开头内容')) return;

    const projectId = uuidv4();
    const t = nowIso();

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO projects (id, name, status, creator_id, current_writer_id, lock_version, created_at, updated_at)
         VALUES (?, ?, 'in_progress', ?, NULL, 0, ?, ?)`
      ).run(projectId, name, req.user.id, t, t);

      db.prepare(
        'INSERT INTO continuations (id, project_id, author_id, content, seq, created_at) VALUES (?, ?, ?, ?, 1, ?)'
      ).run(uuidv4(), projectId, req.user.id, String(firstParagraph).trim(), t);
      deleteWritingDraft(req.user.id, 'opening');
    });

    tx();
    res.json({ ok: true, projectId, opening: String(firstParagraph).trim() });
  }));

  app.post('/wf/api/ai/opening', aiLimiter, requireAuth, asyncHandler(async (req, res) => {
    const name = String(req.body?.name || '').trim() || '流浪小说';
    if (checkMaxLength(res, name, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    const opening = await provider.generateOpening(name);
    return res.json({ opening, provider: provider.name });
  }));

  app.post('/wf/api/ai/project-draft', aiLimiter, requireAuth, asyncHandler(async (req, res) => {
    const requirement = String(req.body?.requirement || '').trim();
    if (!requirement) return fail(res, 400, '请填写 AI 创作要求');
    if (checkMaxLength(res, requirement, MAX_AI_REQUIREMENT_LENGTH, '创作要求')) return;
    const draft = await provider.generateProjectDraft(requirement);
    if (checkMaxLength(res, draft.title, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (checkMaxLength(res, draft.opening, MAX_CONTINUATION_LENGTH, '开头内容')) return;
    return res.json({ title: draft.title, opening: draft.opening, provider: provider.name });
  }));

  app.get('/wf/api/writing-drafts/opening', requireAuth, (req, res) => {
    return res.json({
      draft: mapWritingDraft(getWritingDraft(req.user.id, 'opening')),
    });
  });

  app.post('/wf/api/writing-drafts/opening', requireAuth, (req, res) => {
    const openingMode = String(req.body?.openingMode || 'manual').trim();
    const title = String(req.body?.title || '');
    const content = String(req.body?.content || '');
    const aiRequirement = String(req.body?.aiRequirement || '');
    if (!['manual', 'ai'].includes(openingMode)) {
      return fail(res, 400, 'openingMode 必须是 ai 或 manual');
    }
    if (checkMaxLength(res, title, MAX_PROJECT_NAME_LENGTH, '项目名')) return;
    if (checkMaxLength(res, content, MAX_CONTINUATION_LENGTH, '开头内容')) return;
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
        `SELECT id, name, status, created_at, updated_at
         FROM projects
         WHERE creator_id = ?
         ORDER BY updated_at DESC`
      )
      .all(req.user.id)
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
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
                (SELECT COUNT(*) FROM worldbook_entries e WHERE e.worldbook_id = w.id) AS entry_count,
                (SELECT COUNT(*) FROM worldbook_relations r WHERE r.worldbook_id = w.id) AS relation_count
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         WHERE w.owner_id = ?
         ORDER BY w.updated_at DESC`
      )
      .all(req.user.id);
    res.json({
      worldbooks: rows.map((row) => ({
        ...mapWorldbook(row),
        entryCount: Number(row.entry_count || 0),
        relationCount: Number(row.relation_count || 0),
      })),
    });
  });

  app.post('/wf/api/worldbooks', requireAuth, (req, res) => {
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
    if (linkedProjectId && !validateLinkedProject(linkedProjectId, req.user.id)) {
      return fail(res, 400, '只能关联自己创建的流浪小说');
    }

    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO worldbooks
       (id, owner_id, title, genre, tone, premise, core_conflict, world_rules, linked_project_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.user.id, title, genre, tone, premise, coreConflict, worldRules, linkedProjectId || null, t, t);
    res.json({ ok: true, id });
  });

  app.get('/wf/api/public/worldbooks', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const pageSize = 18;
    const page = Number(req.query.page ?? 1);
    const offset = (page - 1) * pageSize;
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(offset)) {
      return fail(res, 400, '页码无效');
    }

    const query = String(req.query.q || '').trim().slice(0, MAX_WORLDBOOK_TITLE_LENGTH);
    const rows = db.prepare(
      `SELECT w.id, w.title, w.genre, w.tone, u.username AS author_name
       FROM worldbook_publications publication
       JOIN worldbooks w ON w.id = publication.worldbook_id
       JOIN users u ON u.id = w.owner_id
       WHERE ? = '' OR instr(lower(w.title), lower(?)) > 0
         OR instr(lower(w.genre), lower(?)) > 0 OR instr(lower(u.username), lower(?)) > 0
       ORDER BY publication.published_at DESC, publication.worldbook_id
       LIMIT ? OFFSET ?`
    ).all(query, query, query, query, pageSize + 1, offset);
    return res.json({
      worldbooks: rows.slice(0, pageSize).map((row) => ({
        id: row.id,
        title: row.title,
        genre: row.genre,
        tone: row.tone,
        authorName: row.author_name,
      })),
      hasMore: rows.length > pageSize,
    });
  });

  app.get('/wf/api/public/worldbooks/:id', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const row = db.prepare(
      `SELECT w.id, w.title, w.genre, w.tone, w.premise, w.core_conflict, w.world_rules,
              u.username AS author_name
       FROM worldbook_publications publication
       JOIN worldbooks w ON w.id = publication.worldbook_id
       JOIN users u ON u.id = w.owner_id
       WHERE publication.worldbook_id = ?`
    ).get(req.params.id);
    if (!row) return fail(res, 404, '这本世界书当前未公开');
    return res.json({
      worldbook: {
        id: row.id,
        title: row.title,
        genre: row.genre,
        tone: row.tone,
        authorName: row.author_name,
        premise: row.premise,
        coreConflict: row.core_conflict,
        worldRules: row.world_rules,
      },
      entries: getWorldbookEntries(row.id),
      relations: getWorldbookRelations(row.id),
    });
  });

  app.post('/wf/api/worldbooks/:id/publication', requireAuth, (req, res) => {
    const book = getOwnedWorldbook(req.params.id, req.user.id);
    if (!book) return fail(res, 404, '世界书不存在');

    const isPublic = req.body?.isPublic;
    if (typeof isPublic !== 'boolean') return fail(res, 400, '请选择公开或撤回');
    if (isPublic) {
      db.prepare(
        'INSERT INTO worldbook_publications (worldbook_id, published_at) VALUES (?, ?) ON CONFLICT(worldbook_id) DO NOTHING'
      ).run(book.id, nowIso());
    } else {
      db.prepare('DELETE FROM worldbook_publications WHERE worldbook_id = ?').run(book.id);
    }
    return res.json({ ok: true, isPublic });
  });

  app.get('/wf/api/worldbooks/:id', requireAuth, (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    res.json({
      worldbook: { ...mapWorldbook(worldbook), isPublic: Boolean(worldbook.is_public) },
      entries: getWorldbookEntries(worldbook.id),
      relations: getWorldbookRelations(worldbook.id),
    });
  });

  app.post('/wf/api/worldbooks/:id', requireAuth, (req, res) => {
    const current = getOwnedWorldbook(req.params.id, req.user.id);
    if (!current) return fail(res, 404, '世界书不存在');
    const title = req.body?.title === undefined ? current.title : String(req.body.title || '').trim();
    const genre = req.body?.genre === undefined ? current.genre : String(req.body.genre || '').trim();
    const tone = req.body?.tone === undefined ? current.tone : String(req.body.tone || '').trim();
    const premise = req.body?.premise === undefined ? current.premise : String(req.body.premise || '').trim();
    const coreConflict = req.body?.coreConflict === undefined ? current.core_conflict : String(req.body.coreConflict || '').trim();
    const worldRules = req.body?.worldRules === undefined ? current.world_rules : String(req.body.worldRules || '').trim();
    const linkedProjectId = req.body?.linkedProjectId === undefined
      ? String(current.linked_project_id || '')
      : String(req.body.linkedProjectId || '').trim();
    if (!title) return fail(res, 400, '世界书名称不能为空');
    if (checkMaxLength(res, title, MAX_WORLDBOOK_TITLE_LENGTH, '世界书名称')) return;
    if (checkMaxLength(res, genre, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '题材')) return;
    if (checkMaxLength(res, tone, MAX_WORLDBOOK_SHORT_FIELD_LENGTH, '气质')) return;
    if (checkMaxLength(res, premise, MAX_WORLDBOOK_TEXT_LENGTH, '世界前提')) return;
    if (checkMaxLength(res, coreConflict, MAX_WORLDBOOK_TEXT_LENGTH, '核心冲突')) return;
    if (checkMaxLength(res, worldRules, MAX_WORLDBOOK_TEXT_LENGTH, '世界规则')) return;
    if (linkedProjectId && !validateLinkedProject(linkedProjectId, req.user.id)) {
      return fail(res, 400, '只能关联自己创建的流浪小说');
    }

    db.prepare(
      `UPDATE worldbooks
       SET title = ?, genre = ?, tone = ?, premise = ?, core_conflict = ?, world_rules = ?,
           linked_project_id = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(
      title,
      genre,
      tone,
      premise,
      coreConflict,
      worldRules,
      linkedProjectId || null,
      nowIso(),
      current.id,
      req.user.id
    );
    res.json({ ok: true });
  });

  app.delete('/wf/api/worldbooks/:id', requireAuth, (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    db.prepare('DELETE FROM worldbooks WHERE id = ? AND owner_id = ?').run(worldbook.id, req.user.id);
    res.json({ ok: true });
  });

  app.post('/wf/api/worldbooks/:id/entries', requireAuth, (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const count = db.prepare('SELECT COUNT(*) AS c FROM worldbook_entries WHERE worldbook_id = ?').get(worldbook.id).c;
    if (count >= 300) return fail(res, 409, '单本世界书最多保存 300 条设定');
    const category = String(req.body?.category || '').trim();
    const title = String(req.body?.title || '').trim();
    const content = String(req.body?.content || '').trim();
    const keywords = parseKeywords(req.body?.keywords);
    if (!WORLD_ENTRY_CATEGORIES.has(category)) return fail(res, 400, '设定分类无效');
    if (!title) return fail(res, 400, '设定标题不能为空');
    if (checkMaxLength(res, title, MAX_WORLD_ENTRY_TITLE_LENGTH, '设定标题')) return;
    if (checkMaxLength(res, content, MAX_WORLD_ENTRY_CONTENT_LENGTH, '设定内容')) return;

    const nextOrder = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM worldbook_entries WHERE worldbook_id = ? AND category = ?')
      .get(worldbook.id, category).n;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO worldbook_entries
       (id, worldbook_id, category, title, content, keywords, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, worldbook.id, category, title, content, JSON.stringify(keywords), nextOrder, t, t);
    touchWorldbook(worldbook.id);
    res.json({ ok: true, id });
  });

  app.post('/wf/api/worldbooks/:id/entries/:entryId', requireAuth, (req, res) => {
    const entry = getOwnedWorldEntry(req.params.entryId, req.params.id, req.user.id);
    if (!entry) return fail(res, 404, '设定条目不存在');
    const category = req.body?.category === undefined ? entry.category : String(req.body.category || '').trim();
    const title = req.body?.title === undefined ? entry.title : String(req.body.title || '').trim();
    const content = req.body?.content === undefined ? entry.content : String(req.body.content || '').trim();
    const keywords = req.body?.keywords === undefined ? parseKeywords(entry.keywords) : parseKeywords(req.body.keywords);
    const sortOrder = req.body?.sortOrder === undefined
      ? Number(entry.sort_order || 0)
      : Math.max(-10000, Math.min(10000, Number.parseInt(req.body.sortOrder, 10) || 0));
    if (!WORLD_ENTRY_CATEGORIES.has(category)) return fail(res, 400, '设定分类无效');
    if (!title) return fail(res, 400, '设定标题不能为空');
    if (checkMaxLength(res, title, MAX_WORLD_ENTRY_TITLE_LENGTH, '设定标题')) return;
    if (checkMaxLength(res, content, MAX_WORLD_ENTRY_CONTENT_LENGTH, '设定内容')) return;

    db.prepare(
      `UPDATE worldbook_entries
       SET category = ?, title = ?, content = ?, keywords = ?, sort_order = ?, updated_at = ?
       WHERE id = ? AND worldbook_id = ?`
    ).run(category, title, content, JSON.stringify(keywords), sortOrder, nowIso(), entry.id, req.params.id);
    touchWorldbook(req.params.id);
    res.json({ ok: true });
  });

  app.delete('/wf/api/worldbooks/:id/entries/:entryId', requireAuth, (req, res) => {
    const entry = getOwnedWorldEntry(req.params.entryId, req.params.id, req.user.id);
    if (!entry) return fail(res, 404, '设定条目不存在');
    db.prepare('DELETE FROM worldbook_entries WHERE id = ? AND worldbook_id = ?').run(entry.id, req.params.id);
    touchWorldbook(req.params.id);
    res.json({ ok: true });
  });

  app.post('/wf/api/worldbooks/:id/relations', requireAuth, (req, res) => {
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const count = db.prepare('SELECT COUNT(*) AS c FROM worldbook_relations WHERE worldbook_id = ?').get(worldbook.id).c;
    if (count >= 600) return fail(res, 409, '单本世界书最多保存 600 条关系');
    const sourceEntryId = String(req.body?.sourceEntryId || '').trim();
    const targetEntryId = String(req.body?.targetEntryId || '').trim();
    const label = String(req.body?.label || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!sourceEntryId || !targetEntryId || sourceEntryId === targetEntryId) {
      return fail(res, 400, '请选择两个不同的设定条目');
    }
    if (!getOwnedWorldEntry(sourceEntryId, worldbook.id, req.user.id) ||
        !getOwnedWorldEntry(targetEntryId, worldbook.id, req.user.id)) {
      return fail(res, 400, '关系条目不属于当前世界书');
    }
    if (!label) return fail(res, 400, '关系名称不能为空');
    if (checkMaxLength(res, label, MAX_WORLD_RELATION_LABEL_LENGTH, '关系名称')) return;
    if (checkMaxLength(res, description, MAX_WORLD_RELATION_DESCRIPTION_LENGTH, '关系说明')) return;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO worldbook_relations
       (id, worldbook_id, source_entry_id, target_entry_id, label, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, worldbook.id, sourceEntryId, targetEntryId, label, description, t, t);
    touchWorldbook(worldbook.id);
    res.json({ ok: true, id });
  });

  app.post('/wf/api/worldbooks/:id/relations/:relationId', requireAuth, (req, res) => {
    const relation = getOwnedWorldRelation(req.params.relationId, req.params.id, req.user.id);
    if (!relation) return fail(res, 404, '关系不存在');
    const sourceEntryId = req.body?.sourceEntryId === undefined
      ? relation.source_entry_id
      : String(req.body.sourceEntryId || '').trim();
    const targetEntryId = req.body?.targetEntryId === undefined
      ? relation.target_entry_id
      : String(req.body.targetEntryId || '').trim();
    const label = req.body?.label === undefined ? relation.label : String(req.body.label || '').trim();
    const description = req.body?.description === undefined
      ? relation.description
      : String(req.body.description || '').trim();
    if (!sourceEntryId || !targetEntryId || sourceEntryId === targetEntryId) {
      return fail(res, 400, '请选择两个不同的设定条目');
    }
    if (!getOwnedWorldEntry(sourceEntryId, req.params.id, req.user.id) ||
        !getOwnedWorldEntry(targetEntryId, req.params.id, req.user.id)) {
      return fail(res, 400, '关系条目不属于当前世界书');
    }
    if (!label) return fail(res, 400, '关系名称不能为空');
    if (checkMaxLength(res, label, MAX_WORLD_RELATION_LABEL_LENGTH, '关系名称')) return;
    if (checkMaxLength(res, description, MAX_WORLD_RELATION_DESCRIPTION_LENGTH, '关系说明')) return;
    db.prepare(
      `UPDATE worldbook_relations
       SET source_entry_id = ?, target_entry_id = ?, label = ?, description = ?, updated_at = ?
       WHERE id = ? AND worldbook_id = ?`
    ).run(sourceEntryId, targetEntryId, label, description, nowIso(), relation.id, req.params.id);
    touchWorldbook(req.params.id);
    res.json({ ok: true });
  });

  app.delete('/wf/api/worldbooks/:id/relations/:relationId', requireAuth, (req, res) => {
    const relation = getOwnedWorldRelation(req.params.relationId, req.params.id, req.user.id);
    if (!relation) return fail(res, 404, '关系不存在');
    db.prepare('DELETE FROM worldbook_relations WHERE id = ? AND worldbook_id = ?').run(relation.id, req.params.id);
    touchWorldbook(req.params.id);
    res.json({ ok: true });
  });

  app.post('/wf/api/worldbooks/:id/ai-assist', aiLimiter, requireAuth, asyncHandler(async (req, res) => {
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
    const worldbook = getOwnedWorldbook(req.params.id, req.user.id);
    if (!worldbook) return fail(res, 404, '世界书不存在');
    const entries = getWorldbookEntries(worldbook.id);
    const relations = getWorldbookRelations(worldbook.id);
    const relationsBySource = new Map();
    for (const relation of relations) {
      if (!relationsBySource.has(relation.sourceEntryId)) relationsBySource.set(relation.sourceEntryId, []);
      relationsBySource.get(relation.sourceEntryId).push(relation);
    }

    const exportEntries = {};
    const overview = [
      `世界书：${worldbook.title}`,
      worldbook.genre ? `题材：${worldbook.genre}` : '',
      worldbook.tone ? `气质：${worldbook.tone}` : '',
      worldbook.premise ? `世界前提：${worldbook.premise}` : '',
      worldbook.core_conflict ? `核心冲突：${worldbook.core_conflict}` : '',
      worldbook.world_rules ? `世界规则：${worldbook.world_rules}` : '',
      worldbook.linked_project_name ? `关联小说：${worldbook.linked_project_name}` : '',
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
        },
      },
    };
    const filename = encodeURIComponent(`${worldbook.title}-世界书.json`);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
    res.send(JSON.stringify(payload, null, 2));
  });
}

module.exports = { registerWorldbookRoutes };
