const API_CANDIDATES = window.WF_SITE_CONFIG.getApiBases();

let state = {
  user: null,
  emailBindRequired: false,
  projects: [],
  projectsPage: 1,
  projectsHasMore: false,
  projectsLoadingMore: false,
  selectedProjectId: null,
  detail: null,
  activeApiBase: API_CANDIDATES[0] || '',
  projectDetailRequest: 0,
  focusWriteAfterRender: null,
  workspace: null,
  workspaceRequest: 0,
  inkBalance: null,
};

const el = (id) => document.getElementById(id);
const toast = (text, isErr = false) => {
  const node = document.querySelector('dialog[open] :is(.js-writing-toast, .toast)') || el('toast');
  node.textContent = text;
  node.classList.toggle('err', isErr);
  node.classList.add('show');
  clearTimeout(node.dismissTimer);
  node.dismissTimer = setTimeout(() => node.classList.remove('show'), isErr ? 4000 : 2000);
};

// 将浏览器/网络原始报错转换为用户可读的中文提示；原始信息仍可在控制台排查
const userErrorMessage = (error) => {
  const raw = String((error && error.message) || error || '').trim();
  if (error && error.name === 'AbortError') return '请求已取消';
  if (/failed to fetch|networkerror|network request failed|load failed|network error|fetch failed/i.test(raw)) return '网络连接失败，请检查网络后重试';
  if (/timed? ?out/i.test(raw)) return '请求超时，请稍后重试';
  if (/unexpected token|invalid json|is not valid json|json parse/i.test(raw)) return '服务器返回数据异常，请稍后重试';
  if (/^HTTP \d{3}$/.test(raw)) return `请求失败（${raw}）`;
  return raw || '操作失败，请稍后重试';
};

function newRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
}

async function api(path, options = {}) {
  const signal = options.signal || window.WF_SITE_CONFIG?.readSignal?.(path, options.method, options.readGroup);
  let lastError = null;
  for (const base of API_CANDIDATES) {
    const endpoint = base + '/wf/api' + path;
    try {
      const resp = await (window.WF_SITE_CONFIG?.accountFetch || fetch)(endpoint, {
        method: options.method || 'GET',
        signal,
        credentials: 'include',
        headers: options.body
          ? { 'Content-Type': 'application/json', ...(options.headers || {}) }
          : options.headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
      });

      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : await resp.text();
      if (!resp.ok) {
        const msg = data && data.error ? data.error : '请求失败';
        const error = new Error(msg);
        error.responseReceived = true;
        error.status = resp.status;
        if (data && data.code) error.code = String(data.code);
        if (['OPENING_DRAFT_CHANGED', 'CONTINUATION_DRAFT_CHANGED'].includes(error.code)) error.snapshot = data;
        // 已打开的旧标签页兜底：业务调用被强制绑定门禁拦下时，立即切回绑定视图
        if (resp.status === 403 && error.code === 'EMAIL_BIND_REQUIRED') {
          switchToMandatoryBindGate();
        }
        throw error;
      }
      state.activeApiBase = base;
      return data;
    } catch (e) {
      if (e.accountMismatch) throw e;
      if (options.signal?.aborted) throw e;
      if (signal?.aborted) throw new Error('读取超时，请重试');
      if (e.responseReceived) throw e;
      lastError = e;
    }
  }
  throw lastError || new Error('请求失败');
}

function fmtTime(v) {
  return String(v || '').replace('T', ' ').slice(0, 19);
}

function authVisible(loggedIn) {
  if (loggedIn) bindNovelWorkspace();
  el('authArea').classList.toggle('hidden', loggedIn);
  el('appArea').classList.toggle('hidden', !loggedIn);
  el('accountActions').classList.toggle('hidden', !loggedIn);
  if (!loggedIn) renderWritingAwardStrip(null);
}

// 全员强制绑定邮箱：未绑定前不进入任何业务视图，也不发起任何业务请求。
// 视图不可跳过：只保留「退出登录」，方便用户换账号登录后再绑定。
function applyMandatoryBindGate(required) {
  const gate = Boolean(required);
  state.emailBindRequired = gate;
  const area = el('mandatoryEmailBindArea');
  if (area) area.classList.toggle('hidden', !gate);
  if (gate) {
    el('authArea').classList.add('hidden');
    el('appArea').classList.add('hidden');
    el('accountActions').classList.remove('hidden');
    el('btnAdmin').classList.add('hidden');
    renderWritingAwardStrip(null);
    const who = el('whoami');
    if (who) who.textContent = `当前用户：${state.user?.username || ''}`;
    loadCaptcha('bind').catch(() => {});
    return;
  }
  const adminButton = el('btnAdmin');
  if (adminButton) adminButton.classList.toggle('hidden', state.user?.role !== 'admin');
}

let mandatoryBindSwitching = false;
function switchToMandatoryBindGate() {
  if (mandatoryBindSwitching || state.emailBindRequired) return;
  mandatoryBindSwitching = true;
  Promise.resolve()
    .then(() => bootstrap())
    .catch(() => {})
    .finally(() => { mandatoryBindSwitching = false; });
}

async function bootstrap() {
  let me;
  try {
    me = await api('/auth/me');
    window.WF_SITE_CONFIG?.announceSession?.(me);
  } catch {
    applyMandatoryBindGate(false);
    authVisible(false);
    el('authArea').classList.add('hidden');
    window.WF_SITE_CONFIG.sessionUnavailable(bootstrap);
    return;
  }
  // The API can have a host-only cookie. Only a confirmed guest on the
  // plain hall route should be sent to the public catalogue.
  const entry = new URLSearchParams(location.search);
  if (location.pathname === '/wf.html' && me.loggedIn === false &&
      !['login','project','next','openOpening','panel'].some(key => entry.has(key)) &&
      !/^#(plaza|activity|works)$/.test(location.hash)) {
    location.replace('./shelf.html?hall=1');
    return;
  }
  state.user = me.user || null;
  if (me.loggedIn && me.emailBindRequired === true) {
    // 强制绑定门禁：到此为止，不加载项目、工作台、勋章等任何业务数据
    applyMandatoryBindGate(true);
    return;
  }
  // 从旧登录页或收藏的登录地址进入时，账号可能已在另一页登录。
  if (me.loggedIn && authDestination) {
    location.replace(authDestination.url);
    return;
  }
  applyMandatoryBindGate(false);
  authVisible(me.loggedIn);
  renderWhoami();
  if (!me.loggedIn) return;
  el('msgDot')?.classList.toggle('show', me.unreadCount > 0);
  const params = consumeStoryEntry();
  const openOpeningRequested = params.get('openOpening') === '1';
  const requestedProjectId = params.get('project') || '';
  const accountPanel = params.get('panel');
  if (accountPanel === 'profile' || accountPanel === 'messages') {
    const url = new URL(location.href);
    url.searchParams.delete('panel');
    try { history.replaceState(history.state, '', url); } catch { /* 受限框架内仍可打开 */ }
    if (accountPanel === 'profile') openProfileSection();
    else openMessageCenter();
  }
  const resumeId = requestedProjectId ? null : lastReadId();
  state.selectedProjectId = requestedProjectId || resumeId;
  el('recentRead').hidden = true;

  el('adminPanel').classList.add('hidden');
  el('btnAdmin').setAttribute('aria-expanded', 'false');
  const app = el('appArea');
  // A completed sign-in can leave focus and scroll at the bottom of the form.
  // The explicit invitation always lands at the chosen work, never in the editor.
  const direct = requestedProjectId && !location.hash && (params.get('from') === 'edition' ||
    (window.scrollY < 4 && document.activeElement === document.body && !window.matchMedia('(min-width: 980px)').matches));
  app.classList.toggle('story-entry', Boolean(direct));
  // The first lobby rows and the writing progress arrive independently.
  // Reserve their space before painting, without delaying a usable story.
  app.classList.add('lobby-pending');
  const awards = el('writingAwardStrip');
  if (awards.classList.contains('hidden')) {
    awards.classList.remove('hidden');
    awards.setAttribute('aria-busy', 'true');
    awards.textContent = '正在读取写作进度…';
  }
  const loading = Promise.all([novelTabs.start(), refreshProjects(resumeId), refreshCreatorWorkspace()]);
  if (openOpeningRequested) openComposer();
  if (direct) {
    el('returnProjectList').hidden = false;
    await keepStoryInView(requestedProjectId, loading, focusProjectPanel());
  } else await loading;
  if (!openOpeningRequested && requestedProjectId && communityTab === 'lobby' &&
      requestedProjectId === state.selectedProjectId && state.detail?.id === requestedProjectId &&
      !document.querySelector('dialog[open]')) {
    if (params.get('read') === '1') return openReader(requestedProjectId, state.detail);
    if (params.get('draft') === '1') {
      const panel = el('projectDetail').querySelector('.saved-relay');
      if (panel) {
        panel.open = true;
        panel.querySelector('summary').focus({ preventScroll: true });
        panel.scrollIntoView({ block: 'center' });
      } else if (state.detail.currentWriterId !== state.user?.id) toast('当前没有可取回的草稿');
      return;
    }
    if (params.get('resume') === '1' && state.detail.currentWriterId === state.user?.id) {
      // 始终走已有编辑器的草稿和冲突处理。过期的书房链接只能查看作品，不会接笔。
      const write = el('projectDetail').querySelector('.js-focus-write:enabled');
      if (write) {
        write.focus({ preventScroll: true });
        write.click();
        return;
      }
    }
  }
  const line = params.get('line');
  if (requestedProjectId && line && !openOpeningRequested && state.selectedProjectId === requestedProjectId) {
    focusNoticeLine(requestedProjectId, line === 'latest' ? '' : line);
  }
}

function restoreStoryTop(panel, position) {
  if (communityTab !== 'lobby') return;
  if (window.matchMedia('(min-width: 980px)').matches) return;
  if (position > panelScrollOffset(panel) + 2) {
    const activeBar = panel.querySelector('.project-reading-actions:focus-within');
    if (!activeBar || activeBar.getBoundingClientRect().top >= innerHeight) return;
  }
  const delta = panel.getBoundingClientRect().top - position;
  if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: 'instant' });
}

function panelScrollOffset(panel) {
  return parseFloat(getComputedStyle(panel).scrollMarginTop) || 0;
}

// 短书架可能在 ResizeObserver 前就改变滚动范围。加载提示和书卡先后变化时，
// 分别以眼前的正文位置为准，保留请求期间用户自己滚过的距离。
function keepStoryDuringLobbyUpdate(update) {
  const panel = el('projectDetailPanel');
  if (lobbyScope !== 'subscribed' && !panel.contains(document.activeElement)) return update();
  const before = panel.getBoundingClientRect().top;
  update();
  restoreStoryTop(panel, before);
}

// A slow shelf can grow *above* the first paragraph. Some browsers compensate
// for this automatically. Correct only the remaining displacement while the
// initial requests are outstanding, following the reader's own scrolling.
async function keepStoryInView(projectId, loading, headingFocus) {
  if (typeof ResizeObserver !== 'function') return loading;
  const panel = el('projectDetailPanel');
  const top = () => panel.getBoundingClientRect().top;
  let position = top();
  const remember = () => {
    if (!headingFocus || headingFocus.aborted) position = top();
  };
  const adjust = () => {
    if (state.selectedProjectId === projectId && document.activeElement === el('projectDetailTitle')) {
      restoreStoryTop(panel, position);
    }
  };
  const observer = new ResizeObserver(adjust);
  for (const id of ['writingAwardStrip', 'creatorWorkspace', 'projectsPanel']) observer.observe(el(id));
  window.addEventListener('scroll', remember, { passive: true });
  try {
    await loading;
    adjust();
  } finally {
    window.removeEventListener('scroll', remember);
    observer.disconnect();
  }
}

function scrollToSection(target) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

let storyAlignment;
function focusProjectPanel() {
  const panel = el('projectDetailPanel');
  if (window.matchMedia('(min-width: 980px)').matches) {
    const top = panel.getBoundingClientRect().top;
    if (top >= panelScrollOffset(panel) && top < window.innerHeight / 2) return;
  }
  // 与正文直链共享高度。替换为加载占位或短篇时，下面仍要有空间让标题停在页首。
  el('appArea').classList.add('story-entry');
  return focusStoryTarget(el('projectDetailTitle'), panel);
}

// 转屏时按原书或标题定位，用户开始阅读、切焦点或滚动后即停止。
function focusStoryTarget(target, panel = null) {
  storyAlignment?.abort();
  target.focus({ preventScroll: true });
  const view = panel || target;
  const controller = new AbortController();
  storyAlignment = controller;
  const { signal } = controller;
  const stop = () => controller.abort();
  const active = () => document.activeElement === target;
  let width, height, start;
  const align = () => {
    if (!active()) return stop();
    view.scrollIntoView({ block: panel ? 'start' : 'center', behavior: 'instant' });
    width = window.innerWidth;
    height = window.innerHeight;
    start = view.getBoundingClientRect().top;
  };
  align();
  for (const type of ['pointerdown', 'touchstart', 'wheel', 'keydown']) {
    window.addEventListener(type, stop, { capture: true, passive: true, signal });
  }
  window.addEventListener('focusin', () => { if (!active()) stop(); }, { signal });
  window.addEventListener('scroll', () => {
    // 迟到的书架会改变 scrollY，却不一定移动屏幕上的标题。
    if (window.innerWidth === width && window.innerHeight === height &&
        (!active() || Math.abs(view.getBoundingClientRect().top - start) > 1)) stop();
  }, { signal, passive: true });
  window.addEventListener('resize', align, { signal });
  return signal;
}

async function selectProjectById(projectId) {
  if (!projectId) return;
  showLobbyForDetail();
  state.selectedProjectId = projectId;
  if (state.focusWriteAfterRender !== projectId) state.focusWriteAfterRender = null;
  renderProjectBriefList();
  if (!await loadProjectDetail(projectId) || communityTab !== 'lobby') return false;
  updateProjectUrl(projectId);
  return true;
}

function consumeStoryEntry() {
  const url = new URL(location.href);
  const params = new URLSearchParams(url.search);
  if (params.get('from') === 'edition') url.searchParams.delete('from');
  for (const key of ['openOpening', 'read', 'resume', 'draft', 'login']) {
    if (params.get(key) === '1') url.searchParams.delete(key);
  }
  if (url.href !== location.href) {
    try { history.replaceState(history.state, '', url); } catch { /* Navigation still works in restricted frames. */ }
  }
  return params;
}

function updateProjectUrl(projectId) {
  if (!/^https?:$/.test(location.protocol)) return;
  const url = new URL(location.href);
  url.searchParams.delete('line');
  if (projectId) url.searchParams.set('project', projectId);
  else url.searchParams.delete('project');
  if (url.href !== location.href) {
    try { history.replaceState(history.state, '', url); } catch { /* Navigation still works in restricted frames. */ }
  }
}

function forgetProject(projectId) {
  forgetParagraphDrafts(projectId);
  clearRecentRead(projectId);
  try { localStorage.removeItem(readerKey({ id: projectId })); } catch { /* Storage is optional. */ }
  if (state.selectedProjectId !== projectId) return;
  state.selectedProjectId = state.detail = null;
  state.projectDetailRequest++;
  el('projectDetail').replaceChildren();
  updateProjectUrl(null);
}

window.addEventListener('wf-notices-read', () => {
  refreshUnreadDot().catch(() => {});
  refreshCreatorWorkspace().catch(() => {});
});

async function refreshUnreadDot() {
  if (!state.user) return;
  const r = await api('/messages/unread-count');
  el('msgDot')?.classList.toggle('show', r.unreadCount > 0);
}

const AWARD_TIER_CLASSES = new Set(['bronze', 'silver', 'gold', 'vermilion', 'obsidian']);
let writingAwardsData = null;

function formatWordNumber(value) {
  return Number(value || 0).toLocaleString('zh-CN');
}

function awardTierClass(tier) {
  return AWARD_TIER_CLASSES.has(tier) ? `tier-${tier}` : 'tier-gold';
}

function awardPillHtml(award, extraClass = '') {
  if (!award || !award.title) return '';
  const cls = ['award-pill', awardTierClass(award.tier), extraClass].filter(Boolean).join(' ');
  return `<span class="${cls}" title="${escapeHtml(award.description || award.title)}">${escapeHtml(award.title)}</span>`;
}

const PRACTICE_TITLE_TIERS = new Set(['bronze', 'silver', 'gold', 'vermilion', 'obsidian']);
const NAMECARD_STYLES = new Set(['vermilion', 'gilded', 'jade']);

// 墨滴限定称号：与字数/连更勋章并列展示，但用圆角虚线和墨点视觉区分。
function practiceTitlePillHtml(title, extraClass = '') {
  if (!title || !title.title) return '';
  const tier = PRACTICE_TITLE_TIERS.has(title.tier) ? title.tier : 'gold';
  const cls = ['practice-title-pill', `title-tier-${tier}`, extraClass].filter(Boolean).join(' ');
  return `<span class="${cls}" title="墨滴限定称号 · ${escapeHtml(title.title)}">${escapeHtml(title.title)}</span>`;
}

function namecardStyleClass(namecard) {
  if (!namecard || !NAMECARD_STYLES.has(namecard.style)) return '';
  return `namecard-${namecard.style}`;
}

function giftSummaryText(summary) {
  const items = Array.isArray(summary?.items) ? summary.items : [];
  return items.map((item) => {
    const badge = item.badge || item.label || '礼';
    return `${escapeHtml(badge)}×${Number(item.count || 0)}`;
  }).join(' · ');
}

function giftSummaryHtml(line, seq) {
  const summary = line?.giftSummary;
  const items = Array.isArray(summary?.items) ? summary.items : [];
  if (!items.length) return '';
  const label = seq ? `第 ${seq} 段` : '本段';
  return `<button class="gift-summary js-gift-summary" type="button" data-line-id="${escapeHtml(line.id)}" data-line-seq="${Number(seq) || 0}" aria-label="查看${escapeHtml(label)}文房赠礼明细">
    <span class="gift-summary-items">${giftSummaryText(summary)}</span>
    <span class="gift-summary-total">共 ${Number(summary.totalCount || 0)} 份 · ${Number(summary.totalInk || 0)} 墨滴</span>
  </button>`;
}

function announceUnlockedAwards(awards) {
  if (!Array.isArray(awards) || !awards.length) return;
  const titles = awards.map((item) => `「${item.title}」`).join('、');
  toast(`恭喜解锁写作称号${titles}！可在「账号 · 个人资料」中佩戴展示`);
  refreshUnreadDot().catch(() => {});
}

function renderWritingAwardStrip(summary) {
  const strip = el('writingAwardStrip');
  if (!strip) return;
  strip.removeAttribute('aria-busy');
  if (!state.user || !summary) {
    strip.classList.add('hidden');
    strip.innerHTML = '';
    return;
  }
  strip.classList.remove('hidden');
  // 资料和勋章会在对话框中刷新。保留原生 dialog 记住的触发按钮，不中途换掉节点。
  if (!strip.querySelector('.js-open-awards')) {
    strip.innerHTML = `
      <div class="award-strip-main"></div>
      <button type="button" class="soft js-open-awards"></button>
    `;
    strip.onclick = () => {
      strip.querySelector('.js-open-awards').focus({ preventScroll: true });
      openProfileSection('communityProfileAwards');
    };
  }
  strip.querySelector('.js-open-awards').innerHTML =
    `写作勋章${summary.equippedAward ? awardPillHtml(summary.equippedAward) : ''}`;
  strip.querySelector('.award-strip-main').innerHTML = `
    <div class="award-strip-metrics">
      <span class="award-strip-stat">今日 <strong>${formatWordNumber(summary.todayWords)}</strong> 字</span>
      <span class="award-strip-stat">累计 <strong>${formatWordNumber(summary.totalWords)}</strong> 字</span>
    </div>
  `;
}

let awardRevision = 0;
let awardsRequestId = 0;
let pendingAward = null;
const awardTracks = Array.from(el('awardTracks').querySelectorAll('[role="tab"]'));

function selectAwardTrack(selected) {
  for (const tab of awardTracks) {
    const current = tab === selected;
    tab.tabIndex = current ? 0 : -1;
    tab.setAttribute('aria-selected', String(current));
    el(tab.getAttribute('aria-controls')).hidden = !current;
  }
}

awardTracks.forEach((tab, index) => {
  tab.onclick = () => selectAwardTrack(tab);
  tab.onkeydown = event => {
    const other = (index + 1) % awardTracks.length;
    const move = { ArrowLeft: other, ArrowRight: other, Home: 0, End: awardTracks.length - 1 }[event.key];
    if (move === undefined) return;
    event.preventDefault();
    awardTracks[move].focus({ preventScroll: true });
    selectAwardTrack(awardTracks[move]);
  };
});

function awardRow(item) {
  const threshold = `${formatWordNumber(item.threshold)} ${item.unit}`;
  const progress = item.unlocked
    ? `已解锁${item.unlockedAt ? ' · ' + fmtTime(item.unlockedAt).slice(0, 10) : ''}`
    : `${formatWordNumber(item.currentValue)} / ${threshold}`;
  const action = item.equipped ? '卸下称号' : '佩戴称号';
  return `
    <article class="award-card ${item.unlocked ? 'unlocked' : 'locked'} ${item.equipped ? 'equipped' : ''}" data-medal="${escapeHtml(item.key)}">
      <div class="award-identity">${awardPillHtml(item)}<span class="award-threshold">${escapeHtml(threshold)}</span></div>
      <p class="award-desc">${escapeHtml(item.description)}</p>
      <div class="award-progress">
        <span>${escapeHtml(progress)}</span>
        <div class="award-progress-track" aria-hidden="true"><div class="award-progress-fill" style="width:${item.unlocked ? 100 : Number(item.progressPct) || 0}%"></div></div>
      </div>
      ${item.unlocked
        ? `<button type="button" class="${item.equipped ? 'ghost' : 'soft'} js-equip-award" data-award-key="${escapeHtml(item.equipped ? '' : item.key)}" aria-label="${action}，${escapeHtml(item.title)}">${action}</button>`
        : '<span class="award-lock-label">未解锁</span>'}
    </article>`;
}

function syncAwardButtons() {
  for (const button of el('awardsWall').querySelectorAll('.js-equip-award')) {
    const active = button.dataset.awardKey === pendingAward;
    button.setAttribute('aria-disabled', String(pendingAward !== null));
    button.textContent = active ? '处理中…' : button.dataset.awardKey ? '佩戴称号' : '卸下称号';
  }
}

function renderWritingAwardsWall(data) {
  const { summary, awards } = data;
  const active = document.activeElement?.closest('#awardsWall [data-medal]');
  el('awardStats').innerHTML = `
    <div><span>累计<span class="stat-detail">有效字数</span></span><strong>${formatWordNumber(summary.totalWords)}<span class="stat-unit"> 字</span></strong></div>
    <div><span>今日<span class="stat-detail">有效字数</span></span><strong>${formatWordNumber(summary.todayWords)}<span class="stat-unit"> 字</span></strong></div>
    <div><span><span class="stat-detail">当前</span>连更</span><strong>${formatWordNumber(summary.currentStreak)} 天</strong></div>
    <div><span>最长<span class="stat-detail">连更</span></span><strong>${formatWordNumber(summary.longestStreak)} 天</strong></div>`;
  el('currentAward').innerHTML = summary.equippedAward
    ? '当前称号 ' + awardPillHtml(summary.equippedAward) : '暂未佩戴写作称号';
  const next = summary.nextWordAward;
  if (next) el('currentAward').append(` · 距「${next.title}」还差 ${formatWordNumber(next.remaining)} 字`);
  for (const tab of awardTracks) {
    const items = awards.filter(item => item.track === tab.dataset.awardTrack);
    const count = items.filter(item => item.unlocked).length;
    tab.querySelector('span').textContent = `${count}/${items.length}`;
    tab.setAttribute('aria-label', `${tab.firstChild.textContent.trim()}，${items.length} 枚中已解锁 ${count} 枚`);
    const list = el(tab.getAttribute('aria-controls'));
    list.innerHTML = items.map(awardRow).join('');
    list.tabIndex = items.some(item => item.unlocked) ? -1 : 0;
  }
  el('awardsLoading').hidden = true;
  el('awardsWall').hidden = false;
  syncAwardButtons();
  if (active) el('awardsWall').querySelector(`[data-medal="${CSS.escape(active.dataset.medal)}"] button`)?.focus({ preventScroll: true });
}

function acceptWritingAwards(data) {
  if (!data?.summary || !Array.isArray(data.awards)) throw new Error('勋章暂时无法显示');
  writingAwardsData = { summary: data.summary, awards: data.awards };
  if (state.workspace) state.workspace.writingAwards = data.summary;
  renderWritingAwardStrip(data.summary);
  renderWritingAwardsWall(writingAwardsData);
  if (el('communityModal').open) communityLoaded.add('awards');
}

async function loadWritingAwards() {
  const requestId = ++awardsRequestId;
  el('awardsLoading').hidden = false;
  el('awardsWall').hidden = true;
  el('awardsLoadStatus').textContent = '正在读取写作勋章…';
  el('retryAwards').hidden = true;
  try {
    const data = await api('/writing-awards/me', { readGroup: 'writing-awards' });
    if (requestId === awardsRequestId) acceptWritingAwards(data);
  } catch (error) {
    if (requestId !== awardsRequestId) return;
    el('awardsLoadStatus').textContent = userErrorMessage(error);
    el('retryAwards').hidden = false;
  }
}

el('awardsWall').addEventListener('click', event => {
  const button = event.target.closest('.js-equip-award');
  if (button) equipWritingAward(button.dataset.awardKey || '');
});

async function equipWritingAward(awardKey) {
  if (pendingAward !== null) return;
  pendingAward = awardKey;
  syncAwardButtons();
  try {
    const data = await api('/writing-awards/equip', { method: 'POST', body: { awardKey } });
    // 佩戴回执比同一时间尚未结束的勋章和工作台读取更新。
    ++awardsRequestId;
    ++awardRevision;
    acceptWritingAwards(data);
    communityLoaded.delete('plaza');
    communityDetail = null;
    toast(data.equippedAward ? `已佩戴写作称号「${data.equippedAward.title}」` : '已卸下写作称号');
    if (state.selectedProjectId) loadProjectDetail(state.selectedProjectId).catch(() => {});
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    pendingAward = null;
    syncAwardButtons();
  }
}

function renderCreatorWorkspace() {
  const workspace = state.workspace;
  renderWritingAwardStrip(workspace?.writingAwards || null);
  const root = el('creatorWorkspaceContent');
  const activeWriting = workspace?.activeWriting || [];
  const opening = workspace?.openingDraft;
  const local = pendingOpeningDraft || readOpeningDraft(false);
  const preferLocal = local && (!workspace || (local.needsSync !== false &&
    (openingConflict || !opening || openingDraftEpoch(local) >= openingDraftEpoch(opening))));
  const hasOpening = preferLocal ? openingDraftHasContent(local) : !!opening;
  el('openComposerBtn').textContent = hasOpening ? '继续开篇' : '写新开篇';
  el('creatorWorkspace').classList.toggle('hidden', !activeWriting.length);
  root.innerHTML = activeWriting.map((item) => `
    <article class="workspace-item">
      <h3>${escapeHtml(item.projectName)}</h3>
      <button type="button" data-workspace-writing="${escapeHtml(item.projectId)}">接着写</button>
    </article>
  `).join('');
  bindCreatorWorkspaceActions(root);
}

async function refreshCreatorWorkspace() {
  if (!state.user) return;
  const requestId = ++state.workspaceRequest;
  const revision = awardRevision;
  try {
    const data = await api('/creator/workspace?view=lobby');
    if (requestId !== state.workspaceRequest) return;
    state.workspace = data.workspace || null;
    if (state.workspace && revision !== awardRevision && writingAwardsData) state.workspace.writingAwards = writingAwardsData.summary;
    renderCreatorWorkspace();
  } catch {
    if (requestId !== state.workspaceRequest) return;
    renderCreatorWorkspace();
  }
}

function refreshCreatorWorkspaceSoon() {
  if (!state.user) return;
  refreshCreatorWorkspace();
}

function bindCreatorWorkspaceActions(root) {
  root.querySelectorAll('[data-workspace-writing]').forEach((button) => {
    button.onclick = async () => {
      const projectId = button.dataset.workspaceWriting;
      state.focusWriteAfterRender = projectId;
      await selectProjectById(projectId);
    };
  });
}

const PROJECT_SUMMARY_PAGE_SIZE = 50;
let lobbyGeneration = 0;
let lobbyRetry = false;
let lobbyLoading = false;
let lobbyFailed = false;
let lobbyQuery = '';
let lobbyScope = 'all';
let lobbyTimer;
const lobbyList = el('projectBriefList');

// The open story (including comments and the writer's editor) survives a new list query.
function projectById(id) {
  return state.detail?.id === id ? state.detail : state.projects.find(p => p.id === id);
}

function lobbyPath(page) {
  const params = new URLSearchParams({ summary: '1', page, limit: PROJECT_SUMMARY_PAGE_SIZE });
  if (lobbyQuery) params.set('q', lobbyQuery);
  if (lobbyScope !== 'all') params.set('scope', lobbyScope);
  return '/projects?' + params;
}

function syncLobbyStatus() {
  const count = state.projects.length;
  const filtered = lobbyQuery || lobbyScope !== 'all';
  const status = el('lobbyStatus');
  const reset = el('resetLobby');
  lobbyList.setAttribute('aria-busy', String(lobbyLoading || state.projectsLoadingMore));
  lobbyList.inert = lobbyLoading;
  reset.hidden = lobbyLoading || !(lobbyFailed || lobbyRetry || (filtered && !count));
  reset.textContent = lobbyRetry ? '重试加载' : lobbyFailed ? '重新加载' : '查看全部作品';
  status.classList.toggle('lobby-empty', !lobbyLoading && (lobbyFailed || !count));
  if (lobbyLoading) status.textContent = '正在查找作品…';
  else if (lobbyFailed) status.textContent = '暂时无法加载作品，请重试。';
  else if (lobbyRetry) status.textContent = '后续作品加载失败';
  else if (state.projectsLoadingMore) status.textContent = '正在加载…';
  else if (!count) {
    const empty = {
      all: ['还没有作品', '写下第一段吧。'],
      open: ['暂时没有可接力的作品', '先读读其他作品，稍后再来看看。'],
      subscribed: ['还没有追更作品', '在作品详情点「更多 → 追更作品」，就能在这里找到它。'],
      mine: ['还没有参与创作的作品', '这里会显示你发起或续写过的作品。'],
    };
    const [headingText, hint] = lobbyQuery ? ['没有匹配的作品', lobbyScope === 'all'
      ? '试试更短的书名，或输入创建者的用户名。'
      : '点「全部」在所有作品中查找，也可以换个关键词。'] : empty[lobbyScope];
    const heading = document.createElement('strong');
    heading.textContent = headingText;
    status.replaceChildren(heading, hint);
  } else {
    status.textContent = (state.projectsHasMore ? '已加载 ' : filtered ? '找到 ' : '共 ') + count + ' 部';
  }
  scheduleLobbyControls();
}

// Only the catalogue scrolls. In particular, never use scrollIntoView here:
// it would move the article and the entire window along with the selected row.
function focusCatalogueRow(row) {
  if (!row || lobbyList.inert) return;
  const box = lobbyList.getBoundingClientRect(), book = row.getBoundingClientRect();
  lobbyList.scrollTop += book.top - box.top - (box.height - book.height) / 2;
  row.focus({ preventScroll:true });
}
el('locateBook').onclick = () => focusCatalogueRow(lobbyList.querySelector('[aria-pressed="true"]'));

const lobbyPanelCard = el('projectsPanel');
const desktopCatalogue = window.matchMedia('(min-width: 980px)');
let lobbyFrame;
function scheduleLobbyControls() {
  if (lobbyFrame) return;
  lobbyFrame = requestAnimationFrame(() => {
    lobbyFrame = null;
    // Keep the footer reachable both below the page header and when the list sticks.
    if (desktopCatalogue.matches && lobbyPanelCard.offsetHeight) {
      const inset = Math.round(lobbyPanelCard.getBoundingClientRect().top) + 'px';
      if (lobbyPanelCard.style.getPropertyValue('--catalogue-inset') !== inset) {
        lobbyPanelCard.style.setProperty('--catalogue-inset', inset);
      }
    }
    if (!lobbyList.clientHeight) {
      el('lobbyScroll').hidden = el('locateBook').hidden = true;
      return;
    }
    const space = lobbyList.scrollHeight - lobbyList.clientHeight;
    lobbyList.classList.toggle('has-overflow', space >= 2);
    const last = space - lobbyList.scrollTop < 2;
    lobbyList.classList.toggle('more-above', lobbyList.scrollTop >= 2);
    lobbyList.classList.toggle('more-below', !last);
    const more = !lobbyLoading && !lobbyFailed && state.projectsHasMore;
    el('lobbyScroll').hidden = space < 2 && !more;
    el('lobbyUp').disabled = lobbyList.scrollTop < 2;
    el('lobbyDown').disabled = last && (!more || state.projectsLoadingMore || lobbyRetry);
    const selected = lobbyList.querySelector('[aria-pressed="true"]')?.getBoundingClientRect();
    const box = lobbyList.getBoundingClientRect();
    el('locateBook').hidden = !selected || !el('resetLobby').hidden || lobbyLoading ||
      (selected.top >= box.top - 1 && selected.bottom <= box.bottom + 1);
  });
}

