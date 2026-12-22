---
timestamp: "2026-12-22 17:04:27 +08:00"
scope: "android"
deploy_status: "deployed-aliyun"
base_commit: "c980545"
summary: "Android 1.1.31 修复绑定后返回、账号切换与草稿隔离，清理 20 条告警并补齐单元和设备回归，稳定小说浏览器测试"
files_changed:
  - "README.md"
  - "android-app/README.md"
  - "android-app/app/build.gradle"
  - "android-app/app/src/androidTest/java/xyz/wanderingfiction/app/SessionFlowTest.java"
  - "android-app/app/src/androidTest/java/xyz/wanderingfiction/app/WfTestRunner.java"
  - "android-app/app/src/main/AndroidManifest.xml"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AccountSession.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ApiClient.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/CreatorCommunityScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/EmailAuthDialogs.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ParagraphCommentsScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/PracticeScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ProfileScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/Ui.java"
  - "android-app/app/src/main/res/drawable/ic_grid.xml"
  - "android-app/app/src/main/res/drawable/ic_world.xml"
  - "android-app/app/src/main/res/values/colors.xml"
  - "android-app/app/src/main/res/values/strings.xml"
  - "android-app/app/src/test/java/xyz/wanderingfiction/app/AccountSessionTest.java"
  - "android-app/gradle.properties"
  - "android-app/gradle/wrapper/gradle-wrapper.properties"
  - "android-app/release-notes.json"
  - "android-app/scripts/build-release.sh"
  - "android-app/version.properties"
  - "package.json"
  - "scripts/run-novel-ui.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-reference.js"
---

# Android 1.1.31 修复绑定后返回、账号切换与草稿隔离，清理 20 条告警并补齐单元和设备回归，稳定小说浏览器测试

## 1. 变更背景与目标 (Why)

回归报告记录了 Android 的 20 条 Lint 告警、两类原生测试缺失、Chrome 续写用例偶发超时。此前后端已按角色判断强制绑邮。此次修复 Android 绑定后丢失原入口、账号切换后旧请求或编辑器仍可能操作当前会话的问题。保留普通用户的绑定要求和已有的本地草稿。

## 2. 核心改动定位 (Where & What)

