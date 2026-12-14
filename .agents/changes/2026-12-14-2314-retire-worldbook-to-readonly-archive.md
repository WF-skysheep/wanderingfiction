---
timestamp: "2026-12-14 23:14:09 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "5206b27"
summary: "阶段一下线流浪世界书：全站收拢为流浪小说与人生进度条双入口，小说内仅对历史关联作品保留只读折叠备注，独立页瘦身为本人只读归档与TXT/JSON导出，后端写接口统一退役410"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/server.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "index.html"
  - "life.html"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-server-hardening.js"
  - "scripts/test-worldbook-canon.js"
  - "scripts/test-writing-guide.js"
  - "trade/index.html"
  - "trade/reports.html"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.css"
  - "worldbook.html"
  - "worldbook.js"
---

# 阶段一下线流浪世界书：全站收拢为流浪小说与人生进度条双入口，小说内仅对历史关联作品保留只读折叠备注，独立页瘦身为本人只读归档与TXT/JSON导出，后端写接口统一退役410

## 1. 变更背景与目标 (Why)

经 `/grill-me` 需求对齐确认，传统设定集形态的「流浪世界书」不适合「流浪小说」轻快即兴的多人纯正文接力定位；同时线上已存在部分存量世界书与历史关联小说，需体面收口、零数据丢失。本轮落地阶段一（Web + 后端 + 旧版安卓只读兼容；阶段二后续同步清理 Android 端）：

