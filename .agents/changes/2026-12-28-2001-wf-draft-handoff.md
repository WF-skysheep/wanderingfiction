---
timestamp: "2026-12-28 20:01:34 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "5fc1a0c"
summary: "续写可存稿并让笔，书房直接取回私人稿件"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-shell.js"
  - "home.html"
  - "life.html"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 续写可存稿并让笔，书房直接取回私人稿件

## 1. 变更背景与目标 (Why)

让笔不应要求清空尚未写完的文字，作者让笔后也应能从书房找到这份账号稿。缩短作品页提示，保留执笔期限、保存与公开范围。

## 2. 核心改动定位 (Where & What)

wf.js 的 refreshWordCount 和 submitContinuation 在「只让笔」「存稿并让笔」间切换，consumeStoryEntry 消费 draft=1，打开 .saved-relay 只读恢复。comma-shell.js 的书房草稿列表按状态分流。writing-admin.js 的 POST /wf/api/projects/:id/draft 在同一事务保存并调用 wf-app.js 的 releaseWritingPen。auth-assistant.js 的 creator/workspace 增加 view=drafts。

## 3. 契约与联动影响 (Contracts & Side Effects)

新参数 release 必须是布尔值，true 需非空正文、合法 readingChoice 和匹配本轮笔权的 ifVersion。成功返回 released 及让笔后版本。保留原版空稿 /continue，非空让笔不进入发表链路。列表仅本人、仅标题、字数及执笔状态，不含稿件或笔名。旧视图和存储键不变，无迁移。wf.js?v=84、七个页面的 comma-shell.js?v=8 已同步，CORE_GUIDE、助手回退与冒烟测试同步。

## 4. 验证与发布状态 (Verification & Deploy)

npm run check、npm test、npm run test:ui 均通过。隔离库覆盖两名作者、冲突、重放、私稿权限、公开链接不变，真实浏览器回归覆盖取消外显、立即存稿让笔、清本机后由书房取回、再次接笔、清稿及交笔。committed-local，尚未部署阿里云。随 5fc1a0c 一同发布。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

草稿偏好不构成授权，发布才会按段生成许可。让笔或取回都不应触发新段落、奖励或通知。不得使用已有故事验收写操作。仅操作本轮临时作品并完成清理和回读。
