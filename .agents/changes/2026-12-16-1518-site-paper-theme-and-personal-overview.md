---
timestamp: "2026-12-16 15:18:31 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "1c48db5"
summary: "统一主站纸色与夜间主题，首页加入今日进度，精简登录与写作，改进清单复盘并为管理台增加服务端检索与分页"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "index.html"
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-email-auth.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-writing-awards.js"
  - "scripts/test-writing-guide.js"
  - "site-assistant.css"
  - "site-assistant.js"
  - "site-config.js"
  - "site-notices.js"
  - "site-tokens.css"
  - "site-ui.css"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.css"
  - "worldbook.html"
  - "worldbook.js"
  - "scripts/test-site-ui.js"
---

# 统一主站纸色与夜间主题，首页加入今日进度，精简登录与写作，改进清单复盘并为管理台增加服务端检索与分页

## 1. 变更背景与目标 (Why)

用户要求进行全栈 UI 优化。首页原先看不出当天进度，登录时注册和找回密码控件挤在一起，手机上助手遮挡内容。小说、清单和归档各自请求会话和通知。复盘色阶被全局按钮样式覆盖，查看一天会重绘整年。管理员列表原来只显示默认第一页 200 条，站内信预选了首位用户。本轮用共享界面、只读统计和管理台按需查询解决这些问题。

## 2. 核心改动定位 (Where & What)

