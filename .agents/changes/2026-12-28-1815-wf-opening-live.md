---
timestamp: "2026-12-28 18:15:15 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "7e3e067"
summary: "上线独立阅读页与首期开篇保留，验收真实账号授权和撤回"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/008_retained_opening.sql"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/site-knowledge.js"
  - "edition.css"
  - "edition.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "hub.js"
  - "index.html"
  - "scripts/first-issue.js"
  - "shelf.html"
  - "wf.html"
  - "wf.js"
---

# 上线独立阅读页与首期开篇保留，验收真实账号授权和撤回

## 1. 变更背景与目标 (Why)

把用户已选择的开篇范围、精简书架与正文返回路径一并发布。原刊开篇、首评和其他投稿不重新发布。

## 2. 核心改动定位 (Where & What)

main 5dbe2a6 与 7e3e067 已推送并核对 GitHub。阿里云 /var/www/wanderingfiction 增量更新 16 个文件，备份、校验单见 ~/wf-releases/wf-20261228-7e3e067/backup。两份本机预览已备份并切到一致版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

应用 008_retained_opening.sql 后执行一次 --retain-opening，审批匹配原始文案和站方作者。新增仅一条 retained_openings 及其审计，指向 wf-xhs-01-1。原全文和精选许可不变。home.js?v=6、home.css?v=comma8、edition.js?v=5、edition.css?v=3、hub.js?v=6、wf.js?v=80。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun。102 份运行文件校验一致，其中 69 份公网静态资源复核通过。健康、置顶、精选、原刊署名和原文均正常。真实普通账号筛选、进入阅读、专注与 Esc、接笔规则、返回恢复焦点。仅新建本轮临时验收 1228-1814，测试空署名拦截、普通作品公开和撤回、删除及旧链接不再显示正文。原 10 部作品、36 段正文、10 条评论和草稿、授权、精选表与备份逐列双向差异均为 0，临时作品及关联数据已清理，外键正常。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

运营人员不要重跑首刊命令或以重启重建授权。线上未对既有作品做领笔、追加、撤权或撤选。首刊作者撤回、多人续写与管理操作已在隔离环境验证，无可用的线上管理员会话。下次增量发布以前述 7e3e067 运行版本为基线。
