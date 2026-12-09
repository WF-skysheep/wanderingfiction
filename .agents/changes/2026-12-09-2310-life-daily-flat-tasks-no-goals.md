---
timestamp: "2026-12-09 23:10:43 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "da5f80f"
summary: "日常轨道去掉长期目标层：前端平铺列出全部日常具体事情并隐藏类型与上级，后端拒绝在日常建目标、挂在上级下或改成目标，同步文案、助手知识与测试"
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

# 日常轨道去掉长期目标层：前端平铺列出全部日常具体事情并隐藏类型与上级，后端拒绝在日常建目标、挂在上级下或改成目标，同步文案、助手知识与测试

## 1. 变更背景与目标 (Why)

用户要求「日常只是日常，没有所谓的长期目标」：日常轨道不应有「长期目标」这一层，只放具体事情。

方案：日常轨道从目标树改为平铺清单。前端日常标签列出全部 `track === 'daily' && kind === 'task'` 的节点，弹窗隐藏「类型」与「所属轨道 / 上级」并把类型锁成具体事情；后端在创建与改类型两处拒绝日常目标。2026-12-09 只读核查线上 `wf.db`：全库没有日常目标节点，因此不需要数据迁移。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/life.js`：
  - `POST /wf/api/life/nodes`（创建节点）：轨道解析之后（`track` 取上级轨道或请求体 `track`）新增 `if (track === 'daily' && (kind !== 'task' || parent))`，返回 `409 日常只有具体事情，没有长期目标`。即日常不能建目标，也不能挂在任何上级下面。
  - `POST /wf/api/life/nodes/:id`（更新节点）：请求体带 `kind` 且与现值不同时，若 `node.track === 'daily' && nextKind !== 'task'`，返回同样的 `409`。更新接口本来就不改轨道，所以主线 / 支线节点不会被挪进日常。
- `life.js`：
  - 新增 `dailyTasks()`：筛出 `track === 'daily' && kind === 'task'` 的全部节点。
  - `renderTrack(track)`：日常用 `dailyTasks()` 平铺渲染，不再用 `rootsOf(track)` 画树；`tabCount()` 日常返回 `dailyTasks().length`。
  - `openNodeModal()`：日常的标题为「新建日常」；`#nodePlacement`（所属轨道 + 上级）在 `modal.lockParent || modal.track === 'daily'` 时隐藏。
  - `syncNodeForm()`：`track === 'daily'` 时把 `#nodeKind` 强制设为 `task` 并 `disabled`，`#nodeKindField` 加 `.hidden`；`placementContext()` 日常返回「日常是平铺的具体事情，没有长期目标。」。
  - `fillParentSelect()`：日常只给「（作为顶层）」一个选项。
  - 清单项 `renderDayItem()` 与选择弹窗 `renderPicker()` 的 crumb：日常节点没有路径时显示「日常」而不是「（顶层）」。
  - `EMPTY_TRACK.daily` 文案改为「直接列出来」。
