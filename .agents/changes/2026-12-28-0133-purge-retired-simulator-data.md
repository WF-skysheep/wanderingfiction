---
timestamp: "2026-12-28 01:33:00 +08:00"
scope: "db"
deploy_status: "committed-local"
base_commit: "b68ae55"
summary: "清除 A 股模拟盘的账户、日志、简报与新闻四张专表和索引，旧库恢复时自动清理"
files_changed:
  - "aliyun-backend/db.js"
  - "scripts/smoke-test.js"
  - "aliyun-backend/migrations/003_retire_trade.sql"
---

# 清除 A 股模拟盘的账户、日志、简报与新闻四张专表和索引，旧库恢复时自动清理

## 1. 变更背景与目标 (Why)

用户在模拟盘下线后明确要求彻底删除数据库里的相关历史数据和表。核对线上 SQLite 结构和旧模块的建表语句，发现原先核对的三张表之外，新闻采集还独立创建了 `trade_report_news`。本次范围覆盖四张专表。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/migrations/003_retire_trade.sql` 仅对 `trade_journal_days`、`trade_sim_accounts`、`trade_market_briefs`、`trade_report_news` 执行 `DROP TABLE IF EXISTS`，关联索引和统计由 SQLite 一起移除。
- `aliyun-backend/db.js` 的 `runMigrations` 调用 `dropRetiredTradeTables`。遇到带旧表的数据库时，临时启用 `secure_delete=ON`，在一个立即事务内完成清理，并在退出时恢复连接原设置。无旧表的主站库跳过清理。
- `scripts/smoke-test.js` 的 `legacyTradeDb` 覆盖旧记录、索引和统计清除、重复执行、同前缀无关表保护、外键及 FAST 模式恢复。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 线上核对发现模拟账户与日志各 0 行，简报 81 行，新闻 59 行。无外部表引用这四张表。站内信、审计日志、邮件队列和迁移登记中未发现模拟盘业务记录。工作区开发库只读核验无相关表或索引。
- 未改 API、登录、Cookie、浏览器存储、前端资源或助手 `CORE_GUIDE`，无需修改 `?v=`。旧版模拟盘仍下线。
- 清理针对网站使用的数据库，不改写历史备份文件。旧库恢复后须使用当前版本运行迁移，避免将当时的旧表重新带入运行库。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`（63 个 JS 文件、2 段内联脚本）、`npm test`（14 组）均通过。
- 在临时库模拟后续 DROP 失败，核对前面已删除的表及其内容完整回滚。用仅含部分旧表的临时库验证清理，截断 WAL 后文件中已搜索不到测试标记，完整性和外键检查通过。
- `committed-local`，基于 `b68ae55`，先推送 GitHub main 再执行生产迁移。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 此次用户指令更新了上一条交接中的历史数据保留范围。不能从旧版模拟盘代码恢复建表、抓取或调度任务。仅允许操作迁移中明确列出的表，不能按名称前缀批量删除。
- 部署时先放置 SQL 文件，再替换 `db.js`。回退代码不会恢复已删除的数据。
