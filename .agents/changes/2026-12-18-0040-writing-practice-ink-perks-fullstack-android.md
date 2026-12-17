---
timestamp: "2026-12-18 00:40:20 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "e72ed04"
summary: "上线练笔工坊与墨滴独立积分体系、四大站内权益（限时置顶/段落文房赠礼/双称号与名片装扮/全站6套跨设备同步主题）并同步发布 Android v1.1.30"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/practice-catalog.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/server.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ApiClient.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/AppScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/CreatorCommunityScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/HomeScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelAdminScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/PracticeScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ProfileScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/Ui.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WritingAwards.java"
  - "android-app/app/src/main/res/drawable/ic_pen.xml"
  - "android-app/app/src/main/res/drawable/ic_theme.xml"
  - "android-app/release-notes.json"
  - "android-app/version.properties"
  - "index.html"
  - "life.html"
  - "package.json"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-writing-awards.js"
  - "scripts/test-writing-practice.js"
  - "site-config.js"
  - "site-notices.js"
  - "site-tokens.css"
  - "site-ui.css"
  - "trade/index.html"
  - "trade/reports.html"
  - "wf.css"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 上线练笔工坊与墨滴独立积分体系、四大站内权益并同步发布 Android v1.1.30

## 1. 变更背景与目标 (Why)

站方需要一套**独立于人生进度条积分**的写作激励闭环：用户每日做 AI 出题续写并接受五维批改，赚取无上限的「墨滴」，再兑换站内四大权益（限定主题皮肤、限定练笔称号、作者名片装扮、流浪小说作品限时置顶），并可对他人段落做文房赠礼。

选型理由：
- 墨滴单独记账（`ink_accounts` + `ink_ledger`），不与人生进度条积分混用，避免两套积分互相污染；
- 权益目录、墨滴换算与每日轮换全部收敛到纯函数模块 `aliyun-backend/practice-catalog.js`，杜绝各路由硬编码口径不一致；
- 远程 AI 出题/批改失败**一律 503，绝不回落 mock**（否则会凭空发墨滴），仅 `providerName === 'mock'` 时使用本地实现；
- 三端（后端 / 网页 / Android v1.1.30）一次性同步，避免「网页能买皮肤、App 不能」的能力割裂。

## 2. 核心改动定位 (Where & What)

### 后端（Stage A）

