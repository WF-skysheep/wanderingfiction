(() => {
  'use strict';
  const site = window.WF_SITE_CONFIG;
  const page = document.body.dataset.wfPage;
  const local = document.documentElement.dataset.commaPreview === 'local';
  const tools = document.querySelector('.home-tools');
  if (!tools) return;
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
  const directory = document.querySelector('#studyDesk .cf-index');
  if (!directory) return;
  let needsBinding = false;
  const member = () => Boolean(!needsBinding && site?.currentAccount?.() && site.currentAccount() !== 'guest');
  const study = directory.querySelector('.cf-study');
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
          if (storage.getItem(key) !== raw) return showList('drafts');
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
          showList('drafts');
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
    const current = () => ticket === listId && owner === site.currentAccount() && !directory.hidden;
    list.scrollTop = 0;
    for (const button of choices) button.setAttribute('aria-pressed', String(button.dataset.list === kind));
    if (!owner) {
      list.textContent = '正在确认账号…';
      setTimeout(() => {
        if (current()) list.textContent = '暂时无法确认账号，请检查网络后刷新。';
      }, 8000);
      return;
    }
    if (kind === 'marks') {
      const rows = [];
      try {
        const entries = JSON.parse(site.safeStorageGet('wf_public_shelf_v1:' + owner) || '[]');
        for (const item of entries) {
          if (/^[a-zA-Z0-9_-]{1,128}$/.test(item?.id || '')) rows.push(bookmarkRow(item, owner, current));
        }
      } catch { list.textContent = '暂时无法读取本机目录。'; return; }
      if (!rows.length) rows.push(shelfRow('还没有收藏', '在公开作品末尾点「收入书房」', '去读', './wf.html'));
      list.replaceChildren(...rows);
      return;
    }
    const rows = [];
    function addManuscripts(works) {
      for (const work of window.WF_JOURNEY.manuscripts(owner, works)) {
        const label = { journal:'日记', note:'灵感', book:'私稿' }[work.kind] || '私稿';
        const scope = work.pending ? '待同步' : work.cloud ? '账号' : '本机';
        const meta = label + ' · ' + scope + ' · ' + (Number(work.words) || 0).toLocaleString('zh-CN') + ' 字';
        rows.push(shelfRow(work.title || '无题', meta, '接着写', './studio.html?id=' + encodeURIComponent(work.id)));
      }
      rows.push(...oldDrafts(owner, current));
    }
    if (kind === 'drafts') {
      addManuscripts();
      if (rows.length) list.replaceChildren(...rows);
    }
    if (kind === 'recent') {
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
    if (!member()) {
      if (rows.length) list.replaceChildren(...rows);
      else list.textContent = '写过的私稿会留在这个浏览器里。';
      return;
    }
    if (!rows.length) list.textContent = '正在翻找…';
    const read = path => request(path, { signal: AbortSignal.timeout(8000) });
    let partial = false;
    try {
      const [studio, stories, practice] = await Promise.allSettled([
        read('studio'),
        read('creator/workspace?view=drafts'), read('practice/history?scope=pending&summary=1&limit=12'),
      ]);
      if (!current()) return;
      partial = stories.status === 'rejected' || practice.status === 'rejected' || studio.status === 'rejected';
      if (kind === 'drafts' && studio.value?.works) {
        rows.length = 0;
        addManuscripts(studio.value.works);
      }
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
    } catch { partial = true; }
    if (!current()) return;
    if (partial) {
      const retry = document.createElement('button');
      retry.textContent = '有内容没能读到，点此重试';
      retry.onclick = () => showList(kind);
      rows.push(retry);
    }
    if (!rows.length) {
      list.textContent = '写过的私稿和未完成的接力会出现在这里。';
      return;
    }
    list.replaceChildren(...rows);
  }
  for (const button of choices) button.onclick = () => showList(button.dataset.list);
  function reset() {
    listId++;
    list.replaceChildren();
    directory.hidden = true;
  }
  window.addEventListener('wf-account', reset);
  window.addEventListener('pagehide', reset);
  window.addEventListener('wf-session', ({ detail }) => {
    needsBinding = !!detail.emailBindRequired;
    document.getElementById('waiting').hidden = true;
    directory.hidden = false;
    const active = study.querySelector('[aria-pressed="true"]');
    showList(active?.dataset.list || 'drafts');
  });
})();
