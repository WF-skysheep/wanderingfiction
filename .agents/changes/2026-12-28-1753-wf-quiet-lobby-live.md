---
timestamp: "2026-12-28 17:53:19 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "14ded59"
summary: "发布精简大厅和主页，线上实测恢复草稿及页内删除并核对清理结果"
files_changed:
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-novel.css"
  - "home.html"
  - "hub.js"
  - "life.html"
  - "paca.html"
  - "practice.html"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 发布精简大厅和主页，线上实测恢复草稿及页内删除并核对清理结果

## 1. 变更背景与目标 (Why)

发布用户已同意的新版后续精简，重点解决上次真实账号删除验收遇到的阻塞。保持第一期和原有所有投稿的状态。

## 2. 核心改动定位 (Where & What)

main 14ded59 在 GitHub 核对后部署到阿里云 /var/www/wanderingfiction。备份与哈希清单位于 ~/wf-releases/wf-20261228-14ded59/backup，替换 14 个变更文件，PM2 平滑重载 wanderingfiction-api。两个本机预览端口 48637 和 48643 均保留库备份，切换到同一版，原预览分支未改写。

## 3. 契约与联动影响 (Contracts & Side Effects)

hub.js?v=5、wf.js?v=79、wf.css?v=65、comma-novel.css?v=3。可选 omit 和 view=lobby 后端先发布，接口既有默认行为不变。未改库结构或已有作品。无额外首期刊发操作。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun。101 份运行文件、其中 69 份公网静态资源全部吻合，8 张沿用照片未替换。核对首期署名、置顶、精选和排重。正式站真实普通账号新建临时稿 1228-1751，稍后再写后仅显示继续开篇，重开后核对并站内发布。新建测试评论、检查预览后页内删除，复核讨论为空。先取消删除确认，焦点回到原按钮，再完成清理。线上回读临时作品、续写正文、评论、草稿均为 0。与发布前备份双向逐列对比 10 部作品、36 段正文、10 条评论、草稿、授权和精选均无差异，外键正常。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

本次线上验收使用普通账号，管理员分支仅在隔离环境检查。测试只能操作本轮专用内容。下次增量发布以 14ded59 对应运行文件为基线，私有服务器备份不放在站点目录。
