---
timestamp: "2026-12-16 12:34:17 +08:00"
scope: "android"
deploy_status: "deployed-aliyun"
base_commit: "38bae7c"
summary: "同步全员强制绑定邮箱门禁与接力广场重构至 Android v1.1.28（versionCode 30），修复 smoke-test 同秒排序偶发波动并构建发布正式签名 APK"
files_changed:
  - "README.md"
  - "aliyun-backend/site-knowledge.js"
  - "android-app/README.md"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ApiClient.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/CreatorCommunityScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/EmailAuthDialogs.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/HomeScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/MainActivity.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/NovelScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/ProfileScreen.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WritingAwards.java"
  - "android-app/app/src/main/java/xyz/wanderingfiction/app/WritingAwardsScreen.java"
  - "android-app/release-notes.json"
  - "android-app/version.properties"
  - "scripts/smoke-test.js"
---

# 同步全员强制绑定邮箱门禁与接力广场重构至 Android v1.1.28（versionCode 30），修复 smoke-test 同秒排序偶发波动并构建发布正式签名 APK

## 1. 变更背景与目标 (Why)

- 网站端已上线两项能力但安卓仍停在 v1.1.27：
  - commit `ed40933` **全员强制绑定邮箱门禁**：`GET /wf/api/auth/me` 与 `POST /wf/api/auth/login` 返回 `emailBindRequired`，未绑定邮箱的存量账号（含管理员）访问任何业务接口一律 `403` + `{ error, code: "EMAIL_BIND_REQUIRED" }`，仅放行 `/auth/me`、`/auth/config`、`/auth/captcha`、`/auth/email/send-code(bind_email)`、`/auth/email/bind`、`/auth/logout` 与 `/assistant/*`。
  - commit `38bae7c` **接力广场重构**：新增 `GET /wf/api/community/plaza`（`openRelayProjects` + `recentRelays`）、`GET /wf/api/community/creators/:id` 增补 `coWrittenProjects`、`GET/POST /wf/api/community/profile` 附带 `projects` 且支持仅提交 `{ displayName, bio }`。
- 方案选择：门禁用**内嵌主内容区的全屏卡片**而不是弹窗，从源头保证不可绕过（弹窗可被返回键 / 点外部取消）；业务请求拦截统一放在 `MainActivity.display()`（命中门禁时不调用 `screen.createView()`），避免逐个页面改造，也避免改动 `LifeProgressScreen.java`（198KB）与 `WorldbookScreen.java`。
- 顺带修复 `scripts/smoke-test.js` 的一处既有偶发失败（上一轮 `getCreatorProjects` 扩展为「我发起或参与续写」后，`projects[0]` 次序在秒级 `updated_at` 并列时由 `p.id DESC` 随机兜底，约 50% 复现），**只改测试断言，不动后端生产逻辑**。

## 2. 核心改动定位 (Where & What)

