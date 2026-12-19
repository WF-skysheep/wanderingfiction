---
timestamp: "2026-12-19 19:15:50 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "3975d70"
summary: "修正邮件验证码收到后仍需第二张图形码的提交阻塞，重发按真实时间倒计时，保留垃圾箱提醒"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "wf.html"
  - "wf.js"
---

# 修正邮件验证码收到后仍需第二张图形码的提交阻塞，重发按真实时间倒计时，保留垃圾箱提醒

## 1. 变更背景与目标 (Why)

收到邮件后，一次性图形码会清空，原来的 required 造成浏览器拦下注册、密码重设和绑定的最终提交。手机切到邮箱还会让倒计时变慢。

## 2. 核心改动定位 (Where & What)

- `wf.html` 三组 `.captcha-row`、`#regEmailCode`、`#resetEmailCode`、`#bindEmailCode` 与垃圾箱提示。图形码只在请求发信时校验，最终提交仍要求六位邮件码。
- `wf.js` 的 `applyAuthConfig`、`loadCaptcha`、`sendEmailCode`、`startSendCooldown` 管理校验、一次性图形码、按需重发、焦点、页面恢复以及修改地址后的提示。失败时换图，成功后收起图形行，再次主动发送才换图。
- `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE`、`ai-provider.js` 的本地答复和 `scripts/test-writing-guide.js` 同步查收、有效期及重发步骤。
- `scripts/test-site-ui.js` 覆盖三处浏览器校验和重发，`test-continuation-ui.js`、`test-relay-plaza.js` 更新缓存约束。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.js?v=55`，`wf.css?v=46` 不变。助手文案随服务重载。无 APK 改动。
- `POST /wf/api/auth/email/send-code` 仍按用途校验图形码。最终身份验证、邮件服务、接口、限流、数据库、Cookie 与存储均未改动。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 通过。站内助手用例 8/8。
- 隔离的 Chromium、WebKit 均复现修前 3 个表单被图形码拦截。修后 6 位码可触发 1 次提交，缺码仍拦截。自测 320×568、390×844、480×320、667×375、1280×720 无横溢。
- 本地模拟发信成功、失败、重复点击、修改邮箱、返回登录、延迟回执、后台切换、重发和选中旧码。仅隔离数据库和本地邮件测试，未实发。
- **线上部署状态**  `deployed-aliyun`，网站代码 `6a8f1d7af5` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r16-6a8f1d7a.i1n8mnju`。
- 备份 SQLite 并通过完整性检查，服务重载后健康接口正常。6 个发布文件 SHA256 一致，旧页面 ETag 200，新 ETag 304，6 个网址及 22 个静态资源、认证配置与助手状态检查通过。
- Chromium、WebKit 匿名线上访问五页，练笔档案登录回跳提示正确，注册、忘记密码可见垃圾箱提醒，三处 HTML 均保留 6 位邮件码限制，不再要求图形码参与最终提交。无页面异常、资源错误或写请求。原登录窗口不可用，绑定仅核对线上 HTML，真实登录、实际发信与完整线上提交未验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要把图形码重新加入最终表单的必填集合。重发需用户确认并填写新图形码，不应清空已填邮件码、抢走其他字段的焦点或向修改后地址误报已发送。
- 线上不为测试发信、修改个人账号或重置密码。绑定实机流程需要可用的真实登录及专用邮箱。
