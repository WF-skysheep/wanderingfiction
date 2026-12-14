'use strict';

// node scripts/test-life-ui.js; LIFE_UI_REF=<commit> tests the same flows against older assets.
// A fresh Chrome profile signs in to the real local routes backed by a disposable SQLite DB.
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { createAIProvider } = require('../aliyun-backend/ai-provider');
const { beijingDateKey } = require('../aliyun-backend/wf-shared');

// Runs before life.js. Only an explicitly held response is delayed or replaced by a test 503.
function observeNetwork() {
  window.WF_SITE_CONFIG = { getApiBases: () => [location.origin] };
  const originalFetch = window.fetch.bind(window);
  const pending = new Map();
  const requests = [];
  window.testNetwork = {
    requests,
    hold(key) {
      let arrived, resume;
      const ready = new Promise(resolve => { arrived = resolve; });
      const release = new Promise(resolve => { resume = resolve; });
      pending.set(key, { arrived, release });
      return { ready, resume };
    },
  };
  window.fetch = async (url, options = {}) => {
    const key = `${options.method || 'GET'} ${new URL(url, location.href).pathname}`;
    requests.push(key);
    const gate = pending.get(key);
    pending.delete(key);
    const response = await originalFetch(url, options);
    if (!gate) return response;
    const body = await response.text();
    gate.arrived(); // The server has completed this exact read/write and produced its snapshot.
    if (await gate.release === 'fail') {
      return Response.json({ error: '测试用读取失败' }, { status: 503 });
    }
    return new Response(body, { status: response.status, headers: response.headers });
  };
}

