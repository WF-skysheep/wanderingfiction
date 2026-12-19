---
timestamp: "2026-12-19 19:26:13 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "3c209db"
summary: "全站助手长答从首行读，回看、重开及跨页同步保留位置，软键盘避让并改善横屏和多行输入"
files_changed:
  - "index.html"
  - "life.html"
  - "practice.html"
  - "scripts/test-site-ui.js"
  - "site-assistant.css"
  - "site-assistant.js"
  - "wf.html"
  - "worldbook.html"
---

# 全站助手长答从首行读，回看、重开及跨页同步保留位置，软键盘避让并改善横屏和多行输入

## 1. 变更背景与目标 (Why)

助手原先每条消息都会滚到底部，长答直接从结尾读起，临时收起或等新答复时回看也会跳走。部分手机仅在软键盘弹起时收缩可视视口，固定面板会盖住输入。

## 2. 核心改动定位 (Where & What)

- `site-assistant.js` 的 `readingView`、`positionConversation`、`renderConversation`、`submitQuestion`、`setOpen` 记录当前消息及视口内位置。新问题显示等待提示，长答先露首行，短答完整呈现，保留正在阅读的旧消息，关闭时仅在内存记录。对话区可用键盘聚焦。
- `fitPanel` 跟随未缩放的 `visualViewport` 尺寸和平移。打开时监听，关闭时移除。`resizeInput` 适配软键盘和换行，末尾输入跟随光标，中途修改不跳。
- `site-assistant.css` 的 `.wfai-panel` 与 `@container wfai` 按可读高度收紧标题及多行输入上限，横屏操作目标统一为 44px。`scripts/test-site-ui.js` 覆盖回看、延迟答复、收起重开和横屏编辑。

## 3. 契约与联动影响 (Contracts & Side Effects)

- 首页、流浪小说、练笔工坊、人生进度条和世界书同步 `site-assistant.js?v=reply2` 与 `site-assistant.css?v=20261219-reply2`。按钮入口、答复逻辑与业务流程未变，`CORE_GUIDE` 无需修改。
- `POST /wf/api/assistant/chat`、账号隔离、本机历史键、24 条记录上限、超时、停止及重试约定不变。没有后端、数据库、环境变量或 APK 改动。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test`、site-ui、continuation-ui、collaboration-room、relay-reference、life-ui、practice-ui 通过。site-ui 新用例在修改前失败，修后连续两轮通过。
- 隔离 Chromium 和 WebKit 下，320 宽 32 步长答原来首句在可视区上方 1114px，修后从顶部约 10px 展示。回看和重开分别在 293、372px 原位。正常和减少动效、访客与临时测试账号、关闭时返回长答、短答、14 组问答达到上限后裁剪旧记录与跨标签同步均验证。双页回看每次漂移不超过 1px。
- 跨五页 8 种宽高模拟键盘仅压缩或移动可视视口，含 144px 可用高度，控件留在可见范围。568×320 多行编辑时消息区 75→164px。两引擎多行输入与修改前文通过。
- **线上部署状态**  `deployed-aliyun`，网站代码 `71761ed1a1` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r17-71761ed1.3wkIYHch`。
- 阿里云 9 个文件逐个校验 SHA256，5 页旧 ETag 返回 200、新 ETag 返回 304，6 个访问地址、22 个资源 URL 和后端健康检查通过。只更新静态文件。
- Chromium 和 WebKit 线上匿名访问五页，各测 320×568、667×375、390×844，共 30 组。对话框控件至少 44px，输入 16px，多行末尾可见，关闭还焦，重开保留本次输入，清空本次临时输入后 Esc 返回。邮箱提醒与练笔登录回跳也通过，页面异常、资源失败和写请求均为 0。原真实登录不可用，未验收线上登录历史、实际问答发送与真机键盘。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 保留账号变动和清空时丢弃晚到回复的逻辑。位置只对当前页面、同一账号生效，旧消息被从历史清除后无法定位。
- 可视视口为隔离模拟，仍需真机软键盘复核。线上不发送测试问题或清空历史。
