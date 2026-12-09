---
timestamp: "2026-12-10 00:20:42 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "f5b48a1"
summary: "主线/支线改成可任意位置插入的任务树（上方/下方/里面加目标或事情、由下到上套一层目标、上移下移），新建事情自动进当天清单，没做完顺延到第二天"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/test-life-progress.js"
---

# 主线/支线改成可任意位置插入的任务树（上方/下方/里面加目标或事情、由下到上套一层目标、上移下移），新建事情自动进当天清单，没做完顺延到第二天

## 1. 变更背景与目标 (Why)

用户要求把主线和支线做成任务树：目标可以在任意位置插入（既可以由上到下，也可以由下到上），每个目标下面可以任意添加具体事情，添加的事情自动进入每天要做的事情里。

已向用户确认的两点：

- 事情自动进清单后**当天出现，当天没做完顺延到明天**，不提前堆到未来的日期。
- 主线**保持一条**：任意位置都能加目标，也能在上方套新目标；支线不受影响。

## 2. 核心改动定位 (Where & What)

### `aliyun-backend/routes/life.js`（后端）

- 新增辅助函数 `loadSiblings(userId, parentId, track)`（`parent_id IS ?`，按 `sort_order, created_at, id`）、`writeSiblingOrder(userId, ids)`、`subtreeRelativeDepth(nodeId, userId)`。
- `buildDay()`：自有清单项 SQL 增加 `i.plan_date`；新增顺延查询（`date <= beijingDateKey()` 且 `plan_date < date`、`is_skipped = 0`、`done_at IS NULL`、`source = 'manual'`、`n.track <> 'daily'`、`n.status = 'active'`、当天不存在该节点的任何记录），按 node_id 去重后追加；清单项新增 `carriedFrom`（`plan_date < date ? plan_date : null`）。
- 新增 `findOpenItemForDay(nodeId, userId, date)`（当天自己的未完成记录优先，其次是顺延记录）；`getOwnedDayItem()` 改为按 id + owner 查，顺延记录只有确实是该天显示的那一条时才返回（带 `carried: true`）。
- `POST /wf/api/life/nodes`：新增 `beforeId` / `afterId`（参照节点决定上级与轨道；两者同时给 → 400；参照不存在 → 404；日常参照 → 409；主线根的同级 → 409）、`isRoutine`（随创建生效，`routine_from` 取计划日期且不早于今天）、`planDate`（非法 → 400）；有参照节点时插到上方 / 下方并重排同级；新建 task 且非固定项时在**同一事务**里自动排入 `planDate`（默认今天）的清单（当天满 `MAX_LIFE_DAY_ITEMS` 时不排）；响应新增 `scheduled`、`planDate`。
- 新增 `POST /wf/api/life/nodes/:id/move`（`direction: 'up' | 'down'`，非法 → 400，日常 → 409，到边界返回 `moved: false`）。
- 新增 `POST /wf/api/life/nodes/:id/wrap`（在上方套一层新目标；根节点先挂在原节点下、再把原节点挪进去、最后把新目标放回顶层，以避开「主线只能一条根」的唯一索引；返回 `{ ok, id, tree, wallet }`）。
- `POST /wf/api/life/nodes/:id/complete`（task 分支）：用 `findOpenItemForDay` 找到今天显示的那条记录，标记完成并把 `plan_date` 挪到今天。
- `DELETE /wf/api/life/day/:date/items/:itemId`：改用 `getOwnedDayItem`（顺延记录也能移出，删除原记录后不再顺延）。
- `POST /wf/api/life/day/:date/items/:itemId/done`：顺延记录完成时把 `plan_date` 挪到完成当天。

### `life.js`（前端）

- 状态新增 `state.insert = { nodeId, place, kind, draft, busy }`。
- 新增 `siblingsOf` / `insertOptions` / `defaultInsertOption` / `insertPlaceholder` / `insertHint` / `renderInsertPanel` / `createNodeAt` / `creationMessage` / `submitInsert` / `focusInsertToggle`。
- `nodeActions()`：行内「添加子项」换成「插入 / 收起」按钮（`data-action="toggle-insert"`）；`renderNode()` 在行下渲染 `.node-insert`（位置选项 `.insert-place`、输入框 `.insert-input`、创建 / 详细设置 / 取消、上移 / 下移、提示 `.insert-hint`）。
- 新增操作 `toggle-insert` / `insert-place` / `insert-cancel` / `insert-detail` / `move-node`；`add-child` 已移除。
- `openNodeModal()` 新增 `place` / `anchorId` 与 `mode: 'wrap'`（标题、上下文、保存按钮「套上这一层」、隐藏类型 / 重复 / 固定项）；`submitNodeForm()` 新增 wrap 与按位置创建分支，普通创建改为一次请求带 `isRoutine`，从清单「新建事情」时带 `planDate`。
- `renderDayItem()` 增加 `.chip.carried`「顺延自 X月X日」；`renderDay()` 增加 `.day-carried-note`；`remove-item` 对顺延项提示「已移出清单，以后不再顺延」。
- 事件：document 级 `submit`（`.insert-form` 回车创建）、`input`（记住草稿）、Esc 收起插入栏；`renderAll()` 重绘后把焦点还给插入输入框。

