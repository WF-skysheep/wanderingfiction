---
timestamp: "2026-12-28 23:53:23 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "4498d15"
summary: "合并找书入口，访客与登录作者共用作品大厅"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-shell.js"
  - "home.html"
  - "home.js"
  - "journey.css"
  - "journey.html"
  - "life.html"
  - "practice.html"
  - "scripts/comma-preview.js"
  - "scripts/comma-preview/page.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 合并找书入口，访客与登录作者共用作品大厅

## 1. 变更背景与目标 (Why)

用户明确要求移除独立「公开书架」，减少它与「作品大厅」的重复。改动仅在 48726 编辑精选与站内主页预览分支生效，继续保留免登录阅读和已分享链接，以及原活动登录直达作品的路径。

## 2. 核心改动定位 (Where & What)

- journey.html、home.html 在「相遇」只留作品大厅、无用之物。journey.css 调整两行与相邻栏目在手机和桌面的高度。主页新近故事「全部故事」、comma-shell.js 的空收藏与阅读记录、shelf.html 的 #shelfBack 都指向 wf.html。单篇的公开链接继续使用 shelf.html?story=作品编号。
- scripts/comma-preview/page.js 的 createHallRouter 与 scripts/comma-preview.js 选择访客或会员模板，旧列表地址重定向。访客借用 shelf.html 的公开作品目录和 home.js 的筛选、随机阅读、返回定位，#hallLogin 提供登录。wf.html 与 wf.js 保持原有登录、绑邮箱、作品详情和写作功能。consumeStoryEntry 登录完成后清理 login=1。
- aliyun-backend/site-knowledge.js 的 WEB_NAVIGATION、CORE_GUIDE、resolveKnownPage 与 ai-provider.js 的 pickMockSiteAssistant 区分两种身份，收到旧入口问法时引导到大厅。README.md 同步本机导航。

## 3. 契约与联动影响 (Contracts & Side Effects)

GET /wf.html 使用同一个地址。登录用户、显式登录或携带 project、next、openOpening、panel 的请求走原工作台和鉴权流程。未登录的普通进站请求直接展示授权目录。#plaza、#activity、#works 由 home.js 保留片段转到账号页。旧 /shelf.html 列表返回 302 转大厅，旧 desk 去书房。/1、/1/ 和单篇链接仍按公开授权读取。无 API、授权、数据库、Cookie、私稿或接笔权限变动。站内会话查询只选择 HTML 模板，不替代接口校验。缓存号 journey.css?v=3、home.js?v=14、wf.js?v=91、comma-shell.js?v=12，同步页面和 smoke-test、test-continuation-ui、test-relay-plaza 的版本断言。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local。仅推送 codex/wf-editorial-hub-preview，未合并主分支或上线，未使用生产账号。npm run check、npm test、npm run test:ui、git diff --cached --check 通过。scripts/test-site-ui.js 新增八入口、访客进大厅、主动登录、旧地址和检索恢复测试，原登录态主题与通知检查使用独立 reader-fixture 路由。scripts/test-writing-guide.js 26 项通过。内置浏览器检查桌面、390 和 320 宽手机，访客用「沿线」与「等人接笔」组合查找，进入单篇并返回同一结果，示例作者从主页及旧地址都到原作品大厅，已退出示例身份。重新启动本机服务后复查旧列表跳转 /wf.html 返回 200。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

继续用编辑精选与站内主页工作树的 node scripts/comma-preview.js 48726。只修改该预览分支。不可将 shelf.html 当成无用文件删除，仍承担公开阅读和访客视图。将来若获准上线需正式接入按会话选择视图的路由、旧链接跳转和共享页头，禁止跨账号缓存 HTML。单篇须保持匿名可读，选中作品和登录均不得自动领笔。原三径版 48725 不受影响。
