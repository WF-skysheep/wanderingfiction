---
timestamp: "2026-12-30 00:16:46 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "585d99f"
summary: "独自写作与灵感笔记按账号跨设备同步，支持本机旧稿转存和版本冲突保护"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-shell.js"
  - "home.html"
  - "journey.js"
  - "life.html"
  - "package.json"
  - "practice.html"
  - "scripts/comma-preview.js"
  - "scripts/smoke-test.js"
  - "scripts/test-studio-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "studio-archive.js"
  - "studio.css"
  - "studio.html"
  - "studio.js"
  - "study.html"
  - "things.html"
  - "wf.html"
  - "worldbook.html"
  - "aliyun-backend/migrations/013_private_studio.sql"
  - "aliyun-backend/routes/studio.js"
  - "scripts/test-studio-sync.js"
  - "studio-sync.js"
---

# 独自写作与灵感笔记按账号跨设备同步，支持本机旧稿转存和版本冲突保护

## 1. 变更背景与目标 (Why)

用户希望独自写作和灵感笔记像私人日记一样随账号保存，换设备也能接着写。上一版承诺私稿仅保存在浏览器，因此保留访客空间和旧数据的原有归属。登录后新稿、随手摘录和由笔记写成的小说默认同步。原账号本机旧稿需手动转存。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/db.js` 在 012 后幂等执行 `migrations/013_private_studio.sql`。表 `studio_works` 和 `studio_versions` 按用户和独立稿件 UUID 键控，删除稿件级联删除版本。`studio_removed` 仅留用户与已删 UUID，拒绝迟到的首次上传。三个表均随账号删除。
- `aliyun-backend/wf-app.js` 为工作室单独解析最大 4 MiB JSON 并挂载 `routes/studio.js` 的 `registerStudioRoutes`。继续使用 requireAuth、写入限流与 X-WF-Account 保护。服务端与页面共同使用根目录 `studio-archive.js` 的 pick 白名单及计数逻辑。上线需同时安装这个根目录文件。
- `studio-sync.js` 的 refresh、open、change、send、flush 和 discard 负责获取目录、按需读取正文、校验本机修订、发送待同步内容和有条件删除。旧请求回执只更新对应版本，保留更新中的输入。
- `studio.js` 的 blank、commit、save、appendArchive、loadNotes、showHistory、refreshAccount 接入账号。登录时、恢复前台、重新联网和前台每 20 秒检查目录。仅拉取变化的当前稿件和正在浏览的笔记。版本正文按需读取。导入、恢复、快速记录、写成新稿和另存冲突副本均走独立身份与稿件校验。
- `studio.html` 和 `studio.css` 增加 #enroll、#syncNow、#syncWarning、#keepCopy，#saved 区分账号、本机与待同步状态。删除提示说明波及范围。访客可先备份再登录导入。
- `journey.js` 的 manuscripts、welcome 与 `comma-shell.js` 的 showList 合并账号目录和本机旧稿、待同步记录，书房按 ID 去重。主页按最近小说更新提示，不受较新的笔记影响。
- `README.md`、`aliyun-backend/site-knowledge.js` 的 WEB_NAVIGATION 和 CORE_GUIDE、`aliyun-backend/ai-provider.js` 的快捷答复及 `scripts/test-writing-guide.js` 均同步保存范围、访客限制和转存路径。
- `scripts/comma-preview.js` 允许加载同步脚本。`scripts/smoke-test.js` 更新资源断言。`package.json` 加入 `scripts/test-studio-sync.js` 的真实 HTTP 接口测试。`scripts/test-studio-ui.js` 用隔离 SQLite 和一次性 Chrome 配置验证旧稿转存、清空缓存后回读、历史恢复和并发副本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `GET /wf/api/studio` 返回 works 元数据。`GET /wf/api/studio/:id` 返回 entry 或 null。`GET /wf/api/studio/:id/versions` 返回最近 10 个版本的时间和标签，追加 /:at 获取对应 draft。只接受 book 和 note，不含日记。服务端仅以会话身份定位用户，管理员无跨账号读取能力。
- 同一稿件 URL 的 PUT 传 draft、ifVersion 和可选 label。首写传 null，更新和 DELETE 传服务器随机版本号。相同正文重试可重入。409 STUDIO_CHANGED 保留本机稿并提示另存副本。删除必须在线核实。4 MiB 为单次请求上限，超出时保留本机稿并提示分稿。
- IndexedDB 仍为 wf_studio_v1，works.cloud 含 version 和待提交的 pending 标记。revision 继续处理同浏览器多标签冲突。index 与 wf_studio_index_v1:<owner> 缓存摘要。未带 cloud 的原有本机记录不会自动上传，确认转存和导入只同步当前内容及后续更改。备份不携带同步身份。
- `studio.html` 更新 studio.css?v=5、studio-archive.js?v=3、studio-sync.js?v=1、studio.js?v=6。home.html 与 study.html 使用 journey.js?v=6。两页以及 life.html、practice.html、shelf.html、things.html、wf.html、worldbook.html 统一使用 comma-shell.js?v=15。
- 工作室内容不入大厅、公开阅读、创作接力和 AI 提示。私人日记继续使用原接口。无 Cookie、环境变量或安卓变动。

## 4. 验证与发布状态 (Verification & Deploy)

- 已通过 npm run check、npm test、npm run test:ui、git diff --check。覆盖游客、未绑定邮箱、其他账号与管理员隔离，40 万汉字请求、重试、并发修改、级联删除及过期首写。独立写作 UI 测试连续两轮通过。
- 两个独立 Chrome 上下文使用同一隔离预览账号，验证 1280 与 320 像素视口互读、备忘和素材、分类、离线补传、冲突另存、笔记转小说及跨设备删除。
- 代码 `281edce` 基于 `585d99f`，先推送 GitHub main 并核对远端，再从提交归档发布 21 个运行文件至阿里云 `39.97.40.93:/var/www/wanderingfiction`。状态为 `deployed-aliyun`，发布目录 `~/wf-releases/wf-20261230-281edce`。已核对旧清单 119 项、新清单 122 项、外网 15 个页面及资源、API 健康状态和 PM2 重载。
- 线上备份使用 SQLite backup 及变更前文件归档，在备份的内存副本上重复演练 013 两次。正式库 quick_check 正常，foreign_key_check 无异常。
- Chrome 既有真实登录会话完成正式站验收。新建专属场景笔记、转独立私稿、修改停笔备忘、手动存版本，书房按账号分别列出两条记录。服务器核实同一用户的两份正文、分类、备忘和 3 个版本。删除后两个地址均提示找不到稿件，按测试 ID 确认三张工作室表无本轮记录。
- 仅为验收新建一部临时站内作品及一条评论。逐项回读、删除、再回读，刷新按标题无结果。校验 18 张表全量内容摘要与测试前相同，未操作既有作品或复制登录凭据。线上使用同一真实浏览器，设备间互写与断网场景使用独立预览浏览器上下文验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 仅在确认账号后拉取和重试。按用户及稿件 ID 校验本机数据，禁止将访客或其他身份的稿件自动认领。不要根据旧索引推断服务器已删除，也不要用空版本重建远程已删除稿件。
- 仅在本机成功落盘后上传。请求回执需比对原版本和 pending。重试、删除、另存冲突副本都不能覆盖另一设备的新稿。超限、断网或冲突时保留本机内容。
- 单份完整备份的 64 MB 上限独立于账号请求上限。账号只保留最近 10 个快照，本机历史另行保存。跨设备验证使用隔离浏览器，不复制线上凭据。
