const path = require('path');
require('dotenv').config({
  path: process.env.WF_ENV_FILE || path.join(__dirname, '.env'),
  override: true,
  quiet: true,
});
const { createApp } = require('./wf-app');
const { openDatabase, runMigrations } = require('./db');
const { createAIProvider } = require('./ai-provider');
const { createRateLimiter } = require('./rate-limit');

const PORT = Number(process.env.PORT || process.env.ALIYUN_API_PORT || 8788);
const DB_PATH = process.env.WF_DB_PATH || path.join(process.cwd(), 'aliyun-backend', 'data', 'wf.db');
const CORS_ORIGIN = process.env.CORS_ORIGIN || process.env.WF_CORS_ORIGIN || '*';
const MAX_CITY_NAME_LENGTH = 80;
const CITY_INTRO_CACHE_VERSION = 'v2';
const AI_REQUEST_TIMEOUT_MS = 30 * 1000;
const SHANGHAI_DATE_FORMATTER = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
let cleanedCityCacheCycle = '';

function aiRequestSignal() {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS);
  if (typeof timer.unref === 'function') timer.unref();
  return controller.signal;
}

const db = openDatabase(DB_PATH);
runMigrations(db);
ensureCityIntroCacheTable(db);

const app = createApp({
  db,
  aiProvider: createAIProvider(process.env),
  corsOrigin: CORS_ORIGIN === '*' ? '' : CORS_ORIGIN,
  siteRoot: process.env.WF_SITE_ROOT || path.resolve(__dirname, '..'),
});

app.use((req, res, next) => {
  const reqOrigin = req.headers.origin || '';
  const allowList = String(CORS_ORIGIN || '*').split(',').map((x) => x.trim()).filter(Boolean);

  let allowOrigin = '*';
  if (allowList.length && allowList[0] !== '*') {
    allowOrigin = allowList.includes(reqOrigin) ? reqOrigin : allowList[0];
  } else if (reqOrigin) {
    allowOrigin = reqOrigin;
  }

  res.header('Access-Control-Allow-Origin', allowOrigin);
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  res.header('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.header('Vary', 'Origin');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// 城市介绍无需登录却会消耗上游 API 额度，按 IP 限流防刷。
const cityIntroLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20, message: '请求过于频繁，请稍后再试' });

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'aliyun-backend',
    wf: true,
    library: true,
    worldbooks: true,
    paca: true,
    keeper: true,
    tavern: true,
    assistant: true,
    collaborationTasks: true,
    creatorWorkspace: true,
    creatorNotifications: true,
    collaborationRecruitmentBoard: true,
    writingContext: true,
    continuationHandoffs: true,
    collaborativeOutline: true,
    projectSubscriptions: true,
    projectFeedback: true,
    feedbackWorkflow: true,
  });
});

app.post('/api/city-intro', cityIntroLimiter, async (req, res) => {
  try {
    const city = String(req.body?.city || '').trim();
    const country = String(req.body?.country || '').trim();
    const model = normalizeModel(req.body?.model);
    const cycleKey = getShanghaiDateKey();
    if (!city) return res.status(400).json({ error: 'city is required' });
    if (city.length > MAX_CITY_NAME_LENGTH) return res.status(400).json({ error: `city must be ${MAX_CITY_NAME_LENGTH} characters or fewer` });
    if (country.length > MAX_CITY_NAME_LENGTH) return res.status(400).json({ error: `country must be ${MAX_CITY_NAME_LENGTH} characters or fewer` });

    cleanupOldCityIntroCache(db, cycleKey);
    const cached = db
      .prepare('SELECT intro, model FROM city_intro_cache WHERE cycle_key = ? AND city = ? AND country = ?')
      .get(cycleKey, city, country);
    if (cached && cached.intro) {
      return res.json({
        intro: cached.intro,
        model: cached.model || 'cached',
        cached: true,
        cycleKey,
      });
    }

    let intro = '';
    let finalModel = model;
    if (!process.env.DEEPSEEK_API_KEY) {
      intro = buildCityIntroFallback(city, country);
      finalModel = 'fallback';
    } else {
      const systemPrompt = [
        '你是城市文化向导。',
        '请用简体中文写一段约200字（180-230字）城市介绍。',
        '内容应包含：地理位置、历史文化、城市气质、旅行亮点。',
        '不要使用标题、列表、Markdown，不要加引号。',
      ].join('\n');

      const userPrompt = `城市：${city}${country ? `（${country}）` : ''}`;
      const upstream = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        signal: aiRequestSignal(),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.7,
        }),
      });

      const raw = await upstream.text();
      if (!upstream.ok) {
        return res.status(upstream.status).json({ error: `DeepSeek request failed: ${upstream.status}`, detail: raw });
      }

      const data = JSON.parse(raw);
      const content = String(data?.choices?.[0]?.message?.content || '').trim();
      intro = content ? normalizeCityIntro(content) : buildCityIntroFallback(city, country);
      if (!content) finalModel = 'fallback';
    }

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO city_intro_cache (cycle_key, city, country, intro, model, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(cycle_key, city, country) DO UPDATE SET
         intro = excluded.intro,
         model = excluded.model,
         updated_at = excluded.updated_at`
    ).run(cycleKey, city, country, intro, finalModel, now, now);

    return res.json({ intro, model: finalModel, cached: false, cycleKey });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error', detail: String(error?.message || error) });
  }
});

app.listen(PORT, () => {
  console.log(`[ALIYUN BACKEND] running on http://0.0.0.0:${PORT}`);
  console.log(`[ALIYUN BACKEND] db: ${DB_PATH}`);
});

function normalizeModel(input) {
  const raw = typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (!raw) return 'deepseek-chat';
  if (raw === 'chat' || raw === 'deepseek-chat') return 'deepseek-chat';
  if (raw === 'reasoner' || raw === 'resoner' || raw === 'deepseek-reasoner') return 'deepseek-reasoner';
  return 'deepseek-chat';
}

function buildCityIntroFallback(city, country) {
  const where = country ? `${country}的${city}` : city;
  return `${where}是一座在历史层次与现代节奏之间保持平衡的城市。它的街区肌理往往能看到旧建筑、市场与新商业空间并置，日常生活的细节里带着本地语言、饮食与公共空间习惯。无论是清晨的街景、傍晚的河岸或山海天际线，城市都在不同光线下呈现出独特性格。对于旅行者来说，这里既适合按地标快速打卡，也适合放慢步调，从社区步行、博物馆与咖啡馆中理解这座城市的真实温度。`;
}

function normalizeCityIntro(content) {
  return String(content || '')
    .replace(/\s+/g, ' ')
    .replace(/^["“”]+|["“”]+$/g, '')
    .trim();
}

function ensureCityIntroCacheTable(dbConn) {
  dbConn.exec(`
    CREATE TABLE IF NOT EXISTS city_intro_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cycle_key TEXT NOT NULL,
      city TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT '',
      intro TEXT NOT NULL,
      model TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(cycle_key, city, country)
    );
  `);
}

function cleanupOldCityIntroCache(dbConn, currentCycleKey) {
  if (cleanedCityCacheCycle === currentCycleKey) return;
  dbConn.prepare('DELETE FROM city_intro_cache WHERE cycle_key <> ?').run(currentCycleKey);
  cleanedCityCacheCycle = currentCycleKey;
}

function getShanghaiDateKey() {
  return `${SHANGHAI_DATE_FORMATTER.format(new Date())}-${CITY_INTRO_CACHE_VERSION}`;
}
