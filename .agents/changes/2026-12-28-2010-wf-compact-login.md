---
timestamp: "2026-12-28 20:10:42 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "8650054"
summary: "合并标题和账号操作，短屏一页填完注册并可回到原试写"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-novel.css"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 合并标题和账号操作，短屏一页填完注册并可回到原试写

## 1. 变更背景与目标 (Why)

登录、注册和返回试写在手机上需要上下找，桌面标题占一栏导致表单偏窄。保留验证和反馈，缩短路径。

## 2. 核心改动定位 (Where & What)

wf.html 将 #authChoices 与标题并列，移除重复占位文字。wf.css 清理旧双栏标题，comma-novel.css 按 #authArea 的显示状态收成一栏，矮屏注册使用左侧标签与单行图形验证码。wf.js 按 authDestination.trialId 切换提交按钮文案，提供直接返回试写的链接。

## 3. 契约与联动影响 (Contracts & Side Effects)

wf.css?v=66、comma-novel.css?v=5、wf.js?v=85。未改变注册验证、邮箱限制、登录重定向白名单、接笔时机、凭据或个人内容存储。绑定邮箱、请求失败及已登录状态均隐藏登录注册切换。CORE_GUIDE、助手回答和版本测试同步。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，待与主页整理一同发布阿里云。npm run check、npm test、npm run test:ui 均通过。新增隔离浏览器 320、360、390 注册、桌面试写回跳及邮箱绑定守卫测试。Chrome 本地 320×568 注册底边约 546px，实际检查空表单校验、返回试写、360×640、480×320 横屏和 1180×740 桌面。未发送真实邮件。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

只有用户主动点接笔续写才能占笔。#authChoices 的显隐还要兼顾忘记账号或密码的独立表单。不要把登录注册提示搬到首页封面。
