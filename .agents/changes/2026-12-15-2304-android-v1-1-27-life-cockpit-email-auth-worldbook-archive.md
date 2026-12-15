---
timestamp: "2026-12-15 23:04:19 +08:00"
scope: "android"
deploy_status: "deployed-aliyun"
base_commit: "8837ec6"
summary: "同步网站最新能力至 Android v1.1.27（versionCode 29）：四标签人生进度条与复盘驾驶舱、长期目标/按次计分/改期撤销、邮箱唯一认证与账号找回、世界书下线与本人只读归档"
files_changed:
  - "README.md"
  - "android-app/README.md"
  - "android-app/version.properties"
  - "android-app/release-notes.json"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/EmailAuthDialogs.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ProfileScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/HomeScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/FeaturesScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WorldbookScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WorldbookCanonScreen.java"
---

# 同步网站最新能力至 Android v1.1.27（versionCode 29）

## 1. 变更背景与目标 (Why)

网页端与后端自 Android v1.1.26 以来完成四项重大演进，用户要求把当前网站同步到安卓并发布新版：

1. **人生进度条重构与升级**：网页四标签（今日清单 / 目标 / 复盘 / 生命商店）、左右分栏目标工作台、规划与执行分离、长期目标（无终点持续累计积分）、阶段目标进度可视化、单条改期与 5 秒撤销、复盘驾驶舱（热力图 / 周月趋势 / 目标精力分布 / 里程碑）。
2. **主流邮箱唯一认证与账号找回**：注册强制主流邮箱 + 图形验证码 + 6 位邮件验证码；用户名或已绑定邮箱双登录；忘记账号或密码通过邮箱重置并返回用户名；存量无邮箱老账号登录引导绑定唯一邮箱。
3. **流浪世界书下线**：后端写接口统一 `410`，独立页变为原创建者本人只读归档；历史关联小说详情只保留只读折叠备注；通知点击回关联作品。
4. **版本发布**：版本升至 `VERSION_CODE=29` / `VERSION_NAME=1.1.27`，构建正式签名 APK 并发布到阿里云下载清单。

同时将前序遗留未提交的 `LifeProgressScreen` 日期/请求竞态保护与 `2026-12-10-1645-life-progress-flow-consistency.md` 交接项一并纳入本次发布（相关修复已融入新版实现）。

## 2. 核心改动定位 (Where & What)

