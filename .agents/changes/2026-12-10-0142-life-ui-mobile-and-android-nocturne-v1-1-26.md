---
timestamp: "2026-12-10 01:42:37 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "e7527e5"
summary: "统一人生进度条与全站暗夜活字 UI、删除冗余说明并增强易用性（日常快加/行内设分/折叠展开/钱包直达），全面优化手机网页端适配，并发布暗夜活字风格 + 原生人生进度条 Android v1.1.26"
files_changed:
  - "life.html"
  - "life.css"
  - "life.js"
  - "site-writing.css"
  - "index.html"
  - "wf.html"
  - "wf.css"
  - "worldbook.html"
  - "worldbook.css"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-reference.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/ai-provider.js"
  - "README.md"
  - "android-app/version.properties"
  - "android-app/release-notes.json"
  - "android-app/app/src/main/res/values/colors.xml"
  - "android-app/app/src/main/res/values/styles.xml"
  - "android-app/app/src/main/res/values-v27/styles.xml"
  - "android-app/app/src/main/res/values-v31/styles.xml"
  - "android-app/app/src/main/res/drawable/*"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/Ui.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AppScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/HomeScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/FeaturesScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/PacaScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ProfileScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AssistantDialog.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WorldbookScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WorldbookCanonScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WritingAwardsScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/CreatorCommunityScreen.java"
---

# 统一人生进度条与全站暗夜活字 UI、删除冗余说明并增强易用性（日常快加/行内设分/折叠展开/钱包直达），全面优化手机网页端适配，并发布暗夜活字风格 + 原生人生进度条 Android v1.1.26

## 1. 变更背景与目标 (Why)

用户提出三项核心诉求：
1. **人生进度条前端优化**：对齐全站「暗夜活字 · 墨玉与朱砂（Nocturne Atelier）」设计体系，删去大段教学式冗余说明保持简洁，并显著提升日常操作易用性。
2. **手机网页端适配优化**：消除窄屏（360px / 390px）下的导航拥挤、日期条溢出、标签栏横向滚动、高堆叠挤占首屏及 iOS 输入框自动放大等问题。
3. **安卓 App 更新与视觉统一**：旧版 Android v1.1.25 仍停留在浅绿旧主题与旧版 PACA；需全面切换为与网站一致的暗夜活字深色视觉体系，并上线原生「人生进度条」替代旧版 PACA，发布正式版 v1.1.26（`versionCode=28`）。

## 2. 核心改动定位 (Where & What)

### Web 端：人生进度条 UI 统一、文案精简与易用性增强
- `life.html`：
  - 顶部横幅去掉自定义 `Life Progress` eyebrow 与圆角发光胶囊，完全对齐 `wf.html` / `worldbook.html` 的 `h1 + .banner-pitch + #whoami.muted` 结构；对齐 `site-notices.js?v=entry2`、`site-assistant.js?v=visible2` 与新版 `site-writing.css?v=20261210-ui4`、`life.css?v=8`、`life.js?v=8`。
  - 删除今日清单 / 主线 / 支线 / 生命商店各分区标题下方的英文 eyebrow 与冗长说明段落，压缩 `#authGate` 与 `.site-footer` 为高信噪比短句。
  - 今日清单头部整合为 `.day-toolbar`（日期标题 + 紧凑步进器 `‹ / date / › / 今天` + `添加事情`）；主线/支线头部新增 `#toggleAllMainBtn` / `#toggleAllSideBtn` 全部收起/展开按钮；全部弹窗补齐 `.modal-head` 与右上角关闭按钮 `.icon-btn`。
- `life.css`：
  - 继承 `body.writing-page` 的外边距（解决切页时 `.home-header` 左右跳动与底部被 AI 助手按钮遮挡问题）；所有圆角收敛为全站 3px/4px 活字圆角，去除毛玻璃 `backdrop-filter` 与多余硬编码色，全部引用 `--wf-*` 令牌。
  - 新增 `.daily-quick-form`（日常一行快加）、`.insert-points`（任务树行内设分）、`.history-scroll`（限高滚动历史面板）；`.wallet-item` 使用 `justify-content: stretch` 实现左对齐数值与右对齐增量。
  - 严格限定四档全站断点（`1160 / 940 / 720 / 660`）：660px 档实现四标签等宽一屏全览、三轨统计单行三列、紧凑日期与添加栏并排、任务树缩进收敛（10px）、底栏抽屉式弹窗与安全区留白。
