---
timestamp: "2026-12-17 21:53:17 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "98474d6"
summary: "一屏短篇退出保留阅读进度，标记已读至最新，收到新续写时从新增内容定位"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "wf.html"
  - "wf.js"
---

# 一屏短篇退出保留阅读进度，标记已读至最新，收到新续写时从新增内容定位

## 1. 变更背景与目标 (Why)

打开一屏内可以读完的开篇，进度显示 100%，退出却无法继续阅读，后续更新也没有提示。`scrollTop` 为零同时代表刚进入长篇和整部短篇都在视口内。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `readerPosition` 识别有正文且无需滚动的阅读器，记录最新段落。`jumpInReader/saveReaderPosition` 保留主动从头读的清除语义。`renderRecentRead` 区分连载已追平和已完结。
- `scripts/test-continuation-ui.js` 增加整屏短篇及续写测试，`scripts/test-relay-plaza.js` 版本同步，`aliyun-backend/site-knowledge.js` 更新帮助。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 引用 `wf.js?v=44`。沿用账号和作品分区的 `wf_reader_position`、`wf_reader_last` 与 `endId`，没有新增正文副本、接口、权限或表结构变更。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组独立 Chrome 测试通过。
- 1280×900，滚动区域及内容高度均为 841。优化前退出后入口消失，更新后重新进大厅打开另一部。优化后保留进度，追加 50 行再以 360×740 进入大厅，可见「有新续写」，续读定位第 2 段。另测两段短篇、主动从头读、旋转、手动移除、登录账号隔离，阅读过程无额外 API 调用。
- `committed-local`。先推送 GitHub，再部署阿里云并验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 仅在确有正文且阅读区可见才把无需滚动视为读完。长篇未滚动时保留原有规则。不要自动切换他人最近阅读或让新提醒覆盖显式作品直链。
