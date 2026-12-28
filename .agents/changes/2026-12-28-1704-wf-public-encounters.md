---
timestamp: "2026-12-28 17:04:08 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "102f60c"
summary: "合入完整体验版，公开书架支持全库查找、逐笔目录与免登录接力规则"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-shell.css"
  - "comma-shell.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "hub.css"
  - "hub.js"
  - "index.html"
  - "life.html"
  - "paca.html"
  - "practice.html"
  - "scripts/comma-preview/tools.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "studio.html"
  - "things.html"
  - "wf.html"
  - "worldbook.html"
---

# 合入完整体验版，公开书架支持全库查找、逐笔目录与免登录接力规则

## 1. 变更背景与目标 (Why)

用户要求整站体验合入主分支并按纲领改进。main 已从 f7f333f 快进到 102f60c 并推送，承接预览分支七个提交。读者应在决定参与前看完规则，摘选保留来处，旧作也有机会被读到。

## 2. 核心改动定位 (Where & What)

- aliyun-backend/routes/public-reading.js 的 matching、selection 和 encounter 统一公开作品集合，按作品抽取，再取首笔或空笔故事的末笔。readStory 在可接力时附带时限和字数上限。
- home.html 与 hub.js 的 readPassage 在导航下显示署名摘选。shelf.html、home.js 的 restartShelf、showIndex 和 showRules 负责全库筛选、逐笔跳转和先读规则。页面分别搭配 hub.css 和 home.css。
- comma-shell.js 的 bookmarkRow 支持在书房看标记位置、移除收藏和本次列表内撤销。site-knowledge.js、ai-provider.js 和对应测试同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

- GET /wf/api/public/stories 支持 filter=all|open|ended 与 q，仅搜索书名和公开署名，先筛选后分页。GET /wf/api/public/encounter 支持相同筛选和 except，返回 story、hasMore，正文最多截取 96 字再标截断。公开单篇扩展 relay.timeoutHours 和 relay.limit。
- 不改作者授权、领笔逻辑、数据库、Cookie 或存储键。收藏仍按本机身份分开，未引入自动阅读史。公开请求不带登录凭据。
- 引用同步为 hub.js、hub.css v=2，home.js v=3、home.css v=comma6，comma-shell.js 和 .css v=5。预览工具和版本测试同步。

## 4. 验证与发布状态 (Verification & Deploy)

- npm run check、npm test、npm run test:ui 全部通过。小屏触控及 Unicode 截取调整后再次通过 test-site-ui。test-public-reading 覆盖分页外作品、署名、AI 标示、撤回、过时授权和不同锁笔时限。访客 UI 测试覆盖筛选、原地查看规则、不自动领笔、标记续读和撤销移除。
- 主分支 48643 隔离预览实看 320px 逐笔跳转、规则与书架。状态 committed-local，代码与交接推送 main，未上线，未做生产登录验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

保留摄影精选和站内主页分流。筛选和随机接口必须经 public_reading_stories，不能拿登录作品或未授权段落补足列表。署名与账号分开。预览用 WebP 和数据库继续留在忽略目录，不上传或将演示授权用于真实作品。