- `android-app/app/src/main/java/xyz/wanderingfiction/app/ApiClient.java`：新增 `OnEmailBindRequiredListener` 接口、`static setEmailBindRequiredListener(...)` 与私有 `notifyEmailBindRequired()`；`request(...)` 的非 2xx 分支解析 `data.optString("code")`，`status == 403 && "EMAIL_BIND_REQUIRED".equals(code)` 时先 `deliver(ApiClient::notifyEmailBindRequired)` 再照常 `callback.onError(message, status)`（调用方不会卡 loading）。
- `.../MainActivity.java`：新增字段 `emailBindRequired` / `bindGateShown`，公开 `isEmailBindRequired()` 与 `navigateBack()`；`onCreate` 注册 `api.setEmailBindRequiredListener(this::onEmailBindRequired)`，`onDestroy` 注销；`applyLoginSession(JSONObject, boolean bindRequired)`（保留单参重载）；`refreshSession` 解析 `emailBindRequired`（缺字段按 false，401 归零）；`display(AppScreen)` 命中门禁时走 `showMandatoryBindGate()`（标题「绑定邮箱」、隐藏返回键与底部导航、不创建业务视图）；`handleBackNavigation()` 在门禁期间直接 return；`openNotification` 的 `"awards"` 动作改为 `new CreatorCommunityScreen(this, TAB_PROFILE, true)`。
- `.../EmailAuthDialogs.java`：新增 `public static View buildMandatoryBindView(MainActivity)`（标题「绑定主流邮箱以继续使用」、复用私有 `CaptchaBox` 与 `sendCodeButton(..., "bind_email", ...)`、提交 `POST /auth/email/bind`、成功后 `Ui.toast("邮箱绑定成功")` + `activity.refreshSession(null)`、无「暂不 / 稍后 / 关闭」、仅底部「退出登录 / 切换账号」调 `activity.logout()`）；`showLogin` 的 `onSuccess` 读取 `emailBindRequired` 传给 `applyLoginSession`，且 `if (!bindRequired && afterLogin != null) afterLogin.run();`（避免把业务回调叠到门禁界面上）；删除原可取消弹窗 `showBindEmail`（已无调用方）。
- `.../CreatorCommunityScreen.java`（整文件重写）：三标签 `TAB_PLAZA / TAB_ACTIVITY / TAB_PROFILE`（保留 `TAB_DISCOVER / TAB_FEED / TAB_SUBSCRIPTIONS / TAB_RECRUITMENTS / TAB_COLLABORATION` 兼容别名）；标签 1 拉 `/community/plaza`（「等你接力（空笔待续）」卡片 + 空态「暂时没有空笔待续的作品，去写个新开篇吧」+ 写新开篇按钮；「全站新鲜接力流」卡片）；「去接力」→ `NovelScreen.NovelDetailScreen.focusLast(...)`、「读这一段」→ `focusContinuation(...)`，**都不调用 `/claim`**；标签 2 保留精简追更（取消追更后清空广场数组并重拉）与关注动态；标签 3 只提交 `{ displayName, bio }`（签名不做 `LengthFilter` 截断，历史超长原样回显并提示）、合并完整勋章墙（`/writing-awards/me` + `POST /writing-awards/equip` 后重渲染）、我的作品（`isCreator` → 「我发起」否则「我写 N 段」）、`archivedWorldbookCount > 0` 才显示历史世界书归档入口；嵌套 `CreatorDetailScreen` 改为极简作者卡（笔名 / 佩戴称号 / 签名 / 四项统计 / 关注按钮 / 同舟笔友 / TA 参与的作品 / 近期创作动态），移除擅长方向、合作状态与邀请入队弹窗；`focusAwards=true` 时渲染后 `scroll.post` 滚动到勋章墙锚点。
- `.../NovelScreen.java`：删除顶部独立「写作勋章」按钮、「创作者社区」按钮改名「接力广场」；`NovelDetailScreen` 新增 `focusContinuationId` / `focusLastContinuation` 字段与静态工厂 `focusLast(activity, projectId)`、`focusContinuation(activity, projectId, continuationId)`；`render()` 记录 `focusTarget` / `lastParagraph`，`scroll.post` 平滑滚动并短暂高亮（2.6 秒后还原背景），**消费后立即把 `focusContinuationId` 与 `focusLastContinuation` 复位**，避免评论 / 续写刷新详情时重复跳回。
- `.../WritingAwards.java`（新增）：承接原 `WritingAwardsScreen` 的静态展示件 `awardBadge` / `buildStrip`（整条可点 → 接力广场「我的」+ 勋章墙）/ `announceUnlocked` / `statTile`。
- `.../WritingAwardsScreen.java`：已删除（入口全部收敛到接力广场，无残留引用）。
- `.../HomeScreen.java`：删除 `buildBindEmailNotice()` 与调用；工作台「勋章」行改为打开接力广场「我的」并定位勋章墙；原「追更与动态 / 社区」行改为「接力广场」。
- `.../ProfileScreen.java`：删除未绑定邮箱提示与「绑定邮箱」按钮（门禁已拦截），仅在 `emailBound` 时展示 `emailMasked`；快捷入口「写作勋章与称号」改为「接力广场」。
- `android-app/version.properties`：`VERSION_CODE=30`、`VERSION_NAME=1.1.28`。
- `android-app/release-notes.json`：`releasedAt: 2026-12-16`，标题与 11 条说明覆盖强制绑定门禁与接力广场重构。
- `android-app/README.md` / `README.md`：版本名、构建产物名、下载链接（`WanderingFiction-v1.1.28.apk` 与 `WanderingFiction-latest.apk`）与能力描述同步。
- `aliyun-backend/site-knowledge.js`：仅改 `ANDROID_GUIDE`（标注 v1.1.28、强制绑定门禁、接力广场三标签、双入口）；`CORE_GUIDE` 未改。
- `scripts/smoke-test.js`：`GET /wf/api/community/creators/:id` 断言由 `projects[0].id === readerProjectId` 改为顺序无关的 `find(...)` + `isCreator === true`（只改测试断言）。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：后端零改动、无迁移；安卓只消费既有契约 —— `GET /wf/api/community/plaza`（`openRelayProjects[].{id,name,continuationCount,totalWords,lastContinuationId,lastAuthorId,lastAuthorName,lastAuthorAward,lastUpdatedAt,endingSnippet,isSubscribed}`、`recentRelays[].{id,projectId,projectName,seq,authorId,authorName,authorAward,wordCount,excerpt,createdAt,isOpenForRelay}`）、`GET /wf/api/community/creators/:id`（新增 `coWrittenProjects[].{id,name,status,myCount,theirCount}`）、`GET/POST /wf/api/community/profile`（`profile` + `projects[].{id,name,status,continuationCount,authorCount,isCreator,myCount}`；POST 仅提交 `{ displayName, bio }`，未传字段后端保留既有值）、`GET /wf/api/writing-awards/me` 与 `POST /wf/api/writing-awards/equip`（响应含 `summary` + `awards`，可直接回填勋章墙）。安卓新增本地契约：`ApiClient.setEmailBindRequiredListener` 静态钩子、`MainActivity.isEmailBindRequired()` / `navigateBack()`、`CreatorCommunityScreen(activity, tab, focusAwards)` 三参构造、`NovelScreen.NovelDetailScreen.focusLast / focusContinuation`。
- **前端静态资源缓存号 (`?v=`)**：不涉及（未改动任何 `.css` / `.js` 静态资源）。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：`ANDROID_GUIDE` 已同步 v1.1.28 口径；`CORE_GUIDE` 无需改动（网页端口径上一轮已同步）。`scripts/test-writing-guide.js` 只断言 `CORE_GUIDE`，保持全绿；`getSiteKnowledge()` 仅在 `android: true` 时拼入 `ANDROID_GUIDE`，不影响网页端知识版本。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：
  - `npm run apk:build`（`clean assembleRelease lintRelease`）：BUILD SUCCESSFUL，Lint **0 errors, 17 warnings**（均为历史遗留告警）。
  - 产物：`android-app/release/WanderingFiction-v1.1.28.apk` **139,548 字节**，SHA-256 `1e5f8d4dd5369deb0124174c5235a7e46bf5b10fae4bbabdcfff9ecaf819af7d`（与 `.apk.sha256` 一致）；`android-release.json` 为 `versionCode 30` / `versionName 1.1.28` / `releasedAt 2026-12-16`。
  - 签名：`apksigner verify --print-certs` 通过，证书 SHA-256 `b822135378f37eeacb58d5208ca975765a659568eefe8eaa81c833af2071513d`，与 v1.1.27 一致 → 可覆盖安装。
  - `npm run check`：通过（57 JS + 2 内联脚本）。
  - `npm test`：13 项全绿（exit 0）；修正 `smoke-test.js` 后单跑 6/6 通过。
  - **未执行**：本机无真机 / 无线上登录凭据，未做真机登录态交互验收（强制绑定门禁、接力广场三标签、段落定位高亮均只完成编译与接口契约层校验）。
