---
timestamp: "2026-12-28 02:08:12 +08:00"
scope: "tooling"
deploy_status: "committed-local"
base_commit: "47816be"
summary: "保存《WF 品牌构建路径》v1.0 完整讨论原文，在 README 顶部提供固定入口，仅更新仓库文档"
files_changed:
  - "README.md"
  - "docs/brand/wf-roadmap-v1.md"
---

# 保存《WF 品牌构建路径》v1.0

## 1. 变更背景与目标 (Why)

用户希望把本轮讨论中的完整构建路径固定到主分支。保留原文，方便日后对照网站设计、社区运营和线下空间的新提议。

## 2. 核心改动定位 (Where & What)

- `docs/brand/wf-roadmap-v1.md` 在标题、日期与用途说明后收录讨论原文，包含五个阶段、发展时间表、四项起步工作和结尾的用户访谈设想。
- `README.md` 在项目标题下提供相对链接和一句品牌说明，技术介绍从“技术概览”开始。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 仓库文档变更。页面、函数、路由、选择器、接口、SQLite、本地存储及 Android 客户端均无变化。
- 静态资源及缓存参数 `?v=` 无变化。站内功能与现有入口未变，`aliyun-backend/site-knowledge.js` 无需同步。

## 4. 验证与发布状态 (Verification & Deploy)

- 已逐字对照上轮回答，确认 README 链接、五阶段和五张表格完整。已核对文件中无对话内部标记。
- `npm run check` 通过。首次运行 `npm test` 时，城市缓存测试的隔离子进程未继承 `NODE_PATH`。临时链接主工作区同一版本的依赖后，整套 `npm test` 通过，临时链接已移除。
- 以 `47816be` 为基准，随本次文档提交合入 GitHub `main`。`committed-local` 表示仅通过 Git 交付，无阿里云部署和线上登录流程变更。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 流浪小说是 WF 的核心，每个人都可以用自己的方式理解和使用 WF。v1.0 供回看原文，后续方案可另存新版本并从 README 链接。
- 栏目、时间表、收费方式、空间构想均属于规划。具体功能现状以代码及实际发布记录为准。
