---
timestamp: "2026-12-05 19:29:34 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "首页顶部导航加入最新版安卓 APK 下载入口"
files_changed:
  - "index.html"
  - "aliyun-backend/site-knowledge.js"
---

# 首页安卓版下载

## 1. 变更背景与目标 (Why)

让访客直接从主页取得正式安卓安装包。

## 2. 核心改动定位 (Where & What)

首页 .home-nav 末尾新增带 download 属性的“下载安卓版”链接，使用已有导航样式与响应式布局。CORE_GUIDE 的主页部分同步描述该入口。

## 3. 契约与联动影响 (Contracts & Side Effects)

下载地址为 /downloads/WanderingFiction-latest.apk，由 Android 发布脚本更新。未修改安装包、资源缓存号、API、存储或登录流程。

## 4. 验证与发布状态 (Verification & Deploy)

npm run check、npm test 与 git diff --check 通过。两个文件已部署至阿里云并重载 wanderingfiction-api，发布前文件备份位于 ~/wf-apk-link.9sFcE4/old/。在公网首页以 360 和 1280 像素视口实际点击并下载，文件均为 121032 字节，SHA-256 与公开校验文件一致。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

链接应继续使用 latest 地址，以便新版本发布后首页自动指向最新版。
