// Portable copies never contain account IDs, original database keys or revision tokens.
// The same allowlist is used in both directions, including for every historical draft.
(() => {
  'use strict';
  const format = 'WanderingFiction/1';
  const maxBytes = 64 * 1024 * 1024;
  const supported = ['book', 'journal', 'note'];
  const categories = Object.freeze(['随记', '人物', '场景', '对白', '情节']);
  const notes = ['outline', 'people', 'places', 'timeline', 'notes'];
  const invalid = () => { throw Error('这份备份不完整或格式不支持，原稿没有改动。'); };
  // Count code points without allocating a large array for each long chapter.
  const count = text => text.replace(/\s|[\uD800-\uDBFF](?=[\uDC00-\uDFFF])/g, '').length;
  function string(value, limit) {
    if (typeof value !== 'string' || value.length > limit) invalid();
    return value;
  }
  function integer(value, upper) {
    if (!Number.isSafeInteger(value) || value < 0 || value > upper) invalid();
    return value;
  }

  function pick(draft, includeCounts = false) {
    if (!draft || !supported.includes(draft.kind) || !Array.isArray(draft.pages) || !draft.pages.length ||
        !draft.materials || typeof draft.materials !== 'object' || Array.isArray(draft.materials)) invalid();
    const materials = {};
    for (const key of notes) {
      if (Object.hasOwn(draft.materials, key)) materials[key] = string(draft.materials[key], maxBytes);
    }
    const pages = draft.pages.map(page => {
      if (!page || typeof page !== 'object') invalid();
      const text = string(page.text, maxBytes);
      const start = integer(page.start ?? text.length, text.length);
      const end = integer(page.end ?? start, text.length);
      if (end < start) invalid();
      return {
        title: string(page.title, 160), text, start, end,
        ...(draft.kind === 'book' && page.memo !== undefined ? { memo: string(page.memo, 600) } : {}),
        direction: page.direction === 'backward' ? 'backward' : 'forward',
        scroll: Number.isFinite(page.scroll) ? Math.max(0, page.scroll) : 0,
        heading: page.heading === true, volume: page.volume === true,
        ...(includeCounts ? { words: count(text) } : {}),
      };
    });
    return {
      kind: draft.kind, title: string(draft.title, 180), author: string(draft.author, 80),
      ...(draft.kind === 'note' && categories.includes(draft.category) ? { category: draft.category } : {}),
      goal: integer(draft.goal, 99999999), active: integer(draft.active, pages.length - 1),
      pages, materials,
    };
  }
  function snapshots(entries, includeCounts) {
    if (!Array.isArray(entries)) invalid();
    let previous = 0;
    return entries.map(entry => {
      if (!entry || typeof entry !== 'object') invalid();
      const at = integer(entry.at, 8640000000000000);
      if (at <= previous) invalid();
      previous = at;
      return { at, label: string(entry.label, 120), draft: pick(entry.draft, includeCounts) };
    });
  }
  function backup(draft, versions) {
    const file = new Blob([JSON.stringify({
      format, draft: pick(draft), versions: snapshots(versions, false),
    })], { type: 'application/json;charset=utf-8' });
    if (file.size > maxBytes) throw Error('完整备份超过 64 MB，请先导出正文和素材。');
    return file;
  }
  async function unpack(file) {
    if (!file.size) throw Error('选中的文件是空的。');
    if (file.size > maxBytes) throw Error('请选取不超过 64 MB 的 WF 备份或 UTF-8 文本。');
    let value;
    try { value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw Error('无法读取文件，请使用 WF 备份或 UTF-8 文本。'); }
    if (/\.txt$/i.test(file.name)) {
      if (value.includes('\0') || !value.trim()) throw Error('请选择含有正文的纯文本文件。');
      return { draft: pick({
        title: file.name.replace(/\.txt$/i, '').slice(0, 180), author: '', goal: 0,
        kind: 'book', active: 0, materials: {}, pages: [{ title: '', text: value.replace(/\r\n?/g, '\n') }],
      }, true), versions: [] };
    }
    let copy;
    try { copy = JSON.parse(value); } catch { invalid(); }
    if (copy?.format !== format) invalid();
    return { draft: pick(copy.draft, true), versions: snapshots(copy.versions, true) };
  }
  if (typeof module === 'object' && module.exports) module.exports = { pick };
  else window.WF_STUDIO_ARCHIVE = Object.freeze({ backup, unpack, pick, count, categories });
})();
