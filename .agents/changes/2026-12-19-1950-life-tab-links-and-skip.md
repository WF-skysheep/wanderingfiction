---
timestamp: "2026-12-19 19:50:26 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "fe8eaaf"
summary: "人生四分区支持收藏与登录回跳，五页跳到正文保留分区和焦点，不误加载练笔题库"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.html"
  - "life.js"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "site-config.js"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 人生四分区支持收藏与登录回跳，五页跳到正文保留分区和焦点，不误加载练笔题库

## 1. 变更背景与目标 (Why)

练笔档案可收藏并在登录后返回，人生进度条原先只有当天清单入口。键盘用户选择「跳到正文」又会将分区替换为 `#main`，从档案和商城跳回今日练笔并额外触发题库加载。统一直达行为和焦点，保护本地编辑现场。

## 2. 核心改动定位 (Where & What)

- `life.js` 的 `linkedTab`、`rememberView`、`setAuthGateMode`、`followTabLink` 和 `bootstrap` 处理登录前后的片段、历史条目、慢请求期间更改目标。`wf.js#getAuthDestination` 补四个明确的登录或绑定后返回地址。
- `site-config.js` 在 DOMContentLoaded 后处理五页 `.skip-link` 普通激活，焦点落到可见的选中标签或 `main`。保留原生 href 和修饰键操作。
- `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 和 `ai-provider.js#pickMockSiteAssistant` 同步网页收藏和回跳说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html#day`、`#goals`、`#review`、`#shop` 对应四个标签。用户点击或按方向键切换时替换当前历史记录，保留已有查询及无关历史字段。日期、所选目标与筛选仍按原账号历史恢复，输入仍只保存在原有草稿中。
- 首页、小说、练笔、人生、个人归档使用 `site-config.js?v=7`，`life.js?v=34`，`wf.js?v=57`。无新增 API、数据库或本地存储结构，无 Android 变更。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 通过，含邮件、练笔、目标、写作助手与接力用例。
- `site-ui`、`continuation-ui`、`collaboration-room`、`relay-reference`、`life-ui`、`practice-ui` 六组浏览器回归全部通过。
- 本地临时数据库表单登录，从目标转复盘可回原区，只请求一次复盘，未请求商店。Chrome 与 WebKit 已验证四个地址、登录文案、切换、慢响应中改片段、前进后退和刷新。
- 两引擎访客和本地已登录场景对比，跳转保持分区与历史长度，消除档案与商城误触发的题库请求。12 个尺寸连续旋转和阅读中换向未见吸顶位置漂移。
- **线上部署状态**  `deployed-aliyun`，网站代码 `69c33dfcd8` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r19-69c33dfc.Kx7BbjWf`。
- SQLite 发布备份检查通过，服务重载后健康。12 个文件摘要相符。5 份 HTML 旧 ETag 返回 200，新 ETag 返回 304，含根路径共 6 页和 22 个资源地址校验通过，四个健康与配置入口正常。
- 公网 Chrome 与 WebKit 访客只读验收五页。两个引擎均通过 390、320、667、1280px 下四个分区的跳到正文和登录去向核对，练笔档案登录引导、注册和找回密码的垃圾箱提醒也已复验。无页面和静态资源错误，无写入或真实发信。
- 当前环境不能连接原浏览器已登录会话，生产站表单登录后回跳、绑定及登录内操作待真实账号验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保持登录回跳只匹配列出的分区。新地址不携带任务或用户数据。不把日期或编辑内容放入 URL，避免追加大量历史记录。不要让跳到正文改写分区或间接启动出题。
- 真实登录需使用现有浏览器登录态，本地临时登录不计为线上登录验收。
