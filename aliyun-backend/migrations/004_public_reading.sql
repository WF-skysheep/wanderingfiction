-- Each author signs one specific edition. No existing work is opted in.
CREATE TABLE IF NOT EXISTS public_reading_consents (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  byline TEXT NOT NULL CHECK (length(byline) BETWEEN 1 AND 24),
  agreed_at TEXT NOT NULL,
  PRIMARY KEY (project_id, author_id)
);

-- Editorial selection is independent of boosts and pins. Even re-authorizing
-- identical prose after a retraction requires a new editorial decision.
CREATE TABLE IF NOT EXISTS public_reading_features (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  selected_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  selected_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS public_reading_unfeature AFTER DELETE ON public_reading_consents
BEGIN
  DELETE FROM public_reading_features WHERE project_id = OLD.project_id;
END;

-- Edits, including moderation/deletion and a new relay, require a fresh decision.
-- Lock changes, discussions and changes to private notes do not affect the text.
CREATE TRIGGER IF NOT EXISTS public_reading_on_append AFTER INSERT ON continuations
BEGIN
  DELETE FROM public_reading_consents WHERE project_id = NEW.project_id;
END;
CREATE TRIGGER IF NOT EXISTS public_reading_on_remove AFTER DELETE ON continuations
BEGIN
  DELETE FROM public_reading_consents WHERE project_id = OLD.project_id;
END;
CREATE TRIGGER IF NOT EXISTS public_reading_on_edit
AFTER UPDATE OF id, content, seq, author_id, project_id, created_at, ai_assisted ON continuations
WHEN OLD.id IS NOT NEW.id OR OLD.ai_assisted IS NOT NEW.ai_assisted
  OR OLD.content IS NOT NEW.content OR OLD.seq IS NOT NEW.seq OR OLD.author_id IS NOT NEW.author_id
  OR OLD.project_id IS NOT NEW.project_id OR OLD.created_at IS NOT NEW.created_at
BEGIN
  DELETE FROM public_reading_consents WHERE project_id IN (OLD.project_id, NEW.project_id);
END;
CREATE TRIGGER IF NOT EXISTS public_reading_on_rename AFTER UPDATE OF name, creator_id ON projects
WHEN OLD.name IS NOT NEW.name OR OLD.creator_id IS NOT NEW.creator_id
BEGIN
  DELETE FROM public_reading_consents WHERE project_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS public_reading_on_account_close AFTER UPDATE OF deleted_at ON users
WHEN NEW.deleted_at IS NOT NULL
BEGIN
  DELETE FROM public_reading_consents WHERE author_id = OLD.id;
END;

CREATE VIEW IF NOT EXISTS public_reading_stories AS
SELECT p.id, p.name AS title, p.status, approved.published_at AS publishedAt,
       p.status = 'in_progress' AND p.current_writer_id IS NULL AS available,
       f.project_id IS NOT NULL AS featured, f.selected_at AS featuredAt
FROM (SELECT project_id, MAX(agreed_at) AS published_at FROM public_reading_consents GROUP BY project_id) approved
JOIN projects p ON p.id = approved.project_id
LEFT JOIN public_reading_features f ON f.project_id = p.id
WHERE EXISTS (SELECT 1 FROM continuations c WHERE c.project_id = p.id AND c.seq = 1 AND c.author_id = p.creator_id)
  AND NOT EXISTS (
    SELECT 1 FROM continuations c
    LEFT JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
    LEFT JOIN public_reading_consents r ON r.project_id = c.project_id AND r.author_id = u.id
    WHERE c.project_id = p.id AND r.author_id IS NULL
  );
