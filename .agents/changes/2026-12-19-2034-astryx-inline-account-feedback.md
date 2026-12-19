---
timestamp: "2026-12-19 20:34:16 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "cf23da8"
summary: "账号表单就近纠错，发信回执紧贴验证码并保留垃圾箱提醒，横屏自动露出提示"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 账号表单就近纠错，发信回执紧贴验证码并保留垃圾箱提醒，横屏自动露出提示

## 1. 变更背景与目标 (Why)

窄屏注册时，邮箱与图形码的错误文字原本出现在表单末尾，320px 下分别离输入框 308px、200px。改正后旧错误还在。参考 [Meta Astryx 的 FieldStatus 规范](https://github.com/meta/astryx/blob/main/docs/specs/components/FieldStatus/FieldStatus.spec.md)，将就近纠错提示与收信状态拆开，保持原生表单和站点色板。

## 2. 核心改动定位 (Where & What)

- `wf.js#authIssueText`、`showAuthIssue`、`clearAuthIssue` 和 `.account-panel form` 的 invalid 监听保留原生校验。只引导修正首个问题，编辑即清除。邮箱收码框保留原 `aria-describedby` 提醒。
- `wf.html`、`wf.css` 的 `.auth-field-issue`、`.auth-delivery`、`.email-validity` 和 `.auth-status` 分离错误与成功通知，窄横屏按列显示登录反馈。空区域脱离布局并保留播报通道。
- `wf.js#sendEmailCode` 仅发信时检查图形码长度，`deliveryNotice`、`showDeliveryResult` 管理成功、换邮箱与换回原地址。`applyAuthConfig` 同步隐藏区输入状态。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 引用 `wf.css?v=50` 和 `wf.js?v=59`。`aliyun-backend/site-knowledge.js` 与 `ai-provider.js` 同步输入提示、图形码位数和修改邮箱后的指引。
- 四位图形码对应 `aliyun-backend/email-auth.js` 现有常量，邮件验证码六位，仍由后端验证。只在当前页内存里比较发送地址，不写本地存储。无 API、数据库或 Android 改动。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、站点、续写、协作、接力引用、人生、练笔浏览器回归通过。`scripts/test-site-ui.js` 补充首错、修改、保留收信提醒、图形码不完整和换邮箱检查。`scripts/test-writing-guide.js` 校验指引。冒烟、接力和续写脚本核对新缓存号。
- 本地隔离 Chrome 与 WebKit 各 11 种尺寸，合计 242 次字段检查，错误距离分别缩到 10px、8px。最初 WebKit 有 12 次露不全，添加留白并就近定位后复测全部通过。
- 三种收码表单分别覆盖 5 种尺寸发信前与倒计时中，模拟失败重试、切换面板、慢回执、换邮箱、重发、重选已填内容。未向外部发信。
- **线上部署状态**  `deployed-aliyun`，网站代码 `d7bff759fb` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r22-d7bff759.owRV3fJM`。
- 阿里云部署前已备份 SQLite 并检查完整性。文件哈希与推送一致，公开 6 个页面地址、22 个资源地址与服务健康检查通过，wf.html 旧 ETag 返回 200，新 ETag 返回 304。
- 线上匿名 Chrome、WebKit 通过 667px 横屏空登录、480px 横屏注册空邮箱、320px 找回空邮箱的提示、焦点和读屏关联测试。另验 4 种尺寸登录控件、两处垃圾箱提醒、4 条跨分区路径和助手上下文。全程无写入请求。
- 仍无可用的已登录浏览器连接。线上真实账号提交、换邮箱与实际收信未验，绑定只检查线上页面结构和本地隔离流程。同步更正上篇验收记录中助手收起副标题的条件，应按面板高度判断。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不能让图形码挡住最终提交。错误播报只针对当前项，邮箱提醒与过期时间应在发信前后均可见。切回输入中的页面不能由迟到的发送回执抢走焦点。线上真实账号验证需独立记录。
