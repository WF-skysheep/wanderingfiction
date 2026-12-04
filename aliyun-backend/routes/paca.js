const { v4: uuidv4 } = require('uuid');
const {
  MAX_PACA_TASKS_PER_DAY,
  MAX_PACA_TASK_TITLE_LENGTH,
  MAX_PACA_TASK_DESCRIPTION_LENGTH,
  MAX_PACA_CHECK_LENGTH,
  MAX_PACA_REWARD_LENGTH,
  MAX_PACA_REPORT_LENGTH,
  PACA_REWARD_THRESHOLDS,
  nowIso,
  beijingDateKey,
  isValidDateKey,
  isValidMonthKey,
  parseInteger,
  fail,
  asyncHandler,
  checkMaxLength,
} = require('../wf-shared');

function registerPacaRoutes(app, ctx) {
  const {
    db,
    provider,
    aiLimiter,
    requireAuth,
    getOwnedPacaDay,
    ensurePacaDay,
    getPacaTasks,
    buildPacaDayPayload,
    getOwnedPacaTask,
    invalidatePacaReport,
    getUserActivePacaTimer,
    buildPacaReportContext,
  } = ctx;

  app.get('/wf/api/paca/archive', requireAuth, (req, res) => {
    const month = String(req.query?.month || '').trim();
    if (!isValidMonthKey(month)) return fail(res, 400, '月份格式应为 YYYY-MM');
    const days = db
      .prepare(
        `SELECT *
         FROM paca_days
         WHERE owner_id = ? AND plan_date LIKE ?
         ORDER BY plan_date DESC`
      )
      .all(req.user.id, `${month}-%`)
      .map((day) => {
        const payload = buildPacaDayPayload(day, day.plan_date);
        return {
          id: day.id,
          date: day.plan_date,
          totals: payload.totals,
          readiness: payload.readiness,
          reportGeneratedAt: payload.reportGeneratedAt,
        };
      });
    res.json({ month, days });
  });

  app.get('/wf/api/paca/days/:date', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const day = getOwnedPacaDay(date, req.user.id);
    res.json({ day: buildPacaDayPayload(day, date) });
  });

  app.post('/wf/api/paca/days/:date/tasks', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const plannedScore = parseInteger(req.body?.plannedScore);
    if (!title) return fail(res, 400, '任务名称不能为空');
    if (checkMaxLength(res, title, MAX_PACA_TASK_TITLE_LENGTH, '任务名称')) return;
    if (checkMaxLength(res, description, MAX_PACA_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
    if (plannedScore === null || plannedScore < 1 || plannedScore > 100) {
      return fail(res, 400, '任务分值应为 1 到 100 的整数');
    }

    const day = ensurePacaDay(date, req.user.id);
    const tasks = getPacaTasks(day.id);
    if (tasks.length >= MAX_PACA_TASKS_PER_DAY) {
      return fail(res, 409, `每天最多保存 ${MAX_PACA_TASKS_PER_DAY} 个任务`);
    }
    const total = tasks.reduce((sum, task) => sum + task.plannedScore, 0);
    if (total + plannedScore > 100) return fail(res, 409, '一天的计划总分不能超过 100 分');
    const nextOrder = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM paca_tasks WHERE day_id = ?')
      .get(day.id).n;
    const id = uuidv4();
    const t = nowIso();
    db.prepare(
      `INSERT INTO paca_tasks
       (id, day_id, title, description, planned_score, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, day.id, title, description, plannedScore, nextOrder, t, t);
    invalidatePacaReport(day.id);
    res.json({ ok: true, id, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const title = req.body?.title === undefined ? task.title : String(req.body.title || '').trim();
    const description = req.body?.description === undefined
      ? task.description
      : String(req.body.description || '').trim();
    const plannedScore = req.body?.plannedScore === undefined
      ? Number(task.planned_score)
      : parseInteger(req.body.plannedScore);
    const sortOrder = req.body?.sortOrder === undefined
      ? Number(task.sort_order || 0)
      : parseInteger(req.body.sortOrder);
    if (!title) return fail(res, 400, '任务名称不能为空');
    if (checkMaxLength(res, title, MAX_PACA_TASK_TITLE_LENGTH, '任务名称')) return;
    if (checkMaxLength(res, description, MAX_PACA_TASK_DESCRIPTION_LENGTH, '任务说明')) return;
    if (plannedScore === null || plannedScore < 1 || plannedScore > 100) {
      return fail(res, 400, '任务分值应为 1 到 100 的整数');
    }
    if (sortOrder === null || sortOrder < -10000 || sortOrder > 10000) {
      return fail(res, 400, '任务排序无效');
    }
    if (task.actual_score !== null && Number(task.actual_score) > plannedScore) {
      return fail(res, 409, '新计划分值不能低于任务当前得分');
    }
    const otherTotal = db
      .prepare('SELECT COALESCE(SUM(planned_score), 0) AS total FROM paca_tasks WHERE day_id = ? AND id <> ?')
      .get(task.day_id, task.id).total;
    if (Number(otherTotal) + plannedScore > 100) return fail(res, 409, '一天的计划总分不能超过 100 分');
    db.prepare(
      `UPDATE paca_tasks
       SET title = ?, description = ?, planned_score = ?, sort_order = ?, updated_at = ?
       WHERE id = ? AND day_id = ?`
    ).run(title, description, plannedScore, sortOrder, nowIso(), task.id, task.day_id);
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.delete('/wf/api/paca/days/:date/tasks/:taskId', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const active = db
      .prepare('SELECT id FROM paca_action_sessions WHERE task_id = ? AND ended_at IS NULL')
      .get(task.id);
    if (active) return fail(res, 409, '请先结束该任务的计时');
    db.prepare('DELETE FROM paca_tasks WHERE id = ? AND day_id = ?').run(task.id, task.day_id);
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId/score', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date > beijingDateKey()) return fail(res, 409, '未来日期只能进行计划和奖励设置');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const active = db
      .prepare('SELECT id FROM paca_action_sessions WHERE task_id = ? AND ended_at IS NULL')
      .get(task.id);
    if (active) return fail(res, 409, '请先结束该任务的计时再评分');
    const reset = req.body?.actualScore === null || req.body?.actualScore === '';
    const actualScore = reset ? null : parseInteger(req.body?.actualScore);
    if (!reset && (actualScore === null || actualScore < 0 || actualScore > Number(task.planned_score))) {
      return fail(res, 400, `任务得分应为 0 到 ${task.planned_score} 的整数`);
    }
    db.prepare(
      `UPDATE paca_tasks
       SET actual_score = ?, completed_at = ?, updated_at = ?
       WHERE id = ? AND day_id = ?`
    ).run(actualScore, reset ? null : nowIso(), nowIso(), task.id, task.day_id);
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId/check', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date > beijingDateKey()) return fail(res, 409, '未来日期不能填写完成复盘');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const evaluation = String(req.body?.evaluation || '').trim();
    const reflection = String(req.body?.reflection || '').trim();
    const improvement = String(req.body?.improvement || '').trim();
    if (checkMaxLength(res, evaluation, MAX_PACA_CHECK_LENGTH, '完成评估')) return;
    if (checkMaxLength(res, reflection, MAX_PACA_CHECK_LENGTH, '问题反思')) return;
    if (checkMaxLength(res, improvement, MAX_PACA_CHECK_LENGTH, '改进计划')) return;
    db.prepare(
      `UPDATE paca_tasks
       SET evaluation = ?, reflection = ?, improvement = ?, updated_at = ?
       WHERE id = ? AND day_id = ?`
    ).run(evaluation, reflection, improvement, nowIso(), task.id, task.day_id);
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId/timer/start', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date !== beijingDateKey()) return fail(res, 409, '只能为今天的任务开始计时');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const current = getUserActivePacaTimer(req.user.id);
    if (current?.task_id === task.id) {
      return res.json({ ok: true, alreadyActive: true, sessionId: current.id });
    }
    if (current) {
      return fail(res, 409, `“${current.task_title}”正在计时，请先在 ${current.plan_date} 的档案中结束`);
    }
    const sessionId = uuidv4();
    const startedAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO paca_action_sessions
       (id, task_id, started_at, ended_at, duration_seconds, created_at)
       VALUES (?, ?, ?, NULL, 0, ?)`
    ).run(sessionId, task.id, startedAt, nowIso());
    invalidatePacaReport(task.day_id);
    res.json({ ok: true, sessionId, startedAt });
  });

  app.post('/wf/api/paca/days/:date/tasks/:taskId/timer/stop', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const task = getOwnedPacaTask(req.params.taskId, date, req.user.id);
    if (!task) return fail(res, 404, '任务不存在');
    const session = db
      .prepare('SELECT id, started_at FROM paca_action_sessions WHERE task_id = ? AND ended_at IS NULL')
      .get(task.id);
    if (!session) return fail(res, 409, '该任务当前没有进行中的计时');
    const endedAt = new Date().toISOString();
    const durationSeconds = Math.max(0, Math.floor((Date.parse(endedAt) - Date.parse(session.started_at)) / 1000));
    db.prepare(
      `UPDATE paca_action_sessions
       SET ended_at = ?, duration_seconds = ?
       WHERE id = ? AND ended_at IS NULL`
    ).run(endedAt, durationSeconds, session.id);
    invalidatePacaReport(task.day_id);
    res.json({
      ok: true,
      durationSeconds,
      day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date),
    });
  });

  app.post('/wf/api/paca/days/:date/awards', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    const day = ensurePacaDay(date, req.user.id);
    const reward60 = String(req.body?.reward60 ?? day.reward_60 ?? '').trim();
    const reward80 = String(req.body?.reward80 ?? day.reward_80 ?? '').trim();
    const reward100 = String(req.body?.reward100 ?? day.reward_100 ?? '').trim();
    if (checkMaxLength(res, reward60, MAX_PACA_REWARD_LENGTH, '60 分奖励')) return;
    if (checkMaxLength(res, reward80, MAX_PACA_REWARD_LENGTH, '80 分奖励')) return;
    if (checkMaxLength(res, reward100, MAX_PACA_REWARD_LENGTH, '100 分奖励')) return;
    db.prepare(
      `UPDATE paca_days
       SET reward_60 = ?, reward_80 = ?, reward_100 = ?,
           daily_report = NULL, report_generated_at = NULL, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(reward60, reward80, reward100, nowIso(), day.id, req.user.id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/awards/:threshold/claim', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    const threshold = parseInteger(req.params.threshold);
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date > beijingDateKey()) return fail(res, 409, '未来日期不能领取奖励');
    if (!PACA_REWARD_THRESHOLDS.includes(threshold)) return fail(res, 400, '奖励档位无效');
    const day = getOwnedPacaDay(date, req.user.id);
    if (!day) return fail(res, 404, '当天还没有 PACA 档案');
    const payload = buildPacaDayPayload(day, date);
    const award = payload.awards.find((item) => item.threshold === threshold);
    if (!award?.description) return fail(res, 409, '请先设置该档奖励');
    if (!award.unlocked) return fail(res, 409, `当日总分达到 ${threshold} 分后才能领取`);
    if (award.claimedAt) return res.json({ ok: true, alreadyClaimed: true, day: payload });
    const column = `claimed_${threshold}_at`;
    db.prepare(
      `UPDATE paca_days
       SET ${column} = ?, daily_report = NULL, report_generated_at = NULL, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(nowIso(), nowIso(), day.id, req.user.id);
    res.json({ ok: true, day: buildPacaDayPayload(getOwnedPacaDay(date, req.user.id), date) });
  });

  app.post('/wf/api/paca/days/:date/report', aiLimiter, requireAuth, asyncHandler(async (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidDateKey(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (date > beijingDateKey()) return fail(res, 409, '未来日期不能生成每日报告');
    const day = getOwnedPacaDay(date, req.user.id);
    if (!day) return fail(res, 404, '当天还没有 PACA 档案');
    const payload = buildPacaDayPayload(day, date);
    if (!payload.readiness.complete) {
      return fail(res, 409, '请先完成 Plan、Action、Check 和 Award 四个环节');
    }
    if (typeof provider.generatePacaReport !== 'function') {
      return fail(res, 503, '当前 AI 服务不支持 PACA 报告');
    }
    const report = String(await provider.generatePacaReport({
      date,
      plannedScore: payload.totals.plannedScore,
      actualScore: payload.totals.actualScore,
      context: buildPacaReportContext(payload),
    }) || '').trim().slice(0, MAX_PACA_REPORT_LENGTH);
    if (!report) return fail(res, 502, 'AI 未生成有效报告');
    const generatedAt = nowIso();
    db.prepare(
      `UPDATE paca_days
       SET daily_report = ?, report_generated_at = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(report, generatedAt, generatedAt, day.id, req.user.id);
    res.json({ ok: true, report, generatedAt, provider: provider.name });
  }));
}

module.exports = { registerPacaRoutes };
