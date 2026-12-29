'use strict';

const { createHash } = require('node:crypto');
const { nowIso, beijingDateKey, parseInteger, fail, checkMaxEffectiveLength, MAX_CONTINUATION_LENGTH } = require('../wf-shared');

// The caller's transaction must include the creation or verification of
// the text. A continuation may sign just itself, never other unsigned work.
function grantReading(db, projectId, authorId, byline, at, lineId = null) {
  db.prepare(`INSERT INTO public_reading_consents (project_id,author_id,byline,agreed_at)
    VALUES (?,?,?,?) ON CONFLICT(project_id,author_id) DO NOTHING`).run(projectId, authorId, byline, at);
  db.prepare(`INSERT INTO public_reading_line_grants (continuation_id,project_id,author_id,agreed_at)
    SELECT id,project_id,author_id,? FROM continuations
    WHERE project_id=? AND author_id=? AND (? IS NULL OR id=?)
    ON CONFLICT(continuation_id) DO NOTHING`).run(at, projectId, authorId, lineId, lineId);
}

// This snapshot guards a later explicit decision about the author's existing
// contributions. A new contribution gets a separate decision at publication.
function readingPermission(db, project, lines, account) {
  const authors = new Set(lines.map(line => line.author_id));
  if (!authors.has(account)) return null;
  const version = createHash('sha256').update(JSON.stringify([
    project.id, project.name, project.creator_id,
    lines.map(line => [line.id, line.seq, line.author_id, line.content, line.created_at, line.ai_assisted]),
  ])).digest('hex');
  const grants = new Set(db.prepare('SELECT continuation_id FROM public_reading_line_grants WHERE project_id=?')
    .pluck().all(project.id));
  const missing = new Set(lines.filter(line => !grants.has(line.id)).map(line => line.author_id));
  const signature = db.prepare('SELECT byline FROM public_reading_consents WHERE project_id=? AND author_id=?')
    .pluck().get(project.id, account) || '';
  const mine = lines.filter(line => line.author_id === account);
  const allowed = mine.filter(line => grants.has(line.id)).map(line => line.seq);
  const retained = db.prepare('SELECT author_id, byline, continuation_id FROM retained_openings WHERE project_id = ?').get(project.id);
  const revocable = mine.filter(line => grants.has(line.id) || line.id === retained?.continuation_id)
    .map(({ id, seq }) => ({ id, seq }));
  const published = Boolean(db.prepare('SELECT 1 FROM public_reading_stories WHERE id = ?').get(project.id));
  const eligible = Boolean(project.creator_id && lines[0]?.seq === 1 &&
    lines[0].author_id === project.creator_id &&
    !db.prepare(`SELECT 1 FROM continuations c
      LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
      WHERE c.project_id = ? AND u.id IS NULL LIMIT 1`).get(project.id));
  return {
    version, eligible, agreed: authors.size - missing.size, total: authors.size,
    byline: allowed.length === mine.length ? signature : '',
    ...(revocable.length > 1 ? { revocable } : {}),
    ...(allowed.length && allowed.length < mine.length ? { partialByline: signature, allowed } : {}),
    published,
    ...(retained && !published ? { openingOnly: true } : {}),
    ...(retained?.author_id === account ? { retainedByline: retained.byline } : {}),
  };
}

