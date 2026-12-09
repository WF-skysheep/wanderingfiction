---
timestamp: "2026-12-09 14:47:12 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "4b5da66"
summary: "人生进度条界面质感升级：总览仪表、图标标签栏、目标树连线、清单/商店卡片与移动端收敛，功能与接口不变"
files_changed:
  - "life.css"
  - "life.html"
  - "life.js"
---

# 人生进度条界面质感升级：总览仪表、图标标签栏、目标树连线、清单/商店卡片与移动端收敛，功能与接口不变

## 1. 变更背景与目标 (Why)

用户要求「把人生进度条的 UI 搞得高级一点」。功能、接口、数据结构一律不动，只升级观感。

方案：沿用全站「暗夜活字」体系（`site-tokens.css` 令牌 + 衬线标题 + 朱砂 / 鎏金），把原来「一堆同款方框」改成有层次的界面——顶部是三张轨道积分卡加主线进度卡的仪表盘，标签栏带图标与计数，目标树用脊线 + 横线画出层级，清单与商店各自有轨道色识别。

## 2. 核心改动定位 (Where & What)

- `life.css`：整文件重写。
  - 新增 `body[data-wf-page="life"] *, ::before, ::after { box-sizing: border-box }`（与 `wf.css` / `worldbook.css` 一致）。这修掉了此前弹窗里 `width:100%` 的输入框带内边距撑出横向滚动条的问题。
  - 总览 `#walletBar`：三张积分卡 `.wallet-item`（顶部轨道色发丝线、衬线大数字、`.wallet-label` 内联 SVG 图标）+ 主线进度卡 `.meter`（`.meter-title` / `.meter-figure` / `.meter-foot`；10 段刻度用 `mask-image: repeating-linear-gradient`）。
  - 标签栏 `.tabs` 改为 sticky（`top: 10px` + `backdrop-filter`）；`.tab.active` 为朱砂渐变底加底部 2px 高亮；`.tab-count` 徽标。
  - 目标树：`.node` 用 `border-left: 2px solid var(--track)` 作轨道色；`.node-children > .node::before` 画脊线与横线，线止于最后一个子项；`.node[data-depth="0"]` 顶层节点放大衬线标题、加粗进度条。
  - 清单：`.day-stat`（完成度小条）、`.day-group h3` 衬线加分隔线、`.day-check` 方形勾选。
  - 商店：`.shelf` 顶部渐变发丝线、`.reward-cost` 大号衬线价格、`.reward-progress`「还差多少分」小进度条；积分不足时 `.reward-actions button:first-child:disabled` 改中性色，不再是一整条暗红块。
  - 颜色 / 圆角 / 阴影 / 动效全部引用 `site-tokens.css` 令牌，派生色用 `color-mix`；断点仍只有 660 / 720 / 940 / 1160。移动端（≤660）三个积分卡压成一行、日期切换一行不换行、勾选与折叠按钮 44px 触控目标。
  - 保留不变：`body.life-modal-open .wfai-root { display: none }`（弹窗打开时 AI 助手按钮让位）、`.toast` 底部居中。
- `life.html`：横幅加 `<p class="eyebrow">Life Progress</p>`；五个分区标题加 eyebrow（Today / Main Line / Side Quests / Routines / Life Shop）；未登录引导卡加 `data-track` 与 `<i>01</i>` 编号；缓存号 `life.css?v=2 → v=3`、`life.js?v=2 → v=3`。DOM id 与 `data-action` 全部不变。
- `life.js`：
  - 新增 `ICONS`（五个分区 / 轨道的内联 SVG）。
  - `renderWallet()`：新结构（`.wallet-label`、`.meter-title` / `.meter-figure` / `.meter-foot`），钱包数字与主线百分比带 `data-count-to`；新增 `animateCounts()`，只在数值变化时做 420ms 缓动，`prefers-reduced-motion` 下直接落值。
  - `renderTabs()`：加图标、`role=tab` 的 `id` / `aria-controls` / `tabindex` 与 `.tab-count`（今日待办数 / 主线百分比 / 支线与日常条数 / 商店可兑奖数）；重绘后若焦点原本在标签栏内，把焦点还给当前标签。新增 `tabCount()`。
  - `renderNode()`：节点加 `data-kind` / `data-depth`，进度拆成 `.node-progress-text` + `.node-progress-percent`。
  - `renderDay()`：当日概览由 `.wallet-item` 改为 `.day-stat`（带完成度小条）。
  - `renderReward()` / `renderShop()`：`.reward-cost`、`.reward-progress`、`.shelf-head` 图标与 `<b>` 余额。
  - 事件：新增 `#tabBar` 的 `keydown`（ArrowLeft / ArrowRight / Home / End 切换标签）。
  - 未改：`handleAction` 的全部动作名、`applyTree` / `applyDay`、所有 API 路径与请求体。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移 / localStorage**：无。读接口仍是 `GET /wf/api/life/tree` → `{ nodes, wallet }`，写接口出入参不变。
