---
timestamp: "2026-12-19 22:20:48 +08:00"
scope: "fullstack"
deploy_status: "deployed-aliyun"
base_commit: "0c562e3"
summary: "练笔宽屏左右对照，手机一键读写切换且键盘避让，字数与提交按钮同步"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "practice.css"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-writing-guide.js"
---

# 练笔宽屏左右对照，手机一键读写切换且键盘避让，字数与提交按钮同步

## 1. 变更背景与目标 (Why)

1280×800 练笔原稿纵向堆叠，正文下半段和保存按钮落在首屏之外，窄屏回读原题需要拖动文稿。参考 Meta Astryx 的 editor 模板（https://github.com/meta/astryx/blob/main/packages/cli/assets/templates/pages/editor/page.tsx）按可用宽度安排阅读和编辑，沿用站内字体、主题和动效。

## 2. 核心改动定位 (Where & What)

- `practice.html` 的 `#workbench` 增加 `#jumpToDraft` 和 `#reviewPrompt`。`practice.css` 的 `practice-workspace` 容器在 52rem 起排左题右稿并粘住右栏，报告横跨两栏。`#draftEditor` 使用 16/17px 正文字体，触控按钮最小 44px。
- `practice.js` 的 `renderPromptSheet` 将训练要点与引文连续排列，奖励说明放在文末。`focusDraftEditor` 供续写和复评共用，`scrollToWorkbench` 返回题首。`fitDraftViewport` 仅在编辑聚焦时按可见视口修正键盘遮挡，不接管滚动或缩放。
- `updateCounter`、`updateSubmitButton`、`submitAttempt` 保持字数、批改、复评、保存状态同步，空稿和超长稿禁用送评，不影响独立的草稿保存、稿件核对和跨题保护。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `practice.css?v=13` 与 `practice.js?v=11` 同步 `scripts/smoke-test.js`。`aliyun-backend/site-knowledge.js` 的 `CORE_GUIDE` 及 `aliyun-backend/ai-provider.js` 网页助手指引同步，Android 不变。
- 正文 4000 字符总限和 100–1500 去空白有效字限制不变，归档稿奖励仍取服务器快照。无新增接口、数据库、本地存储或三方依赖。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 及 site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 均通过。`scripts/test-practice-ui.js` 加入手机跳转、旋转、键盘、选区、99/100/1500/1501 有效字、空稿和桌面报告回归。`scripts/test-writing-guide.js` 检查网页助手。
- Chrome、WebKit 使用本机隔离 SQLite 账号和测试评改。11 组 320–1440px 纸色减少动效与 6 组夜间正常动效，含 240px 横屏和只改变 visualViewport 的键盘模拟，选区保留、无横向溢出。1280×800 保存按钮从视口下方移到 y≈651–695，长文时右栏留在导航下。另测三模块长文案及管理身份 18 个尺寸。
- **线上部署状态**  `deployed-aliyun`，网站代码 `154b47f668` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r28-154b47f6.9arQQOqy`。
- 发布前核对文件版本，线上 SQLite 备份完成并通过 quick_check。PM2 重载后本机及公网健康通过。发布 7 个文件哈希一致，6 个入口地址与 22 个静态资源 URL 和提交一致。`practice.html` 旧 ETag 返回 200，新 ETag 返回 304。
- Chrome、WebKit 访客检查首页、小说、练笔、人生、世界书的手机及横屏，三页桌面 820–1920px，另测练笔回跳、注册与找回邮箱提示。无脚本和静态资源错误。没有可用的线上真实登录，登录后流程及实际发信未作线上验收。未动线上作品、评论或账户。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 题目加载中和失败时不得出现上一题的正文及跳转入口。保持 `data-tab-anchor` 和 `site-tabs.js` 题首旋转补偿。比例缩放和编辑以外的滚动不应被键盘适配接管。浏览器模拟键盘没有覆盖真机输入法。
