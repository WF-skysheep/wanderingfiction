---
timestamp: "2026-12-05 19:21:50 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "世界书按访问身份打开书架，优化手机选书、总览编辑和分类阅读"
files_changed:
  - "worldbook.html"
  - "worldbook.css"
  - "worldbook.js"
  - "aliyun-backend/site-knowledge.js"
---

# 世界书书架与编辑界面

## 1. 变更背景与目标 (Why)

公开列表原先占据个人编辑器上方空间，窄屏用户每次选书都要经过列表。此次将阅读与个人创作设为两个可直接访问的视图，并降低低频操作的视觉权重。

## 2. 核心改动定位 (Where & What)

- `syncShelfView` 根据显式链接和登录状态选择当前书架。桌面显示侧栏，窄屏用 `#shelfToggle` 展开书目，选定后返回书名。
- 总览按基本信息和背景设定分组。`#saveStatus` 提示未保存的修改，`#bookToolsToggle` 提供导出和删除。编辑标签支持方向键及 Home、End。
- `loadWorldbookDetail` 忽略过期的详情请求。切换作品后重置条目、AI 草稿和当前标签。新建条目在表单内更改分类时保留输入。
- `syncPublicReader` 用分类及条数组织公开条目；书名与关闭按钮留在阅读弹窗顶部。

## 3. 契约与联动影响 (Contracts & Side Effects)

沿用原有世界书接口、权限、数据结构和分页参数。`#publicLibrary` 和 `?book=…` 仍可直接访问，个人书架入口为 `#myWorldbooks`。CSS、JS 在 HTML 中的缓存号均更新为 v2。已同步 CORE_GUIDE 中的书架入口与导出路径。

## 4. 验证与发布状态 (Verification & Deploy)

- npm test、npm run check、git diff --check 通过。独立 Chromium 在 360px 和 1280px 连接本地测试数据库，验证登录态切换、新建保存、分类修改保留输入、公开搜索与分类阅读、菜单收放、删除及页面宽度。
- 四个文件已部署到阿里云，远程 SHA-256 与本地相符，两份 v2 静态资源已从公网核对。已重载 wanderingfiction-api。原文件备份在服务器 ~/wf-worldbook-ui.BTaC0V/original/。
- 使用浏览器中真实登录的账号，仅新建本轮专用临时世界书，保存后刷新确认世界前提持久化。删除后刷新并用完整书名检索，确认零匹配，且可进入公开书库。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

显式公开链接优先于登录状态。切换书架只调整可见性，应保持尚未提交的表单。条目列表的分类筛选和表单中的目标分类是两个不同操作。发布前需再次核对当前线上散列，避免覆盖其他发布。
