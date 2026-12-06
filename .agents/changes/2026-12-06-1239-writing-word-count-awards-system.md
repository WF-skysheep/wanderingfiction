---
timestamp: "2026-12-06 12:39:43 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "6842493"
summary: "上线写作字数奖励与称号系统：500至50万有效字（9档）+ 3至365天连更（7档）、历史追溯静默补发、一次性防刷解锁、称号佩戴与社区/段落展示"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/001_init.sql"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "package.json"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "scripts/test-writing-awards.js"
---

# 上线写作字数奖励与称号系统：500至50万有效字（9档）+ 3至365天连更（7档）、历史追溯静默补发、一次性防刷解锁、称号佩戴与社区/段落展示

## 1. 变更背景与目标 (Why)

按用户批准的 `/plan` 设计文档与批注要求，为流浪小说新增完整的**写作字数奖励与可佩戴称号系统**：基于作者全部已发布小说正文（开篇 + 续写）的不含空白有效字数（9 档：500 ～ 500,000 字）与连续创作天数（7 档：3 ～ 365 天，共 16 枚徽章），自动静默追溯历史已发布正文；数据库以 `(user_id, award_key)` 主键锁死每档永久仅可解锁一次，删段会重算当前字数但不收回徽章且不可重复刷奖；支持随时佩戴或卸下已解锁称号，并在流浪小说顶部进度条、写作勋章弹窗、创作者社区名片/勋章墙及段落作者署名旁展示。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/migrations/001_init.sql` & `aliyun-backend/db.js`：新增 `creator_writing_awards` 表及索引 `idx_creator_writing_awards_user_unlocked`；在 `creator_profiles` 增加 `equipped_award_key` 列迁移；`runMigrations(db)` 末尾增加幂等历史追溯函数 `backfillHistoricalWritingAwards(db)`（静默回填不刷屏站内信）。
- `aliyun-backend/wf-shared.js`：新增 `WRITING_AWARD_CATALOG`（16 项：字数 500/2000/5000/1万/3万/5万/10万/25万/50万 + 连更 3/7/14/30/90/180/365 天）、`WRITING_AWARD_MAP`、`getWritingAwardMeta`、`beijingDateKeyFromTimestamp`、`computeWritingStreaks`；扩展通知常量 `kind: 'award'` 与 `action: 'awards'`。
- `aliyun-backend/wf-app.js`：实现 `getUserWritingMetrics`、`syncUserWritingAwards`、`getUserWritingAwardsPayload`；在 `getCreatorProfile`、`listCreators` 中补充 `stats.words`、`stats.currentStreak`、`stats.longestStreak`、`equippedAward` 与（详情页）`awards`；在 `getCreatorWorkspace` 附带 `writingAwards` 摘要。
- `aliyun-backend/routes/community.js`：新增 `GET /wf/api/writing-awards/me` 与 `POST /wf/api/writing-awards/equip`（严格校验 `awardKey` 已解锁或为空）。
- `aliyun-backend/routes/worldbooks.js`、`aliyun-backend/routes/writing-admin.js`、`aliyun-backend/routes/projects-collaboration.js`：创建开篇、提交续写、保存修订成功后实时调用 `syncUserWritingAwards` 并在响应返回 `newlyUnlockedAwards`；项目列表与详情的 `continuations[]` 关联返回已验证的 `authorAward`。
- `aliyun-backend/routes/auth-assistant.js`：`GET /wf/api/health` 新增 `writingAwards: true`。
- `aliyun-backend/site-knowledge.js` & `aliyun-backend/ai-provider.js`：同步 `CORE_GUIDE` 与离线问答说明写作勋章与称号系统。
- `wf.html`、`wf.js`、`wf.css`：新增 `#btnAwards`、`#writingAwardStrip` 顶部字数与下一档进度条、`#awardsModal` 双轨徽章与佩戴弹窗、社区名片字数/连更/佩戴称号与主页勋章墙、我的主页勋章快捷卡、`.line-head .author-award-pill` 段落作者小印章，以及发布/修订后的即时解锁祝贺 toast 与通知跳转；资源缓存号升至 `wf.css?v=16`、`wf.js?v=18`。
- `scripts/test-writing-awards.js` & `package.json`：新增专项集成测试并接入 `npm test`，覆盖 16 档目录、365 天连更算法、历史迁移静默追溯、实时解锁通知、删段重发防刷、修订解锁、403 未解锁佩戴拦截及全链路传播。
- `scripts/test-collaboration-room.js` & `scripts/test-continuation-ui.js`：更新资源缓存号断言至 `wf.css?v=16` / `wf.js?v=18`，并在 Chrome 360px/1280px 覆盖顶部进度条、勋章弹窗、佩戴实时更新、社区徽章墙与段落作者印章渲染。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：
  - 新表 `creator_writing_awards(user_id, award_key, unlocked_at, unlocked_words, unlocked_streak)`，联合主键 `(user_id, award_key)`。
  - 既有表 `creator_profiles` 新增列 `equipped_award_key TEXT NOT NULL DEFAULT ''`（通过 `ensureCreatorCommunityTables` 幂等迁入）。
  - 新接口：`GET /wf/api/writing-awards/me`、`POST /wf/api/writing-awards/equip`。
  - 增量兼容字段：`workspace.writingAwards`、`profile.stats.words/currentStreak/longestStreak`、`profile.equippedAward`、`profile.awards`、`continuations[].authorAward`、以及开篇/续写/修订响应中的 `newlyUnlockedAwards`（旧版 Android `v1.1.24` 忽略未知键，完全兼容）。
