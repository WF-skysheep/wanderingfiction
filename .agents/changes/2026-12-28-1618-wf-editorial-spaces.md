---
timestamp: "2026-12-28 16:18:59 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "ed2be4f"
summary: "首页只刊站内授权故事与黑白摄影，内页接入公开阅读、私人书房和专注写作"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/004_public_reading.sql"
  - "aliyun-backend/migrations/005_featured_photo.sql"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/routes/worldbooks.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-novel.css"
  - "comma-shell.css"
  - "comma-shell.js"
  - "docs/brand/marks/wf-comma-ink.woff2"
  - "edition.css"
  - "edition.js"
  - "home.css"
  - "home.js"
  - "index.html"
  - "life.html"
  - "paca.html"
  - "package.json"
  - "practice.html"
  - "scripts/build-comma-font.py"
  - "scripts/comma-preview.js"
  - "scripts/comma-preview/seed.js"
  - "scripts/comma-preview/tools.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-studio-ui.js"
  - "scripts/test-writer-lock-timeout.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "site-account.js"
  - "site-focus.css"
  - "site-focus.js"
  - "site-notices.js"
  - "site-photos.js"
  - "studio.css"
  - "studio.html"
  - "studio.js"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 首页只刊站内授权故事与黑白摄影，内页接入公开阅读、私人书房和专注写作

## 1. 变更背景与目标 (Why)

按《品牌构建路径》《品牌纲领》《视觉共识》v1.2 和用户二次确认调整预览。首页只刊站内已有故事的编辑精选，阅读作品后才出现功能入口。保留默认朱砂红逗号，专注时同字色并隐去页边标记。将六幅现有黑白照片与六篇站内样篇配对。所有操作仅在本机预览和隔离测试内进行。

## 2. 核心改动定位 (Where & What)

