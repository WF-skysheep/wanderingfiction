-- Restoring a pre-removal database must not republish the two former notices.
-- Use immutable project IDs only. A later work may have the same title.
CREATE TEMP TABLE retired_project_ids (id TEXT PRIMARY KEY NOT NULL);
INSERT INTO retired_project_ids VALUES
  ('09e16803-fa1e-448c-ac2d-864bbed45a4d'),
  ('99c64e34-d9b5-479b-9ac6-8dba2479a3d7');

-- These historical references have no foreign key to projects.
DELETE FROM messages WHERE project_id IN (SELECT id FROM retired_project_ids);
DELETE FROM audit_logs WHERE target_type = 'project'
  AND target_id IN (SELECT id FROM retired_project_ids);

-- Foreign keys also remove the text, revisions, comments and lobby exclusions.
DELETE FROM projects WHERE id IN (SELECT id FROM retired_project_ids);
DROP TABLE temp.retired_project_ids;
