-- These entries never participate in project lists, public reading or AI prompts.
CREATE TABLE IF NOT EXISTS journal_entries (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  version TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS journal_versions (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, updated_at),
  FOREIGN KEY (user_id, day) REFERENCES journal_entries(user_id, day) ON DELETE CASCADE
) WITHOUT ROWID;
