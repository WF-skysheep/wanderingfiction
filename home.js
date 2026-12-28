(() => {
  'use strict';
  const root = document.documentElement;
  let type = Number(window.WF_SITE_CONFIG.safeStorageGet('wf_public_font') || 1);
  if (![0, 1, 2].includes(type)) type = 1;
  // The public shelf never queries the signed-in plaza or unpublished writing.
  const byId = id => document.getElementById(id);
  const site = window.WF_SITE_CONFIG;
  const bookId = new URL(location.href).searchParams.get('story');
  const reader = byId('openBook');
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
  const stateLabel = item => item.status === 'completed' ? '已完结' : item.available ? '等人接笔' : '连载中';
  const issueLabel = item => item.issue ? '小红书第 ' + String(item.issue).padStart(2, '0') + ' 期' : '';
  const query = byId('shelfQuery');
  const clearQuery = byId('shelfClear');
  const chance = byId('chance');
  let filter = 'all', phrase = '', shelfPass = 0;
  let cursor = 0;
  let run = 0;
  let activeStory;
  async function publicRead(path, route = 'stories') {
    const res = await fetch(site.getApiBases()[0] + '/wf/api/public/' + route + path, {
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw Object.assign(new Error('读取失败'), { status: res.status });
    return res.json();
  }
  function card(item) {
    const link = document.createElement('a');
    link.href = storyUrl(item.id);
    const picture = item.sample && pictures.get(item.id);
    const keyArt = item.issue === 1;
    if (picture || keyArt) {
      const image = document.createElement('img');
      image.src = keyArt ? './photos/issue-01-key.webp?v=1' : './docs/brand/covers/' + picture + '.svg?v=1';
      image.alt = keyArt ? 'AI 插图，一把旧钥匙' : '';
      if (keyArt) image.className = 'issue-key';
      image.onerror = () => {
        const cover = make('span', Array.from(item.excerpt).slice(0, 22).join(''));
        cover.className = 'type-cover';
        cover.setAttribute('aria-hidden', 'true');
        image.replaceWith(cover);
      };
      image.width = 320;
      image.height = 155;
      link.append(image);
    } else {
      const cover = make('span', Array.from(item.excerpt).slice(0, 22).join(''));
      cover.className = 'type-cover';
      cover.setAttribute('aria-hidden', 'true');
      link.append(cover);
    }
    const title = make('strong', item.title);
    if (item.spotlight) title.append(make('em', '置顶'));
    link.append(title, make('span', item.excerpt),
      make('small', [issueLabel(item), item.sample ? '样篇' : '', item.ai ? 'AI 辅助开篇' : '', stateLabel(item),
        item.bylines.slice(0, 2).join('、') + (item.authorCount > 2 ? ' 等' : '')].filter(Boolean).join(' · ')));
    return link;
  }
  function choose(books) {
    const pool = books.filter(book => book.id !== bookId);
    return pool.length ? storyUrl(pool[Math.floor(Math.random() * pool.length)].id) : '';
  }
  function renderShelf() {
    const visibleBooks = [...links.values()];
    plates.replaceChildren(...visibleBooks.map(card));
    feedback.textContent = visibleBooks.length ? '' : phrase ? '没找到相符的公开作品。' : filter === 'open' ? '暂时没有空着的下一笔。'
      : filter === 'ended' ? '这里还没有完结篇。' : '还没有作者授权公开的故事。';
    chance.hidden = !visibleBooks.some(book => book.id !== bookId);
    const nextStory = choose(visibleBooks);
    byId('otherBook').hidden = !nextStory;
    if (nextStory) byId('otherBook').href = nextStory;
  }
  function criteria() {
    const params = new URLSearchParams({ filter });
    if (phrase) params.set('q', phrase);
    return params;
  }
  async function loadShelf() {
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
    } catch {
      if (ticket !== shelfPass) return;
      more.hidden = false;
      more.textContent = '重新加载';
      feedback.textContent = '书架暂时打不开，请检查网络。';
    } finally {
      if (ticket === shelfPass) more.disabled = chance.disabled = false;
    }
  }
  function restartShelf() {
    for (const btn of shelf.querySelectorAll('[data-filter]')) btn.setAttribute('aria-pressed', String(btn.dataset.filter === filter));
    cursor = 0;
    links.clear();
    plates.replaceChildren();
    chance.hidden = byId('otherBook').hidden = byId('moreBooks').hidden = true;
    loadShelf();
  }
  byId('moreBooks').onclick = loadShelf;
  chance.onclick = async () => {
    const ticket = shelfPass;
    const params = criteria();
    if (bookId && /^[\w-]{1,128}$/.test(bookId)) params.set('except', bookId);
    chance.disabled = true;
    try {
      const { story } = await publicRead('?' + params, 'encounter');
      if (ticket !== shelfPass) return;
      if (story && story.id !== bookId) location.assign(storyUrl(story.id));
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
    restartShelf();
  }
  byId('shelfSearch').onsubmit = event => { event.preventDefault(); search(); };
  clearQuery.onclick = () => { query.value = ''; search(); query.focus(); };
  query.oninput = () => {
    clearQuery.hidden = !query.value;
    if (!query.value && phrase) search();
  };
  for (const btn of shelf.querySelectorAll('[data-filter]')) btn.onclick = () => search(btn.dataset.filter);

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
    if (activeStory) restorePosition();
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
    const href = new URL(storyUrl(bookId), location.href).href;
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
  byId('bookSize').onclick = () => {
    type = (type + 1) % 3;
    try { localStorage.setItem('wf_public_font', String(type)); } catch { /* optional */ }
    setType();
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
  function updatePick() {
    pick.hidden = !activeStory || !admin;
    pick.textContent = activeStory?.featured ? '撤下首页精选' : '选入首页';
    desk.hidden = pick.hidden || !window.WF_PHOTOS?.size;
    issueForm.hidden = desk.hidden || !activeStory?.featured;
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
      restartShelf();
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
      restartShelf();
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
  function restorePosition() {
    const key = positionKey();
    const saved = key && site.safeStorageGet(key);
    const match = saved && /^\d+-\d+$/.test(saved) && lines.querySelector('[data-position="' + saved + '"]');
    setPosition(match || lines.querySelector('[data-position]'));
    if (match && match.getBoundingClientRect().top > innerHeight * .8 && !scrollY && !location.hash) {
      match.parentNode.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }
  lines.addEventListener('click', event => {
    const button = event.target.closest('.passage')?.querySelector('[data-position]');
    if (!button || root.dataset.wfFocus || (!event.target.closest('button') && getSelection()?.toString())) return;
    setPosition(button);
    const key = positionKey();
    if (!key) return;
    try { localStorage.setItem(key, button.dataset.position); } catch { /* session only */ }
  });
  const take = byId('takePen');
  const index = byId('bookIndex');
  function expand(control, open) {
    byId(control.getAttribute('aria-controls')).hidden = !open;
    control.setAttribute('aria-expanded', String(open));
  }
  for (const control of [take, index]) {
    control.onclick = () => expand(control, control.getAttribute('aria-expanded') !== 'true');
  }
  // Opening the rules or reading a contribution never claims the pen.
  function showRules(story) {
    expand(take, false);
    take.hidden = !story.available || !story.relay;
    if (take.hidden) return;
    const { timeoutHours, limit } = story.relay;
    byId('relayLimit').textContent = '登录后在作品页主动接笔，一次一人。每笔最多 ' +
      limit.toLocaleString('zh-CN') + ' 个非空白字符。' + timeoutHours + ' 小时未同步新稿，笔会让给下一位，已同步的草稿仍会保留。';
    byId('penVisit').href = 'wf.html?project=' + encodeURIComponent(story.id);
  }
  function showIndex(story) {
    expand(index, false);
    index.hidden = story.lines.length < 2;
    const nav = byId('chapterLinks');
    nav.replaceChildren();
    if (index.hidden) return;
    for (const line of story.lines) {
      const jump = make('button', '第 ' + line.seq + ' 笔');
      jump.type = 'button';
      jump.dataset.line = line.seq;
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
      story.lines.length + ' 笔'].filter(Boolean).join(' · ');
    byId('relayInvite').hidden = story.issue !== 1 || !story.available || story.lines.length !== 1;
  }
  function readPage(story) {
    activeStory = story;
    setType();
    updatePick();
    byId('bookStatus').textContent = '';
    document.title = story.title + ' · 流浪小说';
    byId('bookName').textContent = story.title;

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
      const label = make('small', '第 ' + line.seq + ' 笔　' + line.byline);
      label.className = 'author';
      section.append(label);
      if (line.ai) section.append(make('small', '　AI 辅助开篇'));
      return section;
    }));
    showRules(story);
    showIndex(story);
    showPin();
    byId('paper').hidden = false;
    restorePosition();
  }
  async function refresh() {
    const ticket = ++run;
    restartShelf();
    if (bookId === null) return;
    if (!bookId || !/^[A-Za-z0-9_-]{1,128}$/.test(bookId)) return;
    reader.hidden = false;
    byId('bookStatus').textContent = '正在翻开故事…';
    try {
      const result = await publicRead('/' + encodeURIComponent(bookId));
      if (ticket === run && result.id === bookId) readPage(result);
    } catch (error) {
      if (ticket !== run) return;
      byId('bookStatus').textContent = error.status === 404 ? '这篇故事目前没有公开。' : '暂时无法打开故事，请稍后重试。';
      if (error.status !== 404) {
        const retry = make('button', '重试');
        retry.onclick = refresh;
        byId('bookStatus').append(retry);
      }
    }
  }
  window.addEventListener('pagehide', () => {
    run++;
    shelfPass++;
    document.title = '公开书架 · 流浪小说';
    byId('paper').hidden = true;
    byId('chapterLinks').replaceChildren();
    byId('bookInfo').textContent = '';
    byId('penVisit').removeAttribute('href');
    byId('otherBook').removeAttribute('href');
    byId('bookLines').replaceChildren();
    byId('bookName').textContent = '';
    byId('bookFeedback').textContent = '';
    byId('otherBook').hidden = true;
    plates.replaceChildren();
    activeStory = null;
    links.clear();
  });
  window.addEventListener('pageshow', e => { if (e.persisted) refresh(); });
  refresh();
})();
