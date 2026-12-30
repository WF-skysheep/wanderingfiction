-- Count visits without saving IPs, URLs, referrers, or browser identifiers.
CREATE TABLE IF NOT EXISTS site_traffic (
  day TEXT PRIMARY KEY,
  views INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO site_traffic(day) VALUES(date('now','+8 hours'));
CREATE TABLE IF NOT EXISTS active_web_accounts (
  day TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (day, user_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS admin_broadcasts (
  id TEXT PRIMARY KEY,
  author TEXT REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  banner INTEGER NOT NULL CHECK (banner IN (0,1)),
  sent INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  removed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_banner ON admin_broadcasts(banner)
  WHERE banner=1 AND removed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_audit_action_target ON audit_logs(action,target_id);
CREATE INDEX IF NOT EXISTS idx_admin_new_accounts ON users(created_at);
