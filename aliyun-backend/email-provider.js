'use strict';

// 纯原生 SMTP 邮件发送器（零第三方依赖，仅用 Node.js 内置 net / tls）。
// 支持 465 SSL/TLS 直连、587 STARTTLS 升级、本地无 TLS 测试 SMTP，以及 mock 模式（自动化测试断言用）。

const net = require('net');
const tls = require('tls');

const SMTP_TIMEOUT_MS = 15 * 1000;
const MOCK_SENT_LIMIT = 200;
const DEFAULT_EHLO_NAME = 'wanderingfiction.xyz';
const LOCAL_SMTP_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

class EmailNotConfiguredError extends Error {
  constructor(message = '邮件发信服务未配置') {
    super(message);
    this.name = 'EmailNotConfiguredError';
    this.code = 'EMAIL_NOT_CONFIGURED';
  }
}

function buildVerificationEmail({ code, purpose, username }) {
  const safeCode = String(code || '').trim();
  const safeUsername = String(username || '').trim();
  if (purpose === 'reset_password') {
    return {
      subject: '【流浪小说】找回账号与重置密码',
      text: [
        '你好：',
        '',
        '你正在通过邮箱找回流浪小说账号并重置密码。',
        `该邮箱关联的用户名：${safeUsername || '（未找到用户名）'}`,
        `本次 6 位重置验证码：${safeCode}`,
        '验证码 10 分钟内有效，请勿泄露给他人。',
        '重置成功后，旧密码与全部已登录设备都会立即失效，请使用新密码登录。',
        '如果这不是你本人的操作，请忽略本邮件。',
        '',
        '—— 流浪小说',
      ].join('\n'),
    };
  }
  if (purpose === 'bind_email') {
    return {
      subject: '【流浪小说】账号绑定邮箱验证码',
      text: [
        '你好：',
        '',
        `你正在为账号「${safeUsername || '当前账号'}」绑定唯一找回邮箱。`,
        `本次 6 位绑定验证码：${safeCode}`,
        '验证码 10 分钟内有效，请勿泄露给他人。',
        '绑定后邮箱不可更换或解绑，并可用于找回用户名与重置密码。',
        '如果这不是你本人的操作，请忽略本邮件。',
        '',
        '—— 流浪小说',
      ].join('\n'),
    };
  }
  return {
    subject: '【流浪小说】注册邮箱验证码',
    text: [
      '你好：',
      '',
      '你正在注册流浪小说账号。',
      `本次 6 位邮箱验证码：${safeCode}`,
      '验证码 10 分钟内有效，请勿泄露给他人。',
      '一个邮箱只能绑定一个账号；如已有账号，请直接登录或使用“忘记账号或密码”找回。',
      '如果这不是你本人的操作，请忽略本邮件。',
      '',
      '—— 流浪小说',
    ].join('\n'),
  };
}

function buildEventDigestEmail({ username, items = [], siteUrl = 'https://wanderingfiction.xyz', unsubscribeUrl = '' } = {}) {
  const safeName = String(username || '').trim() || '笔友';
  const base = String(siteUrl || 'https://wanderingfiction.xyz').replace(/\/+$/, '');
  const list = Array.isArray(items) ? items : [];
  const hasHandoff = list.some((item) => item.kind === 'handoff');
  const subject = hasHandoff
    ? `【流浪地】有笔友向你递笔（共 ${list.length} 条新动态）`
    : list.length === 1
      ? `【流浪地】${String(list[0].title || '站内有新动态').slice(0, 40)}`
      : `【流浪地】你在流浪地有 ${list.length} 条新动态`;

  const lines = [
    `${safeName}，你好：`,
    '',
    '以下为你近期的站内新动态：',
    '',
  ];
  list.slice(0, 12).forEach((item, index) => {
    const title = String(item.title || '').trim();
    const summary = String(item.summary || '').trim();
    lines.push(`${index + 1}. ${title ? `【${title}】` : ''}${summary}`);
    if (item.projectId) {
      const target = item.targetId ? `&line=${encodeURIComponent(item.targetId)}` : '';
      lines.push(`   直达查看：${base}/wf.html?project=${encodeURIComponent(item.projectId)}${target}`);
    }
  });
  if (list.length > 12) {
    lines.push(`……以及其余 ${list.length - 12} 条动态，可在站内消息中心查看。`);
  }
  lines.push(
    '',
    `前往流浪地：${base}/wf.html`,
    '',
    '—— 流浪地 WanderingFiction',
  );
  if (unsubscribeUrl) {
    lines.push(`如不想再收到互动回访邮件，可一键退订：${unsubscribeUrl}`);
  }
  return { subject, text: lines.join('\n') };
}

