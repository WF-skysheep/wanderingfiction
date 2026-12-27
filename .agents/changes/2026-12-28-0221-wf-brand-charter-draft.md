---
timestamp: "2026-12-28 02:21:49 +08:00"
scope: "tooling"
deploy_status: "committed-local"
base_commit: "cb3ac53"
summary: "制定 WF 品牌纲领讨论稿 v0.1，收录可编辑原稿和八页 A5 阅读版，保留构建路径 v1.0"
files_changed:
  - "README.md"
  - "docs/brand/wf-charter-v0.1.md"
  - "output/pdf/wf-charter-v0.1.pdf"
---

# WF 品牌纲领讨论稿 v0.1

## 1. 变更背景与目标 (Why)

按《WF 品牌构建路径》v1.0 第一阶段的方向，写一份供创始人、编辑、产品团队和空间经营者讨论的品牌纲领。把流浪小说的接力体验写进待人原则，保留每个人理解 WF 的自由。

## 2. 核心改动定位 (Where & What)

- `docs/brand/wf-charter-v0.1.md` 是可编辑底稿。从《两碗饭》进入品牌的来意、信念、参与自由、尊严与署名、经营取舍，最后用四个问题检验提议。
- `output/pdf/wf-charter-v0.1.pdf` 是对应的八页 A5 小册子，含章节书签、红色逗号封面和文内插图。
- `README.md` 的首行链接同时指向原有构建路径和两种纲领文件。`docs/brand/wf-roadmap-v1.md` 字节未变。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 本次交付限于仓库文档。没有修改运行时函数、页面选择器、API 路由、数据库、账号权限或客户端存储。
- 网站和安卓端入口、全站助手知识、静态资源及 `?v=` 缓存号均保持现状。

## 4. 验证与发布状态 (Verification & Deploy)

- 对照 Markdown 逐页校验 PDF 文字、书签目标、字体嵌入和文字边界，使用 Poppler 渲染并检查八页。README 相对链接有效，原路径文档哈希未变。
- `npm run check`、`npm test` 均通过。测试时临时链接同版本依赖，测试结束已移除链接。
- 基于 `cb3ac53`，文档提交至 `codex/wf-brand-roadmap-v1` 分支。`committed-local` 表示仅通过 Git 交付。没有合入主分支、部署阿里云或修改登录流程。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- v0.1 供讨论，红色逗号仅为本版封面设计。文中的免注册阅读、定价、服务与授权原则都属于愿景，不能据此宣称功能已上线或条款已生效。
- 后续修订以可编辑稿为准，同步排版并检查阅读版。保留构建路径 v1.0 供对照。
