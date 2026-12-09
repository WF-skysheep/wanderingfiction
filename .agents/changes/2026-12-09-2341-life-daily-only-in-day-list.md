---
timestamp: "2026-12-09 23:41:40 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "d7a19ec"
summary: "日常只在每天的清单里体现：去掉日常标签页，日常按天新建/编辑/删除，只在加入当天出现，勾「每天重复」才每天自动进清单；后端新增按天建日常接口并拒绝通用入口"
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

# 日常只在每天的清单里体现：去掉日常标签页，日常按天新建/编辑/删除，只在加入当天出现，勾「每天重复」才每天自动进清单

## 1. 变更背景与目标 (Why)

用户反馈「日常的逻辑不对，日常只在每天体现」，并确认两点：

1. 去掉「日常」标签页，日常只出现在每日清单里；新建、编辑、删除都在清单里做。
2. 日常事情只在加入的那一天出现；勾「每天重复」才每天自动进清单。

上一轮把日常改成了「平铺的长期列表」，但日常仍然是一份常驻的节点清单，和「只在每天体现」不符。本轮把日常从「长期存在的节点列表」改成「按天存在的清单项」：

- 新增按天建日常的专用接口，在同一个事务里建节点并排进当天，避免产生看不见的孤儿节点；通用建节点与排入清单接口一律拒绝日常。
- 目标树响应不再含日常节点（日常按天累积，树响应和每次 `refresh()` 不会越拉越大），前端编辑 / 删除日常直接用清单项数据。
- 2026-12-09 只读核查线上 `wf.db`：日常只有 2 个一次性 task（「整理并倒垃圾」「洗咖啡杯」，均为 2026-12-09 创建并完成），没有日常 goal、没有日常重复节点，不需要数据迁移。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/life.js`：
  - 顶部新增 `formatBeijingTime` 引入与 `dateKeyOffset(days)`（按北京时间偏移后取日期）。
  - `buildTree()`：`loadNodeRows(userId).filter((row) => row.track !== 'daily')`，目标树只含主线与支线。
  - `materializeRoutineItems()`：条件改为 `kind = 'task' AND repeat_mode = 'daily' AND (is_routine = 1 OR track = 'daily') AND status = 'active' AND COALESCE(routine_from, substr(created_at, 1, 10)) <= ?`。日常的「每天重复」本身就是固定项；旧的日常重复节点没有 `routine_from` 时按创建日期兜底（`nowIso()` 是北京时间，取前 10 位即北京日期）。
  - `buildDay()`：清单项 SQL 多选 `n.status`，响应新增 `status`；算路径用的 `byId` 只加载非日常节点。
  - `POST /wf/api/life/nodes`：日常一律 `409 日常只在每天的清单里新建`（不再区分「建目标 / 挂上级」）；节点总数上限只统计 `track <> 'daily'`。
  - `POST /wf/api/life/nodes/:id`：日常强制 `is_routine = repeat === 'daily'`（忽略请求里的 `isRoutine`），`routine_from` 缺失时取该节点最早的清单项日期，否则今天；`wasRoutine` 把日常的 `repeat_mode = 'daily'` 也算进去；关闭重复时日常保留今天这一次，只删 `plan_date >= dateKeyOffset(1)` 且未完成的项（主线 / 支线仍是 `source = 'routine' AND plan_date >= 今天`）。
  - 新增 `POST /wf/api/life/day/:date/daily`（body：`title`、`description`、`points`、`repeat`）：`db.transaction(...).immediate()` 里建日常 task（顶层、`parent_id = NULL`）并排入当天；`repeat = 'daily'` 时 `is_routine = 1`、`routine_from = date`、清单项 `source = 'routine'`，否则 `source = 'manual'`；校验日期、名称、说明、重复方式、积分与当天 `MAX_LIFE_DAY_ITEMS`；返回 `{ ok, id, day, tree, wallet }`。
  - `POST /wf/api/life/day/:date/items`：日常节点返回 `409 日常只在每天的清单里新建`。
  - `DELETE /wf/api/life/day/:date/items/:itemId`：`source = 'routine'` 或日常重复项 → `is_skipped = 1`（只跳过当天）；日常一次性项 → 删除该节点（清单项随之删除）；其余 → 删除清单项。
- `life.js`：
  - 新增 `TREE_TRACKS = ['main', 'side']`；`TABS` 与 `EMPTY_TRACK` 去掉日常；新增 `dayItemById()`、`dailyNodeFromItem()`（用清单项数据拼出节点，`childCount: 0`）。
  - `renderAll()` 只对 `TREE_TRACKS` 调 `renderTrack`；`tabCount()` 去掉日常分支；`renderTrack()` 改回 `rootsOf(track)`，删除 `dailyTasks()`。
  - `renderDayItem()`：日常项显示「编辑」「删除」；一次性日常不显示「移出」（移出就是删除），每天重复的日常可「移出」（跳过当天）；日常项不显示 crumb。
  - `renderDay()`：日常分组常驻，带「新建日常」按钮（`data-action="new-daily"`）与空态 `.day-group-empty`；当天完全没有清单项时追加 `.day-empty-note`（替换原来的 `.empty` 大块，「添加事情」按钮在分区标题栏里始终可见）。
  - `placementContext()` 日常文案改为「日常只在加入的这一天出现；设为每天重复后，每天自动进入清单。」；`fillParentSelect()` 去掉日常分支；`syncNodeForm()` 对日常隐藏「每天自动加入清单」（`#nodeRoutineField`）。
  - `openNodeModal()` 接受 `node` 参数；日常时 `lockParent`、标题为「新建日常」/「编辑日常」，轨道下拉只列 `TREE_TRACKS`。
  - `submitNodeForm()`：日常新建走 `POST /life/day/${state.date}/daily`；日常编辑不传 `isRoutine`；`deleteNode(nodeId, node = nodeById(nodeId))`；弹窗删除按钮传 `modal.node`。
  - `renderPicker()` 排除日常、只按 `TREE_TRACKS` 分组，crumb 去掉「日常」分支；`openPicker()` 提示改为「从主线、支线里选择具体事情，或直接新建一件事；日常请在清单的「日常」分组里新建。」。
  - `handleAction` 新增 `new-daily`、`edit-daily`、`delete-daily`。
