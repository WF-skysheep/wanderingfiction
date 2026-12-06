const { SYMBOL, INDEXES, MARKET_INDEX, instrument, clock } = require('./trade-engine');

const QUOTE_BASE = 'https://qt.gtimg.cn/';
const HISTORY_BASE = 'https://web.ifzq.gtimg.cn/appstock/app/';
const SEARCH_BASE = 'https://smartbox.gtimg.cn/s3/';
const decoder = new TextDecoder('gb18030');
const utf8Decoder = new TextDecoder();
const QUOTE_TTL = 7000;
const QUOTE_MAX_AGE = 5 * 60_000;
const MAX_MARKET_BYTES = 2 * 1024 * 1024;
const quoteCache = new Map();
const tapeCache = new Map();
const dailyCache = new Map();
const searchCache = new Map();
const requests = new Map();
const quoteInFlight = new Map();

const cents = (s) => Math.round((Number(s) || 0) * 100);
const day = (s) => s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
const time = (s) => s.slice(0, 2) + ':' + s.slice(2, 4);
const shareUnit = (symbol) => symbol.startsWith('sh68') ? 1 : 100;
const stockType = (symbol, type) => /^GP-A(?:-|$)/.test(type) || (symbol.startsWith('bj') && type === 'GP');

async function readBoundedBytes(response, maxBytes) {
  const lengthHeader = Number(response.headers?.get('content-length'));
  if (Number.isFinite(lengthHeader) && lengthHeader > maxBytes) {
    throw new Error('Market upstream response too large');
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = await response.arrayBuffer();
    if (buf.byteLength > maxBytes) throw new Error('Market upstream response too large');
    return buf;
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
        throw new Error('Market upstream response too large');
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
  return merged.buffer;
}

async function fetchBytes(url, maxBytes = MAX_MARKET_BYTES) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://gu.qq.com/' },
    redirect: 'manual',
    signal: AbortSignal.timeout(6500),
  });
  if (response.status >= 300 && response.status < 400) {
    throw new Error('Market upstream redirect rejected: HTTP ' + response.status);
  }
  if (!response.ok) throw new Error('Market upstream HTTP ' + response.status);
  return readBoundedBytes(response, maxBytes);
}

function remember(cache, key, value, max) {
  cache.delete(key);
  cache.set(key, { value, at: Date.now() });
  if (cache.size > max) cache.delete(cache.keys().next().value);
}

