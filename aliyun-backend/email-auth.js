'use strict';

// 邮箱唯一认证工具：主流邮箱白名单、别名归一化去重、脱敏展示、
// 自托管内联 SVG 图形验证码与单向哈希。零第三方依赖，仅使用 Node.js 内置 crypto。

const crypto = require('crypto');

// 注册均需实名手机号或高门槛反滥用的主流邮箱；其余域名一律拒绝，防止临时邮箱批量注册小号。
const DEFAULT_ALLOWED_EMAIL_DOMAINS = Object.freeze([
  'qq.com',
  'foxmail.com',
  'vip.qq.com',
  '163.com',
  '126.com',
  'yeah.net',
  'vip.163.com',
  '188.com',
  'sina.com',
  'sina.cn',
  'sohu.com',
  'aliyun.com',
  '139.com',
  '189.cn',
  'wo.cn',
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'live.cn',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'yahoo.com',
]);

const MAX_EMAIL_LENGTH = 120;
const EMAIL_NOT_ALLOWED_ERROR = '为防止恶意批量注册，仅支持主流邮箱（如 QQ、163/126、Gmail、Outlook、iCloud、阿里云及运营商邮箱）';
const EMAIL_FORMAT_ERROR = '邮箱地址格式不正确';
// 无歧义字符集：去掉 0/O、1/I 等易混字符
const CAPTCHA_CHARSET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CAPTCHA_LENGTH = 4;
const CAPTCHA_WIDTH = 120;
const CAPTCHA_HEIGHT = 40;

const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
const CAPTCHA_TTL_MS = 5 * 60 * 1000;
const EMAIL_CODE_MAX_ATTEMPTS = 5;
const SEND_COOLDOWN_SECONDS = 60;
const MAX_SENDS_PER_EMAIL_PER_HOUR = 5;
const MAX_SENDS_PER_IP_PER_HOUR = 10;
const REGISTRATION_WINDOW_MS = 24 * 60 * 60 * 1000;

const EMAIL_LOCAL_PATTERN = /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/;
const EMAIL_DOMAIN_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

function resolveAllowedEmailDomains(env = process.env) {
  const raw = String((env && env.WF_ALLOWED_EMAIL_DOMAINS) || '').trim();
  if (!raw) return new Set(DEFAULT_ALLOWED_EMAIL_DOMAINS);
  const custom = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return custom.length ? new Set(custom) : new Set(DEFAULT_ALLOWED_EMAIL_DOMAINS);
}

/**
 * 校验邮箱格式并计算唯一性归一化值。
 * - email：用户填写的原小写邮箱，用于实际收信与脱敏展示；
 * - emailNormalized：剥离 + 别名后缀（及 Gmail 点号、googlemail 归一）后的值，用于唯一判重与查找。
 */
function normalizeEmailAddress(rawEmail, { allowedDomains, enforceWhitelist = true } = {}) {
  const email = String(rawEmail == null ? '' : rawEmail).trim().toLowerCase();
  if (!email) return { ok: false, error: '请填写邮箱地址' };
  if (email.length > MAX_EMAIL_LENGTH) {
    return { ok: false, error: `邮箱地址不能超过 ${MAX_EMAIL_LENGTH} 个字符` };
  }
  if (/[\s\u0000-\u001f\u007f]/.test(email)) return { ok: false, error: EMAIL_FORMAT_ERROR };

  const parts = email.split('@');
  if (parts.length !== 2) return { ok: false, error: EMAIL_FORMAT_ERROR };
  const [local, domain] = parts;
  if (!local || local.length > 64 || !EMAIL_LOCAL_PATTERN.test(local)) {
    return { ok: false, error: EMAIL_FORMAT_ERROR };
  }
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return { ok: false, error: EMAIL_FORMAT_ERROR };
  }
  if (!domain || domain.length > 120 || !EMAIL_DOMAIN_PATTERN.test(domain)) {
    return { ok: false, error: EMAIL_FORMAT_ERROR };
  }

  const domains = allowedDomains instanceof Set
    ? allowedDomains
    : new Set(Array.isArray(allowedDomains) ? allowedDomains : resolveAllowedEmailDomains());
  if (enforceWhitelist && !domains.has(domain)) {
    return { ok: false, error: EMAIL_NOT_ALLOWED_ERROR };
  }

  const normalizedDomain = domain === 'googlemail.com' ? 'gmail.com' : domain;
  // 剥离 + 别名后缀，堵死 user+1@qq.com / user+2@outlook.com 无限裂变小号
  let normalizedLocal = local.split('+')[0];
  // Gmail 忽略 local-part 中的点号，额外移除防止 u.s.e.r@gmail.com 绕过唯一性
  if (normalizedDomain === 'gmail.com') normalizedLocal = normalizedLocal.replace(/\./g, '');
  if (!normalizedLocal) return { ok: false, error: EMAIL_FORMAT_ERROR };

  return {
    ok: true,
    email,
    emailNormalized: `${normalizedLocal}@${normalizedDomain}`,
    domain,
  };
}

