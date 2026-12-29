(() => {
  'use strict';

  // The library lives in this browser. No text, byline or reading position goes to the API.
  const site = window.WF_SITE_CONFIG;
  const archive = window.WF_STUDIO_ARCHIVE;
  const $ = id => document.getElementById(id);
  const drawer = $('drawer');
  const text = $('text');
  const fields = Array.from(document.querySelectorAll('[data-field]'));
  const kinds = { note: '灵感', journal: '日记', book: '稿件' };
  const panels = {
    compactShelf: '写作工具',
    library: '我的稿件', chapters: '章节', materials: '素材', history: '版本记录', relay: '发起接力',
    review: '查看旧稿', omit: '移除当前章', options: '排版与导出', trash: '删除稿件', importReview: '导入稿件',
  };
  const uid = () => crypto.randomUUID();
  const count = archive.count;
  const when = time => new Date(time).toLocaleString('zh-CN', { hour12: false });
  const local = (key, value) => {
    try { localStorage.setItem(key, value); } catch { /* IndexedDB is the source of truth. */ }
  };
  let owner, database, book, selectedVersion, directory = [];
  let pending = false, saving, conflict = false, saveTimer, selectionTimer, identity = 0;
  let blocked = false, dirty = false, sync, refreshing, removing = false;
  const accountCopy = kind => sync && kind !== 'journal' ? { cloud:{ version:null } } : {};
  const active = () => book.pages[book.active];
  const lastKey = () => 'wf_studio_last_v1:' + owner;
  const listKey = () => 'wf_studio_index_v1:' + owner;
  const fallbackKey = () => 'wf_studio_rescue_v1:' + owner + ':' + book.id;
  const workUrl = id => './studio.html?id=' + encodeURIComponent(id);
  const itemKey = () => [owner, book.id];
  const historyRange = (id = book.id) => IDBKeyRange.bound([owner, id, 0], [owner, id, Number.MAX_SAFE_INTEGER]);

  function blank(kind) {
    return {
      owner, id: uid(), kind, ...accountCopy(kind), title: kind === 'journal' ? new Date().toLocaleDateString('zh-CN') : '', author: '', goal: 0, updatedAt: 0, revision: 0, snapshot: 0,
      active: 0, pages: [{ title: '', text: '', words: 0 }], materials: {},
    };
  }
  function summary(draft) {
    return {
      id: draft.id, kind: draft.kind,
      title: draft.title.trim() || ('未命名' + kinds[draft.kind]),
      updatedAt: draft.updatedAt, words: draft.pages.reduce((sum, p) => sum + p.words, 0),
      chapters: draft.pages.length,
      ...(draft.cloud && { cloud:true, version:draft.cloud.version, pending:Boolean(draft.cloud.pending) }),
    };
  }
  function openDatabase() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('wf_studio_v1', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('works', { keyPath: ['owner', 'id'] });
        req.result.createObjectStore('index', { keyPath: ['owner', 'id'] });
        req.result.createObjectStore('versions', { keyPath: ['owner', 'id', 'at'] });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(Error('数据库正在升级'));
    });
  }
  function read(store, method, key) {
    return new Promise((resolve, reject) => {
      const req = database.transaction(store).objectStore(store)[method](key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function loadDirectory() {
    // Composite keys prevent fetching even the titles of other accounts.
    const records = await read('index', 'getAll', IDBKeyRange.bound([owner, ''], [owner, '\uffff']));
    directory = (sync ? sync.merge(records) : records).sort((a, b) => b.updatedAt - a.updatedAt);
    local(listKey(), JSON.stringify(directory.slice(0, 12).map(({ owner: ignored, ...row }) => row)));
  }
  function commit(draft, label, remove = false, edited = true) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction(['works', 'index', 'versions'], 'readwrite');
      const works = tx.objectStore('works');
      const versions = tx.objectStore('versions');
      const request = works.get([draft.owner, draft.id]);
      let outdated = false;
      request.onsuccess = () => {
        // Never overwrite another tab's later edits or resurrect a deleted work.
        if ((request.result?.revision || 0) !== draft.revision) {
          outdated = true;
          tx.abort();
          return;
        }
        if (remove) {
          works.delete([owner, draft.id]);
          tx.objectStore('index').delete([owner, draft.id]);
          versions.delete(historyRange(draft.id));
          return;
        }
        // Merge acknowledgements that arrived after this editor cloned its state.
        if (request.result?.cloud) {
          draft.cloud = request.result.cloud;
          draft.syncedVersions = request.result.syncedVersions;
        }
        if (draft.cloud && (edited || label)) {
          draft.cloud.pending = uid();
          draft.cloud.label = label;
        }
        draft.revision++;
        if (label) {
          draft.snapshot = Math.max(Date.now(), draft.snapshot + 1);
          const { labels, ...copy } = draft;
          versions.add({ owner, id: draft.id, at: draft.snapshot, label, draft: copy });
          draft.labels = { ...labels, [draft.snapshot]: label };
        }
        works.put(draft);
        tx.objectStore('index').put({ owner, ...summary(draft) });
      };
      tx.oncomplete = () => {
        if (!remove && draft.cloud?.pending) sync?.schedule(draft.id);
        resolve(draft);
      };
      tx.onabort = () => reject(outdated ? Error('conflict') : tx.error);
    });
  }

  // Only a pending write needs an emergency copy. The tab copy is checked against
  // its exact owner, work and revision before recovery; never replace newer edits.
  function rescue() {
    if (!book || !(pending || saving)) return;
    try { sessionStorage.setItem(fallbackKey(), JSON.stringify(book)); } catch { /* Keep the export action available. */ }
  }
  function clearRescue() {
    try { sessionStorage.removeItem(fallbackKey()); } catch { /* Storage may be disabled. */ }
  }
  function warn(error) {
    conflict = error?.message === 'conflict';
    blocked = true;
    rescue();
    $('warning').hidden = false;
    $('warning').querySelector('span').textContent = conflict
      ? '另一页改动了这份稿件。可把本页内容另存一份。'
      : '没有写入本机。文字还在本页，请先导出备份。';
    $('rescue').textContent = conflict ? '另存为副本' : '重试保存';
    $('saved').textContent = '未保存';
  }
  function status() {
    if (blocked || !book) return;
    const error = sync?.errors.get(book.id);
    const clash = error === 'STUDIO_CHANGED';
    const waiting = book.cloud?.pending;
    const localOnly = !book.cloud;
    const legacy = localOnly && sync && book.kind !== 'journal';
    const retry = $('syncWarning');
    let hint = '';
    if (book.cloud && !sync) hint = '请先完成邮箱绑定，重新打开后同步。';
    else if (clash) hint = '另一台设备已修改或删除这份稿件。本机内容已保留，可另存副本，账号原稿不变。';
    else if (error === 'large') hint = '单份稿件超过 4 MB，仅存本机。请导出备份或分稿保存。';
    else if (waiting && (!navigator.onLine || error)) hint = '已存本机，联网后会再试。换设备前请等到「已存账号」。';
    else if (error) hint = '无法连接账号，请联网后重试。';
    else if (sync?.unavailable) hint = '暂时无法读取账号中的最新稿件，当前显示本机缓存。';
    else if (sync?.errors.size) hint = '其他稿件尚未同步，可在「稿件」中查看。';
    retry.hidden = !hint;
    retry.querySelector('span').textContent = hint;
    $('keepCopy').hidden = !clash;
    $('trySync').hidden = !sync || clash || error === 'large';
    const state = book.cloud ? (waiting ? error || !navigator.onLine ? '待同步' : '同步中…' : '✓ 已存账号')
      : navigator.onLine ? '✓ 已存本机' : '离线 · 已存本机';
    $('saved').textContent = pending || saving ? '保存中…' : book.revision ? state : '未落笔';
    $('saved').title = book.revision ? (localOnly ? '本机' : '账号私稿') + ' · ' + when(book.updatedAt) : '开始写作后自动保存';
    $('privacy').textContent = !localOnly ? '仅自己可见' : legacy ? '存到账号' : owner === 'guest' ? '访客 · 本机' : '仅存本机';
    $('privacy').title = localOnly ? '仅保存在此浏览器' : '随账号同步，在其他设备登录同一账号即可打开';
    $('scope').textContent = !localOnly
      ? '自动保存到账号，仅自己可见。换设备登录同一账号即可继续。账号保留最近 10 个版本，本机也会缓存稿件。'
      : legacy
        ? '这份旧稿只在当前浏览器。点「存到账号」后，当前内容和今后的修改会随账号同步，原有历史版本仍留在本机。'
        : book.kind === 'journal' ? '这是旧版本机日记。可在「私人日记」中按日期导入当前账号的旧日记。'
          : '仅存当前浏览器，清理网站数据会丢失。登录后新稿会自动同步。已有访客稿请先导出完整备份，登录后再导入。';
    $('studioLogin').hidden = Boolean(sync) || book.kind === 'journal';
    $('enroll').hidden = !(legacy && book.revision);
    $('syncNow').hidden = localOnly || !sync || clash;
    $('deleteScope').textContent = (localOnly ? '从本机删除' : '从账号和同步设备删除') + '这份稿件的正文、素材和全部版本，无法恢复。';
  }
  function updateCount() {
    const words = summary(book).words;
    $('startRelay').hidden = book.kind !== 'book' || !active().words;
    $('words').textContent = words.toLocaleString('zh-CN') +
      (book.goal > 0 ? ' / ' + book.goal.toLocaleString('zh-CN') : '') + ' 字';
    updateDeskStats(words);
  }
  async function save(label = '') {
    clearTimeout(saveTimer);
    while (saving) await saving;
    if (blocked || !book) return false;
    if ((!pending && !label) || !book.updatedAt) return true;
    const snapshot = structuredClone(book), edited = dirty;
    dirty = false;
    const hasProse = snapshot.pages.some(page => page.words);
    const edition = label || (hasProse && !snapshot.snapshot ? '初稿' :
      snapshot.snapshot && snapshot.updatedAt - snapshot.snapshot >= 600000 ? '自动保存' : '');
    pending = false;
    saving = (async () => {
      try {
        const saved = await commit(snapshot, edition, false, edited);
        if (saved.cloud) {
          book.cloud = saved.cloud;
          book.syncedVersions = saved.syncedVersions;
        }
        book.revision = saved.revision;
        book.snapshot = saved.snapshot;
        book.labels = saved.labels;
        if (!pending) clearRescue();
        local(lastKey(), saved.id);
        if (label && saved.cloud && sync) sync.flush(saved.id);
        await loadDirectory();
        if (saved.kind === 'note' && notes.get(saved.id)?.updatedAt !== saved.updatedAt) {
          notes.set(saved.id, saved);
          showNotes();
        }
      } catch (error) {
        dirty ||= edited;
        pending = true;
        warn(error);
      }
    })();
    await saving;
    saving = null;
    status();
    if (pending && !blocked) return save();
    return !blocked;
  }
  function edit() {
    if (!book.updatedAt) history.replaceState(null, '', workUrl(book.id));
    book.updatedAt = Date.now();
    dirty = pending = true;
    updateCount();
    status();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => save(), 240);
  }
  function position() {
    if (!book || !book.updatedAt || $('studio').hidden) return;
    const page = active();
    if (page.start === text.selectionStart && page.end === text.selectionEnd && page.scroll === text.scrollTop &&
        page.direction === text.selectionDirection) return;
    page.start = text.selectionStart;
    page.end = text.selectionEnd;
    page.direction = text.selectionDirection;
    page.scroll = text.scrollTop;
    pending = true;
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => save(), 430);
  }
  function renderPage() {
    const page = active();
    $('chapter').hidden = book.kind !== 'book' && book.pages.length === 1 && !page.title && !page.heading;
    $('chapter').placeholder = '第 ' + (book.active + 1) + ' 章';
    $('chapter').value = page.title;
    text.placeholder = { book: '写下第一句…', note: prompts[categoryOf(book)], journal: '今天，' }[book.kind];
    text.value = page.text;
    text.setSelectionRange(page.start ?? page.text.length, page.end ?? page.text.length, page.direction || 'none');
    text.scrollTop = page.scroll || 0;
    if (book.kind === 'book') {
      $('chapterMemo').value = page.memo || '';
      renderContents();
    }
    updateCount();
  }
  function render() {
    setupDesk();
    $('title').value = book.title;
    $('title').placeholder = { book: '书名', note: '标题可以稍后再想', journal: new Date().toLocaleDateString('zh-CN') }[book.kind];
    $('author').value = book.author;
    $('goal').value = book.goal || '';
    for (const field of fields) field.value = book.materials[field.dataset.field] || '';
    renderPage();
    status();
  }
  text.addEventListener('input', () => {
    active().text = text.value;
    active().words = count(text.value);
    edit();
    position();
  });
  for (const name of ['select', 'keyup', 'pointerup', 'scroll', 'blur', 'selectionchange']) {
    text.addEventListener(name, position);
  }
  for (const key of ['title', 'author', 'chapter', 'goal']) {
    $(key).oninput = () => {
      if (key === 'chapter') active().title = $('chapter').value;
      else if (key === 'goal') book.goal = Math.max(0, Math.min(99999999, Math.floor(Number($('goal').value) || 0)));
      else book[key] = $(key).value;
      edit();
      if (key === 'chapter') revealChapter();
    };
  }
  for (const input of fields) {
    input.oninput = () => { book.materials[input.dataset.field] = input.value; edit(); };
  }
  for (const key of ['title', 'chapter']) $(key).onkeydown = event => {
    if (!event.isComposing && event.key === 'Enter') {
      event.preventDefault();
      text.focus();
    }
  };

  // The rail shares the editor's draft, save queue and owner-scoped database.
  // Note excerpts live in memory only. Never copy a first line into the localStorage index.
  const notes = new Map();
  const prompts = {
    随记: '记下一句话、一个念头，或一个还没有结局的开头…',
    人物: '他最想得到什么？又有什么不肯告诉别人？',
    场景: '先写下这个地方的一种声音或气味…',
    对白: '「你怎么知道我今天会回来？」',
    情节: '原本会发生什么？哪件小事改变了它？',
  };
  const categoryOf = note => archive.categories.includes(note.category) ? note.category : '随记';
  const formatDate = new Intl.DateTimeFormat('zh-CN', { month:'long', day:'numeric' });
  const clockTime = new Intl.DateTimeFormat('zh-CN', { hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
  function noteDate(ms) {
    const day = new Date(ms), today = new Date();
    if (day.toDateString() === today.toDateString()) return '今天 ' + clockTime.format(day);
    return day.getFullYear() === today.getFullYear() ? formatDate.format(day) : day.toLocaleDateString('zh-CN');
  }
  const isHere = () => !$('studio').hidden && owner === site.currentAccount();
  let noteLoad = 0, messageTimer, previewNote, quickDirty = false, finishing = false;
  function message(value) {
    clearTimeout(messageTimer);
    $('deskMessage').hidden = false;
    $('deskMessage').textContent = value;
    messageTimer = setTimeout(() => { $('deskMessage').hidden = true; }, 3800);
  }
  function ideaError(value = '') {
    $('ideaError').textContent = value;
    $('ideaError').hidden = !value;
  }
  function updateDeskStats(words) {
    const chapter = active();
    if (book.kind === 'note') {
      $('makeBook').disabled = !words;
      $('nextIdea').disabled = !(words || book.title.trim());
      $('noteTime').textContent = formatDate.format(book.updatedAt || Date.now()) + (book.updatedAt ? ' · 编辑中' : ' · 新笔记');
      return;
    }
    if (book.kind !== 'book') return;
    const item = $('chapterList').children[book.active];
    if (item) {
      item.querySelector('strong').textContent = chapterName(chapter, book.active);
      item.querySelector('small').textContent = chapter.words.toLocaleString('zh-CN') + ' 字';
    }
    $('chapterStats').textContent = (chapter.volume ? '本卷 ' : '本章 ') + chapter.words.toLocaleString('zh-CN') + ' 字';
    const bar = $('goalProgress');
    bar.hidden = !book.goal;
    if (book.goal) {
      bar.max = book.goal;
      bar.value = Math.min(words, book.goal);
    }
    $('goalText').textContent = !book.goal ? '设置字数目标' : words >= book.goal ? '已达目标' :
      '还差 ' + (book.goal - words).toLocaleString('zh-CN') + ' 字';
  }
  $('goalControl').onclick = () => {
    openPanel('options');
    $('goal').focus();
    $('goal').select();
  };
  function addLine(parent, tag, value) {
    const child = document.createElement(tag);
    child.textContent = value;
    parent.append(child);
    return child;
  }
  function renderContents() {
    const list = $('chapterList');
    const previous = list.scrollTop;
    const volumes = book.pages.filter(page => page.volume).length;
    $('chapterCount').textContent = volumes ? volumes + ' 卷 · ' + (book.pages.length - volumes) + ' 章' : '共 ' + book.pages.length + ' 章';
    list.replaceChildren();
    book.pages.forEach((page, index) => {
      const btn = document.createElement('button');
      if (index === book.active) btn.setAttribute('aria-current', 'true');
      addLine(btn, 'span', page.volume ? '卷' : String(index + 1).padStart(2, '0'));
      addLine(btn, 'strong', chapterName(page, index));
      addLine(btn, 'small', page.words.toLocaleString('zh-CN') + ' 字');
      btn.onclick = () => {
        if (book.active !== index) {
          position();
          book.active = index;
          pending = true;
          renderPage();
          save();
        }
        if (drawer.open) drawer.close();
        text.focus({ preventScroll: true });
      };
      list.append(btn);
    });
    list.scrollTop = previous;
    revealChapter();
  }
  function revealChapter() {
    if (book?.kind !== 'book') return;
    const list = $('chapterList'), row = list.children[book.active];
    if (!row || !list.clientHeight) return;
    const box = list.getBoundingClientRect(), rect = row.getBoundingClientRect();
    if (rect.top < box.top) list.scrollTop += rect.top - box.top;
    else if (rect.bottom > box.bottom) list.scrollTop += rect.bottom - box.bottom;
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(revealChapter).observe($('chapterList'));
  $('chapterMemo').oninput = () => {
    active().memo = $('chapterMemo').value;
    edit();
  };
  $('newChapter').onclick = () => appendSection(false, true);
  function showIdeaPane(id) {
    for (const pane of ['ideaLibrary', 'ideaPreview', 'quickCapture']) $(pane).hidden = pane !== id;
    ideaError();
    if (id !== 'ideaPreview') previewNote = null;
  }
  function showRail(ideas, mobile = false) {
    $('showIdeas').setAttribute('aria-pressed', String(ideas));
    $('showContents').setAttribute('aria-pressed', String(!ideas));
    $('contents').hidden = ideas;
    $('ideas').hidden = !ideas;
    if (mobile) {
      panels.compactShelf = book.kind === 'note' ? '灵感笔记' : '写作工具';
      openPanel('compactShelf');
    }
    if (ideas) {
      showIdeaPane('ideaLibrary');
      loadNotes();
    } else revealChapter();
  }
  function restoreRail() {
    if ($('compactShelf').contains($('deskRail'))) $('workArea').prepend($('deskRail'));
  }
  $('mobileNotes').onclick = $('mobileIdeas').onclick = () => showRail(true, true);
  $('mobileChapters').onclick = () => showRail(false, true);
  $('showIdeas').onclick = () => showRail(true);
  $('showContents').onclick = () => showRail(false);
  for (const back of document.querySelectorAll('.return-list')) back.onclick = () => showIdeaPane('ideaLibrary');

  function updateCategory() {
    for (const button of $('categories').children) {
      button.setAttribute('aria-pressed', String(button.textContent === categoryOf(book)));
    }
    text.placeholder = prompts[categoryOf(book)];
  }
  for (const label of archive.categories) {
    $('ideaFilter').add(new Option(label, label));
    const chip = addLine($('categories'), 'button', label);
    chip.onclick = () => {
      if (categoryOf(book) !== label) {
        book.category = label;
        if (book.updatedAt) edit();
        updateCategory();
      }
      text.focus({ preventScroll: true });
    };
  }
  function setupDesk() {
    document.documentElement.dataset.kind = book.kind;
    const name = {book:'独自写作', note:'灵感笔记', journal:'本机日记'}[book.kind];
    document.title = name + ' · 流浪小说';
    $('deskName').textContent = name;
    $('legacyChapters').hidden = book.kind === 'book' || (book.kind === 'note' && book.pages.length === 1);
    $('openMaterials').hidden = book.kind === 'note';
    $('deskRail').hidden = book.kind === 'journal';
    $('title').setAttribute('aria-label', book.kind === 'note' ? '笔记标题' : '稿件标题');
    if (book.kind === 'note') updateCategory();
    showRail(book.kind === 'note');
  }

  async function loadNotes() {
    const token = ++noteLoad;
    if (!database) return ideaError('暂时无法读取本机笔记。');
    try {
      await loadDirectory();
      if (token !== noteLoad || !isHere()) return;
      const ids = directory.filter(item => item.kind === 'note').map(item => item.id);
      // Fetch only notes whose revision changed. Limit parallel body downloads.
      const drafts = [];
      const queue = ids.values();
      await Promise.all(Array.from({ length:Math.min(5, ids.length) }, async () => {
        for (const id of queue) {
          if (token !== noteLoad || !isHere()) return;
          if (id === book.id) drafts.push(book);
          else drafts.push(sync ? await sync.open(id) : await read('works', 'get', [owner, id]));
        }
      }));
      if (token !== noteLoad || !isHere()) return;
      notes.clear();
      for (const draft of drafts) if (draft?.kind === 'note') notes.set(draft.id, draft);
      showNotes();
      status();
    } catch {
      if (token === noteLoad) ideaError('暂时无法读取笔记，请重新打开。');
    }
  }
  function noteText(note) {
    return note.pages.map(page => [page.title, page.text].filter(Boolean).join('\n')).join('\n\n');
  }
  function showNotes() {
    const list = $('ideaList');
    const scroll = list.scrollTop;
    const query = $('ideaSearch').value.trim().toLowerCase(), category = $('ideaFilter').value;
    const matches = Array.from(notes.values()).filter(note => {
      if (category && categoryOf(note) !== category) return false;
      return !query || note.title.toLowerCase().includes(query) ||
        note.pages.some(p => p.text.toLowerCase().includes(query) || p.title.toLowerCase().includes(query));
    }).sort((a, b) => b.updatedAt - a.updatedAt);
    $('ideaCount').textContent = (category || query ? '找到 ' : '共 ') + matches.length + ' 条';
    list.replaceChildren();
    if (!matches.length) {
      if (query || category) {
        addLine(list, 'p', '没有匹配的笔记。');
        addLine(list, 'button', '清空筛选').onclick = () => {
          $('ideaSearch').value = $('ideaFilter').value = '';
          showNotes();
        };
      } else {
        addLine(list, 'h3', '还没有灵感笔记');
        addLine(list, 'p', book.kind === 'book' ? '点「记一条」随手记下想法。选中正文，还能把这段话摘出来。' :
          '写下的片段会按时间留在这里。在「独自写作」里，也能随时翻看和使用。');
      }
      return;
    }
    for (const note of matches) {
      const reading = book.kind === 'note';
      const item = document.createElement(reading ? 'a' : 'button');
      if (reading) item.href = workUrl(note.id);
      if (book.id === note.id) item.setAttribute('aria-current', 'true');
      const excerpt = note.pages.find(page => page.words)?.text.trim() || '';
      const title = note.title.trim();
      addLine(item, 'small', categoryOf(note) + '　' + noteDate(note.updatedAt) + (note.cloud?.pending ? ' · 待同步' : ''));
      addLine(item, 'strong', title || excerpt.slice(0, 96) || '无题');
      if (title && excerpt) addLine(item, 'span', excerpt.slice(0, 120));
      if (!reading) item.onclick = () => {
        showIdeaPane('ideaPreview');
        previewNote = note;
        $('ideaPreview').querySelector('h3').textContent = title || categoryOf(note);
        $('ideaPreview').querySelector('pre').textContent = noteText(note);
        $('putText').disabled = !note.pages.some(page => page.words);
      };
      list.append(item);
    }
    list.scrollTop = scroll;
  }
  $('ideaFilter').onchange = $('ideaSearch').oninput = () => {
    $('ideaList').scrollTop = 0;
    showNotes();
  };

  // New work IDs keep the source and its revision history independent.
  function makeNote(value) {
    const draft = blank('note');
    draft.updatedAt = Date.now();
    draft.pages[0].text = value;
    draft.pages[0].words = count(value);
    return draft;
  }
  $('quickIdea').onclick = () => {
    showIdeaPane('quickCapture');
    if (!quickDirty) $('quickText').value = text.value.slice(text.selectionStart, text.selectionEnd);
    $('quickText').focus();
  };
  $('quickText').oninput = () => {
    quickDirty = Boolean($('quickText').value.trim());
    $('quickIdea').textContent = quickDirty ? '继续记录' : '＋ 记一条';
  };
  $('saveQuick').onclick = async () => {
    const field = $('quickText');
    if (!field.value.trim()) return ideaError('先写下一句。');
    $('saveQuick').disabled = field.readOnly = true;
    try {
      if (!await save() || !isHere()) return ideaError('请先完成当前稿件的保存。');
      const note = makeNote(field.value);
      await commit(note, '初稿');
      if (!isHere()) return;
      field.value = '';
      field.oninput();
      $('ideaSearch').value = $('ideaFilter').value = '';
      showIdeaPane('ideaLibrary');
      await loadNotes();
      message('已存入灵感笔记');
    } catch { ideaError('未能保存，请保留文字后重试。'); }
    finally { $('saveQuick').disabled = field.readOnly = false; }
  };
  async function useIdea(asMaterial) {
    const note = previewNote, chapter = active();
    if (!note || !isHere()) return;
    const offset = text.selectionEnd;
    $('putText').disabled = $('putMaterial').disabled = true;
    try {
      const label = asMaterial ? '收进素材前' : '插入灵感前';
      if (!await save(label)) return ideaError('请先完成当前稿件的保存。');
      if (!isHere() || note !== previewNote || chapter !== active() || $('ideas').hidden) return;
      const value = noteText(note);
      if (asMaterial) {
        const field = fields.find(input => input.dataset.field === 'notes');
        field.value = [field.value, [note.title, value].filter(Boolean).join('\n')].filter(Boolean).join('\n\n');
        field.dispatchEvent(new Event('input'));
      } else {
        // Even when a passage is selected, insert after it without replacing any text.
        text.setRangeText(value, offset, offset, 'end');
        text.dispatchEvent(new Event('input'));
        revealSelection();
      }
      if (drawer.open) drawer.close();
      showIdeaPane('ideaLibrary');
      text.focus({ preventScroll: true });
      if (await save()) message(asMaterial ? '已收进「素材 · 灵感与摘记」' : '已插入正文，原笔记保留');
    } finally {
      $('putText').disabled = Boolean(previewNote && !previewNote.pages.some(page => page.words));
      $('putMaterial').disabled = false;
    }
  }
  $('putText').onclick = () => useIdea(false);
  $('putMaterial').onclick = () => useIdea(true);
  async function finishNote(asBook) {
    if (book.kind !== 'note' || finishing || !isHere()) return;
    finishing = true;
    const source = book;
    $('nextIdea').disabled = $('makeBook').disabled = true;
    try {
      if (!await save() || source !== book || !isHere()) return;
      if (asBook) {
        const copy = { ...blank('book'), title: book.title, author: book.author,
          pages: structuredClone(book.pages), materials: structuredClone(book.materials),
          active: book.active, updatedAt: Date.now() };
        const page = copy.pages[copy.active];
        page.start = page.end = page.text.length;
        await commit(copy, '由灵感写成');
        if (source !== book || !isHere() || !await save()) return;
        await sync?.flushAll();
        if (isHere()) location.assign(workUrl(copy.id));
      } else {
        book = blank('note');
        history.replaceState(null, '', './studio.html?kind=note');
        $('ideaFilter').value = $('ideaSearch').value = '';
        render();
        text.focus({ preventScroll: true });
        message('已保存，可以记下一条了');
      }
    } catch { message('新稿创建失败，原笔记仍在。'); }
    finally { finishing = false; updateCount(); }
  }
  $('nextIdea').onclick = () => finishNote(false);
  $('makeBook').onclick = () => finishNote(true);

  function chapterName(page, i) { return page.title.trim() || '第 ' + (i + 1) + ' 章'; }
  function content(draft, withNotes) {
    const parts = [draft.title.trim(), draft.author.trim()];
    draft.pages.forEach((page, i) => {
      if (draft.pages.length > 1 || page.title) parts.push(chapterName(page, i));
      parts.push(page.text);
      if (withNotes && page.memo) parts.push('【本章停笔备忘】\n' + page.memo);
    });
    if (withNotes) for (const input of fields) {
      const value = draft.materials[input.dataset.field];
      if (value) parts.push('【' + input.parentElement.firstChild.textContent + '】\n' + value);
    }
    return parts.filter(Boolean).join('\n\n');
  }
  function downloadBlob(blob, suffix) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = summary(book).title.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').slice(0, 64) + suffix;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  function download(withNotes) {
    downloadBlob(new Blob(['\uFEFF', content(book, withNotes)], { type: 'text/plain;charset=utf-8' }),
      (withNotes ? '（含素材）' : '') + '.txt');
  }
  $('export').onclick = () => download(false);
  $('exportAll').onclick = $('backup').onclick = () => download(true);

  // Read one consistent revision. A second tab may have edited or deleted this
  // manuscript since we opened it. Never mix that tab's history with this text.
  function readArchive() {
    return new Promise((resolve, reject) => {
      const tx = database.transaction(['works', 'versions']);
      const current = tx.objectStore('works').get(itemKey());
      const versions = tx.objectStore('versions').getAll(historyRange());
      tx.oncomplete = () => {
        if (current.result?.revision !== book.revision) return reject(Error('稿件已在另一页改动，请重新打开后备份。'));
        resolve({ draft: current.result, versions: versions.result });
      };
      tx.onabort = () => reject(Error('无法读取版本，请先导出正文和素材。'));
    });
  }
  const visible = panel => drawer.open && !$(panel).hidden && !$('studio').hidden && site.currentAccount() === owner;
  $('exportArchive').onclick = async () => {
    const status = $('archiveStatus');
    $('exportArchive').disabled = true;
    try {
      if (!book.updatedAt) { status.textContent = '写下第一句后即可备份。'; return; }
      status.textContent = '正在读取版本…';
      if (!await save()) { status.textContent = '本机未保存，请先导出正文和素材。'; return; }
      if (!visible('options')) return;
      const { draft, versions } = await readArchive();
      if (!visible('options')) return;
      downloadBlob(archive.backup(draft, versions), '.wf.json');
      status.textContent = '已请求下载，含 ' + versions.length + ' 个历史版本。';
    } catch (error) {
      status.textContent = error.message || '无法备份，请先导出正文和素材。';
    } finally {
      $('exportArchive').disabled = false;
    }
  };

  // Import is append-only. Each snapshot must belong to the new ID as well,
  // so restoring an old version can never write to the source manuscript.
  function appendArchive({ draft, versions }) {
    const id = uid(), now = Date.now();
    const identify = (source, at) => ({ ...source, owner, id, revision: 1, updatedAt: at, snapshot: at });
    const history = versions.length ? versions : [{ at: now, label: '导入时', draft }];
    const imported = {
      ...identify(draft, now), ...accountCopy(draft.kind), snapshot: history.at(-1).at,
      labels: Object.fromEntries(history.map(({ at, label }) => [at, label])),
    };
    if (imported.cloud) Object.assign(imported.cloud, { pending:uid(), label:'导入时' });
    return new Promise((resolve, reject) => {
      const tx = database.transaction(['works', 'index', 'versions'], 'readwrite');
      tx.oncomplete = () => {
        if (imported.cloud) sync.schedule(imported.id);
        resolve(imported);
      };
      tx.onabort = () => reject(Error('本机空间不足或无法写入。导入已取消，原稿不变。'));
      try {
        tx.objectStore('works').add(imported);
        tx.objectStore('index').add({ owner, ...summary(imported) });
        for (const { at, label, draft: old } of history) {
          tx.objectStore('versions').add({ owner, id, at, label, draft: identify(old, at) });
        }
      } catch (error) { tx.abort(); reject(error); }
    });
  }
  let staged, importToken = 0;
  function clearImport() {
    importToken++;
    staged = null;
    $('archiveFile').value = '';
    $('importMessage').textContent = '仅在当前浏览器读取。支持 UTF-8 文本和完整备份，最大 64 MB。';
    $('importPreview').hidden = $('confirmImport').hidden = true;
    $('importPreview').querySelector('h3').textContent = '';
    $('importPreview').querySelector('p').textContent = '';
    $('importTarget').textContent = '';
  }
  $('importFile').onclick = () => {
    clearImport();
    openPanel('importReview');
    $('chooseFile').focus();
  };
  $('cancelImport').onclick = () => { clearImport(); openPanel('library'); $('importFile').focus(); };
  $('chooseFile').onclick = () => $('archiveFile').click();
  $('archiveFile').onchange = async () => {
    const file = $('archiveFile').files[0];
    if (!file || !visible('importReview')) return;
    clearImport();
    const token = importToken;
    $('importMessage').textContent = '正在读取…';
    try {
      const copy = await archive.unpack(file);
      if (token !== importToken || !visible('importReview')) return;
      staged = copy;
      const info = summary(copy.draft);
      $('importPreview').querySelector('h3').textContent = info.title;
      $('importPreview').querySelector('p').textContent = [kinds[info.kind], info.chapters + ' 节',
        info.words.toLocaleString('zh-CN') + ' 字', copy.versions.length + ' 个历史版本'].join(' · ');
      const scope = sync && info.kind !== 'journal' ? '账号，当前内容将同步，旧版本留在本机' : '本机浏览器';
      $('importTarget').textContent = '将存入「' + $('whose').textContent + '」的' + scope + '，原稿不变。';
      $('importMessage').textContent = '';
      $('importPreview').hidden = $('confirmImport').hidden = false;
    } catch (error) {
      if (token === importToken) $('importMessage').textContent = error.message;
    }
  };
  $('confirmImport').onclick = async () => {
    if (!staged || !visible('importReview')) return;
    const token = importToken;
    const buttons = [$('confirmImport'), $('chooseFile'), $('cancelImport')];
    for (const b of buttons) b.disabled = true;
    try {
      if (!await save()) { $('importMessage').textContent = '请先保存手里的稿件。'; return; }
      if (token !== importToken || !visible('importReview')) return;
      const imported = await appendArchive(staged);
      if (token !== importToken || !visible('importReview')) return;
      book = imported;
      local(lastKey(), book.id);
      history.replaceState(null, '', workUrl(book.id));
      render();
      drawer.close();
      text.focus({ preventScroll: true });
      await loadDirectory();
    } catch (error) {
      if (token === importToken) $('importMessage').textContent = error.message || '导入失败，原稿不变。';
    } finally {
      for (const b of buttons) b.disabled = false;
    }
  };

  function row(list, title, note, activate, current = false) {
    const wrapper = document.createElement('div');
    wrapper.className = 'row';
    const action = document.createElement(typeof activate === 'function' ? 'button' : 'a');
    if (action.tagName === 'A') action.href = activate;
    else action.onclick = activate;
    action.textContent = title;
    if (current) action.setAttribute('aria-current', 'true');
    const detail = document.createElement('small');
    detail.textContent = note;
    action.append(detail);
    wrapper.append(action);
    list.append(wrapper);
    return wrapper;
  }
  function showLibrary() {
    const list = $('library').querySelector('.rows');
    const query = $('find').value.trim().toLowerCase();
    list.replaceChildren();
    for (const item of directory) {
      if (!item.title.toLowerCase().includes(query)) continue;
      const scope = sync?.errors.get(item.id) === 'STUDIO_CHANGED' ? '有冲突' : item.pending ? '待同步' : item.cloud ? '账号' : '本机';
      row(list, item.title, [kinds[item.kind], scope, item.words + ' 字', when(item.updatedAt)].join(' · '),
        workUrl(item.id), item.id === book.id);
    }
    if (!list.childElementCount) list.textContent = query ? '没找到这份稿件。' : '写下第一句后，会保存在这里。';
  }
  $('find').oninput = showLibrary;

  // Mirror only the prefix to measure the line after wrapping. A textarea's
  // setSelectionRange does not consistently scroll off-screen selections into view.
  function revealSelection() {
    if (text.scrollHeight <= text.clientHeight) return;
    const measure = document.createElement('div');
    measure.setAttribute('aria-hidden', 'true');
    const style = getComputedStyle(text);
    for (const key of ['font', 'letterSpacing', 'lineHeight', 'lineBreak', 'padding', 'overflowWrap', 'whiteSpace', 'tabSize']) {
      measure.style[key] = style[key];
    }
    Object.assign(measure.style, { position: 'fixed', visibility: 'hidden', width: text.clientWidth + 'px', left: '0', top: '0' });
    const marker = document.createElement('span');
    marker.textContent = text.value.slice(text.selectionStart, text.selectionEnd);
    measure.append(text.value.slice(0, text.selectionStart), marker);
    document.body.append(measure);
    text.scrollTop = marker.offsetTop - text.clientHeight * .35;
    measure.remove();
  }
  function jumpToMatch(pageIndex, title, start, end) {
    position();
    book.active = pageIndex;
    renderPage();
    drawer.close();
    const field = title ? $('chapter') : text;
    field.focus({ preventScroll: true });
    field.setSelectionRange(start, end, 'forward');
    if (!title) revealSelection();
    pending = true;
    position();
    save();
  }
  function* matches(query) {
    const pattern = new RegExp(query.replace(/[.*+?^$()|[\]\\]/g, '\\$&'), 'giu');
    for (const [i, page] of book.pages.entries()) {
      for (const field of ['title', 'text']) {
        const value = page[field];
        for (const match of value.matchAll(pattern)) {
          yield { i, value, title: field === 'title', start: match.index, end: match.index + match[0].length };
        }
      }
    }
  }
  function findInBook(list, query) {
    const results = matches(query);
    let next = results.next();
    const append = () => {
      const first = list.childElementCount;
      while (!next.done && list.childElementCount < first + 32) {
        const { i, value, title, start, end } = next.value;
        const wrapper = row(list, chapterName(book.pages[i], i), '', () => jumpToMatch(i, title, start, end));
        const hit = document.createElement('mark');
        hit.textContent = value.slice(start, end);
        wrapper.querySelector('small').append(title ? '章名 · ' : '',
          start > 18 ? '…' : '', value.slice(Math.max(0, start - 18), start), hit,
          value.slice(end, end + 20), value.length > end + 20 ? '…' : '');
        next = results.next();
      }
      const total = list.childElementCount;
      $('chapterTotal').textContent = total ? (next.done ? '共 ' : '已列出 ') + total + ' 处' : '没有找到相符的章节或正文。';
      $('moreMatches').hidden = next.done;
      if (first) list.children[first]?.querySelector('button').focus();
    };
    $('moreMatches').onclick = append;
    append();
  }
  function showChapters() {
    const list = $('chapters').querySelector('.rows');
    const query = $('chapterQuery').value.trim();
    $('removeChapter').hidden = Boolean(query) || book.pages.length < 2 || blocked;
    $('moreMatches').hidden = true;
    $('moreMatches').onclick = null;
    list.replaceChildren();
    if (query) return findInBook(list, query);
    $('chapterTotal').textContent = book.pages.length + ' 节 · 共 ' + summary(book).words + ' 字';
    book.pages.forEach((page, i) => {
      const wrapper = row(list, chapterName(page, i), page.words + ' 字', () => {
        position();
        book.active = i;
        if (!book.pages[i].heading) {
          book.pages[i].heading = true;
          edit();
        } else pending = true;
        drawer.close();
        renderPage();
        $('chapter').focus();
        save();
      }, book.active === i);
      for (const offset of [-1, 1]) {
        const move = document.createElement('button');
        const target = i + offset;
        move.textContent = offset < 0 ? '↑' : '↓';
        move.setAttribute('aria-label', (offset < 0 ? '上移' : '下移') + chapterName(page, i));
        move.disabled = !book.pages[target];
        move.onclick = () => {
          const current = active();
          [book.pages[i], book.pages[target]] = [book.pages[target], book.pages[i]];
          book.active = book.pages.indexOf(current);
          edit();
          showChapters();
          renderPage();
        };
        wrapper.append(move);
      }
    });
  }
  $('chapterQuery').oninput = showChapters;
  $('chapterQuery').onkeydown = event => {
    if (!event.isComposing && event.key === 'Enter' && $('chapterQuery').value.trim()) {
      event.preventDefault();
      $('chapters').querySelector('.row button')?.click();
    }
  };
  async function appendSection(volume, fromRail = false) {
    const controls = [$('newChapter'), $('add'), $('addVolume')];
    if ($('newChapter').disabled) return;
    const source = book;
    // Keep the outgoing chapter read-only until its checkpoint has committed.
    for (const button of controls) button.disabled = true;
    $('chapter').readOnly = text.readOnly = $('chapterMemo').readOnly = true;
    try {
      if (!await save('分章前') || source !== book || !isHere() ||
          (fromRail ? book.kind !== 'book' : !visible('chapters'))) return;
    } finally {
      for (const button of controls) button.disabled = false;
      $('chapter').readOnly = text.readOnly = $('chapterMemo').readOnly = false;
    }
    const n = book.pages.filter(p => p.volume).length + 1;
    book.pages.push({ title: volume ? '第 ' + n + ' 卷' : '', heading: true, volume, text: '', words: 0 });
    book.active = book.pages.length - 1;
    edit();
    if (drawer.open) drawer.close();
    renderPage();
    $('chapter').focus();
    $('chapter').select();
    save();
  }
  $('removeChapter').onclick = () => {
    $('omit').querySelector('p').textContent = '移除《' + chapterName(active(), book.active) + '》？可从版本记录找回整份稿件。';
    openPanel('omit');
  };
  $('omitChapter').onclick = async () => {
    $('omitChapter').disabled = true;
    if (book.pages.length > 1 && await save('移除章节前') && drawer.open && !$('omit').hidden) {
      book.pages.splice(book.active, 1);
      book.active = Math.min(book.active, book.pages.length - 1);
      renderPage();
      edit();
      await save();
    }
    $('omitChapter').disabled = false;
    drawer.close();
  };
  $('add').onclick = () => appendSection(false);
  $('addVolume').onclick = () => appendSection(true);

  async function showHistory() {
    $('freeze').disabled = !book.updatedAt || blocked;
    const list = $('history').querySelector('.rows');
    list.textContent = '正在翻找…';
    const source = book;
    const keys = database ? await read('versions', 'getAllKeys', historyRange()) : [];
    let versions = [], offline = false;
    if (sync && book.cloud?.version) {
      try { versions = await sync.versions(book.id); }
      catch { offline = true; }
    }
    if (source !== book || !visible('history')) return;
    list.replaceChildren();
    if (offline) addLine(list, 'p', '账号版本暂不可用，以下为本机版本。');
    const entries = keys.map(key => ({ key, at:key[2], label:book.labels?.[key[2]] || '旧稿' }));
    for (const item of versions) {
      const local = entries.find(e => !e.synced && book.syncedVersions?.[e.at] === item.at);
      if (local) local.synced = true;
      else entries.push({ ...item, synced:true });
    }
    for (const item of entries.sort((a, b) => b.at - a.at)) {
      row(list, item.label, when(item.at) + (item.synced ? ' · 账号' : ' · 本机'), async () => {
        try {
          const previous = item.key ? await read('versions', 'get', item.key)
            : { ...item, draft:await sync.version(source.id, item.at) };
          if (!previous || source !== book || !visible('history')) return;
          selectedVersion = previous;
          $('review').querySelector('h3').textContent = previous.label + ' · ' + when(previous.at);
          $('review').querySelector('pre').textContent = content(previous.draft, true);
          openPanel('review');
        } catch { if (visible('history')) addLine(list, 'p', '无法读取这个版本，请重新打开版本记录。'); }
      });
    }
    if (!entries.length && !offline) list.textContent = '还没有保存的版本。';
  }
  $('freeze').onclick = async () => {
    $('freeze').disabled = true;
    if (!await save('手动保存')) return drawer.close();
    if (book.cloud) await sync?.flush(book.id);
    if (visible('history')) await showHistory();
  };
  $('restore').onclick = async () => {
    $('restore').disabled = true;
    if (await save('恢复前') && drawer.open && !$('review').hidden && selectedVersion) {
      const { id, owner, snapshot, revision, labels, cloud, syncedVersions } = book;
      book = { ...archive.pick(selectedVersion.draft, true), id, owner, revision, snapshot, labels, cloud, syncedVersions };
      render();
      edit();
      await save('已恢复');
    }
    $('restore').disabled = false;
    drawer.close();
  };
  $('remove').onclick = () => openPanel('trash');
  $('discard').onclick = async () => {
    $('discard').disabled = true;
    try {
      removing = true;
      if (await save() && isHere()) {
        if (book.cloud && (!sync || !await sync.discard(book))) {
          removing = false;
          $('discard').disabled = false;
          drawer.close();
          return;
        }
        await commit(book, '', true);
        clearRescue();
        await loadDirectory();
        local(lastKey(), '');
        location.replace(book.kind === 'note' ? './studio.html?kind=note' : './studio.html?new=1');
      }
    } catch (e) { warn(e); }
    removing = false;
    $('discard').disabled = false;
    drawer.close();
  };
  // A private draft never enters the shared composer on its own. The author
  // chooses an excerpt and explicitly copies it, then pastes at the destination.
  function refreshExcerpt() {
    // Match wf.js countEffectiveChars, including supplementary characters.
    const size = $('excerpt').value.replace(/\s+/g, '').length;
    $('excerptInfo').textContent = size.toLocaleString('zh-CN') + ' / 12,000 字 · 修改副本不影响私稿';
    $('copyOpening').disabled = !size || size > 12000;
    $('copyOpening').hidden = false;
    $('copyError').hidden = $('manualOpening').hidden = true;
  }
  function prepareRelay() {
    const selected = text.selectionStart !== text.selectionEnd;
    $('excerptLabel').textContent = (selected ? '选段' : book.pages.length > 1 ? '当前章节' : '正文') + '副本';
    $('excerpt').value = selected ? text.value.slice(text.selectionStart, text.selectionEnd) : text.value;
    $('relayHint').textContent = (owner === 'guest' ? '登录后' : '') +
      '粘贴到「开篇正文」会同步至账号。确认发布后，其他人才能接笔。';
    refreshExcerpt();
  }
  $('excerpt').oninput = refreshExcerpt;
  $('copyOpening').onclick = async () => {
    const token = identity;
    const value = $('excerpt').value;
    const valid = () => drawer.open && !$('relay').hidden && token === identity &&
      site.currentAccount() === owner && $('excerpt').value === value;
    if (!valid() || $('copyOpening').disabled) return;
    $('copyOpening').disabled = true;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      if (!valid()) return;
      $('copyOpening').hidden = true;
      $('manualOpening').hidden = $('copyError').hidden = false;
      $('excerpt').focus();
      $('excerpt').select();
      return;
    } finally {
      if ($('excerpt').value === value) $('copyOpening').disabled = false;
    }
    if (valid() && await save() && valid()) location.assign($('manualOpening').href);
    else if (valid() && blocked) drawer.close();
  };

  async function openPanel(id) {
    if (id === 'compactShelf') $('compactShelf').append($('deskRail'));
    else restoreRail();
    $('panelTitle').textContent = panels[id];
    for (const section of drawer.querySelectorAll('section')) section.hidden = section.id !== id;
    if (!drawer.open) drawer.showModal();
    drawer.scrollTop = 0;
    $('remove').hidden = !book.revision || blocked;
    if (id === 'options' || id === 'trash') status();
    if (id === 'relay') prepareRelay();
    if (!['history', 'library', 'chapters'].includes(id)) return;
    try {
      await save();
      if (!drawer.open || $(id).hidden) return;
      if (id === 'history') await showHistory();
      if (id === 'chapters') showChapters();
      if (id === 'library') {
        if (sync) await sync.refresh();
        if (database) await loadDirectory();
        showLibrary();
      }
    } catch { $(id).querySelector('.rows').textContent = '读取失败，请关闭后重试。'; }
  }
  for (const trigger of document.querySelectorAll('[data-open]')) {
    trigger.onclick = () => openPanel(trigger.dataset.open);
  }
  $('close').onclick = () => drawer.close();
  // Finish a pending transaction before giving up this page, even on a fast back-to-desk tap.
  document.addEventListener('click', async e => {
    const link = e.target.closest('a');
    if (!book || !link || link.target || link.download || e.defaultPrevented || e.button !== 0 ||
      e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !(pending || saving || sync?.busy) || blocked) return;
    e.preventDefault();
    if (await save()) {
      await sync?.flushAll();
      if (isHere()) location.assign(link.href);
    }
    else drawer.close();
  });
  drawer.onclick = e => { if (e.target === drawer && e.clientX < drawer.getBoundingClientRect().left) drawer.close(); };
  drawer.onclose = () => {
    restoreRail();
    clearImport();
    $('chapterQuery').value = '';
    $('chapters').querySelector('.rows').replaceChildren();
    $('moreMatches').onclick = null;
    $('archiveStatus').textContent = '';
    $('excerpt').value = '';
    $('review').querySelector('pre').textContent = '';
    selectedVersion = null;
    save();
  };
  function focusMode() {
    const enabled = document.documentElement.dataset.wfFocus !== 'true';
    document.documentElement.dataset.wfFocus = String(enabled);
    $('focusMode').textContent = enabled ? '退出专注' : '专注';
    $('focusMode').setAttribute('aria-pressed', String(enabled));
    text.focus({ preventScroll: true });
  }
  $('focusMode').onclick = focusMode;
  $('size').onclick = () => {
    const sizes = ['', '27px', '17px'];
    const next = (sizes.indexOf($('main').style.getPropertyValue('--text-size')) + 1) % sizes.length;
    $('main').style.setProperty('--text-size', sizes[next]);
    $('size').textContent = '字号 · ' + ['中', '大', '小'][next];
  };
  $('leading').onclick = () => {
    const compact = !$('main').style.getPropertyValue('--leading');
    $('main').style.setProperty('--leading', compact ? '1.6' : '');
    $('leading').textContent = compact ? '行距 · 紧凑' : '行距 · 舒展';
  };
  addEventListener('keydown', e => {
    if (!book || $('studio').hidden || e.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (book.updatedAt) save('手动保存');
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && book.kind === 'note' && !drawer.open) {
      e.preventDefault();
      $('nextIdea').click();
    } else if (e.key === 'Escape' && !drawer.open && document.documentElement.dataset.wfFocus === 'true') focusMode();
  });

  function unavailable(message) {
    if (drawer.open) drawer.close();
    $('studio').hidden = true;
    $('gate').hidden = false;
    $('whoami').textContent = message;
  }
  function show() {
    $('gate').hidden = true;
    $('studio').hidden = false;
  }
  function canPull(id) {
    return owner === site.currentAccount() && (book?.id !== id ||
      (isHere() && !blocked && !pending && !saving && !removing && !drawer.open && !quickDirty));
  }
  function changed(id, saved) {
    if (!book || owner !== site.currentAccount()) return;
    if (book.id === id) {
      if (saved === null) {
        if (canPull(id)) unavailable('这份稿件已在另一台设备删除。');
        return;
      }
      if (saved && saved.revision === book.revision) {
        book.cloud = saved.cloud;
        book.syncedVersions = saved.syncedVersions;
        if (!pending && !saving) book.updatedAt = saved.updatedAt;
      }
    }
    if (saved && notes.has(id)) { notes.set(id, saved); showNotes(); }
    status();
    loadDirectory().catch(() => {});
  }
  async function refreshAccount() {
    if (!sync || !isHere() || removing || document.hidden) return;
    if (refreshing) return refreshing;
    refreshing = (async () => {
      sync.retry();
      await sync.refresh();
      if (!isHere()) return;
      const source = book;
      if (source.cloud && source.revision && canPull(source.id)) {
        const latest = await sync.open(source.id);
        if (source === book && canPull(source.id) && latest?.revision === source.revision) {
          book.cloud = latest.cloud;
          book.syncedVersions = latest.syncedVersions;
        }
        if (source === book && canPull(source.id) && latest && latest.revision > source.revision) {
          book = latest;
          render();
          message('已同步另一台设备的修改');
        }
      }
      if (isHere() && !$('ideas').hidden) await loadNotes();
      status();
    })().catch(() => message('暂时无法同步，请稍后再试。')).finally(() => { refreshing = null; });
    return refreshing;
  }
  $('trySync').onclick = $('syncNow').onclick = async () => {
    if (!await save() || !isHere()) return;
    if (drawer.open) drawer.close();
    if (book.cloud?.pending) await sync.flush(book.id);
    await refreshAccount();
    if (!sync.unavailable && !sync.errors.size && isHere()) message('已同步');
  };
  $('enroll').onclick = async () => {
    if (!sync || book.cloud || book.kind === 'journal' || !visible('options')) return;
    $('enroll').disabled = true;
    if (await save() && visible('options')) {
      book.cloud = { version:null };
      edit();
      if (await save('存到账号')) await sync.flush(book.id);
      drawer.close();
    }
    $('enroll').disabled = false;
  };
  $('keepCopy').onclick = async () => {
    if (sync?.errors.get(book.id) !== 'STUDIO_CHANGED' || !isHere()) return;
    $('keepCopy').disabled = true;
    try {
      if (!await save() || !isHere()) return;
      const source = book, original = await readArchive();
      const title = summary(source).title.slice(0, 175).replace(/[\uD800-\uDBFF]$/, '') + ' · 副本';
      const copy = await appendArchive({ ...original, draft:{ ...archive.pick(original.draft, true), title } });
      if (source !== book || pending || saving || !isHere() || source.revision !== original.draft.revision) return;
      // The new copy and its local history are durable before detaching the
      // conflicting cache. Never send a delete for the other device's version.
      await commit(source, '', true);
      clearRescue();
      sync.errors.delete(source.id);
      book = copy;
      history.replaceState(null, '', workUrl(copy.id));
      local(lastKey(), copy.id);
      render();
      await sync.flush(copy.id);
      await refreshAccount();
    } catch { message('副本未能完成保存，请先导出备份。'); }
    finally { $('keepCopy').disabled = false; }
  };

  async function start(me, token) {
    owner = site.currentAccount();
    $('whose').textContent = me.loggedIn ? me.user.username : '访客';
    const params = new URLSearchParams(location.search);
    $('practiceLink').href = me.loggedIn && !me.emailBindRequired
      ? './practice.html#write' : './wf.html?next=practice.html%23write';
    // Keep legacy drafts by ID local. Signed-in bookmarks open the daily journal.
    if (me.loggedIn && !params.has('id') && (params.get('resume') === 'journal' || params.get('kind') === 'journal')) {
      location.replace('./journal.html');
      return;
    }
    const create = params.has('new') || params.has('kind');
    const explicit = params.get('id');
    const resume = !create && !explicit && params.has('resume');
    const requested = params.get(resume ? 'resume' : 'kind');
    const kind = Object.hasOwn(kinds, requested) ? requested : 'book';
    let id = create || resume ? '' : explicit || site.safeStorageGet(lastKey());
    let loaded, recovery, failed;
    try {
      database = await openDatabase();
      if (me.loggedIn && !me.emailBindRequired && token === identity) {
        sync = window.WF_STUDIO_SYNC({ site, owner, database, read, summary, changed, canPull });
        await sync.refresh();
      }
      if (resume) {
        // Use the complete account-scoped directory, not the 12-row shelf cache.
        await loadDirectory();
        if (token !== identity) return;
        id = directory.find(item => item.kind === kind)?.id;
      }
      if (id) loaded = sync ? await sync.open(id) : await read('works', 'get', [owner, id]);
    } catch (error) { failed = true; }
    if (token !== identity) return;
    if (id) {
      try {
        const backup = JSON.parse(sessionStorage.getItem('wf_studio_rescue_v1:' + owner + ':' + id));
        if (backup?.owner === owner && backup.id === id && backup.updatedAt > (loaded?.updatedAt || 0)) recovery = backup;
      } catch { /* This tab has no emergency copy. */ }
    }
    if (!recovery && ((failed && (resume || id)) || (id && !loaded && (resume || explicit)))) {
      unavailable(failed || sync?.unavailable ? '暂时无法读取稿件，请检查网络和浏览器存储权限后重试。' : '当前身份下找不到这份稿件。');
      const link = document.createElement('a');
      link.href = kind === 'book' ? './studio.html?new=1' : './studio.html?kind=' + kind;
      link.textContent = '另写一份';
      $('gate').append(link);
      return;
    }
    book = recovery || loaded || blank(kind);
    if (book.updatedAt) history.replaceState(null, '', workUrl(book.id));
    if (loaded) local(lastKey(), book.id);
    show();
    render();
    if (failed) warn();
    if (recovery) {
      pending = true;
      if ((loaded?.revision || 0) !== recovery.revision) warn(Error('conflict'));
      else await save('意外中断后找回');
    }
    if (token !== identity) return;
    if (params.has('library')) await openPanel('library');
    else if (matchMedia('(pointer:fine)').matches) text.focus({ preventScroll: true });
  }
  $('rescue').onclick = async () => {
    try {
      if (!database) database = await openDatabase();
      if (conflict) {
        clearRescue();
        const title = summary(book).title.slice(0, 175).replace(/[\uD800-\uDBFF]$/, '') + ' · 副本';
        book = { ...book, ...(book.cloud && accountCopy(book.kind)), id: uid(), labels: {}, syncedVersions:{}, title, revision: 0, snapshot: 0, updatedAt: 0 };
        render();
        edit();
      }
      blocked = conflict = false;
      $('warning').hidden = true;
      if (!await save('重新保存')) return;
      status();
    } catch (error) { warn(error); }
  };

  async function checkAccount(lock = false) {
    const token = ++identity;
    if (lock) {
      position();
      save();
      unavailable('正在确认书房身份…');
    }
    try {
      const response = await site.accountFetch(site.getApiBases()[0] + '/wf/api/auth/me', {
        credentials: 'include', signal: site.readSignal('auth/me'), cache: 'no-store',
      });
      if (!response.ok) throw Error('session');
      const me = await response.json();
      if (token !== identity) return;
      if (typeof me.loggedIn !== 'boolean' || (me.loggedIn && !me.user?.id)) throw Error('session');
      const account = me.loggedIn ? me.user.id : 'guest';
      if (owner && owner !== account) {
        unavailable('账号已切换。请返回书房打开当前身份下的稿件。');
        rescue();
        await save();
        return;
      }
      site.announceSession(me);
      if (!book) await start(me, token);
      else { show(); refreshAccount(); }
    } catch {
      if (token !== identity) return;
      if (book && !lock && !$('studio').hidden) { status(); return; }
      unavailable('暂时无法确认书房身份。');
      site.sessionUnavailable(() => checkAccount(true), '无法确认身份，已暂停显示本机稿件。');
    }
  }
  setInterval(() => {
    if (sync && book && navigator.onLine && !document.hidden) refreshAccount();
  }, 20000);
  addEventListener('wf-account-check', () => checkAccount(true));
  addEventListener('online', () => { if (book) { status(); checkAccount(); } });
  addEventListener('offline', () => { if (book) status(); });
  addEventListener('pageshow', e => { if (e.persisted) checkAccount(true); });
  addEventListener('focus', () => { if (book && !$('studio').hidden && navigator.onLine) checkAccount(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      position();
      rescue();
      save().then(() => sync?.flushAll());
    } else if (book && navigator.onLine) checkAccount(true);
  });
  addEventListener('beforeunload', e => {
    if ((blocked && pending) || quickDirty) { e.preventDefault(); e.returnValue = ''; }
  });
  addEventListener('pagehide', () => {
    position();
    rescue();
    sync?.flushAll();
    save().then(() => sync?.flushAll());
    if (book) $('studio').hidden = true;
    if (drawer.open) drawer.close();
  });
  checkAccount();
})();
