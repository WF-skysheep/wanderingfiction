const path = require('path');
require('dotenv').config({
  path: process.env.WF_ENV_FILE || path.join(__dirname, '.env'),
  override: true,
  quiet: true,
});
const { createApp } = require('./wf-app');
const { openDatabase, runMigrations } = require('./db');
const {
  createAIProvider,
  DEFAULT_DEEPSEEK_MODEL,
  DEFAULT_DEEPSEEK_BASE_URL,
  resolveDeepSeekReasoningEffort,
} = require('./ai-provider');
const { createRateLimiter } = require('./rate-limit');
const { createTradeRouter } = require('./trade-app');

const PORT = Number(process.env.PORT || process.env.ALIYUN_API_PORT || 8788);
const HOST = process.env.HOST || '127.0.0.1';
const IS_PROD = String(process.env.NODE_ENV || '').toLowerCase() === 'production';
const DB_PATH = process.env.WF_DB_PATH || path.join(process.cwd(), 'aliyun-backend', 'data', 'wf.db');
const CORS_ORIGIN = process.env.CORS_ORIGIN || process.env.WF_CORS_ORIGIN || '';
const MAX_CITY_NAME_LENGTH = 80;
const CITY_INTRO_CACHE_VERSION = 'v2';
const AI_REQUEST_TIMEOUT_MS = 55 * 1000;
const DEEPSEEK_MODEL = String(process.env.DEEPSEEK_MODEL || DEFAULT_DEEPSEEK_MODEL).trim() || DEFAULT_DEEPSEEK_MODEL;
const DEEPSEEK_REASONING_EFFORT = resolveDeepSeekReasoningEffort(process.env.DEEPSEEK_REASONING_EFFORT);
const DEEPSEEK_BASE_URL = String(process.env.DEEPSEEK_BASE_URL || DEFAULT_DEEPSEEK_BASE_URL).trim().replace(/\/+$/, '') || DEFAULT_DEEPSEEK_BASE_URL;
const SHANGHAI_DATE_FORMATTER = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
let cleanedCityCacheCycle = '';
const cityIntroInFlight = new Map();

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
const readCityIntro = db.prepare('SELECT intro, model FROM city_intro_cache WHERE cycle_key = ? AND city = ? AND country = ?');
const deleteOldCityIntros = db.prepare('DELETE FROM city_intro_cache WHERE cycle_key NOT GLOB ?');
const saveCityIntro = db.prepare(
  `INSERT INTO city_intro_cache (cycle_key, city, country, intro, model, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(cycle_key, city, country) DO UPDATE SET
     intro = excluded.intro,
     model = excluded.model,
     updated_at = excluded.updated_at`
);

const app = createApp({
  db,
  aiProvider: createAIProvider(process.env),
  corsOrigin: CORS_ORIGIN,
  siteRoot: process.env.WF_SITE_ROOT || path.resolve(__dirname, '..'),
});


// 城市介绍无需登录却会消耗上游 API 额度，按 IP 限流防刷。
const cityIntroLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20, message: '请求过于频繁，请稍后再试' });

const tradeRouter = createTradeRouter({ db });
app.use('/trade/api', tradeRouter);