- `life.html`：删除 `#panel-daily` 整段（含 `#tree-daily`）；引导卡 03、今日清单说明、页脚文案改为「日常只在每天的清单里出现」；缓存号 `life.css?v=4 → v=5`、`life.js?v=4 → v=5`。
- `life.css`：删除 `.node[data-track="daily"]` 规则；两端对齐与下边框移到 `.day-group-head`，`.day-group h3` 去掉边框；新增 `.day-group-empty`、`.day-empty-note`（颜色字号全部用 `site-tokens.css` / `--life-*` 令牌）。
- `aliyun-backend/site-knowledge.js`（`CORE_GUIDE`）、`aliyun-backend/ai-provider.js`（`pickMockSiteAssistant()` 两条兜底回答）、`README.md`：文案同步为「日常没有长期目标，只在每天的清单里出现；日常在清单的「日常」分组里新建，设为每天重复就每天自动进入清单」。
- `scripts/test-life-progress.js`：日常场景改用 `createDaily(date, body)`；新增断言——通用建节点拒绝日常、日常不进目标树、日常不能从目标树排入、每天重复的日常第二天自动出现且不补到加入之前、一次性日常不带到第二天、移出即删除、重复项移出只跳过当天、改成每天重复再改回仅一次、忽略 `isRoutine` 开关、未登录 401、输入校验 400、跨用户 404；每日固定项场景改用支线任务 `sideHabit`；日常奖励积分改为 5（日常余额由 11 变为 8）。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API**：
  - 新增 `POST /wf/api/life/day/:date/daily`（入参 `title` / `description` / `points` / `repeat`，出参 `{ ok, id, day, tree, wallet }`）。
  - `POST /wf/api/life/nodes` 与 `POST /wf/api/life/day/:date/items` 对日常返回 `409 日常只在每天的清单里新建`（上一轮的 `409 日常只有具体事情，没有长期目标` 被替换）。
  - `GET /wf/api/life/tree` 不再返回日常节点，字段结构不变；`GET /wf/api/life/day/:date` 的清单项新增 `status`。
  - `DELETE /wf/api/life/day/:date/items/:itemId` 对日常一次性项会删除节点本身。
