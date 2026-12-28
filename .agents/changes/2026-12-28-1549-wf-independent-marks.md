---
timestamp: "2026-12-28 15:49:47 +08:00"
scope: "tooling"
deploy_status: "committed-local"
base_commit: "cb5da49"
summary: "固定 WF 视觉共识 v1.2，原版红逗号负责品牌识别，棱角版书页圆印负责正式署名，两枚标识独立使用"
files_changed:
  - "README.md"
  - "docs/brand/examples/book-and-card.jpg"
  - "docs/brand/examples/colophon.jpg"
  - "docs/brand/examples/focus.png"
  - "docs/brand/examples/shop-sign.jpg"
  - "docs/brand/examples/writing.png"
  - "docs/brand/marks/wf-book-seal-reverse.png"
  - "docs/brand/marks/wf-book-seal-reverse.svg"
  - "docs/brand/marks/wf-book-seal.png"
  - "docs/brand/marks/wf-book-seal.svg"
  - "docs/brand/marks/wf-comma-square.png"
  - "docs/brand/marks/wf-comma.png"
  - "docs/brand/wf-visual-principles-v1.md"
---

# WF 独立标识及用途定稿

## 1. 变更背景与目标 (Why)

用户确认保留原版红逗号和棱角版 WF 书页圆印，各自独立使用，要求将原稿及分工并入主分支。红逗号传递品牌气质，圆印承担正式署名。两枚标识没有固定的组合关系。

## 2. 核心改动定位 (Where & What)

- `README.md` 的品牌区链接到视觉共识 v1.2、两枚原稿及应用示例，原来的四页印样和交互总览归入排版档案。
- `docs/brand/wf-visual-principles-v1.md` 第一节明确标识用途、独立使用方式和图稿下载入口，第三节说明店招、封面、出品页和写作页的使用场景。第四节保留「街头大字」历史排版。
- `docs/brand/marks/` 沿用 `wf-comma.svg` 和 `wf-comma-square.svg`，补入对应 PNG。收录 `wf-book-seal` 和 `wf-book-seal-reverse` 两种圆印，各含 SVG 和 PNG。
- `docs/brand/examples/` 收录《两碗饭》书封与名片、店招、出品页、写作页、专注写作共五张样图。

## 3. 契约与联动影响 (Contracts & Side Effects)

本次仅更新仓库品牌文档和静态示例。未涉及产品函数、路由、选择器、API、数据库、登录或客户端存储。网站及安卓端不引用新增文件，静态缓存号 `?v=` 与 `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 均无需联动。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test` 和 `git diff --cached --check` 通过。验证使用相同锁文件的主工作区依赖，测试后已移除临时链接。
- README 品牌区和视觉共识的 31 处相对链接均有效。4 份 SVG、4 份 PNG、5 张使用示例与用户确认的素材包逐字节一致。已核对 SVG 路径数量和颜色、位图尺寸及透明通道。
- 基于 `cb5da49`，通过 `codex/wf-brand-roadmap-v1` 合入 GitHub `main`。发布状态为 `committed-local`，未部署阿里云，无线上登录验收事项。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 新应用取用第一节的独立原稿，保留原版逗号轮廓及圆印的锐角和开口。圆印署名与作者署名分开。v0.4 样张保留以供排版参考。
- 应用示例未做实物打样。品牌构建路径和纲领保留原文，写作页示例未改变线上产品。
