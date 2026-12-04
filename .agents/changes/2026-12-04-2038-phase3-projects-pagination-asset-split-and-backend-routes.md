---
timestamp: "2026-12-04 20:38:04 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "a19aad4"
summary: "完成第三阶段模块化与性能优化：项目列表向后兼容分页与按需查询、抽离 wf/worldbook 独立 CSS/JS 静态资源、将 7000 行 wf-app.js 拆分为 6 个领域路由模块"
files_changed:
  - "wf.html"
  - "wf.css"
  - "wf.js"
  - "worldbook.html"
  - "worldbook.css"
  - "worldbook.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/paca.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "scripts/check-syntax.js"
  - "scripts/smoke-test.js"
  - "README.md"
---

# 完成第三阶段模块化与性能优化：项目列表向后兼容分页与按需查询、抽离 wf/worldbook 独立 CSS/JS 静态资源、将 7000 行 wf-app.js 拆分为 6 个领域路由模块

## 1. 变更背景与目标 (Why)

完成代码审查路线图的**第三阶段（架构演进与性能优化）**，解决三大核心瓶颈（`paca.html` 按用户要求继续保持不动）：
1. **首屏 HTML 缓存利用率极低**：线上 Nginx 对 `.html` 配置为 `no-cache`，对 `.css`/`.js` 配置为 7 天缓存（`max-age=604800`）。此前 `wf.html`（285 KB / 7325 行）与 `worldbook.html`（65 KB / 1985 行）内联了全部样式与脚本，每次访问都要重传数百 KB 文本。
2. **`GET /wf/api/projects` 无上限查询与全表扫描**：此前无论是否传 `summary=1` 均无 `LIMIT/OFFSET`，且非摘要模式会执行无 `WHERE` 的 `SELECT ... FROM continuations` 全表拉取与全库 `continuation_revisions` 聚合。
3. **7000+ 行单文件后端难以维护与协作**：`aliyun-backend/wf-app.js` 将常量、工具函数、领域查询与 80+ 个路由全部耦合在单一闭包内，Agent 与人工定位成本高。

## 2. 核心改动定位 (Where & What)

- **项目列表分页与 SQL 范围收敛**：
  - `aliyun-backend/routes/projects-collaboration.js` → `GET /wf/api/projects`：支持可选查询参数 `page`（从 1 开始）、`limit`（`1..200`，`summary=1` 默认 `100`，完整模式默认 `50`）、`offset` 与关键字过滤 `q`（匹配作品名或创建者名）；采用 `LIMIT limit + 1 OFFSET offset` 免额外 `COUNT(*)` 计算 `hasMore`，返回 `{ projects, page, limit, hasMore }`（完全兼容只读取 `data.projects` 的存量 Android APK 客户端）。非摘要模式下将 `continuations` 与 `continuation_revisions` 子查询严格收敛至 `WHERE project_id IN (...)` 当前页作品集合。
  - `wf.html` & `wf.js`：在 `#projectsPanel` 新增 `#loadMoreProjectsBtn`（有下一页时自动展示），新增 `loadMoreProjects()` 按页（每页 `50` 条摘要）追加作品；同时改进 `loadProjectDetail(projectId)` 支持直接打开不在首页摘要缓存中的深链/通知关联作品。
- **前端大页面静态资源抽离**：
  - `wf.html`（7325 行 / 285 KB → **417 行 / 20 KB**）：抽离出 `wf.css`（2011 行 / 43 KB）与 `wf.js`（4939 行 / 190 KB），严格保持原有样式层叠顺序与底部脚本执行时机。
  - `worldbook.html`（1985 行 / 65 KB → **320 行 / 14 KB**）：抽离出 `worldbook.css`（833 行 / 13 KB）与 `worldbook.js`（831 行 / 30 KB）。
