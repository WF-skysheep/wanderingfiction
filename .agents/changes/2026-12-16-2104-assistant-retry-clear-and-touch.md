---
timestamp: "2026-12-16 21:04:15 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "216bcd9"
summary: "助手仅记录成功问答，跨页同步清空，保留长答与失败输入，可停止等待，修复首页窄屏和清单点击范围"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.css"
  - "life.html"
  - "scripts/test-site-ui.js"
  - "site-assistant.css"
  - "site-assistant.js"
  - "wf.html"
  - "worldbook.html"
---

# 助手仅记录成功问答，跨页同步清空，保留长答与失败输入，可停止等待，修复首页窄屏和清单点击范围

## 1. 变更背景与目标 (Why)

实际走访登录后的 16 种页面状态，发现 320、360 宽首页助手的标题把关闭和发送按钮推出面板。因先保存提问、后等待请求，失败的提问会再次被当作上下文发出。另一个标签页可以把刚清空的对话发回服务器，换页还会截断长回复。

## 2. 核心改动定位 (Where & What)

- `site-assistant.js` 的 `submitQuestion`、`requestHistory`、`refreshConversation`、`syncHistory` 只在得到有效回答后一起存入，提交前、应答时和页面恢复时核对存储。收到同账号清空、切换登录与停止等待都会丢弃晚到的回复。等待期间发送键原位切换为“停止等待”，40 秒超时或失败保留问题，正常收到追加一条回答。
- `site-assistant.css` 的 `.wfai-panel` 允许网格列收窄。`life.css` 限制表单样式范围，普通 `.link` 最低高度 30px，原手机触控规格继续生效。`scripts/test-site-ui.js` 覆盖长标题、失败、再次发送、中断、跨窗口清空。
- `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 更新网页助手指引。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 主站四页 `site-assistant.js?v=reply1`、`site-assistant.css?v=20261216-reply1`，人生进度条 `life.css?v=17`。
- `POST /wf/api/assistant/chat` 接口未改。最多带最近 8 条完整问答中的消息，每条发往后端的历史文本保留 1200 字符。继续使用同账号 `wf_site_assistant_history_v2:<账号 ID>`，最多存 24 条消息，恢复回答全文上限与后端一致为 6000。未配对的旧问题不自动重发。访客及浏览器禁用存储时仅当前页内存可用。无数据库、Cookie、登录协议或环境变量变更。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 隔离 Chrome 112 组登录后布局检查，360、1280 下 32 个状态的 axe 均无报告。复盘仅年度热力图有独立横滚，7 个宽度下 Home 和 End 均能到达并选中日期。复测 503、断网、失败重发、手动停止、真实等待约 40 秒超时、切换账号、拒绝存储、跨标签页清空并打断迟到的回复、跨页面还原超 1200 字符长答。重试的历史消息 1→0，最终只落一问一答。
- `deployed-aliyun`，代码 `9512959` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.4qcVMXNS`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 线上真实 Chrome 登录后，首页 320×568、360×740 和 667×375 的助手输入、清空、关闭、发送四控件全部在面板内。320 宽时发送右边界为 299，Esc 后焦点回到助手。1200 宽清单“详细”36×30，正常打开和取消新建日常。只在原为空的助手框输入本轮专用测试文字，关闭重开一致后移除，未发送、未清空线上历史或使用既有作品。故障注入及双账号切换只在隔离环境。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 停止等待是浏览器中止接收，已发出的请求可能仍在服务端执行。只在明确清空或账号变化时丢弃整个旧会话。不要在真实账号做破坏性对话清空测试。
- 保留旧 v1 记录隔离、匿名页内历史、`X-WF-Account` 校验。旧标签页需加载新脚本后才具备同步能力。