### 人生进度条（`LifeProgressScreen.java` 全量重做）
- **四标签**：`TAB_DAY=0` 今日清单、`TAB_GOALS=1` 目标、`TAB_REVIEW=2` 复盘、`TAB_SHOP=3` 生命商店；`refreshAll()` / `loadReviewOnly()` / `loadReviewDayDetail()` 与新接口 `GET /wf/api/life/review` 对齐，`WriteCallback` 构造时置 `reviewLoaded=false` 保证写入后复盘聚合刷新。
- **今日清单**：保留日期切换（`2000-01-01`~`2100-12-31`）、三轨统计条、日常一行快加与详细新建；已完成事项折叠到 `.dayDoneFold`；可领取阶段目标与当日入账卡片；`buildDayItemCard()` 顺延项展示「已顺延 N 天（原 M月D日）」，新增 `rescheduleItem()` / `showRescheduleDialog()` / `chooseRescheduleDate()` / `undoReschedule()` 对接 `POST /life/day/:date/items/:itemId/reschedule` 与 `reschedule-batch`（`restore` 撤销），提供归到今天、推到明天、移到今天、推迟一天、自选日期及 5 秒撤销条。
- **目标工作台**：`renderGoalsTab()` / `buildGoalNav()` / `buildGoalDetail()` / `buildSubgoalRow()` / `buildGoalQuickAdd()` / `buildGoalTaskRow()` / `buildSubgoalComposer()` / `buildLooseSideDetail()`；手机（`screenWidthDp < 600`）目录⇄详情切换，宽屏左右分栏；支持 `SIDE_LOOSE_ID`（`__side_loose__`）历史未归类顶层支线事情。长期目标展示 `recent.points7/points30/activeDays30/spark14` 节奏条；阶段目标展示 `progress` 进度条与百分比；子目标/具体事情快加、一键排入今日/所选日期、套上层目标、同级上移下移、已完成项折叠；`buildGoalTaskRow()` 对可重复任务显示 `↻` 与「可重复/每日固定」。
- **节点弹窗**：重写 `showNodeDialog()` 支持长期目标 / 阶段目标 / 具体事情三态与 `isOngoing` 入参、按父级限制声明（阶段目标下不可选长期目标、长期目标下可建长期或阶段子目标）、长期目标隐藏积分、重复方式文案改为「可重复执行（按次计分）」、`isRoutine` 仅对可重复非日常任务显示；`wrap` 按原节点与父级约束锁定或默认目标类型。
- **复盘驾驶舱**：`renderReviewTab()` 实现 7/30/90 天/全部周期切换与全部/主线/支线/日常轨道筛选、2×2 KPI（累计获分/活跃天数/连续推进/完成事项）、`buildReviewHeatmap()` 近一年热力图（5 档色阶、横向滚动定位最近日期、点击加载当日摘要并可跳转清单）、`buildReviewTrend()` 近 12 周/12 月三轨堆叠柱状趋势、`buildReviewGoalDistribution()` 目标精力分布、`buildReviewMilestones()` 人生里程碑并可跳转对应目标。
- **竞态与滚动**：保留 `nextRequest`/读请求序号、日期回包校验、写后刷新兜底；`render()` 从旧视图内层 `ScrollView` 读取并恢复滚动位置。

### 邮箱唯一认证与账号找回
- `EmailAuthDialogs.java`（新增）：
  - `showLogin()`：账号输入框支持用户名或已绑定邮箱，密码校验 ≥6 位，链接入口「注册新账号」「忘记账号或密码」。
  - `showRegister()`：用户名、主流邮箱、自托管 SVG 图形验证码（`GET /wf/api/auth/captcha` 经禁用 JS 的本地 WebView 渲染，避免引入第三方依赖）、邮件验证码（`POST /wf/api/auth/email/send-code`，`purpose=register`，60s 倒计时）、密码；提交 `POST /wf/api/auth/register {username,password,email,emailCode}`。
  - `showReset()`：`purpose=reset_password` 发码，`POST /wf/api/auth/password/reset {email,emailCode,newPassword}`，成功后回填返回的 `username` 并重新打开登录框。
  - `showBindEmail()`：`purpose=bind_email`，`POST /wf/api/auth/email/bind {email,emailCode}`，成功后 `refreshSession` 刷新界面。
  - 三类验证码弹窗共享 `CaptchaBox` 与 `sendCodeButton()`；每次发码/错误后强制刷新图形码（一次性消费语义）。
- `MainActivity.java`：`showAuthDialog()` 委托 `EmailAuthDialogs.showLogin()`；新增 `applyLoginSession(JSONObject)` 回填用户并刷新当前页；`openNotification()` 将历史 `worldbook` / `worldbook_proposal` 通知改跳关联作品详情或「我的」。
- `HomeScreen.java`：登录且 `emailBound=false` 时展示绑定邮箱提示卡；`buildBindEmailNotice()`。
- `ProfileScreen.java`：账号卡展示脱敏 `emailMasked`；未绑定时展示提示与「绑定邮箱」按钮；新增 `loadArchivedWorldbookEntry()` 通过 `GET /wf/api/community/profile` 仅在 `archivedWorldbookCount > 0` 时展示历史世界书归档入口。

