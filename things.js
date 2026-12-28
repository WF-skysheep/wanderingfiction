(() => {
  'use strict';
  const site = window.WF_SITE_CONFIG;
  const api = site.getApiBases()[0] + '/wf/api/';
  const $ = id => document.getElementById(id);
  const collection = $('collection');
  const invitation = $('emptyInvitation');
  const status = $('thingStatus');
  const editor = $('thingEditor');
  const detail = $('thingDetail');
  const note = $('editorNote');
  const file = $('thingFile');
  const fields = $('thingFields');
  const more = $('moreThings');
  const device = $('deviceDrafts');
  const localState = $('localState');
  const recovery = window.WF_THING_DRAFTS;
  const links = [...document.querySelectorAll('.thing-nav a')];
  const scopes = ['public', 'mine', 'drafts'];
  const text = (tag, value) => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };
  let scope, page, revision = 0, session, draft, photo, busy = false, dirty = false, local;
  async function request(path, body, open = false) {
    const options = { credentials: open ? 'omit' : 'include', cache: 'no-store', signal: AbortSignal.timeout(15000) };
    if (body) Object.assign(options, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const res = open ? await fetch(api + path, options) : await site.accountFetch(api + path, options);
    const data = await res.json().catch(() => null);
    if (!data || !res.ok) throw Object.assign(new Error(data?.error || '暂时无法完成，请重试。'), { status: res.status });
    return data;
  }
  const explanation = e => e.name === 'TypeError' || e.name === 'TimeoutError' ? '连接中断，请保留此页并重试。' : e.message;
  function checkedIn() { return session?.loggedIn && !session.emailBindRequired; }
  function login(where) {
    const href = './wf.html?next=' + encodeURIComponent('things.html#' + where);
    if (location.hash === '#' + where) location.replace(href);
    else location.assign(href);
  }
  function feedback(message, retry) {
    status.textContent = message;
    if (retry) {
      const btn = text('button', '重试');
      btn.onclick = retry;
      status.append(btn);
    }
  }
  const urlFor = item => api + 'things/' + encodeURIComponent(item.id) + '/photo?v=' + encodeURIComponent(item.updatedAt);
  function metadata(item) {
    const stamp = new Date(item.updatedAt).toLocaleDateString('zh-CN', { year:'numeric',month:'2-digit',day:'2-digit', timeZone:'Asia/Shanghai' });
    return [item.sample ? '样例' : '', item.byline || '匿名', stamp].filter(Boolean).join('　·　');
  }
  function display(item, full = false) {
    const block = document.createElement('span');
    block.className = 'piece';
    if (item.photo) {
      const img = document.createElement('img');
      img.alt = item.label || '一张照片';
      if (!full) img.loading = 'lazy';
      img.onerror = () => { img.replaceWith(text('span', '照片暂时打不开')); };
      img.src = urlFor(item);
      block.append(img);
    } else if (item.sample && ['demo-ticket', 'demo-key', 'demo-stone'].includes(item.id)) {
      const art = document.createElement('span');
      art.className = 'object ' + item.id;
      art.setAttribute('aria-hidden', 'true');
      if (item.id === 'demo-ticket') art.innerHTML = '<span class="stub"><b>渡　船　票</b><i>江北码头　→　南岸</i><small>单程　　No. 0128</small></span>';
      block.append(art);
    }
    if (item.label) block.append(text('strong', item.label));
    if (item.story) block.append(text('span', item.story));
    return block;
  }
  function card(item) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'thing';
    button.append(display(item), text('small', metadata(item)));
    button.onclick = () => item.published ? read(item) : edit(item);
    return button;
  }
  function clearDevice() {
    device.hidden = true;
    device.querySelector('div').replaceChildren();
  }
  async function showDevice(pass) {
    const owner = site.currentAccount();
    if (!checkedIn() || owner !== session.user.id || scope !== 'drafts') return;
    const copies = await recovery.list(owner);
    if (pass !== revision || owner !== site.currentAccount() || !copies.length) return;
    for (const item of copies) {
      const row = document.createElement('button');
      row.type = 'button';
      const hasPhoto = item.newPhoto || (item.photo === undefined && item.basePhoto);
      const title = item.label.trim() || item.story.trim() || (hasPhoto ? '一张照片' : '未命名');
      const date = new Date(item.at).toLocaleString('zh-CN', {
        month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
      });
      row.append(text('span', title), text('small', date));
      row.onclick = async () => {
        row.disabled = true;
        try {
          const data = await recovery.read(owner, item.slot);
          if (!row.isConnected || scope !== 'drafts' || owner !== site.currentAccount()) return;
          if (!data) return load(false, '这条暂存已在别处更新，请重新查看。');
          edit({ id: data.id, updatedAt: data.updatedAt, photo: data.basePhoto }, data);
        } catch {
          if (row.isConnected && scope === 'drafts' && owner === site.currentAccount())
            feedback('本机暂存暂时打不开。', () => load());
        } finally { row.disabled = false; }
      };
      device.querySelector('div').append(row);
    }
    device.hidden = false;
  }
  async function load(append = false, notice = '') {
    const pass = ++revision;
    if (!append) {
      page = 0;
      invitation.hidden = true;
      collection.replaceChildren();
      clearDevice();
    }
    more.hidden = true;
    feedback(notice || '正在翻找…');
    if (!append && scope === 'drafts') {
      try { await showDevice(pass); }
      catch { notice = '无法读取本机暂存，以下仅显示账号草稿。'; }
      if (pass !== revision) return;
    }
    const query = '?page=' + (page + 1) + (scope === 'public' ? '' : '&scope=' + scope);
    try {
      const data = await request('things' + query, null, scope === 'public');
      if (pass !== revision) return;
      page++;
      collection.append(...data.items.map(card));
      more.hidden = !data.hasMore;
      invitation.hidden = scope !== 'public' || !!collection.childElementCount;
      const empty = { public: '', mine: '还没有发表过记录。', drafts: '没有未发表的草稿。' };
      feedback(notice || (collection.childElementCount || !device.hidden ? '' : empty[scope]));
    } catch (e) {
      if (pass === revision) feedback(scope === 'drafts' && !device.hidden ?
        '账号草稿暂时打不开，本机暂存仍可编辑。' : explanation(e), () => load(append));
    }
  }
  function show(next, message = '') {
    scope = next;
    for (const a of links) {
      if (a.dataset.scope === scope) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    load(false, message);
  }
  function go(next, message) {
    history.replaceState(null, '', location.pathname + '#' + next);
    show(next, message);
  }
  function navigate() {
    const target = location.hash.slice(1) || 'public';
    if (target !== 'public' && !session) return;
    if ((target === 'new' || scopes.includes(target) && target !== 'public') && !checkedIn()) return login(target);
    if (target === 'new') {
      go('public');
      edit();
    } else show(scopes.includes(target) ? target : 'public');
  }
  async function start() {
    if (!location.hash || location.hash === '#public') show('public');
    try {
      session = await request('auth/me');
      site.announceSession(session);
      if (location.hash && location.hash !== '#public') navigate();
    } catch {
      feedback('暂时无法确认登录状态。', start);
    }
  }
  more.onclick = () => load(true);
  window.addEventListener('hashchange', navigate);
  $('newThing').onclick = () => {
    if (!session) return feedback('暂时无法确认登录状态。', start);
    if (checkedIn()) edit();
    else login('new');
  };
  function read(item) {
    $('detailMeta').textContent = metadata(item);
    detail.querySelector('article').replaceChildren(display(item, true));
    $('detailNote').textContent = '';
    const withdraw = $('withdrawThing');
    withdraw.hidden = scope !== 'mine';
    withdraw.onclick = async () => {
      withdraw.disabled = true;
      try {
        await request('things/' + item.id + '/withdraw', { updatedAt: item.updatedAt });
        detail.close();
        go('drafts', '已撤回，只有你能看到。');
      } catch (e) {
        $('detailNote').textContent = explanation(e);
      } finally { withdraw.disabled = false; }
    };
    detail.showModal();
  }
  $('closeDetail').onclick = () => detail.close();
  detail.onclose = () => {
    detail.querySelector('article').replaceChildren();
    $('withdrawThing').onclick = null;
  };
  function preview(src) {
    const img = $('thingPreview');
    if (note.querySelector('#retryPhoto')) note.textContent = '';
    img.hidden = $('clearPhoto').hidden = !src;
    $('choosePhoto').firstChild.nodeValue = src ? '更换照片' : '＋　添加照片';
    if (src) img.src = src;
    else img.removeAttribute('src');
  }
  function confirmPublication() {
    const payload = values();
    if (!payload) return;
    const img = $('thingPreview');
    if ((payload.photo ?? draft.photo) && (!img.complete || !img.naturalWidth)) {
      note.textContent = '请先确认照片。';
      const retry = text('button', '重新载入');
      retry.id = 'retryPhoto';
      retry.type = 'button';
      retry.onclick = () => preview(photo ?? urlFor(draft));
      note.append(' ', retry);
      return;
    }
    confirmAction('publish');
  }
  function confirmAction(action) {
    const pending = Boolean(action);
    $('confirmation').hidden = !pending;
    $('editActions').hidden = fields.inert = pending;
    $('confirmPublish').hidden = action !== 'publish';
    $('confirmRemove').hidden = action !== 'remove';
    $('confirmDiscard').hidden = action !== 'discard';
    note.textContent = action === 'publish' ? '发表后，所有访客都能看到这条记录和署名。' :
      action === 'discard' ? (local?.stored ? '清除这份本机暂存？账号里的内容不变。' : '本次修改尚未保存，放弃后无法恢复。') :
      action === 'remove' ? '删除这份草稿和照片后无法恢复。' : '';
    if (pending) $('cancelAction').focus();
  }
  const homeHint = '已暂存在本机，尚未同步';
  function showSaved() {
    localState.textContent = homeHint;
    delete localState.dataset.error;
  }
  function rememberField(input) {
    if (!local || !fields.contains(input) || input.selectionStart == null) return;
    local.caret = { field: input.id, start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection };
  }
  fields.addEventListener('focusout', e => { if (dirty) rememberField(e.target); });
  function keep() {
    const state = local;
    if (!state || !dirty) return Promise.resolve(true);
    clearTimeout(state.timer);
    if (state.stored) return Promise.resolve(true);
    const count = state.count;
    if (state.pending && count === state.pendingAt) return state.pending;
    const value = {
      id: draft.id, updatedAt: draft.updatedAt, basePhoto: Boolean(draft.photo), photo,
      label: $('thingLabel').value, story: $('thingStory').value, byline: $('thingByline').value,
    };
    rememberField(document.activeElement);
    value.caret = state.caret;
    const empty = !value.updatedAt && !value.label && !value.story && !value.byline && !value.photo;
    state.pendingAt = count;
    state.pending = state.write(empty ? null : value).then(() => {
      state.hasRecord = !empty;
      if (state !== local || count !== state.count) return false;
      state.stored = true;
      if (empty) {
        dirty = false;
        localState.textContent = '';
        $('removeThing').hidden = true;
      } else showSaved();
      return true;
    }).catch(() => {
      if (state === local && count === state.count) {
        localState.dataset.error = 'true';
        localState.textContent = '本机暂存失败，请存入账号草稿后再离开。';
        state.pending = null;
      }
      return false;
    });
    return state.pending;
  }
  function changed() {
    if (!local || !editor.open) return;
    dirty = true;
    local.count++;
    local.stored = false;
    if (!localState.dataset.error) localState.textContent = '本机暂存中…';
    clearTimeout(local.timer);
    local.timer = setTimeout(keep, 300);
    $('removeThing').hidden = false;
    $('removeThing').textContent = '放弃修改';
  }
  function edit(item, copy) {
    if (editor.open || !checkedIn() || session.user.id !== site.currentAccount()) return;
    draft = item || { id: crypto.randomUUID() };
    dirty = !!copy;
    local = {
      count: 0, stored: !!copy, hasRecord: !!copy, caret: copy?.caret,
      write: recovery?.edit(session.user.id, copy) || (() => Promise.reject(Error())),
    };
    photo = copy?.photo;
    localState.textContent = '';
    delete localState.dataset.error;
    if (copy) showSaved();
    $('editorTitle').textContent = copy ? '本机暂存' : item ? '编辑草稿' : '留下一件';
    const content = copy || item;
    $('thingLabel').value = content?.label || '';
    $('thingStory').value = content?.story || '';
    $('thingByline').value = content?.byline || '';
    $('removeThing').hidden = !content;
    $('removeThing').textContent = copy ? '清除暂存' : '删除草稿';
    file.value = '';
    preview(photo ?? (item?.photo ? urlFor(item) : ''));
    confirmAction('');
    editor.showModal();
    editor.scrollTop = 0;
    if (copy?.caret && ['thingLabel', 'thingStory', 'thingByline'].includes(copy.caret.field)) {
      const input = $(copy.caret.field);
      input.focus({ preventScroll: true });
      input.setSelectionRange(copy.caret.start, copy.caret.end, copy.caret.direction);
      input.scrollIntoView({ block: 'nearest' });
    }
  }
  function block(lock) {
    busy = lock;
    for (const control of editor.querySelectorAll('button,input,textarea')) control.disabled = lock;
  }
  fields.oninput = event => { if (event.target !== file) changed(); };
  $('clearPhoto').onclick = () => { photo = ''; preview(''); changed(); };
  // Decode locally first. Only a resized, flattened JPEG is submitted.
  async function preparePhoto(source) {
    if (!['image/jpeg','image/png','image/webp'].includes(source.type) || source.size > 24 * 1024 * 1024)
      throw Error('请选择不超过 24 MB 的 JPG、PNG 或 WebP 照片。');
    const bitmap = await createImageBitmap(source).catch(() => null);
    if (!bitmap) throw Error('照片无法打开，请换一张。');
    try {
      const paper = document.createElement('canvas');
      const ctx = paper.getContext('2d', { alpha: false });
      for (const side of [1600,1280,960,720]) {
        const ratio = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
        paper.width = Math.max(1, Math.round(bitmap.width * ratio));
        paper.height = Math.max(1, Math.round(bitmap.height * ratio));
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, paper.width, paper.height);
        ctx.drawImage(bitmap, 0, 0, paper.width, paper.height);
        const jpeg = paper.toDataURL('image/jpeg', .84);
        if (jpeg.length <= 800 * 1024) return jpeg;
      }
      throw Error('照片仍然太大，请换一张。');
    } finally { bitmap.close(); }
  }
  file.onchange = async () => {
    const source = file.files[0];
    if (!source) return;
    note.textContent = '正在整理照片…';
    block(true);
    try {
      photo = await preparePhoto(source);
      preview(photo);
      changed();
      keep();
      note.textContent = '';
    } catch (e) { note.textContent = explanation(e); }
    finally { file.value = ''; block(false); }
  };
  function values() {
    const payload = {
      id: draft.id, updatedAt: draft.updatedAt, label: $('thingLabel').value.trim(),
      story: $('thingStory').value.trim(), byline: $('thingByline').value.trim(), photo,
    };
    if (!payload.label && !(photo === undefined ? draft.photo : photo)) {
      note.textContent = '请添加照片，或写下物件、一句话。';
      $('thingLabel').focus();
      return null;
    }
    return payload;
  }
  async function clearLocal() {
    if (!local) return true;
    clearTimeout(local.timer);
    local.count++;
    if (!local.hasRecord && !local.pending) {
      localState.textContent = '';
      return true;
    }
    try {
      await local.write(null);
      local.stored = local.hasRecord = false;
      local.pending = null;
      localState.textContent = '';
      return true;
    } catch { return false; }
  }
  async function discard() {
    if (busy || !local) return;
    block(true);
    const cleared = await clearLocal();
    block(false);
    dirty = false;
    editor.close();
    go('drafts', cleared ? '已放弃本机修改。' : '已关闭。请在私人草稿中确认本机暂存是否已清除。');
  }
  function conflictOption() {
    if (photo === undefined && draft.photo && !$('thingLabel').value.trim()) {
      note.append(' 请重新选择照片，或补上一句话再另存。');
      return;
    }
    const copy = text('button', photo === undefined && draft.photo ? '另存文字草稿' : '另存草稿');
    copy.type = 'button';
    copy.onclick = () => submit('copy');
    note.append(' ', copy);
  }
  async function submit(action) {
    if (busy) return;
    const payload = action !== 'remove' && values();
    if (action !== 'remove' && !payload) return;
    if (action === 'copy') {
      payload.id = local.copyId ||= crypto.randomUUID();
      delete payload.updatedAt;
    }
    if (dirty && action !== 'remove') keep();
    block(true);
    note.textContent = action === 'remove' ? '正在删除…' : '正在保存…';
    let cleared = true;
    try {
      if (action !== 'remove' && (!draft.updatedAt || dirty || action === 'copy')) {
        const saved = await request('things', payload);
        draft = saved.item;
        dirty = false;
        photo = undefined;
        cleared = await clearLocal();
        $('removeThing').textContent = '删除草稿';
        $('removeThing').hidden = false;
      }
      if (action === 'publish' || action === 'remove') {
        await request('things/' + draft.id + '/' + action, { updatedAt: draft.updatedAt });
        if (action === 'remove') cleared = await clearLocal();
      }
      dirty = false;
      editor.close();
      const result = {
        publish:'已公开发表。', save:'已存入私人草稿。', remove:'已删除草稿。',
        copy:'已另存为私人草稿，原记录不变。',
      }[action];
      go(action === 'publish' ? 'public' : 'drafts', result + (cleared ? '' : '本机暂存未能清除。'));
    } catch (e) {
      confirmAction('');
      if (dirty && [404, 409].includes(e.status) && action !== 'remove') {
        note.textContent = '原记录已变化，未覆盖。';
        conflictOption();
      } else if (!dirty && action === 'publish') {
        note.textContent = '未确认发表结果，请查看「我的发表」和「私人草稿」。';
      } else {
        const protectedHere = dirty && await keep();
        note.textContent = protectedHere && ['TypeError', 'TimeoutError'].includes(e.name) ?
          '账号保存未确认。联网后从「私人草稿」打开本机暂存再试。' : explanation(e);
      }
    } finally { block(false); }
  }
  async function closeEditor() {
    if (busy) return;
    if (!$('confirmation').hidden) return confirmAction('');
    if (dirty) {
      block(true);
      const stored = await keep();
      block(false);
      if (!stored) return confirmAction('discard');
    }
    const kept = dirty;
    editor.close();
    if (kept && scope === 'drafts') load(false, '已留在本机。');
    else if (kept) {
      feedback('已留在本机。');
      const recover = text('button', '查看私人草稿');
      recover.onclick = () => go('drafts');
      status.append(recover);
    }
  }
  $('closeThing').onclick = closeEditor;
  editor.oncancel = e => { e.preventDefault(); closeEditor(); };
  editor.onclose = () => {
    if (editor.open) return;
    clearTimeout(local?.timer);
    local = null;
    dirty = false;
    draft = photo = undefined;
    preview('');
    localState.textContent = note.textContent = '';
    for (const field of fields.querySelectorAll('input,textarea')) field.value = '';
  };
  $('saveThing').onclick = () => submit('save');
  $('publishThing').onclick = confirmPublication;
  $('removeThing').onclick = () => confirmAction(dirty || !draft.updatedAt ? 'discard' : 'remove');
  $('cancelAction').onclick = () => confirmAction('');
  $('confirmPublish').onclick = () => submit('publish');
  $('confirmRemove').onclick = () => submit('remove');
  $('confirmDiscard').onclick = discard;
  window.addEventListener('visibilitychange', () => { if (document.hidden && dirty) keep(); });
  window.addEventListener('beforeunload', e => {
    if (dirty && !local?.stored) keep();
    if (busy || (dirty && !local?.stored)) { e.preventDefault(); e.returnValue = true; }
  });
  window.addEventListener('pagehide', () => {
    ++revision;
    collection.replaceChildren();
    clearDevice();
    detail.close();
  });
  window.addEventListener('pageshow', e => {
    if (e.persisted && scope === 'public') load();
  });
  window.addEventListener('online', () => {
    if (!session) start();
    else if (!editor.open && scope === 'drafts' && status.querySelector('button')) load();
  });
  window.addEventListener('wf-session-resumed', () => { if (scope && scope !== 'public') load(); });
  start();
})();