- **后端 `wf-app.js` 模块化拆分**（对外导出的 `createApp({ db, aiProvider, corsOrigin, siteRoot })` 签名 100% 不变）：
  - `aliyun-backend/wf-shared.js`（583 行）：集中存放所有业务长度上限常量、状态枚举字典、北京时间格式化、参数校验、`asyncHandler` 等无状态纯函数。
  - `aliyun-backend/wf-app.js`（7088 行 → **2892 行**）：聚焦 Express 中间件（安全头、CORS + 跨站写 `Origin` 强校验、Cookie/Session 鉴权）、领域数据服务与事务（`claimProjectTx`、`continueProjectTx`、`reviseContinuationTx`）及子路由装配。
  - `aliyun-backend/routes/`（6 个领域路由模块）：
    1. `auth-assistant.js`（261 行）：`/wf/api/health`、全站 AI 助手 `/assistant/*`、注册/登录/登出/当前用户 `/auth/*`、工作台 `/creator/workspace`、`/flow/summary`。
    2. `community.js`（618 行）：创作者名片、发现、共创招募、追更、动态流、关注及作品回响 `/projects/:id/feedback/*`。
    3. `worldbooks.js`（574 行）：新建小说项目、AI 开篇草稿、开篇自动草稿及世界书/公开世界书全套接口。
    4. `paca.js`（319 行）：独立承载 `/wf/api/paca/*` 全部接口（便于后续单独升级 PACA）。
    5. `projects-collaboration.js`（1798 行）：项目列表（含分页）、项目详情、段落修订及协作室（创作方向、共同大纲、讨论、评审、任务、招募与团队）。
    6. `writing-admin.js`（603 行）：写作上下文、AI 交接单、续写草稿、执笔锁领取/续写/完结/重开/删除、消息中心 `/messages/*` 与管理员台 `/admin/*`。
- **工具链与回归测试同步**：
  - `scripts/check-syntax.js`：纳入 `aliyun-backend/routes` 目录（现共检查 **36 个 JS 文件 + 1 个 HTML 内联脚本**）。
  - `scripts/smoke-test.js`：新增 `/wf/api/projects?summary=1&limit=1&page=1/2` 分页与非法 `limit=0`（`400`）回归断言。
  - `README.md`：更新前后端文件目录结构说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - `GET /wf/api/projects`：向后兼容原有 `projects` 数组字段，新增返回 `page`、`limit`、`hasMore` 字段；新增支持可选查询参数 `page`、`limit`（`1..200`）、`offset`、`q`。SQLite 表结构无变更。
- **前端静态资源缓存号 (`?v=`)**：
  - `wf.html`：首次引入 `./wf.css?v=1` 与 `./wf.js?v=1`（后续修改 `wf.css` 或 `wf.js` 时务必递增 `wf.html` 中的 `?v=`！）。
  - `worldbook.html`：首次引入 `./worldbook.css?v=1` 与 `./worldbook.js?v=1`（后续修改 `worldbook.css` 或 `worldbook.js` 时务必递增 `worldbook.html` 中的 `?v=`！）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已实测 `getSiteKnowledge()` 扫描正常（原逻辑本来就会剥离 `<style>` 与 `<script>`，抽离外部资源后提取出的可见按钮、标题、提示词完全一致）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run check`：通过（`Syntax check passed (36 JS files, 1 inline HTML scripts).`）
  - `npm test`：通过（`smoke test passed` + `city model cache test passed` + `trade smoke test passed`）
  - `git status --porcelain paca.html`：确认 `paca.html` 零改动。
- **Git 状态**：基准提交 `a19aad4`（已合并纳入本地 `git commit`，未执行 `git push`）。
- **线上部署状态**：`deployed-aliyun`（已同步至阿里云 `39.97.40.93:/var/www/wanderingfiction`，`wanderingfiction.production.nginx.conf` 已保留 `include /etc/nginx/snippets/duo-table.conf;` 并完成 `nginx reload` 与 `pm2 reload`）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **静态缓存破坏纪律**：`wf.css`、`wf.js`、`worldbook.css`、`worldbook.js` 现已受线上 Nginx 7 天缓存规则管辖！今后每次修改这四个文件，**必须**同步递增 `wf.html` 或 `worldbook.html` 对应 `<link>` / `<script>` 标签上的 `?v=` 参数。
- **部署阿里云必传新增文件/目录**：首次将本批改动发布到 `/var/www/wanderingfiction` 时，务必确保新增的根目录静态文件（`site-config.js`、`wf.css`、`wf.js`、`worldbook.css`、`worldbook.js`）、`trade/config.js` 以及后端新增的 `aliyun-backend/wf-shared.js` 和 `aliyun-backend/routes/` 整个目录完整同步，随后 `pm2 reload` 后端进程并 `nginx -t && systemctl reload nginx`。
- **PACA 独立演进入口**：后续用户准备改进 PACA 时，前端集中在 `paca.html`（届时可顺手拆出 `paca.css`/`paca.js` 并接入 `site-config.js`），后端路由已独立隔离在 `aliyun-backend/routes/paca.js`。
