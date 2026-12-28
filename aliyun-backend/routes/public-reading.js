'use strict';

const { createHash } = require('node:crypto');
const { nowIso, parseInteger, fail } = require('../wf-shared');

// Only the title, prose and its attribution bind a consent. Locks, notes, comments,
// readership and commercial settings may change without changing the edition.
function readingPermission(db, project, lines, account) {
  const authors = new Set(lines.map(line => line.author_id));
  if (!authors.has(account)) return null;
  const version = createHash('sha256').update(JSON.stringify([
    project.id, project.name, project.creator_id,
    lines.map(line => [line.id, line.seq, line.author_id, line.content, line.created_at, line.ai_assisted]),
  ])).digest('hex');
  const grants = db.prepare('SELECT author_id, byline FROM public_reading_consents WHERE project_id = ?').all(project.id);
  const mine = grants.find(row => row.author_id === account);
  const eligible = Boolean(project.creator_id && lines[0]?.seq === 1 &&
    lines[0].author_id === project.creator_id &&
    !db.prepare(`SELECT 1 FROM continuations c
      LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
      WHERE c.project_id = ? AND u.id IS NULL LIMIT 1`).get(project.id));
  return {
    version, eligible, agreed: grants.length, total: authors.size, byline: mine?.byline || '',
    published: Boolean(db.prepare('SELECT 1 FROM public_reading_stories WHERE id = ?').get(project.id)),
  };
}