- `index.html` 的 `.writing-banner`、`.frontispiece` 和 `#homeWriting`、`#homeTasks` 使用原有《雅典学院》桌面和手机图片。顶栏与首页只保留小说和人生进度条两项业务入口。
- `site-tokens.css` 用 `:root[data-appearance]` 和 `:root[data-appearance="paper"]` 限定两套配色。`site-ui.css`、`site-writing.css` 提供表单、通知、导航、横幅及连接状态样式。四页都使用 `.home-tools`。`site-config.js` 的 `setAppearance` 在首绘前恢复配色，`announceSession` 和 `sessionUnavailable` 协调首次读取与原页重试。`site-assistant.js/.css` 将 `#assistantToggle` 移到顶栏，处理键盘输入法、打开聚焦和 Esc 返回。
- `site-notices.js` 的 `check`、`renderOverview` 在首页读取当天进度，切回标签页、从前进后退缓存恢复以及北京零点时刷新。已收起的消息框不会因普通切回而重开，离开页时清除个人数字。其他页复用 `wf-session` 事件的登录、邮箱门禁与未读数，减少首次请求。
- `wf.html`、`wf.css`、`wf.js` 的 `showAuthPanel`、`showResetPanel`、`loadAuthConfig`、`loadCaptcha` 和 `submitAuth` 区分登录、注册、找回及强制绑定，按需取注册配置和验证码，切换或提交时重新遮蔽密码。`renderProjectDetail` 与 `bindProjectActions` 让管理操作默认收起，删除前核对标题。阅读、开篇及续写中的 `[data-appearance-toggle]` 原地换色，保留文稿、选择区和阅读位置。
- 管理台 `#adminPanel` 的 `refreshAdminData`、`searchAdmin`、`adminRow` 将用户与作品分开按需加载，中文输入结束再检索，切换和关闭面板使旧响应失效。展开记录仅显示可用操作。`#adminMessageDialog` 的收件人来自点击的用户行，发送中的重复提交会被拦下。管理台仍须显式展开。
- `life.html`、`life.css`、`life.js` 的 `#dayProgressLink`、`#daySummary`、`.day-progress-back` 提供手机比例与三环明细间的双向定位。`renderReviewHeatmap` 使用五档色阶，日期点击区至少 24px，手机 28px。`moveHeatmapCursor` 保留一个 Tab 入口，方向键及 Home/End 移动，回车查阅。`updateHeatmapPreview` 只替换选中日期的摘要，旧请求不能覆盖新选择。
- `worldbook.html`、`worldbook.css`、`worldbook.js` 将个人只读归档接入共用顶栏、配色、消息状态和重试。未恢复世界书编辑，也未新增公开入口。
- `aliyun-backend/routes/auth-assistant.js` 调用 `wf-app.js` 的 `getHomeOverview`。`routes/life.js` 的 `getTodayCounts` 与 `buildDay` 共享重复项和顺延项 SQL 条件。`routes/writing-admin.js` 在 SQL 分页前应用查询，并以 ID 稳定同时间记录的顺序。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `GET /wf/api/auth/me?overview=1` 只对已通过登录及邮箱门禁的用户额外返回 `overview: {date,todayWords,day:{done,total}}`。按北京时间和已发表有效字数统计，仅取作者相邻日期记录兼容历史时间戳。清单排除跳过项，包含未生成的每日项、顺延去重和零分完成项。首页不生成清单、不返回事项名、正文或草稿。省略参数时旧返回不变，沿用 `Cache-Control: no-store`。
- `GET /wf/api/admin/users` 和 `GET /wf/api/admin/projects` 增加可选 `q`，截到 80 字符，按字面子串匹配用户名或书名、创建者、当前执笔人。原有 `requireAdmin`、`limit`、`offset` 及返回结构保持不变。网页每页显示 12 行，查询 13 行判断下一页。写接口和权限均未变。
- 无 SQLite 迁移。新增本机 `localStorage.wf_appearance_v1`，取值 `night` 或 `paper`，默认夜间。同源多标签用 `storage` 同步，存储不可用时本页仍能切换。沿用已有阅读定位和草稿存储规则。
- 四页共同升级 `site-config.js?v=2`、`site-notices.js?v=entry4`、`site-assistant.js?v=header1`、`site-assistant.css?v=20261216-header1`、`site-tokens.css?v=20261216-paper1`、`site-ui.css?v=20261216-header1`、`site-writing.css?v=20261216-paper1`。页面资源为 `wf.css?v=26`、`wf.js?v=27`、`life.css?v=15`、`life.js?v=17`、`worldbook.css?v=13`、`worldbook.js?v=13`。
- `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 与 `ai-provider.js` 的 `pickMockSiteAssistant` 同步网页入口、配色、进度和管理操作，保留原生客户端差异。主站扫描仍为 3 页。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check` 和 `npm test` 全部通过。`scripts/test-email-auth.js`、`test-life-progress.js`、`test-writing-awards.js` 覆盖门禁、跨账号、日期边界、无副作用清单和旧协议。`test-relay-plaza.js` 用超过 200 条样本验证两种管理检索、权限、翻页与字面匹配。`test-writing-guide.js` 检查助手提示。
- `node scripts/test-site-ui.js` 使用隔离 SQLite 和独立 Chrome 临时配置，覆盖 320、360、1280 像素的表单登录、请求数、主题、助手、前进后退、草稿选区、管理操作、测试收件人与消息去重。`test-continuation-ui.js`、`test-collaboration-room.js`、`test-relay-reference.js`、`test-life-ui.js` 也通过了手机和桌面测试，包括热力图迟到请求、焦点和配色。
- 仓库外临时 Chrome 验证覆盖 320 至 1536 像素共 18 档宽度，31 个页面及交互状态在 320 和 1280 像素、两套配色共 124 次 axe 自动检查无违规。另测邮箱门禁、无存储、连接失败重试、两标签页配色联动、模拟可见性和跨日刷新。用 40 天活跃样本确认五档色阶可区分。自动检查并非真机或完整无障碍认证。
- Git 基准 `1c48db5`。代码提交 `a1149d9eb8766cec62d869283081f9e35e9239cb` 已先推送 GitHub main，使用 `git ls-remote` 验证远端提交，再基于该提交打包发布。
- `deployed-aliyun`。2026-12-16 15:20:47 北京时间，阿里云 `39.97.40.93:/var/www/wanderingfiction` 已更新 23 个运行文件。更新前核对旧版 SHA-256，将源码与 SQLite 热备保存在服务器 `/home/tianyang/backups/wf-paper.g7KHcO80/`，数据库 `quick_check` 正常。先更新 6 个后端文件并重载 `wanderingfiction-api`，确认健康后原子替换资源再替换四页 HTML。无迁移、无 APK 或服务器配置改动。
- 发布后服务器 23 个文件的 SHA-256 和公网 17 个前端文件（含版本参数）及根路径 `/` 分别与提交匹配。`/health`、`/wf/api/health` 正常，邮箱注册和绑定仍开启。`/wf/api/auth/me?overview=1` 游客仅返回 `loggedIn: false`。助手 `/wf/api/assistant/status` 扫描 3 页，线上版本 `54bffcfe5dd91a7c`，与本地提取的知识正文 SHA-256 一致，版本值本身包含文件修改时间。
- 真实登录验收使用 Chrome 已有会话。首页清单进度与当天三环一致。纸色跨页保留，点今天热力格后摘要展开，收起时焦点返回该日期。在确认无重名和空白草稿后，仅创建 `临时验收纸色窗边1216U7V3`（9 个有效字），开篇换色保留输入，阅读换色保持段落和进度。第一段新建一条专属测试评论，删除后重新打开确认空列表。首页显示新增 9 字。核对仅本次一段、单一作者、无追更后清除测试作品，刷新按完整书名检索为空，首页进度、累计字数、勋章和原夜间配色均恢复，验收页未记录控制台错误。未更改既有作品或清单。线上未发送管理消息，未触发真实密码重置、注册或换绑，相关写流程仅在本地隔离环境测试。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 首页数字始终来自当前账号的只读聚合。不要通过 `GET /life/day/:date` 构建首页数据，该路由会写入重复项。保留未绑定邮箱门禁以及业务页先订阅通知、再广播会话的脚本顺序。
- 只更新主站网页与对应 API。保留归档只读、管理员导出权限、隐藏交易入口和独立 Android 包。沿用 660、720、940、1160 四档媒体断点。切换配色不能重建编辑器或清空草稿。
- 线上验收只用真实已登录会话和本轮独立测试作品及评论。不要触碰既有作品、草稿或真实用户的管理操作，不要复制登录凭据。发布前先将本轮代码推送 GitHub，部署时按 23 个运行文件白名单核对并备份。
