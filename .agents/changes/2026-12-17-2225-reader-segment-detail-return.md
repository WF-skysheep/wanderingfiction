---
timestamp: "2026-12-17 22:25:38 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "76af348"
summary: "阅读进度可直达本段详情，从操作区返回原句和高亮，正文保留纯阅读"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 阅读进度可直达本段详情，从操作区返回原句和高亮，正文保留纯阅读

## 1. 变更背景与目标 (Why)

长篇目录命中第 173 段后，普通关闭仍回到 1–10 段，读者需重新翻找才能评论。短段在同一屏底部也会让选中的段号和显示进度不一致。保留普通关闭行为，增加读者明确选择的单段往返。

## 2. 核心改动定位 (Where & What)

- `wf.html`、`wf.css` 阅读顶栏 `#readerDetail` 包裹 `#readerLocation`，空间不足自动换行，管理员工具不会挤掉关闭。`wf.js` 的 `jumpInReader`、`updateReaderProgress` 在目录明确选择后保留段号，滚离后恢复自动判定。
- `#readerDetail` 按作品和段落 ID 校验，退出后复用 `renderLineGroup`，聚焦目标 `.js-comment-line` 并插入一个 `.reader-return`，可还原点击前的位置或搜索命中。`scripts/test-continuation-ui.js` 覆盖跳组、短段、关闭及零额外请求，`test-relay-plaza.js` 缓存断言联动。网页站内助手知识与兜底同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.js?v=46`、`wf.css?v=39`。未新增 API、存储键或数据迁移。普通关闭保持原滚动和分组行为。阅读正文内只有文字与可选作者，跳详情不请求段评、不自动领笔。评论交互仍在详情与原弹窗。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组独立 Chrome 测试通过。
- 隔离 Chrome 320×568，240 段搜索命中 173，原 1–10 → 操作区 171–180 精确聚焦 173，点击写评论才请求相应 ID。保留未发草稿，返回搜索命中 y=211，滚到末尾跳 240。短篇同屏指定 2/3 正确。普通和管理账号各 14 组视口，原 721–768 管理工具挤掉关闭的问题消失。复测 500 命中搜索及输入法。
- `committed-local`。先推送 GitHub，再部署阿里云并验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要把评论或折叠控件放进 `readerBody`，不要在滚动、换字号、定位或返回时自动发起评论请求。返回阅读为当前段落操作区临时入口，切换分组或刷新后按原阅读进度恢复。
