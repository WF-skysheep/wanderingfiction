---
timestamp: "2026-12-16 19:44:19 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "4190c59"
summary: "横屏和矮屏首页保留两个入口与小图，限时读取和重连恢复登录，历史归档明确失败与重试状态"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.html"
  - "life.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "site-config.js"
  - "site-notices.js"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "worldbook.js"
---

# 横屏和矮屏首页保留两个入口与小图，限时读取和重连恢复登录，历史归档明确失败与重试状态

## 1. 变更背景与目标 (Why)

手机横屏两个主要入口无法同时看全，部分横屏还请求 406 KB 的大图。连接卡住时没有恢复入口，归档读取失败会被误报为空，切换归档还可能导出前一本。

## 2. 核心改动定位 (Where & What)

- `index.html` 调整 `.writing-banner` 矮屏和横屏栅格、`picture` 选图。四页预连接 API 域名。
- `site-config.js` 的 `readSignal`、`sessionUnavailable` 与 `site-notices.js` 的 `check` 管理限时读取、联网恢复。`wf.js`、`worldbook.js`、`life.js` 的 `api` 复用该信号。
- `worldbook.html` 的 `#archiveStatus` 及 `worldbook.js` 的 `loadArchiveShelf`、`showArchiveStatus`、`selectWorldbook` 区分空、加载和故障，读取新书先撤下旧文档。
- `scripts/test-site-ui.js` 增加小屏、联网去重与归档故障回归。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.js?v=31`、`life.js?v=19`、`worldbook.js?v=14`、`site-config.js?v=3`、`site-notices.js?v=entry5` 联动各页和测试断言。同步 `site-knowledge.js` 与 `ai-provider.js` 重连及只读归档说明。
- 登录状态 GET 8 秒，普通 GET 15 秒，已有外部 signal 优先。不重发写入。无请求结构、表结构、Cookie、配置或存储键变化。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 隔离 Chrome 9 组登录和 7 组访客视口，667×375 第二入口底边 565→334，844×390 改用 115545 字节小图。模拟 8 秒卡住可手动重新连接，四页 503 恢复时重复 online 仅重查一次。两本归档慢切换时无法导出前一本，重试只显示正确内容。
- `deployed-aliyun`，代码 `53fe232` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.yMlFQ2Sw`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 真实 Chrome 登录首页 320×568、667×375、844×390 底边分别在 535、334、330，实际选择 mobile.jpg。清单和本人归档正常加载，归档只验证状态。专属临时 7 字小说与评论回读，删除评论后重开为空，删除作品刷新按标题无结果，原字数和首页进度恢复。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留邮箱校验与草稿独立保存超时。归档依旧只读，不给其他人开放历史内容，不将请求异常当作空列表。
