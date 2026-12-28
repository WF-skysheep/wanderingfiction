---
timestamp: "2026-12-28 18:34:28 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "e666a55"
summary: "无用之物增加本机暂存、草稿找回与空页征集票根"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/things.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/comma-preview.js"
  - "scripts/smoke-test.js"
  - "scripts/test-things-ui.js"
  - "scripts/test-things.js"
  - "site-thing-drafts.js"
  - "things.css"
  - "things.html"
  - "things.js"
---

# 无用之物增加本机暂存、草稿找回与空页征集票根

## 1. 变更背景与目标 (Why)

照片和短句容易在误关、断网时丢失。让记录先留在本机，等作者主动保存或发表。无投稿时用一张票根邀请第一位作者，不占用投稿位置。

## 2. 核心改动定位 (Where & What)

things.js 的 changed、keep、showDevice、confirmPublication 和 submit 管理编辑、恢复和提交。#deviceDrafts 只在本账号私人草稿显示，翻页后仍可点开。things.html、things.css 用 #emptyInvitation 呈现空列表，只有成功读到空的公开征集时显示。site-thing-drafts.js 拆分正文与图片，按槽串行写入，跨标签版本不一致时分存。后端 routes/things.js 为照片校验请求中的版本，编辑页须先能预览再确认发表。脚本白名单、站内助手说明与回归用例同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

things.css?v=2、things.js?v=2，后者依赖 site-thing-drafts.js?v=1。浏览器 IndexedDB wf_things_v1 的 records 和 photos 都按账号和槽编号隔离。输入停下 300ms 后暂存，关闭前再写入，存入账号后移除自己对应版本。GET /wf/api/things/:id/photo 保留无参数读取，带 v 时要求当前 updated_at 一致，旧链接返回 404。未修改线上库结构、Cookie、发表或撤回契约。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，尚未部署阿里云。npm run check、npm test、npm run test:ui、git diff --check 通过。独立 Chrome 与临时 SQLite 走通断网照片、账号隔离、翻页找回、双标签、选区恢复、存储禁用、冲突另存、旧版图片拦截、确认公开、撤回和删除。实看 320×568 和 1200×750 的空征集页。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

本机暂存限当前浏览器，清理站点数据会失去未同步内容。重新进入私人草稿要先联网确认本人，不能当作加密保管或完整离线应用。只清理自己创建的临时条目。部署基线是 7e3e067，包含 e666a55 的书架调整，无需也不得重跑首期刊发或留存。