- `aliyun-backend/practice-catalog.js`（新增）：领域目录纯函数。导出 `PRACTICE_GENRES/SKILLS/DIFFICULTIES`、约束常量（`DAILY_PROMPT_SLOTS=3`、`MAX_PRACTICE_ATTEMPTS_PER_PROMPT=3`、`MIN/MAX_PRACTICE_EFFECTIVE_CHARS=100/1500`、`MAX_PRACTICE_RAW_CHARS=4000`、`MAX_PRACTICE_INSPIRATION_LENGTH=120`、`DEFAULT_MAX_DAILY_PRACTICE_GRADES=30`、`DEFAULT_MAX_DAILY_CUSTOM_PROMPTS=15`、`PROJECT_BOOST_COOLDOWN_HOURS=24`、`MAX_DAILY_GIFT_INK_TO_SAME_AUTHOR=200`、`MAX_GIFT_MESSAGE_LENGTH=120`）、`gradeFromScore`、`computePracticeInk`（60 分及格线防灌水）、四大权益目录 `THEME_PERKS/TITLE_PERKS/NAMECARD_PERKS/BOOST_TIERS/GIFT_CATALOG` 与 `resolveDailyPromptPlan(dateKey)` 确定性每日三题轮换。
- `aliyun-backend/routes/practice.js`（新增）：15 个路由 + 共享助手 `getInkAccount/getInkBalance/getUnlockedPerkKeys/getUserPreferences/getCreatorPerkFields/getProjectBoostFields/getContinuationGiftSummary/getPracticeOverview`。全部写积分/解锁/置顶/赠礼在 `db.transaction(...).immediate()` 内原子完成。
- `aliyun-backend/db.js`：新增 9 张表 `practice_prompts`、`practice_sessions`、`practice_attempts`、`practice_ai_usage`、`ink_accounts`、`ink_ledger`、`user_unlocked_perks`、`project_boosts`、`continuation_gifts`（含索引），并为 `creator_profiles` 幂等补 3 列 `equipped_practice_title_key` / `equipped_namecard_key` / `active_theme_key`（`TEXT NOT NULL DEFAULT ''`）。
- `aliyun-backend/ai-provider.js`：新增 `generatePracticePrompt` / `gradePracticeSubmission` 与 `PracticeAIUnavailableError`；远程失败抛 503 不回落 mock；`suggestions` 上限 3→4；`pickMockSiteAssistant` 新增练笔/墨滴问答。
- `aliyun-backend/wf-shared.js`：通知类型扩展 `gift` / `boost`。
- `aliyun-backend/wf-app.js`：作者资料 `mapCreatorProfile` 增加 `equippedPracticeTitle` / `equippedNamecard` / `receivedGiftsCount` / `receivedGiftsInk` / 本人 `inkBalance`；创作者列表批量 `getCreatorPerkFields` 避免 N+1。
- `aliyun-backend/routes/auth-assistant.js`：`GET /wf/api/auth/me` 顶层增加 `inkBalance` 与 `preferences`，`?overview=1` 增加 `overview.practice`；健康检查增加 `writingPractice: true` / `inkPerks: true`。
- `aliyun-backend/routes/projects-collaboration.js`：项目对象增加 `activeBoost` / `boostCooldownUntil`；段落对象增加 `authorPracticeTitle` / `authorNamecard` / `giftSummary`。
- `aliyun-backend/routes/writing-admin.js`：管理台项目列表增加 `activeBoost` / `boostCooldownUntil`。
- `aliyun-backend/routes/community.js`：接力广场 `openRelayProjects[].lastAuthorPracticeTitle/lastAuthorNamecard`、`recentRelays[].authorPracticeTitle/authorNamecard`。
- `aliyun-backend/server.js`：`/health` 增加 `writingPractice: true` / `inkPerks: true`。
- `aliyun-backend/site-knowledge.js`：`CORE_GUIDE` 新增「练笔工坊与墨滴权益」章节，`SITE_PAGES` 纳入 `practice.html`。
- `package.json`：`test` 脚本末尾接入 `node scripts/test-writing-practice.js`。
- `scripts/test-writing-practice.js`（新增）、`scripts/test-writing-awards.js`、`scripts/test-life-progress.js`：新增练笔/墨滴自动化测试；后两者因 `overview` 增量返回 `practice` 字段补充断言。

### 网页端（Stage B）

- `practice.html` / `practice.css` / `practice.js`（新增）：练笔工坊完整页面，`body[data-wf-page="practice"].writing-page`，4 标签（今日练笔 / 档案成长 / 墨滴商城 / 墨滴流水）+ `#write/#history/#store/#ledger` hash 定位；登录门禁 `#authGate`；含一键转开篇原生 `<dialog>` 与 409 覆盖确认。
- `site-tokens.css`：在 `:root[data-appearance]`（night）与 `paper` 之后新增 4 套限定皮肤 `celadon`（青玉宣纸·浅）/ `parchment`（古籍羊皮·浅）/ `pine`（松烟墨绿·深）/ `indigo`（靛蓝夜航·深），每套覆盖全部 `--wf-*` 变量与 `color-scheme`。
- `site-config.js`：识别 6 个合法外观并设置 `<meta name="theme-color">`；`announceSession(me)` 处理 `me.preferences`（`unlockedThemes` / `activeTheme` 跨设备同步，未解锁或退出登录回落 `night`）；`#appearanceToggle` 未解锁时保持 `night <-> paper`、已解锁时在解锁集合内循环并静默调用 `POST /wf/api/ink/perks/equip`；新增导出 `setAppearance(value,{sync})` / `getAppearance()` / `setUnlockedThemes(list)` / `THEME_META`。
- `site-ui.css`：限定皮肤图标规则 + 作品类通知跳转链接样式。
- `index.html` / `wf.html` / `life.html` / `worldbook.html`：主导航统一三入口（流浪小说 / 练笔工坊 / 人生进度条）；`index.html` 新增第三入口 `#homePractice` 并精修响应式。
- `site-notices.js`：`renderOverview` 联动 `#homePractice`；新增 `gift` / `boost` 通知跳转 `wf.html?project=...`。
- `wf.js` / `wf.css`：双称号并列 `.practice-title-pill`、名片装扮 `namecard-vermilion/gilded/jade`、限时置顶弹窗 `#boostDialog` + 管理员撤回、段落赠礼 `#giftSendDialog` / `#giftHistoryDialog`、`?openOpening=1` 深链、`?next=practice.html` 白名单。
- `scripts/test-practice-ui.js`（新增）；`scripts/smoke-test.js`（主站扫描页 3→4）、`scripts/test-continuation-ui.js` 与 `scripts/test-relay-plaza.js`（缓存号断言 v39/v46 → v40/v47）。

