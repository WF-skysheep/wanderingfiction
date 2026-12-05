---
timestamp: "2026-12-05 00:19:42 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "恢复大厅滚动列表，并在可继续下滑的滚动框底部渐隐半行"
files_changed:
  - "wf.html"
  - "wf.css"
  - "wf.js"
  - "index.html"
  - "worldbook.html"
  - "paca.html"
  - "trade/index.html"
  - "trade/reports.html"
  - "scroll-hint.js"
  - "scroll-hint.css"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
---

# 可继续下滑的滚动框提示

## 1. 变更背景与目标 (Why)
按用户纠正，撤销大厅折叠改版，恢复限高的滚动项目列表。希望读者能判断滚动框下方还有内容。

## 2. 核心改动定位 (Where & What)
从上一次大厅改版前归档恢复 `projectBriefList`、分页加载及对应测试。全站六个 HTML 入口加载 `scroll-hint.js` 与 `scroll-hint.css`。按滚动容器选择器跟踪滚动、尺寸、动态内容和显示状态，仅在实际可继续下滑时标记 `data-scroll-more`，使用底部约半行字高的透明遮罩。不会创建阻挡点击的覆盖层。

## 3. 契约与联动影响 (Contracts & Side Effects)
不改变 API、草稿、账号或数据库。大厅 JS v10、CSS v9；新共享资源 v1；不改变后端知识或业务入口。将来新增滚动框可使用 `data-scroll-box`。

## 4. 验证与发布状态 (Verification & Deploy)
已部署阿里云，12 个发布文件远程 SHA-256 已匹配，回滚包服务器 `~/wf-scroll-hint.Sk55kg/before.tar`；未重载后端、未提交推送。npm test/check、360/1280px 的协作和评论 Chrome 回归、git diff --check 通过。真实登录账号在线检验 7 个大厅项目：360px 视口可滚动距离 129px，在顶部有渐隐、到末尾无渐隐、回顶部恢复。未修改生产用户内容。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)
只处理垂直可滚动的局部容器，不对整页或纯横滚条加底部渐隐。保留原生滚动、分页和正常点击；强制高对比度下不遮罩。

