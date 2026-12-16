---
timestamp: "2026-12-16 23:19:00 +08:00"
scope: "android"
deploy_status: "deployed-aliyun"
base_commit: "2e9981c"
summary: "同步网站最新能力至 Android v1.1.29（versionCode 31）：首页只读今日进度、大厅搜索筛选分页与最近阅读、长篇十段分组与段落目录/本机进度、草稿与商店版本冲突保护/幂等回执、通知未读分页与精确定位、助手失败保留与停止等待"
files_changed:
  - "android-app/version.properties"
  - "android-app/release-notes.json"
  - "android-app/README.md"
  - "README.md"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ApiClient.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ScreenTools.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/HomeScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ParagraphCommentsScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ProfileScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/CollaborationUi.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AssistantDialog.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java"
---

# 同步网站最新能力至 Android v1.1.29（versionCode 31）

## 1. 变更背景与目标 (Why)

用户要求“发新安卓版，和网页同步”。网站 2026-12-16 12:34 之后连续上线多轮改进（首页只读进度、项目大厅搜索筛选、长篇十段导航、阅读目录与进度、草稿/发布冲突恢复、协作通知定位、通知未读分页、助手重试、商店奖励快照等）。本次在保留现有 Android 暗夜活字原生界面与全部旧接口兼容的前提下，将这些与用户直接相关的功能与契约同步到原生客户端，并递增发布新 APK。

## 2. 核心改动定位 (Where & What)

- `ApiClient.java`：`JsonCallback` 新增默认三参 `onError(message, status, data)` 供冲突恢复读取响应体（旧回调不改仍可用）；新增带请求体 `delete(path, body, callback)`；错误路径统一透传响应 JSON。
- `ScreenTools.java`：新增 `newRequestId()`（32 位小写十六进制 uuid），用于开篇/续写/评论/兑换幂等回执。
- `HomeScreen.java` → `renderCreatorWorkspace`：今日进度由 `/life/day/{today}` 改为只读 `GET /auth/me?overview=1`，展示 `overview.day.done/total` 与 `overview.todayWords`，避免日期接口生成重复日常项。
- `NovelScreen.java`：
  - `NovelScreen` 大厅：改为调用 `GET /projects?summary=1&limit=20&page=&scope=all|open|subscribed|mine&q=`，支持书名/创建者搜索（320ms 防抖 + 输入法回车立即查询）、四档筛选、加载更多、失败重试与空态查看全部；移除本地过滤全量列表的旧实现。
  - 本机最近阅读：`SharedPreferences("wf_reader_progress")` 保存 `last_<uid>` 与 `pos_<uid>_<projectId>`（只存项目/段落实 ID、段落序号、偏移，不存正文）；大厅顶部展示继续阅读卡片与清除按钮；详情 404 自动清理失效最近记录。
  - `NovelDetailScreen`：超过 10 段时按 10 段分组渲染，顶部/底部 `buildDetailGroupNavigator` 提供上十段、下十段、选段（`showGroupPickerDialog`）与直达最新；提交续写后自动切到最新组并滚到底部。删除按钮与后端一致：管理员可删任意段，普通作者仅末段且非首段、未完结；确认框展示《书名》、段号、作者与节选，请求期间按钮防重复。完成/删除项目携带 `ifLockVersion=project.lockVersion`，409 时提示并刷新。加载失败提供原地重试。
  - `OpeningDraftSession` / `ContinuationDraftSession`：记录服务端返回的 `version`，云同步草稿携带 `ifVersion`；收到 `409 OPENING_DRAFT_CHANGED` / `CONTINUATION_DRAFT_CHANGED` 时暂停云端覆盖、保留本机草稿并提示。
  - 新建开篇：提交携带 `requestId`，同内容重试复用同一编号；网络错误/5xx 时用 `GET /writing-drafts/opening?requestId=` 核对 `publishedProjectId`，若已创建则直接清理草稿并进入作品详情。
  - 续写提交：携带 `requestId` 与 `ifVersion`；冲突时标记草稿冲突并保留输入，草稿同步/发布均不静默覆盖。
  - `ReaderScreen`：工具栏可横向滚动并新增「目录」；目录列出全部段落并支持「从头读」跳转；滚动防抖保存本机阅读位置，字号/作者标记切换与重开页面恢复原段偏移。
  - `CollaborationScreen`：新增构造器接收通知里的 `requestId`，`GET /projects/:id/collaboration?requestId=` 定位并在 `CollaborationUi.addRequest` 高亮目标请求；已处理或不可见时提示。
