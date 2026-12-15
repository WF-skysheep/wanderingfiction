---
timestamp: "2026-12-16 00:28:27 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "68da6b0"
summary: "升级为全员强制绑定邮箱门禁：所有存量账号（含管理员）未绑定主流邮箱前拦截全部业务 API（403 EMAIL_BIND_REQUIRED）与页面，提供不可跳过绑定卡片与跨页回跳"
files_changed:
  - "aliyun-backend/.env.example"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "index.html"
  - "life.html"
  - "life.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-email-auth.js"
  - "site-notices.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "worldbook.js"
---

# 升级为全员强制绑定邮箱门禁：所有存量账号（含管理员）未绑定主流邮箱前拦截全部业务 API（403 EMAIL_BIND_REQUIRED）与页面，提供不可跳过绑定卡片与跨页回跳

## 1. 变更背景与目标 (Why)

前序变更 `2026-12-14-2351-email-unique-auth-and-recovery.md` 上线了主流邮箱唯一认证，但邮箱绑定只是**可选引导**：存量老账号登录后只在 `#appArea` 顶部显示一条可点「暂不」的 `#emailBindBanner`，绑定弹窗 `#bindEmailModal` 也可被 Esc 关闭，业务接口完全不校验邮箱绑定状态。结果是大量无邮箱老账号（含管理员）仍可长期使用全站功能，账号唯一性与找回能力形同虚设。

本轮升级为**全员强制绑定**：任何账号（普通用户与 `role = 'admin'`）只要 `users.email_normalized` 为空，在绑定完成前一律不得使用任何业务页面与业务 API。

