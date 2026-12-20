// 只把分区编号写入历史记录。搜索、筛选、原作品和返回焦点保留在当前文档。
window.createNovelTabs = function createNovelTabs(options) {
  'use strict';
  const { render, project, restoreProject, beforeBack } = options;
  const nav = document.getElementById('mainNav');
  const root = nav.parentElement;
  const buttons = Array.from(nav.querySelectorAll('[role="tab"]'));
  const buttonFor = tab => buttons.find(node => node.dataset.communityTab === tab);
  const linked = () => buttonFor(location.hash.slice(1))?.dataset.communityTab || 'lobby';
  const entries = new Map();
  let current, serial = 0, turn = 0, returning = false;

  function save(focus) {
    if (!current) return;
    current.y = window.scrollY;
    current.project = project();
    current.focus = focus || document.activeElement;
  }

  function record(tab, push, parent) {
    // 刷新分区后，浏览器里还保留着上一份文档的记录，不能命中本页同序号的分区。
    const entry = { tab, parent, id: `${performance.timeOrigin}:${++serial}` };
    const url = new URL(location.href);
    url.hash = tab === 'lobby' ? '' : tab;
    try {
      history.scrollRestoration = 'manual';
      history[push ? 'pushState' : 'replaceState']({ ...history.state, novelEntry: entry.id }, '', url);
      entries.set(entry.id, entry);
    } catch { entry.parent = null; }
    current = entry;
  }

  async function show(tab, { initial, restoring, load, focus = true } = {}) {
    const generation = ++turn;
    const pinned = root.getBoundingClientRect().top < -1;
    const active = buttonFor(tab);
    for (const button of buttons) {
      const selected = button === active;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    document.getElementById('lobbyPanel').hidden = tab !== 'lobby';
    document.getElementById('communitySections').hidden = tab === 'lobby';
    root.dataset.section = tab;
    const loading = render(tab, load, restoring);
    if (focus && !initial) active.focus({ preventScroll: true });
    if (!initial && pinned && !restoring) root.scrollIntoView({ block: 'start', behavior: 'instant' });
    if (restoring && tab === 'lobby' && current.project && project() !== current.project) {
      await restoreProject(current.project);
    }
    await loading;
    if (turn !== generation || !restoring || document.activeElement !== active) return;
    const target = current.focus;
    if (target?.isConnected && target.getClientRects().length) target.focus({ preventScroll: true });
    window.scrollTo({ top: current.y ?? 0, behavior: 'instant' });
  }

  function start() {
    const tab = linked();
    record(tab, false);
    return show(tab, { initial: true });
  }

  function go(tab, { load = true, detail = false, focus = true } = {}) {
    if (returning) return;
    if (!current) record('lobby', false);
    if (tab !== current.tab) {
      if (tab === 'lobby' && !detail && current.parent) {
        returning = true;
        history.back();
        return;
      }
      save(current.tab === 'lobby' ? buttonFor(tab) : null);
      // 大厅进入列表新增一条记录。列表间切换共用这一条，读作品后可返回列表。
      const fromLobby = current.tab === 'lobby';
      const parent = fromLobby ? current.id : tab === 'lobby' ? null : current.parent;
      record(tab, fromLobby || detail, parent);
    }
    return show(tab, { load, focus });
  }

  window.addEventListener('popstate', event => {
    returning = false;
    if (!current) return;
    const saved = entries.get(event.state?.novelEntry);
    if (!saved && linked() === current.tab) return;
    beforeBack();
    save();
    if (saved) current = saved;
    else record(linked(), false);
    show(current.tab, { restoring: Boolean(saved) });
  });
  buttons.forEach((button, index) => {
    button.onclick = () => go(button.dataset.communityTab);
    button.onkeydown = event => {
      const count = buttons.length;
      const next = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count,
        Home: 0, End: count - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      buttons[next].click();
    };
  });
  return { start, go };
};