- **Git 状态**：基准提交 `38bae7c`；本次改动已 `git commit` 并 `git push origin main`（提交哈希见本文件末尾「发布记录」）。
- **线上部署状态**：`deployed-aliyun` —— `npm run apk:deploy` 发布 APK / `.sha256` / `android-release.json` 到 `/var/www/wanderingfiction/downloads/` 并更新 `WanderingFiction-latest.apk`；`rsync -avzR` 同步 `aliyun-backend/site-knowledge.js`、`README.md` 与本变更文档；远程 `.agents/changes/INDEX.md` 由 `git show HEAD:.agents/changes/INDEX.md` 覆盖；`pm2 reload wanderingfiction-api`。公网核验结果见文末「发布记录」。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 门禁不变量：`MainActivity.display()` 命中 `isEmailBindRequired()` 时**绝不能调用 `screen.createView()`**（否则会发出业务请求并触发 403 循环）；门禁期间 `handleBackNavigation()` 必须直接 return；`bindGateShown` 用于防止 403 钩子重复重建绑定视图（会清掉用户已填内容）。
- `EmailAuthDialogs.showLogin` 的 `afterLogin` 只在 `!bindRequired` 时执行；绑定成功后由 `refreshSession` → `refreshCurrent()` 恢复原目标页面，不要再手动 `navigate`。
- `NovelDetailScreen` 的 `focusContinuationId` / `focusLastContinuation` 必须在消费后立即复位，否则评论 / 续写后的 `load()` 重渲染会反复跳回旧段落。
- 「去接力」「读这一段」只做定位与高亮，**绝不允许自动调用 `POST /projects/:id/claim`**。
- `WritingAwardsScreen` 已删除，静态展示件改由 `WritingAwards` 承载；`NovelScreen` / `CreatorCommunityScreen` 仍依赖 `WritingAwards.awardBadge / buildStrip / announceUnlocked / statTile`，请勿删除。
- `WorldbookScreen` 的静态工具 `addInput` / `spinner` / `join` 仍被 `NovelScreen` 多处复用，`LifeProgressScreen` 与作品内协作室本轮未改动。
- `scripts/smoke-test.js` 的创作者主页作品断言已改为顺序无关，**不要改回 `projects[0]`**（`getCreatorProjects` 按秒级 `updated_at` 倒序、`p.id` 兜底，同秒并列时次序不确定）。
- `android-app/release/*.apk` 遵循仓库既有跟踪习惯（不强制 `git add -f`）；签名文件仅存本机 `android-app/signing/`，不得提交或打印 `keystore.properties`。

