---
timestamp: "2026-12-06 01:56:05 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "1a2d0d5"
summary: "落地阶段一世界书×流浪小说强关联：1对多宇宙挂载、正典防篡改锁与修订留痕、续写者词条提案审批、全站登录门禁、小说顶部铭牌与正文词条点查、续写实时设定参考栏"
files_changed:
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/server.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "package.json"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-worldbook-canon.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.css"
  - "worldbook.html"
  - "worldbook.js"
---

# 落地阶段一世界书×流浪小说强关联：1对多宇宙挂载、正典防篡改锁与修订留痕、续写者词条提案审批、全站登录门禁、小说顶部铭牌与正文词条点查、续写实时设定参考栏

## 1. 变更背景与目标 (Why)

按用户审批通过的技术设计方案落地阶段一（全量后端 + 数据库迁移 + Web 端，保持旧版 Android `v1.1.24` 兼容；阶段二后续同步升级 Android `v1.1.25`）：
1. **宇宙复用与归属绑定**：1 本世界书可承载同一创建者名下多部同宇宙小说（`projects.worldbook_id`），仅创建者可将自己的世界书挂载到自己的小说，保留独立世界书。
2. **双重正典防篡改契约（Canon Lock）**：一旦关联小说出现其他作者续写，世界书自动进入正典保护——不可删除、不可解绑/换绑、已有词条与关系不可删除；允许新增词条与采纳建议，修订已有总览/词条/关系必须填写修订说明、记录前后快照并通知所有续写作者。存量未绑小说支持一次性「无→有」补挂后立即生效锁定并通知续写作者。
3. **续写者词条提案流**：世界书仅创建者直接维护，续写者可提交「新增词条」或「补充已有词条」建议，由创建者一键采纳或驳回并自动触发站内通知与修订留痕。
4. **全站统一登录可见**：未登录游客不再开放世界书列表与详情（返回 `401`）；移除私密/公开二态开关，所有创建的世界书对全体站内已登录用户公开可见。
5. **无缝写作/阅读联动体验**：建书一步挂载/新建世界书、小说详情顶部世界观铭牌 + 四视图世界书抽屉（协作室聚焦为创作团队）、正文与可选沉浸阅读的关键词虚线下划线点查悬浮卡、续写编辑器「上文参考｜世界书正典」双标签与草稿实时命中词条浮现。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/db.js`：在 `ensureWorldbookTables(db)` 中幂等新增 `worldbook_revisions` 表、`worldbook_proposals` 表，为 `projects` 表幂等添加 `worldbook_id` 与 `worldbook_linked_at` 列及索引 `idx_projects_worldbook`，并自动将存量 `worldbooks.linked_project_id` 回填至 `projects.worldbook_id`。
- `aliyun-backend/wf-shared.js`：新增 `MAX_WORLDBOOK_REVISION_NOTE_LENGTH`、`MAX_WORLDBOOK_PROPOSAL_REASON_LENGTH` 及通知类型/动作 `worldbook`、`worldbook_proposal`。
- `aliyun-backend/wf-app.js`：实现 `getWorldbookById()`、`projectHasOtherAuthors()`、`getWorldbookCanonState()`、`syncWorldbookLegacyLinkedProject()`、`recordWorldbookRevision()`、`notifyWorldbookCollaborators()`、`getWorldbookRevisions()`、`getWorldbookProposals()`、`getProjectWorldbookPayload()`、`attachProjectWorldbookTx()`；更新 `getProjectCollaboration()` 同时兼容 `projects.worldbook_id` 与旧 `worldbooks.linked_project_id`。
- `aliyun-backend/routes/worldbooks.js`：
  - `POST /wf/api/projects` 支持 `worldbookId` 或单事务 `createWorldbook` 一步建书挂载。
  - `GET /wf/api/public/worldbooks` 与 `/:id` 改为 `requireAuth`（未登录 `401`，已登录返回全站全部世界书与关联同宇宙小说）；`GET /wf/api/worldbooks/:id` 开放给所有已登录用户读取并返回 `canEdit` 与 `canonState`；`POST /wf/api/worldbooks/:id/publication` 改为兼容退役空操作（恒返回 `isPublic: true`）。
  - `POST/DELETE /wf/api/worldbooks/:id`、`/entries/:entryId`、`/relations/:relationId` 全面接入正典防篡改校验（锁定态禁删 `409`、改内容无 `revisionNote` 返 `400`、修订留痕并通知续写作者）。
  - 新增 `GET /wf/api/worldbooks/:id/revisions`、`GET/POST /wf/api/worldbooks/:id/proposals`、`POST /wf/api/worldbooks/:id/proposals/:proposalId/review`、`DELETE /wf/api/worldbooks/:id/proposals/:proposalId`。
- `aliyun-backend/routes/projects-collaboration.js`：`GET /wf/api/projects` 返回 `worldbookId` / `worldbookTitle`；`GET /wf/api/projects/:id` 内嵌轻量 `worldbook`（含 `entries`、`relations`、`siblingProjects`、`canonLocked`、`pendingProposalCount`）与 `hasOtherAuthors`；新增 `POST /wf/api/projects/:id/worldbook`。
- `aliyun-backend/server.js` & `aliyun-backend/site-knowledge.js`：`/health` 增加 `worldbookCanonLock: true`；同步更新全站 AI 助手 `CORE_GUIDE`。
- `wf.html`、`wf.css`（`?v=13`）、`wf.js`（`?v=14`）：
  - 小说详情顶部新增 `.wb-nameplate` / `.wb-attach-bar` 与统一四视图抽屉 `#worldbookDrawerModal`（设定与关系 / 词条建议 / 正典修订史 / 同宇宙作品）；原 `#collaborationModal` 收敛聚焦为「创作团队」。
  - 新增基于安全 `TreeWalker` + `TextNode` 切分的 `highlightWorldbookTermsInElement()`（零 `innerHTML` XSS 风险）及 `#wbTermPopover` 词条与关系悬浮卡；沉浸阅读顶部新增默认关闭的 `#readerTermsToggle` 开关。
  - `relayReference()` 在绑定世界书时升级为「上文参考｜世界书正典」双标签，监听草稿输入实时浮现命中词条并常驻核心世界规则。
  - `#composerMask` 建新开篇支持挂载已有或一步新建世界书；支持 `?project=<id>` 与 `?newWithWorldbook=<id>` 深链，消息中心支持 `action === 'worldbook'` 跳转。
