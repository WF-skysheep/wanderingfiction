'use strict';

// Fictional contributions for the local preview only. No personal photo is
// copied into the collection. Never replace a withdrawn or deleted item.
module.exports = function seedThings(db, roles) {
  const key = 'preview-things-v1';
  if (db.prepare('SELECT 1 FROM schema_migrations WHERE key = ?').get(key)) return;
  const samples = [
    ['ticket', '最后一班轮渡的票根', '那天过江只花了八分钟。回来时桥已经通车了。', 'writer'],
    ['line', '“你下次来，直接推门。”', '', 'partner'],
    ['key', '一把不知道开哪扇门的钥匙', '搬了四次家，每次整理钥匙，都会给它留一个位置。', 'admin'],
    ['receipt', '洗衣店的取衣单', '背面写着我第一次租房的地址。', 'partner'],
    ['stone', '海边捡来的一块石头', '', 'writer'],
    ['word', '“明天记得来拿你的伞。”', '我们那儿已经旱了两个夏天。', 'admin'],
  ];
  db.transaction(() => {
    const insert = db.prepare(`INSERT INTO things (id,owner_id,label,story,byline,published,sample,updated_at)
      SELECT ?,id,?,?,?,1,1,? FROM users WHERE id=? AND deleted_at IS NULL`);
    samples.forEach(([id, label, story, role], n) => {
      insert.run('demo-' + id, label, story, roles[role].name,
        new Date(Date.now() - (2 * n + 1) * 86400000).toISOString(), roles[role].id);
    });
    db.prepare('INSERT INTO schema_migrations (key, applied_at) VALUES (?, ?)').run(key, new Date().toISOString());
  }).immediate();
};
