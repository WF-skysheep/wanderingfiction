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
};

const el = (id) => document.getElementById(id);
const toast = (text, isErr = false) => {
  const node = document.querySelector('dialog[open] :is(.js-writing-toast, .toast)') || el('toast');
  node.textContent = text;
  node.style.background = isErr ? '#7f1d1d' : '#1f2937';
  node.classList.add('show');
  setTimeout(() => node.classList.remove('show'), 1800);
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
    toast(err.message, true);
    return;
  }
  state.user = me.user || null;
  authVisible(me.loggedIn);
  el('whoami').textContent = me.loggedIn ? me.user.username : '未登录';
  if (!me.loggedIn) return;

  const admin = state.user.role === 'admin';
  el('btnAdmin').classList.toggle('hidden', !admin);
  el('adminPanel').classList.toggle('hidden', !admin);
  await Promise.all([
    refreshProjects().catch(() => {
      el('projectBriefList').textContent = '作品列表暂时无法加载，请刷新重试。';
    }),
    refreshUnreadDot().catch(() => {}),
    refreshCreatorWorkspace(),
    admin && refreshAdminData().catch((error) => toast(error.message, true)),
  ]);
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

function renderCreatorWorkspace() {
  const workspace = state.workspace;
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
        toast(error.message, true);
      }
    };
  });
  root.querySelectorAll('[data-workspace-opening]').forEach((button) => {
    button.onclick = openComposer;
  });

}

const PROJECT_SUMMARY_PAGE_SIZE = 50;

function syncLoadMoreProjectsButton() {
  const btn = el('loadMoreProjectsBtn');
  if (!btn) return;
  btn.hidden = !state.projectsHasMore;
  btn.disabled = state.projectsLoadingMore;
  btn.textContent = state.projectsLoadingMore ? '加载中...' : '加载更多作品';
}

async function refreshProjects() {
  const data = await api(`/projects?summary=1&page=1&limit=${PROJECT_SUMMARY_PAGE_SIZE}`);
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

  if (!state.selectedProjectId || !state.projects.some((p) => p.id === state.selectedProjectId)) {
    state.selectedProjectId = state.projects[0].id;
  }
  renderProjectBriefList();
  try {
    await loadProjectDetail(state.selectedProjectId);
  } catch (error) {
    detail.innerHTML = '<p class="muted">故事内容加载失败，请稍后重试。</p>';
    toast(error.message, true);
  }
}

async function loadMoreProjects() {
  if (!state.projectsHasMore || state.projectsLoadingMore) return;
  state.projectsLoadingMore = true;
  syncLoadMoreProjectsButton();
  try {
    const nextPage = state.projectsPage + 1;
    const data = await api(`/projects?summary=1&page=${nextPage}&limit=${PROJECT_SUMMARY_PAGE_SIZE}`);
    const existingIds = new Set(state.projects.map((p) => p.id));
    for (const item of data.projects || []) {
      if (!existingIds.has(item.id)) {
        state.projects.push(item);
        existingIds.add(item.id);
      }
    }
    state.projectsPage = nextPage;
    state.projectsHasMore = Boolean(data.hasMore);
    renderProjectBriefList();
  } catch (error) {
    toast(error.message, true);
  } finally {
    state.projectsLoadingMore = false;
    syncLoadMoreProjectsButton();
  }
}

async function refreshProjectsAndWorkspace() {
  await Promise.all([
    refreshProjects(),
    refreshCreatorWorkspace(),
  ]);
}

async function loadProjectDetail(projectId) {
  if (!projectId) return;
  const requestId = ++state.projectDetailRequest;
  el('projectDetail').innerHTML = '<p class="muted">正在加载故事内容...</p>';
  const data = await api('/projects/' + encodeURIComponent(projectId));
  if (requestId !== state.projectDetailRequest || state.selectedProjectId !== projectId) return;
  const index = state.projects.findIndex((project) => project.id === projectId);
  if (!data.project) return;
  if (index >= 0) state.projects[index] = data.project;
  else state.projects.push(data.project);
  renderProjectBriefList();
  renderSelectedProjectDetail();
}

function renderProjectBriefList() {
  const list = el('projectBriefList');
  const focusedId = document.activeElement?.dataset.projectBriefId;
  list.innerHTML = state.projects.map((p) => {
    const active = p.id === state.selectedProjectId;
    const st = projectStats(p);
    const parts = [`${st.segs} 段约 ${st.chars} 字`];
    if (p.status === 'completed') {
      parts.unshift('✅ 已完结');
    } else {
      parts.unshift('连载中');
      parts.push(p.currentWriterName ? '✍️ ' + p.currentWriterName : '虚位以待');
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
        toast(error.message, true);
      });
    };
  });
}

el('returnProjectList').onclick = () => {
  const selected = el('projectBriefList').querySelector('[aria-pressed="true"]');
  selected?.focus({ preventScroll: true });
  selected?.scrollIntoView({ block: 'center', behavior: 'instant' });
};

function projectStats(p) {
  if (!Array.isArray(p.continuations)) {
    return {
      segs: Number(p.continuationCount || 0),
      chars: Number(p.characterCount || 0),
      authors: Number(p.authorCount || 0),
    };
  }
  const lines = p.continuations || [];
  const chars = lines.reduce((sum, x) => sum + String(x.content || '').length, 0);
  const authors = new Set(lines.map((x) => x.authorId || x.authorName)).size;
  return { segs: lines.length, chars, authors };
}

function hasContinuationHandoff(handoff) {
  return Boolean(
    handoff &&
    (handoff.progress || handoff.openThreads || handoff.nextSuggestion)
  );
}

function renderContinuationHandoff(handoff, title = '接力交接') {
  if (!hasContinuationHandoff(handoff)) return '';
  return `
    <div class="handoff-note">
      <h4>${escapeHtml(title)}</h4>
      <dl>
        ${handoff.progress
          ? `<dt>本段推进</dt><dd>${escapeHtml(handoff.progress)}</dd>`
          : ''}
        ${handoff.openThreads
          ? `<dt>未解线索</dt><dd>${escapeHtml(handoff.openThreads)}</dd>`
          : ''}
        ${handoff.nextSuggestion
          ? `<dt>下一棒建议</dt><dd>${escapeHtml(handoff.nextSuggestion)}</dd>`
          : ''}
      </dl>
    </div>
  `;
}

function writingContextSection(title, content, tab = '') {
  return `
    <section class="writing-context-section">
      <h4>${escapeHtml(title)}</h4>
      ${content}
      ${tab
        ? `<button class="ghost" type="button" data-writing-context-tab="${tab}">在协作室查看</button>`
        : ''}
    </section>
  `;
}

function renderWritingContext(context) {
  const latest = context?.latestHandoff;
  const latestHandoff = latest?.handoff || {};
  const latestBody = latest
    ? (
      hasContinuationHandoff(latestHandoff)
        ? renderContinuationHandoff(
          latestHandoff,
          `第 ${latest.continuationSeq} 段 · ${latest.authorName}`
        )
        : `<p>第 ${Number(latest.continuationSeq || 0)} 段 · ${escapeHtml(latest.authorName || '已删除用户')}</p>
           <p class="meta">${escapeHtml(latest.contentPreview || '上一段尚未填写交接单。')}</p>`
    )
    : '<p class="muted">这是故事的第一棒，还没有上一段交接。</p>';
  const outline = Array.isArray(context?.outline) ? context.outline : [];
  const activeOutline = context?.activeOutlineNode || null;
  const outlineBody = outline.length
    ? `
      ${activeOutline
        ? `<p><strong>当前目标 · ${escapeHtml(activeOutline.title)}</strong><br>
            ${escapeHtml(activeOutline.description || activeOutline.statusLabel)}
          </p>`
        : ''}
      ${outline
        .filter((node) => !activeOutline || node.id !== activeOutline.id)
        .slice(0, 7)
        .map((node) => `
        <p>
          <strong>${escapeHtml(node.statusLabel)} · ${escapeHtml(node.title)}</strong>
          ${node.description ? `<br>${escapeHtml(node.description)}` : ''}
        </p>
      `).join('')}
    `
    : '<p class="muted">团队还没有建立共同大纲。</p>';
  const discussions = Array.isArray(context?.adoptedDiscussions)
    ? context.adoptedDiscussions
    : [];
  const discussionBody = discussions.length
    ? discussions.map((item) => `
        <p><strong>${escapeHtml(item.categoryLabel)}</strong> ·
          ${escapeHtml(item.outcome || item.proposal)}
        </p>
      `).join('')
    : '<p class="muted">还没有已采纳的创作结论。</p>';
  const tasks = Array.isArray(context?.activeTasks) ? context.activeTasks : [];
  const taskBody = tasks.length
    ? tasks.map((task) => `
        <p><strong>${escapeHtml(task.title)}</strong> ·
          ${escapeHtml(task.assigneeName || '待认领')}
          ${task.dueDate ? ` · ${escapeHtml(task.dueDate)}` : ''}
        </p>
      `).join('')
    : '<p class="muted">没有与你当前接棒直接相关的待办。</p>';
  const reviews = Array.isArray(context?.openReviews) ? context.openReviews : [];
  const reviewBody = reviews.length
    ? reviews.map((review) => `
        <p><strong>第 ${Number(review.continuationSeq || 0)} 段 · ${escapeHtml(review.categoryLabel)}</strong><br>
          ${escapeHtml(review.content)}
        </p>
      `).join('')
    : '<p class="muted">你在本项目没有待处理评审。</p>';
  const worldbooks = Array.isArray(context?.worldbooks) ? context.worldbooks : [];
  const worldbookBody = worldbooks.length
    ? worldbooks.map((book) => {
        const entryNames = (book.entries || []).map((entry) => entry.title).filter(Boolean);
        return `
          <p><strong>《${escapeHtml(book.title)}》</strong> ·
            ${escapeHtml(book.premise || book.coreConflict || '查看共享设定')}
          </p>
          ${entryNames.length
            ? `<p class="meta">条目：${escapeHtml(entryNames.join('、'))}</p>`
            : ''}
        `;
      }).join('')
    : '<p class="muted">该小说还没有关联世界书。</p>';
  const counts = context?.counts || {};

  return `
    <div class="writing-context-body">
      <p class="writing-context-summary">
        ${Number(counts.adoptedDiscussions || 0)} 条采纳结论 ·
        ${Number(counts.outlineOpen || 0)} 个待推进大纲节点 ·
        ${Number(counts.activeTasks || 0)} 项相关待办 ·
        ${Number(counts.openReviews || 0)} 条本人待处理评审 ·
        ${Number(counts.worldbooks || 0)} 本共享世界书
      </p>
      <div class="writing-context-grid">
        ${writingContextSection(
          '创作方向',
          `<p>${escapeHtml(context?.brief || '项目方尚未填写创作方向。')}</p>`,
          'brief'
        )}
        ${writingContextSection('共同大纲', outlineBody, 'outline')}
        ${writingContextSection('上一棒交接', latestBody)}
        ${writingContextSection('已采纳结论', discussionBody, 'discussions')}
        ${writingContextSection('当前待办', taskBody, 'tasks')}
        ${writingContextSection('我的待处理评审', reviewBody, 'reviews')}
        ${writingContextSection('共享世界书', worldbookBody, 'worldbooks')}
      </div>
    </div>
  `;
}

