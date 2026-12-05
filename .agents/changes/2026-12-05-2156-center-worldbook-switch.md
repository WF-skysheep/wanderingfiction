---
timestamp: "2026-12-05 21:56:01 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "书架切换按钮在标题横幅下方水平居中"
files_changed:
  - "worldbook.css"
  - "worldbook.html"
---

## 1. 变更背景与目标 (Why)

将两项书架入口作为整体与标题横幅的水平中心对齐。

## 2. 核心改动定位 (Where & What)

worldbook.css 中 .shelf-nav 使用 justify-self: center。移除窄屏整行拉伸，两个链接在所有屏宽都按内容宽度并排。

## 3. 契约与联动影响 (Contracts & Side Effects)

worldbook.html 引用 CSS v5。导航位置和流程沿用上一版，仅改变水平对齐。JS、接口、存储和 CORE_GUIDE 无需调整。

## 4. 验证与发布状态 (Verification & Deploy)

已部署阿里云，服务器文件与发布包一致。线上 Chrome 在 360、768 和 1280px 分别测得两侧约 56.61、244.28 和 479.81px，对应宽度下左右相等。线上真实登录账号个人书架两侧均为 551px。npm run check、npm test、git diff --check 通过。原文件备份位于服务器 ~/wf-shelf-center.vRxFe5/old/。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

两个入口共用一个导航容器，位于标题横幅与书架内容之间。未来调整容器宽度时需核对窄屏两侧留白。
