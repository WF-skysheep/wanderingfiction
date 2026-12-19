---
timestamp: "2026-12-20 00:10:33 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "1b80bd4"
summary: "练笔商城按分类展示，按余额提示差额，保留原商品焦点并避免重复扣款操作"
files_changed:
  - "aliyun-backend/site-knowledge.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-practice-ui.js"
---

# 练笔商城按分类展示，按余额提示差额，保留原商品焦点并避免重复扣款操作

## 1. 变更背景与目标 (Why)

旧商城将账户与四类商品纵向堆叠，窄屏要翻多页才能找到置顶，商品行底部错位且墨滴不足时点击才有反馈。参照 Meta Astryx 的 [Product Gallery](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/product-gallery/page.tsx) 与 [Settings Sidebar](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/settings-sidebar/page.tsx) 的自适应商品网格和分类导航，用 WF 原生控件与令牌实现，无外部运行时。

## 2. 核心改动定位 (Where & What)

- `practice.html` 的 `#panel-store` 分为 `.store-directory`、`#storeMenu` 与 `.store-catalog`。`practice.css` 在 980px 起使用侧栏，窄屏四等分，短横屏压缩账户。商品按容器宽度展示 1 至 3 列，`.perk-actions` 同行底对齐，触控至少 44px。
- `practice.js` 的 `bindStoreMenu/selectStoreTab` 独立控制方向键、Home/End、换向及小屏定位。`renderStore` 仅渲染当前分类，保持焦点，监听顶栏主题变更。`purchaseButton/accessoryActions` 统一可用状态、余额差额与读屏名称。`writeStore/loadStore` 串行处理购买回读、佩戴与助力，操作时锁选择器，旧账号回包无效，刷新失败隐藏过时目录并提供重试。
- `scripts/test-practice-ui.js` 补充取消、焦点、加载中选分类回归。`scripts/smoke-test.js` 校验缓存。`aliyun-backend/site-knowledge.js` 同步分类、扣款确认和余额反馈。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `practice.html` 入口 `practice.css?v=15`、`practice.js?v=12`。保留 `#store`、`#ledger` 等锚点。使用既有 `GET /wf/api/ink/store`、`POST /wf/api/ink/perks/unlock`、`POST /wf/api/ink/perks/equip` 和 `POST /wf/api/projects/:id/boost`。本轮不改路由、价格、校验、数据库、Cookie、存储键、Android 和 APK。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、`node scripts/test-{practice-ui,site-ui,continuation-ui,collaboration-room,relay-reference,life-ui}.js` 各脚本通过。
- 隔离 SQLite + Chrome、WebKit 各 21 组 320–1920px，另测 9 组临界宽度、8 组长用户名与八位数余额、深色及普通动效。四类切换共用一次读取，无横溢，卡片按钮同排底边一致。1280×800 首屏完整主题由 4 到 6，390×844 主题页高度从 5002 到 1733px，首个操作纵坐标从 786 到 577px。
- 两浏览器验证初次失败重试、无作品、无余额、转屏方向键、从流水返回、主题状态同步、确认取消与付款后原位、阻塞购买后换分类、佩戴卸下、回读失败后重试。确认前后切换作品及连续操作只对选中作品扣一次，1000 墨滴依次扣 80、120、80 后读取账户为 720，总消费 280。
- **线上部署状态**  `deployed-aliyun`，网站代码 `3f7dd64be3` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r35-3f7dd64b.oKA3IijB`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 6 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`practice.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 不要在购买时重建整个面板或无条件把焦点拉回前一件商品。扣款只能由用户确认发起，读取失败时仅重试 GET。
- 仍沿用旧接口默认最近 20 部连载与可选 `projectId`。商城找更早作品的入口尚待核查。线上无可用登录时只记录访客验证，登录后状态使用隔离环境验证。
