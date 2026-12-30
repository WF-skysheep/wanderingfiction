---
timestamp: "2026-12-30 18:08:15 +08:00"
scope: "frontend"
deploy_status: "committed-local"
base_commit: "8db72af"
summary: "管理中心十轮界面优化，覆盖导航、看板、账号、内容审核、团队、精选、申诉、公告与记录"
files_changed:
  - "admin.css"
  - "admin.html"
  - "admin.js"
  - "scripts/test-site-ui.js"
---

# 管理中心十轮界面优化

## 1. 变更背景与目标 (Why)

按用户要求，对刚发布的网页版管理中心进行十轮 UI 优化，到第十轮停改。以手机与桌面的实际任务为依据，减少导航、列表和表单操作负担。所有轮次作为同一项需求合并发布。

## 2. 核心改动定位 (Where & What)

1. **收拢页头与分区导航**　`admin.html`、`admin.css` 和 `admin.js` 的 #drawer、showMenu、go 将标题和工具放在同一行，桌面分组导航常驻，移动版提供遮罩、Esc 收起及选中后标题焦点。
2. **把待办与关键数据放到首屏**　`overview()`、.metrics、.triage 和 .shortcuts 将待处理反馈置于手机首位，桌面靠右，指标对照昨日并联动图表。常用入口包括接力作品与段数、评论、精选、公告状态和管理员筛选。
3. **改善趋势图与逐日读数**　`overview.draw/inspect`、.chart、.point-controls 和 .chart-notes 区分未统计与零值。增加上一日、下一日及方向键、Home、End 键操作，折叠统计口径与按日明细，大数字随容器缩放。
4. **让账号状态和操作分层显示**　`accountCard`、`records.load`、.manage 和 .account-tools 集中账号信息，默认收起管理操作，分离删除与日常按钮。墨滴调整实时预览余额。列表可清空筛选、重试，不在筛选请求中展示旧操作。`scripts/test-site-ui.js` 补充展开操作后再检查禁言与管理员保护。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 仅调整管理中心前端，保留账号菜单及大厅入口。沿用现有角色鉴权、API、数据表、审计和站点主题设置，无新存储键。
- admin.html 引用 admin.css?v=5、admin-library.css?v=1、admin-library.js?v=1、admin.js?v=5。线上缓存按完整查询串区分。
- 已核对 aliyun-backend/site-knowledge.js 的 CORE_GUIDE。管理中心入口和管理权限没有变化，沿用原引导。

## 4. 验证与发布状态 (Verification & Deploy)

本机隔离预览使用模拟作品、账号与统计数据，以下均为开发环境的浏览器检查。

1. 1360、780、375、320 像素宽度下检查导航和列表，验证 Esc、点按遮罩、切换焦点及普通账号和游客拦截。
2. 320 至 1360 像素下测试有待办、无待办、昨日缺数，点击指标、待处理和管理员均到达对应状态。
3. 桌面及手机实测 7 天、30 天、月初未统计、全零和七位数，检查方向键、边界禁用、表头与 30 行明细。
4. 本地桌面与窄屏检查普通账号、管理员本人、禁言中、无结果、清空筛选、跨页和余额正负预览。未执行账号变动。


基线 8db72af。当前 4/10 轮已验证，代码随记录提交到 GitHub main，状态为 committed-local，尚未部署阿里云。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 仅可管理已发布接力，保留修订原因与留痕，后台绝不读取私人日记、草稿或独立写作。
- 不绕过服务端权限和操作确认，身份变化时必须清空后台。不可用模拟登录代替线上账号验收。验收操作仅限本次自建临时内容，清理后回读。
