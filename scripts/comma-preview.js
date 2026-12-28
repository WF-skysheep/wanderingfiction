#!/usr/bin/env node
'use strict';

// node scripts/comma-preview.js [port]
// This process never loads server.js, dotenv, the live database or live providers.
const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const { randomUUID } = require('node:crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const { DEFAULT_ALLOWED_EMAIL_DOMAINS, EMAIL_CODE_TTL_MS } = require('../aliyun-backend/email-auth');
const { createAIProvider } = require('../aliyun-backend/ai-provider');
const { createApp } = require('../aliyun-backend/wf-app');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { nowIso, plusDays } = require('../aliyun-backend/wf-shared');
const { seed, roles, sampleStoryIds } = require('./comma-preview/seed');
const { previewPage, missingDownload } = require('./comma-preview/tools');

const port = Number(process.argv[2] ?? 48725);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('请指定 1024 到 65535 之间的本机端口');
}
const host = '127.0.0.1:' + port;
const origin = 'http://' + host;
const siteRoot = path.resolve(__dirname, '..');
const dataRoot = path.join(siteRoot, 'work', 'comma-preview');
fs.mkdirSync(dataRoot, { recursive: true });
const db = openDatabase(path.join(dataRoot, 'preview-' + port + '.db'));
runMigrations(db);
seed(db);
require('./comma-preview/seed-things')(db, roles);
const issueFile = path.join(dataRoot, 'issue-01.txt');
if (fs.existsSync(issueFile) && fs.realpathSync(issueFile) === issueFile) {
  const { readIssue, publishIssue, retainOpening } = require('./first-issue');
  const article = readIssue(fs.readFileSync(issueFile, 'utf8'));
  const publisher = { preview: true, editor: roles.admin.name };
  publishIssue(db, article, publisher);
  retainOpening(db, article, publisher);
}

Object.assign(process.env, {
  NODE_ENV: 'development',
  AUTH_SECRET: randomUUID(),
  WF_COOKIE_DOMAIN: '',
  WF_COOKIE_SAMESITE: 'strict',
  WF_COOKIE_SECURE: 'false',
  WF_ALLOWED_EMAIL_DOMAINS: [...DEFAULT_ALLOWED_EMAIL_DOMAINS, 'example.invalid'].join(','),
});
const mock = createAIProvider({ WF_AI_PROVIDER: 'mock' });
const aiProvider = {
  ...mock,
  name: 'mock',
  async gradePracticeSubmission(input) {
    const result = await mock.gradePracticeSubmission(input);
    return { ...result, summary: '【本地模拟批改】' + result.summary };
  },
  async answerSiteAssistantWithMeta(input) {
    const result = await mock.answerSiteAssistantWithMeta(input);
    return { ...result, answer: '【本地演示】' + result.answer };
  },
};

// Only the browser requesting the code can see it, for the lifetime of the code.
const browserContext = new AsyncLocalStorage();
const outbox = new Map();
const emailProvider = {
  configured: true,
  async sendVerificationEmail({ code }) {
    const browser = browserContext.getStore();
    if (!browser) throw new Error('请在本机窗口重新打开体验版');
    outbox.set(browser, code);
    setTimeout(() => {
      if (outbox.get(browser) === code) outbox.delete(browser);
    }, EMAIL_CODE_TTL_MS).unref();
  },
};
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'",
    'Referrer-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-DNS-Prefetch-Control': 'off',
  });
  if (req.get('host') !== host || (req.get('origin') && req.get('origin') !== origin)) {
    return res.sendStatus(403);
  }
  next();
});

