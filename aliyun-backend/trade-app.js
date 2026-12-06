const { createHash, randomUUID } = require('node:crypto');
const express = require('express');
const { createRateLimiter } = require('./rate-limit');
const engine = require('./trade-engine');
const market = require('./trade-market');
const { createJournal, runFor } = require('./trade-journal');
const { createReports } = require('./trade-reports');

const { OPEN, MARKET_INDEX, INDEXES, POPULAR, SYMBOL, TradeError } = engine;
const ID = /^[a-f0-9]{32}$/;
const TOKEN = /^[a-f0-9]{64}$/;
const DATE = /^\d{4}-\d\d-\d\d$/;
const POLL_MS = 8_000;
const DORMANT_ACCOUNT_MAX_AGE_MS = 180 * 86_400_000;

function invalid(message, status) {
  throw new TradeError(message, status);
}

function requestedSymbols(value) {
  if (!Array.isArray(value) && typeof value !== 'string') return [];
  const list = Array.isArray(value) ? value.slice(0, 65) : value.split(',', 65);
  return list.filter(x => typeof x === 'string' && SYMBOL.test(x));
}

function symbolParam(value) {
  if (typeof value !== 'string' || !SYMBOL.test(value)) invalid('股票代码无效。');
  return value;
}

function accountKey(body) {
  if (typeof body?.key !== 'string' || !TOKEN.test(body.key)) invalid('模拟账户凭证无效。');
  return createHash('sha256').update(body.key).digest('hex');
}

function accountMode(value) {
  if (value !== 'live' && value !== 'replay') invalid('交易模式无效。');
  return value;
}

function replayStamp(cursor) {
  const text = String(cursor.hhmm).padStart(4, '0');
  return { ...cursor, time: text.slice(0, 2) + ':' + text.slice(2) + ':00' };
}

function advanceMinute(hhmm) {
  if (hhmm === 1130) return 1300;
  return hhmm % 100 === 59 ? hhmm + 41 : hhmm + 1;
}

