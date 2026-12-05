---
timestamp: "2026-12-04 23:50:36 +08:00"
scope: "frontend"
deploy_status: "local-only"
base_commit: "89ce42d"
summary: "网页协作室仅保留世界书和团队，移除废弃功能的跨页入口"
files_changed:
  - "wf.html"
  - "wf.js"
  - "wf.css"
  - "scripts/test-collaboration-room.js"
---

# 网页协作室仅保留世界书和团队

## 1. 变更背景与目标 (Why)
移除已下线协作流程的操作入口，而非仅在 CSS 隐藏。独立段落评论、作品回响以及成员关系继续工作。

## 2. 核心改动定位 (Where & What)
`#collaborationModal`、`openCollaboration`、`renderCollaboration` 只提供世界书（默认）与团队；清除方向、大纲、任务、讨论的 DOM、事件、请求和样式。`renderProjectFeedbackItems` 与对应事件不再转换或打开历史关联。`renderCommunityCollaboration` 不再显示任务，但显示团队和合作请求。`openMessageCenter`、`openNotificationTarget` 不再链接废弃页面。工作台原本只提供继续续写和继续开篇。

## 3. 契约与联动影响 (Contracts & Side Effects)
未改后端、数据及既有测试。仍读 `GET /projects/:id/collaboration` 的团队、世界书及招募请求；旧 `reviews` 通知继续定位段落评论。按分工未调整缓存号，CORE_GUIDE 由集成方统筹。

## 4. 验证与发布状态 (Verification & Deploy)
新增 Chrome 浏览器测试先红后绿，360/1280px 覆盖两页、旧标签回退、团队成员与招募、历史关联回响和社区。独立段落评论浏览器测试同尺寸通过。`npm run check`、`git diff --check` 通过。并行集成中 `npm test` 当时停在 `scripts/smoke-test.js` 对已删除 `collaborationTasks` 标记的断言，须由集成方更新/重跑。未提交、部署或线上登录验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)
团队邀请与处理申请仍依赖社区协作中心；勿删除该中心。保持旧评审通知与段落评论的兼容路径。发布前由集成方统一更新静态资源缓存号并复测。
