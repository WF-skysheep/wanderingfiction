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
} = require('../wf-shared');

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

  app.get('/wf/api/community/profile', requireAuth, (req, res) => {
    res.json({ profile: getCreatorProfile(req.user.id, req.user.id) });
  });

  app.post('/wf/api/community/profile', requireAuth, communityWriteLimiter, (req, res) => {
    const displayName = String(req.body?.displayName || '').trim();
    const bio = String(req.body?.bio || '').trim();
    const collaborationStatus = String(req.body?.collaborationStatus || 'open').trim();
    const rawSpecialties = Array.isArray(req.body?.specialties)
      ? req.body.specialties
      : String(req.body?.specialties || '').split(/[,，、]/);
    const populatedSpecialties = rawSpecialties
      .map((item) => String(item || '').trim())
      .filter(Boolean);
    if (checkMaxLength(res, displayName, MAX_CREATOR_DISPLAY_NAME_LENGTH, '显示名')) return;
    if (checkMaxLength(res, bio, MAX_CREATOR_BIO_LENGTH, '个人简介')) return;
    if (populatedSpecialties.length > MAX_CREATOR_SPECIALTIES) {
      return fail(res, 400, `擅长方向最多填写 ${MAX_CREATOR_SPECIALTIES} 项`);
    }
    if (populatedSpecialties.some((item) => item.length > MAX_CREATOR_SPECIALTY_LENGTH)) {
      return fail(res, 400, `每项擅长方向不能超过 ${MAX_CREATOR_SPECIALTY_LENGTH} 个字符`);
    }
    if (!CREATOR_COLLABORATION_STATUSES.has(collaborationStatus)) {
      return fail(res, 400, '合作状态无效');
    }
    const specialties = normalizeCreatorSpecialties(populatedSpecialties);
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
      JSON.stringify(specialties),
      collaborationStatus,
      nowIso()
    );
    res.json({ ok: true, profile: getCreatorProfile(req.user.id, req.user.id) });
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
