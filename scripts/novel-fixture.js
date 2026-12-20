'use strict';

// srcdoc 测试不联网，保持真实页面的脚本顺序，预置已登录用户需要的赠礼模块。
module.exports = read => [
  'site-account.js', 'site-notice-targets.js', 'site-novel-tabs.js', 'site-gifts.js', 'wf.js',
].map(name => read(name)).join('\n');
