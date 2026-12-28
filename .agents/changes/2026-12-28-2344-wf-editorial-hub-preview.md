---
timestamp: "2026-12-28 23:44:14 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "dd1a208"
summary: "恢复独立编辑精选与三栏站内主页，展示接力近况和上次读写进度"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/site-knowledge.js"
  - "edition.js"
  - "index.html"
  - "journey.css"
  - "journey.html"
  - "journey.js"
  - "scripts/comma-preview.js"
  - "scripts/comma-preview/page.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "studio.html"
  - "wf.html"
  - "wf.js"
  - "打开整站预览.command"
---

# 恢复独立编辑精选与三栏站内主页，展示接力近况和上次读写进度

## 1. 变更背景与目标 (Why)

用户认为三径体验版过度简化，并明确「栏目好找，也能看到正在发生的事」。继续保留独立编辑精选与进站后的真正主页，保留从小红书第 01 期直接定位作品的路径、照片、朱砂逗号、写作和上次进度。仅制作本机体验版，保留 48725 旧版，不部署。

## 2. 核心改动定位 (Where & What)

- index.html 和 edition.js 的 showRelay、show 在精选保留翻篇，图文免登录读公开内容。活动入口按是否有人执笔和仅开篇公开调整文案，直接带作品编号进详情。
- scripts/comma-preview.js 与 scripts/comma-preview/page.js 的 renderPreviewPage 让 /、/index.html 使用独立封面，/home.html、/study.html 使用 journey.html。共享页头的品牌返回精选，顶栏固定为主页、写作、书房。studio.html 和 wf.js 的 getAuthDestination 同步主页名称。旧版 home.html?desk=drafts 和 desk=1 保留认证回跳，打开后规范化为 study.html。
- journey.html、journey.css、journey.js 的 #feature、#encounter、.routes、#newBooks、#thingCard 展示置顶作品、换一篇、三张黑白照片与九个常用入口、新近故事与公开征集。手机优先呈现栏目。welcome 保留本人上次进度和一条接力消息，书房继续使用 comma-shell.js 的独立目录。clearFront 离页清除展示，回退重新读取。
- aliyun-backend/routes/public-reading.js 按授权版提供最新一笔的公开署名与时间。aliyun-backend/site-knowledge.js 的 WEB_NAVIGATION、CORE_GUIDE 以及 ai-provider.js 的问答更新导航。README.md 和打开整站预览.command 对应新地址。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 缓存号 edition.js?v=9、journey.css?v=2、journey.js?v=2、wf.js?v=90。沿用 edition.css?v=5、comma-shell.css?v=6 和 comma-shell.js?v=11。smoke-test、test-continuation-ui、test-relay-plaza 对应版本同步。
- GET /wf/api/public/stories?activity=1 按每部作品的公开段序提供可选 latest（seq、byline、createdAt）。未带该参数或传 0 时维持原响应。主页仍按公开时间选取，展示时间为公开笔段的北京时间。只从 public_reading_lines 读授权内容，开篇单独公开时仅能返回第一笔。GET /wf/api/public/encounter 用 omit 排除置顶、except 避免立即重复，优先 filter=open，缺少可接力故事再读 all。公开征集只读 GET /wf/api/things?page=1。
- 不变更数据库、授权、笔权和本机存储结构。工作树与预览端口独立，账号、邮件、AI 和数据均限本机。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local。仅推送 codex/wf-editorial-hub-preview，未合并主分支，未部署阿里云，未使用线上账号。npm run check、npm test、npm run test:ui、zsh -n 打开整站预览.command 与 git diff --cached --check 通过。scripts/test-site-ui.js 复用实际渲染函数检验 320、390、610、741、960、1280 宽的主页，含访客分流、九入口、唯一故事去重、独立书房和注册登录回到指定作品。首期短链尺寸检查有一次在入场期间未通过，改为等 wfPageIn 结束再测，未放宽 44px 与首屏标准。scripts/test-public-reading.js 覆盖作者再次接笔、仅开篇保留与撤回后的动态。scripts/test-writing-guide.js 25 项通过。内置浏览器检查了日间、暗夜、手机、电脑、访客与示例作者、换一篇、作品详情、书房与阅读记录。实际 320 和 390 宽的第一期短链按钮均高 44px。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

本轮位于流浪小说品牌/网站改进方案/编辑精选与站内主页。用 node scripts/comma-preview.js 48726 或双击本机启动器，上一版三径体验版用 48725。work/comma-preview/ 下的摄影、开篇文件、数据库及 APK 均为本机资源，未放入 Git。主页的「新近」列表和片段内的样篇均来自本地数据库，非生产动态。品牌、公开阅读、进入作品和确认接笔应保留各自目标，禁止借进站自动占笔或传播私人续写。磁盘 home.html 为原有静态页，站内主页、书房和共享页头依赖预览服务。将来若获准上线，需先适配正式路由和资源，再按项目规则以真实账号验收。
