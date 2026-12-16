---
timestamp: "2026-12-16 19:09:21 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "0f7e7c4"
summary: "修复手机作品直链定位，项目大厅一键续读最近作品，读至末尾后可直接从第一段新续写开始"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 修复手机作品直链定位，项目大厅一键续读最近作品，读至末尾后可直接从第一段新续写开始

## 1. 变更背景与目标 (Why)

360×780 下直链载入长篇后详情在首屏下方 1031px，重新进大厅还会打开排序第一本。只恢复书内位置仍需用户自己记住书名。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `bootstrap`、`focusProjectPanel` 处理直链和手机列表点击。无直链时取 `lastReadId`，`loadProjectDetail` 遇最近阅读 404 清理并回退，其他加载失败可重试。
- `saveReaderPosition`、`savedPosition` 分开处理读到末尾与普通段内停留。`renderRecentRead` 填充 `wf.html` / `wf.css` 的 `#resumeRead`，`#clearRecentRead` 单独移除入口。
- `scripts/test-site-ui.js`、`test-continuation-ui.js` 覆盖真实本地登录、长篇、读到末尾新增两段、清除及账号隔离。`test-relay-plaza.js` 同步版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 使用 `wf.js?v=28` 与 `wf.css?v=27`。`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 与 `ai-provider.js` 的模拟答复同步。
- 浏览器新增 `wf_reader_last:<uid>`，只存作品编号。保留 `wf_reader_position:<uid>:<pid>`，无新增正文副本。API、SQLite、Cookie、环境配置未变。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 80 部作品实测首屏仍 4 个请求，手机长篇距顶部 10px，续读第 4 段、旧书追加第 7 段和删除后回退通过。320–1280px 无水平溢出，320/1280 双主题 axe 扫描无报告。
- `deployed-aliyun`，代码 `79663b7` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.Hr0VqAom`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 线上真实登录，专属临时作品 45 行 171 字，30% 位置返回首页后从大厅恢复 30%。测试评论发布、删除、重开为空，删除本轮作品后刷新搜索为零，入口消失，累计恢复 2,751 字。无其他作品写操作。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- `?project=` 优先级始终高于最近阅读。不要因列表分页、临时网络错误或切换筛选擦除进度，也不要在阅读时额外拉取全文。保持正文沉浸、管理员导出限制与用户主动滚动。
