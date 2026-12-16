---
timestamp: "2026-12-16 22:14:06 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "2137bc2"
summary: "复盘趋势在手机上先显示本周或本月，旋转与筛选保持回看位置，数值可朗读"
files_changed:
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/test-life-ui.js"
---

# 复盘趋势在手机上先显示本周或本月，旋转与筛选保持回看位置，数值可朗读

## 1. 变更背景与目标 (Why)

仅有本周数据时，手机复盘的「投入趋势」标题写着共 +10 分，图内却完全没有柱子。320px 页面图表横向范围为 27–293px，实际「本周」在 386–414px，切到按月或重新筛选时又从最早日期开始。

## 2. 核心改动定位 (Where & What)

- `life.js` 的 `renderReviewTrend` 为 `.trend-chart` 标注粒度、各期分值和筛选轨道。`renderReview` 通过 `earlierPosition` 与 `positionTimeline` 让趋势和热力图初始展示近期，宽度变化时跟随末端，保留手动滑动位置。重新渲染时恢复键盘焦点，支持趋势图 Home / End。
- `life.css` 的 `.trend-chart` 和 `.trend-col` 按数字宽度保留最小空间。`scripts/test-life-ui.js` 覆盖可见范围、键盘首尾和朗读文本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html` 同步 `life.js?v=25`、`life.css?v=20`。没有改变分值、业务步骤、API、本地存储、数据库、助手入口或统计周期。既有周/月及日期导航仍然可用。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 本地 Chrome 横竖屏 320–1440px，320px 本周与本月均在 258–286px。回看滑动 40px 后切换轨道仍在原位置，切换粒度首次显示最新期。100000 以上分值实测 14 组周月布局无标签覆盖，热力图 7 种宽度 14 次首尾选择通过。另测重复日常、跳过单日、未来日期、完成撤销、历史导航、复盘跳回清单、零分事项改期撤销、刷新重查。
- `deployed-aliyun`，代码 `e1bacff` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.uskiJQ7G`。仅更新静态文件，未重启 API。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 正式登录验收待补。原 Chrome 标签和桌面交互仍连接超时，未操作任何既有清单或积分。移动端周月趋势、键盘和日期跳转仅完成隔离浏览器验收，正式站已核对静态文件和服务。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 筛选、返回和屏幕旋转不应无条件重置滚动位置。允许图表自身横向回看，不能依靠整体裁切或把文字压缩到无法辨认。
