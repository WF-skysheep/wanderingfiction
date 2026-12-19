---
timestamp: "2026-12-19 23:18:20 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "bdad7b9"
summary: "对齐消息中心的操作列，支持单条已读，翻页失败保留内容并修正迟到回执"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 对齐消息中心的操作列，支持单条已读，翻页失败保留内容并修正迟到回执

## 1. 变更背景与目标 (Why)

旧消息中心在 390×844 的手机上从高 136px 撑到 828px，翻页失败会清空整页，普通站内信无法只处理一条。参考 [Meta Astryx Table Inbox](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/table-inbox/page.tsx) 的行状态和独立操作，保留消息原文、日期及作品信息。

## 2. 核心改动定位 (Where & What)

- `wf.html` 的 `#msgModal` 统一为「消息中心」，顶部显示未读数，`#messagePage` 随底部翻页栏固定。`wf.css` 的 `.messages-modal`、`#messageBody`、`.notification` 用独立滚动区和桌面固定操作列，在窄容器将按钮放到来源右边，触控目标至少 44px。
- `wf.js` 的 `loadMessagePage` 在读取成功后才更新 `messageView` 及列表，重试保留条件，`messageRow` 使用转义文本。`readMessages`、`saveReadReceipt`、`refreshOpenMessages` 处理普通消息的单条已读、全部页已读、过滤后的补页及关闭重开时的迟到回执。`openNotificationTarget` 兼容外部直接调用，旧回执不跳转。
- `scripts/test-site-ui.js` 新增窄屏计数、延迟、翻页失败留位、只看未读和末页单条更新断言，保留 `scripts/test-continuation-ui.js` 的新旧评论直达和并发回执断言。`aliyun-backend/site-knowledge.js` 同步网页说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 改用 `wf.css?v=57` 和 `wf.js?v=66`，烟测及续写、接力脚本联动。接口、数据库、客户端存储和 Android 保持不变。
- 沿用 `GET /wf/api/messages?limit=20&offset=N` 及 `unread=1`。普通消息「标为已读」和打开目标使用 `POST /wf/api/messages/:id/read`。明确点「全部标为已读」才调用 `POST /wf/api/messages/mark-all-read`，覆盖所有页。入站摘要上的作品链接仍保留未读。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 均通过。恢复了重构中遗漏的通知直接调用路径，原有评论定位及旧回执检查通过。
- 隔离 SQLite + Chromium、WebKit 验证两主题、常规和减少动效、长标题和 270 条消息、空列表、320–1440px 和短横屏。相同数据下首屏完整条数在 1280×800 由 3 到 6，390×844 由 3 到 4，568×320 由 0 到 2。
- 模拟翻页失败、单条或全部写入失败、快速连击、末页仅一条、写入成功后补页失败、关闭重开、读写交错。验证保留 669px 滚动、写入一次、旧跳转失效、未读数与回读一致、Esc 关闭并还焦。
- **线上部署状态**  `deployed-aliyun`，网站代码 `437d4f4cb4` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r32-437d4f4c.yGG0MiEx`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 6 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`wf.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- `messageRequestId` 拦截过期请求，`messageRefreshNeeded` 仅在上次写入影响到新列表时补读，不能把失败的补页重试变回写入。保留评论 ID、段落 ID、旧评审 ID 及入队申请定位逻辑。
- 真实账号禁止清理历史未读，验证批量写入应使用隔离数据。账号切换、验证邮箱、阅读和接力权限规则不变。
