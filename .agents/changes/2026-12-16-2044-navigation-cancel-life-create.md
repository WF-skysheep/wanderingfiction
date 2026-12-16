---
timestamp: "2026-12-16 20:44:43 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "8d26685"
summary: "快速换书、搜索和切日取消已过时读取，日常与目标等新增支持原样重试，日常响应不再附带无关目标树"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/routes/life.js"
  - "aliyun-backend/site-knowledge.js"
  - "index.html"
  - "life.html"
  - "life.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-life-progress.js"
  - "scripts/test-life-ui.js"
  - "scripts/test-relay-plaza.js"
  - "site-config.js"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 快速换书、搜索和切日取消已过时读取，日常与目标等新增支持原样重试，日常响应不再附带无关目标树

## 1. 变更背景与目标 (Why)

快速换书五次时五份正文都下载完成。日常添加完成后回执在网络中丢失，原输入重试生成两条事项。日常项不计入目标树，添加本身未发分，原先每次却都计算和返回整棵树及余额。

## 2. 核心改动定位 (Where & What)

- `site-config.js` 中 `readSignal` / `cancelRead` 按视图取消过时 GET，保留超时。`wf.js` 的 `refreshLobby`、`searchLobby`、`loadRemainingProjects` 和 `loadProjectDetail` 区分搜索与正文。点击同一本加载中的书复用在途请求。`life.js` 独立区分清单与复盘日期。
- `life.js` 的 `creationKey` 和 `api` 按账号、路径、原提交内容短暂保留未确认的添加编号。`routes/life.js` 的 `createTransaction` 在原写事务内核对已存记录，避免重复创建。`writeDay` 请求日常轻量响应。

## 3. 契约与联动影响 (Contracts & Side Effects)

- POST `/life/nodes`、`/life/nodes/:id/wrap`、`/life/day/:date/daily`、`/life/rewards` 增可选 `createKey`（UUID 格式），按用户及业务范围派生记录 UUIDv5。原记录存在时重试返回已存 ID。网页仅同页同输入 30 分钟内未确认操作保留，成功后同名可再建。新增日常传 `includeTree:false` 只返回 ok、id、day。旧客户端默认响应、兑换 `requestKey` 和积分不变，无迁移。
- 四页更新 `site-config.js?v=5`，另 `life.js?v=22`、`wf.js?v=36`，联动测试缓存号。网页助手知识与兜底更新，增加 `test-life-progress` 和 `test-life-ui` 回归。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 360 宽浏览器模拟慢网，同样五次换书从 5 次完成到发出 3 次、取消 2 次、仅 1 次完成。连续换 4 次日期仅最后完成，搜索取消两个过时读取。日常回执中断原样重试由 2 条变 1 条，主动再加同名项能成功。20 个目标节点同一次添加的隔离 API JSON 11792 → 2196 字节，day 完全一致。公网原有 gzip 继续保留。
- 发布状态为 `committed-local`。完成 GitHub 推送后再发布到阿里云和验收。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 仅对已使用请求序号保护的读取指定分组，勿把写入混入。重试要求相同输入，同一请求编号不能用于另一项。删除原记录不再保留去重索引，刷新后先核对。旧版日常调用仍返回 tree 和 wallet，重复日常、执行状态、商店兑换不受此路径改动。
