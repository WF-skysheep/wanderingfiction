---
timestamp: "2026-12-17 22:01:54 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "7dc3bc2"
summary: "沉浸阅读目录支持查找正文和直达段号，定位到准确字句，按需展开大量匹配"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 沉浸阅读目录支持查找正文和直达段号，定位到准确字句，按需展开大量匹配

## 1. 变更背景与目标 (Why)

在 320×568 手机上，240 段作品的目录需滚动约 40 屏，同一词出现三次但前 90 字摘录只显示一处，读者回找长段落中间一句话困难。

## 2. 核心改动定位 (Where & What)

- `wf.html` 在 `#readerToc` 内嵌 `#readerSearch`、清空和展开结果。`wf.css` 复用大厅搜索样式，限制弹窗和匹配行宽度，小高度紧凑布局，结果数量变化时保持搜索框位置。
- `wf.js` 的 `showReaderContents` 处理中文输入法、大小写、全角段号与键盘。`findInReader/appendReaderMatches` 逐处处理已渲染的正文，分批追加 40 项。`jumpInReader` 用 Range 定位匹配，重开目录保留搜索和选择，退出阅读清空。
- `scripts/test-continuation-ui.js` 增加字面匹配、翻页和复位用例，`test-relay-plaza.js` 校验版本，`aliyun-backend/site-knowledge.js` 与 `ai-provider.js` 同步用法。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 更新 `wf.js?v=45`、`wf.css?v=38`。仅在当前书内按自然段逐字查找，不跨换行。段号支持 `第 18 段` 等形式，单独数字优先跳到存在的段号。匹配词和结果不写入存储或网络。保持既有阅读锚点、导出限制和数据结构。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组独立 Chrome 测试通过。
- 320–1440 像素七组宽高。240 段同词三处全部找到，第一条定位到第 173 段中间，标记位于竖屏 y=211。重复词超过 500 处，点第 46 条后重开目录仍显示已展开的 80 项，搜索框始终在 y=65。空结果、全角数字、中英文、表情、HTML 字面量、标点、中文输入法、Enter、Esc、切换作品及无额外请求均验证通过。
- `committed-local`。先推送 GitHub，再部署阿里云并验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保持工具栏克制，查找在目录内。正文完整且按阅读器实际段落定位，禁止把输入当正则或 HTML 直接插入。避免常见单字搜索一次渲染所有结果，不额外读取评论。
