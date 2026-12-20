(() => {
  'use strict';

  const SITE = window.WF_SITE_CONFIG || {};
  const API_BASES = (() => {
    if (typeof SITE.getApiBases === 'function') return SITE.getApiBases();
    const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    return [local ? 'http://127.0.0.1:8788' : 'https://api.wanderingfiction.xyz'];
  })();

  const TABS = ['write', 'history', 'store', 'ledger'];
  const STATUS_LABELS = { new: '待练', draft: '草稿', grading: '批改中', graded: '已评', transferred: '已转开篇' };
  const DIMENSIONS = [
    { key: 'coherence', label: '衔接与逻辑', skill: 'general' },
    { key: 'focus', label: '专项达成', skill: 'general' },
    { key: 'imagery', label: '画面细节', skill: 'sensory' },
    { key: 'emotion', label: '人物情绪', skill: 'emotion' },
    { key: 'pacing', label: '语言节奏', skill: 'pacing' },
  ];
  const TIER_LABELS = { bronze: '铜章', silver: '银章', gold: '金章', vermilion: '朱印', obsidian: '玄墨' };
  const LEDGER_KIND_LABELS = {
    practice_reward: '练笔奖励',
    perk_purchase: '解锁权益',
    project_boost: '作品置顶',
    gift_sent: '送出赠礼',
    gift_received: '收到回礼',
  };
  // 各主题真实色板（来源 site-tokens.css），仅用于权益商城的色板预览条。
  const THEME_SWATCHES = {
    night: ['#101216', '#191c21', '#20242a', '#f6f0e5', '#b74228', '#e3bd79'],
    paper: ['#f5f1e8', '#fffdf8', '#ede7db', '#29241f', '#ab3a22', '#805619'],
    celadon: ['#eef4f0', '#fbfefb', '#dbe7e0', '#1e2b26', '#1c6a5a', '#866319'],
    parchment: ['#f3ead8', '#fcf6ea', '#e6d9c1', '#2d2318', '#a3381f', '#7a5715'],
    pine: ['#0e1714', '#16231e', '#24352e', '#edf2ec', '#c0532f', '#d8c486'],
    indigo: ['#0d1320', '#151d2e', '#232e44', '#eef1f8', '#c25230', '#e6c97f'],
  };
  const BUILTIN_THEMES = [
    { key: 'night', title: '暗夜活字', mode: 'dark', description: '全站默认暗夜深色，朱砂点睛，夜读专注', costInk: 0, builtin: true },
    { key: 'paper', title: '日间纸色', mode: 'light', description: '暖宣纸日间浅色，明亮清朗长读护眼', costInk: 0, builtin: true },
  ];

  const state = {
    me: null,
    user: null,
    overviewPractice: null,
    home: null,
    homeRequest: null,
    pendingWeakness: null,
    constraints: { minChars: 100, maxChars: 1500, maxAttempts: 3 },
    catalogs: { genres: [], skills: [], difficulties: [] },
    inkBalance: 0,
    dailyAiUsage: null,
    activeTab: 'write',
    tabLoaded: { history: false, store: false, ledger: false },
    selectedPromptId: '',
    fromHistory: false,
    editorPromptId: '',
    detail: null,
    reportAttemptNo: null,
    draft: {
      dirty: false, pending: new Map(), unsynced: new Map(), timer: null, paused: false, lastSaved: '',
      version: 'none', conflict: false, failed: new Set(),
    },
    submission: null,
    generatingCustom: false,
    promptRequest: 0,
    generation: 0,
    history: emptyHistory(),
    store: { data: null, loading: false, busy: false, selected: null },
    ledger: emptyLedger(),
    transfer: { promptId: '', busy: false, conflict: false },
  };

  // ---------- 工具 ----------

  const $ = (id) => document.getElementById(id);

  function append(parent, children) {
    for (const child of children) {
      if (child === undefined || child === null || child === false) continue;
      if (Array.isArray(child)) append(parent, child);
      else if (child instanceof Node) parent.append(child);
      else parent.append(document.createTextNode(String(child)));
    }
  }

  function node(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) {
      for (const key of Object.keys(props)) {
        const value = props[key];
        if (value === undefined || value === null || value === false) continue;
        if (key === 'class') el.className = value;
        else if (key === 'text') el.textContent = String(value);
        else if (key === 'dataset') {
          for (const dataKey of Object.keys(value)) {
            if (value[dataKey] !== undefined && value[dataKey] !== null) el.dataset[dataKey] = String(value[dataKey]);
          }
        } else if (key === 'widthStyle') {
          el.style.width = String(value);
        } else if (key === 'on') {
          for (const evt of Object.keys(value)) el.addEventListener(evt, value[evt]);
        } else if (/^on[a-z]+$/.test(key) && typeof value === 'function') {
          el.addEventListener(key.slice(2), value);
        } else if (value === true) {
          el.setAttribute(key, '');
        } else {
          el.setAttribute(key, String(value));
        }
      }
    }
    append(el, children);
    return el;
  }

  function clear(el) {
    if (el) el.replaceChildren();
    return el;
  }

  function formatTime(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    return raw.replace('T', ' ').replace(/\.\d+Z?$/, '').slice(0, 16);
  }

  function excerpt(text, max) {
    const flat = String(text || '').replace(/\s+/g, ' ').trim();
    return flat.length > max ? flat.slice(0, max) + '…' : flat;
  }

  function countEffective(text) {
    return String(text || '').replace(/\s+/g, '').length;
  }

  function clampPercent(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  function toLocale(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString('zh-CN') : '0';
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function userErrorMessage(error) {
    const raw = String((error && error.message) || error || '').trim();
    if (error && error.accountMismatch) return '登录状态已改变，请确认当前账号';
    if (error && error.name === 'AbortError') return '请求已取消';
    if (/failed to fetch|networkerror|network request failed|load failed|network error|fetch failed/i.test(raw)) return '网络连接失败，请检查网络后重试';
    if (/timed? ?out|超时/i.test(raw)) return '请求超时，请稍后重试';
    if (/unexpected token|invalid json|is not valid json|json parse/i.test(raw)) return '服务器返回数据异常，请稍后重试';
    if (/^HTTP \d{3}$/.test(raw)) return '请求失败（' + raw + '）';
    return raw || '操作失败，请稍后重试';
  }

  let toastTimer = null;
  function toast(message, isError) {
    const el = $('toast');
    if (!el) return;
    el.textContent = String(message || '');
    el.classList.toggle('err', Boolean(isError));
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), isError ? 3600 : 2600);
  }

  function setButtonBusy(button, busy, busyText) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.idleText) button.dataset.idleText = button.textContent;
      button.disabled = true;
      button.textContent = busyText || '处理中…';
    } else {
      button.disabled = false;
      button.textContent = busyText || button.dataset.idleText || button.textContent;
      delete button.dataset.idleText;
    }
  }

  // ---------- API ----------

  async function api(path, options) {
    const opts = options || {};
    const method = String(opts.method || 'GET').toUpperCase();
    const isRead = method === 'GET';
    const signal = opts.signal || (typeof SITE.readSignal === 'function' ? SITE.readSignal(path, method, opts.readGroup) : undefined);
    let lastError = null;
    for (const base of API_BASES) {
      try {
        const init = { method, signal, credentials: 'include', cache: 'no-store' };
        if (opts.body !== undefined) {
          init.headers = { 'Content-Type': 'application/json' };
          init.body = JSON.stringify(opts.body);
        }
        const fetcher = typeof SITE.accountFetch === 'function' ? SITE.accountFetch : fetch;
        const response = await fetcher(base + '/wf/api' + path, init);
        const type = response.headers.get('content-type') || '';
        const data = type.includes('application/json') ? await response.json() : await response.text();
        if (!response.ok) {
          const message = data && typeof data === 'object' && data.error ? data.error : '请求失败（HTTP ' + response.status + '）';
          const error = new Error(message);
          error.status = response.status;
          error.data = data && typeof data === 'object' ? data : null;
          error.responseReceived = true;
          throw error;
        }
        return data;
      } catch (error) {
        if (error && error.accountMismatch) throw error;
        if (error && error.responseReceived) throw error;
        if (signal && signal.aborted) throw new Error('请求超时，请稍后重试');
        if (!isRead) throw new Error('未收到保存结果，请刷新核对后再试');
        lastError = error;
      }
    }
    throw lastError || new Error('网络连接失败，请检查网络后重试');
  }

  function handleAccountMismatch() {
    toast('登录状态已改变，请确认当前账号', true);
  }

  // ---------- 本地草稿暂存 ----------

  function draftKey(promptId) {
    return 'wf_practice_draft_v1:' + ((state.user && state.user.id) || 'guest') + ':' + promptId;
  }

  // 每份未同步稿单独存放。其他标签页的修改不能被本页迟到的保存回执清掉。
  function recoveryPrefix() {
    return 'wf_practice_recovery_v1:' + state.user.id + ':';
  }

  function recoveryCopies() {
    const copies = new Map();
    if (!state.user) return copies;
    const prefix = recoveryPrefix();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        let record;
        try { record = JSON.parse(localStorage.getItem(key)); } catch { continue; }
        if (!record?.promptId || record.file !== key || typeof record.content !== 'string') continue;
        const previous = copies.get(record.promptId);
        if (!previous || record.at > previous.at) copies.set(record.promptId, record);
      }
    } catch { /* 无本地存储时仍可使用本页内存。 */ }
    return copies;
  }

  function showRecoveries() {
    const box = clear($('draftRecovery'));
    const copies = recoveryCopies();
    copies.delete(state.selectedPromptId);
    for (const id of copies.keys()) {
      if (state.draft.pending.has(id) || grading(id)) copies.delete(id);
    }
    box.hidden = !copies.size;
    if (!copies.size) return;
    box.append(node('strong', { text: '本机还有未同步草稿' }));
    for (const [id, copy] of copies) {
      box.append(node('button', { type: 'button', class: 'soft',
        text: '打开核对 · ' + excerpt(copy.title || '练笔草稿', 22),
        onclick: () => openPrompt(id, null, false) }));
    }
  }

  function readLocalDraft(promptId, recover = false) {
    const key = draftKey(promptId);
    if (state.draft.unsynced.has(key)) return state.draft.unsynced.get(key);
    let local;
    try {
      const parsed = JSON.parse(sessionStorage.getItem(key));
      if (typeof parsed?.content === 'string') local = parsed;
    } catch (error) { /* 存储不可用时忽略 */ }
    if (!local && recover) {
      local = recoveryCopies().get(promptId);
      // 其他窗口可能仍在编辑，不能擅自代它上传。
      if (local) local.review = true;
    }
    if (local) state.draft.unsynced.set(key, local);
    return local;
  }

  function ownsCopy(record, promptId) {
    if (!record?.file?.startsWith(recoveryPrefix() + promptId + ':')) return false;
    const current = JSON.parse(localStorage.getItem(record.file));
    return current?.at === record.at && current.content === record.content && current.baseVersion === record.baseVersion;
  }

  function writeLocalDraft(promptId, content, baseVersion = state.draft.version) {
    const key = draftKey(promptId);
    const previous = state.draft.unsynced.get(key);
    const snapshot = {
      promptId, content: String(content || ''), baseVersion, at: Date.now(),
      title: state.detail?.prompt?.id === promptId ? state.detail.prompt.title : previous?.title,
      review: state.editorPromptId === promptId && state.draft.conflict,
    };
    try {
      snapshot.file = ownsCopy(previous, promptId) ? previous.file
        : recoveryPrefix() + promptId + ':' + Date.now() + '-' + Math.random().toString(36).slice(2);
      localStorage.setItem(snapshot.file, JSON.stringify(snapshot));
    } catch { delete snapshot.file; }
    state.draft.unsynced.set(key, snapshot);
    try { sessionStorage.setItem(key, JSON.stringify(snapshot)); } catch { /* 仍有内存中的原文 */ }
  }

  function clearLocalDraft(promptId) {
    const key = draftKey(promptId);
    const previous = state.draft.unsynced.get(key);
    try {
      if (ownsCopy(previous, promptId)) localStorage.removeItem(previous.file);
    } catch { /* 清理失败时保留副本 */ }
    state.draft.unsynced.delete(key);
    state.draft.failed.delete(promptId);
    try { window.sessionStorage.removeItem(key); } catch { state.draft.unsynced.set(key, null); }
    if (promptId !== state.selectedPromptId && !$('draftRecovery').hidden) showRecoveries();
  }

  // ---------- 门禁与会话 ----------

  const AUTH_GATE_COPY = {
    write: {
      title: '今日练笔',
      hint: '从每日三题中挑选，也可以自选题材。写完后查看 AI 批改和改稿建议。',
    },
    history: {
      title: '查看练笔档案与成长',
      hint: '登录后回顾以前写过的题目，查看近期得分和五项能力的变化。',
    },
    store: {
      title: '进入墨滴权益商城',
      hint: '登录后查看墨滴余额、可兑换的权益和已经获得的奖励。',
    },
    ledger: {
      title: '查看墨滴流水',
      hint: '登录后按时间查看每笔墨滴收入、支出和变动后的余额。',
    },
    bind: {
      title: '请先绑定主流邮箱',
      hint: '所有账号均须绑定唯一主流邮箱，绑定完成后才能继续使用练笔工坊。正在前往绑定页面…',
    },
  };

  function requestedTab() {
    const tab = location.hash.slice(1);
    return TABS.includes(tab) ? tab : 'write';
  }

  function loginLink() {
    const tab = requestedTab();
    const next = location.hash === '#' + tab ? 'practice.html#' + tab : 'practice.html';
    return 'wf.html?next=' + encodeURIComponent(next);
  }

  function showGate(mode) {
    const gate = $('authGate');
    const app = $('practiceApp');
    const meta = $('bannerMeta');
    if (!gate || !app || !meta) return;
    app.classList.add('hidden');
    meta.hidden = true;
    if (!mode) { gate.classList.add('hidden'); return; }
    const copy = AUTH_GATE_COPY[mode === 'bind' ? 'bind' : requestedTab()];
    $('authGateTitle').textContent = copy.title;
    $('authGateHint').textContent = copy.hint;
    const link = $('authGateLoginLink');
    link.textContent = mode === 'bind' ? '前往绑定邮箱' : '登录或注册';
    link.setAttribute('href', loginLink());
    const intro = $('authGateIntro');
    intro.classList.toggle('hidden', mode === 'bind');
    const current = requestedTab();
    for (const item of intro.querySelectorAll('[data-destination]')) {
      const target = item.dataset.destination;
      item.hidden = target === current;
      if (!item.querySelector('svg')) item.querySelector('a').prepend($('tab-' + target).querySelector('svg').cloneNode(true));
    }
    gate.classList.remove('hidden');
  }

  function resetWorkspace() {
    ++state.promptRequest;
    clearTimeout(state.draft.timer);
    state.draft.timer = null;
    state.home = null;
    state.homeRequest = null;
    state.pendingWeakness = null;
    state.dailyAiUsage = null;
    renderQuota();
    $('dailyProgress').textContent = '';
    $('dailySection').hidden = false;
    $('customSection').hidden = true;
    $('growthSection').hidden = true;
    $('trendSection').hidden = true;
    $('dailyList').removeAttribute('aria-busy');
    $('dailyRetryBtn').disabled = false;
    $('dailyRetryBtn').textContent = '重新加载今日题目';
    state.overviewPractice = null;
    state.detail = null;
    state.selectedPromptId = '';
    state.fromHistory = false;
    state.editorPromptId = '';
    state.reportAttemptNo = null;
    state.draft.dirty = false;
    state.draft.paused = false;
    state.draft.pending.clear();
    state.draft.unsynced.clear();
    state.draft.failed.clear();
    clear($('draftRecovery')).hidden = true;
    $('copyDraftBtn').hidden = true;
    state.draft.lastSaved = '';
    state.draft.version = 'none';
    setDraftConflict(false);
    state.submission = null;
    state.generatingCustom = false;
    state.history = emptyHistory();
    $('historyFilter').value = '';
    $('historyFilter').hidden = $('historyReport').hidden = $('historyTop').hidden = $('showGrowth').hidden = true;
    $('historyRecords').hidden = false;
    if (confirmResolver) settleConfirm(false);
    if ($('boostPicker').open) $('boostPicker').close();
    clearBoostPicker();
    state.store = { data: null, loading: false, busy: false, selected: null };
    selectStoreTab($('store-themes'));
    $('storeNotice').classList.add('hidden');
    state.ledger = emptyLedger();
    syncLedgerFilter();
    $('ledgerList').removeAttribute('aria-busy');
    document.querySelector('.ledger-columns').hidden = true;
    state.tabLoaded = { history: false, store: false, ledger: false };
    state.transfer = { promptId: '', busy: false, conflict: false };
    const containers = ['dailyList', 'customList', 'workbenchPrompt', 'reportTabs', 'reportBody', 'reportActions',
      'growthStats', 'dimensionChart', 'trendList', 'historyList', 'inkAccountCard', 'themeStore',
      'titleSlotPreview', 'titleStore', 'namecardStore', 'boostTiers', 'boostStatus', 'boostSelected', 'storeNotice', 'ledgerList'];
    for (const id of containers) {
      const el = $(id);
      if (el) el.replaceChildren();
    }
    const editor = $('draftEditor');
    if (editor) { editor.value = ''; editor.readOnly = false; }
    $('workbench').classList.add('hidden');
    $('editorBlock').hidden = true;
    $('promptSource').textContent = '';
    $('reportBlock').classList.add('hidden');
    $('submitMessage').classList.add('hidden');
    $('storeNotice').classList.add('hidden');
    $('storeNotice').replaceChildren();
    $('dailyUnavailable').classList.add('hidden');
    $('attemptHint').textContent = '';
    $('draftStatus').textContent = '';
    $('charCounter').textContent = '';
    $('charHint').textContent = '';
    $('historyMeta').textContent = '';
    $('historyStatus').textContent = '';
    $('ledgerMeta').textContent = '';
    $('ledgerLatestBtn').hidden = true;
    $('ledgerLatestBtn').removeAttribute('aria-disabled');
    $('ledgerStatus').textContent = '';
    $('dailyDateNote').textContent = '';
    $('customStatus').textContent = '';
    $('customStatus').classList.remove('is-error', 'is-ok');
    const moreHistory = $('loadMoreHistoryBtn');
    moreHistory.hidden = true; moreHistory.disabled = false; moreHistory.textContent = '加载更多';
    const moreLedger = $('ledgerMoreBtn');
    moreLedger.removeAttribute('aria-disabled');
    moreLedger.hidden = true;
    moreLedger.textContent = '加载更多';
  }

  function updateWhoami() {
    if (!state.me || !state.me.loggedIn || !state.user) return;
    const who = $('whoami');
    if (!who) return;
    let done = null;
    let total = 3;
    if (state.home && Array.isArray(state.home.dailyPrompts) && state.home.dailyPrompts.length) {
      total = state.home.dailyPrompts.length;
      done = state.home.dailyPrompts.filter((p) => Number(p.session && p.session.attemptCount) > 0).length;
    } else if (state.overviewPractice) {
      done = Number(state.overviewPractice.todayCompletedCount) || 0;
      total = Number(state.overviewPractice.todayDailyTotal) || 3;
    }
    who.textContent = '当前用户：' + (state.user.username || '');
    $('dailyProgress').textContent = done === null ? '' : '精选已练 ' + done + ' / ' + total;
  }

  function enterApp(me) {
    state.me = me;
    state.user = me.user || null;
    state.overviewPractice = (me.overview && me.overview.practice) || null;
    const balance = me.inkBalance !== undefined ? me.inkBalance : (state.overviewPractice && state.overviewPractice.inkBalance);
    updateInkBalance(balance || 0);
    showGate(null);
    $('practiceApp').classList.remove('hidden');
    $('bannerMeta').hidden = false;
    document.body.classList.add('practice-ready');
    updateWhoami();
    restoreTabFromHash();
  }

  async function bootstrap() {
    const gen = ++state.generation;
    try {
      const me = await api('/auth/me?overview=1', { readGroup: 'me' });
      if (gen !== state.generation) return;
      state.me = me;
      state.user = me.loggedIn ? (me.user || null) : null;
      if (typeof SITE.announceSession === 'function') SITE.announceSession(me);
      if (!me.loggedIn) {
        state.user = null;
        showGate('login');
        $('whoami').textContent = '当前未登录';
        return;
      }
      if (me.emailBindRequired) {
        state.user = null;
        showGate('bind');
        $('whoami').textContent = ((me.user && me.user.username) || '当前账号') + '（待绑定邮箱）';
        window.location.href = loginLink();
        return;
      }
      enterApp(me);
    } catch (error) {
      if (gen !== state.generation) return;
      if (error && error.accountMismatch) { verifyAccount(false); return; }
      showGate(null);
      $('practiceApp').classList.add('hidden');
      if (typeof SITE.sessionUnavailable === 'function') SITE.sessionUnavailable(() => bootstrap());
      else $('whoami').textContent = '暂时无法确认登录状态，请刷新重试';
    }
  }

  // 全站账号弹窗保管原账号的编辑区，核对期间不能再由练笔页并行重置它。
  const accountPaused = () => document.documentElement.hasAttribute('data-account-check');
  let checkingAccount = false;
  async function verifyAccount(quiet) {
    if (checkingAccount || !state.me || accountPaused()) return;
    checkingAccount = true;
    try {
      const previousBalance = state.inkBalance;
      const me = await api('/auth/me', { readGroup: 'account-check' });
      if (accountPaused()) return;
      const site = window.WF_SITE_CONFIG || {};
      const previous = typeof site.currentAccount === 'function' ? site.currentAccount() : null;
      const next = me.loggedIn ? String((me.user && me.user.id) || 'guest') : 'guest';
      const changed = Boolean(previous && previous !== next) || Boolean(typeof site.accessChanged === 'function' && site.accessChanged(me));
      if (changed) {
        resetWorkspace();
        state.me = me;
        state.user = me.loggedIn ? (me.user || null) : null;
        if (typeof site.announceSession === 'function') site.announceSession(me);
        if (!me.loggedIn) {
          state.user = null;
          showGate('login');
          $('whoami').textContent = '当前未登录';
          return;
        }
        if (me.emailBindRequired) {
          state.user = null;
          showGate('bind');
          $('whoami').textContent = ((me.user && me.user.username) || '当前账号') + '（待绑定邮箱）';
          window.location.href = loginLink();
          return;
        }
        state.user = me.user || null;
        enterApp(me);
        return;
      }
      // 同一账号：保留当前输入与界面，只同步站点会话状态与余额。
      if (state.inkBalance === previousBalance) updateInkBalance(me.inkBalance);
      if (typeof site.announceSession === 'function') site.announceSession(me);
      return me.loggedIn && !me.emailBindRequired && me.user?.id === state.user?.id;
    } catch (error) {
      if (!quiet) toast('暂时无法确认登录状态，请稍后重试', true);
    } finally {
      checkingAccount = false;
    }
  }

  function emptyLedger(direction = 'all') {
    return { direction, items: [], total: 0, hasMore: false, loading: false, before: null, newEntries: false };
  }

  function updateInkBalance(value, { fromStore = false, fromLedger = false } = {}) {
    if (value === undefined) return;
    const next = Number(value) || 0;
    const changed = next !== state.inkBalance;
    state.inkBalance = next;
    if (state.home) state.home.inkBalance = next;
    const el = $('inkBalanceValue');
    if (el) el.textContent = toLocale(next);
    if (!changed) return;
    // 收支会改变分页起点，旧请求即使稍后到达也不能接回旧列表。
    if (!fromLedger && (state.tabLoaded.ledger || state.ledger.loading)) {
      state.ledger = emptyLedger(state.ledger.direction);
      state.tabLoaded.ledger = false;
      if (state.activeTab === 'ledger') loadLedger(true);
    }
    if (!fromStore && state.store.data) {
      state.tabLoaded.store = false;
      if (state.activeTab === 'store' && !state.store.busy) loadStore();
    }
  }

  function renderQuota() {
    const usage = state.dailyAiUsage || (state.home && state.home.dailyAiUsage) || null;
    const quota = $('gradeQuota');
    if (quota) {
      if (usage) {
        const limit = Number(usage.gradesLimit) > 0 ? Number(usage.gradesLimit) : 30;
        const used = Math.max(0, Number(usage.gradesUsed) || 0);
        quota.textContent = 'AI 批改余 ' + Math.max(0, limit - used) + ' 次';
        quota.title = '今日 AI 批改已用 ' + used + ' / ' + limit + ' 次';
      } else {
        quota.textContent = '';
        quota.removeAttribute('title');
      }
    }
    const customQuota = $('customQuota');
    if (customQuota) {
      if (usage) {
        const limit = Number(usage.customPromptsLimit) > 0 ? Number(usage.customPromptsLimit) : 15;
        const used = Math.max(0, Number(usage.customPromptsUsed) || 0);
        customQuota.textContent = '今日自选出题已用 ' + used + ' / ' + limit + ' 次';
      } else {
        customQuota.textContent = '';
      }
    }
  }

  // ---------- 标签页与 hash ----------

  function activateTab(tab, options) {
    const opts = options || {};
    if (!TABS.includes(tab)) tab = 'write';
    const app = $('practiceApp');
    if (tab !== 'store' && $('boostPicker').open) $('boostPicker').close();
    if (tab !== 'write' && state.submission) state.submission.follow = false;
    if (tab !== 'write' && $('draftCompare').open) $('draftCompare').close();
    const showPicker = tab === 'write' && !opts.onlyPrompt && $('dailySection').hidden;
    const resetScroll = (tab !== state.activeTab || showPicker) && app.getBoundingClientRect().top < 0;
    if (tab !== 'write') state.pendingWeakness = null;
    state.activeTab = tab;
    for (const key of TABS) {
      const button = $('tab-' + key);
      const panel = $('panel-' + key);
      if (!button || !panel) continue;
      const active = key === tab;
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.tabIndex = active ? 0 : -1;
      button.classList.toggle('active', active);
      panel.hidden = !active;
      panel.classList.toggle('hidden', !active);
    }
    if (opts.updateHash !== false) {
      const target = '#' + tab;
      if (location.hash !== target) {
        try { window.history.replaceState(null, '', target); }
        catch (error) { location.hash = tab; }
      }
    }
    if (tab === 'write') {
      showRecoveries();
      // 读档案时只取原题。点「今日练笔」才请求可能会触发当日出题的题库。
      $('dailySection').hidden = Boolean(opts.onlyPrompt && !state.home && !state.homeRequest);
      // 触屏或辅助技术激活当前标签时，焦点可能仍在旧题面。移出后不再补偿旧题的位移。
      if (showPicker) $('tab-write').focus({ preventScroll: true });
      if (!$('dailySection').hidden && !state.home) loadHome();
    } else if (tab === 'history') {
      if (!state.tabLoaded.history) loadHistory(true);
      else renderHistory();
    } else if (tab === 'store') {
      if (!state.tabLoaded.store) loadStore();
      else if (state.store.data) renderStore();
    } else if (tab === 'ledger') {
      if (!state.tabLoaded.ledger) loadLedger(true);
    }
    // 先挂载题库占位，再对齐分区。否则浏览器的滚动锚定会把上方插入的内容推到视口外。
    if (resetScroll) app.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  function restoreTabFromHash() {
    activateTab(requestedTab(), { updateHash: false });
  }

  // ---------- 今日练笔：首页与题目卡 ----------

  function grading(promptId = state.selectedPromptId) {
    return state.submission?.promptId === promptId;
  }

  function sessionStatus(session) {
    if (!session) return 'new';
    if (session.transferredAt) return 'transferred';
    if (Number(session.attemptCount || 0) > 0) return 'graded';
    if (String(session.draftContent || '').trim()) return 'draft';
    return 'new';
  }

  function difficultyMeta(key) {
    const list = (state.catalogs && state.catalogs.difficulties) || [];
    return list.find((item) => item.key === key) || { key, label: key || '入门', inkMultiplier: 1 };
  }

  function maxInkFor(prompt) {
    if (Number(prompt?.maxInk) > 0) return Number(prompt.maxInk);
    const mult = Number(difficultyMeta(prompt && prompt.difficulty).inkMultiplier) || 1;
    return Math.round(60 * mult);
  }

  function showDailyError(message) {
    const box = $('dailyUnavailable');
    const text = $('dailyUnavailableText');
    if (text) text.textContent = message || '今日题目暂时无法生成，AI 出题服务可能正忙，请稍后重试。';
    if (box) box.classList.remove('hidden');
  }

  function promptCardStatus(prompt) {
    if (grading(prompt.id)) return 'grading';
    const status = prompt.status || sessionStatus(prompt.session);
    // 本标签页保存尚未完成时仍可回到原稿。跨设备版本核对留给打开题目时处理。
    if (status === 'new' && readLocalDraft(prompt.id)?.content.trim()) return 'draft';
    return status;
  }

  function renderPromptCard(prompt, isDaily, status = promptCardStatus(prompt)) {
    const session = prompt.session || null;
    const bestScore = session && session.bestScore !== null && session.bestScore !== undefined ? Number(session.bestScore) : null;
    const totalInk = Number(session && session.totalInkAwarded) || 0;
    const active = state.selectedPromptId === prompt.id;
    const title = prompt.title || '未命名题目';
    const label = status === 'draft' ? '继续写' : STATUS_LABELS[status] || '待练';
    const source = isDaily && prompt.slot ? '第 ' + prompt.slot + ' 题' : '自选题';
    const difficulty = prompt.difficultyLabel || prompt.difficulty || '';
    const tags = [prompt.genreLabel || prompt.genre, prompt.skillLabel || prompt.skill].filter(Boolean).join(' · ');
    return node('article', {
      class: 'prompt-card' + (active ? ' active' : ''),
      dataset: { promptId: prompt.id, status },
    },
      node('button', {
        type: 'button', class: 'prompt-link',
        'aria-controls': 'workbench', 'aria-current': active ? 'true' : null,
        'aria-label': [title, source, label, difficulty, tags].filter(Boolean).join('，'),
        onclick: () => openPrompt(prompt.id),
      },
        node('span', { class: 'prompt-card-top' },
          node('span', { class: 'prompt-source', text: [source, difficulty].filter(Boolean).join(' · ') }),
          bestScore !== null ? node('span', { class: 'prompt-best', text: '最高 ' + bestScore + ' 分' }) : null,
          node('span', { class: 'status-badge status-' + status, text: label })
        ),
        node('span', { class: 'prompt-title' },
          node('span', { text: title }),
          node('span', { class: 'prompt-arrow', 'aria-hidden': 'true', text: '→' })
        ),
        node('span', { class: 'prompt-excerpt', text: excerpt(prompt.passage, 96) }),
        node('span', { class: 'prompt-card-foot' },
          node('span', { text: tags }),
          totalInk > 0
            ? node('span', { class: 'earned', text: '已获 ' + totalInk + ' / ' + maxInkFor(prompt) + ' 墨滴' })
            : node('span', { class: 'ink-hint', text: '满分 ' + maxInkFor(prompt) + ' 墨滴' })
        )
      )
    );
  }

  function renderDailyList() {
    const list = clear($('dailyList'));
    const data = state.home;
    if (!list || !data) return;
    const prompts = Array.isArray(data.dailyPrompts) ? data.dailyPrompts : [];
    if (data.dailyUnavailable) {
      showDailyError('今日题目暂时无法全部生成，AI 出题服务可能正忙，可稍后点击「重新加载今日题目」。');
    } else {
      $('dailyUnavailable').classList.add('hidden');
      if (!prompts.length) showDailyError('今日题目暂时不可用，请稍后点击「重新加载今日题目」。');
    }
    if (!prompts.length) {
      list.append(node('div', { class: 'empty-state', text: '今日精选题目正在路上，可先试试下方的自由自选出题。' }));
      return;
    }
    // 仅改变呈现顺序，保留原题号及对应的草稿、批改、返回位置。
    const cards = prompts.map(prompt => renderPromptCard(prompt, true));
    cards.sort((a, b) => Number(b.dataset.status === 'draft') - Number(a.dataset.status === 'draft'));
    list.append(...cards);
  }

  function renderCustomList() {
    const list = clear($('customList'));
    if (!list) return;
    const prompts = (state.home && Array.isArray(state.home.recentCustomPrompts)) ? state.home.recentCustomPrompts : [];
    if (!prompts.length) {
      list.append(node('div', { class: 'empty-state', text: '还没有自选题。选好上方的题材和训练专项，就能生成专属练习。' }));
      return;
    }
    for (const prompt of prompts.slice(0, 12)) list.append(renderPromptCard(prompt, false));
  }

  function refreshPromptLists() {
    if (!state.home) return;
    const focused = document.activeElement?.closest('.prompt-card');
    const previous = focused?.getBoundingClientRect();
    keepReadingPosition(() => {
      renderDailyList();
      renderCustomList();
    });
    if (focused) {
      const current = promptButton(focused.dataset.promptId);
      current?.focus({ preventScroll: true });
      const rect = current?.getBoundingClientRect();
      if (rect && previous.bottom > 48 && previous.top < innerHeight && (rect.top < 48 || rect.bottom > innerHeight)) {
        current.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    }
  }

  function applySession(item, session) {
    item.session = session || null;
    item.status = sessionStatus(session);
  }

  function updateHomeSession(promptId, session) {
    // 先从档案进入写作时，题库加载期间可能收到更晚的保存或批改回执。
    state.homeRequest?.set(promptId, session);
    let changed = false;
    for (const list of [state.home?.dailyPrompts, state.home?.recentCustomPrompts, state.history.items]) {
      const item = list?.find(entry => entry.id === promptId);
      if (!item) continue;
      if (item.session?.draftVersion !== session?.draftVersion || item.session?.transferredAt !== session?.transferredAt) changed = true;
      applySession(item, session);
    }
    return changed;
  }

  async function loadHome() {
    if (state.homeRequest) return;
    const request = new Map();
    state.homeRequest = request;
    const list = $('dailyList');
    if (!state.home) {
      $('customSection').hidden = true;
      $('dailyDateNote').textContent = '正在读取今日题目…';
      list.setAttribute('aria-busy', 'true');
      list.replaceChildren(...Array.from({ length: 3 }, () => node('div', { class: 'prompt-placeholder', 'aria-hidden': 'true' })));
    }
    try {
      const previousBalance = state.inkBalance;
      const usage = state.dailyAiUsage;
      const data = await api('/practice/home', { readGroup: 'home' });
      if (state.homeRequest !== request) return;
      for (const item of [...(data.dailyPrompts || []), ...(data.recentCustomPrompts || [])]) {
        if (request.has(item.id)) applySession(item, request.get(item.id));
      }
      state.home = data;
      state.constraints = Object.assign({ minChars: 100, maxChars: 1500, maxAttempts: 3 }, data.constraints || {});
      state.catalogs = Object.assign({ genres: [], skills: [], difficulties: [] }, data.catalogs || {});
      if (state.inkBalance === previousBalance) updateInkBalance(data.inkBalance);
      if (state.dailyAiUsage === usage) state.dailyAiUsage = data.dailyAiUsage || null;
      renderQuota();
      fillCustomCatalogs();
      keepReadingPosition(() => {
        $('customSection').hidden = false;
        renderDailyList();
        renderCustomList();
        $('dailyDateNote').textContent = data.dateKey ? '北京时间 ' + data.dateKey : '';
      });
      updateWhoami();
      if (state.pendingWeakness) selectWeakness();
    } catch (error) {
      if (state.homeRequest !== request) return;
      if (error && error.accountMismatch) { handleAccountMismatch(); return; }
      showDailyError('今日题目加载失败：' + userErrorMessage(error));
    } finally {
      if (state.homeRequest === request) {
        state.homeRequest = null;
        list.removeAttribute('aria-busy');
        if (!state.home) {
          list.replaceChildren();
          $('dailyDateNote').textContent = '';
        }
      }
    }
  }

  function fillSelect(select, items, formatter) {
    if (!select) return;
    const current = select.value;
    clear(select);
    for (const item of items) {
      select.append(node('option', { value: item.key, text: formatter ? formatter(item) : item.label }));
    }
    if (current && items.some((item) => item.key === current)) select.value = current;
  }

  function fillCustomCatalogs() {
    const catalogs = state.catalogs || {};
    if (Array.isArray(catalogs.genres) && catalogs.genres.length) fillSelect($('customGenre'), catalogs.genres);
    if (Array.isArray(catalogs.skills) && catalogs.skills.length) fillSelect($('customSkill'), catalogs.skills);
    if (Array.isArray(catalogs.difficulties) && catalogs.difficulties.length) {
      fillSelect($('customDifficulty'), catalogs.difficulties, (item) => item.label + '（墨滴倍率 ×' + (item.inkMultiplier || 1) + '）');
    }
  }

  function setCustomStatus(message, isError, isOk) {
    const el = $('customStatus');
    if (!el) return;
    el.textContent = message || '';
    el.classList.toggle('is-error', Boolean(isError));
    el.classList.toggle('is-ok', Boolean(isOk));
  }

  async function generateCustomPrompt(event) {
    if (event) event.preventDefault();
    if (state.generatingCustom) return;
    const genre = $('customGenre').value;
    const skill = $('customSkill').value;
    const difficulty = $('customDifficulty').value;
    const inspirationRaw = $('customInspiration').value;
    if (!genre || !skill || !difficulty) {
      setCustomStatus('请先选择题材流派、训练专项与难度。', true);
      return;
    }
    if (inspirationRaw.length > 120) {
      setCustomStatus('创作灵感不能超过 120 个字符。', true);
      return;
    }
    state.generatingCustom = true;
    const previousRequest = state.promptRequest;
    const previousText = $('draftEditor').value;
    const button = $('customGenerateBtn');
    button.disabled = true;
    button.textContent = 'AI 正在出题…';
    setCustomStatus('正在为你拟定专属题目，请稍候…');
    try {
      const data = await api('/practice/prompts/custom', {
        method: 'POST',
        body: { genre, skill, difficulty, inspiration: inspirationRaw },
      });
      state.generatingCustom = false;
      state.dailyAiUsage = data.dailyAiUsage || state.dailyAiUsage;
      renderQuota();
      const session = data.session || null;
      invalidateHistory();
      if (state.home && data.prompt) {
        const entry = Object.assign({}, data.prompt, { session, status: sessionStatus(session) });
        state.home.recentCustomPrompts = [entry].concat((state.home.recentCustomPrompts || []).filter((item) => item.id !== entry.id)).slice(0, 12);
      }
      const unchanged = $('customInspiration').value === inspirationRaw && $('customGenre').value === genre &&
        $('customSkill').value === skill && $('customDifficulty').value === difficulty;
      if (unchanged) $('customInspiration').value = '';
      const openNow = unchanged && state.activeTab === 'write' && previousRequest === state.promptRequest &&
        previousText === $('draftEditor').value && document.activeElement !== $('draftEditor');
      keepReadingPosition(() => {
        renderCustomList();
        setCustomStatus(openNow ? '专属题已生成，已为你打开下方练笔工作台。' : '专属题已生成，可在「最近自选题」中打开。', false, true);
      });
      toast('AI 已生成专属题');
      if (openNow) await openPrompt(data.prompt.id, { prompt: data.prompt, session, attempts: [] });
    } catch (error) {
      state.generatingCustom = false;
      if (error && error.accountMismatch) { handleAccountMismatch(); return; }
      if (error && error.status === 503) setCustomStatus('AI 出题服务暂时繁忙，请稍后重试。', true);
      else if (error && error.status === 429) setCustomStatus(error.message || '今日自选出题次数已达上限，请明天再来。', true);
      else if (error && error.status === 400) setCustomStatus(userErrorMessage(error) || '出题参数无效，请检查后重试。', true);
      else setCustomStatus(userErrorMessage(error) || '出题失败，请稍后重试。', true);
    } finally {
      state.generatingCustom = false;
      button.disabled = false;
      button.textContent = 'AI 生成专属题';
    }
  }

  // ---------- 工作台：题面 / 编辑 / 批改报告 ----------

  // 异步回执会改变上方题库的高度。仅补偿正在阅读的工作台在本次更新内实际产生的位移。
  function keepReadingPosition(update) {
    const workbench = $('workbench');
    const before = workbench.getBoundingClientRect();
    const reading = before.bottom > 0 && (before.top <= 80 || workbench.contains(document.activeElement));
    update();
    if (!reading) return;
    const delta = workbench.getBoundingClientRect().top - before.top;
    if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: 'instant' });
  }

  function scrollToWorkbench() {
    const workbench = $('workbench');
    if (!workbench || workbench.classList.contains('hidden')) return;
    workbench.focus({ preventScroll: true });
    workbench.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }

  function promptButton(id) {
    const card = Array.from(document.querySelectorAll('.prompt-card')).find(el => el.dataset.promptId === String(id));
    return card?.querySelector('.prompt-link');
  }

  function focusDraftEditor() {
    const editor = $('draftEditor');
    if (!$('editorBlock').getClientRects().length) return;
    editor.focus({ preventScroll: true });
    $('editorBlock').scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  }

  // 部分手机展开键盘时只缩小 visualViewport。只在尺寸变化时补偿被挡住的正文，不干预手动滚动。
  function fitDraftViewport() {
    const editor = $('draftEditor');
    const view = window.visualViewport;
    if (document.activeElement !== editor || (view && view.scale > 1.01)) return;
    const height = view?.height || window.innerHeight;
    // 键盘覆盖布局视口时保留页尾滚动空间，否则最后一屏无法继续上移。
    $('editorBlock').style.setProperty('--draft-viewport', height + 'px');
    const rect = editor.getBoundingClientRect();
    const offset = view?.offsetTop || 0;
    const top = Math.max(offset, $('tabBar').getBoundingClientRect().bottom) + 8;
    const bottom = offset + height - 8;
    if (rect.top < top || rect.bottom > bottom) {
      const target = Math.max(top, Math.min(rect.top, bottom - rect.height));
      window.scrollBy({ top: rect.top - target, behavior: 'instant' });
    }
  }

  function backToPrompts() {
    if (state.submission) state.submission.follow = false;
    const history = state.fromHistory;
    if (history) {
      const h = state.history;
      h.report = false;
      if (!state.tabLoaded.history && h.items.length) {
        // 保存回执已更新该题时间。先按新时间摆好旧列表，再从服务端核对，
        // 避免返回时先跳到几屏以外，随后表格刷新又把这道题移到顶部。
        h.items.sort((a, b) => String(b.session?.updatedAt).localeCompare(String(a.session?.updatedAt)));
        renderHistory();
      }
      activateTab('history');
    }
    const source = history
      ? Array.from($('historyList').querySelectorAll('.history-row')).find(el => el.dataset.promptId === String(state.selectedPromptId))
      : promptButton(state.selectedPromptId);
    const target = source || $(history ? 'tab-history' : 'tab-write');
    target.focus({ preventScroll: true });
    const instant = prefersReducedMotion() || (history && !state.tabLoaded.history);
    (source || $('practiceApp')).scrollIntoView({ behavior: instant ? 'instant' : 'smooth', block: source ? 'center' : 'start' });
  }

  function setDraftStatus(message, isError) {
    const el = $('draftStatus');
    if (!el) return;
    const id = state.selectedPromptId;
    const record = state.draft.unsynced.get(draftKey(id));
    if (record && !record.file && !state.draft.pending.has(id) && !grading(id)) {
      message = '无法长期暂存，刷新或关闭前请先复制正文。';
      isError = true;
    }
    $('copyDraftBtn').hidden = !(record && (isError || state.draft.conflict) && record.content);
    const save = $('saveDraftBtn');
    if (!save.disabled) save.textContent = state.draft.failed.has(id) ? '重试保存' : '保存草稿';
    if (el.textContent !== (message || '')) el.textContent = message || '';
    el.classList.toggle('is-error', Boolean(isError));
  }

  async function copyDraft() {
    const editor = $('draftEditor');
    const content = editor.value;
    try {
      await navigator.clipboard.writeText(content);
      toast('正文已复制');
    } catch {
      if (editor.value !== content || accountPaused()) return;
      editor.focus();
      editor.select();
      toast('已选中正文，请使用系统复制');
    }
  }

  async function retryDraftOnline() {
    const id = state.selectedPromptId;
    if (!id || !state.draft.failed.has(id) || accountPaused() || state.draft.pending.has(id)) return;
    const generation = state.generation;
    if (!await verifyAccount(true) || generation !== state.generation || id !== state.editorPromptId ||
        !state.draft.failed.has(id) || !state.draft.dirty || state.draft.conflict || accountPaused()) return;
    // 服务端在写事务中核对 ifVersion。网络恢复只补存草稿，不重复送评。
    saveDraft(false);
  }

  function describeDraftConflict() {
    setDraftStatus('账号稿有更新，已暂停同步。你可以继续写本机稿。');
  }

  function setDraftConflict(conflict) {
    state.draft.conflict = conflict;
    $('compareDraftBtn').hidden = !conflict;
    $('saveDraftBtn').hidden = conflict;
    $('submitBtn').hidden = conflict;
    if (!conflict) {
      if ($('draftCompare').open) $('draftCompare').close();
      return;
    }
    clearTimeout(state.draft.timer);
    state.draft.timer = null;
    hideSubmitMessage();
    describeDraftConflict();
  }

  function receiveDraftConflict(promptId, snapshot) {
    updateHomeSession(promptId, snapshot.session);
    updateWhoami();
    refreshPromptLists();
    invalidateHistory();
    if (state.selectedPromptId !== promptId || state.editorPromptId !== promptId || !state.detail) {
      // 原题的本机稿仍带着旧版本。重新点开时再和最新账号稿比较，不打断其他题的输入。
      toast('另一题的账号稿有更新，请回到原题核对。');
      return;
    }
    state.detail = snapshot;
    state.reportAttemptNo = null;
    state.draft.lastSaved = snapshot.session?.draftContent ?? '';
    state.draft.dirty = $('draftEditor').value !== state.draft.lastSaved;
    if (state.draft.dirty) {
      setDraftConflict(true);
    } else {
      // 上次保存或送评的响应丢失，但正文已一致。只更新记录，不再次送评。
      state.draft.version = snapshot.session?.draftVersion || 'none';
      clearLocalDraft(promptId);
      setDraftStatus('正文与账号稿一致，已刷新记录。');
    }
    state.dailyAiUsage = snapshot.dailyAiUsage || state.dailyAiUsage;
    updateInkBalance(snapshot.inkBalance);
    renderQuota();
    updateCounter();
    updateWorkbenchMeta();
    renderReport();
  }

  // 未手动滚动的预览在转屏后仍对准差异。已翻动的一侧按自己的阅读进度恢复。
  const previewPositions = new WeakMap();
  function alignDraftPreview(box, opened = false) {
    const mark = box.querySelector('mark');
    if (!mark || !box.clientHeight) return;
    const previous = opened ? null : previewPositions.get(box);
    const width = box.clientWidth;
    const height = box.clientHeight;
    if (previous?.width === width && previous.height === height) return;
    const progress = previous?.progress;
    if (progress != null) {
      box.scrollTop = progress * (box.scrollHeight - height);
    } else {
      const style = getComputedStyle(box);
      const line = parseFloat(style.lineHeight);
      const padding = parseFloat(style.paddingTop);
      const top = mark.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      const first = Math.floor((top - height / 3) / line);
      box.scrollTop = first > 0 ? first * line + padding : 0;
    }
    previewPositions.set(box, { width, height, progress, top: box.scrollTop });
  }

  function compareDrafts() {
    if (!state.draft.conflict || !state.detail) return;
    const device = Array.from($('draftEditor').value);
    const account = Array.from(state.draft.lastSaved);
    // 去掉共同的首尾，长文打开时直接定位到第一处不同，原文可原样选择与复制。
    const limit = Math.min(device.length, account.length);
    let prefix = 0;
    let suffix = 0;
    while (prefix < limit && device[prefix] === account[prefix]) prefix++;
    while (suffix < limit - prefix && device[device.length - 1 - suffix] === account[account.length - 1 - suffix]) suffix++;
    function preview(side, chars) {
      const text = chars.join('');
      $(side + 'DraftCount').textContent = countEffective(text) + ' 字';
      const box = clear($(side + 'DraftText'));
      if (!chars.length) return;
      const end = chars.length - suffix;
      box.append(chars.slice(0, prefix).join(''), node('mark', { text: chars.slice(prefix, end).join('') }), chars.slice(end).join(''));
    }
    preview('device', device);
    preview('account', account);
    $('chooseDeviceDraft').textContent = device.length ? '用本机稿更新账号' : '清空账号稿';
    $('chooseAccountDraft').textContent = account.length ? '用账号稿替换本机稿' : '清空本机稿';
    const dialog = $('draftCompare');
    dialog.showModal();
    dialog.scrollTop = 0;
    for (const box of dialog.querySelectorAll('.version-text')) alignDraftPreview(box, true);
  }

  function chooseDraft(useDevice) {
    if (!state.draft.conflict || !state.detail || accountPaused()) return;
    const editor = $('draftEditor');
    state.draft.version = state.detail.session?.draftVersion || 'none';
    setDraftConflict(false);
    if (!useDevice) editor.value = state.draft.lastSaved;
    state.draft.dirty = editor.value !== state.draft.lastSaved;
    if (state.draft.dirty) {
      saveDraft(true);
    } else {
      clearLocalDraft(state.selectedPromptId);
      setDraftStatus('已使用账号稿');
    }
    updateCounter();
    updateWorkbenchMeta();
    renderReport();
    editor.focus({ preventScroll: true });
  }

  function hideSubmitMessage() {
    const box = $('submitMessage');
    if (!box) return;
    box.classList.add('hidden');
    box.textContent = '';
  }

  function showSubmitMessage(message, isError) {
    const box = $('submitMessage');
    if (!box) return;
    box.textContent = String(message || '');
    box.classList.toggle('is-error', isError !== false);
    box.classList.remove('hidden');
  }

  function flushDraftQuietly() {
    clearTimeout(state.draft.timer);
    state.draft.timer = null;
    if (state.draft.dirty && !grading() && state.detail && state.selectedPromptId) {
      saveDraft(false);
    }
  }

  async function openPrompt(promptId, preloaded, fromHistory = state.activeTab === 'history') {
    if (!promptId) return;
    state.pendingWeakness = null;
    if (state.activeTab !== 'write') activateTab('write', { onlyPrompt: fromHistory });
    state.fromHistory = fromHistory;
    $('promptBackBtn').textContent = fromHistory ? '← 返回档案' : '← 返回选题';
    const requestId = ++state.promptRequest;
    if (state.detail && state.detail.prompt && state.detail.prompt.id === promptId && state.selectedPromptId === promptId) {
      scrollToWorkbench();
      return;
    }
    if (state.selectedPromptId) flushDraftQuietly();
    setDraftConflict(false);
    state.selectedPromptId = promptId;
    showRecoveries();
    state.reportAttemptNo = null;
    hideSubmitMessage();
    const workbench = $('workbench');
    workbench.classList.remove('hidden');
    $('workbenchPrompt').removeAttribute('aria-busy');
    if (preloaded && preloaded.prompt) {
      state.detail = { prompt: preloaded.prompt, session: preloaded.session || null, attempts: Array.isArray(preloaded.attempts) ? preloaded.attempts : [] };
      state.editorPromptId = '';
      refreshPromptLists();
      renderWorkbench();
      scrollToWorkbench();
      return;
    }
    state.detail = null;
    state.editorPromptId = '';
    $('editorBlock').hidden = true;
    $('promptSource').textContent = '';
    const holder = clear($('workbenchPrompt'));
    holder.setAttribute('aria-busy', 'true');
    holder.append(node('div', { class: 'empty-state', role: 'status', text: '正在加载题目与批改记录…' }));
    $('reportBlock').classList.add('hidden');
    refreshPromptLists();
    // 只在用户选题时定位。网络慢、切分区或已返回列表时，回包不再改变焦点与滚动位置。
    scrollToWorkbench();
    try {
      const previousBalance = state.inkBalance;
      const previousUsage = state.dailyAiUsage;
      const pending = grading(promptId) ? state.submission : state.draft.pending.get(promptId);
      const read = () => api('/practice/prompts/' + encodeURIComponent(promptId), { readGroup: 'prompt' });
      let data = await read();
      if (requestId !== state.promptRequest || state.selectedPromptId !== promptId) return;
      // 切回题目时，保存或批改回执可能先于旧详情到达，需核对最新版本。
      if (pending && pending !== state.submission && pending !== state.draft.pending.get(promptId)) {
        data = await read();
        if (requestId !== state.promptRequest || state.selectedPromptId !== promptId) return;
      }
      holder.removeAttribute('aria-busy');
      state.detail = data;
      if (state.inkBalance === previousBalance) updateInkBalance(data.inkBalance);
      if (state.dailyAiUsage === previousUsage && data.dailyAiUsage) state.dailyAiUsage = data.dailyAiUsage;
      // 在另一页批改后重开题目，题卡、精选进度与报告要使用同一份记录。
      if (updateHomeSession(promptId, data.session)) {
        refreshPromptLists();
        updateWhoami();
        invalidateHistory();
      }
      renderQuota();
      renderWorkbench();
    } catch (error) {
      if (requestId !== state.promptRequest) return;
      holder.removeAttribute('aria-busy');
      if (error && error.accountMismatch) { handleAccountMismatch(); return; }
      const box = clear($('workbenchPrompt'));
      box.append(node('div', { class: 'notice-box is-error', role: 'alert' },
        node('p', { text: '题目加载失败：' + userErrorMessage(error) }),
        node('button', { type: 'button', class: 'soft', text: '重试', onclick: () => openPrompt(promptId, null, fromHistory) })
      ));
      $('reportBlock').classList.add('hidden');
    }
  }

  function renderPromptSheet() {
    const holder = clear($('workbenchPrompt'));
    const detail = state.detail;
    if (!holder || !detail || !detail.prompt) return;
    const prompt = detail.prompt;
    const source = prompt.source === 'daily' ? '每日精选 · 第 ' + (prompt.slot || 1) + ' 题' : '自选专属题';
    const sourceLabel = clear($('promptSource'));
    sourceLabel.append(node('span', { text: source }));
    if (prompt.dateKey) sourceLabel.append(node('time', { text: prompt.dateKey }));
    const diff = difficultyMeta(prompt.difficulty);
    const mult = Number(prompt.inkMultiplier ?? diff.inkMultiplier) || 1;
    holder.append(node('div', { class: 'prompt-sheet' },
      node('div', { class: 'prompt-sheet-head' },
        node('h2', { id: 'workbenchTitle', text: prompt.title || '练笔题目' }),
        node('div', { class: 'tag-row' },
          node('span', { class: 'tag', text: prompt.genreLabel || prompt.genre || '' }),
          node('span', { class: 'tag', text: prompt.skillLabel || prompt.skill || '' }),
          node('span', { class: 'tag', text: prompt.difficultyLabel || prompt.difficulty || '' })
        )
      ),
      node('div', { class: 'passage-box' },
        node('blockquote', { class: 'passage-text', text: prompt.passage || '' })
      ),
      prompt.focusTip ? node('div', { class: 'focus-tip' },
        node('strong', { text: '本题训练要点' }),
        node('p', { text: prompt.focusTip })
      ) : null,
      prompt.source === 'custom' && prompt.inspiration ? node('p', { class: 'muted inspiration-note', text: '你的灵感来自“' + prompt.inspiration + '”' }) : null,
      node('p', { class: 'ink-rule' },
        node('strong', { text: (prompt.difficultyLabel || diff.label || '入门') + ' ×' + mult }),
        ' · 满分可得 ' + maxInkFor(prompt) + ' 墨滴。60 分起按得分结算，修订稿只补差额。'
      )
    ));
  }

  function updateCounter() {
    const editor = $('draftEditor');
    if (!editor) return;
    const content = editor.value;
    const action = grading() ? '查看稿件' : content ? '继续写作' : '开始续写';
    if ($('jumpToDraft').textContent !== action) $('jumpToDraft').textContent = action;
    const effective = countEffective(content);
    const minChars = Number(state.constraints.minChars) || 100;
    const maxChars = Number(state.constraints.maxChars) || 1500;
    const counter = $('charCounter');
    const hint = $('charHint');
    if (!counter || !hint) return;
    let stateKey = 'ok';
    let hintText = state.draft.conflict ? '有效字数已达标，请先核对两份草稿' : '有效字数已达标，可保存草稿或提交批改';
    if (content.length > editor.maxLength) {
      stateKey = 'over';
      hintText = '总长度不能超过 ' + editor.maxLength + ' 个字符';
    } else if (effective < minChars) {
      stateKey = 'under';
      hintText = '再写 ' + (minChars - effective) + ' 个有效字可提交批改';
    } else if (effective > maxChars) {
      stateKey = 'over';
      hintText = '超出 ' + (effective - maxChars) + ' 个有效字，请精简后再提交';
    }
    const changed = counter.dataset.state !== stateKey;
    counter.dataset.state = stateKey;
    counter.textContent = '有效字数 ' + effective + ' / ' + minChars + '–' + maxChars + ' 字';
    hint.textContent = hintText;
    if (changed) updateSubmitButton();
  }

  function updateSubmitButton() {
    const button = $('submitBtn');
    if (!button) return;
    const session = state.detail && state.detail.session;
    const attemptsCount = Number(session && session.attemptCount) || 0;
    const maxAttempts = Number(state.constraints.maxAttempts) || 3;
    if (state.submission) {
      button.disabled = true;
      button.textContent = grading() ? 'AI 正在批改，请稍候…' : '上一题批改中';
      return;
    }
    if (state.draft.pending.has(state.selectedPromptId)) {
      button.disabled = true;
      button.textContent = '正在保存草稿…';
      return;
    }
    if (attemptsCount >= maxAttempts) {
      button.disabled = true;
      button.textContent = '已用完 ' + maxAttempts + ' 次提交机会';
      return;
    }
    button.disabled = $('charCounter').dataset.state !== 'ok';
    button.textContent = attemptsCount === 0 ? '提交给 AI 批改' : '提交修订稿复评（第 ' + (attemptsCount + 1) + '/' + maxAttempts + ' 稿）';
  }

  function updateWorkbenchMeta() {
    if (!state.detail || !state.detail.prompt) return;
    const session = state.detail.session;
    const attemptsCount = Number(session && session.attemptCount) || 0;
    const maxAttempts = Number(state.constraints.maxAttempts) || 3;
    const hint = $('attemptHint');
    if (hint) {
      if (attemptsCount === 0) hint.textContent = '初稿 · 可修订复评 ' + (maxAttempts - 1) + ' 次';
      else if (attemptsCount < maxAttempts) hint.textContent = '当前第 ' + (attemptsCount + 1) + ' / ' + maxAttempts + ' 稿 · 剩余 ' + (maxAttempts - attemptsCount) + ' 次修订机会';
      else hint.textContent = '已用完 ' + maxAttempts + ' 次提交机会 · 仍可转入流浪小说开篇';
    }
    updateSubmitButton();
  }

  function renderWorkbench() {
    const detail = state.detail;
    const workbench = $('workbench');
    if (!detail || !detail.prompt) { workbench.classList.add('hidden'); return; }
    workbench.classList.remove('hidden');
    $('editorBlock').hidden = false;
    renderPromptSheet();
    const promptId = detail.prompt.id;
    if (state.editorPromptId !== promptId) {
      state.editorPromptId = promptId;
      const editor = $('draftEditor');
      const serverDraft = String((detail.session && detail.session.draftContent) || '');
      const local = readLocalDraft(promptId, true);
      const pending = state.draft.pending.get(promptId);
      const version = detail.session?.draftVersion || 'none';
      state.draft.version = pending?.version ?? version;
      let content = serverDraft;
      let restoredLocal = false;
      editor.readOnly = grading(promptId);
      if (editor.readOnly) {
        content = state.submission.content;
      } else if (pending) {
        content = pending.next ?? pending.content;
      } else if (local && local.content !== serverDraft) {
        content = local.content;
        restoredLocal = true;
        // 旧缓存没有版本，只有账号端还没有这道题的记录时才可以直接同步。
        state.draft.version = local.baseVersion ?? (detail.session ? 'legacy' : 'none');
      } else if (local && local.content === serverDraft) {
        clearLocalDraft(promptId);
      }
      editor.value = content;
      state.draft.lastSaved = serverDraft;
      state.draft.dirty = content !== serverDraft;
      setButtonBusy($('saveDraftBtn'), !!pending || editor.readOnly, pending ? '保存中…' : '保存草稿');
      clearTimeout(state.draft.timer);
      state.draft.timer = null;
      if (editor.readOnly) {
        setDraftStatus('AI 正在批改，稿件已保留。可以先写其他题。');
      } else if (pending) {
        setDraftStatus('正在保存草稿…');
      } else if (restoredLocal && (local.review || state.draft.version !== version)) {
        setDraftConflict(true);
        if (local.review) setDraftStatus('发现未同步的本机稿，请先核对再保存。');
      } else if (restoredLocal) {
        writeLocalDraft(promptId, content);
        setDraftStatus('已恢复本机暂存草稿，正在同步到云端…');
        scheduleAutosave();
      } else {
        setDraftStatus(serverDraft ? '已载入最近保存的草稿' : '');
      }
    }
    updateCounter();
    updateWorkbenchMeta();
    renderReport();
  }

  function scheduleAutosave() {
    clearTimeout(state.draft.timer);
    state.draft.timer = setTimeout(() => {
      state.draft.timer = null;
      if (accountPaused()) {
        state.draft.paused = true;
        return;
      }
      saveDraft(false);
    }, 1400);
  }

  function onEditorInput() {
    if (!state.detail || !state.selectedPromptId) return;
    const content = $('draftEditor').value;
    const pending = state.draft.pending.get(state.selectedPromptId);
    state.draft.dirty = content !== state.draft.lastSaved;
    if (state.draft.conflict && !state.draft.dirty) {
      state.draft.version = state.detail.session?.draftVersion || 'none';
      setDraftConflict(false);
      renderReport();
    }
    if (pending) pending.next = content;
    if (pending || state.draft.dirty || state.draft.conflict) writeLocalDraft(state.selectedPromptId, content);
    else clearLocalDraft(state.selectedPromptId);
    updateCounter();
    if (grading()) return;
    if (state.draft.conflict) {
      describeDraftConflict();
      return;
    }
    if (pending) {
      setDraftStatus('正在保存，最新修改会接着同步…');
      return;
    }
    clearTimeout(state.draft.timer);
    setDraftStatus(state.draft.dirty ? '等待自动保存到账号…' : '内容与云端草稿一致');
    if (state.draft.dirty) scheduleAutosave();
  }

  function saveDraft(manual) {
    const promptId = state.selectedPromptId;
    const editor = $('draftEditor');
    if (!promptId || !state.detail || state.draft.conflict || grading(promptId) || !editor) return;
    const content = editor.value;
    if (content.length > 4000) {
      if (manual) setDraftStatus('草稿总长度不能超过 4000 个字符', true);
      return;
    }
    clearTimeout(state.draft.timer);
    state.draft.timer = null;
    const pending = state.draft.pending.get(promptId);
    if (pending) {
      pending.next = content;
      return;
    }
    writeLocalDraft(promptId, content);
    persistDraft(promptId, content, manual, state.draft.version);
  }

  // 每题至多一笔云端写入。等待时只合并最新正文，切题不会复用另一道题的按钮、队列或回执。
  async function persistDraft(promptId, content, manual, version) {
    const job = { content, version };
    const pending = state.draft.pending;
    pending.set(promptId, job);
    state.draft.failed.delete(promptId);
    const active = () => state.detail && state.editorPromptId === promptId && state.selectedPromptId === promptId;
    if (active()) {
      setButtonBusy($('saveDraftBtn'), true, '保存中…');
      setDraftStatus('正在保存草稿…');
      updateSubmitButton();
    }
    try {
      const data = await api('/practice/prompts/' + encodeURIComponent(promptId) + '/draft', {
        method: 'PUT', body: { content, ifVersion: version },
      });
      if (pending.get(promptId) !== job) return;
      const session = data.session;
      job.version = session.draftVersion;
      updateHomeSession(promptId, session);
      invalidateHistory();
      // 同题重新打开时 GET 可能早于 PUT，保留暂存到题面核对完成。
      if (readLocalDraft(promptId)?.content === content && (active() || state.selectedPromptId !== promptId)) {
        clearLocalDraft(promptId);
      }
      if (active()) {
        state.detail.session = session;
        state.draft.version = job.version;
        state.draft.lastSaved = content;
        state.draft.dirty = $('draftEditor').value !== content;
        if (!state.draft.dirty) setDraftStatus(content ? '草稿已保存 · ' + formatTime(session.updatedAt) : '草稿已清空');
      }
      refreshPromptLists();
    } catch (error) {
      if (pending.get(promptId) !== job) return;
      if (error && error.accountMismatch) {
        delete job.next;
        handleAccountMismatch();
        return;
      }
      if (error?.data?.code === 'PRACTICE_DRAFT_CHANGED') {
        delete job.next;
        receiveDraftConflict(promptId, error.data);
        return;
      }
      // 发起请求前已保存原文，此时不能把请求的旧正文写回本机。
      state.draft.failed.add(promptId);
      if (active()) {
        state.draft.dirty = true;
        const copy = readLocalDraft(promptId);
        setDraftStatus(copy?.file ? '云端未确认，已暂存在此浏览器。联网后可重试。'
          : '云端未确认，关闭前请先复制正文。', true);
      }
    } finally {
      if (pending.get(promptId) === job) {
        pending.delete(promptId);
        if (job.next !== undefined && job.next !== content) {
          writeLocalDraft(promptId, job.next, job.version);
          persistDraft(promptId, job.next, false, job.version);
        } else if (active()) {
          setButtonBusy($('saveDraftBtn'), false, state.draft.failed.has(promptId) ? '重试保存' : '保存草稿');
          updateWorkbenchMeta();
        } else if (state.draft.failed.has(promptId)) {
          showRecoveries();
        }
      }
    }
  }

  async function submitAttempt() {
    if (state.submission || state.draft.conflict || state.draft.pending.has(state.selectedPromptId) || !state.detail || !state.detail.prompt) return;
    const promptId = state.detail.prompt.id;
    if (state.selectedPromptId !== promptId) return;
    const editor = $('draftEditor');
    const content = editor.value;
    const effective = countEffective(content);
    const minChars = Number(state.constraints.minChars) || 100;
    const maxChars = Number(state.constraints.maxChars) || 1500;
    const maxAttempts = Number(state.constraints.maxAttempts) || 3;
    if (content.length > 4000) {
      showSubmitMessage('提交内容总长度不能超过 4000 个字符，请精简后再试。', true);
      return;
    }
    if (effective < minChars || effective > maxChars) {
      showSubmitMessage('练笔有效字数需在 ' + minChars + ' 到 ' + maxChars + ' 字之间（当前 ' + effective + ' 个有效字），请调整后再提交。', true);
      return;
    }
    const attemptsCount = Number(state.detail.session && state.detail.session.attemptCount) || 0;
    if (attemptsCount >= maxAttempts) {
      showSubmitMessage('本题已用完 ' + maxAttempts + ' 次提交机会。', true);
      return;
    }
    const job = { promptId, content, follow: true, request: state.promptRequest };
    state.submission = job;
    const current = () => state.detail && state.selectedPromptId === promptId && state.editorPromptId === promptId;
    clearTimeout(state.draft.timer);
    state.draft.timer = null;
    writeLocalDraft(promptId, content);
    hideSubmitMessage();
    updateSubmitButton();
    setButtonBusy($('saveDraftBtn'), true, '保存草稿');
    editor.readOnly = true;
    updateCounter();
    if ($('reviseBtn')) $('reviseBtn').disabled = true;
    setDraftStatus('AI 正在批改，稿件已保留。可以先写其他题。');
    refreshPromptLists();
    try {
      const data = await api('/practice/prompts/' + encodeURIComponent(promptId) + '/submit', {
        method: 'POST', body: { content, ifVersion: state.draft.version },
      });
      if (state.submission !== job) return;
      const attempt = data.attempt;
      updateInkBalance(data.inkBalance);
      if (data.practiceOverview) state.overviewPractice = data.practiceOverview;
      state.dailyAiUsage = data.dailyAiUsage || state.dailyAiUsage;
      renderQuota();
      updateHomeSession(promptId, data.session);
      if (readLocalDraft(promptId)?.content === content) clearLocalDraft(promptId);
      if (current()) {
        state.detail.session = data.session || state.detail.session;
        const attempts = (state.detail.attempts || []).filter((item) => item.attemptNo !== attempt.attemptNo);
        attempts.push(attempt);
        attempts.sort((a, b) => a.attemptNo - b.attemptNo);
        state.detail.attempts = attempts;
        state.reportAttemptNo = attempt.attemptNo;
        const saved = data.session?.draftContent ?? content;
        state.draft.version = data.session.draftVersion;
        if (editor.value === content && saved !== content) editor.value = saved;
        state.draft.lastSaved = saved;
        state.draft.dirty = editor.value !== saved;
        if (state.draft.dirty) writeLocalDraft(promptId, editor.value);
        setDraftStatus(saved === content ? '批改完成 · 已保存为第 ' + attempt.attemptNo + ' 稿'
          : '批改完成，编辑区保留了另一处保存的新草稿。');
        renderPromptSheet();
        updateWorkbenchMeta();
        renderReport();
        const report = $('reportBlock');
        const submit = $('submitBtn').getBoundingClientRect();
        if (job.follow && state.promptRequest === job.request && !document.hidden && !accountPaused() && state.activeTab === 'write' &&
            submit.bottom > $('tabBar').getBoundingClientRect().bottom && submit.top < window.innerHeight &&
            report && !report.classList.contains('hidden')) {
          report.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        }
      }
      updateWhoami();
      if (Number(data.deltaInk) > 0) {
        toast('批改完成：' + attempt.score + ' 分 · ' + attempt.grade + ' 级，获得 +' + data.deltaInk + ' 墨滴');
      } else if (Number(attempt.score) < 60) {
        toast('批改完成：' + attempt.score + ' 分 · ' + attempt.grade + ' 级，60 分及格可得墨滴');
      } else {
        toast('批改完成：' + attempt.score + ' 分 · ' + attempt.grade + ' 级');
      }
    } catch (error) {
      if (state.submission !== job) return;
      if (error && error.accountMismatch) { handleAccountMismatch(); return; }
      if (error?.data?.code === 'PRACTICE_DRAFT_CHANGED') {
        receiveDraftConflict(promptId, error.data);
        return;
      }
      const saved = error?.data?.savedSession;
      if (saved?.promptId === promptId) {
        updateHomeSession(promptId, saved);
        if (readLocalDraft(promptId)?.content === content) clearLocalDraft(promptId);
        if (current()) {
          state.detail.session = saved;
          state.draft.version = saved.draftVersion;
          state.draft.lastSaved = saved.draftContent;
        }
      }
      if (!current()) {
        toast('上一题批改未完成，请回到原题查看草稿。', true);
        return;
      }
      const status = error && error.status;
      if (status === 503) showSubmitMessage('AI 批改服务暂时繁忙，请稍后重试。', true);
      else if (status === 429) showSubmitMessage(userErrorMessage(error) || '今日 AI 批改次数已达上限，请明天再来。', true);
      else if (status === 409) showSubmitMessage(userErrorMessage(error) || '正在批改中，请稍候。', true);
      else if (status === 400) showSubmitMessage(userErrorMessage(error) || '提交内容不符合要求，请检查字数与长度后重试。', true);
      else showSubmitMessage(userErrorMessage(error) || '提交未成功，请核对保存状态后再试。', true);
      state.draft.dirty = editor.value !== state.draft.lastSaved;
      if (!saved && state.draft.dirty) state.draft.failed.add(promptId);
      setDraftStatus(saved ? '正文已存到账号，稍后可重试批改。' : '账号未确认保存，请核对后再试。', !saved);
    } finally {
      if (state.submission === job) {
        state.submission = null;
        if (current()) {
          editor.readOnly = false;
          setButtonBusy($('saveDraftBtn'), false, state.draft.failed.has(promptId) ? '重试保存' : '保存草稿');
          if ($('reviseBtn')) $('reviseBtn').disabled = state.draft.conflict;
          if (state.draft.failed.has(promptId)) setDraftStatus('账号未确认保存，请核对后再试。', true);
          updateCounter();
        } else if (readLocalDraft(promptId)) showRecoveries();
        updateSubmitButton();
        refreshPromptLists();
        invalidateHistory();
      }
    }
  }

  function renderInkLine(attemptNo, score, earnedInk, totalInk) {
    if (attemptNo <= 1) {
      if (earnedInk > 0) return node('span', { class: 'ink-award', text: '本次获得 +' + earnedInk + ' 墨滴' });
      if (score < 60) return node('span', { class: 'ink-award is-warn', text: '未及格 · 60 分及格可得墨滴' });
      return node('span', { class: 'ink-award', text: '本次获得 +' + earnedInk + ' 墨滴' });
    }
    if (earnedInk > 0) return node('span', { class: 'ink-award', text: '修订提分 +' + earnedInk + ' 补差墨滴' });
    if (score < 60) return node('span', { class: 'ink-award is-warn', text: '未及格 · 60 分及格可得墨滴' });
    return node('span', { class: 'ink-award is-warn', text: '本次成绩未超过此前最高分，暂无补差墨滴（本题累计已获 ' + totalInk + ' 墨滴）' });
  }

  function toTextList(value, fields) {
    if (!Array.isArray(value)) return [];
    const out = [];
    for (const item of value) {
      if (typeof item === 'string') {
        if (item.trim()) out.push(item.trim());
        continue;
      }
      if (item && typeof item === 'object') {
        for (const field of fields) {
          const text = String(item[field] || '').trim();
          if (text) { out.push(text); break; }
        }
      }
    }
    return out;
  }

  function renderReportBody(bodyEl, attempt) {
    const session = state.detail && state.detail.session;
    const grade = String(attempt.grade || '').toUpperCase();
    const score = Number(attempt.score) || 0;
    const dimensions = attempt.dimensions || {};
    const earnedInk = Number(attempt.earnedInk) || 0;
    const attemptNo = Number(attempt.attemptNo) || 1;
    const totalInk = Number(session && session.totalInkAwarded) || 0;

    bodyEl.append(node('div', { class: 'score-card' },
      node('div', { class: 'score-main' },
        node('span', { class: 'score-value', text: String(score) }),
        node('span', { class: 'score-total', text: '/ 100' })
      ),
      node('span', { class: 'grade-badge grade-' + grade, text: grade || '—', 'aria-label': '评级 ' + (grade || '无') }),
      node('div', { class: 'score-ink' },
        renderInkLine(attemptNo, score, earnedInk, totalInk),
        node('span', { class: 'score-meta', text: '第 ' + attemptNo + ' 稿 · ' + (Number(attempt.effectiveChars) || 0) + ' 有效字 · ' + (formatTime(attempt.createdAt) || '—') + '（北京时间）' })
      )
    ));

    if (attemptNo > 1 && String(attempt.progressNote || '').trim()) {
      bodyEl.append(node('div', { class: 'progress-note' },
        node('h4', { text: '相较上一稿的进步与遗留' }),
        node('p', { text: attempt.progressNote })
      ));
    }

    const dimList = node('div', { class: 'dim-list' });
    for (const dim of DIMENSIONS) {
      const value = clampPercent(dimensions[dim.key]);
      dimList.append(node('div', { class: 'dim-row' },
        node('span', { class: 'dim-label', text: dim.label }),
        node('div', { class: 'dim-track', role: 'progressbar', 'aria-label': dim.label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(value) },
          node('div', { class: 'dim-fill', widthStyle: value + '%' })
        ),
        node('span', { class: 'dim-value', text: String(value) })
      ));
    }
    bodyEl.append(node('section', { class: 'report-section' },
      node('h4', { text: '五维细分评分' }),
      dimList
    ));

    bodyEl.append(node('section', { class: 'report-section' },
      node('h4', { text: '整体点评' }),
      node('p', { text: String(attempt.summary || '').trim() || '本次批改未返回整体点评。' })
    ));

    const highlights = toTextList(attempt.highlights, ['text', 'quote', 'sentence']);
    if (highlights.length) {
      const ul = node('ul', { class: 'simple-list' });
      for (const item of highlights.slice(0, 2)) ul.append(node('li', { text: item }));
      bodyEl.append(node('section', { class: 'report-section' },
        node('h4', { text: '亮点原句' }),
        ul
      ));
    }

    const suggestions = Array.isArray(attempt.suggestions) ? attempt.suggestions : [];
    if (suggestions.length) {
      const ol = node('ol', { class: 'suggestion-list' });
      for (const item of suggestions.slice(0, 4)) {
        const card = node('li', { class: 'suggestion-item' });
        if (item && typeof item === 'object') {
          const quote = String(item.quote || '').trim();
          const issue = String(item.issue || '').trim();
          const advice = String(item.advice || '').trim();
          if (quote) card.append(node('p', { class: 'suggestion-line' }, node('strong', { text: '原文定位：' }), quote));
          if (issue) card.append(node('p', { class: 'suggestion-line' }, node('strong', { text: '问题：' }), issue));
          if (advice) card.append(node('p', { class: 'suggestion-line' }, node('strong', { text: '改法：' }), advice));
          if (!quote && !issue && !advice) card.append(node('p', { class: 'suggestion-line', text: '—' }));
        } else {
          card.append(node('p', { class: 'suggestion-line', text: String(item || '') }));
        }
        ol.append(card);
      }
      bodyEl.append(node('section', { class: 'report-section' },
        node('h4', { text: '具体修改意见' }),
        ol
      ));
    }

    const rewrites = Array.isArray(attempt.rewrites) ? attempt.rewrites : [];
    if (rewrites.length) {
      const list = node('div', { class: 'rewrite-list' });
      for (const item of rewrites.slice(0, 2)) {
        const card = node('div', { class: 'rewrite-item' });
        if (item && typeof item === 'object') {
          const original = String(item.original || '').trim();
          const improved = String(item.improved || '').trim();
          const reason = String(item.reason || '').trim();
          if (original) {
            card.append(node('div', { class: 'rewrite-line' },
              node('strong', { text: '原文' }),
              node('blockquote', { text: original })
            ));
          }
          card.append(node('div', { class: 'rewrite-arrow', 'aria-hidden': 'true', text: '→' }));
          if (improved) {
            card.append(node('div', { class: 'rewrite-line is-improved' },
              node('strong', { text: '示范改写' }),
              node('blockquote', { text: improved })
            ));
          }
          if (reason) card.append(node('p', { class: 'rewrite-reason', text: '为什么这样改：' + reason }));
        } else {
          card.append(node('p', { class: 'rewrite-reason', text: String(item || '') }));
        }
        list.append(card);
      }
      bodyEl.append(node('section', { class: 'report-section' },
        node('h4', { text: '关键句示范改写对比' }),
        list
      ));
    }
  }

  function startRevision() {
    if (!state.detail || grading()) return;
    const attempts = (state.detail.attempts || []).slice().sort((a, b) => a.attemptNo - b.attemptNo);
    const latest = attempts[attempts.length - 1];
    if (!latest) return;
    const editor = $('draftEditor');
    // 已在编辑的正文可能比报告更新。只有空白且没有在途修改时才带入送评稿。
    if (!editor.value && !state.draft.dirty && !state.draft.pending.has(state.selectedPromptId)) {
      editor.value = String(latest.content || '');
      onEditorInput();
    }
    hideSubmitMessage();
    focusDraftEditor();
  }

  function renderReportActions(actionsEl, attempts) {
    const session = state.detail && state.detail.session;
    const attemptsCount = Number(session && session.attemptCount) || 0;
    const maxAttempts = Number(state.constraints.maxAttempts) || 3;
    actionsEl.append(node('span', { class: 'muted', text: '历次稿件：' + attempts.map((item) => '第 ' + item.attemptNo + ' 稿 ' + item.score + ' 分').join(' · ') }));
    if (attemptsCount < maxAttempts) {
      actionsEl.append(node('button', {
        type: 'button',
        class: 'soft',
        id: 'reviseBtn',
        disabled: grading() || state.draft.conflict,
        text: '按意见继续修订',
        onclick: () => startRevision(),
      }));
    }
    actionsEl.append(node('button', {
      type: 'button',
      class: 'ghost',
      id: 'transferBtn',
      disabled: state.draft.conflict,
      text: '一键转入流浪小说新开篇',
      onclick: () => openTransferDialog(),
    }));
    if (session && session.transferredAt) {
      actionsEl.append(node('span', { class: 'muted', text: '已转入流浪小说开篇草稿 · ' + formatTime(session.transferredAt) }));
    }
  }

  function renderReport() {
    const detail = state.detail;
    const block = $('reportBlock');
    const tabs = clear($('reportTabs'));
    const body = clear($('reportBody'));
    const actions = clear($('reportActions'));
    const attempts = (detail && Array.isArray(detail.attempts)) ? detail.attempts.slice().sort((a, b) => a.attemptNo - b.attemptNo) : [];
    if (!attempts.length) {
      block.classList.add('hidden');
      return;
    }
    block.classList.remove('hidden');
    let activeNo = state.reportAttemptNo;
    if (!attempts.some((item) => item.attemptNo === activeNo)) {
      activeNo = attempts[attempts.length - 1].attemptNo;
      state.reportAttemptNo = activeNo;
    }
    for (const attempt of attempts) {
      const selected = attempt.attemptNo === activeNo;
      tabs.append(node('button', {
        type: 'button',
        class: 'report-tab',
        role: 'tab',
        'aria-selected': selected ? 'true' : 'false',
        tabindex: selected ? '0' : '-1',
        text: '第 ' + attempt.attemptNo + ' 稿',
        onclick: () => {
          if (state.reportAttemptNo === attempt.attemptNo) return;
          state.reportAttemptNo = attempt.attemptNo;
          renderReport();
        },
      }));
    }
    const active = attempts.find((item) => item.attemptNo === activeNo) || attempts[attempts.length - 1];
    renderReportBody(body, active);
    renderReportActions(actions, attempts);
  }

  // ---------- 转入流浪小说新开篇 ----------

  function hideTransferStatus() {
    const box = $('transferStatus');
    if (!box) return;
    box.classList.add('hidden');
    box.classList.remove('is-error');
    box.textContent = '';
  }

  function showTransferStatus(message, isError) {
    const box = $('transferStatus');
    if (!box) return;
    box.textContent = String(message || '');
    box.classList.toggle('is-error', isError !== false);
    box.classList.remove('hidden');
  }

  function openTransferDialog() {
    if (!state.detail || !state.detail.prompt) return;
    const prompt = state.detail.prompt;
    state.transfer = { promptId: prompt.id, busy: false, conflict: false };
    $('transferSummary').textContent = '题目：「' + (prompt.title || '练笔题目') + '」 · 正文以最新一稿为准（尚未提交时取当前草稿）';
    $('transferTitleInput').value = String(prompt.title || '').slice(0, 80);
    $('transferIncludePrompt').checked = true;
    $('transferConflict').classList.add('hidden');
    $('transferConflictText').textContent = '';
    $('transferForceBtn').hidden = true;
    $('transferForceBtn').disabled = false;
    $('transferForceBtn').textContent = '确认覆盖并转入';
    $('transferSuccess').classList.add('hidden');
    $('transferSuccessTitle').textContent = '';
    hideTransferStatus();
    const confirmBtn = $('transferConfirmBtn');
    confirmBtn.hidden = false;
    confirmBtn.disabled = false;
    confirmBtn.textContent = '确认转入';
    delete confirmBtn.dataset.idleText;
    const dialog = $('transferDialog');
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    $('transferTitleInput').focus();
  }

  function closeTransferDialog() {
    const dialog = $('transferDialog');
    if (!dialog) return;
    if (dialog.open) dialog.close();
    else dialog.removeAttribute('open');
  }

  async function requestTransfer(force) {
    const transfer = state.transfer;
    if (transfer.busy || transfer.done || (force && !transfer.openingVersion)) return;
    const promptId = transfer.promptId;
    if (!promptId) return;
    const title = $('transferTitleInput').value.trim();
    const includePrompt = $('transferIncludePrompt').checked;
    state.transfer.busy = true;
    hideTransferStatus();
    const confirmBtn = $('transferConfirmBtn');
    const forceBtn = $('transferForceBtn');
    if (force) {
      forceBtn.disabled = true;
      forceBtn.textContent = '正在覆盖转入…';
    } else {
      confirmBtn.disabled = true;
      confirmBtn.textContent = '正在转入…';
    }
    try {
      const data = await api('/practice/prompts/' + encodeURIComponent(promptId) + '/transfer-opening', {
        method: 'POST',
        body: { title, includePrompt, force: Boolean(force), ifOpeningVersion: force ? transfer.openingVersion : undefined },
      });
      if (state.transfer !== transfer) return;
      transfer.busy = false;
      transfer.done = true;
      confirmBtn.disabled = false;
      confirmBtn.hidden = true;
      confirmBtn.textContent = '确认转入';
      forceBtn.disabled = false;
      forceBtn.textContent = '确认覆盖并转入';
      forceBtn.hidden = true;
      $('transferConflict').classList.add('hidden');
      const draftTitle = (data && data.draft && data.draft.title) || title || (state.detail && state.detail.prompt && state.detail.prompt.title) || '新开篇';
      $('transferSuccessTitle').textContent = '《' + draftTitle + '》';
      $('transferSuccess').classList.remove('hidden');
      if ($('transferDialog').open) $('transferGoLink').focus();
      if (state.detail && state.selectedPromptId === promptId && data && data.session) {
        state.detail.session = data.session;
        updateHomeSession(promptId, data.session);
        invalidateHistory();
        updateWorkbenchMeta();
        renderReport();
        refreshPromptLists();
      }
      toast('已转入流浪小说开篇草稿');
    } catch (error) {
      if (state.transfer !== transfer) return;
      transfer.busy = false;
      confirmBtn.disabled = false;
      confirmBtn.textContent = '确认转入';
      forceBtn.disabled = false;
      forceBtn.textContent = '确认覆盖并转入';
      if (error && error.accountMismatch) { handleAccountMismatch(); return; }
      if (error && error.status === 409 && error.data && error.data.conflict) {
        const existing = String(error.data.existingTitle || '').trim() || '未命名草稿';
        transfer.openingVersion = error.data.openingVersion;
        const preview = error.data.existingPreview;
        const label = transfer.openingVersion === 'none' ? '原开篇已移除。' :
          '当前开篇《' + existing + '》' + (preview ? '「' + excerpt(preview, 64) + '」' : '') + '。';
        $('transferConflictText').textContent = label + (transfer.openingVersion
          ? error.message : '无法核对开篇版本，请刷新后重试。');
        $('transferConflict').classList.remove('hidden');
        forceBtn.hidden = !transfer.openingVersion;
        forceBtn.textContent = transfer.openingVersion === 'none' ? '确认转入新开篇' : '确认覆盖并转入';
        confirmBtn.hidden = Boolean(transfer.openingVersion);
        if ($('transferDialog').open) $('transferConflictText').focus();
        hideTransferStatus();
      } else {
        showTransferStatus(userErrorMessage(error) || '转入失败，请稍后重试。', true);
      }
    }
  }

  // ---------- 练笔档案与成长 ----------

  function emptyHistory(scope = '', stats = null) {
    return { items: [], total: 0, hasMore: false, loading: false, scope, stats, report: false, error: '', restart: false };
  }

  const narrowHistory = window.matchMedia('(max-width: 940px)');

  function syncHistoryPanels() {
    const h = state.history;
    const graded = Number(h.stats?.totalAttempts) > 0;
    const separate = graded && narrowHistory.matches;
    $('showGrowth').hidden = $('returnHistory').hidden = !separate;
    $('historyReport').hidden = !graded || (separate && !h.report);
    $('historyRecords').hidden = separate && h.report;
    $('historyFilter').hidden = !h.scope && !h.total;
  }

  function showHistoryPanel(report) {
    state.history.report = report;
    syncHistoryPanels();
    const heading = $(report ? 'growthTitle' : 'historyTitle');
    heading.focus({ preventScroll: true });
    if ($('practiceApp').getBoundingClientRect().top <= 0 || window.innerHeight <= 480) {
      $('practiceApp').scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }

  narrowHistory.addEventListener('change', () => {
    if (state.activeTab !== 'history') return;
    if (narrowHistory.matches) state.history.report = $('historyReport').contains(document.activeElement);
    const action = document.activeElement;
    syncHistoryPanels();
    if (action === $('returnHistory') || action === $('showGrowth')) {
      $(action === $('returnHistory') ? 'growthTitle' : 'historyTitle').focus({ preventScroll: true });
    }
  });

  function invalidateHistory() {
    if (!state.tabLoaded.history && !state.history.loading) return;
    state.tabLoaded.history = false;
    // 旧分页可以保留到刷新成功，但旧请求不能把刚刚完成的批改改回「未批改」。
    if (state.history.loading) state.history = { ...state.history, loading: false };
    if (state.activeTab === 'history') loadHistory(true);
  }

  function syncHistoryFoot() {
    const h = state.history;
    const more = $('loadMoreHistoryBtn');
    $('historyList').setAttribute('aria-busy', String(h.loading));
    $('historyStatus').textContent = h.loading ? (h.items.length ? '正在加载更多…' : '正在读取练笔档案…')
      : h.error || (h.items.length ? `已显示 ${h.items.length} 道${h.hasMore ? '' : '，已到末尾'}` : '');
    if (!h.loading) more.hidden = !h.error && !h.hasMore;
    more.setAttribute('aria-disabled', String(h.loading));
    more.textContent = h.loading ? '加载中…' : h.restart ? '重新读取' : h.error ? '重试加载' : '加载更多';
    $('historyTop').hidden = h.items.length < 6;
    $('historyTop').textContent = h.stale ? '查看更新 ↑' : '回到顶部 ↑';
  }

  async function readHistory(h, reset) {
    // 一次最多读 50 条。编辑深页记录后按原来已经展开的数量补齐，不能丢失后几页。
    const wanted = reset ? Math.max(20, h.items.length) : 20;
    let last = !reset && h.items.at(-1)?.session;
    const items = [];
    let stats, data;
    do {
      const query = new URLSearchParams({ limit: Math.min(50, wanted - items.length), summary: '1', scope: h.scope });
      if (last) {
        query.set('before', last.id);
        query.set('stamp', last.updatedAt);
      }
      data = await api('/practice/history?' + query, { readGroup: 'history' });
      if (h !== state.history) return;
      if (data.stats) stats = data.stats;
      items.push(...data.items);
      last = data.items.at(-1)?.session;
    } while (data.hasMore && last && items.length < wanted);
    return { items, stats, total: Number(data.total) || 0, hasMore: Boolean(data.hasMore) };
  }

  async function loadHistory(reset) {
    const h = state.history;
    if (h.loading || (!reset && !h.hasMore)) return;
    h.loading = true;
    h.error = '';
    syncHistoryFoot();
    try {
      const data = await readHistory(h, reset);
      if (h !== state.history) return;
      const focused = document.activeElement === $('loadMoreHistoryBtn');
      const start = reset ? 0 : h.items.length;
      h.stale = !reset && data.total !== h.total;
      if (reset) h.total = data.total;
      h.hasMore = data.hasMore;
      h.stats = data.stats || h.stats;
      h.items = reset ? data.items : h.items.concat(data.items);
      h.restart = false;
      state.tabLoaded.history = true;
      renderHistory();
      if (focused && state.activeTab === 'history' && !$('historyRecords').hidden) {
        const next = $('historyList').children[start];
        const target = next?.matches('button') ? next : $('historyTitle');
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }
    } catch (error) {
      if (h !== state.history) return;
      if (error && error.accountMismatch) { handleAccountMismatch(); return; }
      h.error = '练笔档案加载失败：' + userErrorMessage(error);
      if (error?.status === 409) h.restart = true;
    } finally {
      h.loading = false;
      if (h === state.history) syncHistoryFoot();
    }
  }

  function renderGrowthStats(stats) {
    const holder = clear($('growthStats'));
    const s = stats || {};
    const cards = [
      { label: '累计练笔题数', value: s.totalSessions !== undefined ? toLocale(s.totalSessions) : '—', suffix: '题' },
      { label: '提交稿次', value: s.totalAttempts !== undefined ? toLocale(s.totalAttempts) : '—', suffix: '稿' },
      { label: '平均分', value: s.totalAttempts ? String(s.avgScore) : '—', suffix: '分' },
      { label: '最高分', value: s.totalAttempts ? String(s.bestScore) : '—', suffix: '分' },
      { label: '练笔累计获墨滴', value: s.totalInkFromPractice !== undefined ? toLocale(s.totalInkFromPractice) : '—', suffix: '墨滴' },
    ];
    for (const item of cards) {
      holder.append(node('div', { class: 'stat-card' },
        node('strong', {}, item.value, item.value === '—' ? null : node('small', { text: item.suffix })),
        node('span', { text: item.label })
      ));
    }
  }

  function renderDimensionChart(stats) {
    const holder = clear($('dimensionChart'));
    const s = stats || {};
    const avg = s.avgDimensions || {};
    const weakest = s.weakestDimension || '';
    const list = node('div', { class: 'dim-list' });
    for (const dim of DIMENSIONS) {
      const rawValue = Number(avg[dim.key]) || 0;
      const value = clampPercent(rawValue);
      const isWeakest = weakest === dim.key;
      list.append(node('div', { class: 'dim-row' + (isWeakest ? ' is-weakest' : '') },
        node('span', { class: 'dim-label', text: dim.label }),
        node('div', { class: 'dim-track', role: 'progressbar', 'aria-label': dim.label + ' 平均分' + (isWeakest ? '，当前薄弱项' : ''), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(value) },
          node('div', { class: 'dim-fill', widthStyle: value + '%' })
        ),
        node('span', { class: 'dim-value', text: String(rawValue) })
      ));
    }
    holder.append(list);
    if (weakest) {
      const weakDim = DIMENSIONS.find((d) => d.key === weakest) || DIMENSIONS[0];
      const weakValue = Number(avg[weakest]) || 0;
      holder.append(node('div', { class: 'weakest-callout' },
        node('span', {}, '当前最需提升：', node('strong', { text: weakDim.label }), '（该项均分 ' + weakValue + '）'),
        node('button', { type: 'button', class: 'soft', id: 'weaknessPracticeBtn', text: '针对该薄弱项出一题', onclick: () => practiceWeakness(weakDim.key) })
      ));
    }
  }

  function renderTrendList(stats) {
    const holder = clear($('trendList'));
    const trend = (stats && Array.isArray(stats.recentTrend)) ? stats.recentTrend : [];
    if (!trend.length) {
      holder.append(node('div', { class: 'empty-state', text: '还没有得分记录，去完成第一道练笔吧。' }));
      return;
    }
    const ul = node('ul', { class: 'trend-list' });
    for (const item of trend.slice(0, 15)) {
      const grade = String(item.grade || '').toUpperCase();
      ul.append(node('li', { class: 'trend-row' },
        node('div', { class: 'trend-main' },
          node('span', { class: 'trend-title', text: item.promptTitle || '练笔题目' }),
          node('span', { class: 'trend-meta', text: '第 ' + (Number(item.attemptNo) || 1) + ' 稿 · ' + (formatTime(item.createdAt) || '—') + '（北京时间）' })
        ),
        node('span', { class: 'trend-score' },
          node('strong', { text: String(Number(item.score) || 0) }),
          node('span', { class: 'grade-badge grade-' + grade, text: grade || '—' })
        )
      ));
    }
    holder.append(ul);
  }

  function writeInvitation(tag, message) {
    return node(tag, { class: 'empty-state write-invitation' }, message,
      node('button', { type: 'button', class: 'soft', text: '去选题', onclick: () => {
        activateTab('write');
        $('tab-write').focus({ preventScroll: true });
      } })
    );
  }

  function renderHistoryList() {
    const holder = clear($('historyList'));
    const h = state.history;
    if (!h.items.length) {
      if (h.loading && !state.tabLoaded.history) return;
      if (h.scope) {
        holder.append(node('div', { class: 'empty-state write-invitation' }, '没有符合这个状态的练笔。',
          node('button', { type: 'button', class: 'soft', text: '查看全部记录', onclick: () => {
            $('historyFilter').value = '';
            $('historyFilter').focus({ preventScroll: true });
            filterHistory();
          } })));
      } else holder.append(writeInvitation('div', '保存第一份草稿后，就能从这里接着写。提交批改后还能查看得分和修改建议。'));
      return;
    }
    for (const item of h.items) {
      const session = item.session;
      const status = grading(item.id) ? 'grading' : item.status || sessionStatus(session);
      const best = session?.bestScore;
      const attempts = Number(session?.attemptCount) || 0;
      const ink = Number(session?.totalInkAwarded) || 0;
      const updated = formatTime(session?.updatedAt || item.createdAt);
      const tags = [item.genreLabel, item.skillLabel, item.difficultyLabel].filter(Boolean);
      const label = status === 'draft' ? '继续写' : status === 'new' ? '开始写' : '查看';
      holder.append(node('button', {
        type: 'button', class: 'history-row', dataset: { promptId: item.id },
        onclick: () => openPrompt(item.id),
      },
        node('span', { class: 'history-row-main' },
          node('span', { class: 'history-row-top' },
            node('span', { class: 'status-badge status-' + status, text: STATUS_LABELS[status] || '待练' }),
            node('span', { class: 'history-row-title', text: item.title || '未命名题目' })
          ),
          node('span', { class: 'history-row-meta', text: tags.join(' · ') }),
          node('span', { class: 'history-row-meta history-date', text: updated, title: '北京时间' })
        ),
        node('span', { class: 'history-result' },
          node('strong', { text: best == null ? '尚未批改' : '最高 ' + best + ' 分' }),
          attempts ? node('span', { text: attempts + ' 稿' + (ink ? ' · ' + ink + ' 墨滴' : '') }) : null
        ),
        node('span', { class: 'history-open', text: label + ' →' })
      ));
    }
  }

  function filterHistory() {
    const scope = $('historyFilter').value;
    if (scope === state.history.scope) return;
    state.history = emptyHistory(scope, state.history.stats);
    state.tabLoaded.history = false;
    clear($('historyList'));
    $('historyMeta').textContent = '';
    $('loadMoreHistoryBtn').hidden = true;
    loadHistory(true);
  }

  function renderHistory() {
    const h = state.history;
    const focused = document.activeElement?.closest('.history-row');
    const previous = focused?.getBoundingClientRect();
    const follow = previous && previous.bottom > 48 && previous.top < window.innerHeight;
    const weakFocus = document.activeElement === $('weaknessPracticeBtn');
    const graded = Number(h.stats?.totalAttempts) > 0;
    $('growthSection').hidden = !graded;
    $('trendSection').hidden = !graded;
    syncHistoryPanels();
    if (graded) {
      renderGrowthStats(h.stats);
      renderDimensionChart(h.stats);
      renderTrendList(h.stats);
      if (weakFocus) $('weaknessPracticeBtn')?.focus({ preventScroll: true });
    }
    renderHistoryList();
    if (focused) {
      const row = Array.from($('historyList').children).find(item => item.dataset.promptId === focused.dataset.promptId);
      const destination = row || $('historyTitle');
      destination.focus({ preventScroll: true });
      if (follow) destination.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
    $('historyMeta').textContent = h.total ? '共 ' + h.total + ' 题' : '';
    syncHistoryFoot();
  }

  function practiceWeakness(dimensionKey) {
    state.pendingWeakness = dimensionKey;
    activateTab('write');
    if (state.home) selectWeakness();
  }

  function selectWeakness() {
    const dimension = DIMENSIONS.find(item => item.key === state.pendingWeakness);
    state.pendingWeakness = null;
    if (!dimension || state.activeTab !== 'write' || accountPaused()) return;
    const skillKey = dimension.skill;
    const skills = (state.catalogs && state.catalogs.skills) || [];
    const skill = skills.find((item) => item.key === skillKey);
    const select = $('customSkill');
    if (!select || !skill) return;
    select.value = skill.key;
    setCustomStatus('已按薄弱项「' + dimension.label + '」预选「' + skill.label + '」，选好题材后即可生成。', false, true);
    const section = $('customSection');
    if (section) section.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    select.focus({ preventScroll: true });
  }

  // ---------- 墨滴权益商城 ----------

  function storeTab() {
    return $('storeMenu').querySelector('[aria-selected="true"]');
  }

  function selectStoreTab(selected) {
    for (const tab of $('storeMenu').querySelectorAll('[role="tab"]')) {
      const active = tab === selected;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      $(tab.getAttribute('aria-controls')).hidden = !active;
    }
    renderStore();
  }

  function bindStoreMenu() {
    const menu = $('storeMenu');
    const tabs = Array.from(menu.querySelectorAll('[role="tab"]'));
    const sidebar = window.matchMedia('(min-width: 980px)');
    const orient = () => menu.setAttribute('aria-orientation', sidebar.matches ? 'vertical' : 'horizontal');
    orient();
    sidebar.addEventListener('change', orient);
    function choose(tab) {
      if (tab !== storeTab()) selectStoreTab(tab);
      const first = $(tab.getAttribute('aria-controls')).querySelector('#boostProject, .perk-actions');
      if (!sidebar.matches && first && first.getBoundingClientRect().bottom > window.innerHeight &&
          menu.getBoundingClientRect().top > 56) {
        menu.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
      } else if (sidebar.matches && $('panel-store').getBoundingClientRect().top < $('tabBar').getBoundingClientRect().bottom) {
        $('practiceApp').scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => choose(tab));
      tab.addEventListener('keydown', (event) => {
        const previous = sidebar.matches ? 'ArrowUp' : 'ArrowLeft';
        const next = sidebar.matches ? 'ArrowDown' : 'ArrowRight';
        let target;
        if (event.key === previous) target = tabs[(index + tabs.length - 1) % tabs.length];
        else if (event.key === next) target = tabs[(index + 1) % tabs.length];
        else if (event.key === 'Home') target = tabs[0];
        else if (event.key === 'End') target = tabs[tabs.length - 1];
        if (!target) return;
        event.preventDefault();
        choose(target);
        target.focus({ preventScroll: true });
      });
    });
    // 顶栏与其他标签页也可以换肤，只刷新正在查看的主题列表。
    new MutationObserver(() => {
      if (state.activeTab !== 'store' || state.store.busy || state.store.loading || $('shop-themes').hidden) return;
      const active = $('themeStore').querySelector('.is-equipped');
      if (active?.dataset.perkKey !== document.documentElement.dataset.appearance) renderStore();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-appearance'] });
  }

  function storeUnavailable() {
    return state.store.busy || state.store.loading || !state.tabLoaded.store;
  }

  function syncStoreControls() {
    const panel = $('panel-store');
    panel.classList.toggle('is-loading', !state.store.data);
    $('storeLoading').hidden = Boolean(state.store.data) || !state.store.loading;
    const busy = storeUnavailable();
    for (const button of panel.querySelectorAll('.perk-actions button:enabled')) {
      if (busy) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
    }
    $('boostProject').disabled = busy;
  }

  async function loadStore() {
    const store = state.store;
    if (store.loading) return;
    store.loading = true;
    const notice = $('storeNotice');
    if (notice.contains(document.activeElement)) storeTab().focus({ preventScroll: true });
    notice.classList.add('hidden');
    notice.replaceChildren();
    syncStoreControls();
    const pid = store.selected?.id;
    try {
      const previousBalance = state.inkBalance;
      const data = await api('/ink/store' + (pid ? '?projectId=' + encodeURIComponent(pid) : ''), { readGroup: 'store' });
      if (store !== state.store) return;
      store.loading = false;
      if (state.inkBalance !== previousBalance) return loadStore();
      store.data = data;
      // 更新选中的那一本。作品被移除时绝不切换到列表首项。
      if (pid) store.selected = data.project?.id === pid ? { ...store.selected, ...data.project } : null;
      updateInkBalance(data.account?.balance, { fromStore: true });
      if (typeof SITE.setUnlockedThemes === 'function') SITE.setUnlockedThemes(data.unlockedKeys || []);
      state.tabLoaded.store = true;
      renderStore();
    } catch (error) {
      if (store !== state.store) return;
      store.loading = false;
      if (error && error.accountMismatch) { handleAccountMismatch(); return; }
      if ($('boostPicker').open) $('boostPicker').close();
      const hadData = Boolean(store.data);
      const retryFocus = $('panel-store').querySelector('.store-pane:focus-within');
      // 扣款或切换账号后，不能再拿旧余额和旧按钮发起下一次操作。
      store.data = null;
      state.tabLoaded.store = false;
      clear($('inkAccountCard'));
      syncStoreControls();
      notice.append(node('p', { text: (hadData ? '商城信息未更新，重试后可继续操作。' : '权益商城加载失败：') + userErrorMessage(error) }));
      notice.append(node('button', { type: 'button', class: 'soft', text: '重试', onclick: () => loadStore() }));
      notice.classList.remove('hidden');
      if (retryFocus && state.activeTab === 'store') notice.querySelector('button').focus();
    }
  }

  function renderStore() {
    const data = state.store.data;
    if (!data) return;
    const selected = storeTab();
    const pane = $(selected.getAttribute('aria-controls'));
    const focused = document.activeElement;
    const card = pane.contains(focused) && focused.closest('.perk-card');
    const slotLink = $('titleSlotPreview').contains(focused);
    renderAccountCard(data);
    const render = { themes: renderThemeStore, titles: renderTitleStore, cards: renderNamecardStore, boost: renderBoostStore };
    render[selected.dataset.shop](data);
    syncStoreControls();
    if (state.activeTab !== 'store' || focused.isConnected || $('confirmDialog').open) return;
    // 只替换仍停留在原商品上的焦点，切换分类或离开商城后不抢回。
    if (card) {
      const replacement = Array.from(pane.querySelectorAll('.perk-card')).find((item) =>
        (item.dataset.perkKey || item.dataset.tierKey) === (card.dataset.perkKey || card.dataset.tierKey));
      if (replacement) {
        replacement.tabIndex = -1;
        (replacement.querySelector('button:enabled') || replacement).focus({ preventScroll: true });
      }
    } else if (slotLink) {
      $('titleSlotPreview').querySelector('a')?.focus({ preventScroll: true });
    }
  }

  function renderAccountCard(data) {
    const holder = clear($('inkAccountCard'));
    const account = data.account || {};
    const cards = [['当前余额', state.inkBalance], ['累计获得', account.totalEarned], ['累计消耗', account.totalSpent]];
    for (const [label, value] of cards) {
      holder.append(node('div', {}, node('span', { text: label }), node('strong', { text: toLocale(value) })));
    }
  }

  function purchaseButton(item, project) {
    const boost = project !== undefined;
    const unavailable = boost && !project?.canBoost;
    const lack = Number(item.costInk) - state.inkBalance;
    const label = unavailable && project ? '暂不可置顶' : lack > 0 ? '还差 ' + toLocale(lack) + ' 墨滴' : boost ? '助力置顶' : '解锁';
    return node('button', {
      type: 'button', text: label, disabled: unavailable || lack > 0,
      dataset: { action: boost ? 'boost' : 'unlock', key: item.key },
      'aria-label': label + ' · ' + item.title + ' · ' + item.costInk + ' 墨滴',
      onclick: () => boost ? confirmBoost(project, item) : confirmUnlock(item),
    });
  }

  function renderThemeStore(data) {
    const holder = clear($('themeStore'));
    const unlocked = new Set(Array.isArray(data.unlockedKeys) ? data.unlockedKeys : []);
    const current = typeof SITE.getAppearance === 'function'
      ? SITE.getAppearance()
      : ((data.preferences && data.preferences.activeTheme) || 'night');
    const meta = SITE.THEME_META || {};
    const builtins = BUILTIN_THEMES.map((item) => Object.assign({}, item, {
      title: (meta[item.key] && meta[item.key].name) || item.title,
      mode: (meta[item.key] && meta[item.key].mode) || item.mode,
    }));
    const catalogThemes = Array.isArray(data.catalog && data.catalog.themes) ? data.catalog.themes : [];
    const limited = catalogThemes.map((item) => Object.assign({}, item, {
      mode: item.mode || (meta[item.key] && meta[item.key].mode) || '',
      title: item.title || (meta[item.key] && meta[item.key].name) || item.key,
    }));
    for (const theme of builtins.concat(limited)) {
      const isBuiltin = Boolean(theme.builtin);
      const owned = isBuiltin || unlocked.has(theme.key);
      const active = current === theme.key;
      const swatch = node('div', { class: 'theme-swatch', 'aria-hidden': 'true' });
      const palette = THEME_SWATCHES[theme.key] || THEME_SWATCHES.night;
      for (const color of palette) {
        const cell = node('span');
        cell.style.backgroundColor = color;
        swatch.append(cell);
      }
      const actions = node('div', { class: 'perk-actions' },
        node('span', { class: 'perk-hint', text: theme.mode === 'light' ? '浅色' : '深色' }));
      if (active) {
        actions.append(node('button', { type: 'button', text: '使用中', 'aria-label': theme.title + '使用中', disabled: true }));
      } else if (owned) {
        actions.append(node('button', {
          type: 'button', class: 'soft', dataset: { action: 'apply-theme', key: theme.key },
          text: '立即应用', 'aria-label': '立即应用' + theme.title,
          onclick: () => applyTheme(theme.key, theme.title),
        }));
      } else actions.append(purchaseButton(theme));
      holder.append(node('article', { class: 'perk-card' + (active ? ' is-equipped' : ''), dataset: { perkKey: theme.key } },
        swatch,
        node('div', { class: 'perk-head' },
          node('h3', { class: 'perk-title', text: theme.title }),
          node('span', { class: 'perk-cost' + (owned ? ' is-free' : ''), text: isBuiltin ? '内置免费' : owned ? '已解锁' : theme.costInk + ' 墨滴' })
        ),
        node('p', { class: 'perk-desc', text: theme.description || ((theme.mode === 'light' ? '浅色' : '深色') + '主题皮肤') }),
        actions
      ));
    }
  }

  function applyTheme(key, title) {
    if (storeUnavailable()) return;
    if (typeof SITE.setAppearance === 'function') SITE.setAppearance(key, { sync: true });
    else document.documentElement.dataset.appearance = key;
    if (state.store.data) {
      state.store.data.preferences = Object.assign({}, state.store.data.preferences || {}, { activeTheme: key });
      renderStore();
    }
    toast('已切换到「' + (title || key) + '」');
  }

  async function confirmUnlock(perk) {
    if (storeUnavailable()) return;
    const balance = Number(state.inkBalance) || 0;
    const cost = Number(perk.costInk) || 0;
    if (balance < cost) {
      toast('墨滴余额不足：解锁「' + perk.title + '」需要 ' + cost + ' 墨滴，当前余额 ' + balance + ' 墨滴', true);
      return;
    }
    const ok = await openConfirm({
      title: '解锁确认',
      text: '确认消耗 ' + cost + ' 墨滴解锁「' + perk.title + '」？当前余额 ' + balance + ' 墨滴，解锁后剩余 ' + (balance - cost) + ' 墨滴。',
      confirmText: '确认解锁（' + cost + ' 墨滴）',
    });
    if (!ok) return;
    await unlockPerk(perk);
  }

  async function writeStore(path, body, onSuccess) {
    if (storeUnavailable()) return;
    const store = state.store;
    store.busy = true;
    syncStoreControls();
    let refresh = false;
    try {
      const data = await api(path, { method: 'POST', body });
      if (store !== state.store) return;
      onSuccess(data);
      if (data.inkBalance !== undefined) {
        updateInkBalance(data.inkBalance);
        refresh = true;
      }
    } catch (error) {
      if (store !== state.store) return;
      if (error && error.accountMismatch) { handleAccountMismatch(); return; }
      if (error?.status === 409 && error.data?.cooldownUntil) {
        toast((error.message || '该作品处于冷却期') + '（冷却至 ' + formatTime(error.data.cooldownUntil) + '，北京时间）', true);
      } else {
        toast(userErrorMessage(error) || '操作失败，请稍后重试', true);
      }
      refresh = [400, 404, 409].includes(error?.status);
    } finally {
      if (store === state.store) store.busy = false;
    }
    if (store !== state.store) return;
    if (refresh || !state.tabLoaded.store) {
      state.tabLoaded.store = false;
      await loadStore();
    } else renderStore();
  }

  function unlockPerk(perk) {
    return writeStore('/ink/perks/unlock', { perkKey: perk.key }, data => {
      if (Array.isArray(data.unlockedKeys)) state.store.data.unlockedKeys = data.unlockedKeys;
      if (typeof SITE.setUnlockedThemes === 'function') SITE.setUnlockedThemes(data.unlockedKeys || []);
      toast('已解锁「' + perk.title + '」，消耗 ' + perk.costInk + ' 墨滴');
    });
  }

  function equipPerk(type, key, title) {
    return writeStore('/ink/perks/equip', { type, key: key || '' }, data => {
      state.store.data.preferences = data.preferences || state.store.data.preferences;
      toast(key ? '已佩戴「' + title + '」' : '已卸下「' + title + '」');
    });
  }

  function accessoryActions(type, item, owned, equipped, hint) {
    const actions = node('div', { class: 'perk-actions' });
    if (equipped) actions.append(node('span', { class: 'perk-state', text: '佩戴中' }));
    else if (hint) actions.append(node('span', { class: 'perk-hint', text: hint }));
    const label = equipped ? '卸下' : '佩戴';
    actions.append(owned || equipped ? node('button', {
      type: 'button', class: equipped ? 'ghost' : 'soft', text: label, 'aria-label': label + item.title,
      onclick: () => equipPerk(type, equipped ? '' : item.key, item.title),
    }) : purchaseButton(item));
    return actions;
  }

  function renderTitleStore(data) {
    const prefs = data.preferences || {};
    const unlocked = new Set(Array.isArray(data.unlockedKeys) ? data.unlockedKeys : []);
    const titles = Array.isArray(data.catalog && data.catalog.titles) ? data.catalog.titles : [];
    const equippedKey = String(prefs.equippedPracticeTitleKey || '');
    const equippedTitle = titles.find((item) => item.key === equippedKey) || null;

    const slotHolder = clear($('titleSlotPreview'));
    slotHolder.append(node('span', {}, '当前称号', equippedTitle
      ? node('span', { class: 'title-badge tier-' + (equippedTitle.tier || 'bronze'), text: equippedTitle.title })
      : node('span', { class: 'title-badge is-muted', text: '未佩戴' })),
      node('a', { href: 'wf.html', text: '前往流浪小说 →', title: '在个人资料里管理字数和连更勋章' }));

    const holder = clear($('titleStore'));
    if (!titles.length) {
      holder.append(node('div', { class: 'empty-state', text: '暂无限定称号可购买。' }));
      return;
    }
    for (const title of titles) {
      const owned = unlocked.has(title.key);
      const equipped = equippedKey === title.key;
      const tierLabel = TIER_LABELS[title.tier] || '限定';
      holder.append(node('article', { class: 'perk-card' + (equipped ? ' is-equipped' : ''), dataset: { perkKey: title.key } },
        node('div', { class: 'perk-head' },
          node('h3', { class: 'perk-title' }, node('span', { class: 'title-badge tier-' + (title.tier || 'bronze'), text: title.title })),
          node('span', { class: 'perk-cost' + (owned ? ' is-free' : ''), text: owned ? '已解锁' : title.costInk + ' 墨滴' })
        ),
        accessoryActions('title', title, owned, equipped, tierLabel)
      ));
    }
  }

  function renderNamecardStore(data) {
    const prefs = data.preferences || {};
    const unlocked = new Set(Array.isArray(data.unlockedKeys) ? data.unlockedKeys : []);
    const cards = Array.isArray(data.catalog && data.catalog.namecards) ? data.catalog.namecards : [];
    const equippedKey = String(prefs.equippedNamecardKey || '');
    const titles = Array.isArray(data.catalog && data.catalog.titles) ? data.catalog.titles : [];
    const equippedTitle = titles.find((item) => item.key === String(prefs.equippedPracticeTitleKey || '')) || null;
    const username = (state.user && state.user.username) || '作者';
    const holder = clear($('namecardStore'));
    if (!cards.length) {
      holder.append(node('div', { class: 'empty-state', text: '暂无名片装扮可购买。' }));
      return;
    }
    for (const card of cards) {
      const owned = unlocked.has(card.key);
      const equipped = equippedKey === card.key;
      const style = card.style || 'vermilion';
      const mini = node('div', { class: 'namecard-mini style-' + style },
        node('span', { class: 'namecard-avatar', 'aria-hidden': 'true', text: String(username).slice(0, 1) }),
        node('div', { class: 'namecard-info' },
          node('span', { class: 'namecard-name', text: username }),
          node('span', { class: 'namecard-badges' },
            equippedTitle
              ? node('span', { class: 'title-badge tier-' + (equippedTitle.tier || 'bronze'), text: equippedTitle.title })
              : node('span', { class: 'title-badge is-muted', text: '未佩戴称号' }),
            node('span', { class: 'title-badge is-muted', text: card.title || '作者名片' })
          )
        )
      );
      holder.append(node('article', { class: 'perk-card' + (equipped ? ' is-equipped' : ''), dataset: { perkKey: card.key } },
        mini,
        node('div', { class: 'perk-head' },
          node('h3', { class: 'perk-title', text: card.title }),
          node('span', { class: 'perk-cost' + (owned ? ' is-free' : ''), text: owned ? '已解锁' : card.costInk + ' 墨滴' })
        ),
        accessoryActions('namecard', card, owned, equipped, '')
      ));
    }
  }

  // 每次换范围、改检索词或关闭都使旧列表失效，迟到的响应不能替换当前选择。
  let boostList = null;
  function clearBoostPicker() {
    clearTimeout(boostList?.timer);
    boostList = null;
    SITE.cancelRead?.('boost-picker');
    $('boostQuery').value = '';
    clear($('boostChoices'));
    $('boostFeedback').textContent = '';
    $('boostMore').hidden = true;
    $('boostResults').removeAttribute('aria-busy');
  }

  function searchBoostProjects(scope, delay = 0) {
    clearTimeout(boostList?.timer);
    SITE.cancelRead?.('boost-picker');
    const list = boostList = {
      scope, query: $('boostQuery').value.trim(), store: state.store,
      page: 1, seen: new Set(), loading: false, timer: null,
    };
    for (const button of $('boostScope').children) {
      button.setAttribute('aria-pressed', String(button.dataset.scope === scope));
    }
    $('boostMore').hidden = true;
    $('boostResults').scrollTop = 0;
    clear($('boostChoices'));
    $('boostResults').setAttribute('aria-busy', 'true');
    $('boostFeedback').textContent = '正在查找连载作品…';
    list.timer = setTimeout(() => loadBoostPage(list), delay);
  }

  function boostChoice(project, list) {
    const selected = project.id === state.store.selected?.id;
    const label = project.activeBoost ? '置顶中' : project.boostCooldownUntil ? '冷却中' : '可置顶';
    return node('li', {}, node('button', {
      type: 'button', class: 'boost-choice', dataset: { projectId: project.id },
      'aria-pressed': String(selected),
      onclick: () => {
        if (list !== boostList || list.store !== state.store || storeUnavailable()) return;
        state.store.selected = { ...project, canBoost: !project.activeBoost && !project.boostCooldownUntil };
        $('boostPicker').close();
        renderBoostStore(state.store.data);
        $('boostProject').focus({ preventScroll: true });
      },
    },
    node('span', { class: 'boost-book' },
      node('strong', { text: project.name || '未命名作品' }),
      node('span', { text: '发起人 ' + project.creatorName + ' · ' + formatTime(project.updatedAt).slice(0, 10) })),
    node('span', { class: 'boost-state', text: selected ? '已选 · ' + label : label })));
  }

  async function loadBoostPage(list) {
    if (!list || list !== boostList || list.loading) return;
    clearTimeout(list.timer);
    list.timer = null;
    list.loading = true;
    const current = () => list === boostList && list.store === state.store && $('boostPicker').open;
    const more = $('boostMore');
    const results = $('boostResults');
    const feedback = $('boostFeedback');
    const choices = $('boostChoices');
    more.setAttribute('aria-disabled', 'true');
    results.setAttribute('aria-busy', 'true');
    if (!more.hidden) more.textContent = '正在读取…';
    const params = new URLSearchParams({ summary: '1', serial: '1', scope: list.scope, q: list.query,
      limit: '20', page: String(list.page) });
    try {
      const data = await api('/projects?' + params, { readGroup: 'boost-picker' });
      if (!current()) return;
      const originalTop = results.scrollTop;
      const advance = document.activeElement === more;
      let first = null;
      for (const project of data.projects) {
        if (project.status !== 'in_progress' || list.seen.has(project.id)) continue;
        list.seen.add(project.id);
        const row = boostChoice(project, list);
        choices.append(row);
        if (!first) first = row.firstElementChild;
      }
      list.page++;
      more.hidden = !data.hasMore;
      more.textContent = '加载更多';
      if (list.seen.size) {
        feedback.textContent = '已显示 ' + list.seen.size + ' 部连载' + (data.hasMore ? '，还有更多' : '');
      } else {
        feedback.textContent = list.query ? '没有匹配的连载，试试其他书名或发起人' :
          list.scope === 'mine' ? '暂时没有你发起或续写的连载' : '暂时没有连载中的作品';
      }
      results.scrollTop = originalTop;
      if (advance && first) {
        first.focus({ preventScroll: true });
        first.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      } else if (advance && more.hidden) $('boostQuery').focus({ preventScroll: true });
    } catch (error) {
      if (!current()) return;
      if (error?.accountMismatch) { $('boostPicker').close(); handleAccountMismatch(); return; }
      feedback.textContent = '读取作品失败，请重试';
      more.hidden = false;
      more.textContent = '重试';
    } finally {
      list.loading = false;
      if (current()) {
        more.removeAttribute('aria-disabled');
        results.removeAttribute('aria-busy');
      }
    }
  }

  function bindBoostPicker() {
    const dialog = $('boostPicker');
    const input = $('boostQuery');
    function fit() {
      if (!dialog.open || !window.visualViewport) return;
      const view = window.visualViewport;
      dialog.classList.toggle('is-short', view.height < 310);
      dialog.style.setProperty('--picker-height', view.height + 'px');
      dialog.style.setProperty('--picker-top', view.offsetTop + 'px');
    }
    $('boostProject').addEventListener('click', () => {
      if (storeUnavailable() || dialog.open) return;
      clearBoostPicker();
      dialog.showModal();
      fit();
      searchBoostProjects('all');
      if (window.matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
    });
    window.visualViewport?.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('scroll', fit);
    $('boostPickerClose').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      clearBoostPicker();
      if (state.activeTab === 'store' && !$('shop-boost').hidden && document.activeElement === document.body) {
        $('boostProject').focus({ preventScroll: true });
      }
    });
    $('boostMore').addEventListener('click', () => loadBoostPage(boostList));
    for (const button of $('boostScope').children) button.addEventListener('click', () => {
      if (boostList && button.dataset.scope !== boostList.scope) searchBoostProjects(button.dataset.scope);
    });
    input.addEventListener('input', event => {
      if (!event.isComposing && boostList) searchBoostProjects(boostList.scope, 220);
    });
    input.addEventListener('compositionend', () => {
      if (boostList) searchBoostProjects(boostList.scope, 220);
    });
    dialog.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        dialog.close();
        return;
      }
      if (event.target === input && event.key === 'Enter') {
        event.preventDefault();
        if (boostList?.timer) loadBoostPage(boostList);
        if (window.matchMedia('(pointer: coarse)').matches) input.blur();
        return;
      }
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      if (event.target !== input && !event.target.matches('.boost-choice, #boostMore')) return;
      const controls = [input, ...dialog.querySelectorAll('.boost-choice, #boostMore:not([hidden])')];
      const target = controls[controls.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1)];
      if (target) {
        event.preventDefault();
        target.focus();
      }
    });
  }

  function renderBoostStore(data) {
    const project = state.store.selected;
    const selected = clear($('boostSelected'));
    selected.append(node('strong', { text: project ? project.name : '选择连载作品' }),
      node('span', { text: project ? '发起人 ' + project.creatorName + ' · 点击更换' : '按书名或发起人搜索，也可查看我的作品' }));
    const status = $('boostStatus');
    status.hidden = !project;
    status.className = 'boost-status';
    clear(status);
    if (project && project.status !== 'in_progress') {
      status.textContent = '《' + project.name + '》已非连载中状态，仅连载中的作品支持限时置顶。';
    } else if (project?.activeBoost) {
      const boost = project.activeBoost;
      const tier = ((data.catalog && data.catalog.boosts) || []).find((item) => item.key === boost.tierKey);
      status.classList.add('is-active');
      status.textContent = '《' + project.name + '》正在限时置顶中 · 至 ' + (formatTime(boost.expiresAt) || '—') + '（北京时间）到期 · ' + (tier ? tier.title : boost.tierKey) + ' · 由 ' + (boost.boosterName || '书友') + ' 助力。置顶期间暂不可叠加续期。';
    } else if (project?.boostCooldownUntil) {
      status.classList.add('is-cooldown');
      status.textContent = '《' + project.name + '》处于置顶冷却期 · 冷却至 ' + (formatTime(project.boostCooldownUntil) || '—') + '（北京时间）后才能再次置顶。';
    } else if (project?.canBoost) {
      status.classList.add('is-ready');
      status.textContent = '可置顶 · 选择档位后，还需确认才会扣除墨滴。';
    } else if (project) {
      status.classList.add('muted');
      status.textContent = '《' + project.name + '》当前暂不可置顶。';
    }

    const tiersHolder = clear($('boostTiers'));
    const tiers = Array.isArray(data.catalog && data.catalog.boosts) ? data.catalog.boosts : [];
    if (!tiers.length) {
      tiersHolder.append(node('div', { class: 'empty-state', text: '暂无置顶档位可购买。' }));
      return;
    }
    for (const tier of tiers) {
      tiersHolder.append(node('article', { class: 'perk-card', dataset: { tierKey: tier.key } },
        node('div', { class: 'perk-head' },
          node('h3', { class: 'perk-title', text: tier.title }),
          node('span', { class: 'perk-cost', text: tier.costInk + ' 墨滴' })
        ),
        node('div', { class: 'perk-actions' }, purchaseButton(tier, project))
      ));
    }
  }

  async function confirmBoost(project, tier) {
    if (storeUnavailable() || !project || !project.canBoost) return;
    const balance = Number(state.inkBalance) || 0;
    const cost = Number(tier.costInk) || 0;
    if (balance < cost) {
      toast('墨滴余额不足：使用「' + tier.title + '」需要 ' + cost + ' 墨滴，当前余额 ' + balance + ' 墨滴', true);
      return;
    }
    const ok = await openConfirm({
      title: '置顶确认',
      text: '确认为《' + project.name + '》（发起人 ' + project.creatorName + '）使用「' + tier.title + '」？将消耗 ' + cost + ' 墨滴，当前余额 ' + balance + ' 墨滴，置顶后作品将获得 ' + tier.hours + ' 小时限时曝光。',
      confirmText: '确认助力（' + cost + ' 墨滴）',
    });
    if (!ok) return;
    await writeStore('/projects/' + encodeURIComponent(project.id) + '/boost', { tierKey: tier.key }, () => {
      toast('已为作品使用「' + tier.title + '」');
    });
  }

  // ---------- 墨滴流水 ----------

  function syncLedgerFilter() {
    for (const button of $('ledgerFilter').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.ledgerDirection === state.ledger.direction));
    }
  }

  function filterLedger(event) {
    const button = event.target.closest('button[data-ledger-direction]');
    if (!button) return;
    button.focus({ preventScroll: true });
    const direction = button.dataset.ledgerDirection;
    if (direction === state.ledger.direction) return;
    // 切换收支范围意味着更换分页边界。迟到的旧回执不得替换新列表或余额。
    state.ledger = emptyLedger(direction);
    state.tabLoaded.ledger = false;
    syncLedgerFilter();
    loadLedger(true);
  }

  async function loadLedger(reset) {
    const l = state.ledger;
    if (l.loading) return;
    if (!reset && !l.hasMore) return;
    l.loading = true;
    const moreBtn = $('ledgerMoreBtn');
    const latest = $('ledgerLatestBtn');
    const refresh = reset && state.tabLoaded.ledger;
    const list = $('ledgerList');
    list.setAttribute('aria-busy', 'true');
    for (const button of [latest, moreBtn]) button.setAttribute('aria-disabled', 'true');
    if (reset && !refresh) {
      latest.hidden = true;
      l.items = [];
      clear(list);
      document.querySelector('.ledger-columns').hidden = true;
      $('ledgerMeta').textContent = '';
      moreBtn.hidden = true;
    }
    $('ledgerStatus').textContent = reset ? '正在读取墨滴流水…' : '正在加载更多…';
    const params = new URLSearchParams({ limit: '20', direction: l.direction });
    if (!reset && l.before) params.set('before', l.before);
    else params.set('offset', reset ? 0 : l.items.length);
    try {
      const data = await api('/ink/ledger?' + params, { readGroup: 'ledger' });
      if (l !== state.ledger) return;
      if (!Array.isArray(data.items)) throw new Error('未收到流水数据');
      l.before = data.nextBefore || null;
      l.total = Number(data.total) || 0;
      l.hasMore = Boolean(data.hasMore);
      l.items = reset ? data.items : l.items.concat(data.items);
      l.newEntries = Boolean(!reset && data.latestId && data.latestId !== l.items[0]?.id);
      const returnToStart = refresh && document.activeElement === latest;
      latest.hidden = !l.newEntries;
      updateInkBalance(data.inkBalance, { fromLedger: true });
      state.tabLoaded.ledger = true;
      $('ledgerStatus').textContent = l.newEntries ? '有新流水，更新后将回到首笔。' : '';
      moreBtn.textContent = '加载更多';
      latest.textContent = '查看新流水';
      const paging = document.activeElement === moreBtn && state.activeTab === 'ledger';
      const first = renderLedger(data.items, reset);
      if (returnToStart && state.activeTab === 'ledger') {
        $('ledgerTitle').focus({ preventScroll: true });
        $('practiceApp').scrollIntoView({ block: 'start', behavior: 'instant' });
      } else if (paging && first) {
        first.focus({ preventScroll: true });
        first.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }
    } catch (error) {
      if (l !== state.ledger) return;
      if (error && error.accountMismatch) { handleAccountMismatch(); return; }
      $('ledgerStatus').textContent = '墨滴流水加载失败：' + userErrorMessage(error);
      if (error.status === 409 || refresh) {
        latest.hidden = false;
        latest.textContent = '重新查看最新流水';
        if (document.activeElement === moreBtn) latest.focus({ preventScroll: true });
        moreBtn.hidden = !l.hasMore || error.status === 409;
        return;
      }
      moreBtn.hidden = false;
      moreBtn.textContent = '重试加载';
    } finally {
      if (l === state.ledger) {
        l.loading = false;
        list.removeAttribute('aria-busy');
        for (const button of [latest, moreBtn]) button.removeAttribute('aria-disabled');
      }
    }
  }

  function ledgerRow(item) {
    const delta = Number(item.delta) || 0;
    const kindLabel = LEDGER_KIND_LABELS[item.kind] || item.kind || '墨滴变动';
    const stamp = formatTime(item.createdAt);
    return node('li', { class: 'ledger-row', 'data-ledger-id': item.id, tabindex: '-1' },
      node('span', { class: 'ledger-kind', text: kindLabel }),
      node('span', { class: 'ledger-note', text: item.note || kindLabel }),
      node('time', { class: 'ledger-time', text: stamp || '—',
        datetime: stamp ? stamp.replace(' ', 'T') + '+08:00' : null }),
      node('span', { class: 'ledger-delta' + (delta > 0 ? ' is-plus' : delta < 0 ? ' is-minus' : ''),
        text: (delta > 0 ? '+' : '') + toLocale(delta) }),
      node('span', { class: 'ledger-balance' },
        node('span', { class: 'balance-label', text: '余额 ' }), toLocale(item.balanceAfter))
    );
  }

  function renderLedger(page, reset) {
    const holder = $('ledgerList');
    const l = state.ledger;
    $('ledgerMeta').textContent = '共 ' + toLocale(l.total) + ' 笔';
    $('ledgerMoreBtn').hidden = !l.hasMore;
    document.querySelector('.ledger-columns').hidden = !l.items.length;
    if (reset) clear(holder);
    if (!l.items.length) {
      if (l.direction === 'all') {
        holder.append(writeInvitation('li', '还没有墨滴收支记录。练笔达到 60 分就能获得墨滴，兑换权益的支出也会记在这里。'));
      } else {
        holder.append(node('li', { class: 'empty-state', text: l.direction === 'income' ? '暂无收入记录' : '暂无支出记录' }));
      }
      return;
    }
    const rows = page.map(ledgerRow);
    holder.append(...rows);
    return rows[0];
  }

  // ---------- 确认弹窗 ----------

  let confirmResolver = null;
  function openConfirm(options) {
    const dialog = $('confirmDialog');
    const opts = options || {};
    $('confirmTitle').textContent = opts.title || '请确认';
    $('confirmText').textContent = opts.text || '';
    const okBtn = $('confirmOkBtn');
    okBtn.textContent = opts.confirmText || '确认';
    okBtn.className = opts.danger ? 'danger' : '';
    if (confirmResolver) {
      const previous = confirmResolver;
      confirmResolver = null;
      previous(false);
    }
    return new Promise((resolve) => {
      confirmResolver = resolve;
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
      okBtn.focus();
    });
  }

  function settleConfirm(value) {
    const dialog = $('confirmDialog');
    const resolver = confirmResolver;
    confirmResolver = null;
    if (dialog.open) dialog.close();
    else dialog.removeAttribute('open');
    if (resolver) resolver(Boolean(value));
  }

  // ---------- 初始化与事件绑定 ----------

  function init() {
    window.WF_ACCOUNT?.bindLogout(
      () => api('/auth/logout', { method: 'POST' }),
      error => toast(userErrorMessage(error), true),
      () => {
        if (!state.submission && !state.draft.pending.size && !state.draft.dirty && !state.draft.failed.size) return true;
        return window.confirm('仍有练笔内容未确认保存，退出前建议复制正文。确定退出登录吗？');
      }
    );
    bindStoreMenu();
    $('promptBackBtn').addEventListener('click', backToPrompts);
    $('jumpToDraft').addEventListener('click', focusDraftEditor);
    $('reviewPrompt').addEventListener('click', scrollToWorkbench);
    window.addEventListener('resize', fitDraftViewport);
    window.visualViewport?.addEventListener('resize', fitDraftViewport);
    $('draftEditor').addEventListener('blur', () => $('editorBlock').style.removeProperty('--draft-viewport'));
    for (const key of TABS) {
      const button = $('tab-' + key);
      if (button) button.addEventListener('click', () => activateTab(key));
    }
    $('tabBar').addEventListener('keydown', (event) => {
      const currentIndex = TABS.indexOf(state.activeTab);
      let nextIndex = -1;
      if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % TABS.length;
      else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = TABS.length - 1;
      if (nextIndex < 0) return;
      event.preventDefault();
      const nextTab = TABS[nextIndex];
      activateTab(nextTab);
      const button = $('tab-' + nextTab);
      if (button) button.focus({ preventScroll: true });
    });
    window.addEventListener('hashchange', () => {
      if (!state.user || $('practiceApp').classList.contains('hidden')) {
        if (!$('authGate').classList.contains('hidden')) showGate(state.me?.emailBindRequired ? 'bind' : 'login');
        return;
      }
      const tab = requestedTab();
      if (tab !== state.activeTab) activateTab(tab, { updateHash: false });
    });

    $('inkPill').addEventListener('click', () => {
      activateTab('store');
      const tabBar = $('tabBar');
      if (tabBar) tabBar.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      const storeTab = $('tab-store');
      if (storeTab) storeTab.focus({ preventScroll: true });
    });

    $('dailyRetryBtn').addEventListener('click', async () => {
      const button = $('dailyRetryBtn');
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = '正在重新加载…';
      $('dailyUnavailable').classList.add('hidden');
      await loadHome();
      button.disabled = false;
      button.textContent = '重新加载今日题目';
    });

    $('customForm').addEventListener('submit', generateCustomPrompt);

    const editor = $('draftEditor');
    editor.addEventListener('input', onEditorInput);
    $('compareDraftBtn').addEventListener('click', compareDrafts);
    const observer = typeof ResizeObserver === 'function' && new ResizeObserver(entries => {
      for (const { target } of entries) alignDraftPreview(target);
    });
    for (const box of $('draftCompare').querySelectorAll('.version-text')) {
      if (observer) observer.observe(box);
      box.addEventListener('scroll', () => {
        const pos = previewPositions.get(box);
        if (!pos || pos.width !== box.clientWidth || pos.height !== box.clientHeight || Math.abs(pos.top - box.scrollTop) < 1) return;
        pos.top = box.scrollTop;
        pos.progress = pos.top / Math.max(1, box.scrollHeight - pos.height);
      });
    }
    $('closeDraftCompare').addEventListener('click', () => $('draftCompare').close());
    $('draftCompare').addEventListener('close', () => {
      if ($('draftCompare').open) return;
      clear($('deviceDraftText'));
      clear($('accountDraftText'));
    });
    $('chooseDeviceDraft').addEventListener('click', () => chooseDraft(true));
    $('chooseAccountDraft').addEventListener('click', () => chooseDraft(false));
    $('saveDraftBtn').addEventListener('click', () => { saveDraft(true); });
    $('copyDraftBtn').addEventListener('click', copyDraft);
    window.addEventListener('online', retryDraftOnline);
    window.addEventListener('beforeunload', event => {
      if (Array.from(state.draft.unsynced.values()).some(record => record && !record.file)) {
        event.preventDefault();
        event.returnValue = true;
      }
    });
    $('submitBtn').addEventListener('click', () => { submitAttempt(); });

    $('reportTabs').addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const attempts = ((state.detail && state.detail.attempts) || []).slice().sort((a, b) => a.attemptNo - b.attemptNo);
      if (!attempts.length) return;
      const currentIndex = Math.max(0, attempts.findIndex((item) => item.attemptNo === state.reportAttemptNo));
      const nextIndex = (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + attempts.length) % attempts.length;
      event.preventDefault();
      state.reportAttemptNo = attempts[nextIndex].attemptNo;
      renderReport();
      const nextTab = $('reportTabs').querySelectorAll('.report-tab')[nextIndex];
      if (nextTab) nextTab.focus();
    });

    $('transferForm').addEventListener('submit', (event) => {
      event.preventDefault();
      requestTransfer(false);
    });
    $('transferForceBtn').addEventListener('click', () => requestTransfer(true));
    $('transferCloseBtn').addEventListener('click', closeTransferDialog);
    $('transferCancelBtn').addEventListener('click', closeTransferDialog);

    $('confirmOkBtn').addEventListener('click', () => settleConfirm(true));
    $('confirmCancelBtn').addEventListener('click', () => settleConfirm(false));
    $('confirmCloseBtn').addEventListener('click', () => settleConfirm(false));
    $('confirmDialog').addEventListener('close', () => {
      if (!confirmResolver) return;
      const resolver = confirmResolver;
      confirmResolver = null;
      resolver(false);
    });

    $('historyFilter').addEventListener('change', filterHistory);
    $('showGrowth').addEventListener('click', () => showHistoryPanel(true));
    $('returnHistory').addEventListener('click', () => showHistoryPanel(false));
    $('historyTop').addEventListener('click', () => {
      showHistoryPanel(false);
      if (state.history.stale) loadHistory(true);
    });
    $('loadMoreHistoryBtn').addEventListener('click', () => {
      const h = state.history;
      if (h.loading) return;
      if (h.restart) showHistoryPanel(false);
      loadHistory(h.restart || !state.tabLoaded.history || !h.items.length);
    });
    $('ledgerFilter').addEventListener('click', filterLedger);
    $('ledgerLatestBtn').addEventListener('click', event => {
      if (state.ledger.loading) return;
      event.currentTarget.focus({ preventScroll: true });
      loadLedger(true);
    });
    $('ledgerMoreBtn').addEventListener('click', () => {
      if (state.ledger.loading) return;
      const reset = state.ledger.items.length === 0;
      $('ledgerMoreBtn').focus({ preventScroll: true });
      $('ledgerMoreBtn').textContent = '加载更多';
      loadLedger(reset);
    });

    bindBoostPicker();

    window.addEventListener('wf-account', (event) => {
      if (!state.me) return;
      const account = String(event.detail || 'guest');
      const current = state.user ? String(state.user.id || 'guest') : 'guest';
      if (account === current) return;
      verifyAccount(false);
    });
    window.addEventListener('wf-account-check', () => { verifyAccount(false); });
    window.addEventListener('wf-session-resumed', () => {
      verifyAccount(true);
      if (!state.draft.paused) return;
      state.draft.paused = false;
      if (state.draft.dirty && !grading() && !state.draft.pending.has(state.selectedPromptId)) scheduleAutosave();
    });
    window.addEventListener('pageshow', (event) => { if (event.persisted) verifyAccount(true); });
  }

  function start() {
    init();
    bootstrap();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
