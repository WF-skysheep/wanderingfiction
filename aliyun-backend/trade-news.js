const { clock } = require('./trade-engine');

const MAX_NEWS_BYTES = 3 * 1024 * 1024;
const NEWS_RETENTION_DAYS = 90;
const utf8Decoder = new TextDecoder();

const SOURCES = {
  pboc: { name: '中国人民银行', category: '流动性', url: 'https://www.pbc.gov.cn/zhengcehuobisi/125207/125213/125431/125475/index.html' },
  nbs: { name: '国家统计局', category: '宏观数据', url: 'https://www.stats.gov.cn/sj/zxfb/' },
  sse: { name: '上海证券交易所', category: '交易所公告', url: 'https://www.sse.com.cn/disclosure/announcement/general/index.shtml' },
  cls: { name: '财联社', url: 'https://m.cls.cn/telegraph' },
};
const CALENDAR = 'https://www.sse.com.cn/disclosure/dealinstruc/closed/';
const MACRO = /PMI|采购经理|工业|居民消费价格|生产者价格|就业|经济运行|增加值|固定资产|零售额|利润|房地产|GDP/;
const IMPORTANT = [
  ['宏观政策', /央行|证监会|国常会|货币政策|公开市场|逆回购|降准|降息|财政部|美联储|日本央行|统计局|CPI|PPI|PMI|非农|国债/],
  ['A 股市场', /A股|沪指|深成指|创业板指|两市成交|北向资金|上证指数|深交所|上交所/],
  ['行业动态', /半导体|芯片|集成电路|算力|锂电|光伏|新能源|原油|油价|天然气|稀土|黄金|大宗商品|机器人/],
  ['海外市场', /美股|纳指|标普|日经|恒生|港股|美债|人民币|美元指数|亚洲股市|关税/],
];

const clean = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&(?:nbsp|amp|quot|ldquo|rdquo);/g, m =>
  ({ '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&ldquo;': '“', '&rdquo;': '”' })[m])
  .replace(/\s+/g, ' ').trim();

