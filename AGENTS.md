# Project Agent Rules

## Git & Deployment

- **不要推送到 GitHub**：禁止执行 `git push`（不要推送代码到 GitHub 远程仓库）。
- 代码版本管理仅保留本地 `git commit`，线上发布直接部署到阿里云服务器（`tianyang@39.97.40.93`，`/var/www/wanderingfiction`）。

## 强制变更交接文档（Agent Change Log）

- **修改前必读**：在修改任何项目代码前，先查看 `.agents/changes/INDEX.md` 最近条目，确认是否有前序 Agent 留下的上下文约束或尚未部署到阿里云（`local-only` / `committed-local`）的改动。
- **修改后必写（每次必用 Skill）**：每次新增、修改、重构或删除项目代码/配置后，**必须**读取并执行技能 `.agents/skills/agent-change-log/SKILL.md`：
  1. 运行 `node .agents/skills/agent-change-log/scripts/new-change-log.js` 在 `.agents/changes/` 下生成结构化交接文档并更新 `.agents/changes/INDEX.md`。
  2. 完整填写变更背景、函数/路由/选择器定位、契约与缓存号（`?v=`）联动、验证结果、线上部署状态及后续 Agent 注意事项。
  3. 运行 `--verify` 校验无残留 `TODO` 后再结束任务。
