---
timestamp: "2026-12-28 20:18:05 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "e1359b9"
summary: "精简主页与登录注册上线，窄屏访客回到试写及真实账号书房已验收"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-novel.css"
  - "home.html"
  - "hub.css"
  - "hub.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 精简主页与登录注册上线，窄屏访客回到试写及真实账号书房已验收

## 1. 变更背景与目标 (Why)

发布 30e9a2a 和 e1359b9，所有功能入口仍可直接访问，登录不占笔。

## 2. 核心改动定位 (Where & What)

home.html、hub.css/js 的 #spotlight、#deskLinks、.tools 和 .hub-header，wf.html、wf.css/js、comma-novel.css 的 #authChoices、#loginDestination 及短屏表单。

## 3. 契约与联动影响 (Contracts & Side Effects)

hub.css?v=4、hub.js?v=8、wf.css?v=66、wf.js?v=85、comma-novel.css?v=5，CORE_GUIDE 和助手本地回答同步。无认证接口、Cookie、数据库或存储格式变化。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun，先验 GitHub，再核旧版、备份、发布 9 个文件及重载服务，111 项运行文件和公网 75 项一致。Chrome 登录账号 320×568 书房、消息与账号按钮及助手开关验收。独立访客同尺寸经主页置顶第一期进入试写，查看登录注册及返回试写，原笔权不变。未索取凭据或发送验证邮件，未新注册，真实注册提交未测，完整注册与绑定在隔离库回归。作品、草稿、授权、评论与备份双向比对均一致。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

上一运行版本 a5b936d，备份 ~/wf-releases/wf-20261228-e1359b9/backup。不得对正式已有作品执行写入，继续保持短屏标题与表单双向可达和站内主页三栏展开。