async function page(url, maxBytes = MAX_NEWS_BYTES) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    redirect: 'manual',
    signal: AbortSignal.timeout(6500),
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error('Redirect rejected: HTTP ' + response.status);
  }
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const lengthHeader = Number(response.headers?.get('content-length'));
  if (Number.isFinite(lengthHeader) && lengthHeader > maxBytes) {
    throw new Error('News page too large');
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw new Error('News page too large');
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('News page too large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return utf8Decoder.decode(merged);
}

function official(source, html) {
  const sourceOrigin = new URL(source.url).origin;
  const entries = [...html.matchAll(/<(li|dd|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi)].flatMap(([, , row]) => {
    const date = row.match(/\b(20\d\d-\d\d-\d\d)\b/)?.[1];
    const a = row.match(/<a\b[^>]*\bhref=(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/a>/i);
    if (!date || !a) return [];
    const href = a[1] || a[2];
    const title = clean(a[3]);
    let link;
    try {
      link = new URL(href, source.url);
    } catch {
      return [];
    }
    if (link.origin !== sourceOrigin || !title) return [];
    if (source === SOURCES.nbs && !MACRO.test(title)) return [];
    if (source === SOURCES.sse && /做市服务|质押券折扣率|基金现金认购/.test(title)) return [];
    return [{
      url: link.href, title, date, time: null, source: source.name, category: source.category, priority: 3,
    }];
  });
  return [...new Map(entries.map(item => [item.url, item])).values()].slice(0, 18);
}

async function enrichOfficial(items, loadPage, isAlreadyEnriched) {
  const candidates = items.slice(0, 4).filter(item => !isAlreadyEnriched?.(item.url));
  await Promise.all(candidates.map(async item => {
    try {
      const html = await loadPage(item.url);
      const published = html.match(/id=["']shijian["'][^>]*>\s*(20\d\d-\d\d-\d\d)\s+(\d\d:\d\d)/i);
      if (published?.[1] === item.date) item.time = published[2];
      const description = html.match(/<meta\s+name=["']Description["']\s+content="([^"]*)"/i)?.[1] || '';
      const operation = description.match(/(?:开展了?|进行了?|操作量为)\s*([\d.]+亿元)\s*([\u4e00-\u9fa5]{0,14}(?:逆回购|正回购|买断式逆回购))操作/);
      const rate = description.match(/(?:隔夜|[\d]+天)\s*([\d.]+%)/)?.[1];
      if (operation) item.summary = operation[2] + '规模 ' + operation[1] + (rate ? '，操作利率 ' + rate : '') + '。';
    } catch { /* Keep the official headline and date when the detail page is unavailable. */ }
  }));
}

function telegraph(html) {
  const json = html.match(/__NEXT_DATA__\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/)?.[1];
  if (!json) throw new Error('roll data unavailable');
  const rolls = JSON.parse(json).props?.initialState?.roll_data;
  if (!Array.isArray(rolls)) throw new Error('invalid roll data');
  return rolls.flatMap(item => {
    if (!Number.isSafeInteger(item.id) || !Number.isFinite(item.ctime) ||
        item.ctime < 1e9 || item.ctime > 1e11 || typeof item.title !== 'string') return [];
    const title = clean(item.title);
    const category = IMPORTANT.find(([, pattern]) => pattern.test(title))?.[0];
    if (!title || !category || /金牌纪要|机构调研|投研精选|概念股|评级|荐股|AI早报|付费/.test(title)) return [];
    const stamp = clock(item.ctime * 1000);
    return [{ title: title.slice(0, 125), url: 'https://www.cls.cn/detail/' + item.id,
      date: stamp.date, time: stamp.time.slice(0, 5), source: SOURCES.cls.name, category,
      priority: item.level === 'A' ? 3 : item.level === 'B' ? 2 : 1 }];
  });
}

function closures(html, year) {
  const result = [];
  const sections = [...html.matchAll(/(20\d\d)年休市安排\s*<\/strong>/g)];
  for (const [i, header] of sections.entries()) {
    if (header[1] !== year) continue;
    const content = html.slice(header.index, sections[i + 1]?.index);
    for (const [, row] of content.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
      const match = clean(row).match(
        /(\d{1,2})月(\d{1,2})日\s*[（(][^）)]+[）)]\s*(?:至\s*(?:(20\d\d)年)?(?:(\d{1,2})月)?(\d{1,2})日\s*[（(][^）)]+[）)])?\s*休市/
      );
      if (!match) continue;
      const startMonth = Number(match[1]);
      const startDay = match[2];
      const endMonth = Number(match[4] || match[1]);
      const endDay = match[5] || match[2];
      const endYear = match[3] || (endMonth < startMonth ? String(Number(year) + 1) : year);
      const format = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      result.push([format(year, startMonth, startDay), format(endYear, endMonth, endDay)]);
    }
  }
  return result;
}

function createNewsSource(db, loadPage = page) {
  db.exec(`CREATE TABLE IF NOT EXISTS trade_report_news (
    url TEXT PRIMARY KEY, date TEXT NOT NULL, observed TEXT NOT NULL, data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS trade_report_news_date ON trade_report_news(date);`);
  const write = db.prepare(`INSERT INTO trade_report_news(url,date,observed,data) VALUES (?,?,?,?)
    ON CONFLICT(url) DO UPDATE SET data=CASE
      WHEN (json_extract(excluded.data,'$.time') IS NULL AND json_extract(trade_report_news.data,'$.time') IS NOT NULL)
        OR (json_extract(excluded.data,'$.summary') IS NULL AND json_extract(trade_report_news.data,'$.summary') IS NOT NULL)
      THEN trade_report_news.data ELSE excluded.data END`);
  const checkEnriched = db.prepare(
    "SELECT 1 FROM trade_report_news WHERE url=? AND (json_extract(data,'$.time') IS NOT NULL OR json_extract(data,'$.summary') IS NOT NULL)"
  );
  const pruneOld = db.prepare('DELETE FROM trade_report_news WHERE date < ?');
  const entries = db.prepare('SELECT observed,data FROM trade_report_news WHERE date BETWEEN ? AND ?');
  const stored = db.transaction((items, stamp) => {
    for (const item of items) write.run(item.url, item.date, stamp.date + ' ' + stamp.time, JSON.stringify(item));
  });
  const calendarCache = new Map();
  const calendarPending = new Map();
  let lastScan = 0;
  let lastPruneDate = '';
  let pending;

  async function scan(stamp) {
    if (stamp.now - lastScan < 8 * 60_000) return;
    if (!pending) {
      pending = Promise.allSettled(Object.entries(SOURCES).map(async ([key, source]) => {
        const html = await loadPage(source.url);
        const items = source === SOURCES.cls ? telegraph(html) : official(source, html);
        if (source === SOURCES.pboc) {
          await enrichOfficial(items, loadPage, (url) => Boolean(checkEnriched.get(url)));
        }
        stored.immediate(items, stamp);
        return key;
      })).then(results => {
        const keys = Object.keys(SOURCES);
        results.forEach((result, idx) => {
          if (result.status === 'rejected') {
            console.warn(`[trade] news source ${keys[idx]} failed:`, result.reason?.message || String(result.reason));
          }
        });
        if (results.some(result => result.status === 'fulfilled')) {
          lastScan = stamp.now;
          if (lastPruneDate !== stamp.date) {
            const cutoff = clock(stamp.now - NEWS_RETENTION_DAYS * 86_400_000).date;
            pruneOld.run(cutoff);
            lastPruneDate = stamp.date;
          }
        }
      }).finally(() => { pending = null; });
    }
    await pending;
  }

  async function scheduledTrading(stamp) {
    if (!stamp.weekday) return false;
    const year = stamp.date.slice(0, 4);
    const old = calendarCache.get(year);
    if (old?.expires > stamp.now) return old.ranges.length ? !old.ranges.some(([a, b]) => a <= stamp.date && stamp.date <= b) : null;
    if (!calendarPending.has(year)) {
      const loader = (async () => {
        let ranges;
        try { ranges = closures(await loadPage(CALENDAR), year); }
        catch { ranges = old?.ranges || []; }
        calendarCache.set(year, { ranges, expires: stamp.now + (ranges.length ? 10 * 3_600_000 : 30 * 60_000) });
        return ranges;
      })().finally(() => calendarPending.delete(year));
      calendarPending.set(year, loader);
    }
    const ranges = await calendarPending.get(year);
    return ranges.length ? !ranges.some(([a, b]) => a <= stamp.date && stamp.date <= b) : null;
  }

  function news(date, cutoff, limit) {
    const start = clock(Date.parse(date + 'T12:00:00+08:00') - 3 * 86_400_000).date;
    const rows = entries.all(start, date).flatMap(({ observed, data }) => {
      const item = JSON.parse(data);
      const eligible = item.date < date || (item.time && item.time <= cutoff) || (!item.time && observed <= date + ' ' + cutoff + ':59');
      return eligible ? [item] : [];
    }).sort((a, b) => b.date.localeCompare(a.date) || b.priority - a.priority || (b.time || '').localeCompare(a.time || ''));
    const chosen = [];
    const groups = {};
    for (const item of rows) {
      if ((groups[item.category] || 0) >= 2 ||
          chosen.some(row => row.title === item.title) ||
          (item.source === SOURCES.pboc.name && chosen.some(row => row.source === item.source))) continue;
      chosen.push(item);
      groups[item.category] = (groups[item.category] || 0) + 1;
      if (chosen.length === limit) break;
    }
    return chosen;
  }

  return { scan, scheduledTrading, news };
}

module.exports = { createNewsSource, closures, official, telegraph };
