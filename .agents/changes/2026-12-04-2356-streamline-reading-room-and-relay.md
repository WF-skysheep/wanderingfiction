---
timestamp: "2026-12-04 23:56:19 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "89ce42d"
summary: "上线纯正文阅读、双视图协作室及可按段浏览上文的接力编辑器"
files_changed:
  - "wf.html"
  - "wf.css"
  - "wf.js"
  - "README.md"
  - "aliyun-backend/wf-app.js"
  - "aliyun-backend/wf-shared.js"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "aliyun-backend/routes/auth-assistant.js"
  - "aliyun-backend/routes/community.js"
  - "aliyun-backend/routes/projects-collaboration.js"
  - "aliyun-backend/routes/paragraph-comments.js"
  - "aliyun-backend/routes/writing-admin.js"
  - "scripts/smoke-test.js"
  - "scripts/test-writing-guide.js"
  - "scripts/test-paragraph-comments.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-collaboration-room.js"
  - "scripts/test-relay-reference.js"
---

# 阅读、协作室和续写编辑器整合发布

## 1. 变更背景与目标 (Why)
把阅读和讨论分开；简化协作，只保留团队和设定参考，写作时直接参考已发布正文。

## 2. 核心改动定位 (Where & What)
`renderReaderBody` 不挂载评论；详情照常显示。协作室仅 worldbooks/team，工作台、动态、回响转换及旧协作消息入口同步清理。续写 `.relay-reference` 桌面左侧选择参考段，手机可收起，保留草稿、选择区、发布与释放执笔锁。去除交接生成、任务及大纲处理。AI 助手与指南已同步。分片细节另见索引中 23:49、23:50、23:52 记录，均已随本次上线。

## 3. 契约与联动影响 (Contracts & Side Effects)
退休路径返回 404。旧客户端续写或保存草稿时可携带旧字段，保留正文但忽略旧字段；不迁移或删除业务历史表。网页引用 JS v8、CSS v7。Android APK 不在本次发布范围。

## 4. 验证与发布状态 (Verification & Deploy)
全套 npm test/check、三个 Chrome 套件（360 和 1280px）、diff --check 均通过。19 项发布文件远程 SHA-256 匹配；PM2 API 正常、未重载 Nginx、未提交推送。回滚代码与 SQLite 备份位于服务器 `~/wf-reading-relay.KorOvY/`。
线上普通账号：同一临时作品的详情见测试评论，阅读器只有正文；协作室两个标签可切换，旧 writing-context 返回 404；桌面选段、手机展开/收起参考并切段均保留输入。浏览器发布续写成功、回读确认，清理后测试作品 GET 404。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)
不得清空整库或既有草稿来做验收。本次线上验收前观察到账号有开篇草稿，结束时接口与生产库均无该行；备份中该行存在。原因未确定，不擅自恢复可能由用户主动清除的草稿。保留备份 `wf-20261204-234815.db` 以便用户决定是否单条恢复，严禁用整库回滚代替单条恢复。

