(() => {
  'use strict';

  const GIFT_FALLBACK_CATALOG = [
    { key: 'gift_ink_drop', title: '一滴墨', costInk: 10, returnInk: 5, badge: '墨' },
    { key: 'gift_green_lamp', title: '青灯伴读', costInk: 30, returnInk: 15, badge: '灯' },
    { key: 'gift_vermilion_seal', title: '朱砂嘉印', costInk: 60, returnInk: 30, badge: '印' },
    { key: 'gift_pine_inkstone', title: '松烟古砚', costInk: 120, returnInk: 60, badge: '砚' },
  ];

  function giftReturnInk(gift) {
    if (gift && gift.returnInk !== undefined && gift.returnInk !== null && Number.isFinite(Number(gift.returnInk))) {
      return Number(gift.returnInk);
    }
    return Math.floor(Number(gift?.costInk || 0) / 2);
  }

  // 消息回执可能丢失。新请求使用新编号，核对与重试始终沿用原编号和原内容。
  function createIntentStore(storage = () => window.localStorage) {
    const pendingGifts = new Map();

    function pendingGift(key) {
      if (pendingGifts.has(key)) return pendingGifts.get(key);
      try {
        const item = JSON.parse(storage().getItem(key));
        if (/^[a-f0-9]{32}$/.test(item?.requestId) && typeof item.giftKey === 'string' &&
            typeof item.message === 'string') return item;
      } catch { /* 本页仍可重试 */ }
      return null;
    }

    function saveGiftIntent(view, intent) {
      view.intent = intent;
      if (intent) pendingGifts.set(view.key, intent);
      else if (pendingGifts.get(view.key)?.requestId === view.requestId) pendingGifts.delete(view.key);
      try {
        if (intent) storage().setItem(view.key, JSON.stringify(intent));
        else if (JSON.parse(storage().getItem(view.key))?.requestId === view.requestId) storage().removeItem(view.key);
      } catch { /* 存储不可用时仍按原编号重试。 */ }
    }

    return { pendingGift, saveGiftIntent };
  }

  function createGifts({
    el, api, state, projectById, ensureStaticDialog, newRequestId, giftSummaryHtml,
    rememberInkBalance, invalidatePlaza, escapeHtml, fmtTime, toast, userErrorMessage,
  }) {
    const { pendingGift, saveGiftIntent } = createIntentStore();
    let giftSendState;
    function showingGift(view) {
      return view === giftSendState && state.user?.id === view.owner && el('giftSendDialog').open;
    }

    function ensureGiftSendDialog() {
      let dialog = el('giftSendDialog');
      if (dialog) return dialog;
      dialog = ensureStaticDialog('giftSendDialog', `
        <dialog id="giftSendDialog" class="modal-mask" aria-labelledby="giftSendTitle">
          <div class="modal gift-modal">
            <div class="collaboration-head">
              <div>
                <h2 id="giftSendTitle">文房赠礼</h2>
                <p class="meta" id="giftSendMeta">--</p>
              </div>
              <button type="button" class="ghost" id="closeGiftSend">关闭</button>
            </div>
            <div class="collaboration-body">
              <p class="gift-balance" id="giftBalance">正在读取墨滴余额…</p>
              <div class="gift-options" id="giftOptions" role="group" aria-label="选择文房礼物"></div>
              <label class="gift-message-label" for="giftMessage">赠言（选填，最多 120 字）</label>
              <textarea id="giftMessage" class="gift-message" maxlength="120" rows="3" placeholder="写一句赠言给作者…"></textarea>
              <p class="gift-dialog-status" id="giftSendStatus" role="status"></p>
              <div class="row gift-dialog-actions">
                <a id="giftLedger" href="practice.html#ledger" target="_blank" rel="noopener" hidden>核对墨滴流水</a>
                <button type="button" class="ghost" id="cancelGiftSend">取消</button>
                <button type="button" id="confirmGiftSend" disabled>赠送</button>
              </div>
            </div>
          </div>
          <div class="toast" role="status"></div>
        </dialog>
      `);
      el('closeGiftSend').onclick = () => dialog.close();
      el('cancelGiftSend').onclick = () => dialog.close();
      el('confirmGiftSend').onclick = submitGift;
      return dialog;
    }

    function renderGiftOptions() {
      const root = el('giftOptions');
      if (!root) return;
      root.innerHTML = '';
      for (const gift of giftSendState.gifts) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'gift-option';
        button.dataset.giftKey = gift.key;
        button.setAttribute('aria-pressed', String(gift.key === giftSendState.selected));
        const badge = document.createElement('span');
        badge.className = 'gift-option-badge';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = gift.badge || '礼';
        const body = document.createElement('span');
        body.className = 'gift-option-body';
        const title = document.createElement('span');
        title.className = 'option-title';
        title.textContent = gift.title || gift.key;
        const meta = document.createElement('span');
        meta.className = 'option-meta';
        meta.textContent = `消耗 ${Number(gift.costInk || 0)} 墨滴 · 作者回馈 ${giftReturnInk(gift)} 墨滴（50%）`;
        body.append(title, meta);
        button.append(badge, body);
        button.onclick = () => {
          giftSendState.selected = gift.key;
          root.querySelectorAll('[data-gift-key]').forEach((item) => {
            item.setAttribute('aria-pressed', String(item === button));
          });
          const confirm = el('confirmGiftSend');
          if (confirm) confirm.disabled = giftSendState.busy || !giftSendState.selected;
        };
        root.appendChild(button);
      }
      syncGiftButtons();
    }

    function syncGiftButtons() {
      const view = giftSendState;
      const locked = view.busy || Boolean(view.intent) || view.delivered;
      el('giftMessage').readOnly = locked;
      el('giftOptions').querySelectorAll('button').forEach(button => { button.disabled = locked; });
      el('giftLedger').hidden = !view.intent && !view.delivered;
      const confirm = el('confirmGiftSend');
      confirm.disabled = view.busy || !view.selected;
      confirm.textContent = view.busy ? (view.checking ? '核对中…' : '赠送中…')
        : view.intent ? '重试原赠礼' : view.delivered ? '再送一份' : '赠送';
    }

    function showGiftReceipt(view, result) {
      if (result.inkBalance !== undefined) {
        rememberInkBalance(result.inkBalance);
        el('giftBalance').textContent = '当前墨滴余额：' + result.inkBalance + ' 墨滴';
      }
      refreshLineGiftSummary(view.lineId, result.continuationGiftSummary);
      invalidatePlaza();
    }

    async function checkGiftReceipt(view) {
      view.checking = view.busy = true;
      syncGiftButtons();
      const status = el('giftSendStatus');
      status.textContent = '正在核对上次赠礼…';
      try {
        const result = await api('/continuations/' + encodeURIComponent(view.lineId) + '/gifts?requestId=' + view.intent.requestId);
        if (!showingGift(view)) return;
        showGiftReceipt(view, result);
        if (result.giftId) {
          saveGiftIntent(view, null);
          view.delivered = true;
          status.textContent = '已核对，上一笔赠礼已送达，无需重试。';
          status.classList.remove('err');
        } else {
          status.textContent = '暂未查到结果，可重试原赠礼。相同编号只扣一次墨滴。';
        }
      } catch {
        if (!showingGift(view)) return;
        status.textContent = '还没核实结果，请联网后重试原赠礼或核对流水。';
        status.classList.add('err');
      } finally {
        if (showingGift(view)) {
          view.checking = view.busy = false;
          syncGiftButtons();
        }
      }
    }

    async function openGiftSend(lineId, seq) {
      const dialog = ensureGiftSendDialog();
      const project = projectById(state.selectedProjectId);
      const line = project?.continuations?.find((item) => item.id === lineId);
      const numSeq = Number(seq) || 0;
      const owner = state.user.id;
      const key = 'wf_pending_gift_v1:' + owner + ':' + lineId;
      const intent = pendingGift(key);
      const view = giftSendState = {
        owner, lineId, seq: numSeq, key, intent, requestId: intent?.requestId, gifts: GIFT_FALLBACK_CATALOG,
        selected: intent?.giftKey || GIFT_FALLBACK_CATALOG[0].key, busy: false,
      };
      el('giftSendMeta').textContent = `赠给第 ${numSeq || 1} 段作者${line?.authorName ? ' · ' + line.authorName : ''}`;
      el('giftBalance').textContent = '正在读取墨滴余额…';
      el('giftSendStatus').textContent = '';
      el('giftSendStatus').classList.remove('err');
      el('giftMessage').value = intent?.message || '';
      renderGiftOptions();
      if (!dialog.open) dialog.showModal();
      if (intent) return checkGiftReceipt(view);
      try {
        const data = await api('/ink/store');
        if (!showingGift(view) || view.requestId) return;
        const gifts = Array.isArray(data?.catalog?.gifts) && data.catalog.gifts.length
          ? data.catalog.gifts
          : GIFT_FALLBACK_CATALOG;
        giftSendState.gifts = gifts;
        if (!gifts.some((gift) => gift.key === giftSendState.selected)) {
          giftSendState.selected = gifts[0]?.key || '';
        }
        const balance = Number(data?.account?.balance || 0);
        rememberInkBalance(balance);
        el('giftBalance').textContent = `当前墨滴余额：${balance} 墨滴`;
        renderGiftOptions();
      } catch (error) {
        if (!showingGift(view) || view.requestId) return;
        el('giftBalance').textContent = '墨滴余额暂时无法读取，提交时仍会校验';
        el('giftSendStatus').textContent = userErrorMessage(error);
        el('giftSendStatus').classList.add('err');
        renderGiftOptions();
      }
    }

    function refreshLineGiftSummary(continuationId, summary) {
      const normalized = summary && Array.isArray(summary.items)
        ? summary
        : { totalCount: 0, totalInk: 0, items: [] };
      const project = projectById(state.selectedProjectId);
      const line = project?.continuations?.find((item) => item.id === continuationId);
      if (line) line.giftSummary = normalized;
      const row = el('projectDetail')?.querySelector('[data-gift-row="' + CSS.escape(String(continuationId)) + '"]');
      if (!row) return;
      const index = row.closest('.line')?.dataset.segmentIndex;
      const seq = index === undefined ? 0 : Number(index) + 1;
      row.innerHTML = giftSummaryHtml(line || { id: continuationId, giftSummary: normalized }, seq);
    }

    async function submitGift() {
      const dialog = el('giftSendDialog');
      const view = giftSendState;
      if (!dialog?.open || !showingGift(view) || view.busy || !view.lineId || !view.selected) return;
      if (view.delivered || (!view.intent && pendingGift(view.key))) return openGiftSend(view.lineId, view.seq);
      const status = el('giftSendStatus');
      const message = el('giftMessage').value.trim();
      if (message.length > 120) {
        status.textContent = '赠言不能超过 120 个字符';
        status.classList.add('err');
        return;
      }
      if (!view.intent) {
        view.requestId = newRequestId();
        saveGiftIntent(view, { giftKey: view.selected, message, requestId: view.requestId });
      }
      view.busy = true;
      status.textContent = '正在赠送…';
      status.classList.remove('err');
      syncGiftButtons();
      try {
        const result = await api('/continuations/' + encodeURIComponent(view.lineId) + '/gifts', {
          method: 'POST', body: view.intent,
          signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(18000) : undefined,
        });
        if (!result?.ok || !result.gift?.id) throw new Error('未收到赠礼结果');
        if (!showingGift(view)) return;
        saveGiftIntent(view, null);
        showGiftReceipt(view, result);
        dialog.close();
        toast(result.replayed ? '已核对原赠礼，没有重复扣款' : '文房赠礼已送达');
      } catch (error) {
        if (!showingGift(view)) return;
        if (view.intent && (!error.responseReceived || error.status >= 500 || error.status === 408)) {
          await checkGiftReceipt(view);
          return;
        }
        saveGiftIntent(view, null);
        status.textContent = userErrorMessage(error);
        status.classList.add('err');
      } finally {
        if (showingGift(view)) {
          view.busy = false;
          syncGiftButtons();
        }
      }
    }

    let giftHistoryRequest = 0;

    function ensureGiftHistoryDialog() {
      let dialog = el('giftHistoryDialog');
      if (dialog) return dialog;
      dialog = ensureStaticDialog('giftHistoryDialog', `
        <dialog id="giftHistoryDialog" class="modal-mask" aria-labelledby="giftHistoryTitle">
          <div class="modal gift-modal">
            <div class="collaboration-head">
              <div>
                <h2 id="giftHistoryTitle">文房赠礼明细</h2>
                <p class="meta" id="giftHistoryMeta"></p>
              </div>
              <button type="button" class="ghost" id="closeGiftHistory">关闭</button>
            </div>
            <div class="collaboration-body">
              <p class="gift-history-summary meta" id="giftHistorySummary"></p>
              <div id="giftHistoryList"></div>
            </div>
          </div>
          <div class="toast" role="status"></div>
        </dialog>
      `);
      el('closeGiftHistory').onclick = () => dialog.close();
      return dialog;
    }

    async function openGiftHistory(lineId, seq) {
      const dialog = ensureGiftHistoryDialog();
      const request = ++giftHistoryRequest;
      const numSeq = Number(seq) || 0;
      el('giftHistoryTitle').textContent = numSeq ? `第 ${numSeq} 段 · 文房赠礼` : '文房赠礼明细';
      el('giftHistoryMeta').textContent = '';
      el('giftHistorySummary').textContent = '';
      const list = el('giftHistoryList');
      list.innerHTML = '<p class="muted">正在读取赠礼明细…</p>';
      if (!dialog.open) dialog.showModal();
      try {
        const data = await api('/continuations/' + encodeURIComponent(lineId) + '/gifts');
        if (request !== giftHistoryRequest || !dialog.open) return;
        const items = Array.isArray(data?.items) ? data.items : [];
        const summary = data?.summary;
        if (summary && items.length) {
          el('giftHistorySummary').textContent = `共 ${Number(summary.totalCount || 0)} 份文房赠礼 · 合计 ${Number(summary.totalInk || 0)} 墨滴`;
        }
        if (!items.length) {
          list.innerHTML = '<p class="community-empty">这段还没有收到文房赠礼。</p>';
          return;
        }
        list.innerHTML = items.map((item) => `
          <article class="gift-record">
            <div class="gift-record-head">
              <span class="gift-record-badge" aria-hidden="true">${escapeHtml(item.badge || '礼')}</span>
              <strong class="gift-record-title">${escapeHtml(item.label || item.giftKey || '文房赠礼')}</strong>
              <span class="meta">${escapeHtml(item.senderName || '读者')} · ${fmtTime(item.createdAt)}</span>
            </div>
            ${item.message ? `<p class="gift-record-message">${escapeHtml(item.message)}</p>` : ''}
          </article>
        `).join('');
      } catch (error) {
        if (request !== giftHistoryRequest || !dialog.open) return;
        list.innerHTML = '';
        const tip = document.createElement('p');
        tip.className = 'community-empty';
        tip.textContent = userErrorMessage(error);
        list.appendChild(tip);
      }
    }

    return { openGiftSend, openGiftHistory };
  }

  const features = Object.freeze({ giftReturnInk, createIntentStore, createGifts });
  if (typeof module === 'object' && module.exports) module.exports = features;
  else window.WF_GIFTS = features;
})();