function createTradeRouter({ db, feed = market, getTime = engine.clock, schedule = true, loadNewsPage } = {}) {
  const router = express.Router();
  db.exec(`CREATE TABLE IF NOT EXISTS trade_sim_accounts (
    key TEXT NOT NULL,
    mode TEXT NOT NULL,
    data TEXT NOT NULL,
    pending INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (key, mode)
  );
  CREATE INDEX IF NOT EXISTS trade_sim_pending ON trade_sim_accounts (mode) WHERE pending = 1;`);
  const accountCols = new Set(db.prepare('PRAGMA table_info(trade_sim_accounts)').all().map(c => c.name));
  if (!accountCols.has('updated_at')) {
    db.exec('ALTER TABLE trade_sim_accounts ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0');
  }

  const journal = createJournal(db, feed);
  const reports = createReports({ db, feed, journal, getTime, schedule, loadPage: loadNewsPage });
  const query = db.prepare('SELECT data, revision FROM trade_sim_accounts WHERE key = ? AND mode = ?');
  const activeAccounts = db.prepare("SELECT key, data FROM trade_sim_accounts WHERE mode = 'live' AND pending = 1");
  const save = db.prepare(`INSERT INTO trade_sim_accounts (key, mode, data, pending, revision, updated_at) VALUES (?, ?, ?, ?, 1, ?)
    ON CONFLICT(key, mode) DO UPDATE SET data = excluded.data, pending = excluded.pending, revision = revision + 1, updated_at = excluded.updated_at`);
  const selectDormant = db.prepare(
    'SELECT key, mode, data FROM trade_sim_accounts WHERE pending = 0 AND updated_at > 0 AND updated_at < ? LIMIT 100'
  );
  const deleteAccount = db.prepare('DELETE FROM trade_sim_accounts WHERE key = ? AND mode = ? AND pending = 0 AND updated_at < ?');

  function load(key, mode) {
    const row = query.get(key, mode);
    return { account: row ? JSON.parse(row.data) : engine.newAccount(), revision: row?.revision || 0 };
  }

  const change = db.transaction((key, mode, apply) => {
    const { account, revision } = load(key, mode);
    const before = { run: runFor(mode, account), cursor: account.cursor,
      pending: account.orders.filter(order => order.status === OPEN) };
    const result = apply(account, revision);
    if (result === false) return { account, revision };
    const stamp = getTime();
    journal.capture(key, mode, account, before, stamp);
    while (account.orders.length > 500) {
      const idx = account.orders.findIndex(order => order.status !== OPEN);
      if (idx < 0) break;
      account.orders.splice(idx, 1);
    }
    if (account.fills.length > 800) account.fills = account.fills.slice(-800);
    save.run(key, mode, JSON.stringify(account), Number(account.orders.some(o => o.status === OPEN)), stamp.now);
    return { account, revision: revision + 1 };
  });

  function summary(result, stamp) {
    return { ...engine.publicAccount(result.account, stamp.date), revision: result.revision };
  }

  let lastPruneDate = '';
  function pruneDormantAccounts(stamp) {
    if (lastPruneDate === stamp.date) return;
    lastPruneDate = stamp.date;
    const cutoff = stamp.now - DORMANT_ACCOUNT_MAX_AGE_MS;
    const candidates = selectDormant.all(cutoff);
    if (!candidates.length) return;
    const pruneTx = db.transaction((rows) => {
      for (const row of rows) {
        try {
          const parsed = JSON.parse(row.data);
          if (parsed?.lots && Object.keys(parsed.lots).length > 0) continue;
        } catch { /* fall through and remove corrupt dormant shell */ }
        deleteAccount.run(row.key, row.mode, cutoff);
      }
    });
    pruneTx.immediate(candidates);
  }

  const poll = async () => {
    const stamp = getTime();
    pruneDormantAccounts(stamp);
    const active = activeAccounts.all();
    if (!active.length) return;
    const parsedActive = [];
    const symbolSet = new Set();
    for (const row of active) {
      try {
        const account = JSON.parse(row.data);
        const openOrders = (account.orders || []).filter(order => order.status === OPEN);
        if (!openOrders.length) continue;
        for (const order of openOrders) {
          if (order.date === stamp.date) symbolSet.add(order.symbol);
        }
        parsedActive.push({ key: row.key, openOrders });
      } catch (error) {
        console.error('[trade] skipping corrupt account during poll:', error?.message || String(error));
      }
    }
    const symbols = [...symbolSet];
    const quotes = engine.continuous(stamp.hhmm) && stamp.weekday && symbols.length
      ? await feed.quotes([MARKET_INDEX, ...symbols]) : {};
    const now = getTime();
    for (const item of parsedActive) {
      const canExpire = item.openOrders.some(o => o.date < now.date || now.hhmm >= 1500);
      const canMatch = item.openOrders.some(o => o.date === now.date && engine.canTradeLive(quotes[o.symbol], now, quotes[MARKET_INDEX]));
      if (!canExpire && !canMatch) continue;
      try {
        change.immediate(item.key, 'live', account => {
          let changed = engine.expire(account, now);
          for (const symbol of new Set(account.orders.filter(o => o.status === OPEN).map(o => o.symbol))) {
            const quote = quotes[symbol];
            if (engine.canTradeLive(quote, now, quotes[MARKET_INDEX])) {
              changed = engine.match(account, quote, now) || changed;
            }
          }
          return changed;
        });
      } catch (error) {
        console.error('[trade] account poll error:', error?.message || String(error));
      }
    }
  };

  let pollTimer = null;
  if (schedule) {
    let polling = false;
    pollTimer = setInterval(async () => {
      if (polling) return;
      polling = true;
      try { await poll(); }
      catch (error) { console.error('[trade] order polling failed:', error?.message || String(error)); }
      finally { polling = false; }
    }, POLL_MS);
    pollTimer.unref();
  }

  router.stop = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    reports.stop?.();
  };

  router.use(createRateLimiter({ max: 160, message: '行情请求较多，请稍候再试。' }));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  function handle(route) {
    return (req, res) => Promise.resolve().then(() => route(req, res)).catch(error => {
      if (error instanceof TradeError) return res.status(error.status).json({ error: error.message });
      console.error('[trade] request failed:', error?.message || String(error));
      return res.status(503).json({ error: '模拟盘服务暂不可用，请稍后重试。' });
    });
  }

  router.get('/market', handle(async (req, res) => {
    const quotes = await feed.quotes([...INDEXES, ...POPULAR, ...requestedSymbols(req.query.symbols)]);
    const stamp = getTime();
    const index = quotes[MARKET_INDEX];
    if (!index) invalid('行情源暂不可用，请稍后重试。', 503);
    const status = engine.session(stamp, index);
    return res.json({ quotes, status, clock: stamp, indexDate: index.date,
      active: status === 'open' && engine.fresh(index, stamp), popular: POPULAR, indexes: INDEXES });
  }));

  router.get('/search', createRateLimiter({ max: 40, message: '搜索请求较多，请稍候再试。' }), handle(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q || q.length > 30 || !/^[\p{Script=Han}a-z0-9* .]+$/iu.test(q)) invalid('请输入股票代码、简称或拼音。');
    res.json({ quotes: await feed.search(q) });
  }));

  router.get('/chart/:symbol', handle(async (req, res) => {
    const symbol = symbolParam(req.params.symbol);
    if (req.query.range === 'day') return res.json({ rows: await feed.daily(symbol) });
    const item = (await feed.history(symbol)).at(-1);
    return res.json(item || { rows: [] });
  }));

  router.get('/sessions', handle(async (_req, res) => {
    res.json({ dates: await feed.completedSessions() });
  }));

  router.get('/briefs', handle((req, res) => {
    const today = getTime().date;
    const date = req.query.date || today;
    if (typeof date !== 'string' || !DATE.test(date) || date > today) invalid('简报日期无效。');
    res.json(reports.read(date));
  }));

  router.post('/journal', handle((req, res) => {
    const key = accountKey(req.body);
    const mode = accountMode(req.body.mode);
    const offset = req.body.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10_000) invalid('日志分页无效。');
    const rows = journal.days(key, mode, offset);
    res.json({ days: rows.slice(0, 30), more: rows.length > 30 });
  }));

  router.post('/journal/day', handle((req, res) => {
    const key = accountKey(req.body);
    const mode = accountMode(req.body.mode);
    const { run, date } = req.body;
    if (typeof run !== 'string' || typeof date !== 'string' || !DATE.test(date)) invalid('日志日期无效。');
    const item = journal.detail(key, mode, run, date);
    if (!item) invalid('该日的操盘日志不存在。', 404);
    res.json(item);
  }));

  router.post('/state', handle((req, res) => {
    const key = accountKey(req.body);
    const mode = accountMode(req.body.mode);
    const now = getTime();
    const result = mode === 'live'
      ? change.immediate(key, mode, account => engine.expire(account, now))
      : load(key, mode);
    res.json(summary(result, result.account.cursor || now));
  }));

  router.post('/order', createRateLimiter({ max: 35 }), handle(async (req, res) => {
    const key = accountKey(req.body);
    const mode = accountMode(req.body.mode);
    const live = mode === 'live';
    const { id, side, qty, price, type } = req.body;
    if (typeof id !== 'string' || !ID.test(id)) invalid('委托编号无效。');
    const symbol = symbolParam(req.body.symbol);
    // Validate core order fields before touching upstream market feeds.
    if (!['buy', 'sell'].includes(side) || !['limit', 'instant'].includes(type)) invalid('委托类型无效。');
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100_000) invalid('单笔数量须为 1 至 100,000 股。');
    if (type === 'limit' && (!Number.isSafeInteger(price) || price <= 0 || price > 10_000_000)) {
      invalid('请填写有效价格，精确到 0.01 元。');
    }

    const current = load(key, mode);
    if (current.account.orders.some(order => order.id === id)) {
      return res.json(summary(current, current.account.cursor || getTime()));
    }
    let quote;
    let index;
    let stamp;
    const cursor = current.account.cursor;
    const journalRun = current.account.journalRun || null;
    if (live) {
      if (!engine.continuous(getTime().hhmm)) invalid('当前非连续竞价时段，可切换到历史回放。');
      const quotes = await feed.quotes([symbol, MARKET_INDEX]);
      quote = quotes[symbol];
      index = quotes[MARKET_INDEX];
      stamp = getTime();
      if (!engine.canTradeLive(quote, stamp, index)) invalid('当前无法确认有效盘中行情，委托未提交。');
    } else {
      if (!cursor || !engine.continuous(cursor.hhmm)) invalid('请把回放推进到连续竞价时段。');
      const source = await feed.replaySource(symbol, cursor.date);
      quote = source && market.historicalQuote(source.quote, source.rows, source.prev, cursor);
      if (!quote?.stock) invalid('该股票在当前回放日期没有可用行情。');
      stamp = replayStamp(cursor);
    }
    const result = change.immediate(key, mode, account => {
      if (account.orders.some(order => order.id === id)) return false;
      if (!live && (
        account.cursor?.date !== cursor.date ||
        account.cursor?.hhmm !== cursor.hhmm ||
        (account.journalRun || null) !== journalRun
      )) {
        invalid('回放时间已变更，请刷新委托信息。', 409);
      }
      engine.expire(account, stamp);
      engine.place(account, { id, side, qty, price, type }, quote, stamp, live);
      return true;
    });
    return res.json(summary(result, stamp));
  }));

  router.post('/cancel', handle((req, res) => {
    const key = accountKey(req.body);
    const mode = accountMode(req.body.mode);
    if (typeof req.body?.id !== 'string' || !ID.test(req.body.id)) invalid('委托编号无效。');
    const stamp = getTime();
    const result = change.immediate(key, mode, account => {
      const expired = mode === 'live' && engine.expire(account, stamp);
      const order = account.orders.find(o => o.id === req.body.id);
      if (!order) invalid('委托不存在。', 404);
      if (order.status !== OPEN) return expired;
      order.status = 'cancelled';
      return true;
    });
    res.json(summary(result, result.account.cursor || stamp));
  }));

  router.post('/replay/start', createRateLimiter({ max: 12 }), handle(async (req, res) => {
    const key = accountKey(req.body);
    const { date } = req.body;
    if (typeof date !== 'string' || !DATE.test(date) || !(await feed.completedSessions()).includes(date)) {
      invalid('该日期的回放目前不可用。');
    }
    const cursor = { date, hhmm: 930 };
    const result = change.immediate(key, 'replay', account => {
      journal.endReplay(key, account, getTime().now);
      Object.assign(account, engine.newAccount(), { cursor, journalRun: randomUUID() });
      return true;
    });
    res.json(summary(result, cursor));
  }));

  router.post('/replay/market', createRateLimiter({ max: 25, message: '回放行情请求较多，请稍候再试。' }), handle(async (req, res) => {
    const key = accountKey(req.body);
    const { account } = load(key, 'replay');
    const cursor = account.cursor;
    if (!cursor) invalid('请先选择一个回放日期。');
    const symbol = symbolParam(req.body.symbol);
    const symbols = [...new Set([symbol, ...INDEXES, ...POPULAR, ...Object.keys(account.lots),
      ...requestedSymbols(req.body.symbols)])];
    const live = await feed.quotes(symbols);
    const all = [];
    for (let i = 0; i < symbols.length; i += 8) {
      const batch = symbols.slice(i, i + 8);
      all.push(...await Promise.allSettled(batch.map(s => live[s] && feed.replaySource(s, cursor.date, live[s]))));
    }
    const quotes = {};
    let rows = [];
    for (const result of all) {
      if (result.status !== 'fulfilled' || !result.value) continue;
      const src = result.value;
      const quote = market.historicalQuote(src.quote, src.rows, src.prev, cursor);
      if (!quote) continue;
      quotes[quote.symbol] = quote;
      if (quote.symbol === symbol) rows = src.rows.filter(row => row.hhmm <= cursor.hhmm);
    }
    let daily = [];
    if (req.body.range === 'day') {
      daily = (await feed.daily(symbol)).filter(row => row.date < cursor.date);
      const quote = quotes[symbol];
      if (quote) daily.push({ date: cursor.date, open: quote.open, close: quote.price,
        high: quote.high, low: quote.low, volume: quote.volume });
    }
    res.json({ quotes, rows, daily, clock: replayStamp(cursor), popular: POPULAR, indexes: INDEXES, status: 'replay' });
  }));

  router.post('/replay/advance', createRateLimiter({ max: 50 }), handle(async (req, res) => {
    const key = accountKey(req.body);
    const { account, revision } = load(key, 'replay');
    const cursor = account.cursor;
    if (!cursor) invalid('请先选择一个回放日期。');
    const nextDay = req.body.step === 'day';
    const steps = [1, 5, 15, 60].includes(req.body.step) ? req.body.step : 0;
    if (!nextDay && !steps) invalid('回放步长无效。');
    if (!nextDay && cursor.hhmm >= 1500) invalid('当日回放已结束，可以进入下一交易日。');
    const dates = await feed.completedSessions();
    if (!dates.includes(cursor.date)) invalid('该回放日期已滚出行情源，请重新开始。');
    const nextDate = dates.find(date => date > cursor.date);
    if (nextDay && !nextDate) invalid('已到最近的完整交易日。');
    const symbols = [...new Set(account.orders.filter(o => o.status === OPEN).map(o => o.symbol))];
    const sources = await Promise.all(symbols.map(async symbol => {
      const source = await feed.replaySource(symbol, cursor.date);
      if (!source || !Array.isArray(source.rows) || !source.rows.length) {
        invalid('部分委托行情暂不可用，回放时间保持原位。', 503);
      }
      return source;
    }));
    const result = change.immediate(key, 'replay', (current, currentRevision) => {
      if (currentRevision !== revision) invalid('回放账户已更新，请重试。', 409);
      const steppers = sources.map(src => market.createReplayQuoteStepper(src));
      let hhmm = cursor.hhmm;
      for (let i = 0; i < (nextDay ? 250 : steps) && hhmm < 1500; i++) {
        hhmm = advanceMinute(hhmm);
        if (!(engine.continuous(hhmm) || hhmm === 1130)) continue;
        const point = { date: cursor.date, hhmm };
        const stamp = replayStamp(point);
        for (const stepTo of steppers) {
          const quote = stepTo(point);
          if (quote) engine.match(current, quote, stamp);
        }
      }
      const end = { date: cursor.date, hhmm };
      engine.expire(current, end);
      current.cursor = nextDay ? { date: nextDate, hhmm: 930 } : end;
      return true;
    });
    if (schedule && (nextDay || result.account.cursor.hhmm >= 1500)) void reports.tick();
    res.json(summary(result, result.account.cursor));
  }));

  return router;
}

module.exports = { createTradeRouter };
