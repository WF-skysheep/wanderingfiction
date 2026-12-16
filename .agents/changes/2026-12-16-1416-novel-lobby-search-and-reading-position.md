---
timestamp: "2026-12-16 14:16:16 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "0d015e3"
summary: "网页项目大厅支持书名和创建者搜索、可接力与个人筛选，沉浸阅读新增段落目录和本机进度，收紧登录后首屏"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-writing-guide.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 网页项目大厅支持书名和创建者搜索、可接力与个人筛选，沉浸阅读新增段落目录和本机进度，收紧登录后首屏

## 1. 变更背景与目标 (Why)

用户希望改进网站。此前登录后的介绍和勋章区域挤占首屏，管理员还要滚过全部用户和作品才能看到正文。大厅需要逐条翻找，阅读器关闭后总是从头开始。本轮聚焦找作品、接续阅读与回到写作，保留七条预览、无内滚动和纯正文阅读。

## 2. 核心改动定位 (Where & What)

- `wf.html`、`wf.css` 的 `#projectSearchForm`、`.lobby-filters`、`#lobbyStatus`、`#readerToc`、`#readerLocation` 实现搜索、筛选、状态、目录和阅读进度。仅登录且通过邮箱门禁后压缩横幅，窄屏调整勋章区。管理员台默认收起，在 `#btnAdmin` 打开时加载，`#closeAdminPanel` 收起。
- `wf.js` 的 `searchLobby`、`refreshLobby`、`lobbyPath`、`loadRemainingProjects` 支持输入法合成、220ms 防抖、条件分页、重试和过期响应隔离。独立的 `state.detail` 与 `projectById` 保持打开的正文、段评和续写框。选择、广场、工作台、通知直达复用 `selectProjectById`，`updateProjectUrl` 通过 replaceState 更新 project 参数，删除时 `forgetProject` 清理对应记录。详情失败单独重试。
- `wf.js` 的 `readerPosition` 二分查找阅读栏下方的自然段，`restorePosition` 按续写 ID、自然段序号和相对偏移在重开、改字号、换作者标记和横竖屏切换时复位。滚动后 350ms、页面隐藏或离开、关闭阅读器时保存。目录摘录已转义，支持从头读、最新一段和指定段落。进度不可用或原段删除时可从头阅读。
- `aliyun-backend/routes/projects-collaboration.js` 的摘要查询在排序分页之前组合查询条件。`aliyun-backend/site-knowledge.js` 的 CORE_GUIDE 和 `aliyun-backend/ai-provider.js` 的 pickMockSiteAssistant 同步网页操作和导出权限。
- `scripts/test-relay-plaza.js` 覆盖账号隔离、状态、用户名/书名组合、非法筛选和分页。`scripts/test-collaboration-room.js` 补充搜索与列表竞态、空态、失败重试和详情保持。`scripts/test-continuation-ui.js` 补充目录、位置恢复、改版式与跨账号隔离。`scripts/test-writing-guide.js` 校验助手回答。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `GET /wf/api/projects?summary=1` 沿用 requireAuth、q、page、limit 和原响应结构。可选 scope 取 all（默认）、open（连载且未领笔）、subscribed（本人追更）、mine（本人发起或已发表续写）。其他值返回 400。仅使用固定 SQL 片段和绑定参数。未改非摘要接口、数据库、权限、安卓客户端或依赖。
- 新增本机键 `wf_reader_position:<userId>:<projectId>`，仅保存 id、segment、paragraph、offset、endId，按 id 恢复，不存正文，不上传，不跨浏览器同步。回到开头清除。原字号和作者标记偏好键不变。浏览器地址仅记作品 ID，不写搜索词。
- `wf.html` 引用 `wf.css?v=25`、`wf.js?v=26`。两处缓存断言均已同步。未更改全站共享资源。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test`、`git diff --check` 通过。Chrome 下分别运行 test-collaboration-room、test-continuation-ui、test-relay-reference、test-life-ui，360px 和 1280px 均通过。样式断点按既有检查收敛至 720px。
- 独立临时 SQLite 和本地 Express + Chrome 实测 69 部作品、跨页查找、追更/取消、手动领笔、保留草稿、续写发表、刷新与横竖屏恢复、管理员按需加载。普通用户和管理员在 320 至 1440px 共 11 种宽度下未检测到横向溢出或脚本异常。以上均为本地验证。
- 以 `0d015e3` 为基准，仅提交本轮文件，排除工作区已有未跟踪内容。随代码提交后先推送 origin/main。首版 `49e9145` 已推送 origin/main 并部署到阿里云，六个运行文件与提交一致，备份在 `/home/tianyang/backups/wf-reader-49e9145.Wxf88iqG`。
- 首轮线上真实账号验证发现，工具栏按钮被 scrollIntoView 居中时会滚动正文。新增断言先在旧布局复现，再把 `.reader-bar` 移到 `#readerShell` 外，使用独立网格行并以正文视口为定位基准。新测试在两种宽度下通过，已重跑全套 npm 检查与 11 宽度浏览器检查。工具栏修订 `494819b` 已先推送 origin/main，随后仅发布 wf.css、wf.js 和 wf.html。
- 阿里云 `39.97.40.93:/var/www/wanderingfiction` 已发布。首版先对六个文件核对基准并备份，用 backup-db.js 在独立目录热备并做 quick_check，再更新后端脚本、重载 wanderingfiction-api，健康检查通过后替换网页资源。最终六个运行文件的 SHA-256 均匹配提交，公网 wf.html、wf.css?v=25、wf.js?v=26 返回 200 并逐字节一致。/health 和 /wf/api/health 均正常，邮箱绑定仍开启，/wf/api/assistant/status 的 pageCount 为 3、knowledgeVersion 为 06e5acc28db8b02e。
- 线上复用了 Chrome 的真实登录状态，未复制凭据。先按唯一标题检索无结果并检查开篇无既有草稿，仅用本轮临时作品验证搜索、四种筛选、切换后保留正文、段评发布与删除、手动领笔、提交第二段并移交、完结、目录跳转。修订后重复自动对齐工具栏按钮、关闭和刷新再打开，仍为第 2 段 72%，首行及 scrollTop 756 均吻合。从头读恢复 0%。测试评论删除后重开为空，确认仅有本人两段、无评论后删除本轮作品，刷新按完整标题回读无匹配，写作统计恢复。无既有作品操作。管理员界面及实际追更变更仅本地验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 搜索及筛选不要重新加载当前正文，也不要把筛选外的详情插入结果。清空只清关键词，空态「查看全部作品」同时重置筛选。收起时仍为七项，展开自动加载其余页并按 ID 去重。
- 进入作品、目录和阅读器不领笔，不请求评论。保留段下及评论弹窗的并发摘要保护。复制和 TXT 入口仍限管理员。进度为本机近似位置，清除网站数据、删除定位段落、修改原文排版可能影响恢复。
- 上线先更新后端并健康检查，再换静态资源和 HTML。不要覆盖既有 .env、运行库或无关修改。
