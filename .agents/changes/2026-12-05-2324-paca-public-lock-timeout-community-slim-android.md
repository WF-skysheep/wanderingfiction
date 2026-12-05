---
timestamp: "2026-12-05 23:24:52 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "37eea20"
summary: "公开 PACA 全站导航与首页三栏布局、实现接力 24 小时无编辑防死锁自动释放、归档作品回响并精简三栏社区，同步发布 Android v1.1.24"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/server.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/CreatorCommunityScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/HomeScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ParagraphCommentsScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ReaderFeedbackScreen.java"
  - "android-app/release-notes.json"
  - "android-app/version.properties"
  - "index.html"
  - "paca.html"
  - "package.json"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-writer-lock-timeout.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 公开 PACA 全站导航与首页三栏布局、实现接力 24 小时无编辑防死锁自动释放、归档作品回响并精简三栏社区，同步发布 Android v1.1.24

## 1. 变更背景与目标 (Why)

按用户确认的 WF 网站演进方案落地 4 项核心改进（不开放游客浏览 `wf.html` 正文、不改动 `trade/`）：
1. **精简冗余交互与清理技术债**：将已与段落评论重复的「作品回响 (`project_feedback`)」收敛为只读历史归档；将创作者社区从 6 个标签精简为「发现创作者 / 追更与动态 / 我的主页」3 栏；清理 `server.js` `/health` 废弃特性标记。
2. **向所有用户公开 PACA 并合理布局**：在全站 4 个主页面顶栏 `.home-nav` 暴露 `PACA` 入口，在首页 `index.html` Hero 下方新增 3 栏 Nocturne Atelier 入口区 `.home-pillars`（流浪小说 / 流浪世界书 / PACA），升级 `paca.html` 未登录引导页 `#authGate` 为 4 阶段（Plan / Action / Check / Award）说明并支持 `wf.html?next=paca.html` 登录后回跳。
3. **接力执笔防死锁**：为 `projects` 增加 `claimed_at` 字段与 24 小时无编辑自动释放机制，以 `max(claimed_at || updated_at, continuation draft updated_at)` 判定活跃期；超时自动释放时保留原执笔者未提交草稿、写入审计日志并发送站内通知。
4. **Android 兼容与 `v1.1.24` 同步发布**：后端 100% 保留旧版 `v1.1.23` 仍会调用的兼容端点，同时将 Android 客户端同步升级至 `v1.1.24`（新增原生段落评论页、执笔超时提示、双栏协作室、三栏社区与只读历史回响）。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-shared.js`：新增 `WRITER_LOCK_TIMEOUT_HOURS = 24`、`resolveWriterLockTimeoutMs()`；增强 `beijingEpochMs()` 同时兼容 `YYYY-MM-DD HH:mm:ss` 与带偏移量/ISO 时间字符串。
- `aliyun-backend/db.js`：在 `ensureProjectColumns(db)` 为 `projects` 幂等迁移 `claimed_at TEXT` 列，并新增索引 `idx_projects_active_writer ON projects(status, current_writer_id)`。
- `aliyun-backend/wf-app.js`：`createApp()` 支持 `writerLockTimeoutMs` 配置；新增 `computeLockExpiresAt()`、`releaseExpiredWriterLocks()` 事务（自动释放过期执笔权，绝不删除 `writing_drafts`，发送「续写权已超时自动释放」站内消息并写 `writer_lock_auto_released` 审计）；更新 `claimProjectTx`（先释放过期锁并写入 `claimed_at`）、`continueProjectTx`（释放时清空 `claimed_at`）及 `getCreatorWorkspace()`（返回 `claimedAt`/`lockExpiresAt`）。
- `aliyun-backend/routes/projects-collaboration.js`：`GET /wf/api/projects`、`GET /wf/api/projects/:id` 读取前调用 `releaseExpiredWriterLocks()`；查询补充 `p.claimed_at` 与续写草稿 `writer_draft_updated_at`；`mapProjectPayload()` 暴露 `claimedAt`、`lockExpiresAt`、`writerLockTimeoutHours`。
- `aliyun-backend/routes/writing-admin.js`：`GET /wf/api/admin/projects` 触发过期锁清理；`/projects/:id/complete`、`/admin/projects/:id/complete`、`/admin/projects/:id/release-writer` 同步将 `claimed_at` 置空。
- `aliyun-backend/routes/auth-assistant.js`：`GET /wf/api/health` 增加 `writerLockTimeoutHours`。
- `aliyun-backend/server.js`：精简 `/health` 特性开关（移除已退役的 `collaborationTasks`、`writingContext`、`collaborativeOutline`、`continuationHandoffs`、`feedbackWorkflow`，补充 `paragraphComments`、`continuationRevisions`、`writerLockAutoRelease`），继续保留 `POST /api/city-intro` 兼容安卓端。
- `aliyun-backend/site-knowledge.js` & `aliyun-backend/ai-provider.js`：同步更新 `CORE_GUIDE` 与 Mock 助手文案，涵盖 PACA 全员开放、24 小时防死锁自动释放、三栏社区及作品回响归档至段落评论。
- `index.html`：`.home-nav` 增加 `PACA` 链接；`.writing-banner` 下方新增 3 栏 `.home-pillars` 展示「01 流浪小说」「02 流浪世界书」「03 PACA」。
- `worldbook.html`：`.home-nav` 增加 `PACA` 链接；`#authGate` 登录按钮指向 `wf.html?next=worldbook.html`。
- `paca.html`：升级 `#authGate` 为 4 阶段 `.paca-intro-grid`（Plan / Action / Check / Award）说明卡片，登录按钮指向 `wf.html?next=paca.html`。
- `wf.html`：`.home-nav` 增加 `PACA` 链接；`#communityModal` 从 6 标签精简为 3 标签（`discover` / `activity` / `profile`），将 `#communitySubscriptions` 与 `#communityFeed` 合并至 `#communityActivityPanel`；静态缓存号升至 `wf.css?v=12`、`wf.js?v=13`。
- `wf.css`：`.community-modal > .collaboration-tabs` 桌面与移动端均改为 3 列；新增 `.community-activity-section`；`.creator-stats` 改为 3 列。
- `wf.js`：`submitAuth()` 增加白名单 `?next=` 登录回跳（仅允许 `paca.html` / `worldbook.html`）；新增 `formatLockDeadline()` 并在 `.pen-banner` 与 `.pen-banner.occupied` 展示 24 小时防死锁保留截止时间；`renderProjectFeedback()` 改为只读历史归档（移除发表/有帮助/回应交互，仅当 `feedbackCount > 0` 时展示）；`COMMUNITY_TABS` 收敛为 3 栏并新增 `normalizeCommunityTab()`、`loadCommunityActivity()` 兼容旧标签参数，同步更新 `communityLoaded.delete('activity')` 失效联动。
- `android-app/.../ParagraphCommentsScreen.java`（新增）：原生段落评论与回复页面，对接 `GET/POST/DELETE /wf/api/projects/:id/continuations/:lineId/comments`。
- `android-app/.../ReaderFeedbackScreen.java`：改为只读历史回响归档（移除提交/有帮助/回应/转任务交互）。
- `android-app/.../NovelScreen.java`：作品头与执笔操作框展示 `lockExpiresAt` 与 24 小时自动释放说明；仅在 `feedbackCount > 0` 时显示「历史回响」入口；段落按钮由旧「评审本段」替换为「段落评论」（跳转 `ParagraphCommentsScreen`）；`CollaborationScreen` 精简为「世界书 + 创作团队」双栏并兼容旧 Tab 常量。
- `android-app/.../CreatorCommunityScreen.java`：精简为「发现创作者 / 追更与动态 / 我的主页」3 栏（合并追更与动态到 `TAB_ACTIVITY`），保留旧常量别名防内部跳转报错。
- `android-app/.../HomeScreen.java` & `MainActivity.java`：工作台「协作任务」入口替换为「追更与动态」；通知路由新增 `"comments"` → `ParagraphCommentsScreen`，`"community"` → `TAB_ACTIVITY`，退役通知类型安全回退到 `NovelDetailScreen`。
- `android-app/version.properties`、`android-app/release-notes.json`、`README.md`：版本号升至 `VERSION_CODE=26`、`VERSION_NAME=1.1.24`，同步更新发布说明与说明文档。
- `scripts/test-writer-lock-timeout.js`（新增）、`package.json`、`scripts/test-collaboration-room.js`、`scripts/test-continuation-ui.js`：补充 24 小时防死锁/草稿保留/旧版安卓兼容端点回归测试，更新缓存号与精简后 UI 断言。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - `projects` 表新增可空列 `claimed_at TEXT` 及索引 `idx_projects_active_writer`（启动时自动幂等迁移，向后兼容旧库，存量无 `claimed_at` 的执笔项目以 `updated_at` 兜底计算）。
  - `GET /wf/api/projects`、`GET /wf/api/projects/:id`、`GET /wf/api/workspace` 新增响应字段 `claimedAt`、`lockExpiresAt`、`writerLockTimeoutHours`；`GET /wf/api/health` 新增 `writerLockTimeoutHours`。
  - 环境变量新增可选 `WF_WRITER_LOCK_TIMEOUT_HOURS`（默认 `24`）。
  - 旧版 Android `v1.1.23` 依赖的 `POST /api/city-intro`、`GET /wf/api/flow/summary`、`/wf/api/community/*`、`/wf/api/projects/:id/feedback` 全部保留可用（返回 `200`）。
