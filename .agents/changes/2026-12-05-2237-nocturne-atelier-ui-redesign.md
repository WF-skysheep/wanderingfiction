---
timestamp: "2026-12-05 22:37:31 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "bdfad55"
summary: "全站视觉颠覆性重构为暗夜活字（Nocturne Atelier · 墨玉与朱砂）体系，交互与操作体感保持不变"
files_changed:
  - "index.html"
  - "paca.html"
  - "scripts/test-continuation-ui.js"
  - "site-assistant.css"
  - "site-ui.css"
  - "site-writing.css"
  - "trade/chart.js"
  - "trade/index.html"
  - "trade/reports.css"
  - "trade/reports.html"
  - "trade/trade.css"
  - "trade/trade.js"
  - "wf.css"
  - "wf.html"
  - "worldbook.css"
  - "worldbook.html"
---

# 全站视觉颠覆性重构为暗夜活字（Nocturne Atelier · 墨玉与朱砂）体系，交互与操作体感保持不变

## 1. 变更背景与目标 (Why)

按用户需求对整站网页 UI 进行颠覆性视觉重塑，同时严格保证所有交互逻辑、功能入口、响应断点与操作体感零改动；经用户审核 `ui/nocturne-atelier-redesign` 分支预览后，已合并至 `main`、推送至 GitHub 并部署至阿里云线上站点。

视觉方向从原有浅米色纸张 + 森林绿卡片全面翻转为 **Nocturne Atelier（暗夜活字 · 墨玉与朱砂）** 建筑出版美学：深松烟墨画布（`#090a0d` / `#111318` / `#171a21`）、宣纸白高对比正文（`#f2ece1`）、朱砂印泥主强调（`#c94628` 实心按钮 + `#f08060` 暗底高对比文字）、鎏金铜书脊与结构细线（`#cfa968`）、克制的 `3px–4px` 锐利建筑几何边角，以及暗调明暗对照（Chiaroscuro）重构《雅典学院》壁画氛围。

## 2. 核心改动定位 (Where & What)

