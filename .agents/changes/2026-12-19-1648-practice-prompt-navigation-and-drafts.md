---
timestamp: "2026-12-19 16:48:17 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "338c0f0"
summary: "练笔整卡选题与返回定位，隔离慢网下的题面和草稿回执，保护等待期间的新输入"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
---

# 练笔整卡选题与返回定位，隔离慢网下的题面和草稿回执，保护等待期间的新输入

## 1. 变更背景与目标 (Why)

练笔页三题过长，慢网时表单先出现后被顶开，点题加载失败时旧编辑框仍可输入，新错误留在视口下方。从档案重开当前题没有切回工作台。复现同题保存期间续写再换题，失败的旧回执把本机新稿替换成旧文。

## 2. 核心改动定位 (Where & What)

- `practice.html`、`practice.css` 与 `practice.js` 的 `renderPromptCard` 把整张题卡做成原生按钮，压缩标签和摘录，保留状态、题材、专项、难度、最高分与墨滴提示。`loadHome` 等选项就绪再开放自选表单。
- `openPrompt` 先处理分区再判断同题，选中即定位工作台，加载失败可重试。题目就绪前隐藏编辑器和报告。`backToPrompts` 按来源恢复焦点。`keepReadingPosition` 补偿迟到题卡的实际位移，`keepPromptOnRotation` 观察 `#panel-write` 刷新题首坐标。`generateCustomPrompt` 不覆盖新灵感或抢走新选题。
- `onEditorInput`、`saveDraft` 与 `persistDraft` 按题串行保存，每题仅合并最新输入。失败的请求不回写旧正文，返回成功仅清理对应版本，换题后按钮状态独立，更换账户时清空挂起引用。
- `scripts/test-practice-ui.js` 覆盖同题返回、整卡触控、读取失败、延迟自选题、转屏与两题交错保存。`scripts/test-life-ui.js` 实测平移时 44px 会出现 43.999985，改为先验布局再等页首入场结束做原有精确断言，保留 44px 下限。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `practice.html` 改引 `practice.css?v=5`、`practice.js?v=3`。`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 同步网页选题、返回与重试行为。
- 仍使用 `GET /wf/api/practice/prompts/:id` 和 `PUT /wf/api/practice/prompts/:id/draft`，API、数据库、`sessionStorage` 键和 Android 均不变。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test`、站点、续写、协作、接力参考、清单和练笔浏览器回归通过。清单断言改动后再跑语法与清单、练笔两套浏览器用例通过。
- 隔离账户 Chrome 与 WebKit 覆盖 320、390、1280px 和减少动态偏好，迟到读写与转屏后题首间距 16–17px。模拟首笔保存 503，回读两份云端草稿均为新输入。390×844 下三题末端由 1002px 到 782px，延迟加载布局偏移合计 0.349 到 0。
- **线上部署状态**  `deployed-aliyun`，网站代码 `8e653b92f6` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r2-8e653b92.kBfEPHGL`。
- SQLite 在线备份及 quick_check 通过。六个文件校验一致，练笔 HTML 旧 ETag 返回 200，新 ETag 返回 304，五个页面及 20 个资源 URL 字节一致，四项服务检查通过。
- 正式站 Chrome 真实登录，390×844 三题均可见，末题底边约 781px。打开待练题后横竖屏 390/844/320/390px，吸顶顶端 0px，题首间距 13–16px，返回时焦点回到原卡片。档案页可打开，该账号当时没有练笔记录。未在线提交或生成，档案同题、保存失败和批改由隔离测试验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 题面读取响应不得强制定位。保留自选题中输入的新灵感及其它题的草稿，隐藏旧编辑区期间禁止提交。
- 队列作用域是当前页面内的账号与题目。不同设备之间的同时修改仍遵守原服务端保存契约。线上不在用户账号写练习或消耗批改额度。