function registerPublicReadingRoutes(app, ctx, sampleIds = new Set()) {
  const { db, requireAuth, requireSession, requireAdmin, writingWriteLimiter, writeAudit, writerLockTimeoutHours } = ctx;
  const pageSize = 20;
  const photoKeys = new Set(['angler', 'bench', 'cape', 'gate', 'window', 'cat']);
  const catalogue = `SELECT s.*, CASE WHEN s.featured THEN p.relay_issue END AS issue,
      CASE WHEN s.featured AND p.is_pinned = 1 THEN p.relay_issue END AS spotlight
    FROM public_reading_editions s JOIN projects p ON p.id = s.id`;
  const summary = ({ id, title, status, available, featured, photo, issue, spotlight, opening_id }) => ({
    id, title, status, available: Boolean(available), featured: Boolean(featured), sample: sampleIds.has(id),
    ...(opening_id ? { openingOnly: true } : {}),
    ...(issue ? { issue, spotlight: Boolean(spotlight) } : {}),
    ...(photo ? { photo } : {}),
  });
  // Apply the same public-only predicate before pagination and sampling.
  // Never look up account names, private drafts or unpublished opening text.
  const matching = `SELECT * FROM (${catalogue}) AS story
    WHERE (@filter = 'all' OR (@filter = 'open' AND available = 1) OR (@filter = 'ended' AND status = 'completed'))
      AND (@q = '' OR instr(lower(title), lower(@q)) > 0 OR EXISTS (
        SELECT 1 FROM public_reading_lines r WHERE r.project_id = story.id
          AND instr(lower(r.byline), lower(@q)) > 0))`;
  function selection({ filter = 'all', q = '' }) {
    if (!['all', 'open', 'ended'].includes(filter) || typeof q !== 'string' ||
        [...q].length > 80 || /[\p{Cc}]/u.test(q)) return null;
    return { filter, q: q.trim() };
  }
  // Page by work, not by author or paragraph. Use one consistent read, and order
  // signed names by their first contribution, even if two authors use one pen name.
  const shelf = db.prepare(`
    WITH page AS (
      SELECT *, CASE WHEN @picks THEN featuredAt ELSE publishedAt END AS position
      FROM (${matching})
      WHERE (@picks = 1 AND featured = 1)
         OR (@picks = 0 AND id NOT IN (SELECT project_id FROM project_lobby_exclusions))
      ORDER BY spotlight DESC, position DESC, id LIMIT @limit OFFSET @offset
    )
    SELECT p.id, p.title, p.status, p.available, p.featured, p.photo, p.issue, p.spotlight, p.opening_id, c.byline, COUNT(*) AS lines,
           MAX(c.seq) AS lastSeq, MAX(c.created_at) AS lastWritten,
           MAX(CASE WHEN c.seq = 1 AND @picks THEN c.content END) AS content,
           MAX(CASE WHEN c.seq = 1 THEN substr(c.content, 1, 96) END) AS excerpt,
           MAX(CASE WHEN c.seq = 1 THEN c.ai_assisted END) AS ai
    FROM page p JOIN public_reading_lines c ON c.project_id = p.id
    GROUP BY p.id, c.author_id
    ORDER BY p.spotlight DESC, p.position DESC, p.id, MIN(c.seq)`);
  // Each weekly reference has to resolve against today's public edition. The
  // version covers the exact pair the editor saw, including the public bylines.
  const eligible = `SELECT * FROM ( ${catalogue} ) WHERE featured=1
    AND id NOT IN (SELECT project_id FROM project_lobby_exclusions)`;
  const featuredBook = db.prepare(eligible + ' AND id=?');
  const quoteLines = db.prepare(`SELECT seq,content,byline,created_at,ai_assisted FROM public_reading_lines
    WHERE project_id=? AND seq BETWEEN ? AND ? ORDER BY seq`);
  const weekly = db.prepare('SELECT * FROM editorial_picks WHERE week_start=? AND slot=?');
  function monday() {
    const day = new Date(beijingDateKey() + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
    return day.toISOString().slice(0, 10);
  }
  function takeQuote(line, tail = false) {
    const words = Array.from(line.content.trim().replace(/\s+/g, ' '));
    const excerpt = words.length <= 72 ? words.join('') :
      tail ? '…' + words.slice(-72).join('') : words.slice(0, 72).join('') + '…';
    return { seq: line.seq, byline: line.byline, ...(line.ai_assisted ? { ai: true } : {}), excerpt };
  }
  function columnEntry(story, seq, pair) {
    if (!story || (seq === 1 && story.status !== 'in_progress')) return null;
    const rows = pair || quoteLines.all(story.id, Math.max(1, seq - 1), seq);
    if (rows.length !== (seq === 1 ? 1 : 2) || rows.at(-1).seq !== seq) return null;
    const version = createHash('sha256').update(JSON.stringify([story.id, story.title, rows])).digest('hex');
    const entry = { ...summary(story), ...takeQuote(rows.at(-1)) };
    if (seq > 1) entry.before = takeQuote(rows[0], true);
    return { version, entry };
  }
  function selectedColumn(week, slot) {
    const choice = weekly.get(week, slot);
    if (!choice) return null;
    const result = columnEntry(featuredBook.get(choice.project_id), choice.seq);
    return result?.version === choice.version ? result.entry : null;
  }
  const openingPool = db.prepare(eligible + " AND status='in_progress' ORDER BY featuredAt, id");
  const delayed = db.prepare(`WITH waiting AS (
    SELECT e.id, MAX(l.seq) AS seq, CAST(julianday(?) - julianday(MAX(l.created_at)) AS INTEGER) AS days
    FROM (${eligible}) e JOIN public_reading_lines l ON l.project_id=e.id
    WHERE e.available=1 AND e.opening_id IS NULL AND e.id<>? AND e.id<>?
    GROUP BY e.id HAVING days>=7
    ORDER BY days DESC, e.id LIMIT 1
  ) SELECT w.*, l.content, l.byline, l.ai_assisted FROM waiting w
    JOIN public_reading_lines l ON l.project_id=w.id AND l.seq=w.seq`);
  const readColumns = db.transaction(() => {
    const week = monday();
    const turn = selectedColumn(week, 'turn');
    let opening = selectedColumn(week, 'opening');
    if (!opening) {
      // Rotate the editor's existing selections once a week, never promote
      // a story based solely on a public grant or its position in the lobby.
      const pool = openingPool.all().filter(item => item.id !== turn?.id);
      if (pool.length) opening = columnEntry(pool[Math.floor(Date.parse(week) / 604800000) % pool.length], 1)?.entry;
    }
    const old = delayed.get(nowIso(), opening?.id || '', turn?.id || '');
    const waiting = old ? { ...summary(featuredBook.get(old.id)), ...takeQuote(old, true), days: old.days } : null;
    return { week, opening, waiting, turn };
  });
  function columnOptions(id) {
    const story = featuredBook.get(id);
    if (!story) return null;
    const week = monday();
    const rows = quoteLines.all(id, 1, Number.MAX_SAFE_INTEGER);
    const options = [];
    for (const [i, line] of rows.entries()) {
      if (line.seq > 1 && rows[i - 1]?.seq !== line.seq - 1) continue;
      const item = columnEntry(story, line.seq, rows.slice(Math.max(0, i - 1), i + 1));
      if (!item) continue;
      options.push({ seq: line.seq, excerpt: item.entry.excerpt, version: item.version });
    }
    const current = {};
    for (const slot of ['opening', 'turn']) {
      const picked = selectedColumn(week, slot);
      if (picked) current[slot] = { title: picked.title, seq: picked.seq, here: picked.id === id };
    }
    return { week, current, options };
  }
  app.get('/wf/api/admin/featured/:id/columns', requireAdmin, (req, res) => {
    const data = db.transaction(columnOptions)(req.params.id);
    if (!data) return fail(res, 404, '这本作品不在当前公开精选中');
    res.json(data);
  });
  const chooseColumn = db.transaction((id, editor, { slot, week, seq, version, remove }) => {
    if (week !== monday()) return false;
    const selected = columnEntry(featuredBook.get(id), seq);
    if (!selected || selected.version !== version) return false;
    if (remove) {
      if (!db.prepare(`DELETE FROM editorial_picks WHERE slot=? AND week_start=?
        AND project_id=? AND seq=? AND version=?`).run(slot, week, id, seq, version).changes) return false;
    } else {
      db.prepare(`INSERT INTO editorial_picks(slot,week_start,project_id,seq,version) VALUES (?,?,?,?,?)
        ON CONFLICT(slot) DO UPDATE SET week_start=excluded.week_start, project_id=excluded.project_id,
        seq=excluded.seq, version=excluded.version`).run(slot, week, id, seq, version);
    }
    writeAudit(editor, remove ? 'clear_editorial_pick' : 'set_editorial_pick', 'project', id, { slot, seq, week });
    return true;
  });
  app.post('/wf/api/admin/featured/:id/columns', requireAdmin, writingWriteLimiter, (req, res) => {
    const { slot, seq, remove } = req.body || {};
    if (!['opening', 'turn'].includes(slot) || !Number.isSafeInteger(seq) || seq < 1 ||
        (slot === 'opening') !== (seq === 1) || typeof remove !== 'boolean') {
      return fail(res, 400, '请选择开篇或一笔真实的续写');
    }
    if (!chooseColumn.immediate(req.params.id, req.user.id, req.body)) {
      return fail(res, 409, '周次、选稿或公开版本已变，请重新打开作品');
    }
    res.json({ ok: true });
  });

  app.get('/wf/api/public/stories', (req, res) => {
    const page = req.query.page === undefined ? 1 : parseInteger(req.query.page);
    if (!page || page < 1 || page > 1000000) return fail(res, 400, '页码无效');
    if (req.query.featured !== undefined && !['1', '0'].includes(req.query.featured)) {
      return fail(res, 400, '精选筛选条件无效');
    }
    const criteria = selection(req.query);
    if (!criteria) return fail(res, 400, '请检查作品状态，书名或署名限 80 字');
    if (req.query.activity !== undefined && !['1', '0'].includes(req.query.activity)) {
      return fail(res, 400, '动态选项无效');
    }
    const picks = req.query.featured === '1' ? 1 : 0;
    const columns = picks && req.query.columns === '1' ? readColumns() : undefined;
    const stories = [];
    for (const row of shelf.all({ ...criteria, picks, limit: pageSize + 1, offset: (page - 1) * pageSize })) {
      if (stories.at(-1)?.id !== row.id) {
        if (stories.length === pageSize) return res.json({ stories, columns, hasMore: true });
        stories.push({
          ...summary(row), excerpt: row.excerpt.replace(/\s+/g, ' ').trim(),
          ...(picks ? { content: row.content } : {}),
          ...(row.ai ? { ai: true } : {}), bylines: [], authorCount: 0, lineCount: 0,
        });
      }
      const story = stories.at(-1);
      story.bylines.push(row.byline);
      // The last author can also be the first author. Only consider lines
      // included by the public edition in this very query, including retractions.
      if (req.query.activity === '1' && (!story.latest || row.lastSeq > story.latest.seq)) {
        story.latest = { seq: row.lastSeq, byline: row.byline, createdAt: row.lastWritten };
      }
      story.authorCount++;
      story.lineCount += row.lines;
    }
    res.json({ stories, columns, hasMore: false });
  });

  // A pin alone never publishes a private or unselected edition.
  const invitation = db.prepare(`SELECT s.*, c.ai_assisted, substr(c.content,1,96) AS excerpt, c.byline
    FROM (${catalogue}) s JOIN public_reading_lines c ON c.project_id=s.id AND c.seq=1
    WHERE s.spotlight IS NOT NULL ORDER BY s.spotlight DESC LIMIT 1`);
  app.get('/wf/api/public/spotlight', (_req, res) => {
    const row = invitation.get();
    res.json({ story: row ? { ...summary(row), byline: row.byline, excerpt: row.excerpt,
      ...(row.ai_assisted ? { ai: true } : {}) } : null });
  });

  // Choose a work first, so a long serial has the same chance as a short one.
  // The invitation quotes the latest signed contribution in waiting stories.
  const encounter = db.prepare(`
    WITH choice AS (
      SELECT *, COUNT(*) OVER () AS total FROM (${matching})
      WHERE id <> @omit AND id NOT IN (SELECT project_id FROM project_lobby_exclusions)
      ORDER BY (id = @except), random() LIMIT 1
    )
    SELECT p.id, p.title, p.status, p.available, p.featured, p.total, p.opening_id,
           c.seq, c.ai_assisted AS ai, c.byline, substr(c.content, 1, 97) AS excerpt
    FROM choice p JOIN public_reading_lines c ON c.project_id = p.id
    WHERE c.seq = CASE WHEN @filter = 'open' THEN
      (SELECT MAX(last.seq) FROM public_reading_lines last WHERE last.project_id = p.id)
      ELSE 1 END`);
  app.get('/wf/api/public/encounter', (req, res) => {
    const criteria = selection(req.query);
    // Omit a work already on the page. "except" only avoids an immediate repeat
    // when shuffling and can still return the sole matching work.
    const { except = '', omit = '' } = req.query;
    if (!criteria || ![except, omit].every(id => typeof id === 'string' && /^[\w-]{0,128}$/.test(id))) {
      return fail(res, 400, '请检查书架筛选条件');
    }
    const item = encounter.get({ ...criteria, except, omit });
    if (!item) return res.json({ story: null, hasMore: false });
    const chars = [...item.excerpt];
    const excerpt = chars.slice(0, 96).join('').replace(/\s+/g, ' ').trim() + (chars.length > 96 ? '…' : '');
    res.json({
      story: { ...summary(item), seq: item.seq, excerpt, byline: item.byline, ...(item.ai ? { ai: true } : {}) },
      hasMore: item.total > 1,
    });
  });

  // The grant check and body must share a snapshot. Never consult profiles,
  // return login names, or fall back to a member-only project when unavailable.
  const anotherStory = db.prepare(`SELECT id FROM public_reading_editions
    WHERE id <> ? ORDER BY random() LIMIT 1`).pluck();
  const readStory = db.transaction((id, withNext, withTrial = false) => {
    const story = db.prepare(catalogue + ' WHERE s.id = ?').get(id);
    if (!story) return null;
    const lines = db.prepare(`SELECT seq, content, created_at AS createdAt, byline, ai_assisted
      FROM public_reading_lines WHERE project_id = ? ORDER BY seq`).all(id);
    const ongoing = withTrial && !story.opening_id && story.status === 'in_progress';
    const relay = story.available || ongoing ? { relay: { timeoutHours: writerLockTimeoutHours, limit: MAX_CONTINUATION_LENGTH } } : {};
    const next = withNext ? { nextId: anotherStory.get(id) || null } : {};
    // An opening-only link never carries a revision for the private sequel.
    const trial = ongoing
      ? { trialVersion: createHash('sha256').update(JSON.stringify([id, story.title, lines])).digest('hex') } : {};
    return { ...summary(story), ...relay, ...next, ...trial, lines: lines.map(({ ai_assisted, ...line }) =>
      ai_assisted ? { ...line, ai: true } : line) };
  });
  app.get('/wf/api/public/stories/:id', (req, res) => {
    const story = readStory(req.params.id, req.query.next === '1', req.query.trial === '1');
    if (!story) return fail(res, 404, '这篇作品目前未公开');
    res.json(story);
  });

  // Never return writer identifiers, expiry times, private drafts or the
  // existence of any non-public passages. Checking availability is read-only.
  const checkPen = db.transaction((id, viewer) => {
    const story = readStory(id, false, true);
    if (!story?.trialVersion) return null;
    return { state: ctx.penState(id, viewer), version: story.trialVersion };
  });
  app.get('/wf/api/public/stories/:id/pen', (req, res) => {
    const result = checkPen(req.params.id, req.user?.id);
    if (!result) return fail(res, 404, '请回到故事查看最新正文。');
    res.set('Cache-Control', 'private, no-store').json(result);
  });

  // One deliberate, authenticated action reserves the pen and carries the
  // trial into a private draft. Reading, typing and signing in take no lock.
  const startWriting = db.transaction((id, owner, version, content) => {
    const story = readStory(id, false, true);
    if (!story?.trialVersion || story.trialVersion !== version)
      return { code: 'READ_AGAIN', error: '上文已变化，请先看最新一笔。' };
    const project = db.prepare('SELECT id,lock_version FROM projects WHERE id=?').get(id);
    const prior = ctx.writingDraftSnapshot(owner, project).draft;
    if (content && prior && prior.content !== content)
      return { code: 'KEEP_DRAFT', error: '这篇有一份旧稿，已为你保留。' };
    const claim = ctx.claimProjectTx(id, owner);
    if (!claim.ok) return { code: 'PEN_BUSY', error: '已有其他人在写，请稍后再试。' };
    if (content && !prior) ctx.saveWritingDraft({ ownerId: owner, type: 'continuation', projectId: id, content });
    const turn = db.prepare('SELECT id,lock_version FROM projects WHERE id=?').get(id);
    return { ok: true, draftVersion: ctx.writingDraftSnapshot(owner, turn).version };
  });
  app.post('/wf/api/projects/:id/start-writing', requireAuth, writingWriteLimiter, (req, res) => {
    const { version, content } = req.body || {};
    if (typeof version !== 'string' || !/^[a-f0-9]{64}$/.test(version) || typeof content !== 'string')
      return fail(res, 400, '请重新打开故事。');
    if (checkMaxEffectiveLength(res, content, MAX_CONTINUATION_LENGTH, '续写内容')) return;
    const result = startWriting.immediate(req.params.id, req.user.id, version, content.trim() ? content : '');
    res.status(result.ok ? 200 : 409).json(result);
  });

  const selectStory = db.transaction((id, editor, featured, photo) => {
    const current = db.prepare(catalogue + ' WHERE s.id = ?').get(id);
    if (!current) return null;
    if (!featured) db.prepare('DELETE FROM editorial_picks WHERE project_id=?').run(id);
    if (current.opening_id) {
      const date = featured ? current.featuredAt || nowIso() : null;
      db.prepare('UPDATE retained_openings SET selected_at = ?, photo = ? WHERE project_id = ?')
        .run(date, featured ? photo ?? current.photo : null, id);
      writeAudit(editor, 'select_retained_opening', 'project', id, { featured, photo });
    } else if (!featured && current.featured) {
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
    if (!current.opening_id) {
      // Editorial withdrawal also applies to the separate opening. A new
      // full edition must not promote itself after the original was removed.
      if (!featured) db.prepare('UPDATE retained_openings SET selected_at = NULL, photo = NULL WHERE project_id = ?').run(id);
      else if (photo) db.prepare('UPDATE retained_openings SET photo = ? WHERE project_id = ? AND selected_at IS NOT NULL').run(photo, id);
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

  const setIssue = db.transaction((id, editor, issue) => {
    const current = db.prepare(catalogue + ' WHERE s.id = ? AND s.featured = 1').get(id);
    if (!current) return { status: 404, error: '请先选入首页，确认仍有公开授权' };
    if (current.issue !== issue) {
      if (issue && db.prepare('SELECT 1 FROM projects WHERE relay_issue = ?').get(issue)) {
        return { status: 409, error: '这一期已有作品，请先核对原来的期号' };
      }
      db.prepare('UPDATE projects SET relay_issue = ? WHERE id = ?').run(issue, id);
      writeAudit(editor, 'feature_story_issue', 'project', id, { from: current.issue, issue });
    }
    return { issue, spotlight: Boolean(issue && db.prepare('SELECT is_pinned FROM projects WHERE id = ?').get(id).is_pinned) };
  });
  app.post('/wf/api/admin/featured/:id/issue', requireAdmin, writingWriteLimiter, (req, res) => {
    const issue = req.body?.issue;
    if (issue !== null && (!Number.isInteger(issue) || issue < 1 || issue > 9999)) return fail(res, 400, '期号应为 1 至 9999 的整数');
    const result = setIssue.immediate(req.params.id, req.user.id, issue);
    if (result.error) return fail(res, result.status, result.error);
    res.json(result);
  });

  const decide = db.transaction((id, account, { approve, byline, version, lineId }) => {
    const project = db.prepare('SELECT id, name, creator_id FROM projects WHERE id = ?').get(id);
    if (!project) return { status: 404, error: '作品不存在' };
    const lines = db.prepare(`SELECT id, seq, author_id, content, created_at, ai_assisted FROM continuations
      WHERE project_id = ? ORDER BY seq`).all(id);
    const permission = readingPermission(db, project, lines, account);
    if (!permission) return { status: 403, error: '只有执笔作者能为自己授权' };
    if (lineId !== undefined && (approve !== false || typeof lineId !== 'string' || !lineId))
      return { status: 400, error: '请选择要撤回的那一笔' };
    if (approve === true) {
      if (!permission.eligible) return { status: 409, error: '无法取得全部作者的授权' };
      if (version !== permission.version) return { status: 409, error: '正文已变化，请重新阅读后再决定' };
      if (typeof byline !== 'string' || !byline.trim() || [...byline.trim()].length > 24 || /[\p{Cc}\p{Cf}]/u.test(byline)) {
        return { status: 400, error: '请填写 1 至 24 字的公开署名' };
      }
      const signature = permission.byline || permission.partialByline;
      if (signature && signature !== byline.trim()) {
        return { status: 409, error: '已授权此版本，修改署名前请先撤回' };
      }
      grantReading(db, id, account, byline.trim(), nowIso());
    } else if (approve === false && lineId !== undefined) {
      if (!lines.some(line => line.id === lineId && line.author_id === account))
        return { status: 403, error: '只能撤回自己的授权' };
      db.prepare('DELETE FROM retained_openings WHERE project_id=? AND author_id=? AND continuation_id=?')
        .run(id, account, lineId);
      const removed = db.prepare('DELETE FROM public_reading_line_grants WHERE project_id=? AND author_id=? AND continuation_id=?')
        .run(id, account, lineId);
      if (removed.changes) {
        db.prepare('DELETE FROM public_reading_features WHERE project_id=?').run(id);
        db.prepare(`DELETE FROM public_reading_consents WHERE project_id=? AND author_id=?
          AND NOT EXISTS (SELECT 1 FROM public_reading_line_grants WHERE project_id=? AND author_id=?)`)
          .run(id, account, id, account);
      }
    } else if (approve === false) {
      db.prepare('DELETE FROM retained_openings WHERE project_id = ? AND author_id = ?').run(id, account);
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

module.exports = { registerPublicReadingRoutes, readingPermission, grantReading };