// Cookie scope ignores the port. Reserve separate, per-port names for this server.
// Both login and clearCookie on the existing auth router use res.cookie.
const sidCookie = 'wf_comma_' + port + '_sid';
const browserCookie = 'wf_comma_' + port + '_browser';
const localCookie = { httpOnly: true, sameSite: 'strict', path: '/' };
const getUser = db.prepare('SELECT id FROM users WHERE id = ? AND deleted_at IS NULL');
const deleteSession = db.prepare('DELETE FROM sessions WHERE id = ?');
const insertSession = db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)');
function switchRole(req, res, role) {
  const user = role === 'guest' ? null : getUser.get(roles[role].id);
  if (!user && role !== 'guest') return false;
  if (req.cookies.wf_sid) deleteSession.run(req.cookies.wf_sid);
  if (user) {
    const sid = randomUUID();
    insertSession.run(sid, user.id, nowIso(), plusDays(7));
    res.cookie('wf_sid', sid, { ...localCookie, maxAge: 7 * 86400000 });
  } else {
    res.clearCookie('wf_sid', localCookie);
  }
  return true;
}

const pages = new Set(['/index.html', '/study.html', '/home.html', '/shelf.html', '/help.html', '/things.html', '/studio.html', '/wf.html', '/practice.html', '/life.html', '/paca.html', '/worldbook.html']);
const previewPath = url => /^\/1\/?$/.test(url) ? '/shelf.html' : url;
app.use(cookieParser(), (req, res, next) => {
  const previous = req.cookies[browserCookie];
  const browser = previous || randomUUID();
  req.cookies = { wf_sid: req.cookies[sidCookie] };
  const cookie = res.cookie.bind(res);
  res.cookie = (key, ...args) => cookie(key === 'wf_sid' ? sidCookie : key, ...args);
  if (!previous && ((pages.has(previewPath(req.path)) && req.path !== '/index.html') || req.path === '/__preview' || req.path === '/wf/api/auth/email/send-code')) {
    res.cookie(browserCookie, browser, { ...localCookie, maxAge: 30 * 86400000 });
    // A first visit is a real guest session. Switch to a sample author only by choice.
  }
  browserContext.run(browser, next);
});

app.get('/__preview', (req, res) => {
  const active = db.prepare('SELECT user_id FROM sessions WHERE id = ? AND expires_at > ?')
    .get(req.cookies.wf_sid || '', nowIso());
  res.send(previewPage(roles, active?.user_id, outbox.get(browserContext.getStore())));
});
app.post('/__preview', express.urlencoded({ extended: false, limit: '1kb' }), (req, res) => {
  if (req.get('origin') !== origin) return res.sendStatus(403);
  const role = req.body.role;
  if (typeof role !== 'string' || (role !== 'guest' && !Object.hasOwn(roles, role))) return res.sendStatus(400);
  if (!switchRole(req, res, role)) return res.status(410).send('这个本机账号已经删除，请返回选择其他账号。');
  res.redirect(303, '/home.html');
});
app.get('/downloads/WanderingFiction-latest.apk', (_req, res) => {
  const file = path.join(dataRoot, 'WanderingFiction-latest.apk');
  if (!fs.existsSync(file)) return res.status(404).send(missingDownload);
  res.download(file, { cacheControl: false });
});

