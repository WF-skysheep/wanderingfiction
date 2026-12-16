---
timestamp: "2026-12-16 20:36:25 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "5070841"
summary: "按标签页和段落恢复评论与修订，支持对照修订新版本，保护失效回复目标，评论重试不再重复发布"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/paragraph-comments.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-paragraph-comments.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 按标签页和段落恢复评论与修订，支持对照修订新版本，保护失效回复目标，评论重试不再重复发布

## 1. 变更背景与目标 (Why)

Esc 后再打开评论或修订会丢掉未提交文字和修改说明，重载后默认作品也可能因大厅重排而变化。修订冲突时仅能覆盖输入重新加载。模拟评论写入成功但回执中断，再点一次实际产生两条。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `readParagraphDraft`/`writeParagraphDraft`、`firstDraftIndex`、`keepCommentDraft`/`restoreCommentDraft` 分账号、作品、段落及类型保存并提示。写作时保留所选作品 URL，回到含未发稿的组。作品与段落删除清理本页对应条目。`markReplyUnavailable` 禁止被删回复自动变成根评论。
- `fillRevisionEditor`、`updateRevisionEditor`、`#revisionConflict` 对照最新全文，按 `baseRevisionCount` 提交。仍冲突时重新对照。成功按快照清理。`wf.html`、`wf.css` 调整手机编辑、焦点、错误提示和内容滚动。`routes/paragraph-comments.js` 的 `saveComment` 事务内识别已处理的标识，复用结果且不重复通知。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 会话存储 `wf_paragraph_v1:<用户>:<项目>:<段落>:comment|revision`，仅本标签页，禁用时退回内存。回复保留目标和待重试编号。历史只读和沉浸阅读保持原状，修订继续由原作者提交，正文与说明不自动合并。
- POST `/wf/api/projects/:id/continuations/:continuationId/comments` 可选 `requestId` 32 位小写十六进制。UUIDv5 由用户、作品、段落和标识派生。相同已存评论重放返回同 ID，内容或目标不同返回 409。无标识的旧客户端维持 UUIDv4。没有新表，物理删除后的行不再提供去重记录。网页 `wf.js?v=35`、`wf.css?v=32`，同步两个版本检查和 `site-knowledge.js`、`ai-provider.js`。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- `test-paragraph-comments`、`test-continuation-ui`、`test-site-ui` 新增去重、跨账号、通知数、重开、冲突对照和保存。额外用独立 SQLite + Chrome 验证 Esc 保留评论和修订，刷新仍有两版，对照后第 2 次修订正确，模拟服务写入后中断网络再发由 2 条变为 1 条。回复对象消失时需确认改发。14 段中第 11 段刷新恢复，503、放弃及取消、禁用存储、320/360/667 和 axe 均通过。
- `deployed-aliyun`，代码 `2ee99a0` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.TevqhOqO`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 真实登录，本轮独立临时作品输入评论与修订正文、说明，两次 Esc 后刷新，同一作品显示继续评论与继续修订，三项原样恢复。测试评论发布仅 1 条，删除并重开为空。提交修订后版本历史 1 次，刷新详情及沉浸阅读同为修订后 12 字。再次确认仅 1 位作者、无追更，删除临时作品后刷新搜索无匹配，2751 字，清单 2/7。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 临时文字不发云端，关闭标签页后不保证找回。保留回复层次、失效目标保护、旧评审的只读映射与原作者权限。重试原提交不重新分配标识，修改文字或目标才重新分配。
