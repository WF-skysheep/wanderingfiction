---
timestamp: "2026-12-16 22:26:43 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "de4ac36"
summary: "评论通知展开对应留言和回复，标注书名段号，回看原文并保留回复草稿"
files_changed:
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/paragraph-comments.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-paragraph-comments.js"
  - "scripts/test-relay-plaza.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 评论通知展开对应留言和回复，标注书名段号，回看原文并保留回复草稿

## 1. 变更背景与目标 (Why)

读者发完第八条留言，或作者从消息中心进入时，手机首屏仍停在旧评论。之前的通知只标明段落，遇到长评论树，用户还得手动找新回复，也不方便回看相关正文。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/db.js` 的 `ensureMessageColumns` 补可空列，`wf-app.js` 的 `notifyUser/getUserMessages/mapMessage` 读写具体评论标识，`routes/paragraph-comments.js` 发布和撤回按标识关联，查询复用段落归属结果。
- `wf.js` 的 `openNotificationTarget/openComments/refreshThread/renderComments` 保留通知目标，查找并展开相关回复，聚焦刚发布的评论。`wf.html` 和 `wf.css` 的 `#commentSource` 显示书名，回看原文调用 `selectProjectById` 与 `focusRelayTarget`，返回评论可继续输入。
- `aliyun-backend/site-knowledge.js` 同步使用说明。`scripts/test-{paragraph-comments,continuation-ui,relay-plaza}.js` 覆盖精确撤回、旧消息回退、软删除和联动版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `messages.comment_id TEXT` 可空，启动时增量补列，无需回填。`action=comments` 继续用 `targetId` 指向段落，消息可附 `commentId`，旧记录仅在空标识时回退到相同发件人、收件人及段落的预览文本。段落评论 GET 增加 `continuationSeq`，权限和旧评审入口保持原样。
- `wf.html` 加载 `wf.js?v=41` 和 `wf.css?v=36`，评论草稿仍按账号、书、段落隔离保存，通知回看不会接笔。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 隔离环境两账号跑通新开篇、追更、续写、未读定位、目录、评论、回复和跨书回看。320×568 上原先不可见的第八条留言，发布和打开通知后均聚焦且可见。20 段作品第 14 段含 29 条留言，覆盖三层回复、长标题、缺失与旧标识、503 后重试、跨组定位、保留回复对象和未发文字。旧版数据库重复启动两次，旧消息保留 NULL，外键和 quick_check 通过。同文评论分别撤回只改变对应的新通知。
- `deployed-aliyun`，代码 `d67a676` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.adFLHwJp`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 发布后只读检查生产库，`messages.comment_id` 为可空 TEXT，`quick_check` 和外键检查通过。已登录 Chrome 验收页在第 17 轮验收及清理后持续连接超时，本轮重试仍未恢复。线上真实登录的通知、评论和跳转未验收，未在生产写入测试内容。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要把 `targetId` 改为评论 ID，旧客户端仍按段落读取。继续兼容旧评审通知。回复草稿限同一标签页，回看正文不应自动占笔。已撤回或不可用的目标不能跳到同文的其他评论。
