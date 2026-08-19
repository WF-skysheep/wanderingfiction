function pickMockOpening(projectName) {
  const seeds = [
    '雨夜里，' + projectName + ' 的第一盏灯突然亮起。',
    '没有人知道 ' + projectName + ' 从哪一天开始被传颂。',
    projectName + ' 的故事，要从一封未署名的信说起。',
    '当城市最后一班车离站时，' + projectName + ' 才真正开始。',
  ];
  return seeds[Math.floor(Math.random() * seeds.length)];
}

const AI_REQUEST_TIMEOUT_MS = 30 * 1000;

function requestSignal(timeoutMs = AI_REQUEST_TIMEOUT_MS) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  return controller.signal;
}

function aiFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    signal: options.signal || requestSignal(),
  });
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

function pickMockContinuationHandoff(input) {
  const content = String(input?.content || '').replace(/\s+/g, ' ').trim();
  const preview = content.slice(0, 90);
  return {
    progress: preview
      ? `本段围绕“${preview}”推进了当前情节。`
      : '本段完成了当前情节的推进。',
    openThreads: '保留本段出现的关键线索与人物动机，下一棒需要继续核对其与既有设定的关系。',
    nextSuggestion: '优先承接最后一个动作或悬念，在推进新情节前确认创作方向、已采纳结论和世界书设定。',
  };
}

const WORLD_CATEGORIES = new Set(['character', 'location', 'faction', 'timeline', 'rule']);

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
  const mentionsPaca = /paca|计划|计时|打分|评分|复盘|奖励|报告/.test(question);
  const mentionsWorldbook = /世界书|世界观|人物|地点|阵营|时间线|一致性|sillytavern|json/.test(question);
  const mentionsLibrary = /图书馆|图书|书籍|下载|上传/.test(question);
  const mentionsTavern = /酒馆|角色聊天|silly|tavern/.test(question);
  const mentionsNovel = /流浪小说|小说|项目|开头|续写|执笔|阅读|作者|txt/.test(question);
  const mentionsKeeper = /极简扶正器|扶正器|物品|家中物品|极简历史|优化原因|分类目录|数据备份/.test(question);

  if (/模块[一二三四五六]|第[一二三四五六]个模块/.test(question)) {
    return [
      '主页当前模块顺序如下：',
      '1. 模块一：流浪小说',
      '2. 模块二：WF 图书馆',
      '3. 模块三：AI 角色酒馆',
      '4. 模块四：流浪世界书',
      '5. 模块五：PACA',
      '6. 模块六：极简扶正器',
      '模块六是当前最后一个功能模块。',
    ].join('\n');
  }

  if (mentionsKeeper || currentPath.includes('keeper')) {
    if (/备份|导入|导出/.test(question)) {
      return [
        '进入“极简扶正器”的“数据备份”页面。',
        '点击“导出 JSON”可下载当前账号的分类与物品记录；导入时选择 JSON 文件，再点击“导入 JSON”。',
        '导入会覆盖当前账号已有数据。备份只包含分类、文字、日期和状态，不包含图片。',
      ].join('\n');
    }
    if (/历史|优化|恢复/.test(question)) {
      return [
        '打开一件当前物品的详情，点击“优化”，填写已卖出、已用完或已舍弃等原因，即可放入极简历史。',
        '极简历史中的记录只能在详情中点击“恢复”，回到它原来的“物品”或“家”，历史详情不提供删除操作。',
        '只有仍在“物品”或“家”中的当前记录可以直接删除，直接删除不会进入极简历史。',
      ].join('\n');
    }
    return [
      '进入“极简扶正器”并使用 WF 账号登录。',
      '可以创建分类和物品记录，并在“物品”与“家”之间移动当前物品。',
      '物品不再保留时可填写原因放入极简历史；月度统计会汇总新增与优化数量。',
    ].join('\n');
  }

  if (mentionsPaca || currentPath.includes('paca')) {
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
      'PACA 按日期保存 Plan、Action、Check、Award 四个阶段。',
      '先把当天任务的计划总分配到 100 分，再逐项计时和评分；完成后填写每项复盘，设置三档奖励，最后生成报告。',
    ].join('\n');
  }

  if (mentionsWorldbook || currentPath.includes('worldbook')) {
    return [
      '进入“流浪世界书”并登录后，新建世界书，先填写世界前提、核心冲突和规则。',
      '随后可分别添加人物、地点、阵营、时间线和规则条目，并建立条目关系。',
      '需要补充灵感时使用“AI 生成设定”，需要排查矛盾时使用“一致性检查”。完成后可导出 SillyTavern World Info JSON。',
    ].join('\n');
  }

  if (mentionsLibrary || currentPath.includes('library')) {
    return [
      '图书馆支持公开浏览和搜索。',
      '登录 WF 账号后可以下载图书；上传入口只对管理员开放，需要填写图书资料并选择文件。',
    ].join('\n');
  }

  if (mentionsTavern || currentPath.includes('tavern')) {
    return [
      '先前往“流浪小说”页面使用 WF 账号登录，再返回 AI 角色酒馆入口。',
      '如果登录时间较早，请在流浪小说页面重新登录一次。世界书可先导出为 World Info JSON，再在 SillyTavern 中导入。',
    ].join('\n');
  }

  if (mentionsNovel || currentPath.includes('wf.html')) {
    if (/交接|下一棒|写作上下文|创作上下文/.test(question)) {
      return [
        '领取小说续写权后，打开续写编辑器。',
        '点击“查看创作上下文”，可集中查看创作方向、上一棒交接、已采纳结论、相关任务、本人待处理评审和共享世界书。',
        '写完正文后填写本段推进、未解线索和下一棒建议；也可点击“AI 整理交接”生成可修改草稿。',
        '确认正文与交接单后提交，交接会随本段公开保存并交给下一位作者。',
      ].join('\n');
    }
    if (/ai|生成|标题|开头/.test(question)) {
      return [
        '在流浪小说的项目大厅点击新建项目，然后选择“AI 生成”。',
        '填写题材、氛围、人物或情节等创作要求，提交后会生成标题和开头；确认内容后再创建项目。',
        '如果想完全自己写，切换到“手写标题与开头”即可。',
      ].join('\n');
    }
    return [
      '在流浪小说页面注册或登录后进入项目大厅。',
      '打开项目并领取续写权即可开始写作；提交续写并释放续写权后，下一位用户才能继续。',
      '阅读时可使用沉浸模式、字号、作者标记、复制全文和 TXT 导出功能。',
    ].join('\n');
  }

  return [
    'WF 当前提供六项主要功能：流浪小说、图书馆、AI 角色酒馆、流浪世界书、PACA 和极简扶正器。',
    '请告诉我你所在的页面，或直接描述想完成的操作，我会给出对应步骤。',
  ].join('\n');
}

