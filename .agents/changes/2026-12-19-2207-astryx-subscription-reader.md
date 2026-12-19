---
timestamp: "2026-12-19 22:07:37 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "9b8f457"
summary: "追更作品统一操作列，继续阅读直达本机断点，动态和追更独立加载重试"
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

# 追更作品统一操作列，继续阅读直达本机断点，动态和追更独立加载重试

## 1. 变更背景与目标 (Why)

追更卡片因摘要保留了模板换行和缩进，占用超过 300px，左右两列按钮随文字高度错位。「继续阅读」仅打开项目详情，阅读进度需要再点一次才能到达。参照 [Meta Astryx Inbox](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/table-inbox/page.tsx) 按内容区宽度收放操作列，沿用上一轮广场的列表结构。

## 2. 核心改动定位 (Where & What)

- `wf.html` 和 `wf.css` 的 `#communityActivityPanel`、`.subscription-row` 使用书名、状态、作者与摘要，操作固定右侧。内容区不超过 406px 时两项操作在下方并排。`看动态` 和 `回到追更` 仅两组都有内容时可见。
- `wf.js` 的 `readSubscription` 单独读取正文，按阅读请求号、当前视图和触发按钮校验。成功后与常规详情共用 `displayProjectDetail`，开启上层阅读器，普通关闭后回到原按钮与滚动位置。`#readerDetail` 主动去评论时关闭下层社区。点书名仍能单独看详情。
- `loadActivityList`、`loadCommunityActivity` 独立展示订阅和动态，各有加载、失败和重试状态。`unsubscribeProject` 按服务端确认更新列表及详情追更人数，刷新动态失败不恢复旧行。`creatorSourceKey` 通过动态类型、项目与时间区分原作者入口。
- `aliyun-backend/site-knowledge.js` 与 `ai-provider.js` 指明网页续读、取消、跳转及重试。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 网页 `wf.css?v=55`、`wf.js?v=63` 与缓存测试同步。沿用 `GET /wf/api/community/subscriptions`、`GET /wf/api/community/feed`、作品详情和 `DELETE /wf/api/projects/:id/subscription`，无接口、数据库、Cookie 或 Android 变更。
- 阅读位置沿用 `readerKey` 和 `savedPosition`，按登录账号和作品隔离，仅当前浏览器有效。`community-reader` 与大厅、普通正文请求分组取消，先成功读正文再切换选中书籍。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 和 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 通过。site-ui 增加单独的长篇，覆盖分区切换中断、两次点击只加载一次、恢复 280px、追更状态与人数。独立再跑两次均通过。
- 隔离 SQLite，Chrome 159 与 WebKit 27.2，320–1440px 纵横屏，纸色、夜色和正常动效、减少动态效果。使用 6 部追更作品验证按钮对齐，1280×800 首屏完整展示 2→4 部。另用 9 部作品验收分组故障隔离、延迟改选/退出、断点、进入详情、取消失败重试及关窗重开时的并发回执。
- 两款浏览器实测同段 520px 位置恢复。读至末尾后追加一段，回读时新增段落距阅读区顶约 12px。
- **线上部署状态**  `deployed-aliyun`，网站代码 `84e3bfee9a` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r27-84e3bfee.WIbFtC8G`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 7 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`wf.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 登录后验收须当前授权的真实账号与独立临时内容。禁止以匿名或模拟会话代替。
- 保留正常关闭阅读器与主动去详情的不同返回目标。取消追更与后续读取不能共用一次失败处理，不能因刷新失败把已经取消的作品加回。
