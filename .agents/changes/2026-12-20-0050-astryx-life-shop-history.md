---
timestamp: "2026-12-20 00:50:21 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "6d6e53c"
summary: "生命商店分区切换货架、兑换与积分，支持按轨道查旧账、翻页与待兑现筛选"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/smoke-test.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
---

# 生命商店分区切换货架、兑换与积分，支持按轨道查旧账、翻页与待兑现筛选

## 1. 变更背景与目标 (Why)

原版在全部轨道里先取最近 60 笔再过滤，64 笔较新的日常记录就能让较早的主线记录完全消失。390×844 多奖励样本中，历史区在 y=2187，还有两层滚动。参考 Meta Astryx [Table Filter](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/table-filter/page.tsx) 和 [ListItem](https://github.com/meta/astryx/blob/main/docs/specs/components/List/ListItem.spec.md)，让用户从商店顶部直达记录，保留同一轨道和整齐的行操作。

## 2. 核心改动定位 (Where & What)

- `life.html` 新增 `#shopViews` 和独立 tabpanel，`life.css` 用容器查询排版三段导航、筛选及列表，紧凑屏按标题、金额、状态和动作分区。横屏较矮时切页停在主导航。
- `life.js` 的 `rememberView/restoreView` 保留当前条目内的筛选，`syncShopView/loadHistoryPage` 按需加载。切换条件取消旧读取，写入后晚到的列表作废，翻页保留已读行并移动键盘焦点。`refreshHistory` 在阅读旧账时保留位置，跨页同步可以用「查看更新」回到顶端。`fulfillRedemption/updateRedemptionRow` 处理请求防重、行内更新、待兑现项移除与焦点。
- `aliyun-backend/routes/life.js` 先限定用户和筛选，再按时间与 rowid 倒序读取。`site-knowledge.js` 和 `ai-provider.js` 同步网页入口及安卓区别。`scripts/test-life-progress.js` 校验查询、翻页、所有者隔离、兑现与余额。`scripts/test-life-ui.js` 校验刷新、延迟、失败、状态切换，`scripts/smoke-test.js` 跟踪资源版本。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html` 引用 `life.css?v=35` 和 `life.js?v=38`，公开地址仍为 `life.html#shop`。新增 `history.state.wfLife.shopView/pending`，不在 URL 记录私人筛选。无数据库迁移、环境、Cookie、本地存储键或安卓更改。
- `GET /wf/api/life/shop?history=0` 只取钱包与奖励，默认响应兼容原来最近 60 笔。`GET /wf/api/life/shop/history` 接受 kind=redemptions 或 ledger，track 为空或主支日常，pending=1 仅限兑换，limit 默认 20 上限 60，before 为上页末尾 id。返回 items 和 nextBefore，末页 null。游标在同一用户的同一表内定位，不受兑现状态影响，失效返回 409。
- `POST /wf/api/life/redemptions/:id/fulfill` 可传 ifFulfilledAt 保护前值，状态已一致时幂等成功并保留原时间，冲突返回 409。成功返回 ok 和 fulfilledAt，不改钱包。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 通过。`scripts/test-{life-ui,practice-ui,site-ui,continuation-ui,collaboration-room,relay-reference}.js` 各脚本通过。
- 本地隔离 SQLite，Chrome 和 WebKit 各 21 种常规尺寸（320–1920px）、9 种长标题大数值暗色动效、6 种空记录。货架另测 21 种。1280×800 两类记录分别可见 7 笔，390×844 完整 4 笔兑换或 5 笔积分，568×320 完整 1 笔兑换或 2 笔积分。无水平溢出或按钮交叠。
- 批量插入同秒记录后按 20+20+20+7 翻页，中途新入账不重复。64 笔日常之后能查回主线首笔，校验末笔标记兑现后继续翻页、游标删除恢复、跨标签刷新保留位置、旧状态拒绝、重复点击、重试、撤销、切换筛选及钱包直达。
- **线上部署状态**  `deployed-aliyun`，网站代码 `3b8045cb80` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r38-3b8045cb.yKzwu2Ju`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 8 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`life.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留默认旧接口与当页条件，不要重新用最近 60 笔做历史筛选。时间可相同，游标必须用复合顺序。不要把撤销兑现当作退款。
- 切换和重新分页不能夺走用户已转移的焦点。钱包点击仍需回到对应奖励货架。
