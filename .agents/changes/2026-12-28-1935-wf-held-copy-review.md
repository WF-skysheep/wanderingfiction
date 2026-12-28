---
timestamp: "2026-12-28 19:35:56 +08:00"
scope: "frontend"
deploy_status: "committed-local"
base_commit: "d9d413b"
summary: "校准书房保存提示，防止连续点击覆盖另一页的试写"
files_changed:
  - "scripts/smoke-test.js"
  - "scripts/test-site-ui.js"
  - "shelf.html"
  - "site-relay-trial.js"
---

# 校准书房保存提示，防止连续点击覆盖另一页的试写

## 1. 变更背景与目标 (Why)

线上核验时发现移交或撤回后，即使文字是在「本机」显式保存也可能显示为标签页暂存；另一页有新存稿时，连续按两次可略过首次冲突提示。

## 2. 核心改动定位 (Where & What)

site-relay-trial.js 的 checkCopy、updateCopy、update 与 storage 事件对照本机修订号，另一页修改后先查看本机稿，再允许切回并更新。提示区分本机副本和仅在当前标签页的更新。

## 3. 契约与联动影响 (Contracts & Side Effects)

site-relay-trial.js?v=3 已与 shelf.html 和 smoke-test 同步，无接口、数据库、本机存储格式变化，沿用书房入口和站内助手指引。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，尚未部署阿里云。浏览器回归先在 v2 重现连续点击的问题，v3 的 node scripts/test-site-ui.js 通过，覆盖书房留稿的移交、撤回与未同步的改字。npm run check、npm test 以及 git diff --cached --check 通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

保留点击时再次比对本机版本的逻辑，不能仅依赖 storage 事件。发布时和下轮网站界面合并上线，线上基线为 d718062。
