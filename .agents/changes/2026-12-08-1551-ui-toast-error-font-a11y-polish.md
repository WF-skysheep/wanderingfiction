---
timestamp: "2026-12-08 15:51:08 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "1792bb1"
summary: "修复提示条被 AI 助手悬浮按钮遮挡、原始英文报错直出与 Windows 衬线回退，并补齐元信息、跳转链接、main 地标与手机端触控目标"
files_changed:
  - "index.html"
  - "paca.html"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-reference.js"
  - "site-ui.css"
  - "site-writing.css"
  - "trade/index.html"
  - "trade/reports.css"
  - "trade/reports.html"
  - "trade/trade.css"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.css"
  - "worldbook.html"
  - "worldbook.js"
---

# 修复提示条被 AI 助手悬浮按钮遮挡、原始英文报错直出与 Windows 衬线回退，并补齐元信息、跳转链接、main 地标与手机端触控目标

## 1. 变更背景与目标 (Why)

全站 UI 体检（静态分析 + 无头 Chrome/CDP 三视口实测）发现三类真实缺陷与一批低风险细节问题。用户确认本轮范围为「P0 三项 + 低风险 P2 细节」，并明确 Windows 字体只补系统回退栈、不自托管字体文件；设计令牌统一、导航重构、模态框统一等结构性改动本轮不做。

1. **提示条被遮挡**：`.toast` 固定在右下角 `right:16px; bottom:16px`，与 `.wfai-root`（AI 助手悬浮按钮，`z-index: 2147483000`）位置重叠，提示内容被按钮盖住。
2. **原始英文报错直出**：`toast(error.message, true)` 在断网或解析失败时把浏览器原始报错（`Failed to fetch` 等）直接展示给用户。
3. **Windows 衬线退化**：衬线字体栈只有 `Songti SC / Noto Serif SC / STSong / Georgia`，Windows 默认无这些中文字体且 Georgia 无中文字形，标题落回系统黑体，全站「活字」层级消失。
4. **细节**：4 个主页面缺 `description` / `theme-color` / `og:*`；无跳转正文链接；`wf.html` 缺 `main` 地标；手机端导航与 `trade/` 控件触控目标小于 44px；`site-ui.css` 存在从不渲染的背景伪元素死代码。

## 2. 核心改动定位 (Where & What)

