---
timestamp: "2026-12-19 22:35:54 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "87177a2"
summary: "目标工作台对齐排期和积分，手机快加与清单统一，修复上下移动时被隐藏项占位和失焦"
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
  - "scripts/test-writing-guide.js"
---

# 目标工作台对齐排期和积分，手机快加与清单统一，修复上下移动时被隐藏项占位和失焦

## 1. 变更背景与目标 (Why)

桌面与手机任务行的排期按钮和状态宽度不一致，小屏快加按钮换行。实际移动时旧接口按所有同级节点排序，网页将目标、待办和完成项分别显示，因此用户点上移时可能看不到变化。参考 Meta Astryx 的 work-item-detail 和 CheckboxListItem（https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/work-item-detail/page.tsx）对齐可操作列表，保留手动勾选与规划/执行分离。

## 2. 核心改动定位 (Where & What)

- `life.css` 在 `.goal-detail` 容器内统一标题、编辑和更多操作，`.goal-task-list` 分列对齐勾选、名称与积分、排期状态和操作，窄屏积分放标题下。`.quick-add-form` 点入才展开默认选项，空白时留下阅读空间，保留非默认或未提交内容。极窄表单改网格，触控操作和子目标行至少 44px。
- `life.js` 的 `renderGoalNav`、`renderSubgoalRow`、`renderGoalDetail` 去重入口，无下级的阶段目标显示阶段分数。长期目标近 30 天无活动时只说明该时段，无关历史完成状态。`renderGoalTaskRow`、`moveControls`、`moveNode`、`scheduleNode` 保留操作位置和键盘焦点。`Esc` 收起，同一移动请求不可双击重复提交。
- `aliyun-backend/routes/life.js` 的 `loadSiblings` 与 `POST /wf/api/life/nodes/:id/move` 校验同一用户、父级、轨道及可见组。事务只交换两个相邻可见位置，跳过的项保持排序。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.css?v=32` 和 `life.js?v=36` 同步 `scripts/smoke-test.js`。`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 和 `ai-provider.js` 的网页问答更新。未修改表结构、本机保存键、积分结算或 Android。
- 在已有 `direction` 基础上可选传 `neighborId`。目标按同级目录，事情按同级同状态。相邻关系已变时返回 409 后客户端刷新树，拒绝错移。未提供新字段的客户端保持原有完整同级序列行为。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 以及 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 全通过。`test-life-progress.js` 覆盖跨隐藏项、过期和无效相邻项、旧接口。`test-life-ui.js` 覆盖等待回执连点、移动到边界、Esc、排期和焦点，`test-writing-guide.js` 检查助手。
- 本地隔离 SQLite 和临时账号在 Chrome、WebKit 下验证 21 组 320–1920px 长标题、六位积分、指定日期和布局，另测 10 组触控边缘、6 组夜间连续移动，390 与 1280 验证其他页先调序、慢响应切换到清单再输入，保持选区及草稿。
- **线上部署状态**  `deployed-aliyun`，网站代码 `d30055a1b2` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r29-d30055a1.SwowB15x`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 8 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`life.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 目标目录列出同级全部目标，具体事情按待办/完成分组。传完整兄弟列表会让调整失效。新增分组时移动边界要同时对齐客户端和服务端。保持日期序号、切日草稿、快速添加重试、wallet 更新、触屏伪元素热区与原有权限保护。
