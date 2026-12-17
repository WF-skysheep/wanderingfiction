const AI_REQUEST_TIMEOUT_MS = 30 * 1000;
const WORLD_CATEGORIES = new Set(['character', 'location', 'faction', 'timeline', 'rule']);
const MAX_OPENING_CHARS = 12000;
const MAX_ENTRY_CONTENT_CHARS = 8000;
const MAX_KEYWORD_CHARS = 40;

function pickMockOpening(projectName) {
  const seeds = [
    '雨夜里，' + projectName + ' 的第一盏灯突然亮起。',
    '没有人知道 ' + projectName + ' 从哪一天开始被传颂。',
    projectName + ' 的故事，要从一封未署名的信说起。',
    '当城市最后一班车离站时，' + projectName + ' 才真正开始。',
  ];
  return seeds[Math.floor(Math.random() * seeds.length)];
}

async function aiFetch(url, options = {}) {
  const timeoutMs = Number(options.timeoutMs || AI_REQUEST_TIMEOUT_MS);
  const fetchOptions = { ...options, redirect: 'error' };
  delete fetchOptions.timeoutMs;
  if (fetchOptions.signal) {
    return fetch(url, fetchOptions);
  }
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return fetch(url, { ...fetchOptions, signal: AbortSignal.timeout(timeoutMs) });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  try {
    return await fetch(url, { ...fetchOptions, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function extractOpenAIResponseText(data) {
  if (!data || typeof data !== 'object') return '';
  if (Array.isArray(data.output)) {
    const parts = [];
    for (const item of data.output) {
      if (!item || typeof item !== 'object') continue;
      if (item.type === 'message' && Array.isArray(item.content)) {
        for (const chunk of item.content) {
          if (chunk && chunk.type === 'output_text' && typeof chunk.text === 'string' && chunk.text) {
            parts.push(chunk.text);
          }
        }
      } else if (item.type === 'output_text' && typeof item.text === 'string' && item.text) {
        parts.push(item.text);
      }
    }
    const joined = parts.join('\n').trim();
    if (joined) return joined;
  }
  return typeof data.output_text === 'string' ? data.output_text.trim() : '';
}

async function callDeepSeekChat(apiKey, { messages, temperature = 0.7, maxTokens = 850, jsonMode = false }) {
  const payload = {
    model: 'deepseek-chat',
    temperature,
    max_tokens: maxTokens,
    messages,
  };
  if (jsonMode) {
    payload.response_format = { type: 'json_object' };
  }
  const res = await aiFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error('DeepSeek failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content ? String(data.choices[0].message.content).trim() : '';
  if (!text) throw new Error('DeepSeek empty response');
  return text;
}

async function callOpenAIResponses(apiKey, { input, maxOutputTokens = 850 }) {
  const res = await aiFetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      input,
      max_output_tokens: maxOutputTokens,
    }),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error('OpenAI failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const out = extractOpenAIResponseText(data);
  if (!out) throw new Error('OpenAI empty response');
  return out;
}

function pickMockProjectDraft(requirement) {
  const safe = String(requirement || '流浪小说').trim() || '流浪小说';
  const titles = [
    '夜航未寄',
    '雨站来信',
    '无名行李',
    '旧城回声',
    '下一站陌生人',
  ];
  const title = titles[Math.abs(hashString(safe)) % titles.length];
  return {
    title,
    opening: `他以为自己只是路过这座城市，却在车站储物柜里发现了一件写着自己名字的旧物。纸条上只有一句话：如果你还记得${safe.slice(0, 24)}，就别在天亮前离开。`,
  };
}

function pickMockWorldbookAssist(input) {
  const mode = input?.mode === 'review' ? 'review' : 'entry';
  const requirement = String(input?.requirement || '').trim() || '补充一条有用的世界设定';
  const cleanRequirement = requirement.replace(/[。！？!?；;，,\s]+$/u, '');
  if (mode === 'review') {
    return {
      mode,
      review: '目前设定的核心方向清晰。建议继续检查人物目标是否与核心冲突直接相关，并为关键地点补充进入条件、资源限制和时间变化，避免后续剧情只依赖临时解释。',
    };
  }

  const category = WORLD_CATEGORIES.has(input?.category) ? input.category : 'character';
  const labels = {
    character: '新角色',
    location: '新地点',
    faction: '新阵营',
    timeline: '关键事件',
    rule: '世界规则',
  };
  return {
    mode,
    entry: {
      category,
      title: labels[category],
      content: `${cleanRequirement}。这条设定与世界的核心冲突直接相关，同时保留一个尚未公开的代价，方便后续小说和角色互动继续展开。`,
      keywords: [labels[category], cleanRequirement.slice(0, 12)].filter(Boolean),
    },
  };
}

function pickMockPacaReport(input) {
  const planned = Number(input?.plannedScore || 0);
  const actual = Number(input?.actualScore || 0);
  const rate = planned > 0 ? Math.round((actual / planned) * 100) : 0;
  return [
    `PACA 每日报告 · ${String(input?.date || '').trim() || '今日'}`,
    `结果概览：计划 ${planned} 分，实际获得 ${actual} 分，完成质量为 ${rate}%。`,
    '执行观察：今天已经形成了从计划、行动到检查和奖励的完整闭环。计时记录能帮助区分任务难度与实际投入，后续应继续关注高耗时任务是否获得了相称的结果。',
    '问题复盘：优先处理反思中反复出现的问题，将模糊、过大的任务拆成可在一个专注时段内完成的小步骤。',
    '明日改进：保留最重要的三项任务，为每项任务预估开始时间，并在行动结束后立即评分和记录原因。',
    '奖励建议：按已解锁档位兑现当天奖励，让奖励与稳定执行建立联系。',
  ].join('\n\n');
}

function pickMockSiteAssistant(input) {
  const question = String(input?.question || '').toLowerCase();
  const currentPath = String(input?.currentPath || '');
  const android = Boolean(input?.android);
  const mentionsPaca = /paca|计划|计时|打分|评分|复盘|奖励|报告/.test(question);
  const onPacaPage = currentPath.includes('paca');
  const mentionsLife = /人生进度条|paca|主线|支线|日常|生命商店|积分|兑换|清单/.test(question);
  const mentionsWorldbook = /世界书|世界观|人物|地点|阵营|时间线|一致性|json/.test(question);
  const mentionsNovel = /流浪小说|小说|项目|开头|续写|执笔|阅读|作者|txt/.test(question);
  if (/图书馆|酒馆|sillytavern|扶正器/.test(question)) {
    return '此功能已下线。现有功能包括流浪小说和人生进度条。';
  }

  if (!android && /登录账号已改变|已切回|切换账号.*(恢复|草稿|输入)|助手.*(对话|聊天|历史)记录/.test(question)) {
    return '网页旧标签页检测到账号变化会暂停。请在另一标签页切回原账号，再点“已切回，恢复此页”。刷新会放弃未保存的输入。助手对话按账号保存在当前浏览器，访客仅在本页保留。';
  }
  if (!android && /创作通知|一键已读|只看未读|通知.*未读|(?:资料|接力广场|创作团队|通知).*(?:失败|重试|加载不了)/.test(question)) {
    return '网页的创作通知、接力广场或创作团队读取失败时可以点“重新加载”。创作通知每页 20 条，超过一页且同时有已读和未读通知时可以点“只看未读”。有未读时才会出现“一键已读”，会标记全部未读通知。';
  }
  if (!android && /未收到添加结果|(?:日常|具体事情|复盘|目标|商店|清单).*(?:暂存|草稿|刷新)|刷新.*(?:目标|日常|复盘|商店|清单)|(?:日常|任务|目标|奖励).*(?:重复添加|添加超时|添加失败)/.test(question)) {
    return '网页快速添加日常或目标里的具体事情时，同一标签页会按账号、日期或目标暂存未提交的名称、积分和重复选项。原页刷新可回到刚才的日期或目标，保留复盘与商店筛选。从首页重新进入默认看今天。若出现「重试」，先核对列表，30 分钟内可原样重试。手动清空名称或添加成功后会清除暂存。详细表单、目标和奖励等其他添加操作如提示未收到添加结果，请在同一页面保留原输入重试。更改输入、关闭标签页或浏览器禁用存储时，请先核对列表。';
  }
  if (!android && /重新连接|无法确认登录|登录状态.*超时/.test(question)) {
    return '网页暂时无法确认登录状态时，可以点“重新连接”。恢复联网后也会自动重试读取，无需重复提交登录表单。';
  }
  if (/注册|账号|密码|邮箱|找回|小号|忘记/.test(question)) {
    return '注册需要验证主流邮箱（QQ、163/126、Gmail、Outlook、iCloud 等），系统会自动识别邮箱别名，确保一个邮箱只能绑定一个账号；同一网络每天可注册的数量也有限制。登录时可以直接输入用户名或已绑定邮箱；忘记用户名或密码时，在流浪小说登录区点击“忘记账号或密码？”，用邮箱验证码找回用户名并重置密码。所有账号均须绑定唯一主流邮箱；存量未绑定邮箱的老账号登录后需先完成邮箱绑定，才可继续使用流浪小说、人生进度条等全站功能（绑定后不可更换或解绑）。';
  }
  if (!android && /主题|配色|浅色|深色|日间|夜间|暗色|纸色|亮色/.test(question)) {
    return '网页顶栏的太阳或月亮按钮可以切换日间纸色和夜间模式。写开篇、续写或沉浸阅读时也能直接点“纸色”或“夜间”。选择保存在当前浏览器。';
  }
  if (!android && /管理作品|完成项目|完结作品|删除(作品|小说|项目)|重新开放/.test(question)) {
    return '创建者和管理员可在作品详情中点“管理作品”，按状态完成或删除项目。删除前请核对书名。已完结的项目只有管理员可以重新开放。';
  }
  if (!android && /换日|跨天|过零点|过了零点|跨过零点|清单.*(昨天|日期不对)|昨天.*清单/.test(question)) {
    return '清单按北京时间换日。空闲时，今天的清单会自动切到新一天。正在输入、挑选或改期时保留原日期。先核对清单上方的日期，点“今天”回到当天，切回原日期仍能找到本页暂存的日常输入。';
  }
  if (!android && /写一件日常|(?:手机|网页|日常).*(?:快速添加|添加日常|日常积分|每天重复|日常设置)/.test(question)) {
    return '在“今日清单”选好日期，点“写一件日常”。手机窄屏点入后会展开积分、每天和详细。勾选“每天”可让它每日重复，不勾选只添加到所选日期。';
  }
  if (!android && /从目标挑选|搜索事情|挑选事情|从目标加入/.test(question)) {
    return '先在清单选择日期，再点“从目标挑选”。输入事情名称或上级目标名称，匹配的事情会分为主线和支线。点“加入”即可排入所选日期，清空搜索可继续挑选。';
  }
  if (!android && /清单进度|三环|清单完成比例/.test(question)) {
    return '在人生进度条的清单里，电脑右侧显示三环进度与当日积分。手机上点日期旁的完成比例可直接跳到明细，点“回到清单”返回。';
  }
  if (!android && /最新一段|最后一段|段落范围|正文翻页|正文分组|删除本段/.test(question)) {
    return '作品详情超过 10 段时每组展示 10 段。通过段号范围或两侧箭头切换，点“最新一段”直达末段。沉浸阅读显示连续全文，可从目录跳转。删除本段前请核对书名、段号和正文，相关评论与版本历史也会删除。';
  }
  if (!android && /返回阅读|本段详情|阅读.*(?:段评|评论|讨论|详情)|(?:段评|评论|讨论).*阅读/.test(question)) {
    return '在沉浸阅读里点进度旁的“详情”，会回到作品详情并定位到这一段的操作区。在那里可以查看讨论、写评论。点“返回阅读”可回到刚才的位置。';
  }
  if (!android && /沉浸阅读|沉浸模式|继续阅读|阅读进度|段落目录|从头读|搜索正文|书内搜索/.test(question)) {
    return '在作品详情打开“沉浸阅读”或“继续阅读”。在“目录”中输入段号或搜索正文，可直接跳到对应文字，也能从头读、跳到最新一段。阅读时可以调整字号和作者标记。回到项目大厅可直接继续上次阅读，读到末尾后有新续写会从新增内容开始。移除大厅入口仍保留书中进度。进度按账号和作品保存在当前浏览器，不跨设备同步。查看评论和回复请回到作品详情。';
  }
  if (!android && /可接力|我写过|追更中|搜索作品|搜索小说|搜书|找作品|筛选作品|查找小说/.test(question)) {
    return '在流浪小说的项目大厅输入书名或创建者用户名。可切换到“可接力”找无人执笔的连载、“追更中”看已追更作品，或在“我写过”找自己发起或续写过的作品。清空搜索会保留当前筛选。';
  }
  if (/沉浸阅读|沉浸模式/.test(question)) return '沉浸阅读只显示正文。如要看评论或回复，请退出沉浸阅读，回到作品详情。';
  if (!android && /续写草稿|接着写|续写冲突|续写进度/.test(question)) {
    return '网页端在“继续写作”点“接着写”进入续写。正文一致时本机可恢复上次选区。发现其他设备有不同版本时，先核对两份正文再决定保留哪份，未决定可先返回作品。只有当前执笔者能同步。';
  }
  if (!android && /开篇草稿|草稿冲突|本机稿|账号稿|两份开篇/.test(question)) {
    return '网页登录后在项目大厅点“写新开篇”或“继续开篇”。若本机未同步的开篇和账号稿发生冲突，会先暂停同步。核对两版全文后选择用哪版替换另一版，暂时无法决定可以点“稍后再写”。';
  }
  if (/续写|写作参考|查看上文|交接|下一棒|超时|死锁/.test(question)) return '领取续写权后进入编辑器。电脑在左侧选择段落查看上文，右侧写正文；手机可以展开上文，选好段落，看完收起继续写。若连续 24 小时未继续编辑，续写权会自动释放，草稿仍保存在账号中。';
  if (/写作奖励|写作勋章|字数奖励|称号|连更|徽章/.test(question)) {
    return '流浪小说已接入写作勋章与称号系统：按已发布小说正文的不含空白有效字数（500 字至 50 万字）和连续创作天数（3 天至 365 天）解锁里程碑，自动追溯历史已发布正文且每档仅可解锁一次。点击页面顶部的写作字数进度条，或打开顶栏“接力广场 -> 我的”，即可查看完整勋章墙并佩戴或卸下称号。';
  }
  if (/作品回响|读者反馈|有帮助/.test(question)) {
    return '作品回响功能已全面下线移除。如需针对作品或段落发表反馈，请直接在对应段落下方使用评论和回复功能。';
  }
  if (/接力广场|创作者社区|共创招募|追更|创作者名片|发现创作者|我的主页/.test(question)) {
    return [
      '在流浪小说顶栏打开“接力广场”，含「接力广场」「追更与动态」「我的」三个标签。',
      '「接力广场」里「等你接力」列出空笔待续的作品，点“去接力”会打开作品详情并定位高亮最后一段（不会自动锁笔）；「全站新鲜接力流」列出全站最新段落，点“读这一段”直达对应段落。',
      '「我的」可编辑笔名与一句话签名、查看并佩戴写作勋章、打开我的作品。点击任意作者名可查看极简作者卡与合写记录。',
    ].join('\n');
  }
  if (!android && /(?:评论|回复|修订).*(?:草稿|恢复|暂存|未发布|冲突|新版本|误关|丢失)|继续我的修改|改用最新正文|改为评论/.test(question)) {
    return '网页未发评论与未保存修订暂存在当前标签页，允许会话存储时刷新可恢复。关闭标签页后不保证恢复。回复对象已删除时请重选或点“改为评论”。遇到修订新版本请先对照最新正文，点“继续我的修改”后需再保存才会发布。选择“改用最新正文”会要求确认放弃未发布的修改。';
  }
  if (/修订|版本记录/.test(question)) {
    return '只有该段的原作者可以在正文下方点击“修订本段”，修改正文、填写修改说明后保存。打开“版本记录”可对照修订前后的正文。段落评论独立保留，保存修订时不用选择或处理评论。';
  }
  if (/创作评审|正文评审|评审本段|待(?:处理)?评审|旧(?:版)?评审/.test(question)) {
    return '旧版评审记录用于历史回溯。要给某一段提建议，请到该段正文下方的评论区，登录后发表评论或回复。';
  }
  if (/评论|回复(?:本段|段落|这段)/.test(question)) {
    return '每段下方直接显示最早两条一级评论，每条下面按发表时间从早到晚显示前两条回复，无需先展开评论。更多一级评论由段落按钮展开；每条评论的回复可以单独展开或收起，不影响其他评论。登录后可发表评论或回复任意留言。你可以删除自己发布的评论或回复；已有的他人回复不会跟着删掉。';
  }
  if (/协作室|共同大纲|协作讨论|创作任务/.test(question)) {
    return '打开小说详情里的“创作团队”，可管理团队成员、开放或关闭招募以及处理加入申请；原世界书功能已下线。';
  }

  // 旧版已安装安卓客户端可能仍停留在 PACA 页面；新版（v1.1.26 起）已同步升级为人生进度条。
  if (onPacaPage) {
    if (/报告/.test(question)) {
      return [
        '在 PACA 页面生成每日报告需要先完成当天四个阶段：',
        '1. Plan：任务计划总分恰好达到 100 分。',
        '2. Action：每项任务至少完成一次计时，并填写实际得分。',
        '3. Check：为每项任务填写完成评估、问题反思和改进计划。',
        '4. Award：设置 60、80、100 分三档奖励。',
        '当天不是未来日期且没有运行中的计时器后，点击“生成每日报告”。修改当天数据后需要重新生成。',
      ].join('\n');
    }
    return [
      '安卓端的 PACA 是旧版每日节律，按日期保存 Plan、Action、Check、Award 四个阶段。',
      '先把当天任务的计划总分配到 100 分，再逐项计时和评分；完成后填写每项复盘，设置三档奖励，最后生成报告。',
      '网页端已升级为“人生进度条”：主线、支线、日常三条轨道，完成事情和目标获得积分，在生命商店兑换奖励。',
    ].join('\n');
  }

  if (mentionsLife || currentPath.includes('life') || (!android && /长期目标|阶段目标|目标工作台|复盘|改期/.test(question))) {
    if (/商店|兑换|奖励/.test(question)) {
      return '生命商店用积分兑换奖励：主线积分只能兑换主线奖励，支线积分只能兑换支线奖励，日常积分只能兑换日常奖励，三种积分互不通用。在“生命商店”里新增奖励并设置兑换积分和库存（留空为不限），积分足够时点击“兑换”，兑换记录可以标记“已兑现”。';
    }
    if (/积分|得分|领取|长期目标|阶段目标/.test(question)) {
      return '具体事情完成后，积分计入所属轨道。阶段目标没有待完成的子项后，可在目标中完成并领分。长期目标持续累计下级获得的积分，无需手动完结或额外领取。撤销完成会收回对应积分。';
    }
    if (/复盘|热力图/.test(question)) {
      return '在“复盘”选择周期和轨道，点热力图中的某一天查看明细，再点“查看该日清单”跳到那一天。';
    }
    if (/改期|推到明天/.test(question)) {
      return '打开待办右侧的“•••”，可选“推到明天”或“改期…”指定日期。已完成的事情和每日固定项不能单独改期。';
    }
    if (/清单|每天|重复|固定|顺延/.test(question)) {
      return '主线和支线里新建的事情先保存在目标中。选好清单日期，点“从目标挑选”加入，也可以在目标详情直接排入。排入后未做完的单次目标事项可顺延。可重复执行的事情要勾选“每天自动加入清单”才会每天出现。日常直接在清单上方添加，勾选“每天”可每日重复，单次日常不自动顺延。未来日期只能安排，到当天才能勾选完成。';
    }
    if (/目标|插入|任务树|套一层|上移|下移/.test(question)) {
      return '在“目标”里选主线或支线，添加子目标或具体事情。展开目标或事情旁的“•••”可以套上层目标或调整顺序。新事情先保存在目标里，需要时在清单点“从目标挑选”。';
    }
    return '在“目标”规划主线和支线，在清单点“从目标挑选”安排具体事情。日常可直接在清单顶部添加。完成事情获得所属轨道的积分，到“复盘”查看进展，在“生命商店”兑换对应轨道的奖励。';
  }

  if (mentionsWorldbook || currentPath.includes('worldbook')) {
    return [
      '流浪世界书功能已下线，转为仅本人可见的只读历史归档，不再支持新建、修改或挂载到新小说。',
      '历史上曾关联世界书的小说，在作品详情顶部仍保留默认收起的只读“原世界书备注”。',
      '如果你名下有历史世界书，可在流浪小说“接力广场 -> 我的”底部进入归档页，或直达 worldbook.html 只读查看、复制纯文本及导出 TXT/JSON。',
    ].join('\n');
  }

  if (mentionsNovel || currentPath.includes('wf.html')) {
    if (/ai|生成|标题|开头/.test(question)) {
      return [
        '在流浪小说的项目大厅点击“写新开篇”，然后选择“AI 生成”。',
        '填写题材、氛围、人物或情节等创作要求，提交后会生成标题和开头；确认内容后再创建项目。',
        '如果想完全自己写，切换到“手写标题与开头”即可。',
      ].join('\n');
    }
    return [
      '在流浪小说页面注册或登录后进入项目大厅。',
      '打开项目并领取续写权即可开始写作；提交续写并释放续写权后，下一位用户才能继续。',
      '阅读时可使用沉浸模式、调整字号、切换作者标记。网页端仅管理员可复制全文和导出 TXT。',
    ].join('\n');
  }

  return [
    android
      ? '安卓端提供流浪小说和人生进度条（v1.1.26 起已替代旧版 PACA 并与网站风格统一）。'
      : '网页版首页与顶部导航均提供流浪小说和人生进度条入口。',
    '请告诉我你所在的页面，或直接描述想完成的操作，我会给出对应步骤。',
  ].join('\n');
}

function sanitizePromptInline(value, maxLen) {
  return String(value || '')
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function buildSiteAssistantSystemPrompt(input) {
  const safeTitle = sanitizePromptInline(input?.currentTitle || '未知页面', 80) || '未知页面';
  const safePath = sanitizePromptInline(input?.currentPath || '/', 120) || '/';
  return [
    '你是 WF 网站内的操作助手，只负责解释网站已有功能和操作方法。',
    '请使用简体中文，回答简洁、准确、可执行；通常给出 2-6 个短步骤。',
    '使用纯文本编号和换行，不要使用 Markdown 标题、粗体、引用、代码标记或表格。',
    '只依据下方网站知识回答，不要编造不存在的按钮、页面、权限或操作结果。',
    '自动扫描内容与核心指南冲突时，以自动扫描的当前页面内容为准。',
    '你不能读取用户的小说、世界书、人生进度条数据、消息、密码或其他私有数据，也不能声称已经替用户执行操作。',
    '绝不索要密码、验证码、API 密钥或其他敏感信息。',
    '问题超出网站功能时，简短说明你只提供 WF 网站使用指导。',
    '依据不足时明确说明，并建议用户查看当前页面的可见按钮，不要猜测。',
    `当前页面：${safeTitle}（${safePath}）`,
    `知识版本：${sanitizePromptInline(input?.knowledgeVersion || 'unknown', 40)}`,
    '网站知识：',
    String(input?.knowledge || '').slice(0, 36000),
  ].join('\n');
}

function buildSiteAssistantMessages(input) {
  const history = Array.isArray(input?.history) ? input.history : [];
  return [
    { role: 'system', content: buildSiteAssistantSystemPrompt(input) },
    ...history.slice(-8).map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: String(message.content || '').slice(0, 1200),
    })),
    { role: 'user', content: String(input?.question || '').slice(0, 1200) },
  ];
}

function buildOpeningMessages(projectName) {
  return [
    { role: 'system', content: '你是小说写作助手。' },
    {
      role: 'user',
      content: '请生成一个中文小说开头，80-160字，题目主题为“' + projectName + '”，风格有画面感。只输出正文。',
    },
  ];
}

function buildProjectDraftMessages(requirement) {
  return [
    { role: 'system', content: '你是小说策划与开篇写作助手。' },
    {
      role: 'user',
      content: [
        '请根据用户的创作要求生成一个中文流浪小说项目。',
        '输出严格 JSON，不要 Markdown，不要解释。',
        'JSON 格式：{"title":"2-12字中文标题","opening":"80-180字中文小说开头"}',
        '要求：标题有记忆点但不要夸张；开头有画面、悬念和可接力空间。',
        '用户要求：' + requirement,
      ].join('\n'),
    },
  ];
}

function buildWorldbookPrompt(input) {
  const mode = input?.mode === 'review' ? 'review' : 'entry';
  const context = String(input?.context || '').slice(0, 14000);
  const requirement = String(input?.requirement || '').trim();
  if (mode === 'review') {
    return [
      '检查下面的小说世界书是否存在人物动机、时间线、地点、阵营或规则方面的矛盾与缺口。',
      '输出严格 JSON，不要 Markdown，不要解释。',
      'JSON 格式：{"mode":"review","review":"180-360字的简体中文检查结果，先指出问题，再给具体修改建议"}',
      `用户关注：${requirement || '全面检查'}`,
      `世界书内容：${context}`,
    ].join('\n');
  }

  const category = WORLD_CATEGORIES.has(input?.category) ? input.category : 'character';
  return [
    '根据已有小说世界书和用户要求补充一条可直接采用的设定。',
    '输出严格 JSON，不要 Markdown，不要解释。',
    `JSON 格式：{"mode":"entry","entry":{"category":"${category}","title":"2-20字标题","content":"80-220字简体中文设定","keywords":["2-6个触发关键词"]}}`,
    '设定应具体、可用于写作，并与已有内容保持一致，不要代替用户写完整剧情。',
    `用户要求：${requirement || '补充一条关键设定'}`,
    `世界书内容：${context}`,
  ].join('\n');
}

function buildWorldbookMessages(input) {
  return [
    { role: 'system', content: '你是严谨的小说世界观策划助手，只输出符合要求的 JSON。' },
    { role: 'user', content: buildWorldbookPrompt(input) },
  ];
}

function buildPacaReportPrompt(input) {
  return [
    '根据下面完整的 PACA 每日档案生成简体中文每日报告。',
    '报告需包含：结果概览、执行效率、完成质量、问题规律、下一步改进、奖励建议。',
    '必须引用档案里的具体任务、分数、用时和反思，不要编造没有提供的事件。',
    '语气客观、简洁、可行动，总长度 450-750 字。',
    '使用纯文本小标题，不要使用 Markdown 符号，不要输出额外说明。',
    `日期：${String(input?.date || '').trim()}`,
    `计划总分：${Number(input?.plannedScore || 0)}`,
    `实际总分：${Number(input?.actualScore || 0)}`,
    `PACA 档案：\n${String(input?.context || '').slice(0, 14000)}`,
  ].join('\n');
}

function buildPacaReportMessages(input) {
  return [
    { role: 'system', content: '你是客观、具体的个人行动复盘助手。' },
    { role: 'user', content: buildPacaReportPrompt(input) },
  ];
}

function hashString(input) {
  let hash = 0;
  const text = String(input || '');
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash) + text.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

function tryParsePlainObject(value) {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractJsonObject(raw) {
  const source = String(raw || '').trim();
  if (!source) return null;
  const direct = tryParsePlainObject(source);
  if (direct) return direct;

  const fenceMatch = source.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    const fenced = tryParsePlainObject(fenceMatch[1].trim());
    if (fenced) return fenced;
  }

  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        const candidate = tryParsePlainObject(source.slice(start, i + 1));
        if (candidate) return candidate;
        start = -1;
      }
    }
  }
  return null;
}

