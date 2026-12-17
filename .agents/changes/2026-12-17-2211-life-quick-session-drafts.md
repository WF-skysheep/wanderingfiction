---
timestamp: "2026-12-17 22:11:00 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "2f46f9a"
summary: "快速添加日常与目标事项可在同一标签页刷新后找回，丢失回执原样重试不重复添加"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.html"
  - "life.js"
  - "scripts/test-life-ui.js"
---

# 快速添加日常与目标事项可在同一标签页刷新后找回，丢失回执原样重试不重复添加

## 1. 变更背景与目标 (Why)

日常和目标的快加输入刷新即丢。跨日期曾将 0 分和每天勾选带到空白的新一天。隔离实测提交成功但回执丢失后刷新重填，同一日常写出两条。

## 2. 核心改动定位 (Where & What)

- `life.js` 的 `readQuickDraft`、`storeQuickDraft`、`updateQuickDraft`、`beginDate`、`goalTaskDraftFor` 在确认用户后分日期和目标恢复，`creationKey`、`settleCreation`、两个快捷表单和 `submitNodeForm` 处理确认及清理。详细弹窗仅在从快加打开并提交成功后清除来源草稿。
- `.daily-quick-form`、`.goal-quick-form` 未确认显示「重试」，`scripts/test-life-ui.js` 覆盖刷新、换日、切账号、迟到回执和重复提交。`aliyun-backend/site-knowledge.js`、`ai-provider.js` 同步说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html` 更新 `life.js?v=26`。`sessionStorage` 键 `wf_life_quick_v1:<userId>:day:<date>` 或 `:goal:<goalId>`，仅存未清空的快加名称、积分、重复项和本次未确认标识与截止时间。禁用存储降级内存。没有自动提交、跨标签广播草稿、云端草稿或详细表单草稿。
- 沿用 `POST /life/day/:date/daily`、`POST /life/nodes` 的 `createKey`，未确认原样输入在 30 分钟内可复用，超时先提示核对。成功或明确 4xx 释放标记，确认成功、手工清空时删除相应暂存。未改变积分、数据库及 Android。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组独立 Chrome 测试通过。
- 临时 SQLite + Chrome 验证 360、1280 下日期和目标隔离、0 分、重复勾选、新输入不被旧响应抹掉、丢回执刷新重试 2 条降为 1 条，主动新增同名仍为 2 条。另验目标快加断网重试、两个账号、另开标签页、详细提交、过期取消、禁用存储。
- `deployed-aliyun`，代码 `31fe9af` 先推送 GitHub main，再核对并发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-site.ooYmD4Cl`。后端发布前完成 SQLite 在线备份与 quick_check，重载 API 并确认服务健康。公网页面及带版本的资源逐字节核对通过，站点与 API 健康、邮箱绑定配置、助手状态正常。
- 正式站 Chrome 真实账号从首页进入，空白框录入专属测试名称、0 分、每天，刷新和切到复盘再返回后均保留，复原选项并清空名称，刷新回读为空。只验收未提交输入，未写入真实事项或动用积分。断网、换账号和目标重试在隔离库验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要通过标题猜测是否已创建。不要把会话草稿扩展到其他用户或自动提交。修改输入或使用其他表单须先核对列表。
