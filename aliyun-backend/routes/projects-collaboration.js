const { v4: uuidv4, v5: uuidv5 } = require('uuid');
const {
  MAX_PROJECT_NAME_LENGTH,
  MAX_CONTINUATION_LENGTH,
  MAX_CONTINUATION_REVISION_NOTE_LENGTH,
  MAX_RECRUITMENT_PITCH_LENGTH,
  MAX_RECRUITMENT_ROLES,
  MAX_RECRUITMENT_ROLE_LENGTH,
  MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH,
  MAX_PROJECT_TEAM_MEMBERS,
  COLLABORATION_REQUEST_LABELS,
  WORLDBOOK_RETIRED_MESSAGE,
  nowIso,
  parseInteger,
  fail,
  isUniqueConstraintError,
  getWritingAwardMeta,
  checkMaxLength,
  checkMaxEffectiveLength,
  compactTextPreview,
  visibleName,
  normalizeRecruitmentRoles,
} = require('../wf-shared');

const { describeTitlePerk, describeNamecardPerk } = require('../practice-catalog');

const { registerParagraphCommentsRoutes } = require('./paragraph-comments');

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function registerProjectsCollaborationRoutes(app, ctx) {
  registerParagraphCommentsRoutes(app, ctx);
  const {
    db,
    requireAuth,
    communityWriteLimiter,
    writingWriteLimiter,
    getProjectRecruitment,
    notifyUser,
    notifyProjectParticipants,
    writeAudit,
    getContinuationRevisionContext,
    getProjectCollaboration,
    reviseContinuationTx,
    releaseExpiredWriterLocks,
    computeLockExpiresAt,
    writerLockTimeoutHours,
    projectHasOtherAuthors,
    getProjectLegacyWorldbookNote,
    syncUserWritingAwards,
    getProjectBoostFields,
    getContinuationGiftSummaries,
  } = ctx;

  function mapContinuationRow(line, giftSummaries, applauseMap = null) {
    const awardMeta = line.author_award_key ? getWritingAwardMeta(line.author_award_key) : null;
    const giftSummary = giftSummaries && typeof giftSummaries.get === 'function'
      ? giftSummaries.get(line.id)
      : null;
    const applause = applauseMap && typeof applauseMap.get === 'function'
      ? applauseMap.get(line.id)
      : null;
    return {
      id: line.id,
      authorId: line.author_id,
      authorName: visibleName(line),
      authorAward: awardMeta
        ? { key: awardMeta.key, title: awardMeta.title, tier: awardMeta.tier }
        : null,
      authorPracticeTitle: describeTitlePerk(line.author_practice_title_key),
      authorNamecard: describeNamecardPerk(line.author_namecard_key),
      giftSummary: giftSummary || { totalCount: 0, totalInk: 0, items: [] },
      applauseCount: applause ? Number(applause.count || 0) : 0,
      applaudedByMe: applause ? Boolean(applause.byMe) : false,
      content: line.content,
      seq: line.seq,
      revisionCount: Number(line.revision_count || 0),
      revisedAt: line.revised_at || '',
      createdAt: line.created_at,
    };
  }

  function getApplauseSummaries(continuationIds, viewerId) {
    const map = new Map();
    const ids = Array.from(new Set((continuationIds || []).filter(Boolean)));
    if (!ids.length) return map;
    const ph = ids.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT continuation_id,
                COUNT(*) AS total,
                MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS by_me
         FROM continuation_applause
         WHERE continuation_id IN (${ph})
         GROUP BY continuation_id`
      )
      .all(viewerId || '', ...ids);
    for (const row of rows) {
      map.set(row.continuation_id, { count: Number(row.total || 0), byMe: Number(row.by_me) === 1 });
    }
    return map;
  }

  function mapReadingProgressRow(row) {
    if (!row || !row.continuation_id) return null;
    return {
      continuationId: row.continuation_id,
      segmentIndex: Number(row.segment_index || 0),
      paragraphIndex: Number(row.paragraph_index || 0),
      offsetRatio: Number(row.offset_ratio || 0),
      endContinuationId: row.end_continuation_id || '',
      updatedAt: row.updated_at || '',
    };
  }

  function getReadingProgressMap(userId, projectIds) {
    const map = new Map();
    const ids = Array.from(new Set((projectIds || []).filter(Boolean)));
    if (!userId || !ids.length) return map;
    const ph = ids.map(() => '?').join(', ');
    const rows = db
      .prepare(
        `SELECT rp.project_id, rp.continuation_id, rp.segment_index, rp.paragraph_index,
                rp.offset_ratio, rp.end_continuation_id, rp.updated_at,
                (
                  SELECT COUNT(*) FROM continuations nc
                  WHERE nc.project_id = rp.project_id
                    AND nc.seq > COALESCE(
                      (SELECT rc.seq FROM continuations rc
                       WHERE rc.project_id = rp.project_id
                         AND rc.id = CASE
                           WHEN COALESCE(rp.end_continuation_id, '') <> '' THEN rp.end_continuation_id
                           ELSE rp.continuation_id
                         END
                       LIMIT 1),
                      0
                    )
                ) AS unread_count
         FROM project_reading_progress rp
         WHERE rp.user_id = ? AND rp.project_id IN (${ph})`
      )
      .all(userId, ...ids);
    for (const row of rows) {
      map.set(row.project_id, {
        progress: mapReadingProgressRow(row),
        unreadCount: Number(row.unread_count || 0),
      });
    }
    return map;
  }

  function mapProjectPayload(project, continuations, extras = {}) {
    const lockInfo = computeLockExpiresAt(project);
    const boostFields = extras.boostFields || {};
    const giftSummaries = extras.giftSummaries || null;
    const applauseMap = extras.applauseMap || null;
    const readingEntry = extras.readingEntry || null;
    const payload = {
      id: project.id,
      name: project.name,
      status: project.status,
      isPinned: Number(project.is_pinned) === 1,
      pinnedAt: project.pinned_at || null,
      activeBoost: boostFields.activeBoost || null,
      boostCooldownUntil: boostFields.boostCooldownUntil || null,
      creatorId: project.creator_id,
      creatorName: project.creator_name || '已删除用户',
      currentWriterId: project.current_writer_id,
      currentWriterName: project.writer_name || null,
      claimedAt: lockInfo.claimedAt,
      lockExpiresAt: lockInfo.lockExpiresAt,
      writerLockTimeoutHours,
      isSubscribed: Number(project.is_subscribed) === 1,
      subscriberCount: Number(project.subscriber_count || 0),
      readingProgress: readingEntry?.progress || null,
      unreadContinuationCount: Number(readingEntry?.unreadCount || 0),
      feedbackCount: 0,
      worldbookId: '',
      worldbookTitle: '',
      createdAt: project.created_at,
      updatedAt: project.updated_at,
    };
    if (Array.isArray(continuations)) {
      payload.continuations = continuations.map((line) => mapContinuationRow(line, giftSummaries, applauseMap));
    } else {
      payload.continuationCount = Number(project.continuation_count || 0);
      payload.characterCount = Number(project.character_count || 0);
      payload.authorCount = Number(project.author_count || 0);
      if (project.my_count != null) payload.myCount = Number(project.my_count);
    }
    return payload;
  }

  app.get('/wf/api/projects', requireAuth, (req, res) => {
    releaseExpiredWriterLocks();
    const isSummary = req.query.summary === '1';
    const defaultLimit = isSummary ? 100 : 50;
    const maxLimit = isSummary ? 200 : 50;
    const rawLimit = req.query.limit === undefined ? defaultLimit : parseInteger(req.query.limit);
    if (rawLimit === null || rawLimit < 1 || rawLimit > maxLimit) {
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
      // Apply the scope before pagination. Only fixed SQL fragments can enter the query.
      const scope = req.query.scope ?? 'all';
      let scopeSql = '';
      const scopeParams = [];
      if (scope === 'open') {
        scopeSql = "AND p.status = 'in_progress' AND p.current_writer_id IS NULL";
      } else if (scope === 'subscribed') {
        scopeSql = 'AND p.id IN (SELECT project_id FROM project_subscriptions WHERE subscriber_id = ?)';
        scopeParams.push(req.user.id);
      } else if (scope === 'mine') {
        scopeSql = 'AND (p.creator_id = ? OR p.id IN (SELECT project_id FROM continuations WHERE author_id = ?))';
        scopeParams.push(req.user.id, req.user.id);
      } else if (scope !== 'all') {
        return fail(res, 400, '作品筛选条件无效');
      }
      // 商城按连载状态筛选，已有人领笔的作品也能置顶。先过滤再分页。
      if (req.query.serial === '1') scopeSql += " AND p.status = 'in_progress'";
      // 「我的作品」和大厅共用分页，在本页的段落聚合中算出本人贡献。
      const mine = scope === 'mine';
      const joins = `
      FROM projects p
      LEFT JOIN users cu ON cu.id = p.creator_id
      LEFT JOIN users wu ON wu.id = p.current_writer_id
      LEFT JOIN worldbooks wb ON wb.id = p.worldbook_id`;
      const rankOrder = `ORDER BY p.is_pinned DESC, p.pinned_at ASC,
               (EXISTS(SELECT 1 FROM project_boosts b
                        WHERE b.project_id = p.id AND b.revoked_at IS NULL
                          AND b.expires_at > datetime('now', '+8 hours'))) DESC,
               (SELECT b.started_at FROM project_boosts b
                 WHERE b.project_id = p.id AND b.revoked_at IS NULL
                   AND b.expires_at > datetime('now', '+8 hours')
                 ORDER BY b.started_at DESC, b.rowid DESC LIMIT 1) DESC,
               p.updated_at DESC, p.id DESC`;
      const ranked = `${joins}
      WHERE (? = '' OR instr(lower(p.name), lower(?)) > 0 OR instr(lower(COALESCE(cu.username, '')), lower(?)) > 0)
      ${scopeSql}
      ${rankOrder}`;
      const args = [query, query, query, ...scopeParams];
      let order;
      let selection = ranked + ' LIMIT ? OFFSET ?';
      let values = [...args, limit + 1, offset];
      if (mine && req.query.trackOrder === '1') {
        // 只对“我的作品”核对已展开范围的 ID 顺序。段落和贡献仍然只聚合当前页。
        const ids = db.prepare('SELECT p.id ' + ranked + ' LIMIT ?').pluck()
          .all(...args, offset + limit + 1);
        const digest = length => uuidv5(JSON.stringify(ids.slice(0, length)), uuidv5.URL);
        order = { previous: digest(offset), current: digest(offset + limit) };
        selection = joins + ' WHERE p.id IN (SELECT value FROM json_each(?))';
        values = [JSON.stringify(ids.slice(offset))];
      }
      const rows = db
        .prepare(
          `WITH paged AS (
             SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id, p.claimed_at,
                    p.worldbook_id, p.is_pinned, p.pinned_at, p.created_at, p.updated_at,
                    cu.username AS creator_name, wu.username AS writer_name, wb.title AS worldbook_title
             ${selection}
           )
           SELECT p.*,
                  (SELECT d.updated_at FROM writing_drafts d
                   WHERE d.owner_id = p.current_writer_id AND d.draft_type = 'continuation' AND d.project_id = p.id
                   LIMIT 1) AS writer_draft_updated_at,
                  COUNT(c.id) AS continuation_count,
                  COALESCE(SUM(COALESCE(c.effective_chars, effective_char_count(c.content))), 0) AS character_count,
                  (SELECT COUNT(*) FROM project_subscriptions ps
                   WHERE ps.project_id = p.id) AS subscriber_count,
                  EXISTS(
                    SELECT 1 FROM project_subscriptions ps
                    WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                  ) AS is_subscribed,
                  ${mine ? 'COUNT(CASE WHEN c.author_id = ? THEN 1 END) AS my_count,' : ''}
                  COUNT(DISTINCT CASE
                    WHEN c.id IS NULL THEN NULL
                    ELSE COALESCE(c.author_id, 'deleted-user')
                  END) AS author_count
           FROM paged p
           LEFT JOIN continuations c ON c.project_id = p.id
           GROUP BY p.id
           ${rankOrder}`
        )
        .all(...values, req.user.id, ...(mine ? [req.user.id] : []));
      const hasMore = rows.length > limit;
      const pageRows = rows.slice(0, limit);
      const pageIds = pageRows.map((project) => project.id);
      const boostMap = getProjectBoostFields(pageIds);
      const readingMap = getReadingProgressMap(req.user.id, pageIds);
      const summaries = pageRows.map((project) =>
        mapProjectPayload(project, undefined, {
          boostFields: boostMap.get(project.id),
          readingEntry: readingMap.get(project.id),
        })
      );
      return res.json({ projects: summaries, page, limit, hasMore, order });
    }

    const rows = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id, p.claimed_at, p.worldbook_id, p.legacy_worldbook_title, p.legacy_worldbook_note, p.is_pinned, p.pinned_at, p.created_at, p.updated_at,
                cu.username AS creator_name, wu.username AS writer_name, wb.title AS worldbook_title,
                (SELECT d.updated_at FROM writing_drafts d
                 WHERE d.owner_id = p.current_writer_id AND d.draft_type = 'continuation' AND d.project_id = p.id
                 LIMIT 1) AS writer_draft_updated_at,
                (SELECT COUNT(*) FROM project_subscriptions ps
                 WHERE ps.project_id = p.id) AS subscriber_count,
                EXISTS(
                  SELECT 1 FROM project_subscriptions ps
                  WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                ) AS is_subscribed
         FROM projects p
         LEFT JOIN users cu ON cu.id = p.creator_id
         LEFT JOIN users wu ON wu.id = p.current_writer_id
         LEFT JOIN worldbooks wb ON wb.id = p.worldbook_id
         WHERE ? = '' OR instr(lower(p.name), lower(?)) > 0 OR instr(lower(COALESCE(cu.username, '')), lower(?)) > 0
         ORDER BY p.is_pinned DESC, p.pinned_at ASC,
                  (EXISTS(SELECT 1 FROM project_boosts b
                           WHERE b.project_id = p.id AND b.revoked_at IS NULL
                             AND b.expires_at > datetime('now', '+8 hours'))) DESC,
                  (SELECT b.started_at FROM project_boosts b
                    WHERE b.project_id = p.id AND b.revoked_at IS NULL
                      AND b.expires_at > datetime('now', '+8 hours')
                    ORDER BY b.started_at DESC, b.rowid DESC LIMIT 1) DESC,
                  p.updated_at DESC, p.id DESC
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
          `SELECT c.id, c.project_id, c.author_id, c.content, c.seq, c.created_at,
                COALESCE(rv.revision_count, 0) AS revision_count, rv.revised_at,
                u.username AS author_name,
                CASE
                  WHEN COALESCE(cp.equipped_award_key, '') <> ''
                    AND EXISTS(
                      SELECT 1 FROM creator_writing_awards a
                      WHERE a.user_id = c.author_id AND a.award_key = cp.equipped_award_key
                    )
                  THEN cp.equipped_award_key
                  ELSE ''
                END AS author_award_key,
                CASE
                  WHEN COALESCE(cp.equipped_practice_title_key, '') <> ''
                    AND EXISTS(
                      SELECT 1 FROM user_unlocked_perks up
                      WHERE up.user_id = c.author_id AND up.perk_key = cp.equipped_practice_title_key
                        AND up.perk_type = 'title'
                    )
                  THEN cp.equipped_practice_title_key
                  ELSE ''
                END AS author_practice_title_key,
                CASE
                  WHEN COALESCE(cp.equipped_namecard_key, '') <> ''
                    AND EXISTS(
                      SELECT 1 FROM user_unlocked_perks up
                      WHERE up.user_id = c.author_id AND up.perk_key = cp.equipped_namecard_key
                        AND up.perk_type = 'namecard'
                    )
                  THEN cp.equipped_namecard_key
                  ELSE ''
                END AS author_namecard_key
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id
         LEFT JOIN creator_profiles cp ON cp.user_id = c.author_id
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

    const boostMap = getProjectBoostFields(projects.map((project) => project.id));
    const giftSummaries = getContinuationGiftSummaries(allLines.map((line) => line.id));
    const formatted = projects.map((project) =>
      mapProjectPayload(project, continuationsByProject.get(project.id) || [], {
        boostFields: boostMap.get(project.id),
        giftSummaries,
      })
    );

    res.json({ projects: formatted, page, limit, hasMore });
  });

  // Rank keys only. Start with live nodes and retain withdrawn ancestors only
  // when they connect a live branch; never fetch whole comment bodies into JS.
  const paragraphPreviews = db.prepare(`WITH RECURSIVE nodes AS (
    SELECT r.continuation_id, r.id, NULL AS parentId, NULL AS parentSource,
           r.created_at, 0 AS source, r.rowid AS pos, r.content <> '' AS live
    FROM continuation_reviews r JOIN continuations c ON c.id = r.continuation_id
    WHERE r.project_id = @project AND c.project_id = @project
    UNION ALL
    SELECT p.continuation_id, p.id, coalesce(p.parent_comment_id, p.parent_review_id),
           p.parent_comment_id IS NOT NULL, p.created_at, 1, p.rowid, p.content <> ''
    FROM continuations c JOIN paragraph_comments p ON p.continuation_id = c.id
    WHERE c.project_id = @project
  ), visible AS (
    SELECT * FROM nodes WHERE live
    UNION
    SELECT p.* FROM visible child JOIN nodes p ON p.continuation_id = child.continuation_id
      AND p.source = child.parentSource AND p.id = child.parentId WHERE NOT p.live
  ), totals AS (
    SELECT continuation_id, sum(live) AS total, sum(parentId IS NULL) AS rootTotal
    FROM visible GROUP BY continuation_id
  ), rankedRoots AS (
    SELECT *, row_number() OVER (PARTITION BY continuation_id ORDER BY created_at, source, pos) AS rootOrder
    FROM visible WHERE parentId IS NULL
  ), roots AS (
    SELECT * FROM rankedRoots WHERE rootOrder <= 2
  ), replies AS (
    SELECT child.*, root.rootOrder,
           row_number() OVER (PARTITION BY child.continuation_id, child.parentSource, child.parentId
                              ORDER BY child.created_at, child.source, child.pos) AS childOrder,
           count(*) OVER (PARTITION BY child.continuation_id, child.parentSource, child.parentId) AS replyCount
    FROM roots root JOIN visible child ON child.continuation_id = root.continuation_id
      AND child.parentSource = root.source AND child.parentId = root.id
  ), selected AS (
    SELECT roots.*, 0 AS childOrder, 0 AS replyCount FROM roots
    UNION ALL
    SELECT * FROM replies WHERE childOrder <= 2
  )
  SELECT t.continuation_id, t.total, t.rootTotal, k.id, k.parentId, k.created_at AS createdAt,
         k.replyCount, substr(coalesce(p.content, r.content), 1, 80) AS content,
         coalesce(u.username, '已删除用户') AS authorName
  FROM totals t LEFT JOIN selected k ON k.continuation_id = t.continuation_id
  LEFT JOIN paragraph_comments p ON k.source = 1 AND p.rowid = k.pos
  LEFT JOIN continuation_reviews r ON k.source = 0 AND r.rowid = k.pos
  LEFT JOIN users u ON u.id = coalesce(p.author_id, r.author_id)
  ORDER BY t.continuation_id, k.rootOrder, k.childOrder`);

  app.get('/wf/api/projects/:id', requireAuth, (req, res) => {
    releaseExpiredWriterLocks(req.params.id);
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.lock_version, p.current_writer_id, p.claimed_at, p.worldbook_id, p.legacy_worldbook_title, p.legacy_worldbook_note, p.is_pinned, p.pinned_at, p.created_at, p.updated_at,
                cu.username AS creator_name, wu.username AS writer_name, wb.title AS worldbook_title,
                (SELECT d.updated_at FROM writing_drafts d
                 WHERE d.owner_id = p.current_writer_id AND d.draft_type = 'continuation' AND d.project_id = p.id
                 LIMIT 1) AS writer_draft_updated_at,
                EXISTS(
                  SELECT 1 FROM writing_drafts d
                  WHERE d.owner_id = ? AND d.draft_type = 'continuation' AND d.project_id = p.id
                ) AS my_draft,
                (SELECT COUNT(*) FROM project_subscriptions ps
                 WHERE ps.project_id = p.id) AS subscriber_count,
                EXISTS(
                  SELECT 1 FROM project_subscriptions ps
                  WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                ) AS is_subscribed
         FROM projects p
         LEFT JOIN users cu ON cu.id = p.creator_id
         LEFT JOIN users wu ON wu.id = p.current_writer_id
         LEFT JOIN worldbooks wb ON wb.id = p.worldbook_id
         WHERE p.id = ?`
      )
      .get(req.user.id, req.user.id, req.params.id);
    if (!project) return fail(res, 404, '项目不存在');

    const continuations = db
      .prepare(
          `SELECT c.id, c.project_id, c.author_id, c.content, c.seq, c.handoff_note, c.handoff_invited_user_id, c.created_at,
                COALESCE(rv.revision_count, 0) AS revision_count, rv.revised_at,
                u.username AS author_name,
                cp.display_name AS author_display_name,
                iu.username AS invited_username,
                icp.display_name AS invited_display_name,
                CASE
                  WHEN COALESCE(cp.equipped_award_key, '') <> ''
                    AND EXISTS(
                      SELECT 1 FROM creator_writing_awards a
                      WHERE a.user_id = c.author_id AND a.award_key = cp.equipped_award_key
                    )
                  THEN cp.equipped_award_key
                  ELSE ''
                END AS author_award_key,
                CASE
                  WHEN COALESCE(cp.equipped_practice_title_key, '') <> ''
                    AND EXISTS(
                      SELECT 1 FROM user_unlocked_perks up
                      WHERE up.user_id = c.author_id AND up.perk_key = cp.equipped_practice_title_key
                        AND up.perk_type = 'title'
                    )
                  THEN cp.equipped_practice_title_key
                  ELSE ''
                END AS author_practice_title_key,
                CASE
                  WHEN COALESCE(cp.equipped_namecard_key, '') <> ''
                    AND EXISTS(
                      SELECT 1 FROM user_unlocked_perks up
                      WHERE up.user_id = c.author_id AND up.perk_key = cp.equipped_namecard_key
                        AND up.perk_type = 'namecard'
                    )
                  THEN cp.equipped_namecard_key
                  ELSE ''
                END AS author_namecard_key
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id
         LEFT JOIN creator_profiles cp ON cp.user_id = c.author_id
         LEFT JOIN users iu ON iu.id = c.handoff_invited_user_id AND iu.deleted_at IS NULL
         LEFT JOIN creator_profiles icp ON icp.user_id = iu.id
         LEFT JOIN (
           SELECT continuation_id, COUNT(*) AS revision_count, MAX(created_at) AS revised_at
           FROM continuation_revisions
           WHERE project_id = ?
           GROUP BY continuation_id
         ) rv ON rv.continuation_id = c.id
         WHERE c.project_id = ?
         ORDER BY c.seq ASC`
      )
      .all(project.id, project.id);
    const boostMap = getProjectBoostFields([project.id]);
    const lineIds = continuations.map((line) => line.id);
    const giftSummaries = getContinuationGiftSummaries(lineIds);
    const applauseMap = getApplauseSummaries(lineIds, req.user.id);
    const readingMap = getReadingProgressMap(req.user.id, [project.id]);
    const payload = mapProjectPayload(project, continuations, {
      boostFields: boostMap.get(project.id),
      giftSummaries,
      applauseMap,
      readingEntry: readingMap.get(project.id),
    });
    const lastLine = continuations.at(-1);
    const latestNote = String(lastLine?.handoff_note || '').trim();
    const latestInvitedId = lastLine?.handoff_invited_user_id || '';
    const canSeeHandoffNote = project.current_writer_id === req.user.id ||
      (project.status === 'in_progress' && !project.current_writer_id && lastLine?.author_id === req.user.id);
    payload.latestHandoff = lastLine && (latestNote || latestInvitedId)
      ? {
          seq: lastLine.seq,
          authorId: lastLine.author_id || '',
          authorName: visibleName(lastLine),
          note: canSeeHandoffNote ? latestNote : '',
          hasNote: Boolean(latestNote),
          invitedUserId: latestInvitedId,
          invitedUserName: latestInvitedId
            ? visibleName({ author_display_name: lastLine.invited_display_name, author_name: lastLine.invited_username })
            : '',
        }
      : null;
    payload.hasOtherAuthors = projectHasOtherAuthors(project.id);
    payload.hasMyContinuationDraft = Boolean(project.my_draft);
    if (req.user.id === project.creator_id || req.user.role === 'admin') payload.lockVersion = project.lock_version;
    const legacyWorldbook = getProjectLegacyWorldbookNote(project);
    payload.legacyWorldbookTitle = legacyWorldbook ? legacyWorldbook.title : '';
    payload.legacyWorldbookNote = legacyWorldbook ? legacyWorldbook.note : '';
    payload.worldbook = null;
    const byId = new Map();
    for (const line of payload.continuations) {
      line.commentCount = 0;
      line.rootCommentCount = 0;
      line.commentPreview = [];
      byId.set(line.id, line);
    }
    for (const { continuation_id, total, rootTotal, replyCount, ...preview } of paragraphPreviews.all({ project: project.id })) {
      const line = byId.get(continuation_id);
      if (!line) continue; // Another connection may have published a paragraph since the detail read.
      line.commentCount = total;
      line.rootCommentCount = rootTotal;
      if (preview.id == null) continue;
      preview.deleted = preview.content === '';
      if (preview.parentId == null) {
        line.commentPreview.push({ ...preview, replyCount: 0, replyPreview: [] });
      } else {
        // ORDER BY places the root immediately before its preview replies.
        const root = line.commentPreview.at(-1);
        root.replyCount = replyCount;
        root.replyPreview.push(preview);
      }
    }
    return res.set('Cache-Control', 'no-store').json({ project: payload });
  });

  app.put('/wf/api/projects/:id/reading-progress', requireAuth, writingWriteLimiter, (req, res) => {
    const projectId = String(req.params.id || '').trim();
    const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
    if (!project) return fail(res, 404, '项目不存在');
    const continuationId = String(req.body?.continuationId || '').trim();
    if (!continuationId) return fail(res, 400, '缺少段落标识');
    const line = db
      .prepare('SELECT id, seq FROM continuations WHERE id = ? AND project_id = ?')
      .get(continuationId, projectId);
    if (!line) return fail(res, 404, '对应段落不存在');
    const rawEndId = String(req.body?.endContinuationId || '').trim();
    let endContinuationId = '';
    if (rawEndId) {
      const endLine = db
        .prepare('SELECT id FROM continuations WHERE id = ? AND project_id = ?')
        .get(rawEndId, projectId);
      if (endLine) endContinuationId = endLine.id;
    }
    const segmentIndex = Math.max(0, Math.trunc(Number(req.body?.segmentIndex) || 0));
    const paragraphIndex = Math.max(0, Math.trunc(Number(req.body?.paragraphIndex) || 0));
    const rawOffset = Number(req.body?.offsetRatio);
    const offsetRatio = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1, rawOffset)) : 0;
    const t = nowIso();
    db.prepare(
      `INSERT INTO project_reading_progress
         (user_id, project_id, continuation_id, segment_index, paragraph_index, offset_ratio, end_continuation_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, project_id) DO UPDATE SET
         continuation_id = excluded.continuation_id,
         segment_index = excluded.segment_index,
         paragraph_index = excluded.paragraph_index,
         offset_ratio = excluded.offset_ratio,
         end_continuation_id = excluded.end_continuation_id,
         updated_at = excluded.updated_at`
    ).run(req.user.id, projectId, line.id, segmentIndex, paragraphIndex, offsetRatio, endContinuationId, t);
    const entry = getReadingProgressMap(req.user.id, [projectId]).get(projectId);
    return res.json({
      ok: true,
      readingProgress: entry?.progress || null,
      unreadContinuationCount: Number(entry?.unreadCount || 0),
    });
  });

  app.delete('/wf/api/projects/:id/reading-progress', requireAuth, writingWriteLimiter, (req, res) => {
    const projectId = String(req.params.id || '').trim();
    db.prepare('DELETE FROM project_reading_progress WHERE user_id = ? AND project_id = ?')
      .run(req.user.id, projectId);
    return res.json({ ok: true });
  });

  app.post('/wf/api/continuations/:id/applause', requireAuth, communityWriteLimiter, (req, res) => {
    const continuationId = String(req.params.id || '').trim();
    const line = db
      .prepare(
        `SELECT c.id, c.project_id, c.author_id, c.seq, p.name AS project_name
         FROM continuations c
         JOIN projects p ON p.id = c.project_id
         WHERE c.id = ?`
      )
      .get(continuationId);
    if (!line) return fail(res, 404, '段落不存在');
    if (line.author_id && line.author_id === req.user.id) {
      return fail(res, 400, '不能给自己的段落击节');
    }
    const tx = db.transaction(() => {
      const existing = db
        .prepare('SELECT 1 FROM continuation_applause WHERE continuation_id = ? AND user_id = ?')
        .get(continuationId, req.user.id);
      let applauded = false;
      if (existing) {
        db.prepare('DELETE FROM continuation_applause WHERE continuation_id = ? AND user_id = ?')
          .run(continuationId, req.user.id);
      } else {
        db.prepare(
          `INSERT INTO continuation_applause (continuation_id, project_id, user_id, created_at)
           VALUES (?, ?, ?, ?)`
        ).run(continuationId, line.project_id, req.user.id, nowIso());
        applauded = true;
      }
      const total = Number(
        db.prepare('SELECT COUNT(*) AS n FROM continuation_applause WHERE continuation_id = ?')
          .get(continuationId).n || 0
      );
      return { applauded, total };
    });
    const result = tx.immediate();
    if (result.applauded && line.author_id && line.author_id !== req.user.id) {
      // 同一段落在 6 小时内已提醒过作者时不再重复发站内通知，避免刷屏；也不触发邮件打扰
      const recentNotice = db
        .prepare(
          `SELECT 1 FROM messages
           WHERE user_id = ? AND project_id = ? AND target_id = ? AND title = '段落收到读者击节'
             AND created_at >= datetime('now', '+8 hours', '-6 hours')
           LIMIT 1`
        )
        .get(line.author_id, line.project_id, continuationId);
      if (!recentNotice) {
        const senderProfile = db
          .prepare('SELECT display_name FROM creator_profiles WHERE user_id = ?')
          .get(req.user.id);
        const senderLabel = visibleName({
          author_display_name: senderProfile?.display_name,
          author_name: req.user.username,
        });
        notifyUser(
          line.author_id,
          req.user.id,
          `${senderLabel} 为你在《${line.project_name}》第 ${line.seq} 段的文字点了一次击节${result.total > 1 ? `（累计 ${result.total} 次）` : ''}。`,
          {
            kind: 'project',
            title: '段落收到读者击节',
            projectId: line.project_id,
            action: 'project',
            targetId: continuationId,
            emailDigest: false,
          }
        );
      }
    }
    return res.json({
      ok: true,
      applauded: result.applauded,
      applauseCount: result.total,
    });
  });

  app.get('/wf/api/projects/:id/relay-invitees', requireAuth, (req, res) => {
    const projectId = String(req.params.id || '').trim();
    const project = db.prepare('SELECT id, creator_id FROM projects WHERE id = ?').get(projectId);
    if (!project) return fail(res, 404, '项目不存在');
    const rows = db
      .prepare(
        `WITH scored AS (
           SELECT u.id, u.username, cp.display_name,
                  CASE
                    WHEN EXISTS(SELECT 1 FROM continuations c WHERE c.project_id = ? AND c.author_id = u.id)
                      OR u.id = ? THEN 1
                    WHEN EXISTS(SELECT 1 FROM project_team_members tm WHERE tm.project_id = ? AND tm.user_id = u.id) THEN 2
                    WHEN EXISTS(SELECT 1 FROM creator_follows f WHERE f.follower_id = ? AND f.followed_id = u.id) THEN 3
                    ELSE 4
                  END AS priority,
                  COALESCE(
                    (SELECT MAX(c.created_at) FROM continuations c WHERE c.author_id = u.id),
                    u.created_at
                  ) AS last_active
           FROM users u
           LEFT JOIN creator_profiles cp ON cp.user_id = u.id
           WHERE u.deleted_at IS NULL AND u.id <> ?
         )
         SELECT id, username, display_name, priority
         FROM scored
         ORDER BY priority ASC, last_active DESC, username ASC
         LIMIT 24`
      )
      .all(projectId, project.creator_id || '', projectId, req.user.id, req.user.id);
    const relationLabels = { 1: '本书笔友', 2: '创作团队', 3: '已关注', 4: '站内笔友' };
    return res.json({
      candidates: rows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: visibleName({ author_display_name: row.display_name, author_name: row.username }),
        relation: relationLabels[row.priority] || '站内笔友',
      })),
    });
  });

  app.post('/wf/api/projects/:id/worldbook', requireAuth, (_req, res) => {
    return fail(res, 410, WORLDBOOK_RETIRED_MESSAGE);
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
      const revision = db
        .prepare(
          `SELECT rv.id, rv.editor_id, rv.before_content, rv.after_content,
                  rv.note, rv.created_at, effective_char_count(rv.before_content) AS before_length,
                  effective_char_count(rv.after_content) AS after_length,
                  u.username AS editor_username,
                  COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS editor_display_name
           FROM continuation_revisions rv
           LEFT JOIN users u ON u.id = rv.editor_id AND u.deleted_at IS NULL
           LEFT JOIN creator_profiles cp ON cp.user_id = u.id
           WHERE rv.id = ? AND rv.project_id = ? AND rv.continuation_id = ?`
        )
        .get(req.params.revisionId, req.params.id, req.params.continuationId);
      if (!revision) return fail(res, 404, '修订记录不存在');
      return res.json({
        revision: {
          id: revision.id,
          editorId: revision.editor_id || '',
          editorName: revision.editor_display_name ||
            revision.editor_username ||
            '已删除用户',
          note: revision.note,
          beforeLength: revision.before_length,
          afterLength: revision.after_length,
          beforePreview: compactTextPreview(revision.before_content, 180),
          afterPreview: compactTextPreview(revision.after_content, 180),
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
    writingWriteLimiter,
    (req, res) => {
      const content = String(req.body?.content || '').trim();
      const note = String(req.body?.note || '').trim();
      const baseRevisionCount = parseInteger(req.body?.baseRevisionCount);
      if (!content) return fail(res, 400, '修订后的正文不能为空');
      if (checkMaxEffectiveLength(res, content, MAX_CONTINUATION_LENGTH, '正文内容')) return;
      if (!note) return fail(res, 400, '请填写本次修改说明');
      if (checkMaxLength(res, note, MAX_CONTINUATION_REVISION_NOTE_LENGTH, '修改说明')) return;
      if (baseRevisionCount === null || baseRevisionCount < 0) {
        return fail(res, 400, '修订版本号无效，请刷新后重试');
      }

      const result = reviseContinuationTx({
        projectId: req.params.id,
        continuationId: req.params.continuationId,
        editor: req.user,
        content,
        note,
        baseRevisionCount,
      });
      if (!result.ok) return fail(res, result.code, result.error);

      notifyProjectParticipants(
        req.params.id,
        req.user.id,
        `${req.user.username} 修订了《${result.continuation.project_name}》第 ${result.continuation.seq} 段：${compactTextPreview(note, 80)}`,
        { kind: 'revision', title: '正文段落有新修订', action: 'revisions', targetId: result.continuation.id }
      );
      const awardSync = syncUserWritingAwards(req.user.id, { notify: true });
      return res.json({
        ok: true,
        revisionId: result.revisionId,
        revisionCount: result.revisionCount,
        createdAt: result.createdAt,
        newlyUnlockedAwards: awardSync.newlyUnlocked,
      });
    }
  );

  app.get('/wf/api/projects/:id/collaboration', requireAuth, (req, res) => {
    const requestId = typeof req.query.requestId === 'string' && req.query.requestId.length <= 128
      ? req.query.requestId : '';
    const collaboration = getProjectCollaboration(req.params.id, req.user, requestId);
    if (!collaboration) return fail(res, 404, '项目不存在');
    return res.json({ collaboration });
  });

  app.post('/wf/api/projects/:id/collaboration/recruitment', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id, name, creator_id, status FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
      return fail(res, 403, '只有项目创建者或管理员可以设置招募');
    }
    const isOpen = req.body?.isOpen === true;
    if (isOpen && project.status !== 'in_progress') {
      return fail(res, 409, '已完成项目不可开放招募');
    }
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

  app.post('/wf/api/projects/:id/collaboration/applications', requireAuth, communityWriteLimiter, (req, res) => {
    const message = String(req.body?.message || '').trim();
    if (checkMaxLength(res, message, MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH, '申请说明')) return;

    const id = uuidv4();
    const applyTx = db.transaction(() => {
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
      if (!project) throw httpError(404, '项目不存在');
      if (!project.creator_id) throw httpError(409, '项目当前没有可处理申请的创建者');
      if (project.creator_id === req.user.id) throw httpError(400, '不能申请加入自己创建的项目');
      if (project.status !== 'in_progress') throw httpError(409, '已完成项目不再接受申请');
      if (project.recruitment_open !== 1) throw httpError(409, '项目当前没有开放招募');
      const member = db
        .prepare('SELECT 1 FROM project_team_members WHERE project_id = ? AND user_id = ?')
        .get(project.id, req.user.id);
      if (member) throw httpError(409, '你已经在这个创作团队中');
      const teamCount = Number(
        db.prepare('SELECT COUNT(*) AS count FROM project_team_members WHERE project_id = ?')
          .get(project.id).count || 0
      ) + 1;
      if (teamCount >= MAX_PROJECT_TEAM_MEMBERS) throw httpError(409, '创作团队人数已满');
      const existing = db
        .prepare(
          `SELECT 1 FROM project_collaboration_requests
           WHERE project_id = ? AND requester_id = ? AND request_type = 'application'
             AND status = 'pending'`
        )
        .get(project.id, req.user.id);
      if (existing) throw httpError(409, '你已经提交过申请，请等待项目方处理');
      const offeredRoles = normalizeRecruitmentRoles(project.recruitment_roles);
      const role = String(req.body?.role || offeredRoles[0] || '协作者').trim();
      if (!role) throw httpError(400, '请选择希望承担的角色');
      if (role.length > MAX_RECRUITMENT_ROLE_LENGTH) {
        throw httpError(400, `申请角色不能超过 ${MAX_RECRUITMENT_ROLE_LENGTH} 字`);
      }
      if (offeredRoles.length && !offeredRoles.includes(role)) {
        throw httpError(400, '请选择项目正在招募的角色');
      }
      const t = nowIso();
      db.prepare(
        `INSERT INTO project_collaboration_requests
         (id, project_id, requester_id, recipient_id, request_type, role, message,
          status, created_at, updated_at, responded_by, responded_at)
         VALUES (?, ?, ?, ?, 'application', ?, ?, 'pending', ?, ?, NULL, NULL)`
      ).run(id, project.id, req.user.id, project.creator_id, role, message, t, t);
      return { project, role };
    });

    let outcome;
    try {
      outcome = applyTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      if (isUniqueConstraintError(error)) {
        return fail(res, 409, '你已经提交过申请，请等待项目方处理');
      }
      throw error;
    }

    notifyUser(
      outcome.project.creator_id,
      req.user.id,
      `${req.user.username} 申请以“${outcome.role}”身份加入《${outcome.project.name}》创作团队。`,
      {
        kind: 'collaboration',
        title: '新的团队加入申请',
        projectId: outcome.project.id,
        action: 'community',
        targetId: id,
      }
    );
    return res.json({ ok: true, id });
  });

  app.post('/wf/api/projects/:id/collaboration/invitations', requireAuth, communityWriteLimiter, (req, res) => {
    const targetUserId = String(req.body?.targetUserId || '').trim();
    const role = String(req.body?.role || '协作者').trim();
    const message = String(req.body?.message || '').trim();
    if (!targetUserId) return fail(res, 400, '请选择要邀请的创作者');
    if (targetUserId === req.user.id) return fail(res, 400, '不能邀请自己加入项目');
    if (!role) return fail(res, 400, '请填写邀请角色');
    if (checkMaxLength(res, role, MAX_RECRUITMENT_ROLE_LENGTH, '邀请角色')) return;
    if (checkMaxLength(res, message, MAX_COLLABORATION_REQUEST_MESSAGE_LENGTH, '邀请说明')) return;

    const id = uuidv4();
    const inviteTx = db.transaction(() => {
      const project = db
        .prepare('SELECT id, name, status, creator_id FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) throw httpError(404, '项目不存在');
      if (req.user.role !== 'admin' && project.creator_id !== req.user.id) {
        throw httpError(403, '只有项目创建者或管理员可以发出邀请');
      }
      if (project.status !== 'in_progress') throw httpError(409, '已完成项目不能邀请新成员');
      if (targetUserId === project.creator_id) throw httpError(400, '项目创建者已经在团队中');
      const target = db
        .prepare(
          `SELECT u.id, u.username, COALESCE(cp.collaboration_status, 'open') AS collaboration_status
           FROM users u
           LEFT JOIN creator_profiles cp ON cp.user_id = u.id
           WHERE u.id = ? AND u.deleted_at IS NULL`
        )
        .get(targetUserId);
      if (!target) throw httpError(404, '创作者不存在');
      if (target.collaboration_status === 'unavailable') {
        throw httpError(409, '对方当前标记为暂不合作');
      }
      const member = db
        .prepare('SELECT 1 FROM project_team_members WHERE project_id = ? AND user_id = ?')
        .get(project.id, target.id);
      if (member) throw httpError(409, '对方已经在这个创作团队中');
      const teamCount = Number(
        db.prepare('SELECT COUNT(*) AS count FROM project_team_members WHERE project_id = ?')
          .get(project.id).count || 0
      ) + 1;
      if (teamCount >= MAX_PROJECT_TEAM_MEMBERS) throw httpError(409, '创作团队人数已满');
      const existing = db
        .prepare(
          `SELECT 1 FROM project_collaboration_requests
           WHERE project_id = ? AND recipient_id = ? AND request_type = 'invitation'
             AND status = 'pending'`
        )
        .get(project.id, target.id);
      if (existing) throw httpError(409, '已经向这位创作者发出邀请');
      const t = nowIso();
      db.prepare(
        `INSERT INTO project_collaboration_requests
         (id, project_id, requester_id, recipient_id, request_type, role, message,
          status, created_at, updated_at, responded_by, responded_at)
         VALUES (?, ?, ?, ?, 'invitation', ?, ?, 'pending', ?, ?, NULL, NULL)`
      ).run(id, project.id, req.user.id, target.id, role, message, t, t);
      return { project, target };
    });

    let outcome;
    try {
      outcome = inviteTx.immediate();
    } catch (error) {
      if (error.statusCode) return fail(res, error.statusCode, error.message);
      if (isUniqueConstraintError(error)) {
        return fail(res, 409, '已经向这位创作者发出邀请');
      }
      throw error;
    }

    notifyUser(
      outcome.target.id,
      req.user.id,
      `${req.user.username} 邀请你以“${role}”身份加入《${outcome.project.name}》创作团队。`,
      {
        kind: 'collaboration',
        title: '新的创作团队邀请',
        projectId: outcome.project.id,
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
      const decision = String(req.body?.decision || '').trim();
      if (!['accept', 'decline'].includes(decision)) {
        return fail(res, 400, '处理结果无效');
      }
      const newStatus = decision === 'accept' ? 'accepted' : 'declined';

      const tx = db.transaction(() => {
        const request = db
          .prepare(
            `SELECT r.*, p.name AS project_name, p.creator_id, p.status AS project_status
             FROM project_collaboration_requests r
             JOIN projects p ON p.id = r.project_id
             WHERE r.id = ? AND r.project_id = ?`
          )
          .get(req.params.requestId, req.params.id);
        if (!request) throw httpError(404, '合作请求不存在');
        if (request.status !== 'pending') throw httpError(409, '这条合作请求已经处理');
        const canManage = req.user.role === 'admin' || request.creator_id === req.user.id;
        const canRespond = request.request_type === 'application'
          ? canManage
          : request.recipient_id === req.user.id;
        if (!canRespond) throw httpError(403, '你不能处理这条合作请求');
        if (newStatus === 'accepted' && request.project_status !== 'in_progress') {
          throw httpError(409, '已完成项目不再接受新成员');
        }

        const memberId = request.request_type === 'application'
          ? request.requester_id
          : request.recipient_id;
        const t = nowIso();

        const updated = db.prepare(
          `UPDATE project_collaboration_requests
           SET status = ?, updated_at = ?, responded_by = ?, responded_at = ?
           WHERE id = ? AND status = 'pending'`
        ).run(newStatus, t, req.user.id, t, request.id);
        if (updated.changes !== 1) {
          throw httpError(409, '这条合作请求已经处理');
        }

        if (newStatus === 'accepted') {
          const count = Number(
            db.prepare('SELECT COUNT(*) AS count FROM project_team_members WHERE project_id = ?')
              .get(request.project_id).count || 0
          ) + 1;
          if (count >= MAX_PROJECT_TEAM_MEMBERS) {
            throw httpError(409, '创作团队人数已满');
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
        return request;
      });

      let request;
      try {
        request = tx.immediate();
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
      const withdrawTx = db.transaction(() => {
        const request = db
          .prepare(
            `SELECT r.*, p.name AS project_name
             FROM project_collaboration_requests r
             JOIN projects p ON p.id = r.project_id
             WHERE r.id = ? AND r.project_id = ?`
          )
          .get(req.params.requestId, req.params.id);
        if (!request) throw httpError(404, '合作请求不存在');
        if (request.requester_id !== req.user.id) throw httpError(403, '只能撤回自己发出的请求');
        if (request.status !== 'pending') throw httpError(409, '这条合作请求已经处理');
        const t = nowIso();
        const updated = db.prepare(
          `UPDATE project_collaboration_requests
           SET status = 'withdrawn', updated_at = ?, responded_by = ?, responded_at = ?
           WHERE id = ? AND status = 'pending'`
        ).run(t, req.user.id, t, request.id);
        if (updated.changes !== 1) throw httpError(409, '这条合作请求已经处理');
        return request;
      });

      let request;
      try {
        request = withdrawTx.immediate();
      } catch (error) {
        if (error.statusCode) return fail(res, error.statusCode, error.message);
        throw error;
      }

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
    const result = db.prepare('DELETE FROM project_team_members WHERE project_id = ? AND user_id = ?')
      .run(project.id, req.params.userId);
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