app.get('/health', (_req, res) => {
  try {
    const check = db.prepare('SELECT 1 AS ok').get();
    if (!check || check.ok !== 1) throw new Error('unexpected health result');
  } catch (err) {
    console.error('[ALIYUN BACKEND] health db check failed:', err);
    return res.status(503).json({ ok: false, service: 'aliyun-backend', error: 'database_unavailable' });
  }
  return res.json({
    ok: true,
    service: 'aliyun-backend',
    wf: true,
    worldbooks: false,
    worldbookArchiveOnly: true,
    paca: true,
    lifeProgress: true,
    assistant: true,
    creatorWorkspace: true,
    creatorNotifications: true,
    paragraphComments: true,
    continuationRevisions: true,
    projectSubscriptions: true,
    writerLockAutoRelease: true,
    worldbookCanonLock: false,
    writingAwards: true,
    emailAuth: true,
    writingPractice: true,
    inkPerks: true,
    aiModel: DEEPSEEK_MODEL,
    aiReasoningEffort: DEEPSEEK_REASONING_EFFORT,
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

    if (cleanedCityCacheCycle !== cycleKey) {
      deleteOldCityIntros.run(`${cycleKey}:*`);
      cleanedCityCacheCycle = cycleKey;
    }

    // Namespace stored rows by requested model, even when the result is a fallback.
    const storageCycle = `${cycleKey}:${model}`;
    const cached = readCityIntro.get(storageCycle, city, country);
    if (cached && cached.intro) {
      return res.json({
        intro: cached.intro,
        model: cached.model || 'cached',
        cached: true,
        cycleKey,
      });
    }

    const cacheKey = JSON.stringify([storageCycle, city, country]);
    let pending = cityIntroInFlight.get(cacheKey);
    if (!pending) {
      pending = generateCityIntro({ city, country, cycleKey, storageCycle, model })
        .finally(() => cityIntroInFlight.delete(cacheKey));
      cityIntroInFlight.set(cacheKey, pending);
    }

    const result = await pending;
    if (result.error) return res.status(result.status).json(result.error);
    return res.json({ ...result, cached: false, cycleKey });
  } catch (error) {
    console.error('[city-intro] unexpected error:', error);
    return res.status(500).json(
      IS_PROD
        ? { error: 'Internal server error' }
        : { error: 'Internal server error', detail: String(error?.message || error) }
    );
  }
});

// 统一错误处理：拦截非法 JSON / 不支持的 Content-Encoding 等中间件错误，避免向客户端暴露堆栈。
app.use((err, _req, res, _next) => {
  if (!err) return res.status(500).json({ error: 'Internal server error' });
  const status = Number(err.statusCode || err.status) || 500;
  if (status >= 400 && status < 500) {
    let message = 'Bad request';
    if (err.type === 'entity.parse.failed') message = 'Invalid JSON request body';
    else if (err.type === 'entity.too.large') message = 'Request body too large';
    else if (err.expose && err.message) message = err.message;
    return res.status(status).json({ error: message });
  }
  console.error('[ALIYUN BACKEND] unhandled error:', err);
  return res.status(500).json({ error: 'Internal server error' });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`[ALIYUN BACKEND] running on http://${HOST}:${PORT}`);
  console.log(`[ALIYUN BACKEND] db: ${DB_PATH}`);
});

const digestScheduler = app.emailDigest && process.env.WF_DISABLE_EMAIL_SCHEDULER !== '1'
  ? app.emailDigest.startScheduler()
  : null;

