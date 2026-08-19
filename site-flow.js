(() => {
  'use strict';

  if (window.__WF_SITE_FLOW__) return;
  window.__WF_SITE_FLOW__ = true;

  const steps = [
    { id: 'library', phase: '参考', label: '图书馆', href: 'library.html' },
    { id: 'worldbook', phase: '设定', label: '世界书', href: 'worldbook.html' },
    { id: 'tavern', phase: '试演', label: 'AI 酒馆', href: 'tavern-login.html' },
    { id: 'novel', phase: '创作', label: '流浪小说', href: 'wf.html' },
    { id: 'paca', phase: '行动', label: 'PACA', href: 'paca.html' },
    { id: 'keeper', phase: '整理', label: '扶正器', href: 'keeper.html' },
  ];

  const page = document.body?.dataset?.wfPage || '';
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const apiCandidates = Array.from(new Set([
    window.API_BASE_URL,
    window.WF_API_BASE,
    safeStorageGet('API_BASE_URL'),
    safeStorageGet('WF_API_BASE'),
    isLocal ? 'http://127.0.0.1:8788' : 'https://api.wanderingfiction.xyz',
  ].filter(Boolean).map((value) => String(value).replace(/\/$/, ''))));

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function buildHref(step, flow) {
    const params = new URLSearchParams();
    const projectId = flow?.focusProject?.id || '';
    if (projectId && ['worldbook', 'novel', 'paca'].includes(step.id)) {
      params.set('projectId', projectId);
    }
    if (step.id === 'paca' && flow?.date) params.set('date', flow.date);
    const query = params.toString();
    return `${step.href}${query ? `?${query}` : ''}`;
  }

  function stepMarkup(step, index, flow) {
    const active = page === step.id;
    const summary = flow?.steps?.find((item) => item.id === step.id);
    const detail = summary?.detail || '打开模块';
    const next = flow?.next === step.id;
    return `
      <a class="wf-flow-step${active ? ' is-current' : ''}${next ? ' is-next' : ''}"
         href="${escapeHtml(buildHref(step, flow))}"
         data-flow-step="${step.id}">
        <span class="wf-flow-index">${String(index + 1).padStart(2, '0')}</span>
        <span class="wf-flow-copy">
          <span class="wf-flow-phase">${escapeHtml(step.phase)}</span>
          <strong>${escapeHtml(step.label)}</strong>
          <small data-flow-detail="${step.id}">${escapeHtml(detail)}</small>
        </span>
        ${index < steps.length - 1 ? '<span class="wf-flow-arrow" aria-hidden="true">→</span>' : ''}
      </a>
    `;
  }

  function render(flow = null) {
    const host = document.querySelector('main, .wrap, .shell');
    if (!host || document.querySelector('.wf-flow')) return;

    const section = document.createElement('section');
    section.className = 'wf-flow';
    section.setAttribute('aria-labelledby', 'wfFlowTitle');
    section.innerHTML = `
      <div class="wf-flow-head">
        <div>
          <p class="wf-flow-kicker">WF 工作路径</p>
          <h2 id="wfFlowTitle">六个功能，一条路径</h2>
          <p class="wf-flow-subtitle">从参考到设定，再到创作、行动和整理；账号与进度在网站、安卓端同步。</p>
        </div>
        <p class="wf-flow-status" data-flow-status>登录后显示你的今日进度</p>
      </div>
      <div class="wf-flow-steps">
        ${steps.map((step, index) => stepMarkup(step, index, flow)).join('')}
      </div>
      <p class="wf-flow-focus" data-flow-focus></p>
    `;
    host.insertBefore(section, host.firstElementChild);
  }

  async function loadFlow() {
    for (const base of apiCandidates) {
      try {
        const response = await fetch(`${base}/wf/api/flow/summary`, {
          credentials: 'include',
        });
        const type = response.headers.get('content-type') || '';
        const data = type.includes('application/json') ? await response.json() : null;
        if (!response.ok) {
          if (response.status === 401) return null;
          continue;
        }
        return data?.flow || null;
      } catch {
        // Try the next configured origin.
      }
    }
    return null;
  }

  function update(flow) {
    const root = document.querySelector('.wf-flow');
    if (!root || !flow) return;
    const status = root.querySelector('[data-flow-status]');
    const focus = root.querySelector('[data-flow-focus]');
    const focusProject = flow.focusProject;
    if (status) {
      status.textContent = focusProject
        ? `当前作品：${focusProject.name}`
        : `今日 ${flow.date || ''} · 还没有选定作品`;
    }
    root.querySelectorAll('[data-flow-detail]').forEach((node) => {
      const item = flow.steps?.find((step) => step.id === node.dataset.flowDetail);
      if (item) node.textContent = item.detail || '打开模块';
    });
    root.querySelectorAll('[data-flow-step]').forEach((node) => {
      const step = steps.find((item) => item.id === node.dataset.flowStep);
      if (step) node.href = buildHref(step, flow);
      node.classList.toggle('is-next', flow.next === node.dataset.flowStep);
    });
    if (focus) {
      focus.textContent = focusProject
        ? `当前关联：${focusProject.worldbookCount} 本世界书 · ${focusProject.openTaskCount} 项待办 · ${focusProject.pacaTaskCount} 项已排入今日 PACA`
        : '先从图书馆找一份参考，或直接创建第一本世界书。';
    }
  }

  function boot() {
    render();
    loadFlow().then((flow) => update(flow)).catch(() => {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
