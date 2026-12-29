'use strict';

// Real browser, two origins and a disposable database. Never use the live API.
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const Database = require('better-sqlite3');
const { runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');

async function exercise(api) {
  const frame = document.querySelector('iframe');
  const doc = () => frame.contentDocument;
  const q = selector => doc().querySelector(selector);
  const check = (ok, message) => { if (!ok) throw Error(message); };
  async function until(test, msg) {
    for (let i = 0; i < 150; i++) {
      if (test()) return;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    throw Error(msg + ' · ' + doc().body.innerText.slice(0, 150));
  }
  async function open(url, target = '#journal') {
    frame.src = url;
    await until(() => doc()?.URL.endsWith(url) && q(target) && !q(target).hidden, '打开 ' + url);
  }
  function type(value, selector = '#content') {
    const field = q(selector);
    check(!field.readOnly, '可编辑');
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles:true }));
  }
  function click(selector) {
    const el = q(selector);
    check(el && el.offsetHeight && !el.disabled, '可用按钮 ' + selector);
    el.click();
  }
  const saved = () => until(() => q('#saved').textContent.includes('已存至账号'), '账号保存');
  const day = () => q('#jump').value;
  const journal = '/journal.html';
  await open(journal, '#login');
  check(q('#login').getAttribute('href') === './wf.html?next=journal.html', '访客保留登录去向');
  const user = { username:'journal_test', password:crypto.randomUUID() };
  async function request(path, body, method = 'POST') {
    const response = await fetch(api + '/wf/api/' + path, {
      credentials:'include', method: body ? method : 'GET',
      headers:body ? { 'Content-Type':'application/json' } : {},
      body:body ? JSON.stringify(body) : undefined,
    });
    check(response.ok, 'API ' + path + ' ' + response.status);
    return response.json();
  }
  await request('auth/register', user);
  await request('auth/login', user);
  const owner = (await request('auth/me')).user.id;
  await open(journal);
  const today = day();
  check(today === (await request('journal')).today && !q('#content').value, '默认今天');
  check(q('#nextDay').disabled && !q('#calendar').offsetHeight, '手机日历收起');
  check(doc().documentElement.scrollWidth <= 320, '小屏不横滚');
  const dateText = doc().createRange();
  dateText.selectNodeContents(q('#weekday'));
  check(new Set([...dateText.getClientRects()].map(box => Math.round(box.top))).size === 1 &&
    q('#weekday').getBoundingClientRect().right <= q('.controls').getBoundingClientRect().left,
    '窄屏日期提示单行显示并为日期操作留出空间');
  type('第一版，\n明天见。');
  await saved();
  check(q('#days .written').dataset.date === today, '日历标记');
  type('第二版');
  click('#save');
  await saved();
  click('#versions');
  await until(() => q('#versionsList button'), '版本记录');
  click('#versionsList button');
  check(q('#reviewText').textContent === '第一版，\n明天见。', '完整显示旧版');
  click('#use');
  await saved();
  check(q('#content').value === '第一版，\n明天见。', '恢复旧版');
  click('#toggleCalendar');
  check(q('#calendar').offsetHeight && doc().documentElement.scrollWidth <= 320, '窄屏日历');
  const oldDay = '2024-03-01';
  q('#jump').value = oldDay;
  q('#jump').dispatchEvent(new Event('change'));
  await until(() => day() === oldDay && !q('#content').readOnly, '选择日期');
  click('#prevDay');
  await until(() => day() === '2024-02-29', '闰日');
  type('补写');
  click('#nextDay');
  await until(() => day() === oldDay && q('#content').value === '', '换日写入并清空正文');
  click('#prevDay');
  await until(() => day() === '2024-02-29' && q('#content').value === '补写', '读取补写内容');
  frame.width = '1250';
  await until(() => frame.contentWindow.innerWidth === 1250, '桌面日历');
  check(q('#calendar').offsetHeight && doc().documentElement.scrollWidth <= 1250, '桌面宽度');
  click('#nextMonth');
  click('[data-date="2024-03-01"]');
  await until(() => day() === oldDay, '点日历');
  // Simulate a second client's edit on the same account.
  await request('journal/' + oldDay, { title:'', content:'另一台设备', ifVersion:null }, 'PUT');
  type('本页');
  click('#save');
  await until(() => !q('#compare').hidden, '冲突保护');
  click('#compare');
  check(q('#remoteText').textContent === '另一台设备' && q('#mineText').textContent === '本页', '对照两版');
  click('#useMine');
  await saved();
  check((await request('journal?date=' + oldDay)).entry.content === '本页', '确认覆盖');
  const originalFetch = frame.contentWindow.fetch;
  frame.contentWindow.fetch = () => Promise.reject(Error('offline'));
  type('断网改动');
  click('#prevDay');
  await until(() => !q('#retry').hidden && !q('#content').readOnly, '离线保留');
  check(day() === oldDay && q('#content').value === '断网改动', '保存失败不换日');
  frame.contentWindow.fetch = originalFetch;
  click('#retry');
  await saved();
  const key = 'wf_journal_pending_v1:' + owner + ':' + oldDay;
  check(sessionStorage.getItem(key) === null, '写入成功清除暂存');
  click('#more');
  click('#remove');
  click('#confirmDelete');
  await until(() => !q('#content').value && !q('#content').readOnly, '删除日记');
  check(q('#saved').textContent === '已删除', '保留删除结果提示');
  check(!(await request('journal?date=' + day())).entry, '删除后重新读取');
  check(!(await request('journal/' + day() + '/versions')).versions.length, '删除关联版本');
  const local = await new Promise((resolve, reject) => {
    const req = indexedDB.open('wf_studio_v1', 1);
    req.onupgradeneeded = () => {
      for (const name of ['index', 'works']) req.result.createObjectStore(name, { keyPath:['owner','id'] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const tx = local.transaction(['index','works'], 'readwrite');
  for (const identity of [owner, 'guest']) {
    const entry = { owner:identity, id:'local1', title:'旧日记', words:3, kind:'journal', updatedAt:1 };
    tx.objectStore('index').put(entry);
    tx.objectStore('works').put({ ...entry, pages:[{ title:'', text:'本机稿' }] });
  }
  await new Promise(resolve => { tx.oncomplete = resolve; });
  local.close();
  click('#more');
  click('#importMore');
  await until(() => q('#localList button'), '本机列表');
  check(q('#localList').childElementCount === 1, '访客日记不会被列出');
  click('#localList button');
  await until(() => !q('#preview').hidden, '本机预览');
  check(!(await request('journal?date=' + oldDay)).entry, '确认前未上传');
  click('#use');
  await saved();
  check((await request('journal?date=' + oldDay)).entry.content === '本机稿', '主动导入');
  click('#today');
  await until(() => day() === today, '回到今天');
  check(q('#content').value === '第一版，\n明天见。', '当天内容未受影响');
  frame.contentWindow.dispatchEvent(new Event('wf-account-check'));
  check(q('#journal').hidden && !q('#content').value && !q('#title').value, '切换账号时清空编辑器');
}

async function main() {
  const db = new Database(':memory:');
  runMigrations(db);
  const root = path.resolve(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-journal-ui-'));
  const app = express();
  let chrome, exit, timer, server, backend;
  try {
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    app.post('/result', express.json(), (req, res) => { res.sendStatus(204); finish(req.body); });
    app.get('/journal.html', (_, res) => res.type('html').send(fs.readFileSync(path.join(root, 'journal.html'), 'utf8')
      .replace('<head>', '<head><script src="/local.js"></script>')));
    app.get(/^\/(?:journal|site-config|site-tokens|comma-shell)\.(?:js|css)$|^\/docs\/brand\/marks\/wf-comma\.(?:woff2|svg)$/, (req, res) => res.sendFile(root + req.path));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    backend = createApp({ db, aiProvider:{ name:'test' }, requireRegisterEmail:false, requireEmailBinding:false,
      corsOrigin:origin }).listen(0, '127.0.0.1');
    await once(backend, 'listening');
    const api = 'http://127.0.0.1:' + backend.address().port;
    app.get('/local.js', (_, res) => res.type('js').send('window.WF_API_BASE=' + JSON.stringify(api)));
    app.get('/', (_, res) => res.type('html').send('<!doctype html><meta charset="utf-8"><iframe width="320" height="760"></iframe>' +
      '<script>(' + exercise.toString() + ')(' + JSON.stringify(api) + ').then(()=>({ok:true}),e=>({error:e.stack}))' +
      '.then(data=>fetch("/result",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}))</script>'));
    const bin = process.env.CHROME_BIN || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
    chrome = spawn(bin, ['--headless', '--disable-background-networking', '--no-first-run', '--window-size=1440,900',
      '--user-data-dir=' + dir, origin], { stdio:'ignore' });
    exit = once(chrome, 'exit');
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Chrome 测试超时')), 45000); });
    const result = await Promise.race([done, timeout, exit.then(() => { throw Error('Chrome 提前退出'); })]);
    if (!result.ok) throw Error(result.error);
    console.log('journal UI browser test passed (320px + 1250px, cross-origin API)');
  } finally {
    clearTimeout(timer);
    if (chrome?.pid && chrome.exitCode === null) { chrome.kill(); await exit; }
    for (const listener of [server, backend]) {
      if (listener) { listener.closeAllConnections(); await new Promise(resolve => listener.close(resolve)); }
    }
    db.close();
    fs.rmSync(dir, { recursive:true, force:true, maxRetries:3 });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
