---
timestamp: "2026-12-06 15:07:08 +08:00"
scope: "backend"
deploy_status: "deployed-aliyun"
base_commit: "fe39a33"
summary: "全量后端四阶段安全、并发事务、数据库/查询性能、AI 助手与交易引擎加固，并新增 17 项服务端加固回归测试"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/backup-db.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/deploy/wanderingfiction.production.nginx.conf"
  - "aliyun-backend/migrations/001_init.sql"
  - "aliyun-backend/rate-limit.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/paca.js"
  - "aliyun-backend/routes/paragraph-comments.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/server.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/trade-app.js"
  - "aliyun-backend/trade-engine.js"
  - "aliyun-backend/trade-journal.js"
  - "aliyun-backend/trade-market.js"
  - "aliyun-backend/trade-news.js"
  - "aliyun-backend/trade-reports.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "package.json"
  - "scripts/smoke-test.js"
  - "aliyun-backend/promote-admin.js"
  - "scripts/test-server-hardening.js"
---

# 全量后端四阶段安全、并发事务、数据库/查询性能、AI 助手与交易引擎加固，并新增 17 项服务端加固回归测试

## 1. 变更背景与目标 (Why)

基于对 `aliyun-backend/` 全部 23 个核心后端文件及生产 Nginx 配置的全面代码审查，系统性修复并加固了四大类问题：
1. **P0/P1 安全漏洞**：关闭公开注册 `username='admin'` 自助提权为管理员漏洞；阻止伪造 `X-Real-IP`/`X-Forwarded-For` 绕过限流；加固 CSRF 防护（`Sec-Fetch-Site`、`Referer`、非 JSON `Content-Type` 返回 415，并保持 Android 客户端兼容）；强制 bcrypt 72 字节 UTF-8 密码上限、禁用用户名控制字符/零宽字符；隔离 AI 助手 `currentTitle` 防提示注入与缓存投毒；拦截已软删除用户的登录与残留会话；限制外部行情/新闻抓取的 3xx 重定向与响应体大小上限。
2. **并发事务与业务不变量**：将草稿、锁释放、项目完结/重开/删除、世界书正典保护、词条建议审阅、协作申请/邀请/审批、PACA 评分/计时/领奖/AI 报告覆盖以及段评写入全部升级为 `BEGIN IMMEDIATE` 原子事务；修复单请求挂载世界书并修改总览绕过正典锁、非管理员删除多作者接力作品、`append_entry` 目标词条删除后静默新建词条、自动保存草稿复活过期执笔锁、GET 勋章接口静默吞掉解锁通知、PACA 降分残留已领奖时间戳等问题。
3. **交易后端资金一致性与稳定性**：修复极小卖出成交在 ¥5 最低手续费下导致可用资金变负或侵占买单冻结资金问题；40 只持仓上限纳入未成交买单；`closeLive()` 跳过休眠零持仓账户并分批提交事务；`review()` 增加指数退避防毒丸阻塞队列，并在收盘价未发布时延迟落盘；修复 `trade-reports.js` 次日起早盘补偿永久跳过与非 Error 拒绝崩溃；重构 `/replay/advance` 为增量步进器。
4. **数据库、AI 提供商与运维**：新增 `schema_migrations`、持久化 `continuations.effective_chars` 与 8 个运维/外键索引；重写 `GET /wf/api/projects?summary=1` CTE 先分页再聚合；修复 OpenAI `/v1/responses` 响应解析并收敛 DeepSeek/OpenAI 重复封装；剥离 `site-knowledge.js` 中 `paca.html` 的 JS 模板字符串泄漏；补齐 `server.js` 优雅停机（`closeIdleConnections` + `tradeRouter.stop()` + `wal_checkpoint(TRUNCATE)` + `PRAGMA optimize`）与 `backup-db.js` 的 `PRAGMA quick_check` 校验。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/rate-limit.js`：`isLoopbackAddress` + `clientIp` 仅当 `req.socket.remoteAddress` 为本机回环时才信任代理头并取 `X-Forwarded-For` 最右一跳；`createRateLimiter` 新增 `keyGenerator` 支持按用户维度限流。
- `aliyun-backend/wf-shared.js`：移除模块加载时同步 `bcrypt.hashSync` 改用静态 cost-12 哈希；新增 `MAX_PASSWORD_BYTES = 72`、`checkMaxPasswordBytes`、`isValidUsername`；严格化 `parseInteger`（拒绝空串/布尔/数组/对象）；按 `db` 实例 `WeakMap` 隔离清理时间戳并在 `.run()` 成功后更新；抽离 `normalizeStringList` 去重并移除已下线反馈常量。
- `aliyun-backend/promote-admin.js`：新增管理员提权 CLI 工具（`node aliyun-backend/promote-admin.js <username>`）。
- `aliyun-backend/site-knowledge.js`：先一次性剥离 `<script|style|svg|noscript|template>` 再提取页面文本/标题/控件（解决 `paca.html` JS 模板泄漏）；`decodeEntities` 校验 Unicode 合法范围防 `RangeError`；缓存按 `${root}\0${android}` 区分并支持 `statTtlMs`；新增并导出 `resolveKnownPage`。
- `aliyun-backend/ai-provider.js`：新增 `extractOpenAIResponseText` 修复 `/v1/responses` 解析；收敛为统一 `callDeepSeekChat`（补齐 `max_tokens` 与 `response_format`）和 `callOpenAIResponses`；`aiFetch` 禁用重定向（`redirect: 'error'`）并保证清理超时器；平衡括号 `extractJsonObject` 替代贪婪正则；新增 `answerSiteAssistantWithMeta` 返回 `{ answer, fallback }` 同时保留 `answerSiteAssistant` 字符串兼容签名。
- `aliyun-backend/db.js` 与 `aliyun-backend/migrations/001_init.sql`：抽取 `registerDatabaseFunctions(db)` 并在 `openDatabase` 与 `runMigrations` 双处注册；新增 `schema_migrations` 门控历史勋章一次性回填；新增 `continuations.effective_chars` 列及历史回填；新增 8 个运维与外键索引（含 `idx_worldbooks_updated_id`、`idx_continuations_project_author`、`idx_messages_kind`、`idx_wb_proposals_book_proposer_status` 等）。
- `aliyun-backend/wf-app.js`：`app.set('trust proxy', 'loopback')`；`/wf/api` 统一 `Cache-Control: no-store`；加固 CSRF 校验并保持 Android 无 `Origin` JSON 请求兼容；拆分 `communityWriteLimiter`（45/min）与 `writingWriteLimiter`（120/min）；`sessionById` 增加 `u.deleted_at IS NULL`；`saveWritingDraft` 改为原子 `ON CONFLICT DO UPDATE`；`getUserWritingAwardsPayload` 严格只读不吞通知；修复 `NULL <>` 比较为 `IS NOT`；新增 `getWorldbookCanonStatesBatch`、`getPacaTasksBatch`、`notifyUsersBatch`；所有关键写事务升级 `.immediate()`；节流全局 `releaseExpiredWriterLocks`。
- `aliyun-backend/routes/auth-assistant.js`：`POST /wf/api/auth/register` 硬编码 `role = 'user'` 并校验用户名/72 字节密码上限；`POST /wf/api/auth/login` 拒绝软删除用户并吊销旧会话；`POST /wf/api/auth/logout` 去除 `requireAuth` 始终清 Cookie；`POST /wf/api/assistant/chat` 服务端解析 `currentPath`/`currentTitle`、规范化 `history` 且不缓存兜底回复。
- `aliyun-backend/routes/community.js`：写接口挂载 `communityWriteLimiter`，修复 `/writing-awards/equip` 与 `/follow` 双重全量扫描。
- `aliyun-backend/routes/paragraph-comments.js`：写接口挂载 `communityWriteLimiter`，将校验与写/撤回放入 `.immediate()`，限制每段评论上限 2000 与回复深度 20，精确限定单条通知脱敏范围。
- `aliyun-backend/routes/paca.js`：`/report` 先 `requireAuth` 后 `aiLimiter` 并校验 `snapshotUpdatedAt` 冲突返回 409；`/archive` 改为索引范围查询加批量任务查询且不拉取 12KB `daily_report`；所有写接口升级 `.immediate()`，新增 `syncPacaClaimedAwards` 在降分/删任务/清奖励后自动重置失效领奖状态。
- `aliyun-backend/routes/writing-admin.js`：草稿接口在 `.immediate()` 内先强制释放过期执笔锁再校验，防复活过期锁；抽取共享 `completeProjectHandler` / `reopenProjectHandler` / `deleteProjectHandler` 统一幂等性与多作者删除保护（409）及世界书 legacy 关联同步；`DELETE /wf/api/continuations/:id` 在 `.immediate()` 内阻止非管理员删除首段、完结作品或他人执笔中段落；`DELETE /wf/api/admin/users/:id` 拒绝删除持有正典世界书用户并清理残留 `claimed_at`；管理员列表支持分页；导出文件头兼容 RFC 5987 + ASCII fallback。
- `aliyun-backend/routes/worldbooks.js`：`POST /wf/api/projects` 先校验长度，仅在标题或开头缺失时按需触发 `aiLimiter` 与 AI，事务内复核世界书归属并写入 `effective_chars`；`/ai/opening`、`/ai/project-draft`、`/ai-assist` 改为 `requireAuth` 先于 `aiLimiter` 且统一有效字数校验；世界书列表使用 `getWorldbookCanonStatesBatch` 消除 N+1，合并公开/私有详情处理器；`POST /wf/api/worldbooks/:id` 先挂载再复核正典锁防止单请求绕过；条目/关系/建议/审阅全部升级 `.immediate()`，修复 `append_entry` 目标缺失（404）、关键词合并上限对齐 12 及 `new_entry` 协作者通知缺失/重复问题。
- `aliyun-backend/routes/projects-collaboration.js`：`GET /wf/api/projects?summary=1` 改为 CTE 先分页再聚合 `COALESCE(c.effective_chars, effective_char_count(c.content))`；非 summary 分页上限收紧至 50；`GET /wf/api/projects/:id` 修订统计改为分组 `LEFT JOIN`；修订版本号改用严格 `parseInteger`；招募/申请/邀请/审批/撤回全部升级 `.immediate()` 并防止对完结作品开放招募或自邀。
- `aliyun-backend/trade-market.js`：`fetchBytes` 禁用 3xx 并限制 2MB 响应体；拆分 `tapeCache`/`dailyCache`/`searchCache` 三个独立 LRU；`quotes()` 改为按股票粒度去重并发并设置 5 分钟最大缓存龄；`parseQuote`/`parseMinutes` 拒绝无效时间戳与非 4 位分钟标签；`history`/`daily` 异常结构直接抛错不缓存空数组；新增 `createReplayQuoteStepper`。
- `aliyun-backend/trade-news.js`：`page()` 禁用 3xx 并限制 3MB；`official()` 使用反向引用标签正则并对单条畸形 `href` 捕获降级；`telegraph()` 校验 `ctime` 合法区间；`closures()` 支持跨年休市解析；保留已抓取 `$.summary`、跳过已增强 URL、增加 90 天旧闻清理与日历并发去重。
- `aliyun-backend/trade-engine.js`：卖出极小额成交时限制扣费不超过 `value + max(0, availableCash)` 防止负现金与侵占冻结买单资金；40 只股票上限同时计入未成交买单。
- `aliyun-backend/trade-journal.js`：新增 `retry_count`/`next_retry_at` 列及 3 个匹配索引；`closeLive()` 仅快照当日有委托或有持仓账户并按 50 户分批 `.immediate()` 提交；`review()` 校验大盘指数与当日成交标的收盘价齐全后再置 `reviewed = 1`，失败采用指数退避。
- `aliyun-backend/trade-reports.js`：要求至少 3 个指数齐全再固化简报；15:00 简报在日线未出时回退 `quote.price`；修复 `closeAccounts()` 次日起早盘补偿失效与 `result.reason?.message` 崩溃；暴露 `stop()` 清理定时器。
- `aliyun-backend/trade-app.js`：为 `/replay/market`（25/min）和 `/search`（40/min）增加专用限流；`/order` 与 `/cancel` 提前校验参数并校验回放 `journalRun`；`poll()` 跳过不可成交/不可过期账户并逐户隔离异常；`/replay/advance` 拒绝空行情并改用 `createReplayQuoteStepper`；新增 `updated_at` 与 180 天休眠零仓匿名账户定期清理；暴露 `router.stop()`。
- `aliyun-backend/server.js`：`/health` 实查 SQLite `SELECT 1` 并新增 `writingAwards: true`；`gracefulShutdown` 调用 `tradeRouter.stop()`、`server.closeIdleConnections()`、3s 兜底 `closeAllConnections()`、`wal_checkpoint(TRUNCATE)`、`PRAGMA optimize`；监听 `unhandledRejection`/`uncaughtException`；`/api/city-intro` 安全捕获上游网络/非 JSON 异常返回 502。
- `aliyun-backend/backup-db.js`：只读打开增加 `timeout: 5000`，备份完成后打开备份文件执行 `PRAGMA quick_check` 验证通过后再轮转清理旧备份。
- `aliyun-backend/deploy/wanderingfiction.production.nginx.conf`：`api.wanderingfiction.xyz` 增加 `X-Frame-Options: DENY`、`proxy_set_header Connection ""` 及 `proxy_{connect,send,read}_timeout`。
- `package.json`、`scripts/smoke-test.js`、`scripts/test-server-hardening.js`：更新 `smoke-test.js` 断言公开注册 `admin` 仅得 `user` 角色后再经 DB 提权；新增 `scripts/test-server-hardening.js`（17 组安全/并发/交易/备份/查询计划回归测试）并接入 `npm test`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - 公开注册 `POST /wf/api/auth/register` 对任何用户名（包括 `admin`）始终创建 `role='user'`；需使用 `node aliyun-backend/promote-admin.js <username>` 提权。
  - SQLite 自动迁移向后兼容：新增 `schema_migrations` 表、`continuations.effective_chars` 列（自动回填历史行）、`trade_journal_days.retry_count`/`next_retry_at` 列、`trade_sim_accounts.updated_at` 列以及 11 个查询/运维索引。
  - `POST /wf/api/auth/logout` 改为允许未登录调用并返回 `200` 清除 Cookie；`POST /wf/api/projects/:id/complete` 与 `/reopen` 重复调用返回 `200` 及 `alreadyCompleted`/`alreadyOpen: true`；`POST /wf/api/assistant/chat` 兜底回复返回 `provider: 'fallback'` 且不入缓存。
  - 完全保留 Android `v1.1.24`/`v1.1.25` 兼容桩（`/publication`、`/feedback*`、`feedbackCount: 0`、无 `Origin` JSON POST 与无 `Content-Type` DELETE）。
- **前端静态资源缓存号 (`?v=`)**：不涉及（未修改任何前端 `.css`/`.js`/`.html` 文件）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：`CORE_GUIDE` 文案未变更；修复了页面 HTML 扫描器先剥离 `<script>` 模板块，避免 `paca.html` 内联 JS 混入 AI 系统提示词。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - 本地 `git diff --check`、`npm run check`（49 JS files, 1 inline HTML scripts）、`npm test` 全部 10 组测试通过（含新增 `scripts/test-server-hardening.js` 17 项回归测试）。
  - 线上（`tianyang@39.97.40.93:/var/www/wanderingfiction`）：执行了部署前备份（`wf-20261206-150835.db`）、代码同步、`npm run aliyun:migrate`、`pm2 restart wanderingfiction-api`（实测 1 秒内优雅停机重启，无 5s 超时强杀）、部署后校验备份 `node aliyun-backend/backup-db.js`（通过 `PRAGMA quick_check`）、Nginx 生产配置更新与重载（`nginx -t` + `systemctl reload nginx`）。
  - 公网实测：`https://api.wanderingfiction.xyz/health` 返回 200 且含 `writingAwards: true` 与 `X-Frame-Options: DENY`；`/wf/api/auth/me` 返回 `Cache-Control: no-store`；跨站 `Sec-Fetch-Site: cross-site` POST 返回 403；非 JSON `Content-Type` POST 返回 415；`/trade/api/briefs` 返回 200。
  - **真机/真实登录账号线上验收说明**：本轮未持有生产环境真实登录账号凭据，故涉及登录态的线上端到端写操作未在生产账号下执行（不以匿名 401 或模拟会话替代）。
