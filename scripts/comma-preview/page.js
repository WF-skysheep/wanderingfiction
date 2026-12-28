'use strict';

const { nowIso } = require('../../aliyun-backend/wf-shared');

// Only choose the HTML shell here. API permissions and mandatory email binding
// are still checked by the existing server and authenticated workspace.
function createHallRouter(db) {
  const lookup = db.prepare('SELECT s.user_id FROM sessions s JOIN users u ON s.user_id = u.id AND u.deleted_at IS NULL WHERE s.id = ? AND s.expires_at >= ?');
  const currentUser = req => {
    const sid = req.cookies?.wf_sid;
    return typeof sid === 'string' && sid ? lookup.get(sid, nowIso())?.user_id : null;
  };
  function guestHall(req) {
    if (req.path !== '/wf.html') return false;
    if (['login', 'project', 'next', 'openOpening', 'panel'].some(key => Object.hasOwn(req.query, key))) return false;
    return !currentUser(req);
  }
  function oldCatalogue(req, res, next) {
    if (Object.hasOwn(req.query, 'story')) return next();
    return res.redirect(302, req.query.desk ? '/study.html' : '/wf.html');
  }
  return { guestHall, oldCatalogue, currentUser };
}

// Share the local-only masthead and route markers with the browser regression test.
function renderPreviewPage(template, file, desk = file === '/study.html') {
  let html = template
    .replace(/<link\b[^>]*\brel=["'](?:preconnect|dns-prefetch)["'][^>]*>/gi, '')
    .replace(/<head>/i, '<head><meta name="wf-local" content="preview">');
  if (html.includes('class="home-header')) {
    const section = desk ? 'study' : file === '/home.html' ? 'front' : file === '/shelf.html' ? 'read' : 'inner';
    html = html.replace('<html ', '<html data-journey="' + section + '" ')
      .replace('</head>', '<link rel="stylesheet" href="/journey.css?v=3"></head>')
      .replace(/<a class="home-brand"[^>]*>[\s\S]*?<\/a>/,
        '<a class="home-brand" href="./" aria-label="流浪小说 · 编辑精选" title="编辑精选"><span class="home-brand-mark cf-comma" aria-hidden="true"></span><b>流浪小说</b></a>')
      .replace(/<button class="cf-book"[^>]*>书房<\/button>/, '')
      .replace('<div class="home-tools">', `<nav aria-label="全站" class="journey-nav">
        <a href="./home.html"${section === 'front' ? ' aria-current="page"' : ''}>主页</a>
        <a href="./studio.html?resume=book">写作</a>
        <a href="./study.html"${desk ? ' aria-current="page"' : ''}>书房</a>
      </nav><div class="home-tools">`);
    if (desk) html = html.replace('<title>站内主页', '<title>书房');
  }
  return html;
}

module.exports = { renderPreviewPage, createHallRouter };