- `ParagraphCommentsScreen.java`：发布评论/回复携带 `requestId`，同内容重试复用、成功或业务失败后重置；新增 `targetCommentId` 构造重载，高亮目标评论并滚动定位。
- `MainActivity.java`：评论通知把 `commentId` 传入评论页；`community` 通知若带 `projectId` 直达协作室并传 `targetId` 作为 `requestId`；退出登录调用 `AssistantDialog.clearHistory()`。
- `CollaborationUi.java`：`addRequest` 新增高亮重载。
- `LifeProgressScreen.java`：奖励编辑、删除、兑换携带 `ifVersion`；兑换携带 `requestKey`，网络失败保留同一键以幂等重试；409 时刷新商店并提示核对。
- `ProfileScreen.java`：`loadMessages` 改为未读优先分页（`GET /messages?limit=20&offset=&unread=1`），支持「查看全部 / 只看未读」切换、加载更多、首屏与翻页失败重试、未读徽标；不再自动调用 `/messages/mark-all-read`，仅打开具体通知时标已读。
- `AssistantDialog.java`：按账号在内存保存最近 12 条成功问答并在重开时恢复；退出清空；失败不入历史且把问题还原到输入框；等待中提供「停止」按钮，迟到响应按序号丢弃。
- 版本与文档：`version.properties` 升至 `1.1.29` / `versionCode 31`；更新 `release-notes.json`、`android-app/README.md`、根 `README.md` 下载链接。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：仅 Android 客户端消费既有线上契约，无后端/数据库改动。涉及：`GET /auth/me?overview=1`、`GET /projects?summary=1` 的 `q/scope/page/limit/hasMore`、`ifLockVersion`、`ifVersion`、`requestId`（32 位小写 hex）、评论 `commentId` 与幂等、`GET /messages?unread=1&limit=&offset=&total`、`GET /projects/:id/collaboration?requestId=`、奖励 `version`/`ifVersion`/`requestKey`、助手 `/assistant/chat`。
- **本机存储**：新增 Android SharedPreferences `wf_reader_progress`（`last_<uid>`、`pos_<uid>_<projectId>`）；助手历史仅内存按账号隔离；未改动既有草稿键 `wf_writing_drafts`。
- **前端静态资源缓存号 (`?v=`)**：不涉及（未改 Web 静态资源）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`npm run check` 通过；`npm test` 全部通过；`npm run apk:build` 通过（含 `clean assembleRelease lintRelease`、R8 混淆与正式签名）；`apksigner verify --print-certs` 确认签名证书 SHA-256 `b822135378f37eeacb58d5208ca975765a659568eefe8eaa81c833af2071513d`；`git diff --check` 无空白错误。
- **本地产物**：`android-app/release/WanderingFiction-v1.1.29.apk`，SHA-256 `2c2ade872be9ff18862cec91fd28405d7d6163714ba45ccefb7554108a449aa3`，清单 `versionName=1.1.29`、`versionCode=31`。
- **Git 状态**：代码提交 `2e9981c` 已推送 `origin/main`（`feat(android): sync latest web reading, notification and conflict recovery (v1.1.29)`）；本交接文档随后提交推送。
- **线上部署状态**：`deployed-aliyun`。已运行 `npm run apk:deploy` 发布到 `tianyang@39.97.40.93:/var/www/wanderingfiction/downloads`（版本包、校验文件、清单及 `WanderingFiction-latest.apk` 均已更新）；回读公网 `android-release.json` 为 `1.1.29 / versionCode 31`，公网版本包与 latest 的 SHA-256 均与本地一致（`2c2ade...49aa3`），HTTP 200，大小 149,012 字节。
- **未执行项**：当前环境无 Android 真机/模拟器与真实账号会话，未做设备端登录态交互点测；联网路径由正式构建、签名校验、公网产物核对及既有后端测试覆盖。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要把首页今日进度改回 `/life/day/:date`：该接口可能生成每日项，首页必须使用只读 `/auth/me?overview=1`。
- 开篇/续写/评论/兑换的 `requestId` 必须保持 32 位小写十六进制；重试只在同一内容/同一请求下复用，内容改变即换新编号，否则后端返回 409 拒绝。
- 草稿同步冲突时不得用本机内容强行覆盖云端（`conflictPaused` 必须保留）；后续若要提供“对照选择云端/本机版本”，需基于冲突响应体里的 `draft/version` 显式让用户选择。
- 段落删除 UI 必须继续匹配后端规则（管理员任意段，普通作者仅末段且非首段、未完结），分组导航必须使用绝对段号 `seq`，不能使用组内下标。
- 通知中心默认只看未读且分页；不要在进入页面时整批 `mark-all-read`，仅在用户打开单条通知时标已读。
- 原生 Android 仍保持暗夜活字深色主题（未搬入网页端纸色主题与网页管理台检索分页等纯网页体验）；后续如需同步应单独设计原生亮色令牌，避免直接改现有全局色值。
