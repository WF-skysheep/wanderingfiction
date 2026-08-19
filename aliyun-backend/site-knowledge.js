const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_PAGE_TEXT_LENGTH = 5000;
const MAX_KNOWLEDGE_LENGTH = 36000;

const CORE_GUIDE = `
WF 网站功能与操作指南

通用规则
- 网站目前包含主页、流浪小说、图书馆、流浪世界书、PACA、极简扶正器和 AI 角色酒馆入口。
- AI 助手用于讲解网站功能与操作步骤，不代替用户登录、保存、删除、发布、领取奖励或查看私有数据。
- 涉及账号时，用户在流浪小说页面注册或登录；登录状态供主站各功能使用。
- 不向用户索要密码、验证码、DeepSeek 密钥或其他敏感信息。
- 页面功能发生变化时，应优先以“自动扫描的页面内容”为准；找不到明确依据时说明不确定，并引导用户查看当前页面的可见按钮。

主页（index.html）
- 主页上方显示日期时间、每日城市介绍和城市地图。
- “查看完整介绍”可展开城市详情。
- 功能模块按顺序为：模块一“流浪小说”、模块二“图书馆”、模块三“AI 角色酒馆”、模块四“流浪世界书”、模块五“PACA”、模块六“极简扶正器”。模块六是当前最后一个功能模块。

流浪小说（wf.html）
- 用户先注册或登录，再进入项目大厅。
- 登录后的“创作工作台”集中显示当前执笔、开篇草稿、分配给自己的协作任务、今日 PACA 和未读创作消息。可从工作台直接恢复续写、继续开篇、打开对应项目的任务页签、进入当天 PACA 或消息中心。
- 新建项目有两种模式：“手写标题与开头”由用户填写标题和开头；“AI 生成”由用户填写创作要求，AI 自动生成标题和开头，用户确认后创建。
- 开篇和当前执笔者的续写草稿会自动同步到账号，可在网页端和安卓端恢复；网络不可用时先保存在本机，恢复联网后继续同步。
- 当前执笔者打开续写编辑器后，可直接查看创作方向、共同大纲、上一棒交接、已采纳结论、相关待办、本人待处理评审和共享世界书，不必离开写作现场反复查找。
- 创作团队可在协作室共同维护按顺序排列的剧情节点。节点分为待写、创作中和已落稿，可关联本项目的创作任务与已采纳讨论，并通过上移、下移调整叙事顺序。
- 续写时可选择本段对应的大纲节点，并决定本段只是继续推进还是完成该节点；正式提交后，正文会回填到节点并公开显示关联。已有正文回填的节点不能删除，以保留创作语境。
- 大纲选择和“本段完成节点”会随正文、交接单一起同步到账号草稿，可在网页端与安卓端继续。
- 续写编辑器提供“交给下一棒”交接单，包含本段推进、未解线索和下一棒建议；交接内容会与正文草稿一起在网页端和安卓端同步。
- 用户可点击“AI 整理交接”，由 AI 根据本次正文和已有创作上下文生成可编辑草稿。AI 不会自动提交，用户确认后才随正文公开保存。
- 正式创建项目或提交续写后，对应草稿会自动清除。只有当前执笔者能同步该项目的续写草稿。
- “创作者社区”包含发现创作者、共创招募、关注动态、作品追更、我的名片和协作中心。名片可填写显示名、简介、最多 8 项擅长方向，以及欢迎合作、看项目而定或暂不合作三种状态。
- 用户可搜索创作者、关注或取消关注他人，并从小说创建者、每段续写作者或社区动态进入创作者主页；不能关注自己。
- 每部非本人创建的小说都可在详情页追更或取消追更，并显示追更人数。自己创建的作品会进入创作工作台，无需重复追更。
- “作品追更”集中显示已追更小说的最新正文摘要、连载状态、作者数和追更人数，可继续阅读或直接取消追更。追更不会加入创作团队，也不会改变续写权和评审权限。
- 每部小说正文下方都有“作品回响”。已登录用户可选择喜欢的亮点、想继续了解、联想到的灵感或建设性建议，围绕具体段落、人物或设定留下友善反馈。
- 用户可把他人的作品回响标记为“有帮助”或取消标记，但不能标记自己的回响。回响作者、作品创建者和管理员可删除回响。
- 作品创建者或管理员可以回应回响；回应会显示在原回响下方，并通知回响作者。
- 作品创建者或管理员可把一条回响转为协作讨论或创作任务，每条回响只能转化一次。转化后的内容会保留回响作者、类型和原文，可从回响直接进入对应讨论或任务。
- 新作品回响会通知项目创作团队；他人标记“有帮助”或回响进入正式协作时会通知回响作者。通知可直接回到对应小说、讨论或任务。
- 创作者名片会统计已留下的回响和累计获得的“有帮助”数量，帮助社区识别积极、具体的反馈贡献。
- “共创招募”集中展示仍在连载且开放招募的小说，可按小说、创作者、招募说明或角色搜索。招募卡片显示所需角色、团队人数和正文进度。
- 未加入项目且没有待处理申请的创作者可从招募卡片直接选择角色、填写说明并提交申请；提交后显示“申请待处理”，接受后显示已在团队。也可从卡片查看小说或打开协作室。
- 关注动态会自动汇总自己、已关注创作者和已追更作品的新小说、开放招募、续写、正文修订、作品回响、协作讨论及已采纳的创作共识，不需要额外发布动态。招募动态可直接进入对应项目的招募与团队页。创作者主页展示近期作品和创作记录。
- 每部小说都有“协作室”，包含创作方向、共同大纲、共享世界书、协作讨论、创作评审、创作任务和创作团队七个视图。
- 小说正文的每一段都有“评审本段”入口。已登录创作者可选择衔接、人物、情节、世界设定、文风或亮点，提交针对具体段落的反馈；评审会保留段落编号、作者与正文摘要，方便团队准确定位。
- 评审默认处于“待处理”。对应段落作者、项目创建者或管理员可标记为“已解决”或重新打开；评审者可以删除自己发布的评审。评审页可只看待处理、只看已解决或查看全部。
- 段落作者可从正文下方进入“修订本段”；管理员也可进行必要修订。保存时需要填写修改说明，并可勾选本次已经处理的待评审。
- 每次修订都会保留修改前、修改后的完整正文、修改说明、编辑者、时间和关联评审。其他创作者可打开“版本记录”查看摘要，再按需查看前后全文。
- 修订关联的待评审会自动标记为已解决，评审卡可反向打开关联修订；多设备同时编辑时，旧版本不会覆盖较新的修订。
- 创作团队成员可创建项目任务；项目创建者或管理员可分配负责人，未分配任务可由团队成员认领。负责人可开始或完成任务，个人负责的待办会汇总到工作台和社区协作中心。
- 负责人可把项目任务加入指定日期的个人 PACA，并设置计划分值；PACA 会保留小说和项目任务来源，方便从计划返回协作现场。
- 项目创建者或管理员可在创作团队中开放招募，填写招募说明和最多 8 个角色；其他创作者可选择角色并提交加入申请。
- 开放招募后，项目会自动进入社区“共创招募”列表；关闭招募或完成项目后自动从列表移除。
- 项目创建者可从其他创作者的主页发出团队邀请。对方标记为“暂不合作”、项目已完成、团队已满或请求仍待处理时不能重复邀请。
- 加入申请由项目创建者或管理员接受或拒绝；团队邀请由受邀者接受或拒绝；请求发起者可在处理前撤回。
- 协作中心集中显示已加入的创作团队、待处理请求、自己发出的请求与历史记录。项目发起人默认是团队成员，团队最多 20 人。
- 团队身份用于协作与分工，不改变公开接力规则；移出团队也不会删除已有续写和署名。
- 项目创建者或管理员可维护创作方向；所有已登录创作者都可按灵感、情节、人物、衔接或世界设定发布讨论，并可删除自己的讨论。
- 创作者可支持他人的讨论、查看完整回复并继续回复；不能支持自己发布的讨论。讨论关闭后仍可查看历史结论和回复，但不能继续回复。
- 项目创建者或管理员可把讨论标记为“已采纳”或“已关闭”，并写下明确结论；采纳时可直接生成一个未分配的创作任务。该任务进入协作室任务页，团队成员可认领，负责人可继续加入个人 PACA。
- 讨论回复和状态变化会通知相关团队成员与讨论参与者；通知可直达对应讨论。已生成任务的采纳通知会直达任务页，并可从讨论详情反向查看关联任务。
- 创作通知会汇总合作申请与邀请、任务分配和进度、作品回响、项目讨论、正文评审、段落修订、新续写及项目状态变化；已追更作品发布新段落、完结或重新开放时也会通知订阅者。团队成员不会收到重复的追更通知。
- 工作台会优先显示最新未读创作通知；通知中的“处理协作”“打开项目”“查看讨论”“查看评审”“查看修订”或“查看任务”可直接回到对应创作现场。消息中心也支持单条进入或一键已读，不会在登录后强制弹出。
- 世界书关联小说后，会在该小说协作室内向其他创作者只读共享世界总览、设定条目和关系；世界书所有者仍在流浪世界书模块中编辑。
- 进入项目后可领取续写权。同一项目同一时间只有一名用户执笔；写完后提交续写并释放续写权，其他用户才能继续。
- 已提交段落若包含交接单，会在正文下方公开显示，下一位作者可据此承接情节、未解线索和建议。
- 项目可进入沉浸阅读模式，并支持字号调整、显示作者标记、复制全文和导出 TXT。
- 项目创建者或管理员可按页面提供的权限完成项目；管理员还可管理用户、项目、消息、置顶状态、重新开放项目和释放异常占用的续写权。
- 创作通知中心用于查看站内通知。不要声称助手可以替用户发送、读取、标记或处理通知。

图书馆（library.html）
- 所有人都可以浏览和搜索公开图书。
- 登录后可以下载图书。
- 管理员可以上传图书文件并填写书名、作者等资料。

流浪世界书（worldbook.html）
- 登录后可创建自己的世界书，填写类型、气质、世界前提、核心冲突和世界规则。
- 世界书包含人物、地点、阵营、时间线和规则五类条目。
- 用户可建立条目之间的关系，也可以关联自己创建的流浪小说项目。
- 关联小说的世界书会在对应小说协作室内共享给其他创作者阅读，编辑权限仍归世界书所有者。
- “AI 生成设定”根据现有世界书和要求补充条目；“一致性检查”查找人物动机、时间线、地点、阵营或规则方面的矛盾与缺口。
- 可导出 SillyTavern World Info JSON，在酒馆中继续使用。

PACA（paca.html）
- PACA 分为 Plan、Action、Check、Award 四个阶段，并按日期存档。日期选择器可提前规划未来日期，也可回顾历史日期。
- Plan：为当天添加任务并设置计划分值；当天所有任务的计划总分必须恰好为 100 分。
- Action：选择任务开始计时，结束后停止计时；每个任务至少要有一次完成的计时记录，再按实际完成情况自主评分。实际得分不能高于该任务计划分值。
- Check：为每个任务填写完成评估、问题反思和改进计划。
- Award：分别设置 60、80、100 分三档奖励。当天实际总分达到档位后可领取对应奖励。
- 生成每日报告前，Plan、Action、Check、Award 四个阶段都必须完成，日期不能是未来日期，且不能有正在运行的计时器。
- 修改任务、评分、复盘或奖励后，旧报告会失效，需要重新生成。

极简扶正器（keeper.html）
- 登录后可按账号保存自己的分类与物品记录。
- “物品”和“家”是两个当前位置，当前物品可在两者之间相互移动。
- 新建物品时保存名称、描述、存入时间、分类和位置；本模块不保存或导入任何物品图片。
- 物品使用完、卖出、捐赠或舍弃后，打开详情并填写优化原因，可放入“极简历史”。
- “极简历史”中的记录只能恢复到原来的“物品”或“家”，历史详情不提供删除操作。只有仍在“物品”或“家”中的当前记录可以直接删除，直接删除不会进入极简历史。
- “月度统计”按月统计新增记录和进入极简历史的数量。
- “数据备份”可导出或导入 JSON；备份只包含分类、文字、日期和状态。导入会覆盖当前账号的极简扶正器数据。

AI 角色酒馆（tavern-login.html / www.wanderingfiction.xyz）
- 先在流浪小说页面使用 WF 账号登录，再返回酒馆入口。
- 如果是较早的登录状态，先在流浪小说页面重新登录一次，使登录状态在全站生效。
- 世界书可导出为 SillyTavern World Info JSON，再在酒馆中导入使用。
`.trim();

