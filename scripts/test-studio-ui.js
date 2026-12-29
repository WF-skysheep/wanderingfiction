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
  function selectFile(file) {
    const files = new DataTransfer();
    files.items.add(file);
    q('#archiveFile').files = files.files;
    q('#archiveFile').dispatchEvent(new Event('change'));
  }

  await load('/studio.html?resume=book');
  check(q('#startRelay').hidden && !q('#text').value, '第一次写作直达空白稿');
  check(q('header a[href="./home.html"]') && q('header a[href="./study.html"]'), '首页和书房直达');
  const checkTools = () => check(q('#deskName').offsetWidth > 0 &&
    [...doc().querySelectorAll('#studio header :is(a,button)')].filter(el => el.offsetWidth)
      .every(el => el.scrollWidth <= el.clientWidth && el.offsetHeight >= 44) &&
    doc().documentElement.scrollWidth <= 320, '手机显示工作区名称，工具文字不挤出点击区域');
  checkTools();
  type('#title', '回忆之书，1st');
  const manuscript = '窗台，鸟。'.repeat(20999) + '窗[.*]';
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
  check(q('#startRelay').offsetHeight >= 44 && doc().documentElement.scrollWidth <= 320, '长稿接力入口适配手机');
  click('#startRelay');
  check(q('#excerpt').value === manuscript.slice(caret, caret + 2), '默认只复制选中的正文');
  type('#excerpt', manuscript);
  check(q('#copyOpening').disabled, '超长私稿不能直接带进开篇');
  type('#excerpt', '🌙'.repeat(6001));
  check(q('#copyOpening').disabled, '和站内开篇采用相同的有效字符上限');
  type('#excerpt', '只复制这一句。');
  Object.defineProperty(frame.contentWindow.navigator, 'clipboard', { value: {
    writeText: async () => { throw Error('unavailable'); },
  }});
  click('#copyOpening');
  await until(() => !q('#manualOpening').hidden, '剪贴板不可用时可手动复制');
  check(q('#excerpt').selectionStart === 0 && q('#excerpt').selectionEnd === q('#excerpt').value.length, '手动复制选中副本');
  click('#close');
  await until(() => !q('#excerpt').value, '关闭后清空接力预览');
  check(q('#text').value === manuscript, '不修改私稿');
  click('#focusMode');
  check(doc().documentElement.dataset.wfFocus === 'true' && !q('.cf-comma').offsetWidth, '专注不打扰');
  const glyph = () => frame.contentWindow.getComputedStyle(q('#text')).fontFamily.split(',')[0].replaceAll('"', '');
  const faces = await doc().fonts.load('400 24px "WF Comma Ink"', '，,');
  check(glyph() === 'WF Comma Ink' && faces.length === 1 && faces[0].status === 'loaded', '专注使用与正文同色的品牌逗号');
  click('#focusMode');
  check(glyph() === 'WF Comma', '退出专注恢复红色逗号');

  click('[data-open=materials]');
  type('[data-field=outline]', '大纲');
  type('#chapterMemo', '未公开提要');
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
  click('[data-open=chapters]');
  await until(() => q('#chapters .row'), '打开跨章查找');
  type('#chapterQuery', '窗台');
  check(doc().querySelectorAll('#chapters .row').length === 32 && !q('#moreMatches').hidden, '长文查找按需分页');
  click('#moreMatches');
  check(doc().querySelectorAll('#chapters .row').length === 64, '继续查找');
  type('#chapterQuery', '第二');
  check(q('#chapters mark')?.textContent === '第二', '查找章名');
  type('#chapterQuery', '[.*]');
  check(q('#chapters mark')?.textContent === '[.*]' && q('#moreMatches').hidden, '按字面查找符号');
  click('#chapters .row button');
  check(q('#text').value === manuscript && q('#text').selectionStart === manuscript.length - 4 &&
    q('#text').selectionEnd === manuscript.length && q('#text').scrollTop > 500, '跨章选中并滚动到该句');
  await wait(80);
  q('#text').setSelectionRange(manuscript.length - 4, manuscript.length, 'backward');
  q('#text').dispatchEvent(new Event('select'));
  click('[data-open=options]');
  type('#author', '本机笔名');
  type('#goal', '150000');
  const win = frame.contentWindow;
  const files = [];
  const originalURL = win.URL.createObjectURL, originalClick = win.HTMLAnchorElement.prototype.click;
  win.URL.createObjectURL = blob => { files.push({ blob }); return 'blob:local'; };
  win.HTMLAnchorElement.prototype.click = function () { files.at(-1).name = this.download; };
  click('#export');
  click('#exportAll');
  click('#exportArchive');
  await until(() => files.length === 3, '生成备份');
  win.URL.createObjectURL = originalURL;
  win.HTMLAnchorElement.prototype.click = originalClick;
  check(!(await files[0].blob.text()).includes('大纲') && (await files[1].blob.text()).includes('大纲'), '素材按选择导出');
  check(!(await files[0].blob.text()).includes('未公开提要') && (await files[1].blob.text()).includes('未公开提要'), '备忘随素材导出');
  const backup = new File([files[2].blob], files[2].name);
  const json = await backup.text();
  const portable = JSON.parse(json);
  check(backup.name.endsWith('.wf.json') && portable.versions.length >= 2 &&
    !/"(owner|id|revision|labels|updatedAt|snapshot)":/.test(json), '备份只含正文、素材、位置和版本，无账号标识');
  check(portable.draft.pages[0].direction === 'backward', '选区方向进入备份');
  check(q('#drawer').scrollWidth <= 320, '导出窄屏布局');
  click('#close');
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
  check(q('#startRelay').hidden, '日记默认只能私人保存');
  await load('/studio.html?resume=book');
  check(!q('#text').value && !q('#title').value, '没有自己的书稿时不打开别人的私稿或自己的日记');
  await load('/studio.html?resume=journal');
  check(q('#text').value === '访客稿' && q('#practiceLink').getAttribute('href').includes('next=practice'), '按类型继续访客日记');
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
  await load('/studio.html?resume=book');
  check(q('#text').value === '保留我的副本', '按最近编辑时间恢复书稿，不受后来浏览旧稿影响');
  await load('/studio.html?new=1');
  check(!q('#text').value && !q('#title').value, '仍可明确另开白纸');
  await load('/studio.html?library=1');
  await until(() => q('#drawer[open] #library .row'), '全部私稿入口');
  check(doc().querySelectorAll('#library .row').length === 2, '原稿和副本仅出现在本账号目录');
  click('#importFile');
  selectFile(new File(['{"format":"WanderingFiction/1","draft":{}}'], 'bad.wf.json'));
  await until(() => q('#importMessage').textContent.includes('不完整'), '损坏备份拒绝导入');
  check(q('#confirmImport').hidden && metadata('writer').length === 2, '拒绝时不写入');
  selectFile(backup);
  await until(() => !q('#importPreview').hidden, '预览新稿');
  check(q('#importPreview').textContent.includes('2 节'), '确认前显示章节和版本');
  click('#cancelImport');
  check(metadata('writer').length === 2, '取消不写入');
  click('#importFile');
  selectFile(backup);
  await until(() => !q('#confirmImport').hidden, '再次选择相同文件');
  click('#confirmImport');
  click('#confirmImport');
  await until(() => !q('#drawer').open && metadata('writer').length === 3, '仅导入一份');
  const newUrl = frame.contentWindow.location.href;
  check(newUrl !== writerUrl && q('#text').value === manuscript && q('#author').value === '本机笔名' &&
    q('#goal').value === '150000' && q('#chapterMemo').value === '未公开提要' && q('[data-field=outline]').value === '大纲', '导入书稿、署名、素材与目标');
  await load(newUrl);
  check(q('#text').selectionDirection === 'backward' && q('#text').selectionEnd === manuscript.length, '恢复导入的选区');
  click('#saved');
  await until(() => doc().querySelectorAll('#history .row').length === portable.versions.length, '保留所有版本');
  click('#history .row:last-child button');
  await until(() => !q('#review').hidden, '查看导入的初稿');
  click('#restore');
  await until(() => !q('#drawer').open && !q('#author').value, '恢复导入稿的初稿');
  check(frame.contentWindow.location.href === newUrl, '恢复历史仍属于新稿');
  await load(writerUrl);
  check(q('#text').value === '另一页写完的版本', '导入与历史恢复不影响源稿');
  click('[data-open=library]');
  click('#importFile');
  selectFile(new File(['\uFEFF外来\r\n稿件，🌙<b>'], '月亮.txt'));
  await until(() => !q('#confirmImport').hidden, '读取 UTF-8 TXT');
  click('#confirmImport');
  await until(() => !q('#drawer').open && metadata('writer').length === 4, '纯文本作为新稿保存');
  check(q('#title').value === '月亮' && q('#text').value === '外来\n稿件，🌙<b>' && metadata('writer')[0].words === 9, '换行、标点和字数');
  click('[data-open=library]');
  click('#importFile');
  selectFile(backup);
  await until(() => !q('#importPreview').hidden, '切换前临时预览');
  await relog('guest');
  frame.contentWindow.dispatchEvent(new Event('wf-account-check'));
  await until(() => q('#studio').hidden && !q('#drawer').open && q('#confirmImport').hidden, '切换身份清空导入预览');
  check(metadata('guest').length === 0, '不向其他账号导入');
  await relog('writer');
  await load('/studio.html?resume=note');
  type('#text', '第一条灵感');
  await saved();
  await load('/studio.html?resume=book');
  check(q('#title').value === '月亮' && q('#text').value.includes('外来'), '最近编辑的灵感不影响写作');
  let copy;
  Object.defineProperty(frame.contentWindow.navigator, 'clipboard', { value: {
    writeText: async value => { copy = value; },
  }});
  click('#startRelay');
  check(!copy && q('#excerpt').value === q('#text').value, '确认复制前只预览当前章');
  type('#excerpt', '只保留这段。');
  click('#copyOpening');
  await until(() => q('#composer'), '打开标准开篇');
  check(copy === '只保留这段。' && doc().location.search === '?openOpening=1', '只复制核对过的正文，地址不含私稿');
  await load('/studio.html?resume=note');
  check(q('#text').value === '第一条灵感', '回到灵感时恢复原文');
  await load('/studio.html?kind=note');
  check(!q('#text').value, '仍可另写一条灵感');
  await until(() => q('#ideaList a'), '空白笔记旁显示旧笔记');
  check(q('#deskName').textContent === '灵感笔记' && q('#chapter').hidden && q('#makeBook').disabled, '空白笔记有独立编辑界面');
  const amount = metadata('writer').length;
  click('#categories button:nth-child(3)');
  await wait(300);
  check(metadata('writer').length === amount, '只选分类不产生空笔记');
  type('#text', '雨后车站 <i>末班车</i>');
  click('#nextIdea');
  await until(() => !q('#text').value && doc().querySelectorAll('#ideaList a').length === 2, '快捷连记前写入上一则笔记');
  check(!JSON.stringify(metadata('writer')).includes('末班车') && !q('#ideaList i'), '无题笔记仅在当前页面显示正文预览，按文字渲染');
  type('#ideaSearch', '末班车');
  check(doc().querySelectorAll('#ideaList a').length === 1, '正文检索');
  const station = q('#ideaList a').href;
  const filter = value => {
    q('#ideaFilter').value = value;
    q('#ideaFilter').dispatchEvent(new Event('change'));
  };
  filter('人物');
  check(!q('#ideaList a') && q('#ideaList button'), '分类与搜索可以叠加');
  click('#ideaList button');
  check(doc().querySelectorAll('#ideaList a').length === 2, '重置筛选');
  await load(station);
  check(q('#categories [aria-pressed=true]').textContent === '场景', '重新进入保留分类');
  type('#title','站台');
  type('#text','雨后的车站');
  click('#makeBook');
  await until(() => q('#deskName')?.textContent === '独自写作' && !q('#studio').hidden, '另存小说');
  check(q('#title').value === '站台' && q('#text').value === '雨后的车站' && doc().location.href !== station &&
    !q('#startRelay').hidden, '小说和笔记使用独立 ID');
  const novel = doc().location.href;
  type('#chapter','月台');
  type('#chapterMemo','下次从站长的视角写');
  type('#goal','10');
  check(q('#goalProgress').value === 5 && q('#goalText').textContent.includes('5'), '备忘不计入目标');
  click('#newChapter');
  check(q('#text').readOnly && q('#newChapter').disabled, '检查点写入期间保护旧章');
  click('#newChapter');
  await until(() => q('#chapterList').children.length === 2 && !q('#text').readOnly, '侧栏新章节');
  check(!q('#text').value && !q('#chapterMemo').value, '每章备忘独立');
  type('#text','灯光熄灭');
  type('#chapterMemo','还剩最后一班车');
  click('#chapterList button:first-child');
  check(q('#chapterMemo').value.includes('站长') && q('#text').value === '雨后的车站', '切章恢复各自正文与备忘');
  await saved();
  await load(novel);
  check(q('#chapterMemo').value.includes('站长') && doc().documentElement.scrollWidth <= 1280, '刷新后本章仍可继续');
  q('#text').setSelectionRange(1,3);
  click('#showIdeas');
  await until(() => q('#ideaList button')?.textContent.includes('站台'), '在稿件中找笔记');
  click('#quickIdea');
  check(q('#quickText').value === '后的', '选区直接摘为一条灵感');
  type('#quickText','夜色');
  click('#saveQuick');
  await until(() => q('#ideaList button')?.textContent.includes('夜色'), '不中断正文即可记录新灵感');
  check(q('#text').value === '雨后的车站', '随手记不改动当前正文');
  click('#ideaList button');
  click('#putText');
  await until(() => q('#text').value === '雨后的夜色车站', '有选区时在选区后插入，保留原文');
  await saved();
  click('#ideaList button');
  click('#putMaterial');
  await until(() => q('[data-field=notes]').value === '夜色', '灵感收进当前稿的素材');
  await saved();
  click('#saved');
  await until(() => q('#history').textContent.includes('插入灵感前') && q('#history').textContent.includes('收进素材前'), '两次摘用前均可还原');
  click('#close');
  await load(station);
  check(q('#text').value === '雨后的车站' && q('#title').value === '站台', '改写小说不动原笔记');
  frame.width = '320';
  await until(() => q('#mobileNotes').offsetWidth > 0, '窄屏笔记入口');
  checkTools();
  click('#mobileNotes');
  await until(() => q('#compactShelf #ideaList a'), '窄屏共用笔记列表');
  check(q('#drawer').scrollWidth <= 320 && doc().documentElement.scrollWidth <= 320, '笔记不横向溢出');
  click('#close');
  await load(novel);
  click('#mobileChapters');
  await until(() => q('#compactShelf #chapterList button'), '窄屏章节目录');
  click('#chapterList button:last-child');
  check(!q('#drawer').open && q('#chapterMemo').value === '还剩最后一班车' && q('#text').value === '灯光熄灭', '手机切章后直接回正文');
  await saved();
  await relog('guest');
  await load('/studio.html?kind=note');
  click('#mobileNotes');
  await until(() => q('#ideaList').textContent.includes('还没有灵感笔记'), '访客不能检索账号笔记');
  check(!q('#ideaList a'), '访客不展示作者正文预览');

  // Use a legacy IDB record with no account-sync flag. A signed-in reader must
  // opt in before any of its contents go to the server.
  peer.remove();
  await relog('writer');
  const legacy = crypto.randomUUID(), path = '/wf/api/studio/' + legacy;
  await new Promise((resolve, reject) => {
    const open = indexedDB.open('wf_studio_v1');
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(['works','index'], 'readwrite');
      const row = { id:legacy, owner:'writer', kind:'note', title:'本机旧笔记', updatedAt:Date.now() };
      tx.objectStore('works').add({ ...row, author:'', goal:0, revision:1, snapshot:0, category:'对白',
        pages:[{ title:'', text:'旧句', words:2 }], active:0, materials:{} });
      tx.objectStore('index').add({ ...row, words:2, chapters:1 });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  });
  const legacyUrl = '/studio.html?id=' + legacy;
  const serverCopy = async () => (await (await fetch(path)).json()).entry;
  await load(legacyUrl);
  type('#text', '本机旧句');
  await saved();
  check(q('#saved').textContent.includes('本机') && !await serverCopy(), '旧稿不会自动进入账号');
  click('[data-open=options]');
  click('#enroll');
  const synced = () => until(() => q('#saved').textContent.includes('已存账号') && !q('#drawer').open, '等待账号回执');
  await synced();
  check((await serverCopy()).draft.pages[0].text === '本机旧句', '确认后同步旧稿');
  type('#text', '手动存下的第二句');
  await synced();
  click('#saved');
  await until(() => q('#history .row'), '本机版本');
  click('#freeze');
  await until(() => q('#history').textContent.includes('手动保存') && !q('#freeze').disabled, '冻结账号版本');
  click('#close');
  type('#text', '最新的第三句');
  await synced();

  // Only this disposable browser profile is cleared. The next visit must
  // recover the note, category and prior checkpoint from the account alone.
  await load('/wf.html', '#composer');
  await new Promise((resolve, reject) => {
    const reset = indexedDB.deleteDatabase('wf_studio_v1');
    reset.onsuccess = resolve;
    reset.onerror = () => reject(reset.error);
  });
  localStorage.removeItem('wf_studio_index_v1:writer');
  await load(legacyUrl);
  check(q('#text').value === '最新的第三句' && q('#categories [aria-pressed=true]').textContent === '对白', '新浏览器读取账号笔记');
  click('#saved');
  await until(() => q('#history').textContent.includes('手动保存'), '跨设备手动版本');
  click('#history .row:first-child button');
  await until(() => !q('#review').hidden, '读取云端历史');
  check(q('#review pre').textContent.includes('手动存下的第二句'), '账号版本正文正确');
  click('#restore');
  await until(() => q('#text').value === '手动存下的第二句', '恢复跨设备历史');
  await synced();
  const remote = await serverCopy();
  check(remote.draft.pages[0].text === '手动存下的第二句', '恢复后再次同步');
  Object.assign(remote.draft.pages[0], { text:'另一台设备', start:5, end:5 });
  const response = await fetch(path, { method:'PUT', headers:{ 'Content-Type':'application/json', 'X-WF-Account':'writer' },
    body:JSON.stringify({ ifVersion:remote.version, draft:remote.draft }) });
  check(response.ok, '另一台设备提交修改 ' + response.status);
  type('#text', '保住这台设备的稿件');
  await until(() => !q('#keepCopy').hidden, '服务器冲突时保留本机文字');
  click('#keepCopy');
  await until(() => !doc().location.href.includes(legacy), '冲突副本获得独立 ID');
  await synced();
  check(q('#text').value === '保住这台设备的稿件' && (await serverCopy()).draft.pages[0].text === '另一台设备', '两份各自保留');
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
  for (const asset of ['studio.js', 'studio-archive.js', 'studio-sync.js', 'studio.css', 'site-config.js', 'site-tokens.css', 'comma-shell.css',
    'docs/brand/marks/wf-comma.woff2', 'docs/brand/marks/wf-comma-ink.woff2', 'docs/brand/marks/wf-comma.svg']) {
    app.get('/' + asset, (_, res) => res.sendFile(path.join(root, asset)));
  }
  app.get('/wf.html', (_, res) => res.type('html').send('<form id="composer"></form>'));
  const db = new (require('better-sqlite3'))(':memory:');
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users(id) VALUES('writer')");
  db.exec(fs.readFileSync(path.join(root, 'aliyun-backend/migrations/013_private_studio.sql'), 'utf8'));
  const writes = [];
  app.use('/wf/api/studio', express.json({ limit:'4mb' }), (req, res, next) => {
    if (actor !== 'writer' || req.method !== 'GET' && req.get('X-WF-Account') !== actor) {
      writes.push(req.method + ' ' + req.path);
      return res.sendStatus(401);
    }
    req.user = { id:actor };
    res.set('X-WF-Account', actor);
    next();
  });
  const pass = (req, res, next) => next();
  require('../aliyun-backend/routes/studio').registerStudioRoutes(app, { db, requireAuth:pass, writingWriteLimiter:pass });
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
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('书房测试超时')), 60000); });
    const result = await Promise.race([done, timeout, exited.then(() => { throw Error('Chrome 提前退出'); })]);
    if (!result.ok) throw Error(result.error);
    if (writes.length) throw Error('意外的稿件网络请求 ' + writes.join(', '));
    console.log('studio UI browser test passed (320px + 1280px, 105000 chars, chapter memos, note capture and reuse, kind resume, relay copy, search, backup round trip, history, offline, account isolation, legacy opt-in, fresh device, remote history, cloud conflict)');
  } finally {
    db.close();
    clearTimeout(timer);
    if (chrome?.pid && chrome.exitCode === null) { chrome.kill(); await exited; }
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
