(() => {
  'use strict';
  const site = window.WF_SITE_CONFIG;
  const page = document.body.dataset.wfPage;
  const local = document.documentElement.dataset.commaPreview === 'local';
  const tools = document.querySelector('.home-tools');
  if (!tools) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'cf-index';
  dialog.setAttribute('aria-labelledby', 'cfShelfTitle');
  dialog.innerHTML = `
    <header><h2 id="cfShelfTitle">我的书房</h2>
      <button type="button" class="cf-switch">全部入口</button>
      <button type="button" class="cf-close" aria-label="关闭书房" autofocus>×</button></header>
    <div class="cf-study" hidden>
      <div class="cf-quick">
        <a href="studio.html?new=1">写一篇私稿 <span aria-hidden="true">↗</span></a>
        <a href="studio.html?kind=note">记灵感</a>
        <a href="studio.html?kind=journal">写日记</a>
      </div>
      <div class="cf-choices" role="group" aria-label="我的书房分类">
        <button type="button" data-list="local">本机</button>
        <button type="button" data-list="drafts">草稿</button>
        <button type="button" data-list="marks">收藏</button>
        <button type="button" data-list="recent">读过</button>
        <button type="button" data-list="saved">追更</button>
        <button type="button" data-list="mine">我写的</button>
      </div>
      <div class="cf-pages" aria-live="polite"></div>
      <div class="cf-more"><a href="studio.html?library=1">全部私稿</a><a href="things.html#drafts">无用之物草稿</a><a href="wf.html?openOpening=1">写个开头</a>
        <a href="practice.html#history">练笔档案</a><a href="life.html#day">人生进度条</a></div>
    </div>
    <div class="cf-map">
      <section data-group="create"><h3>创造</h3><div>
        <a href="wf.html">作品大厅</a><a href="wf.html?openOpening=1">写接力开篇</a>
        <a href="studio.html?new=1">独自写作</a><a href="wf.html#works">我的作品</a>
        <a href="practice.html#write">练笔工坊</a><a href="practice.html#history">练笔档案</a>
        <a href="practice.html#store">墨滴商城</a><a href="practice.html#ledger">墨滴流水</a>
      </div></section>
      <section data-group="meet"><h3>相遇</h3><div>
        <a href="./shelf.html">公开书架</a><a href="./">编辑精选</a>
        <a href="wf.html#plaza">接力广场</a><a href="wf.html#activity">追更动态</a>
        <a href="things.html">无用之物</a><a href="things.html#new">留下一件</a>
      </div></section>
      <section data-group="life"><h3>生活</h3><div>
        <a href="studio.html?kind=journal">私人日记</a><a href="studio.html?kind=note">灵感笔记</a>
        <a href="life.html#day">人生进度条</a><a href="life.html#goals">目标</a>
        <a href="life.html#review">复盘</a><a href="life.html#shop">生命商店</a>
      </div></section>
      <section data-group="personal"><h3>个人</h3><div>
        <a data-member href="wf.html?panel=profile">个人资料</a>
        <a data-member href="wf.html?panel=messages">消息中心</a>
        <a data-guest href="wf.html">登录或注册</a>
        <a href="help.html">反馈与申诉</a>
        <a data-archive hidden href="worldbook.html">世界书归档</a><button hidden type="button" data-click="btnAdmin">管理台</button>
      </div></section>
    </div>
    <footer><a href="./home.html">站内主页</a><button type="button" data-click="assistantToggle">AI 助手</button>
      <a href="/downloads/WanderingFiction-latest.apk" download>下载安卓版</a></footer>`;
  document.body.append(dialog);
  const overview = document.getElementById('privateDay');
  if (overview) {
    dialog.querySelector('.cf-study').append(overview);
    overview.hidden = false;
  }

  if (local) {
    const links = document.getElementById('deskLinks');
    if (links) {
      const archive = dialog.querySelector('[data-archive]').cloneNode(true);
      archive.setAttribute('data-signed-in', '');
      links.append(archive);
    }
    const foot = document.createElement('footer');
    foot.className = 'cf-local';
    foot.innerHTML = '<span>本机预览 · AI 与邮件为演示</span><a href="/__preview" target="_blank" rel="noopener">切换角色与本地信箱 ↗</a>';
    document.body.append(foot);
    for (const link of document.querySelectorAll('a[download]')) {
      link.title = '下载现有安卓版，手机应用连接正式站';
    }
    dialog.querySelector('footer').append(foot.querySelector('a').cloneNode(true));
  }

  async function request(path, options = {}) {
    const base = site.getApiBases()[0];
    const response = await site.accountFetch(base + '/wf/api/' + path, {
      credentials: 'include', cache: 'no-store', ...options,
    });
    if (!response.ok) throw new Error('请求失败，请重试。');
    return response.json();
  }
  let needsBinding = false;
  const member = () => Boolean(!needsBinding && site?.currentAccount?.() && site.currentAccount() !== 'guest');
  const map = dialog.querySelector('.cf-map');
  const study = dialog.querySelector('.cf-study');
  const switcher = dialog.querySelector('.cf-switch');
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
      if (!current() || !dialog.open) return;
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
        if (!current() || !dialog.open) return;
        try {
          if (storage.getItem(key) !== raw) return showList('local');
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
          showList('local');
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
    const current = () => ticket === listId && owner === site.currentAccount() && !study.hidden;
    for (const button of choices) button.setAttribute('aria-pressed', String(button.dataset.list === kind));
    if (!owner) {
      list.textContent = '暂时无法确认账号。';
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
        : shelfRow('还没有收藏', '在公开作品末尾点「收入书房」', '去读', './shelf.html'));
      list.replaceChildren(...rows);
      return;
    }
    if (!member()) {
      list.replaceChildren(shelfRow('登录或注册', '保存作品与练笔', '前往', 'wf.html'));
      return;
    }
    list.textContent = '正在翻找…';
    const read = path => request(path, { signal: AbortSignal.timeout(8000) });
    const rows = [];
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
      const create = kind === 'drafts' || kind === 'mine';
      rows.push(shelfRow(empty[kind], '', create ? '写个开头' : '逛逛广场', create ? 'wf.html?openOpening=1' : 'wf.html#plaza'));
    }
    list.replaceChildren(...rows);
  }
  function showView(personal, group, kind = 'local') {
    listId++;
    list.replaceChildren();
    const label = group && map.querySelector('[data-group="' + group + '"] h3');
    dialog.querySelector('h2').textContent = personal ? '我的书房' : label?.textContent || '全部入口';
    switcher.textContent = personal || group ? '全部入口' : '我的书房';
    switcher.onclick = () => showView(!personal && !group);
    study.hidden = !personal;
    map.hidden = personal;
    map.classList.toggle('one-space', Boolean(group));
    map.querySelectorAll('section').forEach(section => {
      section.hidden = Boolean(group && section.dataset.group !== group);
    });
    dialog.scrollTop = 0;
    if (personal) showList(kind);
  }
  function openIndex(personal, group, kind) {
    showLinks();
    showView(personal, group, kind);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  choices.forEach(button => { button.onclick = () => showList(button.dataset.list); });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    listId++;
    list.replaceChildren();
  });

  function showLinks() {
    for (const link of dialog.querySelectorAll('[data-member]')) link.hidden = !member();
    dialog.querySelector('[data-guest]').hidden = member();
    dialog.querySelector('[data-archive]').hidden = !local || !member();
    for (const link of dialog.querySelectorAll('[data-click]')) {
      const button = document.getElementById(link.dataset.click);
      link.hidden = !button || button.hidden || button.classList.contains('hidden');
    }
  }
  window.addEventListener('wf-account', () => {
    listId++;
    list.replaceChildren();
    if (dialog.open) dialog.close();
  });
  window.addEventListener('pagehide', () => { dialog.close(); });
  window.addEventListener('wf-session', ({ detail }) => {
    needsBinding = !!detail.emailBindRequired;
    if (dialog.open) showLinks();
  });
  const requestedDesk = page === 'home' && new URL(location.href).searchParams.get('desk') === '1';
  function openRequested() {
    if (requestedDesk && site.currentAccount()) {
      const url = new URL(location.href);
      url.searchParams.delete('desk');
      history.replaceState(history.state, '', url);
      openIndex(true);
    }
  }
  if (requestedDesk) {
    if (site.currentAccount()) openRequested();
    else window.addEventListener('wf-session', openRequested, { once:true });
  }
  for (const button of document.querySelectorAll('.cf-book,.cf-jump')) {
    button.addEventListener('click', () => openIndex(button.classList.contains('cf-book'), undefined, button.dataset.desk));
  }
  for (const link of document.querySelectorAll('.home-nav [data-space]')) {
    link.addEventListener('click', event => {
      if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      openIndex(false, link.dataset.space);
    });
  }
  dialog.querySelector('.cf-close').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
    const control = event.target.closest('[data-click]');
    if (control) {
      dialog.close();
      document.getElementById(control.dataset.click)?.click();
    }
  });
  // Let the current module preserve unsaved input, history and scroll on its own tabs.
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const link = event.target.closest('.cf-index a,.home-nav a');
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
    const panel = params.get('panel');
    const target = panel ? document.getElementById(panel === 'profile' ? 'btnProfile' : 'btnMessages')
      : !link.search && Array.from(document.querySelectorAll('[role="tab"]')).find(node =>
        node.dataset.communityTab === tab || node.dataset.tab === tab || node.id === 'tab-' + tab);
    if (target && (target.offsetHeight || (member() && panel))) {
      event.preventDefault();
      target.click();
    }
  });

  if (page === 'home' || page === 'things') {
    window.WF_ACCOUNT?.bindLogout(() => request('auth/logout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    }), () => window.alert('未能退出登录，请重试。'));
  }
})();
