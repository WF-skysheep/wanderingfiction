(() => {
  'use strict';
  const root = document.documentElement;
  let type = Number(window.WF_SITE_CONFIG.safeStorageGet('wf_public_font') || 1);
  if (![0, 1, 2].includes(type)) type = 1;
  // The guest hall and shared story links only request authorized public editions.
  const byId = id => document.getElementById(id);
  const site = window.WF_SITE_CONFIG;
  // The printed issue URL always refers to the same work, independent of
  // tracking parameters. Authorization is still checked on every read.
  const firstIssue = root.dataset.commaPreview ? 'preview-xhs-01' : 'wf-xhs-01';
  const currentId = () => /^\/1\/?$/.test(location.pathname)
    ? firstIssue : new URL(location.href).searchParams.get('story');
  const validId = id => !!id && /^[A-Za-z0-9_-]{1,128}$/.test(id);
  const detailUrl = id => './wf.html?project=' + encodeURIComponent(id) + '&from=edition';
  function forwardWritingLink(id) {
    if (location.hash !== '#write' || !validId(id)) return false;
    location.replace(new URL(detailUrl(id), document.baseURI));
    return true;
  }
  let bookId = currentId();
  if (forwardWritingLink(bookId)) return;
  const hallLogin = byId('hallLogin');
  // Keep printed /1 links and ?story= readers independent of sign-in.
  // The catalogue shares the same canonical address as the member hall.
  if (bookId === null && location.pathname.endsWith('/shelf.html')) {
    const params = new URLSearchParams(location.search);
    if (params.get('hall') !== '1') {
      location.replace(params.has('desk') ? './study.html' : './wf.html' + location.hash);
      return;
    }
    history.replaceState(history.state, '', './wf.html' + location.hash);
  }
  const guestHall = location.pathname === '/wf.html';
  // Fragments never reach the server. Preserve member-only tab destinations through login.
  function openMemberTab() {
    if (location.pathname !== '/wf.html' || !/^#(plaza|activity|works)$/.test(location.hash)) return false;
    location.replace('./wf.html?login=1' + location.hash);
    return true;
  }
  if (guestHall) {
    if (openMemberTab()) return;
    byId('hallOpening').hidden = false;
    window.addEventListener('hashchange', openMemberTab);
    window.addEventListener('wf-session', ({ detail }) => {
      if (detail.loggedIn && !currentId()) location.replace('./wf.html?login=1' + location.hash);
    });
  }
  const reader = byId('openBook');
  const focusButton = reader.querySelector('[data-focus]');
  const catalogue = byId('catalogue');
  const shelf = byId('meet');
  const plates = shelf.querySelector('.plates');
  const feedback = shelf.querySelector('.shelf-status');
  const links = new Map();
  const pictures = new Map([
    ['preview-train','rail'], ['preview-key','door'], ['preview-music','note'],
    ['preview-bowls','bowl'], ['preview-flat','place'], ['preview-comb','comb'],
  ]);
  const storyUrl = id => './shelf.html?story=' + encodeURIComponent(id);
  const make = (tag, value) => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };
  const stateLabel = item => item.openingOnly ? '仅公开开篇' : item.status === 'completed' ? '已完结' : item.available ? '等人接笔' : '有人在写';
  const issueLabel = item => item.issue ? '小红书第 ' + String(item.issue).padStart(2, '0') + ' 期' : '';
  const query = byId('shelfQuery');
  const clearQuery = byId('shelfClear');
  const tools = byId('shelfTools');
  const toggleSearch = byId('shelfToggle');
  const chance = byId('chance');
  let filter = 'all', phrase = '', shelfPass = 0;
  let cursor = 0;
  let run = 0;
  let activeStory;
  let returnPoint;
  async function publicRead(path, route = 'stories') {
    const res = await fetch(site.getApiBases()[0] + '/wf/api/public/' + route + path, {
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw Object.assign(new Error('读取失败'), { status: res.status });
    return res.json();
  }
  // Never give away the whole turn of a short story in its link. Keep
  // terminal punctuation and any closing quote with the sentence.
  function teaser(text) {
    const chars = Array.from(text.trim());
    let end = 0;
    for (let i = 0; i < Math.min(chars.length, 42); i++) {
      if (!/[。！？!?]/u.test(chars[i])) continue;
      end = i + 1;
      while (end < chars.length && /[。！？!?」』”’）]/u.test(chars[end])) end++;
      if (end >= 12) break;
    }
    return end ? chars.slice(0, end).join('') : chars.slice(0, 40).join('') + (chars.length > 40 ? '…' : '');
  }
  function card(item) {
    const link = document.createElement('a');
    link.href = storyUrl(item.id);
    link.dataset.story = item.id;
    const picture = item.sample && pictures.get(item.id);
    const print = window.WF_PHOTOS?.get(item.photo);
    const keyArt = item.issue === 1;
    const initial = () => {
      const cover = make('span', Array.from(item.title.trim())[0] || '');
      cover.className = 'type-cover';
      cover.setAttribute('aria-hidden', 'true');
      return cover;
    };
    if (picture || keyArt || print) {
      const image = document.createElement('img');
      image.src = keyArt ? './photos/issue-01-key.webp?v=1' : print?.src || './docs/brand/covers/' + picture + '.svg?v=1';
      image.alt = keyArt ? 'AI 插图，一把旧钥匙' : '';
      if (keyArt) image.className = 'issue-key';
      else if (print) image.style.objectPosition = print.position;
      image.onerror = () => image.replaceWith(initial());
      image.width = 320;
      image.height = 155;
      link.append(image);
    } else {
      link.append(initial());
    }
    const title = make('strong', item.title);
    if (item.spotlight) title.append(make('em', '置顶'));
    link.append(title, make('span', teaser(item.excerpt)),
      make('small', [issueLabel(item), item.sample ? '样篇' : '', item.ai ? 'AI 辅助开篇' : '', stateLabel(item),
        item.bylines.slice(0, 2).join('、') + (item.authorCount > 2 ? ' 等' : '')].filter(Boolean).join(' · ')));
    return link;
  }
  function renderShelf() {
    const visibleBooks = [...links.values()];
    plates.replaceChildren(...visibleBooks.map(card));
    feedback.textContent = visibleBooks.length ? '' : phrase ? '没找到相符的公开作品。' : filter === 'open' ? '暂时没有空着的下一笔。'
      : filter === 'ended' ? '这里还没有完结篇。' : '还没有作者授权公开的故事。';
    chance.hidden = visibleBooks.length < 2;
  }
  function criteria() {
    const params = new URLSearchParams({ filter });
    if (phrase) params.set('q', phrase);
    return params;
  }
  async function loadShelf(restore = null) {
    const ticket = ++shelfPass;
    const more = byId('moreBooks');
    more.disabled = true;
    chance.disabled = true;
    const params = criteria();
    params.set('page', cursor + 1);
    feedback.textContent = '正在翻书…';
    try {
      const response = await publicRead('?' + params);
      if (ticket !== shelfPass) return;
      for (const item of response.stories) links.set(item.id, item);
      cursor++;
      more.hidden = !response.hasMore;
      more.textContent = '再看几篇';
      renderShelf();
      if (restore) {
        const target = plates.querySelector('[data-story="' + CSS.escape(restore.id) + '"]');
        if (!target && response.hasMore && cursor < restore.pages) return loadShelf(restore);
        if (!catalogue.contains(document.activeElement) || document.activeElement === byId('cfStories')) {
          if (target) {
            target.focus({ preventScroll: true });
            window.scrollBy({ top: target.getBoundingClientRect().top - restore.offset, behavior: 'instant' });
          } else {
            byId('cfStories').focus({ preventScroll: true });
          }
        }
      }
    } catch {
      if (ticket !== shelfPass) return;
      more.hidden = false;
      more.textContent = '重新加载';
      feedback.textContent = '作品暂时加载不了，请检查网络。';
    } finally {
      if (ticket === shelfPass) more.disabled = chance.disabled = false;
    }
  }
  function restartShelf(restore) {
    for (const btn of shelf.querySelectorAll('[data-filter]')) btn.setAttribute('aria-pressed', String(btn.dataset.filter === filter));
    cursor = 0;
    links.clear();
    plates.replaceChildren();
    chance.hidden = byId('moreBooks').hidden = true;
    loadShelf(restore);
  }
  byId('moreBooks').onclick = () => loadShelf();
  chance.onclick = async () => {
    const ticket = shelfPass;
    const params = criteria();
    chance.disabled = true;
    try {
      const { story } = await publicRead('?' + params, 'encounter');
      if (ticket !== shelfPass) return;
      if (story) enterBook(story.id, chance);
      else restartShelf();
    } catch {
      if (ticket === shelfPass) feedback.textContent = '没能翻开故事，请重试。';
    } finally {
      if (ticket === shelfPass) chance.disabled = false;
    }
  };
  function search(next = filter) {
    filter = next;
    phrase = query.value.trim();
    clearQuery.hidden = !phrase;
    toggleSearch.textContent = tools.hidden ? '查找' : phrase || filter !== 'all' ? '重置' : '收起';
    restartShelf();
  }
  function closeSearch() {
    tools.hidden = true;
    toggleSearch.setAttribute('aria-expanded', 'false');
    toggleSearch.textContent = '查找';
    query.value = '';
    clearQuery.hidden = true;
    if (phrase || filter !== 'all') search('all');
    toggleSearch.focus({ preventScroll: true });
  }
  toggleSearch.onclick = () => {
    if (!tools.hidden) return closeSearch();
    tools.hidden = false;
    toggleSearch.setAttribute('aria-expanded', 'true');
    toggleSearch.textContent = '收起';
    query.focus({ preventScroll: true });
  };
  tools.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    closeSearch();
  });
  byId('shelfSearch').onsubmit = event => { event.preventDefault(); search(); };
  clearQuery.onclick = () => { query.value = ''; search(); query.focus(); };
  query.oninput = () => {
    clearQuery.hidden = !query.value;
    if (!query.value && phrase) search();
  };
  for (const btn of shelf.querySelectorAll('[data-filter]')) btn.onclick = () => search(btn.dataset.filter);

  // Keep the search and the return location in this tab. A shared story link
  // contains only the public id, never the search text or a cached excerpt.
  const plainClick = event => !event.defaultPrevented && !event.button &&
    !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
  function enterBook(id, origin) {
    if (bookId !== null || catalogue.hidden) return;
    const point = { id, pages: cursor, offset: origin.getBoundingClientRect().top };
    try { history.pushState({ fromShelf: true }, '', storyUrl(id)); }
    catch { location.assign(storyUrl(id)); return; }
    returnPoint = point;
    changeView();
  }
  plates.addEventListener('click', event => {
    const link = event.target.closest('a[data-story]');
    if (!link || !plainClick(event)) return;
    event.preventDefault();
    enterBook(link.dataset.story, link);
  });
  byId('shelfBack').onclick = event => {
    if (!plainClick(event) || !returnPoint || !history.state?.fromShelf) return;
    event.preventDefault();
    history.back();
  };
  function changeView() {
    const id = currentId();
    if (forwardWritingLink(id) || id === bookId) return;
    flushReading();
    clearView();
    bookId = id;
    window.scrollTo({ top: 0, behavior: 'instant' });
    refresh(true);
  }
  window.addEventListener('popstate', changeView);

  // Explicit bookmarks are local to this browser profile. Don't store any prose.
  const pin = byId('saveBook');
  function savedList() {
    const owner = site.currentAccount();
    if (!owner) return null;
    const name = 'wf_public_shelf_v1:' + owner;
    try {
      const data = JSON.parse(localStorage.getItem(name) || '[]');
      if (Array.isArray(data)) return { name, entries: data.filter(row => row?.id && row.title) };
    } catch { /* browser storage may be disabled */ }
    return null;
  }
  function showPin() {
    const saved = savedList()?.entries.some(entry => entry.id === bookId);
    pin.setAttribute('aria-pressed', String(!!saved));
    pin.textContent = saved ? '移出书房' : '收入书房';
  }
  window.addEventListener('wf-account', () => {
    byId('bookFeedback').textContent = '';
    showPin();
    clearTimeout(scrollTimer);
    scrollTimer = 0;
    if (activeStory) restorePosition();
    else if (withdrawnId === bookId) updateRecent(null);
  });
  window.addEventListener('wf-bookmarks-changed', showPin);
  window.addEventListener('storage', event => {
    if (!event.key || event.key === 'wf_public_shelf_v1:' + site.currentAccount()) showPin();
  });
  pin.onclick = () => {
    const record = savedList();
    const notice = byId('bookFeedback');
    if (!activeStory || !record) {
      notice.textContent = '暂时无法保存，请先复制链接。';
      return;
    }
    const rows = record.entries.filter(row => row.id !== bookId);
    const adding = rows.length === record.entries.length;
    if (adding) rows.unshift({ id: bookId, title: activeStory.title });
    try {
      localStorage.setItem(record.name, JSON.stringify(rows));
      showPin();
      notice.textContent = adding ? '已存入本机书房的「收藏」。' : '已从本机书房移除。';
    } catch { notice.textContent = '本机保存失败，请复制链接。'; }
  };
  byId('copyBook').onclick = async () => {
    const href = new URL(bookId === firstIssue ? '/1' : storyUrl(bookId), document.baseURI).href;
    try {
      await navigator.clipboard.writeText(href);
      byId('bookFeedback').textContent = root.dataset.commaPreview ? '已复制，仅在本机打开。' : '链接已复制。';
    } catch { byId('bookFeedback').textContent = href; }
  };
  byId('bookNames').onclick = event => {
    const hide = reader.toggleAttribute('data-hide-names');
    event.target.textContent = hide ? '查看署名' : '收起署名';
    event.target.setAttribute('aria-pressed', String(!hide));
  };
  // Follow the same character after reflow, including in a single long
  // paragraph. This is transient and never moves the reader's manual mark.
  function readingAnchor() {
    if (!scrollY || !activeStory || document.querySelector('dialog[open]')) return;
    const rect = lines.getBoundingClientRect();
    const x = rect.left + rect.width * .22;
    const y = Math.max(80, innerHeight * .35);
    const para = document.elementFromPoint(x, y)?.closest('#bookLines p');
    if (!para) return;
    const caret = document.caretPositionFromPoint?.(x, y);
    const range = caret ? document.createRange() : document.caretRangeFromPoint?.(x, y);
    if (caret) {
      range.setStart(caret.offsetNode, caret.offset);
      range.collapse(true);
    }
    const anchor = range && para.contains(range.startContainer) && range.getClientRects().length ? range : para;
    const before = anchor.getBoundingClientRect().top;
    return () => {
      if (para.isConnected && !reader.hidden) {
        window.scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: 'instant' });
      }
    };
  }
  const followFocus = () => {
    const restore = readingAnchor();
    if (restore) requestAnimationFrame(restore);
  };
  focusButton.addEventListener('click', followFocus, true);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && reader.classList.contains('wf-focused')) followFocus();
  }, true);
  byId('bookSize').onclick = () => {
    const restore = readingAnchor();
    type = (type + 1) % 3;
    try { localStorage.setItem('wf_public_font', String(type)); } catch { /* optional */ }
    setType();
    restore?.();
  };
  function setType() {
    byId('bookSize').textContent = '字号 · ' + ['小', '中', '大'][type];
    reader.style.setProperty('--cf-size', ['17px', 'clamp(18px,2.18vw,22px)', '25px'][type]);
  }
  let admin = false;
  const desk = byId('photoDesk');
  const prints = byId('prints');
  const savePhoto = byId('savePhoto');
  const issueForm = byId('issueForm');
  const issueNumber = byId('issueNumber');
  const pick = byId('staffPick');
  let selected = '';
  function selectPhoto(key) {
    selected = key;
    for (const button of prints.children) button.setAttribute('aria-pressed', String(button.dataset.photo === key));
    savePhoto.hidden = !activeStory.featured || !key || activeStory.photo === key;
  }
  const columnToggle = byId('openColumns');
  const editor = byId('columnEditor');
  const columnMessage = byId('columnFeedback');
  let columnRequest = 0;
  function clearColumns() {
    columnRequest++;
    columnToggle.setAttribute('aria-expanded', 'false');
    editor.hidden = true;
    editor.inert = false;
    editor.replaceChildren();
    columnMessage.textContent = '';
  }
  async function loadColumns(change) {
    if (!admin || !activeStory?.featured || editor.inert) return;
    const ticket = ++columnRequest;
    const url = site.getApiBases()[0] + '/wf/api/admin/featured/' + encodeURIComponent(bookId) + '/columns';
    const current = () => columnRequest === ticket && admin;
    columnToggle.setAttribute('aria-expanded', 'true');
    editor.hidden = false;
    editor.inert = true;
    columnMessage.textContent = change ? '正在保存…' : '正在读取本周选稿…';
    try {
      if (change) {
        const result = await site.accountFetch(url, {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(change),
        });
        const state = await result.json();
        if (!current()) return;
        if (!result.ok) throw Error(state.error || '选稿未保存。');
      }
      const res = await site.accountFetch(url, { credentials: 'include', cache: 'no-store' });
      const data = await res.json();
      if (!current()) return;
      if (!res.ok) throw Error(data.error || '选稿暂不可用。');
      editor.replaceChildren(make('p', '本周从 ' + data.week + ' 开始，周一零时（北京时间）换期。'));
      for (const slot of ['opening', 'turn']) {
        const opening = slot === 'opening';
        const choices = data.options.filter(item => (item.seq === 1) === opening);
        const picked = data.current[slot];
        const group = document.createElement('div');
        const title = opening ? '每周一个开头' : '本周最意外的一笔';
        group.append(make('h3', title), make('p', picked ? '已选《' + picked.title + '》第 ' + picked.seq + ' 笔' :
          opening ? '自动轮换精选中的连载开篇。' : '选中续写后，会同时摘录上一笔的结尾。'));
        if (choices.length) {
          const select = document.createElement('select');
          select.setAttribute('aria-label', title);
          for (const row of choices) {
            const option = make('option', '第 ' + row.seq + ' 笔　' + row.excerpt);
            option.value = row.seq;
            option.selected = !!picked?.here && row.seq === picked.seq;
            select.append(option);
          }
          const save = make('button', picked ? '替换选稿' : '选入本周');
          save.onclick = () => {
            const { seq, version } = choices[select.selectedIndex];
            loadColumns({ slot, seq, version, week: data.week, remove: false });
          };
          group.append(select, save);
          if (picked?.here) {
            const remove = make('button', opening ? '恢复轮换' : '撤下这一笔');
            remove.onclick = () => {
              const { seq, version } = choices.find(row => row.seq === picked.seq);
              loadColumns({ slot, seq, version, week: data.week, remove: true });
            };
            group.append(remove);
          }
        } else group.append(make('p', opening ? '开篇限连载作品。' : '等这本书有公开的续写后再来选稿。'));
        editor.append(group);
      }
      editor.append(make('p', '“等待很久的故事”自动选取精选中至少七天没人接笔、全文公开且可续写的作品。'));
      columnMessage.textContent = change ? '本周栏目已更新。' : '';
    } catch (error) {
      if (current()) columnMessage.textContent = (error.message || '无法载入选稿。') + ' 请重新打开选稿。';
    } finally {
      if (current()) editor.inert = false;
    }
  }
  columnToggle.onclick = () => editor.hidden ? loadColumns() : clearColumns();

  function updatePick() {
    pick.hidden = !activeStory || !admin;
    pick.textContent = activeStory?.featured ? '撤下首页精选' : '选入首页';
    desk.hidden = pick.hidden || !window.WF_PHOTOS?.size;
    columnToggle.hidden = issueForm.hidden = desk.hidden || !activeStory?.featured;
    clearColumns();
    issueNumber.value = activeStory?.issue || '';
    if (desk.hidden) {
      prints.replaceChildren();
      return;
    }
    if (!prints.childElementCount) {
      for (const [key, photo] of window.WF_PHOTOS) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.photo = key;
        const image = new Image();
        image.alt = '';
        image.style.objectPosition = photo.position;
        image.onerror = () => { image.hidden = true; };
        image.src = photo.src;
        button.append(image, make('span', photo.title));
        button.onclick = () => selectPhoto(key);
        prints.append(button);
      }
    }
    selectPhoto(activeStory.photo || '');
  }
  window.addEventListener('wf-shelf-session', e => { admin = !!e.detail; updatePick(); });
  window.addEventListener('wf-account', () => { admin = false; updatePick(); });
  pick.onclick = () => submitPick(!activeStory?.featured);
  savePhoto.onclick = () => submitPick(true);
  issueForm.onsubmit = async e => {
    e.preventDefault();
    if (!admin || !activeStory?.featured || issueForm.inert) return;
    const picked = activeStory, owner = site.currentAccount();
    const issue = issueNumber.value === '' ? null : issueNumber.valueAsNumber;
    issueForm.inert = pick.disabled = savePhoto.disabled = true;
    try {
      const result = await site.accountFetch(site.getApiBases()[0] + '/wf/api/admin/featured/' + encodeURIComponent(bookId) + '/issue', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issue }),
      });
      const response = await result.json();
      if (owner !== site.currentAccount() || activeStory !== picked || !admin) return;
      if (!result.ok) { byId('bookFeedback').textContent = response.error || '未能保存期号。'; return; }
      picked.issue = response.issue;
      picked.spotlight = response.spotlight;
      updateCredits(picked);
      byId('bookFeedback').textContent = !issue ? '已移除期号。' : response.spotlight ? '已在主页置顶。' : '期号已保存。在管理台置顶该作品后，可在主页展示。';
    } catch {
      if (owner === site.currentAccount() && activeStory === picked) byId('bookFeedback').textContent = '无法保存期号，请检查网络或编辑权限。';
    } finally {
      issueForm.inert = pick.disabled = savePhoto.disabled = false;
    }
  };
  async function submitPick(featured) {
    if (!admin || !activeStory || pick.disabled) return;
    const picked = activeStory, owner = site.currentAccount();
    const updating = picked.featured && featured;
    const request = { featured };
    if (featured && selected) request.photo = selected;
    issueForm.inert = pick.disabled = savePhoto.disabled = prints.inert = true;
    try {
      const result = await site.accountFetch(site.getApiBases()[0] + '/wf/api/admin/featured/' + encodeURIComponent(bookId), {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (!result.ok) throw new Error();
      const response = await result.json();
      if (owner !== site.currentAccount() || activeStory !== picked || !admin) return;
      picked.featured = response.featured;
      picked.photo = response.photo;
      if (!picked.featured) {
        picked.issue = null;
        picked.spotlight = false;
      } else {
        const updated = await publicRead('/' + encodeURIComponent(bookId));
        if (owner !== site.currentAccount() || activeStory !== picked || !admin) return;
        picked.issue = updated.issue;
        picked.spotlight = updated.spotlight;
      }
      updateCredits(picked);
      updatePick();
      byId('bookFeedback').textContent = updating ? '已更换首页配图。' : picked.featured ? '已选入首页。' : '已从首页撤下。';
    } catch {
      if (owner === site.currentAccount() && activeStory === picked) byId('bookFeedback').textContent = '无法修改精选，请检查作品授权和编辑身份。';
    } finally {
      issueForm.inert = pick.disabled = savePhoto.disabled = prints.inert = false;
    }
  }
  // One margin mark per story, local to the confirmed account. Store only
  // the line and paragraph number so a removed edition leaves no prose behind.
  const positionKey = () => {
    const owner = site.currentAccount();
    return owner && 'wf_public_position_v1:' + owner + ':' + bookId;
  };
  const lines = byId('bookLines');
  function setPosition(button) {
    lines.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
    button?.setAttribute('aria-pressed', 'true');
    for (const entry of byId('chapterLinks').children) {
      if (entry.dataset.line === button?.dataset.position.split('-')[0]) entry.setAttribute('aria-current', 'location');
      else entry.removeAttribute('aria-current');
    }
  }
  // A recent read is separate from both the explicit bookmark and the red
  // margin mark. Store only a public title and coordinates, never story text.
  let scrollTimer = 0;
  let readingOwner = null;
  let withdrawnId = null;
  const recentKey = () => 'wf_public_recent_v1:' + site.currentAccount();
  function recentList() {
    try {
      const items = JSON.parse(site.safeStorageGet(recentKey()) || '[]');
      if (Array.isArray(items)) return items.filter(item =>
        typeof item?.id === 'string' && validId(item.id) && typeof item.title === 'string');
    } catch { /* Reading also works without storage. */ }
    return [];
  }
  function updateRecent(position, offset = 0) {
    if (!site.currentAccount() || !bookId) return;
    if (position && readingOwner !== site.currentAccount()) return;
    const items = recentList().filter(item => item.id !== bookId);
    if (position && activeStory) {
      // Retain the history entry, but don't suggest resuming a page already shown in full.
      const end = lines.lastElementChild?.lastElementChild?.getBoundingClientRect().bottom;
      const atEnd = Boolean(end && end <= innerHeight);
      items.unshift({ id: bookId, title: activeStory.title, position, offset, atEnd, updatedAt: Date.now() });
    }
    try { localStorage.setItem(recentKey(), JSON.stringify(items.slice(0, 12))); }
    catch { /* Optional, local to this browser. */ }
  }
  const anchorY = () => Math.round(innerHeight * .33);
  function flushReading() {
    if (!scrollTimer) return;
    clearTimeout(scrollTimer);
    scrollTimer = 0;
    if (!activeStory || !site.currentAccount() || document.querySelector('dialog[open]')) return;
    // Locate the paragraph crossing the upper third, even in focus mode.
    const passages = lines.getElementsByClassName('passage');
    let first = 0, last = passages.length - 1;
    while (first < last) {
      const middle = Math.floor((first + last) / 2);
      if (passages[middle].getBoundingClientRect().bottom < anchorY()) first = middle + 1;
      else last = middle;
    }
    const para = passages[first];
    if (!para) return;
    const box = para.getBoundingClientRect();
    const offset = box.height > innerHeight ? Math.max(0, Math.min(1, (anchorY() - box.top) / box.height)) : 0;
    updateRecent(para.querySelector('[data-position]').dataset.position, offset);
  }
  window.addEventListener('scroll', () => {
    if (!activeStory || !site.currentAccount()) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(flushReading, 220);
  }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushReading(); });
  function restorePosition() {
    const key = positionKey();
    const find = value => /^\d+-\d+$/.test(value) && lines.querySelector('[data-position="' + value + '"]');
    const mark = key && find(site.safeStorageGet(key));
    const start = mark || lines.querySelector('[data-position]');
    setPosition(start);
    if (!key || !start) return;
    // An account switch in another tab must not copy this visit to the
    // newly logged-in reader or to the guest profile left after sign-out.
    if (readingOwner && readingOwner !== site.currentAccount()) return;
    readingOwner = site.currentAccount();
    const resume = new URL(location.href).searchParams.get('resume') === '1';
    const recent = resume && recentList().find(item => item.id === bookId);
    const here = recent && find(recent.position);
    const offset = here && Number.isFinite(recent.offset) ? Math.max(0, Math.min(1, recent.offset)) : 0;
    updateRecent((here || start).dataset.position, offset);
    // Never overrule a visitor who already scrolled before the account check returned.
    if (scrollY || location.hash) return;
    if (here) {
      const box = here.parentElement.getBoundingClientRect();
      if (offset || box.top > innerHeight * .75) {
        window.scrollBy({ top: box.top + offset * box.height - anchorY(), behavior: 'instant' });
      }
    } else if (mark && mark.getBoundingClientRect().top > innerHeight * .8) {
      mark.parentNode.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }
  lines.addEventListener('click', event => {
    const button = event.target.closest('.passage')?.querySelector('[data-position]');
    if (!button || root.dataset.wfFocus || (!event.target.closest('button') && getSelection()?.toString())) return;
    setPosition(button);
    const key = positionKey();
    if (!key) return;
    clearTimeout(scrollTimer);
    scrollTimer = 0;
    readingOwner = site.currentAccount();
    updateRecent(button.dataset.position);
    try { localStorage.setItem(key, button.dataset.position); } catch { /* session only */ }
  });
  const take = byId('takePen');
  const index = byId('bookIndex');
  function expand(control, open) {
    const panel = byId(control.getAttribute('aria-controls'));
    if (open && control === index && !panel.childElementCount) buildIndex(panel);
    panel.hidden = !open;
    control.setAttribute('aria-expanded', String(open));
    if (control === take) take.textContent = open ? '收起规则' : '接笔规则';
    if (open) panel.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
  for (const control of [take, index]) {
    control.onclick = () => expand(control, control.getAttribute('aria-expanded') !== 'true');
  }
  reader.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    for (const control of [take, index]) {
      const panel = byId(control.getAttribute('aria-controls'));
      if (panel.hidden || (control !== event.target && !panel.contains(event.target))) continue;
      event.preventDefault();
      expand(control, false);
      control.focus();
      return;
    }
  });
  // Opening the rules or reading a contribution never claims the pen.
  function showRules(story) {
    expand(take, false);
    const discussion = byId('visitDiscussion');
    const canJoin = !story.openingOnly && story.status === 'in_progress' && story.available;
    take.hidden = !canJoin || !story.relay;
    discussion.hidden = false;
    discussion.textContent = story.openingOnly ? '去站内读后续 →' : story.status === 'completed' ? '站内讨论 →' :
      canJoin ? '前往续写 →' : '进入作品 →';
    discussion.href = detailUrl(story.id);
    if (take.hidden) return;
    const { timeoutHours, limit } = story.relay;
    byId('relayLimit').textContent = '登录后，在作品里点「接力续写」才会接笔。每次一人，限 ' +
      limit.toLocaleString('zh-CN') + ' 字（不计空白）。' + timeoutHours + ' 小时未同步会让笔，已同步的草稿保留。';
  }
  function buildIndex(nav) {
    const current = lines.querySelector('[aria-pressed=true]')?.dataset.position.split('-')[0];
    for (const line of activeStory.lines) {
      const jump = make('button', '第 ' + line.seq + ' 笔');
      jump.type = 'button';
      jump.dataset.line = line.seq;
      if (jump.dataset.line === current) jump.setAttribute('aria-current', 'location');
      const name = make('span', line.byline);
      name.className = 'author';
      jump.append(name, make('span', Array.from(line.content.trim().replace(/\s+/g, ' ')).slice(0, 72).join('')));
      jump.onclick = () => {
        expand(index, false);
        const target = lines.querySelector('[data-position="' + line.seq + '-0"]');
        if (!target) return;
        const section = target.closest('section');
        section.focus({ preventScroll: true });
        section.scrollIntoView({ block: 'start', behavior: 'instant' });
      };
      nav.append(jump);
    }
  }
  function updateCredits(story) {
    byId('bookInfo').textContent = [issueLabel(story), story.sample ? '本机样篇' : '', stateLabel(story),
      story.lines.length > 1 ? story.lines.length + ' 笔' : ''].filter(Boolean).join(' · ');
    reader.classList.toggle('first-issue', story.issue === 1 && story.lines.length === 1);
  }
  function readPage(story) {
    withdrawnId = null;
    activeStory = story;
    setType();
    updatePick();
    byId('bookStatus').textContent = '';
    document.title = story.title + ' · 流浪小说';
    byId('bookName').textContent = story.title;
    focusButton.hidden = byId('bookSize').hidden = false;
    byId('bookNames').hidden = story.lines.length < 2;
    if (story.lines.length < 2) {
      reader.removeAttribute('data-hide-names');
      byId('bookNames').textContent = '收起署名';
      byId('bookNames').setAttribute('aria-pressed', 'true');
    }

    updateCredits(story);
    lines.replaceChildren(...story.lines.map(line => {
      const section = document.createElement('section');
      section.tabIndex = -1;
      section.setAttribute('aria-label', '第 ' + line.seq + ' 笔');
      line.content.split(/\r?\n\s*\r?\n/).forEach((text, index) => {
        const passage = document.createElement('div');
        passage.className = 'passage';
        const marker = document.createElement('button');
        marker.type = 'button';
        marker.dataset.position = line.seq + '-' + index;
        marker.title = '从这里接着读';
        marker.setAttribute('aria-label', '标记第 ' + line.seq + ' 笔第 ' + (index + 1) + ' 段');
        marker.setAttribute('aria-pressed', 'false');
        marker.innerHTML = '<i aria-hidden="true" class="cf-comma"></i>';
        passage.append(marker, make('p', text));
        section.append(passage);
      });
      const label = make('small', (story.lines.length > 1 ? '第 ' + line.seq + ' 笔　' : '') + line.byline);
      label.className = 'author';
      section.append(label);
      if (line.ai) section.append(make('small', '　AI 辅助开篇'));
      return section;
    }));
    showRules(story);
    expand(index, false);
    index.hidden = story.lines.length < 2;
    showPin();
    byId('otherBook').hidden = !story.nextId;
    if (story.nextId) byId('otherBook').href = storyUrl(story.nextId);
    byId('paper').hidden = false;
    restorePosition();
    // A column opens a specific contribution without changing the reader's bookmark.
    const pen = new URLSearchParams(location.search).get('pen');
    if (/^[1-9]\d*$/.test(pen)) {
      const section = lines.querySelector('[data-position="' + pen + '-0"]')?.closest('section');
      if (section) {
        section.focus({ preventScroll: true });
        section.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    }
  }
  // Remove the superseded public text, including generated excerpts and the title.
  function retireEdition() {
    if (reader.classList.contains('wf-focused')) focusButton.click();
    clearBook();
  }
  let resumeTimer;
  function onResume() {
    clearTimeout(resumeTimer);
    if (document.hidden || !activeStory) return;
    resumeTimer = setTimeout(() => {
      if (!activeStory || document.hidden) return;
      refresh(false, true);
    }, 90);
  }
  document.addEventListener('visibilitychange', onResume);
  window.addEventListener('focus', onResume);
  window.addEventListener('online', onResume);
  async function refresh(navigated = false, background = false) {
    const ticket = ++run;
    catalogue.hidden = bookId !== null;
    hallLogin.hidden = !guestHall || catalogue.hidden;
    if (!catalogue.hidden) {
      if (navigated) byId('cfStories').focus({ preventScroll: true });
      restartShelf(navigated && returnPoint);
      return;
    }
    reader.hidden = false;
    if (!validId(bookId)) {
      byId('bookStatus').textContent = '故事链接无效。';
      return;
    }
    if (!background) byId('bookStatus').textContent = '正在翻开故事…';
    try {
      const result = await publicRead('/' + encodeURIComponent(bookId) + '?next=1');
      if (ticket !== run || result.id !== bookId) return;
      if (background && activeStory) {
        if (activeStory.title === result.title && activeStory.openingOnly === result.openingOnly &&
            activeStory.featured === result.featured && activeStory.issue === result.issue && activeStory.status === result.status &&
            JSON.stringify(activeStory.lines) === JSON.stringify(result.lines)) {
          // A change of writer should not move the reader or reset the paragraph marker.
          if (activeStory.available !== result.available) {
            activeStory.available = result.available;
            activeStory.relay = result.relay;
            updateCredits(activeStory);
            showRules(activeStory);
          }
          return;
        }
        retireEdition();
      }
      readPage(result);
      if (navigated && !reader.contains(document.activeElement)) byId('bookName').focus({ preventScroll: true });
    } catch (error) {
      if (ticket !== run || (background && error.status !== 404)) return;
      if (activeStory) retireEdition();
      byId('bookStatus').textContent = error.status === 404 ? '这篇故事目前没有公开。' : '暂时无法打开故事，请稍后重试。';
      if (error.status === 404) {
        withdrawnId = bookId;
        updateRecent(null);
        const visit = make('a', '去站内查看 →');
        visit.href = 'wf.html?project=' + encodeURIComponent(bookId);
        byId('bookStatus').append(visit);
      } else {
        const retry = make('button', '重试');
        retry.onclick = () => refresh();
        byId('bookStatus').append(retry);
      }
    }
  }
  function clearView() {
    run++;
    shelfPass++;
    reader.hidden = catalogue.hidden = true;
    clearTimeout(resumeTimer);
    clearBook();
    plates.replaceChildren();
    links.clear();
  }
  function clearBook() {
    clearTimeout(scrollTimer);
    scrollTimer = 0;
    withdrawnId = null;
    readingOwner = null;
    document.title = '作品大厅 · 流浪小说';
    byId('paper').hidden = true;
    focusButton.hidden = byId('bookSize').hidden = true;
    byId('chapterLinks').replaceChildren();
    byId('bookInfo').textContent = '';
    byId('bookStatus').textContent = '';
    byId('visitDiscussion').removeAttribute('href');
    byId('otherBook').removeAttribute('href');
    byId('bookLines').replaceChildren();
    byId('bookName').textContent = '';
    byId('bookFeedback').textContent = '';
    byId('otherBook').hidden = true;
    activeStory = null;
    updatePick();
  }
  window.addEventListener('pagehide', () => { flushReading(); clearView(); });
  window.addEventListener('pageshow', e => { if (e.persisted) refresh(); });
  refresh();
})();
