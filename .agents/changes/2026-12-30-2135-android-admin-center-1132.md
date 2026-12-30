---
timestamp: "2026-12-30 21:35:57 +08:00"
scope: "android"
deploy_status: "deployed-aliyun"
base_commit: "4c1852e"
summary: "Android 1.1.32 同步网页管理中心八个栏目，按账号复核权限，保留接力正文修订记录并修复空参数删除请求"
files_changed:
  - "README.md"
  - "android-app/README.md"
  - "android-app/app/src/androidTest/java/xyz/wanderingfiction/app/SessionFlowTest.java"
  - "android-app/app/src/androidTest/java/xyz/wanderingfiction/app/WfTestRunner.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AccountSession.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ApiClient.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AppScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AssistantDialog.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelAdminScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ProfileScreen.java"
  - "android-app/app/src/main/res/values/strings.xml"
  - "android-app/release-notes.json"
  - "android-app/version.properties"
  - "android-app/app/src/androidTest/java/xyz/wanderingfiction/app/AdminFixture.java"
  - "android-app/app/src/androidTest/java/xyz/wanderingfiction/app/AdminFlowTest.java"
  - "android-app/app/src/androidTest/java/xyz/wanderingfiction/app/SessionScenario.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AdminAccounts.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AdminAudit.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AdminContent.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AdminEditorial.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AdminOperations.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AdminPage.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AdminProjects.java"
  - "android-app/app/src/test/java/xyz/wanderingfiction/app/AdminRulesTest.java"
---

# Android 1.1.32 同步网页管理中心八个栏目，按账号复核权限，保留接力正文修订记录并修复空参数删除请求

## 1. 变更背景与目标 (Why)

安卓 1.1.31 的「小说管理」只显示用户、作品和日志。1.1.32 把网站管理中心八个栏目放进原生界面，使用当前登录账号和既有线上接口。普通账号无入口，私人日记、未发布草稿与独立写作仍仅本人可读。

## 2. 核心改动定位 (Where & What)