- **前端静态资源缓存号 (`?v=`)**：已将 `wf.html` 中引用升级为 `wf.css?v=12`、`wf.js?v=13`（并更新 `scripts/test-continuation-ui.js` 断言）；`site-ui.css`（4901B < 8KB）与 `paca.css/js`、`worldbook.css/js` 未修改无需变更 `?v=`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步更新 `CORE_GUIDE` 与 `aliyun-backend/ai-provider.js` Mock 回答，并通过 `scripts/test-writing-guide.js` 全部 4 项正则契约校验。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check && npm run check`：通过（45 JS 文件 + 1 内联脚本无语法错误）。
  - `npm test`：全部通过（`smoke-test`、`test-paragraph-comments`、`test-paragraph-previews`、`test-writer-lock-timeout`、`test-writing-guide`、`test-city-cache`、`test-trade`）。
  - 浏览器 UI 回归测试：`test-collaboration-room.js`、`test-relay-reference.js`、`test-continuation-ui.js` 在 `360px` 与 `1280px` 视口全部通过。
  - Android 正式构建：`npm run apk:build`（`clean assembleRelease lintRelease`）通过，生成签名包 `WanderingFiction-v1.1.24.apk`（`versionCode=26`，SHA-256 `bc0f74fcbc041dda8fd1e74b2d6331667837271c71e6720202ad2b79079dc717`）。
  - 视觉截图审查：已检查 `index.html`（1440px & 390px）、`paca.html` 游客态（1440px & 390px）、`wf.html` 执笔超时提示与只读历史回响、3 栏 `#communityModal`（1440px & 390px），无溢出或布局错位。
