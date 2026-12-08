---
timestamp: "2026-12-09 00:53:16 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "c456c5d"
summary: "把 PACA 大改并更名为「人生进度条」：新增 life_* 数据表与 /wf/api/life 接口、life.html/css/js 五个分区、主线/支线/日常三轨积分与生命商店，并同步全站导航、登录回跳与助手知识"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/server.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "index.html"
  - "paca.html"
  - "package.json"
  - "scripts/smoke-test.js"
  - "scripts/test-server-hardening.js"
  - "scripts/test-writer-lock-timeout.js"
  - "trade/index.html"
  - "trade/reports.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "aliyun-backend/migrations/002_life.sql"
  - "aliyun-backend/routes/life.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/test-life-progress.js"
---

# 把 PACA 大改并更名为「人生进度条」：新增 life_* 数据表与 /wf/api/life 接口、life.html/css/js 五个分区、主线/支线/日常三轨积分与生命商店，并同步全站导航、登录回跳与助手知识

## 1. 变更背景与目标 (Why)

用户要求把 PACA 功能整体大改并更名为「人生进度条」，并明确「你看着来吧」（授权自行决定设计细节）。需求要点：

1. 每位用户一条人生主线，主线上有长期目标；主线下可分出分支，分支下还能再分，直到具体的事情；
2. 人生可以有多条支线（探索更广阔的世界），模式与主线相同；
3. 琐碎的日常，也有很多具体事情；
4. 用户设定主线/支线/日常的所有目标与具体事情，每完成一个任务获得用户提前设定好的对应轨道积分；
5. 积分在「生命商店」兑换用户设定的奖励，三种奖励与三种积分互不互通；
6. 具体任务设定到每天；完成长期目标也能获得相应积分。

方案选择：

