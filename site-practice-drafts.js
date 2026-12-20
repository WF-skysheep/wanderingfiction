(() => {
  'use strict';

  // 批改或保存中的文本优先。未同步副本只能基于同一版账号稿自动恢复。
  function planRestore(session, local, pending, submission) {
    const serverDraft = String(session?.draftContent || '');
    const version = session?.draftVersion || 'none';
    if (submission || pending) {
      const content = submission ? submission.content : pending.next ?? pending.content;
      return { content, serverDraft, version: pending?.version ?? version };
    }
    if (!local || local.content === serverDraft) {
      return { content: serverDraft, serverDraft, version, clearLocal: Boolean(local) };
    }
    // 无版本旧稿仅在账号端没有这道题时可以直接同步。跨窗口找回的稿件必须确认。
    const base = local.baseVersion ?? (session ? 'legacy' : 'none');
    const conflict = Boolean(local.review || base !== version);
    return { content: local.content, serverDraft, version: base, conflict, sync: !conflict };
  }

  function draftDifference(local, saved) {
    const device = Array.from(local);
    const account = Array.from(saved);
    // 去掉共同的首尾，长文打开时直接定位到第一处不同，原文可原样选择与复制。
    const limit = Math.min(device.length, account.length);
    let prefix = 0;
    let suffix = 0;
    while (prefix < limit && device[prefix] === account[prefix]) prefix++;
    while (suffix < limit - prefix && device[device.length - 1 - suffix] === account[account.length - 1 - suffix]) suffix++;
    return { device, account, prefix, suffix };
  }

  function createLocalDrafts(state, onClear, storage = window) {
    function draftKey(promptId) {
      return 'wf_practice_draft_v1:' + ((state.user && state.user.id) || 'guest') + ':' + promptId;
    }

    // 每份未同步稿单独存放。其他标签页的修改不能被本页迟到的保存回执清掉。
    function recoveryPrefix() {
      return 'wf_practice_recovery_v1:' + state.user.id + ':';
    }

    function recoveryCopies() {
      const copies = new Map();
      if (!state.user) return copies;
      const prefix = recoveryPrefix();
      try {
        for (let i = 0; i < storage.localStorage.length; i++) {
          const key = storage.localStorage.key(i);
          if (!key?.startsWith(prefix)) continue;
          let record;
          try { record = JSON.parse(storage.localStorage.getItem(key)); } catch { continue; }
          if (!record?.promptId || record.file !== key || typeof record.content !== 'string') continue;
          const previous = copies.get(record.promptId);
          if (!previous || record.at > previous.at) copies.set(record.promptId, record);
        }
      } catch { /* 无本地存储时仍可使用本页内存。 */ }
      return copies;
    }

    function readLocalDraft(promptId, recover = false) {
      const key = draftKey(promptId);
      if (state.draft.unsynced.has(key)) return state.draft.unsynced.get(key);
      let local;
      try {
        const parsed = JSON.parse(storage.sessionStorage.getItem(key));
        if (typeof parsed?.content === 'string') local = parsed;
      } catch (error) { /* 存储不可用时忽略 */ }
      if (!local && recover) {
        local = recoveryCopies().get(promptId);
        // 其他窗口可能仍在编辑，不能擅自代它上传。
        if (local) local.review = true;
      }
      if (local) state.draft.unsynced.set(key, local);
      return local;
    }

    function ownsCopy(record, promptId) {
      if (typeof record?.file !== 'string' || record.promptId !== promptId ||
          !record.file.startsWith(recoveryPrefix() + promptId + ':')) return false;
      const current = JSON.parse(storage.localStorage.getItem(record.file));
      return current?.file === record.file && current.promptId === promptId && current.at === record.at &&
        current.content === record.content && current.baseVersion === record.baseVersion;
    }

    function writeLocalDraft(promptId, content, baseVersion = state.draft.version) {
      const key = draftKey(promptId);
      const previous = state.draft.unsynced.get(key);
      const snapshot = {
        promptId, content: String(content || ''), baseVersion, at: Date.now(),
        title: state.detail?.prompt?.id === promptId ? state.detail.prompt.title : previous?.title,
        review: state.editorPromptId === promptId && state.draft.conflict,
      };
      try {
        snapshot.file = ownsCopy(previous, promptId) ? previous.file
          : recoveryPrefix() + promptId + ':' + Date.now() + '-' + Math.random().toString(36).slice(2);
        storage.localStorage.setItem(snapshot.file, JSON.stringify(snapshot));
      } catch { delete snapshot.file; }
      state.draft.unsynced.set(key, snapshot);
      try { storage.sessionStorage.setItem(key, JSON.stringify(snapshot)); } catch { /* 仍有内存中的原文 */ }
    }

    function clearLocalDraft(promptId) {
      const key = draftKey(promptId);
      const previous = state.draft.unsynced.get(key);
      try {
        if (ownsCopy(previous, promptId)) storage.localStorage.removeItem(previous.file);
      } catch { /* 清理失败时保留副本 */ }
      state.draft.unsynced.delete(key);
      state.draft.failed.delete(promptId);
      try { storage.sessionStorage.removeItem(key); } catch { state.draft.unsynced.set(key, null); }
      onClear(promptId);
    }

    return { draftKey, recoveryCopies, readLocalDraft, writeLocalDraft, clearLocalDraft };
  }

  function bindComparison({ state, $, clear, node, countEffective, chooseDraft }) {
    // 未手动滚动的预览在转屏后仍对准差异。已翻动的一侧按自己的阅读进度恢复。
    const previewPositions = new WeakMap();
    function alignDraftPreview(box, opened = false) {
      const mark = box.querySelector('mark');
      if (!mark || !box.clientHeight) return;
      const previous = opened ? null : previewPositions.get(box);
      const width = box.clientWidth;
      const height = box.clientHeight;
      if (previous?.width === width && previous.height === height) return;
      const progress = previous?.progress;
      if (progress != null) {
        box.scrollTop = progress * (box.scrollHeight - height);
      } else {
        const style = getComputedStyle(box);
        const line = parseFloat(style.lineHeight);
        const padding = parseFloat(style.paddingTop);
        const top = mark.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
        const first = Math.floor((top - height / 3) / line);
        box.scrollTop = first > 0 ? first * line + padding : 0;
      }
      previewPositions.set(box, { width, height, progress, top: box.scrollTop });
    }

    function compareDrafts() {
      if (!state.draft.conflict || !state.detail) return;
      const { device, account, prefix, suffix } = draftDifference($('draftEditor').value, state.draft.lastSaved);
      function preview(side, chars) {
        const text = chars.join('');
        $(side + 'DraftCount').textContent = countEffective(text) + ' 字';
        const box = clear($(side + 'DraftText'));
        if (!chars.length) return;
        const end = chars.length - suffix;
        box.append(chars.slice(0, prefix).join(''), node('mark', { text: chars.slice(prefix, end).join('') }), chars.slice(end).join(''));
      }
      preview('device', device);
      preview('account', account);
      $('chooseDeviceDraft').textContent = device.length ? '用本机稿更新账号' : '清空账号稿';
      $('chooseAccountDraft').textContent = account.length ? '用账号稿替换本机稿' : '清空本机稿';
      const dialog = $('draftCompare');
      dialog.showModal();
      dialog.scrollTop = 0;
      for (const box of dialog.querySelectorAll('.version-text')) alignDraftPreview(box, true);
    }

    $('compareDraftBtn').addEventListener('click', compareDrafts);
    const observer = typeof ResizeObserver === 'function' && new ResizeObserver(entries => {
      for (const { target } of entries) alignDraftPreview(target);
    });
    for (const box of $('draftCompare').querySelectorAll('.version-text')) {
      if (observer) observer.observe(box);
      box.addEventListener('scroll', () => {
        const pos = previewPositions.get(box);
        if (!pos || pos.width !== box.clientWidth || pos.height !== box.clientHeight || Math.abs(pos.top - box.scrollTop) < 1) return;
        pos.top = box.scrollTop;
        pos.progress = pos.top / Math.max(1, box.scrollHeight - pos.height);
      });
    }
    $('closeDraftCompare').addEventListener('click', () => $('draftCompare').close());
    $('draftCompare').addEventListener('close', () => {
      if ($('draftCompare').open) return;
      clear($('deviceDraftText'));
      clear($('accountDraftText'));
    });
    $('chooseDeviceDraft').addEventListener('click', () => chooseDraft(true));
    $('chooseAccountDraft').addEventListener('click', () => chooseDraft(false));
  }

  const features = Object.freeze({ createLocalDrafts, planRestore, draftDifference, bindComparison });
  if (typeof module === 'object' && module.exports) module.exports = features;
  else window.WF_DRAFTS = features;
})();