1. **流浪小说回归纯正文接力**：移除开篇挂载/新建世界书、小说详情世界观铭牌与四视图抽屉、正文关键词点查与沉浸阅读词条标注、续写区世界书标签、正典锁及词条提案；今后所有新小说不再提供背景备注功能。
2. **仅历史关联小说保留只读备注**：通过幂等迁移将已关联世界书整理为清晰纯文本快照并写入 `projects.legacy_worldbook_note`，在对应作品详情顶部以默认收起的低调 `<details class="legacy-wb-note">` 只读展示。
3. **独立页降级为本人只读归档**：从主页、全站顶部导航、页脚撤除世界书公开入口；`worldbook.html` 保留直达访问（加 `noindex, nofollow`）并瘦身为仅原创建者本人可见的只读归档页，支持全文浏览、书内检索、复制纯文本与导出 TXT/JSON；在流浪小说「创作者社区 → 我的主页」仅对名下有存量世界书的用户条件展示一行归档入口。
4. **全站双入口收拢与写接口彻底退役**：后端所有世界书写入、删除、挂载、提案、审阅与 AI 设定接口统一返回 `410`，保留原有 SQLite 数据表与旧版 Android `v1.1.25`/`v1.1.26` 只读兼容。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-shared.js`：新增 `WORLDBOOK_RETIRED_MESSAGE` 与 `formatWorldbookPlainText()`（统一将世界书总览、五类条目与关系格式化为可读纯文本）；通知标签将历史 `worldbook` / `worldbook_proposal` 调整为「历史世界书 / 打开项目」。
- `aliyun-backend/db.js`：`ensureWorldbookTables(db)` 幂等为 `projects` 表新增 `legacy_worldbook_title` 与 `legacy_worldbook_note` 列，并新增 `backfillLegacyWorldbookNotes(db)` 将历史上已关联小说的世界书快照固化至 `projects`。原 `worldbooks*` 数据表完整保留只读。
- `aliyun-backend/wf-app.js`：新增 `getProjectLegacyWorldbookNote()` 与 `snapshotProjectLegacyWorldbookNotesByOwner()`；`getCreatorProfile()` 仅在查看本人主页时透出 `archivedWorldbookCount`；`getProjectCollaboration()` 返回 `worldbooks: []`；`getFlowSummary()` 的 `next` 不再引导至 `worldbook`。
- `aliyun-backend/routes/worldbooks.js`：`POST /wf/api/projects` 传入 `worldbookId` 或 `createWorldbook` 时返回 `410`；`GET /wf/api/worldbooks`、`GET /wf/api/worldbooks/:id`、`GET /wf/api/public/worldbooks/:id`、`GET /wf/api/worldbooks/:id/export`（新增 `?format=txt` 与原有 JSON 导出）、`GET /revisions`、`GET /proposals` 收敛为严格本人只读（非本人 `403`）；`GET /wf/api/public/worldbooks` 与 `GET /wf/api/worldbooks/projects` 返回空只读响应兼容旧版安卓；全部 14 个写/删/提案/AI 路由统一退役返回 `410`。
- `aliyun-backend/routes/projects-collaboration.js`：`GET /wf/api/projects/:id` 透出 `legacyWorldbookTitle` / `legacyWorldbookNote` 并将 `worldbook` 置为 `null`；`POST /wf/api/projects/:id/worldbook` 返回 `410`。
- `aliyun-backend/routes/writing-admin.js`：`DELETE /wf/api/admin/users/:id` 移除已退役的正典锁 `409` 阻断，改为删用户前先调用 `snapshotProjectLegacyWorldbookNotesByOwner()` 保障历史关联小说备注不丢失。
- `aliyun-backend/routes/auth-assistant.js` & `aliyun-backend/server.js`：`/health` 与 `/wf/api/health` 更新为 `worldbooks: false`、`worldbookArchiveOnly: true`、`worldbookCanonLock: false`。
- `aliyun-backend/site-knowledge.js` & `aliyun-backend/ai-provider.js`：更新 `CORE_GUIDE`、`ANDROID_GUIDE` 与 Mock 助手回答为「流浪小说 + 人生进度条」双入口与世界书下线归档说明；`SITE_PAGES` 移出 `worldbook.html`（主站扫描 3 页）。
- `wf.html`、`wf.css`（`?v=20`）、`wf.js`（`?v=21`）：删除 `#worldbookDrawerModal`、`#wbTermPopover`、`#composerWorldbookSection`、`#readerTermsToggle` 与正文词条高亮/续写世界书标签/大厅世界书标牌等全部重逻辑；新增 `renderLegacyWorldbookNote()` 在历史关联小说顶部渲染默认收起的 `details.legacy-wb-note`；在 `#communityProfilePanel` 底部新增 `#communityProfileArchive` 仅当本人 `archivedWorldbookCount > 0` 时展示归档入口；旧 `action === 'worldbook'` 通知改直接跳回关联作品详情。
- `worldbook.html`、`worldbook.css`（`?v=12`）、`worldbook.js`（`?v=11`）：重构为带 `noindex, nofollow` 的极简本人只读归档页（仅本人历史书架、书内搜索/分类筛选、历史关联作品直达、一键复制全文、导出 TXT 与 JSON），移除全部写入/编辑/公开书架/AI 助手控件；响应式断点统一收敛为 `940px`。
- `index.html`、`life.html`、`trade/index.html`、`trade/reports.html`、`README.md`：全站顶部导航、主页双按钮横幅（含手机端单列对称）、页脚与元信息统一收拢为「流浪小说 + 人生进度条」。
- `scripts/smoke-test.js`、`scripts/test-worldbook-canon.js`、`scripts/test-server-hardening.js`、`scripts/test-collaboration-room.js`、`scripts/test-continuation-ui.js`、`scripts/test-writing-guide.js`：全面切换为退役 `410`、本人只读 `403` 隔离、TXT/JSON 导出、历史备注固化、导航防回归与新版浏览器 UI 断言。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - `projects` 表幂等新增 `legacy_worldbook_title` 与 `legacy_worldbook_note` 列；启动迁移自动将存量 `projects.worldbook_id` 关联世界书格式化为纯文本快照写回，原有 `worldbooks*` 表零删改。
  - `GET /wf/api/projects/:id` 新增 `legacyWorldbookTitle`、`legacyWorldbookNote`，`worldbook` 恒为 `null`；`GET /wf/api/community/profile` 仅对本人透出 `archivedWorldbookCount`；`GET /wf/api/worldbooks/:id/export` 支持 `?format=txt` 与默认 JSON；非本人访问 `/wf/api/worldbooks/:id*` 返回 `403`；所有世界书写/删/挂载/提案/AI 路由统一返回 `410`。