### 其余文件

- `life.css`：新增 `.node-insert` / `.insert-head` / `.insert-title` / `.insert-moves` / `.insert-places` / `.insert-place(.active)` / `.insert-form` / `.insert-input` / `.insert-hint`、`.chip.carried`、`.day-carried-note`；660px 档给 `.insert-place` 40px 触控高度。只用 660 / 720 / 940 / 1160 四档断点与 site-tokens 令牌。
- `life.html`：`life.css?v=6`、`life.js?v=6`；主线 / 支线 / 今日清单说明、登录引导卡片与页脚文案同步。
- `aliyun-backend/site-knowledge.js`、`aliyun-backend/ai-provider.js`：CORE_GUIDE 的「人生进度条」条目与 `pickMockSiteAssistant` 的清单 / 默认回答同步，新增「目标 / 插入 / 任务树 / 套一层 / 上移 / 下移 / 顺延」分支。
- `README.md`：`life.html` 一行说明同步。
- `scripts/test-life-progress.js`：第 4 节改为「新建的事情自动进当天」；第 10 节不再手动排入；新增第 16 节（账号 `life_carol`）覆盖位置插入、上移下移、套目标（含主线根套一层仍只有一条主线）、其他用户 404、事情自动进当天、带 `isRoutine` 创建、从清单新建进 `planDate`、顺延显示与完成 / 撤销 / 移出 / 未来日期 404、日常不参与顺延与套目标；原第 16 节顺延为第 17 节。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API**：
  - `POST /wf/api/life/nodes` 新增入参 `beforeId` / `afterId` / `isRoutine` / `planDate`，响应新增 `scheduled`、`planDate`（旧客户端与安卓端不受影响）。
  - 新增 `POST /wf/api/life/nodes/:id/move`、`POST /wf/api/life/nodes/:id/wrap`。
  - `GET /wf/api/life/day/:date` 清单项新增 `carriedFrom`（没有则为 `null`）；`date <= 今天` 时会带上更早日期未完成的手动记录，未来的日期不带。
  - 顺延记录在 `done` / `DELETE` 时按 `itemId` 定位，允许操作「当天显示的那一条」；完成会把 `plan_date` 挪到完成当天。
- **数据库**：无迁移；`life_nodes.sort_order` 现在是同级的真实顺序（插入 / 移动 / 套目标都会重排同级）。
- **前端静态资源缓存号**：`life.css?v=5 → v=6`、`life.js?v=5 → v=6`（`life.html` 已同步）。线上 Nginx 对 `.css/.js` 缓存 7 天，部署时必须一起发。
- **全站 AI 助手知识库**：`site-knowledge.js` 的 CORE_GUIDE 与 `ai-provider.js` 的本地回答已同步。
- **行为变化**：
  - 通过弹窗或插入栏新建的具体事情会自动排入清单（默认今天；从清单「新建事情」时排入当前查看的日期），原来需要再点一次「排入今日清单」。
  - 主线 / 支线里没做完的事情会顺延到之后的每一天（历史日期 ≤ 今天也会显示），日常与每日固定项不参与。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `node scripts/test-life-progress.js` 通过；`npm run check` 通过（52 个 JS 文件、2 个内联脚本）；`npm test` 全部通过；`git diff --check` 无问题。
  - 本地浏览器验收（临时环境：8789 跑真实后端 + 临时库，8788 托管静态文件并代理 `/wf/api`、注入一次性账号 `life_ui` 的会话）：设定主线；里面 / 上方 / 下方加目标；里面加事情（提示「事情已创建并加入12月10日的清单」、节点显示「已在清单中」）；套一层目标（行内与详细设置两种方式，普通节点 / 支线根）；上移 / 下移；支线根同级插入与上移；详细设置创建每天重复 + 每天自动加入清单的事情；把未完成记录挪到昨天后清单出现「顺延自 12月9日」与顺延提示，完成后积分记在今天、移出后不再顺延；控制台无 warn / error，网络无 failed / 4xx / 5xx。验收后已关闭标签页、停止临时服务（8788 / 8789 已释放）。
  - 未验证：手机端窄视口的实际渲染（只在 660px 档补了 `.insert-place` 的 40px 触控高度）。
