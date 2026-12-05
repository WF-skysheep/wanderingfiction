---
timestamp: "2026-12-04 23:52:47 +08:00"
scope: "backend"
deploy_status: "local-only"
base_commit: "89ce42d"
summary: "退役协作方向、大纲、讨论、任务、评审写入口与交接，保留段落评论与修订"
files_changed:
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/paragraph-comments.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "scripts/smoke-test.js"
  - "scripts/test-paragraph-comments.js"
---

## 1. 变更背景与目标 (Why)
退役独立协作流程，但不修改历史记录；团队、回响、修订、段落评论、接力锁、正文草稿和世界书继续可用。

## 2. 核心改动定位 (Where & What)
projects-collaboration、community、writing-admin、paragraph-comments 移除 brief/outline/discussions/tasks/reviews 写入口、feedback/:id/convert、writing-context、handoff-draft。auth-assistant 的 health 不再宣告退役能力。wf-app 的 saveWritingDraft、continueProjectTx、getProjectCollaboration、getCreatorActivities、getFlowSummary、getCreatorWorkspace、getPacaTasks 不读取旧任务/讨论/大纲，不写入旧交接字段。wf-shared 移除失效常量、消息动作。

## 3. 契约与联动影响 (Contracts & Side Effects)
不迁移、不删除历史表；旧正文草稿重存不覆盖历史列，新续写忽略旧参数。旧 reviews 通知在读取时按目标评审查出段落 ID，返回 action=comments、targetId=段落 ID；找不到则回作品，无作品无动作；旧 tasks/discussions/outline 通知回退作品。协作聚合不返回 reviews/outline/tasks/discussions。保留现有评论 API 对旧评审根的读取、回复、作者撤回和修订关联保护。前端缓存号、CORE_GUIDE 由主代理整合，不属本分片。

## 4. 验证与发布状态 (Verification & Deploy)
先通过真实登录态请求证明旧 brief 端点返回 200 而非预期 404。修改后 npm test、npm run check 和 git diff --check 均通过。测试仅用临时数据库；未提交、未部署、无 APK 发布，待主代理整合验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)
不要通过旧 reviewId 拼评论段落 URL；使用通知 action/targetId。旧客户端可能还发 handoff/outlineNodeId，不能因此拒绝正文写入或清空历史列。保留 PACA 自己的任务、计时、报告，不再查询或修改项目任务关联表。
