---
timestamp: "2026-12-28 20:04:15 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "a5b936d"
summary: "小屏试写、私稿让笔与书房取回上线并通过真实账号验收"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-shell.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "life.html"
  - "practice.html"
  - "shelf.html"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 小屏试写、私稿让笔与书房取回上线并通过真实账号验收

## 1. 变更背景与目标 (Why)

发布 5fc1a0c 和 a5b936d，解决首期短屏看不到输入框、让笔前必须清空和让笔后草稿难找的问题。

## 2. 核心改动定位 (Where & What)

阿里云 /var/www/wanderingfiction 从 6ab519e 到 a5b936d。涉及 shelf.html 的 #trialJump、wf.js 的 submitContinuation / .saved-relay、comma-shell.js 的草稿列表和 /projects/:id/draft 及 /creator/workspace 的私有草稿响应。

## 3. 契约与联动影响 (Contracts & Side Effects)

home.css?v=comma12、home.js?v=10、wf.js?v=84、comma-shell.js?v=8，CORE_GUIDE 及助手已同步。未改数据库结构、安卓包、Cookie 或原授权。笔权和私稿同事务，取回不接笔。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun，先核对 GitHub main，再核对旧版并备份、按清单更新 16 个文件，重载 API。111 项运行文件和公网 75 项核对通过。真实 Chrome 账号用本轮临时作品 1f1ed6e4-8eab-5f85-8a03-49836907661b 进行 360px 验收。确认默认勾选后取消公开、私稿让笔、从书房读回 13 字、重新接笔复原偏好、清空只让笔及删除。回读已无项目、段落、稿件或授权残留，临时公开 URL 为 404，原 10 部作品、36 段、10 条评论和原授权未变。数据库完整性正常。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

备份 ~/wf-releases/wf-20261228-a5b936d/backup，回滚仅恢复对应文件并重载，不覆盖实时库。保留《正好相反》已有笔权，不用现有故事做写操作，不重跑首期发布或授权。
