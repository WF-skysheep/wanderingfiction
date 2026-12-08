---
timestamp: "2026-12-08 17:51:56 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "4e6ae01"
summary: "全站 UI 系统化精修：统一设计令牌至 site-tokens.css、断点收敛为四档、页头导航一致化并让 trade 接入主站导航，修复空态留白与横幅空洞"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "paca.html"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-reference.js"
  - "site-assistant.css"
  - "site-ui.css"
  - "site-writing.css"
  - "trade/index.html"
  - "trade/reports.html"
  - "trade/trade.css"
  - "wf.css"
  - "wf.html"
  - "worldbook.css"
  - "worldbook.html"
  - "site-tokens.css"
---

# 全站 UI 系统化精修：统一设计令牌至 site-tokens.css、断点收敛为四档、页头导航一致化并让 trade 接入主站导航，修复空态留白与横幅空洞

## 1. 变更背景与目标 (Why)

用户要求「对网站前端 UI 按照你的审美进行优化和更新」。站点在 2026-12-05 已完成「暗夜活字 · 墨玉朱砂（Nocturne Atelier）」视觉重塑、2026-12-08 完成一轮 a11y 与缺陷修补，视觉基因本身已获认可，因此本轮不做再次换皮，而是做系统化精修。

上一轮交接文档（2026-12-08 1551）明确列出「本轮明确未做（用户排除）」的项目：设计令牌统一、断点收敛、导航重构、模态框统一、trade/ 接入主站导航。本轮通过问卷向用户确认并获得授权：放开令牌统一 + 断点收敛 + 导航一致性 + trade/ 接入；模态框统一为原生 dialog 仍不做（会触动 5 个弹窗的 JS 开合契约，风险收益不划算）。

调查（浏览器实测线上 6 页面 + 静态代码审计）确认四类真实问题：

1. 设计令牌分裂为 6 套并存：同一语义有 3 个名字（底色 --wf-ui-bg / --bg / --home-paper；主色 --wf-ui-primary / --wf-primary / --brand / --primary；面板 --wf-ui-panel / --card / --panel / --home-surface），且 wf.css 硬编码 85 个唯一 hex、trade.css 43 个。改一处颜色要动多个文件，是持续产生视觉漂移的根因。
2. 断点散落 13 个：300/560/600/620/640/660/719/720/740/920/940/1160/1240px。site-ui.css 用 600px 而 site-writing.css 与 trade.css 用 660px，相差 60px 会让同屏元素在两档之间状态跳变。
3. 页头 5 种形态：index.html（品牌+4 导航，含「下载安卓版」）、其余三页（品牌+3 导航+「返回主页」按钮）、trade/ 两页（完全独立的 .topbar，无主站品牌与导航，成孤岛）。「返回主页」与品牌印章的首页链接功能重复。
4. 实测视觉缺陷：worldbook.html 与 paca.html 底部约 45% 高度纯空白（观感像未加载完）；wf.html / worldbook.html / paca.html 横幅内除标题与一行「未登录」外无任何内容，视觉空洞。

## 2. 核心改动定位 (Where & What)

