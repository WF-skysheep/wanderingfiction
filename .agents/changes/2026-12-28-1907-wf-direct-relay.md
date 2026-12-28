---
timestamp: "2026-12-28 19:07:43 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "b3967db"
summary: "首期短链直达试写，续写默认允许公开并逐笔核验授权"
files_changed:
  - "1/index.html"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/db.js"
  - "aliyun-backend/migrations/004_public_reading.sql"
  - "aliyun-backend/migrations/008_retained_opening.sql"
  - "aliyun-backend/migrations/009_reading_by_line.sql"
  - "aliyun-backend/routes/public-reading.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/wf-app.js"
  - "comma-novel.css"
  - "edition.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "hub.js"
  - "index.html"
  - "scripts/comma-preview.js"
  - "scripts/comma-preview/seed.js"
  - "scripts/first-issue.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-public-reading.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "site-relay-trial.js"
  - "wf.html"
  - "wf.js"
---

# 首期短链直达试写，续写默认允许公开并逐笔核验授权

## 1. 变更背景与目标 (Why)

小红书读者应能从《正好相反》读到文末直接落笔。用户将旧的「新续写仅站内」调整为全站网页新续写默认勾选允许公开。原链接仅在每笔均获准时更新全文，旧段逐笔保留许可，任何作者都可撤回本人授权。首期独立开篇许可仍可撤回。

## 2. 核心改动定位 (Where & What)

1/index.html、edition.js、hub.js 引导至独立阅读页。shelf.html 的 #trialText、#trialNext 和 site-relay-trial.js 在本标签页试写，登录或注册后验证同页意图再返回。wf.js 的 getAuthDestination、acceptAccountDraft、publishContinuation、renderPublicReading 和 bindPublicReading 分别负责白名单回跳、恢复光标、发布选择、补签及撤回。routes/public-reading.js 的 readStory、startWriting、grantReading、decide 与 wf-app.js 的 continueProjectTxInner 同步执行授权和交稿。更新站内助手 CORE_GUIDE、固定答复和本地预览。

## 3. 契约与联动影响 (Contracts & Side Effects)

GET /wf/api/public/stories/:id?trial=1 只向可续写的公开全文提供 trialVersion。POST /wf/api/projects/:id/start-writing 由作者明确点击后原子校验版本、原草稿和笔权，返回 draftVersion，不触发发表。sessionStorage 的 wf_trial_v1、wf_trial_login_v1、wf_trial_cursor_v1 按标签页及身份交接，不在 URL 放正文。writing_drafts.reading_choice 只存偏好并纳入冲突检查。POST continue 的 publicReading.approve 为真才授予当前一笔，署名沿用或默认匿名。旧客户端无此字段时不自动公开。POST public-reading 允许用 lineId 单笔撤回或不带编号撤回本人全部。009_reading_by_line.sql 只转换一次，004 不再复建追加清空触发器。edition.js?v=6、hub.js?v=7、home.css?v=comma10、home.js?v=8、site-relay-trial.js?v=1、wf.js?v=81、comma-novel.css?v=4。无凭据或环境变化。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local，待推送后部署阿里云。npm run check、npm test、npm run test:ui、git diff --cached --check 通过。7 组公开阅读测试覆盖单笔撤回、多人授权、同作者多次、旧库迁入、撤回重放、未授权后续和保留开篇。隔离浏览器验证访客试写、刷新、登录不占笔、携光标接笔、默认匿名、不同设备恢复取消选择、全文和开篇回退。实看 390×844 手机预览及回退。原预览库副本连续迁移两次，7 篇 19 笔与 15 份署名一致，外键无异常。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

不把旧版客户端的缺省字段当作同意，不能用同一作者先前的署名授予其其他未签作品或段落。首期保留开篇与全文是两份许可，禁止线上重跑首发或保留命令。草稿、试写和讨论均不外显。上线前基线 f99e35e，先在服务器备份上演练，发布后只用本次临时作品做登录验收并清理。
