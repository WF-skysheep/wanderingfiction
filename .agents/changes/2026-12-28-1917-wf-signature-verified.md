---
timestamp: "2026-12-28 19:17:57 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "44ed563"
summary: "上线署名比较修复，真实账号验证第二次接笔为空白正文"
files_changed:
  - "wf.html"
  - "wf.js"
---

# 上线署名比较修复，真实账号验证第二次接笔为空白正文

## 1. 变更背景与目标 (Why)

已将 44ed563 从 GitHub main 部署到阿里云，解决本轮线上验收发现的已发布稿误报。

## 2. 核心改动定位 (Where & What)

只替换 wf.js 和 wf.html。effectiveChoice 将无偏好的试写按只读署名比较，sameDraft 继续区分用户明确输入的笔名和取消公开。

## 3. 契约与联动影响 (Contracts & Side Effects)

wf.js?v=82。备份目录 ~/wf-releases/wf-20261228-44ed563/backup。没有后端、数据模型、Cookie 或站内助手变化。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun。106 个运行文件与发布清单一致，72 个公网文件回读一致。线上 Chrome 真实账号使用新的专属临时作品，开篇另署名公开，原文试写转私人草稿后直接发布，随即再次接笔显示 0 字空白正文、原笔名和默认勾选，无旧稿冲突。只移交续写权未新增段落。撤回后清理临时作品，公开链接 404，临时 ID 在项目、续写、草稿、署名和单笔授权中无残留。既有 10 作品 36 段 10 评论与备份相同，原开篇许可保留。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

不要用原作领取笔权、写入测试文字或测试撤回。线上主动更换账号和隐私偏好冲突仅在隔离库验收。后续继续关注有人已执笔时第三方的试写留存。
