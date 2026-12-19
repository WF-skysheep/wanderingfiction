(() => {
  'use strict';

  function safeStorageGet(key) {
    try { return localStorage.getItem(key) || ''; } catch { return ''; }
  }

  const bases = window.WF_SITE_CONFIG?.getApiBases
    ? window.WF_SITE_CONFIG.getApiBases()
    : (() => {
        const local = ['localhost', '127.0.0.1'].includes(location.hostname);
        return Array.from(new Set([
          window.API_BASE_URL,
          window.WF_API_BASE,
          safeStorageGet('API_BASE_URL'),
          safeStorageGet('WF_API_BASE'),
          local ? 'http://127.0.0.1:8788' : 'https://api.wanderingfiction.xyz',
        ].map((v) => String(v || '').trim().replace(/\/+$/, '')).filter(Boolean)));
      })();

  const dialog = document.createElement('dialog');
  dialog.className = 'entry-notices';
  dialog.setAttribute('aria-labelledby', 'entry-notices-title');
  dialog.innerHTML = `
    <h2 id="entry-notices-title">新消息</h2>
    <div class="entry-notices-list" tabindex="0" role="region" aria-label="未读消息"></div>
    <div class="entry-notices-progress">
      <span role="status"></span>
      <button type="button" data-more hidden>加载更多</button>
    </div>
    <div class="entry-notices-actions">
      <button type="button" data-later>稍后再看</button>
      <button type="button" data-read>全部标为已读</button>
    </div>`;
  document.body.append(dialog);
  const list = dialog.querySelector('.entry-notices-list');
  const read = dialog.querySelector('[data-read]');
  const more = dialog.querySelector('[data-more]');
  const status = dialog.querySelector('[role=status]');
  let generation = 0;

  async function api(path, method = 'GET') {
    const signal = window.WF_SITE_CONFIG?.readSignal?.(path, method);
    let lastError = null;
    for (const base of bases) {
      try {
        const response = await (window.WF_SITE_CONFIG?.accountFetch || fetch)(`${base}/wf/api/${path}`, {
          method,
          signal,
          credentials: 'include',
          cache: 'no-store',
        });
        if (!response.ok) {
          const error = new Error('请求失败');
          error.isHttpError = true;
          throw error;
        }
        return await response.json();
      } catch (error) {
        if (error.accountMismatch) throw error;
        if (signal?.aborted) throw new Error('读取超时，请重试');
        if (error.isHttpError) throw error;
        lastError = error;
      }
    }
    throw lastError || new Error('请求失败');
  }

  const isHome = document.body.dataset.wfPage === 'home';
  const writing = document.getElementById('homeWriting');
  const tasks = document.getElementById('homeTasks');
  const practice = document.getElementById('homePractice');
  const writingDefault = writing?.textContent;
  const tasksDefault = tasks?.textContent;
  const practiceDefault = practice?.textContent;
  let midnight;
  let overviewFailed = false;

  function renderPractice(overview) {
    if (!practice) return;
    const stats = overview?.practice;
    const balance = Number(stats?.inkBalance);
    if (!stats || !Number.isFinite(balance)) {
      practice.textContent = practiceDefault;
      return;
    }
    const total = Number(stats.todayDailyTotal) > 0 ? Number(stats.todayDailyTotal) : 3;
    const done = Math.max(0, Number(stats.todayCompletedCount) || 0);
    practice.textContent = (done > 0
      ? '今日已练 ' + done + ' / ' + total + ' 题 · '
      : '今日 ' + total + ' 道新题待续写 · ') + balance.toLocaleString('zh-CN') + ' 墨滴';
  }

  function renderOverview(overview) {
    clearTimeout(midnight);
    renderPractice(overview);
    if (!writing || !tasks) return;
    const { todayWords, day } = overview || {};
    if (!Number.isFinite(todayWords) || !day) {
      writing.textContent = writingDefault;
      tasks.textContent = tasksDefault;
      return;
    }
    writing.textContent = todayWords ? '今日已写 ' + todayWords.toLocaleString('zh-CN') + ' 字' : '写下今天的第一段';
    tasks.textContent = day.total ? '今日已完成 ' + day.done + ' / ' + day.total + ' 项' : '安排今天的第一件事';
    // 首页一直开着时也按北京时间换日。后台标签页等用户回来再查。
    if (!document.hidden) {
      const untilTomorrow = 86400000 - (Date.now() + 8 * 3600000) % 86400000;
      midnight = setTimeout(() => check(null, true), untilTomorrow + 1000);
    }
  }

  // A back/forward snapshot can still contain the previous user's open editor.
  // Keep the DOM (including unsaved input) intact but covered until verified.
  const guard = document.createElement('dialog');
  guard.className = 'entry-notices session-guard';
  guard.setAttribute('aria-labelledby', 'accountCheckTitle');
  guard.innerHTML = `<h2 id="accountCheckTitle" aria-live="polite" tabindex="-1"></h2>
    <p></p><div class="entry-notices-actions">
    <button type="button" data-later hidden>刷新页面</button>
    <button type="button" data-recheck>重新检查</button></div>`;
  const retry = guard.querySelector('[data-recheck]');
  const reload = guard.querySelector('[data-later]');
  const heading = guard.querySelector('h2');
  guard.addEventListener('cancel', event => event.preventDefault());
  guard.addEventListener('keydown', event => event.stopPropagation());
  document.body.append(guard);
  let savedFocus = null;
  let savedSelection = null;
  let frozen = false;
  let changed = false;
  let edited = false;
  document.addEventListener('input', event => {
    if (event.target.matches('textarea, input:not([type="search"])')) edited = true;
  });
  function hold(title = '正在确认登录状态…', hint = '', mismatch = false) {
    if (!guard.open) {
      savedFocus = document.activeElement;
      // 移动端重新聚焦可能把光标送回开头。只保留选区和滚动位置，不复制输入内容。
      if (savedFocus?.matches('textarea, input:not([type="password"])') && savedFocus.selectionStart != null) {
        savedSelection = {
          start: savedFocus.selectionStart, end: savedFocus.selectionEnd, direction: savedFocus.selectionDirection,
          top: savedFocus.scrollTop, left: savedFocus.scrollLeft,
        };
      }
      document.documentElement.dataset.accountCheck = '';
      guard.showModal();
    }
    changed = mismatch;
    heading.textContent = title;
    guard.querySelector('p').textContent = hint;
    reload.hidden = !mismatch;
    retry.parentElement.hidden = !hint;
    retry.textContent = mismatch ? '已切回，恢复此页' : '重新检查';
    heading.focus({ preventScroll: true });
  }
  function resume() {
    if (!guard.open) return;
    changed = false;
    delete document.documentElement.dataset.accountCheck;
    guard.close();
    if (savedFocus?.isConnected) {
      savedFocus.focus({ preventScroll: true });
      if (savedSelection && savedFocus.selectionStart != null) {
        savedFocus.setSelectionRange(savedSelection.start, savedSelection.end, savedSelection.direction);
        savedFocus.scrollTop = savedSelection.top;
        savedFocus.scrollLeft = savedSelection.left;
      }
    }
    savedFocus = null;
    savedSelection = null;
    window.dispatchEvent(new Event('wf-session-resumed'));
  }
  function verifyAccount(me) {
    const site = window.WF_SITE_CONFIG;
    const previous = site?.currentAccount?.();
    const next = me.loggedIn ? me.user.id : 'guest';
    if (previous && (previous !== next || site?.accessChanged?.(me))) {
      if (!isHome && previous !== next && previous !== 'guest' && edited) {
        hold('登录账号已改变', '已暂停此页。请在另一标签页切回原账号，再恢复编辑。刷新会放弃此页未保存的输入。', true);
        return false;
      }
      if (!isHome) {
        hold('正在切换账号…');
        location.reload();
        return false;
      }
      dialog.close();
      list.replaceChildren();
    }
    site?.setAccount?.(me);
    resume();
    return true;
  }
  function recheck() {
    hold();
    if (!frozen) check(null, true);
  }
  retry.onclick = recheck;
  reload.onclick = () => location.reload();
  window.addEventListener('wf-account-check', recheck);
  window.addEventListener('online', () => {
    if (guard.open && !changed && !retry.parentElement.hidden) recheck();
  });

  let noticeVersion = 0;
  let noticeTotal = 0;
  function showUnread(initialCount) {
    const version = ++noticeVersion;
    const heading = dialog.querySelector('h2');
    const seen = new Set();
    let offset = 0;
    noticeTotal = initialCount;
    heading.textContent = `你有 ${noticeTotal} 条未读消息`;
    list.replaceChildren();
    list.scrollTop = 0;
    more.hidden = true;
    read.disabled = true;
    if (!dialog.open) dialog.showModal();

    // Filter on the server before applying the page limit. The oldest unread
    // message may be hundreds of rows behind the most recent read messages.
    async function loadPage() {
      more.disabled = read.disabled = true;
      status.textContent = '正在读取消息…';
      try {
        const data = await api(`messages?unread=1&limit=20&offset=${offset}`);
        if (version !== noticeVersion || !dialog.open) return;
        if (!Array.isArray(data.messages)) throw new Error('消息读取失败');
        noticeTotal = data.unreadCount ?? noticeTotal;
        const append = offset > 0;
        let firstNew;
        for (const message of data.messages) {
          if (message.isRead || seen.has(message.id)) continue;
          seen.add(message.id);
          // 赞赏赠礼 / 作品置顶等作品类通知，点击可跳回对应作品。
          const title = message.action === 'project' && message.projectId
            ? document.createElement('a')
            : document.createElement('strong');
          if (title.tagName === 'A') title.href = 'wf.html?project=' + encodeURIComponent(message.projectId);
          title.textContent = message.title || '站内消息';
          const body = document.createElement('p');
          body.textContent = message.content;
          list.append(title, body);
          firstNew ||= title;
        }
        if (!seen.size || !noticeTotal) return dialog.close();
        offset += data.messages.length;
        heading.textContent = `你有 ${noticeTotal} 条未读消息`;
        more.hidden = !data.messages.length || offset >= noticeTotal;
        more.textContent = '加载更多';
        status.textContent = more.hidden ? '' : `已显示 ${seen.size} 条`;
        if (append && firstNew) {
          list.focus({ preventScroll: true });
          firstNew.scrollIntoView({ block: 'start' });
        }
      } catch {
        if (version !== noticeVersion || !dialog.open) return;
        status.textContent = '消息暂时无法加载';
        more.textContent = '重试';
        more.hidden = false;
      } finally {
        if (version === noticeVersion) {
          more.disabled = false;
          read.disabled = !seen.size;
        }
      }
    }
    more.onclick = loadPage;
    loadPage();
  }

  async function check(session, quiet = false) {
    const id = ++generation;
    let me = session;
    try {
      if (!me) me = await api(isHome ? 'auth/me?overview=1' : 'auth/me');
      if (id !== generation) return;
      if (!session && !verifyAccount(me)) return;
      overviewFailed = false;
      if (isHome) {
        // 首页没有自己的账号客户端，这里顺带同步会话与跨设备主题，不额外发起请求。
        window.WF_SITE_CONFIG?.announceSession?.(me);
        renderOverview(me.loggedIn && !me.emailBindRequired ? me.overview : null);
      }
      // 未绑定邮箱的用户会被业务门禁 403 拦下，这里直接静默，避免触发 /wf/api/messages
      if (!me.loggedIn || me.emailBindRequired || !me.unreadCount) { dialog.close(); return; }
      // Refreshing the home summary should preserve an open list's page and scroll position.
      if (!quiet || (dialog.open && me.unreadCount !== noticeTotal)) showUnread(me.unreadCount);
    } catch {
      if (id !== generation) return;
      if (!me && guard.open) {
        hold('暂时无法确认登录状态', '请检查网络后重试。原页面和输入仍保留在这里。');
        return;
      }
      if (isHome && !me) {
        overviewFailed = true;
        renderOverview(null);
      }
      if (dialog.open) status.textContent = '消息暂时无法加载，请稍后再看。';
    }
  }

  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    ++noticeVersion;
    more.onclick = null;
    list.replaceChildren();
  });
  dialog.querySelector('[data-later]').onclick = () => dialog.close();
  read.onclick = async () => {
    const version = noticeVersion;
    more.disabled = read.disabled = true;
    try {
      await api('messages/mark-all-read', 'POST');
      if (version === noticeVersion) dialog.close();
      window.dispatchEvent(new Event('wf-notices-read'));
    } catch {
      if (version === noticeVersion) status.textContent = '未能标记为已读，请重试。';
    } finally {
      if (version === noticeVersion) more.disabled = read.disabled = false;
    }
  };
  let resumeOverview = false;
  let overviewTimer;
  if (isHome) {
    check();
    window.addEventListener('storage', event => {
      if (event.key !== 'wf_life_change_v1' || document.hidden) return;
      clearTimeout(overviewTimer);
      overviewTimer = setTimeout(() => check(null, true), 180);
    });
    window.addEventListener('online', () => {
      if (overviewFailed && !document.hidden) {
        overviewFailed = false;
        check(null, true);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        clearTimeout(midnight);
        clearTimeout(overviewTimer);
        resumeOverview = true;
      } else if (resumeOverview) {
        resumeOverview = false;
        check(null, true);
      }
    });
  } else {
    window.addEventListener('wf-session', event => check(event.detail));
  }
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      frozen = false;
      resumeOverview = false;
      check();
    }
  });
  window.addEventListener('pagehide', event => {
    clearTimeout(overviewTimer);
    frozen = event.persisted;
    if (frozen && (!isHome || document.querySelector('.wfai-open'))) hold();
    resumeOverview = false;
    generation++;
    dialog.close();
    list.replaceChildren();
    if (isHome) renderOverview(null);
  });
})();
