---
timestamp: "2026-12-18 01:02:35 +08:00"
scope: "backend"
deploy_status: "deployed-aliyun"
base_commit: "1aaaba7"
summary: "将全站后端 DeepSeek AI 调用统一切换至 deepseek-flash（最新 Flash 快照）并开启 high 推理档位，扩展 thinking token 预算与 55s 超时"
files_changed:
  - "aliyun-backend/.env.example"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/server.js"
  - "scripts/test-writing-practice.js"
---

# 将全站后端 DeepSeek AI 调用统一切换至 deepseek-flash（最新 Flash 快照）并开启 high 推理档位，扩展 thinking token 预算与 55s 超时

## 1. 变更背景与目标 (Why)

用户要求将后端全部 AI 调用切换至 DeepSeek 最新 Flash 模型（ds flash 1217 / 最新 Flash 快照）并将推理档位开到 `high`。经实测官方 `GET https://api.deepseek.com/models` 与 `/chat/completions`，DeepSeek 官方 API 当前仅支持 `deepseek-flash`（自动路由至最新 V4.1-Flash 快照）与 `deepseek-v4-pro`，拒绝带日期后缀的 `deepseek-flash-1217` / `deepseek-v4.1-flash-1217`。同时，DeepSeek thinking 模式下 `max_tokens` 同时计入推理链 `reasoning_content` 与最终正文 `content`，且不支持 `temperature` 参数，因此一并调整推理预算与上游超时配置。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/ai-provider.js`：
  - 新增常量 `DEFAULT_DEEPSEEK_MODEL = 'deepseek-flash'`、`DEFAULT_DEEPSEEK_REASONING_EFFORT = 'high'`、`DEFAULT_DEEPSEEK_THINKING_BUDGET = 4096`、`DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com'` 及 `resolveDeepSeekReasoningEffort()`；上游超时 `AI_REQUEST_TIMEOUT_MS` 由 30s 调整为 55s（低于线上 Nginx `proxy_read_timeout 60s`）。
  - 改造 `callDeepSeekChat()`：支持 `model` / `reasoningEffort` / `baseUrl`，默认传 `model: 'deepseek-flash'`、`reasoning_effort: 'high'`、`thinking: { type: 'enabled' }`；thinking 开启时省略 `temperature` 并将 `max_tokens` 扩展为 `Math.max(4096, baseTokens + 4096)`，避免推理链耗尽额度导致 `content` 被截断或为空。
  - `createAIProvider()` 统一通过 `invokeDeepSeek()` 覆盖全站 AI 助手、开篇生成、项目草稿、历史世界书辅助、PACA 报告、练笔工坊出题与五维批改全部 7 条路径；支持通过环境变量 `DEEPSEEK_MODEL` / `DEEPSEEK_REASONING_EFFORT` / `DEEPSEEK_BASE_URL` 覆盖；在返回对象暴露 `model` 与 `reasoningEffort`。
- `aliyun-backend/server.js`：
  - `/api/city-intro` 的 `generateCityIntro()` 同步改为调用 `DEEPSEEK_MODEL`（默认 `deepseek-flash`）+ `reasoning_effort: 'high'` + `thinking: { type: 'enabled' }` + `max_tokens: 4096`，超时提升至 55s；`normalizeModel()` 默认映射为 `deepseek-flash`，同时保留 `chat` / `reasoner` 缓存命名空间以兼容 `scripts/test-city-cache.js`。
  - `GET /health` 增量返回 `aiModel` 与 `aiReasoningEffort`。
- `aliyun-backend/routes/auth-assistant.js`：
  - `GET /wf/api/health` 增量返回 `aiModel` 与 `aiReasoningEffort`。
- `aliyun-backend/.env.example`：
  - 补充 `DEEPSEEK_MODEL=deepseek-flash` 与 `DEEPSEEK_REASONING_EFFORT=high` 配置注释。
- `scripts/test-writing-practice.js`：
  - 在 DeepSeek 远程 provider 单元测试中拦截 `global.fetch`，新增断言验证出站请求体包含 `model: 'deepseek-flash'`、`reasoning_effort: 'high'`、`thinking: { type: 'enabled' }`、`temperature === undefined`、`max_tokens >= 4096` 及 `response_format: { type: 'json_object' }`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无数据库迁移。`/health` 与 `/wf/api/health` 纯增量新增 `aiModel`、`aiReasoningEffort` 字段，向下兼容所有前端与 Android 客户端。
- **前端静态资源缓存号 (`?v=`)**：不涉及（未修改前端文件）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及（用户可见功能流程未变）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - 本地 `npm run check`（63 个 JS 文件 + 2 个内联 HTML 脚本）通过。
  - 本地 `npm test` 全部 14 个自动化测试套件全绿（含 `city model cache test passed` 与 `writing practice & ink perks test passed`）。
  - 远端直连验证 `https://api.deepseek.com/models` 返回 `["deepseek-flash","deepseek-v4-pro"]`，且实测 `deepseek-flash` + `reasoning_effort: "high"` + `thinking: { type: "enabled" }` + `response_format: { type: "json_object" }` 返回 HTTP 200（`hasReasoning: true`）。
- **Git 状态**：基准提交 `1aaaba7`，已精准提交并推送至 GitHub `origin/main`（未夹带无关未跟踪文件 `.workbuddy/` 与 `a-share-daily-review-20261208.html`）。
- **线上部署状态**：`deployed-aliyun`（已增量 `rsync` 同步至 `39.97.40.93:/var/www/wanderingfiction` 并平滑重载 `pm2 reload wanderingfiction-api`，公网 `/health`、`/wf/api/health` 与 `/wf/api/assistant` 实时推理核验通过；因未改动登录态功能且无线上测试账号凭据，未执行公网登录态验收）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- DeepSeek 官方 API 仅接受模型别名 `deepseek-flash` 与 `deepseek-v4-pro`，传入日期后缀（如 `deepseek-flash-1217`）会返回 HTTP 400；如需切换其他模型或兼容代理，应通过服务器 `.env` 的 `DEEPSEEK_MODEL` / `DEEPSEEK_BASE_URL` 配置而非硬编码不可用别名。
- DeepSeek thinking 模式下 `max_tokens` 包含推理链 `reasoning_content` 与最终输出 `content`，绝不可改回 400~1300 这类窄上限，否则高推理档位会截断 JSON 或返回空 `content`。
- 线上 Nginx 对 `api.wanderingfiction.xyz` 的 `proxy_read_timeout` 为 `60s`，后端 `AI_REQUEST_TIMEOUT_MS` 需保持低于 60s（当前 55s）以便后端优雅处理超时而不是暴露裸 504。
