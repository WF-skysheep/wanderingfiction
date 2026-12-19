---
timestamp: "2026-12-19 16:18:09 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "e8ceecf"
summary: "开篇创建结果未确认时保留原提交编号，切换方式、撤销和刷新重试不重复发稿"
files_changed:
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.html"
  - "wf.js"
---

# 开篇创建结果未确认时保留原提交编号，切换方式、撤销和刷新重试不重复发稿

## 1. 变更背景与目标 (Why)

用隔离账号模拟开篇已落库但发布响应和随后核对请求均中断。原页面在切换手写和 AI 辅助、输入法重复输入、修改后撤销时把待确认记录替换为普通草稿。重试生成了新编号，未同步的开篇变成两部作品，已同步过的开篇则可能出现草稿冲突。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `rememberOpeningRetry` 和 `openingRetryId` 在当前账号编辑期间记录尚未确认的提交。书名和正文按服务端 `POST /wf/api/projects` 的规则去掉首尾空白后比对。`sameOpening` 仍逐字判断草稿差异。
- `retainOpeningSubmission` 让 `scheduleOpeningDraft` 和 `publishOpening` 沿用相同的本机保稿逻辑。`syncOpeningDraft` 每轮写入前检查提交状态，若用户撤销回原稿，过期的同步结果不会再把它作为待发草稿上传。
- `restoreOpeningDraft` 读取已有的 `publishId`。确认成功或明确解决草稿冲突后解除关联。`syncCreateButton` 只对待确认的原稿显示“重试创建”，实质修改后恢复原创建操作。
- `scripts/test-site-ui.js` 在本地注入发布响应及核对失败，验证回到正确作品、主动创建同名同文新作、另一设备新稿保留和刷新重开。`scripts/test-continuation-ui.js`、`scripts/test-relay-plaza.js` 联动核验脚本版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 更新 `wf.js?v=48` 至 `wf.js?v=49`。本次独立发布保留线上 `wf.css?v=41`，主分支的待发布页面保留 `wf.css?v=42`。
- 沿用原有 `requestId`、`ifVersion` 和账号范围内的 `wf_opening_draft_<userId>` 记录。没有新增本机存储字段、数据库或 API 变更，没有更改安卓端。重试仍由用户主动触发。
- `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 已说明创建未确认可原样重试并找回作品，本次修复其既有行为，不增加入口或改变核心流程。

## 4. 验证与发布状态 (Verification & Deploy)

- 原版浏览器回归在重试后检测到重复项目。修复后 `git diff --check`、`npm run check`、`npm test` 及 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 六组独立浏览器回归通过。
- 隔离 SQLite、真实本地路由和 Chromium、WebKit 各 20 个案例通过。覆盖 320、390、667、1280px，投稿前失败、确认失败、手写、预填 AI 稿、切换模式、撤销、重大修改、刷新、远端新稿和迟到的自动保存。移动尺寸为浏览器模拟。故障注入只在本机运行。
- `codex/opening-retry-1219` 基于已核验的线上版本 `e8ceecf`，只部署 `wf.js`、`wf.html` 和本次交接。主分支另有 `cb4f2c8` 与 `f989c08` 的未上线改动，不能覆盖到线上。
- **线上部署状态** `deployed-aliyun`。代码 `6de07dd` 已先推送 GitHub 并复核远程分支，再更新 `39.97.40.93:/var/www/wanderingfiction`。部署前后复核 SHA-256，备份在 `/home/tianyang/backups/wf-opening-release-6de07dd4.r9YYCJgj`。公网页面及 12 个脚本和样式逐字节一致，普通和压缩请求下旧 ETag 返回 200 新正文、新 ETag 返回 304。健康检查、登录配置和助手状态正常。
- **正式登录验收** Chrome 已加载 `wf.js?v=49` 和线上 `wf.css?v=41`。核对无同名项目、无原稿后，以本轮临时开篇切换手写与 AI 辅助，核实内容保留并同步账号，成功创建一部作品、发表一条评论。删除评论后重新打开评论区确认空白，核对只有本轮正文、1 位作者、无追更后删除临时作品。刷新按完整书名重搜无结果，未残留测试开篇。未触碰既有作品，线上没有模拟断网。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 作品标题和开篇相同不代表同一次发布。只能在尚未确认的操作内复用编号，不能跨账号或把已经确认的同名新作合并。切勿用宽松的作品比较代替草稿冲突检查。
- 线上页面与主分支当前样式版本不同。下次整站发布需保留本次脚本缓存号和回归，核对生产文件后再合并发布范围。不要将时间戳为零的 HTML 发布到线上。