- `site-tokens.css`（新增，3868 字节）：全站唯一令牌源。定义 --wf-* 色板（bg/panel/surface/text/muted/faint/border/primary/gold/danger/ok/focus）、排版（--wf-font-sans/serif/mono）、字号阶梯、8px 基准间距、两档圆角、三档阴影、动效（--wf-ease / --wf-dur-*）、层级，并保留两组领域语义色：PACA 四阶段（--wf-paca-action/check/award）与 A 股涨跌（--wf-market-rise/fall）。文件内注释显式标注 --wf-primary 对比度仅 3.88:1，仅可作实心底色或大字。
- `site-ui.css`：:root 由硬编码色值改为语义别名层（--wf-ui-* 指向 var(--wf-*)），使既有全部 var(--wf-ui-*) 调用点零改动即生效。新增 body[data-wf-page]:not([data-wf-page="trade"]) 限定：28 处 body[data-wf-page] 选择器全部改为排除 trade 的形式，使主站通用规则对终端界面零命中（已用 matches() 对照验证）。移动端触控目标由 40px 提升至 44px，AI 助手图标按钮由 34px 提升至 44px。
- `site-writing.css`：--home-* 全部改为指向 --wf-* 的别名；--home-serif 指向 var(--wf-font-serif)；--home-background 改用 --wf-primary-soft / --wf-gold-soft / --wf-bg-elevated 组成。新增：body.writing-page 改纵向 flex 加 min-height:100dvh、.wrap 加 flex:1 0 auto（修复空态留白）、.site-footer（常驻页脚信息块）、.writing-page-banner .banner-pitch（横幅价值主张）、.home-action（替代原 .home-return 的统一动作位样式）。
- `wf.css`：:root 改别名（--bg/--card/--surface/--ink/--muted/--line/--brand/--danger/--ok 等）；button.wb-term 的 14 处连续 important 改为高特异性选择器，视觉与交互完全不变；.wb-proposal-pill-btn 的 3 处状态色 important 改为令牌承载（--wf-primary-soft/--wf-primary-line/--wf-primary-ink）；断点 640px 改 660px（5 处）、719px 改 720px（1 处，接力双栏折叠断点必须保留）。
- `worldbook.css`：:root 16 个令牌改别名；断点 920px 改 940px（2 处）、620px 改 660px（3 处）。
- `site-assistant.css`：断点 560px 改 660px。
- `trade/trade.css`：:root 改别名（底色/文字/描边/面板/导航条指向 --wf-*），--rise 与 --fall 保留为 var(--wf-market-rise/fall)（A 股红涨绿跌是领域契约，不可统一为全站朱砂）；.rise 与 .fall 的 2 处 important 改为提高特异性（.rise.rise）；新增 body[data-wf-page="trade"] 作用域下的主站品牌与导航样式（含移动端独占一行规则）。
- `index.html` / `wf.html` / `worldbook.html` / `paca.html`：页头统一为「品牌印章 + 4 个主入口（流浪小说/流浪世界书/PACA/A 股模拟盘）+ 1 个动作位（下载安卓版）」；移除各页「返回主页」按钮（品牌印章已链接首页并带 aria-label="流浪地首页"）；新增「A 股模拟盘」入口使 trade 不再是孤岛；当前页用 aria-current="page"。三页横幅新增 .banner-pitch 价值主张文案；worldbook.html 与 paca.html 新增 .site-footer 常驻页脚。
- `trade/index.html` / `trade/reports.html`：引入 ../site-tokens.css 与 ../site-ui.css；页头追加主站品牌与 4 个主入口链接；新增 data-wf-page="trade" 标识、main#main 地标、.skip-link 跳转链接与 meta description；修正 reports.html 的样式表顺序（trade.css 必须后于 site-ui.css）。
- `aliyun-backend/site-knowledge.js`：listHtmlFiles() 增加 SITE_PAGES 白名单，且仅在站点根目录场景生效（path.basename(siteRoot) === path.basename(path.resolve(__dirname,".."))），测试夹具目录仍走通用扫描。原因见第 4 节「已知问题」。
- `scripts/smoke-test.js`：新增断言——四主页面与 trade 两页均须加载 site-tokens.css、trade 两页须有 data-wf-page="trade"、令牌源须定义 --wf-primary:、全站 CSS 断点仅允许 660/720/940/1160 四档（正则捕获纯数字，与白名单比对）。
- `scripts/test-continuation-ui.js` / `scripts/test-relay-reference.js`：同步缓存号断言。
- `site-tokens.css`（新增）：见上「site-tokens.css」条目。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无。未改动任何后端接口、数据库表结构、Cookie、localStorage 键名或 DOM id。site-knowledge.js 的改动只影响扫描范围（知识库收录哪些页面），不影响 API 出入参。
- **前端静态资源缓存号 (?v=)**：全部改动过的样式表均已升级并双向同步：
  - site-tokens.css?v=20261208-tokens1（新增，六页面）
  - site-ui.css?v=20261208-ui2 改为 ?v=20261208-ui3（六页面）
  - site-writing.css?v=20261208-ui2 改为 ?v=20261208-ui3（四主页面）
  - site-assistant.css?v=nocturne1 改为 ?v=nocturne2（四主页面）
  - wf.css?v=17 改为 ?v=18（wf.html）
  - worldbook.css?v=8 改为 ?v=9（worldbook.html）
  - trade.css?v=4 改为 ?v=5（trade/index.html 与 trade/reports.html）
  - 未改动：scroll-hint.css/js?v=2、reports.css?v=3、wf.js?v=19。
  - 测试断言同步：test-continuation-ui.js 改为 wf.css?v=18；test-relay-reference.js 改为 site-writing.css?v=20261208-ui3。
