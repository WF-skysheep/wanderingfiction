-- This number belongs to the relay, even while a new edition awaits consent.
-- It confers no publication rights. A public spotlight also requires unanimous
-- grants on the current text, an editorial selection and an administrative pin.
ALTER TABLE projects ADD COLUMN relay_issue INTEGER
  CHECK (relay_issue IS NULL OR (typeof(relay_issue) = 'integer' AND relay_issue BETWEEN 1 AND 9999));
CREATE UNIQUE INDEX IF NOT EXISTS project_relay_issue_number
  ON projects(relay_issue) WHERE relay_issue IS NOT NULL;
