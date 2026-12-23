---
timestamp: "2026-12-23 21:12:40 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "d2873eb"
summary: "按用户要求回退 P0 留存闭环改动（revert 16a4220），全站前后端与静态缓存号恢复至 dad4aed 版本并已上线阿里云"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/email-digest.js"
  - "aliyun-backend/email-provider.js"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/server.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "life.html"
  - "life.js"
  - "package.json"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-retention-p0.js"
  - "scripts/test-writing-guide.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 按用户要求回退 P0 留存闭环改动（revert 16a4220），全站前后端与静态缓存号恢复至 dad4aed 版本并已上线阿里云

## 1. 变更背景与目标 (Why)

用户反馈本轮 P0 留存闭环改动体验不佳，要求整体回退一个版本。使用 `git revert` 安全回退 `16a4220` 的全部代码改动（保留 Git 与交接日志历史，不强推），恢复到 `dad4aed` 对应的完整代码状态，并同步回退阿里云生产环境。

## 2. 核心改动定位 (Where & What)

- 删除新增文件：`aliyun-backend/email-digest.js`、`scripts/test-retention-p0.js`（本地与阿里云服务器均已删除）。
- 完整回退 `16a4220` 修改的 25 个文件至 `dad4aed` 内容（经 `git diff dad4aed -- . ':!.agents'` 核对完全一致）：
  - 后端：`aliyun-backend/db.js`、`email-provider.js`、`server.js`、`wf-app.js`、`wf-shared.js`、`site-knowledge.js`、`ai-provider.js` 及 `routes/{community,life,practice,projects-collaboration,worldbooks,writing-admin}.js`。
  - 前端：`wf.html`、`wf.css`、`wf.js`、`life.html`、`life.js`、`practice.html`、`practice.js`。
  - 测试与配置：`package.json`、`scripts/{smoke-test,test-continuation-ui,test-relay-plaza,test-writing-guide}.js`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - 全部 5 个 P0 新增路由及扩展响应字段已下线，接口完全恢复至 `dad4aed` 契约。
  - 阿里云生产数据库 `/var/www/wanderingfiction/aliyun-backend/data/wf.db` **未做覆盖回滚**，以保护 `17:25` 至 `21:12` 之间可能产生的所有真实用户数据；此前 P0 新增的 4 张表（`user_email_preferences`、`email_digest_queue`、`project_reading_progress`、`continuation_applause`）与 3 个默认/可空列（`continuations.handoff_note`、`continuations.handoff_invited_user_id`、`life_nodes.auto_trigger`）均为向后兼容增量结构，回退后代码完全忽略它们且不影响读写。
- **前端静态资源缓存号 (`?v=`)**：已恢复为 `dad4aed` 版本并经公网核对：
  - `wf.html`：`wf.css?v=64`、`wf.js?v=74`
  - `life.html`：`life.js?v=43`
  - `practice.html`：`practice.js?v=19`
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已恢复 `CORE_GUIDE` 与 `aliyun-backend/ai-provider.js` 至 `dad4aed` 内容。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff dad4aed -- . ':!.agents'` 为空，确认非 `.agents` 文件与上一版本完全一致。
  - `npm run check`（74 JS files, 2 inline HTML scripts）、`npm test`（15 组后端测试）与 `npm run test:ui`（6 组浏览器回归测试）全部通过。
  - 阿里云服务器 `pm2 reload wanderingfiction-api --update-env` 成功（进程 `online`），本机 `http://127.0.0.1:8788/health` 与公网 `https://api.wanderingfiction.xyz/health` 均返回 `ok: true`，公网 `wf.html` / `life.html` / `practice.html` 均确认返回旧版 `?v=` 资源版本号。
- **Git 状态**：回退提交为 `e17f9c7`（基于 `d2873eb`），已推送至 `origin/main`。
- **线上部署状态**：`deployed-aliyun`（已同步至 `39.97.40.93:/var/www/wanderingfiction` 并完成 PM2 重载）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 生产库 `wf.db` 中仍保留上次 P0 迁移建出的 4 张表和 3 个列（均带有默认值或可空，无副作用）；如果后续重新引入类似字段或表结构，迁移脚本必须继续保持 `CREATE TABLE IF NOT EXISTS` 与 `PRAGMA table_info` 幂等检查。
- 浏览器若曾访问过 `wf.css?v=65` / `wf.js?v=75`，刷新页面（HTML 本身不长缓存）后即可自动切回 `v=64` / `v=74`。
