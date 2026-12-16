---
timestamp: "2026-12-16 20:12:08 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "ced2f8f"
summary: "长篇详情按十段切换与直达最新，大厅只保留摘要，沉浸和上文保持全文，删除前核对段落"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 长篇详情按十段切换与直达最新，大厅只保留摘要，沉浸和上文保持全文，删除前核对段落

## 1. 变更背景与目标 (Why)

手机进入长篇须等待所有段落和评论树排版，每次切换后大厅列表还留存完整作品。查找末段很难，删除本段没有确认，普通用户还会看到服务端不允许的删除选项。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `renderSelectedProjectDetail`、`renderLineGroup`、`lineNavigator`、`mountParagraphTrees` 仅绘制当前组，使用绝对段号和原始 ID。上下方可翻组，顶部选择范围并直达最新，底部可回到选择处或开篇。`focusRelayTarget` 先定位组再聚焦，换组不重建续写编辑器。提交新正文后展示末组。
- `loadProjectDetail` 回填大厅摘要，`projectStats` 按正文数组缓存计数。`.js-del-line` 遵循普通作者末段权限，删除前确认书名、段号、节选和相关评论版本，禁止连点。
- `wf.css` 调整 `.line-nav`、`.stats-line`、选中条目；`scripts/test-continuation-ui.js` 覆盖边界和取消确认。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.js?v=33`、`wf.css?v=30` 更新页面和测试断言。助手 `site-knowledge.js`、`ai-provider.js` 增加段落选择和删除说明。无 API、数据库、存储键或权限变更。
- 详情仍一次下载完整作品及原评论预览，分组不发请求。沉浸阅读、上文选择、导出仍为完整数组。10 段以内不增加导航。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 隔离 Chrome 240 段、170552 字和 717 条评论。360px 三次响应结束至首次详情布局中位数 56→6ms，元素 6964→329，高 445875→17298px，均为首次 4 请求，不计网络传输。320/360/390/767/980/1280，双主题 axe、跨组定位、评论、修订、完整目录均通过。隔离库 10→11→10 验证发布、取消删除、真实删除和编辑草稿不丢失。
- `deployed-aliyun`，代码 `ad5da63` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.2Rhm215H`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 正式站真实账号专属作品，逐段核对到 11 段 49 字，1 位作者无追更。第 10 段无翻页，第 11 段自动到末组。回到开篇、最新一段、取消删除后刷新都正确。沉浸阅读全文逐句一致、目录 11 项、点末项到 100%。临时评论先删除重开为空；作品清理后刷新同名零结果，原字数和首页恢复。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 切勿使用组内下标判断末段或发起操作。不可让详情分页改变连续阅读、原评论与修订的顺序或完整上文。列表仅存摘要，字数缓存依赖正文更新替换原数组。
