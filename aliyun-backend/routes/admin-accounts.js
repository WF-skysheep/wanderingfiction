'use strict';

const bcrypt = require('bcryptjs');
const { MAX_PASSWORD_LENGTH, checkMaxPasswordBytes, fail, asyncHandler, formatBeijingTime, nowIso } = require('../wf-shared');
const { creditInk, debitInk, getInkBalance } = require('./practice');
const { createRateLimiter } = require('../rate-limit');

const limits = `SELECT kind,reason,until_ms AS until FROM account_restrictions
  WHERE user_id=? AND (until_ms IS NULL OR until_ms>?)`;

function restrictions(statement, id) {
  const active = { ban: null, mute: null };
  for (const { kind, reason, until } of statement.all(id, Date.now())) active[kind] = { reason, until };
  return active;
}

function delegated(db, id) {
  return !!db.prepare('SELECT 1 FROM delegated_admins WHERE user_id=?').get(id);
}

function accountInfo(db, id) {
  return {
    ...restrictions(db.prepare(limits), id),
    inkBalance: getInkBalance(db, id),
    delegated: delegated(db, id),
  };
}

function sessionPermissions(db, user) {
  return {
    ...restrictions(db.prepare(limits), user.id),
    canManageRoles: user.role === 'admin' && !delegated(db, user.id),
  };
}

const label = { ban: '封禁', mute: '禁言' };
function notice(kind, { reason, until }) {
  const duration = until == null ? '永久' : '至北京时间 ' + formatBeijingTime(until);
  return '账号已' + label[kind] + '（' + duration + '）。' + reason + '。可在「反馈与申诉」申请复核。';
}

function reject(res, kind, details) {
  return res.status(403).json({
    code: kind === 'ban' ? 'ACCOUNT_BANNED' : 'ACCOUNT_MUTED',
    error: notice(kind, details), ...details,
  });
}

// An AI opening can outlive the request's original permission check.
function blockedBeforePublish(db, userId, res) {
  const { ban, mute } = restrictions(db.prepare(limits), userId);
  if (ban) return reject(res, 'ban', ban);
  if (mute) return reject(res, 'mute', mute);
  return false;
}

function reasonFor(value) {
  if (typeof value !== 'string') return '';
  const reason = value.trim().replace(/\r\n?/g, '\n');
  if (!/[^\s\p{Cf}]/u.test(reason) || /[\p{Cc}\p{Cs}]/u.test(reason.replace(/[\n\t]/g, '')) ||
      reason.length > 600 || Array.from(reason).length > 300) return '';
  return reason;
}

