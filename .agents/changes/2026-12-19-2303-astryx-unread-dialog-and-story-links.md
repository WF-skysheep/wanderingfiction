---
timestamp: "2026-12-19 23:03:02 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "65deb14"
summary: "未读弹窗固定操作区，消息链接直达作品，修复短书架在手机横屏推走正文"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.html"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "site-notices.js"
  - "site-writing.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 未读弹窗固定操作区，消息链接直达作品，修复短书架在手机横屏推走正文

## 1. 变更背景与目标 (Why)

入站后未读通知响应迟，加载、翻页及失败时弹窗和按钮一起挪动。390×844 下 21 条消息的稍后再看从 y=450 移到 653。作品标题跳转后同一弹层又占住焦点。参考 [Meta Astryx Dialog](https://github.com/meta/astryx/blob/main/docs/specs/components/Dialog/Dialog.spec.md) 和 [ListItem](https://github.com/meta/astryx/blob/main/docs/specs/components/List/ListItem.spec.md)，保留本地主题，固定标题与操作区，消息区域独立滚动。

## 2. 核心改动定位 (Where & What)

- `site-notices.js` 的 `noticeItem` 通过文本节点分行显示标题、时间及正文。`showUnread` 按初始条数预留空间，加载、失败与成功都固定底部。初次聚焦标题，翻页聚焦新内容，重试时保留可操作焦点。`site-writing.css` 的 `.entry-notices:not(.session-guard)`、`.entry-notices-list` 和 `.entry-notices-progress` 限定布局，手机按钮 44px，短横屏减小内边距。
- `check` 在已登录可用的小说页遇到未读列表的作品链接，消费 `from=notice`，直接进入对应作品，不写已读。`wf.js` 的 `renderProjectBriefList` 在直达标题有焦点时同步补偿书架变高或变矮，避免 WebKit 提前钳制滚动范围后误判为用户已滚动。
- `scripts/test-site-ui.js` 覆盖 225 条里 21 条早期未读、延迟失败、操作区位置、翻页、直接阅读及短书架换入当帧的位置。更新缓存测试及 `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 五个 HTML 统一 `site-writing.css?v=20261219-notices1`、`site-notices.js?v=entry11`，`wf.html` 更新 `wf.js?v=65`。仅在带有 `project` 的对应小说入口消费跳转标记，普通打开仍展示消息。
- 沿用 `GET /wf/api/messages?unread=1&limit=20&offset=…`。仅点击「全部标为已读」才调用 `POST /wf/api/messages/mark-all-read`，包含未加载页。未修改服务接口、数据库、登录门禁、设备存储或 Android。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 以及 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 浏览器检查通过。
- 隔离本地 Chromium、WebKit 测试 320–1440 像素的纸色、夜间、横竖屏、长标题、1/2/3/21 条未读。延迟请求、关闭、首屏或翻页失败重试、已读失败重试及作品直达均覆盖。390×844 第一次加载到末页按钮 y=665 保持不变，未读数和红点保留。
- 模拟短书架、延迟书架和进度条，WebKit 原先 22 次有 7 次偏离目标 2px 以上，修复后两个引擎各 22 次无偏移超限。另测阅读中滚动、搜索返回、转屏、空书架与重试。
- **线上部署状态**  `deployed-aliyun`，网站代码 `9d4f7a4a26` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r31-9d4f7a4a.Lmk66nvI`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 11 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`index.html、wf.html、life.html、practice.html、worldbook.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要改动 `.session-guard` 的焦点恢复或将未读正文放入 innerHTML。不要按普通作品链接全局关闭入站提醒。保留 `noticeVersion` 的失效保护，延后到达的请求不得重开弹窗。
- 用户移动焦点、搜索或换书后不要强制拉回正文。真实账号验收不能清除原有通知或改动原有作品。
