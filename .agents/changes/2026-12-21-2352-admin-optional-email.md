---
timestamp: "2026-12-21 23:52:15 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "49f013f"
summary: "管理员免绑邮箱，普通用户保留注册验邮及绑定限制，登录和已有会话统一按当前角色判断"
files_changed:
  - "README.md"
  - "aliyun-backend/.env.example"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "android-app/README.md"
  - "life.html"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-email-auth.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "site-workspace.js"
  - "worldbook.html"
  - "worldbook.js"
---

# 管理员免绑邮箱，普通用户保留注册验邮及绑定限制，登录和已有会话统一按当前角色判断

## 1. 变更背景与目标 (Why)

按站主要求调整 12 月 16 日的绑定规则。管理员使用用户名和密码登录后即可进入站内各模块和管理员台。普通账号的注册、登录后绑定、找回和权限检查维持原样。已有邮箱不解绑，不改任何账号的角色。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-app.js` 在 createApp 中定义 needsEmailBinding(user)，用服务器读取的角色和真实 emailBound 判断。requireAuth 与 requireAdmin 共用该判断，管理接口仍独立校验 admin 权限。
- `aliyun-backend/routes/auth-assistant.js` 的 POST /wf/api/auth/login 和 GET /wf/api/auth/me 共用同一函数。未绑管理员能收到未读数、偏好和首页概览，未绑普通用户仍只得到受限会话。
- `site-workspace.js`、`worldbook.js` 的绑定提示只说明当前账号的操作。站内助手 CORE_GUIDE、ANDROID_GUIDE、ai-provider.js 的本地回复、配置示例及两份 README 同步规则。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 未绑管理员的 `emailBindRequired` 为 false，`user.emailBound` 仍为 false，`emailMasked` 仍为 null。普通用户未绑时业务接口仍返回 403 EMAIL_BIND_REQUIRED。GET /wf/api/auth/config 保持全局开关语义，账号是否必须绑定以登录及会话接口为准。
- `practice.html` 与 `life.html` 使用 `site-workspace.js?v=2`，`worldbook.html` 使用 `worldbook.js?v=17`。同步 smoke-test.js 断言。网页与现有 Android 客户端都读取服务端 emailBindRequired，本次无需发 APK。
- 无数据库迁移、Cookie、localStorage 或生产环境变量变更。原绑定接口仍可校验验证码，绑定后的唯一性和找回规则不变。

## 4. 验证与发布状态 (Verification & Deploy)

- 新增的 scripts/test-email-auth.js 用例在原代码复现管理员登录被要求绑定。修复后覆盖管理员未绑及已绑、普通用户绑定前后、安卓请求、同会话升降级、普通用户传入角色无效和非管理员权限拒绝。
- git diff --check 与 npm run test:all 通过，含 73 个 JS、2 个行内脚本、服务端及六组 UI 测试。scripts/test-site-ui.js 在临时 SQLite 中开启强制绑定，验证普通用户进入绑定页并提交预置的本地验证码、未绑管理员在浏览器中打开管理员台。scripts/test-writing-guide.js 检查助手回答。
- 基准 49f013f，代码 `67cda1d98a` 已先推送到 GitHub origin/main，再按提交清单发布到 39.97.40.93:/var/www/wanderingfiction，状态为 deployed-aliyun。旧文件及 SQLite 热备份位于 `/home/tianyang/backups/wf-admin-email-67cda1d9.SBYHsSAk`，数据库备份通过 quick_check。
- 9 份运行文件部署前后分别核对旧版、新版 SHA-256，PM2 重载后进程 online。服务器本机和公网健康检查通过，注册和普通用户绑定开关仍为 true。公网 3 份 HTML、2 份脚本均与提交一致，旧 HTML ETag 请求均返回 200。
- 阿里云 Node 20 直接加载部署后的模块，在隔离环境与临时 SQLite 上重跑 scripts/test-email-auth.js，通过全部 HTTP 和本机 SMTP 测试。未触及生产账号、邮箱绑定和角色数据。
- 线上 Chrome 已登录的普通账号可进入作品大厅、练笔工坊和人生进度条，账号菜单没有管理员台。此次只读验收，无作品或评论写入，未复制凭据，保留原标签页。没有可用的未绑管理员或未绑普通用户线上登录会话，未做这两项线上真实账号验收。未做安卓真机验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要关闭 WF_REQUIRE_EMAIL_BINDING 或 WF_REQUIRE_REGISTER_EMAIL。仅当前数据库角色 admin 免绑，账号降为普通用户后下一次请求立即恢复限制。不要根据客户端角色或用户名放行，也不要将免绑伪装成已绑定。
- 保持 /auth/email/bind 使用 requireSession。停留在旧绑定页的管理员可刷新页面或重开应用以重新读取会话。无邮箱时无法使用邮箱找回密码。
