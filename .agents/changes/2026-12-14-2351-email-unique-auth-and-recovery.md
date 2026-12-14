---
timestamp: "2026-12-14 23:51:27 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "c602243"
summary: "上线主流邮箱唯一认证与账号找回体系：26域白名单与别名归一化去重、自托管暗夜活字SVG图形码、零依赖原生SMTP发信、单IP每日注册上限、用户名/邮箱双登录、找回用户名重置密码及老账号绑定引导"
files_changed:
  - "aliyun-backend/.env.example"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/email-auth.js"
  - "aliyun-backend/email-provider.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/server.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "package.json"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-email-auth.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 上线主流邮箱唯一认证与账号找回体系：26域白名单与别名归一化去重、自托管暗夜活字SVG图形码、零依赖原生SMTP发信、单IP每日注册上限、用户名/邮箱双登录、找回用户名重置密码及老账号绑定引导

## 1. 变更背景与目标 (Why)

原先 `users` 表仅记录 `username` 与 `password_hash`，既无法阻挡同一用户无限注册小号（也没有外部实名锚点），也无法在用户遗忘用户名或密码时提供自助找回能力。结合国内个人站点零短信签名资质卡点的落地实际，由 MiniMax M4（`max` 档 / `400k` 上下文）编写并经主协调器复核打磨，落地完整的**方案一（主流邮箱唯一认证与自助找回体系）**：

1. **一人一号强唯一去重**：内置 26 个需实名手机号或强反滥用的主流邮箱域名白名单（QQ、163/126、Gmail、Outlook、iCloud、阿里云及三大运营商邮箱等，彻底拦截十分钟临时邮箱与自建域名裂变），并在入库前剥离 `+` 别名后缀、Gmail 点号及 `googlemail.com` 别名映射，配合单 IP（HMAC 哈希不落明文）24 小时最多注册 2 个账号的硬上限。
2. **自助找回用户名与密码 + 双登录**：登录输入框同时支持「用户名」或「已绑定邮箱（含大小写与别名形式）」；忘记用户名或密码时通过邮件验证码重置密码（邮件正文与接口响应均同步返回关联的 `username`，重置后立即吊销该账号全部历史登录会话）。
3. **存量老账号平滑过渡与零外部依赖发信**：历史无邮箱老账号仍可正常登录，登录后在 `#appArea` 顶部展示一次性绑定引导（绑定后永久锁定不可解绑换绑，堵死解绑释放邮箱再开小号的漏洞）；采用 Node.js 原生 `tls` / `net` / `crypto` 实现 465 SSL 直连与 587 STARTTLS SMTP 客户端及暗夜活字风内联 SVG 图形验证码，零新增第三方 npm 依赖。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/email-auth.js`（新增）：实现 `DEFAULT_ALLOWED_EMAIL_DOMAINS`（支持 `WF_ALLOWED_EMAIL_DOMAINS` 覆盖）、`normalizeEmailAddress()`、`maskEmail()`、自托管 120×40 暗夜活字风 `generateSvgCaptcha()`（4 位无歧义字符集、`data:image/svg+xml;base64,...` 杜绝 `innerHTML` XSS）以及基于 `AUTH_SECRET` 的单向 HMAC-SHA256 `hashAuthToken()` / `timingSafeHashEqual()`。
- `aliyun-backend/email-provider.js`（新增）：零第三方依赖实现 `createEmailProvider(env)`，支持 `smtp`（465 SSL 直连、587 STARTTLS、本地 127.0.0.1 明文测试 SMTP、多行响应解析、`AUTH LOGIN`/`AUTH PLAIN`、CRLF 注入清洗、RFC 2047 UTF-8 Base64 标题与显示名、76 列折行 Base64 正文与 dot-stuffing、15s 超时销毁）、`mock`（内存保留最近 200 封 `sentEmails`）与 `disabled`（抛 `EMAIL_NOT_CONFIGURED`）。
- `aliyun-backend/db.js`：`runMigrations(db)` 新增幂等 `ensureEmailAuthTables(db)`，为 `users` 补充 `email`、`email_normalized`、`email_verified_at` 可空列及部分唯一索引 `idx_users_email_normalized`，创建 `email_verification_codes`、`auth_captchas`、`auth_registration_ips` 三张表与复合索引。
- `aliyun-backend/wf-app.js`：`createApp()` 新增 `emailProvider`、`requireRegisterEmail`、`maxRegistrationsPerIp24h` 可选参数；`WF_REQUIRE_REGISTER_EMAIL=auto` 下生产环境（`NODE_ENV=production`）或已配置发信时强制开启邮箱注册验证，本地既有未传 `emailProvider` 的历史测试脚本自动保持兼容；`sessionById` 派生 `req.user.emailBound` 与脱敏 `req.user.emailMasked`（不直出完整邮箱）。
- `aliyun-backend/routes/auth-assistant.js` & `aliyun-backend/server.js`：
  - 新增 `GET /wf/api/auth/config`、`GET /wf/api/auth/captcha`（每分钟 30 次限流、`no-store`）、`POST /wf/api/auth/email/send-code`（一次性消费图形码防重放、同邮箱同用途 60s 冷却、每小时同邮箱 5 次 / 同 IP 10 次上限、发信失败自动回滚验证码记录）、`POST /wf/api/auth/password/reset`（重置密码 + 返回 `username` + 清空 `sessions` 表全部旧会话）、`POST /wf/api/auth/email/bind`（存量老用户绑定邮箱，禁止换绑/解绑与占用他人邮箱）。
  - 升级 `POST /wf/api/auth/register`（强制邮箱白名单 + 6 位验证码错误满 5 次作废 + 单 IP 24h 上限 + `db.transaction.immediate()` 原子校验写入；`WanderingFictionAndroid` UA 未带邮箱注册时返回去网页端完成验证注册再回 App 登录的专属提示）与 `POST /wf/api/auth/login`（用户名或已绑定邮箱双登录）。
  - `/health` 与 `/wf/api/health` 新增 `emailAuth: true`。
- `wf.html`、`wf.css`（`?v=21`）、`wf.js`（`?v=22`）：登录卡新增 `#btnShowReset` 与 `#resetPasswordPanel` 找回面板（重置后自动回填用户名并聚焦密码框）；注册卡新增 `#regEmailSection`（主流邮箱输入、内联 SVG 占位与自动加载图形码、60s 倒计时发码）；`#appArea` 顶部新增存量老账号 `#emailBindBanner` 与 `<dialog id="bindEmailModal">`；`#whoami` 展示脱敏绑定状态，手机端 360px 触控目标均 `>= 44px`。
- `aliyun-backend/site-knowledge.js`、`aliyun-backend/ai-provider.js`、`aliyun-backend/.env.example`：同步更新 `CORE_GUIDE`、Mock 助手账号问答与 `.env.example` SMTP/邮箱认证配置说明。
- `scripts/test-email-auth.js`（新增）、`scripts/test-continuation-ui.js`、`package.json`：新增全链路专项测试（白名单、别名/Gmail 点号归一化、图形码一次性消费防重放、注册冷却/5 次错误作废/IP 24h 上限/Android UA 引导、双登录、找回用户名并吊销旧会话、老账号绑定防换绑、真实本地 TCP SMTP 协议发信解码校验）并接入 `npm test`；同步更新 `test-continuation-ui.js` 静态资源缓存号断言。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - `users` 表幂等新增 `email`、`email_normalized`（非空唯一索引）、`email_verified_at`；新增 `email_verification_codes`、`auth_captchas`、`auth_registration_ips` 表。
  - 新增 `GET /wf/api/auth/config`、`GET /wf/api/auth/captcha`、`POST /wf/api/auth/email/send-code`、`POST /wf/api/auth/password/reset`、`POST /wf/api/auth/email/bind`。
  - `POST /wf/api/auth/login` 与 `GET /wf/api/auth/me` 的 `user` 对象新增 `emailBound: boolean`、`emailMasked: string | null`（严禁直出未脱敏 `email`）。
  - 新增环境变量：`WF_EMAIL_PROVIDER`、`WF_SMTP_HOST`、`WF_SMTP_PORT`、`WF_SMTP_SECURE`、`WF_SMTP_STARTTLS`、`WF_SMTP_USER`、`WF_SMTP_PASS`、`WF_SMTP_FROM`、`WF_REQUIRE_REGISTER_EMAIL`、`WF_MAX_REGISTRATIONS_PER_IP_24H`、`WF_ALLOWED_EMAIL_DOMAINS`。
