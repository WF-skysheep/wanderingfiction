---
timestamp: "2026-12-19 19:06:41 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "8a7d5b5"
summary: "横屏阅读优先显示正文，进度变长不挤动工具栏，长书名自适应，触屏按钮保持 44px"
files_changed:
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 横屏阅读优先显示正文，进度变长不挤动工具栏，长书名自适应，触屏按钮保持 44px

## 1. 变更背景与目标 (Why)

普通读者在 568×320 横屏的操作栏高 107px，长书名后首屏只露出一行。宽屏触控设备上有些按钮只有 36px 高。压缩工具栏时还发现进度到 100% 会将整行按钮挤到下一行。320×568 实测极长书名能挤掉首屏全部正文。

## 2. 核心改动定位 (Where & What)

- `wf.css` 的 `#readerMask` 在低高度横屏下给工具栏减少上下留白并考虑左右安全区，普通屏幕宽度足够时使用单行。保留字号、署名、主题、目录、返回详情和关闭。`#readerToc` 和阅读工具的触屏热区至少 44px。
- `#readerBookTitle` 按屏宽选择字号并平衡换行，短横屏收紧 `#readerMeta` 和页首距离。普通正文字号、段间距与编辑器不变。
- `wf.js` 新增 `readerLocationText`。`openReader` 为 `#readerLocation` 写入按总段数计算的最长进度示例，隐藏的 ::after 仅用于计算宽度。正式进度沿用原格式，避免书名与工具栏随阅读跳动。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 加载 `wf.css?v=46`、`wf.js?v=54`，同步 smoke-test、test-continuation-ui、test-relay-plaza 缓存检查。没有改变入口、操作语义、权限、CORE_GUIDE、API、书签、数据库或 APK。
- 操作多或宽度不足时允许换行。管理员仍独有复制和导出，读者视图不补多余入口。

## 4. 验证与发布状态 (Verification & Deploy)

- 新增 `scripts/test-site-ui.js` 首次对旧版运行时未通过小屏长标题首屏断言。新版重复两轮和全套通过。`git diff --check`、`npm run check`、`npm test`、site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 无失败。
- 隔离 SQLite，Chromium 和 WebKit 覆盖 17 种尺寸，普通与管理员分别验收书首、书末。75 段和 1062 段样本，长达 80 字符的连续标题，日间、夜间和减少动态效果下未见横向溢出、按钮相撞或进度换行。
- 568×320 普通读者操作栏 107→53px，正文起点约 284→141px。320×568 极长标题正文起点 564→400px。
- **线上部署状态**  `deployed-aliyun`，网站代码 `998ba9e3e2` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r15-998ba9e3.K4WBdfSJ`。
- 静态发布五个文件校验通过。公网六个页面地址、22 个资源与发布提交一致，wf.html 旧 ETag 返回 200，新 ETag 返回 304，四个服务探针正常。
- Chromium 和 WebKit 回看公开页面与注册、找回密码的垃圾箱提醒通过。当前无可用真实登录，线上阅读页及管理员交互未实登验收，只在本地隔离数据库使用测试用户。未改线上作品和评论。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 下次调整进度格式时，最长进度占位与可见文案需共用格式，段号变长和读到 100% 都不能改变栏高。
- 保留 `#readerShell` 独立滚动和前轮目录高亮定位，不给 `#composerMask` 复用的同名 class 增加无作用域样式。
