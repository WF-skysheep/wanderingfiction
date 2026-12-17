const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_PAGE_TEXT_LENGTH = 5000;
const MAX_KNOWLEDGE_LENGTH = 36000;

const CORE_GUIDE = `
WF 网站功能与操作指南

通用规则
- 主站面向所有用户开放两大功能：流浪小说和人生进度条，均可通过主页与全站顶部导航直接访问。
- 网页顶栏的太阳或月亮按钮切换日间纸色与夜间模式，本机浏览器记住选择。开篇、续写和沉浸阅读里也可以直接点「纸色」或「夜间」切换。网页 AI 助手在顶栏。
- AI 助手用于讲解网站功能与操作步骤，不代替用户登录、保存、删除、发布、领取奖励或查看私有数据。
- 涉及账号时，用户在流浪小说页面注册或登录；登录状态供主站各功能使用（从人生进度条等页面跳转登录后会自动返回原页面）。
- 注册需验证主流邮箱（QQ、163/126、Gmail、Outlook、iCloud 等），系统自动识别邮箱别名，确保一个邮箱只能绑定一个账号；同一网络每日注册数量受限。
- 网页切换账号后，旧页面会重新核对登录。看到「登录账号已改变」时，可在另一标签页切回原账号再点「已切回，恢复此页」，刷新会放弃尚未保存的输入。助手新对话按登录账号保存在当前浏览器，访客仅在本页保留，早期未区分账号的对话不再自动显示。
- 网页助手只将收到回答的问答对加入新对话历史。等待时可点发送位置的方块“停止等待”，失败或停止后原问题留在输入框，可修改后再发。停止等待不会撤回已发送的网络请求。清空当前登录账号的对话会同步到本浏览器同站点其他已更新的标签页。
- 登录支持输入用户名或已绑定邮箱；忘记用户名或密码时，在流浪小说登录区点击「忘记账号或密码？」，通过邮箱验证码找回用户名并重置密码。
- 所有账号均须绑定唯一主流邮箱；存量未绑定邮箱的老账号登录后需先完成邮箱绑定，才可继续使用流浪小说、人生进度条等全站功能（绑定后不可更换或解绑）。
- 不向用户索要密码、验证码、DeepSeek 密钥或其他敏感信息。
- 页面功能发生变化时，应优先以“自动扫描的页面内容”为准；找不到明确依据时说明不确定，并引导用户查看当前页面的可见按钮。

主页（index.html）
- 主页的两个入口与全站顶部导航均可直接前往流浪小说和人生进度条。登录并完成邮箱绑定后，两个入口分别显示北京时间今日已发布的有效字数和今日清单完成数。没有记录时会提示从第一段或第一件事开始。网页若暂时无法确认登录状态，可点「重新连接」，恢复联网也会自动重试读取。
- 点击首页顶部导航的“下载安卓版”可直接下载最新版 Android APK。

流浪小说（wf.html）
- 登录区上方可以切换「登录」「注册」。项目大厅在登录并完成必要的邮箱绑定后开放。
- 网页作品详情中的「管理作品」只向创建者和管理员显示。点开后可按状态完成或删除项目，只有管理员能重新开放已完结的项目。删除前先核对书名。
- 网页项目大厅可按书名或创建者用户名搜索，并组合「全部」「可接力」「追更中」「我写过」筛选。可接力指连载中且无人执笔，我写过包括本人发起或已发表续写的作品。清空搜索保留当前筛选，点「全部」取消筛选。点选作品后可收藏当前网址，下次登录后直达。
- “继续写作”显示正在执笔的作品和已保存的开篇草稿。
- 新建项目有两种模式：“手写标题与开头”由用户填写标题和开头；“AI 生成”由用户填写创作要求，AI 自动生成标题和开头，用户确认后创建。流浪小说专注纯正文接力，不再支持挂载或新建世界书。
- 开篇和当前执笔者的续写草稿会自动同步到账号，可在网页端和安卓端恢复；网络不可用时先保存在本机，恢复联网后继续同步。网页开篇若遇到本机未同步的内容与账号稿冲突，会暂停同步并展示两版全文。可选择用本机稿同步到账号、用账号稿替换本机稿，或点「稍后再写」留待下次选择。只切换到空白开篇方式不会清除原稿。
- 网页端接力续写以已发表的段落作为上文：桌面左侧选段只读参考、右侧编辑；手机可展开或收起上文。切换参考段不会修改已发表正文。
- 网页创建项目时如果网络中断，会先核对创建结果。提示「创建未确认」时请保留原稿，联网后可直接重试，或重新打开原来的开篇确认。原样重试会找回已经创建的作品。
- 正式创建项目或提交续写后，对应草稿会自动清除。网页端若没收到续写提交结果，会自动核对是否已发表。提示未确认时请保留此页，联网后可以原样重试。只有当前执笔者能同步该项目的续写草稿。网页端从「继续写作」点「接着写」可回到续写正文，正文一致时在本机恢复上次选区。账号续写版本或执笔轮次改变时，若有不同的未同步正文，需先比对两版再同步、交稿或移交。
- 顶栏“接力广场”已取代原“创作者社区”，不再提供创作者搜索目录，弹窗内含「接力广场」「追更与动态」「我的」三个标签。
- 「接力广场」标签分两块：「等你接力」列出当前空笔待续、领笔即可写下一棒的作品，展示段数、有效总字数、上一棒作者与佩戴称号、最后一段结尾引子；点“去接力”会关闭弹窗并打开该作品详情，自动滚动定位并短暂高亮最后一段与领笔操作区，但绝不会自动锁笔，需要你自己点“接力续写”领笔。「全站新鲜接力流」按发布时间倒序列出全站最新发布的段落，点“读这一段”会直达该作品并高亮对应段落，便于直接阅读、评论或顺手接力。
- 「我的」标签只保留极简资料：笔名（显示名，最多 40 字，留空使用登录用户名）与一句话签名（最多 60 字），保存时只提交这两项；不再填写擅长方向、长简介或合作状态。同一标签内还提供完整写作勋章墙（9 档字数 + 7 档连更）、我的作品快捷入口（我发起或参与续写的作品，点一下直达作品），以及仅在账号名下留有历史世界书时才出现的“历史世界书归档”只读入口。
- 点击页面顶部的写作字数进度条，可直接打开接力广场并定位到「我的」标签的写作勋章墙。
- “写作勋章”系统基于作者全部已发布小说正文（开篇与续写）的不含空白有效字数（500 字至 50 万字共 9 档）与连续创作天数（3 天至 365 天共 7 档）解锁里程碑称号，自动追溯历史已发布正文；每个档位永久只能解锁一次，删除段落会重算当前字数但不会重复刷奖。已解锁称号可在「接力广场 -> 我的」的写作勋章墙随时佩戴或卸下，佩戴后会在极简作者卡与段落作者署名旁展示。
- 点击任意作者名（接力广场、追更与动态、作品详情的创建者或每段续写作者、创作团队成员）可打开极简作者卡，查看笔名、佩戴称号、一句话签名、累计有效字数与连更天数、TA 参与的作品与近期创作动态；可关注或取消关注他人，不能关注自己。若你与该作者合写过同一部作品，作者卡会醒目展示“同舟笔友 · 合写过 N 部作品”及作品直达入口；作者卡顶部有“返回”按钮回到打开前的标签页。
- 每部非本人创建的小说都可在详情页追更或取消追更，并显示追更人数。自己创建的作品会进入创作工作台，无需重复追更。
- “追更与动态”集中显示已追更小说的最新正文摘要以及已关注创作者和追更作品的近期动态，可继续阅读或直接取消追更。追更不会加入创作团队，也不会获得续写权或正文修订权限。
- 原“作品回响”功能已下线移除；请直接在每段正文下方的段落评论区发表评论或回复。
- 历史上曾关联世界书的旧小说，仅在作品详情顶部保留一个默认收起的只读“原世界书备注”折叠条；协作室聚焦于创作团队管理（成员、招募与加入申请）。
- 网页作品详情超过 10 段时每组展示 10 段，可按段号范围选择、前后翻组或点「最新一段」。沉浸阅读仍显示连续全文，目录保留全部段落。普通作者只能删除允许移除的本人末段，不能直接删除开篇。删除前要核对书名、段号与原文，相关评论和版本历史也会删除。
- 每段下方直接显示最早两条一级评论，每条下面按发表时间从早到晚显示前两条回复，无需先展开评论。更多一级评论由段落按钮展开；每条评论的回复可以单独展开或收起，不影响其他评论。登录后可以评论或回复，也可以删除自己发布的评论；若该条已有回复，原文移除，他人的回复保留。
- 网页的未发评论、回复和未保存修订按账号与段落暂存在当前标签页，允许会话存储时刷新后可恢复。关闭标签页后不保证恢复。回复对象被删除后需重选或点“改为评论”。修订遇到新版本可对照最新正文，点“继续我的修改”后需再保存才会发布，点“改用最新正文”会要求确认放弃本次修改。
- 只有该段的原作者可以在“修订本段”中修改正文，填写修改说明后保存。“版本记录”可查看修改说明、编辑者、时间和修订前后的正文。段落评论与修订历史分开保存，修订不必选择或处理评论。
- 消息中心保留追更、段落评论、修订、续写、写作勋章及执笔权超时释放等通知。网页从新评论通知进入时会展开对应留言或回复，点击书名旁的「回看原文」可定位到对应段落。部分历史通知只能定位到段落。
- 进入项目后可领取续写权。同一项目同一时间只有一名用户执笔；写完后提交续写并释放续写权，其他用户才能继续。若连续 24 小时未继续编辑或保存草稿，续写权会自动释放防死锁，未提交的草稿仍安全保存在账号中。
- 沉浸阅读正文不展示评论或回复。网页点阅读进度旁的「详情」会退出阅读并定位到这一段的操作区，在作品详情查看或参与讨论。点「返回阅读」可回到刚才的位置。普通「关闭」不会切换下方详情的段落范围。
- 网页作品详情点「沉浸阅读」或「继续阅读」可调字号、切换作者标记。点「目录」可按段落摘录跳转、从头读或跳到最新一段。在目录输入段号（如第 18 段）或正文片段，可直接跳到对应位置，查找只在本次已打开的正文中进行。回到项目大厅可直接继续上次阅读，一屏可读完的短篇退出时也会标记为读到末尾。读到末尾后有新续写会从新增内容开始。移除大厅入口仍保留书中进度。进度按账号和作品保存在当前浏览器，不跨设备同步，清除网站数据会丢失。复制全文和导出 TXT 仅管理员可用。
- 网页管理员台默认收起，管理员点击「管理员台」才会加载项目。可按书名、创建者或当前执笔人检索项目，切换到「用户管理」按用户名查找。展开一条记录即可查看可用操作。发站内消息时先展开目标用户，核对收件人后再发送。
- 项目创建者或管理员确认完结后会结束接力，当前执笔者会收到消息。作品仍存在时，未发表的续写草稿仅本人能在作品详情「取回我的续写草稿」中查看和下载，无法继续提交。若作品被删除，相关账号草稿也会被删除。管理员还可管理用户、项目、消息、置顶状态、重新开放项目和释放异常占用的续写权。
- 进入网页时的未读消息每次展示 20 条，点「加载更多」继续阅读。「稍后再看」保留未读状态，「全部标为已读」会标记所有未读消息，包括尚未加载的内容。需要处理入队申请时，在流浪小说的「消息中心」找到通知并点「处理协作」，会打开相应作品的创作团队并定位申请。
- 创作通知中心用于查看站内通知。网页创作通知每页 20 条，超过一页且已读与未读都有时可以点“只看未读”，再点“全部通知”返回。有未读时才显示“一键已读”，该操作会标记全部未读。网页的通知、接力广场和创作团队读取失败可原地“重新加载”。广场可以用左右方向键换标签，Esc 关闭。不要声称助手可以替用户发送、读取、标记或处理通知。

历史世界书归档（已下线）
- 原“流浪世界书”功能已下线并撤出主站入口，不再支持新建、编辑、删除、挂载小说、词条建议或 AI 设定生成。
- 曾关联世界书的历史小说顶部保留只读“原世界书备注”；原世界书作者可通过“接力广场 -> 我的”底部的归档入口或直达 worldbook.html 仅本人只读查看、复制纯文本及导出 TXT/JSON。加载失败可以在归档页点「重新读取」，书名与正文加载完成后再复制或导出。

人生进度条（life.html）
- 手机清单日期旁的完成比例可点，直达当天的三环进度与积分明细。点「回到清单」返回。
- 人生进度条公开面向所有注册用户，可从全站顶部导航或主页主横幅按钮直接进入；原 PACA 每日节律已升级为人生进度条，paca.html 会自动跳转到新页面。
- 网页端分为四个清爽分区：「今日清单」、「目标」（合并主线与支线）、「复盘」与「生命商店」。
- 三条轨道：主线（每位用户只有一条人生主线）、支线（多条自由探索分支）、日常（只在每天清单中随手记录的小事）。三轨积分各自累计，对应生命商店里的三个货架、互不通用。
- 规划与执行分离：在「目标」工作台左侧目录选择主线或任意支线目标，右侧直接管理该目标的子目标与具体事情；点目标右上角或具体事情右侧的「•••」可使用「套上层目标」（由下到上给主线根、子目标或具体事情包一层新上级目标）、上下移或删除。节点分为「长期目标」（无完成终点、不设目标积分、持续累计子树已获得积分，详情头部展示近 7 天/30 天获分与近 14 天迷你节奏条）、「阶段目标」（有终点与完成积分，展示已完成/总数线性进度条与百分比，子项全完成后可领取目标积分；阶段目标下不可再嵌套长期目标）与「具体事情」（支持仅一次、可重复执行按次计分、以及勾选「每天自动加入清单」的每日固定习惯）。在目标工作台新建事情默认留在目标待办池中，不会自动塞入今日清单；需要哪天做时，可在事情行内一键点「排入今日」，或在清单选日期再点「从目标挑选」。网页挑选窗支持按事情或上级目标搜索，显示匹配结果中可加入与已加入的数量；清空搜索可回到完整列表。已完成的具体事情自动折叠收纳在列表底部。
- 网页快速添加日常或目标里的具体事情时，同一标签页会按账号、日期或目标暂存未提交的名称、积分和重复选项。原页刷新可回到刚才的日期或目标，保留复盘与商店筛选。从首页重新进入默认看今天。若出现「重试」，先核对列表，30 分钟内可原样重试。手动清空名称或添加成功后会清除暂存。详细表单、目标和奖励等其他添加操作如提示未收到添加结果，请在同一页面保留原输入重试。更改输入、关闭标签页或浏览器禁用存储时，请先核对列表。网页清单按北京时间换日。空闲且正在看今天时自动换到新一天，正在输入、挑选、改期或查看指定日期时保留原日期。点「今天」可回当天。其他标签页保存成功后，页面可同步更新，遇到网络波动可点「重新同步」。
- 「今日清单」顶部提供日期切换与「从目标挑选」按钮，点「写一件日常」可快速添加，手机窄屏点入后展开积分、「每天」重复选项和「详细」按钮，下方展示当日待办并将已完成项自动折叠在底部；右侧保留三环完成进度图、三轨完成数、可领取阶段目标与当日入账明细。主动排入今天但未完成的主/支线事项会温和顺延到次日（显示「已顺延 N 天」），单次日常不自动顺延；未完成非重复事项可通过「•••」快捷改期（推到明天 / 移到今天 / 推迟一天 / 自选今天及以后日期）或移出清单，勾选完成与改期均提供 5 秒「撤销」提示条。
- 「复盘」驾驶舱提供近 7 天 / 近 30 天 / 近 90 天 / 全部周期与全部 / 主线 / 支线 / 日常轨道筛选，包含周期核心指标（累计获分与环比、活跃天数、当前及历史最长连续推进天数、完成件数）、近一年活跃热力图（按正向获分分档、0 分完成也计入活跃、可横向滚动查看往期，点选日期或用方向键移动后按回车预览当日摘要，可一键跳转该日清单）、按周（近 12 周）/ 按月（近 12 月）三轨堆叠趋势图、主线一级子目标与各顶层支线的精力分布排行，以及已完成阶段目标的人生里程碑时间线。
- 生命商店：主线积分兑换主线奖励、支线积分兑换支线奖励、日常积分兑换日常奖励，支持按轨道筛选和「只看可兑换」，奖励可设积分、库存（留空不限）与上下架，兑换记录支持标记「已兑现」，最近 60 笔兑换记录与积分明细实时同步。
- 在网页版生命商店，如果另一页改过奖励或用掉了库存，旧确认不会扣分或删除。请核对更新后的奖励再操作。编辑时会保留你的输入，同步没有改过的字段，双方都改过的项目可对照最新值再保存。
- 网页与安卓端（v1.1.26 起）共享任务、清单、积分与商店数据。

`.trim();

