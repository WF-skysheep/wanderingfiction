---
timestamp: "2026-12-29 20:39:21 +08:00"
scope: "db"
deploy_status: "deployed-aliyun"
base_commit: "ace4a39"
summary: "按指定作品 ID 彻底清除原文和关联历史，旧库恢复时不再重新出现"
files_changed:
  - "aliyun-backend/db.js"
  - "scripts/smoke-test.js"
  - "aliyun-backend/migrations/011_purge_retired_projects.sql"
---

# 按指定作品 ID 彻底清除原文和关联历史，旧库恢复时不再重新出现

## 1. 变更背景与目标 (Why)

用户明确将上一轮的撤下改为永久删除两部指定作品及其历史。此决定取代 20:27 交接中保留原文和恢复两个大厅条目的说明。生产库按原 ID 和书名核对，两个项目均无执笔人、无绑定世界书。未新建任何含目标原文的备份。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/migrations/011_purge_retired_projects.sql` 用临时表限定两个固定 ID，按外键以外的引用清理 `messages.project_id`、`audit_logs` 中目标类型为 project 的对应行，再从 `projects` 删除。外键处理正文、版本、评论、讨论、订阅、进度和 `project_lobby_exclusions`。同名且不同 ID 的作品不受影响。
- `aliyun-backend/db.js` 的 `runMigrations` 在回填历史勋章前执行旧库清理。`runSecureMigration` 在立即事务中执行 SQL 并登记 `purge-retired-projects-v1`，失败整体回滚，恢复连接原有 secure_delete 设置。旧的模拟盘清理复用该函数，仍由旧表存在性判定。
- `scripts/smoke-test.js` 的 `retiredDb` 用同名项目、历史操作和通知测试中途失败回滚、重试、级联清理、重复启动和外键完整性。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 沿用既有 `schema_migrations`，不增加持久内容表。项目详情对已删除 ID 返回原有的 404，未调整 API、登录或本机存储。无前端资源、`?v=` 或栏目导航变化，`site-knowledge.js` 的 `CORE_GUIDE` 不包含这两部作品。
- 清理只针对固定 ID。勿依据标题、是否置顶、作者或大厅隐藏状态作批量删除。其他项目仍可使用原有列表规则。

## 4. 验证与发布状态 (Verification & Deploy)

- `npm run check`、`npm test` 和 `git diff --check` 通过。用只读连接把生产库复制到服务器内存演练，移除 2 条项目、5 段正文、10 条项目管理操作和 2 条隐藏登记。对比了 71 张表，所有保留行的摘要均一致，完整性和外键正常。
- `deployed-aliyun`。基于 `ace4a39` 的 `c13d71c` 已推送并核对 GitHub main，在 `39.97.40.93:/var/www/wanderingfiction` 核实 PM2 持有的生产库，执行已推送的 SQL。开启外键、secure_delete 和 FULL 同步后在立即事务中逐项复核书名、ID、正文段数、执笔及关联情况。实际清除 19 行，对照 71 张表的保留行无变动，剩 8 部作品、31 段正文、1 项置顶，大厅隐藏登记为零。截断 WAL 后，主库与 WAL 未检出两个标题、五段原文及七个相关 ID。
- 只备份旧版 db.js 至 `~/wf-releases/wf-20261229-c13d71c/backup/site-before.tgz`。安装 SQL 和 db.js 后重载 `wanderingfiction-api`。迁移登记生效，114 项文件校验正常，完整性和外键检查通过，公网 API 正常。Chrome 已登录账号只读核实两个旧链接均提示作品已不存在，大厅显示八部且《正好相反》置顶。接力广场、当前书房的读过和收藏均无目标条目。无新建验收作品或评论，未操作其他作品。
- 未改写历史整站备份。14 份自动备份和 16 份发布前快照均曾包含两项目。在服务器逐份复制到内存运行真实 `runMigrations` 验证，30 份均清除两项及关联记录，其余作品和段落 ID 不变，外键和完整性正常。其他设备中的本机历史无法从服务器直接清除。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 部署时先安装 SQL，再更新 db.js。旧库恢复后应在对外服务前用当前代码运行迁移，不得按旧交接重新插入这两部作品或其隐藏登记。只备份被替换的代码，不为本操作新建含目标数据的磁盘备份。