### Android v1.1.30（Stage C）

- `android-app/version.properties`：`VERSION_CODE=32`、`VERSION_NAME=1.1.30`。
- `android-app/release-notes.json`：`releasedAt: "2026-12-17"`，15 条更新说明。
- `Ui.java`：色板常量由 `public static final int` 改为 `public static int` 可变令牌（默认 night，零破坏调用点）；新增 `applyTheme(String)` / `currentTheme()` / `isLightTheme()` / `themeName(String)` / `isLimitedTheme(String)` / `themePreviewSwatch(String)` / `withAlpha(int,double)` / `practiceTitleBadge(Context,String,String)` 与 `(Context,JSONObject)` / `applyNamecardStyle(View,String)` / `countEffectiveWords(CharSequence)`；输入栏与下拉框改用新增的 `FIELD` 令牌。
- `AppScreen.java`：新增 `NAV_NOVEL` / `NAV_PRACTICE`。
- `ApiClient.java`：封装全部 15 个练笔/墨滴接口（`getPracticeHome`、`createCustomPracticePrompt`、`getPracticePromptDetail`、`savePracticeDraft`、`submitPracticeAttempt`、`transferPracticeToOpening`、`getPracticeHistory`、`getInkStore`、`getInkLedger`、`unlockInkPerk`、`equipInkPerk`、`boostProject`、`adminRevokeProjectBoost`、`sendContinuationGift`、`getContinuationGifts`）。
- `MainActivity.java`：`SharedPreferences("wf_appearance")` 缓存本机主题；`applySessionAppearance(JSONObject)` 消费 `/auth/me` 的 `inkBalance` / `preferences`（服务端 `activeTheme` 优先，限定皮肤未解锁回落 night，未登录/退出回落 night）；`switchTheme(String,boolean)` 更新色板 + 写缓存 + `rebuildShell()` + 可选云端 `equipInkPerk("theme", key)`；`cycleTheme()` / `themeCycle()` / `isThemeUnlocked(String)` / `inkBalance()` / `setInkBalance(int)` / `openNovelOpeningDraft()` / `openPracticeStore()`；底部导航升级为 首页 / 小说 / 练笔 / 进度 / 我的 5 项；顶栏新增主题切换按钮；系统栏按深浅色切换图标明暗。
- `HomeScreen.java`：新增「创作入口」三大卡片（流浪小说 / 练笔工坊 / 人生进度条），练笔卡片消费 `overview.practice` 展示 `今日已练 X / 3 题 · N 墨滴` 或 `今日 3 道新题待续写 · N 墨滴`。
- `PracticeScreen.java`（新增，1850 行）：`TAB_WRITE/TAB_HISTORY/TAB_STORE/TAB_LEDGER` 四标签 + 内部静态类 `PracticeSessionScreen`（作答、实时不含空白有效字数 100~1500、本机草稿暂存、提交/复评、503 保稿重试、第 1/2/3 稿报告切换、五维进度条、按意见继续修订、一键转开篇含 409 覆盖确认）。本机草稿 key 为 `draftStorageKey()` = `{userId}:{promptId}`（未登录为 `guest:{promptId}`），与网页端 `practice.js` 口径一致，避免每日精选共享 `promptId` 在切换账号时草稿串号。
- `NovelScreen.java`：导航分区改 `NAV_NOVEL`；大厅卡片「限时置顶」徽章；详情页 `addBoostSection` / `showBoostDialog`（24h 80 墨滴 / 72h 200 墨滴，409 读取 `cooldownUntil`）；段落头双称号并列（`HorizontalScrollView` 防窄屏溢出）；段落文房赞赏汇总条 + `showGiftDetailDialog`；非本人段落「赠礼」`showGiftSendDialog`（4 档礼物、50% 回馈、120 字赠言）。
- `NovelAdminScreen.java`：项目卡展示限时置顶状态 + 「撤回限时置顶」`revokeBoost()`。
- `CreatorCommunityScreen.java`：新增 `badgeStrip` 双称号并列构建器；`openRelayCard` / `recentRelayCard` / `CreatorDetailScreen.summaryPanel` 接入 `lastAuthorPracticeTitle` / `authorPracticeTitle` / `equippedPracticeTitle`；名片装扮 `Ui.applyNamecardStyle`；获赠统计；「我的」新增 `renderInkPanel`。
- `ProfileScreen.java`：已登录分支新增 `addInkPanel`（墨滴余额、已佩戴称号与装扮、快捷主题切换、直达练笔工坊与墨滴商城）。
- `WritingAwards.java`：徽章改用主题令牌 `Ui.BRONZE` / `Ui.SILVER` / `Ui.withAlpha`，浅色主题下同样可读。
- `android-app/app/src/main/res/drawable/ic_pen.xml` / `ic_theme.xml`（新增）：练笔导航与主题切换图标。

