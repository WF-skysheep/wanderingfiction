---
timestamp: "2026-12-14 17:33:30 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "3cbf8ae"
summary: "主线与支线新增长期目标（无完成终点、持续累计积分、快捷安排与已完成子项自动折叠）并幂等迁移 is_ongoing 列"
files_changed:
  - "aliyun-backend/migrations/002_life.sql"
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.html"
  - "life.css"
  - "life.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
---

# 主线与支线新增长期目标（无完成终点、持续累计积分、快捷安排与已完成子项自动折叠）并幂等迁移 is_ongoing 列

## 1. 变更背景与目标 (Why)

此前主线与支线里的目标节点（`kind = 'goal'`）全部具备完成状态与完成积分，无法自然表达「身体健康」「持续阅读」「终身成长」等本身没有完成终点、但需要不断在下面安排事情持续累计积分的长期目标。本轮在保持旧版安卓客户端与存量数据完全兼容的前提下，将目标细分为「长期目标（无终点、持续累计积分）」与「阶段目标（原有可完成目标）」两种形态，并优化可重复任务的按需计分体验与已完成子项折叠收纳。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/migrations/002_life.sql`、`aliyun-backend/db.js`：
  - `life_nodes` 新增 `is_ongoing INTEGER NOT NULL DEFAULT 0 CHECK (is_ongoing IN (0, 1))` 及表级约束 `CHECK (is_ongoing = 0 OR (kind = 'goal' AND status = 'active'))`；`ensureLifeTables` 幂等检查 `PRAGMA table_info(life_nodes)` 并按需执行 `ALTER TABLE life_nodes ADD COLUMN is_ongoing INTEGER NOT NULL DEFAULT 0`，无需表重建。
- `aliyun-backend/routes/life.js`：
  - `loadNodeRows` 与 `buildTree` 读取并返回 `isOngoing`；长期目标恒为 `canComplete = false`、`readyToClaim = false`，不计入 `progress.total` 分母，其 `earnedPoints` 持续累加整棵子树（单次完成事情、可重复事情每次完成、已完成子阶段目标及嵌套长期目标）的实际入账积分。
  - `POST /wf/api/life/nodes`、`POST /wf/api/life/nodes/:id/wrap`、`POST /wf/api/life/nodes/:id` 支持 `isOngoing` 参数与层级不变量：长期目标可建于顶层或另一长期目标下，禁止挂在阶段目标下；包裹长期目标时上层必为长期目标；长期目标自身 `points` 恒为 `0`，其下新建子项默认积分回退 `10` 而非继承 `0`；编辑态支持符合层级规则的「阶段目标 ↔ 长期目标」双向互转（已完成阶段目标不可直转，含子长期目标的长期目标不可降为阶段目标）。
  - `POST /wf/api/life/nodes/:id/complete` 与 `/reopen` 拒绝长期目标（409）。
- `life.html`、`life.css`、`life.js`：
  - `life.html` 节点弹窗 `#nodeKind` 扩展为 `ongoing`（长期目标）/ `goal`（阶段目标）/ `task`（具体事情），新增 `#nodePointsField` 供选中长期目标时隐藏积分框；缓存号由 `?v=11` 升至 `?v=12`。
  - `life.js` 新建主线/支线顶层默认选中 `ongoing`（可切换 `goal`）；`renderNode` 与 `nodeActions` 为长期目标渲染独立 `.node-kind.ongoing` 徽标、隐藏 `0 分` 标签及完成/待完成按钮、始终展示 `.node-earned.ongoing`（「已获得 X 分」）、前置「＋安排事情」按钮，并在非筛选态下将长期目标的已完成直接子项自动折叠为 `<details class="done-fold">`（「已完成 N 项（+X 分）▸」），搜索命中或打开插入栏时自动展开；主支线重复选项文案升级为「可重复执行（按次计分）」且不勾「每天自动加入清单」时卡片展示「可重复」标签。
  - `life.css` 新增 `.node-kind.ongoing`（带 `∞` 标识）、`.done-fold` / `.done-fold-summary` / `.done-fold-list` 暗夜活字样式及 660px 窄屏适配。
