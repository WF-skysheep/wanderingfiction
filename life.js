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

  let lifeRevision = 0;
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
          error.status = response.status;
          throw error;
        }
        if (path.startsWith('/life/') && options.method && options.method !== 'GET') lifeRevision += 1;
        return data;
      } catch (error) {
        if (error.responseReceived) throw error;
        if (options.method && options.method !== 'GET' && !options.body?.requestKey) {
          throw new Error('未收到保存结果，请刷新核对后再操作');
        }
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

  function diffDays(laterKey, earlierKey) {
    return Math.round((Date.parse(`${laterKey}T00:00:00Z`) - Date.parse(`${earlierKey}T00:00:00Z`)) / 86400000);
  }

  function nextMondayFrom(dateKey) {
    const weekday = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
    return addDays(dateKey, weekday === 0 ? 1 : 8 - weekday);
  }

  function relativeDateLabel(dateKey) {
    const today = shanghaiDate();
    if (dateKey === today) return '今天';
    if (dateKey === addDays(today, 1)) return '明天';
    if (dateKey === addDays(today, 2)) return '后天';
    return shortDate(dateKey);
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
    hideToast();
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
    if (busy && !button.disabled) button.dataset.idleText = button.textContent;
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
    dayError: '',
    shop: null,
    shopError: '',
    collapsed: new Set(),
    doneFoldOpen: new Set(),
    lastTrack: 'main',
    nodeModal: null,
    rewardModal: null,
    rescheduleModal: null,
    insert: null,
    dailyQuick: { title: '', points: '10', daily: false, busy: false },
    yesterdayDailyOpen: false,
    dismissedYesterdayDaily: new Set(),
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

  function isOngoingGoal(node) {
    return Boolean(node && node.kind === 'goal' && node.isOngoing);
  }

  function hasOngoingChildNode(nodeId) {
    return state.nodes.some((node) => node.parentId === nodeId && isOngoingGoal(node));
  }

  function canContainOngoing(parent) {
    return !parent || isOngoingGoal(parent);
  }

  function hasInsertInSubtree(nodeId) {
    if (!state.insert) return false;
    let cursor = nodeById(state.insert.nodeId);
    let guard = 0;
    while (cursor && guard < 64) {
      if (cursor.id === nodeId) return true;
      cursor = cursor.parentId ? nodeById(cursor.parentId) : null;
      guard += 1;
    }
    return false;
  }

  function siblingsOf(node) {
    return node.parentId ? childrenOf(node.parentId) : rootsOf(node.track);
  }

  function insertOptions(node) {
    const isMainRoot = node.track === 'main' && !node.parentId;
    const parent = node.parentId ? nodeById(node.parentId) : null;
    const canAddSibling = !isMainRoot && (!parent || parent.status === 'active');
    const parentAllowsOngoing = canContainOngoing(parent);
    const ongoing = isOngoingGoal(node);
    const options = [];
    if (node.kind === 'goal' && node.status === 'active') {
      options.push({ place: 'inside', kind: 'task', isOngoing: false, label: '＋子事情' });
      options.push({ place: 'inside', kind: 'goal', isOngoing: false, label: '＋阶段目标' });
      if (ongoing) {
        options.push({ place: 'inside', kind: 'goal', isOngoing: true, label: '＋长期目标' });
      }
    }
    if (canAddSibling) {
      if (ongoing && parentAllowsOngoing) {
        options.push({ place: 'before', kind: 'goal', isOngoing: true, label: '↑上方长期目标' });
        options.push({ place: 'after', kind: 'goal', isOngoing: true, label: '↓下方长期目标' });
      } else {
        options.push({ place: 'before', kind: 'goal', isOngoing: false, label: '↑上方阶段目标' });
        options.push({ place: 'after', kind: 'goal', isOngoing: false, label: '↓下方阶段目标' });
      }
    }
    if (canAddSibling && node.kind === 'task' && node.status === 'active') {
      options.push({ place: 'before', kind: 'task', isOngoing: false, label: '↑上方事情' });
      options.push({ place: 'after', kind: 'task', isOngoing: false, label: '↓下方事情' });
    }
    if (ongoing) {
      options.push({ place: 'wrap', kind: 'goal', isOngoing: true, label: '⤴套上层长期目标' });
    } else {
      if (parentAllowsOngoing) {
        options.push({ place: 'wrap', kind: 'goal', isOngoing: true, label: '⤴套上层长期目标' });
      }
      options.push({ place: 'wrap', kind: 'goal', isOngoing: false, label: '⤴套上层阶段目标' });
    }
    return options;
  }

  function defaultInsertOption(options) {
    return options.find((option) => option.place === 'inside' && option.kind === 'task')
      || options.find((option) => option.place === 'inside')
      || options[0];
  }

  function defaultPointsForInsert(node, place) {
    if (place === 'inside') return node && !isOngoingGoal(node) ? Number(node.points || 0) : 10;
    const parent = node && node.parentId ? nodeById(node.parentId) : null;
    return parent && !isOngoingGoal(parent) ? Number(parent.points || 0) : 10;
  }

  function insertPlaceholder(option, node) {
    if (option.place === 'wrap') {
      return option.isOngoing
        ? `新上层长期目标名称（包裹「${node.title}」）`
        : `新上层阶段目标名称（包裹「${node.title}」）`;
    }
    if (option.kind === 'goal') {
      return option.isOngoing ? '长期目标名称（无终点，持续累计积分）' : '阶段目标名称';
    }
    return '具体事情（自动加入今日清单）';
  }

  function renderInsertPanel(node) {
    const options = insertOptions(node);
    if (!options.length) return '';
    const current = state.insert;
    const selected = options.find((option) =>
      option.place === current.place && option.kind === current.kind && Boolean(option.isOngoing) === Boolean(current.isOngoing)
    ) || defaultInsertOption(options);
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
            const active = option.place === selected.place
              && option.kind === selected.kind
              && Boolean(option.isOngoing) === Boolean(selected.isOngoing);
            return `<button class="insert-place ${active ? 'active' : ''}" type="button" aria-pressed="${active}" data-action="insert-place" data-place="${option.place}" data-kind="${option.kind}" data-ongoing="${option.isOngoing ? '1' : '0'}">${option.label}</button>`;
          }).join('')}
        </div>
        <form class="insert-form" data-node-id="${node.id}">
          <input class="insert-input" type="text" maxlength="120" autocomplete="off" aria-label="名称"
            placeholder="${escapeHtml(insertPlaceholder(selected, node))}" value="${escapeHtml(current.draft || '')}">
          <input class="insert-points ${selected.isOngoing ? 'hidden' : ''}" type="number" min="0" max="100000" step="1" aria-label="积分"
            title="完成积分" placeholder="积分" value="${escapeHtml(current.points ?? defaultPointsForInsert(node, selected.place))}" ${selected.isOngoing ? 'disabled' : ''}>
          <button class="small" type="submit">创建</button>
          <button class="small ghost" type="button" data-action="insert-detail">详细</button>
          <button class="small link" type="button" data-action="insert-cancel">取消</button>
        </form>
      </div>`;
  }

  async function createNodeAt({ place, kind, isOngoing = false, anchor, title, description = '', points, repeat = 'once', isRoutine = false, planDate = '' }) {
    if (place === 'wrap') {
      const data = await api(`/life/nodes/${anchor.id}/wrap`, {
        method: 'POST',
        body: { title, description, isOngoing: Boolean(isOngoing), points: isOngoing ? 0 : points },
      });
      applyTree(data);
      return { id: data.id, kind: 'goal', isOngoing: Boolean(isOngoing), scheduled: false, planDate: '', isRoutine: false, wrapped: anchor };
    }
    const body = { title, description, kind, isOngoing: kind === 'goal' ? Boolean(isOngoing) : false, points: isOngoing ? 0 : points, repeat };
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
      isOngoing: kind === 'goal' && Boolean(isOngoing),
      scheduled: Boolean(data.scheduled),
      planDate: data.planDate || '',
      isRoutine: Boolean(isRoutine),
      wrapped: null,
    };
  }

  function creationMessage(result) {
    if (result.wrapped) {
      return `已为「${result.wrapped.title}」套上层${result.isOngoing ? '长期目标' : '阶段目标'}`;
    }
    if (result.kind === 'goal') return result.isOngoing ? '长期目标已创建' : '阶段目标已创建';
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
    const isOngoing = Boolean(insert.isOngoing);
    const pointsRaw = !isOngoing && pointsInput ? pointsInput.value.trim() : '';
    const button = form.querySelector('button[type="submit"]');
    insert.busy = true;
    setBusy(button, true, '创建中...');
    try {
      const result = await createNodeAt({
        place,
        kind,
        isOngoing,
        anchor,
        title,
        points: isOngoing ? 0 : (pointsRaw === '' ? undefined : pointsRaw),
      });
      state.lastTrack = anchor.track;
      if (place === 'inside' && !treeFiltering(anchor.track)) state.collapsed.delete(anchor.id);
      if (
        state.insert === insert
        && insert.draft.trim() === title
        && insert.place === place
        && insert.kind === kind
        && Boolean(insert.isOngoing) === isOngoing
      ) {
        if (place === 'wrap') state.insert = null;
        else insert.draft = '';
      }
      await refresh();
      toast(creationMessage(result));
      if (state.insert === insert && state.tab === anchor.track && document.activeElement === document.body) {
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
    if (quick.busy || !state.day) return;
    const date = state.day.date;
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
      await writeDay(date, '/daily', 'POST', { title, description: '', points, repeat });
      if (state.day?.date === date) resetDayFilters();
      if (quick.title.trim() === title) quick.title = '';
      toast(repeat === 'daily' ? '已添加为每日重复日常' : `已加入 ${shortDate(date)} 日常`);
    } finally {
      quick.busy = false;
      renderAll();
    }
    if (state.dailyQuick === quick && state.tab === 'day' && document.activeElement === document.body && !focusRoom.open) {
      document.querySelector('.daily-quick-title')?.focus();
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

  // ---------- 读取 ----------
  let treeRequest = 0;
  async function loadTree() {
    const request = ++treeRequest;
    const revision = lifeRevision;
    const data = await api('/life/tree');
    if (request !== treeRequest || revision !== lifeRevision) return;
    applyTree(data);
  }

  let dayRequest = 0;
  async function loadDay() {
    const date = state.date;
    const request = ++dayRequest;
    try {
      const data = await api(`/life/day/${date}`);
      if (request !== dayRequest) return false;
      if (data.day?.date !== date) throw new Error('清单日期不符，请重试');
      state.day = data.day;
      state.dayError = '';
    } catch (error) {
      if (request !== dayRequest) return false;
      state.day = null;
      state.dayError = userErrorMessage(error);
    }
    return true;
  }

  const quickDrafts = new Map();
  async function selectDate(date) {
    const input = el('dateInput');
    if (!date || date < input.min || date > input.max) {
      input.value = state.date;
      return;
    }
    if (date !== state.date) {
      hideToast();
      resetDayFilters();
      if (state.dailyQuick.title || state.dailyQuick.busy) quickDrafts.set(state.date, state.dailyQuick);
      else quickDrafts.delete(state.date);
      state.dailyQuick = quickDrafts.get(date) || { ...state.dailyQuick, title: '', busy: false };
      quickDrafts.delete(date);
      closeModal('pickerModal');
      closeModal('rescheduleModal');
      state.yesterdayDailyOpen = false;
      if (state.nodeModal?.date) closeModal('nodeModal');
    }
    state.date = date;
    state.day = null;
    state.dayError = '';
    renderAll();
    if (await loadDay()) renderAll();
  }

  async function writeDay(date, path, method, body) {
    const request = ++dayRequest;
    const data = await api(`/life/day/${date}${path}`, { method, body });
    if (request === dayRequest && data.day?.date === state.date) {
      state.day = data.day;
      applyTree(data);
      if (state.tab === 'shop') await loadShop();
    } else {
      // 顺延与每日重复可能影响新日期；重新读取，不能套用原日的写响应。
      await refresh();
    }
    return data;
  }

  let shopRequest = 0;
  async function loadShop() {
    const request = ++shopRequest;
    const revision = lifeRevision;
    try {
      const data = await api('/life/shop');
      if (request !== shopRequest) return;
      // 读取期间有写入时，需取同一时刻的余额、库存与明细。
      if (revision !== lifeRevision) return loadShop();
      state.shop = data;
      state.shopError = '';
      state.wallet = data.wallet;
      renderWallet();
      renderTabs();
      renderShop();
    } catch (error) {
      if (request !== shopRequest) return;
      if (revision !== lifeRevision) return loadShop();
      state.shopError = userErrorMessage(error);
      renderTabs();
      renderShop();
    }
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
    for (const node of document.querySelectorAll('#walletBar [data-count-to], #mainLine [data-count-to]')) {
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
    const earnedPrefix = state.date === shanghaiDate() ? '今日' : shortDate(state.date);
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
    el('walletBar').innerHTML = items;
    el('mainLine').innerHTML = mainLine;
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
      if (!state.shop || state.shopError) return '';
      const ready = state.shop.rewards.filter((reward) =>
        reward.isActive
        && (reward.stock === null || reward.stock > 0)
        && state.wallet[reward.track] >= reward.cost).length;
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
        data-action="switch-tab" data-tab="${tab.id}">${ICONS[tab.id]}<span class="tab-label">${tab.id === 'day' && state.date !== shanghaiDate() ? '每日清单' : tab.label}</span>${count ? `<span class="tab-count">${count}</span>` : ''}</button>`;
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
    const ongoing = isOngoingGoal(node);
    const insertLabel = insertOpen ? '收起' : ongoing ? '＋安排事情' : '＋插入';
    buttons.push(`<button class="small ${insertOpen || ongoing ? 'soft' : 'ghost'}" type="button" data-action="toggle-insert" data-id="${node.id}" aria-expanded="${insertOpen}">${insertLabel}</button>`);
    if (node.kind === 'goal' && !ongoing && node.status === 'active') {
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
        buttons.push(`<button class="small soft" type="button" data-action="schedule-node" data-id="${node.id}" ${state.day ? '' : 'disabled'}>${scheduleLabel()}</button>`);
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

  function renderNode(node, view) {
    const kids = view.children.get(node.id) || [];
    const collapsed = !view.filtered && state.collapsed.has(node.id);
    const contextOnly = view.filtered && !view.matches.has(node.id);
    const insertOpen = Boolean(state.insert && state.insert.nodeId === node.id);
    const done = node.status === 'completed';
    const ongoing = isOngoingGoal(node);
    const earned = ongoing || (node.kind === 'goal' && node.childCount > 0)
      ? `<div class="node-earned ${ongoing ? 'ongoing' : ''}"><span>已获得</span><b>${earnedOf(node)}</b><i>分</i></div>`
      : '';
    const chips = [
      !ongoing ? `<span class="chip points">${node.points} 分</span>` : '',
      node.repeat === 'daily'
        ? (node.isRoutine ? '<span class="chip">每日固定</span>' : '<span class="chip">可重复</span>')
        : '',
      done ? '<span class="chip done">已完成</span>' : '',
      node.readyToClaim ? '<span class="chip done">可领取</span>' : '',
    ].join('');

    let descendants = '';
    if (!collapsed && kids.length) {
      if (ongoing && !view.filtered) {
        const activeKids = kids.filter((kid) => kid.status !== 'completed');
        const doneKids = kids.filter((kid) => kid.status === 'completed');
        const parts = activeKids.map((kid) => renderNode(kid, view));
        if (doneKids.length) {
          const donePoints = doneKids.reduce((sum, kid) => sum + earnedOf(kid), 0);
          const foldOpen = state.doneFoldOpen.has(node.id) || doneKids.some((kid) => hasInsertInSubtree(kid.id));
          parts.push(`
            <details class="done-fold" data-done-fold="${node.id}" ${foldOpen ? 'open' : ''}>
              <summary class="done-fold-summary">
                <span>已完成 <b>${doneKids.length}</b> 项</span>
                ${donePoints > 0 ? `<small>+${donePoints} 分</small>` : ''}
              </summary>
              <div class="done-fold-list">${doneKids.map((kid) => renderNode(kid, view)).join('')}</div>
            </details>`);
        }
        descendants = `<div class="node-children">${parts.join('')}</div>`;
      } else {
        descendants = `<div class="node-children">${kids.map((kid) => renderNode(kid, view)).join('')}</div>`;
      }
    }

    if (contextOnly) {
      return `<div class="node tree-context" data-track="${node.track}" data-depth="${node.depth || 0}">
        <div class="tree-context-label">上级 · ${escapeHtml(node.title)}</div>${descendants}
      </div>`;
    }
    const toggle = !view.filtered && kids.length
      ? `<button class="node-toggle" type="button" data-action="toggle-node" data-id="${node.id}"
          aria-expanded="${!collapsed}" aria-label="${collapsed ? '展开' : '收起'} ${escapeHtml(node.title)}">${collapsed ? '▸' : '▾'}</button>`
      : '';
    const kindLabel = ongoing ? '长期目标' : node.kind === 'goal' ? '阶段目标' : '事情';
    return `
      <div class="node ${done ? 'done' : ''}" data-track="${node.track}" data-kind="${node.kind}" data-ongoing="${ongoing ? '1' : '0'}" data-depth="${node.depth || 0}" data-node-id="${node.id}">
        <div class="node-row">
          ${toggle}
          <div class="node-main">
            <div class="node-title-line">
              <span class="node-kind ${ongoing ? 'ongoing' : ''}">${kindLabel}</span>
              <strong class="node-title">${escapeHtml(node.title)}</strong>
              ${chips}
            </div>
            ${node.description ? `<p class="node-desc">${escapeHtml(node.description)}</p>` : ''}
            ${earned}
          </div>
          <div class="node-actions">${nodeActions(node, view.scheduled)}</div>
        </div>
        ${insertOpen ? renderInsertPanel(node) : ''}
        ${descendants}
      </div>`;
  }

  function collapsibleIdsOf(track) {
    return state.nodes
      .filter((node) => node.track === track && node.childCount > 0)
      .map((node) => node.id);
  }

  // 两棵树各自保存查找条件。筛选时展开匹配路径，不改动手动折叠的节点。
  const treeFilters = {};
  for (const track of TREE_TRACKS) {
    const tools = el(`tree-tools-${track}`);
    const input = tools.querySelector('input');
    const filter = treeFilters[track] = { tools, input, mode: 'all' };
    input.addEventListener('input', () => renderTrack(track));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') event.stopPropagation();
    });
    tools.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-tree-reset')) {
        input.value = '';
        input.focus();
      }
      filter.mode = button.dataset.treeFilter || 'all';
      renderTrack(track);
    });
  }

  function treeFiltering(track) {
    const { input, mode } = treeFilters[track];
    return mode !== 'all' || Boolean(input.value.trim());
  }

  function buildTreeView(track) {
    const { input, mode } = treeFilters[track];
    const query = input.value.trim().toLowerCase();
    const children = new Map();
    const matches = new Set();
    for (const node of state.nodes) {
      if (node.track !== track) continue;
      if (!children.has(node.parentId)) children.set(node.parentId, []);
      children.get(node.parentId).push(node);
    }
    const filtered = treeFiltering(track);
    // 每层只遍历一次。匹配上级名称时，子树仍按所选状态过滤。
    function keep(node, parentMatch) {
      const titleMatch = parentMatch || node.title.toLowerCase().includes(query);
      const textMatch = titleMatch || (node.description || '').toLowerCase().includes(query);
      const statusMatch = mode === 'all' || (mode === 'ready' ? node.readyToClaim : node.status === 'active');
      if (textMatch && statusMatch) matches.add(node.id);
      const kids = children.get(node.id);
      if (kids) children.set(node.id, kids.filter((kid) => keep(kid, titleMatch)));
      return matches.has(node.id) || Boolean(children.get(node.id)?.length);
    }
    const roots = children.get(null) || [];
    return {
      roots: filtered ? roots.filter((root) => keep(root, false)) : roots,
      children, matches, filtered, scheduled: scheduledNodeIds(),
    };
  }

  function renderTrack(track) {
    const host = el(`tree-${track}`);
    const { tools, mode } = treeFilters[track];
    const view = buildTreeView(track);
    const { roots, filtered, matches } = view;
    tools.classList.toggle('hidden', !filtered && !roots.length);
    for (const button of tools.querySelectorAll('[data-tree-filter]')) {
      button.setAttribute('aria-pressed', String(button.dataset.treeFilter === mode));
    }
    tools.querySelector('[data-tree-reset]').classList.toggle('hidden', !filtered);
    tools.querySelector('[role="status"]').textContent = !filtered ? ''
      : matches.size ? `找到 ${matches.size} 项` : '没有匹配的项目';
    const toggleBtn = el(track === 'main' ? 'toggleAllMainBtn' : 'toggleAllSideBtn');
    const collapsible = collapsibleIdsOf(track);
    if (toggleBtn) {
      toggleBtn.classList.toggle('hidden', filtered || collapsible.length === 0);
      const anyExpanded = collapsible.some((id) => !state.collapsed.has(id));
      toggleBtn.textContent = anyExpanded ? '全部收起' : '全部展开';
    }
    if (filtered && !roots.length) {
      host.replaceChildren();
      return;
    }
    if (!roots.length) {
      host.innerHTML = `
        <div class="empty">
          <span>${EMPTY_TRACK[track].text}</span>
          <button type="button" data-action="add-root" data-track="${track}">${EMPTY_TRACK[track].button}</button>
        </div>`;
      return;
    }
    host.innerHTML = roots.map((root) => renderNode(root, view)).join('');
  }

  const checking = new Set();
  const rescheduling = new Set();
  let triageBusy = false;

  function itemCanReschedule(item) {
    if (item.doneAt) return false;
    if (item.canReschedule !== undefined) return Boolean(item.canReschedule);
    return item.source === 'manual' && !(item.track === 'daily' && item.repeat === 'daily');
  }

  function yesterdayDismissKey(today = shanghaiDate()) {
    return state.user ? `wf:life:dismiss-ydaily:${state.user.id}:${today}` : '';
  }

  function loadDismissedYesterdayIds(today = shanghaiDate()) {
    const set = new Set();
    const prefix = `${today}:`;
    for (const token of state.dismissedYesterdayDaily) {
      if (token.startsWith(prefix)) set.add(token.slice(prefix.length));
    }
    const key = yesterdayDismissKey(today);
    if (!key) return set;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) parsed.forEach((id) => set.add(String(id)));
      }
    } catch {}
    return set;
  }

  function dismissYesterdayIds(ids, today = shanghaiDate()) {
    const set = loadDismissedYesterdayIds(today);
    for (const id of ids) {
      const clean = String(id);
      set.add(clean);
      state.dismissedYesterdayDaily.add(`${today}:${clean}`);
    }
    const key = yesterdayDismissKey(today);
    if (key) {
      try { window.localStorage.setItem(key, JSON.stringify([...set])); } catch {}
    }
  }

  function visibleYesterdayDaily(day = state.day) {
    const today = shanghaiDate();
    if (!day || day.date !== today) return [];
    const rows = Array.isArray(day.yesterdayDaily) ? day.yesterdayDaily : [];
    if (!rows.length) return [];
    const dismissed = loadDismissedYesterdayIds(today);
    return rows.filter((row) => !dismissed.has(row.id));
  }

  function renderDayTriage(day) {
    const host = el('dayTriage');
    const today = shanghaiDate();
    if (!day || day.date !== today) {
      host.innerHTML = '';
      host.classList.add('hidden');
      return;
    }
    const carried = day.items.filter((item) => item.carriedFrom && !item.doneAt);
    const ydaily = visibleYesterdayDaily(day);
    if (!carried.length && !ydaily.length) {
      state.yesterdayDailyOpen = false;
      host.innerHTML = '';
      host.classList.add('hidden');
      return;
    }
    const parts = [];
    if (carried.length) {
      const n = carried.length;
      const disabled = triageBusy ? 'disabled' : '';
      parts.push(`
        <div class="triage-bar carried-bar" data-triage="carried">
          <div class="triage-summary">
            <span class="triage-dot" aria-hidden="true"></span>
            <span>有 <b>${n}</b> 项历史顺延</span>
          </div>
          <div class="triage-actions">
            <button class="small soft" type="button" data-action="batch-carried-today" ${disabled}>${n > 1 ? '全部改到今天' : '改到今天'}</button>
            <button class="small ghost" type="button" data-action="batch-carried-tomorrow" ${disabled}>${n > 1 ? '全部推到明天' : '推到明天'}</button>
            <button class="small ghost" type="button" data-action="batch-carried-pick" ${disabled}>${n > 1 ? '批量改期…' : '改期…'}</button>
            <button class="small link" type="button" data-action="batch-carried-remove" ${disabled}>${n > 1 ? '全部移出' : '移出'}</button>
          </div>
        </div>`);
    }
    if (ydaily.length) {
      const m = ydaily.length;
      const disabled = triageBusy ? 'disabled' : '';
      parts.push(`
        <details class="triage-bar yesterday-bar" data-triage="yesterday-daily" ${state.yesterdayDailyOpen ? 'open' : ''}>
          <summary class="yesterday-summary">
            <span class="triage-dot daily" aria-hidden="true"></span>
            <span>昨日有 <b>${m}</b> 项未完成日常</span>
            <span class="yesterday-hint">查看 / 移到今天</span>
          </summary>
          <div class="yesterday-body">
            <div class="yesterday-list">
              ${ydaily.map((item) => `
                <div class="yesterday-row">
                  <div class="yesterday-row-main">
                    <strong>${escapeHtml(item.title)}</strong>
                    ${item.description ? `<span class="crumb">${escapeHtml(item.description)}</span>` : ''}
                  </div>
                  <span class="day-points">${item.points} 分</span>
                  <button class="small soft" type="button" data-action="pull-yesterday-one" data-item-id="${item.id}" ${triageBusy || rescheduling.has(item.id) ? 'disabled' : ''}>移到今天</button>
                </div>`).join('')}
            </div>
            <div class="yesterday-foot">
              <button class="small soft" type="button" data-action="pull-yesterday-all" ${disabled}>${m > 1 ? '全部移到今天' : '移到今天'}</button>
              <button class="small link" type="button" data-action="dismiss-yesterday-daily" ${disabled}>今日不再提示</button>
            </div>
          </div>
        </details>`);
    } else {
      state.yesterdayDailyOpen = false;
    }
    host.innerHTML = parts.join('');
    host.classList.remove('hidden');
  }

  function renderDayItem(item, isFuture) {
    const done = Boolean(item.doneAt);
    const daily = item.track === 'daily';
    const repeat = item.repeat === 'daily';
    const removable = !done && (!daily || repeat);
    const canReschedule = itemCanReschedule(item);
    const today = shanghaiDate();
    const tomorrow = addDays(today, 1);
    const maxDate = el('dateInput').max || '2100-12-31';
    const busy = checking.has(item.id) || rescheduling.has(item.id) || triageBusy;
    const carriedDays = item.carriedFrom
      ? Math.max(1, Number(item.carriedDays || diffDays(state.day.date, item.carriedFrom)))
      : 0;
    const carriedHtml = item.carriedFrom
      ? `<span class="crumb-carried">已顺延 ${carriedDays} 天（原 ${escapeHtml(shortDate(item.carriedFrom))}）</span>`
      : '';
    const repeatLabel = repeat ? (daily ? '每天' : item.source === 'routine' ? '每日固定' : '可重复') : '';
    const extraMeta = [
      repeatLabel,
      ...item.path,
    ].filter(Boolean).map(escapeHtml).join(' · ');
    const metaHtml = [carriedHtml, extraMeta].filter(Boolean).join(' · ');

    let rescheduleActions = '';
    if (canReschedule) {
      if (item.carriedFrom && state.day.date === today) {
        rescheduleActions = `
          <button class="small soft" type="button" data-action="quick-reschedule" data-item-id="${item.id}" data-target="${today}" ${busy ? 'disabled' : ''}>改到今天</button>
          <button class="small ghost" type="button" data-action="quick-reschedule" data-item-id="${item.id}" data-target="${tomorrow}" ${busy ? 'disabled' : ''}>推到明天</button>`;
      } else {
        const quickTarget = state.day.date === today
          ? { date: tomorrow, label: '推到明天' }
          : state.day.date < today
            ? { date: today, label: '移到今天' }
            : addDays(state.day.date, 1) <= maxDate
              ? { date: addDays(state.day.date, 1), label: '推迟一天' }
              : null;
        rescheduleActions = `
          ${quickTarget ? `<button class="small soft" type="button" data-action="quick-reschedule" data-item-id="${item.id}" data-target="${quickTarget.date}" ${busy ? 'disabled' : ''}>${quickTarget.label}</button>` : ''}
          ${!item.carriedFrom ? `<button class="small ghost" type="button" data-action="open-reschedule" data-item-id="${item.id}" ${busy ? 'disabled' : ''}>改期…</button>` : ''}`;
      }
    }

    return `
      <div class="day-item ${done ? 'done' : ''}" data-track="${item.track}" data-item-id="${item.id}">
        <button class="day-check" type="button" aria-pressed="${done}"
          aria-label="${done ? '撤销完成' : '标记完成'}：${escapeHtml(item.title)}"
          data-action="toggle-done" data-item-id="${item.id}" ${isFuture || busy ? 'disabled' : ''}>✓</button>
        <div class="day-item-main" data-points="${item.points} 分">
          <strong>${escapeHtml(item.title)}</strong>
          ${metaHtml ? `<span class="crumb">${metaHtml}</span>` : ''}
          ${item.description ? `<details class="day-note"><summary>备注</summary><p>${escapeHtml(item.description)}</p></details>` : ''}
        </div>
        <div class="day-item-side">
          <span class="day-points">${done ? '+' + item.earnedPoints : item.points} 分</span>
          ${!done && state.day.date === today ? `<button class="small ghost start-focus" type="button" data-action="focus" data-item-id="${item.id}" ${busy ? 'disabled' : ''}>${focusElapsed(item.id) ? '继续专注' : '专注'}</button>` : ''}
          ${!done && item.carriedFrom && canReschedule ? `<button class="small ghost item-reschedule-inline" type="button" data-action="open-reschedule" data-item-id="${item.id}" ${busy ? 'disabled' : ''}>改期</button>` : ''}
          <button class="small link more-item" type="button" data-action="more-item" aria-label="更多操作：${escapeHtml(item.title)}" aria-expanded="false">•••</button>
        </div>
        <div class="item-actions hidden">
          ${rescheduleActions}
          ${removable ? `<button class="small ghost" type="button" data-action="remove-item" data-item-id="${item.id}" ${busy ? 'disabled' : ''}>${item.carriedFrom ? '移出并停止顺延' : '移出当天'}</button>` : ''}
          <button class="small ghost" type="button" data-action="${daily ? 'edit-daily' : 'edit-node'}" data-id="${item.nodeId}" data-item-id="${item.id}">编辑</button>
          ${daily ? `<button class="small danger" type="button" data-action="delete-daily" data-item-id="${item.id}" ${busy ? 'disabled' : ''}>${repeat ? '删除整个日常' : '删除'}</button>` : ''}
        </div>
      </div>`;
  }

  const smallAgenda = window.matchMedia('(max-width: 940px)');
  function placeWeek() {
    const strip = el('weekStrip');
    if (smallAgenda.matches) el('quickAdd').before(strip);
    else el('dayCredits').before(strip);
  }
  smallAgenda.addEventListener('change', placeWeek);
  placeWeek();
  el('toggleWeek').onclick = () => {
    const button = el('toggleWeek');
    button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
  };
  el('toggleSearch').onclick = () => {
    const button = el('toggleSearch');
    const opening = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(opening));
    if (opening) el('daySearch').focus();
    else {
      el('daySearch').value = '';
      renderDayList();
    }
  };

  function renderWeek(day) {
    const date = state.date;
    const monday = addDays(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7));
    const points = new Map((day?.week || []).map(row => [row.date, row.points]));
    const max = Math.max(1, ...points.values());
    const total = [...points.values()].reduce((sum, value) => sum + value, 0);
    const today = shanghaiDate();
    const field = el('dateInput');
    const days = Array.from('一二三四五六日', (weekday, i) => {
      const key = addDays(monday, i);
      const value = points.get(key) || 0;
      return `<button type="button" data-action="pick-date" data-date="${key}"
        aria-pressed="${date === key}" ${key === today ? 'aria-current="date"' : ''}
        ${key < field.min || key > field.max ? 'disabled' : ''}
        aria-label="${formatDateLabel(key)}${day ? '，入账 ' + value + ' 分' : ''}">
        <span>${key === today ? '今' : weekday}</span><b>${Number(key.slice(-2))}</b>
        <i style="--fill:${100 * value / max}%"></i>
        <small>${value ? '+' + value : '–'}</small>
      </button>`;
    });
    el('weekStrip').innerHTML = `
      <div class="week-label">
        <span>周入账 <b>${day ? '+' + total : '…'}</b></span>
        <button type="button" class="small link" data-action="shift-date" data-days="-7" ${addDays(date,-7) < field.min ? 'disabled' : ''}>上周</button>
        <button type="button" class="small link" data-action="shift-date" data-days="7" ${addDays(date,7) > field.max ? 'disabled' : ''}>下周</button>
      </div>
      <div class="week-days">${days.join('')}</div>`;
  }

  function renderSummary(day) {
    const total = day.items.length;
    const done = day.items.filter(item => item.doneAt).length;
    const claimable = state.date === shanghaiDate() ? state.nodes.filter(node => node.readyToClaim) : [];
    const rings = TRACKS.map((track, i) => {
      const summary = day.summary[track];
      const progress = summary.total ? summary.done / summary.total * 100 : 0;
      return `<g data-track="${track}">
        <circle cx="80" cy="80" r="${72 - i * 12}" />
        ${progress ? `<circle class="ring-value" cx="80" cy="80" r="${72 - i * 12}" pathLength="100" stroke-dasharray="${progress} 100" />` : ''}
      </g>`;
    }).join('');
    el('daySummary').innerHTML = `
      <div class="day-dial">
        <svg viewBox="0 0 160 160" aria-hidden="true">${rings}</svg>
        <div><b>${done}<span> / ${total}</span></b>${total && done === total ? '全部完成' : '已完成'}</div>
      </div>
      <div class="day-stats">${TRACKS.map(track => {
        const summary = day.summary[track];
        return `<div data-track="${track}"><i></i>${TRACK_LABELS[track]}<b>${summary.done} / ${summary.total}</b></div>`;
      }).join('')}</div>
      ${claimable.length ? `<details class="ready-goals" open>
        <summary>${claimable.length} 个目标可领取</summary>
        ${claimable.map(node => `<div class="credit" data-track="${node.track}">
          <span>${TRACK_LABELS[node.track]}</span><strong>${escapeHtml(node.title)}</strong>
          <button type="button" class="small soft" data-action="complete-node" data-id="${node.id}">${node.points ? '领取 ' + node.points + ' 分' : '完成目标'}</button>
        </div>`).join('')}
      </details>` : ''}`;
    const credits = day.credits || [];
    const points = TRACKS.reduce((sum, track) => sum + day.earned[track], 0);
    el('dayCredits').innerHTML = `
      <h3>当日入账 <b>+${points} 分</b></h3>
      ${credits.length ? `<div class="history-scroll">${credits.map(row => `
        <div class="credit" data-track="${row.track}">
          <span>${TRACK_LABELS[row.track]}${row.reason === 'goal' ? '目标' : ''}</span>
          <strong>${escapeHtml(row.title)}</strong><b>+${row.delta}</b>
        </div>`).join('')}</div>` : `<p class="muted">${day.isFuture ? '到当天即可完成任务' : '当天暂无积分入账'}</p>`}`;
  }

  let dayFilter = 'all';
  function resetDayFilters() {
    dayFilter = 'all';
    el('daySearch').value = '';
  }

  function renderDayList() {
    const day = state.day;
    if (!day) return;
    const query = el('daySearch').value.trim().toLowerCase();
    const filters = {
      all: ['全部', () => true],
      pending: ['待办', item => !item.doneAt],
      done: ['已完成', item => item.doneAt],
      carried: ['顺延', item => item.carriedFrom && !item.doneAt],
    };
    const items = day.items.filter(item => !query ||
      [item.title, item.description, ...item.path].join(' ').toLowerCase().includes(query));
    if (dayFilter === 'carried' && !query && !day.items.some(filters.carried[1])) {
      dayFilter = 'all';
    }
    el('dayFilters').innerHTML = Object.entries(filters).map(([key, [label, match]]) => {
      const count = items.filter(match).length;
      if (key === 'carried' && !count && dayFilter !== key) return '';
      return `<button type="button" data-action="day-filter" data-filter="${key}" aria-pressed="${key === dayFilter}">${label} <small>${count}</small></button>`;
    }).join('');
    const list = items.filter(filters[dayFilter][1]);
    const groups = TRACKS.map(track => {
      const rows = list.filter(item => item.track === track);
      if (!rows.length) return '';
      rows.sort((a, b) => Number(Boolean(a.doneAt)) - Number(Boolean(b.doneAt)));
      return `<section class="day-group" data-track="${track}">
        <div class="day-group-head"><h3>${TRACK_LABELS[track]}<span>${rows.length}</span></h3></div>
        ${rows.map(item => renderDayItem(item, day.isFuture)).join('')}
      </section>`;
    }).join('');
    const filtered = dayFilter !== 'all' || query;
    el('dayGroups').innerHTML = groups || `<div class="empty" role="status">
      ${!filtered ? '清单还是空的，先记下一件小事吧。' : dayFilter === 'pending' && !query ? '没有待办了' : '没有匹配的事项'}
      ${filtered ? '<button class="small ghost" type="button" data-action="reset-day">查看全部</button>' : ''}
    </div>`;
  }

  function renderDailyQuickForm() {
    const q = state.dailyQuick;
    return `
      <form class="daily-quick-form">
        <input class="daily-quick-title" type="text" maxlength="120" autocomplete="off" aria-label="快速添加日常"
          placeholder="添加日常，回车保存" value="${escapeHtml(q.title)}">
        <input class="daily-quick-points" type="number" min="0" max="100000" step="1" aria-label="日常积分"
          title="完成积分" value="${escapeHtml(q.points)}">
        <span class="quick-unit">分</span>
        <label class="check daily-repeat-toggle" title="每天自动加入清单">
          <input class="daily-quick-repeat" type="checkbox" ${q.daily ? 'checked' : ''}>
          每天
        </label>
        <button class="small" type="submit" ${q.busy ? 'disabled' : ''}>${q.busy ? '添加中...' : '添加'}</button>
        <button type="button" class="small link" data-action="new-daily">详细</button>
      </form>`;
  }

  function renderDay() {
    const day = state.day;
    const today = shanghaiDate();
    const input = el('dateInput');
    input.value = state.date;
    document.querySelector('[data-days="-1"]').disabled = state.date <= input.min;
    document.querySelector('[data-days="1"]').disabled = state.date >= input.max;
    el('openPickerBtn').disabled = !day;
    el('dateTitle').textContent = formatDateLabel(state.date).replace('周', ' 周');
    const badge = el('dateBadge');
    badge.textContent = state.date === today ? '今天' : state.date > today ? '未来' : '历史';
    badge.classList.toggle('future', state.date > today);
    const todayBtn = el('goTodayBtn');
    if (todayBtn) todayBtn.classList.toggle('hidden', state.date === today);
    el('dayFutureNote').classList.toggle('hidden', !(day && day.isFuture));

    renderWeek(day);
    el('dayTools').classList.toggle('hidden', !day);
    el('quickAdd').innerHTML = day ? renderDailyQuickForm() : '';
    if (!day) {
      el('dayTriage').innerHTML = '';
      el('dayTriage').classList.add('hidden');
      el('dayCredits').replaceChildren();
      el('daySummary').innerHTML = '';
      el('dayGroups').innerHTML = state.dayError
        ? `<div class="empty"><span role="status">清单读取失败：${escapeHtml(state.dayError)}</span><button type="button" data-action="retry-day">重试</button></div>`
        : '<div class="empty" role="status">正在读取清单...</div>';
      return;
    }

    renderSummary(day);
    renderDayTriage(day);
    renderDayList();
  }

  el('daySearch').addEventListener('input', renderDayList);

  // 只在当前标签页保留计时；不写入积分或服务器，退出时自动暂停。
  const focusRoom = el('focusRoom');
  let focus = null;
  let clockTimer;
  function clockKey(id) {
    return `wf:life:clock:${state.user.id}:${state.date}:${id}`;
  }

  function focusElapsed(id) {
    try {
      const ms = Number(sessionStorage.getItem(clockKey(id)));
      return Number.isFinite(ms) && ms > 0 ? ms : 0;
    } catch { return 0; }
  }

  function elapsed() {
    return focus.ms + (focus.start ? Math.max(0, Date.now() - focus.start) : 0);
  }

  function paintClock() {
    const seconds = Math.floor(elapsed() / 1000);
    const digits = [Math.floor(seconds / 60) % 60, seconds % 60];
    if (seconds >= 3600) digits.unshift(Math.floor(seconds / 3600));
    el('focusClock').textContent = digits.map(n => String(n).padStart(2, '0')).join(':');
    focusRoom.style.setProperty('--sweep', (seconds % 60) * 6 + 'deg');
  }

  function pauseClock() {
    focus.ms = elapsed();
    focus.start = 0;
    clearInterval(clockTimer);
    paintClock();
    el('focusPause').textContent = '继续';
    try { sessionStorage.setItem(focus.key, String(focus.ms)); } catch {}
  }

  function playClock() {
    focus.start = Date.now();
    paintClock();
    clockTimer = setInterval(paintClock, 500);
    el('focusPause').textContent = '暂停';
  }

  function exitFocus() {
    if (!focus || focus.saving) return;
    pauseClock();
    focus.button.textContent = '继续专注';
    focus = null;
    focusRoom.close();
  }

  function openFocus(button) {
    const item = dayItemById(button.dataset.itemId);
    if (focus || !item || item.doneAt || checking.has(item.id) || state.day.date !== shanghaiDate()) return;
    focus = { button, id: item.id, key: clockKey(item.id), ms: focusElapsed(item.id), start: 0 };
    focusRoom.dataset.track = item.track;
    el('focusTitle').textContent = item.title;
    el('focusError').textContent = '';
    focusRoom.showModal();
    playClock();
  }

  focusRoom.addEventListener('cancel', event => { event.preventDefault(); exitFocus(); });
  el('focusExit').onclick = exitFocus;
  el('focusPause').onclick = () => focus.start ? pauseClock() : playClock();
  window.addEventListener('pagehide', () => { if (focus) pauseClock(); });
  el('focusDone').onclick = async () => {
    if (!focus || focus.saving) return;
    pauseClock();
    focus.saving = true;
    el('focusPause').disabled = el('focusExit').disabled = el('focusDone').disabled = true;
    try {
      await setItemDone(focus.id, true);
      focusRoom.close();
      focus = null;
    } catch (error) {
      el('focusError').textContent = userErrorMessage(error);
      focus.saving = false;
    } finally {
      el('focusPause').disabled = el('focusExit').disabled = el('focusDone').disabled = false;
    }
  };

  async function setItemDone(id, done) {
    const item = dayItemById(id);
    if (!item || state.day.isFuture || checking.has(id) || Boolean(item.doneAt) === done) {
      if (focus) throw new Error('事项已变化，请返回清单核对。');
      return;
    }
    const date = state.day.date;
    const key = clockKey(id);
    checking.add(id);
    const check = document.querySelector(`.day-check[data-item-id="${id}"]`);
    if (check) check.disabled = true;
    let data;
    try {
      data = await writeDay(date, `/items/${id}/done`, 'POST', { done });
      if (done) {
        try { sessionStorage.removeItem(key); } catch {}
      }
    } finally {
      checking.delete(id);
      renderAll();
    }
    if (!done) return toast(`已撤销「${item.title}」`);
    const points = data.awarded?.points;
    const finished = data.day.items.length && data.day.items.every(row => row.doneAt);
    const message = finished ? '清单全部完成' : '已完成';
    toast(message + (points ? ` · ${TRACK_LABELS[item.track]} +${points} 分` : ''));
    if (state.day?.date !== date || !dayItemById(id)?.doneAt) return;
    const row = document.querySelector(`.day-check[data-item-id="${id}"]`);
    row?.closest('.day-item').classList.add('just-done');
    showUndoReceipt(
      message + (points ? ` · ${TRACK_LABELS[item.track]} +${points} 分` : ''),
      item.track,
      () => {
        if (state.day?.date !== date) return;
        return setItemDone(id, false);
      }
    );
  }

  function showUndoReceipt(message, track, onUndo) {
    toast(message);
    const notice = el('toast');
    notice.classList.add('receipt');
    notice.dataset.track = track || 'side';
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.className = 'small link';
    undo.textContent = '撤销';
    undo.onclick = () => {
      undo.disabled = true;
      Promise.resolve(onUndo()).catch((error) => toast(userErrorMessage(error), true));
    };
    notice.append(undo);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 5000);
  }

  function hideToast() {
    el('toast').classList.remove('show', 'receipt');
    el('toast').querySelector('button')?.remove();
  }


  const pendingRewards = new Set();
  const rewardKeys = new Map();
  function renderReward(reward, balance) {
    const soldOut = reward.stock !== null && reward.stock <= 0;
    const short = balance < reward.cost;
    const busy = pendingRewards.has(reward.id);
    const canRedeem = reward.isActive && !soldOut && !short && !busy;
    let btnLabel = '兑换';
    if (busy) btnLabel = '兑换中…';
    else if (!reward.isActive) btnLabel = '已下架';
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

  el('shopReady').addEventListener('change', renderShop);
  el('shopTrack').addEventListener('change', renderShop);
  function renderShop() {
    const shop = state.shop;
    if (!shop || state.shopError) {
      const retry = state.shopError
        ? `<div class="empty"><span role="status">商店读取失败：${escapeHtml(state.shopError)}</span><button type="button" data-action="retry-shop">重试</button></div>`
        : '<div class="empty" role="status">正在读取商店...</div>';
      el('shopShelves').innerHTML = retry;
      el('shopHistory').innerHTML = '';
      return;
    }

    const selected = el('shopTrack').value;
    const ready = el('shopReady').checked;
    const matches = row => !selected || row.track === selected;
    el('shopShelves').classList.toggle('one-shelf', Boolean(selected));
    el('shopShelves').innerHTML = (selected ? [selected] : TRACKS).map((track) => {
      const rewards = shop.rewards.filter(reward => reward.track === track && (!ready ||
        (reward.isActive && reward.stock !== 0 && reward.cost <= state.wallet[track])));
      const balance = state.wallet[track];
      return `
        <section class="shelf" data-track="${track}">
          <div class="shelf-head">
            <h3>${ICONS[track]}${TRACK_LABELS[track]}奖励</h3>
            <span>可用 <b>${balance}</b> 分</span>
          </div>
          ${rewards.length ? rewards.map((reward) => renderReward(reward, balance)).join('') : ready ? '<div class="empty">暂无可兑换奖励</div>' : '<div class="empty">暂无奖励</div>'}
          <button class="soft small" type="button" data-action="new-reward" data-track="${track}">＋新增${TRACK_LABELS[track]}奖励</button>
        </section>`;
    }).join('');

    const history = shop.redemptions.filter(matches);
    const entries = shop.ledger.filter(matches);
    const redemptions = history.length
      ? `<div class="history-scroll">${history.map((redemption) => `
          <div class="history-row" data-track="${redemption.track}">
            <div>
              <strong>${escapeHtml(redemption.rewardTitle)}</strong>
              <span>${TRACK_LABELS[redemption.track]} · ${redemption.cost} 分 · ${escapeHtml(String(redemption.redeemedAt).slice(0, 16))}${redemption.fulfilledAt ? ' · 已兑现' : ''}</span>
            </div>
            <button class="small link" type="button" data-action="fulfill" data-id="${redemption.id}" data-fulfilled="${redemption.fulfilledAt ? '0' : '1'}">${redemption.fulfilledAt ? '撤销兑现' : '已兑现'}</button>
          </div>`).join('')}</div>`
      : '<div class="empty">暂无兑换记录</div>';

    const ledger = entries.length
      ? `<div class="history-scroll">${entries.map((entry) => `
          <div class="history-row" data-track="${entry.track}">
            <div>
              <strong>${escapeHtml(entry.title || '（已删除）')}</strong>
              <span>${TRACK_LABELS[entry.track]} · ${REASON_LABELS[entry.reason] || entry.reason} · ${escapeHtml(entry.planDate || entry.createdAt.slice(0, 10))}</span>
            </div>
            <span class="delta ${entry.delta >= 0 ? 'plus' : 'minus'}">${entry.delta > 0 ? '+' : ''}${entry.delta}</span>
          </div>`).join('')}</div>`
      : '<div class="empty">暂无积分记录</div>';

    el('shopHistory').innerHTML = `
      <section class="panel"><h3>兑换记录 <small>最近 60 笔内</small></h3>${redemptions}</section>
      <section class="panel"><h3>积分明细 <small>最近 60 笔内</small></h3>${ledger}</section>`;
  }

  // ---------- 弹窗 ----------
  const MODAL_IDS = ['nodeModal', 'rewardModal', 'pickerModal', 'rescheduleModal', 'confirmModal'];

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
    if (id === 'rescheduleModal') state.rescheduleModal = null;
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
      if (!mainRoot && !state.nodeModal.fromPicker) options.push('<option value="">（设为人生主线）</option>');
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
      if (firstOpen) el('nodeParent').value = firstOpen.value;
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
    const isDaily = track === 'daily';
    const isWrap = modal.mode === 'wrap';
    const isEdit = modal.mode === 'edit';
    const kindSelect = el('nodeKind');
    const parentAllowsOngoing = canContainOngoing(parent);

    const optOngoing = kindSelect.querySelector('option[value="ongoing"]');
    const optGoal = kindSelect.querySelector('option[value="goal"]');
    const optTask = kindSelect.querySelector('option[value="task"]');

    const allowOngoing = !isDaily && !modal.fromPicker && parentAllowsOngoing
      && (!modal.lockKind || modal.lockKind === 'ongoing')
      && !(isEdit && modal.node.status === 'completed');
    const allowGoal = !isDaily && !modal.fromPicker
      && (!modal.lockKind || modal.lockKind === 'goal')
      && !(isEdit && hasOngoingChildNode(modal.nodeId))
      && !(isWrap && isOngoingGoal(modal.node));
    const allowTask = !mainRootless && !isWrap
      && (!modal.lockKind || modal.lockKind === 'task')
      && !(isEdit && (modal.node.childCount > 0 || modal.node.status === 'completed'));

    if (optOngoing) optOngoing.disabled = !allowOngoing;
    if (optGoal) optGoal.disabled = !allowGoal;
    if (optTask) optTask.disabled = !allowTask;

    if (modal.lockKind) {
      kindSelect.value = modal.lockKind;
    } else if (isDaily) {
      kindSelect.value = 'task';
    } else {
      const selectedOpt = kindSelect.options[kindSelect.selectedIndex];
      if (!selectedOpt || selectedOpt.disabled) {
        const firstEnabled = Array.from(kindSelect.options).find((option) => !option.disabled);
        if (firstEnabled) kindSelect.value = firstEnabled.value;
      }
    }

    const enabledCount = Array.from(kindSelect.options).filter((option) => !option.disabled).length;
    kindSelect.disabled = Boolean(modal.lockKind) || isDaily || enabledCount <= 1;
    el('nodeKindField').classList.toggle('hidden', isDaily || (isWrap && enabledCount <= 1));

    const isOngoingSel = kindSelect.value === 'ongoing';
    const isTask = kindSelect.value === 'task';
    el('nodePointsField').classList.toggle('hidden', isOngoingSel);
    el('nodePoints').required = !isOngoingSel;
    el('nodeRepeatField').classList.toggle('hidden', isWrap || !isTask);
    el('nodeRepeat').disabled = !isTask || modal.statusLocked;
    if (el('nodeRepeat').options[1]) {
      el('nodeRepeat').options[1].textContent = isDaily ? '每天重复' : '可重复执行（按次计分）';
    }
    el('nodeRoutineField').classList.toggle('hidden', isWrap || isDaily || !(isTask && el('nodeRepeat').value === 'daily'));
    el('nodeRoutine').disabled = modal.statusLocked;

    el('nodePointsLabel').textContent = `积分（${TRACK_LABELS[track]}）`;
    if (!isOngoingSel && !modal.pointsTouched) {
      if (isEdit && isOngoingGoal(modal.node) && Number(el('nodePoints').value || 0) === 0) {
        el('nodePoints').value = 10;
      } else if (!isEdit) {
        el('nodePoints').value = parent && !isOngoingGoal(parent) ? parent.points : 10;
      }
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
    } else if (isOngoingSel) {
      context = context ? `${context} · 无完成终点，持续累计积分` : '无完成终点，持续累计积分';
    }
    setModalContext(
      'nodeModalContext',
      blockedParent ? `「${parent.title}」已完成，请先撤销完成或更换上级。` : context
    );
  }

  function openNodeModal(options) {
    const {
      mode, nodeId = '', parentId = '', track = '', kind = '', isOngoing = false, fromPicker = false,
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
    const effectiveParentId = node ? node.parentId || ''
      : place === 'inside' && anchor ? anchor.id
      : wrapNode ? wrapNode.parentId || ''
      : anchor ? anchor.parentId || ''
      : parent ? parent.id : '';
    const effectiveParent = effectiveParentId ? nodeById(effectiveParentId) : null;
    const defaultSelectKind = node
      ? (node.kind === 'task' ? 'task' : isOngoingGoal(node) ? 'ongoing' : 'goal')
      : mode === 'wrap'
        ? (isOngoing || isOngoingGoal(wrapNode) ? 'ongoing' : 'goal')
        : kind
          ? (kind === 'goal' && isOngoing ? 'ongoing' : kind)
          : isDaily || fromPicker
            ? 'task'
            : effectiveParent
              ? 'task'
              : 'ongoing';

    state.nodeModal = {
      mode,
      node: node || wrapNode,
      nodeId: node ? node.id : wrapNode ? wrapNode.id : '',
      track: target ? target.track : parent ? parent.track : track,
      parentId: effectiveParentId,
      place,
      anchorId: anchor ? anchor.id : '',
      fromPicker,
      date: fromPicker || isDaily ? state.day?.date : '',
      lockParent: mode === 'edit' || Boolean(parent) || Boolean(anchor) || Boolean(wrapNode) || isDaily,
      lockKind: fromPicker ? 'task'
        : mode === 'wrap' ? ''
        : place && kind ? (kind === 'goal' && isOngoing ? 'ongoing' : kind) : '',
      statusLocked: mode === 'edit' && node.status === 'completed',
      pointsTouched: (mode === 'edit' && !isOngoingGoal(node)) || initialPoints !== '',
    };
    const modal = state.nodeModal;

    el('nodeModalTitle').textContent = mode === 'edit'
      ? isDaily ? '编辑日常' : `编辑${isOngoingGoal(node) ? '长期目标' : node.kind === 'goal' ? '阶段目标' : '事情'}`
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
    el('nodeKind').value = defaultSelectKind;
    el('nodePoints').value = node
      ? (isOngoingGoal(node) ? 10 : node.points)
      : initialPoints !== ''
        ? initialPoints
        : effectiveParent && !isOngoingGoal(effectiveParent)
          ? effectiveParent.points
          : 10;
    el('nodeRepeat').value = node ? node.repeat : 'once';
    el('nodeRoutine').checked = node ? node.isRoutine : false;

    if (!modal.lockParent) {
      const mainUnavailable = fromPicker && !goalOptions('main').some((goal) => goal.status === 'active');
      if (mainUnavailable) modal.track = 'side';
      el('nodeTrack').innerHTML = TREE_TRACKS.map((item) =>
        `<option value="${item}" ${item === modal.track ? 'selected' : ''} ${item === 'main' && mainUnavailable ? 'disabled' : ''}>${TRACK_LABELS[item]}</option>`).join('');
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
    const rawKind = el('nodeKind').value;
    const kind = rawKind === 'task' ? 'task' : 'goal';
    const isOngoing = rawKind === 'ongoing';
    const payload = {
      title,
      description: el('nodeDescription').value.trim(),
      kind,
      isOngoing,
      points: isOngoing ? 0 : el('nodePoints').value,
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
          body: isDaily ? { ...payload, planDate: modal.date } : { ...payload, isRoutine: el('nodeRoutine').checked },
        });
        applyTree(data);
        toast('已保存');
      } else if (isDaily) {
        await writeDay(modal.date, '/daily', 'POST', {
          title: payload.title,
          description: payload.description,
          points: payload.points,
          repeat: payload.repeat,
        });
        if (state.day?.date === modal.date) {
          resetDayFilters();
          state.dailyQuick.title = '';
        }
        toast(`已加入 ${shortDate(modal.date)} 日常`);
      } else if (modal.mode === 'wrap') {
        const data = await api(`/life/nodes/${modal.nodeId}/wrap`, {
          method: 'POST',
          body: { title: payload.title, description: payload.description, isOngoing, points: payload.points },
        });
        applyTree(data);
        if (state.insert && state.insert.nodeId === modal.nodeId) state.insert = null;
        toast(creationMessage({ wrapped: modal.node, isOngoing }));
      } else if (modal.anchorId) {
        const anchor = nodeById(modal.anchorId);
        if (!anchor) {
          toast('参照节点已不存在', true);
          return;
        }
        const result = await createNodeAt({
          place: modal.place,
          kind: payload.kind,
          isOngoing,
          anchor,
          title: payload.title,
          description: payload.description,
          points: payload.points,
          repeat: payload.repeat,
          isRoutine: el('nodeRoutine').checked,
        });
        state.lastTrack = anchor.track;
        if (modal.place === 'inside' && !treeFiltering(anchor.track)) state.collapsed.delete(anchor.id);
        state.insert = null;
        toast(creationMessage(result));
      } else {
        const body = { ...payload, track, parentId, isRoutine: el('nodeRoutine').checked };
        if (modal.fromPicker) body.planDate = modal.date;
        const data = await api('/life/nodes', { method: 'POST', body });
        applyTree(data);
        if (modal.fromPicker && state.day?.date === modal.date) resetDayFilters();
        state.lastTrack = track;
        toast(creationMessage({
          kind: payload.kind,
          isOngoing,
          scheduled: Boolean(data.scheduled),
          planDate: data.planDate || '',
          isRoutine: Boolean(el('nodeRoutine').checked),
          wrapped: null,
        }));
      }
      if (state.nodeModal === modal) closeModal('nodeModal');
      await refresh();
    } catch (error) {
      toast(userErrorMessage(error), true);
    } finally {
      setBusy(button, false);
    }
  }

  async function deleteNode(nodeId, node = nodeById(nodeId)) {
    if (!node) return;
    const suffix = node.track === 'daily' && node.repeat === 'daily'
      ? '所有日期的这项日常都会删除，已获积分保留。若只想跳过一天，请用“移出当天”。'
      : node.childCount > 0 ? '其下所有子项与排期也会删除，已获积分保留。' : '排期也会删除，已获积分保留。';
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
    if (!state.day) return;
    setModalContext('pickerModalContext', formatDateLabel(state.day.date));
    el('pickerSearch').value = '';
    renderPicker();
    openModal('pickerModal');
    el('pickerSearch').focus();
  }

  // ---------- 改期弹窗与执行 ----------
  function buildReschedulePresets(currentPlanDate, isBatch) {
    const today = shanghaiDate();
    const maxDate = el('dateInput').max || '2100-12-31';
    const tomorrow = addDays(today, 1);
    const dayAfter = addDays(today, 2);
    const nextMon = nextMondayFrom(today);
    const nextWeek = addDays(today, 7);
    const candidates = [
      { label: '今天', date: today },
      { label: '明天', date: tomorrow },
      { label: '后天', date: dayAfter },
      { label: '下周一', date: nextMon },
      { label: '一周后', date: nextWeek },
    ];
    const seen = new Set();
    const presets = [];
    for (const item of candidates) {
      if (item.date < today || item.date > maxDate) continue;
      if (!isBatch && item.date === currentPlanDate) continue;
      if (seen.has(item.date)) continue;
      seen.add(item.date);
      presets.push(item);
      if (presets.length >= 4) break;
    }
    return presets;
  }

  function openRescheduleModal(options) {
    if (!state.day) return;
    const today = shanghaiDate();
    const maxDate = el('dateInput').max || '2100-12-31';
    const isBatch = options.mode === 'batch';
    const currentPlanDate = isBatch ? '' : (options.item.planDate || options.item.carriedFrom || state.day.date);
    const presets = buildReschedulePresets(currentPlanDate, isBatch);
    state.rescheduleModal = {
      mode: isBatch ? 'batch' : 'single',
      date: state.day.date,
      itemId: isBatch ? '' : options.item.id,
      item: isBatch ? null : options.item,
      itemIds: isBatch ? options.itemIds.slice() : [],
      carriedOnly: Boolean(options.carriedOnly),
      track: isBatch ? 'side' : options.item.track,
      busy: false,
    };
    el('rescheduleTitle').textContent = isBatch ? `批量改期（${options.itemIds.length} 项顺延）` : '改期';
    setModalContext(
      'rescheduleContext',
      isBatch
        ? '选择新的计划日期，所选历史顺延将统一迁移至该日'
        : `「${options.item.title}」 · 原计划 ${shortDate(currentPlanDate)}`
    );
    el('reschedulePresets').innerHTML = presets.map((preset) => `
      <button class="reschedule-preset" type="button" data-action="reschedule-preset" data-target="${preset.date}">
        <strong>${preset.label}</strong>
        <small>${escapeHtml(formatDateLabel(preset.date))}</small>
      </button>`).join('');
    const dateInput = el('rescheduleDateInput');
    dateInput.min = today;
    dateInput.max = maxDate;
    const tomorrow = addDays(today, 1);
    const defaultDate = !isBatch && state.day.date > today && addDays(state.day.date, 1) <= maxDate
      ? addDays(state.day.date, 1)
      : presets.find((preset) => preset.date === tomorrow)?.date || presets[0]?.date || today;
    dateInput.value = defaultDate;
    openModal('rescheduleModal');
    const firstPreset = el('reschedulePresets').querySelector('button');
    if (firstPreset) firstPreset.focus();
    else dateInput.focus();
  }

  async function undoReschedule(originDate, undoEntries) {
    if (!undoEntries || !undoEntries.length || state.day?.date !== originDate) return;
    triageBusy = true;
    renderAll();
    try {
      await writeDay(originDate, '/items/reschedule-batch', 'POST', { restore: undoEntries });
    } finally {
      triageBusy = false;
      renderAll();
    }
    toast('已撤销改期');
  }

  async function rescheduleSingleItem(item, targetDate, options = {}) {
    if (!state.day || !item || rescheduling.has(item.id) || triageBusy) return;
    const today = shanghaiDate();
    if (!targetDate || targetDate < today) {
      toast('改期目标日期不能早于今天', true);
      return;
    }
    const date = state.day.date;
    rescheduling.add(item.id);
    renderAll();
    let data;
    try {
      data = await writeDay(date, `/items/${item.id}/reschedule`, 'POST', { targetDate });
      if (options.resetFiltersOnSameDay && state.day?.date === date && targetDate === date) {
        resetDayFilters();
      }
      if (state.rescheduleModal?.itemId === item.id) closeModal('rescheduleModal');
    } finally {
      rescheduling.delete(item.id);
      renderAll();
    }
    if (!data.moved) {
      toast('该事项已在这一天');
      return;
    }
    const label = relativeDateLabel(targetDate);
    const message = data.merged
      ? `目标日期已有「${item.title}」，已合并至${label}`
      : options.fromYesterday
        ? `已将「${item.title}」移到今天`
        : targetDate === today
          ? `已将「${item.title}」改到今天`
          : `已将「${item.title}」改期到${label}`;
    if (data.undo?.length && state.day?.date === date) {
      showUndoReceipt(message, item.track || 'daily', () => undoReschedule(date, data.undo));
    } else {
      toast(message);
    }
  }

  async function rescheduleBatchItems(itemIds, targetDate, options = {}) {
    if (!state.day || !itemIds.length || triageBusy) return;
    const today = shanghaiDate();
    if (!targetDate || targetDate < today) {
      toast('改期目标日期不能早于今天', true);
      return;
    }
    const date = state.day.date;
    triageBusy = true;
    renderAll();
    let data;
    try {
      data = await writeDay(date, '/items/reschedule-batch', 'POST', {
        itemIds,
        targetDate,
        carriedOnly: Boolean(options.carriedOnly),
      });
      if (options.resetFiltersOnSameDay && state.day?.date === date && targetDate === date) {
        resetDayFilters();
      }
      if (state.rescheduleModal?.mode === 'batch') closeModal('rescheduleModal');
    } finally {
      triageBusy = false;
      renderAll();
    }
    const label = relativeDateLabel(targetDate);
    const mergeNote = data.mergedCount ? `（${data.mergedCount} 项合并去重）` : '';
    const message = options.fromYesterday
      ? `已将 ${data.movedCount} 项昨日日常移到今天`
      : targetDate === today
        ? `已将 ${data.movedCount} 项顺延改到今天${mergeNote}`
        : `已将 ${data.movedCount} 项顺延改期到${label}${mergeNote}`;
    if (data.undo?.length && state.day?.date === date) {
      showUndoReceipt(message, options.track || 'side', () => undoReschedule(date, data.undo));
    } else {
      toast(message);
    }
  }

  async function executeRescheduleModal(targetDate) {
    const modal = state.rescheduleModal;
    if (!modal || modal.busy) return;
    const today = shanghaiDate();
    const maxDate = el('dateInput').max || '2100-12-31';
    if (!targetDate || targetDate < today || targetDate > maxDate) {
      toast('请选择今天及以后的有效日期', true);
      return;
    }
    const saveBtn = el('rescheduleSaveBtn');
    const presetButtons = Array.from(el('reschedulePresets').querySelectorAll('button'));
    modal.busy = true;
    setBusy(saveBtn, true, '改期中...');
    for (const btn of presetButtons) btn.disabled = true;
    try {
      if (modal.mode === 'batch') {
        await rescheduleBatchItems(modal.itemIds, targetDate, { carriedOnly: modal.carriedOnly, track: 'side' });
      } else {
        await rescheduleSingleItem(modal.item, targetDate);
      }
    } finally {
      modal.busy = false;
      setBusy(saveBtn, false);
      for (const btn of presetButtons) btn.disabled = false;
    }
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
    } catch (error) {
      toast(userErrorMessage(error), true);
    } finally {
      setBusy(button, false);
    }
  }

  // ---------- 操作 ----------
  async function scheduleNode(nodeId) {
    if (!state.day) return;
    const date = state.day.date;
    const node = nodeById(nodeId);
    await writeDay(date, '/items', 'POST', { nodeId });
    if (state.day?.date === date) resetDayFilters();
    renderAll();
    if (!el('pickerModal').classList.contains('hidden')) renderPicker();
    toast(`「${node ? node.title : '事情'}」已排入 ${shortDate(date)}`);
  }

  async function handleAction(action, button) {
    const id = button.dataset.id || '';
    switch (action) {
      case 'switch-tab': {
        const nextTab = button.dataset.tab;
        if (!nextTab) return;
        if (nextTab === 'shop') {
          el('shopTrack').value = button.dataset.track || '';
          if (button.dataset.track) el('shopReady').checked = false;
        }
        state.tab = nextTab;
        renderTabs();
        if (state.tab === 'shop') {
          renderShop();
          await loadShop();
        }
        return;
      }
      case 'shift-date':
        return selectDate(addDays(state.date, Number(button.dataset.days)));
      case 'go-today':
        return selectDate(shanghaiDate());
      case 'retry-day':
        return selectDate(state.date);
      case 'retry-shop':
        return loadShop();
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
          isOngoing: Boolean(preferred.isOngoing),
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
        insert.isOngoing = button.dataset.ongoing === '1';
        const panel = button.closest('.node-insert');
        const node = nodeById(insert.nodeId);
        if (!panel || !node) return;
        for (const chip of panel.querySelectorAll('[data-action="insert-place"]')) {
          const active = chip === button;
          chip.classList.toggle('active', active);
          chip.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        const option = { place: insert.place, kind: insert.kind, isOngoing: insert.isOngoing };
        const input = panel.querySelector('.insert-input');
        if (input) {
          input.placeholder = insertPlaceholder(option, node);
          input.focus();
        }
        const pointsInput = panel.querySelector('.insert-points');
        if (pointsInput) {
          pointsInput.classList.toggle('hidden', insert.isOngoing);
          pointsInput.disabled = insert.isOngoing;
          if (!insert.isOngoing && !insert.pointsTouched) {
            insert.points = String(defaultPointsForInsert(node, insert.place));
            pointsInput.value = insert.points;
          }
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
          isOngoing: Boolean(insert.isOngoing),
          initialTitle: insert.draft || '',
          initialPoints: insert.isOngoing ? '' : (insert.points || ''),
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
        openNodeModal({ mode: 'create', track: 'daily', initialTitle: state.dailyQuick.title, initialPoints: state.dailyQuick.points });
        if (state.dailyQuick.daily) el('nodeRepeat').value = 'daily';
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
        button.disabled = true;
        const data = await api(`/life/nodes/${id}/complete`, { method: 'POST' })
          .finally(() => { button.disabled = false; });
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
        const item = dayItemById(button.dataset.itemId);
        if (item) await setItemDone(item.id, !item.doneAt);
        return;
      }
      case 'focus':
        return openFocus(button);
      case 'more-item': {
        const actions = button.closest('.day-item').querySelector('.item-actions');
        button.setAttribute('aria-expanded', String(!actions.classList.toggle('hidden')));
        return;
      }
      case 'pick-date':
        return selectDate(button.dataset.date);
      case 'reset-day':
        resetDayFilters();
        renderDayList();
        return;
      case 'day-filter':
        dayFilter = button.dataset.filter;
        renderDayList();
        el('dayFilters').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
        return;
      case 'remove-item': {
        const itemId = button.dataset.itemId;
        const item = dayItemById(itemId);
        if (!item) return;
        const date = state.day.date;
        if (item.carriedFrom && !(await confirmDialog('停止顺延', `从 ${shortDate(item.carriedFrom)} 的清单移出「${item.title}」？任务树中会保留这件事。`, '移出'))) return;
        await writeDay(date, `/items/${itemId}`, 'DELETE');
        renderAll();
        toast(item && item.carriedFrom ? '已移出清单，不再顺延' : '已移出清单');
        return;
      }
      case 'quick-reschedule': {
        const item = dayItemById(button.dataset.itemId);
        if (!item) return;
        await rescheduleSingleItem(item, button.dataset.target);
        return;
      }
      case 'open-reschedule': {
        const item = dayItemById(button.dataset.itemId);
        if (!item || !itemCanReschedule(item)) return;
        openRescheduleModal({ mode: 'single', item });
        return;
      }
      case 'reschedule-preset': {
        await executeRescheduleModal(button.dataset.target);
        return;
      }
      case 'batch-carried-today': {
        const carried = (state.day?.items || []).filter((item) => item.carriedFrom && !item.doneAt);
        if (!carried.length) return;
        await rescheduleBatchItems(carried.map((item) => item.id), shanghaiDate(), { carriedOnly: true, track: 'side' });
        return;
      }
      case 'batch-carried-tomorrow': {
        const carried = (state.day?.items || []).filter((item) => item.carriedFrom && !item.doneAt);
        if (!carried.length) return;
        await rescheduleBatchItems(carried.map((item) => item.id), addDays(shanghaiDate(), 1), { carriedOnly: true, track: 'side' });
        return;
      }
      case 'batch-carried-pick': {
        const carried = (state.day?.items || []).filter((item) => item.carriedFrom && !item.doneAt);
        if (!carried.length) return;
        openRescheduleModal({ mode: 'batch', itemIds: carried.map((item) => item.id), carriedOnly: true });
        return;
      }
      case 'batch-carried-remove': {
        if (!state.day || triageBusy) return;
        const date = state.day.date;
        const carried = state.day.items.filter((item) => item.carriedFrom && !item.doneAt);
        if (!carried.length) return;
        const ok = await confirmDialog(
          '停止顺延',
          `确定将这 ${carried.length} 项历史顺延移出清单并停止顺延？任务树中会保留这些事情。`,
          carried.length > 1 ? '全部移出' : '移出'
        );
        if (!ok || state.day?.date !== date) return;
        triageBusy = true;
        renderAll();
        let data;
        try {
          data = await writeDay(date, '/items/remove-batch', 'POST', {
            itemIds: carried.map((item) => item.id),
            carriedOnly: true,
          });
        } finally {
          triageBusy = false;
          renderAll();
        }
        toast(`已移出 ${data.removedCount} 项顺延事项，不再顺延`);
        return;
      }
      case 'pull-yesterday-one': {
        const item = visibleYesterdayDaily().find((row) => row.id === button.dataset.itemId);
        if (!item) return;
        await rescheduleSingleItem(
          { ...item, track: 'daily' },
          shanghaiDate(),
          { fromYesterday: true, resetFiltersOnSameDay: true }
        );
        return;
      }
      case 'pull-yesterday-all': {
        const rows = visibleYesterdayDaily();
        if (!rows.length) return;
        await rescheduleBatchItems(
          rows.map((row) => row.id),
          shanghaiDate(),
          { fromYesterday: true, track: 'daily', resetFiltersOnSameDay: true }
        );
        return;
      }
      case 'dismiss-yesterday-daily': {
        const rows = visibleYesterdayDaily();
        if (!rows.length) return;
        dismissYesterdayIds(rows.map((row) => row.id));
        state.yesterdayDailyOpen = false;
        renderDayTriage(state.day);
        toast('今日已隐藏昨日日常提示，昨日记录已保留');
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
        toast('已删除');
        return;
      }
      case 'redeem': {
        if (pendingRewards.has(id)) return;
        const reward = state.shop ? state.shop.rewards.find((item) => item.id === id) : null;
        if (!reward) return;
        const ok = await confirmDialog(
          '兑换奖励',
          `消耗 ${reward.cost} ${TRACK_LABELS[reward.track]}积分兑换「${reward.title}」？`,
          '确认兑换',
          false
        );
        if (!ok) return;
        pendingRewards.add(id);
        renderShop();
        try {
          // 连接中断时保留同一请求标识，用户再次确认同一奖励也不会重复扣费。
          if (!rewardKeys.has(id)) rewardKeys.set(id, crypto.randomUUID());
          const data = await api(`/life/rewards/${id}/redeem`, {
            method: 'POST', body: { requestKey: rewardKeys.get(id) },
          });
          rewardKeys.delete(id);
          state.wallet = data.wallet;
          renderWallet();
          await loadShop();
          toast(data.replay ? '这笔兑换已入账，未重复扣分' : `已兑换：${reward.title}`);
        } catch (error) {
          if (error.status >= 400 && error.status < 500) rewardKeys.delete(id);
          throw error;
        } finally {
          pendingRewards.delete(id);
          renderShop();
        }
        return;
      }
      case 'fulfill': {
        await api(`/life/redemptions/${id}/fulfill`, {
          method: 'POST',
          body: { fulfilled: button.dataset.fulfilled === '1' },
        });
        await loadShop();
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
    if (event.key !== 'Escape' || event.isComposing || focusRoom.open) return;
    if (event.target.type === 'search' && event.target.value) return;
    if (!el('confirmModal').classList.contains('hidden')) settleConfirm(false);
    else if (!el('rescheduleModal').classList.contains('hidden')) closeModal('rescheduleModal');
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
    selectDate(event.target.value).catch((error) => toast(userErrorMessage(error), true));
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
  el('rescheduleForm').addEventListener('submit', (event) => {
    event.preventDefault();
    executeRescheduleModal(el('rescheduleDateInput').value).catch((error) => toast(userErrorMessage(error), true));
  });
  el('dayTriage').addEventListener('toggle', (event) => {
    if (event.target && event.target.classList && event.target.classList.contains('yesterday-bar')) {
      state.yesterdayDailyOpen = Boolean(event.target.open);
    }
  }, true);
  for (const track of TREE_TRACKS) {
    el(`panel-${track}`).addEventListener('toggle', (event) => {
      const target = event.target;
      if (target && target.classList && target.classList.contains('done-fold') && target.dataset.doneFold) {
        if (target.open) state.doneFoldOpen.add(target.dataset.doneFold);
        else state.doneFoldOpen.delete(target.dataset.doneFold);
      }
    }, true);
  }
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
      el('whoami').textContent = me.user.username;
      el('authGate').classList.add('hidden');
      el('lifeApp').classList.remove('hidden');
      await refresh();
      el('walletBar').classList.remove('hidden');
      document.body.classList.add('life-ready');
    } catch (error) {
      el('whoami').textContent = '连接失败';
      el('authGate').classList.remove('hidden');
      el('lifeApp').classList.add('hidden');
      toast(userErrorMessage(error), true);
    }
  }

  bootstrap();
})();
