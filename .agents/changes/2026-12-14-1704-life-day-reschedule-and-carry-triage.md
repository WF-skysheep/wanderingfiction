---
timestamp: "2026-12-14 17:04:16 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "e7865ec"
summary: "人生进度条清单新增单条与批量改期、顺延天数与整理条、昨日未完成单次日常折叠拉取及 5 秒撤销"
files_changed:
  - "life.html"
  - "life.css"
  - "life.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
---

# 人生进度条清单新增单条与批量改期、顺延天数与整理条、昨日未完成单次日常折叠拉取及 5 秒撤销

## 1. 变更背景与目标 (Why)

今日清单此前缺少改期与批量顺延整理能力：当天无法完成的事项只能硬留成次日顺延或移出后重新搜索排期；单次日常次日即消失且无轻量找回入口；堆积多条历史顺延后无法一次性归正到今天、推迟或停止顺延。本轮聚焦网页端与后端，补齐改期与顺延控制闭环，并保持旧版安卓客户端接口向后兼容，未改动本地未提交的安卓源码。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/life.js`：
  - `buildDay` 为每条清单项新增 `planDate`、`carriedDays` 与 `canReschedule` 字段，并在请求当天（`date === beijingDateKey()`）时只读汇总昨日未完成单次日常至 `day.yesterdayDaily`（不触发任何重复任务物化）。
  - 新增事务辅助 `getReschedulableDayItem`、`moveDayItemInTx`、`restoreDayItemInTx` 及回滚错误 `TxAbortError`，支持目标日已跳过行替换、同节点未完成项合并去重及每日 100 项上限原子回滚。
  - 新增三个路由：`POST /wf/api/life/day/:date/items/:itemId/reschedule`（单条改期，兼容今日视图下直接拉取昨日单次日常）、`POST /wf/api/life/day/:date/items/reschedule-batch`（批量改期与 `restore` 撤销恢复，撤销允许还原至原历史日期）及 `POST /wf/api/life/day/:date/items/remove-batch`（批量移出并支持 `carriedOnly` 保护）。
- `life.html`、`life.css`、`life.js`：
  - `life.html` 在 `#dayTools` 与 `#dayGroups` 间新增 `#dayTriage`，新增紧凑改期弹层 `#rescheduleModal`（含 `#reschedulePresets` 快捷日期组与 `#rescheduleDateInput` 自选日期），静态资源缓存号由 `?v=10` 升至 `?v=11`。
  - `life.js` 的 `renderDayItem` 将顺延提示升级为「已顺延 N 天（原 X月X日）」，顺延项行内前置「改期」按钮，普通未完成非重复项在「•••」展开后提供「推到明天 / 移到今天 / 推迟一天」与「改期…」，每日重复项与已完成项不展示改期入口。
  - `renderDayTriage` 仅在查看今天时渲染顶部紧凑顺延整理条（`.carried-bar`：全部改到今天 / 全部推到明天 / 批量改期… / 确认后全部移出）与默认收起的昨日未完成单次日常折叠条（`.yesterday-bar`：单条/全部移到今天、今日不再提示）。
  - 抽象 `showUndoReceipt` 与 `undoReschedule`，所有单条改期、批量改期及昨日日常拉取均给出 5 秒撤销提示条。
  - `life.css` 补充 `.day-triage`、`.carried-bar`、`.yesterday-bar`、`.modal-compact`、`.reschedule-presets` 与 `.crumb-carried` 暗夜活字样式，并在 660px 断点保证 360px 窄屏无横向溢出。
- `aliyun-backend/site-knowledge.js`：同步更新 `CORE_GUIDE` 中人生进度条的顺延天数、单条/批量改期、昨日单次日常提示与 5 秒撤销说明。
- `scripts/test-life-progress.js`、`scripts/test-life-ui.js`：补充后端单条/批量改期、合并去重、原子回滚、昨日日常只读查询与撤销用例，以及真实 Chrome 360px/1280px 4 组完整端到端 UI 验收测试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无数据库表结构或迁移变更（直接复用 `life_day_items.plan_date`）。`GET /wf/api/life/day/:date` 及返回 `day` 的写接口新增向下兼容字段 `day.yesterdayDaily`、`item.planDate`、`item.carriedDays`、`item.canReschedule`。常规改期校验 `targetDate >= beijingDateKey()`；`POST /wf/api/life/day/:date/items/reschedule-batch` 传 `{ restore: [...] }` 时允许按原 `fromDate` 恢复历史日期。前端新增 `localStorage` 键 `wf:life:dismiss-ydaily:<userId>:<YYYY-MM-DD>` 记录当日忽略的昨日日常 ID 列表（不可用时退回内存 `Set`）。
- **前端静态资源缓存号 (`?v=`)**：已将 `life.html` 引用的 `life.css?v=10` 与 `life.js?v=10` 同步升级为 `?v=11`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步更新 `CORE_GUIDE`。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`npm run check`、`npm test`（全部 11 套后端与冒烟测试）、`node scripts/test-life-ui.js`（隔离 SQLite + 真实 Chrome 360px 与 1280px 各 23 项共 46 项全通过，无横向溢出）以及 `git diff --check` 全部通过。
- **Git 状态**：功能与测试代码提交为 `e7865ec` 并已推送至 `origin/main`；本交接文档与索引更新随后提交并推送至 `origin/main`（未包含本地未提交的 `android-app/.../LifeProgressScreen.java` 及无关工作区文件）。
- **线上部署状态**：`deployed-aliyun`。已先于 `39.97.40.93` 备份原 5 个文件至 `~/wf-life-reschedule.S4oJEh2u/original/`，同步上传 5 个文件并校验本地/远端及公网 `https://wanderingfiction.xyz/life.html`、`life.css?v=11`、`life.js?v=11` SHA-256 完全一致，`pm2 reload wanderingfiction-api` 重载成功且 `/wf/api/health` 正常。
- **线上真实登录验收状态**：**尚未完成**——内置浏览器访问 `https://wanderingfiction.xyz/life.html` 当前处于未登录态（`#authGate` 可见、`#whoami` 显示「当前未登录」），已按规范立即停止，未模拟会话或复制凭据；待用户在浏览器中完成登录后可复用当前浏览器会话执行专属临时日常验收与清理。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 批量改期（`reschedule-batch`）与批量移出（`remove-batch`）事务内遇到任何校验/冲突/上限错误必须抛出 `TxAbortError` 触发 SQLite 回滚，切勿直接 `return` 导致部分写入提交。
- `buildDay` 汇总 `yesterdayDaily` 必须保持纯只读查询，绝不可对昨日触发 `materializeRoutineItems`，以免违反「周视图与复盘不得物化周边日期重复任务」的不变量。
- 常规改期仍须拒绝 `targetDate < today`，但 `reschedule-batch` 的 `restore` 模式必须继续允许恢复至历史 `fromDate`，否则顺延项与昨日日常的 5 秒撤销会失效。
- 工作区仍保留前序未提交的 `android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java`、`2026-12-10-1645-life-progress-flow-consistency.md` 及索引暂存行，后续提交网页改动时请继续使用精确路径提交，避免误带无关改动。
