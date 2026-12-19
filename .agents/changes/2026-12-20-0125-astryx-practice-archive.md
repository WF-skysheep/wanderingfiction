---
timestamp: "2026-12-20 01:25:14 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "7910949"
summary: "练笔档案优先展示可继续的记录，宽屏并列成长报告，窄屏切换，按状态筛选并稳定翻页和改稿返回"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/site-knowledge.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-writing-practice.js"
---

# 练笔档案优先展示可继续的记录，宽屏并列成长报告，窄屏切换，按状态筛选并稳定翻页和改稿返回

## 1. 变更背景与目标 (Why)

用户要求参考 Meta Astryx 继续优化操作布局。原练笔档案把最近 15 稿的得分全部排在继续写入口前面，回到深页修改稿也可能找不到原题。参考 [Dashboard Progress](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/dashboard-progress/page.tsx) 的分栏与 [Table Filter](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/table-filter/page.tsx) 的列表筛选，用本站已有控件和主题实现。

## 2. 核心改动定位 (Where & What)

- `practice.html`、`practice.css` 的 `#panel-history` 让 `#historyRecords` 与 `#historyReport` 在宽屏并列，940px 及以下从档案切换成长报告。`#historyFilter` 原生筛选，`.history-row` 整行可点，分列放题目、标签、日期、成绩与操作。
- `practice.js` 的 `emptyHistory/syncHistoryPanels/showHistoryPanel` 保持可见状态和焦点，`readHistory/loadHistory/filterHistory` 只接收当前筛选结果，`backToPrompts/renderHistory` 回到原题并保留展开数量。`aliyun-backend/routes/practice.js` 在翻页前按用户与状态筛选。`site-knowledge.js`、`ai-provider.js` 同步网页指引。`scripts/test-practice-ui.js`、`scripts/test-writing-practice.js`、`scripts/smoke-test.js` 覆盖交互、响应与资源版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `practice.html` 引用 `practice.css?v=17` 与 `practice.js?v=14`。`GET /wf/api/practice/history` 新增可选 `summary=1`（保留草稿版本，列表省略正文和草稿）和 `scope=pending|graded|transferred`（互斥，转入优先）。下一页用 `before` 传最后一条的会话 ID、`stamp` 传其 updatedAt，按更新时间和 rowid 倒序，锚点变化时返回 409。摘要续页省略全局成长统计。旧请求保留完整详情及 offset。无数据库、持久化键、Cookie、环境或安卓变更。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 与 `scripts/test-{practice-ui,site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 通过。
- Chrome、WebKit 与独立 SQLite 各测 21 种常规布局、9 组夜间长标题和 6 组仅草稿。65 题 52 稿下，Chrome 1280×800 第一题从 y=1820 到 298，首屏完整显示 7 题。390×844 从 1984 到 374，首屏 5 题。20 篇各 1000 字样本的首屏 JSON 从 78615 降至 11920 字节（未压缩）。
- 验证未修改与保存后返回深页仍有 65 条、同秒记录间新增、改动锚点后重读、延迟筛选、首屏与分页失败重试、连续五次加载、转入筛选与报告方向切换。档案直接进入不请求题库。
- **线上部署状态**  `deployed-aliyun`，网站代码 `838c6c5bf0` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r40-838c6c5b.hjdhIA4L`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 8 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`practice.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 成长统计覆盖全部练笔，筛选只改变列表。摘要不作为编辑正文，点开必须取单题详情，无需请求 `/practice/home`。保存后按原展开数量最多每批 50 条核对，更换账号或筛选丢弃旧响应。
- 继续支持偏移分页和旧 Android 调用。不要因省略正文而丢失 `draftVersion`，否则返回档案会反复刷新。
