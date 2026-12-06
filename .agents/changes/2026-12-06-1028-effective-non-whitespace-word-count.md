---
timestamp: "2026-12-06 10:28:26 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "cb70e2e"
summary: "全站写作字数统计与 12000 字上限统一改为不含空白字符的有效字数，前后端与 SQLite 口径完全一致"
files_changed:
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-reference.js"
  - "wf.html"
  - "wf.js"
---

# 全站写作字数统计与 12000 字上限统一改为不含空白字符的有效字数，前后端与 SQLite 口径完全一致

## 1. 变更背景与目标 (Why)

用户明确选定本站写作字数采用“不含空白字符的有效字数”口径（排除半角空格、全角中文缩进空格 `\u3000`、制表符 `\t` 与换行 `\r\n` 等一切 `\s` 空白符，保留汉字、标点、英文和数字）。此前前后端与 SQLite 均按原始 `.length` / `LENGTH()` 统计，换行与段首空格会被计入字数。本次将 Web 编辑器/作品统计、Node 后端接口校验及 SQLite 聚合统计全部统一为 `String(text).replace(/\s+/g, '').length`，且 12000 字提交上限按有效字数校验（并附带 24000 原始字符防滥用上限），确保展示字数与校验规则完全一致；Android 客户端直接消费服务端 `characterCount` / `draftCharacterCount` / `beforeLength` / `afterLength`，同步生效。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-shared.js`：新增 `MAX_CONTINUATION_RAW_LENGTH = 24000`、`countEffectiveChars(value)` 与 `checkMaxEffectiveLength(res, value, maxLength, label, maxRawLength)`。
- `aliyun-backend/db.js`：在 `openDatabase(dbPath)` 注册确定性 SQLite 自定义函数 `effective_char_count(text)`（与 JS `replace(/\s+/g, '').length` 完全等价）。
- `aliyun-backend/wf-app.js`：在 `createApp({ db })` 也幂等注册 `effective_char_count`（兼容测试直接传入内存 `new Database(':memory:')`）；将 `listProjectSubscriptions`、`getContinuationRevisions`、`getCreatorWorkspace` 的 SQL `LENGTH(...)` 全部替换为 `effective_char_count(...)`，`openingDraft.characterCount` 与 `activeWriting[].draftCharacterCount` 改为 `countEffectiveChars(...)`。
- `aliyun-backend/routes/projects-collaboration.js`：项目摘要列表 `character_count` 与单条修订 `before_length`/`after_length` 改为 `effective_char_count(...)`；修订保存 `POST .../revisions` 改用 `checkMaxEffectiveLength`。
- `aliyun-backend/routes/writing-admin.js`：续写草稿 `POST /wf/api/projects/:id/draft` 与续写提交 `POST /wf/api/projects/:id/continue` 改用 `checkMaxEffectiveLength`。
- `aliyun-backend/routes/worldbooks.js`：创建开篇 `POST /wf/api/projects` 与开篇草稿 `POST /wf/api/writing-drafts/opening` 改用 `checkMaxEffectiveLength`。
- `wf.js`：新增 `countEffectiveChars(text)`，统一接入 `projectStats()`（作品列表、详情页与沉浸阅读）、`refreshWordCount()` & `submitContinuation()`（续写字数统计与 12000 有效字/24000 原始字符拦截）、`revisionContentCount`（修订实时字数与 warn/over 高亮）、`openingCountRefresh()`（开篇实时字数）。
- `wf.html`：`#revisionContent` 的 `maxlength` 从 `12000` 放宽到 `24000`（防止含空行/缩进时提前截断），并升级静态资源缓存号为 `wf.js?v=17`。
- `scripts/smoke-test.js`：验证含全角空格/半角空格/换行的开篇草稿与项目摘要 `characterCount` 按有效字数计算，验证 12000 有效字+额外空白允许保存而 12001 有效字返回 `400`。
- `scripts/test-continuation-ui.js`：更新 `wf.js?v=17` 缓存断言，补充 `countEffectiveChars` 与 `projectStats` 去空白断言。
- `scripts/test-relay-reference.js`：补充续写编辑器实时字数 `.js-word-count` 排除空白与换行符的 Chrome 回归断言。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - 无需表结构迁移；新增 SQLite 确定性自定义函数 `effective_char_count(text)`（同时在 `openDatabase` 与 `createApp` 注册）。
  - 返回字段名称不变（`characterCount`、`draftCharacterCount`、`beforeLength`、`afterLength`），语义改为不含 `\s` 空白字符的有效字数。
  - 开篇、续写、修订与对应草稿接口的长度限制改为“有效字数 ≤ 12000 且原始总长 ≤ 24000”。
- **前端静态资源缓存号 (`?v=`)**：已将 `wf.html` 中的脚本引用升级为 `./wf.js?v=17`，并同步更新 `scripts/test-continuation-ui.js`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check`：通过
  - `npm run check`：通过（46 JS files, 1 inline HTML scripts）
  - `npm test`：全部 8 项自动化测试通过（含 `smoke-test.js` 有效字数及 12000/12001 边界断言、`test-paragraph-previews.js` 内存库自定义函数验证）
  - Chrome 无头 UI 套件：`test-collaboration-room.js`、`test-relay-reference.js`、`test-continuation-ui.js`（360px & 1280px）全部通过
- **Git 状态**：基准提交 `cb70e2e`，代码提交 `826b8ce` 已先推送至 `origin/main` 后再执行阿里云部署。
- **线上部署状态**：`deployed-aliyun`（已发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，并完成 `pm2 reload wanderingfiction-api`）：
  - **部署前备份**：`/home/tianyang/wf-effective-count.hK4ZrF/old/`。
  - **线上校验**：`wanderingfiction-api` 在线，`https://api.wanderingfiction.xyz/wf/api/health` 返回 `200 ok: true`；线上 `wf.html`、`wf.js?v=17` 与本地 SHA-256 逐字节一致；生产 SQLite 实测 `effective_char_count` 正常运行（全站 `continuations` 原始 6868 字符 → 有效 6691 字）。
  - **线上登录态验收说明**：本轮未提供线上真实登录账号凭据，未执行线上真实登录态提交回读；有效字数统计与 12000/12001 边界校验均已在本地完整自动化冒烟测试及 Chrome UI 套件（360px & 1280px）中覆盖通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **SQLite 自定义函数注册点**：任何通过 `better-sqlite3` 执行含 `effective_char_count(...)` SQL 的连接都必须经过 `openDatabase()` 或 `createApp({ db })`；若新增独立脚本直接 `new Database(...)` 并查询项目统计，记得注册该函数或改用 `openDatabase()`。
- **字数显示与校验必须同口径**：切勿在任一写作编辑器或接口重新混用原始 `.length > 12000`，避免界面显示不足 12000 字却提交失败。
