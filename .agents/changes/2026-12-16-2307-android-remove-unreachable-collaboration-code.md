---
timestamp: "2026-12-16 23:07:56 +08:00"
scope: "android"
deploy_status: "committed-local"
base_commit: "d3c2cfa"
summary: "删除 Android 协作室不可达的大纲/讨论/评审/任务旧代码及死辅助方法与冗余构造器，收拢为创作团队，净减约 1935 行，无接口与行为变更"
files_changed:
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
---

# 删除 Android 协作室不可达的大纲/讨论/评审/任务旧代码及死辅助方法与冗余构造器，收拢为创作团队，净减约 1935 行，无接口与行为变更

## 1. 变更背景与目标 (Why)

全栈代码冗余审查的第 1 条：Android `NovelScreen.CollaborationScreen` 已收拢为创作团队，`render()` 只调用 `renderTeam()`，但旧版创作方向、共同大纲、讨论、评审、创作任务 5 个标签页的渲染与请求代码仍整段残留（约 1,760 行），且仍指向后端已退役的 `/collaboration/outline|discussions|reviews|tasks` 接口；同时 `labelLine`、`joinNonEmpty`、`worldCategoryLabel`、`deleteDiscussion` 与若干构造器/字段已无调用。目标是零行为变化地删除不可达代码，降低文件体积与误接退役接口的风险。

## 2. 核心改动定位 (Where & What)

- `android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java` → `CollaborationScreen`：
  - 删除 `addTab` 至 `renderTeam` 之前的整段不可达实现，包括 `renderBrief`、`openOutlineCount`、`renderOutline`、`showOutlineForm`、`moveOutlineNode`、`deleteOutlineNode`、`compact`、`renderDiscussions`、`renderReviews`、`renderTasks` 及其对应的新增/编辑/删除/选择日期弹窗等私有方法。
  - 删除仅被旧标签页调用的 `deleteDiscussion`、`labelLine`、`joinNonEmpty`、`worldCategoryLabel`，保留团队页使用的 `joinArray`。
  - 删除 `TAB_BRIEF`、`TAB_OUTLINE`、`TAB_DISCUSSIONS`、`TAB_REVIEWS`、`TAB_TASKS` 常量及 `CATEGORY_VALUES/LABELS`、`REVIEW_CATEGORY_VALUES/LABELS`；保留外部 `CreatorCommunityScreen` 引用的 `TAB_TEAM`。
  - 删除 `activeTab`、`initialReviewTargetId`、`showResolvedReviews`、`pendingDiscussionId` 字段及 5 参/6 参构造器；保留 3 参构造器与供 `CreatorCommunityScreen` 兼容调用的 4 参 `(…, int initialTab)` 构造器（参数不再参与渲染）。
  - 清理因删除而不再使用的 import：`DatePickerDialog`、`Color`、`HorizontalScrollView`、`Calendar`、`TimeZone`。
  - `createView`/`load`/`render`/`renderTeam`/`addApplicationForm`/`removeTeamMember` 逻辑未变：协作室仍只显示“团队招募 + 团队成员 + 合作请求”。
- 文件规模：`NovelScreen.java` 4,209 行 → 2,336 行（净减 1,873 行；Git diff 统计 +62 / -1,935）。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无变化。仅删除客户端不可达代码，不调用任何后端接口；保留的团队读写仍走原有 `/projects/:id/collaboration`、`/recruitment`、`/applications`、`/team/:userId` 接口。
- **前端静态资源缓存号 (`?v=`)**：不涉及（仅 Android Java 源码）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及。
- **Android 资源/版本**：未改 `version.properties`、`release-notes.json`、`res/` 或 Gradle 配置；未重新打包/发布 APK。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `./scripts/run-gradle.sh :app:compileReleaseJavaWithJavac --offline --console=plain`：BUILD SUCCESSFUL。
  - `./scripts/run-gradle.sh :app:lintRelease --offline --console=plain`：BUILD SUCCESSFUL。
  - `npm run check`：通过（58 个 JS 文件与 2 个内联脚本语法检查通过）。
  - `npm test`：全部通过（含 Node 测试 7/7、trade smoke、server hardening、email auth 与本地 SMTP 送达检查）。
- **Git 状态**：已本地提交并推送至 `origin/main`，提交 `d3c2cfa`（`refactor(android): remove unreachable collaboration tabs and dead helpers`）。
- **线上部署状态**：`committed-local`。本次为 Android 端零行为变化的死代码清理，未递增版本号或重建正式 APK，因此未同步至阿里云；线上 Android 仍为 v1.1.28（versionCode 30），清理将在下一次 Android 发版时随构建带入。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- `CollaborationScreen` 当前只承载创作团队页；不要重新接入已退役的 `/projects/:id/collaboration/outline|discussions|reviews|tasks` 接口。
- `CreatorCommunityScreen` 仍引用 `NovelScreen.CollaborationScreen.TAB_TEAM` 并调用 4 参构造器（`activity, projectId, projectName, TAB_TEAM`）；修改构造器签名时需同步该调用点。
- 团队页面依赖 `renderTeam` 内的 `Ui.badge(activity, "招募中", Ui.PRIMARY_DARK, Ui.SOFT_GREEN)` 等既有文案与按钮行为；后续重构团队页应保持现有请求路径与“移除成员/申请加入”确认语义不变。
- 本次未改动 `WorldbookScreen`、`HomeScreen`、`FeaturesScreen` 等其他冗余项；审查清单其余条目（数据库双真源、PACA 兼容链路、前端 API 客户端收敛等）仍待后续处理。
