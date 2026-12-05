---
timestamp: "2026-12-04 22:36:19 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "评论与回复在段下直接显示北京时间"
files_changed:
  - "wf.js"
  - "wf.css"
  - "wf.html"
  - "scripts/test-continuation-ui.js"
---

# 段落评论与回复发表时间

## 1. 变更背景与目标 (Why)
段下评论原先仅在完整评论视图可见时间，阅读预览时看不出发布时间。

## 2. 核心改动定位 (Where & What)
`wf.js` 的 `commentArticle` 在预览和完整评论树共用 `<time>`，显示服务器记录的北京日期及分钟，悬停显示秒。`wf.css` 的 `.comment-published` 防止时间自身折行。Chrome 回归区分父评论与回复的真实来源时间。

## 3. 契约与联动影响 (Contracts & Side Effects)
使用已有 `createdAt` 北京时间；无 API、数据库或存储变更。无时间不伪造。JS/CSS 缓存号升至 v6。仅补充显示，不改变使用流程或助手指南。

## 4. 验证与发布状态 (Verification & Deploy)
`npm test`、`npm run check`、`git diff --check`、360px/1280px Chrome 回归通过。已部署阿里云，四个文件远程 SHA-256 一致；真实登录账号只读确认公网加载 v6，一级评论和回复的可见时间分别与各自 API 记录一致。未修改用户内容、未重启后端。前端回滚归档 `~/wf-comment-time.pkX4C6/before.tar`。未提交、未推送。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)
时间独立于正文截断，不占两条评论与两条回复的预览名额；不要按浏览器本地时区重新解释服务端北京墙钟时间。

