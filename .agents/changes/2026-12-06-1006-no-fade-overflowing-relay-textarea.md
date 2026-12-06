---
timestamp: "2026-12-06 10:06:10 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "fffd668"
summary: "移除文本域与续写全屏弹窗的底部渐隐遮罩，解决续写超框自动下拉时底行文字虚化，并增加续写框底部滚动留白"
files_changed:
  - "index.html"
  - "paca.html"
  - "scripts/test-relay-reference.js"
  - "scroll-hint.css"
  - "scroll-hint.js"
  - "site-writing.css"
  - "trade/index.html"
  - "trade/reports.html"
  - "wf.html"
  - "worldbook.html"
---

# 移除文本域与续写全屏弹窗的底部渐隐遮罩，解决续写超框自动下拉时底行文字虚化，并增加续写框底部滚动留白

## 1. 变更背景与目标 (Why)

用户反馈：“续写体验优化：当续写字数超过文本框时，自动下拉的下一行不要虚化文字”。根因在于 `scroll-hint.js` 将 `textarea` 与 `.continuation-dialog` 纳入了底部渐隐提示列表：当续写内容超出 `<textarea id="relayContent">` 高度并随光标自动下拉时，浏览器为保持输入行可见而保留底部 `padding-bottom`（16px）未滚到底，导致 `scrollHeight - clientHeight - scrollTop > 1` 持续成立，进而触发 `scroll-hint.css` 的 `mask-image: linear-gradient(to bottom, #000 calc(100% - .65em), transparent)`，直接把当前正在输入的底行文字虚化。本次在 JS 选择器与 CSS 样式双层排除所有 `textarea` 和 `.continuation-dialog`，同时优化续写框底部内边距与 `scroll-padding-bottom`，保留只读滚动区域（如上文参考 `.relay-reference-text`）的原有滚动提示。

## 2. 核心改动定位 (Where & What)

- `scroll-hint.js`：从顶部监听选择器 `selector` 中移除 `textarea` 与 `.continuation-dialog`，并将 `dialog` 收窄为 `dialog:not(.continuation-dialog)`，避免对可编辑文本域与全屏续写弹窗挂载 `data-scroll-more`。
- `scroll-hint.css`：将规则选择器改为 `[data-scroll-more]:not(textarea):not(.continuation-dialog)` 作为纵深防护，即使旧缓存脚本或外部逻辑设置了属性也不会对文本域或续写弹窗施加底部渐隐遮罩。
- `site-writing.css`：为 `.writing-page .focus-editor .js-content` 增加 `padding: 16px 18px 24px`、`scroll-padding-bottom: 24px` 及暗夜活字细滚动条样式（`scrollbar-color` / `scrollbar-width`），使自动下拉的新行底部留白舒适且字迹清晰。
- `wf.html`、`index.html`、`worldbook.html`、`paca.html`：同步升级静态资源缓存号至 `scroll-hint.css?v=2`、`scroll-hint.js?v=2` 与 `site-writing.css?v=nocturne2`。
- `trade/index.html`、`trade/reports.html`：同步升级静态资源缓存号至 `../scroll-hint.css?v=2`、`../scroll-hint.js?v=2`。
- `scripts/test-relay-reference.js`：新增缓存号断言，并在 Chrome 无头夹具中加载 `scroll-hint.js`，验证 `#relayContent` 文本溢出滚动后既不会获得 `data-scroll-more` 也不会产生 `mask-image`（含强制属性 CSS 防护断言与 `.continuation-dialog` 无遮罩断言），同时验证只读 `.relay-reference-text` 仍保持滚动渐隐提示。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无（纯前端样式、脚本与测试改动）。
- **前端静态资源缓存号 (`?v=`)**：已全站同步更新 6 个 HTML 页面中的 `scroll-hint.css?v=2`、`scroll-hint.js?v=2`，以及 4 个写作/首页 HTML 中的 `site-writing.css?v=nocturne2`（线上 Nginx 对 `.css/.js` 缓存 7 天）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及（未变更功能入口或业务流程）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check`：通过
  - `npm run check`：通过（46 JS files, 1 inline HTML scripts）
  - `npm test`：全部 8 项自动化测试通过
  - Chrome 无头 UI 套件：`test-collaboration-room.js`、`test-relay-reference.js`（含新增溢出不虚化回归断言）、`test-continuation-ui.js`（360px & 1280px）全部通过
- **Git 状态**：基准提交 `fffd668`，代码提交 `188d68a` 已先推送至 `origin/main` 后再执行阿里云部署。
- **线上部署状态**：`deployed-aliyun`（已发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，纯前端静态资源改动无需重启后端 PM2）：
  - **部署前备份**：`/home/tianyang/wf-scroll-hint.mAB2rY/old/`。
  - **线上逐字节校验**：`scroll-hint.css?v=2`、`scroll-hint.js?v=2`、`site-writing.css?v=nocturne2` 及 `wf.html`、`index.html`、`worldbook.html`、`paca.html`、`trade/index.html`、`trade/reports.html` 线上 HTTPS 响应与本地 SHA-256 全部一致。
  - **线上登录态验收说明**：本轮未提供线上真实登录账号凭据，故未执行线上真实登录态续写交互验证；续写框超框自动滚动不虚化已在本地真实无头 Chrome 回归测试 `scripts/test-relay-reference.js`（360px & 1280px）中完整验证通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **可编辑文本域禁止施加 `mask-image` 渐隐**：切勿在 `scroll-hint.js` 或 `scroll-hint.css` 中重新将 `textarea` 或 `.continuation-dialog` 纳入 `[data-scroll-more]` 渐隐遮罩；输入时浏览器自动滚动会保留 `padding-bottom` 导致底行持续虚化。
- **保持只读区滚动提示**：`.relay-reference-text`、`reader-shell` 等只读阅读面板仍依赖 `scroll-hint.js` 提示下方有更多内容，`scripts/test-relay-reference.js` 已对此加回归断言。
