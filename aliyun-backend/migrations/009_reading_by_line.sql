-- The author's signature is shared within a work. Every actual paragraph
-- needs its own permission, including when one author contributes twice.
CREATE TABLE public_reading_line_grants (
  continuation_id TEXT PRIMARY KEY NOT NULL REFERENCES continuations(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  agreed_at TEXT NOT NULL,
  FOREIGN KEY (project_id, author_id) REFERENCES public_reading_consents(project_id, author_id) ON DELETE CASCADE
);
CREATE INDEX public_grants_by_author ON public_reading_line_grants(project_id,author_id);

-- One-time conversion. Never repeat on startup or after a retraction. The
-- old author grant covered ONLY their lines present in that edition.
INSERT INTO public_reading_line_grants (continuation_id,project_id,author_id,agreed_at)
SELECT c.id,c.project_id,c.author_id,r.agreed_at
FROM continuations c JOIN public_reading_consents r
ON r.project_id=c.project_id AND r.author_id=c.author_id;

DROP TRIGGER IF EXISTS public_reading_on_append;
DROP VIEW public_reading_stories;
CREATE VIEW public_reading_stories AS
SELECT p.id,p.name AS title,p.status,approved.published_at AS publishedAt,
       p.status='in_progress' AND p.current_writer_id IS NULL AS available,
       f.project_id IS NOT NULL AS featured,f.selected_at AS featuredAt
FROM (SELECT project_id,MAX(agreed_at) AS published_at FROM public_reading_line_grants GROUP BY project_id) approved
JOIN projects p ON p.id=approved.project_id
LEFT JOIN public_reading_features f ON f.project_id=p.id
WHERE EXISTS (SELECT 1 FROM continuations c WHERE c.project_id=p.id AND c.seq=1 AND c.author_id=p.creator_id)
  AND NOT EXISTS (
    SELECT 1 FROM continuations c
    LEFT JOIN users u ON u.id=c.author_id AND u.deleted_at IS NULL
    LEFT JOIN public_reading_line_grants g ON g.continuation_id=c.id AND g.project_id=c.project_id AND g.author_id=u.id
    LEFT JOIN public_reading_consents r ON r.project_id=g.project_id AND r.author_id=g.author_id
    WHERE c.project_id=p.id AND r.author_id IS NULL
  );
