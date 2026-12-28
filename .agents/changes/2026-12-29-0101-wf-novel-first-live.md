---
timestamp: "2026-12-29 01:01:59 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "167a4c4"
summary: "流浪小说四分区、两主题和独立书房正式上线"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-novel.css"
  - "comma-shell.js"
  - "edition.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "index.html"
  - "journey.css"
  - "journey.js"
  - "life.html"
  - "practice.html"
  - "shelf.html"
  - "site-notices.js"
  - "studio.css"
  - "studio.html"
  - "studio.js"
  - "study.html"
  - "things.html"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 流浪小说四分区、两主题和独立书房正式上线

## 1. 变更背景与目标 (Why)

- 用户确认上线已合并的主页布局。核对 origin/main 与本地提交 167a4c402722df48b876a3eb50d6a69a0200a6fa 一致后从 Git 对象发布。此条接续 2026-12-29-0041-wf-novel-first-main，记录生产交付，未另行修改业务代码。

## 2. 核心改动定位 (Where & What)

- 发布清单包含 3 个后端文件和 22 个静态文件。先更新 aliyun-backend/routes/public-reading.js、site-knowledge.js 和 ai-provider.js，通过 PM2 重载 wanderingfiction-api 并确认接口正常，再依次原子替换前端资源和 HTML。CORE_GUIDE 使用正式页面栏目及站内问答。
- home.html 与 home.js 单列流浪小说四分区，另有创作与生活各三项。journey.js、journey.css 与 .journey-nav 贯穿各页，study.html 单列书房。wf.js 中 bootstrap 和 getAuthDestination 根据登录态和深链确定去向。site-notices.js 保留登录目的地。访客大厅由 shelf.html?hall=1 呈现，地址为 /wf.html。

## 3. 契约与联动影响 (Contracts & Side Effects)

- GET /wf/api/public/stories?activity=1 的 latest.seq、byline、createdAt 来自当前获准公开的段落。保留 /1、/1/、/shelf.html?story= 以及旧书房链接。登录、接笔规则、稿件键名、公开授权、数据库结构、环境变量、Cookie、Nginx 和 Android 均未改动。
- 已核对 journey.css?v=5、journey.js?v=4、comma-shell.js?v=14、wf.js?v=93、wf.css?v=67、comma-novel.css?v=7、home.js?v=16、home.css?v=comma16、site-notices.js?v=entry18、edition.js?v=9、studio.css?v=3、studio.js?v=3。复用线上 /photos/ 的 8 个文件。

## 4. 验证与发布状态 (Verification & Deploy)

- deployed-aliyun，目标 39.97.40.93 的 /var/www/wanderingfiction。合并时 npm run check、npm test 与 npm run test:ui 均通过，发布前复跑 npm run check 并在服务器检验待发布脚本。旧版清单 110 个文件、新版 113 个文件分别通过 SHA-256 校验。公网复验 76 个静态地址、8 张图片、51 个带版本的地址与 /、/1、/1/ 共 138 个，全部与发布包相符。PM2 在线，健康检查正常。
- 访客桌面 1280 和手机 390 × 844 核验主页导航与照片，无横向溢出。大厅可直接访问，接力广场、追更动态、我的作品保留 #plaza、#activity、#works 的登录去向。编辑精选第 01 期点入登录页，目标为 wf.html?project=wf-xhs-01&from=edition。当前仅《正好相反》获准公开，已置顶，验收时有人执笔，按钮显示“进入作品”。未对既有作品领笔或写入。
- Chrome 复用真实登录状态逐项访问四个分区和书房，未复制凭据。确认没有开篇草稿后，在站内创建 WF临时验收167a4c4-1229，发表并回读专属段落评论。逐项删除本轮评论和作品，确认评论为空、刷新大厅后作品消失。只读复查标题和标识，作品、段落、草稿、评论、讨论均无测试残留。SQLite quick_check 和 foreign_key_check 通过，对照上线前一致性备份，18 张内容表双向比较均无差异。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 发布清单位于服务器 ~/wf-releases/wf-20261229-167a4c4/，installed 与 commit 一致。backup/site-before.tgz 保存 22 个被替换文件，backup/site-before.db 为上线前 SQLite 在线备份，已校验。需回退时先核对后续发布，按 backup/existing 恢复原文件，只对照 backup/new 处理本版新增的 journey.js、journey.css 和 study.html，再重载 API 并验证。常规应用回滚不要覆盖实时数据库。
- 不要将预览服务、演示内容、本机配置或验收凭据打包上线。大厅保留为唯一找书入口。保持书房私密，切勿为测试解除其他作者的接笔状态或更改外显许可。
