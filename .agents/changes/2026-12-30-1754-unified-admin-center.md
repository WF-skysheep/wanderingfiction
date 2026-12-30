---
timestamp: "2026-12-30 17:54:55 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "106b1ec"
summary: "管理中心汇集账号任免、封禁禁言、墨滴、作品团队、正文修订、评论审核、申诉、精选、公告群发、统计和审计"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/paragraph-comments.js"
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "help.html"
  - "home.html"
  - "index.html"
  - "journal.html"
  - "life.html"
  - "package.json"
  - "practice.html"
  - "scripts/comma-preview.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "shelf.html"
  - "site-account.js"
  - "site-config.js"
  - "site-practice-ledger.js"
  - "studio.html"
  - "study.html"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "admin-library.css"
  - "admin-library.js"
  - "admin.css"
  - "admin.html"
  - "admin.js"
  - "aliyun-backend/migrations/015_account_moderation.sql"
  - "aliyun-backend/migrations/016_admin_dashboard.sql"
  - "aliyun-backend/routes/admin-accounts.js"
  - "aliyun-backend/routes/admin-content.js"
  - "aliyun-backend/routes/admin-dashboard.js"
  - "scripts/test-admin-accounts.js"
  - "scripts/test-admin-content.js"
  - "scripts/test-admin-dashboard.js"
  - "site-operations.css"
---

# 管理中心汇集账号任免、封禁禁言、墨滴、作品团队、正文修订、评论审核、申诉、精选、公告群发、统计和审计

## 1. 变更背景与目标 (Why)

站内管理曾分散在大厅、作品详情、公开阅读与申诉页。用户要求区分管理员身份，把原有操作与新增社区治理、运营能力放进一个总页面。用户已明确私人日记、独立写作和未发表草稿仍仅本人可读。已发表接力正文允许管理员有理由修订并留痕。

## 2. 核心改动定位 (Where & What)

- `admin.html`、`admin.js`、`admin.css` 的 verify、go、records、notices、overview、audit 负责会话校验、八个栏目、二次确认、角色口令验证、7/30 天明细和日志。挂载后所有接口由服务器独立检查身份，换账号清空面板，访问其他账号的草稿或日记没有新增接口。
- `admin-library.js/css` 的 adminLibrary 在同一页完成作品置顶或撤下、撤回墨滴置顶、释放续写权、删除、完结和重开、复制导出、团队招募邀请和申请审核、编辑配图和期号、每周选稿及反馈复核。保留旧客户端接口。释放续写权附 ifLockVersion。
- `wf.html/js` 的 #adminCenter、#btnAdmin 与登录回跳，`site-account.js` 的 .staff-link 和 #btnAccount，`site-config.js` 的 announceSession、showLimit，`site-operations.css` 的 .staff-seal 和 #siteBanner 分别负责管理员入口、正文与评论标记、限制通知与全站公告。旧大厅仍可用「快捷管理」。`site-practice-ledger.js` 显示管理员调整。
- `aliyun-backend/wf-app.js` 在会话校验后先注册 registerAdminAccounts、registerAdminContent 和 registerDashboard。routes/admin-accounts.js 的中间件及 auth-assistant.js 的 sessionPermissions 处理既有会话、受限登录与任免。worldbooks.js 在异步生成开篇后复查，practice.js 复用墨滴账本原有借贷函数。writing-admin.js 的用户列表增加身份与余额，日志附操作者及关联作品或用户。
- `routes/admin-content.js` 与 paragraph-comments.js 审核旧评审和新评论，保留有后代的占位行以及与修订关联的评审，避免重放。wf-app.js 的 reviseContinuationTxInner 只在专属管理路由使用 adminMode。projects-collaboration.js 只在登录态接力正文和评论预览补充作者管理员标志。
- `routes/admin-dashboard.js` 统计流量、展示运营数据，发布和撤下公告。脚本测试、预览资源清单及 package.json 已同步。site-knowledge.js 的 CORE_GUIDE、ai-provider.js 的本地答复同步了入口及权限说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `db.js` 启动重复执行迁移 015 和 016，新增 account_restrictions、delegated_admins、site_traffic、active_web_accounts、admin_broadcasts 及索引。保留原 user/admin 角色。登录和 me 顶层附 ban、mute 和 canManageRoles。站内任命另存 delegated_admins。/admin/users?scope=all|admin|ban|mute，/:id/restriction、/ink、/role 需要理由，hours 为 null 表示长期，0 解除，墨滴校验 expectedBalance，任免验证当前管理员本人密码并清理目标会话。
- `/admin/comments` 与 `/:id/remove`、`/admin/projects/:id/lines` 与 `/:lineId/revise` 的写请求携带理由，修订必须给出 baseRevisionCount。保留署名、通知作者、记入审计，改稿触发原有公开授权撤销逻辑，不能代作者授权。反馈与申诉原有仅本人和管理员读取与禁止自审规则保留。
- `/admin/dashboard` 返回北京日期和汇总。新增按仍存在的账号注册日计，站内顶层网页加载 POST /site/visit 统计浏览量，已登录账号当天去重，下一有访问的日期清理前日去重行，无 IP、网址、稿件或设备标识。首日只计上线后的访问。/admin/broadcasts 支持展示一则可替换公告及向全部当前账号发站内信，检查请求 UUID、原公告和收件人数。公告收起状态为 localStorage.wf_notice_closed，撤公告不会撤回消息。/admin/audit-logs 最近 200 条。
- 共享缓存号 site-config.js?v=comma3、site-account.js?v=4、site-operations.css?v=1、site-practice-ledger.js?v=2、wf.js?v=99。新 admin 和 admin-library 的脚本及样式均为 v=1。无生产凭据或配置变更，未制作安卓新包。

