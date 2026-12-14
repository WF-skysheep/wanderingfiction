const API_CANDIDATES = window.WF_SITE_CONFIG.getApiBases();

const CATEGORY_LABELS = {
  character: '人物',
  location: '地点',
  faction: '阵营',
  timeline: '时间线',
  rule: '规则',
};

const state = {
  user: null,
  activeApiBase: API_CANDIDATES[0] || '',
  worldbooks: [],
  selectedId: '',
  currentDetail: null,
  entryCategory: 'all',
  entryQuery: '',
  detailRequestId: 0,
};

const el = (id) => document.getElementById(id);

function escapeHtml(text) {
  return String(text || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtTime(value) {
  const raw = String(value || '').trim();
  return raw ? raw.slice(0, 16) : '';
}

function userErrorMessage(error) {
  const raw = String((error && error.message) || error || '').trim();
  if (/failed to fetch|networkerror|network request failed|load failed|network error|fetch failed/i.test(raw)) {
    return '网络连接失败，请稍后重试';
  }
  if (/^HTTP \d{3}$/.test(raw)) return `请求失败（${raw}）`;
  return raw || '操作失败，请稍后重试';
}

let toastTimer = null;
function toast(message, isError = false) {
  const node = el('toast');
  if (!node) return;
  node.textContent = message;
  node.style.background = isError ? '#7f1d1d' : '#1f2937';
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('show'), 2200);
}

async function api(path, options = {}) {
  let lastError = null;
  for (const base of API_CANDIDATES) {
    const endpoint = base + '/wf/api' + path;
    try {
      const resp = await fetch(endpoint, {
        method: options.method || 'GET',
        credentials: 'include',
        headers: options.body
          ? { 'Content-Type': 'application/json', ...(options.headers || {}) }
          : options.headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : await resp.text();
      if (!resp.ok) {
        const msg = (data && typeof data === 'object' && data.error) || `HTTP ${resp.status}`;
        const err = new Error(msg);
        err.status = resp.status;
        throw err;
      }
      state.activeApiBase = base;
      return data;
    } catch (err) {
      lastError = err;
      if (err && typeof err.status === 'number') throw err;
    }
  }
  throw lastError || new Error('网络连接失败');
}

function buildLoginNextLink() {
  const bookId = new URLSearchParams(location.search).get('book') || '';
  const next = bookId ? `worldbook.html?book=${encodeURIComponent(bookId)}` : 'worldbook.html';
  return `wf.html?next=${encodeURIComponent(next)}`;
}

function setRailOpen(open) {
  const rail = document.querySelector('.rail');
  const toggle = el('shelfToggle');
  if (!rail || !toggle) return;
  rail.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function renderShelf() {
  const listEl = el('worldbookList');
  const totalEl = el('archiveTotal');
  if (!listEl) return;
  if (totalEl) totalEl.textContent = `${state.worldbooks.length} 本`;
  const q = String(el('worldbookSearch')?.value || '').trim().toLowerCase();
  const filtered = state.worldbooks.filter((book) => {
    if (!q) return true;
    return (
      String(book.title || '').toLowerCase().includes(q) ||
      String(book.genre || '').toLowerCase().includes(q)
    );
  });
  if (!filtered.length) {
    listEl.innerHTML = `<p class="muted" style="margin:6px 0;">${state.worldbooks.length ? '没有匹配的历史世界书。' : '暂无历史世界书。'}</p>`;
    return;
  }
  listEl.innerHTML = filtered
    .map((book) => {
      const active = book.id === state.selectedId;
      const meta = [
        book.genre,
        `${Number(book.entryCount || 0)} 条设定`,
        `${Number(book.relationCount || 0)} 条关系`,
      ].filter(Boolean).join(' · ');
      return `
        <button type="button" class="book-item ${active ? 'active' : ''}" data-book-id="${escapeHtml(book.id)}" aria-current="${active ? 'true' : 'false'}">
          <strong>${escapeHtml(book.title)}</strong>
          <span>${escapeHtml(meta)}</span>
        </button>`;
    })
    .join('');

  listEl.querySelectorAll('[data-book-id]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.bookId;
      if (!id) return;
      setRailOpen(false);
      selectWorldbook(id);
    };
  });
}

function renderArchiveContent() {
  const detail = state.currentDetail;
  const root = el('archiveContent');
  if (!detail || !root) return;
  const book = detail.worldbook;
  const entries = Array.isArray(detail.entries) ? detail.entries : [];
  const relations = Array.isArray(detail.relations) ? detail.relations : [];

  const overviewFields = [
    ['题材', book.genre],
    ['故事气质', book.tone],
    ['世界前提', book.premise],
    ['核心冲突', book.coreConflict],
    ['世界规则', book.worldRules],
  ].filter(([, val]) => String(val || '').trim());

  const overviewHtml = overviewFields.length
    ? `
      <section class="archive-section">
        <h3>世界总览</h3>
        <div class="overview-grid">
          ${overviewFields.map(([label, val]) => `
            <div class="overview-field">
              <strong>${escapeHtml(label)}</strong>
              <p>${escapeHtml(val)}</p>
            </div>`).join('')}
        </div>
      </section>`
    : '';

  const q = state.entryQuery.trim().toLowerCase();
  const filteredEntries = entries.filter((entry) => {
    if (state.entryCategory !== 'all' && entry.category !== state.entryCategory) return false;
    if (!q) return true;
    return (
      String(entry.title || '').toLowerCase().includes(q) ||
      String(entry.content || '').toLowerCase().includes(q) ||
      (entry.keywords || []).some((k) => String(k).toLowerCase().includes(q))
    );
  });

  const categories = ['all', 'character', 'location', 'faction', 'timeline', 'rule'];
  const entriesHtml = entries.length
    ? `
      <section class="archive-section">
        <h3>设定条目（${entries.length}）</h3>
        <div class="reader-tools">
          <input id="archiveEntrySearch" type="search" value="${escapeHtml(state.entryQuery)}" aria-label="书内搜索词条" placeholder="书内搜索词条、关键词或正文">
          <div class="filter-pills" role="group" aria-label="按分类筛选">
            ${categories.map((cat) => {
              const count = cat === 'all' ? entries.length : entries.filter((e) => e.category === cat).length;
              if (cat !== 'all' && count === 0) return '';
              const label = cat === 'all' ? `全部 (${count})` : `${CATEGORY_LABELS[cat]} (${count})`;
              return `<button type="button" class="filter-pill ${state.entryCategory === cat ? 'active' : ''}" data-cat="${cat}">${escapeHtml(label)}</button>`;
            }).join('')}
          </div>
        </div>
        ${filteredEntries.length
          ? filteredEntries.map((entry) => `
              <article class="entry-card">
                <div class="entry-card-head">
                  <strong>${escapeHtml(CATEGORY_LABELS[entry.category] || '设定')} · ${escapeHtml(entry.title)}</strong>
                  ${entry.keywords?.length ? `<span class="muted">关键词：${escapeHtml(entry.keywords.join('、'))}</span>` : ''}
                </div>
                <p>${escapeHtml(entry.content || '（未填写正文）')}</p>
              </article>`).join('')
          : '<p class="muted">没有符合筛选条件的设定条目。</p>'}
      </section>`
    : '';

  const relationsHtml = relations.length
    ? `
      <section class="archive-section">
        <h3>条目关系（${relations.length}）</h3>
        ${relations.map((rel) => `
          <article class="relation-card">
            <strong>${escapeHtml(rel.sourceTitle)} → ${escapeHtml(rel.targetTitle)} · ${escapeHtml(rel.label)}</strong>
            ${rel.description ? `<p>${escapeHtml(rel.description)}</p>` : ''}
          </article>`).join('')}
      </section>`
    : '';

  root.innerHTML = (overviewHtml + entriesHtml + relationsHtml) || '<p class="muted">这本历史世界书没有填写具体设定内容。</p>';

  const searchInput = el('archiveEntrySearch');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      state.entryQuery = searchInput.value;
      const pos = searchInput.selectionStart;
      renderArchiveContent();
      const restored = el('archiveEntrySearch');
      if (restored) {
        restored.focus({ preventScroll: true });
        if (typeof pos === 'number') restored.setSelectionRange(pos, pos);
      }
    });
  }
  root.querySelectorAll('.filter-pill').forEach((btn) => {
    btn.onclick = () => {
      state.entryCategory = btn.dataset.cat || 'all';
      renderArchiveContent();
    };
  });
}