function scrollCatalogue(direction) {
  const bottom = lobbyList.scrollHeight - lobbyList.clientHeight;
  if (direction > 0 && bottom - lobbyList.scrollTop < 2) {
    loadNextProjects();
    return;
  }
  // Keep one standard row for context, unless that would leave only a sliver to scroll.
  let target = lobbyList.scrollTop + direction * Math.max(60, lobbyList.clientHeight - 60);
  if (direction > 0 && bottom - target < 30) target = bottom;
  if (direction < 0 && target < 30) target = 0;
  lobbyList.scrollTo({
    top: target,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}
el('lobbyUp').onclick = () => scrollCatalogue(-1);
el('lobbyDown').onclick = () => scrollCatalogue(1);
let lastLobbyTop = 0;
lobbyList.addEventListener('scroll', () => {
  const down = lobbyList.scrollTop > lastLobbyTop;
  lastLobbyTop = lobbyList.scrollTop;
  scheduleLobbyControls();
  if (down && !lobbyRetry && lobbyList.scrollHeight - lobbyList.clientHeight - lastLobbyTop <= 96) loadNextProjects();
}, { passive:true });
window.addEventListener('scroll', () => {
  if (desktopCatalogue.matches && communityTab === 'lobby') scheduleLobbyControls();
}, { passive:true });
window.addEventListener('resize', scheduleLobbyControls);
lobbyPanelCard.addEventListener('animationend', event => {
  if (event.target === lobbyPanelCard) scheduleLobbyControls();
});
if (typeof ResizeObserver === 'function') {
  const sizes = new ResizeObserver(scheduleLobbyControls);
  for (const node of [lobbyList, el('creatorWorkspace'), el('writingAwardStrip')]) sizes.observe(node);
}

async function refreshLobby() {
  clearTimeout(lobbyTimer);
  const generation = ++lobbyGeneration;
  lobbyLoading = true;
  lobbyFailed = lobbyRetry = state.projectsLoadingMore = false;
  keepStoryDuringLobbyUpdate(syncLobbyStatus);
  let data;
  try {
    data = await api(lobbyPath(1), { readGroup: 'lobby' });
  } catch {
    if (generation !== lobbyGeneration) return;
    lobbyLoading = false;
    lobbyFailed = true;
    if (!state.selectedProjectId) el('projectDetail').innerHTML = '<p class="muted">请在作品大厅重新加载作品。</p>';
    renderProjectBriefList();
    return;
  }
  if (generation !== lobbyGeneration) return;
  lobbyLoading = false;
  state.projects = data.projects || [];
  state.projectsPage = 1;
  state.projectsHasMore = Boolean(data.hasMore);
  const first = !state.selectedProjectId && state.projects[0];
  if (first) state.selectedProjectId = first.id;
  if (!state.selectedProjectId) el('projectDetail').innerHTML = '<p class="muted">暂无作品可查看。</p>';
  renderProjectBriefList();
  if (first) await loadProjectDetail(first.id);
}

async function refreshProjects(resumeId = null) {
  const selected = state.selectedProjectId;
  await Promise.all([refreshLobby(), selected && loadProjectDetail(selected, { resuming: selected === resumeId })]);
}

function searchLobby(scope, delay = 0) {
  const field = el('projectSearch');
  clearTimeout(lobbyTimer);
  window.WF_SITE_CONFIG?.cancelRead?.('lobby');
  ++lobbyGeneration; // Invalidate even during debounce, including old page-two responses.
  lobbyQuery = field.value.trim();
  lobbyScope = scope;
  lobbyRetry = state.projectsLoadingMore = false;
  lobbyLoading = true;
  lobbyFailed = false;
  lobbyList.scrollTop = lastLobbyTop = 0;
  el('clearProjectSearch').hidden = !field.value;
  document.querySelectorAll('[data-lobby-scope]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.lobbyScope === scope));
  });
  renderProjectBriefList();
  if (delay) lobbyTimer = setTimeout(refreshLobby, delay);
  else refreshLobby();
}

const projectSearch = el('projectSearch');
projectSearch.addEventListener('input', event => {
  if (!event.isComposing) searchLobby(lobbyScope, projectSearch.value.trim() ? 220 : 0);
});
projectSearch.addEventListener('compositionend', () => searchLobby(lobbyScope, 220));
el('projectSearchForm').onsubmit = event => {
  event.preventDefault();
  searchLobby(lobbyScope);
  projectSearch.blur();
};
el('clearProjectSearch').onclick = () => {
  projectSearch.value = '';
  searchLobby(lobbyScope);
  projectSearch.focus();
};
document.querySelectorAll('[data-lobby-scope]').forEach(button => {
  button.onclick = () => searchLobby(button.dataset.lobbyScope);
});
el('resetLobby').onclick = () => {
  if (lobbyLoading || state.projectsLoadingMore) return;
  if (lobbyRetry) return loadNextProjects();
  if (!lobbyFailed) projectSearch.value = '';
  searchLobby(lobbyFailed ? lobbyScope : 'all');
  projectSearch.focus({ preventScroll: true });
};

async function loadNextProjects() {
  if (lobbyLoading || lobbyFailed || state.projectsLoadingMore || !state.projectsHasMore) return;
  const generation = lobbyGeneration;
  const page = state.projectsPage + 1;
  const retryButton = el('resetLobby');
  const restoreFocus = lobbyRetry && document.activeElement === retryButton;
  state.projectsLoadingMore = true;
  lobbyRetry = false;
  syncLobbyStatus();
  try {
    const data = await api(lobbyPath(page), { readGroup: 'lobby' });
    if (generation !== lobbyGeneration) return;
    const ids = new Set(state.projects.map(p => p.id));
    const additions = [];
    for (const project of data.projects || []) {
      if (ids.has(project.id)) continue;
      ids.add(project.id);
      additions.push(project);
    }
    state.projects.push(...additions);
    state.projectsPage = page;
    state.projectsHasMore = Boolean(data.hasMore);
    // A direct link can temporarily include the selected book outside page one.
    // Reconcile that one extra row when its real position becomes available.
    keepStoryDuringLobbyUpdate(() => {
      if (lobbyList.childElementCount !== state.projects.length - additions.length) updateProjectBriefList();
      else lobbyList.append(...additions.map(project => projectBriefButton(project)));
    });
    if (restoreFocus && additions.length && [document.body, retryButton].includes(document.activeElement)) {
      focusCatalogueRow(lobbyList.children[state.projects.length - additions.length]);
    }
  } catch {
    if (generation === lobbyGeneration) lobbyRetry = true;
  } finally {
    if (generation === lobbyGeneration) {
      state.projectsLoadingMore = false;
      keepStoryDuringLobbyUpdate(syncLobbyStatus);
    }
  }
}

async function refreshProjectsAndWorkspace() {
  await Promise.all([
    refreshProjects(),
    refreshCreatorWorkspace(),
  ]);
}

let loadingDetail = null;
function resumeFirstLobbyProject(skipId) {
  // 列表还在加载时，由 refreshLobby 选中第一部作品。
  state.selectedProjectId = state.detail = null;
  const first = !lobbyLoading && !lobbyFailed && state.projects.find(p => p.id !== skipId);
  if (first) {
    state.selectedProjectId = first.id;
    return loadProjectDetail(first.id);
  }
  if (lobbyLoading) el('projectDetail').replaceChildren();
  else el('projectDetail').innerHTML = lobbyFailed
    ? '<p class="muted">请在作品大厅重新加载作品。</p>'
    : '<p class="muted">暂无作品可查看。</p>';
}

async function loadProjectDetail(projectId, { resuming = false } = {}) {
  if (!projectId) return;
  const requestId = ++state.projectDetailRequest;
  const detail = el('projectDetail');
  detail.innerHTML = '<p class="muted story-loading" role="status">正在加载故事内容…</p>';
  // The comment dialog can still mutate a thread while the detail view is reloading.
  const request = loadingDetail = {projectId, summaries: new Map()};
  const current = () => requestId === state.projectDetailRequest && state.selectedProjectId === projectId;
  let data;
  try {
    data = await api('/projects/' + encodeURIComponent(projectId), { readGroup: 'story' });
    if (!data.project) throw Error('未找到作品');
  } catch (error) {
    if (!current()) return;
    state.detail = null;
    const missing = error.status === 404;
    if (missing) {
      clearRecentRead(projectId);
      if (resuming) {
        forgetProject(projectId);
        return resumeFirstLobbyProject(projectId);
      }
    }
    detail.innerHTML = missing
      ? '<p class="muted">这部作品已不存在，请从大厅选择其他作品。</p>'
      : '<p class="muted">故事内容加载失败。</p><button type="button" class="ghost">重新加载正文</button>';
    if (!missing) detail.querySelector('button').onclick = () => selectProjectById(projectId);
    toast(missing ? '作品已不存在' : '无法加载正文，请重试', true);
    return;
  } finally {
    if (loadingDetail === request) loadingDetail = null;
  }
  if (!current()) return;
  // 大厅不自动打开已撤下的作品。主动访问直链仍可使用原有书签和草稿。
  if (resuming && data.project.hiddenFromLobby) return resumeFirstLobbyProject(projectId);
  for (const line of data.project.continuations || []) {
    const updated = request.summaries.get(line.id);
    if (updated) Object.assign(line, updated);
  }
  // 详情请求发出后才完成的追更操作，优先采用写入回执。
  if (request.subscription) Object.assign(data.project, request.subscription);
  displayProjectDetail(data.project);
  return true;
}

function displayProjectDetail(project) {
  state.detail = project;
  renderRecentRead(state.detail);
  const index = state.projects.findIndex(item => item.id === project.id);
  // Keep one complete manuscript. The lobby never needs bodies or comment trees.
  if (index >= 0) {
    const { continuations, ...summary } = project;
    const { segs, chars, authors } = projectStats(project);
    state.projects[index] = { ...summary, continuationCount: segs, characterCount: chars, authorCount: authors };
  }
  renderProjectBriefList();
  renderSelectedProjectDetail();
}

function bookSpine(name) {
  const initial = String(name).match(/[\p{L}\p{N}]/u)?.[0] || '书';
  return `<span class="shelf-spine" aria-hidden="true" data-ink="${initial.codePointAt(0) % 5}">${escapeHtml(initial)}</span>`;
}

// Only the illustrated titles have a vignette. Leave other manuscripts typographic.
const storyVignettes = new Map([
  ['两碗饭', 'bowl'], ['沿线停靠', 'rail'], ['门背后', 'door'],
  ['第五小节', 'note'], ['验房', 'place'], ['理发', 'comb'],
]);
function storyVignette(title) {
  const art = storyVignettes.get(title);
  return art ? `<img class="story-vignette" src="./docs/brand/covers/${art}.svg?v=1" width="320" height="155" alt="" loading="lazy">` : '';
}

function projectBriefMarkup(p) {
  const st = projectStats(p);
  const open = p.status === 'in_progress' && !p.currentWriterId;
  const status = p.status === 'completed' ? '已完结' : open ? '可接力' :
    p.currentWriterId === state.user?.id ? '我在写' : '执笔中';
  const writer = status === '执笔中' ? p.currentWriterName || '有人' : '';
  const author = escapeHtml(p.creatorName || '已删除用户');
  return `
    ${p.isPinned ? '<span class="cf-comma pin-mark" role="img" aria-label="置顶"></span>' : '<span class="brief-index" aria-hidden="true"></span>'}
    <span class="project-brief-name">${escapeHtml(p.name)}</span>
    <span class="project-brief-status${open ? ' available' : ''}">
      ${writer ? '<span class="visually-hidden">' + escapeHtml(writer) + '</span>' : ''}${status}
    </span>
    <span class="project-brief-info">
      ${p.activeBoost ? '<span class="project-brief-boost">限时置顶</span>' : ''}
      <span class="project-brief-byline"><span class="visually-hidden">创建者</span>${author}</span>
      <span class="project-brief-meta">${st.segs} 段 · ${st.chars.toLocaleString('zh-CN')} 字</span>
    </span>
  `;
}

const briefContent = new WeakMap();
function projectBriefButton(p, card) {
  if (!card) {
    card = document.createElement('button');
    card.type = 'button';
    card.className = 'project-brief';
    card.dataset.projectBriefId = p.id;
  }
  const active = p.id === state.selectedProjectId;
  if (card.getAttribute('aria-pressed') !== String(active)) {
    card.classList.toggle('active', active);
    card.setAttribute('aria-pressed', String(active));
  }
  const markup = projectBriefMarkup(p);
  if (briefContent.get(card) !== markup) {
    card.title = [p.name, p.creatorName, p.currentWriterName && (p.currentWriterName + '执笔中')].filter(Boolean).join(' · ');
    card.innerHTML = markup;
    briefContent.set(card, markup);
  }
  return card;
}

function renderProjectBriefList() {
  keepStoryDuringLobbyUpdate(updateProjectBriefList);
}

function updateProjectBriefList() {
  const list = el('projectBriefList');
  const focused = list.contains(document.activeElement) ? document.activeElement : null;
  syncLobbyStatus();
  el('returnProjectList').hidden = !state.selectedProjectId && !state.projects.length;
  if (lobbyLoading) return;
  el('appArea').classList.remove('lobby-pending');
  const visible = lobbyFailed ? [] : state.projects.slice();
  if (!lobbyFailed && !lobbyQuery && lobbyScope === 'all' && state.projectsHasMore &&
      !visible.some(p => p.id === state.selectedProjectId)) {
    const selected = projectById(state.selectedProjectId);
    if (selected && !selected.hiddenFromLobby) visible.push(selected);
  }
  // 只更新发生变化的书卡。保留已测量的行高、焦点和阅读位置。
  const cards = new Map(Array.from(list.children, node => [node.dataset.projectBriefId, node]));
  let next = list.firstElementChild;
  for (const p of visible) {
    const card = projectBriefButton(p, cards.get(p.id));
    if (card === next) next = next.nextElementSibling;
    else list.insertBefore(card, next);
  }
  while (list.childElementCount > visible.length) list.lastElementChild.remove();
  if (focused?.isConnected && focused !== document.activeElement) focused.focus({ preventScroll: true });
}

el('projectBriefList').onclick = event => {
  if (event.currentTarget.inert) return;
  const projectId = event.target.closest('[data-project-brief-id]')?.dataset.projectBriefId;
  if (!projectId) return;
  focusProjectPanel();
  if (state.selectedProjectId === projectId && loadingDetail?.projectId === projectId) {
    updateProjectUrl(projectId);
    return;
  }
  if (state.selectedProjectId === projectId && state.detail?.id === projectId && !loadingDetail) {
    const summary = state.projects.find(p => p.id === projectId);
    if (!summary || (
      ['updatedAt', 'status', 'currentWriterId', 'isSubscribed'].every(key => summary[key] === state.detail[key]) &&
      (summary.activeBoost?.id || '') === (state.detail.activeBoost?.id || '') &&
      (summary.boostCooldownUntil || '') === (state.detail.boostCooldownUntil || '')
    )) {
      updateProjectUrl(projectId);
      return;
    }
  }
  selectProjectById(projectId);
};

el('returnProjectList').onclick = () => {
  const list = el('projectBriefList');
  const selected = !list.inert && list.querySelector('[aria-pressed="true"]');
  const target = selected || document.querySelector('[data-lobby-scope][aria-pressed="true"]');
  focusStoryTarget(target);
};

function countEffectiveChars(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

const manuscriptStats = new WeakMap();
function projectStats(p) {
  if (!Array.isArray(p.continuations)) {
    return {
      segs: Number(p.continuationCount || 0),
      chars: Number(p.characterCount || 0),
      authors: Number(p.authorCount || 0),
    };
  }
  const lines = p.continuations;
  if (manuscriptStats.has(lines)) return manuscriptStats.get(lines);
  const chars = lines.reduce((sum, x) => sum + countEffectiveChars(x.content), 0);
  const authors = new Set(lines.map((x) => x.authorId || x.authorName)).size;
  const stats = { segs: lines.length, chars, authors };
  manuscriptStats.set(lines, stats);
  return stats;
}

function relayReference(lines) {
  const last = lines.length - 1;
  return `<aside class="relay-reference" aria-label="上文参考">
    <div class="relay-reference-body" id="relayReferenceBody">
      <div class="relay-story-body">
        ${lines.length ? `<label>上文段落<select aria-label="上文段落">${lines.map((line, i) =>
          `<option value="${i}" ${i === last ? 'selected' : ''}>第 ${i + 1} 段 · ${escapeHtml(segmentCredit(line))}</option>`
        ).join('')}</select></label>` : ''}
        <div class="relay-reference-text" role="region" aria-label="上文正文" tabindex="0">${last < 0 ? '暂无上文。' : escapeHtml(lines[last].content)}</div>
      </div>
    </div>
  </aside>`;
}

function setRelayReference(dialog, expanded) {
  const toggle = dialog.querySelector('.relay-reference-toggle');
  if (toggle.getAttribute('aria-expanded') === String(expanded)) return;
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.textContent = expanded ? '收起上文' : '查看上文';
}

// textarea 不提供光标坐标。仅在键盘压缩长稿时按原宽度排版到光标处，
// 不改正在输入的正文、选区或输入法状态。
function keepRelayLineVisible(editor, oldHeight) {
  if (editor.clientHeight >= oldHeight || editor.scrollHeight <= editor.clientHeight) return;
  let bottom = editor.scrollHeight;
  if (editor.selectionStart !== editor.value.length) {
    const prefix = editor.cloneNode(false);
    prefix.removeAttribute('id');
    prefix.removeAttribute('autofocus');
    prefix.style.cssText = `position:absolute;visibility:hidden;width:${editor.getBoundingClientRect().width}px;height:0`;
    prefix.value = editor.value.slice(0, editor.selectionStart);
    editor.after(prefix);
    bottom = prefix.scrollHeight;
    prefix.remove();
  }
  // 已经主动滚离光标时，不把读者拉回。只移动被键盘遮住的那几行。
  const y = bottom - editor.scrollTop;
  if (y > editor.clientHeight && y <= oldHeight + parseFloat(getComputedStyle(editor).paddingBottom)) {
    editor.scrollTop = bottom - editor.clientHeight;
  }
}

// 手机键盘会单独缩小或平移可视区。保持弹窗铺满背景，只移动里面的写作区。
function openRelayDialog(dialog, editor) {
  if (dialog.open || !dialog.isConnected) return;
  const storyY = window.scrollY;
  setRelayReference(dialog, false);
  dialog.showModal();
  if (!matchMedia('(max-width: 720px), (pointer: coarse)').matches) return;

  const viewport = window.visualViewport;
  document.body.style.setProperty('--relay-story-top', -storyY + 'px');
  document.body.classList.add('relay-writing');
  let lastHeight = innerHeight;
  function fit() {
    if (!dialog.open || (viewport && Math.abs(viewport.scale - 1) > 0.01)) return;
    const height = Math.floor(Math.min(innerHeight, viewport?.height || innerHeight));
    const top = Math.max(0, Math.min(innerHeight - height, Math.round(viewport?.offsetTop || 0)));
    const editing = document.activeElement === editor;
    const oldHeight = editing && height < lastHeight && editor.selectionStart === editor.selectionEnd
      ? editor.clientHeight : 0;
    lastHeight = height;
    if (editing && height < 480) setRelayReference(dialog, false);
    dialog.style.setProperty('--relay-height', height + 'px');
    dialog.style.setProperty('--relay-top', top + 'px');
    dialog.toggleAttribute('data-short', height < 480);
    if (oldHeight) keepRelayLineVisible(editor, oldHeight);
  }
  fit();
  viewport?.addEventListener('resize', fit);
  viewport?.addEventListener('scroll', fit);
  window.addEventListener('resize', fit);

  // 提交、取消或重绘作品卡都会结束本次会话。节点直接移除时不会发出 close。
  const observer = new MutationObserver(() => {
    if (dialog.open && dialog.isConnected) return;
    observer.disconnect();
    viewport?.removeEventListener('resize', fit);
    viewport?.removeEventListener('scroll', fit);
    window.removeEventListener('resize', fit);
    document.body.classList.remove('relay-writing');
    document.body.style.removeProperty('--relay-story-top');
    window.scrollTo({top: storyY, behavior: 'instant'});
  });
  observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
  observer.observe(el('projectDetail'), { childList: true });
}

function formatLockDeadline(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw.length >= 16 ? raw.slice(5, 16) : raw;
}

function renderLegacyWorldbookNote(p) {
  const note = String(p?.legacyWorldbookNote || '').trim();
  if (!note) return '';
  const title = String(p?.legacyWorldbookTitle || '').trim();
  const label = title ? `原世界书备注：《${title}》` : '原世界书备注';
  return `
  <details class="legacy-wb-note" aria-label="原世界书备注">
    <summary>
      <span class="legacy-wb-note-title">${escapeHtml(label)}</span>
      <span class="legacy-wb-note-tag">历史归档 · 只读</span>
    </summary>
    <div class="legacy-wb-note-body">${escapeHtml(note)}</div>
  </details>`;
}

const projectIcons = {
  pen: 'm2 14 3.6-.9L14 4.7a1.5 1.5 0 0 0 0-2.1l-.6-.6a1.5 1.5 0 0 0-2.1 0L2.9 10.4 2 14Zm7.8-10.5 2.7 2.7',
  book: 'M8 4C6 2.6 3.7 2.5 1.5 3.1v9.2c2.3-.6 4.6-.5 6.5.9 1.9-1.4 4.2-1.5 6.5-.9V3.1C12.3 2.5 10 2.6 8 4Zm0 0v9',
  bookmark: 'M3.5 14.3V3c0-.8.6-1.4 1.4-1.4h6.2c.8 0 1.4.6 1.4 1.4v11.3L8 11.4Z',
  team: 'M1 13.5a4.6 4.6 0 0 1 9.2 0M8.1 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM10.5 2.6a2.5 2.5 0 0 1 0 4.9m1.1 2a4.5 4.5 0 0 1 3.3 4',
  ink: 'M8 1.3C6.8 3.1 3.2 6.9 3.2 9.8a4.8 4.8 0 0 0 9.6 0C12.8 6.9 9.2 3.1 8 1.3ZM5.8 10a2.2 2.2 0 0 0 2 2',
  chevron: 'm4 6 4 4 4-4',
};

function projectIcon(key) {
  return `<svg aria-hidden="true" viewBox="0 0 16 16"><path d="${projectIcons[key]}"/></svg>`;
}

function segmentCredit(line) {
  return (line.authorName || '已删除用户') + (line.ai ? ' · AI 辅助开篇' : '');
}

// Authorization is a separate, per-author decision about this edition only.
function renderPublicReading(id, permission, open = false) {
  if (!permission) return '';
  const { agreed, total, eligible, published, byline, openingOnly, retainedByline, partialByline, revocable } = permission;
  const hasGrant = byline || partialByline || retainedByline;
  const stateLabel = published ? '已公开' : openingOnly ? '仅开篇公开' : !eligible ? '暂不可公开' :
    agreed ? `${agreed} / ${total} 位作者同意` : '仅站内';
  return `<section class="public-reading" aria-label="公开阅读授权">
    <details${open ? ' open' : ''}>
      <summary class="js-reading-toggle">公开阅读 · ${stateLabel}</summary>
      <div id="readingConsent">
        ${openingOnly ? `<p>开篇已单独授权。新版全文已有 ${agreed} / ${total} 位作者同意。</p>` : ''}
        <p>每一笔都获准后，访客可读书名、全文、署名和日期，编辑可选登首页。草稿和讨论不公开。</p>
        <p>续写保留旧段落的许可。撤回、改名、改稿或删段会撤下全文。出版、改编和广告须另商署名及报酬，分别征得同意。</p>
        ${retainedByline ? `<p>第一期开篇以「${escapeHtml(retainedByline)}」单独保留。撤回或改动开篇、书名后失效。</p>` : ''}
        ${!eligible ? '<p>有作者信息缺失，暂时无法公开全文。</p>' : ''}
        ${partialByline ? `<p>我已允许公开第 ${permission.allowed.join("、")} 笔。</p>` : ''}
        ${byline ? `<p>我的公开署名　${escapeHtml(byline)}</p>` : eligible ? `
          <div class="byline-actions">
            <label>公开署名 <input type="text" class="js-reading-byline" autocomplete="off" placeholder="填入你的笔名" ${partialByline ? `value="${escapeHtml(partialByline)}" readonly` : ''} required></label>
            <button type="button" class="js-reading-decision">${partialByline ? '同意公开我的其余段落' : openingOnly ? '同意公开新版全文' : '同意公开当前版本'}</button>
          </div>` : ''}
        ${hasGrant ? `<div class="byline-actions">
          ${revocable ? `<select aria-label="撤回哪些段落的授权" class="js-revoke-line">
            <option value="">我在这篇的全部段落</option>
            ${revocable.map(line => `<option value="${escapeHtml(line.id)}">仅第 ${line.seq} 笔</option>`).join('')}
          </select>` : ''}
          <button type="button" class="ghost js-reading-decision" data-revoke>${retainedByline && !revocable ? '撤回开篇授权' : '撤回授权'}</button>
        </div>` : ''}
        <p role="status"></p>
      </div>
    </details>
    ${published || openingOnly ? `<a href="./shelf.html?story=${encodeURIComponent(id)}">查看公开页 ↗</a>` : ''}
  </section>`;
}

function bindPublicReading(card, project) {
  const section = card.querySelector('.public-reading');
  if (!section) return;
  const choices = section.querySelectorAll('.js-reading-decision');
  const input = section.querySelector('.js-reading-byline');
  const notice = section.querySelector('[role="status"]');
  const owner = state.user.id;
  async function decide(event) {
    event.preventDefault();
    const decision = event.currentTarget;
    if (decision.disabled || state.user?.id !== owner || state.detail !== project) return;
    const revoke = decision.hasAttribute('data-revoke');
    const lineId = section.querySelector('.js-revoke-line')?.value || undefined;
    const byline = input?.value.trim();
    if (!revoke && (!byline || [...byline].length > 24)) {
      notice.textContent = '请填写 1 至 24 字的公开署名。';
      input.focus();
      return;
    }
    for (const button of choices) button.disabled = true;
    if (input) input.disabled = true;
    notice.textContent = '正在保存…';
    try {
      const result = await api('/projects/' + encodeURIComponent(project.id) + '/public-reading', {
        method: 'POST',
        body: revoke ? { approve: false, lineId } : { approve: true, byline, version: project.publicReading.version },
      });
      if (!section.isConnected || state.detail !== project || state.user?.id !== owner) return;
      project.publicReading = result;
      const penName = card.querySelector('.js-relay-byline');
      if (penName) {
        penName.value = result.byline || result.partialByline || '';
        penName.readOnly = Boolean(penName.value);
      }
      section.outerHTML = renderPublicReading(project.id, result, true);
      bindPublicReading(card, project);
      card.querySelector('.js-reading-toggle').focus({ preventScroll: true });
      toast(revoke ? (result.openingOnly ? '已撤回，访客只能读到开篇' : '已撤回，访客无法阅读此版') :
        result.published ? '已开放访客阅读' : '已同意，等待其他作者确认');
    } catch (error) {
      notice.textContent = userErrorMessage(error);
      if (error.status === 409 && !revoke) {
        for (const button of choices) if (button.hasAttribute('data-revoke')) button.disabled = false;
        const refresh = document.createElement('button');
        refresh.type = 'button';
        refresh.className = 'ghost';
        refresh.textContent = '重读最新版本';
        refresh.onclick = () => selectProjectById(project.id);
        notice.append(' ', refresh);
      } else {
        for (const button of choices) button.disabled = false;
        if (input) input.disabled = false;
      }
    }
  }
  for (const button of choices) button.onclick = decide;
}

function renderProjectDetail(p) {
  const isCreator = state.user && p.creatorId === state.user.id;
  const isAdmin = state.user && state.user.role === 'admin';
  const holdByMe = state.user && p.currentWriterId === state.user.id;
  const canClaim = p.status === 'in_progress' && !p.currentWriterId;
  const canComplete = p.status === 'in_progress' && (isCreator || isAdmin);
  const canDeleteProject = isAdmin || isCreator;
  const canWrite = holdByMe && p.status === 'in_progress';
  const signedAs = p.publicReading?.byline || p.publicReading?.partialByline || '';
  const st = projectStats(p);
  const creatorName = escapeHtml(p.creatorName);
  const creatorLabel = p.creatorId
    ? `<button class="creator-link js-creator-profile" type="button" data-creator-id="${escapeHtml(p.creatorId)}">${creatorName}</button>`
    : creatorName;
  const lockDeadline = formatLockDeadline(p.lockExpiresAt);
  const timeoutHours = Number(p.writerLockTimeoutHours || 24);

  let penBanner = '';
  if (canWrite) {
    const until = lockDeadline ? escapeHtml(lockDeadline) + ' 前同步可延时' : timeoutHours + ' 小时未同步会让笔';
    penBanner = `<p class="pen-banner" title="${timeoutHours} 小时无编辑将自动释放，按上次同步时间计算">草稿仅你可见 · ${until}</p>`;
  } else if (p.status === 'in_progress' && p.currentWriterId) {
    const until = lockDeadline ? ' · 若无更新，' + escapeHtml(lockDeadline) + ' 让笔' : '';
    penBanner = `<p class="pen-banner occupied">${escapeHtml(p.currentWriterName || '有人')} 正在执笔${until}</p>`;
  }
  const activeBoost = p.activeBoost || null;
  const boostCooldownUntil = p.boostCooldownUntil || '';
  let boostBanner = '';
  if (activeBoost) {
    boostBanner = `<p class="boost-banner active">限时置顶中 · 助力人 ${escapeHtml(activeBoost.boosterName || '读者')} · 到期 ${escapeHtml(fmtTime(activeBoost.expiresAt))}</p>`;
  } else if (boostCooldownUntil) {
    boostBanner = `<p class="boost-banner cooldown">限时置顶冷却中，${escapeHtml(fmtTime(boostCooldownUntil))} 后可再次置顶。</p>`;
  }
  const canBoostProject = p.status === 'in_progress' && !activeBoost && !boostCooldownUntil;

  return `
  <article class="project" data-id="${p.id}">
    <div class="project-head">
      <h3 class="project-name">${escapeHtml(p.name)}</h3>
      ${storyVignette(p.name)}
      <span class="badge">${p.status === 'completed' ? '已完成' : '进行中'}</span>
    </div>
    <div class="project-byline">
      <p class="meta">${creatorLabel} 开篇</p>
      <p class="stats-line"><span>${st.segs} 段 · ${st.chars.toLocaleString('zh-CN')} 字</span><span>${st.authors} 位作者 · <span class="subscriber-count">${Number(p.subscriberCount || 0)}</span> 人追更</span></p>
    </div>
    ${renderLegacyWorldbookNote(p)}
    ${penBanner}
    ${boostBanner}
    ${canClaim ? `<details class="pen-rules">
      <summary id="penLimit">接笔规则 · ${timeoutHours} 小时未同步会让笔</summary>
      <p id="penRules">每次一人执笔。草稿仅自己可见，发布后站内按用户名署名。允许公开时，站外用笔名或匿名。</p>
    </details>` : ''}

    <div class="project-reading-actions" role="toolbar" aria-label="作品操作">
      <div class="story-primary">
        ${canWrite || canClaim ? `<button type="button" class="${canWrite ? 'js-focus-write' : 'js-claim'}"${canClaim ? ' aria-describedby="penLimit penRules"' : ''}>${projectIcon('pen')}<span class="action-label">${canWrite ? '继续写作' : '接力续写'}</span></button>` : ''}
        <button type="button" class="js-reader" aria-haspopup="dialog" aria-controls="readerMask">${projectIcon('book')}<span class="action-label">${readerActionLabel(p)}</span></button>
      </div>
      <button type="button" class="js-story-more" aria-controls="storyTools" aria-expanded="false">更多${projectIcon('chevron')}</button>
      <div class="story-tools" id="storyTools" hidden>
        ${!isCreator ? `<button type="button" class="js-project-subscription">${projectIcon('bookmark')}<span class="action-label"></span></button>` : ''}
        <button type="button" class="js-collaboration" aria-haspopup="dialog" aria-controls="collaborationModal">${projectIcon('team')}创作团队</button>
        ${canBoostProject ? `<button type="button" class="js-boost-project" aria-haspopup="dialog">${projectIcon('ink')}墨滴置顶</button>` : ''}
        ${canDeleteProject ? `<button type="button" class="js-manage-project" aria-expanded="false" aria-controls="projectManagement">管理作品${projectIcon('chevron')}</button>` : ''}
      </div>
    </div>
    ${canDeleteProject ? `<div class="project-management" id="projectManagement" role="group" aria-label="管理作品" hidden>
      ${canComplete ? '<button class="ghost js-complete" type="button">完成项目</button>' : ''}
      ${isAdmin && p.status === 'completed' ? '<button class="soft js-reopen" type="button">重新开放</button>' : ''}
      <button class="danger js-del-project" type="button">删除项目</button>
    </div>` : ''}

    ${renderPublicReading(p.id, p.publicReading)}
    <div class="project-lines"></div>

    ${canWrite ? `
    <dialog class="continuation-dialog" aria-labelledby="continuationTitle">
      <div class="focus-editor">
        <header class="focus-editor-head">
          <h2 id="continuationTitle">${escapeHtml(p.name)}</h2>
          <button class="ghost relay-reference-toggle" type="button" aria-expanded="false" aria-controls="relayReferenceBody">查看上文</button>
          <button type="button" class="ghost mode-control" data-appearance-toggle><span class="visually-hidden">切换到</span><span class="to-paper">纸色</span><span class="to-night">夜间</span></button>
          <button class="ghost js-close-write" type="button">返回作品</button>
        </header>
        <section class="relay-conflict hidden" aria-labelledby="relayConflictTitle">
          <h3 id="relayConflictTitle" tabindex="-1">续写有变化</h3>
          <p class="muted">同步和交稿已暂停。请选择要保留的正文，或先返回作品。</p>
          <div class="draft-versions">
            <section>
              <h4>本机草稿</h4>
              <div class="draft-sample js-local-sample" role="region" aria-label="本机续写全文" tabindex="0"></div>
              <button type="button" class="js-relay-local">用本机稿同步到账号</button>
            </section>
            <section>
              <h4>账号草稿</h4>
              <div class="draft-sample js-cloud-sample" role="region" aria-label="账号续写全文" tabindex="0"></div>
              <button type="button" class="js-relay-cloud">用账号稿替换本机稿</button>
            </section>
          </div>
        </section>
        <div class="relay-layout">
          ${relayReference(p.continuations || [])}
          <div class="relay-editor">
            <span class="cf-comma write-comma" aria-hidden="true"></span>
            <label class="relay-editor-label" for="relayContent">续写正文</label>
            <textarea id="relayContent" class="js-content" placeholder="接着上一段写下去…" autofocus></textarea>
            <div class="focus-editor-actions">
              <p class="word-count js-word-count">0 / 12000 字<span class="draft-tip js-draft-tip"></span> <button class="ghost js-retry-draft" type="button" hidden>重试读取</button></p>
              <div class="relay-permission">
                <label class="relay-allow"><input type="checkbox" class="js-allow-public" checked aria-describedby="relayPermissionHint">允许公开阅读</label>
                <label class="relay-byline"><span>笔名</span>
                  <input class="js-relay-byline" type="text" autocomplete="off" maxlength="24" placeholder="匿名"
                    ${signedAs ? `value="${escapeHtml(signedAs)}" readonly` : ''}>
                </label>
                <span id="relayPermissionHint">每一笔都获准后才公开全文</span>
              </div>
              <div class="row continuation-buttons">
                <button class="js-submit" type="button">发布续写</button>
                <button class="ghost js-release-write" type="button" title="不发表，把笔留给下一位">只让笔</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="toast js-writing-toast" role="status"></div>
    </dialog>
    ` : ''}
  </article>`;
}

// Keep detail navigation local to the already fetched book. Reading and writing
// always receive the full array, with absolute segment numbers and stable IDs.
const LINES_PER_GROUP = 10;
let detailGroup;
function lineNavigator(start, total, footer) {
  if (total <= LINES_PER_GROUP) return '';
  const last = start + LINES_PER_GROUP >= total;
  const label = from => from + 1 === total ? `第 ${total} 段`
    : `第 ${from + 1}–${Math.min(total, from + LINES_PER_GROUP)} 段`;
  const options = footer ? '' : Array.from({ length: Math.ceil(total / LINES_PER_GROUP) }, (_, page) => {
    const from = page * LINES_PER_GROUP;
    return `<option value="${from}"${from === start ? ' selected' : ''}>${label(from)}</option>`;
  }).join('');
  const picker = footer
    ? `<button type="button" data-group-top aria-label="${label(start)} ↑ 返回段落选择">${label(start)} ↑</button>`
    : `<select aria-label="选择正文段落范围">${options}</select>`;
  return `<nav class="line-nav" aria-label="正文${footer ? '底部' : '顶部'}翻页">
    <button class="line-step" type="button" data-group-step="-1" aria-label="上一组正文" title="上一组正文" ${start ? '' : 'disabled'}>‹</button>
    ${picker}
    <button class="line-step" type="button" data-group-step="1" aria-label="下一组正文" title="下一组正文" ${last ? 'disabled' : ''}>›</button>
    <button class="line-jump" type="button" data-group-target="${last && footer ? 0 : total - 1}">${last && footer ? '回到开篇' : '最新一段'}</button>
  </nav>`;
}

function renderLineGroup(container, p, requested) {
  const pid = p.id;
  const lines = p.continuations;
  const isAdmin = state.user?.role === 'admin';
  const index = Math.max(0, Math.min(requested, lines.length - 1));
  const start = Math.floor(index / LINES_PER_GROUP) * LINES_PER_GROUP;
  detailGroup = { id: pid, start };
  const visible = lines.slice(start, start + LINES_PER_GROUP);
  const html = visible.map((line, offset) => {
    const i = start + offset;
    const canDeleteLine = isAdmin || (line.authorId === state.user.id && p.status !== 'completed' &&
      i > 0 && (line.seq ?? i + 1) !== 1 && i === lines.length - 1 && (!p.currentWriterId || p.currentWriterId === state.user.id));
    const canReviseLine = line.authorId === state.user.id;
    const revisionCount = Number(line.revisionCount || 0);
    return `
      <div class="line" data-segment-index="${i}">
        <div class="line-head">
          <span class="line-number" tabindex="-1">第 ${i + 1} 段</span>
          ${line.authorId
            ? `<button class="creator-link js-creator-profile" type="button" data-creator-id="${escapeHtml(line.authorId)}">${escapeHtml(line.authorName)}</button>`
            : escapeHtml(line.authorName)}
          ${line.ai ? '<span class="source-credit">AI 辅助开篇</span>' : ''}
          ${line.authorAward ? awardPillHtml(line.authorAward, 'author-award-pill') : ''}
          ${line.authorPracticeTitle ? practiceTitlePillHtml(line.authorPracticeTitle, 'author-practice-pill') : ''}
          · ${fmtTime(line.createdAt)}
          ${revisionCount ? ` · 已修订 ${revisionCount} 次` : ''}
        </div>
        <p class="line-content">${escapeHtml(line.content)}</p>
        <section class="line-menu">
          <div class="line-actions">
          <button class="ghost js-comment-line" type="button" data-line-id="${escapeHtml(line.id)}" data-seq="${i + 1}">写评论</button>
          ${canReviseLine
            ? `<button
                class="soft js-revise-line"
                type="button"
                data-line-id="${escapeHtml(line.id)}"
              >修订本段</button>`
            : ''}
          <button class="ghost js-revision-history" type="button" data-line-id="${escapeHtml(line.id)}">版本历史</button>
          ${line.authorId && line.authorId !== state.user.id
            ? `<button class="ghost js-gift-line" type="button" data-line-id="${escapeHtml(line.id)}" data-line-seq="${i + 1}">赠礼</button>`
            : ''}

          ${canDeleteLine
            ? `<button class="ghost js-del-line" type="button" data-line-id="${escapeHtml(line.id)}">删除本段</button>`
            : ''}
          </div>
        </section>
        <div class="line-gifts" data-gift-row="${escapeHtml(line.id)}">${giftSummaryHtml(line, i + 1)}</div>
        ${paragraphDiscussion(p.id, line, i + 1)}
      </div>
    `;
  }).join('');
  container.innerHTML = lineNavigator(start, lines.length, false) + html + lineNavigator(start, lines.length, true);
  mountParagraphTrees(container, visible);

  function jump(to) {
    if (to < start || to >= start + visible.length) renderLineGroup(container, p, to);
    const marker = container.querySelector(`[data-segment-index="${to}"] .line-number`);
    marker?.focus({ preventScroll: true });
    marker?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  const select = container.querySelector('.line-nav select');
  if (select) select.onchange = () => jump(Number(select.value));
  container.querySelectorAll('[data-group-step]').forEach(button => {
    button.onclick = () => jump(start + LINES_PER_GROUP * Number(button.dataset.groupStep));
  });
  container.querySelectorAll('[data-group-target]').forEach(button => {
    button.onclick = () => jump(Number(button.dataset.groupTarget));
  });
  const top = container.querySelector('[data-group-top]');
  if (top) top.onclick = () => {
    select.focus({ preventScroll: true });
    select.scrollIntoView({ block: 'center', behavior: 'instant' });
  };
  container.querySelectorAll('.js-creator-profile').forEach(button => {
    button.onclick = () => openCommunityCreator(button.dataset.creatorId);
  });
  container.querySelectorAll('.js-comment-line').forEach((button) => {
    setDraftButton(button, pid, 'comment');
    button.onclick = () => openComments(pid, button.dataset.lineId, { label: `第 ${button.dataset.seq} 段` });
  });
  container.querySelectorAll('.js-revise-line, .js-revision-history').forEach((button) => {
    if (button.classList.contains('js-revise-line')) setDraftButton(button, pid, 'revision');
    button.onclick = () => openRevision(pid, button.dataset.lineId, button.classList.contains('js-revise-line'));
  });
  container.querySelectorAll('.js-del-line').forEach(button => {
    button.onclick = async () => {
      const i = Number(button.closest('.line').dataset.segmentIndex);
      const line = lines[i];
      if (!line || button.disabled || line.id !== button.dataset.lineId) return;
      if (!await confirmStoryAction(button, `删除《${p.name}》第 ${i + 1} 段？`,
        '该段正文、评论和版本历史都会删除，无法撤销。', '删除段落', line.content)) return;
      button.disabled = true;
      try {
        await api('/continuations/' + encodeURIComponent(line.id), { method: 'DELETE' });
        forgetParagraphDrafts(pid, line.id);
        toast('正文段落已删除');
        await refreshProjectsAndWorkspace();
      } catch (error) {
        button.disabled = false;
        toast(userErrorMessage(error), true);
      }
    };
  });
}

function renderSelectedProjectDetail() {
  const box = el('projectDetail');
  const selected = projectById(state.selectedProjectId);
  if (!selected) {
    box.innerHTML = '<p class="muted">请先从左侧选择一个项目。</p>';
    return;
  }
  if (!Array.isArray(selected.continuations)) {
    box.innerHTML = '<p class="muted">正在加载故事内容...</p>';
    return;
  }
  box.innerHTML = renderProjectDetail(selected);
  const start = detailGroup?.id === selected.id ? detailGroup.start : firstDraftIndex(selected);
  renderLineGroup(box.querySelector('.project-lines'), selected, start);
  bindProjectActions(selected.id);
}

let retryVisibleContinuationDraft;
let rememberVisibleCursor;
window.addEventListener('pagehide', () => rememberVisibleCursor?.());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) rememberVisibleCursor?.();
});
window.addEventListener('online', () => retryVisibleContinuationDraft?.());

