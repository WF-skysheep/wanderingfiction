---
timestamp: "2026-12-21 12:39:31 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "b213128"
summary: "锁定手机续写背景，正文跟随键盘可见区并保留光标和阅读位置"
files_changed:
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 锁定手机续写背景，正文跟随键盘可见区并保留光标和阅读位置

## 1. 变更背景与目标 (Why)

用户在手机浏览器点进续写后能滑到编辑框下方。原弹窗和正文可分别滚动，键盘也可能只压缩可视区。旧版在 360×400 下外层溢出 85 px，812×375 下溢出 130 px。长稿中间落笔时，当前行也可能被键盘挡住。目标是写作期间只滚动正文或已展开的上文，离开后仍在原作品位置。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `openRelayDialog` 用原生模态框保留全屏背景，在手机和触控设备上冻结原作品页，按 `visualViewport` 的高度和顶部偏移调整内部写作区。监听窗口大小变化，在弹窗关闭或卡片被替换时恢复滚动并清掉监听。
- `keepRelayLineVisible` 在可见高度缩小、正文聚焦且没有选区时，按同宽临时文本框计算光标所在的换行位置。仅当原本可见的行被挤出时向下滚动。`setRelayReference` 负责上文按钮，`updateWorkspacePreview` 复用 `keepStoryDuringLobbyUpdate` 抵消首次增加草稿预览的位置变化。
- `wf.css` 的 `body.relay-writing`、`.continuation-dialog .focus-editor`、`.relay-layout`、`.js-content` 和 `.relay-conflict` 分开控制背景、编辑区和冲突选择。手机把查看上文移到顶部，短屏下在正文和上文之间切换，重新输入时优先显示原文本框。保留电脑双栏。
- 首次发布后在极短横屏下继续复测。`@container relay` 在可用高度不足、宽度足够时让操作共用顶部一行。`.js-writing-toast` 只过渡不透明度和位移，键盘移动时立即对齐，避免跨帧溢出。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 将 `wf.css?v=62` 先后升为 `wf.css?v=63` 和 `wf.css?v=64`，`wf.js?v=73` 升为 `wf.js?v=74`。同步 `scripts/smoke-test.js`、`scripts/test-continuation-ui.js`、`scripts/test-relay-plaza.js` 的缓存断言。
- 沿用领取、草稿、续写、移交及查看上文的原入口和接口，`CORE_GUIDE` 的相关说明仍然适用。未更改数据库、本机草稿键、账号同步、服务端或 Android 安装包。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check` 与 `npm run test:all` 通过，含语法、后端和六组 UI 测试。`scripts/test-relay-reference.js` 在旧代码上复现提交按钮被挡，在修复后验证可视区缩放与平移、末行和中段定位、选区、上文、提交返回和作品重绘解锁。
- 本地隔离 SQLite 与站内真实路由，Chrome 159 和 WebKit 27.2 分别检查 16 组触控尺寸和键盘高度及连续 10 次窗口变化，测试最窄 320 px、最短可视区 124 px。验证接笔、保存、退出重开、提交回读、账号稿冲突、字数上限及空稿移交。Chrome 触摸滑动和 WebKit 窄窗滚轮各 10 次，外层与背景保持不动。
- 键盘弹出和上移由浏览器可视区变化模拟，未连接实体手机。补测 568×131 模拟键盘可见区以及 844→377 高度变化，按帧检查显示中的提示框。修复前最大溢出 403 px，修复后两个引擎各 22 帧均未溢出。
- 首次发布 `bc635b577c` 已推送、备份并部署到阿里云。备份 `/home/tianyang/backups/wf-ux19-r46-bc635b57.fiWPMxog`。6 个页面入口、29 个本地资源地址、4 个接口及缓存复核通过。已登录 Chrome 在 390×385 下接笔本次新建的临时作品，16 行正文内滚动 213 px，背景和外层滚动值为零。回到作品后刷新重开，恢复的正文逐字匹配。提交短句并回读第二段及专属评论，已清除本次作品和关联评论。站内重新搜索无结果，服务器按临时记录只读核查作品、正文、评论、账号草稿均为 0。
- **线上部署状态**  `deployed-aliyun`，网站代码 `f9150ea89f` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r46fix-f9150ea8.ajesViox`。
- 最终补丁再跑 `npm run test:all` 通过。旧 ETag 取回 200、新 ETag 返回 304，6 个页面入口与 28 个资源地址内容一致，4 个状态接口正常。线上小说页在 Chrome、WebKit 分别复核 4 组手机和 5 组桌面尺寸，没有脚本或静态资源错误。
- 最终版在真实登录 Chrome 下为本轮单独创建第二个临时作品，568×131 可见区测得正文内部高 51 px、正文可滚动 101 px、所有按钮均可见且与正文分开，外层与背景滚动均为 0。展开上文再收起，切至 390×408，内容一致。退出重开后清空本次临时稿，验证空稿移交成功。删除并重新搜索，按两次临时记录只读核对作品、段落、评论、账号稿均无残留。未操作既有作品，未复制凭据。一个旧的 Chrome 测试标签未响应关闭命令，页面已从站内清理，临时视口设置已重置。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 请保持全屏遮挡。只让写作区适配可见高度，不要恢复手机正文 `100dvh` 最小高度、弹窗外层滚动或给可编辑的正文添加渐隐遮罩。
- 不改写正文来测量换行，不重建输入节点，不对全局触摸事件强制取消默认行为。修改布局后同时复测上文切回输入、手动滚离光标、稿件冲突和原生关闭。
- 发布后只在此次独立创建的测试作品内操作并清理回查，不触碰既有作品和草稿。