- **前端静态资源缓存号 (`?v=`)**：已将 `wf.html` 中 `wf.css?v=20` 升至 `wf.css?v=21`、`wf.js?v=21` 升至 `wf.js?v=22`，并同步更新 `scripts/test-continuation-ui.js` 断言。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步在 `CORE_GUIDE` 与 `ai-provider.js` 补充主流邮箱注册防小号、用户名/邮箱双登录、找回用户名与密码及老账号补充绑定说明。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check && npm run check`：通过（56 JS 文件 + 2 内联 HTML 脚本零语法错误）。
  - `npm test`：全部 12 项测试套件全绿通过（原有 11 项 + 新增 `scripts/test-email-auth.js` 含真实 TCP SMTP 发信解码测试）。
  - 浏览器双视口（`360px` / `1280px`）UI 回归：`test-continuation-ui.js`、`test-collaboration-room.js`、`test-relay-reference.js`、`test-life-ui.js` 全部通过。
- **Git 状态**：基准提交 `c602243`，已提交并推送至 `origin/main`（保留工作区原有的无关未提交文件未纳入提交）。
- **线上部署状态**：`deployed-aliyun`（已热备线上 SQLite 数据库、同步前后端文件至 `tianyang@39.97.40.93:/var/www/wanderingfiction`、执行 `node aliyun-backend/migrate.js` 与 `pm2 reload wanderingfiction-api`，并核对公网 `/health`、`/wf/api/auth/config`、`/wf/api/auth/captcha` 及静态资源哈希一致）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **线上 SMTP 凭据启用**：线上 `NODE_ENV=production` 已自动开启 `requireRegisterEmail: true`（阻断无邮箱批量注册）；站长在 `/var/www/wanderingfiction/aliyun-backend/.env` 中填入 `WF_SMTP_HOST`（如 `smtp.qq.com` / `smtp.163.com` / `smtpdm.aliyun.com`）、`WF_SMTP_PORT=465`、`WF_SMTP_USER`、`WF_SMTP_PASS` 后执行 `pm2 reload wanderingfiction-api --update-env` 即可激活真实发信（未配置前点发码安全返回 `503` 提示）。
- **切勿允许自行解绑邮箱或泄漏完整邮箱**：绑定邮箱后不支持用户自助解绑/换绑（否则用户解绑后可释放同一邮箱反复注册新小号）；所有用户态接口仅返回 `emailBound` 与 `emailMasked`。
- **保持图形码一次性消费与 `AUTH_SECRET` 稳定**：`consumeCaptcha()` 必须在首次校验时立即置 `consumed_at` 防重放爆破；线上已有 `AUTH_SECRET` 请勿随意轮换以免未消费验证码失效。
