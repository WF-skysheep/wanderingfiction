-- Only a reference to the public edition. Never archive the selected words here.
CREATE TABLE IF NOT EXISTS editorial_picks (
  slot TEXT PRIMARY KEY CHECK(slot IN ('opening','turn')),
  week_start TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL CHECK(seq > 0),
  version TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS reset_featured_picks AFTER DELETE ON public_reading_features
BEGIN
  DELETE FROM editorial_picks WHERE project_id = OLD.project_id;
END;
CREATE TRIGGER IF NOT EXISTS reset_retained_picks AFTER DELETE ON retained_openings
BEGIN
  DELETE FROM editorial_picks WHERE project_id = OLD.project_id;
END;
