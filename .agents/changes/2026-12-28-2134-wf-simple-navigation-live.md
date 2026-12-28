---
timestamp: "2026-12-28 21:34:44 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "3839132"
summary: "站内主页三栏九项和书房直达已上线，访客与真实账号验收通过"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-novel.css"
  - "comma-shell.css"
  - "comma-shell.js"
  - "help.html"
  - "home.css"
  - "home.html"
  - "hub.css"
  - "hub.js"
  - "index.html"
  - "life.html"
  - "paca.html"
  - "practice.html"
  - "shelf.html"
  - "site-account.js"
  - "studio.html"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 站内主页三栏九项和书房直达已上线，访客与真实账号验收通过

## 1. 变更背景与目标 (Why)

落实本轮减入口、少跳转的要求。保留编辑精选第一期「前往续写」、站内主页三幅摄影和「无用之物」独立征集，撤掉重复目录与多层切换，管理操作按需展开。

## 2. 核心改动定位 (Where & What)

运行提交 3839132 已推送 GitHub main 并核对远端。阿里云 /var/www/wanderingfiction 从 90c71e5 更新 21 个运行文件。home.html .columns、hub.js showIssue 与 data-workspace、comma-shell.js openStudy 和 showList、wf.js getAuthDestination 和 bindStoryToolbar 为主要入口。站内助手 CORE_GUIDE 和 webShortcut 随后端一起重载。

## 3. 契约与联动影响 (Contracts & Side Effects)

缓存版本为 comma-shell.css?v=6、comma-shell.js?v=10、site-account.js?v=3、home.css?v=comma14、hub.css?v=6、hub.js?v=10、wf.js?v=88、comma-novel.css?v=6。保留第一期 from=edition，主页 ?desk=1 打开本机，?desk=drafts 定位会员草稿，不变更数据、许可、接口、存储键、安卓端和 Nginx。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun。npm run check、npm test、npm run test:ui 通过，包含慢网首次打开及登录回跳。PM2 重载后健康，110 项运行文件与 74 项公网文件校验一致，带版本资源、/1、/1/、精选排序及第一期原文署名一致。线上 390×844 访客和 360×740 会员主页正文均有 10 个可点项，含置顶。访客点活动进入登录或注册，练笔、清单、书房进入有对应提示的登录页，书架可一步回主页。Chrome 真实会话下桌面点精选、手机点置顶均进入《正好相反》作品大厅详情且标题在首屏，「更多」展开和 Esc 收起正常。会员点书房及打开登录目的地址均见草稿选中。未退出账号、代为接笔或写入线上作品。注册和交稿仅用隔离测试环境。与备份双向比对作品、段落、评论、草稿、授权、精选、无用之物和保留开篇均无差异，quick_check 正常且无外键异常。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

备份位于 ~/wf-releases/wf-20261228-3839132/backup，含已验证的 site-before.tgz 和 site-before.db。下一次以同级发布目录的 manifest 为基线。若回退仅还原运行文件和重载后端，勿覆盖线上库。保留用户授权和笔权判断，即使可以进入详情，也不可代为接笔。
