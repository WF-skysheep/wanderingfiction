---
timestamp: "2026-12-16 21:27:14 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "cb12cf3"
summary: "合作通知定位对应团队请求，入口按未读分页，保留翻页和重试位置，横屏可操作"
files_changed:
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "index.html"
  - "life.html"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "site-notices.js"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 合作通知定位对应团队请求，入口按未读分页，保留翻页和重试位置，横屏可操作

## 1. 变更背景与目标 (Why)

从另一部作品打开「处理协作」曾落到追更动态，无法直接回应申请。入口在最新 200 条内筛未读，旧消息会遗漏，横屏下操作还会落到对话框下面。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `openNotificationTarget` 仅把带作品的协作 community 通知交给 `openCollaboration`，`loadCollaboration` / `renderCollaboration` 获取定位项，`wf.css` 的 `.collaboration-request.requested` 高亮并聚焦。已失效目标有提示。关闭、重试和跨项目回包都核对当前目标。
- `aliyun-backend/routes/projects-collaboration.js` 的 `GET /wf/api/projects/:id/collaboration` 和 `aliyun-backend/wf-app.js` 的 `getProjectCollaborationRequests` 允许在原有可见范围内将一条申请置前。
- `site-notices.js` 的 `showUnread` 先筛后分页，支持续页、失败重试、按 id 去重和关闭时终止回填，`check` 保留未读数相同的首页查看进度。`site-writing.css` 的 `.entry-notices-progress` 及网格让正文单独滚动。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 中 `wf.js?v=38`、`wf.css?v=34`。`index.html`、`wf.html`、`life.html`、`worldbook.html` 同步 `site-notices.js?v=entry8`、`site-writing.css?v=20261216-inbox1`，对应更新三个脚本中的版本检查。`aliyun-backend/site-knowledge.js` 同步网页流程。
- 团队查询可选 `requestId`（字符串限 128 字符，参数绑定，仅调整项目内排序，仍上限 100）。沿用 `messages?unread=1&limit=20&offset=…` 和显式 `messages/mark-all-read`。无数据表、登录、本地键或原生端改动。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- `scripts/test-relay-plaza.js` 用 101 项核对发起人、申请人、旁观者及不同作品的可见范围，`scripts/test-site-ui.js` 在 225 条中找回最早 21 条未读并从通知打开目标。额外双账号隔离 Chrome 从清单登录、追更、申请、跨书点通知、同意、续写、评论、回复、取消追更均通过。独立 208 条通知验证旧版漏掉的单条、分页失败 503 后重试、切换 320 和 667×375、首页刷新保留 40 条及滚动位置、208 条无重无漏，只有明确操作才清零。
- `deployed-aliyun`，代码 `2e947aa` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.qQNC1PdW`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 正式站 Chrome 真实登录，消息中心共两页，前后两页计数一致，0 未读且未改动历史消息。本轮独立临时作品打开创作团队，标题、单成员、未招募、0 项合作请求正确，临时段落评论发布后回读，删除后确认为空，再仅删除本轮作品，刷新后精确检索为零。真实账号未制造他人申请或批量标记，双账号处理入队和大量未读仅在隔离环境验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留社区原有查看权限、退役功能边界及非团队通知的目的地。不要让请求定位越过用户、作品条件。未读弹层的「全部」包含未翻到的消息，勿在真实账号上批量操作历史记录。