function buildWeeklyLetterEmail({
  username,
  weekLabel = '',
  stats = {},
  closingNote = '',
  siteUrl = 'https://wanderingfiction.xyz',
  unsubscribeUrl = '',
} = {}) {
  const safeName = String(username || '').trim() || '笔友';
  const base = String(siteUrl || 'https://wanderingfiction.xyz').replace(/\/+$/, '');
  const novelWords = Number(stats.novelWords || 0);
  const novelSegments = Number(stats.novelSegments || 0);
  const subscribedUpdates = Number(stats.subscribedUpdates || 0);
  const practiceAttempts = Number(stats.practiceAttempts || 0);
  const practiceInk = Number(stats.practiceInk || 0);
  const lifeActiveDays = Number(stats.lifeActiveDays || 0);
  const lifeDoneCount = Number(stats.lifeDoneCount || 0);
  const lifeMilestones = Array.isArray(stats.lifeMilestones) ? stats.lifeMilestones : [];

  const subject = `【流浪周笺】${weekLabel ? `${weekLabel} · ` : ''}写下故事，也写下这一周`;
  const lines = [
    `${safeName}，见字如晤：`,
    '',
    `这一周（${weekLabel || '近 7 天'}），你在流浪地留下的足迹如下：`,
    '',
    `· 流浪小说：写下 ${novelWords} 个有效字（${novelSegments} 段正文）${subscribedUpdates > 0 ? `；追更的作品新增了 ${subscribedUpdates} 段续写` : ''}`,
    `· 练笔工坊：完成 ${practiceAttempts} 稿练习${practiceInk > 0 ? `，收获 ${practiceInk} 墨滴` : ''}`,
    `· 人生进度条：活跃 ${lifeActiveDays} 天，完成 ${lifeDoneCount} 件事项${lifeMilestones.length ? `，达成里程碑：${lifeMilestones.slice(0, 3).join('、')}` : ''}`,
  ];
  if (closingNote) {
    lines.push('', `案头寄语：${String(closingNote).trim()}`);
  }
  lines.push(
    '',
    `打开流浪地继续新的一周：${base}/`,
    '',
    '—— 流浪地 WanderingFiction',
  );
  if (unsubscribeUrl) {
    lines.push(`如需退订每周「流浪信笺」，可点此一键退订：${unsubscribeUrl}`);
  }
  return { subject, text: lines.join('\n') };
}

function sanitizeHeader(value) {
  return String(value == null ? '' : value).replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim();
}

function encodeSubject(subject) {
  return `=?UTF-8?B?${Buffer.from(String(subject || ''), 'utf8').toString('base64')}?=`;
}

// From 头若带中文显示名，按 RFC 2047 编码显示名，地址部分保持原样
function encodeAddressHeader(value) {
  const raw = sanitizeHeader(value);
  const match = raw.match(/^(.*?)<([^>]+)>\s*$/);
  const address = match ? match[2].trim() : raw;
  const displayName = match ? match[1].trim().replace(/^"|"$/g, '') : '';
  if (!displayName) return `<${address}>`;
  if (/^[\x20-\x7e]+$/.test(displayName)) return `${displayName} <${address}>`;
  return `=?UTF-8?B?${Buffer.from(displayName, 'utf8').toString('base64')}?= <${address}>`;
}

function wrapBase64(base64, width = 76) {
  const lines = [];
  for (let i = 0; i < base64.length; i += width) lines.push(base64.slice(i, i + width));
  return lines;
}

function dotStuff(raw) {
  return raw
    .split('\r\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n');
}

