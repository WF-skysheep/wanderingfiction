(() => {
  'use strict';
  const site = window.WF_SITE_CONFIG;
  const get = id => document.getElementById(id);
  const desk = document.documentElement.dataset.journey === 'study';
  const writingHint = get('privateWriting')?.querySelector('small');
  const initialWritingHint = writingHint?.textContent;
  const encode = encodeURIComponent;
  const node = (tag, label) => {
    const el = document.createElement(tag);
    if (label) el.textContent = label;
    return el;
  };
  const storyUrl = item => './shelf.html?story=' + encode(item.id);
  const resumeUrl = item => storyUrl(item) + '&resume=1';
  const projectUrl = id => './wf.html?project=' + encode(id);
  function localRows(name, owner) {
    if (!owner || owner !== site.currentAccount()) return [];
    try {
      const rows = JSON.parse(site.safeStorageGet(name + owner));
      if (!Array.isArray(rows)) return [];
      return rows.filter(x => x && /^[\w-]{1,128}$/.test(x.id) && typeof x.title === 'string')
        .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12);
    } catch { return []; }
  }
  function manuscripts(owner, works) {
    const local = localRows('wf_studio_index_v1:', owner);
    if (!Array.isArray(works) || !owner || owner !== site.currentAccount()) return local;
    const byId = new Map(works.map(work => [work.id, { ...work, cloud:true }]));
    for (const row of local) if (!row.cloud || row.pending) byId.set(row.id, row);
    return Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  const readings = owner => localRows('wf_public_recent_v1:', owner)
    .filter(x => /^\d+-\d+$/.test(x.position));
  window.WF_JOURNEY = Object.freeze({ manuscripts, readings, resumeUrl });

  const signIn = document.querySelector('[data-sign-in]');
  // Old bookmarks and the allowlisted account return URL still use ?desk.
  if (!desk && ['1','drafts'].includes(new URLSearchParams(location.search).get('desk'))) {
    location.replace('./study.html' + location.hash);
    return;
  }

  async function read(path, personal = false) {
    const url = site.getApiBases()[0] + '/wf/api/' + path;
    const res = await (personal ? site.accountFetch : fetch)(url, {
      cache:'no-store', credentials: personal ? 'include' : 'omit', signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw Error('暂时无法读取');
    return res.json();
  }

  let generation = 0;
  function closeFinished() {
    if (!desk) return;
    get('toggleFinished').setAttribute('aria-expanded', 'false');
    get('finishedList').hidden = true;
    get('finishedList').replaceChildren();
  }
  async function loadFinished(page = 1) {
    const list = get('finishedList');
    const marker = node('p', '正在翻阅…');
    list.append(marker);
    try {
      const result = await read('projects?summary=1&scope=together&limit=10&page=' + page, true);
      if (!marker.isConnected) return;
      for (const book of result.projects) {
        const link = node('a', book.name);
        link.href = projectUrl(book.id) + '&history=1';
        list.append(link);
      }
      if (!list.querySelector('a')) list.append(node('p', '和别人接力写完的故事，会收在这里。'));
      if (result.hasMore) {
        const more = node('button', '查看更多');
        more.onclick = () => { more.remove(); loadFinished(page + 1); };
        list.append(more);
      }
      marker.remove();
    } catch {
      if (!marker.isConnected) return;
      const retry = node('button', '暂时无法读取，点击重试');
      retry.onclick = () => { retry.remove(); loadFinished(page); };
      marker.replaceWith(retry);
    }
  }
  if (desk) get('toggleFinished').onclick = () => {
    if (!get('finishedList').hidden) return closeFinished();
    get('toggleFinished').setAttribute('aria-expanded', 'true');
    get('finishedList').hidden = false;
    loadFinished();
  };
  function reset() {
    closeFinished();
    generation++;
    if (!desk) {
      get('returning').replaceChildren();
      syncProgress();
      writingHint.textContent = initialWritingHint;
    }
    for (const link of document.querySelectorAll('[data-signed]')) link.hidden = true;
    for (const link of document.querySelectorAll('[data-target]')) link.href = './wf.html?next=' + encode(link.dataset.target);
    signIn.hidden = false;
  }
  window.addEventListener('wf-account', reset);
  window.addEventListener('pagehide', reset);

  function returnLink(label, title, href) {
    const link = node('a');
    link.href = href;
    const arrow = node('span', '→');
    arrow.setAttribute('aria-hidden','true');
    link.append(node('small', label), node('strong', title), arrow);
    return link;
  }

  // One return action. Reuse an existing reader link or the featured work's
  // button when possible, keeping the public reader separate from private drafts.
  function syncProgress() {
    const place = get('returning');
    const current = place.firstElementChild;
    const reading = current?.dataset.reading;
    const writing = current?.dataset.writing;
    const join = get('joinRelay');
    let merged = false;
    for (const book of document.querySelectorAll('#readFeature[href], #passage[href], #newBooks a')) {
      const href = book.getAttribute('href').replace(/&resume=1$/, '');
      book.setAttribute('href', reading === href ? current.getAttribute('href') : href);
      if (reading === href) merged = true;
      if (book.id === 'readFeature' && !join.hidden) {
        const resume = writing === href;
        join.href = resume ? current.href : join.dataset.original;
        join.textContent = resume ? current.firstElementChild.textContent : join.dataset.label;
        if (resume) merged = true;
      }
      if (book.parentElement.id === 'newBooks') book.hidden = writing === href;
    }
    get('shelfPreview').hidden = !get('newBooks').querySelector('a:not([hidden])');
    place.hidden = !current || merged;
  }

  // The bell and the activity tab already cover notifications.
  async function welcome(member) {
    const owner = site.currentAccount();
    const id = ++generation;
    const place = get('returning');
    const draft = manuscripts(owner).find(x => x.kind === 'book');
    const last = readings(owner).find(x => !x.atEnd);
    writingHint.textContent = draft ? '接着写' : initialWritingHint;
    const recent = last && returnLink('接着读', last.title, resumeUrl(last));
    if (recent) recent.dataset.reading = storyUrl(last);
    place.replaceChildren(...(recent ? [recent] : []));
    syncProgress();
    if (!member) return;
    read('studio', true).then(({ works }) => {
      if (id !== generation || site.currentAccount() !== owner) return;
      writingHint.textContent = manuscripts(owner, works).some(x => x.kind === 'book') ? '接着写' : initialWritingHint;
    }).catch(() => {});
    const work = await read('creator/workspace?view=drafts', true).catch(() => null);
    if (id !== generation || site.currentAccount() !== owner || !work?.workspace) return;
    const space = work.workspace;
    const pen = space.drafts?.find(x => x.writing === 1);
    const start = space.openingDraft;
    const saved = space.drafts?.[0];
    if (pen || (!recent && !start && saved)) {
      const story = pen || saved;
      const url = projectUrl(story.projectId) + (pen ? '&resume=1' : '&draft=1');
      const link = returnLink(pen ? '继续执笔' : '取回续写', story.projectName, url);
      link.dataset.writing = storyUrl({ id:story.projectId });
      place.replaceChildren(link);
    } else if (!recent && start) {
      place.replaceChildren(returnLink('接着写', start.title || '未命名开篇', './wf.html?openOpening=1'));
    }
    syncProgress();
  }
  window.addEventListener('wf-session', ({ detail }) => {
    const member = detail.loggedIn && !detail.emailBindRequired;
    signIn.hidden = member;
    for (const link of document.querySelectorAll('[data-signed]')) link.hidden = !member;
    for (const link of document.querySelectorAll('[data-target]')) {
      link.href = member ? './' + link.dataset.target : './wf.html?next=' + encode(link.dataset.target);
    }
    if (!desk) welcome(member);
    else if (!member) {
      closeFinished();
      for (const id of ['homeWriting','homeTasks','homePractice']) get(id).textContent = '';
    }
  });
  if (desk) {
    setTimeout(() => {
      if (get('waiting').hidden) return;
      const retry = node('a', '暂时无法打开书房，点此重试');
      retry.href = './study.html';
      get('waiting').replaceChildren(retry);
    }, 9000);
    return;
  }
  function state(item) {
    return item.openingOnly ? '公开开篇' : item.status === 'completed' ? '已完结' :
      item.available ? '等人接笔' : '有人在写';
  }
  const credit = (author, item) => [author, item.ai && 'AI 辅助开篇', item.sample && '样篇'].filter(Boolean).join(' · ');

  function feature(item) {
    const ongoing = item.status === 'in_progress';
    const label = item.issue ? '小红书第' + String(item.issue).padStart(2, '0') + '期' : '';
    get('series').textContent = label && ongoing ? label + (item.available ? '接力活动进行中' : ' · 有人在写') : state(item);
    const art = get('keyArt');
    art.hidden = item.issue !== 1;
    art.onerror = () => { art.hidden = true; };
    if (!art.hidden) art.src = art.dataset.src;
    get('readFeature').href = storyUrl(item);
    get('featureTitle').textContent = item.title;
    get('extract').textContent = item.excerpt.split(/(?<=[。！？])/u)[0];
    const join = get('joinRelay');
    join.href = projectUrl(item.id) + '&from=edition';
    join.textContent = ongoing && !item.available ? '进入作品' : item.openingOnly ? '去站内读后续' : '前往续写';
    join.dataset.original = join.getAttribute('href');
    join.dataset.label = join.textContent;
    join.hidden = !ongoing && !item.openingOnly;
    get('feature').hidden = false;
  }

  // The public reader supplies Beijing wall time. Avoid parsing it in the visitor's zone.
  function displayDate(stamp, today) {
    if (!stamp) return '';
    const day = stamp.slice(0, 10);
    if (day === today) return '今天 ' + stamp.slice(11, 16);
    if (day.slice(0, 4) !== today.slice(0, 4)) return day;
    return Number(day.slice(5, 7)) + '月' + Number(day.slice(8)) + '日';
  }

  function drawShelf(stories, except) {
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Shanghai' }).format();
    const links = stories.filter(x => !x.spotlight && x.id !== except).slice(0, 3).map(item => {
      const link = node('a');
      link.href = storyUrl(item);
      const line = item.latest;
      const description = !line ? item.bylines.join('、') : line.byline +
        (line.seq === 1 ? ' 写了开篇' : ' 接了第 ' + line.seq + ' 笔');
      const time = node('time', displayDate(line?.createdAt, today));
      if (line) {
        time.dateTime = line.createdAt.replace(' ', 'T') + '+08:00';
        time.title = line.createdAt;
      }
      link.append(node('h3', item.title), node('small', credit(description, item)),
        time, node('span', state(item)));
      return link;
    });
    get('newBooks').replaceChildren(...links);
    syncProgress();
  }

  let frontId = 0;
  function clearFront() {
    frontId++;
    for (const key of ['feature','encounter','shelfPreview','passageError','frontStatus']) get(key).hidden = true;
    for (const key of ['readFeature','joinRelay','passage']) get(key).removeAttribute('href');
    for (const key of ['featureTitle','extract','series','newBooks','sentence','source']) get(key).replaceChildren();
    get('shuffle').onclick = null;
    get('keyArt').removeAttribute('src');
    syncProgress();
  }
  async function encounter(id, stories, last = '') {
    const button = get('shuffle');
    const omit = stories.find(x => x.spotlight)?.id || '';
    const params = new URLSearchParams({ filter:'open', omit, except:last });
    button.disabled = true;
    get('passageError').hidden = true;
    try {
      let result = await read('public/encounter?' + params);
      if (!result.story && id === frontId) {
        params.set('filter','all');
        result = await read('public/encounter?' + params);
      }
      if (id !== frontId) return;
      const item = result.story;
      get('encounter').hidden = !item;
      if (!item) {
        get('passage').removeAttribute('href');
        get('sentence').textContent = get('source').textContent = '';
        drawShelf(stories);
        return;
      }
      get('passageTitle').textContent = item.available ? '等人接笔' : '偶遇一段';
      get('sentence').textContent = item.excerpt;
      get('source').textContent = '《' + item.title + '》第 ' + item.seq + ' 笔 · ' + credit(item.byline, item);
      get('passage').href = storyUrl(item);
      button.hidden = !result.hasMore;
      button.onclick = () => encounter(id, stories, item.id);
      drawShelf(stories, item.id);
    } catch {
      if (id !== frontId || !last) return;
      get('passageError').textContent = '暂时换不了，稍后再试。';
      get('passageError').hidden = false;
    } finally {
      if (id === frontId) button.disabled = false;
    }
  }
  async function load() {
    clearFront();
    const id = frontId;
    const status = get('frontStatus');
    try {
      const { stories } = await read('public/stories?activity=1');
      if (id !== frontId) return;
      const main = stories.find(x => x.spotlight);
      if (main) feature(main);
      drawShelf(stories);
      encounter(id, stories);
    } catch {
      if (id !== frontId) return;
      const retry = node('button', '重试');
      retry.onclick = load;
      status.replaceChildren('暂时无法读取故事。', retry);
      status.hidden = false;
    }
  }
  window.addEventListener('pagehide', clearFront);
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
  load();
})();
