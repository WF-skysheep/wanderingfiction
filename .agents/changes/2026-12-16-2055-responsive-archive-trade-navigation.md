---
timestamp: "2026-12-16 20:55:10 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "0e0f9f0"
summary: "修复独立模拟盘及简报导航溢出和对比度，提高主站页脚可点范围，压缩窄屏只读归档空白"
files_changed:
  - "index.html"
  - "life.html"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "site-writing.css"
  - "trade/index.html"
  - "trade/reports.css"
  - "trade/reports.html"
  - "trade/trade.css"
  - "wf.html"
  - "worldbook.css"
  - "worldbook.html"
---

# 修复独立模拟盘及简报导航溢出和对比度，提高主站页脚可点范围，压缩窄屏只读归档空白

## 1. 变更背景与目标 (Why)

从访客和窄屏用户视角检查入口。模拟盘 320、360 以及部分横屏与平板宽度下刷新、简报入口越界，简报页 660 及以下返回链接被挤出。归档页多重内边距占据首屏，主站页尾链接在大屏也较难点中。

## 2. 核心改动定位 (Where & What)

- `trade/trade.css` 的 `.topbar-inner`、`.reports-header`、`.market-status` 用网格区分侧栏与标题、切换与行情。660 以下状态和时间叠放。修正品牌及次要文字对比度，`trade/index.html`、`trade/reports.html` 的链接优先朗读可见名称。
- `trade/reports.css` 移除旧的强制单行。`site-writing.css` 的 `.site-footer-links a` 统一至少 44px 高，`worldbook.css` 的 `.wrap`、`.auth-gate` 减少重复留白。
- `scripts/test-site-ui.js` 仅加载这两个静态页的 HTML 与样式，对 8 种宽度逐个验证顶栏可点、无互相遮挡及横溢。`scripts/test-relay-reference.js` 同步版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 主站四页 `site-writing.css?v=20261216-touch1`，归档 `worldbook.css?v=14`。独立两页 `trade.css?v=7`、简报 `reports.css?v=4`，共享 `site-tokens.css?v=20261216-paper1`、`site-ui.css?v=20261216-header1`。脚本未改。
- 不改交易逻辑、接口、数据库、存储、Cookie、登录或助手知识。原有入口及用途不变。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 隔离 Chrome 覆盖 9 个页面状态、13 个宽度，共 117 组视口，含纸色与横屏，控件越界、过小和按钮文字横向裁切均未再检出。360 和 1440 下对这 9 个状态的 axe WCAG A/AA 检查未报告违规。旧 paca 入口仍转至清单，主站未加交易链接。外部行情使用隔离错误响应，无业务写入。
- `deployed-aliyun`，代码 `cbe54f0` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.CYDYUCeb`。仅更新静态文件，未重启 API。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 正式站额外核对独立入口、两页 HTML、两份样式与两份脚本共 7 个公开地址，全部与 Git 一致。Chrome 真实登录，从“我的历史归档”页尾进入今日清单，再从页尾进入写作大厅并回首页。320 宽归档和清单及 768 宽清单均无横溢，页尾链接高 44px。只读核验，没有操作任何存量作品、评论、归档或模拟交易。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留模拟盘独立地址与两页 `noindex, nofollow`，禁止在首页及全站导航引入它。勿将主站通用导航样式套到模拟盘。
- 归档仅向创建者保留只读能力，样式修复不可重新暴露已下线的创建或编辑操作。
