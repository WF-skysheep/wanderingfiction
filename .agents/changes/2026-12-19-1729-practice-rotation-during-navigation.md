---
timestamp: "2026-12-19 17:29:23 +08:00"
scope: "frontend"
deploy_status: "committed-local"
base_commit: "62c27af"
summary: "修复点选练笔题目后立即转屏时错过题首的问题，保留手动滚动和输入优先权"
files_changed:
  - "life.html"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-practice-ui.js"
  - "site-tabs.js"
---

# 修复点选练笔题目后立即转屏时错过题首的问题，保留手动滚动和输入优先权

## 1. 变更背景与目标 (Why)

线上点击题目后立即转屏，有时题首被盖住或视图仍在列表。复测发现浏览器因尺寸变化取消平滑滚动，或继续去旧布局下的目标位置。只判断已经落在题首的滚动位置覆盖不了正在前往题首的情况。

## 2. 核心改动定位 (Where & What)

- `site-tabs.js` 通过 `data-tab-anchor` 的聚焦跟踪题首跳转。ResizeObserver 识别宽度或分区文档位置变化时优先校正进行中的跳转，若用户已经按键、触摸、滚轮、转移焦点或滚到题首则不再跟随这次跳转。
- `scripts/test-practice-ui.js` 添加重开同一题后马上横放和用户主动滚动后转回竖屏的验证，`scripts/smoke-test.js` 对齐缓存版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `practice.html`、`life.html` 均引用 `site-tabs.js?v=3`。人生页无题首标记，不注册题面交互监听。业务入口、数据、存储、API 和 CORE_GUIDE 不变。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 和站点、续写、协作、接力参考、人生、练笔六组浏览器回归通过。
- 本地 Chrome 与 WebKit 在 0/100/290/580ms 四种间隔各 6 次切换。修改前分别有 18/24 和 12/24 次偏移，修改后均为 0/24。两个引擎各 18 次仅改变高度、18 次减少动态效果均通过。
- 延迟详情响应时先横放并返回原题卡，焦点未被回执带走。两种引擎下模拟滚轮、触控、指针、按键和转至草稿框，均未再调用题首滚动。普通滚动仍有中间帧。两页常规 19 次切换的分区起点和阅读中测试通过。
- **线上部署状态**  `committed-local`，先推送到 GitHub，线上部署与验收后回填本节。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 题首定位靠 `scrollToWorkbench` 先聚焦再滚动，不要在接口回执里再次聚焦。进入题首途中遇到用户输入、离开题面或打开弹窗不得再强制定位。仅改变内容高度不触发校正。