方案选择：在唯一入口 `requireAuth` / `requireAdmin` 上加门禁（而非逐路由改造），一处生效即全站 136 处业务路由无遗漏；同时把绑定入口改挂仅校验登录态的 `requireSession`，避免门禁把绑定入口自己也拦死。前端把可跳过横幅 + 可关闭弹窗替换为页面主区域内不可跳过的 `#mandatoryEmailBindArea`，并保留「退出登录」以便换账号。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-app.js`：`createApp({ ..., requireEmailBinding })` 新增可选布尔参数；新增 `resolvedRequireEmailBinding`（显式布尔 > `WF_REQUIRE_EMAIL_BINDING` 的 `true/1`、`false/0` > 跟随 `resolvedRequireRegisterEmail`）。新增 `requireSession(req,res,next)`（仅 `if (!req.user) return fail(res, 401, '请先登录')`）。`requireAuth` / `requireAdmin` 在登录校验后先过邮箱门禁：`resolvedRequireEmailBinding && !req.user.emailBound` 时由 `rejectUnboundEmail()` 返回 `403 { error, code: 'EMAIL_BIND_REQUIRED' }`，`User-Agent` 匹配 `WanderingFictionAndroid` 时返回网页端绑定引导文案；`requireAdmin` 再判角色。`requireSession` 与 `resolvedRequireEmailBinding` 已注入 `routeContext` 传给所有路由模块。
- `aliyun-backend/routes/auth-assistant.js`：`POST /wf/api/auth/email/bind` 由 `requireAuth` 改挂 `requireSession`；`GET /wf/api/auth/me` 新增 `emailBindRequired`，为 `true` 时**不查询**未读数直接返回 `{ loggedIn: true, user, unreadCount: 0, emailBindRequired: true }`；`POST /wf/api/auth/login` 响应新增 `emailBindRequired`；`GET /wf/api/auth/config` 响应新增 `requireEmailBinding`。`send-code(bind_email)`、`captcha`、`logout`、`/wf/api/health`、`/wf/api/assistant/*` 保持放行。
- `aliyun-backend/.env.example`：新增 `WF_REQUIRE_EMAIL_BINDING=auto` 及取值说明。
- `aliyun-backend/site-knowledge.js` / `aliyun-backend/ai-provider.js`：`CORE_GUIDE` 与 mock 助手账号问答统一改为「所有账号均须绑定唯一主流邮箱；存量未绑定邮箱的老账号登录后需先完成邮箱绑定，才可继续使用流浪小说、人生进度条等全站功能（绑定后不可更换或解绑）」。
- `wf.html`：删除 `#emailBindBanner` 与 `<dialog id="bindEmailModal">`（避免重复表单 ID），在 `<main>` 内新增 `<section id="mandatoryEmailBindArea" class="card mandatory-email-bind hidden">`，内含 `#mandatoryBindTitle`、说明文案与 `#bindEmailForm`（`#bindEmail`、`#bindCaptchaImg`、`#btnRefreshBindCaptcha`、`#bindCaptchaAnswer`、`#bindEmailCode`、`#btnSendBindCode`、`#doBindEmail`、`#bindEmailStatus`），**无「暂不」或「关闭」按钮**。
- `wf.js`：`state.emailBindRequired` 默认 `false`；新增 `applyMandatoryBindGate(required)`（门禁态隐藏 `#authArea`/`#appArea`、导航只留 `#btnLogout`、`#whoami` 显示「（待绑定邮箱）」、自动 `loadCaptcha('bind')`；解除时恢复业务按钮，`#btnAdmin` 仍按角色）与 `switchToMandatoryBindGate()`。`bootstrap()` 命中 `me.emailBindRequired === true` 时立即 `return`，不发任何业务请求。`api()` 把后端 `data.code` 挂到 `err.code`、`resp.status` 挂到 `err.status`，遇 `403 + EMAIL_BIND_REQUIRED` 自动触发 `bootstrap()`（旧标签页兜底）。`submitAuth` 读取 `loginRes.emailBindRequired`，为真则留在本页进入绑定视图并保留 `?next=`；`#bindEmailForm` 提交成功后清空 `state.emailBindRequired`、更新 `emailBound`/`emailMasked`，按 `?next=`（仅 `life.html` / `worldbook.html`）回跳，否则 `bootstrap()` + `wf-signed-in` + toast「邮箱绑定成功」。移除 `syncEmailBindBanner` / `openBindEmailModal` / `closeBindEmailModal` / `BIND_EMAIL_DISMISS_KEY` 及相关事件绑定。
- `wf.css`：移除 `.email-bind-banner` / `.bind-email-modal` 样式，新增 `.mandatory-email-bind`（最大宽度 540px、居中、金边 + 朱砂顶线），并用 `body[data-wf-page] .mandatory-email-bind button { min-height: 44px }` 压过 `site-ui.css` 的 36px 全站基准。
- `life.html` / `life.js`：`#authGate` 的标题、提示、介绍卡与按钮补 `#authGateTitle` / `#authGateHint` / `#authGateIntro` / `#authGateLoginLink`；`bootstrap()` 命中 `me.emailBindRequired` 时切换为「请先绑定主流邮箱 / 前往绑定邮箱」（链接仍为 `wf.html?next=life.html`），不展示 `#lifeApp`、不调用 `refresh()`、`#walletBar` 保持隐藏；未登录与异常分支保持原文案。
- `worldbook.html` / `worldbook.js`：同上，命中门禁时不展示 `#appShell`、不请求 `/wf/api/worldbooks`，按钮文案切为「前往绑定邮箱」，链接仍为 `buildLoginNextLink()`。
- `site-notices.js`：`check()` 增加 `me.emailBindRequired` 判断，未绑定用户直接静默，避免在任意页面触发 `/wf/api/messages` 403。
- `scripts/test-email-auth.js`：新增全员门禁闭环断言（config 开关、登录/`me` 的 `emailBindRequired`、普通与 admin 老账号业务接口 403 + `EMAIL_BIND_REQUIRED`、安卓 UA 文案、未绑定期间白名单路由可用、绑定后业务接口恢复 200）。
- `scripts/test-continuation-ui.js`：缓存号断言同步为 `wf.css?v=22`、`wf.js?v=23`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无表结构变更。响应新增字段：`GET /wf/api/auth/config` → `requireEmailBinding`；`POST /wf/api/auth/login` → `emailBindRequired`；`GET /wf/api/auth/me` → `emailBindRequired`（未绑定时 `unreadCount` 固定为 `0`）。新增错误契约：业务路由未绑定邮箱返回 `403 { error, code: 'EMAIL_BIND_REQUIRED' }`（网页端「请先绑定主流邮箱后再使用本站功能」，安卓端「请先在网页端（wanderingfiction.xyz/wf.html）登录后绑定主流邮箱，再回到 App 使用」）。`POST /wf/api/auth/email/bind` 语义不变，仅中间件由 `requireAuth` 换为 `requireSession`。无 `localStorage` 键变化（`wf_bind_email_dismissed` 已随可跳过横幅一并移除）。
- **前端静态资源缓存号 (`?v=`)**：`wf.html` → `wf.css?v=22`、`wf.js?v=23`、`site-notices.js?v=entry3`；`life.html` → `life.js?v=16`、`site-notices.js?v=entry3`；`worldbook.html` → `worldbook.js?v=12`、`site-notices.js?v=entry3`；`index.html` → `site-notices.js?v=entry3`；`scripts/test-continuation-ui.js` 断言同步。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 `CORE_GUIDE` 与 `ai-provider.js` 的 mock 账号问答；`scripts/test-writing-guide.js` 既有正则断言全部保持通过。
- **环境变量**：线上 `.env` 无需新增配置即可生效——`NODE_ENV=production` 且已配置 163 SMTP，`WF_REQUIRE_EMAIL_BINDING` 留空即 `auto` → 跟随 `resolvedRequireRegisterEmail` = `true`；本地历史测试脚本（未传 `emailProvider` 且非 production）解析为 `false`，保证 11 个既有脚本零改动全绿。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`npm run check` 通过（56 个 JS 文件 + 2 个内联脚本）；`npm test` 12 项全绿（含升级后的 `scripts/test-email-auth.js`）；浏览器回归 `test-continuation-ui.js`、`test-collaboration-room.js`、`test-relay-reference.js`、`test-life-ui.js` 在 360px / 1280px 均 0 报错。另用无头 Chrome 实测强制绑定视图：两种视口无横向溢出、卡片居中（1280px 下 540px）、无重复 ID、无跳过按钮、业务导航全部隐藏、按钮高度 44px。
- **Git 状态**：基准提交 `68da6b0`。本轮 16 个改动文件 + 本变更文档 + `.agents/changes/INDEX.md` 已精确提交（`feat(auth): enforce mandatory email binding across all users and pages`）并推送至 `origin/main`；工作区原有的 `.workbuddy/`、`a-share-daily-review-20261208.html` 等无关文件未纳入提交。
- **线上部署状态**：`deployed-aliyun`。已先执行 `node aliyun-backend/backup-db.js` 热备数据库，再用 `rsync -avzR` 仅同步本轮 16 个改动文件与本变更文档到 `39.97.40.93:/var/www/wanderingfiction`，并把 `git show HEAD:.agents/changes/INDEX.md` 写入远程同名路径，随后 `pm2 reload wanderingfiction-api` 且进程 `online`。公网核验：`https://api.wanderingfiction.xyz/health`、`/wf/api/auth/config` 返回 `requireRegisterEmail: true`、`requireEmailBinding: true`、`emailConfigured: true`，静态资源 SHA-256 与本地逐字节一致。
- **登录态验收说明**：本轮**未持有真实线上登录账号**，因此未执行登录后的强制绑定页面与绑定成功回跳的真人验收（不以匿名 401 或模拟会话代替）。服务端门禁闭环已由 `scripts/test-email-auth.js` 在本地真实 HTTP + SQLite 环境下完整覆盖；线上仅完成上述匿名接口与静态资源核验，建议后续用真实账号补一次登录验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **不可破坏的不变量**：绑定入口 `POST /wf/api/auth/email/bind` 必须保持 `requireSession`，一旦改回 `requireAuth`，未绑定用户会被自己的门禁拦死、永远无法绑定。`GET /wf/api/auth/me` 在 `emailBindRequired` 为真时必须继续跳过未读数查询，否则未绑定用户仍会触发业务数据读取。
- **新增业务路由必须挂 `requireAuth` / `requireAdmin`**：门禁只在这两个中间件上生效，任何绕过它们的新路由（例如直接读 `req.user`）都会成为未绑定用户的越权入口。
- **`authVisible(loggedIn)` 必须保持原行为**：`test-continuation-ui.js`、`test-collaboration-room.js`、`test-relay-reference.js` 会直接设 `state.user = { id, role, username }` 并调用 `authVisible(true)`，此时 `state.emailBindRequired` 为 `false`，`#appArea` 必须可见、`#mandatoryEmailBindArea` 必须隐藏；强制绑定逻辑只能放在 `applyMandatoryBindGate()` 与 `bootstrap()` 中。
- **本地历史测试脚本不要显式传 `requireEmailBinding`**：11 个既有脚本依赖 `auto` 解析为 `false`，显式传 `true` 会让它们的免邮箱注册用户被 403 拦断。
- **安卓端**：服务端已对 `WanderingFictionAndroid` UA 返回网页端绑定引导文案，但安卓 App 本身尚未针对 `403 EMAIL_BIND_REQUIRED` 做界面适配；如需 App 内引导绑定，需另行发版。
- **部署注意**：线上 `.env` 不要写入或打印密钥；`WF_REQUIRE_EMAIL_BINDING` 留空即为 `auto`，如需临时放行可显式设为 `false` 并 `pm2 reload`，恢复时务必改回 `auto`/`true`。
