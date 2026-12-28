'use strict';

// This suite uses the real WF session cookie, a new SQLite file and a new Chrome
// profile on every run. It never shares a port, user or database with the preview.
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');

async function exercise() {
  const frame = document.querySelector('iframe');
  const doc = () => frame.contentDocument;
  const q = selector => doc().querySelector(selector);
  const visible = selector => Boolean(q(selector)?.getClientRects().length);
  const check = (value, message) => { if (!value) throw Error(message); };
  const editor = '#thingEditor[open]';
  const entry = '#collection .thing';
  const selected = scope => q('[data-scope][aria-current="page"]')?.dataset.scope === scope;
  const note = '一张再也用不上的车票，留给下次出门。';
  const author = '临时署名';
  const account = { username: 'collector_ui', password: crypto.randomUUID() };

  async function until(ready, message) {
    const limit = performance.now() + 7000;
    while (!ready()) {
      if (performance.now() >= limit) {
        throw Error(message + ' · ' + frame.contentWindow.location.pathname + ' · ' +
          (doc().body?.innerText || '').slice(-220));
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
  function checkWidth() {
    const width = frame.contentWindow.innerWidth;
    check(doc().documentElement.scrollWidth <= width + 1, width + 'px 页面横向溢出');
    const dialog = q('dialog[open]');
    if (dialog) {
      const rect = dialog.getBoundingClientRect();
      check(rect.left >= -1 && rect.right <= width + 1 && dialog.scrollWidth <= dialog.clientWidth + 1,
        width + 'px ' + dialog.id + ' 横向溢出');
    }
  }
  function click(selector) {
    check(visible(selector) && !q(selector).disabled, '控件应当可以操作 ' + selector);
    q(selector).click();
  }
  function fill(selector, value) {
    const input = q(selector);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  async function request(path, body, anonymous = false) {
    const response = await fetch('/wf/api/' + path, {
      method: body ? 'POST' : 'GET',
      credentials: anonymous ? 'omit' : 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    check(response.ok, path + ' ' + response.status);
    return response.json();
  }
  async function guestPage() {
    await new Promise(resolve => { frame.onload = resolve; frame.src = '/things.html'; });
    await until(() => visible('#newThing') && frame.contentWindow.WF_SITE_CONFIG?.currentAccount() === 'guest',
      '访客可以进入征集页');
    checkWidth();
  }
  async function publicItems() {
    return (await request('things?scope=public', null, true)).items;
  }
  async function checkPublicPhoto(published) {
    const url = q(entry + ' img').src;
    const response = await fetch(url, { credentials: 'omit', cache: 'no-store' });
    check(published ? response.ok && response.headers.get('content-type') === 'image/jpeg' : response.status === 404,
      '照片原链接应随发表或撤回同步切换访问权限');
  }
  async function checkDraft(photo) {
    const rows = await (await fetch('/check-rows', { cache: 'no-store' })).json();
    check(rows.length === 1 && !rows[0].published, '草稿仅存一份且未发布');
    check(Boolean(rows[0].bytes) === photo && rows[0].label === (photo ? '' : note) && !rows[0].story,
      '照片和一句话分别独立投稿，不必解释');
    check((await publicItems()).length === 0, '访客不能看到草稿');
    if (photo) await checkPublicPhoto(false);
  }
  async function publish(photo) {
    fill('#thingByline', author);
    click('#publishThing');
    await until(() => visible('#confirmPublish'), '先出现确认步骤');
    checkWidth();
    check((await publicItems()).length === 0, '未确认前不可公开');
    click('#cancelAction');
    check(!visible('#confirmPublish') && q('#thingByline').value === author, '返回修改仍保留署名');
    await checkDraft(photo);
    click('#publishThing');
    click('#confirmPublish');
    await until(() => !visible(editor) && selected('public') && visible(entry), '确认后回到作品列表');
    const items = await publicItems();
    check(items.length === 1 && items[0].byline === author && !items[0].story, '仅公开本次确认的署名与内容');
    check(!JSON.stringify(items).includes(account.username), '不暴露登录名');
    if (photo) {
      await until(() => q(entry + ' img')?.naturalWidth > 0, '公开列表图片加载');
      await checkPublicPhoto(true);
    } else {
      check(items[0].label === note && q(entry).textContent.includes(note), '公开列表完整保留一句话');
    }
    checkWidth();
  }

  await guestPage();
  const leaveOne = q('#newThing');
  check(leaveOne.offsetHeight <= 48 && getComputedStyle(leaveOne).whiteSpace === 'nowrap', '小屏投稿入口保持一行');
  click('#newThing');
  await until(() => visible('#loginForm'), '新投稿进入登录');
  check(new URL(frame.contentWindow.location.href).searchParams.get('next') === 'things.html#new', '登录保留投稿意图');
  await request('auth/register', account);
  fill('#loginUser', account.username);
  fill('#loginPass', account.password);
  q('#loginForm').requestSubmit();
  await until(() => visible(editor), '登录后直接回到编辑框');
  check((await request('auth/me')).user?.username === account.username, '测试库中的投稿人已登录');
  checkWidth();

  // A generated JPEG keeps this check independent of photos in the working tree.
  const canvas = doc().createElement('canvas');
  canvas.width = 420;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f4ead8';
  ctx.fillRect(0, 0, 420, 300);
  ctx.fillStyle = '#222';
  ctx.fillRect(45, 48, 330, 205);
  const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .88));
  const files = new DataTransfer();
  files.items.add(new File([jpeg], 'ticket.jpg', { type: 'image/jpeg' }));
  q('#thingFile').files = files.files;
  q('#thingFile').dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => q('#thingPreview')?.naturalWidth && !q('#saveThing').disabled, '生成本地预览');
  check(!q('#thingLabel').value && !q('#thingStory').value, '可单独留照片');
  checkWidth();
  click('#saveThing');
  await until(() => !visible(editor) && selected('drafts') && visible(entry), '保存后打开草稿');
  await checkDraft(true);
  click(entry);
  await until(() => visible(editor) && q('#thingPreview')?.naturalWidth, '重新打开照片草稿');
  await publish(true);

  click('[data-scope="mine"]');
  await until(() => selected('mine') && visible(entry), '查看我的发表');
  click(entry);
  await until(() => visible('#withdrawThing'), '作者能撤回自己的作品');
  checkWidth();
  click('#withdrawThing');
  await until(() => !visible('#thingDetail[open]') && selected('drafts') && visible(entry), '撤回后回到草稿');
  await checkDraft(true);
  click(entry);
  await until(() => visible('#removeThing'), '草稿可删除');
  click('#removeThing');
  await until(() => visible('#confirmRemove'), '删除前确认');
  await checkDraft(true);
  click('#confirmRemove');
  await until(() => !visible(editor) && !visible(entry), '删除后草稿列表为空');
  check(!(await (await fetch('/check-rows')).json()).length, '删除后没有遗留照片');

  frame.width = 1280;
  frame.height = 850;
  await until(() => frame.contentWindow.innerWidth === 1280, '切换桌面视口');
  click('#newThing');
  await until(() => visible(editor), '桌面新投稿');
  fill('#thingLabel', note);
  click('#thingEditor [data-focus]');
  check(getComputedStyle(q('#thingLabel')).fontFamily.includes('WF Comma Ink'), '专注记录时逗号随字色');
  click('#thingEditor [data-focus]');
  check(!getComputedStyle(q('#thingLabel')).fontFamily.includes('WF Comma Ink') && q('#thingLabel').value === note,
    '退出专注恢复朱砂逗号并保留输入');
  check(!q('#thingStory').value && !q('#thingFile').files.length, '不沿用上一件照片或说明');
  click('#saveThing');
  await until(() => !visible(editor) && selected('drafts') && visible(entry), '保存一句话');
  await checkDraft(false);
  click(entry);
  await until(() => visible(editor) && q('#thingLabel').value === note, '重新打开一句话草稿');
  await publish(false);
  await request('auth/logout', {});
  await guestPage();
  await until(() => visible(entry) && q(entry).textContent.includes(note), '访客无需登录便能读到公开的一句话');
  click(entry);
  await until(() => visible('#thingDetail[open]'), '访客可以查看公开作品');
  check(!visible('#withdrawThing'), '访客无权撤回');
  click('#closeDetail');
  checkWidth();
  click('[data-scope="drafts"]');
  await until(() => visible('#loginForm'), '访客浏览私人草稿须登录');
  check(new URL(frame.contentWindow.location.href).searchParams.get('next') === 'things.html#drafts', '登录保留草稿入口');
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-things-ui-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  let server, chrome, exited, timer;
  try {
    runMigrations(db);
    const app = express();
    const done = new Promise(resolve => {
      app.post('/result', express.json(), (req, res) => { res.sendStatus(204); resolve(req.body); });
    });
    app.get('/test', (_, res) => res.type('html').send('<!doctype html><meta charset="utf-8">' +
      '<iframe width="320" height="650"></iframe><script>(' + exercise.toString() +
      ')().then(()=>({ok:true}),e=>({error:e.stack})).then(data=>fetch("/result",' +
      '{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}))</script>'));
    app.get('/check-rows', (_, res) => res.set('Cache-Control', 'no-store').json(
      db.prepare('SELECT label, story, published, length(photo) AS bytes FROM things').all()));
    app.get('/local.js', (_, res) => res.type('js').send('window.WF_API_BASE = location.origin;'));
    for (const name of ['things', 'wf']) {
      const html = fs.readFileSync(path.join(root, name + '.html'), 'utf8');
      app.get('/' + name + '.html', (_, res) => res.set('Content-Security-Policy', "connect-src 'self'")
        .type('html').send(html.replace('<head>', '<head><script src="/local.js"></script>')));
    }
    app.get(/^\/(?:site-[a-z-]+|comma-[a-z-]+|home|things|wf|scroll-hint)\.(?:css|js)$|^\/docs\/brand\/marks\/[a-z-]+\.(?:svg|woff2)$/,
      (req, res) => res.sendFile(root + req.path));
    app.use(createApp({ db, siteRoot: root, aiProvider: { name: 'test' }, requireRegisterEmail: false, requireEmailBinding: false }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const binary = process.env.CHROME_BIN || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
    chrome = spawn(binary, ['--headless', '--disable-background-networking', '--no-first-run', '--disable-gpu',
      '--use-mock-keychain', '--disable-sync', '--user-data-dir=' + path.join(dir, 'profile'),
      'http://127.0.0.1:' + server.address().port + '/test'], { stdio: 'ignore' });
    exited = once(chrome, 'exit');
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('无用之物测试超时')), 45000); });
    const result = await Promise.race([done, timeout, exited.then(() => { throw Error('Chrome 提前退出'); })]);
    if (!result.ok) throw Error(result.error);
    console.log('things UI browser test passed (320px + 1280px, login, photo, text, drafts, consent, withdrawal)');
  } finally {
    clearTimeout(timer);
    if (chrome?.pid && chrome.exitCode === null) { chrome.kill(); await exited; }
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
