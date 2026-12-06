const { MARKET_INDEX, OPEN, publicAccount } = require('./trade-engine');

const RUN = /^(?:live|legacy|[a-f0-9-]{36})$/;
const y = (n) => '¥' + (n / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pc = (n) => n.toFixed(2) + '%';
const unique = (values) => [...new Set(values)];

function fillEntries(fills) {
  const seen = new Map();
  return fills.map(fill => {
    if (fill.seq) return [fill.id + ':' + fill.seq, fill];
    const signature = [fill.id, fill.time, fill.price, fill.qty, fill.fee].join(':');
    const count = (seen.get(signature) || 0) + 1;
    seen.set(signature, count);
    return ['legacy:' + signature + ':' + count, fill];
  });
}

function runFor(mode, account) {
  return mode === 'live' ? 'live' : account.journalRun || 'legacy';
}

async function dailyPrices(feed, date, symbols) {
  const prices = {};
  const failed = new Set();
  for (let i = 0; i < symbols.length; i += 8) {
    await Promise.all(symbols.slice(i, i + 8).map(async symbol => {
      try {
        const history = (await feed.daily(symbol)).filter(x => x.date <= date);
        const last = history.at(-1);
        const prev = history.filter(x => x.date < date).at(-1);
        if (last?.close > 0) prices[symbol] = { close: last.close, prev: prev?.close, date: last.date };
      } catch { failed.add(symbol); }
    }));
  }
  return { prices, failed };
}

function analyze(record, prices) {
  const orders = Object.values(record.orders);
  const fills = Object.values(record.fills);
  const executions = {};
  let fees = 0;
  let buy = 0;
  let sell = 0;
  for (const fill of fills) {
    const line = executions[fill.symbol] ||= { symbol: fill.symbol, name: fill.name, buyQty: 0, sellQty: 0, buy: 0, sell: 0 };
    const amount = fill.qty * fill.price;
    line[fill.side + 'Qty'] += fill.qty;
    line[fill.side] += amount;
    fees += fill.fee;
    if (fill.side === 'buy') buy += amount;
    else sell += amount;
  }
  const positions = new Map((record.positions || []).map(item => [item.symbol, item.total]));
  const hasSnapshot = Number.isSafeInteger(record.cash);
  let endAssets = hasSnapshot ? record.cash : null;
  let openAssets = hasSnapshot ? record.cash + buy - sell + fees : null;
  let largest = null;
  for (const symbol of unique([...positions.keys(), ...Object.keys(executions)])) {
    const end = positions.get(symbol) || 0;
    const line = executions[symbol];
    const start = end - (line?.buyQty || 0) + (line?.sellQty || 0);
    const price = prices[symbol];
    const endValue = end && price ? end * price.close : 0;
    if (end && !price) endAssets = null;
    if (start < 0 || (start && !price?.prev)) openAssets = null;
    if (endAssets !== null) endAssets += endValue;
    if (openAssets !== null && start && price?.prev) openAssets += start * price.prev;
    if (largest === null || endValue > largest.value) {
      largest = { symbol, name: line?.name, value: endValue };
    }
    if (line && price?.date === record.date) line.close = price.close;
  }
  const pnl = endAssets !== null && openAssets !== null ? endAssets - openAssets : null;
  const turnover = openAssets > 0 ? 100 * (buy + sell) / openAssets : null;
  const periodReturn = openAssets > 0 && pnl !== null ? 100 * pnl / openAssets : null;
  const index = prices[MARKET_INDEX];
  const benchmark = index?.date === record.date && index.prev ? 100 * (index.close - index.prev) / index.prev : null;
  const concentration = endAssets > 0 && largest?.value ? 100 * largest.value / endAssets : null;
  const notes = [];
  const filled = orders.filter(order => order.filled > 0).length;
  const missed = orders.filter(order => order.status !== OPEN && order.filled < order.qty).length;
  if (!fills.length) notes.push(orders.length ? '本日有委托、无成交。可以对照当时盘口检查限价是否接近可成交区间。' :
    '本日无委托、无成交。日内资产变化来自原有持仓。');
  if (missed) notes.push(missed + ' 笔委托有未成交余量。复盘时区分主动撤单和收盘到期，再检查限价与成交意愿是否一致。');
  if (fees) notes.push('本日支付 ' + y(fees) + ' 费用，占成交金额 ' + pc(100 * fees / (buy + sell)) + '。开下一笔模拟单前可先估算往返成本。');
  if (concentration >= 40) notes.push('收盘最大单只持仓占总资产 ' + pc(concentration) + '。可用回放比较同一策略在不同仓位下的波动。');
  if (turnover >= 100) notes.push('买卖合计成交额达到期初资产的 ' + pc(turnover) + '。可逐笔区分计划内交易和临时调整。');
  for (const [side, label] of [['buy', '买入'], ['sell', '卖出']]) {
    const largestTrade = Object.values(executions).filter(line => line[side] && line.close)
      .sort((a, b) => b[side] - a[side])[0];
    if (!largestTrade) continue;
    const average = largestTrade[side] / largestTrade[side + 'Qty'];
    const drift = 100 * (largestTrade.close - average) / average;
    const relative = Math.abs(drift) < .005 ? '基本持平' : (drift > 0 ? '高 ' : '低 ') + pc(Math.abs(drift));
    notes.push('成交额最大的' + label + '标的是' + largestTrade.name + '，收盘较该方向成交均价' + relative +
      '。可对照下单时点核对入场或退出条件。');
  }
  if (endAssets === null || openAssets === null) notes.push('历史持仓快照或对应行情不足，日盈亏留空。');
  return {
    orders: orders.length, filled, fills: fills.length, buy, sell, fees, missed,
    openAssets, endAssets, pnl, turnover, concentration, periodReturn, benchmark, notes,
    executions: Object.values(executions).map(line => ({
      ...line,
      buyAverage: line.buyQty ? line.buy / line.buyQty : null,
      sellAverage: line.sellQty ? line.sell / line.sellQty : null,
    })),
  };
}

function createJournal(db, feed) {
  const isNew = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='trade_journal_days'").get();
  db.exec(`CREATE TABLE IF NOT EXISTS trade_journal_days (
    key TEXT NOT NULL, mode TEXT NOT NULL, run TEXT NOT NULL, date TEXT NOT NULL,
    updated INTEGER NOT NULL, ready INTEGER NOT NULL DEFAULT 0, reviewed INTEGER NOT NULL DEFAULT 0,
    retry_count INTEGER NOT NULL DEFAULT 0, next_retry_at INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL,
    PRIMARY KEY(key,mode,run,date)
  );`);
  const cols = new Set(db.prepare('PRAGMA table_info(trade_journal_days)').all().map(c => c.name));
  if (!cols.has('retry_count')) {
    db.exec('ALTER TABLE trade_journal_days ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.has('next_retry_at')) {
    db.exec('ALTER TABLE trade_journal_days ADD COLUMN next_retry_at INTEGER NOT NULL DEFAULT 0');
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS trade_journal_review_queue ON trade_journal_days(date DESC) WHERE ready=1 AND reviewed=0;
    CREATE INDEX IF NOT EXISTS trade_journal_live_unready ON trade_journal_days(mode,date) WHERE ready=0;
    CREATE INDEX IF NOT EXISTS trade_journal_list ON trade_journal_days(key,mode,date DESC,updated DESC,run DESC);
  `);
  const read = db.prepare('SELECT data, ready, reviewed, retry_count FROM trade_journal_days WHERE key=? AND mode=? AND run=? AND date=?');
  const write = db.prepare(`INSERT INTO trade_journal_days(key,mode,run,date,updated,ready,reviewed,data)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(key,mode,run,date) DO UPDATE
    SET updated=excluded.updated,ready=excluded.ready,reviewed=excluded.reviewed,data=excluded.data`);
  const due = db.prepare(
    'SELECT key,mode,run,date,data,retry_count FROM trade_journal_days WHERE ready=1 AND reviewed=0 AND next_retry_at<=? ORDER BY date DESC LIMIT 80'
  );
  const selectDays = db.prepare(`SELECT run,date,ready,reviewed,updated
    FROM trade_journal_days WHERE key=? AND mode=?
    ORDER BY date DESC, updated DESC, run DESC LIMIT 31 OFFSET ?`);
  const selectLive = db.prepare("SELECT key,data FROM trade_sim_accounts WHERE mode='live'");
  const markLiveDate = db.prepare("UPDATE trade_journal_days SET ready=1 WHERE mode='live' AND date=? AND ready=0");
  const saveReview = db.prepare(
    'UPDATE trade_journal_days SET reviewed=1, retry_count=0, next_retry_at=0, data=? WHERE key=? AND mode=? AND run=? AND date=? AND reviewed=0'
  );
  const deferReview = db.prepare(
    'UPDATE trade_journal_days SET retry_count=?, next_retry_at=? WHERE key=? AND mode=? AND run=? AND date=? AND reviewed=0'
  );

  function record(key, mode, run, date, account, snapshot, ready = false, now = Date.now(), endedEarly = false) {
    if (!date) return;
    const row = read.get(key, mode, run, date);
    const data = row ? JSON.parse(row.data) : { date, orders: {}, fills: {} };
    for (const order of account.orders) if (order.date === date) data.orders[order.id] = order;
    const datedFills = account.fills.filter(fill => fill.date === date);
    Object.assign(data.fills, Object.fromEntries(fillEntries(datedFills)));
    if (snapshot) {
      data.cash = account.cash;
      data.positions = publicAccount(account, date).positions;
    }
    if (endedEarly) data.endedEarly = true;
    // A late expiry can change an already exported order status after a restart.
    if (row?.reviewed) {
      data.report = analyze(data, data.prices);
    }
    write.run(key, mode, run, date, now, ready || row?.ready ? 1 : 0,
      row?.reviewed || 0, JSON.stringify(data));
  }

  function capture(key, mode, account, before, stamp) {
    const run = runFor(mode, account);
    const sameReplay = run === before.run;
    const advanced = mode === 'replay' && sameReplay && before.cursor && before.cursor.date !== account.cursor?.date;
    const date = mode === 'live' ? stamp.date : advanced ? before.cursor.date : account.cursor?.date;
    const isReady = mode === 'replay' && (advanced || account.cursor?.hhmm >= 1500);
    if (date && (mode === 'replay' || account.orders.some(o => o.date === date))) {
      record(key, mode, run, date, account, true, isReady, stamp.now);
    }
    if (mode === 'live') {
      for (const oldDate of unique(before.pending.map(order => order.date))) {
        if (oldDate < date) record(key, mode, run, oldDate, account, false, false, stamp.now);
      }
    }
  }

  if (isNew) db.transaction(() => {
    const rows = db.prepare('SELECT key,mode,data FROM trade_sim_accounts').all();
    for (const row of rows) {
      const account = JSON.parse(row.data);
      const dates = unique([...account.orders, ...account.fills].map(item => item.date)).sort();
      const latest = account.cursor?.date || dates.at(-1);
      if (latest && !dates.includes(latest)) dates.push(latest);
      for (const date of dates) {
        const ready = row.mode === 'replay' && account.cursor &&
          (date < account.cursor.date || account.cursor.hhmm >= 1500);
        record(row.key, row.mode, runFor(row.mode, account), date, account, date === latest, ready);
      }
    }
  })();

  function endReplay(key, account, now) {
    if (!account.cursor || account.cursor.hhmm >= 1500) return;
    for (const order of account.orders) if (order.status === OPEN) order.status = 'cancelled';
    record(key, 'replay', runFor('replay', account), account.cursor.date, account, true, false, now, true);
  }

  function closeLive(date, current) {
    if (current) {
      // Snapshot only accounts that traded today or carry open positions, in small
      // write transactions so dormant accounts never bloat trade_journal_days or
      // block wf.db writers.
      const rows = selectLive.all();
      const CHUNK_SIZE = 50;
      const saveChunk = db.transaction((chunk) => {
        for (const row of chunk) {
          let account;
          try { account = JSON.parse(row.data); } catch { continue; }
          const hasTodayOrders = Array.isArray(account.orders) && account.orders.some(item => item.date === date);
          const hasHoldings = account.lots && Object.keys(account.lots).length > 0;
          if ((!hasTodayOrders && !hasHoldings) || read.get(row.key, 'live', 'live', date)?.ready) continue;
          record(row.key, 'live', 'live', date, account, true, true);
        }
      });
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        saveChunk.immediate(rows.slice(i, i + CHUNK_SIZE));
      }
    }
    const mark = db.transaction(() => {
      markLiveDate.run(date);
    });
    mark.immediate();
  }

  async function review() {
    const now = Date.now();
    const rows = due.all(now);
    const batches = rows.reduce((groups, row) => {
      if (!groups.has(row.date)) groups.set(row.date, []);
      groups.get(row.date).push(row);
      return groups;
    }, new Map());
    for (const [date, batch] of batches) {
      const symbols = unique([MARKET_INDEX, ...batch.flatMap(row => {
        const data = JSON.parse(row.data);
        return [...(data.positions || []), ...Object.values(data.fills)].map(item => item.symbol);
      })]);
      const { prices, failed } = await dailyPrices(feed, date, symbols);
      const indexReady = !failed.has(MARKET_INDEX) && prices[MARKET_INDEX]?.date === date;
      const save = db.transaction(() => {
        const finishedAt = Date.now();
        for (const row of batch) {
          const latest = read.get(row.key, row.mode, row.run, date);
          if (!latest?.ready || latest.reviewed) continue;
          const data = JSON.parse(latest.data);
          const fills = Object.values(data.fills || {});
          const used = unique([...(data.positions || []), ...fills].map(item => item.symbol));
          const filledSymbols = unique(fills.map(item => item.symbol));
          const missingAny = !indexReady ||
            used.some(symbol => failed.has(symbol) || !prices[symbol]) ||
            filledSymbols.some(symbol => prices[symbol]?.date !== date);
          if (missingAny) {
            const nextCount = Number(latest.retry_count || 0) + 1;
            const backoffMs = Math.min(6 * 3_600_000, 60_000 * (2 ** Math.min(nextCount - 1, 8)));
            deferReview.run(nextCount, finishedAt + backoffMs, row.key, row.mode, row.run, date);
            continue;
          }
          data.prices = Object.fromEntries([MARKET_INDEX, ...used].filter(symbol => prices[symbol]).map(symbol => [symbol, prices[symbol]]));
          data.report = analyze(data, data.prices);
          data.generated = finishedAt;
          saveReview.run(JSON.stringify(data), row.key, row.mode, row.run, date);
        }
      });
      save.immediate();
    }
  }

  function detail(key, mode, run, date) {
    if (!RUN.test(run)) return null;
    const row = read.get(key, mode, run, date);
    if (!row) return null;
    const data = JSON.parse(row.data);
    return { date, run, ready: !!row.ready, generated: data.generated, endedEarly: data.endedEarly || false,
      report: data.report || null,
      orders: Object.values(data.orders).sort((a, b) => a.time.localeCompare(b.time)),
      fills: Object.values(data.fills).sort((a, b) => a.time.localeCompare(b.time)),
    };
  }

  return { capture, endReplay, closeLive, review, days: (key, mode, offset) => selectDays.all(key, mode, offset), detail };
}

module.exports = { createJournal, runFor, analyze };
