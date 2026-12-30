# Agent Code Change Log Index

> 本索引记录仓库每次代码修改的结构化交接信息（按时间倒序排列，最新在最上方）。
> - **修改代码前**：先浏览本表最近记录，了解前序 Agent 的改动与未发布状态。
> - **修改代码后**：按 `.agents/skills/agent-change-log/SKILL.md` 生成新记录并更新本索引。

| 时间 (Asia/Shanghai) | 范围 | 发布状态 | 摘要 | 详情文档 |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-30 21:42 | `android` | `deployed-aliyun` | Android 1.1.33 在覆盖安装后清理旧安装任务，避免重启重复提示，保留管理中心和原下载文件 | [2026-12-30-2142-android-update-resume-1133.md](./2026-12-30-2142-android-update-resume-1133.md) |
| 2026-12-30 21:35 | `android` | `deployed-aliyun` | Android 1.1.32 同步网页管理中心八个栏目，按账号复核权限，保留接力正文修订记录并修复空参数删除请求 | [2026-12-30-2135-android-admin-center-1132.md](./2026-12-30-2135-android-admin-center-1132.md) |
| 2026-12-30 18:08 | `frontend` | `deployed-aliyun` | 管理中心十轮界面优化，覆盖导航、看板、账号、内容审核、团队、精选、申诉、公告与记录 | [2026-12-30-1808-admin-ten-pass-ui.md](./2026-12-30-1808-admin-ten-pass-ui.md) |
| 2026-12-30 17:54 | `fullstack` | `deployed-aliyun` | 管理中心汇集账号任免、封禁禁言、墨滴、作品团队、正文修订、评论审核、申诉、精选、公告群发、统计和审计 | [2026-12-30-1754-unified-admin-center.md](./2026-12-30-1754-unified-admin-center.md) |
| 2026-12-30 01:49 | `frontend` | `deployed-aliyun` | 统一站内标题、页边距与主按钮，改善窄屏书房和写作工具的可读性 | [2026-12-30-0149-shared-paper-ui.md](./2026-12-30-0149-shared-paper-ui.md) |
| 2026-12-30 01:28 | `fullstack` | `deployed-aliyun` | 作者主页展示合写作品和摘句，完结作品可逐笔回看，编辑精选按周选稿 | [2026-12-30-0128-author-story-memory.md](./2026-12-30-0128-author-story-memory.md) |
| 2026-12-30 01:02 | `fullstack` | `deployed-aliyun` | 作品大厅合并重复分区，开篇和续写可留话，上一笔作者收到合并的下文提醒 | [2026-12-30-0102-unified-relay.md](./2026-12-30-0102-unified-relay.md) |
| 2026-12-30 00:16 | `fullstack` | `deployed-aliyun` | 独自写作与灵感笔记按账号跨设备同步，支持本机旧稿转存和版本冲突保护 | [2026-12-30-0016-account-studio-sync.md](./2026-12-30-0016-account-studio-sync.md) |
| 2026-12-29 23:36 | `fullstack` | `deployed-aliyun` | 独自写作增加章节侧栏和停笔备忘，灵感笔记支持分类连记、检索、摘用和另写新稿 | [2026-12-29-2336-studio-manuscript-notes.md](./2026-12-29-2336-studio-manuscript-notes.md) |
| 2026-12-29 23:07 | `fullstack` | `deployed-aliyun` | 作品大厅改用原位滚动目录，取消整页展开，保留正文与筛选位置 | [2026-12-29-2307-inline-lobby-catalogue.md](./2026-12-29-2307-inline-lobby-catalogue.md) |
| 2026-12-29 22:41 | `fullstack` | `deployed-aliyun` | 私人日记按日历补写、修改和恢复，随账号保存并支持手动导入本机旧稿 | [2026-12-29-2241-account-daily-journal.md](./2026-12-29-2241-account-daily-journal.md) |
| 2026-12-29 22:06 | `frontend` | `deployed-aliyun` | 抬高编辑精选页的小红书活动说明和续写按钮，短屏保持首屏可见 | [2026-12-29-2206-lift-edition-relay.md](./2026-12-29-2206-lift-edition-relay.md) |
| 2026-12-29 20:39 | `db` | `deployed-aliyun` | 按指定作品 ID 彻底清除原文和关联历史，旧库恢复时不再重新出现 | [2026-12-29-2039-purge-two-retired-projects.md](./2026-12-29-2039-purge-two-retired-projects.md) |
| 2026-12-29 20:27 | `fullstack` | `deployed-aliyun` | 从作品大厅移除使用教程和交流讨论区，保留原文、直链和个人阅读进度 | [2026-12-29-2027-wf-unlist-two-lobby-posts.md](./2026-12-29-2027-wf-unlist-two-lobby-posts.md) |
| 2026-12-29 01:01 | `deploy` | `deployed-aliyun` | 流浪小说四分区、两主题和独立书房正式上线 | [2026-12-29-0101-wf-novel-first-live.md](./2026-12-29-0101-wf-novel-first-live.md) |
| 2026-12-29 00:41 | `fullstack` | `committed-local` | 合并流浪小说四分区版到 main 并接入静态主页、书房和统一作品大厅 | [2026-12-29-0041-wf-novel-first-main.md](./2026-12-29-0041-wf-novel-first-main.md) |
| 2026-12-29 00:29 | `fullstack` | `committed-local` | 流浪小说独立四分区，创作与生活各收三项并合并重复入口 | [2026-12-29-0029-wf-novel-first-preview.md](./2026-12-29-0029-wf-novel-first-preview.md) |
| 2026-12-28 23:53 | `fullstack` | `committed-local` | 合并找书入口，访客与登录作者共用作品大厅 | [2026-12-28-2353-wf-single-hall-preview.md](./2026-12-28-2353-wf-single-hall-preview.md) |
| 2026-12-28 23:44 | `fullstack` | `committed-local` | 恢复独立编辑精选与三栏站内主页，展示接力近况和上次读写进度 | [2026-12-28-2344-wf-editorial-hub-preview.md](./2026-12-28-2344-wf-editorial-hub-preview.md) |
| 2026-12-28 22:02 | `fullstack` | `committed-local` | 本机体验版合并编辑精选和主页，分开阅读与接力，写作和书房接续上次进度 | [2026-12-28-2202-wf-story-first-preview.md](./2026-12-28-2202-wf-story-first-preview.md) |
| 2026-12-28 21:34 | `deploy` | `deployed-aliyun` | 站内主页三栏九项和书房直达已上线，访客与真实账号验收通过 | [2026-12-28-2134-wf-simple-navigation-live.md](./2026-12-28-2134-wf-simple-navigation-live.md) |
| 2026-12-28 21:32 | `fullstack` | `committed-local` | 精简站内主页和内页导航，书房直达草稿，作品次要操作按需展开 | [2026-12-28-2132-wf-simple-navigation.md](./2026-12-28-2132-wf-simple-navigation.md) |
| 2026-12-28 21:16 | `deploy` | `deployed-aliyun` | 撤下试写与阅读全文已上线，三处续写入口通过访客与真实账号验收 | [2026-12-28-2116-wf-retire-trial-live.md](./2026-12-28-2116-wf-retire-trial-live.md) |
| 2026-12-28 21:14 | `fullstack` | `committed-local` | 撤下公开试写与阅读全文按钮，精选和主页置顶直达接力作品详情 | [2026-12-28-2114-wf-retire-trial.md](./2026-12-28-2114-wf-retire-trial.md) |
| 2026-12-28 20:57 | `deploy` | `deployed-aliyun` | 第一期精选续写直达与主页三张黑白摄影已上线，访客和真实账号验收通过 | [2026-12-28-2057-wf-edition-relay-live.md](./2026-12-28-2057-wf-edition-relay-live.md) |
| 2026-12-28 20:54 | `fullstack` | `committed-local` | 编辑精选新增第一期续写入口，登录后直达详情，主页改用三张原摄影 | [2026-12-28-2054-wf-edition-relay.md](./2026-12-28-2054-wf-edition-relay.md) |
| 2026-12-28 20:25 | `deploy` | `deployed-aliyun` | 第一期短链原址直读上线并完成双端验收 | [2026-12-28-2025-wf-direct-issue-live.md](./2026-12-28-2025-wf-direct-issue-live.md) |
| 2026-12-28 20:21 | `fullstack` | `committed-local` | 第一期短链原址直读，复制链接去掉附带参数 | [2026-12-28-2021-wf-direct-issue.md](./2026-12-28-2021-wf-direct-issue.md) |
| 2026-12-28 20:18 | `deploy` | `deployed-aliyun` | 精简主页与登录注册上线，窄屏访客回到试写及真实账号书房已验收 | [2026-12-28-2018-wf-hub-login-live.md](./2026-12-28-2018-wf-hub-login-live.md) |
| 2026-12-28 20:15 | `fullstack` | `committed-local` | 精简主页重复入口，小屏页头直达书房，置顶连载明确可试写 | [2026-12-28-2015-wf-hub-trim.md](./2026-12-28-2015-wf-hub-trim.md) |
| 2026-12-28 20:10 | `fullstack` | `committed-local` | 合并标题和账号操作，短屏一页填完注册并可回到原试写 | [2026-12-28-2010-wf-compact-login.md](./2026-12-28-2010-wf-compact-login.md) |
| 2026-12-28 20:04 | `deploy` | `deployed-aliyun` | 小屏试写、私稿让笔与书房取回上线并通过真实账号验收 | [2026-12-28-2004-wf-draft-handoff-live.md](./2026-12-28-2004-wf-draft-handoff-live.md) |
| 2026-12-28 20:01 | `fullstack` | `committed-local` | 续写可存稿并让笔，书房直接取回私人稿件 | [2026-12-28-2001-wf-draft-handoff.md](./2026-12-28-2001-wf-draft-handoff.md) |
| 2026-12-28 19:51 | `fullstack` | `committed-local` | 短屏完整展示第一期开篇与输入框，长文按需提供试写跳转 | [2026-12-28-1951-wf-first-screen.md](./2026-12-28-1951-wf-first-screen.md) |
| 2026-12-28 19:46 | `deploy` | `deployed-aliyun` | 上线反馈与申诉及本机稿保护，真实账号验证未提交表单和原稿状态 | [2026-12-28-1946-wf-private-support-live.md](./2026-12-28-1946-wf-private-support-live.md) |
| 2026-12-28 19:44 | `fullstack` | `committed-local` | 新增本人和管理员可见的申诉与复核页，按记录给出处理依据 | [2026-12-28-1944-wf-private-support.md](./2026-12-28-1944-wf-private-support.md) |
| 2026-12-28 19:35 | `frontend` | `committed-local` | 校准书房保存提示，防止连续点击覆盖另一页的试写 | [2026-12-28-1935-wf-held-copy-review.md](./2026-12-28-1935-wf-held-copy-review.md) |
| 2026-12-28 19:33 | `deploy` | `deployed-aliyun` | 上线本机试写与切回复核，真实执笔人和未登录访客均已验收 | [2026-12-28-1933-wf-held-trials-live.md](./2026-12-28-1933-wf-held-trials-live.md) |
| 2026-12-28 19:30 | `fullstack` | `committed-local` | 有人续写时可先留本机稿，切回阅读页复核公开授权 | [2026-12-28-1930-wf-held-trials.md](./2026-12-28-1930-wf-held-trials.md) |
| 2026-12-28 19:17 | `deploy` | `deployed-aliyun` | 上线署名比较修复，真实账号验证第二次接笔为空白正文 | [2026-12-28-1917-wf-signature-verified.md](./2026-12-28-1917-wf-signature-verified.md) |
| 2026-12-28 19:15 | `frontend` | `committed-local` | 修正沿用同篇署名时交稿后仍提示上一笔冲突 | [2026-12-28-1915-wf-relay-signature.md](./2026-12-28-1915-wf-relay-signature.md) |
| 2026-12-28 19:12 | `deploy` | `deployed-aliyun` | 上线试写与逐笔公开，实测自动更新和撤回并记录原署名草稿问题 | [2026-12-28-1912-wf-issue-trial-live.md](./2026-12-28-1912-wf-issue-trial-live.md) |
| 2026-12-28 19:07 | `fullstack` | `committed-local` | 首期短链直达试写，续写默认允许公开并逐笔核验授权 | [2026-12-28-1907-wf-direct-relay.md](./2026-12-28-1907-wf-direct-relay.md) |
| 2026-12-28 18:36 | `deploy` | `deployed-aliyun` | 上线简版书架和征集页本机暂存，回读验证私人草稿清理 | [2026-12-28-1836-wf-drafts-shelf-live.md](./2026-12-28-1836-wf-drafts-shelf-live.md) |
| 2026-12-28 18:34 | `fullstack` | `committed-local` | 无用之物增加本机暂存、草稿找回与空页征集票根 | [2026-12-28-1834-wf-things-recovery.md](./2026-12-28-1834-wf-things-recovery.md) |
| 2026-12-28 18:21 | `fullstack` | `committed-local` | 收起书架查找和筛选，保留短句与常用入口 | [2026-12-28-1821-wf-quiet-shelf.md](./2026-12-28-1821-wf-quiet-shelf.md) |
| 2026-12-28 18:15 | `deploy` | `deployed-aliyun` | 上线独立阅读页与首期开篇保留，验收真实账号授权和撤回 | [2026-12-28-1815-wf-opening-live.md](./2026-12-28-1815-wf-opening-live.md) |
| 2026-12-28 18:12 | `fullstack` | `committed-local` | 保留可撤回的第一期开篇，公开链接只显示获授权的内容 | [2026-12-28-1812-wf-retain-first-opening.md](./2026-12-28-1812-wf-retain-first-opening.md) |
| 2026-12-28 18:04 | `fullstack` | `committed-local` | 公开全文单独成页，保留返回位置，按需展开目录和接笔规则 | [2026-12-28-1804-wf-clear-reader.md](./2026-12-28-1804-wf-clear-reader.md) |
| 2026-12-28 17:53 | `deploy` | `deployed-aliyun` | 发布精简大厅和主页，线上实测恢复草稿及页内删除并核对清理结果 | [2026-12-28-1753-wf-quiet-lobby-live.md](./2026-12-28-1753-wf-quiet-lobby-live.md) |
| 2026-12-28 17:50 | `fullstack` | `committed-local` | 精简主页与作品大厅，草稿不预览，删除和完结改用页内确认 | [2026-12-28-1750-wf-quiet-lobby.md](./2026-12-28-1750-wf-quiet-lobby.md) |
| 2026-12-28 17:33 | `deploy` | `deployed-aliyun` | 新版整站已发布阿里云，原刊《正好相反》首期置顶与真实登录验收 | [2026-12-28-1733-wf-first-issue-release.md](./2026-12-28-1733-wf-first-issue-release.md) |
| 2026-12-28 17:25 | `fullstack` | `committed-local` | 小红书第一期接力支持整站置顶和公开阅读，准备发布整站新版 | [2026-12-28-1725-wf-first-issue.md](./2026-12-28-1725-wf-first-issue.md) |
| 2026-12-28 17:13 | `fullstack` | `committed-local` | 私稿支持携带版本的完整备份、导入副本和跨章查找 | [2026-12-28-1713-wf-studio-archive.md](./2026-12-28-1713-wf-studio-archive.md) |
| 2026-12-28 17:04 | `fullstack` | `committed-local` | 合入完整体验版，公开书架支持全库查找、逐笔目录与免登录接力规则 | [2026-12-28-1704-wf-public-encounters.md](./2026-12-28-1704-wf-public-encounters.md) |
| 2026-12-28 16:50 | `fullstack` | `committed-local` | 进站打开独立主页，按创造、相遇、生活展开各栏目和书房入口 | [2026-12-28-1650-wf-site-home.md](./2026-12-28-1650-wf-site-home.md) |
| 2026-12-28 16:32 | `fullstack` | `committed-local` | 首页分开进站和全文，新增无用之物公开征集、私人草稿与撤回 | [2026-12-28-1632-wf-things-and-entry.md](./2026-12-28-1632-wf-things-and-entry.md) |
| 2026-12-28 16:18 | `fullstack` | `committed-local` | 首页只刊站内授权故事与黑白摄影，内页接入公开阅读、私人书房和专注写作 | [2026-12-28-1618-wf-editorial-spaces.md](./2026-12-28-1618-wf-editorial-spaces.md) |
| 2026-12-28 15:49 | `tooling` | `committed-local` | 固定 WF 视觉共识 v1.2，原版红逗号负责品牌识别，棱角版书页圆印负责正式署名，两枚标识独立使用 | [2026-12-28-1549-wf-independent-marks.md](./2026-12-28-1549-wf-independent-marks.md) |
| 2026-12-28 15:41 | `frontend` | `committed-local` | 全站逗号改用朱砂红彩色字体，六种主题统一标识与正文配色 | [2026-12-28-1541-wf-comma-ink.md](./2026-12-28-1541-wf-comma-ink.md) |
| 2026-12-28 15:36 | `frontend` | `committed-local` | 全站标点采用 WF 逗号专字，保留中英文原文、编辑和选区 | [2026-12-28-1536-wf-comma-type.md](./2026-12-28-1536-wf-comma-type.md) |
| 2026-12-28 15:20 | `fullstack` | `committed-local` | 流浪小说整站朱砂逗号预览，接入书房、分区与本机独立体验库，未上线 | [2026-12-28-1520-wf-comma-preview.md](./2026-12-28-1520-wf-comma-preview.md) |
| 2026-12-28 13:34 | `tooling` | `committed-local` | 合并 WF 视觉共识 v1.1 和四轮排印稿，以红逗号与街头大字 v0.4 为阶段参考，暂停设计 | [2026-12-28-1334-wf-brand-design-milestone.md](./2026-12-28-1334-wf-brand-design-milestone.md) |
| 2026-12-28 12:37 | `tooling` | `committed-local` | 固定独立红逗号、朱砂红与分场域用色三项共识，另附匿名排印盲测稿，字体暂未定稿 | [2026-12-28-1237-brand-visual-principles-type-specimens.md](./2026-12-28-1237-brand-visual-principles-type-specimens.md) |
| 2026-12-28 02:21 | `tooling` | `committed-local` | 制定 WF 品牌纲领讨论稿 v0.1，收录可编辑原稿和八页 A5 阅读版，保留构建路径 v1.0 | [2026-12-28-0221-wf-brand-charter-draft.md](./2026-12-28-0221-wf-brand-charter-draft.md) |
| 2026-12-28 02:08 | `tooling` | `committed-local` | 保存《WF 品牌构建路径》v1.0 完整讨论原文，在 README 顶部提供固定入口，仅更新仓库文档 | [2026-12-28-0208-wf-brand-roadmap-v1.md](./2026-12-28-0208-wf-brand-roadmap-v1.md) |
| 2026-12-28 01:33 | `db` | `deployed-aliyun` | 清除 A 股模拟盘的账户、日志、简报与新闻四张专表和索引，旧库恢复时自动清理 | [2026-12-28-0133-purge-retired-simulator-data.md](./2026-12-28-0133-purge-retired-simulator-data.md) |
| 2026-12-28 01:26 | `fullstack` | `deployed-aliyun` | 彻底移除 A 股模拟盘、日志与简报页面、交易接口和后台定时任务，保留历史数据 | [2026-12-28-0126-remove-a-share-simulator.md](./2026-12-28-0126-remove-a-share-simulator.md) |
| 2026-12-23 21:12 | `fullstack` | `deployed-aliyun` | 按用户要求回退 P0 留存闭环改动（revert 16a4220），全站前后端与静态缓存号恢复至 dad4aed 版本并已上线阿里云 | [2026-12-23-2112-revert-p0-retention-release.md](./2026-12-23-2112-revert-p0-retention-release.md) |
| 2026-12-23 17:26 | `fullstack` | `deployed-aliyun` | 上线 P0 留存闭环：邮件合并回访与每周流浪信笺、递笔邀棒与交接便签、写作练笔自动联动人生清单、云端阅读进度同步与段落击节 | [2026-12-23-1726-p0-retention-email-handoff-life-sync-reading-applause.md](./2026-12-23-1726-p0-retention-email-handoff-life-sync-reading-applause.md) |
| 2026-12-22 17:04 | `android` | `deployed-aliyun` | Android 1.1.31 修复绑定后返回、账号切换与草稿隔离，清理 20 条告警并补齐单元和设备回归，稳定小说浏览器测试 | [2026-12-22-1704-android-session-regression-1131.md](./2026-12-22-1704-android-session-regression-1131.md) |
| 2026-12-21 23:52 | `fullstack` | `deployed-aliyun` | 管理员免绑邮箱，普通用户保留注册验邮及绑定限制，登录和已有会话统一按当前角色判断 | [2026-12-21-2352-admin-optional-email.md](./2026-12-21-2352-admin-optional-email.md) |
| 2026-12-21 22:47 | `fullstack` | `deployed-aliyun` | 修复练笔跨域草稿保存，限制正文吸顶范围，确保批改报告无遮挡 | [2026-12-21-2247-practice-cloud-save-and-report-scroll.md](./2026-12-21-2247-practice-cloud-save-and-report-scroll.md) |
| 2026-12-21 12:39 | `frontend` | `deployed-aliyun` | 锁定手机续写背景，正文跟随键盘可见区并保留光标和阅读位置 | [2026-12-21-1239-mobile-relay-keyboard-viewport.md](./2026-12-21-1239-mobile-relay-keyboard-viewport.md) |
| 2026-12-20 14:05 | `frontend` | `deployed-aliyun` | 压缩横幅并按登录状态加载工作区，拆分赠礼、消息定位、练笔草稿和流水，统一六组浏览器回归 | [2026-12-20-1405-lighter-workspaces-and-browser-suite.md](./2026-12-20-1405-lighter-workspaces-and-browser-suite.md) |
| 2026-12-20 13:36 | `fullstack` | `deployed-aliyun` | 突出接力与清单添加，练笔草稿优先，墨滴流水支持收支筛选并对齐日期和余额 | [2026-12-20-1336-prioritize-writing-tasks-and-ledger.md](./2026-12-20-1336-prioritize-writing-tasks-and-ledger.md) |
| 2026-12-20 13:21 | `fullstack` | `deployed-aliyun` | 小说改为页内四分区，返回保留原书、筛选和焦点，三个工作区统一账号与消息入口 | [2026-12-20-1321-novel-sections-and-common-account.md](./2026-12-20-1321-novel-sections-and-common-account.md) |
| 2026-12-20 02:11 | `fullstack` | `deployed-aliyun` | 通知定位原段落，补齐动态分页和空档案，修复完成事项编辑并支持保留历史停止重复 | [2026-12-20-0211-repair-navigation-pagination-and-routines.md](./2026-12-20-0211-repair-navigation-pagination-and-routines.md) |
| 2026-12-20 01:59 | `fullstack` | `deployed-aliyun` | 练笔断线恢复与开篇覆盖核对、文房赠礼幂等及跨设备任务编辑保护 | [2026-12-20-0159-protect-drafts-gifts-and-life-edits.md](./2026-12-20-0159-protect-drafts-gifts-and-life-edits.md) |
| 2026-12-20 01:25 | `fullstack` | `deployed-aliyun` | 练笔档案优先展示可继续的记录，宽屏并列成长报告，窄屏切换，按状态筛选并稳定翻页和改稿返回 | [2026-12-20-0125-astryx-practice-archive.md](./2026-12-20-0125-astryx-practice-archive.md) |
| 2026-12-20 01:06 | `fullstack` | `deployed-aliyun` | 对齐作者资料与墨滴名片，独立切换字数和连更勋章，保存时保护后续输入 | [2026-12-20-0106-astryx-author-profile-and-awards.md](./2026-12-20-0106-astryx-author-profile-and-awards.md) |
| 2026-12-20 00:50 | `fullstack` | `deployed-aliyun` | 生命商店分区切换货架、兑换与积分，支持按轨道查旧账、翻页与待兑现筛选 | [2026-12-20-0050-astryx-life-shop-history.md](./2026-12-20-0050-astryx-life-shop-history.md) |
| 2026-12-20 00:36 | `fullstack` | `deployed-aliyun` | 对齐三轨奖励的新增与兑换，聚焦新建奖励，避免刷新、售罄或删除后丢失焦点 | [2026-12-20-0036-astryx-life-reward-shelves.md](./2026-12-20-0036-astryx-life-reward-shelves.md) |
| 2026-12-20 00:23 | `fullstack` | `deployed-aliyun` | 置顶支持搜索全部连载和我的作品，区分同名作品，确认前不扣墨滴 | [2026-12-20-0023-astryx-select-serial-for-boost.md](./2026-12-20-0023-astryx-select-serial-for-boost.md) |
| 2026-12-20 00:10 | `fullstack` | `deployed-aliyun` | 练笔商城按分类展示，按余额提示差额，保留原商品焦点并避免重复扣款操作 | [2026-12-20-0010-astryx-practice-store.md](./2026-12-20-0010-astryx-practice-store.md) |
| 2026-12-19 23:55 | `fullstack` | `deployed-aliyun` | 作品详情分组排齐读写与追更操作，原位更新人数，保留弹窗焦点和翻页位置 | [2026-12-19-2355-astryx-story-action-toolbar.md](./2026-12-19-2355-astryx-story-action-toolbar.md) |
| 2026-12-19 23:35 | `frontend` | `deployed-aliyun` | 对齐三页平板与短横屏入口，保留勋章按钮焦点，避免书架动画带偏正文锚点 | [2026-12-19-2335-astryx-tablet-workspace-controls.md](./2026-12-19-2335-astryx-tablet-workspace-controls.md) |
| 2026-12-19 23:18 | `fullstack` | `deployed-aliyun` | 对齐消息中心的操作列，支持单条已读，翻页失败保留内容并修正迟到回执 | [2026-12-19-2318-astryx-creative-inbox.md](./2026-12-19-2318-astryx-creative-inbox.md) |
| 2026-12-19 23:03 | `fullstack` | `deployed-aliyun` | 未读弹窗固定操作区，消息链接直达作品，修复短书架在手机横屏推走正文 | [2026-12-19-2303-astryx-unread-dialog-and-story-links.md](./2026-12-19-2303-astryx-unread-dialog-and-story-links.md) |
| 2026-12-19 22:48 | `frontend` | `deployed-aliyun` | 三页登录检查预留标题和导航位置，稳定流浪小说书架与预览切换 | [2026-12-19-2248-astryx-stable-workspace-loading.md](./2026-12-19-2248-astryx-stable-workspace-loading.md) |
| 2026-12-19 22:35 | `fullstack` | `deployed-aliyun` | 目标工作台对齐排期和积分，手机快加与清单统一，修复上下移动时被隐藏项占位和失焦 | [2026-12-19-2235-astryx-goal-task-order.md](./2026-12-19-2235-astryx-goal-task-order.md) |
| 2026-12-19 22:20 | `fullstack` | `deployed-aliyun` | 练笔宽屏左右对照，手机一键读写切换且键盘避让，字数与提交按钮同步 | [2026-12-19-2220-astryx-practice-workspace.md](./2026-12-19-2220-astryx-practice-workspace.md) |
| 2026-12-19 22:07 | `fullstack` | `deployed-aliyun` | 追更作品统一操作列，继续阅读直达本机断点，动态和追更独立加载重试 | [2026-12-19-2207-astryx-subscription-reader.md](./2026-12-19-2207-astryx-subscription-reader.md) |
| 2026-12-19 21:56 | `fullstack` | `deployed-aliyun` | 接力广场统一列表操作列，直达新段落，名片返回恢复原作者和滚动位置 | [2026-12-19-2156-astryx-plaza-lists-and-return.md](./2026-12-19-2156-astryx-plaza-lists-and-return.md) |
| 2026-12-19 21:45 | `fullstack` | `deployed-aliyun` | 接力广场改用桌面侧栏和手机四项导航，独立我的作品，补齐 24 部以后的分页和本人段落数 | [2026-12-19-2145-astryx-community-works.md](./2026-12-19-2145-astryx-community-works.md) |
| 2026-12-19 21:17 | `fullstack` | `deployed-aliyun` | 重排三页桌面工作区，四个功能集中靠左、进度靠右，保留手机吸顶并收紧草稿栏 | [2026-12-19-2117-desktop-workspace-actions.md](./2026-12-19-2117-desktop-workspace-actions.md) |
| 2026-12-19 20:53 | `fullstack` | `deployed-aliyun` | 参考 Meta Astryx 改造展开书架，自适应书卡与吸顶搜索、分批选书、断点续载并保留正文 | [2026-12-19-2053-astryx-library-grid.md](./2026-12-19-2053-astryx-library-grid.md) |
| 2026-12-19 20:34 | `fullstack` | `deployed-aliyun` | 账号表单就近纠错，发信回执紧贴验证码并保留垃圾箱提醒，横屏自动露出提示 | [2026-12-19-2034-astryx-inline-account-feedback.md](./2026-12-19-2034-astryx-inline-account-feedback.md) |
| 2026-12-19 20:23 | `fullstack` | `deployed-aliyun` | 参考 Meta Astryx 统一三页账号入口，先选分区再登录，保留导航和助手上下文 | [2026-12-19-2023-astryx-account-entry.md](./2026-12-19-2023-astryx-account-entry.md) |
| 2026-12-19 20:04 | `fullstack` | `deployed-aliyun` | 统一三页手机标题、进度与正文位置，窄横屏导航一行，练笔显示剩余批改并修正跨页题卡状态 | [2026-12-19-2004-three-module-summary-and-practice-progress.md](./2026-12-19-2004-three-module-summary-and-practice-progress.md) |
| 2026-12-19 19:50 | `fullstack` | `deployed-aliyun` | 人生四分区支持收藏与登录回跳，五页跳到正文保留分区和焦点，不误加载练笔题库 | [2026-12-19-1950-life-tab-links-and-skip.md](./2026-12-19-1950-life-tab-links-and-skip.md) |
| 2026-12-19 19:40 | `fullstack` | `deployed-aliyun` | 小说、练笔、人生统一四栏与标题，直达追更动态和我的作品，修正手机标签、弹窗还焦和助手指路 | [2026-12-19-1940-three-workspaces-navigation.md](./2026-12-19-1940-three-workspaces-navigation.md) |
| 2026-12-19 19:26 | `frontend` | `deployed-aliyun` | 全站助手长答从首行读，回看、重开及跨页同步保留位置，软键盘避让并改善横屏和多行输入 | [2026-12-19-1926-assistant-reading-and-viewport.md](./2026-12-19-1926-assistant-reading-and-viewport.md) |
| 2026-12-19 19:15 | `fullstack` | `deployed-aliyun` | 修正邮件验证码收到后仍需第二张图形码的提交阻塞，重发按真实时间倒计时，保留垃圾箱提醒 | [2026-12-19-1915-email-form-verification.md](./2026-12-19-1915-email-form-verification.md) |
| 2026-12-19 19:06 | `frontend` | `deployed-aliyun` | 横屏阅读优先显示正文，进度变长不挤动工具栏，长书名自适应，触屏按钮保持 44px | [2026-12-19-1906-reader-compact-landscape.md](./2026-12-19-1906-reader-compact-landscape.md) |
| 2026-12-19 18:58 | `frontend` | `deployed-aliyun` | 切换作者、字号、横竖屏后保留阅读搜索高亮与段号，书末跳详情不误入最后一段 | [2026-12-19-1858-reader-match-reflow.md](./2026-12-19-1858-reader-match-reflow.md) |
| 2026-12-19 18:52 | `fullstack` | `deployed-aliyun` | 展开大厅后保留书卡和阅读位置，桌面可直达正文再返回原书，收起不迷失，助手说明同步 | [2026-12-19-1852-novel-expanded-library.md](./2026-12-19-1852-novel-expanded-library.md) |
| 2026-12-19 18:41 | `frontend` | `deployed-aliyun` | 流浪小说从书架打开短篇与直链统一标题落点，转屏跟随标题或原书，搜索未完可返回筛选 | [2026-12-19-1841-novel-story-entry.md](./2026-12-19-1841-novel-story-entry.md) |
| 2026-12-19 18:29 | `frontend` | `deployed-aliyun` | 积分栏滚动将到顶时切换分区保持对齐，避免浏览器在转屏后跟随入场内容 | [2026-12-19-1829-life-wallet-tab-anchor.md](./2026-12-19-1829-life-wallet-tab-anchor.md) |
| 2026-12-19 18:22 | `fullstack` | `deployed-aliyun` | 查看练笔档案和墨滴无需出题，精简空档案，旧稿独立读取正确倍率并保留弱项预选 | [2026-12-19-1822-practice-on-demand-archive.md](./2026-12-19-1822-practice-on-demand-archive.md) |
| 2026-12-19 18:13 | `fullstack` | `deployed-aliyun` | 练笔旧页保存和送评先核对版本，支持并排查看差异、保留未同步稿与明确选择 | [2026-12-19-1813-practice-draft-versions.md](./2026-12-19-1813-practice-draft-versions.md) |
| 2026-12-19 17:57 | `fullstack` | `deployed-aliyun` | 练笔批改不覆盖新稿，等待时可写其他题，返回选题和切回账号时保留位置及选区 | [2026-12-19-1757-grading-and-editor-continuity.md](./2026-12-19-1757-grading-and-editor-continuity.md) |
| 2026-12-19 17:43 | `fullstack` | `deployed-aliyun` | 注册、绑定与找回均提醒检查垃圾箱，修复小屏登录、练笔分区回跳和墨滴流水不刷新 | [2026-12-19-1743-email-delivery-and-practice-return.md](./2026-12-19-1743-email-delivery-and-practice-return.md) |
| 2026-12-19 17:29 | `frontend` | `deployed-aliyun` | 修复点选练笔题目后立即转屏时错过题首的问题，保留手动滚动和输入优先权 | [2026-12-19-1729-practice-rotation-during-navigation.md](./2026-12-19-1729-practice-rotation-during-navigation.md) |
| 2026-12-19 17:25 | `frontend` | `deployed-aliyun` | 修复复盘长目标横溢和进度条比例失真，对齐统计卡数字并扩大筛选触控范围 | [2026-12-19-1725-life-review-goal-width-share.md](./2026-12-19-1725-life-review-goal-width-share.md) |
| 2026-12-19 17:14 | `frontend` | `deployed-aliyun` | 横屏收紧公共页头，扩大工具触控范围，修复仅改变窗口高度时的分区和题首偏移 | [2026-12-19-1714-landscape-header-reading-position.md](./2026-12-19-1714-landscape-header-reading-position.md) |
| 2026-12-19 17:07 | `fullstack` | `deployed-aliyun` | 优化人生进度条横屏与触控，修复长目录、复盘、商店跳转错位和焦点丢失 | [2026-12-19-1707-life-touch-goal-return.md](./2026-12-19-1707-life-touch-goal-return.md) |
| 2026-12-19 16:48 | `fullstack` | `deployed-aliyun` | 练笔整卡选题与返回定位，隔离慢网下的题面和草稿回执，保护等待期间的新输入 | [2026-12-19-1648-practice-prompt-navigation-and-drafts.md](./2026-12-19-1648-practice-prompt-navigation-and-drafts.md) |
| 2026-12-19 16:33 | `fullstack` | `deployed-aliyun` | 补齐首页排版与窄横屏入口，阶段目标展示和领取共用直接子项判定，减少写事务查询 | [2026-12-19-1633-home-and-stage-requirements.md](./2026-12-19-1633-home-and-stage-requirements.md) |
| 2026-12-19 16:18 | `frontend` | `deployed-aliyun` | 开篇创建结果未确认时保留原提交编号，切换方式、撤销和刷新重试不重复发稿 | [2026-12-19-1618-opening-retry-id.md](./2026-12-19-1618-opening-retry-id.md) |
| 2026-12-19 01:11 | `fullstack` | `deployed-aliyun` | 每日重复子项不再让阶段目标自动变为可领取，网页与安卓同步提示 | [2026-12-19-0111-fix-repeat-only-stage-goal-claim.md](./2026-12-19-0111-fix-repeat-only-stage-goal-claim.md) |
| 2026-12-18 20:18 | `frontend` | `deployed-aliyun` | 精简首页与登录工作台首屏，统一手机端层级并补齐无障碍和缓存回归 | [2026-12-18-2018-editorial-workbench-home-polish.md](./2026-12-18-2018-editorial-workbench-home-polish.md) |
| 2026-12-18 14:22 | `frontend` | `deployed-aliyun` | 修复人生进度条与练笔工坊切换分区、横竖屏时的吸顶跳动，避免旧响应抢回焦点 | [2026-12-18-1422-sticky-tab-stability.md](./2026-12-18-1422-sticky-tab-stability.md) |
| 2026-12-18 01:24 | `frontend` | `deployed-aliyun` | 全站七页沿用流浪小说的上浮渐显，统一触屏反馈与减少动态效果偏好，修正正文直链和练笔吸顶定位 | [2026-12-18-0124-sitewide-fluid-motion.md](./2026-12-18-0124-sitewide-fluid-motion.md) |
| 2026-12-18 01:02 | `backend` | `deployed-aliyun` | 将全站后端 DeepSeek AI 调用统一切换至 deepseek-flash（最新 Flash 快照）并开启 high 推理档位，扩展 thinking token 预算与 55s 超时 | [2026-12-18-0102-deepseek-flash-high-reasoning.md](./2026-12-18-0102-deepseek-flash-high-reasoning.md) |
| 2026-12-18 00:40 | `fullstack` | `deployed-aliyun` | 上线练笔工坊与墨滴独立积分体系、四大站内权益（限时置顶/段落文房赠礼/双称号与名片装扮/全站6套跨设备同步主题）并同步发布 Android v1.1.30 | [2026-12-18-0040-writing-practice-ink-perks-fullstack-android.md](./2026-12-18-0040-writing-practice-ink-perks-fullstack-android.md) |
| 2026-12-17 22:31 | `fullstack` | `deployed-aliyun` | 原页刷新回到清单日期、目标或复盘和商店筛选，首页新进入仍打开今天 | [2026-12-17-2231-life-reload-context.md](./2026-12-17-2231-life-reload-context.md) |
| 2026-12-17 22:25 | `fullstack` | `deployed-aliyun` | 阅读进度可直达本段详情，从操作区返回原句和高亮，正文保留纯阅读 | [2026-12-17-2225-reader-segment-detail-return.md](./2026-12-17-2225-reader-segment-detail-return.md) |
| 2026-12-17 22:17 | `fullstack` | `deployed-aliyun` | 手机清单首屏可直接勾选，点入展开日常选项，切换日期不再截断日历 | [2026-12-17-2217-mobile-task-first-view.md](./2026-12-17-2217-mobile-task-first-view.md) |
| 2026-12-17 22:11 | `fullstack` | `deployed-aliyun` | 快速添加日常与目标事项可在同一标签页刷新后找回，丢失回执原样重试不重复添加 | [2026-12-17-2211-life-quick-session-drafts.md](./2026-12-17-2211-life-quick-session-drafts.md) |
| 2026-12-17 22:01 | `fullstack` | `deployed-aliyun` | 沉浸阅读目录支持查找正文和直达段号，定位到准确字句，按需展开大量匹配 | [2026-12-17-2201-reader-find-text-and-jump.md](./2026-12-17-2201-reader-find-text-and-jump.md) |
| 2026-12-17 21:53 | `fullstack` | `deployed-aliyun` | 一屏短篇退出保留阅读进度，标记已读至最新，收到新续写时从新增内容定位 | [2026-12-17-2153-short-story-resume.md](./2026-12-17-2153-short-story-resume.md) |
| 2026-12-16 23:19 | `android` | `deployed-aliyun` | 同步网站最新能力至 Android v1.1.29（versionCode 31）：首页只读今日进度、大厅搜索筛选分页与最近阅读、长篇十段分组与段落目录/本机进度、草稿与商店版本冲突保护/幂等回执、通知未读分页与精确定位、助手失败保留与停止等待 | [2026-12-16-2319-android-v1-1-29-web-sync-reading-notices-conflicts.md](./2026-12-16-2319-android-v1-1-29-web-sync-reading-notices-conflicts.md) |
| 2026-12-16 23:07 | `android` | `committed-local` | 删除 Android 协作室不可达的大纲/讨论/评审/任务旧代码及死辅助方法与冗余构造器，收拢为创作团队，净减约 1935 行，无接口与行为变更 | [2026-12-16-2307-android-remove-unreachable-collaboration-code.md](./2026-12-16-2307-android-remove-unreachable-collaboration-code.md) |
| 2026-12-16 22:40 | `fullstack` | `deployed-aliyun` | 完结确认并保护私人续写稿，状态变更阻止旧页面误操作，执笔人收到提醒并可取回草稿 | [2026-12-16-2240-preserve-private-drafts-on-completion.md](./2026-12-16-2240-preserve-private-drafts-on-completion.md) |
| 2026-12-16 22:33 | `fullstack` | `deployed-aliyun` | 接力提交断网后核对发表结果，避免已发段落变冲突草稿，接笔冲突同步执笔状态 | [2026-12-16-2233-recover-relay-publication.md](./2026-12-16-2233-recover-relay-publication.md) |
| 2026-12-16 22:26 | `fullstack` | `deployed-aliyun` | 评论通知展开对应留言和回复，标注书名段号，回看原文并保留回复草稿 | [2026-12-16-2226-targeted-paragraph-notices.md](./2026-12-16-2226-targeted-paragraph-notices.md) |
| 2026-12-16 22:14 | `frontend` | `deployed-aliyun` | 复盘趋势在手机上先显示本周或本月，旋转与筛选保持回看位置，数值可朗读 | [2026-12-16-2214-mobile-trend-current-period.md](./2026-12-16-2214-mobile-trend-current-period.md) |
| 2026-12-16 22:06 | `fullstack` | `deployed-aliyun` | 开篇创建回执丢失后找回原作，原样重试不重复发布，保留另一端新稿 | [2026-12-16-2206-confirm-publish-on-lost-response.md](./2026-12-16-2206-confirm-publish-on-lost-response.md) |
| 2026-12-16 21:50 | `frontend` | `deployed-aliyun` | 稳定清单和归档首次加载布局，手机直链优先进入正文，书架迟到保持阅读位置 | [2026-12-16-2150-stable-loading-and-story-entry.md](./2026-12-16-2150-stable-loading-and-story-entry.md) |
| 2026-12-16 21:38 | `fullstack` | `deployed-aliyun` | 商店旧确认不按新分值扣分，编辑合并库存与提示冲突，长名改期和撤销可见 | [2026-12-16-2138-life-reward-snapshot-and-long-actions.md](./2026-12-16-2138-life-reward-snapshot-and-long-actions.md) |
| 2026-12-16 21:27 | `fullstack` | `deployed-aliyun` | 合作通知定位对应团队请求，入口按未读分页，保留翻页和重试位置，横屏可操作 | [2026-12-16-2127-team-inbox-unread-followup.md](./2026-12-16-2127-team-inbox-unread-followup.md) |
| 2026-12-16 21:13 | `frontend` | `deployed-aliyun` | 长标题不再挤走阅读器、团队、目标和归档控件，续读保留段前位置，归档搜索兼容拼音输入 | [2026-12-16-2113-long-titles-reader-gaps-archive-search.md](./2026-12-16-2113-long-titles-reader-gaps-archive-search.md) |
| 2026-12-16 21:04 | `fullstack` | `deployed-aliyun` | 助手仅记录成功问答，跨页同步清空，保留长答与失败输入，可停止等待，修复首页窄屏和清单点击范围 | [2026-12-16-2104-assistant-retry-clear-and-touch.md](./2026-12-16-2104-assistant-retry-clear-and-touch.md) |
| 2026-12-16 20:55 | `frontend` | `deployed-aliyun` | 修复独立模拟盘及简报导航溢出和对比度，提高主站页脚可点范围，压缩窄屏只读归档空白 | [2026-12-16-2055-responsive-archive-trade-navigation.md](./2026-12-16-2055-responsive-archive-trade-navigation.md) |
| 2026-12-16 20:44 | `fullstack` | `deployed-aliyun` | 快速换书、搜索和切日取消已过时读取，日常与目标等新增支持原样重试，日常响应不再附带无关目标树 | [2026-12-16-2044-navigation-cancel-life-create.md](./2026-12-16-2044-navigation-cancel-life-create.md) |
| 2026-12-16 20:36 | `fullstack` | `deployed-aliyun` | 按标签页和段落恢复评论与修订，支持对照修订新版本，保护失效回复目标，评论重试不再重复发布 | [2026-12-16-2036-paragraph-edit-recovery.md](./2026-12-16-2036-paragraph-edit-recovery.md) |
| 2026-12-16 20:26 | `fullstack` | `deployed-aliyun` | 广场、团队、通知与助手使用原生弹窗并修复横屏，资料和消息失败可重试，通知按页查看与筛选未读 | [2026-12-16-2026-dialog-focus-inbox-pages.md](./2026-12-16-2026-dialog-focus-inbox-pages.md) |
| 2026-12-16 20:12 | `fullstack` | `deployed-aliyun` | 长篇详情按十段切换与直达最新，大厅只保留摘要，沉浸和上文保持全文，删除前核对段落 | [2026-12-16-2012-long-story-navigation-and-delete-check.md](./2026-12-16-2012-long-story-navigation-and-delete-check.md) |
| 2026-12-16 20:02 | `fullstack` | `deployed-aliyun` | 清单按北京时间换日，保留在编日期和输入，合并跨标签页同步，刷新失败保留现有进度，校正排期计分帮助 | [2026-12-16-2002-life-midnight-and-tab-refresh.md](./2026-12-16-2002-life-midnight-and-tab-refresh.md) |
| 2026-12-16 19:53 | `fullstack` | `deployed-aliyun` | 跨标签页切换账号时拦截旧页写入，返回页面先核对账号并保护未提交输入，助手新对话按账号分开 | [2026-12-16-1953-cross-tab-account-guard.md](./2026-12-16-1953-cross-tab-account-guard.md) |
| 2026-12-16 19:44 | `fullstack` | `deployed-aliyun` | 横屏和矮屏首页保留两个入口与小图，限时读取和重连恢复登录，历史归档明确失败与重试状态 | [2026-12-16-1944-home-rotation-reconnect-and-archive.md](./2026-12-16-1944-home-rotation-reconnect-and-archive.md) |
| 2026-12-16 19:34 | `fullstack` | `deployed-aliyun` | 续写恢复选区和视口，实时更新工作台预览，交稿和移交核对草稿版本与执笔轮次 | [2026-12-16-1934-relay-conflicts-and-cursor.md](./2026-12-16-1934-relay-conflicts-and-cursor.md) |
| 2026-12-16 19:25 | `fullstack` | `deployed-aliyun` | 保护开篇断网稿与多设备编辑，按版本检查保存和发布，冲突可对照全文，空白方式切换不再清稿 | [2026-12-16-1925-opening-revision-and-recovery.md](./2026-12-16-1925-opening-revision-and-recovery.md) |
| 2026-12-16 19:17 | `fullstack` | `deployed-aliyun` | 清单挑选分清空结果与空目标，防止重复排期，收紧弹窗焦点，网页排期只返回当天清单，修正恢复已跳过事项的容量检查 | [2026-12-16-1917-life-picker-focus-and-scheduling.md](./2026-12-16-1917-life-picker-focus-and-scheduling.md) |
| 2026-12-16 19:09 | `fullstack` | `deployed-aliyun` | 修复手机作品直链定位，项目大厅一键续读最近作品，读至末尾后可直接从第一段新续写开始 | [2026-12-16-1909-novel-resume-and-mobile-deeplinks.md](./2026-12-16-1909-novel-resume-and-mobile-deeplinks.md) |
| 2026-12-16 15:18 | `fullstack` | `deployed-aliyun` | 统一主站纸色与夜间主题，首页加入今日进度，精简登录与写作，改进清单复盘并为管理台增加服务端检索与分页 | [2026-12-16-1518-site-paper-theme-and-personal-overview.md](./2026-12-16-1518-site-paper-theme-and-personal-overview.md) |
| 2026-12-16 14:16 | `fullstack` | `deployed-aliyun` | 网页项目大厅支持书名和创建者搜索、可接力与个人筛选，沉浸阅读新增段落目录和本机进度，收紧登录后首屏 | [2026-12-16-1416-novel-lobby-search-and-reading-position.md](./2026-12-16-1416-novel-lobby-search-and-reading-position.md) |
| 2026-12-16 12:34 | `android` | `deployed-aliyun` | 同步全员强制绑定邮箱门禁与接力广场重构至 Android v1.1.28（versionCode 30），修复 smoke-test 同秒排序偶发波动并构建发布正式签名 APK | [2026-12-16-1234-android-v1-1-28-mandatory-email-bind-and-relay-plaza.md](./2026-12-16-1234-android-v1-1-28-mandatory-email-bind-and-relay-plaza.md) |
| 2026-12-16 01:02 | `fullstack` | `deployed-aliyun` | 将创作者社区重构为接力广场：顶栏合并写作勋章入口，上线等你接力空笔待续与全站新鲜接力流、极简笔名签名与勋章墙收拢、极简作者卡与同舟合写记录，保持安卓 v1.1.26 接口兼容 | [2026-12-16-0102-relay-plaza-refactor.md](./2026-12-16-0102-relay-plaza-refactor.md) |
| 2026-12-16 00:28 | `fullstack` | `deployed-aliyun` | 升级为全员强制绑定邮箱门禁：所有存量账号（含管理员）未绑定主流邮箱前拦截全部业务 API（403 EMAIL_BIND_REQUIRED）与页面，提供不可跳过绑定卡片与跨页回跳 | [2026-12-16-0028-mandatory-email-binding-gate.md](./2026-12-16-0028-mandatory-email-binding-gate.md) |
| 2026-12-15 23:04 | `android` | `deployed-aliyun` | 同步网站最新能力至 Android v1.1.27（versionCode 29）：四标签人生进度条与复盘驾驶舱、长期目标/按次计分/改期撤销、邮箱唯一认证与账号找回、世界书下线与本人只读归档 | [2026-12-15-2304-android-v1-1-27-life-cockpit-email-auth-worldbook-archive.md](./2026-12-15-2304-android-v1-1-27-life-cockpit-email-auth-worldbook-archive.md) |
| 2026-12-14 23:51 | `fullstack` | `deployed-aliyun` | 上线主流邮箱唯一认证与账号找回体系：26域白名单与别名归一化去重、自托管暗夜活字SVG图形码、零依赖原生SMTP发信、单IP每日注册上限、用户名/邮箱双登录、找回用户名重置密码及老账号绑定引导 | [2026-12-14-2351-email-unique-auth-and-recovery.md](./2026-12-14-2351-email-unique-auth-and-recovery.md) |
| 2026-12-14 23:14 | `fullstack` | `deployed-aliyun` | 阶段一下线流浪世界书：全站收拢为流浪小说与人生进度条双入口，小说内仅对历史关联作品保留只读折叠备注，独立页瘦身为本人只读归档与TXT/JSON导出，后端写接口统一退役410 | [2026-12-14-2314-retire-worldbook-to-readonly-archive.md](./2026-12-14-2314-retire-worldbook-to-readonly-archive.md) |
| 2026-12-14 22:35 | `fullstack` | `deployed-aliyun` | 人生进度条升级四标签架构，新增「复盘」驾驶舱（热力图、周月三轨趋势、目标精力分布与里程碑）及目标页进度可视化 | [2026-12-14-2235-life-review-cockpit-and-goal-progress.md](./2026-12-14-2235-life-review-cockpit-and-goal-progress.md) |
| 2026-12-14 20:46 | `fullstack` | `deployed-aliyun` | 重构人生进度条为三标签清爽工作台：规划与执行分离、左右分栏目标页、极简今日清单（砍专注与冗余控件，留三环） | [2026-12-14-2046-life-workspace-streamline-redesign.md](./2026-12-14-2046-life-workspace-streamline-redesign.md) |
| 2026-12-14 17:33 | `fullstack` | `deployed-aliyun` | 主线与支线新增长期目标（无完成终点、持续累计积分、快捷安排与已完成子项自动折叠）并幂等迁移 is_ongoing 列 | [2026-12-14-1733-life-ongoing-goals.md](./2026-12-14-1733-life-ongoing-goals.md) |
| 2026-12-14 17:04 | `fullstack` | `deployed-aliyun` | 人生进度条清单新增单条与批量改期、顺延天数与整理条、昨日未完成单次日常折叠拉取及 5 秒撤销 | [2026-12-14-1704-life-day-reschedule-and-carry-triage.md](./2026-12-14-1704-life-day-reschedule-and-carry-triage.md) |
| 2026-12-14 00:32 | `fullstack` | `deployed-aliyun` | 重做网页人生进度条清单、专注、周复盘、任务树和商店筛选，修复顺延与撤分，兑换支持防重 | [2026-12-14-0032-life-focus-week-review.md](./2026-12-14-0032-life-focus-week-review.md) |
| 2026-12-14 00:16 | `frontend` | `deployed-aliyun` | 公开世界书支持书内搜索与分类筛选、清空搜索恢复列表、原页重试及切换书架刷新计数 | [2026-12-14-0016-worldbook-reader-filters.md](./2026-12-14-0016-worldbook-reader-filters.md) |
| 2026-12-10 16:45 | `fullstack` | `local-only` | 修复人生进度条顺延完成、日期乱序读取、商店余额同步与新建事情上级选择 | [2026-12-10-1645-life-progress-flow-consistency.md](./2026-12-10-1645-life-progress-flow-consistency.md) |
| 2026-12-10 01:42 | `fullstack` | `deployed-aliyun` | 统一人生进度条与全站暗夜活字 UI、删除冗余说明并增强易用性（日常快加/行内设分/折叠展开/钱包直达），全面优化手机网页端适配，并发布暗夜活字风格 + 原生人生进度条 Android v1.1.26 | [2026-12-10-0142-life-ui-mobile-and-android-nocturne-v1-1-26.md](./2026-12-10-0142-life-ui-mobile-and-android-nocturne-v1-1-26.md) |
| 2026-12-10 01:05 | `fullstack` | `deployed-aliyun` | 主线/支线和每个目标不再显示完成百分比进度条，改为显示这棵子树里已完成的目标和事情拿到的积分总和 | [2026-12-10-0105-life-earned-points-instead-of-percent.md](./2026-12-10-0105-life-earned-points-instead-of-percent.md) |
| 2026-12-10 00:20 | `fullstack` | `deployed-aliyun` | 主线/支线改成可任意位置插入的任务树（上方/下方/里面加目标或事情、由下到上套一层目标、上移下移），新建事情自动进当天清单，没做完顺延到第二天 | [2026-12-10-0020-life-task-tree-insert-and-carry.md](./2026-12-10-0020-life-task-tree-insert-and-carry.md) |
| 2026-12-10 00:02 | `frontend` | `deployed-aliyun` | 移除全站顶部导航与页脚中的 A 股模拟盘可见入口，保留 /trade/ 直达访问并新增防回归冒烟断言 | [2026-12-10-0002-hide-trade-visible-entries.md](./2026-12-10-0002-hide-trade-visible-entries.md) |
| 2026-12-09 23:41 | `fullstack` | `deployed-aliyun` | 日常只在每天的清单里体现：去掉日常标签页，日常按天新建/编辑/删除，只在加入当天出现，勾「每天重复」才每天自动进清单；后端新增按天建日常接口并拒绝通用入口 | [2026-12-09-2341-life-daily-only-in-day-list.md](./2026-12-09-2341-life-daily-only-in-day-list.md) |
| 2026-12-09 23:10 | `fullstack` | `deployed-aliyun` | 日常轨道去掉长期目标层：前端平铺列出全部日常具体事情并隐藏类型与上级，后端拒绝在日常建目标、挂在上级下或改成目标，同步文案、助手知识与测试 | [2026-12-09-2310-life-daily-flat-tasks-no-goals.md](./2026-12-09-2310-life-daily-flat-tasks-no-goals.md) |
| 2026-12-09 14:47 | `frontend` | `deployed-aliyun` | 人生进度条界面质感升级：总览仪表、图标标签栏、目标树连线、清单/商店卡片与移动端收敛，功能与接口不变 | [2026-12-09-1447-life-progress-bar-ui-premium.md](./2026-12-09-1447-life-progress-bar-ui-premium.md) |
| 2026-12-09 00:53 | `fullstack` | `deployed-aliyun` | 把 PACA 大改并更名为「人生进度条」：新增 life_* 数据表与 /wf/api/life 接口、life.html/css/js 五个分区、主线/支线/日常三轨积分与生命商店，并同步全站导航、登录回跳与助手知识 | [2026-12-09-0053-life-progress-bar.md](./2026-12-09-0053-life-progress-bar.md) |
| 2026-12-08 22:04 | `frontend` | `deployed-aliyun` | 验收发现并修复 trade 子站移动端导航触控目标被基础规则覆盖的缺陷（34px→44px），并补齐登录态验收记录 | [2026-12-08-2204-ui-acceptance-fix-trade-mobile-touch-target.md](./2026-12-08-2204-ui-acceptance-fix-trade-mobile-touch-target.md) |
| 2026-12-08 17:51 | `frontend` | `committed-local` | 全站 UI 系统化精修：统一设计令牌至 site-tokens.css、断点收敛为四档、页头导航一致化并让 trade 接入主站导航，修复空态留白与横幅空洞 | [2026-12-08-1751-ui-system-tokens-breakpoints-nav-unify.md](./2026-12-08-1751-ui-system-tokens-breakpoints-nav-unify.md) |
| 2026-12-08 15:51 | `frontend` | `deployed-aliyun` | 修复提示条被 AI 助手悬浮按钮遮挡、原始英文报错直出与 Windows 衬线回退，并补齐元信息、跳转链接、main 地标与手机端触控目标 | [2026-12-08-1551-ui-toast-error-font-a11y-polish.md](./2026-12-08-1551-ui-toast-error-font-a11y-polish.md) |
| 2026-12-06 15:07 | `backend` | `deployed-aliyun` | 全量后端四阶段安全、并发事务、数据库/查询性能、AI 助手与交易引擎加固，并新增 17 项服务端加固回归测试 | [2026-12-06-1507-server-security-concurrency-perf-hardening.md](./2026-12-06-1507-server-security-concurrency-perf-hardening.md) |
| 2026-12-06 13:01 | `android` | `deployed-aliyun` | 同步全量 Web/后端新特性至 Android v1.1.25（世界书×小说强关联与正典保护、16档写作字数/连更勋章称号、不含空白有效字数及段落交互优化） | [2026-12-06-1301-android-v1-1-25-worldbook-awards-sync.md](./2026-12-06-1301-android-v1-1-25-worldbook-awards-sync.md) |
| 2026-12-06 12:39 | `fullstack` | `deployed-aliyun` | 上线写作字数奖励与称号系统：500至50万有效字（9档）+ 3至365天连更（7档）、历史追溯静默补发、一次性防刷解锁、称号佩戴与社区/段落展示 | [2026-12-06-1239-writing-word-count-awards-system.md](./2026-12-06-1239-writing-word-count-awards-system.md) |
| 2026-12-06 10:28 | `fullstack` | `deployed-aliyun` | 全站写作字数统计与 12000 字上限统一改为不含空白字符的有效字数，前后端与 SQLite 口径完全一致 | [2026-12-06-1028-effective-non-whitespace-word-count.md](./2026-12-06-1028-effective-non-whitespace-word-count.md) |
| 2026-12-06 10:17 | `frontend` | `deployed-aliyun` | 评论数为 0 时隐藏空评论区且不显示 0 条评论，并将写评论按钮并入每段操作按钮排 | [2026-12-06-1017-inline-write-comment-hide-zero-count.md](./2026-12-06-1017-inline-write-comment-hide-zero-count.md) |
| 2026-12-06 10:06 | `frontend` | `deployed-aliyun` | 移除文本域与续写全屏弹窗的底部渐隐遮罩，解决续写超框自动下拉时底行文字虚化，并增加续写框底部滚动留白 | [2026-12-06-1006-no-fade-overflowing-relay-textarea.md](./2026-12-06-1006-no-fade-overflowing-relay-textarea.md) |
| 2026-12-06 02:13 | `fullstack` | `deployed-aliyun` | 彻底删除历史作品回响数据、归档展示与写入接口，清理相关样式与查询，保留空读接口兼容旧版安卓 | [2026-12-06-0213-remove-project-feedback-completely.md](./2026-12-06-0213-remove-project-feedback-completely.md) |
| 2026-12-06 01:56 | `fullstack` | `deployed-aliyun` | 落地阶段一世界书×流浪小说强关联：1对多宇宙挂载、正典防篡改锁与修订留痕、续写者词条提案审批、全站登录门禁、小说顶部铭牌与正文词条点查、续写实时设定参考栏 | [2026-12-06-0156-worldbook-novel-strong-link-canon-lock.md](./2026-12-06-0156-worldbook-novel-strong-link-canon-lock.md) |
| 2026-12-06 00:36 | `frontend` | `deployed-aliyun` | 首页主视觉文字块垂直居中，并将下方三栏功能卡片整合为主横幅内三个入口按钮（流浪小说 / 流浪世界书 / PACA） | [2026-12-06-0036-home-hero-lift-three-buttons.md](./2026-12-06-0036-home-hero-lift-three-buttons.md) |
| 2026-12-05 23:24 | `fullstack` | `deployed-aliyun` | 公开 PACA 全站导航与首页三栏布局、实现接力 24 小时无编辑防死锁自动释放、归档作品回响并精简三栏社区，同步发布 Android v1.1.24 | [2026-12-05-2324-paca-public-lock-timeout-community-slim-android.md](./2026-12-05-2324-paca-public-lock-timeout-community-slim-android.md) |
| 2026-12-05 22:37 | `frontend` | `deployed-aliyun` | 全站视觉颠覆性重构为暗夜活字（Nocturne Atelier · 墨玉与朱砂）体系，交互与操作体感保持不变 | [2026-12-05-2237-nocturne-atelier-ui-redesign.md](./2026-12-05-2237-nocturne-atelier-ui-redesign.md) |
| 2026-12-05 22:05 | `tooling` | `committed-local` | 更新 AGENTS.md 与变更记录技能说明，改为每次代码修改须先提交并推送至 Git 远程 | [2026-12-05-2205-require-git-push-on-changes.md](./2026-12-05-2205-require-git-push-on-changes.md) |
| 2026-12-05 21:56 | `frontend` | `deployed-aliyun` | 书架切换按钮在标题横幅下方水平居中 | [2026-12-05-2156-center-worldbook-switch.md](./2026-12-05-2156-center-worldbook-switch.md) |
| 2026-12-05 21:53 | `frontend` | `deployed-aliyun` | 个人与公开书架的切换按钮独立放在标题横幅下方 | [2026-12-05-2153-worldbook-upper-navigation.md](./2026-12-05-2153-worldbook-upper-navigation.md) |
| 2026-12-05 19:29 | `frontend` | `deployed-aliyun` | 首页顶部导航加入最新版安卓 APK 下载入口 | [2026-12-05-1929-homepage-android-download.md](./2026-12-05-1929-homepage-android-download.md) |
| 2026-12-05 19:21 | `frontend` | `deployed-aliyun` | 世界书按访问身份打开书架，优化手机选书、总览编辑和分类阅读 | [2026-12-05-1921-worldbook-shelf-and-editor.md](./2026-12-05-1921-worldbook-shelf-and-editor.md) |
| 2026-12-05 00:28 | `frontend` | `deployed-aliyun` | 大厅默认显示七个项目 | [2026-12-05-0028-seven-lobby-projects.md](./2026-12-05-0028-seven-lobby-projects.md) |
| 2026-12-05 00:23 | `frontend` | `deployed-aliyun` | 项目大厅改用展开全部项目，其他滚动框保留渐隐 | [2026-12-05-0023-expandable-lobby-only.md](./2026-12-05-0023-expandable-lobby-only.md) |
| 2026-12-05 00:19 | `frontend` | `deployed-aliyun` | 恢复大厅滚动列表，并在可继续下滑的滚动框底部渐隐半行 | [2026-12-05-0019-scroll-bottom-hint.md](./2026-12-05-0019-scroll-bottom-hint.md) |
| 2026-12-04 23:56 | `fullstack` | `deployed-aliyun` | 上线纯正文阅读、双视图协作室及可按段浏览上文的接力编辑器 | [2026-12-04-2356-streamline-reading-room-and-relay.md](./2026-12-04-2356-streamline-reading-room-and-relay.md) |
| 2026-12-04 23:52 | `backend` | `local-only` | 退役协作方向、大纲、讨论、任务、评审写入口与交接，保留段落评论与修订 | [2026-12-04-2352-retire-collaboration-api.md](./2026-12-04-2352-retire-collaboration-api.md) |
| 2026-12-04 23:50 | `frontend` | `local-only` | 网页协作室仅保留世界书和团队，移除废弃功能的跨页入口 | [2026-12-04-2350-collaboration-room-two-tabs.md](./2026-12-04-2350-collaboration-room-two-tabs.md) |
| 2026-12-04 23:49 | `frontend` | `local-only` | 沉浸阅读仅呈现正文和可选作者，评论交互留在详情与弹窗 | [2026-12-04-2349-pure-reader.md](./2026-12-04-2349-pure-reader.md) |
| 2026-12-04 22:51 | `fullstack` | `deployed-aliyun` | 段落评论与回复按发表时间从早到晚预览和展开 | [2026-12-04-2251-oldest-comments-first.md](./2026-12-04-2251-oldest-comments-first.md) |
| 2026-12-04 22:36 | `frontend` | `deployed-aliyun` | 评论与回复在段下直接显示北京时间 | [2026-12-04-2236-comment-publish-time.md](./2026-12-04-2236-comment-publish-time.md) |
| 2026-12-04 22:24 | `fullstack` | `deployed-aliyun` | 段下首屏直接展示两条评论及各两条回复，更多评论和更多回复独立控制 | [2026-12-04-2224-immediate-two-by-two-comments.md](./2026-12-04-2224-immediate-two-by-two-comments.md) |
| 2026-12-04 22:09 | `fullstack` | `deployed-aliyun` | 段下预览仅取一级评论，每条评论的回复独立展开和收起 | [2026-12-04-2209-per-comment-reply-folds.md](./2026-12-04-2209-per-comment-reply-folds.md) |
| 2026-12-04 21:59 | `fullstack` | `deployed-aliyun` | 上线段落评论折叠预览和发布者删除，并使用真实登录账号验收 | [2026-12-04-2159-inline-comments-and-author-withdrawal.md](./2026-12-04-2159-inline-comments-and-author-withdrawal.md) |
| 2026-12-04 21:14 | `fullstack` | `deployed-aliyun` | 段落评论支持任意层回复，修订与讨论脱钩并完整保留版本历史 | [2026-12-04-2114-paragraph-comments-and-independent-revisions.md](./2026-12-04-2114-paragraph-comments-and-independent-revisions.md) |
| 2026-12-04 20:38 | `fullstack` | `deployed-aliyun` | 完成第三阶段模块化与性能优化：项目列表向后兼容分页与按需查询、抽离 wf/worldbook 独立 CSS/JS 静态资源、将 7000 行 wf-app.js 拆分为 6 个领域路由模块 | [2026-12-04-2038-phase3-projects-pagination-asset-split-and-backend-routes.md](./2026-12-04-2038-phase3-projects-pagination-asset-split-and-backend-routes.md) |
| 2026-12-04 20:30 | `fullstack` | `deployed-aliyun` | 完成第二阶段一致性优化：抽离全站与模拟盘共享 API 配置、升级缓存号、补齐弹窗无障碍支持、同步 README 并新增模拟盘自动化冒烟测试 | [2026-12-04-2030-phase2-unified-api-config-a11y-and-trade-tests.md](./2026-12-04-2030-phase2-unified-api-config-a11y-and-trade-tests.md) |
| 2026-12-04 20:20 | `fullstack` | `deployed-aliyun` | 完成第一阶段安全与工程加固（Cookie SameSite/Origin 校验、Express 异步与并发注册保护、Nginx/语法检查升级）并清除全部历史遗留文件 | [2026-12-04-2020-phase1-security-hardening-and-legacy-cleanup.md](./2026-12-04-2020-phase1-security-hardening-and-legacy-cleanup.md) |
| 2026-12-04 20:11 | `tooling` | `committed-local` | 新增 agent-change-log 技能与 AGENTS.md 强制交接文档规则 | [2026-12-04-2011-add-agent-change-log-skill.md](./2026-12-04-2011-add-agent-change-log-skill.md) |