- `ProfileScreen.createView` 和 `NovelScreen.render` 分别在「我的」和小说大厅显示管理员入口。`AccountSession.isAdmin` 同时核对绑定门禁与封禁状态。`AppScreen.onHidden/onForeground` 在 `MainActivity.display/replaceSession/onStop/onResume` 中负责丢弃旧界面、取消对话框和返回前台复核。
- `NovelAdminScreen.verify/render` 先读 `/auth/me`，绑定当前操作者 ID 和 `canManageRoles`，以 `Section/Route` 保存当前栏目、翻页、搜索和上下文定位。`AdminPage` 统一异步请求、刷新重试、二次确认和冲突提示，界面销毁后忽略迟到响应。`res/values/strings.xml` 提供计数、配图与冲突文案。
- `AdminAccounts.users/queue/thread` 负责消息、墨滴、限制、删除、任免及反馈复核。`AdminProjects.project/team` 负责作品状态、当前执笔、置顶、复制导出、招募、邀请和请求处理。
- `AdminContent.locate/revise` 用每页 12 段的序号定位后再次比对原段落 ID，修订前显示首处对照，保留原作者和理由。`AdminEditorial.edit/picks` 只读公开稿与站点六张配图，支持期号和周栏目。
- `AdminOperations.overview/notices` 实现待办、近 7/30 天统计、公告历史与群发预览。`AdminAudit.draw` 支持分组、关键词、按天分页与详情。
- `SessionScenario` 提取原设备测试的共同登录夹具，`WfTestRunner/AdminFixture` 仅在 androidTest 进程内响应请求，`AdminFlowTest/SessionFlowTest/AdminRulesTest` 覆盖入口与降权、管理员操作、冲突、版本与字段保护。`README.md`、`android-app/README.md`、`version.properties` 与 `release-notes.json` 同步 1.1.32（34）。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 复用既有 `/wf/api/admin/*`、`/projects/:id/collaboration`、`/projects/:id/export.txt`、`/continuations/:id`、`/public/stories`。无后端、SQLite、Cookie、持久化字段及系统权限变更，无跨端搬运凭据。站点授权管理员才可验证本人密码任免，站内任命管理员不能任免他人。
- 限制时长用 JSON null 表示永久，0 解除。保留 `expectedBalance`、`ifLockVersion`、反馈 `version`、修订 `baseRevisionCount`、周选稿 `week/slot/seq/version/remove`。公告默认只发横幅，携带 UUID、`expectedUsers` 和 `expectedBanner`，冲突后须重新核对。
- `ApiClient.request` 的无参数 DELETE 显式提交 JSON 空对象，避免 Android 隐式表单类型导致服务器返回 415。有参数的删除仍保留版本号。移除旧无版本号的 `adminRevokeProjectBoost` 包装，撤销助力统一走作品设置。
- 网页静态资源及 `?v=` 无变化。配图沿用 `/photos/{key}.webp?v=1`。网站 `CORE_GUIDE` 已包含八个栏目、权限和隐私规则，沿用现有后端。安卓 `AssistantDialog` 新增管理中心入口及隐私提示，页面上下文仅包含页面名称与 `/admin.html`，不发送表单、记录或密码。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run test:all`、`npm run apk:build`、`git diff --check` 通过。Debug 和 Release 各 11 项单元测试，Lint 均无问题。Android 16 模拟器 1080×2400 / 420 dpi 和 1800×1600 / 320 dpi 分别完成 19 项设备测试，零失败。
- 独立临时测试包通过本机回环连接隔离的真实 Node 后端和临时 SQLite，以专用临时账号实际登录。验证八栏目，调整余额，复核申诉，选稿、置顶、修订、评论移除、公告发布及撤下。回读版本、原署名、处理理由、旧公开授权失效、草稿原样保留以及撤下后 3 个临时收件账号仍有消息。第二组核验任免、禁言、封禁与解除、站内消息、招募邀请、完结重开、TXT 导出不含草稿和删除。本轮临时账号、作品与评论清理后回读，未操作线上既有内容。临时测试包及回环地址未纳入发布。
- 正式包 `xyz.wanderingfiction.app`，最低 API 24，目标 API 36，大小 212216 字节，SHA-256 为 `b1769cb745e2a571afd168f63a7aa5aef3427168dbf5f13df42569f5e2419c8f`。v2 签名验证通过，证书 SHA-256 为 `b822135378f37eeacb58d5208ca975765a659568eefe8eaa81c833af2071513d`，与线上 1.1.31 一致。
- Git 基准 `4c1852e`，提交 `604aff4` 先推送至 GitHub main 并核对远端提交，再运行 `npm run apk:deploy`。仅发布至 `39.97.40.93:/var/www/wanderingfiction/downloads`，状态为 `deployed-aliyun`。旧版清单、latest 包和校验文件备份在服务器 `~/backups/wf-android-1132-604aff4`。
- 已从公网回读 1.1.32 版本包、latest、两份校验及清单，全部 HTTP 200，文件与本地发布包、签名及 SHA-256 一致。另一个 320dp Android 16 模拟器全新安装、冷启动和访客检查通过。1.1.31 发现新版本并下载成功，使用该文件覆盖安装后首次安装时间不变，安装后的 base.apk 与公开包逐字节一致。
- 验收发现，先在应用内下载，再从应用外覆盖安装，旧的待安装任务可能在重启时重复提示。保留此版本包，另以 1.1.33 修复。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 仅从已发表接力接口读取管理正文。禁止增加私人内容读取，修订不得跳过理由、修订计数或署名留痕。评论定位失败时须停在核对页，不能直接按段号打开替换后的内容。
- 不把管理数据或密码写入本地草稿、日志、助手或跨账号缓存。权限失效时关闭操作界面，管理员变更后按服务端会话重新核验。安卓上线时需核对版本化 APK、latest、两个校验文件和在线版本清单。
- 当前未接入已登录的安卓真机，不能把隔离测试视作线上安卓管理员实号验收。
