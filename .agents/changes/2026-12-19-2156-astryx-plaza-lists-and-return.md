---
timestamp: "2026-12-19 21:56:19 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "5bed852"
summary: "接力广场统一列表操作列，直达新段落，名片返回恢复原作者和滚动位置"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 接力广场统一列表操作列，直达新段落，名片返回恢复原作者和滚动位置

## 1. 变更背景与目标 (Why)

原「去接力」和追更状态共用一行，按钮右边缘随状态移动 15–16px。12 部候选作品后才到新段落，点开第十部的作者名片再返回时滚动从 1686 变为 0。参考 [Meta Astryx List](https://github.com/meta/astryx/blob/main/docs/specs/components/List/List.spec.md) 的列表对齐、分隔线与触控区域，把主操作放在右侧独立一列。

## 2. 核心改动定位 (Where & What)

- `wf.html` 的 `#communityPlazaPanel` 以 `[data-community-jump]` 在「等你接力」和「全站新鲜接力流」双向跳转，两组都有数据时显示。复用 `scrollToSection`，聚焦目标标题，尊重减少动态效果偏好。
- `wf.js` 的 `openRelayCardHtml`、`recentRelayCardHtml` 共用 `relayAuthorHtml` 和 `communityTime`，保留作者、称号、字数、末尾引子和段落 ID。`wf.css` 的 `.community-relay-list` 使用容器宽度布局，按钮固定在右侧，窄窗移到书名旁。`已追更` 随书名显示，去掉反复出现的未追更提示。
- `showCommunityCreator` 在切换内容前记录入口和位置。`closeCommunityCreatorDetail` 在当前视图仍有效时恢复，关注刷新后用 `creatorSourceKey` 区分同作者的多部作品或段落。`communityContentTop` 读取相对 `.community-body` 的布局位置，排除入场与按压动画。名片失败也提供返回，笔名与账号一致时显示一次。
- `aliyun-backend/site-knowledge.js`、`ai-provider.js` 同步网页指路。`scripts/test-collaboration-room.js` 加入重复作者、刷新返回、无最新段落及按钮对齐。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 引用 `wf.css?v=54`、`wf.js?v=62`，同步 smoke、continuation-ui、relay-plaza 缓存校验。无数据库、接口、存储、依赖或 Android 修改。
- 「去接力」只打开作品详情和定位末段。「读这一段」按已有段落 ID 定位，均不自动领笔。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`，浏览器 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 通过。
- 逐帧核验 Chrome 移动端勋章条 CSS 与布局高度始终 46px，动画中的矩形高度偶有 45.999985 或 46.000015。`test-site-ui` 明确断言布局高 46、视图误差小于 0.001px 和隐藏进度详情。更新后另跑两次均通过。
- Chrome 159、WebKit 27.2 在隔离库的 12 部作品、24 段接力流检查 320–1440px，包括横屏、触摸、夜间模式、减少动态效果。测试分组往返、关注或取消关注后刷新、重复作者、名片请求失败、跨屏旋转返回、直达末段或指定段、无领笔写入。1280×800 完整可见 2→4 条，390×844 为 2→3 条。
- **线上部署状态**  `deployed-aliyun`，网站代码 `51622420e6` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r26-51622420.YDFkPAXu`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 7 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`wf.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保持 `.community-body` 的相对定位，子面板动画期间直接读取矩形会留下 3–5px 偏差。异步返回后不要再抢走已离开标签的焦点。兼容用户侧未佩戴称号和作者已删除的作品。
- 追更列表和普通动态另有各自的渲染函数，仍需检查「继续阅读」与已保存断点的联动。线上真实账号仅可按授权验证，用独立临时数据并清理回读。
