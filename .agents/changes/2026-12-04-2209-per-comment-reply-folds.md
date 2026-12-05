---
timestamp: "2026-12-04 22:09:49 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "段下预览仅取一级评论，每条评论的回复独立展开和收起"
files_changed:
  - "wf.js"
  - "wf.css"
  - "wf.html"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/ai-provider.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-paragraph-previews.js"
  - "scripts/test-writing-guide.js"
  - "README.md"
---

# 段落讨论与回复分别折叠

## 1. 变更背景与目标 (Why)

旧版把评论与回复混合预览，展开整段后也不能只阅读某个分支。新版段下仅预览两条一级评论，各父评论分别控制直接回复。

## 2. 核心改动定位 (Where & What)

- `wf.js`：`indexComments` 将扁平响应按 parentId 分组。`appendCommentRows` 对长链使用迭代队列，根评论默认最多铺开两条直接回复，更深层默认折起；`renderCommentTree` 按视图保留各组选择。`refreshThread` 的段下预览只选未撤回一级评论。
- `projects-collaboration.js` 的项目详情 SQL 按段统计总量，把回复排除在预览排序之外；即使所有顶层原文均已撤回，仍能打开存活回复。
- `wf.css` 控制嵌套外观和窄屏缩进。README、`site-knowledge.js` 和 `ai-provider.js` 同步说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

`commentCount` 仍计入所有未撤回回复。`commentPreview` 只含最近最多两条未撤回一级评论；每段 GET comments 仍返回扁平数组。数据库、本地存储无变更；`wf.html` 的 CSS/JS 从 v3 升为 v4。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm test`、`npm run check`、`git diff --check` 及 360px、1280px 的 Chrome 测试通过。部署前已备份；本次十个文件经远程 SHA-256 核验，通过 PM2 热重载，未改 Nginx，未提交或推送 Git。
- 线上真实普通账号通过公开 API 发表两条一级评论，各加三条回复；详情总数 8、预览仅甲乙两条。实际点击控件验证甲展开/乙折叠，再展开乙、收起甲，只有所选分支显示第三条；实际加载页面为 v4。
- 核实测试作品及所有评论归属后清理，作品回读 404，原有开篇草稿仍在。回退归档：服务器 `~/wf-reply-fold.RJmbYy/before.tar`。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保持服务端详情预览与客户端 POST/DELETE 后重算预览一致。回复独立折叠是展示规则，不改变删除、版本历史或旧评审根兼容行为。
- 不要通过普通创建作品流程清空真实账号已有开篇草稿；仅操作特定临时测试作品。
