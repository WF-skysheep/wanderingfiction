# WanderingFiction

[WF 品牌构建路径 · v1.0](./docs/brand/wf-roadmap-v1.md) · [品牌纲领 · 讨论稿 v0.1](./docs/brand/wf-charter-v0.1.md) · [纲领 PDF 阅读版](./output/pdf/wf-charter-v0.1.pdf)

[视觉共识 · v1.2](./docs/brand/wf-visual-principles-v1.md) · [原版红逗号 · 品牌识别](./docs/brand/marks/wf-comma.svg) · [WF 书页圆印 · 正式署名](./docs/brand/marks/wf-book-seal.svg)

两枚标识独立使用。[《两碗饭》书封与名片](./docs/brand/examples/book-and-card.jpg) · [书内出品页](./docs/brand/examples/colophon.jpg)

排版档案 · [红逗号与街头大字 · 四页印样](./output/pdf/type-specimens-v0.4.pdf) · [交互总览 · 下载后打开](./output/html/wf-comma-in-print-v0.4.html)

WF 以流浪小说为核心，给每个人留下用自己的方式理解和使用 WF 的空间。

## 编辑精选与站内主页

编辑精选、站内主页和书房分别使用根目录的 `index.html`、`home.html`、`study.html`。双击「打开整站预览.command」或运行 `node scripts/comma-preview.js 48726` 可用隔离的本机数据检查相同页面。

