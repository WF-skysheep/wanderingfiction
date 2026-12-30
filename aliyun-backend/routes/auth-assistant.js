const bcrypt = require('bcryptjs');
const { sessionPermissions } = require('./admin-accounts');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { getSiteKnowledge, resolveKnownPage } = require('../site-knowledge');
const { clientIp } = require('../rate-limit');
const {
  normalizeEmailAddress,
  maskEmail,
  generateSvgCaptcha,
  hashAuthToken,
  timingSafeHashEqual,
  EMAIL_CODE_TTL_MS,
  CAPTCHA_TTL_MS,
  EMAIL_CODE_MAX_ATTEMPTS,
  SEND_COOLDOWN_SECONDS,
  MAX_SENDS_PER_EMAIL_PER_HOUR,
  MAX_SENDS_PER_IP_PER_HOUR,
  REGISTRATION_WINDOW_MS,
} = require('../email-auth');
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
  formatBeijingTime,
  fail,
  asyncHandler,
  isUniqueConstraintError,
  checkMaxLength,
  isValidUsername,
  checkMaxPasswordBytes,
  normalizeAssistantAnswer,
  cleanMessageData,
  cleanExpiredSessions,
} = require('../wf-shared');

const MAX_SITE_ASSISTANT_HISTORY_TOTAL_CHARS = 4000;
const EMAIL_PURPOSES = new Set(['register', 'reset_password', 'bind_email']);
const CAPTCHA_ERROR = '图形验证码错误或已过期，请刷新重试';
const EMAIL_CODE_INVALID = '邮件验证码无效或已过期，请重新获取';
const EMAIL_CODE_WRONG = '邮件验证码错误';
const EMAIL_ALREADY_BOUND = '该邮箱已绑定账号，请直接登录或点击“忘记账号或密码”找回';
const EMAIL_TAKEN_BY_OTHER = '该邮箱已被其他账号绑定';
const EMAIL_ALREADY_BOUND_SELF = '当前账号已绑定邮箱，绑定后不可更换或解绑';
const EMAIL_NOT_FOUND = '未找到绑定该邮箱的账号，请核对邮箱地址';
const IP_REGISTRATION_LIMIT = '当前网络 24 小时内注册账号数已达上限，请直接登录已有账号';
const MAIL_NOT_READY = '邮件发信服务暂未就绪，请联系站长完成 SMTP 配置';
const MAIL_SEND_FAILED = '验证码邮件发送失败，请稍后重试';
const ANDROID_REGISTER_HINT = '为保障账号唯一性与找回密码，请先在网页端（wanderingfiction.xyz/wf.html）通过邮箱验证完成注册，再回到 App 登录';

// 事务内抛出的业务错误：统一转换为对应 HTTP 状态码与文案
class AuthFlowError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AuthFlowError';
    this.status = status;
  }
}

function sanitizeAssistantHistory(rawHistory) {
  if (!Array.isArray(rawHistory)) return [];
  const cleaned = [];
  let totalChars = 0;
  for (const message of rawHistory.slice(-MAX_SITE_ASSISTANT_HISTORY_LENGTH)) {
    const role = message?.role === 'assistant' ? 'assistant' : 'user';
    const content = String(message?.content || '').trim().slice(0, MAX_SITE_ASSISTANT_MESSAGE_LENGTH);
    if (!content) continue;
    // Prevent assistant-turn prefill jailbreaks: history must start with user and never stack assistant turns.
    if (role === 'assistant' && (!cleaned.length || cleaned[cleaned.length - 1].role === 'assistant')) {
      continue;
    }
    if (totalChars + content.length > MAX_SITE_ASSISTANT_HISTORY_TOTAL_CHARS) break;
    totalChars += content.length;
    cleaned.push({ role, content });
  }
  return cleaned;
}

