---
timestamp: "2026-12-19 18:52:15 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "1eac93e"
summary: "展开大厅后保留书卡和阅读位置，桌面可直达正文再返回原书，收起不迷失，助手说明同步"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/smoke-test.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-writing-guide.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 展开大厅后保留书卡和阅读位置，桌面可直达正文再返回原书，收起不迷失，助手说明同步

## 1. 变更背景与目标 (Why)

上轮复查发现，160 部作品展开后，电脑选列表尾部的作品时新书标题会留在可见范围上方约 14563 至 16292px。手机点书和正文到达都会重建全部书卡。屏外卡片按 114px 预留，普通实高约 62px，换页或滚动到尾部时会移动。WebKit 在阅读中补完 110 部作品还会把正文往下推 7193px。

## 2. 核心改动定位 (Where & What)

- `wf.js` 的 `renderProjectBriefList` 按作品 ID 复用按钮，按 `projectBriefMarkup` 比较内容和选中状态，列表统一处理点击。`restoreStoryTop` 也用于分页补齐，保留读者所在段落。
- `focusProjectPanel` 在桌面正文已离开阅读区域时定位标题。`.shelf-expanded` 让展开状态的双栏详情也能返回。`toggleLobby` 收起后只在控件出屏时将它带回。
- `wf.css` 对普通两行书卡使用实际行高估算，前七项、选中、置顶、含作者名或状态可能换行的书卡直接布局。`aliyun-backend/site-knowledge.js` 的 CORE_GUIDE 和 `ai-provider.js` 的本地回答补充网页操作。
- `scripts/test-collaboration-room.js` 固定分页中选书、标题更新、身份与焦点保留、迟到页去重和收起位置。入口动画中的 43.99997px 改按百分之一像素精度核对，同时要求四个按钮布局高度均不少于 44px。`scripts/test-writing-guide.js` 校验助手。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 引用 `wf.css?v=45`、`wf.js?v=52`，联动 smoke-test、test-relay-plaza、test-continuation-ui。服务端仅指南和本地问答分支改变，未变动实时模型调用、接口、数据库结构、浏览器存储、Android 或权限。
- 延续七项预览、一键展开所有页、重试、搜索范围隔离和无内滚动。保留搜索结果外的已打开正文，查询与过时分页不能互相污染。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 和 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 全部通过。协作室专项在 360 和 1280px 连续五轮通过。
- 隔离环境 Chromium / WebKit 各用 160 和 640 部作品实测开书、返回与收起。160 部选书时移除书卡数 320→0，桌面标题回到可见处。168 部混合长作者名、置顶及执笔状态在 320、390、667、1280px 验证可点击且无横溢。
- 人为延迟第二页，打开、读到中途、转屏、返回、手动滑离均保留用户位置。WebKit 中途偏移 7193px 降到 1px 以内。另回归普通动效和减少动态效果。
- **线上部署状态**  `deployed-aliyun`，网站代码 `dc61ff669d` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r13-dc61ff66.PEtjrFLt`。
- GitHub 主分支校验完成后发布，保存线上 SQLite 快照且 quick_check 为 ok，两份服务脚本语法检查通过，API 重载后健康。七个变更文件 SHA-256 一致，公网六个页面地址及 22 个资源逐字节一致，wf.html 旧 ETag 返回 200，新 ETag 返回 304，四个服务探针通过。
- Chromium 和 WebKit 检查五个公开页面，无资源与页面异常，注册、忘记密码提示回归通过。暂时没有可用的真实登录会话，线上登录后的大厅和阅读路径仍待实登验收。未调用付费模型、发邮件或更改线上作品与评论。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要每次重设大厅 innerHTML，会同时重置焦点和浏览器已记录的布局。普通卡片字体和间距变化需同步检查屏外占位，并保留多行卡片的实高。
- 书卡回执需同步正文统计、置顶和执笔状态。桌面正文可见且在上半屏时避免重复滚动。助手新增说明仅面向网页。
