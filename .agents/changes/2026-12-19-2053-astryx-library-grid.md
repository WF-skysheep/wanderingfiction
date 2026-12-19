---
timestamp: "2026-12-19 20:53:12 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "10a18ef"
summary: "参考 Meta Astryx 改造展开书架，自适应书卡与吸顶搜索、分批选书、断点续载并保留正文"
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

# 参考 Meta Astryx 改造展开书架，自适应书卡与吸顶搜索、分批选书、断点续载并保留正文

## 1. 变更背景与目标 (Why)

原来展开 160 部作品只在窄侧栏单列展示，1280px 下列表高 10460px，搜索在顶部、收起在末尾。参考 [Meta Astryx Library](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/library/page.tsx) 按最小卡宽自动分列、标题和描述层级以及 EmptyState 提示。保留原生按钮、WF 纸色和夜间界面，首字书封不发图像请求。

## 2. 核心改动定位 (Where & What)

- `wf.html` 的 `#lobbyShelf` 包含 `#lobbyTools` 及原作品列表。`wf.css` 的 `.shelf-expanded` 根据书架可用空间排单列或多列，工具条只在书架内吸顶。收起与展开共用 `#loadMoreProjectsBtn`，收起后恢复七部预览和桌面正文分栏。
- `wf.js#syncLobbyStatus` 分离无匹配、空分区、加载失败与追加操作。`toggleLobby`、`searchLobby`、`refreshLobby` 保留打开的正文和筛选范围，切换筛选只取首页，剩余用 `#resetLobby` 继续。`loadRemainingProjects` 按到达顺序去重追加，用 `lobbyGeneration` 隔离取消和晚到回包。
- `projectBriefButton`、`projectBriefMarkup` 复用选中节点和内容。`restoreStoryTop` 在多栏或单列展开、同一书卡更新、迟到页影响高度时维持阅读位置。书名作者用原有转义。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.html` 引用 `wf.css?v=51`、`wf.js?v=60`。`aliyun-backend/site-knowledge.js` 和 `ai-provider.js` 的网页助手指引更新。保持 `GET /wf/api/projects?summary=1`、每页 50、置顶顺序、返回焦点与文稿不被搜索重置的契约。不新增存储、数据库结构、依赖或 Android 变化。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、站点、续写、协作、接力引用、人生和练笔浏览器测试通过。`scripts/test-collaboration-room.js` 增加首批可用、去重、延迟末页、筛选保持布局和加载其余作品。冒烟、接力、续写和指引测试核对版本与交互。
- 隔离 Chrome / WebKit 用 160 部测试作品覆盖单列、两列、三列、长作者、置顶、回正文、转屏和返回。1280px 展开高度 10460 → 5606，390px 为 10397。选书保留全部 160 张卡。慢页到达前后题首、阅读中、主动离开与返回保持位置。
- 320、390、480、1280px 从第 146 部处换搜索只读首页，模拟分页失败重试并保留正文。中途收起再展开请求页序 1、2、3、3、4，未重读已完成的页。640 部隔离数据后续分 12 批，单批插入及布局观测最长 Chrome 3.4ms、WebKit 8ms，不含网络与绘制。
- **线上部署状态**  `deployed-aliyun`，网站代码 `64c64966d1` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r23-64c64966.a1DXWzqi`。
- 阿里云已逐项比对 SHA-256，备份 SQLite 并完成完整性检查。公网 6 个页面地址、22 个资源地址和服务健康检查通过，wf.html 旧 ETag 返回 200，新 ETag 返回 304。
- 线上匿名 Chrome 与 WebKit 检查 5 页、4 种尺寸以及账号入口空值提示，无页面脚本及资源错误，未发写入请求。原有登录客户端连接仍不可用，真实账号展开书架、选书返回和搜索待验，隔离测试结果未计入线上登录验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 多页首次加载按页附加。极大型书架从完整缓存重新展开时仍要一次挂载书卡，WebKit 下有额外布局成本。测试计时受设备负载影响，不能当作所有设备的帧率承诺。
- 长标题、置顶和执笔中卡片按真实高度布局，普通单列或多列的内容占位分别为 44 和 64px。修改行距请联测末页选书。必须保留当前详情、未提交内容和「返回作品列表」。
