---
timestamp: "2026-12-30 01:28:12 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "bb2e8fb"
summary: "作者主页展示合写作品和摘句，完结作品可逐笔回看，编辑精选按周选稿"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/014_editorial_picks.sql"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-novel.css"
  - "edition.css"
  - "edition.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "index.html"
  - "journey.css"
  - "journey.js"
  - "life.html"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "study.html"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 作者主页展示合写作品和摘句，完结作品可逐笔回看，编辑精选按周选稿

## 1. 变更背景与目标 (Why)

第一阶段已把发现和续写集中到作品大厅。本次接着实现原建议中剩余的三个方向。读者可从正文认识作者，在完结后回看每笔接力，编辑可在已有精选内策划本周的开篇与续写。

## 2. 核心改动定位 (Where & What)

- `wf.html`、`wf.js`、`comma-novel.css` 的 `#communityCreatorDetail`、`showCommunityCreator`、`renderCommunityCreatorDetail`、`openCommunityProject` 支持从署名、个人资料和 `?author=` 进入作者主页。保留关注、笔名、签名与已佩戴名片装扮。点击摘句复用 `focusRelayTarget` 跨组定位，返回时保留资料输入和作品位置。
- `#storyHistory`、`showStoryHistory` 使用已读到的完结作品逐笔生成时间线。`finishStory` 完结后自动展示，`.js-history` 和 `?project=…&history=1` 可重复进入。`openReader` 支持从头阅读。`study.html`、`journey.js`、`journey.css` 的 `#toggleFinished` 按需分页取回合写完结作品。切换账号或收起时移除旧内容并忽略迟到响应。
- `aliyun-backend/routes/community.js` 仅对新的网页视图返回作者摘句和实际合写。`routes/projects-collaboration.js` 实现合写筛选和详情时间。`routes/writing-admin.js` 在完结事务中写入时间，重新开放时清空。
- `routes/public-reading.js` 通过 `readColumns`、`columnEntry`、`chooseColumn` 和 `columnOptions` 在现有公开阅读授权之内判断选稿。`db.js` 幂等补列，`migrations/014_editorial_picks.sql` 维护两个每周栏位与撤销触发器。
- `index.html`、`edition.js`、`edition.css` 在原封面和活动下方渲染 `#editorColumns`。开篇恰为当期活动时复用封面，显示 `#weeklyLabel`。`shelf.html`、`home.js`、`home.css` 的 `#openColumns` 和 `#columnEditor` 提供编辑操作，`?pen=` 直达该笔公开原文。
- `README.md`、`aliyun-backend/site-knowledge.js` 和 `ai-provider.js` 同步网页指引与站内助手。`scripts/test-writing-guide.js`、`test-relay-plaza.js`、`test-public-reading.js`、`test-collaboration-room.js` 增加回归用例。`test-continuation-ui.js`、`smoke-test.js` 校验新版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 登录后使用 `GET /wf/api/community/creators/:id?view=writing&page=1`，每次 12 笔。第一页附作品及 `shared`。旧版客户端继续取得旧结构。`GET /wf/api/projects?summary=1&scope=together` 要求已完结且本人和其他作者均实际发表。排除撤下大厅作品，不返回站内草稿。旧作 `projects.completed_at` 留空，使用最后落笔日期清楚标注，不能由更新时间推断完结时间。
- `GET /wf/api/public/stories?featured=1&columns=1` 额外返回 `columns`。`GET/POST /wf/api/admin/featured/:id/columns` 仅管理员使用，写入校验 `slot/week/seq/version/remove`。`editorial_picks` 只存项目、周次、笔序、栏位和内容摘要值。周一北京时间零时换期，每周开篇默认从在选连载轮换，意外一笔由编辑指定，等待栏只展示其他全文获准且可接笔的精选中至少七天未更新正文的一本。空栏隐藏。
- `wf.js?v=98`、`comma-novel.css?v=10`、`edition.js?v=10`、`edition.css?v=7`、`home.js?v=17`、`home.css?v=comma17`、`journey.js?v=7`、`journey.css?v=7`。共享引用同步至 `home.html`、`study.html`、`shelf.html`、`wf.html`、`life.html`、`practice.html`、`things.html`、`worldbook.html`。未变更本地存储键、凭据或安卓安装包。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test`、`npm run test:ui`、`git diff --check` 通过。覆盖权限、过期版本、已撤回及仅开篇公开、执笔中、单人完结、重新开放、旧日期、隐藏项目、转义和缓存号。
- 隔离预览用作者、合作者、管理员三个独立浏览器会话核对书房合写作品、作者摘句定位、关注切换、保存前返回保留签名、完结自动展示、全文阅读、指定选稿、前后文跳转和小红书活动。检查 320 至 1440 像素宽度，窄屏按钮仍在首屏。微调资料按钮排列后重跑站点与协作室浏览器测试。
- `deployed-aliyun`。功能提交 `34891a4` 已先推送 `origin/main`，再发布到 `39.97.40.93:/var/www/wanderingfiction`。检查原 122 项清单及备份后在副本连续执行两次迁移，10 张业务表行数保持一致，SQLite 和外键检查通过。更新 25 个运行文件，重载 `wanderingfiction-api`，新清单 123 项、公网 17 项、健康检查和栏目接口通过。
- 线上真实登录验收只新建一篇仅站内的临时作品和一条临时评论。实测从署名打开作者主页、加载更早文字、摘句回跳、评论发布与回读、完结自动展示日期人数和字数、点击第一笔回到正文、刷新后保留历程、书房合写档案空态。清理临时评论和作品后重载搜索无结果，服务器 21 张表的有序行摘要均与验收前一致，正文、评论、草稿、消息等无测试标记，外键异常为零。
- 线上「每周一个开头」复用《正好相反》且只显示一次，活动按钮在首屏。其余两栏无合适内容时隐藏。未调整正式选稿，管理员选稿、多人接力及正向合写归档在隔离库验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 站内成员的作者主页和创作历程只能用成员接口。不要把作者账号、接力留言、草稿或未公开的后文带到封面。公开选稿只从 `public_reading_editions` 和 `public_reading_lines` 重读，重验署名和相邻两笔。撤下或改稿后不能靠选稿恢复旧正文。
- 点击正文、创作历程和栏目链接都不领取续写权。保留授权、手机返回位置及个人资料未保存内容。不在生产库替编辑设置选稿。
