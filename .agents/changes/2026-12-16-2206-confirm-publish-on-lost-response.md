---
timestamp: "2026-12-16 22:06:47 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "85b5339"
summary: "开篇创建回执丢失后找回原作，原样重试不重复发布，保留另一端新稿"
files_changed:
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.html"
  - "wf.js"
---

# 开篇创建回执丢失后找回原作，原样重试不重复发布，保留另一端新稿

## 1. 变更背景与目标 (Why)

模拟手机在创建成功后丢失回执。快速提交后立即重试会实际创建两部相同作品，已同步过的稿件则可能出现账号草稿已清除的冲突。需要在同一次提交内找回原作，同时允许用户另写同名作品。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `publishOpening`、`fetchOpeningDraft`、`restoreOpeningDraft` 与 `showCreatedOpening` 保留待确认的开篇，提交设 20 秒上限，遇到通信故障先只读核对。重开时复用原稿记录，确认后只清理同一笔本机稿。
- `aliyun-backend/routes/worldbooks.js` 在创建事务里先按账号和本次请求查找已经创建的项目，再做草稿版本检查。原样重试直接返回作品，不重发奖励或清除后续草稿。更新助手 `site-knowledge.js` 和 API、浏览器回归。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `POST /wf/api/projects` 新增可选 `requestId`，32 位小写十六进制，带编号的 AI 稿件要有已生成标题与正文。用户 ID 与编号派生 UUIDv5，重试时对照标题和开篇，异文 409。无编号继续兼容旧页面及 Android。`GET /wf/api/writing-drafts/opening?requestId=…` 只向本人返回 `publishedProjectId` 或 null，禁用缓存。没有表结构变更。
- `wf.html` 引用 `wf.js?v=40` 并联动缓存断言。本机原 `wf_opening_draft_<userId>` 临时增补 `publishId`，未确认稿暂停自动上传，变更内容再按普通稿保存。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 隔离 Chrome 与 SQLite 注入落库后 503、网络断开、核对也离线、刷新重试和提交前失败。快速发布丢回执由 2 本变 1 本，已同步的作品正确回到正文。实测同名新作、不同账号同编号、双窗口晚到响应保稿、AI 预生成、重放不删下一份云稿、重复请求并发与正文不一致拦截。原开篇冲突、恢复和接力测试均通过。
- `deployed-aliyun`，代码 `02b7344` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.xOCNDFBq`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 正式登录验收待补。第 17 轮完成专用作品删除回读后，Chrome 与桌面交互多次连接超时。未尝试读取登录凭据或复用会话数据，第 18 轮未产生线上测试内容。独立浏览器与 SQLite 中的故障注入结果仅属本地测试。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 仅以请求编号关联同一笔操作，不能按标题或内容全局去重。确认依据是仍存在的项目，用户主动删除后的作品不另保留副本。未收到创建确认时不要按普通草稿覆盖云端。
