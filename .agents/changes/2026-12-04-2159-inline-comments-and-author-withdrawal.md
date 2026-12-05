---
timestamp: "2026-12-04 21:59:16 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "上线段落评论折叠预览和发布者删除，并使用真实登录账号验收"
files_changed:
  - "AGENTS.md"
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "package.json"
  - "scripts/smoke-test.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "aliyun-backend/routes/paragraph-comments.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-paragraph-comments.js"
  - "scripts/test-paragraph-previews.js"
  - "scripts/test-writing-guide.js"
---

# 上线段落评论折叠预览和发布者删除，并使用真实登录账号验收

## 1. 变更背景与目标 (Why)

此前必须打开弹窗才看得到讨论，也没有发布者删除按钮。保留讨论串和独立修订历史，同时给正文一个固定长度的预览。

## 2. 核心改动定位 (Where & What)

- `paragraph-comments.js` → `withdraw` 与 DELETE：按登录账号、作品、段落和评论校验，叶子物理删除；有回复的节点清空正文，不能再回复。旧评审仍有关联历史时不级联删除。`wf-app.js`、`projects-collaboration.js` 同步旧评审读取逻辑和权限。
- `GET /wf/api/projects/:id` 在同一作品范围批量取得每段的非空评论总数与最新两条预览；不改变项目列表接口。
- `wf.js` → `paragraphDiscussion`、`toggleDiscussion`、`refreshThread`、`deleteThreadComment`：详情和沉浸阅读提供段内展开/收起；确认删除后刷新讨论，较早请求不覆盖新结果。`wf.css` 限制预览行数。
- `README.md`、`site-knowledge.js`、`ai-provider.js` 同步使用说明；`AGENTS.md` 登记真实账号验收要求；`package.json` 加入预览测试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- DELETE `/wf/api/projects/:id/continuations/:cid/comments/:commentId` 仅发布者可用；GET 评论条目新增 `canDelete`、`deleted`。详情段落含 `commentCount`、`commentPreview`（最多两条，每条最多 80 个 Unicode 码点）。使用空正文作为已撤回占位，不改变生产库表结构、Cookie 或本地存储。
- `wf.html` 将 `wf.js`、`wf.css` 引用从 `v=2` 升至 `v=3`。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm test`、`npm run check`、`git diff --check` 通过；`node scripts/test-continuation-ui.js` 的 360px、1280px Chrome 回归均通过。
- `deployed-aliyun`：仅重载 `wanderingfiction-api`，未修改 Nginx；服务器 14 个传输文件的 SHA-256 与本地相符。公网三个 v3 页面/资源（HTML 引用 v3、CSS/JS v3）逐字节一致。版本和数据库备份位于服务器用户目录 `wf-comment-release.pvUZVv/`。未提交或推送 Git。
- 线上真实普通账号：仅在本轮临时作品发布两条根评论和一条子回复，详情计数 3、默认 2 条预览；已实际展开、收起，三个本人删除按钮可见。通过登录 API 删除父评论，读回原文为空、回复仍在且计数 2；删除剩余两条后读回 0。临时作品清理后 GET 404；原有开篇草稿仍在。非本人删除保护在本地多账号测试验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要为了清理评论而删除其他人的子回复、修订快照或关联记录；段落预览不得重现已撤回正文。线上验收不要用真实作品开展破坏性测试。
- 普通创建作品接口会清空登录账号的开篇草稿。本轮使用单独准备的临时作品，未走该创建流程；仅评论读写走正常公开 API，并在清理前精确核对测试作品身份。