function renderDetail() {
  const detail = state.currentDetail;
  const emptyEl = el('emptyState');
  const detailEl = el('detailView');
  if (!detail || !detail.worldbook) {
    emptyEl.classList.remove('hidden');
    detailEl.classList.add('hidden');
    return;
  }
  emptyEl.classList.add('hidden');
  detailEl.classList.remove('hidden');
  const book = detail.worldbook;
  el('detailTitle').textContent = book.title;
  el('entryStat').textContent = `${(detail.entries || []).length} 条设定`;
  el('relationStat').textContent = `${(detail.relations || []).length} 条关系`;
  el('updatedStat').textContent = book.updatedAt ? `最后保存于 ${fmtTime(book.updatedAt)}` : '';

  const linkedBox = el('linkedProjectsBox');
  const linkedProjects = Array.isArray(book.linkedProjects) ? book.linkedProjects : [];
  if (linkedProjects.length) {
    linkedBox.innerHTML =
      '<span class="muted">历史关联作品（已在作品页顶部保留只读备注）：</span>' +
      linkedProjects.map((p) => `<a href="wf.html?project=${encodeURIComponent(p.id)}">《${escapeHtml(p.name)}》</a>`).join('');
    linkedBox.classList.remove('hidden');
  } else {
    linkedBox.innerHTML = '';
    linkedBox.classList.add('hidden');
  }

  renderArchiveContent();
}

