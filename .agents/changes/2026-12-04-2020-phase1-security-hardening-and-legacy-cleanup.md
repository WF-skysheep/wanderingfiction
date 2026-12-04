---
timestamp: "2026-12-04 20:20:56 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "a19aad4"
summary: "完成第一阶段安全与工程加固（Cookie SameSite/Origin 校验、Express 异步与并发注册保护、Nginx/语法检查升级）并清除全部历史遗留文件"
files_changed:
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/.env.example"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/001_init.sql"
  - "aliyun-backend/deploy/wanderingfiction.production.nginx.conf"
  - ".gitignore"
  - "package.json"
  - "scripts/check-syntax.js"
  - "scripts/smoke-test.js"
  - "site-art.css"
  - "site-art.js"
  - "site-flow.css"
  - "site-flow.js"
  - "site-theme.css"
  - "wf-server/data/.gitkeep"
---

# 完成第一阶段安全与工程加固（Cookie SameSite/Origin 校验、Express 异步与并发注册保护、Nginx/语法检查升级）并清除全部历史遗留文件

## 1. 变更背景与目标 (Why)

根据全站代码审查路线图推进**第一阶段（安全与工程加固）**并**清除全部未引用历史文件**（`paca` 模块按用户指示保持原样不动）：
1. **消除跨站写请求（CSRF）隐患**：此前 `wf-app.js` 在生产环境未设置 `WF_COOKIE_SAMESITE` 时默认回退为 `'none'`，且 CORS 中间件仅拦截 `OPTIONS` 预检，不拦截非白名单 `Origin` 的直接 `POST/DELETE` 请求（含 `<form method="POST">` 及沙箱 `Origin: null`）。
2. **修复 Express 4 异步路由未捕获异常与认证竞态**：Express `4.21.2` 不自动捕获 `async` 路由中的 Promise Rejection；`POST /wf/api/auth/register` 在 `bcrypt.hash` 异步窗口内并发同名注册会抛出未捕获的 `SQLITE_CONSTRAINT_UNIQUE` 导致进程退出，且密码无最大长度限制、登录接口存在枚举时序差异与每次登录强制全表清理 session 的开销。
3. **封堵静态目录敏感文件暴露与工程检查盲区**：生产 Nginx 原规则未拦截根目录 `AGENTS.md`（含服务器 IP 与路径）及 `android-app/` 目录；`npm run check` 原先手写检查 9 个文件，漏检了 `site-notices.js`、`backup-db.js`、`trade-*` 等 15 个脚本。
4. **清除历史残留**：彻底删除无任何页面引用的旧视觉/工作流静态文件、空目录及已下线模块（图书馆 `library` / 扶正器 `keeper`）的建表代码。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-app.js`：
  - 新增 `MAX_PASSWORD_LENGTH = 128`、模块级预计算 `DUMMY_PASSWORD_HASH`、`asyncHandler(fn)` 与 `isUniqueConstraintError(error)`。
  - `createApp()` Cookie 与 CORS 中间件：默认 `cookieSameSite` 统一为 `'lax'`；对非 `GET`/`HEAD`/`OPTIONS` 请求，当携带 `Origin` 请求头且既不在 `corsOrigins` 白名单中也不与当前 `Host` 同源时（包括 `Origin: null`），直接返回 `403 { error: '跨域请求来源未授权' }`。
  - 将全部 9 个 `async` 路由（`/wf/api/assistant/chat`、`/wf/api/auth/register`、`/wf/api/auth/login`、`/wf/api/projects`、`/wf/api/ai/opening`、`/wf/api/ai/project-draft`、`/wf/api/worldbooks/:id/ai-assist`、`/wf/api/paca/days/:date/report`、`/wf/api/projects/:id/handoff-draft`）统一包裹 `asyncHandler`，并在 `createApp()` 末尾挂载兜底错误处理中间件。
  - `POST /wf/api/auth/register`：校验密码上限 `128` 字符，捕获 `INSERT INTO users` 的 `UNIQUE` 约束冲突返回 `409 用户名已存在`。
  - `POST /wf/api/auth/login`：将 `cleanExpiredSessions(db, true)` 改为节流调用 `cleanExpiredSessions(db)`；对不存在的用户或超长密码执行 `DUMMY_PASSWORD_HASH` 比对后再返回 `401`，消除用户名枚举时序差异。
- `aliyun-backend/.env.example`：移除硬编码 `WF_COOKIE_SECURE=false`（改为空值并注明生产自动 `true`、本地自动 `false`），清理已下线酒馆注释。
- `aliyun-backend/deploy/wanderingfiction.production.nginx.conf`：将根目录文档屏蔽规则扩展为 `^/(?:package(?:-lock)?\.json|[^/]+\.md|CNAME)$`（覆盖 `AGENTS.md` 与 `README.md`），并在工程目录屏蔽正则中加入 `android-app` 与 `work`。
- `.gitignore`：移除废弃的 `wf-server/data/*.db`，补齐 `aliyun-backend/.env*`、`aliyun-backend/data/*.db*`、`aliyun-backend/logs/*.log`。
- `aliyun-backend/db.js` & `aliyun-backend/migrations/001_init.sql`：
  - `openDatabase()` 默认回退路径从 `wf-server/data/wf.db` 修正为 `aliyun-backend/data/wf.db`。
  - 移除已下线模块的 `ensureLibraryTables`、`ensureKeeperTables`、`idx_library_books_*` 索引及 `001_init.sql` 末尾的 `keeper_categories` / `keeper_items` 建表语句（不影响线上存量表数据，仅停止在新库创建废弃表）。
- `scripts/check-syntax.js` & `package.json`：新增自动遍历根目录、`aliyun-backend/`、`aliyun-backend/deploy/`、`trade/`、`scripts/`、`.agents/skills/agent-change-log/scripts/` 的语法检查器（共覆盖 24 个 `.js/.cjs/.mjs` 文件），并将 `package.json` 的 `"check"` 脚本指向 `node scripts/check-syntax.js`。
- `scripts/smoke-test.js`：新增跨站恶意 `Origin` 与 `Origin: null` 写请求拦截（`403`）、超长密码注册拒绝（`400`）、并发同名注册竞态（`[200, 409]`）及登录响应 `SameSite=Lax` 的自动化测试。
- 已清除的历史文件与目录（删除）：
  - 静态文件：`site-art.js`、`site-art.css`、`site-flow.js`、`site-flow.css`、`site-theme.css`
  - 废弃目录与临时包：`wf-server/`（含 `wf-server/data/.gitkeep`）、`wf-deploy.tar.gz`、`work/`、`aliyun-backend/data/library/`

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - `POST /wf/api/auth/register`：新增密码超过 128 字符返回 `400 { error: '密码不能超过 128 个字符' }`；并发同名注册稳定返回 `409 { error: '用户名已存在' }`。
  - 所有非安全方法（`POST`/`PUT`/`PATCH`/`DELETE`）：若携带未授权跨站 `Origin` 头（含 `'null'`），返回 `403 { error: '跨域请求来源未授权' }`；无 `Origin` 头（如原生 Android `ApiClient.java`、脚本）或同源 / 白名单 `Origin` 不受影响。
  - 登录 Cookie `wf_sid`：未显式设置 `WF_COOKIE_SAMESITE` 时生产环境默认由 `None` 改为 `Lax`（主站 `wanderingfiction.xyz` 与 `api.wanderingfiction.xyz` 同主域，跨子域 `fetch` 正常携带 Cookie）。
- **前端静态资源缓存号 (`?v=`)**：不涉及（未修改线上在用的静态 JS/CSS 文件，仅删除了无任何 HTML 引用的死文件）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及（用户可见业务流程未变化，`paca` 保持原状）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run check`：通过（`Syntax check passed (24 files).`）
  - `npm test`：通过（`smoke test passed` + `city model cache test passed`，含新增 CSRF / 并发注册 / 密码长度 / Cookie 策略断言）
- **Git 状态**：基准提交 `a19aad4`（已合并纳入本地 `git commit`，未执行 `git push`）。
- **线上部署状态**：`deployed-aliyun`（已热备数据库并部署至阿里云 `39.97.40.93:/var/www/wanderingfiction`，Nginx 与 PM2 均已重载生效，线上废弃文件已清理）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **PACA 模块暂勿改动**：用户已明确指示 `paca.html` 及导航入口暂保留现状，留待后续专门迭代。
- **部署阿里云时的注意点**：
  1. 同步文件到 `/var/www/wanderingfiction` 时若使用不带 `--delete` 的 `scp`/`rsync`，服务器上可能仍残留旧的 `site-art.*`、`site-flow.*`、`site-theme.css`（不影响运行，也可在服务器手工清理，但切勿对 `aliyun-backend/data/` 或 `downloads/` 误用 `--delete`）。
  2. `wanderingfiction.production.nginx.conf` 已更新，发布到线上时需同步到服务器 Nginx 配置目录并 `nginx -t && reload`（注意 `README.md` 提醒：保留服务器上独立桌游的 Nginx include）。
  3. 确认服务器 `aliyun-backend/.env` 中 `CORS_ORIGIN` 包含 `https://wanderingfiction.xyz`，否则前端跨域写请求会被新增的 `Origin` 强校验拦截为 `403`。
