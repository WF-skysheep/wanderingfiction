'use strict';

function page(title, content) {
  return `<!doctype html>
<html lang="zh-CN">
<head><meta name="wf-local" content="preview">
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · 流浪小说</title>
  <link rel="stylesheet" href="/comma-shell.css?v=4">
  <link rel="icon" href="/docs/brand/marks/wf-comma.svg">
  <style>
    *{box-sizing:border-box}
    body{margin:0;color:#2d2925;background:#faf8f2;font:15px/1.8 "WF Comma",system-ui,sans-serif}
    main{margin:auto;max-width:34rem;padding:clamp(3rem,12vh,8rem) 1.6rem}
    a{color:#9e3828;text-decoration-thickness:1px;text-underline-offset:.3em}
    h1,strong,button{font:600 1.25rem/1.6 "WF Comma","Songti SC","STSong",serif}
    h1{font-size:2rem;margin:1.2em 0 .5em}
    h1 img{width:1.3em;vertical-align:middle}
    p,small{color:#766b61}
    form{margin:2.2rem 0}
    button{display:flex;align-items:center;justify-content:space-between;width:100%;padding:.9rem 0;cursor:pointer;color:inherit;border:0;border-top:1px solid #ddd6ca;background:none}
    button:last-child{border-bottom:1px solid #ddd6ca}
    button:hover,button[aria-current=true],strong{color:#b13525}
    small{font:14px/1.6 "WF Comma",system-ui,sans-serif}
    strong{font:600 1.45rem/1.5 "WF Comma",ui-monospace,monospace;letter-spacing:.12em}
    footer{display:flex;align-items:center;justify-content:space-between}
  </style>
</head>
<body><main>
  <a href="/">返回流浪小说</a>
  <h1>${title}<img alt="" src="/docs/brand/marks/wf-comma.svg"></h1>
  ${content}
</main></body></html>`;
}

function previewPage(roles, userId, code) {
  const options = { ...roles, guest: { name: '访客', label: '登录或注册' } };
  const buttons = Object.entries(options).map(([key, role]) => {
    const current = userId === role.id;
    return `<button name="role" value="${key}" aria-current="${current}">
      ${role.name}<small>${current ? '当前 · ' : ''}${role.label}</small>
    </button>`;
  }).join('');
  return page('本机体验', `
    <p>故事与账号为虚构示例。改动仅存本机，AI 回复和批改为模拟结果。</p>
    <form method="post" action="/__preview">${buttons}</form>
    <footer>本地验证码 <a href="/__preview">刷新</a></footer>
    <p>${code ? '<strong>' + code + '</strong>' : '还没有收到验证码。'}</p>
    <small>注册时可用 pen@example.invalid 和临时密码。本站不会发送真实邮件。</small>
  `);
}
const missingDownload = page('暂无安装包', '<p>本机没有安卓安装包，仍可继续使用网页版。</p>');
module.exports = { previewPage, missingDownload };