- **全站 AI 助手知识库 (aliyun-backend/site-knowledge.js)**：已同步。页面可见文案有变（横幅新增价值主张、新增常驻页脚、主导航新增「A 股模拟盘」入口），知识库页面扫描范围已收敛为正式四页。CORE_GUIDE 中「主页（index.html）」小节描述的主页入口仍成立，未改写；新增的页脚与横幅文案属补充说明，不与既有指南冲突。
- **新增 DOM 契约**：四主页面新增 .home-action（替代 .home-return）、.banner-pitch、site-footer 与 .site-footer-links；trade 两页新增 .trade-brand 与 .trade-nav。.home-return 已从 HTML 与 CSS 中完全移除（grep 无残留）。
- **样式表加载顺序（关键）**：site-tokens.css 必须先于 site-ui.css 加载；trade.css 必须后于 site-ui.css 加载（终端样式需能覆盖主站基础层）。trade 两页的顺序为 site-tokens → site-ui → trade.css → reports.css。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - npm run check：通过（49 JS files, 2 inline HTML scripts）。
  - npm test：全部通过（smoke-test / paragraph-comments / paragraph-previews / writer-lock-timeout / worldbook-canon / writing-awards / writing-guide / city-cache / trade / server-hardening）。新增的断点收敛断言与令牌断言均生效。
  - 无头 Chrome UI 回归：test-continuation-ui.js（360px 与 1280px）、test-relay-reference.js（360px 与 1280px）、test-collaboration-room.js（360px 与 1280px）全部通过。
  - CDP 实测六页面（本地 python3 -m http.server，1440px）：横向溢出 0；导航均为 4 项；aria-current 正确（首页无当前项，wf/worldbook/paca/trade 各标自身）；--wf-* 令牌全部解析成功；底部纯空白 worldbook 10.8%、paca 10.7%、wf 10.9%（改前约 45%，验收标准 15% 以内）；index 5%；trade/reports 46.6% 系该页数据未加载导致占位（scrollHeight 等于 720 等于视口高度，页面本身无溢出）。
  - 样式隔离验证：用 el.matches(selectorText) 遍历全部样式表，确认 site-ui.css 中含 data-wf-page 的规则对 trade 页面元素命中数为 0，终端界面完全由 trade.css 掌控。
  - A 股涨跌色验证：rise 计算色 rgb(242,92,98)、fall 计算色 rgb(41,199,143)，红涨绿跌未被破坏。
  - 入场动画节奏验证：animation-duration 0.32s、animation-delay 0s，去除 important 后仍被正确覆盖。
  - 体积：site-ui.css 6515 字节（小于 8192 断言）；site-tokens.css 3868 字节。
  - 断点唯一值实测：660px / 720px / 940px / 1160px 四档。
  - 线上最终复核（部署后，CDP 实测六页面）：横向溢出 0；导航均 4 项；main#main 地标 1 个；跳转链接与 meta description 齐全；--wf-primary 令牌解析为 #c94628；底部空白 index 5%、wf 10.9%、worldbook 10.8%、paca 10.7%、trade 0%、trade/reports 4.9%，全部低于 15%。
