const { v4: uuidv4 } = require('uuid');
const {
  LIFE_TRACKS,
  LIFE_TRACK_LABELS,
  LIFE_NODE_KINDS,
  LIFE_REPEAT_MODES,
  MAX_LIFE_NODES_PER_USER,
  MAX_LIFE_NODE_DEPTH,
  MAX_LIFE_TITLE_LENGTH,
  MAX_LIFE_DESCRIPTION_LENGTH,
  MAX_LIFE_POINTS,
  MAX_LIFE_DAY_ITEMS,
  MAX_LIFE_REWARDS_PER_USER,
  MAX_LIFE_REWARD_COST,
  MAX_LIFE_REWARD_STOCK,
  MAX_LIFE_HISTORY_ITEMS,
  LIFE_MIN_DATE_KEY,
  LIFE_MAX_DATE_KEY,
  nowIso,
  formatBeijingTime,
  beijingDateKey,
  isValidDateKey,
  parseInteger,
  fail,
  isUniqueConstraintError,
} = require('../wf-shared');

const TRACK_SORT = { main: 0, side: 1, daily: 2 };
const DEFAULT_POINTS = 10;
const MAX_LIFE_SORT_ORDER = 100000;

function isValidLifeDate(value) {
  return isValidDateKey(value) && value >= LIFE_MIN_DATE_KEY && value <= LIFE_MAX_DATE_KEY;
}

function parsePoints(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = parseInteger(value);
  if (parsed === null || parsed < 0 || parsed > MAX_LIFE_POINTS) return null;
  return parsed;
}

function parseCost(value) {
  const parsed = parseInteger(value);
  if (parsed === null || parsed < 1 || parsed > MAX_LIFE_REWARD_COST) return null;
  return parsed;
}

// null 表示不限库存；NaN 表示非法输入
function parseStock(value) {
  if (value === undefined || value === null || value === '' || value === 'unlimited') return null;
  const parsed = parseInteger(value);
  if (parsed === null || parsed < 0 || parsed > MAX_LIFE_REWARD_STOCK) return NaN;
  return parsed;
}

function isDailyTask(node) {
  return node.kind === 'task' && node.repeat_mode === 'daily';
}

function dateKeyOffset(days) {
  return formatBeijingTime(new Date(Date.now() + days * 24 * 60 * 60 * 1000)).slice(0, 10);
}

