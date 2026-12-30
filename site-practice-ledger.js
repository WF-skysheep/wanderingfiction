(() => {
  'use strict';

  const LEDGER_KIND_LABELS = {
    admin_adjust: '管理员调整',
    practice_reward: '练笔奖励',
    perk_purchase: '解锁权益',
    project_boost: '作品置顶',
    gift_sent: '送出赠礼',
    gift_received: '收到回礼',
  };
  function emptyLedger(direction = 'all') {
    return { direction, loaded: false, items: [], total: 0, hasMore: false, loading: false, before: null, newEntries: false };
  }

  function ledgerQuery(view, reset) {
    const params = new URLSearchParams({ limit: '20', direction: view.direction });
    if (!reset && view.before) params.set('before', view.before);
    else params.set('offset', reset ? 0 : view.items.length);
    return '/ink/ledger?' + params;
  }

  // 先完整核对回执再更新游标。异常页保持原来的列表和下一页起点，允许原地重试。
  function nextLedgerPage(view, data, reset) {
    if (!Array.isArray(data?.items)) throw new Error('未收到流水数据');
    const seen = new Set(reset ? [] : view.items.map(item => item.id));
    for (const item of data.items) {
      if (!item?.id || seen.has(item.id)) throw new Error('流水记录不完整或重复');
      seen.add(item.id);
    }
    if (data.hasMore && (!data.items.length || (!reset && data.nextBefore && data.nextBefore === view.before))) {
      throw new Error('未收到下一页流水');
    }
    const items = reset ? data.items : view.items.concat(data.items);
    return {
      items, loaded: true, before: data.nextBefore || null, total: Number(data.total) || 0,
      hasMore: Boolean(data.hasMore),
      newEntries: Boolean(!reset && data.latestId && data.latestId !== items[0]?.id),
    };
  }

  function createLedger({
    api, $, node, clear, formatTime, toLocale, writeInvitation, updateInkBalance,
    userErrorMessage, handleAccountMismatch, isActive,
  }) {
    let current = emptyLedger();

    function reset() {
      current = emptyLedger();
      syncLedgerFilter();
      $('ledgerList').removeAttribute('aria-busy');
      document.querySelector('.ledger-columns').hidden = true;
    }

    function invalidate() {
      if (!current.loaded && !current.loading) return;
      current = emptyLedger(current.direction);
      if (isActive()) loadLedger(true);
    }

    function open() {
      if (!current.loaded) loadLedger(true);
    }

    function syncLedgerFilter() {
      for (const button of $('ledgerFilter').querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.dataset.ledgerDirection === current.direction));
      }
    }

    function filterLedger(event) {
      const button = event.target.closest('button[data-ledger-direction]');
      if (!button) return;
      button.focus({ preventScroll: true });
      const direction = button.dataset.ledgerDirection;
      if (direction === current.direction) return;
      // 切换收支范围意味着更换分页边界。迟到的旧回执不得替换新列表或余额。
      current = emptyLedger(direction);
      syncLedgerFilter();
      loadLedger(true);
    }

    async function loadLedger(reset) {
      const view = current;
      if (view.loading) return;
      if (!reset && !view.hasMore) return;
      view.loading = true;
      const moreBtn = $('ledgerMoreBtn');
      const latest = $('ledgerLatestBtn');
      const refresh = reset && current.loaded;
      const list = $('ledgerList');
      list.setAttribute('aria-busy', 'true');
      for (const button of [latest, moreBtn]) button.setAttribute('aria-disabled', 'true');
      if (reset && !refresh) {
        latest.hidden = true;
        view.items = [];
        clear(list);
        document.querySelector('.ledger-columns').hidden = true;
        $('ledgerMeta').textContent = '';
        moreBtn.hidden = true;
      }
      $('ledgerStatus').textContent = reset ? '正在读取墨滴流水…' : '正在加载更多…';
      try {
        const data = await api(ledgerQuery(view, reset), { readGroup: 'ledger' });
        if (view !== current) return;
        Object.assign(view, nextLedgerPage(view, data, reset));
        const returnToStart = refresh && document.activeElement === latest;
        latest.hidden = !view.newEntries;
        updateInkBalance(data.inkBalance, { fromLedger: true });
        $('ledgerStatus').textContent = view.newEntries ? '有新流水，更新后将回到首笔。' : '';
        moreBtn.textContent = '加载更多';
        latest.textContent = '查看新流水';
        const paging = document.activeElement === moreBtn && isActive();
        const first = renderLedger(data.items, reset);
        if (returnToStart && isActive()) {
          $('ledgerTitle').focus({ preventScroll: true });
          $('practiceApp').scrollIntoView({ block: 'start', behavior: 'instant' });
        } else if (paging && first) {
          first.focus({ preventScroll: true });
          first.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        }
      } catch (error) {
        if (view !== current) return;
        if (error && error.accountMismatch) { handleAccountMismatch(); return; }
        $('ledgerStatus').textContent = '墨滴流水加载失败：' + userErrorMessage(error);
        if (error.status === 409 || refresh) {
          latest.hidden = false;
          latest.textContent = '重新查看最新流水';
          if (document.activeElement === moreBtn) latest.focus({ preventScroll: true });
          moreBtn.hidden = !view.hasMore || error.status === 409;
          return;
        }
        moreBtn.hidden = false;
        moreBtn.textContent = '重试加载';
      } finally {
        if (view === current) {
          view.loading = false;
          list.removeAttribute('aria-busy');
          for (const button of [latest, moreBtn]) button.removeAttribute('aria-disabled');
        }
      }
    }

    function ledgerRow(item) {
      const delta = Number(item.delta) || 0;
      const kindLabel = LEDGER_KIND_LABELS[item.kind] || item.kind || '墨滴变动';
      const stamp = formatTime(item.createdAt);
      return node('li', { class: 'ledger-row', 'data-ledger-id': item.id, tabindex: '-1' },
        node('span', { class: 'ledger-kind', text: kindLabel }),
        node('span', { class: 'ledger-note', text: item.note || kindLabel }),
        node('time', { class: 'ledger-time', text: stamp || '—',
          datetime: stamp ? stamp.replace(' ', 'T') + '+08:00' : null }),
        node('span', { class: 'ledger-delta' + (delta > 0 ? ' is-plus' : delta < 0 ? ' is-minus' : ''),
          text: (delta > 0 ? '+' : '') + toLocale(delta) }),
        node('span', { class: 'ledger-balance' },
          node('span', { class: 'balance-label', text: '余额 ' }), toLocale(item.balanceAfter))
      );
    }

    function renderLedger(page, reset) {
      const holder = $('ledgerList');
      const view = current;
      $('ledgerMeta').textContent = '共 ' + toLocale(view.total) + ' 笔';
      $('ledgerMoreBtn').hidden = !view.hasMore;
      document.querySelector('.ledger-columns').hidden = !view.items.length;
      if (reset) clear(holder);
      if (!view.items.length) {
        if (view.direction === 'all') {
          holder.append(writeInvitation('li', '还没有墨滴收支记录。练笔达到 60 分就能获得墨滴，兑换权益的支出也会记在这里。'));
        } else {
          holder.append(node('li', { class: 'empty-state', text: view.direction === 'income' ? '暂无收入记录' : '暂无支出记录' }));
        }
        return;
      }
      const rows = page.map(ledgerRow);
      holder.append(...rows);
      return rows[0];
    }

    function bind() {
      $('ledgerFilter').addEventListener('click', filterLedger);
      $('ledgerLatestBtn').addEventListener('click', event => {
        if (current.loading) return;
        event.currentTarget.focus({ preventScroll: true });
        loadLedger(true);
      });
      $('ledgerMoreBtn').addEventListener('click', () => {
        if (current.loading) return;
        const reset = current.items.length === 0;
        $('ledgerMoreBtn').focus({ preventScroll: true });
        $('ledgerMoreBtn').textContent = '加载更多';
        loadLedger(reset);
      });
    }

    return { bind, open, reset, invalidate };
  }

  const features = Object.freeze({ createLedger, emptyLedger, ledgerQuery, nextLedgerPage });
  if (typeof module === 'object' && module.exports) module.exports = features;
  else window.WF_LEDGER = features;
})();
