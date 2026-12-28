-- One private draft or published contribution per client-generated id.
-- Keep the photo on the same row so changing visibility is atomic.
CREATE TABLE IF NOT EXISTS things (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '' CHECK (length(label) <= 180),
  story TEXT NOT NULL DEFAULT '' CHECK (length(story) <= 5000),
  byline TEXT NOT NULL DEFAULT '' CHECK (length(byline) <= 24),
  photo BLOB CHECK (photo IS NULL OR (typeof(photo) = 'blob' AND length(photo) BETWEEN 1 AND 614400)),
  published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
  sample INTEGER NOT NULL DEFAULT 0 CHECK (sample IN (0, 1)),
  updated_at TEXT NOT NULL,
  previous_at TEXT,
  saved_request TEXT,
  CHECK (length(trim(label)) > 0 OR photo IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS things_public ON things(updated_at DESC, id DESC) WHERE published = 1;
CREATE INDEX IF NOT EXISTS things_by_owner ON things(owner_id, published, updated_at DESC, id DESC);
