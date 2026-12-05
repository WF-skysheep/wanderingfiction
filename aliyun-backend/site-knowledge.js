const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_PAGE_TEXT_LENGTH = 5000;
const MAX_KNOWLEDGE_LENGTH = 36000;

const CORE_GUIDE = `
WF 网站功能与操作指南

通用规则
- 主站的创作入口是流浪小说和流浪世界书。PACA 可通过原有页面单独使用。
- AI 助手用于讲解网站功能与操作步骤，不代替用户登录、保存、删除、发布、领取奖励或查看私有数据。
- 涉及账号时，用户在流浪小说页面注册或登录；登录状态供主站各功能使用。
- 不向用户索要密码、验证码、DeepSeek 密钥或其他敏感信息。
- 页面功能发生变化时，应优先以“自动扫描的页面内容”为准；找不到明确依据时说明不确定，并引导用户查看当前页面的可见按钮。

主页（index.html）
- 点击“进入写作”打开流浪小说。顶部导航可前往流浪世界书。
- 点击首页顶部导航的“下载安卓版”可直接下载最新版 Android APK。

流浪小说（wf.html）
- 用户先注册或登录，再进入项目大厅。
- “继续写作”显示正在执笔的作品和已保存的开篇草稿。创作者社区和消息中心在“账户与协作”中。
- 新建项目有两种模式：“手写标题与开头”由用户填写标题和开头；“AI 生成”由用户填写创作要求，AI 自动生成标题和开头，用户确认后创建。
- 开篇和当前执笔者的续写草稿会自动同步到账号，可在网页端和安卓端恢复；网络不可用时先保存在本机，恢复联网后继续同步。
- 网页端接力续写以已发表的段落作为上文：桌面左侧选段只读参考、右侧编辑；手机可展开或收起上文。切换参考段不会修改已发表正文。
- 正式创建项目或提交续写后，对应草稿会自动清除。只有当前执笔者能同步该项目的续写草稿。
- “创作者社区”包含发现创作者、共创招募、关注动态、作品追更、我的名片和协作中心。名片可填写显示名、简介、最多 8 项擅长方向，以及欢迎合作、看项目而定或暂不合作三种状态。
- 用户可搜索创作者、关注或取消关注他人，并从小说创建者、每段续写作者或社区动态进入创作者主页；不能关注自己。
- 每部非本人创建的小说都可在详情页追更或取消追更，并显示追更人数。自己创建的作品会进入创作工作台，无需重复追更。
- “作品追更”集中显示已追更小说的最新正文摘要、连载状态、作者数和追更人数，可继续阅读或直接取消追更。追更不会加入创作团队，也不会获得续写权或正文修订权限。
- 每部小说正文下方都有“作品回响”。已登录用户可选择喜欢的亮点、想继续了解、联想到的灵感或建设性建议，围绕具体段落、人物或设定留下友善反馈。
- 用户可把他人的作品回响标记为“有帮助”或取消标记，但不能标记自己的回响。回响作者、作品创建者和管理员可删除回响。
- 作品创建者或管理员可以回应回响；回应会显示在原回响下方，并通知回响作者。
- 新作品回响会通知创作团队，被标为“有帮助”时会通知发布者。
- 创作者名片会统计已留下的回响和累计获得的“有帮助”数量，帮助社区识别积极、具体的反馈贡献。
- “共创招募”集中展示仍在连载且开放招募的小说，可按小说、创作者、招募说明或角色搜索。招募卡片显示所需角色、团队人数和正文进度。
- 未加入项目且没有待处理申请的创作者可从招募卡片直接选择角色、填写说明并提交申请；提交后显示“申请待处理”，接受后显示已在团队。也可从卡片查看小说或打开协作室。
- 关注动态包括新小说、招募、续写、正文修订和作品回响。协作室只有世界书和创作团队两个视图。
- 每段下方直接显示最早两条一级评论，每条下面按发表时间从早到晚显示前两条回复，无需先展开评论。更多一级评论由段落按钮展开；每条评论的回复可以单独展开或收起，不影响其他评论。登录后可以评论或回复，也可以删除自己发布的评论；若该条已有回复，原文移除，他人的回复保留。
- 只有该段的原作者可以在“修订本段”中修改正文，填写修改说明后保存。“版本记录”可查看修改说明、编辑者、时间和修订前后的正文。段落评论与修订历史分开保存，修订不必选择或处理评论。
- 项目创建者或管理员可在创作团队中开放招募，填写招募说明和最多 8 个角色；其他创作者可选择角色并提交加入申请。
- 开放招募后，项目会自动进入社区“共创招募”列表；关闭招募或完成项目后自动从列表移除。
- 项目创建者可从其他创作者的主页发出团队邀请。对方标记为“暂不合作”、项目已完成、团队已满或请求仍待处理时不能重复邀请。
- 加入申请由项目创建者或管理员接受或拒绝；团队邀请由受邀者接受或拒绝；请求发起者可在处理前撤回。
- 协作中心集中显示已加入的创作团队、待处理请求、自己发出的请求与历史记录。项目发起人默认是团队成员，团队最多 20 人。
- 团队身份用于协作与分工，不改变公开接力规则；移出团队也不会删除已有续写和署名。
- 消息中心保留团队邀请与申请、追更、回响、段落评论及修订等通知。
- 世界书关联小说后，会在该小说协作室内向其他创作者只读共享世界总览、设定条目和关系；世界书所有者仍在流浪世界书模块中编辑。
- 进入项目后可领取续写权。同一项目同一时间只有一名用户执笔；写完后提交续写并释放续写权，其他用户才能继续。
- 沉浸阅读不展示段落评论或回复；退出后在作品详情查看或参与讨论。
- 项目可进入沉浸阅读模式，并支持字号调整、显示作者标记、复制全文和导出 TXT。
- 项目创建者或管理员可按页面提供的权限完成项目；管理员还可管理用户、项目、消息、置顶状态、重新开放项目和释放异常占用的续写权。
- 创作通知中心用于查看站内通知。不要声称助手可以替用户发送、读取、标记或处理通知。

流浪世界书（worldbook.html）
- 访客默认进入公开书库，登录后默认打开“我的世界书”。手机可展开书架切换作品。点击“新建世界书”可建立作品，填写类型、气质、世界前提、核心冲突和世界规则。
- 打开“公开世界书”可搜索、只读浏览作者主动公开的总览、设定条目和关系，无需登录。作者可在自己世界书的“总览”中公开或撤回；公开不会改变作品协作室内已有的共享权限。
- 世界书包含人物、地点、阵营、时间线和规则五类条目。
- 用户可建立条目之间的关系，也可以关联自己创建的流浪小说项目。
- 关联小说的世界书会在对应小说协作室内共享给其他创作者阅读，编辑权限仍归世界书所有者。
- “AI 生成设定”根据现有世界书和要求补充条目；“一致性检查”查找人物动机、时间线、地点、阵营或规则方面的矛盾与缺口。
- 在书名旁的“更多操作”中选择“导出设定 JSON”，可以下载自己的世界书设定。

PACA（paca.html）
- PACA 分为 Plan、Action、Check、Award 四个阶段，并按日期存档。日期选择器可提前规划未来日期，也可回顾历史日期。
- Plan：为当天添加任务并设置计划分值；当天所有任务的计划总分必须恰好为 100 分。

- Action：选择任务开始计时，结束后停止计时；每个任务至少要有一次完成的计时记录，再按实际完成情况自主评分。实际得分不能高于该任务计划分值。
- Check：为每个任务填写完成评估、问题反思和改进计划。
- Award：分别设置 60、80、100 分三档奖励。当天实际总分达到档位后可领取对应奖励。
- 生成每日报告前，Plan、Action、Check、Award 四个阶段都必须完成，日期不能是未来日期，且不能有正在运行的计时器。
- 修改任务、评分、复盘或奖励后，旧报告会失效，需要重新生成。

`.trim();