- `life.html`：类型 `<label>` 加 `id="nodeKindField"`；引导卡 03、日常分区说明、页脚说明改为「日常没有长期目标」；缓存号 `life.css?v=3 → v=4`、`life.js?v=3 → v=4`。
- `life.css`：新增 `.node[data-track="daily"]` 紧凑样式，隐藏日常行的 `.node-toggle` 与 `.node-kind`（颜色、字号全部用 `site-tokens.css` 令牌）。
- `aliyun-backend/site-knowledge.js`（`CORE_GUIDE`）：日常说明改为「日常没有长期目标，直接平铺列出具体事情」；「领取积分」限定为主线与支线的长期目标。
- `aliyun-backend/ai-provider.js`（`pickMockSiteAssistant()` 的兜底回答）：改为「主线和支线可以层层分出长期目标和具体事情；日常直接列出具体事情，没有长期目标」。
- `README.md`：改为「主线与支线目标树、平铺的日常」。
- `scripts/test-life-progress.js`：日常场景改为直接建顶层 task；新增三条 `409` 断言——日常建目标、task 下再拆、task 改成目标（其中「task 下再拆」命中的是既有的「上级必须是目标」检查，不是本轮新增的日常检查）；输入校验用例改用 `track: 'daily'`；层级上限用例改挂在新建的支线根 `deepRoot` 下。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API**：`POST /wf/api/life/nodes` 与 `POST /wf/api/life/nodes/:id` 新增 `409 日常只有具体事情，没有长期目标`。读接口 `GET /wf/api/life/tree` 响应不变（仍返回全部节点，由前端筛日常 task）。
- **数据结构 / SQLite 迁移 / localStorage**：无。`life_nodes` 表结构与 `002_life.sql` 未改（该迁移首行注释仍写「三条目标树」，属历史说明，未动）。
- **前端静态资源缓存号 (`?v=`)**：`life.html` 中 `life.css?v=4`、`life.js?v=4`（线上 Nginx 对 `.css` / `.js` 缓存 7 天）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 `CORE_GUIDE`；`ai-provider.js` 的兜底回答同步。
- **选择器**：新增 `#nodeKindField`（类型字段的 `<label>`）；日常行不再显示 `.node-toggle` 与 `.node-kind`（`display: none`）。
- **未覆盖的旧数据形态**：前端只渲染日常的 `task`。若库里存在遗留的日常 `goal`（及其子项），日常分区不会显示它们；当前线上没有这类数据。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`git diff --check`、`npm run check`、`node scripts/test-life-progress.js`、`npm test` 全部通过。
- **本地实机验收**：临时环境 `/tmp/wf-life-ui`（8789 真实后端 + 8788 注入会话的静态代理，一次性账号 `life_ui`，验收后已拆除）。seed 时建日常目标返回 `409`；日常标签平铺 4 条 task（0 个 goal、0 个 `.node-children`、0 个「添加子项」按钮，折叠按钮与类型标签 `display: none`），标签计数 4；「新建日常」弹窗标题与提示正确，类型与上级字段隐藏、类型锁为 task；编辑日常事情同样隐藏；支线弹窗的类型字段正常显示，切到日常后类型隐藏并锁成 task、上级只剩「（作为顶层）」；清单选择弹窗里日常行的 crumb 显示「日常」；通过弹窗创建「验收：浇花」（每天重复）成功。控制台与网络无 error、无失败请求。
- **未覆盖**：没有在真机手机浏览器上验收；本轮未改移动端规则。
- **Git 状态**：基准提交 `da5f80f`；本轮 8 个文件与本文档一起 commit 并 push 到 `origin/main`（`461748f`）；本条部署与验收记录随后单独提交推送。
- **线上部署状态**：`deployed-aliyun`。用户确认后于 2026-12-09 23:13–23:14（北京时间）执行：先用 better-sqlite3 在线备份生产库（`aliyun-backend/data/backups/wf.db.pre-life-daily-20261209-231302.bak`，`integrity_check` 通过），再按 `git show --name-only HEAD` 清单（排除 `.agents/`）`rsync` 同步 8 个文件并比对 md5 一致，然后 `pm2 restart wanderingfiction-api --update-env`。本机与公网 `/health` 的 `lifeProgress: true`；公网 `life.html`、`life.css?v=4`、`life.js?v=4` 均 200。
- **线上验收**：真实登录账号 `Tianyang`（内置浏览器已有登录态）。日常分区平铺 2 条既有事情（0 个目标、0 个层级、「添加子项」按钮 0 个，折叠按钮与类型标签 `display: none`），标签计数 2；「新建日常」弹窗标题与提示正确，类型与上级字段隐藏、类型锁为 task；创建临时事情「验收：日常平铺」后列表新增一条；用同一会话直接调接口验证拦截——日常建目标 `409 日常只有具体事情，没有长期目标`、在事情下再拆 `409 具体事情下面不能再拆分，请选择目标作为上级`、把事情改成目标 `409 日常只有具体事情，没有长期目标`，随后读树确认没有产生任何目标或子项；最后通过界面删除临时事情并回读，服务器只读查询确认 `life_nodes` 回到 3 条（2 条日常 task + 1 条主线 goal），没有「验收」字样节点，临时节点的清单项与积分流水均为 0。控制台无 error / warn；网络里唯一的 4xx 是故意触发的三条 409。未在真机手机浏览器上验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 日常的「没有目标」是前后端双保险：后端两处 `409` 与前端 `syncNodeForm()` 的 `isDaily` 分支都要保留。只改前端会让旧版页面或直接调 API 仍能建出日常目标；只改后端会让界面出现无法提交的选项。
- 更新接口不支持改轨道，所以不存在「把主线 / 支线目标挪进日常」的路径；若以后新增改轨道能力，必须同时拒绝 `track === 'daily'` 且 `kind !== 'task'` 或带子项的节点。
- `dailyTasks()` 只筛 `kind === 'task'`：以后若要支持遗留日常目标，需要在这里显式处理，否则那些节点会静默消失。
- 部署时 `life.html` 的 `?v=4` 必须与 `life.css` / `life.js` 一起同步，否则线上会拿到 7 天缓存的 v3。
- 前序文档的约束继续有效：不要下调 `.wfai-root` 的 `z-index`；`.toast` 保持底部居中；不要把基础规则追加到 `life.css` 末尾去覆盖中段媒体查询；`.workbuddy/` 与 `a-share-daily-review-20261208.html` 不得纳入提交。
- 安卓端仍是旧版 PACA 每日节律（`routes/paca.js`），本轮未涉及。
