-- Private correspondence between a member and the site team. It is never a
-- project comment, social message, AI prompt or account activity item.
CREATE TABLE IF NOT EXISTS support_threads (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT CHECK (kind IN ('feedback', 'report', 'appeal')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'answered', 'withdrawn')),
  version INTEGER NOT NULL CHECK (version >= 1),
  updated_at INTEGER NOT NULL,
  CHECK ((status = 'withdrawn' AND kind IS NULL) OR (status <> 'withdrawn' AND kind IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS support_personal ON support_threads(owner_id, updated_at DESC, id);
CREATE INDEX IF NOT EXISTS support_inbox ON support_threads(status, updated_at, id);

CREATE TABLE IF NOT EXISTS support_entries (
  thread_id TEXT NOT NULL REFERENCES support_threads(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL CHECK (seq >= 1),
  content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
  basis TEXT,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (thread_id, seq),
  CHECK ((seq % 2 = 1 AND basis IS NULL AND reviewed_by IS NULL)
      OR (seq % 2 = 0 AND basis IS NOT NULL AND length(basis) BETWEEN 1 AND 600))
);
