---
timestamp: "2026-12-28 21:16:42 +08:00"
scope: "deploy"
deploy_status: "deployed-aliyun"
base_commit: "90c71e5"
summary: "撤下试写与阅读全文已上线，三处续写入口通过访客与真实账号验收"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "comma-shell.js"
  - "edition.css"
  - "edition.js"
  - "home.css"
  - "home.html"
  - "home.js"
  - "hub.js"
  - "index.html"
  - "life.html"
  - "practice.html"
  - "shelf.html"
  - "site-relay-trial.js"
  - "things.html"
  - "wf.html"
  - "wf.js"
  - "worldbook.html"
---

# 撤下试写与阅读全文已上线，三处续写入口通过访客与真实账号验收

## 1. 变更背景与目标 (Why)

落实移除试写与阅读全文的要求。第一期保留「前往续写」一条活动路径，公开阅读与原有授权不受影响。本轮验收后暂停。

## 2. 核心改动定位 (Where & What)

GitHub main 运行提交 90c71e5 已推送核验，阿里云 /var/www/wanderingfiction 从 3b2ecb1 更新至该版。共替换 17 个运行文件，site-relay-trial.js 移入备份。index.html、edition.js 的 show、hub.js 的 showIssue、home.js 的 showRules、wf.js 的 getAuthDestination 让活动封面、主页置顶及公开连载文末直达对应详情。旧稿由 comma-shell.js 的 oldDrafts 限本机下载，站内助手回答同步。

## 3. 契约与联动影响 (Contracts & Side Effects)

edition.css?v=5、edition.js?v=8、hub.js?v=9、home.css?v=comma13、home.js?v=12、wf.js?v=87，home、shelf、wf、practice、things、life、worldbook 七页的 comma-shell.js?v=9。保留 /1 和 /1/ 的公开授权检查。阅读只请求 ?next=1，不取试写版本或调用笔权接口。兼容已打开的旧客户端，服务端旧接口无变更。无数据库、Nginx、凭据和安卓改动。

## 4. 验证与发布状态 (Verification & Deploy)

deployed-aliyun。npm run check、npm test、npm run test:ui 全通过。应用重载及健康检查正常，110 项运行文件和 74 项公网文件校验一致，带版本的新资源与 /1、/1/、带跟踪参数的短链均已核对。旧试写脚本无版本和 ?v=3 都返回 404。线上访客 320×568 三个入口都到带作品编号的账号页，切换注册仍保留目标。Chrome 真实登录账号在 1200×707 点精选、360×740 点主页置顶和 /1 文末，均直接显示作品大厅《正好相反》详情，标题在首屏，无试写和遮挡弹窗。完整登录、注册、补绑和接笔在隔离库实测。线上未退出账号、注册、改动现有作品或提交文字。验收后与部署前备份双向比对作品、段落、评论、草稿、公开许可、精选、保留开篇和无用之物均无差异。数据库 quick_check 正常，外键异常 0。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

备份在 ~/wf-releases/wf-20261228-90c71e5/backup，site-before.tgz 含旧脚本，site-before.db 已核验。回退只还原此次文件并重载服务，勿覆盖在线库。下一版基线用该目录上一级的 110 项 manifest。第一期实际有人执笔，允许到详情不意味着可以代为接笔。原标签页或同浏览器同身份的旧文稿仅供本人取回，不自动传入新作品。
