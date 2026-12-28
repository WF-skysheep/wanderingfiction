'use strict';

// node scripts/test-practice-ui.js — 练笔工坊 & 墨滴权益 端到端浏览器回归（手机 390×844 + 桌面 1440×900）。
// 本地静态站点 + 隔离 SQLite + 确定性 AI Provider，不触碰线上数据。
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const bcrypt = require('bcryptjs');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');

const PASSAGE = '巷子尽头的旧书店还亮着灯。她推门进去，风铃响了两声。柜台后没有人，只有一本摊开的账本，纸页自己翻了一页。她停住脚步。';
const FOCUS_TIP = '让环境细节与人物动作互相咬合，用一个具体物件承接情绪。';
const DRAFT_ONE = '她没有出声，只是把伞收起来靠在门边。账本上的字迹很淡，像是被水泡过。她伸手去翻，指尖刚碰到纸面，风铃又响了一声。这一次她没有回头，只是把呼吸放得很轻。柜台后面的帘子动了一下，露出一只旧式的铜铃铛，铃舌还在微微晃动。她把手缩回来，指节抵着柜沿。';
const DRAFT_TWO = DRAFT_ONE + '她忽然明白，这本账本记的不是账，而是每一个推门进来的人。';
const LONG_OPENING = '旧书店的账本记着每一个推门进来的人。'.repeat(30);

// 确定性 AI Provider：初稿 72 分、修订稿 88 分，保证「修订只补差额墨滴」可被精确断言。
const aiProvider = {
  name: 'test',
  async generatePracticePrompt(input) {
    return {
      title: (input.isDaily ? '每日精选' : '自选专属') + ' · ' + input.genre + ' / ' + input.skill,
      passage: PASSAGE,
      focusTip: FOCUS_TIP,
    };
  },
  async gradePracticeSubmission(input) {
    const attemptNo = Number(input.attemptNo) || 1;
    const score = attemptNo === 1 ? 72 : 88;
    return {
      score,
      grade: attemptNo === 1 ? 'B' : 'A',
      dimensions: {
        coherence: score,
        focus: score - 4,
        imagery: score + 2,
        emotion: score - 2,
        pacing: score + 1,
      },
      summary: '整体点评：承接自然，细节密度尚可，节奏可以再收。',
      highlights: ['「风铃又响了一声」——用声音把紧张感落到实处。'],
      suggestions: [
        { quote: '她没有出声', issue: '情绪偏平', advice: '补一个细微的手部动作' },
        { quote: '账本上的字迹很淡', issue: '信息略空', advice: '点出字迹的具体形状' },
      ],
      rewrites: [{ original: '她没有出声', improved: '她没有出声，指节却抵紧了柜沿。', reason: '用动作代替情绪说明。' }],
      progressNote: attemptNo > 1 ? '相较上一稿：细节密度明显提升，节奏仍可再收。' : '',
    };
  },
};

