---
timestamp: "2026-12-16 01:02:56 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "ed40933"
summary: "将创作者社区重构为接力广场：顶栏合并写作勋章入口，上线等你接力空笔待续与全站新鲜接力流、极简笔名签名与勋章墙收拢、极简作者卡与同舟合写记录，保持安卓 v1.1.26 接口兼容"
files_changed:
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/ai-provider.js"
  - "wf.html"
  - "wf.css"
  - "wf.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "package.json"
---

# 将创作者社区重构为接力广场：顶栏合并写作勋章入口，上线等你接力空笔待续与全站新鲜接力流、极简笔名签名与勋章墙收拢、极简作者卡与同舟合写记录，保持安卓 v1.1.26 接口兼容

## 1. 变更背景与目标 (Why)

原「创作者社区」以「发现创作者」搜索目录为核心，但站内真正高频的动作是**接下一棒**和**看谁刚写了新一段**，创作者搜索目录几乎没有使用场景，却占据了弹窗默认标签；同时「写作勋章」另开一个独立弹窗，与社区弹窗功能重叠、顶栏按钮越堆越多。

本次把社区重构为**接力广场**，目标是让「挑个故事接下一棒」成为默认首屏：

- 默认标签从「发现创作者」换成「接力广场」，分两块高信噪比内容：**等你接力**（空笔待续、领笔即可写下一棒）与**全站新鲜接力流**（全站最新段落）。
- 顶栏移除独立「写作勋章」按钮，原 `#writingAwardStrip` 进度条点击后直达「我的 → 写作勋章墙」，完整 16 档勋章墙收拢进广场弹窗，删除重复的独立 `#awardsModal`。
- 「我的」从「8 项擅长方向 + 500 字长简介 + 合作状态」简历式表单砍到只剩**笔名 + 一句话签名**，降低填写门槛。
- 作者名点击改为**极简作者卡**，并新增「和我合写过」区块，让接力关系可视化。

