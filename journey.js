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
  if (desk) signIn.href = './wf.html?next=home.html%3Fdesk%3Ddrafts';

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
  function setPhoto(img, item) {
    const photo = window.WF_PHOTOS.get(item.photo) || (item.issue === 1 ? {
      src:'./photos/issue-01-door.webp?v=1', title:'门', alt:'楼梯间，一扇紧闭的门。', position:'48% 45%', drawing:true,
    } : null);
    img.hidden = !photo;
    if (!photo) return null;
    img.alt = photo.alt;
    img.src = photo.src;
    img.style.objectPosition = photo.position;
    img.onerror = () => { img.hidden = true; };
    return photo;
  }
  function feature(item) {
    const photo = setPhoto(get('print'), item);
    get('credit').textContent = photo ? '《' + photo.title + '》' + (photo.drawing ? '  AI 插图' : '') : '';
    get('readFeature').href = storyUrl(item);
    get('featureTitle').textContent = item.title;
    const label = item.issue ? '小红书第' + String(item.issue).padStart(2, '0') + '期' : '';
    const ongoing = item.status === 'in_progress';
    get('series').textContent = label && ongoing ? label + '接力活动进行中' : state(item);
    const opening = Array.from((item.content || item.excerpt).trim().replace(/\n{2,}/g,'\n'));
    get('extract').textContent = opening.length > 125 ? opening.slice(0, 115).join('') + '…' : opening.join('');
    get('signature').textContent = [item.bylines.slice(0, 3).join('、'), item.lineCount > 1 ? '共 ' + item.lineCount + ' 笔' : '', item.ai ? 'AI 辅助开篇' : '',
      item.sample ? '本机样篇' : ''].filter(Boolean).join(' · ');
    get('relayNotice').textContent = item.openingOnly ? '仅开篇公开' : !ongoing ? '' :
      item.available ? (item.issue === 1 && item.lineCount === 1 ? '收到这张照片，你会回什么？' : '下一笔，等你来写。') : '这一笔有人在写';
    const join = get('joinRelay');
    join.href = projectUrl(item.id) + '&from=edition';
    join.textContent = item.openingOnly ? '去站内读后续' : item.available ? '前往续写' : '进入作品';
    join.hidden = !ongoing && !item.openingOnly;
    get('feature').hidden = false;
  }
  function selection(item) {
    const link = node('a');
    link.href = storyUrl(item);
    const photo = node('img');
    photo.loading = 'lazy';
    setPhoto(photo, item);
    const heading = node('div');
    heading.append(node('h3', item.title), node('small', state(item)));
    const excerpt = item.excerpt.split(/(?<=[。！？])/u)[0];
    link.append(photo, heading, node('p', excerpt));
    return link;
  }
  let frontId = 0;
  function clearFront() {
    frontId++;
    get('feature').hidden = true;
    get('readFeature').removeAttribute('href');
    get('joinRelay').removeAttribute('href');
    for (const key of ['featureTitle','extract','credit','signature','series','relayNotice','picks','objectLine']) get(key).replaceChildren();
    get('print').removeAttribute('src');
  }
  async function load() {
    const id = ++frontId;
    const status = get('frontStatus');
    status.hidden = false;
    status.textContent = '正在翻开故事…';
    read('things?page=1').then(({items}) => {
      if (id !== frontId) return;
      const item = items?.find(x => x.label);
      if (item) get('objectLine').textContent = [item.label, item.story].filter(Boolean).join('　');
    }).catch(() => {});
    try {
      const { stories } = await read('public/stories?featured=1');
      if (id !== frontId) return;
      const main = stories.find(x => x.spotlight) || stories[0];
      if (!main) {
        status.textContent = '这一期已经收起。';
        return;
      }
      feature(main);
      status.hidden = true;
      const rest = stories.filter(x => x.id !== main.id);
      // Preserve the three black-and-white prints, only with their assigned stories.
      const photos = ['angler','bench','cat'].map(key => rest.find(x => x.photo === key)).filter(Boolean);
      const picks = Array.from(new Set([...photos, ...rest])).slice(0,3);
      get('picks').replaceChildren(...picks.map(selection));
      get('picks').hidden = !picks.length;
    } catch {
      if (id !== frontId) return;
      const retry = node('button', '重新翻开');
      retry.onclick = load;
      status.replaceChildren('暂时无法读取精选。', retry);
    }
  }
  window.addEventListener('pagehide', clearFront);
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
  load();
})();