### 流浪世界书下线与本人只读归档
- `WorldbookScreen.java`（重写）：仅保留静态复用工具 `addInput` / `spinner` / `join`；页面改为「历史世界书 · 本人只读归档」，对接 `GET /wf/api/worldbooks`、`GET /wf/api/worldbooks/:id`、`GET /wf/api/worldbooks/:id/export`（`?format=txt` 与 JSON）；支持书架搜索、总览展示、条目书内搜索与分类筛选、关系展示、复制全文、导出 TXT/JSON（`activity.saveDownload`）与历史关联作品跳转；空态说明世界书已下线；无任何写入/编辑/公开书架入口。
- 删除 `WorldbookCanonScreen.java`；`NovelScreen.java` 移除创建小说挂载世界书选择器与 `worldbookId` 入参、详情页世界书名牌/补挂卡片/正文词条高亮/续写世界书参考/实时词条扫描、协作室世界书标签与列表；新增 `buildLegacyWorldbookNote()` 在详情顶部渲染默认收起的只读折叠备注（读取 `project.legacyWorldbookTitle` / `legacyWorldbookNote`）；`CollaborationScreen` 仅保留创作团队。
- `FeaturesScreen.java`：首页/功能页入口收拢为「流浪小说」「人生进度条」双模块；`HomeScreen` / `ProfileScreen` 文案同步；`MainActivity` 移除正典通知路由。

### 版本与文档
- `android-app/version.properties`：`VERSION_CODE=29`，`VERSION_NAME=1.1.27`。
- `android-app/release-notes.json`、`android-app/README.md`、`README.md`：更新版本号、发布日期（2026-12-15）、更新说明与最新版/历史版本下载链接。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：本次仅修改 Android 客户端，无 Web/后端与 SQLite 变更；消费已上线接口：
  - `GET /wf/api/life/tree`（`isOngoing`、`recent`、`today`、`earnedPoints`）、`GET /wf/api/life/day/:date`（`planDate`、`carriedDays`、`canReschedule`、`yesterdayDaily`）、`GET /wf/api/life/review`（`ranges/streaks/weekly/monthly/heatmapDays/milestones`）、`POST /wf/api/life/nodes`（`isOngoing`）、`POST /wf/api/life/nodes/:id/wrap`（`isOngoing`）、`POST /wf/api/life/day/:date/items/:itemId/reschedule`、`POST /wf/api/life/day/:date/items/reschedule-batch`。
  - `GET /wf/api/auth/captcha`、`POST /wf/api/auth/email/send-code`、`POST /wf/api/auth/register`、`POST /wf/api/auth/login`、`POST /wf/api/auth/password/reset`、`POST /wf/api/auth/email/bind`、`GET /wf/api/auth/me`（`emailBound`、`emailMasked`）。
  - `GET /wf/api/worldbooks`、`GET /wf/api/worldbooks/:id`、`GET /wf/api/worldbooks/:id/export`、`GET /wf/api/community/profile`（`archivedWorldbookCount`）、`GET /wf/api/projects/:id`（`legacyWorldbookTitle` / `legacyWorldbookNote`）。
  - 已移除对 `POST /worldbooks`、`POST /projects`（`worldbookId`）、`POST /projects/:id/worldbook`、`/worldbooks/:id/proposals*` 等已退役 `410` 写接口的调用。
