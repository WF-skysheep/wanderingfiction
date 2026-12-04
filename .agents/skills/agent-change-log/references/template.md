# 变更文档填写规范与示例 (`references/template.md`)

面向其他 AI Agent 的变更文档追求**高信噪比、强结构化、零废话**，让后续 Agent 在 30 秒内掌握上下文。

## 字段填写核对清单

| 章节 | 必须回答的问题 | 反面示例（避免） | 正面示例（推荐） |
| :--- | :--- | :--- | :--- |
| **1. 变更背景与目标 (Why)** | 为什么改？解决了什么根因？为何选此方案？ | “优化了登录接口代码” | “修复 Express 4 下 `POST /wf/api/auth/register` 并发同名注册触发 `SQLITE_CONSTRAINT_UNIQUE` 未捕获 Promise 拒绝导致进程退出的问题” |
| **2. 核心改动定位 (Where & What)** | 改了哪些文件、函数/路由/选择器、输入输出行为？ | “修改了第 3290-3310 行” | “`aliyun-backend/wf-app.js` → `POST /wf/api/auth/register`：增加 `try/catch`，捕获 `SQLITE_CONSTRAINT` 返回 `409`，并限制密码最大长度 128 字符” |
| **3. 契约与联动影响 (Contracts & Side Effects)** | API、SQLite Schema、`localStorage`、`?v=` 缓存号、`site-knowledge.js` 是否变化？ | “无”（未核查就填无） | “- API：`POST /wf/api/auth/register` 新增密码超长 `400` 响应<br>- 静态缓存：已将 `wf.html` 中 `site-notices.js?v=entry1` 升至 `v=entry2`<br>- AI 知识库：无需变更” |
| **4. 验证与发布状态 (Verification & Deploy)** | 跑了哪些检查？是否本地 commit？**是否已发布阿里云？** | “测试通过” | “- `npm run check`：通过<br>- `npm test`：通过<br>- Git：未 commit（工作区保留修改）<br>- 线上部署：`local-only`（尚未同步至阿里云 `/var/www/wanderingfiction`）” |
| **5. 后续 Agent 注意事项 (Invariants & Gotchas)** | 下一个 Agent 改这块代码时最容易踩什么坑？还有什么遗留项？ | 空缺 | “- 请勿移除 `SameSite=Lax` 下对跨站非安全方法的 `Origin` 校验<br>- 遗留待办：`wf-app.js` 其余 6 个 `async` 路由仍建议统一包裹 `asyncHandler`” |