- `worldbook.html`、`worldbook.css`（`?v=7`）、`worldbook.js`（`?v=7`）：
  - 统一未登录门禁 `#authGate`（隐藏书架，登录后支持 `?next=worldbook.html?book=<id>` 回跳）；移除私密/公开切换，书架双视图升级为「我的世界书｜全部世界书」。
  - 总览页新增 `#canonLockBanner`、`#linkedProjectsWall`（多部同宇宙小说墙 + 挂载/解绑 + 「以此世界观开新小说」入口）及正典修订说明输入框；新增「词条建议」「修订历史」编辑标签；`#publicReader` 展示同宇宙小说直达与修订史。
- `scripts/test-worldbook-canon.js`（新增）、`package.json`、`scripts/smoke-test.js`、`scripts/test-collaboration-room.js`、`scripts/test-continuation-ui.js`：覆盖全部强关联、正典锁、提案、登录门禁与浏览器 UI 回归测试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - `projects` 新增 `worldbook_id`、`worldbook_linked_at` 及索引 `idx_projects_worldbook`；自动将旧 `worldbooks.linked_project_id` 回填至 `projects.worldbook_id` 并保持旧字段镜像同步。
  - 新增 `worldbook_revisions` 与 `worldbook_proposals` 表。
  - `GET /wf/api/public/worldbooks` 及 `/:id` 现要求登录（未登录 `401`），对旧版 Android `v1.1.24` 零破坏（安卓端未调用免登录世界书接口）。
