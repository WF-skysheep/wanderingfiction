---
timestamp: "2026-12-16 19:53:16 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "88e59b0"
summary: "跨标签页切换账号时拦截旧页写入，返回页面先核对账号并保护未提交输入，助手新对话按账号分开"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "index.html"
  - "life.html"
  - "life.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-server-hardening.js"
  - "scripts/test-site-ui.js"
  - "site-assistant.js"
  - "site-config.js"
  - "site-notices.js"
  - "site-writing.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "worldbook.js"
---

# 跨标签页切换账号时拦截旧页写入，返回页面先核对账号并保护未提交输入，助手新对话按账号分开

## 1. 变更背景与目标 (Why)

在一次账号切换测试中，旧页面的开篇定时器会用新登录的账号保存，返回上页也能看到前一人的清单。助手历史用浏览器共用键，存在误混不同账号对话的可能。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-app.js` 的 CORS 与 `attachUser` 之后的中间件，在路由执行前核对页面期望账号。`site-config.js` 的 `accountFetch`、`announceSession`、`notifyAccountChange` 对接五个 API 客户端。`wf.js` 登录、退出、重置和绑定成功后通知其他标签。
- `site-notices.js` 的 `hold`、`verifyAccount`、`resume`、`pagehide/pageshow` 和 `site-writing.css` 的 `.session-guard` 在缓存恢复和跨标签切换时保留原编辑内容并隔离显示，匹配后恢复焦点，读取失败可重试。
- `site-assistant.js` 的 `storageKey`、`chatVersion`、`wf-account` 按账号分开记录，切换或清空时丢弃晚到的回答。`test-server-hardening.js`、`test-site-ui.js` 加入服务端与浏览器回归。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 仍只凭原会话认定身份。网页写入可带 `X-WF-Account`，仅限制操作对象，过期或不符则返回 409 `ACCOUNT_CHANGED`。CORS 允许且公开该头，读取通过响应头核对。旧客户端不带头继续使用原契约，表结构、Cookie、环境不变。
- `wf_account_change_v1` 仅写通知标记。新助手历史仅使用本机 `wf_site_assistant_history_v2:<账号ID>`，访客仅在当前页，v1 原样保留且不归入任何人。原草稿键不变。
- 四页联动 `site-config.js?v=4`、`site-notices.js?v=entry6`、`site-assistant.js?v=account1`、`site-writing.css?v=20261216-account1`，对应 `wf.js?v=32`、`life.js?v=20`、`worldbook.js?v=15` 及脚本守卫。更新 `site-knowledge.js` 和 `ai-provider.js`。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 隔离双账号复现并修复误存，旧开篇的 POST、DELETE 和退出被拦，另一账号稿仍为空。隔离 Chrome 多标签登录退出、无本机存储、断网、访客、助手晚到消息通过。真实浏览器历史缓存命中后，同账号原文、选区、焦点恢复，另一账号无旧清单。
- `deployed-aliyun`，代码 `bb40168` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.l4MZd0Up`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 跨域预检允许并公开新头。线上 Chrome 登录并前进后退，首页和清单保持一致，专属临时作品开篇及评论回读和删除均成功。从首页返回该作品正确，新增 11 字清理后恢复原进度，刷新按书名无结果。没有操作线上账号切换或历史对话。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 必须先部署后端再发网页。新头不可当作身份凭据，GET 不额外添加请求头。跨账号测试只用隔离数据库，线上保持真实账号不退出。早期网页需刷新加载新的保护，旧助手记录无法可靠推断归属。
