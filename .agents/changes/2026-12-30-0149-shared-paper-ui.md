---
timestamp: "2026-12-30 01:49:42 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "5f8387b"
summary: "统一站内标题、页边距与主按钮，改善窄屏书房和写作工具的可读性"
files_changed:
  - "comma-daily.css"
  - "comma-novel.css"
  - "comma-shell.css"
  - "help.css"
  - "help.html"
  - "home.css"
  - "home.html"
  - "index.html"
  - "journal.css"
  - "journal.html"
  - "journey.css"
  - "life.html"
  - "paca.html"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-journal-ui.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-studio-ui.js"
  - "shelf.html"
  - "studio.css"
  - "studio.html"
  - "study.html"
  - "things.css"
  - "things.html"
  - "wf.html"
  - "worldbook.html"
---

# 统一站内标题、页边距与主按钮，改善窄屏书房和写作工具的可读性

## 1. 变更背景与目标 (Why)

站内标题字号、顶栏高度、按钮和页面左右起点不一致。书房“共同完成的故事”继承了普通小按钮样式，窄屏写作区会丢失名称，提示文字对比度低。沿用纸色、朱砂红和逗号标志，保留编辑精选封面、阅读正文和书写区各自的留白。

## 2. 核心改动定位 (Where & What)

- `comma-shell.css` 在 `html:root[data-appearance]` 定义 `--cf-width`、`--cf-bar-height`、`--cf-title-*` 与 `--cf-action*`，统一标题、焦点和昼夜主按钮。`journey.css` 调整 `.desk-head`、`.desk-side .finished-books>button`、`#toggleFinished` 展开标记及进度区。`things.css` 和 `home.css` 对齐征集页、访客目录及 `#hallOpening`。
- `comma-novel.css` 统一登录、开篇、接力操作，调整 `#projectDetail .project-name`、`#communityCreatorDetail` 和 `#historyRead` 的层级。`comma-daily.css` 对齐练笔出题、日常快加和完成态。
- `studio.css` 保留 `#deskBrand`，给工具更多点击空间，窄屏笔记返回入口显示“写作”，`studio.html` 保留完整可访问名称。`journal.css` 调整 `#weekday`、日历、底栏及键盘可用高度，`journal.html` 换为共用主题图标。`help.html` 与 `help.css` 接入顶栏及主题切换，反馈表单保持窄栏。

## 3. 契约与联动影响 (Contracts & Side Effects)

- HTML 引用同步升级 `comma-shell.css?v=7`、`journey.css?v=8`、`home.css?v=comma18`、`comma-novel.css?v=11`、`comma-daily.css?v=2`、`studio.css?v=6`、`journal.css?v=2`、`things.css?v=3`、`help.css?v=2`，含 `paca.html` 的共享样式引用。缓存断言见 `scripts/smoke-test.js` 与 `scripts/test-continuation-ui.js`。
- 无业务 JS、登录、同步、公开授权、API、SQLite、存储键或安卓变更。主流程及助手指引不变，无需修改 `site-knowledge.js`。反馈页继续仅用 `site-config.js` 和 `help.js`。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 和 `npm run test:ui` 通过。`scripts/test-site-ui.js`、`scripts/test-studio-ui.js`、`scripts/test-journal-ui.js` 增加档案行字体和高度、320px 写作和笔记工具栏、日记星期提示的回归检查。
- 隔离样例站对 19 个页面或状态检查 320、375、768、1360px 日间和 320、1360px 夜间共 114 组，未见页面横向溢出。抽查作品大厅、目录、书房、日记、灵感笔记、独自写作、创作历程、作者主页及反馈等截图。
- `2879018` 已先推送 GitHub main，再将 9 个 CSS 和 13 个 HTML 发布至阿里云 `/var/www/wanderingfiction`。发布前后校验 123 个文件，公网逐一比对 22 份响应与 Git 一致，健康检查正常。旧静态文件在 `~/wf-releases/wf-20261230-2879018/backup/site-before.tgz`，无需重启服务。
- 线上真实账号创建仅站内临时作品，核对正文和可见范围，发布并回读临时评论，删除该评论后回读空列表，再删除该作品并刷新搜索无匹配。21 张业务表验收前后摘要一致，测试标记检索无残留，SQLite 快检和外键检查正常。
- 线上实测桌面大厅和书房标题坐标均为 (60, 94)，字号 46.8px。书房档案行同为 46px 高、18px 宋体，展开正常。反馈页标题与页头纵向对齐，保留居中窄表单。手机尺寸和暗色样式在本地 Chrome 模拟视口检查。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留小屏写作工具区名称、专注模式和横屏压缩规则。书房折叠按钮受全局按钮选择器影响，改动后核对与相邻链接等高、等字形。
- 保留首屏编辑精选与阅读正文的独立布局。各入口按实际加载的样式同步改缓存号，不要给私人写作、日记和反馈页引入正文采集或全站助手脚本。
