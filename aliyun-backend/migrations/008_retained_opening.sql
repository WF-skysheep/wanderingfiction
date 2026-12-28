-- Empty by default. Only the separately approved first issue can have this
-- grant. No archived prose and no implicit grant for other numbered works.
CREATE TABLE IF NOT EXISTS retained_openings (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE
    CHECK (project_id IN ('wf-xhs-01', 'preview-xhs-01')),
  continuation_id TEXT NOT NULL UNIQUE REFERENCES continuations(id) ON DELETE CASCADE
    CHECK (continuation_id = project_id || '-1'),
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  byline TEXT NOT NULL CHECK (length(byline) BETWEEN 1 AND 24),
  agreed_at TEXT NOT NULL,
  selected_at TEXT,
  photo TEXT CHECK (photo IN ('angler','bench','cape','gate','window','cat'))
);

-- Changes to the original invalidate this separate grant. Appending a later
-- contribution leaves it alone. See migration 009 for full-edition grants.
CREATE TRIGGER IF NOT EXISTS retained_opening_on_edit
AFTER UPDATE OF id, content, seq, author_id, project_id, created_at, ai_assisted ON continuations
WHEN OLD.id IS NOT NEW.id OR OLD.ai_assisted IS NOT NEW.ai_assisted
  OR OLD.content IS NOT NEW.content OR OLD.seq IS NOT NEW.seq OR OLD.author_id IS NOT NEW.author_id
  OR OLD.project_id IS NOT NEW.project_id OR OLD.created_at IS NOT NEW.created_at
BEGIN
  DELETE FROM retained_openings WHERE continuation_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS retained_opening_on_rename AFTER UPDATE OF name, creator_id ON projects
WHEN OLD.name IS NOT NEW.name OR OLD.creator_id IS NOT NEW.creator_id
BEGIN
  DELETE FROM retained_openings WHERE project_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS retained_opening_on_close AFTER UPDATE OF deleted_at ON users
WHEN NEW.deleted_at IS NOT NULL
BEGIN
  DELETE FROM retained_openings WHERE author_id = OLD.id;
END;

-- Prefer the unanimously authorized full edition. Only when it is absent
-- may the same link resolve to the original single contribution.
CREATE VIEW IF NOT EXISTS public_reading_editions AS
SELECT s.*, f.photo, NULL AS opening_id, NULL AS opening_byline
FROM public_reading_stories s LEFT JOIN public_reading_features f ON f.project_id = s.id
UNION ALL
SELECT p.id, p.name, p.status, g.agreed_at,
       p.status = 'in_progress' AND p.current_writer_id IS NULL,
       g.selected_at IS NOT NULL, g.selected_at, g.photo, c.id, g.byline
FROM retained_openings g
JOIN projects p ON p.id = g.project_id AND p.creator_id = g.author_id
JOIN users u ON u.id = g.author_id AND u.deleted_at IS NULL
JOIN continuations c ON c.id = g.continuation_id AND c.project_id = p.id AND c.seq = 1 AND c.author_id = g.author_id
WHERE NOT EXISTS (SELECT 1 FROM public_reading_stories s WHERE s.id = g.project_id);

-- All public reads, including search, sampling and credits, use this exact
-- set. Author alone is never enough: the opener may later write again.
CREATE VIEW IF NOT EXISTS public_reading_lines AS
SELECT c.project_id, c.author_id, c.seq, c.content, c.created_at, c.ai_assisted,
       CASE WHEN e.opening_id IS NULL THEN r.byline ELSE e.opening_byline END AS byline
FROM public_reading_editions e JOIN continuations c ON c.project_id = e.id
LEFT JOIN public_reading_consents r ON r.project_id = e.id AND r.author_id = c.author_id
WHERE (e.opening_id IS NULL AND r.author_id IS NOT NULL)
   OR (e.opening_id = c.id AND c.seq = 1);
