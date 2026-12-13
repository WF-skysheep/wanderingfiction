---
timestamp: "2026-12-14 00:32:50 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "2eff9e8"
summary: "重做网页人生进度条清单、专注、周复盘、任务树和商店筛选，修复顺延与撤分，兑换支持防重"
files_changed:
  - "life.html"
  - "life.css"
  - "life.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/002_life.sql"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
---

# 人生进度条网页清单、专注与积分复盘

## 1. 变更背景与目标 (Why)

清单操作被横幅、钱包和分组挤出首屏，长任务树缺少定位方式，积分缺少按日复盘。此次同时接续 12 月 10 日 16:45 本地交接的网页、后端和测试部分。原本的 40/42 支线积分断言受新增 2 分测试未清理影响，另有未发布的撤销逻辑遗漏跨日和未排期任务。安卓源码及旧交接仍保留本地，未改动或发布 APK。

## 2. 核心改动定位 (Where & What)

- life.html、life.css 和 life.js 的 renderDay、renderDayList、renderWeek、renderSummary 在桌面分栏，窄屏按需展开周视图与搜索。日常快加顶置，quickDrafts 按日期在页面内保存输入，支持按名称、备注、路径和状态筛选。完成后可撤销，点击当日可领取目标直接入账。
- openFocus、pauseClock、setItemDone 使用 #focusRoom 原生弹窗，仅今天未完成的事情有入口。正计时可暂停，退出暂停，完成仍走清单接口。buildTreeView 保留祖先路径与原折叠状态。renderShop 由 #shopTrack 与 #shopReady 过滤，钱包点击进入相应货架。loadShop、loadDay、writeDay 处理乱序响应与重试。
- aliyun-backend/routes/life.js 的 buildDay 汇总当日正积分明细和周一至周日正积分，按 owner_id 和 plan_date 查询。POST /wf/api/life/nodes/:id/complete 先找到顺延原行，再完成。/reopen 按完成记录关联计划日撤分，树目标和无排期任务按实际完成日。跳过记录禁止勾选。重复改为单次保护已有完成历史，日常仅保留选中日期。禁止已排期任务改为目标和主线根改为任务。

## 3. 契约与联动影响 (Contracts & Side Effects)

- GET /wf/api/life/day/:date 及返回 day 的写请求新增 week（有收入日的 date、points）和 credits（title、track、reason、delta），不含兑换支出。POST /wf/api/life/nodes/:id 修改日常支持 planDate。POST /wf/api/life/rewards/:id/redeem 支持可选 JSON requestKey 或 Idempotency-Key 头，最长 120 字符，响应 replay。网页在当前页面内保留不确定结果的兑换键，再次确认时复用。旧客户端无键仍可兑换。
- 002_life.sql 和 db.js 的 ensureLifeTables 为 life_redemptions 增加可空 request_key 与 owner_id 联合部分唯一索引。旧库依赖 runMigrations 的 ALTER。无新环境变量。专注计时用 sessionStorage 键 wf:life:clock:用户ID:日期:事项ID，单位毫秒，不跨设备。
- life.html 引用 life.css?v=10 和 life.js?v=10。site-knowledge.js 的 CORE_GUIDE 已同步网页功能和移动端差异。

## 4. 验证与发布状态 (Verification & Deploy)

- npm run check、npm test、git diff --check 和 node scripts/test-life-ui.js 通过。隔离 SQLite 加真实 Chrome 360px 与 1280px 各 19 项，覆盖切日竞态、失败重试、草稿、跨层筛选、专注恢复、勾选连击、撤销回执、领取、钱包筛选与扣分后响应失败重试。后端覆盖跨年周、跨账号、顺延、撤分、零分历史及幂等。临时旧库迁移两次，历史及外键完整，验证新旧客户端兼容。
- 2eff9e8 基础上的 0fcd364 已先推送 origin/main，再发布到 39.97.40.93:/var/www/wanderingfiction。备份 ~/wf-life-day.XlvJajwU/original/ 和同目录 wf.db（SQLite 在线备份及 quick_check）。PM2 reload wanderingfiction-api 成功，验证迁移列和索引、服务健康、7 个文件 SHA-256、公网三份静态文件一致。
- 真实登录线上新建独立临时日常，搜索、暂停返回、继续专注、完成、当日与周收入同步 +1、撤销、删除，刷新后精确搜索零匹配，余额与待办数恢复。只读核对钱包定位日常货架。真实账号未消费奖励，兑换和深层树写入仅用隔离库。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

保留日期范围、读序列和钱包版本保护，周视图不可逐日触发重复任务物化。周合计仅作展示，三轨余额不能混用。兑换键按一次操作复用，明确成功后才可换新。勿把上次未提交的 Android LifeProgressScreen.java 或无关文件带入网页发布。后续更新 life.js 或 life.css 应再次提升 HTML 缓存号。