- 三条轨道统一建模为「目标树」：节点类型 `goal`（可再分）或 `task`（叶子，可排入每日清单），子节点继承上级轨道；主线根唯一且必须是目标（用部分唯一索引保证），支线与日常可有多条顶层节点。
- 积分按轨道分三种；奖励也按轨道分三类且**创建后不可改轨道**，兑换只查同轨道余额，从结构上保证互不通用；余额以 `life_point_ledger` 流水求和为准。
- 只有具体事情可排入每日清单；未来日期只能安排不能完成；「仅一次」的事情完成后从其他日期清单移除；「每天重复」的事情每天完成都发分且不阻塞上级目标，可设为「每日固定」自动进入清单。
- 长期目标在所有非每日重复子项完成后才可完成（UI 显示「领取 N 分」）；撤销完成会收回积分；上级目标已完成时不能撤销其子项；余额允许为负。
- 旧版 PACA 的表与 `/wf/api/paca/*` 接口完整保留，供已安装的安卓客户端继续使用；旧 PACA 数据**不迁移**；`paca.html` 只做跳转。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-shared.js`：新增并导出 `LIFE_TRACKS`（main/side/daily）、`LIFE_TRACK_LABELS`、`LIFE_NODE_KINDS`（goal/task）、`LIFE_REPEAT_MODES`（once/daily）、`MAX_LIFE_NODES_PER_USER=2000`、`MAX_LIFE_NODE_DEPTH=10`、`MAX_LIFE_TITLE_LENGTH=120`、`MAX_LIFE_DESCRIPTION_LENGTH=2000`、`MAX_LIFE_POINTS=100000`、`MAX_LIFE_DAY_ITEMS=100`、`MAX_LIFE_REWARDS_PER_USER=300`、`MAX_LIFE_REWARD_COST=1000000`、`MAX_LIFE_REWARD_STOCK=100000`、`MAX_LIFE_HISTORY_ITEMS=60`、`LIFE_MIN_DATE_KEY='2000-01-01'`、`LIFE_MAX_DATE_KEY='2100-12-31'`。
- `aliyun-backend/migrations/002_life.sql`（新增）：`life_nodes`、`life_day_items`、`life_rewards`、`life_point_ledger`、`life_redemptions` 五张表；关键索引 `idx_life_nodes_main_root`（`WHERE parent_id IS NULL AND track = 'main'` 部分唯一，保证每人一条主线）、`life_day_items UNIQUE(owner_id, plan_date, node_id)`、`idx_life_ledger_award_once`（同一节点+原因+日期只记一次分，防重复发放）。
- `aliyun-backend/db.js`：新增 `ensureLifeTables(db)`（读取并执行 `002_life.sql`），在 `runMigrations` 中 `ensurePacaTables` 之后调用。
- `aliyun-backend/routes/life.js`（新增）：`registerLifeRoutes(app, ctx)`
  - `buildTree(userId)` → `{ nodes, wallet }`；节点含 `track/parentId/kind/title/points/repeat/isRoutine/status/childCount/pendingCount/progress/canComplete/readyToClaim/depth`。进度口径：只统计「仅一次」的事情与无子项的目标，每日重复习惯不计入分母。
  - `buildDay(userId, date)` → `{ date, isFuture, items, summary, earned }`；`materializeRoutineItems` 把「每日固定」的事情自动写进当天清单；`earned` 只统计 `delta > 0`（兑换支出不扣减）；已完成清单项带 `earnedPoints`（实际入账金额）。
  - `awardPoints(userId, node, reason, planDate)` / `revokePoints(userId, nodeId, reason)`：发分与撤销（撤销是删除对应流水，所以撤销后可再次领取）。
  - 路由（均需登录）：`GET /wf/api/life/tree`；`POST /wf/api/life/nodes`；`POST /wf/api/life/nodes/:id`；`DELETE /wf/api/life/nodes/:id`；`POST /wf/api/life/nodes/:id/complete`；`POST /wf/api/life/nodes/:id/reopen`；`GET /wf/api/life/day/:date`；`POST /wf/api/life/day/:date/items`；`DELETE /wf/api/life/day/:date/items/:itemId`；`POST /wf/api/life/day/:date/items/:itemId/done`；`GET /wf/api/life/shop`；`POST /wf/api/life/rewards`；`POST /wf/api/life/rewards/:id`；`DELETE /wf/api/life/rewards/:id`；`POST /wf/api/life/rewards/:id/redeem`；`POST /wf/api/life/redemptions/:id/fulfill`。
- `aliyun-backend/wf-app.js`：引入并注册 `registerLifeRoutes`。
- `aliyun-backend/server.js`：`/health` 增加 `lifeProgress: true`。
- `aliyun-backend/site-knowledge.js`：`CORE_GUIDE` 的 PACA 段改为「人生进度条（life.html）」说明；`SITE_PAGES` 改为 `index.html, wf.html, worldbook.html, life.html`；`ANDROID_GUIDE` 注明安卓仍是旧版 PACA。
- `aliyun-backend/ai-provider.js`：Mock 助手新增 `onPacaPage`（旧版安卓）与 `mentionsLife`（人生进度条）分支，并更新下线提示与兜底文案。
- `life.html` / `life.css` / `life.js`（新增，`?v=1`）：页头导航、登录门（`#authGate`，未登录时隐藏 `#lifeApp`）、积分与主线进度条（`#walletBar`）、五个标签页（今日清单 / 主线 / 支线 / 日常 / 生命商店）、节点弹窗 `#nodeModal`、清单选择弹窗 `#pickerModal`、奖励弹窗 `#rewardModal`、确认弹窗 `#confirmModal`、Toast。动作统一走 `data-action`（`add-root` / `add-child` / `edit-node` / `delete-node` / `complete-node` / `reopen-node` / `schedule-node` / `toggle-done` / `remove-item` / `open-picker` / `picker-add` / `picker-new` / `new-reward` / `edit-reward` / `delete-reward` / `redeem` / `fulfill`）。沿用全站 Nocturne Atelier 设计令牌。弹窗打开时 `syncModalState()` 给 `body` 加 `life-modal-open`，`life.css` 用 `body[data-wf-page="life"].life-modal-open .wfai-root { display: none; }` 让 AI 助手悬浮按钮让位。
- `paca.html`：改为跳转到 `./life.html` 的极简跳转页。
- `index.html`（顶部导航与主横幅按钮）、`wf.html`、`worldbook.html`（导航与页脚）、`trade/index.html`、`trade/reports.html`：入口由 PACA 改为 `life.html`「人生进度条」。
- `wf.js`：登录成功后的 `next` 回跳白名单改为 `^(life\.html|worldbook\.html)(\?[a-zA-Z0-9_=&%-]+)?$`。
- `wf.html`：因 `wf.js` 内容变更，脚本缓存号 `wf.js?v=19` 升至 `?v=20`（线上 Nginx 对 `.js` 缓存 7 天）。
- `scripts/test-life-progress.js`（新增，16 组场景）并加入 `package.json` 的 `test` 脚本。
- `scripts/smoke-test.js`（主页面列表改为 `life.html`）、`scripts/test-writer-lock-timeout.js`（导航断言改为 `life.html`）、`scripts/test-server-hardening.js`（注释更新）。
- `README.md`：功能说明改为人生进度条。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API**：
  - 读取：`GET /wf/api/life/tree` → `{ nodes, wallet }`；`GET /wf/api/life/day/:date` → `{ day }`；`GET /wf/api/life/shop` → `{ wallet, rewards, redemptions, ledger }`。
  - 写入：节点类返回 `{ ok, tree: { nodes, wallet }, wallet }`（新建节点额外带 `id`）；清单类返回 `{ ok, day, tree }`（完成/撤销额外带 `awarded` / `already`）；奖励类返回 `{ ok, wallet }`（兑换额外带 `redemptionId`）。
  - 关键业务约束：主线唯一且必须是目标（409）；已完成的目标不能再加子项（409）；具体事情下面不能再拆分（409）；只有具体事情可排入清单（409）；未来日期不能勾选完成（409）；每天重复的事情只能在当天清单里勾选（409）；上级目标已完成时不能撤销子项（409）；奖励库存为 0 或同轨道积分不足时兑换失败（409，错误文案含「支线积分不足」等）。