let cachedKnowledge = null;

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
      entry.name.toLowerCase().endsWith('.html')
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

function getSiteKnowledge(siteRoot = path.resolve(__dirname, '..')) {
  const root = path.resolve(siteRoot);
  const files = listHtmlFiles(root);
  const signatureParts = files.map((fileName) => {
    const stat = fs.statSync(path.join(root, fileName));
    return `${fileName}:${stat.size}:${stat.mtimeMs}`;
  });
  const signature = signatureParts.join('|');

  if (cachedKnowledge && cachedKnowledge.root === root && cachedKnowledge.signature === signature) {
    return cachedKnowledge.value;
  }

  const pages = files.map((fileName) => ({
    fileName,
    text: extractPage(path.join(root, fileName), fileName),
  }));
  const version = crypto
    .createHash('sha256')
    .update(`${CORE_GUIDE}\n${signature}`)
    .digest('hex')
    .slice(0, 16);
  const text = [
    CORE_GUIDE,
    '自动扫描的当前页面内容',
    ...pages.map((page) => page.text),
  ].join('\n\n').slice(0, MAX_KNOWLEDGE_LENGTH);

  const value = {
    version,
    text,
    pages: pages.map((page) => page.fileName),
    pageCount: pages.length,
  };
  cachedKnowledge = { root, signature, value };
  return value;
}

module.exports = {
  CORE_GUIDE,
  getSiteKnowledge,
};
