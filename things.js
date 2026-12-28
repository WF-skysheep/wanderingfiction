(() => {
  'use strict';
  const site = window.WF_SITE_CONFIG;
  const api = site.getApiBases()[0] + '/wf/api/';
  const $ = id => document.getElementById(id);
  const collection = $('collection');
  const status = $('thingStatus');
  const editor = $('thingEditor');
  const detail = $('thingDetail');
  const note = $('editorNote');
  const file = $('thingFile');
  const fields = $('thingFields');
  const more = $('moreThings');
  const links = [...document.querySelectorAll('.thing-nav a')];
  const scopes = ['public', 'mine', 'drafts'];
  const text = (tag, value) => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };
  let scope, page, revision = 0, session, draft, photo, busy = false, dirty = false;
  async function request(path, body, open = false) {
    const options = { credentials: open ? 'omit' : 'include', cache: 'no-store', signal: AbortSignal.timeout(15000) };
    if (body) Object.assign(options, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const res = open ? await fetch(api + path, options) : await site.accountFetch(api + path, options);
    const data = await res.json().catch(() => null);
    if (!data || !res.ok) throw new Error(data?.error || '暂时无法完成，请重试。');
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
  async function load(append = false, notice = '') {
    const pass = ++revision;
    if (!append) {
      page = 0;
      collection.replaceChildren();
    }
    more.hidden = true;
    feedback(notice || '正在翻找…');
    const query = '?page=' + (page + 1) + (scope === 'public' ? '' : '&scope=' + scope);
    try {
      const data = await request('things' + query, null, scope === 'public');
      if (pass !== revision) return;
      page++;
      collection.append(...data.items.map(card));
      more.hidden = !data.hasMore;
      const empty = { public: '这里还没有物件。', mine: '还没有发表过记录。', drafts: '没有未发表的草稿。' };
      feedback(notice || (collection.childElementCount ? '' : empty[scope]));
    } catch (e) {
      if (pass === revision) feedback(explanation(e), () => load(append));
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
    img.hidden = $('clearPhoto').hidden = !src;
    $('choosePhoto').firstChild.nodeValue = src ? '更换照片' : '＋　添加照片';
    if (src) img.src = src;
    else img.removeAttribute('src');
  }
  function confirmAction(action) {
    const pending = Boolean(action);
    $('confirmation').hidden = !pending;
    $('editActions').hidden = fields.inert = pending;
    $('confirmPublish').hidden = action !== 'publish';
    $('confirmRemove').hidden = action !== 'remove';
    note.textContent = action === 'publish' ? '发表后，所有访客都能看到这条记录和署名。' :
      action === 'remove' ? '删除这份草稿和照片后无法恢复。' : '';
    if (pending) $('cancelAction').focus();
  }
  function edit(item) {
    draft = item || { id: crypto.randomUUID() };
    dirty = false;
    photo = undefined;
    $('editorTitle').textContent = item ? '编辑草稿' : '留下一件';
    $('thingLabel').value = item?.label || '';
    $('thingStory').value = item?.story || '';
    $('thingByline').value = item?.byline || '';
    $('removeThing').hidden = !item;
    file.value = '';
    preview(item?.photo ? urlFor(item) : '');
    confirmAction('');
    editor.showModal();
    editor.scrollTop = 0;
  }
  function block(lock) {
    busy = lock;
    for (const control of editor.querySelectorAll('button,input,textarea')) control.disabled = lock;
  }
  fields.oninput = () => { dirty = true; };
  $('clearPhoto').onclick = () => { dirty = true; photo = ''; preview(''); };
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
      dirty = true;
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
  async function submit(action) {
    if (busy) return;
    const payload = action !== 'remove' && values();
    if (action !== 'remove' && !payload) return;
    block(true);
    note.textContent = action === 'remove' ? '正在删除…' : '正在保存…';
    try {
      if (action !== 'remove' && (!draft.updatedAt || dirty)) {
        const saved = await request('things', payload);
        draft = saved.item;
        dirty = false;
        photo = undefined;
        $('removeThing').hidden = false;
      }
      if (action !== 'save') {
        await request('things/' + draft.id + '/' + action, { updatedAt: draft.updatedAt });
      }
      dirty = false;
      editor.close();
      go(action === 'publish' ? 'public' : 'drafts', {
        publish:'已公开发表。', save:'已存入私人草稿。', remove:'已删除草稿。',
      }[action]);
    } catch (e) {
      confirmAction('');
      note.textContent = explanation(e);
    } finally { block(false); }
  }
  function closeEditor() {
    if (busy) return;
    if (!$('confirmation').hidden) return confirmAction('');
    if (dirty && !window.confirm('放弃这次未保存的修改？')) return;
    editor.close();
  }
  $('closeThing').onclick = closeEditor;
  editor.oncancel = e => { e.preventDefault(); closeEditor(); };
  editor.onclose = () => {
    dirty = false;
    draft = photo = undefined;
    preview('');
    for (const field of fields.querySelectorAll('input,textarea')) field.value = '';
  };
  $('saveThing').onclick = () => submit('save');
  $('publishThing').onclick = () => { if (values()) confirmAction('publish'); };
  $('removeThing').onclick = () => confirmAction('remove');
  $('cancelAction').onclick = () => confirmAction('');
  $('confirmPublish').onclick = () => submit('publish');
  $('confirmRemove').onclick = () => submit('remove');
  window.addEventListener('beforeunload', e => {
    if (dirty || busy) { e.preventDefault(); e.returnValue = true; }
  });
  window.addEventListener('pagehide', () => {
    ++revision;
    collection.replaceChildren();
    detail.close();
  });
  window.addEventListener('pageshow', e => {
    if (e.persisted && scope === 'public') load();
  });
  window.addEventListener('wf-session-resumed', () => { if (scope && scope !== 'public') load(); });
  start();
})();
