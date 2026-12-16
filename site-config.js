(() => {
  'use strict';

  if (window.WF_SITE_CONFIG) return;

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  }

  function normalizeBase(value) {
    return String(value || '').trim().replace(/\/+$/, '');
  }

  function getApiBases() {
    const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    const candidates = [
      window.API_BASE_URL,
      window.WF_API_BASE,
      safeStorageGet('API_BASE_URL'),
      safeStorageGet('WF_API_BASE'),
      isLocal ? 'http://127.0.0.1:8788' : 'https://api.wanderingfiction.xyz',
    ];
    return Array.from(new Set(candidates.map(normalizeBase).filter(Boolean)));
  }

  // 在首屏绘制前恢复本机阅读配色。存储不可用时，仍可在本页切换。
  const appearanceKey = 'wf_appearance_v1';
  const root = document.documentElement;
  root.dataset.sessionState = 'pending';
  function setAppearance(value) {
    const paper = value === 'paper';
    root.dataset.appearance = paper ? 'paper' : 'night';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = paper ? '#f5f1e8' : '#101216';
    const toggle = document.getElementById('appearanceToggle');
    if (!toggle) return;
    toggle.title = paper ? '切换到夜间模式' : '切换到日间纸色';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.hidden = false;
  }
  setAppearance(safeStorageGet(appearanceKey));
  window.addEventListener('storage', event => {
    if (event.key === appearanceKey || event.key === null) setAppearance(event.newValue);
  });
  document.addEventListener('DOMContentLoaded', () => {
    if (document.body.dataset.wfPage === 'home') delete root.dataset.sessionState;
    if (!document.getElementById('appearanceToggle')) return;
    setAppearance(root.dataset.appearance);
    document.addEventListener('click', event => {
      if (!event.target.closest('#appearanceToggle, [data-appearance-toggle]')) return;
      setAppearance(root.dataset.appearance === 'paper' ? 'night' : 'paper');
      try { localStorage.setItem(appearanceKey, root.dataset.appearance); } catch { /* 本页生效 */ }
    });
  });

  // Only opt in where a newer view supersedes the previous GET and the caller checks a generation.
  const currentReads = new Map();
  function cancelRead(group) {
    currentReads.get(group)?.abort();
    currentReads.delete(group);
  }

  function readSignal(path, method = 'GET', group) {
    if (method !== 'GET') return undefined;
    const ms = /^\/?auth\/me(?:\?|$)/.test(path) ? 8000 : 15000;
    if (!group && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
    if (group) cancelRead(group);
    const controller = new AbortController();
    if (group) currentReads.set(group, controller);
    const timer = setTimeout(() => controller.abort(), ms);
    controller.signal.addEventListener('abort', () => {
      clearTimeout(timer);
      if (group && currentReads.get(group) === controller) currentReads.delete(group);
    }, { once: true });
    return controller.signal;
  }

  const accountEvent = 'wf_account_change_v1';
  let account = null;
  let access = null;
  const accessFor = me => me.loggedIn ? [me.user.role, Boolean(me.emailBindRequired)].join('/') : 'guest';
  function setAccount(me) {
    const next = me.loggedIn ? me.user.id : 'guest';
    access = accessFor(me);
    if (next === account) return;
    account = next;
    window.dispatchEvent(new CustomEvent('wf-account', { detail: account }));
  }

  // Only a change notification goes to other tabs. Recheck with the server
  // before resuming an editor; never use storage as proof of identity.
  function notifyAccountChange() {
    try { localStorage.setItem(accountEvent, String(Date.now()) + Math.random()); } catch { /* Server guard still applies. */ }
  }
  window.addEventListener('storage', event => {
    if (event.key === accountEvent) window.dispatchEvent(new Event('wf-account-check'));
  });

  async function accountFetch(url, options) {
    if (/\/auth\/me(?:\?|$)/.test(url)) return fetch(url, options);
    const expected = account;
    if (expected && options.method && options.method !== 'GET') {
      options = { ...options, headers: { ...options.headers, 'X-WF-Account': expected } };
    }
    const response = await fetch(url, options);
    // Read responses identify their account without adding a preflight to GETs.
    const actual = response.headers.get('X-WF-Account');
    if (expected && (expected !== account || (actual && actual !== expected))) {
      if (account === expected) window.dispatchEvent(new Event('wf-account-check'));
      throw Object.assign(new Error('登录状态已改变，请确认当前账号'), { accountMismatch: true });
    }
    return response;
  }

  let reconnect = null;
  window.addEventListener('online', () => reconnect?.());

  // 各页通过自己的 API 客户端校验一次会话，消息组件只接收必要的状态。
  function announceSession(me) {
    const { loggedIn, emailBindRequired, unreadCount } = me;
    setAccount(me);
    reconnect = null;
    delete root.dataset.sessionState;
    window.dispatchEvent(new CustomEvent('wf-session', {
      detail: { loggedIn, emailBindRequired, unreadCount },
    }));
  }

  function sessionUnavailable(retry, message = '暂时无法确认登录状态') {
    const status = document.getElementById('whoami');
    root.dataset.sessionState = 'offline';
    const button = document.createElement('button');
    button.className = 'ghost';
    button.type = 'button';
    button.textContent = '重新连接';
    button.onclick = reconnect = () => {
      if (!button.isConnected || button.disabled) return;
      reconnect = null;
      button.disabled = true;
      root.dataset.sessionState = 'pending';
      status.textContent = '正在重新连接…';
      retry();
    };
    status.replaceChildren(message, button);
  }

  window.WF_SITE_CONFIG = Object.freeze({
    accountFetch,
    currentAccount: () => account,
    accessChanged: me => access !== null && access !== accessFor(me),
    setAccount,
    notifyAccountChange,
    readSignal,
    cancelRead,
    sessionUnavailable,
    announceSession,
    safeStorageGet,
    getApiBases,
  });
})();