- **前端静态资源缓存号 (`?v=`)**：已更新 `wf.html` 中 `wf.css?v=20`、`wf.js?v=21`（同步更新 `scripts/test-continuation-ui.js` 断言），以及 `worldbook.html` 中 `worldbook.css?v=12`、`worldbook.js?v=11`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步更新 `CORE_GUIDE`、`ANDROID_GUIDE` 与 `SITE_PAGES`（移除 `worldbook.html` 自动扫描），并通过 `scripts/test-writing-guide.js` 与 `scripts/smoke-test.js` 校验。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check && npm run check`：通过（53 JS 文件 + 2 内联 HTML 脚本无语法错误）。
  - `npm test`：全部 11 项后端与契约测试通过（`smoke-test` / `paragraph-comments` / `paragraph-previews` / `writer-lock-timeout` / `life-progress` / `worldbook-canon` / `writing-awards` / `writing-guide` / `city-cache` / `trade` / `server-hardening`）。
  - 浏览器 UI 回归测试：`test-collaboration-room.js`、`test-relay-reference.js`、`test-continuation-ui.js`、`test-life-ui.js` 在 `360px` 与 `1280px` 视口全部通过；独立归档页浏览器行为检查与 `1280px` 视觉截图复核通过。
- **Git 状态**：基准提交 `5206b27`，主变更提交 `a32b656` 已推送至 `origin/main`（工作区原有未跟踪/预置文件 `LifeProgressScreen.java`、`2026-12-10-1645-life-progress-flow-consistency.md`、`.workbuddy/`、`a-share-daily-review-20261208.html` 未纳入提交）。
- **线上部署状态**：`deployed-aliyun`（已发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，上线前自动热备 `/var/www/wanderingfiction/backups/auto/wf-20261214-231541.db`）：
  - `node aliyun-backend/migrate.js` 与 `pm2 reload wanderingfiction-api` 执行成功；线上 SQLite 核对 `wbCount: 2`、`linkedCount: 2`、`snapCount: 2`（2 本存量世界书完整保留，2 部历史关联小说的 `legacy_worldbook_note` 快照全部生成就绪）。
  - 公网核对：`https://api.wanderingfiction.xyz/health` 返回 `worldbooks: false`、`worldbookArchiveOnly: true`、`worldbookCanonLock: false`；`/wf/api/assistant/status` 返回 `pageCount: 3`（`index.html` / `life.html` / `wf.html`）；匿名访问 `/wf/api/worldbooks` 与 `/wf/api/public/worldbooks` 返回 `401`。
  - 公网静态资源 `index.html`、`wf.html`、`wf.css?v=20`、`wf.js?v=21`、`life.html`、`worldbook.html`、`worldbook.css?v=12`、`worldbook.js?v=11`、`trade/index.html`、`trade/reports.html` 全部通过 HTTPS SHA-256 逐字节一致校验。
  - **线上登录态验收说明**：本次环境未持有线上真实账号凭据，按项目规则未对线上登录态链路（查看老小说折叠备注、个人主页条件归档入口、本人只读归档页 TXT/JSON 导出及写接口 410 提示）进行伪造会话或 401 替代验收；完整登录态链路已通过本地全量 API 测试（`test-worldbook-canon.js`、`smoke-test.js`、`test-server-hardening.js`）与真实 Chrome 浏览器回归测试覆盖。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **不要重新引入公开世界书入口或写入路由**：`scripts/smoke-test.js` 已增加防回归断言，禁止 `index.html`、`wf.html`、`life.html`、`trade/*.html` 及 `worldbook.html` 顶部导航出现 `worldbook.html` 链接或「流浪世界书」公开入口文案；所有世界书写接口必须保持 `410`。
- **保留历史数据表与快照保障**：严禁 `DROP TABLE worldbooks*`；历史关联小说的 `legacy_worldbook_note` 对所有登录读者只读展示，而 `worldbook.html` 历史归档与导出严格限制为仅原创建者本人可见（非本人 `403`）。
- **阶段二待办（Android 端）**：待用户确认阶段一线上 Web 体验后，同步清理 `android-app/`（`FeaturesScreen.java`、`MainActivity.java`、`NovelScreen.java`、`WorldbookScreen.java`、`WorldbookCanonScreen.java`）中的世界书入口与联动，升级版本号并构建发布新版 APK。
