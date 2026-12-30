'use strict';

// node scripts/test-site-ui.js — same-origin pages and API with a disposable browser profile and SQLite database.
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { openDatabase, runMigrations } = require('../aliyun-backend/db');
const { createApp } = require('../aliyun-backend/wf-app');
const { beijingDateKey, formatBeijingTime } = require('../aliyun-backend/wf-shared');
const { hashAuthToken } = require('../aliyun-backend/email-auth');

async function exercise(today, admin) {
  const check = (value, label) => { if (!value) throw Error(label); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 25));
  const frame = document.body.appendChild(document.createElement('iframe'));
  frame.width = 360;
  frame.height = 740;
  const doc = () => frame.contentDocument;
  const q = selector => doc().querySelector(selector);
  const visible = selector => Boolean(q(selector)?.getClientRects().length);
  const theme = () => doc().documentElement.dataset.appearance;
  async function until(test, label) {
    const end = performance.now() + 6000;
    while (!test()) {
      if (performance.now() > end) throw Error(label);
      await tick();
    }
  }
  const calls = name => frame.contentWindow.performance.getEntriesByType('resource')
    .filter(entry => new URL(entry.name).pathname === '/wf/api/' + name).length;
  const hold = name => fetch('/hold/' + name, { method: 'POST' });
  function checkMasthead() {
    const header = q('.home-header').getBoundingClientRect();
    const label = frame.width + '×' + frame.height;
    let right = header.left;
    for (const node of doc().querySelectorAll('.home-header a, .home-header button')) {
      if (!node.offsetHeight) continue;
      const rect = node.getBoundingClientRect();
      const name = label + ' ' + (node.id || node.className || node.textContent);
      check(node.offsetHeight >= 44 && node.offsetWidth >= 44, name + ' 页头触控范围过小 ' + node.offsetWidth + ' × ' + node.offsetHeight);
      check(rect.left >= right - 1 && rect.right <= header.right + 1, name + ' 页头入口重叠或横向溢出');
      right = rect.right;
    }
    const nav = [...doc().querySelectorAll('.home-header .journey-nav a')];
    check(nav.length === 2 && nav[0].textContent === '主页' && nav[0].href === location.origin + '/home.html' &&
      nav[1].textContent === '书房' && nav[1].href === location.origin + '/study.html' &&
      nav.every(link => link.offsetHeight) && !q('.cf-book, .cf-jump, .cf-map, .cf-switch, .home-nav, dialog.cf-index'),
      label + ' 主页与书房常驻且没有第二套导航');
    check(q('.home-brand').href === location.origin + '/' && q('.home-brand').textContent.trim() === '编辑精选',
      label + ' 逗号和编辑精选使用同一链接');
    if (frame.width >= 480 && frame.height <= 500) check(header.height <= 56, label + ' 横屏页头保持单行 ' + header.height);
  }
  const studyLink = '.journey-nav a[href$="study.html"]';
  const inDrafts = '#studyDesk [data-list="drafts"][aria-pressed="true"]';
  async function openStudy() {
    q(studyLink).click();
    await until(() => visible(inDrafts) && doc().URL.endsWith('/study.html'), '从页头直接进入书房在写目录');
  }
  async function loadSection(name, ready, guest = true) {
    await new Promise(resolve => { frame.onload = resolve; frame.src = '/' + name + '.html'; });
    await until(() => {
      const owner = frame.contentWindow.WF_SITE_CONFIG?.currentAccount();
      return visible(ready) && owner && (owner === 'guest') === guest;
    }, '可以直接进入 ' + name);
    check(doc().URL.endsWith('/' + name + '.html') &&
      !q('meta[name="wf-local"], .cf-local') && calls('auth/me') === 1, name + ' 直读正式模板且只确认一次会话');
    await checkCommaTypeface(name);
  }
  function checkEntry(surface) {
    const media = query => frame.contentWindow.matchMedia(query).matches;
    const reduced = media('(prefers-reduced-motion: reduce)');
    const mobile = media('(max-width: 720px), (pointer: coarse)');
    for (const [selector, name] of [['main', 'wfPageIn'], [surface, 'wfCardUp']]) {
      const style = getComputedStyle(q(selector));
      check(style.animationName === (reduced ? 'none' : name), selector + ' 应使用全站入场动效');
      if (!reduced) {
        check(style.animationDuration === (mobile ? '0.26s' : '0.32s'), selector + ' 应使用对应屏幕的动效时长');
        check(style.animationFillMode === 'none', selector + ' 动画结束后不能保留定位上下文');
      }
    }
  }
  async function checkCommaTypeface(url) {
    const family = 'WF Comma';
    const source = '我写，故我在。Ink, paper, 1,234。';
    const faces = await doc().fonts.load('400 24px "WF Comma"', source);
    check(faces.length === 1 && faces[0].status === 'loaded', url + ' 逗号字体未加载');
    check((await doc().fonts.load('400 24px "WF Comma"', '故事、正文。abc123')).length === 0,
      url + ' 标点专字不能覆盖正文或顿号');
    const usesMark = (node, pseudo) => getComputedStyle(node, pseudo).fontFamily.split(',')[0].replace(/["']/g, '') === family;
    // Check the computed stack after each workspace's own CSS and markup have loaded.
    for (const node of doc().body.querySelectorAll('*:not(script,style,svg,svg *)')) {
      if (![...node.childNodes].some(child => child.nodeType === 3 && /[，,﹐︐]/.test(child.nodeValue)) &&
          !node.matches('input:not([type]),input[type=text],textarea,[contenteditable=true],.wfai-root,select')) continue;
      check(usesMark(node), url + ' 标点字体漏用 ' + node.tagName + '#' + node.id + '.' + node.className);
      if (node.placeholder) check(usesMark(node, '::placeholder'), url + ' 占位符漏用标点字体 ' + node.id);
    }
    const input = doc().createElement('textarea');
    input.value = source;
    doc().body.append(input);
    const index = source.indexOf('，');
    input.setSelectionRange(index, index + 1);
    check(usesMark(input) && input.value === source && input.value.slice(input.selectionStart, input.selectionEnd) === '，',
      url + ' 逗号选区或原文有误');
    input.remove();
  }
  async function load(url, ready) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error(url + ' 未触发页面加载')), 7000);
      frame.onload = () => { clearTimeout(timer); resolve(); };
      // 登录回跳后再次测试相同分区时，重复设置含 # 的地址只会定位锚点。
      if (frame.contentWindow.location.href === location.origin + '/' + url) frame.contentWindow.location.reload();
      else frame.src = '/' + url;
    });
    await until(() => visible(ready), url + ' ' + ready + ' 未就绪');
    await tick();
    check(doc().documentElement.scrollWidth <= Number(frame.width), url + ' 横向溢出');
    checkEntry('.writing-banner, .writing-page-banner');
    await checkCommaTypeface(url);
    check(calls('auth/me') === 1, url + ' 登录状态应只查一次');
  }
  async function post(route, data) {
    const response = await fetch('/wf/api/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    check(response.ok, route + ' 请求失败');
    return response.json();
  }

  // Exercise inline feedback and native constraints. No email, account or session changes.
  await load('wf.html?login=1', '#loginForm');
  const authWindow = frame.contentWindow;
  let mailRequests = 0;
  authWindow.api = async (path, options) => {
    if (path === '/auth/config') return { ok: true, requireRegisterEmail: true };
    if (path === '/auth/captcha') return { captchaId: 'test-image', svgDataUrl: q('#bindCaptchaImg').src };
    if (path === '/auth/email/send-code') {
      check(options.body.captchaId && options.body.captchaAnswer, '请求发信需要图形码');
      mailRequests++;
      return { ok: true, cooldownSeconds: 60 };
    }
    throw Error('意外的表单请求');
  };
  const enterField = (field, value) => {
    field.value = value;
    field.dispatchEvent(new authWindow.Event('input', { bubbles: true }));
  };
  const hasIssue = field => {
    const issue = doc().getElementById(field.id + 'Issue');
    return field.getAttribute('aria-invalid') === 'true' && issue?.getAttribute('role') === 'alert' &&
      issue.textContent && field.getAttribute('aria-describedby').split(' ')[0] === issue.id;
  };
  q('#doLogin').click();
  check(hasIssue(q('#loginUser')) && doc().activeElement === q('#loginUser') &&
    !hasIssue(q('#loginPass')), '先引导修正第一项，不一次播报多个问题');
  enterField(q('#loginUser'), '本地测试');
  q('#doLogin').click();
  check(!hasIssue(q('#loginUser')) && hasIssue(q('#loginPass')), '账号输入后再提示填写密码');
  for (const kind of ['reg', 'reset', 'bind']) {
    if (kind === 'reg') {
      await authWindow.showAuthPanel(true);
      const original = [frame.width, frame.height];
      for (const [width, height] of [[320, 568], [360, 640], [390, 844]]) {
        frame.width = width;
        frame.height = height;
        await until(() => authWindow.innerWidth === width && authWindow.innerHeight === height, '切换注册屏幕');
        await tick();
        const bottom = q('#doRegister').getBoundingClientRect().bottom;
        const captcha = q('#regCaptchaImg').getBoundingClientRect();
        const input = q('#regCaptchaAnswer').getBoundingClientRect();
        const refresh = q('#btnRefreshRegCaptcha').getBoundingClientRect();
        check(bottom <= height && input.width >= 92 && input.height >= 44 && Math.abs(input.top - captcha.top) <= 4 &&
          captcha.right <= refresh.left && refresh.right <= input.left && refresh.width >= 44 &&
          doc().documentElement.scrollWidth <= width, width + ' 注册首屏保留图形码、换图和提交按钮 ' + [bottom,input.width]);
      }
      [frame.width, frame.height] = original;
      q('#regUser').value = '界面测试';
      q('#regPass').value = crypto.randomUUID();
    } else if (kind === 'reset') {
      await authWindow.showAuthPanel(false);
      q('#btnShowReset').click();
      q('#resetNewPass').value = crypto.randomUUID();
    } else {
      authWindow.applyMandatoryBindGate(true);
      check(visible('#btnLogout') && !visible('#btnAdmin') && !visible('#mainNav') && !visible('#authChoices'),
        '绑定时只保留退出登录，不能打开业务入口');
    }
    await tick();
    const email = q('#' + kind + 'Email'), form = email.form;
    const image = q('#' + kind + 'CaptchaAnswer');
    const code = q('#' + kind + 'EmailCode');
    const send = form.querySelector('.code-row button');
    let submissions = 0;
    form.addEventListener('submit', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      submissions++;
    }, true);
    const before = mailRequests;
    enterField(email, 'invalid');
    send.click();
    check(hasIssue(email) && doc().activeElement === email, kind + ' 邮箱错误就近提示');
    enterField(email, 'form@example.test');
    check(!hasIssue(email), kind + ' 编辑邮箱后不保留旧提示');
    send.click();
    check(mailRequests === before && doc().activeElement === image && hasIssue(image), kind + ' 发信前必须填写图形验证码');
    enterField(image, 'AB');
    send.click();
    check(mailRequests === before && hasIssue(image), kind + ' 图形码不完整时保留原图');
    enterField(image, 'TEST');
    send.focus();
    send.click();
    await tick();
    check(mailRequests === before + 1 && send.disabled && !image.value, kind + ' 发信后冷却并清空图形码');
    const notice = q('#' + kind + 'EmailNotice');
    check(notice.getAttribute('role') === 'status' && notice.textContent.includes('已发送'), kind + ' 收件反馈独立于报错');
    enterField(email, 'changed@example.test');
    check(notice.textContent.includes('修改前'), kind + ' 标明验证码对应原邮箱');
    enterField(email, 'form@example.test');
    check(notice.textContent.includes('已发送'), kind + ' 换回原邮箱时恢复发送回执');
    check(!form.checkValidity() && code.validity.valueMissing, kind + ' 邮件验证码仍为必填项');
    code.value = '12345';
    check(!code.checkValidity(), kind + ' 邮件验证码应为六位数字');
    check(hasIssue(code) && code.getAttribute('aria-describedby').endsWith(' ' + code.id + 'Hint'),
      kind + ' 纠错时仍关联收件提醒');
    enterField(code, '123456');
    check(!hasIssue(code) && code.getAttribute('aria-describedby') === code.id + 'Hint', kind + ' 修正后只保留收件提醒');
    form.requestSubmit();
    check(submissions === 1, kind + ' 收到邮件后提交无需填写第二张图形码');
    check(!image.offsetWidth && doc().activeElement === code, kind + ' 收起图形码并定位到邮件验证码');
    const now = authWindow.Date.now;
    try {
      authWindow.Date.now = () => now() + 61000;
      authWindow.dispatchEvent(new authWindow.Event('pageshow'));
    } finally {
      authWindow.Date.now = now;
    }
    check(!send.disabled && !image.offsetWidth, kind + ' 收信返回后倒计时按经过的时间恢复');
    send.click();
    await tick();
    check(mailRequests === before + 1 && image.offsetWidth && doc().activeElement === image &&
      code.value === '123456', kind + ' 重发先提供新图形码且保留已填内容');
    image.value = 'TEST';
    send.focus();
    send.click();
    await tick();
    check(mailRequests === before + 2 && code.selectionStart === 0 && code.selectionEnd === 6,
      kind + ' 重发成功后可直接输入新验证码');
  }

  await load('wf.html?login=1', '#loginForm');
  check(!visible('#registerForm') && !calls('auth/config') && !calls('auth/captcha'), '普通登录不预取注册资源');
  check(!q('script[src*="/site-gifts.js"]') && !q('#openComposerBtn').onclick,
    '未登录不加载赠礼或启动开篇编辑器');
  for (const prefix of ['reg', 'bind', 'reset']) {
    const field = q('#' + prefix + 'EmailCode');
    const hint = doc().getElementById(field.getAttribute('aria-describedby'));
    check(hint && hint === field.closest('.code-row').nextElementSibling &&
      hint.textContent.includes('验证邮件可能在垃圾箱里') && hint.textContent.includes('10 分钟'),
      prefix + ' 验证码输入处应关联垃圾箱提醒及有效期');
  }
  check(theme() === 'paper', '首次来访沿用纸色');
  q('#appearanceToggle').click();
  check(theme() === 'night', '可切换到暗夜');
  q('#appearanceToggle').click();
  check(theme() === 'paper', '切换纸色');
  const account = { username: 'site_ui', password: crypto.randomUUID() };
  q('#loginUser').value = account.username;
  q('#loginPass').value = account.password;
  q('#loginForm .password-toggle').click();
  check(q('#loginPass').type === 'text', '可主动显示密码');
  q('#showRegister').click();
  await until(() => !visible('#regEmailSection'), '测试服关闭邮箱注册时应按配置隐藏');
  q('#showLogin').click();
  check(q('#loginPass').type === 'password' && q('#loginPass').value === account.password, '切换表单重遮密码并保留输入');
  q('#btnShowReset').click();
  await until(() => calls('auth/captcha') === 1, '打开找回表单才请求验证码');
  check(visible('#resetEmailCodeHint'), '找回账号时在发送前就能看到收件提醒');
  q('#btnBackToLogin').click();
  check(doc().activeElement === q('#loginUser'), '返回登录恢复焦点');
  await post('auth/register', account);
  q('#loginForm').requestSubmit();
  await until(() => visible('#bindEmailForm'), '普通用户登录后必须先绑定邮箱');
  check(!visible('#appArea') && !visible('#btnAdmin') && !calls('projects') && !calls('messages'),
    '普通用户绑定前不加载业务数据');
  q('#bindEmail').value = 'siteui@qq.com';
  q('#bindEmailCode').value = '123456';
  q('#bindEmailForm').requestSubmit();
  await until(() => visible('#projectsPanel'), '普通用户绑定邮箱后进入工作区');
  check(calls('auth/me') === 3 && !calls('messages/unread-count'), '登录及绑定后消息与正文复用状态');
  const scopeButton = scope => q('[data-lobby-scope="' + scope + '"]');
  const scopeReady = scope => scopeButton(scope)?.getAttribute('aria-pressed') === 'true' &&
    q('#projectBriefList').getAttribute('aria-busy') === 'false';
  scopeButton('mine').click();
  await until(() => scopeReady('mine') && q('#lobbyStatus').textContent.includes('还没有参与'), '新作者的空列表说明');
  check(visible('#openComposerBtn') && !q('#myWorksStart, #plazaStartOpening, #communitySections'), '空列表保留一个写新开篇入口');
  await post('messages/mark-all-read', {});
  await post('auth/logout', {});
  await load('life.html#goals', '#authGateLoginLink');
  check(!q('script[src*="/life.js"]'), '访客不加载清单、复盘和商店');
  check(q('#authGateTitle').textContent.includes('目标'), '目标直链需要说明登录去向');
  check(q('#authGateIntro li[data-destination="goals"]').hidden &&
    q('#authGateIntro li[data-destination="review"] a').getAttribute('href') === 'wf.html?next=life.html%23review',
    '保留目标主入口，提供登录后直达复盘的链接');
  frame.contentWindow.location.hash = '#review';
  await until(() => q('#authGateTitle').textContent.includes('复盘'), '更换清单分区后更新提示');
  check(q('#authGateLoginLink').getAttribute('href') === 'wf.html?next=life.html%23review' &&
    !calls('life/tree') && !calls('life/review'), '访客保留复盘入口且不读取私人数据');
  q('#authGateLoginLink').click();
  await until(() => visible('#loginForm'), '分区直链打开登录');
  check(q('#loginDestination').textContent === '登录后返回复盘', '登录前提示将返回复盘');
  check(q('.journey-nav a').href === location.origin + '/home.html' &&
    q('main h1').textContent === '人生进度条', '从复盘登录仍显示人生进度条');
  q('#assistantToggle').click();
  await until(() => visible('.wfai-context'), '打开账号页助手');
  check(q('.wfai-context').textContent === doc().title && doc().title.includes('人生进度条'),
    '助手使用最终的模块标题');
  doc().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  q('#loginUser').value = account.username;
  q('#loginPass').value = account.password;
  q('#loginForm').requestSubmit();
  await until(() => visible('#panel-review'), '登录后仍定位到复盘');
  check(frame.contentWindow.location.hash === '#review' && calls('life/review') === 1 &&
    !calls('life/shop'), '冷启动只读取当前额外分区');
  q('.skip-link').click();
  check(doc().activeElement === q('#tab-review') && frame.contentWindow.location.hash === '#review',
    '跳到正文应聚焦当前复盘分区并保留直链');
  await load('wf.html?next=practice.html%23ledger', '#panel-ledger');
  check(frame.contentWindow.location.hash === '#ledger' && !calls('practice/home') && !calls('projects'),
    '已有登录时直接进入练笔流水，不进入小说大厅或出题');
  // 真实登录，单次脚本请求失败。恢复前不能半初始化工作区或发出业务读写。
  await fetch('/fail-workspace-once', { method: 'POST' });
  await load('practice.html#ledger', '#whoami button');
  check(!visible('#practiceApp') && !visible('#authGate') && !visible('#btnAccount') && !calls('ink/ledger'),
    '工作区下载失败时保留重试按钮，不误报退出登录');
  q('#whoami button').click();
  await until(() => visible('#ledgerList li'), '重连后应回到原流水分区');
  check(frame.contentWindow.location.hash === '#ledger' && calls('auth/me') === 2 &&
    calls('ink/ledger') === 1 && !calls('practice/home') && visible('#btnAccount') && q('#btnLogout').onclick &&
    doc().querySelectorAll('script[src*="/practice.js"]').length === 1, '重试应重新确认身份，已下载的模块只初始化一次');
  await post('projects', { name: '试阅', openingMode: 'manual', openingText: '旅人 回家' });
  const { day } = await post('life/day/' + today + '/daily', { title: '校对全文', points: 4 });

  await load('reader-fixture', '#cfStories');
  check(!visible('#homeWriting') && !visible('#homeTasks') && !q('#cfResume'), '阅读页不显示个人进度或草稿标题');
  check(!calls('creator/workspace'), '未开书房不读私人草稿');
  const ctx = doc().createElement('canvas').getContext('2d', { willReadFrequently: true });
  ctx.canvas.width = ctx.canvas.height = 1024;
  // Include only actually painted pixels, excluding the transparent padding on COLR layers.
  for (const [selector, punctuation, advance, width] of [
    ['#cfStories', '，', 1000, 281], ['.samples', ',', 278, 205],
    ['.colophon', '﹐', 500, 225], ['.colophon', '︐', 1000, 281],
  ]) {
    const style = getComputedStyle(q(selector));
    ctx.font = style.fontWeight + ' 1000px ' + style.fontFamily;
    const box = ctx.measureText(punctuation);
    ctx.clearRect(0, 0, 1024, 1024);
    ctx.fillStyle = '#0044ff';
    ctx.fillText(punctuation, 0, 866);
    const pixels = ctx.getImageData(0, 0, 1024, 1024).data;
    let red = 0, left = 1024, right = -1;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 128) continue;
      const x = (i / 4) % 1024;
      left = Math.min(left, x);
      right = Math.max(right, x);
      if (pixels[i] === 181 && pixels[i + 1] === 59 && pixels[i + 2] === 32) red++;
    }
    check(Math.abs(box.width - advance) < 1 && Math.abs(right - left + 1 - width) < 4,
      selector + ' 实际字形或占位不匹配 ' + [box.width, right - left + 1]);
    check(red > 10000, selector + ' 逗号未使用原稿朱砂红 ' + [punctuation, red]);
  }
  const initialTheme = theme();
  for (const key of ['night', 'pine', 'indigo', 'paper', 'celadon', 'parchment']) {
    doc().documentElement.dataset.appearance = key;
    const dark = ['night', 'pine', 'indigo'].includes(key);
    const color = dark ? 'rgb(219, 128, 94)' : 'rgb(181, 59, 32)';
    check(getComputedStyle(q('.home-brand-mark')).backgroundColor === color, key + ' 标识配色');
    for (const selector of ['#cfStories', '.samples', '.colophon']) {
      const palette = getComputedStyle(q(selector)).fontPalette;
      check(palette === (dark ? '--wf-comma-night' : 'normal'), key + ' 逗号调色板 ' + [selector, palette]);
    }
  }
  doc().documentElement.dataset.appearance = initialTheme;
  check(q('.cf-seal') && getComputedStyle(q('.cf-seal')).maskImage.includes('wf-book-seal.svg'), '圆印用于正式落款');
  check(!q('.shelf-more') && doc().querySelectorAll(studyLink).length === 1, '作品大厅只有一个书房入口');
  for (const [w, h] of [[320, 568], [390, 844], [568, 320], [667, 375], [844, 390], [1440, 900]]) {
    frame.width = w;
    frame.height = h;
    await until(() => frame.contentWindow.innerWidth === w, '等待阅读页视口变化');
    checkMasthead();
    check(doc().documentElement.scrollWidth <= w, w + ' × ' + h + ' 书架横向溢出');
    check(visible('.home-brand-mark') && getComputedStyle(q('.home-brand-mark')).maskImage.includes('wf-comma.svg'), '保留原逗号');
    check(!q('.entry-notices').open && !q('.cf-index'), '不强制参与或显示私人内容');
  }
  await openStudy();
  await until(() => q('#homeWriting').textContent.includes('4 字'), '书房保留当前账号有效字数');
  check(q('#homeTasks').textContent.includes('0 / 1') && !q('main').textContent.includes('校对全文'), '仅展示清单计数');
  check(q('#homePractice').textContent.includes('墨滴'), '书房保留工坊进度摘要');
  for (const [w,h] of [[320,568],[390,844],[568,320],[667,375],[844,390],[1440,900]]) {
    frame.width = w;
    frame.height = h;
    await until(() => frame.contentWindow.innerWidth === w && frame.contentWindow.innerHeight === h, '等待书房视口变化');
    checkMasthead();
    const desk = q('#studyDesk');
    check(visible(inDrafts) && desk.clientWidth >= desk.scrollWidth && doc().documentElement.scrollWidth <= w &&
      visible('.desk-side a[href$="things.html#drafts"]') && visible('.desk-side a[href$="studio.html?library=1"]'),
      w + 'px 书房一步打开草稿，档案单独陈列');
    check(visible('#homeWriting') && visible('#homeTasks') && visible('#homePractice'), '书房能看到今日进度');
    check(!q('#studyDesk [data-list="mine"], #studyDesk [data-list="saved"]'), '书房不重复作品和追更分区');
  }
  frame.width = 360;
  frame.height = 740;
  const win = frame.contentWindow;
  win.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
  check(!q('#homeWriting').textContent.includes('4 字'), '离开书房清除进度，避免从前进后退缓存恢复旧账号数字');
  await post('life/day/' + today + '/items/' + day.items[0].id + '/done', {});
  win.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  await until(() => q('#homeTasks').textContent.includes('1 / 1'), '返回书房时重查当日清单进度');
  check(calls('auth/me') === 2, '前进后退恢复只需再请求一次');
  check(theme() === 'paper' && q('.home-tools #assistantToggle'), '配色随导航保留，助手停靠在顶栏');
  q('#assistantToggle').click();
  await until(() => doc().activeElement === q('.wfai-input'), '助手打开后聚焦输入框');
  frame.width = 320;
  await tick();
  for (const control of doc().querySelectorAll('.wfai-panel button, .wfai-input')) {
    const rect = control.getBoundingClientRect();
    check(rect.left >= 0 && rect.right <= 320, '书房标题不应挤走助手的关闭或发送按钮');
  }
  const assistantInput = q('.wfai-input');
  const chat = q('.wfai-messages');
  check(chat.tabIndex === 0 && chat.getAttribute('aria-label'), '键盘可进入对话阅读历史');
  frame.width = 667;
  frame.height = 320;
  await tick();
  assistantInput.value = '长问题和多行粘贴\n'.repeat(20);
  assistantInput.dispatchEvent(new Event('input'));
  check(chat.clientHeight >= 140, '横屏写长问题也能看到先前回答');
  check([...doc().querySelectorAll('.wfai-panel button, .wfai-input')]
    .every(node => node.offsetWidth >= 44 && node.offsetHeight >= 44), '横屏助手保留 44px 触控目标');
  check(assistantInput.scrollHeight - assistantInput.scrollTop - assistantInput.clientHeight <= 2, '多行输入应显示末尾光标');
  assistantInput.setSelectionRange(2, 2);
  assistantInput.scrollTop = 0;
  assistantInput.dispatchEvent(new Event('input'));
  check(!assistantInput.scrollTop && assistantInput.selectionStart === 2, '修改前文不自动跳到末尾');
  assistantInput.value = '';
  assistantInput.dispatchEvent(new Event('input'));
  frame.width = 360;
  frame.height = 740;
  await tick();
  const ask = text => {
    assistantInput.value = text;
    q('.wfai-composer').requestSubmit();
  };
  const question = '如何恢复进度？';
  ask(question);
  await until(() => visible('.wfai-message-error'), '显示助手暂时无法连接');
  check(assistantInput.value === question && !assistantInput.disabled, '失败应保留问题以便重试');
  ask(question);
  await until(() => q('.wfai-messages').textContent.includes('最后一行'), '原样重试成功且历史没有带上失败问题');
  check(doc().querySelectorAll('.wfai-message-user').length === 1, '重试只有一个问题');
  const answerInset = () => chat.lastElementChild.getBoundingClientRect().top - chat.getBoundingClientRect().top;
  await until(() => answerInset() >= 0 && answerInset() <= 22, '长回答收到时应从第一行开始阅读');
  chat.scrollTo({ top: 284, behavior: 'instant' });
  q('.wfai-icon-button[aria-label="关闭助手"]').click();
  q('#assistantToggle').click();
  await tick();
  check(Math.abs(chat.scrollTop - 284) < 2, '临时关闭助手后保留阅读位置');
  await hold('assistant');
  ask('继续说明');
  await until(() => chat.scrollHeight - chat.clientHeight - chat.scrollTop < 2, '发出新问题后能看到等待提示');
  chat.scrollTo({ top: 313, behavior: 'instant' });
  await hold('release');
  await until(() => chat.textContent.includes('下一条回答'), '接收后续回答');
  await tick();
  check(Math.abs(chat.scrollTop - 313) < 2, '等待期间回看上文，回复到达后保留原位');
  ask('暂不发送');
  check(q('.wfai-send').getAttribute('aria-label') === '停止等待', '等待时发送按钮可以终止本次等待');
  q('.wfai-send').click();
  check(assistantInput.value === '暂不发送' && !visible('.wfai-typing'), '停止等待后恢复问题');
  const conversationKey = Object.keys(localStorage).find(key => key.startsWith('wf_site_assistant_history_v2:'));
  check(conversationKey && JSON.parse(localStorage.getItem(conversationKey)).length === 4, '本机只保存两组完整问答');
  localStorage.setItem(conversationKey, '[]');
  await until(() => !q('.wfai-messages').textContent.includes(question), '另一窗口清空对话后本页同步清空');
  check(assistantInput.value === '暂不发送', '另一页清空对话不丢弃尚未发送的输入');
  doc().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  check(doc().activeElement === q('#assistantToggle'), '关闭助手焦点回到入口');

  await fetch('/fail-once/me', { method: 'POST' });
  await load('wf.html', '#whoami button');
  check(!visible('#authArea') && !visible('#projectsPanel'), '连接故障不应误报退出登录');
  for (let i = 0; i < 2; i++) frame.contentWindow.dispatchEvent(new Event('online'));
  await until(() => visible('.js-reader'), '恢复网络后重查登录并加载作品');
  await until(() => !q('#writingAwardStrip').hasAttribute('aria-busy'), '小说页登录统计读取完成');
  check(q('.title').textContent.trim() === '流浪小说' && q('.title').getClientRects().length > 0
    && Number.parseFloat(getComputedStyle(q('.title')).fontSize) <= 24,
  '登录后的小说页保留清晰且克制的页面标题');
  check(q('#whoami').getClientRects().length === 0, '手机登录后的小说页不重复占用账号身份行');
  check(q('.hero').getBoundingClientRect().height <= 84, '登录后的小说页首压缩为标题与一级操作导航');
  // 入场位移会令 Chrome 返回 45.999985 这样的矩形高度，布局和视觉高度都要校验。
  const strip = q('#writingAwardStrip');
  check(strip.offsetHeight === 46 && Math.abs(strip.getBoundingClientRect().height - 46) < 0.001 &&
    !strip.querySelector('.award-strip-progress') && strip.textContent.includes('今日') && !strip.textContent.includes('连更'),
    '默认手机写作进度栏与练笔、人生同高，进度详情保留给勋章墙');
  check(q('#projectsPanel').getBoundingClientRect().top <= 300,
    '作品大厅应提前进入手机首屏（实际 ' + Math.round(q('#projectsPanel').getBoundingClientRect().top) + 'px）');
  const navButtons = [...doc().querySelectorAll('[data-lobby-scope]')];
  check(navButtons.length === 4 && navButtons.every(button => button.offsetHeight >= 44 &&
    button.scrollWidth <= button.clientWidth + 1 && button.hasAttribute('aria-pressed')),
    '四项筛选完整可触且没有横向溢出');
  check(!visible('#btnLogout') && visible('#btnAccount') && visible('#btnMessages') &&
    !q('#mainNav'), '移除重复分区，账号、消息和退出仍可用');
  q('#btnAccount').click();
  check(visible('#btnLogout') && visible('#btnProfile'), '资料与退出同属账号菜单');
  q('#btnProfile').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(!visible('#btnLogout') && doc().activeElement === q('#btnAccount'), '关闭菜单应还焦账号按钮');
  check(calls('auth/me') === 2, '多次恢复通知只重试一次');
  const lengthBefore = frame.contentWindow.history.length;
  const activeStory = q('#projectDetail .project');
  scopeButton('subscribed').click();
  await until(() => scopeReady('subscribed') && visible('#projectsPanel'), '追更在大厅筛选');
  await fetch('/fail-once/projects', { method: 'POST' });
  scopeButton('mine').click();
  await until(() => scopeReady('mine') && q('#resetLobby').textContent === '重新加载', '我的作品请求失败可以重试');
  q('#resetLobby').click();
  await until(() => scopeReady('mine') && q('#projectBriefList').textContent.includes('试阅'), '本人作品在「我参与的」列出');
  check(q('#projectBriefList').scrollWidth <= q('#projectBriefList').clientWidth, '我的作品列表不截断');
  check(!calls('community/profile') && !calls('writing-awards/me'), '查看作品无需读取资料和勋章');
  await fetch('/fail-once/profile', { method: 'POST' });
  scopeButton('open').click();
  await until(() => scopeReady('open') && !q('#communityModal').open &&
    new URL(doc().URL).searchParams.get('scope') === 'open', '等待接力只更新大厅筛选');
  scopeButton('all').click();
  await until(() => scopeReady('all') && !new URL(doc().URL).searchParams.has('scope'), '恢复全部作品');
  check(frame.contentWindow.history.length === lengthBefore && q('#projectDetail .project') === activeStory,
    '筛选不产生额外页面记录，不替换当前正文');
  q('#btnAccount').click();
  q('#btnProfile').click();
  await until(() => visible('#retryProfile') && visible('#wordAwardTab'), '资料失败时保留勋章与重试入口');
  check(calls('community/profile') === 1, '多次切换分区后打开资料只发出一次读取');
  check(!visible('#saveCommunityProfile'), '资料没读到时不能提交空表单');
  q('#retryProfile').click();
  await until(() => visible('#saveCommunityProfile'), '资料重试成功');
  check(calls('community/profile') === 2, '手动重试只补发一次读取');
  check(q('#saveCommunityProfile').getAttribute('aria-disabled') === 'true', '未修改时不重复保存');
  q('#communityBio').value = '暂未保存';
  q('#communityBio').dispatchEvent(new Event('input', { bubbles: true }));
  check(q('#saveCommunityProfile').getAttribute('aria-disabled') === 'false', '修改签名后可保存');
  const awardControl = q('#wordAwardTab');
  awardControl.focus();
  awardControl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  check(visible('#streakAwards') && !visible('#wordAwards') && doc().activeElement === q('#streakAwardTab'), '键盘切换连更勋章');
  check(q('#streakAwards').querySelectorAll('.award-card').length === 7, '显示全部连更档位');
  q('#closeCommunity').click();
  check(doc().activeElement === q('#btnAccount'), '关闭后焦点还给账号入口');
  scopeButton('mine').click();
  await until(() => scopeReady('mine') && q('#communityBio').value === '暂未保存',
    '快捷查看我的作品不会清空未保存资料');
  q('#btnAccount').click();
  q('#btnProfile').click();
  await until(() => visible('#communityBio') && q('#communityBio').value === '暂未保存', '切回个人资料保留签名');
  q('#closeCommunity').click();
  scopeButton('all').click();
  await until(() => scopeReady('all'), '从我参与的回到全部作品');
  await fetch('/fail-once/messages', { method: 'POST' });
  q('#btnMessages').click();
  await until(() => visible('#messageRetry'), '通知失败可重试');
  check(!visible('#markAllRead') && q('#markAllRead').disabled, '未读取时不可一键已读');
  q('#messageRetry').click();
  await until(() => q('#msgList').textContent.trim(), '通知重试成功');
  q('#closeMsg').click();

  // 比较布局坐标，排除入场动效与滚动带来的瞬时位移。
  function sectionTop() {
    let top = 0;
    for (let node = q('.module-nav') || q('#appArea'); node; node = node.offsetParent) top += node.offsetTop;
    return top;
  }
  const workspaceRows = new Map();
  function checkLobbyRow(width) {
    if (!q('#lobbyTools')) return;
    const field = q('#projectSearch').getBoundingClientRect();
    const write = q('#openComposerBtn').getBoundingClientRect();
    check(Math.abs(field.top - write.top) <= 1 && field.right < write.left && field.width >= 120 &&
      write.right <= width && q('#openComposerBtn').offsetHeight >= 44 && write.height >= 44 - .001 &&
      q('#lobbyTools').scrollWidth <= q('#lobbyTools').clientWidth + 1,
      width + 'px 搜索和写开篇同排可用 ' + [field.width, write.width, field.top, write.top, write.height, write.right,
        q('#lobbyTools').scrollWidth, q('#lobbyTools').clientWidth]);
  }
  function checkRowTop(width, label) {
    const y = sectionTop();
    if (workspaceRows.has(width)) check(Math.abs(workspaceRows.get(width) - y) <= 1, label + '跨页导航位置一致 ' + workspaceRows.get(width) + ' / ' + y);
    else workspaceRows.set(width, y);
  }
  async function checkDesktopActions(summary) {
    // 平移动画中的浮点坐标相减，可能把 46px 报成 45.999985px。布局高度仍须严格一致。
    const hasHeight = (element, rect, px) => element.offsetHeight === px && Math.abs(rect.height - px) < 0.001;
    const bar = q('.module-nav') || q('.lobby-filters');
    const buttons = [...bar.querySelectorAll('button')];
    const win = frame.contentWindow;
    const badge = q('#tab-day .tab-count');
    const previous = badge && [badge.textContent, badge.hidden];
    if (badge) { badge.textContent = '123'; badge.hidden = false; }
    if (q('#writingAwardStrip')) {
      win.renderWritingAwardStrip({
        totalWords: 98765432, todayWords: 76543, currentStreak: 1288, unlockedCount: 16, totalCount: 16,
        equippedAward: { title: '半百传世', tier: 'gold' },
        nextWordAward: { progressPct: 75, title: '笔耕不辍', threshold: 100000000, remaining: 1234567 },
      });
    }
    for (const width of [980, 1080, 1440]) {
      frame.width = width;
      await until(() => win.innerWidth === width, '桌面导航宽度更新');
      win.scrollTo({ top: 0, behavior: 'instant' });
      await tick();
      const label = summary + ' ' + width + 'px ';
      checkLobbyRow(width);
      const box = bar.getBoundingClientRect();
      const side = q(summary).getBoundingClientRect();
      const first = buttons[0].getBoundingClientRect();
      const last = buttons.at(-1).getBoundingClientRect();
      if (q('#writingAwardStrip')) {
        check(side.bottom <= q('#appArea').getBoundingClientRect().top && q('.hero').getBoundingClientRect().right <= side.left &&
          hasHeight(q(summary), side, 48) && q(summary).scrollWidth <= q(summary).clientWidth + 1,
          label + '勋章与标题同排，不遮住筛选或正文 ' + [side.bottom, box.top, side.left]);
        check(buttons.length === 4 && buttons.every(b => b.offsetHeight >= 44 && b.scrollWidth <= b.clientWidth + 1),
          label + '筛选按钮可触');
        continue;
      }
      check(buttons.length === 4 && last.right - first.left <= 610 && last.right + 12 <= side.left &&
        Math.abs(first.left - box.left) < 1 && Math.abs(side.right - box.right) < 1,
      label + '四个入口成组靠左，右侧进度与正文对齐 ' + [first.left, last.right, side.left, side.right, box.right]);
      check(Math.abs(box.top - side.top) <= 1 && hasHeight(q(summary), side, 48) && q(summary).scrollWidth <= q(summary).clientWidth + 1,
        label + '进度、导航同高且不发生换行');
      checkRowTop(width, label);
      for (const button of buttons) {
        const rect = button.getBoundingClientRect();
        const icon = button.querySelector('svg').getBoundingClientRect();
        const text = button.querySelector('span').getBoundingClientRect();
        check(hasHeight(button, rect, 48) && Math.abs(rect.width - first.width) <= 1 && button.scrollWidth <= button.clientWidth + 1 &&
          text.height <= 21 && Math.abs(icon.top + icon.height / 2 - text.top - text.height / 2) <= 1 &&
          button.contains(doc().elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)),
        label + button.id + ' 图文单行对齐，按钮等宽可点击');
      }
    }
    for (const [width, height] of [[320, 568], [480, 320], [568, 320], [660, 320], [768, 1024], [941, 640]]) {
      frame.width = width;
      frame.height = height;
      await until(() => win.innerWidth === width && win.innerHeight === height, '更新工作区尺寸');
      win.scrollTo({ top: 0, behavior: 'instant' });
      await tick();
      const label = summary + ' ' + width + '×' + height + ' ';
      checkLobbyRow(width);
      const side = q(summary).getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      const first = buttons[0].getBoundingClientRect();
      if (q('#writingAwardStrip')) {
        check(side.bottom <= box.top && hasHeight(q(summary), side, width > 720 ? 48 : 46) &&
          q(summary).scrollWidth <= q(summary).clientWidth + 1 && doc().documentElement.scrollWidth <= width &&
          q('.js-open-awards').offsetHeight >= 44 && (width === 480 || visible('.js-open-awards .award-pill')),
          label + '勋章与进度完整显示');
        check(buttons.length === 4 && buttons.every(b => b.offsetHeight >= 44 && b.scrollWidth <= b.clientWidth + 1),
          label + '手机筛选按钮可触');
        continue;
      }
      check(Math.abs(side.right - box.right) <= 1 && side.bottom <= box.top && hasHeight(q(summary), side, width > 720 ? 48 : 46) &&
        q(summary).scrollWidth <= q(summary).clientWidth + 1 && doc().documentElement.scrollWidth <= width,
      label + '工作区进度位于四个入口上方，不被大数值或佩戴勋章撑开 ' +
        [side.right - box.right, side.bottom - box.top, side.height, q(summary).scrollWidth - q(summary).clientWidth, doc().documentElement.scrollWidth - width]);
      check(Math.abs(first.left - box.left) <= 1 && Math.abs(buttons.at(-1).getBoundingClientRect().right - box.right) <= 1 &&
        buttons.every(button => {
          const rect = button.getBoundingClientRect();
          return hasHeight(button, rect, 48) && Math.abs(rect.width - first.width) <= 1 &&
            button.contains(doc().elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        }), label + '四个入口等宽可点击');
      checkRowTop(width, label);
    }
    if (badge) [badge.textContent, badge.hidden] = previous;
    frame.width = 360;
    frame.height = 740;
    await until(() => win.innerWidth === 360 && win.innerHeight === 740, '恢复手机尺寸');
  }
  const novelTop = sectionTop();
  await checkDesktopActions('#writingAwardStrip');
  await load('practice.html#history', '#tab-history');
  await until(() => visible('#panel-history'), '练笔档案就绪');
  check(Math.abs(sectionTop() - novelTop) <= 1, '手机切到练笔时分区入口与小说对齐');
  await checkDesktopActions('#bannerMeta');

  // Hold a single route in the isolated server. The footer must not be a
  // clickable placeholder for the list, even on a warm session.
  await hold('tree');
  await load('life.html', '#whoami');
  await until(() => q('#whoami').textContent.includes('正在读取清单'), '清单加载状态');
  check(getComputedStyle(q('.site-footer')).visibility === 'hidden', '等待清单时不提前显示页脚');
  await hold('release');
  await until(() => visible('#dayProgressLink'), '清单读取完毕');
  check(Math.abs(sectionTop() - novelTop) <= 1, '手机切到人生时分区入口与小说对齐');
  check(getComputedStyle(q('.site-footer')).visibility === 'visible', '清单就绪后保留站点说明');
  checkEntry('#panel-day');
  check(getComputedStyle(q('#dayProgressLink')).animationName === 'none', '清单刷新时不重复播放入场动画');
  check(!calls('messages/unread-count'), '清单无需额外拉取未读数');
  await checkDesktopActions('#walletBar');
  q('#dayProgressLink').click();
  check(doc().activeElement === q('#daySummary'), '点进度直达三环');
  q('.day-progress-back').click();
  check(doc().activeElement === q('#dayProgressLink'), '从明细返回');
  const reviewPinned = () => {
    const bar = q('#tabBar').getBoundingClientRect();
    return Math.abs(bar.top) <= 1 && q('#panel-review').getBoundingClientRect().top >= bar.bottom;
  };
  frame.contentWindow.scrollTo({ top: doc().documentElement.scrollHeight, behavior: 'instant' });
  q('#tab-review').click();
  check(reviewPinned(), '复盘切换的第一帧标签不能跟着页面上浮');
  await tick();
  check(reviewPinned(), '从长清单切换到复盘时标签应保持吸顶，内容从标签下方进入');
  await until(() => visible('#reviewRoot .review-kpis'), '复盘指标未就绪');
  await Promise.all(q('#panel-review').getAnimations().map(animation => animation.finished));
  check(reviewPinned(), '复盘数据到达且入场结束后标签仍应吸顶');
  for (const [width, height] of [[480, 320], [568, 320], [667, 375], [667, 540], [667, 375], [721, 400], [844, 390], [844, 768], [360, 740]]) {
    frame.width = width;
    frame.height = height;
    await until(() => frame.contentWindow.innerWidth === width && frame.contentWindow.innerHeight === height && reviewPinned() &&
      Math.abs(q('#lifeApp').getBoundingClientRect().top) <= 1, '转屏后复盘首行应保留在吸顶栏下方');
    checkMasthead();
  }
  // 桌面首屏等待会话时沿用工作区网格，不能提前露出访客表单或个人数据。
  frame.width = 1280;
  frame.height = 800;
  for (const page of ['wf', 'practice', 'life']) {
    await hold('me');
    await new Promise(resolve => { frame.onload = resolve; frame.src = '/' + page + '.html'; });
    await until(() => visible('#whoami'), page + ' 等待会话提示');
    const main = q('#main');
    const line = () => q('.writing-page-banner h1').getBoundingClientRect().top - main.getBoundingClientRect().top;
    const banner = line();
    const shell = getComputedStyle(main);
    const row = getComputedStyle(main, '::before');
    check(shell.display === 'grid' && row.height === '48px' && row.pointerEvents === 'none' &&
      !visible('.account-panel') && !visible('.module-area') && !calls('projects') && !calls('practice/home') && !calls('life/tree'),
      page + ' 只预留导航，不提前加载业务');
    const titleRow = parseFloat(shell.gridTemplateRows) + parseFloat(shell.rowGap);
    await hold('release');
    const firstRow = page === 'wf' ? '#appArea' : '.module-nav';
    await until(() => visible(firstRow), page + ' 会话就绪显示工作区');
    const nav = q(firstRow).getBoundingClientRect().top - main.getBoundingClientRect().top;
    check(Math.abs(banner - line()) <= 2 && Math.abs(titleRow - nav) <= 1 &&
      getComputedStyle(main, '::before').content === 'none', page + ' 标题和操作行落在原位置 ' + [banner,line(),titleRow,nav]);
  }
  frame.width = 360;
  frame.height = 740;
  // 曾经读过的条目从大厅撤下后，不自动恢复正文，也不清除原有位置。
  const lastKey = 'wf_reader_last:' + frame.contentWindow.WF_SITE_CONFIG.currentAccount();
  const positionKey = lastKey.replace('wf_reader_last:', 'wf_reader_position:') + ':fixture_25';
  localStorage.setItem(lastKey, 'fixture_25');
  localStorage.setItem(positionKey, '{"paragraph":0,"offset":0}');
  await load('wf.html', '#projectDetailTitle');
  check(calls('projects/fixture_25') === 1 && !visible('#resumeRead') &&
    !q('#projectDetailTitle').textContent.includes('早期作品25') && localStorage.getItem(positionKey),
    '已撤下的条目不能通过上次阅读重新占据大厅');
  localStorage.removeItem(lastKey);
  localStorage.removeItem(positionKey);
  const novelName = '来自链接的书' + 'W'.repeat(74);
  const novel = await post('projects', { name: novelName, openingMode: 'manual', openingText: '风起，小船离岸。\n'.repeat(48) });
  await hold('projects');
  await load('wf.html?project=' + novel.projectId, '.js-reader');
  await until(() => doc().activeElement === q('#projectDetailTitle'), '手机直链不必等待慢书架');
  const shelfOffset = () => q('#projectBriefList').getBoundingClientRect().top - q('#lobbyShelf').getBoundingClientRect().top;
  const pendingShelf = shelfOffset();
  const shelfStyle = getComputedStyle(q('#projectsPanel'));
  check(shelfStyle.overflowAnchor !== 'none' && shelfStyle.getPropertyValue('--wf-card-rise').trim() === '0px',
    '直链进场仅消除书架位移，手动返回书架仍可保留滚动位置');
  const storyTop = () => q('#projectDetailPanel').getBoundingClientRect().top;
  const firstTop = storyTop();
  check(Math.abs(firstTop - 10) <= 1, '长篇直链跳过项目列表');
  await Promise.all([q('main'), q('#projectsPanel'), q('#projectDetailPanel')].flatMap(node =>
    node.getAnimations().map(animation => animation.finished)));
  check(Math.abs(storyTop() - firstTop) <= 1, '直达正文时入场动画不能带偏阅读位置');
  // 在下一次 ResizeObserver 之前检查，避免短书架引起的滚动被误当成用户滚动。
  let storyAtFirstBook;
  const shelfObserver = new MutationObserver(() => {
    if (!q('.project-brief')) return;
    storyAtFirstBook = storyTop();
    shelfObserver.disconnect();
  });
  shelfObserver.observe(q('#projectBriefList'), { childList: true });
  await hold('release');
  await until(() => visible('.project-brief') && !q('#writingAwardStrip').hasAttribute('aria-busy'), '其余内容就绪');
  await tick();
  check(Math.abs(storyAtFirstBook - firstTop) <= 2, '短书架替换占位的同一帧就保留正文位置');
  check(Math.abs(shelfOffset() - pendingShelf) <= 1, '加载提示退出时第一本书保持原位');
  check(Math.abs(storyTop() - firstTop) <= 2, '书架迟到不推动已可读的正文');
  for (const [width, height] of [[667, 375], [360, 740]]) {
    frame.width = width;
    frame.height = height;
    await until(() => frame.contentWindow.innerWidth === width && frame.contentWindow.innerHeight === height &&
      Math.abs(storyTop() - firstTop) <= 2, '书架就绪后转屏仍对齐直链正文');
  }
  q('.js-reader').click();
  await until(() => q('#readerBody p')?.textContent.includes('风起，小船离岸。'), '带标点的原文已载入阅读器');
  await checkCommaTypeface('作品正文');
  check(q('#readerShell').clientWidth <= Number(frame.width) && q('#readerClose').getBoundingClientRect().right <= Number(frame.width),
    '无空格长书名也能在手机上读到完整一行并点到关闭');
  const resizeReader = async (width, height) => {
    frame.width = width;
    frame.height = height;
    await until(() => frame.contentWindow.innerWidth === width && frame.contentWindow.innerHeight === height,
      '阅读区按当前设备方向重排');
    await tick();
  };
  await resizeReader(320, 568);
  check(q('#readerBookTitle').textContent === novelName && q('#readerBody').getBoundingClientRect().top <= 568 - 36,
    '小屏完整显示长书名后首屏仍能看到正文');
  for (const [width, height] of [[568, 320], [667, 375], [844, 390]]) {
    await resizeReader(width, height);
    const toolbar = q('#readerMask .reader-bar');
    const tools = [...toolbar.querySelectorAll('button')].filter(button => button.offsetWidth);
    check(tools.length === 7 && tools.every(button => button.offsetWidth >= 44 && button.offsetHeight >= 44),
      '横屏阅读操作保持触摸尺寸');
    const top = q('#readerShell').getBoundingClientRect().top;
    const titleWidth = q('#readerTitle').offsetWidth;
    check(top <= 60 && titleWidth >= 30 && toolbar.scrollWidth <= toolbar.clientWidth + 1,
      '横屏阅读工具栏一行显示且保留书名');
    q('#readerShell').scrollTop = q('#readerShell').scrollHeight;
    await until(() => q('#readerLocation').textContent.includes('100%'), '手动翻到书末');
    check(Math.abs(q('#readerShell').getBoundingClientRect().top - top) <= 1 &&
      q('#readerTitle').offsetWidth === titleWidth, '进度字数变化不挤动书名或正文');
    q('#readerShell').scrollTop = 0;
    await until(() => q('#readerLocation').textContent.endsWith('· 0%'), '回到正文起点');
  }
  await resizeReader(360, 740);
  q('#readerShell').scrollTop = 360;
  q('#readerClose').click();
  const otherBook = await post('projects', { name: '另一本书', openingMode: 'manual', openingText: '这是另一本书。' });
  await load('wf.html', '#resumeRead');
  check(q('#resumeTitle').textContent === novelName && q('#projectDetail h3').textContent.includes('来自链接的书'), '大厅记得上次阅读');
  q('#resumeRead').click();
  check(q('#readerMask').open && Math.abs(q('#readerShell').scrollTop - 360) <= 2, '从大厅直接续读');
  q('#readerClose').click();
  check(calls('projects/' + novel.projectId) === 1, '直接续读无需再次请求正文');
  q('#clearRecentRead').click();
  const bookButton = id => q('[data-project-brief-id="' + id + '"]');
  const atStoryStart = () => Math.abs(storyTop() - 10) <= 1;
  await until(() => bookButton(otherBook.projectId), '书架显示新作品');
  await hold('story-' + otherBook.projectId);
  bookButton(otherBook.projectId).click();
  await until(() => visible('.story-loading'), '新书待加载');
  check(atStoryStart(), '书架首次打开短篇时占位区也应对齐详情页首，实际 ' + storyTop());
  frame.width = 844;
  frame.height = 390;
  await until(() => frame.contentWindow.innerWidth === 844 && atStoryStart(), '正文等待期间转屏保持标题位置');
  await hold('release');
  await until(() => q('#projectDetail h3')?.textContent.includes('另一本书'), '短篇正文加载完成');
  check(atStoryStart() && q('#returnProjectList').offsetHeight >= 44 && q('.js-reader').offsetHeight >= 44,
    '横屏短篇不跳动，返回和阅读控件便于触摸');
  frame.width = 360;
  frame.height = 740;
  await until(() => frame.contentWindow.innerWidth === 360 && atStoryStart(), '短篇转回竖屏仍停在标题');
  q('#returnProjectList').click();
  check(doc().activeElement === bookButton(otherBook.projectId), '从详情返回后定位到刚读过的作品');
  frame.width = 667;
  frame.height = 375;
  await until(() => {
    const card = bookButton(otherBook.projectId).getBoundingClientRect();
    return frame.contentWindow.innerWidth === 667 && card.top >= 0 && card.bottom <= 375;
  }, '返回书架后横屏仍看得见刚才的书');
  bookButton(otherBook.projectId).click();
  check(atStoryStart() && calls('projects/' + otherBook.projectId) === 1, '重开同一本书保持位置并复用已读内容');
  frame.contentWindow.dispatchEvent(new frame.contentWindow.WheelEvent('wheel', { deltaY: -160 }));
  frame.contentWindow.scrollBy({ top: -160, behavior: 'instant' });
  frame.width = 360;
  frame.height = 740;
  await until(() => frame.contentWindow.innerWidth === 360, '恢复竖屏');
  await tick();
  check(storyTop() > 60, '主动翻回书架后不因转屏跳回正文');
  q('#returnProjectList').click();
  bookButton(novel.projectId).click();
  await until(() => q('#projectDetail h3')?.textContent.includes('来自链接的书'), '回到长篇');
  // Each unfinished paragraph edit is scoped to this account, tab, story and paragraph.
  const edit = (id, value, type = 'input') => {
    q(id).value = value;
    q(id).dispatchEvent(new Event(type, { bubbles: true }));
  };
  q('.js-comment-line').click();
  await until(() => visible('#continuationCommentContent'), '段落评论可输入');
  await checkCommaTypeface('评论区');
  edit('#continuationCommentContent', '保留，我的评论, 1,234');
  q('#continuationCommentsModal').close();
  q('.js-revise-line').click();
  await until(() => visible('#revisionContent'), '作者可修订');
  await checkCommaTypeface('修订弹窗');
  edit('#revisionContent', '留下，这一句');
  edit('#revisionNote', '补充');
  const revisionRoute = 'projects/' + novel.projectId + '/continuations/' + q('.js-revise-line').dataset.lineId + '/revisions';
  await post(revisionRoute, { content: '新的线上版本', note: '另一台设备', baseRevisionCount: 0 });
  q('#saveRevision').click();
  await until(() => visible('#revisionConflict'), '旧版本不覆盖新稿');
  check(q('#saveRevision').disabled && q('#revisionLatest').textContent === '新的线上版本', '更新基础版本前先对照全文');
  await load('wf.html?project=' + novel.projectId, '.js-revise-line');
  check(q('.js-comment-line').textContent === '继续评论' && q('.js-revise-line').textContent === '继续修订', '未提交的段落操作可辨认');
  q('.js-comment-line').click();
  await until(() => visible('#continuationCommentContent'), '重开评论');
  check(q('#continuationCommentContent').value === '保留，我的评论, 1,234', '重开后未发评论保留');
  edit('#continuationCommentContent', '');
  q('#continuationCommentsModal').close();
  q('.js-revise-line').click();
  await until(() => visible('#revisionConflict'), '重开冲突未消失');
  check(q('#revisionContent').value === '留下，这一句' && q('#revisionNote').value === '补充', '未发修订和说明保留');
  q('#keepRevision').click();
  q('#saveRevision').click();
  await until(() => q('#revisionMeta').textContent.includes('2 次修订') && !visible('#revisionEditor'), '核对后保存为新版本');
  q('#revisionModal').close();
  frame.width = 1280;
  await load('wf.html', '.js-reader');
  check(!visible('#whoami') && visible('.js-claim') && visible('#penLimit') && !q('#penLimit').parentElement.open,
    '大厅不重复展示账号资料，接笔前可先读让笔时限 ' +
      [visible('#whoami'), visible('.js-claim'), visible('#penLimit'), q('#penLimit')?.parentElement.open]);
  q('#penLimit').click();
  check(visible('#penRules') && q('#penRules').textContent.includes('署名') &&
    q('#penRules').textContent.includes('仅自己可见'), '展开规则可见署名和草稿范围');
  q('#penLimit').click();
  check(!visible('.js-del-project') && !visible('.js-manage-project'), '管理操作默认收起');
  q('.js-story-more').click();
  check(visible('.js-manage-project'), '更多提供管理入口');
  q('.js-manage-project').click();
  check(visible('.js-del-project') && visible('.js-complete'), '创建者可管理作品');
  q('.js-complete').focus();
  q('.js-complete').click();
  const confirmation = q('#storyConfirm');
  check(confirmation.open && confirmation.textContent.includes('完结') && confirmation.textContent.includes('草稿')
    && doc().activeElement.value === 'cancel', '完结前提示草稿归属并默认选中取消');
  doc().activeElement.click();
  await until(() => !confirmation.onclose && doc().activeElement === q('.js-complete'), '取消后将焦点交还管理按钮');
  q('.js-del-project').click();
  check(confirmation.open && q('#storyConfirmTitle').textContent.includes(q('.project-name').textContent) &&
    confirmation.textContent.includes('无法撤销'), '删除前先核对作品名');
  confirmation.close();
  await until(() => !confirmation.onclose && !q('.js-del-project').disabled, '关闭确认对话框不删除作品');
  q('.js-reader').click();
  q('#readerMask .mode-control').click();
  check(theme() === 'night' && q('#readerMask').open, '阅读中原地切换');
  q('#readerClose').click();
  q('#openComposerBtn').click();
  await until(() => !q('#openingFields').disabled, '草稿读取完毕');
  const draft = q('#openingText');
  draft.value = '不会丢掉的草稿';
  draft.dispatchEvent(new Event('input', { bubbles: true }));
  draft.setSelectionRange(1, 4);
  q('#composerMask .mode-control').click();
  check(q('#openingText') === draft && draft.value === '不会丢掉的草稿' && draft.selectionStart === 1 && draft.selectionEnd === 4, '配色切换保留输入和选择');
  q('#composerClose').click();
  await until(() => !q('#composerMask').open, '正常关闭编辑器');
  await until(() => q('#openingDraftTip').textContent === '已同步到账号', '退出编辑器后最后一笔同步完成');
  await until(() => q('#openComposerBtn').textContent === '继续开篇', '原位置可直接继续开篇');
  for (const w of [320, 1280]) {
    frame.width = w;
    await until(() => frame.contentWindow.innerWidth === w, '检查开篇所在的书架');
    check(!visible('#creatorWorkspace') && !q('#lobbyPanel').textContent.includes('不会丢掉的草稿') &&
      !q('#lobbyPanel').textContent.includes('写新开篇'), '大厅不重复开篇入口或展示草稿正文 ' + w);
    checkLobbyRow(w);
  }
  q('#openComposerBtn').click();
  await until(() => !q('#openingFields').disabled, '重开已同步的草稿');
  check(q('#openingText').selectionStart === 1 && q('#openingText').selectionEnd === 4, '重开草稿找回选区');
  const otherDevice = value => post('writing-drafts/opening', { title: '另一台设备', content: value });
  const remoteDraft = async () => (await (await fetch('/wf/api/writing-drafts/opening')).json()).draft;
  await otherDevice('另一台设备的后半段');
  draft.value = '本机独有的后半段';
  draft.dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => visible('#openingConflict'), '多设备分叉应暂停同步');
  check(q('#openingLocalPreview').textContent.includes(draft.value) &&
    q('#openingCloudPreview').textContent.includes('另一台设备的后半段'), '展示两个版本的完整正文');
  check((await remoteDraft()).content === '另一台设备的后半段', '过期写入不能覆盖账号草稿');
  q('#composerClose').click();
  frame.width = 320;
  await load('wf.html', '#openComposerBtn');
  q('#openComposerBtn').click();
  await until(() => visible('#openingConflict'), '稍后再选应保留冲突');
  check(q('#openingLocalPreview').textContent.includes('本机独有的后半段'), '重载后仍保留本机稿');
  q('#keepOpeningLocal').click();
  await until(() => q('#openingDraftTip').textContent === '已同步到账号', '确认后才使用本机稿');
  check((await remoteDraft()).content === '本机独有的后半段', '同步所选版本');
  const mode = q('#openingMode');
  mode.value = 'ai';
  mode.dispatchEvent(new Event('change', { bubbles: true }));
  check(q('#openingDraftTip').textContent.includes('保留原稿'), '切到空白模式不会清稿');
  mode.value = 'manual';
  mode.dispatchEvent(new Event('change', { bubbles: true }));
  q('#newProjectName').value = '本机的标题';
  q('#newProjectName').dispatchEvent(new Event('input', { bubbles: true }));
  await otherDevice('发布前最后一次改动');
  q('#createProject').click();
  await until(() => visible('#openingConflict'), '过期页面发布前应先确认');
  q('#useOpeningCloud').click();
  check(!q('#openingFields').disabled && q('#openingText').value === '发布前最后一次改动', '确认使用账号稿后可继续写');
  const publishedTitle = '回执中断测试';
  q('#newProjectName').value = publishedTitle;
  q('#newProjectName').dispatchEvent(new Event('input', { bubbles: true }));
  await fetch('/drop-opening-response', { method: 'POST' });
  q('#createProject').click();
  await until(() => !q('#composerMask').open && q('#projectDetail h3')?.textContent.includes(publishedTitle), '创建回执中断后找回原项目');
  const publishedIds = async () => {
    const listed = await (await fetch('/wf/api/projects?summary=1')).json();
    return listed.projects.filter(p => p.name === publishedTitle).map(p => p.id).sort();
  };
  let previousIds = await publishedIds();
  check(previousIds.length === 1 && !(await remoteDraft()), '发布只创建一个项目且不复活开篇草稿');

  // 同名同文的新开篇可以正常创建。只有尚未确认的这一次提交应复用原作品。
  for (const reopen of [false, true]) {
    q('#openComposerBtn').click();
    await until(() => !q('#openingFields').disabled, '新开篇应能独立提交');
    edit('#newProjectName', publishedTitle);
    edit('#openingText', '发布前最后一次改动');
    await fetch('/drop-opening-response', { method: 'POST' });
    await fetch('/fail-once/opening', { method: 'POST' });
    q('#createProject').click();
    await until(() => q('#openingDraftTip').textContent.includes('创建未确认'), '创建及核对同时中断时保留原稿');
    const created = await publishedIds();
    const newId = created.find(id => !previousIds.includes(id));
    check(newId && created.length === previousIds.length + 1, '上次确认后应允许另写同名同文新作');
    if (!reopen) await otherDevice('另一个未发表的开篇');
    edit('#openingMode', 'ai', 'change');
    edit('#openingMode', 'manual', 'change');
    check(q('#createProject').textContent === '重试创建', '切回原稿时显示可重试');
    edit('#openingText', '发布前最后一次改动，暂改');
    check(q('#createProject').textContent === '发布到站内', '实质改稿应允许作为新作提交');
    edit('#openingText', '发布前最后一次改动  ');
    check(q('#createProject').textContent === '重试创建', '撤销后保留重试入口');
    if (reopen) {
      q('#composerClose').click();
      await load('wf.html', '#openComposerBtn');
      q('#openComposerBtn').click();
    } else {
      q('#createProject').click();
    }
    await until(() => !q('#composerMask').open && q('#projectDetail h3')?.textContent.includes(publishedTitle),
      '重试或刷新重开时应直接找回已创建的作品');
    check((await publishedIds()).join() === created.join(), '切换模式、撤销及首尾空格不应导致重复发布');
    check(new URL(frame.contentWindow.location.href).searchParams.get('project') === newId, '返回本次实际发表的作品');
    const remaining = await remoteDraft();
    check(reopen ? !remaining : remaining?.content === '另一个未发表的开篇', '重试不复活原稿，也不删除另一设备的新稿');
    previousIds = created;
  }
  await fetch('/fail-once/worldbooks', { method: 'POST' });
  await load('worldbook.html', '#archiveRetry');
  check(!visible('#emptyState') && !visible('#detailView'), '读取失败不假报空归档');
  q('#archiveRetry').click();
  await until(() => visible('#emptyState'), '归档重试后展示真实空状态');
  check(theme() === 'paper', '归档也继承纸色');

  // 仅在隔离的 SQLite 中使用本次生成的账号，测试收件人选择和管理台翻页。
  // 之前的小说已在冲突测试中被修订成短句。使用独立的长篇验证续读断点。
  const followedTitle = '追更用书' + 'W'.repeat(72);
  const followed = await post('projects', {
    name: followedTitle, openingMode: 'manual', openingText: '月光落在山谷间。\n'.repeat(64),
  });
  const teamUrl = 'projects/' + novel.projectId + '/collaboration/';
  await post(teamUrl + 'recruitment', { isOpen: true, roles: ['校对'], pitch: '共同创作' });
  await post('auth/logout', {});
  const adminLogin = await post('auth/login', admin);
  check(adminLogin.user.emailBound === false && adminLogin.emailBindRequired === false, '管理员未绑定邮箱也能进入工作区');
  frame.width = 667;
  frame.height = 375;
  await load('reader-fixture', '#cfStories');
  await until(() => visible('#btnAccount'), '编辑账号已就绪');
  check(!q('.entry-notices').open && !calls('messages'), '默认不弹窗，也不读取通知内容');
  q('#btnAccount').click();
  q('#noticePreference').click();
  check(!visible('#msgDot') && visible('#noticePreference'), '可静音，仍可进入消息中心');
  q('#noticePreference').click();
  check(localStorage.getItem('wf_notice_mode:admin_ui') === 'popup', '可主动选择进站弹窗');
  await hold('messages');
  await fetch('/fail-once/messages', { method: 'POST' });
  await load('reader-fixture', '.entry-notices-list[aria-busy]');
  const noticeRows = () => doc().querySelectorAll('.entry-notices-list article').length;
  const footer = () => q('.entry-notices [data-read]');
  const noticeLayout = () => [q('.entry-notices').offsetHeight, footer().offsetTop, footer().offsetHeight].join('/');
  const waitingLayout = noticeLayout();
  check(footer().disabled && doc().activeElement === q('#entry-notices-title'), '等待未读时聚焦标题且禁用全部已读');
  await hold('release');
  await until(() => visible('.entry-notices [data-more]') && q('.entry-notices [data-more]').textContent === '重试', '消息失败可重试');
  check(footer().disabled && noticeLayout() === waitingLayout, '加载失败时固定底部操作位置');
  q('.entry-notices [data-more]').click();
  await until(() => noticeRows() === 20, '重试加载未读第一页');
  check(noticeRows() === 20 && visible('.entry-notices [data-more]'), '先筛选未读，再展示前二十条');
  check(noticeLayout() === waitingLayout && footer().offsetHeight >= 44 && footer().getBoundingClientRect().bottom <= 375,
    '横屏已读按钮可见且加载前后位置稳定');
  q('.entry-notices [data-more]').click();
  await until(() => noticeRows() === 21 && !visible('.entry-notices [data-more]'), '加载最早未读消息');
  check(noticeLayout() === waitingLayout && q('.entry-notices-list article:last-child p').textContent === '旧消息0',
    '最近两百条以外的未读消息仍然可见，末页底部操作不移动');
  const projectLink = q('.entry-notices-list a');
  check(projectLink.offsetHeight >= 44 && q('.entry-notices-list time'), '未读消息含时间和可触控的作品链接');
  await load(projectLink.getAttribute('href'), '#projectDetail .project');
  check(!q('.entry-notices').open && q('#msgDot.show') && !calls('messages') &&
    !new URL(doc().URL).searchParams.has('from') && doc().activeElement === q('#projectDetailTitle'),
    '消息链接直达正文，不重复弹窗或清除未读状态');
  frame.width = 320;
  frame.height = 568;
  await hold('messages');
  q('#btnMessages').click();
  await until(() => visible('#messageBody[aria-busy]') && doc().documentElement.clientWidth === 320, '手机消息中心等待载入');
  const inboxSize = () => [q('.messages-modal').offsetHeight, q('#closeMsg').offsetTop].join('/');
  const waitingInbox = inboxSize();
  await hold('release');
  await until(() => visible('#olderUnread'), '消息中心可筛选早期未读');
  check(q('#msgCount').textContent === '21' && q('#msgModalTitle').scrollWidth <= q('#msgModalTitle').clientWidth + 1 &&
    inboxSize() === waitingInbox, '小屏完整显示未读数，读取时关闭按钮保持原位');
  q('#olderUnread').click();
  const inboxRows = () => doc().querySelectorAll('#msgList .notification');
  await until(() => visible('[data-message-action=notice_19]') && q('#messagePage').textContent === '1 / 2', '查看未读第一页');
  const firstNotice = inboxRows()[0];
  const inboxBody = q('#messageBody');
  inboxBody.scrollTop = 239;
  await fetch('/fail-once/messages', { method: 'POST' });
  q('#nextMessages').click();
  await until(() => visible('#messageRetry'), '翻页失败可重试');
  check(inboxRows()[0] === firstNotice && inboxBody.scrollTop === 239 && q('#messagePage').textContent === '1 / 2',
    '失败后保留之前的列表、滚动位置与页码');
  q('#messageRetry').click();
  await until(() => inboxRows().length === 1 && visible('[data-message-action=notice_0]'), '重试显示最早的未读消息');
  const readOne = q('[data-message-action=notice_0]');
  check(readOne.textContent === '标为已读' && readOne.offsetHeight >= 44, '普通消息可以单独标为已读');
  readOne.click();
  readOne.click();
  await until(() => inboxRows().length === 20 && !visible('#messagePage') && q('#msgCount').textContent === '20',
    '标记末页唯一一条后返回有内容的前一页');
  check(calls('messages/notice_0/read') === 1 && !calls('messages/mark-all-read') &&
    q('#msgDot.show') && q('#olderUnread').textContent === '全部通知', '单条已读去重，不影响其余未读和筛选');
  q('#closeMsg').click();
  check(doc().activeElement === q('#btnMessages'), '关闭消息中心时焦点回到原按钮');
  await load('wf.html?project=fixture_1', '.entry-notices-list article');
  check(noticeRows() === 20 && !visible('.entry-notices [data-more]'), '正常访问仍然展示余下未读');
  footer().click();
  await until(() => !q('.entry-notices').open, '隔离账号全部已读');
  await fetch('/notify-more-lines', { method: 'POST' });
  await load('reader-fixture', '.entry-notices-list a');
  await load(q('.entry-notices-list a').getAttribute('href'), '#projectDetail .project');
  const focusedLine = n => q(`.line.relay-focus[data-segment-index="${n - 1}"] .line-number`) === doc().activeElement;
  await until(() => focusedLine(11), '首页通知应进入第二组第 11 段');
  q('#btnMessages').click();
  await until(() => visible('[data-message-action=gift21]'), '加载赠礼通知');
  q('[data-message-action=gift21]').click();
  await until(() => focusedLine(21), '赠礼消息应进入第三组第 21 段');
  await post('messages/mark-all-read', {});
  frame.width = 320;
  frame.height = 740;
  await load('worldbook.html', '#archiveEntrySearch');
  const archiveSearch = q('#archiveEntrySearch');
  archiveSearch.focus();
  archiveSearch.value = 'hai';
  archiveSearch.dispatchEvent(new InputEvent('input', { isComposing: true }));
  const matchCount = () => doc().querySelectorAll('.entry-card:not([hidden])').length;
  check(matchCount() === 2 && archiveSearch === doc().activeElement, '输入法组词时不替换搜索框和既有结果');
  archiveSearch.value = '海岸';
  archiveSearch.dispatchEvent(new CompositionEvent('compositionend', { data: '海岸' }));
  check(matchCount() === 1 && archiveSearch === doc().activeElement, '选词后保留焦点并筛选关键词');
  q('[data-cat="character"]').click();
  check(matchCount() === 0 && visible('#archiveNoMatches') && q('[data-cat="character"]').getAttribute('aria-pressed') === 'true',
    '分类与搜索共同生效且有空状态');
  check(q('#exportTxtBtn').getBoundingClientRect().right <= 320, '长词条不挤走导出按钮');
  await load('wf.html?project=' + novel.projectId, '#projectDetail .project');
  check(!calls('admin/users') && !calls('admin/projects'), '管理台未打开时不加载列表');
  scopeButton('mine').click();
  const works = () => [...doc().querySelectorAll('#projectBriefList [data-project-brief-id]')];
  await until(() => scopeReady('mine') && works().length === 24 && !bookButton('fixture_25'), '同一个目录列出 24 部作品，仍排除已撤下的书');
  check(new Set(works().map(row => row.dataset.projectBriefId)).size === 24 && works().every(row => row.querySelector('.brief-role')),
    '每部只出现一次并显示自己在作品中的角色');
  await post('projects/' + followed.projectId + '/subscription', {});
  const initialStory = q('#projectDetail .project');
  scopeButton('subscribed').click();
  await until(() => scopeReady('subscribed') && bookButton(followed.projectId), '我在追更只列出所追作品');
  check(works().length === 1 && doc().documentElement.scrollWidth <= 320 && bookButton(followed.projectId).offsetHeight >= 44,
    '追更列表长标题不挤压主操作');
  check(!calls('community/feed') && !calls('community/plaza') && !calls('community/subscriptions') &&
    q('#projectDetail .project') === initialStory, '筛选不加载旧分区数据，不打断当前阅读');
  const storyRoute = 'projects/' + followed.projectId;
  const storyCalls = calls(storyRoute);
  bookButton(followed.projectId).click();
  await until(() => q('#projectDetail .project')?.dataset.id === followed.projectId, '从追更打开详情');
  q('.js-reader').click();
  await until(() => q('#readerMask').open, '追更作品打开沉浸阅读');
  check(q('#readerBookTitle').textContent === followedTitle && calls(storyRoute) === storyCalls + 1, '阅读复用已加载的作品');
  check(q('#readerShell').scrollHeight > q('#readerShell').clientHeight + 300, '追更测试的正文应能滚动');
  q('#readerShell').scrollTop = 280;
  q('#readerClose').click();
  check(scopeReady('subscribed') && doc().activeElement === q('.js-reader'), '关闭阅读回到原作品');
  q('.js-reader').click();
  await until(() => q('#readerMask').open && Math.abs(q('#readerShell').scrollTop - 280) <= 2, '追更作品沿用阅读断点');
  q('#readerClose').click();
  q('.js-story-more').click();
  q('.js-project-subscription').click();
  await until(() => q('#lobbyStatus').textContent.includes('还没有追更作品'), '取消后不残留旧作品');
  check(q('.js-project-subscription').textContent === '追更作品' && q('.subscriber-count').textContent === '0',
    '详情追更按钮和人数同步');
  q('.js-story-more').click();
  scopeButton('all').click();
  await until(() => scopeReady('all'), '返回全部作品');
  const storyBar = q('.project-reading-actions');
  const actions = [...storyBar.querySelectorAll('button')];
  const moveAction = key => doc().activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  check(storyBar.getAttribute('role') === 'toolbar' && actions.length === 7 &&
    actions.filter(button => button.tabIndex === 0).length === 1, '作品工具栏按权限分组且只占一个 Tab 位置');
  for (const width of [320, 568, 980, 1280, 320]) {
    frame.width = width;
    await until(() => frame.contentWindow.innerWidth === width, '作品操作区切换宽度');
    const short = actions.filter(button => button.offsetHeight);
    check(short.length === 3 && storyBar.offsetHeight <= 44 && !visible('#storyTools') &&
      short.every(button => button.offsetHeight === 44 && button.scrollWidth <= button.clientWidth + 1) &&
      storyBar.scrollWidth <= storyBar.clientWidth + 1, width + 'px 首行只保留续写、阅读和更多');
    q('.js-story-more').click();
    check(storyBar.offsetHeight <= 146 && visible('#storyTools') &&
      actions.every(button => button.offsetHeight >= 44 && button.scrollWidth <= button.clientWidth + 1) &&
      storyBar.scrollWidth <= storyBar.clientWidth + 1, width + 'px 更多操作展开不截断');
    q('.js-story-more').click();
  }
  actions[0].focus();
  moveAction('End');
  check(doc().activeElement === q('.js-story-more'), 'End 跳过隐藏操作');
  q('.js-story-more').click();
  moveAction('End');
  check(doc().activeElement === q('.js-manage-project'), 'End 定位管理作品');
  q('.js-manage-project').click();
  moveAction('Escape');
  check(!visible('#projectManagement') && doc().activeElement === q('.js-manage-project'), '管理入口按 Escape 可收起');
  moveAction('Escape');
  check(!visible('#storyTools') && doc().activeElement === q('.js-story-more'), '再次 Escape 收起更多并回焦');
  moveAction('Home');
  moveAction('ArrowRight');
  check(doc().activeElement === q('.js-reader') && q('.js-reader').tabIndex === 0, '按方向键移动工具栏焦点');
  q('.js-story-more').click();
  const subscribe = q('.js-project-subscription');
  const storyLines = q('.project-lines');
  const subscriptionState = () => fetch('/subscription-check/' + followed.projectId).then(res => res.json());
  const beforeWrite = await subscriptionState();
  const writes = calls(storyRoute + '/subscription');
  subscribe.click();
  subscribe.click();
  check(doc().activeElement === subscribe && subscribe.getAttribute('aria-busy') === 'true', '追更请求中仍保留焦点');
  q('.js-reader').click();
  await until(() => subscribe.textContent === '取消追更' && q('.subscriber-count').textContent === '1', '追更回执');
  const afterWrite = await subscriptionState();
  check(calls(storyRoute + '/subscription') === writes + 1 && q('.project-lines') === storyLines &&
    afterWrite.writes === beforeWrite.writes + 1 && beforeWrite.total === 0 && afterWrite.total === 1,
    '双击只发起一次追更，服务端只有一条记录，保留原正文');
  q('#readerClose').click();
  check(doc().activeElement === q('.js-reader'), '追更回执不打断从阅读器返回');
  q('[data-lobby-scope="subscribed"]').click();
  await until(() => q('#projectBriefList').getAttribute('aria-busy') === 'false' && bookButton(followed.projectId),
    '追更中筛选显示刚才的作品');
  storyBar.scrollIntoView({ block: 'center', behavior: 'instant' });
  const actionTop = storyBar.getBoundingClientRect().top;
  subscribe.click();
  await until(() => subscribe.textContent === '追更作品' && q('.subscriber-count').textContent === '0' &&
    !bookButton(followed.projectId), '原地取消追更，同时更新筛选结果');
  await tick();
  check(Math.abs(storyBar.getBoundingClientRect().top - actionTop) <= 2 && doc().activeElement === subscribe,
    '追更书架变短不移动正在操作的按钮');
  q('[data-lobby-scope="all"]').click();
  check(visible('#btnAdmin') && !visible('#mandatoryEmailBindArea'), '未绑定邮箱的管理员可直接打开管理台');
  q('#btnAdmin').click();
  const countRows = () => doc().querySelectorAll('.admin-record').length;
  await until(() => countRows() === 12, '管理员项目分页');
  check(!calls('admin/users') && q('#adminPrev').disabled && !q('#adminNext').disabled, '项目页按需加载');
  q('#adminNext').click();
  await until(() => countRows() === 12 && !q('#adminPrev').disabled && !q('#adminNext').disabled, '中间页双向翻页');
  q('#adminNext').click();
  await until(() => countRows() === 8 && q('#adminNext').disabled, '最后一页应含三次独立创建的项目');
  const search = value => {
    q('#adminSearch').value = value;
    q('#adminSearch').dispatchEvent(new Event('input', { bubbles: true }));
  };
  search('试阅');
  await until(() => countRows() === 1 && q('#adminPrev').disabled, '按书名搜索应重置页码');
  q('.admin-record summary').click();
  check(visible('[data-admin-command=pin]') && !q('[data-admin-command=unpin]'), '只展示可用置顶操作');
  q('[data-admin-command=pin]').click();
  await until(() => Boolean(q('[data-admin-command=unpin]')), '置顶后保留筛选并刷新状态');
  q('[data-admin-view=users]').click();
  search('site_ui');
  await until(() => countRows() === 1 && Boolean(q('[data-admin-command=message]')), '按用户名定位收件人');
  q('.admin-record summary').click();
  q('[data-admin-command=message]').click();
  check(q('#adminMessageDialog').open && q('#msgTarget').textContent === account.username, '消息明确显示收件人');
  check(doc().documentElement.scrollWidth <= 320, '窄屏管理台不溢出');
  q('#msgContent').value = '隔离测试消息';
  q('#adminMessageForm').requestSubmit();
  q('#adminMessageForm').requestSubmit();
  await until(() => !q('#adminMessageDialog').open, '本地消息发送成功');
  const applied = await post(teamUrl + 'applications', { role: '校对', message: '申请校对这部作品' });
  check(calls('admin/messages') === 1, '重复提交只发送一次');
  q('#closeAdminPanel').click();
  check(!visible('#adminPanel') && doc().activeElement === q('#btnAdmin'), '收起管理台并恢复焦点');
  check(visible('#adminCenter') && q('.staff-link')?.href.endsWith('/admin.html'), '管理员入口同时在作品大厅和账号菜单');
  q('#adminCenter').click();
  await until(() => visible('#stage .chart button'), '管理中心直接显示运营统计');
  check(doc().querySelectorAll('#nav a').length === 8 && doc().documentElement.scrollWidth <= 320,
    '窄屏管理中心显示八个分区，内容不溢出');
  q('#menu').click();
  check(visible('#drawer') && q('#menu').getAttribute('aria-expanded') === 'true', '展开窄屏管理导航');
  q('#menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(!visible('#drawer') && doc().activeElement === q('#menu'), 'Esc 关闭管理导航并恢复焦点');
  q('[data-days="30"]').click();
  check(doc().querySelectorAll('.chart button').length === 30, '运营概览切换到近 30 天');
  q('[data-metric="views"]').click();
  check(q('[data-series="views"]').getAttribute('aria-pressed') === 'true', '指标选择联动图表');
  q('[data-step="-1"]').click();
  check(q('.chart button:nth-child(29)').tabIndex === 0 && q('#point').textContent.includes('浏览量'), '窄屏逐日查看昨日浏览');
  q('.chart button[tabindex="0"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
  check(q('.chart button:first-child').tabIndex === 0 && q('[data-step="-1"]').disabled, '方向导航首日边界');
  check(doc().documentElement.scrollWidth <= 320, '30 天趋势与切换按钮不超出窄屏');
  for (const [section,ready] of Object.entries({
    users:'.record .account-row', projects:'.lib-toggle', comments:'.list',
    featured:'.lib-list', support:'.lib-list', notices:'input[name="banner"]', audit:'article',
  })) {
    q('#menu').click();
    q('#nav a[href="#'+section+'"]').click();
    await until(() => visible('#stage '+ready), '管理中心打开 '+section);
    check(doc().documentElement.scrollWidth <= 320, '管理中心窄屏 '+section);
    if (section==='users') {
      const action = q('[data-action="mute"]');
      check(!!action && !visible('[data-action="mute"]'), '账号操作默认收起');
      action.closest('article').querySelector('.manage').click();
      await until(()=>visible('[data-action="mute"]'), '展开普通账号可进行禁言');
      q('select').value='admin';
      q('select').dispatchEvent(new Event('change'));
      await until(()=>!q('[data-action="mute"]') && !!q('.account-row .staff'), '只筛选管理员账号');
      check(!q('[data-action="delete"]'), '不能删除管理员');
    }
    if (section==='notices') {
      q('[name="title"]').value='本地预览';
      q('textarea').value='<b>仅预览，不发送</b>';
      q('textarea').dispatchEvent(new Event('input', {bubbles:true}));
      check(q('.preview pre').textContent===q('textarea').value && !q('.preview pre b'), '内容预览按纯文本显示');
      q('[name="banner"]').click();
      check(q('.preview button').disabled, '未选渠道不能发出公告');
      q('[name="inbox"]').click();
      check(q('.delivery').textContent.includes('无法撤回'), '群发前提示不可撤回');
      q('#stage form').requestSubmit();
      await until(()=>visible('#ask[open]'), '发布通知需确认范围');
      q('#ask [value=cancel]').click();
      await tick();
      check(calls('admin/broadcasts')===1, '取消预览没有提交公告');
    }
    if (section==='audit') {
      q('.audit-filter input').value='不匹配任何站务记录-测试';
      q('.audit-filter input').dispatchEvent(new Event('input'));
      check(!q('.audit-record') && visible('.clear-audit'), '没有匹配记录时显示清除筛选');
      q('.clear-audit').click();
      check(visible('.audit-record') && !!q('.audit-record dt'), '时间线和中文详情恢复');
    }
  }
  await post('auth/logout', {});
  await post('auth/login', account);
  q('#reload').click();
  await until(()=>visible('#gate a') && !q('#stage article'), '切换到普通账号时清空后台');
  const noticeOwner = (await (await fetch('/wf/api/auth/me')).json()).user.id;
  localStorage.setItem('wf_notice_mode:' + noticeOwner, 'popup');
  await load('wf.html', '.entry-notices[open] .entry-notices-list strong');
  check(q('.entry-notices-list').textContent.includes('隔离测试消息') && calls('messages') === 1, '目标账号仅拉取一次新消息');
  q('.entry-notices [data-read]').click();
  await until(() => !q('.entry-notices').open && !q('#msgDot.show'), '标记已读后消息角标同步消失');
  q('#btnMessages').click();
  const teamAction = '#msgList [data-kind="collaboration"] [data-message-action]';
  await until(() => visible(teamAction), '收到团队申请通知');
  q(teamAction).click();
  await until(() => visible('#collaborationTeam .requested [data-decision="accept"]'), '通知直达对应的入队申请');
  check(q('#collaborationTeam .requested').dataset.teamRequest === applied.id, '高亮通知所指申请');
  q('#closeCollaboration').click();

  q('#openComposerBtn').click();
  await until(() => visible('#openingText:enabled'), '返回测试的开篇输入框');
  const unsent = '留在这个标签页的原文';
  const field = q('#openingText');
  field.value = unsent;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.focus();
  field.setSelectionRange(2, 5, 'backward');
  const tab = frame.contentWindow;
  const transition = type => tab.dispatchEvent(new PageTransitionEvent(type, { persisted: true }));
  transition('pagehide');
  check(getComputedStyle(field).visibility === 'hidden', '缓存快照遮住原账号的编辑内容');
  await post('auth/logout', {});
  await post('auth/login', admin);
  transition('pageshow');
  await until(() => visible('.session-guard [data-later]'), '账号变更时保留未提交编辑');
  check(getComputedStyle(field).visibility === 'hidden', '新账号不显示旧稿');
  field.setSelectionRange(0, 0); // 模拟移动浏览器失焦时折叠选区。
  await post('auth/logout', {});
  await post('auth/login', account);
  q('.session-guard [data-recheck]').click();
  await until(() => !q('.session-guard').open, '切回原账号恢复编辑');
  check(field.value === unsent && field.selectionStart === 2 && field.selectionEnd === 5 &&
    field.selectionDirection === 'backward' && doc().activeElement === field,
    '返回原账号时选区、输入与焦点一致');

  // A new story must be released by its author and then chosen separately
  // by an editor. Its reader should work with no cookie and no preview seed.
  localStorage.setItem('wf_notice_mode:' + noticeOwner, 'dot');
  const firstSentence = '这趟车的终点站已经拆了。';
  const lastSentence = '可每到星期五，售票员还是会在最后一排留一个位置。';
  const edition = await post('projects', {
    name: '读到车站', openingMode: 'manual', openingText: firstSentence + lastSentence + '\n\n站台上，空无一人。',
  });
  await load('wf.html?project=' + edition.projectId, '.js-reading-toggle');
  q('.js-reading-toggle').click();
  q('.js-reading-byline').value = '等车的人';
  q('.js-reading-decision').click();
  await until(() => visible('.public-reading a'), '作者署名授权后可打开公开页');
  const publicPath = 'shelf.html?story=' + edition.projectId;
  await load(publicPath, '#bookLines p');
  check(!visible('#staffPick') && !visible('#photoDesk'), '普通作者不能选择首页配图');
  await post('auth/logout', {});
  await post('auth/login', admin);
  await load(publicPath, '#staffPick');
  check(doc().querySelectorAll('#prints button').length === 6, '编辑可以从六张成片中选择');
  q('[data-photo="gate"]').click();
  q('#staffPick').click();
  await until(() => q('#staffPick').textContent.includes('撤下'), '编辑选入首页');
  q('[data-photo="cape"]').click();
  check(visible('#savePhoto'), '更换精选配图');
  q('#savePhoto').click();
  await until(() => q('#bookFeedback').textContent.includes('更换'), '编辑保存配图');
  await post('admin/projects/' + edition.projectId + '/pin', {});
  check(visible('#issueForm'), '编辑可标注小红书期号');
  q('#issueNumber').value = '1';
  q('#issueForm button').click();
  await until(() => q('#bookFeedback').textContent.includes('置顶') && !visible('#catalogue'), '管理精选后仍停留在独立阅读页');
  check(q('#bookInfo').textContent.includes('小红书第 01 期'), '原刊期号可见');
  await post('auth/logout', {});
  // Visit the same static routes used by readers and signed-in writers.
  await loadSection('home', '#joinRelay');
  check(q('#readFeature').href.endsWith(publicPath) &&
    q('#joinRelay').href.endsWith('/wf.html?project=' + edition.projectId + '&from=edition') &&
    q('#featureTitle').textContent === '读到车站', '主页从公开置顶项目生成独立的阅读和接力入口');
  check(q('.journey-nav [aria-current]').textContent === '主页' &&
    q('.home-brand').href === location.origin + '/' && !visible('#study') && !calls('creator/workspace'),
    '主页和精选分开，访客无需查站内稿件');
  const routes = [...doc().querySelectorAll('.serial-print, .route-list a')];
  const categories = [...doc().querySelectorAll('.routes section')];
  check(q('#novelTitle').textContent === '流浪小说' && q('.serial-print').textContent.includes('进入作品大厅') &&
    !q('.novel-links') &&
    categories.map(section => section.querySelector('h2').textContent).join('|') === '创作|生活' &&
    categories.every(section => section.querySelectorAll('.route-list a').length === 3),
    '流浪小说一个入口，创作和生活各三个入口');
  check(routes.map(a => a.getAttribute('href').slice(2)).join('|') === [
    'wf.html',
    'studio.html?resume=book', 'wf.html?next=practice.html%23write', 'studio.html?kind=note',
    'wf.html?next=life.html%23day', 'wf.html?next=journal.html', 'things.html',
  ].join('|'), '作品大厅和两主题均直达或保留登录目标');
  check(q('#privateWriting small').textContent === '分章写小说' &&
    q('.route-list a[href$="studio.html?kind=note"] small').textContent === '随手记片段',
    '无私稿时保留主页的写作和笔记用途说明');
  const homeLinks = [...doc().querySelectorAll('a[href]')].filter(a => a.offsetHeight).map(a => a.href);
  check(new Set(homeLinks).size === homeLinks.length && !q('#thingCard,#shelfPreview .rubric a') &&
    !calls('things'), '主页没有重复的栏目链接或独立征集卡');
  for (const width of [320, 390, 610, 741, 960, 1280]) {
    frame.width = width;
    await until(() => frame.contentWindow.innerWidth === width, '等待主页窗口调整');
    check(doc().documentElement.scrollWidth <= width && routes.every(a => a.offsetHeight >= 44 &&
      a.scrollWidth <= a.clientWidth), width + 'px 主页无横滚、入口无裁切');
    if (width === 390) check(q('#lifeTitle').getBoundingClientRect().bottom < 740, '手机首屏可见四分区和两主题');
  }
  check(!visible('#passage') && !visible('#newBooks'), '唯一的公开故事不在主页重复展示');
  check(!doc().querySelector('a[href="./shelf.html"],a[href*="openOpening"]'), '主页只从作品大厅进入找书和写新开篇');
  routes[0].click();
  await until(() => visible('#hallLogin') && visible('.plates a'), '访客进作品大厅直接浏览');
  check(doc().URL.endsWith('/wf.html') && q('#cfStories').textContent === '作品大厅' &&
    !visible('#loginForm') && !calls('projects') && !calls('creator/workspace') && calls('public/stories') === 1,
    '访客大厅只取公开作品，不加载登录工作台');
  frame.width = 320;
  await until(() => frame.contentWindow.innerWidth === 320, '大厅缩至窄屏');
  check(visible('#hallOpening') && q('#hallOpening').href.endsWith('/wf.html?openOpening=1') &&
    doc().documentElement.scrollWidth <= 320, '访客大厅可直接写新开篇');
  q('#hallLogin').click();
  await until(() => visible('#loginForm'), '大厅保留主动登录');
  check(q('#loginDestination a').href === location.origin + '/wf.html', '登录页也可回大厅免登录读故事');
  frame.width = 390;
  await load('wf.html#plaza', '#loginForm');
  check(doc().URL.endsWith('#plaza') && !calls('projects') && !calls('public/stories'), '旧广场直链不误入访客大厅');
  for (const [hash, label] of [['plaza','等待接力'],['activity','我在追更'],['works','我参与的']]) {
    await loadSection('home', '#joinRelay');
    await load('wf.html?login=1#' + hash, '#loginForm');
    check(q('#loginDestination').textContent === '登录或注册后进入作品大厅 · ' + label, '旧链接登录页标明' + label);
  }
  q('#loginUser').value = account.username;
  q('#loginPass').value = account.password;
  q('#loginForm').requestSubmit();
  await until(() => scopeReady('mine'), '从旧的我的作品登录回到对应筛选');
  check(doc().URL.endsWith('/wf.html?scope=mine'), '登录后清除登录提示参数并保留筛选');
  for (const [hash, scope] of [['activity', 'subscribed'], ['plaza','open']]) {
    await load('wf.html?login=1#' + hash, '#projectsPanel');
    await until(() => scopeReady(scope), '已有登录直达' + hash);
    check(doc().URL.endsWith('/wf.html?scope=' + scope) && !visible('#loginForm'), '旧书签改为筛选地址');
  }
  await load('shelf.html?hall=1', '#projectsPanel');
  check(doc().URL.endsWith('/wf.html') && !visible('#loginForm'), '已有账号打开访客大厅地址后自动回到站内大厅');
  await loadSection('home', '#joinRelay', false);
  await until(() => calls('creator/workspace'), '主页只载入一次当前写作进度');
  check(calls('creator/workspace') === 1 && !calls('messages') && q('#returning').childElementCount <= 1, '主页不重复展示消息中心的通知');
  check(q('[data-target="practice.html#write"]').href.endsWith('/practice.html#write') &&
    q('[data-target="life.html#day"]').href.endsWith('/life.html#day') &&
    q('[data-target="journal.html"]').href.endsWith('/journal.html') && !visible('[data-sign-in]'),
    '登录后直接去练笔、清单与日记');
  await loadSection('study', '.desk-side [href="./practice.html#history"]', false);
  const archiveToggle = q('#toggleFinished');
  const archiveLink = q('.desk-side a[href="./journal.html"]');
  const archiveStyle = element => frame.contentWindow.getComputedStyle(element);
  check(archiveToggle.offsetHeight >= 44 && archiveToggle.offsetHeight === archiveLink.offsetHeight &&
    ['fontFamily', 'fontSize', 'fontWeight'].every(key => archiveStyle(archiveToggle)[key] === archiveStyle(archiveLink)[key]),
    '书房共同完成的故事与同组档案入口的字号、字形和行高一致');
  check([...doc().querySelectorAll('#studyDesk .cf-choices button')].map(el => el.textContent).join('|') === '在写|读过|收藏' &&
    !q('#studyDesk .cf-more, #study a[href*="#activity"], #study a[href*="#works"]') &&
    visible('.desk-side [href$="scope=mine"]') && visible('.desk-side [href$="scope=subscribed"]') &&
    q('.desk-side').querySelectorAll('a').length === 7 && visible('.desk-side a[href="./journal.html"]'), '书房三项与档案独立，可直达参与和追更的作品');
  await post('auth/logout', {});
  frame.width = 320;
  const guestHistory = 'wf_public_recent_v1:guest';
  const savedHistory = localStorage.getItem(guestHistory);
  localStorage.setItem(guestHistory, JSON.stringify([{ id:edition.projectId, title:'读到车站',
    position:'1-1', updatedAt:Date.now(), atEnd:false }]));
  await loadSection('home', '#joinRelay');
  check(q('#readFeature').href.endsWith(publicPath + '&resume=1') && !visible('#returning'),
    '上次读到的故事已在主页展示时合并续读入口');
  if (savedHistory === null) localStorage.removeItem(guestHistory);
  else localStorage.setItem(guestHistory, savedHistory);
  await loadSection('study', '#studyDesk .cf-choices');
  check(!visible('#front') && !calls('public/stories') && q('.journey-nav [aria-current]').textContent === '书房' &&
    doc().documentElement.scrollWidth <= 320 && visible('.new-book'), '书房有单独的目录，保持小屏可用');
  for (const oldUrl of ['shelf.html?desk=1', 'home.html?desk=drafts']) {
    const previous = doc();
    frame.src = '/' + oldUrl;
    await until(() => doc() !== previous && visible(inDrafts) && doc().URL.endsWith('/study.html'), '旧书房入口 ' + oldUrl);
    check(!calls('creator/workspace') && !calls('public/stories'), '访客书房回跳不读取私人稿件或作品列表');
  }
  frame.width = 360;
  const cover = async () => {
    await new Promise(resolve => { frame.onload = resolve; frame.src = '/index.html'; });
    await until(() => visible('#leaf'), '访客读首页');
    check(!q('nav,.home-header,.cf-index,.entry-notices') && calls('auth/me') === 0 &&
      calls('public/stories') === 1 && !calls('messages'), '封面只读取精选，不显示功能入口');
    check(q('#quote').textContent === lastSentence && q('#opening').textContent === firstSentence &&
      q('.source').textContent.includes('等车的人'), '首页原文与公开署名');
    check(q('a#enterSite[href="./home.html"]')?.textContent.includes('进入网站'), '进入网站固定指向站内主页');
    check(!q('#readOn') && !doc().body.textContent.includes('阅读全文') &&
      q('#leafLink').href === new URL(publicPath, location.origin).href, '活动图文指向免登录阅读页');
    check(visible('#relayNotice') && q('#relayNotice').textContent === '小红书第01期接力活动进行中' &&
      q('#joinRelay').textContent === '前往续写' &&
      q('#joinRelay').href === location.origin + '/wf.html?project=' + edition.projectId + '&from=edition',
      '活动入口使用本期真实作品编号');
  };
  await cover();
  await until(() => visible('#print img.ready') && q('#print img').src.includes('/photos/cape.webp'), '首页显示编辑选定的图片');
  await checkCommaTypeface('index.html');
  for (const [w,h] of [[320,568],[390,844],[568,320],[600,800],[720,620],[1600,580],[1200,707],[1280,720]]) {
    frame.width = w;
    frame.height = h;
    await until(() => frame.contentWindow.innerWidth === w, '精选页尺寸');
    const img = q('#print img').getBoundingClientRect();
    const quote = q('#quote').getBoundingClientRect();
    check(doc().documentElement.scrollWidth <= w, w + 'px 精选无需横滚');
    check(q('#relayNotice').getBoundingClientRect().bottom <= q('#joinRelay').getBoundingClientRect().top &&
      q('#joinRelay').offsetHeight >= 44, w + 'px 活动文字在续写按钮上方');
    const footerTop = q('.edition footer').getBoundingClientRect().top;
    check(footerTop >= Math.max(q('.source').getBoundingClientRect().bottom, q('#print figcaption').getBoundingClientRect().bottom),
      w + 'px 活动栏不遮挡作品署名和插图说明');
    if (h >= 700) {
      check(h - q('#joinRelay').getBoundingClientRect().bottom >= h * .08, w + 'px 活动按钮下方保留留白');
    }
    for (const id of ['#enterSite', '#joinRelay']) {
      const link = q(id);
      const rect = link.getBoundingClientRect();
      check(rect.left >= 0 && rect.right <= w + 1 && rect.top >= 0 && rect.bottom <= h + 1 &&
        link.contains(doc().elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
        w + 'px 首屏入口可直接点击 ' + id);
    }
    check(img.width > 110 && img.height > 100 && (img.bottom <= quote.top || img.left >= quote.right - 1),
      w + 'px 摄影与故事不可重叠');
  }
  q('#print img').click();
  await until(() => visible('#bookLines p') && frame.contentWindow.WF_SITE_CONFIG.currentAccount() === 'guest',
    '访客直接点精选摄影阅读公开作品');
  check(doc().URL.endsWith(publicPath) && !visible('#loginForm') && !calls('projects/' + edition.projectId) &&
    !calls('projects/' + edition.projectId + '/claim'), '不进入登录或站内详情，不自动接笔');
  await checkCommaTypeface(publicPath);
  check(q('#bookLines').textContent.includes('站台上') && q('#bookLines .author').textContent.includes('等车的人') &&
    !visible('#staffPick') && !visible('#photoDesk'), '访客看到全文与逐笔署名');
  check(!visible('#catalogue') && !visible('#shelfSearch') && !calls('public/stories') &&
    calls('public/stories/' + edition.projectId) === 1 && !visible('#otherBook'), '短篇直达只读取一篇，不再加载书架或重复推荐');
  check(!visible('#bookNames') && visible('#bookLines .author'), '一笔短篇保留署名，不重复显示开关');
  check(!visible('#relayRules') && visible('#takePen'), '读者可选择是否了解接力规则');
  q('#takePen').click();
  check(visible('#relayRules') && q('#relayRules').textContent.includes('用户名') &&
    q('#relayLimit').textContent.includes('24 小时') && q('#visitDiscussion').href.endsWith('wf.html?project=' + edition.projectId + '&from=edition') &&
    !calls('projects/' + edition.projectId + '/claim') && doc().URL.endsWith(publicPath), '无需登录即能了解接笔规则且不领笔');
  check(q('#relayRules').getBoundingClientRect().bottom <= frame.contentWindow.innerHeight, '规则在屏内展开');
  q('#takePen').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  check(!visible('#relayRules') && doc().activeElement === q('#takePen'), '收起接笔规则，焦点回到原按钮');
  q('#shelfBack').click();
  await until(() => visible('.plates em') && !visible('#openBook'), '从精选进入的文章可回作品大厅');
  check(!visible('#chance') && q('.plates a').getBoundingClientRect().width >= .95 * q('.plates').clientWidth,
    '仅一篇时占用整行，不提供无意义的随机跳转');
  check(visible('#shelfToggle') && !visible('#shelfTools') && !q('.plates a').textContent.includes('站台上'),
    '书架初见只展示作品，节选停在句末');
  q('#shelfToggle').click();
  check(visible('#shelfSearch') && visible('[data-filter=all]') && doc().activeElement === q('#shelfQuery'),
    '展开查找时输入框获得焦点');
  q('#shelfQuery').value = '不会匹配的笔名';
  q('#shelfSearch button[type=submit]').click();
  await until(() => q('.shelf-status').textContent.includes('没找到'), '按公开署名查找空结果');
  q('#shelfQuery').value = '等车的人';
  q('[data-filter=open]').click();
  await until(() => visible('.plates a') && q('.plates a strong').firstChild.textContent === '读到车站' &&
    q('.plates a strong em')?.textContent === '置顶', '等人接笔与署名搜索叠加，保留置顶标签');
  q('.plates a').click();
  await until(() => visible('#bookLines p') && doc().activeElement === q('#bookName'), '从书架打开公开全文，标题接收焦点');
  check(doc().URL.endsWith(publicPath) && !visible('#meet') && !q('.plates').childElementCount,
    '链接不夹带检索词，正文下方不重复书架');
  q('#shelfBack').click();
  await until(() => visible('.plates a') && doc().activeElement === q('.plates a'), '回到原来选中的作品');
  check(q('#shelfQuery').value === '等车的人' && q('[data-filter=open]').getAttribute('aria-pressed') === 'true' &&
    visible('#shelfTools') && !q('#bookLines').textContent && !q('#bookName').textContent, '恢复署名和筛选，不留上次的全文');
  q('[data-filter=ended]').click();
  q('#shelfClear').click();
  await until(() => q('.shelf-status').textContent.includes('还没有完结篇'), '清空后保留完结筛选');
  check(q('#shelfToggle').textContent === '重置', '筛选中提示重置');
  q('#shelfToggle').click();
  await until(() => visible('.plates a') && !visible('#shelfTools') && doc().activeElement === q('#shelfToggle'),
    '重置恢复完整书架并收起筛选');
  q('.plates a').click();
  await until(() => visible('#bookLines .passage + .passage p'), '回到作品继续阅读');
  q('#bookLines .passage + .passage p').click();
  const bookmark = '#bookLines button[data-position="1-1"][aria-pressed=true]';
  check(visible(bookmark), '选择第二段放置红逗号');
  q('#openBook [data-focus]').click();
  check(!visible(bookmark) && !visible('#bookEnd') && !visible('#visitDiscussion') &&
    getComputedStyle(q('#bookLines p')).fontFamily.includes('WF Comma Ink'), '专注时正文同色、页边标记与接笔工具隐去');
  q('#openBook [data-focus]').click();
  check(visible(bookmark) && visible('#takePen') && !getComputedStyle(q('#bookLines p')).fontFamily.includes('WF Comma Ink'), '退出专注恢复逗号与位置');
  q('#saveBook').click();
  check(q('#saveBook').getAttribute('aria-pressed') === 'true', '阅读页明确已收藏');
  await openStudy();
  q('[data-list="recent"]').click();
  await until(() => visible('.cf-pages a') && q('.cf-pages').textContent.includes('读到车站'), '读过保留本机阅读记录');
  q('[data-list="marks"]').click();
  await until(() => visible('.cf-pages a') && q('.cf-pages').textContent.includes('读到车站'), '访客本机收藏');
  check(q('.cf-bookmark small').textContent.includes('第 2 段'), '收藏保留上次标记的位置');
  q('.cf-bookmark button').click();
  const hasBookmark = () => JSON.parse(localStorage.getItem('wf_public_shelf_v1:guest') || '[]')
    .some(entry => entry.id === edition.projectId);
  check(!visible('.cf-bookmark a') && !hasBookmark(), '直接移除本机收藏');
  q('.cf-bookmark button').click();
  check(visible('.cf-bookmark a') && hasBookmark(), '可撤销移除收藏');
  q('.cf-bookmark a').click();
  await until(() => visible(bookmark) && q('#saveBook').getAttribute('aria-pressed') === 'true',
    '从收藏返回作品时保留页边标记及收藏状态');
  check(!visible('#otherBook'), '仅一部作品时不显示下一篇');
  await fetch('/fail-once/photo', { method: 'POST' });
  await cover();
  await until(() => !visible('#print'), '图片缺失时保留文章并还原纯文字构图');
  check(visible('#joinRelay'), '图片缺失时仍可前往续写');
  q('#enterSite').click();
  await until(() => visible('#front') && visible('#joinRelay') && frame.contentWindow.WF_SITE_CONFIG.currentAccount() === 'guest',
    '访客直接进入站内主页');
  check(doc().URL === location.origin + '/home.html' && !q('#openBook'), '进站不指定作品或打开阅读器');
  check(q('#joinRelay').href === location.origin + '/wf.html?project=' + edition.projectId + '&from=edition' &&
    q('#series').textContent.includes('小红书第01期接力活动进行中') &&
    q('#feature').getBoundingClientRect().bottom <= q('.routes').getBoundingClientRect().top + 1,
    '小红书接力排在创作和生活之前且直达作品详情');
  await checkCommaTypeface('home.html');
  check(doc().querySelectorAll('[data-sign-in]').length === 1 && doc().querySelectorAll('a[href="./"]').length === 1 &&
    !q('#hubAssistant') && visible('.home-header #assistantToggle'), '登录、编辑精选和助手各保留一个入口');
  check(q('#joinRelay').textContent.includes('前往续写'), '主页和编辑精选使用同一续写入口');
  for (const [section, print] of [['#create', 'angler'], ['.serial-print', 'bench'], ['#life', 'cat']]) {
    const photo = q(section + ' img');
    check(photo.src.endsWith('/photos/' + print + '.webp?v=1') && getComputedStyle(photo).objectFit === 'cover',
      section + ' 使用原黑白摄影横幅');
  }
  for (const [w, h] of [[320,568],[390,844],[568,320],[741,900],[960,700],[1280,720]]) {
    frame.width = w;
    frame.height = h;
    await until(() => frame.contentWindow.innerWidth === w && frame.contentWindow.innerHeight === h, '等待站内主页视口变化');
    checkMasthead();
    check(doc().documentElement.scrollWidth <= w && !q('.cf-index, #study, #deskLinks') &&
      visible('.home-header [data-sign-in]'), w + 'px 主页无横滚或重复书房目录');
    const controls = [...doc().querySelectorAll('.journey-foot a, .serial-print, .route-list a')];
    check(controls.length === 9 && q('.journey-foot a[download]') && q('.journey-foot a[href$="help.html"]'),
      w + 'px 七个独立入口，保留下载与反馈');
    for (const link of controls) {
      const rect = link.getBoundingClientRect();
      check(!link.closest('details') && link.offsetWidth >= 44 && link.offsetHeight >= 44 &&
        rect.left >= -1 && rect.right <= w + 1, w + 'px 主页入口可见且可触 ' + link.textContent);
    }
  }
  const records = frame.contentWindow.performance.getEntriesByType('resource').map(entry => new URL(entry.name));
  check(!records.some(url => /^\/wf\/api\/(creator|projects|writing-drafts|messages|practice|community|life)(\/|$)/.test(url.pathname) ||
    (url.pathname === '/wf/api/things' && ['mine', 'drafts'].includes(url.searchParams.get('scope')))),
    '访客进入主页不自动读取个人资料、草稿或动态');
  check(!visible('#passage') && !visible('#newBooks'), '只有一篇公开故事时不重复推荐置顶作品');
  q('#assistantToggle').click();
  await until(() => visible('.wfai-input'), '主页页头助手能打开');
  q('#assistantToggle').click();
  await until(() => !visible('.wfai-input') && doc().activeElement === q('#assistantToggle'), '关闭返回页头');
  await openStudy();
  const marks = '.cf-choices [data-list="marks"]';
  check(visible(marks) && !visible('.desk-side [data-signed]') && visible('[data-sign-in]') &&
    !calls('creator/workspace'), '访客只显示本机稿件、读过和收藏，可登录且不请求私人草稿');
  await post('auth/login', admin);
  await post('admin/projects/' + edition.projectId + '/unpin', {});
  await new Promise(resolve => { frame.onload = resolve; frame.src = '/index.html'; });
  await until(() => visible('#leaf') && visible('#leafLink[href]'), '取消置顶后仍可阅读授权精选');
  check(q('#leafLink').href === new URL(publicPath, location.origin).href && !q('#readOn') &&
    !visible('.edition footer'), '单篇普通精选的图文直接打开公开作品，不留空的底栏');
  check(!visible('#relayNotice') && !q('#joinRelay[href]'), '已取消置顶的期号不再招募续写');
  await post('admin/featured/' + edition.projectId + '/issue', { issue: null });
  await post('auth/logout', {});
  q('#enterSite').click();
  await until(() => visible('#passage') && q('#source').textContent.includes('等车的人'), '站内主页显示已授权的故事摘选和署名');
  check(!visible('#feature') && !visible('#newBooks'), '取消置顶后单一作品只在摘选中显示');
  check(new URL(q('#passage').href).searchParams.get('story') === edition.projectId &&
    q('#source').textContent.includes('读到车站') && q('#passageTitle').textContent === '等人接笔',
    '摘选点击进入该作品的公开全文');
  check(!visible('#shuffle') && !calls('projects/' + edition.projectId + '/claim'), '只有一篇时无需换篇，访客不自动领笔');
  await openStudy();
  q(marks).click();
  await until(() => visible('#studyDesk [data-list="marks"][aria-pressed="true"]') &&
    visible('.cf-pages a') && q('.cf-pages').textContent.includes('读到车站'), '主页直达书房，保留访客之前收藏的故事');
  q('[data-sign-in]').click();
  await until(() => visible('#loginForm') && q('#loginDestination').textContent.includes('书房草稿'), '登录看草稿保留目的地');
  q('#loginUser').value = account.username;
  q('#loginPass').value = account.password;
  q('#loginForm').requestSubmit();
  await until(() => visible(inDrafts) && visible('#btnAccount') && doc().URL.endsWith('/study.html'), '登录完成直达书房草稿');
  q(marks).click();
  check(!q('.cf-pages').textContent.includes('读到车站'), '登录身份不带入访客收藏');
  frame.width = 320;
  await hold('me');
  await new Promise(resolve => { frame.onload = resolve; frame.src = '/home.html'; });
  q(studyLink).click();
  await until(() => visible('#waiting') && doc().URL.endsWith('/study.html'), '会话未就绪也能前往独立书房');
  check(!visible('.cf-choices') && !visible('.desk-side [data-signed]') && !calls('creator/workspace'),
    '等待确认账号期间不读取或展示私人数据');
  await hold('release');
  await until(() => visible(inDrafts) && visible('#btnAccount'), '慢速网络仍可一次打开草稿');
  frame.src = '/home.html?desk=1#life';
  await until(() => visible(inDrafts) && visible('#btnAccount') && doc().URL.endsWith('/study.html#life'),
    '旧书房地址保留栏目位置并打开在写');
  checkMasthead();
  check(!visible('.hub-login') && calls('auth/me') === 1, '书房只读取一次会话');
  q('.journey-nav a[href$="home.html"]').click();
  await until(() => visible('#front') && visible('#btnAccount'), '从书房返回站内主页');
  check(q('#create [data-target]').href.endsWith('/practice.html#write') &&
    q('#life [data-target]').href.endsWith('/life.html#day'), '会员从主页直达练笔和今日清单');
  for (const width of [320,355,356,360,390,530,531,741,822,1280]) {
    frame.width = width;
    await until(() => frame.contentWindow.innerWidth === width, '登录后的主页宽度');
    checkMasthead();
    check(visible(studyLink) && visible('#btnAccount') && doc().documentElement.scrollWidth <= width,
      width + ' 登录后书房不被消息或账号入口挤掉');
  }
  frame.width = 320;
  await load('wf.html?project=' + edition.projectId, '.js-reading-toggle');
  q('.js-reading-toggle').click();
  q('.js-reading-decision').click();
  await until(() => visible('.js-reading-byline') && !visible('.public-reading a'), '原作者撤下普通作品');
  await post('auth/logout', {});
  await load(publicPath, '#bookStatus a');
  check(q('#bookStatus a').href.endsWith('wf.html?project=' + edition.projectId) &&
    !q('#bookLines').textContent && !visible('#paper') && !visible('#catalogue') && !visible('#bookSize') && !visible('#openBook [data-focus]') &&
    !doc().body.textContent.includes('等车的人'), '旧链接仅提示进入站内，不透露标题或原文');
  await new Promise(resolve => { frame.onload = resolve; frame.src = '/index.html'; });
  await until(() => visible('#leaf') && visible('#print img.ready'), '没有精选时封面保留摄影');
  check(!visible('#readOn') && !q('#leafLink[href]') && !visible('#relayNotice') && !q('#joinRelay[href]') &&
    !visible('.source') && visible('#enterSite') &&
    q('#quote').textContent === '待续' && !q('#opening').textContent, '空刊无假引文或失效的阅读入口');

  await post('auth/login', account);
  const serial = await post('projects', { name: '长段落', openingMode: 'manual',
    openingText: '窗框上，雪花一点点堆了起来。'.repeat(260) });
  const bookRoute = 'projects/' + serial.projectId;
  const approveEdition = async byline => {
    const { project } = await (await fetch('/wf/api/' + bookRoute)).json();
    await post(bookRoute + '/public-reading', { approve: true, byline, version: project.publicReading.version });
  };
  await post('auth/logout', {});
  await post('auth/login', admin);
  await post(bookRoute + '/claim', {});
  await post(bookRoute + '/continue', { content: '有人推开了窗。'.repeat(40) });
  await approveEdition('第二人');
  await post('auth/logout', {});
  await post('auth/login', account);
  await approveEdition('第一人');
  await post('auth/logout', {});
  frame.height = 568;
  await load('shelf.html?story=' + serial.projectId, '#bookIndex');
  await doc().fonts.ready;
  check(!q('#trial, #trialJump, #paper textarea') && visible('#visitDiscussion') &&
    q('#visitDiscussion').href.endsWith('wf.html?project=' + serial.projectId + '&from=edition') &&
    !calls(bookRoute + '/start-writing') && !calls(bookRoute + '/draft'), '长文只有详情入口，不查草稿、不接笔');
  check(!q('#chapterLinks').childElementCount, '目录按需生成');
  check(visible('#bookNames'), '多人接力仍可收起署名');
  const lineAnchor = doc().createRange();
  lineAnchor.setStart(q('#bookLines p').firstChild, 1700);
  lineAnchor.collapse(true);
  const y = () => lineAnchor.getBoundingClientRect().top;
  frame.contentWindow.scrollBy({ top: y() - 190, behavior: 'instant' });
  const start = y();
  q('#bookSize').click();
  check(Math.abs(start - y()) <= 54, '单段长文换字号后保持原句在屏内');
  q('#openBook [data-focus]').click();
  await tick();
  check(Math.abs(start - y()) <= 60 && !visible('#visitDiscussion'), '进入专注时保持原句在屏内并收起续写入口');
  q('#openBook [data-focus]').click();
  await tick();
  frame.contentWindow.scrollTo({ top: 0, behavior: 'instant' });
  q('#bookIndex').click();
  check(q('#chapterLinks [aria-current]')?.dataset.line === '1', '首次打开目录显示标记处');
  q('#chapterLinks [data-line="2"]').click();
  check(!visible('#chapterLinks') && doc().activeElement === q('#bookLines section:last-child') &&
    q('#bookLines section:last-child').getBoundingClientRect().top >= 44, '目录跳转不被悬停栏遮挡');

  check((await fetch('/seed-issue', { method: 'POST' })).ok, '隔离首期已就绪');
  await load('shelf.html', '#chance');
  check(doc().URL.endsWith('/wf.html') && !visible('#loginForm'), '旧列表地址归入访客大厅');
  check(q('#chance').getBoundingClientRect().width >= 44 && q('#shelfToggle').offsetWidth >= 44 &&
    q('#cfStories').getBoundingClientRect().height <= 48, '320 像素下两项查找操作可触控且大厅标题不换行');
  q('#shelfToggle').click();
  q('#shelfQuery').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  check(!visible('#shelfSearch') && doc().activeElement === q('#shelfToggle'), 'Esc 收起查找并恢复焦点');
  const issueURL = 'shelf.html?story=wf-xhs-01';
  const issuePath = 'projects/wf-xhs-01';
  const opening = async () => (await fetch('/wf/api/public/stories/wf-xhs-01')).json();
  const issue = async () => (await (await fetch('/wf/api/' + issuePath)).json()).project;
  const continuationText = '我决定把那把钥匙留在原地。';
  const issueEntry = 'wf.html?project=wf-xhs-01&from=edition';
  const trialKey = 'wf_trial_v1:guest:wf-xhs-01';
  const keptKey = 'wf_trial_kept_v1:guest:wf-xhs-01';
  const joinFromCover = async (available = true) => {
    await new Promise(resolve => { frame.onload = resolve; frame.src = '/index.html'; });
    await until(() => visible('#joinRelay'), '第一期活动可从精选进入');
    check(q('#storyTitle').textContent === '《正好相反》' && !calls('auth/me'), '精选不预先查账号');
    check(q('#leafLink').href.endsWith(issueURL) && q('#joinRelay').href.endsWith(issueEntry),
      '图文通向公开阅读，独立按钮进入活动作品');
    check(q('#joinRelay').textContent === (available ? '前往续写' : '进入作品') &&
      q('#relayNotice').textContent.includes('有人在写') === !available, '活动仍在进行，按当前笔权提示去向');
    q('#joinRelay').click();
  };
  const detailAfterJoin = async () => {
    await until(() => visible('#projectDetail [data-id="wf-xhs-01"] .project-name'), '到达作品大厅第一期详情');
    const title = q('#projectDetail .project-name');
    const position = title.getBoundingClientRect();
    check(title.textContent === '正好相反' && position.top >= 0 && position.bottom <= frame.height &&
      doc().URL.endsWith('wf.html?project=wf-xhs-01') && !visible('dialog[open]') &&
      !calls(issuePath + '/claim') && !calls(issuePath + '/start-writing'), '只定位指定作品，无弹窗、不占笔');
  };
  // Register and finish the mandatory binding in the isolated test server.
  await joinFromCover();
  await until(() => visible('#loginForm'), '未登录先进入账号页');
  check(visible('#showRegister') && !q('#loginDestination a') && !calls(issuePath) && doc().URL.endsWith(issueEntry) &&
    q('#loginDestination').textContent === '登录或注册后进入作品详情', '登录去向明确，不请求正文也不绕回阅读页');
  q('#showRegister').click();
  await until(() => visible('#registerForm') && !visible('#regEmailSection'), '可以直接切换注册');
  q('#regUser').value = 'relay_reader';
  q('#regPass').value = crypto.randomUUID();
  q('#registerForm').requestSubmit();
  await until(() => visible('#bindEmailForm'), '注册自动登录后保留必要的邮箱绑定');
  check(!calls(issuePath) && doc().URL.includes('from=edition'), '绑定前不加载作品，保留活动目的地');
  q('#bindEmail').value = 'relayreader@qq.com';
  q('#bindEmailCode').value = '123456';
  q('#bindEmailForm').requestSubmit();
  await detailAfterJoin();
  await post('auth/logout', {});
  await joinFromCover();
  await until(() => visible('#loginForm'), '已有账号可直接登录');
  q('#loginUser').value = account.username;
  q('#loginPass').value = account.password;
  q('#loginPass').focus();
  q('#loginForm').requestSubmit();
  await detailAfterJoin();
  check((await opening()).available, '登录到详情后仍然可以接笔');
  await post('auth/logout', {});
  await post('auth/login', admin);
  await post(issuePath + '/claim', {});
  await joinFromCover(false);
  await detailAfterJoin();
  check(visible('#projectDetail .js-focus-write') && !calls('messages'), '已有执笔人直接到达详情，不自动进编辑器');
  localStorage.setItem('wf_public_font', '1');
  await load('1', '#visitDiscussion');
  check(doc().URL === location.origin + '/1' && !visible('.entry-notices'), '短链原址直读，不弹站内提示');
  check(!q('#trial, #trialJump, #paper textarea') && q('#visitDiscussion').href.endsWith(issueEntry) &&
    !calls(issuePath + '/draft') && !calls(issuePath + '/start-writing'), '短链只读，不查询私稿、展示试写或自动领笔');
  q('#visitDiscussion').click();
  await detailAfterJoin();
  check(visible('#projectDetail .js-focus-write'), '本人从短链返回执笔中的详情');
  await post('auth/logout', {});
  await load('1/?story=other&ref=xhs', '#visitDiscussion');
  check(doc().URL.endsWith('/1/?story=other&ref=xhs') && q('#bookLines').textContent.includes('原刊开篇') &&
    q('#shelfBack').href === location.origin + '/wf.html' && q('.journey-nav a').href === location.origin + '/home.html' &&
    !calls('public/stories/other'), '尾斜杠短链不被附带参数改写，资源和返回导航正常');
  let copied = '';
  Object.defineProperty(frame.contentWindow.navigator, 'clipboard', { value: { writeText: async href => { copied = href; } } });
  q('#copyBook').click();
  check(copied === location.origin + '/1', '第一期复制链接不携带追踪参数、试写或位置');
  check(q('#bookInfo').textContent.includes('有人在写'), '公开页先告知有人在写');
  await doc().fonts.ready;
  // Measure the reader at rest. A fractional translateY during entry can
  // change the reported bounding box while the viewport is being resized.
  await Promise.all(q('main').getAnimations().filter(a => a.animationName === 'wfPageIn').map(a => a.finished));
  for (const [w,h] of [[320,568],[360,640],[390,844]]) {
    frame.width = w;
    frame.height = h;
    await until(() => frame.contentWindow.innerWidth === w && frame.contentWindow.innerHeight === h, '阅读视口');
    await tick();
    const box = q('#visitDiscussion').getBoundingClientRect();
    check(box.bottom <= h + 1 && box.height >= 44 && !q('#paper textarea') &&
      doc().documentElement.scrollWidth <= w, w + ' 首期默认字号首屏能前往详情，按钮底部 ' + box.bottom +
        '，高度 ' + box.height + '，页面宽度 ' + doc().documentElement.scrollWidth);
  }
  frame.width = 320;
  frame.height = 568;
  q('#visitDiscussion').click();
  await until(() => visible('#loginForm') && doc().URL.endsWith(issueEntry), '有人执笔时仍直达本期登录注册');

  // Previously saved drafts are recoverable offline only, and cannot grant a pen.
  const guestDraft = { title: '第一份旧稿', content: '这把旧钥匙，后来去了哪里？', revision: 'guest' };
  localStorage.setItem(keptKey, JSON.stringify(guestDraft));
  sessionStorage.setItem(trialKey, JSON.stringify({ content: '未保存的修改', other: guestDraft }));
  await load('shelf.html', '#chance');
  await openStudy();
  const oldCopy = '.cf-pages .cf-bookmark a';
  await until(() => visible(oldCopy), '本机能找回以前保存的访客稿');
  check(q('.cf-pages').textContent.includes('下载') && q('.cf-pages').textContent.includes('本标签页旧稿') &&
    !q('.cf-pages').textContent.includes(guestDraft.content) && !q('.cf-pages a[href*="#write"]') &&
    doc().querySelectorAll('.cf-pages a[href="#"]').length === 2, '区分标签页与持久稿，去重且目录不显示正文');
  let blob;
  const browser = frame.contentWindow;
  const originalClick = browser.HTMLAnchorElement.prototype.click;
  browser.URL.createObjectURL = value => { blob = value; return 'blob:local'; };
  browser.HTMLAnchorElement.prototype.click = function() {
    if (!this.download) return originalClick.call(this);
  };
  q(oldCopy).click();
  check(await blob.text() === guestDraft.content && !calls(issuePath + '/draft') &&
    !calls(issuePath + '/claim'), '本机下载逐字保留原稿，未发往作品');
  browser.HTMLAnchorElement.prototype.click = originalClick;
  const changedCopy = JSON.stringify({ ...guestDraft, revision: 'other-tab' });
  localStorage.setItem(keptKey, changedCopy);
  q('.cf-bookmark button').click();
  check(localStorage.getItem(keptKey) === changedCopy, '原页不能移除另一页刚更新的旧稿');
  q('.cf-bookmark button').click();
  check(!localStorage.getItem(keptKey) && sessionStorage.getItem(trialKey), '移除本机稿不清空标签页');
  q('.cf-bookmark button').click();
  check(localStorage.getItem(keptKey) === changedCopy, '可撤销移除');
  await post('auth/login', admin);
  await load(issueURL, '#visitDiscussion');
  await openStudy();
  await until(() => visible('#btnAccount') && !q('.cf-pages').textContent.includes('正在翻找'), '登录后书房目录按账号加载');
  check(!q('.cf-pages').textContent.includes('旧稿'), '登录后不会认领访客或其他身份的稿件');
  await load(issueURL, '#visitDiscussion');
  await post(issuePath + '/continue', {content:''});
  frame.contentWindow.dispatchEvent(new Event('focus'));
  await until(() => visible('#takePen') && q('#bookInfo').textContent.includes('等人接笔'), '交笔后重查公开状态');
  await post('auth/logout', {});
  for (const oldUrl of [issueURL + '#write', '1/?story=other#write', 'wf.html?next=' + encodeURIComponent(issueURL + '#write')]) {
    await load(oldUrl, '#loginForm');
    check(doc().URL.endsWith(issueEntry) && !q('#loginDestination a') && !calls(issuePath) &&
      !q('#trialText') && !doc().body.textContent.includes(guestDraft.content), '旧续写链接直接回到对应的活动登录 ' + oldUrl);
  }
  const beforeSize = [frame.width, frame.height];
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [1180, 740]]) {
    frame.width = width;
    frame.height = height;
    await until(() => frame.contentWindow.innerWidth === width && frame.contentWindow.innerHeight === height, '登录尺寸变化');
    await tick();
    const title = q('.hero .title').getBoundingClientRect();
    const loginArea = q('#loginForm').getBoundingClientRect();
    const tab = q('#showRegister').getBoundingClientRect();
    check(Math.abs(title.left - loginArea.left) < 2 && title.right < tab.left && tab.top <= title.bottom &&
      tab.height >= 44 && loginArea.width >= Math.min(width - 32, 400) && q('#btnShowReset').getBoundingClientRect().bottom <= height,
      width + ' 标题与登录注册同排，表单对齐，找回密码在首屏');
  }
  [frame.width, frame.height] = beforeSize;
  q('#loginUser').value = account.username;
  q('#loginPass').value = account.password;
  q('#loginForm').requestSubmit();
  await detailAfterJoin();
  check((await opening()).available && !(await issue()).currentWriterId && localStorage.getItem(keptKey) === changedCopy,
    '旧入口登录后保持访客稿隔离，不自动领笔');
  const canEdit = () => visible('.continuation-dialog[open] .js-content') && !q('.js-content').readOnly;
  q('#projectDetail .js-claim').click();
  await until(canEdit, '从详情主动接笔后直接进入续写编辑器');
  check(!q('.js-content').value && q('.js-allow-public').checked && !q('.js-relay-byline').value &&
    (await opening()).lines.length === 1 && !sessionStorage.getItem('wf_trial_login_v1'), '空白续写默认允许匿名公开');
  q('.js-content').value = continuationText;
  q('.js-content').dispatchEvent(new Event('input', { bubbles: true }));
  q('.js-submit').click();
  await until(() => visible('.js-claim') && q('.js-reading-toggle')?.textContent.includes('已公开'), '发布后沿用旧授权，仍可接笔');
  const renewed = await opening();
  check(renewed.lines.length === 2 && renewed.lines[1].content === continuationText && renewed.lines[1].byline === '匿名' &&
    renewed.spotlight && !JSON.stringify(renewed).includes(account.username), '同一链接自动更新，不泄露账号名');
  await new Promise(resolve => { frame.onload = resolve; frame.src = '/home.html'; });
  await until(() => visible('#joinRelay') && visible('#btnAccount'), '已登录作者也能从主页置顶栏进入作品');
  q('#joinRelay').click();
  await detailAfterJoin();
  q('#projectDetail .js-claim').click();
  await until(canEdit, '同一作者从主页置顶作品进入详情后主动接笔');
  q('.js-content').value = '这回我没有换笔名。';
  q('.js-content').dispatchEvent(new Event('input', { bubbles: true }));
  check(q('.js-relay-byline').readOnly && q('.js-relay-byline').value === '匿名', '同篇署名不可在交稿时被覆盖');
  const localKey = 'wf_draft_' + frame.contentWindow.WF_SITE_CONFIG.currentAccount() + '_wf-xhs-01';
  check(JSON.parse(localStorage.getItem(localKey))?.content === '这回我没有换笔名。', '续写已经保留本机副本');
  q('.js-submit').click();
  await until(() => visible('.js-claim') && q('.js-reading-toggle')?.textContent.includes('已公开'), '续写按原署名交稿');
  check(!localStorage.getItem(localKey) && (await opening()).lines.length === 3,
    '发表已沿用署名的续写后清理本机副本，不应在下一笔误报草稿冲突');
  q('.js-claim').click();
  await until(canEdit, '可以再次接笔');
  check(!q('.js-content').value && q('.js-allow-public').checked && q('.js-relay-byline').value === '匿名', '沿用上一笔署名且无旧稿');
  check(q('.js-release-write').textContent === '只让笔', '空白时可以直接让笔');
  q('.js-content').value = '暂不发表，先留在书房。';
  q('.js-content').dispatchEvent(new Event('input', { bubbles: true }));
  check(q('.js-release-write').textContent === '存稿并让笔', '有正文时按钮同步切换为私人存稿');
  q('#relayNote').closest('details').open = true;
  q('#relayNote').value = '没人看过这封信。';
  q('#relayNote').dispatchEvent(new Event('input', { bubbles:true }));
  q('.js-allow-public').click();
  q('.js-release-write').click();
  await until(() => visible('.js-claim') && visible('.js-recover-draft'), '自动保存前也可安全存稿并让笔');
  check(q('#toast').textContent.includes('书房 → 在写'), '让笔成功提示应指向书房的在写列表');
  check((await opening()).lines.length === 3 && JSON.parse(localStorage.getItem(localKey)).readingChoice.approve === false,
    '让笔没有发布，保留不公开的选择');
  localStorage.removeItem(localKey);
  await new Promise(resolve => { frame.onload = resolve; frame.src = '/home.html'; });
  await until(() => visible(studyLink) && visible('#btnAccount'), '已登录主页有独立书房入口');
  await openStudy();
  const takeBack = '.cf-pages a[href*="wf-xhs-01&draft=1"]';
  await until(() => visible(takeBack), '书房能找到已让笔的私人续写');
  check(!/暂不发表|没人看过这封信/.test(q('.cf-pages').textContent) && q(takeBack).textContent.includes('取回'), '列表不显示草稿原文');
  q(takeBack).click();
  await until(() => visible('.saved-relay[open] textarea'), '直接打开我的草稿');
  check(visible('.js-claim') && q('.saved-relay textarea').value === '暂不发表，先留在书房。\n\n给下一位作者的留言\n没人看过这封信。' &&
    !doc().URL.includes('draft='), '取回账号稿不自动接笔，地址不重复触发取回');
  q('.js-claim').click();
  await until(canEdit, '可重新接笔');
  check(!q('.js-allow-public').checked && q('.js-content').value === '暂不发表，先留在书房。' &&
    q('#relayNote').value === '没人看过这封信。', '先前的私稿、留言和选择均已恢复');
  q('#relayNote').value = '';
  q('#relayNote').dispatchEvent(new Event('input', { bubbles:true }));
  q('.js-content').value = '';
  q('.js-content').dispatchEvent(new Event('input', { bubbles: true }));
  q('.js-release-write').click();
  await until(() => visible('.js-claim') && !visible('.js-recover-draft'), '清空后只让笔，原稿按版本删除');
  q('.js-claim').click();
  await until(canEdit, '让笔后可再接笔');
  check(q('.js-allow-public').checked && !q('.js-content').value, '清除的原稿不在下一轮出现');
  q('.js-allow-public').click();
  q('.js-content').value = '测试续写不能公开。';
  q('.js-content').dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => q('.js-draft-tip').textContent.includes('已同步'), '仅站内选择随草稿保存');
  localStorage.removeItem('wf_draft_' + frame.contentWindow.WF_SITE_CONFIG.currentAccount() + '_wf-xhs-01');
  await load('wf.html?project=wf-xhs-01&resume=1', '.js-content');
  await until(canEdit, '模拟新设备从账号草稿恢复');
  check(!q('.js-allow-public').checked && !visible('.js-relay-byline') && q('.js-content').value === '测试续写不能公开。',
    '恢复时保留取消公开的决定');
  q('.js-submit').click();
  await until(() => visible('.js-claim') && q('.js-reading-toggle')?.textContent.includes('仅开篇公开'), '同一位作者有未授权的后续');
  q('.js-reading-toggle').click();
  check(visible('.js-reading-byline') && q('.js-reading-byline').readOnly && visible('.js-reading-decision[data-revoke]') &&
    q('#readingConsent').textContent.includes('第 2、3 笔'), '有权撤回自己之前的授权，未授权的段落保持站内');
  await post('auth/logout', {});
  await new Promise(resolve => { frame.onload = resolve; frame.src = '/index.html'; });
  await until(() => visible('#joinRelay'), '开篇单独获准时仍有接力入口');
  check(!q('#readOn') && q('#leafLink').href.endsWith(issueURL) && q('#joinRelay').href.endsWith(issueEntry) &&
    q('#joinRelay').textContent === '去站内读后续' && q('.source').textContent.includes('仅开篇公开') &&
    !calls(issuePath) && !doc().body.textContent.includes('测试续写'), '仅开篇公开时分开公众阅读与站内后续');
  q('#quote').click();
  await until(() => visible('#visitDiscussion') && doc().URL.endsWith(issueURL), '点击精选文字直达授权开篇');
  check(q('#bookInfo').textContent.includes('开篇'), '打开保留的开篇');
  check(q('#visitDiscussion').textContent.includes('去站内读后续') &&
    q('#visitDiscussion').href.endsWith(issueEntry) && !visible('#takePen') &&
    !q('#paper textarea') && q('#bookLines').textContent.includes('原刊开篇') &&
    !doc().body.textContent.includes('测试续写') && !calls('projects/wf-xhs-01'), '公开页不请求或展示站内续写');
  await load('1', '#visitDiscussion');
  check(!visible('#trialText') && q('#bookLines').textContent.includes('原刊开篇') &&
    !doc().body.textContent.includes('测试续写'), '短链也只展示单独授权的开篇');
  await post('auth/login', admin);
  await load('wf.html?project=wf-xhs-01', '.js-reading-toggle');
  q('.js-reading-toggle').click();
  check(!visible('.js-reading-byline') && visible('.js-reading-decision[data-revoke]'), '开篇沿用已有授权，仍可单独撤回');
  q('.js-reading-decision[data-revoke]').click();
  await until(() => !q('.js-reading-decision[data-revoke]') && !visible('.public-reading a'), '撤回不要求填写新版笔名');
  await post('auth/logout', {});
  await load('shelf.html?story=wf-xhs-01', '#bookStatus a');
  check(!q('#bookLines').textContent && !visible('#paper'), '撤回后原链接不保留任何正文');
  await load('1/', '#bookStatus a');
  check(!q('#bookLines').textContent && !visible('#paper') && !doc().body.textContent.includes('原刊开篇'),
    '第一期撤回后短链也不残留正文');
  check(!q('#trialText') && !doc().body.textContent.includes(guestDraft.content), '撤回页不会展示本机文字');
  await openStudy();
  await until(() => visible(oldCopy), '原文撤回后仍可从书房下载自己的旧稿');
  localStorage.removeItem(keptKey);
  sessionStorage.removeItem(trialKey);

  // The reader can be in a long-lived webview while an author publishes or revokes.
  await load('shelf.html?story=' + serial.projectId, '#visitDiscussion');
  const returnToPage = () => frame.contentWindow.dispatchEvent(new Event('focus'));
  await post('auth/login', admin);
  await post(bookRoute + '/claim', {});
  await post(bookRoute + '/continue', { content: '一片雪落在手背上。', publicReading: { approve: true } });
  await post('auth/logout', {});
  returnToPage();
  await until(() => q('#bookLines')?.textContent.includes('一片雪落在手背上。'), '回到页面时更新已获准的全文');
  check(!q('#trialText') && !calls(bookRoute + '/start-writing') && !calls(bookRoute + '/claim'), '新一笔不会擅自接笔');
  q('#bookIndex').click();
  q('#openBook [data-focus]').click();
  check(q('#chapterLinks').textContent.includes('一片雪') && doc().documentElement.dataset.wfFocus, '撤回前有目录和专注模式');
  await post('auth/login', admin);
  await post(bookRoute + '/public-reading', { approve: false });
  await post('auth/logout', {});
  doc().dispatchEvent(new Event('visibilitychange'));
  await until(() => visible('#bookStatus a') && !visible('#paper'), '当前页面恢复时重新核对授权');
  check(!q('#visitDiscussion[href]') && !doc().documentElement.dataset.wfFocus &&
    !q('#bookLines').textContent && !q('#chapterLinks').textContent && !q('#bookName').textContent &&
    !doc().body.textContent.includes('一片雪') && !doc().title.includes('长段落'), '撤销时清除正文、目录、标题和专注');

  // All support submissions stay inside the disposable test database.
  await load('help.html', '#login');
  check(!visible('#workspace') && !visible('#content') && !calls('support'), '访客不请求记录');
  q('#login').click();
  await until(() => visible('#loginForm') && q('#loginDestination').textContent.includes('反馈与申诉'), '反馈入口保留登录去向');
  q('#loginUser').value = account.username;
  q('#loginPass').value = account.password;
  q('#loginForm').requestSubmit();
  await until(() => visible('#content') && doc().URL.endsWith('/help.html'), '登录后返回反馈页');
  const changeSupport = async () => {
    frame.contentWindow.dispatchEvent(new Event('wf-account-check'));
    check(!visible('#workspace'), '重新确认身份时先遮住记录');
    await until(() => visible('#workspace') || visible('#login'), '新账号核实');
  };
  const reviewButton = '[data-view="review"]';
  const report = '这条记录只供管理员和本人查看，<b>不解释为标签</b>。';
  check(!visible(reviewButton), '普通账号没有管理入口');
  q('input[value=report]').click();
  check(q('#content').placeholder.includes('作品名'), '举报提示提供定位线索');
  q('#content').value = report;
  q('[data-view=mine]').click();
  await until(() => visible('#history') && !q('#workspace').inert, '我的记录空态');
  q('[data-view=write]').click();
  check(q('#content').value === report && !doc().URL.includes('记录') && !calls('messages'), '同页切换保留尚未提交的文字');
  q('#compose').requestSubmit();
  await until(() => visible('#withdraw') && q('#entries').textContent.includes(report), '举报后可查看和撤回');
  check(!q('#entries b') && !visible('#response') && !visible('#appeal') && !visible(reviewButton) &&
    doc().URL.endsWith('help.html#mine') && !doc().URL.includes('report'), '记录纯文本，地址无正文或身份');
  q('#withdraw').click();
  q('#confirm [value="cancel"]').click();
  await until(() => !q('#confirm').open && visible('#withdraw'), '取消撤回保留记录');
  q('#withdraw').click();
  q('#proceed').click();
  await until(() => visible('#history') && !visible('#rows button'), '确认撤回后没有残留记录');
  q('[data-view=write]').click();
  q('input[value=appeal]').click();
  q('#content').value = report;
  q('#compose').requestSubmit();
  await until(() => visible('#withdraw') && q('#heading').textContent.includes('申诉'), '提交新的申诉');
  await post('auth/logout', {});
  await changeSupport();
  check(visible('#login') && !q('#entries').textContent && !q('#content').value &&
    !doc().body.textContent.includes(report), '退出清空记录和输入');
  await post('auth/login', admin);
  await load('wf.html', '#btnAdmin');
  q('#btnAdmin').click();
  check(visible('#adminPanel a[href="help.html#review"]'), '管理员台提供处理入口');
  q('#adminPanel a[href="help.html#review"]').click();
  await until(() => visible('#rows button'), '管理员可读待处理列表');
  check(visible(reviewButton) && q('#rows button').textContent.includes('申诉'), '管理员可见待处理申诉');
  q('#rows button').click();
  await until(() => visible('#basis') && visible('#answer') && visible('#send'), '管理员可以答复');
  q('#answer').value = '请补充时间。';
  check(!q('#response').checkValidity(), '答复要求填写依据');
  q('#basis').value = '需要核对对应日期的记录。';
  q('#response').requestSubmit();
  await until(() => visible('#entries .grounds') && !visible('#send'), '回复及处理依据展示');
  await post('auth/logout', {});
  await post('auth/login', account);
  await changeSupport();
  check(!visible(reviewButton) && !visible('#basis') && !q('#entries').textContent &&
    !calls('messages'), '切换账号后管理员记录与操作均不可见');
  q('[data-view=mine]').click();
  await until(() => visible('#rows button'), '用户找到自己的记录');
  q('#rows button').click();
  await until(() => visible('#appeal') && !visible('#withdraw') && q('#entries .grounds')?.textContent.includes('需要核对'),
    '读到依据后可申请复核');
  check(!doc().body.textContent.includes(admin.username), '不展示后台账号名');
  q('#appeal').click();
  q('#answer').value = '昨天午后，请再核查。';
  q('#back').click();
  check(q('#confirm').open, '离开前保护未发出的复核理由');
  q('#confirm [value="cancel"]').click();
  q('#response').requestSubmit();
  await until(() => !visible('#response') && q('#entries').textContent.includes('昨天午后') &&
    q('#heading').textContent.includes('待复核'), '补充理由后进入复核队列');
  check(!visible('#withdraw') && !visible('#appeal') && !doc().body.textContent.includes('undefined'), '复核中不可重复提交');
  await checkCommaTypeface('help.html');
  await post('auth/logout', {});
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-site-ui-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  let server, chrome, exited, timer;
  try {
    runMigrations(db);
    // 只在隔离库中预置绑定验证码，浏览器走实际绑定表单与 API。
    const seedBinding = db.prepare(`INSERT INTO email_verification_codes
      (id,email_normalized,email_raw,purpose,code_hash,attempts,ip_hash,expires_at,created_at)
      VALUES (?,?,?,'bind_email',?,0,'local',?,?)`);
    for (const email of ['siteui@qq.com', 'relayreader@qq.com']) {
      seedBinding.run('ui-bind-' + email, email, email, hashAuthToken('123456', 'email-code'),
        formatBeijingTime(new Date(Date.now() + 600000)), formatBeijingTime(new Date()));
    }
    const admin = { username: 'site_admin', password: crypto.randomUUID() };
    db.prepare("INSERT INTO users (id,username,password_hash,role,created_at) VALUES ('admin_ui',?,?,'admin',?)")
      .run(admin.username, require('bcryptjs').hashSync(admin.password, 4), new Date().toISOString());
    const stamp = new Date().toISOString();
    db.prepare("INSERT INTO worldbooks(id,owner_id,title,premise,created_at,updated_at) VALUES('old','admin_ui',?,?,?,?)")
      .run('W'.repeat(80), 'W'.repeat(240), stamp, stamp);
    const entry = db.prepare("INSERT INTO worldbook_entries(id,worldbook_id,category,title,keywords,created_at,updated_at) VALUES(?,'old',?,?,?,?,?)");
    entry.run('bay', 'location', '港湾', JSON.stringify(['海岸']), stamp, stamp);
    entry.run('sailor', 'character', '船长', '[]', stamp, stamp);
    const insert = db.prepare("INSERT INTO projects (id,name,creator_id,created_at,updated_at) VALUES (?,?,'admin_ui',?,?)");
    for (let i = 1; i <= 25; i++) {
      const date = new Date(2000, 0, i).toISOString();
      insert.run('fixture_' + i, '早期作品' + i, date, date);
    }
    db.prepare("INSERT INTO project_lobby_exclusions(project_id) VALUES ('fixture_25')").run();
    const message = db.prepare("INSERT INTO messages(id,user_id,content,created_at,is_read) VALUES(?,'admin_ui',?,?,?)");
    db.transaction(() => {
      for (let i = 0; i < 225; i++) {
        message.run('notice_' + i, '旧消息' + i, new Date(Date.UTC(2000, 0, i + 1)).toISOString(), Number(i >= 21));
      }
      db.prepare("UPDATE messages SET project_id='fixture_1', action='project' WHERE id='notice_20'").run();
    })();
    const app = express();
    app.post('/seed-issue', (_, res) => {
      const { publishIssue, retainOpening } = require('./first-issue');
      const article = { name: '正好相反', opening: '原刊开篇，门口躺着一张船票。\n船票背后有一行小字。\n\n「从前我住在一个没有河流的小镇。」\n\n那里只有一座石桥。\n\n昨天傍晚，一只飞鸟从水面掠过。\n\n「这座桥在等一条河。」', question: '接下来呢？', comment: '测试评论。' };
      const editor = { editor: admin.username };
      res.sendStatus(publishIssue(db, article, editor) && retainOpening(db, article, editor) ? 204 : 409);
    });
    app.post('/notify-more-lines', (_, res) => {
      const addLine = db.prepare(`INSERT INTO continuations(id, project_id, author_id, content, seq, created_at)
        VALUES (?, 'fixture_1', 'admin_ui', ?, ?, ?)`);
      for (let seq = 1; seq <= 21; seq++) addLine.run('part' + seq, '故事第' + seq + '段', seq, stamp);
      const addMessage = db.prepare(`INSERT INTO messages(id,user_id,content,kind,project_id,action,target_id,created_at,is_read)
        VALUES (?, 'admin_ui', '新消息', ?, 'fixture_1', 'project', ?, ?, ?)`);
      addMessage.run('continue11', 'continuation', 'part11', stamp, 0);
      addMessage.run('gift21', 'gift', 'part21', stamp, 1);
      res.sendStatus(204);
    });
    let failPhoto = false;
    app.post('/fail-once/photo', (_, res) => { failPhoto = true; res.sendStatus(204); });
    // CI does not have the photographer's local prints.
    app.get(/^\/photos\/(?:[a-z]+|issue-01-(?:door|key))\.webp$/, (_, res) => {
      res.set('Cache-Control', 'no-store');
      if (failPhoto) { failPhoto = false; return res.sendStatus(404); }
      res.sendFile(path.join(root, 'docs/brand/covers/rail.svg'));
    });
    app.get('/docs/brand/marks/wf-comma-ink.woff2', (_, res) => res.sendFile(path.join(root, 'docs/brand/marks/wf-comma-ink.woff2')));
    app.get('/docs/brand/marks/wf-comma.woff2', (_, res) => res.sendFile(path.join(root, 'docs/brand/marks/wf-comma.woff2')));
    app.get(/^\/docs\/brand\/(?:covers|marks)\/[a-z-]+\.svg$/, (req, res) => res.sendFile(root + req.path));
    app.get('/local.js', (_, res) => res.type('js').send('window.WF_API_BASE = location.origin;'));
    // The only test injection sets the API origin. The guest hall, legacy routes,
    // masthead, study and home all use the shipped HTML and navigation scripts.
    for (const name of ['admin', 'index', 'home', 'study', 'shelf', 'help', 'wf', 'practice', 'life', 'worldbook']) {
      const html = fs.readFileSync(path.join(root, name + '.html'), 'utf8');
      const routes = name === 'shelf' ? ['/shelf.html', '/1', '/1/', '/reader-fixture'] : '/' + name + '.html';
      app.get(routes, (_, res) => res.type('html').send(html.replace('<head>', name === 'admin'
        ? '<head><meta name="wf-local" content="preview">' : '<head><script src="/local.js"></script>')));
    }
    let failWorkspace = false;
    app.post('/fail-workspace-once', (_, res) => { failWorkspace = true; res.sendStatus(204); });
    app.get('/site-practice-drafts.js', (_, res, next) => {
      res.set('Cache-Control', 'no-store');
      if (!failWorkspace) return next();
      failWorkspace = false;
      res.sendStatus(503);
    });
    app.get(/^\/(?:admin(?:-library)?|site-[a-z-]+|comma-(?:shell|daily|novel)|edition|journey|home|hub|help|wf|practice|life|worldbook|scroll-hint)\.(?:css|js)$|^\/school-of-athens-(?:(?:bg|home)(?:-mobile)?\.jpg|bg-(?:1366|mobile)\.webp)$/, (req, res) => res.sendFile(root + req.path));
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    app.post('/result', express.json(), (req, res) => { res.sendStatus(200); finish(req.body); });
    app.get('/test', (_, res) => res.type('html').send(`<!doctype html><meta charset="utf-8"><body><script>
      (${exercise})(${JSON.stringify(beijingDateKey())}, ${JSON.stringify(admin)}).then(() => ({ ok: true }), e => ({ error: e.stack }))
        .then(result => fetch('/result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result) }));
    </script>`));
    let attempts = 0;
    app.post('/wf/api/assistant/chat', express.json(), async (req, res) => {
      if (!attempts++) return res.status(503).json({ error: '助手暂不可用' });
      if (req.body.question === '继续说明' && req.body.history.length === 2) {
        await held?.ready;
        return res.json({ answer: '下一条回答' });
      }
      if (req.body.history.length) return res.status(400).json({ error: '历史包含未成功的提问' });
      res.json({ answer: '进度说明'.repeat(350) + '最后一行' });
    });
    let held;
    app.post('/hold/:key', (req, res) => {
      if (req.params.key === 'release') {
        held.release();
        held = null;
      } else {
        const key = req.params.key;
        const path = key === 'assistant' ? '/wf/api/assistant/chat'
          : key === 'me' ? '/wf/api/auth/me'
          : key === 'messages' ? '/wf/api/messages'
          : key.startsWith('story-') ? '/wf/api/projects/' + key.slice(6)
          : key === 'tree' ? '/wf/api/life/tree' : '/wf/api/projects';
        held = { path };
        held.ready = new Promise(resolve => { held.release = resolve; });
      }
      res.sendStatus(204);
    });
    app.use(async (req, _res, next) => {
      if (held?.path === req.path && req.method === 'GET') await held.ready;
      next();
    });
    let dropOpening = false;
    app.post('/drop-opening-response', (_, res) => {
      dropOpening = true;
      res.sendStatus(204);
    });
    app.post('/wf/api/projects', (_, res, next) => {
      if (dropOpening) {
        dropOpening = false;
        const json = res.json.bind(res);
        res.json = data => {
          if (!data?.projectId) return json(data);
          res.status(503);
          return json({ error: '模拟发布回执中断' });
        };
      }
      next();
    });
    const subscriptionWrites = new Map();
    app.post('/wf/api/projects/:id/subscription', (req, res, next) => {
      const { id } = req.params;
      subscriptionWrites.set(id, (subscriptionWrites.get(id) || 0) + 1);
      next();
    });
    app.get('/subscription-check/:id', (req, res) => {
      const { id } = req.params;
      const total = db.prepare('SELECT COUNT(*) AS n FROM project_subscriptions WHERE project_id = ?').get(id).n;
      res.json({ writes: subscriptionWrites.get(id) || 0, total });
    });
    const unavailable = new Set();
    for (const route of ['auth/me', 'worldbooks', 'messages', 'projects', 'community/profile', 'writing-drafts/opening']) {
      app.post('/fail-once/' + route.split('/').pop(), (_, res) => {
        unavailable.add(route);
        res.sendStatus(204);
      });
      app.get('/wf/api/' + route, (_, res, next) => {
        if (!unavailable.delete(route)) return next();
        res.status(503).json({ error: '测试临时故障' });
      });
    }
    app.use(createApp({ db, siteRoot: root, aiProvider: { name: 'test' }, requireRegisterEmail: false, requireEmailBinding: true }));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const bin = process.env.CHROME_BIN || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
    chrome = spawn(bin, ['--headless', '--disable-background-networking', '--no-first-run', '--window-size=1440,1000',
      `--user-data-dir=${dir}/profile`, `http://127.0.0.1:${server.address().port}/test`], { stdio: 'ignore' });
    exited = once(chrome, 'exit');
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Chrome 测试超时')), 45000); });
    const result = await Promise.race([done, timeout, exited.then(() => { throw Error('Chrome 提前退出'); })]);
    if (!result.ok) throw Error(result.error);
    console.log('site UI browser test passed (320px + 360px + 1280px)');
  } finally {
    clearTimeout(timer);
    if (chrome?.pid && chrome.exitCode === null) { chrome.kill(); await exited; }
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
