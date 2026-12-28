---
timestamp: "2026-12-28 16:32:24 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "0d2e83b"
summary: "首页分开进站和全文，新增无用之物公开征集、私人草稿与撤回"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/006_things.sql"
  - "aliyun-backend/routes/things.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-shell.js"
  - "edition.css"
  - "edition.js"
  - "home.css"
  - "index.html"
  - "life.html"
  - "package.json"
  - "practice.html"
  - "scripts/comma-preview.js"
  - "scripts/comma-preview/seed-things.js"
  - "scripts/comma-preview/seed.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-things-ui.js"
  - "scripts/test-things.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "site-focus.js"
  - "things.css"
  - "things.html"
  - "things.js"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 首页分开进站和全文，新增无用之物公开征集、私人草稿与撤回

## 1. 变更背景与目标 (Why)

用户明确首页保留单一进站入口，同时讲清读故事的去向。按《构建路径》中关于「无用之物」的原意及本轮答复，单独设立公开征集页，发表前保留私人草稿。用户可只留照片或一句话，自由决定是否附故事。沿用前轮仅本机预览的边界。

## 2. 核心改动定位 (Where & What)

- index.html、edition.css 和 edition.js 的 #enterSite 固定在页眉，直达 shelf.html，静态可用。#readOn 显示「阅读全文」，随 show() 与 #leafLink 指向同一篇公开作品，使用 #storyTitle 提供辅助说明。页码移至 #browse。无精选或网络失败时没有假阅读链接。
- shelf.html 与 home.css 在公开书架提供独立栏目入口。comma-shell.js 的相遇分组与书房分别可到征集页和私人草稿。wf.js 的 getAuthDestination 只允许指定页面和片段用于登录回跳。site-focus.js 为记录编辑和详情接上专注模式。
- things.html、things.css、things.js 处理 #public、#drafts、#mine 和 #new。#collection 展示记录，#thingEditor 中可保存、编辑、确认发表及删除草稿。#thingDetail 可查看全文，从我的发表中撤回。用 preparePhoto 在浏览器解码并缩小照片，长边不超过 1600px。只在显式保存或确认发表时发送内容。
- aliyun-backend/wf-app.js 注册 routes/things.js 的 registerThingRoutes，db.js 加载 migrations/006_things.sql。scripts/comma-preview.js 只为本机提供新增页面与资源，seed-things.js 为角色初始化六件演示记录。seed.js 用 renameDoorSample 将未改动的原钥匙样篇改名《门背后》，保留 preview-key 链接、全文、署名、精选顺序和照片。wf.js 同步预览插画名。

## 3. 契约与联动影响 (Contracts & Side Effects)

- GET /wf/api/things?scope=public|mine|drafts&page=N 每页 12 件，返回 items 和 hasMore。公开可匿名读，另两项只读当前账号。GET /wf/api/things/:id/photo 依据当下公开状态和作者身份决定是否可见。列表不暴露账号标识，使用单独的自选署名，留空匿名。
- POST /wf/api/things 传 UUID、label、可选 story、byline 和 photo。省略照片字段保留原图，空串清除。私稿与公开内容使用同一行，SQLite things.photo 仅存经验证且剥离元数据的基线 JPEG，最大 600 KiB。没有增加第三方包。修改携带 updatedAt，saved_request 防止并发误覆盖。POST /wf/api/things/:id/publish、/withdraw、/remove 按版本号操作，撤回转回私稿，删除仅限私稿。所有写操作都检查所有权。
- 账号私稿通过接口存储，与 studio 本机私稿独立。无新增本机存储键或会话 Cookie。仅演示库写 preview-things-v1 和 demo-door-title-v1 初始化标记。
- 资源版本为 edition.css/js?v=2，home.css?v=comma5，comma-shell.js?v=3，site-focus.js?v=2，wf.js?v=77，新增 things.css/js?v=1。关联 HTML 和脚本测试同步。site-knowledge.js 的 CORE_GUIDE、SITE_PAGES 与 ai-provider.js 的模拟回答同步，知识库收录七页。

## 4. 验证与发布状态 (Verification & Deploy)

- npm run check、npm test、npm run test:ui 均通过。test-site-ui.js 检查两个入口在手机、横屏和桌面的点击区域和实际目的地。test-things.js 覆盖私稿权限、图片元数据和有效性、分页、重复提交、跨账号与版本冲突。test-things-ui.js 在独立 SQLite 和浏览器里用临时账号登录，验证纯图、纯文字、保存、二次确认、专注、公开读、撤回和删除。最后收紧小屏表单后再次通过该套件。test-public-reading.js 验证演示标题更改和不应改动时的保护。
- 本机预览已备份并升级，在 48637 回读六篇精选和六件样例。浏览器检查了桌面与窄屏进站、全文、记录和投稿。未访问生产库或操作真实账号。
- Git 基准 0d2e83b，变更及交接文档一并提交并推送 codex/wf-comma-preview。状态 committed-local，未改 main 或部署阿里云。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要把私人草稿默认公开。正文、图片与署名按一次明确的发表决定同时生效，撤回后必须即时保护图片原链接。避免在首页引入私人数据或完整导航。
- 旧标题迁移只针对完全匹配的初始演示数据，不能在生产库重放或给真实作品重建授权。六条栏目样例只在本地预览初始化，票根、钥匙和石头为样例插图。上线另需用户授权及真实账号验收。
