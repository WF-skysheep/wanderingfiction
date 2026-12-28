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
    const { story, owner, busy, unsaved } = current;
    const locked = checking || !owner;
    if (!locked) clearTimeout(retry);
    const guest = owner === 'guest' || bindRequired;
    const changed = field.value && current.version !== story.trialVersion;
    const limit = story.relay?.limit || 12000;
    const over = field.value.replace(/\s+/g, '').length > limit;
    field.readOnly = busy || checking;
    switchDraft.disabled = busy || checking;
    switchDraft.hidden = !current.other;
    next.disabled = busy || locked || over || !story.trialVersion || !!current.complete;
    next.hidden = !story.trialVersion;
    next.textContent = busy ? '接笔中…' : locked ? '确认账号中…' : changed ? '已读新一笔' :
      bindRequired ? '先绑定邮箱' : guest ? '登录 / 注册' : '接笔续写';
    hint.textContent = over ? '请缩至 ' + limit.toLocaleString('zh-CN') + ' 字以内。' :
      unsaved ? '暂存失败，请先复制试写。' : !story.trialVersion ? '试写留在本标签页。' :
      changed ? '上文有更新，请重读后再接笔。' :
      !story.available ? '有人执笔中，可在本页试写。' :
      guest ? '试写暂存本标签页，登录不占笔。' :
      '接笔存私人稿，' + (story.relay?.timeoutHours || 24) + ' 小时未同步让笔。';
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
  function restore(context) {
    const { story, owner } = context;
    let record = owner && read(key(owner, story.id));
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
        if (store(key(owner, story.id), record)) store(guestKey, null);
        else context.unsaved = true;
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
    close();
    if (story.unavailable) {
      el('relayInvite').hidden = true;
      el('bookStatus').after(panel);
    } else if (panel.parentElement !== paper) paper.insertBefore(panel, footer);
    const owner = checking ? null : site.currentAccount();
    current = { owner, story, version: story.trialVersion, busy: false };
    restore(current);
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
        location.assign('./wf.html?project=' + encodeURIComponent(story.id) + '&resume=1');
        return;
      }
      problem(result.error || '没有接到笔，请稍后重试。');
      if (result.code === 'KEEP_DRAFT') action('接笔打开原稿', () => start(true));
      if (result.code === 'READ_AGAIN' && !context.unsaved) action('重读上文', () => location.reload());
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
  window.addEventListener('resize', fit);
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
      if (read(key(owner, current.story.id))?.content) {
        const typed = snapshot();
        const name = key(owner, current.story.id);
        current.other = read(name);
        save();
        if (!current.unsaved) return open(current.story);
        field.value = typed.content;
        problem('暂存不可用，请复制新文字。');
      } else save();
    }
    update();
  });
  window.addEventListener('pagehide', () => { checking = true; });
  window.WF_RELAY_TRIAL = { open, close };
})();
