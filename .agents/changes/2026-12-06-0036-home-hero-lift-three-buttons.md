---
timestamp: "2026-12-06 00:36:20 +08:00"
scope: "frontend"
deploy_status: "committed-local"
base_commit: "c9683a8"
summary: "首页主视觉文字块垂直居中，并将下方三栏功能卡片整合为主横幅内三个入口按钮（流浪小说 / 流浪世界书 / PACA）"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
---

# 首页主视觉文字块垂直居中，并将下方三栏功能卡片整合为主横幅内三个入口按钮（流浪小说 / 流浪世界书 / PACA）

## 1. 变更背景与目标 (Why)

按用户审美与首屏构图要求优化首页：将原本沉在横幅底部的 `WanderingFiction` 标题区调整为在横幅内垂直居中（`align-items: center`，兼顾顶部留白与右侧壁画视野），移除横幅下方独立的三栏功能卡片 `.home-pillars`，将「流浪小说」「流浪世界书」「PACA」整合到原「进入写作」位置做成三个精致入口按钮，使桌面端与移动端首页均可在一屏内完整呈现。

## 2. 核心改动定位 (Where & What)

- `index.html`：
  - `.writing-banner` 在桌面端与 `@media (max-width: 660px)` 移动端均改为垂直居中（`align-items: center`）并配置均衡上下留白与视口高度（桌面 `min-height: clamp(500px, calc(100vh - 138px), 740px)`，移动端 `min-height: clamp(460px, calc(100vh - 156px), 620px)`），同步调整 `.writing-banner::after` 居中渐变遮罩保证文字高对比度。
  - 移除 `<section class="home-pillars">` 及其卡片样式；在 `.banner-actions` 内放置三个入口按钮：`流浪小说 →`（`.banner-primary`，`href="wf.html"`）、`流浪世界书 →`（`.banner-secondary`，`href="worldbook.html"`）、`PACA →`（`.banner-secondary`，`href="paca.html"`），桌面端单行均称排布（`min-width: 128px`），660px 以下移动端采用首按钮通栏 + 次按钮双列对称排布并调整眉标字距确保单行不折行。
- `aliyun-backend/site-knowledge.js`：同步更新 `CORE_GUIDE` 中关于首页入口的描述（由“首页三栏功能卡片”更新为“主页主横幅的三个入口按钮”）。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无。
- **前端静态资源缓存号 (`?v=`)**：不涉及（仅改动 `index.html` 内联样式与结构，未修改外部 `.css`/`.js`）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步更新 `CORE_GUIDE`，并通过 `scripts/test-writing-guide.js` 校验。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check && npm run check && npm test`：全部通过（含 `smoke-test`、`test-writer-lock-timeout`、`test-writing-guide` 等）。
  - 视觉截图审查：已检查 `1440×900` 桌面端与 `390×844` 移动端首页截图，单屏呈现、无溢出与断行问题。
- **Git 状态**：基准提交 `c9683a8`，变更提交 `ec55260` 已推送至 `origin/main`。
- **线上部署状态**：`deployed-aliyun`（已发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，备份目录 `/home/tianyang/wf-home-tune.TFedW6`，PM2 `wanderingfiction-api` 已无中断 reload，`https://wanderingfiction.xyz/` SHA-256 `741a25cef15a94005959d97e24950edcf7a9681d11ed5872e080b154b96c69c3` 逐字节一致，线上实拍截图确认无误）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- `scripts/test-writer-lock-timeout.js` 强校验 `index.html` 必须包含 `href="paca.html"`；`scripts/smoke-test.js` 强校验 `index.html` 不含 `<details` 且保留 `site-ui.css`、`site-writing.css`、`site-assistant.css`、`site-assistant.js` 与 `data-wf-page="home"`。
- 调整 `.writing-banner` 对齐方式时，务必同步检查桌面与 `@media (max-width: 660px)` 的 `.writing-banner::after` 渐变方向，确保标题区始终落在深色高对比区域内。
