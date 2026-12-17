---
timestamp: "2026-12-17 22:31:32 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "ee0bda5"
summary: "原页刷新回到清单日期、目标或复盘和商店筛选，首页新进入仍打开今天"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.html"
  - "life.js"
  - "scripts/test-life-ui.js"
---

# 原页刷新回到清单日期、目标或复盘和商店筛选，首页新进入仍打开今天

## 1. 变更背景与目标 (Why)

快加草稿可恢复后，原页刷新仍回到今天，容易误以为明天的输入或目标下的事项丢失。复盘和商店的页面选择也要反复重选。

## 2. 核心改动定位 (Where & What)

- `life.js` 的 `rememberView` 与 `restoreView` 按当前历史条目记录日期、分区、目标 ID、手机目录或详情与复盘、商店的筛选，在登录和邮箱检查完成后、首个业务请求之前恢复。`renderGoals` 对失效的目标回退到手机目录。
- `scripts/test-life-ui.js` 分开测试浏览器原页刷新与普通新进入，防止同网址 iframe 导航混用旧状态。`aliyun-backend/site-knowledge.js`、`ai-provider.js` 补充刷新说明。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html` 使用 `life.js?v=28`。浏览器 `history.state.wfLife` 仅存账号标识和视图选择。保留其他 history.state 属性，无标题、草稿正文、密码或金额，不改 URL、不增加历史步数。原页刷新按日期白名单与账号核对，常规新进入仍选今天，历史不可访问时降级。
- 沿用快加 `sessionStorage` 分账号的日期或目标键。午夜后无草稿的旧今天跟随换日，有输入的日期保留。不会自动提交表单、执行兑换或重新打开弹窗。无新增接口或表结构变更。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 `scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 五组独立 Chrome 测试通过。
- 360/1280px 回归刷新明天时只读取一次对应日期。恢复目标输入与 0 分、手机目标详情和目录、7 天按月复盘及轨道、商店筛选，URL 和历史长度不变，未发送 POST。另以临时账号检查目标已被另一端删除、换账号、跨午夜有无输入、异常日期及历史访问受限。
- `deployed-aliyun`，代码 `ec90e70` 先推送 GitHub main，再核对并发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-site.EaB2nTV0`。后端发布前完成 SQLite 在线备份与 quick_check，重载 API 并确认服务健康。公网页面及带版本的资源逐字节核对通过，站点与 API 健康、邮箱绑定配置、助手状态正常。
- 正式站真实账号选复盘、近 7 天、支线、按月，原页刷新后四项仍为选中。切到生命商店筛选日常和只看可兑换，刷新后均保留。从首页重新进入则回到今日清单，快加空白。只检验筛选，没有新增、勾选或兑换真实数据，跨日期和账号场景在隔离库验证。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 读历史前必须先确认当前用户与绑定状态。不要把个人输入写到 URL 或历史。注意同 URL 导航有机会复用 history.state，应区分 navigate、reload 与真正返回。