async function runBrowser(width, today) {
  const results = [];
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(predicate, label) {
    const deadline = performance.now() + 4000;
    while (!predicate()) {
      if (performance.now() > deadline) throw Error(label);
      await wait(10);
    }
  }
  function check(condition, label) { if (!condition) throw Error(label); }
  async function request(route, body, method = body === undefined ? 'GET' : 'POST') {
    const response = await fetch('/wf/api/' + route, {
      method, headers: body && { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json();
    check(response.ok, `${method} ${route} (${response.status}) ${data.error || ''}`);
    return data;
  }
  const account = { username: `life_ui_${width}`, password: crypto.randomUUID() };
  await request('auth/register', account);
  await request('auth/login', account);
  const first = '2001-02-01';
  const second = '2001-02-02';
  const dayPath = date => `/wf/api/life/day/${date}`;
  const addDaily = (date, title, points = 10) => request(`life/day/${date}/daily`, { title, points });
  await addDaily(first, '甲日清单');
  await addDaily(second, '乙日清单');
  await addDaily(today, '今日清单样本');
  await request('life/nodes', { kind: 'task', track: 'side', title: '待排支线', planDate: '2100-01-01' });

  const frame = document.createElement('iframe');
  frame.width = width;
  frame.height = 850;
  frame.style.border = '0';
  document.body.append(frame);
  const q = selector => frame.contentDocument.querySelector(selector);
  const text = selector => q(selector)?.textContent.trim() || '';
  const hasItem = title => [...frame.contentDocument.querySelectorAll('.day-item strong')].some(node => node.textContent === title);
  const network = () => frame.contentWindow.testNetwork;
  function click(selector) {
    const button = q(selector);
    check(button && !button.disabled && button.getClientRects().length, `操作不可用 ${selector}`);
    button.scrollIntoView({ block: 'center' });
    const rect = button.getBoundingClientRect();
    check(rect.left >= -1 && rect.right <= width + 1, `控件超出 ${width}px ${selector}`);
    button.click();
  }
  function input(selector, value, event = 'input') {
    const field = q(selector);
    field.value = value;
    field.dispatchEvent(new Event(event, { bubbles: true }));
  }
  const date = value => input('#dateInput', value, 'change');
  async function openPage() {
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    frame.src = '/life.html';
    await loaded;
    await until(() => q('.daily-quick-form'), '登录后未出现清单');
    check(frame.contentWindow.innerWidth === width, '视口宽度不符');
  }
  async function test(name, run) {
    try {
      await openPage();
      await run();
      results.push(`${width}px PASS ${name}`);
    } catch (error) {
      results.push(`${width}px FAIL ${name} — ${error.message}`);
    }
  }
  async function release(gate, mode) {
    await gate.ready;
    gate.resume(mode);
    // Yield past the JSON body read and the app's promise continuations.
    await new Promise(resolve => frame.contentWindow.requestAnimationFrame(resolve));
    await wait(0);
  }

  await test('切日读取期间无法勾选旧项或排入错误日期', async () => {
    const gate = network().hold(`GET ${dayPath(first)}`);
    date(first);
    await gate.ready;
    q('.day-check')?.click();
    const wrongWrite = network().requests.some(key => key.startsWith(`POST ${dayPath(first)}/items/`));
    check(!wrongWrite, '用甲日 URL 提交了上一天的清单项');
    check(!q('.day-check') && !q('.daily-quick-form') && q('#openPickerBtn').disabled, '读取中仍可操作旧清单');
    click('#tab-side');
    check(!q('[data-action="schedule-node"]:enabled'), '读取中可从任务树排期');
    await release(gate);
    click('#tab-day');
    await until(() => hasItem('甲日清单'), '甲日未载入');
  });
  await test('快速切日后迟到的 GET 不得覆盖新日期', async () => {
    const gate = network().hold(`GET ${dayPath(first)}`);
    date(first);
    await gate.ready;
    date(second);
    await until(() => hasItem('乙日清单'), '乙日未载入');
    await release(gate);
    check(q('#dateInput').value === second && hasItem('乙日清单') && !hasItem('甲日清单'), '乙日显示了甲日清单');
  });
  await test('离开又返回同日时保留最新快照', async () => {
    const gate = network().hold(`GET ${dayPath(first)}`);
    date(first);
    await gate.ready;
    date(second);
    await until(() => hasItem('乙日清单'), '乙日未载入');
    await addDaily(first, '再次进入才有');
    date(first);
    await until(() => hasItem('再次进入才有'), '新快照未载入');
    await release(gate);
    check(hasItem('再次进入才有'), '同日期较旧快照覆盖新快照');
  });
  await test('迟到的日常写响应保留当前日清单与输入', async () => {
    date(first);
    await until(() => hasItem('甲日清单'), '甲日未载入');
    const gate = network().hold(`POST ${dayPath(first)}/daily`);
    input('.daily-quick-title', '只写入甲日');
    click('.daily-quick-form button');
    await gate.ready;
    date(second);
    await until(() => hasItem('乙日清单'), '乙日未载入');
    input('.daily-quick-title', '乙日草稿');
    await release(gate);
    check(hasItem('乙日清单') && !hasItem('只写入甲日'), '旧写响应覆盖乙日清单');
    check(q('.daily-quick-title').value === '乙日草稿', '旧写响应清空乙日草稿');
    for (const key of [first, second]) {
      const data = await request(`life/day/${key}`);
      check(data.day.items.some(item => item.title === '只写入甲日') === (key === first), '日常写入日期有误');
    }
  });
  await test('读取失败可在目标日期重试', async () => {
    const gate = network().hold(`GET ${dayPath(second)}`);
    date(second);
    await release(gate, 'fail');
    const retry = [...q('#dayGroups').querySelectorAll('button')].find(button => button.textContent.includes('重试'));
    check(q('#dateInput').value === second && retry && !q('.day-check') && q('#openPickerBtn').disabled, '失败后缺少安全的原日重试入口');
    retry.click();
    await until(() => hasItem('乙日清单') && !q('#openPickerBtn').disabled, '重试没有恢复清单');
  });
  await test('日期选择与步进遵守接口上下限', async () => {
    const field = q('#dateInput');
    check(field.min === '2000-01-01' && field.max === '2100-12-31', '日期输入没有接口上下限');
    for (const [edge, step, invalid] of [[field.min, '-1', '1999-12-31'], [field.max, '1', '2101-01-01']]) {
      date(edge);
      await until(() => q('.daily-quick-form') && network().requests.includes(`GET ${dayPath(edge)}`), '有效边界不能读取');
      const arrow = q(`[data-action="shift-date"][data-days="${step}"]`);
      check(arrow.disabled, '日期边界仍可越过');
      arrow.click();
      date(invalid);
      date('');
      check(field.value === edge && !network().requests.includes(`GET ${dayPath(invalid)}`), '发出了越界请求或丢失有效日期');
    }
    click('#goTodayBtn');
    await until(() => hasItem('今日清单样本'), '回到今天失败');
  });

  await test('商店读取失败可在商店页重试', async () => {
    const gate = network().hold('GET /wf/api/life/shop');
    click('#tab-shop');
    await release(gate, 'fail');
    const retry = [...frame.contentDocument.querySelectorAll('#shopShelves button')].find(button => button.textContent.includes('重试'));
    check(retry && !q('.shelf'), '商店失败后没有显示安全的重试入口');
    retry.click();
    await until(() => q('.shelf[data-track="daily"]'), '商店重试没有恢复货架');
  });
  await test('已有商店快照时读取失败也显示重试', async () => {
    click('#tab-shop');
    await until(() => q('.shelf[data-track="daily"]'), '商店首次读取失败');
    click('#tab-day');
    const gate = network().hold('GET /wf/api/life/shop');
    click('#tab-shop');
    await release(gate, 'fail');
    const retry = [...frame.contentDocument.querySelectorAll('#shopShelves button')].find(button => button.textContent.includes('重试'));
    check(retry && !q('.shelf'), '已有旧商店快照时仍显示旧货架');
    retry.click();
    await until(() => q('.shelf[data-track="daily"]'), '旧商店快照重试没有恢复货架');
  });

  const reward = await request('life/rewards', { track: 'daily', title: '休息一会', cost: 6, stock: 1 });
  const shelfBalance = '.shelf[data-track="daily"] .shelf-head b';
  const walletBalance = '.wallet-item[data-track="daily"] [data-count-to]';
  function checkTask(title) {
    const item = [...frame.contentDocument.querySelectorAll('.day-item')].find(row => row.querySelector('strong')?.textContent === title);
    click(`[data-action="toggle-done"][data-item-id="${item.querySelector('.day-check').dataset.itemId}"]`);
  }
  await test('入账和兑换后，钱包、货架、可兑数和流水一致', async () => {
    click('#tab-shop');
    const redeem = `[data-action="redeem"][data-id="${reward.id}"]`;
    await until(() => q(redeem)?.disabled, '首次进店没有显示余额不足');
    click('#tab-day');
    checkTask('今日清单样本');
    await until(() => q(walletBalance)?.dataset.countTo === '10', '完成日常后钱包未更新');
    check(text(shelfBalance) === '10' && !q(redeem).disabled && text('#tab-shop .tab-count') === '1', '入账后货架或可兑数仍用旧余额');
    click('#tab-shop');
    await until(() => text('#shopHistory').includes('今日清单样本'), '再次进店没有最新入账明细');
    click(redeem);
    click('#confirmYesBtn');
    await until(() => text(shelfBalance) === '4' && q(redeem)?.disabled && text('#shopHistory').includes('休息一会'), '兑换后货架或流水未更新');
    check(!q('#tab-shop .tab-count') && q(walletBalance).dataset.countTo === '4', '兑换后可兑数或钱包未更新');
    const shop = await request('life/shop');
    check(shop.wallet.daily === 4 && shop.redemptions.length === 1, '兑换没有正确入账');
  });
  await addDaily(today, '晚到响应测试', 7);
  await test('较早的进店响应不能覆盖随后到账的积分和明细', async () => {
    const gate = network().hold('GET /wf/api/life/shop');
    click('#tab-shop');
    await gate.ready;
    click('#tab-day');
    checkTask('晚到响应测试');
    await until(() => q('.day-item.done strong') && [...frame.contentDocument.querySelectorAll('.day-item.done strong')].some(e => e.textContent === '晚到响应测试'), '清单未完成');
    const actual = (await request('life/shop')).wallet.daily;
    click('#tab-shop');
    await until(() => text('#shopHistory').includes('晚到响应测试'), '第二次进店未读到明细');
    await release(gate);
    check(text('#shopHistory').includes('晚到响应测试') && Number(text(shelfBalance)) === actual && Number(q(walletBalance).dataset.countTo) === actual, '旧商店快照覆盖了新的入账');
  });

  await addDaily(today, '计时验证', 13);
  const fits = () => check(frame.contentDocument.documentElement.scrollWidth <= width, '页面横向溢出');
  await test('周视图、切日草稿、搜索与清空', async () => {
    fits();
    input('.daily-quick-title', '保留这行');
    if (width <= 940) click('#toggleWeek');
    check(q('#weekStrip [aria-pressed="true"]').dataset.date === today, '选中日不符');
    click('#weekStrip [data-days="-7"]');
    await until(() => q('.daily-quick-form') && q('#dateInput').value !== today, '上周未载入');
    check(!q('.daily-quick-title').value, '跨日误用草稿');
    click('#goTodayBtn');
    await until(() => q('.daily-quick-title')?.value === '保留这行', '返回今日未保留草稿');
    if (width <= 660) click('#toggleSearch');
    input('#daySearch', '计时验证');
    check(!hasItem('今日清单样本') && hasItem('计时验证'), '搜索未筛选');
    click('[data-filter="done"]');
    check(!hasItem('计时验证'), '状态筛选未叠加');
    click('[data-action="reset-day"]');
    check(hasItem('计时验证') && hasItem('今日清单样本'), '重置失败');
    fits();
  });
  await test('专注暂停、恢复、完成防连击、积分回执与撤销', async () => {
    click('[data-filter="pending"]');
    click('.start-focus');
    check(q('#focusRoom').open && text('#focusTitle') === '计时验证', '专注目标错误');
    await until(() => text('#focusClock') !== '00:00', '计时没有推进');
    click('#focusPause');
    const paused = text('#focusClock');
    check(text('#focusPause') === '继续', '暂停未生效');
    click('#focusExit');
    click('.start-focus');
    check(text('#focusClock') >= paused, '恢复计时丢失');
    const itemId = q('.day-check').dataset.itemId;
    const key = 'POST ' + dayPath(today) + '/items/' + itemId + '/done';
    const held = network().hold(key);
    click('#focusDone');
    await held.ready;
    q('#focusDone').click();
    check(network().requests.filter(x => x === key).length === 1, '重复完成');
    await release(held);
    await until(() => !q('#focusRoom').open && text('#dayCredits').includes('计时验证'), '未入账');
    check(!hasItem('计时验证') && text('#toast').includes('+13'), '待办或回执未更新');
    click('#toast button');
    await until(() => hasItem('计时验证') && !text('#dayCredits').includes('计时验证'), '撤销未回退');
    fits();
  });
  await test('钱包定位货架，可兑换筛选和防重复提交', async () => {
    const item = await request('life/rewards', { track: 'daily', title: '散步', cost: 1, stock: 3 });
    click('.wallet-item[data-track="daily"]');
    const button = '[data-action="redeem"][data-id="' + item.id + '"]';
    await until(() => q(button), '没有新奖励');
    check(!q('.shelf[data-track="main"]'), '没有定位日常货架');
    click('#shopReady');
    check(q(button) && !q('.reward button:disabled'), '筛选可兑错误');
    const key = 'POST /wf/api/life/rewards/' + item.id + '/redeem';
    const held = network().hold(key);
    click(button);
    click('#confirmYesBtn');
    await held.ready;
    check(q(button).disabled, '兑换期间仍可连击');
    await release(held);
    await until(() => text('#shopHistory').includes('散步') && !q(button).disabled, '兑换没有完成');
    check(network().requests.filter(x => x === key).length === 1, '重复兑换');
    fits();
  });

  await test('服务器已扣分但兑换响应失败，确认重试只扣一笔', async () => {
    const reward = await request('life/rewards', { track: 'daily', title: '散步重试', cost: 1, stock: 3 });
    const before = await request('life/shop');
    click('#tab-shop');
    const button = '[data-action="redeem"][data-id="' + reward.id + '"]';
    await until(() => q(button), '没有重试奖励');
    const gate = network().hold('POST /wf/api/life/rewards/' + reward.id + '/redeem');
    click(button);
    click('#confirmYesBtn');
    await release(gate, 'fail');
    await until(() => !q(button).disabled && q('#toast.err'), '未显示网络错误');
    click(button);
    click('#confirmYesBtn');
    await until(() => text('#toast').includes('未重复扣分'), '重试没有复用请求标识');
    const after = await request('life/shop');
    check(after.wallet.daily === before.wallet.daily - 1 && after.redemptions.length === before.redemptions.length + 1, '重复扣分或重复发奖');
  });

  const claimRoot = await request('life/nodes', { track: 'side', kind: 'goal', title: '待领目标', points: 12 });
  const claimTask = await request('life/nodes', { parentId: claimRoot.id, kind: 'task', title: '唯一子项', points: 4 });
  await request('life/nodes/' + claimTask.id + '/complete', undefined, 'POST');
  await test('清单领取目标奖励后同步入账与目标树', async () => {
    check(text('.ready-goals').includes('待领目标'), '清单缺少待领取目标');
    click('.ready-goals [data-action="complete-node"]');
    await until(() => !q('.ready-goals') && text('#dayCredits').includes('待领目标'), '目标奖励未同步');
    click('#tab-side');
    check(q('[data-node-id="' + claimRoot.id + '"].done'), '目标状态未完成');
    fits();
  });

  // Use an untouched second account for the first task, then advance the same main goal through both states.
  const newcomer = { username: `life_new_${width}`, password: crypto.randomUUID() };
  await request('auth/register', newcomer);
  await request('auth/login', newcomer);
  const future = '2099-04-03';
  async function openNewTask() {
    date(future);
    await until(() => q('.daily-quick-form') && q('#dateBadge').textContent === '未来', '未来清单未就绪');
    click('#openPickerBtn');
    click('[data-action="picker-new"]');
    check(q('#nodeKind').value === 'task', '清单新建应为事情');
  }
  async function saveTask(title, track, parentId) {
    input('#nodeTitle', title);
    click('#nodeSaveBtn');
    await until(() => hasItem(title), `新事情未排到所选日期 ${title}`);
    const tree = await request('life/tree');
    const node = tree.nodes.find(row => row.title === title);
    check(node?.track === track && node.parentId === parentId, '持久化的轨道或上级错误');
    const futureItem = (await request(`life/day/${future}`)).day.items.find(item => item.nodeId === node.id);
    check(futureItem && q(`[data-action="toggle-done"][data-item-id="${futureItem.id}"]`).disabled, '未来清单只可规划');
    check(!(await request(`life/day/${today}`)).day.items.some(item => item.nodeId === node.id), '未来事情排进了今天');
  }
  function checkSideDefault() {
    check(q('#nodeTrack').value === 'side' && q('#nodeParent').value === '', '默认位置不是顶层支线');
    check(!q('#nodeTrack option[value="main"]:enabled'), '不可用的主线仍可选择');
  }
  await test('新账号清单第一件事直接建在顶层支线', async () => {
    await openNewTask();
    checkSideDefault();
    await saveTask('新用户的第一件事', 'side', null);
  });
  const main = await request('life/nodes', { track: 'main', kind: 'goal', title: '主线目标', points: 0 });
  await request(`life/nodes/${main.id}/complete`, undefined, 'POST');
  await test('主线已完成时避开不可用上级', async () => {
    await openNewTask();
    checkSideDefault();
    await saveTask('主线完成后新建', 'side', null);
  });
  await request(`life/nodes/${main.id}/reopen`, undefined, 'POST');
  await test('有可用主线时保留主线默认上级', async () => {
    await openNewTask();
    check(q('#nodeTrack').value === 'main' && q('#nodeParent').value === main.id, '未选中可用主线');
    check(!q('#nodeParent option[value=""]:enabled'), '主线顶层对具体事情开放');
    input('#nodeTrack', 'side', 'change');
    check(![...q('#nodeParent').options].some(o => o.textContent.includes('新用户的第一件事')), '把具体事情列为了可选上级');
    input('#nodeTrack', 'main', 'change');
    await saveTask('已有主线的新事情', 'main', main.id);
  });

  let parentId = main.id;
  for (let i = 1; i < 9; i++) {
    parentId = (await request('life/nodes', { parentId, title: '深层目标' + i, kind: 'goal' })).id;
  }
  await request('life/nodes', { parentId, title: '长标题'.repeat(36), description: '通过说明查找', kind: 'task' });
  await test('深层树搜索保留路径和折叠状态', async () => {
    click('#tab-main');
    fits();
    click('#toggleAllMainBtn');
    check(!text('#tree-main').includes('深层目标'), '折叠失败');
    input('#tree-tools-main input', '通过说明查找');
    check(text('#tree-main').includes('深层目标8') && text('#tree-main').includes('长标题'), '缺少搜索结果或路径');
    fits();
    click('#tree-tools-main [data-tree-reset]');
    check(!text('#tree-main').includes('深层目标'), '未恢复原折叠状态');
  });

  // 改期与顺延控制（独立账号隔离历史顺延与昨日日常数据）
  const triageAccount = { username: `life_triage_${width}`, password: crypto.randomUUID() };
  await request('auth/register', triageAccount);
  await request('auth/login', triageAccount);
  const shiftDate = (dateKey, delta) => {
    const d = new Date(`${dateKey}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  };
  const yesterday = shiftDate(today, -1);
  const twoDaysAgo = shiftDate(today, -2);
  const tomorrow = shiftDate(today, 1);
  const dayAfter = shiftDate(today, 2);

  await request('life/nodes', { track: 'side', kind: 'task', title: '顺延两天的支线', points: 12, planDate: twoDaysAgo });
  await request('life/nodes', { track: 'side', kind: 'task', title: '顺延一天的支线', points: 8, planDate: yesterday });
  await addDaily(today, '今日单次日常', 5);
  await request(`life/day/${today}/daily`, { title: '每日固定日常', points: 3, repeat: 'daily' });
  await addDaily(yesterday, '昨日未取快递', 6);
  await addDaily(yesterday, '昨日未写周报', 7);
  const yDoneRes = await addDaily(yesterday, '昨日已做完', 2);
  const yDoneItem = yDoneRes.day.items.find(i => i.nodeId === yDoneRes.id);
  await request(`life/day/${yesterday}/items/${yDoneItem.id}/done`, { done: true });

  function rowFor(title) {
    return [...frame.contentDocument.querySelectorAll('.day-item')].find(row => row.querySelector('strong')?.textContent === title);
  }

  await test('单条改期入口分层、顺延天数展示与 5 秒撤销', async () => {
    fits();
    const carriedRow = rowFor('顺延两天的支线');
    const dailyRow = rowFor('今日单次日常');
    const repeatRow = rowFor('每日固定日常');
    check(carriedRow && carriedRow.textContent.includes('已顺延 2 天'), '顺延项缺少已顺延天数');
    check(carriedRow.querySelector('.item-reschedule-inline'), '顺延项缺少行内改期入口');
    check(!dailyRow.querySelector('.item-reschedule-inline'), '普通单次日常不应增加行内改期按钮');
    check(!repeatRow.querySelector('[data-action="open-reschedule"]') && !repeatRow.querySelector('[data-action="quick-reschedule"]'), '每日重复项不应显示改期操作');

    // 普通单次日常通过「•••」一键推到明天并撤销
    dailyRow.querySelector('.more-item').click();
    const deferBtn = dailyRow.querySelector('[data-action="quick-reschedule"]');
    check(deferBtn && deferBtn.textContent.trim() === '推到明天', '普通待办缺少一键推到明天');
    deferBtn.click();
    await until(() => !hasItem('今日单次日常') && text('#toast').includes('改期到明天'), '推到明天未生效');
    click('#toast button');
    await until(() => hasItem('今日单次日常'), '推到明天撤销失败');

    // 顺延项通过行内「改期」弹层选明天并撤销
    click(`.day-item[data-item-id="${carriedRow.dataset.itemId}"] .item-reschedule-inline`);
    await until(() => !q('#rescheduleModal').classList.contains('hidden'), '改期弹窗未打开');
    check(q('#rescheduleDateInput').min === today, '自选日期下限不是今天');
    const tmrPreset = q(`#reschedulePresets [data-target="${tomorrow}"]`);
    check(tmrPreset && q(`#reschedulePresets [data-target="${today}"]`), '顺延项改期缺少今天/明天快捷项');
    tmrPreset.click();
    await until(() => !hasItem('顺延两天的支线') && q('#rescheduleModal').classList.contains('hidden'), '顺延改期到明天未生效');
    click('#toast button');
    await until(() => rowFor('顺延两天的支线')?.textContent.includes('已顺延 2 天'), '顺延改期撤销未恢复原顺延天数');
    fits();
  });

  await test('顶部顺延整理条批量改到今天、批量改期、全部移出与撤销', async () => {
    check(text('.carried-bar').includes('有 2 项历史顺延'), '顺延整理条计数错误');
    fits();
    click('[data-action="batch-carried-today"]');
    await until(() => !q('.carried-bar') && hasItem('顺延两天的支线') && !rowFor('顺延两天的支线').textContent.includes('已顺延'), '全部改到今天未生效');
    click('#toast button');
    await until(() => text('.carried-bar').includes('有 2 项历史顺延') && rowFor('顺延两天的支线').textContent.includes('已顺延 2 天'), '批量改到今天撤销失败');

    click('[data-action="batch-carried-pick"]');
    await until(() => !q('#rescheduleModal').classList.contains('hidden'), '批量改期弹窗未打开');
    input('#rescheduleDateInput', dayAfter, 'change');
    click('#rescheduleSaveBtn');
    await until(() => !q('.carried-bar') && !hasItem('顺延两天的支线') && !hasItem('顺延一天的支线'), '批量自选改期未生效');
    const afterDay = await request(`life/day/${dayAfter}`);
    check(afterDay.day.items.some(i => i.title === '顺延两天的支线') && afterDay.day.items.some(i => i.title === '顺延一天的支线'), '目标日未收到批量改期项');
    click('#toast button');
    await until(() => text('.carried-bar').includes('有 2 项历史顺延'), '批量改期撤销失败');

    click('[data-action="batch-carried-remove"]');
    click('#confirmYesBtn');
    await until(() => !q('.carried-bar') && !hasItem('顺延两天的支线') && !hasItem('顺延一天的支线'), '全部移出未生效');
    const treeAfter = await request('life/tree');
    check(treeAfter.nodes.filter(n => n.title.startsWith('顺延')).every(n => n.status === 'active'), '批量移出误删或改变了任务树节点');
    fits();
  });

  await test('昨日未完成单次日常默认收起、拉取撤销与今日不再提示', async () => {
    const bar = q('.yesterday-bar');
    check(bar && !bar.open && text('.yesterday-summary').includes('昨日有 2 项未完成日常'), '昨日日常提示应默认收起且为 2 项');
    check(!bar.textContent.includes('昨日已做完'), '不应包含昨日已完成的日常');
    fits();

    click('.yesterday-summary');
    check(bar.open, '展开昨日日常失败');
    click('.yesterday-row [data-action="pull-yesterday-one"]');
    await until(() => hasItem('昨日未取快递') && text('.yesterday-summary').includes('昨日有 1 项未完成日常'), '单条移到今天未生效');
    click('#toast button');
    await until(() => !hasItem('昨日未取快递') && text('.yesterday-summary').includes('昨日有 2 项未完成日常'), '单条拉取撤销失败');

    if (!q('.yesterday-bar').open) click('.yesterday-summary');
    click('[data-action="pull-yesterday-all"]');
    await until(() => !q('.yesterday-bar') && hasItem('昨日未取快递') && hasItem('昨日未写周报'), '全部移到今天未生效');
    click('#toast button');
    await until(() => q('.yesterday-bar') && !hasItem('昨日未取快递'), '全部拉取撤销失败');

    click('.yesterday-summary');
    click('[data-action="dismiss-yesterday-daily"]');
    await until(() => !q('.yesterday-bar'), '忽略今日提示未隐藏');
    await openPage();
    check(!q('.yesterday-bar'), '刷新后今日忽略状态丢失');
    const yCheck = await request(`life/day/${yesterday}`);
    check(yCheck.day.items.some(i => i.title === '昨日未取快递' && !i.doneAt), '忽略提示不应删除昨日历史记录');
    fits();
  });

  await test('历史与未来日期隐藏整理条并支持单条移到今天/推迟一天', async () => {
    date(yesterday);
    await until(() => hasItem('昨日未取快递'), '昨日清单未加载');
    check(!q('.carried-bar') && !q('.yesterday-bar'), '历史日期不应显示今日整理条');
    const yRow = rowFor('昨日未取快递');
    yRow.querySelector('.more-item').click();
    const toTodayBtn = yRow.querySelector('[data-action="quick-reschedule"]');
    check(toTodayBtn && toTodayBtn.textContent.trim() === '移到今天', '历史日期快捷按钮应为移到今天');
    toTodayBtn.click();
    await until(() => !hasItem('昨日未取快递'), '历史日常移到今天未生效');
    click('#toast button');
    await until(() => hasItem('昨日未取快递'), '历史移到今天撤销失败');

    await addDaily(future, '未来规划日常', 5);
    date(future);
    await until(() => hasItem('未来规划日常'), '未来清单未加载');
    const fRow = rowFor('未来规划日常');
    fRow.querySelector('.more-item').click();
    const pushBtn = fRow.querySelector('[data-action="quick-reschedule"]');
    check(pushBtn && pushBtn.textContent.trim() === '推迟一天', '未来日期快捷按钮应为推迟一天');
    pushBtn.click();
    await until(() => !hasItem('未来规划日常'), '未来日常推迟一天未生效');
    click('#toast button');
    await until(() => hasItem('未来规划日常'), '未来推迟一天撤销失败');
    fits();
  });

  // 长期目标完整交互验证（独立账号）
  const ongoingAccount = { username: `life_ongoing_${width}`, password: crypto.randomUUID() };
  await request('auth/register', ongoingAccount);
  await request('auth/login', ongoingAccount);

  await test('长期目标默认创建、快捷安排、持续计分、自动折叠与编辑互转', async () => {
    click('#tab-main');
    fits();
    click('#tree-main [data-action="add-root"]');
    await until(() => !q('#nodeModal').classList.contains('hidden'), '主线弹窗未打开');
    check(q('#nodeKind').value === 'ongoing', '新建主线默认应选中长期目标');
    check(q('#nodePointsField').classList.contains('hidden'), '长期目标应隐藏完成积分输入');
    check(q('#nodeKind option[value="task"]').disabled && !q('#nodeKind option[value="goal"]').disabled, '主线根选项状态错误');
    input('#nodeTitle', '持续成长主线');
    click('#nodeSaveBtn');
    await until(() => text('#tree-main').includes('持续成长主线'), '主线长期目标创建失败');

    const rootCard = q('#tree-main .node[data-ongoing="1"]');
    check(rootCard && text('#tree-main .node-kind.ongoing') === '长期目标', '缺少长期目标徽标');
    check(rootCard.textContent.includes('已获得') && rootCard.textContent.includes('0分'), '零分长期目标未显示已获得 0 分');
    check(!rootCard.querySelector('[data-action="complete-node"]') && !rootCard.querySelector('.chip.points'), '长期目标不应显示完成按钮或积分标签');
    check(rootCard.querySelector('[data-action="toggle-insert"]').textContent.trim() === '＋安排事情', '长期目标主按钮应为＋安排事情');

    // 展开＋安排事情，新建子长期目标「身体健康」
    click('#tree-main [data-action="toggle-insert"]');
    check(q('.node-insert .insert-points').value === '10', '长期目标下子事情默认积分应为 10');
    click('.node-insert [data-action="insert-place"][data-ongoing="1"][data-place="inside"]');
    check(q('.node-insert .insert-points').classList.contains('hidden'), '新建子长期目标时应隐藏积分框');
    input('.node-insert .insert-input', '身体健康');
    click('.node-insert button[type="submit"]');
    await until(() => text('#tree-main').includes('身体健康'), '子长期目标创建失败');

    // 在「身体健康」下快捷安排一次性事情（20 分）和通过详细弹窗创建可重复事情（15 分）
    const healthId = [...frame.contentDocument.querySelectorAll('#tree-main .node')].find(n => n.querySelector('.node-title')?.textContent === '身体健康').dataset.nodeId;
    click(`.node[data-node-id="${healthId}"] > .node-row [data-action="toggle-insert"]`);
    input('.node-insert .insert-input', '五公里夜跑');
    input('.node-insert .insert-points', '20');
    click('.node-insert button[type="submit"]');
    await until(() => text('#tree-main').includes('五公里夜跑'), '一次性事情创建失败');

    click('.node-insert [data-action="insert-detail"]');
    await until(() => !q('#nodeModal').classList.contains('hidden'), '详细弹窗未打开');
    check(q('#nodeRepeat').options[1].textContent.includes('可重复执行'), '重复选项文案未更新');
    input('#nodeTitle', '力量训练');
    input('#nodePoints', '15');
    input('#nodeRepeat', 'daily', 'change');
    click('#nodeSaveBtn');
    await until(() => text('#tree-main').includes('力量训练') && text('#tree-main').includes('可重复'), '可重复事情创建失败');

    // 主线含子长期目标时，编辑弹窗禁止降为阶段目标
    click(`.node[data-node-id="${rootCard.dataset.nodeId}"] > .node-row [data-action="edit-node"]`);
    await until(() => !q('#nodeModal').classList.contains('hidden'), '主线编辑弹窗未打开');
    check(q('#nodeKind option[value="goal"]').disabled, '含子长期目标时应禁止改为阶段目标');
    click('#nodeModal [data-action="close-modal"]');

    // 到今日清单完成两件事，验证积分滚入长期目标且已完成一次性子项自动折叠
    click('#tab-day');
    await until(() => hasItem('五公里夜跑') && hasItem('力量训练'), '今日清单未同步新建事情');
    checkTask('五公里夜跑');
    await until(() => rowFor('五公里夜跑')?.classList.contains('done'), '五公里夜跑未完成');
    checkTask('力量训练');
    await until(() => rowFor('力量训练')?.classList.contains('done'), '力量训练未完成');

    click('#tab-main');
    await until(() => q(`.node[data-node-id="${healthId}"] > .node-row .node-earned b`)?.textContent === '35', '长期目标未累计 35 分');
    check(q(`.node[data-node-id="${rootCard.dataset.nodeId}"] > .node-row .node-earned b`)?.textContent === '35', '上层长期目标未累计 35 分');
    const fold = q(`.done-fold[data-done-fold="${healthId}"]`);
    check(fold && !fold.open && fold.querySelector('.done-fold-summary').textContent.includes('已完成 1 项') && fold.querySelector('.done-fold-summary').textContent.includes('+20 分'), '已完成子项未自动折叠');

    // 搜索自动命中折叠项，且「可领取」不包含长期目标
    input('#tree-tools-main input', '五公里夜跑');
    check(text('#tree-main').includes('五公里夜跑') && !q('.done-fold'), '搜索时未直接展开展示匹配项');
    click('#tree-tools-main [data-tree-reset]');
    click('#tree-tools-main [data-tree-filter="ready"]');
    check(!text('#tree-main').includes('持续成长主线') && !text('#tree-main').includes('身体健康'), '长期目标不应出现在可领取筛选中');
    click('#tree-tools-main [data-tree-reset]');
    fits();

    // 不含子长期目标的「身体健康」可转为阶段目标
    click(`.node[data-node-id="${healthId}"] > .node-row [data-action="edit-node"]`);
    await until(() => !q('#nodeModal').classList.contains('hidden'), '身体健康编辑弹窗未打开');
    input('#nodeKind', 'goal', 'change');
    check(!q('#nodePointsField').classList.contains('hidden') && q('#nodePoints').value === '10', '转为阶段目标时应显示默认 10 分');
    click('#nodeSaveBtn');
    await until(() => q(`.node[data-node-id="${healthId}"]`)?.dataset.ongoing === '0', '转为阶段目标未生效');
    check(q(`.node[data-node-id="${healthId}"] > .node-row .node-kind`).textContent.trim() === '阶段目标', '转换后徽标应为阶段目标');
    fits();
  });

  frame.remove();
  return results;
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-life-ui-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  let server, chrome, exited, timer;
  try {
    runMigrations(db);
    const app = express();
    const ref = process.env.LIFE_UI_REF;
    const asset = name => ref
      ? execFileSync('git', ['show', `${ref}:${name}`], { cwd: root, encoding: 'utf8' })
      : fs.readFileSync(path.join(root, name), 'utf8');
    const html = asset('life.html').replace('<head>', '<head><script src="/ui-network.js"></script>');
    app.get('/life.html', (_, res) => res.type('html').send(html));
    app.get('/ui-network.js', (_, res) => res.type('js').send(`(${observeNetwork})();`));
    for (const name of ['life.js', 'life.css']) app.get('/' + name, (_, res) => res.type(name.split('.')[1]).send(asset(name)));
    for (const [, name] of html.matchAll(/(?:src|href)="\.\/([a-z-]+\.(?:css|js))\?/g)) {
      if (!name.startsWith('life.')) app.get('/' + name, (_, res) => res.sendFile(path.join(root, name)));
    }
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    app.post('/ui-results', express.json(), (req, res) => { res.sendStatus(200); finish(req.body); });
    app.get('/ui-tests', (_, res) => res.type('html').send(`<!doctype html><meta charset="utf-8"><body><script>
      (async () => {
        const results = [];
        try {
          for (const width of [360, 1280]) results.push(...await (${runBrowser})(width, ${JSON.stringify(beijingDateKey())}));
        } catch (error) { results.push('FAIL harness — ' + error.stack); }
        await fetch('/ui-results', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(results)});
      })();</script></body>`));
    app.use(createApp({ db, aiProvider: createAIProvider({ WF_AI_PROVIDER: 'mock' }), siteRoot: root }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const bin = process.env.CHROME_BIN || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
    chrome = spawn(bin, ['--headless', '--disable-gpu', '--disable-background-networking', '--no-first-run',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--window-size=1440,1000',
      `--user-data-dir=${path.join(dir, 'profile')}`, `http://127.0.0.1:${server.address().port}/ui-tests`], { stdio: 'ignore' });
    exited = once(chrome, 'exit');
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Chrome 测试超时')), 90000); });
    const results = await Promise.race([done, timeout, exited.then(([code]) => { throw Error(`Chrome 提前退出 ${code}`); })]);
    console.log(results.join('\n'));
    const failures = results.filter(line => line.includes('FAIL'));
    assert.ok(results.length && !failures.length, `${failures.length} failures`);
  } finally {
    clearTimeout(timer);
    if (chrome?.pid && chrome.exitCode === null) { chrome.kill(); await exited; }
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
