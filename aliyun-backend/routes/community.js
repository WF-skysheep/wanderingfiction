const {
  MAX_CREATOR_DISPLAY_NAME_LENGTH,
  MAX_CREATOR_BIO_LENGTH,
  MAX_CREATOR_SPECIALTIES,
  MAX_CREATOR_SPECIALTY_LENGTH,
  CREATOR_COLLABORATION_STATUSES,
  WRITING_AWARD_MAP,
  nowIso,
  parseInteger,
  fail,
  checkMaxLength,
  normalizeCreatorSpecialties,
  getWritingAwardMeta,
  compactTextPreview,
} = require('../wf-shared');

const PLAZA_OPEN_PROJECT_LIMIT = 12;
const PLAZA_RECENT_RELAY_LIMIT = 24;
const PLAZA_ENDING_SNIPPET_LENGTH = 90;
const PLAZA_EXCERPT_LENGTH = 120;
const CO_WRITTEN_PROJECT_LIMIT = 12;

// 已佩戴称号：必须同时满足「创作者名片里设置了称号」且「该称号确实已解锁」
const EQUIPPED_AWARD_SQL = (profileAlias, userExpr) => `
  CASE
    WHEN COALESCE(${profileAlias}.equipped_award_key, '') <> ''
      AND EXISTS(
        SELECT 1 FROM creator_writing_awards a
        WHERE a.user_id = ${userExpr} AND a.award_key = ${profileAlias}.equipped_award_key
      )
    THEN ${profileAlias}.equipped_award_key
    ELSE ''
  END`;

function awardBadge(awardKey) {
  const meta = getWritingAwardMeta(awardKey);
  if (!meta) return null;
  return {
    key: meta.key,
    track: meta.track,
    threshold: meta.threshold,
    unit: meta.unit,
    title: meta.title,
    tier: meta.tier,
    description: meta.description,
  };
}

// 最后一段正文的结尾引子：让读者一眼看到故事钩子
function endingSnippet(content) {
  const text = compactTextPreview(content, 4000);
  if (text.length <= PLAZA_ENDING_SNIPPET_LENGTH) return text;
  return `…${text.slice(-PLAZA_ENDING_SNIPPET_LENGTH)}`;
}

