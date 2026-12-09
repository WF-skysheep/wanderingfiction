(() => {
  'use strict';

  const TRACKS = ['main', 'side', 'daily'];
  const TREE_TRACKS = ['main', 'side']; // 有目标树的轨道；日常只在每天的清单里出现
  const TRACK_LABELS = { main: '主线', side: '支线', daily: '日常' };
  const REASON_LABELS = { task: '完成事情', goal: '完成目标', redeem: '兑换奖励' };
  const TABS = [
    { id: 'day', label: '今日清单' },
    { id: 'main', label: '主线' },
    { id: 'side', label: '支线' },
    { id: 'shop', label: '生命商店' },
  ];
  const EMPTY_TRACK = {
    main: { text: '尚未设定人生主线', button: '设定主线' },
    side: { text: '暂无支线', button: '新建支线' },
  };

  const ICONS = {
    day: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5.5 1.8v2.6M10.5 1.8v2.6"/></svg>',
    main: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 13 6.2 8.2l3 2.6L14 3.4"/><circle cx="14" cy="3.4" r="1.3"/></svg>',
    side: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="4" cy="3.6" r="1.5"/><circle cx="4" cy="12.4" r="1.5"/><circle cx="12" cy="5.6" r="1.5"/><path d="M4 5.1v5.8M12 7.1c0 2.6-2.2 3.4-8 3.8"/></svg>',
    daily: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.4 8a5.4 5.4 0 1 1-1.7-3.9"/><path d="M12.3 1.7v2.9H9.4"/></svg>',
    shop: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.6 5.6h10.8l-.8 7.9H3.4z"/><path d="M5.6 5.6V4.3a2.4 2.4 0 0 1 4.8 0v1.3"/></svg>',
  };

  // ---------- API ----------
  function safeStorageGet(key) {
    try { return window.localStorage.getItem(key) || ''; } catch { return ''; }
  }

  function fallbackApiBases() {
    const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    const candidates = [
      window.API_BASE_URL,
      window.WF_API_BASE,
      safeStorageGet('API_BASE_URL'),
      safeStorageGet('WF_API_BASE'),
      local ? 'http://127.0.0.1:8788' : 'https://api.wanderingfiction.xyz',
    ];
    return Array.from(new Set(candidates.map((value) => String(value || '').trim().replace(/\/+$/, '')).filter(Boolean)));
  }

  const API_BASES = window.WF_SITE_CONFIG && typeof window.WF_SITE_CONFIG.getApiBases === 'function'
    ? window.WF_SITE_CONFIG.getApiBases()
    : fallbackApiBases();

  async function api(path, options = {}) {
    let lastError = null;
    for (const base of API_BASES) {
      try {
        const response = await fetch(base + '/wf/api' + path, {
          method: options.method || 'GET',
          credentials: 'include',
          headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
          body: options.body ? JSON.stringify(options.body) : undefined,
        });
        const type = response.headers.get('content-type') || '';
        const data = type.includes('application/json') ? await response.json() : await response.text();
        if (!response.ok) {
          const error = new Error((data && data.error) || `HTTP ${response.status}`);
          error.responseReceived = true;
          throw error;
        }
        return data;
      } catch (error) {
        if (error.responseReceived) throw error;
        lastError = error;
      }
    }
    throw lastError || new Error('后端连接失败');
  }

  // ---------- 工具 ----------
  const el = (id) => document.getElementById(id);
  const shanghaiDateFormatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const dateLabelFormatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  });

  function shanghaiDate(date = new Date()) {
    return shanghaiDateFormatter.format(date);
  }

  function addDays(dateKey, amount) {
    const date = new Date(`${dateKey}T12:00:00+08:00`);
    date.setUTCDate(date.getUTCDate() + amount);
    return shanghaiDate(date);
  }

  function formatDateLabel(dateKey) {
    const year = dateKey.slice(0, 4);
    const currentYear = shanghaiDate().slice(0, 4);
    const label = dateLabelFormatter.format(new Date(`${dateKey}T12:00:00+08:00`));
    return year === currentYear ? label : `${year}年${label}`;
  }

  function shortDate(dateKey) {
    const [, month, day] = dateKey.split('-');
    return `${Number(month)}月${Number(day)}日`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  let toastTimer = null;
  function toast(message, isError = false) {
    const node = el('toast');
    node.textContent = message || '';
    node.classList.toggle('err', isError);
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 2600);
  }

  function userErrorMessage(error) {
    const raw = String((error && error.message) || error || '').trim();
    if (error && error.name === 'AbortError') return '请求已取消';
    if (/failed to fetch|networkerror|network request failed|load failed|network error|fetch failed/i.test(raw)) return '网络连接失败，请检查网络后重试';
    if (/timed? ?out/i.test(raw)) return '请求超时，请稍后重试';
    if (/unexpected token|invalid json|is not valid json|json parse/i.test(raw)) return '服务器返回数据异常，请稍后重试';
    if (/^HTTP \d{3}$/.test(raw)) return `请求失败（${raw}）`;
    return raw || '操作失败，请稍后重试';
  }

  function setBusy(button, busy, busyText = '处理中...') {
    if (!button) return;
    if (!button.dataset.idleText) button.dataset.idleText = button.textContent;
    button.disabled = busy;
    button.textContent = busy ? busyText : button.dataset.idleText;
  }

  function setModalContext(id, text) {
    const node = el(id);
    if (!node) return;
    const clean = String(text || '').trim();
    node.textContent = clean;
    node.classList.toggle('hidden', !clean);
  }

  // ---------- 状态 ----------
  const state = {
    user: null,
    tab: 'day',
    date: shanghaiDate(),
    nodes: [],
    wallet: { main: 0, side: 0, daily: 0 },
    day: null,
    shop: null,
    collapsed: new Set(),
    lastTrack: 'main',
    nodeModal: null,
    rewardModal: null,
    insert: null,
    dailyQuick: { title: '', points: '10', daily: false, busy: false },
  };

  function nodeById(id) {
    return state.nodes.find((node) => node.id === id) || null;
  }

  function childrenOf(id) {
    return state.nodes.filter((node) => node.parentId === id);
  }

  function rootsOf(track) {
    return state.nodes.filter((node) => node.track === track && !node.parentId);
  }

  function pathOf(node) {
    const titles = [];
    let cursor = node;
    let guard = 0;
    while (cursor && cursor.parentId && guard < 64) {
      const parent = nodeById(cursor.parentId);
      if (!parent) break;
      titles.unshift(parent.title);
      cursor = parent;
      guard += 1;
    }
    return titles;
  }

  function goalOptions(track) {
    const result = [];
    const walk = (parentId, depth) => {
      for (const node of state.nodes) {
        if (node.parentId !== parentId || node.track !== track || node.kind !== 'goal') continue;
        result.push({
          id: node.id,
          label: `${'　'.repeat(depth)}${depth ? '└ ' : ''}${node.title}`,
          points: node.points,
          status: node.status,
        });
        walk(node.id, depth + 1);
      }
    };
    walk(null, 0);
    return result;
  }

  // ---------- 插入（任务树） ----------

  function siblingsOf(node) {
    return node.parentId ? childrenOf(node.parentId) : rootsOf(node.track);
  }

  function insertOptions(node) {
    const isMainRoot = node.track === 'main' && !node.parentId;
    const parent = node.parentId ? nodeById(node.parentId) : null;
    const canAddSibling = !isMainRoot && (!parent || parent.status === 'active');
    const options = [];
    if (node.kind === 'goal' && node.status === 'active') {
      options.push({ place: 'inside', kind: 'task', label: '＋子事情' });
      options.push({ place: 'inside', kind: 'goal', label: '＋子目标' });
    }
    if (canAddSibling) {
      options.push({ place: 'before', kind: 'goal', label: '↑上方目标' });
      options.push({ place: 'after', kind: 'goal', label: '↓下方目标' });
    }
    if (canAddSibling && node.kind === 'task' && node.status === 'active') {
      options.push({ place: 'before', kind: 'task', label: '↑上方事情' });
      options.push({ place: 'after', kind: 'task', label: '↓下方事情' });
    }
    options.push({ place: 'wrap', kind: 'goal', label: '⤴套上层目标' });
    return options;
  }

  function defaultInsertOption(options) {
    return options.find((option) => option.place === 'inside' && option.kind === 'task')
      || options.find((option) => option.place === 'inside')
      || options[0];
  }

  function defaultPointsForInsert(node, place) {
    if (place === 'inside') return node ? Number(node.points || 0) : 10;
    const parent = node && node.parentId ? nodeById(node.parentId) : null;
    return parent ? Number(parent.points || 0) : 10;
  }

  function insertPlaceholder(option, node) {
    if (option.place === 'wrap') return `新上层目标名称（包裹「${node.title}」）`;
    return option.kind === 'goal' ? '目标名称' : '具体事情（自动加入今日清单）';
  }

  function renderInsertPanel(node) {
    const options = insertOptions(node);
    if (!options.length) return '';
    const current = state.insert;
    const selected = options.find((option) => option.place === current.place && option.kind === current.kind)
      || defaultInsertOption(options);
    const siblings = siblingsOf(node);
    const index = siblings.findIndex((item) => item.id === node.id);
    const canMove = !(node.track === 'main' && !node.parentId) && siblings.length > 1;
    const moves = canMove
      ? `<div class="insert-moves">
          <button class="small ghost" type="button" data-action="move-node" data-id="${node.id}" data-direction="up" ${index <= 0 ? 'disabled' : ''}>↑上移</button>
          <button class="small ghost" type="button" data-action="move-node" data-id="${node.id}" data-direction="down" ${index >= siblings.length - 1 ? 'disabled' : ''}>↓下移</button>
        </div>`
      : '';
    return `
      <div class="node-insert" data-node-id="${node.id}">
        <div class="insert-head">
          <span class="insert-title">在「${escapeHtml(node.title)}」处添加</span>
          ${moves}
        </div>
        <div class="insert-places" role="group" aria-label="添加位置">
          ${options.map((option) => {
            const active = option.place === selected.place && option.kind === selected.kind;
            return `<button class="insert-place ${active ? 'active' : ''}" type="button" aria-pressed="${active}" data-action="insert-place" data-place="${option.place}" data-kind="${option.kind}">${option.label}</button>`;
          }).join('')}
        </div>
        <form class="insert-form" data-node-id="${node.id}">
          <input class="insert-input" type="text" maxlength="120" autocomplete="off" aria-label="名称"
            placeholder="${escapeHtml(insertPlaceholder(selected, node))}" value="${escapeHtml(current.draft || '')}">
          <input class="insert-points" type="number" min="0" max="100000" step="1" aria-label="积分"
            title="完成积分" placeholder="积分" value="${escapeHtml(current.points ?? defaultPointsForInsert(node, selected.place))}">
          <button class="small" type="submit">创建</button>
          <button class="small ghost" type="button" data-action="insert-detail">详细</button>
          <button class="small link" type="button" data-action="insert-cancel">取消</button>
        </form>
      </div>`;
  }

  async function createNodeAt({ place, kind, anchor, title, description = '', points, repeat = 'once', isRoutine = false, planDate = '' }) {
    if (place === 'wrap') {
      const data = await api(`/life/nodes/${anchor.id}/wrap`, {
        method: 'POST',
        body: { title, description, points },
      });
      applyTree(data);
      return { id: data.id, kind: 'goal', scheduled: false, planDate: '', isRoutine: false, wrapped: anchor };
    }
    const body = { title, description, kind, points, repeat };
    if (place === 'before') body.beforeId = anchor.id;
    else if (place === 'after') body.afterId = anchor.id;
    else body.parentId = anchor.id;
    if (kind === 'task') {
      body.isRoutine = Boolean(isRoutine);
      if (planDate) body.planDate = planDate;
    }
    const data = await api('/life/nodes', { method: 'POST', body });
    applyTree(data);
    return {
      id: data.id,
      kind,
      scheduled: Boolean(data.scheduled),
      planDate: data.planDate || '',
      isRoutine: Boolean(isRoutine),
      wrapped: null,
    };
  }

  function creationMessage(result) {
    if (result.wrapped) return `已为「${result.wrapped.title}」套上层目标`;
    if (result.kind === 'goal') return '目标已创建';
    if (result.isRoutine) return '已创建，每日自动加入清单';
    if (result.scheduled) return `已创建并加入 ${shortDate(result.planDate || shanghaiDate())} 清单`;
    return '已创建（当天清单已满）';
  }

  async function submitInsert(form) {
    const insert = state.insert;
    if (!insert || insert.busy) return;
    const input = form.querySelector('.insert-input');
    const pointsInput = form.querySelector('.insert-points');
    const title = (input ? input.value : '').trim();
    if (!title) {
      toast('请填写名称', true);
      if (input) input.focus();
      return;
    }
    const anchor = nodeById(insert.nodeId);
    if (!anchor) {
      state.insert = null;
      renderAll();
      return;
    }
    const { place, kind } = insert;
    const pointsRaw = pointsInput ? pointsInput.value.trim() : '';
    const button = form.querySelector('button[type="submit"]');
    insert.busy = true;
    setBusy(button, true, '创建中...');
    try {
      const result = await createNodeAt({
        place,
        kind,
        anchor,
        title,
        points: pointsRaw === '' ? undefined : pointsRaw,
      });
      state.lastTrack = anchor.track;
      if (place === 'inside') state.collapsed.delete(anchor.id);
      if (state.insert && state.insert.nodeId === anchor.id) {
        if (place === 'wrap') state.insert = null;
        else state.insert.draft = '';
      }
      await refresh();
      toast(creationMessage(result));
      if (state.insert && state.insert.nodeId === anchor.id) {
        const next = document.querySelector('.node-insert .insert-input');
        if (next) next.focus();
      }
    } finally {
      insert.busy = false;
      setBusy(button, false);
    }
  }

  async function submitDailyQuick(form) {
    const quick = state.dailyQuick;
    if (quick.busy) return;
    const titleInput = form.querySelector('.daily-quick-title');
    const pointsInput = form.querySelector('.daily-quick-points');
    const repeatInput = form.querySelector('.daily-quick-repeat');
    const title = (titleInput ? titleInput.value : '').trim();
    if (!title) {
      toast('请输入日常事项', true);
      if (titleInput) titleInput.focus();
      return;
    }
    const points = pointsInput && pointsInput.value.trim() !== '' ? pointsInput.value.trim() : '10';
    const repeat = repeatInput && repeatInput.checked ? 'daily' : 'once';
    const button = form.querySelector('button[type="submit"]');
    quick.busy = true;
    setBusy(button, true, '添加中...');
    try {
      const data = await api(`/life/day/${encodeURIComponent(state.date)}/daily`, {
        method: 'POST',
        body: { title, description: '', points, repeat },
      });
      applyDay(data);
      applyTree(data);
      quick.title = '';
      renderAll();
      toast(repeat === 'daily' ? '已添加为每日重复日常' : `已加入 ${shortDate(state.date)} 日常`);
      const nextInput = document.querySelector('.daily-quick-title');
      if (nextInput) nextInput.focus();
    } finally {
      quick.busy = false;
      setBusy(button, false);
    }
  }

  function focusInsertToggle(nodeId) {
    const toggle = document.querySelector(`[data-action="toggle-insert"][data-id="${nodeId}"]`);
    if (toggle) toggle.focus();
  }

  function scheduledNodeIds() {
    return new Set((state.day ? state.day.items : []).map((item) => item.nodeId));
  }

  function dayItemById(itemId) {
    return (state.day ? state.day.items : []).find((item) => item.id === itemId) || null;
  }

  function dailyNodeFromItem(item) {
    return {
      id: item.nodeId,
      track: 'daily',
      parentId: null,
      kind: 'task',
      title: item.title,
      description: item.description || '',
      points: item.points,
      repeat: item.repeat,
      isRoutine: item.repeat === 'daily',
      status: item.status || 'active',
      childCount: 0,
    };
  }

  function applyTree(data) {
    if (!data) return;
    const tree = data.tree || (Array.isArray(data.nodes) ? data : null);
    if (tree) state.nodes = tree.nodes || [];
    const wallet = data.wallet || (tree && tree.wallet);
    if (wallet) state.wallet = wallet;
  }

  function applyDay(data) {
    if (data && data.day) state.day = data.day;
  }

  // ---------- 读取 ----------
  async function loadTree() {
    const data = await api('/life/tree');
    applyTree(data);
  }

  async function loadDay() {
    const data = await api(`/life/day/${encodeURIComponent(state.date)}`);
    state.day = data.day;
  }

  async function loadShop() {
    const data = await api('/life/shop');
    state.shop = data;
    state.wallet = data.wallet;
  }

  async function refresh(options = {}) {
    const jobs = [loadTree(), loadDay()];
    if (options.shop || state.tab === 'shop') jobs.push(loadShop());
    await Promise.all(jobs);
    renderAll();
  }

  // ---------- 渲染 ----------
  function renderAll() {
    const active = document.activeElement;
    const keepSelector = active && active.classList && active.classList.contains('insert-input')
      ? '.node-insert .insert-input'
      : active && active.classList && active.classList.contains('daily-quick-title')
        ? '.daily-quick-title'
        : '';
    renderWallet();
    renderTabs();
    renderDay();
    for (const track of TREE_TRACKS) renderTrack(track);
    renderShop();
    if (keepSelector) {
      const target = document.querySelector(keepSelector);
      if (target) target.focus();
    }
  }

  const lastCounts = new Map();
  function animateCounts() {
    const reduce = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    for (const node of el('walletBar').querySelectorAll('[data-count-to]')) {
      const to = Number(node.dataset.countTo || 0);
      const key = node.dataset.countKey || `${node.closest('[data-track]')?.dataset.track || 'main'}:${node.tagName}`;
      const from = lastCounts.has(key) ? lastCounts.get(key) : to;
      lastCounts.set(key, to);
      if (reduce || from === to) {
        node.textContent = String(to);
        continue;
      }
      const start = performance.now();
      const step = (now) => {
        const progress = Math.min(1, (now - start) / 420);
        const eased = 1 - Math.pow(1 - progress, 3);
        node.textContent = String(Math.round(from + (to - from) * eased));
        if (progress < 1 && node.isConnected) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  function renderWallet() {
    const root = rootsOf('main')[0] || null;
    const isToday = state.date === shanghaiDate();
    const earnedPrefix = isToday ? '今日' : shortDate(state.date);
    const items = TRACKS.map((track) => {
      const value = Number(state.wallet[track] || 0);
      const earned = state.day && state.day.earned ? Number(state.day.earned[track] || 0) : 0;
      return `
      <button class="wallet-item" type="button" data-track="${track}" data-action="switch-tab" data-tab="shop" title="前往生命商店">
        <span class="wallet-label">${ICONS[track]}${TRACK_LABELS[track]}积分</span>
        <span class="wallet-num-row">
          <strong data-count-to="${value}" data-count-key="wallet:${track}">${value}</strong>
          ${earned > 0 ? `<small>${earnedPrefix} +${earned}</small>` : ''}
        </span>
      </button>`;
    }).join('');
    const mainLine = root
      ? `<div class="line-card clickable" data-track="main" role="button" tabindex="0" data-action="switch-tab" data-tab="main" title="查看主线">
          <div class="line-title">
            <span class="eyebrow">人生主线</span>
            <strong>${escapeHtml(root.title)}</strong>
          </div>
          <div class="line-figure"><span>已获得</span><b data-count-to="${earnedOf(root)}" data-count-key="main:earned">${earnedOf(root)}</b><i>分</i></div>
        </div>`
      : `<div class="line-card">
          <div class="line-title">
            <span class="eyebrow">人生主线</span>
            <strong>尚未设定</strong>
          </div>
          <button class="soft small" type="button" data-action="add-root" data-track="main">设定主线</button>
        </div>`;
    el('walletBar').innerHTML = items + mainLine;
    animateCounts();
  }

  function tabCount(tab) {
    if (tab.id === 'day') {
      if (!state.day) return '';
      const pending = TRACKS.reduce((sum, track) => {
        const summary = state.day.summary[track];
        return sum + (summary.total - summary.done);
      }, 0);
      return pending ? String(pending) : '';
    }
    if (tab.id === 'shop') {
      if (!state.shop) return '';
      const ready = state.shop.rewards.filter((reward) =>
        reward.isActive
        && (reward.stock === null || reward.stock > 0)
        && state.shop.wallet[reward.track] >= reward.cost).length;
      return ready ? String(ready) : '';
    }
    if (tab.id !== 'main') {
      const count = rootsOf(tab.id).length;
      return count ? String(count) : '';
    }
    return '';
  }

  function renderTabs() {
    const hadFocus = document.activeElement && el('tabBar').contains(document.activeElement);
    el('tabBar').innerHTML = TABS.map((tab) => {
      const active = state.tab === tab.id;
      const count = tabCount(tab);
      return `
      <button class="tab ${active ? 'active' : ''}" type="button" role="tab" id="tab-${tab.id}"
        aria-selected="${active}" aria-controls="panel-${tab.id}" tabindex="${active ? '0' : '-1'}"
        data-action="switch-tab" data-tab="${tab.id}">${ICONS[tab.id]}<span class="tab-label">${tab.label}</span>${count ? `<span class="tab-count">${count}</span>` : ''}</button>`;
    }).join('');
    for (const tab of TABS) {
      const panel = el(`panel-${tab.id}`);
      panel.classList.toggle('hidden', state.tab !== tab.id);
      panel.setAttribute('aria-labelledby', `tab-${tab.id}`);
    }
    if (hadFocus) el(`tab-${state.tab}`).focus();
  }

  function scheduleLabel() {
    return state.date === shanghaiDate() ? '排入今日' : `排入${shortDate(state.date)}`;
  }

  function nodeActions(node, scheduled) {
    const buttons = [];
    const insertOpen = Boolean(state.insert && state.insert.nodeId === node.id);
    buttons.push(`<button class="small ${insertOpen ? 'soft' : 'ghost'}" type="button" data-action="toggle-insert" data-id="${node.id}" aria-expanded="${insertOpen}">${insertOpen ? '收起' : '＋插入'}</button>`);
    if (node.kind === 'goal' && node.status === 'active') {
      if (node.canComplete) {
        buttons.push(`<button class="small ${node.readyToClaim ? '' : 'soft'}" type="button" data-action="complete-node" data-id="${node.id}">${node.readyToClaim ? `领取 ${node.points} 分` : '完成目标'}</button>`);
      } else {
        buttons.push(`<button class="small ghost" type="button" disabled>待完成 ${node.pendingCount}</button>`);
      }
    }
    if (node.kind === 'task' && node.status === 'active') {
      if (scheduled.has(node.id)) {
        buttons.push('<span class="chip done">已在清单</span>');
      } else {
        buttons.push(`<button class="small soft" type="button" data-action="schedule-node" data-id="${node.id}">${scheduleLabel()}</button>`);
      }
      if (node.repeat === 'once') {
        buttons.push(`<button class="small ghost" type="button" data-action="complete-node" data-id="${node.id}">完成</button>`);
      }
    }
    if (node.status === 'completed') {
      buttons.push(`<button class="small ghost" type="button" data-action="reopen-node" data-id="${node.id}">撤销</button>`);
    }
    buttons.push(`<button class="small ghost" type="button" data-action="edit-node" data-id="${node.id}">编辑</button>`);
    buttons.push(`<button class="small link" type="button" data-action="delete-node" data-id="${node.id}">删除</button>`);
    return buttons.join('');
  }

  function earnedOf(node) {
    return Number(node && node.earnedPoints ? node.earnedPoints : 0);
  }

  function renderNode(node, scheduled) {
    const kids = childrenOf(node.id);
    const collapsed = state.collapsed.has(node.id);
    const insertOpen = Boolean(state.insert && state.insert.nodeId === node.id);
    const done = node.status === 'completed';
    const earned = node.kind === 'goal' && node.childCount > 0
      ? `<div class="node-earned"><span>已获得</span><b>${earnedOf(node)}</b><i>分</i></div>`
      : '';
    const chips = [
      `<span class="chip points">${node.points} 分</span>`,
      node.repeat === 'daily' ? '<span class="chip">每天重复</span>' : '',
      node.isRoutine ? '<span class="chip">每日固定</span>' : '',
      done ? '<span class="chip done">已完成</span>' : '',
      node.kind === 'goal' && node.status === 'active' && node.childCount > 0 && node.pendingCount === 0
        ? '<span class="chip done">可领取</span>'
        : '',
    ].join('');
    return `
      <div class="node ${done ? 'done' : ''}" data-track="${node.track}" data-kind="${node.kind}" data-depth="${node.depth || 0}" data-node-id="${node.id}">
        <div class="node-row">
          <button class="node-toggle" type="button" data-action="toggle-node" data-id="${node.id}"
            aria-label="${collapsed ? '展开' : '收起'} ${escapeHtml(node.title)}" ${kids.length ? '' : 'disabled'}>${kids.length ? (collapsed ? '▸' : '▾') : '·'}</button>
          <div class="node-main">
            <div class="node-title-line">
              <span class="node-kind">${node.kind === 'goal' ? '目标' : '事情'}</span>
              <strong class="node-title">${escapeHtml(node.title)}</strong>
              ${chips}
            </div>
            ${node.description ? `<p class="node-desc">${escapeHtml(node.description)}</p>` : ''}
            ${earned}
          </div>
          <div class="node-actions">${nodeActions(node, scheduled)}</div>
        </div>
        ${insertOpen ? renderInsertPanel(node) : ''}
        ${collapsed || !kids.length ? '' : `<div class="node-children">${kids.map((kid) => renderNode(kid, scheduled)).join('')}</div>`}
      </div>`;
  }

  function collapsibleIdsOf(track) {
    return state.nodes
      .filter((node) => node.track === track && childrenOf(node.id).length > 0)
      .map((node) => node.id);
  }

  function renderTrack(track) {
    const host = el(`tree-${track}`);
    const toggleBtn = el(track === 'main' ? 'toggleAllMainBtn' : 'toggleAllSideBtn');
    const collapsible = collapsibleIdsOf(track);
    if (toggleBtn) {
      toggleBtn.classList.toggle('hidden', collapsible.length === 0);
      const anyExpanded = collapsible.some((id) => !state.collapsed.has(id));
      toggleBtn.textContent = anyExpanded ? '全部收起' : '全部展开';
    }
    const roots = rootsOf(track);
    if (!roots.length) {
      host.innerHTML = `
        <div class="empty">
          <span>${EMPTY_TRACK[track].text}</span>
          <button type="button" data-action="add-root" data-track="${track}">${EMPTY_TRACK[track].button}</button>
        </div>`;
      return;
    }
    const scheduled = scheduledNodeIds();
    host.innerHTML = roots.map((root) => renderNode(root, scheduled)).join('');
  }

  function renderDayItem(item, isFuture) {
    const done = Boolean(item.doneAt);
    const isDaily = item.track === 'daily';
    const crumb = item.path.length ? item.path.join(' › ') : '';
    const actions = [];
    if (!done && !(isDaily && item.repeat !== 'daily')) {
      actions.push(`<button class="small link" type="button" data-action="remove-item" data-item-id="${item.id}">移出</button>`);
    }
    if (isDaily) {
      actions.push(`<button class="small ghost" type="button" data-action="edit-daily" data-item-id="${item.id}">编辑</button>`);
      actions.push(`<button class="small link" type="button" data-action="delete-daily" data-item-id="${item.id}">删除</button>`);
    }
    return `
      <div class="day-item ${done ? 'done' : ''}" data-track="${item.track}">
        <button class="day-check" type="button" aria-pressed="${done}"
          aria-label="${done ? '撤销完成' : '标记完成'}：${escapeHtml(item.title)}"
          data-action="toggle-done" data-item-id="${item.id}" ${isFuture ? 'disabled' : ''}>✓</button>
        <div class="day-item-main">
          <strong>${escapeHtml(item.title)}</strong>
          ${crumb ? `<span class="crumb">${escapeHtml(crumb)}</span>` : ''}
        </div>
        <div class="day-item-side">
          ${item.carriedFrom ? `<span class="chip carried">顺延自 ${shortDate(item.carriedFrom)}</span>` : ''}
          <span class="chip points">${done ? `+${item.earnedPoints ?? item.points} 分` : `${item.points} 分`}</span>
          ${item.repeat === 'daily' ? '<span class="chip">每天</span>' : ''}
          ${actions.join('')}
        </div>
      </div>`;
  }

  function renderDailyQuickForm() {
    const q = state.dailyQuick;
    return `
      <form class="daily-quick-form">
        <input class="daily-quick-title" type="text" maxlength="120" autocomplete="off" aria-label="快速添加日常"
          placeholder="快速添加日常，回车即入清单" value="${escapeHtml(q.title)}">
        <input class="daily-quick-points" type="number" min="0" max="100000" step="1" aria-label="日常积分"
          title="完成积分" value="${escapeHtml(q.points)}">
        <label class="check daily-repeat-toggle" title="每天自动加入清单">
          <input class="daily-quick-repeat" type="checkbox" ${q.daily ? 'checked' : ''}>
          每天
        </label>
        <button class="small" type="submit">添加</button>
      </form>`;
  }

  function renderDay() {
    const day = state.day;
    const today = shanghaiDate();
    el('dateInput').value = state.date;
    el('dateTitle').textContent = formatDateLabel(state.date);
    const badge = el('dateBadge');
    badge.textContent = state.date === today ? '今天' : state.date > today ? '未来' : '历史';
    badge.classList.toggle('future', state.date > today);
    const todayBtn = el('goTodayBtn');
    if (todayBtn) todayBtn.classList.toggle('hidden', state.date === today);
    el('dayFutureNote').classList.toggle('hidden', !(day && day.isFuture));

    if (!day) {
      el('daySummary').innerHTML = '';
      el('dayGroups').innerHTML = '<div class="empty">正在读取清单...</div>';
      return;
    }

    el('daySummary').innerHTML = TRACKS.map((track) => {
      const summary = day.summary[track];
      const percent = summary.total ? Math.round((summary.done / summary.total) * 100) : 0;
      const gained = Number(day.earned[track] || 0);
      return `
        <div class="day-stat" data-track="${track}">
          <div class="day-stat-head">
            <span>${TRACK_LABELS[track]}</span>
            <span><b>${summary.done}/${summary.total}</b>${gained > 0 ? ` <small>+${gained}</small>` : ''}</span>
          </div>
          <div class="meter-track"><div class="meter-fill" style="width:${percent}%"></div></div>
        </div>`;
    }).join('');

    const groups = TRACKS.map((track) => {
      const items = day.items.filter((item) => item.track === track);
      if (!items.length && track !== 'daily') return '';
      const summary = day.summary[track];
      const quickBar = track === 'daily' ? renderDailyQuickForm() : '';
      const listHtml = items.length
        ? items.map((item) => renderDayItem(item, day.isFuture)).join('')
        : '<p class="day-group-empty">暂无日常</p>';
      return `
        <section class="day-group" data-track="${track}">
          <div class="day-group-head">
            <h3>${TRACK_LABELS[track]}<span>${summary.done} / ${summary.total}</span></h3>
            ${track === 'daily' ? '<button class="small ghost" type="button" data-action="new-daily">详细新建</button>' : ''}
          </div>
          ${quickBar}
          ${listHtml}
        </section>`;
    }).join('');

    const carriedCount = day.items.filter((item) => item.carriedFrom && !item.doneAt).length;
    const carriedNote = carriedCount
      ? `<p class="day-carried-note">含 ${carriedCount} 项往日顺延事项</p>`
      : '';
    el('dayGroups').innerHTML = carriedNote + groups;
  }

  function renderReward(reward, balance) {
    const soldOut = reward.stock !== null && reward.stock <= 0;
    const short = balance < reward.cost;
    const canRedeem = reward.isActive && !soldOut && !short;
    let btnLabel = '兑换';
    if (!reward.isActive) btnLabel = '已下架';
    else if (soldOut) btnLabel = '已兑完';
    else if (short) btnLabel = `还差 ${reward.cost - balance} 分`;
    const afford = Math.max(0, Math.min(100, Math.round((balance / reward.cost) * 100)));
    return `
      <div class="reward ${reward.isActive ? '' : 'off'}" data-track="${reward.track}">
        <div class="reward-top">
          <strong>${escapeHtml(reward.title)}</strong>
          <span class="reward-cost">${reward.cost}<i>分</i></span>
        </div>
        ${reward.description ? `<p>${escapeHtml(reward.description)}</p>` : ''}
        ${short && reward.isActive && !soldOut
          ? `<div class="reward-progress"><div class="meter-track"><div class="meter-fill" style="width:${afford}%"></div></div></div>`
          : ''}
        <div class="reward-meta">
          <span>${reward.stock === null ? '不限' : `剩 ${reward.stock} 次`}</span>
          <span>已兑 ${reward.redeemedCount} 次</span>
        </div>
        <div class="reward-actions">
          <button class="small" type="button" data-action="redeem" data-id="${reward.id}" ${canRedeem ? '' : 'disabled'}>${btnLabel}</button>
          <button class="small ghost" type="button" data-action="edit-reward" data-id="${reward.id}">编辑</button>
          <button class="small link" type="button" data-action="delete-reward" data-id="${reward.id}">删除</button>
        </div>
      </div>`;
  }

  function renderShop() {
    const shop = state.shop;
    if (!shop) {
      el('shopShelves').innerHTML = '<div class="empty">正在读取商店...</div>';
      el('shopHistory').innerHTML = '';
      return;
    }

    el('shopShelves').innerHTML = TRACKS.map((track) => {
      const rewards = shop.rewards.filter((reward) => reward.track === track);
      const balance = shop.wallet[track];
      return `
        <section class="shelf" data-track="${track}">
          <div class="shelf-head">
            <h3>${ICONS[track]}${TRACK_LABELS[track]}奖励</h3>
            <span>可用 <b>${balance}</b> 分</span>
          </div>
          ${rewards.length ? rewards.map((reward) => renderReward(reward, balance)).join('') : '<div class="empty">暂无奖励</div>'}
          <button class="soft small" type="button" data-action="new-reward" data-track="${track}">＋新增${TRACK_LABELS[track]}奖励</button>
        </section>`;
    }).join('');

    const redemptions = shop.redemptions.length
      ? `<div class="history-scroll">${shop.redemptions.map((redemption) => `
          <div class="history-row" data-track="${redemption.track}">
            <div>
              <strong>${escapeHtml(redemption.rewardTitle)}</strong>
              <span>${TRACK_LABELS[redemption.track]} · ${redemption.cost} 分 · ${escapeHtml(String(redemption.redeemedAt).slice(0, 16))}${redemption.fulfilledAt ? ' · 已兑现' : ''}</span>
            </div>
            <button class="small link" type="button" data-action="fulfill" data-id="${redemption.id}" data-fulfilled="${redemption.fulfilledAt ? '0' : '1'}">${redemption.fulfilledAt ? '撤销兑现' : '已兑现'}</button>
          </div>`).join('')}</div>`
      : '<div class="empty">暂无兑换记录</div>';

    const ledger = shop.ledger.length
      ? `<div class="history-scroll">${shop.ledger.map((entry) => `
          <div class="history-row" data-track="${entry.track}">
            <div>
              <strong>${escapeHtml(entry.title || '（已删除）')}</strong>
              <span>${TRACK_LABELS[entry.track]} · ${REASON_LABELS[entry.reason] || entry.reason}${entry.planDate ? ` · ${escapeHtml(entry.planDate)}` : ''}</span>
            </div>
            <span class="delta ${entry.delta >= 0 ? 'plus' : 'minus'}">${entry.delta > 0 ? '+' : ''}${entry.delta}</span>
          </div>`).join('')}</div>`
      : '<div class="empty">暂无积分记录</div>';

    el('shopHistory').innerHTML = `
      <section class="panel"><h3>兑换记录</h3>${redemptions}</section>
      <section class="panel"><h3>积分明细</h3>${ledger}</section>`;
  }

  // ---------- 弹窗 ----------
  const MODAL_IDS = ['nodeModal', 'rewardModal', 'pickerModal', 'confirmModal'];

  function syncModalState() {
    const open = MODAL_IDS.some((id) => !el(id).classList.contains('hidden'));
    document.body.classList.toggle('life-modal-open', open);
  }

  function openModal(id) {
    el(id).classList.remove('hidden');
    syncModalState();
  }

  function closeModal(id) {
    el(id).classList.add('hidden');
    syncModalState();
  }

  let confirmResolver = null;
  function confirmDialog(title, text, yesText = '确认', destructive = true) {
    el('confirmTitle').textContent = title;
    el('confirmText').textContent = text;
    const yes = el('confirmYesBtn');
    yes.textContent = yesText;
    yes.className = destructive ? 'danger' : '';
    openModal('confirmModal');
    yes.focus();
    return new Promise((resolve) => { confirmResolver = resolve; });
  }

  function settleConfirm(value) {
    if (!confirmResolver) return;
    const resolve = confirmResolver;
    confirmResolver = null;
    closeModal('confirmModal');
    resolve(value);
  }

  // ---------- 节点弹窗 ----------
  function placementContext(track, parentId) {
    const parent = parentId ? nodeById(parentId) : null;
    if (track === 'daily') return shortDate(state.date);
    if (parent) return `上级：${[...pathOf(parent), parent.title].join(' › ')}`;
    return '';
  }

  function fillParentSelect(track, selectedId) {
    const options = [];
    const mainRoot = rootsOf('main')[0] || null;
    if (track === 'main') {
      if (!mainRoot) options.push('<option value="">（设为人生主线）</option>');
    } else {
      options.push('<option value="">（作为顶层）</option>');
    }
    for (const goal of goalOptions(track)) {
      const disabled = goal.status === 'completed';
      options.push(`<option value="${goal.id}" ${goal.id === selectedId ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${escapeHtml(goal.label)}${disabled ? '（已完成）' : ''}</option>`);
    }
    el('nodeParent').innerHTML = options.join('');
    if (track === 'main' && mainRoot && !selectedId) {
      const firstOpen = Array.from(el('nodeParent').options).find((option) => !option.disabled);
      el('nodeParent').value = (firstOpen || el('nodeParent').options[0]).value;
    }
  }

  function currentPlacement() {
    const modal = state.nodeModal;
    return {
      track: modal.lockParent ? modal.track : el('nodeTrack').value,
      parentId: modal.lockParent ? modal.parentId : el('nodeParent').value,
    };
  }

  function syncNodeForm() {
    const modal = state.nodeModal;
    const { track, parentId } = currentPlacement();
    const parent = parentId ? nodeById(parentId) : null;
    const mainRootless = track === 'main' && !parent;

    const kindSelect = el('nodeKind');
    const isDaily = track === 'daily';
    if (modal.lockKind) {
      kindSelect.value = modal.lockKind;
    } else if (mainRootless) {
      kindSelect.value = 'goal';
    } else if (isDaily) {
      kindSelect.value = 'task';
    }
    const isWrap = modal.mode === 'wrap';
    const kindLocked = Boolean(modal.lockKind) || mainRootless || modal.kindLocked || isDaily;
    kindSelect.disabled = kindLocked;
    el('nodeKindField').classList.toggle('hidden', isDaily || isWrap);

    const isTask = kindSelect.value === 'task';
    el('nodeRepeatField').classList.toggle('hidden', isWrap || !isTask);
    el('nodeRepeat').disabled = !isTask || modal.statusLocked;
    el('nodeRoutineField').classList.toggle('hidden', isWrap || isDaily || !(isTask && el('nodeRepeat').value === 'daily'));
    el('nodeRoutine').disabled = modal.statusLocked;

    el('nodePointsLabel').textContent = `积分（${TRACK_LABELS[track]}）`;
    if (!modal.pointsTouched && modal.mode !== 'edit') {
      el('nodePoints').value = parent ? parent.points : 10;
    }
    const blockedParent = Boolean(parent) && parent.status === 'completed' && !modal.lockParent;
    let context = placementContext(track, parentId);
    if (isWrap) {
      context = `包裹「${modal.node.title}」`;
    } else if (modal.anchorId) {
      const anchor = nodeById(modal.anchorId);
      if (anchor) {
        context = modal.place === 'inside'
          ? `上级：${anchor.title}`
          : `位于「${anchor.title}」${modal.place === 'before' ? '上方' : '下方'}`;
      }
    }
    setModalContext(
      'nodeModalContext',
      blockedParent ? `「${parent.title}」已完成，请先撤销完成或更换上级。` : context
    );
  }

  function openNodeModal(options) {
    const {
      mode, nodeId = '', parentId = '', track = '', kind = '', fromPicker = false,
      node: givenNode = null, place = '', anchorId = '', initialTitle = '', initialPoints = '',
    } = options;
    const node = mode === 'edit' ? givenNode || nodeById(nodeId) : null;
    if (mode === 'edit' && !node) return;
    const anchor = place ? nodeById(anchorId) : null;
    if (place && !anchor) return;
    const wrapNode = mode === 'wrap' ? anchor || nodeById(nodeId) : null;
    if (mode === 'wrap' && !wrapNode) return;
    const parent = parentId ? nodeById(parentId) : null;
    const target = node || wrapNode || anchor;
    const isDaily = (target ? target.track : track) === 'daily';

    state.nodeModal = {
      mode,
      node: node || wrapNode,
      nodeId: node ? node.id : wrapNode ? wrapNode.id : '',
      track: target ? target.track : parent ? parent.track : track,
      parentId: node ? node.parentId || ''
        : place === 'inside' && anchor ? anchor.id
        : wrapNode ? wrapNode.parentId || ''
        : parent ? parent.id : '',
      place,
      anchorId: anchor ? anchor.id : '',
      fromPicker,
      lockParent: mode === 'edit' || Boolean(parent) || Boolean(anchor) || Boolean(wrapNode) || isDaily,
      lockKind: fromPicker ? 'task' : place && kind ? kind : '',
      kindLocked: mode === 'edit' && (node.childCount > 0 || node.status === 'completed'),
      statusLocked: mode === 'edit' && node.status === 'completed',
      pointsTouched: mode === 'edit' || initialPoints !== '',
    };
    const modal = state.nodeModal;

    el('nodeModalTitle').textContent = mode === 'edit'
      ? isDaily ? '编辑日常' : `编辑${node.kind === 'goal' ? '目标' : '事情'}`
      : mode === 'wrap' ? '套上层目标'
      : place === 'before' ? '上方添加'
      : place === 'after' ? '下方添加'
      : place === 'inside' ? '添加子项'
      : fromPicker ? '新建事情'
      : isDaily ? '新建日常'
      : modal.track === 'main' && !rootsOf('main').length ? '设定人生主线'
      : `新建${TRACK_LABELS[modal.track]}`;
    el('nodePlacement').classList.toggle('hidden', modal.lockParent);
    el('nodeDeleteBtn').classList.toggle('hidden', mode !== 'edit');
    el('nodeSaveBtn').textContent = mode === 'edit' ? '保存' : mode === 'wrap' ? '确认套入' : '创建';

    el('nodeTitle').value = node ? node.title : initialTitle;
    el('nodeDescription').value = node ? node.description : '';
    el('nodeKind').value = node ? node.kind : kind || (parent ? 'task' : 'goal');
    el('nodePoints').value = node ? node.points : initialPoints !== '' ? initialPoints : parent ? parent.points : 10;
    el('nodeRepeat').value = node ? node.repeat : 'once';
    el('nodeRoutine').checked = node ? node.isRoutine : false;

    if (!modal.lockParent) {
      el('nodeTrack').innerHTML = TREE_TRACKS.map((item) =>
        `<option value="${item}" ${item === modal.track ? 'selected' : ''}>${TRACK_LABELS[item]}</option>`).join('');
      fillParentSelect(modal.track, modal.parentId);
    }

    syncNodeForm();
    openModal('nodeModal');
    el('nodeTitle').focus();
  }

  async function submitNodeForm(event) {
    event.preventDefault();
    const modal = state.nodeModal;
    if (!modal) return;
    const title = el('nodeTitle').value.trim();
    if (!title) {
      toast('请填写名称', true);
      return;
    }
    const payload = {
      title,
      description: el('nodeDescription').value.trim(),
      kind: el('nodeKind').value,
      points: el('nodePoints').value,
      repeat: el('nodeRepeat').value,
    };
    const { track, parentId } = currentPlacement();
    const isDaily = track === 'daily';
    const button = el('nodeSaveBtn');
    setBusy(button, true, '保存中...');
    try {
      if (modal.mode === 'edit') {
        const data = await api(`/life/nodes/${modal.nodeId}`, {
          method: 'POST',
          body: isDaily ? payload : { ...payload, isRoutine: el('nodeRoutine').checked },
        });
        applyTree(data);
        toast('已保存');
      } else if (isDaily) {
        const data = await api(`/life/day/${encodeURIComponent(state.date)}/daily`, {
          method: 'POST',
          body: {
            title: payload.title,
            description: payload.description,
            points: payload.points,
            repeat: payload.repeat,
          },
        });
        applyDay(data);
        applyTree(data);
        toast(`已加入 ${shortDate(state.date)} 日常`);
      } else if (modal.mode === 'wrap') {
        const data = await api(`/life/nodes/${modal.nodeId}/wrap`, {
          method: 'POST',
          body: { title: payload.title, description: payload.description, points: payload.points },
        });
        applyTree(data);
        if (state.insert && state.insert.nodeId === modal.nodeId) state.insert = null;
        toast(creationMessage({ wrapped: modal.node }));
      } else if (modal.anchorId) {
        const anchor = nodeById(modal.anchorId);
        if (!anchor) {
          toast('参照节点已不存在', true);
          return;
        }
        const result = await createNodeAt({
          place: modal.place,
          kind: payload.kind,
          anchor,
          title: payload.title,
          description: payload.description,
          points: payload.points,
          repeat: payload.repeat,
          isRoutine: el('nodeRoutine').checked,
        });
        state.lastTrack = anchor.track;
        if (modal.place === 'inside') state.collapsed.delete(anchor.id);
        state.insert = null;
        toast(creationMessage(result));
      } else {
        const body = { ...payload, track, parentId, isRoutine: el('nodeRoutine').checked };
        if (modal.fromPicker) body.planDate = state.date;
        const data = await api('/life/nodes', { method: 'POST', body });
        applyTree(data);
        state.lastTrack = track;
        toast(creationMessage({
          kind: payload.kind,
          scheduled: Boolean(data.scheduled),
          planDate: data.planDate || '',
          isRoutine: Boolean(el('nodeRoutine').checked),
          wrapped: null,
        }));
      }
      closeModal('nodeModal');
      await refresh();
    } catch (error) {
      toast(userErrorMessage(error), true);
    } finally {
      setBusy(button, false);
    }
  }

  async function deleteNode(nodeId, node = nodeById(nodeId)) {
    if (!node) return;
    const suffix = node.childCount > 0 ? '其下所有子项与排期也会删除，已获积分保留。' : '排期也会删除，已获积分保留。';
    const ok = await confirmDialog('删除节点', `确定删除「${node.title}」？${suffix}`, '删除');
    if (!ok) return;
    if (state.insert && state.insert.nodeId === nodeId) state.insert = null;
    const data = await api(`/life/nodes/${nodeId}`, { method: 'DELETE' });
    applyTree(data);
    closeModal('nodeModal');
    await refresh();
    toast('已删除');
  }

  // ---------- 清单选择弹窗 ----------
  function renderPicker() {
    const query = el('pickerSearch').value.trim().toLowerCase();
    const scheduled = scheduledNodeIds();
    const tasks = state.nodes.filter((node) => node.kind === 'task' && node.status === 'active' && node.track !== 'daily');
    const groups = TREE_TRACKS.map((track) => {
      const rows = tasks.filter((node) => {
        if (node.track !== track) return false;
        if (!query) return true;
        return [node.title, ...pathOf(node)].some((text) => text.toLowerCase().includes(query));
      });
      if (!rows.length) return '';
      return `
        <div class="picker-group" data-track="${track}">
          <h3>${TRACK_LABELS[track]}</h3>
          ${rows.map((node) => `
            <div class="picker-row" data-track="${node.track}">
              <div class="day-item-main">
                <strong>${escapeHtml(node.title)}</strong>
                ${pathOf(node).length ? `<span class="crumb">${escapeHtml(pathOf(node).join(' › '))}</span>` : ''}
              </div>
              <span class="chip points">${node.points} 分</span>
              ${scheduled.has(node.id)
                ? '<span class="chip done">已加入</span>'
                : `<button class="small" type="button" data-action="picker-add" data-id="${node.id}">加入</button>`}
            </div>`).join('')}
        </div>`;
    }).join('');
    el('pickerList').innerHTML = groups || '<div class="empty">暂无可排入事情，可直接点左下角「新建事情」。</div>';
  }

  function openPicker() {
    setModalContext('pickerModalContext', formatDateLabel(state.date));
    el('pickerSearch').value = '';
    renderPicker();
    openModal('pickerModal');
    el('pickerSearch').focus();
  }

  // ---------- 奖励弹窗 ----------
  function openRewardModal(options) {
    const { mode, rewardId = '', track = 'main' } = options;
    const reward = mode === 'edit' && state.shop ? state.shop.rewards.find((item) => item.id === rewardId) : null;
    if (mode === 'edit' && !reward) return;
    state.rewardModal = { mode, rewardId: reward ? reward.id : '' };
    el('rewardModalTitle').textContent = mode === 'edit' ? '编辑奖励' : '新增奖励';
    setModalContext('rewardModalContext', mode === 'edit' ? `${TRACK_LABELS[reward.track]}奖励` : '');
    el('rewardTrackField').classList.toggle('hidden', mode === 'edit');
    el('rewardActiveField').classList.toggle('hidden', mode !== 'edit');
    el('rewardDeleteBtn').classList.toggle('hidden', mode !== 'edit');
    el('rewardSaveBtn').textContent = mode === 'edit' ? '保存' : '创建';
    el('rewardTrack').value = reward ? reward.track : track;
    el('rewardTitle').value = reward ? reward.title : '';
    el('rewardDescription').value = reward ? reward.description : '';
    el('rewardCost').value = reward ? reward.cost : '';
    el('rewardStock').value = reward && reward.stock !== null ? reward.stock : '';
    el('rewardActive').checked = reward ? reward.isActive : true;
    openModal('rewardModal');
    el('rewardTitle').focus();
  }

  async function submitRewardForm(event) {
    event.preventDefault();
    const modal = state.rewardModal;
    if (!modal) return;
    const title = el('rewardTitle').value.trim();
    if (!title) {
      toast('请填写奖励名称', true);
      return;
    }
    const stockValue = el('rewardStock').value;
    const payload = {
      title,
      description: el('rewardDescription').value.trim(),
      cost: el('rewardCost').value,
      stock: stockValue === '' ? null : stockValue,
    };
    const button = el('rewardSaveBtn');
    setBusy(button, true, '保存中...');
    try {
      if (modal.mode === 'edit') {
        await api(`/life/rewards/${modal.rewardId}`, { method: 'POST', body: { ...payload, isActive: el('rewardActive').checked } });
        toast('已更新');
      } else {
        await api('/life/rewards', { method: 'POST', body: { ...payload, track: el('rewardTrack').value } });
        toast('奖励已创建');
      }
      closeModal('rewardModal');
      await loadShop();
      renderWallet();
      renderShop();
    } catch (error) {
      toast(userErrorMessage(error), true);
    } finally {
      setBusy(button, false);
    }
  }

  // ---------- 操作 ----------
  async function scheduleNode(nodeId) {
    const node = nodeById(nodeId);
    const data = await api(`/life/day/${encodeURIComponent(state.date)}/items`, { method: 'POST', body: { nodeId } });
    applyDay(data);
    applyTree(data);
    renderAll();
    if (!el('pickerModal').classList.contains('hidden')) renderPicker();
    toast(`「${node ? node.title : '事情'}」已排入 ${shortDate(state.date)}`);
  }

  async function handleAction(action, button) {
    const id = button.dataset.id || '';
    switch (action) {
      case 'switch-tab': {
        const nextTab = button.dataset.tab;
        if (!nextTab) return;
        state.tab = nextTab;
        renderTabs();
        if (state.tab === 'shop' && !state.shop) {
          await loadShop();
          renderWallet();
          renderShop();
        }
        return;
      }
      case 'shift-date':
      case 'go-today': {
        state.date = action === 'go-today' ? shanghaiDate() : addDays(state.date, Number(button.dataset.days || 0));
        await loadDay();
        renderAll();
        return;
      }
      case 'toggle-node': {
        if (state.collapsed.has(id)) state.collapsed.delete(id);
        else state.collapsed.add(id);
        renderAll();
        return;
      }
      case 'toggle-all-tree': {
        const track = button.dataset.track;
        const collapsible = collapsibleIdsOf(track);
        const anyExpanded = collapsible.some((nodeId) => !state.collapsed.has(nodeId));
        for (const nodeId of collapsible) {
          if (anyExpanded) state.collapsed.add(nodeId);
          else state.collapsed.delete(nodeId);
        }
        renderTrack(track);
        return;
      }
      case 'add-root':
        openNodeModal({ mode: 'create', track: button.dataset.track });
        return;
      case 'toggle-insert': {
        if (state.insert && state.insert.nodeId === id) {
          state.insert = null;
          renderAll();
          focusInsertToggle(id);
          return;
        }
        const node = nodeById(id);
        const options = node ? insertOptions(node) : [];
        if (!options.length) return;
        const preferred = defaultInsertOption(options);
        state.insert = {
          nodeId: id,
          place: preferred.place,
          kind: preferred.kind,
          draft: '',
          points: String(defaultPointsForInsert(node, preferred.place)),
          pointsTouched: false,
          busy: false,
        };
        renderAll();
        const input = document.querySelector('.node-insert .insert-input');
        if (input) input.focus();
        return;
      }
      case 'insert-place': {
        const insert = state.insert;
        if (!insert) return;
        insert.place = button.dataset.place;
        insert.kind = button.dataset.kind;
        const panel = button.closest('.node-insert');
        const node = nodeById(insert.nodeId);
        if (!panel || !node) return;
        for (const chip of panel.querySelectorAll('[data-action="insert-place"]')) {
          const active = chip === button;
          chip.classList.toggle('active', active);
          chip.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        const option = { place: insert.place, kind: insert.kind };
        const input = panel.querySelector('.insert-input');
        if (input) {
          input.placeholder = insertPlaceholder(option, node);
          input.focus();
        }
        if (!insert.pointsTouched) {
          insert.points = String(defaultPointsForInsert(node, insert.place));
          const pointsInput = panel.querySelector('.insert-points');
          if (pointsInput) pointsInput.value = insert.points;
        }
        return;
      }
      case 'insert-cancel': {
        const nodeId = state.insert ? state.insert.nodeId : '';
        state.insert = null;
        renderAll();
        focusInsertToggle(nodeId);
        return;
      }
      case 'insert-detail': {
        const insert = state.insert;
        const node = insert ? nodeById(insert.nodeId) : null;
        if (!node) return;
        openNodeModal({
          mode: insert.place === 'wrap' ? 'wrap' : 'create',
          place: insert.place,
          anchorId: node.id,
          kind: insert.kind,
          initialTitle: insert.draft || '',
          initialPoints: insert.points || '',
        });
        return;
      }
      case 'move-node': {
        const direction = button.dataset.direction === 'down' ? 'down' : 'up';
        const data = await api(`/life/nodes/${id}/move`, { method: 'POST', body: { direction } });
        applyTree(data);
        renderAll();
        if (!data.moved) {
          toast(direction === 'up' ? '已在最上方' : '已在最下方');
          return;
        }
        const next = document.querySelector(`.node-insert [data-action="move-node"][data-direction="${direction}"]`);
        if (next && !next.disabled) next.focus();
        return;
      }
      case 'edit-node':
        openNodeModal({ mode: 'edit', nodeId: id });
        return;
      case 'delete-node':
        await deleteNode(id);
        return;
      case 'new-daily':
        openNodeModal({ mode: 'create', track: 'daily' });
        return;
      case 'edit-daily': {
        const item = dayItemById(button.dataset.itemId);
        if (!item) return;
        openNodeModal({ mode: 'edit', node: dailyNodeFromItem(item) });
        return;
      }
      case 'delete-daily': {
        const item = dayItemById(button.dataset.itemId);
        if (!item) return;
        await deleteNode(item.nodeId, dailyNodeFromItem(item));
        return;
      }
      case 'complete-node': {
        const node = nodeById(id);
        const data = await api(`/life/nodes/${id}/complete`, { method: 'POST' });
        applyTree(data);
        await refresh();
        const awarded = data.awarded;
        toast(awarded
          ? `完成「${node ? node.title : ''}」，+${awarded.points} ${TRACK_LABELS[awarded.track]}积分`
          : `已完成「${node ? node.title : ''}」`);
        return;
      }
      case 'reopen-node': {
        const data = await api(`/life/nodes/${id}/reopen`, { method: 'POST' });
        applyTree(data);
        await refresh();
        toast('已撤销完成，对应积分已收回');
        return;
      }
      case 'schedule-node':
        await scheduleNode(id);
        return;
      case 'toggle-done': {
        const itemId = button.dataset.itemId;
        const item = (state.day ? state.day.items : []).find((entry) => entry.id === itemId);
        if (!item) return;
        const next = !item.doneAt;
        const data = await api(`/life/day/${encodeURIComponent(state.date)}/items/${itemId}/done`, {
          method: 'POST',
          body: { done: next },
        });
        applyDay(data);
        applyTree(data);
        renderAll();
        if (next) {
          const awarded = data.awarded;
          toast(awarded
            ? `完成「${item.title}」，+${awarded.points} ${TRACK_LABELS[awarded.track]}积分`
            : `已完成「${item.title}」`);
        } else {
          toast(`已撤销「${item.title}」`);
        }
        return;
      }
      case 'remove-item': {
        const itemId = button.dataset.itemId;
        const item = dayItemById(itemId);
        const data = await api(`/life/day/${encodeURIComponent(state.date)}/items/${itemId}`, { method: 'DELETE' });
        applyDay(data);
        applyTree(data);
        renderAll();
        toast(item && item.carriedFrom ? '已移出清单，不再顺延' : '已移出清单');
        return;
      }
      case 'open-picker':
        openPicker();
        return;
      case 'picker-add':
        await scheduleNode(id);
        return;
      case 'picker-new':
        closeModal('pickerModal');
        openNodeModal({ mode: 'create', kind: 'task', track: state.lastTrack, fromPicker: true });
        return;
      case 'new-reward':
        openRewardModal({ mode: 'create', track: button.dataset.track });
        return;
      case 'edit-reward':
        openRewardModal({ mode: 'edit', rewardId: id });
        return;
      case 'delete-reward': {
        const reward = state.shop ? state.shop.rewards.find((item) => item.id === id) : null;
        if (!reward) return;
        const ok = await confirmDialog('删除奖励', `确定删除「${reward.title}」？已有兑换记录保留。`, '删除');
        if (!ok) return;
        await api(`/life/rewards/${id}`, { method: 'DELETE' });
        closeModal('rewardModal');
        await loadShop();
        renderWallet();
        renderShop();
        toast('已删除');
        return;
      }
      case 'redeem': {
        const reward = state.shop ? state.shop.rewards.find((item) => item.id === id) : null;
        if (!reward) return;
        const ok = await confirmDialog(
          '兑换奖励',
          `消耗 ${reward.cost} ${TRACK_LABELS[reward.track]}积分兑换「${reward.title}」？`,
          '确认兑换',
          false
        );
        if (!ok) return;
        const data = await api(`/life/rewards/${id}/redeem`, { method: 'POST' });
        state.wallet = data.wallet;
        await loadShop();
        renderWallet();
        renderShop();
        toast(`已兑换：${reward.title}`);
        return;
      }
      case 'fulfill': {
        await api(`/life/redemptions/${id}/fulfill`, {
          method: 'POST',
          body: { fulfilled: button.dataset.fulfilled === '1' },
        });
        await loadShop();
        renderShop();
        toast(button.dataset.fulfilled === '1' ? '已标记兑现' : '已撤销兑现');
        return;
      }
      case 'close-modal':
        closeModal(button.dataset.modal);
        return;
      case 'confirm-yes':
        settleConfirm(true);
        return;
      case 'confirm-no':
        settleConfirm(false);
        return;
      default:
        return;
    }
  }

  // ---------- 事件绑定 ----------
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    handleAction(button.dataset.action, button).catch((error) => toast(userErrorMessage(error), true));
  });

  // 支持主线汇总卡片键盘回车/空格触发
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target && event.target.closest ? event.target.closest('.line-card.clickable[data-action]') : null;
    if (!card) return;
    event.preventDefault();
    handleAction(card.dataset.action, card).catch((error) => toast(userErrorMessage(error), true));
  });

  document.addEventListener('submit', (event) => {
    const insertForm = event.target && event.target.closest ? event.target.closest('.insert-form') : null;
    if (insertForm) {
      event.preventDefault();
      submitInsert(insertForm).catch((error) => toast(userErrorMessage(error), true));
      return;
    }
    const dailyForm = event.target && event.target.closest ? event.target.closest('.daily-quick-form') : null;
    if (dailyForm) {
      event.preventDefault();
      submitDailyQuick(dailyForm).catch((error) => toast(userErrorMessage(error), true));
    }
  });

  document.addEventListener('input', (event) => {
    const target = event.target;
    if (!target || !target.classList) return;
    if (target.classList.contains('insert-input') && state.insert) {
      state.insert.draft = target.value;
    } else if (target.classList.contains('insert-points') && state.insert) {
      state.insert.points = target.value;
      state.insert.pointsTouched = true;
    } else if (target.classList.contains('daily-quick-title')) {
      state.dailyQuick.title = target.value;
    } else if (target.classList.contains('daily-quick-points')) {
      state.dailyQuick.points = target.value;
    }
  });

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (target && target.classList && target.classList.contains('daily-quick-repeat')) {
      state.dailyQuick.daily = target.checked;
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!el('confirmModal').classList.contains('hidden')) settleConfirm(false);
    else if (!el('nodeModal').classList.contains('hidden')) closeModal('nodeModal');
    else if (!el('rewardModal').classList.contains('hidden')) closeModal('rewardModal');
    else if (!el('pickerModal').classList.contains('hidden')) closeModal('pickerModal');
    else if (state.insert) {
      const nodeId = state.insert.nodeId;
      state.insert = null;
      renderAll();
      focusInsertToggle(nodeId);
    }
  });

  for (const modalId of MODAL_IDS) {
    el(modalId).addEventListener('click', (event) => {
      if (event.target !== el(modalId)) return;
      if (modalId === 'confirmModal') settleConfirm(false);
      else closeModal(modalId);
    });
  }

  el('tabBar').addEventListener('keydown', (event) => {
    const moves = { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    const index = TABS.findIndex((tab) => tab.id === state.tab);
    const next = move === 'first' ? 0
      : move === 'last' ? TABS.length - 1
        : (index + move + TABS.length) % TABS.length;
    if (next === index) return;
    handleAction('switch-tab', { dataset: { tab: TABS[next].id } })
      .then(() => el(`tab-${TABS[next].id}`).focus())
      .catch((error) => toast(userErrorMessage(error), true));
  });

  el('dateInput').addEventListener('change', (event) => {
    const value = event.target.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      event.target.value = state.date;
      return;
    }
    state.date = value;
    loadDay().then(renderAll).catch((error) => toast(userErrorMessage(error), true));
  });

  el('nodeTrack').addEventListener('change', () => {
    const track = el('nodeTrack').value;
    fillParentSelect(track, '');
    state.nodeModal.pointsTouched = false;
    syncNodeForm();
  });
  el('nodeParent').addEventListener('change', () => {
    state.nodeModal.pointsTouched = false;
    syncNodeForm();
  });
  el('nodeKind').addEventListener('change', syncNodeForm);
  el('nodeRepeat').addEventListener('change', syncNodeForm);
  el('nodePoints').addEventListener('input', () => { state.nodeModal.pointsTouched = true; });
  el('nodeForm').addEventListener('submit', submitNodeForm);
  el('nodeDeleteBtn').addEventListener('click', () => {
    const modal = state.nodeModal;
    if (modal && modal.mode === 'edit') deleteNode(modal.nodeId, modal.node).catch((error) => toast(userErrorMessage(error), true));
  });

  el('pickerSearch').addEventListener('input', renderPicker);
  el('rewardForm').addEventListener('submit', submitRewardForm);
  el('rewardDeleteBtn').addEventListener('click', () => {
    const modal = state.rewardModal;
    if (!modal || modal.mode !== 'edit') return;
    handleAction('delete-reward', { dataset: { id: modal.rewardId } }).catch((error) => toast(userErrorMessage(error), true));
  });

  // ---------- 启动 ----------
  async function bootstrap() {
    try {
      const me = await api('/auth/me');
      if (!me.loggedIn) {
        el('whoami').textContent = '当前未登录';
        el('authGate').classList.remove('hidden');
        el('lifeApp').classList.add('hidden');
        return;
      }
      state.user = me.user;
      el('whoami').textContent = `当前用户：${me.user.username}`;
      el('authGate').classList.add('hidden');
      el('lifeApp').classList.remove('hidden');
      await refresh();
    } catch (error) {
      el('whoami').textContent = '连接失败';
      el('authGate').classList.remove('hidden');
      el('lifeApp').classList.add('hidden');
      toast(userErrorMessage(error), true);
    }
  }

  bootstrap();
})();
