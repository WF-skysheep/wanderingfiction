---
timestamp: "2026-12-28 18:36:39 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "f99e35e"
summary: "上线简版书架和征集页本机暂存，回读验证私人草稿清理"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/things.js"
  - "aliyun-backend/site-knowledge.js"
  - "home.css"
  - "home.js"
  - "shelf.html"
  - "site-thing-drafts.js"
  - "things.css"
  - "things.html"
  - "things.js"
---

# 上线简版书架和征集页本机暂存，回读验证私人草稿清理

## 1. 变更背景与目标 (Why)

将 e666a55 的书架精简和 f99e35e 的征集页完善一起发布。发布前保留原有账号、内容、首期授权和两个本机预览的独立库。

## 2. 核心改动定位 (Where & What)

从线上 7e3e067 升到 f99e35e，涉及 shelf.html、home.js 的 #shelfToggle，things.html、things.js 的 #deviceDrafts/#emptyInvitation，site-thing-drafts.js 及 routes/things.js 照片版本，配套样式、站内助手。两处本机体验版均已快照、重启并回读。

## 3. 契约与联动影响 (Contracts & Side Effects)

home.js?v=7、home.css?v=comma9、things.js?v=2、things.css?v=2、site-thing-drafts.js?v=1。浏览器按账号存放 wf_things_v1，图片版本随 updated_at。未执行新迁移和刊发。阿里云 ~/wf-releases/wf-20261228-f99e35e/backup 下为文件、新增清单和数据库备份，已校验。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun。GitHub main 确认后发布到 39.97.40.93:/var/www/wanderingfiction。103 个运行文件校验通过，公网回读 70 个静态资源摘要一致。实测登录 Chrome 新建临时私稿，关闭、刷新、找回、存入账号、二次确认删除后刷新为空，全程未公开。书架置顶首句、展开搜索与筛选正常。原作品 10、段落 36、评论 10、征集 0、接力稿 0、授权/精选/保留开篇各 1，与备份双向差集均为空，外键无误。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

线上无测试记录。跨账号、照片失效、同稿冲突、断网与撤回均在独立数据库测试，未使用真实账号公开测试内容。下次部署请以 f99e35e 为运行基线，勿重复导入第一期。
