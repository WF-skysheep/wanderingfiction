---
timestamp: "2026-12-29 23:36:34 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "0d1e1f0"
summary: "独自写作增加章节侧栏和停笔备忘，灵感笔记支持分类连记、检索、摘用和另写新稿"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "home.html"
  - "journey.js"
  - "scripts/smoke-test.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-studio-ui.js"
  - "scripts/test-writing-guide.js"
  - "studio-archive.js"
  - "studio.css"
  - "studio.html"
  - "studio.js"
  - "study.html"
---

# 独自写作增加章节侧栏和停笔备忘，灵感笔记支持分类连记、检索、摘用和另写新稿

## 1. 变更背景与目标 (Why)

主页两个入口原本只按类型恢复最近稿件，编辑器和工具几乎一样，已有笔记很难在写小说时使用。现在私稿围绕分章写作和下次续写组织，笔记围绕快速记录、查找、转成小说或摘入稿件组织。

## 2. 核心改动定位 (Where & What)

- `home.html` 保留独自写作 `?resume=book`，笔记入口改为 `?kind=note`。旧 `?resume=note` 依旧恢复最近编辑的笔记。`journey.js` 初始说明取自主页标记，有本机书稿时显示「接着写」，身份重置或无稿时恢复「分章写小说」。`?id=` 链接、访客和旧日记兼容逻辑保留。
- `studio.html`、`studio.css` 和 `studio.js` 的 setupDesk、showRail、restoreRail 管理两套工作界面，850px 及以下用 #compactShelf 复用侧栏。专注模式收起工具，恢复停笔位置沿用旧编辑器。
- renderContents、revealChapter、appendSection、updateDeskStats 负责章节、切章时的版本保护、当前章定位和全稿字数目标。`#chapterMemo` 为各章独立的停笔备忘，不参与正文字数、纯正文导出及接力。
- loadNotes、showNotes 在当前身份下按分类、标题和正文检索，笔记可以无标题，finishNote 支持连续记录和独立新稿。quickIdea、saveQuick 记录想法或摘录选区，useIdea 预览后把副本插在选区末尾或追加到素材的灵感与摘记。已有稿件写入前存一版。
- `aliyun-backend/site-knowledge.js` 的 WEB_NAVIGATION.writing、notes、useNotes 与 `ai-provider.js` 快捷回答、README 同步。scripts/test-studio-ui.js、test-site-ui.js、test-writing-guide.js 覆盖工作流和入口说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `studio.html` 引用 `studio.css?v=4`、`studio-archive.js?v=2`、`studio.js?v=5`。更新知识库后需重载 wanderingfiction-api。主页和 `study.html` 共同引用 `journey.js?v=5`，缓存检测和入口说明由 smoke-test.js、test-site-ui.js 校验。
- IndexedDB 仍为 wf_studio_v1，按 owner 和 id 隔离。笔记可选 category，书稿每章可选 memo（最多 600 UTF-16 单元）。`studio-archive.js` 的 pick 白名单保留新字段，旧 WanderingFiction/1 备份继续可用。旧笔记默认随记。备忘随含素材 TXT、完整备份和版本走。
- 浏览器只缓存现有书目元数据。正文预览不写入 localStorage 书目、链接或请求。私稿、笔记保持原浏览器本地存储，不自动上传、发布或转交 AI。账号日记路径和接口无变动。无服务器数据迁移、API、Cookie 或 Android 改动。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、`npm run test:ui` 通过。覆盖 10.5 万字、切章与备忘、连记、分类和正文检索、插入选区后与收进素材、写成新稿、版本回读、旧稿、备份、离线、双页冲突与身份隔离。
- 额外用回环预览验证 320、390、740 横屏、1024、1140 和 1280px，日夜主题、旧格式笔记导入、15 章长标题目录、缩窗定位、手机返回正文和专注模式。
- 主功能 `ae62a4b` 已先推送 GitHub main，再核验前版清单并发布 7 个运行时文件至阿里云。服务器清单 119 项及外网 5 个页面与静态文件均一致。PM2 重载及内外健康检查通过。发布与备份在 `~/wf-releases/wf-20261229-ae62a4b`。
- 正式站 Chrome 真实账号从空白笔记建立场景，保存并连记，正文搜索找回，另写新稿得到独立 ID。新建第二章后插入原笔记，刷新回读两章及仅第一章的停笔备忘。核对发起接力的副本只含当前章正文，开篇页原先为空。未改动既有本机稿件。清理本轮两份本机测试数据，各自按原链接回读均提示找不到。
- 本轮专属测试开篇和评论使用站内可见范围，评论发布后回读并清空，核对单作者一段后删除作品。刷新检索标题无匹配，大厅恢复 8 部。只读验证测试标记在作品、段落、评论、草稿和讨论均为零，14 张内容表与验收前摘要一致，SQLite quick_check 正常且无外键错误。
- `deployed-aliyun`。入口说明修正 `634fe89` 通过语法、全套 npm 和浏览器回归，推送 GitHub main 后只发 journey.js、home.html 和 study.html 至 `39.97.40.93:/var/www/wanderingfiction`，备份在 `~/wf-releases/wf-20261229-634fe89`。校验服务器 119 项清单及外网 7 项资源均一致，健康检查正常。正式站已登录 Chrome 从主页点击「独自写作 · 分章写小说」与「灵感笔记 · 随手记片段」分别进入分章编辑、空白笔记和分类列表，确认没有新建空稿。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 写成新稿必须分配新 ID 和版本链。使用笔记时仅取预览的副本，不覆盖原选区。写稿页的「记一条」须点「保存灵感」，未保存时离页有提醒。
- 保留 save 队列和版本冲突保护。新章切换前暂时锁住旧章输入直到保存完成。移动端和桌面共用目录 DOM，关闭面板或切到查找时归位。
- 访客稿不会因登录迁移，按 ID 保留的旧日记仍能在本机打开。此处没有账户同步功能，任何后续同步设计都需考虑原有本机隐私承诺。
