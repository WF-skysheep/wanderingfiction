---
timestamp: "2026-12-23 17:26:08 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "dad4aed"
summary: "上线 P0 留存闭环：邮件合并回访与每周流浪信笺、递笔邀棒与交接便签、写作练笔自动联动人生清单、云端阅读进度同步与段落击节"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/email-digest.js"
  - "aliyun-backend/email-provider.js"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/server.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "life.html"
  - "life.js"
  - "package.json"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-retention-p0.js"
  - "scripts/test-writing-guide.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 上线 P0 留存闭环：邮件合并回访与每周流浪信笺、递笔邀棒与交接便签、写作练笔自动联动人生清单、云端阅读进度同步与段落击节

## 1. 变更背景与目标 (Why)

面向小圈子熟人/种子用户阶段（几人到几十人）提升日常留存与回访活跃度，保持「暗夜活字」的克制雅致气质与三套积分严格隔离的原则，一次性落地四项 P0 高杠杆能力：
1. **克制邮件回访与每周「流浪信笺」**：复用现有已验证邮箱与原生 SMTP 发信能力，合并投递互动提醒并支持每周日晚周笺汇总与免登一键退订。
2. **接力「递笔（轻邀棒）」与「交接便签」**：缓解小圈子接力断档与伏笔交接障碍，不强制锁笔，便签仅下一位执笔人在参考栏可见。
3. **跨模块创作自动打卡联动**：行为联动、积分隔离，发布小说正文或完成练笔批改时自动完成今日人生清单中绑定的联动任务。
4. **阅读进度云端同步与段落「击节」轻回应**：跨设备续读并在大厅/追更列表展示未读新段角标；段落支持零负担的轻回应并汇总防刷屏。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/db.js`：在 `ensureContinuationHandoffColumns` 幂等补充 `continuations.handoff_note` 与 `handoff_invited_user_id`；在 `ensureLifeTables` 幂等补充 `life_nodes.auto_trigger`；新增 `ensureRetentionP0Tables` 创建 `user_email_preferences`、`email_digest_queue`、`project_reading_progress`、`continuation_applause` 四张表及索引。
- `aliyun-backend/email-provider.js` & `aliyun-backend/email-digest.js`：新增通用 `sendEmail`、`buildEventDigestEmail`、`buildWeeklyLetterEmail`，实现用户邮件偏好管理、免登 token 退订、15 分钟合并窗口 + 2 小时冷却期的事件回访批处理 `flushPendingEventDigests`、周日晚周笺 `sendWeeklyLetters` 及后台定时器 `startDigestScheduler`；在 `aliyun-backend/server.js` 挂载启停，在 `aliyun-backend/wf-app.js` 的 `notifyUser` 中自动入队（支持 `emailDigest: false` 显式免打扰）。
- `aliyun-backend/routes/community.js`：`GET /wf/api/community/profile` 附带 `emailPreferences`；新增 `POST /wf/api/community/email-preferences` 与免登 `GET /wf/api/email/unsubscribe`；`listProjectSubscriptions` 联表返回 `readingProgress` 与 `unreadContinuationCount`。
- `aliyun-backend/routes/writing-admin.js`、`aliyun-backend/routes/worldbooks.js`、`aliyun-backend/routes/practice.js`、`aliyun-backend/routes/life.js`：
  - `POST /wf/api/projects/:id/continue` 支持 `handoffNote`（≤80 字）与 `inviteUserId`（非本人有效用户），向被邀笔友发送专属「笔友向你递笔」通知并去重广播。
  - `aliyun-backend/routes/life.js` 新增 `autoTrigger`（`'' | 'novel_publish' | 'practice_grade'`）校验、序列化、冲突版本快照及导出 `triggerLinkedLifeTasks(db, userId, triggerType)`，在开篇发布、续写发布、练笔送评成功后自动完成今日已排期/每日固定/顺延的联动任务并返回 `syncedLifeTasks`。
- `aliyun-backend/routes/projects-collaboration.js`：新增 `PUT /wf/api/projects/:id/reading-progress`、`DELETE /wf/api/projects/:id/reading-progress`、`POST /wf/api/continuations/:id/applause`、`GET /wf/api/projects/:id/relay-invitees`；`GET /wf/api/projects` 与 `GET /wf/api/projects/:id` 返回 `readingProgress`、`unreadContinuationCount`、`latestHandoff`、`applauseCount` 与 `applaudedByMe`。
- `wf.html`、`wf.js`、`wf.css`：个人资料新增 `#emailPreferencesCard` 邮件偏好开关；续写弹窗新增 `.relay-handoff-note`（仅执笔可见）与 `.relay-handoff-controls`（便签输入 + 递笔下拉，手机软键盘 `[data-short]` 时自动收起保障写作区高度）；大厅与追更卡新增 `.unread-seg-badge`（`+N 新段`）；段落操作区新增 `.js-applause-line`（击节切换）与 `.line-applause-count`；阅读器关闭或切后台时同步云端书签并与本机书签按时间戳合并；开篇/续写成功吐司展示同步完成的人生清单提示。
- `life.html`、`life.js`、`practice.html`、`practice.js`：任务编辑弹窗 `#nodeForm` 新增 `#nodeAutoTrigger` 下拉及任务芯片 `联动小说`/`联动练笔`；练笔提交成功吐司附带同步完成的人生清单提示。
- `aliyun-backend/site-knowledge.js`、`aliyun-backend/ai-provider.js`、`scripts/test-retention-p0.js`、`package.json` 及测试脚本：同步全站助手指南与离线回答，新增 `scripts/test-retention-p0.js` 纳入 `npm test`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - 新增表：`user_email_preferences`、`email_digest_queue`、`project_reading_progress`、`continuation_applause`；新增列：`continuations.handoff_note`、`continuations.handoff_invited_user_id`、`life_nodes.auto_trigger`。均为幂等迁移，向后兼容旧客户端（含 Android v1.1.31）。
  - 新增路由：`POST /wf/api/community/email-preferences`、`GET /wf/api/email/unsubscribe`、`PUT/DELETE /wf/api/projects/:id/reading-progress`、`POST /wf/api/continuations/:id/applause`、`GET /wf/api/projects/:id/relay-invitees`。
  - 经济隔离不变：`triggerLinkedLifeTasks` 只按该人生任务自身设定的人生成长积分记账，不触碰墨滴或写作勋章；段落击节只发 6 小时去重站内提示，不进邮件队列。
  - `localStorage` 阅读书签新增 `updatedAt` 字段，与云端 `project_reading_progress.updatedAt` 按较新时间合并。
