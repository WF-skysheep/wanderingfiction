---
timestamp: "2026-12-04 20:30:21 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "a19aad4"
summary: "完成第二阶段一致性优化：抽离全站与模拟盘共享 API 配置、升级缓存号、补齐弹窗无障碍支持、同步 README 并新增模拟盘自动化冒烟测试"
files_changed:
  - "site-config.js"
  - "site-assistant.js"
  - "site-notices.js"
  - "index.html"
  - "wf.html"
  - "worldbook.html"
  - "trade/config.js"
  - "trade/trade.js"
  - "trade/reports.js"
  - "trade/index.html"
  - "trade/reports.html"
  - "README.md"
  - "package.json"
  - "scripts/check-syntax.js"
  - "scripts/test-trade.js"
---

# 完成第二阶段一致性优化：抽离全站与模拟盘共享 API 配置、升级缓存号、补齐弹窗无障碍支持、同步 README 并新增模拟盘自动化冒烟测试

## 1. 变更背景与目标 (Why)

承接第一阶段安全加固，推进路线图**第二阶段（前端配置一致性、交互无障碍、工程文档与测试补齐）**，同时严格遵守“保留 `paca.html` 不动”的前序约束：
1. **消除 API Base URL 重复实现与优先级冲突**：此前 `wf.html`、`worldbook.html`、`site-assistant.js`、`site-notices.js`、`trade/trade.js`、`trade/reports.js` 各自维护一套 API 域名查找逻辑，存在 `API_BASE_URL` vs `WF_API_BASE` 优先级颠倒、`site-notices.js` 无多地址容错回退、`trade/` 在本地独立静态端口下请求 `/trade/api` 返回 `404` 等问题。
2. **修复弹窗无障碍（a11y）与键盘交互缺口**：`wf.html` 中的 `#msgModal` 缺少 `role="dialog"`、`aria-modal="true"`、`aria-hidden` 状态同步、Escape 关闭与背景遮罩关闭，部分非表单按钮缺少 `type="button"`；`worldbook.html` 的 `#createMask` 关闭后未恢复触发按钮焦点。
3. **补齐 HTML 内联脚本检查与 `trade` 模块测试盲区**：`wf.html`、`worldbook.html`、`paca.html` 内含超过 6500 行内联 `<script>`，原语法检查未覆盖；`trade` 模拟盘后端此前无自动化回归测试；`README.md` 功能描述与 APK 版本号滞后。

## 2. 核心改动定位 (Where & What)

- `site-config.js`（新增）：暴露只读全局对象 `window.WF_SITE_CONFIG`（`safeStorageGet`、`getApiBases`），按 `README.md` 标准顺序解析 API 候选域名（`window.API_BASE_URL` → `window.WF_API_BASE` → `localStorage.API_BASE_URL` → `localStorage.WF_API_BASE` → 本地 `http://127.0.0.1:8788` / 线上 `https://api.wanderingfiction.xyz`）。
- `site-assistant.js` & `site-notices.js`：优先调用 `window.WF_SITE_CONFIG.getApiBases()`，并保留一致的内联回退逻辑以兼容暂未改动的 `paca.html`；同时为 `site-notices.js` 的 `api()` 补齐多候选地址网络失败自动回退。
- `trade/config.js`（新增）、`trade/trade.js`、`trade/reports.js`：抽离共享 ES Module `getTradeApiBases()` 与 `requestTradeApi()`，支持配置项覆盖、生产 `api.wanderingfiction.xyz/trade/api`、同源 `/trade/api` 以及本地非 `8788` 静态端口自动回退至 `http://127.0.0.1:8788/trade/api` 并记忆可用源。
- `index.html`、`wf.html`、`worldbook.html`、`trade/index.html`、`trade/reports.html`：
  - 引入 `./site-config.js?v=1`，移除 `wf.html` 与 `worldbook.html` 内联重复的 `API_CANDIDATES` 构造代码。
  - 同步升级全部已改动静态脚本的 `?v=` 缓存破坏参数。
  - `wf.html`：为 `#msgModal` 增加 `aria-hidden="true"`、`role="dialog"`、`aria-modal="true"`、`aria-labelledby="msgModalTitle"`，新增 `openMessageModal()` / `closeMessageModal()` 统一维护 `aria-hidden`，补齐 Escape 键与遮罩点击关闭，并为 `#sendMsg`、`#markAllRead`、`#closeMsg`、`#createProject` 显式声明 `type="button"`。
  - `worldbook.html`：`openCreateModal()` / `closeCreateModal()` 记录并恢复触发元素焦点。