function registerAuthAssistantRoutes(app, ctx) {
  const {
    db,
    provider,
    resolvedSiteRoot,
    authLimiter,
    assistantLimiter,
    captchaLimiter,
    emailCodeLimiter,
    mailProvider,
    resolvedRequireRegisterEmail,
    resolvedRequireEmailBinding,
    needsEmailBinding,
    resolvedMaxRegPerIp24h,
    assistantInFlight,
    deleteSession,
    assistantCacheKey,
    getCachedAssistantAnswer,
    cacheAssistantAnswer,
    cookieSameSite,
    cookieSecure,
    cookieDomain,
    requireSession,
    requireAuth,
    getCreatorWorkspace,
    getHomeOverview,
    getFlowSummary,
    writerLockTimeoutHours,
    getInkBalance,
    getUserPreferences,
  } = ctx;

  const timeAgo = (ms) => formatBeijingTime(new Date(Date.now() - ms));
  const timeAhead = (ms) => formatBeijingTime(new Date(Date.now() + ms));
  const hashIp = (req) => hashAuthToken(clientIp(req), 'ip');
  const hashEmailCode = (code) => hashAuthToken(String(code || '').trim(), 'email-code');
  const hashCaptchaAnswer = (answer) => hashAuthToken(String(answer || '').trim().toUpperCase(), 'captcha');

  function countRecentRegistrations(ipHash) {
    return db
      .prepare('SELECT COUNT(*) AS c FROM auth_registration_ips WHERE ip_hash = ? AND created_at > ?')
      .get(ipHash, timeAgo(REGISTRATION_WINDOW_MS)).c;
  }

  function latestUsableCode(emailNormalized, purpose) {
    return db
      .prepare(`SELECT id, code_hash, attempts, expires_at, consumed_at
                FROM email_verification_codes
                WHERE email_normalized = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > ?
                ORDER BY created_at DESC, rowid DESC
                LIMIT 1`)
      .get(emailNormalized, purpose, nowIso());
  }

  // 校验邮件验证码；错误累增 attempts，满 5 次即失效
  function verifyEmailCode(emailNormalized, purpose, rawCode) {
    const row = latestUsableCode(emailNormalized, purpose);
    if (!row || row.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
      return { ok: false, status: 400, error: EMAIL_CODE_INVALID };
    }
    if (!timingSafeHashEqual(hashEmailCode(rawCode), row.code_hash)) {
      db.prepare('UPDATE email_verification_codes SET attempts = attempts + 1 WHERE id = ?').run(row.id);
      return { ok: false, status: 400, error: EMAIL_CODE_WRONG };
    }
    return { ok: true, row };
  }

  function consumeCodeRow(id, timestamp) {
    const result = db
      .prepare('UPDATE email_verification_codes SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL')
      .run(timestamp, id);
    return result.changes === 1;
  }

  // 图形验证码一次性消费：无论答案对错立即作废，杜绝同一张图形码被重放爆破
  function consumeCaptcha(captchaId, captchaAnswer) {
    const id = String(captchaId || '').trim();
    if (!id) return { ok: false, error: CAPTCHA_ERROR };
    const row = db
      .prepare('SELECT id, answer_hash, expires_at, consumed_at FROM auth_captchas WHERE id = ?')
      .get(id);
    if (!row || row.consumed_at) return { ok: false, error: CAPTCHA_ERROR };
    const consumed = db
      .prepare('UPDATE auth_captchas SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL')
      .run(nowIso(), id);
    if (consumed.changes !== 1) return { ok: false, error: CAPTCHA_ERROR };
    if (row.expires_at < nowIso()) return { ok: false, error: CAPTCHA_ERROR };
    if (!timingSafeHashEqual(hashCaptchaAnswer(captchaAnswer), row.answer_hash)) {
      return { ok: false, error: CAPTCHA_ERROR };
    }
    return { ok: true };
  }

  function clearSessionCookies(res) {
    res.clearCookie('wf_sid', { httpOnly: true, sameSite: cookieSameSite, secure: cookieSecure });
    if (cookieDomain) {
      res.clearCookie('wf_sid', { httpOnly: true, sameSite: cookieSameSite, secure: cookieSecure, domain: cookieDomain });
    }
  }

  function mapUniqueConstraintError(error) {
    const message = String(error?.message || '');
    if (/email_normalized/i.test(message)) return { status: 409, error: EMAIL_ALREADY_BOUND };
    if (/username/i.test(message)) return { status: 409, error: '用户名已存在' };
    return { status: 409, error: '账号信息冲突，请更换用户名或邮箱后重试' };
  }

  app.get('/wf/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'wf-server',
      aiProvider: provider.name,
      aiModel: provider.model || '',
      aiReasoningEffort: provider.reasoningEffort || '',
      worldbooks: false,
      worldbookArchiveOnly: true,
      paca: true,
      assistant: true,
      writingDrafts: true,
      collaborationRooms: true,
      creatorCommunity: true,
      collaborationTeams: true,
      creatorWorkspace: true,
      creatorNotifications: true,
      collaborationRecruitmentBoard: true,
      paragraphComments: true,
      continuationRevisions: true,
      projectSubscriptions: true,
      writingAwards: true,
      emailAuth: true,
      writingPractice: true,
      inkPerks: true,
      writerLockTimeoutHours,
    });
  });

  app.get('/wf/api/auth/config', (_req, res) => {
    res.json({
      ok: true,
      requireRegisterEmail: resolvedRequireRegisterEmail,
      requireEmailBinding: resolvedRequireEmailBinding,
      emailConfigured: Boolean(mailProvider.configured),
      maxRegistrationsPerIp24h: resolvedMaxRegPerIp24h,
    });
  });

  app.get('/wf/api/auth/captcha', captchaLimiter, (req, res) => {
    const now = nowIso();
    db.prepare('DELETE FROM auth_captchas WHERE expires_at < ?').run(now);
    const { code, svgDataUrl } = generateSvgCaptcha();
    const captchaId = uuidv4();
    db.prepare(`INSERT INTO auth_captchas (id, answer_hash, ip_hash, expires_at, consumed_at, created_at)
                VALUES (?, ?, ?, ?, NULL, ?)`)
      .run(captchaId, hashCaptchaAnswer(code), hashIp(req), timeAhead(CAPTCHA_TTL_MS), now);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, captchaId, svgDataUrl });
  });

  app.post('/wf/api/auth/email/send-code', emailCodeLimiter, asyncHandler(async (req, res) => {
    const purpose = String(req.body?.purpose || '').trim();
    if (!EMAIL_PURPOSES.has(purpose)) return fail(res, 400, '验证码用途无效');
    if (purpose === 'bind_email' && !req.user) return fail(res, 401, '请先登录');

    const ipHash = hashIp(req);
    const captcha = consumeCaptcha(req.body?.captchaId, req.body?.captchaAnswer);
    if (!captcha.ok) return fail(res, 400, captcha.error);

    // 找回密码不限制白名单，避免未来白名单调整影响老用户找回；其余用途强制主流邮箱
    const normalized = normalizeEmailAddress(req.body?.email, { enforceWhitelist: purpose !== 'reset_password' });
    if (!normalized.ok) return fail(res, 400, normalized.error);
    const { email, emailNormalized } = normalized;

    let username = '';
    if (purpose === 'register') {
      if (countRecentRegistrations(ipHash) >= resolvedMaxRegPerIp24h) return fail(res, 429, IP_REGISTRATION_LIMIT);
      const taken = db.prepare('SELECT id FROM users WHERE email_normalized = ?').get(emailNormalized);
      if (taken) return fail(res, 409, EMAIL_ALREADY_BOUND);
    } else if (purpose === 'bind_email') {
      const me = db.prepare('SELECT id, email_normalized FROM users WHERE id = ? AND deleted_at IS NULL').get(req.user.id);
      if (!me) return fail(res, 401, '请先登录');
      if (me.email_normalized) return fail(res, 409, EMAIL_ALREADY_BOUND_SELF);
      const taken = db
        .prepare('SELECT id FROM users WHERE email_normalized = ? AND id <> ?')
        .get(emailNormalized, req.user.id);
      if (taken) return fail(res, 409, EMAIL_TAKEN_BY_OTHER);
      username = req.user.username;
    } else {
      const user = db
        .prepare('SELECT id, username FROM users WHERE email_normalized = ? AND deleted_at IS NULL')
        .get(emailNormalized);
      if (!user) return fail(res, 404, EMAIL_NOT_FOUND);
      username = user.username;
    }

    // 发送频控：同 (邮箱, 用途) 60 秒 1 次；同邮箱 1 小时 5 次；同 IP 1 小时 10 次
    const recentSamePurpose = db.prepare(`SELECT COUNT(*) AS c FROM email_verification_codes
        WHERE email_normalized = ? AND purpose = ? AND created_at > ?`)
      .get(emailNormalized, purpose, timeAgo(SEND_COOLDOWN_SECONDS * 1000)).c;
    if (recentSamePurpose > 0) return fail(res, 429, '验证码发送过于频繁，请 60 秒后再试');
    const recentEmail = db.prepare('SELECT COUNT(*) AS c FROM email_verification_codes WHERE email_normalized = ? AND created_at > ?')
      .get(emailNormalized, timeAgo(60 * 60 * 1000)).c;
    if (recentEmail >= MAX_SENDS_PER_EMAIL_PER_HOUR) return fail(res, 429, '该邮箱获取验证码过于频繁，请 1 小时后再试');
    const recentIp = db.prepare('SELECT COUNT(*) AS c FROM email_verification_codes WHERE ip_hash = ? AND created_at > ?')
      .get(ipHash, timeAgo(60 * 60 * 1000)).c;
    if (recentIp >= MAX_SENDS_PER_IP_PER_HOUR) return fail(res, 429, '当前网络获取验证码过于频繁，请 1 小时后再试');

    if (!mailProvider.configured) return fail(res, 503, MAIL_NOT_READY);

    const code = String(crypto.randomInt(100000, 1000000));
    const codeId = uuidv4();
    const createdAt = nowIso();
    db.prepare(`INSERT INTO email_verification_codes
        (id, email_normalized, email_raw, purpose, code_hash, attempts, ip_hash, expires_at, consumed_at, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?, NULL, ?)`)
      .run(codeId, emailNormalized, email, purpose, hashEmailCode(code), ipHash, timeAhead(EMAIL_CODE_TTL_MS), createdAt);

    try {
      await mailProvider.sendVerificationEmail({ to: email, code, purpose, username });
    } catch (error) {
      // 发信失败必须删掉刚插入的记录，避免用户被 60 秒冷却卡住
      db.prepare('DELETE FROM email_verification_codes WHERE id = ?').run(codeId);
      console.error('[WF auth] verification email send failed:', error?.message || String(error));
      return fail(res, 503, MAIL_SEND_FAILED);
    }

    return res.json({ ok: true, cooldownSeconds: SEND_COOLDOWN_SECONDS });
  }));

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
      console.error('[WF assistant] knowledge scan failed:', error?.message || String(error));
      return fail(res, 503, '助手知识库暂时不可用');
    }
  });

  app.post('/wf/api/assistant/chat', assistantLimiter, asyncHandler(async (req, res) => {
    try {
      const question = String(req.body?.question || '').trim();
      if (!question) return fail(res, 400, '请输入你的问题');
      if (checkMaxLength(res, question, MAX_SITE_ASSISTANT_QUESTION_LENGTH, '问题')) return;
      if (typeof provider.answerSiteAssistant !== 'function' &&
          typeof provider.answerSiteAssistantWithMeta !== 'function') {
        return fail(res, 503, 'AI 助手暂时不可用');
      }

      const history = sanitizeAssistantHistory(req.body?.history);
      const android = /(?:^|\s)WanderingFictionAndroid(?:\/|$)/.test(req.get('user-agent') || '');
      const knowledge = getSiteKnowledge(resolvedSiteRoot, { android, statTtlMs: 10_000 });
      const rawPath = req.body?.page?.path || req.body?.currentPath || '/';
      const resolvedPage = resolveKnownPage(knowledge, rawPath);
      const currentPath = resolvedPage.path;
      const currentTitle = resolvedPage.title;

      const cacheKey = history.length
        ? ''
        : assistantCacheKey(knowledge.version, currentPath, currentTitle, android, question);
      let answer = cacheKey ? getCachedAssistantAnswer(cacheKey) : '';
      let cached = Boolean(answer);
      let isFallback = false;

      if (!answer) {
        let pending = cacheKey ? assistantInFlight.get(cacheKey) : null;
        if (!pending) {
          const invoke = typeof provider.answerSiteAssistantWithMeta === 'function'
            ? provider.answerSiteAssistantWithMeta({
              question,
              currentPath,
              currentTitle,
              android,
              history,
              knowledge: knowledge.text,
              knowledgeVersion: knowledge.version,
            })
            : Promise.resolve(provider.answerSiteAssistant({
              question,
              currentPath,
              currentTitle,
              android,
              history,
              knowledge: knowledge.text,
              knowledgeVersion: knowledge.version,
            })).then((value) => ({ answer: value, fallback: false }));

          pending = Promise.resolve(invoke).then((resObj) => ({
            answer: normalizeAssistantAnswer(resObj?.answer).slice(0, MAX_SITE_ASSISTANT_ANSWER_LENGTH),
            fallback: Boolean(resObj?.fallback),
          }));
          if (cacheKey) assistantInFlight.set(cacheKey, pending);
        } else {
          cached = true;
        }

        try {
          const settled = await pending;
          answer = settled.answer;
          isFallback = settled.fallback;
          if (cacheKey && answer && !isFallback) cacheAssistantAnswer(cacheKey, answer);
        } finally {
          if (cacheKey && assistantInFlight.get(cacheKey) === pending) {
            assistantInFlight.delete(cacheKey);
          }
        }
      }
      if (!answer) return fail(res, 503, 'AI 助手暂时没有返回内容');

      return res.json({
        answer,
        provider: isFallback ? 'fallback' : provider.name,
        knowledgeVersion: knowledge.version,
        cached: isFallback ? false : cached,
      });
    } catch (error) {
      console.error('[WF assistant] request failed:', error?.message || String(error));
      return fail(res, 503, 'AI 助手暂时不可用，请稍后再试');
    }
  }));

  app.post('/wf/api/auth/register', authLimiter, asyncHandler(async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!username || username.length < 2) return fail(res, 400, '用户名至少 2 个字符');
    if (checkMaxLength(res, username, MAX_USERNAME_LENGTH, '用户名')) return;
    if (!isValidUsername(username)) return fail(res, 400, '用户名包含不支持的控制字符');
    if (password.length < 6) return fail(res, 400, '密码至少 6 位');
    if (checkMaxLength(res, password, MAX_PASSWORD_LENGTH, '密码')) return;
    if (checkMaxPasswordBytes(res, password, '密码')) return;

    const existed = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existed) return fail(res, 409, '用户名已存在');

    const rawEmail = String(req.body?.email || '').trim();
    const emailCode = String(req.body?.emailCode || '').trim();
    const strictEmail = resolvedRequireRegisterEmail === true || Boolean(rawEmail) || Boolean(emailCode);
    // 注册只授予普通用户权限。管理员任命走独立的受保护流程。
    const role = 'user';

    if (!strictEmail) {
      const hash = await bcrypt.hash(password, 12);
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
    }

    if (!rawEmail || !emailCode) {
      const userAgent = String(req.get('user-agent') || '');
      if (/WanderingFictionAndroid/.test(userAgent)) return fail(res, 400, ANDROID_REGISTER_HINT);
      return fail(res, 400, '请填写主流邮箱并输入 6 位邮件验证码');
    }

    const normalized = normalizeEmailAddress(rawEmail, { enforceWhitelist: true });
    if (!normalized.ok) return fail(res, 400, normalized.error);

    const ipHash = hashIp(req);
    if (countRecentRegistrations(ipHash) >= resolvedMaxRegPerIp24h) return fail(res, 429, IP_REGISTRATION_LIMIT);

    const verified = verifyEmailCode(normalized.emailNormalized, 'register', emailCode);
    if (!verified.ok) return fail(res, verified.status, verified.error);

    const hash = await bcrypt.hash(password, 12);
    const userId = uuidv4();
    const createdAt = nowIso();
    const registerTx = db.transaction(() => {
      if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
        throw new AuthFlowError(409, '用户名已存在');
      }
      if (db.prepare('SELECT id FROM users WHERE email_normalized = ?').get(normalized.emailNormalized)) {
        throw new AuthFlowError(409, EMAIL_ALREADY_BOUND);
      }
      if (countRecentRegistrations(ipHash) >= resolvedMaxRegPerIp24h) {
        throw new AuthFlowError(429, IP_REGISTRATION_LIMIT);
      }
      if (!consumeCodeRow(verified.row.id, createdAt)) {
        throw new AuthFlowError(400, EMAIL_CODE_INVALID);
      }
      db.prepare(`INSERT INTO users (id, username, password_hash, role, created_at, deleted_at, email, email_normalized, email_verified_at)
                  VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`)
        .run(userId, username, hash, role, createdAt, normalized.email, normalized.emailNormalized, createdAt);
      db.prepare('INSERT INTO auth_registration_ips (id, ip_hash, user_id, created_at) VALUES (?, ?, ?, ?)')
        .run(uuidv4(), ipHash, userId, createdAt);
    });

    try {
      registerTx.immediate();
    } catch (error) {
      if (error instanceof AuthFlowError) return fail(res, error.status, error.message);
      if (isUniqueConstraintError(error)) {
        const mapped = mapUniqueConstraintError(error);
        return fail(res, mapped.status, mapped.error);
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
    const selectUser = `SELECT id, username, password_hash, role, email, email_normalized
                        FROM users WHERE %s = ? AND deleted_at IS NULL`;
    let user = db.prepare(selectUser.replace('%s', 'username')).get(username);
    if (!user && username.includes('@')) {
      // 支持直接用已绑定邮箱登录（含大小写与 + 别名形式）
      const normalized = normalizeEmailAddress(username, { enforceWhitelist: false });
      if (normalized.ok) {
        user = db.prepare(selectUser.replace('%s', 'email_normalized')).get(normalized.emailNormalized);
      }
    }
    const passwordMatched = await bcrypt.compare(
      password,
      user ? user.password_hash : DUMMY_PASSWORD_HASH
    );

    if (!user || !passwordMatched) {
      return fail(res, 401, '用户名或密码错误');
    }
    // Do not revive an old identity if the account changed during bcrypt.
    const current = db.prepare(selectUser.replace('%s', 'id')).get(user.id);
    if (!current || user.password_hash !== current.password_hash || user.role !== current.role)
      return fail(res, 409, '账号状态已变化，请重新登录');
    user = current;

    const previousSid = req.cookies?.wf_sid;
    if (previousSid) deleteSession.run(previousSid);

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

    const sessionUser = {
      id: user.id,
      username: user.username,
      role: user.role,
      emailBound: Boolean(user.email_normalized),
      emailMasked: user.email ? maskEmail(user.email) : null,
    };
    return res.json({
      ok: true,
      user: sessionUser,
      ...sessionPermissions(db, sessionUser),
      emailBindRequired: needsEmailBinding(sessionUser),
    });
  }));

  app.post('/wf/api/auth/password/reset', authLimiter, asyncHandler(async (req, res) => {
    const rawEmail = String(req.body?.email || '').trim();
    const emailCode = String(req.body?.emailCode || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!rawEmail || !emailCode) return fail(res, 400, '请填写邮箱并输入 6 位邮件验证码');
    if (newPassword.length < 6) return fail(res, 400, '密码至少 6 位');
    if (checkMaxLength(res, newPassword, MAX_PASSWORD_LENGTH, '密码')) return;
    if (checkMaxPasswordBytes(res, newPassword, '密码')) return;

    const normalized = normalizeEmailAddress(rawEmail, { enforceWhitelist: false });
    if (!normalized.ok) return fail(res, 400, normalized.error);

    const user = db
      .prepare('SELECT id, username FROM users WHERE email_normalized = ? AND deleted_at IS NULL')
      .get(normalized.emailNormalized);
    if (!user) return fail(res, 404, EMAIL_NOT_FOUND);

    const verified = verifyEmailCode(normalized.emailNormalized, 'reset_password', emailCode);
    if (!verified.ok) return fail(res, verified.status, verified.error);

    const hash = await bcrypt.hash(newPassword, 12);
    const resetTx = db.transaction(() => {
      if (!consumeCodeRow(verified.row.id, nowIso())) {
        throw new AuthFlowError(400, EMAIL_CODE_INVALID);
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
      // 重置密码后清理该账号全部旧登录会话
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    });
    try {
      resetTx.immediate();
    } catch (error) {
      if (error instanceof AuthFlowError) return fail(res, error.status, error.message);
      throw error;
    }

    clearSessionCookies(res);
    return res.json({ ok: true, username: user.username });
  }));

  app.post('/wf/api/auth/email/bind', requireSession, authLimiter, asyncHandler(async (req, res) => {
    const rawEmail = String(req.body?.email || '').trim();
    const emailCode = String(req.body?.emailCode || '').trim();
    if (!rawEmail || !emailCode) return fail(res, 400, '请填写主流邮箱并输入 6 位邮件验证码');

    const normalized = normalizeEmailAddress(rawEmail, { enforceWhitelist: true });
    if (!normalized.ok) return fail(res, 400, normalized.error);

    const verified = verifyEmailCode(normalized.emailNormalized, 'bind_email', emailCode);
    if (!verified.ok) return fail(res, verified.status, verified.error);

    const bindTx = db.transaction(() => {
      const me = db.prepare('SELECT id, email_normalized FROM users WHERE id = ? AND deleted_at IS NULL').get(req.user.id);
      if (!me) throw new AuthFlowError(401, '请先登录');
      if (me.email_normalized) throw new AuthFlowError(409, EMAIL_ALREADY_BOUND_SELF);
      const taken = db
        .prepare('SELECT id FROM users WHERE email_normalized = ? AND id <> ?')
        .get(normalized.emailNormalized, req.user.id);
      if (taken) throw new AuthFlowError(409, EMAIL_TAKEN_BY_OTHER);
      if (!consumeCodeRow(verified.row.id, nowIso())) {
        throw new AuthFlowError(400, EMAIL_CODE_INVALID);
      }
      db.prepare('UPDATE users SET email = ?, email_normalized = ?, email_verified_at = ? WHERE id = ?')
        .run(normalized.email, normalized.emailNormalized, nowIso(), req.user.id);
    });
    try {
      bindTx.immediate();
    } catch (error) {
      if (error instanceof AuthFlowError) return fail(res, error.status, error.message);
      if (isUniqueConstraintError(error)) return fail(res, 409, EMAIL_TAKEN_BY_OTHER);
      throw error;
    }

    return res.json({ ok: true, emailBound: true, emailMasked: maskEmail(normalized.email) });
  }));

  app.post('/wf/api/auth/logout', (req, res) => {
    const sid = req.cookies?.wf_sid;
    if (sid) deleteSession.run(sid);
    // 即使 cookie 已过期/失效，也始终清除全域与 host-only 两种形态的 cookie
    clearSessionCookies(res);
    res.json({ ok: true });
  });

  app.get('/wf/api/auth/me', (req, res) => {
    if (!req.user) return res.json({ loggedIn: false });
    const permissions = sessionPermissions(db, req.user);
    const emailBindRequired = needsEmailBinding(req.user);
    // A blocked account can still identify itself to submit an appeal.
    if (emailBindRequired || permissions.ban) {
      return res.json({ loggedIn: true, user: req.user, unreadCount: 0, emailBindRequired, ...permissions });
    }
    cleanMessageData(db);
    const unread = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND is_read = 0').get(req.user.id).c;
    const payload = {
      loggedIn: true,
      user: req.user,
      ...permissions,
      unreadCount: unread,
      emailBindRequired: false,
      inkBalance: getInkBalance(req.user.id),
      preferences: getUserPreferences(req.user.id),
    };
    if (req.query.overview === '1') payload.overview = getHomeOverview(req.user.id);
    return res.json(payload);
  });

  app.get('/wf/api/creator/workspace', requireAuth, (req, res) => {
    cleanMessageData(db);
    return res.set('Cache-Control', 'no-store').json({ workspace: getCreatorWorkspace(req.user, req.query.view) });
  });

  app.get('/wf/api/flow/summary', requireAuth, (req, res) => {
    cleanMessageData(db);
    return res.json({ flow: getFlowSummary(req.user) });
  });
}

module.exports = { registerAuthAssistantRoutes };
