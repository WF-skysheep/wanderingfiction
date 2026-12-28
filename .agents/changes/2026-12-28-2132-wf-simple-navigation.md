---
timestamp: "2026-12-28 21:32:46 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "609c287"
summary: "精简站内主页和内页导航，书房直达草稿，作品次要操作按需展开"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-novel.css"
  - "comma-shell.css"
  - "comma-shell.js"
  - "help.html"
  - "home.css"
  - "home.html"
  - "hub.css"
  - "hub.js"
  - "index.html"
  - "life.html"
  - "paca.html"
  - "practice.html"
  - "scripts/comma-preview/tools.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writer-lock-timeout.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "site-account.js"
  - "studio.html"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 精简站内主页和内页导航，书房直达草稿，作品次要操作按需展开

## 1. 变更背景与目标 (Why)

用户反馈全站入口过多、跳转绕行。保留编辑精选、三张黑白摄影、第一期活动与独立征集页。将站内主页作为统一目录，写作和阅读各保留明确的下一步，个人内容在用户打开书房后展示。

## 2. 核心改动定位 (Where & What)

home.html 的 .columns 和 hub.css 固定为创造、相遇、生活各三项。hub.js 的 showIssue 仅在无置顶时加载摘选，data-workspace 为练笔、人生进度条保留登录目的地。共享页头改用 .home-brand 回主页、.cf-book 开书房，移除全站目录弹层、页内重复跳转、公开书架底部导航和重复的账号工具。studio.html 直返主页。comma-shell.js 的 openStudy、showList 处理按身份选页、等待会话和分类链接，.cf-progress 默认合起。wf.js 的 getAuthDestination 与 bindStoryToolbar 分别处理书房回跳与作品详情「更多」，管理区支持分层 Esc。aliyun-backend/site-knowledge.js 和 ai-provider.js 同步 CORE_GUIDE、WEB_NAVIGATION、webShortcut，README 与测试同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

站内地址 wf.html?next=home.html%3Fdesk%3Ddrafts 只放行精确路径，旧 home.html?desk=1 仍打开本机稿件。访客不拉取私人草稿。书房始终按当前账号隔离，切换账号关闭。保留外部直链、第一期 from=edition、原有邮箱绑定及公开许可。API、数据库、存储键、环境变量和安卓包均无变更。更新 comma-shell.css?v=6、comma-shell.js?v=10、site-account.js?v=3、home.css?v=comma14、hub.css?v=6、hub.js?v=10、wf.js?v=88、comma-novel.css?v=6，预览工具同步。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local。npm run check、npm test、npm run test:ui、git diff --cached --check 均通过。覆盖延迟会话打开书房、访客收藏与登录后回草稿、工作区标签与键盘、作品详情收起与展开、续写和授权、私稿备份和账号隔离。助手测试 23 项通过。本机 390×844 同一批预览内容，主页 main 区可见链接及按钮从 39 减至 10，含置顶，未计页头和页脚。另看过 320×568 和 1200×707 实际排版。此条提交须先推送 main，线上结果见后续 deploy 记录。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

从 90c71e5 的 110 项 manifest 发布 21 个运行文件，助手两个模块需同版重载。书房打开时若在首次查会话，要等 wf-session 确认身份再加载，关闭后不可被迟到响应重新打开。保留公开试写撤除、旧稿只取回、授权和仅用户主动接笔。不要恢复多层导航或在主页加模拟盘等隐藏入口。
