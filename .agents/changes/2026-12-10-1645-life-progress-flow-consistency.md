---
timestamp: "2026-12-10 16:45:12 +08:00"
scope: "fullstack"
deploy_status: "local-only"
base_commit: "d75abe0"
summary: "修复人生进度条顺延完成、日期乱序读取、商店余额同步与新建事情上级选择"
files_changed:
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java"
  - "life.html"
  - "life.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
---

# 修复人生进度条顺延完成、日期乱序读取、商店余额同步与新建事情上级选择

## 1. 变更背景与目标 (Why)

用户要求审查人生进度条的实际使用流程。隔离数据库和真实浏览器回归复现了三个一致性问题：树中完成顺延事情时先改变节点状态，导致顺延清单记录无法被定位；日期快速切换或请求失败时仍可能操作旧清单；无主线账号从清单新建事情时会得到非法的主线根位置，商店读写竞态还会显示旧余额、兑换按钮和流水。方案是让日期和写操作以已确认快照为边界，给读请求加序号/版本保护，并让接口继续强制不变量。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/life.js`：`POST /wf/api/life/nodes/:id` 保持主线根只能是目标，并拒绝仍有清单排期的事情转换为目标；`POST /wf/api/life/nodes/:id/complete` 在改节点状态前定位当天或顺延的未完成记录，保证树入口与清单入口共用同一条记录。
- `aliyun-backend/site-knowledge.js`：同步说明日期切换、读取失败时只操作已确认清单并支持当前日期重试。
- `android-app/app/src/main/java/xyz/wanderingfiction/app/LifeProgressScreen.java`：为日期、树、商店读取和写入增加请求序号及钱包版本，限制日期边界、保护未来日期操作、为失败读取提供重试，并让无可用主线时的新事情默认进入顶层支线；商店余额、货架、可兑换数和流水统一使用最新钱包。
- `life.html`：日期输入固定为 `2000-01-01` 至 `2100-12-31`，清单加载完成前禁用“添加事情”，并将 `life.js` 缓存号从 `v=8` 升为 `v=9`。
- `life.js`：为日期读取/写入、任务树读取和商店读取加入竞态保护；失败时展示当前日期重试；清单新建自动选择合法的顶层支线；商店进入、完成、兑换、奖励变动后重新读取钱包、货架与流水。
- `scripts/test-life-progress.js`：补充顺延事情从树完成、主线根类型不变、已排期事情不能转换为目标的后端回归断言。
- `scripts/test-life-ui.js`：新增 360px 与 1280px 真实 Chrome 流程，覆盖乱序切日、迟到写响应、日期/商店失败重试、钱包与兑换同步、无主线及已完成主线的新建事情位置。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无表结构和字段变化。新增的 `409` 约束只影响 `POST /wf/api/life/nodes/:id` 的非法主线根类型和仍有清单排期的事情转目标；顺延完成继续使用现有 `life_day_items` 记录。
- **前端静态资源缓存号 (`?v=`)**：已将 `life.html` 的 `life.js?v=8` 更新为 `life.js?v=9`；未修改 `life.css`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：已同步 CORE_GUIDE 中的人生进度条日期读取和重试说明。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`npm test` 通过；`npm run check` 通过（53 个 JS 文件、2 个内联脚本）；`node scripts/test-life-ui.js` 通过，360px 与 1280px 各 13 项；`android-app/scripts/run-gradle.sh --offline :app:assembleDebug :app:lintDebug --console=plain` 通过。Android 子任务另有 15 项隔离回归通过，但本仓库未纳入其临时测试文件。
- **Git 状态**：基准提交 `d75abe0`；当前改动尚未提交，等待最终独立差异审查后提交并推送。
- **线上部署状态**：`local-only`，尚未同步至阿里云 `/var/www/wanderingfiction`；本轮未做真实账号线上验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 日期键必须保持 `2000-01-01` 至 `2100-12-31`，未来清单只能排期；任何切日/写入响应都要核对日期和请求序号，不能把旧快照套到当前日期。
- 顺延事情完成时要先定位 `findOpenItemForDay()` 返回的记录，再更新节点状态；树入口完成与清单入口完成都必须只产生一条对应积分流水。
- 商店货架、钱包按钮、可兑换数和流水必须由同一份最新 `/life/shop` 响应驱动；不要直接用旧的 `shop.wallet` 覆盖较新的钱包。
- 无可用主线时，清单“新建事情”只能创建顶层支线；主线根节点始终必须是目标。当前改动尚未部署，后续需提交、推送后再按发布流程部署和做真实登录验收。
