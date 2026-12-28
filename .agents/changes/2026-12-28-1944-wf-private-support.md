---
timestamp: "2026-12-28 19:44:00 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "f186387"
summary: "新增本人和管理员可见的申诉与复核页，按记录给出处理依据"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/010_support.sql"
  - "aliyun-backend/routes/support.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-shell.js"
  - "help.css"
  - "help.html"
  - "help.js"
  - "home.html"
  - "life.html"
  - "package.json"
  - "practice.html"
  - "scripts/comma-preview.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-support.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 新增本人和管理员可见的申诉与复核页，按记录给出处理依据

## 1. 变更背景与目标 (Why)

《纲领》要求在骚扰或隐私纠纷中向当事人解释依据，并有申诉渠道。入口收在站内工具与账号、全部入口和管理员台，保持精选封面只呈现故事。补正公开书架脚本订阅账号核验事件的时序。

## 2. 核心改动定位 (Where & What)

help.html、help.css、help.js 的 verify、request、list、detail、renderEntries 与 #compose、#response 管理写反馈、举报、申诉、撤回、处理意见和复核。aliyun-backend/routes/support.js 的 begin、follow、withdraw 在独立事务里检查本人、角色与版本。wf-app.js 注册路由，db.js 载入 010_support.sql。home.html、comma-shell.js、wf.html 增加入口，wf.js 的 getAuthDestination 仅放行固定页面或分区。shelf.html 先加载试写、书房和阅读脚本，再由 site-notices 核实身份。

## 3. 契约与联动影响 (Contracts & Side Effects)

新增 support_threads 和 support_entries，独立于下线的 project_feedback 和站内消息。GET/POST /wf/api/support，读取 /:id，按版本提交 /:id/appeal 或 /:id/withdraw。管理员 GET /wf/api/admin/support 及 /:id，POST /:id/reply 必填正文和依据。记录每页 12 条、一次 20 条历史。首次提交用 UUID 重试，撤回清除正文，保留无正文的受理编号防重放。无新 Cookie 或本机存储。help.js/css?v=1、wf.js?v=83、七页 comma-shell.js?v=7。CORE_GUIDE 和备用问答、本地体验版白名单、页面扫描和 npm test 已同步。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，尚未部署阿里云。npm run check（89 份脚本和 2 个内联脚本）、npm test、npm run test:ui 和 git diff --cached --check 通过。隔离浏览器走登录回跳、首次撤回、举报/申诉、管理员必填依据、用户申请复核及换号清空。API 用例含其他用户隔离、禁止自己答复、撤回不复活、分页、回执重试和过期版本。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

只允许本人和管理员查询。不要在站内信、公开评论、日志、AI 助手或 URL 中传递说明内容。未交输入不做跨页持久化，换号清空。管理员应主动在管理台查看待处理。部署基线 d718062，需同时发布前一提交 f186387 的本机稿提示，在备份副本上重复运行迁移，线上真实会员仅核实未发出的表单及个人列表，不能向管理员发测试消息。
