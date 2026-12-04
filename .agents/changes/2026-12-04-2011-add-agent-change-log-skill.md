---
timestamp: "2026-12-04 20:11:11 +08:00"
scope: "tooling"
deploy_status: "committed-local"
base_commit: "a19aad4"
summary: "新增 agent-change-log 技能与 AGENTS.md 强制交接文档规则"
files_changed:
  - "AGENTS.md"
  - ".agents/skills/agent-change-log/SKILL.md"
  - ".agents/skills/agent-change-log/references/template.md"
  - ".agents/skills/agent-change-log/scripts/new-change-log.js"
  - ".agents/changes/INDEX.md"
---

# 新增 agent-change-log 技能与 AGENTS.md 强制交接文档规则

## 1. 变更背景与目标 (Why)

为解决多 Agent 协作与跨对话迭代时缺乏上下文交接的问题，建立一套每次修改代码后自动记录高信噪比变更文档的标准机制。由于项目包含多个数千行单文件（如 `wf.html` 7300+ 行、`aliyun-backend/wf-app.js` 7000+ 行）且直接部署阿里云（无 GitHub PR 记录），结构化的 `.agents/changes/` 交接文档能让后续 Agent 快速定位契约变化、静态缓存号联动与线上发布状态。

## 2. 核心改动定位 (Where & What)

- `AGENTS.md`：在仓库级常驻规则中新增“强制变更交接文档（Agent Change Log）”章节，要求所有 Agent 修改前先查阅 `.agents/changes/INDEX.md`，修改后必须执行 `agent-change-log` 技能并通过 `--verify` 校验。
- `.agents/skills/agent-change-log/SKILL.md`：定义按需加载的技能主流程（何时触发、脚手架生成、填写原则、校验步骤）。
- `.agents/skills/agent-change-log/scripts/new-change-log.js`：提供零依赖 Node 脚手架与校验器，支持自动采集 `git status --porcelain -uall` 改动文件、北京时间、`HEAD` 提交哈希，自动更新 `.agents/changes/INDEX.md` 倒序索引表，并提供 `--verify` 检查未填 `TODO` 与章节完整性。
- `.agents/skills/agent-change-log/references/template.md`：提供各章节正反示例对照规范。
- `.agents/changes/INDEX.md`：初始化变更文档总索引表。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无。
- **前端静态资源缓存号 (`?v=`)**：不涉及。
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及（`site-knowledge.js` 仅扫描站点根目录 `.html` 文件，忽略 `.agents/`）。

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：`node --check .agents/skills/agent-change-log/scripts/new-change-log.js`、`--verify` 校验脚本、`npm run check` 与 `npm test` 均通过。
- **Git 状态**：基准提交 `a19aad4`（已合并纳入本地 `git commit`，未执行 `git push`）。
- **线上部署状态**：`committed-local`（本地 Agent 技能与规则，无需单独运行在阿里云）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 后续每次对前端、后端、数据库或部署配置做实质性修改后，务必运行 `node .agents/skills/agent-change-log/scripts/new-change-log.js` 生成交接记录并通过 `--verify` 校验。
- 注意 `AGENTS.md` 目前位于站点根目录，若整目录同步至 `/var/www/wanderingfiction`，建议在 `aliyun-backend/deploy/wanderingfiction.production.nginx.conf` 的静态屏蔽规则中将 `AGENTS.md` 一并加入 `404` 列表。
