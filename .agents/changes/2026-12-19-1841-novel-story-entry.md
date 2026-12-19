---
timestamp: "2026-12-19 18:41:22 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "26d950d"
summary: "流浪小说从书架打开短篇与直链统一标题落点，转屏跟随标题或原书，搜索未完可返回筛选"
files_changed:
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 流浪小说从书架打开短篇与直链统一标题落点，转屏跟随标题或原书，搜索未完可返回筛选

## 1. 变更背景与目标 (Why)

手机从七本预览打开短篇，正文加载位和篇幅不足以把标题滚到视口上方。390×844 初次点书时详情距顶部 448px，重开时只有 10px。转屏、直链等书架、搜索时返回又会出现焦点或位置偏移。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `focusProjectPanel` 让书架点选也使用 `.story-entry`。`focusStoryTarget` 通过 `AbortController` 管理单次转屏定位，标题按详情面板顶部、原书按按钮中心定位。滚轮、按键、触控、切焦点或读者滚动离开后停止。`keepStoryInView` 接收这次定位的信号，保留分享链接迟到内容的补偿。
- `#returnProjectList` 遇到 `#projectBriefList[inert]` 时回到激活的筛选。`wf.css` 在动态视口保留标题下方空间，沿用 940px 和触屏条件放宽主要按钮至 44px。
- `scripts/test-site-ui.js` 在隔离服务增加单篇延迟，覆盖直链转屏、冷加载、短篇重开、主动离开和返回定位。首页壁画等待 currentSrc 可读后再断言图片 URL。`scripts/test-collaboration-room.js` 固定搜索期间返回的落点。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 加载 `wf.css?v=44` 和 `wf.js?v=51`，同步 smoke-test、test-continuation-ui 和 test-relay-plaza 缓存断言。
- 原有入口、七项预览、续读、搜索、评论、请求次序与正文数据保持不变，CORE_GUIDE、接口、数据库、本地存储与 Android 均无需修改。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 和 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 浏览器套件通过。
- 隔离数据库与独立作者、读者，Chromium / WebKit 覆盖 320 至 1280px 共七种视口。390×844 两端加载、回执、重开均距顶 10px，横屏主要按钮 44px，桌面两栏不受影响。
- 普通及减少动态效果复测直链迟到书架、迟到工作台、转屏、提前返回和继续阅读。主动滚动 255px 后详情维持在 -245px，搜索中返回时焦点在当前筛选。
- **线上部署状态**  `deployed-aliyun`，网站代码 `e8f041b78c` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r12-e8f041b7.Pg61LD4V`。
- 静态发布，部署前后 SHA-256 一致。公网六个页面地址、22 个资源与提交字节匹配，wf.html 旧 ETag 返回 200，新 ETag 返回 304，四个服务探针正常。
- Chromium 和 WebKit 无登录访问五个页面无脚本或资源错误，注册、忘记密码页仍可见垃圾箱提醒。现无可用真实登录，线上书架、正文与绑定流程未实登验收，未发邮件，未改线上用户数据。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要通过固定计时器反复把读者拉回开头。书架到达会改变 scrollY，即使标题在屏幕上的位置没动。
- 本轮解决七项预览和直链。另用 160 部临时作品复现展开全部后旧版选书重建书架两次、桌面正文不在屏幕内及部分手机滚动偏移，后续独立修复。