- `index.html`、`edition.js` 的 show / illustrate / fetchPage 与 `edition.css` 负责首页。正文摘自接口首笔，cuts 只给本机六篇指定断行。只请求公开精选，不加载账号、通知或进度。读下去、点图文均进全文，支持键盘与触摸翻页，返回刷新授权。无图时恢复纯文字，精选为空或读取失败时提供其他故事入口。
- `site-photos.js` 声明六个图片键、替代文字和原选片建议焦点。电脑拱窗，手机横图。选片为现成 WebP，不再修改照片。预览脚本仅精确暴露六个 /photos/*.webp 路径，文件取自 Git 忽略的 work/comma-preview/photos/。未在公开仓库中收录个人图片、底片、数据库或本机绝对路径。
- `shelf.html`、`home.js`、`home.css` 管理 #meet、#openBook、#bookLines、#photoDesk。公开阅读、逐段署名与 AI 开篇提示、标记段落、本机收藏、字号和书架筛选。#staffPick 和 #savePhoto 仅编辑可见。书架会话通过 site-notices.js 的 wf-shelf-session 复用，服务端再次检查角色。
- `comma-shell.js` 的 showView、showList、openRequested 及站内各页顶栏提供创造、相遇、生活和我的书房。?desk=1 直达书房。#privateDay 只在个人区，提醒默认仅红点，账号菜单可切换关闭或弹窗。site-account.js 保持菜单交互。
- `studio.html`、`studio.js`、`studio.css` 实现独自写作、卷章、版本、素材、导出、日记、灵感、跨标签冲突保护和离线保存。?new=1、?kind=note、?kind=journal、?library=1、?id= 跳转。不会自动发布私稿。
- `wf.html`、`wf.js` 的 renderPublicReading、bindPublicReading 及 comma-novel.css 提供当版授权、撤回、公开署名与接力规则，补充 AI 提示、选区恢复和登录回跳。site-focus.js / site-focus.css、comma-shell.css、scripts/build-comma-font.py 为公开全文、开篇、续写、阅读、练笔及独立写作提供一致的标点和专注样式。专注使用同轮廓的单色字体，无需改写原文。书页圆印单独用于页尾。
- `aliyun-backend/wf-app.js` 注册 routes/public-reading.js。projects-collaboration.js 提供作者侧授权状态，worldbooks.js 的创建逻辑记录新开篇来源。scripts/comma-preview.js 初访保持访客，/__preview 可切换演示角色。scripts/comma-preview/seed.js 只初始化精确匹配的原样篇。更新本机角色页、冒烟、UI 与兼容测试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `db.js` 为 continuations 加可空 ai_assisted，历史来源不推断。004_public_reading.sql 创建 public_reading_consents、public_reading_features、public_reading_stories 视图及变动触发器。005_featured_photo.sql 为精选添加可空 photo，db.js 通过列检查兼容已有库。撤回、注销、改名、增删或变更正文都会撤下该版本，重新授权不自动恢复精选。
- `GET /wf/api/projects/:id` 为执笔者提供 publicReading。POST 同路径加 /public-reading，传 approve、version、byline，撤回只传 approve=false。全员同意才允许匿名 GET /wf/api/public/stories?featured=1&page=N 或 /wf/api/public/stories/:id。列表返回 stories、hasMore，省略 featured 时读公开书架。内容只含公开字段，响应 no-store。
- `POST /wf/api/admin/featured/:id` 传 featured 布尔值与可选 photo 键。换图保留入选时间，身份、已公开条件与白名单均由服务端校验并记录审计。墨滴置顶不影响精选。
- 本机存储以账号或 guest 分区，wf_public_shelf_v1 保存书名及 ID，wf_public_position_v1 仅保存笔和段的位置。wf_public_font 为字号，wf_notice_mode 按账号保存 dot/off/popup。私稿使用 IndexedDB wf_studio_v1，配合 wf_studio_index_v1、wf_studio_last_v1 和同标签页 wf_studio_rescue_v1。访客分区在同浏览器内共享，不提供跨设备同步或加密。Cookie 契约不变。
- 缓存同步为 edition、site-photos、studio、site-focus 各 v=1，home.css?v=comma4，home.js?v=2，comma-shell.css?v=4，comma-shell.js?v=2，site-notices.js?v=entry15，site-account.js?v=2，wf.js?v=76，comma-novel.css?v=2。原红色专字 v=2，单色 wf-comma-ink.woff2 与本机图片 v=1。site-knowledge.js 的 CORE_GUIDE 与扫描页面、ai-provider.js 模拟助手及测试同步。

## 4. 验证与发布状态 (Verification & Deploy)

- npm run check、npm test、npm run test:ui 全部通过。scripts/test-public-reading.js 检查全员同意、旧库升级、撤回、分页和换图顺序。test-site-ui.js 覆盖作者提交、编辑配图、访客打开全文和书签、专注、图片缺失回退。test-studio-ui.js 覆盖 105000 字、历史、离线与账号隔离。浏览器测试使用隔离账号和库。
- 本机预览核对 6 篇 18 笔、图文一致性、六张文件逐字节比对，实看日夜模式、320×568、390×844、568×320、1280×720。升级前保留本机数据库备份。未操作生产账号或内容。
- Git 基准 ed2be4f，变更和交接记录一同提交并推送到 codex/wf-comma-preview。状态 committed-local。未改 main、未部署阿里云、未做线上登录验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 首页只允许使用已授权的编辑精选。不可回退为登录大厅、付费置顶、草稿预览、硬编码故事或个人指标。公开阅读不等同于出版、广告或改编授权。接力必须由用户明确领笔。不得对真实作品执行演示授权。
- 首次演示配图为沿线停靠 / cape、无用之物 / gate、两碗饭 / bench、理发 / angler、第五小节 / window、验房 / cat。初始化标记 demo-public-shelf-v1 与 demo-featured-photos-v1 防止重启覆盖撤下和撤回。旧演示库只给原有未调整的精选补图。
- 本机使用 node scripts/comma-preview.js 48637。六个 WebP 仅在本机，干净检出默认纯文字。不要公开提交照片、挂载整个 work 目录或上传演示库。后续若单独获准上线，需另行准备获准公开的图片、页面及接口映射，并按项目规则做生产验收。
