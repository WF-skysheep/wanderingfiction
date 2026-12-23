const { v4: uuidv4, v5: uuidv5 } = require('uuid');
const {
  LIFE_TRACKS,
  LIFE_TRACK_LABELS,
  LIFE_NODE_KINDS,
  LIFE_REPEAT_MODES,
  LIFE_AUTO_TRIGGERS,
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
  beijingDateKey,
  beijingDateKeyFromTimestamp,
  isValidDateKey,
  parseInteger,
  fail,
  isUniqueConstraintError,
} = require('../wf-shared');

const TRACK_SORT = { main: 0, side: 1, daily: 2 };
const DEFAULT_POINTS = 10;
const MAX_LIFE_SORT_ORDER = 100000;

// 首页只读统计和清单共用重复、顺延的判定，避免在浏览首页时生成清单记录。
const ROUTINE_WHERE = `WHERE owner_id = @userId
  AND kind = 'task' AND repeat_mode = 'daily'
  AND (is_routine = 1 OR track = 'daily')
  AND status = 'active'
  AND (routine_until IS NULL OR routine_until >= @date)
  AND COALESCE(routine_from, substr(created_at, 1, 10)) <= @date`;
const CARRIED_WHERE = `WHERE i.owner_id = @userId AND i.plan_date < @date AND i.is_skipped = 0 AND i.done_at IS NULL
  AND i.source = 'manual' AND n.track <> 'daily' AND n.status = 'active'
  AND NOT EXISTS (
    SELECT 1 FROM life_day_items x
    WHERE x.owner_id = i.owner_id AND x.node_id = i.node_id AND x.plan_date = @date
  )`;

function normalizeAutoTrigger(raw) {
  const val = String(raw == null ? '' : raw).trim();
  return LIFE_AUTO_TRIGGERS.includes(val) ? val : null;
}

function triggerLinkedLifeTasks(db, userId, triggerType) {
  const safeTrigger = normalizeAutoTrigger(triggerType);
  if (!userId || !safeTrigger) return [];
  const today = beijingDateKey();
  const tx = db.transaction(() => {
    const t = nowIso();
    db.prepare(
      `INSERT OR IGNORE INTO life_day_items
         (id, owner_id, node_id, plan_date, source, is_skipped, sort_order, done_at, created_at, updated_at)
       SELECT lower(hex(randomblob(16))), owner_id, id, @date, 'routine', 0, sort_order, NULL, @t, @t
       FROM life_nodes
       ${ROUTINE_WHERE}`
    ).run({ date: today, t, userId });

    const todayRows = db
      .prepare(
        `SELECT i.id, i.node_id, i.plan_date, n.track, n.title, n.points, n.repeat_mode, n.status, 0 AS carried
         FROM life_day_items i
         JOIN life_nodes n ON n.id = i.node_id
         WHERE i.owner_id = ? AND i.plan_date = ? AND i.is_skipped = 0 AND i.done_at IS NULL
           AND n.kind = 'task' AND n.status = 'active' AND n.auto_trigger = ?
         ORDER BY i.sort_order ASC, i.created_at ASC`
      )
      .all(userId, today, safeTrigger);

    const carriedRows = db
      .prepare(
        `SELECT i.id, i.node_id, i.plan_date, n.track, n.title, n.points, n.repeat_mode, n.status, 1 AS carried
         FROM life_day_items i
         JOIN life_nodes n ON n.id = i.node_id
         ${CARRIED_WHERE}
           AND n.kind = 'task' AND n.auto_trigger = @trigger
         ORDER BY i.plan_date ASC, i.sort_order ASC, i.created_at ASC`
      )
      .all({ userId, date: today, trigger: safeTrigger });

    const seen = new Set();
    const candidates = [];
    for (const row of [...todayRows, ...carriedRows]) {
      if (seen.has(row.node_id)) continue;
      seen.add(row.node_id);
      candidates.push(row);
    }

    const synced = [];
    for (const item of candidates) {
      const marked = item.carried
        ? db
            .prepare('UPDATE life_day_items SET plan_date = ?, done_at = ?, updated_at = ? WHERE id = ? AND done_at IS NULL')
            .run(today, t, t, item.id)
        : db
            .prepare('UPDATE life_day_items SET done_at = ?, updated_at = ? WHERE id = ? AND done_at IS NULL')
            .run(t, t, item.id);
      if (!marked.changes) continue;

      if (item.repeat_mode !== 'daily') {
        db.prepare(
          "UPDATE life_nodes SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND owner_id = ? AND status = 'active'"
        ).run(t, t, item.node_id, userId);
        db.prepare(
          'DELETE FROM life_day_items WHERE node_id = ? AND owner_id = ? AND id <> ? AND done_at IS NULL'
        ).run(item.node_id, userId, item.id);
      }

      const points = Number(item.points || 0);
      if (points > 0) {
        db.prepare(
          `INSERT INTO life_point_ledger
             (id, owner_id, track, delta, reason, node_id, title_snapshot, plan_date, created_at)
           VALUES (?, ?, ?, ?, 'task', ?, ?, ?, ?)`
        ).run(uuidv4(), userId, item.track, points, item.node_id, item.title, today, t);
      }
      synced.push({
        id: item.id,
        nodeId: item.node_id,
        title: item.title,
        track: item.track,
        points,
      });
    }
    return synced;
  });
  return tx.immediate();
}

function getTodayCounts(db, userId, date) {
  // 当天已有记录（包括已跳过的）优先。UNION 按 node_id 合并多日顺延与待生成的重复项。
  return db.prepare(
    `SELECT COUNT(*) AS total, COUNT(done_at) AS done FROM (
       SELECT node_id, done_at FROM life_day_items
        WHERE owner_id = @userId AND plan_date = @date AND is_skipped = 0
       UNION
       SELECT n.id, NULL FROM life_nodes n
        ${ROUTINE_WHERE}
          AND NOT EXISTS (
            SELECT 1 FROM life_day_items x
             WHERE x.owner_id = n.owner_id AND x.node_id = n.id AND x.plan_date = @date
          )
       UNION
       SELECT i.node_id, NULL FROM life_day_items i JOIN life_nodes n ON n.id = i.node_id
        ${CARRIED_WHERE}
     )`
  ).get({ userId, date });
}

function isValidLifeDate(value) {
  return isValidDateKey(value) && value >= LIFE_MIN_DATE_KEY && value <= LIFE_MAX_DATE_KEY;
}

function shiftDateKey(dateKey, days) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function diffDateDays(laterKey, earlierKey) {
  const later = Date.parse(`${laterKey}T00:00:00Z`);
  const earlier = Date.parse(`${earlierKey}T00:00:00Z`);
  return Math.round((later - earlier) / 86400000);
}

function weekStartMonday(dateKey) {
  const dow = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return shiftDateKey(dateKey, dow === 0 ? -6 : 1 - dow);
}

