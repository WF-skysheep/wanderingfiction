# WanderingFiction

静态前端页面 + 阿里云 Node/SQLite 后端。

## 项目结构

- `index.html`：主页
- `wf.html`：流浪小说协作页面
- `library.html`：图书馆页面
- `worldbook.html`：世界观、角色关系与时间线工作台
- `paca.html`：每日计划、行动计时、复盘、奖励与 AI 报告
- `keeper.html`：无图片版极简扶正器，管理分类、物品、极简历史、统计和 JSON 备份
- `tavern-login.html`：AI 角色酒馆登录衔接页
- `site-ui.css`：全站共享的界面规格、移动端触控尺寸与低开销渲染规则
- `site-assistant.js` / `site-assistant.css`：全站统一的 AI 使用助手
- `site-flow.js` / `site-flow.css`：网站与安卓端共用的六功能路径提示与进度入口
- `android-app/`：正式站点的 Android APK 封装工程
- `aliyun-backend/`：Express + SQLite API 服务
- `aliyun-backend/deploy/`：PM2 与 Nginx 部署模板
- `www.wanderingfiction.xyz`：使用 WF 账号单点登录的 SillyTavern 工作区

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
- `DEEPSEEK_API_KEY`：DeepSeek Key，用于 AI 开头、世界书助手、PACA 报告、全站使用助手和城市介绍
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

七个主站页面共用右下角的 AI 助手。助手无需登录即可提供功能说明和操作步骤，接口按 IP 限流，不读取小说、世界书、PACA、极简扶正器档案、消息或密码等私有内容。

后台会在每次问答前检查站点根目录中的 HTML 页面。页面文件的名称、大小或修改时间变化后，功能知识索引会自动重建，因此新增页面、按钮、表单和可见说明会随网站发布一起进入助手知识。关键业务流程同时维护在 `aliyun-backend/site-knowledge.js` 的核心指南中，复杂流程发生变化时应同步更新该指南。

## 六功能路径

六个功能按一条轻量工作路径连接：图书馆（参考）→ 流浪世界书（设定）→ AI 角色酒馆（试演）→ 流浪小说（创作）→ PACA（行动）→ 极简扶正器（整理）。登录后，网站路径栏和安卓首页会读取同一份 `/wf/api/flow/summary` 进度汇总；世界书与小说、小说任务与 PACA 的已有关系会直接显示在当前作品提示中。

### SillyTavern

生产环境固定使用 SillyTavern `1.18.0`，安装在 `/var/www/sillytavern`，由 PM2 运行在仅本机可访问的 `127.0.0.1:8000`。用户数据保存在运行账号的全局数据目录中，不与应用代码混放。

```bash
mkdir -p /var/www/sillytavern
cd /var/www/sillytavern
npm init -y
npm install --omit=dev --ignore-scripts sillytavern@1.18.0 webpack@5.105.4
pm2 start /var/www/wanderingfiction/aliyun-backend/deploy/sillytavern.pm2.config.cjs
pm2 save
```

Nginx 配置参考 `aliyun-backend/deploy/sillytavern.nginx.conf.example`，当前主站、API 与酒馆的完整生产拓扑见 `aliyun-backend/deploy/wanderingfiction.production.nginx.conf`。`www.wanderingfiction.xyz` 通过 `/wf/api/auth/st-auth` 校验 WF 登录态，并将用户标识交给 SillyTavern；统一 AI 助手由 Nginx 注入，不修改 SillyTavern 安装目录。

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
```

## Android APK

Android 应用名为“流浪地”，应用 ID 为 `xyz.wanderingfiction.app`，当前版本为 `1.1.19`。应用已按移动端重新设计：首页、账号和六个功能模块采用原生界面，并与网站共用“参考 → 设定 → 试演 → 创作 → 行动 → 整理”的功能路径；仅 SillyTavern 在独立页面加载其自身的网页应用。

应用启动时最多每 6 小时自动读取一次 `downloads/android-release.json` 检查更新，并展示版本号、发布日期和更新说明；“我的”页面也可手动检查。每次发布必须同步更新 `android-app/version.properties` 和 `android-app/release-notes.json`，再运行构建与发布脚本。

正式签名文件仅保存在本机 `android-app/signing/`，不会提交到版本库。后续版本必须继续使用同一签名，才能覆盖安装。

最新版安装包：`https://wanderingfiction.xyz/downloads/WanderingFiction-latest.apk`

V1.1.18 安装包：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.18.apk`

V1.1.17 历史版本：`https://wanderingfiction.xyz/downloads/WanderingFiction-v1.1.17.apk`
