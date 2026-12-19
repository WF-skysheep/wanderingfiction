---
timestamp: "2026-12-19 18:29:36 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "8a0d461"
summary: "积分栏滚动将到顶时切换分区保持对齐，避免浏览器在转屏后跟随入场内容"
files_changed:
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/smoke-test.js"
  - "scripts/test-life-ui.js"
---

# 积分栏滚动将到顶时切换分区保持对齐，避免浏览器在转屏后跟随入场内容

## 1. 变更背景与目标 (Why)

上轮全站回归发现，从页首积分入口平滑滚动到商店，快到顶时马上用方向键进入复盘并调整视口，个别浏览器会停在错误位置。首次复盘断言同时检查横溢和分区位置，独立帧采样确认是分区位置问题。

## 2. 核心改动定位 (Where & What)

- `life.js` 的 `handleAction` 中 `switch-tab` 分支让即将对齐的 1px 尾段与已吸顶采用同一处理。新分区就位时结束旧的平滑滚动。
- `life.css` 的 `.tabs:focus-within ~ .tab-panel` 只在焦点位于分区栏时排除面板的浏览器滚动锚定，避免下方动画与定位相互影响。
- `scripts/test-life-ui.js` 在切换后、改变窗口前也验收位置，横向溢出与吸顶分开报告实测差值。`scripts/smoke-test.js` 更新资源断言。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html` 引用 `life.js?v=33` 和 `life.css?v=27`。保持 `site-tabs.js?v=3`、全站动效、减少动态效果偏好与分区 DOM 契约。
- 没有新入口或业务流程变化，`CORE_GUIDE` 无需改动。没有 API、账号、存储、数据库、服务端或 APK 变化。

## 4. 验证与发布状态 (Verification & Deploy)

- 独立 SQLite 与临时用户，支线目标分值 100000 和 1，360×850 页首积分快捷入口、方向键切入复盘、立刻切到 320×568。改前 Chromium 24 次中 1 次、WebKit 24 次中 5 次持续偏位，均无横溢。逐帧确认有一类发生在分区起点还差 1px 时。候选修复组合两引擎各 36 次，再追加 40、65 次均通过。仓库最终版本两引擎各 42 次均在 1px 内。
- 两引擎各验证正常与减少动效、人生与练笔工坊两个页面的分区起点和阅读中位置，覆盖 320–1280px 的 12 次宽高变化。主线和积分入口在用户主动滚动或切焦点后不夺回页面。git diff --check、npm run check、npm test、site-ui、continuation-ui、collaboration-room、relay-reference、life-ui 与 practice-ui 通过。
- **线上部署状态**  `deployed-aliyun`，网站代码 `df36f224bc` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r11-df36f224.kSosqLIE`。
- 发布前后服务器文件 SHA256、正式站 6 个入口、22 个资源 URL 与 Git 相符。人生页 HTML 体积相同，旧 ETag 正确返回 200，新 ETag 返回 304。服务健康、认证配置和助手可用性正常，未重启后端。
- Chromium 与 WebKit 线上只读检查五页，320/390 竖屏和 667 横屏无溢出、脚本或资源错误，另复核注册、找回中的邮箱提醒。无可用已登录生产浏览器，真实账号的积分跳转与复盘未验收。未改动线上账户、清单或积分。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不放宽 1px 位置断言，不能依靠等待动画结束修正吸顶。保留 `showSectionStart` 在从页首跳转时的平滑滚动和中断条件。不要全站禁用浏览器滚动锚定，尤其需要保留输入区的正常行为。
