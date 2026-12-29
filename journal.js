(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const site = window.WF_SITE_CONFIG;
  const base = site.getApiBases()[0] + '/wf/api/';
  const title = $('title'), content = $('content'), panel = $('panel');
  const stamp = time => new Date(time).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const iso = date => date.toISOString().slice(0, 10);
  const shift = (day, n) => iso(new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000));
  const dayLabel = day => Number(day.slice(5, 7)) + '月' + Number(day.slice(8)) + '日';
  const textOf = entry => [entry.title, entry.content].filter(Boolean).join('\n\n');
  const same = (a, b) => a.title === (b?.title || '') && a.content === (b?.content || '');
  const draft = () => ({ title: title.value, content: content.value });
  const empty = () => !title.value.trim() && !content.value.trim();
  const dirty = () => active && !same(draft(), active.entry);
  let active, owner, month, busy = false, saveTimer, maxTimer, midnight, identity = 0;
  let composing = false;

  async function api(path, method = 'GET', data) {
    const body = data && JSON.stringify(data);
    const response = await site.accountFetch(base + path, {
      method, cache: 'no-store', credentials: 'include',
      signal: method === 'GET' ? site.readSignal(path) : AbortSignal.timeout(20000),
      ...(body && { headers: { 'Content-Type': 'application/json' }, body, keepalive: body.length < 15000 }),
    });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 401 || response.status === 403 || result.code === 'ACCOUNT_CHANGED') lock();
      throw Object.assign(Error(result.error || '请求失败'), { result });
    }
    return result;
  }

  // Keep only unacknowledged edits in this tab, separate for each account and day.
  const draftKey = () => 'wf_journal_pending_v1:' + owner + ':' + active.date;
  function remember() {
    if (!active) return;
    try {
      if (dirty() || active.saving) {
        sessionStorage.setItem(draftKey(), JSON.stringify({
          ...draft(), ifVersion: active.entry?.version ?? null, conflict: !!active.conflict,
        }));
      } else sessionStorage.removeItem(draftKey());
    } catch { /* The editor and beforeunload guard still work without storage. */ }
  }
  function recover() {
    let pending;
    try { pending = JSON.parse(sessionStorage.getItem(draftKey())); } catch { return; }
    if (!pending || typeof pending.title !== 'string' || typeof pending.content !== 'string') return;
    if (same(pending, active.entry)) { remember(); return; }
    fill(pending);
    if (pending.conflict || pending.ifVersion !== (active.entry?.version ?? null)) {
      conflict(active.entry);
    } else if (empty()) {
      notice('清空不会删除日记。如需删除，请点「更多」。', 'discard');
    } else {
      active.recovered = true;
      notice('已找回此标签页未保存的内容，请点「保存」或继续编辑。');
    }
  }
  function cancelTimers() {
    clearTimeout(saveTimer);
    clearTimeout(maxTimer);
    maxTimer = null;
  }
  function lock() {
    identity++;
    remember();
    cancelTimers();
    clearTimeout(midnight);
    active = null;
    owner = null;
    busy = false;
    panel.close();
    for (const id of ['account','days','reviewText','localList','versionsList','remoteText','mineText']) $(id).replaceChildren();
    $('use').onclick = null;
    notice();
    title.value = content.value = '';
    $('journal').hidden = true;
    $('gate').hidden = false;
    $('whoami').textContent = '登录状态已改变，请重新打开日记。';
    $('login').hidden = false;
    $('login').textContent = '重新打开';
    $('login').href = './journal.html';
  }
  function notice(message = '', action, retry) {
    $('notice').hidden = !message;
    $('message').textContent = message;
    for (const id of ['compare', 'retry', 'discard']) $(id).hidden = action !== id;
    $('retry').onclick = retry || null;
  }
  function conflict(entry) {
    active.conflict = { entry };
    notice('这一天已在别处更新，自动保存已暂停。', 'compare');
    status();
  }
  function status() {
    if (!active) return;
    const { entry, saving, conflict } = active;
    $('words').textContent = content.value.replace(/\s|[\uD800-\uDBFF](?=[\uDC00-\uDFFF])/g, '').length.toLocaleString('zh-CN') + ' 字';
    $('saved').textContent = saving ? '保存中…' : conflict || dirty() ? '尚未保存' :
      entry ? '已存至账号 · ' + stamp(entry.updatedAt).split(' ').pop() :
      active.deleted ? '已删除' : '输入后自动保存';
    $('save').disabled = busy || !!saving || (!dirty() && !conflict) || (empty() && !conflict);
    $('save').textContent = conflict ? '对照' : '保存';
    $('versions').disabled = busy || !entry || !!conflict;
    $('more').disabled = busy;
    $('remove').disabled = !entry || !!conflict || !!saving;
    $('download').disabled = empty();
    $('importMore').disabled = $('import').disabled = busy || !!conflict;
  }
  function freeze(value) {
    busy = value;
    title.readOnly = content.readOnly = value;
    $('journal').setAttribute('aria-busy', String(value));
    status();
  }
  function fill(entry) {
    title.value = entry?.title || '';
    content.value = entry?.content || '';
    content.scrollTop = 0;
    status();
  }

  // At most one PUT at a time. An edit made in flight is written against the
  // acknowledged version, never replaced by the response to the older request.
  async function save(manual = false) {
    const state = active;
    if (!state || state.conflict || composing || (state.recovered && !manual)) return false;
    state.recovered = false;
    if (state.saving) return await state.saving && state === active && (!dirty() || save(manual));
    cancelTimers();
    if (!dirty()) return true;
    if (empty()) {
      notice('清空不会删除日记。如需删除，请点「更多」。', 'discard');
      return false;
    }
    const data = { ...draft(), ifVersion: state.entry?.version ?? null, manual };
    notice();
    state.saving = api('journal/' + state.date, 'PUT', data).then(({ entry }) => {
      if (active !== state) return false;
      state.entry = entry;
      if (!state.days.includes(state.date)) {
        state.days.push(state.date);
        state.days.sort();
        renderCalendar();
      }
      return true;
    }).catch(error => {
      if (active !== state) return false;
      if (error.result?.code === 'JOURNAL_CHANGED') conflict(error.result.entry);
      else notice(error.result?.error || '暂时未能保存，请保留此页并重试。', 'retry', () => save(true));
      return false;
    }).finally(() => {
      state.saving = null;
      if (active !== state) return;
      remember();
      status();
    });
    status();
    return state.saving;
  }
  function edit() {
    if (!active) return;
    active.recovered = false;
    active.deleted = false;
    clearTimeout(saveTimer);
    remember();
    status();
    if (active.conflict || composing) return;
    notice();
    if (empty() && dirty()) {
      if (!active.entry && !active.saving) { fill(null); remember(); }
      else notice('清空不会删除日记。如需删除，请点「更多」。', 'discard');
      return;
    }
    saveTimer = setTimeout(() => save(), 1000);
    maxTimer ??= setTimeout(() => save(), 10000);
  }
  for (const field of [title, content]) {
    field.oninput = edit;
    field.oncompositionstart = () => { composing = true; cancelTimers(); };
    field.oncompositionend = () => { composing = false; if (active) edit(); };
  }
  $('discard').onclick = () => {
    if (active.saving) return;
    fill(active.entry);
    notice();
    remember();
  };
  $('save').onclick = () => active.conflict ? $('compare').click() : save(true);
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && active && !panel.open) {
      event.preventDefault();
      $('save').click();
    }
  });

  function monthShift(delta) {
    const first = new Date(month + '-01T00:00:00Z');
    first.setUTCMonth(first.getUTCMonth() + delta);
    month = iso(first).slice(0, 7);
    renderCalendar();
  }
  function bookmark(id, day, label) {
    const button = $(id);
    button.hidden = !day;
    if (!day) return;
    const date = document.createElement('span');
    date.textContent = day;
    button.replaceChildren(label, date);
    button.onclick = () => navigate(day);
  }
  function renderCalendar() {
    const { date, today, days } = active;
    const start = new Date(month + '-01T00:00:00Z');
    const offset = (start.getUTCDay() + 6) % 7;
    start.setUTCMonth(start.getUTCMonth() + 1, 0);
    const written = new Set(days.filter(d => d.startsWith(month)));
    $('monthName').textContent = month.slice(0, 4) + ' 年 ' + Number(month.slice(5)) + ' 月';
    $('prevMonth').disabled = month === '0001-01';
    $('nextMonth').disabled = month >= today.slice(0, 7);
    $('monthCount').textContent = '本月已写 ' + written.size + ' 天';
    $('days').replaceChildren();
    for (let i = 1; i <= start.getUTCDate(); i++) {
      const value = month + '-' + String(i).padStart(2, '0');
      const button = document.createElement('button');
      if (i === 1) button.style.gridColumnStart = String(offset + 1);
      button.textContent = i;
      button.disabled = value > today;
      button.dataset.date = value;
      button.setAttribute('aria-label', value + (written.has(value) ? ' 已写' : ''));
      button.setAttribute('aria-pressed', String(value === date));
      if (today === value) button.setAttribute('aria-current', 'date');
      if (written.has(value)) button.className = 'written';
      button.onclick = () => navigate(value);
      $('days').append(button);
    }
    bookmark('earlier', days.filter(d => d < date).pop(), '上一篇');
    bookmark('later', days.find(d => d > date), '下一篇');
  }
  function showCalendar(expand) {
    $('journal').classList.toggle('expanded', expand);
    $('toggleCalendar').setAttribute('aria-expanded', String(expand));
    if (expand) $('closeCalendar').focus({ preventScroll:true });
  }
  function renderDay() {
    const { date, today } = active;
    month = date.slice(0, 7);
    $('jump').max = today;
    $('jump').value = date;
    $('prevDay').disabled = date === '0001-01-01';
    $('nextDay').disabled = date >= today;
    const weekday = '日一二三四五六'[new Date(date + 'T00:00:00Z').getUTCDay()];
    $('weekday').textContent = date.slice(0, 4) + ' 年 · 星期' + weekday + (today === date ? ' · 今天' : '');
    $('dayName').textContent = dayLabel(date);
    content.placeholder = today === date ? '今天，' : '那天，';
    renderCalendar();
  }
  async function navigate(date = '') {
    if (busy || !owner) return;
    showCalendar(false);
    const state = active, viewer = owner;
    freeze(true);
    try {
      if (state && (!await save() || active !== state || dirty())) return;
      const result = await api('journal' + (date ? '?date=' + encodeURIComponent(date) : ''));
      if (owner !== viewer || state !== active) return;
      active = result;
      fill(active.entry);
      notice();
      recover();
      renderDay();
      $('gate').hidden = true;
      $('journal').hidden = false;
      history.replaceState(null, '', './journal.html' + (active.date === active.today ? '' : '?date=' + active.date));
    } catch (error) {
      if (owner !== viewer) return;
      if (state) {
        $('jump').value = state.date;
        notice('无法读取所选日期，仍停留在原日记。', 'retry', () => navigate(date));
      } else {
        site.sessionUnavailable(() => navigate(), error.result?.error || '暂时无法打开日记。');
      }
    } finally {
      if (owner === viewer) freeze(false);
    }
  }
  $('prevMonth').onclick = () => monthShift(-1);
  $('nextMonth').onclick = () => monthShift(1);
  $('prevDay').onclick = () => navigate(shift(active.date, -1));
  $('nextDay').onclick = () => navigate(shift(active.date, 1));
  $('today').onclick = () => navigate();
  $('jump').onchange = () => {
    if ($('jump').value && $('jump').validity.valid) navigate($('jump').value);
  };
  $('toggleCalendar').onclick = () => showCalendar(true);
  $('closeCalendar').onclick = () => showCalendar(false);

  function openPanel(id, heading) {
    $('heading').textContent = heading;
    for (const section of panel.querySelectorAll('section')) section.hidden = section.id !== id;
    if (!panel.open) panel.showModal();
    panel.scrollTop = 0;
  }
  $('close').onclick = () => panel.close();
  panel.addEventListener('close', () => {
    if (panel.open) return;
    for (const id of ['reviewText','localList','versionsList','remoteText','mineText']) $(id).replaceChildren();
    $('use').onclick = null;
  });
  $('more').onclick = () => openPanel('options', '日记选项');
  $('download').onclick = () => {
    const link = document.createElement('a');
    link.download = '日记-' + active.date + '.txt';
    link.href = URL.createObjectURL(new Blob(['\uFEFF', active.date, '\n\n', textOf(draft())], { type:'text/plain;charset=utf-8' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  $('remove').onclick = () => {
    $('deleteHint').textContent = '删除 ' + active.date + ' 的日记和全部旧版本？所有设备上的这篇日记都将删除，无法恢复。';
    openPanel('deletion', '删除当天日记');
  };
  $('cancelDelete').onclick = () => panel.close();
  $('confirmDelete').onclick = async () => {
    const state = active;
    if (!state?.entry || state.conflict || state.saving || busy) return;
    cancelTimers();
    panel.close();
    freeze(true);
    try {
      await api('journal/' + state.date, 'DELETE', { ifVersion: state.entry.version });
      if (active !== state) return;
      state.entry = null;
      state.deleted = true;
      state.days = state.days.filter(date => date !== state.date);
      notice();
      fill(null);
      remember();
      renderCalendar();
    } catch (error) {
      if (active !== state) return;
      if (error.result?.code === 'JOURNAL_CHANGED') conflict(error.result.entry);
      else notice('未确认删除结果，请重新读取这一天。', 'retry', () => navigate(state.date));
    } finally {
      if (active === state) freeze(false);
    }
  };

  $('compare').onclick = () => {
    const current = active.conflict.entry;
    $('remoteText').textContent = current ? textOf(current) : '这篇日记已被删除';
    $('mineText').textContent = textOf(draft());
    $('useMine').disabled = empty();
    openPanel('conflict', '对照两版');
  };
  function resolveConflict(mine) {
    active.entry = active.conflict.entry;
    active.conflict = null;
    const days = new Set(active.days);
    if (active.entry) days.add(active.date);
    else days.delete(active.date);
    active.days = [...days].sort();
    renderCalendar();
    panel.close();
    notice();
    if (!mine) fill(active.entry);
    remember();
    status();
    if (mine) save(true);
  }
  $('useRemote').onclick = () => resolveConflict(false);
  $('useMine').onclick = () => resolveConflict(true);

  function preview(entry, local) {
    const state = active;
    const append = local && !empty();
    $('reviewText').textContent = textOf(entry);
    $('reviewHint').textContent = local
      ? (append ? '追加到 ' : '导入到 ') + state.date + ' 并保存至当前账号。原稿、素材和旧版本保留在本机。'
      : '用这个版本替换 ' + state.date + ' 的内容，当前版本会存入历史。';
    const value = append ? { title:title.value, content:content.value + '\n\n' + textOf(entry) } : entry;
    const invalid = value.content.length > content.maxLength || value.title.length > title.maxLength;
    if (invalid) $('reviewHint').textContent = '合并后超出长度限制，请从本机原稿分段复制。';
    $('use').disabled = invalid || !textOf(value).trim();
    $('use').textContent = local ? (append ? '追加并保存' : '导入并保存') : '恢复此版本';
    $('use').onclick = () => {
      if (state !== active || busy || active.conflict) return;
      panel.close();
      showCalendar(false);
      fill(value);
      remember();
      save(true);
    };
    openPanel('preview', local ? '确认导入' : '旧版本 · ' + stamp(entry.updatedAt));
  }
  function listButton(list, label, click) {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = click;
    list.append(button);
  }
  $('versions').onclick = async () => {
    const state = active;
    if (!await save(true) || state !== active || dirty()) return;
    const list = $('versionsList');
    openPanel('history', '版本记录');
    list.textContent = '正在读取…';
    try {
      const { versions } = await api('journal/' + state.date + '/versions');
      if (active !== state || !panel.open || $('history').hidden) return;
      list.textContent = versions.length ? '' : '这一天还没有旧版本。';
      for (const entry of versions) {
        const summary = (entry.title || entry.content).trim().slice(0, 24);
        listButton(list, stamp(entry.updatedAt) + '　' + summary, () => preview(entry, false));
      }
    } catch { list.textContent = '暂时无法读取，请稍后再试。'; }
  };

  // Read the original studio database without upgrading it or opening another
  // identity's records. Only the author-selected text is sent on confirmation.
  async function localRead(user, id) {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('wf_studio_v1');
      request.onupgradeneeded = () => request.transaction.abort();
      request.onerror = () => request.error.name === 'AbortError' ? resolve(null) : reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    if (!database) return [];
    try {
      return await new Promise((resolve, reject) => {
        const name = id ? 'works' : 'index';
        const store = database.transaction(name).objectStore(name);
        const request = id ? store.get([user, id]) : store.getAll(IDBKeyRange.bound([user, ''], [user, '\uffff']));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally { database.close(); }
  }
  async function importLocal() {
    const state = active;
    panel.close();
    if (!await save(true) || state !== active || dirty()) { showCalendar(false); return; }
    const list = $('localList');
    openPanel('legacy', '导入本机日记');
    $('importHint').textContent = '选择一篇日记，预览后导入到 ' + state.date + '。只列出当前账号在此浏览器的旧日记。';
    list.textContent = '正在查找…';
    const visible = () => active === state && panel.open && !$('legacy').hidden;
    try {
      const rows = (await localRead(owner)).filter(row => row.kind === 'journal').sort((a,b) => b.updatedAt - a.updatedAt);
      if (!visible()) return;
      list.textContent = rows.length ? '' : '未找到旧日记。访客稿请在原浏览器以访客身份打开。';
      for (const row of rows) {
        listButton(list, row.title + ' · ' + row.words + ' 字', async () => {
          try {
            const book = await localRead(owner, row.id);
            if (!visible()) return;
            if (book?.kind !== 'journal' || book.owner !== owner) throw Error('missing');
            const body = book.pages.flatMap(p => [p.title, p.text]).filter(Boolean).join('\n\n');
            preview({ title: book.title, content: body }, true);
          } catch { list.textContent = '未能读取这篇日记，请重新打开原稿。'; }
        });
      }
    } catch { list.textContent = '无法读取本机稿件，请检查浏览器的存储权限。'; }
  }
  $('import').onclick = $('importMore').onclick = importLocal;

  async function start() {
    const request = ++identity;
    try {
      const me = await api('auth/me');
      if (request !== identity) return;
      if (typeof me.loggedIn !== 'boolean' || (me.loggedIn && !me.user?.id)) throw Error('session');
      site.announceSession(me);
      if (!me.loggedIn || me.emailBindRequired) {
        $('whoami').textContent = '每天一篇，按日历回看和补写。登录后日记随账号保存，仅自己可见。';
        $('login').hidden = false;
        $('localGuest').hidden = me.loggedIn;
        return;
      }
      owner = me.user.id;
      $('account').textContent = me.user.username;
      const date = new URLSearchParams(location.search).get('date');
      await navigate(date || '');
      if (owner) scheduleMidnight();
    } catch {
      if (request === identity) site.sessionUnavailable(start, '暂时无法确认登录状态。');
    }
  }
  // Follow the server's Beijing calendar even if the tab stays open overnight.
  // Never move a writer's cursor or their words to a different day automatically.
  function scheduleMidnight() {
    const delay = 86400000 - (Date.now() + 8 * 3600000) % 86400000;
    midnight = setTimeout(() => {
      if (!owner) return;
      if (!document.hidden) recheck();
      scheduleMidnight();
    }, delay + 1000);
  }
  async function recheck() {
    const state = active;
    if (!owner || !state) return;
    const request = ++identity;
    const version = state.entry?.version;
    try {
      const result = await api('journal?date=' + state.date);
      if (request !== identity || state !== active || version !== state.entry?.version ||
          busy || panel.open || composing || state.conflict || state.saving) return;
      const dayChanged = state.today !== result.today;
      state.days = result.days;
      state.today = result.today;
      if (!dirty() && version !== result.entry?.version) {
        state.entry = result.entry;
        fill(state.entry);
        notice('已更新为账号里的最新内容。');
      }
      if (dayChanged) {
        renderDay();
        if (state.date !== state.today && $('notice').hidden) notice('新的一天开始了。点「今天」打开今天的日记。');
      } else renderCalendar();
    } catch { /* Account and version are checked again by the server before every save. */ }
  }
  addEventListener('wf-account-check', lock);
  addEventListener('online', () => {
    if (dirty() && !busy && !active.conflict) save();
    else recheck();
  });
  addEventListener('focus', recheck);
  addEventListener('beforeunload', event => {
    if (!dirty() && !active?.saving) return;
    remember();
    event.preventDefault();
    event.returnValue = '';
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && dirty() && !busy && !active.conflict) save();
  });
  addEventListener('pagehide', () => { $('journal').hidden = true; });
  addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  start();
})();