- Java 源码位于 `android-app/app/src/main/java/xyz/wanderingfiction/app/`。新增 `AccountSession.fromLogin/fromMe` 统一解释登录与恢复响应。 `MainActivity.replaceSession` 在切换账号或失去管理员权限时清除旧页面、返回栈和待执行动作。 `applyLoginSession/refreshSession` 在同一用户通过邮箱校验后一次性恢复原入口。 `onEmailBindRequired` 阻止过期会话查询覆盖绑定页。 `EmailAuthDialogs.showLogin` 传递原目标，`ProfileScreen` 明示未绑管理员的真实邮箱状态。
- `ApiClient.request/download/deliver` 在入队时记录会话，在执行和主线程交付前再核对，过期响应不修改会话或触发绑定提示。公开更新清单独立于账号。 `NovelScreen.OpeningDraftSession/ContinuationDraftSession` 在上传和提交前核对所有者。 `PracticeScreen.PracticeSessionScreen` 固定草稿归属与输入框，保留提交后新写的文本。
- `AndroidManifest.xml` 移除不适用于可调整窗口的固定宽高比。删去未用的三种颜色与两个图标。 `CreatorCommunityScreen`、`EmailAuthDialogs`、`LifeProgressScreen`、`ParagraphCommentsScreen`、`PracticeScreen`、`Ui` 的 13 处显示文本改用 `res/values/strings.xml`。未新增 Lint 豁免。
- `app/build.gradle` 区分调试包与正式包，单元与设备测试依赖只用于测试。 `gradle.properties` 支持 AndroidX，Gradle Wrapper 8.14.9 固定发行包校验值。 `src/test` 下的 `AccountSessionTest` 覆盖 7 项规则。 `src/androidTest` 下的 `WfTestRunner` 将连接定向到进程内的模拟响应，`SessionFlowTest` 驱动 9 个应用场景。
- `package.json` 的 `test:all` 加入 `test:android`。连接设备后另跑 `test:android:device`。 `android-app/scripts/build-release.sh` 在输出正式包前执行发布版本单元测试与 Lint。 `version.properties`、`release-notes.json`、两份 README 同步版本与测试方法。
- `scripts/run-novel-ui.js` 供续写、协作室、接力参考测试共用。按宽度建立隔离的浏览器目录，页面仅向本机回传明确结果。仅当启动 15 秒后仍未请求页面时允许换新目录重启一次。页面超时 45 秒、断言失败和浏览器提前退出都会失败，退出后清理进程、监听和临时目录。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `POST /wf/api/auth/login` 与 `GET /wf/api/auth/me` 的 `emailBindRequired` 决定绑定流程，`user.emailBound` 只描述真实绑定状态。业务请求的 `403 EMAIL_BIND_REQUIRED` 仍生效。没有修改后端、数据库、网站静态资源或网页缓存号 `?v=`。 `aliyun-backend/site-knowledge.js` 已说明管理员免绑和普通账号要求，无需修改。
- 保留 `wf_session`、`wf_writing_drafts` 的 `opening_<uid>` 与 `continuation_<uid>_<projectId>` 及 `wf_practice_drafts` 的 `<uid>:<promptId>`。正式包仍为 `xyz.wanderingfiction.app`，测试包使用 `.debug` 后缀。测试不向服务端发送邮件、提交作品或使用真实账号。
- 版本 1.1.31，versionCode 33，最低 API 24，目标 API 36，非强制更新。发布文件为版本化和 latest 两个 APK、各自的 SHA-256 文件及 `downloads/android-release.json`。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run test:all` 检查 JS、15 份后端及功能脚本、6 组浏览器测试及 Android Debug 单元测试、Lint、设备测试包编译。长路径下续写 360/1280px 连跑 5 轮通过，另验证启动卡住可重试、断言失败和提前退出均被判失败。
- Android 16 ARM64 模拟器的手机 1080×2400 和大屏 1800×1600 配置各通过 9 项，无跳过。覆盖未绑管理员登录和重开、普通用户绑定后返回练笔、角色变化、业务提示和退出、练笔草稿恢复、开篇与续写、排队及迟到请求、公开更新清单、字数显示。未连接安卓真机，未使用生产管理员登录或实发验证码。
- `npm run apk:build` 通过。Debug 和 Release 各 7 项单元测试全部通过，Lint 均为零错误零警告。两版签名一致，模拟器上从 1.1.30 覆盖安装 1.1.31 后保留初次安装时间，正式版冷启动和首页入口可见。
- 正式包 SHA-256 为 `24993da3c1e06665d0f0abda37bc1b4c7ea98cb8d2b380934f4eac6d3889505d`。
- 基准为 `c980545`，代码提交 `4a90f87` 已推送 GitHub main 并核对远端。用 Git 暂存内容的独立副本重跑 `npm run test:all` 通过，覆盖 74 个 JS 文件、1 段行内脚本、15 份后端与功能脚本、6 组浏览器测试以及 Android 检查。
- `deployed-aliyun`。2026-12-22 17:06（北京时间）经 `npm run apk:deploy` 更新 `39.97.40.93:/var/www/wanderingfiction/downloads` 的 5 个发布文件。原 1.1.30 保留，原 latest、校验文件、清单和交接索引备份在 `/home/tianyang/backups/wf-android-1131-4a90f87-p4dmH5`。未覆盖网站业务代码，未重启 API。
- 从公网读取的版本清单、两份 APK、两份校验文件均为 HTTP 200。两个 APK 各 179348 字节，逐字节与本机签名产物相同。公开文件的 SHA-256、签名、versionCode 33 与下载地址核对通过。首页下载链接仍指向 `/downloads/WanderingFiction-latest.apk`。
- 发布后通过 Chrome 的真实已绑定会话核对练笔工坊、流浪小说账号信息和退出入口。未退出账号，未接触既有作品或评论，未创建线上测试内容。未在安卓正式包以真实账号登录，线上管理员及未绑定普通用户的实发邮件场景未验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 登录时保留服务端给出的绑定决定，禁止用本地角色伪造已绑定状态。切换账号时不要清除旧用户的本地草稿，也不能用新账号重发旧保存动作。已经送达后端的操作不会被本地切换撤回。
- 保持正式签名及应用 ID 不变。设备测试只清理独立调试包中的测试设置，测试环境需可用的 WebView。模拟器数据覆盖客户端行为，不能代替线上真实账号和真机验收。
- 下次发版继续递增版本代码，同时核对版本清单、两个 APK 和校验文件。更新测试脚本不需要重启生产 API。
