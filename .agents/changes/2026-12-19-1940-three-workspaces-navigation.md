---
timestamp: "2026-12-19 19:40:37 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "9274676"
summary: "小说、练笔、人生统一四栏与标题，直达追更动态和我的作品，修正手机标签、弹窗还焦和助手指路"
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
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 小说、练笔、人生统一四栏与标题，直达追更动态和我的作品，修正手机标签、弹窗还焦和助手指路

## 1. 变更背景与目标 (Why)

用户希望流浪小说、练笔工坊和人生进度条更易用、更统一。原有练笔标签在小屏宽度不均，小说页退出登录与常用操作并列，查看追更动态和我的作品需打开广场后再次切换。站内助手还将练笔指向首页第三项。

## 2. 核心改动定位 (Where & What)

- `site-writing.css` 的 `.module-nav` 与 `--module-title-size` 统一三页标题、四列按钮、图标、键盘焦点和选中反馈。删除 `practice.css`、`life.css` 重复分区样式，保留人生计数和两页原吸顶机制。`practice.html` 小屏缩写练笔档案、墨滴商城，辅助技术和宽屏保留全称。
- `wf.html` 的 `#mainNav`、`#accountActions` 和 `wf.css` 的 `#writingAwardStrip` 将退出、管理与常用操作分开，宽屏并排、手机分行呈现写作统计。门禁只保留退出，未读点有无障碍说明。
- `wf.js` 的 `bindNovelShortcut`、`openProfileSection`、`setCommunityTab` 为追更动态和我的作品直达原弹窗，重试保留目标。先聚焦触发按钮，WebKit 关闭对话框可还焦，保留编辑中的个人资料与异步视图检查。`authVisible`、`applyMandatoryBindGate` 兼顾统计条移位。
- `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 和 `ai-provider.js` 本地答复说明入口和手机标签。同步站点、练笔、助手及缓存版本回归测试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 五页 `site-writing.css?v=20261219-sections1`，小说 `wf.css?v=47`、`wf.js?v=56`，练笔 `practice.css?v=9`，人生 `life.css?v=28`。`site-tabs.js?v=3`、`practice.js?v=8`、`life.js?v=33` 不变。
- 只有练笔和人生使用 `role=tablist` 吸顶。小说四项使用原生按钮和 `aria-haspopup=dialog`，不锁笔、不自动执行写操作、不遮挡下方长篇。无新接口、数据库、权限、存储和 APK 变更。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 通过。助手用例 9/9。
- 隔离 Chromium 与 WebKit 各 18 组 320 至 1440px，三个模块均无横向溢出且四项等宽高 48px。普通账号、管理员、长用户名、未读点、勋章及大量字数和待办计数复核。390px 练笔由 74/112/99/74 变为四个 90px。桌面小说书架起点从第一版四栏的 327px 提前至 252px。
- 普通与减少动效，触摸图标和键盘打开四个小说入口、关闭还焦、资料失败重试、定位列表与未保存签名保护通过。两引擎 12 轮宽高变动复查练笔和人生分区起点与阅读位置，0 次漂移。
- **线上部署状态**  `deployed-aliyun`，网站代码 `58b08a8a2e` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r18-58b08a8a.1HwkkpAI`。
- SQLite 在线备份及检查通过，PM2 重载后健康检查通过。14 个变更文件 SHA256，与 Git 一致。五页旧 ETag 200 和新 ETag 304，6 个正式网址、22 个资源、认证配置、助手状态均核对。
- 正式站 Chromium 与 WebKit 各复查五页的 320×568、390×844、667×375，三入口顺序、访客不显示业务控制、页头不溢出、练笔回跳、垃圾箱提醒通过。无资源错误、页面异常或写请求。已有真实登录窗口仍不可用，登录后的四栏导航、个人资料及快捷操作仅完成隔离账号验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 继续保留强制绑定前仅可退出的边界，不把常用入口移出 `#appArea`。作品与勋章直达同一资料面板，用户已改动资料时不能重新请求并覆盖。检查两页吸顶 1px 容差时需覆盖真实数量徽标及转屏。
- 线上登录必须用已有真实账号，不实发消息、修改个人资料或访问既有作品。
