---
timestamp: "2026-12-19 23:35:52 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "8181e16"
summary: "对齐三页平板与短横屏入口，保留勋章按钮焦点，避免书架动画带偏正文锚点"
files_changed:
  - "index.html"
  - "life.css"
  - "life.html"
  - "practice.css"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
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

# 对齐三页平板与短横屏入口，保留勋章按钮焦点，避免书架动画带偏正文锚点

## 1. 变更背景与目标 (Why)

参考 Meta Astryx 的 TabList、TopNav 与 Skeleton 布局。切换工作区时 768×1024 的四个操作原先分处 y=227、145、162，568×320 的小说和人生还要多占一行。在勋章墙刷新账号时原按钮消失导致关闭后焦点丢失。WebKit 的书架入场动画还会在长篇直链就绪后引发第二次滚动，进而打断转屏定位。

## 2. 核心改动定位 (Where & What)

- `site-writing.css` 的 `#main > .module-area`、`.module-nav` 和 `data-session-state=pending`。721–979 宽和 480 以上且高度不超过 500 的视口，标题与进度同排，四个入口在下一行。980 以上正常桌面继续左右分栏。
- `wf.js` 的 `renderWritingAwardStrip` 保留触发按钮，更新进度和称号。`wf.css` 用 `writing-awards` 容器在空间不足时收紧按钮，`.story-entry:has(#projectDetailTitle:focus) #projectsPanel` 仅在直达标题时把书架排除出浏览器滚动锚点候选，继续播放动效。
- `life.css` 的 `#mainLine`、`#walletBar` 及 `practice.css` 的 `#bannerMeta` 精简横屏进度和主线，分离练习次数和墨滴数值。`scripts/test-site-ui.js` 增加跨页位置、点按区、真实滚动锚点回归。`scripts/test-collaboration-room.js` 检查佩戴后节点和焦点。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 五个公开 HTML 共用 `site-writing.css?v=20261219-width1`。`wf.html` 引用 `wf.css?v=58`、`wf.js?v=67`，`practice.html` 引用 `practice.css?v=14`，`life.html` 引用 `life.css?v=33`。烟测、接力与续写入口的版本断言联动。
- 导航顺序、四个入口、账号权限、API、表结构、浏览器存储与 Android 均保持原契约。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 和浏览器专项 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 通过。首次 320 像素进度检查出现一次瞬时偏差，追加诊断后复测通过。
- 本地隔离 SQLite 的 Chromium、WebKit 对照 20 个常规尺寸和 31 个带管理员、长用户名、8 位数字、三位计数和称号的组合。480–1440 的短横屏以及 721–979 平板均对齐。768×1024 三页 y=144，568×320 三页 y=116，按钮高 48。两引擎各 39 个等待会话到工作区的切换点无导航高度差。
- 两引擎各 6 个尺寸触控进入写作勋章、墨滴商城和三个积分筛选，关闭恢复勋章按钮。长篇直链 WebKit 原 27 次中 12 次偏离，修后两个引擎各 27 次无偏离，另验短篇 22 次和横竖屏、读到半途、搜索返回、延迟响应。
- **线上部署状态**  `deployed-aliyun`，网站代码 `91be8ce37f` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r33-91be8ce3.drkWGjCm`。
- 本轮静态发布，未重启服务。发布清单 12 个文件的 SHA-256 一致。五个 HTML 携带旧 ETag 返回 200，新 ETag 返回 304。公网 6 个页面地址、22 个资源地址哈希一致，4 个健康和配置端点正常。
- 公网 Chromium、WebKit 桌面与移动访客首屏、练笔回跳、注册与找回提醒通过，无非读取请求。邮箱绑定仅核静态文案。没有可用的线上真实登录入口，本轮未以真实账号验收登录后状态，未创建线上作品、评论或发送邮件。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留 `.module-area` 的真实起点和首屏样式，短横屏只有标题、进度与入口共用网格。入口 y 按同一视口比较，变宽后桌面不应拉伸成四个巨大按钮。
- 不可整块重建 `#writingAwardStrip` 令原生 dialog 丢失触发节点。勋章称号仅在极窄进度容器中省略，仍可从勋章墙查看。不要用全局禁用滚动锚定或停用动效来修复直链。
- 浏览器登录测试走本地隔离服务，公网真实账号验收必须单独说明。
