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

  const preview = ['127.0.0.1', 'localhost'].includes(location.hostname) &&
    Boolean(document.querySelector('meta[name="wf-local"][content="preview"]'));
  if (preview) document.documentElement.dataset.commaPreview = 'local';

  function getApiBases() {
    // The preview must never inherit a stored production endpoint.
    if (preview) return [location.origin];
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

  // 全站 6 套合法外观：2 套内置免费 + 4 套墨滴限定皮肤。
  const THEME_META = Object.freeze({
    night: Object.freeze({ name: '暗夜活字', mode: 'dark', themeColor: '#201f1d', limited: false }),
    paper: Object.freeze({ name: '日间纸色', mode: 'light', themeColor: '#fbf9f3', limited: false }),
    celadon: Object.freeze({ name: '青玉宣纸', mode: 'light', themeColor: '#eef4f0', limited: true }),
    parchment: Object.freeze({ name: '古籍羊皮', mode: 'light', themeColor: '#f3ead8', limited: true }),
    pine: Object.freeze({ name: '松烟墨绿', mode: 'dark', themeColor: '#0e1714', limited: true }),
    indigo: Object.freeze({ name: '靛蓝夜航', mode: 'dark', themeColor: '#0d1320', limited: true }),
  });
  const THEME_KEYS = new Set(Object.keys(THEME_META));
  const LIMITED_SET = new Set(Object.keys(THEME_META).filter((key) => THEME_META[key].limited));

  let unlockedThemes = [];
  let session = null;

  function normalizeTheme(value) {
    const key = String(value || '');
    return THEME_KEYS.has(key) ? key : 'night';
  }

  function themeCycle() {
    return ['night', 'paper'].concat(unlockedThemes);
  }

  function nextTheme(current) {
    const cycle = themeCycle();
    const index = cycle.indexOf(current);
    return cycle[(index + 1) % cycle.length];
  }

  function persistTheme(key) {
    try { localStorage.setItem(appearanceKey, key); } catch { /* 本页生效 */ }
  }

  function applyAppearance(value) {
    const key = normalizeTheme(value);
    root.dataset.appearance = key;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = THEME_META[key].themeColor;
    const label = '当前「' + THEME_META[key].name + '」，点击切换到「' + THEME_META[nextTheme(key)].name + '」';
    for (const toggle of document.querySelectorAll('#appearanceToggle, [data-appearance-toggle]')) {
      toggle.title = label;
      toggle.setAttribute('aria-label', label);
      toggle.hidden = false;
    }
    return key;
  }

  // 静默把主题同步到云端，实现跨设备一致；失败时本机设置仍然生效。
  let themeSyncToken = 0;
  async function syncTheme(key) {
    if (!session || !session.loggedIn || session.emailBindRequired) return;
    const token = ++themeSyncToken;
    for (const base of getApiBases()) {
      try {
        const response = await accountFetch(base + '/wf/api/ink/perks/equip', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'theme', key }),
        });
        if (token !== themeSyncToken) return;
        if (response.ok || response.status === 400 || response.status === 403 || response.status === 404) return;
      } catch (error) {
        if (error && error.accountMismatch) return;
      }
    }
  }

  // options.sync：用户主动切换，写本机缓存并同步云端。
  function setAppearance(value, options) {
    const previous = root.dataset.appearance;
    const next = applyAppearance(value);
    if (options && options.sync) {
      persistTheme(next);
      if (next !== previous) syncTheme(next);
    }
    return next;
  }

  function setUnlockedThemes(list) {
    unlockedThemes = Array.isArray(list)
      ? Array.from(new Set(list.map(String).filter((key) => LIMITED_SET.has(key))))
      : [];
    if (unlockedThemes.length) applyAppearance(root.dataset.appearance);
    return unlockedThemes.slice();
  }

  function adoptSessionTheme(preferences, signedIn) {
    if (!signedIn) {
      setUnlockedThemes([]);
      if (LIMITED_SET.has(root.dataset.appearance)) {
        persistTheme(setAppearance('night'));
      }
      return;
    }
    setUnlockedThemes(preferences && preferences.unlockedThemes);
    const serverTheme = String((preferences && preferences.activeTheme) || '');
    if (THEME_KEYS.has(serverTheme) && (!LIMITED_SET.has(serverTheme) || unlockedThemes.includes(serverTheme))) {
      persistTheme(setAppearance(serverTheme));
      return;
    }
    const current = root.dataset.appearance;
    if (LIMITED_SET.has(current) && !unlockedThemes.includes(current)) {
      persistTheme(setAppearance('night'));
    }
  }

  applyAppearance(safeStorageGet(appearanceKey) || 'paper');
  window.addEventListener('storage', event => {
    if (event.key !== appearanceKey && event.key !== null) return;
    const incoming = normalizeTheme(event.newValue);
    // 访客不能沿用上一个账号留下的限定皮肤。
    if (LIMITED_SET.has(incoming) && session && (!session.loggedIn || session.emailBindRequired)) return;
    setAppearance(incoming);
  });
  document.addEventListener('DOMContentLoaded', () => {
    if (document.body.dataset.wfPage === 'home') delete root.dataset.sessionState;
    applyAppearance(root.dataset.appearance);
    // 练笔、人生用地址片段定位分区，原生跳转到 #main 会覆盖当前分区。
    document.querySelector('.skip-link[href="#main"]')?.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const main = document.getElementById('main');
      if (!main) return;
      const selected = main.querySelector('.module-nav [role="tab"][aria-selected="true"]');
      const tab = selected?.getClientRects().length ? selected : null;
      event.preventDefault();
      if (!tab && !main.hasAttribute('tabindex')) main.tabIndex = -1;
      (tab || main).focus({ preventScroll: true });
      const target = tab ? tab.closest('.module-nav').parentElement : main;
      target.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    document.addEventListener('click', event => {
      if (!event.target.closest('#appearanceToggle, [data-appearance-toggle]')) return;
      setAppearance(nextTheme(root.dataset.appearance), { sync: true });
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
  const accessFor = me => me.loggedIn ? [me.user.role, Boolean(me.emailBindRequired), Boolean(me.ban), Boolean(me.mute)].join('/') : 'guest';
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
    const { loggedIn, emailBindRequired, unreadCount, inkBalance, preferences } = me;
    setAccount(me);
    reconnect = null;
    delete root.dataset.sessionState;
    session = { loggedIn: Boolean(loggedIn), emailBindRequired: Boolean(emailBindRequired) };
    adoptSessionTheme(preferences, session.loggedIn && !session.emailBindRequired);
    showLimit(me);
    window.dispatchEvent(new CustomEvent('wf-session', {
      detail: { loggedIn, emailBindRequired, isAdmin: loggedIn && me.user?.role === 'admin', unreadCount, inkBalance, preferences: preferences || null },
    }));
  }

  function showLimit(me) {
    document.getElementById('accountLimit')?.remove();
    const rule = me.ban || me.mute;
    if (!rule || !me.loggedIn || me.emailBindRequired) return;
    const node = document.createElement('div');
    node.id = 'accountLimit';
    node.role = 'status';
    const until = rule.until ? '至 ' + new Date(rule.until).toLocaleString('zh-CN') : '长期';
    node.textContent = (me.ban ? '账号已封禁' : '账号已禁言') + '（' + until + '）。' + rule.reason;
    const appeal = document.createElement('a');
    appeal.href = './help.html';
    appeal.textContent = '反馈与申诉';
    node.append(appeal);
    document.body.prepend(node);
  }

  // One count per document, including guests. Send no page path or reading data.
  document.addEventListener('DOMContentLoaded', async () => {
    if (window.self !== window.top || document.body.dataset.wfPage === 'admin' || !/^https?:$/.test(location.protocol)) return;
    try {
      const result = await fetch(getApiBases()[0] + '/wf/api/site/visit', {
        method: 'POST', credentials: 'include', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' }, body: '{"pageView":true}',
      });
      if (!result.ok) return;
      const { banner } = await result.json();
      if (!banner || safeStorageGet('wf_notice_closed') === banner.id) return;
      const note = document.createElement('div');
      note.id = 'siteBanner';
      note.innerHTML = '<details><summary></summary><p></p></details><button type="button" aria-label="关闭这则公告">关闭</button>';
      note.querySelector('summary').textContent = '公告 · ' + banner.title;
      note.querySelector('p').textContent = banner.body;
      note.querySelector('button').onclick = () => {
        try { localStorage.setItem('wf_notice_closed',banner.id); } catch {}
        note.remove();
      };
      document.body.prepend(note);
    } catch { /* Reading and writing remain available during a notice outage. */ }
  });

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

  // 页面只传入随发布固定的静态资源地址。同一脚本的并行请求共享结果，失败后允许重试。
  const scripts = new Map();
  function loadScript(src) {
    if (scripts.has(src)) return scripts.get(src);
    const script = document.createElement('script');
    script.src = src;
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(fail, 20000);
      function fail() {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        script.remove();
        scripts.delete(src);
        reject(new Error('脚本加载失败'));
      }
      script.onload = () => {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        resolve();
      };
      script.onerror = fail;
    });
    scripts.set(src, ready);
    document.head.append(script);
    return ready;
  }

  window.WF_SITE_CONFIG = Object.freeze({
    loadScript,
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
    THEME_META,
    getAppearance: () => root.dataset.appearance || 'night',
    setAppearance,
    setUnlockedThemes,
    getUnlockedThemes: () => unlockedThemes.slice(),
  });
})();