function registerAdminAccounts(app, ctx) {
  const { db, requireAdmin, communityWriteLimiter, writeAudit, notifyUser } = ctx;
  const current = db.prepare(limits);
  // Mounted immediately after cookie/account checks and before *all* API routes.
  // A ban retains the authenticated support channel. A mute leaves private
  // tools, reading, drafts and withdrawal of publishing consent available.
  app.use('/wf/api', (req, res, next) => {
    if (!req.user) return next();
    const path = req.path.toLowerCase().replace(/\/$/, '');
    if (/^\/(auth|support)(\/|$)/.test(path)) return next();
    if (req.method === 'POST' && (
      (/^\/projects\/[^/]+\/public-reading$/.test(path) && req.body?.approve === false) ||
      /^\/things\/[^/]+\/withdraw$/.test(path)
    )) return next();
    const { ban, mute } = restrictions(current, req.user.id);
    if (ban) return reject(res, 'ban', ban);
    if (!mute || req.method === 'GET' || req.method === 'HEAD') return next();
    if (/^\/projects\/[^/]+\/draft$/.test(path) ||
        (path === '/ink/perks/equip' && req.body?.type === 'theme')) return next();
    if (/^\/(projects|community|continuations|writing-awards)(\/|$)/.test(path) ||
        /^\/things\/[^/]+\/publish$/.test(path) || path === '/ink/perks/equip')
      return reject(res, 'mute', mute);
    next();
  });

  const base = '/wf/api/admin/users/:id/';
  const lookup = db.prepare('SELECT id,username,role FROM users WHERE id=? AND deleted_at IS NULL');
  const missing = { status: 404, error: '找不到这个账号' };
  const protectedUser = { status: 403, error: '此操作只适用于普通账号' };
  const stale = { status: 409, error: '账号状态已变化，请刷新后核对' };
  const respond = (res, result) => result.error ? fail(res, result.status, result.error) : res.json(result);
  function withReason(req, res, next) {
    const reason = reasonFor(req.body?.reason);
    if (!reason) return fail(res, 400, '请填写 1 至 300 字的处理理由');
    req.actionReason = reason;
    next();
  }

  const restrict = db.transaction((actor, id, kind, hours, reason) => {
    const target = lookup.get(id);
    if (!target) return missing;
    if (target.role !== 'user') return protectedUser;
    const before = restrictions(current, id)[kind];
    const now = Date.now();
    const until = hours === null ? null : now + hours * 3600000;
    let released = 0;
    if (hours === 0) {
      if (!before) return stale;
      db.prepare('DELETE FROM account_restrictions WHERE user_id=? AND kind=?').run(id, kind);
    } else {
      db.prepare(`INSERT INTO account_restrictions (user_id,kind,reason,applied_at,until_ms)
        VALUES (?,?,?,?,?) ON CONFLICT(user_id,kind) DO UPDATE SET
        reason=excluded.reason,applied_at=excluded.applied_at,until_ms=excluded.until_ms`)
        .run(id, kind, reason, now, until);
      released = db.prepare(`UPDATE projects SET current_writer_id=NULL,claimed_at=NULL,
        lock_version=lock_version+1,updated_at=? WHERE current_writer_id=?`).run(nowIso(), id).changes;
    }
    const action = hours === 0 ? 'un' + kind : kind;
    writeAudit(actor, action + '_user', 'user', id, {
      username: target.username, reason, hours, until: hours === 0 ? null : until, released,
    });
    const text = hours === 0 ? '已解除' + label[kind] + '。' + reason : notice(kind, { reason, until });
    notifyUser(id, actor, text, { title: '账号状态变更' });
    return { ok: true, released };
  });

  app.post(base + 'restriction', requireAdmin, communityWriteLimiter, withReason, (req, res) => {
    const { kind, hours } = req.body;
    if (!['ban', 'mute'].includes(kind) ||
        !(hours === null || (Number.isSafeInteger(hours) && hours >= 0 && hours <= 8760)))
      return fail(res, 400, '请核对限制类型和时长');
    respond(res, restrict.immediate(req.user.id, req.params.id, kind, hours, req.actionReason));
  });

  const adjust = db.transaction((actor, id, delta, expectedBalance, reason) => {
    const target = lookup.get(id);
    if (!target) return missing;
    if (target.role !== 'user') return protectedUser;
    const before = getInkBalance(db, id);
    if (expectedBalance !== before) return { status: 409, error: '墨滴余额已变化，请刷新后核对' };
    if (before + delta < 0 || !Number.isSafeInteger(before + delta))
      return { status: 400, error: '调整后的墨滴余额超出允许范围' };
    const update = delta > 0 ? creditInk : debitInk;
    const balance = update(db, {
      userId: id, amount: Math.abs(delta), kind: 'admin_adjust', refType: 'admin',
      refId: actor, note: reason, createdAt: nowIso(),
    });
    writeAudit(actor, 'adjust_ink', 'user', id, { username: target.username, reason, before, delta, balance });
    notifyUser(id, actor, '墨滴' + (delta > 0 ? '增加 ' : '减少 ') + Math.abs(delta) +
      '，现有 ' + balance + ' 墨滴。' + reason, { title: '墨滴调整' });
    return { ok: true, inkBalance: balance };
  });

  app.post(base + 'ink', requireAdmin, communityWriteLimiter, withReason, (req, res) => {
    const { delta, expectedBalance } = req.body;
    if (!Number.isSafeInteger(delta) || !delta || Math.abs(delta) > 100000 ||
        !Number.isSafeInteger(expectedBalance) || expectedBalance < 0)
      return fail(res, 400, '每次可增减 1 至 100000 墨滴，请核对余额和数量');
    respond(res, adjust.immediate(req.user.id, req.params.id, delta, expectedBalance, req.actionReason));
  });

  const roleLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000, max: 10, keyGenerator: req => req.user.id,
    message: '账号权限验证次数过多，请稍后再试',
  });
  const authority = db.prepare(`SELECT u.password_hash FROM users u JOIN sessions s ON s.user_id=u.id
    WHERE u.id=? AND u.role='admin' AND u.deleted_at IS NULL AND s.id=? AND s.expires_at>?
      AND NOT EXISTS (SELECT 1 FROM delegated_admins d WHERE d.user_id=u.id)`).pluck();
  const forbidden = { status: 403, error: '只有站点授权的管理员可以任免其他管理员' };
  const changeRole = db.transaction((actor, cookie, checkedHash, id, role, reason) => {
    // A password reset/logout or concurrent revocation during bcrypt must win.
    if (authority.get(actor, cookie, nowIso()) !== checkedHash) return forbidden;
    const target = lookup.get(id);
    if (!target) return missing;
    if (target.role === role) return stale;
    if (role === 'admin') {
      const { ban, mute } = restrictions(current, id);
      if (ban || mute) return { status: 409, error: '请先解除该账号的封禁和禁言' };
      db.prepare('INSERT INTO delegated_admins(user_id,appointed_by,appointed_at) VALUES (?,?,?)')
        .run(id, actor, Date.now());
    } else if (!db.prepare('DELETE FROM delegated_admins WHERE user_id=?').run(id).changes) {
      return { status: 403, error: '不能撤销站点授权的管理员' };
    }
    db.prepare('UPDATE users SET role=? WHERE id=?').run(role, id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    writeAudit(actor, role === 'admin' ? 'grant_admin' : 'revoke_admin', 'user', id, {
      username: target.username, reason, role,
    });
    notifyUser(id, actor, (role === 'admin' ? '已任命你为管理员。' : '已撤销你的管理员权限。') +
      reason, { title: '账号权限变更' });
    return { ok: true };
  });

  app.post(base + 'role', requireAdmin, roleLimit, withReason, asyncHandler(async (req, res) => {
    const { role, password } = req.body;
    if (req.user.id === req.params.id) return fail(res, 403, '不能更改自己的管理员权限');
    if (!['admin', 'user'].includes(role)) return fail(res, 400, '请核对目标角色');
    if (typeof password !== 'string' || !password || password.length > MAX_PASSWORD_LENGTH)
      return fail(res, 400, '请输入你自己的登录密码');
    if (checkMaxPasswordBytes(res, password)) return;
    const cookie = req.cookies.wf_sid;
    const hash = authority.get(req.user.id, cookie, nowIso());
    if (!hash) return respond(res, forbidden);
    if (!await bcrypt.compare(password, hash)) return fail(res, 403, '管理员密码不正确');
    respond(res, changeRole.immediate(req.user.id, cookie, hash, req.params.id, role, req.actionReason));
  }));
}

module.exports = { registerAdminAccounts, accountInfo, sessionPermissions, blockedBeforePublish };
