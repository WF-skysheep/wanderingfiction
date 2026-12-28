'use strict';

// A separate, explicit publication step for the site's first original issue.
// Not a migration. Reads the approved text on stdin. Never opts existing works in.
const { randomUUID } = require('node:crypto');
const { countEffectiveChars, nowIso, MAX_CONTINUATION_LENGTH, MAX_PROJECT_NAME_LENGTH } = require('../aliyun-backend/wf-shared');

function readIssue(copy) {
  const raw = copy.replace(/\r\n?/g, '\n');
  const article = raw.match(/【正文】\s*《([^》\n]+)》｜WF 流浪小说 第一期\s*\n([\s\S]+?)\n——\s*\n([^#]+?)\n#/);
  const comment = raw.match(/【首条评论】\s*([^\n]+)/)?.[1].trim();
  if (!article || !comment || comment.length > 500) throw Error('第一期文案格式不符，请核对原稿和首评。');
  const [, name, body, call] = article;
  const opening = body.trim();
  const question = call.split('\n').find(line => line.endsWith('？'));
  if (!question || question.length > 180 || !opening || opening.length > MAX_CONTINUATION_LENGTH ||
      name.length > MAX_PROJECT_NAME_LENGTH) throw Error('请核对第一期名称、开篇与接力问句。');
  return { name, opening, question, comment };
}

function publishIssue(db, article, { preview = false, editor }) {
  const id = preview ? 'preview-xhs-01' : 'wf-xhs-01';
  const { name, opening, question, comment } = article;
  const marker = 'demo-relay-issue-01-v1';
  return db.transaction(() => {
    if (preview && db.prepare('SELECT 1 FROM schema_migrations WHERE key = ?').get(marker)) return false;
    if (db.prepare("SELECT 1 FROM audit_logs WHERE action = 'release_first_issue' AND target_id = ?").get(id)) return false;
    const author = db.prepare("SELECT id FROM users WHERE username=? AND role='admin' AND deleted_at IS NULL").get(editor);
    if (!author || preview !== (author.id === 'preview-admin')) return false;
    if (preview && !db.prepare("SELECT 1 FROM users WHERE id=? AND email_normalized='admin@example.invalid'").get(author.id)) return false;
    if (db.prepare('SELECT 1 FROM projects WHERE id = ? OR name = ? OR relay_issue = 1').get(id, name) ||
        db.prepare('SELECT 1 FROM continuations WHERE content = ?').get(opening)) return false;
    const now = nowIso();
    db.prepare("INSERT INTO projects (id,name,status,creator_id,collaboration_brief,is_pinned,relay_issue,pinned_at,created_at,updated_at) VALUES(?,?,'in_progress',?,?,1,1,?,?,?)")
      .run(id, name, author.id, question, now, now, now);
    db.prepare('INSERT INTO continuations (id,project_id,seq,author_id,content,effective_chars,created_at) VALUES(?,?,1,?,?,?,?)')
      .run(id + '-1', id, author.id, opening, countEffectiveChars(opening), now);
    db.prepare('INSERT INTO paragraph_comments (id,continuation_id,author_id,content,created_at) VALUES(?,?,?,?,?)')
      .run(id + '-comment', id + '-1', author.id, comment, now);
    db.prepare("INSERT INTO public_reading_consents (project_id,author_id,byline,agreed_at) VALUES(?,?,'WF 流浪小说',?)")
      .run(id, author.id, now);
    db.prepare('INSERT INTO public_reading_features (project_id,selected_by,selected_at) VALUES(?,?,?)')
      .run(id, author.id, now);
    if (!db.prepare('SELECT 1 FROM public_reading_stories WHERE id=? AND featured=1 AND available=1').get(id)) {
      throw Error('未能建立第一期公开开篇，已取消。');
    }
    if (preview) db.prepare('INSERT INTO schema_migrations (key,applied_at) VALUES(?,?)').run(marker, now);
    else db.prepare("INSERT INTO audit_logs (id,admin_id,action,target_type,target_id,details,created_at) VALUES(?,?,'release_first_issue','project',?,?,?)")
      .run(randomUUID(), author.id, id, JSON.stringify({ via: 'operator-cli', issue: 1, pinned: true, featured: true }), now);
    return true;
  }).immediate();
}

// Independent permission for the unchanged, already-published original.
// Refuse any different author, content, new edition, re-selection or retry
// after revocation. This operation cannot create a story or publish a line.
function retainOpening(db, article, { preview = false, editor }) {
  const id = preview ? 'preview-xhs-01' : 'wf-xhs-01';
  if (article.name !== '正好相反') return false;
  return db.transaction(() => {
    const previous = db.prepare("SELECT 1 FROM audit_logs WHERE action='retain_first_opening' AND target_id=?").get(id);
    if (previous || db.prepare('SELECT 1 FROM retained_openings WHERE project_id=?').get(id)) return false;
    const original = db.prepare(`SELECT p.creator_id AS author, r.byline, f.photo, f.selected_at
      FROM public_reading_stories s JOIN projects p ON p.id=s.id
      JOIN users u ON u.id=p.creator_id AND u.deleted_at IS NULL AND u.role='admin' AND u.username=@editor
      JOIN public_reading_consents r ON r.project_id=p.id AND r.author_id=p.creator_id
      JOIN public_reading_features f ON f.project_id=p.id AND f.selected_by=p.creator_id
      JOIN continuations c ON c.project_id=p.id AND c.seq=1 AND c.author_id=p.creator_id
      WHERE p.id=@id AND p.relay_issue=1 AND p.name=@name AND r.byline='WF 流浪小说'
        AND c.id=@id || '-1' AND c.content=@opening AND c.created_at=p.created_at
        AND r.agreed_at=p.created_at AND f.selected_at=p.created_at
        AND NOT EXISTS (SELECT 1 FROM continuations WHERE project_id=p.id AND seq<>1)`)
      .get({ editor, id, name: article.name, opening: article.opening });
    if (!original || preview !== (original.author === 'preview-admin')) return false;
    if (preview) {
      if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key='demo-relay-issue-01-v1'").get()) return false;
    } else if (!db.prepare("SELECT 1 FROM audit_logs WHERE action='release_first_issue' AND target_id=? AND admin_id=?")
      .get(id, original.author)) return false;
    const now = nowIso();
    db.prepare(`INSERT INTO retained_openings
      (project_id,continuation_id,author_id,byline,agreed_at,selected_at,photo) VALUES(?,?,?,?,?,?,?)`)
      .run(id, id + '-1', original.author, original.byline, now, original.selected_at, original.photo);
    db.prepare("INSERT INTO audit_logs (id,admin_id,action,target_type,target_id,details,created_at) VALUES(?,?,'retain_first_opening','project',?,?,?)")
      .run(randomUUID(), original.author, id, JSON.stringify({ via: preview ? 'preview' : 'operator-cli', issue: 1, seq: 1 }), now);
    return true;
  }).immediate();
}

if (require.main === module) {
  const [, , operation, dbPath, editor] = process.argv;
  if (!['--publish-first-issue', '--retain-opening'].includes(operation) || !dbPath || !editor || process.stdin.isTTY) {
    throw Error('需指定正式库、站方编辑账号和已获准发布的第一期文案。');
  }
  const article = readIssue(require('node:fs').readFileSync(0, 'utf8'));
  if (article.name !== '正好相反') throw Error('期刊标题不符，未创建。');
  const db = new (require('better-sqlite3'))(dbPath, { fileMustExist: true });
  try {
    db.pragma('foreign_keys = ON');
    if (operation === '--retain-opening') {
      if (!retainOpening(db, article, { editor })) throw Error('没有匹配到未变更的首期原刊，未增加授权。');
      console.log('已单独保留第一期开篇，原作与全文授权未改动。');
    } else {
      if (!publishIssue(db, article, { editor })) throw Error('请核对编辑身份、期号或已有作品。原作品未改动。');
      console.log('已发布《' + article.name + '》 · wf-xhs-01');
    }
  } finally { db.close(); }
}

module.exports = { readIssue, publishIssue, retainOpening };