// Keep confirmations in the page, including when another dialog is already open.
// Only the still-present control and original session can act on the answer.
function confirmStoryAction(button, title, message, action, excerpt = '') {
  const dialog = el('storyConfirm');
  const owner = state.user?.id;
  if (!owner || dialog.open || dialog.onclose || !button.isConnected || button.disabled) return false;
  const parent = button.closest('dialog');
  const preview = el('storyConfirmPreview');
  const text = Array.from(String(excerpt || '').trim().replace(/\s+/g, ' '));
  preview.textContent = text.slice(0, 80).join('') + (text.length > 80 ? '…' : '');
  preview.hidden = !text.length;
  el('storyConfirmTitle').textContent = title;
  el('storyConfirmText').textContent = message;
  el('storyConfirmAccept').textContent = action;
  dialog.returnValue = 'cancel';
  return new Promise(resolve => {
    const cancel = event => {
      // A close event can be delivered after the same parent reopened on a new paragraph.
      if (event.target === parent && parent.open) return;
      dialog.returnValue = 'cancel';
      dialog.close();
    };
    dialog.onclose = () => {
      dialog.onclose = null;
      window.removeEventListener('wf-account-check', cancel);
      window.removeEventListener('pagehide', cancel);
      parent?.removeEventListener('close', cancel);
      el('storyConfirmTitle').textContent = preview.textContent = el('storyConfirmText').textContent = '';
      resolve(dialog.returnValue === 'accept' && owner === state.user?.id &&
        !state.emailBindRequired && button.isConnected && !button.disabled && (!parent || parent.open));
    };
    window.addEventListener('wf-account-check', cancel);
    window.addEventListener('pagehide', cancel);
    parent?.addEventListener('close', cancel);
    dialog.showModal();
  });
}

function confirmStoryChange(button, name, writer, remove = false) {
  const active = writer ? `${writer} 正在执笔。` : '';
  const warning = remove
    ? '所有段落和关联的账号草稿都会删除，无法撤销。'
    : '完结后将停止接力，已保存的草稿仅本人可取回。只有管理员能重新开放。';
  return confirmStoryAction(button, `${remove ? '删除' : '完结'}《${name}》？`, active + warning,
    remove ? '删除作品' : '确认完结');
}

function bindSavedRelay(card, project) {
  const owner = state.user.id;
  if (!project || (project.currentWriterId === owner && project.status === 'in_progress')) return;
  // Never associate a legacy, unscoped device draft with the current account.
  const localRecord = () => {
    try {
      const value = JSON.parse(localStorage.getItem('wf_draft_' + owner + '_' + project.id));
      return typeof value?.content === 'string' && value.content ? value : null;
    } catch { return null; }
  };
  if (!project.hasMyContinuationDraft && !localRecord()) return;
  const panel = document.createElement('details');
  panel.className = 'saved-relay';
  panel.innerHTML = `<summary class="js-recover-draft">取回我的续写草稿</summary>
    <p class="meta" role="status"></p><div></div>`;
  card.querySelector('.project-lines').before(panel);
  const status = panel.querySelector('p');
  const body = panel.querySelector('div');
  function showCopy(label, content) {
    const text = document.createElement('textarea');
    text.readOnly = true;
    text.setAttribute('aria-label', label);
    text.value = content;
    const download = document.createElement('button');
    download.type = 'button';
    download.className = 'ghost';
    download.textContent = '下载' + label + ' TXT';
    download.onclick = () => downloadPlainText(project.name + '-' + label, content);
    body.append(text, download);
  }
  let seq = 0;
  panel.ontoggle = async () => {
    const request = ++seq;
    body.replaceChildren();
    if (!panel.open) return;
    status.textContent = '正在读取你的草稿…';
    const local = localRecord();
    const receipt = /^[a-f0-9]{32}$/.test(local?.publishId) ? local.publishId : '';
    const path = '/projects/' + project.id + '/draft' + (receipt ? '?requestId=' + receipt : '');
    const data = await api(path).catch(() => null);
    if (request !== seq || !panel.isConnected || !panel.open || state.user?.id !== owner) return;
    const remote = data?.draft?.content;
    if (local && !data?.publishedContinuationId && local.content !== remote) showCopy('本机稿', local.content);
    if (remote) showCopy('账号稿', remote);
    if (!data) status.textContent = '账号稿读取失败，收起再展开即可重试。';
    else if (body.children.length) status.textContent = '仅你可见。下载草稿不会接笔或发表。';
    else status.textContent = data.publishedContinuationId ? '这份草稿已发表，请查看正文。' : '当前没有可取回的草稿。';
  };
}

// 整组只占一个 Tab 停靠点，鼠标、触控和键盘都能从原入口继续操作。
function bindStoryToolbar(toolbar) {
  const buttons = Array.from(toolbar.querySelectorAll('button'));
  const more = toolbar.querySelector('.js-story-more');
  const tools = toolbar.querySelector('.story-tools');
  const manage = tools.querySelector('.js-manage-project');
  const panel = toolbar.closest('.project').querySelector('#projectManagement');
  function showManagement(open) {
    if (!manage) return;
    panel.hidden = !open;
    manage.setAttribute('aria-expanded', String(open));
  }
  function showTools(open) {
    if (!open) showManagement(false);
    tools.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
  }
  more.onclick = event => {
    showTools(tools.hidden);
    if (!tools.hidden && event.detail === 0) tools.querySelector('button:enabled')?.focus();
  };
  function dismissTools(event) {
    if (event.key !== 'Escape' || tools.hidden) return;
    event.preventDefault();
    if (manage && !panel.hidden) {
      showManagement(false);
      manage.focus();
    } else {
      showTools(false);
      more.focus();
    }
  }
  if (manage) {
    manage.onclick = () => showManagement(panel.hidden);
    panel.onkeydown = dismissTools;
  }
  const remember = current => {
    for (const button of buttons) button.tabIndex = button === current ? 0 : -1;
  };
  remember(buttons[0]);
  toolbar.addEventListener('focusin', event => remember(event.target));
  toolbar.addEventListener('click', event => {
    event.target.closest('button')?.focus({ preventScroll: true });
  }, true);
  toolbar.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Escape') return dismissTools(event);
    const enabled = buttons.filter(button => !button.disabled && button.getClientRects().length);
    const i = enabled.indexOf(event.target);
    if (i < 0) return;
    const n = enabled.length;
    const next = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    enabled[next].focus();
  };
}

function bindProjectActions(pid) {
  retryVisibleContinuationDraft = rememberVisibleCursor = null;
  const card = document.querySelector('#projectDetail .project[data-id="' + pid + '"]');
  if (!card) return;
  bindStoryToolbar(card.querySelector('.project-reading-actions'));
  bindPublicReading(card, state.detail);
  const writingDialog = card.querySelector('.continuation-dialog');

    card.querySelectorAll('.project-byline .js-creator-profile').forEach((button) => {
      button.onclick = () => openCommunityCreator(button.dataset.creatorId);
    });

    const collaborationBtn = card.querySelector('.js-collaboration');
    if (collaborationBtn) {
      collaborationBtn.onclick = () => openCollaboration(pid);
    }

    const currentProject = projectById(pid);
    bindSavedRelay(card, currentProject);

    const subscriptionBtn = card.querySelector('.js-project-subscription');
    if (subscriptionBtn) {
      updateSubscriptionControl(pid);
      subscriptionBtn.onclick = () => toggleProjectSubscription(pid);
    }

    const reference = card.querySelector('.relay-reference');
    if (reference) {
      const toggle = writingDialog.querySelector('.relay-reference-toggle');
      toggle.onclick = () => {
        const expanded = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.focus({ preventScroll: true });
        setRelayReference(writingDialog, expanded);
      };
      const select = reference.querySelector('select');
      const lines = currentProject?.continuations || [];
      if (select) select.onchange = () => {
        const text = reference.querySelector('.relay-reference-text');
        text.textContent = lines[select.selectedIndex]?.content || '';
        text.scrollTop = 0;
      };
    }

    const claimBtn = card.querySelector('.js-claim');
    if (claimBtn) claimBtn.onclick = async () => {
      setButtonBusy(claimBtn, true, '正在接笔');
      try {
        await api('/projects/' + pid + '/claim', { method: 'POST' });
        if (state.selectedProjectId === pid) state.focusWriteAfterRender = pid;
        await refreshProjectsAndWorkspace();
      } catch (e) {
        toast(userErrorMessage(e), true);
        // Another author can take the pen after this card was rendered.
        if (e.status === 409 && card.isConnected && state.selectedProjectId === pid) await loadProjectDetail(pid);
      } finally {
        setButtonBusy(claimBtn, false);
      }
    };

    const contentEl = card.querySelector('.js-content');
    const wordCountEl = card.querySelector('.js-word-count');
    const draftTipEl = card.querySelector('.js-draft-tip');
    const draftOwnerId = state.user.id;
    const draftKey = 'wf_draft_' + draftOwnerId + '_' + pid;
    const legacyDraftKey = 'wf_draft_' + pid;
    const retryDraftBtn = card.querySelector('.js-retry-draft');
    const allowPublic = card.querySelector('.js-allow-public');
    const publicByline = card.querySelector('.js-relay-byline');
    function showReadingChoice() {
      if (!allowPublic) return;
      publicByline.closest('label').hidden = !allowPublic.checked;
      card.querySelector('#relayPermissionHint').textContent = allowPublic.checked
        ? '每一笔都获准后才公开全文' : '这一笔仅站内可读';
    }
    function readReadingChoice() {
      if (!allowPublic) return undefined;
      return allowPublic.checked ? { approve: true, byline: publicByline.value.trim() } : { approve: false };
    }
    function effectiveChoice(draft) {
      if (!draft?.content?.trim()) return null;
      if (draft.readingChoice?.approve === false) return { approve: false };
      // A draft without a preference inherits this author's fixed
      // signature. A different explicitly entered pen name still conflicts.
      return { approve: true, byline: draft.readingChoice?.byline ||
        (publicByline?.readOnly ? publicByline.value : '') };
    }
    function sameDraft(a, b) {
      if ((a?.content || '') !== (b?.content || '')) return false;
      const left = effectiveChoice(a);
      const right = effectiveChoice(b);
      return left?.approve === right?.approve && left?.byline === right?.byline;
    }
    let pendingDraft = null;
    let localCopySaved = false;
    let draftReady = false;
    let accountReadFailed = false;
    let cloudDraftTimer = null;
    let cloudDraftPromise = null;
    let cloudDraftQueued = false;
    let draftSubmitted = false;
    let draftRestoration;
    let baseVersion;
    let draftConflict = null;
    let savedCursor = null;
    const conflictPanel = card.querySelector('.relay-conflict');
    const versionFields = () => baseVersion === undefined ? {} : { ifVersion: baseVersion };

    function normalizedContinuationDraft(draft) {
      return {
        content: String(draft?.content || ''),
        updatedAt: draft?.updatedAt || '',
        updatedAtEpochMs: Number(draft?.updatedAtEpochMs || 0),
        pendingSync: draft?.pendingSync === true,
        baseVersion: draft?.baseVersion,
        cursor: draft?.cursor || null,
        readingChoice: draft?.readingChoice,
        publishId: /^[a-f0-9]{32}$/.test(draft?.publishId) ? draft.publishId : undefined,
      };
    }

    function currentContinuationDraft() {
      return normalizedContinuationDraft({
        content: contentEl?.value || '',
        updatedAtEpochMs: Date.now(),
        baseVersion,
        cursor: readCursor(),
        readingChoice: readReadingChoice(),
      });
    }

    function readCursor() {
      return { start: contentEl.selectionStart, end: contentEl.selectionEnd, direction: contentEl.selectionDirection,
        top: contentEl.scrollTop, width: contentEl.clientWidth };
    }

    function rememberCursor() {
      if (!writingDialog?.open || !card.isConnected || draftSubmitted || draftConflict || !draftReady) return;
      savedCursor = readCursor();
      if (pendingDraft) pendingDraft.cursor = savedCursor;
      const saved = readContinuationDraft();
      if (saved && saved.content === contentEl.value) storeContinuationDraft({ ...saved, cursor: savedCursor });
    }

    function restoreCursor() {
      if (!writingDialog.open || !savedCursor) return;
      const { start, end, top, width } = savedCursor;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > contentEl.value.length) return;
      contentEl.setSelectionRange(start, end, savedCursor.direction || 'none');
      if (width === contentEl.clientWidth && Number.isFinite(top)) contentEl.scrollTop = top;
    }

    function applyContinuationDraft(draft) {
      contentEl.value = draft?.content || '';
      savedCursor = draft?.cursor || null;
      if (allowPublic) {
        allowPublic.checked = draft?.readingChoice?.approve !== false;
        if (!publicByline.readOnly) publicByline.value = draft?.readingChoice?.byline || '';
        showReadingChoice();
      }
      refreshWordCount();
      restoreCursor();
    }

    function readContinuationDraft() {
      try {
        let raw = localStorage.getItem(draftKey);
        if (!raw) raw = migrateOwnedDraft(legacyDraftKey, draftKey, draftOwnerId);
        if (!raw) return null;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            return normalizedContinuationDraft(parsed);
          }
        } catch { /* 兼容旧版纯文本草稿 */ }
        return normalizedContinuationDraft({ content: raw });
      } catch {
        return null;
      }
    }

    function setContinuationDraftTip(text) {
      if (draftTipEl) draftTipEl.textContent = text;
    }

    function storeContinuationDraft(record) {
      try {
        if (record) localStorage.setItem(draftKey, JSON.stringify(record));
        else localStorage.removeItem(draftKey);
        return true;
      } catch {
        return false;
      }
    }

    function scheduleContinuationDraft() {
      clearTimeout(cloudDraftTimer);
      cloudDraftTimer = setTimeout(syncContinuationDraft, 1200);
    }

    function showDraftConflict(local, snapshot) {
      clearTimeout(cloudDraftTimer);
      pendingDraft = local;
      draftConflict = snapshot;
      setContinuationDraftTip('等待选择版本');
      enableContinuationEditing(false);
      card.querySelector('.relay-layout').classList.add('hidden');
      conflictPanel.classList.remove('hidden');
      const remote = snapshot.draft?.content || '';
      const describe = draft => !draft?.content ? '' : draft.readingChoice?.approve === false
        ? ' · 仅站内' : ' · 允许公开（' + (effectiveChoice(draft)?.byline || '匿名') + '）';
      const [here, there] = conflictPanel.querySelectorAll('h4');
      here.textContent = '本机草稿' + describe(local);
      there.textContent = '账号草稿' + describe(snapshot.draft);
      conflictPanel.querySelector('.js-local-sample').textContent = local.content || '本机已清空。';
      conflictPanel.querySelector('.js-cloud-sample').textContent = remote || '账号上已没有这份续写，可能已在其他设备提交或清空。';
      conflictPanel.querySelector('.js-relay-local').textContent = local.content ? '用本机稿同步到账号' : '清除账号稿';
      conflictPanel.querySelector('.js-relay-cloud').textContent = remote ? '用账号稿替换本机稿' : '清除本机稿';
      if (writingDialog.open) conflictPanel.querySelector('h3').focus();
    }

    function acceptAccountDraft(snapshot, cursor = null) {
      baseVersion = snapshot.version;
      const next = snapshot.draft ? normalizedContinuationDraft({ ...snapshot.draft, baseVersion, cursor }) : null;
      pendingDraft = null;
      applyContinuationDraft(next);
      storeContinuationDraft(next);
      setContinuationDraftTip(next ? '已恢复账号草稿' : '草稿会自动保存');
    }

    function resolveDraftConflict(keepLocal) {
      if (!draftConflict) return;
      const snapshot = draftConflict;
      draftConflict = null;
      baseVersion = snapshot.version;
      conflictPanel.classList.add('hidden');
      conflictPanel.querySelectorAll('.draft-sample').forEach(el => { el.textContent = ''; });
      card.querySelector('.relay-layout').classList.remove('hidden');
      retryDraftBtn.hidden = true;
      enableContinuationEditing(true);
      if (keepLocal) {
        applyContinuationDraft(pendingDraft);
        markContinuationDraftChanged();
        syncContinuationDraft();
      } else acceptAccountDraft(snapshot);
      contentEl.focus();
      restoreCursor();
    }

    async function syncContinuationDraft() {
      clearTimeout(cloudDraftTimer);
      if (!pendingDraft || pendingDraft.publishId || draftConflict || draftSubmitted || accountReadFailed ||
          state.user?.id !== draftOwnerId || !card.isConnected) return;
      if (cloudDraftPromise) {
        cloudDraftQueued = true;
        return cloudDraftPromise;
      }

      const draft = pendingDraft;
      setContinuationDraftTip('正在同步…');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      cloudDraftPromise = api('/projects/' + pid + '/draft', {
        method: 'POST', signal: controller.signal,
        body: { content: draft.content, readingChoice: draft.readingChoice, ...versionFields() },
      }).catch(error => {
        if (!error.snapshot) throw error;
        if (sameDraft(error.snapshot.draft, draft)) return error.snapshot;
        if (card.isConnected && state.user?.id === draftOwnerId) showDraftConflict(pendingDraft || draft, error.snapshot);
        return null;
      }).then(data => {
        if (!data || !card.isConnected || state.user?.id !== draftOwnerId) return;
        baseVersion = data.version;
        const saved = readContinuationDraft();
        if (pendingDraft !== draft) {
          if (pendingDraft) {
            pendingDraft.baseVersion = baseVersion;
            if (!saved || sameDraft(saved, pendingDraft)) storeContinuationDraft(pendingDraft);
          }
          return;
        }
        if (draftSubmitted) return;
        pendingDraft = null;
        retryDraftBtn.hidden = true;
        if (!saved || sameDraft(saved, draft)) {
          storeContinuationDraft(data.draft
            ? normalizedContinuationDraft({ ...data.draft, baseVersion, cursor: draft.cursor }) : null);
        }
        setContinuationDraftTip(data.draft ? '已同步到账号' : '账号草稿已清除');
      }).catch((error) => {
        if (draftSubmitted || pendingDraft !== draft) return;
        retryDraftBtn.hidden = false;
        retryDraftBtn.textContent = '重试同步';
        setContinuationDraftTip(localCopySaved
          ? (error.status === 409 ? '已存本机，返回作品可取回' : '仅存本机，在此浏览器重开本作找回')
          : '本机和账号均未保存，请保留此页并复制正文');
      }).finally(() => {
        clearTimeout(timeout);
        cloudDraftPromise = null;
        if (cloudDraftQueued && !draftSubmitted) {
          cloudDraftQueued = false;
          syncContinuationDraft();
        }
      });
      return cloudDraftPromise;
    }

    function enableContinuationEditing(ready) {
      draftReady = ready;
      contentEl.readOnly = !ready;
      card.querySelector('.js-submit').disabled = !ready;
      card.querySelector('.js-release-write').disabled = !ready;
      if (allowPublic) allowPublic.disabled = publicByline.disabled = !ready;
    }

    function fetchContinuationDraft(publishId, signal) {
      const query = publishId ? '?requestId=' + encodeURIComponent(publishId) : '';
      return api('/projects/' + pid + '/draft' + query, { signal });
    }

    async function restoreContinuationDraft() {
      const saved = readContinuationDraft();
      let localDraft = pendingDraft || saved;
      if (!pendingDraft) localCopySaved = Boolean(saved);
      baseVersion = localDraft?.baseVersion;
      clearTimeout(cloudDraftTimer);
      if (localDraft) applyContinuationDraft(localDraft);
      enableContinuationEditing(false);
      retryDraftBtn.hidden = true;
      retryDraftBtn.textContent = '重试读取';
      setContinuationDraftTip('正在读取草稿…');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const publishId = localDraft?.publishId;
        const data = await fetchContinuationDraft(publishId, controller.signal);
        if (!card.isConnected || state.user?.id !== draftOwnerId) return;
        accountReadFailed = false;
        if (!pendingDraft || localCopySaved) localDraft = readContinuationDraft();
        // The old text may already be a published paragraph. Leave a later turn's draft intact.
        if (publishId && localDraft?.publishId === publishId && data.publishedContinuationId) localDraft = null;
        baseVersion = data.version;
        const remote = data.draft?.content || '';
        if (localDraft && !sameDraft(localDraft, data.draft) && (localDraft.pendingSync || !data.draft || !localDraft.baseVersion)) {
          const changed = localDraft.baseVersion === undefined ? Boolean(data.draft) : localDraft.baseVersion !== baseVersion;
          if (changed) {
            showDraftConflict(localDraft, data);
            return;
          }
          pendingDraft = localDraft;
          applyContinuationDraft(localDraft);
          if (localDraft.publishId) setContinuationDraftTip('尚未确认发表，核对后可再次提交');
          else syncContinuationDraft();
        } else {
          acceptAccountDraft(data, localDraft?.content === remote ? localDraft.cursor : null);
        }
        enableContinuationEditing(true);
        restoreCursor();
      } catch {
        accountReadFailed = true;
        retryDraftBtn.hidden = false;
        // Permit a new device-only draft. Reconnection must reconcile the unseen account version first.
        enableContinuationEditing(true);
        if (localDraft) {
          setContinuationDraftTip(localCopySaved ? '已恢复本机草稿，账号暂未连接' : '本机和账号均未保存，请保留此页并复制正文');
          if (localDraft.pendingSync) pendingDraft = localDraft;
        } else {
          setContinuationDraftTip('账号未连接，可先在本机写');
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    function refreshWordCount() {
      if (!wordCountEl || !contentEl) return;
      const n = countEffectiveChars(contentEl.value);
      wordCountEl.firstChild.textContent = n + ' / 12000 字';
      card.querySelector('.js-release-write').textContent = contentEl.value.trim() ? '存稿并让笔' : '只让笔';
      wordCountEl.classList.toggle('warn', n > 10000 && n <= 12000);
      wordCountEl.classList.toggle('over', n > 12000);
    }

    function markContinuationDraftChanged() {
      if (!draftReady || draftSubmitted) return;
      pendingDraft = currentContinuationDraft();
      pendingDraft.pendingSync = true;
      localCopySaved = storeContinuationDraft(pendingDraft);
      setContinuationDraftTip(accountReadFailed
        ? localCopySaved ? '仅存本机，在此浏览器重开本作找回' : '未保存，请保留此页并复制正文'
        : localCopySaved ? '已保存在本机' : '本机保存失败，等待账号同步');
      scheduleContinuationDraft();
    }

    if (contentEl && !contentEl.disabled) {
      const changeReadingChoice = () => {
        showReadingChoice();
        if (contentEl.value.trim()) markContinuationDraftChanged();
      };
      allowPublic?.addEventListener('change', changeReadingChoice);
      publicByline?.addEventListener('input', changeReadingChoice);
      contentEl.addEventListener('input', () => {
        refreshWordCount();
        markContinuationDraftChanged();
      });
      contentEl.addEventListener('blur', () => {
        rememberCursor();
        if (pendingDraft && !draftSubmitted) syncContinuationDraft();
      });
      contentEl.addEventListener('keydown', (ev) => {
        if (!ev.isComposing && (ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
          ev.preventDefault();
          const sb = card.querySelector('.js-submit');
          if (sb && !sb.disabled) sb.click();
        }
      });
      const retry = () => {
        if (!card.isConnected || state.user?.id !== draftOwnerId || draftSubmitted) return;
        if (accountReadFailed && !retryDraftBtn.hidden) draftRestoration = restoreContinuationDraft();
        else if (pendingDraft) syncContinuationDraft();
      };
      retryDraftBtn.onclick = retry;
      retryVisibleContinuationDraft = retry;
      rememberVisibleCursor = rememberCursor;
      draftRestoration = restoreContinuationDraft();
    }
    refreshWordCount();

    if (writingDialog) {
      conflictPanel.querySelector('.js-relay-local').onclick = () => resolveDraftConflict(true);
      conflictPanel.querySelector('.js-relay-cloud').onclick = () => resolveDraftConflict(false);
      const openWriting = () => {
        openRelayDialog(writingDialog, contentEl);
        if (draftConflict) return conflictPanel.querySelector('h3').focus();
        contentEl.focus();
        restoreCursor();
      };
      card.querySelector('.js-focus-write').onclick = openWriting;
      card.querySelector('.js-close-write').onclick = () => {
        if (draftSubmitted) return;
        rememberCursor();
        writingDialog.close();
      };
      writingDialog.addEventListener('cancel', (event) => {
        if (draftSubmitted) event.preventDefault();
        else rememberCursor();
      });
      writingDialog.addEventListener('close', () => {
        if (draftSubmitted) return;
        if (pendingDraft) syncContinuationDraft();
      });
      if (state.focusWriteAfterRender === pid) {
        state.focusWriteAfterRender = null;
        // 接笔成功会重建作品卡，先指定写作弹窗关闭后的新焦点。
        card.querySelector('.js-focus-write').focus({ preventScroll: true });
        openWriting();
      }
    }

    const submitBtn = card.querySelector('.js-submit');
    const releaseBtn = card.querySelector('.js-release-write');
    async function publishContinuation(draft) {
      const publishId = (pendingDraft?.content === draft.content && pendingDraft.publishId) || newRequestId();
      const saved = readContinuationDraft();
      pendingDraft = { ...draft, baseVersion, publishId, pendingSync: true };
      localCopySaved = (!saved || sameDraft(saved, draft)) && storeContinuationDraft(pendingDraft);
      retryDraftBtn.hidden = true;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20000);
      try {
        const result = await api('/projects/' + pid + '/continue', {
          method: 'POST', signal: controller.signal,
          body: { content: draft.content, ...versionFields(), requestId: publishId,
            publicReading: draft.readingChoice },
        });
        if (!result?.addedContent) throw new Error('尚未确认发表');
        return result;
      } catch (error) {
        if (error.accountMismatch || (error.status && error.status < 500)) {
          // A rejected edit can still be saved as a draft after resolving a conflict.
          delete pendingDraft.publishId;
          if (readContinuationDraft()?.publishId === publishId) storeContinuationDraft(pendingDraft);
          throw error;
        }
        setContinuationDraftTip('正在核对提交结果…');
        const snapshot = await fetchContinuationDraft(publishId).catch(() => null);
        if (snapshot?.publishedContinuationId) return { addedContent: true };
        setContinuationDraftTip(localCopySaved ? '发表未确认，原稿已保留，可重试' : '发表未确认，请保留此页并重试');
        return null;
      } finally {
        clearTimeout(timeout);
      }
    }

    async function submitContinuation(releaseOnly = false) {
      if (releaseOnly) await draftRestoration;
      if (draftSubmitted || !draftReady) return;
      const draft = currentContinuationDraft();
      const { content } = draft;
      if (countEffectiveChars(content) > 12000) {
        toast('续写有效字数超过 12000 字上限，请精简后再提交', true);
        return;
      }
      if (content.length > 24000) {
        toast('续写内容包含过多空白字符，请精简后再提交', true);
        return;
      }
      if (!releaseOnly && !content.trim()) {
        toast('请先写下续写正文', true);
        contentEl.focus();
        return;
      }
      if (accountReadFailed) {
        toast('请先重试读取账号草稿，确认后再提交或移交', true);
        return;
      }
      const keepDraft = releaseOnly && Boolean(content.trim());
      if (releaseOnly && pendingDraft?.publishId) {
        toast('上次发表尚未确认，请先重新打开作品核对', true);
        return;
      }
      if (keepDraft && typeof baseVersion !== 'string') {
        toast('尚未核对账号草稿，请重新打开作品再让笔', true);
        return;
      }
      const action = releaseOnly ? releaseBtn : submitBtn;
      action.dataset.idleText = action.textContent;
      setButtonBusy(action, true, keepDraft ? '正在存稿…' : releaseOnly ? '正在让笔…' : '正在提交…');
      enableContinuationEditing(false);
      try {
        draftSubmitted = true;
        if (cloudDraftTimer) clearTimeout(cloudDraftTimer);
        if (cloudDraftPromise) await cloudDraftPromise;
        if (draftConflict) {
          draftSubmitted = false;
          return;
        }
        let contRes;
        if (keepDraft) {
          // Do not send any manuscript to /continue when the intent is to hand off privately.
          contRes = await api('/projects/' + pid + '/draft', { method: 'POST', signal: AbortSignal.timeout(20000),
            body: { content, readingChoice: draft.readingChoice, ifVersion: baseVersion, release: true } });
          if (!contRes.released || !sameDraft(contRes.draft, draft)) throw new Error('未确认存稿并让笔，请重新打开作品核对');
        } else if (releaseOnly) {
          contRes = await api('/projects/' + pid + '/continue', { method: 'POST',
            body: { content: '', ...versionFields(), clearDraft: pendingDraft && baseVersion !== undefined ? true : undefined } });
        } else contRes = await publishContinuation(draft);
        if (!contRes) {
          draftSubmitted = false;
          return;
        }
        const saved = readContinuationDraft();
        if (!saved || (sameDraft(saved, draft) && saved.publishId === pendingDraft?.publishId)) {
          storeContinuationDraft(keepDraft ? normalizedContinuationDraft({
            ...contRes.draft, baseVersion: contRes.version, cursor: draft.cursor,
          }) : null);
        }
        pendingDraft = null;
        writingDialog.close();
        if (Array.isArray(contRes?.newlyUnlockedAwards) && contRes.newlyUnlockedAwards.length) {
          announceUnlockedAwards(contRes.newlyUnlockedAwards);
        } else {
          toast(keepDraft ? '已让笔，私稿在「我的书房 → 草稿」' : releaseOnly ? '已让笔' : '续写已发布，已让笔');
        }
        if (!releaseOnly) detailGroup = { id: pid, start: Number.MAX_SAFE_INTEGER };
        refreshProjectsAndWorkspace().catch(() => toast('已提交，刷新页面可查看最新作品', true));
      } catch (e) {
        draftSubmitted = false;
        if (e.snapshot) {
          showDraftConflict({ ...draft, pendingSync: true }, e.snapshot);
          return;
        }
        scheduleContinuationDraft();
        toast(userErrorMessage(e), true);
      } finally {
        if (!draftSubmitted) {
          setButtonBusy(action, false);
          enableContinuationEditing(!draftConflict);
        }
      }
    }
    if (submitBtn) submitBtn.onclick = () => submitContinuation();
    if (releaseBtn) releaseBtn.onclick = () => submitContinuation(true);

    async function finishStory(button, remove) {
      if (!await confirmStoryChange(button, currentProject.name, currentProject.currentWriterName, remove) ||
          state.selectedProjectId !== pid) return;
      setButtonBusy(button, true, remove ? '正在删除…' : '正在完结…');
      try {
        const body = { ifLockVersion: currentProject.lockVersion };
        await api('/projects/' + pid + (remove ? '' : '/complete'), { method: remove ? 'DELETE' : 'POST', body });
        toast(remove ? '项目已删除' : '项目已完成');
        if (remove) forgetProject(pid);
        await refreshProjectsAndWorkspace();
        if (state.user?.role === 'admin') await refreshAdminData();
      } catch (e) {
        toast(userErrorMessage(e), true);
        if (e.status === 409 && card.isConnected && state.selectedProjectId === pid) await loadProjectDetail(pid);
      } finally {
        setButtonBusy(button, false);
      }
    }
    const completeBtn = card.querySelector('.js-complete');
    if (completeBtn) completeBtn.onclick = () => finishStory(completeBtn, false);
    const delBtn = card.querySelector('.js-del-project');
    if (delBtn) delBtn.onclick = () => finishStory(delBtn, true);

    const reopenBtn = card.querySelector('.js-reopen');
    if (reopenBtn) reopenBtn.onclick = async () => {
      try {
        await api('/projects/' + pid + '/reopen', { method: 'POST' });
        toast('项目已重新开放');
        await refreshProjectsAndWorkspace();
        await refreshAdminData();
      } catch (e) { toast(userErrorMessage(e), true); }
    };

    const boostBtn = card.querySelector('.js-boost-project');
    if (boostBtn) boostBtn.onclick = () => openBoostDialog(pid);

    const readerBtn = card.querySelector('.js-reader');
    if (readerBtn) readerBtn.onclick = () => openReader(pid);
}

function continuationPath(projectId, continuationId) {
  return '/projects/' + encodeURIComponent(projectId) + '/continuations/' + encodeURIComponent(continuationId);
}

// Keep unpublished comments and revisions in this tab, never in another account's workspace.
const paragraphFallback = new Map();
function paragraphDraftPrefix(projectId, continuationId) {
  const project = `wf_paragraph_v1:${state.user.id}:${projectId}:`;
  return continuationId ? project + continuationId + ':' : project;
}

function readParagraphDraft(key) {
  if (paragraphFallback.has(key)) return paragraphFallback.get(key);
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    return typeof saved?.content === 'string' ? saved : null;
  } catch { return null; }
}

function writeParagraphDraft(key, value) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value));
    else sessionStorage.removeItem(key);
    paragraphFallback.delete(key);
    return true;
  } catch {
    paragraphFallback.set(key, value);
    return false;
  }
}

function paragraphDraftKeys(prefix) {
  const keys = new Set();
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(prefix)) keys.add(key);
    }
  } catch { /* Storage may be disabled. */ }
  for (const [key, value] of paragraphFallback) {
    if (key.startsWith(prefix)) value ? keys.add(key) : keys.delete(key);
  }
  return keys;
}

function firstDraftIndex(project) {
  if (!state.user || project.continuations.length <= LINES_PER_GROUP) return 0;
  const prefix = paragraphDraftPrefix(project.id);
  const keys = paragraphDraftKeys(prefix);
  if (!keys.size) return 0;
  const ids = new Set(Array.from(keys, key => key.slice(prefix.length).split(':')[0]));
  return Math.max(0, project.continuations.findIndex(line => ids.has(line.id)));
}

function forgetParagraphDrafts(projectId, continuationId) {
  if (!state.user) return;
  const prefix = paragraphDraftPrefix(projectId, continuationId);
  for (const key of paragraphDraftKeys(prefix)) writeParagraphDraft(key, null);
}

function setDraftButton(button, projectId, type) {
  if (!state.user) return;
  const saved = readParagraphDraft(paragraphDraftPrefix(projectId, button.dataset.lineId) + type);
  button.textContent = type === 'revision'
    ? (saved ? '继续修订' : '修订本段') : (saved ? '继续评论' : '写评论');
}

function updateDraftButton(view, type) {
  if (!view?.draftKey || state.selectedProjectId !== view.projectId) return;
  const cls = type === 'revision' ? '.js-revise-line' : '.js-comment-line';
  for (const button of el('projectDetail').querySelectorAll(cls)) {
    if (button.dataset.lineId === view.continuationId) setDraftButton(button, view.projectId, type);
  }
}

function rememberDraftProject(view) {
  // The default selection can change when another writer updates the lobby before a reload.
  if (!view.linked && state.selectedProjectId === view.projectId) {
    updateProjectUrl(view.projectId);
    view.linked = true;
  }
}

function keepCommentDraft(view) {
  if (!currentComments(view) || !view.draftKey || view.saving) return;
  const content = el('continuationCommentContent').value;
  const draft = content ? { content, parentId: view.parentId, requestId: view.requestId } : null;
  if (draft) rememberDraftProject(view);
  const stored = writeParagraphDraft(view.draftKey, draft);
  const hint = el('commentDraftHint');
  hint.textContent = !draft ? '' : stored ? '暂存在此标签页' : '仅本页保留，刷新会丢失';
}

function restoreCommentDraft(view, byId) {
  view.draftKey = paragraphDraftPrefix(view.projectId, view.continuationId) + 'comment';
  const draft = readParagraphDraft(view.draftKey);
  const replyId = draft ? draft.parentId : view.initialReplyId;
  const parent = byId.get(replyId);
  setCommentReply(view, parent?.deleted ? null : parent);
  if (draft) {
    el('continuationCommentContent').value = draft.content;
    view.requestId = draft.requestId;
    el('commentDraftHint').textContent = paragraphFallback.has(view.draftKey)
      ? '已恢复，刷新会丢失' : '已恢复未发内容';
    if (view.initialReplyId && replyId !== view.initialReplyId) {
      el('commentDraftHint').textContent = '已恢复上次输入，请确认回复对象';
    }
  }
  view.initialReplyId = '';
  if (replyId && !view.parentId) markReplyUnavailable(view, replyId);
}

function markReplyUnavailable(view, parentId) {
  // Never turn a reply to a removed comment into a top-level post without a choice.
  view.parentId = parentId;
  view.missingParent = true;
  el('continuationCommentLabel').textContent = '原评论已删除，请重选回复对象';
  el('cancelCommentReply').hidden = false;
  el('cancelCommentReply').textContent = '改为评论';
  el('postContinuationComment').disabled = true;
}

let commentView = null;
const commentsDialog = el('continuationCommentsModal');
function currentComments(view) { return view === commentView && commentsDialog.open; }

function paragraphDiscussion(pid, line, seq) {
  const id = escapeHtml(line.id);
  const fullId = `discussion-detail-${id}`;
  const count = Number(line.commentCount || 0);
  const hasVisibleRoots = Array.isArray(line.commentPreview) && line.commentPreview.length > 0;
  return `<section class="paragraph-discussion" data-thread-project="${escapeHtml(pid)}" data-thread-line="${id}" aria-label="第 ${seq} 段评论"${count || hasVisibleRoots ? '' : ' hidden'}>
    <div class="discussion-bar"><strong data-thread-count>${count ? `${count} 条评论` : ''}</strong></div><div id="${fullId}" data-thread-tree></div>
    <div data-thread-error role="status"></div>
  </section>`;
}

function mountParagraphTrees(container, lines) {
  const byId = new Map(lines.map(line => [line.id,line]));
  for (const panel of container.querySelectorAll('[data-thread-line]')) {
    const line = byId.get(panel.dataset.threadLine);
    const roots = line.commentPreview || [];
    if (!roots.length && !line.commentCount) continue;
    const tree = indexComments(roots.flatMap(root => [root, ...(root.replyPreview || [])]), true);
    tree.rootCount = line.rootCommentCount ?? roots.length;
    renderCommentTree(panel.querySelector('[data-thread-tree]'), tree);
  }
}

