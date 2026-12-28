---
timestamp: "2026-12-29 00:29:30 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "7f3fc24"
summary: "流浪小说独立四分区，创作与生活各收三项并合并重复入口"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-novel.css"
  - "comma-shell.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "journey.css"
  - "journey.html"
  - "journey.js"
  - "life.html"
  - "practice.html"
  - "scripts/comma-preview/page.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "site-notices.js"
  - "things.html"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 流浪小说独立四分区，创作与生活各收三项并合并重复入口

## 1. 变更背景与目标 (Why)

- 用户希望「流浪小说」独立且醒目，余下归入两三个主题并杜绝重复。延续「栏目好找、能看见正在发生的事」、撤销独立公开书架、保留编辑精选和第一期活动的要求。
- 继续以 7f3fc24 为基线，只更新本机预览。未得到本版上线指令。

## 2. 核心改动定位 (Where & What)

- scripts/comma-preview/page.js 的 renderPreviewPage 注入统一页头，提供编辑精选、主页和书房。journey.html / journey.css 中 .serial-print 使用长椅黑白照片和红逗号，.novel-links 对应作品大厅、接力广场、追更动态、我的作品。#create / #life 分别采用钓鱼和猫的照片，保留两组三项直达。
- journey.js 的 welcome / syncProgress 按身份只保留一条继续读写的进度，重复阅读复用原链接，活动作品的执笔操作复用 #joinRelay。drawShelf / encounter 让置顶、片段和新近故事各有内容。去掉主页额外的征集样例和消息列表请求，通知回到铃铛和追更。comma-shell.js 只在独立书房移除 mine、saved 和重复档案，保留在写、读过、收藏。书房侧栏保留进度和档案。
- shelf.html + home.css / home.js 的 #hallOpening 提供访客大厅开篇入口，wf.html / wf.js / wf.css / comma-novel.css 仅保留大厅 #openComposerBtn，去掉其他两处空列表开篇按钮。wf.js 通过 #mainNav 显示登录去向，site-notices.js 让指定分区优先打开。
- aliyun-backend/site-knowledge.js 的 WEB_NAVIGATION、CORE_GUIDE 及链接扫描和 ai-provider.js 的网页问答同步，兼容旧称，README.md 同步预览说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- /home.html、/study.html 由本机服务映射到 journey.html，首页 / 的 index.html 未动。/wf.html 访客可直接读，/wf.html?login=1 加 #plaza、#activity、#works 保留目标分区，不向 next 白名单添加分区。作品链接、公开授权、主动领笔、按身份区分本机私稿和阅读记录的契约保持。无新增 API、数据库、Cookie、存储键或环境变量。
- 缓存联动包括 journey.css?v=4、journey.js?v=3、comma-shell.js?v=13、site-notices.js?v=entry18、home.css?v=comma16、home.js?v=15、wf.css?v=67、wf.js?v=92、comma-novel.css?v=7。各引用模板与 scripts/smoke-test.js、test-continuation-ui.js、test-relay-plaza.js 同步。

## 4. 验证与发布状态 (Verification & Deploy)

- npm run check、npm test、npm run test:ui、git diff --cached --check 均通过。scripts/test-writing-guide.js 27 项通过。scripts/test-site-ui.js 增测 320、390、610、741、960、1280 像素的入口布局、唯一目的地、合并续读、访客大厅、三个登录去向、本地账号登录及已登录直达、书房分工。首次测试只改 URL 片段未发生文档加载，已改为从主页逐个点击分区并通过整套回归。
- 在 127.0.0.1:48726 检查桌面、移动窄屏和本地示例作者白榆，复查同一笔动态不再出现两次，已切回访客。committed-local，仅提交并推送 codex/wf-editorial-hub-preview，未合并 main，未部署阿里云，未做线上真实账号发布验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 用 node scripts/comma-preview.js 48726 预览。直接读磁盘 home.html 是原模板。work/comma-preview 下的素材和示例库不提交。不要把本分支直接部署到生产，生产迁移还须处理服务端模板映射与访客大厅路由。
- 不要把追更、我的作品、无用之物样例、写新开篇或独立书架再放回多个栏目。保留用户已有的深链、撤回机制及与私人草稿分离的公开阅读权限。正式发布需要用户重新授权，并按仓库约定做真实登录验收。