- **前端静态资源缓存号 (`?v=`)**：已更新 `wf.html` 中 `wf.css?v=13`、`wf.js?v=14`（及 `scripts/test-continuation-ui.js` 断言），以及 `worldbook.html` 中 `worldbook.css?v=7`、`worldbook.js?v=7`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 `CORE_GUIDE` 并通过 `scripts/test-writing-guide.js` 全部 4 项契约校验。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check && npm run check`：通过（46 JS 文件 + 1 内联脚本无语法错误）。
  - `npm test`：全部 8 项后端与契约测试通过（含新增 `scripts/test-worldbook-canon.js`）。
  - 浏览器 UI 回归测试：`test-collaboration-room.js`、`test-relay-reference.js`、`test-continuation-ui.js` 在 `360px` 与 `1280px` 视口全部通过。
  - 桌面端（1440px）与移动端（390px）视觉实拍审查：已复核小说铭牌与正文词条高亮、词条悬浮卡、四视图世界书抽屉、续写世界书实时命中栏、世界书游客登录门禁与正典保护编辑页，并修复了 `site-ui.css` 按钮样式覆盖正文 `.wb-term` 边距与 `.relay-ref-tab` 切换瞬态延迟。
- **Git 状态**：基准提交 `1a2d0d5`，主变更提交 `037ee7b` 已推送至 `origin/main`。
- **线上部署状态**：`deployed-aliyun`（已发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，备份目录 `/home/tianyang/wf-wb-canon.MZ6TTb`，含 SQLite 线上库热备份）：
  - PM2 进程 `wanderingfiction-api` 已无中断 reload 在线，`projects.worldbook_id`、`worldbook_revisions`、`worldbook_proposals` 迁移确认就绪，存量 2 条历史关联自动回填完成。
  - `https://api.wanderingfiction.xyz/health` 返回 `worldbookCanonLock: true`；匿名访问 `GET /wf/api/public/worldbooks` 实测返回 `401`。
  - `wf.html`、`wf.css?v=13`、`wf.js?v=14`、`worldbook.html`、`worldbook.css?v=7`、`worldbook.js?v=7` 全部通过公网 HTTPS SHA-256 逐字节一致校验，并实拍确认 `https://wanderingfiction.xyz/worldbook.html` 游客登录门禁正常渲染。
  - **线上登录态验收说明**：本次环境未持有线上真实账号凭据，按规则未对线上登录态链路（建书挂载、正典锁阻断/修订通知、词条提案采纳、正文点查与续写设定栏）进行伪造会话或 401 替代验收，上述登录态链路已由本地全量 API（`test-worldbook-canon.js`、`smoke-test.js`）及真实 Chrome 浏览器回归测试覆盖。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **正典锁不可绕过红线**：一旦 `getWorldbookCanonState(worldbookId).locked === true`，禁止删除世界书、禁止解绑或换绑已有多作者续写的小说、禁止删除已有词条/关系、禁止无 `revisionNote` 静默覆盖已有总览/词条/关系。
- **安全词条高亮红线**：`highlightWorldbookTermsInElement()` 必须始终走 `TreeWalker` + `TextNode` 切分与 DOM 节点构造，严禁将世界书词条用正则直接替换进 HTML 字符串，避免 XSS 或破坏段落结构。
- **样式加载顺序注意**：`wf.html` 中 `site-ui.css` 在 `wf.css` 之后加载，`.wb-term` 与 `.relay-ref-tab` 等非标准按钮样式需保留 `body[data-wf-page]` 级选择器覆盖通用 `button` 规则。
- **阶段二待办**：待用户确认阶段一线上体验后，按计划文档同步升级 Android `v1.1.25`（`NovelScreen.java`、`WorldbookScreen.java`、`MainActivity.java`）。
