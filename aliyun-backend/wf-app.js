const express = require('express');
const cookieParser = require('cookie-parser');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const { createAIProvider } = require('./ai-provider');
const { createRateLimiter } = require('./rate-limit');
const {
  MAX_CONTINUATION_REVISIONS,
  MAX_REVISION_LINKED_REVIEWS,
  MAX_PROJECT_DISCUSSION_REPLIES,
  MAX_PROJECT_TEAM_MEMBERS,
  MAX_PROJECT_TASKS,
  MAX_PROJECT_OUTLINE_NODES,
  MAX_MESSAGE_LENGTH,
  SITE_ASSISTANT_CACHE_TTL_MS,
  SITE_ASSISTANT_CACHE_MAX_ENTRIES,
  PACA_REWARD_THRESHOLDS,
  PROJECT_DISCUSSION_LABELS,
  PROJECT_DISCUSSION_STATUSES,
  PROJECT_DISCUSSION_STATUS_LABELS,
  CONTINUATION_REVIEW_LABELS,
  CREATOR_COLLABORATION_STATUSES,
  CREATOR_COLLABORATION_LABELS,
  PROJECT_FEEDBACK_CATEGORIES,
  PROJECT_FEEDBACK_LABELS,
  COLLABORATION_REQUEST_LABELS,
  COLLABORATION_REQUEST_STATUS_LABELS,
  PROJECT_TASK_STATUS_LABELS,
  PROJECT_OUTLINE_STATUSES,
  PROJECT_OUTLINE_STATUS_LABELS,
  NOTIFICATION_KINDS,
  NOTIFICATION_KIND_LABELS,
  NOTIFICATION_ACTIONS,
  NOTIFICATION_ACTION_LABELS,
  WORLD_CATEGORY_LABELS,
  CONTINUATION_REVISION_STATS,
  nowIso,
  beijingEpochMs,
  beijingDateKey,
  fail,
  compactTextPreview,
  normalizeHandoff,
  hasHandoffContent,
  mapContinuationHandoff,
  cleanExpiredSessions,
  normalizeCreatorSpecialties,
  normalizeRecruitmentRoles,
  mapWorldEntry,
} = require('./wf-shared');
const { registerAuthAssistantRoutes } = require('./routes/auth-assistant');
const { registerCommunityRoutes } = require('./routes/community');
const { registerWorldbookRoutes } = require('./routes/worldbooks');
const { registerPacaRoutes } = require('./routes/paca');
const { registerProjectsCollaborationRoutes } = require('./routes/projects-collaboration');
const { registerWritingAdminRoutes } = require('./routes/writing-admin');