// Serve only selected images. Never mount a directory containing
// local databases, camera originals, outtakes or other preview material.
for (const photo of ['angler.webp', 'bench.webp', 'cape.webp', 'gate.webp', 'window.webp', 'cat.webp',
  'issue-01-door.webp', 'issue-01-key.webp']) {
  app.get('/photos/' + photo, (_, res) => {
    const file = path.join(dataRoot, 'photos', photo);
    if (!fs.existsSync(file) || fs.realpathSync(file) !== file) return res.sendStatus(404);
    res.sendFile(file, { cacheControl: false });
  });
}
// Do not expose scripts/, work/, backend files, .git, backups or other project folders.
const staticAssets = new Set([
  'journey', 'home', 'hub', 'edition', 'help', 'things', 'studio', 'site-focus', 'wf', 'practice', 'life', 'worldbook', 'scroll-hint', 'site-assistant',
  'comma-shell', 'comma-novel', 'comma-daily',
].flatMap(name => ['/' + name + '.js', '/' + name + '.css']).concat([
  '/site-account.js', '/site-config.js', '/site-photos.js', '/site-gifts.js', '/site-notices.js', '/site-notice-targets.js',
  '/site-novel-tabs.js', '/site-practice-drafts.js', '/site-practice-ledger.js', '/site-tabs.js', '/studio-archive.js', '/site-thing-drafts.js',
  '/site-workspace.js', '/site-motion.css', '/site-tokens.css', '/site-ui.css', '/site-writing.css',
  '/school-of-athens-bg-1366.webp', '/school-of-athens-bg-mobile.webp', '/school-of-athens-bg-mobile.jpg',
  '/school-of-athens-bg.jpg', '/school-of-athens-home.jpg', '/school-of-athens-home-mobile.jpg',
  '/docs/brand/marks/wf-comma-ink.woff2', '/docs/brand/marks/wf-book-seal.svg', '/docs/brand/marks/wf-comma.woff2', '/docs/brand/marks/wf-comma.svg', '/docs/brand/marks/wf-comma-square.svg',
  ...['rail', 'door', 'note', 'place', 'bowl', 'comb', 'create', 'meet', 'life'].map(name => '/docs/brand/covers/' + name + '.svg'),
]));
app.get('*', (req, res, next) => {
  const file = req.path === '/' ? '/index.html' : previewPath(req.path);
  if (!pages.has(file) && !staticAssets.has(file)) return next();
  // This branch previews one front door, with a distinct URL for the private desk.
  const home = ['/index.html', '/home.html', '/study.html'].includes(file);
  const desk = file === '/study.html' || (file === '/home.html' && ['1','drafts'].includes(req.query.desk));
  const fullPath = path.join(siteRoot, home ? 'journey.html' : file);
  if (!fs.existsSync(fullPath) || fs.realpathSync(fullPath) !== fullPath) return res.sendStatus(404);
  if (!pages.has(file)) return res.sendFile(fullPath, { cacheControl: false });
  let html = fs.readFileSync(fullPath, 'utf8')
    .replace(/<link\b[^>]*\brel=["'](?:preconnect|dns-prefetch)["'][^>]*>/gi, '')
    .replace(/<head>/i, '<head><meta name="wf-local" content="preview">');
  if (html.includes('class="home-header')) {
    const section = desk ? 'study' : home ? 'front' : file === '/shelf.html' ? 'read' : 'inner';
    html = html.replace('<html ', '<html data-journey="' + section + '" ')
      .replace('</head>', '<link rel="stylesheet" href="/journey.css?v=1"></head>')
      .replace(/<a class="home-brand"[^>]*>[\s\S]*?<\/a>/,
        '<a class="home-brand" href="./home.html" aria-label="流浪小说首页"><span class="home-brand-mark cf-comma" aria-hidden="true"></span><b>流浪小说</b></a>')
      .replace(/<button class="cf-book"[^>]*>书房<\/button>/, '')
      .replace('<div class="home-tools">', `<nav aria-label="全站" class="journey-nav">
        <a href="./home.html"${section === 'front' ? ' aria-current="page"' : ''}>首页</a>
        <a href="./studio.html?resume=book">写作</a>
        <a href="./study.html"${desk ? ' aria-current="page"' : ''}>书房</a>
      </nav><div class="home-tools">`);
    if (desk) html = html.replace('<title>流浪小说', '<title>书房 · 流浪小说');
  }
  res.send(html);
});
app.use(createApp({
  db, siteRoot, sampleStoryIds, aiProvider, emailProvider,
  requireRegisterEmail: true,
  requireEmailBinding: true,
  maxRegistrationsPerIp24h: 20,
}));
app.use((_error, _req, res, _next) => {
  if (!res.headersSent) res.status(500).json({ ok: false, error: '本机预览暂时不可用' });
});
app.listen(port, '127.0.0.1', () => {
  console.log('流浪小说 · 本机体验版  ' + origin + '/');
  console.log('切换角色和查看本地验证码  ' + origin + '/__preview');
});
