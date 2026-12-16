---
timestamp: "2026-12-16 22:33:54 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "796c392"
summary: "接力提交断网后核对发表结果，避免已发段落变冲突草稿，接笔冲突同步执笔状态"
files_changed:
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-writer-lock-timeout.js"
  - "wf.html"
  - "wf.js"
---

# 接力提交断网后核对发表结果，避免已发段落变冲突草稿，接笔冲突同步执笔状态

## 1. 变更背景与目标 (Why)

两位作者打开同一本书，后抢笔的页面仍允许重复接笔。前一位作者虽然已交稿，但回执丢失后编辑器仍显示未交，重试提示未持有续写权，再次接笔还把已发表的原文当成冲突稿。

## 2. 核心改动定位 (Where & What)

- `wf.js` 中 `bindProjectActions` 的 `.js-claim` 遇 409 在当前作品刷新详情。`publishContinuation/fetchContinuationDraft/restoreContinuationDraft` 为同一提交生成并重用标识，提交结果丢失后先只读核对。离线期间保留正文，已确认发表则避免下一轮恢复已发文字。
- `aliyun-backend/routes/writing-admin.js` 的 `/draft` 和 `/continue` 校验标识，`aliyun-backend/wf-app.js` 中 `continueProjectTxInner` 在 IMMEDIATE 事务里先检查关联正文，再处理当前锁和草稿。同一次重试不触发第二次勋章计算和通知。
- `scripts/test-writer-lock-timeout.js`、`test-relay-reference.js` 及版本断言补回归。`aliyun-backend/site-knowledge.js` 补充断网操作说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `POST /wf/api/projects/:id/continue` 非空正文可选 `requestId`（32 位小写十六进制），按账号、作品及标识计算 UUIDv5 存为段落 ID。相同请求重复提交返回原有成功语义，不同正文复用标识返回 409。`GET /wf/api/projects/:id/draft?requestId=...` 可返回本人在此书的 `publishedContinuationId`，无记录为 null。无标识旧端、手动移交、锁版本、权限保持原约束，SQLite 无变更。
- `wf_draft_<uid>_<pid>` 在待确认时可含 `publishId`。`wf.html`、`scripts/test-{relay-plaza,continuation-ui}.js` 联动 `wf.js?v=42`。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 新版本上先跑两用户创作和阅读等 12 组场景。新发现的问题在本地隔离两账号、手机触控和横屏键盘重现。立即交稿与同步后提交分别丢失回执，改后均一次写入、一个追更提醒、重新接笔无冲突。额外验证 POST 和核对 GET 同时失败后重试、首次根本未送达、下一轮已有账号稿、另一标签页晚到的本机改动、跨账号查询、不同正文重用标识、Esc、清空后仅移交。
- `deployed-aliyun`，代码 `a79a30d` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.5eskZ11n`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 发布后 HTTPS 回读确认网页与 API 资源已切换，健康检查正常。查询真实登录 Chrome 的会话仍超时，线上接笔和投稿登录流程未验收，本轮无生产测试内容。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不能按作者和正文猜测是否已经发表，允许不同轮次自愿重复同文。保留原草稿版本比较，不能让前一轮响应移交下一轮的笔、清除另一个标签页中的新内容或重复通知。确认前不要因失焦自动覆盖。
