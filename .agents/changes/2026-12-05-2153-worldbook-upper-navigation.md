---
timestamp: "2026-12-05 21:53:53 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "个人与公开书架的切换按钮独立放在标题横幅下方"
files_changed:
  - "worldbook.html"
  - "worldbook.css"
---

## 1. 变更背景与目标 (Why)

用户澄清“底下”指页面上端的标题横幅下方。曾短暂发布页底版本，最终版已将导航移至首屏。

## 2. 核心改动定位 (Where & What)

worldbook.html 中 .shelf-nav 是 .writing-page-banner 的下一个兄弟元素，排在两种书架视图之前。桌面靠左布局，手机两项等宽，深绿色标记当前书架。

## 3. 契约与联动影响 (Contracts & Side Effects)

CSS 引用 v4，JS 恢复到此前已验证的 v2 并核对内容一致。现有锚点、浏览器历史与编辑表单契约不变。CORE_GUIDE 原有说明未指定入口位置，仍适用。

## 4. 验证与发布状态 (Verification & Deploy)

已部署阿里云。公网 HTML 的导航次序和 v4 引用通过核对，服务器文件与发布包一致。npm run check、npm test、git diff --check 通过。360 和 1280 像素 Chrome 实测两种视图的位置并验证切换、创建保存、发布阅读、删除临时测试书。线上已用现有登录账号双向切换书架。修改前备份在服务器 ~/wf-shelf-footer.TKvMcX/old/。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

保留一个导航区，放在标题之后和书架内容之前。两个书架链接应在桌面和手机的首屏可见。