el('projectDetail').addEventListener('click', event => {
  const gift = event.target.closest('.js-gift-summary, .js-gift-line');
  if (gift) return openGiftPanel(gift);
  const panel = event.target.closest('[data-thread-line]');
  if (!panel) return;
  const {threadProject: pid, threadLine: cid} = panel.dataset;
  if (event.target.closest('[data-thread-retry]')) return refreshThread(pid, cid);
  const excerpt = event.target.closest('[data-comment-open]');
  if (excerpt) return openComments(pid, cid, { revealId: excerpt.dataset.commentOpen });
  const del = event.target.closest('[data-comment-delete]');
  if (del) return deleteThreadComment(pid, cid, del, panel.querySelector('[data-thread-error]'));
  const reply = event.target.closest('[data-comment-reply]');
  if (reply) openComments(pid, cid, { initialReplyId: reply.dataset.commentReply });
});

function setCommentReply(view, comment) {
  const parentId = comment?.id || '';
  if (parentId !== view.parentId) view.requestId = null;
  view.parentId = parentId;
  view.missingParent = false;
  el('postContinuationComment').disabled = Boolean(view.saving);
  el('cancelCommentReply').textContent = '取消回复';
  el('continuationCommentLabel').textContent = comment ? '回复 ' + comment.authorName : '写评论';
  el('cancelCommentReply').hidden = !comment;
}

// GET stays flat and chronological. Index once per response, including tombstones,
// but keep disclosure choices on each mounted view, not on the shared thread.
const commentTrees = new WeakMap();
const REPLY_PREVIEW_LIMIT = 2;
function indexComments(comments, partial = false) {
  const byId = new Map(comments.map(item => [item.id, item]));
  if (!partial) {
    // Empty leaves may remain in legacy data. Retain only paths to live rows.
    const visible = new Set();
    for (const item of comments) {
      if (item.deleted) continue;
      for (let row = item; row && !visible.has(row.id); row = byId.get(row.parentId)) visible.add(row.id);
    }
    for (const id of byId.keys()) if (!visible.has(id)) byId.delete(id);
  }
  const roots = [], children = new Map();
  for (const item of byId.values()) {
    if (!byId.has(item.parentId)) { roots.push(item); continue; }
    if (!children.has(item.parentId)) children.set(item.parentId, []);
    children.get(item.parentId).push(item);
  }
  return {byId, roots, children, partial};
}

function summarizeComments(tree) {
  const excerpt = ({id, parentId, authorName, createdAt, content, deleted}) => ({
    id, parentId: parentId ?? null, authorName, createdAt, deleted: !!deleted,
    content: deleted ? '' : Array.from(content).slice(0,80).join(''),
  });
  let commentCount = 0;
  for (const item of tree.byId.values()) if (!item.deleted) commentCount++;
  return {commentCount, rootCommentCount:tree.roots.length, commentPreview:tree.roots.slice(0,2).map(root => {
    const children = tree.children.get(root.id) || [];
    return {...excerpt(root), replyCount:children.length, replyPreview:children.slice(0,2).map(excerpt)};
  })};
}

function commentArticle(item, parent, depth, inline) {
  const article = document.createElement('article');
  article.className = 'continuation-comment' + (depth ? ' is-reply' : '') + (depth > 1 ? ' deep-reply' : '');
  const id = escapeHtml(item.id);
  article.dataset.commentId = item.id;
  const parentText = parent?.deleted ? '评论已删除' : parent?.content;
  const content = item.deleted ? '评论已删除' : escapeHtml(item.content);
  const author = `<strong>${escapeHtml(item.authorName)}</strong>`;
  // The API stores Beijing wall time; display it directly, independent of browser timezone.
  const stamp = fmtTime(item.createdAt);
  const time = stamp ? `<time class="comment-published meta" title="北京时间 ${escapeHtml(stamp)}" datetime="${escapeHtml(stamp.replace(' ', 'T'))}+08:00">${escapeHtml(stamp.slice(0, 16))}</time>` : '';
  // Excerpts have no permission or grandchild metadata. Open the exact full row
  // (including a withdrawn reply) to read its descendants and available actions.
  const body = inline ? `<button type="button" class="comment-excerpt" data-comment-open="${id}" title="查看完整评论和回复"><span class="${depth ? 'reply-preview-item' : 'comment-preview-item'}">${author}：${content}</span></button> ${time}`
    : `${author} ${time}
      ${item.parentId ? `<blockquote class="meta">回复 ${escapeHtml(parent?.authorName || '原评论')}${parentText ? '：' + escapeHtml(parentText) : ''}</blockquote>` : ''}<p>${content}</p>`;
  article.innerHTML = body + (item.deleted ? '' : `<button type="button" class="ghost" data-comment-reply="${id}">回复</button>
    ${item.canDelete === true ? `<button type="button" class="ghost" data-comment-delete="${id}">删除</button>` : ''}`);
  return article;
}

// Worklist, not recursive rendering: a long reply chain starts with a single
// disclosure, and reopening an already explored branch cannot exhaust the JS stack.
function appendCommentRows(view, container, items, initialDepth, start = 0) {
  const {tree, choices} = view;
  const work = [];
  const enqueue = (target, rows, depth, from, end) => {
    for (let i = end - 1; i >= from; --i) work.push({target, item: rows[i], depth});
  };
  enqueue(container, items, initialDepth, start, items.length);
  while (work.length) {
    const {target, item, depth} = work.pop();
    const article = commentArticle(item, tree.byId.get(item.parentId), depth, view.inline);
    target.append(article);
    const replies = tree.children.get(item.id) || [];
    const count = tree.partial ? item.replyCount ?? replies.length : replies.length;
    if (!count) continue;
    const pinned = depth === 0 ? Math.min(count, REPLY_PREVIEW_LIMIT) : 0;
    if (pinned) {
      const preview = document.createElement('div');
      target.append(preview);
      enqueue(preview, replies, depth + 1, 0, Math.min(pinned,replies.length));
    }
    if (count === pinned) continue;
    const open = choices.get(item.id) === true;
    const controlled = document.createElement('div');
    controlled.id = view.hostId + '-replies-' + item.id;
    controlled.setAttribute('role', 'group');
    controlled.setAttribute('aria-label', item.authorName + '的评论收到的回复');
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'ghost reply-disclosure';
    button.dataset.repliesToggle = item.id;
    button.setAttribute('aria-controls', controlled.id);
    const setOpen = value => {
      controlled.hidden = !value;
      button.setAttribute('aria-expanded', String(value));
      button.textContent = value ? '收起回复' : `更多回复（${count - pinned}）`;
    };
    setOpen(open);
    button.onclick = () => {
      const expand = controlled.hidden;
      choices.set(item.id, expand);
      setOpen(expand);
      if (expand && tree.partial) view.load();
      else if (expand) appendCommentRows(view, controlled, replies, depth + 1, pinned);
      else controlled.replaceChildren();
    };
    target.append(controlled, button);
    if (open) enqueue(controlled, replies, depth + 1, pinned, replies.length);
  }
}

function renderCommentTree(host, tree, revealId) {
  const previous = commentTrees.get(host);
  const choices = previous?.choices ?? new Map();
  const panel = host.closest('[data-thread-line]');
  const view = {hostId: host.id, tree, choices, rootsOpen:previous?.rootsOpen ?? false, inline:!!panel,
    load: () => refreshThread(panel.dataset.threadProject, panel.dataset.threadLine)};
  // An inline reply may open the dialog at a normally hidden level.
  let ancestor = tree.byId.get(revealId);
  while (ancestor?.parentId) {
    choices.set(ancestor.parentId, true);
    ancestor = tree.byId.get(ancestor.parentId);
  }
  if (ancestor && !tree.roots.slice(0,2).includes(ancestor)) view.rootsOpen = true;
  commentTrees.set(host, view);
  const focus = host.contains(document.activeElement) ? document.activeElement.dataset : null;
  const fragment = document.createDocumentFragment();
  const count = tree.rootCount ?? tree.roots.length;
  const extra = Math.max(0, count - 2);
  appendCommentRows(view, fragment, tree.roots.slice(0,2), 0);
  if (extra) {
    const later = document.createElement('div');
    later.id = host.id + '-later';
    later.hidden = !view.rootsOpen;
    if (view.rootsOpen) appendCommentRows(view, later, tree.roots.slice(2), 0);
    fragment.append(later);
  }
  if (extra) {
    const toggle = document.createElement('button');
    toggle.type = 'button'; toggle.className = 'ghost root-disclosure'; toggle.dataset.threadToggle = '';
    toggle.setAttribute('aria-controls',host.id + '-later');
    toggle.setAttribute('aria-expanded',String(view.rootsOpen));
    toggle.textContent = view.rootsOpen ? '收起评论' : `更多评论（${extra}）`;
    toggle.onclick = () => {
      view.rootsOpen = !view.rootsOpen;
      renderCommentTree(host,tree);
      if (view.rootsOpen && tree.partial) view.load();
    };
    fragment.append(toggle);
  }
  host.replaceChildren(fragment);
  if (focus?.repliesToggle) host.querySelector(`[data-replies-toggle="${CSS.escape(focus.repliesToggle)}"]`)?.focus({preventScroll:true});
  else if (focus && 'threadToggle' in focus) host.querySelector('[data-thread-toggle]')?.focus({preventScroll:true});
}

function renderComments(view, tree, count) {
  const {byId} = tree;
  renderCommentTree(el('continuationComments'), tree, view.initialReplyId || view.revealId);
  if (!view.draftKey) restoreCommentDraft(view, byId);
  else if (view.parentId && !byId.get(view.parentId)?.content) markReplyUnavailable(view, view.parentId);
  el('continuationCommentsStatus').textContent = count ? `${count} 条评论` : '暂无评论，写下第一条吧。';
  el('retryContinuationComments').hidden = true;
  el('continuationCommentForm').hidden = false;
  if (view.revealId) {
    const target = el('continuationComments').querySelector(`[data-comment-id="${CSS.escape(view.revealId)}"]`);
    view.revealId = '';
    if (target) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: target.offsetHeight > target.closest('.revision-body').clientHeight ? 'start' : 'center' });
    } else {
      el('continuationCommentsStatus').textContent += ' · 对应评论已不可用';
    }
  }
}

const deletingComments = new Set();
async function deleteThreadComment(pid, cid, button, status) {
  const path = continuationPath(pid, cid) + '/comments/' + encodeURIComponent(button.dataset.commentDelete);
  const preview = button.closest('[data-comment-id]')?.querySelector(':scope > p')?.textContent;
  if (deletingComments.has(path) || !await confirmStoryAction(button,
    '删除这条评论？', '已有回复会保留。', '删除评论', preview)) return;
  deletingComments.add(path);
  button.disabled = true;
  try {
    await api(path, {method: 'DELETE'});
    await refreshThread(pid, cid, true);
  } catch (error) {
    // Never write an old error into a dialog that has since switched paragraphs.
    if (button.isConnected) status.textContent = '删除失败：' + userErrorMessage(error);
  } finally {
    deletingComments.delete(path);
    button.disabled = false;
  }
}

el('continuationComments').addEventListener('click', event => {
  if (!commentView || !currentComments(commentView) || commentView.saving) return;
  const reply = event.target.closest('[data-comment-reply]');
  if (reply) {
    setCommentReply(commentView, commentTrees.get(event.currentTarget)?.tree.byId.get(reply.dataset.commentReply));
    keepCommentDraft(commentView);
    el('continuationCommentContent').focus();
    return;
  }
  const button = event.target.closest('[data-comment-delete]');
  if (button) {
    deleteThreadComment(commentView.projectId, commentView.continuationId, button, el('continuationCommentsStatus'));
  }
});

// Reads are shared per paragraph; a completed mutation supersedes pre-write GETs.
const pendingThreads = new Map();
function refreshThread(pid, cid, afterWrite = false) {
  const url = continuationPath(pid, cid) + '/comments';
  const pending = pendingThreads.get(url);
  const user = state.user?.id;
  if (!afterWrite && pending && pending.user === user) return pending.promise;
  const job = {user};
  pendingThreads.set(url, job);
  const current = () => pendingThreads.get(url) === job && state.user?.id === user;
  const panels = () => el('projectDetail').querySelectorAll(`[data-thread-project="${CSS.escape(pid)}"][data-thread-line="${CSS.escape(cid)}"]`);
  const activeDialog = () => commentsDialog.open && commentView?.projectId === pid && commentView.continuationId === cid;
  job.promise = api(url).then(({comments, continuationSeq}) => {
    if (!current()) return;
    const tree = indexComments(comments);
    const summary = summarizeComments(tree);
    if (loadingDetail?.projectId === pid && (afterWrite || loadingDetail.summaries.has(cid))) {
      loadingDetail.summaries.set(cid, summary);
    }
    const line = projectById(pid)?.continuations?.find(item => item.id === cid);
    if (line) Object.assign(line, summary);
    for (const panel of panels()) {
      panel.querySelector('[data-thread-count]').textContent = summary.commentCount ? `${summary.commentCount} 条评论` : '';
      panel.querySelector('[data-thread-error]').replaceChildren();
      renderCommentTree(panel.querySelector('[data-thread-tree]'), tree);
      panel.hidden = summary.commentCount === 0 && tree.roots.length === 0;
    }
    if (activeDialog()) {
      if (Number.isInteger(continuationSeq)) el('continuationCommentsTitle').textContent = `第 ${continuationSeq} 段 · 评论`;
      renderComments(commentView, tree, summary.commentCount);
    }
  }).catch(error => {
    if (!current()) return;
    for (const panel of panels()) {
      const view = commentTrees.get(panel.querySelector('[data-thread-tree]'));
      if (!view?.rootsOpen && ![...(view?.choices.values() || [])].includes(true) && !afterWrite) continue;
      panel.hidden = false;
      panel.querySelector('[data-thread-error]').innerHTML = '评论刷新失败。<button type="button" class="ghost" data-thread-retry>重试</button>';
    }
    if (activeDialog()) showCommentLoadError(error);
  }).finally(() => { if (pendingThreads.get(url) === job) pendingThreads.delete(url); });
  return job.promise;
}

function showCommentLoadError(error) {
  el('continuationCommentsStatus').textContent = '评论加载失败：' + userErrorMessage(error);
  el('continuationComments').replaceChildren();
  el('continuationCommentForm').hidden = true;
  el('retryContinuationComments').hidden = false;
}

async function loadComments(view) {
  el('continuationCommentsStatus').textContent = '正在读取评论…';
  el('retryContinuationComments').hidden = true;
  try {
    if (!view.continuationId && view.legacyId) {
      const { collaboration } = await api('/projects/' + encodeURIComponent(view.projectId) + '/collaboration');
      if (!currentComments(view)) return;
      const target = collaboration.reviews?.find(item => item.id === view.legacyId);
      if (!target?.continuationId) throw new Error('找不到这条旧通知对应的段落。');
      view.continuationId = target.continuationId;
      el('continuationCommentsTitle').textContent = `第 ${target.continuationSeq} 段 · 评论`;
    }
    await refreshThread(view.projectId, view.continuationId);
  } catch (error) {
    if (currentComments(view)) showCommentLoadError(error);
  }
}

function openComments(projectId, continuationId, {
  label = '', legacyId = '', initialReplyId = '', revealId = '', projectName = '',
} = {}) {
  const view = { projectId, continuationId, legacyId, initialReplyId, revealId, parentId: '', saving: false };
  commentView = view;
  commentTrees.delete(el('continuationComments'));
  const source = el('commentSource');
  source.hidden = !projectName;
  source.querySelector('span').textContent = projectName ? `《${projectName}》` : '';
  source.title = projectName;
  el('continuationCommentsTitle').textContent = label ? label + ' · 评论' : '段落评论';
  el('continuationComments').replaceChildren();
  el('continuationCommentContent').value = '';
  el('continuationCommentContent').disabled = false;
  el('commentDraftHint').textContent = '';
  el('cancelCommentReply').disabled = false;
  el('continuationCommentsStatus').parentElement.scrollTop = 0;
  el('continuationCommentForm').hidden = true;
  setButtonBusy(el('postContinuationComment'), false);
  setCommentReply(view, null);
  if (!commentsDialog.open) commentsDialog.showModal();
  return loadComments(view);
}
el('commentSource').onclick = async () => {
  const view = commentView;
  if (!view?.continuationId) return;
  commentsDialog.close();
  const { projectId, continuationId } = view;
  if (await selectProjectById(projectId)) focusRelayTarget(projectId, continuationId);
};
commentsDialog.addEventListener('close', () => {
  if (commentsDialog.open) return;
  updateDraftButton(commentView, 'comment');
  commentView = null;
});
el('retryContinuationComments').onclick = () => commentView && loadComments(commentView);
el('cancelCommentReply').onclick = () => {
  if (!commentView || commentView.saving) return;
  setCommentReply(commentView, null);
  keepCommentDraft(commentView);
  el('continuationCommentContent').focus();
};
el('continuationCommentContent').addEventListener('input', () => {
  if (!commentView || commentView.saving) return;
  commentView.requestId = null;
  keepCommentDraft(commentView);
});
el('continuationCommentForm').onsubmit = async (event) => {
  event.preventDefault();
  const view = commentView;
  const input = el('continuationCommentContent');
  const content = input.value.trim();
  if (!view || !currentComments(view) || view.saving || view.missingParent || !view.draftKey) return;
  if (!content) { input.focus(); el('continuationCommentsStatus').textContent = '请先填写评论内容。'; return; }
  const button = el('postContinuationComment');
  const hint = el('commentDraftHint');
  view.requestId ||= newRequestId();
  keepCommentDraft(view);
  const requestId = view.requestId;
  view.saving = input.disabled = el('cancelCommentReply').disabled = true;
  setButtonBusy(button, true, '发布中…');
  try {
    const body = { content, requestId };
    if (view.parentId) body.parentId = view.parentId;
    const result = await api(continuationPath(view.projectId, view.continuationId) + '/comments', { method: 'POST', body });
    if (readParagraphDraft(view.draftKey)?.requestId === requestId) writeParagraphDraft(view.draftKey, null);
    updateDraftButton(view, 'comment');
    // A late acknowledgement may only clear that exact pending submission, even after reopen.
    if (commentsDialog.open && commentView?.draftKey === view.draftKey && commentView.requestId === requestId) {
      input.value = '';
      commentView.requestId = null;
      commentView.revealId = result?.id || '';
      hint.textContent = '已发布';
      setCommentReply(commentView, null);
    }
    await refreshThread(view.projectId, view.continuationId, true);
  } catch (error) {
    if (currentComments(view)) {
      hint.textContent = (error.responseReceived ? '发布失败，' : '未确认发布结果，') + userErrorMessage(error);
      if (view.parentId && error.status === 404) markReplyUnavailable(view, view.parentId);
    }
  } finally {
    if (currentComments(view)) {
      view.saving = input.disabled = el('cancelCommentReply').disabled = false;
      setButtonBusy(button, false);
      button.disabled = Boolean(view.missingParent);
    }
  }
};

let revisionView = null;
const revisionDialog = el('revisionModal');
function currentRevision(view) { return view === revisionView && revisionDialog.open; }

function renderRevisionHistory(view, data) {
  const revisions = data.revisions;
  // Each saved edit supplies its full after-snapshot; the oldest before-snapshot is the initial text.
  const versions = revisions.map((rv, index) => ({
    revisionId: rv.id, field: 'afterContent', number: data.revisionCount - index,
    author: rv.editorName, time: rv.createdAt, note: rv.note,
  }));
  versions.push({ revisionId: revisions.at(-1)?.id, field: 'beforeContent', number: 0,
    author: data.authorName, time: data.createdAt });
  el('revisionHistory').innerHTML = versions.map((version, index) => `
    <details class="revision-history-item" data-version="${index}">
      <summary>${version.number ? `修订 ${version.number}` : '初稿'} · ${escapeHtml(version.author)}
        <span class="meta">${escapeHtml(fmtTime(version.time))}</span></summary>
      ${version.note ? `<p class="meta">修改说明：${escapeHtml(version.note)}</p>` : ''}
      <p class="revision-snapshot"></p>
    </details>`).join('');
  const snapshots = new Map();
  el('revisionHistory').querySelectorAll('[data-version]').forEach((details, index) => {
    const version = versions[index];
    const output = details.querySelector('.revision-snapshot');
    const isCurrent = index === 0;
    if (isCurrent) {
      // Current text is available even when this paragraph has never been edited.
      output.textContent = data.currentContent;
      details.open = true;
      return;
    }
    details.ontoggle = async () => {
      if (!details.open || !currentRevision(view) || details.dataset.loaded) return;
      details.dataset.loaded = 'loading';
      output.textContent = '正在读取正文…';
      try {
        if (!snapshots.has(version.revisionId)) {
          snapshots.set(version.revisionId, api(view.path + '/' + encodeURIComponent(version.revisionId)));
        }
        const { revision } = await snapshots.get(version.revisionId);
        if (!currentRevision(view)) return;
        output.textContent = revision[version.field];
        details.dataset.loaded = 'true';
      } catch (error) {
        snapshots.delete(version.revisionId);
        if (!currentRevision(view)) return;
        delete details.dataset.loaded;
        output.textContent = userErrorMessage(error) + '（收起后展开可重试）';
      }
    };
  });
}

function updateRevisionEditor(view, hint = '') {
  const content = el('revisionContent').value;
  const note = el('revisionNote').value;
  const length = countEffectiveChars(content);
  const node = el('revisionContentCount');
  node.textContent = length + ' / 12000 字';
  node.classList.toggle('warn', length > 10000 && length <= 12000);
  node.classList.toggle('over', length > 12000);
  const conflict = view.base !== view.data.revisionCount;
  const changed = content !== view.data.currentContent.replace(/\r\n?/g, '\n') || note !== '' || conflict;
  const draft = changed ? { content, note, base: view.base } : null;
  if (draft) rememberDraftProject(view);
  const stored = writeParagraphDraft(view.draftKey, draft);
  el('revisionConflict').hidden = !conflict;
  el('discardRevision').hidden = !changed || conflict;
  el('saveRevision').disabled = conflict || view.saving || length > 12000;
  el('revisionDraftHint').textContent = !stored && changed ? '临时保留在本页，刷新会丢失'
    : hint || (changed ? '修改暂存在此标签页，尚未发布' : '');
}

function fillRevisionEditor(view) {
  const data = view.data;
  view.draftKey = paragraphDraftPrefix(view.projectId, view.continuationId) + 'revision';
  let saved = readParagraphDraft(view.draftKey);
  if (!Number.isSafeInteger(saved?.base) || typeof saved?.note !== 'string') saved = null;
  // A previous POST may have completed even when the response was lost.
  const acknowledged = saved && saved.base + 1 === data.revisionCount &&
    saved.content.trim() === data.currentContent && saved.note.trim() === data.revisions[0]?.note;
  if (acknowledged) saved = null;
  view.base = saved?.base ?? data.revisionCount;
  el('revisionContent').value = saved?.content ?? data.currentContent;
  el('revisionNote').value = saved?.note ?? '';
  el('revisionLatest').textContent = saved && view.base !== data.revisionCount ? data.currentContent : '';
  updateRevisionEditor(view, acknowledged ? '上次修订已经保存' : saved ? '已恢复未发布的修改' : '');
}

async function openRevision(projectId, continuationId, editing = false) {
  const view = { path: continuationPath(projectId, continuationId) + '/revisions', projectId, continuationId, editing, saving: false };
  revisionView = view;
  el('revisionEditor').classList.add('hidden');
  el('revisionContent').value = el('revisionNote').value = '';
  el('revisionContent').disabled = el('revisionNote').disabled = false;
  el('discardRevision').disabled = false;
  el('revisionHistory').replaceChildren();
  el('revisionTitle').textContent = editing ? '修订正文' : '版本历史';
  el('revisionMeta').textContent = '';
  el('revisionLoading').textContent = '正在读取版本…';
  el('revisionLoading').parentElement.scrollTop = 0;
  el('retryRevision').hidden = true;
  setButtonBusy(el('saveRevision'), false);
  if (!revisionDialog.open) revisionDialog.showModal();
  try {
    const { revisionContext: data } = await api(view.path);
    if (!currentRevision(view)) return;
    view.data = data;
    el('revisionMeta').textContent = `《${data.projectName}》第 ${data.continuationSeq} 段 · ${data.authorName} · ${data.revisionCount} 次修订`;
    const canEdit = editing && data.canEdit && data.authorId === state.user?.id;
    el('revisionLoading').textContent = editing && !canEdit ? '只有本段作者可以修订。' : '';
    el('revisionEditor').classList.toggle('hidden', !canEdit);
    if (canEdit) fillRevisionEditor(view);
    renderRevisionHistory(view, data);
  } catch (error) {
    if (!currentRevision(view)) return;
    el('revisionLoading').textContent = '版本加载失败：' + userErrorMessage(error);
    el('retryRevision').hidden = false;
  }
}

el('closeRevision').onclick = () => revisionDialog.close();
revisionDialog.addEventListener('close', () => {
  if (revisionDialog.open) return;
  updateDraftButton(revisionView, 'revision');
  revisionView = null;
});
el('retryRevision').onclick = () => {
  const view = revisionView;
  if (view && !view.saving) openRevision(view.projectId, view.continuationId, view.editing);
};
for (const input of [el('revisionContent'), el('revisionNote')]) {
  input.addEventListener('input', () => {
    if (revisionView?.draftKey && !revisionView.saving) updateRevisionEditor(revisionView);
  });
}
el('keepRevision').onclick = () => {
  const view = revisionView;
  if (!view?.draftKey || view.saving) return;
  view.base = view.data.revisionCount;
  updateRevisionEditor(view, '请核对正文，点击保存修订后才会发布');
  el('revisionContent').focus();
};
el('discardRevision').onclick = el('useLatestRevision').onclick = async event => {
  const view = revisionView;
  if (!view?.draftKey || view.saving || !await confirmStoryAction(event.currentTarget,
    '放弃本次修订？', '未发布的正文和修改说明会丢失。', '恢复发布版本') || !currentRevision(view)) return;
  view.base = view.data.revisionCount;
  el('revisionContent').value = view.data.currentContent;
  el('revisionNote').value = '';
  updateRevisionEditor(view, '已恢复发布版本');
  el('revisionContent').focus();
};

el('saveRevision').onclick = async () => {
  const view = revisionView;
  if (!view?.draftKey || !currentRevision(view) || view.saving || view.base !== view.data.revisionCount) return;
  const content = el('revisionContent').value.trim();
  const note = el('revisionNote').value.trim();
  const hint = el('revisionDraftHint');
  updateRevisionEditor(view);
  const unchanged = content === view.data.currentContent.replace(/\r\n?/g, '\n').trim();
  if (!content || !note || unchanged || countEffectiveChars(content) > 12000) {
    hint.textContent = !content ? '修订后的正文不能为空' : !note ? '请填写本次修改说明'
      : unchanged ? '正文还没有改动' : '正文不能超过 12000 字';
    el(!note && content ? 'revisionNote' : 'revisionContent').focus();
    return;
  }
  const snapshot = readParagraphDraft(view.draftKey);
  view.saving = el('revisionContent').disabled = el('revisionNote').disabled = el('discardRevision').disabled = true;
  const button = el('saveRevision');
  setButtonBusy(button, true, '保存中…');
  try {
    const revRes = await api(view.path, { method: 'POST', body: { content, note, baseRevisionCount: view.base } });
    const saved = readParagraphDraft(view.draftKey);
    if (saved && snapshot && saved.base === snapshot.base && saved.content === snapshot.content && saved.note === snapshot.note) {
      writeParagraphDraft(view.draftKey, null);
    }
    if (Array.isArray(revRes?.newlyUnlockedAwards) && revRes.newlyUnlockedAwards.length) {
      announceUnlockedAwards(revRes.newlyUnlockedAwards);
    }
    refreshCreatorWorkspace().catch(() => {});
    communityLoaded.delete('activity');
    communityDetail = null;
    if (state.selectedProjectId === view.projectId) {
      loadProjectDetail(view.projectId).catch(error => {
        if (state.selectedProjectId === view.projectId) toast('项目刷新失败：' + userErrorMessage(error), true);
      });
    }
    if (currentRevision(view)) await openRevision(view.projectId, view.continuationId);
  } catch (error) {
    if (!currentRevision(view)) return;
    if (error.status === 409) {
      await openRevision(view.projectId, view.continuationId, true);
      return;
    }
    hint.textContent = '保存失败，修改已保留。' + userErrorMessage(error);
  } finally {
    if (currentRevision(view)) {
      view.saving = el('revisionContent').disabled = el('revisionNote').disabled = el('discardRevision').disabled = false;
      setButtonBusy(button, false);
    }
  }
};

function messageHasTarget(message) {
  return Boolean(window.WF_NOTICE_TARGETS.targetFor(message));
}

async function openNotificationTarget(message) {
  if (!message) return;
  // 段落通知也能从列表外直达。等待已读回执时，更新的跳转优先。
  const id = el('msgModal').open ? beginMessageRequest() : ++messageRequestId;
  if (!id || (!message.isRead && !await saveReadReceipt(id, message))) return;
  const target = window.WF_NOTICE_TARGETS.targetFor(message);
  if (!target) {
    if (el('msgModal').open) endMessageRequest();
    return openMessageCenter();
  }
  const { projectId, targetId, projectName } = message;
  closeMessageModal();
  switch (target) {
    case 'collaboration': return openCollaboration(projectId, targetId || '');
    case 'activity':
      communityLoaded.delete('activity');
      return openCommunity('activity');
    case 'awards': return openProfileSection('communityProfileAwards');
    case 'worldbook':
      location.href = './worldbook.html?book=' + encodeURIComponent(targetId);
      return;
    case 'comments':
    case 'reviews':
      if (!targetId) throw new Error('通知缺少段落信息。');
      return target === 'comments'
        ? openComments(projectId, targetId, { revealId: message.commentId, projectName })
        : openComments(projectId, '', { legacyId: targetId, projectName });
    case 'revisions': return openRevision(projectId, targetId);
    case 'line':
    case 'project':
      if (!await selectProjectById(projectId)) return;
      if (target === 'line') focusNoticeLine(projectId, targetId);
      else scrollToSection(el('projectDetailPanel'));
  }
}

function focusNoticeLine(projectId, targetId) {
  const destination = window.WF_NOTICE_TARGETS.lineDestination(state.detail, projectId, targetId);
  if (!destination) return;
  if (destination.missing) {
    scrollToSection(el('projectDetailPanel'));
    toast('通知对应的段落已不存在，已打开作品详情。', true);
    return;
  }
  focusRelayTarget(projectId, destination.id);
}

function showOverlay(id, focusId) {
  const dialog = el(id);
  dialog.classList.add('show');
  if (!dialog.open) dialog.showModal();
  el(focusId).focus({ preventScroll: true });
}

function closeOverlay(id) {
  const dialog = el(id);
  dialog.classList.remove('show');
  if (dialog.open) dialog.close();
}

const MESSAGE_PAGE_SIZE = 20;
let messageRequestId = 0;
let messageView = null;
let messageRefreshNeeded = false;

function closeMessageModal() {
  if (!el('msgModal').open) return;
  ++messageRequestId;
  closeOverlay('msgModal');
  messageView = null;
  messageRefreshNeeded = false;
  el('msgList').replaceChildren();
  el('messageRetry').onclick = null;
}

function openMessageCenter() {
  el('msgUnread').hidden = el('messagePages').hidden = el('markAllRead').hidden = true;
  el('messageBody').removeAttribute('aria-busy');
  showOverlay('msgModal', 'closeMsg');
  loadMessagePage(false, 0);
}

// 读取和写入共用一条请求序列。可以随时关闭，旧回执不能在另一次打开后跳转。
function beginMessageRequest() {
  const body = el('messageBody');
  if (!el('msgModal').open || body.hasAttribute('aria-busy')) return 0;
  body.setAttribute('aria-busy', 'true');
  el('messagePages').setAttribute('aria-disabled', 'true');
  el('markAllRead').disabled = true;
  el('messageRetry').hidden = true;
  el('msgLockTip').textContent = '';
  return ++messageRequestId;
}

function endMessageRequest() {
  el('messageBody').removeAttribute('aria-busy');
  el('messagePages').removeAttribute('aria-disabled');
  el('markAllRead').disabled = el('markAllRead').hidden;
  if (messageRefreshNeeded) queueMicrotask(refreshOpenMessages);
}

// 上次打开时发出的写入可能刚刚提交。只刷新现在看的这一页，不恢复旧操作。
function refreshOpenMessages() {
  if (!el('msgModal').open) return;
  messageRefreshNeeded = el('messageBody').hasAttribute('aria-busy');
  if (!messageRefreshNeeded && messageView) loadMessagePage(messageView.unreadOnly, messageView.page, true);
}

function messageRow(message) {
  const target = messageHasTarget(message);
  const title = message.title || message.kindLabel || '创作通知';
  const sender = message.senderName || '系统';
  const source = message.projectName
    ? (sender === '系统' ? '' : sender + ' · ') + '《' + message.projectName + '》'
    : sender;
  const label = target ? message.actionLabel || '打开' : '标为已读';
  return `
    <article class="notification" data-kind="${escapeHtml(message.kind)}" data-unread="${!message.isRead}" tabindex="-1">
      <div class="notification-head">
        <strong>${escapeHtml(title)}</strong>
        ${message.kindLabel && title !== message.kindLabel ? `<span>${escapeHtml(message.kindLabel)}</span>` : ''}
      </div>
      <p class="notification-copy">${escapeHtml(message.content)}</p>
      <p class="notification-meta"><span>${message.isRead ? '已读' : '未读'}</span>
        <span>${escapeHtml(source)}</span><time>${escapeHtml(fmtTime(message.createdAt).slice(0, 16))}</time>
      </p>
      ${target || !message.isRead ? `
        <button type="button" class="ghost" data-message-action="${escapeHtml(message.id)}"
          aria-label="${escapeHtml(label + '，' + title)}">${escapeHtml(label)}</button>` : ''}
    </article>`;
}

function renderMessagePage() {
  const { items, unread, total, page, unreadOnly } = messageView;
  const pages = Math.ceil(total / MESSAGE_PAGE_SIZE);
  el('msgDot')?.classList.toggle('show', unread > 0);
  el('msgUnread').hidden = el('markAllRead').hidden = !unread;
  el('msgCount').textContent = unread > 999 ? '999+' : unread;
  el('msgUnread').title = unread + ' 条未读';
  const older = el('olderUnread');
  older.hidden = !unreadOnly && (!unread || unread === total);
  older.textContent = unreadOnly ? '全部通知' : '只看未读';
  el('messagePages').hidden = older.hidden && pages <= 1;
  const prev = el('previousMessages');
  const next = el('nextMessages');
  const position = el('messagePage');
  prev.hidden = next.hidden = position.hidden = pages <= 1;
  prev.disabled = !page;
  next.disabled = page + 1 >= pages;
  position.textContent = pages > 1 ? `${page + 1} / ${pages}` : '';
  const list = el('msgList');
  if (items.length || total) {
    list.innerHTML = items.map(messageRow).join('');
  } else {
    list.innerHTML = unreadOnly
      ? '<p class="message-empty"><strong>没有未读消息</strong>点「全部通知」可回看已读消息。</p>'
      : '<p class="message-empty"><strong>暂无消息</strong>作品更新、段落评论和协作通知会显示在这里。</p>';
  }
}

async function loadMessagePage(unreadOnly, page, keepPosition = false) {
  const id = beginMessageRequest();
  if (!id) return;
  const body = el('messageBody');
  const retry = el('messageRetry');
  const status = el('msgLockTip');
  status.textContent = '正在读取消息…';
  try {
    const data = await api(`/messages?limit=${MESSAGE_PAGE_SIZE}&offset=${page * MESSAGE_PAGE_SIZE}${unreadOnly ? '&unread=1' : ''}`);
    if (id !== messageRequestId) return;
    if (!Array.isArray(data.messages)) throw new Error('消息暂时无法显示');
    if (!data.messages.length && page > 0) {
      endMessageRequest();
      return loadMessagePage(unreadOnly, 0);
    }
    const scroll = keepPosition ? body.scrollTop : 0;
    const focus = document.activeElement;
    messageView = {
      page, unreadOnly, items: data.messages,
      total: data.total ?? data.messages.length,
      unread: data.unreadCount ?? data.messages.filter(item => !item.isRead).length,
    };
    renderMessagePage();
    status.textContent = '';
    body.scrollTop = scroll;
    endMessageRequest();
    if (focus !== el('closeMsg') && (!keepPosition || !focus.isConnected || !focus.offsetHeight || focus === document.body)) {
      body.focus({ preventScroll: true });
    }
  } catch (error) {
    if (id !== messageRequestId) return;
    endMessageRequest();
    status.textContent = userErrorMessage(error);
    retry.hidden = false;
    retry.onclick = () => loadMessagePage(unreadOnly, page, keepPosition);
    retry.focus({ preventScroll: true });
  }
}

async function saveReadReceipt(id, message) {
  const path = message ? '/messages/' + encodeURIComponent(message.id) + '/read' : '/messages/mark-all-read';
  try {
    await api(path, { method: 'POST' });
  } catch (error) {
    if (id === messageRequestId) {
      if (el('msgModal').open) endMessageRequest();
      toast(userErrorMessage(error), true);
    }
    return false;
  }
  refreshUnreadDot().catch(() => {});
  if (id !== messageRequestId) {
    refreshOpenMessages();
    return false;
  }
  if (message) message.isRead = true;
  return true;
}

