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
  let finishLastPage;
  api = async url => {
    const page = Number(new URL(url,'https://test.invalid').searchParams.get('page'));
    pages.push(page);
    if (page === 3) return new Promise(resolve => { finishLastPage = resolve; });
    return {projects:[items(49), items(50)], hasMore:true};
  };
  renderProjectBriefList();
  const lobby = el('projectBriefList'), toggle = el('loadMoreProjectsBtn');
  check(lobby.children.length===7 && !toggle.hidden,'compact lobby with expand control');
  toggle.click(); await new Promise(resolve=>setTimeout(resolve,0));
  check(lobby.children.length === 51 && lobby.getAttribute('aria-busy') === 'true' && !lobby.inert,
    'a slow third page does not delay the usable, deduplicated second page');
  const secondPageCard = lobby.lastElementChild;
  finishLastPage({projects:[items(51)], hasMore:false});
  await new Promise(resolve => setTimeout(resolve, 0));
  check(lobby.children[50] === secondPageCard && lobby.getAttribute('aria-busy') === 'false',
    'the next page appends without rebuilding earlier results');
  check(pages.join() === '2,3' && lobby.children.length === 52 && toggle.getAttribute('aria-expanded')==='true','one click expands all pages');
  const counts = Array.from(lobby.children).filter(row => row.offsetTop === lobby.firstChild.offsetTop).length;
  check(counts === (innerWidth < 600 ? 1 : 3) && toggle.parentElement === el('lobbyTools') &&
    lobby.querySelectorAll('.shelf-spine[aria-hidden=true]').length === 52, 'expanded titles form a readable grid with one shared collapse control');
  check(lobby.scrollHeight<=lobby.clientHeight+1 && getComputedStyle(lobby).overflowY==='visible','no inner scrolling');
  toggle.click(); check(lobby.children.length===7,'collapse without losing cached projects');
  toggle.click(); check(lobby.children.length===52 && pages.length===2,'reopen from cache');
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  // Select a story near the end before the last page of the shelf arrives.
  toggle.click();
  state.projectsHasMore = true;
  let finishShelf;
  api = async url => url.includes('summary=1')
    ? new Promise(resolve => { finishShelf = resolve; })
    : {project: {...items(46), name:'第 46 部修订版', status:'completed', creatorId:'writer', continuations:[]}};
  toggle.click();
  const rows = Array.from(lobby.children), chosen = rows[46];
  const panelTop = () => el('projectDetailPanel').getBoundingClientRect().top;
  chosen.scrollIntoView({ block:'center', behavior:'instant' });
  chosen.querySelector('.project-brief-name').click();
  await tick();
  check(el('projectDetail').textContent.includes('第 46 部修订版') && Math.abs(panelTop() - 60) <= 2 && panelTop() > el('mainNav').getBoundingClientRect().bottom,
    'opening a story from the end of a long shelf brings its title into view');
  check(rows.every((row, i) => row === lobby.children[i]) && chosen.textContent.includes('第 46 部修订版') &&
    chosen.getAttribute('aria-pressed') === 'true', 'only the changed summary and selection need updates');
  document.documentElement.style.overflowAnchor = 'none';
  finishShelf({ projects:[items(51), items(52), items(53)], hasMore:false });
  await tick();
  check(lobby.children.length === 54 && Math.abs(panelTop() - 60) <= 2 && panelTop() > el('mainNav').getBoundingClientRect().bottom, 'late shelf rows preserve the reading position');
  document.documentElement.style.overflowAnchor = '';
  state.projectsHasMore = true;
  const moreBooks = loadRemainingProjects();
  window.dispatchEvent(new WheelEvent('wheel', { deltaY: -420 }));
  window.scrollBy({ top: -420, behavior: 'instant' });
  await tick();
  const bookTop = chosen.getBoundingClientRect().top;
  finishShelf({ projects: Array.from({ length: 15 }, (_, i) => items(54 + i)), hasMore: false });
  await moreBooks;
  await tick();
  check(lobby.children.length === 69 && Math.abs(chosen.getBoundingClientRect().top - bookTop) <= 2,
    'paging must leave a reader who scrolled back to the shelf on the same book');
  check(el('returnProjectList').offsetHeight > 0, 'expanded shelf provides a return path on both layouts');
  el('returnProjectList').click();
  check(document.activeElement === chosen && chosen.getBoundingClientRect().top >= 0 &&
    chosen.getBoundingClientRect().bottom <= innerHeight, 'return finds the same book');
  toggle.scrollIntoView({block:'center', behavior:'instant'});
  toggle.click();
  check(lobby.children.length === 7 && lobby.lastElementChild === chosen &&
    chosen.getBoundingClientRect().top >= 0 && chosen.getBoundingClientRect().bottom <= innerHeight,
    'collapse keeps the selected book in the visible preview');
  const firstStory = {...items(0), status:'completed', creatorId:'writer', continuations:[]};
  state.selectedProjectId = firstStory.id;
  state.detail = firstStory;
  renderSelectedProjectDetail();
  const detail = el('projectDetail').firstElementChild;
  const search = el('projectSearch');
  let calls = [], resolveSlow, fail = true;
  const submit = text => { search.value = text; el('projectSearchForm').requestSubmit(); };
  const filter = scope => document.querySelector(`[data-lobby-scope="${scope}"]`).click();
  api = async url => {
    const params = new URL(url, 'https://test.invalid').searchParams;
    const query = params.get('q'), scope = params.get('scope'), page = Number(params.get('page'));
    calls.push([query, scope, page]);
    check(url.startsWith('/projects?summary=1'), 'filtering never reloads the open story');
    if (query === '旧') return new Promise(resolve => { resolveSlow = resolve; });
    if (query === '空') return { projects:[] };
    if (scope === 'mine' && fail) { fail = false; throw Error('503'); }
    return {projects:[{...items(page), name:'<测试> '+page, creatorName:'甲&乙'}], hasMore:page===1};
  };
  search.dispatchEvent(new InputEvent('input', {isComposing:true}));
  check(!calls.length, 'no partial IME request');
  submit('旧');
  el('returnProjectList').click();
  check(lobby.inert && document.activeElement.dataset.lobbyScope === 'all', 'return during a search focuses the active filter while the list is disabled');
  submit('  甲&乙  '); await tick();
  resolveSlow({projects:[items(88)]}); await tick();
  check(lobby.textContent.includes('<测试> 1') && lobby.textContent.includes('甲&乙') && !lobby.querySelector('测试'), 'late results ignored, rendered as text');
  filter('open'); await tick(); toggle.click(); await tick();
  check(calls.at(-1).join() === '甲&乙,open,2' && lobby.children.length === 2, 'expand keeps scope and query');
  filter('mine'); await tick();
  check(!el('resetLobby').hidden && !lobby.children.length && !toggle.hidden &&
    toggle.textContent === '收起项目' && el('resetLobby').textContent === '重新加载', 'failed query can be retried or collapsed');
  el('resetLobby').click(); await tick();
  check(calls.at(-1).join() === '甲&乙,mine,1' && lobby.children.length === 1, 'retry preserves scope');
  check(toggle.getAttribute('aria-expanded') === 'true' && el('resetLobby').textContent === '加载其余作品',
    'new filter only loads one page and keeps the wide shelf');
  el('resetLobby').click(); await tick();
  check(calls.at(-1).join() === '甲&乙,mine,2' && lobby.children.length === 2 && el('resetLobby').hidden,
    'load remaining results for the new scope on demand');
  el('clearProjectSearch').click(); await tick();
  check(calls.at(-1).join() === ',mine,1' && !search.value, 'clear keeps current scope');
  submit('空'); await tick();
  check(!lobby.children.length && el('lobbyStatus').textContent.includes('没有匹配'), 'empty results exclude open story');
  el('returnProjectList').onclick();
  check(document.activeElement.dataset.lobbyScope === 'mine', 'return works even when selected story is outside results');
  el('resetLobby').click(); await tick();
  check(calls.at(-1).join() === ',,1' && !search.value, 'reset clears all filters');
  check(detail === el('projectDetail').firstElementChild && projectById('0') === firstStory, 'queries never replace detail or discard its data');
  toggle.click();
  check(toggle.parentElement === el('lobbyShelf') && toggle.getAttribute('aria-expanded') === 'false',
    'collapse returns the same control below the preview');
  // The card's entrance translation can round a 44px box to 43.99997px.
  const filters = [...document.querySelectorAll('[data-lobby-scope]')];
  check(filters.length === 4 && filters.every(b => b.offsetHeight >= 44 &&
    Math.round(b.getBoundingClientRect().height * 100) >= 4400), 'four 44px filter tap targets');
  state.projects = Array.from({length:50}, (_,i)=>items(i));
  state.projectsHasMore = true;
  renderProjectBriefList();
  check(lobby.querySelectorAll('[aria-pressed="true"]').length===1,'new summary objects do not duplicate current story');
  let finishPage;
  api = async url => url.includes('page=2') ? new Promise(resolve => {finishPage=resolve;}) : {projects:[items(11)]};
  toggle.click();
  submit('新搜索'); await tick();
  finishPage({projects:[items(99)]}); await tick();
  check(lobby.children.length === 1 && lobby.firstElementChild.dataset.projectBriefId === '11', 'late expansion cannot enter another query');
  state.detail = null;
  const teamPanel = el('collaborationTeamPanel');
  check(teamPanel && !document.querySelector('[data-collaboration-panel="worldbooks"]'), 'collaboration room focuses strictly on team panel');
  const room = { projectName:'临时项目', worldbooks:[], team:[{userId:'p',displayName:'测试成员'}], canManageTeam:true };
  api = async url => {
    if(url === '/projects/p/collaboration') return {collaboration:room};
    throw Error(url);
  };
  openCollaboration('p'); await new Promise(resolve => setTimeout(resolve,0));
  check(el('collaborationTeamPanel').innerText.includes('测试成员') && el('saveCollaborationRecruitment'), 'team members and recruitment remain available');
  closeCollaboration();

  // Verify retired worldbook surfaces are completely absent and historical linked project renders quiet collapsed read-only note
  check(!el('worldbookDrawerModal') && !el('wbTermPopover') && !el('composerWorldbookSection') && !el('readerTermsToggle'), 'retired worldbook modals and composer box are removed');
  const wbProj = {
    id:'wb-demo', name:'雾港奇案', status:'in_progress', creatorId:'owner', currentWriterId:'reader',
    hasOtherAuthors:true,
    legacyWorldbookTitle:'雾港编年史',
    legacyWorldbookNote:'原世界书：《雾港编年史》\n\n【世界前提】\n大潮之夜钟楼回放旧音。\n\n【人物】\n· 顾闻（关键词：守夜人、铜摆）\n第七任守夜人。',
    worldbook:null,
    continuations:[{id:'c1', seq:1, authorId:'owner', authorName:'林叙', authorAward:{key:'words_10000', title:'万字灯塔', tier:'gold'}, content:'顾闻提灯走过钟楼，听见铜摆闷响。', createdAt:'2026-12-06 01:00:00'}],
  };
  state.projects = [wbProj]; state.selectedProjectId = 'wb-demo';
  renderSelectedProjectDetail();
  check(document.querySelector('.line-head .author-award-pill')?.textContent === '万字灯塔', 'paragraph author equipped award pill rendered');
  // Verify writing award strip, awards modal (up to 500k words / 365 days), equip flow, and community badge wall.
  const mockAwardsPayload = {
    summary: {
      totalWords: 2400, todayWords: 600, currentStreak: 4, longestStreak: 4, unlockedCount: 3, totalCount: 16,
      equippedAward: { key: 'words_2000', title: '夜航执笔', tier: 'bronze', description: '两千字成篇' },
      nextWordAward: { key: 'words_5000', title: '行文成卷', threshold: 5000, remaining: 2600, progressPct: 48 },
    },
    awards: [
      { key:'words_500', track:'words', threshold:500, unit:'字', title:'初试锋芒', tier:'bronze', description:'初试锋芒', unlocked:true, unlockedAt:'2026-12-01 10:00:00', equipped:false, currentValue:2400, remaining:0, progressPct:100 },
      { key:'words_2000', track:'words', threshold:2000, unit:'字', title:'夜航执笔', tier:'bronze', description:'夜航执笔', unlocked:true, unlockedAt:'2026-12-06 10:00:00', equipped:true, currentValue:2400, remaining:0, progressPct:100 },
      { key:'words_500000', track:'words', threshold:500000, unit:'字', title:'半百传世', tier:'obsidian', description:'五十万字', unlocked:false, unlockedAt:'', equipped:false, currentValue:2400, remaining:497600, progressPct:0 },
      { key:'streak_3', track:'streak', threshold:3, unit:'天', title:'三日不辍', tier:'bronze', description:'连续三日', unlocked:true, unlockedAt:'2026-12-06 10:00:00', equipped:false, currentValue:4, remaining:0, progressPct:100 },
      { key:'streak_365', track:'streak', threshold:365, unit:'天', title:'周岁恒星', tier:'obsidian', description:'整整一年', unlocked:false, unlockedAt:'', equipped:false, currentValue:4, remaining:361, progressPct:1 },
    ],
  };
  state.workspace = { activeWriting: [], writingAwards: mockAwardsPayload.summary };
  renderCreatorWorkspace();
  const strip = el('writingAwardStrip');
  check(!strip.classList.contains('hidden') && strip.textContent.includes('2,400') && strip.textContent.includes('夜航执笔') && strip.textContent.includes('行文成卷'), 'writing award progress strip renders metrics, equipped pill, and next goal');
  const sampleCreator = {
    id:'owner', username:'linxu', displayName:'林叙', bio:'海岸悬疑作者', specialties:['悬疑'],
    equippedAward:{key:'words_10000', title:'万字灯塔', tier:'gold'},
    stats:{projects:2, contributions:9, words:12500, currentStreak:5, longestStreak:7, followers:3, following:1},
    awards:[{key:'words_500', title:'初试锋芒', tier:'bronze', threshold:500, unit:'字', unlockedAt:'2026-12-01 10:00:00'}],
    isSelf:false, isFollowing:false,
  };
  let profileReads = 0, profileSaves = 0, equipWrites = 0, finishSave;
  api = async (url, opts) => {
    if (url === '/writing-awards/me') return structuredClone(mockAwardsPayload);
    if (url === '/community/creators/owner') return {profile: sampleCreator};
    if (url === '/community/plaza') return {openRelayProjects: communityOpenRelays, recentRelays: communityRecentRelays};
    if (url === '/community/profile?projects=0') {
      if (opts.method === 'POST') {
        profileSaves++;
        await new Promise(resolve => { finishSave = resolve; });
      } else profileReads++;
      return { profile: { ...sampleCreator, ...opts.body, isSelf: true, archivedWorldbookCount: 0 } };
    }
    if (url === '/writing-awards/equip') {
      equipWrites++;
      const key = opts?.body?.awardKey || '';
      const next = structuredClone(mockAwardsPayload);
      next.awards.forEach((a) => { a.equipped = a.key === key; });
      next.summary.equippedAward = next.awards.find((a) => a.equipped) || null;
      return { ok: true, equippedAward: next.summary.equippedAward, summary: next.summary, awards: next.awards };
    }
    if (url === '/projects/wb-demo') return { project: wbProj };
    throw Error(url);
  };
  check(!el('awardsModal') && !document.getElementById('btnAwards'), 'standalone awards modal and nav button are removed');
  const awardButton = strip.querySelector('.js-open-awards');
  awardButton.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 0));
  check(el('communityModal').classList.contains('show') && !el('communityProfilePanel').classList.contains('hidden') && el('communityTitle').textContent === '个人资料', 'award strip opens profile without leaving the workspace');
  check(el('communityProfileAwards').textContent.includes('半百传世') && el('communityProfileAwards').textContent.includes('周岁恒星'), 'awards wall renders word (500k) and streak (365d) milestones');
  check(el('communityProfileAwards').textContent.includes('2,400') && el('communityProfileAwards').textContent.includes('写作勋章与称号'), 'awards wall renders summary metrics and heading');
  check(!document.getElementById('communitySpecialties'), 'minimal profile form drops the specialties field');
  check(!profileReads && el('profileOverview').hidden, 'opening awards does not read the editor');
  const medal = el('communityProfileAwards').querySelector('[data-award-key="words_500"]');
  medal.focus();
  medal.click();
  medal.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 0));
  check(el('writingAwardStrip').textContent.includes('初试锋芒'), 'equipping award updates strip live');
  check(equipWrites === 1 && document.activeElement.closest('[data-medal]')?.dataset.medal === 'words_500', 'equip once and retain focus');
  check(strip.querySelector('.js-open-awards') === awardButton, 'profile and equip refresh keep the original award button');
  el('returnProfile').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  check(profileReads === 1 && !el('profileColumns').hidden, 'open the profile editor from awards');
  el('communityBio').value = '第一次签名';
  el('profileForm').requestSubmit();
  el('profileForm').requestSubmit();
  el('communityBio').value = '后续修改';
  finishSave();
  await new Promise(resolve => setTimeout(resolve, 0));
  check(profileSaves === 1 && communityProfile.bio === '第一次签名' && el('communityBio').value === '后续修改',
    'do not overwrite new input or submit a second profile write');
  closeCommunity();
  check(document.activeElement === awardButton, 'closing the awards wall returns focus to the trigger');
  communityDetail = { profile: sampleCreator, projects: [], coWrittenProjects: [], activities: [] };
  renderCommunityCreatorDetail();
  const detailText = el('communityCreatorDetail').textContent;
  check(detailText.includes('12,500') && detailText.includes('万字灯塔') && detailText.includes('初试锋芒'), 'minimal creator card displays words, equipped pill and badge wall');
  check(detailText.includes('返回') && !detailText.includes('擅长方向') && !detailText.includes('合作状态'), 'minimal creator card has a back button and drops resume tags');
  communityDetail = { profile: sampleCreator, projects: [], coWrittenProjects: [{ id:'wb-demo', name:'雾港奇案', status:'in_progress', updatedAt:'2026-12-06 01:00:00', myCount:2, theirCount:1 }], activities: [] };
  renderCommunityCreatorDetail();
  check(el('communityCreatorDetail').textContent.includes('同舟笔友 · 合写过 1 部作品') && el('communityCreatorDetail').textContent.includes('我 2 段 · TA 1 段'), 'co-written block highlights shared novels');
  communityProfile = { ...sampleCreator, isSelf: true, archivedWorldbookCount: 2 };
  fillCommunityProfile();
  check(!el('communityProfileArchive').classList.contains('hidden') && el('communityProfileArchive').textContent.includes('2 本历史世界书'), 'self profile shows archive link when user owns archived worldbooks');
  communityProfile = { ...sampleCreator, isSelf: true, archivedWorldbookCount: 0 };
  fillCommunityProfile();
  check(el('communityProfileArchive').classList.contains('hidden') && el('communityProfileArchive').textContent === '', 'self profile hides archive link when count is 0');
  const legacyNote = document.querySelector('details.legacy-wb-note');
  check(legacyNote && !legacyNote.open && legacyNote.textContent.includes('雾港编年史') && legacyNote.textContent.includes('第七任守夜人'), 'historically linked project renders collapsed read-only legacy worldbook note');
  check(!document.querySelector('.wb-nameplate') && !document.querySelector('.wb-attach-bar'), 'no worldbook nameplate or attach bar rendered');
  check(document.querySelectorAll('.line-content button.wb-term').length === 0, 'no inline worldbook term highlighting rendered');
  check(document.querySelectorAll('[data-relay-tab]').length === 0, 'relay reference has no worldbook tab');
  check(typeof renderProjectFeedbackItems === 'undefined', 'project feedback renderer completely removed');
  const communityTabs = [...document.querySelectorAll('[data-community-tab]')];
  check(communityTabs.map(b => b.dataset.communityTab).join() === 'lobby,plaza,activity,works', 'plaza exposes a separate works tab');
  check(communityTabs.every(b => b.closest('#mainNav') && b.getAttribute('role') === 'tab'), 'plaza tab orientation follows the layout');
  await openCommunity('plaza', false);
  check(el('btnCommunity').getAttribute('aria-selected') === 'true' && el('communityPlazaPanel').textContent.includes('等你接力') && el('communityPlazaPanel').textContent.includes('最新段落'), 'plaza tab and two inline sections');
  check(!document.getElementById('communityDiscoverPanel') && !document.getElementById('communitySearch'), 'creator search directory is removed');
  check(normalizeCommunityTab('feed') === 'activity' && normalizeCommunityTab('subscriptions') === 'activity', 'legacy activity tabs map to activity');
  check(normalizeCommunityTab('recruitments') === 'plaza' && normalizeCommunityTab('collaboration') === 'plaza' && normalizeCommunityTab('discover') === 'plaza', 'retired tabs fall back to plaza');
  communityOpenRelays = [{ id:'wb-demo', name:'雾港奇案', creatorId:'owner', creatorName:'林叙', continuationCount:2, totalWords:1200, lastContinuationId:'c1', lastAuthorId:'owner', lastAuthorName:'林叙', lastAuthorAward:{key:'words_10000', title:'万字灯塔', tier:'gold'}, lastUpdatedAt:'2026-12-06 01:00:00', endingSnippet:'…铜摆闷响', isSubscribed:false }];
  communityRecentRelays = [{ id:'c1', projectId:'wb-demo', projectName:'雾港奇案', projectStatus:'in_progress', seq:1, authorId:'owner', authorName:'林叙', authorAward:null, wordCount:12, excerpt:'顾闻提灯走过钟楼', createdAt:'2026-12-06 01:00:00', isOpenForRelay:true }];
  renderCommunityPlaza();
  check(el('communityOpenRelays').textContent.includes('去接力') && el('communityOpenRelays').textContent.includes('铜摆闷响') && el('communityOpenRelays').textContent.includes('万字灯塔'), 'open-relay card shows go button, ending hook and last author title');
  check(el('communityRecentRelays').textContent.includes('读这一段') && el('communityRecentRelays').textContent.includes('空笔待续') && el('communityRecentRelays').textContent.includes('顾闻提灯走过钟楼'), 'recent relay card shows read button, open flag and excerpt');
  communityOpenRelays = Array.from({ length: 12 }, (_, index) => ({
    ...communityOpenRelays[0], id: 'relay-' + index, isSubscribed: index % 2 === 0,
  }));
  await openCommunity('plaza');
  const relayButtons = [...document.querySelectorAll('#communityOpenRelays .js-relay-go')];
  const firstAction = relayButtons[0].getBoundingClientRect();
  check(relayButtons.every(button => {
    const rect = button.getBoundingClientRect();
    return rect.height >= 44 && Math.abs(rect.right - firstAction.right) <= 1;
  }), 'relay action position stays stable with and without a subscription');
  check(!document.querySelector('[data-community-jump=latestRelayHeading]').hidden, 'both lists expose the shortcut');
  const body = document.scrollingElement;
  const trigger = document.querySelector('[data-open-relay=relay-9] .js-community-detail');
  trigger.scrollIntoView({ block: 'center', behavior: 'instant' });
  const top = body.scrollTop;
  check(top > 0, 'the tenth entry requires scrolling');
  await showCommunityCreator('owner', trigger);
  check(el('communityModal').open && document.activeElement === el('backToCommunityCreators'), 'creator card opens at its back button');
  check(el('communityCreatorDetail').querySelector('.creator-handle').textContent === '@linxu', 'a distinct account handle stays visible');
  communityLoaded.delete('plaza');
  await closeCommunityCreatorDetail();
  const returned = document.querySelector('[data-open-relay=relay-9] .js-community-detail');
  check(returned !== trigger && document.activeElement === returned && Math.abs(top - body.scrollTop) <= 1,
    'after refreshing a list with repeated authors, back returns to the same project and scroll offset ' + [returned !== trigger, document.activeElement === returned,top,body.scrollTop,returned?.getBoundingClientRect().top]);
  communityRecentRelays = [];
  renderCommunityPlaza();
  check(document.querySelector('[data-community-jump=latestRelayHeading]').hidden, 'no jump to an empty relay list');
  closeCommunity();
  const lockCard = renderProjectDetail({
    id:'lock-demo', name:'接力锁展示', status:'in_progress', creatorId:'reader', currentWriterId:'reader',
    lockExpiresAt:'2026-12-06 18:30:00', writerLockTimeoutHours:24, feedbackCount:5, continuations:[]
  });
  check(lockCard.includes('12-06 18:30') && lockCard.includes('24 小时无编辑将自动释放'), 'lock countdown shown in pen banner');
  check(!lockCard.includes('legacy-wb-note'), 'regular novel without legacy note renders zero worldbook UI');
  check(!lockCard.includes('js-feedback-compose') && !lockCard.includes('project-feedback') && !lockCard.includes('历史回响'), 'project feedback completely removed from project detail');
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'wf-room-'));
try {
  const styles = [...html.matchAll(/<link rel="stylesheet" href="\.\/([^"?]+)/g)].map(match=>read(match[1])).join('\n');
  const fixture = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link\b[^>]*>/g, '')
    .replace('</head>', () => '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">' +
      '<style>' + styles + '</style><script>' + before + '</script></head>')
    .replace('</body>', () => '<script>' + (read('site-account.js') + '\n' + read('site-novel-tabs.js') + '\n' + read('wf.js')) + '</script><script>window.onload=async()=>{try {await ('+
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
