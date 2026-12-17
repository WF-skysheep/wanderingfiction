---
timestamp: "2026-12-17 22:17:34 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "99972e3"
summary: "手机清单首屏可直接勾选，点入展开日常选项，切换日期不再截断日历"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/test-life-ui.js"
---

# 手机清单首屏可直接勾选，点入展开日常选项，切换日期不再截断日历

## 1. 变更背景与目标 (Why)

正式站登录后 320×568 下首个待办按钮顶部在 590px，打开页面还需滚动。切到其他日期时日期输入与今天按钮共占一行，320 宽日历实际只有 117px，个位被截断。

## 2. 核心改动定位 (Where & What)

- `life.html` 将 `#goTodayBtn` 移到 `.date-controls` 外。`life.css` 在 720px 及以下将它与标题和挑选按钮排在一起，660px 及以下改进积分栏、日常快加、任务点击区与留白。
- `life.js` 的 `renderDailyQuickForm` 和 `#quickAdd` focusin 保障点入显示设置，移焦时维持到下次渲染，避免任务移动。`renderDayList` 空清单使用同一挑选入口。`scripts/test-life-ui.js` 回归首屏、日期和焦点。`aliyun-backend/site-knowledge.js` 与 `ai-provider.js` 更新助手说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html` 联动 `life.css?v=21`、`life.js?v=27`。保留桌面功能和原生日期输入，沿用 660 / 720 断点。无新接口或存储。空白并默认设置时仅保留一行，输入焦点、暂存名称、非默认积分或每天、忙碌时仍展示选项。旧浏览器不支持 `:has` 保持展开。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组独立 Chrome 测试通过。
- 隔离 Chrome 320×568 同样 4 个任务，首项勾选按钮 580–612 → 490–522px。切换到明天时日期宽度 117 → 176px。320/390/1280 自动可访问性扫描无报错。移动触控模拟验证长主线名称、扩大后的触控边缘勾选正确项、撤销和有草稿刷新。11 个宽度与今天、2000-01-01、2100-12-31 共 33 组无横向溢出。
- `committed-local`。先推送 GitHub，再部署阿里云并验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 勿在 blur 时立刻收起，触摸正在执行的任务会在手指按下与放开之间移位。日历不能依靠缩小字号隐藏截断，进度与从目标挑选均要保留。
