---
timestamp: "2026-12-29 22:06:07 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "5d5ad1b"
summary: "抬高编辑精选页的小红书活动说明和续写按钮，短屏保持首屏可见"
files_changed:
  - "edition.css"
  - "index.html"
  - "scripts/smoke-test.js"
  - "scripts/test-site-ui.js"
---

# 抬高编辑精选页的小红书活动说明和续写按钮，短屏保持首屏可见

## 1. 变更背景与目标 (Why)

用户希望小红书活动栏靠近作品。在 1200 × 707 的线上窗口，原先续写按钮距底边仅 9 像素。将活动说明、操作按钮和同栏翻页控件一起上移，保持编辑精选原有图文、署名和阅读链接。

## 2. 核心改动定位 (Where & What)

- `edition.css` 的 `.edition:has(#joinRelay[href])` 仅在活动入口有效时使用 90svh 最小高度，配合弹性居中分配留白，正文较长时仍能撑高。桌面插图宽度上限由 62svh 变为 58svh，下调较矮单栏窗口的 `#print .frame` 高度上限，保证题注、署名与活动栏分开。
- `index.html` 和 `scripts/smoke-test.js` 同步样式版本。`scripts/test-site-ui.js` 增加 1200 × 707 检查，验证活动区与署名和图注不重叠，并检查常规屏幕的底部留白。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 缓存号为 `edition.css?v=6`。保留 `edition.js?v=9` 中的 `showRelay` 显隐、文案和跳转。无活动时布局不变。主页、公开阅读、登录、API、数据、存储与授权均未变动。未改栏目和导航，`site-knowledge.js` 的 `CORE_GUIDE` 无需调整。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、`node scripts/test-site-ui.js` 通过。本地用线上首期数据测量新版与 v5，覆盖 245 组宽高组合。另对 28 种常用尺寸分别测试空笔、有人在写、仅开篇公开三种状态，包含多篇翻页。活动区均位于署名与图注之后，按钮完整可见且高度至少 44 像素。
- 以 `5d5ad1b` 为基准，`0d3deb1` 已推送并核对 GitHub main。仅原子替换阿里云 `39.97.40.93:/var/www/wanderingfiction` 下的 edition.css 和 index.html，状态为 `deployed-aliyun`。服务器 `~/wf-releases/wf-20261229-0d3deb1/backup/site-before.tgz` 保留前版两个文件，114 项文件清单、首页、index.html 和新版样式公网散列均通过。
- Chrome 线上 1200 × 707 窗口的活动文字顶部由 625 移至 554 像素，按钮底部留白由 9 增至 80 像素。线上 390 × 844、320 × 568 和 1280 × 720 下按钮底部留白分别为 100、45、82 像素。纯公开页布局，不涉及账号写入或生产作品操作。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留首期有人执笔时的详情入口，图文链接保持免登录阅读，进入作品不自动领笔。不要将活动区固定到屏幕边缘或用负偏移覆盖图文。普通精选不套用活动页的布局。
