---
timestamp: "2026-12-05 22:05:14 +08:00"
scope: "tooling"
deploy_status: "committed-local"
base_commit: "89ce42d"
summary: "更新 AGENTS.md 与变更记录技能说明，改为每次代码修改须先提交并推送至 Git 远程"
files_changed:
  - "AGENTS.md"
  - ".agents/skills/agent-change-log/SKILL.md"
---

# 更新 AGENTS.md 与变更记录技能说明，改为每次代码修改须先提交并推送至 Git 远程

## 1. 变更背景与目标 (Why)

用户调整了仓库的 Git 工作流规则：取消原先“禁止执行 `git push`”的限制，改为“每次代码修改都要先 Git 推送”。同步更新 `AGENTS.md` 及 `agent-change-log` 技能说明，避免后续 Agent 读取到互相矛盾的规则。

## 2. 核心改动定位 (Where & What)

- `AGENTS.md`（`## Git & Deployment`）：移除禁止 `git push` 的条款，改为要求每次代码修改后先执行 `git commit` 并 `git push` 推送到 GitHub 远程仓库，部署阿里云服务器前确保改动已推送。
- `.agents/skills/agent-change-log/SKILL.md`（`## 执行步骤` -> `### 2. 填写面向 Agent 的关键交接信息`）：将“本仓库禁止 `git push`”更新为“每次代码修改需先完成 `git commit` 与 `git push`”。

## 3. 契约与联动影响 (Contracts & Side Effects)

- **API / 数据结构 / SQLite 迁移**：无
- **前端静态资源缓存号 (`?v=`)**：不涉及
- **全站 AI 助手知识库 (`aliyun-backend/site-knowledge.js`)**：不涉及

## 4. 验证与发布状态 (Verification & Deploy)

- **已执行检查**：人工核对 `AGENTS.md` 与 `.agents/skills/agent-change-log/SKILL.md` 规则表述一致，并通过 `new-change-log.js --verify` 校验。
- **Git 状态**：基准提交 `89ce42d`（本轮将连同工作区既有未提交改动一并 `git commit` 并 `git push` 至 `origin/main`）。
- **线上部署状态**：`committed-local`（仅规则与文档更新，无需部署阿里云）。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 后续每次修改代码后，按新的 `AGENTS.md` 规则先完成 `git commit` 和 `git push`，再进行阿里云线上部署。
- `new-change-log.js` 默认模板文案中若仍有历史提示（如“严禁 git push”），填写变更文档时以 `AGENTS.md` 现行规则为准。
