// WF ↔ SillyTavern 桥接：
// 1) 供 nginx auth_request 调用：用 WF 用户表校验 Basic 认证（用户名/密码）。
// 2) 校验通过后确保 ST 里存在对应账号（不存在则通过 ST 管理 API 自动创建），
//    每个账号拥有独立的 data/<handle>/ 目录，实现用户空间隔离。
// 3) 返回 X-WF-User 头，nginx 转成 Remote-User 传给 ST（sso.autheliaAuth 自动登录）。
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const ST_BASE = (process.env.WF_ST_BASE || 'http://127.0.0.1:8000').replace(/\/$/, '');
const ST_ADMIN_HANDLE = process.env.WF_ST_ADMIN_HANDLE || 'default-user';
const ST_REQUEST_TIMEOUT_MS = 10 * 1000;
const VERIFY_TTL_MS = 5 * 60 * 1000;      // 校验结果缓存：避免每个代理请求都跑一次 bcrypt
const FAIL_WINDOW_MS = 15 * 60 * 1000;    // 失败限流窗口
const FAIL_MAX = 30;

const verifyCache = new Map();   // sha256(authHeader) -> { handle, expiresAt }
const sessionCache = new Map();  // wf_sid -> { handle, expiresAt }（短 TTL，减少每请求查库）
const SESSION_CACHE_TTL_MS = 60 * 1000;
const ensuredHandles = new Set(); // 本进程已确认存在的 ST 账号
const failByIp = new Map();      // ip -> { count, resetAt }
let lastFailSweep = 0;
const BEIJING_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function stRequestSignal() {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ST_REQUEST_TIMEOUT_MS);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ST_REQUEST_TIMEOUT_MS);
  if (typeof timer.unref === 'function') timer.unref();
  return controller.signal;
}

// 与 wf-app 的 nowIso() 相同的北京时间格式，用于比较 sessions.expires_at
function beijingNowIso() {
  return BEIJING_DATE_TIME_FORMATTER.format(new Date()).replace(',', '');
}

// WF 用户名（可含中文）→ ST 合法 handle：wf-<slug>-<hash>，确定性且唯一
function stHandleFor(username) {
  const raw = String(username || '');
  const slug = raw.toLowerCase().replace(/[^a-z0-9-]+/g, '').replace(/^-+|-+$/g, '').slice(0, 20);
  const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8);
  return slug ? `wf-${slug}-${hash}` : `wf-${hash}`;
}

function parseBasicAuth(header) {
  if (!header || !header.startsWith('Basic ')) return null;
  let decoded = '';
  try {
    decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  } catch {
    return null;
  }
  const idx = decoded.indexOf(':');
  if (idx <= 0) return null;
  return { username: decoded.slice(0, idx), password: decoded.slice(idx + 1) };
}

function clientIpOf(req) {
  const realIp = req.headers['x-real-ip'];
  if (realIp) {
    const normalized = String(realIp).split(',')[0].trim();
    if (normalized) return normalized;
  }
  const xff = req.headers['x-forwarded-for'];
  if (xff) {
    const forwarded = String(xff).split(',').map((part) => part.trim()).filter(Boolean);
    if (forwarded.length) return forwarded[forwarded.length - 1];
  }
  return req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function tooManyFailures(ip) {
  const entry = failByIp.get(ip);
  return Boolean(entry && entry.resetAt > Date.now() && entry.count >= FAIL_MAX);
}

function recordFailure(ip) {
  const now = Date.now();
  if (now - lastFailSweep > FAIL_WINDOW_MS) {
    lastFailSweep = now;
    for (const [k, v] of failByIp) {
      if (v.resetAt <= now) failByIp.delete(k);
    }
  }
  let entry = failByIp.get(ip);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + FAIL_WINDOW_MS };
    failByIp.set(ip, entry);
  }
  entry.count += 1;
}

