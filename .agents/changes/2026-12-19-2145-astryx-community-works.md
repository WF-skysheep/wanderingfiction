---
timestamp: "2026-12-19 21:45:10 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "72a44d8"
summary: "接力广场改用桌面侧栏和手机四项导航，独立我的作品，补齐 24 部以后的分页和本人段落数"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/projects-collaboration.js"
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

# 接力广场改用桌面侧栏和手机四项导航，独立我的作品，补齐 24 部以后的分页和本人段落数

## 1. 变更背景与目标 (Why)

从顶部点「我的作品」原先会打开「我的」，先渲染笔名和整面勋章，再滚到下方的作品。个人资料接口只附带 24 部作品。参考 Meta [Astryx Settings Dialog](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/settings-dialog/page.tsx) 的固定导航和独立滚动正文，以及 [ListItem](https://github.com/meta/astryx/blob/main/docs/specs/components/List/ListItem.spec.md) 的首尾信息层次，在 WF 保留纸色、夜色和原生 dialog。

## 2. 核心改动定位 (Where & What)

- `wf.html` 与 `wf.css` 的 `#communityModal`、`.community-modal` 和 `.community-body`，宽于 720px 用左栏，其余宽度四等分横排。正文单独滚动，关闭和切换保持可达，窄屏状态与书名同排。
- `wf.js` 的 `setCommunityTab` 在打开前设置标题和选择态，跟随媒体查询更新方向键及 `aria-orientation`。`openProfileSection` 保留未提交签名。`loadMyWorks` 按视图和请求序号防止晚到响应覆盖，分页遇错保留列表和下一页号。`myWorkRow` 用整行原生按钮和大厅共用的 `bookSpine`。
- `aliyun-backend/routes/projects-collaboration.js` 的作品摘要路由和 `mapProjectPayload` 仅对 mine 聚合本人贡献。`site-knowledge.js` 及 `ai-provider.js` 区分网站四项和 Android 既有三项说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 联动 `wf.css?v=53` 与 `wf.js?v=61`，更新 smoke、continuation-ui 和 relay-plaza 缓存断言。无跨页共享资源变更。
- `GET /wf/api/projects?summary=1&scope=mine&page=N&limit=24` 增加 `myCount`，其他范围不返回。使用已有筛选、排序与 `hasMore`，未发表的领笔不纳入。旧版服务无 `myCount` 时省略该项。
- 保留资料接口的兼容字段。数据库、本地存储、Cookie、Android 包和依赖均无变化。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 通过。`test-relay-plaza` 断言本人开篇及续写计数与作用域，`test-writing-guide` 覆盖双端说明。
- 浏览器 `site-ui`、`continuation-ui`、`collaboration-room`、`relay-reference`、`life-ui`、`practice-ui` 通过。`site-ui` 使用临时库 25 部，覆盖首次载入与后续页失败、重试、重复点击、还焦和保留未保存签名。
- Chrome 159 和 WebKit 27.2 在隔离 SQLite 的 51 部及空作品账号测试。13 组 320–1440px 尺寸含 720/721、横屏、长标题，纸色与夜色。验证 24→48→51、关闭后晚到回执、Tab 定向、键盘和触屏、直达作品和空列表写新开篇。三页入口另测 18 组宽高。
- **线上部署状态**  `deployed-aliyun`，网站代码 `2ac00d29b2` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r25-2ac00d29.EOAck3gy`。
- 发布前对照线上文件，SQLite 只读备份完成并通过 quick_check。PM2 重载后本机与公网健康通过，8 个发布文件哈希匹配，6 个入口地址和 22 个静态资源 URL 与提交内容一致。`wf.html` 旧 ETag 返回 200，新 ETag 返回 304。
- 两款浏览器以访客打开线上三页 820–1920px 和首页、小说、练笔、人生、世界书 320/390/480/667px，重看练笔回跳、注册与找回邮箱提示，无资源或脚本错误。未发信。当前无可用真实登录，登录后作品、勋章、个人资料、邮箱绑定未作线上实测。未操作线上作品和评论。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 「我的作品」独立读取，勿依赖 `community/profile` 或勋章加载。Tab 内切换保留签名，关闭作品后再打开从第一页重新读取。标题定位不应在请求返回后抢走已移至其他控件的焦点。
- 项目角色由登录用户与创作者匹配，个人计数须由服务端生成。线上账号验收只用授权的真实登录和本轮数据，保持现有作品原样。
