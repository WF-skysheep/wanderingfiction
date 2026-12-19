---
timestamp: "2026-12-19 20:23:09 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "b70e693"
summary: "参考 Meta Astryx 统一三页账号入口，先选分区再登录，保留导航和助手上下文"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.css"
  - "life.html"
  - "life.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "site-assistant.js"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 参考 Meta Astryx 统一三页账号入口，先选分区再登录，保留导航和助手上下文

## 1. 变更背景与目标 (Why)

访客从练笔或人生进入登录时，原先的介绍和列表无法选择去向，跳转后标题、当前导航与助手显示流浪小说。已登录用户打开旧登录链接也会落到小说大厅。参考 [Meta Astryx](https://github.com/meta/astryx/tree/af73d181ac24fc8f8d350261d81b94137adcee84) 的 login-split 模板按卡片宽度排版、Item 与 ListItem 的图标和描述结构，用网站现有的原生 HTML、CSS、JS 与图稿实现。没有新增运行依赖或导入品牌素材。

## 2. 核心改动定位 (Where & What)

- `site-writing.css` 以 `#main:has(.account-panel:not(.hidden))` 与 `@container entry-card` 控制两栏、单栏和页脚。`wf.css`、`practice.css`、`life.css` 移除重复的旧入口样式。
- `practice.html` 和 `life.html` 的 `#authGateIntro` 用真实链接直达其他分区。`practice.js#showGate`、`life.js#setAuthGateMode` 复用标签图标、排除主按钮已覆盖的去向，待绑定时隐藏普通访客路径。
- `wf.html`、`wf.js#getAuthDestination` 按目标页设置标题、横幅、导航和去向。`bootstrap` 在强制绑定检查之后按白名单返回。`site-assistant.js#setOpen` 在打开时取当前标题。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `index.html`、`wf.html`、`practice.html`、`life.html`、`worldbook.html` 统一 `site-writing.css?v=20261219-entry1` 和 `site-assistant.js?v=reply3`。三页各自 CSS 与 JS 依次为 `wf.css?v=49`、`wf.js?v=58`、`practice.css?v=11`、`practice.js?v=10`、`life.css?v=30`、`life.js?v=35`。
- `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE`、`ai-provider.js` 模拟助手回答同步登录入口。未扩展 next 允许范围，未改变 API、数据库、浏览器存储或 Android。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、站点、续写、协作、接力引用、人生和练笔浏览器测试通过。`scripts/test-site-ui.js` 覆盖本地复盘登录和已登录流水回跳，`test-practice-ui.js` 覆盖分区，`test-writing-guide.js` 检验指引，冒烟与接力脚本核对版本。
- 隔离 SQLite 下 Chrome 与 WebKit 分别覆盖 19 种尺寸、常规和放大字号、八个分区、触摸与键盘、四个已登录回跳场景。无额外大厅和练笔首页请求。桌面固定窗口内单独改卡片宽度四次，切换点正确。三页仅访客下载欢迎图。各端登录后 13 种窄屏对齐，旋转时吸顶无漂移。
- **线上部署状态**  `deployed-aliyun`，网站代码 `4d0800751b` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r21-4d080075.lL8EknCf`。
- 阿里云已对比部署前后文件哈希、备份 SQLite 并检查完整性，服务重载后健康。五页旧 ETag 返回 200，新 ETag 返回 304，公网 6 个页面地址与 22 个资源地址、健康及配置接口正常。
- 线上匿名 Chrome / WebKit 通过五页四种尺寸、人生四入口及跳正文、四条跨分区登录路径、注册和找回收件提醒。助手面板可用高度不超过 400px 时按原紧凑规则收起上下文副标题，验收区分竖屏可见和横屏内容正确两种条件。没有对线上发出写请求。
- 客户端更换后没有可用的已登录浏览器连接，线上真实账号登录、绑定和登录后返回仍待验收。未发真实邮件，线上绑定仅检查静态结构。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 共享页首需要区分会话检查、已登录、访客和待绑定状态。历史归档保留自己的布局。不要给模拟盘或历史归档新增首页入口。
- 线上实名登录按项目规则单独验收。未获取真实登录时不以本地或匿名结果代替。
