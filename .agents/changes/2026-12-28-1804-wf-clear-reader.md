---
timestamp: "2026-12-28 18:04:34 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "a554579"
summary: "公开全文单独成页，保留返回位置，按需展开目录和接笔规则"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/site-knowledge.js"
  - "edition.css"
  - "edition.js"
  - "home.css"
  - "home.js"
  - "index.html"
  - "scripts/smoke-test.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-site-ui.js"
  - "shelf.html"
---

# 公开全文单独成页，保留返回位置，按需展开目录和接笔规则

## 1. 变更背景与目标 (Why)

按用户要求精简，直达全文移除底部的重复书架和重读同篇链接。无授权可刊作品时保留摄影封面和进站入口，不使用虚构引文。

## 2. 核心改动定位 (Where & What)

shelf.html、home.js 的 changeView、clearView、readingAnchor、buildIndex 和 home.css 的 #openBook、.plates。edition.js 的 intermission 仅展示待续与海岬。aliyun-backend/routes/public-reading.js 在同一权限快照中挑选其他公开作品。已同步 AI 指引。

## 3. 契约与联动影响 (Contracts & Side Effects)

GET /wf/api/public/stories/:id?next=1 附带 nextId 或 null，原请求格式保持。shelf.html 加载 home.js?v=5、home.css?v=comma8，index.html 加载 edition.js?v=4、edition.css?v=3。检索与返回位置保存在当前标签页内存中，分享链接仅带公开编号。无库结构或账户契约变更。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local。npm run check、npm test、npm run test:ui、git diff --check 全通过。隔离 Chrome 覆盖 320 像素下的长段锚点、字号与专注、目录定位、撤稿旧链接、撤稿后封面、搜索返回和接笔规则。尚未部署阿里云。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

不得在 404 回退到站内作品 API。恢复书架要复查授权后才重新渲染。用户已选择为第一期单独保留可撤回的开篇，后续需独立实现和测试，再合并部署。本提交不保留旧正文。