function mergeCookies(jar, resp) {
  const setCookies = typeof resp.headers.getSetCookie === 'function'
    ? resp.headers.getSetCookie()
    : [];
  for (const c of setCookies) {
    const pair = c.split(';')[0];
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  return Array.from(jar, ([k, v]) => `${k}=${v}`).join('; ');
}

async function ensureStUser(handle, displayName, isAdmin) {
  if (ensuredHandles.has(handle)) return;

  // ST 的 SSO 自动登录只挂在 /login 路由上：
  // 1) 带 Remote-User 访问 /login 建立管理员会话（本机属于可信代理）
  const jar = new Map();
  const loginResp = await fetch(`${ST_BASE}/login`, {
    signal: stRequestSignal(),
    headers: { 'Remote-User': ST_ADMIN_HANDLE },
    redirect: 'manual',
  });
  let cookieStr = mergeCookies(jar, loginResp);
  if (loginResp.status !== 302) {
    throw new Error(`ST /login 未触发 SSO 自动登录（HTTP ${loginResp.status}）`);
  }

  // 2) 用该会话获取 CSRF token
  const csrfResp = await fetch(`${ST_BASE}/csrf-token`, {
    signal: stRequestSignal(),
    headers: { 'Remote-User': ST_ADMIN_HANDLE, Cookie: cookieStr },
  });
  if (!csrfResp.ok) throw new Error(`ST csrf-token HTTP ${csrfResp.status}`);
  cookieStr = mergeCookies(jar, csrfResp);
  const { token } = await csrfResp.json();

  const createResp = await fetch(`${ST_BASE}/api/users/create`, {
    method: 'POST',
    signal: stRequestSignal(),
    headers: {
      'Content-Type': 'application/json',
      'Remote-User': ST_ADMIN_HANDLE,
      Cookie: cookieStr,
      'x-csrf-token': token,
    },
    body: JSON.stringify({ handle, name: displayName, password: '', admin: !!isAdmin }),
  });

  if (createResp.ok || createResp.status === 409) {
    // 409 = 已存在（例如 api 进程重启后缓存丢失），同样视为成功
    ensuredHandles.add(handle);
    return;
  }
  const detail = await createResp.text().catch(() => '');
  throw new Error(`ST create user HTTP ${createResp.status}: ${detail.slice(0, 200)}`);
}

function createStAuthHandler(db) {
  return async function stAuthHandler(req, res) {
    const unauthorized = () => {
      res.set('WWW-Authenticate', 'Basic realm="WanderingFiction", charset="UTF-8"');
      return res.status(401).json({ error: '请使用 WF（流浪小说）的用户名和密码登录' });
    };

    const ip = clientIpOf(req);
    if (tooManyFailures(ip)) {
      res.set('Retry-After', String(Math.ceil(FAIL_WINDOW_MS / 1000)));
      return res.status(429).json({ error: '尝试次数过多，请稍后再试' });
    }

    // 路径一：WF 会话 cookie（浏览器主路径——在登录页 / 流浪小说登录后全站通用）
    const sid = req.cookies && req.cookies.wf_sid;
    if (sid) {
      const cachedSession = sessionCache.get(sid);
      if (cachedSession && cachedSession.expiresAt > Date.now()) {
        res.set('X-WF-User', cachedSession.handle);
        return res.json({ ok: true, handle: cachedSession.handle });
      }
      const row = db
        .prepare(
          `SELECT s.expires_at, u.username, u.role
           FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE s.id = ?`
        )
        .get(sid);
      if (row && row.expires_at >= beijingNowIso()) {
        const handle = stHandleFor(row.username);
        try {
          await ensureStUser(handle, row.username, row.role === 'admin');
        } catch (error) {
          console.error('[WF ST-BRIDGE] provisioning failed:', error.message);
          return res.status(502).json({ error: '酒馆账号初始化失败，请稍后再试' });
        }
        sessionCache.set(sid, { handle, expiresAt: Date.now() + SESSION_CACHE_TTL_MS });
        if (sessionCache.size > 1000) {
          const now = Date.now();
          for (const [k, v] of sessionCache) {
            if (v.expiresAt <= now) sessionCache.delete(k);
          }
        }
        res.set('X-WF-User', handle);
        return res.json({ ok: true, handle });
      }
      // 无效/过期会话：继续尝试 Basic（脚本兼容），否则 401
    }

    // 路径二：HTTP Basic（保留给 curl / 脚本使用）
    const authHeader = req.headers.authorization || '';
    const creds = parseBasicAuth(authHeader);
    if (!creds) return unauthorized();

    const cacheKey = crypto.createHash('sha256').update(authHeader).digest('hex');
    const cached = verifyCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.set('X-WF-User', cached.handle);
      return res.json({ ok: true, handle: cached.handle });
    }

    const user = db
      .prepare('SELECT id, username, password_hash, role FROM users WHERE username = ?')
      .get(creds.username);
    if (!user || !(await bcrypt.compare(creds.password, user.password_hash))) {
      recordFailure(ip);
      return unauthorized();
    }

    const handle = stHandleFor(user.username);
    try {
      await ensureStUser(handle, user.username, user.role === 'admin');
    } catch (error) {
      console.error('[WF ST-BRIDGE] provisioning failed:', error.message);
      return res.status(502).json({ error: '酒馆账号初始化失败，请稍后再试' });
    }

    verifyCache.set(cacheKey, { handle, expiresAt: Date.now() + VERIFY_TTL_MS });
    if (verifyCache.size > 500) {
      const now = Date.now();
      for (const [k, v] of verifyCache) {
        if (v.expiresAt <= now) verifyCache.delete(k);
      }
    }

    res.set('X-WF-User', handle);
    return res.json({ ok: true, handle });
  };
}

module.exports = { createStAuthHandler, stHandleFor };