- [编辑精选](http://127.0.0.1:48726/) 可以翻篇。点图文直接公开阅读。第一期活动点「前往续写」，访客登录或注册后自动进入对应作品，主动接笔后才开始计时。
- 每周一北京时间零时切换栏目。管理员在精选作品的公开阅读页末尾点「本周栏目选稿」，可指定连载开篇或搭配上一笔结尾的续写。未指定开篇时自动轮换已有精选。「等待很久的故事」只从其他可接笔、全文公开、至少七天没有新正文的精选作品中取最久的一本。缺稿时隐藏，撤回授权后重新读取即失效。小红书活动入口维持原位置。
- [站内主页](http://127.0.0.1:48726/home.html) 首区为「流浪小说」，直接打开作品大厅。「创作」包括独自写作、练笔工坊、灵感笔记。「生活」包括人生进度条、私人日记、无用之物。活动与新近故事直接打开作品。
- [作品大厅](http://127.0.0.1:48726/wf.html) 统一找书和写新开篇的入口。访客可以查找并阅读获准公开的作品，登录后进入包含全部站内作品的大厅。旧书架地址自动前往大厅，已分享的正文链接仍可直接打开。
- 登录后点作品署名或「账号 → 个人资料 → 我的作者主页」查看作者的正文摘句和合写作品。点完结作品的「创作历程」可回到每一笔。书房「档案 → 共同完成的故事」只收录本人和其他作者都发表过正文的完结作品。
- **灵感笔记** 从主页直接新记一条，可按分类、标题和正文找旧笔记，点「写成新稿」复制为独立小说。登录后新建的笔记和小说随账号跨设备同步，完整备份含笔记分类和各章备忘。
- **独自写作** 登录同一账号后，可在不同设备续写最近编辑的小说。点「章节」管理目录、跨章查找和填写本章停笔备忘。点「灵感」可摘录选区、将笔记插到光标处或收入素材，原笔记保留。主动选择「发起接力」后，核对选段并复制到开篇编辑器，由本人粘贴和确认发表。
- [书房](http://127.0.0.1:48726/study.html) 在写、读过、收藏。访客和登录账号各自保留本机数据，会员可在「在写」同时找回私稿、开篇、续写和练笔。右侧展示今日进度和档案。
- [切换示例角色](http://127.0.0.1:48726/__preview) 可选白榆查看已有稿件和接力消息。不要输入线上密码或真实私人内容。工作区仅监听回环地址，示例数据库、邮件、AI、会话及本机存储均独立于生产站。示例账号供本机预览共用。

原始故事文本、授权摄影及 APK 放在此工作树忽略的 work/comma-preview/ 下，不写入仓库。预览只读取公开接口允许的选段，未配置媒体时仍可阅读文字。

## 技术概览

静态前端页面 + 阿里云 Node/SQLite 后端。

## 项目结构

- `index.html` 编辑精选封面
- `home.html` 站内主页
- `study.html` 书房与个人档案
- `shelf.html` 免登录阅读与大厅访客视图
- `things.html` 无用之物公开征集与私人草稿
- `studio.html` 独自写作与灵感笔记，以及旧版本机日记，登录后新建私稿和笔记随账号同步，访客稿和旧日记仍在本机。旧私稿、笔记可在原浏览器点「排版与导出 → 存到账号」。账号保留最近 10 个版本，单份稿件同步请求上限为 4 MiB，超过时本机保存并提示。断网时本机排队，重新联网后在写作页重试，冲突可另存副本。
- `journal.html` 私人日记，登录后按北京时间每天一篇，随账号跨设备保存。支持补写、修改、版本恢复、导出与删除。用户可预览并确认导入当前账号的本机旧日记，原稿不变。
- `practice.html` 练笔工坊
- `wf.html` / `wf.css` / `wf.js`：流浪小说协作页面及独立样式、脚本
- `worldbook.html` / `worldbook.css` / `worldbook.js`：已下线的历史世界书本人只读归档与导出页（仅直达或个人主页条件入口访问，不在主站导航展示）
- `life.html` / `life.css` / `life.js`：人生进度条（可任意位置插入目标与套上层目标的主线/支线任务树、添加的事情自动进当天清单并顺延、每条线按已完成的目标和事情累计积分、只在每日清单里出现的日常、三种积分与生命商店）；`paca.html` 仅保留跳转
- `site-config.js`：全站统一的 API 域名发现与容错回退配置
- `site-ui.css` / `site-writing.css`：全站共享界面规格、移动端触控尺寸与写作页样式
- `site-assistant.js` / `site-assistant.css`：全站统一的 AI 使用助手
- `site-notices.js`：站内未读通知提示弹窗
- `android-app/`：正式站点的原生 Android 客户端工程（流浪小说、人生进度条、接力广场、普通用户强制绑定邮箱（管理员免绑）、管理中心、账号与历史世界书只读归档）
- `aliyun-backend/`：Express + SQLite API 服务（`wf-app.js` 领域服务 + `routes/` 模块化路由）
- `aliyun-backend/deploy/`：PM2 与 Nginx 部署模板
- `.agents/`：Agent 协作规则、变更交接索引与必用技能（`agent-change-log`）

## 后端快速启动

```bash
npm install
cp aliyun-backend/.env.example aliyun-backend/.env
npm run aliyun:migrate
npm run aliyun:dev
```

默认监听：`http://127.0.0.1:8788`

## 环境变量

常用配置在 `aliyun-backend/.env.example`：

- `PORT`：后端端口，默认 `8788`
- `WF_DB_PATH`：SQLite 数据库路径
- `CORS_ORIGIN` / `WF_CORS_ORIGIN`：允许的前端域名，多个值用逗号分隔
- `WF_COOKIE_SAMESITE` / `WF_COOKIE_SECURE`：登录 Cookie 策略
- `WF_ADMIN_USERNAME`：首次注册后成为管理员的用户名
- `WF_AI_PROVIDER`：`mock` / `deepseek` / `openai`
- `DEEPSEEK_API_KEY`：DeepSeek Key，用于 AI 开头、世界书助手、旧版 PACA 报告、全站使用助手和城市介绍
- `OPENAI_API_KEY`：OpenAI Key，可选

## 生产部署

### PM2

```bash
mkdir -p aliyun-backend/logs
pm2 start aliyun-backend/deploy/pm2.config.cjs
pm2 save
```

### Nginx

参考 `aliyun-backend/deploy/nginx.conf.example`，建议将 `api.wanderingfiction.xyz` 反向代理到：

```text
http://127.0.0.1:8788
```

前端页面可继续作为静态文件部署到你的站点根目录。

## 全站 AI 助手

点顶栏右侧的对话气泡图标打开 AI 助手。助手无需登录即可提供功能说明和操作步骤，接口按 IP 限流。

后台会在每次问答前检查站点根目录中的 HTML 页面。页面文件的名称、大小或修改时间变化后，功能知识索引会自动重建，因此新增页面、按钮、表单和可见说明会随网站发布一起进入助手知识。关键业务流程同时维护在 `aliyun-backend/site-knowledge.js` 的核心指南中，复杂流程发生变化时应同步更新该指南。

## 创作流程

登录后在「作品大厅」原地筛选「全部作品」「等待接力」「我在追更」「我参与的」。旧的 #plaza、#activity、#works 书签仍能进入相应筛选。作品详情可直接续写或阅读。展开「更多」后，按权限和作品状态显示追更作品、创作团队、墨滴置顶、管理作品。作者可在详情的「公开阅读」中管理授权。

接力续写时，电脑左侧可选择上文段落，右侧写正文。手机默认收起上文，需要时可展开。开篇和续写可以填一条 160 字以内的留言。留言随账号草稿保存，发布后站内成员可见，不计入正文、公开阅读和写作字数。

别人接着你的段落写时，消息中心会收到「你的故事有了下文」。点「看看下文」定位对方写的段落。同一部作品的未读续写合为一条，后续普通更新保留直接接笔的位置。

历史世界书仅本人可读。曾关联世界书的小说在详情顶部保留「原世界书备注」。作者可通过「账号 → 个人资料」或 `worldbook.html` 查看、复制与导出 TXT/JSON。

作品详情保留开篇和每段续写各自的评论区，沉浸阅读不展示评论和回复。登录读者可以发表评论或回复。每段下方直接显示最早两条一级评论，每条下面按发表时间从早到晚显示前两条回复，无需先展开评论。更多一级评论由段落按钮展开；每条评论的回复可以单独展开或收起，不影响其他评论。发布者可以删除自己的评论或回复；如果已有后续回复，保留讨论串而不展示已删原文。只有该段原作者可以修订正文；版本记录保留初稿和历次修订，修订不会关闭或删除段落讨论。

主站、API 与 `www` 跳转配置见 `aliyun-backend/deploy/wanderingfiction.production.nginx.conf`。部署时保留服务器上独立桌游的 Nginx include。

## 前端 API 地址

页面会按顺序读取：

1. `window.API_BASE_URL`
2. `window.WF_API_BASE`
3. `localStorage.API_BASE_URL`
4. `localStorage.WF_API_BASE`
5. `https://api.wanderingfiction.xyz`
6. 仅本地开发时回退 `http://127.0.0.1:8788`

临时切换 API：

```js
localStorage.setItem('API_BASE_URL', 'https://你的后端域名')
location.reload()
```

## 常用脚本

```bash
npm run dev
npm run aliyun:migrate
npm run aliyun:dev
npm run aliyun:start
npm run apk:build
npm run apk:deploy
npm run check
npm test
npm run test:ui
npm run test:android
npm run test:android:device
npm run test:all
```

`npm run test:all` 包括语法、后端、浏览器和 Android 单元测试、Lint 及设备测试包编译。实际运行 Android 界面测试需另行执行 `npm run test:android:device`，环境要求见 [Android 测试说明](android-app/README.md#自动化测试)。

## Android APK

Android 应用名为“流浪地”，应用 ID 为 `xyz.wanderingfiction.app`。默认采用与网站一致的暗夜活字（墨玉与朱砂）深色风格，并支持暗夜活字 / 日间纸色 / 青玉宣纸 / 古籍羊皮 / 松烟墨绿 / 靛蓝夜航共 6 套主题皮肤随账号跨设备同步。主要功能为流浪小说、练笔工坊与人生进度条（今日清单 / 目标 / 复盘 / 生命商店）三大入口，并同步墨滴权益商城（限定主题皮肤 / 限定练笔称号 / 作者名片装扮 / 作品限时置顶）、墨滴流水、AI 五维批改与改稿复评、一键转开篇、双称号并列与段落文房赠礼、接力广场（等你接力 / 全站新鲜接力流 / 追更与动态 / 写作勋章墙）、项目大厅搜索筛选与最近阅读、长篇十段分组导航、段落目录与本机阅读进度、通知未读分页与精准定位、草稿/商店冲突保护、普通用户强制绑定邮箱（管理员免绑）、主流邮箱唯一认证、账号找回与历史世界书只读归档，数据与网页端实时同步。正式版本以下载清单为准。

Android 1.1.32 起，管理员在「我的」或小说大厅可打开原生管理中心。运营概览、账号管理、反馈与申诉、作品与团队、评论审核、编辑精选、公告与群发和操作记录沿用网页端权限与数据。修订已发布的接力正文会保留原署名、修订历史和理由。详见 [Android 使用与发布说明](android-app/README.md)。

应用启动时最多每 6 小时自动读取一次 `downloads/android-release.json` 检查更新，并展示版本号、发布日期和更新说明；“我的”页面也可手动检查。每次发布必须同步更新 `android-app/version.properties` 和 `android-app/release-notes.json`，再运行构建与发布脚本。

正式签名文件仅保存在本机 `android-app/signing/`，不会提交到版本库。后续版本必须继续使用同一签名，才能覆盖安装。

最新版安装包：`https://wanderingfiction.xyz/downloads/WanderingFiction-latest.apk`

[V1.1.33 安装包](https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.33.apk)

[V1.1.32 历史版本](https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.32.apk)

[V1.1.31 历史版本](https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.31.apk)

V1.1.30 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.30.apk`

V1.1.29 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.29.apk`

V1.1.28 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.28.apk`

V1.1.27 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.27.apk`

V1.1.26 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.26.apk`

V1.1.25 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.25.apk`

V1.1.24 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.24.apk`

V1.1.23 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.23.apk`

V1.1.22 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.22.apk`

V1.1.21 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.21.apk`

V1.1.20 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.20.apk`

V1.1.19 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.19.apk`

V1.1.18 安装包：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.18.apk`

V1.1.17 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.17.apk`