const ANDROID_GUIDE = `
安卓端功能
- 功能页提供流浪小说、流浪世界书和 PACA。
`.trim();

const WITHDRAWN_PAGES = new Set(['library.html', 'keeper.html', 'tavern-login.html']);
const cachedKnowledge = new Map();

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
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)))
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
  const headings = extractMatches(
    withoutComments,
    /<(h[1-4]|legend)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (match) => tagText(match[2])
  );
  const controls = extractMatches(
    withoutComments,
    /<(button|a|label|option)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (match) => tagText(match[2])
  );
  const inputHints = extractMatches(
    withoutComments,
    /\b(?:placeholder|aria-label|title)=["']([^"']+)["']/gi,
    (match) => normalizeText(match[1])
  );
  const links = extractMatches(
    withoutComments,
    /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (match) => {
      const label = tagText(match[2]);
      return label ? `${label} -> ${normalizeText(match[1])}` : '';
    }
  );
  const visibleText = tagText(
    withoutComments
      .replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
  );

  const sections = [
    `页面：${title}（${fileName}）`,
    headings.length ? `标题：${unique(headings).join('；')}` : '',
    controls.length ? `按钮与选项：${unique(controls).join('；')}` : '',
    inputHints.length ? `输入提示：${unique(inputHints).join('；')}` : '',
    links.length ? `页面链接：${unique(links).join('；')}` : '',
    visibleText ? `页面可见内容：${visibleText}` : '',
  ].filter(Boolean);

  return sections.join('\n').slice(0, MAX_PAGE_TEXT_LENGTH);
}

function listHtmlFiles(siteRoot) {
  return fs
    .readdirSync(siteRoot, { withFileTypes: true })
    .filter((entry) =>
      entry.isFile() &&
      !entry.name.startsWith('.') &&
      !WITHDRAWN_PAGES.has(entry.name.toLowerCase()) &&
      entry.name.toLowerCase().endsWith('.html')
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

function getSiteKnowledge(siteRoot = path.resolve(__dirname, '..'), { android = false } = {}) {
  const root = path.resolve(siteRoot);
  const files = listHtmlFiles(root);
  const signatureParts = files.map((fileName) => {
    const stat = fs.statSync(path.join(root, fileName));
    return `${fileName}:${stat.size}:${stat.mtimeMs}`;
  });
  const signature = signatureParts.join('|');

  const cached = cachedKnowledge.get(android);
  if (cached && cached.root === root && cached.signature === signature) return cached.value;
  const guide = android ? `${CORE_GUIDE}\n\n${ANDROID_GUIDE}` : CORE_GUIDE;

  const pages = files.map((fileName) => ({
    fileName,
    text: extractPage(path.join(root, fileName), fileName),
  }));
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
    pageCount: pages.length,
  };
  cachedKnowledge.set(android, { root, signature, value });
  return value;
}

module.exports = {
  CORE_GUIDE,
  getSiteKnowledge,
};
