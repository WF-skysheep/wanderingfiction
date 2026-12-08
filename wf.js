const API_CANDIDATES = window.WF_SITE_CONFIG.getApiBases();

let state = {
  user: null,
  projects: [],
  projectsPage: 1,
  projectsHasMore: false,
  projectsLoadingMore: false,
  selectedProjectId: null,
  users: [],
  adminProjects: [],
  canCloseMessageModal: false,
  selectedTargetUserId: null,
  activeApiBase: API_CANDIDATES[0] || '',
  projectDetailRequest: 0,
  focusWriteAfterRender: null,
  workspace: null,
  workspaceRequest: 0,
  messages: [],
  myWorldbooks: null,
};

const el = (id) => document.getElementById(id);
const toast = (text, isErr = false) => {
  const node = document.querySelector('dialog[open] :is(.js-writing-toast, .toast)') || el('toast');
  node.textContent = text;
  node.style.background = isErr ? '#7f1d1d' : '#1f2937';
  node.classList.add('show');
  setTimeout(() => node.classList.remove('show'), 1800);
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

async function api(path, options = {}) {
  let lastError = null;
  for (const base of API_CANDIDATES) {
    const endpoint = base + '/wf/api' + path;
    try {
      const resp = await fetch(endpoint, {
        method: options.method || 'GET',
        signal: options.signal,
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
        throw error;
      }
      state.activeApiBase = base;
      return data;
    } catch (e) {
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
  el('authArea').classList.toggle('hidden', loggedIn);
  el('appArea').classList.toggle('hidden', !loggedIn);
  el('mainNav').classList.toggle('hidden', !loggedIn);
}

async function bootstrap() {
  let me;
  try {
    me = await api('/auth/me');
  } catch (err) {
    authVisible(false);
    el('whoami').textContent = '暂时无法确认登录状态，请刷新重试';
    toast(userErrorMessage(err), true);
    return;
  }
  state.user = me.user || null;
  authVisible(me.loggedIn);
  el('whoami').textContent = me.loggedIn ? me.user.username : '未登录';
  if (!me.loggedIn) return;

  const params = new URLSearchParams(location.search);
  const requestedProjectId = params.get('project') || '';
  const newWithWorldbookId = params.get('newWithWorldbook') || '';
  if (requestedProjectId) state.selectedProjectId = requestedProjectId;

  const admin = state.user.role === 'admin';
  el('btnAdmin').classList.toggle('hidden', !admin);
  el('adminPanel').classList.toggle('hidden', !admin);
  await Promise.all([
    refreshProjects().catch(() => {
      el('projectBriefList').textContent = '作品列表暂时无法加载，请刷新重试。';
    }),
    refreshUnreadDot().catch(() => {}),
    refreshCreatorWorkspace(),
    admin && refreshAdminData().catch((error) => toast(userErrorMessage(error), true)),
  ]);
  if (requestedProjectId && state.selectedProjectId !== requestedProjectId) {
    await selectProjectById(requestedProjectId).catch(() => {});
  }
  if (newWithWorldbookId) {
    openComposer(newWithWorldbookId);
    try {
      const cleanUrl = new URL(location.href);
      cleanUrl.searchParams.delete('newWithWorldbook');
      history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    } catch {}
  }
}

async function selectProjectById(projectId) {
  if (!projectId) return;
  state.selectedProjectId = projectId;
  renderProjectBriefList();
  await loadProjectDetail(projectId);
}

window.addEventListener('wf-notices-read', () => {
  refreshUnreadDot().catch(() => {});
  refreshCreatorWorkspace().catch(() => {});
});

async function refreshUnreadDot() {
  if (!state.user) return;
  const r = await api('/messages/unread-count');
  el('msgDot').classList.toggle('show', r.unreadCount > 0);
}

const AWARD_TIER_CLASSES = new Set(['bronze', 'silver', 'gold', 'vermilion', 'obsidian']);
let writingAwardsData = null;
let writingAwardsRequestId = 0;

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

function announceUnlockedAwards(awards) {
  if (!Array.isArray(awards) || !awards.length) return;
  const titles = awards.map((item) => `「${item.title}」`).join('、');
  toast(`恭喜解锁写作称号${titles}！可在「写作勋章」中佩戴展示`);
  refreshUnreadDot().catch(() => {});
}

function renderWritingAwardStrip(summary) {
  const strip = el('writingAwardStrip');
  if (!strip) return;
  if (!state.user || !summary) {
    strip.classList.add('hidden');
    strip.innerHTML = '';
    return;
  }
  const nextWord = summary.nextWordAward;
  const pct = nextWord ? Math.max(0, Math.min(100, Number(nextWord.progressPct || 0))) : 100;
  const nextHint = nextWord
    ? `距离「${escapeHtml(nextWord.title)}」(${formatWordNumber(nextWord.threshold)} 字) 还差 ${formatWordNumber(nextWord.remaining)} 字`
    : '已达成最高字数荣誉「半百传世」';
  strip.classList.remove('hidden');
  strip.innerHTML = `
    <div class="award-strip-main">
      <div class="award-strip-metrics">
        <span class="award-strip-stat"><strong>${formatWordNumber(summary.totalWords)}</strong> 累计有效字</span>
        <span class="award-strip-sep" aria-hidden="true">·</span>
        <span class="award-strip-stat">今日 <strong>${formatWordNumber(summary.todayWords)}</strong> 字</span>
        <span class="award-strip-sep" aria-hidden="true">·</span>
        <span class="award-strip-stat">连更 <strong>${Number(summary.currentStreak || 0)}</strong> 天</span>
        <span class="award-strip-sep" aria-hidden="true">·</span>
        <span class="award-strip-stat">勋章 <strong>${Number(summary.unlockedCount || 0)} / ${Number(summary.totalCount || 16)}</strong></span>
        ${summary.equippedAward ? awardPillHtml(summary.equippedAward) : ''}
      </div>
      <div class="award-strip-progress">
        <div class="award-progress-track" aria-hidden="true">
          <div class="award-progress-fill" style="width:${pct}%"></div>
        </div>
        <span class="award-strip-next">${nextHint}</span>
      </div>
    </div>
    <button type="button" class="soft js-open-awards">写作勋章</button>
  `;
  const openBtn = strip.querySelector('.js-open-awards');
  if (openBtn) openBtn.onclick = () => openWritingAwardsModal();
}

function renderWritingAwardsModal(data) {
  const body = el('awardsModalBody');
  if (!body || !data?.summary) return;
  const { summary } = data;
  const awards = Array.isArray(data.awards) ? data.awards : [];
  const wordAwards = awards.filter((item) => item.track === 'words');
  const streakAwards = awards.filter((item) => item.track === 'streak');

  const renderCards = (items) => items.map((item) => {
    const thresholdText = `${formatWordNumber(item.threshold)} ${item.unit}`;
    const progressText = item.unlocked
      ? `已解锁${item.unlockedAt ? ' · ' + fmtTime(item.unlockedAt).slice(0, 10) : ''}`
      : `${formatWordNumber(item.currentValue)} / ${thresholdText}`;
    return `
      <article class="award-card ${item.unlocked ? 'unlocked' : 'locked'} ${item.equipped ? 'equipped' : ''} ${awardTierClass(item.tier)}">
        <div class="award-card-head">
          ${awardPillHtml(item)}
          <span class="award-threshold">${escapeHtml(thresholdText)}</span>
        </div>
        <p class="award-desc">${escapeHtml(item.description)}</p>
        <div class="award-progress-track" aria-hidden="true">
          <div class="award-progress-fill" style="width:${item.unlocked ? 100 : item.progressPct}%"></div>
        </div>
        <div class="award-card-foot">
          <span class="meta">${escapeHtml(progressText)}</span>
          ${item.unlocked
            ? `<button type="button" class="${item.equipped ? 'ghost' : 'soft'} js-equip-award" data-award-key="${escapeHtml(item.equipped ? '' : item.key)}">${item.equipped ? '卸下称号' : '佩戴称号'}</button>`
            : '<span class="award-lock-label">未解锁</span>'}
        </div>
      </article>
    `;
  }).join('');

  body.innerHTML = `
    <div class="awards-summary-grid">
      <div class="awards-stat-box"><span>累计有效字数</span><strong>${formatWordNumber(summary.totalWords)}</strong></div>
      <div class="awards-stat-box"><span>今日有效字数</span><strong>${formatWordNumber(summary.todayWords)}</strong></div>
      <div class="awards-stat-box"><span>当前连续创作</span><strong>${Number(summary.currentStreak || 0)} 天</strong></div>
      <div class="awards-stat-box"><span>历史最长连更</span><strong>${Number(summary.longestStreak || 0)} 天</strong></div>
    </div>
    <div class="awards-equipped-bar">
      <div class="awards-equipped-info">
        <span class="meta">当前佩戴称号：</span>
        ${summary.equippedAward ? awardPillHtml(summary.equippedAward) : '<span class="meta">未佩戴（可在下方已解锁勋章中选择佩戴）</span>'}
      </div>
      ${summary.equippedAward ? '<button type="button" class="ghost js-equip-award" data-award-key="">卸下当前称号</button>' : ''}
    </div>
    <section class="awards-section">
      <div class="awards-section-head">
        <h3>字数里程碑</h3>
        <span class="meta">${wordAwards.filter((x) => x.unlocked).length} / ${wordAwards.length} 已解锁 · 最高 50 万字</span>
      </div>
      <div class="awards-grid">${renderCards(wordAwards)}</div>
    </section>
    <section class="awards-section">
      <div class="awards-section-head">
        <h3>连续创作里程碑</h3>
        <span class="meta">${streakAwards.filter((x) => x.unlocked).length} / ${streakAwards.length} 已解锁 · 最高 365 天</span>
      </div>
      <div class="awards-grid">${renderCards(streakAwards)}</div>
    </section>
  `;

  body.querySelectorAll('.js-equip-award').forEach((button) => {
    button.onclick = () => equipWritingAward(button.dataset.awardKey || '', button);
  });
}

async function openWritingAwardsModal() {
  const modal = el('awardsModal');
  if (!modal) return;
  modal.classList.add('show');
  modal.setAttribute('aria-hidden', 'false');
  const loading = el('awardsLoading');
  const body = el('awardsModalBody');
  const reqId = ++writingAwardsRequestId;
  if (loading) {
    loading.textContent = '正在读取写作字数与勋章...';
    loading.classList.remove('hidden');
  }
  if (writingAwardsData) renderWritingAwardsModal(writingAwardsData);
  try {
    const data = await api('/writing-awards/me');
    if (reqId !== writingAwardsRequestId) return;
    writingAwardsData = data;
    if (state.workspace) state.workspace.writingAwards = data.summary;
    renderWritingAwardStrip(data.summary);
    renderWritingAwardsModal(data);
    if (loading) loading.classList.add('hidden');
  } catch (error) {
    if (reqId !== writingAwardsRequestId) return;
    if (loading) {
      loading.textContent = '读取写作勋章失败：' + userErrorMessage(error);
      loading.classList.remove('hidden');
    }
    if (body && !writingAwardsData) body.innerHTML = '';
  }
}

function closeWritingAwardsModal() {
  const modal = el('awardsModal');
  if (!modal) return;
  modal.classList.remove('show');
  modal.setAttribute('aria-hidden', 'true');
}

async function equipWritingAward(awardKey, trigger) {
  setButtonBusy(trigger, true, awardKey ? '佩戴中…' : '卸下中…');
  try {
    const data = await api('/writing-awards/equip', {
      method: 'POST',
      body: { awardKey },
    });
    writingAwardsData = { summary: data.summary, awards: data.awards };
    if (state.workspace) state.workspace.writingAwards = data.summary;
    renderWritingAwardStrip(data.summary);
    renderWritingAwardsModal(writingAwardsData);
    communityLoaded.clear();
    communityDetail = null;
    toast(data.equippedAward ? `已佩戴写作称号「${data.equippedAward.title}」` : '已卸下写作称号');
    if (state.selectedProjectId) {
      loadProjectDetail(state.selectedProjectId).catch(() => {});
    }
  } catch (error) {
    setButtonBusy(trigger, false);
    toast(userErrorMessage(error), true);
  }
}

function renderCreatorWorkspace() {
  const workspace = state.workspace;
  renderWritingAwardStrip(workspace?.writingAwards || null);
  const root = el('creatorWorkspaceContent');
  const activeWriting = workspace?.activeWriting || [];
  let opening = workspace?.openingDraft;
  const local = pendingOpeningDraft || readOpeningDraft(false);
  if (local && local.needsSync !== false && (!opening || openingDraftEpoch(local) >= openingDraftEpoch(opening))) {
    opening = openingDraftHasContent(local) ? {
      title: local.title || local.manualTitle || local.aiTitle,
      preview: (local.content || local.manualContent || local.aiContent || '').slice(0, 90),
    } : null;
  }
  el('creatorWorkspace').classList.toggle('hidden', !activeWriting.length && !opening);
  root.innerHTML = activeWriting.map((item) => `
    <article class="workspace-item">
      <h3>继续《${escapeHtml(item.projectName)}》</h3>
      ${item.draftPreview ? `<p class="workspace-preview">${escapeHtml(item.draftPreview)}</p>` : ''}
      <button type="button" data-workspace-writing="${escapeHtml(item.projectId)}">继续续写</button>
    </article>
  `).join('') + (opening ? `
    <article class="workspace-item">
      <h3>${escapeHtml(opening.title || '未命名开篇')}</h3>
      ${opening.preview ? `<p class="workspace-preview">${escapeHtml(opening.preview)}</p>` : ''}
      <button type="button" data-workspace-opening>继续开篇</button>
    </article>
  ` : '');
  bindCreatorWorkspaceActions(root);
}

async function refreshCreatorWorkspace() {
  if (!state.user) return;
  const requestId = ++state.workspaceRequest;
  try {
    const data = await api('/creator/workspace');
    if (requestId !== state.workspaceRequest) return;
    state.workspace = data.workspace || null;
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
      state.selectedProjectId = projectId;
      state.focusWriteAfterRender = projectId;
      renderProjectBriefList();
      try {
        await loadProjectDetail(projectId);
      } catch (error) {
        toast(userErrorMessage(error), true);
      }
    };
  });
  root.querySelectorAll('[data-workspace-opening]').forEach((button) => {
    button.onclick = openComposer;
  });

}

const PROJECT_SUMMARY_PAGE_SIZE = 50;
const LOBBY_PREVIEW_SIZE = 7;
let lobbyExpanded = false;
let lobbyGeneration = 0;
let lobbyRetry = false;

function syncLoadMoreProjectsButton() {
  const btn = el('loadMoreProjectsBtn');
  if (!btn) return;
  btn.hidden = !state.projectsHasMore && state.projects.length <= LOBBY_PREVIEW_SIZE;
  btn.setAttribute('aria-expanded', String(lobbyExpanded));
  btn.disabled = state.projectsLoadingMore;
  btn.textContent = state.projectsLoadingMore ? '正在展开全部项目…' : lobbyRetry ? '重试加载其余项目' : lobbyExpanded ? '收起项目' : '展开全部项目';
}

async function refreshProjects() {
  const generation = ++lobbyGeneration;
  const data = await api(`/projects?summary=1&page=1&limit=${PROJECT_SUMMARY_PAGE_SIZE}`);
  if (generation !== lobbyGeneration) return;
  state.projectsLoadingMore = false;
  lobbyRetry = false;
  state.projects = data.projects || [];
  state.projectsPage = 1;
  state.projectsHasMore = Boolean(data.hasMore);
  syncLoadMoreProjectsButton();
  const list = el('projectBriefList');
  const detail = el('projectDetail');
  el('returnProjectList').hidden = !state.projects.length;
  if (!state.projects.length) {
    list.innerHTML = '<p class="muted">暂无项目，创建一个开始接力吧。</p>';
    detail.innerHTML = '<p class="muted">暂无项目可查看详情。</p>';
    state.selectedProjectId = null;
    return;
  }

  if (lobbyExpanded && state.projectsHasMore) await loadRemainingProjects();
  if (generation !== lobbyGeneration) return;
  if (!state.selectedProjectId || !state.projects.some((p) => p.id === state.selectedProjectId)) {
    state.selectedProjectId = state.projects[0].id;
  }
  renderProjectBriefList();
  try {
    await loadProjectDetail(state.selectedProjectId);
  } catch (error) {
    detail.innerHTML = '<p class="muted">故事内容加载失败，请稍后重试。</p>';
    toast(userErrorMessage(error), true);
  }
}

async function loadRemainingProjects() {
  const generation = lobbyGeneration;
  state.projectsLoadingMore = true;
  lobbyRetry = false;
  syncLoadMoreProjectsButton();
  try {
    const ids = new Set(state.projects.map(p => p.id));
    while (state.projectsHasMore && lobbyExpanded) {
      const page = state.projectsPage + 1;
      const data = await api(`/projects?summary=1&page=${page}&limit=${PROJECT_SUMMARY_PAGE_SIZE}`);
      if (generation !== lobbyGeneration) return;
      for (const project of data.projects || []) {
        if (!ids.has(project.id)) { state.projects.push(project); ids.add(project.id); }
      }
      state.projectsPage = page;
      state.projectsHasMore = Boolean(data.hasMore);
    }
  } catch (error) {
    if (generation === lobbyGeneration) { lobbyRetry = true; toast(userErrorMessage(error), true); }
  } finally {
    if (generation === lobbyGeneration) { state.projectsLoadingMore = false; renderProjectBriefList(); }
  }
}

function toggleLobby() {
  if (state.projectsLoadingMore) return;
  lobbyExpanded = lobbyRetry || !lobbyExpanded;
  renderProjectBriefList();
  if (lobbyExpanded && state.projectsHasMore) loadRemainingProjects();
}

async function refreshProjectsAndWorkspace() {
  await Promise.all([
    refreshProjects(),
    refreshCreatorWorkspace(),
  ]);
}

let loadingDetail = null;
async function loadProjectDetail(projectId) {
  if (!projectId) return;
  const requestId = ++state.projectDetailRequest;
  el('projectDetail').innerHTML = '<p class="muted">正在加载故事内容...</p>';
  // The comment dialog can still mutate a thread while the detail view is reloading.
  const request = loadingDetail = {projectId, summaries: new Map()};
  let data;
  try { data = await api('/projects/' + encodeURIComponent(projectId)); }
  finally { if (loadingDetail === request) loadingDetail = null; }
  if (requestId !== state.projectDetailRequest || state.selectedProjectId !== projectId) return;
  const index = state.projects.findIndex((project) => project.id === projectId);
  if (!data.project) return;
  for (const line of data.project.continuations || []) {
    const updated = request.summaries.get(line.id);
    if (updated) Object.assign(line, updated);
  }
  if (index >= 0) state.projects[index] = data.project;
  else state.projects.push(data.project);
  renderProjectBriefList();
  renderSelectedProjectDetail();
}

function renderProjectBriefList() {
  const list = el('projectBriefList');
  const focusedId = document.activeElement?.dataset.projectBriefId;
  syncLoadMoreProjectsButton();
  const visible = lobbyExpanded ? state.projects : state.projects.slice(0, LOBBY_PREVIEW_SIZE);
  const selected = state.projects.find(p => p.id === state.selectedProjectId);
  if (!lobbyExpanded && selected && !visible.includes(selected)) visible[visible.length - 1] = selected;
  list.innerHTML = visible.map((p) => {
    const active = p.id === state.selectedProjectId;
    const st = projectStats(p);
    const parts = [`${st.segs} 段约 ${st.chars} 字`];
    if (p.status === 'completed') {
      parts.unshift('✅ 已完结');
    } else {
      parts.unshift('连载中');
      parts.push(p.currentWriterName ? '✍️ ' + p.currentWriterName : '虚位以待');
    }
    if (p.worldbookTitle) {
      parts.push('📖 ' + p.worldbookTitle);
    }
    return `
      <button class="project-brief ${active ? 'active' : ''}" type="button" aria-pressed="${active}" data-project-brief-id="${p.id}">
        <p class="project-brief-name">${p.isPinned ? '★ ' : ''}${escapeHtml(p.name)}</p>
        <p class="project-brief-meta">${escapeHtml(parts.join(' · '))}</p>
      </button>
    `;
  }).join('');

  list.querySelectorAll('[data-project-brief-id]').forEach((btn) => {
    if (btn.dataset.projectBriefId === focusedId) btn.focus({ preventScroll: true });
    btn.onclick = () => {
      const projectId = btn.getAttribute('data-project-brief-id');
      if (!projectId) return;
      if (!window.matchMedia('(min-width: 980px)').matches) {
        el('projectDetailTitle').focus({ preventScroll: true });
        el('projectDetailPanel').scrollIntoView({ block: 'start', behavior: 'instant' });
      }
      if (projectId === state.selectedProjectId) {
        const selected = state.projects.find((project) => project.id === projectId);
        if (Array.isArray(selected?.continuations)) return;
      }
      state.selectedProjectId = projectId;
      renderProjectBriefList();
      loadProjectDetail(projectId).catch((error) => {
        if (state.selectedProjectId !== projectId) return;
        el('projectDetail').innerHTML = '<p class="muted">故事内容加载失败，请稍后重试。</p>';
        toast(userErrorMessage(error), true);
      });
    };
  });
}

el('returnProjectList').onclick = () => {
  const selected = el('projectBriefList').querySelector('[aria-pressed="true"]');
  selected?.focus({ preventScroll: true });
  selected?.scrollIntoView({ block: 'center', behavior: 'instant' });
};

function countEffectiveChars(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

function projectStats(p) {
  if (!Array.isArray(p.continuations)) {
    return {
      segs: Number(p.continuationCount || 0),
      chars: Number(p.characterCount || 0),
      authors: Number(p.authorCount || 0),
    };
  }
  const lines = p.continuations || [];
  const chars = lines.reduce((sum, x) => sum + countEffectiveChars(x.content), 0);
  const authors = new Set(lines.map((x) => x.authorId || x.authorName)).size;
  return { segs: lines.length, chars, authors };
}

function escapeRegex(text) {
  return String(text || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileWorldbookMatcher(worldbook) {
  if (!worldbook || !Array.isArray(worldbook.entries) || !worldbook.entries.length) return null;
  if (worldbook._matcher !== undefined) return worldbook._matcher;
  const termToEntry = new Map();
  const terms = [];
  for (const entry of worldbook.entries) {
    const candidates = [entry.title, ...(Array.isArray(entry.keywords) ? entry.keywords : [])];
    for (const raw of candidates) {
      const term = String(raw || '').trim();
      if (term.length < 2) continue;
      const key = term.toLowerCase();
      if (!termToEntry.has(key)) {
        termToEntry.set(key, entry);
        terms.push(term);
      }
    }
  }
  if (!terms.length) {
    worldbook._matcher = null;
    return null;
  }
  terms.sort((a, b) => b.length - a.length);
  const regex = new RegExp(terms.map(escapeRegex).join('|'), 'gi');
  worldbook._matcher = { regex, termToEntry };
  return worldbook._matcher;
}

function highlightWorldbookTermsInElement(container, worldbook, onTermClick) {
  const matcher = compileWorldbookMatcher(worldbook);
  if (!matcher || !container) return;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const parent = node.parentElement;
      if (!parent || parent.closest('button, a, input, textarea, select, script, style')) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const textNodes = [];
  let cur;
  while ((cur = walker.nextNode())) textNodes.push(cur);

  for (const textNode of textNodes) {
    const str = textNode.nodeValue;
    matcher.regex.lastIndex = 0;
    let match = matcher.regex.exec(str);
    if (!match) continue;
    const frag = document.createDocumentFragment();
    let lastIndex = 0;
    while (match) {
      if (match.index > lastIndex) {
        frag.appendChild(document.createTextNode(str.slice(lastIndex, match.index)));
      }
      const matchedText = match[0];
      const entry = matcher.termToEntry.get(matchedText.toLowerCase());
      if (entry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wb-term';
        btn.dataset.entryId = entry.id;
        btn.title = `${WORLD_ENTRY_LABELS[entry.category] || '设定'} · ${entry.title}（点击查看）`;
        btn.textContent = matchedText;
        frag.appendChild(btn);
      } else {
        frag.appendChild(document.createTextNode(matchedText));
      }
      lastIndex = match.index + matchedText.length;
      match = matcher.regex.exec(str);
    }
    if (lastIndex < str.length) {
      frag.appendChild(document.createTextNode(str.slice(lastIndex)));
    }
    textNode.parentNode.replaceChild(frag, textNode);
  }

  if (typeof onTermClick === 'function' && !container.dataset.wbTermBound) {
    container.dataset.wbTermBound = '1';
    container.addEventListener('click', (event) => {
      const btn = event.target.closest('button.wb-term');
      if (!btn) return;
      onTermClick(btn.dataset.entryId);
    });
  }
}

function matchWorldbookEntriesInText(worldbook, text) {
  const matcher = compileWorldbookMatcher(worldbook);
  if (!matcher || !text) return [];
  const found = [];
  const seen = new Set();
  matcher.regex.lastIndex = 0;
  let match;
  while ((match = matcher.regex.exec(text))) {
    const entry = matcher.termToEntry.get(match[0].toLowerCase());
    if (entry && !seen.has(entry.id)) {
      seen.add(entry.id);
      found.push(entry);
    }
  }
  return found;
}

function relayReference(lines, worldbook = null) {
  const last = lines.length - 1;
  const hasWb = Boolean(worldbook);
  const wbRulesParts = hasWb ? [
    worldbook.premise ? `【世界前提】\n${worldbook.premise}` : '',
    worldbook.coreConflict ? `【核心冲突】\n${worldbook.coreConflict}` : '',
    worldbook.worldRules ? `【世界规则】\n${worldbook.worldRules}` : '',
  ].filter(Boolean) : [];
  return `<aside class="relay-reference" aria-label="上文参考">
    <button class="ghost relay-reference-toggle" type="button" aria-expanded="false" aria-controls="relayReferenceBody">${hasWb ? '查看上文与世界书' : '查看上文'}</button>
    <div class="relay-reference-body" id="relayReferenceBody">
      ${hasWb ? `
      <div class="relay-ref-tabs" role="tablist" aria-label="写作参考切换">
        <button type="button" class="relay-ref-tab active" role="tab" aria-selected="true" data-relay-tab="story">上文参考</button>
        <button type="button" class="relay-ref-tab" role="tab" aria-selected="false" data-relay-tab="worldbook">世界书正典 (${Number(worldbook.entryCount || 0)})</button>
      </div>` : ''}
      <div class="relay-story-body">
        ${lines.length ? `<label>上文段落<select aria-label="上文段落">${lines.map((line, i) =>
          `<option value="${i}" ${i === last ? 'selected' : ''}>第 ${i + 1} 段 · ${escapeHtml(line.authorName || '已删除用户')}</option>`
        ).join('')}</select></label>` : ''}
        <p class="relay-reference-text">${last < 0 ? '暂无上文。' : escapeHtml(lines[last].content)}</p>
      </div>
      ${hasWb ? `
      <div class="relay-wb-body hidden">
        <div class="relay-wb-section">
          <p class="relay-wb-section-title">本段草稿实时命中词条</p>
          <div class="js-relay-wb-matches"><p class="muted" style="margin:0;">输入正文时会自动浮现提及的人物、地点与规则。</p></div>
        </div>
        ${wbRulesParts.length ? `
        <div class="relay-wb-section">
          <p class="relay-wb-section-title">《${escapeHtml(worldbook.title)}》核心正典</p>
          <div class="relay-wb-rule">${escapeHtml(wbRulesParts.join('\n\n'))}</div>
        </div>` : ''}
        <div class="relay-wb-section">
          <p class="relay-wb-section-title">检索词条</p>
          <input type="search" class="js-relay-wb-search" placeholder="搜索人物、地点、规则..." style="margin-bottom:8px;" />
          <div class="js-relay-wb-all"></div>
        </div>
      </div>` : ''}
    </div>
  </aside>`;
}

function formatLockDeadline(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw.length >= 16 ? raw.slice(5, 16) : raw;
}

function renderWorldbookNameplate(p, isCreator) {
  const wb = p.worldbook;
  if (wb) {
    const metaParts = [
      wb.genre,
      wb.tone,
      `${Number(wb.entryCount || 0)} 条设定`,
      `${Number(wb.relationCount || 0)} 条关系`,
    ].filter(Boolean);
    const siblings = Array.isArray(wb.siblingProjects) ? wb.siblingProjects : [];
    if (siblings.length) metaParts.push(`同宇宙另 ${siblings.length} 部作品`);
    const pendingProposals = Number(wb.pendingProposalCount || 0);
    const canAdjustBinding = isCreator && !p.hasOtherAuthors;
    return `
    <section class="wb-nameplate" aria-label="关联世界书">
      <div class="wb-nameplate-head">
        <div class="wb-nameplate-title-group">
          <span class="wb-nameplate-label">世界观正典</span>
          <h4 class="wb-nameplate-title">《${escapeHtml(wb.title)}》</h4>
          <span class="wb-canon-pill ${wb.canonLocked ? '' : 'draft'}">
            ${wb.canonLocked ? '正典保护已生效' : '草稿期可改'}
          </span>
        </div>
      </div>
      ${wb.premise ? `<p class="wb-nameplate-premise">${escapeHtml(wb.premise)}</p>` : ''}
      <p class="wb-nameplate-meta">${escapeHtml(metaParts.join(' · '))}</p>
      <div class="wb-nameplate-actions">
        <button type="button" class="soft js-wb-open-drawer" data-tab="entries">翻阅世界书</button>
        ${wb.canEdit && pendingProposals > 0
          ? `<button type="button" class="soft wb-proposal-pill-btn js-wb-open-drawer" data-tab="proposals">审阅词条建议 (${pendingProposals})</button>`
          : !wb.canEdit
            ? '<button type="button" class="ghost js-wb-open-drawer" data-tab="proposals">提词条建议</button>'
            : ''}
        ${Number(wb.revisionsCount || 0) > 0
          ? `<button type="button" class="ghost js-wb-open-drawer" data-tab="revisions">修订史 (${Number(wb.revisionsCount)})</button>`
          : ''}
        ${siblings.length
          ? `<button type="button" class="ghost js-wb-open-drawer" data-tab="universe">同宇宙作品 (${siblings.length + 1})</button>`
          : ''}
        ${canAdjustBinding
          ? '<button type="button" class="ghost js-wb-toggle-rebind">更换/解绑</button>'
          : ''}
      </div>
      ${canAdjustBinding ? `
      <div class="wb-attach-row hidden js-wb-rebind-box">
        <select class="js-attach-wb-select" aria-label="选择要绑定的世界书">
          <option value="">解除绑定</option>
        </select>
        <button type="button" class="soft js-attach-wb-save">保存绑定</button>
      </div>` : ''}
    </section>`;
  }

  if (!isCreator) return '';
  return `
  <section class="wb-attach-bar" aria-label="挂载世界书">
    <strong class="action-heading" style="font-size:13px;">挂载世界书（可选）</strong>
    <div class="wb-attach-row">
      <select class="js-attach-wb-select" aria-label="选择要挂载的世界书">
        <option value="">正在读取你的世界书...</option>
      </select>
      <button type="button" class="soft js-attach-wb-save">挂载到本作</button>
      <a class="ghost wb-drawer-link-btn" href="worldbook.html">新建世界书</a>
    </div>
    ${p.hasOtherAuthors
      ? '<p class="wb-attach-warn">提示：本作已有其他作者续写。一次性补挂后将立即触发正典防篡改保护（不可再解绑或删除），并通知所有参与续写的作者。</p>'
      : '<p class="meta" style="margin:6px 0 0;">挂载后，正文中命中的词条将自动可点击查卡，续写时自动常驻世界观参考。</p>'}
  </section>`;
}

function renderProjectDetail(p) {
  const isCreator = state.user && p.creatorId === state.user.id;
  const isAdmin = state.user && state.user.role === 'admin';
  const holdByMe = state.user && p.currentWriterId === state.user.id;
  const canClaim = p.status === 'in_progress' && !p.currentWriterId;
  const canComplete = p.status === 'in_progress' && (isCreator || isAdmin);
  const canDeleteProject = isAdmin || isCreator;
  const canWrite = holdByMe && p.status === 'in_progress';
  const st = projectStats(p);
  const creatorName = escapeHtml(p.creatorName);
  const creatorLabel = p.creatorId
    ? `<button class="creator-link js-creator-profile" type="button" data-creator-id="${escapeHtml(p.creatorId)}">${creatorName}</button>`
    : creatorName;
  const lockDeadline = formatLockDeadline(p.lockExpiresAt);
  const timeoutHours = Number(p.writerLockTimeoutHours || 24);

  let penBanner = '';
  if (canWrite) {
    penBanner = lockDeadline
      ? `<p class="pen-banner">你正在执笔。若连续 ${timeoutHours} 小时无编辑将自动释放（当前保留至 ${escapeHtml(lockDeadline)}），草稿仍会保存在账号中。</p>`
      : `<p class="pen-banner">你正在执笔。若连续 ${timeoutHours} 小时无编辑将自动释放，草稿会自动保存。</p>`;
  } else if (p.status === 'in_progress' && p.currentWriterId) {
    penBanner = lockDeadline
      ? `<p class="pen-banner occupied">${escapeHtml(p.currentWriterName || '有人')} 正在执笔（若无更新最晚 ${escapeHtml(lockDeadline)} 自动释放）。</p>`
      : `<p class="pen-banner occupied">${escapeHtml(p.currentWriterName || '有人')} 正在执笔（超时无编辑将自动释放）。</p>`;
  }

  return `
  <article class="project" data-id="${p.id}">
    <div class="project-head">
      <h3 class="project-name">${p.isPinned ? '★ ' : ''}${escapeHtml(p.name)}</h3>
      <span class="badge">${p.status === 'completed' ? '已完成' : '进行中'}</span>
    </div>
    <p class="meta">创建者：${creatorLabel} · ${fmtTime(p.createdAt)}</p>
    <p class="stats-line">
      共 ${st.segs} 段 · 约 ${st.chars} 字 · ${st.authors} 位作者参与 ·
      ${Number(p.subscriberCount || 0)} 人追更
    </p>
    ${renderWorldbookNameplate(p, isCreator)}
    ${penBanner}

    <div class="row project-reading-actions">
      ${canWrite ? '<button class="js-focus-write" type="button">继续写作</button>' : ''}
      ${canClaim ? '<button class="js-claim" type="button">接力续写</button>' : ''}
      <button class="ghost js-reader" type="button">沉浸阅读</button>
      <section class="writing-menu">
        <div class="row">
          <button class="ghost js-collaboration" type="button">创作团队</button>
          ${!isCreator ? `<button class="ghost js-project-subscription" type="button">${p.isSubscribed ? '取消追更' : '追更作品'}</button>` : ''}
          ${canComplete ? '<button class="ghost js-complete" type="button">完成项目</button>' : ''}
          ${canDeleteProject ? '<button class="danger js-del-project" type="button">删除项目</button>' : ''}
          ${isAdmin && p.status === 'completed' ? '<button class="soft js-reopen" type="button">重新开放</button>' : ''}
        </div>
      </section>
    </div>

    <div>
      ${(p.continuations || []).map((line, i, arr) => {
        const canDeleteLine = isAdmin || (line.authorId === state.user.id && i === arr.length - 1);
        const canReviseLine = line.authorId === state.user.id;
        const revisionCount = Number(line.revisionCount || 0);
        return `
          <div class="line">
            <div class="line-head">
              ${line.authorId
                ? `<button class="creator-link js-creator-profile" type="button" data-creator-id="${escapeHtml(line.authorId)}">${escapeHtml(line.authorName)}</button>`
                : escapeHtml(line.authorName)}
              ${line.authorAward ? awardPillHtml(line.authorAward, 'author-award-pill') : ''}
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

              ${canDeleteLine
                ? `<button class="ghost js-del-line" type="button" data-line-id="${escapeHtml(line.id)}">删除这条续写</button>`
                : ''}
              </div>
            </section>
            ${paragraphDiscussion(p.id, line, i + 1)}
          </div>
        `;
      }).join('')}
    </div>

    ${canWrite ? `
    <dialog class="continuation-dialog" aria-labelledby="continuationTitle">
      <div class="focus-editor">
        <header class="focus-editor-head">
          <h2 id="continuationTitle">${escapeHtml(p.name)}</h2>
          <button class="ghost js-close-write" type="button">返回作品</button>
        </header>
        <div class="relay-layout">
          ${relayReference(p.continuations || [], p.worldbook || null)}
          <div class="relay-editor">
            <label class="relay-editor-label" for="relayContent">续写正文</label>
            <textarea id="relayContent" class="js-content" placeholder="接着上一段写下去…" autofocus></textarea>
            <div class="focus-editor-actions">
              <p class="word-count js-word-count">0 / 12000 字<span class="draft-tip js-draft-tip"></span> <button class="ghost js-retry-draft" type="button" hidden>重试读取</button></p>
              <div class="row continuation-buttons">
                <button class="js-submit" type="button">提交续写</button>
                <button class="ghost js-release-write" type="button">只移交续写权</button>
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

function renderSelectedProjectDetail() {
  const box = el('projectDetail');
  const selected = state.projects.find((p) => p.id === state.selectedProjectId);
  if (!selected) {
    box.innerHTML = '<p class="muted">请先从左侧选择一个项目。</p>';
    return;
  }
  if (!Array.isArray(selected.continuations)) {
    box.innerHTML = '<p class="muted">正在加载故事内容...</p>';
    return;
  }
  box.innerHTML = renderProjectDetail(selected);
  if (selected.worldbook && Array.isArray(selected.worldbook.entries) && selected.worldbook.entries.length) {
    box.querySelectorAll('.line-content').forEach((lineEl) => {
      highlightWorldbookTermsInElement(lineEl, selected.worldbook, (entryId) => {
        openWbTermPopover(selected.worldbook, entryId, selected.id);
      });
    });
  }
  mountParagraphTrees(box, selected.continuations);
  bindProjectActions(selected.id);
}

let retryVisibleContinuationDraft;
window.addEventListener('online', () => retryVisibleContinuationDraft?.());

function bindProjectActions(pid) {
  retryVisibleContinuationDraft = null;
  const card = document.querySelector('#projectDetail .project[data-id="' + pid + '"]');
  if (!card) return;
  const writingDialog = card.querySelector('.continuation-dialog');

    card.querySelectorAll('.js-creator-profile').forEach((button) => {
      button.onclick = () => openCommunityCreator(button.dataset.creatorId);
    });

    const collaborationBtn = card.querySelector('.js-collaboration');
    if (collaborationBtn) {
      collaborationBtn.onclick = () => openCollaboration(pid);
    }

    const currentProject = state.projects.find((item) => item.id === pid);
    card.querySelectorAll('.js-wb-open-drawer').forEach((btn) => {
      btn.onclick = () => {
        const proj = state.projects.find((item) => item.id === pid);
        if (proj?.worldbook) openWorldbookDrawer(proj, btn.dataset.tab || 'entries');
      };
    });

    const toggleRebindBtn = card.querySelector('.js-wb-toggle-rebind');
    const rebindBox = card.querySelector('.js-wb-rebind-box');
    const attachSelect = card.querySelector('.js-attach-wb-select');
    const attachSaveBtn = card.querySelector('.js-attach-wb-save');
    async function populateAttachSelect() {
      if (!attachSelect) return;
      try {
        const books = await loadMyWorldbooks();
        const currentWbId = currentProject?.worldbook?.id || '';
        const options = [
          `<option value="">${currentWbId ? '解除世界书绑定' : '选择你创建的世界书...'}</option>`,
          ...books.map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === currentWbId ? 'selected' : ''}>${escapeHtml(b.title)}${b.genre ? ' · ' + escapeHtml(b.genre) : ''}</option>`),
        ];
        attachSelect.innerHTML = options.join('');
      } catch {
        attachSelect.innerHTML = '<option value="">暂时无法读取世界书</option>';
      }
    }
    if (toggleRebindBtn && rebindBox) {
      toggleRebindBtn.onclick = () => {
        rebindBox.classList.toggle('hidden');
        if (!rebindBox.classList.contains('hidden')) populateAttachSelect();
      };
    } else if (attachSelect) {
      populateAttachSelect();
    }
    if (attachSaveBtn && attachSelect) {
      attachSaveBtn.onclick = async () => {
        const proj = state.projects.find((item) => item.id === pid);
        const chosenId = attachSelect.value || '';
        if (!proj?.worldbook && !chosenId) {
          toast('请先选择要挂载的世界书', true);
          return;
        }
        if (proj?.hasOtherAuthors && !proj?.worldbook && chosenId) {
          const ok = confirm('本作已有其他作者续写。补挂后该世界书将立即生效正典防篡改保护（不可再解绑或删除），并通知所有参与续写的作者。确定补挂吗？');
          if (!ok) return;
        }
        setButtonBusy(attachSaveBtn, true, '保存中...');
        try {
          await api('/projects/' + encodeURIComponent(pid) + '/worldbook', {
            method: 'POST',
            body: { worldbookId: chosenId },
          });
          state.myWorldbooks = null;
          await loadProjectDetail(pid);
          toast(chosenId ? '世界书已挂载到本作' : '已解除世界书绑定');
        } catch (error) {
          toast(userErrorMessage(error), true);
        } finally {
          setButtonBusy(attachSaveBtn, false);
        }
      };
    }

    const subscriptionBtn = card.querySelector('.js-project-subscription');
    if (subscriptionBtn) {
      subscriptionBtn.onclick = async () => {
        const project = state.projects.find((item) => item.id === pid);
        const subscribed = Boolean(project?.isSubscribed);
        setButtonBusy(
          subscriptionBtn,
          true,
          subscribed ? '取消中...' : '追更中...'
        );
        try {
          const data = await api(
            '/projects/' + encodeURIComponent(pid) + '/subscription',
            { method: subscribed ? 'DELETE' : 'POST' }
          );
          if (project) {
            project.isSubscribed = Boolean(data.isSubscribed);
            project.subscriberCount = Number(data.subscriberCount || 0);
          }
          communityLoaded.delete('activity');
          renderProjectBriefList();
          renderSelectedProjectDetail();
          toast(subscribed ? '已取消追更' : '已追更，更新会进入动态和创作通知');
        } catch (error) {
          setButtonBusy(subscriptionBtn, false);
          toast(userErrorMessage(error), true);
        }
      };
    }

    const reference = card.querySelector('.relay-reference');
    let scheduleRelayWbScan = null;
    if (reference) {
      const toggle = reference.querySelector('.relay-reference-toggle');
      const hasWb = Boolean(currentProject?.worldbook);
      toggle.onclick = () => {
        const expanded = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.textContent = expanded
          ? (hasWb ? '收起参考' : '收起上文')
          : (hasWb ? '查看上文与世界书' : '查看上文');
      };
      const select = reference.querySelector('select');
      const lines = currentProject?.continuations || [];
      if (select) select.onchange = () => {
        const text = reference.querySelector('.relay-reference-text');
        text.textContent = lines[select.selectedIndex]?.content || '';
        text.scrollTop = 0;
      };
      const refTabs = reference.querySelectorAll('[data-relay-tab]');
      const storyBody = reference.querySelector('.relay-story-body');
      const wbBody = reference.querySelector('.relay-wb-body');
      if (refTabs.length && storyBody && wbBody && currentProject?.worldbook) {
        const wb = currentProject.worldbook;
        const matchesBox = reference.querySelector('.js-relay-wb-matches');
        const allBox = reference.querySelector('.js-relay-wb-all');
        const searchInput = reference.querySelector('.js-relay-wb-search');
        const renderWbEntryMini = (entry, hit = false) => `
          <div class="relay-wb-entry-card ${hit ? 'hit' : ''}">
            <strong>${escapeHtml(WORLD_ENTRY_LABELS[entry.category] || '设定')} · ${escapeHtml(entry.title)}</strong>
            ${entry.keywords?.length ? `<span class="meta"> · ${escapeHtml(entry.keywords.join('、'))}</span>` : ''}
            <p>${escapeHtml(entry.content || '暂无详细说明')}</p>
          </div>`;
        const renderAllWbEntries = () => {
          if (!allBox) return;
          const q = String(searchInput?.value || '').trim().toLowerCase();
          const list = (wb.entries || []).filter((e) => !q ||
            String(e.title || '').toLowerCase().includes(q) ||
            String(e.content || '').toLowerCase().includes(q) ||
            (e.keywords || []).some((k) => String(k).toLowerCase().includes(q)));
          allBox.innerHTML = list.length
            ? list.slice(0, 40).map((e) => renderWbEntryMini(e, false)).join('')
            : '<p class="muted" style="margin:0;">没有匹配的设定条目。</p>';
        };
        const renderDraftHits = () => {
          if (!matchesBox) return;
          const draftText = card.querySelector('.js-content')?.value || '';
          const lastLine = lines.length ? lines[lines.length - 1].content : '';
          const hits = matchWorldbookEntriesInText(wb, draftText + '\n' + lastLine);
          matchesBox.innerHTML = hits.length
            ? hits.map((e) => renderWbEntryMini(e, true)).join('')
            : '<p class="muted" style="margin:0;">暂未命中词条；输入人物、地点或规则关键词将自动浮现。</p>';
        };
        let wbScanTimer = null;
        scheduleRelayWbScan = () => {
          clearTimeout(wbScanTimer);
          wbScanTimer = setTimeout(renderDraftHits, 250);
        };
        refTabs.forEach((tabBtn) => {
          tabBtn.onclick = () => {
            const target = tabBtn.dataset.relayTab;
            refTabs.forEach((b) => {
              const active = b.dataset.relayTab === target;
              b.classList.toggle('active', active);
              b.setAttribute('aria-selected', active ? 'true' : 'false');
            });
            storyBody.classList.toggle('hidden', target !== 'story');
            wbBody.classList.toggle('hidden', target !== 'worldbook');
            if (target === 'worldbook') {
              renderDraftHits();
              renderAllWbEntries();
            }
          };
        });
        if (searchInput) searchInput.addEventListener('input', renderAllWbEntries);
        renderDraftHits();
        renderAllWbEntries();
      }
    }

    card.querySelectorAll('.js-comment-line').forEach((button) => {
      button.onclick = () => openComments(pid, button.dataset.lineId, `第 ${button.dataset.seq} 段`);
    });
    card.querySelectorAll('.js-revise-line, .js-revision-history').forEach((button) => {
      button.onclick = () => openRevision(pid, button.dataset.lineId, button.classList.contains('js-revise-line'));
    });

    const claimBtn = card.querySelector('.js-claim');
    if (claimBtn) claimBtn.onclick = async () => {
      setButtonBusy(claimBtn, true, '正在接笔…');
      try {
        await api('/projects/' + pid + '/claim', { method: 'POST' });
        if (state.selectedProjectId === pid) state.focusWriteAfterRender = pid;
        await refreshProjectsAndWorkspace();
      } catch (e) {
        toast(userErrorMessage(e), true);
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
    let pendingDraft = null;
    let localCopySaved = false;
    let draftReady = false;
    let accountReadFailed = false;
    let cloudDraftTimer = null;
    let cloudDraftPromise = null;
    let cloudDraftQueued = false;
    let draftSubmitted = false;
    let draftRestoration;

    function draftEpoch(draft) {
      const direct = Number(draft?.updatedAtEpochMs || 0);
      if (direct > 0) return direct;
      const parsed = Date.parse(String(draft?.updatedAt || '').replace(' ', 'T') + '+08:00');
      return Number.isFinite(parsed) ? parsed : 0;
    }

    function normalizedContinuationDraft(draft) {
      return {
        content: String(draft?.content || ''),
        updatedAt: draft?.updatedAt || '',
        updatedAtEpochMs: Number(draft?.updatedAtEpochMs || 0),
        pendingSync: draft?.pendingSync === true,
      };
    }

    function currentContinuationDraft() {
      return normalizedContinuationDraft({
        content: contentEl?.value || '',
        updatedAtEpochMs: Date.now(),
      });
    }

    function hasContinuationDraft(draft) {
      return Boolean(draft?.content);
    }

    function continuationDraftFingerprint(draft) {
      return draft?.content || '';
    }

    function applyContinuationDraft(draft) {
      if (contentEl) contentEl.value = draft?.content || '';
      refreshWordCount();
    }

    function readContinuationDraft() {
      try {
        let raw = localStorage.getItem(draftKey);
        if (!raw) {
          raw = localStorage.getItem(legacyDraftKey);
          if (raw) {
            try {
              localStorage.setItem(draftKey, raw);
              localStorage.removeItem(legacyDraftKey);
            } catch { /* 迁移失败时保留原稿 */ }
          }
        }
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

    async function syncContinuationDraft() {
      clearTimeout(cloudDraftTimer);
      if (!pendingDraft || draftSubmitted || accountReadFailed || state.user?.id !== draftOwnerId || !card.isConnected) return;
      if (cloudDraftPromise) {
        cloudDraftQueued = true;
        return cloudDraftPromise;
      }

      const draft = pendingDraft;
      setContinuationDraftTip('正在同步…');
      cloudDraftPromise = api('/projects/' + pid + '/draft', {
        method: 'POST',
        body: { content: draft.content },
      }).then((data) => {
        if (draftSubmitted || pendingDraft !== draft || !card.isConnected || state.user?.id !== draftOwnerId) return;
        pendingDraft = null;
        retryDraftBtn.hidden = true;
        const saved = readContinuationDraft();
        if (!saved || draftEpoch(saved) < draftEpoch(draft) ||
            continuationDraftFingerprint(saved) === continuationDraftFingerprint(draft)) {
          storeContinuationDraft(data.draft ? normalizedContinuationDraft(data.draft) : null);
        }
        setContinuationDraftTip(data.draft ? '已同步到账号' : '账号草稿已清除');
      }).catch(() => {
        if (draftSubmitted || pendingDraft !== draft) return;
        retryDraftBtn.hidden = false;
        retryDraftBtn.textContent = '重试同步';
        setContinuationDraftTip(localCopySaved
          ? '已保存在本机，账号尚未同步' : '本机和账号均未保存，请保留此页并复制正文');
      }).finally(() => {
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
    }

    async function restoreContinuationDraft() {
      const saved = readContinuationDraft();
      let localDraft = pendingDraft || saved;
      if (!pendingDraft) localCopySaved = Boolean(saved);
      clearTimeout(cloudDraftTimer);
      if (localDraft) applyContinuationDraft(localDraft);
      enableContinuationEditing(false);
      retryDraftBtn.hidden = true;
      retryDraftBtn.textContent = '重试读取';
      setContinuationDraftTip('正在读取草稿…');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const data = await api('/projects/' + pid + '/draft', { signal: controller.signal });
        if (!card.isConnected || state.user?.id !== draftOwnerId) return;
        accountReadFailed = false;
        if (!pendingDraft || localCopySaved) localDraft = readContinuationDraft();
        const cloudDraft = data.draft ? normalizedContinuationDraft(data.draft) : null;
        const useLocal = localDraft && (
          !cloudDraft || draftEpoch(localDraft) > draftEpoch(cloudDraft) ||
          (localDraft.pendingSync && draftEpoch(localDraft) === draftEpoch(cloudDraft))
        );
        if (useLocal && continuationDraftFingerprint(localDraft) !== continuationDraftFingerprint(cloudDraft)) {
          pendingDraft = localDraft;
          applyContinuationDraft(localDraft);
          syncContinuationDraft();
        } else {
          pendingDraft = null;
          applyContinuationDraft(cloudDraft);
          storeContinuationDraft(cloudDraft);
          setContinuationDraftTip(cloudDraft ? '已恢复账号草稿' : '草稿会自动保存');
        }
        enableContinuationEditing(true);
      } catch {
        accountReadFailed = true;
        retryDraftBtn.hidden = false;
        if (localDraft) {
          enableContinuationEditing(true);
          setContinuationDraftTip(localCopySaved ? '已恢复本机草稿，账号暂未连接' : '本机和账号均未保存，请保留此页并复制正文');
          if (localDraft.pendingSync) pendingDraft = localDraft;
        } else {
          setContinuationDraftTip('暂时无法读取账号草稿');
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    function refreshWordCount() {
      if (!wordCountEl || !contentEl) return;
      const n = countEffectiveChars(contentEl.value);
      wordCountEl.firstChild.textContent = n + ' / 12000 字';
      wordCountEl.classList.toggle('warn', n > 10000 && n <= 12000);
      wordCountEl.classList.toggle('over', n > 12000);
    }

    function markContinuationDraftChanged() {
      if (!draftReady || draftSubmitted) return;
      pendingDraft = currentContinuationDraft();
      pendingDraft.pendingSync = true;
      localCopySaved = storeContinuationDraft(pendingDraft);
      setContinuationDraftTip(localCopySaved ? '已保存在本机' : '本机保存失败，等待账号同步');
      scheduleContinuationDraft();
    }

    if (contentEl && !contentEl.disabled) {
      contentEl.addEventListener('input', () => {
        refreshWordCount();
        if (scheduleRelayWbScan) scheduleRelayWbScan();
        markContinuationDraftChanged();
      });
      contentEl.addEventListener('blur', () => {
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
      draftRestoration = restoreContinuationDraft();
    }
    refreshWordCount();

    if (writingDialog) {
      const openWriting = () => {
        writingDialog.showModal();
        contentEl.focus();
      };
      card.querySelector('.js-focus-write').onclick = openWriting;
      card.querySelector('.js-close-write').onclick = () => {
        if (!draftSubmitted) writingDialog.close();
      };
      writingDialog.addEventListener('cancel', (event) => {
        if (draftSubmitted) event.preventDefault();
      });
      writingDialog.addEventListener('close', () => {
        if (pendingDraft && !draftSubmitted) syncContinuationDraft();
      });
      if (state.focusWriteAfterRender === pid) {
        state.focusWriteAfterRender = null;
        openWriting();
      }
    }

    const submitBtn = card.querySelector('.js-submit');
    const releaseBtn = card.querySelector('.js-release-write');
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
      if (releaseOnly && accountReadFailed) {
        toast('请先重试读取账号草稿，再移交续写权', true);
        return;
      }
      if (releaseOnly && hasContinuationDraft(draft)) {
        toast('请先清空正文，再移交续写权', true);
        return;
      }
      setButtonBusy(submitBtn, true, '正在提交…');
      enableContinuationEditing(false);
      try {
        draftSubmitted = true;
        if (cloudDraftTimer) clearTimeout(cloudDraftTimer);
        if (cloudDraftPromise) await cloudDraftPromise;
        if (releaseOnly && pendingDraft) {
          await api('/projects/' + pid + '/draft', { method: 'POST', body: { content: '' } });
        }
        const contRes = await api('/projects/' + pid + '/continue', {
          method: 'POST',
          body: { content },
        });
        try { localStorage.removeItem(draftKey); } catch { /* 忽略 */ }
        writingDialog.close();
        const submittedProj = state.projects.find((item) => item.id === pid);
        if (Array.isArray(contRes?.newlyUnlockedAwards) && contRes.newlyUnlockedAwards.length) {
          announceUnlockedAwards(contRes.newlyUnlockedAwards);
        } else if (!releaseOnly && submittedProj?.worldbook && !submittedProj.worldbook.canEdit) {
          toast('续写已提交！若新写了关键设定，可在顶部铭牌提交词条补充建议');
        } else {
          toast(releaseOnly ? '已移交续写权' : '续写已提交，续写权已移交');
        }
        refreshProjectsAndWorkspace().catch(() => toast('已提交，刷新页面可查看最新作品', true));
      } catch (e) {
        draftSubmitted = false;
        scheduleContinuationDraft();
        toast(userErrorMessage(e), true);
      } finally {
        if (!draftSubmitted) {
          setButtonBusy(submitBtn, false);
          enableContinuationEditing(true);
        }
      }
    }
    if (submitBtn) submitBtn.onclick = () => submitContinuation();
    if (releaseBtn) releaseBtn.onclick = () => submitContinuation(true);

    const completeBtn = card.querySelector('.js-complete');
    if (completeBtn) completeBtn.onclick = async () => {
      try {
        await api('/projects/' + pid + '/complete', { method: 'POST' });
        toast('项目已完成');
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(userErrorMessage(e), true); }
    };

    const delBtn = card.querySelector('.js-del-project');
    if (delBtn) delBtn.onclick = async () => {
      if (!confirm('确认删除该项目？')) return;
      try {
        await api('/projects/' + pid, { method: 'DELETE' });
        toast('项目已删除');
        if (state.selectedProjectId === pid) state.selectedProjectId = null;
        await refreshProjectsAndWorkspace();
        if (state.user.role === 'admin') await refreshAdminData();
      } catch (e) { toast(userErrorMessage(e), true); }
    };

    const reopenBtn = card.querySelector('.js-reopen');
    if (reopenBtn) reopenBtn.onclick = async () => {
      try {
        await api('/projects/' + pid + '/reopen', { method: 'POST' });
        toast('项目已重新开放');
        await refreshProjectsAndWorkspace();
        await refreshAdminData();
      } catch (e) { toast(userErrorMessage(e), true); }
    };

    const readerBtn = card.querySelector('.js-reader');
    if (readerBtn) readerBtn.onclick = () => openReader(pid);

    card.querySelectorAll('.js-del-line').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.lineId;
        try {
          await api('/continuations/' + id, { method: 'DELETE' });
          toast('续写已删除');
          await refreshProjectsAndWorkspace();
        } catch (e) { toast(userErrorMessage(e), true); }
      };
    });
}

function continuationPath(projectId, continuationId) {
  return '/projects/' + encodeURIComponent(projectId) + '/continuations/' + encodeURIComponent(continuationId);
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
    const tree = indexComments(roots.flatMap(root => [root, ...(root.replyPreview || [])]), true);
    tree.rootCount = line.rootCommentCount ?? roots.length;
    renderCommentTree(panel.querySelector('[data-thread-tree]'), tree);
  }
}

el('projectDetail').addEventListener('click', event => {
  const panel = event.target.closest('[data-thread-line]');
  if (!panel) return;
  const {threadProject: pid, threadLine: cid} = panel.dataset;
  if (event.target.closest('[data-thread-retry]')) return refreshThread(pid, cid);
  const excerpt = event.target.closest('[data-comment-open]');
  if (excerpt) return openComments(pid, cid, '', '', '', excerpt.dataset.commentOpen);
  const del = event.target.closest('[data-comment-delete]');
  if (del) return deleteThreadComment(pid, cid, del, panel.querySelector('[data-thread-error]'));
  const reply = event.target.closest('[data-comment-reply]');
  if (reply) openComments(pid, cid, '', '', reply.dataset.commentReply);
});

function setCommentReply(view, comment) {
  view.parentId = comment?.id || '';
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
  if (view.revealId) {
    el('continuationComments').querySelector(`[data-comment-id="${CSS.escape(view.revealId)}"]`)?.scrollIntoView({block:'nearest'});
    view.revealId = '';
  }
  if (view.parentId && (!byId.has(view.parentId) || byId.get(view.parentId).deleted)) setCommentReply(view, null);
  if (view.initialReplyId) {
    const reply = byId.get(view.initialReplyId);
    setCommentReply(view, reply?.deleted ? null : reply);
    view.initialReplyId = '';
  }

  el('continuationCommentsStatus').textContent = count ? `${count} 条评论` : '暂无评论，写下第一条吧。';
  el('retryContinuationComments').hidden = true;
  el('continuationCommentForm').hidden = false;
}

const deletingComments = new Set();
async function deleteThreadComment(pid, cid, button, status) {
  const path = continuationPath(pid, cid) + '/comments/' + encodeURIComponent(button.dataset.commentDelete);
  if (deletingComments.has(path) || !confirm('删除这条评论？已有回复会保留。')) return;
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
  job.promise = api(url).then(({comments}) => {
    if (!current()) return;
    const tree = indexComments(comments);
    const summary = summarizeComments(tree);
    if (loadingDetail?.projectId === pid && (afterWrite || loadingDetail.summaries.has(cid))) {
      loadingDetail.summaries.set(cid, summary);
    }
    const line = state.projects.find(item => item.id === pid)?.continuations?.find(item => item.id === cid);
    if (line) Object.assign(line, summary);
    for (const panel of panels()) {
      panel.querySelector('[data-thread-count]').textContent = summary.commentCount ? `${summary.commentCount} 条评论` : '';
      panel.querySelector('[data-thread-error]').replaceChildren();
      renderCommentTree(panel.querySelector('[data-thread-tree]'), tree);
      panel.hidden = summary.commentCount === 0 && tree.roots.length === 0;
    }
    if (activeDialog()) renderComments(commentView, tree, summary.commentCount);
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

function openComments(projectId, continuationId, label = '', legacyId = '', initialReplyId = '', revealId = '') {
  const view = { projectId, continuationId, legacyId, initialReplyId, revealId, parentId: '', saving: false };
  commentView = view;
  commentTrees.delete(el('continuationComments'));
  el('continuationCommentsTitle').textContent = label ? label + ' · 评论' : '段落评论';
  el('continuationComments').replaceChildren();
  el('continuationCommentContent').value = '';
  el('continuationCommentContent').disabled = false;
  el('continuationCommentForm').hidden = true;
  setButtonBusy(el('postContinuationComment'), false);
  setCommentReply(view, null);
  if (!commentsDialog.open) commentsDialog.showModal();
  return loadComments(view);
}
commentsDialog.addEventListener('close', () => { if (!commentsDialog.open) commentView = null; });
el('retryContinuationComments').onclick = () => commentView && loadComments(commentView);
el('cancelCommentReply').onclick = () => { if (commentView && !commentView.saving) setCommentReply(commentView, null); };
el('continuationCommentForm').onsubmit = async (event) => {
  event.preventDefault();
  const view = commentView;
  const input = el('continuationCommentContent');
  const content = input.value.trim();
  if (!view || !currentComments(view) || view.saving || !view.continuationId) return;
  if (!content) { input.focus(); el('continuationCommentsStatus').textContent = '请先填写评论内容。'; return; }
  const button = el('postContinuationComment');
  view.saving = input.disabled = true;
  setButtonBusy(button, true, '发布中…');
  try {
    const body = view.parentId ? { content, parentId: view.parentId } : { content };
    await api(continuationPath(view.projectId, view.continuationId) + '/comments', { method: 'POST', body });
    if (currentComments(view)) {
      input.value = '';
      setCommentReply(view, null);
    }
    await refreshThread(view.projectId, view.continuationId, true);
  } catch (error) {
    if (currentComments(view)) el('continuationCommentsStatus').textContent = '评论发布失败：' + userErrorMessage(error);
  } finally {
    if (currentComments(view)) {
      view.saving = input.disabled = false;
      setButtonBusy(button, false);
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

async function openRevision(projectId, continuationId, editing = false) {
  const view = { path: continuationPath(projectId, continuationId) + '/revisions', projectId, continuationId, editing };
  revisionView = view;
  el('revisionEditor').classList.add('hidden');
  el('revisionContent').value = el('revisionNote').value = '';
  el('revisionHistory').replaceChildren();
  el('revisionTitle').textContent = editing ? '修订正文' : '版本历史';
  el('revisionMeta').textContent = '';
  el('revisionLoading').textContent = '正在读取版本…';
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
    if (canEdit) {
      el('revisionContent').value = data.currentContent;
      const revLen = countEffectiveChars(data.currentContent);
      el('revisionContentCount').textContent = revLen + ' / 12000 字';
      el('revisionContentCount').classList.toggle('warn', revLen > 10000 && revLen <= 12000);
      el('revisionContentCount').classList.toggle('over', revLen > 12000);
    }
    renderRevisionHistory(view, data);
  } catch (error) {
    if (!currentRevision(view)) return;
    el('revisionLoading').textContent = '版本加载失败：' + userErrorMessage(error);
    el('retryRevision').hidden = false;
  }
}

el('closeRevision').onclick = () => revisionDialog.close();
revisionDialog.addEventListener('close', () => { if (!revisionDialog.open) revisionView = null; });
el('retryRevision').onclick = () => {
  const view = revisionView;
  if (view && (!view.data || confirm('重新加载将替换编辑框中的内容，是否继续？'))) {
    openRevision(view.projectId, view.continuationId, view.editing);
  }
};
el('revisionContent').addEventListener('input', () => {
  const revLen = countEffectiveChars(el('revisionContent').value);
  const node = el('revisionContentCount');
  node.textContent = revLen + ' / 12000 字';
  node.classList.toggle('warn', revLen > 10000 && revLen <= 12000);
  node.classList.toggle('over', revLen > 12000);
});
el('saveRevision').onclick = async () => {
  const view = revisionView;
  if (!view?.editing || !currentRevision(view) || !view.data?.canEdit || view.data.authorId !== state.user?.id || view.saving) return;
  const content = el('revisionContent').value.trim();
  const note = el('revisionNote').value.trim();
  if (!content || !note) {
    el('revisionLoading').textContent = !content ? '修订后的正文不能为空。' : '请填写本次修改说明。';
    return;
  }
  view.saving = true;
  const button = el('saveRevision');
  setButtonBusy(button, true, '保存中…');
  try {
    const revRes = await api(view.path, { method: 'POST', body: { content, note, baseRevisionCount: view.data.revisionCount } });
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
    el('revisionLoading').textContent = '保存失败：' + userErrorMessage(error);
    el('retryRevision').hidden = false;
  } finally {
    if (currentRevision(view)) { view.saving = false; setButtonBusy(button, false); }
  }
};

async function openNotificationTarget(message) {
  if (!message) return;
  const navigationId = (openNotificationTarget.requestId || 0) + 1;
  openNotificationTarget.requestId = navigationId;
  if (!message.isRead) {
    await api('/messages/' + encodeURIComponent(message.id) + '/read', {
      method: 'POST',
    });
    message.isRead = true;
    if (navigationId !== openNotificationTarget.requestId) return;
  }
  refreshUnreadDot().catch(() => {});
  refreshCreatorWorkspace().catch(() => {});

  const action = message.action || '';
  const projectId = message.projectId || '';
  if (!action) {
    if (navigationId !== openNotificationTarget.requestId) return;
    await openMessageCenter(true, true);
    return;
  }

  if (navigationId !== openNotificationTarget.requestId) return;
  closeMessageModal();
  state.canCloseMessageModal = true;
  if (action === 'community') {
    communityLoaded.delete('activity');
    openCommunity('activity');
    return;
  }
  if (action === 'awards') {
    openWritingAwardsModal();
    return;
  }
  if (action === 'worldbook') {
    if (projectId) {
      if (!state.projects.some((project) => project.id === projectId)) {
        await refreshProjects();
      }
      state.selectedProjectId = projectId;
      renderProjectBriefList();
      await loadProjectDetail(projectId);
      const proj = state.projects.find((project) => project.id === projectId);
      if (proj?.worldbook) {
        openWorldbookDrawer(proj, message.kind === 'worldbook_proposal' ? 'proposals' : 'revisions');
        return;
      }
    }
    if (message.targetId) {
      location.href = './worldbook.html?book=' + encodeURIComponent(message.targetId);
      return;
    }
  }
  if (!projectId) {
    await openMessageCenter(true, true);
    return;
  }
  if (action === 'comments' || action === 'reviews') {
    if (!message.targetId) throw new Error('通知缺少段落信息。');
    return action === 'comments'
      ? openComments(projectId, message.targetId)
      : openComments(projectId, '', '', message.targetId);
  }
  if (action === 'revisions' && message.targetId) {
    openRevision(projectId, message.targetId);
    return;
  }
  if (!state.projects.some((project) => project.id === projectId)) {
    await refreshProjects();
  }
  state.selectedProjectId = projectId;
  renderProjectBriefList();
  await loadProjectDetail(projectId);
  el('projectDetailPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function openMessageModal() {
  const modal = el('msgModal');
  modal.classList.add('show');
  modal.setAttribute('aria-hidden', 'false');
}

function closeMessageModal() {
  const modal = el('msgModal');
  if (!modal.classList.contains('show')) return;
  modal.classList.remove('show');
  modal.setAttribute('aria-hidden', 'true');
}

async function openMessageCenter(forceOpen) {
  state.canCloseMessageModal = true;
  el('closeMsg').disabled = false;
  if (forceOpen) {
    openMessageModal();
  }

  const data = await api('/messages');
  state.messages = Array.isArray(data.messages) ? data.messages : [];
  const list = el('msgList');
  const lockTip = el('msgLockTip');
  lockTip.classList.add('hidden');

  if (!state.messages.length) {
    list.innerHTML = '<p class="muted">暂无消息。</p>';
  } else {
    list.innerHTML = state.messages.map((message) => {
      const actionable = message.action === 'community' ||
        (message.action === 'worldbook' && Boolean(message.projectId || message.targetId)) ||
        (message.projectId &&
          ['project', 'comments', 'reviews', 'revisions']
            .includes(message.action));
      return `
      <article class="notification" data-kind="${escapeHtml(message.kind || 'system')}">
        <div class="notification-head">
          <strong>${escapeHtml(message.title || message.kindLabel || '创作通知')}</strong>
          <span class="badge">${escapeHtml(message.kindLabel || '通知')}</span>
        </div>
        <p class="meta">
          ${escapeHtml(message.senderName || '系统')} · ${fmtTime(message.createdAt)}
          ${message.projectName ? ` · 《${escapeHtml(message.projectName)}》` : ''}
          ${message.isRead ? ' · 已读' : ' · 未读'}
        </p>
        <p class="line-content">${escapeHtml(message.content)}</p>
        ${actionable ? `
          <div class="notification-actions">
            <button type="button" data-message-action="${escapeHtml(message.id)}">
              ${escapeHtml(message.actionLabel || '打开')}
            </button>
          </div>
        ` : ''}
      </article>
    `;
    }).join('');
    list.querySelectorAll('[data-message-action]').forEach((button) => {
      button.onclick = () => {
        const message = state.messages.find(
          (item) => item.id === button.dataset.messageAction
        );
        openNotificationTarget(message).catch((error) => toast(userErrorMessage(error), true));
      };
    });
  }
}

async function refreshAdminData() {
  const usersResp = await api('/admin/users');
  const projectsResp = await api('/admin/projects');
  state.users = usersResp.users || [];
  state.adminProjects = projectsResp.projects || [];

  const currentSelected = state.selectedTargetUserId;
  const target = el('msgTarget');
  target.innerHTML = state.users
    .filter((u) => u.role !== 'admin')
    .map((u) => `<option value="${u.id}">${escapeHtml(u.username)}（项目 ${u.project_count}）</option>`)
    .join('');

  if (currentSelected && state.users.some((u) => u.id === currentSelected && u.role !== 'admin')) {
    target.value = currentSelected;
  }
  state.selectedTargetUserId = target.value || null;

  el('adminUsers').innerHTML = state.users.map((u) => `
    <div class="project">
      <p class="line-content"><strong>${escapeHtml(u.username)}</strong> · ${escapeHtml(u.role)} · 项目数：${u.project_count}</p>
      <p class="meta">创建于 ${fmtTime(u.created_at)}</p>
      ${u.role === 'admin' ? '' : `<button class="danger js-admin-del-user" data-id="${u.id}">删除账号</button>`}
    </div>
  `).join('') || '<p class="muted">暂无用户</p>';

  el('adminProjects').innerHTML = state.adminProjects.map((p) => `
    <div class="project">
      <p class="line-content"><strong>${p.is_pinned ? '★ ' : ''}${escapeHtml(p.name)}</strong> · ${p.status === 'completed' ? '已完成' : '进行中'} ${p.is_pinned ? '· 已置顶' : ''}</p>
      <p class="meta">创建者：${escapeHtml(p.creator_name || '已删除用户')} · 当前续写权：${escapeHtml(p.writer_name || '无人持有')} · ${fmtTime(p.created_at)}</p>
      <div class="row">
        <button class="danger js-admin-del-project" data-id="${p.id}">强制删除</button>
        <button class="soft js-admin-complete" data-id="${p.id}">强制完成</button>
        <button class="soft js-admin-reopen" data-id="${p.id}">重新开放</button>
        <button class="soft js-admin-release-writer" data-id="${p.id}" ${p.current_writer_id ? '' : 'disabled'}>释放续写权</button>
        <button class="soft js-admin-pin" data-id="${p.id}" ${p.is_pinned ? 'disabled' : ''}>置顶</button>
        <button class="soft js-admin-unpin" data-id="${p.id}" ${p.is_pinned ? '' : 'disabled'}>取消置顶</button>
      </div>
    </div>
  `).join('') || '<p class="muted">暂无项目</p>';

  document.querySelectorAll('.js-admin-del-user').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('确认删除该账号？')) return;
      try {
        await api('/admin/users/' + btn.dataset.id, { method: 'DELETE' });
        toast('账号已删除');
        await refreshAdminData();
      } catch (e) { toast(userErrorMessage(e), true); }
    };
  });

  document.querySelectorAll('.js-admin-del-project').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('确认强制删除该项目？')) return;
      try {
        await api('/admin/projects/' + btn.dataset.id, { method: 'DELETE' });
        toast('项目已强制删除');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(userErrorMessage(e), true); }
    };
  });

  document.querySelectorAll('.js-admin-complete').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/complete', { method: 'POST' });
        toast('项目已强制完成');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(userErrorMessage(e), true); }
    };
  });

  document.querySelectorAll('.js-admin-reopen').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/reopen', { method: 'POST' });
        toast('项目已重新开放');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(userErrorMessage(e), true); }
    };
  });

  document.querySelectorAll('.js-admin-release-writer').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/release-writer', { method: 'POST' });
        toast('已强制释放续写权，并已通知对应用户');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(userErrorMessage(e), true); }
    };
  });

  document.querySelectorAll('.js-admin-pin').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/pin', { method: 'POST' });
        toast('项目已置顶');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(userErrorMessage(e), true); }
    };
  });

  document.querySelectorAll('.js-admin-unpin').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/unpin', { method: 'POST' });
        toast('项目已取消置顶');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(userErrorMessage(e), true); }
    };
  });
}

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
    <article class="collaboration-request">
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

// ===== 创作者社区 =====
const COMMUNITY_TABS = new Set(['discover', 'activity', 'profile']);
const CREATOR_STATUS_CLASSES = new Set(['open', 'selective', 'unavailable']);
let communityTab = 'discover';
let communityCreators = [];
let communityRecruitments = [];
let communitySubscriptions = [];
let communityProfile = null;
let communityDetail = null;
let communityCollaboration = null;
let communityCreatorsRequestId = 0;
let communityRecruitmentsRequestId = 0;
let communityFeedRequestId = 0;
let communitySubscriptionsRequestId = 0;
let communityDetailRequestId = 0;
let communityCollaborationRequestId = 0;
const communityLoaded = new Set();

function normalizeCommunityTab(tab) {
  if (COMMUNITY_TABS.has(tab)) return tab;
  if (tab === 'feed' || tab === 'subscriptions') return 'activity';
  return 'discover';
}

function creatorStatusClass(value) {
  return CREATOR_STATUS_CLASSES.has(value) ? value : 'open';
}

function creatorInitial(profile) {
  return String(profile?.displayName || profile?.username || '创').trim().slice(0, 1) || '创';
}

function creatorStatsHtml(profile) {
  const stats = profile?.stats || {};
  const streakPart = Number(stats.currentStreak || 0) > 0
    ? `<span class="creator-stat"><strong>${Number(stats.currentStreak)}</strong>天连更</span>`
    : '';
  return `
    <div class="creator-stats">
      <span class="creator-stat"><strong>${formatWordNumber(stats.words || 0)}</strong>字</span>
      <span class="creator-stat"><strong>${Number(stats.projects || 0)}</strong>作品</span>
      <span class="creator-stat"><strong>${Number(stats.contributions || 0)}</strong>段落</span>
      ${streakPart}
      <span class="creator-stat"><strong>${Number(stats.followers || 0)}</strong>关注者</span>
    </div>
  `;
}

function creatorSpecialtiesHtml(profile) {
  const specialties = Array.isArray(profile?.specialties) ? profile.specialties : [];
  return specialties.length
    ? specialties.map((item) => `<span class="creator-specialty">${escapeHtml(item)}</span>`).join('')
    : '<span class="meta">尚未填写擅长方向</span>';
}

function creatorCardHtml(profile, options = {}) {
  const detail = Boolean(options.detail);
  const actions = [];
  if (!detail) {
    actions.push(
      `<button class="ghost js-community-detail" type="button" data-creator-id="${escapeHtml(profile.id)}">查看主页</button>`
    );
  }
  if (profile.isSelf) {
    actions.push('<button class="soft js-community-edit-profile" type="button">编辑名片</button>');
  } else {
    actions.push(
      `<button class="${profile.isFollowing ? 'ghost' : ''} js-community-follow" type="button" ` +
      `data-creator-id="${escapeHtml(profile.id)}" data-following="${profile.isFollowing ? '1' : '0'}">` +
      `${profile.isFollowing ? '已关注' : '关注'}</button>`
    );
  }
  return `
    <article class="creator-card">
      <div class="creator-card-head">
        <div class="creator-identity">
          <span class="creator-avatar" aria-hidden="true">${escapeHtml(creatorInitial(profile))}</span>
          <div>
            <div class="creator-name-row">
              <h3 class="creator-name">${escapeHtml(profile.displayName || profile.username)}</h3>
              ${profile.equippedAward ? awardPillHtml(profile.equippedAward) : ''}
            </div>
            <p class="meta creator-handle">@${escapeHtml(profile.username)}</p>
          </div>
        </div>
      </div>
      <p class="creator-bio">${escapeHtml(profile.bio || '还没有填写个人简介。')}</p>
      <div class="creator-specialties">${creatorSpecialtiesHtml(profile)}</div>
      ${creatorStatsHtml(profile)}
      <div class="creator-actions">${actions.join('')}</div>
    </article>
  `;
}

function communityActivitiesHtml(activities, includeActor = true) {
  if (!Array.isArray(activities) || !activities.length) {
    return '<p class="community-empty">这里还没有创作动态。</p>';
  }
  return activities.map((item) => `
    <article class="community-activity">
      <div class="community-activity-head">
        <div>
          ${includeActor
            ? `<button class="creator-link js-community-detail" type="button" data-creator-id="${escapeHtml(item.actorId)}">${escapeHtml(item.actorName)}</button>`
            : `<strong>${escapeHtml(item.actorName)}</strong>`}
          <span class="meta"> · ${fmtTime(item.createdAt)}</span>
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

function bindCommunityActions(root) {
  root.querySelectorAll('.js-community-detail').forEach((button) => {
    button.onclick = () => showCommunityCreator(button.dataset.creatorId);
  });
  root.querySelectorAll('.js-community-edit-profile').forEach((button) => {
    button.onclick = () => setCommunityTab('profile');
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
      openCollaboration(projectId, 'team');
    };
  });
  root.querySelectorAll('.js-community-apply').forEach((button) => {
    button.onclick = () => showRecruitmentApplicationForm(
      button.dataset.projectId,
      button
    );
  });
  root.querySelectorAll('.js-community-invite').forEach((button) => {
    button.onclick = () => showCommunityInviteForm(button.dataset.creatorId, button);
  });
}

function renderCommunityCreators() {
  const root = el('communityCreators');
  root.innerHTML = communityCreators.length
    ? communityCreators.map((profile) => creatorCardHtml(profile)).join('')
    : '<p class="community-empty">没有找到匹配的创作者。</p>';
  bindCommunityActions(root);
}

async function loadCommunityCreators(query = el('communitySearch').value.trim()) {
  const requestId = ++communityCreatorsRequestId;
  el('communityLoading').textContent = '正在读取创作者社区...';
  el('communityLoading').classList.remove('hidden');
  try {
    const data = await api('/community/creators?query=' + encodeURIComponent(query));
    if (requestId !== communityCreatorsRequestId) return;
    communityCreators = Array.isArray(data.creators) ? data.creators : [];
    communityLoaded.add('discover');
    renderCommunityCreators();
  } finally {
    if (requestId === communityCreatorsRequestId) el('communityLoading').classList.add('hidden');
  }
}

function communityRecruitmentCardHtml(item) {
  const roles = Array.isArray(item.roles) && item.roles.length
    ? item.roles
    : ['协作者'];
  let statusAction = '';
  let viewerState = '';
  if (item.canManage) {
    viewerState = item.isOwner ? ' · 我发起的招募' : ' · 可管理招募';
    statusAction = '<button class="ghost js-community-recruitment-room" type="button" ' +
      `data-project-id="${escapeHtml(item.projectId)}">管理招募</button>`;
  } else if (item.isTeamMember) {
    viewerState = ' · 你已在团队';
    statusAction = '<button class="ghost js-community-recruitment-room" type="button" ' +
      `data-project-id="${escapeHtml(item.projectId)}">已在团队 · 打开协作室</button>`;
  } else if (item.hasPendingApplication) {
    viewerState = ' · 申请待处理';
    statusAction = '<button class="ghost js-community-recruitment-room" type="button" ' +
      `data-project-id="${escapeHtml(item.projectId)}">查看招募</button>`;
  } else if (item.canApply) {
    statusAction = '<button class="soft js-community-apply" type="button" ' +
      `data-project-id="${escapeHtml(item.projectId)}">申请加入</button>`;
  } else {
    statusAction = '<button class="ghost js-community-recruitment-room" type="button" ' +
      `data-project-id="${escapeHtml(item.projectId)}">查看招募</button>`;
  }
  return `
    <article class="community-recruitment-card" data-recruitment-project="${escapeHtml(item.projectId)}">
      <div class="community-recruitment-head">
        <div>
          <h3>《${escapeHtml(item.projectName)}》</h3>
          <p class="meta">
            发起人：
            <button class="creator-link js-community-detail" type="button" data-creator-id="${escapeHtml(item.creatorId)}">${escapeHtml(item.creatorName)}</button>
            · ${fmtTime(item.updatedAt)}
          </p>
        </div>
        <span class="creator-status open">招募中</span>
      </div>
      <p class="community-recruitment-pitch">${escapeHtml(item.pitch || '项目正在寻找新的共创伙伴。')}</p>
      <div class="creator-specialties">
        ${roles.map((role) => `<span class="creator-specialty">${escapeHtml(role)}</span>`).join('')}
      </div>
      <p class="community-recruitment-stats">
        ${Number(item.teamCount || 0)} / ${Number(item.teamCapacity || 20)} 位团队成员 ·
        ${Number(item.continuationCount || 0)} 段正文${viewerState}
      </p>
      <div class="creator-actions">
        <button class="ghost js-community-project" type="button" data-project-id="${escapeHtml(item.projectId)}">查看小说</button>
        ${statusAction}
      </div>
      <div data-recruitment-form></div>
    </article>
  `;
}

function renderCommunityRecruitments() {
  const root = el('communityRecruitments');
  root.innerHTML = communityRecruitments.length
    ? communityRecruitments.map(communityRecruitmentCardHtml).join('')
    : '<p class="community-empty">当前没有匹配的共创招募。</p>';
  bindCommunityActions(root);
}

async function loadCommunityRecruitments(
  query = el('communityRecruitmentSearch').value.trim()
) {
  const requestId = ++communityRecruitmentsRequestId;
  el('communityLoading').textContent = '正在读取共创招募...';
  el('communityLoading').classList.remove('hidden');
  try {
    const data = await api('/community/recruitments?query=' + encodeURIComponent(query));
    if (requestId !== communityRecruitmentsRequestId) return;
    communityRecruitments = Array.isArray(data.recruitments) ? data.recruitments : [];
    communityLoaded.add('recruitments');
    renderCommunityRecruitments();
  } finally {
    if (requestId === communityRecruitmentsRequestId) {
      el('communityLoading').classList.add('hidden');
    }
  }
}

function showRecruitmentApplicationForm(projectId, trigger) {
  const recruitment = communityRecruitments.find((item) => item.projectId === projectId);
  const card = trigger.closest('[data-recruitment-project]');
  const root = card?.querySelector('[data-recruitment-form]');
  if (!recruitment || !root || !recruitment.canApply) return;
  const roles = Array.isArray(recruitment.roles) && recruitment.roles.length
    ? recruitment.roles
    : ['协作者'];
  root.innerHTML = `
    <div class="community-application-form">
      <label>希望承担的角色</label>
      <select data-application-role>
        ${roles.map((role) => `<option value="${escapeHtml(role)}">${escapeHtml(role)}</option>`).join('')}
      </select>
      <label>申请说明</label>
      <textarea data-application-message maxlength="800" placeholder="介绍你能怎样参与这次创作"></textarea>
      <div class="creator-actions">
        <button class="ghost" data-application-cancel type="button">取消</button>
        <button data-application-send type="button">提交申请</button>
      </div>
    </div>
  `;
  root.querySelector('[data-application-cancel]').onclick = () => {
    root.innerHTML = '';
  };
  root.querySelector('[data-application-send]').onclick = async () => {
    const button = root.querySelector('[data-application-send]');
    setButtonBusy(button, true, '提交中...');
    try {
      await api(
        '/projects/' + encodeURIComponent(projectId) + '/collaboration/applications',
        {
          method: 'POST',
          body: {
            role: root.querySelector('[data-application-role]').value,
            message: root.querySelector('[data-application-message]').value.trim(),
          },
        }
      );
      invalidateCommunityCollaboration();
      communityLoaded.delete('recruitments');
      toast('加入申请已提交，项目方会收到创作通知');
      await loadCommunityRecruitments();
    } catch (error) {
      setButtonBusy(button, false);
      toast(userErrorMessage(error), true);
    }
  };
}

async function loadCommunityFeed() {
  const requestId = ++communityFeedRequestId;
  el('communityLoading').textContent = '正在读取关注动态...';
  el('communityLoading').classList.remove('hidden');
  try {
    const data = await api('/community/feed');
    if (requestId !== communityFeedRequestId) return;
    const root = el('communityFeed');
    root.innerHTML = communityActivitiesHtml(data.activities, true);
    bindCommunityActions(root);
    communityLoaded.add('feed');
  } finally {
    if (requestId === communityFeedRequestId) el('communityLoading').classList.add('hidden');
  }
}

function communitySubscriptionCardHtml(item) {
  return `
    <article class="community-recruitment-card">
      <div class="community-recruitment-head">
        <div>
          <h3>《${escapeHtml(item.projectName)}》</h3>
          <p class="meta">
            ${escapeHtml(item.creatorName)} · ${fmtTime(item.updatedAt)}
          </p>
        </div>
        <span class="creator-status ${item.status === 'completed' ? 'unavailable' : 'open'}">
          ${item.status === 'completed' ? '已完结' : '连载中'}
        </span>
      </div>
      <p class="community-recruitment-pitch">
        ${escapeHtml(item.latestPreview || '这部作品还没有正文预览。')}
      </p>
      <p class="community-recruitment-stats">
        ${Number(item.continuationCount || 0)} 段正文 ·
        ${Number(item.authorCount || 0)} 位作者 ·
        ${Number(item.subscriberCount || 0)} 人追更
      </p>
      <div class="creator-actions">
        <button class="ghost js-community-project" type="button"
          data-project-id="${escapeHtml(item.projectId)}">继续阅读</button>
        <button class="ghost js-community-unsubscribe" type="button"
          data-project-id="${escapeHtml(item.projectId)}">取消追更</button>
      </div>
    </article>
  `;
}

function renderCommunitySubscriptions() {
  const root = el('communitySubscriptions');
  root.innerHTML = communitySubscriptions.length
    ? communitySubscriptions.map(communitySubscriptionCardHtml).join('')
    : '<p class="community-empty">还没有追更作品。打开感兴趣的小说即可开始追更。</p>';
  bindCommunityActions(root);
  root.querySelectorAll('.js-community-unsubscribe').forEach((button) => {
    button.onclick = async () => {
      setButtonBusy(button, true, '取消中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(button.dataset.projectId) + '/subscription',
          { method: 'DELETE' }
        );
        const project = state.projects.find(
          (item) => item.id === button.dataset.projectId
        );
        if (project) project.isSubscribed = false;
        communityLoaded.delete('activity');
        toast('已取消追更');
        await loadCommunityActivity();
        if (project && state.selectedProjectId === project.id) {
          await loadProjectDetail(project.id);
        }
      } catch (error) {
        setButtonBusy(button, false);
        toast(userErrorMessage(error), true);
      }
    };
  });
}

async function loadCommunityActivity() {
  const requestId = ++communityFeedRequestId;
  el('communityLoading').textContent = '正在读取追更与动态...';
  el('communityLoading').classList.remove('hidden');
  try {
    const [subData, feedData] = await Promise.all([
      api('/community/subscriptions'),
      api('/community/feed'),
    ]);
    if (requestId !== communityFeedRequestId) return;
    communitySubscriptions = Array.isArray(subData.subscriptions)
      ? subData.subscriptions
      : [];
    renderCommunitySubscriptions();
    const feedRoot = el('communityFeed');
    if (feedRoot) {
      feedRoot.innerHTML = communityActivitiesHtml(feedData.activities, true);
      bindCommunityActions(feedRoot);
    }
    communityLoaded.add('activity');
  } finally {
    if (requestId === communityFeedRequestId) {
      el('communityLoading').classList.add('hidden');
    }
  }
}

async function loadCommunitySubscriptions() {
  return loadCommunityActivity();
}

function fillCommunityProfile(profile) {
  communityProfile = profile;
  el('communityDisplayName').value = profile?.displayName === profile?.username
    ? ''
    : (profile?.displayName || '');
  el('communityBio').value = profile?.bio || '';
  el('communitySpecialties').value = Array.isArray(profile?.specialties)
    ? profile.specialties.join('，')
    : '';
  const statusEl = el('communityCollaborationStatus');
  if (statusEl) statusEl.value = creatorStatusClass(profile?.collaborationStatus);
  const awardsBox = el('communityProfileAwards');
  if (awardsBox) {
    const stats = profile?.stats || {};
    const unlocked = Array.isArray(profile?.awards) ? profile.awards : [];
    awardsBox.innerHTML = `
      <div class="community-profile-awards-head">
        <div>
          <strong>写作里程碑与称号</strong>
          <p class="meta">累计 ${formatWordNumber(stats.words || 0)} 有效字 · 连更 ${Number(stats.currentStreak || 0)} 天（最长 ${Number(stats.longestStreak || 0)} 天）· 已解锁 ${unlocked.length} 枚勋章</p>
        </div>
        <button type="button" class="soft" id="openAwardsFromProfile">管理写作勋章</button>
      </div>
      <div class="community-profile-awards-row">
        <span class="meta">当前佩戴：</span>
        ${profile?.equippedAward ? awardPillHtml(profile.equippedAward) : '<span class="meta">暂未佩戴称号</span>'}
      </div>
      ${unlocked.length
        ? `<div class="community-awards-wall compact">${unlocked.map((award) => awardPillHtml(award)).join('')}</div>`
        : ''}
    `;
    const btn = el('openAwardsFromProfile');
    if (btn) {
      btn.onclick = () => {
        closeCommunity();
        openWritingAwardsModal();
      };
    }
  }
}

async function loadCommunityProfile() {
  el('communityLoading').textContent = '正在读取你的创作者名片...';
  el('communityLoading').classList.remove('hidden');
  try {
    const data = await api('/community/profile');
    fillCommunityProfile(data.profile);
    communityLoaded.add('profile');
  } finally {
    el('communityLoading').classList.add('hidden');
  }
}

function invalidateCommunityCollaboration() {
  communityCollaboration = null;
  communityLoaded.delete('collaboration');
  refreshCreatorWorkspaceSoon();
}

function communityRequestSection(title, requests, emptyText) {
  return `
    <section class="collaboration-section">
      <div class="collaboration-section-head">
        <h3>${escapeHtml(title)}</h3>
        <span class="meta">${requests.length} 项</span>
      </div>
      ${requests.length
        ? `<div class="collaboration-request-list">${requests.map(collaborationRequestHtml).join('')}</div>`
        : `<p class="community-empty">${escapeHtml(emptyText)}</p>`}
    </section>
  `;
}

function renderCommunityCollaboration() {
  const root = el('communityCollaboration');
  const data = communityCollaboration;
  if (!data) return;
  const memberships = Array.isArray(data.memberships) ? data.memberships : [];
  const incoming = Array.isArray(data.incomingRequests) ? data.incomingRequests : [];
  const outgoing = Array.isArray(data.outgoingRequests)
    ? data.outgoingRequests.filter((request) => request.status === 'pending')
    : [];
  const history = Array.isArray(data.history) ? data.history : [];
  root.innerHTML = `
    <div class="community-collaboration-layout">
      <div>
        <section class="collaboration-section">
          <div class="collaboration-section-head">
            <h3>我的创作团队</h3>
            <span class="meta">${memberships.length} 个项目</span>
          </div>
          ${memberships.length
            ? `<div class="collaboration-memberships">${memberships.map((membership) => `
                <div class="collaboration-membership">
                  <div>
                    <strong>《${escapeHtml(membership.projectName)}》</strong>
                    <p class="meta">${escapeHtml(membership.role)} · ${membership.projectStatus === 'completed' ? '已完成' : '连载中'}</p>
                  </div>
                  <button class="ghost js-community-project" type="button" data-project-id="${escapeHtml(membership.projectId)}">打开项目</button>
                </div>
              `).join('')}</div>`
            : '<p class="community-empty">你还没有加入创作团队。</p>'}
        </section>
        ${communityRequestSection('待你处理', incoming, '当前没有待处理的合作邀请或申请。')}
      </div>
      <div>
        ${communityRequestSection('我发出的', outgoing, '当前没有待处理的合作请求。')}
        ${communityRequestSection('处理记录', history, '合作请求处理后会保留在这里。')}
      </div>
    </div>
  `;
  bindCommunityActions(root);
  bindCollaborationRequestActions(root, async () => {
    invalidateCommunityCollaboration();
    await loadCommunityCollaboration();
  });
}

async function loadCommunityCollaboration() {
  const requestId = ++communityCollaborationRequestId;
  el('communityLoading').textContent = '正在读取协作中心...';
  el('communityLoading').classList.remove('hidden');
  try {
    const data = await api('/community/collaboration');
    if (requestId !== communityCollaborationRequestId) return;
    communityCollaboration = data;
    communityLoaded.add('collaboration');
    renderCommunityCollaboration();
  } finally {
    if (requestId === communityCollaborationRequestId) {
      el('communityLoading').classList.add('hidden');
    }
  }
}

async function showCommunityInviteForm(creatorId, trigger) {
  if (!creatorId || !communityDetail?.profile || communityDetail.profile.id !== creatorId) return;
  setButtonBusy(trigger, true, '读取项目...');
  try {
    if (!communityCollaboration) await loadCommunityCollaboration();
    const projects = (communityCollaboration?.ownedProjects || []).filter(
      (project) => project.status === 'in_progress'
    );
    if (!projects.length) {
      toast('请先创建一部连载中的流浪小说', true);
      return;
    }
    const root = el('communityInviteComposer');
    if (!root) return;
    root.innerHTML = `
      <div class="community-invite-form">
        <h3>邀请加入创作团队</h3>
        <label for="communityInviteProject">项目</label>
        <select id="communityInviteProject">
          ${projects.map((project) => `<option value="${escapeHtml(project.id)}">《${escapeHtml(project.name)}》</option>`).join('')}
        </select>
        <label for="communityInviteRole">合作角色</label>
        <input id="communityInviteRole" maxlength="30" placeholder="例如：续写伙伴、世界观顾问" />
        <label for="communityInviteMessage">邀请说明</label>
        <textarea id="communityInviteMessage" maxlength="800" placeholder="说明你希望怎样一起创作"></textarea>
        <div class="creator-actions">
          <button class="ghost" id="cancelCommunityInvite" type="button">取消</button>
          <button id="sendCommunityInvite" type="button">发送邀请</button>
        </div>
      </div>
    `;
    el('cancelCommunityInvite').onclick = () => { root.innerHTML = ''; };
    el('sendCommunityInvite').onclick = async () => {
      const role = el('communityInviteRole').value.trim();
      if (!role) {
        toast('请填写合作角色', true);
        return;
      }
      const button = el('sendCommunityInvite');
      setButtonBusy(button, true, '发送中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(el('communityInviteProject').value) +
          '/collaboration/invitations',
          {
            method: 'POST',
            body: {
              targetUserId: creatorId,
              role,
              message: el('communityInviteMessage').value.trim(),
            },
          }
        );
        invalidateCommunityCollaboration();
        root.innerHTML = '';
        toast('合作邀请已发送');
      } catch (error) {
        setButtonBusy(button, false);
        toast(userErrorMessage(error), true);
      }
    };
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setButtonBusy(trigger, false);
  }
}

function renderCommunityCreatorDetail() {
  const root = el('communityCreatorDetail');
  const data = communityDetail;
  if (!data?.profile) return;
  const projects = Array.isArray(data.projects) ? data.projects : [];
  const awards = Array.isArray(data.profile.awards) ? data.profile.awards : [];
  root.innerHTML = `
    <button class="ghost" id="backToCommunityCreators" type="button">返回创作者列表</button>
    <div style="margin-top:12px;">${creatorCardHtml(data.profile, { detail: true })}</div>
    <div id="communityInviteComposer"></div>
    <h3>写作勋章墙（${awards.length}）</h3>
    <div class="community-awards-wall">
      ${awards.length
        ? awards.map((award) => `
            <div class="community-award-chip ${awardTierClass(award.tier)}">
              ${awardPillHtml(award)}
              <span class="meta">${formatWordNumber(award.threshold)} ${escapeHtml(award.unit || '')}${award.unlockedAt ? ' · ' + escapeHtml(fmtTime(award.unlockedAt).slice(0, 10)) : ''}</span>
            </div>
          `).join('')
        : '<p class="community-empty">还没有解锁写作勋章。</p>'}
    </div>
    <h3>最近作品</h3>
    <div class="community-detail-projects">
      ${projects.length
        ? projects.map((project) => `
            <button class="ghost community-project-link js-community-project" type="button" data-project-id="${escapeHtml(project.id)}">
              <span>《${escapeHtml(project.name)}》</span>
              <span class="meta">${project.status === 'completed' ? '已完成' : '连载中'} · ${Number(project.continuationCount || 0)} 段</span>
            </button>
          `).join('')
        : '<p class="community-empty">还没有创建流浪小说。</p>'}
    </div>
    <h3>创作动态</h3>
    <div>${communityActivitiesHtml(data.activities, false)}</div>
  `;
  el('backToCommunityCreators').onclick = showCommunityCreatorList;
  bindCommunityActions(root);
}

function showCommunityCreatorList() {
  communityDetailRequestId++;
  communityDetail = null;
  el('communityCreatorDetail').classList.add('hidden');
  el('communityDiscoverListView').classList.remove('hidden');
  el('communityMeta').textContent = '发现可以一起创作的人';
}

async function showCommunityCreator(creatorId) {
  if (!creatorId) return;
  setCommunityTab('discover', false);
  const requestId = ++communityDetailRequestId;
  el('communityDiscoverListView').classList.add('hidden');
  el('communityCreatorDetail').classList.remove('hidden');
  el('communityCreatorDetail').innerHTML = '<p class="community-empty">正在读取创作者主页...</p>';
  try {
    const data = await api('/community/creators/' + encodeURIComponent(creatorId));
    if (requestId !== communityDetailRequestId) return;
    communityDetail = data;
    el('communityMeta').textContent = data.profile?.isSelf ? '你的公开创作者主页' : '作品、专长与近期创作';
    renderCommunityCreatorDetail();
  } catch (error) {
    if (requestId !== communityDetailRequestId) return;
    el('communityCreatorDetail').innerHTML = `<p class="community-empty">${escapeHtml(userErrorMessage(error))}</p>`;
  }
}

async function toggleCommunityFollow(creatorId, isFollowing, button) {
  if (!creatorId) return;
  setButtonBusy(button, true, isFollowing ? '取消中...' : '关注中...');
  try {
    const data = await api('/community/creators/' + encodeURIComponent(creatorId) + '/follow', {
      method: isFollowing ? 'DELETE' : 'POST',
    });
    const index = communityCreators.findIndex((profile) => profile.id === creatorId);
    if (index >= 0) communityCreators[index] = data.profile;
    communityLoaded.delete('activity');
    toast(isFollowing ? '已取消关注' : '已关注，之后可在动态中看到 TA 的创作');
    if (communityDetail?.profile?.id === creatorId) {
      await showCommunityCreator(creatorId);
    } else {
      renderCommunityCreators();
    }
  } catch (error) {
    setButtonBusy(button, false);
    toast(userErrorMessage(error), true);
  }
}

async function openCommunityProject(projectId) {
  if (!projectId) return;
  closeCommunity();
  if (!state.projects.some((project) => project.id === projectId)) {
    await refreshProjectsAndWorkspace();
  }
  state.selectedProjectId = projectId;
  renderProjectBriefList();
  await loadProjectDetail(projectId);
  el('projectDetailPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function setCommunityTab(tab, load = true) {
  communityTab = normalizeCommunityTab(tab);
  document.querySelectorAll('[data-community-tab]').forEach((button) => {
    const active = button.dataset.communityTab === communityTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('[data-community-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.communityPanel !== communityTab);
  });
  if (communityTab === 'discover') {
    el('communityMeta').textContent = communityDetail ? '作品、专长与近期创作' : '发现可以一起创作的人';
  } else if (communityTab === 'activity') {
    el('communityMeta').textContent = '查看追更作品及已关注创作者的近期动态';
  } else {
    el('communityMeta').textContent = '编辑你在流浪地的公开创作者名片';
  }
  if (!load || communityLoaded.has(communityTab)) return;
  const task = communityTab === 'activity'
    ? loadCommunityActivity()
    : communityTab === 'profile'
      ? loadCommunityProfile()
      : loadCommunityCreators();
  task.catch((error) => {
    el('communityLoading').textContent = userErrorMessage(error);
    el('communityLoading').classList.remove('hidden');
    toast(userErrorMessage(error), true);
  });
}

function openCommunity(tab = 'discover') {
  el('communityModal').classList.add('show');
  el('communityModal').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  setCommunityTab(tab);
}

function openCommunityCreator(creatorId) {
  openCommunity('discover');
  showCommunityCreator(creatorId);
}

function closeCommunity() {
  communityCreatorsRequestId++;
  communityRecruitmentsRequestId++;
  communityFeedRequestId++;
  communitySubscriptionsRequestId++;
  communityDetailRequestId++;
  communityCollaborationRequestId++;
  el('communityModal').classList.remove('show');
  el('communityModal').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

document.querySelectorAll('[data-community-tab]').forEach((button) => {
  button.onclick = () => setCommunityTab(button.dataset.communityTab);
});
el('btnCommunity').onclick = () => openCommunity('discover');
el('closeCommunity').onclick = closeCommunity;
el('communityModal').addEventListener('click', (event) => {
  if (event.target === el('communityModal')) closeCommunity();
});
el('searchCreators').onclick = () => {
  showCommunityCreatorList();
  loadCommunityCreators().catch((error) => toast(userErrorMessage(error), true));
};
el('communitySearch').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  el('searchCreators').click();
});
if (el('searchRecruitments')) {
  el('searchRecruitments').onclick = () => {
    communityLoaded.delete('recruitments');
    loadCommunityRecruitments().catch((error) => toast(userErrorMessage(error), true));
  };
}
if (el('communityRecruitmentSearch')) {
  el('communityRecruitmentSearch').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    el('searchRecruitments')?.click();
  });
}
el('saveCommunityProfile').onclick = async () => {
  const button = el('saveCommunityProfile');
  const specialties = el('communitySpecialties').value
    .split(/[,，、]/)
    .map((item) => item.trim())
    .filter(Boolean);
  setButtonBusy(button, true, '保存中...');
  try {
    const data = await api('/community/profile', {
      method: 'POST',
      body: {
        displayName: el('communityDisplayName').value.trim(),
        bio: el('communityBio').value.trim(),
        specialties,
        collaborationStatus: el('communityCollaborationStatus')?.value || communityProfile?.collaborationStatus || 'open',
      },
    });
    fillCommunityProfile(data.profile);
    communityLoaded.delete('discover');
    invalidateCommunityCollaboration();
    communityDetail = null;
    toast('创作者名片已保存');
  } catch (error) {
    toast(userErrorMessage(error), true);
  } finally {
    setButtonBusy(button, false);
  }
};

// ===== 项目协作室（聚焦创作团队） =====
const COLLABORATION_TABS = new Set(['team']);
const WORLD_ENTRY_LABELS = {
  character: '人物',
  location: '地点',
  faction: '阵营',
  timeline: '时间线',
  rule: '规则',
};
let collaborationProjectId = null;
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

function collaborationField(label, value) {
  const text = String(value || '').trim();
  if (!text) return '';
  return `
    <div class="worldbook-field">
      <strong>${escapeHtml(label)}</strong>
      <p>${escapeHtml(text)}</p>
    </div>
  `;
}

function renderSharedWorldbook(book, index) {
  const entries = Array.isArray(book.entries) ? book.entries : [];
  const relations = Array.isArray(book.relations) ? book.relations : [];
  const overview = [
    collaborationField('题材', book.genre),
    collaborationField('气质', book.tone),
    collaborationField('世界前提', book.premise),
    collaborationField('核心冲突', book.coreConflict),
    collaborationField('世界规则', book.worldRules),
  ].filter(Boolean).join('');
  const entryHtml = entries.length
    ? entries.map((entry) => `
        <div class="worldbook-entry">
          <div class="worldbook-entry-head">
            <strong>${escapeHtml(WORLD_ENTRY_LABELS[entry.category] || '设定')} · ${escapeHtml(entry.title)}</strong>
            ${entry.keywords?.length ? `<span class="meta">${escapeHtml(entry.keywords.join('、'))}</span>` : ''}
          </div>
          <p>${escapeHtml(entry.content || '尚未填写内容')}</p>
        </div>
      `).join('')
    : '<p class="worldbook-empty">这本世界书还没有设定条目。</p>';
  const relationHtml = relations.length
    ? `
      <h3 style="margin-top:16px;">关系</h3>
      ${relations.map((relation) => `
        <div class="worldbook-relation">
          <strong>${escapeHtml(relation.sourceTitle)} → ${escapeHtml(relation.targetTitle)} · ${escapeHtml(relation.label)}</strong>
          ${relation.description ? `<p class="meta">${escapeHtml(relation.description)}</p>` : ''}
        </div>
      `).join('')}
    `
    : '';

  return `
    <section class="shared-worldbook">
      <strong class="action-heading">
        ${escapeHtml(book.title)}
        <span class="meta"> · ${escapeHtml(book.ownerName)} · ${entries.length} 条设定${book.canEdit ? ' · 你的世界书' : ''}</span>
      </strong>
      <div class="worldbook-content">
        ${overview ? `<div class="worldbook-overview">${overview}</div>` : ''}
        <h3>设定条目</h3>
        ${entryHtml}
        ${relationHtml}
      </div>
    </section>
  `;
}

function renderCollaborationTeam() {
  const root = el('collaborationTeam');
  const data = collaborationData;
  if (!data) return;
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
      if (!confirm('确认将这位创作者移出团队？公开接力与已有署名不会受影响。')) return;
      setButtonBusy(button, true, '移除中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/team/' + encodeURIComponent(button.dataset.userId),
          { method: 'DELETE' }
        );
        invalidateCommunityCollaboration();
        toast('团队成员已移除');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(userErrorMessage(error), true);
      }
    };
  });
  bindCollaborationRequestActions(root, async () => {
    await loadCollaboration(collaborationProjectId);
  });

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
        await loadCollaboration(collaborationProjectId);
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
        await loadCollaboration(collaborationProjectId);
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
}

async function loadCollaboration(projectId) {
  const requestId = ++collaborationRequestId;
  const data = await api('/projects/' + encodeURIComponent(projectId) + '/collaboration');
  if (requestId !== collaborationRequestId || collaborationProjectId !== projectId) return;
  collaborationData = data.collaboration;
  renderCollaboration();
}

function openCollaboration(projectId) {
  collaborationProjectId = projectId;
  collaborationData = null;
  collaborationTab = 'team';
  el('collaborationLoading').classList.remove('hidden');
  el('collaborationLoading').textContent = '正在读取团队信息...';
  el('collaborationModal').classList.add('show');
  el('collaborationModal').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  setCollaborationTab('team');
  loadCollaboration(projectId).catch((error) => {
    if (collaborationProjectId !== projectId) return;
    el('collaborationLoading').textContent = userErrorMessage(error);
    toast(userErrorMessage(error), true);
  });
}

function closeCollaboration() {
  collaborationRequestId++;
  collaborationProjectId = null;
  collaborationData = null;
  el('collaborationModal').classList.remove('show');
  el('collaborationModal').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

document.querySelectorAll('[data-collaboration-tab]').forEach((button) => {
  button.onclick = () => setCollaborationTab(button.dataset.collaborationTab);
});
el('closeCollaboration').onclick = closeCollaboration;
el('collaborationModal').addEventListener('click', (event) => {
  if (event.target === el('collaborationModal')) closeCollaboration();
});

// ===== 我的世界书缓存、词条悬浮卡与统一四视图世界书抽屉 =====
async function loadMyWorldbooks(force = false) {
  if (!force && Array.isArray(state.myWorldbooks)) return state.myWorldbooks;
  const data = await api('/worldbooks');
  state.myWorldbooks = Array.isArray(data.worldbooks) ? data.worldbooks : [];
  return state.myWorldbooks;
}

let wbDrawerProject = null;
let wbDrawerTab = 'entries';
let wbDrawerEntryCategory = 'all';
let wbDrawerProposeTargetId = '';
let wbTermContext = null;

function openWbTermPopover(worldbook, entryId, projectId) {
  if (!worldbook) return;
  const entry = (worldbook.entries || []).find((e) => e.id === entryId);
  if (!entry) return;
  wbTermContext = { worldbook, entry, projectId };
  el('wbTermPopoverCat').textContent = WORLD_ENTRY_LABELS[entry.category] || '设定';
  el('wbTermPopoverTitle').textContent = entry.title;
  el('wbTermPopoverKeywords').textContent = entry.keywords?.length
    ? '触发关键词：' + entry.keywords.join('、')
    : '';
  el('wbTermPopoverContent').textContent = entry.content || '该词条尚未填写详细正文。';
  const rels = (worldbook.relations || []).filter(
    (r) => r.sourceEntryId === entry.id || r.targetEntryId === entry.id
  );
  el('wbTermPopoverRelations').innerHTML = rels.length
    ? `<h4>相关关系 (${rels.length})</h4>` + rels.map((r) => `
      <div class="wb-term-rel-item">
        <strong>${escapeHtml(r.sourceTitle)} → ${escapeHtml(r.targetTitle)} · ${escapeHtml(r.label)}</strong>
        ${r.description ? `<p class="meta" style="margin:3px 0 0;">${escapeHtml(r.description)}</p>` : ''}
      </div>`).join('')
    : '';
  el('wbTermPopoverRelations').classList.toggle('hidden', !rels.length);
  const proposeBtn = el('wbTermProposeBtn');
  if (proposeBtn) proposeBtn.classList.toggle('hidden', Boolean(worldbook.canEdit));
  const dlg = el('wbTermPopover');
  if (dlg.open) dlg.close();
  dlg.showModal();
}

el('wbTermOpenDrawerBtn')?.addEventListener('click', () => {
  const ctx = wbTermContext;
  el('wbTermPopover')?.close();
  if (!ctx) return;
  const proj = state.projects.find((p) => p.id === ctx.projectId) || { id: ctx.projectId, worldbook: ctx.worldbook };
  openWorldbookDrawer(proj, 'entries');
});

el('wbTermProposeBtn')?.addEventListener('click', () => {
  const ctx = wbTermContext;
  el('wbTermPopover')?.close();
  if (!ctx) return;
  const proj = state.projects.find((p) => p.id === ctx.projectId) || { id: ctx.projectId, worldbook: ctx.worldbook };
  openWorldbookDrawer(proj, 'proposals', { targetEntryId: ctx.entry.id });
});

function setWbDrawerTab(tab) {
  wbDrawerTab = ['entries', 'proposals', 'revisions', 'universe'].includes(tab) ? tab : 'entries';
  document.querySelectorAll('[data-wb-drawer-tab]').forEach((btn) => {
    const active = btn.dataset.wbDrawerTab === wbDrawerTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('[data-wb-drawer-panel]').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.wbDrawerPanel !== wbDrawerTab);
  });
  if (wbDrawerTab === 'entries') renderWbDrawerEntries();
  if (wbDrawerTab === 'proposals') loadWbDrawerProposals();
  if (wbDrawerTab === 'revisions') loadWbDrawerRevisions();
  if (wbDrawerTab === 'universe') renderWbDrawerUniverse();
}

function renderWbDrawerEntries() {
  const wb = wbDrawerProject?.worldbook;
  const panel = el('wbDrawerEntriesPanel');
  if (!wb || !panel) return;
  const overview = [
    collaborationField('题材', wb.genre),
    collaborationField('气质', wb.tone),
    collaborationField('世界前提', wb.premise),
    collaborationField('核心冲突', wb.coreConflict),
    collaborationField('世界规则', wb.worldRules),
  ].filter(Boolean).join('');
  const categories = ['all', 'character', 'location', 'faction', 'timeline', 'rule'];
  const entries = (wb.entries || []).filter(
    (e) => wbDrawerEntryCategory === 'all' || e.category === wbDrawerEntryCategory
  );
  const relations = wb.relations || [];
  panel.innerHTML = `
    ${overview ? `<div class="worldbook-overview">${overview}</div>` : ''}
    <div class="wb-filter-row" role="group" aria-label="按分类筛选词条">
      ${categories.map((c) => `
        <button type="button" class="wb-filter-btn ${wbDrawerEntryCategory === c ? 'active' : ''}" data-wb-cat="${c}">
          ${c === 'all' ? '全部 (' + (wb.entries?.length || 0) + ')' : (WORLD_ENTRY_LABELS[c] || c)}
        </button>`).join('')}
    </div>
    ${entries.length ? entries.map((entry) => `
      <div class="worldbook-entry">
        <div class="worldbook-entry-head">
          <strong>${escapeHtml(WORLD_ENTRY_LABELS[entry.category] || '设定')} · ${escapeHtml(entry.title)}</strong>
          ${entry.keywords?.length ? `<span class="meta">${escapeHtml(entry.keywords.join('、'))}</span>` : ''}
        </div>
        <p>${escapeHtml(entry.content || '尚未填写内容')}</p>
        ${!wb.canEdit ? `<div style="margin-top:6px;"><button type="button" class="ghost js-wb-append-entry" data-entry-id="${escapeHtml(entry.id)}" style="padding:4px 10px;font-size:12px;">建议补充此词条</button></div>` : ''}
      </div>`).join('') : '<p class="worldbook-empty">该分类下暂无词条。</p>'}
    ${relations.length ? `
      <h3 style="margin-top:16px;">人物与势力关系 (${relations.length})</h3>
      ${relations.map((r) => `
        <div class="worldbook-relation">
          <strong>${escapeHtml(r.sourceTitle)} → ${escapeHtml(r.targetTitle)} · ${escapeHtml(r.label)}</strong>
          ${r.description ? `<p class="meta">${escapeHtml(r.description)}</p>` : ''}
        </div>`).join('')}
    ` : ''}
  `;
  panel.querySelectorAll('[data-wb-cat]').forEach((btn) => {
    btn.onclick = () => {
      wbDrawerEntryCategory = btn.dataset.wbCat;
      renderWbDrawerEntries();
    };
  });
  panel.querySelectorAll('.js-wb-append-entry').forEach((btn) => {
    btn.onclick = () => {
      wbDrawerProposeTargetId = btn.dataset.entryId || '';
      setWbDrawerTab('proposals');
    };
  });
}

function formatWbSnapshot(obj) {
  if (!obj || typeof obj !== 'object' || !Object.keys(obj).length) return '（无 / 新建）';
  const labels = {
    title: '名称',
    genre: '题材',
    tone: '气质',
    premise: '世界前提',
    coreConflict: '核心冲突',
    worldRules: '世界规则',
    category: '分类',
    content: '内容',
    keywords: '关键词',
    sourceTitle: '源词条',
    targetTitle: '目标词条',
    label: '关系',
    description: '说明',
    worldbookTitle: '补挂世界书',
  };
  return Object.entries(obj)
    .filter(([k, v]) => labels[k] && v !== '' && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => {
      const val = k === 'category'
        ? (WORLD_ENTRY_LABELS[v] || v)
        : Array.isArray(v) ? v.join('、') : String(v);
      return `${labels[k]}：${val}`;
    })
    .join('\n') || '（空）';
}

async function loadWbDrawerRevisions() {
  const wb = wbDrawerProject?.worldbook;
  const panel = el('wbDrawerRevisionsPanel');
  if (!wb || !panel) return;
  panel.innerHTML = '<p class="muted">正在读取正典修订历史...</p>';
  try {
    const data = await api('/worldbooks/' + encodeURIComponent(wb.id) + '/revisions');
    const list = Array.isArray(data.revisions) ? data.revisions : [];
    if (!list.length) {
      panel.innerHTML = '<p class="worldbook-empty">暂无正典修订记录。当世界书进入正典防篡改保护后，所有对既有设定的修订与采纳都会在此公开留痕。</p>';
      return;
    }
    const actionMap = {
      update: '修订正典',
      accept_proposal: '采纳词条建议',
      attach_project: '补挂正典世界书',
    };
    panel.innerHTML = list.map((rev) => `
      <article class="wb-revision-card">
        <div class="wb-revision-card-head">
          <strong>${escapeHtml(actionMap[rev.action] || '修订')} · ${escapeHtml(rev.targetTitle || wb.title)}</strong>
          <span class="meta">${escapeHtml(rev.editorName)} · ${fmtTime(rev.createdAt)}</span>
        </div>
        ${rev.note ? `<p style="margin:6px 0 0;color:#f2cf84;font-size:13px;">修订说明：${escapeHtml(rev.note)}</p>` : ''}
        <div class="wb-diff-grid">
          <div class="wb-diff-box"><strong>修订前</strong>${escapeHtml(formatWbSnapshot(rev.before))}</div>
          <div class="wb-diff-box"><strong>修订后</strong>${escapeHtml(formatWbSnapshot(rev.after))}</div>
        </div>
      </article>`).join('');
  } catch (error) {
    panel.innerHTML = `<p class="muted">${escapeHtml(userErrorMessage(error))}</p>`;
  }
}

async function loadWbDrawerProposals() {
  const wb = wbDrawerProject?.worldbook;
  const panel = el('wbDrawerProposalsPanel');
  if (!wb || !panel) return;
  panel.innerHTML = '<p class="muted">正在读取词条补充建议...</p>';
  try {
    const data = await api('/worldbooks/' + encodeURIComponent(wb.id) + '/proposals');
    const proposals = Array.isArray(data.proposals) ? data.proposals : [];
    const pendingCount = proposals.filter((item) => item.status === 'pending').length;
    const badge = el('wbDrawerProposalBadge');
    if (badge) {
      badge.textContent = String(pendingCount);
      badge.classList.toggle('hidden', pendingCount <= 0);
    }
    const entries = wb.entries || [];
    const isAppend = Boolean(wbDrawerProposeTargetId);
    const targetEntry = entries.find((e) => e.id === wbDrawerProposeTargetId) || null;
    const formHtml = !wb.canEdit ? `
      <form class="wb-proposal-form" id="wbDrawerProposalForm">
        <strong class="action-heading" style="margin:0;">发起词条补充建议</strong>
        <p class="meta" style="margin:0;">你在接力中引入的新人物、新地点或伏笔细节，可在此提交给世界书创建者一键采纳。</p>
        <select id="wbPropType" aria-label="建议类型">
          <option value="new_entry" ${!isAppend ? 'selected' : ''}>建议新增词条</option>
          ${entries.length ? `<option value="append_entry" ${isAppend ? 'selected' : ''}>建议补充已有词条</option>` : ''}
        </select>
        <select id="wbPropTargetEntry" class="${isAppend ? '' : 'hidden'}" aria-label="目标词条">
          ${entries.map((e) => `<option value="${escapeHtml(e.id)}" ${e.id === wbDrawerProposeTargetId ? 'selected' : ''}>${escapeHtml(WORLD_ENTRY_LABELS[e.category] || '设定')} · ${escapeHtml(e.title)}</option>`).join('')}
        </select>
        <select id="wbPropCategory" class="${isAppend ? 'hidden' : ''}" aria-label="词条分类">
          <option value="character">人物</option>
          <option value="location">地点</option>
          <option value="faction">阵营</option>
          <option value="timeline">时间线</option>
          <option value="rule">规则</option>
        </select>
        <input id="wbPropTitle" maxlength="80" value="${escapeHtml(targetEntry?.title || '')}" placeholder="词条标题（如：老邮差 · 周伯）" required />
        <input id="wbPropKeywords" maxlength="160" placeholder="触发关键词（选填，用逗号分隔，便于正文高亮）" />
        <textarea id="wbPropContent" rows="3" maxlength="8000" placeholder="${isAppend ? '写下要补充到该词条的剧情新信息...' : '描述该词条的设定内容...'}" required></textarea>
        <input id="wbPropReason" maxlength="400" placeholder="建议缘由（选填，例如：第 5 段新出场角色）" />
        <div><button type="submit" id="wbPropSubmitBtn">提交给创建者审阅</button></div>
      </form>` : '';

    const statusLabels = { pending: '待审阅', accepted: '已采纳', rejected: '未采纳', withdrawn: '已撤回' };
    const listHtml = proposals.length ? proposals.map((item) => `
      <article class="wb-proposal-card" data-proposal-id="${escapeHtml(item.id)}">
        <div class="wb-proposal-card-head">
          <strong>${item.proposalType === 'append_entry' ? '补充已有词条' : '新增词条'} · ${escapeHtml(WORLD_ENTRY_LABELS[item.category] || '设定')} · ${escapeHtml(item.title)}</strong>
          <span class="wb-status-tag ${escapeHtml(item.status)}">${escapeHtml(statusLabels[item.status] || item.status)}</span>
        </div>
        <p class="meta" style="margin:4px 0 6px;">${escapeHtml(item.proposerName)} 提交自《${escapeHtml(item.projectName)}》 · ${fmtTime(item.createdAt)}</p>
        ${item.keywords?.length ? `<p class="meta" style="margin:0 0 6px;">关键词：${escapeHtml(item.keywords.join('、'))}</p>` : ''}
        <p style="margin:0;white-space:pre-wrap;line-height:1.65;">${escapeHtml(item.content)}</p>
        ${item.reason ? `<p class="meta" style="margin:6px 0 0;">建议说明：${escapeHtml(item.reason)}</p>` : ''}
        ${item.reviewNote ? `<p class="meta" style="margin:6px 0 0;color:#e8c78a;">审阅备注：${escapeHtml(item.reviewNote)}</p>` : ''}
        ${item.canReview ? `
          <div style="margin-top:10px;display:grid;gap:8px;">
            <input class="js-prop-review-note" maxlength="200" placeholder="审阅说明（选填，采纳时将记入修订记录）" />
            <div class="row">
              <button type="button" class="js-prop-accept" data-id="${escapeHtml(item.id)}">一键采纳入库</button>
              <button type="button" class="ghost js-prop-reject" data-id="${escapeHtml(item.id)}">暂不采纳</button>
            </div>
          </div>` : ''}
        ${item.canWithdraw ? `
          <div style="margin-top:8px;">
            <button type="button" class="ghost js-prop-withdraw" data-id="${escapeHtml(item.id)}">撤回建议</button>
          </div>` : ''}
      </article>`).join('') : '<p class="worldbook-empty">暂时还没有词条补充建议。</p>';

    panel.innerHTML = formHtml + listHtml;

    const propForm = el('wbDrawerProposalForm');
    if (propForm) {
      const typeSel = el('wbPropType');
      const targetSel = el('wbPropTargetEntry');
      const catSel = el('wbPropCategory');
      const titleInput = el('wbPropTitle');
      const syncFormMode = () => {
        const append = typeSel.value === 'append_entry';
        targetSel.classList.toggle('hidden', !append);
        catSel.classList.toggle('hidden', append);
        if (append) {
          const hit = entries.find((e) => e.id === targetSel.value);
          if (hit) titleInput.value = hit.title;
        }
      };
      typeSel.onchange = syncFormMode;
      targetSel.onchange = syncFormMode;
      propForm.onsubmit = async (ev) => {
        ev.preventDefault();
        const btn = el('wbPropSubmitBtn');
        setButtonBusy(btn, true, '提交中...');
        try {
          await api('/worldbooks/' + encodeURIComponent(wb.id) + '/proposals', {
            method: 'POST',
            body: {
              projectId: wbDrawerProject.id,
              proposalType: typeSel.value,
              targetEntryId: typeSel.value === 'append_entry' ? targetSel.value : '',
              category: catSel.value,
              title: titleInput.value.trim(),
              keywords: el('wbPropKeywords').value,
              content: el('wbPropContent').value.trim(),
              reason: el('wbPropReason').value.trim(),
            },
          });
          wbDrawerProposeTargetId = '';
          toast('词条补充建议已提交给世界书创建者');
          await loadWbDrawerProposals();
        } catch (error) {
          toast(userErrorMessage(error), true);
        } finally {
          setButtonBusy(btn, false);
        }
      };
    }

    panel.querySelectorAll('.js-prop-accept, .js-prop-reject').forEach((btn) => {
      btn.onclick = async () => {
        const decision = btn.classList.contains('js-prop-accept') ? 'accept' : 'reject';
        const cardNode = btn.closest('.wb-proposal-card');
        const reviewNote = cardNode?.querySelector('.js-prop-review-note')?.value?.trim() || '';
        setButtonBusy(btn, true, decision === 'accept' ? '采纳中...' : '处理中...');
        try {
          await api('/worldbooks/' + encodeURIComponent(wb.id) + '/proposals/' + encodeURIComponent(btn.dataset.id) + '/review', {
            method: 'POST',
            body: { decision, reviewNote },
          });
          toast(decision === 'accept' ? '已采纳并写入世界书正典' : '已标记为未采纳');
          if (wbDrawerProject?.id) {
            await loadProjectDetail(wbDrawerProject.id);
            const refreshed = state.projects.find((p) => p.id === wbDrawerProject.id);
            if (refreshed) wbDrawerProject = refreshed;
          }
          await loadWbDrawerProposals();
        } catch (error) {
          setButtonBusy(btn, false);
          toast(userErrorMessage(error), true);
        }
      };
    });

    panel.querySelectorAll('.js-prop-withdraw').forEach((btn) => {
      btn.onclick = async () => {
        setButtonBusy(btn, true, '撤回中...');
        try {
          await api('/worldbooks/' + encodeURIComponent(wb.id) + '/proposals/' + encodeURIComponent(btn.dataset.id), {
            method: 'DELETE',
          });
          toast('已撤回词条建议');
          await loadWbDrawerProposals();
        } catch (error) {
          setButtonBusy(btn, false);
          toast(userErrorMessage(error), true);
        }
      };
    });
  } catch (error) {
    panel.innerHTML = `<p class="muted">${escapeHtml(userErrorMessage(error))}</p>`;
  }
}

function renderWbDrawerUniverse() {
  const wb = wbDrawerProject?.worldbook;
  const panel = el('wbDrawerUniversePanel');
  if (!wb || !panel) return;
  const list = Array.isArray(wb.linkedProjects) ? wb.linkedProjects : [];
  panel.innerHTML = `
    <p class="meta" style="margin:0 0 12px;">以下作品共享《${escapeHtml(wb.title)}》世界观正典（共 ${list.length} 部）：</p>
    ${list.length ? list.map((proj) => {
      const current = proj.id === wbDrawerProject.id;
      return `
      <article class="wb-universe-card ${current ? 'current' : ''}">
        <div>
          <strong>《${escapeHtml(proj.name)}》${current ? ' · 当前阅读' : ''}</strong>
          <p class="meta" style="margin:4px 0 0;">
            ${proj.status === 'completed' ? '已完结' : '连载中'} · ${Number(proj.continuationCount || 0)} 段
            ${proj.hasOtherAuthors ? ' · 已有多人接力' : ''}
          </p>
        </div>
        ${!current ? `<button type="button" class="soft js-wb-jump-project" data-project-id="${escapeHtml(proj.id)}">切换阅读</button>` : ''}
      </article>`;
    }).join('') : '<p class="worldbook-empty">暂无同宇宙作品。</p>'}
    ${wb.canEdit ? `<div style="margin-top:12px;"><button type="button" class="soft js-wb-new-universe-novel">以此世界观再开新小说</button></div>` : ''}
  `;
  panel.querySelectorAll('.js-wb-jump-project').forEach((btn) => {
    btn.onclick = () => {
      const targetPid = btn.dataset.projectId;
      closeWorldbookDrawer();
      selectProjectById(targetPid).catch((err) => toast(userErrorMessage(err), true));
    };
  });
  const newNovelBtn = panel.querySelector('.js-wb-new-universe-novel');
  if (newNovelBtn) {
    newNovelBtn.onclick = () => {
      const wbId = wb.id;
      closeWorldbookDrawer();
      openComposer(wbId);
    };
  }
}

function openWorldbookDrawer(project, initialTab = 'entries', options = {}) {
  const wb = project?.worldbook;
  if (!wb) return;
  wbDrawerProject = project;
  wbDrawerEntryCategory = 'all';
  wbDrawerProposeTargetId = options.targetEntryId || '';
  el('wbDrawerTitle').textContent = '《' + wb.title + '》';
  el('wbDrawerMeta').textContent = [
    wb.ownerName ? '创建者：' + wb.ownerName : '',
    wb.genre,
    `${Number(wb.entryCount || 0)} 条设定`,
    `${Number(wb.relationCount || 0)} 条关系`,
  ].filter(Boolean).join(' · ');
  const canonBadge = el('wbDrawerCanonBadge');
  canonBadge.textContent = wb.canonLocked ? '正典保护已生效' : '草稿期可改';
  canonBadge.classList.toggle('draft', !wb.canonLocked);
  el('wbDrawerEditLink').href = 'worldbook.html?book=' + encodeURIComponent(wb.id);
  const badge = el('wbDrawerProposalBadge');
  const pending = Number(wb.pendingProposalCount || 0);
  badge.textContent = String(pending);
  badge.classList.toggle('hidden', pending <= 0);
  el('worldbookDrawerModal').classList.add('show');
  el('worldbookDrawerModal').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  setWbDrawerTab(initialTab);
}

function closeWorldbookDrawer() {
  wbDrawerProject = null;
  wbDrawerProposeTargetId = '';
  el('worldbookDrawerModal').classList.remove('show');
  el('worldbookDrawerModal').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

document.querySelectorAll('[data-wb-drawer-tab]').forEach((btn) => {
  btn.onclick = () => setWbDrawerTab(btn.dataset.wbDrawerTab);
});
el('closeWbDrawer')?.addEventListener('click', closeWorldbookDrawer);
el('worldbookDrawerModal')?.addEventListener('click', (event) => {
  if (event.target === el('worldbookDrawerModal')) closeWorldbookDrawer();
});
// ===== 沉浸阅读 =====
const READER_FONT_KEY = 'wf_reader_font';
const READER_AUTHOR_KEY = 'wf_reader_authors';
const READER_TERMS_KEY = 'wf_reader_terms';
const READER_FONTS = [16, 18, 20, 22];
let readerProject = null;
let readerProgressFrame = 0;

function readerFontIndex() {
  const n = parseInt(localStorage.getItem(READER_FONT_KEY) || '1', 10);
  return Math.min(READER_FONTS.length - 1, Math.max(0, isNaN(n) ? 1 : n));
}

function applyReaderFont() {
  el('readerBody').style.fontSize = READER_FONTS[readerFontIndex()] + 'px';
}

function storyText(p) {
  return [
    p.name,
    '',
    ...(p.continuations || []).map((l) => String(l.content || '').trim()),
    '',
    `—— 来自 WanderingFiction · ${projectStats(p).authors} 位作者接力创作 ——`,
  ].join('\n\n');
}

function renderReaderBody() {
  const p = readerProject;
  if (!p) return;
  const showAuthors = localStorage.getItem(READER_AUTHOR_KEY) === '1';
  el('readerAuthorToggle').classList.toggle('on', showAuthors);
  const hasTerms = Boolean(p.worldbook?.entries?.length);
  const showTerms = hasTerms && localStorage.getItem(READER_TERMS_KEY) === '1';
  const termsBtn = el('readerTermsToggle');
  if (termsBtn) {
    termsBtn.classList.toggle('hidden', !hasTerms);
    termsBtn.classList.toggle('on', showTerms);
  }
  const html = (p.continuations || []).map(line => {
    const paras = String(line.content || '')
      .split(/\n+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => `<p>${escapeHtml(t)}</p>`)
      .join('');
    const mark = showAuthors
      ? `<span class="reader-author-mark">${escapeHtml(line.authorName)}</span>`
      : '';
    return paras + mark;
  }).join('');
  el('readerBody').innerHTML = html || '<p>（这个故事还没有内容）</p>';
  if (showTerms) {
    highlightWorldbookTermsInElement(el('readerBody'), p.worldbook, (entryId) => {
      openWbTermPopover(p.worldbook, entryId, p.id);
    });
  }
  el('readerEnd').textContent = p.status === 'completed' ? '—— 全文完 ——' : '—— 未完待续，等你来写 ——';
}

function updateReaderProgress() {
  readerProgressFrame = 0;
  const shell = el('readerShell');
  const max = shell.scrollHeight - shell.clientHeight;
  const ratio = max > 0 ? shell.scrollTop / max : 1;
  el('readerProgress').style.width = (ratio * 100).toFixed(1) + '%';
}

function scheduleReaderProgress() {
  if (readerProgressFrame) return;
  readerProgressFrame = requestAnimationFrame(updateReaderProgress);
}

function openReader(pid) {
  const p = state.projects.find((x) => x.id === pid);
  if (!p) return;
  readerProject = p;
  const st = projectStats(p);
  el('readerTitle').textContent = p.name;
  el('readerBookTitle').textContent = p.name;
  el('readerMeta').textContent = `${st.segs} 段 · 约 ${st.chars} 字 · ${st.authors} 位作者 · ${p.status === 'completed' ? '已完结' : '连载中'}`;
  // 版权保护：复制与导出仅管理员可用
  const canExport = state.user && state.user.role === 'admin';
  el('readerCopy').style.display = canExport ? '' : 'none';
  el('readerExport').style.display = canExport ? '' : 'none';
  applyReaderFont();
  renderReaderBody();
  el('readerMask').showModal();
  el('readerShell').scrollTop = 0;
  updateReaderProgress();
}

function closeReader() {
  if (readerProgressFrame) cancelAnimationFrame(readerProgressFrame);
  readerProgressFrame = 0;
  readerProject = null;
  el('readerMask').close();
}

el('readerClose').onclick = closeReader;
el('readerMask').addEventListener('cancel', (event) => {
  event.preventDefault();
  closeReader();
});
el('readerShell').addEventListener('scroll', scheduleReaderProgress, { passive: true });
window.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape' || revisionDialog.open || commentsDialog.open) return;
  if (el('msgModal').classList.contains('show') && state.canCloseMessageModal) closeMessageModal();
  else if (el('awardsModal')?.classList.contains('show')) closeWritingAwardsModal();
  else if (el('worldbookDrawerModal')?.classList.contains('show')) closeWorldbookDrawer();
  else if (el('communityModal').classList.contains('show')) closeCommunity();
  else if (el('collaborationModal').classList.contains('show')) closeCollaboration();
});
el('readerFontUp').onclick = () => {
  localStorage.setItem(READER_FONT_KEY, String(Math.min(READER_FONTS.length - 1, readerFontIndex() + 1)));
  applyReaderFont();
};
el('readerFontDown').onclick = () => {
  localStorage.setItem(READER_FONT_KEY, String(Math.max(0, readerFontIndex() - 1)));
  applyReaderFont();
};
el('readerAuthorToggle').onclick = () => {
  localStorage.setItem(READER_AUTHOR_KEY, localStorage.getItem(READER_AUTHOR_KEY) === '1' ? '0' : '1');
  renderReaderBody();
};
el('readerTermsToggle')?.addEventListener('click', () => {
  localStorage.setItem(READER_TERMS_KEY, localStorage.getItem(READER_TERMS_KEY) === '1' ? '0' : '1');
  renderReaderBody();
});
el('readerCopy').onclick = async () => {
  if (!readerProject) return;
  try {
    await navigator.clipboard.writeText(storyText(readerProject));
    toast('全文已复制到剪贴板');
  } catch {
    toast('复制失败，请手动选择文本', true);
  }
};
el('readerExport').onclick = () => {
  if (!readerProject) return;
  const blob = new Blob([storyText(readerProject)], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = readerProject.name + '.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('已导出 TXT');
};

// ===== 开篇创作 =====
const LEGACY_OPENING_DRAFT_KEY = 'wf_opening_draft';
let pendingOpeningDraft = null;
let openingCloudTimer = null;
let openingCloudPromise = null;
let openingRestoreController = null;
let openingAccountReadFailed = false;
let openingDraftSubmitted = false;
let openingLoadToken = 0;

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
    updatedAtEpochMs: Date.now(),
  };
}

