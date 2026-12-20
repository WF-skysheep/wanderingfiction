---
timestamp: "2026-12-20 13:36:14 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "6c33fc6"
summary: "突出接力与清单添加，练笔草稿优先，墨滴流水支持收支筛选并对齐日期和余额"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-writing-guide.js"
  - "wf.css"
  - "wf.html"
---

# 突出接力与清单添加，练笔草稿优先，墨滴流水支持收支筛选并对齐日期和余额

## 1. 变更背景与目标 (Why)

第四阶段统一高频操作的主次。减少开篇、接力和清单添加之间的视觉竞争，已有稿件置前。流水原本在窄屏把金额、余额排到摘要下方，翻页后也不易核对特定收入或支出。

## 2. 核心改动定位 (Where & What)

- `wf.html`、`wf.css` 的 `#openComposerBtn` 改为次操作，正文的接力或继续写作保留主色。`life.html` 的 `#openPickerBtn` 和 `life.css` 的 `#quickAdd`、`.day-summary` 统一清单按钮尺寸和进度布局。`life.js` 的 `submitDailyQuick` 与输入焦点展开逻辑保留提交位置。
- `practice.js` 的 `promptCardStatus`、`renderDailyList`、`refreshPromptLists` 按草稿状态显示「继续写」，保留题号和原题焦点。`practice.css` 缩短手机摘要，整卡仍为按键。
- `practice.html` 的 `#ledgerFilter` 与 `practice.js` 的 `filterLedger`、`loadLedger`、`renderLedger` 按筛选独立续读，保留旧行、定位新增首笔。`.ledger-columns`、`.ledger-row` 宽屏分列，手机右对齐金额和余额。
- `aliyun-backend/site-knowledge.js` 与 `ai-provider.js` 同步操作说明。冒烟测试、内联夹具、练笔、人生和站内助手断言同步变更。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `wf.css?v=62`、`life.css?v=37`、`life.js?v=42`、`practice.css?v=19`、`practice.js?v=18`。没有修改公共资源版本、数据库、登录态或持久化键。
- 依赖已发布的 `GET /wf/api/ink/ledger` 全量筛选 `direction=all|income|expense`。收支按正负数区分，零值仅列在全部。`before` 仅适用于同账号和同方向。余额是交易后的真实总余额。切换标签保留筛选，账号切换重置。未改变草稿保存、批改或恢复协议。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test`、六组浏览器回归和 `git diff --check` 通过。核对草稿前移和原题号、批改迟到不夺焦、未读弹窗关闭后继续翻页、切换筛选时旧请求不得污染新余额。临时账号切换与清单跨页修改保护通过。
- Chrome 159 与 WebKit 27.2 用 24 组桌面及模拟手机视口核对题卡、清单和选项触控。第三题草稿直接打开并按原题还焦，填写日常后回读当天清单仅新增一条。390×844 三题高度从 472px 到 366px。
- 65 笔同秒收支含零变动，全部 65、收入 46、支出 18，逐笔对照测试库。六组尺寸检查分页、快速切换和 409 重试。另测 503 重试、翻页中途新增、其他标签批改到账及迟到回执。常规样本首屏完整行数 390×844 从 3 到 5，1280×800 从 5 到 8，568×320 从 0 到 1。
- **线上部署状态**  `deployed-aliyun`，网站代码 `f6ece876fc` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r44-f6ece876.RJTVXYoP`。
- SQLite 在线备份通过 quick_check，PM2 重载后 12 个文件 SHA-256 与提交一致。公网六个地址、24 个资源地址和四个接口正常，三个 HTML 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome 与 WebKit 线上桌面、手机模拟访客检查通过。核对注册和重置密码的垃圾箱提醒及回跳，未发信、未写入。没有可用线上登录，续写、练笔、收支及清单交互通过本地临时账号验收，未操作已有线上作品、评论或用户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 题卡顺序可以变化，事件、草稿、焦点与回归用例须按题目 ID 定位。不得以草稿状态推断送评成功，也不要因重排丢弃本机未同步稿。
- 切换方向或刷新余额后更换流水状态对象，忽略旧请求。保留错误后的已加载数据、重试入口、当前选中方向和真实余额。
- 手机清单空白时点击添加先聚焦名称，展开选项不得移动提交键。保持积分为零有效、重复日常截止日、回执丢失重试等保护。
