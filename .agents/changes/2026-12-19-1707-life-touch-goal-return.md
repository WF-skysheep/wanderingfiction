---
timestamp: "2026-12-19 17:07:51 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "a31f5d9"
summary: "优化人生进度条横屏与触控，修复长目录、复盘、商店跳转错位和焦点丢失"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/smoke-test.js"
  - "scripts/test-life-ui.js"
---

# 优化人生进度条横屏与触控，修复长目录、复盘、商店跳转错位和焦点丢失

## 1. 变更背景与目标 (Why)

小屏横放时清单与日期挤出首屏，平板主线按钮和快捷控件点击区域偏小。长目录进入详情后曾直接停在标题上方数百像素的位置，返回目录又要重找目标。分区响应重复构建所有按钮也会打断用户刚选择的焦点。

## 2. 核心改动定位 (Where & What)

- `life.css` 的 `.life-ready`、`.day-toolbar`、`.quick-add-form`、`.day-check`、`.task-check` 及主线容器查询调整平板、横屏布局与触控边缘。
- `life.js` 中 `renderWallet` 使用原生主线按钮，`showSectionStart` 和 `selectGoal` 统一目标、复盘及积分跳转。`renderTabs` 复用四个分区按钮。`handleAction` 的 `mobile-goal-nav` 恢复可见条目。`toggleRowActions` 和 Escape 管理行操作，`openPicker` 记录显式弹窗来源。
- `life.html#goalDetail` 可接收程序焦点。`scripts/test-life-ui.js` 与 `scripts/smoke-test.js` 保护触控、视口、滚动、焦点与缓存版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html` 同步 `life.css?v=25`、`life.js?v=31`，公共导航和动效资源不变。`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 同步主线、积分和目录返回说明。
- 无 API、数据库、浏览器存储、积分、任务状态与登录协议变更。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 和 `site-ui`、`continuation-ui`、`collaboration-room`、`relay-reference`、`life-ui`、`practice-ui` 六组浏览器脚本通过。独立账户与隔离 SQLite 覆盖改期、积分、挑选、复盘及多次请求。
- 本地 Chrome、WebKit 各 7 种视口验证主线、商店、长目录、返回焦点及标题可见，另各 10 种尺寸检查触控边缘、六位数积分、长标题、日期切换及 Escape，覆盖 DPR 1 和 2。两种内核各 4 种视口确认主动滚动和焦点转移可中止待执行的平滑跳转。
- **线上部署状态**  `deployed-aliyun`，网站代码 `b94713d69d` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r3-b94713d6.yjMMdG24`。
- 发布前后文件 SHA-256 一致，SQLite 备份和 quick_check 通过。PM2 重载后健康，线上 5 个页面入口和 20 个资源验证一致。life.html 旧 ETag 返回 200，新 ETag 复验 304，四个公开状态接口均通过。
- 已登录 Chrome 窗口实测 320×568、768×1024、667×375 和 844×390 无横溢，主线、挑选、日期与快加框均高 44px。844×390 清单首项底部 378，点主线后标签栏位于 0、标题位于 136；返回目录活动项可见并聚焦，日常积分打开对应筛选，挑选弹窗关闭后焦点回到入口。未修改任何线上清单、目标、积分或作品。
- 667×375 时公共页头仍占 94px，勾选框底部为 404px。下一轮核查公共导航高度，保留本轮的控件尺寸。触屏和 WebKit 通过浏览器模拟验证，未接实体手机。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 只有页首的短距离跳转跟随动效偏好，长目录和复盘直达标题；等待绘制期间不得覆盖用户的新操作。保留 `site-tabs.js` 的旋转规则。按钮真实尺寸与伪元素扩展的触控命中范围要分别验证。
- 主线横屏压缩需要测试长标题、积分数字和切换日期后同时出现的返回今天按钮。勿通过放宽公共断点检查引入新屏宽分档。
