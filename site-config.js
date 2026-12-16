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

  // Bound the entire read, including the response body. Never replay writes on reconnection.
  function readSignal(path, method = 'GET') {
    if (method !== 'GET') return undefined;
    const ms = /^\/?auth\/me(?:\?|$)/.test(path) ? 8000 : 15000;
    if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  }

  let reconnect = null;
  window.addEventListener('online', () => reconnect?.());

  // 各页通过自己的 API 客户端校验一次会话，消息组件只接收必要的状态。
  function announceSession({ loggedIn, emailBindRequired, unreadCount }) {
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
    readSignal,
    sessionUnavailable,
    announceSession,
    safeStorageGet,
    getApiBases,
  });
})();