function getCached(cache, key) {
  const entry = cache.get(key);
  if (!entry) return undefined;
  // True LRU promotion on read
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

function fetchOnce(key, load) {
  if (!requests.has(key)) requests.set(key, Promise.resolve().then(load).finally(() => requests.delete(key)));
  return requests.get(key);
}

async function memo(cache, max, key, ttl, load, backupAge = 0) {
  const old = getCached(cache, key);
  if (old && Date.now() - old.at < ttl) return old.value;
  try {
    return await fetchOnce(key, async () => {
      const value = await load();
      remember(cache, key, value, max);
      return value;
    });
  } catch (error) {
    if (old && Date.now() - old.at < backupAge) return old.value;
    throw error;
  }
}

function parseQuote(symbol, parts) {
  if (!parts[1] || parts[2] !== symbol.slice(2) || !/^\d{14}$/.test(parts[30])) return null;
  const date = day(parts[30]);
  const hhmm = parts[30].slice(8, 12);
  const hour = time(hhmm) + ':' + parts[30].slice(12, 14);
  const timestamp = Date.parse(date + 'T' + hour + '+08:00');
  if (!Number.isFinite(timestamp)) return null;
  const stock = stockType(symbol, parts[61] || '') && !INDEXES.includes(symbol);
  const rawVolume = Number(parts[36]) || 0;
  const rawAmount = Number(parts[35]?.split('/')[2]) || Number(parts[37]) * 10_000 || 0;
  const inferredUnit = rawAmount && rawVolume && Number(parts[3]) ? (rawAmount / rawVolume / Number(parts[3]) > 50 ? 100 : 1) : shareUnit(symbol);
  const depth = (offset) => Array.from({ length: 5 }, (_, i) => offset + 2 * i)
    .map(i => [cents(parts[i]), (Number(parts[i + 1]) || 0) * inferredUnit])
    .filter(([p, v]) => p > 0 && v > 0);
  return {
    symbol, stock, name: parts[1].trim(), board: stock ? instrument(symbol).board : '指数',
    price: cents(parts[3]), prev: cents(parts[4]), open: cents(parts[5]), change: cents(parts[31]),
    percent: Number(parts[32]) || 0, high: cents(parts[33]), low: cents(parts[34]),
    volume: rawVolume * inferredUnit, amount: rawAmount, turnover: Number(parts[38]) || null,
    upper: cents(parts[47]), lower: cents(parts[48]), bids: depth(9), asks: depth(19),
    date, time: hour, timestamp, tick: parts[30],
    fetchedAt: Date.now(),
  };
}

async function quotes(symbols) {
  const keys = [...new Set(symbols)].filter(x => SYMBOL.test(x)).sort();
  const now = Date.now();
  const pendingPromises = new Set();
  const missing = [];
  for (const key of keys) {
    const entry = quoteCache.get(key);
    if (entry && now - entry.at <= QUOTE_TTL) continue;
    const inflight = quoteInFlight.get(key);
    if (inflight) {
      pendingPromises.add(inflight);
    } else {
      missing.push(key);
    }
  }

  for (let i = 0; i < missing.length; i += 60) {
    const group = missing.slice(i, i + 60);
    const promise = (async () => {
      const raw = decoder.decode(await fetchBytes(QUOTE_BASE + 'q=' + group.join(',')));
      const found = new Map();
      for (const [, symbol, fields] of raw.matchAll(/v_([a-z0-9]+)="([^"]*)";/g)) {
        const quote = parseQuote(symbol, fields.split('~'));
        if (quote) found.set(symbol, quote);
      }
      const refreshedAt = Date.now();
      for (const key of group) {
        const latest = found.get(key);
        const oldEntry = quoteCache.get(key);
        const old = oldEntry?.value;
        if (latest && (!old || latest.timestamp >= old.timestamp)) {
          remember(quoteCache, key, latest, 800);
        } else if (old) {
          // Bump poll timestamp to prevent hot-looping when upstream lags,
          // while preserving old.fetchedAt for strict live-trade freshness checks.
          oldEntry.at = refreshedAt;
        } else {
          remember(quoteCache, key, null, 800);
        }
      }
    })().catch(() => {}).finally(() => {
      for (const key of group) {
        if (quoteInFlight.get(key) === promise) quoteInFlight.delete(key);
      }
    });
    for (const key of group) quoteInFlight.set(key, promise);
    pendingPromises.add(promise);
  }

  if (pendingPromises.size) {
    await Promise.all(pendingPromises);
  }

  const cutoff = Date.now() - QUOTE_MAX_AGE;
  return Object.fromEntries(keys.flatMap(key => {
    const quote = quoteCache.get(key)?.value;
    if (!quote || quote.fetchedAt < cutoff) return [];
    return [[key, quote]];
  }));
}

function parseMinutes(rows, factor) {
  let prevVolume = 0;
  return rows.flatMap(row => {
    if (typeof row !== 'string') return [];
    const [label, px, cumVolume, amount] = row.split(' ');
    if (!/^\d{4}$/.test(label)) return [];
    const hhmm = Number(label);
    const price = cents(px);
    if (hhmm < 930 || hhmm > 1500 || (hhmm > 1130 && hhmm < 1300) || !price) return [];
    const vol = Number(cumVolume) * factor || 0;
    const size = Math.max(0, vol - prevVolume);
    prevVolume = vol;
    return [{ hhmm, time: time(label), price, volume: size, totalVolume: vol, amount: Number(amount) || 0 }];
  });
}

