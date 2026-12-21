#!/usr/bin/env node
'use strict';

// 邮箱唯一认证专项回归：白名单 / 别名归一化 / 图形验证码一次性消费 / 强制邮箱注册 /
// 用户名与邮箱双登录 / 忘记账号密码 / 存量老账号绑定邮箱 / 普通用户强制绑定与管理员豁免 / 真实本地 TCP SMTP 发信。

const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');

const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { createEmailProvider } = require('../aliyun-backend/email-provider');
const { formatBeijingTime } = require('../aliyun-backend/wf-shared');
const {
  normalizeEmailAddress,
  maskEmail,
  generateSvgCaptcha,
  hashAuthToken,
  timingSafeHashEqual,
  CAPTCHA_CHARSET,
} = require('../aliyun-backend/email-auth');

const REPO_ROOT = path.resolve(__dirname, '..');
const SVG_DATA_URL_PREFIX = 'data:image/svg+xml;base64,';

function ipHeader(ip) {
  return { 'X-Real-IP': ip };
}

function beijingOffset(ms) {
  return formatBeijingTime(new Date(Date.now() + ms));
}

async function request(baseUrl, routePath, options = {}) {
  const { method = 'GET', body, headers = {} } = options;
  const response = await fetch(baseUrl + routePath, {
    method,
    headers: Object.assign(body ? { 'Content-Type': 'application/json' } : {}, headers),
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  const rawCookie = (response.headers.get('set-cookie') || '').split(';')[0];
  return {
    response,
    status: response.status,
    data,
    cookie: rawCookie.startsWith('wf_sid=') ? rawCookie : '',
  };
}

// 模拟人工识别图形码：从返回的 SVG 中读出 4 个字符
function solveCaptcha(svgDataUrl) {
  assert.ok(svgDataUrl.startsWith(SVG_DATA_URL_PREFIX), 'svgDataUrl 前缀');
  const svg = Buffer.from(svgDataUrl.slice(SVG_DATA_URL_PREFIX.length), 'base64').toString('utf8');
  const chars = [];
  const pattern = /<text[^>]*>([^<])<\/text>/g;
  let match = pattern.exec(svg);
  while (match) {
    chars.push(match[1]);
    match = pattern.exec(svg);
  }
  assert.equal(chars.length, 4, '图形验证码应为 4 位字符');
  return chars.join('');
}

function testPureHelpers() {
  // 白名单拦截：临时邮箱 / 非主流域名
  for (const rejected of ['user@temp-mail.org', 'user@10minutemail.com', 'user@mailinator.com', 'user@example.com']) {
    const result = normalizeEmailAddress(rejected);
    assert.equal(result.ok, false, rejected + ' 应被白名单拦截');
    assert.match(result.error, /仅支持主流邮箱/);
  }
  for (const accepted of ['user@qq.com', 'user@163.com', 'user@126.com', 'user@gmail.com', 'user@outlook.com', 'user@icloud.com', 'user@aliyun.com', 'user@139.com']) {
    assert.equal(normalizeEmailAddress(accepted).ok, true, accepted + ' 应在白名单内');
  }
  // 找回密码等场景可显式关闭白名单
  assert.equal(normalizeEmailAddress('user@temp-mail.org', { enforceWhitelist: false }).ok, true);
  // 自定义白名单
  assert.equal(normalizeEmailAddress('user@corp.example', { allowedDomains: ['corp.example'] }).ok, true);
  assert.equal(normalizeEmailAddress('user@qq.com', { allowedDomains: ['corp.example'] }).ok, false);

  // 别名归一化：+ 后缀剥离、Gmail 点号剥离、googlemail 归一
  assert.equal(normalizeEmailAddress('  Alice+Tag@QQ.com  ').emailNormalized, 'alice@qq.com');
  assert.equal(normalizeEmailAddress('alice+1@outlook.com').emailNormalized, 'alice@outlook.com');
  assert.equal(normalizeEmailAddress('u.s.e.r+x@googlemail.com').emailNormalized, 'user@gmail.com');
  assert.equal(normalizeEmailAddress('a.b.c@gmail.com').emailNormalized, 'abc@gmail.com');
  assert.equal(normalizeEmailAddress('user@googlemail.com').emailNormalized, 'user@gmail.com');
  assert.equal(normalizeEmailAddress('Alice+Tag@QQ.com').email, 'alice+tag@qq.com');
  assert.equal(normalizeEmailAddress('Alice+Tag@QQ.com').domain, 'qq.com');

  // 格式错误
  for (const bad of ['', '   ', 'no-at-sign', 'a@b', 'a b@qq.com', '@qq.com', 'a@', '+@qq.com', 'a@@qq.com', 'a..b@qq.com', 'x'.repeat(121) + '@qq.com']) {
    assert.equal(normalizeEmailAddress(bad).ok, false, JSON.stringify(bad) + ' 应判为非法邮箱');
  }

  // 脱敏
  assert.equal(maskEmail('alice@qq.com'), 'al***@qq.com');
  assert.equal(maskEmail('a@qq.com'), 'a***@qq.com');
  assert.equal(maskEmail(''), null);
  assert.equal(maskEmail(null), null);

  // 图形验证码
  const captcha = generateSvgCaptcha();
  assert.equal(captcha.code.length, 4);
  for (const ch of captcha.code) assert.ok(CAPTCHA_CHARSET.includes(ch), '字符集无歧义');
  assert.ok(captcha.svg.includes('<svg') && captcha.svg.includes('</svg>'));
  assert.ok(captcha.svgDataUrl.startsWith(SVG_DATA_URL_PREFIX));
  assert.equal(
    Buffer.from(captcha.svgDataUrl.slice(SVG_DATA_URL_PREFIX.length), 'base64').toString('utf8'),
    captcha.svg
  );
  assert.equal(solveCaptcha(captcha.svgDataUrl), captcha.code);

  // 哈希：同值同 scope 相等，跨 scope 不等
  assert.ok(timingSafeHashEqual(hashAuthToken('123456', 'email-code'), hashAuthToken('123456', 'email-code')));
  assert.ok(!timingSafeHashEqual(hashAuthToken('123456', 'email-code'), hashAuthToken('123457', 'email-code')));
  assert.ok(!timingSafeHashEqual(hashAuthToken('123456', 'email-code'), hashAuthToken('123456', 'captcha')));
  assert.ok(!timingSafeHashEqual(hashAuthToken('123456', 'email-code'), ''));

  // 发信器模式识别
  const disabled = createEmailProvider({});
  assert.equal(disabled.name, 'disabled');
  assert.equal(disabled.configured, false);
  const mock = createEmailProvider({ WF_EMAIL_PROVIDER: 'mock' });
  assert.equal(mock.name, 'mock');
  assert.equal(mock.configured, true);
  assert.ok(Array.isArray(mock.sentEmails));
  const auto = createEmailProvider({ WF_SMTP_HOST: 'smtp.qq.com', WF_SMTP_USER: 'bot@qq.com', WF_SMTP_PASS: 'secret' });
  assert.equal(auto.name, 'smtp');
  assert.equal(auto.configured, true);
}

async function runHttpFlows() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-email-auth-'));
  const db = openDatabase(path.join(tmpDir, 'email-auth.db'));
  runMigrations(db);
  const mailProvider = createEmailProvider({ WF_EMAIL_PROVIDER: 'mock' });
  const app = createApp({
    db,
    aiProvider: { name: 'test' },
    emailProvider: mailProvider,
    requireRegisterEmail: true,
    maxRegistrationsPerIp24h: 2,
    siteRoot: REPO_ROOT,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = 'http://127.0.0.1:' + server.address().port;

  const IP_UNIT = '10.20.0.1';
  const IP_REG = '10.20.1.1';
  const IP_GMAIL = '10.20.2.1';
  const IP_CAP = '10.20.3.1';
  const IP_RESET = '10.20.4.1';
  const IP_BIND = '10.20.5.1';
  const IP_LOGIN = '10.20.6.1';

  async function newCaptcha(ip) {
    const res = await request(baseUrl, '/wf/api/auth/captcha', { headers: ipHeader(ip) });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.ok(res.data.captchaId, '应返回 captchaId');
    assert.ok(String(res.data.svgDataUrl || '').startsWith(SVG_DATA_URL_PREFIX), '应返回 svgDataUrl');
    return { id: res.data.captchaId, answer: solveCaptcha(res.data.svgDataUrl) };
  }

  async function sendCode(ip, email, purpose, cookie) {
    const captcha = await newCaptcha(ip);
    const headers = ipHeader(ip);
    if (cookie) headers.Cookie = cookie;
    return request(baseUrl, '/wf/api/auth/email/send-code', {
      method: 'POST',
      headers,
      body: { email, purpose, captchaId: captcha.id, captchaAnswer: captcha.answer },
    });
  }

  function lastMail() {
    const mail = mailProvider.sentEmails[mailProvider.sentEmails.length - 1];
    assert.ok(mail, '应已发送邮件');
    return mail;
  }

  function insertCode(emailNormalized, purpose, code) {
    db.prepare(
      'INSERT INTO email_verification_codes (id, email_normalized, email_raw, purpose, code_hash, attempts, ip_hash, expires_at, consumed_at, created_at)' +
      ' VALUES (?, ?, ?, ?, ?, 0, ?, ?, NULL, ?)'
    ).run(
      'injected-' + Math.random().toString(36).slice(2),
      emailNormalized,
      emailNormalized,
      purpose,
      hashAuthToken(code, 'email-code'),
      hashAuthToken('injected-ip', 'ip'),
      beijingOffset(10 * 60 * 1000),
      formatBeijingTime(new Date())
    );
  }

  try {
    // ── 健康检查与配置 ──
    const health = await request(baseUrl, '/wf/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.emailAuth, true);
    const config = await request(baseUrl, '/wf/api/auth/config');
    assert.equal(config.status, 200);
    assert.equal(config.data.requireRegisterEmail, true);
    assert.equal(config.data.requireEmailBinding, true);
    assert.equal(config.data.emailConfigured, true);
    assert.equal(config.data.maxRegistrationsPerIp24h, 2);

    // ── 白名单拦截（send-code 层） ──
    const blocked = await sendCode(IP_UNIT, 'someone@temp-mail.org', 'register');
    assert.equal(blocked.status, 400);
    assert.match(blocked.data.error, /仅支持主流邮箱/);

    // ── 图形验证码：一次性消费、错一次即作废、禁止重放 ──
    const captcha = await newCaptcha(IP_UNIT);
    const wrongAnswer = captcha.answer === 'ZZZZ' ? 'YYYY' : 'ZZZZ';
    const wrongCaptcha = await request(baseUrl, '/wf/api/auth/email/send-code', {
      method: 'POST',
      headers: ipHeader(IP_UNIT),
      body: { email: 'probe@qq.com', purpose: 'register', captchaId: captcha.id, captchaAnswer: wrongAnswer },
    });
    assert.equal(wrongCaptcha.status, 400);
    assert.equal(wrongCaptcha.data.error, '图形验证码错误或已过期，请刷新重试');
    const replay = await request(baseUrl, '/wf/api/auth/email/send-code', {
      method: 'POST',
      headers: ipHeader(IP_UNIT),
      body: { email: 'probe@qq.com', purpose: 'register', captchaId: captcha.id, captchaAnswer: captcha.answer },
    });
    assert.equal(replay.status, 400, '同一 captchaId 重放必须被拒');
    assert.equal(replay.data.error, '图形验证码错误或已过期，请刷新重试');
    const unknownCaptcha = await request(baseUrl, '/wf/api/auth/email/send-code', {
      method: 'POST',
      headers: ipHeader(IP_UNIT),
      body: { email: 'probe@qq.com', purpose: 'register', captchaId: 'not-a-real-id', captchaAnswer: 'ABCD' },
    });
    assert.equal(unknownCaptcha.status, 400);

    // ── 强制邮箱注册：缺邮箱 / 安卓专属引导 ──
    const missingEmail = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      headers: ipHeader(IP_REG),
      body: { username: 'alice', password: 'password123' },
    });
    assert.equal(missingEmail.status, 400);
    assert.equal(missingEmail.data.error, '请填写主流邮箱并输入 6 位邮件验证码');

    const androidRegister = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      headers: Object.assign(ipHeader(IP_REG), { 'User-Agent': 'WanderingFictionAndroid/1.1.26' }),
      body: { username: 'alice', password: 'password123' },
    });
    assert.equal(androidRegister.status, 400);
    assert.match(androidRegister.data.error, /wanderingfiction\.xyz\/wf\.html/);
    assert.match(androidRegister.data.error, /再回到 App 登录/);

    // ── 发码 + 60 秒冷却 ──
    const firstSend = await sendCode(IP_REG, 'alice@qq.com', 'register');
    assert.equal(firstSend.status, 200, JSON.stringify(firstSend.data));
    assert.equal(firstSend.data.cooldownSeconds, 60);
    const registerMail = lastMail();
    assert.equal(registerMail.to, 'alice@qq.com');
    assert.equal(registerMail.subject, '【流浪小说】注册邮箱验证码');
    assert.equal(registerMail.purpose, 'register');
    assert.match(registerMail.code, /^\d{6}$/);
    assert.ok(registerMail.text.includes(registerMail.code));
    assert.ok(registerMail.text.includes('10 分钟'));

    const cooldown = await sendCode(IP_REG, 'alice@qq.com', 'register');
    assert.equal(cooldown.status, 429);
    assert.match(cooldown.data.error, /60 秒/);

    // ── 错误邮件验证码计数满 5 次即作废 ──
    const wrongCode = registerMail.code === '000000' ? '111111' : '000000';
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const bad = await request(baseUrl, '/wf/api/auth/register', {
        method: 'POST',
        headers: ipHeader(IP_REG),
        body: { username: 'alice', password: 'password123', email: 'alice@qq.com', emailCode: wrongCode },
      });
      assert.equal(bad.status, 400, '第 ' + attempt + ' 次错误验证码');
      assert.equal(bad.data.error, '邮件验证码错误');
    }
    const deadCode = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      headers: ipHeader(IP_REG),
      body: { username: 'alice', password: 'password123', email: 'alice@qq.com', emailCode: registerMail.code },
    });
    assert.equal(deadCode.status, 400);
    assert.equal(deadCode.data.error, '邮件验证码无效或已过期，请重新获取');

    // 绕过 60 秒冷却（测试内直接回拨上一条记录的创建时间）后重新发码
    db.prepare("UPDATE email_verification_codes SET created_at = ? WHERE email_normalized = 'alice@qq.com' AND purpose = 'register'")
      .run(beijingOffset(-2 * 60 * 1000));
    const secondSend = await sendCode(IP_REG, 'alice@qq.com', 'register');
    assert.equal(secondSend.status, 200, JSON.stringify(secondSend.data));
    const secondCode = lastMail().code;

    const registered = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      headers: ipHeader(IP_REG),
      body: { username: 'alice', password: 'password123', email: 'alice@qq.com', emailCode: secondCode },
    });
    assert.equal(registered.status, 200, JSON.stringify(registered.data));
    assert.equal(registered.data.role, 'user');
    const aliceRow = db.prepare('SELECT email, email_normalized, email_verified_at FROM users WHERE username = ?').get('alice');
    assert.equal(aliceRow.email, 'alice@qq.com');
    assert.equal(aliceRow.email_normalized, 'alice@qq.com');
    assert.ok(aliceRow.email_verified_at);

    // 已消费验证码不可复用
    const reuse = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      headers: ipHeader(IP_REG),
      body: { username: 'alice_two', password: 'password123', email: 'alice@qq.com', emailCode: secondCode },
    });
    assert.equal(reuse.status, 400);

    // ── + 别名二次注册同一邮箱 → 409 ──
    const aliasSend = await sendCode(IP_REG, 'alice+tag@qq.com', 'register');
    assert.equal(aliasSend.status, 409);
    assert.match(aliasSend.data.error, /该邮箱已绑定账号/);
    insertCode('alice@qq.com', 'register', '654321');
    const aliasRegister = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      headers: ipHeader(IP_REG),
      body: { username: 'alice_alias', password: 'password123', email: 'ALICE+other@QQ.com', emailCode: '654321' },
    });
    assert.equal(aliasRegister.status, 409);
    assert.match(aliasRegister.data.error, /该邮箱已绑定账号/);

    // ── Gmail 点号 / googlemail 变体同样唯一 ──
    const gmailSend = await sendCode(IP_GMAIL, 'b.o.b@gmail.com', 'register');
    assert.equal(gmailSend.status, 200, JSON.stringify(gmailSend.data));
    const gmailCode = lastMail().code;
    const gmailRegister = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      headers: ipHeader(IP_GMAIL),
      body: { username: 'bob', password: 'password123', email: 'b.o.b@gmail.com', emailCode: gmailCode },
    });
    assert.equal(gmailRegister.status, 200, JSON.stringify(gmailRegister.data));
    assert.equal(db.prepare('SELECT email_normalized FROM users WHERE username = ?').get('bob').email_normalized, 'bob@gmail.com');
    for (const variant of ['bob@gmail.com', 'b.o.b+alias@gmail.com', 'bob@googlemail.com']) {
      const dup = await sendCode(IP_GMAIL, variant, 'register');
      assert.equal(dup.status, 409, variant + ' 应被判定为同一邮箱');
    }

    // ── 单 IP 24 小时注册上限（默认 2 个） ──
    for (const pair of [['cap_one', 'cap1@163.com'], ['cap_two', 'cap2@126.com']]) {
      const send = await sendCode(IP_CAP, pair[1], 'register');
      assert.equal(send.status, 200, JSON.stringify(send.data));
      const code = lastMail().code;
      const reg = await request(baseUrl, '/wf/api/auth/register', {
        method: 'POST',
        headers: ipHeader(IP_CAP),
        body: { username: pair[0], password: 'password123', email: pair[1], emailCode: code },
      });
      assert.equal(reg.status, 200, JSON.stringify(reg.data));
    }
    const overLimitSend = await sendCode(IP_CAP, 'cap3@qq.com', 'register');
    assert.equal(overLimitSend.status, 429);
    assert.match(overLimitSend.data.error, /24 小时内注册账号数已达上限/);
    const overLimitRegister = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      headers: ipHeader(IP_CAP),
      body: { username: 'cap_three', password: 'password123', email: 'cap3@qq.com', emailCode: '123456' },
    });
    assert.equal(overLimitRegister.status, 429);

    // ── 用户名 / 已绑定邮箱（含大小写与别名形式）双登录 ──
    for (const identifier of ['alice', 'alice@qq.com', 'ALICE@QQ.COM', 'alice+tag@qq.com']) {
      const login = await request(baseUrl, '/wf/api/auth/login', {
        method: 'POST',
        headers: ipHeader(IP_LOGIN),
        body: { username: identifier, password: 'password123' },
      });
      assert.equal(login.status, 200, identifier + ' 应可登录：' + JSON.stringify(login.data));
      assert.equal(login.data.user.username, 'alice');
      assert.equal(login.data.user.emailBound, true);
      assert.equal(login.data.user.emailMasked, 'al***@qq.com');
      assert.equal(login.data.user.email, undefined, '登录响应不应直出完整邮箱');
    }
    const badPassword = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_LOGIN),
      body: { username: 'alice@qq.com', password: 'wrongpassword' },
    });
    assert.equal(badPassword.status, 401);
    const unknownEmail = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_LOGIN),
      body: { username: 'nobody@qq.com', password: 'password123' },
    });
    assert.equal(unknownEmail.status, 401);

    // ── 忘记账号与重置密码全链路 ──
    const carolSend = await sendCode(IP_RESET, 'carol@163.com', 'register');
    assert.equal(carolSend.status, 200, JSON.stringify(carolSend.data));
    const carolReg = await request(baseUrl, '/wf/api/auth/register', {
      method: 'POST',
      headers: ipHeader(IP_RESET),
      body: { username: 'carol', password: 'oldpassword', email: 'carol@163.com', emailCode: lastMail().code },
    });
    assert.equal(carolReg.status, 200, JSON.stringify(carolReg.data));
    const carolLogin = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_RESET),
      body: { username: 'carol', password: 'oldpassword' },
    });
    assert.equal(carolLogin.status, 200);
    const oldCookie = carolLogin.cookie;
    assert.ok(oldCookie.startsWith('wf_sid='));

    const resetSend = await sendCode(IP_RESET, 'carol@163.com', 'reset_password');
    assert.equal(resetSend.status, 200, JSON.stringify(resetSend.data));
    const resetMail = lastMail();
    assert.equal(resetMail.subject, '【流浪小说】找回账号与重置密码');
    assert.equal(resetMail.purpose, 'reset_password');
    assert.equal(resetMail.username, 'carol');
    assert.ok(resetMail.text.includes('carol'), '找回邮件应写明用户名');
    assert.ok(resetMail.text.includes(resetMail.code), '找回邮件应包含 6 位验证码');

    const unknownReset = await sendCode(IP_RESET, 'nobody-here@163.com', 'reset_password');
    assert.equal(unknownReset.status, 404);
    assert.match(unknownReset.data.error, /未找到绑定该邮箱的账号/);

    const wrongResetCode = await request(baseUrl, '/wf/api/auth/password/reset', {
      method: 'POST',
      headers: ipHeader(IP_RESET),
      body: { email: 'carol@163.com', emailCode: resetMail.code === '000000' ? '111111' : '000000', newPassword: 'newpassword' },
    });
    assert.equal(wrongResetCode.status, 400);
    assert.equal(wrongResetCode.data.error, '邮件验证码错误');

    const reset = await request(baseUrl, '/wf/api/auth/password/reset', {
      method: 'POST',
      headers: ipHeader(IP_RESET),
      body: { email: 'carol@163.com', emailCode: resetMail.code, newPassword: 'newpassword' },
    });
    assert.equal(reset.status, 200, JSON.stringify(reset.data));
    assert.equal(reset.data.username, 'carol');

    const oldPasswordLogin = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_RESET),
      body: { username: 'carol', password: 'oldpassword' },
    });
    assert.equal(oldPasswordLogin.status, 401, '旧密码必须失效');

    const sessionAfterReset = await request(baseUrl, '/wf/api/auth/me', { headers: { Cookie: oldCookie } });
    assert.equal(sessionAfterReset.data.loggedIn, false, '旧登录 Cookie 会话必须立即失效');
    const protectedAfterReset = await request(baseUrl, '/wf/api/creator/workspace', { headers: { Cookie: oldCookie } });
    assert.equal(protectedAfterReset.status, 401);

    const newPasswordLogin = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_RESET),
      body: { username: 'carol', password: 'newpassword' },
    });
    assert.equal(newPasswordLogin.status, 200, JSON.stringify(newPasswordLogin.data));

    // ── 普通用户必须绑定邮箱，管理员按数据库中的当前角色豁免 ──
    const legacyHash = await bcrypt.hash('legacypass', 12);
    for (const [id, username, role] of [
      ['legacy-user-1', 'legacy_user', 'user'],
      ['legacy-user-2', 'legacy_user_two', 'user'],
      ['legacy-admin-1', 'legacy_admin', 'admin'],
    ]) {
      db.prepare('INSERT INTO users (id, username, password_hash, role, created_at, deleted_at) VALUES (?, ?, ?, ?, ?, NULL)')
        .run(id, username, legacyHash, role, formatBeijingTime(new Date()));
    }

    const BUSINESS_ROUTES = [
      '/wf/api/projects',
      '/wf/api/practice/history',
      '/wf/api/life/tree',
      '/wf/api/community/profile',
      '/wf/api/creator/workspace',
      '/wf/api/messages',
    ];
    const ANDROID_UA = 'WanderingFictionAndroid/1.1.26';

    async function assertBlockedByEmailGate(cookie, ip, routes, label) {
      for (const route of routes) {
        const res = await request(baseUrl, route, { headers: Object.assign({ Cookie: cookie }, ipHeader(ip)) });
        assert.equal(res.status, 403, label + ' 访问 ' + route + ' 应被门禁拦截：' + JSON.stringify(res.data));
        assert.equal(res.data.code, 'EMAIL_BIND_REQUIRED', label + ' ' + route + ' 应返回 EMAIL_BIND_REQUIRED');
        assert.equal(res.data.error, '请先绑定主流邮箱后再使用本站功能');
      }
    }

    async function assertBusinessAllowed(cookie, ip, routes, label) {
      for (const route of routes) {
        const res = await request(baseUrl, route, { headers: Object.assign({ Cookie: cookie }, ipHeader(ip)) });
        assert.equal(res.status, 200, label + ' 访问 ' + route + ' 应返回 200：' + JSON.stringify(res.data));
      }
    }

    async function assertAndroidBlocked(cookie, route, label) {
      const res = await request(baseUrl, route, { headers: { Cookie: cookie, 'User-Agent': ANDROID_UA } });
      assert.equal(res.status, 403, label + ' 安卓端访问 ' + route + ' 应被门禁拦截');
      assert.equal(res.data.code, 'EMAIL_BIND_REQUIRED');
      assert.match(res.data.error, /wanderingfiction\.xyz\/wf\.html/);
      assert.match(res.data.error, /再回到 App 使用/);
    }

    const legacyLogin = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_BIND),
      body: { username: 'legacy_user', password: 'legacypass', role: 'admin' },
    });
    assert.equal(legacyLogin.status, 200, JSON.stringify(legacyLogin.data));
    assert.equal(legacyLogin.data.user.role, 'user', '登录请求不能指定管理员身份');
    assert.equal(legacyLogin.data.user.emailBound, false);
    assert.equal(legacyLogin.data.user.emailMasked, null);
    assert.equal(legacyLogin.data.emailBindRequired, true, '登录响应应提示必须先绑定邮箱');
    const legacyCookie = legacyLogin.cookie;
    const legacyMe = await request(baseUrl, '/wf/api/auth/me', { headers: { Cookie: legacyCookie } });
    assert.equal(legacyMe.data.loggedIn, true);
    assert.equal(legacyMe.data.user.emailBound, false);
    assert.equal(legacyMe.data.emailBindRequired, true);
    assert.equal(legacyMe.data.unreadCount, 0, '未绑定期间不得暴露业务未读数');
    assert.equal(legacyMe.data.user.email, undefined, 'me 接口不应直出完整邮箱');

    const gatedHome = await request(baseUrl, '/wf/api/auth/me?overview=1', { headers: { Cookie: legacyCookie } });
    assert.deepEqual(gatedHome.data, legacyMe.data, '未绑定账号不得读取首页进度');

    // 业务接口一律 403；管理员接口先过邮箱门禁再判角色
    await assertBlockedByEmailGate(legacyCookie, IP_BIND, [...BUSINESS_ROUTES, '/wf/api/admin/users'], '存量普通用户');
    await assertAndroidBlocked(legacyCookie, '/wf/api/projects', '存量普通用户');
    await assertAndroidBlocked(legacyCookie, '/wf/api/creator/workspace', '存量普通用户');

    // 白名单：未绑定期间仍可取图形码、发绑定验证码、绑定邮箱
    const unboundCaptcha = await request(baseUrl, '/wf/api/auth/captcha', { headers: ipHeader(IP_BIND) });
    assert.equal(unboundCaptcha.status, 200, JSON.stringify(unboundCaptcha.data));
    assert.ok(unboundCaptcha.data.captchaId, '未绑定用户应能获取图形验证码');

    const anonymousBindSend = await sendCode(IP_BIND, 'legacy@qq.com', 'bind_email');
    assert.equal(anonymousBindSend.status, 401);

    const bindSend = await sendCode(IP_BIND, 'legacy@qq.com', 'bind_email', legacyCookie);
    assert.equal(bindSend.status, 200, JSON.stringify(bindSend.data));
    const bindMail = lastMail();
    assert.equal(bindMail.subject, '【流浪小说】账号绑定邮箱验证码');
    assert.ok(bindMail.text.includes('legacy_user'));
    const bind = await request(baseUrl, '/wf/api/auth/email/bind', {
      method: 'POST',
      headers: Object.assign(ipHeader(IP_BIND), { Cookie: legacyCookie }),
      body: { email: 'legacy@qq.com', emailCode: bindMail.code },
    });
    assert.equal(bind.status, 200, JSON.stringify(bind.data));
    assert.equal(bind.data.emailBound, true);
    assert.equal(bind.data.emailMasked, 'le***@qq.com');

    const boundMe = await request(baseUrl, '/wf/api/auth/me', { headers: { Cookie: legacyCookie } });
    assert.equal(boundMe.data.user.emailBound, true);
    assert.equal(boundMe.data.user.emailMasked, 'le***@qq.com');
    assert.equal(boundMe.data.emailBindRequired, false);
    assert.equal(boundMe.data.user.email, undefined);
    await assertBusinessAllowed(legacyCookie, IP_BIND, BUSINESS_ROUTES, '已绑定的普通用户');
    const userAdminAccess = await request(baseUrl, '/wf/api/admin/users', { headers: { Cookie: legacyCookie } });
    assert.equal(userAdminAccess.status, 403);
    assert.equal(userAdminAccess.data.error, '仅管理员可操作');

    // 已绑定后不可换绑 / 解绑
    const rebindSend = await sendCode(IP_BIND, 'other@qq.com', 'bind_email', legacyCookie);
    assert.equal(rebindSend.status, 409);
    assert.match(rebindSend.data.error, /绑定后不可更换或解绑/);
    insertCode('other@qq.com', 'bind_email', '654321');
    const rebind = await request(baseUrl, '/wf/api/auth/email/bind', {
      method: 'POST',
      headers: Object.assign(ipHeader(IP_BIND), { Cookie: legacyCookie }),
      body: { email: 'other@qq.com', emailCode: '654321' },
    });
    assert.equal(rebind.status, 409);
    assert.match(rebind.data.error, /绑定后不可更换或解绑/);

    // 绑定他人已用邮箱 → 409
    const secondLegacyLogin = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_BIND),
      body: { username: 'legacy_user_two', password: 'legacypass' },
    });
    assert.equal(secondLegacyLogin.status, 200);
    const secondCookie = secondLegacyLogin.cookie;
    const takenSend = await sendCode(IP_BIND, 'alice@qq.com', 'bind_email', secondCookie);
    assert.equal(takenSend.status, 409);
    assert.equal(takenSend.data.error, '该邮箱已被其他账号绑定');
    insertCode('alice@qq.com', 'bind_email', '654321');
    const takenBind = await request(baseUrl, '/wf/api/auth/email/bind', {
      method: 'POST',
      headers: Object.assign(ipHeader(IP_BIND), { Cookie: secondCookie }),
      body: { email: 'alice@qq.com', emailCode: '654321' },
    });
    assert.equal(takenBind.status, 409);
    assert.equal(takenBind.data.error, '该邮箱已被其他账号绑定');

    // 绑定后可用邮箱登录
    const legacyEmailLogin = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_BIND),
      body: { username: 'legacy@qq.com', password: 'legacypass' },
    });
    assert.equal(legacyEmailLogin.status, 200, JSON.stringify(legacyEmailLogin.data));
    assert.equal(legacyEmailLogin.data.user.username, 'legacy_user');
    assert.equal(legacyEmailLogin.data.emailBindRequired, false);

    // ── 管理员无需绑定即可使用业务和管理接口，邮箱状态仍如实返回 ──
    const adminLogin = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_BIND),
      body: { username: 'legacy_admin', password: 'legacypass' },
    });
    assert.equal(adminLogin.status, 200, JSON.stringify(adminLogin.data));
    assert.equal(adminLogin.data.user.role, 'admin');
    assert.equal(adminLogin.data.user.emailBound, false);
    assert.equal(adminLogin.data.user.emailMasked, null);
    assert.equal(adminLogin.data.emailBindRequired, false);
    const adminCookie = adminLogin.cookie;

    const adminMe = await request(baseUrl, '/wf/api/auth/me?overview=1', { headers: { Cookie: adminCookie } });
    assert.equal(adminMe.data.loggedIn, true);
    assert.deepEqual(adminMe.data.user, adminLogin.data.user);
    assert.equal(adminMe.data.emailBindRequired, false);
    assert.ok(adminMe.data.overview && adminMe.data.preferences, '管理员应正常获得首页概览与偏好');

    const ADMIN_ROUTES = [...BUSINESS_ROUTES, '/wf/api/admin/users'];
    await assertBusinessAllowed(adminCookie, IP_BIND, ADMIN_ROUTES, '未绑定的管理员');
    const androidHeaders = { Cookie: adminCookie, 'User-Agent': ANDROID_UA };
    const androidMe = await request(baseUrl, '/wf/api/auth/me', { headers: androidHeaders });
    assert.equal(androidMe.data.emailBindRequired, false);
    assert.equal((await request(baseUrl, '/wf/api/admin/users', { headers: androidHeaders })).status, 200);

    // 同一个会话中角色变动后，下一次请求应立即遵循新角色的规则。
    const setRole = db.prepare("UPDATE users SET role = ? WHERE id = 'legacy-admin-1'");
    setRole.run('user');
    const downgraded = await request(baseUrl, '/wf/api/auth/me?overview=1', { headers: { Cookie: adminCookie } });
    assert.equal(downgraded.data.emailBindRequired, true);
    assert.equal(downgraded.data.overview, undefined);
    await assertBlockedByEmailGate(adminCookie, IP_BIND, ['/wf/api/projects', '/wf/api/admin/users'], '已降为普通用户');
    setRole.run('admin');
    const promoted = await request(baseUrl, '/wf/api/auth/me', { headers: { Cookie: adminCookie } });
    assert.equal(promoted.data.emailBindRequired, false);
    await assertBusinessAllowed(adminCookie, IP_BIND, ['/wf/api/projects', '/wf/api/admin/users'], '恢复管理员角色');

    // 未绑定期间仍可退出登录，切换其他账号
    const adminLogout = await request(baseUrl, '/wf/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    assert.equal(adminLogout.status, 200);
    const adminAfterLogout = await request(baseUrl, '/wf/api/auth/me', { headers: { Cookie: adminCookie } });
    assert.equal(adminAfterLogout.data.loggedIn, false, '退出后旧 Cookie 必须失效');

    const adminRelogin = await request(baseUrl, '/wf/api/auth/login', {
      method: 'POST',
      headers: ipHeader(IP_BIND),
      body: { username: 'legacy_admin', password: 'legacypass' },
    });
    assert.equal(adminRelogin.status, 200, JSON.stringify(adminRelogin.data));
    assert.equal(adminRelogin.data.emailBindRequired, false);
    const adminCookie2 = adminRelogin.cookie;

    const adminBindSend = await sendCode(IP_BIND, 'legacyadmin@163.com', 'bind_email', adminCookie2);
    assert.equal(adminBindSend.status, 200, JSON.stringify(adminBindSend.data));
    const adminBindMail = lastMail();
    assert.equal(adminBindMail.subject, '【流浪小说】账号绑定邮箱验证码');
    assert.ok(adminBindMail.text.includes('legacy_admin'));
    const adminBind = await request(baseUrl, '/wf/api/auth/email/bind', {
      method: 'POST',
      headers: Object.assign(ipHeader(IP_BIND), { Cookie: adminCookie2 }),
      body: { email: 'legacyadmin@163.com', emailCode: adminBindMail.code },
    });
    assert.equal(adminBind.status, 200, JSON.stringify(adminBind.data));
    assert.equal(adminBind.data.emailBound, true);
    assert.equal(adminBind.data.emailMasked, 'le***@163.com');

    const adminBoundMe = await request(baseUrl, '/wf/api/auth/me', { headers: { Cookie: adminCookie2 } });
    assert.equal(adminBoundMe.data.emailBindRequired, false);
    assert.equal(adminBoundMe.data.user.emailBound, true);
    assert.equal(adminBoundMe.data.user.emailMasked, 'le***@163.com');
    await assertBusinessAllowed(adminCookie2, IP_BIND, ADMIN_ROUTES, '已绑定的管理员');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ── 真实本地 TCP SMTP 协议发信 ──
function parseMimeMessage(raw) {
  const splitIndex = raw.indexOf('\r\n\r\n');
  const headerText = raw.slice(0, splitIndex);
  const bodyText = raw.slice(splitIndex + 4);
  const headers = {};
  for (const line of headerText.split('\r\n')) {
    const idx = line.indexOf(':');
    if (idx > 0) headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
  }
  const subjectMatch = String(headers.subject || '').match(/^=\?UTF-8\?B\?(.+)\?=$/);
  const subject = subjectMatch ? Buffer.from(subjectMatch[1], 'base64').toString('utf8') : String(headers.subject || '');
  const body = Buffer.from(bodyText.replace(/\r\n/g, ''), 'base64').toString('utf8');
  return { headers, subject, body };
}

async function runSmtpTest() {
  const received = [];
  const transcripts = [];
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    const transcript = [];
    transcripts.push(transcript);
    let buffer = '';
    let inData = false;
    let dataLines = [];
    let authStage = null;
    const send = (line) => socket.write(line + '\r\n');
    send('220 mock.smtp ESMTP ready');
    socket.on('data', (chunk) => {
      buffer += chunk;
      let index = buffer.indexOf('\r\n');
      while (index >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            received.push(dataLines.join('\r\n'));
            dataLines = [];
            send('250 2.0.0 OK: queued');
          } else {
            dataLines.push(line.startsWith('..') ? line.slice(1) : line);
          }
          index = buffer.indexOf('\r\n');
          continue;
        }
        transcript.push(line);
        if (authStage === 'user') {
          transcript.push('AUTH-USER=' + Buffer.from(line, 'base64').toString('utf8'));
          authStage = 'pass';
          send('334 UGFzc3dvcmQ6');
          index = buffer.indexOf('\r\n');
          continue;
        }
        if (authStage === 'pass') {
          transcript.push('AUTH-PASS=' + Buffer.from(line, 'base64').toString('utf8'));
          authStage = null;
          send('235 2.7.0 Authentication successful');
          index = buffer.indexOf('\r\n');
          continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO')) {
          send('250-mock.smtp');
          send('250-AUTH LOGIN PLAIN');
          send('250 SIZE 10485760');
        } else if (upper.startsWith('AUTH LOGIN')) {
          authStage = 'user';
          send('334 VXNlcm5hbWU6');
        } else if (upper.startsWith('AUTH PLAIN')) {
          send('235 2.7.0 Authentication successful');
        } else if (upper.startsWith('MAIL FROM')) {
          send('250 2.1.0 Ok');
        } else if (upper.startsWith('RCPT TO')) {
          send('250 2.1.5 Ok');
        } else if (upper === 'DATA') {
          inData = true;
          send('354 End data with <CR><LF>.<CR><LF>');
        } else if (upper === 'QUIT') {
          send('221 2.0.0 Bye');
          socket.end();
        } else {
          send('250 2.0.0 Ok');
        }
        index = buffer.indexOf('\r\n');
      }
    });
    socket.on('error', () => {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const provider = createEmailProvider({
      WF_EMAIL_PROVIDER: 'smtp',
      WF_SMTP_HOST: '127.0.0.1',
      WF_SMTP_PORT: String(port),
      WF_SMTP_SECURE: 'false',
      WF_SMTP_USER: 'bot@example.com',
      WF_SMTP_PASS: 'secret',
    });
    assert.equal(provider.name, 'smtp');
    assert.equal(provider.configured, true);

    await provider.sendVerificationEmail({ to: 'reader@qq.com', code: '482913', purpose: 'register', username: '' });
    await provider.sendVerificationEmail({ to: 'reader@qq.com', code: '905176', purpose: 'reset_password', username: '夜航员' });

    assert.equal(received.length, 2, '应真实通过 TCP 收到两封邮件');
    const first = parseMimeMessage(received[0]);
    assert.equal(first.subject, '【流浪小说】注册邮箱验证码');
    assert.ok(first.body.includes('482913'), '正文应包含 6 位验证码');
    assert.ok(first.body.includes('流浪小说'), '中文正文不应乱码');
    assert.match(String(first.headers['content-type'] || ''), /text\/plain; charset=UTF-8/);
    assert.equal(String(first.headers['content-transfer-encoding'] || '').toLowerCase(), 'base64');
    assert.equal(first.headers.to, 'reader@qq.com');
    assert.match(String(first.headers.from || ''), /=\?UTF-8\?B\?/);

    const second = parseMimeMessage(received[1]);
    assert.equal(second.subject, '【流浪小说】找回账号与重置密码');
    assert.ok(second.body.includes('夜航员'), '找回邮件应包含中文用户名');
    assert.ok(second.body.includes('905176'));

    const transcript = transcripts[0] || [];
    assert.ok(transcript.some((line) => line.startsWith('EHLO')), '应发送 EHLO');
    assert.ok(transcript.includes('AUTH LOGIN'), '应走 AUTH LOGIN');
    assert.ok(transcript.includes('AUTH-USER=bot@example.com'));
    assert.ok(transcript.includes('AUTH-PASS=secret'));
    assert.ok(transcript.some((line) => line.startsWith('MAIL FROM:<bot@example.com>')));
    assert.ok(transcript.some((line) => line.startsWith('RCPT TO:<reader@qq.com>')));
    assert.ok(transcript.includes('DATA'));
    assert.ok(transcript.includes('QUIT'));

    // 未配置时必须抛出可识别的错误码
    const disabled = createEmailProvider({});
    await assert.rejects(
      () => disabled.sendVerificationEmail({ to: 'reader@qq.com', code: '123456', purpose: 'register' }),
      (error) => error && error.code === 'EMAIL_NOT_CONFIGURED'
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function main() {
  testPureHelpers();
  console.log('email auth unit checks passed');
  await runHttpFlows();
  console.log('email auth HTTP flows passed');
  await runSmtpTest();
  console.log('real local TCP SMTP delivery passed');
  console.log('email auth test passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
