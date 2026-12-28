---
timestamp: "2026-12-28 19:12:38 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "4029438"
summary: "上线试写与逐笔公开，实测自动更新和撤回并记录原署名草稿问题"
files_changed:
  - "1/index.html"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/004_public_reading.sql"
  - "aliyun-backend/migrations/008_retained_opening.sql"
  - "aliyun-backend/migrations/009_reading_by_line.sql"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-novel.css"
  - "edition.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "hub.js"
  - "index.html"
  - "scripts/first-issue.js"
  - "shelf.html"
  - "site-relay-trial.js"
  - "wf.html"
  - "wf.js"
---

# 上线试写与逐笔公开，实测自动更新和撤回并记录原署名草稿问题

## 1. 变更背景与目标 (Why)

4029438 已推送至 GitHub main 并部署到阿里云。/1 直达第一期公开页，网页续写默认允许公开，第一次带入试写保留光标。没有修改线上已有作品或领取第一期。

## 2. 核心改动定位 (Where & What)

上线 009_reading_by_line.sql、writing_drafts.reading_choice、projects/:id/start-writing、continue、public-reading 和 GET public/stories/:id?trial=1。同步了 1/index.html、shelf.html#trial、wf.js .js-allow-public、.js-revoke-line、站内助手和封面、主页引导。

## 3. 契约与联动影响 (Contracts & Side Effects)

~/wf-releases/wf-20261228-4029438/backup 内含升级前站点和 SQLite 备份。原有许可按一段转入，其他 35 段不补签。106 个运行文件一致，公开 72 项逐一核验。缓存 edition.js?v=6、hub.js?v=7、home.css?v=comma10、home.js?v=8、site-relay-trial.js?v=1、wf.js?v=81、comma-novel.css?v=4。两个本机预览已同步。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun。先在生产库备份副本连续演练两次，原记录和公开内容一致。PM2 reload、健康、首页、置顶、/1 和访客手机预览通过。真实 Chrome 账号只用本轮临时作品，站内开篇、署名、访客视角只有一笔、直接试写接笔、私人草稿、默认允许发布、原链接两笔、只撤第二笔、补签、第三笔取消公开、旧许可保留和撤回均通过。已删除临时作品并回读 404，10 作品 36 笔 10 评论与备份一致，临时数据零残留。角色权限、登录注册跳转与撤下首期仅在隔离环境测试。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

跟进真实验收发现的边界。试写进入编辑器时，已有同篇署名与无显式阅读偏好的旧草稿被误判不同，发表后下一次领取会弹出不必要的冲突。已在测试作品核对已发表副本并清理，需修复比较并再测。原首期在发版前就已有执笔者，不得手动释放、重发或修改其正文。
