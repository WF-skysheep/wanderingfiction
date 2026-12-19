---
timestamp: "2026-12-19 17:43:54 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "b854a62"
summary: "注册、绑定与找回均提醒检查垃圾箱，修复小屏登录、练笔分区回跳和墨滴流水不刷新"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.html"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 注册、绑定与找回均提醒检查垃圾箱，修复小屏登录、练笔分区回跳和墨滴流水不刷新

## 1. 变更背景与目标 (Why)

用户希望邮箱验证提醒查垃圾箱。此前练笔档案、商城和流水共用无分区登录链接，完成验证后回到今日练笔，手机横屏还要滚动才能输入密码。先看流水再评稿时，旧列表与商城会继续显示原余额。

## 2. 核心改动定位 (Where & What)

- `wf.html` 的 `#regEmailCode`、`#bindEmailCode`、`#resetEmailCode` 都用 `aria-describedby` 指向下一行邮件提醒，保留有效期与各自的绑定说明。`wf.css` 的 `.email-hint` 和 `.code-row button:disabled` 保证提醒和倒计时清楚可见。
- `wf.html` 和 `wf.css` 的 `.auth-heading`、`.login-actions` 收紧短屏表单。`site-writing.css` 针对访客横屏压缩横幅，`#authGateLoginLink` 最低 44px。`practice.js` 的 `requestedTab`、`loginLink`、`showGate` 处理分区及 hashchange。`wf.js` 的 `getAuthDestination` 在登录、注册自动登录和强制绑定后使用同一目标。
- `practice.js` 的 `updateInkBalance`、`loadLedger`、`loadStore` 只在余额改变时使相应缓存失效。切回刷新，旧分页响应不覆盖新列表，余额未变时保留已加载内容。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 页面仅接受已有站内目标及练笔四个指定片段，示例 `wf.html?next=practice.html%23history`。不更改邮件发送、验证码校验、计时、账号权限、API、数据库结构、存储或 Android。
- 五个页面统一 `site-writing.css?v=20261219-entry1`，小说使用 `wf.css?v=43`、`wf.js?v=50`，练笔使用 `practice.js?v=5`。更新冒烟、接力和续写缓存断言。`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 同步垃圾箱和登录返回提示。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 浏览器脚本通过。新增登录页、邮件提醒、分区回跳、先查流水再练笔获得奖励及解锁皮肤后查支出的回归。
- 本地隔离 SQLite 与 Chrome、WebKit 双引擎测试 11 个分区及屏幕组合，480×320 和 320×568 均能看到登录及找回。验证注册、找回与绑定在五种尺寸下的发送前和模拟倒计时，无外发邮件。另压住旧流水请求，发放测试奖励后再放行，列表和余额正确，重复查看不增加请求。
- **线上部署状态**  `deployed-aliyun`，网站代码 `a1be5aa13f` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r7-a1be5aa1.Y4hFqNcx`。
- 阿里云发布前备份 SQLite 并通过 quick_check，服务重载后健康。12 个文件与提交一致，5 页旧条件缓存返回 200，新缓存返回 304，22 个资源地址与 4 个服务检查通过。
- 线上 Chrome 与 WebKit 公开访问五个页面，320、667 和 390 宽均无横溢、脚本错误或资源故障。点击练笔档案分区进入登录，在 480×320 等四档看到完整表单。打开注册及找回表单，提醒均可见。绑定只核对线上 HTML 和本地隔离界面。未发真实邮件、未操作线上账号或作品。
- 更新后没有可接入的已登录浏览器，真实账号登录回跳、绑定和墨滴操作尚未在线验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 提醒在验证码输入框附近常驻，勿移入会被异常消息替换的状态区。保持登录目的页白名单、绑定门禁和用户主动选择。服务器数据与界面读回分开核实，不能用本地用户冒充线上验收。
