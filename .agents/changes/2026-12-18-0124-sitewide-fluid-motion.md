---
timestamp: "2026-12-18 01:24:25 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "45e4259"
summary: "全站七页沿用流浪小说的上浮渐显，统一触屏反馈与减少动态效果偏好，修正正文直链和练笔吸顶定位"
files_changed:
  - "index.html"
  - "life.css"
  - "life.html"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "site-assistant.css"
  - "site-ui.css"
  - "trade/index.html"
  - "trade/reports.html"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "site-motion.css"
---

# 全站七页沿用流浪小说的上浮渐显，统一触屏反馈与减少动态效果偏好，修正正文直链和练笔吸顶定位

## 1. 变更背景与目标 (Why)

用户希望全站复用流浪小说的点击入场体验。过去 `site-ui.css` 只设置时长，只有 `wf.css` 声明了上浮渐显的关键帧和动画名。本次把这两层动效放入全站共用的静态样式，在窄屏和触屏上减小距离。操作、数据读取与焦点切换都不等待动画结束。

## 2. 核心改动定位 (Where & What)

- `index.html`、`wf.html`、`life.html`、`practice.html`、`worldbook.html` 及 `trade/index.html`、`trade/reports.html` 最后加载 `site-motion.css`。首页入口箭头只在可悬停的精细指针下移动。`paca.html` 继续直接跳转，只在落地页面入场。
- `site-motion.css` 中 `wfPageIn` 作用于主区域，`wfCardUp` 作用于横幅、卡片、分区、归档、交易面板与弹窗内容。桌面两层上浮 4/5px，320ms。宽度不超过 720px 或粗指针时上浮 2/3px，260ms。弹窗 170ms，全屏阅读/写作采用 `wfFadeIn`。按钮独立使用 `translate`，按压 80ms，悬停限精细指针。`prefers-reduced-motion: reduce` 关闭动效和滚动过渡。
- `site-ui.css`、`wf.css`、`site-assistant.css`、`life.css`、`practice.css` 去除重复入场、位移或时长。保留任务完成、消息提示和加载状态等有语义的反馈。`wf.js` 的 `scrollToSection` 让五处通知、接力与勋章滚动遵循系统偏好。`.story-entry` 直达作品时保留渐显并消除定位位移。
- `practice.css` 的窄屏标签按文字分配空间，工作台、编辑与报告锚点为吸顶栏留 64px。`practice.js` 的 `activateTab` 仅在吸顶且分区变化时对齐顶部。`keepPromptOnRotation` 利用 ResizeObserver 在宽度变化时校正题首，只对已停靠且未在编辑的工作台生效。
- `scripts/smoke-test.js` 核对七页引入路径、缓存与断点。`scripts/test-site-ui.js`、`scripts/test-practice-ui.js` 校验实际动画、直链、窄屏、旋转、焦点、草稿和长页切换。`scripts/test-continuation-ui.js`、`scripts/test-relay-plaza.js` 同步小说资源版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移** 均无变化。无 Cookie、本地存储、环境变量、应用包或交易逻辑变更。
- **前端静态资源缓存号** `site-ui.css`、`site-motion.css`、`site-assistant.css` 使用 `?v=20261218-flow1`。`wf.css?v=41`、`wf.js?v=48`、`life.css?v=22`、`practice.css?v=2`、`practice.js?v=2` 已同步至对应 HTML。
- **全站 AI 助手知识库** 功能入口、权限和业务流程不变，`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 无需变更。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查** `git diff --check`、`npm run check`、`npm test` 和 `node scripts/test-<名称>.js` 的 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 全部通过。
- **浏览器复测** 隔离数据库下，Chrome 与 WebKit 各 14 组设置 × 7 页面，共 196 次。覆盖 320 至 1440px、触屏横竖屏、断点两侧、减少动态效果。以 animationstart/end 和计算样式核验入场，检查动画期间与结束后横向溢出。另验证快速切换、键盘、助手、目录、阅读位置、清单刷新、练笔编辑与旋转、交易简报切换。未用真实交易数据。
- **Git 状态** 基准 `45e4259`。已推送 `5bdd734` 至 `origin/main` 后发布。
- **线上部署状态** `deployed-aliyun`。阿里云 `/var/www/wanderingfiction` 已核对 15 个前端文件与 `5bdd734` 一致。原备份 `/home/tianyang/backups/wf-motion-app-5bdd7349.lNV41aUD`。首发时已核对 10 个 HTML 响应和 22 个资源，正式账号临时作品及评论清理后回读通过。首次加载时的导航跳动由[后续修正](./2026-12-18-1422-sticky-tab-stability.md)单独记录。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 只给稳定的页面和分区容器入场。避免为刷新频繁的书架行、账本、行情和消息加动画，不拦截导航或等待动效结束才响应操作。保持 `.session-guard` 立即完全遮挡，保留 `.project-brief`、`.heatmap-cell` 的特殊交互。
- 上浮结束不得持有 transform。修改直链定位时复测慢书架和移动端首段。修改工坊标签高度需重新校验吸顶偏移、横竖屏切换、编辑焦点和输入内容。
- 归档与模拟盘保持原可见范围。线上登录验收仅操作本轮专属临时作品与评论，删除后重读核对。
