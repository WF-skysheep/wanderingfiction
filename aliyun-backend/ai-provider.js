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
  const android = Boolean(input?.android);
  const mentionsPaca = /paca|计划|计时|打分|评分|复盘|奖励|报告/.test(question);
  const mentionsWorldbook = /世界书|世界观|人物|地点|阵营|时间线|一致性|json/.test(question);
  const mentionsNovel = /流浪小说|小说|项目|开头|续写|执笔|阅读|作者|txt/.test(question);
  if (/图书馆|酒馆|sillytavern|扶正器/.test(question)) {
    return '此功能已下线。现有功能包括流浪小说、流浪世界书和 PACA。';
  }

  if (/沉浸阅读|沉浸模式/.test(question)) return '沉浸阅读只显示正文。如要看评论或回复，请退出沉浸阅读，回到作品详情。';
  if (/续写|写作参考|查看上文|交接|下一棒|超时|死锁/.test(question)) return '领取续写权后进入编辑器。电脑在左侧选择段落查看上文，右侧写正文；手机可以展开上文，选好段落，看完收起继续写。若连续 24 小时未继续编辑，续写权会自动释放，草稿仍保存在账号中。';
  if (/写作奖励|写作勋章|字数奖励|称号|连更|徽章/.test(question)) {
    return '流浪小说已接入写作勋章与称号系统：按已发布小说正文的不含空白有效字数（500 字至 50 万字）和连续创作天数（3 天至 365 天）解锁里程碑，自动追溯历史已发布正文且每档仅可解锁一次。可在流浪小说顶部点击“写作勋章”查看进度并佩戴或卸下称号。';
  }
  if (/作品回响|读者反馈|有帮助/.test(question)) {
    return '作品回响功能已全面下线移除。如需针对作品或段落发表反馈，请直接在对应段落下方使用评论和回复功能。';
  }
  if (/创作者社区|共创招募|追更|创作者名片/.test(question)) {
    return '在流浪小说中打开“创作者社区”，包含发现创作者、追更与动态、我的主页三个视图，可关注创作者、管理追更作品及编辑个人名片。';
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
    return '打开小说详情里的“协作室”，只保留世界书和创作团队：前者查看作品设定，后者管理成员、邀请及招募。';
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
      '在“公开世界书”可以直接浏览和搜索其他作者主动公开的设定。',
      '进入“流浪世界书”并登录后，新建世界书，先填写世界前提、核心冲突和规则。',
      '随后可分别添加人物、地点、阵营、时间线和规则条目，并建立条目关系。',
      '需要补充灵感时使用“AI 生成设定”，需要排查矛盾时使用“一致性检查”。完成后可导出设定 JSON。',
    ].join('\n');
  }

  if (mentionsNovel || currentPath.includes('wf.html')) {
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
    android
      ? '安卓端提供流浪小说、流浪世界书和 PACA。'
      : '网页版首页提供流浪小说和流浪世界书入口。PACA 可从原有页面打开。',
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
        android: Boolean(input?.android),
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