function registerCommunityRoutes(app, ctx) {
  const {
    db,
    requireAuth,
    communityWriteLimiter,
    getCreatorProfile,
    getCreatorProjects,
    getCreatorActivities,
    listCreators,
    listRecruitments,
    listProjectSubscriptions,
    getCollaborationCenter,
    syncUserWritingAwards,
    getUserWritingAwardsPayload,
    getCreatorPerkFields,
    getEmailPreferences,
    updateEmailPreferences,
    unsubscribeByToken,
  } = ctx;

  app.get('/wf/api/writing-awards/me', requireAuth, (req, res) => {
    res.json(getUserWritingAwardsPayload(req.user.id));
  });

  app.post('/wf/api/writing-awards/equip', requireAuth, communityWriteLimiter, (req, res) => {
    const awardKey = String(req.body?.awardKey || '').trim();
    if (awardKey) {
      if (!WRITING_AWARD_MAP.has(awardKey)) {
        return fail(res, 400, '未知的写作称号');
      }
      // Ensure latest metrics are synced once before verifying unlock eligibility.
      syncUserWritingAwards(req.user.id, { notify: false });
      const owned = db
        .prepare('SELECT 1 FROM creator_writing_awards WHERE user_id = ? AND award_key = ?')
        .get(req.user.id, awardKey);
      if (!owned) {
        return fail(res, 403, '尚未解锁该写作称号，达成里程碑后即可佩戴');
      }
    }
    const t = nowIso();
    db.prepare(
      `INSERT INTO creator_profiles (user_id, equipped_award_key, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         equipped_award_key = excluded.equipped_award_key,
         updated_at = excluded.updated_at`
    ).run(req.user.id, awardKey, t);
    const payload = getUserWritingAwardsPayload(req.user.id);
    return res.json({
      ok: true,
      equippedAward: payload.summary.equippedAward,
      summary: payload.summary,
      awards: payload.awards,
    });
  });

  // 网页的作品列表已独立分页。只有明确省略列表的请求才跳过旧版的作品聚合。
  function ownProfile(req) {
    const profile = getCreatorProfile(req.user.id, req.user.id);
    const emailPreferences = getEmailPreferences(req.user.id);
    return req.query.projects === '0'
      ? { profile, emailPreferences }
      : { profile, emailPreferences, projects: getCreatorProjects(req.user.id) };
  }

  app.get('/wf/api/community/profile', requireAuth, (req, res) => {
    res.json(ownProfile(req));
  });

  app.post('/wf/api/community/email-preferences', requireAuth, communityWriteLimiter, (req, res) => {
    const hasEvent = req.body?.eventDigestEnabled !== undefined;
    const hasWeekly = req.body?.weeklyLetterEnabled !== undefined;
    if (!hasEvent && !hasWeekly) {
      return fail(res, 400, '请指定要更新的邮件偏好');
    }
    const emailPreferences = updateEmailPreferences(req.user.id, {
      eventDigestEnabled: hasEvent ? Boolean(req.body.eventDigestEnabled) : undefined,
      weeklyLetterEnabled: hasWeekly ? Boolean(req.body.weeklyLetterEnabled) : undefined,
    });
    return res.json({ ok: true, emailPreferences });
  });

  app.get('/wf/api/email/unsubscribe', (req, res) => {
    const token = String(req.query?.token || '').trim();
    const scope = String(req.query?.scope || 'all').trim().toLowerCase();
    const result = unsubscribeByToken(token, scope);
    if (String(req.get('Accept') || '').includes('application/json') || req.query?.format === 'json') {
      return res.status(result.ok ? 200 : 400).json(result);
    }
    const scopeLabel = scope === 'events'
      ? '互动回访邮件'
      : scope === 'weekly'
        ? '每周「流浪信笺」'
        : '全部提醒邮件';
    const html = result.ok
      ? `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>已退订 · 流浪地</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101216;color:#f3ece1;font-family:system-ui,-apple-system,sans-serif;padding:24px}main{max-width:460px;background:#171a20;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:28px;line-height:1.7}h1{margin:0 0 12px;font-size:20px;color:#fff8f0}p{margin:0 0 14px;color:#c9bfb2;font-size:15px}a{color:#e0684b;text-decoration:none}</style></head><body><main><h1>已为你退订${scopeLabel}</h1><p>之后不会再向你的邮箱发送此类提醒。如果你以后想重新开启，随时可以登录流浪地，在「账号 → 个人资料」里重新勾选。</p><p><a href="https://wanderingfiction.xyz/wf.html">返回流浪地 →</a></p></main></body></html>`
      : `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>退订链接无效 · 流浪地</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101216;color:#f3ece1;font-family:system-ui,-apple-system,sans-serif;padding:24px}main{max-width:460px;background:#171a20;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:28px;line-height:1.7}h1{margin:0 0 12px;font-size:20px}p{margin:0 0 14px;color:#c9bfb2;font-size:15px}a{color:#e0684b;text-decoration:none}</style></head><body><main><h1>退订链接无效或已过期</h1><p>请登录后前往「账号 → 个人资料」管理你的邮件偏好。</p><p><a href="https://wanderingfiction.xyz/wf.html">返回流浪地 →</a></p></main></body></html>`;
    return res.status(result.ok ? 200 : 400).type('html').send(html);
  });

  app.post('/wf/api/community/profile', requireAuth, communityWriteLimiter, (req, res) => {
    const displayName = String(req.body?.displayName || '').trim();
    const bio = String(req.body?.bio || '').trim();
    if (checkMaxLength(res, displayName, MAX_CREATOR_DISPLAY_NAME_LENGTH, '显示名')) return;
    if (checkMaxLength(res, bio, MAX_CREATOR_BIO_LENGTH, '个人简介')) return;

    // 旧客户端（安卓 v1.1.26）会传完整参数；新版 Web 只提交笔名与签名，
    // 未传的字段一律保留该用户已有值（无记录时用默认值），且不放宽任何长度上限。
    const existing = db
      .prepare('SELECT specialties, collaboration_status FROM creator_profiles WHERE user_id = ?')
      .get(req.user.id);
    const hasSpecialties = req.body?.specialties !== undefined && req.body?.specialties !== null;
    const hasCollaborationStatus = req.body?.collaborationStatus !== undefined
      && req.body?.collaborationStatus !== null;

    let specialtiesJson = existing?.specialties || '[]';
    if (hasSpecialties) {
      const rawSpecialties = Array.isArray(req.body.specialties)
        ? req.body.specialties
        : String(req.body.specialties || '').split(/[,，、]/);
      const populatedSpecialties = rawSpecialties
        .map((item) => String(item || '').trim())
        .filter(Boolean);
      if (populatedSpecialties.length > MAX_CREATOR_SPECIALTIES) {
        return fail(res, 400, `擅长方向最多填写 ${MAX_CREATOR_SPECIALTIES} 项`);
      }
      if (populatedSpecialties.some((item) => item.length > MAX_CREATOR_SPECIALTY_LENGTH)) {
        return fail(res, 400, `每项擅长方向不能超过 ${MAX_CREATOR_SPECIALTY_LENGTH} 个字符`);
      }
      specialtiesJson = JSON.stringify(normalizeCreatorSpecialties(populatedSpecialties));
    }

    let collaborationStatus = existing?.collaboration_status || 'open';
    if (hasCollaborationStatus) {
      collaborationStatus = String(req.body.collaborationStatus || '').trim();
      if (!CREATOR_COLLABORATION_STATUSES.has(collaborationStatus)) {
        return fail(res, 400, '合作状态无效');
      }
    }

    db.prepare(
      `INSERT INTO creator_profiles
       (user_id, display_name, bio, specialties, collaboration_status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         display_name = excluded.display_name,
         bio = excluded.bio,
         specialties = excluded.specialties,
         collaboration_status = excluded.collaboration_status,
         updated_at = excluded.updated_at`
    ).run(
      req.user.id,
      displayName,
      bio,
      specialtiesJson,
      collaborationStatus,
      nowIso()
    );
    res.json({
      ok: true,
      ...ownProfile(req),
    });
  });

  // 我与某位创作者共同写过的作品：双方都在同一部作品里「发起或续写过」才算合写。
  function listCoWrittenProjects(viewerId, creatorId) {
    if (!viewerId || !creatorId || viewerId === creatorId) return [];
    return db
      .prepare(
        `WITH involved AS (
           SELECT c.project_id AS project_id, c.author_id AS user_id
           FROM continuations c
           WHERE c.author_id IN (?, ?)
           UNION
           SELECT p.id, p.creator_id
           FROM projects p
           WHERE p.creator_id IN (?, ?)
         )
         SELECT p.id, p.name, p.status, p.updated_at,
                (SELECT COUNT(*) FROM continuations c
                 WHERE c.project_id = p.id AND c.author_id = ?) AS my_count,
                (SELECT COUNT(*) FROM continuations c
                 WHERE c.project_id = p.id AND c.author_id = ?) AS their_count
         FROM projects p
         WHERE EXISTS (SELECT 1 FROM involved i WHERE i.project_id = p.id AND i.user_id = ?)
           AND EXISTS (SELECT 1 FROM involved i WHERE i.project_id = p.id AND i.user_id = ?)
         ORDER BY p.updated_at DESC, p.id DESC
         LIMIT ?`
      )
      .all(
        viewerId,
        creatorId,
        viewerId,
        creatorId,
        viewerId,
        creatorId,
        viewerId,
        creatorId,
        CO_WRITTEN_PROJECT_LIMIT
      )
      .map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        updatedAt: row.updated_at,
        myCount: Number(row.my_count || 0),
        theirCount: Number(row.their_count || 0),
      }));
  }

  // 接力广场：一次返回「等你接力（空笔待续）」与「全站新鲜接力流」两块高信噪比数据。
  app.get('/wf/api/community/plaza', requireAuth, (req, res) => {
    const viewerId = req.user.id;

    const openRelayProjects = db
      .prepare(
        `SELECT p.id, p.name, p.creator_id, p.updated_at,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username, '已删除用户') AS creator_name,
                COALESCE(NULLIF(TRIM(lcp.display_name), ''), lu.username, '已删除用户') AS last_author_name,
                last.id AS last_continuation_id,
                last.author_id AS last_author_id,
                last.content AS last_content,
                last.created_at AS last_created_at,
                (SELECT COUNT(*) FROM continuations c
                 WHERE c.project_id = p.id) AS continuation_count,
                COALESCE((SELECT SUM(COALESCE(c.effective_chars, effective_char_count(c.content)))
                          FROM continuations c WHERE c.project_id = p.id), 0) AS total_words,
                ${EQUIPPED_AWARD_SQL('lcp', 'last.author_id')} AS last_author_award_key,
                EXISTS(
                  SELECT 1 FROM project_subscriptions ps
                  WHERE ps.project_id = p.id AND ps.subscriber_id = ?
                ) AS is_subscribed
         FROM projects p
         LEFT JOIN continuations last ON last.id = (
           SELECT c2.id FROM continuations c2
           WHERE c2.project_id = p.id
           ORDER BY c2.seq DESC, c2.rowid DESC
           LIMIT 1
         )
         LEFT JOIN users u ON u.id = p.creator_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         LEFT JOIN users lu ON lu.id = last.author_id AND lu.deleted_at IS NULL
         LEFT JOIN creator_profiles lcp ON lcp.user_id = lu.id
         WHERE p.status = 'in_progress'
           AND p.current_writer_id IS NULL
         ORDER BY COALESCE(last.created_at, p.updated_at) DESC, p.updated_at DESC, p.id DESC
         LIMIT ?`
      )
      .all(viewerId, PLAZA_OPEN_PROJECT_LIMIT)
      .map((row) => ({
        id: row.id,
        name: row.name,
        creatorId: row.creator_id || '',
        creatorName: row.creator_name,
        continuationCount: Number(row.continuation_count || 0),
        totalWords: Number(row.total_words || 0),
        lastContinuationId: row.last_continuation_id || '',
        lastAuthorId: row.last_author_id || '',
        lastAuthorName: row.last_author_name,
        lastAuthorAward: awardBadge(row.last_author_award_key),
        lastUpdatedAt: row.last_created_at || row.updated_at,
        endingSnippet: endingSnippet(row.last_content),
        isSubscribed: row.is_subscribed === 1,
      }));

    const recentRelays = db
      .prepare(
        `SELECT c.id, c.project_id, c.seq, c.author_id, c.content, c.created_at,
                COALESCE(c.effective_chars, effective_char_count(c.content)) AS word_count,
                p.name AS project_name,
                p.status AS project_status,
                CASE
                  WHEN p.status = 'in_progress' AND p.current_writer_id IS NULL THEN 1
                  ELSE 0
                END AS is_open_for_relay,
                COALESCE(NULLIF(TRIM(cp.display_name), ''), u.username) AS author_name,
                ${EQUIPPED_AWARD_SQL('cp', 'u.id')} AS author_award_key
         FROM continuations c
         JOIN projects p ON p.id = c.project_id
         JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
         LEFT JOIN creator_profiles cp ON cp.user_id = u.id
         ORDER BY c.created_at DESC, c.rowid DESC
         LIMIT ?`
      )
      .all(PLAZA_RECENT_RELAY_LIMIT)
      .map((row) => ({
        id: row.id,
        projectId: row.project_id,
        projectName: row.project_name,
        projectStatus: row.project_status,
        seq: Number(row.seq || 0),
        authorId: row.author_id,
        authorName: row.author_name,
        authorAward: awardBadge(row.author_award_key),
        wordCount: Number(row.word_count || 0),
        excerpt: compactTextPreview(row.content, PLAZA_EXCERPT_LENGTH),
        createdAt: row.created_at,
        isOpenForRelay: row.is_open_for_relay === 1,
      }));

    // 作者装扮增量字段：限定练笔称号与名片装扮（批量查询，避免 N+1）。
    const authorIds = [];
    for (const item of openRelayProjects) {
      if (item.lastAuthorId) authorIds.push(item.lastAuthorId);
    }
    for (const item of recentRelays) {
      if (item.authorId) authorIds.push(item.authorId);
    }
    const perkMap = getCreatorPerkFields(authorIds);
    for (const item of openRelayProjects) {
      const fields = perkMap.get(item.lastAuthorId) || {};
      item.lastAuthorPracticeTitle = fields.equippedPracticeTitle || null;
      item.lastAuthorNamecard = fields.equippedNamecard || null;
    }
    for (const item of recentRelays) {
      const fields = perkMap.get(item.authorId) || {};
      item.authorPracticeTitle = fields.equippedPracticeTitle || null;
      item.authorNamecard = fields.equippedNamecard || null;
    }

    res.json({ openRelayProjects, recentRelays });
  });

  app.get('/wf/api/community/creators', requireAuth, (req, res) => {
    const query = String(req.query?.query || '').trim().slice(0, 80);
    const requestedLimit = parseInteger(req.query?.limit);
    const requestedOffset = parseInteger(req.query?.offset);
    const limit = Math.max(1, Math.min(50, requestedLimit || 24));
    const offset = Math.max(0, Math.min(1000, requestedOffset || 0));
    res.json(listCreators(req.user.id, query, limit, offset));
  });

  app.get('/wf/api/community/recruitments', requireAuth, (req, res) => {
    const query = String(req.query?.query || '').trim().slice(0, 80);
    const requestedLimit = parseInteger(req.query?.limit);
    const requestedOffset = parseInteger(req.query?.offset);
    const limit = Math.max(1, Math.min(50, requestedLimit || 24));
    const offset = Math.max(0, Math.min(1000, requestedOffset || 0));
    res.json(listRecruitments(req.user, query, limit, offset));
  });

  app.get('/wf/api/community/subscriptions', requireAuth, (req, res) => {
    const subscriptions = listProjectSubscriptions(req.user.id);
    res.json({
      subscriptions,
      total: subscriptions.length,
    });
  });

  app.get('/wf/api/community/feed', requireAuth, (req, res) => {
    res.json({
      activities: getCreatorActivities({
        viewerId: req.user.id,
        limit: 60,
      }),
    });
  });

  app.get('/wf/api/community/collaboration', requireAuth, (req, res) => {
    res.json(getCollaborationCenter(req.user));
  });

  app.get('/wf/api/community/creators/:id', requireAuth, (req, res) => {
    const profile = getCreatorProfile(req.params.id, req.user.id);
    if (!profile) return fail(res, 404, '创作者不存在');
    return res.json({
      profile,
      projects: getCreatorProjects(profile.id),
      coWrittenProjects: listCoWrittenProjects(req.user.id, profile.id),
      activities: getCreatorActivities({
        viewerId: req.user.id,
        creatorId: profile.id,
        limit: 30,
      }),
    });
  });

  app.post('/wf/api/community/creators/:id/follow', requireAuth, communityWriteLimiter, (req, res) => {
    if (req.params.id === req.user.id) return fail(res, 400, '不能关注自己');
    const target = db
      .prepare('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id);
    if (!target) return fail(res, 404, '创作者不存在');
    db.prepare(
      `INSERT OR IGNORE INTO creator_follows (follower_id, followed_id, created_at)
       VALUES (?, ?, ?)`
    ).run(req.user.id, target.id, nowIso());
    res.json({ ok: true, profile: getCreatorProfile(target.id, req.user.id) });
  });

  app.delete('/wf/api/community/creators/:id/follow', requireAuth, communityWriteLimiter, (req, res) => {
    if (req.params.id === req.user.id) return fail(res, 400, '不能取消关注自己');
    const target = db
      .prepare('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL')
      .get(req.params.id);
    if (!target) return fail(res, 404, '创作者不存在');
    db.prepare(
      'DELETE FROM creator_follows WHERE follower_id = ? AND followed_id = ?'
    ).run(req.user.id, target.id);
    res.json({ ok: true, profile: getCreatorProfile(target.id, req.user.id) });
  });

  app.post('/wf/api/projects/:id/subscription', requireAuth, communityWriteLimiter, (req, res) => {
    const project = db
      .prepare('SELECT id, creator_id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    if (project.creator_id === req.user.id) {
      return fail(res, 409, '自己创建的作品会自动出现在创作工作台，无需追更');
    }
    db.prepare(
      `INSERT OR IGNORE INTO project_subscriptions
       (subscriber_id, project_id, created_at)
       VALUES (?, ?, ?)`
    ).run(req.user.id, project.id, nowIso());
    const subscriberCount = Number(
      db.prepare(
        'SELECT COUNT(*) AS count FROM project_subscriptions WHERE project_id = ?'
      ).get(project.id).count || 0
    );
    res.json({ ok: true, isSubscribed: true, subscriberCount });
  });

  app.delete('/wf/api/projects/:id/subscription', requireAuth, communityWriteLimiter, (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    db.prepare(
      'DELETE FROM project_subscriptions WHERE subscriber_id = ? AND project_id = ?'
    ).run(req.user.id, project.id);
    const subscriberCount = Number(
      db.prepare(
        'SELECT COUNT(*) AS count FROM project_subscriptions WHERE project_id = ?'
      ).get(project.id).count || 0
    );
    res.json({ ok: true, isSubscribed: false, subscriberCount });
  });

  app.get('/wf/api/projects/:id/feedback', requireAuth, (req, res) => {
    const project = db
      .prepare('SELECT id FROM projects WHERE id = ?')
      .get(req.params.id);
    if (!project) return fail(res, 404, '项目不存在');
    return res.json({ feedback: [], total: 0 });
  });

  const retiredFeedback = (_req, res) =>
    fail(res, 410, '作品回响已下线移除，请直接在对应段落下方使用段落评论');
  app.post('/wf/api/projects/:id/feedback', requireAuth, retiredFeedback);
  app.post('/wf/api/projects/:id/feedback/:feedbackId/response', requireAuth, retiredFeedback);
  app.delete('/wf/api/projects/:id/feedback/:feedbackId', requireAuth, retiredFeedback);
  app.post('/wf/api/projects/:id/feedback/:feedbackId/helpful', requireAuth, retiredFeedback);
  app.delete('/wf/api/projects/:id/feedback/:feedbackId/helpful', requireAuth, retiredFeedback);
}

module.exports = { registerCommunityRoutes };
