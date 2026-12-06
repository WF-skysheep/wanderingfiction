// 轻量级内存限流中间件（零外部依赖）。
// 说明：状态保存在进程内存中，因此在 PM2 cluster / 多实例部署下为每进程独立计数；
// 单实例部署足够抵挡常见的暴力破解与接口刷量。若未来横向扩容，可换成基于 Redis 的实现。
// 仅当直连来源是本机回环地址（如本地 Nginx 反代）时才信任 X-Real-IP / X-Forwarded-For，
// 防止服务直接暴露或同机测试时客户端伪造请求头绕过限流。

function isLoopbackAddress(addr) {
  const normalized = String(addr || '').trim().toLowerCase();
  return normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1';
}

function clientIp(req) {
  const remoteAddr = (req.socket && req.socket.remoteAddress) || '';
  if (isLoopbackAddress(remoteAddr)) {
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
  }
  return remoteAddr || req.ip || 'unknown';
}

function createRateLimiter({
  windowMs = 60 * 1000,
  max = 60,
  message = '请求过于频繁，请稍后再试',
  keyPrefix = '',
  keyGenerator = null,
  maxEntries = 10000,
} = {}) {
  const hits = new Map();
  let lastSweep = 0;

  function sweep(now, force = false) {
    if (!force && now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [k, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(k);
    }
  }

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    sweep(now);

    const rawKey = typeof keyGenerator === 'function' ? String(keyGenerator(req) || '') : '';
    const key = keyPrefix + (rawKey || clientIp(req));
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      if (!entry && hits.size >= maxEntries) {
        sweep(now, true);
        if (hits.size >= maxEntries) {
          const oldestKey = hits.keys().next().value;
          if (oldestKey !== undefined) hits.delete(oldestKey);
        }
      }
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    return next();
  };
}

module.exports = { createRateLimiter, clientIp, isLoopbackAddress };