/** 脱敏展示：alice@qq.com -> al***@qq.com；a@qq.com -> a***@qq.com；空值返回 null */
function maskEmail(email) {
  const raw = String(email == null ? '' : email).trim();
  if (!raw) return null;
  const at = raw.indexOf('@');
  if (at <= 0) return `${raw.slice(0, 1)}***`;
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  const head = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${head}***@${domain}`;
}

function randomCaptchaCode(length = CAPTCHA_LENGTH) {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += CAPTCHA_CHARSET[crypto.randomInt(0, CAPTCHA_CHARSET.length)];
  }
  return code;
}

/**
 * 自托管暗夜活字风 SVG 图形验证码（120x40，零外部依赖）。
 * 前端用 <img src="data:image/svg+xml;base64,..."> 渲染，杜绝 innerHTML XSS。
 */
function generateSvgCaptcha() {
  const code = randomCaptchaCode();
  const palette = ['#e6c896', '#d46a55', '#9c9388'];
  const noise = [];
  for (let i = 0; i < 4; i += 1) {
    const color = palette[crypto.randomInt(0, palette.length)];
    const y1 = crypto.randomInt(4, CAPTCHA_HEIGHT - 4);
    const y2 = crypto.randomInt(4, CAPTCHA_HEIGHT - 4);
    const cx = crypto.randomInt(20, CAPTCHA_WIDTH - 20);
    const cy = crypto.randomInt(0, CAPTCHA_HEIGHT);
    noise.push(
      `<path d="M0 ${y1} Q ${cx} ${cy} ${CAPTCHA_WIDTH} ${y2}" stroke="${color}" stroke-opacity="0.35" stroke-width="1" fill="none" />`
    );
  }
  for (let i = 0; i < 14; i += 1) {
    const color = palette[crypto.randomInt(0, palette.length)];
    noise.push(
      `<circle cx="${crypto.randomInt(2, CAPTCHA_WIDTH - 2)}" cy="${crypto.randomInt(2, CAPTCHA_HEIGHT - 2)}" r="${crypto.randomInt(1, 2)}" fill="${color}" fill-opacity="0.45" />`
    );
  }
  const glyphs = [];
  const slotWidth = (CAPTCHA_WIDTH - 16) / code.length;
  for (let i = 0; i < code.length; i += 1) {
    const color = palette[crypto.randomInt(0, palette.length)];
    const x = Math.round(10 + slotWidth * i + slotWidth / 2);
    const y = crypto.randomInt(25, 30);
    const rotate = crypto.randomInt(-16, 17);
    glyphs.push(
      `<text x="${x}" y="${y}" fill="${color}" font-family="ui-monospace, Menlo, Consolas, monospace" font-size="22" font-weight="700" text-anchor="middle" transform="rotate(${rotate} ${x} ${y})">${code[i]}</text>`
    );
  }
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CAPTCHA_WIDTH}" height="${CAPTCHA_HEIGHT}" viewBox="0 0 ${CAPTCHA_WIDTH} ${CAPTCHA_HEIGHT}" role="img" aria-label="图形验证码">`,
    `<rect x="0.5" y="0.5" width="${CAPTCHA_WIDTH - 1}" height="${CAPTCHA_HEIGHT - 1}" rx="3" fill="#181614" stroke="#3a332c" />`,
    ...noise,
    ...glyphs,
    '</svg>',
  ].join('');
  return {
    code,
    svg,
    svgDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`,
  };
}

/** 单向哈希：验证码、图形码（调用方先统一大写）与客户端 IP 均不落盘明文 */
function hashAuthToken(value, scope = '') {
  const secret = process.env.AUTH_SECRET || 'wf-local-email-auth-secret';
  return crypto
    .createHmac('sha256', secret)
    .update(`${scope}\u0000${String(value == null ? '' : value)}`)
    .digest('hex');
}

function timingSafeHashEqual(hashA, hashB) {
  const a = Buffer.from(String(hashA || ''), 'utf8');
  const b = Buffer.from(String(hashB || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

module.exports = {
  DEFAULT_ALLOWED_EMAIL_DOMAINS,
  EMAIL_NOT_ALLOWED_ERROR,
  MAX_EMAIL_LENGTH,
  CAPTCHA_CHARSET,
  CAPTCHA_LENGTH,
  EMAIL_CODE_TTL_MS,
  CAPTCHA_TTL_MS,
  EMAIL_CODE_MAX_ATTEMPTS,
  SEND_COOLDOWN_SECONDS,
  MAX_SENDS_PER_EMAIL_PER_HOUR,
  MAX_SENDS_PER_IP_PER_HOUR,
  REGISTRATION_WINDOW_MS,
  resolveAllowedEmailDomains,
  normalizeEmailAddress,
  maskEmail,
  generateSvgCaptcha,
  hashAuthToken,
  timingSafeHashEqual,
};
