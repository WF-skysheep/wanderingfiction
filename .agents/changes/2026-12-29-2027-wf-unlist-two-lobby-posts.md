---
timestamp: "2026-12-29 20:27:46 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "abdbc8c"
summary: "从作品大厅移除使用教程和交流讨论区，保留原文、直链和个人阅读进度"
files_changed:
  - "aliyun-backend/migrations/001_init.sql"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/public-reading.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.html"
  - "wf.js"
---

# 从作品大厅移除使用教程和交流讨论区，保留原文、直链和个人阅读进度

## 1. 变更背景与目标 (Why)

《流浪小说使用教程》《交流讨论区》是两部独立的置顶项目，合计五段正文。需求限于作品大厅。按项目 ID 撤下列表项，保留作者记录、原文、讨论、个人书签与直链。其余作品即使同名也照常展示。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/migrations/001_init.sql` 由 `runMigrations` 每次启动读取。增加 `project_lobby_exclusions`，使用项目 ID 主键及级联外键，已有项目行不需要更新。服务器发布时核对标题和 ID 后，在事务内登记两项。
- `aliyun-backend/routes/projects-collaboration.js` 的 `GET /wf/api/projects` 在查询排序和分页前排除撤下条目，涵盖摘要、旧版列表、搜索、全部、可接力、追更中及我写过。独立的我的作品（`scope=mine&trackOrder=1`）、商城（`serial=1`）、接力广场和管理页保持原范围。
- `aliyun-backend/routes/public-reading.js` 的 `GET /wf/api/public/stories` 普通列表和 `/wf/api/public/encounter` 随机选择同样排除这两项，已有公开授权、编辑精选和单篇链接不变。
- `wf.js` 的 `loadProjectDetail` 通过 `resumeFirstLobbyProject` 处理已撤下的上次阅读。`renderRecentRead` 及 `updateProjectBriefList` 避免从本机记录或跨页选中状态补回被撤下的书卡。
- `scripts/test-relay-plaza.js`、`test-public-reading.js` 和 `test-site-ui.js` 验证同名书、分页、直链、读者视图与上次阅读。`scripts/smoke-test.js` 和 `test-continuation-ui.js` 同步缓存断言。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `GET /wf/api/projects/:id` 仅对被撤下的作品附加 `hiddenFromLobby: true`。列表规则不改变权限、执笔状态、置顶字段或数据所有权。无 Cookie、环境变量及本机存储键变更。
- `wf.html` 引用 `wf.js?v=93-hall`。未改栏目入口、操作步骤或 AI 知识中的书目，`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 未涉及这两个标题。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test`、`npm run test:ui` 和 `git diff --check` 通过。续写 UI 缓存断言已同步，重新运行了完整 UI 测试及单独的大厅接口测试。
- 从 `main` 的 `abdbc8c` 单独提交，`165efec` 推送到 GitHub 并核对远端后发布到 `39.97.40.93:/var/www/wanderingfiction`。未合入 `codex/wf-interior-flow` 内页预览。阿里云发布目录为 `~/wf-releases/wf-20261229-165efec/`，其中 `backup/site-before.db` 是发布前在线备份，`backup/site-before.tgz` 保存五个原文件。新旧 113 项清单、备份校验、服务健康检查和公网 HTML、JS 的 SHA-256 均通过。
- PM2 重载 `wanderingfiction-api` 后，仅为两部核对过 ID 和书名的作品插入撤下记录。访客查询两个书名都返回空。Chrome 真实账号展开大厅见 8 部，《正好相反》仍置顶。逐项查找两个书名均无匹配，全部、可接力、追更中、我写过依次为 8、7、4、2 部。
- 确认无开篇草稿后，创建专用作品 `WF临时验收165efec-1229` 及一条专属评论。回读后逐项清理，评论为空，重载并搜索确认测试作品消失。SQLite 再查作品、段落、评论、讨论及草稿无测试残留，18 张内容表与发布前备份双向比较无差异。两项原文仍为 2 段和 3 段，`quick_check` 与 `foreign_key_check` 通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 只在 `project_lobby_exclusions` 维护大厅展示范围，恢复展示只需删除对应登记。数据库恢复至本次上线前的版本时，核实并补回这两条登记。不要按标题批量处理，不要清除书签、原文或更改公开授权。
- 预览分支若后续合入，保留分页前过滤和自动恢复保护，注意合并 `wf.js`、引用版本与缓存测试。
