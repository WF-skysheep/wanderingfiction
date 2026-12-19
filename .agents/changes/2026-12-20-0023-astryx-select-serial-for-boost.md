---
timestamp: "2026-12-20 00:23:15 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "b62cc0a"
summary: "置顶支持搜索全部连载和我的作品，区分同名作品，确认前不扣墨滴"
files_changed:
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/site-knowledge.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-practice.js"
---

# 置顶支持搜索全部连载和我的作品，区分同名作品，确认前不扣墨滴

## 1. 变更背景与目标 (Why)

原生菜单只列最近更新的 20 部连载。隔离账号创建 27 部作品后，较早的一部能置顶但无从选择，且同名作品无法区分。参考 [Meta Astryx Selector](https://github.com/meta/astryx/blob/main/docs/specs/components/Selector/Selector.spec.md) 的单选、检索、加载状态与键盘行为，用原生 dialog 和列表按钮实现筛选，未复制组件或增加前端依赖。

## 2. 核心改动定位 (Where & What)

- `practice.html`、`practice.css` 的 `#boostPicker` 内含 `#boostQuery`、`#boostScope`、`#boostResults`，短窗口收紧间距，开合和键盘变化按 `visualViewport` 调整。`#boostProject` 改为打开选择器的按钮，`#boostSelected` 展示书名与发起人。
- `practice.js` 的 `bindBoostPicker/searchBoostProjects/loadBoostPage` 处理中文组词、220ms 合并请求、方向键、Escape、加载更多、重复项及失败重试。`boostChoice/renderBoostStore/confirmBoost` 分离选书与确认扣款，凭选中 id 刷新目标。`clearBoostPicker/resetWorkspace` 关闭或切换账号时清理。冲突、目标完结或消失时重查。
- `aliyun-backend/routes/projects-collaboration.js` 在作品摘要筛选后、分页前可按连载状态筛选，沿用书名或发起人、本人参与规则。`aliyun-backend/site-knowledge.js` 同步网页指引。`scripts/test-writing-practice.js`、`scripts/test-practice-ui.js`、`scripts/smoke-test.js` 补充筛选、选择、确认、取消、缓存回归。
- `scripts/test-site-ui.js` 的 `checkDesktopActions` 遇到入场阶段 46px 被 DOMRect 报为 45.99998474121094px，改为 offsetHeight 严格相等并校验实测高度误差小于 0.001px。点击命中、遮挡、单行与横溢检查保留。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `practice.html` 引用 `practice.css?v=16`、`practice.js?v=13`。`GET /wf/api/projects?summary=1&serial=1&scope=mine&q=…&limit=20&page=…` 新增可选 `serial=1`，限定连载中，允许已有领笔人，缺省行为和响应结构不变。选中后复用 `GET /wf/api/ink/store?projectId=…` 回读与 `POST /wf/api/projects/:id/boost` 扣款。无库表、Cookie、存储、环境或 Android 变更。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、`node scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui,practice-ui}.js` 各脚本通过。修正上述测量误差后另跑 site-ui 两次均通过。
- 隔离 SQLite 的 Chrome、WebKit 各跑 14 组常规、14 组紧凑视口，覆盖 320px、桌面、横屏、暗色、长书名、减弱动效和 44px 操作。另模拟 215–374px 可见高度与不同顶部偏移，重新定位后首行可点，中文组词仅提交最终内容一次。
- 55 部中 5 部完结，20→40→50 无漏重。测试第 2 页失败保留首屏后重试、发起人和我的作品、无结果、慢请求后切范围或关闭重开、同名作品、确认取消与迟到响应。较早的一部连续操作只扣 80，600 变 520，另一同名作品未获置顶。确认前临时完结时原作品仍显示，余额不变。
- **线上部署状态**  `deployed-aliyun`，网站代码 `2767025502` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r36-27670255.hSZam2cC`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 7 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`practice.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- `serial=1` 与 `scope=open` 语义不同，领笔中的作品允许置顶。禁止首次进店或刷新后悄悄改选第一本，选择作品不发 POST，服务端须继续核对档位、余额、作品状态和冷却。
- 设备软键盘通过 visualViewport 模拟。真实浏览器的登录验收与线上数据回读必须另记。
