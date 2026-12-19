---
timestamp: "2026-12-19 20:04:21 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "f4457fe"
summary: "统一三页手机标题、进度与正文位置，窄横屏导航一行，练笔显示剩余批改并修正跨页题卡状态"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.css"
  - "life.html"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "site-writing.css"
  - "wf.css"
  - "wf.html"
  - "worldbook.html"
---

# 统一三页手机标题、进度与正文位置，窄横屏导航一行，练笔显示剩余批改并修正跨页题卡状态

## 1. 变更背景与目标 (Why)

三模块的导航有相同样式，手机切换时常用入口却仍上下移动。练笔的完成数和批改余量在手机被隐藏，横屏仅能看到半个题卡标题。另一页批改后原页重开题目还会出现报告已有分数、题卡仍显示待练的矛盾。

## 2. 核心改动定位 (Where & What)

- `site-writing.css` 的 `.home-header` 横屏容器查询按实际可用宽度布局，窄横屏保留品牌文字和 44px 工具。`wf.css` 的 `#writingAwardStrip`、`life.css` 的 `.life-ready .brand` 与 `practice.css` 的 `.practice-banner` 对齐手机标题行、进度栏和首屏内容。
- `practice.html` 的 `#bannerMeta`、`#dailyProgress`、`#gradeQuota` 与 `#inkPill` 在手机保留当日信息。`practice.js` 的 `updateWhoami` 从今日题库或现有概览读取已练数量，`renderQuota` 只在拿到用量时显示剩余次数。`openPrompt`、`updateHomeSession`、`receiveDraftConflict` 在读到不同版本时同步报告、题卡、进度和档案状态。迟到的题面回包不能覆盖此间收到的批改余量。
- `aliyun-backend/site-knowledge.js#CORE_GUIDE`、`ai-provider.js#pickMockSiteAssistant` 说明精选计数、复评和余额入口。`scripts/test-site-ui.js` 的临时服务增加练笔页面与资源，跨页比较导航布局位置。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 五页 `site-writing.css?v=20261219-sections2`，`practice.css?v=10`、`practice.js?v=9`、`wf.css?v=48`、`life.css?v=29`。无新增接口、数据库、存储或 Android 改动。
- 只看档案、商城、流水继续不触发 `/practice/home`。精选已练只计算今天已批改的不同每日题，修订照常计入批改次数。墨滴余额入口依旧定位商城，显示实际余额。
- 默认手机标题 44px，统计 46px，普通账号三页主操作栏与正文起点相同。勋章、长数字可增加所需高度，不截断内容。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 通过。`site-ui`、`continuation-ui`、`collaboration-room`、`relay-reference`、`life-ui` 和 `practice-ui` 全部通过。临时测试服务原先不提供练笔资源，已补全并重新验证。
- Chrome 和 WebKit 各验证 13 个 320 至 720px 的竖屏宽度。默认分区栏与首张正文卡起点分别为 212 与 270px，三页位置一致。480×320 首题露出由 19px 增至 98px，390px 竖屏仍显示三题。26 组宽高访客与本地账号的导航无重叠，实际触控尺寸至少 44px。18 组宽高检查长用户名、佩戴勋章、超长余额和次数用尽，连续横竖屏切换与阅读中旋转未见吸顶漂移。
- 临时数据库复现另一页批改后打开同一题进度 0/3 且仍待练，修后 1/3 已评。复评后保持 1/3，余量从 29 次变为 28 次。延后返回不同题的旧请求，不覆盖新余额和批改余量，输入焦点与题库占位稳定。
- **线上部署状态**  `deployed-aliyun`，网站代码 `f04352b647` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r20-f04352b6.kPx1xkKp`。
- 线上 14 个文件摘要一致，SQLite 备份检查、服务重载和四个健康及配置入口正常。5 份 HTML 旧 ETag 均 200，新 ETag 均 304，含首页根路径共 6 页、22 个资源地址已比对。
- 公网 Chrome 与 WebKit 访客验收五页在 320、390、480×320 和 667×375 下无横向溢出。两组横屏实测公共栏高 54px。四个人生链接的跳转与登录去向、练笔档案登录、注册和找回的垃圾箱提醒正常。Chrome 有一次启动阶段未加载到本机框架，单独重跑通过。
- 无线上写入或发信。原登录浏览器连接当前不可用，线上真实账号的练笔、勋章与积分操作待验收。登录后布局、出题、批改和跨页冲突只在本地隔离测试。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不通过额外的出题请求填满进度栏。未收到用量时不猜测剩余次数，换账号清掉旧数据。继续保留草稿冲突核对，勿用题卡状态替换编辑器正文。
- 遵循现有屏宽断点和容器宽度约束。验收覆盖 660/661/720px、仅切换高度、长勋章与横屏。真实登录流程只能使用已有真实登录环境复验。
