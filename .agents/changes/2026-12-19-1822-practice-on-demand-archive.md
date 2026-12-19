---
timestamp: "2026-12-19 18:22:49 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "58b928b"
summary: "查看练笔档案和墨滴无需出题，精简空档案，旧稿独立读取正确倍率并保留弱项预选"
files_changed:
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/site-knowledge.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-writing-practice.js"
---

# 查看练笔档案和墨滴无需出题，精简空档案，旧稿独立读取正确倍率并保留弱项预选

## 1. 变更背景与目标 (Why)

首次仅查看档案、权益商城或流水时，浏览器也会请求今日题库。若全站当日还没有题目，服务器会依次生成三道。慢网打开旧稿时挑战题显示错误的入门倍率，点薄弱项训练也可能丢失预选。空档案首页几乎全是零分、空图表和无记录说明。

## 2. 核心改动定位 (Where & What)

- `practice.js` 的 `enterApp`、`activateTab`、`openPrompt` 和 `loadHome` 按分区读取。直接从档案打开原题可先不显示今日题库，点「今日练笔」可调出题库。恢复选择时先挂载骨架再对齐吸顶栏并移出旧题焦点。
- `practiceWeakness` 与 `selectWeakness` 用维度表映射训练专项。首次读取或失败重试完成后预选，主动离开或打开其他题则清除意图。`updateHomeSession` 保留加载期间的回执，`submitAttempt` 在未加载题库时也更新账号进度。
- `practice.html` 的 `#growthSection` 和 `#trendSection`、`practice.js` 的 `renderHistory`、`writeInvitation` 和 `renderLedger` 只在确实为空时提供选题。首份草稿直接列出，首份批改后再显示成绩趋势。`practice.css` 处理窄屏统计卡和触控尺寸。
- `aliyun-backend/routes/practice.js` 的 `mapPracticePrompt`、`getPracticeOverview` 和送评回执提供实际计分口径与每日进度。`scripts/test-practice-ui.js`、`scripts/test-writing-practice.js` 与 `scripts/smoke-test.js` 补充回归。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 题目新增 `inkMultiplier` 与 `maxInk`，分别读 `PRACTICE_DIFFICULTY_MULTIPLIERS` 与 `computePracticeInk(100, difficulty)`。`POST /wf/api/practice/prompts/:id/submit` 成功后新增 `practiceOverview`，与 `GET /wf/api/auth/me?overview=1` 的练笔概览同结构。计分、扣次、SQLite、浏览器存储、Cookie 和原生客户端不变。
- 网页 `practice.js?v=8`、`practice.css?v=8` 已同步。更新 `aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE`，说明选择旧稿、空态和专项预选。

## 4. 验证与发布状态 (Verification & Deploy)

- 独立 SQLite 和临时用户，Chromium 与 WebKit 验证流水、商城、档案、从档案打开和保存旧稿无需出题。首次访客流程从请求 1 次题库并生成 3 题降到 0 次 0 题，首次去选题后只请求 1 次，重复切换复用在途请求。
- 模拟题库慢响应、重试及切去商城，专项预选只在仍停留于练笔时生效。挑战题正确显示 1.5 倍和满分 90，档案内完成当日首题显示 1 / 3。两引擎从旧题切至题库顶距为 64px，等待回包时编辑区位移至多 1px。正常及减少动效、草稿核对转屏、首稿批改期间查看记录均通过。
- git diff --check、npm run check、npm test 通过。练笔 UI 加入聚焦旧题时重开题库的专项断言，补正焦点后连续通过 3 次。完整重跑通过 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui 和 practice-ui。
- **线上部署状态**  `deployed-aliyun`，网站代码 `a557fcb642` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r10-a557fcb6.S2ZEY8s2`。
- 按清单校验 7 个线上文件的 SHA256，SQLite 在线备份 quick_check 通过，Node 语法、PM2 重载、四个服务状态入口正常。网站 6 个入口、22 个资源 URL 和 Git 发布版一致，练笔 HTML 旧条件 200、新条件 304。
- 在线 Chromium 和 WebKit 复核练笔、小说、人生、首页、只读世界书，320/390 竖屏与 667 横屏无横溢和资源错误。复核登录分区返回提示和注册、找回中的垃圾箱提醒。线上没有可操作的真实登录会话，档案、商城、流水及出题路径仅在隔离测试环境完成账号验收。未发送邮件或写入生产数据。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不在 `enterApp` 抢先请求 `/practice/home`。加载期间保留后到的草稿或评改状态。不可用前端默认倍率替代后端的计分值。旧稿未打开题库时保存、提交和返回档案仍要可用。
- 账号切换和分区切换须清理待选专项，重试无需再点一次弱项建议。档案请求失败不得当成没有作品。真实账号验收边界见发布状态。
- 完整测试首次在既有人生页的积分跳转后快速切复盘、缩到 320px 时出现微小偏移，原套件单独复跑两次与全量重跑均通过，独立重复 24 次仍可复现，单独追踪。
