const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { getSiteKnowledge } = require('../site-knowledge');
const {
  SESSION_DAYS,
  MAX_USERNAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  DUMMY_PASSWORD_HASH,
  MAX_SITE_ASSISTANT_QUESTION_LENGTH,
  MAX_SITE_ASSISTANT_MESSAGE_LENGTH,
  MAX_SITE_ASSISTANT_HISTORY_LENGTH,
  MAX_SITE_ASSISTANT_ANSWER_LENGTH,
  nowIso,
  plusDays,
  fail,
  asyncHandler,
  isUniqueConstraintError,
  checkMaxLength,
  normalizeAssistantAnswer,
  cleanMessageData,
  cleanExpiredSessions,
} = require('../wf-shared');

function registerAuthAssistantRoutes(app, ctx) {
  const {
    db,
    provider,
    resolvedSiteRoot,
    authLimiter,
    assistantLimiter,
    assistantInFlight,
    deleteSession,
    assistantCacheKey,
    getCachedAssistantAnswer,
    cacheAssistantAnswer,
    cookieSameSite,
    cookieSecure,
    cookieDomain,
    requireAuth,
    getCreatorWorkspace,
    getFlowSummary,
  } = ctx;

  app.get('/wf/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'wf-server',
      aiProvider: provider.name,
      worldbooks: true,
      paca: true,
      assistant: true,
      writingDrafts: true,
      collaborationRooms: true,
      creatorCommunity: true,
      collaborationTeams: true,
      collaborationTasks: true,
      creatorWorkspace: true,
      creatorNotifications: true,
      collaborationRecruitmentBoard: true,
      continuationReviews: true,
      continuationRevisions: true,
      discussionConsensus: true,
      writingContext: true,
      continuationHandoffs: true,
      collaborativeOutline: true,
      projectSubscriptions: true,
      projectFeedback: true,
      feedbackWorkflow: true,
    });
  });

  app.get('/wf/api/assistant/status', (_req, res) => {
    try {
      const knowledge = getSiteKnowledge(resolvedSiteRoot);
      return res.json({
        ok: true,
        provider: provider.name,
        knowledgeVersion: knowledge.version,
        pages: knowledge.pages,
        pageCount: knowledge.pageCount,
      });
    } catch (error) {
      console.error('[WF assistant] knowledge scan failed:', error.message);
      return fail(res, 503, '助手知识库暂时不可用');
    }
  });

  app.post('/wf/api/assistant/chat', assistantLimiter, asyncHandler(async (req, res) => {
    try {
      const question = String(req.body?.question || '').trim();
      if (!question) return fail(res, 400, '请输入你的问题');
      if (checkMaxLength(res, question, MAX_SITE_ASSISTANT_QUESTION_LENGTH, '问题')) return;
      if (typeof provider.answerSiteAssistant !== 'function') {
        return fail(res, 503, 'AI 助手暂时不可用');
      }

      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const history = rawHistory
        .slice(-MAX_SITE_ASSISTANT_HISTORY_LENGTH)
        .map((message) => ({
          role: message?.role === 'assistant' ? 'assistant' : 'user',
          content: String(message?.content || '').trim().slice(0, MAX_SITE_ASSISTANT_MESSAGE_LENGTH),
        }))
        .filter((message) => message.content);
      const currentPath = String(req.body?.page?.path || req.body?.currentPath || '/')
        .split(/[?#]/)[0]
        .trim()
        .slice(0, 240);
      const currentTitle = String(req.body?.page?.title || req.body?.currentTitle || '').trim().slice(0, 160);
      const android = /(?:^|\s)WanderingFictionAndroid(?:\/|$)/.test(req.get('user-agent') || '');
      const knowledge = getSiteKnowledge(resolvedSiteRoot, { android });
      const cacheKey = history.length
        ? ''
        : assistantCacheKey(knowledge.version, currentPath, question);
      let answer = cacheKey ? getCachedAssistantAnswer(cacheKey) : '';
      let cached = Boolean(answer);

      if (!answer) {
        let pending = cacheKey ? assistantInFlight.get(cacheKey) : null;
        if (!pending) {
          pending = Promise.resolve(provider.answerSiteAssistant({
            question,
            currentPath,
            currentTitle,
            android,
            history,
            knowledge: knowledge.text,
            knowledgeVersion: knowledge.version,
          })).then((value) =>
            normalizeAssistantAnswer(value).slice(0, MAX_SITE_ASSISTANT_ANSWER_LENGTH)
          );
          if (cacheKey) assistantInFlight.set(cacheKey, pending);
        } else {
          cached = true;
        }

        try {
          answer = await pending;
          if (cacheKey && answer) cacheAssistantAnswer(cacheKey, answer);
        } finally {
          if (cacheKey && assistantInFlight.get(cacheKey) === pending) {
            assistantInFlight.delete(cacheKey);
          }
        }
      }
      if (!answer) return fail(res, 503, 'AI 助手暂时没有返回内容');

      return res.json({
        answer,
        provider: provider.name,
        knowledgeVersion: knowledge.version,
        cached,
      });
    } catch (error) {
      console.error('[WF assistant] request failed:', error.message);
      return fail(res, 503, 'AI 助手暂时不可用，请稍后再试');
    }
  }));

  app.post('/wf/api/auth/register', authLimiter, asyncHandler(async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!username || username.length < 2) return fail(res, 400, '用户名至少 2 个字符');
    if (checkMaxLength(res, username, MAX_USERNAME_LENGTH, '用户名')) return;
    if (password.length < 6) return fail(res, 400, '密码至少 6 位');
    if (checkMaxLength(res, password, MAX_PASSWORD_LENGTH, '密码')) return;

    const existed = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existed) return fail(res, 409, '用户名已存在');

    const hash = await bcrypt.hash(password, 12);
    const role = username === String(process.env.WF_ADMIN_USERNAME || 'admin') ? 'admin' : 'user';
    try {
      db.prepare('INSERT INTO users (id, username, password_hash, role, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL)').run(
        uuidv4(),
        username,
        hash,
        role,
        nowIso()
      );
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        return fail(res, 409, '用户名已存在');
      }
      throw error;
    }

    return res.json({ ok: true, role });
  }));

  app.post('/wf/api/auth/login', authLimiter, asyncHandler(async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    cleanExpiredSessions(db);
    if (!username || !password || password.length > MAX_PASSWORD_LENGTH) {
      await bcrypt.compare(password.slice(0, MAX_PASSWORD_LENGTH), DUMMY_PASSWORD_HASH);
      return fail(res, 401, '用户名或密码错误');
    }
    const user = db.prepare('SELECT id, username, password_hash, role FROM users WHERE username = ?').get(username);
    const passwordMatched = await bcrypt.compare(
      password,
      user ? user.password_hash : DUMMY_PASSWORD_HASH
    );

    if (!user || !passwordMatched) {
      return fail(res, 401, '用户名或密码错误');
    }

    const sid = uuidv4();
    db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
      sid,
      user.id,
      nowIso(),
      plusDays(SESSION_DAYS)
    );

    // 清掉可能存在的旧版 host-only cookie，避免新旧会话并存
    if (cookieDomain) {
      res.clearCookie('wf_sid', { httpOnly: true, sameSite: cookieSameSite, secure: cookieSecure });
    }
    res.cookie('wf_sid', sid, {
      httpOnly: true,
      sameSite: cookieSameSite,
      secure: cookieSecure,
      domain: cookieDomain,
      maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    });

    return res.json({ ok: true, user: { id: user.id, username: user.username, role: user.role } });
  }));

  app.post('/wf/api/auth/logout', requireAuth, (req, res) => {
    const sid = req.cookies.wf_sid;
    if (sid) deleteSession.run(sid);
    // 同时清除全域与 host-only 两种形态的 cookie
    res.clearCookie('wf_sid', { httpOnly: true, sameSite: cookieSameSite, secure: cookieSecure });
    if (cookieDomain) {
      res.clearCookie('wf_sid', { httpOnly: true, sameSite: cookieSameSite, secure: cookieSecure, domain: cookieDomain });
    }
    res.json({ ok: true });
  });

  app.get('/wf/api/auth/me', (req, res) => {
    if (!req.user) return res.json({ loggedIn: false });
    cleanMessageData(db);
    const unread = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND is_read = 0').get(req.user.id).c;
    return res.json({ loggedIn: true, user: req.user, unreadCount: unread });
  });

  app.get('/wf/api/creator/workspace', requireAuth, (req, res) => {
    cleanMessageData(db);
    return res.json({ workspace: getCreatorWorkspace(req.user) });
  });

  app.get('/wf/api/flow/summary', requireAuth, (req, res) => {
    cleanMessageData(db);
    return res.json({ flow: getFlowSummary(req.user) });
  });
}

module.exports = { registerAuthAssistantRoutes };
