---
timestamp: "2026-12-18 20:18:01 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "e8ceecf"
summary: "精简首页与登录工作台首屏，统一手机端层级并补齐无障碍和缓存回归"
files_changed:
  - ".agents/changes/INDEX.md"
  - "index.html"
  - "home.css"
  - "school-of-athens-home.jpg"
  - "school-of-athens-home-mobile.jpg"
  - "life.css"
  - "life.html"
  - "practice.css"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-relay-plaza.js"
  - "wf.css"
  - "wf.html"
---

# 精简首页与登录工作台首屏，统一手机端层级并补齐无障碍和缓存回归

## 1. 变更背景与目标 (Why)

用户要求持续多轮改进网站，目标是更简洁、精致且具有成熟产品质感。基线检查发现首页重复入口、手机主视觉争夺首屏，以及登录后工作页仍保留营销式标题/身份空间。保留既有墨玉朱砂与纸色主题，只调整页面层级与密度，不改 API、数据模型和业务流程。

## 2. 核心改动定位 (Where & What)

- `index.html`：抽离首页专属样式，改为加载 `home.css?v=3`；首页只保留三条直达主入口。壁画使用有版本号的 `<picture>`、高优先级加载和可访问 alt。
- `home.css`：限定首页作用域，移动端入口在前、壁画随后；壁画渐暗伪元素显式生成，手机壁画维持 112–148px 的可辨认画幅。
- `school-of-athens-home.jpg`、`school-of-athens-home-mobile.jpg`：新增首页专用压缩图，不替换仍被其他页面引用的原图。桌面从约 400 KB 降至 184 KB，手机从约 116 KB 降至 80 KB。
- `practice.html` / `practice.css`：保留登录和按钮契约，将 `#bannerMeta` 移为横幅同级节点；使用既有 `practice-ready` 状态把登录后顶栏收为标题与墨滴余额。
- `wf.html` / `wf.css`：`wf.css?v=42`；手机登录态隐藏重复身份行、收紧标题，统计条压为单行摘要并保留写作勋章入口与 44px 触控目标。
- `life.html` / `life.css`：`life.css?v=24`；360–660px 登录态把模块标题与主线摘要并排，隐藏重复身份行，保留三类 44px 积分入口及吸顶分区导航。
- `scripts/test-site-ui.js`：扩展首页 320/390/横屏/桌面布局、图片字节与加载、alt、版本号和渐暗遮罩断言；增加小说页手机页首、摘要高度、入口触控尺寸回归。
- `scripts/test-life-ui.js`：增加手机页首高度、模块标题、主线摘要、余额触控尺寸、账户行隐藏及键盘焦点测试。
- `scripts/test-practice-ui.js`：断言登录后练笔页首高度；更新本地测试静态资源路由。
- `scripts/smoke-test.js`：断言首页壁画资产/缓存、伪元素、图片体积，以及首页、小说、人生页缓存版本与断点。
- `scripts/test-continuation-ui.js`、`scripts/test-relay-plaza.js`：同步小说页 CSS 缓存版本断言至 `wf.css?v=42`。
- `.agents/changes/INDEX.md`：登记本次交接记录。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无。没有改动身份、作品、练笔、进度或积分 API。
- **前端静态资源缓存号 (`?v=`)**：`index.html` 引 `home.css?v=3`；`wf.html` 引 `wf.css?v=42`；`life.html` 引 `life.css?v=24`；`practice.html` 引 `practice.css?v=4`。首页两张独立图片使用 `?v=1`。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及；功能与入口不变，只有文案和视觉层级调整。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`npm test`、`npm run check`、`git diff --check` 通过；`test-site-ui.js`、`test-practice-ui.js`、`test-life-ui.js`、`test-continuation-ui.js`、`test-relay-plaza.js` 通过。正式站只读核实当前真实登录态；本地样式预览测 320/390px、桌面，确认无横向溢出、主题可切换和键盘焦点轮廓可见。未写入线上作品、评论或清单。
- **Git 状态**  基准 `e8ceecf`，原始改动已随 `cb4f2c8` 推送至 `origin/main`。
- **线上部署状态**  `deployed-aliyun`，网站代码 `92be25708e` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r1-92be2570.oMI85FvG`。
- 首页最终 `home.css?v=4`，移动与桌面图、工作台样式及缓存均已回读验证。详见本次首页与目标交接。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要删除原始壁画资源：共享主题仍引用它们；首页使用单独压缩图和独立缓存号。
- 不得为缩短页首而降低可见主操作和三类积分入口的 44px 触控下限。人生进度条 `#tabBar` 吸顶行为、非编辑时的滚动位置与迟到请求不得改动。
- 已有未跟踪用户文件 `.workbuddy/` 与 `a-share-daily-review-20261208.html` 不属于本次交付，禁止纳入提交。
- 复核、发布和验收已完成，最终版本及验证范围见上文。