function registerPublicReadingRoutes(app, ctx, sampleIds = new Set()) {
  const { db, requireAuth, requireSession, requireAdmin, writingWriteLimiter, writeAudit } = ctx;
  const pageSize = 20;
  const photoKeys = new Set(['angler', 'bench', 'cape', 'gate', 'window', 'cat']);
  const catalogue = `SELECT s.*, f.photo FROM public_reading_stories s
    LEFT JOIN public_reading_features f ON f.project_id = s.id`;
  const summary = ({ id, title, status, available, featured, photo }) => ({
    id, title, status, available: Boolean(available), featured: Boolean(featured), sample: sampleIds.has(id),
    ...(photo ? { photo } : {}),
  });
  // Page by work, not by author or paragraph. Use one consistent read, and order
  // signed names by their first contribution, even if two authors use one pen name.
  const shelf = db.prepare(`
    WITH page AS (
      SELECT *, CASE WHEN @picks THEN featuredAt ELSE publishedAt END AS position
      FROM (${catalogue}) WHERE @picks = 0 OR featured = 1
      ORDER BY position DESC, id LIMIT @limit OFFSET @offset
    )
    SELECT p.id, p.title, p.status, p.available, p.featured, p.photo, r.byline, COUNT(*) AS lines,
           MAX(CASE WHEN c.seq = 1 AND @picks THEN c.content END) AS content,
           MAX(CASE WHEN c.seq = 1 THEN substr(c.content, 1, 96) END) AS excerpt,
           MAX(CASE WHEN c.seq = 1 THEN c.ai_assisted END) AS ai
    FROM page p JOIN continuations c ON c.project_id = p.id
    JOIN public_reading_consents r ON r.project_id = p.id AND r.author_id = c.author_id
    GROUP BY p.id, c.author_id
    ORDER BY p.position DESC, p.id, MIN(c.seq)`);
  app.get('/wf/api/public/stories', (req, res) => {
    const page = req.query.page === undefined ? 1 : parseInteger(req.query.page);
    if (!page || page < 1 || page > 1000000) return fail(res, 400, '页码无效');
    if (req.query.featured !== undefined && !['1', '0'].includes(req.query.featured)) {
      return fail(res, 400, '精选筛选条件无效');
    }
    const picks = req.query.featured === '1' ? 1 : 0;
    const stories = [];
    for (const row of shelf.all({ picks, limit: pageSize + 1, offset: (page - 1) * pageSize })) {
      if (stories.at(-1)?.id !== row.id) {
        if (stories.length === pageSize) return res.json({ stories, hasMore: true });
        stories.push({
          ...summary(row), excerpt: row.excerpt.replace(/\s+/g, ' ').trim(),
          ...(picks ? { content: row.content } : {}),
          ...(row.ai ? { ai: true } : {}), bylines: [], authorCount: 0, lineCount: 0,
        });
      }
      const story = stories.at(-1);
      story.bylines.push(row.byline);
      story.authorCount++;
      story.lineCount += row.lines;
    }
    res.json({ stories, hasMore: false });
  });

  // The grant check and body must share a snapshot. Never consult profiles,
  // return login names, or fall back to a member-only project when unavailable.
  const readStory = db.transaction(id => {
    const story = db.prepare(catalogue + ' WHERE s.id = ?').get(id);
    if (!story) return null;
    const lines = db.prepare(`SELECT c.seq, c.content, c.created_at AS createdAt, r.byline, c.ai_assisted
      FROM continuations c JOIN public_reading_consents r
        ON r.project_id = c.project_id AND r.author_id = c.author_id
      WHERE c.project_id = ? ORDER BY c.seq`).all(id);
    return { ...summary(story), lines: lines.map(({ ai_assisted, ...line }) =>
      ai_assisted ? { ...line, ai: true } : line) };
  });
  app.get('/wf/api/public/stories/:id', (req, res) => {
    const story = readStory(req.params.id);
    if (!story) return fail(res, 404, '这篇作品目前未公开');
    res.json(story);
  });

  const selectStory = db.transaction((id, editor, featured, photo) => {
    const current = db.prepare(catalogue + ' WHERE s.id = ?').get(id);
    if (!current) return null;
    if (!featured && current.featured) {
      db.prepare('DELETE FROM public_reading_features WHERE project_id = ?').run(id);
      writeAudit(editor, 'unfeature_story', 'project', id, {});
    } else if (featured && !current.featured) {
      db.prepare(`INSERT INTO public_reading_features (project_id, selected_by, selected_at, photo)
        VALUES (?, ?, ?, ?)`).run(id, editor, nowIso(), photo ?? null);
      writeAudit(editor, 'feature_story', 'project', id, { photo });
    } else if (featured && photo && current.photo !== photo) {
      // Keep the original selection timestamp and editor when changing the photograph.
      db.prepare('UPDATE public_reading_features SET photo = ? WHERE project_id = ?').run(photo, id);
      writeAudit(editor, 'feature_story_photo', 'project', id, { photo });
    }
    const selected = featured && (photo ?? current.photo);
    return selected ? { featured, photo: selected } : { featured };
  });
  app.post('/wf/api/admin/featured/:id', requireAdmin, writingWriteLimiter, (req, res) => {
    const { featured, photo } = req.body || {};
    if (typeof featured !== 'boolean') return fail(res, 400, '请明确选择是否精选');
    if (photo !== undefined && !photoKeys.has(photo)) return fail(res, 400, '请选择图库中的照片');
    const result = selectStory.immediate(req.params.id, req.user.id, featured, photo);
    if (!result) return fail(res, 404, '这篇作品目前未公开');
    res.json(result);
  });

  const decide = db.transaction((id, account, { approve, byline, version }) => {
    const project = db.prepare('SELECT id, name, creator_id FROM projects WHERE id = ?').get(id);
    if (!project) return { status: 404, error: '作品不存在' };
    const lines = db.prepare(`SELECT id, seq, author_id, content, created_at, ai_assisted FROM continuations
      WHERE project_id = ? ORDER BY seq`).all(id);
    const permission = readingPermission(db, project, lines, account);
    if (!permission) return { status: 403, error: '只有执笔作者能为自己授权' };
    if (approve === true) {
      if (!permission.eligible) return { status: 409, error: '无法取得全部作者的授权' };
      if (version !== permission.version) return { status: 409, error: '正文已变化，请重新阅读后再决定' };
      if (typeof byline !== 'string' || !byline.trim() || [...byline.trim()].length > 24 || /[\p{Cc}\p{Cf}]/u.test(byline)) {
        return { status: 400, error: '请填写 1 至 24 字的公开署名' };
      }
      if (permission.byline && permission.byline !== byline.trim()) {
        return { status: 409, error: '已授权此版本，修改署名前请先撤回' };
      }
      db.prepare(`INSERT INTO public_reading_consents (project_id, author_id, byline, agreed_at)
        VALUES (?, ?, ?, ?) ON CONFLICT(project_id, author_id) DO NOTHING`).run(id, account, byline.trim(), nowIso());
    } else if (approve === false) {
      db.prepare('DELETE FROM public_reading_consents WHERE project_id = ? AND author_id = ?').run(id, account);
    } else {
      return { status: 400, error: '请明确选择是否授权' };
    }
    return readingPermission(db, project, lines, account);
  });
  // A logged-in author must still be able to retract if email binding rules change.
  const requirePermission = (req, res, next) =>
    (req.body?.approve === false ? requireSession : requireAuth)(req, res, next);
  app.post('/wf/api/projects/:id/public-reading', requirePermission, writingWriteLimiter, (req, res) => {
    const result = decide.immediate(req.params.id, req.user.id, req.body || {});
    if (result.error) return fail(res, result.status, result.error);
    res.json(result);
  });
}

module.exports = { registerPublicReadingRoutes, readingPermission };