let shuttingDown = false;
function gracefulShutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[ALIYUN BACKEND] received ${signal}, shutting down...`);
  try {
    digestScheduler?.stop?.();
  } catch (err) {
    console.error('[ALIYUN BACKEND] digestScheduler.stop failed:', err);
  }
  try {
    tradeRouter.stop?.();
  } catch (err) {
    console.error('[ALIYUN BACKEND] tradeRouter.stop failed:', err);
  }
  const forceCloseTimer = setTimeout(() => {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
  }, 3000);
  if (typeof forceCloseTimer.unref === 'function') forceCloseTimer.unref();

  const forceExitTimer = setTimeout(() => {
    console.error('[ALIYUN BACKEND] forced exit after timeout');
    process.exit(1);
  }, 5000);
  if (typeof forceExitTimer.unref === 'function') forceExitTimer.unref();

  server.close(() => {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch (err) {
      console.error('[ALIYUN BACKEND] wal_checkpoint failed:', err);
    }
    try {
      db.pragma('optimize');
    } catch (err) {
      console.error('[ALIYUN BACKEND] pragma optimize failed:', err);
    }
    try {
      db.close();
    } catch (err) {
      console.error('[ALIYUN BACKEND] db.close failed:', err);
    }
    process.exit(exitCode);
  });
  if (typeof server.closeIdleConnections === 'function') {
    server.closeIdleConnections();
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM', 0));
process.on('SIGINT', () => gracefulShutdown('SIGINT', 0));
process.on('unhandledRejection', (reason) => {
  console.error('[ALIYUN BACKEND] unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[ALIYUN BACKEND] uncaughtException:', err);
  gracefulShutdown('uncaughtException', 1);
});

async function generateCityIntro({ city, country, cycleKey, storageCycle, model }) {
  let content = '';
  if (process.env.DEEPSEEK_API_KEY) {
    const systemPrompt = [
      '你是城市文化向导。',
      '请用简体中文写一段约200字（180-230字）城市介绍。',
      '内容应包含：地理位置、历史文化、城市气质、旅行亮点。',
      '不要使用标题、列表、Markdown，不要加引号。',
    ].join('\n');
    const userPrompt = `城市：${city}${country ? `（${country}）` : ''}`;
    let upstream;
    let raw = '';
    try {
      const thinkingEnabled = DEEPSEEK_REASONING_EFFORT !== 'none';
      const upstreamPayload = {
        model: DEEPSEEK_MODEL,
        max_tokens: 4096,
        reasoning_effort: DEEPSEEK_REASONING_EFFORT,
        thinking: { type: thinkingEnabled ? 'enabled' : 'disabled' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };
      if (!thinkingEnabled) upstreamPayload.temperature = 0.7;
      upstream = await fetch(`${DEEPSEEK_BASE_URL}/chat/completions`, {
        method: 'POST',
        redirect: 'error',
        signal: aiRequestSignal(),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
        },
        body: JSON.stringify(upstreamPayload),
      });
      raw = await upstream.text();
    } catch (err) {
      console.error('[city-intro] DeepSeek fetch failed:', err?.message || err);
      return {
        status: 502,
        error: IS_PROD
          ? { error: '城市介绍服务暂时不可用，请稍后再试' }
          : { error: 'DeepSeek fetch failed', detail: String(err?.message || err) },
      };
    }
    if (!upstream.ok) {
      console.error(`[city-intro] DeepSeek request failed (${upstream.status}):`, raw.slice(0, 500));
      return {
        status: upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
        error: IS_PROD
          ? { error: '城市介绍服务暂时不可用，请稍后再试' }
          : { error: `DeepSeek request failed: ${upstream.status}`, detail: raw },
      };
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      console.error('[city-intro] DeepSeek non-JSON response:', raw.slice(0, 300));
      return {
        status: 502,
        error: IS_PROD
          ? { error: '城市介绍服务返回异常，请稍后再试' }
          : { error: 'DeepSeek returned invalid JSON', detail: String(err?.message || err) },
      };
    }
    content = String(data?.choices?.[0]?.message?.content || '').trim();
  }

  const intro = content ? normalizeCityIntro(content) : buildCityIntroFallback(city, country);
  const finalModel = content ? DEEPSEEK_MODEL : 'fallback';
  // Another request may have advanced the cache to the next day while this one was pending.
  if (cleanedCityCacheCycle === cycleKey) {
    const now = new Date().toISOString();
    saveCityIntro.run(storageCycle, city, country, intro, finalModel, now, now);
  }
  return { intro, model: finalModel };
}

function normalizeModel(input) {
  const raw = typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (!raw || raw === 'flash' || raw === 'deepseek-flash') return DEEPSEEK_MODEL;
  if (raw === 'chat' || raw === 'deepseek-chat') return 'deepseek-chat';
  if (raw === 'reasoner' || raw === 'resoner' || raw === 'deepseek-reasoner') return 'deepseek-reasoner';
  return DEEPSEEK_MODEL;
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

function getShanghaiDateKey() {
  return `${SHANGHAI_DATE_FORMATTER.format(new Date())}-${CITY_INTRO_CACHE_VERSION}`;
}