- `wf.css` → `.toast`：由右下角改为底部居中（`left: 50%` + `transform: translate(-50%, …)`、`width: max-content`、`max-width: min(420px, calc(100vw - 32px))`、`text-align: center`）；新增 `@media (max-width: 660px)` 将 `bottom` 抬到 `calc(84px + env(safe-area-inset-bottom))`，避开悬浮按钮。
- `worldbook.css` → `.toast`：基础规则同样改为底部居中；删除已被基础规则取代的 `.writing-page .toast` 覆盖与 `@media (max-width: 620px)` 块，改为统一的 660px 上移规则。
- `paca.html` 内联 `.toast`：同上（底部居中 + 660px 上移）。
- `wf.js` / `worldbook.js` / `paca.html`：新增顶层 `userErrorMessage(error)`——`AbortError` → 「请求已取消」；`failed to fetch / networkerror / load failed` 等 → 「网络连接失败，请检查网络后重试」；超时 → 「请求超时，请稍后重试」；JSON 解析失败 → 「服务器返回数据异常，请稍后重试」；`HTTP <状态码>` → 「请求失败（HTTP …）」；其余（含后端返回的中文 `data.error`）原样返回。所有用户可见的 `error.message` 均改为 `userErrorMessage(error)`（`wf.js` 64 处、`worldbook.js` 20 处、`paca.html` 12 处引用）。
- 字体栈（共 10 处）：`site-writing.css` 的 `--home-serif`、`site-ui.css` 标题规则、`wf.css` 6 处、`trade/trade.css`、`trade/reports.css`，在 `Georgia` 之后补 `"Source Han Serif SC", "Noto Serif CJK SC", "SimSun", "NSimSun"`。顺序保证 macOS 渲染不变、Latin 仍取 Georgia、Windows 中文落到 SimSun。
- `site-ui.css`：删除 `body[data-wf-page]::before` 两处死代码（实测 computed `content: none`，伪元素从不生成，页面背景实为 body 的 radial-gradient）；新增 `.skip-link`（默认 `translateY(-200%)`，`:focus` 归位）。
- `index.html` / `wf.html` / `worldbook.html` / `paca.html`：`<title>` 改为中文可读标题；补 `meta[name=description]`、`meta[name=theme-color]="#090a0d"`、`og:type/title/description`；body 首部插入 `<a class="skip-link" href="#main">跳到正文</a>`；`main` 加 `id="main"`（`wf.html` 的 `div.wrap` 改为 `main.wrap`）。
- `site-writing.css`：660px 断点内新增 `.home-nav a, .home-return { min-height: 44px }`。
- `trade/trade.css`：文件末尾新增 `@media (max-width: 660px)` 块，把 `.mode-switch button`、`.top-button`、`.research-link`、`.search-form`、`.tabs button`、`.quiet-button`、`#jump-search`、`#watch-toggle`、`.side-switch button`、订单表单控件、`.size-buttons button`、`.trade-button` 提到 ≥44px；`.watch-columns button` 用 `::after { inset: -7px -2px }` 透明扩展热区；`.watch-tabs button, .chart-bar .tabs button` 加 `padding-inline: 8px`。
- `scripts/test-continuation-ui.js` / `scripts/test-relay-reference.js`：同步缓存号断言（`wf.css?v=17`、`wf.js?v=19`、`site-writing.css?v=20261208-ui2`）。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无。未改动后端、数据库、Cookie 或 `localStorage` 键名。
- **前端静态资源缓存号 (`?v=`)**：`site-ui.css` 与 `site-writing.css` → `?v=20261208-ui2`（4 个主页面）；`wf.css` 16→17；`wf.js` 18→19；`worldbook.css` 7→8；`worldbook.js` 7→8；`trade.css` 3→4（`trade/index.html`、`trade/reports.html`）；`reports.css` 2→3。`paca.html` 内联样式与 HTML 走 Nginx `no-cache`，无需缓存号。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及（无用户可见功能入口或业务流程变化）。
- **新增 DOM / 脚本契约**：新增 `.skip-link` 与 `main#main`；`userErrorMessage` 是三个脚本各自的顶层声明（`const`，非 `window` 属性），自动化测试需在同一脚本作用域内调用。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run check`：通过（49 JS files, 1 inline HTML scripts）。
  - `npm test`：全部通过。
  - 无头 Chrome UI 回归：`test-continuation-ui`（360px / 1280px）、`test-relay-reference`（360px / 1280px）、`test-collaboration-room`（360px / 1280px）全部通过。
  - CDP 设备模拟审计（390px / 1440px，5 个页面）：横向溢出 0；`description` / `theme-color` / `og:title` 齐全；`main` 地标 1 个；跳转链接聚焦后可见；提示条与 `.wfai-launcher` 矩形无重叠；`userErrorMessage(new TypeError('Failed to fetch'))` 返回「网络连接失败，请检查网络后重试」；`trade/` 390px 下低于 44px 的控件由 27 个降为 7 个（剩余为已用 `::after` 扩展热区的排序按钮与宽度不足的页签）。
  - `site-ui.css` 体积 4994 字节（满足 `< 8 KB` 断言）。
- **登录态验收（2026-12-08 16:05-16:12，真实账号）**：通过站内注册创建专属临时账号 `ui-verify-mxeeq4n4`（普通用户），在无头 Chrome + CDP 下完成：
  - 登录后 `wf.html` / `worldbook.html` / `paca.html` 在 390px 与 1440px 均无横向溢出；提示条与 `.wfai-launcher` 无重叠；跳转链接聚焦可见；`main` 地标存在。
  - 真实断网（CDP `Network.emulateNetworkConditions` offline）触发 `Failed to fetch`，提示条显示「网络连接失败，请检查网络后重试」。
  - 临时作品（含 1 段开篇）、临时世界书、临时 PACA 任务均通过站内正常流程创建并删除；删除后页面回读与数据库只读核对均为 0 残留（`projects` / `continuations` / `worldbooks` / `paragraph_comments` / `messages` 均为 0 行，全库无「UI验收」字样记录）。
  - 退出登录后回到匿名态（`whoami` 显示「未登录」）。
  - 账号清理（经用户确认）：站点无自助注销接口，已对该临时账号执行**软删除**——`users.deleted_at = '2026-12-08 16:13:54'`（北京时间，与站内 `nowIso()` 同格式）并删除其 2 条会话。验证：删除前该会话 `GET /wf/api/auth/me` 返回 `loggedIn: true`，删除后同一会话返回 `loggedIn: false`；`POST /wf/api/auth/login` 返回 401；`/wf/api/health` 返回 200。站内登录查询、会话校验与管理员用户列表均按 `deleted_at IS NULL` 过滤，因此该账号已不可登录且不再出现在管理员列表；如需恢复，把该行 `deleted_at` 置空即可。本轮生产库写入共两次：重置该账号密码、软删除。
- **未验证**：协作室、沉浸阅读器、世界书编辑器等深层登录态界面未逐项回归；Windows 与安卓真机的字体回退与触控手感未实测。
- **线上实测（匿名态）**：`https://wanderingfiction.xyz/`、`wf.html`、`worldbook.html`、`paca.html`、`trade/`、`trade/reports.html` 均返回 `200`；新版 `?v=` 资源全部 `200`；`https://api.wanderingfiction.xyz/wf/api/health` 返回 `200`，`pm2` 中 `wanderingfiction-api` 在线；无头 Chrome + CDP 对线上 5 个页面在 390px / 1440px 实测：横向溢出 0、提示条与 `.wfai-launcher` 无重叠、跳转链接聚焦可见、`description` / `theme-color` 齐全、`main` 地标 1 个、`userErrorMessage(new TypeError('Failed to fetch'))` 返回中文提示、`whoami` 正常显示「未登录」。
- **Git 状态**：基准提交 `1792bb1`；本轮改动提交为 `6d5f22a`，已推送至 `origin/main`。
- **线上部署状态**：`deployed-aliyun`（14 个静态文件已同步至 `39.97.40.93:/var/www/wanderingfiction`，远程 SHA-256 与本地全部一致；发布前原文件备份位于服务器 `~/wf-ui-20261208-155218/old/`；未修改后端与 Nginx 配置）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- `site-ui.css` 必须保持 `< 8 KB`（`scripts/smoke-test.js` 断言）；本轮删除死代码后为 4994 字节。
- 提示条位置契约：`.toast` 现在是底部居中、手机端 `bottom: 84px`；不要再改回右下角，也不要下调 `.wfai-root` 的 `z-index`（2147483000），否则会重新出现遮挡。
- 新增 catch 分支请走 `userErrorMessage(error)` 而不是 `error.message`；该函数只映射浏览器/网络类原始报错，后端返回的中文 `data.error` 会原样透出，不要在此处加业务文案。
- 字体栈顺序不可调换：Windows 中文衬线必须排在 `Georgia` 之后，否则 Latin 字符会落到 SimSun。
- `wf.css` 既有断言保持不变（`#projectBriefList` 不内滚、`.comment-preview-item` 两行截断、`.reply-disclosure`/`.root-disclosure` 高度 ≥28px 且字号 ≤13px、`.relay-layout` 720px 断点）；改 `wf.css?v=` 时须同步 `scripts/test-continuation-ui.js`，改 `site-writing.css?v=` 时须同步 `scripts/test-relay-reference.js`。
- 本轮明确未做（用户排除）：设计令牌统一（`--wf-ui-*` 与 `--home-*` 并存、`paca.html` 内联 `:root` 副本）、断点收敛到三档、`wf.css` 24 处 `!important`、导航重构（去掉「返回主页」、加入登录态入口）、模态框统一为原生 `<dialog>`、`trade/` 接入主站导航、gzip/brotli 与背景图 WebP 化、朱砂色作文字色的对比度预防（当前仅用于边框，尚未违规）。
- 工作区存在与本轮无关的未跟踪文件 `.workbuddy/` 与 `a-share-daily-review-20261208.html`，未纳入提交。
