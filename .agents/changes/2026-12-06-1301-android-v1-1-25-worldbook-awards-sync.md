---
timestamp: "2026-12-06 13:01:35 +08:00"
scope: "android"
deploy_status: "deployed-aliyun"
base_commit: "aa4da92"
summary: "同步全量 Web/后端新特性至 Android v1.1.25（世界书×小说强关联与正典保护、16档写作字数/连更勋章称号、不含空白有效字数及段落交互优化）"
files_changed:
  - "README.md"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/CreatorCommunityScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/HomeScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ParagraphCommentsScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ProfileScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ReaderFeedbackScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/Ui.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WorldbookScreen.java"
  - "android-app/release-notes.json"
  - "android-app/version.properties"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WorldbookCanonScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WritingAwardsScreen.java"
---

# 同步全量 Web/后端新特性至 Android v1.1.25（世界书×小说强关联与正典保护、16档写作字数/连更勋章称号、不含空白有效字数及段落交互优化）

## 1. 变更背景与目标 (Why)

自 Android `v1.1.24`（`versionCode=26`）发布以来，后端与 Web 端陆续完成了 5 项重大升级：① 世界书×小说强关联、一书多作品共享宇宙、正典防篡改保护（`canonLocked`）、词条补充建议与透明修订史；② 彻底移除已退役的历史作品回响；③ 段落评论按钮与段操作同行且隐藏 0 评论文案；④ 全端统一为不含空白字符的有效字数（单段上限 12,000 字）；⑤ 16 档写作字数（500→50 万字）与连续创作（3→365 天）勋章称号系统。用户要求将全部更新同步到安卓端并构建发布正式版 `v1.1.25`（`versionCode=27`）。

## 2. 核心改动定位 (Where & What)

- `android-app/app/src/main/java/xyz/wanderingfiction/app/Ui.java`：新增 `MAX_CONTINUATION_EFFECTIVE_WORDS = 12000`、`MAX_CONTINUATION_RAW_CHARS = 24000`、与 JS/SQLite 完全一致的空白正则 `WHITESPACE_PATTERN`（含 `\u3000` 全角空格与 `\uFEFF` 等）、`countEffectiveChars(...)`、`formatNumber(...)`、`progressTrack(...)` 与 `attachEffectiveWordCounter(...)` 实时有效字数计数器。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/WritingAwardsScreen.java`（新增）：完整原生写作勋章与称号页，对接 `GET /wf/api/writing-awards/me` 与 `POST /wf/api/writing-awards/equip`；提供 2×2 统计卡片、当前佩戴称号栏、字数/连更两轨道共 16 档勋章进度与佩戴/卸下按钮；暴露复用静态方法 `awardBadge(...)`、`buildStrip(...)`、`announceUnlocked(...)`。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/WorldbookCanonScreen.java`（新增）：4 栏世界书正典视图（`设定`、`建议`、`修订`、`同宇宙`），对接 `GET /worldbooks/:id`、`GET/POST/DELETE /worldbooks/:id/proposals`、`POST .../review`、`GET /worldbooks/:id/revisions`；提供静态词条匹配器 `findMatchedEntries(...)`、词条弹窗 `showTermDialog(...)`（含关联关系及非创建者「建议补充本词条」入口）和建议表单 `showProposalDialog(...)`（`new_entry` / `append_entry`）。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/WorldbookScreen.java`：列表页新增「我的世界书」(`/worldbooks`) 与「全部世界书」(`/public/worldbooks?page=1`) 双书架切换、作者名、`正典保护` 与待审建议角标、多作品关联摘要；`WorldbookDetailScreen` 支持 `canEdit` 只读控制、正典锁定时禁用删除并强制填写 `revisionNote`、展示 1 对多 `linkedProjects` 列表及「以此世界观开新小说」按钮，并提供直达 `WorldbookCanonScreen` 建议与修订史的快捷入口。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java`：
  - 大厅并行拉取 `/writing-awards/me` 渲染顶部进度条与「写作勋章」入口；项目卡片展示 `worldbookTitle` 标签；新增 `NovelScreen(activity, preselectedWorldbookId)` 构造函数支持「以此世界观开新小说」。
  - `showCreateDialog` 新增「挂载世界书（选填）」选择器、24,000 原字符上限 + `attachEffectiveWordCounter` + 12,000 有效字校验、`announceUnlocked` 庆祝提示。
  - `NovelDetailScreen` 新增世界书正典铭牌（4 栏直达）与未绑定时创建者一次性补挂世界书（`POST /projects/:id/worldbook`）；正文段落展示作者佩戴称号 `authorAward`、命中世界书词条的横向可点标签条，并将「写评论 / 评论 N」与「修订本段 / 版本记录」整合到同一行（0 评论时不显示数字）；彻底移除已退役的 `outlineNode`/`handoff` 渲染。
  - `ContinuationDraftSession` 与 `showContinueDialog` 彻底移除对已退役 `/writing-context`、`/handoff-draft`、大纲节点与交接单的调用，改为「查看上文」段落选择器 +「世界书正典」弹窗 + 输入时 250ms 防抖实时词条浮现条，并切换为有效字数校验与 `announceUnlocked`。
  - `ContinuationRevisionScreen.showRevisionForm` 移除已退役 `openReviews` 勾选框，切换为有效字数校验与 `announceUnlocked`；`CollaborationScreen.renderWorldbooks` 按钮直达 `WorldbookCanonScreen`。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/ParagraphCommentsScreen.java`：评论数为 0 时不再显示 `全部评论 · 0` 标题。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/HomeScreen.java`：在 `renderCreatorWorkspace` 中新增 `写作勋章` 行，解析 `workspace.writingAwards` 展示累计有效字数、连更天数与勋章进度并跳转 `WritingAwardsScreen`。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/ProfileScreen.java`：在快捷入口增加「写作勋章与称号」入口。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/CreatorCommunityScreen.java`：创作者卡片与详情页新增佩戴称号 `equippedAward` 展示、累计有效字数与连更天数统计；`CreatorDetailScreen` 新增「写作勋章墙」区块；`renderProfile` 新增「写作里程碑与称号」摘要卡与「管理勋章」按钮。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java`：`openNotification()` 新增 `action="awards"` 跳转 `WritingAwardsScreen`，以及 `action="worldbook"` 根据 `kind="worldbook_proposal"` / 修订通知直达 `WorldbookCanonScreen` 的「词条建议」或「正典修订史」标签页。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/ReaderFeedbackScreen.java`（已删除）：彻底清理已退役的历史作品回响页面源码。
