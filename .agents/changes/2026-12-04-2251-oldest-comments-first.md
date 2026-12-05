---
timestamp: "2026-12-04 22:51:25 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "段落评论与回复按发表时间从早到晚预览和展开"
files_changed:
  - "wf.js"
  - "wf.html"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-paragraph-previews.js"
  - "scripts/test-continuation-ui.js"
  - "README.md"
---

# 最早发表优先

## 1. 变更背景与目标 (Why)
之前取最近两条一级评论，即便预览内按正序，最早的讨论也被折叠。改为先展示最早两条，更多项向列表尾部追加。

## 2. 核心改动定位 (Where & What)
`projects-collaboration.js` 的 `paragraphPreviews` 使用 created_at、source、pos 升序排名，`rootOrder` 约束根与直接回复的返回顺序。`wf.js` 的 `summarizeComments`、`renderCommentTree`、定位被回复评论的逻辑一起改用头两条；展开只追加其余项。保留各父评论下直接回复的原有正序。两份回归测试、README、CORE_GUIDE 和 mock 助手同步。

## 3. 契约与联动影响 (Contracts & Side Effects)
API 字段、表结构不变。同一作品内各段、同一父项内分别排序；同秒沿用完整 GET 的稳定 tie-break。`wf.js?v=7`，CSS 仍 v6。保留两层各两条的首屏。

## 4. 验证与发布状态 (Verification & Deploy)
本地接口及浏览器测试先红后绿，`npm test`、`npm run check`、360/1280px Chrome 和 `git diff --check` 通过。阿里云 8 个文件校验一致，PM2 热重载，健康检查通过；回退归档 `~/wf-chronological.lQGHjg/before.tar`。真实登录账号对照两个已有段落的完整评论时间序列核验首屏根及直接回复预览，实际展开超过两条的根评论，顺序一致。线上本次样本未包含超过两条的直接回复，该场景由本地浏览器回归覆盖。未更改生产用户数据；未提交或推送。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)
切勿只把最近两条重新排序；必须先按早到晚选取，再显示前两条。发布新评论不应挤掉折叠视图的旧评论；展开前后保持 DOM 顺序、焦点与各分组开关。

