---
timestamp: "2026-12-16 21:50:36 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "cc387b8"
summary: "稳定清单和归档首次加载布局，手机直链优先进入正文，书架迟到保持阅读位置"
files_changed:
  - "index.html"
  - "life.html"
  - "life.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 稳定清单和归档首次加载布局，手机直链优先进入正文，书架迟到保持阅读位置

## 1. 变更背景与目标 (Why)

等待登录和正文时，页脚会先出现在清单或归档首屏，用户准备点击时又离开视口。手机直链先显示书架，详情位置随列表、写作进度变化，慢书架还挡住了先返回的正文。

## 2. 核心改动定位 (Where & What)

- `site-writing.css` 暂时隐藏会话等待与归档首次读取期间的 `.site-footer`，稳定空白 `#archiveTotal` 尺寸。`life.js` 让 `bootstrap` 等待首次清单时沿用 pending 提示，保留加载失败的重新连接入口。
- `wf.js` 的 `bootstrap` 为首屏独立到达的统计与书架留位。明确传入 `?project=` 且页面未滚动、无焦点或哈希导航时，手机立即进入详情，`keepStoryInView` 仅在首次请求期间测量上方区域尺寸并补偿剩余偏移。离开、搜索、切书不抢焦点。
- `wf.css` 的 `.lobby-pending`、`.story-loading`、`.story-entry` 及首七张 `.project-brief`，避免用估算高度定位。`scripts/test-site-ui.js` 增加隔离延迟响应测试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 四个主页面同步 `site-writing.css?v=20261216-stable1`。`life.html` 用 `life.js?v=24`，`wf.html` 用 `wf.css?v=35` 与 `wf.js?v=39`，同步三组缓存断言。无新入口、业务步骤、API、数据库、本地存储和助手知识变更。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 额外隔离 Chrome 注入 100–580ms 的不同延迟，13 个视图对比。360×740 登录后页面无近期输入的布局位移分数加总，清单从 0.268 到 0.003、归档从 0.330 到 0.011、书架从 0.477 到 0.022（各事件取千分位后相加，非线上用户指标）。320、667、768px 直链启用或禁用滚动锚定，慢列表到达前后正文顶距均为 10px。主动滚动 540px 后位置保留，搜索、非法作品、失败重试、冷暖访问、双主题、归档及清单登录回跳、80 本书和增量续读及离线重连均通过。
- `deployed-aliyun`，代码 `dcb1396` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.KrCk1fdt`。仅更新静态文件，未重启 API。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 正式站 Chrome 真实登录，核对开篇为空后新建 16 字专用短篇。360×740 从首页直达，详情顶距约 7.24px 保持稳定，焦点在「项目详情」，整页宽 360px。返回列表重新打开，发布专用评论、删除并回读为空，删除短篇刷新检索零匹配。登录清单的目标入口和页脚正常，归档已显示本人书架，浏览器连接一度超时，不据此断言归档条目数量。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- `LOBBY_PREVIEW_SIZE` 与立即布局的前七张书卡联动。保持用户主动操作优先，首次请求完成后移除观察器，不要把等待写作进度变成阅读的必要条件。只读归档和旧清单地址保持原边界。