function renderProjectFeedbackItems(items) {
  if (!Array.isArray(items) || !items.length) {
    return '<p class="muted">还没有作品回响。</p>';
  }
  return items.map((item) => {
    const author = item.authorId
      ? `<button class="creator-link js-feedback-author" type="button" data-creator-id="${escapeHtml(item.authorId)}">${escapeHtml(item.authorName)}</button>`
      : escapeHtml(item.authorName || '已删除用户');
    const helpfulLabel = `有帮助${Number(item.helpfulCount || 0) ? ` ${Number(item.helpfulCount || 0)}` : ''}`;
    const response = item.creatorResponse;
    const linkedAction = item.linkedAction;
    return `
      <article class="project-feedback-item" data-feedback-id="${escapeHtml(item.id)}">
        <div class="project-feedback-meta">
          <span class="project-feedback-type" data-category="${escapeHtml(item.category)}">
            ${escapeHtml(item.categoryLabel)}
          </span>
          <span>${author}</span>
          <span>·</span>
          <time>${fmtTime(item.createdAt)}</time>
        </div>
        <p class="project-feedback-content">${escapeHtml(item.content)}</p>
        ${response ? `
          <div class="project-feedback-response">
            <div class="project-feedback-response-head">
              <span>创作者回应</span>
              <span>·</span>
              <span>${escapeHtml(response.responderName)}</span>
              ${response.respondedAt ? `<span>·</span><time>${fmtTime(response.respondedAt)}</time>` : ''}
            </div>
            <p>${escapeHtml(response.content)}</p>
          </div>
        ` : ''}
        <div class="project-feedback-actions">
          ${item.canMarkHelpful
            ? `<button class="${item.isHelpful ? 'soft' : 'ghost'} js-feedback-helpful" type="button">
                ${item.isHelpful
                  ? `已标记有帮助${Number(item.helpfulCount || 0) ? ` ${Number(item.helpfulCount || 0)}` : ''}`
                  : helpfulLabel}
              </button>`
            : `<span class="meta">${helpfulLabel}</span>`}
          ${item.canManage
            ? `<button class="ghost js-feedback-response-toggle" type="button">
                ${response ? '修改回应' : '回应'}
              </button>`
            : ''}
          ${item.canManage && !linkedAction
            ? '<button class="ghost js-feedback-convert" type="button" data-target="discussion">转为讨论</button>'
            : ''}
          ${item.canManage && !linkedAction
            ? '<button class="ghost js-feedback-convert" type="button" data-target="task">转为任务</button>'
            : ''}
          ${linkedAction
            ? `<button class="soft js-feedback-open-linked" type="button"
                data-linked-type="${escapeHtml(linkedAction.type)}"
                data-linked-id="${escapeHtml(linkedAction.id)}">
                ${escapeHtml(linkedAction.label)}
              </button>`
            : ''}
          ${item.canDelete
            ? '<button class="ghost js-feedback-delete" type="button">删除</button>'
            : ''}
        </div>
        ${item.canManage ? `
          <form class="project-feedback-response-form js-feedback-response-form hidden">
            <label>
              创作者回应
              <textarea class="js-feedback-response-input" maxlength="600"
                placeholder="回应这条回响">${escapeHtml(response?.content || '')}</textarea>
            </label>
            <div class="project-feedback-response-buttons">
              <button class="js-feedback-response-save" type="submit">保存</button>
              <button class="ghost js-feedback-response-cancel" type="button">取消</button>
            </div>
          </form>
        ` : ''}
      </article>
    `;
  }).join('');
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

  let penBanner = '';
  if (canWrite) {
    penBanner = '<p class="pen-banner">你正在执笔。</p>';
  } else if (p.status === 'in_progress' && p.currentWriterId) {
    penBanner = `<p class="pen-banner occupied">${escapeHtml(p.currentWriterName || '有人')} 正在执笔。</p>`;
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
      ${Number(p.subscriberCount || 0)} 人追更 ·
      <span class="js-feedback-count">${Number(p.feedbackCount || 0)}</span> 条回响
    </p>
    ${penBanner}

    <div class="row project-reading-actions">
      ${canWrite ? '<button class="js-focus-write" type="button">继续写作</button>' : ''}
      ${canClaim ? '<button class="js-claim" type="button">接力续写</button>' : ''}
      <button class="ghost js-reader" type="button">沉浸阅读</button>
      <section class="writing-menu">
        <div class="row">
          <button class="ghost js-collaboration" type="button">协作室</button>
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
        const canReviseLine = isAdmin || line.authorId === state.user.id;
        const revisionCount = Number(line.revisionCount || 0);
        return `
          <div class="line">
            <div class="line-head">
              ${line.authorId
                ? `<button class="creator-link js-creator-profile" type="button" data-creator-id="${escapeHtml(line.authorId)}">${escapeHtml(line.authorName)}</button>`
                : escapeHtml(line.authorName)}
              · ${fmtTime(line.createdAt)}
              ${revisionCount ? ` · 已修订 ${revisionCount} 次` : ''}
            </div>
            <p class="line-content">${escapeHtml(line.content)}</p>
            ${line.outlineNode
              ? `<span class="line-outline">大纲 · ${escapeHtml(line.outlineNode.title)}</span>`
              : ''}
            ${renderContinuationHandoff(line.handoff)}
            <section class="line-menu">
              <div class="line-actions">
              <button
                class="ghost js-review-line"
                type="button"
                data-line-id="${escapeHtml(line.id)}"
              >评审本段</button>
              ${canReviseLine
                ? `<button
                    class="soft js-revise-line"
                    type="button"
                    data-line-id="${escapeHtml(line.id)}"
                  >修订本段</button>`
                : ''}
              ${revisionCount
                ? `<button
                    class="ghost js-revision-history"
                    type="button"
                    data-line-id="${escapeHtml(line.id)}"
                  >版本记录 ${revisionCount}</button>`
                : ''}
              ${canDeleteLine
                ? `<button class="ghost js-del-line" type="button" data-line-id="${escapeHtml(line.id)}">删除这条续写</button>`
                : ''}
              </div>
            </section>
          </div>
        `;
      }).join('')}
    </div>

    <section class="project-feedback">
      <strong class="action-heading">作品回响</strong>
      <form class="project-feedback-compose js-feedback-compose">
        <label>
          回响类型
          <select class="js-feedback-category" aria-label="回响类型">
            <option value="highlight">喜欢的亮点</option>
            <option value="question">想继续了解</option>
            <option value="inspiration">联想到的灵感</option>
            <option value="suggestion">建设性建议</option>
          </select>
        </label>
        <label>
          回响内容
          <textarea
            class="js-feedback-content"
            maxlength="600"
            placeholder="写下具体段落、人物或设定带给你的感受"
          ></textarea>
        </label>
        <button class="js-feedback-submit" type="submit">留下回响</button>
      </form>
      <div class="js-feedback-list" aria-live="polite">
        <p class="muted">正在读取作品回响...</p>
      </div>
    </section>

    ${canWrite ? `
    <dialog class="continuation-dialog" aria-labelledby="continuationTitle">
      <div class="focus-editor">
        <header class="focus-editor-head">
          <h2 id="continuationTitle">${escapeHtml(p.name)}</h2>
          <button class="ghost js-close-write" type="button">返回作品</button>
        </header>
        <textarea class="js-content" aria-label="续写正文" placeholder="接着上一段写下去…" autofocus></textarea>
        <div class="focus-editor-actions">
          <p class="word-count js-word-count">0 / 12000 字<span class="draft-tip js-draft-tip"></span> <button class="ghost js-retry-draft" type="button" hidden>重试读取</button></p>
          <div class="row continuation-buttons">
            <button class="js-submit" type="button">提交续写</button>
            <button class="ghost js-release-write" type="button">只移交续写权</button>
          </div>
        </div>
        <section class="focus-editor-notes">
          <strong class="action-heading">写作参考与交接</strong>
          <section class="writing-context js-writing-context">
            <strong class="action-heading">创作上下文</strong>
            <div class="js-writing-context-body">
              <p class="muted">正在读取创作上下文…</p>
            </div>
          </section>
          <section class="writing-outline-link">
            <h4>关联共同大纲</h4>
            <div class="writing-outline-controls">
              <select class="js-outline-node" aria-label="本段对应的大纲节点">
                <option value="">正在读取共同大纲…</option>
              </select>
              <label class="writing-outline-complete">
                <input class="js-outline-complete" type="checkbox" disabled />
                本段完成这个节点
              </label>
            </div>
          </section>
          <section class="handoff-editor">
            <div class="handoff-editor-head">
              <h4>交给下一棒</h4>
              <button class="ghost js-ai-handoff" type="button">AI 整理交接</button>
            </div>
            <div class="handoff-fields">
              <label>本段推进<textarea class="js-handoff-progress" maxlength="800"></textarea></label>
              <label>未解线索<textarea class="js-handoff-threads" maxlength="800"></textarea></label>
              <label>下一棒建议<textarea class="js-handoff-suggestion" maxlength="800"></textarea></label>
            </div>
          </section>
        </section>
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
          communityLoaded.delete('subscriptions');
          communityLoaded.delete('feed');
          renderProjectBriefList();
          renderSelectedProjectDetail();
          toast(subscribed ? '已取消追更' : '已追更，更新会进入动态和创作通知');
        } catch (error) {
          setButtonBusy(subscriptionBtn, false);
          toast(error.message, true);
        }
      };
    }

    const feedbackList = card.querySelector('.js-feedback-list');
    const feedbackCount = card.querySelector('.js-feedback-count');
    const feedbackForm = card.querySelector('.js-feedback-compose');
    const feedbackCategory = card.querySelector('.js-feedback-category');
    const feedbackContent = card.querySelector('.js-feedback-content');
    const feedbackSubmit = card.querySelector('.js-feedback-submit');
    async function loadProjectFeedback() {
      if (!feedbackList) return;
      feedbackList.innerHTML = '<p class="muted">正在读取作品回响...</p>';
      try {
        const data = await api(
          '/projects/' + encodeURIComponent(pid) + '/feedback'
        );
        const items = Array.isArray(data.feedback) ? data.feedback : [];
        const project = state.projects.find((item) => item.id === pid);
        if (project) project.feedbackCount = Number(data.total || items.length);
        if (feedbackCount) {
          feedbackCount.textContent = String(Number(data.total || items.length));
        }
        feedbackList.innerHTML = renderProjectFeedbackItems(items);
        feedbackList.querySelectorAll('.js-feedback-author').forEach((button) => {
          button.onclick = () => openCommunityCreator(button.dataset.creatorId);
        });
        feedbackList.querySelectorAll('.js-feedback-helpful').forEach((button) => {
          button.onclick = async () => {
            const item = button.closest('[data-feedback-id]');
            const feedback = items.find(
              (entry) => entry.id === item?.dataset.feedbackId
            );
            if (!feedback) return;
            setButtonBusy(button, true, feedback.isHelpful ? '取消中...' : '标记中...');
            try {
              await api(
                '/projects/' + encodeURIComponent(pid) +
                  '/feedback/' + encodeURIComponent(feedback.id) +
                  '/helpful',
                { method: feedback.isHelpful ? 'DELETE' : 'POST' }
              );
              await loadProjectFeedback();
            } catch (error) {
              setButtonBusy(button, false);
              toast(error.message, true);
            }
          };
        });
        feedbackList.querySelectorAll('.js-feedback-response-toggle').forEach((button) => {
          button.onclick = () => {
            const item = button.closest('[data-feedback-id]');
            const form = item?.querySelector('.js-feedback-response-form');
            if (!form) return;
            const willOpen = form.classList.contains('hidden');
            feedbackList.querySelectorAll('.js-feedback-response-form').forEach((other) => {
              if (other !== form) other.classList.add('hidden');
            });
            form.classList.toggle('hidden', !willOpen);
            if (willOpen) form.querySelector('.js-feedback-response-input')?.focus();
          };
        });
        feedbackList.querySelectorAll('.js-feedback-response-cancel').forEach((button) => {
          button.onclick = () => {
            button.closest('.js-feedback-response-form')?.classList.add('hidden');
          };
        });
        feedbackList.querySelectorAll('.js-feedback-response-form').forEach((form) => {
          form.onsubmit = async (event) => {
            event.preventDefault();
            const item = form.closest('[data-feedback-id]');
            const feedbackId = item?.dataset.feedbackId || '';
            const input = form.querySelector('.js-feedback-response-input');
            const response = input?.value.trim() || '';
            const saveButton = form.querySelector('.js-feedback-response-save');
            if (!feedbackId || !response) {
              toast('请先写下回应', true);
              input?.focus();
              return;
            }
            setButtonBusy(saveButton, true, '保存中...');
            try {
              await api(
                '/projects/' + encodeURIComponent(pid) +
                  '/feedback/' + encodeURIComponent(feedbackId) + '/response',
                { method: 'POST', body: { response } }
              );
              await loadProjectFeedback();
              toast('回应已保存');
            } catch (error) {
              setButtonBusy(saveButton, false);
              toast(error.message, true);
            }
          };
        });
        feedbackList.querySelectorAll('.js-feedback-convert').forEach((button) => {
          button.onclick = async () => {
            const item = button.closest('[data-feedback-id]');
            const feedbackId = item?.dataset.feedbackId || '';
            const target = button.dataset.target;
            const targetLabel = target === 'task' ? '创作任务' : '协作讨论';
            if (!feedbackId || !confirm(`确认将这条回响转为${targetLabel}？转化后不能更改。`)) {
              return;
            }
            setButtonBusy(button, true, '转化中...');
            try {
              await api(
                '/projects/' + encodeURIComponent(pid) +
                  '/feedback/' + encodeURIComponent(feedbackId) + '/convert',
                { method: 'POST', body: { target } }
              );
              communityLoaded.delete('feed');
              await loadProjectFeedback();
              toast(`已转为${targetLabel}`);
            } catch (error) {
              setButtonBusy(button, false);
              toast(error.message, true);
            }
          };
        });
        feedbackList.querySelectorAll('.js-feedback-open-linked').forEach((button) => {
          button.onclick = () => {
            const type = button.dataset.linkedType;
            const linkedId = button.dataset.linkedId || '';
            openCollaboration(
              pid,
              type === 'task' ? 'tasks' : 'discussions',
              type === 'discussion' ? { discussionId: linkedId } : {}
            );
          };
        });
        feedbackList.querySelectorAll('.js-feedback-delete').forEach((button) => {
          button.onclick = async () => {
            const item = button.closest('[data-feedback-id]');
            const feedbackId = item?.dataset.feedbackId || '';
            if (!feedbackId || !confirm('确认删除这条作品回响？')) return;
            setButtonBusy(button, true, '删除中...');
            try {
              await api(
                '/projects/' + encodeURIComponent(pid) +
                  '/feedback/' + encodeURIComponent(feedbackId),
                { method: 'DELETE' }
              );
              communityLoaded.delete('feed');
              await loadProjectFeedback();
              toast('作品回响已删除');
            } catch (error) {
              setButtonBusy(button, false);
              toast(error.message, true);
            }
          };
        });
      } catch (error) {
        feedbackList.innerHTML =
          `<p class="muted">${escapeHtml(error.message)}，请稍后重试。</p>`;
      }
    }
    if (feedbackForm) {
      feedbackForm.onsubmit = async (event) => {
        event.preventDefault();
        const content = feedbackContent?.value.trim() || '';
        if (!content) {
          toast('请先写下具体回响', true);
          feedbackContent?.focus();
          return;
        }
        setButtonBusy(feedbackSubmit, true, '发布中...');
        try {
          await api(
            '/projects/' + encodeURIComponent(pid) + '/feedback',
            {
              method: 'POST',
              body: {
                category: feedbackCategory?.value || 'highlight',
                content,
              },
            }
          );
          if (feedbackContent) feedbackContent.value = '';
          communityLoaded.delete('feed');
          await loadProjectFeedback();
          toast('作品回响已发布');
        } catch (error) {
          toast(error.message, true);
        } finally {
          setButtonBusy(feedbackSubmit, false);
        }
      };
    }
    loadProjectFeedback();

    const outlineNodeEl = card.querySelector('.js-outline-node');
    const outlineCompleteEl = card.querySelector('.js-outline-complete');
    let pendingOutlineNodeId = '';
    function applyOutlineSelection(outlineNodeId) {
      pendingOutlineNodeId = String(outlineNodeId || '');
      if (!outlineNodeEl) return;
      const exists = Array.from(outlineNodeEl.options)
        .some((option) => option.value === pendingOutlineNodeId);
      outlineNodeEl.value = exists ? pendingOutlineNodeId : '';
      if (exists) pendingOutlineNodeId = '';
      if (outlineCompleteEl) {
        outlineCompleteEl.disabled = !outlineNodeEl.value;
        if (!outlineNodeEl.value) outlineCompleteEl.checked = false;
      }
    }
    function populateWritingOutline(nodes) {
      if (!outlineNodeEl) return;
      const current = pendingOutlineNodeId || outlineNodeEl.value;
      const writableNodes = (Array.isArray(nodes) ? nodes : [])
        .filter((node) => node.status !== 'drafted');
      outlineNodeEl.innerHTML = `
        <option value="">不关联大纲节点</option>
        ${writableNodes.map((node) => `
          <option value="${escapeHtml(node.id)}">
            ${escapeHtml(node.statusLabel)} · ${escapeHtml(node.title)}
          </option>
        `).join('')}
      `;
      applyOutlineSelection(current);
    }

    const writingContextBody = card.querySelector('.js-writing-context-body');
    if (writingContextBody) {
      api('/projects/' + pid + '/writing-context').then((data) => {
        const context = data.context || {};
        writingContextBody.innerHTML = renderWritingContext(context);
        populateWritingOutline(context.outline);
        writingContextBody.querySelectorAll('[data-writing-context-tab]').forEach((button) => {
          button.onclick = () => {
            writingDialog?.close();
            openCollaboration(pid, button.dataset.writingContextTab);
          };
        });
      }).catch((error) => {
        populateWritingOutline([]);
        writingContextBody.innerHTML =
          `<p class="muted">${escapeHtml(error.message)}，可直接前往协作室查看。</p>`;
      });
    }

    card.querySelectorAll('.js-review-line').forEach((button) => {
      button.onclick = () => openCollaboration(pid, 'reviews', {
        continuationId: button.dataset.lineId,
      });
    });
    card.querySelectorAll('.js-revise-line, .js-revision-history').forEach((button) => {
      button.onclick = () => openRevision(pid, button.dataset.lineId);
    });

    const claimBtn = card.querySelector('.js-claim');
    if (claimBtn) claimBtn.onclick = async () => {
      setButtonBusy(claimBtn, true, '正在接笔…');
      try {
        await api('/projects/' + pid + '/claim', { method: 'POST' });
        if (state.selectedProjectId === pid) state.focusWriteAfterRender = pid;
        await refreshProjectsAndWorkspace();
      } catch (e) {
        toast(e.message, true);
      } finally {
        setButtonBusy(claimBtn, false);
      }
    };

    // —— 书写区：正文与交接单统一保存、恢复和提交 ——
    const contentEl = card.querySelector('.js-content');
    const handoffProgressEl = card.querySelector('.js-handoff-progress');
    const handoffThreadsEl = card.querySelector('.js-handoff-threads');
    const handoffSuggestionEl = card.querySelector('.js-handoff-suggestion');
    const handoffInputs = [
      handoffProgressEl,
      handoffThreadsEl,
      handoffSuggestionEl,
    ].filter(Boolean);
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
        handoff: {
          progress: String(draft?.handoff?.progress || ''),
          openThreads: String(draft?.handoff?.openThreads || ''),
          nextSuggestion: String(draft?.handoff?.nextSuggestion || ''),
        },
        outlineNodeId: String(draft?.outlineNodeId || ''),
        completeOutlineNode: draft?.completeOutlineNode === true,
        updatedAt: draft?.updatedAt || '',
        updatedAtEpochMs: Number(draft?.updatedAtEpochMs || 0),
        pendingSync: draft?.pendingSync === true,
      };
    }

    function currentContinuationDraft() {
      return normalizedContinuationDraft({
        content: contentEl?.value || '',
        handoff: {
          progress: handoffProgressEl?.value || '',
          openThreads: handoffThreadsEl?.value || '',
          nextSuggestion: handoffSuggestionEl?.value || '',
        },
        outlineNodeId: outlineNodeEl?.value || pendingOutlineNodeId || '',
        completeOutlineNode: Boolean(
          (outlineNodeEl?.value || pendingOutlineNodeId) &&
          outlineCompleteEl?.checked
        ),
        updatedAtEpochMs: Date.now(),
      });
    }

    function hasContinuationDraft(draft) {
      const record = normalizedContinuationDraft(draft);
      return Boolean(
        record.content ||
        record.handoff.progress ||
        record.handoff.openThreads ||
        record.handoff.nextSuggestion ||
        record.outlineNodeId
      );
    }

    function continuationDraftFingerprint(draft) {
      const record = normalizedContinuationDraft(draft);
      return JSON.stringify([
        record.content,
        record.handoff,
        record.outlineNodeId,
        record.completeOutlineNode,
      ]);
    }

    function applyContinuationDraft(draft) {
      const record = normalizedContinuationDraft(draft);
      if (contentEl) contentEl.value = record.content;
      if (handoffProgressEl) handoffProgressEl.value = record.handoff.progress;
      if (handoffThreadsEl) handoffThreadsEl.value = record.handoff.openThreads;
      if (handoffSuggestionEl) handoffSuggestionEl.value = record.handoff.nextSuggestion;
      applyOutlineSelection(record.outlineNodeId);
      if (outlineCompleteEl) {
        outlineCompleteEl.checked = Boolean(
          record.outlineNodeId && record.completeOutlineNode
        );
      }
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
        body: {
          content: draft.content,
          handoff: draft.handoff,
          outlineNodeId: draft.outlineNodeId,
          completeOutlineNode: draft.completeOutlineNode,
        },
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
      card.querySelector('.focus-editor-notes').inert = !ready;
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
      const n = contentEl.value.length;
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
        markContinuationDraftChanged();
      });
      [...handoffInputs, contentEl].forEach((input) => {
        input.addEventListener('blur', () => {
          if (pendingDraft && !draftSubmitted) syncContinuationDraft();
        });
      });
      handoffInputs.forEach((input) => {
        input.addEventListener('input', markContinuationDraftChanged);
      });
      if (outlineNodeEl) {
        outlineNodeEl.addEventListener('change', () => {
          applyOutlineSelection(outlineNodeEl.value);
          markContinuationDraftChanged();
        });
      }
      if (outlineCompleteEl) {
        outlineCompleteEl.addEventListener('change', markContinuationDraftChanged);
      }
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

    const aiHandoffBtn = card.querySelector('.js-ai-handoff');
    if (aiHandoffBtn) aiHandoffBtn.onclick = async () => {
      const content = contentEl?.value.trim() || '';
      if (!content) {
        toast('请先写下本次续写正文，再整理交接单', true);
        return;
      }
      setButtonBusy(aiHandoffBtn, true, '整理中…');
      try {
        const data = await api('/projects/' + pid + '/handoff-draft', {
          method: 'POST',
          body: { content },
        });
        const handoff = data.handoff || {};
        if (handoffProgressEl) handoffProgressEl.value = handoff.progress || '';
        if (handoffThreadsEl) handoffThreadsEl.value = handoff.openThreads || '';
        if (handoffSuggestionEl) {
          handoffSuggestionEl.value = handoff.nextSuggestion || '';
        }
        markContinuationDraftChanged();
        toast('交接单已整理，可继续修改');
      } catch (error) {
        toast(error.message, true);
      } finally {
        setButtonBusy(aiHandoffBtn, false);
      }
    };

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
      const {
        content,
        handoff,
        outlineNodeId,
        completeOutlineNode,
      } = draft;
      if (content.length > 12000) {
        toast('续写内容超过 12000 字上限，请精简后再提交', true);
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
        toast('请先清空正文、交接和大纲关联，再移交续写权', true);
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
        await api('/projects/' + pid + '/continue', {
          method: 'POST',
          body: {
            content,
            handoff,
            outlineNodeId,
            completeOutlineNode,
          },
        });
        try { localStorage.removeItem(draftKey); } catch { /* 忽略 */ }
        writingDialog.close();
        toast(releaseOnly ? '已移交续写权' : '续写已提交，续写权已移交');
        refreshProjectsAndWorkspace().catch(() => toast('已提交，刷新页面可查看最新作品', true));
      } catch (e) {
        draftSubmitted = false;
        scheduleContinuationDraft();
        toast(e.message, true);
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
      } catch (e) { toast(e.message, true); }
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
      } catch (e) { toast(e.message, true); }
    };

    const reopenBtn = card.querySelector('.js-reopen');
    if (reopenBtn) reopenBtn.onclick = async () => {
      try {
        await api('/projects/' + pid + '/reopen', { method: 'POST' });
        toast('项目已重新开放');
        await refreshProjectsAndWorkspace();
        await refreshAdminData();
      } catch (e) { toast(e.message, true); }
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
        } catch (e) { toast(e.message, true); }
      };
    });
}

let revisionProjectId = null;
let revisionContinuationId = null;
let revisionData = null;
let revisionRequestId = 0;
let revisionFocusId = '';

function renderRevisionHistory() {
  const revisions = Array.isArray(revisionData?.revisions) ? revisionData.revisions : [];
  el('revisionHistory').innerHTML = revisions.length
    ? revisions.map((revision, index) => `
        <article
          class="revision-history-item ${revision.id === revisionFocusId ? 'focused' : ''}"
          data-revision-id="${escapeHtml(revision.id)}"
        >
          <div class="revision-history-head">
            <div>
              <strong>版本 ${revisions.length - index} · ${escapeHtml(revision.editorName)}</strong>
              <span class="meta"> · ${fmtTime(revision.createdAt)} ·
                ${Number(revision.beforeLength || 0)} → ${Number(revision.afterLength || 0)} 字
              </span>
            </div>
            <button
              class="ghost js-view-revision"
              type="button"
              data-revision-id="${escapeHtml(revision.id)}"
            >查看前后版本</button>
          </div>
          <p>${escapeHtml(revision.note)}</p>
          <p class="meta">
            修改后：${escapeHtml(revision.afterPreview || '')}
          </p>
          ${(revision.linkedReviews || []).length
            ? `<div class="revision-linked-reviews">${
                revision.linkedReviews.map((review) =>
                  `<span>${escapeHtml(review.categoryLabel)} · ${escapeHtml(review.authorName)}</span>`
                ).join('')
              }</div>`
            : ''}
          <div data-revision-detail="${escapeHtml(revision.id)}"></div>
        </article>
      `).join('')
    : '<p class="review-empty">还没有修订记录。</p>';

  el('revisionHistory').querySelectorAll('.js-view-revision').forEach((button) => {
    button.onclick = async () => {
      const revisionId = button.dataset.revisionId;
      const detail = el('revisionHistory').querySelector(
        '[data-revision-detail="' + revisionId + '"]'
      );
      if (!detail) return;
      if (detail.dataset.loaded === 'true') {
        detail.classList.toggle('hidden');
        button.textContent = detail.classList.contains('hidden') ? '查看前后版本' : '收起版本';
        return;
      }
      setButtonBusy(button, true, '读取中...');
      try {
        const result = await api(
          '/projects/' + encodeURIComponent(revisionProjectId) +
          '/continuations/' + encodeURIComponent(revisionContinuationId) +
          '/revisions/' + encodeURIComponent(revisionId)
        );
        detail.dataset.loaded = 'true';
        detail.innerHTML = `
          <div class="revision-comparison">
            <div class="revision-snapshot">
              <strong>修改前</strong>
              <p>${escapeHtml(result.revision.beforeContent)}</p>
            </div>
            <div class="revision-snapshot">
              <strong>修改后</strong>
              <p>${escapeHtml(result.revision.afterContent)}</p>
            </div>
          </div>
        `;
        button.dataset.idleText = '收起版本';
      } catch (error) {
        toast(error.message, true);
      } finally {
        setButtonBusy(button, false);
      }
    };
  });

  if (revisionFocusId) {
    const focusedId = revisionFocusId;
    revisionFocusId = '';
    requestAnimationFrame(() => {
      const item = Array.from(
        el('revisionHistory').querySelectorAll('[data-revision-id]')
      ).find((candidate) => candidate.dataset.revisionId === focusedId);
      item?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
}

function renderRevision() {
  if (!revisionData) return;
  el('revisionLoading').classList.add('hidden');
  el('revisionTitle').textContent =
    '《' + revisionData.projectName + '》第 ' + revisionData.continuationSeq + ' 段';
  el('revisionMeta').textContent =
    revisionData.authorName + ' · ' + revisionData.revisionCount + ' 次修订';
  el('revisionEditor').classList.toggle('hidden', !revisionData.canEdit);
  if (revisionData.canEdit) {
    el('revisionContent').value = revisionData.currentContent || '';
    el('revisionContentCount').textContent =
      el('revisionContent').value.length + ' / 12000 字';
    el('revisionNote').value = '';
    const reviews = Array.isArray(revisionData.openReviews)
      ? revisionData.openReviews
      : [];
    el('revisionOpenReviews').innerHTML = reviews.length
      ? `
          <h4>本次处理的待评审</h4>
          <div class="revision-review-list">
            ${reviews.map((review) => `
              <label class="revision-review-option">
                <input
                  type="checkbox"
                  value="${escapeHtml(review.id)}"
                  data-revision-review
                />
                <span>
                  <strong>${escapeHtml(review.categoryLabel)} · ${escapeHtml(review.authorName)}</strong>
                  ${escapeHtml(review.content)}
                </span>
              </label>
            `).join('')}
          </div>
        `
      : '<p class="meta">当前没有待处理评审。</p>';
  }
  renderRevisionHistory();
}

async function loadRevision(projectId, continuationId) {
  const requestId = ++revisionRequestId;
  const result = await api(
    '/projects/' + encodeURIComponent(projectId) +
    '/continuations/' + encodeURIComponent(continuationId) + '/revisions'
  );
  if (
    requestId !== revisionRequestId ||
    revisionProjectId !== projectId ||
    revisionContinuationId !== continuationId
  ) return;
  revisionData = result.revisionContext;
  renderRevision();
}

function openRevision(projectId, continuationId, focusRevisionId = '') {
  revisionProjectId = projectId;
  revisionContinuationId = continuationId;
  revisionData = null;
  revisionFocusId = focusRevisionId;
  el('revisionLoading').classList.remove('hidden');
  el('revisionLoading').textContent = '正在读取修订记录...';
  el('revisionModal').classList.add('show');
  el('revisionModal').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  loadRevision(projectId, continuationId).catch((error) => {
    if (revisionProjectId !== projectId || revisionContinuationId !== continuationId) return;
    el('revisionLoading').textContent = error.message;
    toast(error.message, true);
  });
}

function closeRevision() {
  revisionRequestId++;
  revisionProjectId = null;
  revisionContinuationId = null;
  revisionData = null;
  revisionFocusId = '';
  el('revisionModal').classList.remove('show');
  el('revisionModal').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

el('closeRevision').onclick = closeRevision;
el('revisionModal').addEventListener('click', (event) => {
  if (event.target === el('revisionModal')) closeRevision();
});
el('revisionContent').addEventListener('input', () => {
  el('revisionContentCount').textContent =
    el('revisionContent').value.length + ' / 12000 字';
});
el('saveRevision').onclick = async () => {
  if (!revisionProjectId || !revisionContinuationId || !revisionData?.canEdit) return;
  const content = el('revisionContent').value.trim();
  const note = el('revisionNote').value.trim();
  if (!content) {
    toast('修订后的正文不能为空', true);
    return;
  }
  if (!note) {
    toast('请填写本次修改说明', true);
    return;
  }
  const reviewIds = Array.from(
    el('revisionOpenReviews').querySelectorAll('[data-revision-review]:checked')
  ).map((checkbox) => checkbox.value);
  const button = el('saveRevision');
  setButtonBusy(button, true, '保存中...');
  try {
    const result = await api(
      '/projects/' + encodeURIComponent(revisionProjectId) +
      '/continuations/' + encodeURIComponent(revisionContinuationId) + '/revisions',
      {
        method: 'POST',
        body: {
          content,
          note,
          baseRevisionCount: revisionData.revisionCount,
          reviewIds,
        },
      }
    );
    revisionFocusId = result.revisionId || '';
    communityLoaded.delete('feed');
    communityDetail = null;
    toast(
      result.resolvedReviewCount
        ? `修订已保存，并处理 ${result.resolvedReviewCount} 条评审`
        : '修订已保存'
    );
    const projectId = revisionProjectId;
    await Promise.all([
      loadRevision(revisionProjectId, revisionContinuationId),
      loadProjectDetail(projectId),
    ]);
  } catch (error) {
    toast(error.message, true);
    if (error.message.includes('其他设备')) {
      loadRevision(revisionProjectId, revisionContinuationId).catch(() => {});
    }
  } finally {
    setButtonBusy(button, false);
  }
};

async function openNotificationTarget(message) {
  if (!message) return;
  if (!message.isRead) {
    await api('/messages/' + encodeURIComponent(message.id) + '/read', {
      method: 'POST',
    });
    message.isRead = true;
  }
  refreshUnreadDot().catch(() => {});
  refreshCreatorWorkspace().catch(() => {});

  const action = message.action || '';
  const projectId = message.projectId || '';
  if (!action) {
    await openMessageCenter(true, true);
    return;
  }

  closeMessageModal();
  state.canCloseMessageModal = true;
  if (action === 'community') {
    communityLoaded.delete('collaboration');
    openCommunity('collaboration');
    return;
  }
  if (!projectId) {
    await openMessageCenter(true, true);
    return;
  }
  if (
    action === 'tasks' ||
    action === 'discussions' ||
    action === 'reviews' ||
    action === 'outline'
  ) {
    openCollaboration(
      projectId,
      action,
      action === 'reviews'
        ? { reviewId: message.targetId || '' }
        : (action === 'discussions'
          ? { discussionId: message.targetId || '' }
          : {})
    );
    return;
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
  if (message.kind === 'feedback') {
    const feedback = document.querySelector('#projectDetail .project-feedback');
    if (feedback) { feedback.scrollIntoView({ block: 'start' }); return; }
  }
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
        (message.projectId &&
          ['project', 'tasks', 'discussions', 'reviews', 'revisions']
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
        openNotificationTarget(message).catch((error) => toast(error.message, true));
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
      } catch (e) { toast(e.message, true); }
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
      } catch (e) { toast(e.message, true); }
    };
  });

  document.querySelectorAll('.js-admin-complete').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/complete', { method: 'POST' });
        toast('项目已强制完成');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(e.message, true); }
    };
  });

  document.querySelectorAll('.js-admin-reopen').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/reopen', { method: 'POST' });
        toast('项目已重新开放');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(e.message, true); }
    };
  });

  document.querySelectorAll('.js-admin-release-writer').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/release-writer', { method: 'POST' });
        toast('已强制释放续写权，并已通知对应用户');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(e.message, true); }
    };
  });

  document.querySelectorAll('.js-admin-pin').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/pin', { method: 'POST' });
        toast('项目已置顶');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(e.message, true); }
    };
  });

  document.querySelectorAll('.js-admin-unpin').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api('/admin/projects/' + btn.dataset.id + '/unpin', { method: 'POST' });
        toast('项目已取消置顶');
        await refreshAdminData();
        await refreshProjectsAndWorkspace();
      } catch (e) { toast(e.message, true); }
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
        toast(error.message, true);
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
        toast(error.message, true);
      }
    };
  });
}

// ===== 创作者社区 =====
const COMMUNITY_TABS = new Set([
  'discover',
  'recruitments',
  'feed',
  'subscriptions',
  'profile',
  'collaboration',
]);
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

function creatorStatusClass(value) {
  return CREATOR_STATUS_CLASSES.has(value) ? value : 'open';
}

function creatorInitial(profile) {
  return String(profile?.displayName || profile?.username || '创').trim().slice(0, 1) || '创';
}

function creatorStatsHtml(profile) {
  const stats = profile?.stats || {};
  return `
    <div class="creator-stats">
      <span class="creator-stat"><strong>${Number(stats.projects || 0)}</strong>作品</span>
      <span class="creator-stat"><strong>${Number(stats.contributions || 0)}</strong>段落</span>
      <span class="creator-stat"><strong>${Number(stats.discussions || 0)}</strong>讨论</span>
      <span class="creator-stat"><strong>${Number(stats.feedback || 0)}</strong>回响</span>
      <span class="creator-stat"><strong>${Number(stats.helpfulFeedback || 0)}</strong>有帮助</span>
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
  const status = creatorStatusClass(profile.collaborationStatus);
  const actions = [];
  if (!detail) {
    actions.push(
      `<button class="ghost js-community-detail" type="button" data-creator-id="${escapeHtml(profile.id)}">查看主页</button>`
    );
  }
  if (profile.isSelf) {
    actions.push('<button class="soft js-community-edit-profile" type="button">编辑名片</button>');
  } else {
    if (detail && status !== 'unavailable') {
      actions.push(
        `<button class="soft js-community-invite" type="button" data-creator-id="${escapeHtml(profile.id)}">邀请合作</button>`
      );
    }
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
            <h3 class="creator-name">${escapeHtml(profile.displayName || profile.username)}</h3>
            <p class="meta creator-handle">@${escapeHtml(profile.username)}</p>
          </div>
        </div>
        <span class="creator-status ${status}">${escapeHtml(profile.collaborationStatusLabel || '欢迎合作')}</span>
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
  root.querySelectorAll('.js-community-task').forEach((button) => {
    button.onclick = () => {
      const projectId = button.dataset.projectId;
      closeCommunity();
      openCollaboration(projectId, 'tasks');
    };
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
      toast(error.message, true);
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
        communityLoaded.delete('feed');
        toast('已取消追更');
        await loadCommunitySubscriptions();
        if (project && state.selectedProjectId === project.id) {
          await loadProjectDetail(project.id);
        }
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });
}

async function loadCommunitySubscriptions() {
  const requestId = ++communitySubscriptionsRequestId;
  el('communityLoading').textContent = '正在读取追更作品...';
  el('communityLoading').classList.remove('hidden');
  try {
    const data = await api('/community/subscriptions');
    if (requestId !== communitySubscriptionsRequestId) return;
    communitySubscriptions = Array.isArray(data.subscriptions)
      ? data.subscriptions
      : [];
    communityLoaded.add('subscriptions');
    renderCommunitySubscriptions();
  } finally {
    if (requestId === communitySubscriptionsRequestId) {
      el('communityLoading').classList.add('hidden');
    }
  }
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
  el('communityCollaborationStatus').value = creatorStatusClass(profile?.collaborationStatus);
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
  const assignedTasks = Array.isArray(data.assignedTasks) ? data.assignedTasks : [];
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
            <h3>我的创作任务</h3>
            <span class="meta">${assignedTasks.length} 项待推进</span>
          </div>
          ${assignedTasks.length
            ? `<div class="assigned-task-list">${assignedTasks.map((task) => `
                <div class="assigned-task">
                  <div>
                    <strong>${escapeHtml(task.title)}</strong>
                    <p class="meta">《${escapeHtml(task.projectName)}》 · ${escapeHtml(task.statusLabel)}${task.dueDate ? ` · 截止 ${escapeHtml(task.dueDate)}` : ''}</p>
                  </div>
                  <button class="ghost js-community-task" type="button" data-project-id="${escapeHtml(task.projectId)}">打开任务</button>
                </div>
              `).join('')}</div>`
            : '<p class="community-empty">当前没有分配给你的待办任务。</p>'}
        </section>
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
        toast(error.message, true);
      }
    };
  } catch (error) {
    toast(error.message, true);
  } finally {
    setButtonBusy(trigger, false);
  }
}

