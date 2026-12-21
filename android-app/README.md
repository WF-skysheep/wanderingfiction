# 流浪地 Android

这是“流浪地”的原生 Android 客户端，提供流浪小说创作与阅读（大厅搜索筛选分页、十段分组导航、段落目录与本机进度）、人生进度条（今日清单 / 目标 / 复盘 / 生命商店）、协作室、接力广场（等你接力 / 新鲜接力流 / 追更与动态 / 写作勋章墙）、普通用户强制绑定邮箱（管理员免绑）、邮箱账号找回、历史世界书本人只读归档、账号通知与全局 AI 助手。

## 版本

- 应用 ID：`xyz.wanderingfiction.app`
- 版本名：`1.1.29`
- 最低系统：Android 7.0（API 24）
- 目标系统：Android 16 / API 36

## 构建

本机需要 JDK 17、Android SDK 36 和 Build Tools 35.0.0。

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

构建结果写入 `release/WanderingFiction-v1.1.29.apk`，并同时生成 SHA-256 校验文件和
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
