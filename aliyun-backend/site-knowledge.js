const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_PAGE_TEXT_LENGTH = 5000;
const MAX_KNOWLEDGE_LENGTH = 36000;

const CORE_GUIDE = `
WF 网站功能与操作指南

通用规则
- 主站面向所有用户开放三大功能：流浪小说、流浪世界书和人生进度条，均可通过主页与全站顶部导航直接访问。
- AI 助手用于讲解网站功能与操作步骤，不代替用户登录、保存、删除、发布、领取奖励或查看私有数据。
- 涉及账号时，用户在流浪小说页面注册或登录；登录状态供主站各功能使用（从人生进度条或世界书跳转登录后会自动返回原页面）。
- 不向用户索要密码、验证码、DeepSeek 密钥或其他敏感信息。
- 页面功能发生变化时，应优先以“自动扫描的页面内容”为准；找不到明确依据时说明不确定，并引导用户查看当前页面的可见按钮。

主页（index.html）
- 主页主横幅的三个入口按钮与全站顶部导航均可直接前往流浪小说、流浪世界书和人生进度条。
- 点击首页顶部导航的“下载安卓版”可直接下载最新版 Android APK。

流浪小说（wf.html）
- 用户先注册或登录，再进入项目大厅。
- “继续写作”显示正在执笔的作品和已保存的开篇草稿。
- 新建项目有两种模式：“手写标题与开头”由用户填写标题和开头；“AI 生成”由用户填写创作要求，AI 自动生成标题和开头，用户确认后创建。
- 开篇和当前执笔者的续写草稿会自动同步到账号，可在网页端和安卓端恢复；网络不可用时先保存在本机，恢复联网后继续同步。
- 网页端接力续写以已发表的段落作为上文：桌面左侧选段只读参考、右侧编辑；手机可展开或收起上文。若小说已绑定世界书，参考区可切换查看世界书正典并实时高亮当前草稿命中的词条。切换参考段不会修改已发表正文。
- 正式创建项目或提交续写后，对应草稿会自动清除。只有当前执笔者能同步该项目的续写草稿。
- “创作者社区”精简为发现创作者、追更与动态、我的主页三个视图。名片可填写显示名、简介和最多 8 项擅长方向，并展示累计有效字数、连更天数、已佩戴称号与写作勋章墙。
- “写作勋章”系统基于作者全部已发布小说正文（开篇与续写）的不含空白有效字数（500 字至 50 万字共 9 档）与连续创作天数（3 天至 365 天共 7 档）解锁里程碑称号，自动追溯历史已发布正文；每个档位永久只能解锁一次，删除段落会重算当前字数但不会重复刷奖。已解锁称号可在流浪小说页顶部“写作勋章”或“我的主页”随时佩戴或卸下，佩戴后会在创作者名片与段落作者署名旁展示。
- 用户可搜索创作者、关注或取消关注他人，并从小说创建者、每段续写作者或社区动态进入创作者主页；不能关注自己。
- 每部非本人创建的小说都可在详情页追更或取消追更，并显示追更人数。自己创建的作品会进入创作工作台，无需重复追更。
- “追更与动态”集中显示已追更小说的最新正文摘要以及已关注创作者和追更作品的近期动态，可继续阅读或直接取消追更。追更不会加入创作团队，也不会获得续写权或正文修订权限。
- 原“作品回响”功能已下线移除；请直接在每段正文下方的段落评论区发表评论或回复。
- 绑定世界书的小说会在详情页顶部展示“世界观铭牌”（点击查看设定、正典修订历史、词条补充建议与同宇宙作品），协作室聚焦于创作团队管理。
- 正文段落中命中世界书词条的关键词会带微弱下划线，点击即可弹出词条与关系卡片；沉浸阅读支持在顶部工具栏按需开启词条标注。
- 每段下方直接显示最早两条一级评论，每条下面按发表时间从早到晚显示前两条回复，无需先展开评论。更多一级评论由段落按钮展开；每条评论的回复可以单独展开或收起，不影响其他评论。登录后可以评论或回复，也可以删除自己发布的评论；若该条已有回复，原文移除，他人的回复保留。
- 只有该段的原作者可以在“修订本段”中修改正文，填写修改说明后保存。“版本记录”可查看修改说明、编辑者、时间和修订前后的正文。段落评论与修订历史分开保存，修订不必选择或处理评论。
- 消息中心保留追更、段落评论、修订、续写、世界书正典修订、词条补充建议及执笔权超时释放等通知。
- 世界书只能由创建者挂载到自己创建的小说（支持 1 本世界书挂载多部同宇宙小说，存量小说也支持一次性补挂）。一旦任一关联小说出现其他作者的续写，该世界书即进入“正典防篡改保护”：不可删除或解绑，已有词条/总览不可删除，修改时必须填写修订说明并保留前后对比记录且通知续写作者；续写者可随时提交词条补充建议，由创建者一键采纳。
- 进入项目后可领取续写权。同一项目同一时间只有一名用户执笔；写完后提交续写并释放续写权，其他用户才能继续。若连续 24 小时未继续编辑或保存草稿，续写权会自动释放防死锁，未提交的草稿仍安全保存在账号中。
- 沉浸阅读不展示段落评论或回复；退出后在作品详情查看或参与讨论。
- 项目可进入沉浸阅读模式，并支持字号调整、显示作者标记、复制全文和导出 TXT。
- 项目创建者或管理员可按页面提供的权限完成项目；管理员还可管理用户、项目、消息、置顶状态、重新开放项目和释放异常占用的续写权。
- 创作通知中心用于查看站内通知。不要声称助手可以替用户发送、读取、标记或处理通知。

流浪世界书（worldbook.html）
- 未登录游客不开放站内内容；登录后可切换“我的世界书”和“全部世界书”，所有创建的世界书对全体已登录用户可见，不再区分私密与公开。手机可展开书架切换作品。点击“新建世界书”可建立作品，填写类型、气质、世界前提、核心冲突和世界规则。
- 在“全部世界书”可搜索并浏览全站创作者的世界书总览、设定条目、关系、关联的同宇宙小说及正典修订历史。
- 世界书包含人物、地点、阵营、时间线和规则五类条目。
- 用户可建立条目之间的关系，也可以把自己的世界书挂载到自己创建的多部流浪小说项目，并支持在世界书页一键“以此世界观开新小说”。
- 当关联小说已有他人续写时，世界书自动进入正典防篡改保护：允许新增词条与采纳续写者的词条补充建议，修改已有总览/词条/关系须填写修订说明并留痕通知续写者。
- “AI 生成设定”根据现有世界书和要求补充条目；“一致性检查”查找人物动机、时间线、地点、阵营或规则方面的矛盾与缺口。
- 在书名旁的“更多操作”中选择“导出设定 JSON”，可以下载自己的世界书设定。

人生进度条（life.html）
- 人生进度条公开面向所有注册用户，可从全站顶部导航或主页主横幅按钮直接进入；原 PACA 每日节律已升级为人生进度条，paca.html 会自动跳转到新页面。
- 三条轨道：主线（每位用户只有一条人生主线）、支线（可以有很多条，用来探索更广阔的世界）、日常（琐碎但重要的小事）。主线和支线是一棵任务树，节点分为三类：「长期目标」（无完成终点、不设目标积分、可不断在其下安排事情持续累计已获积分，可作为主线/支线顶层或嵌套在长期目标之下）、「阶段目标」（有终点与完成奖励积分，所有阻塞子项完成后可领取积分，下面不可嵌套长期目标）以及「具体事情」。点节点右侧的「＋安排事情」或「＋插入」可在上方、下方或里面加子项，也能套上层目标和上下移；长期目标下已完成的子项会自动折叠收纳。日常没有目标，也没有独立分区，只在每天的清单里出现。
- 每个阶段目标和每件具体事情都可以提前设定完成积分，积分按所属轨道分为主线积分、支线积分和日常积分；长期目标本身不设完成积分，始终展示子树累计已获得积分。
- 只有具体事情会进入每日清单：在主线、支线里添加的事情自动进入当天清单，当天没做完会顺延到第二天（清单里标着“已顺延 N 天（原 X月X日）”）；也可以在“今日清单”切换日期，点“添加事情”从主线、支线里选择或新建，勾选完成后立即获得对应轨道的积分。未来的日期只能安排，不能提前完成；切换日期或读取失败时只操作当前已确认的清单，可在当前日期重试。
- 网页端在清单顶部输入日常名称、积分，按回车或点“添加”，也可点“详细”填写备注，只在加入的这一天出现；设为“每天重复”就会每天自动进入清单。单次日常不自动顺延；查看今天时，如果昨天有未完成的单次日常，清单上方会提供可展开提示条（默认收起），支持单条或全部直接移到今天，也可点“今日不再提示”保留昨日记录。
- 网页端未完成的主线、支线手动排期项和单次日常均支持改期到今天及以后（每天重复项不改期，只能移出当天跳过）：在事项右侧点“•••”可一键推到明天（历史日为移到今天、未来日为推迟一天）或点“改期…”选择今天、明天、后天、下周一或自选日期；顺延项在行内直接提供“改期”按钮，且今天视图顶部有顺延整理条，可全部改到今天、全部推到明天、批量改期或确认后全部移出停止顺延。改期与昨日日常拉取后都会给出 5 秒“撤销”提示条，可恢复原计划日期。在事项右侧点“•••”也可编辑、移出或删除。已有完成记录的重复事项不能改成仅一次。
- 主线、支线的具体事情可以设为“可重复执行（按次计分）”，每次完成都会获得积分并计入上级目标：勾选“每天自动加入清单”会成为每日固定习惯，不勾选则可按需反复排入今日清单持续计分。
- 阶段目标在所有子项完成后会显示“领取积分”，点击后完成目标并获得目标积分；长期目标没有完成状态，也不会进入“可领取”。已完成的阶段目标或一次性事情可以撤销完成，积分随之收回。编辑时支持在符合层级规则的前提下将未完成的阶段目标与长期目标双向互转。
- 主线、每条支线和每个目标下显示的“已获得”积分，是它下面已完成的目标和事情实际拿到的积分总和（撤销完成会同步减少；每天重复的事情每完成一次算一次），不再显示完成百分比。
- 生命商店：三种积分与三类奖励一一对应、互不通用，主线积分只能兑换主线奖励，支线积分只能兑换支线奖励，日常积分只能兑换日常奖励。奖励可以设置兑换积分、库存（留空为不限）和上下架，兑换记录可以标记“已兑现”。
- 网页端每周一至周日可点日期切换，周入账与当日入账只统计取得的积分，不扣除兑换消费。清单可搜名称、备注或上级并筛选待办、完成和顺延，主支线可查找目标和可领取项。点钱包直达对应货架，可只看可兑换奖励。明细与兑换记录各在最近 60 笔内筛选。
- 今天的待办可点“专注”正计时，允许暂停或返回，计时仅保留在当前标签页，完成按事项设定发分，提示条里可撤销。网页与安卓端（v1.1.26 起）共享任务、清单和积分，网页新增的专注与筛选仅在网页端使用。

`.trim();

