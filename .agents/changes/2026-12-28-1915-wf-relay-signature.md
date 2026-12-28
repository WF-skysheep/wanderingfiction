---
timestamp: "2026-12-28 19:15:16 +08:00"
scope: "frontend"
deploy_status: "committed-local"
base_commit: "bb007b1"
summary: "修正沿用同篇署名时交稿后仍提示上一笔冲突"
files_changed:
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "wf.html"
  - "wf.js"
---

# 修正沿用同篇署名时交稿后仍提示上一笔冲突

## 1. 变更背景与目标 (Why)

线上临时作品验收发现，已经在同一篇署名的作者从试写进入编辑器，正文不再修改直接发表，下一次接笔会误报上一笔的本机草稿冲突。

## 2. 核心改动定位 (Where & What)

wf.js 的 bindProjectActions 内增加 effectiveChoice，供 sameDraft 和 showDraftConflict 复用。未携带阅读选择的原始试写按同篇只读笔名比较，不把默认署名与用户明确取消或另填的笔名合并。仅在相同文本、选择与提交编号均匹配时清除本机副本。

## 3. 契约与联动影响 (Contracts & Side Effects)

仅 wf.js?v=82 和相关测试。API、数据库、账号和本机存储结构不变，入口与站内助手说明沿用 4029438。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，尚未部署阿里云。新增浏览器回归先在 v81 重现失败，v82 通过。不同设备同文但公开选择不同仍会阻止交稿并列出两版。npm run check、npm test、npm run test:ui 及 git diff --cached --check 均通过。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

不根据文字相同清空未同步的其他版本。没有提交回执的历史副本保留人工核对。部署基线 4029438，线上复测只使用自建的临时作品，不操作原作。