- `scripts/check-syntax.js`：除遍历全仓 `.js/.cjs/.mjs` 外，新增基于 `vm.Script`（纯语法解析不执行）的 `.html` 内联 `<script>` 语法检查（覆盖 `wf.html`、`worldbook.html`、`paca.html` 共 3 个内联脚本块）。
- `scripts/test-trade.js`（新增）& `package.json`：使用离线注入 `mockFeed` / `mockClock` 测试 `createTradeRouter` 全链路（实时行情、搜索、分时/日 K、初始 ¥10,000 资金、即时/限价委托、重复单号幂等、T+1 次日可卖限制、撤单解冻资金、历史回放启动与跨日推进、操盘日志归档及市场简报），并加入 `npm test`。
- `README.md`：同步项目目录说明（`trade/`、`site-config.js`、`site-notices.js`、`.agents/`）、全站 AI 助手覆盖范围及 Android APK `V1.1.23` / `V1.1.22` 链接。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：后端接口与数据库结构无新增变更；前端新增全局只读对象 `window.WF_SITE_CONFIG`。
- **前端静态资源缓存号 (`?v=`)**：
  - `index.html`、`wf.html`、`worldbook.html`：新增 `site-config.js?v=1`；`site-assistant.js` 由 `?v=visible1` 升至 `?v=visible2`；`site-notices.js` 由 `?v=entry1` 升至 `?v=entry2`。
  - `trade/index.html`：`./trade.js` 由 `?v=3` 升至 `?v=4`（内部引入 `./config.js?v=1`）。
  - `trade/reports.html`：`./reports.js` 由 `?v=1` 升至 `?v=2`（内部引入 `./config.js?v=1`）。
  - `paca.html`：按用户要求保持未改（`site-assistant.js` 与 `site-notices.js` 均内置无 `WF_SITE_CONFIG` 时的兼容回退）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：用户业务操作流程未变，无需修改 `CORE_GUIDE`（HTML 文件 `mtime`/`size` 变化后 `getSiteKnowledge` 会自动刷新页面扫描签名）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run check`：通过（`Syntax check passed (27 JS files, 3 inline HTML scripts).`）
  - `npm test`：通过（`smoke test passed` + `city model cache test passed` + `trade smoke test passed`）
  - `git status --porcelain paca.html`：确认 `paca.html` 零改动。
- **Git 状态**：基准提交 `a19aad4`（已合并纳入本地 `git commit`，未执行 `git push`）。
- **线上部署状态**：`deployed-aliyun`（已部署至阿里云 `39.97.40.93:/var/www/wanderingfiction` 并验证 HTTPS 200）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 新增静态脚本 `site-config.js` 与 `trade/config.js` 在首次部署到阿里云时必须随 HTML 一并上传，否则 `wf.html` 与 `worldbook.html` 中的 `window.WF_SITE_CONFIG.getApiBases()` 或 `trade/*.js` 的模块导入会报 404。
- 后续若开始重构 `paca.html`，可顺带在 `paca.html` 中引入 `./site-config.js?v=1` 并将 `site-assistant.js` / `site-notices.js` 的 `?v=` 升级至最新版本号。
- 下一阶段（第三阶段：模块化演进）主要面向：1) `GET /wf/api/projects` 列表分页与按需加载；2) 渐进拆分 `wf.html`（7300+ 行）内联样式/脚本为可缓存静态资源，以及拆分 `aliyun-backend/wf-app.js`（7000+ 行）子路由模块。
