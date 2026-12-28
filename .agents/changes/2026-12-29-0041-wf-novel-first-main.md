---
timestamp: "2026-12-29 00:41:52 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "e5c0e7c"
summary: "合并流浪小说四分区版到 main 并接入静态主页、书房和统一作品大厅"
files_changed:
  - "README.md"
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
  - "scripts/comma-preview.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-studio-ui.js"
  - "scripts/test-support.js"
  - "scripts/test-things-ui.js"
  - "scripts/test-writer-lock-timeout.js"
  - "scripts/test-writing-guide.js"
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
  - "打开整站预览.command"
---

# 合并流浪小说四分区版到 main 并接入静态主页、书房和统一作品大厅

## 1. 变更背景与目标 (Why)

- 用户批准将本机四分区版拉入主分支提交。合并源为 codex/wf-editorial-hub-preview 的 165fafc，包含 dd1a208、4498d15、7f3fc24、165fafc。基线 main 为 e5c0e7c。保留预览分支和四份交接记录。此次授权范围为提交和推送 main，未发布。
- 原版在预览服务里按请求替换主页、书房、导航和访客大厅。直接快进会在静态站留下旧主页并缺失 study.html。本次将通过验收的布局接入正式静态入口，不依赖本机服务注入布局。

## 2. 核心改动定位 (Where & What)

- index.html 与 edition.js 继续显示编辑精选和活动，home.html 使用首区 .novel-links 四分区、创作和生活两组入口，study.html 使用独立目录、三种记录、今日进度和档案。journey.js 处理回访卡片、去重、会话与旧 ?desk 返回，journey.css 提供统一页头、窄屏触控区和横屏高度。comma-shell.js 保留书房目录与本机旧稿恢复，删去旧弹窗的重复目录。
- shelf.html、wf.html、life.html、practice.html、things.html、worldbook.html 与上述两页都直接包含 .journey-nav。wf.js 的 bootstrap 依照 /auth/me 区分访客，getAuthDestination 将旧草稿目标带到独立书房。home.js 负责访客目录、旧地址、单篇与历史定位。site-notices.js 保留指定分区去向。studio.html、studio.js、studio.css 沿用预览分支的分类型续写和本机稿件边界。
- aliyun-backend/routes/public-reading.js 增加已授权作品最新一笔的可选信息，site-knowledge.js 从实际静态页读取站内指南，ai-provider.js 兼容旧问法。scripts/comma-preview.js 和 README.md 同步正式模板。预览只注入本机标记并阻止外部预连接，移除临时的 journey.html、scripts/comma-preview/page.js 依赖。

## 3. 契约与联动影响 (Contracts & Side Effects)

- /wf.html 在 API 确认为访客且没有业务参数或专属分区片段时转入 /shelf.html?hall=1，再通过 history.replaceState 保持 /wf.html。保留 /shelf.html?story=、/1、/1/ 公开正文和旧书房地址。站点与 API 可部署在不同子域，静态主站无需访问登录 Cookie。登录、注册、强制绑定、真实作品权限和领笔逻辑保持原约束。
- GET /wf/api/public/stories?activity=1 增加 latest.seq、byline、createdAt，仅使用当前公开版中可见的段落。不改数据库、许可证、Cookie、本地稿件键名和生产配置。缓存联动包括 journey.css?v=5、journey.js?v=4、comma-shell.js?v=14、wf.js?v=93、wf.css?v=67、comma-novel.css?v=7、home.js?v=16、home.css?v=comma16、site-notices.js?v=entry18、edition.js?v=9、studio.css?v=3、studio.js?v=3。

## 4. 验证与发布状态 (Verification & Deploy)

- npm run check、npm test、npm run test:ui、git diff --cached --check 通过。scripts/test-site-ui.js 在正式路径加载实际静态模板，覆盖匿名阅读、登录分区、旧目录和旧书房回跳、收藏移除与撤销、旧稿恢复、切换身份与窄屏导航。首次回归发现旧测试仍查原版生活链接和书架，及内嵌测试页面触发大厅跳转，已改对应断言并限定 /wf.html 后整套复测。
- 使用临时回环服务核对十个本机页面与静态文件、摄影、第一期链接、公开作品接口和非公开文件隔离。已停止临时测试服务。committed-local，合并提交推送 GitHub main，不部署阿里云，未做生产发布或线上账号验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 静态站继续从既有 /photos/ 读取摄影与插图。work/comma-preview 的原文、照片、APK、演示数据与本地凭据不得随代码提交或同步到生产。后续经用户批准上线时需联动静态文件与正式 API，核查素材、旧链接、真实账号验收，不能运行演示服务替代正式后端。
- 公开作品只在大厅统一找书，追更和我的作品只归流浪小说。保持私人草稿与公开作品身份隔离。不要再使用原始 hub 脚本或通过预览服务注入导航来掩盖正式页面缺失。
