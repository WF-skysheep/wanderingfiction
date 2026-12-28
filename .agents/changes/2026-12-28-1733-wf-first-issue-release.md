---
timestamp: "2026-12-28 17:33:15 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "d8d77eb"
summary: "新版整站已发布阿里云，原刊《正好相反》首期置顶与真实登录验收"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/004_public_reading.sql"
  - "aliyun-backend/migrations/005_featured_photo.sql"
  - "aliyun-backend/migrations/006_things.sql"
  - "aliyun-backend/migrations/007_relay_issue.sql"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/routes/things.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-daily.css"
  - "comma-daily.js"
  - "comma-novel.css"
  - "comma-shell.css"
  - "comma-shell.js"
  - "docs/brand/covers/bowl.svg"
  - "docs/brand/covers/comb.svg"
  - "docs/brand/covers/create.svg"
  - "docs/brand/covers/door.svg"
  - "docs/brand/covers/life.svg"
  - "docs/brand/covers/meet.svg"
  - "docs/brand/covers/note.svg"
  - "docs/brand/covers/place.svg"
  - "docs/brand/covers/rail.svg"
  - "docs/brand/marks/wf-book-seal.svg"
  - "docs/brand/marks/wf-comma-ink.woff2"
  - "docs/brand/marks/wf-comma-square.svg"
  - "docs/brand/marks/wf-comma.svg"
  - "docs/brand/marks/wf-comma.woff2"
  - "edition.css"
  - "edition.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "hub.css"
  - "hub.js"
  - "index.html"
  - "life.html"
  - "paca.html"
  - "photos/angler.webp"
  - "photos/bench.webp"
  - "photos/cape.webp"
  - "photos/cat.webp"
  - "photos/gate.webp"
  - "photos/issue-01-door.webp"
  - "photos/issue-01-key.webp"
  - "photos/window.webp"
  - "practice.html"
  - "practice.js"
  - "scripts/first-issue.js"
  - "shelf.html"
  - "site-account.js"
  - "site-config.js"
  - "site-focus.css"
  - "site-focus.js"
  - "site-notices.js"
  - "site-photos.js"
  - "studio-archive.js"
  - "studio.css"
  - "studio.html"
  - "studio.js"
  - "things.css"
  - "things.html"
  - "things.js"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 新版整站已发布阿里云，原刊《正好相反》首期置顶与真实登录验收

## 1. 变更背景与目标 (Why)

用户明确批准整站验收后发布和置顶第一期。发布基准是已推送的 main d8d77eb，包含之前的预览、公开授权、站内主页、无用之物、写作与阅读改进。接替原版 47816be，未改其他子站、Android 包、Nginx 配置和生产环境变量。

## 2. 核心改动定位 (Where & What)

- 预先核对线上 60 项原文件，按清单发布 71 项运行文件。服务器私有目录 ~/wf-releases/wf-20261228-d8d77eb/ 含前后清单和备份。backup/site-before.db 为 SQLite 一致备份，backup/site-before.tgz 为被替换文件。仅服务器持有数据库。
- 在服务器校验空库迁移两次、确认旧库完整、安装后端并由 PM2 平滑重载 wanderingfiction-api。单独用 scripts/first-issue.js 刊发站方作品和首评，关闭所有演示入口。再同步脚本和静态资源、内页，最后替换 index.html。正式作品标识 wf-xhs-01，开篇仅一笔，首评另存讨论。

## 3. 契约与联动影响 (Contracts & Side Effects)

生产迁移 004 到 007 与静态缓存号见先前 wf-editorial-spaces、wf-things-and-entry、wf-site-home、wf-public-encounters、wf-studio-archive、wf-first-issue 记录。新增 photos 下刊物图 2 张与编辑图库的 6 张选片。图片单独复制网页成片，Git 未收录原件。正式站未导入演示作品、演示账号或本机数据。既有 9 部作品的署名和内容不动，2 条旧置顶仍按原序保留。

## 4. 验证与发布状态 (Verification & Deploy)

- npm run check、npm test、npm run test:ui 通过。正式站 109 项运行文件一致，公网核对全部 77 份公开静态资源及置顶、精选、书架、全文原稿与署名。部署后数据库检查原有作品、笔、讨论表旧列差集为空。备份通过完整性与哈希验证。
- Chrome 既有真实账号验收主页、作品大厅与接力广场首位。新建临时验收专用作品和评论，核实后用网页删除评论并回读。作品删除时 Chrome 原生弹窗阻塞，服务器只在校验本次临时 ID、标题、单笔全文、空关联、无人接笔后清除该临时稿。复核临时稿、开篇、评论均为零，作品 10，公开 1，外键异常 0。未操作原有作品及评论，未复制凭据。未以正式管理员登录验证编辑按钮。
- 已部署至 39.97.40.93:/var/www/wanderingfiction，状态 deployed-aliyun。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

正式初次刊发已完成，严禁重跑、改写首稿、替其他作品授权或用预览数据补满首页。保护后来新增的用户内容，不能用备份库覆盖实时生产库。后续优先简化重复展示及原生确认框。
