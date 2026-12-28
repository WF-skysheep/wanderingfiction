(() => {
  'use strict';

  const site = window.WF_SITE_CONFIG;
  const base = site.getApiBases()[0] + '/wf/api/';
  const el = id => document.getElementById(id);
  const space = el('workspace');
  const compose = el('compose');
  const response = el('response');
  const thread = el('thread');
  const message = el('status');
  const content = el('content');
  const dialog = el('confirm');
  const tabs = [...space.querySelectorAll('[data-view]')];
  const types = { feedback: '使用反馈', report: '举报', appeal: '申诉' };
  const prompts = {
    feedback: '哪里不顺手？',
    report: '发生了什么？可以写下作品名、段落或时间。',
    appeal: '想复核哪项处理？请说明原因。',
  };
  const clock = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  let owner, view, page, item, pending;
  let revision = 0;
  function node(tag, text, style) {
    const child = document.createElement(tag);
    child.textContent = text;
    if (style) child.className = style;
    return child;
  }
  function incoming() { return view === 'review' || view === 'answered'; }
  function endpoint() { return incoming() ? 'admin/support' : 'support'; }
  function dirtyReply() { return !!(el('answer').value || el('basis').value); }
  function receipt() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map(n => n.toString(16).padStart(2, '0')).join('');
    return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
  }

  async function api(path, body) {
    const options = { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15000) };
    if (body) Object.assign(options, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const res = await site.accountFetch(base + path, options);
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error || '请稍后重试。'), { status: res.status });
    return data;
  }

  // No draft text in storage, URLs, messages or the site assistant. Clear
  // rendered entries and form contents on logout, role changes and navigation.
  function clearThread() {
    item = null;
    el('heading').textContent = '';
    el('entries').replaceChildren();
    response.reset();
    thread.hidden = response.hidden = true;
    el('earlier').onclick = null;
  }
  function clearPrivate() {
    owner = pending = null;
    space.hidden = true;
    clearThread();
    compose.reset();
    el('rows').replaceChildren();
    el('retry').onclick = null;
    message.textContent = '';
    for (const tab of tabs.slice(2)) tab.hidden = true;
  }
  function ask(question, label, action) {
    if (dialog.open) return;
    const ticket = revision;
    el('question').textContent = question;
    el('proceed').textContent = label;
    dialog.returnValue = '';
    dialog.onclose = () => {
      if (dialog.returnValue === 'ok' && ticket === revision && !space.hidden) action();
    };
    dialog.showModal();
  }
  function leave(action) {
    if (dirtyReply()) ask('离开后，未提交的文字会丢失。', '放弃并离开', action);
    else action();
  }

  async function request(path, body, done, retry) {
    if (space.inert || space.hidden || !owner || owner !== site.currentAccount()) return;
    const ticket = ++revision;
    space.inert = true;
    el('retry').hidden = true;
    message.textContent = body ? '正在提交…' : '正在读取…';
    try {
      const result = await api(path, body);
      if (ticket !== revision) return;
      space.inert = false;
      message.textContent = '';
      done(result);
    } catch (error) {
      if (ticket !== revision || error.accountMismatch) return;
      space.inert = false;
      if (error.status === 401 || error.status === 403) return verify();
      message.textContent = error.status ? error.message : body
        ? '暂时无法确认结果。保留原文重试，或查看记录。' : '连接中断，请重试。';
      if (error.status === 404) {
        clearThread();
        retry = () => list();
      }
      if (error.status === 409 && item) retry = () => leave(() => detail(item.id));
      if (retry) {
        el('retry').onclick = retry;
        el('retry').hidden = false;
      }
      message.focus();
    }
  }

  function setLocation() {
    const hash = view === 'write' ? '' : '#' + view;
    if (location.hash !== hash) history.replaceState(null, '', location.pathname + hash);
  }
  function select(viewName) {
    view = viewName;
    page = 1;
    for (const tab of tabs) {
      if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    setLocation();
    clearThread();
    el('rows').replaceChildren();
    el('history').hidden = el('retry').hidden = true;
    message.textContent = '';
    compose.hidden = view !== 'write';
  }
  function change(name) {
    if (!tabs.some(tab => tab.dataset.view === name && !tab.hidden)) name = 'write';
    select(name);
    if (name !== 'write') list();
  }
  function state(row) {
    if (row.status === 'answered') return '已回复';
    return row.version > 1 ? '待复核' : '待处理';
  }
  function list(target = page) {
    const query = '?page=' + target + (incoming() ? '&status=' + (view === 'review' ? 'pending' : 'answered') : '');
    request(endpoint() + query, null, data => {
      if (target > 1 && !data.items.length) return list(target - 1);
      page = target;
      clearThread();
      el('history').hidden = false;
      el('rows').replaceChildren(...data.items.map(row => {
        const button = node('button', '');
        button.append(node('small', types[row.kind] + ' · ' + state(row)),
          node('time', clock.format(row.updatedAt)), node('span', row.summary));
        button.onclick = () => detail(row.id);
        return button;
      }));
      if (!data.items.length) message.textContent = view === 'review' ? '暂无待处理的记录。' : '暂无记录。';
      el('previous').hidden = target <= 1;
      el('next').hidden = !data.hasMore;
    }, () => list(target));
  }

  function renderEntries(data) {
    const elements = data.entries.map(entry => {
      const answered = entry.basis !== null;
      const label = answered ? '管理员回复' : entry.seq > 1 ? '申请复核' : types[data.kind];
      const section = node('section', '', answered ? 'staff' : '');
      const title = node('h3', label);
      title.append(node('time', clock.format(entry.createdAt)));
      section.append(title, node('p', entry.content));
      if (answered) section.append(node('p', '处理依据　' + entry.basis, 'grounds'));
      return section;
    });
    el('entries').prepend(...elements);
    el('earlier').hidden = !data.hasEarlier;
    if (!data.hasEarlier) return;
    const older = () => request(endpoint() + '/' + data.id + '?before=' + data.entries[0].seq, null, records => {
      if (records.version !== item.version) {
        message.textContent = '记录有更新，请重新查看。';
        el('retry').onclick = () => leave(() => detail(item.id));
        el('retry').hidden = false;
        return;
      }
      renderEntries(records);
    }, older);
    el('earlier').onclick = older;
  }

  function showResponse() {
    const review = incoming();
    el('answerLabel').textContent = review ? '处理意见' : '复核理由';
    el('grounds').hidden = !review;
    el('basis').required = review;
    el('recipient').textContent = review ? '提交人可见。' : '仅你和管理员可见。';
    el('send').textContent = review ? '回复提交人' : '提交复核';
    el('appeal').hidden = true;
    response.hidden = false;
  }
  function detail(id) {
    request(endpoint() + '/' + id, null, data => {
      clearThread();
      item = data;
      el('history').hidden = true;
      thread.hidden = false;
      el('heading').textContent = types[data.kind] + ' · ' + state(data) + (incoming() ? '　' + data.from : '');
      renderEntries(data);
      el('withdraw').hidden = incoming() || data.status !== 'pending' || data.version !== 1;
      el('appeal').hidden = incoming() || data.status !== 'answered';
      if (incoming() && data.status === 'pending') {
        if (data.own) message.textContent = '自己的记录需要其他管理员回复。';
        else showResponse();
      }
      el('heading').focus();
    }, () => detail(id));
  }

  for (const tab of tabs) tab.onclick = () => leave(() => change(tab.dataset.view));
  el('previous').onclick = () => list(page - 1);
  el('next').onclick = () => list(page + 1);
  el('back').onclick = () => leave(() => list());
  el('withdraw').onclick = () => ask('撤回会删除这条记录的正文。', '确认撤回', () => {
    request('support/' + item.id + '/withdraw', { version: item.version }, () => {
      clearThread();
      list();
    });
  });
  el('appeal').onclick = () => { showResponse(); el('answer').focus(); };
  response.onsubmit = event => {
    event.preventDefault();
    if (!item || response.hidden) return;
    const body = { content: el('answer').value, version: item.version };
    if (incoming()) body.basis = el('basis').value;
    const id = item.id;
    request(endpoint() + '/' + id + (incoming() ? '/reply' : '/appeal'), body, () => {
      clearThread();
      detail(id);
    });
  };
  compose.onchange = () => { content.placeholder = prompts[compose.elements.kind.value]; };
  compose.onsubmit = event => {
    event.preventDefault();
    if (compose.hidden) return;
    const kind = compose.elements.kind.value;
    const text = content.value.trim();
    if (!text) { message.textContent = '请先说明情况。'; content.focus(); return; }
    // A request may have reached the server even if its response was lost.
    if (pending?.content !== text || pending.kind !== kind) pending = { id: receipt(), kind, content: text };
    request('support', pending, data => {
      compose.reset();
      content.placeholder = prompts.feedback;
      pending = null;
      select('mine');
      detail(data.id);
    });
  };

  let confirming = false;
  async function verify() {
    const ticket = ++revision;
    confirming = true;
    if (dialog.open) dialog.close('cancel');
    el('access').textContent = '正在确认账号…';
    space.hidden = el('login').hidden = el('reconnect').hidden = true;
    try {
      const me = await api('auth/me');
      if (ticket !== revision) return;
      const changed = site.accessChanged(me) || owner !== me.user?.id;
      site.announceSession(me);
      if (changed) clearPrivate();
      if (!me.loggedIn || me.emailBindRequired) {
        const destination = ['#mine', '#review', '#answered'].includes(location.hash) ? location.hash : '';
        el('access').textContent = '提交后仅你和管理员可见。在「我的记录」里查看回复或申请复核。';
        const login = el('login');
        login.href = './wf.html?next=' + encodeURIComponent('help.html' + destination);
        login.textContent = me.emailBindRequired ? '绑定邮箱后继续 →' : '登录后继续 →';
        login.hidden = false;
        return;
      }
      owner = site.currentAccount();
      const staff = me.user.role === 'admin';
      for (const tab of tabs.slice(2)) tab.hidden = !staff;
      el('access').textContent = '';
      space.inert = space.hidden = false;
      if (changed || !view) {
        content.placeholder = prompts.feedback;
        change(location.hash.slice(1));
      } else if (!dirtyReply() && !dialog.open && view !== 'write') {
        if (item) detail(item.id);
        else list();
      } else message.textContent = '';
    } catch {
      if (ticket !== revision) return;
      el('access').textContent = '暂时无法确认账号。';
      el('reconnect').hidden = false;
    } finally {
      confirming = false;
    }
  }
  el('reconnect').onclick = verify;
  window.addEventListener('wf-account-check', verify);
  window.addEventListener('hashchange', () => {
    if (!owner || space.hidden) return verify();
    const name = location.hash.slice(1);
    setLocation();
    if (!space.inert && name !== view) leave(() => change(name));
  });
  window.addEventListener('online', () => { if (!el('reconnect').hidden) verify(); });
  window.addEventListener('beforeunload', event => {
    if (content.value || dirtyReply()) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  window.addEventListener('pagehide', () => { ++revision; clearPrivate(); });
  window.addEventListener('pageshow', event => { if (event.persisted) verify(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !space.inert && !confirming && !dialog.open) verify();
  });
  verify();
})();