## 4. 验证与发布状态 (Verification & Deploy)

- npm run check、npm test、npm run test:ui、git diff --check 通过。新增三组后台接口集成测试、站点 UI 管理中心八栏、切换账号与取消群发回归。调整统计仅计顶层页面后，人生进度条恢复草稿无提交检查通过。
- 独立 Chromium 和临时 SQLite 在 320、375、790、1390 像素检查导航、长内容、检索、权限和表单，实测两档账号限制与解除、恢复申诉、调整和冲回墨滴、发信、评论移除、修订、公告、群发、撤下、审计和换号。作品、团队、精选和反馈另用隔离账号联调。高影响操作只在隔离数据中执行。
- 基线 106b1ec，功能提交 `0eb8ceb` 已先推送 origin/main，后发布至 `39.97.40.93:/var/www/wanderingfiction`。确认 123 项基线，备份原代码与在线库到 `~/wf-releases/wf-20261230-0eb8ceb/backup/`，在副本执行两次迁移，15 张表行数与完整性、外键检查通过。部署 37 份运行文件，重载 wanderingfiction-api，134 项服务端清单及 22 份公网资源均与 Git 一致，健康检查正常。
- 线上已使用真实管理员会话从作品大厅进入管理中心，检查角色、账号筛选、八个栏目、流量计数和操作记录。仅创建一部站内临时作品及其一条评论，核对两处管理员署名，后台带理由移除评论并回读空态，修订本轮正文后确认 1 个新版本。清理专属临时作品后重新检索无匹配，按作品 ID 与本轮标记在生产库只读复核作品、评论、正文、草稿、消息、授权、成员及修订均零残留，完整性和外键正常。按设计保留移除评论、修订和清理作品三条审计及网页计数。未向真实用户群发、任免、调整墨滴或施加限制，未改动原有作品。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不得通过前端角色、请求中的 adminMode 或用户指定编辑者绕过服务端鉴权。封禁仍允许认证、申诉和撤销授权。禁言不拦私人写作，新的公开交互路径须同时核对中间件规则。新任管理员不能任免，不能删除管理员账号。
- 严禁将任免密码写入存储、日志、消息或 AI。公开阅读始终只展示已授权内容。私人写作与申诉正文不做统计，也不进入管理审计。生产验收不得向所有人试发、改动原有作品或其他用户权限。
