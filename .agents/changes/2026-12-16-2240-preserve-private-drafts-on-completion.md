---
timestamp: "2026-12-16 22:40:57 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "06aa53e"
summary: "完结确认并保护私人续写稿，状态变更阻止旧页面误操作，执笔人收到提醒并可取回草稿"
files_changed:
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "aliyun-backend/site-knowledge.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-site-ui.js"
  - "scripts/test-writer-lock-timeout.js"
  - "wf.css"
  - "wf.html"
  - "wf.js"
---

# 完结确认并保护私人续写稿，状态变更阻止旧页面误操作，执笔人收到提醒并可取回草稿

## 1. 变更背景与目标 (Why)

两位作者同时看一部作品，另一位刚执笔并保存账号稿，创建者仍能从旧页面一次点击直接完结作品。原逻辑同时删除全部续写草稿，未追更且未加入团队的执笔人收不到通知。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/routes/writing-admin.js` 的 `completeProjectHandler` 保留私稿、结束接力，向当前执笔人单独通知并从团队和追更提醒中排重。`changedWriter` 对完成与删除的操作校验执笔版本。`projects-collaboration.js` 的详情查询增加本人是否有稿的判断。
- `wf.js` 的 `confirmStoryChange/finishStory` 和管理区点按前确认并显示当前执笔人。`bindSavedRelay` 仅在有稿且当前不能直接继续写时按需读取，`.saved-relay` 展开后可取回本机与账号不同版本。`downloadPlainText` 用于个人草稿和原有受限阅读导出操作。
- `wf.css` 补响应式只读区，`site-knowledge.js` 更新取回方式。`scripts/test-{writer-lock-timeout,site-ui,continuation-ui,relay-plaza}.js` 覆盖角色、通知、取消、版本变化及缓存。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `GET /wf/api/projects/:id` 增加本人 `hasMyContinuationDraft`，管理者有 `lockVersion`，管理列表支持 `lock_version`。详情不返回私人正文，原账号 `/draft` 按需读取。完成与删除可选 `ifLockVersion`，事务内过期返回 409，旧端兼容。完结保留 `writing_drafts`，删除作品时仍按外键级联，历史已经删除的草稿不回填。
- 无迁移，仅识别含当前账号标识的本机稿。本人草稿 TXT 不含已发表作品内容。`wf.html` / 测试同步 `wf.js?v=43` 和 `wf.css?v=37`。

## 4. 验证与发布状态 (Verification & Deploy)

- 本地通过 `git diff --check`、`npm run check`、`npm test`，以及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组 Chrome 回归。
- 两人分别在 375 及 320 像素页面操作，确认前取消和旧状态拦截均无数据变动。确认后创建者看不到对方稿件，执笔者仅收到一条通知，清空测试浏览器本机数据后也能取回账号稿。两份不同私稿分别下载并逐字比对，503 仍能取本机稿，重试恢复两稿，320/667/768/1280 无横溢。旧页删除遇到新执笔人时被拦截。另测两位作者的稿件隔离、重复完结和完结后不能续写。
- `deployed-aliyun`，代码 `0d02b6d` 已先推送 GitHub main，再比对阿里云 `39.97.40.93:/var/www/wanderingfiction` 上线前后 SHA-256，回滚副本 `/home/tianyang/backups/wf-review.AhH26Fsd`。含 SQLite 在线备份与 quick_check，重载 PM2 后本机健康检查通过。公网首页、四个 HTML、所有带版本的脚本与样式匹配 Git，健康、绑定配置和助手状态正常。
- 上线后网页命中 `wf.js?v=43` 和 `wf.css?v=37`，接口健康检查正常。原 Chrome 真实登录页再次连接超时，线上登录后的完结和取稿未验收，未在生产创建或操作作品。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 完结与删除有不同结果，保留原有删除权限和多作者保护。不要在完结时删除私稿或在作品响应里放入草稿内容。下载草稿不能接笔、代为发表、放开作品全文导出或读取无账号前缀的旧稿。