function registerLifeRoutes(app, ctx) {
  const { db, requireAuth } = ctx;

  // ---------- 读取与聚合 ----------

  function getWallet(userId) {
    const wallet = { main: 0, side: 0, daily: 0 };
    const rows = db
      .prepare(
        `SELECT track, COALESCE(SUM(delta), 0) AS balance
         FROM life_point_ledger
         WHERE owner_id = ?
         GROUP BY track`
      )
      .all(userId);
    for (const row of rows) {
      if (row.track in wallet) wallet[row.track] = Number(row.balance || 0);
    }
    return wallet;
  }

  function getOwnedNode(id, userId) {
    return db
      .prepare('SELECT * FROM life_nodes WHERE id = ? AND owner_id = ?')
      .get(String(id || ''), userId);
  }

  function nodeDepth(node) {
    let depth = 0;
    let cursor = node;
    while (cursor && cursor.parent_id && depth < 64) {
      cursor = db
        .prepare('SELECT id, parent_id FROM life_nodes WHERE id = ? AND owner_id = ?')
        .get(cursor.parent_id, node.owner_id);
      depth += 1;
    }
    return depth;
  }

  function childCount(nodeId, userId) {
    return Number(
      db
        .prepare('SELECT COUNT(*) AS n FROM life_nodes WHERE parent_id = ? AND owner_id = ?')
        .get(nodeId, userId).n || 0
    );
  }

  // 目标下尚未完成、且会阻塞目标完成的子项数量；每天重复的事情属于长期习惯，不阻塞。
  function pendingChildCount(nodeId, userId) {
    return Number(
      db
        .prepare(
          `SELECT COUNT(*) AS n
           FROM life_nodes
           WHERE parent_id = ? AND owner_id = ?
             AND NOT (kind = 'task' AND repeat_mode = 'daily')
             AND status <> 'completed'`
        )
        .get(nodeId, userId).n || 0
    );
  }

  function loadNodeRows(userId) {
    return db
      .prepare(
        `SELECT id, owner_id, track, parent_id, kind, title, description, points, repeat_mode,
                is_routine, routine_from, status, sort_order, completed_at, created_at, updated_at
         FROM life_nodes
         WHERE owner_id = ?
         ORDER BY sort_order ASC, created_at ASC, id ASC`
      )
      .all(userId);
  }

  // 进度口径：叶子节点中「仅一次」的事情与没有子项的目标计入分母；每天重复的习惯不计入。
  function buildTree(userId) {
    // 日常只在每天的清单里体现：目标树只包含主线与支线
    const rows = loadNodeRows(userId).filter((row) => row.track !== 'daily');
    const byId = new Map(rows.map((row) => [row.id, row]));
    const childrenMap = new Map();
    for (const row of rows) {
      const key = row.parent_id || '';
      if (!childrenMap.has(key)) childrenMap.set(key, []);
      childrenMap.get(key).push(row);
    }

    const stats = new Map();
    const depthCache = new Map();

    function depthOf(row) {
      if (depthCache.has(row.id)) return depthCache.get(row.id);
      let depth = 0;
      let cursor = row;
      while (cursor.parent_id && byId.has(cursor.parent_id) && depth < 64) {
        cursor = byId.get(cursor.parent_id);
        depth += 1;
      }
      depthCache.set(row.id, depth);
      return depth;
    }

    function visit(row) {
      const kids = childrenMap.get(row.id) || [];
      let total = 0;
      let done = 0;
      let pending = 0;
      let repeatChildCount = 0;
      for (const kid of kids) {
        const kidStats = visit(kid);
        total += kidStats.total;
        done += kidStats.done;
        if (isDailyTask(kid)) repeatChildCount += 1;
        else if (kid.status !== 'completed') pending += 1;
      }
      const isLeaf = kids.length === 0;
      const countable =
        (row.kind === 'goal' && isLeaf) || (row.kind === 'task' && row.repeat_mode === 'once');
      if (countable) {
        total += 1;
        if (row.status === 'completed') done += 1;
      }
      const value = { total, done, pending, repeatChildCount, childCount: kids.length };
      stats.set(row.id, value);
      return value;
    }

    for (const row of rows) {
      if (!stats.has(row.id)) visit(row);
    }

    const nodes = rows.map((row) => {
      const stat = stats.get(row.id);
      const daily = isDailyTask(row);
      const percent =
        stat.total > 0
          ? Math.round((stat.done / stat.total) * 100)
          : row.status === 'completed'
            ? 100
            : 0;
      const canComplete =
        row.status === 'active' &&
        ((row.kind === 'goal' && stat.pending === 0) || (row.kind === 'task' && !daily));
      return {
        id: row.id,
        track: row.track,
        parentId: row.parent_id || null,
        kind: row.kind,
        title: row.title,
        description: row.description,
        points: Number(row.points || 0),
        repeat: row.repeat_mode,
        isRoutine: Boolean(row.is_routine),
        routineFrom: row.routine_from || null,
        status: row.status,
        completedAt: row.completed_at || null,
        sortOrder: Number(row.sort_order || 0),
        depth: depthOf(row),
        childCount: stat.childCount,
        repeatChildCount: stat.repeatChildCount,
        pendingCount: stat.pending,
        progress: { done: stat.done, total: stat.total, percent },
        canComplete,
        readyToClaim: row.kind === 'goal' && row.status === 'active' && stat.childCount > 0 && stat.pending === 0,
      };
    });

    return { nodes, wallet: getWallet(userId) };
  }

  // 每天自动进清单的事情：主线 / 支线里勾了「每天自动加入清单」的，以及日常里设为「每天重复」的
  function materializeRoutineItems(userId, date) {
    const t = nowIso();
    db.prepare(
      `INSERT OR IGNORE INTO life_day_items
         (id, owner_id, node_id, plan_date, source, is_skipped, sort_order, done_at, created_at, updated_at)
       SELECT lower(hex(randomblob(16))), owner_id, id, ?, 'routine', 0, sort_order, NULL, ?, ?
       FROM life_nodes
       WHERE owner_id = ?
         AND kind = 'task' AND repeat_mode = 'daily'
         AND (is_routine = 1 OR track = 'daily')
         AND status = 'active'
         AND COALESCE(routine_from, substr(created_at, 1, 10)) <= ?`
    ).run(date, t, t, userId, date);
  }

  function buildDay(userId, date) {
    db.transaction(() => materializeRoutineItems(userId, date)).immediate();

    const rows = db
      .prepare(
        `SELECT i.id, i.node_id, i.source, i.done_at,
                n.track, n.kind, n.title, n.description, n.points, n.repeat_mode, n.parent_id, n.status
         FROM life_day_items i
         JOIN life_nodes n ON n.id = i.node_id
         WHERE i.owner_id = ? AND i.plan_date = ? AND i.is_skipped = 0
         ORDER BY i.sort_order ASC, i.created_at ASC, i.id ASC`
      )
      .all(userId, date);

    // 路径只来自主线 / 支线的上级；日常没有上级，不必把累积的日常节点全读进来
    const byId = new Map(
      loadNodeRows(userId)
        .filter((row) => row.track !== 'daily')
        .map((row) => [row.id, row])
    );
    // 已完成清单项显示实际入账的积分，之后改了事情积分也不会跟着变
    const awardedByNode = new Map(
      db
        .prepare(
          `SELECT node_id, COALESCE(SUM(delta), 0) AS total
           FROM life_point_ledger
           WHERE owner_id = ? AND plan_date = ? AND reason = 'task' AND node_id IS NOT NULL
           GROUP BY node_id`
        )
        .all(userId, date)
        .map((row) => [row.node_id, Number(row.total || 0)])
    );
    const items = rows.map((row) => {
      const path = [];
      let cursor = byId.get(row.node_id);
      let guard = 0;
      while (cursor && cursor.parent_id && guard < 64) {
        const parent = byId.get(cursor.parent_id);
        if (!parent) break;
        path.unshift(parent.title);
        cursor = parent;
        guard += 1;
      }
      return {
        id: row.id,
        nodeId: row.node_id,
        track: row.track,
        title: row.title,
        description: row.description,
        points: Number(row.points || 0),
        earnedPoints: row.done_at ? awardedByNode.get(row.node_id) || 0 : 0,
        repeat: row.repeat_mode,
        source: row.source,
        status: row.status,
        doneAt: row.done_at || null,
        path,
      };
    });
    items.sort((left, right) => TRACK_SORT[left.track] - TRACK_SORT[right.track]);

    const summary = {
      main: { total: 0, done: 0, points: 0 },
      side: { total: 0, done: 0, points: 0 },
      daily: { total: 0, done: 0, points: 0 },
    };
    for (const item of items) {
      const bucket = summary[item.track];
      bucket.total += 1;
      if (item.doneAt) {
        bucket.done += 1;
        bucket.points += item.earnedPoints;
      }
    }

    const earned = { main: 0, side: 0, daily: 0 };
    const earnedRows = db
      .prepare(
        `SELECT track, COALESCE(SUM(delta), 0) AS total
         FROM life_point_ledger
         WHERE owner_id = ? AND plan_date = ? AND delta > 0
         GROUP BY track`
      )
      .all(userId, date);
    for (const row of earnedRows) {
      if (row.track in earned) earned[row.track] = Number(row.total || 0);
    }

    return {
      date,
      isFuture: date > beijingDateKey(),
      items,
      summary,
      earned,
    };
  }

  function getOwnedDayItem(itemId, date, userId) {
    return db
      .prepare(
        `SELECT i.id, i.node_id, i.plan_date, i.source, i.done_at,
                n.track, n.kind, n.title, n.points, n.repeat_mode, n.status, n.parent_id
         FROM life_day_items i
         JOIN life_nodes n ON n.id = i.node_id
         WHERE i.id = ? AND i.plan_date = ? AND i.owner_id = ?`
      )
      .get(String(itemId || ''), date, userId);
  }

  // ---------- 写入辅助 ----------

  function awardPoints(userId, node, reason, planDate) {
    const points = Number(node.points || 0);
    if (points <= 0) return null;
    db.prepare(
      `INSERT INTO life_point_ledger
         (id, owner_id, track, delta, reason, node_id, title_snapshot, plan_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(uuidv4(), userId, node.track, points, reason, node.id, node.title, planDate, nowIso());
    return { track: node.track, points };
  }

  function revokePoints(userId, nodeId, reason) {
    return db
      .prepare('DELETE FROM life_point_ledger WHERE owner_id = ? AND node_id = ? AND reason = ?')
      .run(userId, nodeId, reason).changes;
  }

  function mapReward(row, redeemedCount) {
    return {
      id: row.id,
      track: row.track,
      title: row.title,
      description: row.description,
      cost: Number(row.cost || 0),
      stock: row.stock === null || row.stock === undefined ? null : Number(row.stock),
      isActive: Boolean(row.is_active),
      redeemedCount: Number(redeemedCount || 0),
      createdAt: row.created_at,
    };
  }

  function mapRedemption(row) {
    return {
      id: row.id,
      rewardId: row.reward_id || null,
      rewardTitle: row.reward_title,
      track: row.track,
      cost: Number(row.cost || 0),
      redeemedAt: row.redeemed_at,
      fulfilledAt: row.fulfilled_at || null,
    };
  }

  function mapLedgerEntry(row) {
    return {
      id: row.id,
      track: row.track,
      delta: Number(row.delta || 0),
      reason: row.reason,
      title: row.title_snapshot,
      planDate: row.plan_date || null,
      createdAt: row.created_at,
    };
  }

  function sendNodeResult(res, result, userId) {
    if (!result.ok) return fail(res, result.code, result.error);
    return res.json({ ok: true, tree: buildTree(userId), wallet: getWallet(userId) });
  }

  // ---------- 目标树 ----------

  app.get('/wf/api/life/tree', requireAuth, (req, res) => {
    res.json(buildTree(req.user.id));
  });

  app.post('/wf/api/life/nodes', requireAuth, (req, res) => {
    const userId = req.user.id;
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const kind = String(req.body?.kind || '');
    const parentId = req.body?.parentId ? String(req.body.parentId).trim() : '';
    const requestedTrack = String(req.body?.track || '').trim();
    const requestedRepeat = String(req.body?.repeat || 'once');

    if (!title) return fail(res, 400, '名称不能为空');
    if (title.length > MAX_LIFE_TITLE_LENGTH) {
      return fail(res, 400, `名称不能超过 ${MAX_LIFE_TITLE_LENGTH} 个字符`);
    }
    if (description.length > MAX_LIFE_DESCRIPTION_LENGTH) {
      return fail(res, 400, `说明不能超过 ${MAX_LIFE_DESCRIPTION_LENGTH} 个字符`);
    }
    if (!LIFE_NODE_KINDS.includes(kind)) return fail(res, 400, '请选择类型：目标或具体事情');

    const tx = db.transaction(() => {
      let parent = null;
      let track = requestedTrack;
      let depth = 0;
      if (parentId) {
        parent = getOwnedNode(parentId, userId);
        if (!parent) return { ok: false, code: 404, error: '上级不存在' };
        if (parent.kind !== 'goal') {
          return { ok: false, code: 409, error: '具体事情下面不能再拆分，请选择目标作为上级' };
        }
        if (parent.status !== 'active') {
          return { ok: false, code: 409, error: '已完成的目标不能继续添加子项，请先撤销完成' };
        }
        track = parent.track;
        depth = nodeDepth(parent) + 1;
        if (depth >= MAX_LIFE_NODE_DEPTH) {
          return { ok: false, code: 409, error: `层级最多 ${MAX_LIFE_NODE_DEPTH} 层` };
        }
      } else {
        if (!LIFE_TRACKS.includes(track)) {
          return { ok: false, code: 400, error: '请选择所属轨道：主线、支线或日常' };
        }
        if (track === 'main') {
          if (kind !== 'goal') return { ok: false, code: 409, error: '人生主线必须是目标' };
          const existing = db
            .prepare("SELECT id FROM life_nodes WHERE owner_id = ? AND track = 'main' AND parent_id IS NULL")
            .get(userId);
          if (existing) {
            return { ok: false, code: 409, error: '人生主线只能有一条，可以直接在主线下添加子项' };
          }
        }
      }

      // 日常只在每天的清单里新建（POST /wf/api/life/day/:date/daily）；通用建节点接口不接受日常
      if (track === 'daily') {
        return { ok: false, code: 409, error: '日常只在每天的清单里新建' };
      }

      const points = parsePoints(req.body?.points, parent ? Number(parent.points || 0) : DEFAULT_POINTS);
      if (points === null) {
        return { ok: false, code: 400, error: `积分应为 0 到 ${MAX_LIFE_POINTS} 的整数` };
      }
      const repeat = kind === 'task' && LIFE_REPEAT_MODES.includes(requestedRepeat) ? requestedRepeat : 'once';

      // 日常按天累积，不占目标树的节点额度
      const total = Number(
        db.prepare("SELECT COUNT(*) AS n FROM life_nodes WHERE owner_id = ? AND track <> 'daily'").get(userId).n || 0
      );
      if (total >= MAX_LIFE_NODES_PER_USER) {
        return { ok: false, code: 409, error: `节点总数不能超过 ${MAX_LIFE_NODES_PER_USER} 个` };
      }

      const nextOrder = parentId
        ? db
            .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM life_nodes WHERE owner_id = ? AND parent_id = ?')
            .get(userId, parentId).n
        : db
            .prepare(
              'SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM life_nodes WHERE owner_id = ? AND parent_id IS NULL AND track = ?'
            )
            .get(userId, track).n;

      const id = uuidv4();
      const t = nowIso();
      db.prepare(
        `INSERT INTO life_nodes
           (id, owner_id, track, parent_id, kind, title, description, points, repeat_mode,
            is_routine, routine_from, status, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 'active', ?, ?, ?)`
      ).run(id, userId, track, parentId || null, kind, title, description, points, repeat, Number(nextOrder || 0), t, t);
      return { ok: true, id };
    });

    let result;
    try {
      result = tx.immediate();
    } catch (error) {
      if (isUniqueConstraintError(error)) return fail(res, 409, '人生主线只能有一条');
      throw error;
    }
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, id: result.id, tree: buildTree(userId), wallet: getWallet(userId) });
  });

  app.post('/wf/api/life/nodes/:id', requireAuth, (req, res) => {
    const userId = req.user.id;
    const nodeId = String(req.params.id || '');
    const tx = db.transaction(() => {
      const node = getOwnedNode(nodeId, userId);
      if (!node) return { ok: false, code: 404, error: '节点不存在' };
      const kids = childCount(node.id, userId);

      let kind = node.kind;
      if (req.body?.kind !== undefined && String(req.body.kind) !== node.kind) {
        const nextKind = String(req.body.kind);
        if (!LIFE_NODE_KINDS.includes(nextKind)) return { ok: false, code: 400, error: '类型无效' };
        if (node.track === 'daily' && nextKind !== 'task') {
          return { ok: false, code: 409, error: '日常只有具体事情，没有长期目标' };
        }
        if (kids > 0) return { ok: false, code: 409, error: '已有子项的节点只能保持目标类型' };
        if (node.status !== 'active') {
          return { ok: false, code: 409, error: '已完成的节点不能切换类型，请先撤销完成' };
        }
        kind = nextKind;
      }

      const title = req.body?.title === undefined ? node.title : String(req.body.title || '').trim();
      const description =
        req.body?.description === undefined ? node.description : String(req.body.description || '').trim();
      if (!title) return { ok: false, code: 400, error: '名称不能为空' };
      if (title.length > MAX_LIFE_TITLE_LENGTH) {
        return { ok: false, code: 400, error: `名称不能超过 ${MAX_LIFE_TITLE_LENGTH} 个字符` };
      }
      if (description.length > MAX_LIFE_DESCRIPTION_LENGTH) {
        return { ok: false, code: 400, error: `说明不能超过 ${MAX_LIFE_DESCRIPTION_LENGTH} 个字符` };
      }

      const points = parsePoints(req.body?.points, Number(node.points || 0));
      if (points === null) {
        return { ok: false, code: 400, error: `积分应为 0 到 ${MAX_LIFE_POINTS} 的整数` };
      }

      const sortOrder =
        req.body?.sortOrder === undefined ? Number(node.sort_order || 0) : parseInteger(req.body.sortOrder);
      if (sortOrder === null || Math.abs(sortOrder) > MAX_LIFE_SORT_ORDER) {
        return { ok: false, code: 400, error: '排序值无效' };
      }

      let repeat = node.repeat_mode;
      if (kind === 'goal') {
        repeat = 'once';
      } else if (req.body?.repeat !== undefined && String(req.body.repeat) !== node.repeat_mode) {
        const nextRepeat = String(req.body.repeat);
        if (!LIFE_REPEAT_MODES.includes(nextRepeat)) return { ok: false, code: 400, error: '重复方式无效' };
        if (node.status !== 'active') {
          return { ok: false, code: 409, error: '已完成的事情不能切换重复方式，请先撤销完成' };
        }
        repeat = nextRepeat;
      }

      let isRoutine = req.body?.isRoutine === undefined ? Number(node.is_routine || 0) : req.body.isRoutine ? 1 : 0;
      if (kind !== 'task' || repeat !== 'daily') isRoutine = 0;
      let routineFrom = node.routine_from || null;
      if (!isRoutine) routineFrom = null;
      else if (!node.is_routine || !routineFrom) routineFrom = beijingDateKey();
      if (node.track === 'daily') {
        // 日常的「每天重复」本身就是每天自动进清单，不看「每天自动加入清单」开关；从它最早出现的那天算起
        isRoutine = repeat === 'daily' ? 1 : 0;
        if (!isRoutine) {
          routineFrom = null;
        } else if (!routineFrom) {
          const firstDate = db
            .prepare('SELECT MIN(plan_date) AS d FROM life_day_items WHERE node_id = ? AND owner_id = ?')
            .get(node.id, userId).d;
          routineFrom = firstDate || beijingDateKey();
        }
      }

      db.prepare(
        `UPDATE life_nodes
         SET kind = ?, title = ?, description = ?, points = ?, repeat_mode = ?,
             is_routine = ?, routine_from = ?, sort_order = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`
      ).run(kind, title, description, points, repeat, isRoutine, routineFrom, sortOrder, nowIso(), node.id, userId);

      const wasRoutine = Number(node.is_routine || 0) === 1 || (node.track === 'daily' && node.repeat_mode === 'daily');
      if (wasRoutine && isRoutine === 0) {
        // 日常改成「仅一次」时保留今天这一次，只清掉明天起还没做的
        const isDaily = node.track === 'daily';
        db.prepare(
          isDaily
            ? `DELETE FROM life_day_items
               WHERE node_id = ? AND owner_id = ? AND done_at IS NULL AND plan_date >= ?`
            : `DELETE FROM life_day_items
               WHERE node_id = ? AND owner_id = ? AND source = 'routine'
                 AND done_at IS NULL AND plan_date >= ?`
        ).run(node.id, userId, isDaily ? dateKeyOffset(1) : beijingDateKey());
      }
      return { ok: true };
    });
    sendNodeResult(res, tx.immediate(), userId);
  });

  app.delete('/wf/api/life/nodes/:id', requireAuth, (req, res) => {
    const userId = req.user.id;
    const nodeId = String(req.params.id || '');
    const tx = db.transaction(() => {
      const node = getOwnedNode(nodeId, userId);
      if (!node) return { ok: false, code: 404, error: '节点不存在' };
      // 子树、每日清单随外键级联删除；已获得的积分流水保留（节点置空、标题快照保留）。
      db.prepare('DELETE FROM life_nodes WHERE id = ? AND owner_id = ?').run(node.id, userId);
      return { ok: true };
    });
    sendNodeResult(res, tx.immediate(), userId);
  });

  app.post('/wf/api/life/nodes/:id/complete', requireAuth, (req, res) => {
    const userId = req.user.id;
    const nodeId = String(req.params.id || '');
    const tx = db.transaction(() => {
      const node = getOwnedNode(nodeId, userId);
      if (!node) return { ok: false, code: 404, error: '节点不存在' };
      if (node.status !== 'active') return { ok: true, already: true };

      const today = beijingDateKey();
      const t = nowIso();
      let awarded = null;
      if (node.kind === 'task') {
        if (isDailyTask(node)) {
          return { ok: false, code: 409, error: '每天重复的事情请在当天清单里勾选完成' };
        }
        db.prepare(
          "UPDATE life_nodes SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?"
        ).run(t, t, node.id, userId);
        db.prepare(
          'UPDATE life_day_items SET done_at = ?, updated_at = ? WHERE node_id = ? AND owner_id = ? AND plan_date = ? AND done_at IS NULL'
        ).run(t, t, node.id, userId, today);
        db.prepare(
          'DELETE FROM life_day_items WHERE node_id = ? AND owner_id = ? AND done_at IS NULL AND plan_date <> ?'
        ).run(node.id, userId, today);
        awarded = awardPoints(userId, node, 'task', today);
      } else {
        const pending = pendingChildCount(node.id, userId);
        if (pending > 0) {
          return { ok: false, code: 409, error: `还有 ${pending} 个子项没有完成，暂时不能完成这个目标` };
        }
        db.prepare(
          "UPDATE life_nodes SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?"
        ).run(t, t, node.id, userId);
        awarded = awardPoints(userId, node, 'goal', today);
      }
      return { ok: true, awarded };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, awarded: result.awarded || null, tree: buildTree(userId), wallet: getWallet(userId) });
  });

  app.post('/wf/api/life/nodes/:id/reopen', requireAuth, (req, res) => {
    const userId = req.user.id;
    const nodeId = String(req.params.id || '');
    const tx = db.transaction(() => {
      const node = getOwnedNode(nodeId, userId);
      if (!node) return { ok: false, code: 404, error: '节点不存在' };
      if (node.status === 'active') return { ok: true, already: true };
      if (isDailyTask(node)) {
        return { ok: false, code: 409, error: '每天重复的事情没有完成状态，请在清单里撤销当天记录' };
      }
      const parent = node.parent_id ? getOwnedNode(node.parent_id, userId) : null;
      if (parent && parent.status === 'completed') {
        return { ok: false, code: 409, error: '请先撤销上级目标的完成状态' };
      }
      const t = nowIso();
      db.prepare(
        "UPDATE life_nodes SET status = 'active', completed_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?"
      ).run(t, node.id, userId);
      db.prepare(
        'UPDATE life_day_items SET done_at = NULL, updated_at = ? WHERE node_id = ? AND owner_id = ? AND done_at IS NOT NULL'
      ).run(t, node.id, userId);
      revokePoints(userId, node.id, node.kind === 'goal' ? 'goal' : 'task');
      return { ok: true };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, tree: buildTree(userId), wallet: getWallet(userId) });
  });

  // ---------- 每日清单 ----------

  app.get('/wf/api/life/day/:date', requireAuth, (req, res) => {
    const date = String(req.params.date || '').trim();
    if (!isValidLifeDate(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    res.json({ day: buildDay(req.user.id, date) });
  });

  // 日常只在每天的清单里新建：同一个事务里建事情并排进当天
  app.post('/wf/api/life/day/:date/daily', requireAuth, (req, res) => {
    const userId = req.user.id;
    const date = String(req.params.date || '').trim();
    if (!isValidLifeDate(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');

    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const repeat = String(req.body?.repeat || 'once');
    if (!title) return fail(res, 400, '名称不能为空');
    if (title.length > MAX_LIFE_TITLE_LENGTH) {
      return fail(res, 400, `名称不能超过 ${MAX_LIFE_TITLE_LENGTH} 个字符`);
    }
    if (description.length > MAX_LIFE_DESCRIPTION_LENGTH) {
      return fail(res, 400, `说明不能超过 ${MAX_LIFE_DESCRIPTION_LENGTH} 个字符`);
    }
    if (!LIFE_REPEAT_MODES.includes(repeat)) return fail(res, 400, '重复方式无效');
    const points = parsePoints(req.body?.points, DEFAULT_POINTS);
    if (points === null) return fail(res, 400, `积分应为 0 到 ${MAX_LIFE_POINTS} 的整数`);

    const tx = db.transaction(() => {
      const count = Number(
        db
          .prepare('SELECT COUNT(*) AS n FROM life_day_items WHERE owner_id = ? AND plan_date = ? AND is_skipped = 0')
          .get(userId, date).n || 0
      );
      if (count >= MAX_LIFE_DAY_ITEMS) {
        return { ok: false, code: 409, error: `每天最多安排 ${MAX_LIFE_DAY_ITEMS} 项事情` };
      }

      const isRoutine = repeat === 'daily' ? 1 : 0;
      const nextNodeOrder = Number(
        db
          .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM life_nodes WHERE owner_id = ? AND parent_id IS NULL AND track = ?')
          .get(userId, 'daily').n || 0
      );
      const nextItemOrder = Number(
        db
          .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM life_day_items WHERE owner_id = ? AND plan_date = ?')
          .get(userId, date).n || 0
      );
      const id = uuidv4();
      const t = nowIso();
      db.prepare(
        `INSERT INTO life_nodes
           (id, owner_id, track, parent_id, kind, title, description, points, repeat_mode,
            is_routine, routine_from, status, sort_order, created_at, updated_at)
         VALUES (?, ?, 'daily', NULL, 'task', ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
      ).run(id, userId, title, description, points, repeat, isRoutine, isRoutine ? date : null, nextNodeOrder, t, t);
      db.prepare(
        `INSERT INTO life_day_items
           (id, owner_id, node_id, plan_date, source, is_skipped, sort_order, done_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)`
      ).run(uuidv4(), userId, id, date, isRoutine ? 'routine' : 'manual', nextItemOrder, t, t);
      return { ok: true, id };
    });

    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, id: result.id, day: buildDay(userId, date), tree: buildTree(userId), wallet: getWallet(userId) });
  });

  app.post('/wf/api/life/day/:date/items', requireAuth, (req, res) => {
    const userId = req.user.id;
    const date = String(req.params.date || '').trim();
    const nodeId = String(req.body?.nodeId || '').trim();
    if (!isValidLifeDate(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (!nodeId) return fail(res, 400, '请选择要安排的事情');

    const tx = db.transaction(() => {
      const node = getOwnedNode(nodeId, userId);
      if (!node) return { ok: false, code: 404, error: '任务不存在' };
      if (node.kind !== 'task') return { ok: false, code: 409, error: '只有具体事情可以排入每日清单' };
      if (node.status !== 'active') return { ok: false, code: 409, error: '该事情已完成，无需再排入清单' };
      if (node.track === 'daily') return { ok: false, code: 409, error: '日常只在每天的清单里新建' };

      const existing = db
        .prepare('SELECT id, is_skipped FROM life_day_items WHERE owner_id = ? AND plan_date = ? AND node_id = ?')
        .get(userId, date, node.id);
      if (existing) {
        if (!existing.is_skipped) return { ok: false, code: 409, error: '该事情已在当天清单中' };
        db.prepare('UPDATE life_day_items SET is_skipped = 0, updated_at = ? WHERE id = ?').run(nowIso(), existing.id);
        return { ok: true };
      }

      const count = Number(
        db
          .prepare('SELECT COUNT(*) AS n FROM life_day_items WHERE owner_id = ? AND plan_date = ? AND is_skipped = 0')
          .get(userId, date).n || 0
      );
      if (count >= MAX_LIFE_DAY_ITEMS) {
        return { ok: false, code: 409, error: `每天最多安排 ${MAX_LIFE_DAY_ITEMS} 项事情` };
      }

      const nextOrder = Number(
        db
          .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM life_day_items WHERE owner_id = ? AND plan_date = ?')
          .get(userId, date).n || 0
      );
      const t = nowIso();
      db.prepare(
        `INSERT INTO life_day_items
           (id, owner_id, node_id, plan_date, source, is_skipped, sort_order, done_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'manual', 0, ?, NULL, ?, ?)`
      ).run(uuidv4(), userId, node.id, date, nextOrder, t, t);
      return { ok: true };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, day: buildDay(userId, date), tree: buildTree(userId) });
  });

  app.delete('/wf/api/life/day/:date/items/:itemId', requireAuth, (req, res) => {
    const userId = req.user.id;
    const date = String(req.params.date || '').trim();
    const itemId = String(req.params.itemId || '');
    if (!isValidLifeDate(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');

    const tx = db.transaction(() => {
      const item = db
        .prepare(
          `SELECT i.id, i.node_id, i.source, i.done_at, n.track, n.repeat_mode
           FROM life_day_items i
           JOIN life_nodes n ON n.id = i.node_id
           WHERE i.id = ? AND i.owner_id = ? AND i.plan_date = ?`
        )
        .get(itemId, userId, date);
      if (!item) return { ok: false, code: 404, error: '清单项不存在' };
      if (item.done_at) {
        return { ok: false, code: 409, error: '已完成的事情不能移出清单，请先撤销完成' };
      }
      const isDaily = item.track === 'daily';
      if (item.source === 'routine' || (isDaily && item.repeat_mode === 'daily')) {
        // 每天重复的事情只对当天隐藏，后续日期仍会自动出现
        db.prepare('UPDATE life_day_items SET is_skipped = 1, updated_at = ? WHERE id = ?').run(nowIso(), item.id);
      } else if (isDaily) {
        // 只属于这一天的日常：移出清单就是删除这件事（连同它在这一天的记录）
        db.prepare('DELETE FROM life_nodes WHERE id = ? AND owner_id = ?').run(item.node_id, userId);
      } else {
        db.prepare('DELETE FROM life_day_items WHERE id = ?').run(item.id);
      }
      return { ok: true };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, day: buildDay(userId, date), tree: buildTree(userId) });
  });

  app.post('/wf/api/life/day/:date/items/:itemId/done', requireAuth, (req, res) => {
    const userId = req.user.id;
    const date = String(req.params.date || '').trim();
    const itemId = String(req.params.itemId || '');
    const done = req.body?.done === undefined ? true : Boolean(req.body.done);
    if (!isValidLifeDate(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');

    const tx = db.transaction(() => {
      const item = getOwnedDayItem(itemId, date, userId);
      if (!item) return { ok: false, code: 404, error: '清单项不存在' };
      const t = nowIso();

      if (done) {
        if (date > beijingDateKey()) {
          return { ok: false, code: 409, error: '未来日期的事情到当天才能完成' };
        }
        if (item.done_at) return { ok: true, already: true };
        if (item.status !== 'active') return { ok: false, code: 409, error: '该事情已完成' };

        const marked = db
          .prepare('UPDATE life_day_items SET done_at = ?, updated_at = ? WHERE id = ? AND done_at IS NULL')
          .run(t, t, item.id);
        if (!marked.changes) return { ok: true, already: true };

        if (!isDailyTask(item)) {
          db.prepare(
            "UPDATE life_nodes SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND status = 'active'"
          ).run(t, t, item.node_id, userId);
          db.prepare(
            'DELETE FROM life_day_items WHERE node_id = ? AND owner_id = ? AND id <> ? AND done_at IS NULL'
          ).run(item.node_id, userId, item.id);
        }
        const awarded = awardPoints(
          userId,
          { id: item.node_id, track: item.track, title: item.title, points: item.points },
          'task',
          date
        );
        return { ok: true, awarded };
      }

      if (!item.done_at) return { ok: true, already: true };
      if (!isDailyTask(item)) {
        const parent = item.parent_id ? getOwnedNode(item.parent_id, userId) : null;
        if (parent && parent.status === 'completed') {
          return { ok: false, code: 409, error: '请先撤销上级目标的完成状态' };
        }
        db.prepare(
          "UPDATE life_nodes SET status = 'active', completed_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?"
        ).run(t, item.node_id, userId);
      }
      db.prepare('UPDATE life_day_items SET done_at = NULL, updated_at = ? WHERE id = ?').run(t, item.id);
      db.prepare(
        "DELETE FROM life_point_ledger WHERE owner_id = ? AND node_id = ? AND reason = 'task' AND plan_date = ?"
      ).run(userId, item.node_id, date);
      return { ok: true, awarded: null };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({
      ok: true,
      already: Boolean(result.already),
      awarded: result.awarded || null,
      day: buildDay(userId, date),
      tree: buildTree(userId),
      wallet: getWallet(userId),
    });
  });

  // ---------- 生命商店 ----------

  app.get('/wf/api/life/shop', requireAuth, (req, res) => {
    const userId = req.user.id;
    const rewardRows = db
      .prepare('SELECT * FROM life_rewards WHERE owner_id = ? ORDER BY is_active DESC, created_at ASC, id ASC')
      .all(userId);
    const countRows = db
      .prepare('SELECT reward_id, COUNT(*) AS n FROM life_redemptions WHERE owner_id = ? AND reward_id IS NOT NULL GROUP BY reward_id')
      .all(userId);
    const countMap = new Map(countRows.map((row) => [row.reward_id, Number(row.n || 0)]));
    const rewards = rewardRows
      .map((row) => mapReward(row, countMap.get(row.id)))
      .sort((left, right) => TRACK_SORT[left.track] - TRACK_SORT[right.track]);

    const redemptions = db
      .prepare('SELECT * FROM life_redemptions WHERE owner_id = ? ORDER BY redeemed_at DESC, rowid DESC LIMIT ?')
      .all(userId, MAX_LIFE_HISTORY_ITEMS)
      .map(mapRedemption);
    const ledger = db
      .prepare('SELECT * FROM life_point_ledger WHERE owner_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(userId, MAX_LIFE_HISTORY_ITEMS)
      .map(mapLedgerEntry);

    res.json({ wallet: getWallet(userId), rewards, redemptions, ledger });
  });

  app.post('/wf/api/life/rewards', requireAuth, (req, res) => {
    const userId = req.user.id;
    const track = String(req.body?.track || '').trim();
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const cost = parseCost(req.body?.cost);
    const stock = parseStock(req.body?.stock);

    if (!LIFE_TRACKS.includes(track)) return fail(res, 400, '请选择奖励所属轨道：主线、支线或日常');
    if (!title) return fail(res, 400, '奖励名称不能为空');
    if (title.length > MAX_LIFE_TITLE_LENGTH) {
      return fail(res, 400, `奖励名称不能超过 ${MAX_LIFE_TITLE_LENGTH} 个字符`);
    }
    if (description.length > MAX_LIFE_DESCRIPTION_LENGTH) {
      return fail(res, 400, `奖励说明不能超过 ${MAX_LIFE_DESCRIPTION_LENGTH} 个字符`);
    }
    if (cost === null) return fail(res, 400, `兑换积分应为 1 到 ${MAX_LIFE_REWARD_COST} 的整数`);
    if (Number.isNaN(stock)) return fail(res, 400, `库存应为 0 到 ${MAX_LIFE_REWARD_STOCK} 的整数，或留空表示不限`);

    const tx = db.transaction(() => {
      const count = Number(
        db.prepare('SELECT COUNT(*) AS n FROM life_rewards WHERE owner_id = ?').get(userId).n || 0
      );
      if (count >= MAX_LIFE_REWARDS_PER_USER) {
        return { ok: false, code: 409, error: `奖励总数不能超过 ${MAX_LIFE_REWARDS_PER_USER} 个` };
      }
      const id = uuidv4();
      const t = nowIso();
      db.prepare(
        `INSERT INTO life_rewards
           (id, owner_id, track, title, description, cost, stock, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(id, userId, track, title, description, cost, stock, t, t);
      return { ok: true, id };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, id: result.id, wallet: getWallet(userId) });
  });

  app.post('/wf/api/life/rewards/:id', requireAuth, (req, res) => {
    const userId = req.user.id;
    const rewardId = String(req.params.id || '');
    const tx = db.transaction(() => {
      const reward = db.prepare('SELECT * FROM life_rewards WHERE id = ? AND owner_id = ?').get(rewardId, userId);
      if (!reward) return { ok: false, code: 404, error: '奖励不存在' };

      const title = req.body?.title === undefined ? reward.title : String(req.body.title || '').trim();
      const description =
        req.body?.description === undefined ? reward.description : String(req.body.description || '').trim();
      const cost = req.body?.cost === undefined ? Number(reward.cost) : parseCost(req.body.cost);
      const stock = req.body?.stock === undefined
        ? reward.stock === null || reward.stock === undefined
          ? null
          : Number(reward.stock)
        : parseStock(req.body.stock);
      const isActive = req.body?.isActive === undefined ? Number(reward.is_active || 0) : req.body.isActive ? 1 : 0;

      if (!title) return { ok: false, code: 400, error: '奖励名称不能为空' };
      if (title.length > MAX_LIFE_TITLE_LENGTH) {
        return { ok: false, code: 400, error: `奖励名称不能超过 ${MAX_LIFE_TITLE_LENGTH} 个字符` };
      }
      if (description.length > MAX_LIFE_DESCRIPTION_LENGTH) {
        return { ok: false, code: 400, error: `奖励说明不能超过 ${MAX_LIFE_DESCRIPTION_LENGTH} 个字符` };
      }
      if (cost === null) return { ok: false, code: 400, error: `兑换积分应为 1 到 ${MAX_LIFE_REWARD_COST} 的整数` };
      if (Number.isNaN(stock)) {
        return { ok: false, code: 400, error: `库存应为 0 到 ${MAX_LIFE_REWARD_STOCK} 的整数，或留空表示不限` };
      }

      // 奖励所属轨道创建后不可更改：它决定了消耗哪一种积分，也保证三种积分互不通用。
      db.prepare(
        `UPDATE life_rewards
         SET title = ?, description = ?, cost = ?, stock = ?, is_active = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`
      ).run(title, description, cost, stock, isActive, nowIso(), reward.id, userId);
      return { ok: true };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, wallet: getWallet(userId) });
  });

  app.delete('/wf/api/life/rewards/:id', requireAuth, (req, res) => {
    const userId = req.user.id;
    const rewardId = String(req.params.id || '');
    const tx = db.transaction(() => {
      const reward = db.prepare('SELECT id FROM life_rewards WHERE id = ? AND owner_id = ?').get(rewardId, userId);
      if (!reward) return { ok: false, code: 404, error: '奖励不存在' };
      db.prepare('DELETE FROM life_rewards WHERE id = ? AND owner_id = ?').run(reward.id, userId);
      return { ok: true };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, wallet: getWallet(userId) });
  });

  app.post('/wf/api/life/rewards/:id/redeem', requireAuth, (req, res) => {
    const userId = req.user.id;
    const rewardId = String(req.params.id || '');
    const tx = db.transaction(() => {
      const reward = db.prepare('SELECT * FROM life_rewards WHERE id = ? AND owner_id = ?').get(rewardId, userId);
      if (!reward) return { ok: false, code: 404, error: '奖励不存在' };
      if (!reward.is_active) return { ok: false, code: 409, error: '该奖励已下架' };
      const cost = Number(reward.cost || 0);
      const wallet = getWallet(userId);
      if (wallet[reward.track] < cost) {
        return {
          ok: false,
          code: 409,
          error: `${LIFE_TRACK_LABELS[reward.track]}积分不足，还差 ${cost - wallet[reward.track]} 分`,
        };
      }
      if (reward.stock !== null && reward.stock !== undefined) {
        const updated = db
          .prepare('UPDATE life_rewards SET stock = stock - 1, updated_at = ? WHERE id = ? AND stock > 0')
          .run(nowIso(), reward.id);
        if (!updated.changes) return { ok: false, code: 409, error: '该奖励已兑完' };
      }

      const t = nowIso();
      const redemptionId = uuidv4();
      db.prepare(
        `INSERT INTO life_redemptions
           (id, owner_id, reward_id, reward_title, track, cost, redeemed_at, fulfilled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
      ).run(redemptionId, userId, reward.id, reward.title, reward.track, cost, t);
      db.prepare(
        `INSERT INTO life_point_ledger
           (id, owner_id, track, delta, reason, node_id, reward_id, title_snapshot, plan_date, created_at)
         VALUES (?, ?, ?, ?, 'redeem', NULL, ?, ?, ?, ?)`
      ).run(uuidv4(), userId, reward.track, -cost, reward.id, reward.title, beijingDateKey(), t);
      return { ok: true, redemptionId, track: reward.track, cost };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({
      ok: true,
      redemptionId: result.redemptionId,
      track: result.track,
      cost: result.cost,
      wallet: getWallet(userId),
    });
  });

  app.post('/wf/api/life/redemptions/:id/fulfill', requireAuth, (req, res) => {
    const userId = req.user.id;
    const redemptionId = String(req.params.id || '');
    const fulfilled = req.body?.fulfilled === undefined ? true : Boolean(req.body.fulfilled);
    const tx = db.transaction(() => {
      const redemption = db
        .prepare('SELECT id FROM life_redemptions WHERE id = ? AND owner_id = ?')
        .get(redemptionId, userId);
      if (!redemption) return { ok: false, code: 404, error: '兑换记录不存在' };
      db.prepare('UPDATE life_redemptions SET fulfilled_at = ? WHERE id = ? AND owner_id = ?').run(
        fulfilled ? nowIso() : null,
        redemption.id,
        userId
      );
      return { ok: true };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true });
  });
}

module.exports = { registerLifeRoutes };
