---
timestamp: "2026-12-29 23:07:26 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "84c9b3a"
summary: "作品大厅改用原位滚动目录，取消整页展开，保留正文与筛选位置"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-novel.css"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-writing-guide.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 作品大厅改用原位滚动目录，取消整页展开，保留正文与筛选位置

## 1. 变更背景与目标 (Why)

旧大厅只预览前七部作品，展开后整个书架变为多列，正文被推到下面。用户希望浏览更多作品时保留阅读区域。现将已取回的书目全部放在同一个可滚动目录，移除展开和收起模式。

## 2. 核心改动定位 (Where & What)

- `wf.html`、`wf.css` 和 `comma-novel.css` 保留 `#lobbyTools` 搜索和四个筛选，`#projectBriefList` 独立滚动。底栏显示计数、按需出现的定位按钮及上下箭头。电脑左栏随正文滚动吸顶，手机保留详情的「返回作品列表」。
- `wf.js` 的 `projectBriefMarkup`、`projectBriefButton`、`updateProjectBriefList` 按作品 ID 复用行，显示序号或置顶符号、作者、段数、字数和接力状态。保留当前作品高亮、长标题提示和书签直达。
- `scheduleLobbyControls` 跟踪容器可视范围，`scrollCatalogue`、`focusCatalogueRow` 仅滚动目录。`loadNextProjects` 每次取一页，去重后追加。保留错误重试、请求代次检查、搜索输入法处理和手机焦点回跳。
- `aliyun-backend/site-knowledge.js` 和 `ai-provider.js` 通过 `WEB_NAVIGATION.catalogue` 同步全站助手说明，旧按钮名仍可用于提问。
- `scripts/test-collaboration-room.js` 用 64 部作品覆盖两种布局、去重、迟到的分页、定位当前、手机返回、失败重试及快速更换筛选。`test-writing-guide.js`、`smoke-test.js`、`test-continuation-ui.js` 与 `test-relay-plaza.js` 联动新说明及资源版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 仅 `wf.html` 引用 `wf.css?v=68`、`comma-novel.css?v=8` 和 `wf.js?v=95`。发布知识库代码需重载 `wanderingfiction-api`。
- 继续使用 `GET /wf/api/projects?summary=1&page=…&limit=50` 与原有 q、scope、hasMore 语义。距底部 96px 内向下滚动触发下一页。查询及翻找保持当前正文、评论和编辑器。无 API、数据库、存储键、游客入口或 Android 改动。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、`npm run test:ui` 全部通过。独立预览检查了 320、390、1024、1280px 窗口，实测翻找、定位和重置筛选时桌面正文坐标不变，手机返回选定书目。
- `deployed-aliyun`。代码 `0b33a79` 已先推送 GitHub main，核验远端提交与上一版 119 项清单后，发布 6 个运行时文件到 `39.97.40.93:/var/www/wanderingfiction`。发布记录和原文件备份在 `~/wf-releases/wf-20261229-0b33a79`。PM2 已重载，内外健康检查通过，服务器 119 项清单、外网 HTML 和 3 个带版本静态资源均与提交一致。
- 正式站 Chrome 真实登录窗口 1200×707，8 部均在同一目录。原生点击下箭头再点「定位当前」，目录 scrollTop 从 0 到 227 再回 0，页面 scrollY 一直为 0，右侧上沿始终约 247px。仅用本轮独立临时作品和评论测试，新增后 9 部，书名搜索精确命中 1 部，清空恢复 9 部，详情与选中状态保留。
- 回读测试评论后删除，检查评论为空，按标题核对并删除该临时作品。刷新后检索测试标题为零，清空搜索恢复原 8 部。服务端只读核验 14 张业务表的行内容摘要与验收前一致，作品、段落、评论、草稿及讨论测试标记均为零，SQLite quick_check 正常，外键异常为零。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 桌面目录内定位须保持页面 scrollY，避免对书目用会同时移动窗口的 scrollIntoView。手机返回详情仍走 `focusStoryTarget` 处理转屏。
- 全局 `site-ui.css` 使用 96px 占位，长列表实际单行约 60px。目录单独使用 `content-visibility: visible` 防止远距离选书后行高变化导致错位。
- 搜索、筛选与加载下一页共享 `lobbyGeneration`。过期结果不能清空新查询的加载状态，也不能把直链作品混入不匹配的筛选结果。
