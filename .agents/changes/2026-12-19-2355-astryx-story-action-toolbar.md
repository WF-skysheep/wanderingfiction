---
timestamp: "2026-12-19 23:55:54 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "4be42d2"
summary: "作品详情分组排齐读写与追更操作，原位更新人数，保留弹窗焦点和翻页位置"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 作品详情分组排齐读写与追更操作，原位更新人数，保留弹窗焦点和翻页位置

## 1. 变更背景与目标 (Why)

参考 Meta Astryx 的 Toolbar 与 ButtonGroup 分组和键盘方式。作品详情五个操作在 390px 分三行，管理按钮在 980、1024px 窗口遇到已有阅读断点时会掉到下一行。追更成功原来重建整个正文，使已打开的阅读器失去返回目标。慢网追加书卡时，上一轮禁用书架锚点还会影响已经手动翻回列表的人。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `renderProjectDetail`、`projectIcon`、`bindStoryToolbar`、`readerActionLabel`、`bindProjectActions` 和 `closeReader`。正文操作分为读写组和追更、团队、置顶、管理组。键盘用 Tab 进出，方向键、Home、End 组内移动，Esc 收管理面板。继续阅读保留段号，成功接笔后编辑器关闭回到继续写作。
- `updateSubscriptionControl`、`writeSubscription`、`toggleProjectSubscription` 和 `unsubscribeProject`。详情和追更列表共用写入回执，更新同作品的摘要、详情、人数和正在读取的详情。保持已有按钮与正文节点，重复点击只写入一次。
- `keepStoryDuringLobbyUpdate`、`restoreStoryTop` 和 `renderProjectBriefList` 分别在提示和书卡变化前后校准位置。`wf.css` 的 `.story-entry #projectsPanel` 只去掉直达正文时的入场位移，仍然淡入，不再禁用书架原生滚动锚点。
- `wf.css` 的 `story-actions` 容器、`.story-primary` 和 `.story-tools`，`aliyun-backend/site-knowledge.js` 网页操作栏提示。验收脚本补充操作区回归、追更切换和滚入列表时追加书卡。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 使用 `wf.css?v=59` 和 `wf.js?v=68`，同步 smoke-test、test-continuation-ui 和 test-relay-plaza。作品管理、领取、消耗和追更权限不变。继续使用 `POST / DELETE /wf/api/projects/:id/subscription` 的 `isSubscribed` 和 `subscriberCount`，没有新增写操作或变更数据库、存储格式、Android。
- 读写组始终靠前，管理命令默认收起。按正文容器而非窗口宽度调整按钮，空间有限时收起装饰图标，保留操作文字。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 浏览器专项通过。
- 本地 Chromium 与 WebKit 各覆盖 7 种身份或作品状态 × 15 种视口，另测夜间、窄分栏、阅读进度、已结束的作品与管理操作。普通读者 390 宽操作区 144→94，568 宽 144→44，管理员 980、1024 宽 90→44。按钮高 44，管理入口没有单独换行。
- 两引擎隔离 SQLite 登录检查接笔、草稿、弹窗回焦、追更和取消、模拟 503 后重试、延迟写入期间打开阅读器或切换作品、旧详情响应晚于取消追更返回。追更筛选下切换再恢复，原 WebKit 按钮位置偏移最多 130px，修后四种视口偏差不超过 1px。
- 展开书架异步追加至 160 部作品，检查标题、读到半途、从详情返回、向上主动翻回、转屏，双引擎通过。长篇直链每个浏览器各 27 次无明显偏移。
- **线上部署状态**  `deployed-aliyun`，网站代码 `ec9a53fba9` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r34-ec9a53fb.Au8WOkdA`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 6 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`wf.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 追更回执不要用 `renderSelectedProjectDetail` 整卡替换，保留对话框触发节点和用户输入。慢详情的返回值不能覆盖更新的追更回执。不要在工具栏移动焦点时触发接笔、花墨滴或管理操作。
- 避免在整个 `#projectsPanel` 禁用滚动锚定。用户可能已翻回书架，在异步翻页时必须保留当前书名的位置。`.story-entry` 从详情返回后仍可能保留。
- 测试数据都在隔离环境，线上验收边界单独记录。