- **数据结构 / SQLite 迁移 / localStorage**：无。`life_nodes`、`life_day_items` 与 `002_life.sql` 未改。
- **前端静态资源缓存号 (`?v=`)**：`life.html` 中 `life.css?v=5`、`life.js?v=5`（线上 Nginx 对 `.css` / `.js` 缓存 7 天；线上当前仍是 `?v=4`）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 `CORE_GUIDE`；`ai-provider.js` 的兜底回答同步。
- **选择器**：移除 `#panel-daily`、`#tree-daily`；新增 `.day-group-head`、`.day-group-empty`、`.day-empty-note` 与 `[data-action="new-daily" | "edit-daily" | "delete-daily"]`。
- **旧数据形态**：旧的日常重复节点（`repeat_mode = 'daily'` 但 `is_routine = 0`）现在按固定项处理，从创建日期起每天进清单；旧的日常节点不再出现在任何目标树里，只能在它们已有清单项的日期看到。线上当前没有这类节点。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`git diff --check`、`npm run check`（Syntax check passed，52 JS files）、`node scripts/test-life-progress.js`（`life progress test passed`，exit 0）、`npm test`（4 个测试全部 pass，exit 0）。
- **本地实机验收**：临时环境 `/tmp/wf-life-ui`（8789 真实后端 + 8788 注入会话的静态代理，一次性账号 `life_ui`，验收后已停进程并删除目录）。结果：
  - 标签栏只有「今日清单 / 主线 / 支线 / 生命商店」，`#panel-daily`、`#tab-daily` 均为 0；目标树面板里没有日常节点。
  - 日常分组常驻并带「新建日常」；一次性日常显示「编辑」「删除」（无「移出」），每天重复的日常显示「每天」标签与「移出」「编辑」「删除」；日常项没有 crumb。
  - 「新建日常」弹窗：标题「新建日常」，提示「日常只在加入的这一天出现；设为每天重复后，每天自动进入清单。」，轨道 / 上级、类型、「每天自动加入清单」都隐藏，重复默认「仅一次」，积分标签「完成积分（日常）」，按钮「创建」；「编辑日常」弹窗标题与数据回填正确，带「删除」按钮。
  - 跨天：一次性日常只在今天出现；每天重复的日常今天和明天都有，不补到前一天（12-08 为空）；明天「移出」后当天消失、今天仍在、再看明天也不回来；改成「仅一次」后今天保留、明天清掉；「删除」后今天与明天都没有。
  - 空态：没有清单项的日期只显示日常分组与两条提示文案。
  - 选择弹窗只有主线、支线两组，不含日常，提示文案正确。
  - seed 时通用接口建日常返回 `409`；控制台无 warn / error，网络无 failed / 4xx / 5xx。