- **Git 状态**：基准提交 `f5b48a1`；本次改动已 `git commit`（`859c804`）并 `git push` 到 `origin/main`；本文件与 `INDEX.md` 的发布状态更新随部署后的提交一起推送。
- **线上部署状态**：`deployed-aliyun`（2026-12-10 发布到 `39.97.40.93:/var/www/wanderingfiction`）：
  - 部署前备份 `aliyun-backend/data/backups/wf.db.pre-life-task-tree-20261210-002412.bak`（`integrity_check` 为 ok）。
  - `rsync` 同步本提交的 8 个文件，本地与远端 md5 全部一致；`pm2 restart wanderingfiction-api --update-env` 后进程 online，本机与公网 `/health` 均为 `lifeProgress: true`。
  - 公网 `life.html`、`life.css?v=6`、`life.js?v=6` 均 200，线上 HTML 引用已是 `v=6`。
- **线上真实账号验收**（账号 `Tianyang`；只操作本轮创建的「验收：」前缀节点，没有移动或套裹既有节点）：
  - 主线树：里面 / 上方 / 下方加目标都出现在预期位置；里面加事情、上方加事情自动进入当天清单（提示「事情已创建并加入12月10日的清单」、节点显示「已在清单中」）；上移 / 下移后同级顺序正确；「套一层目标」后新目标顶替原位置、原节点变成它的子项。
  - 支线树：支线根有「上方 / 下方加目标」，在下方加同级目标成功；该目标的「上移」可用、「下移」禁用（已在最后）。
  - 详细设置：在测试目标下创建「每天重复 + 每天自动加入清单」的事情，提示「事情已创建，每天自动进入清单」，节点显示「每天重复 / 每日固定 / 已在清单中」，今天与明天（未来计划，勾选禁用）都出现。
  - 顺延：把两件事从清单「添加事情 → 新建事情」排到昨天（2026-12-09），今天显示「顺延自 12月9日」和「有 2 件事是从之前顺延过来的…」；完成其中一件得 +5 主线积分，撤销后积分回到 0；移出另一件提示「已移出清单，以后不再顺延」，刷新后不再出现。
  - 主线根的插入栏只有「里面加目标 / 里面加事情 / 套一层目标」，没有上移下移。
  - 控制台无 warn / error；网络无 failed / 4xx / 5xx。
  - 清理与回读：删除全部「验收：」节点后，页面与服务器只读查询（`life_nodes` / `life_day_items` / `life_point_ledger`）都没有「验收」残留，也没有孤儿清单项；原有 2 个日常节点、2026-12-09 的 2 条已完成日常、主线根与支线根（`sort_order` 0）不变，积分余额仍是主线 0 / 支线 0 / 日常 110（流水 2 条）。验收标签页已关闭。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 部署时必须同步 `life.html` / `life.css` / `life.js`（缓存号 v=6），否则浏览器会继续用 7 天缓存里的旧脚本，插入栏不会出现。
- 主线根不能有同级：`insertOptions()` 不给主线根「上方 / 下方」和上移下移；后端对主线根同级返回 409。支线根可以有同级。
- 顺延是读时计算，不新建记录：每条未完成的手动记录在之后的每一天显示为「顺延自 原日期」；完成时把记录 `plan_date` 挪到完成当天；移出时删除原记录。日常与 `source = 'routine'` 的固定项不参与顺延。
- 新建事情默认进**今天**的清单；从清单「新建事情」（`fromPicker`）进当前查看的日期；带 `isRoutine` 的事情不直接排入清单，而是每天自动出现。
- 插入栏创建成功后保持打开（方便连续添加），此时该行按钮显示「收起」；Esc 或「取消」收起。
- 线上验收用真实登录账号，只清理本轮创建的测试节点与记录。顺延验收不用改库：切到昨天，用清单「添加事情 → 新建事情」把测试事情排到昨天，今天就会显示「顺延自」。测试事情完成后要撤销完成（会删除当天积分流水），不要给用户留下积分或流水。
- `.workbuddy/` 与 `a-share-daily-review-20261208.html` 是无关的未跟踪文件，不要纳入提交。
