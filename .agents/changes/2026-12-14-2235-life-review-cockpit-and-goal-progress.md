---
timestamp: "2026-12-14 22:35:05 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "b212e96"
summary: "人生进度条升级四标签架构，新增「复盘」驾驶舱（热力图、周月三轨趋势、目标精力分布与里程碑）及目标页进度可视化"
files_changed:
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.html"
  - "life.css"
  - "life.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
---

# 人生进度条升级四标签架构，新增「复盘」驾驶舱（热力图、周月三轨趋势、目标精力分布与里程碑）及目标页进度可视化

## 1. 变更背景与目标 (Why)

此前「人生进度条」仅能按单天翻看清单与最近 60 笔流水，缺少长期复盘视角、连续推进反馈与直观的进度可视化。经与用户按 `/grill-me` 对齐需求后，将主导航升级为四标签闭环（`今日清单 | 目标 | 复盘 | 生命商店`），在保持「今日清单」极简节奏的前提下新增「复盘」驾驶舱，并在「目标」工作台补齐阶段目标进度条与长期目标近期节奏可视化。全程基于现有 `life_nodes` / `life_day_items` / `life_point_ledger` 表聚合计算，无需改表迁移，历史数据上线即刻点亮。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/life.js`：
  - 新增日期工具 `weekStartMonday`、`shiftMonthKey`、`resolveDayKey`（引入 `beijingDateKeyFromTimestamp`）。
  - 增强 `buildTree(userId)`：在原有树聚合基础上向上汇总近 30 天正向积分与活跃日期（含 0 分完成），为每个 `kind === 'goal'` 节点附加向后兼容字段 `recent: { points7, points30, activeDays30, spark14, spark14Active }`，并在返回对象中补充 `today`（北京时间日期键）。
  - 新增 `buildReview(userId)` 与路由 `GET /wf/api/life/review`：一次性聚合近一年稀疏活跃日 `heatmapDays`、按全部/主线/支线/日常分轨的连续推进统计 `streaks`（今日未打卡前承接截至昨天的连击并标记 `pendingToday`、统计历史最长连击）、近 12 自然周（周一至周日）`weekly` 与近 12 自然月 `monthly` 三轨堆叠数据、`7d / 30d / 90d / all` 四档周期汇总（含较上一等长周期增减 `deltaPoints`）及目标精力分布 `goals`（主线展开至一级子目标，直属项归主线根，支线按顶层支线）、以及仅收录真实已完成阶段目标的 `milestones` 时间线。正向统计严格排除商店 `redeem` 扣分，且 `doneCount` 去重合并清单完成与目标直完成（含 0 分完成）。
- `aliyun-backend/site-knowledge.js`：更新 `CORE_GUIDE` 中人生进度条段落，同步四标签结构、「复盘」驾驶舱与目标页进度条/近 14 天节奏条说明。
- `life.html`：新增 `#panel-review` 与 `#reviewRoot` 容器，更新元描述与页脚文案，静态资源缓存号升至 `life.css?v=14` 与 `life.js?v=15`。
- `life.js`：
  - `TABS` 与 `ICONS` 扩展至 4 个主标签（新增 `review`）；新增竞态安全的 `loadReview`、`loadReviewDayDetail` 与完整渲染器 `renderReview` / `renderReviewHeatmap` / `renderHeatmapPreview` / `renderReviewTrend` / `renderReviewGoalDistribution` / `renderReviewMilestones`。
  - `handleAction` 新增 `retry-review`、`review-range`、`review-track`、`review-trend-mode`、`review-select-day`、`review-close-day`、`review-open-day`、`review-goto-goal`。点击热力图格子展开当日摘要并异步拉取当日完成事项预览，支持一键跳转该日清单；点击目标分布行或里程碑条目直达对应目标详情。
  - `renderGoalDetail` 与 `renderSubgoalRow` 补齐两类目标可视化：阶段目标展示线性进度条（`.goal-progress-card` / `.subgoal-mini-meter`）与百分比；长期目标展示近 7 天/30 天获分、30 天活跃天数、状态胶囊与近 14 天迷你节奏柱（`.goal-momentum-card` / `.goal-spark14`）。
