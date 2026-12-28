---
timestamp: "2026-12-28 17:13:31 +08:00"
scope: "fullstack"
deploy_status: "committed-local"
base_commit: "c4e619d"
summary: "私稿支持携带版本的完整备份、导入副本和跨章查找"
files_changed:
  - "aliyun-backend/ai-provider.js"
  - "aliyun-backend/site-knowledge.js"
  - "home.html"
  - "hub.js"
  - "scripts/comma-preview.js"
  - "scripts/test-studio-ui.js"
  - "scripts/test-writing-guide.js"
  - "studio-archive.js"
  - "studio.css"
  - "studio.html"
  - "studio.js"
---

# 私稿支持携带版本的完整备份、导入副本和跨章查找

## 1. 变更背景与目标 (Why)

纲领要求长稿能找回初稿、停笔位置和素材。原 TXT 仅供阅读，现保留两个 TXT 选项，增加本机完整备份和跨章查找。只向当前登录者显示不带书名的「接着写」。

## 2. 核心改动定位 (Where & What)

- studio-archive.js 的 pick / snapshots / backup / unpack 使用同一份章节、选区、素材白名单。
- studio.html / studio.css / studio.js 增加 #exportArchive、#importReview、#chapterQuery。readArchive 一致读取本稿，appendArchive 以全新 ID 原子写入作品、索引、各历史版本，findInBook 分批列出正文和章名并跳转。
- home.html / hub.js 读取当前账号末次访问标识。scripts/comma-preview.js 添加静态模块，site-knowledge.js 与 ai-provider.js 同步使用说明及本机隐私边界。

## 3. 契约与联动影响 (Contracts & Side Effects)

studio.css 和 studio.js 使用 ?v=2，新增 studio-archive.js?v=1，hub.js?v=3。复用 wf_studio_v1 三个仓库和原有按身份隔离的目录、末次访问键。新增可选选区方向，旧稿仍可读。WanderingFiction/1 备份和 UTF-8 TXT 导入限制为 64 MB。无新增服务端数据、上传或 AI 读取。

## 4. 验证与发布状态 (Verification & Deploy)

npm run check、npm test、npm run test:ui 全部通过。scripts/test-studio-ui.js 使用隔离 Chrome，覆盖 320/1280、105000 字跨章查找、反向选区、素材与初稿导入恢复、取消、重复确认、损坏文件、账号切换、并发冲突和离线存稿。测试服务断言无私稿网络请求。提交并推送 main，committed-local，未部署阿里云，未操作线上账号。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

备份为未加密文件，不可将业务 ID、账号、目录缓存等写入导出。恢复旧版必须继续使用新稿身份，不得原地覆盖来源。不可自动同步私稿。已打开页面断网可保存，刷新仍需要确认身份。
