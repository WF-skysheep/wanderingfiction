---
timestamp: "2026-12-16 20:26:30 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "4ae414d"
summary: "广场、团队、通知与助手使用原生弹窗并修复横屏，资料和消息失败可重试，通知按页查看与筛选未读"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "index.html"
  - "life.html"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-paragraph-comments.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "site-assistant.css"
  - "site-assistant.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 广场、团队、通知与助手使用原生弹窗并修复横屏，资料和消息失败可重试，通知按页查看与筛选未读

## 1. 变更背景与目标 (Why)

广场打开后 Tab 会进入底页，横屏最后一行被切，助手和通知底页滚动 457 / 463 px。失败的资料请求暴露可提交的空表单，旧团队可残留。原通知仅取最近 200 条，较早未读无法打开。

## 2. 核心改动定位 (Where & What)

- `wf.html`、`wf.css`、`wf.js` 的 `showOverlay/closeOverlay`、`setCommunityTab`、`loadCollaboration`、`openMessageCenter` 使用原生 dialog、可滚动内层、键盘标签、限当前请求渲染和原地重试。`saveCommunityProfile` 保留提交之后的新输入，未保存表单在本页可重开。
- `site-assistant.js` 的 `setOpen` 与 `site-assistant.css` 限制弹窗焦点、滚动和误清空。`#messagePages` 按页查看，可只看未读。`wf-app.js` 的 `getUserMessages`（同秒用 rowid 倒序）和 `routes/writing-admin.js` 的 `parsePagination`、GET messages 支持翻页。

## 3. 契约与联动影响 (Contracts & Side Effects)

- GET `/wf/api/messages` 可选 `limit` 1–200 默认 200、`offset` 非负、`unread=1`，保留 `messages`、增 `total`（当前筛选）与 `unreadCount`（整个账号）。网页每页 20 条。已读 POST 仍作用全部未读。无迁移，不新增存储。`site-knowledge.js` 与 `ai-provider.js` 同步网页提示。
- `wf.js?v=34`、`wf.css?v=31`，首页、写作、清单、世界书更新 `site-assistant.js?v=dialog1`、`site-assistant.css?v=20261216-dialog1`。更新 `test-continuation-ui`、`test-relay-plaza` 缓存号，`test-site-ui` 和 `test-paragraph-comments` 覆盖失败、权限内分页与同秒排序。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 独立 Chrome 320/360/667/1280 宽和 axe 通过。广场、团队、通知、评论、助手底页滚动 0，Esc 还焦；667×375 内层底边 366，外框 367。资料/通知/团队 503、迟到响应、切换及保存中输入、跨账号助手、禁存储均复验。208 条通知最早一条未读，旧默认 JSON 59348 字符，网页首屏 5982，连点已读仅一次 POST。并发启动遇两次 Chrome 自身动态库加载失败，单独重跑通过。
- `deployed-aliyun`，代码 `d43f1a1` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.9jnOIvjW`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 线上真实登录实测消息共两页，第二页与返回第一页显示正常，原 0 未读，未改动通知或资料。Chrome 667×375 方向键切三标签、资料加载、Esc 与助手返回聚焦通过。专属临时作品 9 字，回读并核对 1 位成员、团队弹窗、评论发布删除及重开空列表。删除本次作品刷新搜索未匹配，字数恢复 2751，清单 2/7。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 仅显示成功读取的表单，迟到的请求不得切换当前面板。保留旧客户端默认页长、只读归档入口和团队契约。资料未提交输入仅在当前页面生命周期内保留。勿在线操作原账号的未读或资料。
