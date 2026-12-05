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
  const tabs = [...document.querySelectorAll('[data-collaboration-tab]')];
  check(tabs.map(b => b.dataset.collaborationTab).join() === 'worldbooks,team', 'room has exactly worldbooks and team tabs');
  check([...document.querySelectorAll('[data-collaboration-panel]')].map(p => p.dataset.collaborationPanel).join() === 'worldbooks,team', 'only retained panels exist');
  const room = { projectName:'临时项目', worldbooks:[{title:'测试世界书'}], team:[{userId:'p',displayName:'测试成员'}], canManageTeam:true };
  api = async url => { if(url === '/projects/p/collaboration') return {collaboration:room}; throw Error(url); };
  openCollaboration('p'); await new Promise(resolve => setTimeout(resolve,0));
  check(tabs[0].getAttribute('aria-selected') === 'true' && el('collaborationWorldbooksPanel').innerText.includes('测试世界书'), 'worldbook opens by default');
  tabs[1].click();
  check(tabs[1].getAttribute('aria-selected') === 'true' && el('collaborationTeamPanel').innerText.includes('测试成员') && el('saveCollaborationRecruitment'), 'team members and recruitment remain available');
  closeCollaboration(); openCollaboration('p','outline');
  check(tabs[0].getAttribute('aria-selected') === 'true', 'obsolete tab falls back to worldbooks');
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
