const { INDEXES, MARKET_INDEX } = require('./trade-engine');
const { createNewsSource } = require('./trade-news');

const PHASES = [
  { id: 'morning', title: '盘前趋势推测', hhmm: 845, time: '08:45' },
  { id: 'midday', title: '午间市场要闻', hhmm: 1145, time: '11:45' },
  { id: 'evening', title: '晚间大盘总结', hhmm: 1800, time: '18:00' },
];
const LABELS = {
  sh000001: '上证指数', sz399001: '深证成指', sz399006: '创业板指', sh000688: '科创50',
};
const PRICE_SOURCE = { title: '腾讯财经行情', url: 'https://gu.qq.com/sh000001' };
const CALENDAR_SOURCE = { title: '上海证券交易所休市安排', url: 'https://www.sse.com.cn/disclosure/dealinstruc/closed/' };
const n = (c) => (c / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (p) => (p > 0 ? '+' : '') + p.toFixed(2) + '%';
const move = (end, base) => base ? 100 * (end - base) / base : null;
const mins = (hhmm) => Math.floor(hhmm / 100) * 60 + hhmm % 100;

function indexBase(symbol, history, date) {
  const previous = history.filter(row => row.date < date);
  const last = previous.at(-1);
  if (!last?.close) return null;
  const five = previous.slice(-5);
  return {
    symbol, name: LABELS[symbol], date: last.date, price: last.close, prev: previous.at(-2)?.close,
    percent: move(last.close, previous.at(-2)?.close),
    high: last.high, low: last.low,
    average5: five.length === 5 ? five.reduce((sum, item) => sum + item.close, 0) / five.length : null,
    change5: five.length === 5 ? move(last.close, five[0].close) : null,
  };
}

function intraday(symbol, day, rows, tape, date, time, quote) {
  const priorDate = rows.filter(row => row.date < date).at(-1)?.date;
  const prev = quote?.date === date && quote.prev > 0 ? quote.prev : rows.find(row => row.date === priorDate)?.close;
  const session = tape.find(item => item.date === date);
  const slice = session?.rows.filter(row => row.hhmm <= time) || [];
  const minute = slice.at(-1);
  const bar = rows.find(row => row.date === date);
  const quoteClosed = quote?.date === date && quote.time >= '15:00';
  if (time === 1130 && minute?.hhmm < 1129) return null;
  if (time === 1500 && minute?.hhmm !== 1500 && !quoteClosed) return null;
  const latest = time === 1500
    ? (bar?.close || minute?.price || (quoteClosed ? quote?.price : null))
    : minute?.price;
  if (!latest || !prev) return null;
  const reference = tape.find(item => item.date === priorDate)?.rows.filter(row => row.hhmm <= time).at(-1);
  const high = time === 1500 && bar?.high
    ? bar.high
    : (slice.length ? Math.max(...slice.map(row => row.price)) : (quoteClosed ? quote?.high : null));
  const low = time === 1500 && bar?.low
    ? bar.low
    : (slice.length ? Math.min(...slice.map(row => row.price)) : (quoteClosed ? quote?.low : null));
  return {
    symbol, name: LABELS[symbol], date, price: latest, prev, percent: move(latest, prev),
    high: high > 0 && Number.isFinite(high) ? high : null,
    low: low > 0 && Number.isFinite(low) ? low : null,
    amount: minute?.amount || null, amountChange: minute?.amount && reference?.amount ? move(minute.amount, reference.amount) : null,
    versusMorning: time === 1500 ? move(latest, slice.filter(row => row.hhmm <= 1130).at(-1)?.price) : null,
    previousSession: day?.date,
  };
}

function marketBreadth(indexes) {
  const tracked = indexes.filter(item => item.percent !== null);
  const up = tracked.filter(item => item.percent > 0).length;
  const down = tracked.filter(item => item.percent < 0).length;
  return { up, down, text: tracked.length + ' 个跟踪指数中 ' + up + ' 涨、' + down + ' 跌' +
    (tracked.length > up + down ? '、' + (tracked.length - up - down) + ' 平' : '') + '。' };
}

function morning(indexes) {
  const main = indexes.find(x => x.symbol === MARKET_INDEX);
  const { up, down, text } = marketBreadth(indexes);
  const trend = main.average5 && main.price > main.average5 && up >= 3 ? '偏强' :
    main.average5 && main.price < main.average5 && down >= 3 ? '偏弱' : '震荡';
  return {
    headline: '盘前基准情景 · ' + trend,
    summary: '上一交易日（' + main.date + '）上证指数收于 ' + n(main.price) + ' 点，' +
      (main.percent === null ? '' : '涨跌幅 ' + pct(main.percent) + '。') +
      text + (main.average5 ? '上证指数近五个交易日平均收盘为 ' + n(main.average5) + ' 点。' : ''),
    points: [
      { title: '转强条件', text: '若上证指数站上前一交易日高点 ' + n(main.high) + '，且至少三个跟踪指数转涨，偏强情景更有依据。' },
      { title: '转弱条件', text: '若跌破前一交易日低点 ' + n(main.low) + '，且至少三个跟踪指数下跌，偏弱情景更有依据。' },
      { title: '开盘后核对', text: '观察 9:30–10:30 的涨跌一致性和相对昨日同期的成交额。判断只使用开盘前可获得的数据。' },
    ],
  };
}

function intradaySummary(phase, indexes) {
  const main = indexes.find(x => x.symbol === MARKET_INDEX);
  const breadth = marketBreadth(indexes);
  const close = phase.id === 'evening';
  const amount = main.amountChange === null ? '上证指数成交额同口径比较暂缺。' :
    '上证指数行情口径成交额较上一交易日' + (close ? '全天' : '上午同期') + ' ' + pct(main.amountChange) + '。';
  const followThrough = breadth.up >= 3 ? '多数跟踪指数上涨' : breadth.down >= 3 ? '多数跟踪指数下跌' : '主要指数走势分化';
  const different = indexes.find(x => x.symbol === 'sz399006');
  const points = [{ title: '量能比较', text: amount }];
  if (different?.percent != null) points.push({ title: '指数对比',
    text: '创业板指 ' + pct(different.percent) + '，较上证指数' + (different.percent >= main.percent ? '高 ' : '低 ') +
      Math.abs(different.percent - main.percent).toFixed(2) + ' 个百分点。' });
  if (close && main.versusMorning !== null) {
    points.push({ title: '午后走势', text: '上证指数收盘相对午间价格 ' + pct(main.versusMorning) + '。' });
  } else if (!close && main.high && main.low) {
    points.push({ title: '下午关注', text: '对照上午高低点 ' + n(main.high) + ' / ' + n(main.low) + '，观察突破时其他指数与成交额是否同步。' });
  }
  return {
    headline: (close ? '收盘表现 · ' : '上午盘面 · ') + followThrough,
    summary: '上证指数' + (close ? '收于 ' : '午间报 ') + n(main.price) + ' 点，涨跌幅 ' + pct(main.percent) + '。' + breadth.text,
    points,
  };
}

function createReports({ db, feed, journal, getTime, schedule = true, loadPage }) {
  const newsSource = createNewsSource(db, loadPage);
  db.exec(`CREATE TABLE IF NOT EXISTS trade_market_briefs (
    date TEXT NOT NULL, phase TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY(date,phase)
  );`);
  const phases = db.prepare('SELECT phase,data FROM trade_market_briefs WHERE date=?');
  const dates = db.prepare('SELECT DISTINCT date FROM trade_market_briefs ORDER BY date DESC LIMIT 90');
  const store = db.prepare('INSERT OR IGNORE INTO trade_market_briefs(date,phase,data) VALUES (?,?,?)');
  let running;
  let closeChecked = '';

  async function generate(stamp) {
    const available = new Set(phases.all(stamp.date).map(row => row.phase));
    const pending = PHASES.filter(phase => phase.hhmm <= stamp.hhmm && !available.has(phase.id));
    if (!pending.length) return;
    await newsSource.scan(stamp);
    const planned = await newsSource.scheduledTrading(stamp);
    const previous = {};
    const current = {};
    const tapes = {};
    const market = pending.some(x => x.id !== 'morning') && planned !== false
      ? await feed.quotes(INDEXES).catch(() => ({})) : {};
    await Promise.all(INDEXES.map(async symbol => {
      const [bars, tape] = await Promise.allSettled([
        feed.daily(symbol),
        pending.some(x => x.id !== 'morning') && planned !== false ? feed.history(symbol) : [],
      ]);
      current[symbol] = bars.status === 'fulfilled' ? bars.value : [];
      previous[symbol] = indexBase(symbol, current[symbol], stamp.date);
      tapes[symbol] = tape.status === 'fulfilled' ? tape.value : [];
    }));

    for (const phase of pending) {
      const beforeOpen = phase.id === 'morning';
      const limit = phase.id === 'midday' ? 1130 : 1500;
      const priorRows = Object.values(previous).filter(Boolean);
      if (!previous[MARKET_INDEX] || priorRows.length < 3) continue;
      const thisSession = beforeOpen ? [] : INDEXES.map(symbol =>
        intraday(symbol, previous[symbol], current[symbol], tapes[symbol], stamp.date, limit, market[symbol])).filter(Boolean);
      const exact = thisSession.some(row => row.symbol === MARKET_INDEX) && thisSession.length >= 3;
      const isClosed = planned === false || (!beforeOpen && !exact && stamp.hhmm >= 1700 &&
        planned === null && priorRows.length >= 3 && market[MARKET_INDEX]?.date < stamp.date);
      if (!beforeOpen && !exact && !isClosed) continue;
      const indexes = beforeOpen || isClosed ? priorRows : thisSession;
      const info = isClosed ? {
        headline: 'A 股休市', summary: '以下为上一交易日（' + previous[MARKET_INDEX].date + '）的市场表现。',
        points: [],
      } : beforeOpen ? morning(indexes) : intradaySummary(phase, indexes);
      const cutoff = phase.time;
      const items = newsSource.news(stamp.date, cutoff, phase.id === 'midday' ? 8 : 5);
      const report = { ...info, date: stamp.date, phase: phase.id, indexes, news: items,
        sources: [PRICE_SOURCE, CALENDAR_SOURCE], cutoff, generatedAt: stamp.time.slice(0, 5),
        backfill: mins(stamp.hhmm) - mins(phase.hhmm) > 15,
        status: isClosed ? 'closed' : beforeOpen && planned === null ? 'unconfirmed' : 'trading',
      };
      store.run(stamp.date, phase.id, JSON.stringify(report));
    }
  }

  async function closeAccounts(stamp) {
    const bucket = stamp.date + ':' + (stamp.hhmm >= 1515 ? 'close' : 'morning');
    if (bucket === closeChecked) return;
    const sessions = await feed.completedSessions();
    if (!sessions.length) return;
    for (const date of sessions) {
      if (date < stamp.date || stamp.hhmm >= 1515) journal.closeLive(date, date === stamp.date);
    }
    if (sessions.includes(stamp.date) || stamp.hhmm < 1515 || !stamp.weekday || await newsSource.scheduledTrading(stamp) === false) {
      closeChecked = bucket;
    }
  }

  function tick() {
    if (!running) {
      const stamp = getTime();
      running = Promise.allSettled([
        generate(stamp),
        (async () => { await closeAccounts(stamp); await journal.review(); })(),
        stamp.hhmm >= 730 && stamp.hhmm < 1810 ? newsSource.scan(stamp) : null,
      ]).then(results => {
        for (const result of results) {
          if (result.status === 'rejected') {
            console.error('[trade] brief worker:', result.reason?.message || String(result.reason));
          }
        }
      }).finally(() => { running = null; });
    }
    return running;
  }

  let startupTimer = null;
  let intervalTimer = null;
  if (schedule) {
    startupTimer = setTimeout(() => void tick(), 1200);
    startupTimer.unref();
    intervalTimer = setInterval(() => void tick(), 55_000);
    intervalTimer.unref();
  }

  function stop() {
    if (startupTimer) clearTimeout(startupTimer);
    if (intervalTimer) clearInterval(intervalTimer);
    startupTimer = null;
    intervalTimer = null;
  }

  function read(date) {
    return {
      date, today: getTime().date, dates: dates.all().map(row => row.date),
      phases: PHASES, reports: Object.fromEntries(phases.all(date).map(row => [row.phase, JSON.parse(row.data)])),
    };
  }
  return { read, tick, stop };
}

module.exports = { createReports };