- `aliyun-backend/site-knowledge.js`：同步更新 `CORE_GUIDE` 对长期目标、阶段目标、嵌套互转及可重复按次计分的说明。
- `scripts/test-life-progress.js`、`scripts/test-life-ui.js`：新增旧库无 `is_ongoing` 列幂等二次迁移测试、长期目标全量层级/计分/wrap/互转契约测试，以及真实 Chrome 360px/1280px 长期目标端到端 UI 验收测试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：`life_nodes` 新增可默认回填 `0` 的列 `is_ongoing`（幂等 `ALTER TABLE`，已有目标全部保持为阶段目标）。`GET /wf/api/life/tree` 及返回 `tree` 的写接口在节点对象新增布尔字段 `isOngoing`；`POST /wf/api/life/nodes`、`/nodes/:id`、`/nodes/:id/wrap` 接受可选布尔字段 `isOngoing`（省略时新建/非长期 wrap 默认 `false`，长期目标 wrap 默认 `true`，保持旧客户端完全兼容；旧版安卓 v1.1.26 读取 `canComplete = false`、`readyToClaim = false` 不会展示完成/领取按钮）。无新环境变量或 `localStorage` 键。
- **前端静态资源缓存号 (`?v=`)**：已将 `life.html` 引用的 `life.css?v=11` 与 `life.js?v=11` 同步升级为 `?v=12`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步更新 `CORE_GUIDE`。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`npm run check`、`npm test`（全部 11 套后端与旧库双次幂等迁移测试）、`node scripts/test-life-ui.js`（隔离 SQLite + 真实 Chrome 360px 与 1280px 各 24 项共 48 项全通过，无横向溢出）以及 `git diff --check` 全部通过。
- **Git 状态**：功能、迁移与测试提交为 `3cbf8ae` 并已推送至 `origin/main`；本交接文档与索引行随后提交并推送至 `origin/main`（未包含本地未提交的 `android-app/.../LifeProgressScreen.java` 及无关工作区文件）。
- **线上部署状态**：`deployed-aliyun`。已先于 `39.97.40.93` 备份原 7 个文件与在线 SQLite 备份至 `~/wf-life-ongoing.tGB6lmDW/`（备份 `quick_check: ok`），上传 7 个文件校验 SHA-256 一致，`pm2 reload wanderingfiction-api` 重载成功，确认线上 `wf.db` 的 `life_nodes` 已存在 `is_ongoing` 列且 `quick_check: ok`、`/wf/api/health` 正常，公网 `https://wanderingfiction.xyz/life.html`、`life.css?v=12`、`life.js?v=12` SHA-256 与本地完全一致。
- **线上真实登录验收状态**：**尚未完成**——复检内置浏览器访问 `https://wanderingfiction.xyz/life.html` 仍处于未登录态（`#authGate` 可见、`#whoami` 显示「当前未登录」），已按规范停止操作，未模拟会话或复制凭据。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 必须坚守层级不变量：**阶段目标（`is_ongoing = 0`）下不得包含任何长期目标（`is_ongoing = 1`）**，创建、编辑转换与 `wrap` 三处入口均须同步校验；长期目标的 `points` 恒为 `0`，其下新建子项不得继承 `0` 分，须回退默认 `10` 分。
- `life_nodes.kind` 保持仅 `('goal', 'task')` 两值，切勿向 `kind` 新增第三枚举，否则既需重建旧表又会破坏旧版安卓 v1.1.26 客户端。
- 工作区仍保留前序未提交的 `android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java`、`2026-12-10-1645-life-progress-flow-consistency.md` 及索引暂存行，后续提交请继续使用精确路径提交。
