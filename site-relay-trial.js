(() => {
  'use strict';

  const site = window.WF_SITE_CONFIG;
  const el = id => document.getElementById(id);
  const panel = el('trial');
  const field = el('trialText');
  const tools = el('trialTools');
  const next = el('trialNext');
  const hint = el('trialHint');
  const status = el('trialStatus');
  const transfer = 'wf_trial_login_v1';
  const refresh = el('trialRefresh');
  const keep = el('trialKeep');
  const stored = el('trialStored');
  const remove = el('trialRemove');
  const signIn = el('trialLogin');
  const options = el('trialOptions');
  const deviceKey = (owner, id) => 'wf_trial_kept_v1:' + owner + ':' + id;
  const paper = el('paper');
  const footer = el('bookEnd');
  let retry;
  const switchDraft = document.createElement('button');
  switchDraft.type = 'button';
  switchDraft.hidden = true;
  switchDraft.textContent = '切换另一份试写';
  tools.append(switchDraft);
  const key = (owner, id) => 'wf_trial_v1:' + owner + ':' + id;
  let current = null;
  let bindRequired = false;
  let checking = false;

  function read(name) {
    try { return JSON.parse(sessionStorage.getItem(name)); } catch { return null; }
  }
  function store(name, value) {
    try {
      if (value) sessionStorage.setItem(name, JSON.stringify(value));
      else sessionStorage.removeItem(name);
      return true;
    } catch { return false; }
  }
  function deviceCopy(owner, id) {
    if (!owner) return null;
    try {
      const value = JSON.parse(localStorage.getItem(deviceKey(owner, id)));
      return typeof value?.content === 'string' && value.content.trim() ? value : null;
    } catch { return null; }
  }
  function canUse(context) {
    return !!context && context === current && !checking && !context.busy && !context.complete &&
      !!context.owner && context.owner === site.currentAccount();
  }
  function checkCopy(context) {
    const fresh = deviceCopy(context.owner, context.story.id);
    if (fresh?.revision === context.kept?.revision) return true;
    context.kept = fresh;
    context.review = !!fresh && (field.value !== fresh.content || context.version !== fresh.version);
    problem(fresh ? '另一页已更新本机稿。你的输入还在。' : '另一页已移除本机稿。你的输入还在。');
    update();
    return false;
  }
  window.addEventListener('storage', event => {
    if (!canUse(current) || (event.key && event.key !== deviceKey(current.owner, current.story.id))) return;
    checkCopy(current);
  });
  function updateCopy(deleting = false) {
    const context = current;
    if (!canUse(context)) return;
    const { owner, story, kept } = context;
    if (!checkCopy(context) || context.review) return;
    const name = deviceKey(owner, story.id);
    try {
      if (deleting) {
        // The writing in the field and session is kept, even after removal.
        localStorage.removeItem(name);
        context.kept = null;
        status.textContent = '已从本机书房移除，试写仍留在此页。';
      } else {
        if (!field.value.trim()) return;
        const value = { ...snapshot(), title: story.title || kept?.title || '本机试写',
          savedAt: Date.now(), revision: crypto.randomUUID?.() || Date.now() + '-' + Math.random() };
        localStorage.setItem(name, JSON.stringify(value));
        context.kept = value;
        status.replaceChildren();
      }
      save();
      update();
    } catch { problem('本机存储不可用，请先复制试写。'); }
  }
  function carryGuestCopy(context, guest) {
    const { owner, story } = context;
    const copy = deviceCopy('guest', story.id);
    if (!copy || copy.content !== guest.content || copy.version !== guest.version || context.kept) return;
    try {
      localStorage.setItem(deviceKey(owner, story.id), JSON.stringify(copy));
      context.kept = copy;
      if (deviceCopy('guest', story.id)?.revision === copy.revision) localStorage.removeItem(deviceKey('guest', story.id));
    } catch { /* The original visitor copy remains intact when storage is unavailable. */ }
  }
  function fit() {
    if (panel.hidden) return;
    field.style.height = 'auto';
    field.style.height = field.scrollHeight + 'px';
  }
  function save() {
    if (!current?.owner || panel.hidden || current.busy || current.complete) return;
    const record = field.value || current.other ? { ...snapshot(), other: current.other } : null;
    current.unsaved = !store(key(current.owner, current.story.id), record) && !!record;
  }
  function snapshot() {
    return { content: field.value, version: current.version,
      start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection };
  }
  function action(label, run) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = run;
    status.append(' ', button);
  }
  function problem(message) {
    status.textContent = message;
    if (field.value) action('复制试写', async () => {
      const context = current;
      try {
        await navigator.clipboard.writeText(field.value);
        if (context === current) status.textContent = '已复制试写。';
      } catch {
        if (context !== current) return;
        field.focus();
        field.select();
        status.textContent = '已选中，请手动复制。';
      }
    });
  }
  function update() {
    if (!current) return;
    const { story, owner, busy, unsaved, pen, kept } = current;
    const locked = checking || !owner;
    if (!locked) clearTimeout(retry);
    const guest = owner === 'guest' || bindRequired;
    const changed = field.value && current.version !== story.trialVersion;
    const matches = kept && field.value === kept.content && current.version === kept.version;
    if (matches) current.review = false;
    const waiting = pen === 'held' && story.trialVersion && !changed;
    const canKeep = !!field.value.trim() && !matches;
    const checkOnly = waiting && !canKeep;
    const limit = story.relay?.limit || 12000;
    const over = field.value.replace(/\s+/g, '').length > limit;
    field.readOnly = busy || checking;
    switchDraft.disabled = busy || checking;
    switchDraft.hidden = !current.other;
    next.disabled = busy || locked || (over && !waiting) || !story.trialVersion ||
      !!current.complete || (checkOnly && !!current.probing) || !!(waiting && canKeep && current.review);
    next.hidden = !story.trialVersion;
    const saveLabel = kept ? '更新本机稿' : '留在本机';
    next.textContent = busy ? '接笔中…' : locked ? '确认账号中…' : changed ? '已读新一笔' :
      waiting ? (checkOnly ? (current.probing ? '查看中…' : '能接笔了吗') : saveLabel) :
      bindRequired ? '先绑定邮箱' : guest ? '登录 / 注册' : pen === 'mine' ? '继续写作' : '接笔续写';
    hint.textContent = unsaved && !matches ? '暂存失败，请先复制试写。' :
      changed && story.trialVersion ? '上文有更新，请重读后再接笔。' :
      current.review ? '请先查看另一页的本机稿。' :
      over && !waiting ? '请缩至 ' + limit.toLocaleString('zh-CN') + ' 字以内。' :
      matches ? '已留在「我的书房 · 本机」。' :
      kept && canKeep ? '最新改动只在本标签页。' :
      waiting && canKeep ? (guest ? '访客稿仅存本机，共用者可见。' : '有人正在写，你可以先留稿。') :
      waiting ? '有人正在写，可以先试写。' :
      !story.trialVersion ? '试写留在本标签页。' :
      pen === 'mine' ? '这一笔在你手里。' :
      guest ? '试写暂存本标签页，登录不占笔。' :
      '接笔存私人稿，' + (story.relay?.timeoutHours || 24) + ' 小时未同步让笔。';
    refresh.hidden = !waiting || checkOnly;
    keep.hidden = waiting || !kept || !canKeep;
    stored.hidden = !kept || matches;
    remove.hidden = !matches;
    signIn.hidden = !waiting || !guest || !!field.value;
    for (const button of options.children) button.disabled = !canUse(current);
    if (current.review) keep.disabled = true;
    if (current.probing) refresh.disabled = true;
    options.hidden = !Array.from(options.children).some(button => !button.hidden);
    if (locked && !checking && !retry && !tools.hidden) {
      const page = current;
      retry = setTimeout(() => {
        if (current !== page || page.owner) return;
        problem('暂时无法确认账号，试写尚未保存。');
        action('重试', () => {
          status.replaceChildren();
          window.dispatchEvent(new Event('wf-account-check'));
        });
      }, 8500);
    }
  }
  function restore(context, pending) {
    const { story, owner } = context;
    // An edition refresh must not adopt an unseen revision from a second tab.
    context.kept = pending ? pending.kept : deviceCopy(owner, story.id);
    context.review = !!pending?.review;
    let record = pending?.draft || (owner && (read(key(owner, story.id)) || context.kept));
    // A login in another tab or a shared link must never adopt a guest's text.
    const marker = read(transfer);
    if (owner && owner !== 'guest' && marker?.owner === owner && marker.id === story.id &&
        Date.now() - marker.at < 3600000 && location.hash === '#write') {
      store(transfer, null);
      const guestKey = key('guest', story.id);
      const guest = read(guestKey);
      if (guest?.content) {
        // The guest slot must never contain a signed-in author's writing.
        if (record?.content && record.content !== guest.content) {
          record = { ...guest, other: record };
          status.textContent = '已保留这个账号原来的试写。';
        } else if (!record?.content) record = { ...guest, other: record?.other };
        if (store(key(owner, story.id), record)) {
          store(guestKey, null);
          carryGuestCopy(context, guest);
        } else context.unsaved = true;
      }
    }
    function fill(draft) {
      context.version = draft?.version || story.trialVersion;
      context.other = draft?.other;
      field.value = draft?.content || '';
      field.setSelectionRange(draft?.start ?? field.value.length, draft?.end ?? field.value.length, draft?.direction);
      fit();
      update();
    }
    const returning = location.hash === '#write';
    panel.hidden = !story.trialVersion && !record?.content && !record?.other;
    tools.hidden = !record?.content && !record?.other && !returning;
    stored.onclick = () => {
      if (!canUse(context) || !context.kept) return;
      const other = field.value ? { ...snapshot(), other: context.other } : context.other;
      fill({ ...context.kept, other });
      status.replaceChildren();
      save();
      field.focus();
    };
    switchDraft.onclick = () => {
      if (context !== current || !context.other || context.busy) return;
      const before = snapshot();
      const after = context.other;
      // Keep additional trials in the same account, rotating one at a time.
      const drafts = [before];
      for (let older = after.other; older; older = older.other) drafts.unshift({ ...older, other: undefined });
      fill({ ...after, other: drafts.reduce((other, draft) => ({ ...draft, other }), null) });
      status.replaceChildren();
      save();
      field.focus();
    };
    fill(record);
    if (returning && owner) {
      history.replaceState(history.state, '', location.pathname + location.search);
      if (!panel.hidden) requestAnimationFrame(() => {
        if (current !== context) return;
        field.focus({ preventScroll: true });
        panel.scrollIntoView({ block: 'center' });
      });
    }
    if (!panel.hidden && !story.trialVersion) problem('请到站内查看最新正文。');
  }
  function open(story) {
    const owner = checking ? null : site.currentAccount();
    const pending = current?.story.id === story.id && current.owner === owner && !current.complete && !current.busy &&
      (field.value || current.other) ? { kept: current.kept, review: current.review, draft: { ...snapshot(), other: current.other } } : null;
    close();
    if (story.unavailable) {
      el('relayInvite').hidden = true;
      el('bookStatus').after(panel);
    } else if (panel.parentElement !== paper) paper.insertBefore(panel, footer);
    current = { owner, story, version: story.trialVersion, busy: false, pen: story.available ? 'open' : 'held' };
    restore(current, pending);
    if (pending) save();
    if (story.mine) announcePen('held');
    if (story.trialVersion && !story.available && owner && owner !== 'guest' && !bindRequired) checkPen(true);
  }
  function close() {
    clearTimeout(retry);
    retry = null;
    save();
    current = null;
    field.value = '';
    field.readOnly = false;
    status.replaceChildren();
    tools.hidden = panel.hidden = true;
  }
  function login() {
    const { owner, story } = current;
    save();
    if (current.unsaved || (owner === 'guest' && !store(transfer, { id: story.id, at: Date.now() }) && field.value)) {
      problem('浏览器无法暂存，请先复制再登录。');
      const link = document.createElement('a');
      link.href = './wf.html?next=' + encodeURIComponent('shelf.html?story=' + story.id + '#write');
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = '另开登录页';
      status.append(link);
      return;
    }
    location.assign('./wf.html?next=' + encodeURIComponent('shelf.html?story=' + story.id + '#write'));
  }
  function announcePen(pen) {
    current.pen = pen;
    window.dispatchEvent(new CustomEvent('wf-pen-state', { detail: { id: current.story.id, state: pen } }));
    if (pen === 'mine') tools.hidden = false;
    update();
  }
  function recheckEdition(page) {
    window.dispatchEvent(new CustomEvent('wf-edition-check', { detail: { id: page.story.id } }));
  }
  async function checkPen(quiet = false) {
    const page = current;
    if (!canUse(page) || !page.story.trialVersion || page.probing) return;
    page.probing = true;
    update();
    try {
      const url = site.getApiBases()[0] + '/wf/api/public/stories/' + encodeURIComponent(page.story.id) + '/pen';
      const response = await site.accountFetch(url, {
        credentials: page.owner === 'guest' ? 'omit' : 'include',
        cache: 'no-store', signal: AbortSignal.timeout(7000),
      });
      const data = await response.json();
      if (!canUse(page)) return;
      if (response.status === 404 || (response.ok && data.version !== page.story.trialVersion)) {
        recheckEdition(page);
        return;
      }
      if (!response.ok || !['open', 'held', 'mine'].includes(data.state)) throw Error();
      announcePen(data.state);
      if (!quiet) status.textContent = data.state === 'held' ? '这一笔还没写完。' :
        data.state === 'open' ? '现在可以接笔了。' : '可以回到自己的草稿了。';
    } catch {
      if (canUse(page) && !quiet) problem('暂时查不到，请稍后重试。');
    } finally {
      page.probing = false;
      if (page === current) update();
    }
  }
  async function start(useExisting = false) {
    const context = current;
    if (!context || next.disabled || context.owner !== site.currentAccount()) return;
    const { owner, story } = context;
    if (field.value && context.version !== story.trialVersion) {
      context.version = story.trialVersion;
      save();
      update();
      return;
    }
    if (context.pen === 'held') {
      if (field.value.trim() && (context.kept?.content !== field.value || context.kept?.version !== context.version))
        return updateCopy();
      return checkPen();
    }
    if (owner === 'guest' || bindRequired) return login();
    save();
    const content = useExisting ? '' : field.value;
    if (useExisting && context.unsaved) return problem('请先复制试写，再打开原稿。');
    context.busy = true;
    status.replaceChildren();
    update();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 16000);
    try {
      const response = await site.accountFetch(site.getApiBases()[0] + '/wf/api/projects/' +
        encodeURIComponent(story.id) + '/start-writing', {
        method: 'POST', credentials: 'include', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: story.trialVersion, content }),
      });
      const result = await response.json();
      if (current !== context || site.currentAccount() !== owner || checking) return;
      if (response.ok && result.ok) {
        const name = key(owner, story.id);
        if (!useExisting && content.trim() && result.draftVersion) {
          store('wf_trial_cursor_v1:' + owner + ':' + story.id, {
            version: result.draftVersion,
            start: field.selectionStart, end: field.selectionEnd, direction: field.selectionDirection,
          });
        }
        context.complete = true;
        if (!useExisting && read(name)?.content === content) store(name, context.other);
        if (!useExisting && context.kept?.content === content && context.kept?.version === context.version &&
            deviceCopy(owner, story.id)?.revision === context.kept.revision) {
          try { localStorage.removeItem(deviceKey(owner, story.id)); } catch { /* Keep the extra copy. */ }
        }
        location.assign('./wf.html?project=' + encodeURIComponent(story.id) + '&resume=1');
        return;
      }
      problem(result.error || '没有接到笔，请稍后重试。');
      if (result.code === 'PEN_BUSY') announcePen('held');
      if (result.code === 'KEEP_DRAFT') action('接笔打开原稿', () => start(true));
      if (result.code === 'READ_AGAIN') {
        context.busy = false;
        recheckEdition(context);
      }
      if (response.status === 401) action('重新登录', login);
    } catch (error) {
      if (current === context && !error.accountMismatch) problem('暂未确认接笔结果，可以重试。');
    } finally {
      clearTimeout(timer);
      context.busy = false;
      if (current === context) update();
    }
  }

  field.addEventListener('focus', () => { tools.hidden = false; update(); });
  field.addEventListener('input', () => {
    if (!current || current.busy) return;
    tools.hidden = false;
    status.replaceChildren();
    if (!field.value) current.version = current.story.trialVersion;
    fit();
    save();
    update();
  });
  field.addEventListener('blur', save);
  field.addEventListener('select', save);
  panel.querySelector('svg').addEventListener('click', () => field.focus());
  next.onclick = () => start();
  refresh.onclick = () => checkPen();
  keep.onclick = () => updateCopy();
  remove.onclick = () => updateCopy(true);
  signIn.onclick = () => { if (canUse(current)) login(); };
  window.addEventListener('resize', fit);
  window.addEventListener('hashchange', () => {
    if (location.hash !== '#write' || !current || panel.hidden) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    field.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'center' });
  });
  window.addEventListener('wf-account-check', () => {
    checking = true;
    save();
    update();
  });
  window.addEventListener('wf-session', event => {
    checking = false;
    if (retry) status.replaceChildren();
    clearTimeout(retry);
    retry = null;
    bindRequired = !!event.detail.emailBindRequired;
    if (!current) return;
    const owner = site.currentAccount();
    if (current.owner !== owner) {
      if (current.owner || !field.value) return open(current.story);
      // A fast reader can begin typing while the first session check is pending.
      current.owner = owner;
      if (read(key(owner, current.story.id))?.content || deviceCopy(owner, current.story.id)) {
        const typed = snapshot();
        const name = key(owner, current.story.id);
        current.other = read(name) || deviceCopy(owner, current.story.id);
        save();
        if (!current.unsaved) return open(current.story);
        field.value = typed.content;
        problem('暂存不可用，请复制新文字。');
      } else save();
      if (current.pen === 'held' && owner !== 'guest' && !bindRequired) checkPen(true);
    }
    update();
  });
  window.addEventListener('pagehide', () => { checking = true; });
  window.WF_RELAY_TRIAL = { open, close, checkPen };
})();
