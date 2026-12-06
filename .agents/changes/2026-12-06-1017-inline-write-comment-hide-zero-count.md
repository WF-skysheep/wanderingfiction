---
timestamp: "2026-12-06 10:17:39 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "954ef90"
summary: "评论数为 0 时隐藏空评论区且不显示 0 条评论，并将写评论按钮并入每段操作按钮排"
files_changed:
  - "scripts/test-continuation-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 评论数为 0 时隐藏空评论区且不显示 0 条评论，并将写评论按钮并入每段操作按钮排

## 1. 变更背景与目标 (Why)

用户要求：“当评论数为零的时候，不要显示0条评论，把写评论的按钮和每段按钮放在一排”。此前每个段落无论有无评论都会单独渲染一层带边框的 `.paragraph-discussion` 区块并显示“0 条评论 + 写评论”，在评论较少的连载页上视觉冗余。本次将 `写评论` 按钮统一放入每段的 `.line-actions` 按钮排（与 `修订本段`、`版本历史`、`删除这条续写` 同行），并在评论数为 0 且无可见评论树时彻底隐藏 `.paragraph-discussion` 且不渲染“0 条评论”；评论增删时（`0 -> 1` 与 `1 -> 0`）实时切换显隐，同时保持各段按钮排布一致不跳动。

## 2. 核心改动定位 (Where & What)

- `wf.js`：
  - `renderProjectDetail()`：在每段 `.line-actions` 首部渲染 `<button class="ghost js-comment-line" data-line-id="..." data-seq="...">写评论</button>`，与修订/历史/删除按钮处于同一行。
  - `paragraphDiscussion(pid, line, seq)`：移除重复的 `写评论` 按钮；当 `commentCount === 0` 且无可见 `commentPreview` 时，给 `<section class="paragraph-discussion">` 加上 `hidden` 且 `[data-thread-count]` 置空，不再渲染“0 条评论”。
  - `refreshThread(pid, cid, afterWrite)`：刷新评论数时，0 评论置空计数文本并在 `summary.commentCount === 0 && tree.roots.length === 0` 时设置 `panel.hidden = true`；发布首条评论后自动显示，若触发错误重试条则显式设置 `panel.hidden = false`。
- `wf.css`：新增 `.paragraph-discussion[hidden] { display: none; }` 显隐兜底，并为 `.discussion-bar` 增加 `margin-bottom: 4px`。
- `wf.html`：同步升级静态资源缓存号至 `wf.css?v=15`、`wf.js?v=16`。
- `scripts/test-continuation-ui.js`：更新资源缓存号断言与点击 `.line-actions .js-comment-line` 路径；新增 0 评论段落专项回归测试，验证同行布局（坐标对齐）、隐藏空评论区、无“0 条评论”文案以及 `0 -> 1 -> 0` 动态显隐切换。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无（纯前端渲染与样式调整）。
- **前端静态资源缓存号 (`?v=`)**：已将 `wf.html` 中的引用更新为 `./wf.css?v=15` 与 `./wf.js?v=16`，并同步更新 `scripts/test-continuation-ui.js`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及（段落评论交互能力不变）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check`：通过
  - `npm run check`：通过（46 JS files, 1 inline HTML scripts）
  - `npm test`：全部 8 项自动化测试通过
  - Chrome 无头 UI 套件：`test-collaboration-room.js`、`test-relay-reference.js`、`test-continuation-ui.js`（360px & 1280px，含 0 评论布局与动态显隐断言）全部通过
- **Git 状态**：基准提交 `954ef90`，代码提交 `3123493` 已先推送至 `origin/main` 后再执行阿里云部署。
- **线上部署状态**：`deployed-aliyun`（已发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，纯前端静态资源改动无需重启后端 PM2）：
  - **部署前备份**：`/home/tianyang/wf-inline-comment.88nWll/old/`。
  - **线上逐字节校验**：`wf.html`、`wf.css?v=15`、`wf.js?v=16` 线上 HTTPS 响应与本地 SHA-256 逐字节一致。
  - **线上登录态验收说明**：本轮未提供线上真实登录账号凭据，未执行线上登录态评论增删回读；0 评论隐藏、按钮同行排布与 `0 -> 1 -> 0` 显隐切换均已在本地真实无头 Chrome 套件 `scripts/test-continuation-ui.js`（360px & 1280px）验证通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **单段落唯一 `.js-comment-line`**：每段仅在 `.line-actions` 保留一个 `.js-comment-line` 按钮，切勿在 `.discussion-bar` 重复渲染，以免破坏按钮唯一性断言（`test-continuation-ui.js`）及造成增删评论时的布局跳动。
- **动态 `0 <-> 1` 显隐与错误提示**：修改 `refreshThread` 时务必保持“评论删空后隐藏 `.paragraph-discussion` 且不写 `0 条评论`”，以及出错时 `panel.hidden = false` 以保证重试按钮可见。