- `android-app/version.properties`、`android-app/release-notes.json`、`README.md`：版本号升级至 `VERSION_CODE=27`、`VERSION_NAME=1.1.25`，更新发版说明及最新版下载地址说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：本次仅改动 Android 原生客户端与文档，未修改后端路由或 SQLite 表结构；全面消费后端已上线的新接口与字段（`GET /writing-awards/me`、`POST /writing-awards/equip`、`GET /public/worldbooks`、`GET /worldbooks/:id/proposals`、`POST /worldbooks/:id/proposals`、`POST .../review`、`DELETE .../proposals/:pid`、`GET /worldbooks/:id/revisions`、`POST /projects/:id/worldbook`、`project.worldbook`、`line.authorAward`、`newlyUnlockedAwards`），并移除了安卓端对已退役 `/writing-context`、`/handoff-draft` 的失效请求。
- **前端静态资源缓存号 (`?v=`)**：不涉及（未改动 Web 端 `.css`/`.js`/`.html`）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及（Web/后端知识库此前已随功能上线同步）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run apk:build`（`clean assembleRelease lintRelease` + R8 混淆）：构建成功，0 编译错误、0 Lint 错误，产物 `WanderingFiction-v1.1.25.apk`（`versionCode=27`，SHA-256 `0217d3a6a55ac0b6e716df141ca5dccb58876a0074a6c8c49517257357cfed68`）。
  - `git diff --check`、`npm run check`（47 JS + 1 inline HTML）、`npm test`（全套 9 组服务端/冒烟/世界书正典/写作勋章测试）：全部通过。
  - 验收说明：Android APK 本次通过正式 release 编译、`lintRelease` 及产物校验验证，未在真机/模拟器中以登录态交互点测。
- **Git 状态**：已在 `9877feb` 提交并推送至 GitHub `origin/main` 后执行阿里云发版。
- **线上部署状态**：`deployed-aliyun`（已通过 `npm run apk:deploy` 上传至阿里云 `39.97.40.93:/var/www/wanderingfiction/downloads/`，公网 HTTPS `android-release.json` 返回 `versionCode=27` / `versionName="1.1.25"`，且 `WanderingFiction-latest.apk` 与 `WanderingFiction-v1.1.25.apk` 实测 SHA-256 均为 `0217d3a6a55ac0b6e716df141ca5dccb58876a0074a6c8c49517257357cfed68`，逐字节一致）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **Java 空白正则不变量**：Java 默认 `\s` 不包含中文全角空格 `\u3000`；`Ui.WHITESPACE_PATTERN` 显式包含 `[\\s\\u00A0\\u2000-\\u200A\\u202F\\u205F\\u3000\\uFEFF]+`，修改字数口径时须与 `aliyun-backend/wf-shared.js` 及 `wf.js` 三端保持严格一致。
- **词条建议类型枚举**：后端 `POST /wf/api/worldbooks/:id/proposals` 接收的 `proposalType` 为 `"new_entry"` 与 `"append_entry"`（非 `"new"`/`"append"`），且正典修订史字段为 `note` / `before` / `after`，请勿误改。
- **正典防篡改校验**：`worldbook.canonLocked == true` 时，`WorldbookDetailScreen` 修改总览/词条/关系须传非空 `revisionNote`，且不得删除世界书、已有词条或已有关系。
- **APK 签名一致性**：正式发版必须继续使用本机 `android-app/signing/` 既有签名密钥，确保用户设备可直接覆盖升级。