- `life.js`：
  - `renderWallet()`：删除 `.line-foot` 冗余句与「可兑换 XX 奖励」文案；钱包三卡点击直达 `生命商店`，主线卡点击/回车直达 `主线`。
  - `renderDay()` & `submitDailyQuick()`：在 `日常` 分组内置一行快加表单（名称 + 积分 + 每天重复，回车即建并保留输入焦点）；`#goTodayBtn` 在当天自动隐藏；顺延提示精简为单行 `含 N 项往日顺延事项`。
  - `renderInsertPanel()` & `submitInsert()`：删除 `.insert-hint` 说明句，位置按钮精简为带方向符号的短标签（`＋子事情` / `＋子目标` / `↑上方目标` / `↓下方目标` / `↑上方事情` / `↓下方事情` / `⤴套上层目标`），新增行内积分输入框 `.insert-points` 并在点击「详细」时带入草稿名称与积分；新增 `toggle-all-tree` 全部展开/收起。
  - `renderReward()`：不可兑换原因（`还差 X 分` / `已兑完` / `已下架`）直接呈现在主按钮上；弹窗上下文通过 `setModalContext()` 空时自动隐藏。

### Web 端：全站手机网页端适配
- `site-writing.css`（`v=20261208-ui3 → v=20261210-ui4`）：660px 档收紧 `.home-header` 印章/字号与动作位、`.home-nav` 均分布局、统一 `body.writing-page` 底部安全区留白以避让悬浮 AI 助手、收紧 `.writing-page-banner` 垂直高度、全站表单控件统一 `font-size: 16px` 防止 iOS 自动缩放、收紧 `.focus-editor` 与 `.site-footer` 手机内边距。
- `index.html`、`wf.css`（`v=18 → v=19`）、`worldbook.css`（`v=9 → v=10`）、`wf.html`、`worldbook.html`：同步缓存号；优化首页移动横幅高度、小说页沉浸阅读顶栏与头部操作网格、世界书双书架全宽切换与关联小说选择行换行。
- `scripts/smoke-test.js`、`scripts/test-continuation-ui.js`、`scripts/test-relay-reference.js`：将 `life.css` 纳入全站四档断点强制断言；同步 `wf.css?v=19`、`wf.js?v=20`、`site-writing.css?v=20261210-ui4` 缓存号断言。

