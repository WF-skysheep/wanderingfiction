---
timestamp: "2026-12-28 20:21:52 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "f16d9da"
summary: "第一期短链原址直读，复制链接去掉附带参数"
files_changed:
  - "aliyun-backend/deploy/wanderingfiction.production.nginx.conf"
  - "aliyun-backend/site-knowledge.js"
  - "home.html"
  - "home.js"
  - "life.html"
  - "practice.html"
  - "scripts/comma-preview.js"
  - "scripts/smoke-test.js"
  - "scripts/test-site-ui.js"
  - "shelf.html"
  - "site-notices.js"
  - "things.html"
  - "wf.html"
  - "worldbook.html"
---

# 第一期短链原址直读，复制链接去掉附带参数

## 1. 变更背景与目标 (Why)

小红书第一期原来由目录跳转及空白中转页进入阅读。现在 /1 和 /1/ 同用现有阅读页面，保留旧长链和静态站兼容入口。

## 2. 核心改动定位 (Where & What)

aliyun-backend/deploy/wanderingfiction.production.nginx.conf 为 /1 与 /1/ 设置精确匹配并内部重写。shelf.html 根路径 base、home.js 的 currentId 及 #copyBook、site-notices.js 的阅读页判断、scripts/comma-preview.js 的 previewPath。保留 1/index.html 作为无 Nginx 配置的兼容方式。

## 3. 契约与联动影响 (Contracts & Side Effects)

home.js?v=11、七页 site-notices.js?v=entry16，CORE_GUIDE 与缓存断言同步。正式 wf-xhs-01，隔离预览 preview-xhs-01，短链不采信 query 里的其他故事编号。始终走原公共阅读 API，未改许可、编辑器、数据库或登录白名单。页面不静态保存故事原文。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，待推送后部署阿里云。npm run check、npm test、npm run test:ui 均通过。浏览器隔离测试涵盖首期原地址、尾斜杠、参数干扰、复制分享、留稿、登录回到试写、只留开篇及撤回后隐藏。线上现有 Nginx 配置与前一 Git 版本散列吻合，旧配置 nginx -t 通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

先发布静态读者页，再备份并同步 /etc/nginx/sites-enabled/wanderingfiction，验证新配置后重载。两个地址都需返回 200 同一阅读页，不能把带尾斜杠的旧缓存请求重定向回 /1。用户要求本轮验收后停止。