function buildMimeMessage({ from, to, subject, text }) {
  const headers = [
    `From: ${encodeAddressHeader(from)}`,
    `To: ${sanitizeHeader(to)}`,
    `Subject: ${encodeSubject(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    'X-Mailer: WanderingFiction',
  ];
  const body = wrapBase64(Buffer.from(String(text || ''), 'utf8').toString('base64'));
  return `${dotStuff([...headers, '', ...body].join('\r\n'))}\r\n.\r\n`;
}

function extractEnvelopeAddress(from) {
  const raw = sanitizeHeader(from);
  const match = raw.match(/<([^>]+)>/);
  const address = (match ? match[1] : raw).trim();
  return address;
}

function isLocalSmtpHost(host) {
  return LOCAL_SMTP_HOSTS.has(String(host || '').trim().toLowerCase());
}

// ── 最小可用的 SMTP 会话：按行读取并正确处理多行响应（250-... 直到 250 ...） ──
class SmtpSession {
  constructor(socket, timeoutMs = SMTP_TIMEOUT_MS) {
    this.socket = socket;
    this.timeoutMs = timeoutMs;
    this.buffer = '';
    this.lines = [];
    this.waiters = [];
    this.error = null;
    this.onData = (chunk) => this._handleData(chunk);
    this.onError = (err) => this.destroy(err);
    this.onClose = () => this.destroy(new Error('SMTP 连接已关闭'));
    socket.setEncoding('utf8');
    socket.on('data', this.onData);
    socket.on('error', this.onError);
    socket.on('close', this.onClose);
    socket.on('end', this.onClose);
  }

  _handleData(chunk) {
    this.buffer += chunk;
    let index = this.buffer.indexOf('\n');
    while (index >= 0) {
      const line = this.buffer.slice(0, index).replace(/\r$/, '');
      this.buffer = this.buffer.slice(index + 1);
      this.lines.push(line);
      index = this.buffer.indexOf('\n');
    }
    this._flush();
  }

  _takeResponse() {
    for (let i = 0; i < this.lines.length; i += 1) {
      if (/^\d{3}(?: |$)/.test(this.lines[i])) {
        const block = this.lines.splice(0, i + 1);
        const last = block[block.length - 1];
        return { code: Number(last.slice(0, 3)), lines: block };
      }
    }
    return null;
  }

  _flush() {
    while (this.waiters.length) {
      const response = this._takeResponse();
      if (!response) return;
      const waiter = this.waiters.shift();
      clearTimeout(waiter.timer);
      waiter.resolve(response);
    }
  }

  read() {
    if (this.error) return Promise.reject(this.error);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.destroy(new Error('SMTP 响应超时'));
      }, this.timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      this.waiters.push({ resolve, reject, timer });
      this._flush();
    });
  }

  write(command) {
    if (this.error || this.socket.destroyed) throw this.error || new Error('SMTP 连接不可用');
    this.socket.write(`${command}\r\n`);
  }

  writeRaw(data) {
    if (this.error || this.socket.destroyed) throw this.error || new Error('SMTP 连接不可用');
    this.socket.write(data);
  }

  detach() {
    this.socket.removeListener('data', this.onData);
    this.socket.removeListener('error', this.onError);
    this.socket.removeListener('close', this.onClose);
    this.socket.removeListener('end', this.onClose);
    while (this.waiters.length) {
      const waiter = this.waiters.shift();
      clearTimeout(waiter.timer);
      waiter.reject(this.error || new Error('SMTP 会话已切换'));
    }
  }

  destroy(error) {
    if (error && !this.error) this.error = error;
    const failure = this.error || new Error('SMTP 连接已关闭');
    while (this.waiters.length) {
      const waiter = this.waiters.shift();
      clearTimeout(waiter.timer);
      waiter.reject(failure);
    }
    try {
      this.socket.destroy();
    } catch { /* 忽略销毁异常 */ }
  }
}

function openSocket({ host, port, secure, rejectUnauthorized }) {
  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername: host, rejectUnauthorized })
      : net.connect({ host, port });
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(new Error('SMTP 连接超时'));
    }, SMTP_TIMEOUT_MS);
    if (typeof timer.unref === 'function') timer.unref();
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        socket.destroy();
        reject(err);
      } else {
        resolve(socket);
      }
    };
    socket.once('error', finish);
    socket.once(secure ? 'secureConnect' : 'connect', () => finish(null));
  });
}

function parseCapabilities(response) {
  const caps = { auth: [], starttls: false, raw: [] };
  for (const line of response.lines.slice(1)) {
    const text = String(line || '').replace(/^\d{3}[- ]?/, '').trim();
    if (!text) continue;
    caps.raw.push(text);
    const upper = text.toUpperCase();
    if (upper.startsWith('AUTH')) {
      caps.auth.push(...upper.split(/\s+/).slice(1));
    } else if (upper.startsWith('STARTTLS')) {
      caps.starttls = true;
    }
  }
  return caps;
}

function expectResponse(response, allowed, label) {
  if (!allowed.includes(response.code)) {
    throw new Error(`SMTP ${label} 失败（${response.code}）：${response.lines.join(' ')}`);
  }
  return response;
}

async function authLogin(session, user, pass) {
  session.write('AUTH LOGIN');
  const first = await session.read();
  if (first.code !== 334) return false;
  session.write(Buffer.from(String(user), 'utf8').toString('base64'));
  const second = await session.read();
  if (second.code !== 334) return false;
  session.write(Buffer.from(String(pass), 'utf8').toString('base64'));
  const third = await session.read();
  return third.code === 235;
}

async function authPlain(session, user, pass) {
  const token = Buffer.from(`\u0000${user}\u0000${pass}`, 'utf8').toString('base64');
  session.write(`AUTH PLAIN ${token}`);
  const response = await session.read();
  return response.code === 235;
}

async function sendViaSmtp(config, message) {
  let session = null;
  const overallTimer = setTimeout(() => {
    if (session) session.destroy(new Error('SMTP 发送超时'));
  }, SMTP_TIMEOUT_MS);
  if (typeof overallTimer.unref === 'function') overallTimer.unref();

  try {
    const socket = await openSocket(config);
    session = new SmtpSession(socket);
    expectResponse(await session.read(), [220], '连接问候');

    const ehloName = config.ehloName || DEFAULT_EHLO_NAME;
    session.write(`EHLO ${ehloName}`);
    let capabilities = parseCapabilities(expectResponse(await session.read(), [250], 'EHLO'));

    const shouldStartTls = !config.secure &&
      capabilities.starttls &&
      (config.forceStartTls || !isLocalSmtpHost(config.host));
    if (shouldStartTls) {
      session.write('STARTTLS');
      expectResponse(await session.read(), [220], 'STARTTLS');
      const plainSocket = session.socket;
      const tlsSocket = await new Promise((resolve, reject) => {
        const upgraded = tls.connect({
          socket: plainSocket,
          servername: config.host,
          rejectUnauthorized: config.rejectUnauthorized,
        });
        upgraded.once('secureConnect', () => resolve(upgraded));
        upgraded.once('error', reject);
      });
      session.detach();
      session = new SmtpSession(tlsSocket);
      session.write(`EHLO ${ehloName}`);
      capabilities = parseCapabilities(expectResponse(await session.read(), [250], 'EHLO(STARTTLS)'));
    }

    if (config.user) {
      const mechanisms = capabilities.auth;
      const preferLogin = mechanisms.length === 0 || mechanisms.includes('LOGIN');
      let authenticated = false;
      if (preferLogin) authenticated = await authLogin(session, config.user, config.pass);
      if (!authenticated && (mechanisms.includes('PLAIN') || !preferLogin)) {
        authenticated = await authPlain(session, config.user, config.pass);
      }
      if (!authenticated) throw new Error('SMTP 认证失败，请检查 WF_SMTP_USER / WF_SMTP_PASS');
    }

    session.write(`MAIL FROM:<${config.envelopeFrom}>`);
    expectResponse(await session.read(), [250, 251], 'MAIL FROM');
    session.write(`RCPT TO:<${message.to}>`);
    expectResponse(await session.read(), [250, 251], 'RCPT TO');
    session.write('DATA');
    expectResponse(await session.read(), [354], 'DATA');
    session.writeRaw(buildMimeMessage({
      from: config.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
    }));
    expectResponse(await session.read(), [250], '邮件正文投递');
    try {
      session.write('QUIT');
      await session.read();
    } catch { /* QUIT 失败不影响已投递结果 */ }
    return true;
  } finally {
    clearTimeout(overallTimer);
    if (session) session.destroy();
  }
}

function createEmailProvider(env = process.env) {
  const source = env || {};
  const rawMode = String(source.WF_EMAIL_PROVIDER || '').trim().toLowerCase();
  const host = String(source.WF_SMTP_HOST || '').trim();
  const user = String(source.WF_SMTP_USER || '').trim();
  const pass = String(source.WF_SMTP_PASS || '');
  const smtpReady = Boolean(host && user && pass);
  const mode = rawMode === 'mock'
    ? 'mock'
    : (rawMode === 'smtp' || (!rawMode && smtpReady) ? 'smtp' : 'disabled');

  const port = Number(source.WF_SMTP_PORT) > 0 ? Number(source.WF_SMTP_PORT) : 465;
  const rawSecure = String(source.WF_SMTP_SECURE || '').trim().toLowerCase();
  const secure = rawSecure ? rawSecure !== 'false' && rawSecure !== '0' : port === 465;
  const rawStartTls = String(source.WF_SMTP_STARTTLS || '').trim().toLowerCase();
  const forceStartTls = rawStartTls === 'true' || rawStartTls === '1';
  const rawReject = String(source.WF_SMTP_TLS_REJECT_UNAUTHORIZED || '').trim().toLowerCase();
  const rejectUnauthorized = rawReject ? rawReject !== 'false' && rawReject !== '0' : true;
  const from = String(source.WF_SMTP_FROM || '').trim() || (user ? `流浪小说 <${user}>` : '流浪小说 <no-reply@wanderingfiction.xyz>');
  const smtpConfig = {
    host,
    port,
    secure,
    forceStartTls,
    rejectUnauthorized,
    user,
    pass,
    from,
    envelopeFrom: extractEnvelopeAddress(from),
    ehloName: String(source.WF_SMTP_EHLO_NAME || '').trim() || DEFAULT_EHLO_NAME,
  };

  const sentEmails = [];
  async function dispatchEmail(record) {
    if (mode === 'mock') {
      sentEmails.push(record);
      if (sentEmails.length > MOCK_SENT_LIMIT) sentEmails.splice(0, sentEmails.length - MOCK_SENT_LIMIT);
      return { ok: true, provider: 'mock' };
    }
    if (mode === 'smtp') {
      if (!host) throw new EmailNotConfiguredError('SMTP 主机未配置（WF_SMTP_HOST）');
      await sendViaSmtp(smtpConfig, record);
      return { ok: true, provider: 'smtp' };
    }
    throw new EmailNotConfiguredError();
  }

  const provider = {
    name: mode,
    configured: mode !== 'disabled',
    async sendVerificationEmail({ to, code, purpose, username } = {}) {
      const recipient = sanitizeHeader(to);
      if (!recipient) throw new Error('收件邮箱为空');
      const { subject, text } = buildVerificationEmail({ code, purpose, username });
      return dispatchEmail({
        to: recipient,
        subject,
        text,
        code: String(code || ''),
        purpose: String(purpose || 'register'),
        username: String(username || ''),
        sentAt: new Date().toISOString(),
      });
    },
    async sendEmail({ to, subject, text, purpose = 'digest', metadata = null } = {}) {
      const recipient = sanitizeHeader(to);
      if (!recipient) throw new Error('收件邮箱为空');
      return dispatchEmail({
        to: recipient,
        subject: sanitizeHeader(subject),
        text: String(text || ''),
        purpose: String(purpose || 'digest'),
        metadata,
        sentAt: new Date().toISOString(),
      });
    },
  };
  if (mode === 'mock') provider.sentEmails = sentEmails;
  return provider;
}

module.exports = {
  createEmailProvider,
  buildVerificationEmail,
  buildEventDigestEmail,
  buildWeeklyLetterEmail,
  buildMimeMessage,
  EmailNotConfiguredError,
};
