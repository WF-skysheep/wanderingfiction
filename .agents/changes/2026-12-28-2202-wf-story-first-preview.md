---
timestamp: "2026-12-28 22:02:27 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "e5c0e7c"
summary: "本机体验版合并编辑精选和主页，分开阅读与接力，写作和书房接续上次进度"
files_changed:
  - "README.md"
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-shell.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "journey.css"
  - "journey.html"
  - "journey.js"
  - "life.html"
  - "practice.html"
  - "scripts/comma-preview.js"
  - "scripts/smoke-test.js"
  - "scripts/test-continuation-ui.js"
  - "scripts/test-relay-plaza.js"
  - "scripts/test-studio-ui.js"
  - "scripts/test-support.js"
  - "scripts/test-writing-guide.js"
  - "shelf.html"
  - "studio.css"
  - "studio.html"
  - "studio.js"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
  - "打开整站预览.command"
---

# 本机体验版合并编辑精选和主页，分开阅读与接力，写作和书房接续上次进度

## 1. 变更背景与目标 (Why)

用户希望解决初次到访无从选择和回访缺少延续感，并要求先做一版看，明确不上线。本次在 e5c0e7c 基础上分出 codex/wf-story-first-preview，使用隔离工作树与本机样例库。原工作区、线上阿里云和 main 均保留。

## 2. 核心改动定位 (Where & What)

本机入口 scripts/comma-preview.js 将 /、index.html、home.html 和 study.html 映射到 journey.html，data-journey 和 .journey-nav 组织常用页面的首页、写作、书房。journey.js 的 load / feature / selection 只从公开精选中取图文，点击开篇免登录，前往续写再以 from=edition 进入账号和详情。welcome 只取当前身份目录、工作区摘要和近期动态。comma-shell.js 的 showList 在独立书房合并私稿、接力、开篇和练笔，保留读过、收藏、我写的、追更及旧稿取回。日常区域提供日记、灵感、清单等入口。home.js 的 showRules / updateRecent / restorePosition 按实际笔权显示动作和恢复阅读。studio.js 的 start 与 prepareRelay 进行分类恢复和复制前核对，wf.js 的 getAuthDestination 新增首页精确回跳。aliyun-backend/site-knowledge.js 与 ai-provider.js 及问答测试同步预览版指引，README 与打开整站预览.command 说明本机入口。

## 3. 契约与联动影响 (Contracts & Side Effects)

journey.css?v=1、journey.js?v=1、comma-shell.js?v=11、home.css?v=comma15、home.js?v=13、wf.js?v=89、studio.css?v=3、studio.js?v=3。studio.html?resume=book、journal、note 按当前身份从 IndexedDB 恢复本类别最近编辑稿，?new=1 和 ?kind= 仍可另开一份。wf_public_recent_v1:<身份> 最多 12 条标题、编号、笔段、长段相对位置、篇末状态和时间，不保存原文，?resume=1 恢复进度。读至篇末保留历史并隐藏首页续读提示。私稿不自动上传，主动复制选段后由作者在开篇框粘贴、确认。无线上 API、数据库、权限、消息已读状态、部署配置或安卓改动。

## 4. 验证与发布状态 (Verification & Deploy)

committed-local。只推送预览分支，未上线。npm run check、npm test、npm run test:ui、git diff --cached --check、zsh -n 打开整站预览.command 均通过。反馈测试最初遇到快速回复累加时间后分页样例时间乱序，scripts/test-support.js 现在等上条时间戳过去再插入后续样例，未改变业务逻辑或断言。站内助手 25 项和写作分类恢复、核对副本、剪贴板拒绝、保存和身份隔离测试通过。另用本机 48725 服务实走手机和电脑，访客点击故事免登录阅读、从文末或首页进入本期账号页、历史重读、示例作者白榆的草稿和动态、直接打开开篇以及作品详情、切换访客隔离均验证。320、360、390、610、741、1024、1240 像素检查无横向溢出。只使用本地预览角色，未使用线上账号。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

预览工作树在流浪小说品牌/网站改进方案/三径体验版。node scripts/comma-preview.js 48725 或双击打开整站预览.command。work/comma-preview 内摄影、issue-01.txt、数据库与安装包不进入 Git，AI 和邮件模拟。新导航和主页映射只在本机服务中生效，静态 index.html、home.html 仍保留原版基线以便对照，不可把本分支直接部署。将来若获批准上线，需专门将路由、资源、页头接入正式站并以真实账号复验。禁止代领笔、用他人身份恢复私稿或绕开公开授权。
