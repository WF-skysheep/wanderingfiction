---
timestamp: "2026-12-06 02:13:03 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "8701de5"
summary: "彻底删除历史作品回响数据、归档展示与写入接口，清理相关样式与查询，保留空读接口兼容旧版安卓"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 彻底删除历史作品回响数据、归档展示与写入接口，清理相关样式与查询，保留空读接口兼容旧版安卓

## 1. 变更背景与目标 (Why)

用户明确要求“历史作品回响直接全部删除，也别归档了”。此前“作品回响 (`project_feedback`)”入口已收口为段落评论，仅保留历史只读归档展示与删除能力。本次改动彻底清理后端回响数据与业务逻辑、前端归档区块与样式、Android 源码入口，并通过 `runMigrations(db)` 幂等清空线上历史回响记录、点赞关联及回响类站内通知；同时保留空的只读接口响应与 `feedbackCount: 0` 字段，保证用户设备上已安装的 Android `v1.1.23` / `v1.1.24` 客户端不崩溃且自动隐藏“历史回响”按钮。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/db.js`：在 `runMigrations(db)` 末尾增加幂等清理 SQL，依次清空 `project_feedback_supports`、`project_feedback` 以及 `messages WHERE kind = 'feedback'`；保留旧表结构与迁移列以避免既有数据库文件启动异常。
- `aliyun-backend/routes/community.js`：清理所有已废弃的回响常量与上下文依赖；`GET /wf/api/projects/:id/feedback` 保留登录与项目存在校验并固定返回 `200 { feedback: [], total: 0 }`；`POST /feedback`、`POST /feedback/:feedbackId/response`、`DELETE /feedback/:feedbackId`、`POST/DELETE /feedback/:feedbackId/helpful` 统一返回 `410`（提示已下线移除，改用段落评论）。
- `aliyun-backend/routes/projects-collaboration.js`：移除项目列表/详情 SQL 中的 3 处 `project_feedback` 子查询，`mapProjectPayload` 固定返回 `feedbackCount: 0`。
- `aliyun-backend/wf-app.js`：移除 `getProjectFeedback`、`getProjectFeedbackContext` 函数及 `routeContext` 注入；移除 `getCreatorProfile`、`listCreators` 中的回响统计子查询（响应中保留 `stats.feedback: 0` 与 `stats.helpfulFeedback: 0` 维持结构兼容）；移除 `getCreatorActivities` 中 `type = 'feedback'` 的 `UNION ALL` 分支。
- `aliyun-backend/routes/auth-assistant.js`：`GET /wf/api/health` 响应移除 `projectFeedback: true` 能力标记。
- `aliyun-backend/site-knowledge.js` & `aliyun-backend/ai-provider.js`：更新 `CORE_GUIDE` 与 mock 助手问答，由“历史作品回响只读归档”改为“作品回响功能已全面下线移除，请直接在对应段落下方使用评论和回复功能”。
- `wf.html`：同步升级静态资源缓存号 `wf.css?v=14`、`wf.js?v=15`。
- `wf.css`：移除全部 `.project-feedback*` 样式规则。
- `wf.js`：移除 `renderProjectFeedbackItems()`、`loadProjectFeedback()`、`renderProjectDetail()` 中的 `<section class="project-feedback">` 归档渲染及 `message.kind === 'feedback'` 跳转分支。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java`：移除详情页“历史回响 N”按钮渲染逻辑，为后续 Stage 2 (`v1.1.25`) 发版保持源码干净。
- `scripts/smoke-test.js`：增加 `runMigrations` 清空历史 `project_feedback` 行与 `kind='feedback'` 站内信的迁移测试；断言 `/wf/api/health` 不再包含 `projectFeedback`；断言 `GET /feedback` 返回空列表、所有写/删/回应/有帮助接口返回 `410`、项目 `feedbackCount === 0` 且创作者动态不含 `feedback`。
- `scripts/test-collaboration-room.js`：断言 `renderProjectFeedbackItems` 已完全移除，且 `renderProjectDetail` 即使收到 `feedbackCount: 5` 也不渲染 `project-feedback` 或 `历史回响`。
- `scripts/test-continuation-ui.js`：同步更新静态资源缓存号断言至 `wf.css?v=14`、`wf.js?v=15`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - `GET /wf/api/projects/:id/feedback`：需登录，项目不存在仍返 `404`，存在则恒返 `200 { feedback: [], total: 0 }`（兼容旧版 Android APK 与历史测试）。
  - `POST /wf/api/projects/:id/feedback`、`POST .../response`、`DELETE .../:feedbackId`、`POST/DELETE .../helpful`：需登录，登录后恒返 `410 Gone`。
  - `GET /wf/api/health`：移除 `projectFeedback` 字段。
  - SQLite 迁移（`runMigrations`）：启动时自动执行 `DELETE FROM project_feedback_supports; DELETE FROM project_feedback; DELETE FROM messages WHERE kind = 'feedback';`（部署前务必先对线上 `aliyun-backend/data/wf.db` 做热备份）。
