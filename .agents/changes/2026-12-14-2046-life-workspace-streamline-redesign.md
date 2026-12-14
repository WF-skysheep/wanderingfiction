---
timestamp: "2026-12-14 20:46:20 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "7eb2094"
summary: "重构人生进度条为三标签清爽工作台：规划与执行分离、左右分栏目标页、极简今日清单（砍专注与冗余控件，留三环）"
files_changed:
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.html"
  - "life.css"
  - "life.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
---

# 重构人生进度条为三标签清爽工作台：规划与执行分离、左右分栏目标页、极简今日清单（砍专注与冗余控件，留三环）

## 1. 变更背景与目标 (Why)

前序多次功能叠加导致人生进度条出现功能重复、逻辑反直觉与界面杂乱三大痛点：主/支线新建事情默认自动塞入今日清单造成规划与执行混杂、树节点盒套盒且 6 方向「＋插入」栏过于繁琐、今日清单堆积了专注正计时、周视图、搜索框、筛选排与厚重整理条等冗余元素。本轮执行结构化减法与视觉重构（净删减超 1000 行代码），确立「规划与执行分离」的直观心智模型，打造清爽的三标签与左右分栏「目标工作台」。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/life.js`：
  - `POST /wf/api/life/nodes` 改为仅在显式传入 `planDate` 或 `schedule: true` 时才为新建非固定具体事情写入 `life_day_items`（`scheduled: false, planDate: ''`）；常规规划创建留在目标池中，不污染今日清单；每日固定习惯（`isRoutine: true`）仍按规则自动物化。保留所有改期、撤销、长期目标及商店幂等接口完全兼容旧客户端。
- `life.html`、`life.css`、`life.js`：
  - 顶部分区由 4 标签收敛为 3 标签：`今日清单`（`#tab-day`）、`目标`（`#tab-goals`，合并原主线与支线）与 `生命商店`（`#tab-shop`）；静态资源缓存号由 `?v=12` 升至 `?v=13`。
  - **全新左右分栏「目标工作台」（`#goalsShell` / `#goalNav` / `#goalDetail`）**：彻底移除原多层嵌套大卡片框、L 形连线与 6 方向「＋插入」栏；左侧为极简目标目录（主线 + 支线目标层级与累计积分，保留 `SIDE_LOOSE_ID` 兜底展示历史未归类顶层支线事情）；右侧为所选目标详情，提供面包屑、长期/阶段徽标、累计已获积分、简洁子目标行内创建（`.subgoal-inline-form`）、常驻一行事情快加框（`.goal-quick-form`，回车连续保存到目标）、扁平事情列表（行内一键「排入今日」/勾选完成/`•••`）及底部自动折叠的已完成区（`.done-fold`）；目标右上角与单条事情的 `•••` 菜单均提供「⤴ 套上层目标」（`data-action="wrap-node"` -> `#nodeModal` `mode='wrap'` -> `POST /wf/api/life/nodes/:id/wrap`，自动遵守长期/阶段层级约束并在套入后聚焦新建上层目标）；`<= 940px` 窄屏提供干净的目录 ⇄ 详情切换。
  - **精简「今日清单」（`#panel-day`）**：移除 `#focusRoom` 专注正计时弹窗与行内专注按钮、移除 `#weekStrip` 重复周视图、移除 `#dayTools` 搜索与筛选排、移除 `#dayTriage` 厚重横幅及挑选弹窗内套娃的「新建事情」入口；保留一套清爽日期切换 +「从目标挑选」（`#pickerModal`）+ 顶置日常快加 + 干净待办列表（温和顺延标与 `•••` 单条改期/5 秒撤销）+ 底部已完成自动折叠（`.day-done-fold`），右侧保留三环完成图（`#daySummary`）、三轨计数、可领取阶段目标与当日入账（`#dayCredits`）。
- `aliyun-backend/site-knowledge.js`：同步精简更新 `CORE_GUIDE` 中的人生进度条三标签骨架、规划与执行分离、目标工作台及今日清单说明。
- `scripts/test-life-progress.js`、`scripts/test-life-ui.js`：同步更新规划不自动塞入今日的后端契约断言，重写 360px/1280px 真实 Chrome 18 项端到端 UI 测试覆盖三标签、切日竞态、三环图、完成折叠、目标工作台、挑选/排期、单条改期撤销与商店幂等。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无数据库表结构变更。`POST /wf/api/life/nodes` 行为调整：不传 `planDate`（且未传 `schedule: true`）新建非固定任务时不再自动写入 `life_day_items`，返回 `scheduled: false, planDate: ""`；旧版安卓 v1.1.26 客户端已根据 `data.optBoolean("scheduled")` 分支提示且在从清单新建时显式传 `planDate`，故完全向后兼容。后端已有的改期/批量接口保留不动。
- **前端静态资源缓存号 (`?v=`)**：已将 `life.html` 引用的 `life.css` 升级至 `?v=13`、`life.js` 升级至 `?v=14`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步更新 `CORE_GUIDE`。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`npm run check`、`npm test`（全部 11 套后端、迁移与冒烟测试）、`node scripts/test-life-ui.js`（隔离 SQLite + 真实 Chrome 360px 与 1280px 各 9 项共 18 项端到端用例全通过，无横向溢出）以及 `git diff --check` 全部通过。
- **Git 状态**：重构与补充「套上层目标」提交分别为 `c080f88`、`7eb2094` 并均已推送至 `origin/main`；本交接文档随后同步更新并推送至 `origin/main`（未包含本地未提交的 `android-app/.../LifeProgressScreen.java` 及无关工作区文件）。
- **线上部署状态**：`deployed-aliyun`。两次发布均先在 `39.97.40.93` 备份原文件（`~/wf-life-redesign.O8cKlnst/original/` 与 `~/wf-life-wrap.123JkyXR/original/`），核对本地/远端及公网 `https://wanderingfiction.xyz/life.html`、`life.css?v=13`、`life.js?v=14` SHA-256 完全一致，`pm2 reload wanderingfiction-api` 重载成功且 `/wf/api/health` 正常。
- **线上真实登录验收状态**：**尚未完成**——内置浏览器此前已确认未处于登录态，未模拟会话或复制凭据；待用户在浏览器登录后可随时按规范执行线上临时数据验收与清理。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 坚守「规划与执行分离」产品原则：`POST /wf/api/life/nodes` 不应再恢复默认自动塞入今日清单；如需直接排入某日请显式传 `planDate`。
- 保持 `目标` 工作台左右分栏的克制视觉（去盒套盒、无 6 方向插入按钮墙）与 `今日清单` 的清爽结构（保留三环图，不再回填专注弹窗或重复日期控件）；保留 `SIDE_LOOSE_ID` 以防历史上直接挂在支线根的任务不可见。
- 工作区仍保留前序未提交的 `android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java`、`2026-12-10-1645-life-progress-flow-consistency.md` 及索引暂存行，后续提交请继续使用精确路径提交。
