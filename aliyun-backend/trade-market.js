const { SYMBOL, INDEXES, MARKET_INDEX, instrument, clock } = require('./trade-engine');

const QUOTE_BASE = 'https://qt.gtimg.cn/';
const HISTORY_BASE = 'https://web.ifzq.gtimg.cn/appstock/app/';
const SEARCH_BASE = 'https://smartbox.gtimg.cn/s3/';
const decoder = new TextDecoder('gb18030');
const QUOTE_TTL = 7000;
const quoteCache = new Map();
const dataCache = new Map();
const requests = new Map();

const cents = (s) => Math.round((Number(s) || 0) * 100);
const day = (s) => s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
const time = (s) => s.slice(0, 2) + ':' + s.slice(2, 4);
const shareUnit = (symbol) => symbol.startsWith('sh68') ? 1 : 100;
const stockType = (symbol, type) => /^GP-A(?:-|$)/.test(type) || (symbol.startsWith('bj') && type === 'GP');

async function fetchBytes(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://gu.qq.com/' },
    signal: AbortSignal.timeout(6500),
  });
  if (!response.ok) throw new Error('Market upstream HTTP ' + response.status);
  return response.arrayBuffer();
}

function remember(cache, key, value, max) {
  cache.delete(key);
  cache.set(key, { value, at: Date.now() });
  if (cache.size > max) cache.delete(cache.keys().next().value);
}

function fetchOnce(key, load) {
  if (!requests.has(key)) requests.set(key, Promise.resolve().then(load).finally(() => requests.delete(key)));
  return requests.get(key);
}

async function memo(key, ttl, load, backupAge = 0) {
  const old = dataCache.get(key);
  if (old && Date.now() - old.at < ttl) return old.value;
  try {
    return await fetchOnce(key, async () => {
      const value = await load();
      remember(dataCache, key, value, 120);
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
    date, time: hour, timestamp: Date.parse(date + 'T' + hour + '+08:00'), tick: parts[30],
    fetchedAt: Date.now(),
  };
}

async function quotes(symbols) {
  const keys = [...new Set(symbols)].filter(x => SYMBOL.test(x)).sort();
  const missing = keys.filter(key => Date.now() - (quoteCache.get(key)?.at || 0) > QUOTE_TTL);
  const groups = [];
  for (let i = 0; i < missing.length; i += 60) groups.push(missing.slice(i, i + 60));
  await Promise.all(groups.map(group => fetchOnce('quote:' + group.join(','), async () => {
    const raw = decoder.decode(await fetchBytes(QUOTE_BASE + 'q=' + group.join(',')));
    const found = new Map();
    for (const [, symbol, fields] of raw.matchAll(/v_([a-z0-9]+)="([^"]*)";/g)) {
      const quote = parseQuote(symbol, fields.split('~'));
      if (quote) found.set(symbol, quote);
    }
    for (const key of group) {
      const latest = found.get(key);
      const old = quoteCache.get(key)?.value;
      if (!old || (latest && latest.timestamp >= old.timestamp)) remember(quoteCache, key, latest || null, 800);
    }
  }).catch(() => {})));
  return Object.fromEntries(keys.flatMap(key => {
    const quote = quoteCache.get(key)?.value;
    return quote ? [[key, quote]] : [];
  }));
}

function parseMinutes(rows, factor) {
  let prevVolume = 0;
  return rows.flatMap(row => {
    const [label, px, cumVolume, amount] = row.split(' ');
    const hhmm = Number(label);
    if (hhmm < 930 || hhmm > 1500 || (hhmm > 1130 && hhmm < 1300) || !cents(px)) return [];
    const vol = Number(cumVolume) * factor || 0;
    const size = Math.max(0, vol - prevVolume);
    prevVolume = vol;
    return [{ hhmm, time: time(label), price: cents(px), volume: size, totalVolume: vol, amount: Number(amount) || 0 }];
  });
}

async function history(symbol) {
  return memo('tape:' + symbol, 45_000, async () => {
    const raw = JSON.parse(await fetchBytes(HISTORY_BASE + 'day/query?code=' + symbol).then(bytes => new TextDecoder().decode(bytes)));
    const item = raw.data?.[symbol];
    if (!Array.isArray(item?.data)) return [];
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
  return memo('daily:' + symbol, 60_000, async () => {
    const raw = JSON.parse(await fetchBytes(HISTORY_BASE + 'kline/kline?param=' + symbol + ',day,,,85')
      .then(bytes => new TextDecoder().decode(bytes)));
    const items = raw.data?.[symbol]?.day || [];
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

function historicalQuote(quote, rows, prev, cursor) {
  const items = rows.filter(row => row.hhmm <= cursor.hhmm);
  const latest = items.at(-1);
  if (!latest) return null;
  const prices = items.map(x => x.price);
  const price = latest.price;
  prev ||= prices[0];
  const pct = instrument(quote.symbol).limit;
  const upper = Math.round(prev * (100 + pct) / 100);
  const lower = Math.round(prev * (100 - pct) / 100);
  const liquidity = latest.hhmm === cursor.hhmm ? Math.floor(latest.volume * 0.05) : 0;
  return {
    symbol: quote.symbol, name: quote.name, board: quote.board, stock: quote.stock,
    price, date: cursor.date, time: latest.time, tick: cursor.date + ':' + latest.hhmm,
    prev, open: prices[0], high: Math.max(...prices), low: Math.min(...prices),
    change: price - prev, percent: 100 * (price - prev) / prev,
    volume: latest.totalVolume, amount: latest.amount,
    upper: quote.stock ? Math.max(upper, ...prices) : 0, lower: quote.stock ? Math.min(lower, ...prices) : 0,
    bids: liquidity && price > lower ? [[price, liquidity]] : [],
    asks: liquidity && price < upper ? [[price, liquidity]] : [],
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
  const suggested = await memo('search:' + keyword, 120_000, async () => {
    const url = new URL(SEARCH_BASE);
    url.search = new URLSearchParams({ v: '1', q: keyword, t: 'all' });
    const raw = new TextDecoder().decode(await fetchBytes(url));
    const payload = raw.trim().match(/^v_hint\s*=\s*("(?:[^"\\]|\\.)*")\s*;?$/)?.[1];
    if (!payload) return [];
    return JSON.parse(payload).split('^').slice(0, 15).flatMap(item => {
      const [market, code, , , type] = item.split('~');
      const symbol = market + code;
      return stockType(symbol, type || '') && SYMBOL.test(symbol) ? [symbol] : [];
    });
  });
  const candidates = [...suggested];
  if (/^\d{6}$/.test(keyword)) {
    for (const market of ['sh', 'sz', 'bj']) {
      const symbol = market + keyword;
      if (SYMBOL.test(symbol)) candidates.push(symbol);
    }
  }
  return Object.values(await quotes(candidates)).filter(item => item.stock);
}

module.exports = { quotes, history, daily, completedSessions, historicalQuote, replaySource, search };
