# Project Agent Rules

## Git & Deployment

- **每次代码修改都要先 Git 推送**：每次代码修改后，需先执行 `git commit` 并 `git push` 推送到 GitHub 远程仓库。
- 线上发布部署到阿里云服务器（`tianyang@39.97.40.93`，`/var/www/wanderingfiction`），部署前需确保代码已先推送到 Git 远程仓库。

## 验收账号

- 网站涉及登录的流程，发布后使用真实登录账号验收；使用专属临时测试作品和测试评论，只清理本轮创建的内容，再回读确认。不要操作既有作品，不复制凭据。若没有可用登录，说明未验收，不以匿名 401 或模拟会话代替。

## 强制变更交接文档（Agent Change Log）

- **修改前必读**：在修改任何项目代码前，先查看 `.agents/changes/INDEX.md` 最近条目，确认是否有前序 Agent 留下的上下文约束或尚未部署到阿里云（`local-only` / `committed-local`）的改动。
- **修改后必写（每次必用 Skill）**：每次新增、修改、重构或删除项目代码/配置后，**必须**读取并执行技能 `.agents/skills/agent-change-log/SKILL.md`：
  1. 运行 `node .agents/skills/agent-change-log/scripts/new-change-log.js` 在 `.agents/changes/` 下生成结构化交接文档并更新 `.agents/changes/INDEX.md`。
  2. 完整填写变更背景、函数/路由/选择器定位、契约与缓存号（`?v=`）联动、验证结果、线上部署状态及后续 Agent 注意事项。
  3. 运行 `--verify` 校验无残留 `TODO` 后再结束任务。
