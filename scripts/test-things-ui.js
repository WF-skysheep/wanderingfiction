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
  const deviceEntry = '#deviceDrafts button';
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
  const accountDrafts = async () => (await request('things?scope=drafts')).items;
  let visit = 0;
  async function openDrafts(blockStorage = false) {
    await new Promise(resolve => {
      frame.onload = resolve;
      frame.src = '/things.html?test=' + (++visit) + (blockStorage ? '&noStorage=1' : '') + '#drafts';
    });
    await until(() => selected('drafts') && !q('#thingStatus').textContent.includes('正在') &&
      (visible(entry) || visible(deviceEntry) || q('#thingStatus').textContent), '账号草稿已就绪');
  }
  function interruptWrites() {
    const win = frame.contentWindow;
    const send = win.fetch;
    win.fetch = (path, options) => {
      if (options?.method === 'POST' && String(path).endsWith('/wf/api/things')) {
        return Promise.reject(new TypeError('测试断网'));
      }
      return send(path, options);
    };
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
  await until(() => visible('#emptyInvitation'), '征集开始时展示邀请而非虚构作品');
  check(!visible(entry) && visible('#emptyInvitation .cf-comma'), '票根是装饰，不是投稿');
  for (const [width,height] of [[320,568],[390,844],[568,320],[1280,780],[320,650]]) {
    frame.width = width;
    frame.height = height;
    await until(() => frame.contentWindow.innerWidth === width && frame.contentWindow.innerHeight === height, '空征集页尺寸');
    checkWidth();
    const ticket = q('.old-ticket').getBoundingClientRect();
    const title = q('#emptyInvitation p').getBoundingClientRect();
    check(ticket.right <= title.left || ticket.bottom <= title.top, '票根与邀请不重叠');
  }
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
  interruptWrites();
  click('#saveThing');
  await until(() => q('#editorNote').textContent.includes('本机暂存') && !q('#closeThing').disabled, '断网可关闭并恢复照片');
  check(!(await accountDrafts()).length && !(await publicItems()).length, '断网未上传或公开照片');
  click('#closeThing');
  await until(() => !visible(editor) && visible('#thingStatus button'), '关闭后保留找回入口');
  check(!visible('#deviceDrafts') && !visible(entry), '公开页不展示暂存内容');
  click('#thingStatus button');
  await until(() => selected('drafts') && visible(deviceEntry), '私人草稿显示本机记录');
  check(q(deviceEntry).textContent.includes('一张照片'), '本机照片暂存不需要额外说明');
  await request('auth/logout', {});
  const other = { username: 'second_collector', password: crypto.randomUUID() };
  await request('auth/register', other);
  await request('auth/login', other);
  await openDrafts();
  check(!visible(deviceEntry) && !q('#deviceDrafts').textContent.includes('一张照片'), '另一个账号无法读取原账号的本机暂存');
  await request('auth/logout', {});
  await request('auth/login', account);
  await openDrafts();
  await until(() => visible(deviceEntry), '原账号重新打开可恢复未上传照片');
  click(deviceEntry);
  await until(() => visible(editor) && q('#thingPreview')?.naturalWidth === 420, '重新打开只有本机保留的 JPEG');
  check(!q('#thingLabel').value && !q('#thingByline').value && !visible('#confirmPublish'), '恢复不等于授权');
  click('#saveThing');
  await until(() => !visible(editor) && selected('drafts') && visible(entry), '保存后打开草稿');
  check(!visible(deviceEntry), '确认写入账号后移除本机记录');
  await checkDraft(true);
  const photoDraft = (await accountDrafts())[0];
  await request('things', { id: photoDraft.id, updatedAt: photoDraft.updatedAt, byline: '更新后的署名' });
  click(entry);
  await until(() => visible(editor) && q('#thingPreview').complete && !q('#thingPreview').naturalWidth,
    '旧草稿不能使用另一版本的照片');
  click('#publishThing');
  check(visible('#retryPhoto') && !visible('#confirmPublish'), '预览无法载入的照片不能直接公开');
  check(!(await publicItems()).length, '未看到照片时仍是私人草稿');
  click('#closeThing');
  await openDrafts();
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

  click('#newThing');
  await until(() => visible(editor), '打开临时文字草稿');
  fill('#thingLabel', '还没有上交的手稿');
  q('#thingStory').focus();
  fill('#thingStory', '那本书，最后一页还空着。');
  q('#thingStory').setSelectionRange(3, 7, 'backward');
  await until(() => q('#localState').textContent.includes('已暂存在本机'), '文字与选择位置备份到本机');
  const extra = [];
  for (let i = 0; i < 13; i++) {
    const { item } = await request('things', { id: crypto.randomUUID(), label: '翻页草稿 ' + i });
    extra.push(item);
  }
  await openDrafts();
  await until(() => visible(deviceEntry), '刷新后本机文字仍然存在');
  await until(() => visible('#moreThings'), '私人草稿超过一页');
  click('#moreThings');
  await until(() => doc().querySelectorAll(entry).length === 13, '账号草稿加载第二页');
  click(deviceEntry);
  await until(() => visible(editor), '账号草稿翻页后仍能恢复本机故事');
  for (const item of extra) await request('things/' + item.id + '/remove', { updatedAt: item.updatedAt });
  check(q('#thingStory').value.includes('最后一页') && q('#thingStory').selectionStart === 3 &&
    q('#thingStory').selectionEnd === 7 && q('#thingStory').selectionDirection === 'backward', '恢复故事和选区');
  const peer = document.body.appendChild(document.createElement('iframe'));
  const peerQ = selector => peer.contentDocument.querySelector(selector);
  peer.src = '/things.html?peer=1#drafts';
  await until(() => peerQ(deviceEntry), '第二标签页看到同一条暂存');
  peerQ(deviceEntry).click();
  await until(() => peerQ(editor), '第二标签页恢复');
  fill('#thingLabel', '甲页暂存');
  await until(() => q('#localState').textContent.includes('已暂存在本机'), '第一标签页修改完毕');
  peerQ('#thingLabel').value = '乙页暂存';
  peerQ('#thingLabel').dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => peerQ('#localState').textContent.includes('已暂存在本机'), '第二标签页的改动另行保留');
  peer.remove();
  click('#closeThing');
  await until(() => !visible(editor) && doc().querySelectorAll(deviceEntry).length === 2, '多标签页修改不互相覆盖');
  check(q('#deviceDrafts').textContent.includes('甲页暂存') && q('#deviceDrafts').textContent.includes('乙页暂存'),
    '两份修改均可恢复');
  for (const remaining of [1, 0]) {
    click(deviceEntry);
    await until(() => visible(editor), '可打开暂存清理');
    click('#removeThing');
    check(visible('#confirmDiscard') && !visible('#confirmRemove'), '清除本机暂存不会发出服务器删除请求');
    click('#confirmDiscard');
    await until(() => !visible(editor) && doc().querySelectorAll(deviceEntry).length === remaining, '仅清除指定暂存');
  }
  check(!(await accountDrafts()).length && !(await publicItems()).length, '未发生自动同步或发表');

  await openDrafts(true);
  click('#newThing');
  fill('#thingLabel', '存储不可用时也保住这一句');
  await until(() => q('#localState').textContent.includes('本机暂存失败'), '禁用本机存储后如实说明');
  click('#closeThing');
  await until(() => visible('#confirmDiscard'), '本机存储不可用时退出需确认');
  check(doc().activeElement === q('#cancelAction') && !visible('#confirmPublish'), '退出时默认保留稿件');
  click('#cancelAction');
  check(q('#thingLabel').value.includes('保住这一句'), '取消退出不丢内容');
  click('#saveThing');
  await until(() => !visible(editor) && visible(entry), '本机存储不可用时仍可主动存入账号');
  await openDrafts();
  click(entry);
  await until(() => visible(editor), '同一账号在另一台设备编辑草稿');
  const base = (await accountDrafts())[0];
  fill('#thingLabel', '不应同步的修改');
  click('#removeThing');
  check(visible('#confirmDiscard') && !visible('#confirmRemove'), '编辑中只能放弃修改，不能顺带删除原稿');
  click('#confirmDiscard');
  await until(() => !visible(editor) && visible(entry) && !visible(deviceEntry), '放弃编辑保留账号记录');
  check((await accountDrafts())[0].label === base.label, '账号原文完好');
  click(entry);
  await until(() => visible(editor), '重开原稿');
  fill('#thingLabel', '这台设备的版本');
  await request('things', { id: base.id, updatedAt: base.updatedAt, label: '另一台设备的版本' });
  click('#saveThing');
  await until(() => visible('#editorNote button') && !q('#editorNote button').disabled, '服务器冲突可另存');
  check(q('#editorNote button').textContent === '另存草稿' && q('#thingLabel').value === '这台设备的版本',
    '冲突未覆盖草稿或本机输入');
  click('#editorNote button');
  await until(() => !visible(editor) && doc().querySelectorAll(entry).length === 2, '另存后显示两份账号草稿');
  const twoCopies = await accountDrafts();
  check(twoCopies.length === 2 && twoCopies.find(x => x.id === base.id).label === '另一台设备的版本' &&
    twoCopies.find(x => x.id !== base.id).label === '这台设备的版本' &&
    !visible(deviceEntry) && !(await publicItems()).length, '另存产生独立记录，没有公开任何一份');
  for (const item of twoCopies) await request('things/' + item.id + '/remove', { updatedAt: item.updatedAt });
  await openDrafts();
  check(!visible(deviceEntry) && !visible(entry), '本机和账号的临时测试记录已清理');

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
  check(!visible('#emptyInvitation'), '有真实记录时收起征集图案');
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
    app.get('/local.js', (_, res) => res.type('js').send('window.WF_API_BASE = location.origin;' +
      'if (location.search.includes("noStorage=1")) Object.defineProperty(window, "indexedDB", {value:undefined});'));
    for (const name of ['things', 'wf']) {
      const html = fs.readFileSync(path.join(root, name + '.html'), 'utf8');
      app.get('/' + name + '.html', (_, res) => res.set('Content-Security-Policy', "connect-src 'self'")
        .type('html').send(html.replace('<head>', '<head><script src="/local.js"></script>')));
    }
    app.get(/^\/(?:site-[a-z-]+|comma-[a-z-]+|journey|home|things|wf|scroll-hint)\.(?:css|js)$|^\/docs\/brand\/marks\/[a-z-]+\.(?:svg|woff2)$/,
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
    console.log('things UI browser test passed (320px + 1280px, offline photo, account isolation, text selection, two tabs, no storage, conflict, consent, withdrawal)');
  } finally {
    clearTimeout(timer);
    if (chrome?.pid && chrome.exitCode === null) { chrome.kill(); await exited; }
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
