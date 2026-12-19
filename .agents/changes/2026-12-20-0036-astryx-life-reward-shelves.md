---
timestamp: "2026-12-20 00:36:11 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "d71d4dc"
summary: "对齐三轨奖励的新增与兑换，聚焦新建奖励，避免刷新、售罄或删除后丢失焦点"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "life.css"
  - "life.html"
  - "life.js"
  - "scripts/smoke-test.js"
  - "scripts/test-life-ui.js"
---

# 对齐三轨奖励的新增与兑换，聚焦新建奖励，避免刷新、售罄或删除后丢失焦点

## 1. 变更背景与目标 (Why)

原有三轨货架每列高度各异，兑换与编辑、删除相邻。说明和进度有无不同导致首行兑换差 39px。980px 电脑只展示一条轨道，手机新增在货架底。参考 Meta Astryx [Card](https://github.com/meta/astryx/blob/main/docs/specs/components/Card/Card.spec.md) 的内容与操作布局、[Table Filter](https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/table-filter/page.tsx) 的列表组织，保留 WF 三条轨道的颜色、独立积分与原生按钮。

## 2. 核心改动定位 (Where & What)

- `life.html` 的 `.shop-panel`、`.shop-tools` 标明筛选范围。`life.css` 以容器宽度编排 `.shelves`，宽屏跨列 subgrid 对齐卡片和底部按钮，中屏双列，窄屏单列。筛选单轨后宽屏变为横向对照行。`.reward-info` 显式宽度防 WebKit 用标题的固有长度挤占分值。保留 44px 点击区域。
- `life.js` 的 `renderReward/renderShop` 把新增放入货架标题，长说明用 details，删除只从编辑框内发起并二次确认。`rewardAvailable` 统一计数、筛选与兑换可用条件。`loadShop/submitRewardForm` 仅在仍位于提交入口且筛选未变时显露新建奖励，若只看可兑换会隐藏新奖励，取消该条件并提示。`shopControl/closeModal/confirmDialog` 保留原奖励、售罄卡片与新增按钮焦点。
- `aliyun-backend/site-knowledge.js` 和 `aliyun-backend/ai-provider.js` 更新网页操作说明。`scripts/test-life-ui.js` 补充创建、筛选、售罄、取消与删除后回读，`scripts/smoke-test.js` 更新缓存检查。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `life.html` 引用 `life.css?v=34` 和 `life.js?v=37`。沿用 `GET /wf/api/life/shop`、奖励创建返回的 id、`ifVersion` 乐观锁和 `requestKey` 防重。无接口、数据库、状态键、Cookie、环境或 Android 变化。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、`scripts/test-{site-ui,continuation-ui,collaboration-room,relay-reference,life-ui,practice-ui}.js` 各脚本通过。
- 隔离 SQLite 上 Chrome 与 WebKit 各 21 组常规、9 组压力、6 组空货架暗色动效。范围 320–1920px，覆盖 120 字符标题、近 2000 字说明、七位数价格和长余额。验证横向、分值与标题边界、同行 CTA、筛选和触控。1280×800 兑换按钮首排 y 从 456/429/417 到 431/431/431，高 30 到 44。980×680 首屏完整兑换操作由 2 到 6。
- 验证售罄焦点与备注、只看可兑换时跨轨创建、延迟回读期间换筛选或返回清单、编辑冲突保留输入、拒绝旧库存版本、丢失响应重试仅扣一次、删除后回读。
- **线上部署状态**  `deployed-aliyun`，网站代码 `b1ad0996fd` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r37-b1ad0996.9Gaier2i`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 7 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`life.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留独立轨道余额和用户筛选。仅在当前新建奖励会被隐藏且用户没有继续操作时显露，迟到响应不能抢回焦点。
- 本轮未调整商店记录的 60 笔上限。仅过滤最近 60 笔会漏掉更早的其他轨道明细，需独立验证历史查询。
