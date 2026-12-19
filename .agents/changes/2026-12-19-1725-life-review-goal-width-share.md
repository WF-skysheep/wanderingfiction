---
timestamp: "2026-12-19 17:25:13 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "1672e84"
summary: "修复复盘长目标横溢和进度条比例失真，对齐统计卡数字并扩大筛选触控范围"
files_changed:
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/smoke-test.js"
  - "scripts/test-life-ui.js"
---

# 修复复盘长目标横溢和进度条比例失真，对齐统计卡数字并扩大筛选触控范围

## 1. 变更背景与目标 (Why)

在正式站登录后进入「复盘」，较长的目标名将分布卡片撑到屏外。390px 时页面额外宽 55px，320px 时多 125px。隔离数据还复现了进度条底槽宽度随标题长度而变、小额积分占比显示为零、筛选按钮只有 30px、统计数字随说明换行而错位。

## 2. 核心改动定位 (Where & What)

- `life.css` 为 `.review-card`、`.dist-list` 和 `.dist-row` 设置可收缩网格列。`.dist-row-top` 保留积分宽度，分布容器不足 23rem 时数字分两行。可点目标名称显示至多三行并保留全文，无法点开的行可自然换行。`.kpi-card` 上对齐，窄屏及触屏 `.seg-btn` 至少 44×44px。
- `life.js` 的 `.review-goals-card` 生成逻辑按真实占比设置填充宽度，极小正值保留 1px 可见线，数字标记为 `<1%` 或 `>99%`，长期目标图标明确可朗读。`scripts/test-life-ui.js` 用 120 字符的目标、六位数分值和 1 分任务检查五个尺寸、吸顶和完整详情。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html` 与 `scripts/smoke-test.js` 同步 `life.css?v=26`、`life.js?v=32`。未变更积分、占比的分母、接口、数据或缓存存储。功能入口及操作流程不变，无须调整 CORE_GUIDE。
- 趋势图和热力图仍可独立横向滚动，未给正文或容器做全局裁切。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及站点、续写、协作、接力参考、人生、练笔六组浏览器回归通过。
- Chrome 和 WebKit 隔离账户各检查 320 至 1280px 共 10 种尺寸，长中文、120 个连续英文字母、七位累计积分、深浅配色、减少动效均覆盖。另在 667/390/320 验证表情目标、周期、轨道、按月、刷新恢复筛选、商店键盘切换、打开详情。目标卡无横向溢出，进度条同宽。
- **线上部署状态**  `deployed-aliyun`，网站代码 `e9337fc68f` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r5-e9337fc6.aZWySkPt`。
- 静态发布后 5 个文件 SHA-256 一致，life.html 旧 ETag 200、新 ETag 304，5 个地址、20 个 CSS、JS 或图片资源 URL 回读比对和 4 项状态检查通过。Chrome 和 WebKit 从公网分别打开人生页，320/390/667 视口登录前无横向溢出、脚本异常或资源错误。
- **真实登录验收待补**。更新重启前在 Chrome 登录态确认旧版本 390px 横溢 55px、320px 横溢 125px。更新后原登录窗口的连接工具不可用。新版本的私有复盘、筛选和长目标详情仅在独立 SQLite 与隔离账号完成验证，未写入线上清单或使用模拟线上会话。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不能只测空复盘或短目标，卡片自身 scrollWidth 和全页都要验证。超过三行的可点目标可进入详情查看全文。分值筛选仍按后端数据，不要把日常加回目标占比的分母。线上复核不可改动现有清单或真实积分。
