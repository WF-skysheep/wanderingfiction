---
name: agent-change-log
description: >-
  Records structured, agent-oriented handoff documentation in `.agents/changes/`
  after every code, configuration, schema, or deployment modification in this workspace.
  MUST be used every time files in the codebase are created, edited, refactored, or deleted,
  and consulted before making follow-up changes to recently touched modules.
---

# Agent Change Log Skill (`agent-change-log`)

每次在本项目修改代码、样式、数据库迁移、构建脚本或部署配置后，**必须**执行本技能，在 `.agents/changes/` 下生成结构化的变更交接文档并更新索引 `.agents/changes/INDEX.md`，确保后续任何 Agent 无需通读数千行源码即可准确理解变更意图、契约变化、风险边界与发布状态。

> [!IMPORTANT]
> 变更文档统一存放在 `.agents/changes/` 目录下（以 `.` 开头的隐藏目录已被线上 Nginx `location ~ /\.(?!well-known/)` 拦截返回 404，同步到 `/var/www/wanderingfiction` 时不会对公网暴露内部架构信息）。

---

## 何时触发

1. **修改前（读取上下文）**：准备修改某个模块前，先阅读 [`.agents/changes/INDEX.md`](../../changes/INDEX.md) 顶部最近的记录；若涉及同一模块或存在“待发布（local-only）”改动，按需点开对应变更文档，避免覆盖前序 Agent 的未发布改动或破坏既有约束。
2. **修改后（写入交接文档）**：在完成本次代码修改与验证（`npm run check` / `npm test`）后、向用户汇报结果前，**必须**创建一篇新的变更文档并更新 `INDEX.md`（若同一轮对话内连续微调同一需求，更新当次已创建的变更文档即可，无需拆成多篇碎片文档）。

---

## 执行步骤

### 1. 使用脚手架脚本生成变更文档与索引条目

运行内置零依赖脚本 [new-change-log.js](./scripts/new-change-log.js)，自动采集北京时间、`git` 基准提交哈希与当前变更文件列表，并在 `.agents/changes/INDEX.md` 顶部插入索引行：

```bash
node .agents/skills/agent-change-log/scripts/new-change-log.js \
  --slug "<简短英文短横线标识，如 fix-csrf-origin-check>" \
  --scope "<frontend|backend|trade|db|deploy|android|fullstack>" \
  --summary "<一句话高信噪比摘要，说明改了什么及核心影响>" \
  --deploy "<local-only|committed-local|deployed-aliyun>"
```

### 2. 填写面向 Agent 的关键交接信息

打开脚本生成的 `.agents/changes/YYYY-MM-DD-HHmm-<slug>.md`，将所有 `<!-- TODO: ... -->` 占位符替换为真实、精炼的技术细节（参考规范模板 [template.md](./references/template.md)）。编写原则：

- **写稳定锚点而非脆弱行号**：注明具体文件路径 + 函数名 / 路由签名（如 `POST /wf/api/auth/login`） / DOM 选择器 / 表名，因为大文件（如 `wf.html`、`aliyun-backend/wf-app.js`）行号极易漂移。
- **聚焦隐含契约与副作用**：重点写清仅看局部代码不易发现的联动项：
  - **前端缓存破坏（Cache Buster）**：若修改了 `site-*.css`、`site-*.js` 或 `trade/*.css`、`trade/*.js`，是否同步更新了各 HTML 引用处的 `?v=...` 查询参数（线上 Nginx 对 `.css/.js` 缓存 7 天）。
  - **全站 AI 助手知识同步**：若修改了用户可见的功能入口或核心业务流程，是否同步更新了 `aliyun-backend/site-knowledge.js` 中的 `CORE_GUIDE`。
  - **API / 数据库 / 本地存储契约**：请求参数、响应字段、`aliyun-backend/db.js` 表结构/索引、`localStorage` 键名、Cookie 或环境变量变化。
  - **版本与线上状态**：每次代码修改需先完成 `git commit` 与 `git push`；必须明确标注改动当前处于 `local-only`（未提交未部署）、`committed-local`（已提交/推送但未发阿里云）还是 `deployed-aliyun`（已部署至 `39.97.40.93:/var/www/wanderingfiction`）。
- **明确“后续 Agent 禁忌与待办（Gotchas & Next Steps）”**：写下后续 Agent 触碰同一区域时绝对不能破坏的不变量（Invariants）、已知边界条件或尚未完成的后续动作。

### 3. 校验文档完整性

填写完毕后运行校验命令，确认不存在残留 `TODO` 占位符且 `INDEX.md` 链接有效：

```bash
node .agents/skills/agent-change-log/scripts/new-change-log.js --verify <生成的文档路径>
```

校验通过（输出 `OK` 且退出码为 `0`）后，再进行本地 `git commit`（如用户要求提交）并向用户总结汇报。