async function selectWorldbook(id) {
  state.selectedId = id;
  state.entryCategory = 'all';
  state.entryQuery = '';
  renderShelf();
  const reqId = ++state.detailRequestId;
  const contentEl = el('archiveContent');
  el('emptyState').classList.add('hidden');
  el('detailView').classList.remove('hidden');
  if (contentEl) contentEl.innerHTML = '<p class="muted">正在读取历史归档...</p>';
  try {
    const data = await api('/worldbooks/' + encodeURIComponent(id));
    if (reqId !== state.detailRequestId) return;
    state.currentDetail = data;
    renderDetail();
  } catch (err) {
    if (reqId !== state.detailRequestId) return;
    state.currentDetail = null;
    if (contentEl) contentEl.innerHTML = `<p class="muted">${escapeHtml(userErrorMessage(err))}</p>`;
    toast(userErrorMessage(err), true);
  }
}

async function copyPlainText() {
  const text = String(state.currentDetail?.plainText || '').trim();
  if (!text) {
    toast('当前没有可复制的内容', true);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制纯文本到剪贴板');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast('已复制纯文本到剪贴板');
    } catch {
      toast('复制失败，请改为导出 TXT', true);
    } finally {
      ta.remove();
    }
  }
}

function downloadExport(format) {
  const id = state.currentDetail?.worldbook?.id;
  if (!id) return;
  const suffix = format === 'txt' ? '?format=txt' : '';
  const url = `${state.activeApiBase}/wf/api/worldbooks/${encodeURIComponent(id)}/export${suffix}`;
  location.href = url;
}

async function bootstrap() {
  const loginLink = el('authGateLoginLink');
  if (loginLink) loginLink.href = buildLoginNextLink();

  let me;
  try {
    me = await api('/auth/me');
  } catch (err) {
    el('whoami').textContent = '暂时无法确认登录状态，请刷新重试';
    el('authGate').classList.remove('hidden');
    toast(userErrorMessage(err), true);
    return;
  }

  if (!me.loggedIn) {
    el('whoami').textContent = '未登录';
    el('authGate').classList.remove('hidden');
    el('appShell').classList.add('hidden');
    return;
  }

  state.user = me.user;
  el('whoami').textContent = `${me.user.username} · 仅本人历史归档`;
  el('authGate').classList.add('hidden');
  el('appShell').classList.remove('hidden');

  try {
    const data = await api('/worldbooks');
    state.worldbooks = Array.isArray(data.worldbooks) ? data.worldbooks : [];
    renderShelf();
    if (!state.worldbooks.length) {
      state.currentDetail = null;
      renderDetail();
      return;
    }
    const requestedId = new URLSearchParams(location.search).get('book') || '';
    const target = state.worldbooks.find((b) => b.id === requestedId) || state.worldbooks[0];
    await selectWorldbook(target.id);
  } catch (err) {
    toast(userErrorMessage(err), true);
  }
}

el('shelfToggle')?.addEventListener('click', () => {
  const rail = document.querySelector('.rail');
  setRailOpen(!rail?.classList.contains('open'));
});
el('worldbookSearch')?.addEventListener('input', renderShelf);
el('copyTextBtn')?.addEventListener('click', copyPlainText);
el('exportTxtBtn')?.addEventListener('click', () => downloadExport('txt'));
el('exportJsonBtn')?.addEventListener('click', () => downloadExport('json'));

bootstrap();
