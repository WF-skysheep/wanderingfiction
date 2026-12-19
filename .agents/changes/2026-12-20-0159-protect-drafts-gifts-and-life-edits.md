---
timestamp: "2026-12-20 01:59:46 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "d4fe22f"
summary: "练笔断线恢复与开篇覆盖核对、文房赠礼幂等及跨设备任务编辑保护"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-writing-practice.js"
  - "wf.html"
  - "wf.js"
---

# 练笔断线恢复与开篇覆盖核对、文房赠礼幂等及跨设备任务编辑保护

## 1. 变更背景与目标 (Why)

五阶段网站改进的第一阶段。隔离复现了关页丢稿、仅有 AI 要求的开篇被覆盖、丢失回执后赠礼扣两次、旧任务表单覆盖另一端的新字段。优先保护正文、墨滴和任务状态。

## 2. 核心改动定位 (Where & What)

- `practice.js` 的 `writeLocalDraft`、`showRecoveries`、`retryDraftOnline` 和 `#draftRecovery`、`#copyDraftBtn` 提供按题暂存、找回、核对和失败重试。`requestTransfer` 在 `#transferConflictText` 显示即将被替换的版本。
- `aliyun-backend/routes/practice.js` 的 `POST /wf/api/practice/prompts/:id/transfer-opening` 在同一写事务内读 `writingDraftSnapshot`、核对要求和开篇、保存并标记转入。`POST /wf/api/continuations/:id/gifts` 先查 `continuation_gifts`，首次赠礼才记账、发通知。`wf.js` 的 `openGiftSend`、`submitGift`、`checkGiftReceipt` 只更新对应窗口。
- `aliyun-backend/routes/life.js` 的 `nodeEditSnapshot`、`changedNode` 统一目标树和清单版本，`POST/DELETE /wf/api/life/nodes/:id` 先核对。`life.js` 的 `nodeEdits`、`saveNodeEdits` 只发送改动且最多合并一次，重叠修改或状态变化在 `#nodeConflict` 核对。已同步网站助手知识与本地问答。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `practice.js?v=15`、`practice.css?v=18`、`life.js?v=39`、`life.css?v=36`、`wf.js?v=70`。相应 HTML、冒烟和界面测试一起更新。
- 浏览器副本 `wf_practice_recovery_v1:<账号>:<题目>:<随机后缀>` 仅留未确认内容，服务端确认或主动选择账号稿后清理匹配的副本。旧标签页缓存仍可读。恢复网络只补存当前稿件，跨窗口先对照，禁用存储时提示复制。
- 转入冲突返回 `openingVersion`，网页强制确认携带 `ifOpeningVersion`。赠礼 `requestId` 按发送人确定赠礼 ID，`GET /wf/api/continuations/:id/gifts?requestId=...` 查本人回执，`wf_pending_gift_v1:<账号>:<段落>` 暂存待核对的赠礼。任务携带 `ifVersion`，冲突返回 409 `NODE_CHANGED` 和 `current`。无迁移、Cookie、环境变量或安卓改动。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test`、站点、续写、协作室、接力参考、人生及练笔六组浏览器测试通过。新增覆盖开篇二次冲突、退回本机稿、赠礼同编号重放、任务同字段冲突及过期删除。
- 隔离 SQLite 临时用户配合模拟 AI。Chrome、WebKit 在 320×568、390×844、568×320、1366×768 测试断网重开、禁用存储、丢回执、刷新重试和双窗口交叉保存。回读确认赠礼收支、消息数和任务最终字段。
- **线上部署状态**  `deployed-aliyun`，网站代码 `0bb2999381` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r41-0bb29993.QutNIxgz`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 14 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`practice.html、life.html、wf.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 仍兼容旧客户端不带版本、赠礼编号的请求，旧版不具备网页新保护。禁用本地存储或清除浏览器数据时不能依赖关页恢复，尚未确认的赠礼先查流水。
- 保持版本核对在数据库写事务内，不能按秒级时间判断冲突。不要将未确认的批改自动再次送评，不要让旧赠礼回执关闭新窗口。后续处理消息定位、分页以及已完成事项类型。
