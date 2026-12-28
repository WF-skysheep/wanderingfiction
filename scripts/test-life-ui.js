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

function observeNetwork() {
  window.WF_API_BASE = location.origin;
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
    gate.arrived();
    const result = await gate.release;
    if (result === 'drop') throw new TypeError('Network error after commit');
    if (result === 'fail') {
      return Response.json({ error: '测试用读取失败' }, { status: 503 });
    }
    return new Response(body, { status: response.status, headers: response.headers });
  };
}

async function runBrowser(width, today, withComma) {
  const results = [];
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(predicate, label) {
    const deadline = performance.now() + 4500;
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
  const sideRoot = await request('life/nodes', { kind: 'goal', track: 'side', isOngoing: true, title: '初始支线' + 'W'.repeat(116) });
  await request('life/nodes', { kind: 'task', parentId: sideRoot.id, title: '待排支线', points: 8 });

  const frame = document.createElement('iframe');
  frame.width = width;
  frame.height = 850;
  frame.style.border = '0';
  document.body.append(frame);
  const q = selector => frame.contentDocument.querySelector(selector);
  const qa = selector => [...frame.contentDocument.querySelectorAll(selector)];
  const text = selector => q(selector)?.textContent.trim() || '';
  const hasItem = title => qa('.day-item strong').some(node => node.textContent === title);
  const rowFor = title => qa('.day-item').find(row => row.querySelector('strong')?.textContent === title);
  const network = () => frame.contentWindow.testNetwork;
  const fits = () => check(frame.contentDocument.documentElement.scrollWidth <= width, '页面横向溢出');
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
  async function openPage(reload = false, url = '/life.html') {
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    if (reload) frame.contentWindow.location.reload();
    else frame.src = url;
    await loaded;
    await until(() => q('.daily-quick-form') && frame.contentDocument.body.classList.contains('life-ready'),
      '登录后工作台或紧凑页首未就绪');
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
    await new Promise(resolve => frame.contentWindow.requestAnimationFrame(resolve));
    await wait(0);
  }
  function checkTask(title) {
    const item = rowFor(title);
    click(`[data-action="toggle-done"][data-item-id="${item.querySelector('.day-check').dataset.itemId}"]`);
  }
  async function checkProgress(percent) {
    if (!withComma) return; // LIFE_UI_REF 可回测引入逗号前的版本。
    const line = q('.cf-day-line');
    const mark = q('.cf-day-line .cf-comma');
    check(line?.offsetWidth && mark?.offsetHeight && !q('.home-brand-mark').offsetHeight,
      '清单应只在进度线上显示逗号');
    await until(() => {
      const scale = line.getBoundingClientRect();
      const bounds = mark.getBoundingClientRect();
      return Math.abs(bounds.left + bounds.width / 2 - (scale.left + scale.width * percent / 100)) < 2;
    }, '清单进度逗号应位于 ' + percent + '%');
  }

  await test('四标签清爽布局：无专注弹窗、无周视图、留三环进度图', async () => {
    check(qa('#tabBar .tab').length === 4, '主导航应为 4 个标签（今日清单/目标/复盘/生命商店）');
    check(Boolean(q('#tab-review')), '应包含复盘标签');
    check(!q('#focusRoom') && !q('.start-focus'), '不应保留专注弹窗或专注按钮');
    check(!q('#weekStrip') && !q('#daySearch') && !q('#dayTriage'), '不应保留周视图、搜索和厚重整理条');
    check(Boolean(q('#daySummary .day-dial svg')), '应保留三环进度图');
    if (width <= 660) {
      const header = q('.topbar.writing-page-banner');
      // 平移动画的子像素舍入会把 44px 报成 43.999985。先验布局，再验入场后的实际触控范围。
      const targets = qa('#walletBar .wallet-item, #mainLine');
      check(targets.length === 4 && targets.every(item => item.offsetHeight >= 44), '手机页首四个触控区布局高度至少 44px');
      await Promise.all(header.getAnimations().filter(animation => animation.animationName === 'wfCardUp')
        .map(animation => animation.finished));
      const walletItems = qa('#walletBar .wallet-item');
      check(walletItems.length === 3 && walletItems.every(item => item.getBoundingClientRect().height >= 44),
        '手机页首应保留三类余额及至少 44px 的触控范围');
      check(header.getBoundingClientRect().height <= 100,
        '手机登录页首应保持轻量（' + Math.round(header.getBoundingClientRect().height) + 'px）');
      check(q('.brand h1').getClientRects().length && q('#mainLine').getClientRects().length,
        '手机页首应保留清晰模块标题与主线摘要');
      check(q('#mainLine').getBoundingClientRect().height >= 44,
        '手机主线摘要仍需保留至少 44px 触控范围：' + JSON.stringify({
          box: q('#mainLine').getBoundingClientRect().toJSON(),
          card: q('#mainLine > *')?.getBoundingClientRect().toJSON(),
          minHeight: getComputedStyle(q('#mainLine > *')).minHeight,
          classes: frame.contentDocument.body.className,
          width: frame.contentWindow.innerWidth,
        }));
      check(!q('#whoami').getClientRects().length, '手机页首避免重复展示账户身份');
      check(walletItems.map(item => item.dataset.track).join(',') === 'main,side,daily',
        '压缩页首应保留主线、支线、日常积分余额');
      const firstTab = q('#tabBar .tab');
      firstTab.focus({ preventScroll: true });
      const outline = getComputedStyle(firstTab);
      check(frame.contentDocument.activeElement === firstTab && outline.outlineStyle !== 'none'
        && Number.parseFloat(outline.outlineWidth) >= 2,
      '分区导航获得键盘焦点时应保留清晰提示');
    }
    fits();
  });

  if (withComma) await test('书房切换目标和今日清单时保留未提交的输入', async () => {
    const doc = frame.contentDocument;
    const name = '.daily-quick-form .quick-title';
    input(name, '书房切换测试');
    for (const tab of ['goals', 'day']) {
      click('.home-tools .cf-jump');
      click('.cf-index[open] .cf-map:not([hidden]) a[href="life.html#' + tab + '"]');
      await until(() => q('#tab-' + tab)?.getAttribute('aria-selected') === 'true', '书房入口未切换到 ' + tab);
      check(frame.contentDocument === doc && !q('.cf-index').open, '切换分区时意外重载或书房未关闭');
    }
    check(q(name).value === '书房切换测试' && !hasItem('书房切换测试'), '未提交的事项应仍在原输入框内');
    input(name, '');
  });

  await test('切换分区时保持吸顶，迟到的商店响应不能抢回焦点', async () => {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    const key = key => doc.activeElement.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true }));
    const pinned = () => Math.abs(q('#tabBar').getBoundingClientRect().top) <= 1;
    const gate = network().hold('GET /wf/api/life/shop');
    const tabs = qa('#tabBar [role="tab"]');
    win.scrollTo({ top: doc.documentElement.scrollHeight, behavior: 'instant' });
    q('#tab-day').focus({ preventScroll: true });
    key('End');
    await gate.ready;
    check(pinned() && doc.activeElement === q('#tab-shop'), '等待商店数据时应已聚焦吸顶的商店标签');
    key('Home');
    check(pinned() && doc.activeElement === q('#tab-day'), '切回清单应立即恢复清单标签焦点');
    q('#dateInput').focus({ preventScroll: true });
    const top = win.scrollY;
    await release(gate);
    check(doc.activeElement === q('#dateInput') && q('#tab-day').getAttribute('aria-selected') === 'true',
      '商店响应到达后不得将焦点拉回旧标签');
    check(pinned() && Math.abs(win.scrollY - top) <= 1, '接收旧分区数据后滚动位置不变');
    check(tabs.every(tab => tab.isConnected), '切换分区和异步刷新计数应复用原标签');
  });

  await test('小屏首屏可点首项，点输入框展开快加，切日后完整显示原生日期', async () => {
    const title = q('.daily-quick-title');
    const points = q('.daily-quick-points');
    const firstCheck = q('.day-check');
    if (width <= 660) {
      check(firstCheck.getBoundingClientRect().bottom <= 568, '首项在小屏首屏外');
      check(!points.getClientRects().length && title.getBoundingClientRect().height >= 44, '快加未收拢或输入太小');
      const add = q('.daily-quick-form [type="submit"]');
      const before = add.getBoundingClientRect();
      check(before.height >= 44 && before.left >= title.getBoundingClientRect().right, '添加在名称旁常驻且可触控');
      add.click();
      check(frame.contentDocument.activeElement === title && Math.abs(add.getBoundingClientRect().top - before.top) <= 1,
        '空白时点添加直接开始输入，按钮原地保留');
    }
    title.focus();
    check(points.getClientRects().length && q('.daily-quick-repeat').getClientRects().length, '输入时未展开积分与每天');
    const y = firstCheck.getBoundingClientRect().top;
    firstCheck.focus();
    check(Math.abs(y - firstCheck.getBoundingClientRect().top) <= 1, '移开输入焦点时任务行跳动');
    date(first);
    await until(() => hasItem('甲日清单'), '未读取目标日期');
    check(q('#dateInput').getBoundingClientRect().width >= 138 && q('#goTodayBtn').getClientRects().length, '日期挤压或无法回到今天');
    fits();
  });

  function nextMorning() {
    const win = frame.contentWindow;
    const Clock = win.Date;
    const morning = Clock.parse(today + 'T00:00:00+08:00') + 86400000;
    win.Date = class extends Clock {
      constructor(...args) { super(...(args.length ? args : [morning])); }
      static now() { return morning; }
    };
    frame.contentDocument.dispatchEvent(new Event('visibilitychange'));
    return new Clock(morning + 28800000).toISOString().slice(0, 10);
  }
  await test('按北京时间换日，空闲清单自动进入新一天', async () => {
    const tomorrow = nextMorning();
    await until(() => q('#dateInput').value === tomorrow && q('.daily-quick-form'), '未自动换日');
    check(network().requests.filter(key => key === `GET ${dayPath(tomorrow)}`).length === 1, '跨天只应读一次目标清单');
    check(!network().requests.some(key => key.startsWith('POST ')), '跨天不应提交任何事项');
  });

  await test('换日保留在编的原日事项、选区和日期入口', async () => {
    input('.daily-quick-title', '未完成的输入');
    q('.daily-quick-title').focus();
    q('.daily-quick-title').setSelectionRange(1, 3);
    const gate = network().hold(`GET ${dayPath(today)}`);
    nextMorning();
    await release(gate);
    check(q('#dateInput').value === today && text('#dateTitle').includes('昨天'), '不应悄悄改变排期');
    click('#goTodayBtn');
    await until(() => q('.daily-quick-title')?.value === '', '新一天不得带上昨天的文字');
    date(today);
    await until(() => q('.daily-quick-title')?.value === '未完成的输入', '原日期未保留日常输入');
    check(q('.daily-quick-title').selectionStart === 1 && q('.daily-quick-title').selectionEnd === 3, '日常选区未恢复');
    fits();
  });

  await test('跨标签变化合并读取，后台故障保留已载入清单', async () => {
    const field = '.daily-quick-title';
    input(field, '清单同步测试');
    const gate = network().hold(`GET ${dayPath(today)}`);
    const count = () => network().requests.filter(key => key === `GET ${dayPath(today)}`).length;
    const before = count();
    for (let i = 0; i < 3; i++) {
      frame.contentWindow.dispatchEvent(new StorageEvent('storage', { key: 'wf_life_change_v1' }));
    }
    await release(gate, 'fail');
    await until(() => !q('#lifeSyncNote').classList.contains('hidden'), '需要提示可重试');
    check(count() === before + 1 && q(field).value === '清单同步测试' && hasItem('今日清单样本'), '重查需合并且保留原清单');
    click('[data-action="retry-sync"]');
    await until(() => q('#lifeSyncNote').classList.contains('hidden'), '重试成功未清除提示');
    check(count() === before + 2 && q(field).value === '清单同步测试', '重试后保留输入');
  });

  await test('切日读取期间无法勾选旧项或从目标排期', async () => {
    const gate = network().hold(`GET ${dayPath(first)}`);
    date(first);
    await gate.ready;
    q('.day-check')?.click();
    const wrongWrite = network().requests.some(key => key.startsWith(`POST ${dayPath(first)}/items/`));
    check(!wrongWrite, '用甲日 URL 提交了上一天的清单项');
    check(!q('.day-check') && !q('.daily-quick-form') && q('#openPickerBtn').disabled, '读取中仍可操作旧清单');
    click('#tab-goals');
    check(q('#goalNav').scrollWidth <= q('#goalNav').clientWidth, '长目标名不能撑宽目录或覆盖目标详情');
    if (width <= 940) click(`.goal-nav-item[data-id="${sideRoot.id}"]`);
    check(!q('[data-action="schedule-node"]:enabled'), '读取中可从目标排期');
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

  await test('迟到的日常写响应保留当前日清单与输入草稿', async () => {
    date(first);
    await until(() => hasItem('甲日清单'), '甲日未载入');
    const gate = network().hold(`POST ${dayPath(first)}/daily`);
    input('.daily-quick-title', '只写入甲日');
    click('.daily-quick-form button[type="submit"]');
    await gate.ready;
    date(second);
    await until(() => hasItem('乙日清单'), '乙日未载入');
    input('.daily-quick-title', '乙日草稿');
    await release(gate);
    check(hasItem('乙日清单') && !hasItem('只写入甲日'), '旧写响应覆盖乙日清单');
    check(q('.daily-quick-title').value === '乙日草稿', '旧写响应清空乙日草稿');
  });

  await test('清单读取失败可在目标日期重试并遵守边界', async () => {
    const gate = network().hold(`GET ${dayPath(second)}`);
    date(second);
    await release(gate, 'fail');
    const retry = [...q('#dayGroups').querySelectorAll('button')].find(b => b.textContent.includes('重试'));
    check(q('#dateInput').value === second && retry && q('#openPickerBtn').disabled, '失败后缺少原日重试');
    retry.click();
    await until(() => hasItem('乙日清单') && !q('#openPickerBtn').disabled, '重试未恢复清单');
    const field = q('#dateInput');
    for (const [edge, step, invalid] of [[field.min, '-1', '1999-12-31'], [field.max, '1', '2101-01-01']]) {
      date(edge);
      await until(() => q('.daily-quick-form') && network().requests.includes(`GET ${dayPath(edge)}`), '有效边界不能读取');
      check(q(`[data-action="shift-date"][data-days="${step}"]`).disabled, '日期边界未禁用');
      date(invalid);
      check(field.value === edge && !network().requests.includes(`GET ${dayPath(invalid)}`), '发出越界请求');
    }
    click('#goTodayBtn');
    await until(() => hasItem('今日清单样本'), '回到今天失败');
  });

  const reward = await request('life/rewards', { track: 'daily', title: '休息一会', cost: 6, stock: 1 });
  const shelfBalance = '.shelf[data-track="daily"] .shelf-head b';
  const walletBalance = '.wallet-item[data-track="daily"] [data-count-to]';

  await test('完成折叠收纳、5 秒撤销与商店余额/流水/重试一致', async () => {
    click('#tab-shop');
    const redeem = `[data-action="redeem"][data-id="${reward.id}"]`;
    await until(() => q(redeem)?.disabled, '首次进店未显示余额不足');
    click('#tab-day');
    checkTask('今日清单样本');
    await until(() => q(walletBalance)?.dataset.countTo === '10' && text('#dayCredits').includes('今日清单样本'), '完成后钱包或入账未更新');
    const doneFold = q('.day-done-fold');
    check(doneFold && !doneFold.open && doneFold.querySelector('.done-fold-summary').textContent.includes('已完成 1 项'), '已完成项未自动折叠');
    check(text('#toast').includes('+10'), '缺少积分回执');
    click('#toast button');
    await until(() => q(walletBalance)?.dataset.countTo === '0' && hasItem('今日清单样本') && !q('.day-done-fold'), '撤销完成未回退');

    checkTask('今日清单样本');
    await until(() => q(walletBalance)?.dataset.countTo === '10', '再次完成未入账');
    click('#tab-shop');
    await until(() => text(shelfBalance) === '10', '进店未同步最新余额');
    check(!network().requests.includes('GET /wf/api/life/shop/history'), '浏览货架时不必读取两份流水');
    click('#shop-ledger');
    await until(() => text('#shopLedger').includes('今日清单样本'), '未显示新入账');
    click('#shop-rewards');
    click(redeem);
    click('#confirmYesBtn');
    await until(() => text(shelfBalance) === '4' && q(redeem)?.disabled && text(redeem) === '已兑完', '兑换未更新货架');
    check(frame.contentDocument.activeElement === q(redeem).closest('.reward'), '售罄后焦点留在原奖励');
    click('#shop-redemptions');
    await until(() => text('#shopRedemptions').includes('休息一会'), '新兑换未显示');
    fits();
  });

  await test('记录慢响应、失败重试、只看待兑现与撤销均不影响钱包', async () => {
    click('#tab-shop');
    const path = 'GET /wf/api/life/shop/history';
    const late = network().hold(path);
    click('#shop-ledger');
    await late.ready;
    const failed = network().hold(path);
    click('#shop-redemptions');
    await release(failed, 'fail');
    await until(() => text('#shopHistoryMore') === '重试', '读取失败应允许重试');
    click('#shopHistoryMore');
    const action = '#shopRedemptions [data-action="fulfill"]';
    await until(() => text(action) === '标记兑现', '待兑现操作缺失');
    await release(late);
    check(!text('#shopLedger') && text(action) === '标记兑现', '迟到的积分明细覆盖兑换记录');
    click('#shopPending');
    await until(() => text(action) === '标记兑现', '待兑现筛选未返回');
    const id = q(action).dataset.id;
    const mark = 'POST /wf/api/life/redemptions/' + id + '/fulfill';
    const delayed = network().hold(mark);
    click(action);
    click(action);
    await release(delayed);
    await until(() => text('#shopHistoryStatus') === '暂无待兑现奖励', '已兑现的记录应移出筛选');
    check(network().requests.filter(key => key === mark).length === 1, '重复提交兑现');
    click('#shopPending');
    await until(() => text(action) === '撤销兑现', '已兑现未同步');
    click(action);
    await until(() => text(action) === '标记兑现', '无法撤销兑现');
    const shop = await request('life/shop');
    check(shop.wallet.daily === 4 && shop.redemptions.find(item => item.id === id)?.fulfilledAt === null, '兑现与撤销影响了积分或未保存');
    fits();
  });

  await test('商店读取失败重试与幂等兑换防重复扣分', async () => {
    const gate = network().hold('GET /wf/api/life/shop');
    click('#tab-shop');
    await release(gate, 'fail');
    const retry = [...q('#shopShelves').querySelectorAll('button')].find(b => b.textContent.includes('重试'));
    check(retry && !q('.shelf'), '商店失败缺少重试入口');
    retry.click();
    await until(() => q('.shelf[data-track="daily"]'), '商店重试失败');

    const retryReward = await request('life/rewards', { track: 'daily', title: '散步重试', cost: 1, stock: 3 });
    const before = await request('life/shop');
    click('#tab-day');
    click('.wallet-item[data-track="daily"]');
    const button = `[data-action="redeem"][data-id="${retryReward.id}"]`;
    await until(() => q(button) && !q('.shelf[data-track="main"]'), '钱包未定位日常货架');
    const redeemGate = network().hold('POST /wf/api/life/rewards/' + retryReward.id + '/redeem');
    click(button);
    click('#confirmYesBtn');
    await release(redeemGate, 'fail');
    await until(() => !q(button).disabled && q('#toast.err'), '未提示网络错误');
    click(button);
    click('#confirmYesBtn');
    await until(() => text('#toast').includes('未重复扣分'), '重试未复用幂等键');
    const after = await request('life/shop');
    check(after.wallet.daily === before.wallet.daily - 1 && after.redemptions.length === before.redemptions.length + 1, '重复扣分');
  });

  await test('旧确认不扣新分值，编辑保留输入且不重置其他页面消耗的库存', async () => {
    const sample = await request('life/rewards', { track: 'daily', title: 'W'.repeat(120), cost: 1, stock: 2 });
    const route = 'life/rewards/' + sample.id;
    const action = kind => `[data-action="${kind}"][data-id="${sample.id}"]`;
    const before = await request('life/shop');
    click('#tab-shop');
    await until(() => q(action('redeem')), '奖励未加载');
    click(action('redeem'));
    const confirm = q('#confirmModal .modal');
    check(confirm.scrollWidth <= confirm.clientWidth, '无空格名称不挤出确认框');
    check(text('#confirmText').includes('1 日常积分'), '确认前应显示原分值');
    await request(route, { cost: 2 });
    click('#confirmYesBtn');
    await until(() => text('#toast').includes('未扣分') &&
      q(action('redeem')).closest('.reward').querySelector('.reward-cost').textContent.includes('2'), '旧版确认应刷新货架');
    const refreshed = await request('life/shop');
    check(refreshed.wallet.daily === before.wallet.daily && refreshed.redemptions.length === before.redemptions.length,
      '旧版本不得产生扣分记录');
    click(action('edit-reward'));
    input('#rewardTitle', '听一张手选唱片');
    await request(route + '/redeem', {});
    click('#rewardSaveBtn');
    await until(() => !q('#rewardConflict').hidden && !q('#rewardSaveBtn').disabled, '应提示库存更新');
    check(q('#rewardTitle').value === '听一张手选唱片' && q('#rewardStock').value === '1', '保留名称和实际库存');
    fits();
    click('#rewardSaveBtn');
    await until(() => text('#shopShelves').includes('听一张手选唱片'), '复核并保存');
    const saved = (await request('life/shop')).rewards.find(row => row.id === sample.id);
    check(saved.stock === 1 && saved.title === '听一张手选唱片', '旧表单重置了库存');
  });

  await test('货架标题可新增，过滤时显示新奖励，编辑中取消和确认删除', async () => {
    const add = '.shelf[data-track="daily"] [data-action="new-reward"]';
    click('#tab-shop');
    await until(() => q(add), '进入生命商店');
    check(q(add).closest('.shelf-head') && q(add).offsetHeight >= 44, '新增应在货架标题旁且便于触控');
    check(!q('[data-action="delete-reward"]'), '兑换旁不应提供直接删除');
    q('#shopReady').click();
    click(add);
    check(q('#rewardTrack').value === 'daily', '默认所属轨道');
    input('#rewardTitle', '暂存的旅行计划');
    input('#rewardCost', '1000000');
    input('#rewardDescription', '说明'.repeat(48));
    click('#rewardSaveBtn');
    const card = () => qa('.reward').find(item => item.textContent.includes('暂存的旅行计划'));
    await until(() => card() && !q('#shopReady').checked, '新奖励不应被只看可兑换隐藏');
    check(frame.contentDocument.activeElement === card() && card().querySelector('details:not([open])'), '聚焦新奖励，长说明默认收起');
    const edit = '.reward[data-reward="' + card().dataset.reward + '"] [data-action="edit-reward"]';
    check(q(edit).offsetHeight >= 44 && card().querySelector('[data-action="redeem"]').disabled, '可编辑，不可兑换');
    fits();
    click(edit);
    click('#rewardDeleteBtn');
    click('#confirmModal [data-action="confirm-no"]');
    check(q('#rewardTitle').value === '暂存的旅行计划' && q('#rewardDeleteBtn').getClientRects().length, '取消保留编辑窗口');
    click('#rewardDeleteBtn');
    click('#confirmYesBtn');
    await until(() => !card() && frame.contentDocument.activeElement === q(add), '删除完成，焦点回到原轨道的新增按钮');
    const shop = await request('life/shop');
    check(!shop.rewards.some(item => item.title === '暂存的旅行计划'), '删除后回读');
  });

  await test('刷新恢复日期、目标详情和筛选，新入口仍打开今天且不增加浏览记录', async () => {
    const originalLength = frame.contentWindow.history.length;
    const otherDate = '2003-05-18';
    date(otherDate);
    await until(() => q('.daily-quick-title'), '未切换日期');
    input('.daily-quick-title', '其他日期的临时文字');
    await openPage(true);
    check(q('#dateInput').value === otherDate && q('.daily-quick-title').value === '其他日期的临时文字', '刷新后排期或输入被重置');
    check(network().requests.filter(key => key.startsWith('GET /wf/api/life/day/')).length === 1, '恢复时不得先请求今天');
    input('.daily-quick-title', '');
    click('#tab-goals');
    click(`.goal-nav-item[data-id="${sideRoot.id}"]`);
    input('.goal-quick-title', '保留在目标详情');
    await openPage(true);
    check(q('#tab-goals').classList.contains('active') && q('.goal-quick-title').getClientRects().length &&
      q('.goal-quick-title').value === '保留在目标详情', '未恢复目标和草稿');
    check(!JSON.stringify(frame.contentWindow.history.state).includes('保留在目标详情'), '标题不应保存在历史中');
    input('.goal-quick-title', '');
    click('#tab-review');
    await until(() => q('[data-action="review-range"]'), '未载入复盘');
    const filters = ['[data-range="7d"]', '[data-filter="side"]', '[data-mode="monthly"]'];
    for (const filter of filters) click(`#reviewRoot ${filter}`);
    await openPage(true);
    check(q('#tab-review').classList.contains('active') && filters.every(filter =>
      q(`#reviewRoot ${filter}`)?.getAttribute('aria-pressed') === 'true'), '复盘选项丢失');
    click('#tab-shop');
    input('#shopTrack', 'daily', 'change');
    q('#shopReady').click();
    await openPage(true);
    check(q('#tab-shop').classList.contains('active') && q('#shopTrack').value === 'daily' && q('#shopReady').checked, '奖励筛选丢失');
    check(frame.contentWindow.history.length === originalLength && !network().requests.some(key => key.startsWith('POST ')), '不应新增历史或发送操作');
    await openPage();
    check(q('#dateInput').value === today && q('#tab-day').classList.contains('active'), '新入口应回到今天');
    fits();
  });

  await test('分区直链、键盘和站内切换只更新片段，不泄露清单输入', async () => {
    await openPage(false, '/life.html?source=check#shop');
    const win = frame.contentWindow;
    const len = win.history.length;
    const selected = key => q('#tab-' + key).getAttribute('aria-selected') === 'true';
    check(selected('shop'), '商店链接不应回到日常');
    win.history.replaceState({ ...win.history.state, retained: true }, '');
    click('#tab-day');
    input('.daily-quick-title', '分区链接保留本地输入');
    q('#tab-day').focus({ preventScroll: true });
    q('#tab-day').dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    check(selected('goals') && win.location.hash === '#goals', '键盘切换应同步目标链接');
    click('#tab-review');
    check(win.location.hash === '#review' && win.location.search === '?source=check' &&
      win.history.length === len && win.history.state.retained, '切换分区保留查询和原历史信息');
    check(!JSON.stringify(win.history.state).includes('分区链接保留'), '不把清单输入写入历史');
    win.location.hash = '#day';
    await until(() => selected('day'), '同页更换片段切换分区');
    check(q('.daily-quick-title').value === '分区链接保留本地输入', '换分区不能丢快加草稿');
    input('.daily-quick-title', '');
    fits();
  });

  await test('同一标签页刷新保留日期和目标的快加输入，不带入其他日期或自动提交', async () => {
    const day = '.daily-quick-title';
    const otherDay = '2002-06-12';
    const goal = '.goal-quick-title';
    const showGoal = () => {
      click('#tab-goals');
      click(`.goal-nav-item[data-id="${sideRoot.id}"]`);
    };
    input(day, '今天的输入');
    input('.daily-quick-points', '0');
    q('.daily-quick-repeat').click();
    date(otherDay);
    await until(() => q('#dateInput').value === otherDay && q(day), '没有切日');
    check(!q(day).value && !q('.daily-quick-repeat').checked && q('.daily-quick-points').value === '10', '跨日带入了旧草稿设置');
    input(day, '另一天的输入');
    showGoal();
    input(goal, '目标中未提交的事情');
    input('.goal-quick-points', '7');
    q('.goal-quick-repeat').click();
    await openPage();
    check(q(day).value === '今天的输入' && q('.daily-quick-repeat').checked && q('.daily-quick-points').value === '0', '今日快加未还原');
    input(day, '');
    date(otherDay);
    await until(() => q(day)?.value === '另一天的输入', '其他日期的快加未还原');
    input(day, '');
    showGoal();
    check(q(goal).value === '目标中未提交的事情' && q('.goal-quick-repeat').checked && q('.goal-quick-points').value === '7', '目标快加未还原');
    check(!network().requests.some(key => key.startsWith('POST ')), '还原草稿不能触发提交');
    input(goal, '');
    await openPage();
    check(!q(day).value, '已清空的标题被还原');
    input(day, '仅限原账号');
    fits();
  });

  // 全新账号测试左右分栏「目标工作台」、规划与执行分离、从目标挑选、单条改期及长期目标折叠
  const fresh = { username: `life_ws_${width}`, password: crypto.randomUUID() };
  await request('auth/register', fresh);
  await request('auth/login', fresh);

  await test('左右分栏目标工作台：默认长期目标、一行快加不塞今日、一键排入与挑任务', async () => {
    check(!q('.daily-quick-title').value, '其他账号不应看到上一个人的草稿');
    click('#tab-goals');
    fits();
    // 设定人生主线（默认长期目标，无完成积分输入）
    click('.goal-nav-add[data-track="main"]');
    await until(() => !q('#nodeModal').classList.contains('hidden'), '主线弹窗未打开');
    check(q('#nodeKind').value === 'ongoing' && q('#nodePointsField').classList.contains('hidden'), '主线默认应为长期目标且隐藏积分框');
    input('#nodeTitle', '终身成长');
    click('#nodeSaveBtn');
    await until(() => text('#goalDetail h2') === '终身成长', '主线未选中展示');
    check(text('#goalDetail .goal-pill.ongoing').includes('长期目标') && text('#goalDetail .goal-earned-big').includes('0'), '长期目标头部展示有误');
    check(!q('#goalDetail [data-action="complete-node"]'), '长期目标不应有完成按钮');
    check(text('.goal-quiet').includes('近 30 天') && !q('.goal-spark14'), '近期无记录时不给出虚假首次进度');
    if (width <= 660) {
      check(!q('.goal-quick-form button[type="submit"]').getClientRects().length, '空白快加行应为任务留出空间');
      q('.goal-quick-title').focus();
      check(q('.goal-quick-form button[type="submit"]').offsetHeight >= 44, '点入后可以直接添加');
    }
    fits();

    // 行内新建子长期目标「身体健康」并进入
    click('[data-action="open-subgoal-composer"]');
    input('.subgoal-title-input', '身体健康');
    input('.subgoal-kind-select', 'ongoing', 'change');
    check(q('.subgoal-points-input').classList.contains('hidden'), '子长期目标应隐藏积分框');
    click('.subgoal-inline-form button[type="submit"]');
    await until(() => text('#goalDetail').includes('身体健康'), '子长期目标未创建');
    click('.subgoal-row');
    await until(() => text('#goalDetail h2') === '身体健康' && text('.goal-breadcrumbs').includes('终身成长'), '未进入子目标工作台');

    // 在右侧一行快加创建两件事：验证不会自动塞入今日清单
    input('.goal-quick-title', '五公里夜跑');
    input('.goal-quick-points', '20');
    click('.goal-quick-form button[type="submit"]');
    await until(() => text('.goal-task-list').includes('五公里夜跑'), '事情未保存到目标');
    input('.goal-quick-title', '力量训练');
    input('.goal-quick-points', '15');
    q('.goal-quick-repeat').checked = true;
    q('.goal-quick-repeat').dispatchEvent(new Event('change', { bubbles: true }));
    click('.goal-quick-form button[type="submit"]');
    await until(() => text('.goal-task-list').includes('力量训练'), '可重复事情未保存');

    // 连续移动时保留焦点与操作栏。等待请求期间重复点击不会挪错第二项。
    const taskRows = () => qa('#goalDetail .goal-task-row');
    const second = taskRows()[1];
    second.querySelector('.more-item').click();
    const up = second.querySelector('[data-direction="up"]');
    const moveRoute = `POST /wf/api/life/nodes/${second.dataset.nodeId}/move`;
    const pauseMove = network().hold(moveRoute);
    up.click();
    up.click();
    await pauseMove.ready;
    check(network().requests.filter(key => key === moveRoute).length === 1, '同一次排序请求只能提交一次');
    pauseMove.resume();
    await until(() => taskRows()[0].dataset.nodeId === second.dataset.nodeId, '一次上移到第一行');
    const down = taskRows()[0].querySelector('[data-direction="down"]');
    check(frame.contentDocument.activeElement === down && taskRows()[0].querySelector('[data-direction="up"]').disabled &&
      taskRows()[0].querySelector('.more-item').getAttribute('aria-expanded') === 'true', '到顶后焦点应落在下移，保留操作栏');
    down.click();
    await until(() => taskRows()[1].dataset.nodeId === second.dataset.nodeId, '可以接着下移');
    const movedRow = taskRows()[1];
    movedRow.querySelector('[data-direction="up"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    check(frame.contentDocument.activeElement === movedRow.querySelector('.more-item') &&
      movedRow.querySelector('.item-actions').classList.contains('hidden'), '按 Esc 返回当前行更多操作');
    fits();

    // 切回今日清单：两件事都不在今日清单里（规划与执行分离！）
    click('#tab-day');
    check(!hasItem('五公里夜跑') && !hasItem('力量训练'), '目标里新建的事情不应自动塞入今日清单');

    // 用「从目标挑选」拉入「五公里夜跑」
    click('#openPickerBtn');
    await until(() => !q('#pickerModal').classList.contains('hidden') && text('#pickerList').includes('五公里夜跑'), '挑选弹窗未列出目标事情');
    check(!q('[data-action="picker-new"]'), '挑选弹窗不应再套娃新建事情');
    check(q('#main').inert && frame.contentDocument.activeElement === q('#pickerSearch'), '打开挑选后应限制焦点');
    input('#pickerSearch', '火星计划');
    check(text('#pickerList').includes('没有匹配') && !q('#pickerClear').hidden, '不把搜索为空误报为没有任务');
    click('#pickerClear');
    check(!q('#pickerSearch').value && q('#pickerClear').hidden, '一键清空筛选');
    input('#pickerSearch', '终身成长');
    check(qa('.picker-row').length === 2 && text('#pickerModalContext').includes('2 可加入'), '按上级目标筛选');
    const runPickerRow = qa('.picker-row').find(r => r.textContent.includes('五公里夜跑'));
    const join = runPickerRow.querySelector('[data-action="picker-add"]');
    const route = `POST /wf/api/life/day/${today}/items`;
    const gate = network().hold(route);
    const prior = network().requests.filter(key => key === route).length;
    join.focus();
    join.click();
    join.click();
    await gate.ready;
    check(network().requests.filter(key => key === route).length === prior + 1 && join.getAttribute('aria-disabled') === 'true', '快速连点只排一次');
    gate.resume();
    await until(() => text('#pickerList').includes('已加入') && text('#pickerModalContext').includes('1 可加入'), '加入清单失败');
    check(frame.contentDocument.activeElement?.closest('.picker-row')?.textContent.includes('力量训练'), '加入后焦点移至下个可安排项');
    click('#pickerModal [data-action="close-modal"]');
    check(!q('#main').inert && frame.contentDocument.activeElement === q('#openPickerBtn'), '关闭挑选恢复入口焦点');
    await until(() => hasItem('五公里夜跑'), '今日清单未显示挑入的事情');

    // 回目标工作台用行内一键「排入今日」拉入「力量训练」
    click('#tab-goals');
    if (width <= 940 && q('#goalsShell').dataset.mobilePane === 'nav') {
      qa('.goal-nav-item').find(b => b.textContent.includes('身体健康')).click();
    }
    const liftRow = qa('.goal-task-row').find(r => r.textContent.includes('力量训练'));
    const statusRect = q('.goal-task-row .chip.done').getBoundingClientRect();
    const scheduleRect = liftRow.querySelector('[data-action="schedule-node"]').getBoundingClientRect();
    check(Math.abs(statusRect.left - scheduleRect.left) < 1 && Math.abs(statusRect.right - scheduleRect.right) < 1,
      '已在清单和排入今日共享固定操作列');
    const scheduleTask = liftRow.querySelector('[data-action="schedule-node"]');
    scheduleTask.focus();
    scheduleTask.click();
    await until(() => qa('.goal-task-row').find(r => r.textContent.includes('力量训练'))?.textContent.includes('已在清单'), '目标行内排入今日失败');
    check(frame.contentDocument.activeElement.closest('.goal-task-row')?.dataset.nodeId === liftRow.dataset.nodeId,
      '排期操作变成状态后焦点仍在本行');

    // 在今日清单完成两件事，验证积分滚入长期目标且已完成项折叠
    click('#tab-day');
    await until(() => hasItem('力量训练'), '力量训练未出现在今日清单');
    await checkProgress(0);
    checkTask('五公里夜跑');
    await until(() => text('#dayCredits').includes('五公里夜跑'), '五公里夜跑未入账');
    await checkProgress(50);
    checkTask('力量训练');
    await until(() => text('#dayCredits').includes('力量训练'), '力量训练未入账');
    await checkProgress(100);
    check(q('.day-all-done') && text('.day-done-fold summary').includes('已完成 2 项'), '今日全部完成提示或折叠异常');

    click('#tab-goals');
    await until(() => text('#goalDetail .goal-earned-big b') === '35', '长期目标未累计 35 分');
    if (withComma) await until(() => q('.home-brand-mark.cf-comma')?.offsetHeight, '切换到目标后逗号回到页首');
    check(Boolean(q('.goal-momentum-card')) && qa('.goal-spark-bar').length === 14, '长期目标缺少近 14 天节奏条');
    check(text('.goal-momentum-card').includes('+35 分'), '长期目标近期节奏未显示近 7 天 +35 分');
    const goalFold = q('[data-goal-done-fold]');
    check(goalFold && !goalFold.open && goalFold.textContent.includes('已完成 1 项') && goalFold.textContent.includes('+20 分'), '长期目标下已完成事情未折叠');
    if (width <= 940) {
      click('[data-action="mobile-goal-nav"]');
      check(q('#goalsShell').dataset.mobilePane === 'nav', '窄屏返回目标目录失败');
      qa('.goal-nav-item').find(b => b.textContent.includes('身体健康')).click();
    }

    // 目标详情「•••」->「套上层目标」：给「身体健康」套一层上层长期目标「生命活力」
    click('[data-action="toggle-goal-more"]');
    click('.goal-more-bar [data-action="wrap-node"]');
    await until(() => !q('#nodeModal').classList.contains('hidden') && text('#nodeModalTitle') === '套上层目标', '目标套上层弹窗未打开');
    check(q('#nodeKind').value === 'ongoing' && q('#nodeKindField').classList.contains('hidden'), '长期目标的上层应锁定为长期目标');
    input('#nodeTitle', '生命活力');
    click('#nodeSaveBtn');
    await until(() => text('#goalDetail h2') === '生命活力' && text('.subgoal-list').includes('身体健康'), '目标套上层未生效');
    check(text('#goalDetail .goal-earned-big b') === '35', '套上层后累计积分未继承');

    // 具体事情「•••」->「套上层目标」：在「身体健康」里给「力量训练」套一层阶段目标「力量进阶」
    qa('.subgoal-row').find(b => b.textContent.includes('身体健康')).click();
    await until(() => text('#goalDetail h2') === '身体健康', '切回身体健康失败');
    const liftTaskRow = qa('.goal-task-row').find(r => r.textContent.includes('力量训练'));
    liftTaskRow.querySelector('[data-action="more-goal-task"]').click();
    liftTaskRow.querySelector('[data-action="wrap-node"]').click();
    await until(() => !q('#nodeModal').classList.contains('hidden') && text('#nodeModalTitle') === '套上层目标', '事情套上层弹窗未打开');
    check(!q('#nodeKindField').classList.contains('hidden') && !q('#nodeKind option[value="goal"]').disabled, '长期目标下的事情应可选套长期或阶段目标');
    input('#nodeKind', 'goal', 'change');
    input('#nodeTitle', '力量进阶');
    input('#nodePoints', '30');
    click('#nodeSaveBtn');
    await until(() => text('#goalDetail h2') === '力量进阶' && text('.goal-task-list').includes('力量训练'), '事情套上层目标未生效');
    check(Boolean(q('.goal-progress-card .goal-meter')), '阶段目标缺少线性进度条');
    check(text('#goalDetail [disabled]').includes('需添加一次性子项'), '每日重复事情不能让阶段目标显示可完成');
    input('.goal-quick-title', '阶段一次性事项');
    input('.goal-quick-points', '0');
    click('.goal-quick-form button[type="submit"]');
    await until(() => text('.goal-task-list').includes('阶段一次性事项'), '阶段一次性事情未创建');
    const stageTask = qa('.goal-task-row').find(row => row.textContent.includes('阶段一次性事项'));
    stageTask.querySelector('[data-action="complete-node"]').click();
    await until(() => text('.goal-progress-label').includes('可领取 30 分'), '完成一次性子项后阶段目标未开放领取');
    // 领取阶段目标「力量进阶」形成一条真实的人生里程碑
    click('#goalDetail [data-action="complete-node"]');
    await until(() => text('#goalDetail .goal-pill.done') === '已完成' && text('.goal-progress-pct') === '100%', '阶段目标完成进度条未到 100%');
    fits();
  });

  await test('阶段目标只有每日重复事情时不显示领取积分', async () => {
    const stage = await request('life/nodes', {
      kind: 'goal', track: 'side', title: '重复事项阶段', points: 30,
    });
    await request('life/nodes', {
      kind: 'task', parentId: stage.id, title: '每日拉伸', points: 2, repeat: 'daily', isRoutine: false,
    });
    await openPage(true);
    click('#tab-goals');
    const nav = `.goal-nav-item[data-id="${stage.id}"]`;
    await until(() => q(nav), '重复事项阶段未进入目标目录');
    click(nav);
    await until(() => text('#goalDetail h2') === '重复事项阶段', '阶段目标详情未打开');
    check(text('.goal-progress-label').includes('每日重复事项不计入阶段目标完成'), '阶段目标进度提示不明确');
    check(!q('#goalDetail [data-action="complete-node"]'), '每日重复事项不能使阶段目标出现领取按钮');
    check(text('#goalDetail [disabled]').includes('添加一次性子项'), '阶段目标操作提示缺少一次性子项指引');
    fits();
  });

  await test('复盘驾驶舱：热力图点查跳转、周月趋势、目标分布与里程碑及失败重试', async () => {
    const failGate = network().hold('GET /wf/api/life/review');
    click('#tab-review');
    await release(failGate, 'fail');
    const retryBtn = q('[data-action="retry-review"]');
    check(Boolean(retryBtn), '复盘读取失败缺少重试按钮');
    retryBtn.click();
    await until(() => Boolean(q('.review-kpis')) && Boolean(q('.review-heatmap-card')), '复盘数据重试未恢复');
    check(text('.review-kpis').includes('+65'), '复盘累计获分应包含 35 + 30 = 65 分');
    check(qa('.trend-col').length === 12, '周趋势应展示 12 周柱状图');
    const currentVisible = period => {
      const chart = q('.trend-chart');
      const col = q('.trend-col.current').getBoundingClientRect();
      const bounds = chart.getBoundingClientRect();
      check(col.left >= bounds.left && col.right <= bounds.right + 1, period + '柱子应在图内可见');
      check(chart.getAttribute('aria-label').includes(period + ' '), period + '数据应可朗读');
    };
    currentVisible('本周');
    const chart = q('.trend-chart');
    if (chart.scrollWidth > chart.clientWidth) {
      chart.focus();
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      check(chart.scrollLeft === 0, '趋势图 Home 应回看最早一期');
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      currentVisible('本周');
      chart.scrollLeft = 0;
    }
    fits();

    // 切换周期、轨道与按月趋势
    click('[data-action="review-range"][data-range="7d"]');
    click('[data-action="review-track"][data-filter="main"]');
    click('[data-action="review-trend-mode"][data-mode="monthly"]');
    check(qa('.trend-col').length === 12 && text('.review-trend-card').includes('近 12 个自然月'), '切换按月趋势失败');
    currentVisible('本月');
    click('[data-action="review-track"][data-filter="all"]');
    fits();

    // 点击今日热力图格子展开当日摘要并回看完成项
    const todayCell = q(`.heatmap-cell[data-date="${today}"]`);
    check(Boolean(todayCell) && Number(todayCell.dataset.level) >= 1, '今日热力图格子未点亮');
    // 入场平移可能把 24px 报为 23.99994px，等当前分区的动画结束再按原尺寸验收。
    await Promise.allSettled(q('#panel-review').getAnimations().filter(animation =>
      animation.animationName === 'wfCardUp').map(animation => animation.finished));
    const box = todayCell.getBoundingClientRect();
    check(Math.min(box.width, box.height) >= (width <= 720 ? 28 : 24), `热力图日期点击区域过小 ${box.width}×${box.height}`);
    const color = node => frame.contentWindow.getComputedStyle(node).backgroundColor;
    check(color(todayCell) !== color(q('.heatmap-cell[data-level="0"]')), '完成与空白日期色阶相同');
    check(color(todayCell) === color(q(`.heatmap-legend [data-level="${todayCell.dataset.level}"]`)), '热力图色阶与图例不一致');
    const cursor = () => q('.heatmap-cell[tabindex="0"]');
    const move = key => frame.contentDocument.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    check(qa('.heatmap-cell[tabindex="0"]').length === 1 && cursor() === todayCell, '应只保留今天作为初始键盘入口');
    todayCell.focus();
    move('Home');
    check(cursor() === q('.heatmap-cell'), 'Home 未移动到第一天');
    move('End');
    move('ArrowLeft');
    const lastWeek = cursor();
    check(lastWeek === qa('.heatmap-cell').at(-8) && frame.contentDocument.activeElement === lastWeek, '左键未移动到上周同日');
    const stale = network().hold(`GET ${dayPath(lastWeek.dataset.date)}`);
    lastWeek.click();
    await stale.ready;
    move('ArrowRight');
    check(cursor() === todayCell && !q('.heatmap-day-preview').textContent.includes(today), '移动光标不应改变选中日期');
    const scrollLeft = q('.heatmap-scroll').scrollLeft;
    todayCell.click();
    await until(() => Boolean(q('.heatmap-day-preview')) && text('.heatmap-day-preview').includes('五公里夜跑'), '点击热力图未展示当日摘要明细');
    await release(stale);
    check(text('.heatmap-day-preview').includes('五公里夜跑') && todayCell.matches('.selected[aria-pressed="true"]'), '迟到结果覆盖了当日明细');
    check(frame.contentDocument.activeElement === todayCell && q('.heatmap-scroll').scrollLeft === scrollLeft, '展开摘要丢失日期焦点或滚动位置');
    click('[data-action="review-close-day"]');
    check(!q('.heatmap-day-preview') && frame.contentDocument.activeElement === todayCell, '收起后焦点未回到原日期');
    todayCell.click();
    await until(() => text('.heatmap-day-preview').includes('五公里夜跑'), '收起后不能再次查看摘要');
    fits();

    // 点击目标精力分布行直达目标详情
    check(text('.review-goals-card').includes('生命活力'), '目标精力分布应展开到主线一级子目标');
    const distBtn = qa('.dist-row.clickable').find(b => b.textContent.includes('生命活力'));
    check(Boolean(distBtn), '目标分布行不可点击');
    distBtn.click();
    await until(() => !q('#panel-goals').classList.contains('hidden') && text('#goalDetail h2') === '生命活力', '从目标分布跳转目标详情失败');
    check(frame.contentDocument.activeElement === q('#goalDetail') && Math.abs(q('#tabBar').getBoundingClientRect().top) <= 1,
      '从复盘深处进入详情应从题头开始并聚焦详情');

    // 回复盘点击里程碑时间线直达已完成阶段目标
    click('#tab-review');
    await until(() => text('.review-milestones-card').includes('力量进阶'), '人生里程碑未展示已完成阶段目标');
    q('.milestone-item').click();
    await until(() => !q('#panel-goals').classList.contains('hidden') && text('#goalDetail h2') === '力量进阶', '从里程碑跳转阶段目标失败');

    // 从复盘热力图「查看该日清单」切回今日清单
    click('#tab-review');
    await until(() => Boolean(q('[data-action="review-open-day"]')), '当日摘要跳转按钮丢失');
    click('[data-action="review-open-day"]');
    await until(() => !q('#panel-day').classList.contains('hidden') && q('#dateInput').value === today, '从热力图跳转该日清单失败');
    fits();
  });

  await test('单条改期（推到明天 / 弹层选日期）与 5 秒撤销', async () => {
    const longTitle = 'W'.repeat(120);
    await addDaily(today, longTitle, 5);
    await openPage();
    await until(() => hasItem(longTitle), '日常未加载');
    const row = rowFor(longTitle);
    row.querySelector('.more-item').click();
    const deferBtn = row.querySelector('[data-action="quick-reschedule"]');
    check(deferBtn && deferBtn.textContent.trim() === '推到明天', '缺少一键推到明天');
    deferBtn.click();
    await until(() => !hasItem(longTitle) && text('#toast').includes('改期到明天'), '推到明天失败');
    click('#toast button');
    await until(() => hasItem(longTitle), '改期撤销失败');

    rowFor(longTitle).querySelector('.more-item').click();
    rowFor(longTitle).querySelector('[data-action="open-reschedule"]').click();
    await until(() => !q('#rescheduleModal').classList.contains('hidden'), '改期弹窗未打开');
    check(q('#rescheduleForm').scrollWidth <= q('#rescheduleForm').clientWidth, '改期底部按钮始终在屏幕内');
    check(q('#rescheduleDateInput').min === today, '改期下限不是今天');
    q('#reschedulePresets button').click();
    await until(() => !hasItem(longTitle) && q('#rescheduleModal').classList.contains('hidden'), '快捷改期失败');
    click('#toast button');
    await until(() => hasItem(longTitle), '弹层改期撤销失败');
    fits();
  });

  await test('日常提交时继续写下一条，前一条回执不抹掉新输入', async () => {
    const gate = network().hold(`POST ${dayPath(today)}/daily`);
    input('.daily-quick-title', '等回执');
    click('.daily-quick-form button[type="submit"]');
    await gate.ready;
    input('.daily-quick-title', '新的输入');
    await release(gate);
    await until(() => hasItem('等回执'), '前一条没有提交');
    await openPage();
    check(q('.daily-quick-title').value === '新的输入', '迟到的确认覆盖新草稿');
    input('.daily-quick-title', '');
  });

  await test('日常已写入但丢失回执，原样重试只记一次，成功后仍可另加同名事项', async () => {
    const title = '检查添加重试';
    const submit = '.daily-quick-form button[type="submit"]';
    const matches = () => qa('.day-item strong').filter(n => n.textContent === title).length;
    const gate = network().hold(`POST ${dayPath(today)}/daily`);
    input('.daily-quick-title', title);
    click(submit);
    await release(gate, 'drop');
    await until(() => !q(submit).disabled && q('.daily-quick-title').value === title, '未保留失败的输入');
    await openPage(true);
    check(q('.daily-quick-title').value === title && text(submit) === '重试', '刷新后未恢复待确认的添加');
    click(submit);
    await until(() => hasItem(title) && !q(submit).disabled && !q('.daily-quick-title').value, '重试失败');
    await openPage(true);
    check(!q('.daily-quick-title').value && text(submit) === '添加', '已成功添加的重试信息未清除');
    check(matches() === 1, '一个日常生成了多条');
    input('.daily-quick-title', title);
    click(submit);
    await until(() => matches() === 2, '主动新增的同名事项被吞掉');
    fits();
  });

  await test('跨页编辑合并不同字段，同名冲突保留输入并核对当前版本', async () => {
    const { id } = await addDaily(today, '跑步 2 公里');
    await openPage(true);
    const elsewhere = title => request('life/nodes/' + id, { title });
    const current = async () => (await request('life/day/' + today)).day.items.find(item => item.nodeId === id);
    function edit(title) {
      const row = rowFor(title);
      row.querySelector('.more-item').click();
      row.querySelector('[data-action="edit-daily"]').click();
    }
    edit('跑步 2 公里');
    await elsewhere('跑步 3 公里');
    input('#nodeDescription', '晚上');
    click('#nodeSaveBtn');
    await until(() => hasItem('跑步 3 公里'), '没有合并另一页改动');
    check((await current()).description === '晚上', '本页备注没有提交');
    edit('跑步 3 公里');
    input('#nodeTitle', '慢跑');
    await elsewhere('快走');
    click('#nodeSaveBtn');
    await until(() => !q('#nodeConflict').hidden, '名称冲突时未提示核对');
    check(q('#nodeTitle').value === '慢跑' && q('#nodeSaveBtn').disabled && text('#nodeConflict').includes('快走'),
      '两版标题必须保留并暂停写入');
    click('#nodeConflict .soft');
    await elsewhere('散步');
    click('#nodeSaveBtn');
    await until(() => text('#nodeConflict').includes('散步'), '核对后又改动应再次核对');
    click('#nodeConflict .ghost');
    check(q('#nodeTitle').value === '散步' && (await current()).title === '散步', '采用最新版错误');
    click('#nodeModal .icon-btn');
    fits();
  });

  await test('清单和目标编辑已完成的支线事项只改备注，完成时间和积分不变', async () => {
    const title = '拍一张校园夜景';
    const sideRoot = await request('life/nodes', { kind: 'goal', track: 'side', isOngoing: true, title: '夜景摄影' });
    const { id } = await request('life/nodes', { kind: 'task', parentId: sideRoot.id, title, points: 6 });
    const read = async () => (await request('life/day/' + today)).day.items.find(i => i.nodeId === id);
    await request(`life/day/${today}/items`, { nodeId: id });
    await request(`life/day/${today}/items/${(await read()).id}/done`, { done: true });
    const before = await read();
    await openPage(true);
    for (const tab of ['day', 'goals']) {
      if (tab === 'goals') {
        click('#tab-goals');
        click(`.goal-nav-item[data-id="${sideRoot.id}"]`);
      }
      const row = tab === 'goals' ? q(`.goal-task-row[data-node-id="${id}"]`) : rowFor(title);
      row.closest('details').open = true;
      row.querySelector('.more-item').click();
      row.querySelector('[data-action="edit-node"]').click();
      check(q('#nodeKind').value === 'task' && q('#nodeKind').disabled, '已完成的事项应保持原类型');
      input('#nodeDescription', tab);
      click('#nodeSaveBtn');
      await until(() => q('#nodeModal').classList.contains('hidden'), '已完成事项保存失败');
      const after = await read();
      check(after.description === tab && after.doneAt === before.doneAt && after.earnedPoints === 6, '编辑改变了完成记录');
    }
  });

  await test('从明天起停止重复保留已打卡日常', async () => {
    const title = '每天一页读书笔记';
    const { id } = await request('life/day/' + today + '/daily', { title, repeat: 'daily', points: 0 });
    const read = async date => (await request('life/day/' + date)).day.items.find(i => i.nodeId === id);
    const tomorrow = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
    await request(`life/day/${today}/items/${(await read(today)).id}/done`, { done: true });
    check(await read(tomorrow), '重复任务未生成');
    await openPage(true);
    rowFor(title).closest('details').open = true;
    rowFor(title).querySelector('.more-item').click();
    rowFor(title).querySelector('[data-action="stop-routine"]').click();
    check(text('#confirmText').includes(tomorrow), '缺少实际停止日期');
    click('#confirmYesBtn');
    await until(() => rowFor(title)?.textContent.includes('重复至'), '未显示停止状态');
    check((await read(today)).doneAt && !(await read(tomorrow)), '停止重复的生效范围不对');
    fits();
  });

  if (width === 360) await test('横屏清单触控、主线与积分快捷入口、返回长目录原目标', async () => {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    const pinned = () => Math.abs(q('#tabBar').getBoundingClientRect().top) <= 1;
    const visible = node => {
      const rect = node.getBoundingClientRect();
      return rect.top >= q('#tabBar').getBoundingClientRect().bottom - 1 && rect.bottom <= win.innerHeight + 1;
    };
    const main = q('#mainLine button[data-action="goto-main-goal"]');
    check(main, '已设定主线应使用原生按钮');
    for (const [w, h] of [[320, 568], [768, 1024], [844, 390], [667, 375]]) {
      frame.width = w;
      frame.height = h;
      await until(() => win.innerWidth === w, '横竖屏切换未生效');
      await new Promise(resolve => win.requestAnimationFrame(() => win.requestAnimationFrame(resolve)));
      check(doc.documentElement.scrollWidth <= w, '切换到 ' + w + 'px 时页面横向溢出');
      check(q('.brand h1').offsetHeight < 40, '小屏标题不应单字换行');
      for (const item of qa('#mainLine button, .date-controls button, #dateInput, #openPickerBtn, .quick-add-form .quick-title, .day-item .more-item')) {
        if (item.offsetHeight) check(item.offsetWidth >= 44 && item.offsetHeight >= 44,
          w + 'px 的 ' + (item.id || item.className) + ' 点击范围不足');
      }
      if (w === 844) check(q('.day-check').getBoundingClientRect().bottom <= h, '横屏首项应可直接勾选');
    }
    const item = q('.day-check');
    item.scrollIntoView({ block: 'center', behavior: 'instant' });
    const bounds = item.getBoundingClientRect();
    for (const [dx, dy] of [[-21, 0], [21, 0], [0, -21], [0, 21]]) {
      check(item.contains(doc.elementFromPoint(bounds.left + bounds.width / 2 + dx, bounds.top + bounds.height / 2 + dy)),
        '清单勾选的实际触控边缘需可点击');
    }
    win.scrollTo({ top: 0, behavior: 'instant' });
    main.click();
    await until(() => pinned() && visible(q('#goalDetail h2')), '从页首主线进入应看到详情标题');
    check(doc.activeElement === q('#goalDetail'), '焦点应跟随主线跳转');
    q('[data-action="mobile-goal-nav"]').click();
    const last = qa('.goal-nav-item').at(-1);
    last.scrollIntoView({ block: 'end', behavior: 'instant' });
    last.click();
    check(pinned() && visible(q('#goalDetail h2')), '不能继承目录尾部的滚动位置');
    const more = q('.goal-hero-actions .more-item');
    more.click();
    check(more.getAttribute('aria-expanded') === 'true' && visible(q('.goal-more-bar')), '展开的操作栏应在视区内');
    q('.goal-more-bar button').focus();
    doc.activeElement.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    check(more.getAttribute('aria-expanded') === 'false' && doc.activeElement === more, '收起操作栏时恢复按钮焦点');
    q('[data-action="mobile-goal-nav"]').click();
    const active = q('.goal-nav-item.active');
    check(active.dataset.id === last.dataset.id && doc.activeElement === active && visible(active), '返回目录时恢复原目标的可见位置和焦点');
    win.scrollTo({ top: 0, behavior: 'instant' });
    q('#walletBar [data-track="daily"]').click();
    await until(() => pinned() && q('#shopTrack').value === 'daily', '积分应直达对应商店货架');
    check(doc.activeElement === q('#tab-shop'), '商店标签应获得焦点');
    win.scrollTo({ top: 0, behavior: 'instant' });
    const gate = network().hold('GET /wf/api/life/shop');
    q('#walletBar [data-track="side"]').click();
    q('#tab-day').focus({ preventScroll: true });
    await release(gate);
    check(doc.activeElement === q('#tab-day') && win.scrollY <= 1, '刷新货架时不能打断主动转移的焦点或滚动页面');
  });

  if (width === 360) {
    frame.width = width;
    frame.height = 850;
    await test('长目标和极端分值不撑开复盘，同一组进度条使用相同宽度', async () => {
      const topName = '阅读与记录' + 'W'.repeat(115);
      for (const [title, points] of [[topName, 100000], ['短目标', 1]]) {
        const parent = await request('life/nodes', { kind: 'goal', track: 'side', title, isOngoing: true });
        const task = await request('life/nodes', { kind: 'task', title: '检查占比', parentId: parent.id, points });
        const { day } = await request('life/day/' + today + '/items', { nodeId: task.id });
        const item = day.items.find(entry => entry.nodeId === task.id);
        await request('life/day/' + today + '/items/' + item.id + '/done', { done: true });
      }
      await openPage();
      const win = frame.contentWindow;
      const doc = frame.contentDocument;
      q('#walletBar [data-track="side"]').click();
      await until(() => Math.abs(q('#lifeApp').getBoundingClientRect().top) <= 1, '等待页首积分跳转');
      q('#tab-shop').dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      await until(() => text('.review-goals-card').includes(topName), '复盘中未显示长目标');
      check(Math.abs(q('#lifeApp').getBoundingClientRect().top) <= 1, '积分跳转后立即切复盘应保持分区起点');
      const find = name => qa('.dist-row').find(row => row.querySelector('strong').textContent === name);
      check(find(topName).querySelector('small').textContent === '>99%' &&
        find('短目标').querySelector('small').textContent === '<1%', '非零贡献不能显示成零或被算作全部');
      check(parseFloat(find('短目标').querySelector('.meter-fill').style.width) < 1, '小额进度不能被放大为固定百分比');
      for (const [w, h] of [[320, 568], [390, 844], [667, 375], [941, 540], [1280, 800]]) {
        frame.width = w;
        frame.height = h;
        await until(() => win.innerWidth === w && win.innerHeight === h, '视口调整未生效');
        await new Promise(resolve => win.requestAnimationFrame(() => win.requestAnimationFrame(resolve)));
        const top = q('#lifeApp').getBoundingClientRect().top;
        check(doc.documentElement.scrollWidth <= w, w + 'px 的复盘横向溢出 ' + (doc.documentElement.scrollWidth - w) + 'px');
        check(Math.abs(top) <= 1, w + 'px 的复盘分区起点偏移 ' + top + 'px');
        const card = q('.review-goals-card');
        check(card.scrollWidth <= card.clientWidth + 1, w + 'px 的目标分布越出卡片');
        const values = qa('.kpi-value');
        for (let i = 0; i < values.length; i += 2) {
          check(Math.abs(values[i].getBoundingClientRect().top - values[i + 1].getBoundingClientRect().top) <= 1,
            '同排统计数字不能因为说明文字换行而错位');
        }
        const meterWidth = q('.dist-meter').clientWidth;
        for (const row of qa('.dist-row')) {
          check(row.querySelector('.dist-meter').clientWidth === meterWidth && meterWidth > 0, '分布底槽长度必须一致');
          const figures = row.querySelector('.dist-figures').getBoundingClientRect();
          check(row.querySelector('strong').getBoundingClientRect().right <= figures.left && figures.right <= row.getBoundingClientRect().right,
            '积分与目标名不能重叠或移出屏幕');
        }
        if (w <= 940) check(qa('.seg-btn').every(b => b.offsetHeight >= 44 && b.offsetWidth >= 44), '筛选点击范围过小');
      }
      find(topName).click();
      check(text('#goalDetail h2') === topName, '长目标应能进入完整详情');
    });
  }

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
    app.get('/docs/brand/marks/wf-comma.woff2', (_, res) => res.sendFile(path.join(root, 'docs/brand/marks/wf-comma.woff2')));
    app.get('/docs/brand/marks/wf-comma.svg', (_, res) => res.type('svg').send(asset('docs/brand/marks/wf-comma.svg')));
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
          for (const width of [360, 1280]) results.push(...await (${runBrowser})(width, ${JSON.stringify(beijingDateKey())}, ${!ref || html.includes('comma-daily.js')}));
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
