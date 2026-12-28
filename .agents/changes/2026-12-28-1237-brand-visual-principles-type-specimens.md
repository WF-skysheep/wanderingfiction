---
timestamp: "2026-12-28 12:37:16 +08:00"
scope: "tooling"
deploy_status: "committed-local"
base_commit: "55f2916"
summary: "固定独立红逗号、朱砂红与分场域用色三项共识，另附匿名排印盲测稿，字体暂未定稿"
files_changed:
  - "README.md"
  - "docs/brand/marks/wf-comma-square.svg"
  - "docs/brand/marks/wf-comma.svg"
  - "docs/brand/wf-visual-principles-v1.md"
  - "output/pdf/type-specimens-v0.1.pdf"
---

# 品牌视觉共识 v1.0 与匿名试排稿 v0.1

## 1. 变更背景与目标 (Why)

保存用户选定的独立逗号、朱砂红和按场域调节视觉强度三条原则。另用相同文案、墨色和纸色对照四种排印方向，样张不显示品牌名或标志，便于独立评估。

## 2. 核心改动定位 (Where & What)

- `README.md` 顶部新增视觉共识入口，原路径、纲领及八页阅读版保持原样。
- `docs/brand/wf-visual-principles-v1.md` 记录三项决定，链接 `docs/brand/marks/wf-comma.svg` 和 `docs/brand/marks/wf-comma-square.svg`。两份矢量图来自用户选中的独立逗号样稿。
- `output/pdf/type-specimens-v0.1.pdf` 作为独立讨论稿。前 3 页按小说、菜单、海报盲选，后 4 页按 A 至 D 列出字体配置与排版取舍。

## 3. 契约与联动影响 (Contracts & Side Effects)

仅更新文档和设计参考。未变更网站函数、路由、选择器、API、SQLite、登录、本地存储或安卓资源。没有新增线上入口，不涉及静态缓存号 `?v=` 或 `aliyun-backend/site-knowledge.js` 联动。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test` 均通过，使用主工作区同一锁文件下的依赖，已移除临时链接。已检查文档相对链接、原文件和 SVG 字节一致性。
- 用 Poppler 逐页查看排印稿，抽取 7 页文字核对原故事、样例文案与匿名要求，验证 15 个字形子集均已嵌入。
- 以 `55f2916` 为基准，提交并推送品牌分支 `codex/wf-brand-roadmap-v1`。状态 `committed-local` 表示仅通过 Git 交付，未部署阿里云，无线上登录验收事项。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 视觉共识明确了独立逗号的地位，优先于历史讨论里的候选描述。保留轮廓。朱砂红已定，屏幕参考色 `#B53B20` 仍可校样。
- 字体与版式都在试排阶段。PDF 里的菜单和写作会是排版示例。样张未提供独立字体文件，尚未选定生产字体或网站样式。