## 发布记录（部署完成后回填）

- **Git**：`5b15502`（`feat(android): sync mandatory email binding gate and Relay Plaza to v1.1.28`，17 files changed, 1296 insertions(+), 1363 deletions(-)，已推送 `origin/main`）；本节为部署完成后回填，随文档更新提交再次推送并同步到服务器。
- **APK 发布**：`npm run apk:deploy` → 远端 `sha256sum -c` 对 `WanderingFiction-v1.1.28.apk` 与 `WanderingFiction-latest.apk` 均输出 `OK`。
- **后端与文档同步**：`rsync -avzR` 同步 `aliyun-backend/site-knowledge.js`、`README.md` 与本变更文档；远程 `.agents/changes/INDEX.md` 由 `git show HEAD:.agents/changes/INDEX.md` 覆盖；上述四个文件远端 SHA-256 与本地全部 MATCH；`pm2 reload wanderingfiction-api` → `online`（pid 1076127），未改动也未打印远程 `.env`。
- **公网核验**：
  - `https://wanderingfiction.xyz/downloads/android-release.json`：HTTP 200，`versionCode 30`、`versionName 1.1.28`、`releasedAt 2026-12-16`、`sha256 1e5f8d4dd5369deb0124174c5235a7e46bf5b10fae4bbabdcfff9ecaf819af7d`（与本地构建一致）。
  - `https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.28.apk` 与 `WanderingFiction-latest.apk`：均 HTTP 200，实测下载 139,548 字节，SHA-256 均为 `1e5f8d4dd5369deb0124174c5235a7e46bf5b10fae4bbabdcfff9ecaf819af7d`，与本地 APK 逐字节一致。
  - `https://api.wanderingfiction.xyz/wf/api/assistant/status`：HTTP 200，`ok: true`，`pageCount 3`（index / life / wf），`knowledgeVersion bd73449c5c1c5027`。该版本号与上一轮一致属预期：status 只统计 `CORE_GUIDE` 与站点页面签名，本轮仅改 `ANDROID_GUIDE` 且未改任何站点 HTML；安卓端知识由 `POST /wf/api/assistant/chat` 按 `WanderingFictionAndroid` User-Agent 拼入 `ANDROID_GUIDE`。
- **未执行**：真机 / 线上登录态交互验收（本机无真机与线上账号凭据），强制绑定门禁与接力广场仅完成编译、接口契约与公网产物层校验。
