-- Private manuscripts and notes have no public project or collaboration IDs.
CREATE TABLE IF NOT EXISTS studio_works (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('book', 'note')),
  title TEXT NOT NULL,
  words INTEGER NOT NULL,
  chapters INTEGER NOT NULL,
  draft TEXT NOT NULL,
  version TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS studio_versions (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  at INTEGER NOT NULL,
  label TEXT NOT NULL,
  draft TEXT NOT NULL,
  PRIMARY KEY (user_id, id, at),
  FOREIGN KEY (user_id, id) REFERENCES studio_works(user_id, id) ON DELETE CASCADE
) WITHOUT ROWID;

-- A delayed first upload must not undo a deletion after a lost acknowledgement.
CREATE TABLE IF NOT EXISTS studio_removed (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
) WITHOUT ROWID;