- **前端静态资源缓存号 (`?v=`)**：`life.html` 中 `life.css?v=3`、`life.js?v=3`。其他资源（`wf.js?v=20` 等）未动。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：用户可见功能流程未变，不涉及。
- **选择器变化（写测试或后续改样式时注意）**：`#panel-day` 内的当日概览由 `.day-summary .wallet-item` 改为 `.day-stat`；新增 `.wallet-label` `.meter-title` `.meter-figure` `.meter-foot` `.meter-empty` `.tab-label` `.tab-count` `.node-progress-text` `.node-progress-percent` `.day-stat-head` `.reward-cost` `.reward-progress` `.reward-hint`。
- **`box-sizing` 作用域**：整页（含 `site-writing.css` 的 `.home-header` / `.wrap` / 横幅 / 页脚）现在按 border-box 计算，与 wf.html / worldbook.html 一致；`.modal` 的 `width: min(620px, 100%)` 现在包含内边距。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`git diff --check`、`npm run check`、`npm test` 全部通过。
- **本地实机验收**：临时库 `/tmp/wf-life-ui` + 一次性账号 `life_ui`，8789 跑真实后端、8788 托管静态文件并给 `/wf/api` 注入会话 Cookie（验收后已拆除）。桌面 1280×720 与 390×844（同源 iframe 模拟视口）逐个分区截图检查；勾选清单项得分、钱包与主线进度联动、标签栏鼠标点击后焦点保持及方向键 / Home / End 切换、节点弹窗与清单选择弹窗无横向滚动条且打开时 AI 助手按钮让位；控制台与网络无 error、无失败请求。
- **未覆盖**：没有在真机手机浏览器上验收，移动端结论来自 390 宽 iframe 模拟。
- **Git 状态**：基准提交 `4b5da66`；界面升级已 commit 并 push 到 `origin/main`（`abfd380`），本条部署与验收记录随后单独提交推送。
- **线上部署状态**：`deployed-aliyun`。用户确认后于 2026-12-09 22:55（北京时间）执行：先备份生产库（`aliyun-backend/data/backups/wf.db.pre-life-ui-20261209-225528.bak`），再按 `git show --name-only HEAD` 清单 `rsync` 同步 `life.html` / `life.css` / `life.js`（排除 `.agents/`）；未改后端，未重启 pm2。公网 `life.html`、`life.css?v=3`、`life.js?v=3` 均返回 200，`/health` 的 `lifeProgress: true`。
- **线上验收**：真实登录账号 `Tianyang`（内置浏览器已有登录态）只读验收：总览三张积分卡与主线进度卡、五个标签页切换、主线树、生命商店空态与积分明细均按新界面渲染；控制台与网络无 error、无失败请求。验收全程未做写操作，没有创建测试数据，因此无需清理。仍未在真机手机浏览器上验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 部署到阿里云只需同步 `life.html` / `life.css` / `life.js` 三个文件；线上 Nginx 对 `.css` / `.js` 缓存 7 天，必须带 `?v=3`。
- `.node-children > .node::before` 的横线位置（33px；≤660px 为 39px）与 `.node-row` 顶部内边距加 `.node-toggle` 高度的一半绑定：改这两个值要同步改这里，否则连线错位。
- 组件规则要覆盖基础按钮样式时，选择器请带 `body[data-wf-page="life"]` 前缀（基础按钮规则特异性为 0,1,1）。不要把基础规则追加到 `life.css` 末尾去覆盖中段媒体查询。
- 移动端 `.wallet-item small`（「今日获得 …」那行）被隐藏；需要时在 ≤660 的媒体查询里放开。
- 标签栏是 sticky，整页截图会出现两次标签栏，属截图拼接现象，不是重复渲染。
- `.workbuddy/` 与 `a-share-daily-review-20261208.html` 是与本任务无关的未跟踪文件，不要纳入提交。
