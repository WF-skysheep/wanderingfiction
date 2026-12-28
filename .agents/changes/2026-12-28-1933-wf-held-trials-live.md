---
timestamp: "2026-12-28 19:33:46 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "d718062"
summary: "上线本机试写与切回复核，真实执笔人和未登录访客均已验收"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-shell.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "life.html"
  - "practice.html"
  - "shelf.html"
  - "site-relay-trial.js"
  - "things.html"
  - "wf.html"
  - "worldbook.html"
---

# 上线本机试写与切回复核，真实执笔人和未登录访客均已验收

## 1. 变更背景与目标 (Why)

记录 d718062 从 44ed563 升级的结果。已核实别人执笔时可以先写、主动留稿和返回后找回。

## 2. 核心改动定位 (Where & What)

39.97.40.93 的 /var/www/wanderingfiction 安装 4 个后台文件，PM2 重载 wanderingfiction-api，按资源再页面部署前端 11 个文件，两份本机体验版也同步。回退资料 ~/wf-releases/wf-20261228-d718062/backup，站点压缩包和 SQLite 一致性备份均已复核。

## 3. 契约与联动影响 (Contracts & Side Effects)

GET /wf/api/public/stories/:id/pen 和 wf_trial_kept_v1:<owner>:<id> 的契约见 1930-wf-held-trials。无新迁移。home.js?v=9、home.css?v=comma11、site-relay-trial.js?v=2、comma-shell.js?v=6。首期原刊和置顶未改。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun，先验 GitHub main=d718062，再验证 106 项运行文件和 72 个公网静态文件。健康检查正常。真实普通用户创建临时作品 e40db455-3078-5532-a4ca-ea314fe9981f，核实接笔默认允许、本人公开页可继续写、访客独立浏览器留稿并从另一标签页书房取回、查笔、移交、撤回、个人试写保留与清理。本人撤回后删除该临时作品，读回 404，临时记录为零。原有 10 篇、36 段、10 条评论及授权等和发布前双向对比无差异，完整性 ok、外键异常 0。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

没有触碰首期实际执笔状态。访客保存后的本机提示在移交与撤回时仍有改进空间，下轮应始终显示真实保存位置。无外部消息或复制凭据。
