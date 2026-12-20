---
timestamp: "2026-12-20 02:11:58 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "efc2e7e"
summary: "通知定位原段落，补齐动态分页和空档案，修复完成事项编辑并支持保留历史停止重复"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "index.html"
  - "life.html"
  - "life.js"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-practice.js"
  - "site-notices.js"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 通知定位原段落，补齐动态分页和空档案，修复完成事项编辑并支持保留历史停止重复

## 1. 变更背景与目标 (Why)

第二阶段处理通知只到作品首页、我的作品和流水在并发更新时翻页漏项或重复、自选题未显示、改已完成事项误切类型以及日常重复只能整项删除的问题。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-app.js` 的 `continueProjectTxInner` 把实际段落编号交给 `routes/writing-admin.js` 的续写通知。`site-notices.js` 生成段落链接，`wf.js` 的 `focusNoticeLine` 和 `focusRelayTarget` 处理首页和消息中心两条路径。
- `aliyun-backend/routes/projects-collaboration.js` 的 `GET /wf/api/projects` 对我的作品传回前缀顺序标记。`wf.js` 的 `readMyWorks` 在顺序变化时完整重读已展开范围后再替换，不提前清空列表。
- `aliyun-backend/routes/practice.js` 的 `GET /wf/api/ink/ledger` 核对账号、排序边界、余额和最新记录。`practice.js` 的 `loadLedger` 和 `#ledgerLatestBtn` 支持按需回到顶部，生成专属题后 `invalidateHistory`。
- `aliyun-backend/db.js` 的 `ensureLifeTables` 和 `routes/life.js` 的 `ROUTINE_WHERE` 为首页统计和清单统一截止日。`life.js` 的 `syncNodeForm` 固定完成项的原类型，更多菜单 `[data-action=stop-routine]` 提示实际停止日期。已同步 `site-knowledge.js`、`ai-provider.js`。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `site-notices.js?v=entry12` 同步 5 页。`wf.js?v=71`、`life.js?v=40`、`practice.js?v=16`。通知沿用 `action=project`，新增 `targetId`，链接 `line` 可取段落 ID 或 `latest`。旧通知无 ID 时落到末段，已删除目标提示用户。
- `scope=mine&summary=1&trackOrder=1` 返回 `order.previous/current`，每次展示 24 部，重读最多每批 200 部。墨滴流水兼容 `offset`，网页续读 `before` 指定上一笔 ID，按 `created_at,rowid` 倒序，返回 `nextBefore/latestId/inkBalance`，`direction` 可为 all、income、expense，先筛选再分页。
- 新增 `life_nodes.routine_until TEXT`，空值沿用旧规则。`POST /wf/api/life/nodes/:id/stop-routine` 传 `ifVersion` 和北京时间 `today`，截止日包含今天，只清除该用户该日常未来未完成的排期。保留已打卡、积分、既往清单和重复类型。无 Cookie、环境变量、存储键或安卓变更。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test` 和 6 组浏览器回归通过。覆盖生成专属题前已看过空档案、全部与未提交筛选、未读与消息中心分段定位、重试翻页、已完成支线从两处编辑、零分日常和跨日确认。
- Chrome 和 WebKit 隔离测试第 10、11、21 段及旧通知、删除目标，25 和 219 部动态排序，同秒写入中途新增收入、加载失败重试、迟到回执。两页 40 笔唯一，样本余额由 158 同步到 183。另测停止后次日只读总数、完成时间与积分，320×568 到 1366×768，含横屏。
- **线上部署状态**  `deployed-aliyun`，网站代码 `7499d3f78a` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r42-7499d3f7.K0sjD5tF`。
- SQLite 在线备份已完成并通过 quick_check，PM2 重载后确认 `life_nodes.routine_until` 类型为 TEXT。19 个文件哈希一致，公网 6 个页面地址和 22 个资源地址与提交一致。5 个 HTML 的旧 ETag 正确返回 200，新 ETag 返回 304，4 项服务检查正常。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。未出现脚本和静态资源错误。此次无可用线上真实登录，登录后的写入、实际发信均未作线上验收，未动线上作品、评论或账号。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 旧版安卓仍可使用原分页协议。结束重复不应转换为一次性或清除旧记录。旧服务未识别截止日期，如需回退，保留读端 `ROUTINE_WHERE` 的日期条件，不要删除新列或覆盖业务数据。
- 通知定位不自动领取执笔权。下一阶段调整主导航时保留 `from=notice` 的未读语义及 `line` 链接。后续墨滴筛选要在数据库分页前进行，保持余额取全账户。