方案选择上，广场数据用**单接口单次返回两块数据**（`GET /wf/api/community/plaza`），全部走 SQLite 聚合子查询、无 N+1，避免前端多次往返；安卓 v1.1.26 依赖的既有 `/wf/api/community/*`、`/wf/api/writing-awards/*` 路由与表结构一律保留、只做增量字段。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/community.js`：
  - 新增常量 `PLAZA_OPEN_PROJECT_LIMIT=12`、`PLAZA_RECENT_RELAY_LIMIT=24`、`PLAZA_ENDING_SNIPPET_LENGTH=90`、`PLAZA_EXCERPT_LENGTH=120`、`CO_WRITTEN_PROJECT_LIMIT=12`；新增 `EQUIPPED_AWARD_SQL(profileAlias, userExpr)`（佩戴称号必须同时满足「名片设置了称号」且「该称号确实已解锁」）、`awardBadge(awardKey)`、`endingSnippet(content)`（取最后一段正文末尾 90 字，超长时前缀省略号）。
  - **新增 `GET /wf/api/community/plaza`（挂 `requireAuth`）**：一次返回 `openRelayProjects` 与 `recentRelays`。前者筛 `projects.status = 'in_progress' AND current_writer_id IS NULL`，按 `COALESCE(last.created_at, p.updated_at) DESC, p.updated_at DESC, p.id DESC` 排序；后者按 `continuations.created_at DESC, c.rowid DESC` 取全站最新段落，`JOIN users u ON u.id = c.author_id AND u.deleted_at IS NULL` 过滤软删作者。
  - 新增内部函数 `listCoWrittenProjects(viewerId, creatorId)`：用 `WITH involved` 判定「发起或续写过」，双方都在同一部作品里才算合写；查看自己时直接返回空数组。
  - `GET /wf/api/community/creators/:id` 响应新增 `coWrittenProjects`（`id/name/status/updatedAt/myCount/theirCount`），`profile` / `projects` / `activities` 原样保留。
  - `POST /wf/api/community/profile` 改为：**始终**保存 `displayName` / `bio`；仅当请求体显式带 `specialties` / `collaborationStatus` 时才校验并覆盖，未传则保留 DB 既有值（无记录回落 `'[]'` / `'open'`）。响应新增 `projects`。
  - `GET /wf/api/community/profile` 响应新增 `projects`。
- `aliyun-backend/wf-app.js` → `getCreatorProjects(userId)`：从「只返回 `p.creator_id = ?`」扩展为「**我发起或参与续写**」（`p.creator_id = ? OR EXISTS(continuations joined)`），`LIMIT 8` 提到 `LIMIT 24`，排序补 `p.id DESC` 兜底；增量返回 `isCreator`、`myCount`，既有 `id/name/status/continuationCount/authorCount/createdAt/updatedAt` 不变。
- `aliyun-backend/site-knowledge.js` → `CORE_GUIDE`：删除「创作者社区 / 发现创作者 / 8 项擅长方向 / 我的主页」旧口径，改写为「接力广场」三标签、等你接力与全站新鲜接力流的按钮行为、极简资料、点击顶部写作字数进度条直达「我的 → 写作勋章」、极简作者卡与同舟合写记录；历史世界书归档入口文案同步改为「接力广场 -> 我的」。
- `aliyun-backend/ai-provider.js` → `pickMockSiteAssistant`：写作勋章分支与社区分支（正则新增 `接力广场|发现创作者|我的主页`）的 mock 回答改为接力广场口径；世界书分支里的归档入口文案同步。
- `wf.html`：`#mainNav` 移除 `#btnAwards`、`#btnCommunity` 文案改「接力广场」；删除整个 `#awardsModal`；`#communityModal` 标题改「接力广场」、三标签改为 `data-community-tab="plaza|activity|profile"`；删除 `#communityDiscoverPanel` / `#communitySearch` / `#searchCreators` / `#communityCreators` / `#communitySpecialties`；新增 `#communityPlazaPanel`（含 `#communityOpenRelays`、`#communityRecentRelays`）、`#communityProfileAwards`、`#communityMyProjects`、`#communityBioHint`，`#communityBio` 改为 `maxlength="60"` 的单行 `<input>`，`#communityCreatorDetail` 提升为 `.community-body` 下的独立子视图。
- `wf.css`：新增 `.community-plaza-section`、`.community-section-head`、`.community-relay-list`、`.relay-card*`、`.relay-quote`、`.relay-flag`、`.relay-focus`（广场跳转定位高亮）、`.creator-card-minimal`、`.creator-detail-top`、`.creator-cowritten`、`.community-profile-card`、`.community-my-projects`；`.community-profile-awards` 从金色边框小卡片改为普通区块容器；`@media (max-width: 660px)` 内补齐接力卡片、资料表单、作品直达、作者卡返回/关注与弹窗标签的 `min-height: 44px`。
- `wf.js`：
  - 社区段（`// ===== 接力广场 =====`）整体重写：`COMMUNITY_TABS = {plaza, activity, profile}`、`normalizeCommunityTab`（旧 `feed/subscriptions` → `activity`，其余已下线标签回落 `plaza`）、`loadCommunityPlaza`、`renderCommunityPlaza`、`openRelayCardHtml`、`recentRelayCardHtml`、`loadCommunityActivity`、`loadCommunityProfile`（并行拉 `/community/profile` + `/writing-awards/me`）、`fillCommunityProfile`（改为读模块变量，不再吃参数）、`renderCommunityMyProjects`、`renderCommunityCreatorDetail`、`closeCommunityCreatorDetail`、`showCommunityCreator`、`toggleCommunityFollow`、`openRelayProject`、`focusRelayTarget`、`openCommunityProfileAwards`。
  - 勋章相关：`renderWritingAwardsModal` → `renderWritingAwardsWall`（改渲染进 `#communityProfileAwards`）；删除 `openWritingAwardsModal` / `closeWritingAwardsModal` / `writingAwardsRequestId`；`renderWritingAwardStrip` 改为整条进度条 `strip.onclick = openCommunityProfileAwards`；`equipWritingAward` 改调 `renderWritingAwardsWall`。
  - 清理死引用：`applyMandatoryBindGate` 去掉 `btnAwards`、Esc 处理器去掉 `awardsModal` 分支、`openNotificationTarget` 的 `action === 'awards'` 改调 `openCommunityProfileAwards`、文件末尾 `btnAwards/closeAwardsModal/awardsModal` 绑定整段删除。
  - **必须保留** `invalidateCommunityCollaboration()`（协作室代码在 `bindCollaborationRequestActions` 与 `renderCollaborationTeam` 中调用）与 `openCommunityCreator(creatorId)`（作品详情作者名 `.js-creator-profile` 与团队成员 `.js-team-creator` 调用）。