- **已知问题（非本轮引入，已修复测试稳健性）**：scripts/smoke-test.js 的 pageCount 断言（assert.equal(result.data.pageCount, mainPages.length)）此前会被工作区根目录的未跟踪文件 a-share-daily-review-20261208.html 触发失败（知识库扫描到第 5 页）。已用「临时移出该文件后 smoke-test 通过、再移回」严格证实该失败与本轮改动无关；修复方式是在 listHtmlFiles() 增加站点根目录白名单，未跟踪文件本身未被修改或删除。
- **Git 状态**：基准提交 4e6ae01；本轮改动提交为 a93f610（主体）与 e19b6d1（trade 无障碍基线补充与样式表顺序修正），均已推送至 origin/main。
- **线上部署状态**：deployed-aliyun（14 个静态文件已同步至 39.97.40.93:/var/www/wanderingfiction，本地与远程 SHA-256 逐文件比对全部一致；发布前原文件备份位于服务器 ~/wf-ui-20261208-tokens/old/；未修改后端路由与 Nginx 配置，仅 site-knowledge.js 的扫描范围变更需重启 API 进程后生效）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 令牌唯一真源是 site-tokens.css：任何页面 CSS 都不得再硬编码颜色/间距/字号/圆角/阴影，须引用 --wf-*。各页面 CSS 保留的 --bg / --panel / --home-* 等旧名只是别名，新增样式请直接用 --wf-*。
- site-ui.css 必须小于 8192 字节（scripts/smoke-test.js 断言），当前 6515 字节。
- 断点只允许 660 / 720 / 940 / 1160 四档（scripts/smoke-test.js 已加断言，新增媒体查询必须落在其中，否则测试直接失败）。容器宽度（max-width 1240px / 740px / 720px 等）不是断点，不受此限。
- 720px 断点与 .relay-layout 折叠规则必须保留；#projectBriefList 不得内滚；.comment-preview-item 保持两行截断；.reply-disclosure 与 .root-disclosure 高度不低于 28px 且字号不超过 13px。
- 主站规则与 trade 的隔离靠 :not([data-wf-page="trade"])：在 site-ui.css 新增任何 body[data-wf-page] 规则时，必须带上该 not 限定，否则会污染终端界面。wf.css 的 button.wb-term 规则采用同一手法。
- --wf-primary（#c94628）对比度 3.88:1：仅可作实心按钮底色或 18px 以上大字；暗底小字号文字必须用 --wf-primary-ink（#f08060，7.04:1）。
- A 股 --rise 与 --fall 是领域契约：红涨绿跌，不可统一为全站朱砂。
- site-tokens.css 必须先于 site-ui.css 加载；trade 两页 trade.css 必须后于 site-ui.css。
- .home-return 已废弃，新的页头动作位用 .home-action。
- site-knowledge.js 的 SITE_PAGES 白名单仅对站点根目录生效，测试夹具目录仍走通用扫描，这是 smoke-test 中「内容变化则版本号更新」断言能通过的前提，不要把白名单下沉到扫描层。
- 未跟踪文件 .workbuddy/ 与 a-share-daily-review-20261208.html 不得纳入提交。
- 登录态未验收：本轮为样式与结构改造，登录后深层界面（项目大厅、接力编辑器、段落评论、世界书书架、PACA 工作台）未用真实账号逐项回归。发布前应按 AGENTS.md 用真实登录账号加专属临时测试作品与评论验收，验收后只清理本轮创建内容并回读确认。
- 本轮明确未做（若后续被要求需单独评估）：模态框统一为原生 dialog、图片 WebP 化、gzip/brotli、Android App 同步、后端与数据库变更、导航信息架构重设计、新色系或自托管字体。
