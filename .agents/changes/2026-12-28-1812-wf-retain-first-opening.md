---
timestamp: "2026-12-28 18:12:02 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "5dbe2a6"
summary: "保留可撤回的第一期开篇，公开链接只显示获授权的内容"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/008_retained_opening.sql"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/site-knowledge.js"
  - "edition.js"
  - "home.html"
  - "home.js"
  - "hub.js"
  - "index.html"
  - "scripts/comma-preview.js"
  - "scripts/first-issue.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "wf.html"
  - "wf.js"
---

# 保留可撤回的第一期开篇，公开链接只显示获授权的内容

## 1. 变更背景与目标 (Why)

用户选择给《正好相反》保留单独的开篇许可。新续写未全票通过时留在站内，原链接仍可读第一笔，原作者可撤回。普通作品权限不变。

## 2. 核心改动定位 (Where & What)

aliyun-backend/db.js 加载 008_retained_opening.sql。retained_openings 只记录已核验的开篇 ID 和许可，不复制正文。public_reading_editions 优先全体同意的当前全文，public_reading_lines 统一限制书架、首页、搜索、署名、遇见及原链接。wf.js 的 renderPublicReading 和 bindPublicReading 提供撤回。edition、home、hub 按公开范围切换入口。站内助手指引已同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

仅用户指定原刊可用 scripts/first-issue.js --retain-opening，输入原文需与已刊标题、原作者、首段、首期、署名、签署与精选时间和刊发审计一致。单独记录 retain_first_opening，已有授权或撤回后均拒绝再次执行。迁移本身不授权。POST /projects/:id/public-reading 的 approve=false 仅撤回本人许可。对外只增加可选 openingOnly，站内原作者能看到 retainedByline。wf.js?v=80、home.js?v=6、hub.js?v=6、edition.js?v=5，无新本机存储。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local。npm run check、npm test、npm run test:ui、git diff --check 通过。浏览器隔离两角色实测续写、首页开篇入口、撤回及 404。SQLite 审核同作者续写、另一作者提前同意、随机摘句、撤权、编辑撤选、改名改文、删除、账号注销、重启和重新同意。用本机旧预览库副本执行升级及追加测试，线上只读确认符合条件的仅一部，尚未部署阿里云。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

发布从 14ded59 计算运行增量，包含 5dbe2a6 独立阅读页。备份后升级 API，再执行一次 --retain-opening。严禁重发原刊或用旧备份覆盖用户稿件。若授权、稿件或编辑状态变化，保留操作应失败，不要覆盖作者决定。管理员在线分支只在隔离环境测试。