async function exercise(account, other, texts) {
  const { PASSAGE, DRAFT_ONE, DRAFT_TWO, LONG_OPENING } = texts;
  const check = (value, label) => { if (!value) throw Error(label); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 25));
  const frame = document.body.appendChild(document.createElement('iframe'));
  const doc = () => frame.contentDocument;
  const q = selector => doc().querySelector(selector);
  const qa = selector => [...doc().querySelectorAll(selector)];
  const visible = selector => Boolean(q(selector)?.getClientRects().length);
  function checkNavigation() {
    check(visible('.home-header .home-brand') && q('.home-brand').href === location.origin + '/' &&
      visible('.journey-nav a[href="./home.html"]'),
      '页头直接返回站内主页');
    check(visible('.journey-nav a[href="./study.html"]') && !q('.cf-jump, .cf-map, .home-nav [data-space]'),
      '页头直达书房，无二级导航弹窗');
  }
  const text = selector => q(selector)?.textContent || '';
  const theme = () => doc().documentElement.dataset.appearance;
  const ink = () => Number(text('#inkBalanceValue').replace(/[^\d]/g, '') || 0);
  const buttonByText = (root, label) => {
    const buttons = [...root.querySelectorAll('button')];
    return buttons.find(item => item.textContent.trim() === label)
      || buttons.find(item => item.textContent.includes(label));
  };
  async function until(test, label) {
    const end = performance.now() + 10000;
    while (!test()) {
      if (performance.now() > end) throw Error(label);
      await tick();
    }
  }
  async function load(url, ready, width, height) {
    frame.width = width;
    frame.height = height;
    await new Promise(resolve => { frame.onload = resolve; frame.src = '/' + url; });
    await until(() => visible(ready), url + ' 未就绪');
    await tick();
    check(doc().documentElement.scrollWidth <= Number(frame.width), url + ' 横向溢出');
  }
  async function api(route, method = 'GET', data) {
    const response = await fetch('/wf/api/' + route, {
      method,
      headers: data ? { 'Content-Type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined,
      credentials: 'include',
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(route + ' 请求失败：' + (payload.error || response.status));
    return payload;
  }
  const type = (selector, value) => {
    const field = q(selector);
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };

  // ── 1. 未登录门禁 ──
  await load('practice.html', '#authGate', 390, 844);
  check(!q('script[src*="/practice.js"],script[src*="/site-practice-"]'), '访客不加载编辑器、草稿和流水脚本');
  check(!visible('#practiceApp'), '未登录不应展示练笔应用');
  check(q('#authGateLoginLink').getAttribute('href') === 'wf.html?next=practice.html', '门禁按钮应跳登录并回跳');
  const guestRoutes = () => qa('#authGateIntro li:not([hidden]) a');
  check(guestRoutes().length === 3 && guestRoutes().every(a =>
    a.querySelector('svg[aria-hidden="true"]') && a.offsetHeight >= 44 && a.querySelector('span')),
    '访客可以从整行图标、标题和说明选择登录去向');
  check(!visible('#authGateIntro li[data-destination="write"]'), '今日练笔主入口无需重复');
  checkNavigation();
  check(visible('.home-brand-mark.cf-comma') &&
    getComputedStyle(q('.home-brand-mark')).maskImage.includes('wf-comma.svg'), '页首应使用统一的逗号标识');

  // ── 2. 访客切换分区后，经过登录页仍然回到选择的分区 ──
  frame.width = 667;
  frame.height = 375;
  frame.contentWindow.location.hash = '#history';
  await until(() => text('#authGateTitle').includes('档案'), '分区链接应解释登录后可以看到的内容');
  frame.contentWindow.location.hash = '#ledger';
  await until(() => text('#authGateTitle').includes('流水'), '访客切换分区时应更新文案');
  check(q('#authGateLoginLink').getAttribute('href') === 'wf.html?next=practice.html%23ledger', '保留流水分区');
  check(!frame.contentWindow.performance.getEntriesByType('resource')
    .some(entry => new URL(entry.name).pathname.startsWith('/wf/api/practice/')), '访客不请求练笔业务数据');
  check(q('#authGateLoginLink').offsetHeight >= 44, '横屏访客登录入口应方便触摸');
  check(!visible('#authGateIntro li[data-destination="ledger"]') &&
    guestRoutes().every(a => a.getBoundingClientRect().bottom <= frame.contentWindow.innerHeight),
    '横屏可直接看见其他三个分区');
  q('#authGateLoginLink').click();
  await until(() => visible('#loginForm'), '进入登录页');
  check(text('#loginDestination') === '登录后返回墨滴流水', '在登录前告知返回位置');
  checkNavigation();
  check(text('main h1') === '练笔工坊' && doc().title.includes('练笔工坊'), '进入共同登录页时保留练笔标题');
  // 入场平移期间 getBoundingClientRect 的小数取整可能使控件高度略小。
  await Promise.allSettled(doc().getAnimations().filter(animation =>
    ['wfPageIn', 'wfCardUp'].includes(animation.animationName)).map(animation => animation.finished));
  for (const [width, height] of [[667, 375], [568, 320], [480, 320], [320, 568]]) {
    frame.width = width;
    frame.height = height;
    await until(() => frame.contentWindow.innerWidth === width && frame.contentWindow.innerHeight === height, '登录视口切换');
    await tick();
    check(doc().documentElement.scrollWidth <= width, width + ' 登录页横向溢出');
    for (const id of ['showRegister', 'loginUser', 'loginPass', 'doLogin', 'btnShowReset']) {
      const rect = q('#' + id).getBoundingClientRect();
      check(rect.height >= 44 && rect.top >= 0 && rect.bottom <= height, width + ' 登录首屏应能操作 ' + id);
    }
  }
  q('#loginUser').value = account.username;
  q('#loginPass').value = account.password;
  q('#loginForm').requestSubmit();
  await until(() => q('#tab-ledger')?.getAttribute('aria-selected') === 'true', '表单登录后应回到流水');
  check(frame.contentWindow.location.hash === '#ledger', '保留登录前请求的分区');
  await until(() => visible('#ledgerList .empty-state'), '练笔前应读到空流水');
  const directionButton = name => q('[data-ledger-direction="' + name + '"]');
  directionButton('expense').click();
  await until(() => text('#ledgerList').includes('暂无支出记录'), '空支出筛选与整本流水为空应能区分');
  directionButton('all').click();
  await until(() => visible('#ledgerList .write-invitation'), '回到全量空流水可以去选题');
  check(visible('#dailyProgress') && text('#dailyProgress').includes('0 / 3') && !visible('#gradeQuota'),
    '直达流水读取已知进度，不预估尚未读取的批改余量');
  const ledgerHistory = frame.contentWindow.history.length;
  q('.skip-link').click();
  await tick();
  check(doc().activeElement === q('#tab-ledger') && visible('#panel-ledger') &&
    frame.contentWindow.location.hash === '#ledger' && frame.contentWindow.history.length === ledgerHistory,
    '跳到正文应聚焦当前流水分区并保留地址和返回记录');
  q('#tab-store').click();
  const storeBalance = () => Number(text('#inkAccountCard strong').replace(/[^\d]/g, ''));
  await until(() => storeBalance() === 3000, '练笔前查看商城余额');
  frame.width = 390;
  frame.height = 844;
  q('#tab-history').click();
  await until(() => visible('#historyList .write-invitation button'), '空档案应直接提供选题入口');
  const homeRequests = () => frame.contentWindow.performance.getEntriesByType('resource')
    .filter(entry => new URL(entry.name).pathname === '/wf/api/practice/home').length;
  check(homeRequests() === 0 && !q('#dailyList').hasAttribute('aria-busy'), '只查看流水、商城和档案时不请求每日出题');
  check(!visible('#growthSection') && !visible('#trendSection'), '还没有批改记录时不重复显示空数据');
  q('#historyList .write-invitation button').click();
  check(doc().activeElement === q('#tab-write'), '去选题后焦点回到今日练笔');
  await until(() => visible('#panel-write'), '切换至今日练笔');
  await tick();
  check(doc().documentElement.scrollWidth <= 390, '练笔工坊手机竖屏横向溢出');
  check(!visible('#authGate'), '登录后应隐藏门禁');
  check(qa('#tabBar .tab').length === 4, '应有四个主标签');
  const phoneTabs = qa('#tabBar .tab');
  check(phoneTabs.every(tab => Math.abs(tab.offsetWidth - phoneTabs[0].offsetWidth) <= 1 &&
    tab.querySelector('svg[aria-hidden="true"]') && tab.innerText.trim().length === 4), '小屏用四个等宽、带图标的四字标签');
  check(q('#tab-history').getAttribute('aria-label') === '练笔档案与成长' &&
    q('#tab-store').getAttribute('aria-label') === '墨滴权益商城', '窄屏保留完整的无障碍标签名');
  const practiceBanner = q('.practice-banner');
  check(practiceBanner.offsetHeight === 94, '竖屏页首与小说、人生一致，标题 44px，进度栏 46px');
  check(!visible('.practice-banner .banner-pitch'), '登录后不再重复展示营销式介绍');
  check(q('#inkPill').offsetHeight >= 44, '登录后余额仍可直接触达');
  check(getComputedStyle(q('#dailySection')).display !== 'none', '首要练笔内容仍然显示');
  const reduced = frame.contentWindow.matchMedia('(prefers-reduced-motion: reduce)').matches;
  check(getComputedStyle(q('main')).animationName === (reduced ? 'none' : 'wfPageIn'), '工坊使用全站页面动效');
  check(getComputedStyle(q('#panel-write')).animationName === (reduced ? 'none' : 'wfCardUp'), '练笔分区使用全站面板动效');
  check(qa('#tabBar .tab').every(button => button.offsetHeight === 48 && button.scrollWidth <= button.clientWidth),
    '窄屏标签应保持单行且不溢出');
  await until(() => qa('#dailyList .prompt-card').length === 3, '每日三题应加载完成');
  await until(() => homeRequests() === 1, '第一次进入今日练笔只请求一次题库');
  check(visible('#gradeQuota') && text('#gradeQuota').includes('30 次') && visible('#dailyProgress'),
    '手机首屏同时可见已练题数和实际批改余量');
  check(q('#dailyList').getBoundingClientRect().bottom <= 810, '进度条不能把第三题推到首屏外');
  check(!visible('#dailyUnavailable'), 'AI 出题可用时不应显示重试提示');
  check(qa('#dailyList .prompt-link').every(btn => btn.offsetHeight >= 44 &&
    btn.offsetHeight === btn.parentElement.offsetHeight && btn.offsetWidth === btn.parentElement.offsetWidth),
    '整张题卡应作为同一个原生按钮响应键盘和触屏');
  check(visible('#customForm') && !q('#dailyList').hasAttribute('aria-busy'), '加载后开放自选表单');

  // ── 3. 自选出题 ──
  q('#customGenre').value = 'urban';
  q('#customSkill').value = 'sensory';
  q('#customDifficulty').value = 'intermediate';
  type('#customInspiration', '雨夜的旧书店');
  q('#customGenerateBtn').click();
  await until(() => qa('#customList .prompt-card').length === 1, '自选题应生成');
  check(text('#customStatus').includes('专属题已生成'), '应提示专属题已生成');
  q('#promptBackBtn').click();
  check(doc().activeElement === q('#customList .prompt-link'), '从新生成的题面返回时焦点应落在自选题卡');
  const generatedId = q('#customList .prompt-card').dataset.promptId;
  q('#tab-history').click();
  const inArchive = () => qa('#historyList .history-row').some(row => row.dataset.promptId === generatedId);
  await until(inArchive, '自选题生成后应立即刷新之前的空档案');
  q('#historyFilter').value = 'pending';
  q('#historyFilter').dispatchEvent(new Event('change'));
  await until(() => inArchive() && !q('#historyFilter').disabled, '尚未输入正文的题目应出现在未提交档案');
  q('#historyFilter').value = '';
  q('#historyFilter').dispatchEvent(new Event('change'));
  q('#tab-write').click();

  // ── 4. 打开题目并提交初稿 ──
  const win = frame.contentWindow;
  const originalFetch = win.fetch;
  let failDetail;
  win.fetch = (url, options) => {
    if (String(url).includes('/practice/prompts/') && options.method === 'GET') {
      return new Promise(resolve => {
        failDetail = () => resolve(new win.Response('{"error":"暂时不可用"}', {
          status: 503, headers: { 'Content-Type': 'application/json' },
        }));
      });
    }
    return originalFetch.call(win, url, options);
  };
  q('#dailyList .prompt-link').click();
  await until(() => visible('#workbench'), '工作台应打开');
  await until(() => failDetail, '已请求新题面');
  check(!visible('#draftEditor') && !visible('#reportBlock') && doc().activeElement === q('#workbench'),
    '等待新题时立即定位到工作台，不得继续编辑上一题或查看旧报告');
  win.fetch = originalFetch;
  failDetail();
  await until(() => visible('#workbenchPrompt [role="alert"] button'), '失败时题面提供重试');
  check(!visible('#editorBlock') && !visible('#jumpToDraft'), '加载失败不能写入或提交残留的草稿');
  q('#workbenchPrompt [role="alert"] button').click();
  await until(() => text('#workbenchTitle').includes('每日精选'), '工作台应切换到每日精选题目');
  check(visible('#draftEditor') && q('#draftEditor').value === '', '重试成功显示本题编辑器');
  await until(() => visible('.editor-label .cf-comma') && !visible('.home-brand-mark'),
    '编辑器就绪后逗号移至正文，不重复显示页首标识');
  const firstPrompt = q('#dailyList .prompt-card').dataset.promptId;
  const aligned = () => {
    const gap = q('#workbench').getBoundingClientRect().top - q('#tabBar').getBoundingClientRect().bottom;
    return gap >= 8 && gap <= 18;
  };
  await until(aligned, '题面不应被吸顶栏覆盖');
  check(text('#jumpToDraft') === '开始续写' && q('#jumpToDraft').offsetHeight >= 44 &&
    q('#reviewPrompt').offsetHeight >= 44 && q('#submitBtn').disabled, '窄屏显示读写切换，空稿不可送评');
  q('#jumpToDraft').click();
  const editorInView = () => {
    const rect = q('#draftEditor').getBoundingClientRect();
    return rect.top > q('#tabBar').getBoundingClientRect().bottom && rect.bottom < frame.contentWindow.innerHeight;
  };
  await until(() => doc().activeElement === q('#draftEditor') && editorInView(), '续写直接聚焦正文');
  await until(() => getComputedStyle(q('.editor-label .cf-comma')).opacity === '0',
    '聚焦正文时收起逗号');
  check(getComputedStyle(q('#draftEditor')).caretColor === getComputedStyle(q('.editor-label .cf-comma')).backgroundColor,
    '正文插入光标沿用当前主题的逗号颜色');
  await rotate(390, 250);
  await until(editorInView, '小屏键盘收窄可用高度时正文仍在吸顶栏下方');
  await rotate(390, 844);
  q('#reviewPrompt').click();
  await until(() => doc().activeElement === q('#workbench') && aligned(), '回看题目返回吸顶栏下方');
  // 上方的题库更新时，不要挪动正在读的题面或清空下一次的灵感。
  let deliverCustom;
  win.fetch = async (url, options) => {
    const response = await originalFetch.call(win, url, options);
    if (String(url).endsWith('/practice/prompts/custom')) {
      await new Promise(resolve => { deliverCustom = resolve; });
    }
    return response;
  };
  type('#customInspiration', '第二题灵感');
  q('#customGenerateBtn').click();
  await until(() => deliverCustom, '等到专属题生成');
  win.fetch = originalFetch;
  type('#customInspiration', '下一题灵感');
  deliverCustom();
  await until(() => qa('#customList .prompt-card').length === 2, '自选题应加入最近题目');
  await tick();
  check(q('#customInspiration').value === '下一题灵感', '保留等待期间输入的新灵感');
  check(text('#workbenchTitle').includes('每日精选') && aligned(), '迟到的自选题不能带走当前题面或改变阅读位置');
  async function rotate(width, height) {
    frame.width = width;
    frame.height = height;
    await until(() => frame.contentWindow.innerWidth === width && frame.contentWindow.innerHeight === height, '视口尺寸应生效');
    await tick();
  }
  await rotate(844, 390);
  await until(aligned, '切换横屏后仍应显示题首');
  await rotate(844, 640);
  await until(aligned, '只增高窗口也应对齐题首');
  await rotate(844, 390);
  await until(aligned, '只降低窗口时不能遮住题首');
  await rotate(390, 844);
  await until(aligned, '切回竖屏后仍应显示题首');
  const slots = qa('#dailyList .prompt-card').map(card => card.dataset.promptId);
  const daily = n => qa('#dailyList .prompt-link').find(button => button.parentElement.dataset.promptId === slots[n]);
  const reopen = () => {
    daily(0).focus({ preventScroll: true });
    daily(0).scrollIntoView({ block: 'center', behavior: 'instant' });
    daily(0).click();
  };
  reopen();
  await rotate(667, 375);
  await until(() => doc().activeElement === q('#workbench') && aligned(), '点题后立即转屏也应到达题首');
  reopen();
  q('#workbench').dispatchEvent(new win.WheelEvent('wheel', { bubbles: true, deltaY: 80 }));
  win.scrollTo({ top: 480, behavior: 'instant' });
  await rotate(390, 844);
  check(q('#workbench').getBoundingClientRect().top > 180, '主动滚动后转屏不能把视图拉回题首');
  const secondPrompt = daily(1).parentElement.dataset.promptId;
  let failSave;
  let savedNext = false;
  win.fetch = async (url, options) => {
    if (String(url).endsWith('/prompts/' + firstPrompt + '/draft') && options.method === 'PUT') {
      if (!failSave) {
        return new Promise(resolve => {
          failSave = () => resolve(new win.Response('{"error":"保存失败"}', {
            status: 503, headers: { 'Content-Type': 'application/json' },
          }));
        });
      }
      const result = await originalFetch.call(win, url, options);
      savedNext = result.ok;
      return result;
    }
    return originalFetch.call(win, url, options);
  };
  type('#draftEditor', '第一句');
  q('#saveDraftBtn').click();
  await until(() => failSave, '第一笔保存请求已发出');
  type('#draftEditor', '第一句和后写的第二句');
  daily(1).click();
  await until(() => visible('#draftEditor'), '加载另一道题');
  check(!q('#saveDraftBtn').disabled, '第一题仍在保存不能锁住第二题');
  type('#draftEditor', '另一题的独立草稿');
  q('#saveDraftBtn').click();
  await until(() => text('#draftStatus').includes('草稿已保存'), '第二题保存成功');
  failSave();
  await until(() => savedNext, '首笔失败后继续保存等待期间的最新版本');
  win.fetch = originalFetch;
  check(q('#draftEditor').value === '另一题的独立草稿' && text('#draftStatus').includes('草稿已保存'), '迟到的保存回执不能影响另一道题');
  const readDraft = async id => (await api('practice/prompts/' + id)).session.draftContent;
  check(await readDraft(firstPrompt) === '第一句和后写的第二句' && await readDraft(secondPrompt) === '另一题的独立草稿',
    '两道题的云端草稿都保留最新文字');
  const secondRoute = 'practice/prompts/' + secondPrompt;
  const writeElsewhere = content => api(secondRoute + '/draft', 'PUT', { content });
  await writeElsewhere('另一页保存的新稿');
  type('#draftEditor', '本页保留的内容');
  q('#saveDraftBtn').click();
  await until(() => visible('#compareDraftBtn'), '旧页面保存前应核对新版本');
  check(!visible('#saveDraftBtn') && !visible('#submitBtn') && await readDraft(secondPrompt) === '另一页保存的新稿',
    '核对前暂停保存和送评，保留账号稿');
  q('#compareDraftBtn').click();
  check(q('#draftCompare').open && text('#deviceDraftText') === '本页保留的内容' &&
    text('#accountDraftText') === '另一页保存的新稿', '核对窗口能对照两份原文');
  q('#closeDraftCompare').click();
  const edited = '本页保留的内容和新写的一句';
  type('#draftEditor', edited);
  daily(0).click();
  await until(() => visible('#draftEditor') && q('#draftEditor').value === '第一句和后写的第二句', '暂时切回第一题');
  daily(1).click();
  await until(() => visible('#compareDraftBtn'), '再次打开仍须核对');
  check(q('#draftEditor').value === edited, '切题时保留核对前的本地修改');
  q('#compareDraftBtn').click();
  await writeElsewhere('核对期间又换了一稿');
  q('#chooseDeviceDraft').click();
  await until(() => visible('#compareDraftBtn'), '选择期间账号再次更新时重新核对');
  check(await readDraft(secondPrompt) === '核对期间又换了一稿' && q('#draftEditor').value === edited, '选择过期不能覆盖新稿');
  q('#compareDraftBtn').click();
  q('#chooseDeviceDraft').click();
  await until(() => text('#draftStatus').includes('草稿已保存'), '明确采用本机稿后同步');
  check(await readDraft(secondPrompt) === edited, '账号收到选定的正文');
  await writeElsewhere('送评前同步的最新版本');
  type('#draftEditor', DRAFT_ONE);
  q('#submitBtn').click();
  await until(() => visible('#compareDraftBtn'), '旧页面提交也应核对版本');
  q('#compareDraftBtn').click();
  q('#chooseAccountDraft').click();
  check(q('#draftEditor').value === '送评前同步的最新版本' && !visible('#compareDraftBtn') &&
    (await api(secondRoute)).attempts.length === 0 && !visible('#reportBlock'), '取回账号稿，不自动送评或消耗次数');
  const pausedEditor = q('#draftEditor');
  const unsaved = '另一页切换账号期间，保留这一句新输入';
  type('#draftEditor', unsaved);
  pausedEditor.focus();
  pausedEditor.setSelectionRange(2, 5);
  await api('auth/logout', 'POST', {});
  await api('auth/login', 'POST', other);
  win.dispatchEvent(new win.Event('wf-account-check'));
  await until(() => visible('.session-guard [data-later]'), '账号切换时暂停旧练笔页');
  await tick();
  check(getComputedStyle(pausedEditor).visibility === 'hidden' && pausedEditor.value === unsaved,
    '全站核对账号期间遮住正文并保留本次编辑');
  await api('auth/logout', 'POST', {});
  await api('auth/login', 'POST', account);
  q('.session-guard [data-recheck]').click();
  await until(() => !q('.session-guard').open, '恢复原练笔账号');
  check(doc().activeElement === pausedEditor && pausedEditor.value === unsaved &&
    pausedEditor.selectionStart === 2 && pausedEditor.selectionEnd === 5, '切回原账号恢复选区、焦点及正文');
  daily(0).click();
  await until(() => visible('#draftEditor'), '回到第一道题');
  check(q('#draftEditor').value === '第一句和后写的第二句', '回到原题没有被失败的旧稿覆盖');
  const inkBefore = ink();
  q('#draftEditor').focus();
  type('#draftEditor', '字'.repeat(99) + '  \n');
  check(q('#submitBtn').disabled && text('#charHint').includes('再写 1 个') && text('#jumpToDraft') === '继续写作',
    '字数不计空白，已有草稿可回到原稿');
  for (const n of [100, 1500, 1501]) {
    type('#draftEditor', '字'.repeat(n));
    check(q('#submitBtn').disabled === (n > 1500), '字数边界联动提交按钮 ' + n);
  }
  type('#draftEditor', DRAFT_ONE);
  q('#draftEditor').setSelectionRange(3, 7, 'backward');
  q('#reviewPrompt').click();
  q('#jumpToDraft').click();
  check(doc().activeElement === q('#draftEditor') && q('#draftEditor').selectionStart === 3 &&
    q('#draftEditor').selectionEnd === 7, '来回读写保留原选区');
  await rotate(844, 390);
  check(doc().activeElement === q('#draftEditor') && q('#draftEditor').value === DRAFT_ONE, '旋转时保留编辑焦点和草稿');
  await rotate(390, 844);
  await until(() => !q('#submitBtn').disabled, '有效字数达标后应可提交');
  check(text('#submitBtn') === '提交给 AI 批改', '初稿按钮文案');
  // 第一题批改失败时，第二题还有自己的保存请求，不能解锁它或覆盖状态。
  let rejectGrade;
  let finishSecondSave;
  win.fetch = (url, options) => {
    if (String(url).endsWith('/prompts/' + firstPrompt + '/submit')) {
      return new Promise(resolve => {
        rejectGrade = () => resolve(new win.Response('{"error":"暂时不可用"}', {
          status: 503, headers: { 'Content-Type': 'application/json' },
        }));
      });
    }
    if (String(url).endsWith('/prompts/' + secondPrompt + '/draft')) {
      return new Promise(resolve => { finishSecondSave = () => resolve(originalFetch.call(win, url, options)); });
    }
    return originalFetch.call(win, url, options);
  };
  q('#submitBtn').click();
  await until(() => rejectGrade && q('#draftEditor').readOnly, '送评的题目等待结果');
  check(daily(0).textContent.includes('批改中') && !daily(1).textContent.includes('批改中'), '只标记正在送评的题卡');
  daily(1).click();
  await until(() => visible('#draftEditor'), '送评后可切题');
  check(!q('#draftEditor').readOnly && !q('#saveDraftBtn').disabled, '送评时另一题仍可写作和保存');
  type('#draftEditor', '第二题还在写');
  q('#saveDraftBtn').click();
  await until(() => finishSecondSave, '第二题可发起保存请求');
  rejectGrade();
  await until(() => !daily(0).textContent.includes('批改中'), '上一题结束等待');
  check(q('#saveDraftBtn').disabled && text('#draftStatus').includes('正在保存') && !visible('#submitMessage'),
    '上一题的失败不能改变当前题的保存状态与错误提示');
  win.fetch = originalFetch;
  finishSecondSave();
  await until(() => !q('#saveDraftBtn').disabled && text('#submitBtn') === '提交给 AI 批改', '保存回执恢复第二题操作');
  check(q('#submitBtn').disabled && text('#charHint').includes('再写'), '字数未达标时可保存，提交仍需等待有效字数达标');
  check(await readDraft(secondPrompt) === '第二题还在写', '另一题正文已写入云端');
  daily(0).click();
  await until(() => visible('#draftEditor') && q('#draftEditor').value === DRAFT_ONE, '重开送评失败的题目保留原稿');
  check(!q('#draftEditor').readOnly, '失败后可以继续编辑');

  // 返回选题后收到的报告不能强拉页面或夺走题卡上的焦点。
  let deliverGrade;
  win.fetch = async (url, options) => {
    const response = await originalFetch.call(win, url, options);
    if (String(url).endsWith('/prompts/' + firstPrompt + '/submit')) {
      return new Promise(resolve => { deliverGrade = () => resolve(response); });
    }
    return response;
  };
  q('#submitBtn').click();
  await until(() => deliverGrade, '获得第一题的延迟批改结果');
  q('#promptBackBtn').click();
  await until(() => doc().activeElement === daily(0) && daily(0).getBoundingClientRect().top >= 48, '回到原题卡');
  win.fetch = originalFetch;
  deliverGrade();
  await until(() => visible('#reportBlock') || visible('#submitMessage'), '提交后应有批改报告或明确提示');
  if (!visible('#reportBlock')) throw Error('提交未成功：' + text('#submitMessage') + '｜' + text('#draftStatus'));
  await tick();
  check(doc().activeElement === daily(0) && daily(0).getBoundingClientRect().top >= 48, '报告不能带走选题焦点');
  check(q('#dailyList .prompt-link') === daily(1) && daily(1).textContent.includes('继续写') &&
    daily(1).textContent.includes('第 2 题'), '未完成的第二题前移，保留原题号和继续写提示');
  daily(0).click();
  check(text('#reportBody .score-value') === '72', '初稿总分应为 72');
  check(text('#reportBody .grade-badge') === 'B', '初稿等级应为 B');
  check(qa('#reportBody .dim-row').length === 5, '应展示五维评分条');
  const sections = qa('#reportBody .report-section h4').map(node => node.textContent);
  for (const label of ['五维细分评分', '整体点评', '亮点原句', '具体修改意见', '关键句示范改写']) {
    check(sections.some(item => item.includes(label)), '报告缺少「' + label + '」');
  }
  check(qa('#reportBody .suggestion-item').length >= 2, '应展示具体修改意见');
  check(qa('#reportBody .rewrite-item').length >= 1, '应展示示范改写');
  check(text('#reportBody .ink-award').includes('本次获得 +'), '初稿应展示获得墨滴');
  const inkAfterFirst = ink();
  check(inkAfterFirst > inkBefore, '提交初稿后墨滴余额应增加');
  check(text('#dailyProgress').includes('1 / 3') && text('#gradeQuota').includes('29 次'),
    '首稿批改后页首更新完成数，失败的请求不扣次数');

  // ── 5. 修订再评，只补差额墨滴 ──
  const revise = buttonByText(q('#reportActions'), '按意见继续修订');
  check(revise, '应提供「按意见继续修订」');
  revise.click();
  await until(() => q('#draftEditor').value.length >= DRAFT_ONE.length, '应带入最新稿正文');
  type('#draftEditor', DRAFT_TWO);
  revise.click();
  check(q('#draftEditor').value === DRAFT_TWO && doc().activeElement === q('#draftEditor'),
    '再点继续修订只回到编辑区，不覆盖比报告更新的版本');
  check(q('#submitBtn').offsetHeight >= 44 && q('#saveDraftBtn').offsetHeight >= 44, '手机保存和复评按钮触控范围');
  check(text('#submitBtn').includes('提交修订稿复评（第 2/3 稿）'), '修订时按钮文案应更新');
  q('#tab-history').click();
  await until(() => text('#growthStats .stat-card:nth-child(2) strong') === '1稿', '复评前查看首稿统计');
  q('#tab-write').click();
  q('#submitBtn').click();
  check(q('#reviseBtn').disabled, '复评时不能误把旧稿重新写入编辑区');
  q('#tab-history').click();
  await until(() => text('#growthStats .stat-card:nth-child(2) strong') === '2稿', '复评结束自动更新已打开的档案');
  check(visible('#panel-history'), '批改回执不能切走当前分区');
  q('#tab-write').click();
  await until(() => text('#reportBody .score-value') === '88', '修订稿总分应为 88');
  await until(() => qa('#reportTabs > *').length === 2, '应可在两稿报告间切换');
  check(visible('#reportBody .progress-note'), '修订稿应展示进步与遗留');
  check(text('#reportBody .ink-award').includes('补差墨滴'), '修订提分应补发差额墨滴');
  const inkAfterSecond = ink();
  check(inkAfterSecond > inkAfterFirst, '修订提分后余额应再增加');
  check(text('#dailyProgress').includes('1 / 3') && text('#gradeQuota').includes('28 次'),
    '修订只计入批改次数，同一题不重复记完成');

  // ── 6. 一键转入流浪小说开篇 ──
  const transfer = buttonByText(q('#reportActions'), '一键转入流浪小说新开篇');
  check(transfer, '应提供「一键转入流浪小说新开篇」');
  transfer.click();
  await until(() => q('#transferDialog').open, '转开篇弹窗应打开');
  type('#transferTitleInput', '账本里的名字');
  q('#transferConfirmBtn').click();
  await until(() => visible('#transferSuccess'), '转入应成功');
  check(q('#transferGoLink').getAttribute('href') === 'wf.html?openOpening=1', '应提供直达编辑链接');
  const draft = await api('writing-drafts/opening');
  check(draft.draft && draft.draft.title === '账本里的名字', '开篇草稿应写入账号');
  check(String(draft.draft.content || '').includes(PASSAGE), '默认应附带 AI 引文段');
  q('#transferCloseBtn').click();
  buttonByText(q('#reportActions'), '一键转入流浪小说新开篇').click();
  q('#transferConfirmBtn').click();
  await until(() => visible('#transferConflict'), '已有草稿时应提示冲突');
  check(text('#transferConflictText').includes('账本里的名字'), '冲突提示应展示已有草稿书名');
  await api('writing-drafts/opening', 'POST', { openingMode: 'ai', aiRequirement: '第二个窗口刚写的创作要求' });
  q('#transferForceBtn').click();
  await until(() => text('#transferConflictText').includes('第二个窗口刚写的创作要求'), '核对期间的新要求需二次确认');
  check(!visible('#transferSuccess') && (await api('writing-drafts/opening')).draft.aiRequirement === '第二个窗口刚写的创作要求',
    '旧确认没有覆盖最新开篇');
  q('#transferForceBtn').click();
  await until(() => visible('#transferSuccess'), '确认覆盖后应成功');
  q('#transferCloseBtn').click();

  // ── 7. 档案与流水 ──
  q('#workbench').scrollIntoView({ block: 'start', behavior: 'instant' });
  q('#tab-history').click();
  const atTabStart = () => Math.abs(q('#tabBar').getBoundingClientRect().top) <= 1 &&
    q('#panel-history').getBoundingClientRect().top >= q('#tabBar').getBoundingClientRect().bottom;
  check(atTabStart(), '从题目切到档案时应保持标签吸顶');
  await until(() => qa('#growthStats .stat-card').length >= 5, '成长总览应展示');
  await tick();
  check(atTabStart(), '档案数据到达后不得跟随页脚滚动');
  for (const [width, height] of [[320, 568], [667, 375], [667, 620], [667, 375], [844, 390], [390, 844]]) {
    await rotate(width, height);
    await until(() => atTabStart() && Math.abs(q('#practiceApp').getBoundingClientRect().top) <= 1,
      '转屏后档案内容须与吸顶栏保持对齐');
  }
  await until(() => text('#dimensionChart').includes('衔接'), '五维均分图应展示');
  check(qa('#trendList .trend-row').length >= 2, '近期趋势应展示两稿');
  check(Boolean(q('#weaknessPracticeBtn')), '应提供针对薄弱项出题入口');
  check(visible('#historyRecords') && !visible('#historyReport'), '窄屏优先显示练笔记录');
  q('#showGrowth').click();
  check(visible('#historyReport') && !visible('#historyRecords') && doc().activeElement === q('#growthTitle'), '窄屏可切到报告');
  q('#returnHistory').click();
  check(doc().activeElement === q('#historyTitle') && visible('#historyRecords'), '回到档案标题');
  q('#historyFilter').value = 'transferred';
  q('#historyFilter').dispatchEvent(new Event('change'));
  await until(() => q('#historyList').getAttribute('aria-busy') === 'false', '筛选转入开篇的记录');
  check(qa('#historyList .history-row').every(row => row.querySelector('.status-transferred')), '筛选状态准确');
  q('#historyFilter').value = '';
  q('#historyFilter').dispatchEvent(new Event('change'));
  await until(() => q('#historyList').getAttribute('aria-busy') === 'false' && visible('#historyList .history-row'), '恢复全部记录');
  const selectedRecord = () => qa('#historyList .history-row').find(row => row.dataset.promptId === firstPrompt);
  const currentDraft = q('#draftEditor').value;
  selectedRecord().click();
  check(visible('#panel-write') && visible('#workbench') && doc().activeElement === q('#workbench'),
    '从档案重开当前题也应切换到写作分区并将焦点移到题面');
  check(q('#draftEditor').value === currentDraft && text('#promptBackBtn').includes('返回档案'), '原稿保持不变，可返回档案');
  q('#promptBackBtn').click();
  check(visible('#panel-history') && doc().activeElement === selectedRecord(), '返回档案时恢复原记录的键盘焦点');
  const beforeLedger = doc();
  q('#tab-ledger').click();
  await until(() => visible('#panel-ledger') && q('#tab-ledger').getAttribute('aria-selected') === 'true',
    '用页内标签进入墨滴流水');
  check(doc() === beforeLedger && q('#draftEditor').value === currentDraft && !q('.cf-index[open]'),
    '切换分区时保留当前页面和草稿，不打开书房');
  await until(() => qa('#ledgerList li').length >= 2, '墨滴流水应有记录');
  check(visible('.home-brand-mark.cf-comma') && !visible('.editor-label .cf-comma'), '切换至流水时逗号回到页首');
  const lastBalance = () => Number(text('#ledgerList .ledger-balance').replace(/[^\d]/g, ''));
  check(lastBalance() === ink(), '从空流水去练笔获得奖励后首条记录应反映新余额');

  // ── 8. 墨滴商城：解锁限定皮肤并跨页同步 ──
  q('#tab-store').click();
  await until(() => storeBalance() === ink() && ink() > 3000, '已浏览的商城应反映练笔后的新余额');
  await until(() => qa('#themeStore .perk-card').length === 6, '应展示 2 套内置 + 4 套限定皮肤');
  const unlockTheme = buttonByText(q('#themeStore .perk-card[data-perk-key="celadon"]'), '解锁');
  unlockTheme.focus();
  const balanceBefore = storeBalance();
  unlockTheme.click();
  await until(() => q('#confirmDialog').open, '确认扣除前可以取消');
  q('#confirmCancelBtn').click();
  check(!q('#confirmDialog').open && storeBalance() === balanceBefore && doc().activeElement === unlockTheme, '取消解锁后余额不变，焦点回到商品');
  unlockTheme.click();
  await until(() => q('#confirmDialog').open, '解锁应弹出确认');
  q('#confirmOkBtn').click();
  await until(() => !q('#confirmDialog').open, '确认后弹窗应关闭');
  await until(() => buttonByText(q('#themeStore .perk-card[data-perk-key="celadon"]'), '立即应用'), '解锁后应可应用');
  const applyTheme = buttonByText(q('#themeStore .perk-card[data-perk-key="celadon"]'), '立即应用');
  check(doc().activeElement === applyTheme && storeBalance() < balanceBefore, '解锁后回到原商品的新按钮');
  applyTheme.click();
  await until(() => theme() === 'celadon', '应即时换肤');
  check(doc().documentElement.scrollWidth <= 390, '换肤后不应横向溢出');
  q('#tab-ledger').click();
  await until(() => lastBalance() === ink() && visible('#ledgerList li:first-child .is-minus'), '解锁后流水应显示本次支出');
  await load('shelf.html', '#projectsPanel', 390, 844);
  check(doc().URL === location.origin + '/wf.html', '已登录作者从旧书架地址进入作品大厅');
  await until(() => theme() === 'celadon', '作品大厅应同步限定皮肤');
  checkNavigation();
  check(getComputedStyle(q('.home-brand')).textDecorationLine === 'none', '切换主题后主页入口保持无下划线样式');
  await load('practice.html#history', '#historyList .history-row', 390, 844);
  check(theme() === 'celadon', '返回练笔工坊应保持皮肤');
  selectedRecord().click();
  await until(() => visible('#draftEditor') && visible('.ink-rule'), '直接打开档案中的题目');
  const storedPrompt = (await api('practice/prompts/' + firstPrompt)).prompt;
  check(homeRequests() === 0 && !visible('#dailySection') && text('.ink-rule').includes('×' + storedPrompt.inkMultiplier)
    && text('.ink-rule').includes('满分可得 ' + storedPrompt.maxInk + ' 墨滴'), '未加载今日题目也能按原题难度显示准确倍率和满分');
  q('#promptBackBtn').click();
  await until(() => visible('#showGrowth'), '手机可从档案进入成长报告');
  q('#showGrowth').click();
  await until(() => visible('#weaknessPracticeBtn'), '回到档案后可以针对薄弱项练习');
  q('#weaknessPracticeBtn').click();
  await until(() => visible('#customSkill') && text('#customStatus').includes('预选'), '题库首次加载后自动完成专项预选');
  check(doc().activeElement === q('#customSkill') && homeRequests() === 1, '专项选择焦点和题库请求次数正常');
  await load('practice.html?fromArchive=1#history', '#historyList .history-row', 390, 844);
  selectedRecord().click();
  await until(() => visible('#draftEditor'), '从新页面直接进入旧题');
  q('#draftEditor').scrollIntoView({ block: 'center', behavior: 'instant' });
  q('#tab-write').click();
  await until(() => visible('#dailyList .prompt-link'), '从旧题切到今日选题');
  await tick();
  const dailyTop = q('#dailySection').getBoundingClientRect().top;
  check(dailyTop >= q('#tabBar').getBoundingClientRect().bottom - 1 && dailyTop < 100,
    '从旧题点击今日练笔要对齐题库起点 ' + [dailyTop, q('#tabBar').getBoundingClientRect().bottom, doc().activeElement.id, q('#workbench').getBoundingClientRect().top]);

  // ── 9. 解锁并佩戴限定称号与名片装扮 ──
  q('#tab-store').click();
  q('#store-titles').click();
  await until(() => qa('#titleStore .perk-card').length === 5, '应展示 5 档限定称号');
  check(visible('#shop-titles') && !visible('#shop-themes') && q('#store-titles').tabIndex === 0, '加载中切换分类，响应后独立显示称号');
  buttonByText(q('#titleStore .perk-card[data-perk-key="title_ink_apprentice"]'), '解锁').click();
  await until(() => q('#confirmDialog').open, '称号解锁应确认');
  q('#confirmOkBtn').click();
  await until(() => !q('#confirmDialog').open, '确认后弹窗应关闭');
  await until(() => buttonByText(q('#titleStore .perk-card[data-perk-key="title_ink_apprentice"]'), '佩戴'), '解锁后应可佩戴');
  buttonByText(q('#titleStore .perk-card[data-perk-key="title_ink_apprentice"]'), '佩戴').click();
  await until(() => visible('#titleStore .perk-card[data-perk-key="title_ink_apprentice"] .perk-state'), '应显示佩戴中');
  q('#store-cards').click();
  check(!visible('#shop-titles') && visible('#shop-cards'), '名片分类独立显示');
  await until(() => qa('#namecardStore .perk-card').length === 3, '应展示 3 款名片装扮');
  buttonByText(q('#namecardStore .perk-card[data-perk-key="card_vermilion_seal"]'), '解锁').click();
  await until(() => q('#confirmDialog').open, '名片解锁应确认');
  q('#confirmOkBtn').click();
  await until(() => !q('#confirmDialog').open, '确认后弹窗应关闭');
  await until(() => buttonByText(q('#namecardStore .perk-card[data-perk-key="card_vermilion_seal"]'), '佩戴'), '名片解锁后应可佩戴');
  buttonByText(q('#namecardStore .perk-card[data-perk-key="card_vermilion_seal"]'), '佩戴').click();
  await until(() => visible('#namecardStore .perk-card[data-perk-key="card_vermilion_seal"] .perk-state'), '名片应显示佩戴中');
  const me = await api('auth/me');
  check(me.preferences && me.preferences.equippedPracticeTitleKey === 'title_ink_apprentice', '称号应同步到账号');
  check(me.preferences && me.preferences.equippedNamecardKey === 'card_vermilion_seal', '名片应同步到账号');
  check(me.preferences && me.preferences.activeTheme === 'celadon', '主题应同步到账号');

  // ── 10. 流浪小说：双称号并列 + 墨滴置顶 ──
  const novel = await api('projects', 'POST', { name: '练笔转来的开篇', openingMode: 'manual', openingText: LONG_OPENING });
  q('#store-boost').click();
  check(qa('#boostTiers button:disabled').length === 2, '未选择作品前不可助力');
  q('#boostProject').click();
  q('#boostScope [data-scope="mine"]').click();
  type('#boostQuery', '练笔转来');
  await until(() => visible('#boostChoices .boost-choice') && qa('#boostChoices button').length === 1, '搜索我的连载');
  check(q('#boostChoices button').dataset.projectId === novel.projectId, '按书名找到对应作品');
  const beforeSelection = ink();
  q('#boostChoices button').click();
  check(text('#boostSelected').includes('练笔转来的开篇') && !q('#boostPicker').open &&
    !q('#confirmDialog').open && doc().activeElement === q('#boostProject'), '点作品仅选择，关闭选书并回到所选作品');
  q('#boostTiers button').click();
  check(q('#confirmDialog').open && text('#confirmText').includes('练笔转来的开篇') &&
    text('#confirmText').includes(account.username), '置顶确认显示书名和发起人');
  q('#confirmCancelBtn').click();
  check(ink() === beforeSelection && !(await api('projects/' + novel.projectId)).project.activeBoost, '取消置顶不扣费、不写入');
  const awards = await api('writing-awards/me');
  const unlocked = (awards.awards || []).find(item => item.unlocked);
  check(unlocked, '发布长文后应解锁写作勋章');
  await api('writing-awards/equip', 'POST', { awardKey: unlocked.key });
  await load('wf.html?project=' + novel.projectId, '.js-reader', 390, 844);
  await until(() => qa('#projectDetail .practice-title-pill').length > 0, '段落头应展示墨滴限定称号');
  check(qa('#projectDetail .award-pill').length > 0, '段落头应同时展示写作勋章');
  check(doc().documentElement.scrollWidth <= 390, '双称号并列不应横向溢出');
  await until(() => visible('.js-story-more'), '作品详情应保留更多操作');
  check(!visible('.js-boost-project'), '置顶默认收在更多操作里');
  q('.js-story-more').click();
  await until(() => visible('.js-boost-project'), '展开后连载中作品应提供墨滴置顶按钮');
  q('.js-boost-project').click();
  await until(() => q('#boostDialog') && q('#boostDialog').open, '置顶弹窗应打开');
  await until(() => qa('#boostTierGrid [data-boost-tier]').length === 2, '应展示两档置顶时长');
  q('#boostTierGrid [data-boost-tier="boost_24h"]').click();
  await until(() => !q('#confirmBoostBtn').disabled, '选择档位后应可确认');
  q('#confirmBoostBtn').click();
  await until(() => !q('#boostDialog').open, '置顶成功后弹窗应关闭');
  await until(() => qa('.boost-badge').length > 0 || visible('.boost-banner.active'), '作品应显示限时置顶状态');

  // ── 11. 段落文房赠礼 ──
  await api('auth/logout', 'POST', {});
  await api('auth/login', 'POST', other);
  const otherNovel = await api('projects', 'POST', { name: '别人的连载', openingMode: 'manual', openingText: '这是一段由另一位作者写下的开篇，足够让页面渲染出段落操作区。' });
  await api('auth/logout', 'POST', {});
  await api('auth/login', 'POST', account);
  await load('wf.html?project=' + otherNovel.projectId, '.js-gift-line', 390, 844);
  q('.entry-notices[open]:not(.session-guard) [data-later]')?.click();
  const giftButton = q('.js-gift-line');
  check(giftButton, '非本人段落应提供赠礼按钮');
  const beforeGift = await api('ink/ledger?limit=1');
  giftButton.click();
  await until(() => q('#giftSendDialog') && q('#giftSendDialog').open, '赠礼弹窗应打开');
  await until(() => qa('#giftOptions [data-gift-key]').length === 4, '应展示四档文房礼物');
  await until(() => !q('#confirmGiftSend').disabled, '默认选中礼物后应可赠送');
  type('#giftMessage', '这一段写得真好。');
  const giftWindow = frame.contentWindow;
  const send = giftWindow.fetch.bind(giftWindow);
  let sent = 0;
  giftWindow.fetch = async (url, init) => {
    const response = await send(url, init);
    if (init?.method === 'POST' && String(url).endsWith('/gifts') && response.ok) {
      sent++;
      return new giftWindow.Response('{}', { headers: { 'Content-Type': 'application/json' } });
    }
    return response;
  };
  q('#confirmGiftSend').click();
  await until(() => text('#confirmGiftSend') === '再送一份', '丢回执后应自动核对赠礼');
  check(sent === 1 && text('#giftSendStatus').includes('已送达') && visible('#giftLedger'), '核对回执不应再次送礼');
  const receipt = await api('continuations/' + giftButton.dataset.lineId + '/gifts');
  const afterGift = await api('ink/ledger?limit=1');
  check(receipt.items.length === 1 && receipt.items[0].message === '这一段写得真好。' &&
    afterGift.total === beforeGift.total + 1 && afterGift.items[0].kind === 'gift_sent' &&
    afterGift.inkBalance === beforeGift.inkBalance - receipt.items[0].costInk, '回读赠礼与流水，只应产生一笔扣款');
  giftWindow.fetch = send;
  q('#giftSendDialog').close();
  await until(() => qa('.gift-summary').length > 0, '段落应显示礼物汇总条');
  check(text('.gift-summary').includes('墨'), '礼物汇总应展示礼物徽记');

  // ── 12. 桌面视口无横向溢出 ──
  await load('wf.html', '#projectsPanel', 1440, 900);
  checkNavigation();
  await load('practice.html', '#tabBar', 1440, 900);
  check(qa('#tabBar .tab').length === 4, '桌面应有四个主标签');
  await until(() => daily(2) && visible('#gradeQuota'), '桌面题库和批改余量就绪');
  const third = daily(2).parentElement.dataset.promptId;
  const otherGrade = await api('practice/prompts/' + third + '/submit', 'POST', { content: DRAFT_ONE });
  daily(2).click();
  await until(() => visible('#reportBlock'), '打开另一页已评的题目');
  await until(aligned, '宽屏打开题面后保持标题在导航下方');
  const passage = q('#workbenchPrompt').getBoundingClientRect();
  const editor = q('#editorBlock').getBoundingClientRect();
  const report = q('#reportBlock').getBoundingClientRect();
  check(!visible('#jumpToDraft') && !visible('#reviewPrompt') && passage.right < editor.left &&
    q('#submitBtn').getBoundingClientRect().bottom <= frame.contentWindow.innerHeight &&
    report.left <= passage.left && report.right >= editor.right && report.top >= Math.max(editor.bottom, passage.bottom),
    '宽屏左题右稿，当屏可提交，报告在两栏下方独占一行');
  check(daily(2).textContent.includes('已评') && text('#dailyProgress').includes('2 / 3') &&
    text('#gradeQuota').includes((otherGrade.dailyAiUsage.gradesLimit - otherGrade.dailyAiUsage.gradesUsed) + ' 次'),
    '再次打开后题卡、已练题数、批改余量和报告应一致');
  q('.entry-notices[open]:not(.session-guard) [data-later]')?.click();
  for (const target of ['#reportBlock', '#reportBody .suggestion-item', '#reportActions']) {
    q(target).scrollIntoView({ block: 'start', behavior: 'instant' });
    await tick();
    const bounds = q('#reportBlock').getBoundingClientRect();
    check(bounds.top <= 65 && q('#editorBlock').getBoundingClientRect().bottom <= bounds.top,
      '滚动阅读批改时正文不得遮挡报告 ' + target);
  }
  q('#reviseBtn').click();
  await until(() => doc().activeElement === q('#draftEditor') && editorInView(), '宽屏从报告回到正文修订');
  type('#draftEditor', DRAFT_TWO);
  q('#submitBtn').click();
  await until(() => text('#reportBody .score-value') === '88' &&
    Math.abs(q('#reportBlock').getBoundingClientRect().top - 64) <= 1, '复评完成后自动滚到报告');
  check(q('#editorBlock').getBoundingClientRect().bottom <= q('#tabBar').getBoundingClientRect().bottom,
    '复评完成后正文应离开报告阅读区');
  await load('wf.html?project=' + novel.projectId, '.js-reader', 1440, 900);
  await until(() => qa('#projectDetail .practice-title-pill').length > 0, '桌面应展示双称号');

  // 关闭原标签页后，只能找回本账号待确认的稿件，用户核对前不得覆盖云端。
  await load('practice.html', '#customList .prompt-link', 390, 844);
  const promptId = q('#customList .prompt-card').dataset.promptId;
  q('#customList .prompt-link').click();
  await until(() => visible('#draftEditor'), '打开自选题');
  const draftBefore = (await api('practice/prompts/' + promptId)).session.draftContent;
  const offline = frame.contentWindow.fetch.bind(frame.contentWindow);
  frame.contentWindow.fetch = (url, init) => String(url).endsWith('/draft') && init?.method === 'PUT'
    ? Promise.resolve(new Response('{}', { status: 503 })) : offline(url, init);
  type('#draftEditor', '断线时写下的段落');
  q('#saveDraftBtn').click();
  await until(() => text('#saveDraftBtn') === '重试保存' && visible('#copyDraftBtn'), '保存失败应提供重试和复制');
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith('wf_practice_draft_v1:')) sessionStorage.removeItem(key);
  }
  await load('practice.html', '#draftRecovery button', 390, 844);
  q('#draftRecovery button').click();
  await until(() => visible('#compareDraftBtn'), '重开后应核对未同步的正文');
  check((await api('practice/prompts/' + promptId)).session.draftContent === draftBefore, '用户选择前不应写回');
  q('#compareDraftBtn').click();
  check(text('#deviceDraftText') === '断线时写下的段落', '未找回本机稿');
  q('#chooseDeviceDraft').click();
  await until(() => text('#draftStatus').includes('草稿已保存'), '采用本机稿后应同步');
  check((await api('practice/prompts/' + promptId)).session.draftContent === '断线时写下的段落' &&
    !Object.keys(localStorage).some(key => key.startsWith('wf_practice_recovery_v1:')), '同步后应清除对应的副本');

  // 送礼测试会产生未读提醒。先退出原生对话框，浏览器才能把焦点交给流水。
  q('.entry-notices[open]:not(.session-guard) [data-later]')?.click();
  await fetch('/add-ink/40', { method: 'POST' });
  q('#tab-ledger').click();
  const receipts = () => qa('#ledgerList .ledger-row').map(row => row.dataset.ledgerId);
  await until(() => receipts().length === 20, '打开流水第一页');
  const firstReceipt = q('#ledgerList .ledger-row');
  const balance = ink();
  await fetch('/add-ink/1', { method: 'POST' });
  q('#ledgerMoreBtn').click();
  await until(() => receipts().length === 40, '同秒插入后继续读取');
  check(new Set(receipts()).size === 40 && ink() === balance + 1 && visible('#ledgerLatestBtn'), '翻页重复、未提示新记录或余额未更新');
  check(q('#ledgerList .ledger-row') === firstReceipt && doc().activeElement === qa('#ledgerList .ledger-row')[20],
    '追加一页保留原行，焦点落到新加载的第一笔');
  q('#ledgerLatestBtn').click();
  await until(() => receipts()[0] === 'receipt41' && receipts().length === 20 && !visible('#ledgerLatestBtn'), '按需刷新到第一笔');
  const currentBalance = ink();
  const spending = await api('ink/ledger?direction=expense&limit=20');
  check(spending.items.length > 0 && spending.items.every(item => item.delta < 0), '测试账号应有可核验的历史支出');
  const ledgerWindow = frame.contentWindow;
  const readLedger = ledgerWindow.fetch.bind(ledgerWindow);
  let releaseIncome;
  ledgerWindow.fetch = (url, init) => {
    if (!String(url).includes('direction=income')) return readLedger(url, init);
    return new Promise(resolve => {
      releaseIncome = () => resolve(new ledgerWindow.Response(JSON.stringify({
        items: [{ id: 'stale', delta: 1 }], inkBalance: 999999, total: 1
      })));
    });
  };
  directionButton('income').click();
  await until(() => releaseIncome, '延迟收入回执');
  directionButton('expense').click();
  await until(() => receipts().length === spending.items.length, '支出记录可从第一页之外找回');
  releaseIncome();
  ledgerWindow.fetch = readLedger;
  await tick();
  check(receipts().join() === spending.items.map(item => item.id).join() && ink() === currentBalance &&
    directionButton('expense').getAttribute('aria-pressed') === 'true', '收入迟到不得替换支出记录、筛选和余额');
  q('#tab-history').click();
  q('#tab-ledger').click();
  check(directionButton('expense').getAttribute('aria-pressed') === 'true', '返回流水保留筛选');
  directionButton('income').click();
  await until(() => receipts()[0] === 'receipt41', '切换收入须重置分页起点');
  q('#ledgerMoreBtn').click();
  await until(() => receipts().length === 40, '继续加载收入');
  const income = await api('ink/ledger?direction=income&limit=40');
  check(receipts().join() === income.items.map(item => item.id).join() && qa('#ledgerList .is-plus').length === 40,
    '按全部收入翻页，核对真实流水顺序');
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-practice-ui-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  let server, apiServer, chrome, exited, timer;
  try {
    runMigrations(db);
    const account = { username: 'practice_ui', password: crypto.randomUUID() };
    const other = { username: 'practice_other', password: crypto.randomUUID() };
    const stamp = new Date().toISOString();
    const insertUser = db.prepare("INSERT INTO users (id,username,password_hash,role,created_at) VALUES (?,?,?,'user',?)");
    insertUser.run('practice_ui_id', account.username, bcrypt.hashSync(account.password, 4), stamp);
    insertUser.run('practice_other_id', other.username, bcrypt.hashSync(other.password, 4), stamp);
    db.prepare('INSERT INTO ink_accounts (user_id, balance, total_earned, total_spent, updated_at) VALUES (?, ?, ?, 0, ?)')
      .run('practice_ui_id', 3000, 3000, stamp);

    const app = express();
    let receipt = 0;
    app.post('/add-ink/:count', (req, res) => {
      const insert = db.prepare(`INSERT INTO ink_ledger (id,user_id,delta,balance_after,kind,created_at)
        SELECT ?,user_id,1,balance,'admin_adjust','2030-01-01 00:00:00' FROM ink_accounts WHERE user_id='practice_ui_id'`);
      for (let i = 0; i < Math.min(40, Number(req.params.count)); i++) {
        db.prepare("UPDATE ink_accounts SET balance=balance+1,total_earned=total_earned+1 WHERE user_id='practice_ui_id'").run();
        insert.run('receipt' + (++receipt));
      }
      res.sendStatus(204);
    });
    // 和线上一样让浏览器实际执行跨源预检，避免同源测试漏掉草稿 PUT 被拦截。
    app.get('/local.js', (_, res) => res.type('js').send(
      'window.WF_API_BASE = "http://127.0.0.1:' + apiServer.address().port + '";'));
    for (const name of ['index', 'shelf', 'wf', 'life', 'worldbook', 'practice']) {
      const html = fs.readFileSync(path.join(root, name + '.html'), 'utf8');
      app.get('/' + name + '.html', (_, res) => res.type('html').send(html.replace('<head>', '<head><script src="/local.js"></script>')));
    }
    app.get(/^\/(?:site-[a-z-]+|comma-[a-z-]+|journey|home|wf|life|worldbook|practice|scroll-hint)\.(?:css|js)$|^\/school-of-athens-(?:(?:bg|home)(?:-mobile)?\.jpg|bg-(?:1366|mobile)\.webp)$/, (req, res) => res.sendFile(root + req.path));
    app.get('/docs/brand/marks/wf-comma.woff2', (_, res) => res.sendFile(path.join(root, 'docs/brand/marks/wf-comma.woff2')));
    app.get(/^\/docs\/brand\/(?:marks|covers)\/[a-z-]+\.svg$/, (req, res) => res.sendFile(root + req.path));
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    app.post('/result', express.json(), (req, res) => { res.sendStatus(200); finish(req.body); });
    app.get('/test', (_, res) => res.type('html').send('<!doctype html><meta charset="utf-8"><body><script>\n'
      + '(' + exercise.toString() + ')(' + JSON.stringify(account) + ', ' + JSON.stringify(other) + ', ' + JSON.stringify({ PASSAGE, DRAFT_ONE, DRAFT_TWO, LONG_OPENING }) + ')'
      + '.then(() => ({ ok: true }), e => ({ error: e.stack }))'
      + '.then(result => fetch("/result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(result) }))\n'
      + '</script>'));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const apiApp = createApp({ db, siteRoot: root, aiProvider, requireRegisterEmail: false, requireEmailBinding: false,
      corsOrigin: 'http://127.0.0.1:' + server.address().port });
    app.use(apiApp);
    apiServer = apiApp.listen(0, '127.0.0.1');
    await once(apiServer, 'listening');
    const bin = process.env.CHROME_BIN || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
    chrome = spawn(bin, ['--headless', '--disable-background-networking', '--no-first-run', '--window-size=1440,1000',
      '--user-data-dir=' + dir + '/profile', 'http://127.0.0.1:' + server.address().port + '/test'], { stdio: 'ignore' });
    exited = once(chrome, 'exit');
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Chrome 测试超时')), 90000); });
    const result = await Promise.race([done, timeout, exited.then(() => { throw Error('Chrome 提前退出'); })]);
    if (!result.ok) throw Error(result.error);
    console.log('practice UI browser test passed (390px + 1440px)');
  } finally {
    clearTimeout(timer);
    if (chrome?.pid && chrome.exitCode === null) { chrome.kill(); await exited; }
    for (const listener of [server, apiServer]) {
      if (listener) { listener.closeAllConnections(); await new Promise(resolve => listener.close(resolve)); }
    }
    db.close();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* 临时目录清理失败不影响结论 */ }
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
