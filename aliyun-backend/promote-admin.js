#!/usr/bin/env node
const path = require('path');
require('dotenv').config({
  path: process.env.WF_ENV_FILE || path.join(__dirname, '.env'),
  override: false,
  quiet: true,
});
const { openDatabase, runMigrations } = require('./db');

const username = String(process.argv[2] || '').trim();
if (!username) {
  console.error('Usage: node aliyun-backend/promote-admin.js <username>');
  process.exit(1);
}

const dbPath = process.env.WF_DB_PATH || path.join(__dirname, 'data', 'wf.db');
const db = openDatabase(dbPath);
try {
  runMigrations(db);
  const user = db
    .prepare('SELECT id, username, role, deleted_at FROM users WHERE username = ?')
    .get(username);
  if (!user || user.deleted_at) {
    console.error(`[promote-admin] Active user not found: ${username}`);
    process.exit(1);
  }
  if (user.role === 'admin') {
    console.log(`[promote-admin] User "${user.username}" is already admin.`);
    process.exit(0);
  }
  db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(user.id);
  console.log(`[promote-admin] Promoted "${user.username}" (${user.id}) to admin.`);
} finally {
  db.close();
}
