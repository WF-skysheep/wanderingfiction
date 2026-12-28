---
timestamp: "2026-12-28 20:57:34 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "3b2ecb1"
summary: "第一期精选续写直达与主页三张黑白摄影已上线，访客和真实账号验收通过"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "edition.css"
  - "edition.js"
  - "home.html"
  - "hub.css"
  - "index.html"
  - "life.html"
  - "practice.html"
  - "shelf.html"
  - "site-notices.js"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 第一期精选续写直达与主页三张黑白摄影已上线，访客和真实账号验收通过

## 1. 变更背景与目标 (Why)

发布 3b2ecb1。只调整编辑精选的接力入口、登录回到作品详情以及站内主页三张栏目照片，按用户「先这样」在本轮验收后暂停。

## 2. 核心改动定位 (Where & What)

阿里云 /var/www/wanderingfiction 由 d7eea66 升至 3b2ecb1。index.html、edition.js 的 showRelay 与 edition.css 展示 #relayNotice 和 #joinRelay，wf.js 的 bootstrap 与 consumeStoryEntry、site-notices.js 的 check 处理登录后首屏。home.html 与 hub.css 的 .plate img 为《独钓》《长椅》《回头》。助手 CORE_GUIDE 和本地回答已同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

edition.css?v=4、edition.js?v=7、hub.css?v=5、wf.js?v=86，七页 site-notices.js?v=entry17。活动进入 wf.html?project=wf-xhs-01&from=edition，已通过登录和邮箱检查后去除 from 参数，保留作品编号，直接显示详情，不自动占笔或进编辑器。三张已获准使用的 /photos/ 现有网页图片不重复上传。保留 /1 与访客阅读、试写路径及原授权。无数据结构、存储、凭据、Nginx 或安卓变更。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun。GitHub main 验证后备份并替换 15 个运行文件，PM2 reload 与健康检查通过。111 项运行文件、75 项公网文件、带版本的资源与三张原摄影逐项一致，/1 和 /1/ 仍直读。npm run check、npm test、npm run test:ui 全通过。线上独立访客 320×568 点前往续写进入登录并切换注册，保留第一期目标，主页三图在手机与桌面显示。Chrome 真实登录账号分别在 360×740 和 1200×707 点击新入口，均到作品大厅的正好相反详情，标题在首屏，无弹窗。登录提交、注册及邮箱补绑回跳已在隔离库走通，生产没有退出既有会话、发送邮件或注册新账号。验收仅查看，未写入作品、草稿、评论或领笔。与部署前备份双向比对作品、段落、评论、草稿和授权均无变动，外键异常 0。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

备份在 ~/wf-releases/wf-20261228-3b2ecb1/backup，site-before.db 与 site-before.tgz 校验通过。回退只还原对应文件并重载服务，不覆盖在线库。第一期原本有人执笔，活动进行中不代表笔权空闲，禁止代为释放。本轮完成后暂停。
