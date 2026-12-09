---
timestamp: "2026-12-10 01:05:08 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "5723adc"
summary: "主线/支线和每个目标不再显示完成百分比进度条，改为显示这棵子树里已完成的目标和事情拿到的积分总和"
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

# 主线/支线和每个目标不再显示完成百分比进度条，改为显示这棵子树里已完成的目标和事情拿到的积分总和

## 1. 变更背景与目标 (Why)

用户指出主线不该显示「完成百分之多少」的进度条，而应统计这条线下已完成的目标和具体事情拿到的积分总和，每条支线同理；经确认，树里所有目标（含下级目标）都按这个口径显示，不再保留百分比进度条。

口径按**积分流水**（`life_point_ledger` 里 `reason IN ('task','goal')` 的正向入账）统计，而不是按节点状态：撤销完成会删除流水、金额同步收回；每天重复的事情每完成一次记一条；节点自己的积分在它完成时也计入它所在的每一级上级。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/life.js`：`buildTree()` 新增按节点汇总的积分流水查询（`awardByNode`），`visit()` 递归累加 `earned`（自己 + 所有下级），节点响应新增 `earnedPoints`；原 `progress`（done / total / percent）字段保留未删。
- `life.js`：新增 `earnedOf(node)`；`renderWallet()` 的主线卡片从 `.meter`（百分比数字 + 进度条 + 「已完成 X / Y 项 / 还差 N 项」）换成 `.line-card`（「已获得 X 分」+ 一句说明，空态改成 `.line-empty`）；`tabCount('main')` 不再返回百分比（主线标签无徽标）；`renderNode()` 把 `.node-progress` 换成 `.node-earned`（有下级的目标显示「已获得 X 分」，事情和没有下级的目标不显示）。
- `life.css`：`.meter` / `.meter-head` / `.meter-title` / `.meter-figure` / `.meter-foot` / `.meter-empty` 与 `.node-progress*` 规则删除，换成 `.line-card` / `.line-head` / `.line-title` / `.line-figure` / `.line-foot` / `.line-empty` 与 `.node-earned`（顶层节点数字用衬线大字）；响应式里的 `.wallet .meter` 改成 `.wallet .line-card`。`.meter-track` / `.meter-fill` 保留（今日清单统计与商店奖励进度还在用）。
- `life.html`：`life.css?v=7`、`life.js?v=7`；`#walletBar` 的 `aria-label` 改为「积分与主线汇总」；主线 / 支线分区说明与页脚补上「已获得」的口径。
- `aliyun-backend/site-knowledge.js`：CORE_GUIDE 的「人生进度条」条目新增一条，说明「已获得」是实际入账积分总和、不再显示百分比。
- `aliyun-backend/ai-provider.js`：`pickMockSiteAssistant` 的积分、任务树与默认回答补上「已获得」口径。
- `README.md`：`life.html` 一行说明补上「每条线按已完成的目标和事情累计积分」。
- `scripts/test-life-progress.js`：新增第 17 节（账号 `life_carol`）覆盖 `earnedPoints`：初始为 0；完成事情后各级上级同步增加；目标自己的积分 + 已完成子项都算；撤销完成同步收回；每天重复的事情每完成一次算一次；删除已完成节点后钱包不变、这条线不再统计它。原第 17 节顺延为第 18 节。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无迁移。`GET /wf/api/life/tree` 及所有写操作返回的 `tree.nodes[]` 新增 `earnedPoints`（数字，前端缺省按 0 处理）；`progress` 字段保留，旧客户端不受影响。
- **前端静态资源缓存号 (`?v=`)**：`life.css?v=6 → v=7`、`life.js?v=6 → v=7`（`life.html` 已同步）。线上 Nginx 对 `.css/.js` 缓存 7 天，部署时必须一起发，否则页面拿不到新的积分显示。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 CORE_GUIDE 与 `ai-provider.js` 的本地回答。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `node --check`（life.js、routes/life.js、ai-provider.js、site-knowledge.js、测试脚本）通过；`git diff --check` 无问题；`node scripts/test-life-progress.js` 通过；`npm run check` 通过（52 个 JS 文件、2 个内联脚本）；`npm test` 全部通过。
  - 本地浏览器验收（临时环境：8789 真实后端 + 临时库，8788 静态 + 代理并注入一次性账号 `life_ui`）：空态卡片正常；建主线 / 分支 / 两件事情后，主线与分支行都显示「已获得 0 分」，主线标签无百分比徽标；完成事情一后主线 20、分支 20；再完成事情二后主线 50；领取分支 50 分后分支 70、主线 100；撤销分支后分支 20、主线 50；两条支线各自统计（支线一 10、支线二 0）。钱包区、主线 / 支线树与标签里没有任何 `%`，也没有残留的 `.meter` / `.node-progress`；控制台无 warn / error，网络无 failed / 4xx / 5xx。验收后已关闭标签页、停止临时服务（8788 / 8789 已释放）。
  - 未验证：手机端窄视口的实际渲染。
- **Git 状态**：基准提交 `5723adc`；本次改动已 `git commit` 并 `git push` 到 `origin/main`（见本文件所在提交）。
- **线上部署状态**：`committed-local`（尚未发布到阿里云 39.97.40.93:/var/www/wanderingfiction；线上仍是 `life.css?v=6` / `life.js?v=6` 的旧版）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 「已获得」按积分流水统计，不是按节点状态：撤销完成会同步减少；每天重复的事情每完成一次算一次；已删除节点的流水（`node_id` 被置空）不再计入任何一条线，但钱包余额不变。
- 节点自己的积分在它完成时也计入它的每一级上级，所以「目标自己的积分 + 它下面已完成的子项」会同时出现在这个目标的数字里。
- 钱包里的「主线积分 / 支线积分」是余额（兑换奖励会扣减），和卡片上的「已获得」不是同一个数，不要混用。
- 主线标签不再有百分比徽标；支线标签仍是支线条数；今日清单统计与商店奖励进度里的进度条没有改。
- 部署时必须同步 `life.html` / `life.css` / `life.js`（缓存号 v=7）。
- `.workbuddy/` 与 `a-share-daily-review-20261208.html` 是无关的未跟踪文件，不要纳入提交。