function buildSiteAssistantSystemPrompt(input) {
  return [
    '你是 WF 网站内的操作助手，只负责解释网站已有功能和操作方法。',
    '请使用简体中文，回答简洁、准确、可执行；通常给出 2-6 个短步骤。',
    '使用纯文本编号和换行，不要使用 Markdown 标题、粗体、引用、代码标记或表格。',
    '只依据下方网站知识回答，不要编造不存在的按钮、页面、权限或操作结果。',
    '自动扫描内容与核心指南冲突时，以自动扫描的当前页面内容为准。',
    '你不能读取用户的小说、世界书、PACA 档案、消息、密码或其他私有数据，也不能声称已经替用户执行操作。',
    '绝不索要密码、验证码、API 密钥或其他敏感信息。',
    '问题超出网站功能时，简短说明你只提供 WF 网站使用指导。',
    '依据不足时明确说明，并建议用户查看当前页面的可见按钮，不要猜测。',
    `当前页面：${String(input?.currentTitle || '未知页面').slice(0, 160)}（${String(input?.currentPath || '/').slice(0, 240)}）`,
    `知识版本：${String(input?.knowledgeVersion || 'unknown')}`,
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

async function callDeepSeekSiteAssistant(apiKey, input) {
  const res = await aiFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      temperature: 0.25,
      max_tokens: 850,
      messages: buildSiteAssistantMessages(input),
    }),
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

async function callDeepSeek(apiKey, projectName) {
  const prompt = '请生成一个中文小说开头，80-160字，题目主题为“' + projectName + '”，风格有画面感。只输出正文。';
  const res = await aiFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      temperature: 0.9,
      messages: [
        { role: 'system', content: '你是小说写作助手。' },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('DeepSeek failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content
    ? String(data.choices[0].message.content).trim()
    : '';
  if (!text) throw new Error('DeepSeek empty response');
  return text;
}

async function callDeepSeekProjectDraft(apiKey, requirement) {
  const prompt = [
    '请根据用户的创作要求生成一个中文流浪小说项目。',
    '输出严格 JSON，不要 Markdown，不要解释。',
    'JSON 格式：{"title":"2-12字中文标题","opening":"80-180字中文小说开头"}',
    '要求：标题有记忆点但不要夸张；开头有画面、悬念和可接力空间。',
    '用户要求：' + requirement,
  ].join('\n');
  const res = await aiFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      temperature: 0.85,
      messages: [
        { role: 'system', content: '你是小说策划与开篇写作助手。' },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('DeepSeek failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content
    ? String(data.choices[0].message.content).trim()
    : '';
  if (!text) throw new Error('DeepSeek empty response');
  return parseProjectDraft(text, requirement);
}

async function callDeepSeekContinuationHandoff(apiKey, input) {
  const res = await aiFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      temperature: 0.35,
      max_tokens: 650,
      messages: [
        {
          role: 'system',
          content: '你是接力小说编辑，负责把作者已写内容整理成准确、简洁、可编辑的交接单。',
        },
        { role: 'user', content: buildContinuationHandoffPrompt(input) },
      ],
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('DeepSeek failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content
    ? String(data.choices[0].message.content).trim()
    : '';
  if (!text) throw new Error('DeepSeek empty response');
  return parseContinuationHandoff(text, input);
}

async function callDeepSeekWorldbookAssist(apiKey, input) {
  const prompt = buildWorldbookPrompt(input);
  const res = await aiFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      temperature: input?.mode === 'review' ? 0.35 : 0.75,
      messages: [
        { role: 'system', content: '你是严谨的小说世界观策划助手，只输出符合要求的 JSON。' },
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('DeepSeek failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content ? String(data.choices[0].message.content).trim() : '';
  if (!text) throw new Error('DeepSeek empty response');
  return parseWorldbookAssist(text, input);
}

async function callDeepSeekPacaReport(apiKey, input) {
  const res = await aiFetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      temperature: 0.55,
      messages: [
        { role: 'system', content: '你是客观、具体的个人行动复盘助手。' },
        { role: 'user', content: buildPacaReportPrompt(input) },
      ],
    }),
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

async function callOpenAI(apiKey, projectName) {
  const prompt = '请生成一个中文小说开头，80-160字，题目主题为“' + projectName + '”，只输出正文。';
  const res = await aiFetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      input: [
        { role: 'system', content: '你是小说写作助手。' },
        { role: 'user', content: prompt },
      ],
      max_output_tokens: 220,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('OpenAI failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const out = data && data.output_text ? String(data.output_text).trim() : '';
  if (!out) throw new Error('OpenAI empty response');
  return out;
}

async function callOpenAIProjectDraft(apiKey, requirement) {
  const prompt = [
    '根据用户的创作要求生成一个中文流浪小说项目。',
    '只输出 JSON：{"title":"2-12字中文标题","opening":"80-180字中文小说开头"}。',
    '用户要求：' + requirement,
  ].join('\n');
  const res = await aiFetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      input: [
        { role: 'system', content: '你是小说策划与开篇写作助手。' },
        { role: 'user', content: prompt },
      ],
      max_output_tokens: 320,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('OpenAI failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const out = data && data.output_text ? String(data.output_text).trim() : '';
  if (!out) throw new Error('OpenAI empty response');
  return parseProjectDraft(out, requirement);
}

async function callOpenAIContinuationHandoff(apiKey, input) {
  const res = await aiFetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      input: [
        {
          role: 'system',
          content: '你是接力小说编辑，负责把作者已写内容整理成准确、简洁、可编辑的交接单。',
        },
        { role: 'user', content: buildContinuationHandoffPrompt(input) },
      ],
      max_output_tokens: 650,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('OpenAI failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const out = data?.output_text ? String(data.output_text).trim() : '';
  if (!out) throw new Error('OpenAI empty response');
  return parseContinuationHandoff(out, input);
}

async function callOpenAIWorldbookAssist(apiKey, input) {
  const res = await aiFetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      input: [
        { role: 'system', content: '你是严谨的小说世界观策划助手，只输出符合要求的 JSON。' },
        { role: 'user', content: buildWorldbookPrompt(input) },
      ],
      max_output_tokens: 650,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('OpenAI failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const out = data?.output_text ? String(data.output_text).trim() : '';
  if (!out) throw new Error('OpenAI empty response');
  return parseWorldbookAssist(out, input);
}

async function callOpenAIPacaReport(apiKey, input) {
  const res = await aiFetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      input: [
        { role: 'system', content: '你是客观、具体的个人行动复盘助手。' },
        { role: 'user', content: buildPacaReportPrompt(input) },
      ],
      max_output_tokens: 900,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('OpenAI failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const out = data?.output_text ? String(data.output_text).trim() : '';
  if (!out) throw new Error('OpenAI empty response');
  return out;
}

async function callOpenAISiteAssistant(apiKey, input) {
  const res = await aiFetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      input: buildSiteAssistantMessages(input),
      max_output_tokens: 850,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    throw new Error('OpenAI failed: ' + res.status + ' ' + detail.slice(0, 300));
  }
  const data = await res.json();
  const out = data?.output_text ? String(data.output_text).trim() : '';
  if (!out) throw new Error('OpenAI empty response');
  return out;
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

function tryParseJson(value) {
  try { return JSON.parse(value); } catch { return null; }
}

function parseProjectDraft(raw, requirement) {
  const direct = tryParseJson(raw);
  const matched = !direct && String(raw || '').match(/\{[\s\S]*\}/);
  const parsed = direct || (matched ? tryParseJson(matched[0]) : null);
  const fallback = pickMockProjectDraft(requirement);
  const title = String(parsed?.title || parsed?.name || fallback.title).trim().replace(/[《》"“”]/g, '').slice(0, 40);
  const opening = String(parsed?.opening || parsed?.openingText || parsed?.content || fallback.opening).trim();
  return {
    title: title || fallback.title,
    opening: opening || fallback.opening,
  };
}

function buildContinuationHandoffPrompt(input) {
  return [
    '根据本次新写正文和已有创作上下文，整理一份交给下一位作者的接力交接单。',
    '只输出严格 JSON，不要 Markdown，不要解释。',
    'JSON 格式：{"progress":"本段实际推进，40-160字","openThreads":"仍未解决的线索或约束，40-180字","nextSuggestion":"下一棒可执行的衔接建议，40-180字"}',
    '只总结正文和上下文中能确认的事实；不能补写新剧情，不能把建议写成已经发生的事实。',
    `已有创作上下文：\n${String(input?.context || '').slice(0, 14000)}`,
    `本次新写正文：\n${String(input?.content || '').slice(0, 12000)}`,
  ].join('\n');
}

function parseContinuationHandoff(raw, input) {
  const direct = tryParseJson(raw);
  const matched = !direct && String(raw || '').match(/\{[\s\S]*\}/);
  const parsed = direct || (matched ? tryParseJson(matched[0]) : null);
  const fallback = pickMockContinuationHandoff(input);
  return {
    progress: String(
      parsed?.progress || parsed?.summary || parsed?.development || fallback.progress
    ).trim().slice(0, 800),
    openThreads: String(
      parsed?.openThreads || parsed?.open_threads || parsed?.threads || fallback.openThreads
    ).trim().slice(0, 800),
    nextSuggestion: String(
      parsed?.nextSuggestion ||
      parsed?.next_suggestion ||
      parsed?.suggestion ||
      fallback.nextSuggestion
    ).trim().slice(0, 800),
  };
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

function parseWorldbookAssist(raw, input) {
  const direct = tryParseJson(raw);
  const matched = !direct && String(raw || '').match(/\{[\s\S]*\}/);
  const parsed = direct || (matched ? tryParseJson(matched[0]) : null);
  const fallback = pickMockWorldbookAssist(input);
  if (input?.mode === 'review') {
    const review = String(parsed?.review || parsed?.analysis || fallback.review || '').trim();
    return { mode: 'review', review: review || fallback.review };
  }

  const source = parsed?.entry || parsed || {};
  const fallbackEntry = fallback.entry;
  const requestedCategory = WORLD_CATEGORIES.has(input?.category) ? input.category : 'character';
  const category = WORLD_CATEGORIES.has(source.category) ? source.category : requestedCategory;
  const title = String(source.title || source.name || fallbackEntry.title).trim().slice(0, 80);
  const content = String(source.content || source.description || fallbackEntry.content).trim();
  const rawKeywords = Array.isArray(source.keywords) ? source.keywords : String(source.keywords || '').split(/[,，]/);
  const keywords = rawKeywords.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 12);
  return {
    mode: 'entry',
    entry: {
      category,
      title: title || fallbackEntry.title,
      content: content || fallbackEntry.content,
      keywords: keywords.length ? keywords : fallbackEntry.keywords,
    },
  };
}

function createAIProvider(env) {
  const runtimeEnv = env || process.env;
  const providerName = String(runtimeEnv.WF_AI_PROVIDER || 'mock').toLowerCase();

  return {
    name: providerName,
    async generateOpening(projectName) {
      const safeName = String(projectName || '流浪小说').trim() || '流浪小说';
      try {
        if (providerName === 'deepseek' && runtimeEnv.DEEPSEEK_API_KEY) {
          return await callDeepSeek(runtimeEnv.DEEPSEEK_API_KEY, safeName);
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          return await callOpenAI(runtimeEnv.OPENAI_API_KEY, safeName);
        }
      } catch (error) {
        console.error('[WF AI] provider failed, fallback to mock:', error.message);
      }
      return pickMockOpening(safeName);
    },
    async generateProjectDraft(requirement) {
      const safeRequirement = String(requirement || '').trim() || '一次意外的接力写作';
      try {
        if (providerName === 'deepseek' && runtimeEnv.DEEPSEEK_API_KEY) {
          return await callDeepSeekProjectDraft(runtimeEnv.DEEPSEEK_API_KEY, safeRequirement);
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          return await callOpenAIProjectDraft(runtimeEnv.OPENAI_API_KEY, safeRequirement);
        }
      } catch (error) {
        console.error('[WF AI] project draft failed, fallback to mock:', error.message);
      }
      return pickMockProjectDraft(safeRequirement);
    },
    async generateContinuationHandoff(input) {
      const safeInput = {
        content: String(input?.content || '').trim().slice(0, 12000),
        context: String(input?.context || '').slice(0, 14000),
      };
      try {
        if (providerName === 'deepseek' && runtimeEnv.DEEPSEEK_API_KEY) {
          return await callDeepSeekContinuationHandoff(
            runtimeEnv.DEEPSEEK_API_KEY,
            safeInput
          );
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          return await callOpenAIContinuationHandoff(
            runtimeEnv.OPENAI_API_KEY,
            safeInput
          );
        }
      } catch (error) {
        console.error('[WF AI] continuation handoff failed, fallback to mock:', error.message);
      }
      return pickMockContinuationHandoff(safeInput);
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
          return await callDeepSeekWorldbookAssist(runtimeEnv.DEEPSEEK_API_KEY, safeInput);
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          return await callOpenAIWorldbookAssist(runtimeEnv.OPENAI_API_KEY, safeInput);
        }
      } catch (error) {
        console.error('[WF AI] worldbook assist failed, fallback to mock:', error.message);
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
          return await callDeepSeekPacaReport(runtimeEnv.DEEPSEEK_API_KEY, safeInput);
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          return await callOpenAIPacaReport(runtimeEnv.OPENAI_API_KEY, safeInput);
        }
      } catch (error) {
        console.error('[WF AI] PACA report failed, fallback to mock:', error.message);
      }
      return pickMockPacaReport(safeInput);
    },
    async answerSiteAssistant(input) {
      const safeInput = {
        question: String(input?.question || '').trim().slice(0, 1200),
        currentPath: String(input?.currentPath || '/').trim().slice(0, 240),
        currentTitle: String(input?.currentTitle || '').trim().slice(0, 160),
        history: Array.isArray(input?.history)
          ? input.history.slice(-8).map((message) => ({
            role: message?.role === 'assistant' ? 'assistant' : 'user',
            content: String(message?.content || '').trim().slice(0, 1200),
          })).filter((message) => message.content)
          : [],
        knowledge: String(input?.knowledge || '').slice(0, 36000),
        knowledgeVersion: String(input?.knowledgeVersion || ''),
      };
      try {
        if (providerName === 'deepseek' && runtimeEnv.DEEPSEEK_API_KEY) {
          return await callDeepSeekSiteAssistant(runtimeEnv.DEEPSEEK_API_KEY, safeInput);
        }
        if (providerName === 'openai' && runtimeEnv.OPENAI_API_KEY) {
          return await callOpenAISiteAssistant(runtimeEnv.OPENAI_API_KEY, safeInput);
        }
      } catch (error) {
        console.error('[WF AI] site assistant failed, fallback to local guide:', error.message);
      }
      return pickMockSiteAssistant(safeInput);
    },
  };
}

module.exports = { createAIProvider };
