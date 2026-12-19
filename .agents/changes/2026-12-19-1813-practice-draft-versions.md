---
timestamp: "2026-12-19 18:13:40 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "cc26326"
summary: "练笔旧页保存和送评先核对版本，支持并排查看差异、保留未同步稿与明确选择"
files_changed:
  - "aliyun-backend/routes/practice.js"
  - "aliyun-backend/site-knowledge.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-writing-practice.js"
---

# 练笔旧页保存和送评先核对版本，支持并排查看差异、保留未同步稿与明确选择

## 1. 变更背景与目标 (Why)

在两页同时打开同一题。另一个页面写好新稿后，旧页面手动保存、断线恢复或送评都可能静默覆盖账号稿。上轮处理了批改结束时的写回，本轮保护写入前的核对和用户选择。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/practice.js` 的 `practiceDraftVersion`、`mapPracticeSession`、`promptDetail`、`saveDraftTx.immediate` 和 `draftConflict` 共用于读详情、写草稿与批改前保存。
- `practice.js` 的 `openPrompt`、`renderWorkbench`、`persistDraft`、`receiveDraftConflict`、`compareDrafts`、`chooseDraft`、`submitAttempt` 处理同题排队、切回、批改和账号切换。`alignDraftPreview` 在尺寸改变时定位差异，用户已翻动的那一侧保留阅读进度。
- `practice.html`、`practice.css` 的 `#compareDraftBtn` 与 `#draftCompare` 提供窄屏上下排列、宽屏左右排列的原文，支持复制、Esc 和稍后处理。`scripts/test-writing-practice.js`、`scripts/test-practice-ui.js` 与 `scripts/smoke-test.js` 固化边界。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `GET /wf/api/practice/prompts/:id` 等返回的 session 新增 `draftVersion`，由记录 ID、正文和已提交稿次确定。`PUT …/draft` 与 `POST …/submit` 传 `ifVersion`，无记录为 `none`。在同一 SQLite 写事务内核对版本和保存。版本不符返回 409 与 `PRACTICE_DRAFT_CHANGED`、最新详情，不扣机会且不调用 AI。批改失败 503 的 `savedSession` 只表示送评前已保存的版本。
- `sessionStorage` 原键 `wf_practice_draft_v1:<userId>:<promptId>` 增加 `baseVersion`。有账号稿的历史暂存先核对。无法暂存时在本页内按账号和题目保留，并告知需备份。无表结构、环境变量、Cookie 或 APK 变更。
- `practice.js?v=7` 与 `practice.css?v=7` 同步，`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 已说明核对、关闭和暂存边界。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地独立 SQLite、临时用户与测试 AI。旧页写入、离线暂存覆盖新稿在 Chromium 与 WebKit 均先复现、后验证不再发生。脚本覆盖首次并发写、相同正文重复送评、冲突后再次更新、批改失败版本和切题。
- 两引擎分别测 320 到 1280 八种尺寸，浅色转屏及暗色关闭重开，首处差异可见、无横溢、按钮高度至少 44px。另测已翻动一侧保留位置、空稿、旧暂存、存储写入异常、慢批改切题与回执。
- git diff --check、npm run check、npm test 通过。额外通过 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui 和 practice-ui。
- **线上部署状态**  `committed-local`，先推送到 GitHub，线上部署与验收后回填本节。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 省略 `ifVersion` 的旧网页及 Android 保留兼容行为。不要移除新网页第一次保存的 `none` 或把相同正文的过期送评自动重试。写入成功要沿用回执版本，冲突时停止排队并保留最新输入。
- 版本只核对写入时的正文及稿次。选择账号稿只替换当前编辑区，不调用保存或送评。关闭核对窗口后本机稿仍在当前标签页，请勿承诺跨设备或关闭标签页后可恢复。