- **Git 状态**：基准提交 `37eea20`，主变更提交 `fa7486e` 已推送至 `origin/main`。
- **线上部署状态**：`deployed-aliyun`（已发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，备份目录 `/home/tianyang/wf-evolution.NOX7FM` 并已备份 SQLite 数据库）：
  - PM2 进程 `wanderingfiction-api` 已无中断 reload 在线，`projects.claimed_at` 列幂等迁移确认就绪。
  - `https://api.wanderingfiction.xyz/health`（`writerLockAutoRelease: true`，废弃特性已清理）与 `https://api.wanderingfiction.xyz/wf/api/health`（`writerLockTimeoutHours: 24`）返回正常。
  - 公网 HTTPS 静态文件（`index.html`、`wf.html`、`wf.css?v=12`、`wf.js?v=13`、`worldbook.html`、`paca.html`）及安卓包（`WanderingFiction-v1.1.24.apk`、`WanderingFiction-latest.apk`、`android-release.json`）均与本地 SHA-256 逐字节一致。
  - 线上实拍截图已确认 `https://wanderingfiction.xyz/` 与 `https://wanderingfiction.xyz/paca.html` 渲染正常。
  - **线上登录态验收说明**：本次环境未持有线上真实账号凭据，按规则未对线上登录态流程（抢笔、超时释放、社区切换等）做伪造会话或 401 替代验收，上述登录态链路已由本地完整 API 与真实 Chrome 浏览器自动化测试覆盖。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **Android 向后兼容红线**：在确认线上已无 `v1.1.23` 活跃客户端之前，严禁删除后端 `POST /api/city-intro`、`GET /wf/api/flow/summary`、`/wf/api/community/*` 与 `/wf/api/projects/:id/feedback` 路由。
- **执笔超时释放红线**：`releaseExpiredWriterLocks()` 释放过期锁时**绝不可删除 `writing_drafts` 续写草稿**，且必须以 `max(claimed_at || updated_at, draft.updated_at)` 判定活跃时间，避免正在持续编辑草稿的作者被误踢。
- **登录回跳安全白名单**：`wf.js` 中 `submitAuth()` 读取 `?next=` 时仅允许精确白名单（`paca.html`、`worldbook.html`），不可改为任意 URL 跳转，防止开放重定向漏洞。
- **静态页面与 AI 助手守恒约束**：`scripts/smoke-test.js` 强校验 `site-ui.css < 8KB` 且四个主 HTML 不含 `<details`；`scripts/test-writing-guide.js` 强校验 `CORE_GUIDE` 不出现已退役协作术语。
- **发布签名密钥约束**：`android-app/keystore.properties` 与 `android-app/signing/` 已被 `.gitignore` 忽略，绝对不可提交至 Git 或更换签名密钥（否则已安装用户无法覆盖升级）。
