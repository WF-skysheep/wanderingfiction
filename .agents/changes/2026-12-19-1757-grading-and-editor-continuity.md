---
timestamp: "2026-12-19 17:57:12 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "8d783f5"
summary: "练笔批改不覆盖新稿，等待时可写其他题，返回选题和切回账号时保留位置及选区"
files_changed:
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.html"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-practice.js"
  - "site-notices.js"
  - "wf.html"
  - "worldbook.html"
---

# 练笔批改不覆盖新稿，等待时可写其他题，返回选题和切回账号时保留位置及选区

## 1. 变更背景与目标 (Why)

先提交 A 再打开 B 会把整页锁住，迟到的错误还会串到新题。返回题卡后被报告向下拉走超过 2400px。服务端批改回写时再次保存旧正文，覆盖另一页刚保存的新稿。共用账号遮罩开启后，练笔页并行核对还会清空旧账号的编辑区，部分触屏浏览器重聚焦会把选区折回开头。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/practice.js` 的 `POST /wf/api/practice/prompts/:id/submit` 保留调用 AI 前的草稿写入。`submitTx` 完成时只写成绩、次数、奖励和时间，返回当前草稿与送评时的原稿。
- `practice.js` 的 `submitAttempt`、`grading`、`openPrompt` 和 `renderWorkbench` 按题目区分批改与草稿保存。题卡和档案显示「批改中」，等待时可写其他题，延续单页一次送评。`startRevision` 保留正在修改的正文。`invalidateHistory` 更新已打开的档案并淘汰旧响应。`practice.css` 提高等待文字对比，保存、批改和报告操作至少 44px 高。
- `practice.js` 中 `accountPaused` 检查公共遮罩，暂停重置与定时自动保存。`site-notices.js` 的 `hold`、`resume` 恢复选择范围、方向和框内滚动，仅记录位置。

## 3. 契约与联动影响 (Contracts & Side Effects)

- API 路径、请求与回包字段、评分及发奖规则不变。`attempt.content` 对应送评稿，`session.draftContent` 可以是更新的草稿。无表结构、凭据、浏览器持久化键或 APK 变更。
- `practice.css?v=6`、`practice.js?v=6` 及五页 `site-notices.js?v=entry10` 和冒烟断言同步。`CORE_GUIDE` 补充等待与草稿规则。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 与 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 全部通过。热力图尺寸检查曾偶发失败，独立检查 300 个动画时点复现 Chromium 平移时将 24px 报作 23.99994px。登录和热力图几何检查等待入场结束，尺寸阈值不变。新增用例先重现慢批改覆盖和切换账号清空，再验证回读草稿、评改原稿、选区、档案刷新和跨题保存。
- 本地 Chrome 和 WebKit 真实渲染，独立临时库与测试 AI。验证 320 至 1440px 的切题、返回选题、批改失败、另一页更新、重开原题、档案更新、减少动态和正常动效。切换测试账号后旧页遮罩保留输入，刷新只见新账号，恢复原账号后选区不变、暂停期间零写入、恢复后单次写入。
- **线上部署状态**  `deployed-aliyun`，网站代码 `2ba34c738a` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r8-2ba34c73.S6rCPxqw`。
- 发布前备份 SQLite 并通过 quick_check，重载后服务健康。服务器 12 个文件与 GitHub 提交 SHA-256 一致。五页旧 ETag 命中 200，新 ETag 命中 304。核对 6 个页面地址、22 个资源地址和 4 项服务响应。
- 线上 Chrome、WebKit 打开五个公开页面，320、390、667 宽无横溢或页面错误。练笔分区进入登录后，四种尺寸登录页和注册、找回邮件提醒正常。无非读取请求。
- 应用更新后缺少连接已登录浏览器的工具，线上真实账号批改、跨账号恢复与档案验收仍待补。隔离用例仅用于行为回归，未操作线上账号、草稿、积分或作品。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留服务端同题锁和 409 防重。共用弹窗未确认账号时不得替换旧编辑器。不要在批改完成阶段写入送评旧文，不能依赖焦点恢复自动还原选区。
- 此轮未解决其他页面在写入前已经修改同一份练笔稿的冲突。已在隔离环境复现较旧页面保存或恢复本机暂存覆盖账号稿，下一轮处理版本核对。
