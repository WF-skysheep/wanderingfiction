---
timestamp: "2026-12-16 19:17:40 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "72818ff"
summary: "清单挑选分清空结果与空目标，防止重复排期，收紧弹窗焦点，网页排期只返回当天清单，修正恢复已跳过事项的容量检查"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
---

# 清单挑选分清空结果与空目标，防止重复排期，收紧弹窗焦点，网页排期只返回当天清单，修正恢复已跳过事项的容量检查

## 1. 变更背景与目标 (Why)

普通用户从当天清单选事时，搜索空结果被提示为没有目标事情。连点会触发第二次提交、409 和一组额外刷新，焦点能跑到遮罩后。已跳过的固定事项还可在清单满额后恢复。

## 2. 核心改动定位 (Where & What)

- `life.js` 的 `renderPicker`、`filterPicker`、`scheduleNode` 支持匹配上级、标明可用与已加入数、按日期及节点防重，完成后接续焦点。`activeModal`、`syncModalState`、`openModal`、`closeModal` 管理嵌套焦点与背景隔离。
- `life.html`、`life.css` 的 `#pickerClear`、`#pickerModalContext`、`.picker-list` 固定首尾操作区，列表单独滚动。
- `aliyun-backend/routes/life.js` 在同一事务中对新增和恢复均检查 `activeDayCount`。`scripts/test-life-progress.js` 和 `scripts/test-life-ui.js` 增加满额恢复、请求次数和焦点测试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `POST /wf/api/life/day/:date/items` 可传 `includeTree: false`，只返回 `ok,day`。默认仍返回 `ok,day,tree`，兼容安卓和旧网页。SQLite、Cookie、环境和浏览器存储不变。
- `life.html` 改为 `life.css?v=16`、`life.js?v=18`。`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 和 `ai-provider.js` 同步目标挑选。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 20 件任务快速双击从 2 写 2 读降为 1 写，成功响应 12,228→2,175 字节。模拟 503、延迟后换日、Esc 清空再返回通过。320–1280px 视口无横向溢出，320/1280 双主题 axe 通过，满额 409 及有空位后恢复原记录通过。
- 发布状态为 `committed-local`。完成 GitHub 推送后再发布到阿里云和验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 规划与执行分离，保留按日期及请求序号保护和顺延逻辑。只排期不会触发完成、积分与目标变更。清单内不嵌套创建目标，挑选窗口保留键盘焦点、处理中文输入组合。
