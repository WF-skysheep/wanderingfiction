---
timestamp: "2026-12-19 17:14:56 +08:00"
scope: "frontend"
deploy_status: "deployed-aliyun"
base_commit: "c8efc0a"
summary: "横屏收紧公共页头，扩大工具触控范围，修复仅改变窗口高度时的分区和题首偏移"
files_changed:
  - "index.html"
  - "life.html"
  - "practice.html"
  - "practice.js"
  - "scripts/smoke-test.js"
  - "scripts/test-practice-ui.js"
  - "scripts/test-relay-reference.js"
  - "scripts/test-site-ui.js"
  - "site-tabs.js"
  - "site-writing.css"
  - "wf.html"
  - "worldbook.html"
---

# 横屏收紧公共页头，扩大工具触控范围，修复仅改变窗口高度时的分区和题首偏移

## 1. 变更背景与目标 (Why)

上一轮真实登录发现 667×375 横屏页头占 94px，首项被挤到屏外；平板工具和品牌只有 40px。仅改变高度时，既有分区脚本遗漏横幅换行，清单起点可偏移 68px。缩短页头后，练笔题面也需要同步跟随。

## 2. 核心改动定位 (Where & What)

- `site-writing.css` 的 `.home-header`、`.home-brand`、`.home-nav` 和 `.home-tools` 使用 44px 触控下限、短横屏 54px 页头与容器查询。可用宽度不足时仍两行，首页继续使用三项主入口，无第二套导航。
- `site-tabs.js` 的 ResizeObserver 同时观察分区、上方页头、横幅和可选题面父级，检验文档坐标与宽度变化。`practice.html#workbench` 通过 `data-tab-anchor` 标记题首，移除 `practice.js` 中单独的 `keepPromptOnRotation`。
- `scripts/test-site-ui.js` 覆盖页头和复盘定位，`scripts/test-practice-ui.js` 保护窗口仅改变高度时的题首及档案起点。`scripts/smoke-test.js` 与 `scripts/test-relay-reference.js` 同步断言。

## 3. 契约与联动影响 (Contracts & Side Effects)

- `index.html`、`wf.html`、`worldbook.html`、`life.html`、`practice.html` 统一使用 `site-writing.css?v=20261219-nav1`；练笔与人生共用 `site-tabs.js?v=2`；练笔同步 `practice.js?v=4`。
- 页面入口、标签行为及 API、存储协议不变，无须改动 CORE_GUIDE。交易独立页头和跳转页未使用此样式，保持原样。

## 4. 验证与发布状态 (Verification & Deploy)

- `git diff --check`、`npm run check`、`npm test` 和站点、续写、协作、接力参考、人生、练笔六组浏览器测试全部通过。
- 本地 Chrome 与 WebKit 在上述五页各验证 22 组夜间、44 组纸色视口，检查单行、尺寸、边界及页面溢出。两引擎分别在普通和减少动效下测试 19 次尺寸变换、分区起点及向下阅读；清单和练笔分区起点误差均不超过 1px。题首单独测试无偏移。两页编辑中跨 7 种尺寸，输入、选区、焦点均保留，阅读中无程序拉回。
- **线上部署状态**  `deployed-aliyun`，网站代码 `043789a91f` 先提交并推送到 `origin/main`，再按文件清单发布到 `39.97.40.93:/var/www/wanderingfiction`。回滚备份 `/home/tianyang/backups/wf-ux19-r4-043789a9.GgBL6h3f`。
- 静态发布，未重启服务。10 个文件 SHA-256 与推送版本一致，五页缓存旧 ETag 返回 200，新 ETag 返回 304。公开回读 6 个页面地址、22 个资源 URL 与四项状态接口通过。
- 已登录 Chrome 在 667×375 页头实测 54px，首项勾选底边 404→364。721×400 导航同行。商店从分区起点切换 667×540、667×375、844×390、390×844 时标签和外层顶部均为 0。练笔打开待练题，稳定后转屏及只变高度，题面与导航间距 13–16px。未改动清单、积分、稿件或评论，未提交练笔，未使用实体手机。
- 单独观察到进入练笔题面后、滚动尚未稳定就立即切换宽度时曾未对齐，稳定后重测正常。复盘目标分布卡片在 390/320px 溢出 55/125px，需单独构造长标题数据检查。

## 5. 后续 Agent 注意事项 (Invariants & Gotchas)

- 只在原本位于分区起点或题首时跟随上方布局变动。只改内容高度且上方未变化时不校正；焦点在输入或有弹窗期间不能抢滚动。保留 1px 起点公差和原题面动效的 10px 公差。
- 不要只观察分区宽度。横竖屏测试同时覆盖 667×375 和 667×540 间仅改变高度，以及 720/721px 的临界位置。