### 其它

- `README.md`：Android APK 章节顶部新增 `V1.1.30 安装包` 条目（原 V1.1.29 改为「历史版本」），并更新功能概述为三大入口 + 墨滴权益 + 6 套主题。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API（新增 15 个，全部需登录，管理员接口需 admin）**：
  - `GET /wf/api/practice/home`、`POST /wf/api/practice/prompts/custom`、`GET /wf/api/practice/prompts/:id`、`PUT /wf/api/practice/prompts/:id/draft`、`POST /wf/api/practice/prompts/:id/submit`、`POST /wf/api/practice/prompts/:id/transfer-opening`（409 返回 `{error, conflict:true, existingTitle}`，`force:true` 覆盖）、`GET /wf/api/practice/history`
  - `GET /wf/api/ink/store`、`GET /wf/api/ink/ledger`、`POST /wf/api/ink/perks/unlock`、`POST /wf/api/ink/perks/equip`（`type: theme|title|namecard`，`key: ""` 为卸下）
  - `POST /wf/api/projects/:id/boost`（409 冷却期返回 `cooldownUntil`）、`POST /wf/api/admin/projects/:id/boost/revoke`
  - `POST /wf/api/continuations/:id/gifts`、`GET /wf/api/continuations/:id/gifts`
- **增量字段**：`/wf/api/auth/me` 顶层 `inkBalance` / `preferences` 与 `overview.practice`；项目 `activeBoost` / `boostCooldownUntil`；段落 `authorPracticeTitle` / `authorNamecard` / `giftSummary`；社区 `lastAuthorPracticeTitle` / `authorPracticeTitle` / `equippedPracticeTitle` / `equippedNamecard` / `receivedGiftsCount` / `receivedGiftsInk`。
- **SQLite 迁移**：9 张新表 + 索引 + `creator_profiles` 3 列，均为 `CREATE TABLE IF NOT EXISTS` / 幂等补列，线上由 `node aliyun-backend/migrate.js` 执行。
- **本地存储**：Android 新增 `SharedPreferences` `wf_appearance`（键 `active_theme`）与 `wf_practice_drafts`（键 `{userId}:{promptId}`）。
- **前端静态资源缓存号（`?v=`，已全站同步）**：`site-tokens.css?v=20261217-skins1`（7 页）、`site-ui.css?v=20261217-nav3`（7 页）、`site-config.js?v=6`（5 页）、`site-notices.js?v=entry9`（5 页）、`wf.css?v=40`、`wf.js?v=47`、`practice.css?v=1`、`practice.js?v=1`。
- **全站 AI 助手知识库**：已同步 `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE`（新增「练笔工坊与墨滴权益」章节）与 `pickMockSiteAssistant` 关键词问答。
- **XSS**：网页端 `practice.js` 零 `innerHTML` / `insertAdjacentHTML` / `document.write`；Android 全程 `TextView.setText`，无 HTML 渲染。