- `life.css`：`.tabs` 改为 `repeat(4, minmax(0, 1fr))` 并适配 360px 窄屏四标签；新增目标进度卡片、近 14 天迷你节奏条、复盘驾驶舱 KPI 卡片、自适应轨道色阶 5 档热力图（`.heatmap-scroll` 横向滚动且默认停在最近日期）、12 柱三轨堆叠趋势图、目标分布与里程碑时间线样式，严格遵守全站 `1160 / 940 / 720 / 660` 四档断点。
- `scripts/test-life-progress.js`：新增第 20 组测试，验证 `GET /wf/api/life/review`（0 分完成活跃、商店兑换不扣减、昨日连击承接 `pendingToday`、主线一级子目标展开分布、里程碑纯净性、12 周/12 月桶）及 `tree.nodes[].recent` 子树汇总。
- `scripts/test-life-ui.js`：更新四标签布局断言，补充长期目标近 14 天节奏条与阶段目标线性进度条断言，并新增 360px/1280px 双视口复盘驾驶舱端到端测试（失败重试、周期/轨道/周月切换、热力图点查摘要、目标分布与里程碑跳转、跳转该日清单、全程 `scrollWidth <= width` 无溢出）。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - 无 SQLite 表结构变更（复用既有 `life_nodes`、`life_day_items`、`life_point_ledger` 与既有索引）。
  - 新增只读鉴权接口 `GET /wf/api/life/review`，返回 `{ today, heatmapStart, heatmapDays, streaks, weekly, monthly, ranges, milestones }`。
  - `GET /wf/api/life/tree` 顶层新增向后兼容字段 `today`，且 `kind === 'goal'` 节点新增向后兼容字段 `recent`，不破坏旧版安卓 v1.1.26 及既有客户端调用。
- **前端静态资源缓存号 (`?v=`)**：已将 `life.html` 中的引用同步更新为 `./life.css?v=14` 和 `./life.js?v=15`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步更新 `CORE_GUIDE` 人生进度条说明并随后端热重载生效。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run check` 通过（53 个 JS 文件 + 2 处内联脚本）。
  - `npm test` 全部 11 组服务端与功能测试通过（含 `scripts/test-life-progress.js` 新增第 20 组复盘与节奏断言）。
  - `node scripts/test-life-ui.js` 在真实无头 Chrome 中 20/20 全通过（360px 手机端 10/10 + 1280px 桌面端 10/10，含零横向溢出校验）。
  - `git diff --check` 无空白/格式错误。
  - 线上实测 `http://127.0.0.1:8788/wf/api/health` 返回 `{"ok":true,...}`，`https://api.wanderingfiction.xyz/wf/api/life/review` 返回 `401`（路由注册且鉴权生效），本地/阿里云服务器/公网 HTTPS 的 `life.html`、`life.css?v=14`、`life.js?v=15` 三端 SHA-256 完全一致。
  - **线上真实登录账号交互验收**：未执行（当前浏览器环境无已登录正式账号会话，按 `AGENTS.md` 规则未伪造会话或复制凭据）。
- **Git 状态**：代码改动已提交并推送至 `origin/main`（提交 `b212e96`）；工作区保留前序无关改动未混入提交。
- **线上部署状态**：`deployed-aliyun`（已备份旧版至 `/var/www/wanderingfiction/.backups/20261214-223444/`，同步 5 个生产文件至 `39.97.40.93:/var/www/wanderingfiction` 并执行 `pm2 reload wanderingfiction-api --update-env`）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **复盘正向统计不变量**：`buildReview` 聚合正向积分必须严格过滤 `reason IN ('task', 'goal') AND delta > 0`，绝不能把 `redeem` 负分纳入；计算 `doneCount` 时需继续通过 `countedOnceNodeIds` 对「清单完成的单次任务」和「目标页直接完成的单次任务」去重，避免双计或漏计 0 分完成。
- **连续推进（Streak）承接规则**：若当天尚未完成任何事项但昨日有推进，`streaks[filter].current` 应承接截至昨天的连击数并设 `pendingToday = true`，防止用户每天早上看到连续天数归零。
- **主线精力分布口径**：由于主线仅有一个根节点，`resolveGoalBucket` 约定在主线有子目标时展开到一级子目标（主线直属项单独归入 `${mainRoot.title}（主线直属）`），与顶层支线并列排行；修改前需与用户确认。
- **前端样式与响应式约束**：`.heatmap-cell`、`.seg-btn`、`.dist-row`、`.milestone-item` 位于 `body[data-wf-page="life"]` 下，必须显式覆盖全局按钮的朱红实底与 `min-height`；热力图（`.heatmap-scroll`）与 360px 趋势图（`.trend-chart`）必须维持容器内部横向滚动，禁止导致页面 `documentElement.scrollWidth > innerWidth`。
- **仓库暂存区注意**：本地工作区仍存在前序会话留下的未发布文件（`2026-12-10-1645-life-progress-flow-consistency.md`、`INDEX.md` 中 Dec 10 行、`LifeProgressScreen.java` 等），后续提交须继续使用 `git commit --only` 避免误带。
