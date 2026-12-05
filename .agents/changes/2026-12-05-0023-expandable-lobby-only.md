---
timestamp: "2026-12-05 00:23:31 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "项目大厅改用展开全部项目，其他滚动框保留渐隐"
files_changed:
  - "wf.html"
  - "wf.css"
  - "wf.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
---

## 1. 变更背景与目标 (Why)
项目大厅使用底部渐隐仍不明显，改为显式展开；其他框的渐隐维持不变。

## 2. 核心改动定位 (Where & What)
`renderProjectBriefList` 默认三项，`toggleLobby` 和 `loadRemainingProjects` 控制原地展开/收起、按页自动加载与去重。`#projectBriefList` 移除限高和内滚动，按钮使用 aria-expanded。

## 3. 契约与联动影响 (Contracts & Side Effects)
作品摘要 API、数据库与账号数据不变；大厅 CSS v10、JS v11。保留所有共享 scroll-hint 引用和其它列表行为；助手知识无需更改。

## 4. 验证与发布状态 (Verification & Deploy)
已发布阿里云，五个文件远程 SHA-256 一致。npm test/check、git diff --check、360/1280px 的协作和段评 Chrome 测试通过，含跨页一次展开 52 项。线上真实账号实际点击：默认 3 → 全部 7（逐个核对 ID）→ 收起 3，没有列表内滚动或遮罩。静态备份 `~/wf-lobby-expand.PBfGYS/before.tar`，未提交、未推送。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)
大厅是显式展开的例外，不要把渐隐样式当作大厅仍需内滚动的理由；超过一页时只需点击一次。