- **Git 状态**：基准提交 `d7a19ec`；本轮 8 个文件与本文档、`INDEX.md` 一起 commit 并 push 到 `origin/main`（`4b837d8`）；本条部署与验收记录随后单独提交推送。
- **线上部署状态**：`deployed-aliyun`。用户确认后于 2026-12-09 23:43–23:45（北京时间）执行：先用 better-sqlite3 在线备份生产库（`aliyun-backend/data/backups/wf.db.pre-life-daily-in-day-20261209-234346.bak`，`integrity_check` 通过），再按 `git show --name-only HEAD` 清单（排除 `.agents/`）`rsync` 同步 8 个文件并比对 md5 一致，然后 `pm2 restart wanderingfiction-api --update-env`。本机与公网 `/health` 的 `lifeProgress: true`；公网 `life.html`、`life.css?v=5`、`life.js?v=5` 均 200。
- **线上验收**：真实登录账号 `Tianyang`（内置浏览器已有登录态，页面显示「当前用户：Tianyang」）。
  - 标签栏只有「今日清单 / 主线 0% / 支线 1 / 生命商店」，`#panel-daily`、`#tab-daily` 均为 0；主线 / 支线面板里没有日常节点。
  - 日常分组常驻并带「新建日常」；既有 2 条日常（「整理并倒垃圾」「洗咖啡杯」，均已完成）显示「编辑」「删除」，已完成的不显示「移出」。
  - 「新建日常」弹窗：标题与提示文案正确，轨道 / 上级、类型、「每天自动加入清单」都隐藏，重复默认「仅一次」，积分标签「完成积分（日常）」。
  - 一次性日常「验收：日常按天」只在 12-09 出现，12-10 没有；每天重复的日常「验收：日常每天重复」在 12-09 带「每天」标签与「移出」，12-10 自动出现，12-08 不补；在 12-10「移出」后当天消失、12-09 仍在、再看 12-10 也不回来。
  - 「验收：日常改回仅一次」（每天重复）改成「仅一次」后，12-09 保留（去掉「每天」标签与「移出」），12-10 清空。
  - 删除三条测试日常后，12-09 只剩既有 2 条，12-10 为空。
  - 选择弹窗提示文案正确、不含日常；该账号目标树里只有目标、没有可排入的具体事情，所以列表显示「没有可以添加的事情。点下方“新建事情”直接创建一个。」。
  - 控制台无 warn / error；网络里唯一的 4xx 是我自己误用相对路径打到静态站点的两条 404（`wanderingfiction.xyz/wf/api/...`，未到后端），应用自身请求无失败。
  - 服务器只读回读：`life_nodes` 没有「验收」字样节点（0），`life_point_ledger` 没有「验收」流水（0）；日常节点仍是原有 2 条（均为 completed / once），清单项只有 2026-12-09 的 2 条（均已完成、0 条跳过）；日常积分余额 110 未变；23:00 之后唯一的积分流水是既有的「洗咖啡杯」+10。
- **未覆盖**：没有在真机手机浏览器上验收。线上没有直接调接口验证 `409 日常只在每天的清单里新建`：内置浏览器的页面脚本不允许跨站请求 `api.wanderingfiction.xyz`，我误用相对路径时打到了静态站点（返回 HTML 404）。该拦截由同一份代码（md5 一致）在本地真实后端与 `scripts/test-life-progress.js` 验证过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 日常节点不在 `GET /wf/api/life/tree` 里：前端任何需要日常节点的地方都必须从清单项（`state.day.items`）取，不能用 `nodeById()`；后端任何需要日常节点的逻辑都要直接查库。
- 日常只能通过 `POST /wf/api/life/day/:date/daily` 创建（建节点与排入当天同一事务）。通用接口的 `409` 与前端 `new-daily` 入口要成对保留：只改前端会让直接调 API 仍能建出看不见的日常节点，只改后端会让界面没有入口。
- 日常的「每天重复」就是固定项：`is_routine` 由后端按 `repeat` 强制，前端隐藏 `#nodeRoutineField`；不要给日常恢复这个开关，也不要让日常编辑请求传 `isRoutine`。
- 一次性日常没有「移出」（移出等于删除这件事）；每天重复的日常「移出」只跳过当天（`is_skipped = 1`）。
- 日常改成「仅一次」时保留今天这一次，只清掉明天起未完成的项；改成「每天重复」从改的那天起算，不补到之前。
- 日常节点不占 `MAX_LIFE_NODES_PER_USER`（2000），只受每天 `MAX_LIFE_DAY_ITEMS`（100）约束。日常按天累积会让 `life_nodes` 持续增长，以后若做清理或归档，注意别破坏 `life_day_items.node_id` 的引用。
- 部署时 `life.html` 的 `?v=5` 必须与 `life.css` / `life.js` 一起同步，否则线上会拿到 7 天缓存的 v4。
- 线上 API 基址是 `https://api.wanderingfiction.xyz`（`life.js` 的 `API_BASES` / `fallbackApiBases()`），静态站点 `wanderingfiction.xyz` 上没有 `/wf/api/...`；想在浏览器里用页面会话直接调接口时必须用绝对地址，否则会拿到 HTML 404。
- 前序文档的约束继续有效：不要下调 `.wfai-root` 的 `z-index`；`.toast` 保持底部居中；不要把基础规则追加到 `life.css` 末尾去覆盖中段媒体查询；`.workbuddy/` 与 `a-share-daily-review-20261208.html` 不得纳入提交。
- 安卓端仍是旧版 PACA 每日节律（`routes/paca.js`），本轮未涉及。
