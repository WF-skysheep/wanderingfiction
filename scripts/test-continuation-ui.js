// Run with CHROME_BIN=/path/to/chromium node scripts/test-continuation-ui.js.
// The isolated fixture loads the actual wf markup, stylesheet and script. Only loopback is used, without a login.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runNovelUi = require('./run-novel-ui');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const html = read('wf.html');
assert.ok(!/collaborationReviewsPanel|revisionOpenReviews/.test(html), 'retired panels are absent');
for (const asset of ['wf.css?v=67','wf.js?v=94-journal','comma-shell.css?v=6','comma-novel.css?v=7']) {
  assert.ok(html.includes(`./${asset}"`), asset+' cache version');
}
const before = `window.WF_SITE_CONFIG = {getApiBases: () => ['']};
window.fetch = async () => ({ok:true, headers:new Headers({'Content-Type':'application/json'}), json:async()=>({loggedIn:false})});`;
async function browserTest() {
  const eq = (a, b, label) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(label + ': ' + JSON.stringify(a)); };
  const ok = (value, label) => { if (!value) throw Error(label); };
  eq(innerWidth, Number(frameElement.width), 'actual CSS viewport width');
  const user = { id: 'reader', role: 'admin', username: 'reader' };
  state.user = user; authVisible(true);
  const p = { id: 'p', name: '作品', creatorId: 'reader', status: 'completed', continuations: [
    { id: 'a', authorId: 'writer', content: '开篇', authorName: '甲' },
    { id: 'b', authorId: 'reader', content: '续写', authorName: '乙' },
  ] };
  const posts = [], reads = [];
  const threads = {
    a: [{id:'root',content:'<b>亮点</b>',authorName:'甲',canDelete:false},
      {id:'own',content:'我写的旧评',authorName:'读者',canDelete:true},
      {id:'child',content:'接上一条',parentId:'own',authorName:'甲',canDelete:false},
      {id:'long',content:'长评'.repeat(400),authorName:'乙',canDelete:false}],
    b: [{id:'other',content:'另一段',authorName:'乙',canDelete:false}],
  };
  function seedSummary(line) {
    const items = threads[line.id], roots = items.filter(item => !item.parentId);
    const excerpt = ({id,parentId,content,authorName,createdAt,deleted}) => ({id,parentId,content:content.slice(0,80),authorName,createdAt,deleted:!!deleted});
    line.commentCount = items.filter(item => !item.deleted).length;
    line.rootCommentCount = roots.length;
    line.commentPreview = roots.slice(0,2).map(item => {
      const children = items.filter(row => row.parentId === item.id);
      return {...excerpt(item), replyCount:children.length, replyPreview:children.slice(0,2).map(excerpt)};
    });
  }
  p.continuations.forEach(seedSummary);
  const data = { authorId: 'reader', authorName: '甲', projectName: '作品', continuationSeq: 2,
    canEdit: true, revisionCount: 2, currentContent: '最新版本', revisions: [
      { id: 'r2', note: '第二次', editorName: '作者' }, { id: 'r1', note: '第一次', editorName: '作者' },
    ] };
  let fail = false;
  const deletes = [];
  api = async (url, options = {}) => {
    if (options.method === 'DELETE') {
      deletes.push(url);
      if (fail) throw Error('暂时无法删除');
      const ids = url.split('/');
      const item = threads[ids.at(-3)]?.find(item => item.id === ids.at(-1));
      if (!item?.canDelete || item.deleted) throw Error('不可删除');
      const rows = threads[ids.at(-3)];
      if (rows.some(row => row.parentId === item.id)) Object.assign(item, {deleted:true, canDelete:false, content:''});
      else rows.splice(rows.indexOf(item),1);
      return {};
    }
    if (url === '/projects/p/collaboration') return { collaboration: {reviews: [{id: 'old', continuationId:'a', continuationSeq:1}]} };
    if (url.endsWith('/comments')) {
      if (fail) throw Error('网络异常');
      const comments = threads[url.split('/').at(-2)];
      if (options.method === 'POST') {
        const { requestId, ...body } = options.body;
        ok(/^[a-f0-9]{32}$/.test(requestId), 'comment includes a replay identifier');
        posts.push([url, body]); comments.push({id: 'new' + posts.length, authorName:'读者', canDelete:true, ...body});
        return {id: 'new' + posts.length};
      }
      reads.push(url); return {comments: structuredClone(comments), continuationSeq: url.includes('/b/') ? 2 : 1};
    }
    if (url.endsWith('/revisions')) {
      if (options.method === 'POST') { posts.push([url, options.body]); return {revisionId:'saved'}; }
      return { revisionContext: data };
    }
    if (url.endsWith('/revisions/r1')) return {revision: {beforeContent:'最初正文', afterContent:'中间版本'}};
    return {};
  };
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const answer = async (accept = true) => {
    const dialog = el('storyConfirm');
    ok(dialog.open && document.activeElement.value === 'cancel', 'safe default for an in-page confirmation');
    const closed = new Promise(resolve => dialog.addEventListener('close', resolve, {once: true}));
    dialog.querySelector(accept ? '#storyConfirmAccept' : '[value="cancel"]').click();
    await closed;
    await tick();
    ok(!dialog.open && !el('storyConfirmPreview').textContent, 'closed confirmation drops the private excerpt');
  };
  const loneProject = {...p, id:'fresh', continuations:['grid','small'].map(id => ({...p.continuations[0],id}))};
  threads.grid = ['A','B','C'].flatMap(id => [id,id+'1',id+'2',id+'3'].map((key,i) =>
    ({id:key,parentId:i ? id : null,createdAt:i ? '2026-12-03 23:15:09' : '2026-12-02 09:31:54',authorName:'读者',content:'【'+key+'】'})));
  threads.small = [{id:'withdrawn',content:'',deleted:true},{id:'gone',parentId:'withdrawn',content:'',deleted:true},
    {id:'grand',parentId:'gone',content:'仍可阅读'},{id:'second',parentId:'withdrawn',content:'第二条回复'},
    {id:'other-root',content:'第二根'}].map(item => ({authorName:'读者',...item}));
  loneProject.continuations.forEach(seedSummary);
  state.projects = [loneProject]; state.selectedProjectId = 'fresh'; renderSelectedProjectDetail();
  const firstPaint = host => {
    const tree = host.querySelector('[data-thread-line="grid"]');
    const has = id => tree.innerText.includes('【'+id+'】');
    for (const id of ['A','A1','B','B2']) {
      const time = tree.querySelector(`[data-comment-id="${id}"] time`);
      const stamp = threads.grid.find(row => row.id === id).createdAt;
      ok(time?.getBoundingClientRect().width > 0 && time.innerText === stamp.slice(0,16), 'visible publication time for '+id);
    }
    for (const id of ['A','A1','A2','B','B1','B2']) ok(has(id), 'first paint contains '+id);
    for (const id of ['C','A3','B3']) ok(!has(id), 'first paint excludes '+id);
    return {tree,has};
  };
  const checkSmall = host => {
    const tree = host.querySelector('[data-thread-line="small"]');
    ok(!tree.querySelector('[data-thread-toggle], [data-replies-toggle]'), 'exactly two roots and replies need no disclosure');
    ok(tree.innerText.includes('评论已删除') && tree.innerText.includes('第二条回复'), 'withdrawn root and direct child visible initially');
  };
  firstPaint(el('projectDetail')); checkSmall(el('projectDetail'));
  const fresh = firstPaint(el('projectDetail'));
  const reader = el('readerBody');
  const readApi = api, readerRequests = [];
  api = (url,...args) => { readerRequests.push(url); return readApi(url,...args); };
  openReader('fresh');
  const pureReader = authors => {
    eq([...reader.children].map(node => [node.tagName,node.textContent]), authors
      ? [['P','开篇'],['SPAN','甲'],['P','开篇'],['SPAN','甲']] : [['P','开篇'],['P','开篇']], 'reader contains only prose and optional author marks');
    ok(!reader.querySelector('button, [data-thread-line], [data-reader-comments], article'), 'reader has no comment controls');
  };
  pureReader(false); el('readerAuthorToggle').click(); pureReader(true);
  el('readerFontUp').click(); el('readerFontDown').click(); el('readerShell').dispatchEvent(new Event('scroll'));
  el('readerAuthorToggle').click(); pureReader(false); closeReader(); await tick();
  const book = {...p, id:'reader-test', continuations:Array.from({length:10}, (_,i) => ({
    id:'segment-'+i, authorName:'甲', content:'<b>明月</b>\n' + '山色有无中。'.repeat(110) + '\n收尾',
  }))};
  const shell = el('readerShell');
  state.projects.push(book);
  const toc = () => el('readerTocButton').click();
  const paragraph = () => reader.querySelector('[data-segment="4"][data-paragraph="1"]');
  const top = () => paragraph().getBoundingClientRect().top - shell.getBoundingClientRect().top;
  const currentParagraph = () => reader.querySelector('p[aria-current="location"]');
  const marginMark = async (expected) => {
    const points = shell.querySelectorAll('.reader-comma:not([hidden])');
    eq(points.length, 1, 'one margin comma');
    eq(reader.querySelectorAll('p[aria-current="location"]').length, 1, 'one selected paragraph');
    ok(currentParagraph() === expected, 'correct paragraph marked');
    await Promise.all(points[0].getAnimations().map(animation => animation.finished));
    const box = points[0].getBoundingClientRect(), text = expected.getBoundingClientRect();
    ok(box.width >= 9 && box.height > box.width && box.left >= 0 && box.right < text.left &&
      box.top > text.top && box.bottom < text.bottom, 'comma in margin beside selected text');
  };
  openReader(book.id);
  await marginMark(reader.children[0]);
  reader.children[1].click();
  eq(savedPosition(book).paragraph, 1, 'click saves the exact paragraph within a continuation');
  await marginMark(reader.children[1]);
  el('readerFontUp').click();
  eq(readerPosition().paragraph, 1, 'pin reflows with the font');
  closeReader(); openReader(book.id);
  await marginMark(reader.children[1]);
  const selection = window.getSelection();
  selection.selectAllChildren(reader.children[0]);
  reader.children[0].click();
  eq(savedPosition(book).paragraph, 1, 'selecting text does not move the bookmark');
  selection.removeAllRanges();
  shell.scrollTop += 150;
  updateReaderProgress();
  ok(!readerPosition().pinned && readerPosition().offset > 0, 'scroll takes over from a pin');
  el('readerFontDown').click();
  toc(); el('readerStart').click(); closeReader();
  openReader(book.id);
  toc();
  eq(el('readerTocList').children.length,10,'one entry per continuation, not per line break');
  ok(!el('readerTocList').querySelector('b') && !reader.querySelector('b'), 'render excerpts as plain text');
  el('readerTocList').children[4].click();
  ok(!el('readerToc').open && el('readerLocation').textContent.includes('第 5 / 10 段'),'jump to chosen continuation');
  const jumpTop = shell.scrollTop;
  el('readerClose').scrollIntoView({block:'center'});
  eq(shell.scrollTop,jumpTop,'bringing toolbar controls into view cannot move the bookmark');
  shell.scrollTop += top() + 100;
  const inside = shell.scrollTop;
  const gap = paragraph().getBoundingClientRect().top - paragraph().previousElementSibling.getBoundingClientRect().bottom;
  if (gap > 4) {
    shell.scrollTop += top() - 12 - gap / 2;
    const between = shell.scrollTop;
    closeReader();
    openReader(book.id);
    ok(Math.abs(shell.scrollTop - between) <= 1, 'restore whitespace before a paragraph without skipping ahead');
    shell.scrollTop = inside;
  }
  const before = readerPosition();
  eq([before.id,before.paragraph],['segment-4',1],'long paragraph position');
  el('readerFontUp').click(); el('readerAuthorToggle').click();
  const after = readerPosition();
  ok(after.id === before.id && after.paragraph === 1 && Math.abs(after.offset-before.offset)<0.005,'font and author changes keep the text anchor');
  for (const width of ['300px', '']) {
    shell.style.width = width;
    window.dispatchEvent(new Event('resize'));
    const rotated = readerPosition();
    ok(rotated.id === before.id && rotated.paragraph === 1 && Math.abs(rotated.offset-before.offset)<0.01, 'resize keeps reading position');
  }
  const expected = top();
  closeReader();
  const saved = localStorage.getItem(readerKey(book));
  ok(saved && !saved.includes('山色'), 'local bookmark excludes prose');
  eq(lastReadId(),book.id,'remember only the latest work id for this account');
  ok(!el('recentRead').hidden && el('resumeLabel').textContent.includes('第 5 段'), 'lobby shows progress');
  book.continuations.push({...book.continuations[0],id:'new-ending'});
  state.user = {...user,id:'other',role:'user'};
  openReader(book.id);
  eq(lastReadId(),null,'latest work is isolated per account');
  eq(shell.scrollTop,0,'account isolation');
  ok(!el('readerExport').getClientRects().length && !el('readerCopy').getClientRects().length,'admin tools remain hidden');
  closeReader();
  state.user = user;
  openReader(book.id);
  ok(Math.abs(top()-expected)<2,'reopen after new segment preserves previous paragraph and offset');
  toc(); el('readerLatest').click();
  eq(readerPosition().id,'new-ending','jump to newest segment');
  shell.scrollTop = shell.scrollHeight;
  updateReaderProgress();
  ok(currentParagraph() === reader.querySelector('p:last-of-type'), 'finishing a book marks its final paragraph');
  closeReader();
  el('clearRecentRead').click();
  ok(!lastReadId() && el('recentRead').hidden && savedPosition(book).endId === 'new-ending', 'dismiss keeps story position');
  book.continuations.push({...book.continuations[0],id:'first-unread'}, {...book.continuations[0],id:'second-unread'});
  openReader(book.id);
  eq(readerPosition().id,'first-unread','start at first new segment after finishing previous version');
  toc(); el('readerStart').click(); closeReader();
  eq(localStorage.getItem(readerKey(book)),null,'from start clears bookmark');
  eq(lastReadId(),null,'from start removes shortcut');
  for (const invalid of ['invalid', saved]) {
    book.continuations = book.continuations.filter(line=>line.id!=='segment-4');
    localStorage.setItem(readerKey(book),invalid);
    openReader(book.id);
    eq(shell.scrollTop,0,'corrupt or deleted anchor resets safely');
    closeReader();
  }
  const short = { ...book, id:'short', status:'in_progress', continuations:[
    {id:'one',authorName:'甲',content:'乘舟。'}, {id:'two',authorName:'乙',content:'天亮了。'},
  ] };
  state.projects.push(short);
  openReader(short.id);
  eq(shell.scrollHeight,shell.clientHeight,'the short work fits without scrolling');
  ok(el('readerLocation').textContent.includes('第 2 / 2 段 · 100%'),'one screen includes the ending');
  closeReader();
  eq(savedPosition(short)?.endId,'two','remember a short work');
  ok(el('resumeLabel').textContent.includes('已读至最新'), 'recent reading indicates the current ending');
  openReader(short.id);
  reader.children[0].click();
  closeReader(); openReader(short.id);
  await marginMark(reader.children[0]);
  eq(readerPosition().id, 'one', 'manual choice survives even on a single screen');
  ok(reader.children[1].classList.contains('reader-author-mark'), 'credit between paragraphs');
  shell.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown',altKey:true,bubbles:true}));
  eq(savedPosition(short).id, 'two', 'keyboard skips author credits when bookmarking');
  closeReader();
  openReader(short.id); toc(); el('readerStart').click();
  ok(currentParagraph() === reader.children[0] && el('readerLocation').textContent.includes('第 1 / 2 段'),
    'restart and the detail action agree on the first paragraph');
  closeReader();
  eq(lastReadId(),null,'explicit restart clears even a short bookmark');
  openReader(short.id); closeReader();
  short.continuations.push({...book.continuations[0],id:'three'});
  eq(savedPosition(short).id,'three','short work resumes at the first new continuation');
  el('clearRecentRead').click();
  const search = value => {
    el('readerSearch').value = value;
    el('readerSearch').dispatchEvent(new Event('input'));
  };
  openReader(short.id);
  toc();
  const results = el('readerTocList');
  search('第２段');
  eq(results.children.length, 1, 'fullwidth segment number');
  eq(results.firstElementChild.dataset.jump, '1', 'correct jump');
  search('<b>明月</b>');
  ok(!results.querySelector('b') && results.querySelector('mark').textContent === '<b>明月</b>', 'excerpt safely escapes user text');
  search('山色');
  eq(results.children.length, 40, 'bounded rendering for common text');
  el('readerFindMore').click();
  eq(results.children.length, 80, 'more results without replacing previous hits');
  results.children[60].click();
  const highlight = reader.querySelector('mark');
  ok(highlight.textContent === '山色' && highlight.getBoundingClientRect().bottom <= shell.getBoundingClientRect().bottom, 'jump to the exact hit');
  const inView = () => highlight.isConnected &&
    highlight.getBoundingClientRect().top >= shell.getBoundingClientRect().top - 1 &&
    highlight.getBoundingClientRect().bottom <= shell.getBoundingClientRect().bottom + 1;
  const credits = () => reader.querySelectorAll('.reader-author-mark').length;
  const previousCredits = credits();
  el('readerAuthorToggle').click();
  ok(inView() && credits() === 3 - previousCredits, 'author credits preserve the matched paragraph');
  el('readerAuthorToggle').click();
  el('readerFontDown').focus();
  el('readerFontDown').click();
  ok(inView() && document.activeElement === el('readerFontDown'), 'font changes retain the match and toolbar focus');
  for (const width of ['300px', '']) {
    shell.style.width = width;
    window.dispatchEvent(new Event('resize'));
    ok(inView() && readerJump?.hit?.match === results.children[60].dataset.match, 'reflow keeps the explicit match');
  }
  el('readerFontUp').click();
  shell.scrollTop = 0;
  el('readerAuthorToggle').click();
  ok(!readerJump && shell.scrollTop === 0, 'scrolling away before the next frame cancels tracking the match');
  el('readerAuthorToggle').click();
  toc();
  eq(results.children.length, 80, 'reopen retains results');
  search('找不到的正文');
  ok(!results.children.length && el('readerFindStatus').textContent.includes('未找到'), 'empty results');
  el('readerFindClear').click();
  eq(results.children.length, 3, 'reset directory');
  closeReader();
  eq(el('readerSearch').value, '', 'no search text after closing');
  el('clearRecentRead').click();
  eq(readerRequests, [], 'reading, changing font, scrolling and toggling authors issue no requests'); api = readApi;
  eq(reads, [], '3×3 first paint issues no comments request');
  const rootsButton = () => fresh.tree.querySelector('[data-thread-toggle]');
  const branchButton = () => fresh.tree.querySelector('[data-replies-toggle="A"]');
  for (const button of [rootsButton(),branchButton()]) {
    ok(button.getBoundingClientRect().height >= 28 && parseFloat(getComputedStyle(button).fontSize) <= 13, 'small text retains a usable hit area');
  }
  branchButton().focus(); branchButton().click(); await tick();
  ok(document.activeElement === branchButton(), 'focus survives loading the selected branch');
  ok(fresh.has('A3') && !fresh.has('C') && !fresh.has('B3'), 'direct reply can expand without paragraph expansion');
  rootsButton().click(); await tick();
  ok(fresh.has('C') && fresh.has('A3') && !fresh.has('B3'), 'paragraph expansion preserves branch choices');
  rootsButton().click(); await tick();
  ok(!fresh.has('C') && fresh.has('A3') && !fresh.has('B3'), 'paragraph collapse also preserves branches');
  branchButton().click(); await tick(); firstPaint(el('projectDetail'));
  eq(reads.length,1,'repeated local toggles reuse the fetched thread');
  fresh.tree.closest('.line').querySelector('.line-actions .js-comment-line').click(); await tick();
  const gridModal = el('continuationComments');
  const modalIds = () => [...gridModal.querySelectorAll('article')].map(article => article.dataset.commentId);
  eq(modalIds(),['A','A1','A2','B','B1','B2'],'dialog starts with the same two layers');
  gridModal.querySelector('[data-replies-toggle="A"]').click();
  eq(modalIds(),['A','A1','A2','A3','B','B1','B2'],'dialog expands one branch without exposing the third root');
  gridModal.querySelector('[data-thread-toggle]').click();
  eq(modalIds(),['A','A1','A2','A3','B','B1','B2','C','C1','C2'],'dialog root expansion preserves branches');
  el('continuationCommentsModal').close();
  const smallTree = el('projectDetail').querySelector('[data-thread-line="small"]');
  smallTree.querySelector('[data-comment-open="gone"]').click(); await tick();
  const smallModal = el('continuationComments');
  smallModal.querySelector('[data-replies-toggle="gone"]').click();
  ok(smallModal.innerText.includes('仍可阅读') && !smallModal.querySelector('[data-comment-reply="gone"]'), 'withdrawn reply leads to live descendants but cannot be replied to');
  el('continuationCommentsModal').close();
  reads.length = 0;
  {
    const long = { ...p, id:'long-book', status:'in_progress', continuations:Array.from({length:21}, (_,i) => ({
      id:'line-'+i, authorId:user.id, authorName:'乙', content:'原文'+(i+1)
    })) };
    const savedRole = user.role;
    user.role = 'user';
    state.projects = [long]; state.selectedProjectId = long.id; renderSelectedProjectDetail();
    const section = el('projectDetail');
    eq(section.querySelectorAll('.line').length,10,'only render one group');
    ok(!section.querySelector('.js-del-line'),'non-final paragraph cannot be deleted');
    section.querySelector('[data-group-step="1"]').click();
    eq(section.querySelector('.js-comment-line').dataset.seq,'11','absolute segment numbering after group change');
    section.querySelector('[data-group-target]').click();
    eq(section.querySelector('.js-del-line').dataset.lineId,'line-20','owner can only delete the final segment');
    section.querySelector('.js-del-line').click();
    const warning = el('storyConfirm').textContent;
    await answer(false);
    ok(warning.includes('第 21 段') && warning.includes('原文21') && !deletes.length,'confirm exact text before deletion');
    openReader(long.id);
    toc();
    search('原文17');
    results.firstElementChild.click();
    ok(el('readerLocation').textContent.includes('第 17 / 21 段'), 'short segments near the bottom retain the selected number');
    el('readerAuthorToggle').click();
    el('readerFontDown').click();
    ok(el('readerLocation').textContent.includes('第 17 / 21 段'), 'reflow keeps the chosen number near the end');
    shell.style.maxHeight = '175px';
    window.dispatchEvent(new Event('resize'));
    const atShortHeight = shell.scrollTop;
    shell.style.maxHeight = '';
    ok(shell.scrollTop < atShortHeight, 'expanding the viewport clamps the old scroll offset');
    syncReaderViewport();
    window.dispatchEvent(new Event('resize'));
    ok(el('readerLocation').textContent.includes('第 17 / 21 段'), 'scroll before resize preserves the chosen segment');
    el('readerDetail').click();
    ok(!el('readerMask').open && document.activeElement.dataset.lineId === 'line-16', 'detail action focuses the exact segment across groups');
    const back = section.querySelector('.reader-return');
    ok(back && back.textContent.includes('第 17 段'), 'return action is scoped to the selected segment');
    back.click();
    ok(el('readerMask').open && reader.querySelector('mark').textContent === '原文17', 'return preserves the highlighted match');
    toc();
    el('readerLatest').click();
    el('readerClose').click();
    eq(section.querySelector('.line-number').textContent,'第 11 段','ordinary close must not move the underlying detail group');
    eq(reads, [], 'reader navigation never fetches comments');
    focusRelayTarget(long.id,'line-10');
    eq(section.querySelector('.line-number').textContent,'第 11 段','relay jumps across detail groups');
    const bounds = el('projectDetailPanel').getBoundingClientRect();
    for (const nav of section.querySelectorAll('.line-nav')) {
      const rect = nav.getBoundingClientRect();
      ok(nav.scrollWidth <= nav.clientWidth + 1 && rect.left >= bounds.left && rect.right <= bounds.right, 'group controls fit');
    }
    user.role = savedRole;
  }
  state.projects = [p]; state.selectedProjectId = 'p'; renderSelectedProjectDetail();
  const card = el('projectDetail');
  const panel = node => node.querySelector('[data-thread-line="a"]');
  const previews = node => [...panel(node).querySelectorAll('.comment-preview-item')];
  const checkPreview = node => {
    const rows = previews(node);
    eq(rows.length, 2, 'two previews visible immediately');
    ok(rows[0].textContent.includes('<b>亮点</b>') && rows[1].textContent.includes('我写的旧评'), 'first two root previews in conversational order');
    eq(getComputedStyle(rows[0]).webkitLineClamp,'2','preview limited to two lines');
    ok(panel(node).textContent.includes('4 条评论'), 'all live comments counted');
    const row = rows[1], rect = row.getBoundingClientRect();
    ok(rect.height > 0 && rect.height <= parseFloat(getComputedStyle(row).lineHeight)*2+1, 'visible preview never exceeds two lines');
    ok(rect.left >= 0 && rect.right <= innerWidth, 'preview fits viewport');
  };
  ok(panel(card), 'paragraph has inline preview'); checkPreview(card);
  eq(reads, [], 'no per-paragraph full fetch during first paint');
  const toggle = node => panel(node).querySelector('[data-thread-toggle]');
  ok(toggle(card), 'inline expand button'); toggle(card).click(); await tick();
  ok(!el('continuationCommentsModal').open && panel(card).textContent.includes('<b>亮点</b>'), 'expand full thread without a dialog');
  eq(toggle(card).getAttribute('aria-expanded'), 'true','expanded state');
  toggle(card).click(); eq(toggle(card).getAttribute('aria-expanded'), 'false','can collapse');
  ok(!panel(card).innerText.includes('长评'), 'full thread hidden upon collapse');
  toggle(card).click(); await tick();
  panel(card).querySelector('[data-comment-reply="root"]').click(); await tick();
  ok(el('continuationCommentsModal').open && el('continuationCommentLabel').textContent.includes('甲'), 'inline reply opens targeted form');
  el('continuationCommentsModal').close();
  eq(card.querySelectorAll('.js-comment-line').length, 2, 'opening and continuation have comments');
  eq(card.querySelectorAll('.js-revision-history').length, 2, 'history exists before any edits');
  eq([...card.querySelectorAll('.js-revise-line')].map(b => b.dataset.lineId), ['b'], 'admin cannot edit another author');
  card.querySelector('.js-comment-line').click(); await tick();
  ok(el('continuationCommentsModal').open, 'comment click opens the panel');
  const modalList = el('continuationComments');
  modalList.querySelector('[data-thread-toggle]').click();
  ok(modalList.textContent.includes('<b>亮点</b>'), 'literal user text');
  const send = async (text) => {
    el('continuationCommentContent').value = text;
    await el('continuationCommentForm').onsubmit({preventDefault(){}});
  };
  await send('新评论');
  ok(document.activeElement.dataset.commentId === 'new1', 'newly published row receives focus');
  ok(panel(card).innerText.includes('新评论') && panel(card).textContent.includes('5 条评论'), 'expanded detail refreshed after posting');
  toggle(card).click();
  eq(previews(card)[1].textContent,'读者：我写的旧评','new post does not displace early roots');
  eq(posts.at(-1), ['/projects/p/continuations/a/comments', {content:'新评论'}], 'top-level POST');
  el('continuationComments').querySelector('[data-comment-reply="root"]').click();
  await send('答复');
  ok(previews(card)[1].textContent.includes('我写的旧评') && !previews(card).some(row => row.textContent.includes('答复')), 'reply POST does not displace a root preview');
  eq(posts.at(-1)[1], {content:'答复',parentId:'root'}, 'reply POST');
  const replyCard = el('continuationComments').querySelector('[data-comment-reply="new2"]').closest('.is-reply');
  ok(replyCard.textContent.includes('回复 甲'), 'reply parent visible');
  ok(replyCard.querySelector('blockquote')?.textContent.includes('<b>亮点</b>'), 'reply identifies its parent text, not just an author');
  const ownDelete = node => node.querySelector('[data-comment-delete="own"]');
  ok(ownDelete(modalList) && !modalList.querySelector('[data-comment-delete="root"]'), 'only own comment has delete even for an admin');
  ownDelete(modalList).click();
  eq(el('storyConfirmPreview').textContent, '我写的旧评', 'preview only the targeted comment');
  await answer(false);
  ok(el('continuationCommentsModal').open && !deletes.length, 'cancel inside a thread without dismissing the discussion');
  ownDelete(modalList).click();
  const guardClosed = new Promise(resolve => el('storyConfirm').addEventListener('close', resolve, {once: true}));
  window.dispatchEvent(new Event('wf-account-check'));
  await guardClosed;
  ok(!el('storyConfirm').open && !deletes.length, 'account change cancels a pending deletion');
  fail = true; ownDelete(modalList).click(); await answer();
  ok(el('continuationCommentsStatus').textContent.includes('暂时无法删除') && !ownDelete(modalList).disabled, 'failed delete remains retryable');
  fail = false;
  el('continuationCommentsModal').close();
  toggle(card).click(); await tick();
  // A pending pre-delete GET must not resurrect the comment in the detail.
  const liveApi = api; let finishOldRead;
  api = (url, opts) => {
    if (!finishOldRead && !opts?.method && url.endsWith('/a/comments')) {
      const snapshot = structuredClone(threads.a);
      return new Promise(resolve => {finishOldRead = () => resolve({comments:snapshot});});
    }
    return liveApi(url, opts);
  };
  const staleRead = openComments('p','a');
  el('continuationCommentsModal').close();
  ownDelete(panel(card)).click(); await answer();
  finishOldRead(); await staleRead; api = liveApi;
  eq(deletes,Array(2).fill('/projects/p/continuations/a/comments/own'), 'scoped DELETE');
  {
    const thread = panel(card);
    ok(thread.innerText.includes('已删除') && !thread.textContent.includes('我写的旧评') && thread.textContent.includes('接上一条'), 'tombstone and child rendered without old parent quote');
    ok(!thread.querySelector('[data-comment-reply="own"], [data-comment-delete="own"]'), 'tombstones have no actions');
    ok(thread.textContent.includes('5 条评论'), 'deleted row excluded from count');
  }
  toggle(card).click();
  card.querySelector('.js-comment-line').click(); await tick();
  modalList.querySelector('[data-thread-toggle]').click();
  modalList.querySelector('[data-comment-delete="new2"]').click(); await answer();
  ok(!previews(card).some(row => row.textContent.includes('答复')) && panel(card).textContent.includes('4 条评论'), 'deleting a reply only changes the live count');
  fail = true; await send('草稿');
  eq(el('continuationCommentContent').value, '草稿', 'failed POST keeps draft');
  await openComments('p','b');
  ok(!el('retryContinuationComments').hidden && el('continuationCommentForm').hidden, 'failed GET can retry, hides previous thread');
  fail = false; await el('retryContinuationComments').onclick();
  const original = api; let release;
  api = (url, ...rest) => url.includes('/slow/') ? new Promise(r => {release = r;}) : original(url,...rest);
  const pending = openComments('p','slow'); await openComments('p','b'); release({comments:[]}); await pending;
  ok(el('continuationComments').textContent.includes('另一段'), 'late comment load does not replace current thread');
  // Mark-as-read from an earlier click must not redirect a later notification to the wrong paragraph.
  let markRead;
  const withRead = api;
  api = (url,...args) => url === '/messages/first/read' ? new Promise(r=>{markRead=r;}) : withRead(url,...args);
  const first = openNotificationTarget({id:'first', isRead:false,projectId:'p',action:'comments',targetId:'a'});
  await openNotificationTarget({isRead:true,projectId:'p',action:'comments',targetId:'b'});
  markRead({}); await first; await send('当前通知');
  eq(posts.at(-1)[0], '/projects/p/continuations/b/comments', 'older read receipt does not navigate');
  await openNotificationTarget({isRead:true,projectId:'p',action:'reviews',targetId:'old'}); await send('旧通知');
  eq(posts.at(-1)[0], '/projects/p/continuations/a/comments', 'legacy review notification maps to its paragraph');
  await openNotificationTarget({isRead:true,projectId:'p',action:'comments',targetId:'b'}); await send('新通知');
  eq(posts.at(-1)[0], '/projects/p/continuations/b/comments', 'new notification uses paragraph ID');
  const latest = threads.b.at(-1).id;
  await openNotificationTarget({isRead:true,projectId:'p',projectName:'消息里的作品',action:'comments',targetId:'b',commentId:latest});
  ok(document.activeElement.dataset.commentId === latest && modalList.innerText.includes('新通知'), 'expanded notification target beyond preview');
  ok(el('continuationCommentsTitle').innerText.includes('第 2 段') &&
    el('commentSource').innerText.includes('消息里的作品'), 'notice includes original title and paragraph');
  await openComments('p','b');
  ok(el('commentSource').hidden,'ordinary open clears the previous notice context');
  el('continuationCommentsModal').close();
  await openRevision('p','b');
  const entries = [...el('revisionHistory').querySelectorAll('details')];
  eq(entries.length,3,'current, intermediate and original');
  ok(entries[0].textContent.includes('最新版本'), 'full current text');
  for (const [i, text] of [[1,'中间版本'],[2,'最初正文']]) {
    entries[i].open = true; await entries[i].ontoggle(); eq(entries[i].querySelector('p.revision-snapshot').textContent,text,'full saved text');
  }
  ok(el('revisionEditor').classList.contains('hidden'), 'history mode is read-only even to author');
  await openRevision('p','b',true); el('revisionContent').value='修订'; el('revisionNote').value='说明';
  state.selectedProjectId = null;
  await el('saveRevision').onclick(); eq(posts.at(-1)[1],{content:'修订',note:'说明',baseRevisionCount:2},'independent optimistic revision POST');
  const stale = openRevision('p','slow',true); await openRevision('p','b'); release({revisionContext:data}); await stale;
  ok(el('revisionEditor').classList.contains('hidden'),'late author response does not expose editor');
  data.revisionCount = 0; data.revisions = []; data.authorId='writer'; data.canEdit=false;
  await openRevision('p','a',true);
  ok(el('revisionEditor').classList.contains('hidden') && el('revisionHistory').textContent.includes('初稿'),'non-author sees only original');
  el('closeRevision').click();
  state.selectedProjectId = 'p';
  const oldProject = structuredClone(p), apiBeforeLoad = api;
  let finishDetail, finishPost;
  api = (url, opts) => {
    if (url === '/projects/p') return new Promise(resolve => {finishDetail = () => resolve({project:oldProject});});
    if (url.endsWith('/a/comments') && opts?.method === 'POST') {
      return new Promise(resolve => {finishPost = async () => resolve(await apiBeforeLoad(url, opts));});
    }
    return apiBeforeLoad(url, opts);
  };
  const reloading = loadProjectDetail('p');
  await openComments('p','a'); const publishing = send('迟到的写入');
  await openComments('p','b'); el('continuationCommentContent').value = '另一段的草稿';
  await finishPost(); await publishing; finishDetail(); await reloading;
  eq(el('continuationCommentContent').value, '另一段的草稿', 'finishing an old post leaves the new dialog untouched');
  eq(panel(card).querySelector('[data-thread-count]').textContent, `${threads.a.filter(c=>!c.deleted).length} 条评论`, 'late detail GET cannot overwrite confirmed count');

  // A flat, chronologically interleaved response. Only visible branches should become DOM.
  const child = (id, parentId) => ({id,parentId,content:id,authorName:id,canDelete:true});
  threads.b.push(child('left',null), child('right',null), child('L1','left'), child('R1','right'),
    child('L2','left'), child('L3','left'), child('R2','right'), child('R3','right'), child('short',null), child('S1','short'));
  for (let i = 0; i < 12000; i++) threads.b.push(child('deep'+i, i ? 'deep'+(i-1) : 'L3'));
  await refreshThread('p','b');
  el('continuationCommentsModal').close();
  const bPanel = node => node.querySelector('[data-thread-line="b"]');
  const group = (node,id) => node.querySelector(`[data-replies-toggle="${id}"]`);
  const row = (node,id) => node.querySelector(`[data-comment-reply="${id}"]`);
  const visible = node => node && !node.closest('[hidden]');
  const switchGroup = (node,id,open) => {
    const button = group(node,id);
    ok(visible(button) && button.tagName === 'BUTTON' && button.textContent.trim(), 'accessible disclosure for '+id);
    const controlled = document.getElementById(button.getAttribute('aria-controls'));
    ok(controlled && node.contains(controlled), 'controls a group in its own view');
    eq(button.getAttribute('aria-expanded'),String(!open),'starting state of '+id);
    button.focus(); button.click();
    eq(group(node,id).getAttribute('aria-expanded'),String(open),'resulting state of '+id);
    eq(document.activeElement === group(node,id),true,'focus stays on disclosure');
  };
  const expectPreview = node => {
    for (const id of ['L1','L2','R1','R2','S1']) ok(visible(row(node,id)),'default direct preview '+id);
    for (const id of ['L3','R3','deep0']) ok(!visible(row(node,id)),'not in default preview '+id);
    eq(node.querySelectorAll('.continuation-comment').length < 25,true,'deep chain is not eagerly mounted');
  };
  const detailTree = bPanel(card);
  detailTree.querySelector('[data-thread-toggle]').click(); await tick(); expectPreview(detailTree);
  switchGroup(detailTree,'left',true);
  ok(visible(row(detailTree,'L3')) && !visible(row(detailTree,'R3')) && !visible(row(detailTree,'deep0')), 'expanding affects direct replies of just one parent');
  switchGroup(detailTree,'left',false); expectPreview(detailTree); switchGroup(detailTree,'left',true);
  ok(!group(detailTree,'short') && visible(row(detailTree,'S1')), 'short group needs no disclosure');
  await openComments('p','b'); modalList.querySelector('[data-thread-toggle]').click(); expectPreview(modalList);
  switchGroup(modalList,'left',true); switchGroup(modalList,'L3',true);
  for (let i = 0; i < 12; i++) switchGroup(modalList,'deep'+i,true);
  const deepCard = row(modalList,'deep12').closest('article').getBoundingClientRect();
  const rootCard = row(modalList,'left').closest('article').getBoundingClientRect();
  ok(deepCard.width >= rootCard.width - 60 && deepCard.right <= innerWidth, 'narrow screens keep room for deeply nested text');
  row(modalList,'L3').click(); await send('三级回复');
  const added = 'new'+posts.length;
  eq(posts.at(-1)[1],{content:'三级回复',parentId:'L3'},'reply to an already nested comment');
  ok(visible(row(modalList,added)) && visible(row(modalList,'deep12')), 'POST preserves expanded modal groups');
  ok(visible(row(detailTree,'L3')) && !visible(row(detailTree,'deep0')) && !visible(row(detailTree,'R3')), 'POST preserves independent detail choices');
  modalList.querySelector('[data-comment-delete="L3"]').click(); await answer();
  ok(!row(modalList,'L3') && visible(row(modalList,'deep12')) && visible(row(modalList,added)), 'DELETE retains descendants and expanded tombstone group');
  ok(visible(group(detailTree,'L3')) && !visible(row(detailTree,'R3')), 'DELETE preserves detail choices');
  ok(row(modalList,added).closest('article').querySelector('blockquote').textContent.includes('评论已删除'), 'nested reply quotes the tombstone');
  ok(!detailTree.innerText.includes('三级回复'), 'deep replies stay hidden until the selected branch is expanded');
  modalList.querySelector('[data-comment-delete="short"]').click(); await answer();
  {
    const tree = detailTree;
    tree.querySelector('[data-thread-toggle]').click();
    eq([...tree.querySelectorAll('.comment-preview-item')].map(item => item.textContent), ['乙：另一段','读者：当前通知'], 'later withdrawn root does not displace earliest roots');
    tree.querySelector('[data-thread-toggle]').click();
    ok(visible(row(tree,'S1')), 'tombstone does not hide its direct child');
  }
  el('continuationCommentsModal').close();
  switchGroup(detailTree,'right',true); row(detailTree,'R3').click(); await tick();
  ok(visible(row(modalList,'R3')) && el('continuationCommentLabel').textContent.includes('R3'), 'inline reply to a hidden-by-default target opens the correct dialog branch');
  el('continuationCommentsModal').close();

  // Zero-comment paragraph: hide "0 条评论" and empty discussion card, keep "写评论" inline with paragraph buttons.
  threads.zero = [];
  const zeroProject = {...p, id:'zproj', continuations:[{id:'zero', authorId:'reader', content:'无评论段落', authorName:'乙', commentCount:0, rootCommentCount:0, commentPreview:[]}]};
  state.projects = [zeroProject]; state.selectedProjectId = 'zproj'; renderSelectedProjectDetail();
  const zeroLine = el('projectDetail').querySelector('.line');
  const zeroActions = zeroLine.querySelector('.line-actions');
  const zeroCommentBtn = zeroActions.querySelector('.js-comment-line');
  const zeroHistoryBtn = zeroActions.querySelector('.js-revision-history');
  const zeroPanel = zeroLine.querySelector('[data-thread-line="zero"]');
  ok(zeroCommentBtn && zeroHistoryBtn, 'comment button sits inside paragraph .line-actions');
  ok(Math.abs(zeroCommentBtn.getBoundingClientRect().top - zeroHistoryBtn.getBoundingClientRect().top) < 8, 'comment button shares row with paragraph buttons');
  ok(zeroPanel.hidden && zeroPanel.getBoundingClientRect().height === 0, 'empty discussion section is hidden at zero comments');
  ok(!zeroLine.textContent.includes('0 条评论'), 'never display "0 条评论" when count is zero');
  zeroCommentBtn.click(); await tick();
  await send('第一条评论');
  ok(!zeroPanel.hidden && zeroPanel.textContent.includes('1 条评论') && zeroPanel.innerText.includes('第一条评论'), 'posting first comment reveals discussion with count');
  const firstId = threads.zero[0].id;
  el('continuationComments').querySelector(`[data-comment-delete="${firstId}"]`).click(); await answer();
  ok(zeroPanel.hidden && !zeroLine.textContent.includes('0 条评论'), 'deleting last comment hides discussion and removes zero count');
  el('continuationCommentsModal').close();
  eq(countEffectiveChars('　第一 行\n第二行\t！ '), 7, 'effective char count ignores all whitespace');
  eq(projectStats({continuations:[{authorId:'a',content:'　甲 乙\n'},{authorId:'b',content:'丙丁！'}]}).chars, 5, 'projectStats uses non-whitespace effective chars');
}

const styles = [...html.matchAll(/<link rel="stylesheet" href="\.\/([^"?]+)/g)].map(match=>read(match[1])).join('\n')
  .replaceAll('./docs/brand/marks/wf-comma.woff2?v=2', 'data:font/woff2;base64,' + fs.readFileSync(path.join(root, 'docs/brand/marks/wf-comma.woff2')).toString('base64'))
  .replaceAll('./docs/brand/marks/wf-comma.svg?v=1', 'data:image/svg+xml;base64,' + Buffer.from(read('docs/brand/marks/wf-comma.svg')).toString('base64'));
const fixture = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link\b[^>]*>/g, '')
  .replace('</head>', () => '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">' +
    '<style>' + styles + '</style><script>' + before + '</script></head>')
  .replace('</body>', () => '<script>' + require('./novel-fixture')(read) + '</script><script>window.onload=async()=>{try {await ('+
    browserTest.toString()+')();parent.postMessage("WF_UI_PASS","*")}catch(e){parent.postMessage("WF_UI_FAIL: "+e.stack,"*")}}</script></body>');
runNovelUi(fixture, [360, 1280], 'continuation UI browser test').catch(error => {
  console.error(error);
  process.exitCode = 1;
});
