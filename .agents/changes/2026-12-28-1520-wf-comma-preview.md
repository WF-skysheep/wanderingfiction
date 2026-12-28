---
timestamp: "2026-12-28 15:20:32 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "cb5da49"
summary: "流浪小说整站朱砂逗号预览，接入书房、分区与本机独立体验库，未上线"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "comma-daily.css"
  - "comma-daily.js"
  - "comma-novel.css"
  - "comma-shell.css"
  - "comma-shell.js"
  - "docs/brand/covers/bowl.svg"
  - "docs/brand/covers/comb.svg"
  - "docs/brand/covers/door.svg"
  - "docs/brand/covers/note.svg"
  - "docs/brand/covers/place.svg"
  - "docs/brand/covers/rail.svg"
  - "home.css"
  - "home.js"
  - "index.html"
  - "life.html"
  - "practice.html"
  - "practice.js"
  - "scripts/check-syntax.js"
  - "scripts/comma-preview.js"
  - "scripts/comma-preview/seed.js"
  - "scripts/comma-preview/tools.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "site-config.js"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "打开整站预览.command"
---

# 流浪小说整站朱砂逗号预览，接入书房、分区与本机独立体验库，未上线


## 1. 变更背景与目标 (Why)

用户已经选定独立朱砂逗号、纸色和街头大字的视觉方向，要求在现有整站功能上试用，明确先不上线。工作树从 main 的 cb5da49 独立创建，分支为 codex/wf-comma-preview。沿用现有前端工作区、权限及业务路由，所有演示数据单独生成。保留原主工作树和此前的静态体验稿。

## 2. 核心改动定位 (Where & What)

- `index.html`、`home.css`、`home.js` 的 .front 和 turn() 实现《两碗饭》三笔与全文、触控翻页、键盘方向键、字号和段落标记。refreshPicks() 只在本机登录后查询接力广场，同步三篇可接笔作品的可见性。三个首页摘要保留原有 site-notices 逻辑。
- `comma-shell.css`、`comma-shell.js` 在五个页面统一 .home-header、.cf-comma、工具和弹层。showView() 区分我的书房与全部入口，showList() 分草稿、读过、追更和我写的。updateDesk() 检查账号与响应序号。工作区内分区切换仍由原生标签处理，避免丢失输入。小屏先打开 .cf-jump 再进入书房。归档入口限本机已登录用户。
- `wf.html`、`wf.js`、`comma-novel.css` 整合作品大厅、接力、互动、阅读、开篇、协作、账号和管理台。consumeStoryEntry() 在通过会话门禁后消费一次性参数。阅读器使用 pinReaderParagraph()、placeReaderComma() 和 rememberShelfBook()。编辑器的 .write-comma 在聚焦后由插入光标接替。
- `docs/brand/covers/` 里的 rail、door、note、bowl、place、comb 六份 SVG 沿用前稿插图。storyVignette() 仅在命中对应题名时展示，其他作品排纯文字。逗号沿用 docs/brand/marks/wf-comma.svg。
- `practice.html`、`practice.js` 的 resumePractice() 和 wf-resume-practice 事件通过原选题流程恢复现有题目。保留账号、草稿校验和失败恢复。`life.html` 保留清单、目标、复盘与商店。
- `comma-daily.css`、`comma-daily.js` 对接工作台及四分区。follow() 观察 #dayProgressLink 的原始圆环值与练笔编辑器状态，仅改变位置与外观，不计算积分或写入任务。
- `worldbook.html` 使用统一外观，历史世界书仍按所有者只读、搜索、复制和导出。PACA 旧地址仍跳转人生进度条。已下线的模拟盘没有恢复。
- `site-config.js` 仅在本机域名加 wf-local=preview 标志时锁定同源 API 并默认日间纸色。四种已有权益主题仍可使用。
- `scripts/comma-preview.js` 仅监听 127.0.0.1，默认端口 48637。用显式静态白名单、同源策略、单独实例的 Cookie 与数据库，挂载已有 createApp()。GET /__preview 展示角色和本地验证码，POST /__preview 切换身份。AI 及邮件使用模拟提供方。
- `scripts/comma-preview/seed.js` 仅在空库填入六篇样稿、三个角色、协作、留言、练笔、墨滴、目标、奖励及归档。`scripts/comma-preview/tools.js` 输出本机工具页。`打开整站预览.command` 供 Mac 重新打开或启动本机服务。
- `scripts/check-syntax.js` 覆盖预览脚本子目录。`scripts/smoke-test.js`、`scripts/test-relay-plaza.js` 核对资源和缓存。`scripts/test-site-ui.js` 验证翻页、书房、登录与跨页布局，`scripts/test-continuation-ui.js` 覆盖阅读书签和缩放，`scripts/test-life-ui.js` 与 `scripts/test-practice-ui.js` 覆盖进度、聚焦与书房切换保稿。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 正式 API 和数据库结构无变更。预览库在 `work/comma-preview/preview-<port>.db`，端口隔离，不在 Git 中。首次打开默认白榆，退出后保留访客状态。临时邮件仅保留在当前进程内，按浏览器隔离。预览不加载线上环境文件。
- 使用既有 /wf/api/creator/workspace、/community/plaza、/community/subscriptions、/practice/history 和 /projects 的登录态查询。小说使用 `wf.html?project=<id>&read=1` 打开阅读器或 `&resume=1` 恢复本人持笔，禁止自动发起 claim。练笔使用 `practice.html?prompt=<id>#write`，仅传题目编号，权限由原接口确认。
- 首页字号与样篇段落保存在 wf_sample_bowls_v1。小说沿用 wf_reader_position:<账号>:<作品>，增加可选 pinned 标志。wf_reader_shelf:<账号> 只保存最近十二本的编号和标题，续读位置限当前浏览器。切换账号或离开页面时清空书房 DOM。
- 静态资源均已同步。五页使用 site-config.js?v=comma1、comma-shell.css/js?v=1、wf-comma.svg?v=1。首页 home.css?v=comma1、home.js?v=1。小说 wf.js?v=75、comma-novel.css?v=1。练笔 practice.js?v=20。练笔与人生共用 comma-daily.css/js?v=1。插图使用 ?v=1。未修改原工作区 API 与安卓包。
- `aliyun-backend/site-knowledge.js` 已更新 CORE_GUIDE 中的首页、书房、全部入口和下载说明。

