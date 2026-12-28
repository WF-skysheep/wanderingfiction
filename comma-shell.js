(() => {
  'use strict';
  const site = window.WF_SITE_CONFIG;
  const page = document.body.dataset.wfPage;
  const local = document.documentElement.dataset.commaPreview === 'local';
  const tools = document.querySelector('.home-tools');
  if (!tools) return;
  const journey = document.documentElement.dataset.journey;
  const desk = journey === 'study';
  const dialog = document.createElement(desk ? 'section' : 'dialog');
  dialog.className = 'cf-index';
  dialog.setAttribute('aria-labelledby', 'cfShelfTitle');
  dialog.innerHTML = `
    <header><h2 id="cfShelfTitle">我的书房</h2>
      <button type="button" class="cf-close" aria-label="关闭书房" autofocus>×</button></header>
    <div class="cf-study">
      <div class="cf-choices" role="group" aria-label="我的书房分类">
        <button type="button" data-list="drafts" data-member>草稿</button>
        <button type="button" data-list="local">本机</button>
        <button type="button" data-list="mine" data-member>我写的</button>
        <button type="button" data-list="marks">收藏</button>
        <button type="button" data-list="recent" data-member>读过</button>
        <button type="button" data-list="saved" data-member>追更</button>
      </div>
      <div class="cf-pages" aria-live="polite"></div>
      <div class="cf-more">
        <a data-for="local" href="studio.html?library=1">全部私稿</a>
        <a data-for="drafts" href="things.html#drafts">无用之物草稿</a>
        <a data-for="drafts" href="practice.html#history">练笔档案</a>
        <a data-for="mine" href="wf.html#works">全部作品</a>
        <a data-for="mine" href="things.html#mine">无用之物发表记录</a>
        <a data-for="saved" href="wf.html#activity">追更动态</a>
        <a data-guest href="wf.html?next=home.html%3Fdesk%3Ddrafts">登录看草稿</a>
      </div>
    </div>`;
  if (desk) {
    dialog.querySelector('header').remove();
    dialog.removeAttribute('aria-labelledby');
    dialog.setAttribute('aria-label', '书房目录');
    const tabs = dialog.querySelector('.cf-choices');
    const category = name => tabs.querySelector('[data-list="' + name + '"]');
    category('drafts').textContent = '在写';
    category('drafts').removeAttribute('data-member');
    category('recent').removeAttribute('data-member');
    category('local').remove();
    tabs.append(category('recent'), category('marks'), category('mine'), category('saved'));
    dialog.querySelector('[data-for="local"]').dataset.for = 'drafts';
    dialog.querySelector('[data-guest]').textContent = '登录查看站内草稿';
    dialog.querySelector('[href="things.html#drafts"]').remove();
    dialog.hidden = true;
    document.getElementById('studyDesk').append(dialog);
  } else if (!journey) document.body.append(dialog);
  const overview = !journey && document.getElementById('privateDay');
  if (overview) {
    const progress = document.createElement('details');
    progress.className = 'cf-progress';
    progress.setAttribute('data-member', '');
    progress.innerHTML = '<summary>今日进度</summary>';
    progress.append(overview);
    dialog.append(progress);
    overview.hidden = false;
  }

  if (local) {
    const foot = document.createElement('footer');
    foot.className = 'cf-local';
    foot.innerHTML = '<span>本机预览 · AI 与邮件为演示</span><a href="/__preview" target="_blank" rel="noopener">切换角色与本地信箱 ↗</a>';
    document.body.append(foot);
    for (const link of document.querySelectorAll('a[download]')) {
      link.title = '下载现有安卓版，手机应用连接正式站';
    }
  }

  async function request(path, options = {}) {
    const base = site.getApiBases()[0];
    const response = await site.accountFetch(base + '/wf/api/' + path, {
      credentials: 'include', cache: 'no-store', ...options,
    });
    if (!response.ok) throw new Error('请求失败，请重试。');
    return response.json();
  }
  if (page === 'home' || page === 'things') {
    window.WF_ACCOUNT?.bindLogout(() => request('auth/logout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    }), () => window.alert('未能退出登录，请重试。'));
  }
  if (journey && !desk) return;
  let needsBinding = false;
  const member = () => Boolean(!needsBinding && site?.currentAccount?.() && site.currentAccount() !== 'guest');
  const study = dialog.querySelector('.cf-study');
  const list = study.querySelector('.cf-pages');
  const choices = study.querySelectorAll('[data-list]');
  const readUrl = id => 'wf.html?project=' + encodeURIComponent(id) + '&read=1';
  const writeUrl = id => 'wf.html?project=' + encodeURIComponent(id) + '&resume=1';
  let listId = 0;

  function shelfRow(name, caption, action, href) {
    const link = document.createElement('a');
    link.href = href;
    const copy = document.createElement('span');
    const title = document.createElement('strong');
    const hint = document.createElement('small');
    const go = document.createElement('span');
    title.textContent = name;
    hint.textContent = caption;
    go.textContent = action + ' →';
    copy.append(title, hint);
    link.append(copy, go);
    return link;
  }
  // A withdrawn story might have no public page left. Its reader can still
  // remove the bookmark here, without requesting the work or its contents.
  function bookmarkRow(item, owner, current) {
    const key = 'wf_public_shelf_v1:' + owner;
    const position = site.safeStorageGet('wf_public_position_v1:' + owner + ':' + item.id);
    const mark = /^(\d+)-(\d+)$/.exec(position);
    const caption = mark ? '第 ' + mark[1] + ' 笔 · 第 ' + (Number(mark[2]) + 1) + ' 段' : '本机收藏';
    const link = shelfRow(item.title, caption, mark ? '续读' : '阅读', './shelf.html?story=' + encodeURIComponent(item.id));
    return removableRow(link, '收藏', current, restore => {
      const saved = JSON.parse(localStorage.getItem(key) || '[]');
      const rest = saved.filter(book => book?.id !== item.id);
      if (restore) rest.unshift({ id: item.id, title: item.title });
      localStorage.setItem(key, JSON.stringify(rest));
      window.dispatchEvent(new Event('wf-bookmarks-changed'));
    });
  }

  function removableRow(link, label, current, change) {
    const row = document.createElement('div');
    row.className = 'cf-bookmark';
    const title = link.querySelector('strong').textContent;
    const action = document.createElement('button');
    action.type = 'button';
    const hint = document.createElement('span');
    hint.setAttribute('role', 'status');
    function toggle(removed) {
      link.hidden = removed;
      hint.hidden = !removed;
      hint.textContent = removed ? '已移出' + label : '';
      action.textContent = removed ? '撤销' : '移除';
      action.setAttribute('aria-label', (removed ? '撤销移除' : '移出' + label) + '《' + title + '》');
    }
    toggle(false);
    action.onclick = () => {
      if (!current()) return;
      try {
        if (change(link.hidden) !== false) toggle(!link.hidden);
      } catch {
        hint.hidden = false;
        hint.textContent = '本机未能保存';
      }
    };
    row.append(link, hint, action);
    return row;
  }
  function recentBooks(account) {
    const last = site.safeStorageGet('wf_reader_last:' + account);
    let recent = [];
    try {
      const saved = JSON.parse(site.safeStorageGet('wf_reader_shelf:' + account));
      if (Array.isArray(saved)) recent = saved;
    } catch { /* Compatible with earlier versions that only stored the last id. */ }
    if (last && !recent.some(item => item?.id === last)) recent.unshift({ id: last, name: '上次读到的故事' });
    return recent.slice(0, 12).flatMap(item => {
      if (!item?.id || !/^[\w-]{1,128}$/.test(item.id)) return [];
      const raw = site.safeStorageGet('wf_reader_position:' + account + ':' + item.id);
      if (!raw) return [];
      try {
        const mark = JSON.parse(raw);
        return [shelfRow(item.name, '第 ' + (Number(mark.segment || 0) + 1) + ' 段', '续读', readUrl(item.id))];
      } catch { return []; }
    });
  }
  // Old browser drafts are for local recovery only. Never move them between
  // owners, display their text in the index, or post them to a project.
  function oldDrafts(owner, current) {
    const items = [];
    function collect(storage, prefix, persistent) {
      for (const key of Object.keys(storage)) {
        if (!key.startsWith(prefix)) continue;
        const id = key.slice(prefix.length);
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) continue;
        try {
          const raw = storage.getItem(key);
          // A tab could hold several versions of the same draft.
          for (let draft = JSON.parse(raw); draft; draft = draft.other) {
            const { content, title } = draft;
            if (typeof content !== 'string' || !content.trim() ||
                items.some(item => item.id === id && item.content === content)) continue;
            items.push({ id, title, content, persistent, storage, key, raw });
          }
        } catch { /* Continue with other intact drafts. */ }
      }
    }
    try { collect(localStorage, 'wf_trial_kept_v1:' + owner + ':', true); } catch { /* disabled */ }
    try { collect(sessionStorage, 'wf_trial_v1:' + owner + ':', false); } catch { /* disabled */ }
    return items.map(({ id, title, content, persistent, storage, key, raw }) => {
      const words = content.replace(/\s+/g, '').length;
      const label = persistent ? '本机旧稿' : '本标签页旧稿';
      const name = title || items.find(item => item.id === id && item.title)?.title || '未命名';
      const link = shelfRow(name, label + ' · ' + words.toLocaleString('zh-CN') + ' 字', '下载', '#');
      link.onclick = event => {
        event.preventDefault();
        if (!current()) return;
        try {
          if (storage.getItem(key) !== raw) return showList(desk ? 'drafts' : 'local');
          const file = document.createElement('a');
          file.download = name + '-旧稿.txt';
          file.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
          file.click();
          setTimeout(() => URL.revokeObjectURL(file.href), 1000);
        } catch { link.querySelector('small').textContent = '未能下载，请重试'; }
      };
      if (!persistent) return link;
      return removableRow(link, '本机', current, restore => {
        // A stale tab must not overwrite or remove a newer saved copy.
        if (storage.getItem(key) !== (restore ? null : raw)) {
          showList(desk ? 'drafts' : 'local');
          return false;
        }
        if (restore) storage.setItem(key, raw);
        else storage.removeItem(key);
      });
    });
  }

  async function showList(kind) {
    const ticket = ++listId;
    const owner = site?.currentAccount?.();
    const current = () => ticket === listId && owner === site.currentAccount() && (desk ? !dialog.hidden : dialog.open);
    list.scrollTop = 0;
    for (const link of study.querySelectorAll('[data-for]')) link.hidden = link.dataset.for !== kind || (desk && !member() && !link.href.includes('studio.html'));
    for (const button of choices) button.setAttribute('aria-pressed', String(button.dataset.list === kind));
    if (!owner) {
      list.textContent = '正在确认账号…';
      setTimeout(() => {
        if (current()) list.textContent = '暂时无法确认账号，请检查网络后刷新。';
      }, 8000);
      return;
    }
    if (kind === 'local' || kind === 'marks') {
      const local = kind === 'local';
      const key = (local ? 'wf_studio_index_v1:' : 'wf_public_shelf_v1:') + owner;
      const rows = local ? oldDrafts(owner, current) : [];
      try {
        const entries = JSON.parse(site.safeStorageGet(key) || '[]');
        for (const item of entries) {
          if (!/^[a-zA-Z0-9_-]{1,128}$/.test(item?.id || '')) continue;
          const category = { book: '私稿', journal:'日记', note:'灵感' }[item.kind] || '私稿';
          const caption = category + ' · ' + (Number(item.words) || 0).toLocaleString('zh-CN') + ' 字';
          rows.push(local ? shelfRow(item.title || '无题', caption, '接着写',
            'studio.html?id=' + encodeURIComponent(item.id)) : bookmarkRow(item, owner, current));
        }
      } catch { list.textContent = '暂时无法读取本机目录。'; return; }
      if (!rows.length) rows.push(local
        ? shelfRow('一张白纸', '仅存此浏览器，不会自动发表', '开始写', 'studio.html?new=1')
        : shelfRow('还没有收藏', '在公开作品末尾点「收入书房」', '去读', './wf.html'));
      list.replaceChildren(...rows);
      return;
    }
    const rows = [];
    if (desk && kind === 'drafts') {
      for (const work of window.WF_JOURNEY.manuscripts(owner)) {
        const label = { journal:'日记', note:'灵感', book:'私稿' }[work.kind] || '私稿';
        const meta = label + ' · 本机 · ' + (Number(work.words) || 0).toLocaleString('zh-CN') + ' 字';
        rows.push(shelfRow(work.title || '无题', meta, '接着写', './studio.html?id=' + encodeURIComponent(work.id)));
      }
      rows.push(...oldDrafts(owner, current));
      if (rows.length) list.replaceChildren(...rows);
    }
    if (desk && kind === 'recent') {
      const seen = new Set();
      for (const work of window.WF_JOURNEY.readings(owner)) {
        seen.add(work.id);
        rows.push(shelfRow(work.title, work.atEnd ? '上次读到篇末' : '读到第 ' + Number(work.position.split('-')[0]) + ' 笔',
          work.atEnd ? '重读' : '续读', work.atEnd ? './shelf.html?story=' + encodeURIComponent(work.id) : window.WF_JOURNEY.resumeUrl(work)));
      }
      if (member()) rows.push(...recentBooks(owner).filter(link => !seen.has(new URL(link.href).searchParams.get('project'))));
      if (!rows.length) rows.push(shelfRow('还没有阅读记录', '', '去读', './wf.html'));
      list.replaceChildren(...rows);
      return;
    }
    if (desk && !member() && kind === 'drafts') {
      if (rows.length) list.replaceChildren(...rows);
      else list.textContent = '写过的私稿会留在这个浏览器里。';
      return;
    }
    if (!member()) {
      list.replaceChildren(shelfRow('登录或注册', '保存作品与练笔', '前往', 'wf.html?login=1'));
      return;
    }
    if (!rows.length) list.textContent = '正在翻找…';
    const read = path => request(path, { signal: AbortSignal.timeout(8000) });
    let partial = false;
    try {
      if (kind === 'drafts') {
        const [stories, practice] = await Promise.allSettled([
          read('creator/workspace?view=drafts'), read('practice/history?scope=pending&summary=1&limit=12'),
        ]);
        if (!current()) return;
        partial = stories.status === 'rejected' || practice.status === 'rejected';
        const workspace = stories.value?.workspace;
        const opening = workspace?.openingDraft;
        for (const story of workspace?.drafts || workspace?.activeWriting || []) {
          const active = story.writing !== 0;
          const label = active ? '正在执笔' : '续写草稿';
          rows.push(shelfRow(story.projectName, story.chars ? label + ' · ' + story.chars + ' 字' : label,
            active ? '接着写' : '取回', active ? writeUrl(story.projectId)
              : 'wf.html?project=' + encodeURIComponent(story.projectId) + '&draft=1'));
        }
        if (opening) rows.push(shelfRow(opening.title || '未命名开篇', '开篇草稿', '接着写', 'wf.html?openOpening=1'));
        for (const prompt of practice.value?.items || []) {
          rows.push(shelfRow(prompt.title, '练笔 · ' + prompt.skillLabel, '继续练习',
            'practice.html?prompt=' + encodeURIComponent(prompt.id) + '#write'));
        }
      } else if (kind === 'recent') {
        rows.push(...recentBooks(owner));
      } else if (kind === 'saved') {
        const { subscriptions } = await read('community/subscriptions');
        for (const item of subscriptions.slice(0, 12)) {
          rows.push(shelfRow(item.projectName, item.latestPreview || item.creatorName, '阅读', readUrl(item.projectId)));
        }
      } else {
        const { projects } = await read('projects?summary=1&scope=mine&limit=12');
        for (const item of projects) {
          const caption = (item.creatorId === owner ? '我发起的' : '我参与的') + ' · 共 ' + item.continuationCount + ' 段';
          rows.push(shelfRow(item.name, caption, '查看', 'wf.html?project=' + encodeURIComponent(item.id)));
        }
      }
    } catch { partial = true; }
    if (!current()) return;
    if (partial) {
      const retry = document.createElement('button');
      retry.textContent = '有内容没能读到，点此重试';
      retry.onclick = () => showList(kind);
      rows.push(retry);
    }
    if (!rows.length) {
      const empty = { drafts:'没有未完稿', recent:'还没有阅读记录', saved:'还没有追更的故事', mine:'还没有参与的作品' };
      if (desk && kind === 'drafts') {
        list.textContent = '写过的私稿和未完成的接力会出现在这里。';
        return;
      }
      const create = kind === 'drafts' || kind === 'mine';
      rows.push(shelfRow(empty[kind], '', create ? '写个开头' : '逛逛广场', create ? 'wf.html?openOpening=1' : 'wf.html#plaza'));
    }
    list.replaceChildren(...rows);
  }
  // A tap during the first session request must survive its response.
  let waitingForSession = false;
  function openStudy(kind) {
    waitingForSession = !site.currentAccount();
    study.querySelector('.cf-choices').hidden = waitingForSession;
    study.querySelector('.cf-more').hidden = waitingForSession;
    for (const link of dialog.querySelectorAll('[data-member]')) link.hidden = !member();
    dialog.querySelector('[data-guest]').hidden = member() || needsBinding;
    if (overview) overview.parentElement.open = false;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    showList(member() && kind !== 'local' ? 'drafts' : 'local');
  }
  choices.forEach(button => { button.onclick = () => showList(button.dataset.list); });
  if (desk) {
    const reset = () => {
      listId++;
      list.replaceChildren();
      dialog.hidden = true;
    };
    window.addEventListener('wf-account', reset);
    window.addEventListener('pagehide', reset);
    window.addEventListener('wf-session', ({ detail }) => {
      needsBinding = !!detail.emailBindRequired;
      const active = study.querySelector('[aria-pressed="true"]');
      for (const item of dialog.querySelectorAll('[data-member]')) item.hidden = !member();
      dialog.querySelector('[data-guest]').hidden = member() || needsBinding;
      document.getElementById('waiting').hidden = true;
      dialog.hidden = false;
      showList(active && !active.hidden ? active.dataset.list : 'drafts');
    });
    return;
  }
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    listId++;
    list.replaceChildren();
  });

  window.addEventListener('wf-account', () => {
    listId++;
    list.replaceChildren();
    if (dialog.open && !waitingForSession) dialog.close();
  });
  window.addEventListener('pagehide', () => dialog.close());
  window.addEventListener('wf-session', ({ detail }) => {
    const changed = needsBinding !== !!detail.emailBindRequired;
    needsBinding = !!detail.emailBindRequired;
    if (dialog.open && (waitingForSession || changed)) openStudy();
  });
  const requestedDesk = page === 'home' && new URL(location.href).searchParams.get('desk');
  function openRequested() {
    if (requestedDesk && site.currentAccount()) {
      const url = new URL(location.href);
      url.searchParams.delete('desk');
      history.replaceState(history.state, '', url);
      openStudy(requestedDesk === '1' ? 'local' : 'drafts');
    }
  }
  if (requestedDesk === '1' || requestedDesk === 'drafts') {
    if (site.currentAccount()) openRequested();
    else window.addEventListener('wf-session', openRequested, { once:true });
  }
  tools.querySelector('.cf-book').addEventListener('click', () => openStudy());
  dialog.querySelector('.cf-close').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
  });
  // Let the current module preserve unsaved input, history and scroll on its own tabs.
  dialog.addEventListener('click', event => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const link = event.target.closest('a');
    if (!link) return;
    dialog.close();
    if (link.pathname !== location.pathname || link.origin !== location.origin) return;
    const tab = link.hash.slice(1) || 'lobby';
    const params = new URL(link.href).searchParams;
    if (page === 'practice' && params.has('prompt') && member() && document.getElementById('tab-write')?.offsetHeight) {
      event.preventDefault();
      document.dispatchEvent(new CustomEvent('wf-resume-practice', { detail: params.get('prompt') }));
      return;
    }
    if (page === 'novel' && params.get('openOpening') === '1' && document.getElementById('openComposerBtn')?.offsetHeight) {
      event.preventDefault();
      document.getElementById('openComposerBtn').click();
      return;
    }
    const target = !link.search && Array.from(document.querySelectorAll('[role="tab"]')).find(node =>
      node.dataset.communityTab === tab || node.dataset.tab === tab || node.id === 'tab-' + tab);
    if (target?.offsetHeight) {
      event.preventDefault();
      target.click();
    }
  });

})();