function parseProjectDraft(raw, requirement) {
  const parsed = extractJsonObject(raw);
  const fallback = pickMockProjectDraft(requirement);
  if (!parsed) return fallback;
  const title = String(parsed.title || parsed.name || '')
    .trim()
    .replace(/[《》"“”]/g, '')
    .slice(0, 40);
  const opening = String(parsed.opening || parsed.openingText || parsed.content || '')
    .trim()
    .slice(0, MAX_OPENING_CHARS);
  if (!title || !opening) return fallback;
  return { title, opening };
}

function parseWorldbookAssist(raw, input) {
  const parsed = extractJsonObject(raw);
  const fallback = pickMockWorldbookAssist(input);
  if (input?.mode === 'review') {
    const review = String(parsed?.review || parsed?.analysis || '').trim().slice(0, 4000);
    return { mode: 'review', review: review || fallback.review };
  }
  if (!parsed) return fallback;

  const source = parsed.entry && typeof parsed.entry === 'object' && !Array.isArray(parsed.entry)
    ? parsed.entry
    : parsed;
  const fallbackEntry = fallback.entry;
  const requestedCategory = WORLD_CATEGORIES.has(input?.category) ? input.category : 'character';
  const category = WORLD_CATEGORIES.has(source.category) ? source.category : requestedCategory;
  const title = String(source.title || source.name || '').trim().slice(0, 80);
  const content = String(source.content || source.description || '').trim().slice(0, MAX_ENTRY_CONTENT_CHARS);
  if (!title || !content) return fallback;
  const rawKeywords = Array.isArray(source.keywords)
    ? source.keywords
    : String(source.keywords || '').split(/[,，]/);
  const keywords = Array.from(new Set(
    rawKeywords
      .map((x) => String(x || '').trim().slice(0, MAX_KEYWORD_CHARS))
      .filter(Boolean)
  )).slice(0, 12);
  return {
    mode: 'entry',
    entry: {
      category,
      title,
      content,
      keywords: keywords.length ? keywords : fallbackEntry.keywords,
    },
  };
}

function createAIProvider(env) {
  const runtimeEnv = env || process.env;
  const providerName = String(runtimeEnv.WF_AI_PROVIDER || 'mock').toLowerCase();

  async function answerSiteAssistantWithMeta(input) {
    const safeInput = {
      question: String(input?.question || '').trim().slice(0, 1200),
      currentPath: sanitizePromptInline(input?.currentPath || '/', 120) || '/',
      currentTitle: sanitizePromptInline(input?.currentTitle || '', 80),
      android: Boolean(input?.android),
      history: Array.isArray(input?.history)
        ? input.history.slice(-8).map((message) => ({
          role: message?.role === 'assistant' ? 'assistant' : 'user',
          content: String(message?.content || '').trim().slice(0, 1200),
        })).filter((message) => message.content)
        : [],
      knowledge: String(input?.knowledge || '').slice(0, 36000),
      knowledgeVersion: sanitizePromptInline(input?.knowledgeVersion || '', 40),
    };
    const isRemote =
      (providerName === 'deepseek' && Boolean(runtimeEnv.DEEPSEEK_API_KEY)) ||
      (providerName === 'openai' && Boolean(runtimeEnv.OPENAI_API_KEY));
    try {
      if (providerName === 'deepseek' && runtimeEnv.DEEPSEEK_API_KEY) {
        const answer = await callDeepSeekChat(runtimeEnv.DEEPSEEK_API_KEY, {
          messages: buildSiteAssistantMessages(safeInput),
          temperature: 0.25,
          maxTokens: 850,
        });
        return { answer, fallback: false };
      }
      if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
        const answer = await callOpenAIResponses(runtimeEnv.OPENAI_API_KEY, {
          input: buildSiteAssistantMessages(safeInput),
          maxOutputTokens: 850,
        });
        return { answer, fallback: false };
      }
    } catch (error) {
      console.error('[WF AI] site assistant failed, fallback to local guide:', error?.message || String(error));
      return { answer: pickMockSiteAssistant(safeInput), fallback: true };
    }
    return { answer: pickMockSiteAssistant(safeInput), fallback: isRemote };
  }

  return {
    name: providerName,
    async generateOpening(projectName) {
      const safeName = String(projectName || '流浪小说').trim() || '流浪小说';
      try {
        if (providerName === 'deepseek' && runtimeEnv.DEEPSEEK_API_KEY) {
          return await callDeepSeekChat(runtimeEnv.DEEPSEEK_API_KEY, {
            messages: buildOpeningMessages(safeName),
            temperature: 0.9,
            maxTokens: 400,
          });
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          return await callOpenAIResponses(runtimeEnv.OPENAI_API_KEY, {
            input: buildOpeningMessages(safeName),
            maxOutputTokens: 280,
          });
        }
      } catch (error) {
        console.error('[WF AI] provider failed, fallback to mock:', error?.message || String(error));
      }
      return pickMockOpening(safeName);
    },
    async generateProjectDraft(requirement) {
      const safeRequirement = String(requirement || '').trim() || '一次意外的接力写作';
      try {
        if (providerName === 'deepseek' && runtimeEnv.DEEPSEEK_API_KEY) {
          const text = await callDeepSeekChat(runtimeEnv.DEEPSEEK_API_KEY, {
            messages: buildProjectDraftMessages(safeRequirement),
            temperature: 0.85,
            maxTokens: 600,
            jsonMode: true,
          });
          return parseProjectDraft(text, safeRequirement);
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          const text = await callOpenAIResponses(runtimeEnv.OPENAI_API_KEY, {
            input: buildProjectDraftMessages(safeRequirement),
            maxOutputTokens: 420,
          });
          return parseProjectDraft(text, safeRequirement);
        }
      } catch (error) {
        console.error('[WF AI] project draft failed, fallback to mock:', error?.message || String(error));
      }
      return pickMockProjectDraft(safeRequirement);
    },
    async assistWorldbook(input) {
      const safeInput = {
        mode: input?.mode === 'review' ? 'review' : 'entry',
        category: WORLD_CATEGORIES.has(input?.category) ? input.category : 'character',
        requirement: String(input?.requirement || '').trim(),
        context: String(input?.context || ''),
      };
      try {
        if (providerName === 'deepseek' && runtimeEnv.DEEPSEEK_API_KEY) {
          const text = await callDeepSeekChat(runtimeEnv.DEEPSEEK_API_KEY, {
            messages: buildWorldbookMessages(safeInput),
            temperature: safeInput.mode === 'review' ? 0.35 : 0.75,
            maxTokens: 900,
            jsonMode: true,
          });
          return parseWorldbookAssist(text, safeInput);
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          const text = await callOpenAIResponses(runtimeEnv.OPENAI_API_KEY, {
            input: buildWorldbookMessages(safeInput),
            maxOutputTokens: 700,
          });
          return parseWorldbookAssist(text, safeInput);
        }
      } catch (error) {
        console.error('[WF AI] worldbook assist failed, fallback to mock:', error?.message || String(error));
      }
      return pickMockWorldbookAssist(safeInput);
    },
    async generatePacaReport(input) {
      const safeInput = {
        date: String(input?.date || '').trim(),
        plannedScore: Math.max(0, Number(input?.plannedScore || 0)),
        actualScore: Math.max(0, Number(input?.actualScore || 0)),
        context: String(input?.context || '').slice(0, 14000),
      };
      try {
        if (providerName === 'deepseek' && runtimeEnv.DEEPSEEK_API_KEY) {
          return await callDeepSeekChat(runtimeEnv.DEEPSEEK_API_KEY, {
            messages: buildPacaReportMessages(safeInput),
            temperature: 0.55,
            maxTokens: 1200,
          });
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          return await callOpenAIResponses(runtimeEnv.OPENAI_API_KEY, {
            input: buildPacaReportMessages(safeInput),
            maxOutputTokens: 950,
          });
        }
      } catch (error) {
        console.error('[WF AI] PACA report failed, fallback to mock:', error?.message || String(error));
      }
      return pickMockPacaReport(safeInput);
    },
    answerSiteAssistantWithMeta,
    async answerSiteAssistant(input) {
      const result = await answerSiteAssistantWithMeta(input);
      return result.answer;
    },
  };
}

module.exports = {
  createAIProvider,
  extractOpenAIResponseText,
  parseProjectDraft,
  parseWorldbookAssist,
};