async function readMessages(message) {
  const id = beginMessageRequest();
  if (!id || !await saveReadReceipt(id, message)) return;
  const all = !message;
  const view = messageView;
  const index = view.items.indexOf(message);
  // 先展示已确认的写入。只在未读分页有缺口时补读，补读失败不能重复写入。
  view.unread = all ? 0 : Math.max(0, view.unread - 1);
  if (all) for (const item of view.items) item.isRead = true;
  if (view.unreadOnly) {
    view.total = view.unread;
    view.items = view.items.filter(item => !item.isRead);
    if (!view.items.length) view.page = Math.max(0, Math.ceil(view.total / MESSAGE_PAGE_SIZE) - 1);
  }
  const scroll = el('messageBody').scrollTop;
  renderMessagePage();
  el('messageBody').scrollTop = scroll;
  endMessageRequest();
  const rows = el('msgList').children;
  const focus = !all && view.items.length && rows[Math.min(index, rows.length - 1)];
  (focus || el('messageBody')).focus({ preventScroll: true });
  if (all) toast('已全部标记为已读');
  if (view.unreadOnly && view.total && (!view.items.length || view.page * MESSAGE_PAGE_SIZE + view.items.length < view.total)) {
    await loadMessagePage(true, view.page, view.items.length > 0);
  }
}

el('msgList').onclick = event => {
  const button = event.target.closest('[data-message-action]');
  if (!button) return;
  const message = messageView?.items.find(item => item.id === button.dataset.messageAction);
  if (!message) return;
  if (messageHasTarget(message)) openNotificationTarget(message).catch(error => toast(userErrorMessage(error), true));
  else readMessages(message);
};
el('markAllRead').onclick = () => { if (messageView?.unread) readMessages(); };
el('olderUnread').onclick = () => loadMessagePage(!messageView.unreadOnly, 0);
el('previousMessages').onclick = () => loadMessagePage(messageView.unreadOnly, messageView.page - 1);
el('nextMessages').onclick = () => loadMessagePage(messageView.unreadOnly, messageView.page + 1);

// 管理台按需获取当前分类的一页。多查一行来判断是否还有下一页，保留旧客户端的接口格式。
const ADMIN_PAGE_SIZE = 12;
const adminList = { view: 'projects', page: 0, rows: [], request: 0, timer: null, busy: false };
const adminCommands = {
  'del-user': { label: '删除账号', result: '账号已删除', remove: true },
  'del-project': { label: '强制删除', result: '项目已强制删除', remove: true },
  complete: { label: '强制完成', result: '项目已强制完成' },
  reopen: { label: '重新开放', result: '项目已重新开放' },
  'release-writer': { label: '释放续写权', result: '已释放续写权，并通知对应用户' },
  pin: { label: '置顶', result: '项目已置顶' },
  unpin: { label: '取消置顶', result: '项目已取消置顶' },
  'revoke-boost': { label: '撤回限时置顶', result: '已撤回限时置顶' },
};

function adminRow(row, index) {
  const users = adminList.view === 'users';
  const title = users ? row.username : row.name;
  const tag = users ? (row.role === 'admin' ? '管理员' : '用户')
    : (row.is_pinned ? '已置顶 · ' : '') +
      (row.activeBoost ? '限时置顶 · ' : '') +
      (row.status === 'completed' ? '已完成' : '进行中');
  const date = fmtTime(row.created_at).slice(0, 10);
  const note = users ? `项目数 ${row.project_count} · 注册于 ${date}`
    : `${row.creator_name || '已删除用户'} 创建于 ${date}${row.writer_name ? ' · 执笔中 ' + row.writer_name : ''}`;
  const commands = users ? (row.role === 'admin' ? [] : ['message', 'del-user']) : [
    row.is_pinned ? 'unpin' : 'pin', row.status === 'completed' ? 'reopen' : 'complete',
    ...(row.activeBoost ? ['revoke-boost'] : []),
    ...(row.current_writer_id ? ['release-writer'] : []), 'del-project',
  ];
  const heading = `<span><strong>${escapeHtml(title)}</strong><small>${escapeHtml(note)}</small></span><span class="meta">${tag}</span>`;
  if (!commands.length) return `<div class="admin-record"><div>${heading}</div></div>`;
  return `<details class="admin-record" data-index="${index}">
    <summary>${heading}</summary>
    <div class="row">${commands.map(key => `<button type="button" data-admin-command="${key}"
      class="${adminCommands[key]?.remove ? 'danger' : 'ghost'}">${adminCommands[key]?.label || '发站内消息'}</button>`).join('')}</div>
  </details>`;
}

function resetAdminResults() {
  clearTimeout(adminList.timer);
  adminList.request++;
  adminList.rows = [];
  el('adminResults').replaceChildren();
  el('adminRetry').hidden = true;
  el('adminPrev').disabled = el('adminNext').disabled = true;
  el('adminStatus').textContent = '正在读取…';
}

async function refreshAdminData() {
  if (el('adminPanel').classList.contains('hidden') || state.user?.role !== 'admin' || state.emailBindRequired) return;
  resetAdminResults();
  const { request, view, page } = adminList;
  const q = el('adminSearch').value.trim();
  const params = new URLSearchParams({ q, limit: ADMIN_PAGE_SIZE + 1, offset: page * ADMIN_PAGE_SIZE });
  try {
    const result = await api(`/admin/${view}?${params}`);
    if (request !== adminList.request) return;
    const rows = result[view];
    if (!rows.length && page) {
      adminList.page--;
      return refreshAdminData();
    }
    adminList.rows = rows.slice(0, ADMIN_PAGE_SIZE);
    el('adminPrev').disabled = !page;
    el('adminNext').disabled = rows.length <= ADMIN_PAGE_SIZE;
    el('adminStatus').textContent = rows.length ? `第 ${page + 1} 页 · ${adminList.rows.length} 条`
      : q ? '无匹配结果' : '暂无记录';
    el('adminResults').innerHTML = adminList.rows.map(adminRow).join('');
  } catch (error) {
    if (request !== adminList.request) return;
    el('adminStatus').textContent = userErrorMessage(error);
    el('adminRetry').hidden = false;
  }
}

function searchAdmin(event) {
  resetAdminResults();
  adminList.page = 0;
  if (!event.isComposing) adminList.timer = setTimeout(refreshAdminData, el('adminSearch').value.trim() ? 220 : 0);
}
el('adminSearch').addEventListener('input', searchAdmin);
el('adminSearch').addEventListener('compositionend', searchAdmin);
el('adminRetry').onclick = refreshAdminData;
el('adminPrev').onclick = () => { adminList.page--; refreshAdminData(); };
el('adminNext').onclick = () => { adminList.page++; refreshAdminData(); };
const adminViews = document.querySelectorAll('[data-admin-view]');
adminViews.forEach(button => {
  button.onclick = () => {
    if (button.dataset.adminView === adminList.view) return;
    adminList.view = button.dataset.adminView;
    adminList.page = 0;
    adminViews.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    const search = el('adminSearch');
    search.value = '';
    search.placeholder = adminList.view === 'users' ? '搜索用户名' : '搜索书名、创建者或执笔人';
    search.setAttribute('aria-label', search.placeholder);
    refreshAdminData();
  };
});

const messageDialog = el('adminMessageDialog');
let adminRecipient = null;
el('adminResults').onclick = async event => {
  const button = event.target.closest('[data-admin-command]');
  if (!button || adminList.busy || state.user?.role !== 'admin' || state.emailBindRequired) return;
  const row = adminList.rows[button.closest('.admin-record').dataset.index];
  if (!row) return;
  const key = button.dataset.adminCommand;
  const view = adminList.view;
  if (key === 'message') {
    adminRecipient = row.id;
    el('msgTarget').textContent = row.username;
    el('msgContent').value = '';
    el('adminMessageStatus').textContent = '';
    messageDialog.showModal();
    return;
  }
  if (key === 'revoke-boost') {
    if (!await confirmStoryAction(button, `撤回《${row.name}》的限时置顶？`, '将结束本次助力。', '撤回置顶')) return;
    adminList.busy = true;
    setButtonBusy(button, true, '处理中…');
    try {
      await api(`/admin/projects/${encodeURIComponent(row.id)}/boost/revoke`, { method: 'POST' });
      toast('已撤回限时置顶');
      await Promise.all([refreshAdminData(), refreshProjectsAndWorkspace()]);
    } catch (error) {
      toast(userErrorMessage(error), true);
    } finally {
      adminList.busy = false;
      setButtonBusy(button, false);
    }
    return;
  }
  const command = adminCommands[key];
  const target = view === 'users' ? `账号“${row.username}”` : `《${row.name}》`;
  const closingStory = key === 'complete' || key === 'del-project';
  if (closingStory) {
    if (!await confirmStoryChange(button, row.name, row.writer_name, command.remove)) return;
  } else if (command.remove && !await confirmStoryAction(button, `删除${target}？`, '此操作无法撤销。', '确认删除')) return;
  if (key === 'release-writer' && !await confirmStoryAction(button, `释放${target}的续写权？`,
    '系统会通知当前执笔人。', '释放续写权')) return;
  adminList.busy = true;
  setButtonBusy(button, true, '处理中…');
  try {
    const url = `/admin/${view}/${encodeURIComponent(row.id)}`;
    const body = closingStory ? { ifLockVersion: row.lock_version } : undefined;
    if (command.remove) await api(url, { method: 'DELETE', body });
    else await api(url + '/' + key, { method: 'POST', body });
    if (key === 'del-project') forgetProject(row.id);
    toast(command.result);
    await Promise.all([refreshAdminData(), refreshProjectsAndWorkspace()]);
  } catch (error) {
    toast(userErrorMessage(error), true);
    if (closingStory && error.status === 409) await refreshAdminData();
  } finally {
    adminList.busy = false;
    setButtonBusy(button, false);
  }
};

function escapeHtml(s) {
  return String(s || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function collaborationRequestHtml(request) {
  const actions = [];
  if (request.canRespond) {
    actions.push(
      `<button class="js-collaboration-respond" type="button" data-project-id="${escapeHtml(request.projectId)}" ` +
      `data-request-id="${escapeHtml(request.id)}" data-decision="accept">接受</button>`,
      `<button class="ghost js-collaboration-respond" type="button" data-project-id="${escapeHtml(request.projectId)}" ` +
      `data-request-id="${escapeHtml(request.id)}" data-decision="decline">拒绝</button>`
    );
  }
  if (request.canWithdraw) {
    actions.push(
      `<button class="ghost js-collaboration-withdraw" type="button" data-project-id="${escapeHtml(request.projectId)}" ` +
      `data-request-id="${escapeHtml(request.id)}">撤回</button>`
    );
  }
  return `
    <article class="collaboration-request" data-team-request="${escapeHtml(request.id)}" tabindex="-1">
      <div class="collaboration-request-head">
        <div class="collaboration-request-main">
          <strong>《${escapeHtml(request.projectName)}》 · ${escapeHtml(request.requestTypeLabel)} · ${escapeHtml(request.role)}</strong>
          <p class="meta">${escapeHtml(request.requesterName)} → ${escapeHtml(request.recipientName)} · ${fmtTime(request.createdAt)}</p>
        </div>
        <span class="collaboration-request-status">${escapeHtml(request.statusLabel)}</span>
      </div>
      ${request.message ? `<p>${escapeHtml(request.message)}</p>` : ''}
      ${actions.length ? `<div class="collaboration-request-actions">${actions.join('')}</div>` : ''}
    </article>
  `;
}

function bindCollaborationRequestActions(root, refresh) {
  root.querySelectorAll('.js-collaboration-respond').forEach((button) => {
    button.onclick = async () => {
      const decision = button.dataset.decision;
      setButtonBusy(button, true, decision === 'accept' ? '接受中...' : '拒绝中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(button.dataset.projectId) +
          '/collaboration/requests/' + encodeURIComponent(button.dataset.requestId) + '/respond',
          { method: 'POST', body: { decision } }
        );
        invalidateCommunityCollaboration();
        toast(decision === 'accept' ? '已接受合作请求' : '已拒绝合作请求');
        await refresh();
      } catch (error) {
        setButtonBusy(button, false);
        toast(userErrorMessage(error), true);
      }
    };
  });
  root.querySelectorAll('.js-collaboration-withdraw').forEach((button) => {
    button.onclick = async () => {
      setButtonBusy(button, true, '撤回中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(button.dataset.projectId) +
          '/collaboration/requests/' + encodeURIComponent(button.dataset.requestId),
          { method: 'DELETE' }
        );
        invalidateCommunityCollaboration();
        toast('合作请求已撤回');
        await refresh();
      } catch (error) {
        setButtonBusy(button, false);
        toast(userErrorMessage(error), true);
      }
    };
  });
}

// ===== 接力广场 =====
const COMMUNITY_TABS = new Set(['lobby', 'plaza', 'activity', 'works']);
let communityTab = 'lobby';
let communityOpenRelays = [];
let communityRecentRelays = [];
let communitySubscriptions = [];
let communityProfile = null;
let myWorksRequestId = 0;
let myWorksOrder = '';
const myWorkIds = new Set();
let communityDetail = null;
let communityDetailOrigin = null;
let communityCollaboration = null;
let communityPlazaRequestId = 0;
let communityFeedRequestId = 0;
let communitySubscriptionsRequestId = 0;
let communityReaderRequestId = 0;
let communityDetailRequestId = 0;
let communityProfileRequestId = 0;
const communityLoaded = new Set();

function normalizeCommunityTab(tab) {
  if (COMMUNITY_TABS.has(tab)) return tab;
  if (tab === 'feed' || tab === 'subscriptions') return 'activity';
  // 已下线的旧标签（发现创作者 / 招募 / 协作中心）统一回落到「接力广场」。
  return 'plaza';
}

function creatorInitial(profile) {
  return String(profile?.displayName || profile?.username || '创').trim().slice(0, 1) || '创';
}

// 极简作者卡只保留「累计有效字数 / 段落数 / 连更天数 / 关注者」，不再展示擅长方向与合作状态。
function creatorStatsHtml(profile) {
  const stats = profile?.stats || {};
  return `
    <div class="creator-stats">
      <span class="creator-stat"><strong>${formatWordNumber(stats.words || 0)}</strong>字</span>
      <span class="creator-stat"><strong>${Number(stats.contributions || 0)}</strong>段落</span>
      <span class="creator-stat"><strong>${Number(stats.currentStreak || 0)}</strong>天连更</span>
      <span class="creator-stat"><strong>${Number(stats.followers || 0)}</strong>关注者</span>
    </div>
  `;
}

function creatorNameButton(creatorId, name) {
  return creatorId
    ? `<button class="creator-link js-community-detail" type="button" data-creator-id="${escapeHtml(creatorId)}">${escapeHtml(name)}</button>`
    : escapeHtml(name);
}

function communityActivitiesHtml(activities, includeActor = true) {
  if (!Array.isArray(activities) || !activities.length) {
    return '<p class="community-empty">这里还没有创作动态。</p>';
  }
  return activities.map((item) => `
    <article class="community-activity" data-activity="${escapeHtml([item.type, item.projectId, item.createdAt].join('|'))}">
      <div class="community-activity-head">
        <div>
          ${includeActor
            ? creatorNameButton(item.actorId, item.actorName)
            : `<strong>${escapeHtml(item.actorName)}</strong>`}
          ${communityTime(item.createdAt)}
        </div>
        <button class="ghost ${item.type === 'recruitment' ? 'js-community-recruitment-room' : 'js-community-project'}" type="button" data-project-id="${escapeHtml(item.projectId)}">
          ${item.type === 'recruitment' ? '查看招募' : '查看小说'}
        </button>
      </div>
      <p><strong>${escapeHtml(item.verb)}</strong></p>
      ${item.summary ? `<p class="meta">${escapeHtml(item.summary)}</p>` : ''}
    </article>
  `).join('');
}

// WebKit 点击按钮时可能保留上一个焦点。进入作品前记住实际点击的入口。
el('communitySections').addEventListener('click', event => {
  event.target.closest('button[data-project-id]')?.focus({ preventScroll: true });
}, true);

function bindCommunityActions(root) {
  if (!root) return;
  root.querySelectorAll('.js-community-detail').forEach((button) => {
    button.onclick = () => showCommunityCreator(button.dataset.creatorId, button);
  });
  root.querySelectorAll('.js-community-follow').forEach((button) => {
    button.onclick = () => toggleCommunityFollow(
      button.dataset.creatorId,
      button.dataset.following === '1',
      button
    );
  });
  root.querySelectorAll('.js-community-project').forEach((button) => {
    button.onclick = () => openCommunityProject(button.dataset.projectId);
  });
  root.querySelectorAll('.js-community-recruitment-room').forEach((button) => {
    button.onclick = () => {
      const projectId = button.dataset.projectId;
      closeCommunity();
      openCollaboration(projectId);
    };
  });
  root.querySelectorAll('.js-relay-go').forEach((button) => {
    button.onclick = () => openRelayProject(button.dataset.projectId, '');
  });
  root.querySelectorAll('.js-relay-read').forEach((button) => {
    button.onclick = () => openRelayProject(
      button.dataset.projectId,
      button.dataset.continuationId || ''
    );
  });
}

// ---------- Tab 1：接力广场 ----------

// 与评论时间一致，服务端给出北京时间，避免再次做时区换算。
function communityTime(value) {
  const stamp = fmtTime(value);
  if (!stamp) return '';
  const compact = stamp.slice(0, 16);
  return `<time class="meta" title="${escapeHtml(stamp)}">${escapeHtml(compact)}</time>`;
}

function relayAuthorHtml(id, name, award, title, time, label) {
  return `<p class="meta relay-card-byline">
    <span class="relay-author">${label} ${creatorNameButton(id, name)}</span>
    ${award ? awardPillHtml(award) : ''}
    ${title ? practiceTitlePillHtml(title) : ''}
    ${communityTime(time)}
  </p>`;
}

function openRelayCardHtml(item) {
  const name = escapeHtml(item.name);
  return `
    <article class="relay-card" data-open-relay="${escapeHtml(item.id)}">
      ${storyVignette(item.name)}
      <div class="relay-card-head">
        <h4 class="relay-card-title">${name}</h4>
        ${item.isPinned ? '<span class="relay-flag open">置顶</span>' : ''}
        ${item.isSubscribed ? '<span class="relay-flag">已追更</span>' : ''}
        <span class="meta relay-card-stats">${Number(item.continuationCount || 0)} 段 · ${formatWordNumber(item.totalWords || 0)} 字</span>
      </div>
      ${relayAuthorHtml(item.lastAuthorId, item.lastAuthorName, item.lastAuthorAward,
        item.lastAuthorPracticeTitle, item.lastUpdatedAt, '上一棒')}
      ${item.endingSnippet
        ? `<blockquote class="relay-quote">${escapeHtml(item.endingSnippet)}</blockquote>`
        : '<p class="relay-quote">还没有正文。</p>'}
      <div class="relay-card-actions">
        <button class="js-relay-go" type="button" data-project-id="${escapeHtml(item.id)}"
          aria-label="去接力《${name}》">去接力</button>
      </div>
    </article>
  `;
}

function recentRelayCardHtml(item) {
  const name = escapeHtml(item.projectName);
  const seq = Number(item.seq || 1);
  return `
    <article class="relay-card" data-recent-relay="${escapeHtml(item.id)}">
      ${storyVignette(item.projectName)}
      <div class="relay-card-head">
        <h4 class="relay-card-title">${name}</h4>
        ${item.isOpenForRelay ? '<span class="relay-flag open">空笔待续</span>' : ''}
        <span class="meta relay-card-stats">第 ${seq} 段 · ${formatWordNumber(item.wordCount || 0)} 字</span>
      </div>
      ${relayAuthorHtml(item.authorId, item.authorName, item.authorAward,
        item.authorPracticeTitle, item.createdAt, '作者')}
      ${item.excerpt ? `<blockquote class="relay-quote">${escapeHtml(item.excerpt)}</blockquote>` : ''}
      <div class="relay-card-actions">
        <button class="ghost js-relay-read" type="button"
          data-project-id="${escapeHtml(item.projectId)}" data-continuation-id="${escapeHtml(item.id)}"
          aria-label="读这一段《${name}》第 ${seq} 段">读这一段</button>
      </div>
    </article>
  `;
}

document.querySelectorAll('[data-community-jump]').forEach((button) => {
  button.onclick = () => {
    const heading = el(button.dataset.communityJump);
    heading.focus({ preventScroll: true });
    scrollToSection(heading.parentElement);
  };
});

function renderCommunityPlaza() {
  el('communityPlazaPanel').querySelectorAll('[data-community-jump]').forEach((button) => {
    button.hidden = !communityOpenRelays.length || !communityRecentRelays.length;
  });
  const openRoot = el('communityOpenRelays');
  if (openRoot) {
    openRoot.innerHTML = communityOpenRelays.length
      ? communityOpenRelays.map(openRelayCardHtml).join('')
      : '<div class="community-empty"><p>暂时没有可接笔的作品。</p></div>';
    bindCommunityActions(openRoot);
  }
  const recentRoot = el('communityRecentRelays');
  if (recentRoot) {
    recentRoot.innerHTML = communityRecentRelays.length
      ? communityRecentRelays.map(recentRelayCardHtml).join('')
      : '<p class="community-empty">还没有人发布新段落，去写第一段吧。</p>';
    bindCommunityActions(recentRoot);
  }
}

async function loadCommunityPlaza() {
  const requestId = ++communityPlazaRequestId;
  const data = await api('/community/plaza');
  if (requestId !== communityPlazaRequestId) return;
  communityOpenRelays = Array.isArray(data.openRelayProjects) ? data.openRelayProjects : [];
  communityRecentRelays = Array.isArray(data.recentRelays) ? data.recentRelays : [];
  renderCommunityPlaza();
  communityLoaded.add('plaza');
}

// ---------- 追更动态 ----------

function communitySubscriptionCardHtml(item) {
  const name = escapeHtml(item.projectName);
  const id = escapeHtml(item.projectId);
  return `
    <article class="relay-card subscription-row">
      ${storyVignette(item.projectName)}
      <div class="relay-card-head">
        <h4 class="relay-card-title">
          <button class="js-community-project" type="button" data-project-id="${id}"
            aria-label="查看《${name}》详情">${name}</button>
        </h4>
        <span class="relay-flag">${item.status === 'completed' ? '已完结' : '连载中'}</span>
        <span class="meta relay-card-stats">${Number(item.continuationCount || 0)} 段 · ${Number(item.authorCount || 0)} 位作者 · ${Number(item.subscriberCount || 0)} 人追更</span>
      </div>
      ${relayAuthorHtml(item.creatorId, item.creatorName, null, null, item.updatedAt, '发起人')}
      <p class="relay-quote">${escapeHtml(item.latestPreview || '还没有正文预览。')}</p>
      <div class="relay-card-actions">
        <button type="button" class="js-subscription-read" data-project-id="${id}"
          aria-label="继续阅读《${name}》">继续阅读</button>
        <button type="button" class="js-community-unsubscribe" data-project-id="${id}"
          aria-label="取消追更《${name}》">取消追更</button>
      </div>
    </article>
  `;
}

// 阅读追更不换掉大厅原作品。仅在读者明确选择「回到作品详情」时才切换。
async function readSubscription(button) {
  if (button.parentElement.querySelector('[aria-busy]')) return;
  const id = button.dataset.projectId;
  const requestId = ++communityReaderRequestId;
  const viewId = communityViewId;
  const active = () => requestId === communityReaderRequestId && viewId === communityViewId &&
    button.isConnected && communityTab === 'activity';
  button.focus({ preventScroll: true });
  button.setAttribute('aria-busy', 'true');
  button.textContent = '读取中…';
  try {
    const { project } = await api('/projects/' + encodeURIComponent(id), { readGroup: 'community-reader' });
    if (!active()) return;
    if (project?.id !== id || !Array.isArray(project.continuations)) throw new Error('正文暂时无法打开，请重试');
    if (!project.continuations.length) throw new Error('这部作品暂时没有正文');
    openReader(id, project);
  } catch (error) {
    if (active()) toast(error.status === 404 ? '作品已不存在，请刷新追更列表' : userErrorMessage(error), true);
  } finally {
    button.textContent = '继续阅读';
    button.removeAttribute('aria-busy');
  }
}

function updateActivityJumps() {
  const both = el('communitySubscriptions').querySelector('article') && el('communityFeed').querySelector('article');
  el('communityActivityPanel').querySelectorAll('[data-community-jump]').forEach(button => button.hidden = !both);
}

// 详情和追更动态共用写入状态。只更新受影响的数字和标签，不重建正文或正在打开的对话框。
const subscriptionWrites = new Set();

function updateSubscriptionControl(id) {
  if (state.selectedProjectId !== id) return;
  const project = projectById(id);
  const button = el('projectDetail').querySelector('.js-project-subscription');
  if (!project || !button) return;
  const busy = subscriptionWrites.has(id);
  const on = Boolean(project.isSubscribed);
  button.classList.toggle('is-subscribed', on);
  button.setAttribute('aria-busy', String(busy));
  button.setAttribute('aria-disabled', String(busy));
  button.querySelector('.action-label').textContent = busy
    ? (on ? '取消中…' : '追更中…') : (on ? '取消追更' : '追更作品');
  el('projectDetail').querySelector('.subscriber-count').textContent = String(project.subscriberCount || 0);
}

async function writeSubscription(id, subscribe) {
  const viewer = state.user?.id;
  subscriptionWrites.add(id);
  updateSubscriptionControl(id);
  try {
    const result = await api('/projects/' + encodeURIComponent(id) + '/subscription', {
      method: subscribe ? 'POST' : 'DELETE',
    });
    if (viewer !== state.user?.id) return false;
    const update = { isSubscribed: Boolean(result.isSubscribed), subscriberCount: Number(result.subscriberCount || 0) };
    for (const project of [state.detail, state.projects.find(item => item.id === id)]) {
      if (project?.id === id) Object.assign(project, update);
    }
    if (loadingDetail?.projectId === id) loadingDetail.subscription = update;
    if (lobbyScope === 'subscribed') refreshLobby();
    communityLoaded.delete('plaza');
    return true;
  } finally {
    subscriptionWrites.delete(id);
    updateSubscriptionControl(id);
  }
}

async function toggleProjectSubscription(id) {
  const project = projectById(id);
  if (!project || subscriptionWrites.has(id)) return;
  const subscribe = !project.isSubscribed;
  try {
    if (!await writeSubscription(id, subscribe)) return;
    communityLoaded.delete('activity');
    if (communityTab === 'activity' && !communityDetailOrigin) {
      await loadCommunityActivity();
    }
    toast(subscribe ? '已追更，更新会进入动态和创作通知' : '已取消追更');
  } catch (error) {
    toast(userErrorMessage(error), true);
  }
}

async function unsubscribeProject(button) {
  const id = button.dataset.projectId;
  if (button.parentElement.querySelector('[aria-busy]') || subscriptionWrites.has(id)) return;
  button.focus({ preventScroll: true });
  button.setAttribute('aria-busy', 'true');
  button.textContent = '取消中…';
  try {
    if (!await writeSubscription(id, false)) return;
    if (!button.isConnected || communityTab !== 'activity') {
      communityLoaded.delete('activity');
      // 在请求完成前关闭又打开了动态，重新获取两组最新内容。
      if (communityTab === 'activity' && !communityDetailOrigin) {
        await loadCommunityActivity();
      }
      return;
    }
    const row = button.closest('article');
    const next = row.nextElementSibling || row.previousElementSibling;
    const restore = button === document.activeElement;
    communitySubscriptions = communitySubscriptions.filter(item => item.projectId !== id);
    row.remove();
    if (!communitySubscriptions.length) renderCommunitySubscriptions();
    if (restore) {
      const target = next?.querySelector('.js-subscription-read') || el('subscriptionsHeading');
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
    toast('已取消追更');
    // 取消已写入，后续动态刷新失败也不能再显示原来的取消按钮。
    loadActivityList('feed');
  } catch (error) {
    if (button.isConnected && communityTab === 'activity') toast(userErrorMessage(error), true);
  } finally {
    button.removeAttribute('aria-busy');
    button.textContent = '取消追更';
  }
}

function renderCommunitySubscriptions() {
  const root = el('communitySubscriptions');
  root.innerHTML = communitySubscriptions.length
    ? communitySubscriptions.map(communitySubscriptionCardHtml).join('')
    : '<p class="community-empty">还没有追更作品。打开感兴趣的小说，点「更多 → 追更作品」即可加入。</p>';
  bindCommunityActions(root);
  root.querySelectorAll('.js-subscription-read').forEach(button => button.onclick = () => readSubscription(button));
  root.querySelectorAll('.js-community-unsubscribe').forEach(button => button.onclick = () => unsubscribeProject(button));
}

async function loadActivityList(kind, retry = false) {
  const subscriptions = kind === 'subscriptions';
  const root = el(subscriptions ? 'communitySubscriptions' : 'communityFeed');
  const heading = el(subscriptions ? 'subscriptionsHeading' : 'activityHeading');
  const request = subscriptions ? ++communitySubscriptionsRequestId : ++communityFeedRequestId;
  const current = () => request === (subscriptions ? communitySubscriptionsRequestId : communityFeedRequestId);
  if (retry) heading.focus({ preventScroll: true });
  const label = subscriptions ? '追更作品' : '动态';
  root.innerHTML = `<p class="meta" role="status">正在读取${label}…</p>`;
  updateActivityJumps();
  try {
    const data = await api('/community/' + kind);
    if (!current()) return;
    if (subscriptions) {
      if (!Array.isArray(data.subscriptions)) throw new Error('没有读到追更列表');
      communitySubscriptions = data.subscriptions;
      renderCommunitySubscriptions();
    } else {
      if (!Array.isArray(data.activities)) throw new Error('没有读到创作动态');
      root.innerHTML = communityActivitiesHtml(data.activities);
      bindCommunityActions(root);
    }
    updateActivityJumps();
  } catch (error) {
    if (!current()) return;
    root.innerHTML = `<div class="activity-retry">
      <p class="meta" role="status">${escapeHtml(userErrorMessage(error))}</p>
      <button type="button" class="ghost">重试读取${label}</button>
    </div>`;
    root.querySelector('button').onclick = () => loadActivityList(kind, true);
  }
}

async function loadCommunityActivity() {
  const viewId = communityViewId;
  const pending = [loadActivityList('subscriptions'), loadActivityList('feed')];
  el('communityLoading').classList.add('hidden');
  el('communityActivityPanel').classList.remove('hidden');
  await Promise.all(pending);
  if (viewId === communityViewId) communityLoaded.add('activity');
}


// ---------- 我的作品：沿用大厅「我写过」的分页范围，不依赖个人资料和勋章 ----------

function myWorkRow(project) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'my-work-link js-community-project';
  row.dataset.projectId = project.id;
  const role = project.creatorId === state.user?.id ? '我发起' : '参与续写';
  const count = project.myCount == null ? '' : ` <span>· 我写 ${Number(project.myCount)} 段</span>`;
  const status = project.status === 'completed' ? '已完结' :
    project.currentWriterId === state.user?.id ? '我在写' : '连载中';
  row.innerHTML = `
    ${bookSpine(project.name)}
    <span class="work-info">
      <strong>${escapeHtml(project.name)}</strong>
      <span class="meta">${role} <span>· 共 ${Number(project.continuationCount || 0)} 段</span>${count}</span>
    </span>
    <span class="work-status">${status}</span>
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>`;
  row.onclick = () => openCommunityProject(project.id);
  return row;
}

async function readMyWorks(requestId, append) {
  const batch = 24;
  const size = append ? myWorkIds.size : 0;
  const target = size + batch;
  let replace = !append;
  let order = append ? myWorksOrder : '';
  let offset = size;
  const projects = [];
  while (offset < target) {
    const limit = Math.min(200, target - offset);
    const result = await api(`/projects?summary=1&scope=mine&trackOrder=1&offset=${offset}&limit=${limit}`);
    if (requestId !== myWorksRequestId) return null;
    if (!Array.isArray(result?.projects)) throw new Error('暂时无法读取我的作品');
    // 前面出现了插入、删除或调序。保留当前页面，读齐已展开范围后再整体切换。
    if (offset && order && result.order?.previous !== order) {
      if (replace) throw new Error('作品顺序又有更新，请再试一次');
      replace = true;
      offset = 0;
      order = '';
      continue;
    }
    order = result.order?.current || '';
    projects.push(...result.projects);
    offset += result.projects.length;
    if (!result.hasMore || offset >= target) return { projects, replace, order, hasMore: result.hasMore };
    if (!result.projects.length) throw new Error('暂时无法读取下一页');
  }
}

