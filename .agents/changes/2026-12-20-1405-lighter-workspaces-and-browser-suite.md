---
timestamp: "2026-12-20 14:05:06 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "447ff61"
summary: "压缩横幅并按登录状态加载工作区，拆分赠礼、消息定位、练笔草稿和流水，统一六组浏览器回归"
files_changed:
  - "index.html"
  - "life.html"
  - "life.js"
  - "package.json"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "site-config.js"
  - "site-notices.js"
  - "site-writing.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "school-of-athens-bg-mobile.webp"
  - "school-of-athens-bg-1366.webp"
  - "scripts/novel-fixture.js"
  - "scripts/test-workspace-features.js"
  - "site-gifts.js"
  - "site-notice-targets.js"
  - "site-practice-drafts.js"
  - "site-practice-ledger.js"
  - "site-workspace.js"
---

# 压缩横幅并按登录状态加载工作区，拆分赠礼、消息定位、练笔草稿和流水，统一六组浏览器回归

## 1. 变更背景与目标 (Why)

第五阶段处理访客冷加载和回归成本。上线前在桌面 Chrome 单独冷开小说、练笔、人生，共用的 JPEG 横幅每次为 406,282 字节，三个登录页实际横幅均约 540 × 464 CSS 像素。练笔、人生的编辑和商城脚本也在登录前执行。将传输优化与关键状态拆分一并验证，保留用户原来的阅读、登录和写作路径。

## 2. 核心改动定位 (Where & What)

- `site-writing.css` 的 `--writing-banner-art` 在支持类型选择的浏览器按 660px 断点择一请求 `school-of-athens-bg-1366.webp`（1366 × 928，167,290 字节）或 `school-of-athens-bg-mobile.webp`（720 × 489，60,860 字节）。从现有背景转换，保留原 JPEG 回退与首页独立封面。
- `site-config.js` 的 `loadScript` 复用同址加载，错误或超时后可重试。`site-workspace.js` 的 `bootstrap` 先核验会话并处理访客或邮箱绑定，再并行加载 `practice.html` 和 `life.html` 的 `data-src`、`data-modules`，脚本仅注册工厂，账号仍匹配后才初始化并开放账号菜单。
- `practice.js` 使用 `site-practice-drafts.js` 的 `planRestore`、`createLocalDrafts`、`bindComparison` 保管稿件并核对版本。`site-practice-ledger.js` 的 `createLedger`、`ledgerQuery`、`nextLedgerPage` 独立维护筛选和游标，拒绝损坏或重复页。
- `wf.js` 的 `bindNovelWorkspace` 登录后一次绑定资料、消息和开篇事件，`getGifts` 并行准备 `site-gifts.js`。`createIntentStore` 和 `createGifts` 管理送礼回执。`site-notices.js` 与小说消息中心共用 `site-notice-targets.js` 的 `targetFor`、`projectLink`、`lineDestination`。
- `package.json` 新增 `npm run test:ui` 及 `npm run test:all`。`scripts/novel-fixture.js` 统一离线小说测试脚本顺序，`scripts/test-workspace-features.js`、`scripts/test-site-ui.js`、`scripts/test-practice-ui.js` 覆盖功能及故障恢复。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 首页、小说、练笔、人生、世界书归档统一 `site-config.js?v=8`、`site-writing.css?v=20261220-light1`、`site-notice-targets.js?v=1` 和 `site-notices.js?v=entry14`。`wf.js?v=73` 按需请求 `site-gifts.js?v=1`。`site-workspace.js?v=1` 读取 `practice.js?v=19` 或 `life.js?v=43`，练笔额外加载 `site-practice-drafts.js?v=1` 及 `site-practice-ledger.js?v=1`。WebP 资源均 `?v=1`。
- 后端、数据库、环境变量、登录回跳白名单、业务入口与助手知识契约沿用上一阶段，无需迁移。保留 `wf_practice_draft_v1`、`wf_practice_recovery_v1`、`wf_pending_gift_v1` 及原 `ifVersion`、`requestId`、`before`、`latestId` 约定。脚本失败重试应重新核验会话，不重复订阅事件。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check` 及 `npm run test:all` 最终通过。语法检查含 73 个 JS 和 2 份行内脚本，功能套件含 7 项独立状态测试，六组浏览器套件覆盖站点、续写、协作室、接力参考、人生和练笔。新增脚本 503 后回到流水、分区多次切换后资料按钮只读一次、赠礼丢回执后重新读取礼物及流水并核对余额等断言。
- Chrome 与 WebKit 用隔离 SQLite 和临时账号检查断网重试、账号菜单与退出、通知第 10/11/21 段及缺失回退、24 种窗口下的练笔和清单，以及 6 种窗口的 65 笔流水。四页共 96 组横幅检查覆盖 1x/2x、JPEG 回退及 660/661px，单次仅一张图。访客不请求练笔、人生与赠礼的业务脚本。脚本下载中退出，练笔和人生均未读业务数据，小说从作品切走后不弹出迟到的赠礼框。另模拟送达和首次核对均丢失回执，刷新后从原编号查回明细，送礼者从 90 到 80，作者收到 5，数据库中仅一份赠礼。
- 本地关闭动画，各引擎、各视口、各入口分别测 5 次首次点击到弹窗出现。赠礼、消息、开篇各组中位数原为 9.9–30ms，新为 9.7–27ms。再对商城与编辑器交替测新旧各 8 次，手机中位数未变慢，桌面 Chrome 商城约 22.5→26.1ms。仅作本地相对比较。
- **线上部署状态**  `deployed-aliyun`，网站代码 `803c7f1186` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r45-803c7f11.gyuYTpxg`。
- 仅发布静态文件和交接记录，20 份文件 SHA-256 一致。测试命令与用例仅推 GitHub，不更改服务器运行依赖、进程或数据库。额外复核原有 `school-of-athens-bg.webp` 摘要不变。公网 6 个页面地址、33 个资源地址、4 个接口均正常，5 个 HTML 用旧 ETag 获取 200，新 ETag 获取 304。
- Chrome 和 WebKit 线上访客桌面、手机模拟与横屏通过，注册、重置密码提示及分区回跳正常，首屏未请求私有工作区的业务脚本。没有可用的线上真实登录，未验收线上登录后读写、实际发信与真实 AI 效果，未写入线上账号、作品或评论。
- 生产 Chrome 各页单独冷开，按同源可见子资源编码字节计，不含 HTML 与跨域 API。桌面 1366 × 768 小说 552,911→312,625，练笔 497,404→223,902，人生 511,318→227,956。手机模拟 390 × 844 依次为 262,174→206,195、206,667→117,472、220,581→121,526。三页共享图像，不能累加为单次节省。首页保留独立封面，因共享逻辑多 1,301 字节和一个脚本请求。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 声明 `site-notice-targets.js` 时要置于 `site-notices.js` 之前。工作区入口依赖 `site-config.js` 的 `loadScript`。发布清单必须包括动态脚本与 CSS 图像，先放依赖文件再替换 HTML。阿里云有一个未纳入 Git 的旧文件 `school-of-athens-bg.webp`，本次保留原文件，桌面背景使用带宽度的独立名称。
- `bindCommunityActions(root)` 负责列表项，`bindAccountDialogs()` 只绑定一次。保留调用次数断言，避免重复绑定导致一次点击发送多次请求。
- 旧回执不得清除其他窗口的稿件或新赠礼。不要在等待脚本期间提前开放未绑定的账号操作。移动端为模拟视口，真实发信和真实 AI 效果不在本地测试范围。
