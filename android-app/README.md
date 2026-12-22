# 流浪地 Android

这是“流浪地”的原生 Android 客户端，提供流浪小说创作与阅读（大厅搜索筛选分页、十段分组导航、段落目录与本机进度）、人生进度条（今日清单 / 目标 / 复盘 / 生命商店）、协作室、接力广场（等你接力 / 新鲜接力流 / 追更与动态 / 写作勋章墙）、普通用户强制绑定邮箱（管理员免绑）、邮箱账号找回、历史世界书本人只读归档、账号通知与全局 AI 助手。

## 版本

- 应用 ID：`xyz.wanderingfiction.app`
- 版本名：`1.1.31`
- 最低系统：Android 7.0（API 24）
- 目标系统：Android 16 / API 36

## 自动化测试

在仓库根目录运行下列命令。构建与测试需要 JDK 17、Android SDK 36 和 Build Tools 35.0.0。

- `npm run test:android` 运行账号单元测试、Debug Lint 并编译设备测试包。已接入 `npm run test:all`。
- `npm run test:android:device` 在已启动的模拟器或已授权测试设备上运行界面测试。连接多台设备时可用 `ANDROID_SERIAL=目标序列号` 指定一台。测试设备需带可用的系统 WebView。
- `npm run apk:build` 在生成发布文件前运行 Release 单元测试与 Lint。

设备测试通过独立的 `xyz.wanderingfiction.app.debug` 应用驱动登录、邮箱绑定、角色变化、重开应用、草稿恢复与账号切换，并核对更新检查和字数显示。测试运行器在进程内模拟接口，使用虚构数据，不向线上发送请求或邮件。每次测试清理调试包的测试偏好设置，正式包使用独立的存储。发布前需另行核对线上版本清单、安装包签名和升级安装。

## 构建

在仓库根目录运行以下命令。

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
npm run apk:build
```

正式构建读取根目录下未纳入版本控制的 `keystore.properties`。签名文件位于 `signing/`，后续更新必须沿用同一份签名。

首次构建前运行：

```bash
./scripts/create-release-signing.sh
```

构建结果写入 `release/WanderingFiction-v1.1.31.apk`，并同时生成 SHA-256 校验文件和
`release/android-release.json` 在线版本清单。

## 发布更新

每次发布必须同时修改：

- `version.properties`：递增版本号和版本代码。
- `release-notes.json`：填写发布日期、摘要和本次更新内容。

构建并发布：

```bash
npm run apk:build
npm run apk:deploy
```

应用启动时最多每 6 小时读取一次在线版本清单并提示更新；“我的”页面也可以随时手动检查。
安装包下载完成后会先核对 SHA-256，再交由 Android 系统校验签名和安装。
