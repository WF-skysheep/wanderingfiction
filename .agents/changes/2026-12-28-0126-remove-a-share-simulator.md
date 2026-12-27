---
timestamp: "2026-12-28 01:26:38 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "0ce05c2"
summary: "彻底移除 A 股模拟盘、日志与简报页面、交易接口和后台定时任务，保留历史数据"
files_changed:
  - "README.md"
  - "aliyun-backend/server.js"
  - "aliyun-backend/trade-app.js"
  - "aliyun-backend/trade-engine.js"
  - "aliyun-backend/trade-journal.js"
  - "aliyun-backend/trade-market.js"
  - "aliyun-backend/trade-news.js"
  - "aliyun-backend/trade-reports.js"
  - "index.html"
  - "life.html"
  - "package.json"
  - "practice.html"
  - "scripts/check-syntax.js"
  - "scripts/smoke-test.js"
  - "scripts/test-city-cache.js"
  - "scripts/test-server-hardening.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-trade.js"
  - "site-motion.css"
  - "site-tokens.css"
  - "site-ui.css"
  - "trade/chart.js"
  - "trade/config.js"
  - "trade/index.html"
  - "trade/reports.css"
  - "trade/reports.html"
  - "trade/reports.js"
  - "trade/trade.css"
  - "trade/trade.js"
  - "wf.html"
  - "worldbook.html"
---

# 彻底移除 A 股模拟盘、日志与简报页面、交易接口和后台定时任务，保留历史数据

## 1. 变更背景与目标 (Why)

用户要求从网站彻底去除 A 股模拟页面。此前只移除了导航链接，线上模拟盘、简报页及简报接口仍可直接访问。此次同时退役独立页面、后端服务和定时任务，保留历史数据。

## 2. 核心改动定位 (Where & What)

- 删除整个 `trade/` 目录，包括 `index.html`、`reports.html`、两份样式及交易、图表、配置与简报脚本。删除 `README.md` 的子站条目。
- 移除 `aliyun-backend/server.js` 的 `createTradeRouter` 引用、`/trade/api` 挂载和 `gracefulShutdown` 中对应的停止逻辑。删除 `aliyun-backend/trade-{app,engine,market,news,journal,reports}.js`，取消行情轮询、撮合、新闻抓取、简报与复盘调度。
- `site-ui.css` 用 `:root body[data-wf-page]` 保持原有选择器权重。`site-motion.css` 去掉模拟盘及简报专用选择器，`site-tokens.css` 去掉涨跌颜色变量。
- `package.json`、`scripts/check-syntax.js`、`scripts/test-server-hardening.js`、`scripts/test-site-ui.js` 移除子站测试依赖，删除 `scripts/test-trade.js`。`scripts/smoke-test.js` 检查目录不存在、五页没有旧链接且样式版本一致。`scripts/test-city-cache.js` 通过真实服务入口验证简报、账户与下单路径均为 404。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 原 `/trade/` 全部静态内容与 `/trade/api/*` 的 5 个 GET、8 个 POST 接口下线。主站 API、登录、Cookie 和环境变量不变。
- 未执行删表或数据清理。已有 `trade_sim_accounts`、`trade_journal_days`、`trade_market_briefs` 留在原库，应用停止读写。新库不建这些表。原浏览器 `wf-trade:*` 键不再使用，未清空。
- `index.html`、`wf.html`、`practice.html`、`life.html`、`worldbook.html` 同步升级 `site-tokens.css`、`site-ui.css`、`site-motion.css` 至 `?v=20261228-main1`。
- `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 原本未收录模拟盘，保持不变。冒烟检查确认助手仍索引四张主页面且不含该入口。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff HEAD --check`、`npm run check`（63 个 JS 文件、2 段内联脚本）、`npm test`（14 组）、`npm run test:ui`（6 组）全部通过。
- 隔离空库启动 `server.js`，逐一核对 13 个原接口均返回 404，未创建 `trade_*` 表或索引，正常退出。
- `deployed-aliyun`。代码提交 `99cda74` 已先推送 GitHub 并核对 `origin/main`，再将该提交中的 16 个修改文件发至 `39.97.40.93:/var/www/wanderingfiction`，移出 15 个退役文件并重载 PM2 的 `wanderingfiction-api`。原进程已退出，新进程健康。上线前核实服务器文件来源，旧 README 和后端回归脚本分别对应 `381a1ad` 与 `156af3a`，原服务器无 `scripts/test-site-ui.js`。上线后 SHA-256 全部匹配，`trade/` 和退役文件均已移出站点。回滚文件存于 `/home/tianyang/backups/wf-retire-99cda74.KecDQJFY/before`，无数据库副本。
- 公网 40 项核对全部通过。原 `/trade`、`/trade/`、两个 HTML、六个带版本的 JS/CSS、www 旧址及 `api.wanderingfiction.xyz/trade/api/` 下原 13 个接口均为 404。首页、五个主站页面及旧 PACA 跳转页、三份新版 CSS 与 Git 一致。两处健康检查正常，助手索引仍为 4 页。发布前后只读核对三表行数一致，保留 81 条历史简报。
- Chrome 使用现有真实登录会话只读检查首页主导航、小说页和账号菜单，原模拟盘收藏地址显示 404。未操作作品或评论，未产生测试内容。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 2026-12-10 和 12-16 交接中保留模拟盘直达访问的要求已被本次指令取代。增量覆盖不会自动移除旧文件，发布时必须核实原目录及后端模块已退出线上目录，并重载 API。
- 不要把原有未跟踪的 `.workbuddy/` 或本地独立复盘 HTML 纳入网站或版本库。历史数据的删除需另行授权。
