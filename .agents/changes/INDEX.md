# Agent Code Change Log Index

> 本索引记录仓库每次代码修改的结构化交接信息（按时间倒序排列，最新在最上方）。
> - **修改代码前**：先浏览本表最近记录，了解前序 Agent 的改动与未发布状态。
> - **修改代码后**：按 `.agents/skills/agent-change-log/SKILL.md` 生成新记录并更新本索引。

| 时间 (Asia/Shanghai) | 范围 | 发布状态 | 摘要 | 详情文档 |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-16 20:55 | `frontend` | `deployed-aliyun` | 修复独立模拟盘及简报导航溢出和对比度，提高主站页脚可点范围，压缩窄屏只读归档空白 | [2026-12-16-2055-responsive-archive-trade-navigation.md](./2026-12-16-2055-responsive-archive-trade-navigation.md) |
| 2026-12-16 20:44 | `fullstack` | `deployed-aliyun` | 快速换书、搜索和切日取消已过时读取，日常与目标等新增支持原样重试，日常响应不再附带无关目标树 | [2026-12-16-2044-navigation-cancel-life-create.md](./2026-12-16-2044-navigation-cancel-life-create.md) |
| 2026-12-16 20:36 | `fullstack` | `deployed-aliyun` | 按标签页和段落恢复评论与修订，支持对照修订新版本，保护失效回复目标，评论重试不再重复发布 | [2026-12-16-2036-paragraph-edit-recovery.md](./2026-12-16-2036-paragraph-edit-recovery.md) |
| 2026-12-16 20:26 | `fullstack` | `deployed-aliyun` | 广场、团队、通知与助手使用原生弹窗并修复横屏，资料和消息失败可重试，通知按页查看与筛选未读 | [2026-12-16-2026-dialog-focus-inbox-pages.md](./2026-12-16-2026-dialog-focus-inbox-pages.md) |
| 2026-12-16 20:12 | `fullstack` | `deployed-aliyun` | 长篇详情按十段切换与直达最新，大厅只保留摘要，沉浸和上文保持全文，删除前核对段落 | [2026-12-16-2012-long-story-navigation-and-delete-check.md](./2026-12-16-2012-long-story-navigation-and-delete-check.md) |
| 2026-12-16 20:02 | `fullstack` | `deployed-aliyun` | 清单按北京时间换日，保留在编日期和输入，合并跨标签页同步，刷新失败保留现有进度，校正排期计分帮助 | [2026-12-16-2002-life-midnight-and-tab-refresh.md](./2026-12-16-2002-life-midnight-and-tab-refresh.md) |
| 2026-12-16 19:53 | `fullstack` | `deployed-aliyun` | 跨标签页切换账号时拦截旧页写入，返回页面先核对账号并保护未提交输入，助手新对话按账号分开 | [2026-12-16-1953-cross-tab-account-guard.md](./2026-12-16-1953-cross-tab-account-guard.md) |
| 2026-12-16 19:44 | `fullstack` | `deployed-aliyun` | 横屏和矮屏首页保留两个入口与小图，限时读取和重连恢复登录，历史归档明确失败与重试状态 | [2026-12-16-1944-home-rotation-reconnect-and-archive.md](./2026-12-16-1944-home-rotation-reconnect-and-archive.md) |
| 2026-12-16 19:34 | `fullstack` | `deployed-aliyun` | 续写恢复选区和视口，实时更新工作台预览，交稿和移交核对草稿版本与执笔轮次 | [2026-12-16-1934-relay-conflicts-and-cursor.md](./2026-12-16-1934-relay-conflicts-and-cursor.md) |
| 2026-12-16 19:25 | `fullstack` | `deployed-aliyun` | 保护开篇断网稿与多设备编辑，按版本检查保存和发布，冲突可对照全文，空白方式切换不再清稿 | [2026-12-16-1925-opening-revision-and-recovery.md](./2026-12-16-1925-opening-revision-and-recovery.md) |
| 2026-12-16 19:17 | `fullstack` | `deployed-aliyun` | 清单挑选分清空结果与空目标，防止重复排期，收紧弹窗焦点，网页排期只返回当天清单，修正恢复已跳过事项的容量检查 | [2026-12-16-1917-life-picker-focus-and-scheduling.md](./2026-12-16-1917-life-picker-focus-and-scheduling.md) |
| 2026-12-16 19:09 | `fullstack` | `deployed-aliyun` | 修复手机作品直链定位，项目大厅一键续读最近作品，读至末尾后可直接从第一段新续写开始 | [2026-12-16-1909-novel-resume-and-mobile-deeplinks.md](./2026-12-16-1909-novel-resume-and-mobile-deeplinks.md) |
| 2026-12-16 15:18 | `fullstack` | `deployed-aliyun` | 统一主站纸色与夜间主题，首页加入今日进度，精简登录与写作，改进清单复盘并为管理台增加服务端检索与分页 | [2026-12-16-1518-site-paper-theme-and-personal-overview.md](./2026-12-16-1518-site-paper-theme-and-personal-overview.md) |
| 2026-12-16 14:16 | `fullstack` | `deployed-aliyun` | 网页项目大厅支持书名和创建者搜索、可接力与个人筛选，沉浸阅读新增段落目录和本机进度，收紧登录后首屏 | [2026-12-16-1416-novel-lobby-search-and-reading-position.md](./2026-12-16-1416-novel-lobby-search-and-reading-position.md) |
| 2026-12-16 12:34 | `android` | `deployed-aliyun` | 同步全员强制绑定邮箱门禁与接力广场重构至 Android v1.1.28（versionCode 30），修复 smoke-test 同秒排序偶发波动并构建发布正式签名 APK | [2026-12-16-1234-android-v1-1-28-mandatory-email-bind-and-relay-plaza.md](./2026-12-16-1234-android-v1-1-28-mandatory-email-bind-and-relay-plaza.md) |
| 2026-12-16 01:02 | `fullstack` | `deployed-aliyun` | 将创作者社区重构为接力广场：顶栏合并写作勋章入口，上线等你接力空笔待续与全站新鲜接力流、极简笔名签名与勋章墙收拢、极简作者卡与同舟合写记录，保持安卓 v1.1.26 接口兼容 | [2026-12-16-0102-relay-plaza-refactor.md](./2026-12-16-0102-relay-plaza-refactor.md) |
| 2026-12-16 00:28 | `fullstack` | `deployed-aliyun` | 升级为全员强制绑定邮箱门禁：所有存量账号（含管理员）未绑定主流邮箱前拦截全部业务 API（403 EMAIL_BIND_REQUIRED）与页面，提供不可跳过绑定卡片与跨页回跳 | [2026-12-16-0028-mandatory-email-binding-gate.md](./2026-12-16-0028-mandatory-email-binding-gate.md) |
| 2026-12-15 23:04 | `android` | `deployed-aliyun` | 同步网站最新能力至 Android v1.1.27（versionCode 29）：四标签人生进度条与复盘驾驶舱、长期目标/按次计分/改期撤销、邮箱唯一认证与账号找回、世界书下线与本人只读归档 | [2026-12-15-2304-android-v1-1-27-life-cockpit-email-auth-worldbook-archive.md](./2026-12-15-2304-android-v1-1-27-life-cockpit-email-auth-worldbook-archive.md) |
| 2026-12-14 23:51 | `fullstack` | `deployed-aliyun` | 上线主流邮箱唯一认证与账号找回体系：26域白名单与别名归一化去重、自托管暗夜活字SVG图形码、零依赖原生SMTP发信、单IP每日注册上限、用户名/邮箱双登录、找回用户名重置密码及老账号绑定引导 | [2026-12-14-2351-email-unique-auth-and-recovery.md](./2026-12-14-2351-email-unique-auth-and-recovery.md) |
| 2026-12-14 23:14 | `fullstack` | `deployed-aliyun` | 阶段一下线流浪世界书：全站收拢为流浪小说与人生进度条双入口，小说内仅对历史关联作品保留只读折叠备注，独立页瘦身为本人只读归档与TXT/JSON导出，后端写接口统一退役410 | [2026-12-14-2314-retire-worldbook-to-readonly-archive.md](./2026-12-14-2314-retire-worldbook-to-readonly-archive.md) |
| 2026-12-14 22:35 | `fullstack` | `deployed-aliyun` | 人生进度条升级四标签架构，新增「复盘」驾驶舱（热力图、周月三轨趋势、目标精力分布与里程碑）及目标页进度可视化 | [2026-12-14-2235-life-review-cockpit-and-goal-progress.md](./2026-12-14-2235-life-review-cockpit-and-goal-progress.md) |
| 2026-12-14 20:46 | `fullstack` | `deployed-aliyun` | 重构人生进度条为三标签清爽工作台：规划与执行分离、左右分栏目标页、极简今日清单（砍专注与冗余控件，留三环） | [2026-12-14-2046-life-workspace-streamline-redesign.md](./2026-12-14-2046-life-workspace-streamline-redesign.md) |
| 2026-12-14 17:33 | `fullstack` | `deployed-aliyun` | 主线与支线新增长期目标（无完成终点、持续累计积分、快捷安排与已完成子项自动折叠）并幂等迁移 is_ongoing 列 | [2026-12-14-1733-life-ongoing-goals.md](./2026-12-14-1733-life-ongoing-goals.md) |
| 2026-12-14 17:04 | `fullstack` | `deployed-aliyun` | 人生进度条清单新增单条与批量改期、顺延天数与整理条、昨日未完成单次日常折叠拉取及 5 秒撤销 | [2026-12-14-1704-life-day-reschedule-and-carry-triage.md](./2026-12-14-1704-life-day-reschedule-and-carry-triage.md) |
| 2026-12-14 00:32 | `fullstack` | `deployed-aliyun` | 重做网页人生进度条清单、专注、周复盘、任务树和商店筛选，修复顺延与撤分，兑换支持防重 | [2026-12-14-0032-life-focus-week-review.md](./2026-12-14-0032-life-focus-week-review.md) |
| 2026-12-14 00:16 | `frontend` | `deployed-aliyun` | 公开世界书支持书内搜索与分类筛选、清空搜索恢复列表、原页重试及切换书架刷新计数 | [2026-12-14-0016-worldbook-reader-filters.md](./2026-12-14-0016-worldbook-reader-filters.md) |
| 2026-12-10 16:45 | `fullstack` | `local-only` | 修复人生进度条顺延完成、日期乱序读取、商店余额同步与新建事情上级选择 | [2026-12-10-1645-life-progress-flow-consistency.md](./2026-12-10-1645-life-progress-flow-consistency.md) |
| 2026-12-10 01:42 | `fullstack` | `deployed-aliyun` | 统一人生进度条与全站暗夜活字 UI、删除冗余说明并增强易用性（日常快加/行内设分/折叠展开/钱包直达），全面优化手机网页端适配，并发布暗夜活字风格 + 原生人生进度条 Android v1.1.26 | [2026-12-10-0142-life-ui-mobile-and-android-nocturne-v1-1-26.md](./2026-12-10-0142-life-ui-mobile-and-android-nocturne-v1-1-26.md) |
| 2026-12-10 01:05 | `fullstack` | `deployed-aliyun` | 主线/支线和每个目标不再显示完成百分比进度条，改为显示这棵子树里已完成的目标和事情拿到的积分总和 | [2026-12-10-0105-life-earned-points-instead-of-percent.md](./2026-12-10-0105-life-earned-points-instead-of-percent.md) |
| 2026-12-10 00:20 | `fullstack` | `deployed-aliyun` | 主线/支线改成可任意位置插入的任务树（上方/下方/里面加目标或事情、由下到上套一层目标、上移下移），新建事情自动进当天清单，没做完顺延到第二天 | [2026-12-10-0020-life-task-tree-insert-and-carry.md](./2026-12-10-0020-life-task-tree-insert-and-carry.md) |
| 2026-12-10 00:02 | `frontend` | `deployed-aliyun` | 移除全站顶部导航与页脚中的 A 股模拟盘可见入口，保留 /trade/ 直达访问并新增防回归冒烟断言 | [2026-12-10-0002-hide-trade-visible-entries.md](./2026-12-10-0002-hide-trade-visible-entries.md) |
| 2026-12-09 23:41 | `fullstack` | `deployed-aliyun` | 日常只在每天的清单里体现：去掉日常标签页，日常按天新建/编辑/删除，只在加入当天出现，勾「每天重复」才每天自动进清单；后端新增按天建日常接口并拒绝通用入口 | [2026-12-09-2341-life-daily-only-in-day-list.md](./2026-12-09-2341-life-daily-only-in-day-list.md) |
| 2026-12-09 23:10 | `fullstack` | `deployed-aliyun` | 日常轨道去掉长期目标层：前端平铺列出全部日常具体事情并隐藏类型与上级，后端拒绝在日常建目标、挂在上级下或改成目标，同步文案、助手知识与测试 | [2026-12-09-2310-life-daily-flat-tasks-no-goals.md](./2026-12-09-2310-life-daily-flat-tasks-no-goals.md) |
| 2026-12-09 14:47 | `frontend` | `deployed-aliyun` | 人生进度条界面质感升级：总览仪表、图标标签栏、目标树连线、清单/商店卡片与移动端收敛，功能与接口不变 | [2026-12-09-1447-life-progress-bar-ui-premium.md](./2026-12-09-1447-life-progress-bar-ui-premium.md) |
| 2026-12-09 00:53 | `fullstack` | `deployed-aliyun` | 把 PACA 大改并更名为「人生进度条」：新增 life_* 数据表与 /wf/api/life 接口、life.html/css/js 五个分区、主线/支线/日常三轨积分与生命商店，并同步全站导航、登录回跳与助手知识 | [2026-12-09-0053-life-progress-bar.md](./2026-12-09-0053-life-progress-bar.md) |
| 2026-12-08 22:04 | `frontend` | `deployed-aliyun` | 验收发现并修复 trade 子站移动端导航触控目标被基础规则覆盖的缺陷（34px→44px），并补齐登录态验收记录 | [2026-12-08-2204-ui-acceptance-fix-trade-mobile-touch-target.md](./2026-12-08-2204-ui-acceptance-fix-trade-mobile-touch-target.md) |
| 2026-12-08 17:51 | `frontend` | `committed-local` | 全站 UI 系统化精修：统一设计令牌至 site-tokens.css、断点收敛为四档、页头导航一致化并让 trade 接入主站导航，修复空态留白与横幅空洞 | [2026-12-08-1751-ui-system-tokens-breakpoints-nav-unify.md](./2026-12-08-1751-ui-system-tokens-breakpoints-nav-unify.md) |
| 2026-12-08 15:51 | `frontend` | `deployed-aliyun` | 修复提示条被 AI 助手悬浮按钮遮挡、原始英文报错直出与 Windows 衬线回退，并补齐元信息、跳转链接、main 地标与手机端触控目标 | [2026-12-08-1551-ui-toast-error-font-a11y-polish.md](./2026-12-08-1551-ui-toast-error-font-a11y-polish.md) |
| 2026-12-06 15:07 | `backend` | `deployed-aliyun` | 全量后端四阶段安全、并发事务、数据库/查询性能、AI 助手与交易引擎加固，并新增 17 项服务端加固回归测试 | [2026-12-06-1507-server-security-concurrency-perf-hardening.md](./2026-12-06-1507-server-security-concurrency-perf-hardening.md) |
| 2026-12-06 13:01 | `android` | `deployed-aliyun` | 同步全量 Web/后端新特性至 Android v1.1.25（世界书×小说强关联与正典保护、16档写作字数/连更勋章称号、不含空白有效字数及段落交互优化） | [2026-12-06-1301-android-v1-1-25-worldbook-awards-sync.md](./2026-12-06-1301-android-v1-1-25-worldbook-awards-sync.md) |
| 2026-12-06 12:39 | `fullstack` | `deployed-aliyun` | 上线写作字数奖励与称号系统：500至50万有效字（9档）+ 3至365天连更（7档）、历史追溯静默补发、一次性防刷解锁、称号佩戴与社区/段落展示 | [2026-12-06-1239-writing-word-count-awards-system.md](./2026-12-06-1239-writing-word-count-awards-system.md) |
| 2026-12-06 10:28 | `fullstack` | `deployed-aliyun` | 全站写作字数统计与 12000 字上限统一改为不含空白字符的有效字数，前后端与 SQLite 口径完全一致 | [2026-12-06-1028-effective-non-whitespace-word-count.md](./2026-12-06-1028-effective-non-whitespace-word-count.md) |
| 2026-12-06 10:17 | `frontend` | `deployed-aliyun` | 评论数为 0 时隐藏空评论区且不显示 0 条评论，并将写评论按钮并入每段操作按钮排 | [2026-12-06-1017-inline-write-comment-hide-zero-count.md](./2026-12-06-1017-inline-write-comment-hide-zero-count.md) |
| 2026-12-06 10:06 | `frontend` | `deployed-aliyun` | 移除文本域与续写全屏弹窗的底部渐隐遮罩，解决续写超框自动下拉时底行文字虚化，并增加续写框底部滚动留白 | [2026-12-06-1006-no-fade-overflowing-relay-textarea.md](./2026-12-06-1006-no-fade-overflowing-relay-textarea.md) |
| 2026-12-06 02:13 | `fullstack` | `deployed-aliyun` | 彻底删除历史作品回响数据、归档展示与写入接口，清理相关样式与查询，保留空读接口兼容旧版安卓 | [2026-12-06-0213-remove-project-feedback-completely.md](./2026-12-06-0213-remove-project-feedback-completely.md) |
| 2026-12-06 01:56 | `fullstack` | `deployed-aliyun` | 落地阶段一世界书×流浪小说强关联：1对多宇宙挂载、正典防篡改锁与修订留痕、续写者词条提案审批、全站登录门禁、小说顶部铭牌与正文词条点查、续写实时设定参考栏 | [2026-12-06-0156-worldbook-novel-strong-link-canon-lock.md](./2026-12-06-0156-worldbook-novel-strong-link-canon-lock.md) |
| 2026-12-06 00:36 | `frontend` | `deployed-aliyun` | 首页主视觉文字块垂直居中，并将下方三栏功能卡片整合为主横幅内三个入口按钮（流浪小说 / 流浪世界书 / PACA） | [2026-12-06-0036-home-hero-lift-three-buttons.md](./2026-12-06-0036-home-hero-lift-three-buttons.md) |
| 2026-12-05 23:24 | `fullstack` | `deployed-aliyun` | 公开 PACA 全站导航与首页三栏布局、实现接力 24 小时无编辑防死锁自动释放、归档作品回响并精简三栏社区，同步发布 Android v1.1.24 | [2026-12-05-2324-paca-public-lock-timeout-community-slim-android.md](./2026-12-05-2324-paca-public-lock-timeout-community-slim-android.md) |
| 2026-12-05 22:37 | `frontend` | `deployed-aliyun` | 全站视觉颠覆性重构为暗夜活字（Nocturne Atelier · 墨玉与朱砂）体系，交互与操作体感保持不变 | [2026-12-05-2237-nocturne-atelier-ui-redesign.md](./2026-12-05-2237-nocturne-atelier-ui-redesign.md) |
| 2026-12-05 22:05 | `tooling` | `committed-local` | 更新 AGENTS.md 与变更记录技能说明，改为每次代码修改须先提交并推送至 Git 远程 | [2026-12-05-2205-require-git-push-on-changes.md](./2026-12-05-2205-require-git-push-on-changes.md) |
| 2026-12-05 21:56 | `frontend` | `deployed-aliyun` | 书架切换按钮在标题横幅下方水平居中 | [2026-12-05-2156-center-worldbook-switch.md](./2026-12-05-2156-center-worldbook-switch.md) |
| 2026-12-05 21:53 | `frontend` | `deployed-aliyun` | 个人与公开书架的切换按钮独立放在标题横幅下方 | [2026-12-05-2153-worldbook-upper-navigation.md](./2026-12-05-2153-worldbook-upper-navigation.md) |
| 2026-12-05 19:29 | `frontend` | `deployed-aliyun` | 首页顶部导航加入最新版安卓 APK 下载入口 | [2026-12-05-1929-homepage-android-download.md](./2026-12-05-1929-homepage-android-download.md) |
| 2026-12-05 19:21 | `frontend` | `deployed-aliyun` | 世界书按访问身份打开书架，优化手机选书、总览编辑和分类阅读 | [2026-12-05-1921-worldbook-shelf-and-editor.md](./2026-12-05-1921-worldbook-shelf-and-editor.md) |
| 2026-12-05 00:28 | `frontend` | `deployed-aliyun` | 大厅默认显示七个项目 | [2026-12-05-0028-seven-lobby-projects.md](./2026-12-05-0028-seven-lobby-projects.md) |
| 2026-12-05 00:23 | `frontend` | `deployed-aliyun` | 项目大厅改用展开全部项目，其他滚动框保留渐隐 | [2026-12-05-0023-expandable-lobby-only.md](./2026-12-05-0023-expandable-lobby-only.md) |
| 2026-12-05 00:19 | `frontend` | `deployed-aliyun` | 恢复大厅滚动列表，并在可继续下滑的滚动框底部渐隐半行 | [2026-12-05-0019-scroll-bottom-hint.md](./2026-12-05-0019-scroll-bottom-hint.md) |
| 2026-12-04 23:56 | `fullstack` | `deployed-aliyun` | 上线纯正文阅读、双视图协作室及可按段浏览上文的接力编辑器 | [2026-12-04-2356-streamline-reading-room-and-relay.md](./2026-12-04-2356-streamline-reading-room-and-relay.md) |
| 2026-12-04 23:52 | `backend` | `local-only` | 退役协作方向、大纲、讨论、任务、评审写入口与交接，保留段落评论与修订 | [2026-12-04-2352-retire-collaboration-api.md](./2026-12-04-2352-retire-collaboration-api.md) |
| 2026-12-04 23:50 | `frontend` | `local-only` | 网页协作室仅保留世界书和团队，移除废弃功能的跨页入口 | [2026-12-04-2350-collaboration-room-two-tabs.md](./2026-12-04-2350-collaboration-room-two-tabs.md) |
| 2026-12-04 23:49 | `frontend` | `local-only` | 沉浸阅读仅呈现正文和可选作者，评论交互留在详情与弹窗 | [2026-12-04-2349-pure-reader.md](./2026-12-04-2349-pure-reader.md) |
| 2026-12-04 22:51 | `fullstack` | `deployed-aliyun` | 段落评论与回复按发表时间从早到晚预览和展开 | [2026-12-04-2251-oldest-comments-first.md](./2026-12-04-2251-oldest-comments-first.md) |
| 2026-12-04 22:36 | `frontend` | `deployed-aliyun` | 评论与回复在段下直接显示北京时间 | [2026-12-04-2236-comment-publish-time.md](./2026-12-04-2236-comment-publish-time.md) |
| 2026-12-04 22:24 | `fullstack` | `deployed-aliyun` | 段下首屏直接展示两条评论及各两条回复，更多评论和更多回复独立控制 | [2026-12-04-2224-immediate-two-by-two-comments.md](./2026-12-04-2224-immediate-two-by-two-comments.md) |
| 2026-12-04 22:09 | `fullstack` | `deployed-aliyun` | 段下预览仅取一级评论，每条评论的回复独立展开和收起 | [2026-12-04-2209-per-comment-reply-folds.md](./2026-12-04-2209-per-comment-reply-folds.md) |
| 2026-12-04 21:59 | `fullstack` | `deployed-aliyun` | 上线段落评论折叠预览和发布者删除，并使用真实登录账号验收 | [2026-12-04-2159-inline-comments-and-author-withdrawal.md](./2026-12-04-2159-inline-comments-and-author-withdrawal.md) |
| 2026-12-04 21:14 | `fullstack` | `deployed-aliyun` | 段落评论支持任意层回复，修订与讨论脱钩并完整保留版本历史 | [2026-12-04-2114-paragraph-comments-and-independent-revisions.md](./2026-12-04-2114-paragraph-comments-and-independent-revisions.md) |
| 2026-12-04 20:38 | `fullstack` | `deployed-aliyun` | 完成第三阶段模块化与性能优化：项目列表向后兼容分页与按需查询、抽离 wf/worldbook 独立 CSS/JS 静态资源、将 7000 行 wf-app.js 拆分为 6 个领域路由模块 | [2026-12-04-2038-phase3-projects-pagination-asset-split-and-backend-routes.md](./2026-12-04-2038-phase3-projects-pagination-asset-split-and-backend-routes.md) |
| 2026-12-04 20:30 | `fullstack` | `deployed-aliyun` | 完成第二阶段一致性优化：抽离全站与模拟盘共享 API 配置、升级缓存号、补齐弹窗无障碍支持、同步 README 并新增模拟盘自动化冒烟测试 | [2026-12-04-2030-phase2-unified-api-config-a11y-and-trade-tests.md](./2026-12-04-2030-phase2-unified-api-config-a11y-and-trade-tests.md) |
| 2026-12-04 20:20 | `fullstack` | `deployed-aliyun` | 完成第一阶段安全与工程加固（Cookie SameSite/Origin 校验、Express 异步与并发注册保护、Nginx/语法检查升级）并清除全部历史遗留文件 | [2026-12-04-2020-phase1-security-hardening-and-legacy-cleanup.md](./2026-12-04-2020-phase1-security-hardening-and-legacy-cleanup.md) |
| 2026-12-04 20:11 | `tooling` | `committed-local` | 新增 agent-change-log 技能与 AGENTS.md 强制交接文档规则 | [2026-12-04-2011-add-agent-change-log-skill.md](./2026-12-04-2011-add-agent-change-log-skill.md) |
