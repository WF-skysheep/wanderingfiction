---
timestamp: "2026-12-18 14:22:10 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "5bdd734"
summary: "修复人生进度条与练笔工坊切换分区、横竖屏时的吸顶跳动，避免旧响应抢回焦点"
files_changed:
  - ".agents/changes/2026-12-18-0124-sitewide-fluid-motion.md"
  - "life.css"
  - "life.html"
  - "life.js"
  - "practice.css"
  - "practice.html"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-site-ui.js"
  - "site-tabs.js"
---

# 修复人生进度条与练笔工坊切换分区、横竖屏时的吸顶跳动，避免旧响应抢回焦点

## 1. 变更背景与目标 (Why)

续接 `5bdd734` 上线后的验收。练笔工坊从长题面切换至空档案时，内容暂时变矮，浏览器将滚动位置限制到页尾，数据加载后跟随页脚再次移动。人生进度条切换到复盘和生命商店时有同类问题。另外，在主容器入场未结束时操作，`#tabBar` 随祖先位移，360px 下点击后 25ms 仍偏离顶部约 1.23px。键盘切到商店后立即返回，旧请求完成还会重新聚焦商店标签。首轮发布后在正式站复测，正好停在分区起点转屏，横幅高度因换行而变化，浏览器保留的旧滚动值可能让导航下移 36px，或让首行被导航遮挡。

## 2. 核心改动定位 (Where & What)

- `life.css` 和 `practice.css` 将各自 `.wrap` 的 `--wf-page-rise` 设为 0px。主区域保留渐显，横幅、分区与弹窗保持原入场，不移动吸顶栏的祖先。`#lifeApp` 和 `#practiceApp` 以 `100vh` 兜底，使用 `100dvh` 最小高度和 `align-content: start` 为数据切换预留视口。
- `life.js` 的 `renderTabs` 仅在原焦点位于导航时同步恢复选中项焦点，使用 `preventScroll`。`#tabBar` 的键盘处理移除异步结束时的二次聚焦，避免旧请求覆盖用户最新操作。
- `scripts/test-site-ui.js` 验证进入复盘的首帧、25ms 以及数据与动效完成后的布局。`scripts/test-life-ui.js` 暂停商店响应，按 End、Home，并将焦点移到日期框，释放响应后检查选中状态、焦点和滚动位置。`scripts/test-practice-ui.js` 验证档案加载前后都保持吸顶。
- `site-tabs.js` 只由这两个页面加载。`ResizeObserver` 从 `#tabBar` 的父容器量取文档坐标，宽度变化且原滚动位置距起点不超过 1px 时，校正新起点。跳过正在编辑、弹窗、页首、读到中途和纯高度变化。原有练笔题面定位逻辑独立保留。
- 已对照服务器文件、首发日志和备份，补齐上次动效发布记录 `2026-12-18-0124-sitewide-fluid-motion.md` 以及索引的实际发布状态。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite** 无变化。未改变本地存储、登录、权限、计分、Android 或服务端逻辑。
- **缓存联动** `life.html` 使用 `life.css?v=23` 和 `life.js?v=29`。`practice.html` 使用 `practice.css?v=3`。两页新增 `site-tabs.js?v=1`。公共 `site-motion.css?v=20261218-flow1` 与 `practice.js?v=2` 保持原版本。
- **全站 AI 助手知识库** 入口和业务流程不变，无需修改 `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE`。

## 4. 验证与发布状态 (Verification & Deploy)

- **复现与回归** 原站点浏览器用例在修复前失败。新增键盘慢响应测试在改 JS 前的 360px、1280px 均失败，修复后通过。`git diff --check`、`npm run check`、`npm test` 及 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 六组浏览器回归通过，life-ui 含 40 个通过场景。
- **隔离浏览器** Chromium、WebKit 两种引擎分别测 9 组设置 × 2 页，包括 320–1280px、横竖屏、940/941 断点、减少动态效果、快速切换和延迟响应。转屏修复前后分别采样 1516 次和 1519 次，吸顶位置距顶最大偏差 0.469px，无横向溢出。另测档案、商城、流水迟到，生命四分区切换及平板、手机转屏。移动设备使用浏览器模拟。
- **转屏回归** `test-site-ui.js` 和 `test-practice-ui.js` 新增的两项转屏用例在修复前均失败，修复后两项均通过。Chromium、WebKit 复盘和练笔档案转屏、未滚动及向下阅读共 40 项检查，修复前 19 项失败，修复后均通过。最大偏差小于 1px。
- **Git 状态** 基准 `5bdd734`，按项目约定先推送 `origin/main` 后部署。
- **线上部署状态** 首轮 `544d422` 已推送并发布，备份 `/home/tianyang/backups/wf-sticky-patch-544d4222.KXFrInZO`。正式登录验收了清单、复盘、练笔及档案。转屏补丁 `b03d372` 已推送并发布至 `39.97.40.93:/var/www/wanderingfiction`，备份 `/home/tianyang/backups/wf-sticky-turn-b03d3724.9qCqIeoq`。已核验远端文件 SHA-256、正式域名 10 个 HTML 响应、23 个静态资源和 4 个健康及配置接口。两页普通和压缩响应均已验证旧版 ETag 获取 200 新正文，新版再次请求返回 304。
- **正式站登录验收** 登录态 Chrome 普通刷新，两页均读到 `site-tabs.js?v=1`。从今日练笔题面点档案并切换 390 → 320 → 844 → 390px，导航顶端为 0px，档案距导航底边 15.75–15.98px。切换流水、商城和练笔通过。清单进度到复盘，360 → 667 → 360 → 844 → 360px，导航距顶 0–0.22px，方向键往返商店与复盘焦点正确。复盘阅读中途在 360 → 667 → 360px 切换，滚动值均保持 964px。未产生横向溢出。浏览器模拟尺寸，未使用手机真机。验收范围只涉及这两页的导航，未提交练笔、变更清单或操作作品、评论。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 吸顶页面不对主容器添加纵向位移。切换时保留足够高度，避免内容短暂塌陷。不得用延迟点击、等待动画结束或放宽 1px 上限来规避回归。
- 数据响应不得重新抢焦点，不重置用户当前输入。额外关注从长分区切换、慢请求期间再次切换、横竖屏和键盘导航。
- 用 tarfile 发送静态资源时设置 `entry.mtime` 为真实提交时间。默认零值会让同长度 HTML 误命中旧 ETag。已将前两次发布清单中哈希匹配的 15 项静态文件的零时间校正为相应提交时间，保留原时间记录 `mtime-previous.json`。旧标签返回 200，新标签复查 304。
- 测试脚本仅入库。线上只更新指定静态文件及受保护的交接文档，保留其他改动。
