---
timestamp: "2026-12-20 13:21:10 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "b4aa917"
summary: "小说改为页内四分区，返回保留原书、筛选和焦点，三个工作区统一账号与消息入口"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.html"
  - "life.js"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "site-notices.js"
  - "site-tabs.js"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "site-account.js"
  - "site-novel-tabs.js"
---

# 小说改为页内四分区，返回保留原书、筛选和焦点，三个工作区统一账号与消息入口

## 1. 变更背景与目标 (Why)

第三阶段解决从接力广场返回时直接离开小说、栏目重复、账号操作与分区混排和后加载书架遮住正文的问题。小说、练笔和人生采用相同的四个分区位置，个人资料、消息与账号操作不占用分区位置。

## 2. 核心改动定位 (Where & What)

- `wf.html`、`wf.css` 的 `#mainNav`、`#lobbyPanel`、`#communitySections` 和 `.relay-card` 把作品大厅、接力广场、追更动态、我的作品放到页内。宽屏双栏，窄屏保留两组内容的跳转，作者名片和个人资料继续用原生对话框。
- `site-novel-tabs.js` 的 `createNovelTabs` 和 `wf.js` 的 `renderNovelSection`、`closeCommunityCreatorDetail`、`readSubscription`、`readerDetail` 负责历史、焦点、作品恢复及追更阅读。阅读器普通关闭不重建大厅原文。`restoreStoryTop` 按正文的滚动留白处理书架迟到。
- `site-account.js` 的 `wf-session` 订阅与 `bindLogout` 连接 `wf.js`、`practice.js`、`life.js`。`site-writing.css` 管理页头菜单与触控范围，`site-tabs.js` 保持吸顶，`site-notices.js` 避免账号直达时重复弹窗。
- `aliyun-backend/site-knowledge.js` 和 `ai-provider.js` 同步网页入口与助手回答，保留安卓版原入口。`scripts/test-site-ui.js` 检查分区、追更与服务端写入，协作、续写、接力、助手及冒烟测试同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 五页引用 `site-writing.css?v=20261220-nav1`、`site-notices.js?v=entry13`。三个工作区引用 `site-account.js?v=1`、`site-tabs.js?v=4`。小说新增 `site-novel-tabs.js?v=1`，配套 `wf.css?v=61`、`wf.js?v=72`、`practice.js?v=17`、`life.js?v=41`。
- `wf.html#plaza`、`#activity`、`#works` 可直达。从大厅进列表增加历史记录，列表之间替换当前记录，打开详情可再退回原列表。`?panel=messages` 和 `?panel=profile` 打开后移除参数。搜索、原作品、滚动和焦点只保存在当前文档。沿用单次账号校验及退出接口，不修改数据库、登录凭据或存储键。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及六组浏览器回归通过。临时测试库回读确认双击只发一次追更请求且只留一条追更，取消追更后同步更新筛选。
- Chrome 159 与 WebKit 27.2 本地真实临时账号检查三页 20 组视口的导航对齐，并单独检查页头临界宽度、手机横屏、未读提示、账号直达及退出。复核 25 和 219 部作品动态分页，续写第 10、21 段与赠礼第 11 段、旧消息及段落已删除的定位。
- 两种浏览器验证查询和筛选、返回与前进、刷新后返回、创作者焦点、追更阅读断点和回到详情。12 部作品样本，1366×768 首屏完整显示 4 条待续作品，390×844 显示 3 条，操作右缘一致，按钮高至少 44px。
- **线上部署状态**  `deployed-aliyun`，网站代码 `b624fb11ea` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r43-b624fb11.WiZEZ6RY`。
- SQLite 在线备份通过 quick_check，PM2 重载后 18 个文件 SHA-256 与提交一致。公网六个地址、24 个资源地址和四个接口正常，五个 HTML 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome 与 WebKit 线上桌面、手机模拟访客检查通过。核对注册和重置密码的垃圾箱提醒及回跳，未发信、未写入。没有可用线上登录，账号操作、追更读写及交互通过本地临时账号验收，未操作已有线上作品、评论或用户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要让关闭阅读器间接换掉大厅作品。只有明确进入详情才使用追更作品替换原选择。WebKit 点按可能不聚焦按钮，分区离开前应记录实际入口。
- `#accountMenu` 用 `:not([hidden])` 控制显示。未绑定邮箱时仍提供独立退出入口，不读取业务数据。内联浏览器夹具先加载账号与分区脚本，调整版本需要同步 `scripts/smoke-test.js` 与 `scripts/test-relay-plaza.js`。