- **Git 状态**：核心代码已提交并推送至 `origin/main`（`0b63d7f`），随后更新变更记录发布状态为 `deployed-aliyun` 并推送。
- **线上部署状态**：`deployed-aliyun`（已同步至 `39.97.40.93:/var/www/wanderingfiction`，PM2 与 Nginx 均已重启/重载生效）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **严禁恢复公开管理员自助注册**：任何情况下都不可在 `POST /wf/api/auth/register` 按用户名授予 `admin` 角色；提权只走 `aliyun-backend/promote-admin.js`。
- **保持 Android 客户端 CSRF 兼容**：`wf-app.js` CSRF 中间件拦截跨站 `Origin`/`Sec-Fetch-Site`/`Referer` 及非 JSON `Content-Type`（415），但必须继续放行无 `Origin` 的 `application/json` POST 和无 `Content-Type` 的 DELETE，否则会破坏 Android `ApiClient.java`。
- **写限流分桶约束**：`communityWriteLimiter`（45/min）仅用于社交互动/通知类写接口，`writingWriteLimiter`（120/min）用于草稿/正文/世界书编辑，勿合并为同一窄桶以免影响正常写作及 `smoke-test.js` 101 次连续修订测试。
- **只读 GET 禁止静默写入写作勋章**：`getUserWritingAwardsPayload` 必须保持纯只读，勋章持久化与解锁通知统一由 `syncUserWritingAwards(..., { notify: true })` 在写作/修订/开新项目写操作路径触发。
- **Nginx 生产配置**：仓库内 `aliyun-backend/deploy/wanderingfiction.production.nginx.conf` 已同步至线上 `/etc/nginx/sites-enabled/wanderingfiction` 并重载生效，后续若修改代理头或超时参数请继续保持仓库与线上一致。
- **财联社（CLS）新闻源观察**：新增的 `trade-news.js` 错误日志在线上启动后立即观测到 `cls` 解析报 `Unexpected non-whitespace character after JSON`（该上游页面结构变动，此前被静默吞掉）；不影响主站和其余新闻源，后续如需要可专门跟进调整 `telegraph()` 的 JSON 提取逻辑。