- **SQLite**：新增 `life_nodes` / `life_day_items` / `life_rewards` / `life_point_ledger` / `life_redemptions`（`002_life.sql`，由 `ensureLifeTables` 幂等执行）；旧 `paca_*` 表与接口不动。
- **前端静态资源缓存号 (`?v=`)**：新增 `life.css` / `life.js`（首次发布 `?v=1`，线上验收修复悬浮按钮遮挡后升到 `?v=2`）；`wf.js` 因回跳白名单变更，`wf.html` 的引用已从 `wf.js?v=19` 升到 `?v=20`；`site-*.css` / `site-*.js`、`trade.css`、`worldbook.*` 内容未变，缓存号不动；`paca.html` 不再引用旧 PACA 资源。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 `CORE_GUIDE`、`SITE_PAGES`、`ANDROID_GUIDE`。
- **localStorage / Cookie**：无新增键；仍用 `wf_sid` 会话 Cookie 与 `site-config.js` 的 API 基址。
- **安卓端**：未同步改造，仍是旧版 PACA。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check && npm run check`：通过（52 个 JS 文件、2 个内联脚本）。
  - `npm test`：通过（smoke / paragraph / writer-lock / life progress / worldbook / awards / guide / city-cache / trade / server-hardening）。
  - 本地浏览器实机验收（临时后端 8789 + 注入会话的静态代理 8788，本地一次性测试账号 `life_verify`，验收后临时库与代理脚本已删除）：登录态渲染、创建主线→分支→具体事情、支线、日常（每天重复 + 每日固定自动入清单）、排入清单、勾选完成得分、撤销完成、目标领取积分、上级已完成时撤销被拦截、生命商店兑换/库存/兑现、跨轨道积分不可兑换（主线 55 分也换不了 50 分的日常奖励）、清单选择弹窗搜索/新建/加入、移出清单、编辑与删除节点、奖励编辑（类别不可改）与删除、未来日期只可安排、日期切换、未登录引导页。控制台无报错；网络里唯一的 4xx 是故意触发的「上级已完成时撤销子项」409。
- **验收中发现并已修复的缺陷**：
  1. `life.js` 的 `applyTree` 只认写操作返回的 `data.tree`，而 `GET /wf/api/life/tree` 返回 `{ nodes, wallet }`，导致**刷新页面后三棵树空白**（清单与积分正常）。已改为两种结构都接受。
  2. `buildDay` 的 `earned` 把兑换支出也计入，兑换后「当天获得」显示成净额。已改为只统计 `delta > 0`，并补回归断言。
  3. 已完成清单项显示的「已得 N 分」取节点当前积分，改过积分后与实际入账不符。已新增 `earnedPoints`（按流水取实际入账）并补回归断言。
  4. 目标下只有每日重复子项时进度条显示「0 / 0 · 0%」。已改为 `progress.total > 0` 才渲染。
  5. 「新建事情」在主线目标全部已完成时默认选中已禁用的上级且无提示。已改为默认选第一个可选目标，并在弹窗上下文给出明确提示。
  6. （线上发现）改了 `wf.js` 却没升 `wf.html` 的 `?v=`，浏览器沿用 7 天缓存里的旧脚本，登录后不会跳回 `life.html`。已升到 `wf.js?v=20`。
  7. （线上发现）AI 助手悬浮按钮（`.wfai-root`，`z-index: 2147483000`）高于弹窗遮罩（`z-index: 60`），窄视口（实测 640px）下盖住节点弹窗的「创建」按钮导致无法保存。已在人生进度条弹窗打开时隐藏悬浮按钮。
- **Git 状态**：基准提交 `c456c5d`；`156af3a`（功能）、`067b9b9`（`wf.js` 缓存号）、`486f036`（悬浮按钮遮挡修复 + `life` 资源升 `v=2`）均已 `git push` 到 `origin/main`。工作区中与本任务无关的未跟踪文件 `.workbuddy/`、`a-share-daily-review-20261208.html` **未**纳入提交。
- **线上部署状态**：`deployed-aliyun`。生产目录 `/var/www/wanderingfiction` 不是 git 仓库，按 `git show --name-only` 的文件清单用 `rsync -a --files-from` 同步（不整目录覆盖，避免动 `.env` / `data` / `node_modules`）；部署前已备份生产库到 `aliyun-backend/data/backups/wf.db.pre-life-20261209-005953.bak`；`pm2 restart wanderingfiction-api` 后本机 `/health` 返回 `lifeProgress: true`，匿名 `GET /wf/api/life/tree` 返回 401。
- **公网核对**：`https://wanderingfiction.xyz` 的 `life.html` / `life.css?v=2` / `life.js?v=2` / `paca.html` / `index.html` / `wf.html`（已引用 `wf.js?v=20`）/ `worldbook.html` 均 200；`https://api.wanderingfiction.xyz/health` 返回 `lifeProgress: true`，匿名 `/wf/api/life/tree` 401；首页导航已出现「人生进度条」。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **不要把 `life.js` 的 `applyTree` 改回只认 `data.tree`**：读接口 `GET /wf/api/life/tree` 返回 `{ nodes, wallet }`，只有写操作才包一层 `tree`。曾因此导致刷新后三棵树空白（已修，浏览器验收覆盖）。
- **不要把 `GET /wf/api/life/tree` 的返回包成 `{ tree }`**：`scripts/test-life-progress.js` 的 `treeOf()` 直接读 `.data.nodes`。
- `earned`（当天获得）只统计正数流水；清单项的 `earnedPoints` 是实际入账金额，改了事情积分不会跟着变——两者都不要「简化」回节点当前积分。
- 进度条只在 `progress.total > 0` 时渲染：每日重复的子项不计入分母，否则会出现「0 / 0 · 0%」。
- 主线根唯一由 `idx_life_nodes_main_root` 部分唯一索引保证；不要在业务层放开第二条主线。
- 三种积分互不通用靠「奖励 `track` 创建后不可改」+ 兑换只查同轨道余额；不要引入跨轨道抵扣或通用货币。
- 撤销完成是 `DELETE` 对应流水（`revokePoints`），因此撤销后可以再次领取并重新发分，这是设计行为；`idx_life_ledger_award_once` 只防同一日期重复记账。
- 长期目标的完成条件是「所有非每日重复子项已完成」，每日重复子项不阻塞；进度分母也不含它们。
- 旧版 PACA（`paca_*` 表、`/wf/api/paca/*`、`paca.html` 跳转页）必须保留，已安装的安卓客户端仍在用；旧 PACA 数据没有迁移到 `life_*`。
- 安卓端尚未接入人生进度条；如需同步，属于后续独立任务。
- **改了 `wf.js` 必须同步升级 `wf.html` 里的 `wf.js?v=`**：线上 Nginx 对 `.css/.js` 缓存 7 天。本轮曾漏升，浏览器继续用旧脚本，登录后不会自动跳回 `life.html`；已补 `v=20`。
- **生产部署只能按文件清单 `rsync`**：`/var/www/wanderingfiction` 不是 git 仓库，没有 `git pull`；不要整目录同步。
- AI 助手悬浮按钮的层级（2147483000）高于本项目所有弹窗遮罩：人生进度条已用 `life-modal-open` 在弹窗打开时隐藏它；`wf.html` / `worldbook.html` 的弹窗（z-index ≤ 1210）可能存在同类遮挡，属后续可单独处理的事项。
- 线上验收若涉及兑换，会留下一条无法在界面删除的积分流水与兑换记录，需要在生产库按账号与标题精确清理；清理前务必先列出待删行。
- 本轮浏览器验收先在本地临时库完成，线上验收记录见文末。

