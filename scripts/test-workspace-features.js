'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { targetFor, projectLink, lineDestination } = require('../site-notice-targets');
const { createIntentStore, giftReturnInk } = require('../site-gifts');
const { createLocalDrafts, planRestore, draftDifference } = require('../site-practice-drafts');
const { emptyLedger, ledgerQuery, nextLedgerPage } = require('../site-practice-ledger');

function storage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key: index => Array.from(values.keys())[index] ?? null,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

test('赠礼和续写从列表与跨页链接定位同一段，其他消息不误跳转', () => {
  for (const kind of ['gift', 'continuation']) {
    const message = { kind, action: 'project', projectId: '书&1', targetId: 'a#b' };
    assert.equal(targetFor(message), 'line');
    const link = new URL(projectLink(message), 'https://example.org/');
    assert.equal(link.pathname, '/wf.html');
    assert.deepEqual(Object.fromEntries(link.searchParams), { project: '书&1', from: 'notice', line: 'a#b' });
    assert.match(projectLink({ ...message, targetId: '' }), /&line=latest$/);
  }
  assert.equal(targetFor({ action: 'community', kind: 'collaboration', projectId: 'p' }), 'collaboration');
  assert.equal(targetFor({ action: 'worldbook', targetId: 'b' }), 'worldbook');
  assert.equal(targetFor({ action: 'revisions', projectId: 'p' }), 'project');
  assert.equal(targetFor({ action: 'comments' }), null);
  assert.equal(projectLink({ action: 'reviews', projectId: 'p' }), '');
  assert.equal(targetFor({ action: 'unknown', projectId: 'p' }), null);
});

test('旧通知可定位末段，已删段落提示缺失，迟到结果不能切换当前作品', () => {
  const book = { id: 'p', continuations: Array.from({ length: 21 }, (_, i) => ({ id: String(i + 1) })) };
  for (const id of ['10', '11', '21']) assert.deepEqual(lineDestination(book, 'p', id), { id });
  assert.deepEqual(lineDestination(book, 'p'), { id: '21' });
  assert.deepEqual(lineDestination(book, 'p', '99'), { missing: true });
  assert.deepEqual(lineDestination({ id: 'p' }, 'p'), { missing: true });
  assert.equal(lineDestination(book, 'other', '11'), null);
});

test('赠礼回执丢失可跨页核对，迟到的旧回执不能删除新赠礼', () => {
  const local = storage();
  const key = 'wf_pending_gift_v1:reader:line';
  const create = () => createIntentStore(() => local);
  const first = { requestId: 'a'.repeat(32), giftKey: 'ink', message: '第一笔' };
  const next = { ...first, requestId: 'b'.repeat(32), message: '第二笔' };
  const original = create();
  original.saveGiftIntent({ key }, first);
  const reopened = create();
  assert.deepEqual(reopened.pendingGift(key), first);
  assert.equal(reopened.pendingGift('wf_pending_gift_v1:other:line'), null);
  reopened.saveGiftIntent({ key }, next);
  original.saveGiftIntent({ key, requestId: first.requestId }, null);
  assert.deepEqual(create().pendingGift(key), next);
  reopened.saveGiftIntent({ key, requestId: next.requestId }, null);
  assert.equal(create().pendingGift(key), null);
  local.setItem(key, '{"requestId":"broken"}');
  assert.equal(create().pendingGift(key), null);
});

test('存储不可用仍保留赠礼重试编号，回礼可以为零', () => {
  const store = createIntentStore(() => { throw Error('不可用'); });
  const intent = { requestId: 'c'.repeat(32), giftKey: 'ink', message: '' };
  store.saveGiftIntent({ key: 'reader' }, intent);
  assert.deepEqual(store.pendingGift('reader'), intent);
  assert.equal(giftReturnInk({ costInk: 11, returnInk: 0 }), 0);
  assert.equal(giftReturnInk({ costInk: 11 }), 5);
});

test('草稿版本、找回稿件、主动清空和批改中正文各有恢复优先级', () => {
  const session = { draftContent: '账号稿', draftVersion: 'v2' };
  const local = { content: '', baseVersion: 'v2' };
  assert.equal(planRestore(session, local).sync, true);
  assert.equal(planRestore(session, { ...local, review: true }).conflict, true);
  assert.equal(planRestore(session, { ...local, baseVersion: 'v1' }).conflict, true);
  assert.equal(planRestore(session, { content: '无版本' }).conflict, true);
  assert.equal(planRestore(null, { content: '无版本' }).sync, true);
  assert.equal(planRestore(session, { content: '账号稿' }).clearLocal, true);
  const pending = { content: '送出时', next: '', version: 'v1' };
  assert.equal(planRestore(session, local, pending).content, '');
  assert.equal(planRestore(session, local, pending, { content: '批改中' }).content, '批改中');
  const { prefix, suffix, device } = draftDifference('🌙蓝色小屋', '🌙红色小屋');
  assert.equal(prefix, 1);
  assert.equal(suffix, 3);
  assert.deepEqual(device.slice(prefix, -suffix), ['蓝']);
});

test('另一标签页写入后，旧窗口清理只能移除自身的快照', () => {
  const localStorage = storage();
  const open = id => createLocalDrafts({
    user: { id }, draft: { unsynced: new Map(), failed: new Set(), version: 'v1' },
  }, () => {}, { localStorage, sessionStorage: storage() });
  const first = open('a');
  first.writeLocalDraft('题', '原文');
  assert.equal(open('b').readLocalDraft('题', true), undefined);
  const other = open('a');
  assert.equal(other.readLocalDraft('题', true).review, true);
  other.writeLocalDraft('题', '新稿');
  first.clearLocalDraft('题');
  assert.equal(open('a').readLocalDraft('题', true).content, '新稿');
  other.clearLocalDraft('题');
  assert.equal(localStorage.length, 0);
});

test('流水翻页保持收支筛选，首条有更新时从头刷新，异常页可原位重试', () => {
  const view = emptyLedger('expense');
  const first = { items: [{ id: 'b' }], hasMore: true, nextBefore: 'b', total: 2 };
  Object.assign(view, nextLedgerPage(view, first, true));
  const cursor = ledgerQuery(view, false);
  assert.match(cursor, /direction=expense&before=b$/);
  for (const items of [[{ id: 'b' }], [{ id: 'a' }, { id: 'a' }], [], null]) {
    assert.throws(() => nextLedgerPage(view, { items, hasMore: true }, false));
    assert.equal(ledgerQuery(view, false), cursor);
    assert.deepEqual(view.items, first.items);
  }
  Object.assign(view, nextLedgerPage(view, { items: [{ id: 'a' }], latestId: 'c' }, false));
  assert.equal(view.newEntries, true);
  assert.deepEqual(view.items.map(row => row.id), ['b', 'a']);
  assert.match(ledgerQuery(view, true), /direction=expense&offset=0$/);
  Object.assign(view, nextLedgerPage(view, { items: [{ id: 'c' }, { id: 'b' }] }, true));
  assert.equal(view.newEntries, false);
  assert.deepEqual(view.items.map(row => row.id), ['c', 'b']);
});
