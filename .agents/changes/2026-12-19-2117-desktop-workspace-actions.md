---
timestamp: "2026-12-19 21:17:23 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "148c80c"
summary: "重排三页桌面工作区，四个功能集中靠左、进度靠右，保留手机吸顶并收紧草稿栏"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.css"
  - "life.html"
  - "practice.css"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "worldbook.html"
---

# 重排三页桌面工作区，四个功能集中靠左、进度靠右，保留手机吸顶并收紧草稿栏

## 1. 变更背景与目标 (Why)

用户指出桌面「接力广场」等功能入口散乱。复核正式域名、www 跳转和资源，线上文件与旧版 Git 一致，无法据此断定用户浏览器的具体差异。用同一组隔离数据和 1280×800 窗口比较，三处导航顶边原为 186、174 和 206px，每项宽约 291px，消息、三位数计数和长身份行会影响视觉重心。参考 Meta Astryx 的 [TabList](https://github.com/meta/astryx/blob/main/docs/specs/components/TabList/TabList.spec.md) 与 [顶部导航](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/shell-top-nav/page.tsx) 分组和对齐方式，沿用本站主题、图标和原生语义。

## 2. 核心改动定位 (Where & What)

- `site-writing.css` 的 `.module-nav` 在 721px 起用同一组四个按钮、分隔线和内嵌选中态。练笔和人生继续吸顶，小说只打开弹窗。`.module-area` 保留导航与正文在同一容器。
- 宽度至少 980px、高度至少 501px 时，`#main` 用两列把标题和账号放在第一行，左边四个功能最多 608px，右边是统计。`wf.css` 收拢 `#accountActions`、`#writingAwardStrip` 和 `#creatorWorkspace`，带草稿时用一行容纳标题、预览和继续按钮。980 至 1079px 保留四项统计与勋章入口，1080px 起显示进度条，1240px 起显示佩戴称号。
- `life.css` 的 `.tab-count`、`#walletBar`、`#mainLine` 留出数字与长主线空间。`practice.html` 简化中间两项可见文本，原无障碍全称保留。`practice.css` 在宽屏令墨滴入口与导航等高。`site-knowledge.js`、`ai-provider.js` 的练笔指路及 `test-writing-guide.js` 联动。
- `scripts/test-site-ui.js#checkDesktopActions` 新增真实按钮中心命中、对齐、图文单行、字数勋章、三位计数和进度同高检查。联动四个静态缓存检查。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 五页 `site-writing.css?v=20261219-desk1`，小说 `wf.css?v=52`，练笔 `practice.css?v=12`，人生 `life.css?v=31`。页面 JS、`site-tabs.js?v=3` 未变。修改站内助手指引，需同步发布两份后端 JS 并重载进程。
- 保持原 ID、按键切换、焦点归还和深链。无新依赖、接口、数据表、存储键、账号权限、交易或安卓变更。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`，site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 通过。
- 隔离 Chromium 与 WebKit 各 26 组 721 至 2560px 的窗口，含管理员、长用户名、已佩戴勋章、八位字数、草稿、三位待办、七位余额和未读点。1280×800 三页按钮顶边都为 150px，单项约 150×48，正文起点 214px。收窄至 980px 重测，统计与功能均无遮挡。黑夜与日间纸色截图复查。
- 四个小说入口分别触发及还焦，多组 320 至 1440px 触摸布局、320 至 720px 十三个宽度的三页手机进度栏与正文对齐均通过。吸顶和阅读中跨桌面断点、横竖屏复核无起点漂移。
- **线上部署状态**  `deployed-aliyun`，网站代码 `e311383a18` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r24-e311383a.mWxyFL2M`。
- 发布前旧版文件一致，SQLite 已备份，服务重载和健康检查通过。13 个发布文件 SHA256 与 Git 一致，五页携带旧 ETag 返回 200，新 ETag 返回 304，6 个正式网址和 22 个资源回读正确。
- 正式站 Chromium、WebKit 分别检查 5 页在 320、390、480、667、820、1024、1280、1440、1920px 的访客视图，三页各 7 份样式表回读与仓库一致，实际解析到 `site-writing.css?v=20261219-desk1`，无横溢、资源或脚本错误。访客回跳、邮件垃圾箱提醒通过，绑定门禁仅核对页面标记，未实发邮件。
- 当前无法使用已登录的正式浏览器，登录后的按钮和业务流程只在隔离环境测试，正式账号未验收。用户要求本轮后停下，未开始修改弹窗。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- `.module-area` 自导航的起点向下跨两行，不能把余额或奖章放到不透明导航的后面。练笔与人生的右侧统计也需要同步吸顶。不要把退出登录放回四个日常入口。
- 正式账号不可用时不能以匿名资源校验替代登录验收。当前还观察到少量作品账号点「我的作品」时勋章占据较多空间，另行跟进。