const ANDROID_GUIDE = `
安卓端功能（v1.1.28）
- 首页、功能页与底栏提供流浪小说和人生进度条双入口（v1.1.26 起已替代旧版 PACA，并与网站暗夜活字视觉风格统一）；原世界书已下线转为只读归档。
- 全员强制绑定邮箱：尚未绑定唯一主流邮箱的账号，登录后或任意业务接口返回 403 EMAIL_BIND_REQUIRED 时会进入不可绕过的强制绑定界面（底部导航与返回键同时锁定），只能完成绑定或点「退出登录 / 切换账号」；绑定成功后自动恢复底部导航与原目标页面。
- 原「创作者社区」已重构为「接力广场」三标签（接力广场 / 追更与动态 / 我的）：「等你接力」列出空笔待续作品，点「去接力」只打开作品详情并定位最后一段，绝不会自动锁笔；「全站新鲜接力流」按发布时间倒序展示全站最新段落，点「读这一段」直达作品详情并高亮对应段落。
- 「我的」标签只保留笔名（最多 40 字）与一句话签名（最多 60 字），并合并完整写作勋章墙（9 档字数 + 7 档连更，可佩戴或卸下称号）、我的作品与条件展示的历史世界书归档入口。
- 点击小说页顶部写作字数进度条或通知里的「查看勋章」，会直接打开接力广场的「我的」标签并定位到写作勋章墙；点击任意作者名可打开极简作者卡（含同舟笔友合写记录）。
- 账号、草稿、写作勋章及人生进度条数据与网页端实时同步。
`.trim();

const WITHDRAWN_PAGES = new Set(['library.html', 'keeper.html', 'tavern-login.html']);
// 知识库只收录正式主站页面（历史世界书归档页 worldbook.html 与临时 HTML 不再作为主站公开入口扫描）。
const SITE_PAGES = new Set(['index.html', 'wf.html', 'life.html']);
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