## 线上验收记录

- **账号与方式**：用户本人在右侧内置浏览器登录真实账号 `Tianyang` 后，由 Agent 在 `https://wanderingfiction.xyz/life.html` 操作（视口 640×682）；聊天中没有传递任何凭据。
- **创建内容（全部带「验收」字样）**：主线 `验收主线`（60 分）→ 分支 `验收分支`（30 分）→ 事情 `验收事情A`（10 分）；主线下的事情 `验收事情B`（5 分）；支线 `验收支线`（20 分）→ 事情 `验收支线事情`（8 分）；日常 `验收日常`（5 分）→ 事情 `验收日常事情`（3 分，每天重复 + 每日固定）；奖励 `验收奖励`（主线，50 分，库存 1）与 `验收跨轨道奖励`（日常，50 分）。
- **验证项**：登录态渲染；每日固定自动进清单；勾选完成后积分 10 / 5 / 8 / 3 分；分支与主线依次「领取 30 分」「领取 60 分」；日常奖励 50 分在主线 105 分时仍显示「还差 47 分」且不可兑换；兑换后主线 55 分、库存 0、出现兑换记录；刷新页面后三棵树与商店数据仍在。控制台与网络无报错。
- **清理**：两个奖励与三条顶层节点（子树、清单项级联）均通过站内正常操作删除，所有完成记录先撤销以收回积分。兑换留下的一条积分流水（`-50 验收奖励`）与一条兑换记录在界面没有删除入口，已在生产库按 `owner_id` + 标题前缀 `验收` 精确删除（删除前先列出待删行，各 1 行）。
- **回读**：页面显示三条轨道均为空态、积分 0 / 0 / 0、商店无奖励、「还没有兑换记录 / 还没有积分记录」；生产库核对 `life_nodes` / `life_day_items` / `life_rewards` / `life_point_ledger` / `life_redemptions` 中该账号记录数均为 0。用户原有作品等数据未触碰。