function renderCommunityCreatorDetail() {
  const root = el('communityCreatorDetail');
  const data = communityDetail;
  if (!data?.profile) return;
  const projects = Array.isArray(data.projects) ? data.projects : [];
  root.innerHTML = `
    <button class="ghost" id="backToCommunityCreators" type="button">返回创作者列表</button>
    <div style="margin-top:12px;">${creatorCardHtml(data.profile, { detail: true })}</div>
    <div id="communityInviteComposer"></div>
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
    el('communityCreatorDetail').innerHTML = `<p class="community-empty">${escapeHtml(error.message)}</p>`;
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
    communityLoaded.delete('feed');
    toast(isFollowing ? '已取消关注' : '已关注，之后可在动态中看到 TA 的创作');
    if (communityDetail?.profile?.id === creatorId) {
      await showCommunityCreator(creatorId);
    } else {
      renderCommunityCreators();
    }
  } catch (error) {
    setButtonBusy(button, false);
    toast(error.message, true);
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
  communityTab = COMMUNITY_TABS.has(tab) ? tab : 'discover';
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
  } else if (communityTab === 'feed') {
    el('communityMeta').textContent = '你、已关注创作者和追更作品的近期创作';
  } else if (communityTab === 'recruitments') {
    el('communityMeta').textContent = '找到正在寻找共创伙伴的流浪小说';
  } else if (communityTab === 'subscriptions') {
    el('communityMeta').textContent = '集中查看正在追更的流浪小说';
  } else if (communityTab === 'profile') {
    el('communityMeta').textContent = '让其他创作者了解你的方向与合作意愿';
  } else {
    el('communityMeta').textContent = '管理创作团队、邀请、申请与合作记录';
  }
  if (!load || communityLoaded.has(communityTab)) return;
  const task = communityTab === 'recruitments'
    ? loadCommunityRecruitments()
    : communityTab === 'feed'
      ? loadCommunityFeed()
      : communityTab === 'subscriptions'
        ? loadCommunitySubscriptions()
      : communityTab === 'profile'
        ? loadCommunityProfile()
        : communityTab === 'collaboration'
          ? loadCommunityCollaboration()
          : loadCommunityCreators();
  task.catch((error) => {
    el('communityLoading').textContent = error.message;
    el('communityLoading').classList.remove('hidden');
    toast(error.message, true);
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
  loadCommunityCreators().catch((error) => toast(error.message, true));
};
el('communitySearch').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  el('searchCreators').click();
});
el('searchRecruitments').onclick = () => {
  communityLoaded.delete('recruitments');
  loadCommunityRecruitments().catch((error) => toast(error.message, true));
};
el('communityRecruitmentSearch').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  el('searchRecruitments').click();
});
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
        collaborationStatus: el('communityCollaborationStatus').value,
      },
    });
    fillCommunityProfile(data.profile);
    communityLoaded.delete('discover');
    invalidateCommunityCollaboration();
    communityDetail = null;
    toast('创作者名片已保存');
  } catch (error) {
    toast(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
};

// ===== 项目协作室 =====
const COLLABORATION_TABS = new Set([
  'brief',
  'outline',
  'worldbooks',
  'discussions',
  'reviews',
  'tasks',
  'team',
]);
const WORLD_ENTRY_LABELS = {
  character: '人物',
  location: '地点',
  faction: '阵营',
  timeline: '时间线',
  rule: '规则',
};
let collaborationProjectId = null;
let collaborationData = null;
let collaborationTab = 'brief';
let collaborationRequestId = 0;
let collaborationReviewFilter = 'open';
let collaborationReviewTargetId = '';
let collaborationFocusReviewId = '';
let collaborationFocusDiscussionId = '';

function setCollaborationTab(tab) {
  collaborationTab = COLLABORATION_TABS.has(tab) ? tab : 'brief';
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

const PROJECT_TASK_LANES = [
  { status: 'todo', label: '待开始' },
  { status: 'in_progress', label: '进行中' },
  { status: 'done', label: '已完成' },
];

function projectTaskAssigneeOptions(selectedId, managersOnly = false) {
  const team = Array.isArray(collaborationData?.team) ? collaborationData.team : [];
  const members = managersOnly || collaborationData?.canManageTeam
    ? team
    : team.filter((member) => member.userId === state.user?.id);
  return [
    `<option value="" ${selectedId ? '' : 'selected'}>暂不分配</option>`,
    ...members.map((member) => `
      <option value="${escapeHtml(member.userId)}" ${member.userId === selectedId ? 'selected' : ''}>
        ${escapeHtml(member.displayName)} · ${escapeHtml(member.role)}
      </option>
    `),
  ].join('');
}

function renderProjectTaskCard(task) {
  const statusAction = task.canChangeStatus
    ? task.status === 'done'
      ? `<button class="ghost js-project-task-status" type="button" data-task-id="${escapeHtml(task.id)}" data-status="todo">重新打开</button>`
      : task.status === 'in_progress'
        ? `<button class="js-project-task-status" type="button" data-task-id="${escapeHtml(task.id)}" data-status="done">标记完成</button>`
        : `<button class="js-project-task-status" type="button" data-task-id="${escapeHtml(task.id)}" data-status="in_progress">开始</button>`
    : '';
  const edit = task.canEditDetails
    ? `
      <section class="project-task-details">
        <strong class="action-heading">编辑任务</strong>
        <div class="project-task-edit" data-task-id="${escapeHtml(task.id)}">
          <input class="js-project-task-title" maxlength="120" value="${escapeHtml(task.title)}" aria-label="任务名称" />
          <textarea class="js-project-task-description" maxlength="2000" aria-label="任务说明">${escapeHtml(task.description || '')}</textarea>
          <input class="js-project-task-due" type="date" value="${escapeHtml(task.dueDate || '')}" aria-label="截止日期" />
          ${task.canAssign
            ? `<select class="js-project-task-assignee" aria-label="任务负责人">${projectTaskAssigneeOptions(task.assigneeId, true)}</select>`
            : ''}
          <button class="js-project-task-save" type="button">保存任务</button>
        </div>
      </section>
    `
    : '';
  return `
    <article class="project-task-card" data-task-id="${escapeHtml(task.id)}">
      <h4>${escapeHtml(task.title)}</h4>
      <p class="project-task-meta">
        ${task.assigneeName ? `负责人 ${escapeHtml(task.assigneeName)}` : '暂未分配'}
        ${task.dueDate ? ` · 截止 ${escapeHtml(task.dueDate)}` : ''}
      </p>
      ${task.description ? `<p>${escapeHtml(task.description)}</p>` : ''}
      <p class="project-task-meta">由 ${escapeHtml(task.creatorName)} 创建 · ${fmtTime(task.updatedAt)}</p>
      <div class="project-task-actions">
        ${task.canClaim
          ? `<button class="js-project-task-claim" type="button" data-task-id="${escapeHtml(task.id)}">认领并开始</button>`
          : ''}
        ${statusAction}
        ${task.canDelete
          ? `<button class="danger js-project-task-delete" type="button" data-task-id="${escapeHtml(task.id)}">删除</button>`
          : ''}
      </div>
      ${edit}
    </article>
  `;
}

function bindProjectTaskActions(root) {
  root.querySelectorAll('.js-project-task-claim').forEach((button) => {
    button.onclick = async () => {
      setButtonBusy(button, true, '认领中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/tasks/' + encodeURIComponent(button.dataset.taskId) + '/claim',
          { method: 'POST' }
        );
        invalidateCommunityCollaboration();
        toast('任务已认领并开始');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });

  root.querySelectorAll('.js-project-task-status').forEach((button) => {
    button.onclick = async () => {
      setButtonBusy(button, true, '更新中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/tasks/' + encodeURIComponent(button.dataset.taskId),
          { method: 'POST', body: { status: button.dataset.status } }
        );
        invalidateCommunityCollaboration();
        toast(button.dataset.status === 'done' ? '任务已完成' : '任务状态已更新');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });

  root.querySelectorAll('.js-project-task-save').forEach((button) => {
    button.onclick = async () => {
      const form = button.closest('.project-task-edit');
      const title = form.querySelector('.js-project-task-title').value.trim();
      if (!title) return toast('请填写任务名称', true);
      const body = {
        title,
        description: form.querySelector('.js-project-task-description').value.trim(),
        dueDate: form.querySelector('.js-project-task-due').value,
      };
      const assignee = form.querySelector('.js-project-task-assignee');
      if (assignee) body.assigneeId = assignee.value;
      setButtonBusy(button, true, '保存中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/tasks/' + encodeURIComponent(form.dataset.taskId),
          { method: 'POST', body }
        );
        invalidateCommunityCollaboration();
        toast('创作任务已保存');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });

  root.querySelectorAll('.js-project-task-delete').forEach((button) => {
    button.onclick = async () => {
      if (!confirm('确认删除这个创作任务？')) return;
      setButtonBusy(button, true, '删除中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/tasks/' + encodeURIComponent(button.dataset.taskId),
          { method: 'DELETE' }
        );
        invalidateCommunityCollaboration();
        toast('创作任务已删除');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });


}

function renderCollaborationTasks() {
  const root = el('collaborationTasks');
  const data = collaborationData;
  if (!data) return;
  const tasks = Array.isArray(data.tasks) ? data.tasks : [];
  const createForm = data.canCreateTasks
    ? `
      <div class="project-task-compose">
        <input id="projectTaskTitle" maxlength="120" placeholder="明确、可执行的创作任务" aria-label="任务名称" />
        <select id="projectTaskAssignee" aria-label="任务负责人">${projectTaskAssigneeOptions('', false)}</select>
        <input id="projectTaskDue" type="date" aria-label="截止日期" />
        <textarea id="projectTaskDescription" maxlength="2000" placeholder="完成标准、关联设定或交付内容"></textarea>
        <div class="collaboration-actions">
          <button id="createProjectTask" type="button">创建任务</button>
        </div>
      </div>
    `
    : '';
  root.innerHTML = `
    ${createForm}
    <div class="collaboration-section-head">
      <h3>创作任务</h3>
      <span class="meta">${tasks.filter((task) => task.status !== 'done').length} 项待推进 · ${tasks.length} 项全部</span>
    </div>
    <div class="project-task-board">
      ${PROJECT_TASK_LANES.map((lane) => {
        const laneTasks = tasks.filter((task) => task.status === lane.status);
        return `
          <section class="project-task-lane">
            <div class="project-task-lane-head">
              <h3>${lane.label}</h3>
              <span class="meta">${laneTasks.length}</span>
            </div>
            ${laneTasks.length
              ? laneTasks.map(renderProjectTaskCard).join('')
              : '<p class="community-empty">暂无任务</p>'}
          </section>
        `;
      }).join('')}
    </div>
  `;
  const create = el('createProjectTask');
  if (create) {
    create.onclick = async () => {
      const title = el('projectTaskTitle').value.trim();
      if (!title) return toast('请填写任务名称', true);
      setButtonBusy(create, true, '创建中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) + '/collaboration/tasks',
          {
            method: 'POST',
            body: {
              title,
              description: el('projectTaskDescription').value.trim(),
              assigneeId: el('projectTaskAssignee').value,
              dueDate: el('projectTaskDue').value,
            },
          }
        );
        invalidateCommunityCollaboration();
        toast('创作任务已创建');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(create, false);
        toast(error.message, true);
      }
    };
  }
  bindProjectTaskActions(root);
}

function outlineTaskOptions(selectedId = '') {
  const tasks = Array.isArray(collaborationData?.tasks)
    ? collaborationData.tasks
    : [];
  return `
    <option value="">不关联创作任务</option>
    ${tasks.map((task) => `
      <option value="${escapeHtml(task.id)}" ${task.id === selectedId ? 'selected' : ''}>
        ${escapeHtml(task.statusLabel)} · ${escapeHtml(task.title)}
      </option>
    `).join('')}
  `;
}

function outlineDiscussionOptions(selectedId = '') {
  const discussions = Array.isArray(collaborationData?.discussions)
    ? collaborationData.discussions.filter((item) => item.status === 'adopted')
    : [];
  const selected = collaborationData?.outline
    ?.map((node) => node.linkedDiscussion)
    .find((discussion) => discussion?.id === selectedId);
  const options = [...discussions];
  if (selected && !options.some((discussion) => discussion.id === selected.id)) {
    options.push({
      id: selected.id,
      outcome: selected.outcome,
      content: selected.proposal,
    });
  }
  return `
    <option value="">不关联已采纳结论</option>
    ${options.map((discussion) => `
      <option value="${escapeHtml(discussion.id)}" ${discussion.id === selectedId ? 'selected' : ''}>
        ${escapeHtml(
          String(discussion.outcome || discussion.content || discussion.proposal || '创作结论')
            .replace(/\s+/g, ' ')
            .slice(0, 54)
        )}
      </option>
    `).join('')}
  `;
}

function renderCollaborationOutline() {
  const root = el('collaborationOutline');
  const data = collaborationData;
  if (!root || !data) return;
  const outline = Array.isArray(data.outline) ? data.outline : [];
  const compose = data.canManageOutline
    ? `
      <div class="outline-compose">
        <input id="outlineNodeTitle" maxlength="120" placeholder="剧情节点标题" aria-label="剧情节点标题" />
        <select id="outlineNodeTask" aria-label="关联创作任务">${outlineTaskOptions()}</select>
        <textarea id="outlineNodeDescription" class="outline-compose-wide" maxlength="2000" placeholder="这一节点要发生什么、解决什么或留下什么悬念"></textarea>
        <select id="outlineNodeDiscussion" aria-label="关联已采纳结论">${outlineDiscussionOptions()}</select>
        <button id="createOutlineNode" type="button">添加剧情节点</button>
      </div>
    `
    : '';
  root.innerHTML = `
    ${compose}
    <div class="collaboration-section-head">
      <h3>共同大纲</h3>
      <span class="meta">
        ${outline.filter((node) => node.status !== 'drafted').length} 个待推进 ·
        ${outline.filter((node) => node.status === 'drafted').length} 个已落稿
      </span>
    </div>
    ${outline.length
      ? `
        <div class="outline-list">
          ${outline.map((node, index) => `
            <article class="outline-node" data-outline-node-id="${escapeHtml(node.id)}">
              <div class="outline-node-head">
                <h4>${escapeHtml(node.title)}</h4>
                <span class="outline-status ${escapeHtml(node.status)}">${escapeHtml(node.statusLabel)}</span>
              </div>
              ${node.description
                ? `<p>${escapeHtml(node.description)}</p>`
                : '<p class="muted">尚未补充节点说明。</p>'}
              <div class="outline-links">
                ${node.linkedDiscussion
                  ? `<button class="creator-link js-outline-discussion" type="button" data-discussion-id="${escapeHtml(node.linkedDiscussion.id)}">共识 · ${escapeHtml(
                    String(node.linkedDiscussion.outcome || node.linkedDiscussion.proposal || '查看结论')
                      .replace(/\s+/g, ' ')
                      .slice(0, 42)
                  )}</button>`
                  : ''}
                ${node.linkedTask
                  ? `<button class="creator-link js-outline-task" type="button">任务 · ${escapeHtml(node.linkedTask.title)}</button>`
                  : ''}
                ${node.linkedContinuationCount
                  ? `<span>已回填第 ${node.linkedContinuationSeqs.map(Number).join('、')} 段</span>`
                  : '<span>尚未回填正文</span>'}
                <span>由 ${escapeHtml(node.creatorName)} 创建</span>
              </div>
              ${node.canMove || node.canEdit || node.canDelete
                ? `
                  <div class="outline-node-actions">
                    ${node.canMove
                      ? `
                        <button class="ghost js-outline-move" type="button" data-direction="up" ${index === 0 ? 'disabled' : ''}>上移</button>
                        <button class="ghost js-outline-move" type="button" data-direction="down" ${index === outline.length - 1 ? 'disabled' : ''}>下移</button>
                      `
                      : ''}
                    ${node.canDelete
                      ? '<button class="danger js-outline-delete" type="button">删除</button>'
                      : ''}
                  </div>
                  ${node.canEdit
                    ? `
                      <section class="outline-node-editor">
                        <strong class="action-heading">编辑节点</strong>
                        <div class="outline-node-editor-fields">
                          <input class="js-outline-title" maxlength="120" value="${escapeHtml(node.title)}" aria-label="剧情节点标题" />
                          <select class="js-outline-status" aria-label="剧情节点状态">
                            <option value="planned" ${node.status === 'planned' ? 'selected' : ''}>待写</option>
                            <option value="writing" ${node.status === 'writing' ? 'selected' : ''}>创作中</option>
                            <option value="drafted" ${node.status === 'drafted' ? 'selected' : ''}>已落稿</option>
                          </select>
                          <textarea class="js-outline-description outline-editor-wide" maxlength="2000" aria-label="剧情节点说明">${escapeHtml(node.description || '')}</textarea>
                          <select class="js-outline-task-select" aria-label="关联创作任务">${outlineTaskOptions(node.linkedTask?.id || '')}</select>
                          <select class="js-outline-discussion-select" aria-label="关联已采纳结论">${outlineDiscussionOptions(node.linkedDiscussion?.id || '')}</select>
                          <button class="js-outline-save outline-editor-wide" type="button">保存节点</button>
                        </div>
                      </section>
                    `
                    : ''}
                `
                : ''}
            </article>
          `).join('')}
        </div>
      `
      : '<p class="community-empty">还没有共同大纲。团队可先把已采纳结论整理成第一个剧情节点。</p>'}
  `;

  const create = el('createOutlineNode');
  if (create) {
    create.onclick = async () => {
      const title = el('outlineNodeTitle').value.trim();
      if (!title) return toast('请填写剧情节点标题', true);
      setButtonBusy(create, true, '添加中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/outline',
          {
            method: 'POST',
            body: {
              title,
              description: el('outlineNodeDescription').value.trim(),
              linkedTaskId: el('outlineNodeTask').value,
              linkedDiscussionId: el('outlineNodeDiscussion').value,
            },
          }
        );
        toast('剧情节点已加入共同大纲');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(create, false);
        toast(error.message, true);
      }
    };
  }

  root.querySelectorAll('.outline-node').forEach((item) => {
    const nodeId = item.dataset.outlineNodeId;
    item.querySelector('.js-outline-task')?.addEventListener('click', () => {
      setCollaborationTab('tasks');
    });
    item.querySelector('.js-outline-discussion')?.addEventListener('click', (event) => {
      const discussionId = event.currentTarget.dataset.discussionId;
      setCollaborationTab('discussions');
      requestAnimationFrame(() => loadDiscussionThread(discussionId, true));
    });
    item.querySelectorAll('.js-outline-move').forEach((button) => {
      button.onclick = async () => {
        setButtonBusy(button, true, '移动中...');
        try {
          await api(
            '/projects/' + encodeURIComponent(collaborationProjectId) +
            '/collaboration/outline/' + encodeURIComponent(nodeId) + '/move',
            {
              method: 'POST',
              body: { direction: button.dataset.direction },
            }
          );
          await loadCollaboration(collaborationProjectId);
        } catch (error) {
          setButtonBusy(button, false);
          toast(error.message, true);
        }
      };
    });
    const save = item.querySelector('.js-outline-save');
    if (save) {
      save.onclick = async () => {
        const title = item.querySelector('.js-outline-title').value.trim();
        if (!title) return toast('请填写剧情节点标题', true);
        setButtonBusy(save, true, '保存中...');
        try {
          await api(
            '/projects/' + encodeURIComponent(collaborationProjectId) +
            '/collaboration/outline/' + encodeURIComponent(nodeId),
            {
              method: 'POST',
              body: {
                title,
                description: item.querySelector('.js-outline-description').value.trim(),
                status: item.querySelector('.js-outline-status').value,
                linkedTaskId: item.querySelector('.js-outline-task-select').value,
                linkedDiscussionId: item.querySelector('.js-outline-discussion-select').value,
              },
            }
          );
          toast('大纲节点已保存');
          await loadCollaboration(collaborationProjectId);
        } catch (error) {
          setButtonBusy(save, false);
          toast(error.message, true);
        }
      };
    }
    const remove = item.querySelector('.js-outline-delete');
    if (remove) {
      remove.onclick = async () => {
        if (!confirm('确认删除这个大纲节点？')) return;
        setButtonBusy(remove, true, '删除中...');
        try {
          await api(
            '/projects/' + encodeURIComponent(collaborationProjectId) +
            '/collaboration/outline/' + encodeURIComponent(nodeId),
            { method: 'DELETE' }
          );
          toast('大纲节点已删除');
          await loadCollaboration(collaborationProjectId);
        } catch (error) {
          setButtonBusy(remove, false);
          toast(error.message, true);
        }
      };
    }
  });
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
        toast(error.message, true);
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
        toast(error.message, true);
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
        toast(error.message, true);
      }
    };
  }
}

function renderCollaborationReviews() {
  const targets = Array.isArray(collaborationData?.reviewTargets)
    ? collaborationData.reviewTargets
    : [];
  const targetSelect = el('collaborationReviewTarget');
  const previousTarget = collaborationReviewTargetId || targetSelect.value;
  targetSelect.innerHTML = targets.length
    ? targets.map((target) => `
        <option value="${escapeHtml(target.id)}">
          第 ${Number(target.seq || 0)} 段 · ${escapeHtml(target.authorName)} ·
          ${escapeHtml(String(target.preview || '').slice(0, 48))}
        </option>
      `).join('')
    : '<option value="">暂无可评审段落</option>';
  const availableTarget = targets.some((target) => target.id === previousTarget)
    ? previousTarget
    : (targets[0]?.id || '');
  targetSelect.value = availableTarget;
  collaborationReviewTargetId = availableTarget;
  targetSelect.disabled = !targets.length;
  el('postCollaborationReview').disabled = !targets.length;
  targetSelect.onchange = () => {
    collaborationReviewTargetId = targetSelect.value;
  };

  const reviews = Array.isArray(collaborationData?.reviews)
    ? collaborationData.reviews
    : [];
  const openCount = Number(collaborationData?.openReviewCount || 0);
  el('collaborationReviewSummary').textContent =
    openCount + ' 条待处理 · ' + Number(collaborationData?.reviewCount || 0) + ' 条全部';
  el('collaborationReviewFilter').value = collaborationReviewFilter;
  const visibleReviews = reviews.filter((review) =>
    collaborationReviewFilter === 'all' || review.status === collaborationReviewFilter
  );
  el('collaborationReviews').innerHTML = visibleReviews.length
    ? visibleReviews.map((item) => `
        <article class="review-item" data-review-id="${escapeHtml(item.id)}">
          <div class="review-head">
            <div>
              <strong>第 ${Number(item.continuationSeq || 0)} 段 · ${escapeHtml(item.categoryLabel)}</strong>
              <span class="review-status ${item.status === 'resolved' ? 'resolved' : ''}">
                ${escapeHtml(item.statusLabel)}
              </span>
              <span class="meta"> · ${escapeHtml(item.authorName)} · ${fmtTime(item.createdAt)}</span>
            </div>
            <div class="row">
              ${item.canResolve
                ? `<button
                    class="soft js-toggle-review"
                    type="button"
                    data-review-id="${escapeHtml(item.id)}"
                    data-resolved="${item.status === 'resolved' ? 'false' : 'true'}"
                  >${item.status === 'resolved' ? '重新打开' : '标记解决'}</button>`
                : ''}
              ${item.canDelete
                ? `<button
                    class="danger js-delete-review"
                    type="button"
                    data-review-id="${escapeHtml(item.id)}"
                  >删除</button>`
                : ''}
            </div>
          </div>
          <p class="review-target">
            评审对象：第 ${Number(item.continuationSeq || 0)} 段 ·
            ${escapeHtml(item.targetAuthorName)} · ${escapeHtml(item.targetPreview)}
          </p>
          <p>${escapeHtml(item.content)}</p>
          ${item.status === 'resolved' && item.resolvedByName
            ? `<p class="meta">由 ${escapeHtml(item.resolvedByName)} 于 ${fmtTime(item.resolvedAt)} 处理</p>`
            : ''}
          ${(item.linkedRevisionIds || []).length
            ? `<div class="collaboration-actions">
                <button
                  class="ghost js-open-linked-revision"
                  type="button"
                  data-continuation-id="${escapeHtml(item.continuationId)}"
                  data-revision-id="${escapeHtml(item.linkedRevisionIds[0])}"
                >查看关联修订</button>
              </div>`
            : ''}
        </article>
      `).join('')
    : `<p class="review-empty">${
        collaborationReviewFilter === 'open'
          ? '目前没有待处理评审。'
          : (collaborationReviewFilter === 'resolved'
            ? '还没有已解决评审。'
            : '还没有正文评审。')
      }</p>`;

  el('collaborationReviews').querySelectorAll('.js-toggle-review').forEach((button) => {
    button.onclick = async () => {
      const reviewId = button.dataset.reviewId;
      const resolved = button.dataset.resolved === 'true';
      setButtonBusy(button, true, resolved ? '处理中...' : '打开中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/reviews/' + encodeURIComponent(reviewId) + '/resolve',
          { method: 'POST', body: { resolved } }
        );
        collaborationFocusReviewId = reviewId;
        toast(resolved ? '评审已标记为解决' : '评审已重新打开');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });
  el('collaborationReviews').querySelectorAll('.js-delete-review').forEach((button) => {
    button.onclick = async () => {
      if (!confirm('确认删除这条评审？')) return;
      const reviewId = button.dataset.reviewId;
      setButtonBusy(button, true, '删除中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/reviews/' + encodeURIComponent(reviewId),
          { method: 'DELETE' }
        );
        toast('评审已删除');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });
  el('collaborationReviews').querySelectorAll('.js-open-linked-revision').forEach((button) => {
    button.onclick = () => {
      const projectId = collaborationProjectId;
      const continuationId = button.dataset.continuationId;
      const revisionId = button.dataset.revisionId;
      closeCollaboration();
      openRevision(projectId, continuationId, revisionId);
    };
  });

  if (collaborationFocusReviewId) {
    const reviewId = collaborationFocusReviewId;
    collaborationFocusReviewId = '';
    requestAnimationFrame(() => {
      const item = Array.from(
        el('collaborationReviews').querySelectorAll('[data-review-id]')
      ).find((candidate) => candidate.dataset.reviewId === reviewId);
      if (!item) return;
      item.classList.add('focused');
      item.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => item.classList.remove('focused'), 1800);
    });
  }
}

function discussionStatusClass(status) {
  return ['open', 'adopted', 'closed'].includes(status) ? status : 'open';
}

function discussionElement(discussionId) {
  return Array.from(
    el('collaborationDiscussions').querySelectorAll('article.discussion-item[data-discussion-id]')
  ).find((item) => item.dataset.discussionId === discussionId) || null;
}

function renderDiscussionThread(root, discussion) {
  const replies = Array.isArray(discussion.replies) ? discussion.replies : [];
  const linkedTask = discussion.linkedTask;
  root.innerHTML = `
    <div class="discussion-thread">
      ${discussion.outcome
        ? `<div class="discussion-outcome">
            <strong>${discussion.status === 'adopted' ? '采纳结论' : '处理结论'}</strong>
            <p>${escapeHtml(discussion.outcome)}</p>
            ${discussion.resolvedByName
              ? `<span class="meta">${escapeHtml(discussion.resolvedByName)} · ${fmtTime(discussion.resolvedAt)}</span>`
              : ''}
          </div>`
        : ''}
      ${linkedTask
        ? `<div class="discussion-actions">
            <span class="meta">已转为任务：${escapeHtml(linkedTask.title)} · ${escapeHtml(linkedTask.statusLabel)}</span>
            <button class="ghost js-open-discussion-task" type="button">查看任务</button>
          </div>`
        : ''}
      <div class="discussion-replies">
        <strong>回复（${replies.length}）</strong>
        ${replies.length
          ? replies.map((reply) => `
              <div class="discussion-reply" data-discussion-reply-id="${escapeHtml(reply.id)}">
                <div class="discussion-reply-head">
                  <span class="meta">${escapeHtml(reply.authorName)} · ${fmtTime(reply.createdAt)}</span>
                  ${reply.canDelete
                    ? `<button class="danger js-delete-discussion-reply" type="button" data-reply-id="${escapeHtml(reply.id)}">删除</button>`
                    : ''}
                </div>
                <p>${escapeHtml(reply.content)}</p>
              </div>
            `).join('')
          : '<p class="meta">还没有回复。</p>'}
      </div>
      ${discussion.canReply
        ? `<div class="discussion-reply-compose">
            <textarea maxlength="800" placeholder="回应观点、补充依据或说明接力计划" data-discussion-reply-input></textarea>
            <button type="button" class="js-post-discussion-reply">回复</button>
          </div>`
        : '<p class="meta">讨论已关闭，历史回复仍可查看。</p>'}
      ${discussion.canManageConsensus
        ? `<div class="discussion-consensus">
            <h4>形成创作共识</h4>
            <div class="discussion-consensus-grid">
              <select aria-label="讨论状态" data-discussion-consensus-status>
                <option value="open" ${discussion.status === 'open' ? 'selected' : ''}>讨论中</option>
                <option value="adopted" ${discussion.status === 'adopted' ? 'selected' : ''}>已采纳</option>
                <option value="closed" ${discussion.status === 'closed' ? 'selected' : ''}>已关闭</option>
              </select>
              <span class="meta">采纳时写明团队将执行的结论；关闭用于结束暂不采用的讨论。</span>
              <textarea maxlength="1200" placeholder="写下采纳结论或关闭原因" data-discussion-consensus-outcome>${escapeHtml(discussion.outcome)}</textarea>
              ${linkedTask
                ? `<span class="meta discussion-task-option">已关联任务“${escapeHtml(linkedTask.title)}”，再次更新结论不会重复创建。</span>`
                : `<label class="discussion-task-option">
                    <input type="checkbox" data-discussion-create-task>
                    同时生成创作任务
                  </label>
                  <div class="discussion-task-fields hidden" data-discussion-task-fields>
                    <input maxlength="120" placeholder="任务名称（可选）" data-discussion-task-title>
                    <input type="date" aria-label="任务截止日期" data-discussion-task-date>
                  </div>`}
              <div class="discussion-consensus-actions">
                <button type="button" class="js-save-discussion-consensus">保存结论</button>
              </div>
            </div>
          </div>`
        : ''}
    </div>
  `;

  root.querySelectorAll('.js-open-discussion-task').forEach((button) => {
    button.onclick = () => setCollaborationTab('tasks');
  });

  const replyButton = root.querySelector('.js-post-discussion-reply');
  if (replyButton) {
    replyButton.onclick = async () => {
      const input = root.querySelector('[data-discussion-reply-input]');
      const content = input.value.trim();
      if (!content) {
        toast('请先写下回复内容', true);
        return;
      }
      setButtonBusy(replyButton, true, '回复中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/discussions/' + encodeURIComponent(discussion.id) + '/replies',
          { method: 'POST', body: { content } }
        );
        collaborationFocusDiscussionId = discussion.id;
        toast('回复已发布');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(replyButton, false);
        toast(error.message, true);
      }
    };
  }

  root.querySelectorAll('.js-delete-discussion-reply').forEach((button) => {
    button.onclick = async () => {
      if (!confirm('确认删除这条回复？')) return;
      setButtonBusy(button, true, '删除中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/discussions/' + encodeURIComponent(discussion.id) +
          '/replies/' + encodeURIComponent(button.dataset.replyId),
          { method: 'DELETE' }
        );
        collaborationFocusDiscussionId = discussion.id;
        toast('回复已删除');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });

  const status = root.querySelector('[data-discussion-consensus-status]');
  const createTask = root.querySelector('[data-discussion-create-task]');
  const taskFields = root.querySelector('[data-discussion-task-fields]');
  const syncTaskFields = () => {
    if (!createTask || !taskFields || !status) return;
    const canCreate = status.value === 'adopted';
    createTask.disabled = !canCreate;
    if (!canCreate) createTask.checked = false;
    taskFields.classList.toggle('hidden', !canCreate || !createTask.checked);
  };
  if (status) status.onchange = syncTaskFields;
  if (createTask) createTask.onchange = syncTaskFields;
  syncTaskFields();

  const consensusButton = root.querySelector('.js-save-discussion-consensus');
  if (consensusButton) {
    consensusButton.onclick = async () => {
      const nextStatus = status.value;
      const outcome = root
        .querySelector('[data-discussion-consensus-outcome]')
        .value
        .trim();
      if (nextStatus === 'adopted' && !outcome) {
        toast('采纳讨论时需要写明结论', true);
        return;
      }
      const shouldCreateTask = Boolean(createTask?.checked);
      const body = {
        status: nextStatus,
        outcome,
        createTask: shouldCreateTask,
      };
      if (shouldCreateTask) {
        body.taskTitle = root
          .querySelector('[data-discussion-task-title]')
          .value
          .trim();
        body.dueDate = root
          .querySelector('[data-discussion-task-date]')
          .value;
      }
      setButtonBusy(consensusButton, true, '保存中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/discussions/' + encodeURIComponent(discussion.id) + '/consensus',
          { method: 'POST', body }
        );
        collaborationFocusDiscussionId = discussion.id;
        toast(shouldCreateTask ? '共识已转为创作任务' : '讨论结论已保存');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(consensusButton, false);
        toast(error.message, true);
      }
    };
  }
}

async function loadDiscussionThread(discussionId, focus = false) {
  const item = discussionElement(discussionId);
  if (!item) return;
  const root = item.querySelector('[data-discussion-thread-root]');
  const toggle = item.querySelector('.js-open-discussion');
  if (!root) return;
  if (root.childElementCount && !focus) {
    root.innerHTML = '';
    if (toggle) toggle.textContent = '查看讨论';
    return;
  }
  root.innerHTML = '<p class="discussion-thread-loading">正在读取回复与结论...</p>';
  if (toggle) toggle.textContent = '收起讨论';
  try {
    const data = await api(
      '/projects/' + encodeURIComponent(collaborationProjectId) +
      '/collaboration/discussions/' + encodeURIComponent(discussionId)
    );
    if (discussionElement(discussionId) !== item) return;
    renderDiscussionThread(root, data.discussion);
    if (focus) {
      item.classList.add('focused');
      item.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => item.classList.remove('focused'), 1800);
    }
  } catch (error) {
    root.innerHTML = `<p class="discussion-thread-error">${escapeHtml(error.message)}</p>`;
    if (toggle) toggle.textContent = '重试';
  }
}

function renderCollaboration() {
  const data = collaborationData;
  if (!data) return;
  const projectTasks = Array.isArray(data.tasks) ? data.tasks : [];
  const outlineNodes = Array.isArray(data.outline) ? data.outline : [];
  el('collaborationLoading').classList.add('hidden');
  el('collaborationTitle').textContent = '《' + data.projectName + '》协作室';
  el('collaborationMeta').textContent =
    (data.team?.length || 0) + ' 位团队成员 · ' +
    (data.worldbooks?.length || 0) + ' 本共享世界书 · ' +
    (data.discussionCount || 0) + ' 条讨论 · ' +
    (data.openReviewCount || 0) + ' 条评审待处理 · ' +
    outlineNodes.filter((node) => node.status !== 'drafted').length + ' 个大纲节点待推进 · ' +
    projectTasks.filter((task) => task.status !== 'done').length + ' 项任务待推进';

  const brief = el('collaborationBrief');
  brief.value = data.brief || '';
  brief.readOnly = !data.canEditBrief;
  brief.placeholder = data.canEditBrief ? '尚未设定创作方向' : '创建者尚未设定创作方向';
  el('saveCollaborationBrief').classList.toggle('hidden', !data.canEditBrief);
  el('collaborationBriefCount').textContent = brief.value.length + ' / 2000 字';

  const worldbooks = Array.isArray(data.worldbooks) ? data.worldbooks : [];
  el('collaborationWorldbooks').innerHTML = worldbooks.length
    ? worldbooks.map(renderSharedWorldbook).join('')
    : '<p class="worldbook-empty">暂时没有与这部小说关联的世界书。</p>';

  const discussions = Array.isArray(data.discussions) ? data.discussions : [];
  el('collaborationDiscussions').innerHTML = discussions.length
    ? discussions.map((item) => `
        <article class="discussion-item" data-discussion-id="${escapeHtml(item.id)}">
          <div class="discussion-head">
            <div class="discussion-title">
              <strong>${escapeHtml(item.categoryLabel)}</strong>
              <span class="discussion-status ${discussionStatusClass(item.status)}">
                ${escapeHtml(item.statusLabel)}
              </span>
              <span class="meta"> · ${escapeHtml(item.authorName)} · ${fmtTime(item.createdAt)}</span>
            </div>
          </div>
          <p>${escapeHtml(item.content)}</p>
          ${item.outcome
            ? `<p class="meta">结论：${escapeHtml(item.outcome)}</p>`
            : ''}
          <div class="discussion-actions">
            ${item.canSupport
              ? `<button
                  class="${item.isSupported ? 'soft' : 'ghost'} js-support-discussion"
                  type="button"
                  data-discussion-id="${escapeHtml(item.id)}"
                  data-supported="${item.isSupported ? 'true' : 'false'}"
                >${item.isSupported ? '已支持' : '支持'} ${Number(item.supportCount || 0)}</button>`
              : `<span class="meta">支持 ${Number(item.supportCount || 0)}</span>`}
            <button class="ghost js-open-discussion" type="button" data-discussion-id="${escapeHtml(item.id)}">
              查看讨论 · ${Number(item.replyCount || 0)} 回复
            </button>
            ${item.linkedTask
              ? `<button class="ghost js-open-discussion-task" type="button">任务 · ${escapeHtml(item.linkedTask.statusLabel)}</button>`
              : ''}
            ${item.canDelete
              ? `<button class="danger js-delete-discussion" type="button" data-discussion-id="${escapeHtml(item.id)}">删除</button>`
              : ''}
          </div>
          <div data-discussion-thread-root="${escapeHtml(item.id)}"></div>
        </article>
      `).join('')
    : '<p class="discussion-empty">还没有协作讨论。</p>';

  el('collaborationDiscussions').querySelectorAll('.js-support-discussion').forEach((button) => {
    button.onclick = async () => {
      const id = button.dataset.discussionId;
      setButtonBusy(button, true, '处理中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/discussions/' + encodeURIComponent(id) + '/support',
          {
            method: 'POST',
            body: { supported: button.dataset.supported !== 'true' },
          }
        );
        collaborationFocusDiscussionId = id;
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });
  el('collaborationDiscussions').querySelectorAll('.js-open-discussion').forEach((button) => {
    button.onclick = () => loadDiscussionThread(button.dataset.discussionId);
  });
  el('collaborationDiscussions').querySelectorAll('.js-open-discussion-task').forEach((button) => {
    button.onclick = () => setCollaborationTab('tasks');
  });
  el('collaborationDiscussions').querySelectorAll('.js-delete-discussion').forEach((button) => {
    button.onclick = async () => {
      if (!confirm('确认删除这条讨论？')) return;
      const id = button.dataset.discussionId;
      setButtonBusy(button, true, '删除中...');
      try {
        await api(
          '/projects/' + encodeURIComponent(collaborationProjectId) +
          '/collaboration/discussions/' + encodeURIComponent(id),
          { method: 'DELETE' }
        );
        if (collaborationFocusDiscussionId === id) collaborationFocusDiscussionId = '';
        toast('讨论已删除');
        await loadCollaboration(collaborationProjectId);
      } catch (error) {
        setButtonBusy(button, false);
        toast(error.message, true);
      }
    };
  });
  if (collaborationFocusDiscussionId) {
    const discussionId = collaborationFocusDiscussionId;
    collaborationFocusDiscussionId = '';
    requestAnimationFrame(() => loadDiscussionThread(discussionId, true));
  }
  renderCollaborationReviews();
  renderCollaborationOutline();
  renderCollaborationTasks();
  renderCollaborationTeam();
  setCollaborationTab(collaborationTab);
}

async function loadCollaboration(projectId) {
  const requestId = ++collaborationRequestId;
  const data = await api('/projects/' + encodeURIComponent(projectId) + '/collaboration');
  if (requestId !== collaborationRequestId || collaborationProjectId !== projectId) return;
  collaborationData = data.collaboration;
  renderCollaboration();
}

function openCollaboration(projectId, initialTab = 'brief', options = {}) {
  collaborationProjectId = projectId;
  collaborationData = null;
  collaborationTab = COLLABORATION_TABS.has(initialTab) ? initialTab : 'brief';
  collaborationReviewTargetId = String(options.continuationId || '');
  collaborationFocusReviewId = String(options.reviewId || '');
  collaborationFocusDiscussionId = String(options.discussionId || '');
  if (collaborationFocusReviewId) collaborationReviewFilter = 'all';
  el('collaborationLoading').classList.remove('hidden');
  el('collaborationLoading').textContent = '正在读取协作内容...';
  el('collaborationModal').classList.add('show');
  el('collaborationModal').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  setCollaborationTab(collaborationTab);
  loadCollaboration(projectId).catch((error) => {
    if (collaborationProjectId !== projectId) return;
    el('collaborationLoading').textContent = error.message;
    toast(error.message, true);
  });
}

function closeCollaboration() {
  collaborationRequestId++;
  collaborationProjectId = null;
  collaborationData = null;
  collaborationReviewTargetId = '';
  collaborationFocusReviewId = '';
  collaborationFocusDiscussionId = '';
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
el('collaborationBrief').addEventListener('input', () => {
  el('collaborationBriefCount').textContent = el('collaborationBrief').value.length + ' / 2000 字';
});
el('collaborationReviewFilter').onchange = () => {
  collaborationReviewFilter = el('collaborationReviewFilter').value;
  if (collaborationData) renderCollaborationReviews();
};
el('saveCollaborationBrief').onclick = async () => {
  if (!collaborationProjectId || !collaborationData?.canEditBrief) return;
  const button = el('saveCollaborationBrief');
  const brief = el('collaborationBrief').value.trim();
  setButtonBusy(button, true, '保存中...');
  try {
    const result = await api(
      '/projects/' + encodeURIComponent(collaborationProjectId) + '/collaboration/brief',
      { method: 'POST', body: { brief } }
    );
    collaborationData.brief = result.brief || '';
    el('collaborationBrief').value = collaborationData.brief;
    el('collaborationBriefCount').textContent = collaborationData.brief.length + ' / 2000 字';
    toast('创作方向已保存');
  } catch (error) {
    toast(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
};
el('postCollaborationDiscussion').onclick = async () => {
  if (!collaborationProjectId) return;
  const content = el('collaborationDiscussionContent').value.trim();
  if (!content) {
    toast('请先写下讨论内容', true);
    return;
  }
  const button = el('postCollaborationDiscussion');
  setButtonBusy(button, true, '发布中...');
  try {
    const result = await api(
      '/projects/' + encodeURIComponent(collaborationProjectId) + '/collaboration/discussions',
      {
        method: 'POST',
        body: {
          category: el('collaborationDiscussionCategory').value,
          content,
        },
      }
    );
    el('collaborationDiscussionContent').value = '';
    collaborationFocusDiscussionId = result.id || '';
    collaborationTab = 'discussions';
    toast('讨论已发布');
    await loadCollaboration(collaborationProjectId);
  } catch (error) {
    toast(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
};
el('postCollaborationReview').onclick = async () => {
  if (!collaborationProjectId) return;
  const continuationId = el('collaborationReviewTarget').value;
  const content = el('collaborationReviewContent').value.trim();
  if (!continuationId) {
    toast('请选择要评审的正文段落', true);
    return;
  }
  if (!content) {
    toast('请先写下评审内容', true);
    return;
  }
  const button = el('postCollaborationReview');
  setButtonBusy(button, true, '提交中...');
  try {
    const result = await api(
      '/projects/' + encodeURIComponent(collaborationProjectId) + '/collaboration/reviews',
      {
        method: 'POST',
        body: {
          continuationId,
          category: el('collaborationReviewCategory').value,
          content,
        },
      }
    );
    el('collaborationReviewContent').value = '';
    collaborationReviewTargetId = continuationId;
    collaborationFocusReviewId = result.id || '';
    collaborationReviewFilter = 'open';
    collaborationTab = 'reviews';
    toast('评审已提交');
    await loadCollaboration(collaborationProjectId);
  } catch (error) {
    toast(error.message, true);
  } finally {
    setButtonBusy(button, false);
  }
};

// ===== 沉浸阅读 =====
const READER_FONT_KEY = 'wf_reader_font';
const READER_AUTHOR_KEY = 'wf_reader_authors';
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
  const html = (p.continuations || []).map((line) => {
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
  if (ev.key !== 'Escape') return;
  if (el('msgModal').classList.contains('show') && state.canCloseMessageModal) closeMessageModal();
  else if (el('communityModal').classList.contains('show')) closeCommunity();
  else if (el('revisionModal').classList.contains('show')) closeRevision();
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
  const n = el('openingText').value.length;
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

function openComposer() {
  const dialog = el('composerMask');
  if (dialog.open || !state.user) return;
  openingDraftSubmitted = false;
  dialog.showModal();
  el('composerShell').scrollTop = 0;
  restoreOpeningDraft();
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
    await bootstrap();
    window.dispatchEvent(new Event('wf-signed-in'));
  } catch (error) {
    if (accountCreated) {
      el('loginStatus').textContent = '账号已创建，请登录。' + error.message;
      el('loginPass').focus();
    } else {
      el(registering ? 'registerStatus' : 'loginStatus').textContent = error.message;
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
    toast(error.message, true);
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
  } catch (e) { toast(e.message, true); }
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

    clearTimeout(openingCloudTimer);
    if (openingCloudPromise) await openingCloudPromise;
    const result = await api('/projects', {
      method: 'POST',
      body,
    });
    state.selectedProjectId = result.projectId;
    clearCreateFields();
    closeComposer();
    toast('故事创建成功，等人来接力吧');
  } catch (e) {
    openingDraftSubmitted = false;
    if (openingDraftHasContent(currentOpeningDraft()) || pendingOpeningDraft) scheduleOpeningDraft();
    toast(e.message, true);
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
  } catch (e) { toast(e.message, true); }
};

el('markAllRead').onclick = async () => {
  try {
    await api('/messages/mark-all-read', { method: 'POST' });
    state.canCloseMessageModal = true;
    el('closeMsg').disabled = false;
    await openMessageCenter(false, true);
    await refreshUnreadDot();
    await refreshCreatorWorkspace();
    toast('已全部标记为已读');
  } catch (e) { toast(e.message, true); }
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
  } catch (e) { toast(e.message, true); }
};

el('msgTarget').addEventListener('change', () => {
  state.selectedTargetUserId = el('msgTarget').value;
});
el('loadMoreProjectsBtn').addEventListener('click', loadMoreProjects);

bootstrap();
