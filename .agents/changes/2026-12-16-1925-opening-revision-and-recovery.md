---
timestamp: "2026-12-16 19:25:43 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "aaacad7"
summary: "保护开篇断网稿与多设备编辑，按版本检查保存和发布，冲突可对照全文，空白方式切换不再清稿"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 保护开篇断网稿与多设备编辑，按版本检查保存和发布，冲突可对照全文，空白方式切换不再清稿

## 1. 变更背景与目标 (Why)

重现本机开篇在 503 后处于待同步状态时，另一设备编辑导致重新打开直接丢掉本机稿。此前比较两台设备时间且写入没有版本条件。仅查看空白 AI 编辑区还会同步空白内容，清掉已有手写稿。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/worldbooks.js` 内 `openingSnapshot` 和 `openingConflict` 用草稿标识、方式及实际文本生成版本。在写事务中比对版本，校验失败时不会插入作品、删除或替换内容。历史世界书归档仍只读。
- `wf.js` 的 `restoreOpeningDraft`、`scheduleOpeningDraft`、`syncOpeningDraft`、`showOpeningConflict`、`resolveOpeningConflict` 和 `#createProject` 处理冲突、连续输入、丢回执及发布。`wf.html` / `wf.css` 的 `#openingConflict` 通过纯文本展示两版，暂不选择可点稍后再写。
- `scripts/smoke-test.js`、`test-site-ui.js` 覆盖写入、清空、删除、过期发布和重开选择。两个小说浏览器测试更新缓存断言。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `GET/POST /wf/api/writing-drafts/opening` 增加 `version`，无稿时为 `none`。POST、DELETE 及 `POST /wf/api/projects` 接受可选 `ifVersion`，冲突返回 409 `OPENING_DRAFT_CHANGED` 和本账号当前 `draft,version`。老客户端不传参数时保留原行为。
- 本机 `wf_opening_draft_<uid>` 记录可选 `baseVersion`，继续兼容旧键。无 SQLite、Cookie、环境变更。`wf.html` 引用 `wf.js?v=29` 和 `wf.css?v=28`。更新 `site-knowledge.js` 中 `CORE_GUIDE` 与 `ai-provider.js`。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 隔离数据库和 Chrome 实测断线后异端编辑、暂不选择、两种版本选择、已发布或清空、保存中连续输入、写回执丢失、读取失败后重试、只切空白 AI 模式。两端分叉不自动覆盖。320–1280px 无横向溢出，320 与 1280 双主题 axe 通过。
- `deployed-aliyun`，代码 `ee31418` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.hbXPjmfk`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 真实登录双标签页验收，同一初稿的两种改写触发暂停。关闭并刷新仍有两版，选择本机稿后成功同步并仅发布所选的 12 字。专属评论发布及删除回读通过，删除临时作品后查无结果，累计恢复 2,751 字，再打开开篇题与正文均为空。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 先读取本账号版本再自动同步。冲突期间暂停同步与创建，不依赖两端时钟确定作者意图。Web 端仅共享当前编辑模式，保留另一模式的本地输入。旧客户端不传版本时仍按原接口写入，不能把它当作带版本的网页端。
