---
timestamp: "2026-12-19 01:11:27 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "cb4f2c8"
summary: "每日重复子项不再让阶段目标自动变为可领取，网页与安卓同步提示"
files_changed:
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java"
  - "life.html"
  - "life.js"
  - "scripts/smoke-test.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-writing-guide.js"
  - ".agents/changes/INDEX.md"
  - ".agents/changes/2026-12-19-0111-fix-repeat-only-stage-goal-claim.md"
---

# 每日重复子项不再让阶段目标自动变为可领取，网页与安卓同步提示

## 1. 变更背景与目标 (Why)

阶段目标下新增每日重复事情后，目标树把它从进度分母与待完成数中排除；当没有其它进度时，`pending === 0` 让目标被误判为可领取。修复在树统计中识别“仅有每日重复事项、没有一次性进度”的阶段目标，并在展示、领取按钮及完成 API 三处一致阻止自动完成。每日重复事情仍不阻塞已存在的阶段目标；完成一次性子项后仍可领取。空阶段目标原有的手动完成行为保持不变。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/life.js`：`buildTree()` 递归传递 `hasDailyRepeat`，为无一次性进度且无未完成普通子项的阶段目标返回 `repeatOnly`；此状态关闭 `canComplete` / `readyToClaim`。`POST /wf/api/life/nodes/:id/complete` 对相同状态返回 409，避免绕过界面；一次性子项完成后恢复原领取规则。
- `life.js`：阶段目标详情、目标目录在 repeat-only 状态显示“需添加一次性子项”及解释提示。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java`：同步 Android 等待按钮、阶段进度和目录行提示。
- `life.html`：`life.js` 缓存版本 `v=29` 升至 `v=30`。
- `aliyun-backend/site-knowledge.js`：同步阶段目标和每日重复子项的操作规则。
- `scripts/test-life-progress.js`：覆盖直接和嵌套的 repeat-only 阶段、API 拦截、完成一次性子项后的可领取状态及零分阶段手动完成。
- `scripts/test-life-ui.js`：覆盖 360px 与 1280px 页面提示、隐藏领取按钮及完成一次性子项后领取。
- `scripts/smoke-test.js`、`scripts/test-writing-guide.js`：断言脚本缓存版本及助手指南约定。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：树节点新增布尔字段 `repeatOnly`；repeat-only 阶段目标的完成接口返回 409。无 SQLite 结构迁移及 `localStorage` 变化。
- **前端静态资源缓存号 (`?v=`)**：`life.html` 将 `life.js?v=29` 升至 `life.js?v=30`；CSS 未改。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 `CORE_GUIDE`，并添加指南断言。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`npm test`、`npm run check`、`git diff --check`、`node scripts/test-life-progress.js` 及真实本地网页浏览器测试（360px、1280px）通过；Android `:app:compileDebugJavaWithJavac` 编译通过。
- **Git 状态**：基准提交 `cb4f2c8`；本次变更准备提交并推送至 `origin/main`。工作区原有一个与本次无关的未推送提交 `cb4f2c8`（主页工作台优化），推送本次提交时会一并推送该提交；既有未跟踪的 `.workbuddy/` 与 `a-share-daily-review-20261208.html` 不纳入提交。
- **线上部署状态**：`committed-local`（提交推送后生效状态）；尚未发布到阿里云 `39.97.40.93:/var/www/wanderingfiction`，需后续按明确文件清单部署并回读验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 每日重复事情仍不阻塞阶段目标，且不能单独触发领取；有完成过的一次性子项或已完成子阶段后，即使仍有每日重复事情，也允许手动完成阶段目标。
- 保留空阶段目标原有手动完成规则；`repeatOnly` 只针对含每日重复后代、没有未完成的非重复子项、没有已完成子阶段、且进度为零的阶段目标。
- Android 代码改动仅完成 Java 编译验证，未更改版本号或发布 APK；线上服务尚未部署。