function openingDraftHasContent(draft) {
  return Boolean(
    draft?.manualTitle || draft?.manualContent || draft?.aiTitle ||
    draft?.aiContent || draft?.title || draft?.content || draft?.aiRequirement
  );
}

function readOpeningDraft(migrateLegacy = true) {
  try {
    let raw = localStorage.getItem(openingDraftKey());
    if (!raw && migrateLegacy) {
      raw = localStorage.getItem(LEGACY_OPENING_DRAFT_KEY);
      if (raw) {
        try {
          localStorage.setItem(openingDraftKey(), raw);
          localStorage.removeItem(LEGACY_OPENING_DRAFT_KEY);
        } catch { /* 存储不足时仍可从原位置恢复 */ }
      }
    }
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

function scheduleOpeningDraft() {
  pendingOpeningDraft = { ...currentOpeningDraft(), needsSync: true };
  const stored = writeOpeningRecord(pendingOpeningDraft);
  setOpeningDraftTip(stored ? '已保存在本机' : '本机存储不可用，等待账号同步');
  clearTimeout(openingCloudTimer);
  openingCloudTimer = setTimeout(syncOpeningDraft, 1200);
}

function syncOpeningDraft() {
  clearTimeout(openingCloudTimer);
  if (openingCloudPromise || !pendingOpeningDraft || openingDraftSubmitted || openingAccountReadFailed || !state.user) return openingCloudPromise;
  const ownerId = state.user.id;
  openingCloudPromise = (async () => {
    while (pendingOpeningDraft && !openingDraftSubmitted && state.user?.id === ownerId) {
      const draft = pendingOpeningDraft;
      pendingOpeningDraft = null;
      setOpeningDraftTip('正在同步…');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const { openingMode, title, content, aiRequirement } = draft;
        const data = await api('/writing-drafts/opening', {
          method: 'POST', body: { openingMode, title, content, aiRequirement },
          signal: controller.signal,
        });
        if (pendingOpeningDraft || openingDraftSubmitted || state.user?.id !== ownerId) continue;
        const saved = readOpeningDraft();
        if (!saved || openingDraftEpoch(saved) <= openingDraftEpoch(draft)) {
          draft.needsSync = false;
          draft.updatedAtEpochMs = data.draft?.updatedAtEpochMs || draft.updatedAtEpochMs;
          writeOpeningRecord(openingDraftHasContent(draft) ? draft : null);
        }
        setOpeningDraftTip(data.draft ? '已同步到账号' : '账号草稿已清除');
        el('retryOpeningDraft').hidden = true;
      } catch {
        if (!pendingOpeningDraft) pendingOpeningDraft = draft;
        const saved = readOpeningDraft(false);
        const retained = openingDraftEpoch(saved) > openingDraftEpoch(pendingOpeningDraft) || writeOpeningRecord(pendingOpeningDraft);
        setOpeningDraftTip(retained ? '已保存在本机，等待同步' : '草稿未保存，请保留此页');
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

function syncComposerWorldbookUI() {
  const select = el('composerWorldbookSelect');
  const preview = el('composerWorldbookPreview');
  const newBox = el('composerNewWorldbookFields');
  if (!select || !preview || !newBox) return;
  const val = select.value;
  newBox.classList.toggle('hidden', val !== '__new__');
  if (!val || val === '__new__') {
    preview.classList.add('hidden');
    preview.textContent = '';
    return;
  }
  const book = (state.myWorldbooks || []).find((b) => b.id === val);
  if (!book) {
    preview.classList.add('hidden');
    return;
  }
  const summary = [
    book.genre ? `题材：${book.genre}` : '',
    book.premise ? `前提：${book.premise}` : '',
    book.worldRules ? `核心规则：${book.worldRules}` : '',
  ].filter(Boolean).join('\n');
  preview.textContent = summary || `已选世界书《${book.title}》（${Number(book.entryCount || 0)} 条设定）`;
  preview.classList.remove('hidden');
}

async function populateComposerWorldbooks(preselectId = '') {
  const select = el('composerWorldbookSelect');
  if (!select) return;
  const currentVal = preselectId || select.value || '';
  try {
    const books = await loadMyWorldbooks();
    select.innerHTML = [
      '<option value="">暂不挂载世界书（日后可补挂）</option>',
      ...books.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.title)}${b.genre ? ' · ' + escapeHtml(b.genre) : ''} (${Number(b.entryCount || 0)} 条设定)</option>`),
      '<option value="__new__">+ 同时新建一本专属世界书</option>',
    ].join('');
    if (currentVal && [...select.options].some((o) => o.value === currentVal)) {
      select.value = currentVal;
    }
  } catch { /* ignore */ }
  syncComposerWorldbookUI();
}

el('composerWorldbookSelect')?.addEventListener('change', syncComposerWorldbookUI);

function openComposer(preselectWorldbookId = '') {
  const dialog = el('composerMask');
  if (dialog.open || !state.user) return;
  openingDraftSubmitted = false;
  dialog.showModal();
  el('composerShell').scrollTop = 0;
  restoreOpeningDraft();
  populateComposerWorldbooks(typeof preselectWorldbookId === 'string' ? preselectWorldbookId : '');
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
  const localDraft = pendingOpeningDraft || readOpeningDraft();
  applyOpeningDraft({ manualTitle: '' });
  if (localDraft) applyOpeningDraft(localDraft);
  const controller = new AbortController();
  openingRestoreController = controller;
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const { draft: cloudDraft } = await api('/writing-drafts/opening', { signal: controller.signal });
    if (token !== openingLoadToken) return;
    openingAccountReadFailed = false;
    const localTime = openingDraftEpoch(localDraft);
    const cloudTime = openingDraftEpoch(cloudDraft);
    if (cloudDraft && (!localDraft || cloudTime > localTime)) {
      pendingOpeningDraft = null;
      applyOpeningDraft(cloudDraft);
      writeOpeningRecord({ ...currentOpeningDraft(), needsSync: false, updatedAtEpochMs: cloudTime });
      setOpeningDraftTip('已恢复账号草稿');
    } else if (localDraft && (localDraft.needsSync || (
      localDraft.needsSync === undefined && (!cloudDraft || localTime > cloudTime)
    ))) {
      pendingOpeningDraft = localDraft;
      syncOpeningDraft();
    } else {
      setOpeningDraftTip(localDraft ? '已恢复本机草稿' : '草稿会自动保存');
    }
  } catch {
    if (token !== openingLoadToken) return;
    openingAccountReadFailed = true;
    el('retryOpeningDraft').hidden = false;
    setOpeningDraftTip(localDraft ? '已恢复本机草稿，账号暂未连接' : '暂时无法读取账号草稿');
  } finally {
    clearTimeout(timeout);
    if (openingRestoreController === controller) openingRestoreController = null;
    if (token === openingLoadToken && (localDraft || !openingAccountReadFailed)) {
      el('openingFields').disabled = false;
      const ai = el('openingMode').value === 'ai';
      const title = el(ai ? 'aiProjectName' : 'newProjectName');
      (title.value ? el(ai ? 'aiOpeningText' : 'openingText') : title).focus({ preventScroll: true });
    }
  }
}

function closeComposer() {
  ++openingLoadToken;
  openingRestoreController?.abort();
  el('composerMask').close();
  if (!openingDraftSubmitted) {
    renderCreatorWorkspace();
    Promise.resolve(syncOpeningDraft()).then(refreshCreatorWorkspace);
  }
}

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
['newProjectName', 'openingText', 'aiRequirement', 'aiProjectName', 'aiOpeningText'].forEach((id) => {
  el(id).addEventListener('input', () => {
    if (id === 'openingText') openingCountRefresh();
    scheduleOpeningDraft();
  });
});
window.addEventListener('online', () => {
  if (el('composerMask').open && openingAccountReadFailed) restoreOpeningDraft();
  else syncOpeningDraft();
});

function setButtonBusy(button, busy, text) {
  if (!button) return;
  if (!button.dataset.idleText) button.dataset.idleText = button.textContent;
  button.disabled = busy;
  button.textContent = busy ? text : button.dataset.idleText;
}

function syncCreateMode() {
  const mode = el('openingMode').value;
  el('manualCreatePanel').classList.toggle('hidden', mode !== 'manual');
  el('aiCreatePanel').classList.toggle('hidden', mode !== 'ai');
  el('createProject').textContent = mode === 'ai' ? '用这版草稿创建项目' : '创建项目';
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

function clearCreateFields() {
  clearTimeout(openingCloudTimer);
  pendingOpeningDraft = null;
  el('newProjectName').value = '';
  el('openingText').value = '';
  el('aiRequirement').value = '';
  el('aiProjectName').value = '';
  el('aiOpeningText').value = '';
  if (el('composerWorldbookSelect')) el('composerWorldbookSelect').value = '';
  if (el('composerNewWbTitle')) el('composerNewWbTitle').value = '';
  if (el('composerNewWbGenre')) el('composerNewWbGenre').value = '';
  if (el('composerNewWbPremise')) el('composerNewWbPremise').value = '';
  if (el('composerNewWbRules')) el('composerNewWbRules').value = '';
  syncComposerWorldbookUI();
  try {
    localStorage.removeItem(openingDraftKey());
    localStorage.removeItem(LEGACY_OPENING_DRAFT_KEY);
  } catch { /* 忽略 */ }
  setOpeningDraftTip('账号草稿会自动同步');
}

async function submitAuth(event) {
  event.preventDefault();
  if (el('doLogin').disabled || el('doRegister').disabled) return;
  const registering = event.currentTarget === el('registerForm');
  const username = el(registering ? 'regUser' : 'loginUser').value.trim();
  const password = el(registering ? 'regPass' : 'loginPass').value;
  const submitButton = el(registering ? 'doRegister' : 'doLogin');
  const otherButton = el(registering ? 'doLogin' : 'doRegister');
  let accountCreated = false;
  el('loginStatus').textContent = '';
  el('registerStatus').textContent = '';
  setButtonBusy(submitButton, true, registering ? '注册中…' : '登录中…');
  otherButton.disabled = true;
  try {
    if (registering) {
      await api('/auth/register', { method: 'POST', body: { username, password } });
      accountCreated = true;
      el('loginUser').value = username;
      el('regPass').value = '';
    }
    await api('/auth/login', { method: 'POST', body: { username, password } });
    el('loginPass').value = '';
    const nextPage = new URLSearchParams(location.search).get('next') || '';
    if (/^(life\.html|worldbook\.html)(\?[a-zA-Z0-9_=&%-]+)?$/.test(nextPage)) {
      location.href = './' + nextPage;
      return;
    }
    await bootstrap();
    window.dispatchEvent(new Event('wf-signed-in'));
  } catch (error) {
    if (accountCreated) {
      el('loginStatus').textContent = '账号已创建，请登录。' + userErrorMessage(error);
      el('loginPass').focus();
    } else {
      el(registering ? 'registerStatus' : 'loginStatus').textContent = userErrorMessage(error);
    }
  } finally {
    setButtonBusy(submitButton, false);
    otherButton.disabled = false;
  }
}

el('registerForm').addEventListener('submit', submitAuth);
el('loginForm').addEventListener('submit', submitAuth);

el('btnLogout').onclick = async () => {
  const button = el('btnLogout');
  button.disabled = true;
  try {
    await syncOpeningDraft();
    await api('/auth/logout', { method: 'POST' });
    location.reload();
  } catch (error) {
    button.disabled = false;
    toast(userErrorMessage(error), true);
  }
};

el('openingMode').addEventListener('change', () => {
  syncCreateMode();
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
  if (openingDraftSubmitted || el('openingFields').disabled) return;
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
        await generateProjectDraft();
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

    const wbChoice = el('composerWorldbookSelect')?.value || '';
    if (wbChoice === '__new__') {
      const wbTitle = el('composerNewWbTitle')?.value.trim() || '';
      if (!wbTitle) throw new Error('请填写新建世界书名称，或改选已有/暂不挂载');
      body.createWorldbook = {
        title: wbTitle,
        genre: el('composerNewWbGenre')?.value.trim() || '',
        premise: el('composerNewWbPremise')?.value.trim() || '',
        worldRules: el('composerNewWbRules')?.value.trim() || '',
      };
    } else if (wbChoice) {
      body.worldbookId = wbChoice;
    }

    clearTimeout(openingCloudTimer);
    if (openingCloudPromise) await openingCloudPromise;
    const result = await api('/projects', {
      method: 'POST',
      body,
    });
    if (wbChoice) state.myWorldbooks = null;
    state.selectedProjectId = result.projectId;
    clearCreateFields();
    closeComposer();
    if (Array.isArray(result?.newlyUnlockedAwards) && result.newlyUnlockedAwards.length) {
      announceUnlockedAwards(result.newlyUnlockedAwards);
    } else {
      toast('故事创建成功，等人来接力吧');
    }
  } catch (e) {
    openingDraftSubmitted = false;
    if (openingDraftHasContent(currentOpeningDraft()) || pendingOpeningDraft) scheduleOpeningDraft();
    toast(userErrorMessage(e), true);
    return;
  } finally {
    el('openingFields').disabled = false;
    el('composerClose').disabled = false;
    setButtonBusy(btn, false);
    syncCreateMode();
  }
  try {
    await refreshProjectsAndWorkspace();
    if (state.user.role === 'admin') await refreshAdminData();
  } catch {
    toast('故事已创建，作品列表暂时未能刷新', true);
  }
};

syncCreateMode();


el('btnAdmin').onclick = () => {
  document.getElementById('adminPanel').scrollIntoView({ behavior: 'smooth' });
};

el('btnMessages').onclick = async () => {
  try {
    await openMessageCenter(true);
  } catch (e) { toast(userErrorMessage(e), true); }
};

if (el('btnAwards')) {
  el('btnAwards').onclick = () => openWritingAwardsModal();
}
if (el('closeAwardsModal')) {
  el('closeAwardsModal').onclick = () => closeWritingAwardsModal();
}
if (el('awardsModal')) {
  el('awardsModal').addEventListener('click', (event) => {
    if (event.target === el('awardsModal')) closeWritingAwardsModal();
  });
}

el('markAllRead').onclick = async () => {
  try {
    await api('/messages/mark-all-read', { method: 'POST' });
    state.canCloseMessageModal = true;
    el('closeMsg').disabled = false;
    await openMessageCenter(false, true);
    await refreshUnreadDot();
    await refreshCreatorWorkspace();
    toast('已全部标记为已读');
  } catch (e) { toast(userErrorMessage(e), true); }
};

el('closeMsg').onclick = () => {
  if (state.canCloseMessageModal) closeMessageModal();
};
el('msgModal').addEventListener('click', (event) => {
  if (event.target === el('msgModal') && state.canCloseMessageModal) closeMessageModal();
});

el('sendMsg').onclick = async () => {
  try {
    const targetId = el('msgTarget').value;
    const content = el('msgContent').value.trim();
    state.selectedTargetUserId = targetId;
    await api('/admin/messages', { method: 'POST', body: { toUserId: targetId, content } });
    el('msgContent').value = '';
    toast('消息已发送（不会覆盖历史消息）');
    await refreshAdminData();
  } catch (e) { toast(userErrorMessage(e), true); }
};

el('msgTarget').addEventListener('change', () => {
  state.selectedTargetUserId = el('msgTarget').value;
});
el('loadMoreProjectsBtn').addEventListener('click', toggleLobby);

bootstrap();
