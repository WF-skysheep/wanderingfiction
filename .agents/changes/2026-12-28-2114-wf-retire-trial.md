---
timestamp: "2026-12-28 21:14:29 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "f917066"
summary: "撤下公开试写与阅读全文按钮，精选和主页置顶直达接力作品详情"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-shell.js"
  - "edition.css"
  - "edition.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "hub.js"
  - "index.html"
  - "life.html"
  - "practice.html"
  - "scripts/comma-preview.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "site-relay-trial.js"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 撤下公开试写与阅读全文按钮，精选和主页置顶直达接力作品详情

## 1. 变更背景与目标 (Why)

用户要求移除试写页面与冗余的阅读全文操作。沿用第一期的进站、续写、登录后定位和已授权原链接，不改变作品或授权。

## 2. 核心改动定位 (Where & What)

index.html、edition.js 的 show 和 edition.css 移除 #readOn 和多余底栏。#joinRelay 与活动 #leafLink 同指作品大厅，其他精选的图文仍打开公开读本。hub.js 的 showIssue 将连载置顶指向相同的作品详情。shelf.html、home.js 的 showRules、onResume、refresh 以及 home.css 取消试写控件、直接提供 #visitDiscussion。移除 site-relay-trial.js 和预览脚本白名单条目。wf.js 的 getAuthDestination 兼容旧 #write 登录地址，去除试写回跳和账号迁稿。comma-shell.js 的 oldDrafts 与 removableRow 支持旧稿本机下载、持久稿移除及撤销。CORE_GUIDE、本地助手问答、界面和缓存测试同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

edition.css?v=5、edition.js?v=8、hub.js?v=9、home.css?v=comma13、home.js?v=12、wf.js?v=87，home、shelf、wf、practice、things、life、worldbook 七页的 comma-shell.js?v=9。保留 /1 和 /1/ 的公开授权检查。阅读只请求 ?next=1，不取试写版本或调用笔权接口。兼容已打开的旧客户端，服务端旧接口无变更。无数据库、Nginx、凭据和安卓改动。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，待推送后发布。npm run check、npm test、npm run test:ui、git diff --cached --check 均通过。隔离库实际走通访客、注册与补绑、登录、执笔人直达以及主动接笔、默认公开与取消、授权撤回和本机稿下载与隔离。另在 320×568、390×844 浏览器核对活动排版、登录和短链，普通精选仍能阅读。发布前阿里云 111 项运行文件核对上一版 3b2ecb1 无差异。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

活动入口使用 wf.html?project=<id>&from=edition。只在完成登录和必要绑定之后定位作品详情，严禁自动接笔。旧链接只接受受限站内作品编号，/1/ 的附加参数不改变第一期。旧 wf_trial_kept_v1 和 wf_trial_v1 按原浏览器身份读取，后者仅原标签页，不能跨账号搬运、公开或上传。公开读本聚焦或恢复时复查授权，撤回即清正文及目录。上线前备份被删除的公开脚本，勿覆盖现有数据。