- **前端静态资源缓存号 (`?v=`)**：不涉及（未改动 Web 端 CSS/JS/HTML）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及（Web/后端知识库已在此前功能上线时同步；本次无后端改动）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run check`：通过（56 JS 文件 + 2 内联 HTML 脚本）。
  - `npm test`：全部 12 组后端/迁移/冒烟/世界书/邮箱认证测试通过（含真实本地 TCP SMTP 测试）。
  - `npm run apk:build`（`clean assembleRelease lintRelease` + R8 混淆与正式签名）：`BUILD SUCCESSFUL`，0 编译错误、0 Lint 错误；产物 `android-app/release/WanderingFiction-v1.1.27.apk`（`versionCode=29`、`versionName=1.1.27`，138,840 字节，SHA-256 `be3df16ef44b6dbf422a5cb3c37d26dc7e77d0e1218f6829f52b794ac726be58`）。
  - `apksigner verify --print-certs`：签名证书 `CN=WanderingFiction, O=WanderingFiction`（SHA-256 `b822135378f37eeacb58d5208ca975765a659568eefe8eaa81c833af2071513d`），与历史版本同一签名可覆盖安装。
  - 线上发布核对：`https://wanderingfiction.xyz/downloads/android-release.json` 返回 `versionCode=29` / `versionName="1.1.27"` / 上述 SHA-256；`WanderingFiction-v1.1.27.apk.sha256` 与该哈希一致；`WanderingFiction-latest.apk` HTTP 200 且下载内容 SHA-256 与本地 APK 完全一致（`be3df16…`）。
  - **未验收项（如实记录）**：本机无 Android 真机/模拟器与可用线上真实账号会话，未在设备上执行登录态交互点测（邮箱注册/发码/登录、人生进度条四标签与改期/复盘、归档导出与 TXT/JSON 下载）；本次仅通过正式 release 编译、Lint、R8、签名校验与产物哈希验证，后端契约由既有后端测试与线上已部署接口保证。
- **Git 状态**：代码改动已提交为 `8837ec6`（主体代码）与 `ddd927c`（索引行）并已 `git push origin main`；本交接文档及 `INDEX.md` 随后提交推送。
- **线上部署状态**：`deployed-aliyun`（2026-12-15 通过 `npm run apk:deploy` 发布至 `tianyang@39.97.40.93:/var/www/wanderingfiction/downloads/`，已完成远端 sha256sum 校验与公网核验）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **人生进度条不变量**：`POST /life/nodes` 新建事情默认只留目标池，只有 `fromPicker` 传 `planDate` 才排入清单；长期目标积分恒 `0`、不可完成/领取，其下新建子项默认 10 分；阶段目标下禁止创建/包裹长期目标；`review` 聚合缓存必须在所有写操作后失效（`WriteCallback` 构造已置 `reviewLoaded=false`）。
- **改期与撤销**：`rescheduleItem` 成功后 5 秒内展示撤销条，`pendingUndo` 由 `uiHandler` 5 秒后清理；撤销调用 `reschedule-batch {restore}`，恢复历史日期依赖后端专门放行，前端不要拦截 `targetDate < today` 的撤销请求（常规改期仍限制今天及以后）。
- **邮箱认证一次性验证码**：`/auth/captcha` 图形码和 `/auth/email/send-code` 邮件码均由服务端一次性消费；安卓端每次发码成功/失败都必须调用 `CaptchaBox.load()` 刷新，`EmailAuthDialogs` 内不得缓存旧 `captchaId`。`WanderingFictionAndroid` UA 在不带邮箱注册时会被后端专属提示引导到网页端注册。
- **不引入世界书写入口/写接口**：`WorldbookScreen` 仅调用只读归档与导出接口，必须保持本人隔离与 `no-store`；`NovelDetailScreen.buildLegacyWorldbookNote` 仅读 `legacyWorldbookNote`，不可恢复挂载世界书或正文词条高亮/续写词条请求。
- **旧接口兼容清理遗留**：`NovelScreen.CollaborationScreen` 中仍保留历史 `renderBrief/renderOutline/renderDiscussions/renderReviews/renderTasks` 死代码与若干旧标签常量（未在任何入口渲染），后续清理时勿重新接回导航；`WorldbookScreen` 必须继续保留静态 `addInput/spinner/join` 供 `NovelScreen`、`CreatorCommunityScreen` 复用。
- **版本发布**：后续发版继续递增 `version.properties` 与 `release-notes.json`，并使用本机 `android-app/signing/` 既有密钥签名；本次 APK 下载链接已写入根 `README.md`。
