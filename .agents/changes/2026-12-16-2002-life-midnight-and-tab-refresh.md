---
timestamp: "2026-12-16 20:02:35 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "18ad43a"
summary: "清单按北京时间换日，保留在编日期和输入，合并跨标签页同步，刷新失败保留现有进度，校正排期计分帮助"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.html"
  - "life.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-writing-guide.js"
  - "site-notices.js"
  - "wf.html"
  - "worldbook.html"
---

# 清单按北京时间换日，保留在编日期和输入，合并跨标签页同步，刷新失败保留现有进度，校正排期计分帮助

## 1. 变更背景与目标 (Why)

页面留在后台跨过北京时间零点仍把昨天称为今天，旧日期没有回到今天按钮。另一标签页的保存也无法让清单和首页及时刷新。备用助手的排期和长期目标说明与实际不符。

## 2. 核心改动定位 (Where & What)

- `life.js` 的 `observeCalendar`、`beginDate`、`renderDateTools`、`renderReschedulePresets` 在零点及返回页面后核对日期，空闲跟随当天，有在编内容或弹窗时保留日期，修正相对日期与改期选项。`quickDrafts`、`renderDay`、`renderAll` 保留输入和选区。
- `api`、`queueSync`、`syncLife`、`loadDay` 只在确认写入后广播变化，合并重读，等待中文组词、编辑弹窗和写入结束。`life.html` 增加 `#lifeSyncNote`，后台失败保留当前结果。`site-notices.js` 恢复账号后通知清单，首页可见时重查进度。
- `aliyun-backend/site-knowledge.js` 与 `ai-provider.js` 同步换日、目标排期和阶段积分实际行为。`scripts/test-life-ui.js`、`scripts/test-writing-guide.js` 加入回归。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.js?v=21`，四页 `site-notices.js?v=entry7`。`wf_life_change_v1` 仅存变化标识，未写事项、积分或用户信息。没有更改 API 结构、数据库、Cookie 或环境变量。
- 不轮询。跨日、长于一分钟的后台返回、其他标签页保存触发重读，复盘与商店按可见页面更新。未发送的日常和选区只在原页面内按日期暂存。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 360/1280 隔离回归覆盖空闲与编辑中换日、通知合并与故障。另测 320 屏、真实多标签、模拟时钟零点、迟到读取、挑选窗口、中文输入法。四条通知只发一组读取，另一页写入后首页从 1/4 到 1/5。跨天和同步没有产生额外写入。
- 发布状态为 `committed-local`。完成 GitHub 推送后再发布到阿里云和验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 新一天不可自动把上一天的草稿提交到今天。非当天日期、正在改期和选事的上下文需保留，账号检查未结束不刷新。重复日常、未完成顺延及积分统计仍由服务端处理。
