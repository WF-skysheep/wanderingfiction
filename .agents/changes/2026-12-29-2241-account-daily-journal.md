---
timestamp: "2026-12-29 22:41:02 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "db95c61"
summary: "私人日记按日历补写、修改和恢复，随账号保存并支持手动导入本机旧稿"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/012_private_journal.sql"
  - "aliyun-backend/routes/journal.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "home.html"
  - "journal.css"
  - "journal.html"
  - "journal.js"
  - "package.json"
  - "scripts/comma-preview.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-journal-ui.js"
  - "scripts/test-journal.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "studio.html"
  - "studio.js"
  - "study.html"
  - "wf.html"
  - "wf.js"
---

# 私人日记按日历补写、修改和恢复，随账号保存并支持手动导入本机旧稿

## 1. 变更背景与目标 (Why)

- 用户希望日记每天都能保存和修改，换设备后仍随登录账号可用。原来私人日记与小说私稿共用 studio 的本机存储，只会打开最近编辑的一篇。新页面默认打开北京时间的今天，按账号和日期定位，同一天可以反复编辑。

## 2. 核心改动定位 (Where & What)

- `home.html` 生活区、`study.html` 档案和 `studio.html` 稿件面板接入 `journal.html`。访客从主页经 `wf.js/getAuthDestination` 的固定目标登录。旧的已登录 journal 书签由 `studio.js/start` 引导到日记，按 id 打开的旧稿仍在本机。
- `journal.html`、`journal.css`、`journal.js` 的 #calendar、#jump、renderDay、navigate 和 save 负责按日读写、翻月、标记已写日期、前后篇和跨午夜提醒。编辑器支持自动保存、手动保存、版本预览与恢复、确认删除、TXT 导出。localRead 和 importLocal 仅按当前账号读取 IndexedDB 的旧日记，确认后导入或追加，原稿不变。
- `aliyun-backend/db.js` 加载 `migrations/012_private_journal.sql`。`wf-app.js` 注册 `routes/journal.js`，使用 requireAuth 和写入限频，事务内按 cookie 身份和日期比较版本。旧版合并连续自动保存，保留最近十个历史版本。
- `scripts/comma-preview.js`、README 和站内引导同步。新增 `scripts/test-journal.js` 与 `scripts/test-journal-ui.js` 接入 package.json，更新书房、主页、知识页数与缓存测试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- GET /wf/api/journal 可选 date=YYYY-MM-DD，返回 today、date、当前账号已写日期 days 和指定日期 entry。GET /wf/api/journal/:day/versions 只返回本账号该日历史。PUT /wf/api/journal/:day 携带 title、content、ifVersion、manual，新建用 null，更新和 DELETE 使用当前版本。冲突返回 409 JOURNAL_CHANGED 供本人对照。清空不触发删除。journal_entries 以 user_id/day 为主键，journal_versions 外键级联，删除日记和账号均同步清理相应历史。
- `journal.js?v=1`、`journal.css?v=1`、`wf.js?v=94-journal`、`studio.js?v=4`。仅未确认写入的临时文字按账号与日期留在当前标签页的 wf_journal_pending_v1，写入成功后移除。不变更 Cookie、环境变量、Nginx、Android 或原来的本机稿件键。
- `site-knowledge.js` 的 WEB_NAVIGATION、CORE_GUIDE 和 SITE_PAGES 与 `ai-provider.js` 的问答已同步。知识库只含操作说明和静态 HTML。日记页不挂载助手，私人数据不接入公共作品、工作台摘要或 AI 接口。

## 4. 验证与发布状态 (Verification & Deploy)

- npm run check、npm test、npm run test:ui 及 git diff --check 通过。接口覆盖未登录、未绑邮箱、跨账号和管理员隔离、日期校验、并发写入、删除重建、历史上限和级联清理。双端口 Chrome 的跨域测试覆盖 320 和 1250 像素、闰日切换、修改恢复、离线重试、确认导入及删后回读。
- 另用本机预览的隔离账号和独立浏览器环境验证手机与电脑同步、两版冲突、保存时继续输入、断网后原标签页刷新找回、北京时间过零点、旧书签和登录目的地。复查桌面、手机及暗色。未使用真实用户原稿。
- committed-local。基于 db95c61，发布前核对服务器原有 114 项正式文件与 SQLite 完整性。代码推送后再从 Git 对象打包，部署和线上验收结果另记于本节。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 所有日记查询都必须按 req.user.id 隔离，保留 X-WF-Account 防串号和 ifVersion 冲突保护。禁止默认上传原浏览器稿件、访客稿件、素材和原版本。已有当日日记时导入采用追加。账号内的数据采用站点权限控制，不提供端到端加密，导出 TXT 由本人保管。
- 不要覆盖生产数据库，回退应用时保留新增数据表。不要将本机预览数据、工作区无关文件或验收凭据带上服务器。旧稿按 id 在「书房」打开，独自写作与灵感笔记继续采用本机存储。