async function loadMyWorks(append = false) {
  const root = el('communityMyProjects');
  const more = el('moreMyWorks');
  const status = el('myWorksStatus');
  if (append && (more.hidden || more.hasAttribute('aria-busy'))) return;
  const requestId = ++myWorksRequestId;
  status.textContent = '';
  more.setAttribute('aria-busy', 'true');
  more.textContent = '正在加载…';
  try {
    const result = await readMyWorks(requestId, append);
    if (!result || requestId !== myWorksRequestId) return;
    const oldIds = new Set(myWorkIds);
    const restored = append && result.replace;
    if (result.replace) myWorkIds.clear();
    const rows = document.createDocumentFragment();
    let first;
    for (const project of result.projects) {
      if (myWorkIds.has(project.id)) continue;
      myWorkIds.add(project.id);
      const row = myWorkRow(project);
      if (!first && !oldIds.has(project.id)) first = row;
      rows.append(row);
    }
    if (result.replace) root.replaceChildren(rows);
    else root.append(rows);
    myWorksOrder = result.order;
    if (restored) status.textContent = '作品有更新，已按最新顺序排列。';
    const count = myWorkIds.size;
    el('myWorksTitle').textContent = count
      ? `${result.hasMore ? '已显示' : '共'} ${count} 部作品` : '还没有作品';
    if (!count) status.textContent = '在作品大厅写开篇，或去接力广场续写。';
    if (append && document.activeElement === more) {
      const target = first || (result.hasMore ? null : root.lastElementChild);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
    more.hidden = !result.hasMore;
    more.textContent = '加载更多作品';
    communityLoaded.add('works');
  } catch (error) {
    if (requestId !== myWorksRequestId) return;
    if (!append) throw error;
    status.textContent = userErrorMessage(error);
    more.textContent = '重试加载更多';
  } finally {
    if (requestId === myWorksRequestId) more.removeAttribute('aria-busy');
  }
}

el('moreMyWorks').onclick = (event) => {
  event.currentTarget.focus({ preventScroll: true });
  loadMyWorks(true);
};

// ---------- 个人资料与勋章 ----------

function fillCommunityProfile() {
  const profile = communityProfile;
  const nameInput = el('communityDisplayName');
  const bioInput = el('communityBio');
  const bioHint = el('communityBioHint');
  if (nameInput) {
    nameInput.value = profile?.displayName === profile?.username
      ? ''
      : (profile?.displayName || '');
  }
  if (bioInput) bioInput.value = profile?.bio || '';
  if (bioHint) {
    // 历史签名可能超过 60 字：原样回显、不截断数据，仅提示可以自行精简。
    const length = String(profile?.bio || '').length;
    bioHint.hidden = length <= 60;
    bioHint.textContent = length > 60
      ? `当前签名为历史内容，共 ${length} 字；可自行精简后保存。`
      : '';
  }
  const archiveBox = el('communityProfileArchive');
  if (archiveBox) {
    const count = Number(profile?.archivedWorldbookCount || 0);
    if (profile?.isSelf && count > 0) {
      archiveBox.innerHTML = `<span class="meta">历史归档：你名下有 ${count} 本历史世界书（已转为只读封存）。</span><a class="legacy-archive-link" href="worldbook.html">查看与导出 →</a>`;
      archiveBox.classList.remove('hidden');
    } else {
      archiveBox.innerHTML = '';
      archiveBox.classList.add('hidden');
    }
  }
  if (profile && profile.inkBalance !== undefined && profile.inkBalance !== null) {
    state.inkBalance = Number(profile.inkBalance || 0);
  }
  renderCommunityMyPerks();
}

async function loadCommunityProfile() {
  const requestId = ++communityProfileRequestId;
  el('profileLoading').hidden = false;
  el('profileColumns').hidden = true;
  el('communityProfileArchive').classList.add('hidden');
  el('profileLoadStatus').textContent = '正在读取个人资料…';
  el('retryProfile').hidden = true;
  try {
    const data = await api('/community/profile?projects=0', { readGroup: 'community-profile' });
    if (requestId !== communityProfileRequestId) return;
    if (!data?.profile) throw new Error('资料暂时无法显示');
    communityProfile = data.profile;
    fillCommunityProfile();
    communityLoaded.add('profile');
    el('profileLoading').hidden = true;
    el('profileColumns').hidden = false;
    syncProfileSave();
  } catch (error) {
    if (requestId !== communityProfileRequestId) return;
    el('profileLoadStatus').textContent = userErrorMessage(error);
    el('retryProfile').hidden = false;
  }
}

// 笔名与勋章各自读取、重试。直接从进度条进来时不加载编辑表单，未保存的输入保留在原节点。
function showProfilePanel(awardsOnly) {
  el('profileOverview').hidden = awardsOnly;
  el('communityProfileArchive').hidden = awardsOnly;
  el('returnProfile').hidden = !awardsOnly;
  if (!awardsOnly && !communityLoaded.has('profile')) loadCommunityProfile();
  if (!communityLoaded.has('awards')) loadWritingAwards();
}

el('retryProfile').onclick = () => {
  el('communityTitle').focus({ preventScroll: true });
  loadCommunityProfile();
};
el('retryAwards').onclick = () => {
  el('awardsTitle').focus({ preventScroll: true });
  loadWritingAwards();
};
el('returnProfile').onclick = () => {
  el('communityTitle').focus({ preventScroll: true });
  showProfilePanel(false);
};

// 协作室（创作团队 / 招募 / 申请）仍依赖这个失效标记，必须保留。
function invalidateCommunityCollaboration() {
  communityCollaboration = null;
  communityLoaded.delete('collaboration');
  refreshCreatorWorkspaceSoon();
}

// ---------- 极简作者卡 ----------

function renderCommunityCreatorDetail() {
  const root = el('communityCreatorDetail');
  const data = communityDetail;
  if (!root || !data?.profile) return;
  const profile = data.profile;
  const projects = Array.isArray(data.projects) ? data.projects : [];
  const coWritten = Array.isArray(data.coWrittenProjects) ? data.coWrittenProjects : [];
  const awards = Array.isArray(profile.awards) ? profile.awards : [];
  root.innerHTML = `
    <div class="creator-detail-top">
      <button class="ghost" id="backToCommunityCreators" type="button">← 返回</button>
    </div>
    <article class="creator-card creator-card-minimal ${namecardStyleClass(profile.equippedNamecard)}">
      <div class="creator-card-head">
        <div class="creator-identity">
          <span class="creator-avatar" aria-hidden="true">${escapeHtml(creatorInitial(profile))}</span>
          <div>
            <div class="creator-name-row">
              <h3 class="creator-name">${escapeHtml(profile.displayName || profile.username)}</h3>
              ${profile.equippedAward ? awardPillHtml(profile.equippedAward) : ''}
              ${profile.equippedPracticeTitle ? practiceTitlePillHtml(profile.equippedPracticeTitle) : ''}
              ${profile.equippedNamecard && profile.equippedNamecard.title
                ? `<span class="namecard-tag">${escapeHtml(profile.equippedNamecard.title)}</span>`
                : ''}
            </div>
            ${profile.displayName && profile.username && profile.displayName !== profile.username
              ? `<p class="meta creator-handle">@${escapeHtml(profile.username)}</p>`
              : ''}
          </div>
        </div>
        ${profile.isSelf ? '' : `
          <button class="${profile.isFollowing ? 'ghost' : ''} js-community-follow" type="button"
            data-creator-id="${escapeHtml(profile.id)}"
            data-following="${profile.isFollowing ? '1' : '0'}">${profile.isFollowing ? '已关注' : '关注'}</button>
        `}
      </div>
      <p class="creator-bio">${escapeHtml(profile.bio || '这位作者还没有写签名。')}</p>
      ${creatorStatsHtml(profile)}
      <p class="creator-gift-stats meta">收到文房赞赏 ${Number(profile.receivedGiftsCount || 0)} 次 · 共 ${Number(profile.receivedGiftsInk || 0)} 墨滴</p>
      ${awards.length
        ? `<div class="community-awards-wall compact">${awards.map((award) => awardPillHtml(award)).join('')}</div>`
        : ''}
    </article>
    ${coWritten.length ? `
      <section class="creator-cowritten">
        <h3>同舟笔友 · 合写过 ${coWritten.length} 部作品</h3>
        <div class="community-detail-projects">
          ${coWritten.map((item) => `
            <button class="ghost community-project-link js-community-project" type="button" data-project-id="${escapeHtml(item.id)}">
              <span>《${escapeHtml(item.name)}》</span>
              <span class="meta">我 ${Number(item.myCount || 0)} 段 · TA ${Number(item.theirCount || 0)} 段</span>
            </button>
          `).join('')}
        </div>
      </section>
    ` : ''}
    <h3>TA 参与的作品</h3>
    <div class="community-detail-projects">
      ${projects.length
        ? projects.map((project) => `
            <button class="ghost community-project-link js-community-project" type="button" data-project-id="${escapeHtml(project.id)}">
              <span>《${escapeHtml(project.name)}》</span>
              <span class="meta">${project.status === 'completed' ? '已完结' : '连载中'} · ${Number(project.continuationCount || 0)} 段</span>
            </button>
          `).join('')
        : '<p class="community-empty">还没有参与任何作品。</p>'}
    </div>
    <h3>近期创作动态</h3>
    <div>${communityActivitiesHtml(data.activities, false)}</div>
  `;
  const back = el('backToCommunityCreators');
  if (back) back.onclick = closeCommunityCreatorDetail;
  bindCommunityActions(root);
}

// 同一作者可能在广场的不同作品和段落多次出现。关注后列表会重建，须按行重新找到入口。
function creatorSourceKey(button) {
  const row = button.closest('article');
  return row?.dataset.openRelay || row?.dataset.recentRelay || row?.dataset.activity ||
    row?.querySelector('[data-project-id]')?.dataset.projectId || '';
}

async function closeCommunityCreatorDetail() {
  const origin = communityDetailOrigin;
  closeCommunity();
  if (!origin?.button || origin.tab !== communityTab) return;
  const { list, button, key, offset } = origin;
  const tab = document.querySelector('#mainNav [aria-selected=true]');
  if (!communityLoaded.has(origin.tab)) {
    tab.focus({ preventScroll: true });
    await renderNovelSection(origin.tab);
    if (origin.tab !== communityTab || document.activeElement !== tab) return;
  }
  const target = button.isConnected ? button : [...list.querySelectorAll('.js-community-detail')].find(
    entry => entry.dataset.creatorId === button.dataset.creatorId && creatorSourceKey(entry) === key
  );
  if (!target) return;
  const pos = Math.min(Math.max(offset, tab.offsetHeight + 8), Math.max(0, innerHeight - target.offsetHeight));
  // 与打开名片时使用同一视口坐标，避免多层卡片边框和取整造成累计位移。
  window.scrollBy({ top: target.getBoundingClientRect().top - pos, behavior: 'instant' });
  target.focus({ preventScroll: true });
}

async function showCommunityCreator(creatorId, button = null) {
  if (!creatorId) return;
  window.WF_SITE_CONFIG?.cancelRead?.('community-reader');
  const body = el('communityModal').querySelector('.community-body');
  communityDetailOrigin = {
    tab: communityTab, button, list: button?.closest('[id]'),
    key: button ? creatorSourceKey(button) : '',
    offset: button?.getBoundingClientRect().top || 0,
  };
  button?.focus({ preventScroll: true });
  const requestId = ++communityDetailRequestId;
  const root = el('communityCreatorDetail');
  el('communityProfilePanel').classList.add('hidden');
  root.classList.remove('hidden');
  body.scrollTop = 0;
  root.innerHTML = '<p class="community-empty" role="status">正在读取创作者名片…</p>';
  el('communityTitle').textContent = '创作者名片';
  el('communityMeta').textContent = '作品、写作勋章与合写记录';
  showOverlay('communityModal', 'closeCommunity');
  try {
    const data = await api('/community/creators/' + encodeURIComponent(creatorId));
    if (requestId !== communityDetailRequestId) return;
    communityDetail = data;
    renderCommunityCreatorDetail();
  } catch (error) {
    if (requestId !== communityDetailRequestId) return;
    root.innerHTML = `<button id="backToCommunityCreators" type="button" class="ghost">← 返回</button>
      <p class="community-empty">${escapeHtml(userErrorMessage(error))}</p>`;
    root.querySelector('button').onclick = closeCommunityCreatorDetail;
  }
  if (document.activeElement === el('closeCommunity')) el('backToCommunityCreators')?.focus({ preventScroll: true });
}

async function toggleCommunityFollow(creatorId, isFollowing, button) {
  if (!creatorId) return;
  setButtonBusy(button, true, isFollowing ? '取消中...' : '关注中...');
  try {
    const data = await api('/community/creators/' + encodeURIComponent(creatorId) + '/follow', {
      method: isFollowing ? 'DELETE' : 'POST',
    });
    communityLoaded.delete('activity');
    communityLoaded.delete('plaza');
    toast(isFollowing ? '已取消关注' : '已关注，之后可在「追更动态」看到 TA 的创作');
    if (communityDetail?.profile?.id === creatorId) {
      communityDetail.profile = data.profile;
      renderCommunityCreatorDetail();
    }
  } catch (error) {
    setButtonBusy(button, false);
    toast(userErrorMessage(error), true);
  }
}

// ---------- 广场 → 作品详情 ----------

async function openCommunityProject(projectId) {
  if (!projectId) return;
  closeCommunity();
  if (!await selectProjectById(projectId)) return;
  scrollToSection(el('projectDetailPanel'));
}

// 打开作品详情后定位并短暂高亮目标段落。
// 绝不自动锁笔：只做定位与高亮，不触发任何领笔接口或「接力续写」按钮。
function focusRelayTarget(projectId, continuationId) {
  const card = document.querySelector(
    '#projectDetail .project[data-id="' + CSS.escape(String(projectId)) + '"]'
  );
  if (!card) return;
  const nodes = [];
  const project = projectById(projectId);
  if (project?.continuations?.length > LINES_PER_GROUP) {
    const lines = project.continuations;
    const target = continuationId ? lines.findIndex(line => line.id === continuationId) : lines.length - 1;
    if (target >= 0 && !card.querySelector(`[data-segment-index="${target}"]`)) {
      renderLineGroup(card.querySelector('.project-lines'), project, target);
    }
  }
  if (continuationId) {
    const marker = card.querySelector(
      '.js-comment-line[data-line-id="' + CSS.escape(String(continuationId)) + '"]'
    );
    const line = marker?.closest('.line');
    if (line) nodes.push(line);
  } else {
    const lines = card.querySelectorAll('.line');
    if (lines.length) nodes.push(lines[lines.length - 1]);
    const actions = card.querySelector('.project-reading-actions');
    if (actions) nodes.push(actions);
  }
  if (!nodes.length) return;
  const scrollTarget = nodes[0];
  setTimeout(() => {
    if (!scrollTarget.isConnected || !scrollTarget.getClientRects().length) return;
    scrollTarget.querySelector('.line-number')?.focus({ preventScroll: true });
    scrollToSection(scrollTarget);
    nodes.forEach((node) => node.classList.add('relay-focus'));
    setTimeout(() => {
      nodes.forEach((node) => node.classList.remove('relay-focus'));
    }, 2600);
  }, 240);
}

async function openRelayProject(projectId, continuationId) {
  if (!projectId) return;
  closeCommunity();
  if (!await selectProjectById(projectId)) return;
  focusRelayTarget(projectId, continuationId);
}

// ---------- 页内分区与独立的资料对话框 ----------
let communityViewId = 0;

async function renderNovelSection(tab, load = true, restoring = false) {
  window.WF_SITE_CONFIG?.cancelRead?.('community-reader');
  const viewId = ++communityViewId;
  const previous = communityTab;
  communityTab = tab;
  const status = el('communityLoading');
  const retry = el('communityRetry');
  retry.hidden = true;
  status.classList.add('hidden');
  if (tab === 'lobby') return;
  const button = document.querySelector(`[data-community-tab="${tab}"]`);
  const panel = el(button.getAttribute('aria-controls'));
  if (!restoring && previous === 'lobby') communityLoaded.delete(tab);
  const ready = communityLoaded.has(tab);
  document.querySelectorAll('[data-community-panel]').forEach(node => {
    node.classList.toggle('hidden', node !== panel || !ready);
  });
  if (!load || ready) return;
  retry.onclick = () => {
    button.focus({ preventScroll: true });
    renderNovelSection(tab);
  };
  status.textContent = '正在读取' + button.textContent.trim() + '…';
  status.classList.remove('hidden');
  try {
    await { plaza: loadCommunityPlaza, activity: loadCommunityActivity, works: loadMyWorks }[tab]();
    if (viewId !== communityViewId) return;
    status.classList.add('hidden');
    panel.classList.remove('hidden');
  } catch (error) {
    if (viewId !== communityViewId) return;
    status.textContent = userErrorMessage(error);
    retry.hidden = false;
  }
}

const novelTabs = window.createNovelTabs({
  render: renderNovelSection,
  project: () => state.selectedProjectId,
  restoreProject: id => {
    state.selectedProjectId = id;
    renderProjectBriefList();
    return loadProjectDetail(id);
  },
  beforeBack: () => {
    if (el('communityModal').open) closeCommunity();
    if (el('msgModal').open) closeMessageModal();
    if (el('readerMask').open) closeReader();
  },
});

function showLobbyForDetail() {
  if (communityTab !== 'lobby') novelTabs.go('lobby', { detail: true, focus: false });
}

function openCommunity(tab = 'plaza', load = true) {
  return novelTabs.go(normalizeCommunityTab(tab), { load });
}

function communityProfileEdited() {
  if (!communityLoaded.has('profile') || !communityProfile) return false;
  const { displayName, username, bio } = communityProfile;
  return el('communityDisplayName').value !== (displayName === username ? '' : displayName || '') ||
    el('communityBio').value !== (bio || '');
}

// 直达勋章时，不覆盖同一页面中尚未保存的笔名和签名。
function openProfileSection(id) {
  const direct = id === 'communityProfileAwards';
  communityLoaded.delete('awards');
  el('communityCreatorDetail').classList.add('hidden');
  el('communityProfilePanel').classList.remove('hidden');
  el('communityTitle').textContent = '个人资料';
  const user = state.user;
  el('communityMeta').textContent = '';
  el('profileAccount').textContent = [user?.username, user?.emailBound && user.emailMasked].filter(Boolean).join(' · ') || '我的资料';
  showProfilePanel(direct);
  showOverlay('communityModal', direct ? 'awardsTitle' : 'communityTitle');
  el('communityProfilePanel').parentElement.scrollTop = 0;
}

function openCommunityCreator(creatorId) {
  showCommunityCreator(creatorId);
}

function closeCommunity() {
  if (!el('communityModal').open) return;
  if (!communityProfileEdited() && !savingProfile) communityLoaded.delete('profile');
  communityLoaded.delete('awards');
  awardsRequestId++;
  window.WF_SITE_CONFIG?.cancelRead?.('writing-awards');
  window.WF_SITE_CONFIG?.cancelRead?.('community-profile');
  communityDetailRequestId++;
  communityProfileRequestId++;
  communityDetail = null;
  communityDetailOrigin = null;
  el('communityCreatorDetail').classList.add('hidden');
  closeOverlay('communityModal');
}

let savingProfile = false;
function syncProfileSave(message = '') {
  const changed = communityProfileEdited();
  const button = el('saveCommunityProfile');
  button.setAttribute('aria-disabled', String(savingProfile || !changed));
  button.textContent = savingProfile ? '保存中…' : '保存资料';
  el('profileSaveStatus').textContent = message || (changed && !savingProfile ? '修改尚未保存' : '');
}

// ===== 项目协作室（聚焦创作团队） =====
const COLLABORATION_TABS = new Set(['team']);
let collaborationProjectId = null;
let collaborationTarget = '';
let collaborationData = null;
let collaborationTab = 'team';
let collaborationRequestId = 0;

function setCollaborationTab(tab) {
  collaborationTab = COLLABORATION_TABS.has(tab) ? tab : 'team';
  document.querySelectorAll('[data-collaboration-tab]').forEach((button) => {
    const active = button.dataset.collaborationTab === collaborationTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('[data-collaboration-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.collaborationPanel !== collaborationTab);
  });
}

function renderCollaborationTeam() {
  const root = el('collaborationTeam');
  const data = collaborationData;
  if (!data) return;
  // A response from a dismissed team must not replace a different team's open form.
  const refreshTeam = () => {
    if (collaborationData === data) return loadCollaboration(collaborationProjectId);
  };
  const recruitment = data.recruitment || {};
  const roles = Array.isArray(recruitment.roles) ? recruitment.roles : [];
  const team = Array.isArray(data.team) ? data.team : [];
  const requests = Array.isArray(data.requests) ? data.requests : [];
  const recruitmentHtml = data.canManageTeam
    ? `
      <div class="recruitment-form">
        <label class="recruitment-switch">
          <input id="collaborationRecruitmentOpen" type="checkbox" ${recruitment.isOpen ? 'checked' : ''} />
          开放团队招募
        </label>
        <label for="collaborationRecruitmentPitch">招募说明</label>
        <textarea id="collaborationRecruitmentPitch" maxlength="1200" placeholder="说明故事方向、合作方式和当前需要">${escapeHtml(recruitment.pitch || '')}</textarea>
        <label for="collaborationRecruitmentRoles">招募角色</label>
        <input id="collaborationRecruitmentRoles" maxlength="247" value="${escapeHtml(roles.join('，'))}" placeholder="用逗号分隔，最多 8 项" />
        <div class="collaboration-actions">
          <button id="saveCollaborationRecruitment" type="button">保存招募设置</button>
        </div>
      </div>
    `
    : `
      <p class="recruitment-pitch">${escapeHtml(
        recruitment.pitch || (recruitment.isOpen ? '项目正在招募创作伙伴。' : '项目暂未开放团队招募。')
      )}</p>
      ${roles.length
        ? `<div class="recruitment-roles">${roles.map((role) => `<span class="creator-specialty">${escapeHtml(role)}</span>`).join('')}</div>`
        : ''}
      ${data.canApply
        ? `
          <div class="application-form" style="margin-top:14px;">
            <label for="collaborationApplicationRole">希望承担的角色</label>
            <select id="collaborationApplicationRole">
              ${(roles.length ? roles : ['协作者']).map((role) => `<option value="${escapeHtml(role)}">${escapeHtml(role)}</option>`).join('')}
            </select>
            <label for="collaborationApplicationMessage">申请说明</label>
            <textarea id="collaborationApplicationMessage" maxlength="800" placeholder="介绍你能怎样参与这次创作"></textarea>
            <div class="collaboration-actions">
              <button id="submitCollaborationApplication" type="button">申请加入</button>
            </div>
          </div>
        `
        : data.pendingApplication
          ? '<p class="meta" style="margin-top:12px;">申请已提交，等待项目方处理。</p>'
          : ''}
    `;
  root.innerHTML = `
    <div class="collaboration-team-layout">
      <div>
        <section class="collaboration-section">
          <div class="collaboration-section-head">
            <h3>团队招募</h3>
            <span class="creator-status ${recruitment.isOpen ? 'open' : 'unavailable'}">${recruitment.isOpen ? '招募中' : '未开放'}</span>
          </div>
          ${recruitmentHtml}
        </section>
        <section class="collaboration-section">
          <div class="collaboration-section-head">
            <h3>团队成员</h3>
            <span class="meta">${team.length} / 20 人</span>
          </div>
          <div class="team-list">
            ${team.map((member) => `
              <div class="team-member">
                <div class="team-member-main">
                  <button class="creator-link js-team-creator" type="button" data-creator-id="${escapeHtml(member.userId)}">${escapeHtml(member.displayName)}</button>
                  <p class="meta">${escapeHtml(member.role)}${member.username && member.username !== member.displayName ? ` · @${escapeHtml(member.username)}` : ''}</p>
                </div>
                ${data.canManageTeam && !member.isOwner
                  ? `<button class="danger js-remove-team-member" type="button" data-user-id="${escapeHtml(member.userId)}">移除</button>`
                  : ''}
              </div>
            `).join('')}
          </div>
        </section>
      </div>
      <div>
        <section class="collaboration-section">
          <div class="collaboration-section-head">
            <h3>合作请求</h3>
            <span class="meta">${requests.length} 项</span>
          </div>
          ${requests.length
            ? `<div class="collaboration-request-list">${requests.map(collaborationRequestHtml).join('')}</div>`
            : '<p class="community-empty">这里还没有合作请求。</p>'}
        </section>
      </div>
    </div>
  `;

  root.querySelectorAll('.js-team-creator').forEach((button) => {
    button.onclick = () => {
      const creatorId = button.dataset.creatorId;
      closeCollaboration();
      openCommunityCreator(creatorId);
    };
  });
  root.querySelectorAll('.js-remove-team-member').forEach((button) => {
    button.onclick = async () => {
      const name = button.closest('.team-member').querySelector('.js-team-creator').textContent;
      const projectId = collaborationProjectId;
      if (!await confirmStoryAction(button, `将「${name}」移出团队？`, '公开接力与已有署名不会受影响。', '移出团队') ||
          projectId !== collaborationProjectId) return;
      setButtonBusy(button, true, '移除中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/team/' + encodeURIComponent(button.dataset.userId),
          { method: 'DELETE' }
        );
        invalidateCommunityCollaboration();
        toast('团队成员已移除');
        await refreshTeam();
      } catch (error) {
        setButtonBusy(button, false);
        toast(userErrorMessage(error), true);
      }
    };
  });
  bindCollaborationRequestActions(root, refreshTeam);

  const saveRecruitment = el('saveCollaborationRecruitment');
  if (saveRecruitment) {
    saveRecruitment.onclick = async () => {
      const parsedRoles = el('collaborationRecruitmentRoles').value
        .split(/[,，、]/)
        .map((role) => role.trim())
        .filter(Boolean);
      setButtonBusy(saveRecruitment, true, '保存中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) + '/collaboration/recruitment',
          {
            method: 'POST',
            body: {
              isOpen: el('collaborationRecruitmentOpen').checked,
              pitch: el('collaborationRecruitmentPitch').value.trim(),
              roles: parsedRoles,
            },
          }
        );
        invalidateCommunityCollaboration();
        toast('招募设置已保存');
        await refreshTeam();
      } catch (error) {
        setButtonBusy(saveRecruitment, false);
        toast(userErrorMessage(error), true);
      }
    };
  }

  const submitApplication = el('submitCollaborationApplication');
  if (submitApplication) {
    submitApplication.onclick = async () => {
      setButtonBusy(submitApplication, true, '提交中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) + '/collaboration/applications',
          {
            method: 'POST',
            body: {
              role: el('collaborationApplicationRole').value,
              message: el('collaborationApplicationMessage').value.trim(),
            },
          }
        );
        invalidateCommunityCollaboration();
        toast('加入申请已提交');
        await refreshTeam();
      } catch (error) {
        setButtonBusy(submitApplication, false);
        toast(userErrorMessage(error), true);
      }
    };
  }
}

function renderCollaboration() {
  const data = collaborationData;
  if (!data) return;
  el('collaborationLoading').classList.add('hidden');
  el('collaborationTitle').textContent = '《' + data.projectName + '》创作团队';
  el('collaborationMeta').textContent =
    (data.team?.length || 0) + ' 位团队成员 · ' +
    (data.recruitment?.isOpen ? '正在招募协作者' : '未开放招募');

  renderCollaborationTeam();
  setCollaborationTab('team');
  if (collaborationTarget) {
    const target = [...el('collaborationTeam').querySelectorAll('[data-team-request]')]
      .find(row => row.dataset.teamRequest === collaborationTarget);
    if (target) {
      target.classList.add('requested');
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
    } else {
      el('collaborationMeta').textContent = '这条合作请求已不可查看，以下为当前团队信息。';
    }
  }
}

async function loadCollaboration(projectId) {
  const requestId = ++collaborationRequestId;
  let data;
  try {
    const query = collaborationTarget ? '?requestId=' + encodeURIComponent(collaborationTarget) : '';
    data = await api('/projects/' + encodeURIComponent(projectId) + '/collaboration' + query);
    if (!data?.collaboration) throw new Error('团队信息暂时无法显示');
  } catch (error) {
    if (requestId !== collaborationRequestId || collaborationProjectId !== projectId) return;
    throw error;
  }
  if (requestId !== collaborationRequestId || collaborationProjectId !== projectId) return;
  collaborationData = data.collaboration;
  renderCollaboration();
}

function openCollaboration(projectId, targetId = '') {
  collaborationProjectId = projectId;
  collaborationTarget = targetId;
  collaborationData = null;
  collaborationTab = 'team';
  el('collaborationLoading').classList.remove('hidden');
  el('collaborationLoading').textContent = '正在读取团队信息...';
  el('collaborationTitle').textContent = '创作团队';
  el('collaborationMeta').textContent = '';
  el('collaborationTeam').replaceChildren();
  el('collaborationTeamPanel').classList.add('hidden');
  el('collaborationRetry').hidden = true;
  showOverlay('collaborationModal', 'closeCollaboration');
  loadCollaboration(projectId).catch((error) => {
    if (collaborationProjectId !== projectId) return;
    el('collaborationLoading').textContent = userErrorMessage(error);
    el('collaborationRetry').hidden = false;
  });
}

function closeCollaboration() {
  collaborationRequestId++;
  collaborationProjectId = null;
  collaborationTarget = '';
  collaborationData = null;
  closeOverlay('collaborationModal');
}

el('collaborationRetry').onclick = () => openCollaboration(collaborationProjectId, collaborationTarget);
document.querySelectorAll('[data-collaboration-tab]').forEach((button) => {
  button.onclick = () => setCollaborationTab(button.dataset.collaborationTab);
});
el('closeCollaboration').onclick = closeCollaboration;
el('collaborationModal').addEventListener('click', (event) => {
  if (event.target === el('collaborationModal')) closeCollaboration();
});

// ===== 沉浸阅读 =====
const READER_FONT_KEY = 'wf_reader_font';
const READER_AUTHOR_KEY = 'wf_reader_authors';
const READER_FONTS = [16, 18, 20, 22];
let readerProject = null;
let readerProgressFrame = 0;
let readerSaveTimer;
let readerParagraphs = [];
let readerAnchor = null;
let readerJump = null;
let readerPin = null;
let readerLead = null;
let readerCurrent = null;
let readerFromStart = false;
let readerWidth = 0;
let readerHeight = 0;
let readerFont = 1;
let showAuthors = false;
const readerShell = el('readerShell');
const readerToc = el('readerToc');
// A single marker lives in the margin, outside the searchable and selectable text.
const readerComma = document.createElement('span');
readerComma.className = 'cf-comma reader-comma';
readerComma.setAttribute('aria-hidden', 'true');
readerComma.hidden = true;
el('readerBody').before(readerComma);
el('readerBody').title = '点按段落，记住读到的位置';
readerShell.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
readerShell.setAttribute('aria-description', '点按正文记住位置，或按 Alt 和上下方向键按段落移动。');

function readerKey(p) {
  return 'wf_reader_position:' + state.user.id + ':' + p.id;
}

function lastReadKey() {
  return 'wf_reader_last:' + state.user.id;
}

function lastReadId() {
  try {
    const id = localStorage.getItem(lastReadKey());
    if (id && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && localStorage.getItem(readerKey({ id }))) return id;
  } catch { /* Storage is optional. */ }
  return null;
}

// Keep only a short, account-scoped index. Paragraph anchors remain in readerKey.
function rememberShelfBook(id, name) {
  if (!state.user) return;
  try {
    const key = 'wf_reader_shelf:' + state.user.id;
    const old = JSON.parse(localStorage.getItem(key) || '[]');
    const items = Array.isArray(old) ? old.filter(item => item?.id && item.id !== id) : [];
    if (name) items.unshift({ id, name });
    localStorage.setItem(key, JSON.stringify(items.slice(0, 12)));
  } catch { /* Reading does not depend on browser storage. */ }
}

function clearRecentRead(id) {
  rememberShelfBook(id);
  const recent = el('recentRead');
  if (recent.dataset.project === id) {
    recent.hidden = true;
    delete recent.dataset.project;
    el('resumeTitle').textContent = '';
  }
  try {
    if (localStorage.getItem(lastReadKey()) === id) localStorage.removeItem(lastReadKey());
  } catch { /* Storage is optional. */ }
}

function renderRecentRead(p) {
  if (p.hiddenFromLobby || lastReadId() !== p.id) return;
  const mark = savedPosition(p);
  if (!mark) return clearRecentRead(p.id);
  const recent = el('recentRead');
  el('resumeTitle').textContent = p.name;
  const latest = mark.endId && mark.endId === p.continuations.at(-1).id;
  el('resumeLabel').textContent = latest
    ? `${p.status === 'completed' ? '已读完' : '已读至最新'} · 第 ${p.continuations.length} 段`
    : (mark.unread ? '有新续写 · ' : '') + '继续阅读 · ' + readerSegment(p, mark);
  recent.dataset.project = p.id;
  recent.hidden = false;
}

el('clearRecentRead').onclick = () => {
  clearRecentRead(el('recentRead').dataset.project);
  projectSearch.focus({ preventScroll: true });
};
el('resumeRead').onclick = async event => {
  const id = el('recentRead').dataset.project;
  if (!id || id !== lastReadId()) return clearRecentRead(id);
  if (state.selectedProjectId === id && state.detail?.id === id && !loadingDetail) return openReader(id);
  const button = event.currentTarget;
  button.disabled = true;
  try {
    if (await selectProjectById(id)) openReader(id);
  } finally {
    button.disabled = false;
  }
};

function savedPosition(p) {
  try {
    const mark = JSON.parse(localStorage.getItem(readerKey(p)));
    if (mark && Number.isInteger(mark.paragraph) && mark.paragraph >= 0 &&
        Number.isFinite(mark.offset) && mark.offset >= 0 && mark.offset <= 1 &&
        p.continuations?.some(line => line.id === mark.id)) {
      // Reading to the end is distinct from pausing partway through the last screen.
      const end = mark.endId ? p.continuations.findIndex(line => line.id === mark.endId) : -1;
      if (end >= 0 && end + 1 < p.continuations.length) {
        return { id: p.continuations[end + 1].id, paragraph: 0, offset: 0, unread: true };
      }
      return mark;
    }
  } catch { /* Reading remains available with blocked or corrupt storage. */ }
  return null;
}

function readerSegment(p, mark) {
  const atEnd = mark.endId && mark.endId === p.continuations.at(-1).id;
  const index = atEnd ? p.continuations.length - 1 : p.continuations.findIndex(line => line.id === mark.id);
  return `第 ${index + 1} 段`;
}

function readerActionLabel(p) {
  const mark = savedPosition(p);
  return mark ? `继续阅读<small>${readerSegment(p, mark)}</small>` : '沉浸阅读';
}

function applyReaderFont() {
  el('readerBody').style.fontSize = READER_FONTS[readerFont] + 'px';
  el('readerFontDown').disabled = readerFont === 0;
  el('readerFontUp').disabled = readerFont === READER_FONTS.length - 1;
}

function storyText(p) {
  return [
    p.name,
    '',
    ...(p.continuations || []).map((line, i) => `第 ${i + 1} 段 · ${segmentCredit(line)}\n${String(line.content || '').trim()}`),
    '',
    `—— 来自 WanderingFiction · ${projectStats(p).authors} 位作者接力创作 ——`,
  ].join('\n\n');
}

function syncReaderAuthors() {
  el('readerAuthorToggle').classList.toggle('on', showAuthors);
  el('readerAuthorToggle').setAttribute('aria-pressed', String(showAuthors));
  if (!showAuthors) {
    el('readerBody').querySelectorAll('.reader-author-mark').forEach(node => node.remove());
    return;
  }
  // 署名只插在每段末尾，保留正文、原文选区和查找高亮。
  for (const node of readerParagraphs) {
    const segment = node.dataset.segment;
    const next = node.nextElementSibling;
    if (next?.dataset.segment === segment || next?.classList.contains('reader-author-mark')) continue;
    const credit = document.createElement('span');
    credit.className = 'reader-author-mark';
    credit.textContent = segmentCredit(readerProject.continuations[segment]);
    node.after(credit);
  }
}

function renderReaderBody() {
  const p = readerProject;
  const html = p.continuations.map((line, index) =>
    String(line.content || '').split(/\n+/).map(t => t.trim()).filter(Boolean)
      .map((t, n) => `<p data-segment="${index}" data-paragraph="${n}">${escapeHtml(t)}</p>`).join('')
  ).join('');
  el('readerBody').innerHTML = html || '<p>（这个故事还没有内容）</p>';
  readerParagraphs = el('readerBody').querySelectorAll('p[data-segment]');
  syncReaderAuthors();
  el('readerEnd').textContent = p.status === 'completed' ? '全文完' : '未完待续';
}

// An anchor may sit in the title or in a paragraph gap, including an optional author credit.
// Measure that space separately so rotation and font changes can reflow it.
function readerLeadHeight(node, top, edge) {
  let previous = node.previousElementSibling;
  while (previous && !previous.matches('p[data-segment]')) previous = previous.previousElementSibling;
  const start = previous ? previous.getBoundingClientRect().bottom : edge - readerShell.scrollTop;
  return Math.max(0, top - start);
}

// Anchor to a published continuation and its paragraph, never the height of the whole story.
// A binary search keeps long manuscripts cheap to track. Use the scroll viewport as the origin.
function readerPosition() {
  if (!readerParagraphs.length) return null;
  // Keep an explicit choice on a shared screen until the reader actually scrolls.
  if (readerPin && Math.abs(readerPin.top - readerShell.scrollTop) <= 1) return readerPin.mark;
  readerPin = null;
  readerLead = readerParagraphs[0];
  // A short opening can be fully visible without a single scroll event.
  if (readerShell.clientHeight && readerShell.scrollHeight === readerShell.clientHeight) {
    const lines = readerProject.continuations;
    const id = lines.at(-1).id;
    return { id, segment: lines.length - 1, paragraph: 0, offset: 0, endId: id };
  }
  if (readerShell.scrollTop <= 1) return null;
  const edge = readerShell.getBoundingClientRect().top + 12;
  let low = 0, high = readerParagraphs.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (readerParagraphs[mid].getBoundingClientRect().bottom < edge) low = mid + 1;
    else high = mid;
  }
  const node = readerParagraphs[Math.min(low, readerParagraphs.length - 1)];
  readerLead = node;
  const rect = node.getBoundingClientRect();
  const atEnd = readerShell.scrollHeight - readerShell.clientHeight - readerShell.scrollTop <= 1;
  const lead = rect.top > edge ? readerLeadHeight(node, rect.top, edge) : 0;
  return {
    id: readerProject.continuations[node.dataset.segment].id,
    segment: Number(node.dataset.segment),
    paragraph: Number(node.dataset.paragraph),
    offset: Math.max(0, Math.min(1, (edge - rect.top) / rect.height)),
    ...(lead > 0 ? { before: Math.min(1, (rect.top - edge) / lead) } : {}),
    endId: atEnd ? readerProject.continuations.at(-1).id : null,
  };
}

function pinReaderParagraph(node) {
  const segment = Number(node.dataset.segment);
  const mark = {
    id: readerProject.continuations[segment].id, segment,
    paragraph: Number(node.dataset.paragraph), offset: 0, pinned: true,
  };
  readerPin = { node, mark, top: readerShell.scrollTop };
}

function chooseReaderParagraph(node) {
  readerFromStart = false;
  readerJump = null;
  pinReaderParagraph(node);
  updateReaderProgress();
  saveReaderPosition();
}

el('readerBody').addEventListener('click', event => {
  const node = event.target.closest('p[data-segment]');
  if (!readerProject || !node || window.getSelection()?.isCollapsed === false) return;
  chooseReaderParagraph(node);
});

readerShell.addEventListener('keydown', event => {
  if (!readerCurrent || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  event.preventDefault();
  const dir = event.key === 'ArrowUp' ? 'previousElementSibling' : 'nextElementSibling';
  let node = readerCurrent[dir];
  while (node && !node.matches('p[data-segment]')) node = node[dir];
  if (!node) return;
  node.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  chooseReaderParagraph(node);
});

function placeReaderComma(node) {
  if (!node) return;
  const box = node.getBoundingClientRect();
  const view = readerShell.getBoundingClientRect();
  const paperTop = readerComma.parentElement.getBoundingClientRect().top;
  // On a very long paragraph the marker stays in view, alongside the first visible line.
  const top = Math.max(box.top, Math.min(view.top + 12, box.bottom - 24));
  const changed = readerCurrent !== node;
  readerComma.classList.toggle('is-moving', changed && !!readerCurrent);
  readerComma.style.transform = `translateY(${top - paperTop + READER_FONTS[readerFont] * 0.63}px)`;
  if (changed) {
    readerCurrent?.removeAttribute('aria-current');
    readerCurrent = node;
    readerCurrent.setAttribute('aria-current', 'location');
    readerComma.hidden = false;
  }
}

function scrollToBookmark(mark) {
  const lines = readerProject.continuations;
  const index = mark ? lines.findIndex(line => line.id === mark.id) : -1;
  if (index < 0) {
    readerShell.scrollTop = 0;
  } else if (mark.endId && mark.endId === lines.at(-1).id) {
    readerShell.scrollTop = readerShell.scrollHeight;
  } else {
    const nodes = el('readerBody').querySelectorAll(`p[data-segment="${index}"]`);
    const node = nodes[Math.min(mark.paragraph, nodes.length - 1)];
    if (node) {
      const rect = node.getBoundingClientRect();
      const edge = readerShell.getBoundingClientRect().top + 12;
      const before = mark.offset === 0 && Number.isFinite(mark.before) && mark.before > 0 && mark.before <= 1
        ? readerLeadHeight(node, rect.top, edge) * mark.before : 0;
      readerShell.scrollTop += rect.top - edge + rect.height * mark.offset - before;
      if (mark.pinned === true) pinReaderParagraph(node);
    } else readerShell.scrollTop = 0;
  }
}

// 仍在目录所选位置时，按命中的字句或段首重排。读者滚动离开后只跟随普通书签。
function restorePosition(mark, jump = null) {
  readerPin = null;
  const highlight = jump?.hit?.match !== undefined && el('readerBody').querySelector('mark');
  if (highlight) {
    const top = highlight.getBoundingClientRect().top;
    const lead = Math.min(top - highlight.parentElement.getBoundingClientRect().top, readerShell.clientHeight * 0.2);
    readerShell.scrollTop += top - lead - readerShell.getBoundingClientRect().top - 12;
  } else {
    const line = jump && readerProject.continuations[jump.index];
    scrollToBookmark(line ? { id: line.id, paragraph: 0, offset: 0 } : mark);
  }
  readerJump = jump && {
    ...jump, top: readerShell.scrollTop,
    node: highlight?.parentElement || el('readerBody').querySelector(`p[data-segment="${jump.index}"]`),
  };
  updateReaderProgress();
}

function saveReaderPosition() {
  clearTimeout(readerSaveTimer);
  if (!readerProject) return;
  const mark = readerPosition();
  try {
    const key = readerKey(readerProject);
    if (mark && (!readerFromStart || readerShell.scrollTop > 1)) {
      localStorage.setItem(key, JSON.stringify(mark));
      localStorage.setItem(lastReadKey(), readerProject.id);
      rememberShelfBook(readerProject.id, readerProject.name);
    } else {
      localStorage.removeItem(key);
      clearRecentRead(readerProject.id);
    }
  } catch { /* Storage is optional. */ }
}

function readerLocationText(current, total, percent) {
  return total ? `第 ${current} / ${total} 段 · ${percent}%` : '';
}

function updateReaderProgress() {
  if (!readerProject) return;
  const max = readerShell.scrollHeight - readerShell.clientHeight;
  const ratio = max > 0 ? Math.max(0, Math.min(1, readerShell.scrollTop / max)) : 1;
  el('readerProgress').style.width = (ratio * 100).toFixed(1) + '%';
  const mark = readerPosition();
  const lines = readerProject.continuations;
  readerAnchor = mark;
  readerWidth = readerShell.clientWidth;
  readerHeight = readerShell.clientHeight;
  // Several short segments can fit on one screen or share the same bottom scroll
  // position. Respect an explicit directory choice until the reader scrolls away.
  if (readerJump && Math.abs(readerJump.top - readerShell.scrollTop) > 1) readerJump = null;
  const atEnd = mark?.endId && !readerFromStart;
  const node = atEnd ? readerParagraphs[readerParagraphs.length - 1] : readerLead;
  placeReaderComma(readerJump?.node || readerPin?.node || node);
  const index = readerJump?.index ?? (readerFromStart ? 0 : atEnd ? lines.length - 1 : mark?.segment ?? 0);
  const current = index + 1;
  const location = readerLocationText(current, lines.length, Math.round(ratio * 100));
  if (el('readerLocation').textContent !== location) el('readerLocation').textContent = location;
  return current - 1;
}

function openReader(pid, p = projectById(pid)) {
  if (!p?.continuations) return;
  readerProject = p;
  readerFromStart = false;
  if (communityTab === 'lobby') updateProjectUrl(pid);
  const st = projectStats(p);
  el('readerTitle').textContent = p.name;
  el('readerBookTitle').textContent = p.name;
  el('readerMeta').textContent = `${st.segs} 段 · 约 ${st.chars} 字 · ${st.authors} 位作者 · ${p.status === 'completed' ? '已完结' : '连载中'}${p.continuations[0]?.ai ? ' · AI 辅助开篇' : ''}`;
  // 版权保护：复制与导出仅管理员可用
  const canExport = state.user && state.user.role === 'admin';
  el('readerCopy').style.display = canExport ? '' : 'none';
  el('readerExport').style.display = canExport ? '' : 'none';
  el('readerTocButton').disabled = !st.segs;
  el('readerDetail').hidden = !st.segs;
  el('readerLocation').dataset.longest = readerLocationText(st.segs, st.segs, 100);
  try {
    const n = Number(localStorage.getItem(READER_FONT_KEY) ?? 1);
    readerFont = READER_FONTS[n] ? n : 1;
    showAuthors = localStorage.getItem(READER_AUTHOR_KEY) === '1';
  } catch { /* Keep in-memory preferences. */ }
  applyReaderFont();
  renderReaderBody();
  el('readerMask').showModal();
  restorePosition(savedPosition(p));
}

function closeReader() {
  saveReaderPosition();
  if (readerProject) renderRecentRead(readerProject);
  if (readerProgressFrame) cancelAnimationFrame(readerProgressFrame);
  readerProgressFrame = 0;
  const button = el('projectDetail').querySelector('.js-reader');
  if (button && state.selectedProjectId === readerProject?.id) button.querySelector('.action-label').innerHTML = readerActionLabel(readerProject);
  readerProject = null;
  readerParagraphs = [];
  readerAnchor = null;
  readerJump = null;
  readerPin = readerCurrent = readerLead = null;
  readerComma.hidden = true;
  readerToc.close();
  el('readerMask').close();
  el('readerBody').replaceChildren();
  readerMatches = null;
  readerSearch.value = '';
  tocList.replaceChildren();
}

function changeReaderStyle(step) {
  syncReaderViewport();
  if (step) {
    readerFont = Math.max(0, Math.min(READER_FONTS.length - 1, readerFont + step));
    applyReaderFont();
  } else {
    showAuthors = !showAuthors;
    syncReaderAuthors();
  }
  restorePosition(readerAnchor, readerJump);
  try {
    if (step) localStorage.setItem(READER_FONT_KEY, String(readerFont));
    else localStorage.setItem(READER_AUTHOR_KEY, showAuthors ? '1' : '0');
  } catch { /* Keep in-memory preferences. */ }
}

const readerSearch = el('readerSearch');
const tocList = el('readerTocList');
let readerMatches = null;

function tocEntry(line, index, current = -1) {
  const preview = String(line.content || '').trim().slice(0, 90).replace(/\s+/g, ' ');
  return `<button type="button" data-jump="${index}" ${index === current ? 'aria-current="location"' : ''}>
    <strong>第 ${index + 1} 段</strong><span>${escapeHtml(preview)}</span>
  </button>`;
}

// Iterate over the displayed paragraphs, including text beyond the short directory excerpt.
// Keep only the requested page of matches. Offsets address text nodes, not HTML markup.
function* findInReader(query) {
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  for (let i = 0; i < readerParagraphs.length; i++) {
    const node = readerParagraphs[i];
    const text = node.textContent;
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      const before = Array.from(text.slice(Math.max(0, start - 16), start)).slice(-7).join('');
      const after = Array.from(text.slice(end, end + 96)).slice(0, 46).join('');
      const segment = Number(node.dataset.segment);
      yield `<button type="button" data-jump="${segment}" data-match="${i}" data-start="${start}" data-end="${end}">
        <strong>第 ${segment + 1} 段</strong>
        <span>${start > before.length ? '…' : ''}${escapeHtml(before)}<mark>${escapeHtml(match[0])}</mark>${escapeHtml(after)}${end + after.length < text.length ? '…' : ''}</span>
      </button>`;
    }
  }
}

