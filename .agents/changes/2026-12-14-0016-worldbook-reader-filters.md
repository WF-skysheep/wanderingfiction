---
timestamp: "2026-12-14 00:16:13 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "d75abe0"
summary: "公开世界书支持书内搜索与分类筛选、清空搜索恢复列表、原页重试及切换书架刷新计数"
files_changed:
  - "worldbook.html"
  - "worldbook.js"
  - "worldbook.css"
---

# 公开世界书设定检索与书架刷新

## 1. 变更背景与目标 (Why)

长书难以定位条目。清空书架搜索后旧结果仍保留，切回公开书架时条目数也会过期，分页失败只能从头搜索。

## 2. 核心改动定位 (Where & What)

- worldbook.js 的 syncPublicReader 渲染后调用 bindReaderFilters，按条目可见文本和分类组合过滤，更新分组计数。重置后恢复上下文。
- syncShelfView 在进入公开书架时刷新当前页，#publicSearch 清空时回第一页，loadPublicWorldbooks 失败时可重试原页。
- worldbook.css 的 .reader-filters 采用两列布局。

## 3. 契约与联动影响 (Contracts & Side Effects)

worldbook.html 引用 worldbook.js?v=10 和 worldbook.css?v=11。无接口、存储、权限或数据库变化。书架入口及编辑流程不变，未改 CORE_GUIDE。

## 4. 验证与发布状态 (Verification & Deploy)

90e98bc、c7374e2 均先推送后部署至 39.97.40.93:/var/www/wanderingfiction，公网文件已比对。备份 ~/wf-reader.98byQoWc/original/。
独立发布副本 npm run check、npm test、代码 diff --check 通过。原工作区含未发布 life 改动，test-life-progress.js 第 332 行支线预期 40 实得 42，未纳入发布。
线上真实账号临时书验证标题、正文、关键词、分类交叉无匹配、重置、清空书架搜索，第二次部署确认切换后计数从 2 到 3。临时书及设定已删除，完整书名检索无匹配。未在生产制造分页故障。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

保留 publicListRequest 对过期响应的保护，阅读弹窗关闭时避免重刷列表影响焦点。筛选仅作用于本书设定，正文与关键词继续转义。不要混入本地人生进度条改动。