function shiftMonthKey(monthKey, deltaMonths) {
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function resolveDayKey(planDate, createdAt) {
  if (planDate && isValidDateKey(planDate)) return planDate;
  return beijingDateKeyFromTimestamp(createdAt) || '';
}

function isRoutineDayItem(item) {
  return item.source === 'routine' || (item.track === 'daily' && item.repeat_mode === 'daily');
}

class TxAbortError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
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

  // 树、每日清单和提交时读取相同的编辑字段。时间戳只有秒级精度，不能用作版本。
  function nodeEditSnapshot(row) {
    const fields = {
      id: row.node_id || row.id,
      track: row.track,
      parentId: row.parent_id || null,
      kind: row.kind,
      isOngoing: row.kind === 'goal' && Boolean(row.is_ongoing),
      title: row.title,
      description: row.description || '',
      points: Number(row.points || 0),
      repeat: row.repeat_mode,
      isRoutine: Boolean(row.is_routine),
      routineFrom: row.routine_from || null,
      routineUntil: row.routine_until || null,
      autoTrigger: row.kind === 'task' ? String(row.auto_trigger || '') : '',
      status: row.status,
      completedAt: row.completed_at || null,
    };
    return { ...fields, version: uuidv5(JSON.stringify(fields), uuidv5.URL) };
  }

  function changedNode(req, node) {
    if (req.body?.ifVersion === undefined) return null; // 保留旧客户端请求格式。
    const current = nodeEditSnapshot(node);
    return req.body.ifVersion === current.version ? null
      : { ok: false, code: 409, error: '这项内容已更新，请核对后再操作', current };
  }

  // Each form submission has its own optional ID. Check it inside the same write transaction,
  // before capacity checks, sibling moves, or recurring day entries can run a second time.
  function createTransaction(req, scope, create) {
    const key = req.body?.createKey;
    return db.transaction(() => {
      if (key == null) return create(uuidv4());
      if (typeof key !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key)) {
        return { ok: false, code: 400, error: '添加请求标识无效' };
      }
      const userId = req.user.id;
      const id = uuidv5(JSON.stringify(['life-create', userId, scope, key]), uuidv5.URL);
      const row = scope === 'reward'
        ? db.prepare('SELECT * FROM life_rewards WHERE id = ? AND owner_id = ?').get(id, userId)
        : getOwnedNode(id, userId);
      if (!row) return create(id);
      const body = req.body;
      if (row.title !== String(body.title || '').trim() || row.description !== String(body.description || '').trim() ||
          (scope === 'node' && row.kind !== body.kind) ||
          (scope === 'reward' && (row.track !== body.track || row.cost !== Number(body.cost)))) {
        return { ok: false, code: 409, error: '这次添加已处理，内容有变化，请刷新核对' };
      }
      const item = scope === 'node' && row.kind === 'task' && (body.planDate || body.schedule === true)
        ? db.prepare(`SELECT plan_date FROM life_day_items WHERE node_id = ? AND owner_id = ?
            AND source = 'manual' AND is_skipped = 0 ORDER BY created_at LIMIT 1`).get(id, userId)
        : null;
      return { ok: true, id, scheduled: Boolean(item), planDate: item?.plan_date || '' };
    });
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

  // 同一上级下的兄弟节点，按显示顺序排列（顶层节点按轨道分组）
  function loadSiblings(userId, parentId, track) {
    return db
      .prepare(
        `SELECT id, kind, status FROM life_nodes
         WHERE owner_id = ? AND parent_id IS ? AND track = ?
         ORDER BY sort_order ASC, created_at ASC, id ASC`
      )
      .all(userId, parentId || null, track);
  }

  function writeSiblingOrder(userId, ids) {
    const update = db.prepare('UPDATE life_nodes SET sort_order = ? WHERE id = ? AND owner_id = ?');
    ids.forEach((id, index) => update.run(index, id, userId));
  }

  // 节点子树里最深的层数（叶子为 0），用于判断套一层目标后会不会超出层级上限
  function subtreeRelativeDepth(nodeId, userId) {
    const rows = db.prepare('SELECT id, parent_id FROM life_nodes WHERE owner_id = ?').all(userId);
    const children = new Map();
    for (const row of rows) {
      const key = row.parent_id || '';
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(row.id);
    }
    const walk = (id, depth) => {
      let deepest = depth;
      for (const kid of children.get(id) || []) deepest = Math.max(deepest, walk(kid, depth + 1));
      return deepest;
    };
    return walk(nodeId, 0);
  }

  // 阶段目标只能包含任务和子阶段。子阶段未完成就阻塞父级，完成后本身就算一次性进度。
  // 展示和领取共用同一判断，领取事务只读取直系子项，不在写锁内汇总整棵树和积分历史。
  function childRequirements(kids) {
    let pending = 0;
    let repeatChildCount = 0;
    for (const kid of kids) {
      if (isDailyTask(kid)) repeatChildCount += 1;
      else if (kid.status !== 'completed' && !(kid.kind === 'goal' && kid.is_ongoing)) pending += 1;
    }
    return { pending, repeatChildCount, repeatOnly: repeatChildCount > 0 && repeatChildCount === kids.length };
  }

  function hasOngoingChild(nodeId, userId) {
    return Boolean(
      db
        .prepare(
          `SELECT 1 FROM life_nodes
           WHERE parent_id = ? AND owner_id = ? AND kind = 'goal' AND is_ongoing = 1
           LIMIT 1`
        )
        .get(nodeId, userId)
    );
  }

  function loadNodeRows(userId) {
    return db
      .prepare(
        `SELECT id, owner_id, track, parent_id, kind, is_ongoing, title, description, points, repeat_mode,
                is_routine, routine_from, routine_until, status, sort_order, completed_at, created_at, updated_at
         FROM life_nodes
         WHERE owner_id = ?
         ORDER BY sort_order ASC, created_at ASC, id ASC`
      )
      .all(userId);
  }

  // 进度口径：叶子节点中「仅一次」的事情与没有子项的目标计入分母；每天重复的习惯不计入。
  function buildTree(userId) {
    const today = beijingDateKey();
    const start30 = shiftDateKey(today, -29);
    const start7 = shiftDateKey(today, -6);
    const spark14Dates = Array.from({ length: 14 }, (_, idx) => shiftDateKey(today, idx - 13));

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

    // 每个节点实际入账的积分：完成事情 / 目标时发放，撤销完成时删除；每天重复的事情每完成一次记一条
    const awardByNode = new Map(
      db
        .prepare(
          `SELECT node_id, COALESCE(SUM(delta), 0) AS total
           FROM life_point_ledger
           WHERE owner_id = ? AND node_id IS NOT NULL AND reason IN ('task', 'goal') AND delta > 0
           GROUP BY node_id`
        )
        .all(userId)
        .map((row) => [row.node_id, Number(row.total || 0)])
    );

    // 近 30 天节点入账积分与活跃日期（向目标子树向上汇总，用于长期目标近期投入节奏）
    const recentPointsByNode = new Map();
    const recentActiveByNode = new Map();
    const markRecentActive = (nodeId, dayKey) => {
      if (!nodeId || !dayKey || dayKey < start30 || dayKey > today) return;
      if (!recentActiveByNode.has(nodeId)) recentActiveByNode.set(nodeId, new Set());
      recentActiveByNode.get(nodeId).add(dayKey);
    };
    const recentAwardRows = db
      .prepare(
        `SELECT node_id, plan_date, created_at, delta
         FROM life_point_ledger
         WHERE owner_id = ? AND node_id IS NOT NULL AND reason IN ('task', 'goal') AND delta > 0`
      )
      .all(userId);
    for (const award of recentAwardRows) {
      const dayKey = resolveDayKey(award.plan_date, award.created_at);
      if (!dayKey || dayKey < start30 || dayKey > today) continue;
      if (!recentPointsByNode.has(award.node_id)) recentPointsByNode.set(award.node_id, new Map());
      const map = recentPointsByNode.get(award.node_id);
      map.set(dayKey, (map.get(dayKey) || 0) + Number(award.delta || 0));
      markRecentActive(award.node_id, dayKey);
    }
    const recentDoneRows = db
      .prepare(
        `SELECT node_id, plan_date AS day_key
         FROM life_day_items
         WHERE owner_id = ? AND done_at IS NOT NULL AND plan_date >= ? AND plan_date <= ?
         GROUP BY node_id, plan_date`
      )
      .all(userId, start30, today);
    for (const doneRow of recentDoneRows) {
      markRecentActive(doneRow.node_id, doneRow.day_key);
    }
    for (const row of rows) {
      if (row.status === 'completed' && row.completed_at) {
        markRecentActive(row.id, beijingDateKeyFromTimestamp(row.completed_at));
      }
    }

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
      const ongoing = row.kind === 'goal' && Boolean(row.is_ongoing);
      let total = 0;
      let done = 0;
      // 这棵子树里已获得的积分：自己 + 所有下级
      let earned = Number(awardByNode.get(row.id) || 0);
      const recentDayPoints = new Map(recentPointsByNode.get(row.id) || []);
      const recentActiveDays = new Set(recentActiveByNode.get(row.id) || []);
      for (const kid of kids) {
        const kidStats = visit(kid);
        total += kidStats.total;
        done += kidStats.done;
        earned += kidStats.earned;
        for (const [dayKey, pts] of kidStats.recentDayPoints.entries()) {
          recentDayPoints.set(dayKey, (recentDayPoints.get(dayKey) || 0) + pts);
        }
        for (const dayKey of kidStats.recentActiveDays) {
          recentActiveDays.add(dayKey);
        }
      }
      const isLeaf = kids.length === 0;
      const countable =
        (row.kind === 'goal' && !ongoing && isLeaf) || (row.kind === 'task' && row.repeat_mode === 'once');
      if (countable) {
        total += 1;
        if (row.status === 'completed') done += 1;
      }
      const value = {
        total,
        done,
        ...childRequirements(kids),
        childCount: kids.length,
        earned,
        recentDayPoints,
        recentActiveDays,
      };
      stats.set(row.id, value);
      return value;
    }

    for (const row of rows) {
      if (!stats.has(row.id)) visit(row);
    }

    const nodes = rows.map((row) => {
      const stat = stats.get(row.id);
      const daily = isDailyTask(row);
      const ongoing = row.kind === 'goal' && Boolean(row.is_ongoing);
      const percent =
        stat.total > 0
          ? Math.round((stat.done / stat.total) * 100)
          : row.status === 'completed'
            ? 100
            : 0;
      const repeatOnlyGoal = !ongoing && row.kind === 'goal' && stat.repeatOnly;
      const canComplete =
        !ongoing &&
        row.status === 'active' &&
        ((row.kind === 'goal' && stat.pending === 0 && !repeatOnlyGoal) ||
          (row.kind === 'task' && !daily));
      let recent;
      if (row.kind === 'goal') {
        let points7 = 0;
        let points30 = 0;
        for (const [dayKey, pts] of stat.recentDayPoints.entries()) {
          points30 += pts;
          if (dayKey >= start7) points7 += pts;
        }
        const spark14 = spark14Dates.map((dayKey) => Number(stat.recentDayPoints.get(dayKey) || 0));
        const spark14Active = spark14Dates.map((dayKey) =>
          stat.recentActiveDays.has(dayKey) || Number(stat.recentDayPoints.get(dayKey) || 0) > 0 ? 1 : 0
        );
        recent = {
          points7,
          points30,
          activeDays30: stat.recentActiveDays.size,
          spark14,
          spark14Active,
        };
      }
      return {
        ...nodeEditSnapshot(row),
        sortOrder: Number(row.sort_order || 0),
        depth: depthOf(row),
        childCount: stat.childCount,
        repeatChildCount: stat.repeatChildCount,
        repeatOnly: repeatOnlyGoal,
        pendingCount: stat.pending,
        progress: { done: stat.done, total: stat.total, percent },
        // 这棵子树里已完成的目标和事情实际拿到的积分总和（前端显示为「已获得」）
        earnedPoints: stat.earned,
        ...(recent ? { recent } : {}),
        canComplete,
        readyToClaim:
          !ongoing && row.kind === 'goal' && row.status === 'active' && stat.childCount > 0 && stat.pending === 0 && !repeatOnlyGoal,
      };
    });

    return { nodes, wallet: getWallet(userId), today };
  }

  // ---------- 长期复盘与统计聚合 ----------
  function buildReview(userId) {
    const today = beijingDateKey();
    const yesterday = shiftDateKey(today, -1);
    const currentWeekMonday = weekStartMonday(today);
    const heatmapStart = shiftDateKey(currentWeekMonday, -52 * 7);
    const currentMonth = today.slice(0, 7);

    const allNodes = loadNodeRows(userId);
    const nodeById = new Map(allNodes.map((row) => [row.id, row]));
    const tree = buildTree(userId);
    const treeNodeById = new Map(tree.nodes.map((node) => [node.id, node]));

    const dayMap = new Map();
    const ensureDay = (dateKey) => {
      if (!dayMap.has(dateKey)) {
        dayMap.set(dateKey, {
          date: dateKey,
          points: { main: 0, side: 0, daily: 0, total: 0 },
          doneCount: { main: 0, side: 0, daily: 0, total: 0 },
        });
      }
      return dayMap.get(dateKey);
    };

    // 1. 正向积分流水（仅计完成事情/完成目标，商店兑换扣分不计入）
    const ledgerRows = db
      .prepare(
        `SELECT track, delta, reason, node_id, title_snapshot, plan_date, created_at
         FROM life_point_ledger
         WHERE owner_id = ? AND reason IN ('task', 'goal') AND delta > 0`
      )
      .all(userId);
    const validLedger = [];
    for (const row of ledgerRows) {
      if (!LIFE_TRACKS.includes(row.track)) continue;
      const dayKey = resolveDayKey(row.plan_date, row.created_at);
      if (!dayKey || dayKey > today) continue;
      const delta = Number(row.delta || 0);
      if (delta <= 0) continue;
      const day = ensureDay(dayKey);
      day.points[row.track] += delta;
      day.points.total += delta;
      // 已被删除的历史节点仍保留在积分流水里，补回 1 次完成计数
      if (!row.node_id) {
        day.doneCount[row.track] += 1;
        day.doneCount.total += 1;
      }
      validLedger.push({ ...row, dayKey, delta });
    }

    // 2. 清单已完成记录（含 0 分完成），并记录已计数的单次任务 ID 防止与节点完成态重复
    const doneDayItems = db
      .prepare(
        `SELECT i.node_id, i.plan_date AS day_key, n.track, n.repeat_mode
         FROM life_day_items i
         JOIN life_nodes n ON n.id = i.node_id
         WHERE i.owner_id = ? AND i.done_at IS NOT NULL`
      )
      .all(userId);
    const countedOnceNodeIds = new Set();
    for (const item of doneDayItems) {
      if (!LIFE_TRACKS.includes(item.track) || !isValidDateKey(item.day_key) || item.day_key > today) continue;
      const day = ensureDay(item.day_key);
      day.doneCount[item.track] += 1;
      day.doneCount.total += 1;
      if (item.repeat_mode === 'once') countedOnceNodeIds.add(item.node_id);
    }

    // 3. 目标页直接完成的阶段目标与未经过清单的单次事情（含 0 分完成）
    for (const row of allNodes) {
      if (row.status !== 'completed' || !LIFE_TRACKS.includes(row.track)) continue;
      if (row.kind === 'goal' && !row.is_ongoing) {
        const dayKey = beijingDateKeyFromTimestamp(row.completed_at || row.updated_at);
        if (dayKey && dayKey <= today) {
          const day = ensureDay(dayKey);
          day.doneCount[row.track] += 1;
          day.doneCount.total += 1;
        }
      } else if (row.kind === 'task' && row.repeat_mode === 'once' && !countedOnceNodeIds.has(row.id)) {
        const dayKey = beijingDateKeyFromTimestamp(row.completed_at || row.updated_at);
        if (dayKey && dayKey <= today) {
          const day = ensureDay(dayKey);
          day.doneCount[row.track] += 1;
          day.doneCount.total += 1;
        }
      }
    }

    const sortedDays = Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const heatmapDays = sortedDays.filter(
      (day) => day.date >= heatmapStart && day.date <= today && (day.points.total > 0 || day.doneCount.total > 0)
    );

    const FILTERS = ['all', 'main', 'side', 'daily'];
    const dayPointsFor = (day, filter) => (filter === 'all' ? day.points.total : day.points[filter]);
    const dayDoneFor = (day, filter) => (filter === 'all' ? day.doneCount.total : day.doneCount[filter]);
    const isDayActiveFor = (day, filter) => dayPointsFor(day, filter) > 0 || dayDoneFor(day, filter) > 0;

    // 连续推进天数：若今日尚未完成但昨日活跃，承接截至昨天的连击并标记 pendingToday
    const streaks = {};
    for (const filter of FILTERS) {
      const activeDates = sortedDays.filter((day) => isDayActiveFor(day, filter)).map((day) => day.date);
      const activeSet = new Set(activeDates);
      let longest = 0;
      let run = 0;
      for (let i = 0; i < activeDates.length; i += 1) {
        if (i > 0 && diffDateDays(activeDates[i], activeDates[i - 1]) === 1) run += 1;
        else run = 1;
        if (run > longest) longest = run;
      }
      const activeToday = activeSet.has(today);
      let current = 0;
      let pendingToday = false;
      let cursor = activeToday ? today : activeSet.has(yesterday) ? yesterday : '';
      if (!activeToday && cursor) pendingToday = true;
      while (cursor && activeSet.has(cursor)) {
        current += 1;
        cursor = shiftDateKey(cursor, -1);
      }
      streaks[filter] = { current, longest, activeToday, pendingToday };
    }

    // 近 12 自然周（周一至周日）与近 12 自然月三轨堆叠趋势
    const weekly = [];
    for (let i = 11; i >= 0; i -= 1) {
      const start = shiftDateKey(currentWeekMonday, -i * 7);
      const end = shiftDateKey(start, 6);
      const effectiveEnd = end > today ? today : end;
      let main = 0;
      let side = 0;
      let daily = 0;
      let doneCount = 0;
      for (const day of sortedDays) {
        if (day.date < start || day.date > effectiveEnd) continue;
        main += day.points.main;
        side += day.points.side;
        daily += day.points.daily;
        doneCount += day.doneCount.total;
      }
      weekly.push({
        start,
        end,
        label: `${Number(start.slice(5, 7))}/${Number(start.slice(8, 10))}`,
        isCurrent: i === 0,
        main,
        side,
        daily,
        total: main + side + daily,
        doneCount,
      });
    }

    const monthly = [];
    for (let i = 11; i >= 0; i -= 1) {
      const month = shiftMonthKey(currentMonth, -i);
      let main = 0;
      let side = 0;
      let daily = 0;
      let doneCount = 0;
      for (const day of sortedDays) {
        if (day.date.slice(0, 7) !== month) continue;
        main += day.points.main;
        side += day.points.side;
        daily += day.points.daily;
        doneCount += day.doneCount.total;
      }
      monthly.push({
        month,
        year: Number(month.slice(0, 4)),
        label: `${Number(month.slice(5, 7))}月`,
        isCurrent: i === 0,
        main,
        side,
        daily,
        total: main + side + daily,
        doneCount,
      });
    }

    // 目标精力分布聚合桶：主线展开到一级子目标（无子目标或直属项归主线本身），支线按顶层支线
    const mainRoot = allNodes.find((row) => row.track === 'main' && !row.parent_id) || null;
    const mainHasSubgoals = Boolean(
      mainRoot && allNodes.some((row) => row.parent_id === mainRoot.id && row.kind === 'goal')
    );

    const resolveGoalBucket = (entry) => {
      if (entry.track === 'daily') return null;
      const node = entry.node_id ? nodeById.get(entry.node_id) : null;
      if (!node) {
        return {
          key: `deleted:${entry.track}`,
          id: null,
          track: entry.track,
          title: entry.track === 'main' ? '已删除主线项' : '已删除支线项',
          isOngoing: false,
          isDeleted: true,
        };
      }
      const chain = [node];
      let cursor = node;
      let guard = 0;
      while (cursor.parent_id && nodeById.has(cursor.parent_id) && guard < 64) {
        cursor = nodeById.get(cursor.parent_id);
        chain.unshift(cursor);
        guard += 1;
      }
      if (node.track === 'main') {
        if (mainRoot && mainHasSubgoals && chain[1] && chain[1].kind === 'goal') {
          return {
            key: chain[1].id,
            id: chain[1].id,
            track: 'main',
            title: chain[1].title,
            isOngoing: Boolean(chain[1].is_ongoing),
            isDeleted: false,
          };
        }
        const root = chain[0];
        return {
          key: mainHasSubgoals ? `${root.id}:direct` : root.id,
          id: root.id,
          track: 'main',
          title: mainHasSubgoals ? `${root.title}（主线直属）` : root.title,
          isOngoing: Boolean(root.is_ongoing),
          isDeleted: false,
        };
      }
      const root = chain[0];
      if (root.kind === 'goal') {
        return {
          key: root.id,
          id: root.id,
          track: 'side',
          title: root.title,
          isOngoing: Boolean(root.is_ongoing),
          isDeleted: false,
        };
      }
      return {
        key: '__side_loose__',
        id: '__side_loose__',
        track: 'side',
        title: '其他支线事情',
        isOngoing: false,
        isDeleted: false,
      };
    };

    const rangeSpecs = {
      '7d': { start: shiftDateKey(today, -6), end: today, prevStart: shiftDateKey(today, -13), prevEnd: shiftDateKey(today, -7) },
      '30d': { start: shiftDateKey(today, -29), end: today, prevStart: shiftDateKey(today, -59), prevEnd: shiftDateKey(today, -30) },
      '90d': { start: shiftDateKey(today, -89), end: today, prevStart: shiftDateKey(today, -179), prevEnd: shiftDateKey(today, -90) },
      all: { start: null, end: today, prevStart: null, prevEnd: null },
    };

    const ranges = {};
    for (const [key, spec] of Object.entries(rangeSpecs)) {
      const inCurrent = (dateKey) => (!spec.start || dateKey >= spec.start) && dateKey <= spec.end;
      const inPrev = (dateKey) => Boolean(spec.prevStart) && dateKey >= spec.prevStart && dateKey <= spec.prevEnd;

      const summary = {};
      for (const filter of FILTERS) {
        let points = 0;
        let prevPoints = spec.prevStart ? 0 : null;
        let activeDays = 0;
        let doneCount = 0;
        for (const day of sortedDays) {
          if (inCurrent(day.date)) {
            points += dayPointsFor(day, filter);
            doneCount += dayDoneFor(day, filter);
            if (isDayActiveFor(day, filter)) activeDays += 1;
          } else if (inPrev(day.date)) {
            prevPoints += dayPointsFor(day, filter);
          }
        }
        summary[filter] = {
          points,
          prevPoints,
          deltaPoints: prevPoints === null ? null : points - prevPoints,
          activeDays,
          doneCount,
        };
      }

      const bucketMap = new Map();
      let dailyPoints = 0;
      for (const entry of validLedger) {
        if (!inCurrent(entry.dayKey)) continue;
        if (entry.track === 'daily') {
          dailyPoints += entry.delta;
          continue;
        }
        const bucket = resolveGoalBucket(entry);
        if (!bucket) continue;
        if (!bucketMap.has(bucket.key)) {
          bucketMap.set(bucket.key, { ...bucket, points: 0 });
        }
        bucketMap.get(bucket.key).points += entry.delta;
      }
      const goals = Array.from(bucketMap.values())
        .sort((a, b) => b.points - a.points || a.title.localeCompare(b.title, 'zh-CN'))
        .map(({ key: _unused, ...rest }) => rest);
      const totalGoalPoints = goals.reduce((sum, item) => sum + item.points, 0);

      ranges[key] = {
        start: spec.start,
        end: spec.end,
        summary,
        goals,
        totalGoalPoints,
        dailyPoints,
      };
    }

    // 人生里程碑时间线：仅收录真实已完成的阶段目标
    const pathFor = (node) => {
      const titles = [];
      let cursor = node;
      let guard = 0;
      while (cursor && cursor.parentId && treeNodeById.has(cursor.parentId) && guard < 64) {
        const parent = treeNodeById.get(cursor.parentId);
        titles.unshift(parent.title);
        cursor = parent;
        guard += 1;
      }
      return titles;
    };

    const milestones = tree.nodes
      .filter((node) => node.kind === 'goal' && !node.isOngoing && node.status === 'completed')
      .map((node) => {
        const raw = nodeById.get(node.id);
        const completedAt = node.completedAt || (raw && raw.updated_at) || '';
        return {
          id: node.id,
          track: node.track,
          title: node.title,
          path: pathFor(node),
          points: node.points,
          earnedPoints: node.earnedPoints,
          completedAt,
          completedDate: beijingDateKeyFromTimestamp(completedAt) || '',
        };
      })
      .sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')) || b.id.localeCompare(a.id));

    return {
      today,
      heatmapStart,
      heatmapDays,
      streaks,
      weekly,
      monthly,
      ranges,
      milestones,
    };
  }

  // 每天自动进清单的事情：主线 / 支线里勾了「每天自动加入清单」的，以及日常里设为「每天重复」的
  function materializeRoutineItems(userId, date) {
    const t = nowIso();
    db.prepare(
      `INSERT OR IGNORE INTO life_day_items
         (id, owner_id, node_id, plan_date, source, is_skipped, sort_order, done_at, created_at, updated_at)
       SELECT lower(hex(randomblob(16))), owner_id, id, @date, 'routine', 0, sort_order, NULL, @t, @t
       FROM life_nodes
       ${ROUTINE_WHERE}`
    ).run({ date, t, userId });
  }

  function buildDay(userId, date) {
    db.transaction(() => materializeRoutineItems(userId, date)).immediate();

    const rows = db
      .prepare(
        `SELECT i.id, i.node_id, i.plan_date, i.source, i.done_at,
                n.track, n.kind, n.title, n.description, n.points, n.repeat_mode, n.parent_id, n.status,
                n.is_routine, n.routine_from, n.routine_until, n.auto_trigger, n.completed_at
         FROM life_day_items i
         JOIN life_nodes n ON n.id = i.node_id
         WHERE i.owner_id = ? AND i.plan_date = ? AND i.is_skipped = 0
         ORDER BY i.sort_order ASC, i.created_at ASC, i.id ASC`
      )
      .all(userId, date);

    // 顺延：主线 / 支线里更早日期没做完的事情，在今天（以及更早的历史日期）继续出现在清单里；
    // 未来的日期不提前堆进来；日常与每日固定项有自己的规则，不参与顺延
    const carriedRows = date <= beijingDateKey()
      ? db
          .prepare(
            `SELECT i.id, i.node_id, i.plan_date, i.source, i.done_at,
                    n.track, n.kind, n.title, n.description, n.points, n.repeat_mode, n.parent_id, n.status,
                    n.is_routine, n.routine_from, n.routine_until, n.auto_trigger, n.completed_at
             FROM life_day_items i
             JOIN life_nodes n ON n.id = i.node_id
             ${CARRIED_WHERE}
             ORDER BY i.plan_date ASC, i.sort_order ASC, i.created_at ASC, i.id ASC`
          )
          .all({ userId, date })
      : [];
    const carriedSeen = new Set();
    const allRows = rows.slice();
    for (const row of carriedRows) {
      if (carriedSeen.has(row.node_id)) continue;
      carriedSeen.add(row.node_id);
      allRows.push(row);
    }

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
    const items = allRows.map((row) => {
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
        version: nodeEditSnapshot(row).version,
        routineFrom: row.routine_from || null,
        routineUntil: row.routine_until || null,
        autoTrigger: String(row.auto_trigger || ''),
        track: row.track,
        title: row.title,
        description: row.description,
        points: Number(row.points || 0),
        earnedPoints: row.done_at ? awardedByNode.get(row.node_id) || 0 : 0,
        repeat: row.repeat_mode,
        source: row.source,
        status: row.status,
        planDate: row.plan_date,
        doneAt: row.done_at || null,
        carriedFrom: row.plan_date < date ? row.plan_date : null,
        carriedDays: row.plan_date < date ? diffDateDays(date, row.plan_date) : 0,
        canReschedule: !row.done_at && !isRoutineDayItem(row),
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
    // 使用已入账的快照复盘，不为周视图额外生成任何一天的重复任务。
    const credits = db.prepare(
      `SELECT track, title_snapshot AS title, reason, delta
       FROM life_point_ledger
       WHERE owner_id = ? AND plan_date = ? AND delta > 0
       ORDER BY created_at DESC, id DESC`
    ).all(userId, date);
    for (const row of credits) earned[row.track] += row.delta;

    const dayKey = new Date(date + 'T00:00:00Z');
    dayKey.setUTCDate(dayKey.getUTCDate() - (dayKey.getUTCDay() + 6) % 7);
    const monday = dayKey.toISOString().slice(0, 10);
    dayKey.setUTCDate(dayKey.getUTCDate() + 6);
    const week = db.prepare(
      `SELECT plan_date AS date, SUM(delta) AS points
       FROM life_point_ledger
       WHERE owner_id = ? AND plan_date BETWEEN ? AND ? AND delta > 0
       GROUP BY plan_date ORDER BY plan_date`
    ).all(userId, monday, dayKey.toISOString().slice(0, 10));

    const today = beijingDateKey();
    const yesterday = shiftDateKey(today, -1);
    // 仅查看今天时只读汇总昨日未完成的单次日常，不触发任何物化写入。
    const yesterdayDaily = date === today
      ? db
          .prepare(
            `SELECT i.id, i.node_id, i.plan_date, n.title, n.description, n.points
             FROM life_day_items i
             JOIN life_nodes n ON n.id = i.node_id
             WHERE i.owner_id = ? AND i.plan_date = ? AND i.is_skipped = 0 AND i.done_at IS NULL
               AND n.track = 'daily' AND n.kind = 'task' AND n.repeat_mode = 'once' AND n.status = 'active'
             ORDER BY i.sort_order ASC, i.created_at ASC, i.id ASC`
          )
          .all(userId, yesterday)
          .map((row) => ({
            id: row.id,
            nodeId: row.node_id,
            planDate: row.plan_date,
            title: row.title,
            description: row.description,
            points: Number(row.points || 0),
          }))
      : [];

    return {
      date,
      isFuture: date > today,
      items,
      summary,
      earned,
      week,
      credits,
      yesterdayDaily,
    };
  }

  // 节点在 date 这天清单里显示的那一条未完成记录：当天自己的记录优先，其次是更早日期顺延过来的
  function findOpenItemForDay(nodeId, userId, date) {
    const own = db
      .prepare(
        `SELECT id, plan_date FROM life_day_items
         WHERE owner_id = ? AND node_id = ? AND plan_date = ? AND is_skipped = 0 AND done_at IS NULL`
      )
      .get(userId, nodeId, date);
    if (own) return own;
    if (date > beijingDateKey()) return null;
    return (
      db
        .prepare(
          `SELECT i.id, i.plan_date
           FROM life_day_items i
           JOIN life_nodes n ON n.id = i.node_id
           WHERE i.owner_id = ? AND i.node_id = ? AND i.plan_date < ? AND i.is_skipped = 0 AND i.done_at IS NULL
             AND i.source = 'manual' AND n.track <> 'daily' AND n.status = 'active'
             AND NOT EXISTS (
               SELECT 1 FROM life_day_items x
               WHERE x.owner_id = i.owner_id AND x.node_id = i.node_id AND x.plan_date = ?
             )
           ORDER BY i.plan_date ASC, i.sort_order ASC, i.created_at ASC, i.id ASC
           LIMIT 1`
        )
        .get(userId, nodeId, date, date) || null
    );
  }

  function getOwnedDayItem(itemId, date, userId) {
    const row = db
      .prepare(
        `SELECT i.id, i.node_id, i.plan_date, i.source, i.done_at,
                n.track, n.kind, n.title, n.points, n.repeat_mode, n.status, n.parent_id
         FROM life_day_items i
         JOIN life_nodes n ON n.id = i.node_id
         WHERE i.id = ? AND i.owner_id = ? AND i.is_skipped = 0 AND n.kind = 'task'`
      )
      .get(String(itemId || ''), userId);
    if (!row) return null;
    if (row.plan_date === date) return { ...row, carried: false };
    // 顺延过来的记录：只有它确实是 date 这天显示的那一条时才能操作
    const open = findOpenItemForDay(row.node_id, userId, date);
    if (!open || open.id !== row.id) return null;
    return { ...row, carried: true };
  }

  function getReschedulableDayItem(itemId, date, userId) {
    const item = getOwnedDayItem(itemId, date, userId);
    if (item) return { ...item, fromYesterdayDaily: false };
    const today = beijingDateKey();
    if (date !== today) return null;
    const yesterday = shiftDateKey(today, -1);
    const row = db
      .prepare(
        `SELECT i.id, i.node_id, i.plan_date, i.source, i.done_at,
                n.track, n.kind, n.title, n.points, n.repeat_mode, n.status, n.parent_id
         FROM life_day_items i
         JOIN life_nodes n ON n.id = i.node_id
         WHERE i.id = ? AND i.owner_id = ? AND i.plan_date = ? AND i.is_skipped = 0 AND i.done_at IS NULL
           AND n.track = 'daily' AND n.kind = 'task' AND n.repeat_mode = 'once' AND n.status = 'active'`
      )
      .get(String(itemId || ''), userId, yesterday);
    if (!row) return null;
    return { ...row, carried: false, fromYesterdayDaily: true };
  }

  function activeDayCount(userId, planDate) {
    return Number(
      db
        .prepare('SELECT COUNT(*) AS n FROM life_day_items WHERE owner_id = ? AND plan_date = ? AND is_skipped = 0')
        .get(userId, planDate).n || 0
    );
  }

  function nextDaySortOrder(userId, planDate) {
    return Number(
      db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM life_day_items WHERE owner_id = ? AND plan_date = ?')
        .get(userId, planDate).n || 0
    );
  }

  // 在事务中将单条未完成非重复清单项改期到 targetDate；若遇到冲突或超限则抛出 TxAbortError 回滚整个事务。
  function moveDayItemInTx(userId, item, targetDate, t) {
    if (item.done_at) {
      throw new TxAbortError(409, '已完成的事情不能改期，请先撤销完成');
    }
    if (item.status !== 'active') {
      throw new TxAbortError(409, '该事情已完成，不能改期');
    }
    if (isRoutineDayItem(item)) {
      throw new TxAbortError(409, '每天重复的事情不能改期，可以移出当天跳过');
    }
    if (item.plan_date === targetDate) {
      return { moved: false, merged: false, undo: null };
    }
    const conflict = db
      .prepare('SELECT id, is_skipped, done_at FROM life_day_items WHERE owner_id = ? AND plan_date = ? AND node_id = ?')
      .get(userId, targetDate, item.node_id);
    if (conflict && conflict.done_at) {
      throw new TxAbortError(409, `「${item.title}」在目标日期已完成，无法改期到当天`);
    }
    if (conflict && !conflict.is_skipped) {
      // 目标日期已有同一事情的未完成排期：合并去重，删掉旧排期行
      db.prepare('DELETE FROM life_day_items WHERE id = ? AND owner_id = ?').run(item.id, userId);
      return {
        moved: true,
        merged: true,
        undo: {
          itemId: item.id,
          nodeId: item.node_id,
          fromDate: item.plan_date,
          toDate: targetDate,
          merged: true,
        },
      };
    }
    if (activeDayCount(userId, targetDate) >= MAX_LIFE_DAY_ITEMS) {
      throw new TxAbortError(409, `目标日期清单已满（最多 ${MAX_LIFE_DAY_ITEMS} 项）`);
    }
    if (conflict && conflict.is_skipped) {
      db.prepare('DELETE FROM life_day_items WHERE id = ? AND owner_id = ?').run(conflict.id, userId);
    }
    const nextOrder = nextDaySortOrder(userId, targetDate);
    db.prepare(
      'UPDATE life_day_items SET plan_date = ?, sort_order = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
    ).run(targetDate, nextOrder, t, item.id, userId);
    return {
      moved: true,
      merged: false,
      undo: {
        itemId: item.id,
        nodeId: item.node_id,
        fromDate: item.plan_date,
        toDate: targetDate,
        merged: false,
      },
    };
  }

  function restoreDayItemInTx(userId, entry, t) {
    const itemId = String(entry?.itemId || '').trim();
    const nodeId = String(entry?.nodeId || '').trim();
    const fromDate = String(entry?.fromDate || '').trim();
    const toDate = String(entry?.toDate || '').trim();
    const merged = Boolean(entry?.merged);
    if (!isValidLifeDate(fromDate) || !isValidLifeDate(toDate)) {
      throw new TxAbortError(400, '撤销日期格式无效');
    }
    if (fromDate === toDate) return false;

    if (merged) {
      if (!nodeId) throw new TxAbortError(400, '缺少事项信息，无法撤销');
      const node = getOwnedNode(nodeId, userId);
      if (!node || node.kind !== 'task' || node.status !== 'active' || (node.track === 'daily' && node.repeat_mode === 'daily')) {
        throw new TxAbortError(409, '事项状态已变化，无法撤销改期');
      }
      const existing = db
        .prepare('SELECT id, is_skipped, done_at FROM life_day_items WHERE owner_id = ? AND plan_date = ? AND node_id = ?')
        .get(userId, fromDate, node.id);
      if (existing && !existing.is_skipped) {
        return false;
      }
      if (activeDayCount(userId, fromDate) >= MAX_LIFE_DAY_ITEMS) {
        throw new TxAbortError(409, `原日期清单已满（最多 ${MAX_LIFE_DAY_ITEMS} 项），无法撤销`);
      }
      if (existing && existing.is_skipped) {
        db.prepare("UPDATE life_day_items SET is_skipped = 0, source = 'manual', sort_order = ?, updated_at = ? WHERE id = ?")
          .run(nextDaySortOrder(userId, fromDate), t, existing.id);
      } else {
        db.prepare(
          `INSERT INTO life_day_items
             (id, owner_id, node_id, plan_date, source, is_skipped, sort_order, done_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'manual', 0, ?, NULL, ?, ?)`
        ).run(uuidv4(), userId, node.id, fromDate, nextDaySortOrder(userId, fromDate), t, t);
      }
      return true;
    }

    if (!itemId) throw new TxAbortError(400, '缺少清单项信息，无法撤销');
    const row = db
      .prepare(
        `SELECT i.id, i.node_id, i.plan_date, i.source, i.done_at,
                n.track, n.kind, n.title, n.repeat_mode, n.status
         FROM life_day_items i
         JOIN life_nodes n ON n.id = i.node_id
         WHERE i.id = ? AND i.owner_id = ? AND i.plan_date = ? AND i.is_skipped = 0 AND i.done_at IS NULL
           AND n.kind = 'task' AND n.status = 'active'`
      )
      .get(itemId, userId, toDate);
    if (!row || isRoutineDayItem(row)) {
      throw new TxAbortError(409, '事项状态已变化，无法撤销改期');
    }
    const conflict = db
      .prepare('SELECT id, is_skipped FROM life_day_items WHERE owner_id = ? AND plan_date = ? AND node_id = ?')
      .get(userId, fromDate, row.node_id);
    if (conflict && !conflict.is_skipped) {
      throw new TxAbortError(409, '原日期已有相同事项，无法撤销改期');
    }
    if (activeDayCount(userId, fromDate) >= MAX_LIFE_DAY_ITEMS) {
      throw new TxAbortError(409, `原日期清单已满（最多 ${MAX_LIFE_DAY_ITEMS} 项），无法撤销`);
    }
    if (conflict && conflict.is_skipped) {
      db.prepare('DELETE FROM life_day_items WHERE id = ? AND owner_id = ?').run(conflict.id, userId);
    }
    db.prepare(
      'UPDATE life_day_items SET plan_date = ?, sort_order = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
    ).run(fromDate, nextDaySortOrder(userId, fromDate), t, row.id, userId);
    return true;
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

  function revokePoints(userId, nodeId, reason, planDate) {
    return db
      .prepare('DELETE FROM life_point_ledger WHERE owner_id = ? AND node_id = ? AND reason = ? AND plan_date = ?')
      .run(userId, nodeId, reason, planDate).changes;
  }

  function rewardSnapshot(row) {
    const fields = {
      id: row.id,
      track: row.track,
      title: row.title,
      description: row.description,
      cost: Number(row.cost || 0),
      stock: row.stock === null || row.stock === undefined ? null : Number(row.stock),
      isActive: Boolean(row.is_active),
    };
    // Compare exactly what the editor and confirmation refer to, even for
    // changes made within one millisecond. No new column or client clock.
    return { ...fields, version: uuidv5(JSON.stringify(fields), uuidv5.URL) };
  }

  function mapReward(row, redeemedCount) {
    return { ...rewardSnapshot(row), redeemedCount: Number(redeemedCount || 0), createdAt: row.created_at };
  }

  function changedReward(req, reward) {
    if (req.body?.ifVersion === undefined) return null; // Older clients.
    const current = rewardSnapshot(reward);
    if (req.body.ifVersion === current.version) return null;
    return { ok: false, code: 409, error: '奖励已更新，请核对后再操作', current };
  }

  function rewardError(res, result) {
    if (!result.current) return fail(res, result.code, result.error);
    return res.status(result.code).json({ code: 'REWARD_CHANGED', error: result.error, current: result.current });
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
    if (result.current) {
      return res.status(409).json({ code: 'NODE_CHANGED', error: result.error, current: result.current });
    }
    if (!result.ok) return fail(res, result.code, result.error);
    return res.json({ ok: true, tree: buildTree(userId), wallet: getWallet(userId) });
  }

  // ---------- 目标树与复盘 ----------

  app.get('/wf/api/life/tree', requireAuth, (req, res) => {
    res.json(buildTree(req.user.id));
  });

  app.get('/wf/api/life/review', requireAuth, (req, res) => {
    res.json(buildReview(req.user.id));
  });

  app.post('/wf/api/life/nodes', requireAuth, (req, res) => {
    const userId = req.user.id;
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    const kind = String(req.body?.kind || '');
    const parentId = req.body?.parentId ? String(req.body.parentId).trim() : '';
    const requestedTrack = String(req.body?.track || '').trim();
    const requestedRepeat = String(req.body?.repeat || 'once');
    const requestedAutoTrigger = req.body?.autoTrigger === undefined ? '' : normalizeAutoTrigger(req.body.autoTrigger);
    if (requestedAutoTrigger === null) return fail(res, 400, '创作联动选项无效');
    // 参照节点：新节点插在它的上方（beforeId）或下方（afterId），上级与轨道跟它一致
    const beforeId = req.body?.beforeId ? String(req.body.beforeId).trim() : '';
    const afterId = req.body?.afterId ? String(req.body.afterId).trim() : '';
    const requestedPlanDate = req.body?.planDate === undefined || req.body?.planDate === null || req.body?.planDate === ''
      ? ''
      : String(req.body.planDate).trim();

    if (!title) return fail(res, 400, '名称不能为空');
    if (title.length > MAX_LIFE_TITLE_LENGTH) {
      return fail(res, 400, `名称不能超过 ${MAX_LIFE_TITLE_LENGTH} 个字符`);
    }
    if (description.length > MAX_LIFE_DESCRIPTION_LENGTH) {
      return fail(res, 400, `说明不能超过 ${MAX_LIFE_DESCRIPTION_LENGTH} 个字符`);
    }
    if (!LIFE_NODE_KINDS.includes(kind)) return fail(res, 400, '请选择类型：目标或具体事情');
    if (beforeId && afterId) return fail(res, 400, '只能指定一个参照节点');
    if (requestedPlanDate && !isValidLifeDate(requestedPlanDate)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');

    const tx = createTransaction(req, 'node', (id) => {
      let parent = null;
      let track = requestedTrack;
      let depth = 0;
      let anchor = null;
      if (beforeId || afterId) {
        anchor = getOwnedNode(beforeId || afterId, userId);
        if (!anchor) return { ok: false, code: 404, error: '参照的节点不存在' };
        if (anchor.track === 'daily') return { ok: false, code: 409, error: '日常只在每天的清单里新建' };
        track = anchor.track;
        parent = anchor.parent_id ? getOwnedNode(anchor.parent_id, userId) : null;
      } else if (parentId) {
        parent = getOwnedNode(parentId, userId);
        if (!parent) return { ok: false, code: 404, error: '上级不存在' };
        track = parent.track;
      }
      if (parent) {
        if (parent.kind !== 'goal') {
          return { ok: false, code: 409, error: '具体事情下面不能再拆分，请选择目标作为上级' };
        }
        if (parent.status !== 'active') {
          return { ok: false, code: 409, error: '已完成的目标不能继续添加子项，请先撤销完成' };
        }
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

      if (kind !== 'goal' && req.body?.isOngoing === true) {
        return { ok: false, code: 400, error: '具体事情不能设为长期目标' };
      }
      const isOngoing = kind === 'goal' && Boolean(req.body?.isOngoing) ? 1 : 0;
      if (isOngoing && parent && !parent.is_ongoing) {
        return { ok: false, code: 409, error: '阶段目标下面不能添加长期目标，请放在顶层或长期目标下面' };
      }

      const fallbackPoints = parent && !parent.is_ongoing ? Number(parent.points || 0) : DEFAULT_POINTS;
      const points = isOngoing ? 0 : parsePoints(req.body?.points, fallbackPoints);
      if (points === null) {
        return { ok: false, code: 400, error: `积分应为 0 到 ${MAX_LIFE_POINTS} 的整数` };
      }
      const repeat = kind === 'task' && LIFE_REPEAT_MODES.includes(requestedRepeat) ? requestedRepeat : 'once';
      const today = beijingDateKey();
      const planDate = requestedPlanDate || today;
      // 「每天自动加入清单」随创建一起生效；固定项从计划日期（不早于今天）开始每天出现
      const isRoutine = kind === 'task' && repeat === 'daily' && req.body?.isRoutine ? 1 : 0;
      const routineFrom = planDate > today ? planDate : today;

      // 日常按天累积，不占目标树的节点额度
      const total = Number(
        db.prepare("SELECT COUNT(*) AS n FROM life_nodes WHERE owner_id = ? AND track <> 'daily'").get(userId).n || 0
      );
      if (total >= MAX_LIFE_NODES_PER_USER) {
        return { ok: false, code: 409, error: `节点总数不能超过 ${MAX_LIFE_NODES_PER_USER} 个` };
      }

      const t = nowIso();
      // 有参照节点时插在它的上方 / 下方并重排同级；否则追加到这一层的末尾
      const orderedIds = anchor ? loadSiblings(userId, anchor.parent_id, anchor.track).map((row) => row.id) : null;
      const insertAt = anchor ? Math.max(0, orderedIds.indexOf(anchor.id)) + (beforeId ? 0 : 1) : 0;
      const nextOrder = anchor
        ? insertAt
        : parent
          ? db
              .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM life_nodes WHERE owner_id = ? AND parent_id = ?')
              .get(userId, parent.id).n
          : db
              .prepare(
                'SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM life_nodes WHERE owner_id = ? AND parent_id IS NULL AND track = ?'
              )
              .get(userId, track).n;

      const autoTrigger = kind === 'task' ? requestedAutoTrigger : '';
      db.prepare(
        `INSERT INTO life_nodes
           (id, owner_id, track, parent_id, kind, is_ongoing, title, description, points, repeat_mode,
            is_routine, routine_from, auto_trigger, status, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
      ).run(
        id, userId, track, parent ? parent.id : null, kind, isOngoing, title, description, points, repeat,
        isRoutine, isRoutine ? routineFrom : null, autoTrigger, Number(nextOrder || 0), t, t
      );
      if (orderedIds) {
        orderedIds.splice(insertAt, 0, id);
        writeSiblingOrder(userId, orderedIds);
      }

      // 规划与执行分离：新建主/支线事情默认留在目标待办池，仅当显式传入 planDate（或 schedule: true）时排入对应日期清单
      let scheduled = false;
      const shouldSchedule = Boolean(requestedPlanDate) || req.body?.schedule === true;
      if (kind === 'task' && !isRoutine && shouldSchedule) {
        const count = Number(
          db
            .prepare('SELECT COUNT(*) AS n FROM life_day_items WHERE owner_id = ? AND plan_date = ? AND is_skipped = 0')
            .get(userId, planDate).n || 0
        );
        if (count < MAX_LIFE_DAY_ITEMS) {
          const nextItemOrder = Number(
            db
              .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM life_day_items WHERE owner_id = ? AND plan_date = ?')
              .get(userId, planDate).n || 0
          );
          db.prepare(
            `INSERT INTO life_day_items
               (id, owner_id, node_id, plan_date, source, is_skipped, sort_order, done_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'manual', 0, ?, NULL, ?, ?)`
          ).run(uuidv4(), userId, id, planDate, nextItemOrder, t, t);
          scheduled = true;
        }
      }
      return { ok: true, id, scheduled, planDate: scheduled ? planDate : '' };
    });

    let result;
    try {
      result = tx.immediate();
    } catch (error) {
      if (isUniqueConstraintError(error)) return fail(res, 409, '人生主线只能有一条');
      throw error;
    }
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({
      ok: true,
      id: result.id,
      scheduled: result.scheduled,
      planDate: result.planDate,
      tree: buildTree(userId),
      wallet: getWallet(userId),
    });
  });

  // 在同一上级里上移 / 下移一格
  app.post('/wf/api/life/nodes/:id/move', requireAuth, (req, res) => {
    const userId = req.user.id;
    const nodeId = String(req.params.id || '');
    const direction = String(req.body?.direction || '');
    if (direction !== 'up' && direction !== 'down') return fail(res, 400, '移动方向无效');
    const neighborId = req.body?.neighborId;
    if (neighborId !== undefined && (typeof neighborId !== 'string' || !neighborId)) return fail(res, 400, '相邻项无效');

    const tx = db.transaction(() => {
      const node = getOwnedNode(nodeId, userId);
      if (!node) return { ok: false, code: 404, error: '节点不存在' };
      if (node.track === 'daily') return { ok: false, code: 409, error: '日常只在每天的清单里新建' };
      const siblings = loadSiblings(userId, node.parent_id, node.track);
      const ids = siblings.map((row) => row.id);
      const index = ids.indexOf(node.id);
      const step = direction === 'up' ? -1 : 1;
      let target = index + step;
      if (neighborId !== undefined) {
        // 网页目录只列目标，具体事情分待办和已完成。未传相邻项的旧客户端仍按整棵树移动。
        while (siblings[target]) {
          const row = siblings[target];
          if (row.kind === node.kind && (row.kind === 'goal' || row.status === node.status)) break;
          target += step;
        }
        if (ids[target] !== neighborId) return { ok: false, code: 409, error: '列表顺序已变化，请核对后再移动' };
      }
      if (index < 0 || target < 0 || target >= ids.length) return { ok: true, moved: false };
      [ids[index], ids[target]] = [ids[target], ids[index]];
      writeSiblingOrder(userId, ids);
      return { ok: true, moved: true };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, moved: result.moved, tree: buildTree(userId), wallet: getWallet(userId) });
  });

  // 由下到上：在这个节点上方套一层新目标，让它成为新目标的子项（主线根节点套完仍是唯一的一条主线）
  app.post('/wf/api/life/nodes/:id/wrap', requireAuth, (req, res) => {
    const userId = req.user.id;
    const nodeId = String(req.params.id || '');
    const title = String(req.body?.title || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!title) return fail(res, 400, '名称不能为空');
    if (title.length > MAX_LIFE_TITLE_LENGTH) {
      return fail(res, 400, `名称不能超过 ${MAX_LIFE_TITLE_LENGTH} 个字符`);
    }
    if (description.length > MAX_LIFE_DESCRIPTION_LENGTH) {
      return fail(res, 400, `说明不能超过 ${MAX_LIFE_DESCRIPTION_LENGTH} 个字符`);
    }

    const tx = createTransaction(req, 'wrap/' + nodeId, (id) => {
      const node = getOwnedNode(nodeId, userId);
      if (!node) return { ok: false, code: 404, error: '节点不存在' };
      if (node.track === 'daily') return { ok: false, code: 409, error: '日常只在每天的清单里新建' };
      const parent = node.parent_id ? getOwnedNode(node.parent_id, userId) : null;
      const nodeIsOngoing = node.kind === 'goal' && Boolean(node.is_ongoing);
      const requestedOngoing = req.body?.isOngoing === undefined ? nodeIsOngoing : Boolean(req.body.isOngoing);
      if (nodeIsOngoing && !requestedOngoing) {
        return { ok: false, code: 409, error: '长期目标的上层必须是长期目标' };
      }
      if (requestedOngoing && parent && !parent.is_ongoing) {
        return { ok: false, code: 409, error: '阶段目标下面不能套入长期目标' };
      }
      const isOngoing = requestedOngoing ? 1 : 0;
      const fallbackPoints = parent && !parent.is_ongoing ? Number(parent.points || 0) : DEFAULT_POINTS;
      const points = isOngoing ? 0 : parsePoints(req.body?.points, fallbackPoints);
      if (points === null) {
        return { ok: false, code: 400, error: `积分应为 0 到 ${MAX_LIFE_POINTS} 的整数` };
      }
      if (nodeDepth(node) + 1 + subtreeRelativeDepth(node.id, userId) >= MAX_LIFE_NODE_DEPTH) {
        return { ok: false, code: 409, error: `层级最多 ${MAX_LIFE_NODE_DEPTH} 层` };
      }
      const total = Number(
        db.prepare("SELECT COUNT(*) AS n FROM life_nodes WHERE owner_id = ? AND track <> 'daily'").get(userId).n || 0
      );
      if (total >= MAX_LIFE_NODES_PER_USER) {
        return { ok: false, code: 409, error: `节点总数不能超过 ${MAX_LIFE_NODES_PER_USER} 个` };
      }

      const siblings = loadSiblings(userId, node.parent_id, node.track).map((row) => row.id);
      const index = Math.max(0, siblings.indexOf(node.id));
      const t = nowIso();
      const insert = db.prepare(
        `INSERT INTO life_nodes
           (id, owner_id, track, parent_id, kind, is_ongoing, title, description, points, repeat_mode,
            is_routine, routine_from, status, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'goal', ?, ?, ?, ?, 'once', 0, NULL, 'active', ?, ?, ?)`
      );
      if (node.parent_id) {
        insert.run(id, userId, node.track, node.parent_id, isOngoing, title, description, points, index, t, t);
        db.prepare('UPDATE life_nodes SET parent_id = ?, sort_order = 0, updated_at = ? WHERE id = ? AND owner_id = ?')
          .run(id, t, node.id, userId);
      } else {
        // 顶层节点：先挂在它下面（避开「主线只能有一条根」的唯一索引），再把它挪进新目标，最后把新目标放回顶层
        insert.run(id, userId, node.track, node.id, isOngoing, title, description, points, 0, t, t);
        db.prepare('UPDATE life_nodes SET parent_id = ?, sort_order = 0, updated_at = ? WHERE id = ? AND owner_id = ?')
          .run(id, t, node.id, userId);
        db.prepare('UPDATE life_nodes SET parent_id = NULL, updated_at = ? WHERE id = ? AND owner_id = ?')
          .run(t, id, userId);
      }
      siblings.splice(index, 1, id);
      writeSiblingOrder(userId, siblings);
      return { ok: true, id };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, id: result.id, tree: buildTree(userId), wallet: getWallet(userId) });
  });

  app.post('/wf/api/life/nodes/:id/stop-routine', requireAuth, (req, res) => {
    const userId = req.user.id;
    const stop = db.transaction(() => {
      const node = getOwnedNode(req.params.id, userId);
      if (!node) return { ok: false, code: 404, error: '找不到这项日常' };
      if (node.track !== 'daily' || node.repeat_mode !== 'daily' || node.status !== 'active') {
        return { ok: false, code: 409, error: '只能停止每天重复的日常' };
      }
      if (node.routine_until) return { ok: true };
      const conflict = changedNode(req, node);
      if (conflict) return conflict;
      const today = beijingDateKey();
      if ((node.routine_from || node.created_at.slice(0, 10)) > today) {
        return { ok: false, code: 409, error: '这项日常还没开始' };
      }
      if (req.body?.today !== today) return { ok: false, code: 409, error: '日期已变，请重新确认停止时间' };
      // 截止日包含今天。提前打开的未来清单可能已物化，保留历史和零分完成。
      db.prepare('UPDATE life_nodes SET routine_until = ?, updated_at = ? WHERE owner_id = ? AND id = ?')
        .run(today, nowIso(), userId, node.id);
      db.prepare('DELETE FROM life_day_items WHERE owner_id = ? AND node_id = ? AND plan_date > ? AND done_at IS NULL')
        .run(userId, node.id, today);
      return { ok: true };
    });
    sendNodeResult(res, stop.immediate(), userId);
  });

  app.post('/wf/api/life/nodes/:id', requireAuth, (req, res) => {
    const userId = req.user.id;
    const nodeId = String(req.params.id || '');
    const tx = db.transaction(() => {
      const node = getOwnedNode(nodeId, userId);
      if (!node) return { ok: false, code: 404, error: '节点不存在' };
      const conflict = changedNode(req, node);
      if (conflict) return conflict;
      const kids = childCount(node.id, userId);

      let kind = node.kind;
      if (req.body?.kind !== undefined && String(req.body.kind) !== node.kind) {
        const nextKind = String(req.body.kind);
        if (!LIFE_NODE_KINDS.includes(nextKind)) return { ok: false, code: 400, error: '类型无效' };
        if (node.track === 'main' && !node.parent_id && nextKind !== 'goal') {
          return { ok: false, code: 409, error: '人生主线必须是目标' };
        }
        if (node.kind === 'task' && nextKind === 'goal') {
          const scheduled = db.prepare('SELECT 1 FROM life_day_items WHERE node_id = ? AND owner_id = ? LIMIT 1').get(node.id, userId);
          if (scheduled) return { ok: false, code: 409, error: '已安排清单的事情不能转换为目标' };
        }
        if (node.track === 'daily' && nextKind !== 'task') {
          return { ok: false, code: 409, error: '日常只有具体事情，没有长期目标' };
        }
        if (kids > 0) return { ok: false, code: 409, error: '已有子项的节点只能保持目标类型' };
        if (node.status !== 'active') {
          return { ok: false, code: 409, error: '已完成的节点不能切换类型，请先撤销完成' };
        }
        kind = nextKind;
      }

      let isOngoing = Number(node.is_ongoing || 0);
      if (kind !== 'goal') {
        if (req.body?.isOngoing === true) return { ok: false, code: 400, error: '具体事情不能设为长期目标' };
        isOngoing = 0;
      } else if (req.body?.isOngoing !== undefined) {
        const nextOngoing = req.body.isOngoing ? 1 : 0;
        if (nextOngoing !== isOngoing) {
          if (nextOngoing === 1) {
            if (node.status !== 'active') {
              return { ok: false, code: 409, error: '已完成的目标请先撤销完成，再改为长期目标' };
            }
            const parent = node.parent_id ? getOwnedNode(node.parent_id, userId) : null;
            if (parent && !parent.is_ongoing) {
              return { ok: false, code: 409, error: '阶段目标下面不能改为长期目标' };
            }
          } else if (hasOngoingChild(node.id, userId)) {
            return { ok: false, code: 409, error: '下级包含长期目标，无法改为阶段目标' };
          }
        }
        isOngoing = nextOngoing;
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

      const points = isOngoing ? 0 : parsePoints(req.body?.points, Number(node.points || 0));
      if (points === null) {
        return { ok: false, code: 400, error: `积分应为 0 到 ${MAX_LIFE_POINTS} 的整数` };
      }

      const sortOrder =
        req.body?.sortOrder === undefined ? Number(node.sort_order || 0) : parseInteger(req.body.sortOrder);
      if (sortOrder === null || Math.abs(sortOrder) > MAX_LIFE_SORT_ORDER) {
        return { ok: false, code: 400, error: '排序值无效' };
      }

      let repeat = node.repeat_mode;
      let keepDailyItem;
      if (kind === 'goal') {
        repeat = 'once';
      } else if (req.body?.repeat !== undefined && String(req.body.repeat) !== node.repeat_mode) {
        if (node.routine_until) return { ok: false, code: 409, error: '已停止的日常保留原有重复记录' };
        const nextRepeat = String(req.body.repeat);
        if (!LIFE_REPEAT_MODES.includes(nextRepeat)) return { ok: false, code: 400, error: '重复方式无效' };
        if (node.status !== 'active') {
          return { ok: false, code: 409, error: '已完成的事情不能切换重复方式，请先撤销完成' };
        }
        if (node.repeat_mode === 'daily' && nextRepeat === 'once') {
          // 零分完成不会写入积分流水，同样要保护完成记录。
          const history = db
            .prepare(`SELECT 1 FROM life_day_items WHERE owner_id = ? AND node_id = ? AND done_at IS NOT NULL
                      UNION ALL SELECT 1 FROM life_point_ledger WHERE owner_id = ? AND node_id = ? AND reason = 'task'
                      LIMIT 1`)
            .get(userId, node.id, userId, node.id);
          if (history) return { ok: false, code: 409, error: '已有每日完成记录，不能改为仅一次' };
          if (node.parent_id && getOwnedNode(node.parent_id, userId)?.status === 'completed') {
            return { ok: false, code: 409, error: '请先撤销上级目标的完成状态' };
          }
          if (node.track === 'daily') {
            // 日常不显示在目标树，必须保留可见的一次排期。旧客户端没有日期时优先今天、最近未来、最近过去。
            const selected = String(req.body?.planDate ?? '').trim();
            if (selected && !isValidLifeDate(selected)) return { ok: false, code: 400, error: '日期格式应为 YYYY-MM-DD' };
            keepDailyItem = db
              .prepare(`SELECT id FROM life_day_items
                        WHERE node_id = ? AND owner_id = ? AND is_skipped = 0 AND (? = '' OR plan_date = ?)
                        ORDER BY CASE WHEN plan_date >= ? THEN plan_date END ASC NULLS LAST, plan_date DESC LIMIT 1`)
              .get(node.id, userId, selected, selected, beijingDateKey());
            if (!keepDailyItem) return { ok: false, code: 409, error: '当天已没有这项日常，请刷新清单' };
          }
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
        } else if (node.routine_from) {
          routineFrom = node.routine_from;
        } else {
          const firstDate = db
            .prepare('SELECT MIN(plan_date) AS d FROM life_day_items WHERE node_id = ? AND owner_id = ?')
            .get(node.id, userId).d;
          routineFrom = firstDate || beijingDateKey();
        }
      }

      let autoTrigger = String(node.auto_trigger || '');
      if (kind !== 'task') {
        autoTrigger = '';
      } else if (req.body?.autoTrigger !== undefined) {
        const parsedTrigger = normalizeAutoTrigger(req.body.autoTrigger);
        if (parsedTrigger === null) return { ok: false, code: 400, error: '创作联动选项无效' };
        autoTrigger = parsedTrigger;
      }

      db.prepare(
        `UPDATE life_nodes
         SET kind = ?, is_ongoing = ?, title = ?, description = ?, points = ?, repeat_mode = ?,
             is_routine = ?, routine_from = ?, auto_trigger = ?, sort_order = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`
      ).run(kind, isOngoing, title, description, points, repeat, isRoutine, routineFrom, autoTrigger, sortOrder, nowIso(), node.id, userId);

      const wasRoutine = Number(node.is_routine || 0) === 1 || (node.track === 'daily' && node.repeat_mode === 'daily');
      if (keepDailyItem) {
        db.prepare('DELETE FROM life_day_items WHERE node_id = ? AND owner_id = ? AND id <> ? AND done_at IS NULL')
          .run(node.id, userId, keepDailyItem.id);
        db.prepare("UPDATE life_day_items SET source = 'manual', updated_at = ? WHERE id = ?")
          .run(nowIso(), keepDailyItem.id);
      } else if (wasRoutine && isRoutine === 0) {
        db.prepare(
          `DELETE FROM life_day_items
           WHERE node_id = ? AND owner_id = ? AND source = 'routine'
             AND done_at IS NULL AND plan_date >= ?`
        ).run(node.id, userId, beijingDateKey());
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
      const conflict = changedNode(req, node);
      if (conflict) return conflict;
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

      const t = nowIso();
      const today = t.slice(0, 10);
      let awarded = null;
      if (node.kind === 'task') {
        if (isDailyTask(node)) {
          return { ok: false, code: 409, error: '每天重复的事情请在当天清单里勾选完成' };
        }
        const existingAward = db
          .prepare("SELECT 1 FROM life_point_ledger WHERE owner_id = ? AND node_id = ? AND reason = 'task' AND plan_date = ? LIMIT 1")
          .get(userId, node.id, today);
        if (existingAward) return { ok: false, code: 409, error: '这件事情今天已经完成' };
        // 顺延只对进行中的事情生效，要在改变节点状态前定位清单记录。
        const openItem = findOpenItemForDay(node.id, userId, today);
        db.prepare(
          "UPDATE life_nodes SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?"
        ).run(t, t, node.id, userId);
        if (openItem) {
          db.prepare('UPDATE life_day_items SET plan_date = ?, done_at = ?, updated_at = ? WHERE id = ?')
            .run(today, t, t, openItem.id);
        }
        db.prepare(
          'DELETE FROM life_day_items WHERE node_id = ? AND owner_id = ? AND done_at IS NULL AND plan_date <> ?'
        ).run(node.id, userId, today);
        awarded = awardPoints(userId, node, 'task', today);
      } else {
        if (node.is_ongoing) {
          return { ok: false, code: 409, error: '长期目标没有完成状态，可以通过其下的事情持续积累积分' };
        }
        const kids = db.prepare(
          'SELECT kind, repeat_mode, is_ongoing, status FROM life_nodes WHERE parent_id = ? AND owner_id = ?'
        ).all(node.id, userId);
        const { pending, repeatOnly } = childRequirements(kids);
        if (pending > 0) {
          return { ok: false, code: 409, error: `还有 ${pending} 个子项没有完成，暂时不能完成这个目标` };
        }
        if (repeatOnly) {
          return { ok: false, code: 409, error: '每日重复事情不会自动完成阶段目标，请先添加一次性子项' };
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
      if (node.kind === 'goal' && node.is_ongoing) {
        return { ok: false, code: 409, error: '长期目标没有完成状态' };
      }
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
      // 补勾历史清单按排期日发分；目标和没有清单的事情按实际完成日发分。
      let awardDate = node.completed_at.slice(0, 10);
      if (node.kind === 'task') {
        const item = db
          .prepare('SELECT id, plan_date FROM life_day_items WHERE owner_id = ? AND node_id = ? AND done_at = ?')
          .get(userId, node.id, node.completed_at);
        if (item) {
          awardDate = item.plan_date;
          db.prepare('UPDATE life_day_items SET done_at = NULL, updated_at = ? WHERE id = ?').run(t, item.id);
        }
      }
      revokePoints(userId, node.id, node.kind, awardDate);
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
    const autoTrigger = req.body?.autoTrigger === undefined ? '' : normalizeAutoTrigger(req.body.autoTrigger);
    if (autoTrigger === null) return fail(res, 400, '创作联动选项无效');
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

    const tx = createTransaction(req, 'daily/' + date, (id) => {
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
      const t = nowIso();
      db.prepare(
        `INSERT INTO life_nodes
           (id, owner_id, track, parent_id, kind, title, description, points, repeat_mode,
            is_routine, routine_from, auto_trigger, status, sort_order, created_at, updated_at)
         VALUES (?, ?, 'daily', NULL, 'task', ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
      ).run(id, userId, title, description, points, repeat, isRoutine, isRoutine ? date : null, autoTrigger, nextNodeOrder, t, t);
      db.prepare(
        `INSERT INTO life_day_items
           (id, owner_id, node_id, plan_date, source, is_skipped, sort_order, done_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)`
      ).run(uuidv4(), userId, id, date, isRoutine ? 'routine' : 'manual', nextItemOrder, t, t);
      return { ok: true, id };
    });

    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    const day = buildDay(userId, date);
    // Daily entries are not part of the goal tree and adding one never awards points.
    if (req.body?.includeTree === false) return res.json({ ok: true, id: result.id, day });
    res.json({ ok: true, id: result.id, day, tree: buildTree(userId), wallet: getWallet(userId) });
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
      if (existing && !existing.is_skipped) return { ok: false, code: 409, error: '该事情已在当天清单中' };
      // Reinstating a previously skipped item consumes one slot too.
      if (activeDayCount(userId, date) >= MAX_LIFE_DAY_ITEMS) {
        return { ok: false, code: 409, error: `每天最多安排 ${MAX_LIFE_DAY_ITEMS} 项事情` };
      }
      if (existing) {
        db.prepare('UPDATE life_day_items SET is_skipped = 0, updated_at = ? WHERE id = ?').run(nowIso(), existing.id);
        return { ok: true };
      }

      const nextOrder = nextDaySortOrder(userId, date);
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
    const payload = { ok: true, day: buildDay(userId, date) };
    // Retain the existing response by default for native clients and older web bundles.
    if (req.body?.includeTree !== false) payload.tree = buildTree(userId);
    res.json(payload);
  });

  // 批量改期 / 撤销改期（单事务原子执行，返回 date 当日的最新清单）
  app.post('/wf/api/life/day/:date/items/reschedule-batch', requireAuth, (req, res) => {
    const userId = req.user.id;
    const date = String(req.params.date || '').trim();
    if (!isValidLifeDate(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');

    const restoreList = Array.isArray(req.body?.restore) ? req.body.restore : null;
    if (restoreList) {
      if (!restoreList.length || restoreList.length > MAX_LIFE_DAY_ITEMS) {
        return fail(res, 400, '撤销列表数量无效');
      }
      const tx = db.transaction(() => {
        const t = nowIso();
        let restoredCount = 0;
        for (const entry of restoreList) {
          if (restoreDayItemInTx(userId, entry, t)) restoredCount += 1;
        }
        return { restoredCount };
      });
      try {
        const result = tx.immediate();
        return res.json({
          ok: true,
          restoredCount: result.restoredCount,
          day: buildDay(userId, date),
          tree: buildTree(userId),
        });
      } catch (error) {
        if (error instanceof TxAbortError) return fail(res, error.code, error.message);
        throw error;
      }
    }

    const targetDate = String(req.body?.targetDate || '').trim();
    const rawIds = Array.isArray(req.body?.itemIds) ? req.body.itemIds : [];
    const itemIds = Array.from(new Set(rawIds.map((value) => String(value || '').trim()).filter(Boolean)));
    const carriedOnly = Boolean(req.body?.carriedOnly);
    if (!isValidLifeDate(targetDate)) return fail(res, 400, '目标日期格式应为 YYYY-MM-DD');
    if (targetDate < beijingDateKey()) return fail(res, 400, '改期目标日期不能早于今天');
    if (!itemIds.length || itemIds.length > MAX_LIFE_DAY_ITEMS) {
      return fail(res, 400, '请选择要改期的清单项');
    }

    const tx = db.transaction(() => {
      const t = nowIso();
      const undo = [];
      let movedCount = 0;
      let mergedCount = 0;
      for (const itemId of itemIds) {
        const item = getReschedulableDayItem(itemId, date, userId);
        if (!item) throw new TxAbortError(404, '部分清单项已变化或不存在，请刷新后重试');
        if (carriedOnly && !item.carried) {
          throw new TxAbortError(409, '部分顺延事项状态已变化，请刷新后重试');
        }
        const outcome = moveDayItemInTx(userId, item, targetDate, t);
        if (outcome.moved) {
          movedCount += 1;
          if (outcome.merged) mergedCount += 1;
          if (outcome.undo) undo.push(outcome.undo);
        }
      }
      return { movedCount, mergedCount, undo };
    });

    try {
      const result = tx.immediate();
      return res.json({
        ok: true,
        movedCount: result.movedCount,
        mergedCount: result.mergedCount,
        undo: result.undo,
        day: buildDay(userId, date),
        tree: buildTree(userId),
      });
    } catch (error) {
      if (error instanceof TxAbortError) return fail(res, error.code, error.message);
      throw error;
    }
  });

  // 批量移出清单项（常用于一键停止历史顺延，单事务原子执行，任务树节点保留）
  app.post('/wf/api/life/day/:date/items/remove-batch', requireAuth, (req, res) => {
    const userId = req.user.id;
    const date = String(req.params.date || '').trim();
    if (!isValidLifeDate(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');

    const rawIds = Array.isArray(req.body?.itemIds) ? req.body.itemIds : [];
    const itemIds = Array.from(new Set(rawIds.map((value) => String(value || '').trim()).filter(Boolean)));
    const carriedOnly = Boolean(req.body?.carriedOnly);
    if (!itemIds.length || itemIds.length > MAX_LIFE_DAY_ITEMS) {
      return fail(res, 400, '请选择要移出的清单项');
    }

    const tx = db.transaction(() => {
      const t = nowIso();
      let removedCount = 0;
      for (const itemId of itemIds) {
        const item = getOwnedDayItem(itemId, date, userId);
        if (!item) throw new TxAbortError(404, '部分清单项已变化或不存在，请刷新后重试');
        if (carriedOnly && !item.carried) {
          throw new TxAbortError(409, '部分顺延事项状态已变化，请刷新后重试');
        }
        if (item.done_at) {
          throw new TxAbortError(409, '已完成的事情不能移出清单，请先撤销完成');
        }
        const isDaily = item.track === 'daily';
        if (isRoutineDayItem(item)) {
          db.prepare('UPDATE life_day_items SET is_skipped = 1, updated_at = ? WHERE id = ?').run(t, item.id);
        } else if (isDaily) {
          db.prepare('DELETE FROM life_nodes WHERE id = ? AND owner_id = ?').run(item.node_id, userId);
        } else {
          db.prepare('DELETE FROM life_day_items WHERE id = ? AND owner_id = ?').run(item.id, userId);
        }
        removedCount += 1;
      }
      return { removedCount };
    });

    try {
      const result = tx.immediate();
      return res.json({
        ok: true,
        removedCount: result.removedCount,
        day: buildDay(userId, date),
        tree: buildTree(userId),
      });
    } catch (error) {
      if (error instanceof TxAbortError) return fail(res, error.code, error.message);
      throw error;
    }
  });

  // 单条清单项改期（支持主线/支线手动排期项、顺延项、单次日常，以及今天视图下的昨日未完成单次日常）
  app.post('/wf/api/life/day/:date/items/:itemId/reschedule', requireAuth, (req, res) => {
    const userId = req.user.id;
    const date = String(req.params.date || '').trim();
    const itemId = String(req.params.itemId || '').trim();
    const targetDate = String(req.body?.targetDate || '').trim();
    if (!isValidLifeDate(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');
    if (!isValidLifeDate(targetDate)) return fail(res, 400, '目标日期格式应为 YYYY-MM-DD');
    if (targetDate < beijingDateKey()) return fail(res, 400, '改期目标日期不能早于今天');

    const tx = db.transaction(() => {
      const item = getReschedulableDayItem(itemId, date, userId);
      if (!item) throw new TxAbortError(404, '清单项不存在');
      return moveDayItemInTx(userId, item, targetDate, nowIso());
    });

    try {
      const result = tx.immediate();
      return res.json({
        ok: true,
        moved: result.moved,
        merged: result.merged,
        undo: result.undo ? [result.undo] : [],
        day: buildDay(userId, date),
        tree: buildTree(userId),
      });
    } catch (error) {
      if (error instanceof TxAbortError) return fail(res, error.code, error.message);
      throw error;
    }
  });

  app.delete('/wf/api/life/day/:date/items/:itemId', requireAuth, (req, res) => {
    const userId = req.user.id;
    const date = String(req.params.date || '').trim();
    const itemId = String(req.params.itemId || '');
    if (!isValidLifeDate(date)) return fail(res, 400, '日期格式应为 YYYY-MM-DD');

    const tx = db.transaction(() => {
      // 顺延过来的记录也允许在这里移出：删掉它原来的那条记录，以后不再顺延
      const item = getOwnedDayItem(itemId, date, userId);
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

        // 顺延过来的记录在完成时挪到当天：积分与记录都落在真正完成的这天
        const marked = item.carried
          ? db
              .prepare('UPDATE life_day_items SET plan_date = ?, done_at = ?, updated_at = ? WHERE id = ? AND done_at IS NULL')
              .run(date, t, t, item.id)
          : db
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
      revokePoints(userId, item.node_id, 'task', date);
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

    // 网页在切到记录时单独读取。旧版网页与 Android 仍取得最近 60 笔。
    if (req.query.history === '0') return res.json({ wallet: getWallet(userId), rewards });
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

  app.get('/wf/api/life/shop/history', requireAuth, (req, res) => {
    const { kind, track = '', before = '', pending = '0' } = req.query;
    const limit = req.query.limit === undefined ? 20 : parseInteger(req.query.limit);
    if (kind !== 'redemptions' && kind !== 'ledger') return fail(res, 400, '请选择兑换记录或积分明细');
    if (track !== '' && !LIFE_TRACKS.includes(track)) return fail(res, 400, '轨道无效');
    if (typeof before !== 'string' || before.length > 128 || !limit || limit < 1 || limit > MAX_LIFE_HISTORY_ITEMS) {
      return fail(res, 400, '翻页参数无效');
    }
    const redeemed = kind === 'redemptions';
    if (pending !== '0' && !(redeemed && pending === '1')) return fail(res, 400, '兑现筛选无效');
    // 两个表都按时间与写入顺序排列。新记录插入、已有奖励兑现都不会让下一页错位。
    const table = redeemed ? 'life_redemptions' : 'life_point_ledger';
    const time = redeemed ? 'redeemed_at' : 'created_at';
    const filters = ['owner_id = ?'];
    const params = [req.user.id];
    if (track) {
      filters.push('track = ?');
      params.push(track);
    }
    if (pending === '1') filters.push('fulfilled_at IS NULL');
    if (before) {
      const anchor = db.prepare(
        `SELECT rowid AS seq, ${time} AS stamp FROM ${table} WHERE owner_id = ? AND id = ?`
      ).get(req.user.id, before);
      if (!anchor) return fail(res, 409, '记录已变动，请重新读取');
      filters.push(`(${time}, rowid) < (?, ?)`);
      params.push(anchor.stamp, anchor.seq);
    }
    const rows = db.prepare(
      `SELECT * FROM ${table} WHERE ${filters.join(' AND ')} ORDER BY ${time} DESC, rowid DESC LIMIT ?`
    ).all(...params, limit + 1);
    const items = rows.slice(0, limit).map(redeemed ? mapRedemption : mapLedgerEntry);
    res.json({ items, nextBefore: rows.length > limit ? items.at(-1).id : null });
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

    const tx = createTransaction(req, 'reward', (id) => {
      const count = Number(
        db.prepare('SELECT COUNT(*) AS n FROM life_rewards WHERE owner_id = ?').get(userId).n || 0
      );
      if (count >= MAX_LIFE_REWARDS_PER_USER) {
        return { ok: false, code: 409, error: `奖励总数不能超过 ${MAX_LIFE_REWARDS_PER_USER} 个` };
      }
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
      const changed = changedReward(req, reward);
      if (changed) return changed;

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
    if (!result.ok) return rewardError(res, result);
    res.json({ ok: true, wallet: getWallet(userId) });
  });

  app.delete('/wf/api/life/rewards/:id', requireAuth, (req, res) => {
    const userId = req.user.id;
    const rewardId = String(req.params.id || '');
    const tx = db.transaction(() => {
      const reward = db.prepare('SELECT * FROM life_rewards WHERE id = ? AND owner_id = ?').get(rewardId, userId);
      if (!reward) return { ok: false, code: 404, error: '奖励不存在' };
      const changed = changedReward(req, reward);
      if (changed) return changed;
      db.prepare('DELETE FROM life_rewards WHERE id = ? AND owner_id = ?').run(reward.id, userId);
      return { ok: true };
    });
    const result = tx.immediate();
    if (!result.ok) return rewardError(res, result);
    res.json({ ok: true, wallet: getWallet(userId) });
  });

  app.post('/wf/api/life/rewards/:id/redeem', requireAuth, (req, res) => {
    const userId = req.user.id;
    const rewardId = String(req.params.id || '');
    const rawKey = req.get('Idempotency-Key') ?? req.body?.requestKey ?? '';
    if (typeof rawKey !== 'string') return fail(res, 400, '兑换请求标识无效');
    const requestKey = rawKey.trim();
    if (requestKey.length > 120) return fail(res, 400, '兑换请求标识过长');
    const tx = db.transaction(() => {
      const reward = db.prepare('SELECT * FROM life_rewards WHERE id = ? AND owner_id = ?').get(rewardId, userId);
      if (!reward) return { ok: false, code: 404, error: '奖励不存在' };
      if (requestKey) {
        const previous = db
          .prepare('SELECT id, reward_id, track, cost FROM life_redemptions WHERE owner_id = ? AND request_key = ?')
          .get(userId, requestKey);
        if (previous && previous.reward_id !== reward.id) return { ok: false, code: 409, error: '兑换请求标识已用于其他奖励' };
        if (previous) return { ok: true, redemptionId: previous.id, track: previous.track, cost: previous.cost, replay: true };
      }
      // A replay acknowledges the previous success even if it consumed the last unit.
      const changed = changedReward(req, reward);
      if (changed) return changed;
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
           (id, owner_id, reward_id, request_key, reward_title, track, cost, redeemed_at, fulfilled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      ).run(redemptionId, userId, reward.id, requestKey || null, reward.title, reward.track, cost, t);
      db.prepare(
        `INSERT INTO life_point_ledger
           (id, owner_id, track, delta, reason, node_id, reward_id, title_snapshot, plan_date, created_at)
         VALUES (?, ?, ?, ?, 'redeem', NULL, ?, ?, ?, ?)`
      ).run(uuidv4(), userId, reward.track, -cost, reward.id, reward.title, beijingDateKey(), t);
      return { ok: true, redemptionId, track: reward.track, cost };
    });
    const result = tx.immediate();
    if (!result.ok) return rewardError(res, result);
    res.json({
      ok: true,
      redemptionId: result.redemptionId,
      replay: Boolean(result.replay),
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
        .prepare('SELECT id, fulfilled_at FROM life_redemptions WHERE id = ? AND owner_id = ?')
        .get(redemptionId, userId);
      if (!redemption) return { ok: false, code: 404, error: '兑换记录不存在' };
      if (Boolean(redemption.fulfilled_at) === fulfilled) return { ok: true, fulfilledAt: redemption.fulfilled_at };
      if (req.body?.ifFulfilledAt !== undefined && req.body.ifFulfilledAt !== redemption.fulfilled_at) {
        return { ok: false, code: 409, error: '兑换状态已改变，请核对后再操作' };
      }
      const fulfilledAt = fulfilled ? nowIso() : null;
      db.prepare('UPDATE life_redemptions SET fulfilled_at = ? WHERE id = ? AND owner_id = ?').run(
        fulfilledAt,
        redemption.id,
        userId
      );
      return { ok: true, fulfilledAt };
    });
    const result = tx.immediate();
    if (!result.ok) return fail(res, result.code, result.error);
    res.json({ ok: true, fulfilledAt: result.fulfilledAt });
  });
}

module.exports = { registerLifeRoutes, getTodayCounts, triggerLinkedLifeTasks };