const ANDROID_GUIDE = `
安卓端功能
- 首页、功能页与底栏提供流浪小说、流浪世界书和人生进度条（v1.1.26 起已替代旧版 PACA，并与网站暗夜活字视觉风格统一）。
- 账号、草稿、世界书、写作勋章及人生进度条数据与网页端实时同步。
`.trim();

const WITHDRAWN_PAGES = new Set(['library.html', 'keeper.html', 'tavern-login.html']);
// 知识库只收录正式站点页面，避免把工作区根目录的临时 HTML 产物当成站点页面。
const SITE_PAGES = new Set(['index.html', 'wf.html', 'worldbook.html', 'life.html']);
const cachedKnowledge = new Map();
const KNOWLEDGE_STAT_TTL_MS = 10 * 1000;

function safeCodePoint(num, fallback) {
  return Number.isInteger(num) && num >= 0 && num <= 0x10ffff
    ? String.fromCodePoint(num)
    : fallback;
}

function decodeEntities(value) {
  const named = {
    amp: '&',
    apos: "'",
    gt: '>',
    lt: '<',
    nbsp: ' ',
    quot: '"',
  };
  return String(value || '')
    .replace(/&#(\d+);/g, (match, code) => safeCodePoint(Number.parseInt(code, 10), match))
    .replace(/&#x([0-9a-f]+);/gi, (match, code) => safeCodePoint(Number.parseInt(code, 16), match))
    .replace(/&([a-z]+);/gi, (match, name) => named[name.toLowerCase()] || match);
}

function normalizeText(value) {
  return decodeEntities(value)
    .replace(/\s+/g, ' ')
    .trim();
}

function tagText(value) {
  return normalizeText(String(value || '').replace(/<[^>]+>/g, ' '));
}

function unique(values) {
  return Array.from(new Set(values.map(normalizeText).filter(Boolean)));
}

function extractMatches(html, pattern, mapper) {
  const values = [];
  let match;
  while ((match = pattern.exec(html)) !== null) {
    const value = mapper(match);
    if (value) values.push(value);
  }
  return values;
}

function extractPage(filePath, fileName) {
  const html = fs.readFileSync(filePath, 'utf8');
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, ' ');
  const titleMatch = withoutComments.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? tagText(titleMatch[1]) : fileName;
  const stripped = withoutComments.replace(
    /<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi,
    ' '
  );
  const headings = extractMatches(
    stripped,
    /<(h[1-4]|legend)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (match) => tagText(match[2])
  );
  const controls = extractMatches(
    stripped,
    /<(button|a|label|option)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (match) => tagText(match[2])
  );
  const inputHints = extractMatches(
    stripped,
    /\b(?:placeholder|aria-label|title)=["']([^"']+)["']/gi,
    (match) => normalizeText(match[1])
  );
  const links = extractMatches(
    stripped,
    /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (match) => {
      const label = tagText(match[2]);
      return label ? `${label} -> ${normalizeText(match[1])}` : '';
    }
  );
  const visibleText = tagText(stripped);

  const sections = [
    `页面：${title}（${fileName}）`,
    headings.length ? `标题：${unique(headings).join('；')}` : '',
    controls.length ? `按钮与选项：${unique(controls).join('；')}` : '',
    inputHints.length ? `输入提示：${unique(inputHints).join('；')}` : '',
    links.length ? `页面链接：${unique(links).join('；')}` : '',
    visibleText ? `页面可见内容：${visibleText}` : '',
  ].filter(Boolean);

  return {
    title,
    text: sections.join('\n').slice(0, MAX_PAGE_TEXT_LENGTH),
  };
}

function listHtmlFiles(siteRoot) {
  // 站点根目录只收录正式站点页面，避免把工作区根目录的临时 HTML 产物当成站点页面；
  // 其他目录（如测试夹具目录）仍按通用规则扫描全部 HTML。
  const isSiteRoot = path.basename(siteRoot) === path.basename(path.resolve(__dirname, '..'));
  return fs
    .readdirSync(siteRoot, { withFileTypes: true })
    .filter((entry) =>
      entry.isFile() &&
      !entry.name.startsWith('.') &&
      !WITHDRAWN_PAGES.has(entry.name.toLowerCase()) &&
      (!isSiteRoot || SITE_PAGES.has(entry.name.toLowerCase())) &&
      entry.name.toLowerCase().endsWith('.html')
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

function getSiteKnowledge(
  siteRoot = path.resolve(__dirname, '..'),
  { android = false, forceRefresh = false, statTtlMs = 0 } = {}
) {
  const root = path.resolve(siteRoot);
  const cacheKey = `${root}\0${android ? '1' : '0'}`;
  const now = Date.now();
  const cached = cachedKnowledge.get(cacheKey);
  if (!forceRefresh && statTtlMs > 0 && cached && now - cached.checkedAt < statTtlMs) {
    return cached.value;
  }

  const files = listHtmlFiles(root);
  const signatureParts = files.map((fileName) => {
    const stat = fs.statSync(path.join(root, fileName));
    return `${fileName}:${stat.size}:${stat.mtimeMs}`;
  });
  const signature = signatureParts.join('|');

  if (cached && cached.signature === signature) {
    cached.checkedAt = now;
    return cached.value;
  }
  const guide = android ? `${CORE_GUIDE}\n\n${ANDROID_GUIDE}` : CORE_GUIDE;

  const pageTitles = {};
  const pages = files.map((fileName) => {
    const extracted = extractPage(path.join(root, fileName), fileName);
    pageTitles[fileName.toLowerCase()] = extracted.title;
    return {
      fileName,
      text: extracted.text,
    };
  });
  const version = crypto
    .createHash('sha256')
    .update(`${guide}\n${signature}`)
    .digest('hex')
    .slice(0, 16);
  const text = [
    guide,
    '自动扫描的当前页面内容',
    ...pages.map((page) => page.text),
  ].join('\n\n').slice(0, MAX_KNOWLEDGE_LENGTH);

  const value = {
    version,
    text,
    pages: pages.map((page) => page.fileName),
    pageTitles,
    pageCount: pages.length,
  };
  cachedKnowledge.set(cacheKey, { root, signature, checkedAt: now, value });
  return value;
}

function resolveKnownPage(knowledge, rawPath) {
  const clean = String(rawPath || '/')
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, '')
    .split(/[?#]/)[0]
    .trim();
  const baseName = (clean === '' || clean === '/')
    ? 'index.html'
    : clean.replace(/^\/+/, '').toLowerCase();
  const titles = knowledge?.pageTitles || {};
  if (Object.prototype.hasOwnProperty.call(titles, baseName)) {
    return {
      path: `/${baseName}`,
      title: titles[baseName] || baseName,
    };
  }
  return {
    path: '/',
    title: titles['index.html'] || '流浪地',
  };
}

module.exports = {
  CORE_GUIDE,
  getSiteKnowledge,
  resolveKnownPage,
  decodeEntities,
};
