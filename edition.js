(() => {
  'use strict';
  // Keep previous preview links valid. The cover itself has no account UI.
  const params = new URLSearchParams(location.search);
  if (params.has('story') || params.has('shelf') || params.has('desk') || location.hash === '#meet') {
    location.replace('./shelf.html' + location.search + location.hash);
    return;
  }
  const $ = id => document.getElementById(id);
  const leaf = $('leaf');
  const footer = document.querySelector('.edition footer');
  const state = $('editionState');
  const folio = document.querySelector('.folio');
  const storyLink = $('leafLink');
  const read = $('readOn');
  const relay = $('joinRelay');
  const relayNotice = $('relayNotice');
  const prev = $('prev');
  const next = $('next');
  let picks = [];
  let pos = 0;
  let page = 0;
  let more = false;
  let generation = 0;
  let waiting = false;
  const nr = n => String(n).padStart(2, '0');
  // Editorial line endings for these six prints only. Original words and
  // punctuation always come from the published text, including after edits.
  const cuts = new Map([
    ['preview-train', [7, 14, 24]], ['preview-key', [9, 16, 21]],
    ['preview-bowls', [5, 15]], ['preview-comb', [5, 12, 19]],
    ['preview-music', [8, 12]], ['preview-flat', [6, 14, 19, 27]],
  ]);
  const print = $('print');
  const frame = print.querySelector('.frame');
  function illustrate(key, issue) {
    const drawing = issue === 1 && !key;
    const photo = drawing ? {
      src: './photos/issue-01-door.webp?v=1', title: '门', position: '50% 54%',
      alt: '一张黑白插图，楼道斜照进来的光落在一扇紧闭的门上。',
    } : window.WF_PHOTOS?.get(key);
    frame.replaceChildren();
    print.hidden = !photo;
    if (!photo) return;
    const image = new Image();
    image.fetchPriority = 'high';
    image.alt = photo.alt;
    image.style.objectPosition = photo.position;
    image.draggable = false;
    image.onload = () => image.classList.add('ready');
    image.onerror = () => {
      if (image.parentNode === frame) print.hidden = true;
    };
    print.querySelector('figcaption').textContent = '《' + photo.title + '》' + (drawing ? '　AI 插图' : '');
    frame.append(image);
    image.src = photo.src;
  }

  function showRelay(item) {
    // The activity stays open while someone holds the pen. The lobby handles sign-in.
    const active = item?.issue === 1 && item.spotlight && item.status === 'in_progress';
    relay.hidden = relayNotice.hidden = !active;
    if (active) relay.href = './wf.html?project=' + encodeURIComponent(item.id) + '&from=edition';
    else relay.removeAttribute('href');
    return active;
  }

  function show(item, animate = false) {
    // Typeset only continuous text from the opening. Never generate a substitute quote.
    const source = Array.from(item.content.trim()).slice(0, 150).join('');
    const passage = source.split(/(?<=[。！？!?])|[\r\n]+/u).map(line => line.trim()).filter(Boolean);
    const blocks = source.split(/\r?\n\s*\r?\n/);
    const firstIssue = item.issue === 1 && blocks[0].length <= 33 && /^「.{1,26}」$/u.test(blocks[1] || '');
    const intro = firstIssue ? blocks[0] :
      passage.length > 1 && Array.from(passage[0]).length <= 33 ? passage.shift() : '';
    const text = Array.from(firstIssue ? blocks[1] : passage[0] || source);
    // Keep the author's short lines together when they need to wrap on a phone.
    $('opening').replaceChildren(...intro.split(/[\r\n]+/).filter(Boolean).map(line => {
      const span = document.createElement('span');
      span.textContent = line;
      return span;
    }));
    $('opening').hidden = !intro;
    const excerpt = text.length > 34 ? text.slice(0, 32).join('') + '…' : text.join('');
    const headline = $('quote');
    headline.replaceChildren();
    const ends = firstIssue ? [7, 13, 21] : item.sample && cuts.get(item.id);
    const composed = ends && ends.at(-1) === text.length;
    const parts = composed
      ? ends.map((end, i) => text.slice(ends[i - 1] || 0, end).join(''))
      : excerpt.split(/(?<=[，,；：])/u);
    headline.dataset.measure = composed ? String(Math.max(...parts.map(line => Array.from(line).length))) : '';
    for (const part of parts) {
      const span = document.createElement('span');
      span.textContent = part;
      const size = Array.from(part).length;
      if (composed) span.className = 'verse';
      else if (size <= 13) span.className = size <= 8 ? 'phrase' : 'clause';
      headline.append(span);
    }
    leaf.dataset.fit = text.length <= 14 ? 'short' : text.length <= 25 ? 'regular' : 'long';
    illustrate(item.photo, item.issue);
    const url = './shelf.html?story=' + encodeURIComponent(item.id);
    storyLink.href = read.href = url;
    const activeRelay = showRelay(item);
    read.firstChild.textContent = item.openingOnly ? '阅读开篇 ' :
      !activeRelay && item.issue && item.available ? '读完，接着写 ' : '阅读全文 ';
    leaf.querySelector('.source').hidden = false;
    $('storyTitle').textContent = '《' + item.title + '》';
    leaf.querySelector('.source span').textContent = [item.issue && !activeRelay ? '小红书 · 第 ' + nr(item.issue) + ' 期' : '',
      item.bylines.join('、'), item.ai ? 'AI 辅助开篇' : '',
      item.sample ? '本机样篇' : ''].filter(Boolean).join('　·　');
    folio.textContent = nr(pos + 1) + ' / ' + nr(picks.length) + (more ? '+' : '');
    state.hidden = true;
    leaf.hidden = footer.hidden = false;
    $('browse').hidden = picks.length < 2 && !more;
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      leaf.animate?.([{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { duration: 220 });
    }
  }
  function intermission() {
    showRelay(null);
    state.hidden = footer.hidden = $('opening').hidden = leaf.querySelector('.source').hidden = true;
    storyLink.removeAttribute('href');
    read.removeAttribute('href');
    $('quote').textContent = '待续';
    leaf.dataset.fit = 'short';
    illustrate('cape');
    leaf.hidden = false;
  }
  async function turn(offset) {
    if (waiting || !picks.length) return;
    if (offset > 0 && pos === picks.length - 1 && more) return fetchPage(true);
    pos = (pos + offset + picks.length) % picks.length;
    show(picks[pos], true);
  }
  async function fetchPage(append) {
    const step = ++generation;
    waiting = true;
    try {
      const res = await fetch(window.WF_SITE_CONFIG.getApiBases()[0] +
        '/wf/api/public/stories?featured=1&page=' + (page + 1),
        { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8500) });
      if (!res.ok) throw Error();
      const result = await res.json();
      if (step !== generation) return;
      page++;
      const index = picks.length;
      for (const item of result.stories) {
        if (item.featured && item.content?.trim() && !picks.some(book => book.id === item.id)) picks.push(item);
      }
      more = !!result.hasMore;
      if (!picks.length) return intermission();
      if (append) pos = index % picks.length;
      else pos = Math.max(0, picks.findIndex(item => item.id === history.state?.featuredStory));
      show(picks[pos], append);
    } catch {
      if (step !== generation) return;
      state.textContent = '故事暂时没能加载。';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = '重试';
      retry.onclick = () => fetchPage(append);
      state.append(retry);
      state.hidden = false;
    } finally {
      if (step === generation) waiting = false;
    }
  }
  const remember = () => {
    try {
      if (picks[pos]) history.replaceState({ featuredStory: picks[pos].id }, '', location.href);
    } catch { /* private browsing may disable history writes */ }
  };
  prev.onclick = () => turn(-1);
  next.onclick = () => turn(1);
  $('enterSite').addEventListener('click', remember);
  relay.addEventListener('click', remember);
  read.addEventListener('click', remember);
  storyLink.addEventListener('click', event => {
    if (getSelection()?.toString()) event.preventDefault();
    else remember();
  });
  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      turn(event.key === 'ArrowRight' ? 1 : -1);
    }
  });
  let origin;
  leaf.addEventListener('touchstart', e => { origin = e.touches.length === 1 && e.touches[0]; }, { passive: true });
  leaf.addEventListener('touchend', e => {
    if (!origin || e.touches.length || getSelection()?.toString()) return;
    const dx = e.changedTouches[0].clientX - origin.clientX;
    const dy = e.changedTouches[0].clientY - origin.clientY;
    origin = null;
    if (Math.abs(dx) > Math.max(60, 2 * Math.abs(dy))) turn(dx < 0 ? 1 : -1);
  }, { passive: true });
  window.addEventListener('pagehide', () => {
    remember();
    generation++;
    showRelay(null);
    leaf.hidden = footer.hidden = state.hidden = true;
    storyLink.removeAttribute('href');
    read.removeAttribute('href');
    waiting = more = false;
    origin = null;
    picks = [];
    page = pos = 0;
    $('quote').replaceChildren();
    illustrate(null);
    $('opening').textContent = folio.textContent = '';
    $('storyTitle').textContent = leaf.querySelector('.source span').textContent = '';
  });
  window.addEventListener('pageshow', e => { if (e.persisted) fetchPage(false); });
  state.hidden = false;
  fetchPage(false);
})();
