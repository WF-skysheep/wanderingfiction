---
timestamp: "2026-12-28 20:54:56 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "e1683d8"
summary: "编辑精选新增第一期续写入口，登录后直达详情，主页改用三张原摄影"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "edition.css"
  - "edition.js"
  - "home.html"
  - "hub.css"
  - "index.html"
  - "life.html"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "site-notices.js"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 编辑精选新增第一期续写入口，登录后直达详情，主页改用三张原摄影

## 1. 变更背景与目标 (Why)

按本次指示在第一期编辑精选中标明活动并引导到作品大厅详情。站内主页的创造、相遇、生活三栏换回用户已有黑白选片。其他功能保留，完成后暂停。

## 2. 核心改动定位 (Where & What)

index.html 与 edition.js 的 #relayNotice、#joinRelay、showRelay 分开显示接力活动和公开阅读。仅小红书第 01 期、已入选、管理员置顶且仍在连载的当前作品可见，已有执笔人仍显示。离页、撤下或其他故事清掉链接。edition.css 分屏布局保持文案在按钮上方。home.html 与 hub.css 的 .plate img 使用《独钓》《长椅》《回头》并按屏幕调整取景。wf.js 的 bootstrap、consumeStoryEntry、#loginDestination 及 site-notices.js 的 check 处理活动入口。

## 3. 契约与联动影响 (Contracts & Side Effects)

wf.html?project=作品编号&from=edition 保留目标至登录、注册、必要邮箱绑定完成。进入作品大厅后仅移除来源，保留当前项目编号和未读提示点。入口不自动领笔、不拉起写作弹窗，公开阅读、/1 和旧试写回跳保持可用。edition.css?v=4、edition.js?v=7、hub.css?v=5、wf.js?v=86、七个页面的 site-notices.js?v=entry17。三张现有 /photos/*.webp?v=1 文件散列与正式站一致，无须提交照片。CORE_GUIDE、助手本地回答和测试已更新，无接口、数据、授权、账号或存储格式变更。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，推送后待发布。npm run check、npm test、npm run test:ui 全部通过。隔离数据库使用真实表单和接口覆盖登录、注册后补绑、已登录直达、未读不打断、无占笔、下架隐藏、仅公开开篇、保留阅读、三图取景和短屏入口。浏览器在 17 组尺寸下核验本次第一期首屏按钮完整可见，含 320×568、568×320、600×800、1280×720。发布前运行文件 111 项与 d7eea66 一致。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

保留访客免登录读故事的路径。活动文案不能与空闲笔权混淆，第一期暂时有人执笔时仍要能看详情。不可替用户领笔或释放已有笔权，不提交图库原件，不重跑首期刊发。
