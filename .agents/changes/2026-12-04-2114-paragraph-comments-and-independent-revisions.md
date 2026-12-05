---
timestamp: "2026-12-04 21:14:15 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "段落评论支持任意层回复，修订与讨论脱钩并完整保留版本历史"
files_changed:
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
  - "scripts/test-writing-guide.js"
---

# 段落评论支持任意层回复，修订与讨论脱钩并完整保留版本历史

## 1. 变更背景与目标 (Why)

本次重构将原来会自动关单、互相关联的段落“评审”和“修订”流程拆开：读者反馈改为像社交媒体一样的段落评论串（评论可继续回复），作者编辑正文则独立保留每版内容。采用独立回复表并用兼容读取展示存量评审，避免迁移时丢失用户历史，同时以原作者ID限制编辑，不把管理员/项目所有权误当作该段作者身份。

## 2. 核心改动定位 (Where & What)

- `README.md`：说明网页段落评论、回复及版本历史的用户行为。
- `aliyun-backend/ai-provider.js`：`pickMockSiteAssistant` 说明新评论入口、段作者修订权限与版本记录；旧评审提示历史回溯。
- `aliyun-backend/db.js`：迁移/启动时创建 `paragraph_comments`，索引父评论与段落；保留旧表。
- `aliyun-backend/routes/projects-collaboration.js`：协作室旧评审删除/解决路径保护新旧评论语义；修订路由不再绑定 review 状态。
- `aliyun-backend/site-knowledge.js`：`CORE_GUIDE` 同步评论、修订权限、通知和旧评审历史说明。
- `aliyun-backend/wf-app.js`：`getContinuationRevisionContext` 返回版本序列（不含评审）；`reviseContinuationTx` 以版本数乐观锁写完整前后快照，作者可无限修订，不处理评审字段。
- `aliyun-backend/wf-shared.js`：通知 kind/action 注册 `comments`，显示段落评论通知标签和入口。
- `package.json`：测试脚本并入段落评论服务、助手指南与浏览器 UI 回归。
- `scripts/smoke-test.js`：验证任意次序版本快照、版本冲突、作者权限、初稿保留、旧版 `reviewIds` 不影响评论。
- `wf.css`：新增评论串、嵌套回复和版本列表样式。
- `wf.html`：正文评论/回复表单和修订历史面板；移除评审关联控件。
- `wf.js`：项目详情与沉浸阅读均可打开段落评论；支持任意层回复、通知跳转和失败重试。修订仅作者可编辑，历史独立显示全文。
- `aliyun-backend/routes/paragraph-comments.js`：新增 `GET/POST /wf/api/projects/:id/continuations/:continuationId/comments`；校验同段父评论，合并读取既有评审作为根评论。
- `scripts/test-continuation-ui.js`：隔离 Chrome 测试回复表单、错误重试、通知竞态和历史版本显示。
- `scripts/test-paragraph-comments.js`：临时数据库服务测试发评、树回复、跨段保护、保留旧数据和通知。
- `scripts/test-writing-guide.js`：测试助手说明不再联结评审/修订。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：新增登录用户段落评论读写 API `GET/POST /wf/api/projects/:id/continuations/:continuationId/comments`，写请求为 `{content,parentId?}`、返回 `{id}`；新增 `paragraph_comments` 表（引用段和用户，分别用 `parent_comment_id` / `parent_review_id` 指向同段父项），旧 `continuation_reviews` 数据保留并在展示时作为只读根评论合并。修订接口仍为 revisions 路径，保存只需 `{content,note,baseRevisionCount}`；忽略旧版 `reviewIds`，不改变任何评论状态。初稿为历史基线，修订保存完整前后文本快照；只有 `continuations.author_id` 本人可修订。
- **前端静态资源缓存号 (`?v=`)**：已在 `wf.html` 将 `wf.css` 与 `wf.js` 缓存号从 `v=1` 提升到 `v=2`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已更新 `CORE_GUIDE` 和 mock 助手描述，告知段落评论/嵌套回复、作者单独修订与版本历史，旧评审只作历史回顾。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`npm test`（smoke + 段落评论 API + 3 项指南测试 + city cache + trade）通过；`npm run check` 通过（40 个 JS 文件、1 个内联脚本）；`node --test scripts/test-continuation-ui.js` 使用系统 Chrome 通过；`git diff --check` 无错误。
- **Git 状态**：基准提交 `89ce42d`；仅工作区有本地修改，未执行 `git commit` 或 `git push`。
- **线上部署状态**：`deployed-aliyun`。部署至 `/var/www/wanderingfiction` 前热备 `backups/auto/wf-20261204-213632.db`，仅重载 PM2 的 `wanderingfiction-api`，未修改 Nginx。公网 `wf.html`、`wf.css?v=2`、`wf.js?v=2` 与本地逐字节一致；健康接口 200，新评论及版本历史接口未登录返回 401。只读确认生产库新评论表和旧历史表均存在。未使用真实账号测试写入。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 部署用明确清单及 `rsync -R` 保持相对路径。此次首次同步产生的扁平副本已按内容核对并移出站点根目录，非上线产物。
- 评论树通过段落稳定 ID 挂载；保存新版本不能更换段落 ID、清理评论或把评论标记为处理完成。旧客户端仍可能发送 `reviewIds`，只忽略，不重新建立关联。
- 上线前备份 SQLite；不要删除 `continuation_reviews`、`continuation_revision_reviews`、`continuation_revisions`，也不要向生产覆盖本地数据库。网站前端、API、幂等迁移和新增路由模块应一并发布。Android APK 未更新。
- 评论通知 targetId 是段落 ID，旧 review 通知 targetId 是评审 ID，不能混用。当前评论列表按段落一次性加载；未来增加分页时要保证父项可定位。
