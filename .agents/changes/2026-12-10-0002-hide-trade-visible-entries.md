---
timestamp: "2026-12-10 00:02:49 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "11d3427"
summary: "移除全站顶部导航与页脚中的 A 股模拟盘可见入口，保留 /trade/ 直达访问并新增防回归冒烟断言"
files_changed:
  - "README.md"
  - "index.html"
  - "life.html"
  - "scripts/smoke-test.js"
  - "trade/index.html"
  - "trade/reports.html"
  - "wf.html"
  - "worldbook.html"
---

# 移除全站顶部导航与页脚中的 A 股模拟盘可见入口，保留 /trade/ 直达访问并新增防回归冒烟断言

## 1. 变更背景与目标 (Why)

用户要求「把a股模拟盘的页面不在网站中可见入口」。在 2026-12-08 的全站导航一致化改造中，四张主页面顶部导航与两张主页面页脚加入了 `A 股模拟盘`（`trade/`）入口链接。本轮将全站可见导航与页脚中的 A 股模拟盘入口全部移除，同时完整保留 `trade/` 页面与 `/trade/api/*` 后端服务（仍可通过 URL 直达访问，且保持 `<meta name="robots" content="noindex, nofollow">`）。

## 2. 核心改动定位 (Where & What)

- `index.html`：从顶部 `<nav class="home-nav" aria-label="主导航">` 中移除 `<a href="trade/">A 股模拟盘</a>`，主导航保留「流浪小说 / 流浪世界书 / 人生进度条」。
- `wf.html`：从顶部 `<nav class="home-nav" aria-label="主导航">` 中移除 `<a href="trade/">A 股模拟盘</a>`。
- `worldbook.html`：从顶部 `<nav class="home-nav" aria-label="主导航">` 移除 `<a href="trade/">A 股模拟盘</a>`，从页脚 `<div class="site-footer-links">` 移除 `<a href="trade/">前往 A 股模拟盘</a>`。
- `life.html`：从顶部 `<nav class="home-nav" aria-label="主导航">` 移除 `<a href="trade/">A 股模拟盘</a>`，从页脚 `<div class="site-footer-links">` 移除 `<a href="trade/">前往 A 股模拟盘</a>`。
- `trade/index.html`：从 `<nav class="home-nav trade-nav" aria-label="主导航">` 中移除 `<a href="./" aria-current="page">A 股模拟盘</a>`，使其主站导航栏与全站一致（3 项）；页面自身的 `.identity` 标题与 `日志与简报` 入口不变。
- `trade/reports.html`：从 `<nav class="home-nav trade-nav" aria-label="主导航">` 中移除 `<a href="./" aria-current="page">A 股模拟盘</a>`；页面自身的 `.identity` 标题与 `返回交易` 入口不变。
- `scripts/smoke-test.js`：在 `mainPages`（`index.html` / `wf.html` / `worldbook.html` / `life.html`）检查中新增防回归断言（禁止 `href` 指向 `trade/` 或出现「A 股模拟盘」文案）；新增 `getSiteKnowledge(siteRoot, { forceRefresh: true })` 断言确认 AI 助手扫描知识不含 `A 股模拟盘` 或 `-> trade/`；在 `trade/index.html` 与 `trade/reports.html` 检查中新增 `noindex, nofollow` 与 `.trade-nav` 不列出「A 股模拟盘」的断言。
- `README.md`：更新 `trade/` 条目说明，注明「仅直达访问，不在主站展示可见入口」。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无。后端 `/trade/api/*` 路由、数据表与模拟盘前端功能均保持不变，仍支持通过 `/trade/` 与 `/trade/reports.html` 直达使用。
- **前端静态资源缓存号 (`?v=`)**：不涉及。本轮仅修改 HTML、测试脚本与 README，未改动任何 `.css` / `.js` 静态资源；线上 Nginx 对 `.html` 配置为 `Cache-Control: no-cache`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：`CORE_GUIDE` 原本仅介绍三大主站功能（流浪小说、流浪世界书、人生进度条），无需改动；四张主页面移除 `trade/` 链接后，`getSiteKnowledge()` 按文件大小与 `mtimeMs` 自动重建索引，不再收录「A 股模拟盘 -> trade/」，已由 `scripts/smoke-test.js` 断言验证。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check`：通过，无空白符问题。
  - `npm run check`：通过（52 JS files, 2 inline HTML scripts）。
  - `npm test`：全部 11 项测试通过（`smoke-test` / `paragraph-comments` / `paragraph-previews` / `writer-lock-timeout` / `life-progress` / `worldbook-canon` / `writing-awards` / `writing-guide` / `city-cache` / `trade` / `server-hardening`）。
- **Git 状态**：基准提交 `11d3427`，本次改动与交接文档已提交并推送至 `origin/main`（`47f07cf`），随后提交更新部署状态（未跟踪文件 `.workbuddy/` 与 `a-share-daily-review-20261208.html` 未纳入提交）。
- **线上部署状态**：`deployed-aliyun`。已按文件清单使用 `rsync -aR` 将 6 个 HTML 文件（`index.html`、`wf.html`、`worldbook.html`、`life.html`、`trade/index.html`、`trade/reports.html`）同步至 `39.97.40.93:/var/www/wanderingfiction/`，本地与远程 SHA-256 校验全部一致。
- **公网核对**：
  - `https://wanderingfiction.xyz/`、`wf.html`、`worldbook.html`、`life.html` 均返回 `200`，均不含 `trade/` 链接与「A 股模拟盘」文案。
  - `https://wanderingfiction.xyz/trade/` 与 `trade/reports.html` 仍返回 `200`（直达访问正常），保留 `noindex, nofollow`，且 `.trade-nav` 不再列出「A 股模拟盘」。
  - `https://api.wanderingfiction.xyz/wf/api/assistant/status` 返回 `200`（`knowledgeVersion: ccb394c7838a0261`，`pageCount: 4`）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **不要重新把 `trade/` 加回主站导航或页脚**：`scripts/smoke-test.js` 已加防回归断言，任何主页面（`index.html` / `wf.html` / `worldbook.html` / `life.html`）出现 `trade/` 链接或「A 股模拟盘」文案都会直接导致测试失败。
- **保留 `/trade/` 直达可用与防收录**：`trade/index.html` 与 `trade/reports.html` 必须保留 `<meta name="robots" content="noindex, nofollow">`，后端 `/trade/api/*` 与 `scripts/test-trade.js` 继续正常维护。
- **工作区未跟踪文件**：`.workbuddy/` 与 `a-share-daily-review-20261208.html` 为工作区原有未跟踪文件，不得纳入提交或同步至生产服务器。
