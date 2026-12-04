const { v4: uuidv4 } = require('uuid');
const {
  MAX_PROJECT_DISCUSSIONS,
  MAX_PROJECT_TASKS,
  MAX_PROJECT_TASK_TITLE_LENGTH,
  MAX_PROJECT_TASK_DESCRIPTION_LENGTH,
  MAX_CREATOR_DISPLAY_NAME_LENGTH,
  MAX_CREATOR_BIO_LENGTH,
  MAX_CREATOR_SPECIALTIES,
  MAX_CREATOR_SPECIALTY_LENGTH,
  MAX_PROJECT_FEEDBACK_LENGTH,
  MAX_PROJECT_FEEDBACK_RESPONSE_LENGTH,
  MAX_PROJECT_FEEDBACK_PER_PROJECT,
  MAX_PROJECT_FEEDBACK_PER_USER,
  CREATOR_COLLABORATION_STATUSES,
  PROJECT_FEEDBACK_CATEGORIES,
  PROJECT_FEEDBACK_LABELS,
  PROJECT_FEEDBACK_DISCUSSION_CATEGORIES,
  nowIso,
  parseInteger,
  fail,
  checkMaxLength,
  compactTextPreview,
  normalizeCreatorSpecialties,
} = require('../wf-shared');

function registerCommunityRoutes(app, ctx) {
  const {
    db,
    communityWriteLimiter,
    requireAuth,
    getCreatorProfile,
    getCreatorProjects,
    getCreatorActivities,
    listCreators,
    listRecruitments,
    listProjectSubscriptions,
    getProjectFeedback,
    getProjectFeedbackContext,
    getCollaborationCenter,
    notifyUser,
    notifyProjectParticipants,
    writeAudit,
  } = ctx;

  app.get('/wf/api/community/profile', requireAuth, (req, res) => {
    res.json({ profile: getCreatorProfile(req.user.id, req.user.id) });
  });

  app.post('/wf/api/community/profile', requireAuth, (req, res) => {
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

  app.post('/wf/api/community/creators/:id/follow', requireAuth, (req, res) => {
    if (req.params.id === req.user.id) return fail(res, 400, '不能关注自己');
    const target = getCreatorProfile(req.params.id, req.user.id);
    if (!target) return fail(res, 404, '创作者不存在');
    db.prepare(
      `INSERT OR IGNORE INTO creator_follows (follower_id, followed_id, created_at)
       VALUES (?, ?, ?)`
    ).run(req.user.id, target.id, nowIso());
    res.json({ ok: true, profile: getCreatorProfile(target.id, req.user.id) });
  });

  app.delete('/wf/api/community/creators/:id/follow', requireAuth, (req, res) => {
    if (req.params.id === req.user.id) return fail(res, 400, '不能取消关注自己');
    const target = getCreatorProfile(req.params.id, req.user.id);
    if (!target) return fail(res, 404, '创作者不存在');
    db.prepare(
      'DELETE FROM creator_follows WHERE follower_id = ? AND followed_id = ?'
    ).run(req.user.id, target.id);
    res.json({ ok: true, profile: getCreatorProfile(target.id, req.user.id) });
  });

  app.post('/wf/api/projects/:id/subscription', requireAuth, (req, res) => {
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

  app.delete('/wf/api/projects/:id/subscription', requireAuth, (req, res) => {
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
    const feedback = getProjectFeedback(project.id, req.user);
    const total = Number(
      db.prepare(
        'SELECT COUNT(*) AS count FROM project_feedback WHERE project_id = ?'
      ).get(project.id).count || 0
    );
    return res.json({ feedback, total });
  });

  app.post(
    '/wf/api/projects/:id/feedback',
    communityWriteLimiter,
    requireAuth,
    (req, res) => {
      const project = db
        .prepare('SELECT id, name FROM projects WHERE id = ?')
        .get(req.params.id);
      if (!project) return fail(res, 404, '项目不存在');
      const category = String(req.body?.category || '').trim();
      const content = String(req.body?.content || '').trim();
      if (!PROJECT_FEEDBACK_CATEGORIES.has(category)) {
        return fail(res, 400, '请选择有效的回响类型');
      }
      if (!content) return fail(res, 400, '请写下具体回响');
      if (checkMaxLength(res, content, MAX_PROJECT_FEEDBACK_LENGTH, '回响内容')) return;

      const projectCount = Number(
        db.prepare(
          'SELECT COUNT(*) AS count FROM project_feedback WHERE project_id = ?'
        ).get(project.id).count || 0
      );
      if (projectCount >= MAX_PROJECT_FEEDBACK_PER_PROJECT) {
        return fail(res, 409, '这部作品的回响已达到上限');
      }
      const userCount = Number(
        db.prepare(
          `SELECT COUNT(*) AS count
           FROM project_feedback
           WHERE project_id = ? AND author_id = ?`
        ).get(project.id, req.user.id).count || 0
      );
      if (userCount >= MAX_PROJECT_FEEDBACK_PER_USER) {
        return fail(res, 409, `每位创作者最多可为同一作品留下 ${MAX_PROJECT_FEEDBACK_PER_USER} 条回响`);
      }
      const duplicate = db
        .prepare(
          `SELECT id FROM project_feedback
           WHERE project_id = ? AND author_id = ? AND content = ?
           LIMIT 1`
        )
        .get(project.id, req.user.id, content);
      if (duplicate) return fail(res, 409, '相同的回响已经发布');

      const feedbackId = uuidv4();
      const createdAt = nowIso();
      db.prepare(
        `INSERT INTO project_feedback
         (id, project_id, author_id, category, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        feedbackId,
        project.id,
        req.user.id,
        category,
        content,
        createdAt,
        createdAt
      );
      notifyProjectParticipants(
        project.id,
        req.user.id,
        `${req.user.username} 为《${project.name}》留下了${PROJECT_FEEDBACK_LABELS[category]}：${compactTextPreview(content, 100)}`,
        {
          kind: 'feedback',
          title: '作品收到新回响',
          action: 'project',
          targetId: feedbackId,
        }
      );
      const feedback = getProjectFeedback(project.id, req.user)
        .find((item) => item.id === feedbackId);
      return res.json({ ok: true, feedback });
    }
  );

  app.post(
    '/wf/api/projects/:id/feedback/:feedbackId/response',
    communityWriteLimiter,
    requireAuth,
    (req, res) => {
      const feedback = getProjectFeedbackContext(
        req.params.id,
        req.params.feedbackId
      );
      if (!feedback) return fail(res, 404, '回响不存在');
      const canManage = req.user.role === 'admin' ||
        feedback.project_creator_id === req.user.id;
      if (!canManage) return fail(res, 403, '只有作品创建者或管理员可以回应回响');
      const response = String(req.body?.response || '').trim();
      if (!response) return fail(res, 400, '回应内容不能为空');
      if (checkMaxLength(
        res,
        response,
        MAX_PROJECT_FEEDBACK_RESPONSE_LENGTH,
        '回应内容'
      )) return;
      if (feedback.creator_response === response) {
        const current = getProjectFeedback(feedback.project_id, req.user)
          .find((item) => item.id === feedback.id);
        return res.json({ ok: true, feedback: current });
      }

      const respondedAt = nowIso();
      db.prepare(
        `UPDATE project_feedback
         SET creator_response = ?, responded_by = ?, responded_at = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`
      ).run(
        response,
        req.user.id,
        respondedAt,
        respondedAt,
        feedback.id,
        feedback.project_id
      );
      if (feedback.author_id && feedback.author_id !== req.user.id) {
        notifyUser(
          feedback.author_id,
          req.user.id,
          `${req.user.username} 回应了你为《${feedback.project_name}》留下的回响：${compactTextPreview(response, 120)}`,
          {
            kind: 'feedback',
            title: '作品创建者回应了你的回响',
            projectId: feedback.project_id,
            action: 'project',
            targetId: feedback.id,
          }
        );
      }
      if (req.user.role === 'admin' && feedback.project_creator_id !== req.user.id) {
        writeAudit(req.user.id, 'respond_project_feedback', 'project_feedback', feedback.id, {
          projectId: feedback.project_id,
        });
      }
      const updated = getProjectFeedback(feedback.project_id, req.user)
        .find((item) => item.id === feedback.id);
      return res.json({ ok: true, feedback: updated });
    }
  );

  app.post(
    '/wf/api/projects/:id/feedback/:feedbackId/convert',
    communityWriteLimiter,
    requireAuth,
    (req, res) => {
      const feedback = getProjectFeedbackContext(
        req.params.id,
        req.params.feedbackId
      );
      if (!feedback) return fail(res, 404, '回响不存在');
      const canManage = req.user.role === 'admin' ||
        feedback.project_creator_id === req.user.id;
      if (!canManage) {
        return fail(res, 403, '只有作品创建者或管理员可以转化回响');
      }
      const target = String(req.body?.target || '').trim();
      if (target !== 'discussion' && target !== 'task') {
        return fail(res, 400, '请选择转为协作讨论或创作任务');
      }
      if (feedback.linked_discussion_id || feedback.linked_task_id) {
        return fail(res, 409, '这条回响已经进入正式协作流程');
      }
      if (target === 'task' && feedback.project_status !== 'in_progress') {
        return fail(res, 409, '已完成项目不能创建新任务');
      }

      if (target === 'discussion') {
        const count = Number(
          db.prepare(
            'SELECT COUNT(*) AS count FROM project_discussions WHERE project_id = ?'
          ).get(feedback.project_id).count || 0
        );
        if (count >= MAX_PROJECT_DISCUSSIONS) {
          return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_DISCUSSIONS} 条讨论`);
        }
      } else {
        const count = Number(
          db.prepare(
            'SELECT COUNT(*) AS count FROM project_tasks WHERE project_id = ?'
          ).get(feedback.project_id).count || 0
        );
        if (count >= MAX_PROJECT_TASKS) {
          return fail(res, 409, `每个项目最多保留 ${MAX_PROJECT_TASKS} 个创作任务`);
        }
      }

      const linkedId = uuidv4();
      const t = nowIso();
      const authorName = feedback.author_display_name ||
        feedback.author_username ||
        '已删除用户';
      const feedbackLabel = PROJECT_FEEDBACK_LABELS[feedback.category] || '作品回响';
      const discussionCategory = PROJECT_FEEDBACK_DISCUSSION_CATEGORIES[feedback.category] ||
        'idea';
      const discussionContent = [
        `来自 ${authorName} 的${feedbackLabel}`,
        feedback.content,
      ].join('\n');
      const taskTitle = `跟进回响：${compactTextPreview(feedback.content, 42)}`
        .slice(0, MAX_PROJECT_TASK_TITLE_LENGTH);
      const taskDescription = [
        `来源：${authorName} 为《${feedback.project_name}》留下的${feedbackLabel}`,
        feedback.content,
      ].join('\n').slice(0, MAX_PROJECT_TASK_DESCRIPTION_LENGTH);

      db.transaction(() => {
        if (target === 'discussion') {
          db.prepare(
            `INSERT INTO project_discussions
             (id, project_id, author_id, category, content, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).run(
            linkedId,
            feedback.project_id,
            req.user.id,
            discussionCategory,
            discussionContent,
            t,
            t
          );
          db.prepare(
            `UPDATE project_feedback
             SET linked_discussion_id = ?, updated_at = ?
             WHERE id = ? AND project_id = ?`
          ).run(linkedId, t, feedback.id, feedback.project_id);
        } else {
          db.prepare(
            `INSERT INTO project_tasks
             (id, project_id, title, description, status, assignee_id, due_date,
              created_by, completed_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'todo', NULL, NULL, ?, NULL, ?, ?)`
          ).run(
            linkedId,
            feedback.project_id,
            taskTitle,
            taskDescription,
            req.user.id,
            t,
            t
          );
          db.prepare(
            `UPDATE project_feedback
             SET linked_task_id = ?, updated_at = ?
             WHERE id = ? AND project_id = ?`
          ).run(linkedId, t, feedback.id, feedback.project_id);
        }
      })();

      const action = target === 'discussion' ? 'discussions' : 'tasks';
      const title = target === 'discussion'
        ? '作品回响已转为协作讨论'
        : '作品回响已转为创作任务';
      const message = target === 'discussion'
        ? `${req.user.username} 将《${feedback.project_name}》的一条作品回响转为了协作讨论。`
        : `${req.user.username} 将《${feedback.project_name}》的一条作品回响转为了创作任务。`;
      notifyProjectParticipants(
        feedback.project_id,
        req.user.id,
        message,
        {
          kind: target === 'discussion' ? 'discussion' : 'task',
          title,
          action,
          targetId: linkedId,
        },
        [feedback.author_id]
      );
      if (feedback.author_id && feedback.author_id !== req.user.id) {
        notifyUser(
          feedback.author_id,
          req.user.id,
          `${req.user.username} 将你为《${feedback.project_name}》留下的${feedbackLabel}转为了${target === 'discussion' ? '协作讨论' : '创作任务'}。`,
          {
            kind: target === 'discussion' ? 'discussion' : 'task',
            title: '你的回响进入了正式协作',
            projectId: feedback.project_id,
            action,
            targetId: linkedId,
          }
        );
      }
      if (req.user.role === 'admin' && feedback.project_creator_id !== req.user.id) {
        writeAudit(req.user.id, 'convert_project_feedback', 'project_feedback', feedback.id, {
          projectId: feedback.project_id,
          target,
          linkedId,
        });
      }
      const updated = getProjectFeedback(feedback.project_id, req.user)
        .find((item) => item.id === feedback.id);
      return res.json({
        ok: true,
        feedback: updated,
        linkedAction: updated?.linkedAction || null,
      });
    }
  );

  app.delete(
    '/wf/api/projects/:id/feedback/:feedbackId',
    requireAuth,
    (req, res) => {
      const feedback = db
        .prepare(
          `SELECT feedback.id, feedback.author_id, project.creator_id
           FROM project_feedback feedback
           JOIN projects project ON project.id = feedback.project_id
           WHERE feedback.id = ? AND feedback.project_id = ?`
        )
        .get(req.params.feedbackId, req.params.id);
      if (!feedback) return fail(res, 404, '回响不存在');
      const canDelete = req.user.role === 'admin' ||
        feedback.author_id === req.user.id ||
        feedback.creator_id === req.user.id;
      if (!canDelete) return fail(res, 403, '你没有权限删除这条回响');
      db.prepare('DELETE FROM project_feedback WHERE id = ?').run(feedback.id);
      if (req.user.role === 'admin' && feedback.author_id !== req.user.id) {
        writeAudit(req.user.id, 'delete_project_feedback', 'project_feedback', feedback.id, {
          projectId: req.params.id,
        });
      }
      return res.json({ ok: true });
    }
  );

  app.post(
    '/wf/api/projects/:id/feedback/:feedbackId/helpful',
    communityWriteLimiter,
    requireAuth,
    (req, res) => {
      const feedback = db
        .prepare(
          `SELECT feedback.id, feedback.author_id, feedback.content,
                  project.id AS project_id, project.name AS project_name
           FROM project_feedback feedback
           JOIN projects project ON project.id = feedback.project_id
           WHERE feedback.id = ? AND feedback.project_id = ?`
        )
        .get(req.params.feedbackId, req.params.id);
      if (!feedback) return fail(res, 404, '回响不存在');
      if (!feedback.author_id) return fail(res, 409, '已删除用户的回响不能标记');
      if (feedback.author_id === req.user.id) {
        return fail(res, 400, '不能给自己的回响标记有帮助');
      }
      const result = db.prepare(
        `INSERT OR IGNORE INTO project_feedback_supports
         (feedback_id, user_id, created_at)
         VALUES (?, ?, ?)`
      ).run(feedback.id, req.user.id, nowIso());
      const helpfulCount = Number(
        db.prepare(
          `SELECT COUNT(*) AS count
           FROM project_feedback_supports
           WHERE feedback_id = ?`
        ).get(feedback.id).count || 0
      );
      if (result.changes) {
        notifyUser(
          feedback.author_id,
          req.user.id,
          `${req.user.username} 认为你为《${feedback.project_name}》留下的回响很有帮助：${compactTextPreview(feedback.content, 100)}`,
          {
            kind: 'feedback',
            title: '你的回响帮助了其他创作者',
            projectId: feedback.project_id,
            action: 'project',
            targetId: feedback.id,
          }
        );
      }
      return res.json({ ok: true, isHelpful: true, helpfulCount });
    }
  );

  app.delete(
    '/wf/api/projects/:id/feedback/:feedbackId/helpful',
    requireAuth,
    (req, res) => {
      const feedback = db
        .prepare(
          `SELECT id FROM project_feedback
           WHERE id = ? AND project_id = ?`
        )
        .get(req.params.feedbackId, req.params.id);
      if (!feedback) return fail(res, 404, '回响不存在');
      db.prepare(
        `DELETE FROM project_feedback_supports
         WHERE feedback_id = ? AND user_id = ?`
      ).run(feedback.id, req.user.id);
      const helpfulCount = Number(
        db.prepare(
          `SELECT COUNT(*) AS count
           FROM project_feedback_supports
           WHERE feedback_id = ?`
        ).get(feedback.id).count || 0
      );
      return res.json({ ok: true, isHelpful: false, helpfulCount });
    }
  );
}

module.exports = { registerCommunityRoutes };
