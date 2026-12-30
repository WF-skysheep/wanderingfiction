-- One current decision per account and measure. Earlier decisions live in audit_logs.
CREATE TABLE IF NOT EXISTS account_restrictions (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ban', 'mute')),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 300),
  applied_at INTEGER NOT NULL,
  until_ms INTEGER CHECK (until_ms IS NULL OR until_ms > applied_at),
  PRIMARY KEY (user_id, kind)
);

-- Existing and operator-appointed administrators retain sole appointment authority.
CREATE TABLE IF NOT EXISTS delegated_admins (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  appointed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  appointed_at INTEGER NOT NULL
);
