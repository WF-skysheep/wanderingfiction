// Run with CHROME_BIN=/path/to/chromium node scripts/test-collaboration-room.js.
// The isolated fixture loads the actual wf markup, stylesheet and script. No network or login is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const html = read('wf.html');
const before = `window.WF_SITE_CONFIG = {getApiBases: () => ['']};
window.fetch = async () => ({ok:true, headers:new Headers({'Content-Type':'application/json'}), json:async()=>({loggedIn:false})});`;
async function browserTest() {
  const check = (value, label) => { if (!value) throw Error(label); };
  const items = n => ({id:String(n), name:'项目'+n});
  state.user = {id:'reader'}; authVisible(true);
  state.projects = Array.from({length:50}, (_,i)=>items(i));
  state.projectsHasMore = true; state.projectsPage = 1;
  const pages = [];
  api = async url => { const page=Number(new URL(url,'https://test.invalid').searchParams.get('page')); pages.push(page); return {projects:[items(page+48)],hasMore:page===2}; };
  renderProjectBriefList();
  const lobby = el('projectBriefList'), toggle = el('loadMoreProjectsBtn');
  check(lobby.children.length===7 && !toggle.hidden,'compact lobby with expand control');
  toggle.click(); await new Promise(resolve=>setTimeout(resolve,0));
  check(pages.join() === '2,3' && lobby.children.length === 52 && toggle.getAttribute('aria-expanded')==='true','one click expands all pages');
  check(lobby.scrollHeight<=lobby.clientHeight+1 && getComputedStyle(lobby).overflowY==='visible','no inner scrolling');
  toggle.click(); check(lobby.children.length===7,'collapse without losing cached projects');
  toggle.click(); check(lobby.children.length===52 && pages.length===2,'reopen from cache');
  const teamPanel = el('collaborationTeamPanel');
  check(teamPanel && !document.querySelector('[data-collaboration-panel="worldbooks"]'), 'collaboration room focuses strictly on team panel');
  const room = { projectName:'临时项目', worldbooks:[{title:'测试世界书'}], team:[{userId:'p',displayName:'测试成员'}], canManageTeam:true };
  api = async url => {
    if(url === '/projects/p/collaboration') return {collaboration:room};
    if(url === '/worldbooks') return {worldbooks:[]};
    if(url === '/worldbooks/wb1/revisions') return {revisions:[]};
    if(url === '/worldbooks/wb1/proposals') return {proposals:[]};
    throw Error(url);
  };
  openCollaboration('p'); await new Promise(resolve => setTimeout(resolve,0));
  check(el('collaborationTeamPanel').innerText.includes('测试成员') && el('saveCollaborationRecruitment'), 'team members and recruitment remain available');
  closeCollaboration();

  // Verify worldbook nameplate, inline term highlight + popover, 4-tab drawer, and relay worldbook tab
  const wbProj = {
    id:'wb-demo', name:'雾港奇案', status:'in_progress', creatorId:'owner', currentWriterId:'reader',
    hasOtherAuthors:true,
    worldbook:{
      id:'wb1', title:'雾港编年史', genre:'海岸悬疑', tone:'克制', premise:'大潮之夜钟楼回放旧音。',
      worldRules:'不可直视钟摆。', ownerId:'owner', ownerName:'林叙', canEdit:false, canonLocked:true,
      entryCount:1, relationCount:1, revisionsCount:1, pendingProposalCount:0,
      linkedProjects:[{id:'wb-demo', name:'雾港奇案', status:'in_progress', continuationCount:1, hasOtherAuthors:true}],
      siblingProjects:[],
      entries:[{id:'e1', category:'character', title:'顾闻', keywords:['守夜人','铜摆'], content:'第七任守夜人。'}],
      relations:[{id:'r1', sourceEntryId:'e1', sourceTitle:'顾闻', targetEntryId:'e2', targetTitle:'周伯', label:'暗中托付', description:'交付火漆印章'}],
    },
    continuations:[{id:'c1', seq:1, authorId:'owner', authorName:'林叙', content:'顾闻提灯走过钟楼，听见铜摆闷响。', createdAt:'2026-12-06 01:00:00'}],
  };
  state.projects = [wbProj]; state.selectedProjectId = 'wb-demo';
  renderSelectedProjectDetail();
  check(document.querySelector('.wb-nameplate')?.textContent.includes('雾港编年史'), 'worldbook nameplate rendered at top of project');
  check(document.querySelector('.wb-nameplate')?.textContent.includes('正典保护已生效'), 'canon lock pill rendered');
  const terms = [...document.querySelectorAll('.line-content button.wb-term')];
  check(terms.length === 2 && terms.map(t => t.textContent).join(',') === '顾闻,铜摆', 'inline worldbook terms highlighted safely as buttons');
  terms[0].click();
  check(el('wbTermPopover').open && el('wbTermPopoverTitle').textContent === '顾闻' && el('wbTermPopoverRelations').textContent.includes('暗中托付'), 'clicking term opens popover with entry and relation');
  el('wbTermPopover').close();
  document.querySelector('.js-wb-open-drawer').click();
  check(el('worldbookDrawerModal').classList.contains('show') && document.querySelectorAll('[data-wb-drawer-tab]').length === 4, '4-tab worldbook drawer opens from nameplate');
  closeWorldbookDrawer();
  check(document.querySelectorAll('[data-relay-tab]').length === 2, 'relay reference shows story + worldbook switcher when bound');
  const box = document.createElement('div');
  for (const linkedAction of [null,{type:'task',id:'old',label:'旧任务'}]) {
    box.innerHTML = renderProjectFeedbackItems([{id:'f',content:'历史归档回响',canManage:true,canDelete:true,linkedAction}]);
    check(box.textContent.includes('历史归档回响') && box.querySelector('.js-feedback-delete'), 'archived feedback remains readable and deletable');
    check(!box.querySelector('.js-feedback-response-toggle,.js-feedback-helpful,.js-feedback-convert,.js-feedback-open-linked'), 'retired feedback interactive controls removed');
  }
  const communityTabs = [...document.querySelectorAll('[data-community-tab]')];
  check(communityTabs.map(b => b.dataset.communityTab).join() === 'discover,activity,profile', 'community streamlined to 3 tabs');
  check(normalizeCommunityTab('feed') === 'activity' && normalizeCommunityTab('subscriptions') === 'activity', 'legacy activity tabs map to activity');
  check(normalizeCommunityTab('recruitments') === 'discover' && normalizeCommunityTab('collaboration') === 'discover', 'retired recruitment tabs fall back to discover');
  const lockCard = renderProjectDetail({
    id:'lock-demo', name:'接力锁展示', status:'in_progress', creatorId:'reader', currentWriterId:'reader',
    lockExpiresAt:'2026-12-06 18:30:00', writerLockTimeoutHours:24, continuations:[]
  });
  check(lockCard.includes('12-06 18:30') && lockCard.includes('24 小时无编辑将自动释放'), 'lock countdown shown in pen banner');
  check(!lockCard.includes('js-feedback-compose'), 'feedback compose form retired from project detail');
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'wf-room-'));
try {
  const styles = [...html.matchAll(/<link rel="stylesheet" href="\.\/([^"?]+)/g)].map(match=>read(match[1])).join('\n');
  const fixture = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link\b[^>]*>/g, '')
    .replace('</head>', () => '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">' +
      '<style>' + styles + '</style><script>' + before + '</script></head>')
    .replace('</body>', () => '<script>' + read('wf.js') + '</script><script>window.onload=async()=>{try {await ('+
      browserTest.toString()+')();parent.postMessage("WF_UI_PASS","*")}catch(e){parent.postMessage("WF_UI_FAIL: "+e.stack,"*")}}</script></body>');
  const chrome = process.env.CHROME_BIN || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
  for (const width of [360, 1280]) {
    // Chrome caps its outer window at a minimum width. srcdoc gives the real
    // page an exact CSS viewport even when the desktop window is wider.
    const f = path.join(dir, `fixture-${width}.html`);
    fs.writeFileSync(f, `<script>onmessage=e=>document.body.textContent=e.data</script><iframe width="${width}" height="850" style="border:0" srcdoc="${fixture.replaceAll('&','&amp;').replaceAll('"','&quot;')}"></iframe>`);
    const result=spawnSync(chrome,['--headless','--disable-gpu','--disable-background-networking','--no-first-run',
      '--window-size='+width+',850','--user-data-dir='+path.join(dir,'profile-'+width),'--virtual-time-budget=10000',
      '--dump-dom',pathToFileURL(f).href+'#'+width], {encoding:'utf8', timeout:45000});
    if(result.error) throw result.error;
    assert.equal(result.status,0,result.stderr);
    const body = result.stdout.match(/<body[^>]*>([\s\S]*?)<\/body>/)?.[1];
    assert.ok(body === 'WF_UI_PASS',(body||'No test result').slice(0,600));
    console.log(`collaboration room browser test passed (${width}px)`);
  }
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
