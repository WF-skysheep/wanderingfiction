const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const {
  WRITING_AWARD_CATALOG,
  nowIso,
  beijingDateKey,
  beijingDateKeyFromTimestamp,
  computeWritingStreaks,
  formatWorldbookPlainText,
} = require('./wf-shared');

function registerDatabaseFunctions(db) {
  db.function('effective_char_count', { deterministic: true }, (text) =>
    text == null ? 0 : String(text).replace(/\s+/g, '').length
  );
}

function openDatabase(dbPath) {
  const absPath = path.resolve(dbPath || path.join(process.cwd(), 'aliyun-backend', 'data', 'wf.db'));
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const db = new Database(absPath);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('temp_store = MEMORY');
  db.pragma('cache_size = -8192');
  registerDatabaseFunctions(db);
  return db;
}

function ensureMigrationTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
}

function hasMigration(db, key) {
  return Boolean(db.prepare('SELECT 1 FROM schema_migrations WHERE key = ?').get(key));
}

function markMigration(db, key) {
  db.prepare('INSERT OR IGNORE INTO schema_migrations (key, applied_at) VALUES (?, ?)').run(key, nowIso());
}

function runMigrations(db) {
  registerDatabaseFunctions(db);
  const sqlPath = path.join(__dirname, 'migrations', '001_init.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  db.exec(sql);
  ensureMigrationTable(db);
  ensureCreatorCommunityTables(db);
  ensureProjectColumns(db);
  ensureContinuationHandoffColumns(db);
  ensureContinuationEffectiveCharsColumn(db);
  ensureWritingDraftTables(db);
  ensureMessageColumns(db);
  ensureProjectCollaborationTables(db);
  ensureParagraphComments(db);
  ensureProjectFeedbackColumns(db);
  ensureProjectOutlineTables(db);
  ensureContinuationOutlineColumns(db);
  ensureWritingDraftOutlineColumns(db);
  ensureWorldbookTables(db);
  ensurePacaTables(db);
  ensureLifeTables(db);
  ensureEmailAuthTables(db);
  ensurePracticeAndPerksTables(db);
  ensureOperationalIndexes(db);
  // Older published openings do not carry reliable source metadata. Keep them unknown.
  if (!db.prepare('PRAGMA table_info(continuations)').all().some(c => c.name === 'ai_assisted')) {
    db.exec('ALTER TABLE continuations ADD COLUMN ai_assisted INTEGER CHECK (ai_assisted IN (0, 1))');
  }
  db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '004_public_reading.sql'), 'utf8'));
  if (!db.prepare('PRAGMA table_info(public_reading_features)').all().some(c => c.name === 'photo')) {
    db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '005_featured_photo.sql'), 'utf8'));
  }
  db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '006_things.sql'), 'utf8'));
  if (!db.prepare('PRAGMA table_info(projects)').all().some(c => c.name === 'relay_issue')) {
    db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '007_relay_issue.sql'), 'utf8'));
  }
  db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '008_retained_opening.sql'), 'utf8'));
  db.transaction(() => {
    const key = 'reading-by-line-v1';
    if (hasMigration(db, key)) return;
    db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '009_reading_by_line.sql'), 'utf8'));
    markMigration(db, key);
  }).immediate();
  db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '010_support.sql'), 'utf8'));
  runSecureMigration(db, '011_purge_retired_projects.sql', 'purge-retired-projects-v1');
  db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '012_private_journal.sql'), 'utf8'));
  db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '013_private_studio.sql'), 'utf8'));
  db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '014_editorial_picks.sql'), 'utf8'));
  db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '015_account_moderation.sql'), 'utf8'));
  db.exec(fs.readFileSync(path.join(__dirname, 'migrations', '016_admin_dashboard.sql'), 'utf8'));
  dropRetiredTradeTables(db);
  // Retired project feedback: purge historical rows and feedback notifications.
  db.exec(`
    DELETE FROM project_feedback_supports;
    DELETE FROM project_feedback;
    DELETE FROM messages WHERE kind = 'feedback';
  `);
  backfillHistoricalWritingAwards(db);
}

function dropRetiredTradeTables(db) {
  // Restoring an older database can bring back the simulator's private tables.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name GLOB 'trade_*'").get()) return;
  runSecureMigration(db, '003_retire_trade.sql');
}

function runSecureMigration(db, filename, key) {
  if (key && hasMigration(db, key)) return;
  const sql = fs.readFileSync(path.join(__dirname, 'migrations', filename), 'utf8');
  const previous = db.pragma('secure_delete', { simple: true });
  try {
    db.pragma('secure_delete = ON');
    db.transaction(() => {
      if (key && hasMigration(db, key)) return;
      db.exec(sql);
      if (key) markMigration(db, key);
    }).immediate();
  } finally {
    db.pragma(`secure_delete = ${previous === 2 ? 'FAST' : previous}`);
  }
}

function ensureCreatorCommunityTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS creator_profiles (
      user_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      specialties TEXT NOT NULL DEFAULT '[]',
      collaboration_status TEXT NOT NULL DEFAULT 'open'
        CHECK (collaboration_status IN ('open', 'selective', 'unavailable')),
      equipped_award_key TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_creator_profiles_status
      ON creator_profiles(collaboration_status, updated_at DESC);

    CREATE TABLE IF NOT EXISTS creator_writing_awards (
      user_id TEXT NOT NULL,
      award_key TEXT NOT NULL,
      unlocked_at TEXT NOT NULL,
      unlocked_words INTEGER NOT NULL DEFAULT 0,
      unlocked_streak INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, award_key),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_creator_writing_awards_user_unlocked
      ON creator_writing_awards(user_id, unlocked_at DESC);

    CREATE TABLE IF NOT EXISTS creator_follows (
      follower_id TEXT NOT NULL,
      followed_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (follower_id, followed_id),
      FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (followed_id) REFERENCES users(id) ON DELETE CASCADE,
      CHECK (follower_id <> followed_id)
    );
    CREATE INDEX IF NOT EXISTS idx_creator_follows_followed_created
      ON creator_follows(followed_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_creator_follows_follower_created
      ON creator_follows(follower_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS project_subscriptions (
      subscriber_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (subscriber_id, project_id),
      FOREIGN KEY (subscriber_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_project_subscriptions_project_created
      ON project_subscriptions(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_project_subscriptions_subscriber_created
      ON project_subscriptions(subscriber_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS project_feedback (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      author_id TEXT,
      category TEXT NOT NULL
        CHECK (category IN ('highlight', 'question', 'inspiration', 'suggestion')),
      content TEXT NOT NULL,
      creator_response TEXT NOT NULL DEFAULT '',
      responded_by TEXT,
      responded_at TEXT,
      linked_discussion_id TEXT,
      linked_task_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (responded_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (linked_discussion_id) REFERENCES project_discussions(id) ON DELETE SET NULL,
      FOREIGN KEY (linked_task_id) REFERENCES project_tasks(id) ON DELETE SET NULL,
      CHECK (linked_discussion_id IS NULL OR linked_task_id IS NULL)
    );
    CREATE INDEX IF NOT EXISTS idx_project_feedback_project_created
      ON project_feedback(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_project_feedback_author_created
      ON project_feedback(author_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS project_feedback_supports (
      feedback_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (feedback_id, user_id),
      FOREIGN KEY (feedback_id) REFERENCES project_feedback(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_project_feedback_supports_user
      ON project_feedback_supports(user_id, created_at DESC);
  `);

  const profileCols = new Set(
    db.prepare('PRAGMA table_info(creator_profiles)').all().map((column) => column.name)
  );
  if (!profileCols.has('equipped_award_key')) {
    db.exec("ALTER TABLE creator_profiles ADD COLUMN equipped_award_key TEXT NOT NULL DEFAULT ''");
  }
}

function backfillHistoricalWritingAwards(db) {
  const MIGRATION_KEY = 'v1_backfill_historical_writing_awards';
  if (hasMigration(db, MIGRATION_KEY)) return;
  const rows = db
    .prepare(
      `SELECT c.author_id, COALESCE(c.effective_chars, effective_char_count(c.content)) AS words, c.created_at
       FROM continuations c
       JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL
       WHERE c.author_id IS NOT NULL`
    )
    .all();
  if (!rows.length) return;
  const byUser = new Map();
  for (const row of rows) {
    const words = Number(row.words || 0);
    if (!byUser.has(row.author_id)) {
      byUser.set(row.author_id, { totalWords: 0, dateKeys: [], latestAt: '' });
    }
    const bucket = byUser.get(row.author_id);
    bucket.totalWords += words;
    if (words > 0) {
      const dateKey = beijingDateKeyFromTimestamp(row.created_at);
      if (dateKey) bucket.dateKeys.push(dateKey);
    }
    if (row.created_at && row.created_at > bucket.latestAt) {
      bucket.latestAt = row.created_at;
    }
  }
  const insertAward = db.prepare(
    `INSERT OR IGNORE INTO creator_writing_awards
     (user_id, award_key, unlocked_at, unlocked_words, unlocked_streak)
     VALUES (?, ?, ?, ?, ?)`
  );
  const todayKey = beijingDateKey();
  const fallbackNow = nowIso();
  const tx = db.transaction(() => {
    for (const [userId, bucket] of byUser.entries()) {
      const { longestStreak } = computeWritingStreaks(bucket.dateKeys, todayKey);
      const unlockedAt = bucket.latestAt || fallbackNow;
      for (const award of WRITING_AWARD_CATALOG) {
        const hit =
          award.track === 'words'
            ? bucket.totalWords >= award.threshold
            : longestStreak >= award.threshold;
        if (hit) {
          insertAward.run(userId, award.key, unlockedAt, bucket.totalWords, longestStreak);
        }
      }
    }
    markMigration(db, MIGRATION_KEY);
  });
  tx.immediate();
}

function ensureProjectFeedbackColumns(db) {
  const columns = db.prepare('PRAGMA table_info(project_feedback)').all();
  const names = new Set(columns.map((column) => column.name));
  const definitions = {
    creator_response: "TEXT NOT NULL DEFAULT ''",
    responded_by: 'TEXT REFERENCES users(id) ON DELETE SET NULL',
    responded_at: 'TEXT',
    linked_discussion_id:
      'TEXT REFERENCES project_discussions(id) ON DELETE SET NULL',
    linked_task_id: 'TEXT REFERENCES project_tasks(id) ON DELETE SET NULL',
  };
  for (const [name, definition] of Object.entries(definitions)) {
    if (!names.has(name)) {
      db.exec(`ALTER TABLE project_feedback ADD COLUMN ${name} ${definition}`);
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_project_feedback_discussion
      ON project_feedback(linked_discussion_id);
    CREATE INDEX IF NOT EXISTS idx_project_feedback_task
      ON project_feedback(linked_task_id);
  `);
}

function ensureProjectColumns(db) {
  const cols = db.prepare('PRAGMA table_info(projects)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('is_pinned')) {
    db.exec('ALTER TABLE projects ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0');
  }
  if (!names.has('pinned_at')) {
    db.exec('ALTER TABLE projects ADD COLUMN pinned_at TEXT');
  }
  if (!names.has('collaboration_brief')) {
    db.exec("ALTER TABLE projects ADD COLUMN collaboration_brief TEXT NOT NULL DEFAULT ''");
  }
  if (!names.has('claimed_at')) {
    db.exec('ALTER TABLE projects ADD COLUMN claimed_at TEXT');
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_projects_active_writer
      ON projects(status, current_writer_id)
  `);
}

function ensureContinuationHandoffColumns(db) {
  const columns = db.prepare('PRAGMA table_info(continuations)').all();
  const names = new Set(columns.map((column) => column.name));
  const definitions = {
    handoff_progress: "TEXT NOT NULL DEFAULT ''",
    handoff_threads: "TEXT NOT NULL DEFAULT ''",
    handoff_suggestion: "TEXT NOT NULL DEFAULT ''",
    relay_note: "TEXT NOT NULL DEFAULT ''",
  };
  for (const [name, definition] of Object.entries(definitions)) {
    if (!names.has(name)) {
      db.exec(`ALTER TABLE continuations ADD COLUMN ${name} ${definition}`);
    }
  }
}

function ensureContinuationEffectiveCharsColumn(db) {
  const columns = db.prepare('PRAGMA table_info(continuations)').all();
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('effective_chars')) {
    db.exec('ALTER TABLE continuations ADD COLUMN effective_chars INTEGER');
  }
  // Only rows with NULL effective_chars are touched (0 work after initial backfill).
  db.prepare(
    'UPDATE continuations SET effective_chars = effective_char_count(content) WHERE effective_chars IS NULL'
  ).run();
}

function ensureContinuationOutlineColumns(db) {
  const columns = db.prepare('PRAGMA table_info(continuations)').all();
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('outline_node_id')) {
    db.exec(`
      ALTER TABLE continuations
      ADD COLUMN outline_node_id TEXT
        REFERENCES project_outline_nodes(id) ON DELETE SET NULL
    `);
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_continuations_outline_node
      ON continuations(outline_node_id, seq ASC)
  `);
}

function ensureWritingDraftTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS writing_drafts (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      draft_type TEXT NOT NULL CHECK (draft_type IN ('opening', 'continuation')),
      project_id TEXT,
      opening_mode TEXT NOT NULL DEFAULT 'manual' CHECK (opening_mode IN ('manual', 'ai')),
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      ai_requirement TEXT NOT NULL DEFAULT '',
      handoff_progress TEXT NOT NULL DEFAULT '',
      handoff_threads TEXT NOT NULL DEFAULT '',
      handoff_suggestion TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      CHECK (
        (draft_type = 'opening' AND project_id IS NULL) OR
        (draft_type = 'continuation' AND project_id IS NOT NULL)
      )
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_writing_drafts_opening_owner
      ON writing_drafts(owner_id)
      WHERE draft_type = 'opening';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_writing_drafts_continuation_owner_project
      ON writing_drafts(owner_id, project_id)
      WHERE draft_type = 'continuation';
    CREATE INDEX IF NOT EXISTS idx_writing_drafts_owner_updated
      ON writing_drafts(owner_id, updated_at DESC);
  `);
  const columns = db.prepare('PRAGMA table_info(writing_drafts)').all();
  const names = new Set(columns.map((column) => column.name));
  const definitions = {
    reading_choice: 'TEXT',
    handoff_progress: "TEXT NOT NULL DEFAULT ''",
    handoff_threads: "TEXT NOT NULL DEFAULT ''",
    handoff_suggestion: "TEXT NOT NULL DEFAULT ''",
    relay_note: "TEXT NOT NULL DEFAULT ''",
  };
  for (const [name, definition] of Object.entries(definitions)) {
    if (!names.has(name)) {
      db.exec(`ALTER TABLE writing_drafts ADD COLUMN ${name} ${definition}`);
    }
  }
}

function ensureWritingDraftOutlineColumns(db) {
  const columns = db.prepare('PRAGMA table_info(writing_drafts)').all();
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('outline_node_id')) {
    db.exec(`
      ALTER TABLE writing_drafts
      ADD COLUMN outline_node_id TEXT
        REFERENCES project_outline_nodes(id) ON DELETE SET NULL
    `);
  }
  if (!names.has('outline_complete')) {
    db.exec(`
      ALTER TABLE writing_drafts
      ADD COLUMN outline_complete INTEGER NOT NULL DEFAULT 0
        CHECK (outline_complete IN (0, 1))
    `);
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_writing_drafts_outline_node
      ON writing_drafts(outline_node_id)
  `);
}

function ensureMessageColumns(db) {
  const columns = db.prepare('PRAGMA table_info(messages)').all();
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('kind')) {
    db.exec("ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'system'");
  }
  if (!names.has('title')) {
    db.exec("ALTER TABLE messages ADD COLUMN title TEXT NOT NULL DEFAULT ''");
  }
  if (!names.has('project_id')) {
    db.exec('ALTER TABLE messages ADD COLUMN project_id TEXT');
  }
  if (!names.has('action')) {
    db.exec("ALTER TABLE messages ADD COLUMN action TEXT NOT NULL DEFAULT ''");
  }
  if (!names.has('target_id')) {
    db.exec("ALTER TABLE messages ADD COLUMN target_id TEXT NOT NULL DEFAULT ''");
  }
  if (!names.has('relay_parent_id')) db.exec('ALTER TABLE messages ADD COLUMN relay_parent_id TEXT');
  if (!names.has('relay_count')) db.exec('ALTER TABLE messages ADD COLUMN relay_count INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE INDEX IF NOT EXISTS idx_messages_pending_relay
    ON messages(project_id,user_id) WHERE is_read=0 AND relay_count>0`);
  if (!names.has('comment_id')) {
    db.exec('ALTER TABLE messages ADD COLUMN comment_id TEXT');
  }
}

function ensureProjectCollaborationTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_discussions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      author_id TEXT,
      category TEXT NOT NULL CHECK (category IN ('idea', 'plot', 'character', 'continuity', 'world')),
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_discussions_project_created
      ON project_discussions(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_project_discussions_author
      ON project_discussions(author_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS project_discussion_supports (
      discussion_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (discussion_id, user_id),
      FOREIGN KEY (discussion_id) REFERENCES project_discussions(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_project_discussion_supports_user
      ON project_discussion_supports(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS project_discussion_replies (
      id TEXT PRIMARY KEY,
      discussion_id TEXT NOT NULL,
      author_id TEXT,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (discussion_id) REFERENCES project_discussions(id) ON DELETE CASCADE,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_discussion_replies_discussion_created
      ON project_discussion_replies(discussion_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_project_discussion_replies_author
      ON project_discussion_replies(author_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS project_discussion_consensus (
      discussion_id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'adopted', 'closed')),
      outcome TEXT NOT NULL DEFAULT '',
      resolved_by TEXT,
      linked_task_id TEXT,
      resolved_at TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (discussion_id) REFERENCES project_discussions(id) ON DELETE CASCADE,
      FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (linked_task_id) REFERENCES project_tasks(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_discussion_consensus_status
      ON project_discussion_consensus(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_project_discussion_consensus_task
      ON project_discussion_consensus(linked_task_id);

    CREATE TABLE IF NOT EXISTS continuation_reviews (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      continuation_id TEXT NOT NULL,
      author_id TEXT,
      category TEXT NOT NULL
        CHECK (category IN ('continuity', 'character', 'plot', 'world', 'style', 'highlight')),
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
      resolved_by TEXT,
      resolved_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (continuation_id) REFERENCES continuations(id) ON DELETE CASCADE,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_continuation_reviews_project_status
      ON continuation_reviews(project_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_continuation_reviews_continuation
      ON continuation_reviews(continuation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_continuation_reviews_author
      ON continuation_reviews(author_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS continuation_revisions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      continuation_id TEXT NOT NULL,
      editor_id TEXT,
      before_content TEXT NOT NULL,
      after_content TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (continuation_id) REFERENCES continuations(id) ON DELETE CASCADE,
      FOREIGN KEY (editor_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_continuation_revisions_continuation_created
      ON continuation_revisions(continuation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_continuation_revisions_project_created
      ON continuation_revisions(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_continuation_revisions_editor
      ON continuation_revisions(editor_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS continuation_revision_reviews (
      revision_id TEXT NOT NULL,
      review_id TEXT NOT NULL,
      linked_at TEXT NOT NULL,
      PRIMARY KEY (revision_id, review_id),
      FOREIGN KEY (revision_id) REFERENCES continuation_revisions(id) ON DELETE CASCADE,
      FOREIGN KEY (review_id) REFERENCES continuation_reviews(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_continuation_revision_reviews_review
      ON continuation_revision_reviews(review_id, revision_id);

    CREATE TABLE IF NOT EXISTS project_recruitment (
      project_id TEXT PRIMARY KEY,
      is_open INTEGER NOT NULL DEFAULT 0 CHECK (is_open IN (0, 1)),
      pitch TEXT NOT NULL DEFAULT '',
      roles TEXT NOT NULL DEFAULT '[]',
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_recruitment_open
      ON project_recruitment(is_open, updated_at DESC);

    CREATE TABLE IF NOT EXISTS project_team_members (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT '协作者',
      added_by TEXT,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (project_id, user_id),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (added_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_team_members_user
      ON project_team_members(user_id, joined_at DESC);

    CREATE TABLE IF NOT EXISTS project_tasks (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo'
        CHECK (status IN ('todo', 'in_progress', 'done')),
      assignee_id TEXT,
      due_date TEXT,
      created_by TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_tasks_project_status
      ON project_tasks(project_id, status, due_date, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_project_tasks_assignee_status
      ON project_tasks(assignee_id, status, due_date, updated_at DESC);

    CREATE TABLE IF NOT EXISTS project_collaboration_requests (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      requester_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      request_type TEXT NOT NULL CHECK (request_type IN ('application', 'invitation')),
      role TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'declined', 'withdrawn')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      responded_by TEXT,
      responded_at TEXT,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (responded_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_project_collaboration_requests_pending
      ON project_collaboration_requests(project_id, requester_id, recipient_id, request_type)
      WHERE status = 'pending';
    CREATE INDEX IF NOT EXISTS idx_project_collaboration_requests_recipient
      ON project_collaboration_requests(recipient_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_project_collaboration_requests_requester
      ON project_collaboration_requests(requester_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_project_collaboration_requests_project
      ON project_collaboration_requests(project_id, status, created_at DESC);
  `);
}

// Legacy reviews remain live roots, including their IDs, status and revision links.
// Separate parent FKs keep new comments out of the legacy review workflow and quota.
function ensureParagraphComments(db) {
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_review_paragraph_id
      ON continuation_reviews(continuation_id, id);
    CREATE TABLE IF NOT EXISTS paragraph_comments (
      id TEXT PRIMARY KEY NOT NULL,
      continuation_id TEXT NOT NULL REFERENCES continuations(id) ON DELETE CASCADE,
      author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      parent_comment_id TEXT,
      parent_review_id TEXT,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (continuation_id, id),
      CHECK (parent_comment_id IS NULL OR parent_review_id IS NULL),
      CHECK (parent_comment_id IS NULL OR parent_comment_id <> id),
      FOREIGN KEY (continuation_id, parent_comment_id) REFERENCES paragraph_comments(continuation_id, id),
      FOREIGN KEY (continuation_id, parent_review_id) REFERENCES continuation_reviews(continuation_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_paragraph_comments_created ON paragraph_comments(continuation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_paragraph_comments_review_parent ON paragraph_comments(continuation_id, parent_review_id);
    CREATE INDEX IF NOT EXISTS idx_paragraph_comments_comment_parent ON paragraph_comments(continuation_id, parent_comment_id);
  `);
}

function ensureProjectOutlineTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_outline_nodes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'planned'
        CHECK (status IN ('planned', 'writing', 'drafted')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      linked_task_id TEXT,
      linked_discussion_id TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (linked_task_id) REFERENCES project_tasks(id) ON DELETE SET NULL,
      FOREIGN KEY (linked_discussion_id) REFERENCES project_discussions(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_outline_nodes_project_order
      ON project_outline_nodes(project_id, sort_order ASC, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_project_outline_nodes_project_status
      ON project_outline_nodes(project_id, status, sort_order ASC);
    CREATE INDEX IF NOT EXISTS idx_project_outline_nodes_task
      ON project_outline_nodes(linked_task_id);
    CREATE INDEX IF NOT EXISTS idx_project_outline_nodes_discussion
      ON project_outline_nodes(linked_discussion_id);
  `);
}

function ensureWorldbookTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS worldbooks (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      title TEXT NOT NULL,
      genre TEXT NOT NULL DEFAULT '',
      tone TEXT NOT NULL DEFAULT '',
      premise TEXT NOT NULL DEFAULT '',
      core_conflict TEXT NOT NULL DEFAULT '',
      world_rules TEXT NOT NULL DEFAULT '',
      linked_project_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (linked_project_id) REFERENCES projects(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_worldbooks_owner_updated
      ON worldbooks(owner_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_worldbooks_linked_project
      ON worldbooks(linked_project_id);

    CREATE TABLE IF NOT EXISTS worldbook_entries (
      id TEXT PRIMARY KEY,
      worldbook_id TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('character', 'location', 'faction', 'timeline', 'rule')),
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      keywords TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (worldbook_id) REFERENCES worldbooks(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_worldbook_entries_book_category
      ON worldbook_entries(worldbook_id, category, sort_order, created_at);

    CREATE TABLE IF NOT EXISTS worldbook_relations (
      id TEXT PRIMARY KEY,
      worldbook_id TEXT NOT NULL,
      source_entry_id TEXT NOT NULL,
      target_entry_id TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (worldbook_id) REFERENCES worldbooks(id) ON DELETE CASCADE,
      FOREIGN KEY (source_entry_id) REFERENCES worldbook_entries(id) ON DELETE CASCADE,
      FOREIGN KEY (target_entry_id) REFERENCES worldbook_entries(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_worldbook_relations_book
      ON worldbook_relations(worldbook_id, created_at);

    CREATE TABLE IF NOT EXISTS worldbook_revisions (
      id TEXT PRIMARY KEY,
      worldbook_id TEXT NOT NULL,
      target_type TEXT NOT NULL CHECK (target_type IN ('overview', 'entry', 'relation', 'binding')),
      target_id TEXT,
      target_title TEXT NOT NULL DEFAULT '',
      editor_id TEXT,
      action TEXT NOT NULL CHECK (action IN ('update', 'accept_proposal', 'attach_project')),
      before_json TEXT NOT NULL,
      after_json TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (worldbook_id) REFERENCES worldbooks(id) ON DELETE CASCADE,
      FOREIGN KEY (editor_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wb_revisions_book_created
      ON worldbook_revisions(worldbook_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS worldbook_proposals (
      id TEXT PRIMARY KEY,
      worldbook_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      proposer_id TEXT,
      proposal_type TEXT NOT NULL CHECK (proposal_type IN ('new_entry', 'append_entry')),
      target_entry_id TEXT,
      category TEXT NOT NULL CHECK (category IN ('character', 'location', 'faction', 'timeline', 'rule')),
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      keywords TEXT NOT NULL DEFAULT '[]',
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn')),
      reviewer_id TEXT,
      review_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT,
      FOREIGN KEY (worldbook_id) REFERENCES worldbooks(id) ON DELETE CASCADE,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (proposer_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (target_entry_id) REFERENCES worldbook_entries(id) ON DELETE SET NULL,
      FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wb_proposals_book_status
      ON worldbook_proposals(worldbook_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_wb_proposals_project
      ON worldbook_proposals(project_id, created_at DESC);
  `);

  const projectCols = db.prepare('PRAGMA table_info(projects)').all();
  const projectColNames = new Set(projectCols.map((c) => c.name));
  if (!projectColNames.has('completed_at')) {
    db.exec('ALTER TABLE projects ADD COLUMN completed_at TEXT');
  }
  if (!projectColNames.has('worldbook_id')) {
    db.exec('ALTER TABLE projects ADD COLUMN worldbook_id TEXT REFERENCES worldbooks(id) ON DELETE SET NULL');
  }
  if (!projectColNames.has('worldbook_linked_at')) {
    db.exec('ALTER TABLE projects ADD COLUMN worldbook_linked_at TEXT');
  }
  if (!projectColNames.has('legacy_worldbook_title')) {
    db.exec("ALTER TABLE projects ADD COLUMN legacy_worldbook_title TEXT NOT NULL DEFAULT ''");
  }
  if (!projectColNames.has('legacy_worldbook_note')) {
    db.exec("ALTER TABLE projects ADD COLUMN legacy_worldbook_note TEXT NOT NULL DEFAULT ''");
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_projects_worldbook
      ON projects(worldbook_id);
  `);

  // Backfill legacy worldbooks.linked_project_id -> projects.worldbook_id (idempotent).
  db.exec(`
    UPDATE projects
    SET worldbook_id = (
      SELECT w.id
      FROM worldbooks w
      WHERE w.linked_project_id = projects.id
      ORDER BY w.updated_at DESC, w.rowid DESC
      LIMIT 1
    ),
    worldbook_linked_at = COALESCE(worldbook_linked_at, updated_at)
    WHERE worldbook_id IS NULL
      AND EXISTS (SELECT 1 FROM worldbooks w WHERE w.linked_project_id = projects.id);
  `);

  backfillLegacyWorldbookNotes(db);
}

function backfillLegacyWorldbookNotes(db) {
  const linkedRows = db
    .prepare(
      `SELECT p.id AS project_id, w.id AS worldbook_id, w.title, w.genre, w.tone,
              w.premise, w.core_conflict, w.world_rules
       FROM projects p
       JOIN worldbooks w ON w.id = p.worldbook_id
       WHERE p.worldbook_id IS NOT NULL
         AND COALESCE(p.legacy_worldbook_note, '') = ''`
    )
    .all();
  if (!linkedRows.length) return;

  const entriesStmt = db.prepare(
    `SELECT id, category, title, content, keywords, sort_order, created_at, updated_at
     FROM worldbook_entries
     WHERE worldbook_id = ?
     ORDER BY CASE category
       WHEN 'character' THEN 1
       WHEN 'location' THEN 2
       WHEN 'faction' THEN 3
       WHEN 'timeline' THEN 4
       WHEN 'rule' THEN 5
       ELSE 6 END,
       sort_order ASC, created_at ASC`
  );
  const relationsStmt = db.prepare(
    `SELECT r.id, r.label, r.description, s.title AS source_title, t.title AS target_title
     FROM worldbook_relations r
     JOIN worldbook_entries s ON s.id = r.source_entry_id
     JOIN worldbook_entries t ON t.id = r.target_entry_id
     WHERE r.worldbook_id = ?
     ORDER BY r.created_at ASC`
  );
  const updateProjectStmt = db.prepare(
    `UPDATE projects
     SET legacy_worldbook_title = ?, legacy_worldbook_note = ?
     WHERE id = ? AND COALESCE(legacy_worldbook_note, '') = ''`
  );

  const cache = new Map();
  const tx = db.transaction(() => {
    for (const row of linkedRows) {
      let formatted = cache.get(row.worldbook_id);
      if (!formatted) {
        const entries = entriesStmt.all(row.worldbook_id);
        const relations = relationsStmt.all(row.worldbook_id);
        formatted = {
          title: String(row.title || '').trim(),
          note: formatWorldbookPlainText(row, entries, relations),
        };
        cache.set(row.worldbook_id, formatted);
      }
      if (formatted.note) {
        updateProjectStmt.run(formatted.title, formatted.note, row.project_id);
      }
    }
  });
  tx.immediate();
}

function ensurePacaTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS paca_days (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      plan_date TEXT NOT NULL,
      reward_60 TEXT NOT NULL DEFAULT '',
      reward_80 TEXT NOT NULL DEFAULT '',
      reward_100 TEXT NOT NULL DEFAULT '',
      claimed_60_at TEXT,
      claimed_80_at TEXT,
      claimed_100_at TEXT,
      daily_report TEXT,
      report_generated_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(owner_id, plan_date)
    );
    CREATE INDEX IF NOT EXISTS idx_paca_days_owner_date
      ON paca_days(owner_id, plan_date DESC);

    CREATE TABLE IF NOT EXISTS paca_tasks (
      id TEXT PRIMARY KEY,
      day_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      planned_score INTEGER NOT NULL CHECK (planned_score BETWEEN 1 AND 100),
      actual_score INTEGER CHECK (actual_score IS NULL OR actual_score BETWEEN 0 AND 100),
      completed_at TEXT,
      evaluation TEXT NOT NULL DEFAULT '',
      reflection TEXT NOT NULL DEFAULT '',
      improvement TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (day_id) REFERENCES paca_days(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_paca_tasks_day_order
      ON paca_tasks(day_id, sort_order, created_at);

    CREATE TABLE IF NOT EXISTS project_task_paca_links (
      project_task_id TEXT NOT NULL,
      paca_task_id TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      plan_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (project_task_id, user_id),
      FOREIGN KEY (project_task_id) REFERENCES project_tasks(id) ON DELETE CASCADE,
      FOREIGN KEY (paca_task_id) REFERENCES paca_tasks(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_project_task_paca_links_user_date
      ON project_task_paca_links(user_id, plan_date DESC);

    CREATE TABLE IF NOT EXISTS paca_action_sessions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES paca_tasks(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_paca_sessions_task_started
      ON paca_action_sessions(task_id, started_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_paca_sessions_one_active_task
      ON paca_action_sessions(task_id) WHERE ended_at IS NULL;
  `);
}

function ensureLifeTables(db) {
  // 人生进度条：独立 SQL 文件，幂等建表，重复执行安全。
  const sqlPath = path.join(__dirname, 'migrations', '002_life.sql');
  db.exec(fs.readFileSync(sqlPath, 'utf8'));
  const nodeColumns = db.prepare('PRAGMA table_info(life_nodes)').all().map((row) => row.name);
  if (!nodeColumns.includes('is_ongoing')) {
    db.exec('ALTER TABLE life_nodes ADD COLUMN is_ongoing INTEGER NOT NULL DEFAULT 0');
  }
  if (!nodeColumns.includes('routine_until')) {
    db.exec('ALTER TABLE life_nodes ADD COLUMN routine_until TEXT');
  }
  const columns = db.prepare('PRAGMA table_info(life_redemptions)').all().map((row) => row.name);
  if (!columns.includes('request_key')) {
    db.exec('ALTER TABLE life_redemptions ADD COLUMN request_key TEXT');
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_life_redemptions_owner_request_key
      ON life_redemptions(owner_id, request_key)
      WHERE request_key IS NOT NULL;
  `);
}

// 邮箱唯一认证：users 补充邮箱列（存量老用户保持 NULL），并建立验证码 / 图形码 / IP 注册记录表。
function ensureEmailAuthTables(db) {
  const columns = db.prepare('PRAGMA table_info(users)').all().map((row) => row.name);
  if (!columns.includes('email')) db.exec('ALTER TABLE users ADD COLUMN email TEXT');
  if (!columns.includes('email_normalized')) db.exec('ALTER TABLE users ADD COLUMN email_normalized TEXT');
  if (!columns.includes('email_verified_at')) db.exec('ALTER TABLE users ADD COLUMN email_verified_at TEXT');
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_normalized
      ON users(email_normalized) WHERE email_normalized IS NOT NULL;

    CREATE TABLE IF NOT EXISTS email_verification_codes (
      id TEXT PRIMARY KEY,
      email_normalized TEXT NOT NULL,
      email_raw TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('register', 'reset_password', 'bind_email')),
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      ip_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_email_codes_email_purpose_created
      ON email_verification_codes(email_normalized, purpose, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_email_codes_ip_created
      ON email_verification_codes(ip_hash, created_at DESC);

    CREATE TABLE IF NOT EXISTS auth_captchas (
      id TEXT PRIMARY KEY,
      answer_hash TEXT NOT NULL,
      ip_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      consumed_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_auth_captchas_expires
      ON auth_captchas(expires_at);

    CREATE TABLE IF NOT EXISTS auth_registration_ips (
      id TEXT PRIMARY KEY,
      ip_hash TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_auth_registration_ips_ip_created
      ON auth_registration_ips(ip_hash, created_at DESC);
  `);
}

// 练笔工坊与墨滴权益体系：9 张新表 + creator_profiles 三列，全部幂等，重复执行安全。
function ensurePracticeAndPerksTables(db) {
  const profileColumns = new Set(
    db.prepare('PRAGMA table_info(creator_profiles)').all().map((row) => row.name)
  );
  const profileAdditions = {
    equipped_practice_title_key: "TEXT NOT NULL DEFAULT ''",
    equipped_namecard_key: "TEXT NOT NULL DEFAULT ''",
    active_theme_key: "TEXT NOT NULL DEFAULT ''",
  };
  for (const [name, definition] of Object.entries(profileAdditions)) {
    if (!profileColumns.has(name)) {
      db.exec(`ALTER TABLE creator_profiles ADD COLUMN ${name} ${definition}`);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS practice_prompts (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL CHECK (source IN ('daily', 'custom')),
      date_key TEXT NOT NULL DEFAULT '',
      slot INTEGER NOT NULL DEFAULT 0,
      owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      genre TEXT NOT NULL DEFAULT 'any',
      skill TEXT NOT NULL DEFAULT 'general',
      difficulty TEXT NOT NULL CHECK (difficulty IN ('beginner', 'intermediate', 'challenge')),
      inspiration TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      passage TEXT NOT NULL DEFAULT '',
      focus_tip TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_practice_prompts_daily_slot
      ON practice_prompts(date_key, slot) WHERE source = 'daily';
    CREATE INDEX IF NOT EXISTS idx_practice_prompts_owner
      ON practice_prompts(owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS practice_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      prompt_id TEXT NOT NULL REFERENCES practice_prompts(id) ON DELETE CASCADE,
      draft_content TEXT NOT NULL DEFAULT '',
      attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 3),
      best_score INTEGER,
      total_ink_awarded INTEGER NOT NULL DEFAULT 0,
      latest_score INTEGER,
      latest_grade TEXT NOT NULL DEFAULT '',
      transferred_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, prompt_id)
    );
    CREATE INDEX IF NOT EXISTS idx_practice_sessions_user_updated
      ON practice_sessions(user_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS practice_attempts (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES practice_sessions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      prompt_id TEXT NOT NULL REFERENCES practice_prompts(id) ON DELETE CASCADE,
      attempt_no INTEGER NOT NULL CHECK (attempt_no BETWEEN 1 AND 3),
      content TEXT NOT NULL,
      effective_chars INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL,
      grade TEXT NOT NULL,
      dim_coherence INTEGER NOT NULL DEFAULT 0,
      dim_focus INTEGER NOT NULL DEFAULT 0,
      dim_imagery INTEGER NOT NULL DEFAULT 0,
      dim_emotion INTEGER NOT NULL DEFAULT 0,
      dim_pacing INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      highlights_json TEXT NOT NULL DEFAULT '[]',
      suggestions_json TEXT NOT NULL DEFAULT '[]',
      rewrites_json TEXT NOT NULL DEFAULT '[]',
      progress_note TEXT NOT NULL DEFAULT '',
      earned_ink INTEGER NOT NULL DEFAULT 0,
      target_ink INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(session_id, attempt_no)
    );
    CREATE INDEX IF NOT EXISTS idx_practice_attempts_user_created
      ON practice_attempts(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS practice_ai_usage (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date_key TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('grade', 'custom_prompt')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_practice_ai_usage_user_date
      ON practice_ai_usage(user_id, date_key, action);

    CREATE TABLE IF NOT EXISTS ink_accounts (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
      total_earned INTEGER NOT NULL DEFAULT 0,
      total_spent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ink_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('practice_reward', 'perk_purchase', 'project_boost', 'gift_sent', 'gift_received', 'admin_adjust')),
      ref_type TEXT NOT NULL DEFAULT '',
      ref_id TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ink_ledger_user_created
      ON ink_ledger(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS user_unlocked_perks (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      perk_key TEXT NOT NULL,
      perk_type TEXT NOT NULL CHECK (perk_type IN ('theme', 'title', 'namecard')),
      cost_ink INTEGER NOT NULL DEFAULT 0,
      unlocked_at TEXT NOT NULL,
      PRIMARY KEY (user_id, perk_key)
    );

    CREATE TABLE IF NOT EXISTS project_boosts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      booster_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tier_key TEXT NOT NULL CHECK (tier_key IN ('boost_24h', 'boost_72h')),
      cost_ink INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_project_boosts_project_expires
      ON project_boosts(project_id, expires_at DESC);
    CREATE INDEX IF NOT EXISTS idx_project_boosts_expires
      ON project_boosts(expires_at DESC);

    CREATE TABLE IF NOT EXISTS continuation_gifts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      continuation_id TEXT NOT NULL REFERENCES continuations(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      gift_key TEXT NOT NULL,
      cost_ink INTEGER NOT NULL DEFAULT 0,
      author_return_ink INTEGER NOT NULL DEFAULT 0,
      message TEXT NOT NULL DEFAULT '',
      date_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      CHECK (sender_id <> recipient_id)
    );
    CREATE INDEX IF NOT EXISTS idx_continuation_gifts_cont
      ON continuation_gifts(continuation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_continuation_gifts_recipient
      ON continuation_gifts(recipient_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_continuation_gifts_daily_pair
      ON continuation_gifts(sender_id, recipient_id, date_key);
  `);
}

function ensureOperationalIndexes(db) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_projects_list_order
      ON projects(is_pinned DESC, pinned_at ASC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_projects_current_writer
      ON projects(current_writer_id);
    CREATE INDEX IF NOT EXISTS idx_projects_creator_created
      ON projects(creator_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_continuations_author_created
      ON continuations(author_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_continuations_project_author
      ON continuations(project_id, author_id);
    CREATE INDEX IF NOT EXISTS idx_messages_unread_user
      ON messages(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_messages_user_unread_created
      ON messages(user_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_messages_project_created
      ON messages(project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_messages_from_admin
      ON messages(from_admin_id);
    CREATE INDEX IF NOT EXISTS idx_messages_kind
      ON messages(kind);
    CREATE INDEX IF NOT EXISTS idx_paragraph_comments_author
      ON paragraph_comments(author_id);
    CREATE INDEX IF NOT EXISTS idx_worldbooks_updated_id
      ON worldbooks(updated_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_worldbook_relations_source
      ON worldbook_relations(source_entry_id);
    CREATE INDEX IF NOT EXISTS idx_worldbook_relations_target
      ON worldbook_relations(target_entry_id);
    CREATE INDEX IF NOT EXISTS idx_wb_proposals_book_proposer_status
      ON worldbook_proposals(worldbook_id, proposer_id, status);
  `);
}

module.exports = {
  openDatabase,
  runMigrations,
};