- **前端静态资源缓存号 (`?v=`)**：已同步升级并更新 `scripts/smoke-test.js`、`scripts/test-relay-plaza.js`、`scripts/test-continuation-ui.js` 断言：
  - `wf.html`：`wf.css?v=65`、`wf.js?v=75`
  - `life.html`：`life.js?v=44`
  - `practice.html`：`practice.js?v=20`
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步更新 `CORE_GUIDE`（邮件回访与周笺、递笔与交接便签、云端阅读进度与击节、人生进度条创作联动）及 `aliyun-backend/ai-provider.js` 离线回答，并通过 `scripts/test-writing-guide.js`。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check` 通过。
  - `npm run check` 通过（76 JS files, 2 inline HTML scripts）。
  - `npm test` 全部 16 组后端测试通过（含新增 `scripts/test-retention-p0.js`）。
  - `npm run test:ui` 全部 6 组浏览器回归通过（`site UI`、`continuation UI`、`collaboration room`、`relay reference (360/568/1280)`、`life UI (360/1280)`、`practice UI (390/1440)`）。
  - 线上健康检查 `http://127.0.0.1:8788/health` 与 `https://api.wanderingfiction.xyz/health` 均返回 `ok: true`；公网 HTML 已核对包含 `wf.css?v=65`、`wf.js?v=75`、`#emailPreferencesCard`、`life.js?v=44`、`#nodeAutoTrigger`、`practice.js?v=20`；阿里云服务器 Node 环境隔离运行 `node scripts/test-retention-p0.js` 通过。
  - **线上真实登录账号浏览器验收状态**：未验收（检查 `https://wanderingfiction.xyz/wf.html` 时浏览器当前处于未登录状态，按规则未尝试注册/登录或用匿名 401/模拟会话代替）。
- **Git 状态**：代码已提交为 `16a4220`（基准 `dad4aed`）并推送至 GitHub `origin/main`。
- **线上部署状态**：`deployed-aliyun`（部署前已热备份 SQLite 数据库与旧文件至 `/home/tianyang/backups/wf-p0-16a4220-20261223-172511`，`quick_check` 通过；同步后已执行 `npm run aliyun:migrate` 与 `pm2 reload wanderingfiction-api --update-env`，进程 `online`）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 手机软键盘弹出时 `dialog.continuation-dialog[data-short]` 会隐藏 `.relay-handoff-controls`，避免挤压写作区高度，切勿移除该 CSS 规则否则 `scripts/test-relay-reference.js` 会失败。
- 云端阅读进度同步仅在关闭阅读器（`closeReader`）或切后台（`visibilitychange`）时发送，阅读滚动、切换字号、作者标记期间不发请求；且从未有书签的作品在顶部关闭时不应发多余 `DELETE` 请求。
- 交接便签 `latestHandoff.note` 仅在当前用户为执笔人（或刚提交完的上一棒作者）时返回，绝不可泄漏到沉浸阅读器（`#readerMask`）。
- 邮件调度器在 `server.js` 中默认随服务启动（可用 `WF_DISABLE_EMAIL_SCHEDULER=1` 关闭），且仅在 `mailProvider.configured` 为真且收件人已绑定有效邮箱并开启对应偏好时发信。
- 若后续同步至 Android 客户端，可按需接入上述 4 项新增接口（所有新字段均向后兼容现有 Android v1.1.31）。
