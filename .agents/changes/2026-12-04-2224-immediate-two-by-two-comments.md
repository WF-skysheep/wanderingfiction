---
timestamp: "2026-12-04 22:24:38 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "段下首屏直接展示两条评论及各两条回复，更多评论和更多回复独立控制"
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

# 首屏评论及回复双层预览

## 1. 变更背景与目标 (Why)

v4 必须先展开段落才能看到子回复。v5 允许不点任何按钮，就在段落下读到最近两条一级评论及各自前两条直接回复。

## 2. 核心改动定位 (Where & What)

`projects-collaboration.js` 的项目详情查询批量取各段根评论和直接回复摘要。`wf.js` 的 `paragraphDiscussion` 和 `renderCommentTree` 在详情、沉浸阅读及弹窗分别管理两层展开状态；`wf.css` 的 `.root-disclosure` 和 `.reply-disclosure` 为小号文字按钮。README、CORE_GUIDE 与 mock 助手同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

`commentCount` 仍为非删除评论及回复的总量；新增 `rootCommentCount`；`commentPreview` 每根新增 `replyCount`、`replyPreview`；含存活后代的已删节点可占位，不展示旧正文。不改变完整评论接口和数据库表结构。`wf.html` 将两项静态资源缓存号升为 v5。

## 4. 验证与发布状态 (Verification & Deploy)

本地 `npm test`、`npm run check`、`git diff --check`、360px / 1280px Chrome 回归通过。已部署至阿里云，PM2 API 重载后健康；十个传输文件 SHA-256 校验匹配；未提交、未推送。代码和库备份在服务器 `~/wf-double-preview.0txgPc/`。

真实普通账号在临时作品发表三条根评论，各三条回复。线上 v5 首屏读到乙、丙及各前两条回复；实际点击乙的「更多回复」未展开甲，点击「更多评论」展开甲也未重置乙或展开丙。反向收起亦通过。核对归属后删除全部测试评论和作品；作品回读 404，原开篇草稿仍存在。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

不要退化为先点“展开讨论”才能看到回复。测试首屏在未点击状态断言两个层级；仅有两条时不显示多余开关；展开/收起父层不得覆盖分支选择。线上账号可能有开篇草稿，不通过会清空草稿的创建流程准备测试作品。

