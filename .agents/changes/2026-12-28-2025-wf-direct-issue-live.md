---
timestamp: "2026-12-28 20:25:22 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "d7eea66"
summary: "第一期短链原址直读上线并完成双端验收"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "home.html"
  - "home.js"
  - "life.html"
  - "practice.html"
  - "shelf.html"
  - "site-notices.js"
  - "things.html"
  - "wf.html"
  - "worldbook.html"
  - "aliyun-backend/deploy/wanderingfiction.production.nginx.conf"
---

# 第一期短链原址直读上线并完成双端验收

## 1. 变更背景与目标 (Why)

去除目录跳转和中转页，保留已有长链接以及授权、撤回边界。用户要求这轮收尾后暂停。

## 2. 核心改动定位 (Where & What)

主分支运行版本 e1359b9 更新至 d7eea66，/var/www/wanderingfiction 10 个文件。另将 aliyun-backend/deploy/wanderingfiction.production.nginx.conf 与 /etc/nginx/sites-enabled/wanderingfiction 对齐，精确匹配 /1 与 /1/，内部重写到 /shelf.html。shelf.html 的 base、home.js 的 currentId 和 #copyBook、site-notices.js 的免打断阅读逻辑同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

home.js?v=11、七页 site-notices.js?v=entry16，CORE_GUIDE 同步。本站短链固定 wf-xhs-01，预览固定 preview-xhs-01，长链兼容，公开正文仅动态读取。未改授权、数据库、存储、账号凭据或安卓包。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun，先核对 GitHub main、旧文件与配置 SHA 再备份并安装。npm run check、npm test、npm run test:ui 通过，隔离浏览器覆盖短链试写、复制、登录回跳与撤回。阿里云 111 项运行文件、公网 75 项校验通过。nginx -t、平滑重载、服务健康均通过。公网 /1、/1/、旧长链和带来源参数的 /1/ 均 HTTP 200、0 次重定向，内容与阅读页逐字节相同。Chrome 真实登录状态只读验证已有作者继续写作入口，独立访客在 320×568 首屏看到试写框。未操作现有作品。备份比对原作品、段落、评论及授权无变化。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

备份 ~/wf-releases/wf-20261228-d7eea66/backup 含 server-block.conf、site-before.tgz 和数据库快照。回退先恢复配置并校验重载，再还原对应文件，不覆盖实时库。不能重跑首期发布或授权。用户已要求本轮结束后暂停，不再继续迭代。
