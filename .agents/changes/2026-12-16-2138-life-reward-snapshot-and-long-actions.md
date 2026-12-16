---
timestamp: "2026-12-16 21:38:03 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "cb29c33"
summary: "商店旧确认不按新分值扣分，编辑合并库存与提示冲突，长名改期和撤销可见"
files_changed:
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
---

# 商店旧确认不按新分值扣分，编辑合并库存与提示冲突，长名改期和撤销可见

## 1. 变更背景与目标 (Why)

同一账号两页打开商店。A 确认框仍写 2 分，B 调到 7 分，旧版 A 确认就扣了 7 分。旧编辑页改名称也会把另一页消耗后剩 1 次的库存重置到 2。另有 120 字符连续长名挤走改期和撤销。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/life.js` 由 `rewardSnapshot` 计算展示字段的版本。`POST /wf/api/life/rewards/:id/redeem`、`POST` 和 `DELETE /wf/api/life/rewards/:id` 在原事务内核对提交的版本。版本失效时不写库存和流水。
- `life.js` 的 `openRewardModal` 保留读取快照，`setRewardBusy` 限制重复操作，`reconcileReward` 保留自己改过的字段，未修改项采用最新值。有重叠改动时 `life.html` 的 `#rewardConflict` 明示另一版本供复核。旧确认刷新货架，必须再确认。
- `life.css` 修正 `.modal`、`.modal-head`、`.toast.receipt` 的换行与撤销触控范围。`rescheduleSingleItem` 仅对改期回执缩略长名，保留完整标题和日期操作。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `GET /wf/api/life/shop` 的奖励增加 `version`，根据 id、轨道、名称、说明、积分、剩余与上架状态计算。网页请求携带 `ifVersion`，失效返回 409 `REWARD_CHANGED` 和该账号的 `current`。已成功的 `requestKey` 仍先回放，避免最后一次兑换的重试被旧版本拒绝。老客户端省略字段仍保持原行为。没有表结构、本地键或安卓改动。
- `life.html` 同步 `life.js?v=23` 和 `life.css?v=19`。`aliyun-backend/site-knowledge.js` 补充网页复核说明。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- `scripts/test-life-progress.js` 和 `scripts/test-life-ui.js` 覆盖不同账号看不到奖励、编辑/删除/兑换旧版本拒绝、最后一份库存的重试、保留名称、最新库存、长名确认和改期撤销。独立双页触控下旧的 2 分确认保留余额 10、库存 3、0 笔，重新确认 7 分后才扣分。重复冲突保留输入，1992 字备注、重新确认删除、断开已入账回执的重试、兑现及撤回、筛选、断网同步与输入法通过。在 320×568 下确认内容宽度从 1518 降至 320，改期从 1435 降至 320，撤销按钮右边从 1621 回到 289。
- `deployed-aliyun`，代码 `52ba142` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.qJFjefQ8`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 正式站 Chrome 两个真实登录页，全部轨道先核对未重名，建本轮独立零库存日常奖励。A 改名、B 将 2 分改为 7 分，A 保存时收到版本更新提示，原输入与最新分值同时可见。再次保存后两个页面都显示合并结果，仅删除这件已核对零兑换记录的测试项，两页消失，刷新后精确匹配为零，三轨积分未变。实际扣分与重试仅用隔离环境验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 回放判断必须先于版本检查，且两者都在归属校验后。货架和明细从最新 shop 响应渲染。真实账号只使用本轮独立零库存奖励，不做消费、改动原奖励或处理已有兑换记录。