## 4. 验证与发布状态 (Verification & Deploy)

- **本地检查**：
  - `npm run check`：通过（63 JS 文件 + 2 内联 HTML 脚本）。
  - `npm test`：全部通过（含 `writing practice & ink perks test passed`）。
  - `npm run apk:build`：BUILD SUCCESSFUL（clean → assembleRelease → lintRelease，R8 + 资源压缩 + 正式签名）。
  - Stage B 浏览器回归（`test-site-ui.js` / `test-continuation-ui.js` / `test-life-ui.js` / `test-writing-guide.js` / `test-practice-ui.js`）在 320px~1440px 多视口全部通过。
- **Android APK**：`android-app/release/WanderingFiction-v1.1.30.apk`，versionCode 32，176580 字节，SHA-256 `c793cfae3a36c0bc1607dc7ec276c3945df398ad85138ec8ce76e2dd95db26a6`。
- **Git 状态**：基准提交 `e72ed04`；本轮 53 个文件精准 `git add`（不含 `.workbuddy/`、`a-share-daily-review-20261208.html`、`android-app/signing/`、`android-app/release/`、`aliyun-backend/.env`、`.db`）后提交为 `381a1ad`（`Launch writing practice workshop, ink perks and Android v1.1.30`），`git push origin main` 成功（`e72ed04..381a1ad`）。本节部署结果回填另起一个收尾提交。
- **线上部署状态**：`deployed-aliyun`（`tianyang@39.97.40.93:/var/www/wanderingfiction`，2026-12-18 00:44~00:47 +08:00）：
  - **生产库热备**：`node aliyun-backend/backup-db.js` 退出码 0，备份文件 `/var/www/wanderingfiction/backups/auto/wf-20261218-004431.db`（1372160 字节，better-sqlite3 在线热备 + `quick_check` 通过，保留最近 14 份）。
  - **代码同步**：`rsync -azR` 仅同步本轮 38 个文件（后端 12 + 前端/根 17 + `scripts/` 7 + `.agents/changes/` 2），**未使用 `--delete`**；同步后本地与远端 38 个文件 SHA-256 逐个一致；远端 `package.json` 依赖未变，无需 `npm install`。
  - **数据库迁移**：`node aliyun-backend/migrate.js` 退出码 0（输出 `[ALIYUN BACKEND] migrations completed`，db 为 `/var/www/wanderingfiction/aliyun-backend/data/wf.db`）。
  - **PM2**：`pm2 reload wanderingfiction-api`（cluster，id 0）退出码 0；重载后 `pm2 list` 为 `online`（pid 1096398，uptime 8s，重启计数 66）。`pm2 logs --err` 尾部 30 行只有部署前（2026-12-17）的 `[trade] news source cls failed` 旧报错，本次重载后无新增错误；`out.log` 末尾为 2026-12-18T00:45:37 的正常启动行。
  - **APK 发布**：`npm run apk:deploy` 成功，`WanderingFiction-v1.1.30.apk` 与 `WanderingFiction-latest.apk` 两次 `sha256sum -c` 均为 `OK`，发布地址 `https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.30.apk`。