## 4. 验证与发布状态 (Verification & Deploy)

- 通过 npm run check、npm test、npm run test:ui、git diff --cached --check、zsh -n 打开整站预览.command。Chrome 隔离数据库测试覆盖 320 至 1440 像素的多种布局，人生进度条 58 项通过。
- 本机独立测试库验证注册、退出、换角色、协作、接笔、草稿、发布、评论、练笔模拟批改、积分和墨滴消费、管理与导出。浏览器检查了首页、书房、跨工作区续读、手机和桌面切换、夜间模式与归档。交付端口核验 56 个页面引用、7 个同源数据入口及静态隔离。
- Git 基准 cb5da49。本次随代码提交到 codex/wf-comma-preview 并推送同名远端分支，不合入 main。
- 发布状态为 committed-local。未部署阿里云，未连接真实账号做生产验收。用户明确要求先不上线。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 本地运行 `node scripts/comma-preview.js`。浏览器打开 http://127.0.0.1:48637/ 。切换角色和看验证码使用 /__preview。重启保留本机试写记录，独立验证请换端口。角色切换页可进入本机管理台，服务不得部署、公开代理或对外监听。
- 现有 Android v1.1.31 安装包来自本机已验证文件，放在忽略的 work/comma-preview/ 下。仅预览下载入口，安装后是原安卓正式版。新克隆无该包时显示缺包说明。不要向 Git 加入 APK、预览库、真实凭据或测试邮件。
- 正式发布需另行授权和独立审核。不要带入本机样稿、临时登录、模拟 AI、验证码工具和预览服务器。若未来获准发布，按项目要求另做真实账号与专属临时内容验收。
