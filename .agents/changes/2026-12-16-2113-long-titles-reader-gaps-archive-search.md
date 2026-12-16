---
timestamp: "2026-12-16 21:13:11 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "a8a77be"
summary: "长标题不再挤走阅读器、团队、目标和归档控件，续读保留段前位置，归档搜索兼容拼音输入"
files_changed:
  - "life.css"
  - "life.html"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.css"
  - "worldbook.html"
  - "worldbook.js"
---

# 长标题不再挤走阅读器、团队、目标和归档控件，续读保留段前位置，归档搜索兼容拼音输入

## 1. 变更背景与目标 (Why)

触屏浏览器里，合法的 80 字符连续书名把 320px 阅读器内部撑到 580px，关闭按钮完全不可见。120 字符目标把目录撑到 952px，归档长标题和英文段落把页面撑到 1178px。长书名还暴露段前空白续读不准的问题。归档每次输入都替换搜索框，打断中文组词。

## 2. 核心改动定位 (Where & What)

- `wf.css` 中 `#readerMask[open]`、`.reader-bar` 和 `.collaboration-team-layout` 限定网格，`.creator-link`、`.recruitment-pitch` 支持无空格长文本。`life.css` 的 `.goal-nav-list`、`.goal-nav-item` 允许缩窄，原始全名保留在详情。`worldbook.css` 的 `.shell`、`.book-item`、`#whoami` 允许断行。
- `wf.js` 中 `readerLeadHeight`、`readerPosition`、`restorePosition` 单独计算标题区、段落之间及可选作者行相对位置。`worldbook.js` 的 `renderArchiveContent` 保留输入和按钮节点，仅切换卡片可见性，组合输入完成后更新数量、分类按下状态与空提示。
- `scripts/test-site-ui.js` 增加长标题、中文组词和只读归档测试，`test-life-ui.js` 加入 120 字符目标，`test-continuation-ui.js` 验证段间复位，缓存号同步到 `test-relay-plaza.js`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 载入 `wf.css?v=33`、`wf.js?v=37`，`life.html` 更新 `life.css?v=18`，`worldbook.html` 更新 `worldbook.css?v=15`、`worldbook.js?v=16`。
- 现有 `wf_reader_position:<uid>:<pid>` 可选字段 `before` 是下段之前剩余空白的比例，范围大于 0 至 1。向后兼容旧书签，无正文副本。API、SQLite、Cookie、导出及权限不变。原本的归档用途和筛选入口不变，无须更改助手知识。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 隔离 Chrome 触屏模式 15 个状态 × 9 个宽度，40 字符账号、80 字符书名、120 字符目标、26 条事项，页面及可操作控件无横向越界。年度热力图和趋势图保留组件内横滚。320px 时阅读器、目标页及归档页宽回到 320px，关闭按钮右界 308px。相同纸色 360×740 下 21 个位置最大恢复误差从 401px 降至 0。字号、旋转和作者标记通过，读完第 6 段后新增内容直达第 7 段。归档模拟 IME 组词与关键词筛选、TXT 和 JSON 全文下载通过。
- `deployed-aliyun`，代码 `5e1374d` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.uvbsN7FD`。仅更新静态文件，未重启 API。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- Chrome 真实登录，本轮专用 73 字符标题、79 字正文作品实测 320×568，阅读器内外宽均为 320px，关闭按钮右界为 308px。标题区下移 40px，关闭、刷新并从大厅继续阅读后仍为 40px。测试评论删除后回读无评论，删除作品后刷新按全名无结果，写作累计恢复。目标目录和我的历史归档在同宽下均无横溢，确认归档导出控件在场，未检索、导出或修改存量内容。组词与导出内容仅在隔离样本验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 阅读器保留纯正文、账号隔离、管理员复制与导出限制。新续写位置优先级不变。不要用隐藏整页横向溢出掩盖内部弹窗裁切。
- 历史归档只读且只对原作者可见，禁止添加公开入口或恢复写入。过滤显示不可影响复制和导出的全文。