async function history(symbol) {
  if (!SYMBOL.test(symbol)) throw new Error('Invalid market symbol');
  return memo(tapeCache, 200, 'tape:' + symbol, 45_000, async () => {
    const raw = JSON.parse(utf8Decoder.decode(await fetchBytes(HISTORY_BASE + 'day/query?code=' + symbol)));
    const item = raw.data?.[symbol];
    if (!Array.isArray(item?.data)) {
      throw new Error('Invalid history payload for ' + symbol);
    }
    const info = item.qt?.[symbol];
    const quote = info ? parseQuote(symbol, info) : null;
    const factor = quote?.volume / Number(info?.[36]) || shareUnit(symbol);
    return item.data.filter(row => /^\d{8}$/.test(row.date) && Array.isArray(row.data))
      .map(row => ({ date: day(row.date), rows: parseMinutes(row.data, factor) }))
      .filter(row => row.rows.length)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, 7 * 86_400_000);
}

async function daily(symbol) {
  if (!SYMBOL.test(symbol)) throw new Error('Invalid market symbol');
  return memo(dailyCache, 200, 'daily:' + symbol, 60_000, async () => {
    const raw = JSON.parse(utf8Decoder.decode(await fetchBytes(HISTORY_BASE + 'kline/kline?param=' + symbol + ',day,,,85')));
    const items = raw.data?.[symbol]?.day;
    if (!Array.isArray(items)) {
      throw new Error('Invalid daily payload for ' + symbol);
    }
    const factor = shareUnit(symbol);
    return items.map(([date, open, close, high, low, volume]) =>
      ({ date, open: cents(open), close: cents(close), high: cents(high), low: cents(low), volume: Number(volume) * factor || 0 }));
  }, 7 * 86_400_000);
}

async function completedSessions() {
  const now = clock();
  const tape = await history(MARKET_INDEX);
  return tape.filter(d => d.rows.at(-1)?.hhmm === 1500 &&
    (d.date < now.date || (d.date === now.date && now.hhmm >= 1500))).map(d => d.date);
}

function buildReplayQuote(quote, latest, open, high, low, prev, cursor) {
  const price = latest.price;
  const basePrev = prev || open;
  const pct = instrument(quote.symbol).limit;
  const upper = Math.round(basePrev * (100 + pct) / 100);
  const lower = Math.round(basePrev * (100 - pct) / 100);
  const liquidity = latest.hhmm === cursor.hhmm ? Math.floor(latest.volume * 0.05) : 0;
  return {
    symbol: quote.symbol, name: quote.name, board: quote.board, stock: quote.stock,
    price, date: cursor.date, time: latest.time, tick: cursor.date + ':' + latest.hhmm,
    prev: basePrev, open, high, low,
    change: price - basePrev, percent: 100 * (price - basePrev) / basePrev,
    volume: latest.totalVolume, amount: latest.amount,
    upper: quote.stock ? Math.max(upper, high) : 0, lower: quote.stock ? Math.min(lower, low) : 0,
    bids: liquidity && price > lower ? [[price, liquidity]] : [],
    asks: liquidity && price < upper ? [[price, liquidity]] : [],
  };
}

function historicalQuote(quote, rows, prev, cursor) {
  let latest = null;
  let open = 0;
  let high = -Infinity;
  let low = Infinity;
  for (const row of rows) {
    if (row.hhmm > cursor.hhmm) break;
    if (!latest) open = row.price;
    if (row.price > high) high = row.price;
    if (row.price < low) low = row.price;
    latest = row;
  }
  if (!latest) return null;
  return buildReplayQuote(quote, latest, open, high, low, prev, cursor);
}

function createReplayQuoteStepper(source) {
  let index = 0;
  let latest = null;
  let open = 0;
  let high = -Infinity;
  let low = Infinity;
  const rows = source.rows || [];
  return function stepTo(cursor) {
    while (index < rows.length && rows[index].hhmm <= cursor.hhmm) {
      const row = rows[index++];
      if (!latest) open = row.price;
      if (row.price > high) high = row.price;
      if (row.price < low) low = row.price;
      latest = row;
    }
    if (!latest) return null;
    return buildReplayQuote(source.quote, latest, open, high, low, source.prev, cursor);
  };
}

async function replaySource(symbol, date, knownQuote) {
  const quote = knownQuote || (await quotes([symbol]))[symbol];
  if (!quote) return null;
  const tape = await history(symbol);
  const session = tape.find(d => d.date === date);
  const prior = tape.filter(d => d.date < date).at(-1);
  const prev = quote.date === date && quote.prev ? quote.prev :
    prior?.rows.at(-1)?.price || (await daily(symbol)).filter(d => d.date < date).at(-1)?.close;
  return { quote, rows: session?.rows || [], prev };
}

async function search(keyword) {
  const normalized = String(keyword || '').trim().toLowerCase();
  const suggested = await memo(searchCache, 200, 'search:' + normalized, 120_000, async () => {
    const url = new URL(SEARCH_BASE);
    url.search = new URLSearchParams({ v: '1', q: normalized, t: 'all' });
    const raw = utf8Decoder.decode(await fetchBytes(url));
    const payload = raw.trim().match(/^v_hint\s*=\s*("(?:[^"\\]|\\.)*")\s*;?$/)?.[1];
    if (!payload) return [];
    return JSON.parse(payload).split('^').slice(0, 15).flatMap(item => {
      const [market, code, , , type] = item.split('~');
      const symbol = market + code;
      return stockType(symbol, type || '') && SYMBOL.test(symbol) ? [symbol] : [];
    });
  });
  const candidates = [...suggested];
  if (/^\d{6}$/.test(normalized)) {
    for (const market of ['sh', 'sz', 'bj']) {
      const symbol = market + normalized;
      if (SYMBOL.test(symbol)) candidates.push(symbol);
    }
  }
  return Object.values(await quotes(candidates)).filter(item => item.stock);
}

module.exports = {
  quotes, history, daily, completedSessions, historicalQuote, createReplayQuoteStepper,
  replaySource, search, parseQuote, parseMinutes,
};
