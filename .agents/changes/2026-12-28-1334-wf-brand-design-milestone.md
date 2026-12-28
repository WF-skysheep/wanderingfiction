---
timestamp: "2026-12-28 13:34:29 +08:00"
scope: "tooling"
deploy_status: "committed-local"
base_commit: "1a75ec9"
summary: "合并 WF 视觉共识 v1.1 和四轮排印稿，以红逗号与街头大字 v0.4 为阶段参考，暂停设计"
files_changed:
  - "README.md"
  - "docs/brand/wf-visual-principles-v1.md"
  - "output/html/wf-comma-in-print-v0.4.html"
  - "output/pdf/type-specimens-v0.2.pdf"
  - "output/pdf/type-specimens-v0.3.pdf"
  - "output/pdf/type-specimens-v0.4.pdf"
---

# WF 品牌设计阶段归档

## 1. 变更背景与目标 (Why)

用户确认加回 WF 与红逗号后的整体效果，要求并入主分支，暂时结束设计。保留三项视觉共识、B「街头大字」的选择、留白调整和分场域署名的实样。历史方案用于对照。

## 2. 核心改动定位 (Where & What)

- `README.md` 顶部可直接查看视觉共识、v0.4 印样和交互总览。
- `docs/brand/wf-visual-principles-v1.md` 沿用原路径，更新到 v1.1。第四节按印样页序说明桌卡、菜单、海报和书封的应用，文末列出四轮样张。
- `output/pdf/type-specimens-v0.2.pdf` 收录三种大字排法，`output/pdf/type-specimens-v0.3.pdf` 保留留白调整后的无标识版，`output/pdf/type-specimens-v0.4.pdf` 为带标识的四页 A4 版。v0.1 及两份 SVG 来自 `1a75ec9`。
- `output/html/wf-comma-in-print-v0.4.html` 保存原交互总览。下载后在浏览器打开，`#wf-red-press` 内的 `.rp-identity` 切换 v0.4 和 v0.3，`.rp-turn` 控制桌卡正反面。

## 3. 契约与联动影响 (Contracts & Side Effects)

仅归档品牌文档与独立样张。交互总览自行保存查看状态，不接入产品。网站和安卓端的函数、路由、选择器、登录、API、SQLite 与客户端存储均未改动。无静态资源缓存号 `?v=` 或 `aliyun-backend/site-knowledge.js` 联动。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check` 与 `npm test` 通过。使用主工作区相同锁文件下的依赖，测试结束移除临时链接。
- 检查 README 品牌区和共识文档的 16 处链接。两份 SVG 与原图逐字节一致，四轮 PDF 分别为 7、8、4、4 页。新增三份 PDF 与本轮原件一致，v0.4 四页的尺寸、文字和字体嵌入检查通过。
- 总览通过脚本静态检查，导出包内原始交互内容一致，19 张内嵌图均可解码。原稿已在宽窄屏检查场景切换、标识开关与桌卡翻面。
- 基于 `1a75ec9`，经 `codex/wf-brand-roadmap-v1` 合入 `main` 并推送 GitHub。`committed-local` 表示仅通过 Git 交付。未部署阿里云，无线上登录验收事项。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 设计阶段暂告一段落。以 v1.1 共识和 v0.4 样张为本轮参考，保持独立逗号原有轮廓，保留既有品牌路径和纲领。
- 尚未实物打样。样张中的具体字体、字号、屏幕色值、活动和价格不构成产品配置或业务承诺。
