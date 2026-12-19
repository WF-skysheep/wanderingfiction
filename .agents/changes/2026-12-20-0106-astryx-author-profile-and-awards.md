---
timestamp: "2026-12-20 01:06:48 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "6ff91d0"
summary: "对齐作者资料与墨滴名片，独立切换字数和连更勋章，保存时保护后续输入"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/community.js"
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

# 对齐作者资料与墨滴名片，独立切换字数和连更勋章，保存时保护后续输入

## 1. 变更背景与目标 (Why)

用户希望电脑功能按钮整齐、移动端顺滑。原个人资料的保存和名片入口分散在不同位置，连续创作勋章在 9 个字数档位之后。勋章或资料任一失败都会阻挡另一边。参考 Meta Astryx [Form two column](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/form-two-column/page.tsx) 的表单与并列内容和 [Table grouped](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/table-grouped/page.tsx) 的行分组，沿用 WF 主题和原生 dialog。

## 2. 核心改动定位 (Where & What)

- `wf.html` 的 `#communityProfilePanel` 保留在原来的四项导航里。`#profileForm`、`#communityProfilePerks` 同层，`#communityProfileAwards` 分字数与连更。`wf.css` 的 `@container profile` 处理窄屏、超矮横屏、按钮和统计间距。独立读取时以表单和名片相应的通常高度占位。
- `wf.js` 的 `showProfilePanel/loadCommunityProfile/loadWritingAwards` 允许单独重试，进度条及勋章通知直达勋章，无需加载表单。`syncProfileSave` 保留历史长签名、后续输入及未保存状态，保存通过表单提交。`renderWritingAwardsWall/selectAwardTrack` 处理分类、进度、佩戴与焦点。`equipWritingAward/refreshCreatorWorkspace` 防止重复写入和过期称号，成功后刷新署名并让广场失效。
- `aliyun-backend/routes/community.js` 的 `ownProfile` 兼容旧客户端并按需跳过关联作品。`site-knowledge.js` 和 `ai-provider.js` 更新网页说明。`scripts/test-{site-ui,collaboration-room,relay-plaza,continuation-ui}.js` 与 `scripts/smoke-test.js` 更新回归和缓存检查。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 引用 `wf.css?v=60` / `wf.js?v=69`。`GET/POST /wf/api/community/profile?projects=0` 省略 projects，默认返回仍含参与作品。保留 specialties、collaborationStatus 等旧字段，网页仅提交笔名、签名。沿用 `/writing-awards/me` 和 `/writing-awards/equip`。无数据库、Cookie、环境、持久化键及安卓更改。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 `scripts/test-{collaboration-room,site-ui,continuation-ui,relay-reference,life-ui,practice-ui}.js` 通过。
- 隔离 SQLite 与 Chrome、WebKit 各覆盖 320–1920px 的 21 组常规尺寸，另测 9 组夜间全解锁长签名、长数字、佩戴和名片，6 组空勋章。1280×800 三个操作从 y=341/517/517、36/44/44px 到 y=351 同为 44px。390×844 从进度条直达时首屏可佩戴按钮 2 到 4，480×320 和 568×320 的大数值样本仍能显示第一枚操作。
- 10 种尺寸下延迟资料而勋章先返回，通常高度下分类按钮位移从桌面 210px、390 宽 412px 降至 0。验证失败单侧重试、按回车及双击防重、保存期间继续输入、关闭重开、服务器回读、并发佩戴与失败重试、卸下时切页、焦点和条件归档。
- **线上部署状态**  `deployed-aliyun`，网站代码 `62d7cf0805` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r39-62d7cf08.mjTCkBVv`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 8 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`wf.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 两类勋章仍共用一个佩戴位置，不能跨分类同时提交。早期签名超过 60 字须按原文展示。未保存时切到勋章、重开资料不能重建表单，长签名提示或超大字号可能让最终高度增加。
- 不能删除 `#writingAwardStrip` 中的原生触发按钮，关闭时仍需还焦。Android 仍读完整资料响应。