- **前端静态资源缓存号 (`?v=`)**：已将 `wf.html` 中的引用更新为 `./wf.css?v=14` 与 `./wf.js?v=15`，并同步更新 `scripts/test-continuation-ui.js`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步更新 `CORE_GUIDE` 及 `aliyun-backend/ai-provider.js` 离线回答。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check`：通过
  - `npm run check`：通过（46 JS files, 1 inline HTML scripts）
  - `npm test`：全部 8 项自动化测试通过（含 `smoke-test.js`、`test-paragraph-comments.js`、`test-paragraph-previews.js`、`test-writer-lock-timeout.js`、`test-worldbook-canon.js`、`test-writing-guide.js`、`test-city-cache.js`、`test-trade.js`）
  - Chrome 无头 UI 测试：`test-collaboration-room.js`、`test-relay-reference.js`、`test-continuation-ui.js`（360px & 1280px）全部通过
- **Git 状态**：基准提交 `8701de5`，代码提交 `4c8f256` 已先推送至 `origin/main` 后再执行阿里云部署。
- **线上部署状态**：`deployed-aliyun`（已发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，并完成 `pm2 reload wanderingfiction-api`）：
  - **部署前热备份**：`/home/tianyang/wf-remove-feedback.72CgTr/`（含原代码文件与 SQLite 热备 `wf.db.backup`，清空前记录：`project_feedback=2`、`project_feedback_supports=2`、`messages(kind='feedback')=8`）。
  - **线上清空与接口校验**：重载后线上 SQLite 验证为 `project_feedback=0`、`project_feedback_supports=0`、`messages(kind='feedback')=0`；`https://api.wanderingfiction.xyz/wf/api/health` 返回 `200` 且不再包含 `projectFeedback`；`wf.html`、`wf.css?v=14`、`wf.js?v=15` 线上响应与本地 SHA-256 逐字节一致。
  - **线上登录态验收说明**：本轮未提供线上真实登录账号凭据，故未执行线上真实登录态操作回读（未以匿名 401 或模拟会话替代）；所有登录态接口契约与前端渲染均已在本地完整冒烟测试与 Chrome 浏览器测试中覆盖通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **旧版 Android APK 兼容约束**：用户已安装的 Android `v1.1.23` / `v1.1.24` 仍可能解析 `project.feedbackCount` 或在极端情况下调用 `GET /wf/api/projects/:id/feedback`；在全量强制升级到新版 APK 之前，请保持 `GET .../feedback` 返回 `200 { feedback: [], total: 0 }` 以及项目返回 `feedbackCount: 0`、创作者统计返回 `stats.feedback: 0, stats.helpfulFeedback: 0`。
- **保留旧表定义**：`001_init.sql` 与 `db.js` 保留 `project_feedback` / `project_feedback_supports` 建表和旧列迁移逻辑，仅清空表内数据，切勿直接删除迁移列检测以免破坏老数据库迁移测试或触发外键异常。
- **Android APK**：本次仅同步清理了 `NovelScreen.java` 源码，未单独打包发布新 APK（现有 `v1.1.24` 在 `feedbackCount === 0` 时已自动隐藏按钮）；该清理将随下一阶段（Stage 2 `v1.1.25` 世界书强关联）一并构建发版。
