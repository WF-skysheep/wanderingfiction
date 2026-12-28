---
timestamp: "2026-12-28 19:51:49 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "31b864e"
summary: "短屏完整展示第一期开篇与输入框，长文按需提供试写跳转"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "home.css"
  - "home.js"
  - "scripts/smoke-test.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
---

# 短屏完整展示第一期开篇与输入框，长文按需提供试写跳转

## 1. 变更背景与目标 (Why)

第一期 320×568 窗口原先只能看到开篇和署名。让从小红书进入的读者明确看见能在这里接着写，避免在同一屏重复提示。

## 2. 核心改动定位 (Where & What)

shelf.html 的 .book-title 和 #trialJump、home.js 的 placeTrialLink、home.css 的短屏 first-issue 规则。只在可接力公开全文且输入区首行超出首屏时显示跳转，点后聚焦同一页输入框，不占笔。专注、撤回和只保留开篇不显示。观察正文尺寸、视口和字号变化。

## 3. 契约与联动影响 (Contracts & Side Effects)

home.css?v=comma12、home.js?v=10 与烟测同步。无 API、权限或存储变更。同步 CORE_GUIDE 和助手备用答复。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，尚未部署阿里云。npm run check、npm test、npm run test:ui、git diff --cached --check 通过。隔离浏览器先在旧版验证缺少入口，再验证短屏、长文、大字号和专注。Chrome 本机真实开篇 320×568 的输入框底边约 556px，360×640 和 390×844 均整框可见。放大后标题旁试写可定位，不触发登录。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

不得截掉原刊正文、署名或代用户接笔。优先让用户调整字号。小屏阈值按真实视口判断。部署基线 6ab519e，将与保稿让笔一并发布。
