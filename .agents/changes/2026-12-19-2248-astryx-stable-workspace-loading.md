---
timestamp: "2026-12-19 22:48:07 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "c925599"
summary: "三页登录检查预留标题和导航位置，稳定流浪小说书架与预览切换"
files_changed:
  - "index.html"
  - "life.html"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 三页登录检查预留标题和导航位置，稳定流浪小说书架与预览切换

## 1. 变更背景与目标 (Why)

桌面等待登录时使用未展开的大标题，拿到会话后标题、导航和摘要一起重排。书架的加载提示也会在内容到达时挤动第一行。借鉴 [Meta Astryx Skeleton](https://github.com/meta/astryx/blob/main/docs/specs/components/Skeleton/Skeleton.spec.md) 对内容几何位置的保留方式，用本站主题色预留真实行高。

## 2. 核心改动定位 (Where & What)

- `site-writing.css` 的 `:root[data-session-state="pending"] #main:has(> .module-area.hidden)` 共享桌面网格，窄屏竖屏按摘要、间距、导航预留高度。伪元素不可点击，减少动态效果时停止等待动画。
- `wf.css` 的 `.lobby-pending #lobbyShelf` 将状态提示放在占位内。`wf.html`、`.story-loading` 和 `wf.js` 的 `refreshLobby` 切分初始、成功与失败状态。只在未选择作品且请求失败时显示重新加载指引。
- `scripts/test-site-ui.js` 增加会话延迟控制和三个工作区的几何断言。`scripts/smoke-test.js` 及续写、接力两组相关测试同步资源版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 首页、流浪小说、每日练笔、人生进度条和世界书五个 HTML 统一引用 `site-writing.css?v=20261219-load1`，小说同步 `wf.css?v=56`、`wf.js?v=64`。
- 仅表现层变化。接口、登录状态机、数据库、存储、业务操作入口与 CORE_GUIDE 无变更，无 Android 发布。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 六套浏览器检查通过。
- 独立本地测试账号在 Chromium 和 WebKit 下模拟会话与列表延迟，覆盖 320 到 1440 像素、横竖屏、列表失败与重试。检查等待时不发出业务请求，加载完成后占位消失、手机直链正文保持原位。
- Chromium 同一数据和慢网条件、减少动效、无未读通知，1280×800 布局偏移累计值分别由小说 0.6300、练笔 0.6763、人生 0.7182 降至 0.0051、0.0020、0.0013，小说 390×844 由 0.0847 降至 0.0134。属于本地实验数据。
- **线上部署状态**  `deployed-aliyun`，网站代码 `b0b35a7d6f` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r30-b0b35a7d.KeKAm6Ti`。
- 静态发布，未重启服务。10 个发布文件逐个比对 SHA-256，五个 HTML 带旧缓存标识返回 200，使用新标识返回 304。公开入口共 6 个地址、22 个静态资源与代码一致，4 个健康和配置接口正常。
- 发布后 Chromium、WebKit 复查桌面和平板三页、窄屏五页，验证游客注册、找回密码、垃圾箱提醒与返回入口，无脚本错误或资源错误。当前没有可用的线上真实登录，登录后界面仅在隔离环境验收，未发送邮件或写入线上数据。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 仅在确认会话前且模块隐藏时放置占位。导航高度、标题、摘要断点后续需与就绪态联动，保留访客表单、离线重试和深链的可访问焦点。
- 未读通知弹窗的高度变化是独立场景，不在上述测量结果内。
