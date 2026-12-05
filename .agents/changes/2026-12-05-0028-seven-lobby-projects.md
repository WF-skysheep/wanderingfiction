---
timestamp: "2026-12-05 00:28:36 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "大厅默认显示七个项目"
files_changed:
  - "wf.js"
  - "wf.html"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
---

## 1. 变更背景与目标 (Why)
三条项目预览太少，首屏上限调整为七条。
## 2. 核心改动定位 (Where & What)
`LOBBY_PREVIEW_SIZE` 改为 7，展开、收起与按钮可见性继续共用该阈值。
## 3. 契约与联动影响 (Contracts & Side Effects)
JS v12，CSS v10 不变；无接口、数据或助手知识变更。
## 4. 验证与发布状态 (Verification & Deploy)
已部署阿里云，文件哈希一致。npm test/check、diff --check 和 360/1280px 浏览器回归通过。真实账号首屏七项且无展开按钮。未提交推送。
## 5. 后续 Agent 注意事项 (Invariants & Gotchas)
超过七项才出现展开按钮，收起仍显示七项；不使用列表内滚动。

