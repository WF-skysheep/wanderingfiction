#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

require('dotenv').config({
  path: process.env.WF_ENV_FILE || path.join(__dirname, '.env'),
  override: false,
  quiet: true,
});

const DB_PATH = path.resolve(
  process.env.WF_DB_PATH || path.join(__dirname, 'data', 'wf.db')
);
const BACKUP_DIR = path.resolve(
  process.env.WF_BACKUP_DIR || path.join(__dirname, '..', 'backups', 'auto')
);
const KEEP_COUNT = Math.max(1, Number(process.env.WF_BACKUP_KEEP_COUNT || 14));

function timestampTag(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

async function main() {
  if (!fs.existsSync(DB_PATH)) {
    throw new Error(`Database file not found: ${DB_PATH}`);
  }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const destFile = path.join(BACKUP_DIR, `wf-${timestampTag()}.db`);
  const db = new Database(DB_PATH, { readonly: true, fileMustExist: true, timeout: 5000 });
  try {
    await db.backup(destFile);
  } catch (err) {
    try {
      if (fs.existsSync(destFile)) fs.unlinkSync(destFile);
    } catch { /* ignore cleanup error */ }
    throw err;
  } finally {
    db.close();
  }

  const verifyDb = new Database(destFile, { readonly: true, fileMustExist: true });
  try {
    const check = verifyDb.pragma('quick_check', { simple: true });
    if (check !== 'ok') {
      throw new Error(`Backup quick_check failed: ${check}`);
    }
  } catch (err) {
    try {
      if (fs.existsSync(destFile)) fs.unlinkSync(destFile);
    } catch { /* ignore cleanup error */ }
    throw err;
  } finally {
    verifyDb.close();
  }
  fs.chmodSync(destFile, 0o600);

  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((name) => /^wf-\d{8}-\d{6}\.db$/.test(name))
    .sort();
  while (files.length > KEEP_COUNT) {
    const old = files.shift();
    try {
      fs.unlinkSync(path.join(BACKUP_DIR, old));
    } catch (err) {
      console.error(`[backup-db] failed to remove old backup ${old}:`, err.message);
    }
  }

  const stat = fs.statSync(destFile);
  console.log(`[backup-db] ok: ${destFile} (${stat.size} bytes), retained ${files.length} backup(s)`);
}

main().catch((err) => {
  console.error('[backup-db] error:', err);
  process.exit(1);
});