- **公网核验（2026-12-18，全部通过）**：
  - `https://api.wanderingfiction.xyz/health` → HTTP 200，含 `"writingPractice":true,"inkPerks":true`；`https://api.wanderingfiction.xyz/wf/api/health` → HTTP 200，同样含两个标志。
  - 静态资源逐字节 SHA-256 与本地一致（均 HTTP 200，`Accept-Encoding: identity`）：`practice.html` `3ee702e24cc89609048646b4cfdc48ee08c8098b61eebb7ee64305223e13e1a4`、`practice.css?v=1` `b642a0fb6af044d0f5919609935c3778b0a882c3915d50776e8cbdd87031a426`、`practice.js?v=1` `d0ca760508570150a73d4e1b6b0a360b1e37d7fb1ab6195f465eaf4d2b521ede`、`index.html` `322ee354929b943d31ab8a6fc4bb8c54b6121611421280001f823578691eea66`、`wf.html` `c8d95d06f43d7e78dd3ca5742ff98bba223821a78e5419549eaddc06b168bd09`、`wf.js?v=47` `e08c4318f5d3ce76cb98755252dab0fd86a64aeaabe79b6b943dccab27986118`、`site-tokens.css?v=20261217-skins1` `60875e4bb4ecb037d3b6720af2a5e0e1b4e07b5b1eb02f32e3ca997efcb2f7db`、`site-config.js?v=6` `6fd8dad551d7968759807d80e3ff519b222786007f0c359687ad8e05cb20928c`、`site-notices.js?v=entry9` `7e4ec21bb77f816ba1dfe57ba8d23028b2efac99313e0d8956fab8c5bfb29ff1`、`downloads/android-release.json` `1bbfc7a231dedb25eb482e67a7c1f46c1228d07e6bb71e0d57880f0a5b58f7ef`。
  - APK：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.30.apk` → HTTP 200，`Content-Length: 176580`（与本地一致），下载全文 SHA-256 `c793cfae3a36c0bc1607dc7ec276c3945df398ad85138ec8ce76e2dd95db26a6` 与本地完全相同；`WanderingFiction-latest.apk` HTTP 200，176580 字节。
  - 路由挂载探测（**仅证明路由已注册，不等同于登录态验收**）：`/wf/api/practice/home`、`/wf/api/ink/store`、`/wf/api/ink/ledger`、`/wf/api/practice/history` 匿名访问均返回 HTTP 401（而非 404）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- **绝不让远程 AI 失败回落 mock**：`ai-provider.js` 中 `generatePracticePrompt` / `gradePracticeSubmission` 失败必须抛 `PracticeAIUnavailableError` → 503，否则会凭空发放墨滴。仅 `providerName === 'mock'` 走本地实现。
- **墨滴只能经 `creditInk` / `debitInk` 变动**，且必须在 `db.transaction(...).immediate()` 内；余额不足时 `debitInk` 返回 `null`，由调用方决定拒绝，**不要**在事务外先扣后补。
- **60 分及格线是防灌水关键**：`computePracticeInk` 对 <60 分返回 0，修订稿只发**补差额**（`targetInk - totalInkAwarded`），切勿改成每稿全额发放。
- **每日三题按 `resolveDailyPromptPlan(dateKey)` 确定性轮换**，同一天三题必须落在三个明确题材（不使用 `any`）；不要改成随机。
- **限定皮肤解锁后必须云端同步**：网页端走 `POST /wf/api/ink/perks/equip`，Android 走 `MainActivity.switchTheme(key, true)`；未解锁 / 未登录时必须回落 `night`，禁止访客残留上一个账号的限定皮肤。
- **Android 色板一律引用 `Ui.*` 令牌，禁止硬编码颜色**，否则主题切换后该页面不会换肤。
- **Android 本机草稿 key 必须是 `{userId}:{promptId}`**（`PracticeScreen.draftStorageKey()`），每日精选三题为全站共享 `promptId`，直接用 `promptId` 会导致切换账号时草稿串号。
- **缓存号联动**：再改 `site-tokens.css` / `site-ui.css` / `site-config.js` / `site-notices.js` / `wf.css` / `wf.js` / `practice.css` / `practice.js` 时，必须同步升级**所有引用该文件的 HTML** 的 `?v=`（线上 Nginx 对 `.css/.js` 缓存 7 天）。
- **签名连续性**：后续 APK 必须继续使用 `android-app/signing/` 同一签名才能覆盖安装；签名文件永不提交。
- **遗留待办**：本轮未执行公网**真实登录态**验收（无线上测试账号凭据），按 `AGENTS.md` 不以匿名 401 或模拟会话替代；上文的匿名 401 探测只证明路由已注册，不构成登录态验收。如需验收请使用专属临时测试作品与测试评论，勿操作既有用户作品（`.agents/changes/2026-12-08-2204-*.md` 记录的 `ui-verify-214911` 账号已由用户自行处理，后续 Agent 不得对其执行任何写操作）。
