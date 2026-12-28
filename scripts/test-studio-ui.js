'use strict';

// Only a disposable Chrome profile and an isolated, loopback-only test server.
const express = require('express');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

async function exercise() {
  const frame = document.querySelector('iframe');
  const doc = () => frame.contentDocument;
  const q = s => doc().querySelector(s);
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (ok, msg) => { if (!ok) throw Error(msg); };
  async function until(fn, msg) {
    for (let i = 0; i < 140; i++) {
      if (fn()) return;
      await wait(50);
    }
    throw Error(msg + ' · ' + doc().body.innerText.slice(0, 140));
  }
  async function load(url, target = '#studio') {
    await new Promise(resolve => {
      frame.onload = resolve;
      frame.src = url;
    });
    await until(() => q(target) && !q(target).hidden, '打开书房');
  }
  const click = s => { check(q(s), '缺少控件 ' + s); q(s).click(); };
  const type = (s, value) => {
    const el = q(s);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const saved = () => until(() => q('#saved').textContent.includes('已存'), '等待写入本机');
  const metadata = owner => JSON.parse(localStorage.getItem('wf_studio_index_v1:' + owner));
  const relog = actor => fetch('/session/' + actor, { method: 'POST' });

  await load('/studio.html?new=1');
  check(doc().documentElement.scrollWidth <= 320, '手机窄屏页宽');
  type('#title', '回忆之书，1st');
  const manuscript = '窗台，鸟。'.repeat(21000);
  type('#text', manuscript);
  const caret = 29688;
  q('#text').setSelectionRange(caret, caret + 2);
  q('#text').dispatchEvent(new Event('select'));
  await saved();
  const writerUrl = frame.contentWindow.location.href;
  check(metadata('writer')[0].words === manuscript.length, '十万字统计');
  check(!JSON.stringify(metadata('writer')).includes('窗台'), '本机目录不写入正文');
  await load(writerUrl);
  check(q('#title').value === '回忆之书，1st' && q('#text').value === manuscript, '长稿完整恢复');
  check(q('#text').selectionStart === caret && q('#text').selectionEnd === caret + 2, '恢复选区');
  click('#focusMode');
  check(doc().documentElement.dataset.wfFocus === 'true' && !q('.cf-comma').offsetWidth, '专注不打扰');
  const glyph = () => frame.contentWindow.getComputedStyle(q('#text')).fontFamily.split(',')[0].replaceAll('"', '');
  const faces = await doc().fonts.load('400 24px "WF Comma Ink"', '，,');
  check(glyph() === 'WF Comma Ink' && faces.length === 1 && faces[0].status === 'loaded', '专注使用与正文同色的品牌逗号');
  click('#focusMode');
  check(glyph() === 'WF Comma', '退出专注恢复红色逗号');

  click('[data-open=materials]');
  type('[data-field=outline]', '大纲');
  click('#close');
  await saved();
  click('[data-open=chapters]');
  await until(() => q('#chapters .row'), '章节列表');
  click('#add');
  await until(() => !q('#drawer').open, '创建章节');
  type('#chapter', '第二章');
  type('#text', '写给明日，');
  await saved();
  check(metadata('writer')[0].chapters === 2, '章节数量');
  click('#saved');
  await until(() => q('#history .row'), '历史列表');
  click('#history .row:last-child button');
  await until(() => !q('#review').hidden, '查看版本');
  check(q('#review pre').textContent.includes(manuscript), '保留初稿');
  click('#restore');
  await until(() => !q('#drawer').open, '恢复旧版');
  check(q('#text').value === manuscript, '恢复稿件');
  await saved();

  await relog('guest');
  frame.contentWindow.dispatchEvent(new Event('wf-account-check'));
  await until(() => q('#studio').hidden && q('#whoami').textContent.includes('账号已切换'), '切换账号');
  await load(writerUrl, '#gate');
  await until(() => q('#whoami').textContent.includes('找不到'), '访客禁止直接打开原作者稿件');
  await load('/studio.html?kind=journal');
  check(!q('#text').value, '访客空间独立');
  await relog('offline');
  Object.defineProperty(frame.contentWindow.navigator, 'onLine', { value: false, configurable: true });
  frame.contentWindow.dispatchEvent(new Event('offline'));
  type('#text', '访客稿');
  await saved();
  check(q('#saved').textContent.includes('离线'), '离线保存状态');
  check(metadata('guest')[0].kind === 'journal', '访客日记');
  await relog('guest');
  await load('/studio.html');
  check(q('#text').value === '访客稿', '重新进入访客空间');
  click('[data-open=options]');
  click('#remove');
  click('#discard');
  await until(() => q('#text') && !q('#studio').hidden && !q('#text').value, '主动删除日记');
  check(metadata('guest').length === 0, '清理访客目录');
  await relog('writer');
  frame.width = 1280;
  await load('/studio.html');
  check(q('#text').value === manuscript, '原作者可以继续写作');
  check(doc().documentElement.scrollWidth <= 1280, '桌面页宽');

  // Two editors of the same private work cannot overwrite one another.
  const peer = document.createElement('iframe');
  peer.src = writerUrl;
  document.body.append(peer);
  await until(() => peer.contentDocument?.querySelector('#studio:not([hidden])'), '另一页已打开同一份稿件');
  const original = peer.contentDocument.getElementById('text');
  original.value = '另一页写完的版本';
  original.dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => metadata('writer')[0].words === original.value.length, '另一页已保存');
  type('#text', '保留我的副本');
  await until(() => !q('#warning').hidden, '冲突时不覆盖原稿');
  click('#rescue');
  await saved();
  check(metadata('writer').length === 2 && q('#text').value === '保留我的副本', '另存为副本');
  await load(writerUrl);
  check(q('#text').value === '另一页写完的版本', '确认原稿保留另一页内容');
  await load('/studio.html?library=1');
  await until(() => q('#drawer[open] #library .row'), '全部私稿入口');
  check(doc().querySelectorAll('#library .row').length === 2, '原稿和副本仅出现在本账号目录');
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-studio-'));
  const app = express();
  let actor = 'writer';
  app.post('/session/:actor', (req, res) => { actor = req.params.actor; res.sendStatus(204); });
  app.get('/wf/api/auth/me', (_, res) => {
    if (actor === 'offline') return res.sendStatus(503);
    res.json(actor === 'writer' ? { loggedIn: true, user: { id: 'writer', username: '试作' } } : { loggedIn: false });
  });
  app.get('/studio.html', (_, res) => res.type('html').send(fs.readFileSync(path.join(root, 'studio.html'), 'utf8')
    .replace('<head>', '<head><meta name="wf-local" content="preview">')));
  for (const asset of ['studio.js', 'studio.css', 'site-config.js', 'site-tokens.css', 'comma-shell.css',
    'docs/brand/marks/wf-comma.woff2', 'docs/brand/marks/wf-comma-ink.woff2', 'docs/brand/marks/wf-comma.svg']) {
    app.get('/' + asset, (_, res) => res.sendFile(path.join(root, asset)));
  }
  const writes = [];
  app.use('/wf/api', (req, res) => { writes.push(req.method + ' ' + req.path); res.sendStatus(404); });
  let finish;
  const done = new Promise(resolve => { finish = resolve; });
  app.post('/result', express.json(), (req, res) => { res.sendStatus(200); finish(req.body); });
  app.get('/', (_, res) => res.type('html').send('<!doctype html><meta charset="utf-8">' +
    '<iframe width="320" height="745"></iframe><script>(' + exercise.toString() +
    ')().then(() => ({ok:true}),e=>({error:e.stack})).then(data=>fetch("/result",' +
    '{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}))</script>'));

  let server, chrome, exited, timer;
  try {
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const binary = process.env.CHROME_BIN || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
    chrome = spawn(binary, ['--headless', '--disable-background-networking', '--no-first-run', '--disable-gpu',
      '--use-mock-keychain', '--disable-sync', '--user-data-dir=' + profile, 'http://127.0.0.1:' + server.address().port + '/'], { stdio: 'ignore' });
    exited = once(chrome, 'exit');
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('书房测试超时')), 45000); });
    const result = await Promise.race([done, timeout, exited.then(() => { throw Error('Chrome 提前退出'); })]);
    if (!result.ok) throw Error(result.error);
    if (writes.length) throw Error('意外的稿件网络请求 ' + writes.join(', '));
    console.log('studio UI browser test passed (320px + 1280px, 105000 chars, history, offline, account isolation)');
  } finally {
    clearTimeout(timer);
    if (chrome?.pid && chrome.exitCode === null) { chrome.kill(); await exited; }
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