function createApp({ db, aiProvider, corsOrigin, siteRoot } = {}) {
  if (!db) throw new Error('db is required');
  const app = express();
  app.disable('x-powered-by');
  const provider = aiProvider || createAIProvider(process.env);
  const resolvedSiteRoot = path.resolve(siteRoot || process.env.WF_SITE_ROOT || path.join(__dirname, '..'));

  // 限流：认证接口防暴力破解；AI 生成接口防刷（会消耗上游 API 额度）。
  const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 40, message: '登录尝试过于频繁，请稍后再试' });
  const aiLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 15, message: 'AI 请求过于频繁，请稍后再试' });
  const assistantLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20, message: 'AI 助手请求过于频繁，请稍后再试' });
  const communityWriteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    message: '社区互动过于频繁，请稍后再试',
  });
  const assistantResponseCache = new Map();
  const assistantInFlight = new Map();
  const sessionById = db.prepare(
    `SELECT s.id, s.user_id, s.expires_at, u.username, u.role
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = ?`
  );
  const deleteSession = db.prepare('DELETE FROM sessions WHERE id = ?');
  function assistantCacheKey(knowledgeVersion, currentPath, question) {
    const normalizedQuestion = String(question || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('zh-CN');
    return `${provider.name}\n${knowledgeVersion}\n${currentPath}\n${normalizedQuestion}`;
  }

  function getCachedAssistantAnswer(key) {
    const cached = assistantResponseCache.get(key);
    if (!cached) return '';
    if (cached.expiresAt <= Date.now()) {
      assistantResponseCache.delete(key);
      return '';
    }
    return cached.answer;
  }

  function cacheAssistantAnswer(key, answer) {
    const now = Date.now();
    for (const [cachedKey, cached] of assistantResponseCache) {
      if (cached.expiresAt <= now) assistantResponseCache.delete(cachedKey);
    }
    while (assistantResponseCache.size >= SITE_ASSISTANT_CACHE_MAX_ENTRIES) {
      assistantResponseCache.delete(assistantResponseCache.keys().next().value);
    }
    assistantResponseCache.set(key, {
      answer,
      expiresAt: now + SITE_ASSISTANT_CACHE_TTL_MS,
    });
  }

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.header('X-Content-Type-Options', 'nosniff');
    res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  const cookieSameSite = String(process.env.WF_COOKIE_SAMESITE || 'lax').toLowerCase();
  const cookieSecure = String(process.env.WF_COOKIE_SECURE || (isProd ? 'true' : 'false')).toLowerCase() !== 'false';
  const cookieDomain = String(process.env.WF_COOKIE_DOMAIN || '').trim() || undefined;

  const corsOrigins = new Set(String(corsOrigin || '').split(',').map(value => value.trim())
    .filter(value => /^https?:\/\//.test(value)));
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    const allowed = Boolean(origin && corsOrigins.has(origin));
    res.vary('Origin');
    if (allowed) {
      res.header('Access-Control-Allow-Origin', origin);
      res.header('Access-Control-Allow-Credentials', 'true');
      res.header('Access-Control-Allow-Headers', 'Content-Type');
      res.header('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.status(allowed ? 204 : 403).end();
    if (origin && !['GET', 'HEAD'].includes(req.method) && !allowed) {
      const forwardedProto = String(req.get('X-Forwarded-Proto') || '').split(',')[0].trim();
      const proto = forwardedProto || req.protocol;
      const host = req.get('Host');
      const sameOrigin = Boolean(host && origin === `${proto}://${host}`);
      if (!sameOrigin) {
        return fail(res, 403, '跨域请求来源未授权');
      }
    }
    next();
  });

  function attachUser(req, _res, next) {
    cleanExpiredSessions(db);
    const sessionId = req.cookies.wf_sid;
    req.user = null;
    if (!sessionId) return next();

    const session = sessionById.get(sessionId);
    if (!session) return next();
    if (session.expires_at < nowIso()) {
      deleteSession.run(session.id);
      return next();
    }

    req.user = {
      id: session.user_id,
      username: session.username,
      role: session.role,
    };
    return next();
  }

  function requireAuth(req, res, next) {
    if (!req.user) return fail(res, 401, '请先登录');
    return next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user) return fail(res, 401, '请先登录');
    if (req.user.role !== 'admin') return fail(res, 403, '仅管理员可操作');
    return next();
  }

  function mapWritingDraft(row) {
    if (!row) return null;
    return {
      id: row.id,
      type: row.draft_type,
      projectId: row.project_id || '',
      openingMode: row.opening_mode || 'manual',
      title: row.title || '',
      content: row.content || '',
      aiRequirement: row.ai_requirement || '',
      handoff: mapContinuationHandoff(row),
      outlineNodeId: row.outline_node_id || '',
      completeOutlineNode: Number(row.outline_complete || 0) === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      updatedAtEpochMs: beijingEpochMs(row.updated_at),
    };
  }

  function getWritingDraft(ownerId, type, projectId = '') {
    if (type === 'opening') {
      return db
        .prepare(
          `SELECT *
           FROM writing_drafts
           WHERE owner_id = ? AND draft_type = 'opening' AND project_id IS NULL`
        )
        .get(ownerId);
    }
    return db
      .prepare(
        `SELECT *
         FROM writing_drafts
         WHERE owner_id = ? AND draft_type = 'continuation' AND project_id = ?`
      )
      .get(ownerId, projectId);
  }

  function saveWritingDraft({
    ownerId,
    type,
    projectId = null,
    openingMode = 'manual',
    title = '',
    content = '',
    aiRequirement = '',
    handoff = {},
    outlineNodeId = null,
    completeOutlineNode = false,
  }) {
    const safeHandoff = normalizeHandoff(handoff, false);
    const existing = getWritingDraft(ownerId, type, projectId || '');
    const t = nowIso();
    if (existing) {
      db.prepare(
        `UPDATE writing_drafts
         SET opening_mode = ?, title = ?, content = ?, ai_requirement = ?,
             handoff_progress = ?, handoff_threads = ?, handoff_suggestion = ?,
             outline_node_id = ?, outline_complete = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(
        openingMode,
        title,
        content,
        aiRequirement,
        safeHandoff.progress,
        safeHandoff.openThreads,
        safeHandoff.nextSuggestion,
        outlineNodeId || null,
        completeOutlineNode ? 1 : 0,
        t,
        existing.id
      );
      return getWritingDraft(ownerId, type, projectId || '');
    }
    const id = uuidv4();
    db.prepare(
      `INSERT INTO writing_drafts
       (id, owner_id, draft_type, project_id, opening_mode, title, content, ai_requirement,
        handoff_progress, handoff_threads, handoff_suggestion, outline_node_id,
        outline_complete, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      ownerId,
      type,
      projectId,
      openingMode,
      title,
      content,
      aiRequirement,
      safeHandoff.progress,
      safeHandoff.openThreads,
      safeHandoff.nextSuggestion,
      outlineNodeId || null,
      completeOutlineNode ? 1 : 0,
      t,
      t
    );
    return getWritingDraft(ownerId, type, projectId || '');
  }

  function deleteWritingDraft(ownerId, type, projectId = '') {
    if (type === 'opening') {
      db.prepare(
        `DELETE FROM writing_drafts
         WHERE owner_id = ? AND draft_type = 'opening' AND project_id IS NULL`
      ).run(ownerId);
      return;
    }
    db.prepare(
      `DELETE FROM writing_drafts
       WHERE owner_id = ? AND draft_type = 'continuation' AND project_id = ?`
    ).run(ownerId, projectId);
  }

  function mapCreatorProfile(row, viewerId) {
    if (!row) return null;
    const collaborationStatus = CREATOR_COLLABORATION_STATUSES.has(row.collaboration_status)
      ? row.collaboration_status
      : 'open';
    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name || row.username,
      bio: row.bio || '',
      specialties: normalizeCreatorSpecialties(row.specialties),
      collaborationStatus,
      collaborationStatusLabel: CREATOR_COLLABORATION_LABELS[collaborationStatus],
      isSelf: row.id === viewerId,
      isFollowing: Boolean(row.is_following),
      stats: {
        projects: Number(row.project_count || 0),
        contributions: Number(row.contribution_count || 0),
        discussions: Number(row.discussion_count || 0),
        feedback: Number(row.feedback_count || 0),
        helpfulFeedback: Number(row.feedback_helpful_count || 0),
        followers: Number(row.follower_count || 0),
        following: Number(row.following_count || 0),
      },
      createdAt: row.created_at,
      updatedAt: row.profile_updated_at || '',
    };
  }

  function getCreatorProfile(userId, viewerId) {
    const row = db
      .prepare(
        `SELECT u.id, u.username, u.created_at,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS display_name,
                COALESCE(cp.bio, '') AS bio,
                COALESCE(cp.specialties, '[]') AS specialties,
                COALESCE(cp.collaboration_status, 'open') AS collaboration_status,
                cp.updated_at AS profile_updated_at,
                EXISTS(
                  SELECT 1 FROM creator_follows cf
                  WHERE cf.follower_id = ? AND cf.followed_id = u.id
                ) AS is_following,
                (SELECT COUNT(*) FROM projects p WHERE p.creator_id = u.id) AS project_count,
                (SELECT COUNT(*) FROM continuations c WHERE c.author_id = u.id) AS contribution_count,
                (SELECT COUNT(*) FROM project_discussions d WHERE d.author_id = u.id) AS discussion_count,
                (SELECT COUNT(*) FROM project_feedback f WHERE f.author_id = u.id) AS feedback_count,
                (SELECT COUNT(*) FROM project_feedback_supports support
                 JOIN project_feedback f ON f.id = support.feedback_id
                 WHERE f.author_id = u.id) AS feedback_helpful_count,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.followed_id = u.id) AS follower_count,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.follower_id = u.id) AS following_count
         FROM users u
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE u.id = ? AND u.deleted_at IS NULL`
      )
      .get(viewerId, userId);
    return mapCreatorProfile(row, viewerId);
  }

  function getCreatorProjects(userId) {
    return db
      .prepare(
        `SELECT p.id, p.name, p.status, p.created_at, p.updated_at,
                COUNT(c.id) AS continuation_count,
                COUNT(DISTINCT c.author_id) AS author_count
         FROM projects p
         LEFT JOIN continuations c ON c.project_id = p.id
         WHERE p.creator_id = ?
         GROUP BY p.id
         ORDER BY p.updated_at DESC
         LIMIT 8`
      )
      .all(userId)
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        continuationCount: Number(row.continuation_count || 0),
        authorCount: Number(row.author_count || 0),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function getCreatorActivities({ viewerId, creatorId = '', limit = 50 }) {
  const scope = creatorId
      ? 'a.actor_id = ?'
      : `(a.actor_id IN (
           SELECT followed_id FROM creator_follows WHERE follower_id = ?
           UNION SELECT ?
         ) OR a.project_id IN (
           SELECT project_id FROM project_subscriptions WHERE subscriber_id = ?
         ))`;
    const params = creatorId
      ? [creatorId, limit]
      : [viewerId, viewerId, viewerId, limit];
    return db
      .prepare(
        `WITH activity AS (
           SELECT 'project' AS type, p.creator_id AS actor_id, p.id AS project_id,
                  p.name AS project_name, '' AS summary, '' AS category, p.created_at
           FROM projects p
           WHERE p.creator_id IS NOT NULL
           UNION ALL
           SELECT 'continuation', c.author_id, c.project_id, p.name,
                  SUBSTR(c.content, 1, 180), '', c.created_at
           FROM continuations c
           JOIN projects p ON p.id = c.project_id
           WHERE c.author_id IS NOT NULL
           UNION ALL
           SELECT 'discussion', d.author_id, d.project_id, p.name,
                  SUBSTR(d.content, 1, 180), d.category, d.created_at
           FROM project_discussions d
           JOIN projects p ON p.id = d.project_id
           WHERE d.author_id IS NOT NULL
           UNION ALL
           SELECT 'feedback', f.author_id, f.project_id, p.name,
                  SUBSTR(f.content, 1, 180), f.category, f.created_at
           FROM project_feedback f
           JOIN projects p ON p.id = f.project_id
           WHERE f.author_id IS NOT NULL
           UNION ALL
           SELECT 'consensus', consensus.resolved_by, discussion.project_id, p.name,
                  SUBSTR(consensus.outcome, 1, 180), '', consensus.resolved_at
           FROM project_discussion_consensus consensus
           JOIN project_discussions discussion ON discussion.id = consensus.discussion_id
           JOIN projects p ON p.id = discussion.project_id
           WHERE consensus.status = 'adopted'
             AND consensus.resolved_by IS NOT NULL
             AND consensus.resolved_at IS NOT NULL
           UNION ALL
           SELECT 'revision', rv.editor_id, rv.project_id, p.name,
                  SUBSTR(rv.note, 1, 180), '', rv.created_at
           FROM continuation_revisions rv
           JOIN projects p ON p.id = rv.project_id
           WHERE rv.editor_id IS NOT NULL
           UNION ALL
           SELECT 'recruitment', p.creator_id, p.id, p.name,
                  SUBSTR(pr.pitch, 1, 180), pr.roles, pr.updated_at
           FROM project_recruitment pr
           JOIN projects p ON p.id = pr.project_id
           WHERE pr.is_open = 1
             AND p.status = 'in_progress'
             AND p.creator_id IS NOT NULL
         )
         SELECT a.type, a.actor_id, a.project_id, a.project_name, a.summary,
                a.category, a.created_at,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS actor_name
         FROM activity a
         JOIN users u ON u.id = a.actor_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE ${scope}
         ORDER BY a.created_at DESC, a.type ASC, a.project_id ASC
         LIMIT ?`
      )
      .all(...params)
      .map((row) => {
        let verb = `开启了《${row.project_name}》`;
        if (row.type === 'continuation') verb = `续写了《${row.project_name}》`;
        if (row.type === 'revision') verb = `修订了《${row.project_name}》的正文`;
        if (row.type === 'consensus') verb = `为《${row.project_name}》确认了创作共识`;
        if (row.type === 'discussion') {
          const label = PROJECT_DISCUSSION_LABELS[row.category] || '创作';
          verb = `在《${row.project_name}》发起了${label}讨论`;
        }
        if (row.type === 'feedback') {
          const label = PROJECT_FEEDBACK_LABELS[row.category] || '作品回响';
          verb = `为《${row.project_name}》留下了${label}`;
        }
        let summary = row.summary || '';
        if (row.type === 'recruitment') {
          verb = `为《${row.project_name}》开放了共创招募`;
          if (!summary) {
            const roles = normalizeRecruitmentRoles(row.category);
            summary = roles.length ? `正在寻找：${roles.join('、')}` : '';
          }
        }
        return {
          type: row.type,
          actorId: row.actor_id,
          actorName: row.actor_name,
          verb,
          projectId: row.project_id,
          projectName: row.project_name,
          summary,
          createdAt: row.created_at,
        };
      });
  }

  function listCreators(viewerId, query, limit, offset) {
    const escaped = String(query || '').trim().replace(/[\\%_]/g, '\\$&');
    const like = `%${escaped}%`;
    const searchArgs = [escaped, like, like, like, like];
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.created_at,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS display_name,
                COALESCE(cp.bio, '') AS bio,
                COALESCE(cp.specialties, '[]') AS specialties,
                COALESCE(cp.collaboration_status, 'open') AS collaboration_status,
                cp.updated_at AS profile_updated_at,
                EXISTS(
                  SELECT 1 FROM creator_follows cf
                  WHERE cf.follower_id = ? AND cf.followed_id = u.id
                ) AS is_following,
                (SELECT COUNT(*) FROM projects p WHERE p.creator_id = u.id) AS project_count,
                (SELECT COUNT(*) FROM continuations c WHERE c.author_id = u.id) AS contribution_count,
                (SELECT COUNT(*) FROM project_discussions d WHERE d.author_id = u.id) AS discussion_count,
                (SELECT COUNT(*) FROM project_feedback f WHERE f.author_id = u.id) AS feedback_count,
                (SELECT COUNT(*) FROM project_feedback_supports support
                 JOIN project_feedback f ON f.id = support.feedback_id
                 WHERE f.author_id = u.id) AS feedback_helpful_count,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.followed_id = u.id) AS follower_count,
                (SELECT COUNT(*) FROM creator_follows cf WHERE cf.follower_id = u.id) AS following_count
         FROM users u
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE u.deleted_at IS NULL
           AND (? = '' OR
             u.username LIKE ? ESCAPE '\\' OR
             cp.display_name LIKE ? ESCAPE '\\' OR
             cp.bio LIKE ? ESCAPE '\\' OR
             cp.specialties LIKE ? ESCAPE '\\')
         ORDER BY CASE WHEN u.id = ? THEN 0 ELSE 1 END,
                  CASE COALESCE(cp.collaboration_status, 'open')
                    WHEN 'open' THEN 0 WHEN 'selective' THEN 1 ELSE 2 END,
                  follower_count DESC, contribution_count DESC, u.created_at ASC
         LIMIT ? OFFSET ?`
      )
      .all(viewerId, ...searchArgs, viewerId, limit, offset);
    const total = db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM users u
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE u.deleted_at IS NULL
           AND (? = '' OR
             u.username LIKE ? ESCAPE '\\' OR
             cp.display_name LIKE ? ESCAPE '\\' OR
             cp.bio LIKE ? ESCAPE '\\' OR
             cp.specialties LIKE ? ESCAPE '\\')`
      )
      .get(...searchArgs).count;
    return {
      creators: rows.map((row) => mapCreatorProfile(row, viewerId)),
      total: Number(total || 0),
      limit,
      offset,
    };
  }

  function listRecruitments(user, query, limit, offset) {
    const viewerId = user.id;
    const escaped = String(query || '').trim().replace(/[\\%_]/g, '\\$&');
    const like = `%${escaped}%`;
    const searchArgs = [escaped, like, like, like, like, like];
    const select = `
      SELECT p.id AS project_id, p.name AS project_name, p.creator_id,
             pr.pitch, pr.roles, pr.updated_at,
             u.username AS creator_username,
             COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS creator_name,
             (SELECT COUNT(*) + 1 FROM project_team_members tm
              WHERE tm.project_id = p.id) AS team_count,
             (SELECT COUNT(*) FROM continuations c
              WHERE c.project_id = p.id) AS continuation_count,
             EXISTS(
               SELECT 1 FROM project_team_members tm
               WHERE tm.project_id = p.id AND tm.user_id = ?
             ) AS is_team_member,
             EXISTS(
               SELECT 1 FROM project_collaboration_requests r
               WHERE r.project_id = p.id
                 AND r.requester_id = ?
                 AND r.request_type = 'application'
                 AND r.status = 'pending'
             ) AS has_pending_application
      FROM project_recruitment pr
      JOIN projects p ON p.id = pr.project_id
      JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
      LEFT JOIN creator_profiles cp ON cp.user_id = u.id
      WHERE pr.is_open = 1
        AND p.status = 'in_progress'
        AND (? = '' OR
          p.name LIKE ? ESCAPE '\\' OR
          pr.pitch LIKE ? ESCAPE '\\' OR
          pr.roles LIKE ? ESCAPE '\\' OR
          u.username LIKE ? ESCAPE '\\' OR
          cp.display_name LIKE ? ESCAPE '\\')
    `;
    const rows = db
      .prepare(
        `${select}
         ORDER BY pr.updated_at DESC, p.updated_at DESC, p.id ASC
         LIMIT ? OFFSET ?`
      )
      .all(viewerId, viewerId, ...searchArgs, limit, offset);
    const total = Number(
      db
        .prepare(
          `SELECT COUNT(*) AS count
           FROM project_recruitment pr
           JOIN projects p ON p.id = pr.project_id
           JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
           LEFT JOIN creator_profiles cp ON cp.user_id = u.id
           WHERE pr.is_open = 1
             AND p.status = 'in_progress'
             AND (? = '' OR
               p.name LIKE ? ESCAPE '\\' OR
               pr.pitch LIKE ? ESCAPE '\\' OR
               pr.roles LIKE ? ESCAPE '\\' OR
               u.username LIKE ? ESCAPE '\\' OR
               cp.display_name LIKE ? ESCAPE '\\')`
        )
        .get(...searchArgs).count || 0
    );
    return {
      recruitments: rows.map((row) => {
        const teamCount = Number(row.team_count || 0);
        const isOwner = row.creator_id === viewerId;
        const canManage = user.role === 'admin' || isOwner;
        const isTeamMember = row.is_team_member === 1;
        const hasPendingApplication = row.has_pending_application === 1;
        return {
          projectId: row.project_id,
          projectName: row.project_name,
          creatorId: row.creator_id,
          creatorName: row.creator_name || row.creator_username,
          creatorUsername: row.creator_username,
          pitch: row.pitch || '',
          roles: normalizeRecruitmentRoles(row.roles),
          teamCount,
          teamCapacity: MAX_PROJECT_TEAM_MEMBERS,
          continuationCount: Number(row.continuation_count || 0),
          isOwner,
          canManage,
          isTeamMember,
          hasPendingApplication,
          canApply: !canManage &&
            !isTeamMember &&
            !hasPendingApplication &&
            teamCount < MAX_PROJECT_TEAM_MEMBERS,
          updatedAt: row.updated_at,
        };
      }),
      total,
      limit,
      offset,
    };
  }

  function listProjectSubscriptions(userId) {
    return db
      .prepare(
        `SELECT p.id AS project_id, p.name AS project_name, p.status,
                p.creator_id, p.updated_at, ps.created_at AS subscribed_at,
                u.username AS creator_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username, '已删除用户')
                  AS creator_name,
                COUNT(DISTINCT c.id) AS continuation_count,
                COUNT(DISTINCT c.author_id) AS author_count,
                COALESCE(SUM(LENGTH(c.content)), 0) AS character_count,
                (SELECT COUNT(*) FROM project_subscriptions project_stats
                 WHERE project_stats.project_id = p.id) AS subscriber_count,
                (SELECT content FROM continuations latest
                 WHERE latest.project_id = p.id
                 ORDER BY latest.seq DESC LIMIT 1) AS latest_content
         FROM project_subscriptions ps
         JOIN projects p ON p.id = ps.project_id
         LEFT JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         LEFT JOIN continuations c ON c.project_id = p.id
         WHERE ps.subscriber_id = ?
         GROUP BY p.id, ps.subscriber_id
         ORDER BY p.updated_at DESC, ps.created_at DESC, p.id ASC`
      )
      .all(userId)
      .map((row) => ({
        projectId: row.project_id,
        projectName: row.project_name,
        status: row.status,
        creatorId: row.creator_id || '',
        creatorName: row.creator_name || row.creator_username || '已删除用户',
        continuationCount: Number(row.continuation_count || 0),
        authorCount: Number(row.author_count || 0),
        characterCount: Number(row.character_count || 0),
        subscriberCount: Number(row.subscriber_count || 0),
        latestPreview: compactTextPreview(row.latest_content, 180),
        subscribedAt: row.subscribed_at,
        updatedAt: row.updated_at,
      }));
  }

  function getProjectFeedback(projectId, user, limit = 100) {
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 100));
    return db
      .prepare(
        `SELECT feedback.id, feedback.project_id, feedback.author_id,
                feedback.category, feedback.content, feedback.creator_response,
                feedback.responded_by, feedback.responded_at,
                feedback.linked_discussion_id, feedback.linked_task_id,
                feedback.created_at,
                feedback.updated_at, project.creator_id AS project_creator_id,
                author.username AS author_username,
                COALESCE(NULLIF(TRIM(profile.display_name), ''), author.username)
                  AS author_display_name,
                responder.username AS responder_username,
                COALESCE(NULLIF(TRIM(responder_profile.display_name), ''), responder.username)
                  AS responder_display_name,
                task.title AS linked_task_title,
                (SELECT COUNT(*) FROM project_feedback_supports support
                 WHERE support.feedback_id = feedback.id) AS helpful_count,
                EXISTS(
                  SELECT 1 FROM project_feedback_supports support
                  WHERE support.feedback_id = feedback.id AND support.user_id = ?
                ) AS is_helpful
         FROM project_feedback feedback
         JOIN projects project ON project.id = feedback.project_id
         LEFT JOIN users author
           ON author.id = feedback.author_id AND author.deleted_at IS NULL
         LEFT JOIN creator_profiles profile ON profile.user_id = author.id
         LEFT JOIN users responder
           ON responder.id = feedback.responded_by AND responder.deleted_at IS NULL
         LEFT JOIN creator_profiles responder_profile
           ON responder_profile.user_id = responder.id
         LEFT JOIN project_tasks task ON task.id = feedback.linked_task_id
         WHERE feedback.project_id = ?
         ORDER BY feedback.created_at DESC, feedback.id ASC
         LIMIT ${safeLimit}`
      )
      .all(user.id, projectId)
      .map((row) => ({
        id: row.id,
        projectId: row.project_id,
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
        category: PROJECT_FEEDBACK_CATEGORIES.has(row.category)
          ? row.category
          : 'highlight',
        categoryLabel: PROJECT_FEEDBACK_LABELS[row.category] || '作品回响',
        content: row.content,
        creatorResponse: row.creator_response ? {
          content: row.creator_response,
          responderId: row.responded_by || '',
          responderName: row.responder_display_name ||
            row.responder_username ||
            '已删除用户',
          respondedAt: row.responded_at || '',
        } : null,
        linkedAction: row.linked_discussion_id ? {
          type: 'discussion',
          id: row.linked_discussion_id,
          label: '已转为协作讨论',
        } : (row.linked_task_id ? {
          type: 'task',
          id: row.linked_task_id,
          label: row.linked_task_title
            ? `已转为任务：${row.linked_task_title}`
            : '已转为创作任务',
        } : null),
        helpfulCount: Number(row.helpful_count || 0),
        isHelpful: Number(row.is_helpful) === 1,
        canMarkHelpful: Boolean(row.author_id) && row.author_id !== user.id,
        canDelete: user.role === 'admin' ||
          row.author_id === user.id ||
          row.project_creator_id === user.id,
        canManage: user.role === 'admin' || row.project_creator_id === user.id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function getProjectFeedbackContext(projectId, feedbackId) {
    return db
      .prepare(
        `SELECT feedback.*, project.name AS project_name,
                project.status AS project_status,
                project.creator_id AS project_creator_id,
                author.username AS author_username,
                COALESCE(NULLIF(TRIM(profile.display_name), ''), author.username)
                  AS author_display_name
         FROM project_feedback feedback
         JOIN projects project ON project.id = feedback.project_id
         LEFT JOIN users author
           ON author.id = feedback.author_id AND author.deleted_at IS NULL
         LEFT JOIN creator_profiles profile ON profile.user_id = author.id
         WHERE feedback.id = ? AND feedback.project_id = ?`
      )
      .get(feedbackId, projectId);
  }

  function collaborationDisplayName(row, prefix) {
    return row[`${prefix}_display_name`] || row[`${prefix}_username`] || '已删除用户';
  }

  function mapCollaborationRequest(row, user) {
    const canManage = user.role === 'admin' || row.project_creator_id === user.id;
    const pending = row.status === 'pending';
    return {
      id: row.id,
      projectId: row.project_id,
      projectName: row.project_name,
      requestType: row.request_type,
      requestTypeLabel: COLLABORATION_REQUEST_LABELS[row.request_type] || '合作请求',
      role: row.role || '协作者',
      message: row.message || '',
      status: row.status,
      statusLabel: COLLABORATION_REQUEST_STATUS_LABELS[row.status] || row.status,
      requesterId: row.requester_id,
      requesterName: collaborationDisplayName(row, 'requester'),
      recipientId: row.recipient_id,
      recipientName: collaborationDisplayName(row, 'recipient'),
      canRespond: pending && (
        (row.request_type === 'application' && canManage) ||
        (row.request_type === 'invitation' && row.recipient_id === user.id)
      ),
      canWithdraw: pending && row.requester_id === user.id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      respondedAt: row.responded_at || '',
    };
  }

  function collaborationRequestSelect(whereClause) {
    return `
      SELECT r.*, p.name AS project_name, p.creator_id AS project_creator_id,
             ru.username AS requester_username,
             COALESCE(NULLIF(TRIM(rcp.display_name), ''), ru.username) AS requester_display_name,
             tu.username AS recipient_username,
             COALESCE(NULLIF(TRIM(tcp.display_name), ''), tu.username) AS recipient_display_name
      FROM project_collaboration_requests r
      JOIN projects p ON p.id = r.project_id
      JOIN users ru ON ru.id = r.requester_id AND ru.deleted_at IS NULL
      JOIN users tu ON tu.id = r.recipient_id AND tu.deleted_at IS NULL
      LEFT JOIN creator_profiles rcp ON rcp.user_id = ru.id
      LEFT JOIN creator_profiles tcp ON tcp.user_id = tu.id
      WHERE ${whereClause}
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,
               r.updated_at DESC, r.created_at DESC
    `;
  }

  function getProjectRecruitment(projectId) {
    const row = db
      .prepare(
        `SELECT is_open, pitch, roles, updated_at
         FROM project_recruitment
         WHERE project_id = ?`
      )
      .get(projectId);
    return {
      isOpen: row?.is_open === 1,
      pitch: row?.pitch || '',
      roles: normalizeRecruitmentRoles(row?.roles || '[]'),
      updatedAt: row?.updated_at || '',
    };
  }

  function getProjectTeam(project) {
    const members = [];
    if (project.creator_id) {
      members.push({
        userId: project.creator_id,
        displayName: project.creator_display_name || project.creator_name || '已删除用户',
        username: project.creator_name || '',
        role: '发起人',
        isOwner: true,
        joinedAt: project.created_at || '',
      });
    }
    const rows = db
      .prepare(
        `SELECT tm.user_id, tm.role, tm.joined_at, u.username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS display_name
         FROM project_team_members tm
         JOIN users u ON u.id = tm.user_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE tm.project_id = ?
         ORDER BY tm.joined_at ASC`
      )
      .all(project.id);
    for (const row of rows) {
      if (row.user_id === project.creator_id) continue;
      members.push({
        userId: row.user_id,
        displayName: row.display_name || row.username,
        username: row.username,
        role: row.role || '协作者',
        isOwner: false,
        joinedAt: row.joined_at,
      });
    }
    return members;
  }

  function canManageProject(project, user) {
    return user.role === 'admin' || project.creator_id === user.id;
  }

  function isProjectTeamMember(project, userId) {
    if (!project || !userId) return false;
    if (project.creator_id === userId) return true;
    return Boolean(
      db.prepare('SELECT 1 FROM project_team_members WHERE project_id = ? AND user_id = ?')
        .get(project.id, userId)
    );
  }

  function projectTaskSelect(whereClause) {
    return `
      SELECT t.*, p.name AS project_name, p.status AS project_status,
             p.creator_id AS project_creator_id,
             au.username AS assignee_username,
             COALESCE(NULLIF(TRIM(acp.display_name), ''), au.username) AS assignee_display_name,
             cu.username AS task_creator_username,
             COALESCE(NULLIF(TRIM(ccp.display_name), ''), cu.username) AS task_creator_display_name,
             link.paca_task_id, link.plan_date AS paca_plan_date
      FROM project_tasks t
      JOIN projects p ON p.id = t.project_id
      LEFT JOIN users au ON au.id = t.assignee_id AND au.deleted_at IS NULL
      LEFT JOIN creator_profiles acp ON acp.user_id = au.id
      LEFT JOIN users cu ON cu.id = t.created_by AND cu.deleted_at IS NULL
      LEFT JOIN creator_profiles ccp ON ccp.user_id = cu.id
      LEFT JOIN project_task_paca_links link
        ON link.project_task_id = t.id AND link.user_id = ?
      WHERE ${whereClause}
    `;
  }

  function mapProjectTask(row, user, isTeamMember) {
    const project = {
      id: row.project_id,
      creator_id: row.project_creator_id,
    };
    const canManage = canManageProject(project, user);
    const assignedToViewer = row.assignee_id === user.id;
    const open = row.status !== 'done';
    return {
      id: row.id,
      projectId: row.project_id,
      projectName: row.project_name,
      projectStatus: row.project_status,
      title: row.title,
      description: row.description || '',
      status: row.status,
      statusLabel: PROJECT_TASK_STATUS_LABELS[row.status] || row.status,
      assigneeId: row.assignee_id || '',
      assigneeName: row.assignee_display_name || row.assignee_username || '',
      createdBy: row.created_by || '',
      creatorName: row.task_creator_display_name || row.task_creator_username || '已删除用户',
      dueDate: row.due_date || '',
      completedAt: row.completed_at || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      pacaLink: row.paca_task_id ? {
        taskId: row.paca_task_id,
        date: row.paca_plan_date,
      } : null,
      canAssign: canManage,
      canClaim: Boolean(isTeamMember && open && !row.assignee_id),
      canEditDetails: Boolean(canManage || (isTeamMember && row.created_by === user.id)),
      canChangeStatus: Boolean(canManage || (isTeamMember && assignedToViewer)),
      canDelete: Boolean(canManage || (isTeamMember && row.created_by === user.id)),
      canAddToPaca: Boolean(isTeamMember && open && assignedToViewer && !row.paca_task_id),
    };
  }

  function getProjectTasks(project, user, teamMember) {
    return db
      .prepare(
        `${projectTaskSelect('t.project_id = ?')}
         ORDER BY CASE t.status WHEN 'in_progress' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END,
                  CASE WHEN t.due_date IS NULL OR t.due_date = '' THEN 1 ELSE 0 END,
                  t.due_date ASC, t.updated_at DESC
         LIMIT ${MAX_PROJECT_TASKS}`
      )
      .all(user.id, project.id)
      .map((row) => mapProjectTask(row, user, teamMember));
  }

  function getProjectTask(projectId, taskId, user) {
    const row = db
      .prepare(projectTaskSelect('t.project_id = ? AND t.id = ?'))
      .get(user.id, projectId, taskId);
    if (!row) return null;
    const project = {
      id: row.project_id,
      name: row.project_name,
      status: row.project_status,
      creator_id: row.project_creator_id,
    };
    return {
      row,
      project,
      isTeamMember: isProjectTeamMember(project, user.id),
    };
  }

  function projectOutlineSelect(whereClause) {
    return `
      SELECT outline.*, p.name AS project_name, p.status AS project_status,
             p.creator_id AS project_creator_id,
             creator.username AS creator_username,
             COALESCE(NULLIF(TRIM(profile.display_name), ''), creator.username)
               AS creator_display_name,
             task.title AS linked_task_title, task.status AS linked_task_status,
             discussion.content AS linked_discussion_content,
             consensus.status AS linked_discussion_status,
             consensus.outcome AS linked_discussion_outcome,
             (SELECT COUNT(*) FROM continuations continuation
              WHERE continuation.outline_node_id = outline.id) AS linked_continuation_count,
             (SELECT GROUP_CONCAT(continuation.seq, ',')
              FROM continuations continuation
              WHERE continuation.outline_node_id = outline.id) AS linked_continuation_seqs
      FROM project_outline_nodes outline
      JOIN projects p ON p.id = outline.project_id
      LEFT JOIN users creator
        ON creator.id = outline.created_by AND creator.deleted_at IS NULL
      LEFT JOIN creator_profiles profile ON profile.user_id = creator.id
      LEFT JOIN project_tasks task ON task.id = outline.linked_task_id
      LEFT JOIN project_discussions discussion ON discussion.id = outline.linked_discussion_id
      LEFT JOIN project_discussion_consensus consensus
        ON consensus.discussion_id = outline.linked_discussion_id
      WHERE ${whereClause}
    `;
  }

  function mapProjectOutlineNode(row, canManageOutline) {
    const status = PROJECT_OUTLINE_STATUSES.has(row.status) ? row.status : 'planned';
    const continuationSeqs = String(row.linked_continuation_seqs || '')
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0);
    return {
      id: row.id,
      projectId: row.project_id,
      title: row.title,
      description: row.description || '',
      status,
      statusLabel: PROJECT_OUTLINE_STATUS_LABELS[status],
      sortOrder: Number(row.sort_order || 0),
      linkedTask: row.linked_task_id ? {
        id: row.linked_task_id,
        title: row.linked_task_title || '创作任务',
        status: row.linked_task_status || '',
        statusLabel: PROJECT_TASK_STATUS_LABELS[row.linked_task_status] || '',
      } : null,
      linkedDiscussion: row.linked_discussion_id ? {
        id: row.linked_discussion_id,
        status: row.linked_discussion_status || '',
        outcome: row.linked_discussion_outcome || '',
        proposal: row.linked_discussion_content || '',
      } : null,
      linkedContinuationCount: Number(row.linked_continuation_count || 0),
      linkedContinuationSeqs: continuationSeqs,
      createdBy: row.created_by || '',
      creatorName: row.creator_display_name || row.creator_username || '已删除用户',
      canEdit: canManageOutline,
      canMove: canManageOutline,
      canDelete: canManageOutline && continuationSeqs.length === 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getProjectOutline(project, user, teamMember = null) {
    const isTeamMember = teamMember === null
      ? isProjectTeamMember(project, user.id)
      : teamMember;
    const canManageOutline = project.status === 'in_progress' &&
      (canManageProject(project, user) || isTeamMember);
    return db
      .prepare(
        `${projectOutlineSelect('outline.project_id = ?')}
         ORDER BY outline.sort_order ASC, outline.created_at ASC
         LIMIT ${MAX_PROJECT_OUTLINE_NODES}`
      )
      .all(project.id)
      .map((row) => mapProjectOutlineNode(row, canManageOutline));
  }

  function getProjectOutlineNode(projectId, outlineNodeId, user) {
    const row = db
      .prepare(projectOutlineSelect('outline.project_id = ? AND outline.id = ?'))
      .get(projectId, outlineNodeId);
    if (!row) return null;
    const project = {
      id: row.project_id,
      name: row.project_name,
      status: row.project_status,
      creator_id: row.project_creator_id,
    };
    const isTeamMember = isProjectTeamMember(project, user.id);
    const canManageOutline = project.status === 'in_progress' &&
      (canManageProject(project, user) || isTeamMember);
    return {
      row,
      project,
      isTeamMember,
      canManageOutline,
      node: mapProjectOutlineNode(row, canManageOutline),
    };
  }

  function validateProjectOutlineLinks(projectId, linkedTaskId, linkedDiscussionId) {
    if (linkedTaskId) {
      const task = db
        .prepare('SELECT id FROM project_tasks WHERE id = ? AND project_id = ?')
        .get(linkedTaskId, projectId);
      if (!task) return { ok: false, error: '关联的创作任务不存在' };
    }
    if (linkedDiscussionId) {
      const discussion = db
        .prepare(
          `SELECT discussion.id
           FROM project_discussions discussion
           JOIN project_discussion_consensus consensus
             ON consensus.discussion_id = discussion.id
            AND consensus.status = 'adopted'
           WHERE discussion.id = ? AND discussion.project_id = ?`
        )
        .get(linkedDiscussionId, projectId);
      if (!discussion) return { ok: false, error: '只能关联本项目已采纳的讨论结论' };
    }
    return { ok: true };
  }

  function validateWritableOutlineNode(projectId, outlineNodeId, completeOutlineNode) {
    if (!outlineNodeId) {
      return completeOutlineNode
        ? { ok: false, error: '请先选择要完成的大纲节点' }
        : { ok: true, node: null };
    }
    const node = db
      .prepare(
        `SELECT id, project_id, title, status
         FROM project_outline_nodes
         WHERE id = ? AND project_id = ?`
      )
      .get(outlineNodeId, projectId);
    if (!node) return { ok: false, error: '选择的大纲节点不存在' };
    if (node.status === 'drafted') {
      return { ok: false, error: '该大纲节点已经落稿，请选择待写或创作中的节点' };
    }
    return { ok: true, node };
  }

  function projectDiscussionSelect(whereClause) {
    return `
      SELECT d.id, d.project_id, d.author_id, d.category, d.content,
             d.created_at, d.updated_at,
             p.name AS project_name, p.status AS project_status,
             p.creator_id AS project_creator_id,
             au.username AS author_username,
             COALESCE(NULLIF(TRIM(acp.display_name), ''), au.username) AS author_display_name,
             COALESCE(dc.status, 'open') AS consensus_status,
             COALESCE(dc.outcome, '') AS consensus_outcome,
             dc.resolved_by, dc.resolved_at, dc.updated_at AS consensus_updated_at,
             dc.linked_task_id,
             ru.username AS resolver_username,
             COALESCE(NULLIF(TRIM(rcp.display_name), ''), ru.username) AS resolver_display_name,
             task.title AS linked_task_title, task.status AS linked_task_status,
             (SELECT COUNT(*) FROM project_discussion_supports support
              WHERE support.discussion_id = d.id) AS support_count,
             EXISTS(
               SELECT 1 FROM project_discussion_supports support
               WHERE support.discussion_id = d.id AND support.user_id = ?
             ) AS viewer_supported,
             (SELECT COUNT(*) FROM project_discussion_replies reply
              WHERE reply.discussion_id = d.id) AS reply_count
      FROM project_discussions d
      JOIN projects p ON p.id = d.project_id
      LEFT JOIN users au ON au.id = d.author_id AND au.deleted_at IS NULL
      LEFT JOIN creator_profiles acp ON acp.user_id = au.id
      LEFT JOIN project_discussion_consensus dc ON dc.discussion_id = d.id
      LEFT JOIN users ru ON ru.id = dc.resolved_by AND ru.deleted_at IS NULL
      LEFT JOIN creator_profiles rcp ON rcp.user_id = ru.id
      LEFT JOIN project_tasks task ON task.id = dc.linked_task_id
      WHERE ${whereClause}
    `;
  }

  function mapProjectDiscussion(row, user) {
    const status = PROJECT_DISCUSSION_STATUSES.has(row.consensus_status)
      ? row.consensus_status
      : 'open';
    const canManageConsensus = canManageProject({
      id: row.project_id,
      creator_id: row.project_creator_id,
    }, user);
    return {
      id: row.id,
      projectId: row.project_id,
      projectName: row.project_name,
      authorId: row.author_id || '',
      authorName: row.author_display_name || row.author_username || '已删除用户',
      category: row.category,
      categoryLabel: PROJECT_DISCUSSION_LABELS[row.category] || '讨论',
      content: row.content,
      status,
      statusLabel: PROJECT_DISCUSSION_STATUS_LABELS[status],
      outcome: row.consensus_outcome || '',
      resolvedBy: row.resolved_by || '',
      resolvedByName: row.resolver_display_name || row.resolver_username || '',
      resolvedAt: row.resolved_at || '',
      supportCount: Number(row.support_count || 0),
      replyCount: Number(row.reply_count || 0),
      isSupported: row.viewer_supported === 1,
      linkedTask: row.linked_task_id ? {
        id: row.linked_task_id,
        title: row.linked_task_title || '创作任务',
        status: row.linked_task_status || '',
        statusLabel: PROJECT_TASK_STATUS_LABELS[row.linked_task_status] || '',
      } : null,
      canSupport: Boolean(row.author_id && row.author_id !== user.id),
      canReply: status !== 'closed',
      canManageConsensus,
      canDelete: user.role === 'admin' || row.author_id === user.id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getProjectDiscussion(projectId, discussionId, user) {
    const row = db
      .prepare(projectDiscussionSelect('d.project_id = ? AND d.id = ?'))
      .get(user.id, projectId, discussionId);
    return row ? { row, discussion: mapProjectDiscussion(row, user) } : null;
  }

  function getProjectDiscussionReplies(discussionId, user) {
    return db
      .prepare(
        `SELECT reply.id, reply.discussion_id, reply.author_id, reply.content,
                reply.created_at, reply.updated_at,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM project_discussion_replies reply
         LEFT JOIN users u ON u.id = reply.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE reply.discussion_id = ?
         ORDER BY reply.created_at ASC, reply.rowid ASC
         LIMIT ${MAX_PROJECT_DISCUSSION_REPLIES}`
      )
      .all(discussionId)
      .map((row) => ({
        id: row.id,
        discussionId: row.discussion_id,
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
        content: row.content,
        canDelete: user.role === 'admin' || row.author_id === user.id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function getProjectDiscussions(projectId, user) {
    return db
      .prepare(
        `${projectDiscussionSelect('d.project_id = ?')}
         ORDER BY CASE COALESCE(dc.status, 'open')
                    WHEN 'open' THEN 0 WHEN 'adopted' THEN 1 ELSE 2 END,
                  d.updated_at DESC, d.created_at DESC
         LIMIT 100`
      )
      .all(user.id, projectId)
      .map((row) => mapProjectDiscussion(row, user));
  }

  function getAssignedProjectTasks(user) {
    return db
      .prepare(
        `${projectTaskSelect("t.assignee_id = ? AND t.status <> 'done'")}
         ORDER BY CASE t.status WHEN 'in_progress' THEN 0 ELSE 1 END,
                  CASE WHEN t.due_date IS NULL OR t.due_date = '' THEN 1 ELSE 0 END,
                  t.due_date ASC, t.updated_at DESC
         LIMIT 50`
      )
      .all(user.id, user.id)
      .map((row) => mapProjectTask(row, user, true));
  }

  function getProjectCollaborationRequests(project, user) {
    const canManage = user.role === 'admin' || project.creator_id === user.id;
    const where = canManage
      ? 'r.project_id = ?'
      : 'r.project_id = ? AND (r.requester_id = ? OR r.recipient_id = ?)';
    const params = canManage
      ? [project.id]
      : [project.id, user.id, user.id];
    return db
      .prepare(`${collaborationRequestSelect(where)} LIMIT 100`)
      .all(...params)
      .map((row) => mapCollaborationRequest(row, user));
  }

  function getCollaborationCenter(user) {
    const memberships = db
      .prepare(
        `SELECT p.id AS project_id, p.name AS project_name, p.status,
                '发起人' AS role, 1 AS is_owner, p.created_at AS joined_at
         FROM projects p
         WHERE p.creator_id = ?
         UNION ALL
         SELECT p.id, p.name, p.status, tm.role, 0, tm.joined_at
         FROM project_team_members tm
         JOIN projects p ON p.id = tm.project_id
         WHERE tm.user_id = ? AND p.creator_id <> ?
         ORDER BY joined_at DESC`
      )
      .all(user.id, user.id, user.id)
      .map((row) => ({
        projectId: row.project_id,
        projectName: row.project_name,
        projectStatus: row.status,
        role: row.role || '协作者',
        isOwner: row.is_owner === 1,
        joinedAt: row.joined_at,
      }));
    const requests = db
      .prepare(`${collaborationRequestSelect(
        'r.requester_id = ? OR r.recipient_id = ?'
      )} LIMIT 100`)
      .all(user.id, user.id)
      .map((row) => mapCollaborationRequest(row, user));
    const ownedProjects = db
      .prepare(
        `SELECT p.id, p.name, p.status,
                COALESCE(pr.is_open, 0) AS recruitment_open
         FROM projects p
         LEFT JOIN project_recruitment pr ON pr.project_id = p.id
         WHERE p.creator_id = ?
         ORDER BY p.updated_at DESC`
      )
      .all(user.id)
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        recruitmentOpen: row.recruitment_open === 1,
      }));
    return {
      assignedTasks: getAssignedProjectTasks(user),
      memberships,
      incomingRequests: requests.filter(
        (request) => request.recipientId === user.id && request.status === 'pending'
      ),
      outgoingRequests: requests.filter((request) => request.requesterId === user.id),
      history: requests.filter((request) => request.status !== 'pending').slice(0, 50),
      ownedProjects,
    };
  }

  function notifyUser(userId, senderId, content, metadata = {}) {
    if (!userId || !content) return;
    const kind = NOTIFICATION_KINDS.has(metadata.kind) ? metadata.kind : 'system';
    const action = NOTIFICATION_ACTIONS.has(metadata.action) ? metadata.action : '';
    db.prepare(
      `INSERT INTO messages
       (id, user_id, from_admin_id, content, kind, title, project_id, action, target_id,
        is_read, created_at, read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL)`
    ).run(
      uuidv4(),
      userId,
      senderId || null,
      String(content).slice(0, MAX_MESSAGE_LENGTH),
      kind,
      String(metadata.title || '').trim().slice(0, 120),
      metadata.projectId || null,
      action,
      String(metadata.targetId || '').trim().slice(0, 120),
      nowIso()
    );
  }

  function projectParticipantIds(projectId) {
    return db
      .prepare(
        `SELECT creator_id AS user_id
         FROM projects
         WHERE id = ? AND creator_id IS NOT NULL
         UNION
         SELECT user_id
         FROM project_team_members
         WHERE project_id = ?`
      )
      .all(projectId, projectId)
      .map((row) => row.user_id)
      .filter(Boolean);
  }

  function notifyProjectParticipants(projectId, senderId, content, metadata = {}, excluded = []) {
    const skipped = new Set([senderId, ...excluded].filter(Boolean));
    for (const userId of projectParticipantIds(projectId)) {
      if (skipped.has(userId)) continue;
      notifyUser(userId, senderId, content, { ...metadata, projectId });
    }
  }

  function notifyProjectSubscribers(projectId, senderId, content, metadata = {}, excluded = []) {
    const skipped = new Set([
      senderId,
      ...projectParticipantIds(projectId),
      ...excluded,
    ].filter(Boolean));
    const subscribers = db
      .prepare(
        `SELECT subscriber_id
         FROM project_subscriptions
         WHERE project_id = ?
         ORDER BY created_at ASC`
      )
      .all(projectId);
    for (const row of subscribers) {
      if (skipped.has(row.subscriber_id)) continue;
      notifyUser(row.subscriber_id, senderId, content, { ...metadata, projectId });
    }
  }

  function discussionAudienceIds(projectId, discussionId) {
    return db
      .prepare(
        `SELECT creator_id AS user_id
         FROM projects
         WHERE id = ? AND creator_id IS NOT NULL
         UNION
         SELECT user_id
         FROM project_team_members
         WHERE project_id = ?
         UNION
         SELECT author_id
         FROM project_discussions
         WHERE id = ? AND author_id IS NOT NULL
         UNION
         SELECT author_id
         FROM project_discussion_replies
         WHERE discussion_id = ? AND author_id IS NOT NULL`
      )
      .all(projectId, projectId, discussionId, discussionId)
      .map((row) => row.user_id)
      .filter(Boolean);
  }

  function notifyDiscussionAudience(
    projectId,
    discussionId,
    senderId,
    content,
    metadata = {}
  ) {
    for (const userId of discussionAudienceIds(projectId, discussionId)) {
      if (userId === senderId) continue;
      notifyUser(userId, senderId, content, { ...metadata, projectId });
    }
  }

  function mapMessage(row) {
    const kind = NOTIFICATION_KINDS.has(row.kind) ? row.kind : 'system';
    const action = NOTIFICATION_ACTIONS.has(row.action) ? row.action : '';
    const senderName = row.sender_display_name || row.sender_username ||
      (row.from_admin_id ? '已删除用户' : '系统');
    return {
      id: row.id,
      title: row.title || NOTIFICATION_KIND_LABELS[kind],
      content: row.content,
      kind,
      kindLabel: NOTIFICATION_KIND_LABELS[kind],
      projectId: row.project_id || '',
      projectName: row.project_name || '',
      action,
      actionLabel: NOTIFICATION_ACTION_LABELS[action] || '',
      targetId: row.target_id || '',
      isRead: row.is_read === 1,
      createdAt: row.created_at,
      readAt: row.read_at,
      senderName,
      fromAdminName: senderName,
    };
  }

  function getUserMessages(userId, { unreadOnly = false, limit = 200 } = {}) {
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 200));
    return db
      .prepare(
        `SELECT m.id, m.from_admin_id, m.content, m.kind, m.title, m.project_id,
                m.action, m.target_id, m.is_read, m.created_at, m.read_at,
                u.username AS sender_username,
                cp.display_name AS sender_display_name,
                p.name AS project_name
         FROM messages m
         LEFT JOIN users u ON u.id = m.from_admin_id
         LEFT JOIN creator_profiles cp ON cp.user_id = m.from_admin_id
         LEFT JOIN projects p ON p.id = m.project_id
         WHERE m.user_id = ? ${unreadOnly ? 'AND m.is_read = 0' : ''}
         ORDER BY m.created_at DESC
         LIMIT ${safeLimit}`
      )
      .all(userId)
      .map(mapMessage);
  }

  function writeAudit(adminId, action, targetType, targetId, details) {
    db.prepare(
      'INSERT INTO audit_logs (id, admin_id, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uuidv4(), adminId, action, targetType, targetId || null, details ? JSON.stringify(details) : null, nowIso());
  }

  function notifyUserByProject(projectId, adminId, content) {
    const row = db.prepare('SELECT creator_id FROM projects WHERE id = ?').get(projectId);
    if (!row || !row.creator_id) return;
    notifyUser(row.creator_id, adminId, content, {
      kind: 'project',
      title: '项目状态更新',
      projectId,
      action: 'project',
    });
  }

  function getOwnedWorldbook(worldbookId, userId) {
    return db
      .prepare(
        `SELECT w.id, w.owner_id, w.title, w.genre, w.tone, w.premise, w.core_conflict, w.world_rules,
                w.linked_project_id, w.created_at, w.updated_at, p.name AS linked_project_name,
                publication.worldbook_id IS NOT NULL AS is_public
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         LEFT JOIN worldbook_publications publication ON publication.worldbook_id = w.id
         WHERE w.id = ? AND w.owner_id = ?`
      )
      .get(worldbookId, userId);
  }

  function mapWorldbook(row) {
    return {
      id: row.id,
      title: row.title,
      genre: row.genre || '',
      tone: row.tone || '',
      premise: row.premise || '',
      coreConflict: row.core_conflict || '',
      worldRules: row.world_rules || '',
      linkedProjectId: row.linked_project_id || '',
      linkedProjectName: row.linked_project_name || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function getWorldbookEntries(worldbookId) {
    return db
      .prepare(
        `SELECT id, category, title, content, keywords, sort_order, created_at, updated_at
         FROM worldbook_entries
         WHERE worldbook_id = ?
         ORDER BY CASE category
           WHEN 'character' THEN 1
           WHEN 'location' THEN 2
           WHEN 'faction' THEN 3
           WHEN 'timeline' THEN 4
           WHEN 'rule' THEN 5
           ELSE 6 END,
           sort_order ASC, created_at ASC`
      )
      .all(worldbookId)
      .map(mapWorldEntry);
  }

  function getWorldbookRelations(worldbookId) {
    return db
      .prepare(
        `SELECT r.id, r.source_entry_id, r.target_entry_id, r.label, r.description, r.created_at, r.updated_at,
                s.title AS source_title, t.title AS target_title
         FROM worldbook_relations r
         JOIN worldbook_entries s ON s.id = r.source_entry_id
         JOIN worldbook_entries t ON t.id = r.target_entry_id
         WHERE r.worldbook_id = ?
         ORDER BY r.created_at ASC`
      )
      .all(worldbookId)
      .map((row) => ({
        id: row.id,
        sourceEntryId: row.source_entry_id,
        sourceTitle: row.source_title,
        targetEntryId: row.target_entry_id,
        targetTitle: row.target_title,
        label: row.label,
        description: row.description || '',
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function getContinuationReviews(project, user) {
    return db
      .prepare(
        `SELECT r.id, r.project_id, r.continuation_id, r.author_id, r.category,
                r.content, r.status, r.resolved_by, r.resolved_at,
                r.created_at, r.updated_at,
                c.seq AS continuation_seq, c.content AS continuation_content,
                c.author_id AS continuation_author_id,
                (SELECT GROUP_CONCAT(rr.revision_id)
                 FROM continuation_revision_reviews rr
                 WHERE rr.review_id = r.id) AS linked_revision_ids,
                au.username AS author_username,
                COALESCE(NULLIF(TRIM(acp.display_name), ''), au.username) AS author_display_name,
                tu.username AS target_author_username,
                COALESCE(NULLIF(TRIM(tcp.display_name), ''), tu.username) AS target_author_display_name,
                ru.username AS resolver_username,
                COALESCE(NULLIF(TRIM(rcp.display_name), ''), ru.username) AS resolver_display_name
         FROM continuation_reviews r
         JOIN continuations c
           ON c.id = r.continuation_id AND c.project_id = r.project_id
         LEFT JOIN users au ON au.id = r.author_id AND au.deleted_at IS NULL
         LEFT JOIN creator_profiles acp ON acp.user_id = au.id
         LEFT JOIN users tu ON tu.id = c.author_id AND tu.deleted_at IS NULL
         LEFT JOIN creator_profiles tcp ON tcp.user_id = tu.id
         LEFT JOIN users ru ON ru.id = r.resolved_by AND ru.deleted_at IS NULL
         LEFT JOIN creator_profiles rcp ON rcp.user_id = ru.id
         WHERE r.project_id = ?
         ORDER BY CASE r.status WHEN 'open' THEN 0 ELSE 1 END,
                  r.created_at DESC, r.rowid DESC
         LIMIT 200`
      )
      .all(project.id)
      .map((row) => {
        const status = row.status === 'resolved' ? 'resolved' : 'open';
        return {
          id: row.id,
          continuationId: row.continuation_id,
          continuationSeq: Number(row.continuation_seq || 0),
          targetAuthorId: row.continuation_author_id || '',
          targetAuthorName: row.target_author_display_name ||
            row.target_author_username ||
            '已删除用户',
          targetPreview: compactTextPreview(row.continuation_content, 160),
          authorId: row.author_id || '',
          authorName: row.author_display_name || row.author_username || '已删除用户',
          category: row.category,
          categoryLabel: CONTINUATION_REVIEW_LABELS[row.category] || '评审',
          content: row.content,
          status,
          statusLabel: status === 'resolved' ? '已解决' : '待处理',
          resolvedByName: row.resolver_display_name || row.resolver_username || '',
          canResolve: user.role === 'admin' ||
            project.creator_id === user.id ||
            row.continuation_author_id === user.id,
          canDelete: user.role === 'admin' || row.author_id === user.id,
          linkedRevisionIds: String(row.linked_revision_ids || '')
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean),
          resolvedAt: row.resolved_at || '',
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      });
  }

  function getContinuationReviewTargets(projectId) {
    return db
      .prepare(
        `SELECT c.id, c.seq, c.author_id, c.content,
                ${CONTINUATION_REVISION_STATS},
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE c.project_id = ?
         ORDER BY c.seq ASC`
      )
      .all(projectId)
      .map((row) => ({
        id: row.id,
        seq: Number(row.seq || 0),
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
        preview: compactTextPreview(row.content, 100),
        revisionCount: Number(row.revision_count || 0),
        revisedAt: row.revised_at || '',
      }));
  }

  function getContinuationRevisionContext(projectId, continuationId, user) {
    const continuation = db
      .prepare(
        `SELECT c.id, c.project_id, c.author_id, c.content, c.seq, c.created_at,
                p.name AS project_name, p.creator_id,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name,
                (SELECT COUNT(*) FROM continuation_revisions rv
                 WHERE rv.continuation_id = c.id) AS revision_count
         FROM continuations c
         JOIN projects p ON p.id = c.project_id
         LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE c.id = ? AND c.project_id = ?`
      )
      .get(continuationId, projectId);
    if (!continuation) return null;

    const revisionRows = db
      .prepare(
        `SELECT rv.id, rv.editor_id, rv.note, rv.created_at,
                LENGTH(rv.before_content) AS before_length,
                LENGTH(rv.after_content) AS after_length,
                SUBSTR(rv.before_content, 1, 180) AS before_preview,
                SUBSTR(rv.after_content, 1, 180) AS after_preview,
                u.username AS editor_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS editor_display_name
         FROM continuation_revisions rv
         LEFT JOIN users u ON u.id = rv.editor_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE rv.project_id = ? AND rv.continuation_id = ?
         ORDER BY rv.created_at DESC, rv.rowid DESC
         LIMIT ${MAX_CONTINUATION_REVISIONS}`
      )
      .all(projectId, continuationId);
    const linkedRows = db
      .prepare(
        `SELECT link.revision_id, r.id, r.category, r.content, r.author_id,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM continuation_revision_reviews link
         JOIN continuation_revisions rv ON rv.id = link.revision_id
         JOIN continuation_reviews r ON r.id = link.review_id
         LEFT JOIN users u ON u.id = r.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE rv.project_id = ? AND rv.continuation_id = ?
         ORDER BY link.linked_at ASC`
      )
      .all(projectId, continuationId);
    const linkedByRevision = new Map();
    for (const row of linkedRows) {
      if (!linkedByRevision.has(row.revision_id)) linkedByRevision.set(row.revision_id, []);
      linkedByRevision.get(row.revision_id).push({
        id: row.id,
        category: row.category,
        categoryLabel: CONTINUATION_REVIEW_LABELS[row.category] || '评审',
        content: row.content,
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
      });
    }
    const revisions = revisionRows.map((row) => ({
      id: row.id,
      editorId: row.editor_id || '',
      editorName: row.editor_display_name || row.editor_username || '已删除用户',
      note: row.note,
      beforeLength: Number(row.before_length || 0),
      afterLength: Number(row.after_length || 0),
      beforePreview: compactTextPreview(row.before_preview, 180),
      afterPreview: compactTextPreview(row.after_preview, 180),
      linkedReviews: linkedByRevision.get(row.id) || [],
      createdAt: row.created_at,
    }));
    const openReviews = db
      .prepare(
        `SELECT r.id, r.category, r.content, r.author_id, r.created_at,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM continuation_reviews r
         LEFT JOIN users u ON u.id = r.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE r.project_id = ? AND r.continuation_id = ? AND r.status = 'open'
         ORDER BY r.created_at ASC, r.rowid ASC
         LIMIT ${MAX_REVISION_LINKED_REVIEWS}`
      )
      .all(projectId, continuationId)
      .map((row) => ({
        id: row.id,
        category: row.category,
        categoryLabel: CONTINUATION_REVIEW_LABELS[row.category] || '评审',
        content: row.content,
        authorId: row.author_id || '',
        authorName: row.author_display_name || row.author_username || '已删除用户',
        createdAt: row.created_at,
      }));
    return {
      projectId: continuation.project_id,
      projectName: continuation.project_name,
      continuationId: continuation.id,
      continuationSeq: Number(continuation.seq || 0),
      authorId: continuation.author_id || '',
      authorName: continuation.author_display_name ||
        continuation.author_username ||
        '已删除用户',
      currentContent: continuation.content,
      revisionCount: Number(continuation.revision_count || 0),
      canEdit: user.role === 'admin' || continuation.author_id === user.id,
      createdAt: continuation.created_at,
      openReviews,
      revisions,
    };
  }

  function getProjectCollaboration(projectId, user) {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.collaboration_brief,
                p.created_at, u.username AS creator_name,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS creator_display_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE p.id = ?`
      )
      .get(projectId);
    if (!project) return null;

    const discussionStats = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN COALESCE(consensus.status, 'open') = 'open'
                    THEN 1 ELSE 0 END) AS open_count,
                SUM(CASE WHEN consensus.status = 'adopted'
                    THEN 1 ELSE 0 END) AS adopted_count
         FROM project_discussions discussion
         LEFT JOIN project_discussion_consensus consensus
           ON consensus.discussion_id = discussion.id
         WHERE discussion.project_id = ?`
      )
      .get(project.id);
    const discussions = getProjectDiscussions(project.id, user);
    const reviewCountRow = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_count
         FROM continuation_reviews
         WHERE project_id = ?`
      )
      .get(project.id);
    const reviews = getContinuationReviews(project, user);
    const reviewTargets = getContinuationReviewTargets(project.id);

    const worldbooks = db
      .prepare(
        `SELECT w.id, w.owner_id, w.title, w.genre, w.tone, w.premise, w.core_conflict,
                w.world_rules, w.linked_project_id, w.created_at, w.updated_at,
                p.name AS linked_project_name, u.username AS owner_name
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         LEFT JOIN users u ON u.id = w.owner_id
         WHERE w.linked_project_id = ?
         ORDER BY w.updated_at DESC`
      )
      .all(project.id)
      .map((row) => ({
        ...mapWorldbook(row),
        ownerName: row.owner_name || '已删除用户',
        canEdit: row.owner_id === user.id,
        entries: getWorldbookEntries(row.id),
        relations: getWorldbookRelations(row.id),
      }));

    const recruitment = getProjectRecruitment(project.id);
    const team = getProjectTeam(project);
    const requests = getProjectCollaborationRequests(project, user);
    const isTeamMember = team.some((member) => member.userId === user.id);
    const tasks = getProjectTasks(project, user, isTeamMember);
    const outline = getProjectOutline(project, user, isTeamMember);
    const pendingApplication = requests.find(
      (request) =>
        request.requestType === 'application' &&
        request.requesterId === user.id &&
        request.status === 'pending'
    ) || null;
    const canManageTeam = user.role === 'admin' || project.creator_id === user.id;
    const taskCounts = tasks.reduce(
      (counts, task) => {
        counts[task.status] += 1;
        return counts;
      },
      { todo: 0, in_progress: 0, done: 0 }
    );

    return {
      projectId: project.id,
      projectName: project.name,
      brief: String(project.collaboration_brief || ''),
      canEditBrief: canManageTeam,
      canManageTeam,
      discussionCount: Number(discussionStats.total || 0),
      openDiscussionCount: Number(discussionStats.open_count || 0),
      adoptedDiscussionCount: Number(discussionStats.adopted_count || 0),
      discussions,
      reviewCount: Number(reviewCountRow.total || 0),
      openReviewCount: Number(reviewCountRow.open_count || 0),
      reviews,
      reviewTargets,
      worldbooks,
      recruitment,
      team,
      tasks,
      taskCounts,
      outline,
      outlineCounts: outline.reduce(
        (counts, node) => {
          counts[node.status] += 1;
          return counts;
        },
        { planned: 0, writing: 0, drafted: 0 }
      ),
      requests,
      isTeamMember,
      canCreateTasks: project.status === 'in_progress' && (canManageTeam || isTeamMember),
      canManageOutline: project.status === 'in_progress' &&
        (canManageTeam || isTeamMember),
      pendingApplication,
      canApply: project.status === 'in_progress' &&
        recruitment.isOpen &&
        !canManageTeam &&
        !isTeamMember &&
        !pendingApplication &&
        team.length < MAX_PROJECT_TEAM_MEMBERS,
    };
  }

  function getProjectWritingContext(projectId, user) {
    const project = db
      .prepare(
        `SELECT p.id, p.name, p.status, p.creator_id, p.current_writer_id,
                p.collaboration_brief, p.created_at,
                u.username AS creator_name,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS creator_display_name
         FROM projects p
         LEFT JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         WHERE p.id = ?`
      )
      .get(projectId);
    if (!project) return null;

    const latest = db
      .prepare(
        `SELECT c.id, c.author_id, c.content, c.handoff_progress, c.handoff_threads,
                c.handoff_suggestion, c.outline_node_id,
                outline.title AS outline_node_title,
                outline.status AS outline_node_status,
                c.seq, c.created_at,
                u.username AS author_username,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_display_name
         FROM continuations c
         LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         LEFT JOIN project_outline_nodes outline ON outline.id = c.outline_node_id
         WHERE c.project_id = ?
         ORDER BY c.seq DESC
         LIMIT 1`
      )
      .get(project.id);
    const adoptedDiscussions = db
      .prepare(
        `SELECT d.id, d.category, d.content, consensus.outcome, consensus.resolved_at,
                consensus.linked_task_id, task.title AS linked_task_title,
                task.status AS linked_task_status
         FROM project_discussions d
         JOIN project_discussion_consensus consensus
           ON consensus.discussion_id = d.id AND consensus.status = 'adopted'
         LEFT JOIN project_tasks task ON task.id = consensus.linked_task_id
         WHERE d.project_id = ?
         ORDER BY consensus.resolved_at DESC, consensus.updated_at DESC
         LIMIT 8`
      )
      .all(project.id)
      .map((row) => ({
        id: row.id,
        category: row.category,
        categoryLabel: PROJECT_DISCUSSION_LABELS[row.category] || '讨论',
        proposal: row.content,
        outcome: row.outcome || '',
        linkedTask: row.linked_task_id ? {
          id: row.linked_task_id,
          title: row.linked_task_title || '创作任务',
          status: row.linked_task_status || '',
          statusLabel: PROJECT_TASK_STATUS_LABELS[row.linked_task_status] || '',
        } : null,
        resolvedAt: row.resolved_at || '',
      }));
    const isTeamMember = isProjectTeamMember(project, user.id);
    const activeTasks = getProjectTasks(project, user, isTeamMember)
      .filter((task) =>
        task.status !== 'done' &&
        (!task.assigneeId || task.assigneeId === user.id)
      )
      .slice(0, 8);
    const outline = getProjectOutline(project, user, isTeamMember);
    const activeOutlineNode = outline.find((node) => node.status === 'writing') ||
      outline.find((node) => node.status === 'planned') ||
      null;
    const openReviews = db
      .prepare(
        `SELECT review.id, review.category, review.content, review.created_at,
                continuation.id AS continuation_id, continuation.seq AS continuation_seq,
                author.username AS author_username,
                COALESCE(NULLIF(TRIM(profile.display_name), ''), author.username)
                  AS author_display_name
         FROM continuation_reviews review
         JOIN continuations continuation
           ON continuation.id = review.continuation_id
          AND continuation.project_id = review.project_id
         LEFT JOIN users author
           ON author.id = review.author_id AND author.deleted_at IS NULL
         LEFT JOIN creator_profiles profile ON profile.user_id = author.id
         WHERE review.project_id = ?
           AND continuation.author_id = ?
           AND review.status = 'open'
         ORDER BY review.created_at DESC
         LIMIT 8`
      )
      .all(project.id, user.id)
      .map((row) => ({
        id: row.id,
        continuationId: row.continuation_id,
        continuationSeq: Number(row.continuation_seq || 0),
        category: row.category,
        categoryLabel: CONTINUATION_REVIEW_LABELS[row.category] || '评审',
        content: row.content,
        authorName: row.author_display_name || row.author_username || '已删除用户',
        createdAt: row.created_at,
      }));
    const entryStatement = db.prepare(
      `SELECT id, category, title, content, keywords, sort_order, created_at, updated_at
       FROM worldbook_entries
       WHERE worldbook_id = ?
       ORDER BY CASE category
         WHEN 'character' THEN 1
         WHEN 'location' THEN 2
         WHEN 'faction' THEN 3
         WHEN 'timeline' THEN 4
         WHEN 'rule' THEN 5
         ELSE 6 END,
         sort_order ASC, created_at ASC
       LIMIT 12`
    );
    const worldbooks = db
      .prepare(
        `SELECT w.id, w.title, w.genre, w.tone, w.premise, w.core_conflict,
                w.world_rules, w.linked_project_id, w.created_at, w.updated_at,
                p.name AS linked_project_name,
                (SELECT COUNT(*) FROM worldbook_entries entry
                 WHERE entry.worldbook_id = w.id) AS entry_count
         FROM worldbooks w
         LEFT JOIN projects p ON p.id = w.linked_project_id
         WHERE w.linked_project_id = ?
         ORDER BY w.updated_at DESC
         LIMIT 4`
      )
      .all(project.id)
      .map((row) => ({
        ...mapWorldbook(row),
        entryCount: Number(row.entry_count || 0),
        entries: entryStatement.all(row.id).map((entry) => ({
          id: entry.id,
          category: entry.category,
          categoryLabel: WORLD_CATEGORY_LABELS[entry.category] || '设定',
          title: entry.title,
          contentPreview: compactTextPreview(entry.content, 240),
        })),
      }));
    const latestHandoff = latest ? {
      continuationId: latest.id,
      continuationSeq: Number(latest.seq || 0),
      authorId: latest.author_id || '',
      authorName: latest.author_display_name ||
        latest.author_username ||
        '已删除用户',
      contentPreview: compactTextPreview(latest.content, 240),
      handoff: mapContinuationHandoff(latest),
      outlineNode: latest.outline_node_id ? {
        id: latest.outline_node_id,
        title: latest.outline_node_title || '共同大纲节点',
        status: latest.outline_node_status || '',
        statusLabel: PROJECT_OUTLINE_STATUS_LABELS[latest.outline_node_status] || '',
      } : null,
      createdAt: latest.created_at,
    } : null;

    return {
      projectId: project.id,
      projectName: project.name,
      status: project.status,
      canWrite: project.status === 'in_progress' && project.current_writer_id === user.id,
      brief: String(project.collaboration_brief || ''),
      latestHandoff,
      adoptedDiscussions,
      activeTasks,
      outline,
      activeOutlineNode,
      openReviews,
      worldbooks,
      counts: {
        adoptedDiscussions: adoptedDiscussions.length,
        activeTasks: activeTasks.length,
        outlineOpen: outline.filter((node) => node.status !== 'drafted').length,
        openReviews: openReviews.length,
        worldbooks: worldbooks.length,
      },
    };
  }

  function buildWritingContextAIText(context) {
    const lines = [
      `小说：${context.projectName}`,
      `创作方向：${context.brief || '未填写'}`,
    ];
    if (context.latestHandoff) {
      const latest = context.latestHandoff;
      lines.push(
        `最近正文：第 ${latest.continuationSeq} 段，${latest.authorName}，${latest.contentPreview}`
      );
      if (hasHandoffContent(latest.handoff)) {
        lines.push(
          `上一棒推进：${latest.handoff.progress || '未填写'}`,
          `上一棒未解线索：${latest.handoff.openThreads || '未填写'}`,
          `上一棒建议：${latest.handoff.nextSuggestion || '未填写'}`
        );
      }
    }
    if (context.activeOutlineNode) {
      lines.push(
        `当前大纲节点：${context.activeOutlineNode.title}` +
        `${context.activeOutlineNode.description
          ? `；${context.activeOutlineNode.description}`
          : ''}`
      );
    }
    for (const node of context.outline.slice(0, 12)) {
      lines.push(
        `共同大纲${node.statusLabel}：${node.title}` +
        `${node.description ? `；${node.description}` : ''}`
      );
    }
    for (const discussion of context.adoptedDiscussions) {
      lines.push(
        `已采纳${discussion.categoryLabel}：${discussion.outcome || discussion.proposal}`
      );
    }
    for (const task of context.activeTasks) {
      lines.push(
        `待办任务：${task.title}${task.description ? `；${task.description}` : ''}`
      );
    }
    for (const review of context.openReviews) {
      lines.push(
        `本人第 ${review.continuationSeq} 段待处理${review.categoryLabel}：${review.content}`
      );
    }
    for (const worldbook of context.worldbooks) {
      lines.push(
        `世界书《${worldbook.title}》：${worldbook.premise || worldbook.coreConflict || '未填写总览'}`
      );
      for (const entry of worldbook.entries) {
        lines.push(`${entry.categoryLabel}“${entry.title}”：${entry.contentPreview}`);
      }
    }
    return lines.join('\n').slice(0, 14000);
  }

  function touchWorldbook(worldbookId) {
    db.prepare('UPDATE worldbooks SET updated_at = ? WHERE id = ?').run(nowIso(), worldbookId);
  }

  function validateLinkedProject(projectId, userId) {
    if (!projectId) return null;
    return db.prepare('SELECT id, name FROM projects WHERE id = ? AND creator_id = ?').get(projectId, userId) || null;
  }

  function getOwnedWorldEntry(entryId, worldbookId, userId) {
    return db
      .prepare(
        `SELECT e.*
         FROM worldbook_entries e
         JOIN worldbooks w ON w.id = e.worldbook_id
         WHERE e.id = ? AND e.worldbook_id = ? AND w.owner_id = ?`
      )
      .get(entryId, worldbookId, userId);
  }

  function getOwnedWorldRelation(relationId, worldbookId, userId) {
    return db
      .prepare(
        `SELECT r.*
         FROM worldbook_relations r
         JOIN worldbooks w ON w.id = r.worldbook_id
         WHERE r.id = ? AND r.worldbook_id = ? AND w.owner_id = ?`
      )
      .get(relationId, worldbookId, userId);
  }

  function buildWorldbookAIContext(worldbook, entries, relations) {
    const chunks = [
      `世界书：${worldbook.title}`,
      `类型：${worldbook.genre || '未填写'}`,
      `气质：${worldbook.tone || '未填写'}`,
      `前提：${worldbook.premise || '未填写'}`,
      `核心冲突：${worldbook.core_conflict || '未填写'}`,
      `规则：${worldbook.world_rules || '未填写'}`,
    ];
    for (const entry of entries.slice(0, 120)) {
      chunks.push(`[${WORLD_CATEGORY_LABELS[entry.category] || entry.category}] ${entry.title}：${entry.content}`);
    }
    for (const relation of relations.slice(0, 200)) {
      chunks.push(`[关系] ${relation.sourceTitle} —${relation.label}→ ${relation.targetTitle}：${relation.description}`);
    }
    return chunks.join('\n').slice(0, 14000);
  }

  function getOwnedPacaDay(date, userId) {
    return db
      .prepare(
        `SELECT *
         FROM paca_days
         WHERE plan_date = ? AND owner_id = ?`
      )
      .get(date, userId);
  }

  function ensurePacaDay(date, userId) {
    const existing = getOwnedPacaDay(date, userId);
    if (existing) return existing;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT OR IGNORE INTO paca_days
       (id, owner_id, plan_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, userId, date, t, t);
    return getOwnedPacaDay(date, userId);
  }

  function getPacaTasks(dayId) {
    if (!dayId) return [];
    return db
      .prepare(
        `SELECT t.*,
                COALESCE((
                  SELECT SUM(s.duration_seconds)
                  FROM paca_action_sessions s
                  WHERE s.task_id = t.id AND s.ended_at IS NOT NULL
                ), 0) AS elapsed_seconds,
                (
                  SELECT COUNT(*)
                  FROM paca_action_sessions s
                  WHERE s.task_id = t.id AND s.ended_at IS NOT NULL
                ) AS action_session_count,
                (
                  SELECT s.id
                  FROM paca_action_sessions s
                  WHERE s.task_id = t.id AND s.ended_at IS NULL
                  LIMIT 1
                ) AS active_session_id,
                (
                  SELECT s.started_at
                  FROM paca_action_sessions s
                  WHERE s.task_id = t.id AND s.ended_at IS NULL
                  LIMIT 1
                ) AS active_started_at,
                link.project_task_id AS source_project_task_id,
                pt.project_id AS source_project_id,
                p.name AS source_project_name,
                pt.status AS source_project_task_status
         FROM paca_tasks t
         LEFT JOIN project_task_paca_links link ON link.paca_task_id = t.id
         LEFT JOIN project_tasks pt ON pt.id = link.project_task_id
         LEFT JOIN projects p ON p.id = pt.project_id
         WHERE t.day_id = ?
         ORDER BY t.sort_order ASC, t.created_at ASC`
      )
      .all(dayId)
      .map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description || '',
        plannedScore: Number(row.planned_score || 0),
        actualScore: row.actual_score === null ? null : Number(row.actual_score),
        completedAt: row.completed_at || '',
        evaluation: row.evaluation || '',
        reflection: row.reflection || '',
        improvement: row.improvement || '',
        sortOrder: Number(row.sort_order || 0),
        elapsedSeconds: Number(row.elapsed_seconds || 0),
        actionSessionCount: Number(row.action_session_count || 0),
        activeSessionId: row.active_session_id || '',
        activeStartedAt: row.active_started_at || '',
        sourceProjectTask: row.source_project_task_id ? {
          id: row.source_project_task_id,
          projectId: row.source_project_id,
          projectName: row.source_project_name,
          status: row.source_project_task_status,
          statusLabel: PROJECT_TASK_STATUS_LABELS[row.source_project_task_status] ||
            row.source_project_task_status,
        } : null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
  }

  function pacaReadiness(day, tasks) {
    const plannedScore = tasks.reduce((sum, task) => sum + task.plannedScore, 0);
    const hasActiveTimer = tasks.some((task) => task.activeSessionId);
    const plan = tasks.length > 0 && plannedScore === 100;
    const action = plan && !hasActiveTimer && tasks.every((task) =>
      task.actualScore !== null && task.actionSessionCount > 0
    );
    const check = tasks.length > 0 && tasks.every((task) =>
      task.evaluation.trim() && task.reflection.trim() && task.improvement.trim()
    );
    const award = Boolean(
      day &&
      String(day.reward_60 || '').trim() &&
      String(day.reward_80 || '').trim() &&
      String(day.reward_100 || '').trim()
    );
    return {
      plan,
      action,
      check,
      award,
      complete: plan && action && check && award,
    };
  }

  function buildPacaDayPayload(day, date) {
    const tasks = getPacaTasks(day?.id);
    const plannedScore = tasks.reduce((sum, task) => sum + task.plannedScore, 0);
    const actualScore = tasks.reduce((sum, task) => sum + (task.actualScore === null ? 0 : task.actualScore), 0);
    const elapsedSeconds = tasks.reduce((sum, task) => sum + task.elapsedSeconds, 0);
    const readiness = pacaReadiness(day, tasks);
    const activeTask = tasks.find((task) => task.activeSessionId) || null;
    const isFuture = date > beijingDateKey();
    return {
      id: day?.id || '',
      date,
      isFuture,
      tasks,
      totals: {
        plannedScore,
        actualScore,
        elapsedSeconds,
        taskCount: tasks.length,
        scoredTaskCount: tasks.filter((task) => task.actualScore !== null).length,
        checkedTaskCount: tasks.filter((task) =>
          task.evaluation.trim() && task.reflection.trim() && task.improvement.trim()
        ).length,
      },
      readiness,
      activeTimer: activeTask ? {
        sessionId: activeTask.activeSessionId,
        taskId: activeTask.id,
        taskTitle: activeTask.title,
        startedAt: activeTask.activeStartedAt,
        elapsedSeconds: activeTask.elapsedSeconds,
      } : null,
      awards: PACA_REWARD_THRESHOLDS.map((threshold) => ({
        threshold,
        description: String(day?.[`reward_${threshold}`] || ''),
        unlocked: actualScore >= threshold,
        claimedAt: String(day?.[`claimed_${threshold}_at`] || ''),
      })),
      report: String(day?.daily_report || ''),
      reportGeneratedAt: String(day?.report_generated_at || ''),
      canGenerateReport: readiness.complete && !isFuture,
      createdAt: String(day?.created_at || ''),
      updatedAt: String(day?.updated_at || ''),
    };
  }

  function getCreatorWorkspace(user) {
    const date = beijingDateKey();
    const openingDraft = getWritingDraft(user.id, 'opening');
    const activeWriting = db
      .prepare(
        `SELECT p.id AS project_id, p.name AS project_name, p.updated_at AS project_updated_at,
                d.content AS draft_content, d.updated_at AS draft_updated_at,
                COUNT(c.id) AS continuation_count,
                COALESCE(SUM(LENGTH(c.content)), 0) AS character_count
         FROM projects p
         LEFT JOIN writing_drafts d
           ON d.owner_id = ?
          AND d.draft_type = 'continuation'
          AND d.project_id = p.id
         LEFT JOIN continuations c ON c.project_id = p.id
         WHERE p.current_writer_id = ? AND p.status = 'in_progress'
         GROUP BY p.id, d.id
         ORDER BY COALESCE(d.updated_at, p.updated_at) DESC`
      )
      .all(user.id, user.id)
      .map((row) => ({
        projectId: row.project_id,
        projectName: row.project_name,
        projectUpdatedAt: row.project_updated_at,
        continuationCount: Number(row.continuation_count || 0),
        characterCount: Number(row.character_count || 0),
        draftCharacterCount: String(row.draft_content || '').length,
        draftPreview: compactTextPreview(row.draft_content),
        draftUpdatedAt: row.draft_updated_at || '',
        draftUpdatedAtEpochMs: beijingEpochMs(row.draft_updated_at),
      }));
    const assignedTasks = getAssignedProjectTasks(user);
    const pacaDay = buildPacaDayPayload(getOwnedPacaDay(date, user.id), date);
    const unreadCount = Number(
      db.prepare(
        'SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND is_read = 0'
      ).get(user.id).c || 0
    );
    const unreadMessages = getUserMessages(user.id, { unreadOnly: true, limit: 3 });

    return {
      date,
      generatedAt: nowIso(),
      openingDraft: openingDraft ? {
        title: openingDraft.title || '',
        openingMode: openingDraft.opening_mode || 'manual',
        characterCount: String(openingDraft.content || '').length,
        preview: compactTextPreview(openingDraft.content),
        updatedAt: openingDraft.updated_at,
        updatedAtEpochMs: beijingEpochMs(openingDraft.updated_at),
      } : null,
      activeWriting,
      assignedTaskCount: assignedTasks.length,
      assignedTasks: assignedTasks.slice(0, 5),
      todayPaca: {
        date,
        totals: pacaDay.totals,
        readiness: pacaDay.readiness,
        activeTimer: pacaDay.activeTimer,
        tasks: pacaDay.tasks.slice(0, 5).map((task) => ({
          id: task.id,
          title: task.title,
          plannedScore: task.plannedScore,
          actualScore: task.actualScore,
          elapsedSeconds: task.elapsedSeconds,
          activeSessionId: task.activeSessionId,
          sourceProjectTask: task.sourceProjectTask,
        })),
      },
      unreadCount,
      unreadMessages,
    };
  }

  function getFlowSummary(user) {
    const date = beijingDateKey();
    const workspace = getCreatorWorkspace(user);
    const collaboration = getCollaborationCenter(user);
    const pacaDay = buildPacaDayPayload(getOwnedPacaDay(date, user.id), date);
    const worldbooks = db
      .prepare(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN linked_project_id IS NOT NULL THEN 1 ELSE 0 END), 0) AS linked
         FROM worldbooks
         WHERE owner_id = ?`
      )
      .get(user.id);
    const projectStats = collaboration.memberships.slice(0, 20).map((project) => {
      const worldbookCount = db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM worldbooks
           WHERE owner_id = ? AND linked_project_id = ?`
        )
        .get(user.id, project.projectId).c;
      const openTaskCount = db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM project_tasks
           WHERE project_id = ? AND status <> 'done'`
        )
        .get(project.projectId).c;
      const pacaTaskCount = db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM project_task_paca_links link
           JOIN project_tasks task ON task.id = link.project_task_id
           WHERE link.user_id = ? AND link.plan_date = ? AND task.project_id = ?`
        )
        .get(user.id, date, project.projectId).c;
      return {
        id: project.projectId,
        name: project.projectName,
        role: project.role,
        status: project.projectStatus,
        worldbookCount: Number(worldbookCount || 0),
        openTaskCount: Number(openTaskCount || 0),
        pacaTaskCount: Number(pacaTaskCount || 0),
      };
    });
    const focusId = workspace.activeWriting[0]?.projectId ||
      workspace.assignedTasks[0]?.projectId ||
      pacaDay.tasks.find((task) => task.sourceProjectTask)?.sourceProjectTask?.projectId ||
      projectStats[0]?.id || '';
    const focusProject = projectStats.find((project) => project.id === focusId) || null;

    return {
      date,
      next: worldbooks.total === 0
        ? 'worldbook'
        : focusProject?.openTaskCount > 0 && pacaDay.totals.taskCount === 0
          ? 'paca'
          : focusProject
            ? 'novel'
            : 'paca',
      steps: [
        {
          id: 'worldbook',
          phase: '设定',
          label: '世界书',
          detail: `${Number(worldbooks.total || 0)} 本 · ${Number(worldbooks.linked || 0)} 本已关联`,
          count: Number(worldbooks.total || 0),
        },
        {
          id: 'novel',
          phase: '创作',
          label: '流浪小说',
          detail: `${projectStats.length} 部参与中的作品`,
          count: projectStats.length,
        },
        {
          id: 'paca',
          phase: '行动',
          label: 'PACA',
          detail: `${pacaDay.totals.actualScore} / ${pacaDay.totals.plannedScore} 分 · ${pacaDay.totals.taskCount} 项`,
          count: pacaDay.totals.taskCount,
        },
      ],
      focusProject,
      projects: projectStats,
    };
  }

  function getOwnedPacaTask(taskId, date, userId) {
    return db
      .prepare(
        `SELECT t.*, d.plan_date, d.owner_id
         FROM paca_tasks t
         JOIN paca_days d ON d.id = t.day_id
         WHERE t.id = ? AND d.plan_date = ? AND d.owner_id = ?`
      )
      .get(taskId, date, userId);
  }

  function invalidatePacaReport(dayId) {
    db.prepare(
      `UPDATE paca_days
       SET daily_report = NULL, report_generated_at = NULL, updated_at = ?
       WHERE id = ?`
    ).run(nowIso(), dayId);
  }

  function getUserActivePacaTimer(userId) {
    return db
      .prepare(
        `SELECT s.id, s.started_at, t.id AS task_id, t.title AS task_title, d.plan_date
         FROM paca_action_sessions s
         JOIN paca_tasks t ON t.id = s.task_id
         JOIN paca_days d ON d.id = t.day_id
         WHERE d.owner_id = ? AND s.ended_at IS NULL
         ORDER BY s.started_at DESC
         LIMIT 1`
      )
      .get(userId);
  }

  function buildPacaReportContext(payload) {
    const lines = payload.tasks.flatMap((task, index) => [
      `任务 ${index + 1}：${task.title}`,
      `计划分值：${task.plannedScore}；实际得分：${task.actualScore === null ? '未评分' : task.actualScore}；累计用时：${task.elapsedSeconds} 秒`,
      task.description ? `任务说明：${task.description}` : '',
      `完成评估：${task.evaluation || '未填写'}`,
      `问题反思：${task.reflection || '未填写'}`,
      `改进计划：${task.improvement || '未填写'}`,
    ].filter(Boolean));
    lines.push('奖励设置：');
    for (const award of payload.awards) {
      lines.push(
        `${award.threshold} 分档：${award.description || '未设置'}；${award.unlocked ? '已解锁' : '未解锁'}；${award.claimedAt ? '已领取' : '未领取'}`
      );
    }
    return lines.join('\n').slice(0, 14000);
  }

  const claimProjectTx = db.transaction((projectId, userId) => {
    const project = db.prepare('SELECT id, status, current_writer_id FROM projects WHERE id = ?').get(projectId);
    if (!project) return { ok: false, code: 404, error: '项目不存在' };
    if (project.status === 'completed') return { ok: false, code: 409, error: '项目已完成，不可续写' };
    if (project.current_writer_id && project.current_writer_id !== userId) {
      return { ok: false, code: 409, error: '当前已有其他用户持有续写权' };
    }

    db.prepare(
      `UPDATE projects
       SET current_writer_id = ?, lock_version = lock_version + 1, updated_at = ?
       WHERE id = ? AND (current_writer_id IS NULL OR current_writer_id = ?)`
    ).run(userId, nowIso(), projectId, userId);

    return { ok: true };
  });

  const continueProjectTx = db.transaction((
    projectId,
    userId,
    content,
    handoff,
    outlineNodeId,
    completeOutlineNode
  ) => {
    const project = db.prepare('SELECT id, status, current_writer_id FROM projects WHERE id = ?').get(projectId);
    if (!project) return { ok: false, code: 404, error: '项目不存在' };
    if (project.status === 'completed') return { ok: false, code: 409, error: '项目已完成，不可续写' };
    if (project.current_writer_id !== userId) return { ok: false, code: 409, error: '你未持有续写权' };

    const safe = String(content || '').trim();
    if (safe) {
      const outlineValidation = validateWritableOutlineNode(
        projectId,
        outlineNodeId,
        completeOutlineNode
      );
      if (!outlineValidation.ok) {
        return { ok: false, code: 400, error: outlineValidation.error };
      }
      const safeHandoff = normalizeHandoff(handoff);
      const nextSeqRow = db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS nextSeq FROM continuations WHERE project_id = ?').get(projectId);
      db.prepare(
        `INSERT INTO continuations
         (id, project_id, author_id, content, handoff_progress, handoff_threads,
          handoff_suggestion, outline_node_id, seq, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uuidv4(),
        projectId,
        userId,
        safe,
        safeHandoff.progress,
        safeHandoff.openThreads,
        safeHandoff.nextSuggestion,
        outlineValidation.node?.id || null,
        nextSeqRow.nextSeq,
        nowIso()
      );
      if (outlineValidation.node) {
        db.prepare(
          `UPDATE project_outline_nodes
           SET status = ?, updated_at = ?
           WHERE id = ? AND project_id = ?`
        ).run(
          completeOutlineNode ? 'drafted' : 'writing',
          nowIso(),
          outlineValidation.node.id,
          projectId
        );
      }
      deleteWritingDraft(userId, 'continuation', projectId);
    }

    db.prepare('UPDATE projects SET current_writer_id = NULL, lock_version = lock_version + 1, updated_at = ? WHERE id = ?').run(nowIso(), projectId);
    return {
      ok: true,
      added: Boolean(safe),
      outlineNodeId: safe && outlineNodeId ? outlineNodeId : '',
      completedOutlineNode: Boolean(safe && outlineNodeId && completeOutlineNode),
    };
  });

  const reviseContinuationTx = db.transaction(({
    projectId,
    continuationId,
    editor,
    content,
    note,
    baseRevisionCount,
    reviewIds,
  }) => {
    const continuation = db
      .prepare(
        `SELECT c.id, c.project_id, c.author_id, c.content, c.seq,
                p.name AS project_name
         FROM continuations c
         JOIN projects p ON p.id = c.project_id
         WHERE c.id = ? AND c.project_id = ?`
      )
      .get(continuationId, projectId);
    if (!continuation) return { ok: false, code: 404, error: '正文段落不存在' };
    if (editor.role !== 'admin' && continuation.author_id !== editor.id) {
      return { ok: false, code: 403, error: '只能修订自己创作的段落' };
    }
    const currentRevisionCount = Number(
      db.prepare(
        'SELECT COUNT(*) AS count FROM continuation_revisions WHERE continuation_id = ?'
      ).get(continuation.id).count || 0
    );
    if (currentRevisionCount !== baseRevisionCount) {
      return {
        ok: false,
        code: 409,
        error: '该段落已在其他设备完成修订，请刷新后重新编辑',
      };
    }
    if (currentRevisionCount >= MAX_CONTINUATION_REVISIONS) {
      return {
        ok: false,
        code: 409,
        error: `每段正文最多保留 ${MAX_CONTINUATION_REVISIONS} 次修订`,
      };
    }
    if (continuation.content === content) {
      return { ok: false, code: 409, error: '正文内容没有发生变化' };
    }

    let reviews = [];
    if (reviewIds.length) {
      const placeholders = reviewIds.map(() => '?').join(', ');
      reviews = db
        .prepare(
          `SELECT id, author_id, status, category, content
           FROM continuation_reviews
           WHERE project_id = ? AND continuation_id = ?
             AND id IN (${placeholders})`
        )
        .all(projectId, continuation.id, ...reviewIds);
      if (reviews.length !== reviewIds.length) {
        return { ok: false, code: 400, error: '关联评审中包含无效项目' };
      }
    }

    const revisionId = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO continuation_revisions
       (id, project_id, continuation_id, editor_id, before_content, after_content, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      revisionId,
      projectId,
      continuation.id,
      editor.id,
      continuation.content,
      content,
      note,
      t
    );
    const insertLink = db.prepare(
      `INSERT INTO continuation_revision_reviews (revision_id, review_id, linked_at)
       VALUES (?, ?, ?)`
    );
    for (const review of reviews) {
      insertLink.run(revisionId, review.id, t);
    }
    const resolvedReviewIds = reviews
      .filter((review) => review.status === 'open')
      .map((review) => review.id);
    if (resolvedReviewIds.length) {
      const placeholders = resolvedReviewIds.map(() => '?').join(', ');
      db.prepare(
        `UPDATE continuation_reviews
         SET status = 'resolved', resolved_by = ?, resolved_at = ?, updated_at = ?
         WHERE id IN (${placeholders}) AND status = 'open'`
      ).run(editor.id, t, t, ...resolvedReviewIds);
    }
    db.prepare('UPDATE continuations SET content = ? WHERE id = ?')
      .run(content, continuation.id);
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(t, projectId);
    return {
      ok: true,
      revisionId,
      revisionCount: currentRevisionCount + 1,
      resolvedReviewCount: resolvedReviewIds.length,
      continuation,
      reviews,
      createdAt: t,
    };
  });

  app.use('/wf/api', attachUser);


  const routeContext = {
    db,
    provider,
    resolvedSiteRoot,
    authLimiter,
    aiLimiter,
    assistantLimiter,
    communityWriteLimiter,
    assistantInFlight,
    deleteSession,
    assistantCacheKey,
    getCachedAssistantAnswer,
    cacheAssistantAnswer,
    cookieSameSite,
    cookieSecure,
    cookieDomain,
    requireAuth,
    requireAdmin,
    mapWritingDraft,
    getWritingDraft,
    saveWritingDraft,
    deleteWritingDraft,
    mapCreatorProfile,
    getCreatorProfile,
    getCreatorProjects,
    getCreatorActivities,
    listCreators,
    listRecruitments,
    listProjectSubscriptions,
    getProjectFeedback,
    getProjectFeedbackContext,
    collaborationDisplayName,
    mapCollaborationRequest,
    collaborationRequestSelect,
    getProjectRecruitment,
    getProjectTeam,
    canManageProject,
    isProjectTeamMember,
    projectTaskSelect,
    mapProjectTask,
    getProjectTasks,
    getProjectTask,
    projectOutlineSelect,
    mapProjectOutlineNode,
    getProjectOutline,
    getProjectOutlineNode,
    validateProjectOutlineLinks,
    validateWritableOutlineNode,
    projectDiscussionSelect,
    mapProjectDiscussion,
    getProjectDiscussion,
    getProjectDiscussionReplies,
    getProjectDiscussions,
    getAssignedProjectTasks,
    getProjectCollaborationRequests,
    getCollaborationCenter,
    notifyUser,
    projectParticipantIds,
    notifyProjectParticipants,
    notifyProjectSubscribers,
    discussionAudienceIds,
    notifyDiscussionAudience,
    mapMessage,
    getUserMessages,
    writeAudit,
    notifyUserByProject,
    getOwnedWorldbook,
    mapWorldbook,
    getWorldbookEntries,
    getWorldbookRelations,
    getContinuationReviews,
    getContinuationReviewTargets,
    getContinuationRevisionContext,
    getProjectCollaboration,
    getProjectWritingContext,
    buildWritingContextAIText,
    touchWorldbook,
    validateLinkedProject,
    getOwnedWorldEntry,
    getOwnedWorldRelation,
    buildWorldbookAIContext,
    getOwnedPacaDay,
    ensurePacaDay,
    getPacaTasks,
    pacaReadiness,
    buildPacaDayPayload,
    getCreatorWorkspace,
    getFlowSummary,
    getOwnedPacaTask,
    invalidatePacaReport,
    getUserActivePacaTimer,
    buildPacaReportContext,
    claimProjectTx,
    continueProjectTx,
    reviseContinuationTx,
  };

  registerAuthAssistantRoutes(app, routeContext);
  registerCommunityRoutes(app, routeContext);
  registerWorldbookRoutes(app, routeContext);
  registerPacaRoutes(app, routeContext);
  registerProjectsCollaborationRoutes(app, routeContext);
  registerWritingAdminRoutes(app, routeContext);

  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    const status = Number(err?.statusCode || err?.status) || 500;
    if (status >= 400 && status < 500) {
      return res.status(status).json({ error: err.message || '请求格式错误' });
    }
    console.error('[WF APP] unhandled route error:', err);
    return res.status(500).json({ error: '服务暂时不可用，请稍后重试' });
  });

  return app;
}

module.exports = { createApp };
