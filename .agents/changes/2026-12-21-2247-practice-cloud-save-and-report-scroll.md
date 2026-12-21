---
timestamp: "2026-12-21 22:47:21 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "b1916fd"
summary: "修复练笔跨域草稿保存，限制正文吸顶范围，确保批改报告无遮挡"
files_changed:
  - "aliyun-backend/wf-app.js"
  - "practice.css"
  - "practice.html"
  - "scripts/smoke-test.js"
  - "scripts/test-practice-ui.js"
---

# 修复练笔跨域草稿保存，限制正文吸顶范围，确保批改报告无遮挡

## 1. 变更背景与目标 (Why)

线上草稿接口的 OPTIONS 返回 204，但允许方法中漏了 PUT，浏览器不会发出保存请求。排查时当天日志有 182 次草稿预检、没有草稿写入。宽屏正文原本吸顶到整个工作台结束，向下读报告时会遮住右侧。

## 2. 核心改动定位 (Where & What)

- `aliyun-backend/wf-app.js` 的 createApp 在已授权来源的 Access-Control-Allow-Methods 中加入 PUT。服务端现有 `PUT /wf/api/practice/prompts/:id/draft` 保留认证和版本核对。
- `practice.html` 和 `practice.css` 将 #workbenchPrompt、#editorBlock 放入 .practice-compose，宽屏双栏仅在这一层布局。#reportBlock 独立留在下方，正文吸顶到题面末尾。
- `scripts/test-practice-ui.js` 网页与 API 分端口运行，登录和编辑经过浏览器真实跨源检查。滚动检查报告开头、建议、操作区，回到正文修订再复评，核实自动跳转后正文离开阅读区。

## 3. 契约与联动影响 (Contracts & Side Effects)

`practice.css?v=20` 同步 `scripts/smoke-test.js`，脚本仍为 `practice.js?v=19`。保留来源白名单、X-WF-Account、ifVersion、草稿恢复键、批改额度和既有读写入口。无数据库迁移、环境变量或 Android 改动，CORE_GUIDE 的使用说明仍适用。

## 4. 验证与发布状态 (Verification & Deploy)

- 新测试在旧接口复现保存失败，单改接口后复现报告遮挡。两项修复后独立 Chrome 练笔回归通过，使用隔离 SQLite 和确定性 AI，覆盖保存、冲突核对、断线找回、送评和报告阅读。
- `git diff --check`、`npm run test:all` 通过，含 73 份 JS、2 份行内脚本、后端与六组 UI 测试。练笔覆盖 390px、1440px 和旋转，宽屏检查已评稿、复评自动滚动和返回修订。
- Git 基准 b1916fd，代码 fb994d71aa 已先推送 GitHub main，再发布到 39.97.40.93:/var/www/wanderingfiction，状态 deployed-aliyun。备份 /home/tianyang/backups/wf-practice-fb994d71.1IwJOO6R，SQLite 备份 quick_check 通过。仅发布三份运行文件和交接文档，PM2 重载后本机和公网健康检查通过。
- 三份文件哈希与提交一致。公网 HTML、CSS 内容一致，HTML 旧 ETag 返回 200、新 ETag 返回 304。主域和 www 预检均返回 204 且包含 PUT，非授权来源仍为 403。
- 线上真实登录 Chrome 在无既有练笔记录的每日第 2 题创建独立验收稿，自动和手动保存各一次，均返回 200。刷新重开逐字一致。仅清理本轮专属标记、时间和题号匹配且无批改的临时记录，查库残留 0，页面刷新恢复待练和空白编辑区。未操作既有作品或评论，未复制凭据。为保留用户批改次数和墨滴，未在线调用真实 AI，报告滚动及复评在本地隔离环境验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要将报告移回吸顶元素的父容器。测试需实际滚动，初始排列正确不能排除阅读时被遮挡。
- 保留浏览器跨源环境。仅用同源请求或仅断言预检 204 会漏掉允许方法配置错误。对尚未同步的旧稿需先核对，禁止自动替用户提交批改。
