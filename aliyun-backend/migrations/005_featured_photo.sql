-- A selection can be text-only. Keys refer to the curated catalogue, never a URL.
ALTER TABLE public_reading_features ADD COLUMN photo TEXT
  CHECK (photo IN ('angler', 'bench', 'cape', 'gate', 'window', 'cat'));