- `scripts/test-relay-plaza.js`（新建）：专项回归，覆盖广场接口字段与排序、领笔/完结作品不出现在 `openRelayProjects`、接力流倒序与摘录/有效字数/佩戴称号、合写记录（含查看自己为空）、`projects` 覆盖「发起或参与」、极简资料兼容（旧客户端完整参数、只传笔名签名保留旧值、长度上限不放宽、非法值仍 400）、`wf.html` 静态防回归。
- `scripts/test-collaboration-room.js`：断言从旧独立勋章弹窗与 `discover,activity,profile` 标签改为「接力广场」三标签、`#communityProfileAwards` 勋章墙、极简作者卡与合写区块、`renderCommunityPlaza` 卡片渲染，并新增「已移除 `#awardsModal` / `#btnAwards` / `#communitySpecialties` / `#communityDiscoverPanel`」防回归。
- `scripts/test-continuation-ui.js`：第 13 行缓存号断言改为 `['wf.css?v=23','wf.js?v=24']`。
- `package.json`：`test` 脚本在 `test-writing-awards.js` 之后接入 `node scripts/test-relay-plaza.js`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - **无任何表结构 / 迁移改动**，未新增第三方 npm 依赖。
  - 新增 `GET /wf/api/community/plaza`（需登录，未登录 401）。响应 `{ openRelayProjects: [...], recentRelays: [...] }`；`openRelayProjects` 每条含 `id/name/creatorId/creatorName/continuationCount/totalWords/lastContinuationId/lastAuthorId/lastAuthorName/lastAuthorAward/lastUpdatedAt/endingSnippet/isSubscribed`；`recentRelays` 每条含 `id/projectId/projectName/projectStatus/seq/authorId/authorName/authorAward/wordCount/excerpt/createdAt/isOpenForRelay`。`lastAuthorAward` / `authorAward` 为已佩戴称号对象或 `null`。
  - `GET /wf/api/community/creators/:id` 增量返回 `coWrittenProjects`（查看自己时为空数组）；`projects` 语义扩展为「该创作者发起或参与续写」，新增 `isCreator` / `myCount`。
  - `GET / POST /wf/api/community/profile` 增量返回 `projects`。`POST` 的 `specialties` / `collaborationStatus` 变为**可选**：未传则保留既有值，旧客户端传 `specialties: []` 仍按原行为写入 `'[]'`。
  - **规格与真实 schema 的偏差（重要）**：需求文档写的 `projects.status = 'active'` 与 `migrations/001_init.sql` 的 `CHECK (status IN ('in_progress','completed'))` 不符，实现统一按 `'in_progress'` 过滤空笔作品，否则广场永远为空。
  - `recentRelays` 按需求「关联未删除作者与所属作品」使用 INNER JOIN，**作者被软删除的段落不会出现在新鲜接力流**；`openRelayProjects` 用 LEFT JOIN，作者已删除时回落显示「已删除用户」。
  - 后端 `MAX_CREATOR_BIO_LENGTH = 500` **未放宽**；前端输入框 `maxlength="60"` 只限制键入，历史超长签名原样回显并由 `#communityBioHint` 提示「可自行精简」，**不截断数据**。
