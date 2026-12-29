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
    library: '本机稿件', chapters: '章节', materials: '素材', history: '版本记录', relay: '发起接力',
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
  let blocked = false;
  const active = () => book.pages[book.active];
  const lastKey = () => 'wf_studio_last_v1:' + owner;
  const listKey = () => 'wf_studio_index_v1:' + owner;
  const fallbackKey = () => 'wf_studio_rescue_v1:' + owner + ':' + book.id;
  const workUrl = id => './studio.html?id=' + encodeURIComponent(id);
  const itemKey = () => [owner, book.id];
  const historyRange = () => IDBKeyRange.bound([owner, book.id, 0], [owner, book.id, Number.MAX_SAFE_INTEGER]);

  function blank(kind) {
    return {
      owner, id: uid(), kind, title: kind === 'journal' ? new Date().toLocaleDateString('zh-CN') : '', author: '', goal: 0, updatedAt: 0, revision: 0, snapshot: 0,
      active: 0, pages: [{ title: '', text: '', words: 0 }], materials: {},
    };
  }
  function summary(draft) {
    return {
      id: draft.id, kind: draft.kind,
      title: draft.title.trim() || ('未命名' + kinds[draft.kind]),
      updatedAt: draft.updatedAt, words: draft.pages.reduce((sum, p) => sum + p.words, 0),
      chapters: draft.pages.length,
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
    directory = records.sort((a, b) => b.updatedAt - a.updatedAt);
    local(listKey(), JSON.stringify(directory.slice(0, 12).map(({ owner: ignored, ...row }) => row)));
  }
  function commit(draft, label, remove = false) {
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
          works.delete(itemKey());
          tx.objectStore('index').delete(itemKey());
          versions.delete(historyRange());
          return;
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
      tx.oncomplete = () => resolve(draft);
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
    if (blocked) return;
    $('saved').textContent = pending || saving ? '保存中…' :
      book.revision ? (navigator.onLine ? '✓ 已存本机' : '离线 · 已存本机') : '未落笔';
    $('saved').title = book.revision ? '本机稿件 · ' + when(book.updatedAt) : '开始写作后自动保存';
  }
  function updateCount() {
    const words = summary(book).words;
    $('startRelay').hidden = book.kind !== 'book' || !active().words;
    $('words').textContent = words.toLocaleString('zh-CN') +
      (book.goal > 0 ? ' / ' + book.goal.toLocaleString('zh-CN') : '') + ' 字';
  }
  async function save(label = '') {
    clearTimeout(saveTimer);
    while (saving) await saving;
    if (blocked || !book) return false;
    if ((!pending && !label) || !book.updatedAt) return true;
    const snapshot = structuredClone(book);
    const hasProse = snapshot.pages.some(page => page.words);
    const edition = label || (hasProse && !snapshot.snapshot ? '初稿' :
      snapshot.snapshot && snapshot.updatedAt - snapshot.snapshot >= 600000 ? '自动保存' : '');
    pending = false;
    saving = (async () => {
      try {
        const saved = await commit(snapshot, edition);
        book.revision = saved.revision;
        book.snapshot = saved.snapshot;
        book.labels = saved.labels;
        if (!pending) clearRescue();
        local(lastKey(), saved.id);
        await loadDirectory();
      } catch (error) {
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
    pending = true;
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
    $('chapter').hidden = book.pages.length === 1 && !page.title && !page.heading;
    $('chapter').placeholder = '第 ' + (book.active + 1) + ' 章';
    $('chapter').value = page.title;
    text.placeholder = { book: '写下第一句…', note: '刚刚想到…', journal: '今天，' }[book.kind];
    text.value = page.text;
    text.setSelectionRange(page.start ?? page.text.length, page.end ?? page.text.length, page.direction || 'none');
    text.scrollTop = page.scroll || 0;
    updateCount();
  }
  function render() {
    $('title').value = book.title;
    $('title').placeholder = { book: '无题', note: '一则灵感', journal: new Date().toLocaleDateString('zh-CN') }[book.kind];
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

  function chapterName(page, i) { return page.title.trim() || '第 ' + (i + 1) + ' 章'; }
  function content(draft, withNotes) {
    const parts = [draft.title.trim(), draft.author.trim()];
    draft.pages.forEach((page, i) => {
      if (draft.pages.length > 1 || page.title) parts.push(chapterName(page, i));
      parts.push(page.text);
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
      ...identify(draft, now), snapshot: history.at(-1).at,
      labels: Object.fromEntries(history.map(({ at, label }) => [at, label])),
    };
    return new Promise((resolve, reject) => {
      const tx = database.transaction(['works', 'index', 'versions'], 'readwrite');
      tx.oncomplete = () => resolve(imported);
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
      $('importTarget').textContent = '将存入「' + $('whose').textContent + '」，原稿不变。';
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
      row(list, item.title, [kinds[item.kind], item.words + ' 字', when(item.updatedAt)].join(' · '),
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
  async function appendSection(volume) {
    if (!await save('分章前') || !drawer.open || $('chapters').hidden) return;
    const n = book.pages.filter(p => p.volume).length + 1;
    book.pages.push({ title: volume ? '第 ' + n + ' 卷' : '', heading: true, volume, text: '', words: 0 });
    book.active = book.pages.length - 1;
    edit();
    drawer.close();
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
    const keys = database ? await read('versions', 'getAllKeys', historyRange()) : [];
    list.replaceChildren();
    for (const key of keys.reverse()) {
      row(list, book.labels?.[key[2]] || '旧稿', when(key[2]), async () => {
        const previous = await read('versions', 'get', key);
        if (!previous || !drawer.open || $('history').hidden) return;
        selectedVersion = previous;
        $('review').querySelector('h3').textContent = previous.label + ' · ' + when(previous.at);
        $('review').querySelector('pre').textContent = content(previous.draft, true);
        openPanel('review');
      });
    }
    if (!keys.length) list.textContent = '还没有保存的版本。';
  }
  $('freeze').onclick = async () => {
    $('freeze').disabled = true;
    if (await save('手动保存')) await showHistory();
    else drawer.close();
  };
  $('restore').onclick = async () => {
    $('restore').disabled = true;
    if (await save('恢复前') && drawer.open && !$('review').hidden && selectedVersion) {
      const { snapshot, revision, labels } = book;
      book = { ...structuredClone(selectedVersion.draft), revision, snapshot, labels };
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
      if (await save()) {
        await commit(book, '', true);
        clearRescue();
        await loadDirectory();
        local(lastKey(), '');
        location.replace('./studio.html?new=1');
      }
    } catch (e) { warn(e); }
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
    $('panelTitle').textContent = panels[id];
    for (const section of drawer.querySelectorAll('section')) section.hidden = section.id !== id;
    if (!drawer.open) drawer.showModal();
    drawer.scrollTop = 0;
    $('remove').hidden = !book.revision || blocked;
    if (id === 'relay') prepareRelay();
    if (!['history', 'library', 'chapters'].includes(id)) return;
    try {
      await save();
      if (!drawer.open || $(id).hidden) return;
      if (id === 'history') await showHistory();
      if (id === 'chapters') showChapters();
      if (id === 'library') {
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
      e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !(pending || saving) || blocked) return;
    e.preventDefault();
    if (await save()) location.assign(link.href);
    else drawer.close();
  });
  drawer.onclick = e => { if (e.target === drawer && e.clientX < drawer.getBoundingClientRect().left) drawer.close(); };
  drawer.onclose = () => {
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
  async function start(me, token) {
    owner = site.currentAccount();
    $('whose').textContent = (me.loggedIn ? me.user.username : '访客') + ' · 当前浏览器';
    $('privacy').textContent = me.loggedIn ? '本机私稿' : '访客 · 本机';
    $('privacy').title = '仅保存在此浏览器。共享设备上的其他人也可能看到。';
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
      if (resume) {
        // Use the complete account-scoped directory, not the 12-row shelf cache.
        await loadDirectory();
        if (token !== identity) return;
        id = directory.find(item => item.kind === kind)?.id;
      }
      if (id) loaded = await read('works', 'get', [owner, id]);
    } catch (error) { failed = true; }
    if (token !== identity) return;
    if (id) {
      try {
        const backup = JSON.parse(sessionStorage.getItem('wf_studio_rescue_v1:' + owner + ':' + id));
        if (backup?.owner === owner && backup.id === id && backup.updatedAt > (loaded?.updatedAt || 0)) recovery = backup;
      } catch { /* This tab has no emergency copy. */ }
    }
    if (!recovery && ((failed && (resume || id)) || (id && !loaded && (resume || explicit)))) {
      unavailable(failed ? '无法读取浏览器中的稿件。请检查存储权限后再试。' : '当前身份在这个浏览器里找不到这份稿件。');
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
        book = { ...book, id: uid(), labels: {}, title, revision: 0, snapshot: 0, updatedAt: 0 };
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
      else show();
    } catch {
      if (token !== identity) return;
      if (book && !lock && !$('studio').hidden) { status(); return; }
      unavailable('暂时无法确认书房身份。');
      site.sessionUnavailable(() => checkAccount(true), '无法确认身份，已暂停显示本机稿件。');
    }
  }
  addEventListener('wf-account-check', () => checkAccount(true));
  addEventListener('online', () => { if (book) { status(); checkAccount(); } });
  addEventListener('offline', () => { if (book) status(); });
  addEventListener('pageshow', e => { if (e.persisted) checkAccount(true); });
  addEventListener('focus', () => { if (book && !$('studio').hidden && navigator.onLine) checkAccount(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      position();
      rescue();
      save();
    } else if (book && navigator.onLine) checkAccount(true);
  });
  addEventListener('beforeunload', e => {
    if (blocked && pending) { e.preventDefault(); e.returnValue = ''; }
  });
  addEventListener('pagehide', () => {
    position();
    rescue();
    save();
    if (book) $('studio').hidden = true;
    if (drawer.open) drawer.close();
  });
  checkAccount();
})();