function appendReaderMatches(more = false) {
  const previous = tocList.childElementCount;
  const rows = [];
  while (rows.length < 40 && !readerMatches.next.done) {
    rows.push(readerMatches.next.value);
    readerMatches.next = readerMatches.iterator.next();
  }
  tocList.insertAdjacentHTML('beforeend', rows.join(''));
  const count = tocList.childElementCount;
  el('readerFindMore').hidden = readerMatches.next.done;
  el('readerFindStatus').textContent = !count ? '未找到匹配的正文' :
    readerMatches.next.done ? `找到 ${count} 处` : `已显示 ${count} 处`;
  if (more) tocList.children[previous]?.focus();
}

function showReaderContents() {
  if (!readerProject || !readerToc.open) return;
  const query = readerSearch.value.trim();
  const lines = readerProject.continuations;
  const status = el('readerFindStatus');
  readerMatches = null;
  readerToc.querySelector('.reader-toc-jumps').hidden = Boolean(query);
  status.parentElement.hidden = !query;
  status.textContent = '';
  el('readerFindMore').hidden = true;
  el('readerFindClear').hidden = !readerSearch.value;
  tocList.scrollTop = 0;
  if (!query) {
    const current = updateReaderProgress();
    tocList.innerHTML = lines.map((line, index) => tocEntry(line, index, current)).join('');
    tocList.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
    return;
  }
  const number = /^(?:第\s*)?([0-9０-９]+)\s*段?$/.exec(query);
  const index = number ? Number(number[1].normalize('NFKC')) - 1 : -1;
  if (number && (lines[index] || /第|段/.test(query))) {
    status.textContent = lines[index] ? `跳至第 ${index + 1} 段 · 共 ${lines.length} 段` : `本书共 ${lines.length} 段，请核对段号`;
    tocList.innerHTML = lines[index] ? tocEntry(lines[index], index) : '';
    return;
  }
  tocList.replaceChildren();
  const iterator = findInReader(query);
  readerMatches = { iterator, next: iterator.next() };
  appendReaderMatches();
}

el('readerTocButton').onclick = () => {
  readerToc.classList.toggle('many-segments', readerProject.continuations.length > 5);
  readerToc.showModal();
  // Keep later pages available when returning to a search in the same book.
  if (readerSearch.value.trim() && tocList.childElementCount) {
    tocList.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  } else showReaderContents();
};

function jumpInReader(index, hit) {
  readerFromStart = index < 0;
  readerToc.close();
  const old = el('readerBody').querySelector('mark');
  if (old) {
    const parent = old.parentElement;
    old.replaceWith(old.textContent);
    parent.normalize();
  }
  const match = hit?.match;
  if (match !== undefined) {
    const node = readerParagraphs[Number(match)];
    const range = document.createRange();
    range.setStart(node.firstChild, Number(hit.start));
    range.setEnd(node.firstChild, Number(hit.end));
    const mark = document.createElement('mark');
    range.surroundContents(mark);
  }
  restorePosition(null, index < 0 ? null : { index, hit });
  readerShell.focus({ preventScroll: true });
  saveReaderPosition();
}

// Only the explicit detail action leaves reading for a particular discussion.
// The normal close path never moves the underlying page or loads comments.
el('readerDetail').onclick = () => {
  const project = readerProject;
  const fromSubscriptions = communityTab === 'activity';
  if (!project || (!fromSubscriptions && state.selectedProjectId !== project.id)) return;
  const index = updateReaderProgress();
  const line = project.continuations[index];
  if (!line || (!fromSubscriptions && projectById(project.id) !== project)) {
    toast('作品已更新，请重新打开阅读');
    return;
  }
  const position = readerAnchor;
  const jump = readerJump;
  const content = line.content;
  closeReader();
  if (el('communityModal').open) closeCommunity();
  showLobbyForDetail();
  if (fromSubscriptions) {
    ++state.projectDetailRequest;
    window.WF_SITE_CONFIG?.cancelRead?.('story');
    state.selectedProjectId = project.id;
    state.focusWriteAfterRender = null;
    displayProjectDetail(project);
  }
  const container = el('projectDetail').querySelector('.project-lines');
  if (!container) return;
  updateProjectUrl(project.id);
  const selector = `.js-comment-line[data-line-id="${CSS.escape(line.id)}"]`;
  if (!container.querySelector(selector)) renderLineGroup(container, project, index);
  const target = container.querySelector(selector);
  if (!target) return;
  container.querySelector('.reader-return')?.remove();
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'ghost reader-return';
  back.textContent = `← 返回阅读 · 第 ${index + 1} 段`;
  back.onclick = () => {
    if (projectById(project.id) !== project || state.selectedProjectId !== project.id) return;
    openReader(project.id);
    if (jump && line.content === content) jumpInReader(jump.index, jump.hit);
    else restorePosition(position);
  };
  target.closest('.line-menu').prepend(back);
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center', behavior: 'instant' });
};

readerSearch.addEventListener('input', event => {
  if (!event.isComposing) showReaderContents();
});
readerSearch.addEventListener('compositionend', showReaderContents);
readerSearch.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229 || !readerSearch.value.trim()) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    tocList.querySelector('[data-jump]')?.click();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    el('readerFindClear').click();
  }
});
el('readerFindClear').onclick = () => {
  readerSearch.value = '';
  showReaderContents();
  readerSearch.focus();
};
el('readerFindMore').onclick = () => appendReaderMatches(true);
tocList.onclick = event => {
  const target = event.target.closest('[data-jump]');
  if (!target) return;
  tocList.querySelector('[aria-current]')?.removeAttribute('aria-current');
  target.setAttribute('aria-current', 'location');
  jumpInReader(Number(target.dataset.jump), { ...target.dataset });
};
el('readerStart').onclick = () => jumpInReader(-1);
el('readerLatest').onclick = () => jumpInReader(readerProject.continuations.length - 1);
el('readerFontUp').onclick = () => changeReaderStyle(1);
el('readerFontDown').onclick = () => changeReaderStyle(-1);
el('readerAuthorToggle').onclick = () => changeReaderStyle(0);
el('readerClose').onclick = closeReader;
el('readerMask').addEventListener('cancel', (event) => {
  event.preventDefault();
  closeReader();
});
// WebKit 在视口变高时会先把 scrollTop 限制在新的末尾，再触发 resize。
// 两个事件都先核对阅读区尺寸，以免将这次调整误判成读者滚离了命中段。
function syncReaderViewport() {
  if (!readerProject) return;
  if (readerShell.clientWidth !== readerWidth || ((readerJump || readerPin) && readerShell.clientHeight !== readerHeight)) {
    restorePosition(readerAnchor, readerJump);
  } else {
    updateReaderProgress();
  }
}

readerShell.addEventListener('scroll', () => {
  if (!readerProject) return;
  if (readerShell.scrollTop > 1) readerFromStart = false;
  if (!readerProgressFrame) readerProgressFrame = requestAnimationFrame(() => {
    readerProgressFrame = 0;
    syncReaderViewport();
  });
  clearTimeout(readerSaveTimer);
  readerSaveTimer = setTimeout(saveReaderPosition, 350);
}, { passive: true });
window.addEventListener('pagehide', saveReaderPosition);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveReaderPosition();
});
window.addEventListener('resize', syncReaderViewport);
for (const [id, close] of [['communityModal', closeCommunity], ['collaborationModal', closeCollaboration], ['msgModal', closeMessageModal]]) {
  el(id).addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
}
el('readerCopy').onclick = async () => {
  if (!readerProject) return;
  try {
    await navigator.clipboard.writeText(storyText(readerProject));
    toast('全文已复制到剪贴板');
  } catch {
    toast('复制失败，请手动选择文本', true);
  }
};
function downloadPlainText(name, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name + '.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
el('readerExport').onclick = () => {
  if (!readerProject) return;
  downloadPlainText(readerProject.name, storyText(readerProject));
  toast('已导出 TXT');
};

// ===== 墨滴权益联动：置顶 / 文房赠礼 =====
const BOOST_FALLBACK_TIERS = [
  { key: 'boost_24h', title: '限时置顶 · 24 小时', costInk: 80, hours: 24 },
  { key: 'boost_72h', title: '限时置顶 · 72 小时', costInk: 200, hours: 72 },
];

function rememberInkBalance(value) {
  const balance = Number(value);
  if (!Number.isFinite(balance)) return;
  state.inkBalance = Math.max(0, Math.trunc(balance));
  if (communityProfile && communityProfile.isSelf) {
    communityProfile.inkBalance = state.inkBalance;
    if (el('communityProfilePerks')) renderCommunityMyPerks();
  }
}

function renderCommunityMyPerks() {
  const profile = communityProfile;
  const section = el('communityProfilePerks');
  if (!section || !profile) return;
  const cardClass = namecardStyleClass(profile.equippedNamecard);
  section.className = ['community-profile-card', 'community-my-perks', cardClass].filter(Boolean).join(' ');
  const namecard = profile.equippedNamecard;
  const namecardHtml = namecard && namecard.title
    ? `<span class="namecard-tag">${escapeHtml(namecard.title)}</span>`
    : '';
  const titleHtml = practiceTitlePillHtml(profile.equippedPracticeTitle);
  const giftsCount = Number(profile.receivedGiftsCount || 0);
  const giftsInk = Number(profile.receivedGiftsInk || 0);
  const inkBalance = profile.inkBalance !== undefined && profile.inkBalance !== null
    ? Number(profile.inkBalance || 0)
    : state.inkBalance;
  section.innerHTML = `
    <h3>我的墨滴名片</h3>
    <div class="my-perks-badges">
      ${titleHtml || namecardHtml ? titleHtml + namecardHtml : '可在墨滴商城挑选练笔称号和名片装扮'}
    </div>
    <div class="my-perks-stats">
      <span class="my-perk-stat">收到赞赏<strong>${formatWordNumber(giftsCount)} 次</strong></span>
      <span class="my-perk-stat">赞赏墨滴<strong>${formatWordNumber(giftsInk)}</strong></span>
      <span class="my-perk-stat">墨滴余额<strong>${inkBalance == null ? '—' : formatWordNumber(inkBalance)}</strong></span>
    </div>
    <div class="my-perks-actions">
      <a class="practice-link" href="practice.html#write">去练笔工坊</a>
      <a class="practice-link" href="practice.html#store">墨滴商城</a>
    </div>
  `;
}

// Only static markup enters these templates; all user text is set via textContent or escapeHtml.
function ensureStaticDialog(id, template) {
  let dialog = el(id);
  if (dialog) return dialog;
  const holder = document.createElement('div');
  holder.innerHTML = template.trim();
  dialog = holder.firstElementChild;
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && dialog.open) dialog.close();
  });
  document.body.appendChild(dialog);
  return dialog;
}

let boostDialogState = { projectId: '', tiers: BOOST_FALLBACK_TIERS, selected: '', request: 0, busy: false };

function ensureBoostDialog() {
  let dialog = el('boostDialog');
  if (dialog) return dialog;
  dialog = ensureStaticDialog('boostDialog', `
    <dialog id="boostDialog" class="modal-mask" aria-labelledby="boostDialogTitle">
      <div class="modal boost-modal">
        <div class="collaboration-head">
          <div>
            <h2 id="boostDialogTitle">墨滴置顶</h2>
            <p class="meta" id="boostDialogMeta">为连载中的作品开启限时置顶</p>
          </div>
          <button type="button" class="ghost" id="closeBoostDialog">关闭</button>
        </div>
        <div class="collaboration-body">
          <p class="boost-balance" id="boostBalance">正在读取墨滴余额…</p>
          <div class="boost-tier-grid" id="boostTierGrid" role="group" aria-label="选择置顶时长"></div>
          <p class="boost-dialog-status" id="boostDialogStatus" role="status"></p>
          <div class="row boost-dialog-actions">
            <button type="button" class="ghost" id="cancelBoostBtn">取消</button>
            <button type="button" id="confirmBoostBtn" disabled>确认置顶</button>
          </div>
        </div>
      </div>
      <div class="toast" role="status"></div>
    </dialog>
  `);
  el('closeBoostDialog').onclick = () => dialog.close();
  el('cancelBoostBtn').onclick = () => dialog.close();
  el('confirmBoostBtn').onclick = submitBoost;
  return dialog;
}

function renderBoostTiers() {
  const grid = el('boostTierGrid');
  if (!grid) return;
  grid.innerHTML = boostDialogState.tiers.map((tier) => `
    <button type="button" class="boost-tier" data-boost-tier="${escapeHtml(tier.key)}" aria-pressed="${tier.key === boostDialogState.selected}">
      <span class="option-title">${escapeHtml(tier.title)}</span>
      <span class="option-meta">消耗 ${Number(tier.costInk || 0)} 墨滴 · 置顶 ${Number(tier.hours || 0)} 小时</span>
    </button>
  `).join('');
  grid.querySelectorAll('[data-boost-tier]').forEach((button) => {
    button.onclick = () => {
      boostDialogState.selected = button.dataset.boostTier;
      grid.querySelectorAll('[data-boost-tier]').forEach((item) => {
        item.setAttribute('aria-pressed', String(item === button));
      });
      const confirm = el('confirmBoostBtn');
      if (confirm) confirm.disabled = boostDialogState.busy || !boostDialogState.selected;
    };
  });
  const confirm = el('confirmBoostBtn');
  if (confirm) confirm.disabled = boostDialogState.busy || !boostDialogState.selected;
}

async function openBoostDialog(pid) {
  const dialog = ensureBoostDialog();
  const project = projectById(pid);
  const request = ++boostDialogState.request;
  boostDialogState.projectId = pid;
  boostDialogState.tiers = BOOST_FALLBACK_TIERS;
  boostDialogState.selected = BOOST_FALLBACK_TIERS[0].key;
  boostDialogState.busy = false;
  el('boostDialogMeta').textContent = project?.name ? `《${project.name}》 · 选择置顶时长` : '选择置顶时长';
  el('boostBalance').textContent = '正在读取墨滴余额…';
  el('boostDialogStatus').textContent = '';
  el('boostDialogStatus').classList.remove('err');
  setButtonBusy(el('confirmBoostBtn'), false);
  el('confirmBoostBtn').disabled = true;
  renderBoostTiers();
  if (!dialog.open) dialog.showModal();
  try {
    const data = await api('/ink/store?projectId=' + encodeURIComponent(pid));
    if (request !== boostDialogState.request || !dialog.open || boostDialogState.projectId !== pid) return;
    const tiers = Array.isArray(data?.catalog?.boosts) && data.catalog.boosts.length
      ? data.catalog.boosts
      : BOOST_FALLBACK_TIERS;
    boostDialogState.tiers = tiers;
    if (!tiers.some((tier) => tier.key === boostDialogState.selected)) {
      boostDialogState.selected = tiers[0]?.key || '';
    }
    const balance = Number(data?.account?.balance || 0);
    rememberInkBalance(balance);
    el('boostBalance').textContent = `当前墨滴余额：${balance} 墨滴`;
    renderBoostTiers();
  } catch (error) {
    if (request !== boostDialogState.request || !dialog.open || boostDialogState.projectId !== pid) return;
    el('boostBalance').textContent = '墨滴余额暂时无法读取，提交时仍会校验';
    el('boostDialogStatus').textContent = userErrorMessage(error);
    el('boostDialogStatus').classList.add('err');
    renderBoostTiers();
  }
}

async function submitBoost() {
  const dialog = el('boostDialog');
  if (!dialog?.open || boostDialogState.busy || !boostDialogState.projectId || !boostDialogState.selected) return;
  const confirmBtn = el('confirmBoostBtn');
  const status = el('boostDialogStatus');
  const pid = boostDialogState.projectId;
  boostDialogState.busy = true;
  status.textContent = '正在置顶…';
  status.classList.remove('err');
  setButtonBusy(confirmBtn, true, '置顶中…');
  try {
    const result = await api('/projects/' + encodeURIComponent(pid) + '/boost', {
      method: 'POST',
      body: { tierKey: boostDialogState.selected },
    });
    if (result?.inkBalance !== undefined) rememberInkBalance(result.inkBalance);
    toast('已开启限时置顶');
    if (dialog.open) dialog.close();
    communityLoaded.delete('plaza');
    await refreshProjects();
    if (state.user?.role === 'admin') refreshAdminData().catch(() => {});
  } catch (error) {
    const message = userErrorMessage(error);
    if (dialog.open) {
      status.textContent = message;
      status.classList.add('err');
    }
    toast(message, true);
  } finally {
    boostDialogState.busy = false;
    if (confirmBtn.isConnected) {
      setButtonBusy(confirmBtn, false);
      confirmBtn.disabled = !boostDialogState.selected;
    }
  }
}

let gifts;
let giftOpenRequest = 0;

async function getGifts() {
  if (!window.WF_GIFTS) await window.WF_SITE_CONFIG.loadScript('./site-gifts.js?v=1');
  gifts ||= window.WF_GIFTS.createGifts({
    el, state, api: (...args) => api(...args), projectById, ensureStaticDialog, newRequestId,
    giftSummaryHtml, rememberInkBalance, invalidatePlaza: () => communityLoaded.delete('plaza'),
    escapeHtml, fmtTime, toast, userErrorMessage,
  });
  return gifts;
}

async function openGiftPanel(button) {
  const id = ++giftOpenRequest;
  const owner = state.user?.id;
  const project = state.selectedProjectId;
  const { lineId, lineSeq } = button.dataset;
  const current = () => id === giftOpenRequest && owner && state.user?.id === owner &&
    state.selectedProjectId === project && button.isConnected && button.getClientRects().length &&
    !document.querySelector('dialog[open]');
  if (!gifts) button.setAttribute('aria-busy', 'true');
  try {
    const service = gifts || await getGifts();
    if (!current()) return;
    if (button.classList.contains('js-gift-summary')) await service.openGiftHistory(lineId, lineSeq);
    else await service.openGiftSend(lineId, lineSeq);
  } catch {
    if (current()) toast('赠礼暂时无法打开，请再试一次。', true);
  } finally {
    button.removeAttribute('aria-busy');
  }
}

// ===== 开篇创作 =====
const LEGACY_OPENING_DRAFT_KEY = 'wf_opening_draft';
let pendingOpeningDraft = null;
let unconfirmedOpening = null;
let openingCloudTimer = null;
let openingCloudPromise = null;
let openingRestoreController = null;
let openingAccountReadFailed = false;
let openingDraftSubmitted = false;
let openingLoadToken = 0;
let openingBaseVersion;
let openingConflict = null;
let lastOpeningField = '';
const openingEditors = { manual: ['newProjectName', 'openingText'], ai: ['aiRequirement', 'aiProjectName', 'aiOpeningText'] };

// The caret belongs to this device and this exact revision. Never send it to the draft API.
function readOpeningCursor() {
  const field = el(lastOpeningField);
  if (!field || !openingEditors[el('openingMode').value]?.includes(field.id)) return null;
  return {
    field: field.id, start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection,
    top: field.scrollTop, width: field.clientWidth, page: el('composerShell').scrollTop,
  };
}

function rememberOpeningCursor() {
  if (!el('composerMask').open || !state.user || el('openingFields').disabled || openingConflict || openingDraftSubmitted) return;
  const current = currentOpeningDraft();
  if (!current.cursor) return;
  if (pendingOpeningDraft && sameOpening(current, pendingOpeningDraft)) pendingOpeningDraft.cursor = current.cursor;
  const saved = readOpeningDraft(false);
  if (saved && sameOpening(current, saved)) writeOpeningRecord({ ...saved, cursor: current.cursor });
}

function openingCountRefresh() {
  const n = countEffectiveChars(el('openingText').value);
  const node = el('openingCount');
  node.textContent = n + ' / 12000 字';
  node.classList.toggle('warn', n > 10000 && n <= 12000);
  node.classList.toggle('over', n > 12000);
}

function openingDraftKey() {
  return LEGACY_OPENING_DRAFT_KEY + '_' + (state.user?.id || 'guest');
}

function openingDraftEpoch(draft) {
  const direct = Number(draft?.updatedAtEpochMs || 0);
  if (direct > 0) return direct;
  const parsed = Date.parse(String(draft?.updatedAt || '').replace(' ', 'T') + '+08:00');
  return Number.isFinite(parsed) ? parsed : 0;
}

function currentOpeningDraft() {
  const openingMode = el('openingMode').value;
  const manualTitle = el('newProjectName').value;
  const manualContent = el('openingText').value;
  const aiTitle = el('aiProjectName').value;
  const aiContent = el('aiOpeningText').value;
  const aiRequirement = el('aiRequirement').value;
  return {
    openingMode,
    title: openingMode === 'ai' ? aiTitle : manualTitle,
    content: openingMode === 'ai' ? aiContent : manualContent,
    aiRequirement,
    manualTitle,
    manualContent,
    aiTitle,
    aiContent,
    cursor: readOpeningCursor(),
    updatedAtEpochMs: Date.now(),
  };
}

function openingDraftHasContent(draft) {
  return Boolean(
    draft?.manualTitle || draft?.manualContent || draft?.aiTitle ||
    draft?.aiContent || draft?.title || draft?.content || draft?.aiRequirement
  );
}

// A shared device can contain unscoped drafts from before account keys were introduced.
// Leave unidentifiable originals untouched. Never attach them to whoever signs in next.
function migrateOwnedDraft(legacyKey, scopedKey, owner) {
  const raw = localStorage.getItem(legacyKey);
  if (!raw || !owner) return null;
  try {
    if (JSON.parse(raw)?.ownerId !== owner) return null;
  } catch { return null; }
  try {
    localStorage.setItem(scopedKey, raw);
    localStorage.removeItem(legacyKey);
  } catch { /* The original stays available if the device is full. */ }
  return raw;
}

function readOpeningDraft(migrateLegacy = true) {
  try {
    let raw = localStorage.getItem(openingDraftKey());
    if (!raw && migrateLegacy) raw = migrateOwnedDraft(LEGACY_OPENING_DRAFT_KEY, openingDraftKey(), state.user?.id);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (Object.prototype.hasOwnProperty.call(parsed, 'name')) {
      return {
        openingMode: 'manual',
        title: String(parsed.name || ''),
        content: String(parsed.opening || ''),
        manualTitle: String(parsed.name || ''),
        manualContent: String(parsed.opening || ''),
        aiTitle: '',
        aiContent: '',
        aiRequirement: '',
        updatedAtEpochMs: 0,
      };
    }
    return parsed;
  } catch {
    return null;
  }
}

function applyOpeningDraft(draft) {
  if (!draft) return;
  const mode = draft.openingMode === 'ai' ? 'ai' : 'manual';
  lastOpeningField = '';
  el('openingMode').value = mode;
  if (Object.prototype.hasOwnProperty.call(draft, 'manualTitle')) {
    el('newProjectName').value = draft.manualTitle || '';
    el('openingText').value = draft.manualContent || '';
    el('aiProjectName').value = draft.aiTitle || '';
    el('aiOpeningText').value = draft.aiContent || '';
  } else if (mode === 'ai') {
    el('aiProjectName').value = draft.title || '';
    el('aiOpeningText').value = draft.content || '';
  } else {
    el('newProjectName').value = draft.title || '';
    el('openingText').value = draft.content || '';
  }
  el('aiRequirement').value = draft.aiRequirement || '';
  syncCreateMode();
  openingCountRefresh();
}

function setOpeningDraftTip(text) {
  el('openingDraftTip').textContent = text;
}

function writeOpeningRecord(draft) {
  try {
    if (draft) localStorage.setItem(openingDraftKey(), JSON.stringify(draft));
    else localStorage.removeItem(openingDraftKey());
    return true;
  } catch { return false; }
}

function sameOpening(local, cloud) {
  if (!cloud) return !local.title && !local.content && !local.aiRequirement;
  return ['openingMode', 'title', 'content', 'aiRequirement'].every(key => (local[key] || '') === (cloud[key] || ''));
}

// 发布接口只比较去掉首尾空白的书名和正文。草稿同步仍要逐字比较，包括创作要求。
function openingRetryId(draft) {
  if (!unconfirmedOpening || unconfirmedOpening.ownerId !== state.user?.id) return;
  const { title, content, publishId } = unconfirmedOpening;
  if (draft.title.trim() === title && draft.content.trim() === content) return publishId;
}

function rememberOpeningRetry(draft) {
  unconfirmedOpening = state.user && draft?.publishId ? {
    ownerId: state.user.id, publishId: draft.publishId,
    title: String(draft.title || '').trim(), content: String(draft.content || '').trim(),
  } : null;
}

function showUnconfirmedOpening(stored) {
  if (!openingAccountReadFailed) el('retryOpeningDraft').hidden = true;
  setOpeningDraftTip(stored ? '创建未确认，原稿已保留，可重试' : '创建未确认，请保留此页并重试');
}

function retainOpeningSubmission(record) {
  const existing = readOpeningDraft(false);
  const preserveOtherEdit = existing?.needsSync && !sameOpening(existing, record) &&
    (!pendingOpeningDraft || !sameOpening(existing, pendingOpeningDraft));
  pendingOpeningDraft = record;
  return !preserveOtherEdit && writeOpeningRecord(record);
}

function focusOpeningFields(cursor) {
  el('openingFields').disabled = false;
  const mode = el('openingMode').value;
  if (cursor && openingEditors[mode].includes(cursor.field)) {
    const field = el(cursor.field);
    const { start, end, direction, top, width, page } = cursor;
    if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start && end <= field.value.length) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(start, end, direction || 'none');
      if (width === field.clientWidth && Number.isFinite(top) && Number.isFinite(page)) {
        field.scrollTop = top;
        el('composerShell').scrollTop = page;
      } else field.scrollIntoView({ block: 'nearest' });
      return;
    }
  }
  const ai = mode === 'ai';
  const title = el(ai ? 'aiProjectName' : 'newProjectName');
  (title.value ? el(ai ? 'aiOpeningText' : 'openingText') : title).focus({ preventScroll: true });
}

function showOpeningConflict(local, snapshot) {
  clearTimeout(openingCloudTimer);
  openingConflict = { local, snapshot };
  pendingOpeningDraft = local;
  el('retryOpeningDraft').hidden = true;
  el('openingFields').disabled = true;
  el('openingFields').hidden = true;
  el('openingConflict').hidden = false;
  const describe = draft => [draft.title || '未命名开篇', draft.content,
    draft.aiRequirement && '创作要求：' + draft.aiRequirement].filter(Boolean).join('\n\n');
  const cloud = snapshot.draft;
  el('openingLocalPreview').textContent = openingDraftHasContent(local) ? describe(local) : '本机已清空。';
  el('openingCloudPreview').textContent = cloud ? describe(cloud) : '账号上已没有这份草稿，可能已在其他设备发布或清除。';
  el('conflictHeading').textContent = cloud ? '有两份不同的开篇' : '账号草稿已清除';
  el('useOpeningCloud').textContent = cloud ? '用账号稿替换本机稿' : '清除本机稿';
  el('keepOpeningLocal').textContent = openingDraftHasContent(local) ? '用本机稿同步到账号' : '清除账号稿';
  setOpeningDraftTip('等待选择版本');
  el('composerShell').scrollTop = 0;
  if (el('composerMask').open) el('conflictHeading').focus({ preventScroll: true });
}

function resetOpeningConflict() {
  openingConflict = null;
  el('openingConflict').hidden = true;
  el('openingFields').hidden = false;
  el('openingLocalPreview').textContent = el('openingCloudPreview').textContent = '';
}

function receiveCloudOpening(snapshot) {
  pendingOpeningDraft = null;
  // Only the active mode is shared across devices. Preserve the other editor locally.
  if (snapshot.draft) applyOpeningDraft(snapshot.draft);
  else applyOpeningDraft({ manualTitle: '' });
  const record = { ...currentOpeningDraft(), needsSync: false, baseVersion: snapshot.version,
    updatedAtEpochMs: openingDraftEpoch(snapshot.draft) };
  writeOpeningRecord(openingDraftHasContent(record) ? record : null);
  setOpeningDraftTip(snapshot.draft ? '已恢复账号草稿' : '草稿会自动保存');
}

function resolveOpeningConflict(keepLocal) {
  if (!openingConflict) return;
  const { local, snapshot } = openingConflict;
  unconfirmedOpening = null;
  openingBaseVersion = snapshot.version;
  resetOpeningConflict();
  if (keepLocal) {
    applyOpeningDraft(local);
    scheduleOpeningDraft();
    syncOpeningDraft();
  } else {
    receiveCloudOpening(snapshot);
  }
  focusOpeningFields(keepLocal ? local.cursor : null);
}
function scheduleOpeningDraft() {
  if (openingConflict) return;
  clearTimeout(openingCloudTimer);
  const draft = { ...currentOpeningDraft(), baseVersion: openingBaseVersion, needsSync: true };
  const publishId = openingRetryId(draft);
  if (unconfirmedOpening) syncCreateButton(publishId);
  if (publishId) {
    // 切换开篇方式、输入法重复提交或撤销改动后，原样重试仍属于同一次发布。
    const stored = retainOpeningSubmission({ ...draft, publishId });
    showUnconfirmedOpening(stored);
    return;
  }
  pendingOpeningDraft = draft;
  const stored = writeOpeningRecord(pendingOpeningDraft);
  setOpeningDraftTip(openingAccountReadFailed
    ? stored ? '仅存本机，请用此浏览器继续开篇' : '未保存，请保留此页并复制正文'
    : stored ? '已保存在本机' : '本机存储不可用，等待账号同步');
  openingCloudTimer = setTimeout(syncOpeningDraft, 1200);
}

function syncOpeningDraft() {
  clearTimeout(openingCloudTimer);
  // Until a missing publish receipt is resolved, never upload the submitted
  // text as a new draft. A further edit creates a normal pending draft.
  if (pendingOpeningDraft?.publishId) return;
  if (openingConflict || openingCloudPromise || !pendingOpeningDraft || openingDraftSubmitted || openingAccountReadFailed || !state.user) return openingCloudPromise;
  const ownerId = state.user.id;
  openingCloudPromise = (async () => {
    while (pendingOpeningDraft && !pendingOpeningDraft.publishId && !openingDraftSubmitted && state.user?.id === ownerId) {
      const draft = pendingOpeningDraft;
      pendingOpeningDraft = null;
      setOpeningDraftTip('正在同步…');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const { openingMode, title, content, aiRequirement } = draft;
        const data = await api('/writing-drafts/opening', {
          method: 'POST', body: { openingMode, title, content, aiRequirement, ifVersion: openingBaseVersion },
          signal: controller.signal,
        });
        if (state.user?.id !== ownerId) return;
        openingBaseVersion = data.version;
        if (pendingOpeningDraft) {
          pendingOpeningDraft.baseVersion = data.version;
          const stored = readOpeningDraft(false);
          if (!stored || openingDraftEpoch(stored) <= openingDraftEpoch(pendingOpeningDraft)) writeOpeningRecord(pendingOpeningDraft);
          continue;
        }
        if (openingDraftSubmitted) return;
        const saved = readOpeningDraft();
        if (!saved || openingDraftEpoch(saved) <= openingDraftEpoch(draft)) {
          if (saved?.cursor && sameOpening(saved, draft)) draft.cursor = saved.cursor;
          draft.needsSync = false;
          draft.baseVersion = data.version;
          draft.updatedAtEpochMs = data.draft?.updatedAtEpochMs || draft.updatedAtEpochMs;
          writeOpeningRecord(openingDraftHasContent(draft) ? draft : null);
        }
        setOpeningDraftTip(data.draft ? '已同步到账号' : '账号草稿已清除');
        el('retryOpeningDraft').hidden = true;
      } catch (error) {
        if (state.user?.id !== ownerId || pendingOpeningDraft?.publishId) return;
        if (!pendingOpeningDraft) pendingOpeningDraft = draft;
        if (error.snapshot) {
          // A previous response can have been lost even though the write succeeded.
          if (sameOpening(pendingOpeningDraft, error.snapshot.draft)) {
            openingBaseVersion = error.snapshot.version;
            const saved = pendingOpeningDraft;
            pendingOpeningDraft = null;
            writeOpeningRecord(openingDraftHasContent(saved) ? {
              ...saved, baseVersion: openingBaseVersion, needsSync: false,
            } : null);
            setOpeningDraftTip('已同步到账号');
            el('retryOpeningDraft').hidden = true;
          } else showOpeningConflict(pendingOpeningDraft, error.snapshot);
          return;
        }
        const saved = readOpeningDraft(false);
        const retained = openingDraftEpoch(saved) > openingDraftEpoch(pendingOpeningDraft) || writeOpeningRecord(pendingOpeningDraft);
        setOpeningDraftTip(retained ? '仅存本机，请用此浏览器继续开篇' : '未保存，请保留此页并复制正文');
        el('retryOpeningDraft').textContent = '重试同步';
        el('retryOpeningDraft').hidden = false;
        return;
      } finally {
        clearTimeout(timeout);
      }
    }
  })().finally(() => { openingCloudPromise = null; });
  return openingCloudPromise;
}

function openComposer() {
  const dialog = el('composerMask');
  if (dialog.open || !state.user) return;
  for (const field of dialog.querySelectorAll('.create-panel:not(:has(.write-comma))')) {
    const comma = document.createElement('span');
    comma.className = 'cf-comma write-comma';
    comma.setAttribute('aria-hidden', 'true');
    field.prepend(comma);
  }
  openingDraftSubmitted = false;
  dialog.showModal();
  el('composerShell').scrollTop = 0;
  restoreOpeningDraft();
}

function fetchOpeningDraft(publishId, signal) {
  const query = publishId ? '?requestId=' + encodeURIComponent(publishId) : '';
  return api('/writing-drafts/opening' + query, { signal });
}

