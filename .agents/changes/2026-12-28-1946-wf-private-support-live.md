---
timestamp: "2026-12-28 19:46:26 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "6ab519e"
summary: "上线反馈与申诉及本机稿保护，真实账号验证未提交表单和原稿状态"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/010_support.sql"
  - "aliyun-backend/routes/support.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-shell.js"
  - "help.css"
  - "help.html"
  - "help.js"
  - "home.html"
  - "life.html"
  - "practice.html"
  - "shelf.html"
  - "site-relay-trial.js"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 上线反馈与申诉及本机稿保护，真实账号验证未提交表单和原稿状态

## 1. 变更背景与目标 (Why)

记录 f186387 和 6ab519e 合并部署，接续 d718062。支持用户在站内说明问题和查看处理依据，并在访客试写中区分本机保存与当前标签页的修改。

## 2. 核心改动定位 (Where & What)

39.97.40.93 的 /var/www/wanderingfiction 安装新迁移、路由、站内指引、help 页面及站内入口，调整 shelf.html 脚本执行顺序，重载 PM2 的 wanderingfiction-api。两份隔离体验版同步。服务器备份 ~/wf-releases/wf-20261228-6ab519e/backup。

## 3. 契约与联动影响 (Contracts & Side Effects)

数据库只增加 010_support.sql 的 support_threads、support_entries 和索引。回退程序时保留用户新提交的记录。help.js/css?v=1，wf.js?v=83，comma-shell.js?v=7，site-relay-trial.js?v=3，助手说明同步。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun。GitHub main 先核对 6ab519e 再上线。备份副本两次运行迁移，原有 13 项均双向对比相同。运行文件 111 项和公网静态文件 75 项匹配。真实普通账号核实空表单、申诉选项、切到我的记录再返回保留本页输入、清空自建文字、手机站内入口和第一期短链只读状态。线上没有提交测试反馈，两个新表均为零，外键异常 0。管理员提交、复核、撤回和两页留稿冲突在本机隔离环境通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

线上不向管理员发送测试消息；当前没有用于验收的管理员登录。第一期既有执笔权未修改。小屏实测 360×740 可以看见文末输入，320×568 需向下滚动。
