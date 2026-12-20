(() => {
  'use strict';

  // 两页共用一次会话确认。只有已登录、已绑定账号才请求工作区脚本。
  const site = window.WF_SITE_CONFIG;
  const { src: main, modules = '' } = document.currentScript.dataset;
  const page = document.body.dataset.wfPage;
  const practice = page === 'practice';
  const el = id => document.getElementById(id);
  const icons = {
    day: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5.5 1.8v2.6M10.5 1.8v2.6"/></svg>',
    goals: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 12.6 6.2 7.8l3 2.5L14 3.4"/><circle cx="14" cy="3.4" r="1.3"/></svg>',
    review: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 13.2h12M4.2 10.8V7.6M8 10.8V3.8M11.8 10.8V6"/></svg>',
    shop: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.6 5.6h10.8l-.8 7.9H3.4z"/><path d="M5.6 5.6V4.3a2.4 2.4 0 0 1 4.8 0v1.3"/></svg>',
  };
  const copy = practice ? {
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
  } : {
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
    },
  };
  const first = practice ? 'write' : 'day';
  const gate = el('authGate');
  let gateMode;

  function linkedTab() {
    const id = location.hash.slice(1);
    return id !== 'bind' && Object.hasOwn(copy, id) ? id : undefined;
  }

  function loginLink() {
    const tab = linkedTab();
    return 'wf.html?next=' + encodeURIComponent(page + '.html' + (tab ? '#' + tab : ''));
  }

  function showGate(mode) {
    gateMode = mode;
    el(page + 'App').classList.add('hidden');
    if (practice) el('bannerMeta').hidden = true;
    else el('walletBar').classList.add('hidden');
    gate.classList.toggle('hidden', !mode);
    if (!mode) return;
    const current = linkedTab() || first;
    const bind = mode === 'bind';
    const text = copy[bind ? 'bind' : current];
    el('authGateTitle').textContent = text.title;
    el('authGateHint').textContent = text.hint;
    const link = el('authGateLoginLink');
    link.textContent = bind ? '前往绑定邮箱' : '登录或注册';
    link.setAttribute('href', loginLink());
    const intro = el('authGateIntro');
    intro.classList.toggle('hidden', bind);
    for (const item of intro.querySelectorAll('[data-destination]')) {
      const target = item.dataset.destination;
      item.hidden = target === current;
      if (item.querySelector('svg')) continue;
      const anchor = item.querySelector('a');
      if (practice) anchor.prepend(el('tab-' + target).querySelector('svg').cloneNode(true));
      else anchor.insertAdjacentHTML('afterbegin', icons[target]);
    }
  }
  window.addEventListener('hashchange', () => {
    if (gateMode && !gate.classList.contains('hidden')) showGate(gateMode);
  });

  async function readSession() {
    const path = practice ? '/auth/me?overview=1' : '/auth/me';
    const signal = site.readSignal(path, 'GET', 'me');
    let response;
    for (const base of site.getApiBases()) {
      try {
        response = await site.accountFetch(base + '/wf/api' + path, {
          credentials: 'include', cache: 'no-store', signal,
        });
        break;
      } catch (error) {
        if (signal?.aborted || error.accountMismatch) throw error;
      }
    }
    if (!response?.ok) throw new Error('暂时无法确认登录状态');
    const me = await response.json();
    if (typeof me?.loggedIn !== 'boolean' || (me.loggedIn && !me.user?.id)) throw new Error('会话信息不完整');
    return me;
  }

  // 脚本只注册工厂，不读取用户数据。并行下载，网络失败时保留已成功的模块。
  let createApp;
  let enter;
  window.WF_WORKSPACE = Object.freeze({
    icons, linkedTab, loginLink, showGate,
    register(factory) { createApp = factory; },
  });
  async function bootstrap() {
    let me;
    try {
      me = await readSession();
      if (!me.loggedIn || me.emailBindRequired) {
        site.announceSession(me);
        showGate(me.loggedIn ? 'bind' : 'login');
        el('whoami').textContent = me.loggedIn ? me.user.username + '（待绑定邮箱）' : '当前未登录';
        if (practice && me.loggedIn) location.href = loginLink();
        return;
      }
      // 先建立账号读写保护，等退出按钮等操作已绑定后再展示账号菜单。
      site.setAccount(me);
      document.documentElement.dataset.sessionState = 'pending';
      el('whoami').textContent = practice ? '正在打开练笔工坊…' : '正在打开人生进度条…';
      await Promise.all([main, ...modules.split(/\s+/).filter(Boolean)].map(src => site.loadScript(src)));
      if (site.currentAccount() !== me.user.id || site.accessChanged(me)) return location.reload();
      enter ||= createApp();
      site.announceSession(me);
      await enter(me);
    } catch {
      showGate(null);
      site.sessionUnavailable(bootstrap, me?.loggedIn ? '暂时无法打开工作区，请重试' : undefined);
    }
  }
  bootstrap();
})();