async function restoreOpeningDraft() {
  const token = ++openingLoadToken;
  el('openingFields').disabled = true;
  el('retryOpeningDraft').textContent = '重试读取';
  el('retryOpeningDraft').hidden = true;
  setOpeningDraftTip('正在恢复草稿…');
  // 刚关闭的编辑器可能还在同步最后一次修改。
  if (openingCloudPromise) await openingCloudPromise;
  if (token !== openingLoadToken) return;
  resetOpeningConflict();
  const localDraft = pendingOpeningDraft || readOpeningDraft();
  rememberOpeningRetry(localDraft);
  openingBaseVersion = localDraft?.baseVersion;
  applyOpeningDraft({ manualTitle: '' });
  if (localDraft) applyOpeningDraft(localDraft);
  const controller = new AbortController();
  openingRestoreController = controller;
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const snapshot = await fetchOpeningDraft(localDraft?.publishId, controller.signal);
    if (token !== openingLoadToken) return;
    openingAccountReadFailed = false;
    openingBaseVersion = snapshot.version;
    const cloudDraft = snapshot.draft;
    const changedElsewhere = localDraft && (localDraft.baseVersion === undefined
      ? Boolean(cloudDraft) : localDraft.baseVersion !== snapshot.version);
    // Never resolve divergent, unsent edits by comparing the two devices' clocks.
    if (localDraft?.publishId && snapshot.publishedProjectId) {
      showCreatedOpening({ projectId: snapshot.publishedProjectId }, localDraft.publishId);
      return;
    } else if (localDraft?.publishId && (!changedElsewhere || sameOpening(localDraft, cloudDraft))) {
      pendingOpeningDraft = localDraft;
      setOpeningDraftTip('上次创建未确认，可再次提交');
    } else if (localDraft && sameOpening(localDraft, cloudDraft)) {
      pendingOpeningDraft = null;
      if (localDraft.needsSync !== false || changedElsewhere) {
        writeOpeningRecord(openingDraftHasContent(localDraft)
          ? { ...localDraft, needsSync: false, baseVersion: snapshot.version } : null);
      }
      setOpeningDraftTip('已恢复本机草稿');
    } else if (localDraft && localDraft.needsSync !== false) {
      if (changedElsewhere) showOpeningConflict(localDraft, snapshot);
      else {
        pendingOpeningDraft = localDraft;
        syncOpeningDraft();
      }
    } else if (cloudDraft) {
      receiveCloudOpening(snapshot);
    } else if (localDraft && openingDraftHasContent(localDraft)) {
      showOpeningConflict(localDraft, snapshot);
    } else {
      setOpeningDraftTip('草稿会自动保存');
    }
  } catch {
    if (token !== openingLoadToken) return;
    openingAccountReadFailed = true;
    el('retryOpeningDraft').hidden = false;
    setOpeningDraftTip(localDraft ? '已恢复本机草稿，账号暂未连接' : '账号未连接，可先在本机写');
  } finally {
    clearTimeout(timeout);
    if (openingRestoreController === controller) openingRestoreController = null;
    if (token === openingLoadToken && !openingConflict) {
      focusOpeningFields(localDraft && sameOpening(localDraft, currentOpeningDraft()) ? localDraft.cursor : null);
    }
  }
}

function closeComposer() {
  rememberOpeningCursor();
  ++openingLoadToken;
  openingRestoreController?.abort();
  el('composerMask').close();
  if (!openingDraftSubmitted) {
    renderCreatorWorkspace();
    Promise.resolve(syncOpeningDraft()).then(refreshCreatorWorkspace);
  }
}

function setButtonBusy(button, busy, text) {
  if (!button) return;
  const label = button.querySelector('.action-label') || button;
  if (!button.dataset.idleText) button.dataset.idleText = label.textContent;
  button.disabled = busy;
  label.textContent = busy ? text : button.dataset.idleText;
}

function syncCreateButton(retryId) {
  const text = el('openingMode').value === 'ai' ? '以 AI 辅助开篇发布到站内' : '发布到站内';
  const button = el('createProject');
  const label = retryId ? '重试创建' : text;
  if (button.textContent !== label) button.textContent = label;
}

function syncCreateMode() {
  const mode = el('openingMode').value;
  el('manualCreatePanel').classList.toggle('hidden', mode !== 'manual');
  el('aiCreatePanel').classList.toggle('hidden', mode !== 'ai');
  syncCreateButton(openingRetryId(currentOpeningDraft()));
}

async function generateProjectDraft() {
  const requirement = el('aiRequirement').value.trim();
  if (!requirement) throw new Error('请先填写 AI 创作要求');

  const token = openingLoadToken;
  const btn = el('generateDraft');
  setButtonBusy(btn, true, '生成中...');
  try {
    const draft = await api('/ai/project-draft', {
      method: 'POST',
      body: { requirement },
    });
    if (token !== openingLoadToken) return;
    el('aiProjectName').value = draft.title || '';
    el('aiOpeningText').value = draft.opening || '';
    if (!openingDraftSubmitted) scheduleOpeningDraft();
    toast('草稿已生成，可继续微调');
    return draft;
  } finally {
    setButtonBusy(btn, false);
  }
}

function clearCreateFields(publishId) {
  clearTimeout(openingCloudTimer);
  pendingOpeningDraft = null;
  unconfirmedOpening = null;
  el('newProjectName').value = '';
  el('openingText').value = '';
  el('aiRequirement').value = '';
  el('aiProjectName').value = '';
  el('aiOpeningText').value = '';
  try {
    // A neighbouring tab may have started a new draft during the request.
    if (readOpeningDraft(false)?.publishId === publishId) localStorage.removeItem(openingDraftKey());
  } catch { /* 忽略 */ }
  setOpeningDraftTip('账号草稿会自动同步');
}

// 一次只引导修正一项。保留浏览器原有的必填、长度和格式约束。
function authIssueText(field) {
  if (field.type === 'email') return field.value ? '请填写完整的邮箱地址。' : '请先填写邮箱地址。';
  if (field.name === 'emailCode') return '请输入邮件中的 6 位数字。';
  if (field.name === 'captcha') return '请按图片填写 4 位图形验证码。';
  if (field.name === 'username') return field.id === 'regUser' ? '用户名至少需要 2 个字符。' : '请输入用户名或已绑定邮箱。';
  if (field.minLength === 6) return '密码至少需要 6 位。';
  return '请输入密码。';
}

function clearAuthIssue(field) {
  if (!field || !field.hasAttribute('aria-invalid')) return;
  const issue = el(field.id + 'Issue');
  issue.textContent = '';
  field.removeAttribute('aria-invalid');
  const hint = field.getAttribute('aria-describedby').split(' ').filter(id => id !== issue.id).join(' ');
  if (hint) field.setAttribute('aria-describedby', hint);
  else field.removeAttribute('aria-describedby');
}

function showAuthIssue(field) {
  const form = field.form;
  const current = form.querySelector('[aria-invalid="true"]');
  form.querySelector('.auth-status').textContent = '';
  if (current !== field) {
    clearAuthIssue(current);
    const issue = el(field.id + 'Issue');
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', [issue.id, field.getAttribute('aria-describedby')].filter(Boolean).join(' '));
    issue.textContent = authIssueText(field);
  }
  // 小屏横向时 WebKit 可能仅露出输入框的一部分，同时为标签和提示留出空间。
  field.focus({ preventScroll: true });
  field.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}

for (const form of document.querySelectorAll('.account-panel form')) {
  for (const field of form.querySelectorAll('input')) {
    const issue = document.createElement('p');
    issue.id = field.id + 'Issue';
    issue.className = 'auth-field-issue';
    issue.setAttribute('role', 'alert');
    const row = field.closest('.code-row, .captcha-row');
    if (row) row.append(issue);
    else (field.closest('.password-field') || field).after(issue);
  }
  form.addEventListener('invalid', event => {
    event.preventDefault();
    if (event.target === form.querySelector('input:invalid')) showAuthIssue(event.target);
  }, true);
  form.addEventListener('input', event => {
    const field = event.target;
    clearAuthIssue(field);
    form.querySelector('.auth-status').textContent = '';
    if (field.type === 'email' || field.name === 'captcha') {
      const failed = form.querySelector('.auth-delivery[data-tone="error"]');
      if (failed) failed.textContent = '';
    }
    if (field.id === 'loginUser') el('loginNotice').textContent = '';
  });
  form.addEventListener('submit', () => clearAuthIssue(form.querySelector('[aria-invalid="true"]')));
}

async function submitAuth(event) {
  event.preventDefault();
  if (el('doLogin').disabled || el('doRegister').disabled) return;
  maskPasswords();
  const registering = event.currentTarget === el('registerForm');
  const username = el(registering ? 'regUser' : 'loginUser').value.trim();
  if (username.length < (registering ? 2 : 1)) return showAuthIssue(el(registering ? 'regUser' : 'loginUser'));
  const password = el(registering ? 'regPass' : 'loginPass').value;
  const submitButton = el(registering ? 'doRegister' : 'doLogin');
  const otherButton = el(registering ? 'doLogin' : 'doRegister');
  let accountCreated = false;
  el('loginStatus').textContent = '';
  el('loginNotice').textContent = '';
  el('registerStatus').textContent = '';
  setButtonBusy(submitButton, true, registering ? '注册中…' : '登录中…');
  otherButton.disabled = true;
  for (const id of ['showLogin', 'showRegister', 'btnShowReset']) el(id).disabled = true;
  try {
    if (registering) {
      const body = { username, password };
      if (!el('regEmailSection').classList.contains('hidden')) {
        body.email = el('regEmail').value.trim();
        body.emailCode = el('regEmailCode').value.trim();
      }
      await api('/auth/register', { method: 'POST', body });
      accountCreated = true;
      el('loginUser').value = username;
      el('regPass').value = '';
    }
    const loginRes = await api('/auth/login', { method: 'POST', body: { username, password } });
    window.WF_SITE_CONFIG?.notifyAccountChange?.();
    el('loginPass').value = '';
    if (loginRes?.emailBindRequired === true) {
      // 未绑定邮箱：先留在本页完成强制绑定，保留 ?next= 以便绑定后无缝回跳
      await bootstrap();
      return;
    }
    if (authDestination) {
      location.replace(authDestination.url);
      return;
    }
    await bootstrap();
  } catch (error) {
    if (accountCreated) {
      showAuthPanel(false);
      clearAuthIssue(el('loginForm').querySelector('[aria-invalid="true"]'));
      el('loginStatus').textContent = '账号已创建，请登录。' + userErrorMessage(error);
      el('loginPass').focus();
    } else {
      el(registering ? 'registerStatus' : 'loginStatus').textContent = userErrorMessage(error);
    }
  } finally {
    setButtonBusy(submitButton, false);
    otherButton.disabled = false;
    for (const id of ['showLogin', 'showRegister', 'btnShowReset']) el(id).disabled = false;
  }
}

el('registerForm').addEventListener('submit', submitAuth);
el('loginForm').addEventListener('submit', submitAuth);

// ── 邮箱唯一认证：注册验证码、忘记账号密码、存量老账号绑定邮箱 ──
const emailAuth = {
  config: null,
  configRequest: null,
  captchaRequests: {},
  captchas: { reg: null, reset: null, bind: null },
};

const EMAIL_PANELS = {
  reg: {
    purpose: 'register',
    emailInput: 'regEmail',
    captchaImg: 'regCaptchaImg',
    captchaAnswer: 'regCaptchaAnswer',
    refreshBtn: 'btnRefreshRegCaptcha',
    sendBtn: 'btnSendRegCode',
    status: 'registerStatus',
  },
  reset: {
    purpose: 'reset_password',
    emailInput: 'resetEmail',
    captchaImg: 'resetCaptchaImg',
    captchaAnswer: 'resetCaptchaAnswer',
    refreshBtn: 'btnRefreshResetCaptcha',
    sendBtn: 'btnSendResetCode',
    status: 'resetStatus',
  },
  bind: {
    purpose: 'bind_email',
    emailInput: 'bindEmail',
    captchaImg: 'bindCaptchaImg',
    captchaAnswer: 'bindCaptchaAnswer',
    refreshBtn: 'btnRefreshBindCaptcha',
    sendBtn: 'btnSendBindCode',
    status: 'bindEmailStatus',
  },
};

function renderWhoami() {
  const node = el('whoami');
  if (!node) return;
  node.textContent = state.user ? '' : '未登录';
}

function applyAuthConfig() {
  const section = el('regEmailSection');
  if (!section) return;
  // 仅当接口明确返回 requireRegisterEmail === false 时才隐藏邮箱区并取消必填
  const requireEmail = emailAuth.config ? emailAuth.config.requireRegisterEmail !== false : true;
  section.classList.toggle('hidden', !requireEmail);
  // 图形码只在请求发信时校验。最终提交需要邮箱和邮件中的六位码。
  for (const id of ['regEmail', 'regEmailCode']) {
    const node = el(id);
    node.required = requireEmail;
    node.disabled = !requireEmail;
  }
  if (!requireEmail) clearAuthIssue(section.querySelector('[aria-invalid="true"]'));
}

const CAPTCHA_PLACEHOLDER_SRC = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAiIGhlaWdodD0iNDAiLz4=';

async function loadAuthConfig() {
  if (emailAuth.config) return emailAuth.config;
  if (!emailAuth.configRequest) {
    emailAuth.configRequest = api('/auth/config')
      .then(data => { emailAuth.config = data?.ok ? data : null; })
      .catch(() => { emailAuth.config = null; })
      .finally(() => {
        applyAuthConfig();
        emailAuth.configRequest = null;
      });
  }
  await emailAuth.configRequest;
  return emailAuth.config;
}

function loadCaptcha(kind) {
  const input = el(EMAIL_PANELS[kind].captchaAnswer);
  if (input.readOnly || input.closest('.captcha-row').classList.contains('hidden')) return Promise.resolve(false);
  if (!emailAuth.captchaRequests[kind]) {
    emailAuth.captchaRequests[kind] = fetchCaptcha(kind)
      .finally(() => { delete emailAuth.captchaRequests[kind]; });
  }
  return emailAuth.captchaRequests[kind];
}

function deliveryNotice(panel, message, tone = 'info') {
  const notice = el(panel.emailInput + 'Notice');
  notice.dataset.tone = tone;
  if (notice.textContent !== message) notice.textContent = message;
}

function showDeliveryResult(panel) {
  const unchanged = el(panel.emailInput).value.trim() === panel.sentTo;
  deliveryNotice(panel, unchanged ? '验证码已发送，10 分钟内有效。' : '邮箱已修改，原验证码对应修改前的邮箱。', unchanged ? 'success' : 'info');
}

async function fetchCaptcha(kind) {
  const panel = EMAIL_PANELS[kind];
  if (!panel) return false;
  const img = el(panel.captchaImg);
  clearAuthIssue(el(panel.captchaAnswer));
  el(panel.captchaAnswer).value = '';
  emailAuth.captchas[kind] = null;
  if (img) img.src = CAPTCHA_PLACEHOLDER_SRC;
  try {
    const data = await api('/auth/captcha');
    if (data && data.captchaId && data.svgDataUrl) {
      emailAuth.captchas[kind] = { id: String(data.captchaId) };
      // 用 <img src="data:..."> 渲染，不走 innerHTML
      if (img) img.src = String(data.svgDataUrl);
      if (el(panel.emailInput + 'Notice').dataset.tone === 'load-error') deliveryNotice(panel, '');
      return true;
    }
  } catch { /* 忽略：用户可点“换一张”重试 */ }
  emailAuth.captchas[kind] = null;
  deliveryNotice(panel, '图形验证码加载失败，请点“换一张”重试。', 'load-error');
  return false;
}

function startSendCooldown(kind, seconds) {
  const button = el(EMAIL_PANELS[kind].sendBtn);
  const until = Date.now() + Math.max(1, Number(seconds) || 60) * 1000;
  button.disabled = true;
  // 手机切去收信时定时器可能暂停。回来后按实际经过的时间显示。
  const update = () => {
    const remaining = Math.ceil((until - Date.now()) / 1000);
    if (remaining > 0) {
      button.textContent = `重新发送（${remaining}s）`;
      return;
    }
    clearInterval(timer);
    document.removeEventListener('visibilitychange', update);
    window.removeEventListener('pageshow', update);
    button.disabled = false;
    button.textContent = '重新发送';
  };
  const timer = setInterval(update, 1000);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pageshow', update);
  update();
}

async function sendEmailCode(kind) {
  const panel = EMAIL_PANELS[kind];
  if (!panel) return;
  const emailInput = el(panel.emailInput);
  const answerInput = el(panel.captchaAnswer);
  const captchaRow = answerInput.closest('.captcha-row');
  const codeInput = el(panel.emailInput + 'Code');
  const statusNode = el(panel.status);
  const button = el(panel.sendBtn);
  if (button.disabled) return;
  const email = emailInput.value.trim();
  const captchaAnswer = answerInput.value.trim().toUpperCase();
  statusNode.textContent = '';
  if (!email || !emailInput.validity.valid) return showAuthIssue(emailInput);
  clearAuthIssue(emailInput);
  if (captchaRow.classList.contains('hidden')) {
    captchaRow.classList.remove('hidden');
    deliveryNotice(panel, '请填写新的图形验证码后再发送。');
    button.textContent = '发送验证码';
    answerInput.focus();
    await loadCaptcha(kind);
    return;
  }
  if (captchaAnswer.length !== answerInput.maxLength) return showAuthIssue(answerInput);
  clearAuthIssue(answerInput);
  const captchaId = emailAuth.captchas[kind]?.id || '';
  if (!captchaId) {
    const loaded = await loadCaptcha(kind);
    answerInput.value = '';
    if (loaded) {
      deliveryNotice(panel, '图形验证码已刷新，请按新图片输入后再发送。');
      answerInput.focus();
    }
    return;
  }
  deliveryNotice(panel, '');
  button.disabled = true;
  button.textContent = '发送中…';
  answerInput.readOnly = true;
  el(panel.refreshBtn).disabled = true;
  emailAuth.captchas[kind] = null;
  try {
    const result = await api('/auth/email/send-code', {
      method: 'POST',
      body: { email, purpose: panel.purpose, captchaId, captchaAnswer },
    });
    const sameEmail = emailInput.value.trim() === email;
    panel.sentTo = email;
    clearAuthIssue(codeInput);
    showDeliveryResult(panel);
    answerInput.value = '';
    captchaRow.classList.add('hidden');
    el(panel.captchaImg).src = CAPTCHA_PLACEHOLDER_SRC;
    startSendCooldown(kind, result?.cooldownSeconds || 60);
    if (sameEmail && !document.hidden && codeInput.getClientRects().length &&
        [document.body, button, answerInput].includes(document.activeElement)) {
      codeInput.focus();
      if (codeInput.value) codeInput.select();
    }
  } catch (error) {
    deliveryNotice(panel, userErrorMessage(error), 'error');
    button.disabled = false;
    button.textContent = '发送验证码';
  } finally {
    answerInput.readOnly = false;
    el(panel.refreshBtn).disabled = false;
    // 每张图形码仅可用一次。失败时立即换图，成功后等用户主动重发。
    if (!button.disabled) loadCaptcha(kind).catch(() => {});
  }
}

function showResetPanel(show) {
  const panel = el('resetPasswordPanel');
  if (!panel) return;
  maskPasswords();
  el('authChoices').classList.toggle('hidden', show);
  panel.classList.toggle('hidden', !show);
  el('loginForm').classList.toggle('hidden', show);
  el('btnShowReset').classList.toggle('hidden', show);
  el('btnShowReset').setAttribute('aria-expanded', String(show));
  if (show) {
    el('resetStatus').textContent = '';
    loadCaptcha('reset').catch(() => {});
    el('resetEmail').focus();
  }
}

for (const [kind, panel] of Object.entries(EMAIL_PANELS)) {
  const refresh = el(panel.refreshBtn);
  if (refresh) refresh.onclick = () => { loadCaptcha(kind).catch(() => {}); };
  const img = el(panel.captchaImg);
  if (img) img.onclick = () => { loadCaptcha(kind).catch(() => {}); };
  const send = el(panel.sendBtn);
  if (send) send.onclick = () => { sendEmailCode(kind).catch(() => {}); };
  el(panel.emailInput).addEventListener('input', () => {
    if (panel.sentTo && el(panel.captchaAnswer).closest('.captcha-row').classList.contains('hidden')) {
      showDeliveryResult(panel);
    }
  });
}

function setPasswordVisibility(button, visible) {
  const field = el(button.getAttribute('aria-controls'));
  field.type = visible ? 'text' : 'password';
  button.title = visible ? '隐藏密码' : '显示密码';
  button.setAttribute('aria-label', button.title);
}
function maskPasswords() {
  for (const button of document.querySelectorAll('.password-toggle')) setPasswordVisibility(button, false);
}
for (const button of document.querySelectorAll('.password-toggle')) {
  button.onclick = () => setPasswordVisibility(button, el(button.getAttribute('aria-controls')).type === 'password');
}
window.addEventListener('pagehide', maskPasswords);

async function showAuthPanel(registering) {
  maskPasswords();
  el('loginPanel').classList.toggle('hidden', registering);
  el('registerPanel').classList.toggle('hidden', !registering);
  el('showLogin').setAttribute('aria-pressed', String(!registering));
  el('showRegister').setAttribute('aria-pressed', String(registering));
  if (!registering) return;
  const config = await loadAuthConfig();
  if (!el('registerPanel').classList.contains('hidden') && config?.requireRegisterEmail !== false && !emailAuth.captchas.reg) {
    await loadCaptcha('reg');
  }
}
// 登录、注册和邮箱绑定共用同一份站内回跳目标和提示。
function getAuthDestination() {
  const next = new URLSearchParams(location.search).get('next') || '';
  // Old bookmarks may still carry the former public writing anchor.
  const legacy = /^shelf\.html\?story=([A-Za-z0-9_-]{1,128})#write$/.exec(next);
  if (legacy) {
    const url = './wf.html?project=' + encodeURIComponent(legacy[1]) + '&from=edition';
    try { history.replaceState(history.state, '', url); } catch { location.replace(url); }
    return null;
  }
  if (next === 'home.html') return { url: './home.html', page: 'home.html', label: '站内主页' };
  if (next === 'home.html?desk=drafts') return { url: './study.html', page: 'home.html', label: '书房草稿' };
  const labels = {
    'help.html': '反馈与申诉',
    'help.html#mine': '我的反馈',
    'help.html#review': '反馈与申诉',
    'help.html#answered': '反馈与申诉',
    'things.html': '无用之物',
    'things.html#drafts': '无用之物草稿',
    'things.html#new': '无用之物',
    'things.html#mine': '无用之物 · 我的发表',
    'journal.html': '私人日记',
    'life.html': '人生进度条',
    'life.html#day': '今日清单',
    'life.html#goals': '目标',
    'life.html#review': '复盘',
    'life.html#shop': '生命商店',
    'worldbook.html': '个人归档',
    'practice.html': '练笔工坊',
    'practice.html#write': '今日练笔',
    'practice.html#history': '练笔档案与成长',
    'practice.html#store': '墨滴权益商城',
    'practice.html#ledger': '墨滴流水',
  };
  const page = /^(life\.html|worldbook\.html|practice\.html)(?:\?[a-zA-Z0-9_=&%-]+)?$/.exec(next);
  const key = page ? page[1] : next;
  if (!Object.prototype.hasOwnProperty.call(labels, key)) return null;
  return { url: './' + next, label: labels[key], page: key.split('#')[0] };
}
const authDestination = getAuthDestination();
if (authDestination) {
  const context = {
    'home.html': authDestination.label === '站内主页' ? ['流浪小说', '', ''] : ['我的书房', '查看自己的草稿。', ''],
    'help.html': ['反馈与申诉', '在「我的记录」中查看处理依据或申请复核。', ''],
    'journal.html': ['私人日记', '每天一篇，按日历回看和补写。', '随账号保存 · 仅自己可见'],
    'life.html': ['人生进度条', '安排今天，回顾目标进展。', '今日清单 · 目标 · 复盘 · 生命商店'],
    'practice.html': ['练笔工坊', '选一道题，写一段故事。', '每日三题 · 自选出题 · AI 批改'],
    'things.html': ['无用之物', '一件舍不得丢的东西。', '公开征集 · 私人草稿'],
    'worldbook.html': ['个人归档', '查看已保存的资料。', ''],
  }[authDestination.page];
  const [title, description, pitch] = context;
  document.title = title + ' · 账号 | 流浪小说';
  document.querySelector('.hero .title').textContent = title;
  document.querySelector('.hero .desc').textContent = description;
  el('bannerPitch').textContent = pitch;
  el('loginDestination').textContent = '登录后返回' + authDestination.label;
  el('loginDestination').hidden = false;
} else {
  // Keep the URL intact across sign-in, registration and email binding.
  const entry = new URLSearchParams(location.search);
  const destination = el('loginDestination');
  const requestedTab = Array.from(document.querySelectorAll('#mainNav [data-community-tab]'))
    .find(tab => tab.dataset.communityTab === location.hash.slice(1));
  if (entry.get('project') && entry.get('from') === 'edition') {
    destination.textContent = '登录或注册后进入作品详情';
  } else if (!entry.has('project') && !entry.has('openOpening') && requestedTab) {
    destination.textContent = '登录或注册后进入' + requestedTab.querySelector('span').textContent;
  } else {
    if (entry.get('openOpening') === '1') destination.textContent = '登录后打开私人开篇草稿。';
    else if (entry.get('project')) destination.textContent = '登录后返回这部作品，不会自动接笔。';
    const freeRead = document.createElement('a');
    freeRead.href = './wf.html';
    freeRead.textContent = '去作品大厅读故事 →';
    destination.append(freeRead);
  }
  destination.hidden = false;
}

el('showLogin').onclick = () => showAuthPanel(false);
el('showRegister').onclick = () => showAuthPanel(true);
el('btnShowReset').onclick = () => showResetPanel(true);
el('btnBackToLogin').onclick = () => {
  showResetPanel(false);
  el('loginUser').focus();
};

el('resetPasswordForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  maskPasswords();
  const email = el('resetEmail').value.trim();
  const emailCode = el('resetEmailCode').value.trim();
  const newPassword = el('resetNewPass').value;
  const statusNode = el('resetStatus');
  if (!email || !emailCode) {
    statusNode.textContent = '请填写邮箱与 6 位邮件验证码';
    return;
  }
  if (newPassword.length < 6) {
    statusNode.textContent = '新密码至少 6 位';
    return;
  }
  const button = el('doResetPassword');
  setButtonBusy(button, true, '重置中…');
  try {
    const result = await api('/auth/password/reset', { method: 'POST', body: { email, emailCode, newPassword } });
    window.WF_SITE_CONFIG?.notifyAccountChange?.();
    const username = String(result?.username || '');
    showResetPanel(false);
    el('resetEmail').value = '';
    el('resetEmailCode').value = '';
    el('resetNewPass').value = '';
    el('resetCaptchaAnswer').value = '';
    el('loginUser').value = username;
    el('loginPass').value = '';
    clearAuthIssue(el('loginForm').querySelector('[aria-invalid="true"]'));
    EMAIL_PANELS.reset.sentTo = '';
    deliveryNotice(EMAIL_PANELS.reset, '');
    el('loginStatus').textContent = '';
    el('loginNotice').textContent = `密码已重置（用户名：${username}），请使用新密码登录`;
    el('loginPass').focus();
  } catch (error) {
    statusNode.textContent = userErrorMessage(error);
  } finally {
    setButtonBusy(button, false);
  }
});

el('bindEmailForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = el('bindEmail').value.trim();
  const emailCode = el('bindEmailCode').value.trim();
  const statusNode = el('bindEmailStatus');
  if (!email || !emailCode) {
    statusNode.textContent = '请填写邮箱与 6 位邮件验证码';
    return;
  }
  const button = el('doBindEmail');
  setButtonBusy(button, true, '绑定中…');
  try {
    const result = await api('/auth/email/bind', { method: 'POST', body: { email, emailCode } });
    window.WF_SITE_CONFIG?.notifyAccountChange?.();
    if (result?.ok !== true) throw new Error('绑定结果异常，请刷新重试');
    state.emailBindRequired = false;
    if (state.user) {
      state.user.emailBound = true;
      state.user.emailMasked = result?.emailMasked || null;
    }
    statusNode.textContent = '';
    el('bindEmail').value = '';
    el('bindEmailCode').value = '';
    el('bindCaptchaAnswer').value = '';
    // 绑定成功后按 ?next= 无缝回跳来源页；否则直接丝滑进入写作区
    if (authDestination) {
      location.replace(authDestination.url);
      return;
    }
    await bootstrap();
    toast('邮箱绑定成功');
  } catch (error) {
    statusNode.textContent = userErrorMessage(error);
  } finally {
    setButtonBusy(button, false);
  }
});

window.WF_ACCOUNT?.bindLogout(async () => {
  await syncOpeningDraft();
  await api('/auth/logout', { method: 'POST' });
}, error => toast(userErrorMessage(error), true));

function showCreatedOpening(result, publishId) {
  openingDraftSubmitted = true;
  showLobbyForDetail();
  state.selectedProjectId = result.projectId;
  updateProjectUrl(result.projectId);
  clearCreateFields(publishId);
  closeComposer();
  if (Array.isArray(result.newlyUnlockedAwards) && result.newlyUnlockedAwards.length) {
    announceUnlockedAwards(result.newlyUnlockedAwards);
  } else {
    toast('故事创建成功，等人来接力吧');
  }
  refreshProjectsAndWorkspace()
    .then(() => state.user?.role === 'admin' && refreshAdminData())
    .catch(() => toast('故事已创建，作品列表暂时未能刷新', true));
}

async function publishOpening(body) {
  const draft = currentOpeningDraft();
  const publishId = openingRetryId(draft) || newRequestId();
  const record = { ...draft, baseVersion: openingBaseVersion, needsSync: true, publishId };
  const stored = retainOpeningSubmission(record);
  el('retryOpeningDraft').hidden = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  let result;
  try {
    result = await api('/projects', {
      method: 'POST', signal: controller.signal,
      body: { ...body, ifVersion: openingBaseVersion, requestId: publishId },
    });
    if (!result?.projectId) throw new Error('创建结果未确认');
  } catch (error) {
    if (error.accountMismatch || (error.status && error.status < 500)) throw error;
    // Do not send another write on a timeout. A read can confirm the first
    // write, even after a navigation or a lost server response.
    setOpeningDraftTip('正在核对创建结果…');
    const snapshot = await fetchOpeningDraft(publishId).catch(() => null);
    if (!snapshot?.publishedProjectId) {
      rememberOpeningRetry(record);
      openingDraftSubmitted = false;
      showUnconfirmedOpening(stored);
      return;
    }
    result = { projectId: snapshot.publishedProjectId };
  } finally {
    clearTimeout(timeout);
  }
  showCreatedOpening(result, publishId);
}


function closeAdminPanel() {
  resetAdminResults();
  el('adminPanel').classList.add('hidden');
  el('btnAdmin').setAttribute('aria-expanded', 'false');
  el('btnAdmin').focus();
}
el('closeAdminPanel').onclick = closeAdminPanel;
el('btnAdmin').onclick = async () => {
  if (state.user?.role !== 'admin' || state.emailBindRequired) return;
  showLobbyForDetail();
  const panel = el('adminPanel');
  if (!panel.classList.contains('hidden')) return closeAdminPanel();
  panel.classList.remove('hidden');
  el('btnAdmin').setAttribute('aria-expanded', 'true');
  el('closeAdminPanel').focus({preventScroll:true});
  panel.scrollIntoView({block:'start'});
  await refreshAdminData();
};

el('adminMessageCancel').onclick = () => messageDialog.close();
el('adminMessageForm').onsubmit = async event => {
  event.preventDefault();
  const input = el('msgContent');
  const content = input.value.trim();
  if (!messageDialog.open || !adminRecipient || adminList.busy) return;
  if (!content) {
    el('adminMessageStatus').textContent = '请填写消息内容';
    input.focus();
    return;
  }
  adminList.busy = true;
  input.readOnly = true;
  setButtonBusy(el('sendMsg'), true, '发送中…');
  try {
    await api('/admin/messages', { method: 'POST', body: { toUserId: adminRecipient, content } });
    messageDialog.close();
    toast('消息已发送');
  } catch (error) {
    if (messageDialog.open) el('adminMessageStatus').textContent = userErrorMessage(error);
    else toast(userErrorMessage(error), true);
  } finally {
    input.readOnly = false;
    adminList.busy = false;
    setButtonBusy(el('sendMsg'), false);
  }
};
// 登录和邮箱绑定不需要创建编辑器、社区与消息的交互。重复校验账号时只绑定一次。
let workspaceBound = false;
function bindNovelWorkspace() {
  if (workspaceBound) return;
  workspaceBound = true;
  // 与作品请求并行准备赠礼，失败不阻止阅读。首次点击时仍可重新下载。
  getGifts().catch(() => {});
  bindAccountDialogs();
  bindComposerActions();
}

function bindAccountDialogs() {
  el('btnProfile')?.addEventListener('click', () => {
    el('btnAccount').focus({ preventScroll: true });
    openProfileSection();
  });
  el('btnMessages')?.addEventListener('click', () => {
    el('btnMessages').focus({ preventScroll: true });
    openMessageCenter();
  });
  el('closeCommunity').onclick = closeCommunity;
  el('communityModal').addEventListener('click', (event) => {
    if (event.target === el('communityModal')) closeCommunity();
  });

  el('profileForm').addEventListener('input', () => syncProfileSave());
  el('profileForm').onsubmit = async event => {
    event.preventDefault();
    if (!communityProfileEdited() || savingProfile) return;
    const name = el('communityDisplayName');
    const bio = el('communityBio');
    const submittedName = name.value;
    const submittedBio = bio.value;
    savingProfile = true;
    syncProfileSave();
    let message;
    try {
      // 新版只提交笔名与一句话签名，后端保留 specialties / collaborationStatus。
      const data = await api('/community/profile?projects=0', {
        method: 'POST', body: { displayName: submittedName.trim(), bio: submittedBio.trim() },
      });
      if (!data?.profile) throw new Error('请重新核对资料');
      communityProfile = data.profile;
      communityLoaded.delete('plaza');
      communityDetail = null;
      const edited = name.value !== submittedName || bio.value !== submittedBio;
      if (!edited) fillCommunityProfile();
      message = edited ? '后续修改尚未保存' : '资料已保存';
      toast(edited ? '已保存提交的资料，后续修改尚未保存' : message);
    } catch (error) {
      message = '保存失败，可重试';
      toast(userErrorMessage(error), true);
    } finally {
      savingProfile = false;
      syncProfileSave(message);
    }
  };

  el('closeMsg').onclick = closeMessageModal;
  el('msgModal').addEventListener('click', (event) => {
    if (event.target === el('msgModal')) closeMessageModal();
  });
}

function bindComposerActions() {
  el('keepOpeningLocal').onclick = () => resolveOpeningConflict(true);
  el('useOpeningCloud').onclick = () => resolveOpeningConflict(false);

  el('openComposerBtn').onclick = openComposer;
  el('retryOpeningDraft').onclick = () => {
    if (openingAccountReadFailed) restoreOpeningDraft();
    else syncOpeningDraft();
  };
  el('composerClose').onclick = closeComposer;
  el('composerMask').addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!openingDraftSubmitted) closeComposer();
  });
  window.addEventListener('pagehide', rememberOpeningCursor);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) rememberOpeningCursor();
  });
  Object.values(openingEditors).flat().forEach((id) => {
    el(id).addEventListener('focus', () => { lastOpeningField = id; });
    el(id).addEventListener('input', () => {
      lastOpeningField = id;
      if (id === 'openingText') openingCountRefresh();
      scheduleOpeningDraft();
    });
  });
  window.addEventListener('online', () => {
    if (el('composerMask').open && openingAccountReadFailed) restoreOpeningDraft();
    else syncOpeningDraft();
  });

  el('openingMode').addEventListener('change', () => {
    syncCreateMode();
    const draft = currentOpeningDraft();
    const blank = !draft.title && !draft.content && (draft.openingMode === 'manual' || !draft.aiRequirement);
    if (blank) {
      // Merely looking at the other editor must not delete a saved opening.
      if (openingDraftHasContent(draft)) setOpeningDraftTip('已保留原稿，输入后再同步');
      return;
    }
    scheduleOpeningDraft();
  });

  el('generateDraft').onclick = async () => {
    el('createProject').disabled = true;
    try {
      await generateProjectDraft();
    } catch (e) { toast(userErrorMessage(e), true); }
    finally { el('createProject').disabled = false; }
  };

  el('createProject').onclick = async () => {
    const btn = el('createProject');
    const mode = el('openingMode').value;
    if (openingDraftSubmitted || openingConflict || el('openingFields').disabled) return;
    if (openingAccountReadFailed) {
      toast('请先重试读取账号草稿，确认后再创建', true);
      el('retryOpeningDraft').focus();
      return;
    }
    openingDraftSubmitted = true;
    el('openingFields').disabled = true;
    el('composerClose').disabled = true;
    setButtonBusy(btn, true, '创建中…');
    try {
      let body;
      if (mode === 'ai') {
        const requirement = el('aiRequirement').value.trim();
        if (!requirement) throw new Error('请填写 AI 创作要求');
        if (!el('aiProjectName').value.trim() || !el('aiOpeningText').value.trim()) {
          throw new Error('请先生成并核对标题与开篇，再决定是否发布');
        }
        body = {
          name: el('aiProjectName').value.trim(),
          openingMode: 'ai',
          openingText: el('aiOpeningText').value,
          aiRequirement: requirement,
        };
      } else {
        body = {
          name: el('newProjectName').value.trim(),
          openingMode: 'manual',
          openingText: el('openingText').value,
        };
      }

      clearTimeout(openingCloudTimer);
      if (openingCloudPromise) await openingCloudPromise;
      if (openingConflict) {
        openingDraftSubmitted = false;
        return;
      }
      await publishOpening(body);
    } catch (e) {
      openingDraftSubmitted = false;
      if (e.snapshot) {
        showOpeningConflict({ ...currentOpeningDraft(), baseVersion: openingBaseVersion, needsSync: true }, e.snapshot);
        return;
      }
      if (openingDraftHasContent(currentOpeningDraft()) || pendingOpeningDraft) scheduleOpeningDraft();
      toast(userErrorMessage(e), true);
      return;
    } finally {
      el('openingFields').disabled = Boolean(openingConflict);
      el('composerClose').disabled = false;
      setButtonBusy(btn, false);
      syncCreateMode();
    }
  };

  syncCreateMode();
}


bootstrap();