### Android App v1.1.26（暗夜活字风格统一 + 原生人生进度条）
- `android-app/app/src/main/res/values/colors.xml`、`styles.xml`、`values-v27/styles.xml`、`values-v31/styles.xml`：切换基类为 `@android:style/Theme.Material.NoActionBar` 深色主题，统一墨玉底色 `#090A0D`、面板 `#111318`、朱砂 `#C94628`、鎏金 `#CFA968`、浅色文字 `#F2ECE1`，关闭浅色状态栏/导航栏标志；同步更新启动页与应用图标（`ic_launcher_foreground.xml`、`ic_splash.xml`）为朱砂方印视觉，新增 `ic_life.xml` 并移除旧 `ic_timer.xml`。
- `Ui.java`：全量对齐 `site-tokens.css` 色板与 3dp/4dp 锐利圆角、衬线标题、新增 `leftAccentCard()` / `topAccentCard()` / `eyebrow()` / `brandMark()` / `softButton()` / `smallButton()` / `smallSoftButton()` / `smallDangerButton()` / `darkSpinner()`。
- `MainActivity.java`、`AppScreen.java`、`HomeScreen.java`、`FeaturesScreen.java`、`ProfileScreen.java`、`AssistantDialog.java`：顶栏新增朱砂 `WF` 方印徽标，底栏第三项切换为 `进度`（`NAV_LIFE` → `LifeProgressScreen`）；首页改版为暗夜活字 Hero + 实时拉取 `/life/day/:today` 的工作台入口；功能页与个人页移除 PACA 文案；系统栏切为深色。
- `WorldbookScreen.java`、`WorldbookCanonScreen.java`、`NovelScreen.java`、`WritingAwardsScreen.java`、`CreatorCommunityScreen.java`：清零全部历史浅色硬编码 `Color.rgb(...)`，`WorldbookScreen.spinner()` 改由 `Ui.darkSpinner()` 统一承载，小说沉浸阅读器 `ReaderScreen` 同步为夜间墨玉暖纸风格。
- `LifeProgressScreen.java`（新增）与 `PacaScreen.java`（删除）：完整原生实现人生进度条（三轨余额与主线已获积分头栏、今日清单含日期切换/顺延提示/日常一行快加/勾选发分、主线与支线任务树含任意位置插入/套上层目标/上移下移/全部折叠展开/目标领分与撤销、生命商店含兑换/上下架/兑现状态切换与积分明细）。
- `android-app/version.properties`、`android-app/release-notes.json`、`README.md`、`aliyun-backend/site-knowledge.js`、`aliyun-backend/ai-provider.js`：升级至 `VERSION_CODE=28` / `VERSION_NAME=1.1.26`，同步发版说明、文档与全站 AI 助手知识库。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无任何后端接口变更与数据库迁移；保留旧版 `/wf/api/paca/*` 路由兼容尚未升级的旧版 Android 客户端（v1.1.25 及更早）。
- **前端静态资源缓存号 (`?v=`)**：已全量同步升级并部署：
  - `site-writing.css?v=20261208-ui3 → v=20261210-ui4`（`index.html` / `wf.html` / `worldbook.html` / `life.html`）
  - `life.css?v=7 → v=8`、`life.js?v=7 → v=8`、`site-notices.js?v=entry1 → v=entry2`、`site-assistant.js?v=visible1 → v=visible2`（`life.html`）
  - `wf.css?v=18 → v=19`（`wf.html`）
  - `worldbook.css?v=9 → v=10`（`worldbook.html`）
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js` & `ai-provider.js`)**：已同步 `CORE_GUIDE`、`ANDROID_GUIDE` 与 mock 回答，明确安卓端自 v1.1.26 起支持人生进度条并与网站暗夜活字风格一致；线上已重启 `wanderingfiction-api` 生效。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run check`（52 JS + 2 inline HTML）通过；`git diff --check` 无问题；`npm test`（全部 11 套测试含新增 `life.css` 断点断言）全部通过。
  - 无头 Chrome UI 回归测试：`test-continuation-ui.js`、`test-relay-reference.js`、`test-collaboration-room.js`（360px 与 1280px）全部通过。
  - 本地 Chrome CDP E2E 与截图验收（真实后端 + 临时 SQLite，1440×900 / 390×844 / 360×800）：四主页面零横向溢出；登录态下验证日常一行快加、勾选发分、钱包跳转、主线树行内设分插入、全部收起/展开、商店按钮余额态与多尺寸截图目检，控制台 0 error。
  - Android 正式构建：`npm run apk:build`（`clean assembleRelease lintRelease` + R8 混淆与正式签名）0 编译错误、0 Lint 错误，产物 `WanderingFiction-v1.1.26.apk`（`versionCode=28`，132KB，SHA-256 `5a4b369ff50626e3c95513c3f1d429004a1437499e4f79ad7c90034cba0985a8`）。
  - 线上静态与公网核对：本地与阿里云文件 SHA-256 逐字节一致；`pm2 restart wanderingfiction-api --update-env` 在线；公网 `/wf/api/health`、`android-release.json`（`versionCode=28` / `1.1.26`）、`WanderingFiction-latest.apk`、`life.html`、`life.css?v=8`、`life.js?v=8`、`site-writing.css?v=20261210-ui4` 均 200；公网浏览器实测 `index.html` / `wf.html` / `worldbook.html` / `life.html` 在 1280px 与 390px 均零横向溢出、控制台 0 error、网络 0 4xx/5xx。
  - **未验收项（如实记录）**：线上公网浏览器会话当前处于未登录状态，未执行线上真实账号登录态写入验收（已按 `AGENTS.md` 规范不复制凭据、不以匿名请求或模拟会话代替）；Android v1.1.26 通过 release 编译、Lint 与产物哈希校验，未在真机/模拟器中做登录态点测。
- **Git 状态**：基准提交 `e7527e5`；主体改动已提交为 `483c85b` 并已 `git push` 至 `origin/main`；本交接文档与 `INDEX.md` 随后一并提交推送。
- **线上部署状态**：`deployed-aliyun`（2026-12-10 已同步 12 个 Web/后端文件至 `39.97.40.93:/var/www/wanderingfiction`，重启 PM2 进程，并通过 `npm run apk:deploy` 发布 `WanderingFiction-v1.1.26.apk`、`WanderingFiction-latest.apk` 与 `android-release.json`）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- `scripts/smoke-test.js` 已将 `life.css` 纳入全站四档断点校验（仅允许 `660 / 720 / 940 / 1160`）；同时 `site-ui.css` 体积上限仍为 `< 8192` 字节。
- `life.css` 的 `body[data-wf-page="life"]` 不应再覆盖 `body.writing-page` 的页面外边距，否则会导致跨页切换时 `.home-header` 左右位移或底部被 AI 助手悬浮按钮遮挡。
- Android 暗夜活字体系依赖 `Theme.Material.NoActionBar` 与 `Ui.darkSpinner()`，后续新增弹窗或下拉框请继续复用 `Ui.darkSpinner()` 与 `Ui.*` 常量，切勿引入浅色 `Color.rgb(...)` 或 `Color.WHITE` 文本硬编码。
- Android 正式发版必须继续使用本机 `android-app/signing/` 既有密钥，保证覆盖安装；后端 `/wf/api/paca/*` 接口暂保留以兼容旧版已安装 App。
- `.workbuddy/` 与 `a-share-daily-review-20261208.html` 仍为无关未跟踪文件，切勿纳入提交。