- **前端静态资源缓存号 (`?v=`)**：`wf.html` 已同步升级为 `wf.css?v=23`、`wf.js?v=24`；`scripts/test-continuation-ui.js` 第 13 行断言同步为 `['wf.css?v=23','wf.js?v=24']`。未改动 `site-*.css` / `site-*.js`，其余页面缓存号不变。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 `CORE_GUIDE` 与 `ai-provider.js` mock 回答；`scripts/test-writing-guide.js` 全部正则断言保持 100% 通过。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run check`：通过（57 个 JS 文件 + 2 个内联 HTML 脚本）。
  - `npm test`：13 项全绿（smoke / paragraph-comments / paragraph-previews / writer-lock-timeout / life-progress / worldbook-canon / writing-awards / **relay-plaza** / writing-guide / city-cache / trade / server-hardening / email-auth）。
  - 浏览器回归 5 套 × 双视口（360px / 1280px）全部通过：`test-continuation-ui.js`、`test-collaboration-room.js`、`test-relay-reference.js`、`test-life-ui.js`（各 10 项），以及一次性的无头 Chrome 专项检查（接力广场三标签 + 极简作者卡 + 去接力 / 读这一段）。
  - 无头 Chrome 专项结论：**0 个 JS 报错**；文档 / 页面 / 弹窗 / `.community-body` / 作者卡横向溢出全部为 0；360px 下触控高度 44–68px；点「去接力」「读这一段」全程无 `/claim` 请求、`currentWriterId` 保持为空（绝不自动锁笔）。
  - **登录态验收未执行**：本轮未持有真实线上账号，未做登录后的线上功能验收（仅本地 `test-relay-plaza.js` 用临时账号覆盖了接口契约）。
- **Git 状态**：基准提交 `ed40933`。本轮 11 个改动文件 + 本变更文档 + `.agents/changes/INDEX.md` 以 `git commit --only` 精确提交（`feat(community): refactor creator community into Relay Plaza with open-relay & fresh stream`）并推送 `origin/main`；工作区原有的无关未跟踪文件（`.workbuddy/*`、`a-share-daily-review-20261208.html`）未纳入提交。
- **线上部署状态**：`deployed-aliyun`。已热备线上数据库后，用 `rsync -avzR` 仅同步本轮 11 个改动文件 + 本变更文档到 `tianyang@39.97.40.93:/var/www/wanderingfiction`，远程 `.agents/changes/INDEX.md` 用 `git show HEAD:.agents/changes/INDEX.md` 覆盖，随后 `pm2 reload wanderingfiction-api`；公网核验 `/health`、`/wf/api/health`、`/wf/api/assistant/status`（知识库版本刷新且 `pageCount: 3`）以及 `wf.html` / `wf.css?v=23` / `wf.js?v=24` 的 SHA-256 与本地逐字节一致。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **不要再把 `projects.status` 写成 `'active'`**：真实 schema 只有 `'in_progress'` / `'completed'`，广场空笔筛选依赖 `'in_progress'`。
- **「去接力」「读这一段」只做定位与高亮，绝不能自动锁笔**：`openRelayProject()` → `focusRelayTarget()` 只加 `.relay-focus` class（约 2.6s 后移除），不得调用任何 `/claim` 接口或触发 `.js-claim` 按钮。
- **删除 DOM 必须同步删除 JS 绑定**：浏览器回归夹具会内联真实 `wf.html` + `wf.js`，任何顶层 `el('不存在的ID').onclick = …` 都会在加载时抛错导致测试失败。已删除的 `#btnAwards` / `#awardsModal` / `#communitySearch` / `#searchCreators` / `#communityCreators` / `#communityRecruitments` / `#communityCollaboration` / `#communityCollaborationStatus` / `#communitySpecialties` 不得再被引用。
- **必须保留 `invalidateCommunityCollaboration()` 与 `openCommunityCreator()`**：协作室（创作团队 / 招募 / 申请）代码仍在调用，删掉会连带打断作品内协作室。
- **勋章佩戴会改变广场作者展示**：`equipWritingAward()` 成功后需 `communityLoaded.delete('plaza')` 并清空 `communityDetail`，否则广场卡片上的称号会过期。
- **升级缓存号时必须同步 `scripts/test-continuation-ui.js` 第 13 行**，否则该浏览器回归会失败。
- **`recentRelays` 的 INNER JOIN 是有意为之**（需求明确「关联未删除作者与所属作品」）；若未来要展示软删作者的段落，需改为 LEFT JOIN 并回落「已删除用户」，同时更新 `test-relay-plaza.js`。
- **遗留待办**：安卓端仍停留在 v1.1.26 的社区三视图（发现创作者 / 追更与动态 / 我的主页），本次只保证后端接口向后兼容，未同步安卓 UI；接力广场的安卓端适配需另开一轮。