- **前端静态资源缓存号 (`?v=`)**：已同步升级 `wf.html` 中的 `wf.css?v=16` 与 `wf.js?v=18`，并更新 `scripts/test-continuation-ui.js`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 `CORE_GUIDE` 与 `aliyun-backend/ai-provider.js`。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `git diff --check`：通过
  - `npm run check`：通过（47 JS files, 1 inline HTML scripts）
  - `npm test`：全部 9 项自动化测试通过（含新增 `scripts/test-writing-awards.js`）
  - Chrome 无头 UI 套件：`test-collaboration-room.js`、`test-relay-reference.js`、`test-continuation-ui.js`（360px & 1280px）全部通过
- **Git 状态**：基准提交 `6842493`，代码提交 `ccf506a` 已先推送至 `origin/main` 后再执行阿里云部署。
- **线上部署状态**：`deployed-aliyun`（已发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction`，并完成 `pm2 reload wanderingfiction-api`）：
  - **部署前热备份**：`/home/tianyang/wf-writing-awards.4Kde7c/`（含原代码文件与 SQLite 热备 `wf.db.backup`）。
  - **线上历史追溯与健康校验**：`wanderingfiction-api` 在线，`https://api.wanderingfiction.xyz/wf/api/health` 返回 `200 writingAwards: true`；生产库自动静默追溯补发 3 位作者共 5 枚历史徽章（`words_500`: 3、`words_2000`: 2，零历史消息刷屏）；线上 `wf.html`、`wf.css?v=16`、`wf.js?v=18` 与本地 SHA-256 逐字节一致。
  - **线上登录态验收说明**：本轮未提供线上真实登录账号凭据，未执行线上真实登录态佩戴/发布回读（未以匿名 401 或模拟会话替代）；所有登录态解锁、防刷、佩戴与渲染交互均已在本地 `test-writing-awards.js` 与 Chrome 浏览器测试套件（360px & 1280px）中完整验证通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **一次性解锁防刷不可破坏**：所有奖励写入必须走 `INSERT OR IGNORE INTO creator_writing_awards` 依赖联合主键防重，切勿在删除段落时删除 `creator_writing_awards` 行，否则会导致删段重发刷通知/刷记录。
- **`notifyUser` 签名**：系统通知请传入 `notifyUser(userId, null, content, metadata)`（第二个参数为 `senderId`，非 null 会触发 `users(id)` 外键检查）。
- **佩戴合法性校验**：任何读取 `creator_profiles.equipped_award_key` 的 SQL 或 JS 均需校验其存在于 `creator_writing_awards` 且属于 `WRITING_AWARD_MAP`。
- **Android 后续同步**：现有 `v1.1.24` 兼容无异常；原生 Android 徽章墙与佩戴入口可在 Stage 2 (`v1.1.25`) 一并补齐。
