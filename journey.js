(() => {
  'use strict';
  const site = window.WF_SITE_CONFIG;
  const get = id => document.getElementById(id);
  const desk = document.documentElement.dataset.journey === 'study';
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
  const manuscripts = owner => localRows('wf_studio_index_v1:', owner);
  const readings = owner => localRows('wf_public_recent_v1:', owner)
    .filter(x => /^\d+-\d+$/.test(x.position));
  window.WF_JOURNEY = Object.freeze({ manuscripts, readings, resumeUrl });

  get('front').hidden = desk;
  get('study').hidden = !desk;
  const signIn = document.querySelector('[data-sign-in]');
  if (desk) {
    signIn.href = './wf.html?next=home.html%3Fdesk%3Ddrafts';
    // Older login returns keep their allowlisted route until the desk loads.
    if (location.pathname.endsWith('/home.html')) history.replaceState(history.state, '', './study.html' + location.hash);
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
  function reset() {
    generation++;
    get('returning').replaceChildren();
    get('returning').hidden = true;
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

  // One personal next step and, when relevant, a reply. Never fetch draft text here.
  async function welcome(member) {
    const owner = site.currentAccount();
    const id = ++generation;
    const place = get('returning');
    const draft = manuscripts(owner).find(x => x.kind === 'book');
    const last = readings(owner).find(x => !x.atEnd);
    const recent = last && (!draft || last.updatedAt > draft.updatedAt)
      ? returnLink('接着读', last.title, resumeUrl(last))
      : draft && returnLink('接着写', draft.title, './studio.html?id=' + encode(draft.id));
    const show = (...links) => {
      if (id !== generation || site.currentAccount() !== owner) return;
      place.replaceChildren(...links.filter(Boolean));
      place.hidden = !place.childElementCount;
    };
    show(recent);
    if (!member) return;
    const [work, news] = await Promise.allSettled([
      read('creator/workspace?view=drafts', true),
      read('messages?limit=12', true),
    ]);
    if (id !== generation || owner !== site.currentAccount()) return;
    const space = work.value?.workspace;
    const pen = space?.drafts?.find(x => x.writing === 1);
    const start = space?.openingDraft;
    const saved = space?.drafts?.[0];
    const current = pen ? returnLink('继续执笔', pen.projectName, projectUrl(pen.projectId) + '&resume=1')
      : recent || (start ? returnLink('接着写', start.title || '未命名开篇', './wf.html?openOpening=1')
        : saved && returnLink('取回续写', saved.projectName, projectUrl(saved.projectId) + '&draft=1'));
    const reply = news.value?.messages?.find(x => x.kind === 'continuation' && x.projectId && x.projectName &&
      x.projectId !== pen?.projectId);
    const notice = reply && returnLink(reply.isRead ? '接力动态' : '新一笔', reply.content,
      projectUrl(reply.projectId) + '&from=notice');
    show(current, notice);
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
    get('shelfPreview').hidden = !links.length;
  }

  function drawThing(item) {
    const art = get('objectArt');
    if (item.photo) {
      const img = node('img');
      img.src = site.getApiBases()[0] + '/wf/api/things/' + encode(item.id) + '/photo?v=' + encode(item.updatedAt);
      img.alt = '';
      img.loading = 'lazy';
      img.onerror = () => img.remove();
      art.append(img);
    } else if (item.sample && item.id === 'demo-ticket') {
      const ticket = node('div');
      ticket.className = 'ticket';
      ticket.append(node('b','渡　船　票'), node('span','江北码头　→　南岸'), node('small','单程　　No. 0128'));
      art.append(ticket);
    }
    get('objectTitle').textContent = item.label;
    get('objectLine').textContent = item.story;
    get('objectByline').textContent = [item.byline, item.sample && '样例'].filter(Boolean).join(' · ');
    get('things').hidden = false;
  }

  let frontId = 0;
  function clearFront() {
    frontId++;
    for (const key of ['feature','encounter','things','shelfPreview','passageError','frontStatus']) get(key).hidden = true;
    for (const key of ['readFeature','joinRelay','passage']) get(key).removeAttribute('href');
    for (const key of ['featureTitle','extract','series','newBooks','objectArt','objectTitle',
      'objectLine','objectByline','sentence','source']) get(key).replaceChildren();
    get('shuffle').onclick = null;
    get('keyArt').removeAttribute('src');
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
    read('things?page=1').then(({items}) => {
      const item = items?.find(x => x.label);
      if (id === frontId && item) drawThing(item);
    }).catch(() => {});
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