- `site-ui.css`：切换 `color-scheme: dark` 与 `--wf-ui-*` 暗夜墨玉视觉令牌，统一锐利 `3px/4px` 圆角、高对比焦点环及 `::selection` 选中态；保持总体积为 `4901` 字节（满足 `< 8 KB` 断言）。
- `site-writing.css`：重写 `--home-*`、`body.writing-page`、`.home-header`（朱砂印章 `.home-brand-mark` 与细线下划线导航）、`.writing-page-banner`（暗调壁画画廊横幅）、`.entry-notices` 通知弹窗及 `.continuation-dialog` / `.focus-editor` 暗夜写作室样式；保留移动端 `school-of-athens-bg-mobile.jpg` 引用与无滚动接缝的 `min-height: 100vh; background-repeat: no-repeat`。
- `site-assistant.css`：将全站悬浮 `.wfai-launcher` 与 `.wfai-panel` 聊天面板同步重塑为暗夜朱砂印章与鎏金细边对话舱。
- `index.html`：重做 `.writing-banner` 为画廊级明暗对照首屏海报（`::before` 装饰刊头与朱砂左竖线、宣纸白主 CTA `.banner-primary` 悬停转朱砂），替换朱砂印章 SVG favicon 并升级静态样式缓存号；导航链接与结构完全不变。
- `wf.css` / `wf.html`：全面迁移项目大厅（`.project-brief` 朱砂左高亮条与 `.composer-invite` 朱砂开篇条）、正文校样排版（`.line` 鎏金竖线与高对比宋体正文）、行内折叠评论（`.paragraph-discussion` / `.continuation-comment`）、全部弹窗（协作室、创作者社区、消息中心、评论与修订弹窗）、接力续写双栏（`.relay-layout`）及暗夜沉浸阅读器（`.reader-mask` / `.reader-paper`）；严格保留大厅无内滚、两行评论截断、按钮命中区与 `720px` 续写参考响应规则。`wf.js` 零改动。
- `worldbook.css` / `worldbook.html`：重塑居中 `.shelf-nav` 分段开关、`.public-books .book-row` 鎏金书脊收藏卡片、个人书架左对齐（`justify-content: stretch`）与 4 标签编辑器、暗底阅读弹窗 `#publicReader` 及新建弹窗；`worldbook.js` 零改动。
- `paca.html`：重构 `<head>` 内联样式为暗夜精密计时仪风格（Plan 朱砂、Action 钴蓝、Check 玫红、Award 鎏金四色状态体系与深色原生日期控件），HTML 节点与内联 `<script>` 逻辑零改动。
- `trade/trade.css` / `trade/reports.css` / `trade/chart.js` / `trade/index.html` / `trade/reports.html` / `trade/trade.js`：将 A 股模拟盘与操盘简报统一重塑为暗夜墨玉量化终端（严格保留 A 股红涨 `#f25c62` 绿跌 `#29c78f` 习惯），同步 `trade/chart.js` Canvas 网格/坐标/分时金线/K 线配色、`meta[name="theme-color"]` 与短页无背景接缝修复；`trade/trade.js` 仅更新 `./chart.js?v=2` 导入版本号。
- `scripts/test-continuation-ui.js`：同步更新静态断言的 `wf.css` 缓存号（`wf.css?v=10` → `wf.css?v=11`）。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无。未改动任何后端代码、数据库表结构、Cookie、`localStorage` 键名或接口契约。
- **前端静态资源缓存号 (`?v=`)**：已全量同步升级所有改动资源的 `?v=` 参数：
  - `site-ui.css?v=20261205-nocturne1`（`index.html`、`wf.html`、`worldbook.html`、`paca.html`）
  - `site-writing.css?v=nocturne1`（`index.html`、`wf.html`、`worldbook.html`、`paca.html`）
  - `site-assistant.css?v=nocturne1`（`index.html`、`wf.html`、`worldbook.html`、`paca.html`）
  - `wf.css?v=11`（`wf.html`，同步更新 `scripts/test-continuation-ui.js`）
  - `worldbook.css?v=6`（`worldbook.html`）
  - `trade/trade.css?v=3`、`trade/trade.js?v=5`、`trade/chart.js?v=2`、`trade/reports.css?v=2`（`trade/index.html`、`trade/reports.html`、`trade/trade.js`）
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及（无可见功能入口、按钮文案或业务流程变化）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `wc -c site-ui.css`：`4901` 字节（满足 `< 8192` 字节限制）。
  - `git diff --check`：通过，无空白符异常。
  - `npm run check`：通过（44 JS files, 1 inline HTML scripts）。
  - `npm test`：全部 6 项测试通过（`smoke-test`、`test-paragraph-comments`、`test-paragraph-previews`、`test-writing-guide`、`test-city-cache`、`test-trade`）。
  - 无头 Chrome 真实浏览器 UI 回归测试全部通过：`test-collaboration-room.js`（360px & 1280px）、`test-relay-reference.js`（360px & 1280px）、`test-continuation-ui.js`（360px & 1280px）。
  - 本地无头 Chrome 逐页渲染截图目检：`index.html`（1440px & 390px）、`wf.html`、`worldbook.html`（公开书架 & 我的世界书）、`paca.html`、`trade/index.html`、`trade/reports.html` 均无溢流、无背景接缝、对比度清晰。
  - 线上公网核验：15 项部署文件对应的公网 HTTPS URL（含全部新版 `?v=` 静态资源）均返回 `200 OK` 且 SHA-256 与本地一致；`https://api.wanderingfiction.xyz/wf/api/health` 返回 `200 OK`；`pm2 list` 中 `wanderingfiction-api` 在线；无头 Chrome 对公网 `https://wanderingfiction.xyz/`、`worldbook.html`（公开书库实盘数据）与 `trade/`（真实行情分时金线与五档盘口）完成实机渲染目检，均清晰无异常。
  - 登录态线上验收说明：当前环境无可用真实登录账号会话，涉及登录态的线上页面（`wf.html` 登录后详情/协作室、`worldbook.html` 我的世界书、`paca.html` 登录后工作台）未在公网做登录态实测（未以匿名 401 或模拟会话替代），已由本地 360px/1280px 浏览器回归测试与本地预览渲染覆盖。
- **Git 状态**：基准提交 `bdfad55`，已在分支 `ui/nocturne-atelier-redesign`（`f043f71`）完成后合并至 `main`（`815a303`）并推送至 `origin/main`。
- **线上部署状态**：`deployed-aliyun`（已部署全部 15 个静态文件至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，远程 SHA-256 全部一致；发布前原文件备份位于服务器 `~/wf-nocturne-ui.LQVAJ9/old/`；未修改后端与 Nginx 配置）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **回滚路径**：如需回滚本次全站视觉升级，可从服务器备份目录 `~/wf-nocturne-ui.LQVAJ9/old/` 恢复全部 15 个静态文件，或切回合并前基线提交 `bdfad55`。
- **登录态线上复查**：由于发布环境无可用真实登录会话，建议用户使用自己的账号登录后抽查 `wf.html`、`worldbook.html#myWorldbooks` 与 `paca.html`。
- **核心约束不可破坏**：
  - `site-ui.css` 文件大小必须严格 `< 8 KB`（`scripts/smoke-test.js` 校验）。
  - `site-writing.css` 必须保留 `school-of-athens-bg-mobile.jpg` 引用，4 个主页面静态 HTML 不得引入 `<details>` 标签。
  - `wf.css` 中 `#projectBriefList` 不得重新引入内滚，`.comment-preview-item` 需保持两行截断，`.reply-disclosure`/`.root-disclosure` 需保持 `height >= 28px` 且 `fontSize <= 13px`，`.relay-layout` 需保持 `720px` 断点响应规则；变更 `wf.css?v=` 时须同步更新 `scripts/test-continuation-ui.js`。
  - `wf.js` 中 `toast()` 仍直接写内联背景色（`#7f1d1d` / `#1f2937`），已通过 `.toast` 边框与阴影确保暗底清晰可见。
