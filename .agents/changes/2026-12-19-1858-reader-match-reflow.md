---
timestamp: "2026-12-19 18:58:59 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "51f1132"
summary: "切换作者、字号、横竖屏后保留阅读搜索高亮与段号，书末跳详情不误入最后一段"
files_changed:
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "wf.html"
  - "wf.js"
---

# 切换作者、字号、横竖屏后保留阅读搜索高亮与段号，书末跳详情不误入最后一段

## 1. 变更背景与目标 (Why)

在目录中找到一句话后，切换作者标记会重建全文、删掉正文高亮。调字号或横竖屏重排也会使原跳转失效，再从本段详情返回时丢失标记。书末尤其明显，WebKit 将 320×365 的窗口恢复到 320×568 时会先限制滚动再报告尺寸变化，原选第 22 段被误判为第 24 段。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `syncReaderAuthors` 只在每次续写的最后一个自然段后增删署名，`renderReaderBody` 不再为切换署名重建正文。书名、正文、作者仍按文本渲染。
- `scrollToBookmark` 沿用原有普通书签算法。`restorePosition` 复用目录所选段落或正文命中位置，更新落点且保留原工具栏焦点。`jumpInReader` 仍以 Range 标明匹配文字。`changeReaderStyle` 重排前校对实际阅读位置。
- `syncReaderViewport` 在滚动帧和 resize 前核对阅读区宽高，区分重排和读者主动离开。`scripts/test-continuation-ui.js` 固化多页结果、字体与署名、主动滚离、书末高度恢复及详情回跳。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 改用 `wf.js?v=53`，同步 test-continuation-ui 和 test-relay-plaza 缓存断言。`wf.css?v=45` 不变。未调整功能入口、助手已有说明、接力、数据库、接口、导出权限或 Android。
- 正文只有文章内容及按需署名。目录搜索、切换样式、回跳不请求评论，不将搜索词、匹配内容或新的字段写入书签。保留每次追加 40 条查找结果、按账号和作品保存的进度格式及段前间距。

## 4. 验证与发布状态 (Verification & Deploy)

- 原版新增回归在作者开关处失败。修改后 `git diff --check`、`npm run check`、`npm test` 和 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 通过。
- 隔离 SQLite 的 24 段临时作品，Chromium 与 WebKit 测试长自然段、末尾短段、段号直达、字号、作者、转屏、缩小恢复、进详情和返回。390px 宽连续放大两次后高亮相对阅读区顶部仍约 160px，主动往下读 1260px 后不重置。
- 夜间和减少动态效果下复测 320×568 至 667×375、768×1024 及同宽变高。书末第 22 段的详情与高亮均正确。
- **线上部署状态**  `deployed-aliyun`，网站代码 `116f4d913c` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r14-116f4d91.Pbko4oWX`。
- 静态发布四个文件校验通过，不涉及数据库或服务重载。公网六个页面地址、22 个资源与推送版本字节一致，wf.html 旧 ETag 返回 200，新 ETag 返回 304，四个服务探针正常。
- Chromium、WebKit 回看五个公开页面无脚本和资源异常，注册、忘记密码的提醒正常。原登录浏览器仍未连接，阅读器登录后线上操作未验收，未发送邮件或操作线上作品和评论。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不用正文百分比猜测用户明确选择的短段。读者主动滚离后仍以当前书签为准。重排不能调用会关闭目录、重新聚焦正文或写入进度的跳转动作。
- 实际阅读区会受工具栏换行影响，调布局需重测尾部短段、普通书签和选中结果。
