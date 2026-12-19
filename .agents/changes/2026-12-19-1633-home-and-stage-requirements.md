---
timestamp: "2026-12-19 16:33:52 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "159c044"
summary: "补齐首页排版与窄横屏入口，阶段目标展示和领取共用直接子项判定，减少写事务查询"
files_changed:
  - "aliyun-backend/routes/life.js"
  - "home.css"
  - "index.html"
  - "scripts/smoke-test.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-site-ui.js"
---

# 补齐首页排版与窄横屏入口，阶段目标展示和领取共用直接子项判定，减少写事务查询

## 1. 变更背景与目标 (Why)

首页早前抽离样式后，部分基础标题、入口与装饰依赖的样式缺失，窄横屏可用高度也偏小。阶段目标先前修复了只含每日重复时可领取的问题，但在写事务中为校验一次领取重建了整棵树与积分汇总。本轮复核两项已推送待上线的网站改动，使展示与写入共享一套判定。

## 2. 核心改动定位 (Where & What)

- `home.css` 的 `.banner-copy h1`、`.home-button`、`.entry-arrow` 恢复标题与强调色、分隔线、键盘/触屏反馈，收紧低高度横屏，保留减少动态偏好。`index.html` 补齐练笔入口元信息。
- `aliyun-backend/routes/life.js` 的 `childRequirements(kids)` 供 `buildTree` 与 `POST /wf/api/life/nodes/:id/complete` 复用。仅在当前账户、目标直接子项范围取四列，不重复汇总全树或读取积分流水。
- `scripts/test-life-progress.js` 覆盖仅有多个日常、嵌套阶段等待、空阶段手动完成、再领取。`scripts/test-site-ui.js` 和 `scripts/smoke-test.js` 覆盖首页层级、窄横屏及资源引用。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 合并验收 `cb4f2c8`、`f989c08` 等已提交未发的网站部分。仅含每日重复时 `repeatOnly` 为真，领取返回 409。空阶段或混合子项沿用原规则。无数据库迁移、存储键或账户变更。
- 首页 `home.css?v=4`，配合两张自适应 JPG。沿用 `life.css?v=24`、`life.js?v=30`、`practice.css?v=4`、`wf.css?v=42` 和开篇重试修复 `wf.js?v=49`。`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 已随阶段目标修复同步。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test`、站点、续写、协作、接力参考、人生、练笔六套浏览器回归通过。Chrome 和 WebKit 检查首页 320px 至 1280px、横竖屏与纸色，WebKit 四页共 32 种窗口/页面组合无横向溢出。
- **线上部署状态**  `deployed-aliyun`，网站代码 `92be25708e` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r1-92be2570.oMI85FvG`。
- 发布前完成 SQLite 在线备份和 quick_check。17 个文件 SHA256 回读一致。10 个网页 URL 与 26 个资源 URL 逐字节核验，四页旧 ETag 返回 200、新 ETag 返回 304，四项服务检查正常。
- Chrome 实际登录，从首页分别进入今日清单、目标、今日练笔和书架。390px 无横向溢出，568×320 三个入口完全可见。未动真实作品、评论、目标和积分。领取写操作仅在隔离库实测。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 每日事项依然可以当日打卡，不能拿每日打卡替代一次性阶段的完成条件。仅对自己的直接子项判定，禁止把所有后代计入。
- Android Java 改动保留在仓库，本轮不发布 APK。线上只读检查真实账户页面，领取等会改动真实积分的场景用隔离数据库验收。
