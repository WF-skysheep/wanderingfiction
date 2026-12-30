---
timestamp: "2026-12-30 21:42:05 +08:00"
scope: "android"
deploy_status: "committed-local"
base_commit: "34b05ab"
summary: "Android 1.1.33 在覆盖安装后清理旧安装任务，避免重启重复提示，保留管理中心和原下载文件"
files_changed:
  - "README.md"
  - "android-app/README.md"
  - "android-app/app/src/androidTest/java/xyz/wanderingfiction/app/SessionFlowTest.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AppUpdateManager.java"
  - "android-app/release-notes.json"
  - "android-app/version.properties"
---

# Android 1.1.33 在覆盖安装后清理旧安装任务，避免重启重复提示，保留管理中心和原下载文件

## 1. 变更背景与目标 (Why)

验证管理中心上线时，Android 16 上的 1.1.31 可以发现并下载 1.1.32。若尚未同意应用发起安装就从外部覆盖安装同一文件，旧下载任务在每次重启后仍会请求安装权限。保留已发布的版本化文件，另发 1.1.33 修复。八个管理栏目及权限沿用 1.1.32。

## 2. 核心改动定位 (Where & What)

- `AppUpdateManager` 构造时核对待安装版本和本机版本，当前版本已满足时清理任务。新下载记录目标版本。旧版采用显示更新弹窗时记录的版本兼容迁移。
- `verifyAndInstall` 在读取和回调时校验下载 ID，销毁后忽略旧回执。`completedDownloadUri`、`cancelPending` 与 `clearPending` 处理已移除任务和用户主动取消。保留已下载的 APK 和当前账号。
- `SessionFlowTest.externalInstallClearsLegacyAndVersionedPendingUpdateWithoutTouchingLogin` 覆盖旧记录、独立版本号、重启及登录保留。`android-app/version.properties`、`release-notes.json`、根目录和安卓 README 更新到 1.1.33，versionCode 为 35。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 本机 `wf_updates` 新增 long 型 `pending_version_code`，旧任务仅首次回退读取 `last_prompted_code`。安装前的 HTTPS 地址校验、SHA-256、系统签名校验不变，不修改登录或草稿。
- 没有后端 API、数据库、权限以及网页静态文件变更，无需更新 `?v=`。本轮仅修复安装任务，管理中心说明沿用 1.1.32 客户端提示和现有 `CORE_GUIDE`。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run test:android`、`npm run apk:build`、`git diff --check` 通过。Debug / Release 各 11 项单测通过，Lint 无问题。Android 16 手机（1080×2400）和平板（1800×1600）尺寸 `npm run test:android:device` 各 20 项通过。八栏目隔离后端联调详情见 [1.1.32 记录](./2026-12-30-2135-android-admin-center-1132.md)。
- 原样保留 1.1.31 → 1.1.32 的重复安装提示，签名版 1.1.33 覆盖安装后两次冷启动均无重复提示。首次安装时间、原下载文件 SHA-256 不变，「我的」显示 1.1.33。
- 正式包 212588 字节，SHA-256 为 `c126e6c810bc82b359899f23a494c545e7f2dbcc26345ac20ee7da74f98c2028`。签名 v2 通过，证书 SHA-256 为 `b822135378f37eeacb58d5208ca975765a659568eefe8eaa81c833af2071513d`，与 1.1.31、1.1.32 相同。最低 API 24，目标 API 36。
- Git 基准 `34b05ab`，本记录与修正代码一同提交推送。当前为 `committed-local`，线上下载清单仍为 1.1.32。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 发布后不得在同一版本化 URL 上替换不同字节的包。部署前比较远端 main、清单和现有包，备份 latest、校验及清单。保留签名，持续增加版本代码。
- 重启测试要同时覆盖应用内安装和下载后手动覆盖安装。过时任务只能清理下载状态，不应触发安装权限提示、删除有效文件或清理登录状态。
- 设备测试用隔离账号。没有登录线上管理员的安卓真机，不能把隔离联调视为线上安卓实号验收。
