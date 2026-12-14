-- 人生进度条（life）：主线 / 支线 / 日常三条目标树、每日清单、三种积分与生命商店。
-- 旧版 PACA 表（paca_*）保持不动，供已安装的安卓客户端继续使用。

CREATE TABLE IF NOT EXISTS life_nodes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('main', 'side', 'daily')),
  parent_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('goal', 'task')),
  is_ongoing INTEGER NOT NULL DEFAULT 0 CHECK (is_ongoing IN (0, 1)),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  repeat_mode TEXT NOT NULL DEFAULT 'once' CHECK (repeat_mode IN ('once', 'daily')),
  is_routine INTEGER NOT NULL DEFAULT 0 CHECK (is_routine IN (0, 1)),
  routine_from TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES life_nodes(id) ON DELETE CASCADE,
  CHECK (kind = 'goal' OR repeat_mode IN ('once', 'daily')),
  CHECK (kind = 'task' OR (repeat_mode = 'once' AND is_routine = 0)),
  CHECK (is_ongoing = 0 OR (kind = 'goal' AND status = 'active')),
  CHECK (is_routine = 0 OR repeat_mode = 'daily')
);
CREATE INDEX IF NOT EXISTS idx_life_nodes_owner
  ON life_nodes(owner_id, track, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_life_nodes_parent
  ON life_nodes(parent_id, sort_order, created_at);
-- 每位用户只能有一条人生主线
CREATE UNIQUE INDEX IF NOT EXISTS idx_life_nodes_main_root
  ON life_nodes(owner_id) WHERE parent_id IS NULL AND track = 'main';

CREATE TABLE IF NOT EXISTS life_day_items (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  plan_date TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'routine')),
  is_skipped INTEGER NOT NULL DEFAULT 0 CHECK (is_skipped IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (node_id) REFERENCES life_nodes(id) ON DELETE CASCADE,
  UNIQUE(owner_id, plan_date, node_id)
);
CREATE INDEX IF NOT EXISTS idx_life_day_items_owner_date
  ON life_day_items(owner_id, plan_date, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_life_day_items_node
  ON life_day_items(node_id, plan_date);

CREATE TABLE IF NOT EXISTS life_rewards (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('main', 'side', 'daily')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cost INTEGER NOT NULL CHECK (cost >= 1),
  stock INTEGER CHECK (stock IS NULL OR stock >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_life_rewards_owner
  ON life_rewards(owner_id, track, created_at);

CREATE TABLE IF NOT EXISTS life_point_ledger (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('main', 'side', 'daily')),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('task', 'goal', 'redeem')),
  node_id TEXT,
  reward_id TEXT,
  title_snapshot TEXT NOT NULL DEFAULT '',
  plan_date TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (node_id) REFERENCES life_nodes(id) ON DELETE SET NULL,
  FOREIGN KEY (reward_id) REFERENCES life_rewards(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_life_ledger_owner_track
  ON life_point_ledger(owner_id, track, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_life_ledger_owner_created
  ON life_point_ledger(owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_life_ledger_owner_date
  ON life_point_ledger(owner_id, plan_date);
-- 同一节点在同一日期同一原因下只能记一次分，防止重复发放
CREATE UNIQUE INDEX IF NOT EXISTS idx_life_ledger_award_once
  ON life_point_ledger(owner_id, node_id, reason, plan_date)
  WHERE node_id IS NOT NULL AND reason IN ('task', 'goal');

CREATE TABLE IF NOT EXISTS life_redemptions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  reward_id TEXT,
  request_key TEXT,
  reward_title TEXT NOT NULL DEFAULT '',
  track TEXT NOT NULL CHECK (track IN ('main', 'side', 'daily')),
  cost INTEGER NOT NULL CHECK (cost >= 1),
  redeemed_at TEXT NOT NULL,
  fulfilled_at TEXT,
  FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (reward_id) REFERENCES life_rewards(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_life_redemptions_owner
  ON life_redemptions(owner_id, redeemed_at DESC);
