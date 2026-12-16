---
timestamp: "2026-12-16 19:34:33 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "4650ae5"
summary: "续写恢复选区和视口，实时更新工作台预览，交稿和移交核对草稿版本与执笔轮次"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-writer-lock-timeout.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 续写恢复选区和视口，实时更新工作台预览，交稿和移交核对草稿版本与执笔轮次

## 1. 变更背景与目标 (Why)

从普通作者视角领取续写，55 行稿从工作台重开会跳到文末，返回作品后预览为空，较旧窗口还能覆盖新续写。目标是保留准确位置并避免失去执笔权或切设备时误交稿。

## 2. 核心改动定位 (Where & What)

- `wf.js` 内 `bindProjectActions` 的 `rememberCursor`、`restoreCursor`、`updateWorkspacePreview`、`restoreContinuationDraft`、`syncContinuationDraft` 和 `submitContinuation` 协调选区、工作台、同步与交稿。`wf.css` 的 `.relay-conflict` 复用开篇双版本对照。`renderCreatorWorkspace` 优先显示当前用户待同步的预览。
- `aliyun-backend/wf-app.js` 将上一轮开篇快照抽为 `writingDraftSnapshot` / `writingDraftConflict`，`continueProjectTxInner` 在判定持笔者后检查版本。`routes/worldbooks.js` 沿用原开篇版本格式，`routes/writing-admin.js` 给续写加版本。`scripts/test-writer-lock-timeout.js` 与 `test-relay-reference.js` 新增过期、权限、确认版本和位置用例。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `GET/POST /wf/api/projects/:id/draft` 响应新增 `version`，由执笔轮次和正文快照组成。POST、DELETE 及 `POST /wf/api/projects/:id/continue` 可传 `ifVersion`，过期 409 `CONTINUATION_DRAFT_CHANGED`，仅返回调用者自己的版本。空文移交时网页可配合版本传 `clearDraft` 在同一事务清稿并释放。无参数旧端兼容，无 SQLite、Cookie、环境变更。
- `wf_draft_<uid>_<pid>` 增加 `cursor` 和 `baseVersion`，位置只留本机。`wf.html` 与测试同步 `wf.css?v=29`、`wf.js?v=30`。`site-knowledge.js` 和 `ai-provider.js` 已同步工作台与版本选择。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 55 行稿返回再重开保持选区 390–394 和滚动 1080px。模拟 503 和 Esc 保持 410–412 和 680px，联网同步后清空移交不插入段落。不同设备交稿冲突、同账号再次接笔、超时保留、其他参与者隔离通过。复测开篇，320–1280px 与双主题检查无问题。
- 发布状态为 `committed-local`。完成 GitHub 推送后再发布到阿里云和验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 先校验当前执笔者，再进行版本冲突处理。不得因异端提交、清空或超时擅自删除未同步的本地稿，位置仅在正文相同时恢复。保留旧端正文契约，不恢复旧方向、交接、大纲等已退役字段。
