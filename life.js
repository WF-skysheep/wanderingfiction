(() => {
  'use strict';

  const TRACKS = ['main', 'side', 'daily'];
  const TREE_TRACKS = ['main', 'side'];
  const TRACK_LABELS = { main: '主线', side: '支线', daily: '日常' };
  const REASON_LABELS = { task: '完成事情', goal: '完成目标', redeem: '兑换奖励' };
  const SIDE_LOOSE_ID = '__side_loose__';
  const TABS = [
    { id: 'day', label: '今日清单' },
    { id: 'goals', label: '目标' },
    { id: 'review', label: '复盘' },
    { id: 'shop', label: '生命商店' },
  ];
  const REVIEW_RANGES = [
    { id: '7d', label: '近 7 天', days: 7, prevLabel: '前 7 天' },
    { id: '30d', label: '近 30 天', days: 30, prevLabel: '前 30 天' },
    { id: '90d', label: '近 90 天', days: 90, prevLabel: '前 90 天' },
    { id: 'all', label: '全部', days: null, prevLabel: '' },
  ];
  const REVIEW_TRACKS = [
    { id: 'all', label: '全部' },
    { id: 'main', label: '主线' },
    { id: 'side', label: '支线' },
    { id: 'daily', label: '日常' },
  ];

  const ICONS = {
    day: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5.5 1.8v2.6M10.5 1.8v2.6"/></svg>',
    goals: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 12.6 6.2 7.8l3 2.5L14 3.4"/><circle cx="14" cy="3.4" r="1.3"/></svg>',
    review: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 13.2h12M4.2 10.8V7.6M8 10.8V3.8M11.8 10.8V6"/></svg>',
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
  const lifeChangeKey = 'wf_life_change_v1';
  let saving = 0;
  // Retain only unanswered creations. An intentional second add after success gets a fresh key.
  const pendingCreates = new Map();
  function creationKey(path, options) {
    if (options.method !== 'POST' || !/^\/life\/(?:nodes(?:\/[^/]+\/wrap)?|day\/[^/]+\/daily|rewards)$/.test(path)) return null;
    const signature = JSON.stringify([state.user?.id, path, options.body]);
    const now = Date.now();
    for (const [sig, item] of pendingCreates) if (item.until <= now) pendingCreates.delete(sig);
    const saved = options.quickDraft?.pending;
    const pending = pendingCreates.get(signature) || (saved?.until > now ? saved : null);
    const value = pending || { key: crypto.randomUUID(), until: now + 30 * 60000 };
    pendingCreates.set(signature, value);
    if (options.quickDraft) {
      options.quickDraft.pending = value;
      storeQuickDraft(options.quickDraft);
    }
    return { signature, value };
  }

  function settleCreation(create, draft, success) {
    if (!create) return;
    if (pendingCreates.get(create.signature) === create.value) pendingCreates.delete(create.signature);
    // A delayed response must not erase the next item being typed.
    if (draft && draft.pending === create.value) {
      draft.pending = null;
      if (success) draft.title = '';
      storeQuickDraft(draft);
    }
  }

  async function api(path, options = {}) {
    if (!path.startsWith('/life/') || !options.method || options.method === 'GET') return request(path, options);
    const create = creationKey(path, options);
    if (create) {
      options = { ...options, body: { ...options.body, createKey: create.value.key } };
      if (typeof AbortSignal.timeout === 'function') options.signal = AbortSignal.timeout(20000);
    }
    saving++;
    try {
      const data = await request(path, options);
      settleCreation(create, options.quickDraft, true);
      lifeRevision++;
      // Notify other tabs after confirmed writes. Share no titles, IDs or balances.
      try { localStorage.setItem(lifeChangeKey, String(Date.now()) + Math.random()); } catch { /* Storage optional. */ }
      return data;
    } catch (error) {
      if (error.status >= 400 && error.status < 500) settleCreation(create, options.quickDraft, false);
      throw error;
    } finally {
      saving--;
      if (syncNeeded && !saving) queueSync();
    }
  }

  async function request(path, options) {
    const signal = options.signal || window.WF_SITE_CONFIG?.readSignal?.(path, options.method, options.readGroup);
    let lastError = null;
    for (const base of API_BASES) {
      try {
        const response = await (window.WF_SITE_CONFIG?.accountFetch || fetch)(base + '/wf/api' + path, {
          method: options.method || 'GET',
          signal,
          credentials: 'include',
          headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
          body: options.body ? JSON.stringify(options.body) : undefined,
        });
        const type = response.headers.get('content-type') || '';
        const data = type.includes('application/json') ? await response.json() : await response.text();
        if (!response.ok) {
          const error = new Error((data && data.error) || `HTTP ${response.status}`);
          if (response.status === 409 && data?.code === 'REWARD_CHANGED') error.currentReward = data.current;
          if (response.status === 409 && data?.code === 'NODE_CHANGED') error.currentNode = data.current;
          error.responseReceived = true;
          error.status = response.status;
          throw error;
        }
        return data;
      } catch (error) {
        if (error.accountMismatch) throw error;
        if (options.body?.createKey && !error.responseReceived) {
          throw new Error('未收到添加结果，请在本页保留原内容重试');
        }
        if (signal?.aborted) throw new Error('读取超时，请重试');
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

  function relativeDateLabel(dateKey) {
    const today = shanghaiDate();
    if (dateKey === today) return '今天';
    if (dateKey === addDays(today, 1)) return '明天';
    if (dateKey === addDays(today, 2)) return '后天';
    return shortDate(dateKey);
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
  function hideToast() {
    el('toast').classList.remove('show', 'receipt');
    el('toast').querySelector('button')?.remove();
  }

  function toast(message, isError = false) {
    const node = el('toast');
    hideToast();
    node.textContent = message || '';
    node.classList.toggle('err', isError);
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 2600);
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
    treeToday: shanghaiDate(),
    nodes: [],
    wallet: { main: 0, side: 0, daily: 0 },
    day: null,
    dayError: '',
    review: null,
    reviewError: '',
    reviewLoadedRev: -1,
    reviewRange: '30d',
    reviewTrack: 'all',
    reviewTrendMode: 'weekly',
    reviewSelectedDate: '',
    reviewDayDetail: null,
    shop: null,
    shopView: 'rewards',
    shopError: '',
    selectedGoalId: '',
    mobileGoalPane: 'nav',
    goalMoreOpen: false,
    subgoalComposer: null,
    goalTaskDrafts: new Map(),
    goalDoneOpen: new Set(),
    subgoalDoneOpen: new Set(),
    dayDoneOpen: false,
    dailyQuick: { title: '', points: '10', repeat: false, busy: false },
    nodeModal: null,
    rewardModal: null,
    rescheduleModal: null,
  };

  const quickDrafts = new Map();
  const checking = new Set();
  const rescheduling = new Set();
  const pendingRewards = new Set();
  const rewardKeys = new Map();

  function nodeById(id) {
    return state.nodes.find((node) => node.id === id) || null;
  }

  function childrenOf(id) {
    return state.nodes.filter((node) => node.parentId === id);
  }

  function rootsOf(track) {
    return state.nodes.filter((node) => node.track === track && !node.parentId);
  }

  function looseSideTasks() {
    return state.nodes.filter((node) => node.track === 'side' && !node.parentId && node.kind === 'task');
  }

  function isOngoingGoal(node) {
    return Boolean(node && node.kind === 'goal' && node.isOngoing);
  }

  function hasOngoingChildNode(nodeId) {
    return state.nodes.some((node) => node.parentId === nodeId && isOngoingGoal(node));
  }

  function canContainOngoing(parent) {
    return !parent || isOngoingGoal(parent);
  }

  function earnedOf(node) {
    return Number(node && node.earnedPoints ? node.earnedPoints : 0);
  }

  function siblingsOf(node) {
    return node.parentId ? childrenOf(node.parentId) : rootsOf(node.track);
  }

  function ancestorsOf(node) {
    const chain = [];
    let cursor = node;
    let guard = 0;
    while (cursor && cursor.parentId && guard < 64) {
      const parent = nodeById(cursor.parentId);
      if (!parent) break;
      chain.unshift(parent);
      cursor = parent;
      guard += 1;
    }
    return chain;
  }

  function pathOf(node) {
    return ancestorsOf(node).map((item) => item.title);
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
          isOngoing: Boolean(node.isOngoing),
          status: node.status,
        });
        walk(node.id, depth + 1);
      }
    };
    walk(null, 0);
    return result;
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
      version: item.version,
      isOngoing: false,
      track: 'daily',
      parentId: null,
      kind: 'task',
      title: item.title,
      description: item.description || '',
      points: item.points,
      repeat: item.repeat,
      isRoutine: item.repeat === 'daily',
      routineUntil: item.routineUntil || null,
      status: item.status || 'active',
      childCount: 0,
    };
  }

  function itemCanReschedule(item) {
    if (item.doneAt) return false;
    if (item.canReschedule !== undefined) return Boolean(item.canReschedule);
    return item.source === 'manual' && !(item.track === 'daily' && item.repeat === 'daily');
  }

  // One account and day/goal per slot. No cross-tab broadcasts or automatic submits.
  function readQuickDraft(scope, defaultPoints = '10') {
    const slot = `wf_life_quick_v1:${state.user.id}:${scope}`;
    const draft = { slot, title: '', points: defaultPoints, repeat: false, busy: false };
    try {
      const saved = JSON.parse(sessionStorage.getItem(slot));
      if (typeof saved?.title === 'string' && saved.title && saved.title.length <= 120 &&
          typeof saved.points === 'string' && typeof saved.repeat === 'boolean') {
        const { title, points, repeat, pending } = saved;
        Object.assign(draft, { title, points, repeat });
        if (typeof pending?.key === 'string' && /^[a-f0-9-]{36}$/i.test(pending.key) &&
            Number.isFinite(pending.until)) draft.pending = pending;
      }
    } catch { /* Continue with in-memory drafts when storage is unavailable. */ }
    return draft;
  }

  function storeQuickDraft({ slot, title, points, repeat, pending }) {
    try {
      if (title) sessionStorage.setItem(slot, JSON.stringify({ title, points, repeat, pending }));
      else sessionStorage.removeItem(slot);
    } catch { /* Storage is optional. */ }
  }

  function updateQuickDraft(draft, form) {
    const title = form.querySelector('.quick-title').value;
    const points = form.querySelector('.quick-points').value;
    const repeat = form.querySelector('.quick-toggle input').checked;
    if (title === draft.title && points === draft.points && repeat === draft.repeat) return;
    if (draft.pending && !draft.busy) {
      form.querySelector('button[type="submit"]').textContent = '添加';
      form.querySelector('button[type="button"]').disabled = false;
    }
    Object.assign(draft, { title, points, repeat, pending: null });
    storeQuickDraft(draft);
  }

  function quickAction(draft) {
    if (draft.busy) return '添加中...';
    return draft.pending ? '重试' : '添加';
  }

  function confirmQuickRetry(draft) {
    return !draft.pending || draft.pending.until > Date.now() ||
      window.confirm('上次添加已超过 30 分钟，请先核对清单或目标，避免重复。确定要重新添加吗？');
  }

  // A reload belongs to this history entry. Opening Life from the home page
  // creates a fresh entry, so it still starts on today's list.
  let lastView = '';
  let lastTab = '';
  function linkedTab() {
    return TABS.find(tab => location.hash === '#' + tab.id)?.id;
  }

  function rememberView() {
    if (!state.user) return;
    const view = {
      user: state.user.id, tab: state.tab, date: state.date, today: displayedToday,
      goal: state.selectedGoalId, pane: state.mobileGoalPane,
      range: state.reviewRange, track: state.reviewTrack, trend: state.reviewTrendMode,
      shelf: el('shopTrack').value, ready: el('shopReady').checked,
      shopView: state.shopView, pending: el('shopPending').checked,
    };
    const key = JSON.stringify(view);
    if (lastView === key) return;
    try {
      // 只有主动切换分区才改网址。日期、目标和筛选仍只留在当前历史条目。
      const target = lastTab && lastTab !== view.tab ? '#' + view.tab : undefined;
      history.replaceState({ ...history.state, wfLife: view }, '', target);
      lastTab = view.tab;
      lastView = key;
    } catch { /* Embedded browsers may restrict access to history. */ }
  }

  function restoreView() {
    // Some WebViews and same-URL iframe navigations reuse history.state.
    if (performance.getEntriesByType?.('navigation')[0]?.type === 'navigate') return;
    let view;
    try { view = history.state?.wfLife; } catch { return; }
    if (!view || view.user !== state.user.id || !TABS.some(tab => tab.id === view.tab)) return;
    const date = view.date;
    const input = el('dateInput');
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        date >= input.min && date <= input.max && Number.isFinite(Date.parse(date)) && addDays(date, 0) === date) {
      // Follow midnight only for an idle "today". A draft stays on its original date.
      if (date !== view.today || date === displayedToday || readQuickDraft(`day:${date}`).title) state.date = date;
      else state.date = displayedToday;
    }
    state.tab = view.tab;
    if (typeof view.goal === 'string' && view.goal) {
      state.selectedGoalId = view.goal;
      state.mobileGoalPane = view.pane === 'detail' ? 'detail' : 'nav';
    }
    if (REVIEW_RANGES.some(range => range.id === view.range)) state.reviewRange = view.range;
    if (REVIEW_TRACKS.some(track => track.id === view.track)) state.reviewTrack = view.track;
    if (['weekly', 'monthly'].includes(view.trend)) state.reviewTrendMode = view.trend;
    el('shopTrack').value = TRACKS.includes(view.shelf) ? view.shelf : '';
    el('shopReady').checked = view.ready === true;
    if (['redemptions', 'ledger'].includes(view.shopView)) state.shopView = view.shopView;
    el('shopPending').checked = view.pending === true;
  }

  function goalTaskDraftFor(goalId) {
    if (!state.goalTaskDrafts.has(goalId)) {
      const goal = nodeById(goalId);
      const defaultPts = goal && !isOngoingGoal(goal) && Number(goal.points || 0) > 0 ? String(goal.points) : '10';
      state.goalTaskDrafts.set(goalId, readQuickDraft(`goal:${goalId}`, defaultPts));
    }
    return state.goalTaskDrafts.get(goalId);
  }

  function ensureSelectedGoal() {
    if (state.selectedGoalId === SIDE_LOOSE_ID) {
      if (looseSideTasks().length) return SIDE_LOOSE_ID;
    } else if (state.selectedGoalId) {
      const current = nodeById(state.selectedGoalId);
      if (current && current.kind === 'goal') return current.id;
    }
    const mainRoot = rootsOf('main')[0] || null;
    if (mainRoot) {
      state.selectedGoalId = mainRoot.id;
      return mainRoot.id;
    }
    const firstSideGoal = rootsOf('side').find((node) => node.kind === 'goal') || null;
    if (firstSideGoal) {
      state.selectedGoalId = firstSideGoal.id;
      return firstSideGoal.id;
    }
    if (looseSideTasks().length) {
      state.selectedGoalId = SIDE_LOOSE_ID;
      return SIDE_LOOSE_ID;
    }
    state.selectedGoalId = '';
    return '';
  }

  function showSectionStart(target, fromHeader = false) {
    target.focus({ preventScroll: true });
    const smooth = fromHeader && window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
    const app = el('lifeApp');
    if (!smooth) return app.scrollIntoView({ block: 'start', behavior: 'instant' });
    // 等上一屏绘制完再启动短距离滚动。期间若用户另有操作则不抢回视图。
    const start = window.scrollY;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (document.activeElement?.id !== target.id || Math.abs(window.scrollY - start) > 1) return;
      app.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }));
  }

  function selectGoal(goalId, fromHeader = false) {
    if (!goalId) return;
    const switching = state.tab !== 'goals';
    if (switching || state.selectedGoalId !== goalId) {
      state.selectedGoalId = goalId;
      state.goalMoreOpen = false;
      state.subgoalComposer = null;
    }
    state.mobileGoalPane = 'detail';
    if (switching) {
      state.tab = 'goals';
      renderTabs();
    }
    renderGoals();
    // 不把长目录或复盘页底部的滚动位置带进目标详情。
    showSectionStart(el('goalDetail').getClientRects().length ? el('goalDetail') : el('tab-goals'), fromHeader);
  }

  // ---------- 数据读取与写入 ----------
  function applyTree(data) {
    if (!data) return;
    const tree = data.tree || (Array.isArray(data.nodes) ? data : null);
    if (tree) {
      state.nodes = tree.nodes || [];
      if (tree.today) state.treeToday = tree.today;
    }
    const wallet = data.wallet || (tree && tree.wallet);
    if (wallet) state.wallet = wallet;
  }

  let treeRequest = 0;
  async function loadTree() {
    const request = ++treeRequest;
    const revision = lifeRevision;
    const data = await api('/life/tree');
    if (request !== treeRequest || revision !== lifeRevision) return;
    applyTree(data);
  }

  let dayRequest = 0;
  async function loadDay(keepCurrent = false) {
    const date = state.date;
    const request = ++dayRequest;
    try {
      const data = await api(`/life/day/${date}`, { readGroup: 'day' });
      if (request !== dayRequest) return false;
      if (data.day?.date !== date) throw new Error('清单日期不符，请重试');
      state.day = data.day;
      state.dayError = '';
    } catch (error) {
      if (request !== dayRequest) return false;
      if (keepCurrent && state.day?.date === date) throw error;
      state.day = null;
      state.dayError = userErrorMessage(error);
    }
    return true;
  }

  function beginDate(date) {
    const input = el('dateInput');
    if (!date || date < input.min || date > input.max) {
      input.value = state.date;
      return;
    }
    if (date !== state.date) {
      hideToast();
      state.dayDoneOpen = false;
      if (state.dailyQuick.title || state.dailyQuick.busy) {
        const field = document.querySelector('.daily-quick-title');
        if (field) state.dailyQuick.selection = [field.selectionStart, field.selectionEnd, field.selectionDirection];
        quickDrafts.set(state.date, state.dailyQuick);
      } else quickDrafts.delete(state.date);
      state.dailyQuick = quickDrafts.get(date) || readQuickDraft(`day:${date}`);
      quickDrafts.delete(date);
      closeModal('pickerModal');
      closeModal('rescheduleModal');
      if (state.nodeModal?.date) closeModal('nodeModal');
    }
    state.date = date;
    state.day = null;
    state.dayError = '';
    renderAll();
    return true;
  }

  async function selectDate(date) {
    if (beginDate(date) && await loadDay()) renderAll();
  }

  async function writeDay(date, path, method, body, quickDraft) {
    const request = ++dayRequest;
    const data = await api(`/life/day/${date}${path}`, { method, quickDraft, body: path === '/daily' ? { ...body, includeTree: false } : body });
    if (request === dayRequest && data.day?.date === state.date) {
      state.day = data.day;
      applyTree(data);
      if (state.tab === 'shop') await loadShop();
      if (state.tab === 'review') await loadReview(true);
    } else {
      await refresh();
    }
    return data;
  }

  let reviewRequest = 0;
  async function loadReview(force = false) {
    if (!force && state.review && !state.reviewError && state.reviewLoadedRev === lifeRevision) {
      renderReview();
      return;
    }
    const request = ++reviewRequest;
    const revision = lifeRevision;
    try {
      const data = await api('/life/review');
      if (request !== reviewRequest) return;
      if (revision !== lifeRevision) return loadReview(true);
      state.review = data;
      state.reviewError = '';
      state.reviewLoadedRev = revision;
      if (state.reviewSelectedDate && state.reviewDayDetail?.date === state.reviewSelectedDate) {
        loadReviewDayDetail(state.reviewSelectedDate, true);
      }
      renderReview();
    } catch (error) {
      if (request !== reviewRequest) return;
      if (revision !== lifeRevision) return loadReview(true);
      state.reviewError = userErrorMessage(error);
      renderReview();
    }
  }

  let reviewDayRequest = 0;
  async function loadReviewDayDetail(dateKey, silent = false) {
    if (!dateKey) return;
    const request = ++reviewDayRequest;
    state.reviewSelectedDate = dateKey;
    if (!silent || state.reviewDayDetail?.date !== dateKey) {
      state.reviewDayDetail = { date: dateKey, loading: true, error: '', day: null };
      updateHeatmapPreview();
    }
    try {
      const data = await api(`/life/day/${dateKey}`, { readGroup: 'review-day' });
      if (request !== reviewDayRequest || state.reviewSelectedDate !== dateKey) return;
      state.reviewDayDetail = { date: dateKey, loading: false, error: '', day: data.day || null };
      updateHeatmapPreview();
    } catch (error) {
      if (request !== reviewDayRequest || state.reviewSelectedDate !== dateKey) return;
      state.reviewDayDetail = { date: dateKey, loading: false, error: userErrorMessage(error), day: null };
      updateHeatmapPreview();
    }
  }

  let shopRequest = 0;
  async function loadShop(created = null) {
    const request = ++shopRequest;
    const revision = lifeRevision;
    try {
      const data = await api('/life/shop?history=0');
      if (request !== shopRequest) return;
      if (revision !== lifeRevision) return loadShop(created);
      state.shop = data;
      state.shopError = '';
      state.wallet = data.wallet;
      // 新建后仅在用户仍停在原入口时展示新卡，切过筛选或已离开时保留其选择。
      const reward = created && state.tab === 'shop' && document.activeElement === created.origin &&
        created.track === el('shopTrack').value && created.ready === el('shopReady').checked &&
        !activeModal() && data.rewards.find(row => row.id === created.id);
      if (reward) {
        const filter = el('shopTrack');
        if (filter.value && filter.value !== reward.track) filter.value = reward.track;
        if (el('shopReady').checked && !rewardAvailable(reward, data.wallet[reward.track])) {
          el('shopReady').checked = false;
          toast('奖励已创建，已取消“只看可兑换”以显示新奖励');
        }
      }
      renderWallet();
      renderTabs();
      renderShop();
      if (reward) {
        const card = el('shopShelves').querySelector(`[data-reward="${CSS.escape(reward.id)}"]`);
        if (card) {
          card.tabIndex = -1;
          card.focus({ preventScroll: true });
          card.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        }
      }
    } catch (error) {
      if (request !== shopRequest) return;
      if (revision !== lifeRevision) return loadShop(created);
      state.shopError = userErrorMessage(error);
      renderTabs();
      renderShop();
    }
  }

  async function refresh(options = {}) {
    const jobs = [loadTree(), loadDay()];
    if (options.review || state.tab === 'review') jobs.push(loadReview(true));
    if (options.shop || state.tab === 'shop') jobs.push(loadShop());
    await Promise.all(jobs);
    renderAll();
  }

  // A calendar change must not silently move a draft or a pending action to another day.
  let displayedToday = state.date;
  let hiddenAt = 0;
  let midnightTimer;
  let syncTimer;
  let syncNeeded = false;
  let composing = false;

  function observeCalendar() {
    clearTimeout(midnightTimer);
    if (document.hidden || !document.body.classList.contains('life-ready') ||
        document.documentElement.hasAttribute('data-account-check')) return;
    const today = shanghaiDate();
    const next = Date.parse(addDays(today, 1) + 'T00:00:00+08:00');
    midnightTimer = setTimeout(observeCalendar, Math.max(100, next - Date.now() + 100));
    if (today !== displayedToday) {
      const follow = state.date === displayedToday && !state.dailyQuick.title && !composing &&
        !saving && !activeModal() && !document.activeElement?.closest('form');
      displayedToday = today;
      if (follow) beginDate(today);
      else {
        if (state.day) state.day.isFuture = state.date > today;
        renderDateTools();
        renderTabs();
        if (state.rescheduleModal) {
          const { date, item } = state.rescheduleModal;
          renderReschedulePresets(buildReschedulePresets(item.planDate || item.carriedFrom || date));
          el('rescheduleDateInput').min = today;
        }
      }
      syncNeeded = true;
    }
    if (hiddenAt && Date.now() - hiddenAt > 60000) syncNeeded = true;
    hiddenAt = 0;
    if (syncNeeded) queueSync();
  }

  function queueSync() {
    syncNeeded = true;
    state.reviewLoadedRev = -1;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncLife, 100);
  }

  let syncId = 0;
  async function syncLife() {
    if (document.hidden || saving || composing || activeModal() ||
        !document.body.classList.contains('life-ready') || document.documentElement.hasAttribute('data-account-check')) return;
    syncNeeded = false;
    const id = ++syncId;
    const historyView = shopHistory;
    const jobs = [loadTree(), loadDay(true)];
    if (state.tab === 'review') jobs.push(loadReview(true));
    if (state.tab === 'shop') jobs.push(loadShop());
    const results = await Promise.allSettled(jobs);
    if (id !== syncId) return;
    el('lifeSyncNote').classList.toggle('hidden', !results.some(result => result.status === 'rejected'));
    if (document.hidden || saving || composing || activeModal() || document.documentElement.hasAttribute('data-account-check')) {
      syncNeeded = true;
      return;
    }
    if (historyView && historyView === shopHistory) refreshHistory();
    renderAll();
  }

  document.addEventListener('compositionstart', () => { composing = true; });
  document.addEventListener('compositionend', () => {
    composing = false;
    if (syncNeeded) queueSync();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    observeCalendar();
  });
  window.addEventListener('storage', event => { if (event.key === lifeChangeKey) queueSync(); });
  window.addEventListener('wf-session-resumed', observeCalendar);
  window.addEventListener('online', () => {
    if (state.dayError || !el('lifeSyncNote').classList.contains('hidden')) queueSync();
  });

  // ---------- 渲染总入口 ----------
  function renderAll() {
    const active = document.activeElement;
    const keep = ['daily-quick-title', 'daily-quick-points', 'daily-quick-repeat',
      'goal-quick-title', 'goal-quick-points', 'subgoal-title-input'].find(name => active?.classList.contains(name));
    const range = keep && active.selectionStart != null
      ? [active.selectionStart, active.selectionEnd, active.selectionDirection] : null;
    renderWallet();
    renderTabs();
    renderDay();
    renderGoals();
    if (state.tab === 'review') renderReview();
    renderShop();
    if (keep) {
      const target = document.querySelector('.' + keep);
      target?.focus({ preventScroll: true });
      if (range && target && target.value === active.value) target.setSelectionRange(...range);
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
      ? `<button type="button" class="line-card clickable" data-track="main" data-action="goto-main-goal" title="查看人生主线">
          <span class="line-title">
            <span class="eyebrow">人生主线</span>
            <strong>${escapeHtml(root.title)}</strong>
          </span>
          <span class="line-figure"><span>已获得</span><b data-count-to="${earnedOf(root)}" data-count-key="main:earned">${earnedOf(root)}</b><i>分</i></span>
        </button>`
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
    if (tab.id === 'goals') {
      const goalsCount = state.nodes.filter((node) => node.kind === 'goal' && !node.parentId).length;
      return goalsCount ? String(goalsCount) : '';
    }
    if (tab.id === 'shop') {
      if (!state.shop || state.shopError) return '';
      const ready = state.shop.rewards.filter(reward => rewardAvailable(reward, state.wallet[reward.track])).length;
      return ready ? String(ready) : '';
    }
    return '';
  }

  function renderTabs() {
    rememberView();
    const bar = el('tabBar');
    // 后台刷新计数时保留按钮和焦点，只有主动切换分区才移动键盘焦点。
    if (!bar.childElementCount) {
      bar.innerHTML = TABS.map(({ id }) => `
        <button class="tab" type="button" role="tab" id="tab-${id}"
          aria-controls="panel-${id}" data-action="switch-tab" data-tab="${id}">
          ${ICONS[id]}<span class="tab-label"></span><span class="tab-count"></span>
        </button>`).join('');
    }
    const target = el(`tab-${state.tab}`);
    const moveFocus = bar.contains(document.activeElement) && !target.classList.contains('active');
    for (const tab of TABS) {
      const active = state.tab === tab.id;
      const button = el(`tab-${tab.id}`);
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      const label = button.querySelector('.tab-label');
      const name = tab.id === 'day' && state.date !== shanghaiDate() ? '每日清单' : tab.label;
      if (label.textContent !== name) label.textContent = name;
      const badge = button.querySelector('.tab-count');
      const count = tabCount(tab);
      if (badge.textContent !== count) badge.textContent = count;
      badge.hidden = !count;
      const panel = el(`panel-${tab.id}`);
      panel.classList.toggle('hidden', !active);
      panel.setAttribute('aria-labelledby', button.id);
    }
    if (moveFocus) target.focus({ preventScroll: true });
    if (state.tab !== 'shop' && shopHistory) clearShopHistory();
  }

  // ---------- 今日清单（极简清爽 + 留三环） ----------
  function renderDayItem(item, isFuture, showTrackTag = false) {
    const done = Boolean(item.doneAt);
    const daily = item.track === 'daily';
    const repeat = item.repeat === 'daily';
    const removable = !done && (!daily || repeat);
    const canReschedule = itemCanReschedule(item);
    const today = shanghaiDate();
    const tomorrow = addDays(today, 1);
    const maxDate = el('dateInput').max || '2100-12-31';
    const busy = checking.has(item.id) || rescheduling.has(item.id);
    const carriedDays = item.carriedFrom
      ? Math.max(1, Number(item.carriedDays || diffDays(state.day.date, item.carriedFrom)))
      : 0;
    const carriedHtml = item.carriedFrom
      ? `<span class="crumb-carried">已顺延 ${carriedDays} 天</span>`
      : '';
    const repeatLabel = item.routineUntil ? '重复至 ' + item.routineUntil
      : repeat ? (daily ? '每天' : item.source === 'routine' ? '每日固定' : '可重复') : '';
    const canStop = daily && repeat && !item.routineUntil && (item.routineFrom || item.planDate) <= today;
    const extraMeta = [
      showTrackTag ? TRACK_LABELS[item.track] : '',
      repeatLabel,
      ...item.path,
    ].filter(Boolean).map(escapeHtml).join(' · ');
    const metaHtml = [carriedHtml, extraMeta].filter(Boolean).join(' · ');

    let rescheduleActions = '';
    if (canReschedule) {
      const quickTarget = state.day.date === today
        ? { date: tomorrow, label: '推到明天' }
        : state.day.date < today
          ? { date: today, label: '移到今天' }
          : addDays(state.day.date, 1) <= maxDate
            ? { date: addDays(state.day.date, 1), label: '推迟一天' }
            : null;
      rescheduleActions = `
        ${item.carriedFrom && state.day.date === today ? `<button class="small soft" type="button" data-action="quick-reschedule" data-item-id="${item.id}" data-target="${today}" ${busy ? 'disabled' : ''}>归到今天</button>` : ''}
        ${quickTarget ? `<button class="small soft" type="button" data-action="quick-reschedule" data-item-id="${item.id}" data-target="${quickTarget.date}" ${busy ? 'disabled' : ''}>${quickTarget.label}</button>` : ''}
        <button class="small ghost" type="button" data-action="open-reschedule" data-item-id="${item.id}" ${busy ? 'disabled' : ''}>改期…</button>`;
    }

    return `
      <div class="day-item ${done ? 'done' : ''}" data-track="${item.track}" data-item-id="${item.id}">
        <button class="day-check" type="button" aria-pressed="${done}"
          aria-label="${done ? '撤销完成' : '标记完成'}：${escapeHtml(item.title)}"
          data-action="toggle-done" data-item-id="${item.id}" ${isFuture || busy ? 'disabled' : ''}>✓</button>
        <div class="day-item-main">
          <strong>${escapeHtml(item.title)}</strong>
          ${metaHtml ? `<span class="crumb">${metaHtml}</span>` : ''}
          ${item.description ? `<details class="day-note"><summary>备注</summary><p>${escapeHtml(item.description)}</p></details>` : ''}
        </div>
        <div class="day-item-side">
          <span class="day-points">${done ? '+' + item.earnedPoints : item.points} 分</span>
          <button class="small link more-item" type="button" data-action="more-item" aria-label="更多操作：${escapeHtml(item.title)}" aria-expanded="false">•••</button>
        </div>
        <div class="item-actions hidden">
          ${rescheduleActions}
          ${removable ? `<button class="small ghost" type="button" data-action="remove-item" data-item-id="${item.id}" ${busy ? 'disabled' : ''}>${item.carriedFrom ? '移回目标池' : '移出当天'}</button>` : ''}
          <button class="small ghost" type="button" data-action="${daily ? 'edit-daily' : 'edit-node'}" data-id="${item.nodeId}" data-item-id="${item.id}">编辑</button>
          ${canStop ? `<button class="small soft" type="button" data-action="stop-routine" data-item-id="${item.id}" ${busy ? 'disabled' : ''}>从明天起停止重复</button>` : ''}
          ${daily ? `<button class="small danger" type="button" data-action="delete-daily" data-item-id="${item.id}" ${busy ? 'disabled' : ''}>${repeat ? '删除整个日常' : '删除'}</button>` : ''}
        </div>
      </div>`;
  }

  function renderSummary(day) {
    const total = day.items.length;
    const done = day.items.filter((item) => item.doneAt).length;
    const jump = el('dayProgressLink');
    jump.hidden = false;
    jump.setAttribute('aria-label', `已完成 ${done} / ${total} 项，查看清单进度与当日积分`);
    const percent = total ? Math.round(done * 100 / total) : 0;
    jump.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9"/>
      <circle class="ring-value" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="${percent} 100"/>
    </svg>${done} / ${total}`;
    const claimable = state.date === shanghaiDate() ? state.nodes.filter((node) => node.readyToClaim) : [];
    const rings = TRACKS.map((track, i) => {
      const summary = day.summary[track];
      const progress = summary.total ? (summary.done / summary.total) * 100 : 0;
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
      <div class="day-stats">${TRACKS.map((track) => {
        const summary = day.summary[track];
        return `<div data-track="${track}"><i></i>${TRACK_LABELS[track]}<b>${summary.done} / ${summary.total}</b></div>`;
      }).join('')}</div>
      ${claimable.length ? `<details class="ready-goals" open>
        <summary>${claimable.length} 个阶段目标可领取</summary>
        ${claimable.map((node) => `<div class="credit" data-track="${node.track}">
          <span>${TRACK_LABELS[node.track]}</span><strong>${escapeHtml(node.title)}</strong>
          <button type="button" class="small soft" data-action="complete-node" data-id="${node.id}">${node.points ? '领取 ' + node.points + ' 分' : '完成目标'}</button>
        </div>`).join('')}
      </details>` : ''}
      <button type="button" class="day-progress-back small link" data-action="back-to-agenda">↑ 回到清单</button>`;

    const credits = day.credits || [];
    const points = TRACKS.reduce((sum, track) => sum + day.earned[track], 0);
    el('dayCredits').innerHTML = `
      <h3>当日入账 <b>+${points} 分</b></h3>
      ${credits.length ? `<div class="history-scroll">${credits.map((row) => `
        <div class="credit" data-track="${row.track}">
          <span>${TRACK_LABELS[row.track]}${row.reason === 'goal' ? '目标' : ''}</span>
          <strong>${escapeHtml(row.title)}</strong><b>+${row.delta}</b>
        </div>`).join('')}</div>` : `<p class="muted">${day.isFuture ? '到当天即可勾选完成' : '当天暂无积分入账'}</p>`}`;
  }

  function renderDailyQuickForm() {
    const q = state.dailyQuick;
    return `
      <form class="quick-add-form daily-quick-form${q.busy || q.repeat || q.points !== '10' ? ' expanded' : ''}" data-track="daily">
        <input class="quick-title daily-quick-title" type="text" maxlength="120" autocomplete="off" aria-label="快速添加日常"
          placeholder="写一件日常" enterkeyhint="done" value="${escapeHtml(q.title)}">
        <input class="quick-points daily-quick-points" type="number" min="0" max="100000" step="1" aria-label="日常积分"
          title="完成积分" value="${escapeHtml(q.points)}">
        <span class="quick-unit">分</span>
        <label class="check quick-toggle" title="每天自动加入清单">
          <input class="daily-quick-repeat" type="checkbox" ${q.repeat ? 'checked' : ''}>
          每天
        </label>
        <button class="small" type="submit" ${q.busy ? 'disabled' : ''}>${quickAction(q)}</button>
        <button type="button" class="small link" data-action="new-daily" ${q.busy || q.pending ? 'disabled' : ''}>详细</button>
      </form>`;
  }

  function renderDayList() {
    const day = state.day;
    if (!day) return;
    const pendingItems = day.items.filter((item) => !item.doneAt);
    const doneItems = day.items.filter((item) => item.doneAt);

    if (!day.items.length) {
      el('dayGroups').innerHTML = `
        <div class="empty" role="status">
          <span>这一天还没有安排。在上方记一条日常，或从目标挑选。</span>
        </div>`;
      return;
    }

    const parts = [];
    if (pendingItems.length) {
      for (const track of TRACKS) {
        const rows = pendingItems.filter((item) => item.track === track);
        if (!rows.length) continue;
        parts.push(`
          <section class="day-group" data-track="${track}">
            <div class="day-group-head"><h3>${TRACK_LABELS[track]}<span>${rows.length}</span></h3></div>
            ${rows.map((item) => renderDayItem(item, day.isFuture)).join('')}
          </section>`);
      }
    } else if (doneItems.length) {
      parts.push('<div class="day-all-done" role="status">当日安排已全部完成</div>');
    }

    if (doneItems.length) {
      const donePoints = doneItems.reduce((sum, item) => sum + Number(item.earnedPoints || 0), 0);
      parts.push(`
        <details class="done-fold day-done-fold" ${state.dayDoneOpen ? 'open' : ''}>
          <summary class="done-fold-summary">
            <span>已完成 <b>${doneItems.length}</b> 项</span>
            ${donePoints > 0 ? `<small>+${donePoints} 分</small>` : ''}
          </summary>
          <div class="done-fold-list">
            ${doneItems.map((item) => renderDayItem(item, day.isFuture, true)).join('')}
          </div>
        </details>`);
    }

    el('dayGroups').innerHTML = parts.join('');
  }

  function renderDateTools() {
    const day = state.day;
    const today = shanghaiDate();
    const input = el('dateInput');
    input.value = state.date;
    document.querySelector('[data-days="-1"]').disabled = state.date <= input.min;
    document.querySelector('[data-days="1"]').disabled = state.date >= input.max;
    el('openPickerBtn').disabled = !day;
    const fullLabel = formatDateLabel(state.date).replace('周', ' 周');
    const offset = diffDays(state.date, today);
    const relative = ['昨天', '今天', '明天', '后天'][offset + 1];
    el('dateTitle').textContent = relative ? relative + ' ' + fullLabel.slice(-2) : fullLabel;
    el('goTodayBtn').classList.toggle('hidden', state.date === today);
    el('dayFutureNote').classList.toggle('hidden', !(day && day.isFuture));
  }

  function renderDay() {
    const day = state.day;
    renderDateTools();
    el('quickAdd').innerHTML = day ? renderDailyQuickForm() : '';
    if (day && state.dailyQuick.selection) {
      el('quickAdd').querySelector('.daily-quick-title').setSelectionRange(...state.dailyQuick.selection);
      state.dailyQuick.selection = null;
    }
    if (!day) {
      el('dayProgressLink').hidden = true;
      el('dayCredits').replaceChildren();
      el('daySummary').innerHTML = '';
      el('dayGroups').innerHTML = state.dayError
        ? `<div class="empty"><span role="status">清单读取失败：${escapeHtml(state.dayError)}</span><button type="button" data-action="retry-day">重试</button></div>`
        : '<div class="empty" role="status">正在读取清单...</div>';
      return;
    }

    renderSummary(day);
    renderDayList();
  }

  // ---------- 全新左右分栏「目标工作台」 ----------
  function scheduleLabel() {
    return state.date === shanghaiDate() ? '排入今日' : `排入${shortDate(state.date)}`;
  }

  function renderGoalNavItems(track, selectedId) {
    const items = [];
    const walk = (parentId, depth) => {
      for (const node of state.nodes) {
        if (node.track !== track || node.parentId !== parentId || node.kind !== 'goal') continue;
        const ongoing = isOngoingGoal(node);
        const done = node.status === 'completed';
        const active = node.id === selectedId;
        const glyph = ongoing
          ? '<span class="goal-glyph ongoing" aria-hidden="true">∞</span>'
          : done
            ? '<span class="goal-glyph done" aria-hidden="true">✓</span>'
            : '<span class="goal-glyph" aria-hidden="true">○</span>';
        const score = earnedOf(node);
        items.push(`
          <button class="goal-nav-item ${active ? 'active' : ''} ${done ? 'done' : ''}" type="button"
            style="--depth:${Math.min(depth, 5)}" data-track="${track}" data-action="select-goal" data-id="${node.id}"
            aria-current="${active ? 'true' : 'false'}">
            ${glyph}
            <span class="goal-nav-title">${escapeHtml(node.title)}</span>
            ${score > 0 || ongoing ? `<span class="goal-nav-score">${score} 分</span>` : ''}
          </button>`);
        walk(node.id, depth + 1);
      }
    };
    walk(null, 0);
    return items.join('');
  }

  function renderGoalNav(selectedId) {
    const mainItems = renderGoalNavItems('main', selectedId);
    const sideItems = renderGoalNavItems('side', selectedId);
    const loose = looseSideTasks();
    const looseHtml = loose.length
      ? `<button class="goal-nav-item ${selectedId === SIDE_LOOSE_ID ? 'active' : ''}" type="button"
          style="--depth:0" data-track="side" data-action="select-goal" data-id="${SIDE_LOOSE_ID}"
          aria-current="${selectedId === SIDE_LOOSE_ID ? 'true' : 'false'}">
          <span class="goal-glyph" aria-hidden="true">·</span>
          <span class="goal-nav-title">其他支线事情</span>
          <span class="goal-nav-score">${loose.filter((n) => n.status === 'active').length} 项</span>
        </button>`
      : '';

    el('goalNav').innerHTML = `
      <div class="goal-nav-group" data-track="main">
        <div class="goal-nav-head"><h3>人生主线</h3></div>
        <div class="goal-nav-list">
          ${mainItems || '<button class="goal-nav-add" type="button" data-action="add-root" data-track="main">＋ 设定人生主线</button>'}
        </div>
      </div>
      <div class="goal-nav-group" data-track="side">
        <div class="goal-nav-head">
          <h3>支线</h3>
          ${sideItems || looseHtml ? '<button class="small link" type="button" data-action="add-root" data-track="side">＋ 新建</button>' : ''}
        </div>
        <div class="goal-nav-list">
          ${sideItems}${looseHtml}
          ${!sideItems && !looseHtml ? '<button class="goal-nav-add" type="button" data-action="add-root" data-track="side">＋ 新建第一条支线</button>' : ''}
        </div>
      </div>`;
  }

  function renderSubgoalInlineForm(goal) {
    const composer = state.subgoalComposer;
    if (!composer || composer.parentId !== goal.id) return '';
    const allowOngoing = isOngoingGoal(goal);
    const isOngoing = allowOngoing && composer.isOngoing;
    return `
      <form class="subgoal-inline-form" data-parent-id="${goal.id}">
        <input class="subgoal-title-input" type="text" maxlength="120" autocomplete="off" aria-label="子目标名称"
          placeholder="${isOngoing ? '子长期目标名称，回车创建' : '子阶段目标名称，回车创建'}" value="${escapeHtml(composer.title)}">
        ${allowOngoing ? `
          <select class="subgoal-kind-select" aria-label="子目标类型">
            <option value="goal" ${!isOngoing ? 'selected' : ''}>阶段目标</option>
            <option value="ongoing" ${isOngoing ? 'selected' : ''}>长期目标</option>
          </select>` : ''}
        <input class="subgoal-points-input ${isOngoing ? 'hidden' : ''}" type="number" min="0" max="100000" step="1"
          aria-label="完成积分" title="完成积分" value="${escapeHtml(composer.points)}" ${isOngoing ? 'disabled' : ''}>
        <button class="small" type="submit" ${composer.busy ? 'disabled' : ''}>${composer.busy ? '创建中...' : '创建'}</button>
        <button class="small link" type="button" data-action="cancel-subgoal">取消</button>
      </form>`;
  }

  function renderSubgoalRow(node) {
    const ongoing = isOngoingGoal(node);
    const done = node.status === 'completed';
    const progress = node.progress || { done: 0, total: 0, percent: 0 };
    const percent = done ? 100 : progress.percent;
    const recent = node.recent || null;
    const glyph = ongoing
      ? '<span class="goal-glyph ongoing" aria-hidden="true">∞</span>'
      : done
        ? '<span class="goal-glyph done" aria-hidden="true">✓</span>'
        : '<span class="goal-glyph" aria-hidden="true">○</span>';
    const metaParts = [];
    if (ongoing) {
      if (recent && recent.points7 > 0) metaParts.push(`近 7 天 +${recent.points7} 分`);
      else metaParts.push('长期目标');
    } else if (done) {
      metaParts.push('已完成');
    } else if (node.repeatOnly) {
      metaParts.push('需添加一次性子项');
    } else if (node.readyToClaim) {
      metaParts.push(`可领取 ${node.points} 分`);
    } else if (node.childCount && progress.total > 0) {
      metaParts.push(`完成 ${progress.done}/${progress.total} · ${percent}%`);
    } else {
      metaParts.push(`阶段目标 · ${node.points} 分`);
    }
    if (earnedOf(node)) metaParts.push(`已获 ${earnedOf(node)} 分`);
    const miniMeter = !ongoing && node.childCount && progress.total > 0
      ? `<span class="subgoal-mini-meter" aria-hidden="true"><span class="meter-track"><span class="meter-fill" style="width:${percent}%"></span></span></span>`
      : '';
    return `
      <button class="subgoal-row ${done ? 'done' : ''}" type="button" data-action="select-goal" data-id="${node.id}">
        ${glyph}
        <span class="subgoal-row-title">${escapeHtml(node.title)}</span>
        ${miniMeter}
        <span class="subgoal-row-meta">${metaParts.join(' · ')}</span>
        <span class="subgoal-row-arrow" aria-hidden="true">›</span>
      </button>`;
  }

  function moveControls(node, index, group) {
    if (group.length < 2 || index < 0) return '';
    const move = (direction, label, neighbor) => `
      <button class="small ghost" type="button" data-action="move-node" data-id="${node.id}"
        data-direction="${direction}" ${neighbor ? `data-neighbor-id="${neighbor.id}"` : 'disabled'}>${label}</button>`;
    return move('up', '↑ 上移', group[index - 1]) + move('down', '↓ 下移', group[index + 1]);
  }

  function renderGoalTaskRow(task, scheduled, index, group) {
    const done = task.status === 'completed';
    const repeat = task.repeat === 'daily';
    const leftControl = repeat
      ? '<span class="repeat-glyph" title="可重复执行（在清单里打卡计分）" aria-hidden="true">↻</span>'
      : `<button class="task-check" type="button" aria-pressed="${done}"
          aria-label="${done ? '撤销完成' : '直接完成'}：${escapeHtml(task.title)}"
          data-action="${done ? 'reopen-node' : 'complete-node'}" data-id="${task.id}">✓</button>`;
    const chips = [
      repeat ? (task.isRoutine ? '<span class="chip">每日固定</span>' : '<span class="chip">可重复</span>') : '',
    ].join('');
    const scheduleControl = !done
      ? (scheduled.has(task.id)
        ? '<span class="chip done">已在清单</span>'
        : `<button class="small soft" type="button" data-action="schedule-node" data-id="${task.id}" aria-label="${scheduleLabel()}：${escapeHtml(task.title)}" ${state.day ? '' : 'disabled'}>${scheduleLabel()}</button>`)
      : '';
    return `
      <div class="goal-task-row ${done ? 'done' : ''}" data-track="${task.track}" data-node-id="${task.id}">
        ${leftControl}
        <div class="goal-task-main">
          <strong>${escapeHtml(task.title)}</strong>
          <div class="goal-task-meta">
            ${chips}
            <span class="day-points">${done ? '+' + earnedOf(task) : task.points} 分</span>
          </div>
          ${task.description ? `<details class="day-note"><summary>备注</summary><p>${escapeHtml(task.description)}</p></details>` : ''}
        </div>
        <div class="goal-task-side">
          ${scheduleControl}
          <button class="small link more-item" type="button" data-action="more-goal-task" aria-label="更多操作：${escapeHtml(task.title)}" aria-expanded="false">•••</button>
        </div>
        <div class="item-actions hidden">
          ${moveControls(task, index, group)}
          <button class="small soft" type="button" data-action="wrap-node" data-id="${task.id}">套上层目标</button>
          ${done ? `<button class="small ghost" type="button" data-action="reopen-node" data-id="${task.id}">撤销完成</button>` : ''}
          <button class="small ghost" type="button" data-action="edit-node" data-id="${task.id}">编辑</button>
          <button class="small danger" type="button" data-action="delete-node" data-id="${task.id}">删除</button>
        </div>
      </div>`;
  }

  function renderGoalTaskQuickAdd(goal) {
    const draft = goalTaskDraftFor(goal.id);
    return `
      <form class="quick-add-form goal-quick-form${draft.busy || draft.repeat || draft.points !== '10' ? ' expanded' : ''}" data-goal-id="${goal.id}" data-track="${goal.track}">
        <input class="quick-title goal-quick-title" type="text" maxlength="120" autocomplete="off" aria-label="添加具体事情"
          placeholder="添加具体事情" value="${escapeHtml(draft.title)}">
        <input class="quick-points goal-quick-points" type="number" min="0" max="100000" step="1" aria-label="完成积分"
          title="完成积分" value="${escapeHtml(draft.points)}">
        <span class="quick-unit">分</span>
        <label class="check quick-toggle" title="勾选后可反复排入清单、每次完成持续计分">
          <input class="goal-quick-repeat" type="checkbox" ${draft.repeat ? 'checked' : ''}>
          可重复
        </label>
        <button class="small" type="submit" ${draft.busy ? 'disabled' : ''}>${quickAction(draft)}</button>
        <button class="small link" type="button" data-action="new-goal-task-detail" ${draft.busy || draft.pending ? 'disabled' : ''} data-id="${goal.id}">详细</button>
      </form>`;
  }

  function renderGoalDetail(selectedId) {
    const host = el('goalDetail');
    const scheduled = scheduledNodeIds();
    const backBtn = '<div class="mobile-goal-back"><button class="small ghost" type="button" data-action="mobile-goal-nav">← 返回目标目录</button></div>';

    if (!selectedId) {
      host.removeAttribute('data-track');
      host.innerHTML = `
        <div class="goal-empty-state">
          <h3>开始规划你的目标</h3>
          <p>在这里设定一条人生主线或多条支线，拆解子目标与具体事情。新建的事情会安心留在目标里，每天按需挑进今日清单即可。</p>
          <div class="goal-empty-actions">
            <button type="button" data-action="add-root" data-track="main">设定人生主线</button>
            <button class="soft" type="button" data-action="add-root" data-track="side">新建支线</button>
          </div>
        </div>`;
      return;
    }

    if (selectedId === SIDE_LOOSE_ID) {
      const tasks = looseSideTasks();
      const activeTasks = tasks.filter((t) => t.status !== 'completed');
      const doneTasks = tasks.filter((t) => t.status === 'completed');
      host.dataset.track = 'side';
      host.innerHTML = `
        ${backBtn}
        <div class="goal-hero">
          <div class="goal-hero-top">
            <div class="goal-hero-main">
              <div class="goal-hero-title-row">
                <h2>其他支线事情</h2>
                <span class="goal-pill">未归类支线</span>
              </div>
              <p class="goal-hero-desc">此前直接建在支线顶层的零散事情，可在此排入今日、完成或编辑。</p>
            </div>
          </div>
        </div>
        <div class="goal-section">
          <div class="goal-section-head"><h3>具体事情 <span>${activeTasks.length}</span></h3></div>
          <div class="goal-task-list">
            ${activeTasks.map((task, index, group) => renderGoalTaskRow(task, scheduled, index, group)).join('') || '<div class="empty">暂无待办事情</div>'}
          </div>
          ${doneTasks.length ? `
            <details class="done-fold" data-goal-done-fold="${SIDE_LOOSE_ID}" ${state.goalDoneOpen.has(SIDE_LOOSE_ID) ? 'open' : ''}>
              <summary class="done-fold-summary"><span>已完成 <b>${doneTasks.length}</b> 项</span></summary>
              <div class="done-fold-list goal-task-list">${doneTasks.map((task, index, group) => renderGoalTaskRow(task, scheduled, index, group)).join('')}</div>
            </details>` : ''}
        </div>`;
      return;
    }

    const goal = nodeById(selectedId);
    if (!goal) {
      host.innerHTML = '';
      return;
    }

    host.dataset.track = goal.track;
    const ongoing = isOngoingGoal(goal);
    const done = goal.status === 'completed';
    const ancestors = ancestorsOf(goal);
    const kids = childrenOf(goal.id);
    const subgoals = kids.filter((kid) => kid.kind === 'goal');
    const activeSubgoals = ongoing ? subgoals.filter((g) => g.status !== 'completed') : subgoals;
    const doneSubgoals = ongoing ? subgoals.filter((g) => g.status === 'completed') : [];
    const tasks = kids.filter((kid) => kid.kind === 'task');
    const activeTasks = tasks.filter((t) => t.status !== 'completed');
    const doneTasks = tasks.filter((t) => t.status === 'completed');
    const needsNonRepeatingChild = !ongoing && Boolean(goal.repeatOnly);

    const siblings = siblingsOf(goal).filter(node => node.kind === 'goal');
    const siblingIdx = siblings.findIndex((row) => row.id === goal.id);
    const canAddSubgoal = !done && (goal.depth || 0) < 9;

    const breadcrumbs = ancestors.length
      ? `<nav class="goal-breadcrumbs" aria-label="目标路径">${ancestors.map((item) =>
          `<button type="button" data-action="select-goal" data-id="${item.id}">${escapeHtml(item.title)}</button><span>›</span>`
        ).join('')}<span>${escapeHtml(goal.title)}</span></nav>`
      : '';

    const heroActions = [];
    if (!ongoing && !done) {
      if (goal.canComplete) {
        heroActions.push(`<button class="small ${goal.readyToClaim ? '' : 'soft'}" type="button" data-action="complete-node" data-id="${goal.id}">${goal.readyToClaim ? `领取 ${goal.points} 分` : '完成目标'}</button>`);
      } else {
        heroActions.push(`<button class="small ghost" type="button" disabled>${needsNonRepeatingChild ? '需添加一次性子项' : `待完成 ${goal.pendingCount}`}</button>`);
      }
    }
    if (done) {
      heroActions.push(`<button class="small ghost" type="button" data-action="reopen-node" data-id="${goal.id}">撤销完成</button>`);
    }
    heroActions.push(`<button class="small ghost" type="button" data-action="edit-node" data-id="${goal.id}">编辑</button>`);
    heroActions.push(`<button class="small link more-item" type="button" data-action="toggle-goal-more" aria-label="目标更多操作" aria-expanded="${state.goalMoreOpen}">•••</button>`);

    const subgoalSection = (subgoals.length || canAddSubgoal)
      ? `<div class="goal-section">
          <div class="goal-section-head">
            <h3>子目标${subgoals.length ? ` <span>${subgoals.length}</span>` : ''}</h3>
            ${canAddSubgoal ? `<button class="small ghost" type="button" data-action="open-subgoal-composer" data-id="${goal.id}">＋ 新建子目标</button>` : ''}
          </div>
          ${renderSubgoalInlineForm(goal)}
          ${activeSubgoals.length ? `<div class="subgoal-list">${activeSubgoals.map(renderSubgoalRow).join('')}</div>` : ''}
          ${doneSubgoals.length ? `
            <details class="done-fold" data-subgoal-done-fold="${goal.id}" ${state.subgoalDoneOpen.has(goal.id) ? 'open' : ''}>
              <summary class="done-fold-summary">
                <span>已完成子目标 <b>${doneSubgoals.length}</b> 项</span>
                <small>+${doneSubgoals.reduce((s, g) => s + earnedOf(g), 0)} 分</small>
              </summary>
              <div class="done-fold-list subgoal-list">${doneSubgoals.map(renderSubgoalRow).join('')}</div>
            </details>` : ''}
        </div>`
      : '';

    const doneTaskPoints = doneTasks.reduce((sum, task) => sum + earnedOf(task), 0);

    let heroProgressHtml = '';
    if (ongoing && !goal.recent?.activeDays30 && !goal.recent?.points30) {
      heroProgressHtml = '<p class="goal-quiet">近 30 天暂无完成记录</p>';
    } else if (ongoing) {
      const recent = goal.recent;
      const spark14 = Array.isArray(recent.spark14) && recent.spark14.length === 14 ? recent.spark14 : Array(14).fill(0);
      const spark14Active = Array.isArray(recent.spark14Active) && recent.spark14Active.length === 14
        ? recent.spark14Active
        : spark14.map((v) => (v > 0 ? 1 : 0));
      const maxSpark = Math.max(1, ...spark14);
      const activeIn7 = spark14Active.slice(-7).some(Boolean) || recent.points7 > 0;
      const momentumState = activeIn7
        ? { cls: 'active', label: '近期推进中' }
        : { cls: 'idle', label: '近 7 天暂无推进' };
      const baseToday = state.treeToday || shanghaiDate();
      const barsHtml = spark14.map((pts, idx) => {
        const dayKey = addDays(baseToday, idx - 13);
        const active = Boolean(spark14Active[idx] || pts > 0);
        const heightPct = pts > 0 ? Math.max(24, Math.round((pts / maxSpark) * 100)) : active ? 22 : 10;
        const tip = pts > 0
          ? `${shortDate(dayKey)} · +${pts} 分`
          : active
            ? `${shortDate(dayKey)} · 已推进（0 分）`
            : `${shortDate(dayKey)} · 无记录`;
        return `<span role="img" class="goal-spark-bar ${active ? 'active' : ''}" style="height:${heightPct}%" title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}"></span>`;
      }).join('');
      heroProgressHtml = `
        <div class="goal-momentum-card" aria-label="长期目标近期投入节奏">
          <div class="goal-momentum-stats">
            <div class="goal-momentum-item"><span>近 7 天</span><b>+${recent.points7} 分</b></div>
            <div class="goal-momentum-item"><span>近 30 天</span><b>+${recent.points30} 分</b></div>
            <div class="goal-momentum-item"><span>30 天活跃</span><b>${recent.activeDays30} 天</b></div>
            <span class="goal-momentum-badge ${momentumState.cls}">${momentumState.label}</span>
          </div>
          <div class="goal-spark-wrap">
            <div class="goal-spark14" role="img" aria-label="近 14 天投入节奏">${barsHtml}</div>
            <span class="goal-spark-caption">近 14 天节奏</span>
          </div>
        </div>`;
    } else {
      const progress = goal.progress || { done: 0, total: 0, percent: 0 };
      const percent = done ? 100 : progress.percent;
      const statusText = done
        ? '阶段目标已达成'
        : goal.readyToClaim
          ? `全部子项已完成，可领取 ${goal.points} 分`
          : progress.total > 0
            ? `已完成 ${progress.done} / ${progress.total} 项`
            : goal.repeatOnly
              ? '每日重复事项不计入阶段目标完成，请添加一次性子项'
              : '尚未拆解待办子项';
      heroProgressHtml = `
        <div class="goal-progress-card ${done ? 'done' : goal.readyToClaim ? 'ready' : ''}" aria-label="阶段目标进度">
          <div class="goal-progress-head">
            <span class="goal-progress-label">${escapeHtml(statusText)}</span>
            <b class="goal-progress-pct">${percent}%</b>
          </div>
          <div class="meter-track goal-meter"><div class="meter-fill" style="width:${percent}%"></div></div>
        </div>`;
    }

    host.innerHTML = `
      ${backBtn}
      <div class="goal-hero" data-node-id="${goal.id}" data-ongoing="${ongoing ? '1' : '0'}">
        ${breadcrumbs}
        <div class="goal-hero-top">
          <div class="goal-hero-main">
            <div class="goal-hero-title-row">
              <h2>${escapeHtml(goal.title)}</h2>
              <span class="goal-pill ${ongoing ? 'ongoing' : ''}">${ongoing ? '∞ 长期目标' : `阶段目标 · ${goal.points} 分`}</span>
              ${done ? '<span class="goal-pill done">已完成</span>' : ''}
            </div>
            ${goal.description ? `<p class="goal-hero-desc">${escapeHtml(goal.description)}</p>` : ''}
          </div>
          <div class="goal-hero-side">
            <div class="goal-earned-big"><span>已获得</span><b>${earnedOf(goal)}</b><i>分</i></div>
            <div class="goal-hero-actions">${heroActions.join('')}</div>
          </div>
        </div>
        <div class="goal-more-bar${state.goalMoreOpen ? '' : ' hidden'}">
          ${moveControls(goal, siblingIdx, siblings)}
          <button class="small soft" type="button" data-action="wrap-node" data-id="${goal.id}">套上层目标</button>
          <button class="small danger" type="button" data-action="delete-node" data-id="${goal.id}">删除此目标</button>
        </div>
        ${heroProgressHtml}
      </div>

      ${subgoalSection}

      <div class="goal-section">
        <div class="goal-section-head">
          <h3>具体事情 <span>${activeTasks.length}</span></h3>
        </div>
        ${!done ? renderGoalTaskQuickAdd(goal) : ''}
        ${activeTasks.length
          ? `<div class="goal-task-list">${activeTasks.map((task, index, group) => renderGoalTaskRow(task, scheduled, index, group)).join('')}</div>`
          : `<div class="empty">${done ? '该阶段目标已完成' : '还没有具体事情，直接在上方输入回车添加。'}</div>`}
        ${doneTasks.length ? `
          <details class="done-fold" data-goal-done-fold="${goal.id}" ${state.goalDoneOpen.has(goal.id) ? 'open' : ''}>
            <summary class="done-fold-summary">
              <span>已完成 <b>${doneTasks.length}</b> 项</span>
              ${doneTaskPoints > 0 ? `<small>+${doneTaskPoints} 分</small>` : ''}
            </summary>
            <div class="done-fold-list goal-task-list">
              ${doneTasks.map((task, index, group) => renderGoalTaskRow(task, scheduled, index, group)).join('')}
            </div>
          </details>` : ''}
      </div>`;
  }

  function renderGoals() {
    const requested = state.selectedGoalId;
    const selectedId = ensureSelectedGoal();
    if (!selectedId || (requested && requested !== selectedId)) state.mobileGoalPane = 'nav';
    rememberView();
    el('goalsShell').dataset.mobilePane = state.mobileGoalPane;
    renderGoalNav(selectedId);
    renderGoalDetail(selectedId);
  }

  // ---------- 复盘驾驶舱（周期指标 / 热力图 / 趋势 / 精力分布 / 里程碑） ----------
  function reviewDayMetric(day, trackFilter) {
    if (!day) return { points: 0, doneCount: 0 };
    if (trackFilter === 'all') {
      return { points: Number(day.points?.total || 0), doneCount: Number(day.doneCount?.total || 0) };
    }
    return { points: Number(day.points?.[trackFilter] || 0), doneCount: Number(day.doneCount?.[trackFilter] || 0) };
  }

  function computeHeatmapThresholds(days, trackFilter) {
    const positives = days
      .map((day) => reviewDayMetric(day, trackFilter).points)
      .filter((pts) => pts > 0)
      .sort((a, b) => a - b);
    if (!positives.length) return [1, 10, 25, 50];
    const pick = (ratio) => positives[Math.min(positives.length - 1, Math.floor((positives.length - 1) * ratio))];
    const q1 = Math.max(1, pick(0.25));
    const q2 = Math.max(q1 + 1, pick(0.55));
    const q3 = Math.max(q2 + 1, pick(0.82));
    return [1, q1, q2, q3];
  }

  function heatmapLevel(points, doneCount, thresholds) {
    if (points <= 0 && doneCount <= 0) return 0;
    if (points <= 0) return 1;
    if (points < thresholds[1]) return 1;
    if (points < thresholds[2]) return 2;
    if (points < thresholds[3]) return 3;
    return 4;
  }

  function moveHeatmapCursor(button, focus = false) {
    if (!button) return;
    const current = el('reviewRoot').querySelector('.heatmap-cell[tabindex="0"]');
    if (current !== button) {
      if (current) current.tabIndex = -1;
      button.tabIndex = 0;
    }
    if (focus) {
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  // 单日的请求和返回都只更新摘要，保留整年格子的焦点和滚动位置。
  function updateHeatmapPreview() {
    const slot = el('heatmapPreviewSlot');
    if (!slot || !state.review) return;
    const selected = state.reviewSelectedDate;
    const root = el('reviewRoot');
    const prev = root.querySelector('.heatmap-cell.selected');
    const next = selected && root.querySelector(`.heatmap-cell[data-date="${selected}"]`);
    if (prev && prev !== next) {
      prev.classList.remove('selected');
      prev.setAttribute('aria-pressed', 'false');
    }
    if (next && prev !== next) {
      next.classList.add('selected');
      next.setAttribute('aria-pressed', 'true');
    }
    const focusedAction = slot.contains(document.activeElement) && document.activeElement.dataset.action;
    slot.innerHTML = renderHeatmapPreview(state.review);
    if (focusedAction) slot.querySelector(`[data-action="${focusedAction}"]`)?.focus({ preventScroll: true });
  }

  function renderHeatmapPreview(review) {
    const selected = state.reviewSelectedDate;
    if (!selected) return '';
    const record = review.heatmapDays?.find(day => day.date === selected) || {
      date: selected,
      points: { main: 0, side: 0, daily: 0, total: 0 },
      doneCount: { main: 0, side: 0, daily: 0, total: 0 },
    };
    const detail = state.reviewDayDetail && state.reviewDayDetail.date === selected ? state.reviewDayDetail : null;
    const trackChips = TRACKS.map((track) => {
      const pts = Number(record.points[track] || 0);
      const cnt = Number(record.doneCount[track] || 0);
      return `<span class="chip ${pts > 0 ? 'points' : ''}" data-track="${track}">${TRACK_LABELS[track]} +${pts} 分 · ${cnt} 项</span>`;
    }).join('');

    let itemsHtml = '';
    if (detail?.loading) {
      itemsHtml = '<p class="muted review-preview-note">正在读取当日完成事项...</p>';
    } else if (detail?.error) {
      itemsHtml = `<p class="muted review-preview-note">当日明细读取失败：${escapeHtml(detail.error)}</p>`;
    } else if (detail?.day) {
      const doneItems = (detail.day.items || []).filter((item) => item.doneAt);
      const goalCredits = (detail.day.credits || []).filter((row) => row.reason === 'goal');
      if (doneItems.length || goalCredits.length) {
        const rows = [
          ...goalCredits.map((row) => `
            <div class="review-preview-row" data-track="${row.track}">
              <span>${TRACK_LABELS[row.track]}目标</span>
              <strong>${escapeHtml(row.title)}</strong>
              <b>+${row.delta} 分</b>
            </div>`),
          ...doneItems.map((item) => `
            <div class="review-preview-row" data-track="${item.track}">
              <span>${TRACK_LABELS[item.track]}</span>
              <strong>${escapeHtml(item.title)}</strong>
              <b>${Number(item.earnedPoints || 0) > 0 ? '+' + item.earnedPoints + ' 分' : '已完成'}</b>
            </div>`),
        ];
        itemsHtml = `<div class="review-preview-list">${rows.join('')}</div>`;
      } else if (record.points.total === 0 && record.doneCount.total === 0) {
        itemsHtml = '<p class="muted review-preview-note">这一天暂无完成记录，可点击右侧按钮前往补录或查看。</p>';
      } else {
        itemsHtml = '<p class="muted review-preview-note">当日记录来自目标直接完成或已删除的历史事项。</p>';
      }
    }

    return `
      <div class="heatmap-day-preview" role="region" aria-label="所选日期摘要">
        <div class="heatmap-preview-head">
          <div class="heatmap-preview-title">
            <strong>${escapeHtml(formatDateLabel(selected).replace('周', ' 周'))}</strong>
            <span class="muted">${selected} · 共 +${record.points.total} 分 · ${record.doneCount.total} 项完成</span>
          </div>
          <div class="heatmap-preview-actions">
            <button class="small soft" type="button" data-action="review-open-day" data-date="${selected}">查看该日清单 →</button>
            <button class="icon-btn" type="button" data-action="review-close-day" aria-label="收起当日摘要">×</button>
          </div>
        </div>
        <div class="heatmap-preview-chips">${trackChips}</div>
        ${itemsHtml}
      </div>`;
  }

  function renderReviewHeatmap(review, trackFilter) {
    const today = review.today || shanghaiDate();
    const start = review.heatmapStart || addDays(today, -364);
    const dayByDate = new Map((review.heatmapDays || []).map((day) => [day.date, day]));
    const thresholds = computeHeatmapThresholds(review.heatmapDays || [], trackFilter);

    const weeks = [];
    let cursor = start;
    let guard = 0;
    while (cursor <= today && guard < 60) {
      const cells = [];
      for (let d = 0; d < 7; d += 1) {
        const dateKey = addDays(cursor, d);
        if (dateKey > today) {
          cells.push(null);
        } else {
          const rec = dayByDate.get(dateKey) || null;
          const metric = reviewDayMetric(rec, trackFilter);
          cells.push({
            date: dateKey,
            points: metric.points,
            doneCount: metric.doneCount,
            level: heatmapLevel(metric.points, metric.doneCount, thresholds),
          });
        }
      }
      weeks.push({ start: cursor, cells });
      cursor = addDays(cursor, 7);
      guard += 1;
    }

    let lastMonth = '';
    const monthLabels = weeks.map((week, idx) => {
      const firstValid = week.cells.find(Boolean);
      const month = firstValid ? firstValid.date.slice(0, 7) : '';
      let label = '';
      if (month && month !== lastMonth) {
        if (weeks.length - idx >= 2 && (idx || weeks[1].start.slice(0, 7) === month)) {
          label = `${Number(month.slice(5, 7))}月`;
        }
        lastMonth = month;
      }
      return `<span class="heatmap-month">${label}</span>`;
    }).join('');

    const yearActiveDays = (review.heatmapDays || []).filter((day) => {
      const m = reviewDayMetric(day, trackFilter);
      return m.points > 0 || m.doneCount > 0;
    }).length;
    const yearPoints = (review.heatmapDays || []).reduce((sum, day) => sum + reviewDayMetric(day, trackFilter).points, 0);

    const cursorDate = state.reviewSelectedDate >= start && state.reviewSelectedDate <= today
      ? state.reviewSelectedDate : today;
    const colsHtml = weeks.map((week) => `
      <div class="heatmap-col">${week.cells.map((cell) => {
        if (!cell) return '<span class="heatmap-spacer" aria-hidden="true"></span>';
        const selected = state.reviewSelectedDate === cell.date;
        const tip = cell.points > 0 || cell.doneCount > 0
          ? `${cell.date} · +${cell.points} 分 · ${cell.doneCount} 项完成`
          : `${cell.date} · 无推进记录`;
        return `<button class="heatmap-cell ${selected ? 'selected' : ''}" type="button"
          tabindex="${cell.date === cursorDate ? 0 : -1}" data-action="review-select-day" data-date="${cell.date}" data-level="${cell.level}"
          aria-pressed="${selected}" aria-label="${escapeHtml(tip)}" title="${escapeHtml(tip)}"></button>`;
      }).join('')}</div>`).join('');

    return `
      <section class="panel review-card review-heatmap-card" data-filter="${trackFilter}">
        <div class="review-card-head">
          <h3>近一年活跃热力图</h3>
          <div class="heatmap-legend" aria-hidden="true">
            <span>少</span>
            <i data-level="0"></i><i data-level="1"></i><i data-level="2"></i><i data-level="3"></i><i data-level="4"></i>
            <span>多</span>
          </div>
          <p class="muted">活跃 ${yearActiveDays} 天 · 累计 +${yearPoints} 分 · 点选日期看明细</p>
        </div>
        <div class="heatmap-scroll">
          <div class="heatmap-matrix">
            <div class="heatmap-months" style="--weeks:${weeks.length}">
              <span class="heatmap-corner"></span>
              ${monthLabels}
            </div>
            <div class="heatmap-body">
              <div class="heatmap-weekdays" aria-hidden="true">
                <span>一</span><span></span><span>三</span><span></span><span>五</span><span></span><span>日</span>
              </div>
              <div class="heatmap-grid" role="group" aria-label="每日活跃度，方向键移动，回车查看当日摘要" style="--weeks:${weeks.length}">${colsHtml}</div>
            </div>
          </div>
        </div>
        <div id="heatmapPreviewSlot" aria-live="polite">${renderHeatmapPreview(review)}</div>
      </section>`;
  }

  function renderReviewTrend(review, trackFilter) {
    const mode = state.reviewTrendMode === 'monthly' ? 'monthly' : 'weekly';
    const series = mode === 'monthly' ? (review.monthly || []) : (review.weekly || []);
    const valueOf = (bucket) => (trackFilter === 'all' ? Number(bucket.total || 0) : Number(bucket[trackFilter] || 0));
    const maxVal = Math.max(0, ...series.map(valueOf));
    const safeMax = Math.max(1, maxVal);
    const totalTrend = series.reduce((sum, bucket) => sum + valueOf(bucket), 0);

    const legendTracks = trackFilter === 'all' ? TRACKS : [trackFilter];
    const legendHtml = legendTracks.map((track) =>
      `<span class="trend-legend-item" data-track="${track}"><i></i>${TRACK_LABELS[track]}</span>`
    ).join('');

    const periodLabel = bucket => bucket.isCurrent ? (mode === 'monthly' ? '本月' : '本周') : bucket.label;
    const label = (mode === 'monthly' ? '近12个月' : '近12周') +
      (trackFilter === 'all' ? '三轨' : TRACK_LABELS[trackFilter]) + '积分趋势，' +
      series.map(bucket => `${periodLabel(bucket)} ${valueOf(bucket)} 分`).join('，');
    const barsHtml = series.map((bucket) => {
      const val = valueOf(bucket);
      const heightPct = val > 0 ? Math.max(6, Math.round((val / safeMax) * 100)) : 0;
      const segOrder = trackFilter === 'all' ? ['daily', 'side', 'main'] : [trackFilter];
      const segs = val > 0
        ? segOrder
            .filter((track) => Number(bucket[track] || 0) > 0)
            .map((track) => {
              const share = (Number(bucket[track] || 0) / val) * 100;
              return `<span class="trend-seg" data-track="${track}" style="height:${share.toFixed(2)}%"></span>`;
            }).join('')
        : '';
      const rangeText = mode === 'monthly' ? bucket.month : `${bucket.start} ~ ${bucket.end}`;
      const detailTip = trackFilter === 'all'
        ? `${rangeText}：共 +${bucket.total} 分（主线 ${bucket.main} · 支线 ${bucket.side} · 日常 ${bucket.daily}），完成 ${bucket.doneCount} 项`
        : `${rangeText}：${TRACK_LABELS[trackFilter]} +${val} 分`;
      const xLabel = periodLabel(bucket);
      return `
        <div class="trend-col ${bucket.isCurrent ? 'current' : ''}" title="${escapeHtml(detailTip)}">
          <span class="trend-val">${val > 0 ? val : ''}</span>
          <div class="trend-bar-slot">
            <div class="trend-stack" style="height:${heightPct}%">${segs}</div>
          </div>
          <span class="trend-label">${escapeHtml(xLabel)}</span>
        </div>`;
    }).join('');

    return `
      <section class="panel review-card review-trend-card">
        <div class="review-card-head">
          <div>
            <h3>投入趋势</h3>
            <p class="muted">${mode === 'monthly' ? '近 12 个自然月' : '近 12 个自然周（周一至周日）'} · 共 +${totalTrend} 分</p>
          </div>
          <div class="review-trend-tools">
            <div class="trend-legend">${legendHtml}</div>
            <div class="segmented" role="group" aria-label="趋势时间粒度">
              <button class="seg-btn ${mode === 'weekly' ? 'active' : ''}" type="button" aria-pressed="${mode === 'weekly'}" data-action="review-trend-mode" data-mode="weekly">按周</button>
              <button class="seg-btn ${mode === 'monthly' ? 'active' : ''}" type="button" aria-pressed="${mode === 'monthly'}" data-action="review-trend-mode" data-mode="monthly">按月</button>
            </div>
          </div>
        </div>
        ${maxVal > 0
          ? `<div class="trend-chart" data-mode="${mode}" tabindex="0" role="img" aria-label="${escapeHtml(label)}">${barsHtml}</div>`
          : '<div class="empty">该筛选条件下近 12 个周期还没有正向积分记录。</div>'}
      </section>`;
  }

  function renderReviewGoalDistribution(rangeData, rangeSpec, trackFilter) {
    if (trackFilter === 'daily') {
      return `
        <section class="panel review-card review-goals-card">
          <div class="review-card-head">
            <div>
              <h3>目标精力分布</h3>
              <p class="muted">${rangeSpec.label} · 主线一级子目标与各顶层支线</p>
            </div>
          </div>
          <div class="empty">日常事项直接记录在每日清单中，不挂载目标。<br>${rangeSpec.label}日常累计获得 <b>+${rangeData.dailyPoints || 0} 分</b>。</div>
        </section>`;
    }

    const filteredGoals = (rangeData.goals || []).filter((item) => trackFilter === 'all' || item.track === trackFilter);
    const totalPoints = filteredGoals.reduce((sum, item) => sum + Number(item.points || 0), 0);
    const rowsHtml = filteredGoals.map((item) => {
      const share = totalPoints > 0 ? (item.points / totalPoints) * 100 : 0;
      const percent = share > 0 && share < 1 ? '<1%' : share > 99 && share < 100 ? '>99%' : Math.round(share) + '%';
      const clickable = Boolean(item.id && !item.isDeleted);
      const tag = clickable ? 'button' : 'div';
      const attrs = clickable
        ? `type="button" data-action="review-goto-goal" data-id="${escapeHtml(item.id)}"`
        : '';
      return `
        <${tag} class="dist-row ${clickable ? 'clickable' : ''}" data-track="${item.track}" ${attrs}>
          <span class="dist-row-top">
            <span class="dist-title">
              <i class="dist-dot" aria-hidden="true"></i>
              <strong title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</strong>
              ${item.isOngoing ? '<span class="dist-ongoing" role="img" aria-label="长期目标" title="长期目标">∞</span>' : ''}
            </span>
            <span class="dist-figures"><b>+${item.points} 分</b><small>${escapeHtml(percent)}</small></span>
          </span>
          <span class="meter-track dist-meter" aria-hidden="true">${share > 0 ? `<span class="meter-fill" style="width:${share}%"></span>` : ''}</span>
        </${tag}>`;
    }).join('');

    const dailyFootnote = trackFilter === 'all' && Number(rangeData.dailyPoints || 0) > 0
      ? `<p class="review-footnote muted">同期日常事项另获得 +${rangeData.dailyPoints} 分（未计入目标占比）</p>`
      : '';

    return `
      <section class="panel review-card review-goals-card">
        <div class="review-card-head">
          <div>
            <h3>目标精力分布</h3>
            <p class="muted">${rangeSpec.label} · 主线一级子目标与各顶层支线</p>
          </div>
          ${totalPoints > 0 ? `<span class="chip points">目标共 +${totalPoints} 分</span>` : ''}
        </div>
        ${rowsHtml ? `<div class="dist-list">${rowsHtml}</div>${dailyFootnote}` : `<div class="empty">${rangeSpec.label}暂无主线或支线目标入账记录。</div>`}
      </section>`;
  }

  function renderReviewMilestones(review, trackFilter) {
    if (trackFilter === 'daily') {
      return `
        <section class="panel review-card review-milestones-card">
          <div class="review-card-head">
            <div>
              <h3>人生里程碑</h3>
              <p class="muted">已完成的阶段目标时间线</p>
            </div>
          </div>
          <div class="empty">日常轨道没有阶段目标，切回「全部」「主线」或「支线」即可查看人生里程碑。</div>
        </section>`;
    }
    const items = (review.milestones || []).filter((item) => trackFilter === 'all' || item.track === trackFilter);
    const listHtml = items.map((item) => `
      <button class="milestone-item" type="button" data-track="${item.track}" data-action="review-goto-goal" data-id="${escapeHtml(item.id)}">
        <span class="milestone-rail" aria-hidden="true"><i class="milestone-node"></i></span>
        <div class="milestone-body">
          <div class="milestone-meta">
            <time>${escapeHtml(item.completedDate || '历史记录')}</time>
            <span class="chip" data-track="${item.track}">${TRACK_LABELS[item.track]}</span>
            ${item.path?.length ? `<span class="milestone-path">${escapeHtml(item.path.join(' › '))}</span>` : ''}
          </div>
          <div class="milestone-title-row">
            <strong>${escapeHtml(item.title)}</strong>
            <span class="milestone-score">累计 +${item.earnedPoints} 分</span>
          </div>
        </div>
      </button>`).join('');

    return `
      <section class="panel review-card review-milestones-card">
        <div class="review-card-head">
          <div>
            <h3>人生里程碑</h3>
            <p class="muted">真实达成的阶段目标，按完成时间倒序沉淀</p>
          </div>
          ${items.length ? `<span class="chip done">已达成 ${items.length} 个</span>` : ''}
        </div>
        ${listHtml
          ? `<div class="milestone-list">${listHtml}</div>`
          : '<div class="empty">完成的阶段目标会按时间沉淀在这里，成为你的人生里程碑。</div>'}
      </section>`;
  }

  // Stay with the latest period on first display and rotation. Keep an
  // earlier position if the reader intentionally panned into the past.
  const reviewEnds = new WeakMap();
  function positionTimeline(node, left) {
    if (!node?.clientWidth) return;
    const end = node.scrollWidth - node.clientWidth;
    if (left !== undefined) node.scrollLeft = left ?? end;
    else if (node.scrollLeft >= (reviewEnds.get(node) ?? 0) - 1) node.scrollLeft = end;
    reviewEnds.set(node, end);
  }
  const reviewResize = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    for (const entry of entries) positionTimeline(entry.target);
  }) : null;

  function earlierPosition(node) {
    if (!node?.clientWidth || node.scrollLeft + node.clientWidth >= node.scrollWidth - 1) return null;
    return node.scrollLeft;
  }

  function renderReview() {
    rememberView();
    const host = el('reviewRoot');
    if (!host) return;
    const focus = host.contains(document.activeElement) ? document.activeElement : null;
    reviewResize?.disconnect();
    const heatmapLeft = earlierPosition(host.querySelector('.heatmap-scroll'));
    const trendLeft = earlierPosition(host.querySelector(`.trend-chart[data-mode="${state.reviewTrendMode}"]`));

    const review = state.review;
    if (!review) {
      host.innerHTML = state.reviewError
        ? `<div class="panel review-card"><div class="empty"><span role="status">复盘数据读取失败：${escapeHtml(state.reviewError)}</span><button type="button" data-action="retry-review">重试</button></div></div>`
        : '<div class="panel review-card"><div class="empty" role="status">正在汇总复盘数据...</div></div>';
      return;
    }

    const rangeSpec = REVIEW_RANGES.find((item) => item.id === state.reviewRange) || REVIEW_RANGES[1];
    const trackFilter = state.reviewTrack || 'all';
    const rangeData = review.ranges?.[rangeSpec.id] || { summary: {}, goals: [], totalGoalPoints: 0, dailyPoints: 0 };
    const kpi = rangeData.summary?.[trackFilter] || { points: 0, prevPoints: null, deltaPoints: null, activeDays: 0, doneCount: 0 };
    const streak = review.streaks?.[trackFilter] || { current: 0, longest: 0, activeToday: false, pendingToday: false };

    let deltaHtml = '<span class="kpi-sub muted">全部历史正向累计</span>';
    if (kpi.deltaPoints !== null && kpi.deltaPoints !== undefined) {
      const sign = kpi.deltaPoints > 0 ? '+' : '';
      const cls = kpi.deltaPoints > 0 ? 'up' : kpi.deltaPoints < 0 ? 'down' : 'flat';
      const txt = kpi.deltaPoints === 0 ? `较${rangeSpec.prevLabel}持平` : `较${rangeSpec.prevLabel} ${sign}${kpi.deltaPoints} 分`;
      deltaHtml = `<span class="kpi-sub kpi-delta ${cls}">${txt}</span>`;
    }

    const activeSub = rangeSpec.days
      ? `占周期 ${Math.round((kpi.activeDays / rangeSpec.days) * 100)}%（共 ${rangeSpec.days} 天）`
      : '有正向推进记录的自然日';
    const streakSub = streak.pendingToday
      ? `今日待延续 · 历史最长 ${streak.longest} 天`
      : streak.activeToday && streak.current > 0
        ? `今日已延续 · 历史最长 ${streak.longest} 天`
        : `历史最长 ${streak.longest} 天`;
    const doneSub = rangeSpec.days
      ? `日均 ${(kpi.doneCount / rangeSpec.days).toFixed(1)} 项（含事情与目标）`
      : '含完成事情与阶段目标';

    const rangeDesc = rangeData.start ? `${rangeSpec.label} · ${rangeData.start} 至 ${rangeData.end}` : '全部历史正向记录';
    const trackAttr = trackFilter === 'all' ? '' : ` data-track="${trackFilter}"`;

    host.innerHTML = `
      <header class="panel review-head">
        <div class="review-head-title">
          <h2>复盘与进度轨迹</h2>
          <p class="muted">${escapeHtml(rangeDesc)}</p>
        </div>
        <div class="review-controls">
          <div class="segmented" role="group" aria-label="统计周期">
            ${REVIEW_RANGES.map((item) => `
              <button class="seg-btn ${item.id === rangeSpec.id ? 'active' : ''}" type="button"
                aria-pressed="${item.id === rangeSpec.id}" data-action="review-range" data-range="${item.id}">${item.label}</button>`).join('')}
          </div>
          <div class="segmented" role="group" aria-label="轨道筛选">
            ${REVIEW_TRACKS.map((item) => `
              <button class="seg-btn ${item.id === trackFilter ? 'active' : ''}" type="button"
                ${item.id !== 'all' ? `data-track="${item.id}"` : ''}
                aria-pressed="${item.id === trackFilter}" data-action="review-track" data-filter="${item.id}">${item.label}</button>`).join('')}
          </div>
        </div>
      </header>

      <section class="review-kpis" aria-label="周期核心指标">
        <article class="panel kpi-card"${trackAttr}>
          <span class="kpi-label">累计获分</span>
          <strong class="kpi-value">+${kpi.points}<i>分</i></strong>
          ${deltaHtml}
        </article>
        <article class="panel kpi-card">
          <span class="kpi-label">活跃天数</span>
          <strong class="kpi-value">${kpi.activeDays}<i>天</i></strong>
          <span class="kpi-sub muted">${activeSub}</span>
        </article>
        <article class="panel kpi-card">
          <span class="kpi-label">连续推进</span>
          <strong class="kpi-value">${streak.current}<i>天</i></strong>
          <span class="kpi-sub ${streak.pendingToday ? 'kpi-pending' : 'muted'}">${streakSub}</span>
        </article>
        <article class="panel kpi-card">
          <span class="kpi-label">完成事项</span>
          <strong class="kpi-value">${kpi.doneCount}<i>项</i></strong>
          <span class="kpi-sub muted">${doneSub}</span>
        </article>
      </section>

      ${renderReviewHeatmap(review, trackFilter)}
      ${renderReviewTrend(review, trackFilter)}

      <div class="review-bottom">
        ${renderReviewGoalDistribution(rangeData, rangeSpec, trackFilter)}
        ${renderReviewMilestones(review, trackFilter)}
      </div>`;

    for (const node of host.querySelectorAll('.heatmap-scroll, .trend-chart')) {
      positionTimeline(node, node.matches('.trend-chart') ? trendLeft : heatmapLeft);
      reviewResize?.observe(node);
    }
    if (focus?.matches('.trend-chart')) {
      host.querySelector('.trend-chart')?.focus({ preventScroll: true });
    } else if (focus?.matches('.heatmap-cell')) {
      moveHeatmapCursor(host.querySelector(`.heatmap-cell[data-date="${focus.dataset.date}"]`), true);
    } else if (focus?.matches('.seg-btn, .heatmap-preview-actions button')) {
      const action = focus.dataset.action;
      const pressed = focus.matches('.seg-btn') ? '[aria-pressed="true"]' : '';
      host.querySelector(`[data-action="${action}"]${pressed}`)?.focus({ preventScroll: true });
    }
  }

  // ---------- 生命商店 ----------
  function rewardAvailable(reward, balance) {
    return reward.isActive && reward.stock !== 0 && reward.cost <= balance;
  }

  function renderReward(reward, balance) {
    const soldOut = reward.stock !== null && reward.stock <= 0;
    const short = balance < reward.cost;
    const busy = pendingRewards.has(reward.id);
    const canRedeem = rewardAvailable(reward, balance) && !busy;
    let btnLabel = '兑换';
    if (busy) btnLabel = '兑换中…';
    else if (!reward.isActive) btnLabel = '已下架';
    else if (soldOut) btnLabel = '已兑完';
    else if (short) btnLabel = `还差 ${reward.cost - balance} 分`;
    const afford = Math.max(0, Math.min(100, Math.round((balance / reward.cost) * 100)));
    const title = escapeHtml(reward.title);
    const description = escapeHtml(reward.description);
    const note = (reward.description || '').length > 46 || description.includes('\n')
      ? `<details class="reward-note"><summary>奖励说明</summary><p>${description}</p></details>`
      : description ? `<p>${description}</p>` : '';
    return `
      <article class="reward ${reward.isActive ? '' : 'off'}" data-track="${reward.track}" data-reward="${reward.id}">
        <div class="reward-info">
          <strong>${title}</strong>
          ${note}
        </div>
        <div class="reward-price">
          <span class="reward-cost">${reward.cost}<i>分</i></span>
          ${short && reward.isActive && !soldOut
            ? `<div class="meter-track" aria-hidden="true"><div class="meter-fill" style="width:${afford}%"></div></div>` : ''}
        </div>
        <div class="reward-meta">
          <span>${reward.stock === null ? '不限次数' : `剩 ${reward.stock} 次`}</span>
          <span>已兑 ${reward.redeemedCount} 次</span>
        </div>
        <div class="reward-actions">
          <button class="ghost" type="button" data-action="edit-reward" data-id="${reward.id}" aria-label="编辑${title}">编辑</button>
          <button type="button" data-action="redeem" data-id="${reward.id}" aria-label="${btnLabel}，${title}，${reward.cost} ${TRACK_LABELS[reward.track]}积分" ${canRedeem ? '' : 'disabled'}>${btnLabel}</button>
        </div>
      </article>`;
  }

  // 货架刷新会替换按钮。按奖励和操作找回键盘位置，售罄时留在同一奖励。
  function shopControl(source) {
    if (!source || state.tab !== 'shop') return null;
    const track = source.dataset.track || source.closest('.shelf')?.dataset.track;
    const id = source.dataset.id || source.closest('.reward')?.dataset.reward;
    const action = source.dataset.action || 'redeem';
    const choices = el('shopShelves').querySelectorAll('button');
    const same = Array.from(choices).find(button => button.dataset.action === action &&
      (id ? button.dataset.id === id : button.dataset.track === track));
    if (same && !same.disabled) return same;
    if (same) {
      const card = same.closest('.reward');
      card.tabIndex = -1;
      return card;
    }
    return Array.from(choices).find(button => button.dataset.track === track && button.dataset.action === 'new-reward')
      || el('shopShelves').querySelector('button') || el('shopTrack');
  }

  el('shopReady').addEventListener('change', renderShop);
  el('shopTrack').addEventListener('change', renderShop);
  function renderShop() {
    rememberView();
    if (state.tab !== 'shop') return;
    syncShopView();
    if (state.shopView !== 'rewards') return;
    const shelves = el('shopShelves');
    const active = shelves.contains(document.activeElement) ? document.activeElement : null;
    const openNotes = new Set(Array.from(shelves.querySelectorAll('details[open]'), note => note.closest('.reward').dataset.reward));
    function restoreShelf() {
      for (const note of shelves.querySelectorAll('details')) {
        if (openNotes.has(note.closest('.reward').dataset.reward)) note.open = true;
      }
      if (!active || activeModal()) return;
      const sameNote = active.matches('summary') && Array.from(shelves.querySelectorAll('summary')).find(item =>
        item.closest('.reward').dataset.reward === active.closest('.reward')?.dataset.reward);
      (sameNote || shopControl(active))?.focus({ preventScroll: true });
    }
    const shop = state.shop;
    if (!shop || state.shopError) {
      const retry = state.shopError
        ? `<div class="empty"><span role="status">商店读取失败：${escapeHtml(state.shopError)}</span><button type="button" data-action="retry-shop">重试</button></div>`
        : '<div class="empty" role="status">正在读取商店...</div>';
      shelves.innerHTML = retry;
      restoreShelf();
      return;
    }

    const selected = el('shopTrack').value;
    const ready = el('shopReady').checked;
    shelves.classList.toggle('one-shelf', Boolean(selected));
    shelves.innerHTML = (selected ? [selected] : TRACKS).map((track) => {
      const balance = state.wallet[track];
      const rewards = shop.rewards.filter(reward => reward.track === track && (!ready || rewardAvailable(reward, balance)));
      return `
        <section class="shelf" data-track="${track}" style="--shelf-rows:${1 + Math.max(1, rewards.length)}">
          <div class="shelf-head">
            <h3>${ICONS[track]}${TRACK_LABELS[track]}奖励</h3>
            <span>可用 <b>${balance}</b> 分</span>
            <button class="soft" type="button" data-action="new-reward" data-track="${track}" aria-label="新增${TRACK_LABELS[track]}奖励">＋ 新增</button>
          </div>
          ${rewards.length ? rewards.map((reward) => renderReward(reward, balance)).join('') : ready ? '<div class="empty">暂无可兑换奖励</div>' : '<div class="empty">暂无奖励</div>'}
        </section>`;
    }).join('');
    restoreShelf();
  }

  // ---------- 生命商店记录 ----------
  const shopViews = Array.from(el('shopViews').querySelectorAll('[role="tab"]'));
  let shopHistory = null;
  const updatingRedemptions = new Set();

  function clearShopHistory() {
    shopHistory = null;
    window.WF_SITE_CONFIG?.cancelRead?.('shop-history');
    el('shopLedger').replaceChildren();
    el('shopRedemptions').replaceChildren();
    el('shopHistoryStatus').textContent = '';
    el('shopHistoryMore').hidden = el('shopHistoryTop').hidden = true;
  }

  function syncShopView() {
    const kind = state.shopView;
    for (const tab of shopViews) {
      const active = tab.dataset.shopView === kind;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      el(tab.getAttribute('aria-controls')).hidden = !active;
    }
    el('shopReadyFilter').hidden = kind !== 'rewards';
    el('shopPendingFilter').hidden = kind !== 'redemptions';
    el('shopHistory').hidden = kind === 'rewards';
    if (kind === 'rewards') {
      if (shopHistory) clearShopHistory();
      return;
    }
    const pending = kind === 'redemptions' && el('shopPending').checked;
    const track = el('shopTrack').value;
    if (shopHistory && shopHistory.kind === kind && shopHistory.pending === pending && shopHistory.track === track) return;
    clearShopHistory();
    const panel = el(kind === 'redemptions' ? 'shopRedemptions' : 'shopLedger');
    panel.innerHTML = '<ul class="history-list"></ul>';
    shopHistory = { kind, pending, track, list: panel.firstElementChild, items: new Map(),
      before: '', loading: false, error: '', restart: false, stale: false };
    loadHistoryPage(shopHistory);
  }

  function historyRow(view, item) {
    const redeem = view.kind === 'redemptions';
    const title = escapeHtml(redeem ? item.rewardTitle : item.title || '（已删除）');
    const date = String(redeem ? item.redeemedAt : item.createdAt).replace('T', ' ').slice(0, 16);
    const label = redeem ? (item.fulfilledAt ? '已兑现' : '待兑现') : REASON_LABELS[item.reason] || item.reason;
    const delta = redeem ? -item.cost : item.delta;
    const action = item.fulfilledAt ? '撤销兑现' : '标记兑现';
    const busy = updatingRedemptions.has(item.id);
    return `<li class="history-row" data-record="${escapeHtml(item.id)}" data-track="${item.track}" tabindex="-1">
      <div class="record-title"><strong>${title}</strong><span>${escapeHtml(date)}${!redeem && item.planDate && item.planDate !== date.slice(0, 10) ? ' · 计划 ' + escapeHtml(item.planDate) : ''}</span></div>
      <span class="record-track">${ICONS[item.track]}${TRACK_LABELS[item.track]}</span>
      <span class="record-state ${redeem && item.fulfilledAt ? 'done' : ''}">${escapeHtml(label)}</span>
      <span class="delta ${delta >= 0 ? 'plus' : 'minus'}">${delta > 0 ? '+' : ''}${delta} 分</span>
      ${redeem ? `<button type="button" class="${item.fulfilledAt ? 'ghost' : 'soft'}" data-id="${escapeHtml(item.id)}" data-action="fulfill" aria-label="${action}，${title}" ${busy ? 'aria-disabled="true"' : ''}>${busy ? '处理中…' : action}</button>` : ''}
    </li>`;
  }

  function updateHistoryFoot(view) {
    const more = el('shopHistoryMore');
    const count = view.items.size;
    const what = view.kind === 'ledger' ? '积分明细' : view.pending ? '待兑现奖励' : '兑换记录';
    const status = el('shopHistoryStatus');
    status.textContent = view.error || (view.loading ? '正在读取' + what + '…' :
      count ? `已显示 ${count} 笔${view.before ? '' : '，已到末尾'}` : '暂无' + what);
    status.classList.toggle('is-error', Boolean(view.error));
    if (!view.loading) more.hidden = !view.error && !view.before;
    more.textContent = view.restart ? '重新加载' : view.error ? '重试' : view.loading ? '读取中…' : '加载更多';
    more.setAttribute('aria-disabled', String(view.loading));
    el('shopHistoryTop').hidden = count < 6 && !view.stale;
    el('shopHistoryTop').textContent = view.stale ? '查看更新 ↑' : '回到顶部 ↑';
    view.list.setAttribute('aria-busy', String(view.loading));
  }

  async function loadHistoryPage(view) {
    if (!view || view !== shopHistory || view.loading) return;
    const params = new URLSearchParams({ kind: view.kind, track: view.track, limit: '20' });
    if (view.pending) params.set('pending', '1');
    if (view.before) params.set('before', view.before);
    view.loading = true;
    view.error = '';
    const revision = lifeRevision;
    updateHistoryFoot(view);
    try {
      const { items, nextBefore } = await api('/life/shop/history?' + params, { readGroup: 'shop-history' });
      if (view !== shopHistory || revision !== lifeRevision) return;
      const moveFocus = document.activeElement === el('shopHistoryMore');
      const start = view.list.childElementCount;
      let rows = '';
      for (const item of items) {
        if (view.items.has(item.id)) continue;
        view.items.set(item.id, item);
        rows += historyRow(view, item);
      }
      view.list.insertAdjacentHTML('beforeend', rows);
      view.before = nextBefore || '';
      if (moveFocus) {
        const row = view.list.children[start];
        if (row) {
          (row.querySelector('button') || row).focus({ preventScroll: true });
          row.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        } else if (!view.before) el('shop-' + view.kind).focus();
      }
    } catch (error) {
      if (view !== shopHistory) return;
      view.restart = error.status === 409;
      view.error = userErrorMessage(error);
    } finally {
      view.loading = false;
      if (view === shopHistory) {
        if (revision !== lifeRevision) loadHistoryPage(view);
        else updateHistoryFoot(view);
      }
    }
  }

  // 用户正在查旧账时，后台同步不抢焦点，也不收起已经展开的历史页。
  function refreshHistory() {
    if (!shopHistory) return;
    if (el('shopHistory').contains(document.activeElement) || el('shopViews').getBoundingClientRect().bottom < 48) {
      shopHistory.stale = true;
      updateHistoryFoot(shopHistory);
    } else {
      clearShopHistory();
      renderShop();
    }
  }

  function historyStart(reload) {
    const tab = el('shop-' + state.shopView);
    if (reload) {
      clearShopHistory();
      renderShop();
    }
    showSectionStart(tab);
  }

  el('shopPending').addEventListener('change', renderShop);
  el('shopHistoryTop').addEventListener('click', () => historyStart(shopHistory?.stale));
  el('shopHistoryMore').addEventListener('click', () => {
    if (shopHistory?.loading) return;
    if (shopHistory?.restart) historyStart(true);
    else loadHistoryPage(shopHistory);
  });
  shopViews.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      if (tab.dataset.shopView === state.shopView && shopHistory?.stale) clearShopHistory();
      state.shopView = tab.dataset.shopView;
      renderShop();
      // 矮横屏里给第一笔记录留出完整的操作空间，保留上方分区导航。
      if (el('shopViews').getBoundingClientRect().bottom > window.innerHeight - 150 &&
          el('lifeApp').getBoundingClientRect().top > 0) showSectionStart(tab);
    });
    tab.addEventListener('keydown', event => {
      const size = shopViews.length;
      const next = { Home: 0, End: size - 1, ArrowLeft: (index + size - 1) % size, ArrowRight: (index + 1) % size }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      shopViews[next].focus({ preventScroll: true });
      shopViews[next].click();
    });
  });

  async function fulfillRedemption(button, id) {
    const item = shopHistory?.kind === 'redemptions' && shopHistory.items.get(id);
    if (!item || updatingRedemptions.has(id)) return;
    const fulfilled = !item.fulfilledAt;
    updatingRedemptions.add(id);
    button.setAttribute('aria-disabled', 'true');
    button.textContent = '处理中…';
    let result;
    try {
      result = await api(`/life/redemptions/${encodeURIComponent(id)}/fulfill`, {
        method: 'POST', body: { fulfilled, ifFulfilledAt: item.fulfilledAt },
      });
      toast(fulfilled ? '已标记兑现' : '已撤销兑现');
    } catch (error) {
      if ((error.status === 409 || error.status === 404) && shopHistory?.kind === 'redemptions' && shopHistory.items.has(id)) {
        historyStart(true);
      }
      throw error;
    } finally {
      updatingRedemptions.delete(id);
      // 写入期间可能已切换轨道或重新打开记录，只更新当前列表中相同的一笔。
      const view = shopHistory;
      const current = view?.kind === 'redemptions' && view.items.get(id);
      if (current) {
        if (result) current.fulfilledAt = result.fulfilledAt;
        updateRedemptionRow(view, current);
      }
    }
  }

  function updateRedemptionRow(view, item) {
    const row = view.list.querySelector(`[data-record="${CSS.escape(item.id)}"]`);
    if (!row) return;
    const focused = row.contains(document.activeElement);
    if (view.pending && item.fulfilledAt) {
      const next = row.nextElementSibling || row.previousElementSibling;
      view.items.delete(item.id);
      row.remove();
      updateHistoryFoot(view);
      if (focused) (next?.querySelector('button') || (view.before ? el('shopHistoryMore') : el('shopPending'))).focus();
      if (!view.items.size && view.before) loadHistoryPage(view);
    } else {
      row.insertAdjacentHTML('afterend', historyRow(view, item));
      const next = row.nextElementSibling;
      row.remove();
      if (focused) next.querySelector('button').focus({ preventScroll: true });
    }
  }

  // ---------- 弹窗基础设施 ----------
  const MODAL_IDS = ['nodeModal', 'rewardModal', 'pickerModal', 'rescheduleModal', 'confirmModal'];

  const modalOrigins = new Map();

  function activeModal() {
    return MODAL_IDS.map(el).reverse().find(modal => !modal.classList.contains('hidden'));
  }

  function syncModalState() {
    const current = activeModal();
    document.body.classList.toggle('life-modal-open', Boolean(current));
    for (const area of document.querySelectorAll('body > :is(header, main, .skip-link, .modal-mask)')) {
      area.inert = Boolean(current && area !== current);
    }
  }

  function openModal(id, origin = document.activeElement) {
    const modal = el(id);
    if (modal.classList.contains('hidden')) modalOrigins.set(id, origin);
    modal.classList.remove('hidden');
    syncModalState();
  }

  function closeModal(id) {
    const modal = el(id);
    if (modal.classList.contains('hidden')) return;
    const wasActive = activeModal() === modal;
    let origin = modalOrigins.get(id);
    if (!origin?.isConnected && origin?.closest('.shelf')) origin = shopControl(origin);
    modalOrigins.delete(id);
    modal.classList.add('hidden');
    if (syncNeeded) queueSync();
    if (id === 'rescheduleModal') state.rescheduleModal = null;
    if (id === 'rewardModal') state.rewardModal = null;
    if (id === 'nodeModal') state.nodeModal = null;
    syncModalState();
    if (!wasActive) return;
    const target = origin?.isConnected && origin !== document.body && !origin.disabled && origin.getClientRects().length ? origin
      : activeModal()?.querySelector('button:not(:disabled)') || (id === 'pickerModal' ? el('openPickerBtn') : el('tab-' + state.tab));
    target?.focus({ preventScroll: true });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const modal = activeModal();
    if (!modal) return;
    const controls = [...modal.querySelectorAll('button, input, select, textarea, a[href], summary, [tabindex]')]
      .filter(item => item.tabIndex >= 0 && !item.matches(':disabled') && item.getClientRects().length);
    if (!controls.length) return;
    const index = controls.indexOf(document.activeElement);
    if (index < 0 || (event.shiftKey ? index === 0 : index === controls.length - 1)) {
      event.preventDefault();
      controls[event.shiftKey ? controls.length - 1 : 0].focus();
    }
  });

  let confirmResolver = null;
  function confirmDialog(title, text, yesText = '确认', destructive = true, origin) {
    el('confirmTitle').textContent = title;
    el('confirmText').textContent = text;
    const yes = el('confirmYesBtn');
    yes.textContent = yesText;
    yes.className = destructive ? 'danger' : '';
    openModal('confirmModal', origin);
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

  // ---------- 节点弹窗（新建主/支线、详细事情、编辑） ----------
  function placementContext(track, parentId) {
    const parent = parentId ? nodeById(parentId) : null;
    if (track === 'daily') return shortDate(state.date);
    if (parent) return `所属目标：${[...pathOf(parent), parent.title].join(' › ')}`;
    return '';
  }

  function fillParentSelect(track, selectedId) {
    const options = [];
    const mainRoot = rootsOf('main')[0] || null;
    if (track === 'main') {
      if (!mainRoot) options.push('<option value="">（设为人生主线）</option>');
    } else {
      options.push('<option value="">（作为顶层支线）</option>');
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
    const isEdit = modal.mode === 'edit';
    const isWrap = modal.mode === 'wrap';
    const kindSelect = el('nodeKind');
    const parentAllowsOngoing = canContainOngoing(parent);

    const optOngoing = kindSelect.querySelector('option[value="ongoing"]');
    const optGoal = kindSelect.querySelector('option[value="goal"]');
    const optTask = kindSelect.querySelector('option[value="task"]');

    const allowOngoing = !isDaily && parentAllowsOngoing
      && (!modal.lockKind || modal.lockKind === 'ongoing')
      && !(isEdit && modal.node.status === 'completed');
    const allowGoal = !isDaily
      && (!modal.lockKind || modal.lockKind === 'goal')
      && !(isEdit && hasOngoingChildNode(modal.nodeId))
      && !(isWrap && isOngoingGoal(modal.node));
    const allowTask = !mainRootless && !modal.rootGoalOnly && !isWrap
      && (!modal.lockKind || modal.lockKind === 'task')
      && !(isEdit && (modal.node.childCount > 0 || modal.node.status === 'completed'));

    if (optOngoing) optOngoing.disabled = modal.statusLocked ? modal.lockKind !== 'ongoing' : !allowOngoing;
    if (optGoal) optGoal.disabled = modal.statusLocked ? modal.lockKind !== 'goal' : !allowGoal;
    if (optTask) optTask.disabled = modal.statusLocked ? modal.lockKind !== 'task' : !allowTask;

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
    el('nodeKindField').classList.toggle('hidden', isDaily || modal.lockKind === 'task' || (isWrap && enabledCount <= 1));

    const isOngoingSel = kindSelect.value === 'ongoing';
    const isTask = kindSelect.value === 'task';
    el('nodePointsField').classList.toggle('hidden', isOngoingSel);
    el('nodePoints').required = !isOngoingSel;
    el('nodeRepeatField').classList.toggle('hidden', isWrap || !isTask);
    el('nodeRepeat').disabled = !isTask || modal.statusLocked || Boolean(modal.node?.routineUntil);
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
    let context = isWrap
      ? `将「${modal.node.title}」移入新建的上层${isOngoingSel ? '长期目标（无完成终点）' : '阶段目标'}`
      : placementContext(track, parentId);
    if (!context && isOngoingSel) context = '无完成终点，持续累计积分';
    if (modal.node?.routineUntil) context = '重复至 ' + modal.node.routineUntil + '，后续不再安排。';
    setModalContext(
      'nodeModalContext',
      blockedParent ? `「${parent.title}」已完成，请先撤销完成或更换上级。` : context
    );
  }

  function openNodeModal(options) {
    const {
      mode, nodeId = '', parentId = '', track = '', kind = '', rootGoalOnly = false,
      node: givenNode = null, initialTitle = '', initialPoints = '', initialRepeat = 'once',
    } = options;
    const node = mode === 'edit' ? givenNode || nodeById(nodeId) : null;
    if (mode === 'edit' && !node) return;
    const wrapNode = mode === 'wrap' ? nodeById(nodeId) : null;
    if (mode === 'wrap' && !wrapNode) return;
    const parent = parentId ? nodeById(parentId) : null;
    const target = node || wrapNode;
    const isDaily = (target ? target.track : parent ? parent.track : track) === 'daily';
    const effectiveTrack = target ? target.track : parent ? parent.track : track;
    const effectiveParentId = target ? target.parentId || '' : parent ? parent.id : '';
    const effectiveParent = effectiveParentId ? nodeById(effectiveParentId) : null;
    const defaultSelectKind = node
      ? (node.kind === 'task' ? 'task' : isOngoingGoal(node) ? 'ongoing' : 'goal')
      : mode === 'wrap'
        ? (isOngoingGoal(wrapNode) || canContainOngoing(effectiveParent) ? 'ongoing' : 'goal')
        : kind
          ? kind
          : isDaily
            ? 'task'
            : parent
              ? 'task'
              : 'ongoing';

    state.nodeModal = {
      mode,
      node: target,
      nodeId: target ? target.id : '',
      track: effectiveTrack,
      parentId: effectiveParentId,
      date: isDaily ? state.day?.date : '',
      rootGoalOnly: Boolean(rootGoalOnly),
      lockParent: mode === 'edit' || mode === 'wrap' || Boolean(parent) || isDaily || Boolean(rootGoalOnly),
      lockKind: node?.status === 'completed' ? defaultSelectKind : kind === 'task' && !node ? 'task' : '',
      statusLocked: mode === 'edit' && node.status === 'completed',
      sourceDraft: options.sourceDraft,
      pointsTouched: (mode === 'edit' && !isOngoingGoal(node)) || initialPoints !== '',
    };
    const modal = state.nodeModal;

    el('nodeConflict').hidden = true;
    el('nodeConflict').replaceChildren();
    el('nodeDeleteBtn').disabled = el('nodeSaveBtn').disabled = false;
    el('nodeForm').querySelectorAll('.form-grid').forEach(group => { group.inert = false; });
    el('nodeModalTitle').textContent = mode === 'edit'
      ? isDaily ? '编辑日常' : `编辑${isOngoingGoal(node) ? '长期目标' : node.kind === 'goal' ? '阶段目标' : '事情'}`
      : mode === 'wrap' ? '套上层目标'
      : isDaily ? '新建日常'
      : kind === 'task' ? '添加具体事情'
      : effectiveTrack === 'main' && !rootsOf('main').length ? '设定人生主线'
      : `新建${TRACK_LABELS[effectiveTrack]}`;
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
    el('nodeRepeat').value = node ? node.repeat : initialRepeat;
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

  function nodeEdits(node) {
    const kind = el('nodeKind').value;
    const values = {
      title: el('nodeTitle').value.trim(),
      description: el('nodeDescription').value.trim(),
      points: kind === 'ongoing' ? 0 : Number(el('nodePoints').value),
      kind: kind === 'task' ? 'task' : 'goal',
      isOngoing: kind === 'ongoing',
      repeat: kind === 'task' ? el('nodeRepeat').value : 'once',
    };
    if (node.track !== 'daily') values.isRoutine = values.repeat === 'daily' && el('nodeRoutine').checked;
    return Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== node[key]));
  }

  const nodeStructure = ['track', 'parentId', 'kind', 'status', 'repeat', 'isRoutine', 'isOngoing', 'routineUntil'];
  async function saveNodeEdits(modal) {
    const node = modal.node;
    const edits = nodeEdits(node);
    const save = version => api(`/life/nodes/${node.id}`, {
      method: 'POST',
      body: { ...edits, ifVersion: version, planDate: modal.date || undefined },
    });
    try {
      return await save(node.version);
    } catch (error) {
      const latest = error.currentNode;
      // 仅当双方修改的是不同的普通字段时，自动合并一次。第二次变化交由用户确认。
      if (!latest || latest.id !== node.id || state.nodeModal !== modal ||
          nodeStructure.some(key => key in edits || latest[key] !== node[key]) ||
          Object.keys(edits).some(key => latest[key] !== node[key] && latest[key] !== edits[key])) throw error;
      return save(latest.version);
    }
  }

  function reconcileNode(modal, latest) {
    if (!el('toast').classList.contains('receipt')) hideToast();
    const note = el('nodeConflict');
    const old = modal.node;
    const structural = nodeStructure.some(key => latest[key] !== old[key]);
    const kind = latest.kind === 'task' ? '事情' : latest.isOngoing ? '长期目标' : '阶段目标';
    const status = latest.status === 'completed' ? '已完成' : latest.repeat === 'daily' ? '每日重复' : '进行中';
    note.textContent = '另一处已更新，本次没有写入。下方输入已保留。';
    const line = document.createElement('p');
    line.textContent = `最新内容 · ${kind} · ${status} · ${latest.points} 分` +
      `\n${latest.title}\n备注 · ${latest.description || '无'}`;
    note.append(line);
    function choose(keep) {
      if (modal !== state.nodeModal) return;
      const edits = keep ? nodeEdits(old) : {};
      openNodeModal({ mode: 'edit', node: { ...old, ...latest } });
      if (edits.title !== undefined) el('nodeTitle').value = edits.title;
      if (edits.description !== undefined) el('nodeDescription').value = edits.description;
      if (!structural) {
        if (edits.kind || edits.isOngoing !== undefined) {
          el('nodeKind').value = edits.isOngoing ? 'ongoing' : edits.kind || latest.kind;
        }
        if (edits.points !== undefined) el('nodePoints').value = edits.points;
        if (edits.repeat) el('nodeRepeat').value = edits.repeat;
        if (edits.isRoutine !== undefined) el('nodeRoutine').checked = edits.isRoutine;
        syncNodeForm();
      }
      if (keep) toast('请核对后再保存');
    }
    for (const [label, keep] of [['使用最新内容', false], [structural ? '保留我的名称和备注' : '保留我的修改', true]]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = keep ? 'soft' : 'ghost';
      button.textContent = label;
      button.onclick = () => choose(keep);
      note.append(button);
    }
    note.hidden = false;
    el('nodeSaveBtn').disabled = el('nodeDeleteBtn').disabled = true;
    note.focus();
    el('nodeForm').scrollTop = 0;
  }

  async function submitNodeForm(event) {
    event.preventDefault();
    const modal = state.nodeModal;
    if (!modal || modal.busy || !el('nodeConflict').hidden) return;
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
    modal.busy = true;
    el('nodeDeleteBtn').disabled = true;
    el('nodeForm').querySelectorAll('.form-grid').forEach(group => { group.inert = true; });
    try {
      if (modal.mode === 'edit') {
        const data = await saveNodeEdits(modal);
        applyTree(data);
        toast('已保存');
      } else if (modal.mode === 'wrap') {
        const data = await api(`/life/nodes/${modal.nodeId}/wrap`, {
          method: 'POST',
          body: { title: payload.title, description: payload.description, isOngoing, points: payload.points },
        });
        applyTree(data);
        state.goalMoreOpen = false;
        if (data.id) {
          state.selectedGoalId = data.id;
          state.mobileGoalPane = 'detail';
          state.tab = 'goals';
        }
        toast(`已为「${modal.node.title}」套上层${isOngoing ? '长期目标' : '阶段目标'}`);
      } else if (isDaily) {
        await writeDay(modal.date, '/daily', 'POST', {
          title: payload.title,
          description: payload.description,
          points: payload.points,
          repeat: payload.repeat,
        });
        toast(`已加入 ${shortDate(modal.date)} 日常`);
      } else {
        const body = { ...payload, track, parentId, isRoutine: el('nodeRoutine').checked };
        const data = await api('/life/nodes', { method: 'POST', body });
        applyTree(data);
        if (kind === 'goal' && data.id) {
          state.selectedGoalId = data.id;
          state.mobileGoalPane = 'detail';
          state.tab = 'goals';
        }
        toast(kind === 'goal'
          ? (isOngoing ? '长期目标已创建' : '阶段目标已创建')
          : (el('nodeRoutine').checked ? '已创建，每日自动加入清单' : '已保存到目标'));
      }
      if (modal.sourceDraft) {
        modal.sourceDraft.title = '';
        modal.sourceDraft.pending = null;
        storeQuickDraft(modal.sourceDraft);
      }
      if (state.nodeModal === modal) closeModal('nodeModal');
      await refresh();
    } catch (error) {
      if (error.currentNode && state.nodeModal === modal) reconcileNode(modal, error.currentNode);
      else toast(userErrorMessage(error), true);
    } finally {
      modal.busy = false;
      if (state.nodeModal === modal) {
        el('nodeForm').querySelectorAll('.form-grid').forEach(group => { group.inert = false; });
        setBusy(button, false);
        el('nodeDeleteBtn').disabled = button.disabled = !el('nodeConflict').hidden;
      }
    }
  }

  async function deleteNode(nodeId, node = nodeById(nodeId)) {
    if (!node) return;
    const suffix = node.track === 'daily' && node.repeat === 'daily'
      ? '所有日期的这项日常都会删除，已获积分保留。若只想跳过一天，请用“移出当天”。'
      : node.childCount > 0 ? '其下所有子项与排期也会删除，已获积分保留。' : '排期也会删除，已获积分保留。';
    const ok = await confirmDialog('删除确认', `确定删除「${node.title}」？${suffix}`, '删除');
    if (!ok) return;
    const fallbackId = node.parentId || '';
    let data;
    try {
      data = await api(`/life/nodes/${nodeId}`, { method: 'DELETE', body: { ifVersion: node.version } });
    } catch (error) {
      if (!error.currentNode) throw error;
      if (state.nodeModal?.nodeId === nodeId) reconcileNode(state.nodeModal, error.currentNode);
      else { toast('这项内容已更新，没有删除。已刷新列表。', true); await refresh(); }
      return;
    }
    applyTree(data);
    if (state.selectedGoalId === nodeId) {
      state.selectedGoalId = fallbackId;
      state.goalMoreOpen = false;
      state.subgoalComposer = null;
      if (!fallbackId) state.mobileGoalPane = 'nav';
    }
    closeModal('nodeModal');
    await refresh();
    toast('已删除');
  }

  // ---------- 从目标挑选弹窗（纯粹挑任务，不套娃建节点） ----------
  const pendingSchedules = new Set();
  const scheduleKey = (nodeId) => state.date + ':' + nodeId;

  function renderPicker() {
    if (!state.day) return;
    const search = el('pickerSearch');
    const query = search.value.trim().toLowerCase();
    const scheduled = scheduledNodeIds();
    const list = el('pickerList');
    const focused = list.contains(document.activeElement) ? document.activeElement.closest('.picker-row') : null;
    const previousIndex = focused ? [...list.querySelectorAll('.picker-row')].indexOf(focused) : -1;
    const tasks = state.nodes.filter(node => node.kind === 'task' && node.status === 'active' && node.track !== 'daily');
    const matches = tasks.map(node => ({ node, path: pathOf(node) }))
      .filter(({node, path}) => !query || [node.title, ...path].some(text => text.toLowerCase().includes(query)));
    const available = matches.filter(({node}) => !scheduled.has(node.id)).length;
    el('pickerClear').hidden = !search.value;
    const summary = matches.length ? `${available} 可加入 · ${matches.length - available} 已加入` : '';
    setModalContext('pickerModalContext', [formatDateLabel(state.day.date), summary].filter(Boolean).join(' · '));
    const groups = TREE_TRACKS.map(track => {
      const rows = matches.filter(({node}) => node.track === track);
      if (!rows.length) return '';
      return `
        <div class="picker-group" data-track="${track}">
          <h3>${TRACK_LABELS[track]}</h3>
          ${rows.map(({node, path}) => {
            const pending = pendingSchedules.has(scheduleKey(node.id));
            return `
            <div class="picker-row" data-track="${node.track}">
              <div class="day-item-main">
                <strong>${escapeHtml(node.title)}</strong>
                ${path.length ? `<span class="crumb">${escapeHtml(path.join(' › '))}</span>` : ''}
              </div>
              <span class="chip points">${node.points} 分</span>
              ${scheduled.has(node.id)
                ? '<span class="chip done">已加入</span>'
                : `<button class="small" type="button" data-action="picker-add" data-id="${node.id}"
                    aria-label="加入清单：${escapeHtml(node.title)}" aria-disabled="${pending}">${pending ? '加入中' : '加入'}</button>`}
            </div>`;
          }).join('')}
        </div>`;
    }).join('');
    const empty = tasks.length && query ? '没有匹配的目标或事情，换个词试试。' : '目标里还没有待安排的事情，可以先去「目标」规划。';
    list.innerHTML = groups || `<div class="empty" role="status">${empty}</div>`;
    if (previousIndex >= 0) {
      const rows = [...list.querySelectorAll('.picker-row')];
      const next = [...rows.slice(previousIndex), ...rows.slice(0, previousIndex)].find(row => row.querySelector('button[aria-disabled="false"]'));
      (next?.querySelector('button') || el('pickerModal').querySelector('.form-actions [data-action="close-modal"]')).focus();
    }
  }

  function filterPicker() {
    renderPicker();
    el('pickerList').scrollTop = 0;
  }

  function openPicker() {
    if (!state.day) return;
    el('pickerSearch').value = '';
    openModal('pickerModal', el('openPickerBtn'));
    filterPicker();
    el('pickerSearch').focus();
  }

  // ---------- 改期弹窗与撤销 ----------
  function buildReschedulePresets(currentPlanDate) {
    const today = shanghaiDate();
    const maxDate = el('dateInput').max || '2100-12-31';
    const candidates = [
      { label: '今天', date: today },
      { label: '明天', date: addDays(today, 1) },
      { label: '后天', date: addDays(today, 2) },
      { label: '下周一', date: nextMondayFrom(today) },
      { label: '一周后', date: addDays(today, 7) },
    ];
    const seen = new Set();
    const presets = [];
    for (const item of candidates) {
      if (item.date < today || item.date > maxDate) continue;
      if (item.date === currentPlanDate) continue;
      if (seen.has(item.date)) continue;
      seen.add(item.date);
      presets.push(item);
      if (presets.length >= 4) break;
    }
    return presets;
  }

  function renderReschedulePresets(presets) {
    el('reschedulePresets').innerHTML = presets.map((preset) => `
      <button class="reschedule-preset" type="button" data-action="reschedule-preset" data-target="${preset.date}">
        <strong>${preset.label}</strong>
        <small>${escapeHtml(formatDateLabel(preset.date))}</small>
      </button>`).join('');
  }

  function openRescheduleModal(item) {
    if (!state.day || !item) return;
    const today = shanghaiDate();
    const maxDate = el('dateInput').max || '2100-12-31';
    const currentPlanDate = item.planDate || item.carriedFrom || state.day.date;
    const presets = buildReschedulePresets(currentPlanDate);
    state.rescheduleModal = { date: state.day.date, item, busy: false };
    el('rescheduleTitle').textContent = '改期';
    setModalContext('rescheduleContext', `「${item.title}」 · 原计划 ${shortDate(currentPlanDate)}`);
    renderReschedulePresets(presets);
    const dateInput = el('rescheduleDateInput');
    dateInput.min = today;
    dateInput.max = maxDate;
    const tomorrow = addDays(today, 1);
    dateInput.value = state.day.date > today && addDays(state.day.date, 1) <= maxDate
      ? addDays(state.day.date, 1)
      : presets.find((p) => p.date === tomorrow)?.date || presets[0]?.date || today;
    openModal('rescheduleModal');
    const firstPreset = el('reschedulePresets').querySelector('button');
    if (firstPreset) firstPreset.focus();
    else dateInput.focus();
  }

  async function undoReschedule(originDate, undoEntries) {
    if (!undoEntries?.length || state.day?.date !== originDate) return;
    await writeDay(originDate, '/items/reschedule-batch', 'POST', { restore: undoEntries });
    renderAll();
    toast('已撤销改期');
  }

  async function rescheduleSingleItem(item, targetDate) {
    if (!state.day || !item || rescheduling.has(item.id)) return;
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
      if (state.rescheduleModal?.item?.id === item.id) closeModal('rescheduleModal');
    } finally {
      rescheduling.delete(item.id);
      renderAll();
    }
    if (!data.moved) return toast('该事项已在这一天');
    const label = relativeDateLabel(targetDate);
    const letters = Array.from(item.title);
    const title = letters.length > 20 ? letters.slice(0, 12).join('') + '…' + letters.slice(-4).join('') : item.title;
    const message = data.merged
      ? `目标日期已有「${title}」，已合并至${label}`
      : `已将「${title}」改期到${label}`;
    if (data.undo?.length && state.day?.date === date) {
      showUndoReceipt(message, item.track, () => undoReschedule(date, data.undo));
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
      await rescheduleSingleItem(modal.item, targetDate);
    } finally {
      modal.busy = false;
      setBusy(saveBtn, false);
      for (const btn of presetButtons) btn.disabled = false;
    }
  }

  // ---------- 奖励弹窗 ----------
  function setRewardBusy(modal, busy) {
    if (modal !== state.rewardModal) return;
    modal.busy = busy;
    el('rewardForm').querySelector('.form-grid').inert = busy;
    el('rewardDeleteBtn').disabled = el('rewardSaveBtn').disabled = busy;
    el('rewardSaveBtn').textContent = busy ? '处理中…' : modal.mode === 'edit' ? '保存' : '创建';
  }

  function openRewardModal(options, origin) {
    const { mode, rewardId = '', track = 'main' } = options;
    const reward = mode === 'edit' && state.shop ? state.shop.rewards.find((item) => item.id === rewardId) : null;
    if (mode === 'edit' && !reward) return;
    state.rewardModal = { mode, rewardId: reward ? reward.id : '', reward };
    el('rewardConflict').hidden = true;
    el('rewardConflict').replaceChildren();
    setRewardBusy(state.rewardModal, false);
    el('rewardModalTitle').textContent = mode === 'edit' ? '编辑奖励' : '新增奖励';
    setModalContext('rewardModalContext', mode === 'edit' ? `${TRACK_LABELS[reward.track]}奖励` : '');
    el('rewardTrackField').classList.toggle('hidden', mode === 'edit');
    el('rewardActiveField').classList.toggle('hidden', mode !== 'edit');
    el('rewardDeleteBtn').classList.toggle('hidden', mode !== 'edit');
    el('rewardTrack').value = reward ? reward.track : track;
    el('rewardTitle').value = reward ? reward.title : '';
    el('rewardDescription').value = reward ? reward.description : '';
    el('rewardCost').value = reward ? reward.cost : '';
    el('rewardStock').value = reward && reward.stock !== null ? reward.stock : '';
    el('rewardActive').checked = reward ? reward.isActive : true;
    openModal('rewardModal', origin);
    el('rewardTitle').focus();
  }

  // Keep unsaved edits. Adopt changes to untouched fields (in particular
  // remaining stock), and show both values when the same field changed twice.
  function reconcileReward(modal, latest) {
    if (!modal || modal !== state.rewardModal || modal.rewardId !== latest.id) return;
    const fields = [
      ['title', '名称', el('rewardTitle')], ['description', '备注', el('rewardDescription')],
      ['stock', '库存', el('rewardStock')], ['cost', '兑换积分', el('rewardCost')],
      ['isActive', '上架状态', el('rewardActive')],
    ];
    const changes = [];
    const conflicts = [];
    for (const [key, label, field] of fields) {
      if (modal.reward[key] === latest[key]) continue;
      changes.push(label);
      const checkbox = field.type === 'checkbox';
      const old = checkbox ? modal.reward[key] : String(modal.reward[key] ?? '');
      const value = checkbox ? latest[key] : String(latest[key] ?? '');
      const input = checkbox ? field.checked : field.value;
      if (input === old) {
        if (checkbox) field.checked = value;
        else field.value = value;
      } else if (input !== value) {
        const current = checkbox ? (value ? '已上架' : '已下架') : value || (key === 'stock' ? '不限' : '空');
        conflicts.push(`最新${label} · ${current}`);
      }
    }
    modal.reward = latest;
    const note = el('rewardConflict');
    note.textContent = `${changes.join('、') || '奖励'}已更新。本次操作未执行，你的修改已保留。请核对后再操作。`;
    if (conflicts.length) {
      const detail = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = '查看这些项目的最新值';
      detail.append(summary);
      for (const text of conflicts) {
        const line = document.createElement('p');
        line.textContent = text;
        detail.append(line);
      }
      detail.open = true;
      note.append(detail);
    }
    note.hidden = false;
    note.focus();
    el('rewardForm').scrollTop = 0;
  }

  async function submitRewardForm(event) {
    event.preventDefault();
    const modal = state.rewardModal;
    if (!modal || modal.busy) return;
    const title = el('rewardTitle').value.trim();
    if (!title) return toast('请填写奖励名称', true);
    const stockValue = el('rewardStock').value;
    const payload = {
      title,
      description: el('rewardDescription').value.trim(),
      cost: el('rewardCost').value,
      stock: stockValue === '' ? null : stockValue,
    };
    setRewardBusy(modal, true);
    try {
      let created;
      if (modal.mode === 'edit') {
        await api(`/life/rewards/${modal.rewardId}`, { method: 'POST', body: { ...payload, isActive: el('rewardActive').checked, ifVersion: modal.reward.version } });
        toast('已更新');
      } else {
        created = await api('/life/rewards', { method: 'POST', body: { ...payload, track: el('rewardTrack').value } });
        toast('奖励已创建');
      }
      const current = modal === state.rewardModal;
      if (current) closeModal('rewardModal');
      await loadShop(current && created ? {
        id: created.id, origin: document.activeElement, track: el('shopTrack').value, ready: el('shopReady').checked,
      } : null);
    } catch (error) {
      if (error.currentReward && modal === state.rewardModal) reconcileReward(modal, error.currentReward);
      else toast(userErrorMessage(error), true);
      if (error.currentReward || error.status === 404) await loadShop();
    } finally {
      setRewardBusy(modal, false);
    }
  }

  // ---------- 快捷表单提交 ----------
  async function submitDailyQuick(form) {
    const quick = state.dailyQuick;
    if (quick.busy || !state.day) return;
    const date = state.day.date;
    updateQuickDraft(quick, form);
    if (!confirmQuickRetry(quick)) return;
    const title = quick.title.trim();
    if (!title) {
      const input = form.querySelector('.quick-title');
      if (form.querySelector('.quick-points').offsetWidth) {
        toast('请输入日常事项', true);
      }
      input.focus();
      return;
    }
    const points = quick.points.trim() || '10';
    const repeat = quick.repeat ? 'daily' : 'once';
    const button = form.querySelector('button[type="submit"]');
    quick.busy = true;
    setBusy(button, true, '添加中...');
    form.querySelector('button[type="button"]').disabled = true;
    try {
      await writeDay(date, '/daily', 'POST', { title, description: '', points, repeat }, quick);
      toast(repeat === 'daily' ? '已添加为每日重复日常' : `已加入 ${shortDate(date)} 日常`);
    } finally {
      quick.busy = false;
      renderAll();
    }
    if (state.dailyQuick === quick && state.tab === 'day' && document.activeElement === document.body) {
      document.querySelector('.daily-quick-title')?.focus();
    }
  }

  async function submitGoalTaskQuick(form) {
    const goalId = form.dataset.goalId;
    const goal = nodeById(goalId);
    if (!goal) return;
    const draft = goalTaskDraftFor(goalId);
    if (draft.busy) return;
    updateQuickDraft(draft, form);
    if (!confirmQuickRetry(draft)) return;
    const title = draft.title.trim();
    if (!title) {
      toast('请填写事情名称', true);
      form.querySelector('.quick-title').focus();
      return;
    }
    const points = draft.points.trim() || '10';
    const repeat = draft.repeat ? 'daily' : 'once';
    const button = form.querySelector('button[type="submit"]');
    draft.busy = true;
    setBusy(button, true, '添加中...');
    form.querySelector('button[type="button"]').disabled = true;
    try {
      const data = await api('/life/nodes', {
        method: 'POST',
        quickDraft: draft,
        body: { parentId: goal.id, kind: 'task', title, description: '', points, repeat, isRoutine: false },
      });
      applyTree(data);
      toast('已保存到目标，需要时可一键排入今日');
    } finally {
      draft.busy = false;
      renderAll();
    }
    if (state.tab === 'goals' && state.selectedGoalId === goalId && document.activeElement === document.body) {
      document.querySelector('.goal-quick-title')?.focus();
    }
  }

  async function submitSubgoalInline(form) {
    const composer = state.subgoalComposer;
    if (!composer || composer.busy) return;
    const parent = nodeById(composer.parentId);
    if (!parent) return;
    const titleInput = form.querySelector('.subgoal-title-input');
    const pointsInput = form.querySelector('.subgoal-points-input');
    const title = (titleInput ? titleInput.value : '').trim();
    if (!title) {
      toast('请填写子目标名称', true);
      if (titleInput) titleInput.focus();
      return;
    }
    const isOngoing = isOngoingGoal(parent) && Boolean(composer.isOngoing);
    const points = isOngoing ? 0 : (pointsInput && pointsInput.value.trim() !== '' ? pointsInput.value.trim() : '10');
    const button = form.querySelector('button[type="submit"]');
    composer.busy = true;
    setBusy(button, true, '创建中...');
    try {
      const data = await api('/life/nodes', {
        method: 'POST',
        body: { parentId: parent.id, kind: 'goal', isOngoing, title, description: '', points },
      });
      applyTree(data);
      state.subgoalComposer = null;
      toast(isOngoing ? '子长期目标已创建' : '子阶段目标已创建');
      await refresh();
    } finally {
      composer.busy = false;
      setBusy(button, false);
    }
  }

  // ---------- 操作分发 ----------
  async function setItemDone(id, done) {
    const item = dayItemById(id);
    if (!item || state.day.isFuture || checking.has(id) || Boolean(item.doneAt) === done) return;
    const date = state.day.date;
    checking.add(id);
    const check = document.querySelector(`.day-check[data-item-id="${id}"]`);
    if (check) check.disabled = true;
    let data;
    try {
      data = await writeDay(date, `/items/${id}/done`, 'POST', { done });
    } finally {
      checking.delete(id);
      renderAll();
    }
    if (!done) return toast(`已撤销「${item.title}」`);
    const points = data.awarded?.points;
    const finished = data.day.items.length && data.day.items.every((row) => row.doneAt);
    const message = (finished ? '清单全部完成' : '已完成') + (points ? ` · ${TRACK_LABELS[item.track]} +${points} 分` : '');
    if (state.day?.date !== date || !dayItemById(id)?.doneAt) return toast(message);
    showUndoReceipt(message, item.track, () => {
      if (state.day?.date !== date) return;
      return setItemDone(id, false);
    });
  }

  async function scheduleNode(nodeId, button) {
    const key = scheduleKey(nodeId);
    if (!state.day || pendingSchedules.has(key) || scheduledNodeIds().has(nodeId)) return;
    const date = state.day.date;
    const node = nodeById(nodeId);
    const label = button.textContent;
    pendingSchedules.add(key);
    button.setAttribute('aria-disabled', 'true');
    button.textContent = '加入中';
    try {
      // Scheduling does not change goal progress. Only the updated day is needed.
      await writeDay(date, '/items', 'POST', { nodeId, includeTree: false });
      const keepRow = document.activeElement === button && button.closest('.goal-task-row') && state.day?.date === date;
      renderAll();
      if (keepRow) el('goalDetail').querySelector(`[data-node-id="${nodeId}"] .more-item`)?.focus({ preventScroll: true });
      toast(`「${node ? node.title : '事情'}」已排入${date === shanghaiDate() ? '今日' : shortDate(date)}`);
    } finally {
      pendingSchedules.delete(key);
      button.setAttribute('aria-disabled', 'false');
      button.textContent = label;
      if (state.day?.date === date && !el('pickerModal').classList.contains('hidden')) renderPicker();
    }
  }

  function toggleRowActions(button) {
    const row = button.closest('.day-item, .goal-task-row, .goal-hero');
    const actions = row.querySelector('.item-actions, .goal-more-bar');
    const open = !actions.classList.toggle('hidden');
    if (row.classList.contains('goal-hero')) state.goalMoreOpen = open;
    button.setAttribute('aria-expanded', String(open));
    button.focus({ preventScroll: true });
    (open ? actions : button).scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  let movingNode = false;
  async function moveNode(button) {
    const { id, direction, neighborId } = button.dataset;
    if (movingNode || !neighborId) return;
    movingNode = true;
    const revision = lifeRevision;
    const controls = button.parentElement;
    controls.setAttribute('aria-busy', 'true');
    button.focus({ preventScroll: true });
    try {
      const data = await api(`/life/nodes/${id}/move`, { method: 'POST', body: { direction, neighborId } });
      if (revision + 1 === lifeRevision) applyTree(data);
      else await loadTree();
      if (state.tab !== 'goals') return;
      const follow = document.activeElement === button && button.getClientRects().length &&
        button.getBoundingClientRect().bottom > 0 && button.getBoundingClientRect().top < window.innerHeight;
      renderAll();
      if (!follow) return;
      // 保留正在调整的这一行。到达端点时焦点交给仍可使用的方向键。
      const row = el('goalDetail').querySelector(`[data-node-id="${id}"]`);
      if (!row?.getClientRects().length) return;
      const trigger = row.querySelector('.more-item');
      const actions = row.querySelector('.item-actions, .goal-more-bar');
      actions.classList.remove('hidden');
      trigger.setAttribute('aria-expanded', 'true');
      const next = actions.querySelector(`[data-direction="${direction}"]:enabled`) ||
        actions.querySelector('[data-direction]:enabled') || trigger;
      next.focus({ preventScroll: true });
      const target = row.offsetHeight + 72 > window.innerHeight ? actions : row;
      target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    } catch (error) {
      if (error.status === 409 || error.status === 404) {
        await loadTree();
        if (state.tab === 'goals') renderAll();
      }
      throw error;
    } finally {
      controls.removeAttribute('aria-busy');
      movingNode = false;
    }
  }

  async function handleAction(action, button) {
    const id = button.dataset.id || '';
    switch (action) {
      case 'switch-tab': {
        const nextTab = button.dataset.tab;
        if (!nextTab) return;
        if (nextTab === 'shop') {
          el('shopTrack').value = button.dataset.track || '';
          if (button.dataset.track) {
            state.shopView = 'rewards';
            el('shopReady').checked = false;
          }
        }
        // 来自积分入口的平滑滚动有时还差 1px。切分区时应结束旧滚动，直接落在新分区起点。
        const app = el('lifeApp');
        const atOrPastTop = app.getBoundingClientRect().top <= 1;
        const changed = state.tab !== nextTab;
        state.tab = nextTab;
        renderTabs();
        const fromWallet = button.classList?.contains('wallet-item');
        if (!fromWallet && changed && atOrPastTop) app.scrollIntoView({ block: 'start', behavior: 'instant' });
        if (state.tab === 'goals') renderGoals();
        if (state.tab === 'review') {
          renderReview();
          await loadReview();
        }
        if (state.tab === 'shop') {
          renderShop();
          if (fromWallet) showSectionStart(el('tab-shop'), true);
          await loadShop();
        }
        return;
      }
      case 'retry-review':
        await loadReview(true);
        return;
      case 'review-range': {
        const nextRange = button.dataset.range;
        if (nextRange && state.reviewRange !== nextRange) {
          state.reviewRange = nextRange;
          renderReview();
        }
        return;
      }
      case 'review-track': {
        const nextFilter = button.dataset.filter;
        if (nextFilter && state.reviewTrack !== nextFilter) {
          state.reviewTrack = nextFilter;
          renderReview();
        }
        return;
      }
      case 'review-trend-mode': {
        const nextMode = button.dataset.mode === 'monthly' ? 'monthly' : 'weekly';
        if (state.reviewTrendMode !== nextMode) {
          state.reviewTrendMode = nextMode;
          renderReview();
        }
        return;
      }
      case 'review-select-day': {
        const targetDate = button.dataset.date || '';
        if (!targetDate) return;
        moveHeatmapCursor(button);
        if (state.reviewSelectedDate !== targetDate) {
          await loadReviewDayDetail(targetDate);
          return;
        }
        state.reviewSelectedDate = '';
        state.reviewDayDetail = null;
        updateHeatmapPreview();
        return;
      }
      case 'review-close-day': {
        const selected = el('reviewRoot').querySelector('.heatmap-cell.selected');
        state.reviewSelectedDate = '';
        state.reviewDayDetail = null;
        updateHeatmapPreview();
        moveHeatmapCursor(selected, true);
        return;
      }
      case 'review-open-day': {
        const targetDate = button.dataset.date || '';
        if (!targetDate) return;
        state.tab = 'day';
        renderTabs();
        el('tab-day').focus({ preventScroll: true });
        el('lifeApp').scrollIntoView({ block: 'start' });
        await selectDate(targetDate);
        return;
      }
      case 'goto-main-goal':
        selectGoal(rootsOf('main')[0]?.id, true);
        return;
      case 'review-goto-goal':
      case 'select-goal':
        selectGoal(id);
        return;
      case 'mobile-goal-nav': {
        state.mobileGoalPane = 'nav';
        renderGoals();
        const current = el('goalNav').querySelector('.goal-nav-item[aria-current="true"]');
        if (current) {
          current.focus({ preventScroll: true });
          current.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        } else showSectionStart(el('tab-goals'));
        return;
      }
      case 'toggle-goal-more':
      case 'more-item':
      case 'more-goal-task':
        toggleRowActions(button);
        return;
      case 'open-subgoal-composer': {
        const goal = nodeById(id);
        if (!goal || goal.status !== 'active') return;
        if (state.subgoalComposer?.parentId === id) {
          state.subgoalComposer = null;
          renderGoals();
          return;
        }
        state.subgoalComposer = {
          parentId: id,
          title: '',
          isOngoing: false,
          points: !isOngoingGoal(goal) && Number(goal.points || 0) > 0 ? String(goal.points) : '10',
          busy: false,
        };
        renderGoals();
        document.querySelector('.subgoal-title-input')?.focus();
        return;
      }
      case 'cancel-subgoal':
        state.subgoalComposer = null;
        renderGoals();
        return;
      case 'new-goal-task-detail': {
        const goal = nodeById(id);
        if (!goal) return;
        const draft = goalTaskDraftFor(id);
        openNodeModal({
          mode: 'create',
          parentId: goal.id,
          kind: 'task',
          sourceDraft: draft,
          initialTitle: draft.title,
          initialPoints: draft.points,
          initialRepeat: draft.repeat ? 'daily' : 'once',
        });
        return;
      }
      case 'add-root':
        openNodeModal({ mode: 'create', track: button.dataset.track, rootGoalOnly: true });
        return;
      case 'move-node':
        return moveNode(button);
      case 'edit-node':
        openNodeModal({ mode: 'edit', nodeId: id });
        return;
      case 'wrap-node':
        openNodeModal({ mode: 'wrap', nodeId: id });
        return;
      case 'delete-node':
        await deleteNode(id);
        return;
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
        await scheduleNode(id, button);
        return;
      case 'show-day-progress':
      case 'back-to-agenda': {
        const target = el(action === 'show-day-progress' ? 'daySummary' : 'dayProgressLink');
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
        return;
      }
      case 'shift-date':
        return selectDate(addDays(state.date, Number(button.dataset.days)));
      case 'go-today':
        return selectDate(shanghaiDate());
      case 'retry-sync':
        return queueSync();
      case 'retry-day':
        return selectDate(state.date);
      case 'retry-shop':
        return loadShop();
      case 'toggle-done': {
        const item = dayItemById(button.dataset.itemId);
        if (item) await setItemDone(item.id, !item.doneAt);
        return;
      }
      case 'quick-reschedule': {
        const item = dayItemById(button.dataset.itemId);
        if (item) await rescheduleSingleItem(item, button.dataset.target);
        return;
      }
      case 'open-reschedule': {
        const item = dayItemById(button.dataset.itemId);
        if (item && itemCanReschedule(item)) openRescheduleModal(item);
        return;
      }
      case 'reschedule-preset':
        await executeRescheduleModal(button.dataset.target);
        return;
      case 'remove-item': {
        const itemId = button.dataset.itemId;
        const item = dayItemById(itemId);
        if (!item) return;
        const date = state.day.date;
        if (item.carriedFrom && !(await confirmDialog('移回目标池', `将「${item.title}」移出清单并停止顺延？事情本身会保留在所属目标中。`, '移出'))) return;
        await writeDay(date, `/items/${itemId}`, 'DELETE');
        renderAll();
        toast(item.carriedFrom ? '已移回目标池，不再顺延' : '已移出当天清单');
        return;
      }
      case 'new-daily':
        openNodeModal({
          mode: 'create',
          track: 'daily',
          sourceDraft: state.dailyQuick,
          initialTitle: state.dailyQuick.title,
          initialPoints: state.dailyQuick.points,
          initialRepeat: state.dailyQuick.repeat ? 'daily' : 'once',
        });
        return;
      case 'edit-daily': {
        const item = dayItemById(button.dataset.itemId);
        if (item) openNodeModal({ mode: 'edit', node: dailyNodeFromItem(item) });
        return;
      }
      case 'stop-routine': {
        const item = dayItemById(button.dataset.itemId);
        if (!item || item.routineUntil || item.track !== 'daily' || item.repeat !== 'daily') return;
        const today = shanghaiDate();
        const ok = await confirmDialog('从明天起停止重复',
          `「${item.title}」将从 ${addDays(today, 1)} 起不再加入清单。今天及以往的打卡和积分都会保留。`,
          '停止重复', false, button);
        if (!ok) return;
        button.disabled = true;
        try {
          await api(`/life/nodes/${item.nodeId}/stop-routine`, {
            method: 'POST', body: { ifVersion: item.version, today },
          });
          toast('已停止重复，今天和以往的记录已保留');
          await refresh();
        } catch (error) {
          button.disabled = false;
          if (error.status === 409 || error.currentNode) await refresh();
          throw error;
        }
        return;
      }
      case 'delete-daily': {
        const item = dayItemById(button.dataset.itemId);
        if (item) await deleteNode(item.nodeId, dailyNodeFromItem(item));
        return;
      }
      case 'open-picker':
        openPicker();
        return;
      case 'picker-add':
        await scheduleNode(id, button);
        return;
      case 'picker-goto-goals':
        closeModal('pickerModal');
        state.tab = 'goals';
        renderTabs();
        renderGoals();
        el('tab-goals').focus();
        return;
      case 'new-reward':
        openRewardModal({ mode: 'create', track: button.dataset.track }, button);
        return;
      case 'edit-reward':
        openRewardModal({ mode: 'edit', rewardId: id }, button);
        return;
      case 'delete-reward': {
        const modal = state.rewardModal;
        const reward = modal?.reward;
        if (!reward || id !== reward.id || modal.busy) return;
        const ok = await confirmDialog('删除奖励', `确定删除「${reward.title}」？已有兑换记录保留。`, '删除');
        if (!ok || modal !== state.rewardModal) return;
        setRewardBusy(modal, true);
        try {
          await api(`/life/rewards/${id}`, { method: 'DELETE', body: { ifVersion: reward.version } });
          if (modal === state.rewardModal) closeModal('rewardModal');
          toast('已删除');
        } catch (error) {
          if (error.currentReward && modal === state.rewardModal) reconcileReward(modal, error.currentReward);
          else toast(userErrorMessage(error), true);
          if (!error.currentReward && error.status !== 404) return;
        } finally {
          setRewardBusy(modal, false);
        }
        await loadShop();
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
          false,
          button
        );
        if (!ok) return;
        pendingRewards.add(id);
        renderShop();
        try {
          if (!rewardKeys.has(id)) rewardKeys.set(id, crypto.randomUUID());
          const data = await api(`/life/rewards/${id}/redeem`, {
            method: 'POST',
            body: { requestKey: rewardKeys.get(id), ifVersion: reward.version },
          });
          rewardKeys.delete(id);
          state.wallet = data.wallet;
          renderWallet();
          refreshHistory();
          await loadShop();
          toast(data.replay ? '这笔兑换已入账，未重复扣分' : `已兑换：${reward.title}`);
        } catch (error) {
          if (error.status >= 400 && error.status < 500) rewardKeys.delete(id);
          if (error.currentReward || error.status === 404) {
            toast('奖励已变更，本次未扣分，请重新核对', true);
            await loadShop();
            return;
          }
          throw error;
        } finally {
          pendingRewards.delete(id);
          renderShop();
        }
        return;
      }
      case 'fulfill':
        return fulfillRedemption(button, id);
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

  document.addEventListener('submit', (event) => {
    const dailyForm = event.target?.closest?.('.daily-quick-form');
    if (dailyForm) {
      event.preventDefault();
      submitDailyQuick(dailyForm).catch((error) => toast(userErrorMessage(error), true));
      return;
    }
    const goalTaskForm = event.target?.closest?.('.goal-quick-form');
    if (goalTaskForm) {
      event.preventDefault();
      submitGoalTaskQuick(goalTaskForm).catch((error) => toast(userErrorMessage(error), true));
      return;
    }
    const subgoalForm = event.target?.closest?.('.subgoal-inline-form');
    if (subgoalForm) {
      event.preventDefault();
      submitSubgoalInline(subgoalForm).catch((error) => toast(userErrorMessage(error), true));
    }
  });

  // Keep the controls in place until the next render. Collapsing on blur can move
  // the task the user is tapping between pointerdown and click.
  el('lifeApp').addEventListener('focusin', event => {
    if (event.target.matches('.daily-quick-form [type="submit"]')) return;
    event.target.closest('.quick-add-form')?.classList.add('expanded');
  });

  function captureQuickInput(target) {
    const form = target.closest('.quick-add-form');
    if (!form) return false;
    const goalId = form.dataset.goalId;
    updateQuickDraft(goalId ? goalTaskDraftFor(goalId) : state.dailyQuick, form);
    return true;
  }

  document.addEventListener('input', (event) => {
    const target = event.target;
    if (!target?.classList) return;
    if (captureQuickInput(target)) return;
    if (target.classList.contains('subgoal-title-input') && state.subgoalComposer) {
      state.subgoalComposer.title = target.value;
    } else if (target.classList.contains('subgoal-points-input') && state.subgoalComposer) {
      state.subgoalComposer.points = target.value;
    }
  });

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (!target?.classList) return;
    if (captureQuickInput(target)) return;
    if (target.classList.contains('subgoal-kind-select') && state.subgoalComposer) {
      state.subgoalComposer.isOngoing = target.value === 'ongoing';
      const form = target.closest('.subgoal-inline-form');
      const pts = form?.querySelector('.subgoal-points-input');
      const input = form?.querySelector('.subgoal-title-input');
      if (pts) {
        pts.classList.toggle('hidden', state.subgoalComposer.isOngoing);
        pts.disabled = state.subgoalComposer.isOngoing;
      }
      if (input) {
        input.placeholder = state.subgoalComposer.isOngoing ? '子长期目标名称，回车创建' : '子阶段目标名称，回车创建';
        input.focus();
      }
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (event.target.type === 'search' && event.target.value) return;
    const row = event.target.closest?.('.day-item, .goal-task-row, .goal-hero');
    const trigger = row?.querySelector('.more-item[aria-expanded="true"]');
    if (trigger && !activeModal()) {
      event.preventDefault();
      toggleRowActions(trigger);
      return;
    }
    if (!el('confirmModal').classList.contains('hidden')) settleConfirm(false);
    else if (!el('rescheduleModal').classList.contains('hidden')) closeModal('rescheduleModal');
    else if (!el('nodeModal').classList.contains('hidden')) closeModal('nodeModal');
    else if (!el('rewardModal').classList.contains('hidden')) closeModal('rewardModal');
    else if (!el('pickerModal').classList.contains('hidden')) closeModal('pickerModal');
    else if (state.subgoalComposer) {
      state.subgoalComposer = null;
      renderGoals();
    }
  });

  for (const modalId of MODAL_IDS) {
    el(modalId).addEventListener('click', (event) => {
      if (event.target !== el(modalId)) return;
      if (modalId === 'confirmModal') settleConfirm(false);
      else closeModal(modalId);
    });
  }

  el('reviewRoot').addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const chart = event.target.closest('.trend-chart');
    if (chart && (event.key === 'Home' || event.key === 'End') && chart.scrollWidth > chart.clientWidth) {
      event.preventDefault();
      chart.scrollLeft = event.key === 'Home' ? 0 : chart.scrollWidth;
      return;
    }
    const cell = event.target.closest('.heatmap-cell');
    if (!cell) return;
    const move = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7, Home: -Infinity, End: Infinity }[event.key];
    if (typeof move !== 'number') return;
    event.preventDefault();
    const cells = Array.from(cell.closest('.heatmap-grid').querySelectorAll('.heatmap-cell'));
    const index = Math.min(cells.length - 1, Math.max(0, cells.indexOf(cell) + move));
    moveHeatmapCursor(cells[index], true);
  });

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
    // renderTabs 已同步转移焦点，异步加载结束时用户可能已切换分区或开始输入。
    handleAction('switch-tab', { dataset: { tab: TABS[next].id } })
      .catch((error) => toast(userErrorMessage(error), true));
  });

  el('dateInput').addEventListener('change', (event) => {
    selectDate(event.target.value).catch((error) => toast(userErrorMessage(error), true));
  });

  el('dayGroups').addEventListener('toggle', (event) => {
    if (event.target?.classList?.contains('day-done-fold')) {
      state.dayDoneOpen = Boolean(event.target.open);
    }
  }, true);

  el('goalDetail').addEventListener('toggle', (event) => {
    const target = event.target;
    if (!target?.classList) return;
    if (target.dataset.goalDoneFold) {
      if (target.open) state.goalDoneOpen.add(target.dataset.goalDoneFold);
      else state.goalDoneOpen.delete(target.dataset.goalDoneFold);
    } else if (target.dataset.subgoalDoneFold) {
      if (target.open) state.subgoalDoneOpen.add(target.dataset.subgoalDoneFold);
      else state.subgoalDoneOpen.delete(target.dataset.subgoalDoneFold);
    }
  }, true);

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

  el('pickerSearch').addEventListener('input', (event) => {
    if (!event.isComposing) filterPicker();
  });
  el('pickerSearch').addEventListener('compositionend', filterPicker);
  el('pickerClear').addEventListener('click', () => {
    el('pickerSearch').value = '';
    filterPicker();
    el('pickerSearch').focus();
  });
  el('rescheduleForm').addEventListener('submit', (event) => {
    event.preventDefault();
    executeRescheduleModal(el('rescheduleDateInput').value).catch((error) => toast(userErrorMessage(error), true));
  });
  el('rewardForm').addEventListener('submit', submitRewardForm);
  el('rewardDeleteBtn').addEventListener('click', () => {
    const modal = state.rewardModal;
    if (!modal || modal.mode !== 'edit') return;
    handleAction('delete-reward', { dataset: { id: modal.rewardId } }).catch((error) => toast(userErrorMessage(error), true));
  });

  // ---------- 启动 ----------
  // 门禁文案：未登录保持原有引导；已登录但未绑定邮箱时切换为强制绑定提示
  const AUTH_GATE_COPY = {
    day: {
      title: '今日清单',
      hint: '记下今天要做的事，也可以从长期目标中挑选下一步。',
    },
    goals: {
      title: '查看目标',
      hint: '登录后，查看主线与支线目标，把下一步排进清单。',
    },
    review: {
      title: '查看复盘',
      hint: '登录后，回顾完成记录、每周趋势和目标进展。',
    },
    shop: {
      title: '进入生命商店',
      hint: '登录后，查看积分和可兑换的奖励，或为自己设定新奖励。',
    },
    bind: {
      title: '请先绑定主流邮箱',
      hint: '所有账号均须绑定唯一主流邮箱，绑定完成后才能继续使用人生进度条。绑定后不可更换或解绑，并可用于找回账号密码。',
      button: '前往绑定邮箱',
    },
  };

  let gateMode = 'login';
  function setAuthGateMode(mode) {
    gateMode = mode;
    const tab = linkedTab();
    const copy = AUTH_GATE_COPY[mode === 'bind' ? 'bind' : tab || 'day'];
    const title = el('authGateTitle');
    const hint = el('authGateHint');
    const link = el('authGateLoginLink');
    const intro = el('authGateIntro');
    if (title) title.textContent = copy.title;
    if (hint) hint.textContent = copy.hint;
    if (link) {
      link.textContent = copy.button || '登录或注册';
      const next = tab ? 'life.html#' + tab : 'life.html';
      link.setAttribute('href', 'wf.html?next=' + encodeURIComponent(next));
    }
    if (intro) {
      intro.classList.toggle('hidden', mode === 'bind');
      for (const item of intro.querySelectorAll('[data-destination]')) {
        const target = item.dataset.destination;
        item.hidden = target === (tab || 'day');
        if (!item.querySelector('svg')) item.querySelector('a').insertAdjacentHTML('afterbegin', ICONS[target]);
      }
    }
  }

  function followTabLink() {
    if (!el('authGate').classList.contains('hidden')) {
      setAuthGateMode(gateMode);
      return;
    }
    if (!document.body.classList.contains('life-ready')) return;
    const tab = location.hash ? linkedTab() : 'day';
    // 跳到正文等普通页内锚点不切换业务分区。
    if (!tab || tab === state.tab) return;
    handleAction('switch-tab', el('tab-' + tab)).catch(error => toast(userErrorMessage(error), true));
  }
  window.addEventListener('hashchange', followTabLink);

  async function bootstrap() {
    try {
      const me = await api('/auth/me');
      window.WF_SITE_CONFIG?.announceSession?.(me);
      if (!me.loggedIn) {
        setAuthGateMode('login');
        el('whoami').textContent = '当前未登录';
        el('authGate').classList.remove('hidden');
        el('lifeApp').classList.add('hidden');
        return;
      }
      if (me.emailBindRequired) {
        // 强制绑定门禁：不展示进度条、不拉取任何业务数据，只引导回 wf.html 完成绑定后跳回本页
        setAuthGateMode('bind');
        el('whoami').textContent = `${me.user.username}（待绑定邮箱）`;
        el('authGate').classList.remove('hidden');
        el('lifeApp').classList.add('hidden');
        el('walletBar').classList.add('hidden');
        return;
      }
      setAuthGateMode('login');
      state.user = me.user;
      restoreView();
      const entryHash = location.hash;
      state.tab = linkedTab() || state.tab;
      state.dailyQuick = readQuickDraft(`day:${state.date}`);
      el('authGate').classList.add('hidden');
      const section = TABS.find(tab => tab.id === state.tab);
      el('whoami').textContent = state.tab === 'day' ? '正在读取清单…' : `正在读取${section.label}…`;
      document.documentElement.dataset.sessionState = 'pending';
      await refresh();
      delete document.documentElement.dataset.sessionState;
      el('whoami').textContent = me.user.username;
      el('lifeApp').classList.remove('hidden');
      el('walletBar').classList.remove('hidden');
      document.body.classList.add('life-ready');
      if (location.hash !== entryHash) followTabLink();
      observeCalendar();
    } catch {
      el('authGate').classList.add('hidden');
      el('lifeApp').classList.add('hidden');
      el('walletBar').classList.add('hidden');
      window.WF_SITE_CONFIG.sessionUnavailable(bootstrap, state.user ? '暂时无法读取目标，请重试' : undefined);
    }
  }

  window.WF_ACCOUNT?.bindLogout(
    () => api('/auth/logout', { method: 'POST' }),
    error => toast(userErrorMessage(error), true)
  );
  bootstrap();
})();
