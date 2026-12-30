'use strict';

const { validate: isUuid } = require('uuid');
const { createRateLimiter } = require('../rate-limit');
const { beijingDateKey, plusDays, nowIso, fail, MAX_MESSAGE_LENGTH } = require('../wf-shared');

function registerDashboard(app, { db, requireAdmin, notifyUser, writeAudit }) {
  const current = db.prepare('SELECT id,title,body,created_at FROM admin_broadcasts WHERE banner=1 AND removed_at IS NULL');
  const audience = db.prepare('SELECT count(*) FROM users WHERE deleted_at IS NULL').pluck();
  const counted = db.prepare('INSERT OR IGNORE INTO active_web_accounts(day,user_id) VALUES(?,?)');
  const tick = db.prepare(`INSERT INTO site_traffic(day,views,active) VALUES(?,1,?)
    ON CONFLICT(day) DO UPDATE SET views=views+1,active=active+excluded.active`);
  const clear = db.prepare('DELETE FROM active_web_accounts WHERE day<?');
  const visit = db.transaction((day, userId) => {
    // Only today's deduplication needs account IDs. Keep older days as totals.
    clear.run(day);
    tick.run(day, userId ? counted.run(day, userId).changes : 0);
    return current.get() || null;
  });
  const throttle = createRateLimiter({ max: 120, windowMs: 60000, message: '请稍后刷新页面' });
  app.post('/wf/api/site/visit', throttle, (req, res) => {
    if (!req.is('application/json') || req.body?.pageView !== true) return fail(res, 400, '访问参数错误');
    res.json({ banner: visit.immediate(beijingDateKey(), req.user?.id) });
  });

  const since = db.prepare('SELECT min(day) FROM site_traffic').pluck();
  const traffic = db.prepare('SELECT * FROM site_traffic WHERE day>=? ORDER BY day');
  const accounts = db.prepare(`SELECT substr(created_at,1,10) AS day,count(*) AS joined
    FROM users WHERE deleted_at IS NULL AND created_at>=? GROUP BY day`);
  const totals = db.prepare(`SELECT (SELECT count(*) FROM projects) AS projects,
    (SELECT count(*) FROM continuations) AS lines,
    (SELECT count(*) FROM support_threads WHERE status='pending') AS pending,
    (SELECT count(*) FROM users WHERE deleted_at IS NULL AND role='admin') AS admins`);
  app.get('/wf/api/admin/dashboard', requireAdmin, (req, res) => {
    const days = Array.from({length:30}, (_, i) => plusDays(i-29).slice(0,10));
    const start = since.get();
    const stats = new Map(traffic.all(days[0]).map(row => [row.day,row]));
    const growth = new Map(accounts.all(days[0]).map(row => [row.day,row.joined]));
    res.json({ ...totals.get(), users: audience.get(), start, banner: current.get() || null,
      days: days.map(day => ({day, joined: growth.get(day) || 0,
        active: day < start ? null : stats.get(day)?.active || 0,
        views: day < start ? null : stats.get(day)?.views || 0 })) });
  });

  const history = db.prepare(`SELECT b.*,u.username FROM admin_broadcasts b LEFT JOIN users u ON u.id=b.author
    ORDER BY b.rowid DESC LIMIT 30`);
  app.get('/wf/api/admin/broadcasts', requireAdmin, (_req, res) => {
    res.json({ items: history.all(), users: audience.get(), banner: current.get() || null });
  });
  const retire = db.prepare('UPDATE admin_broadcasts SET removed_at=? WHERE id=? AND banner=1 AND removed_at IS NULL');
  const remove = db.transaction((id, user) => {
    if (!retire.run(nowIso(),id).changes) return false;
    writeAudit(user,'unpublish_banner','broadcast',id,{});
    return true;
  });
  app.delete('/wf/api/admin/broadcasts/:id', requireAdmin, (req,res) => {
    if (!remove.immediate(req.params.id, req.user.id)) return fail(res,409,'公告状态已变，请刷新');
    res.json({ok:true});
  });
  const post = db.transaction((actor, {id,title,body,banner,inbox,expectedUsers,expectedBanner}) => {
    const old = db.prepare('SELECT * FROM admin_broadcasts WHERE id=?').get(id);
    if (old) {
      if (actor===old.author && old.body===body && old.title===title && !!old.banner===banner && !!old.sent===inbox)
        return {ok:true,sent:old.sent};
      return {error:'该次操作已完成，请刷新后重试'};
    }
    const active = current.get()?.id || null;
    const sent = inbox ? audience.get() : 0;
    if ((inbox && sent !== expectedUsers) || (banner && active !== expectedBanner))
      return {error:'公告或收件人数已变化，请刷新后再次确认'};
    if (banner && active) retire.run(nowIso(),active);
    db.prepare('INSERT INTO admin_broadcasts(id,author,title,body,banner,sent,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(id,actor,title,body,Number(banner),sent,nowIso());
    if (inbox) {
      for (const user of db.prepare('SELECT id FROM users WHERE deleted_at IS NULL').all())
        notifyUser(user.id,actor,body,{kind:'system',title});
    }
    writeAudit(actor,'publish_broadcast','broadcast',id,{title,banner,sent,replaced:banner ? active : null});
    return {ok:true,sent};
  });
  const sendLimit = createRateLimiter({max:6,windowMs:60000,keyGenerator:req=>req.user.id,message:'操作频繁，请稍后再发'});
  app.post('/wf/api/admin/broadcasts', requireAdmin,sendLimit,(req,res) => {
    const {id,banner,inbox}=req.body||{};
    const title=typeof req.body?.title==='string' ? req.body.title.trim() : '';
    const body=typeof req.body?.body==='string' ? req.body.body.trim() : '';
    if (!isUuid(id) || !/[^\s\p{Cf}]/u.test(title) || title.length>60 || !/[^\s\p{Cf}]/u.test(body) || body.length>MAX_MESSAGE_LENGTH ||
        /[\p{Cc}\p{Cs}]/u.test(title+body.replace(/[\n\t\r]/g,'')) ||
        typeof banner!=='boolean' || typeof inbox!=='boolean' || !(inbox||banner))
      return fail(res,400,'请选择发送范围并填写标题和正文');
    const result=post.immediate(req.user.id,{...req.body,title,body});
    if (result.error) return fail(res,409,result.error);
    res.json(result);
  });
}

module.exports = { registerDashboard };
