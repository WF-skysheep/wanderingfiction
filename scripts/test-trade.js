'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const { openDatabase } = require('../aliyun-backend/db');
const { createTradeRouter } = require('../aliyun-backend/trade-app');
const { INDEXES, POPULAR } = require('../aliyun-backend/trade-engine');

async function listen(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
    server.on('error', reject);
  });
}

async function request(baseUrl, routePath, { method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

function buildQuote(symbol, { date, hhmm, now, price = 3500, prev = 3450 }) {
  const stock = !INDEXES.includes(symbol);
  const timeText = `${String(hhmm).padStart(4, '0').slice(0, 2)}:${String(hhmm).padStart(4, '0').slice(2)}:00`;
  return {
    symbol,
    stock,
    name: stock ? `测试${symbol.slice(-3)}` : `指数${symbol.slice(-3)}`,
    board: symbol.startsWith('sh68') ? '科创板' : symbol.startsWith('sz30') ? '创业板' : symbol.startsWith('bj') ? '北交所' : (stock ? '主板' : '指数'),
    price,
    prev,
    open: prev,
    change: price - prev,
    percent: ((price - prev) / prev) * 100,
    high: price + 30,
    low: prev - 20,
    volume: 500_000,
    amount: 17_500_000,
    turnover: stock ? 1.25 : null,
    upper: stock ? Math.round(prev * 1.1) : 0,
    lower: stock ? Math.round(prev * 0.9) : 0,
    bids: stock ? [[price, 5000], [price - 1, 5000]] : [],
    asks: stock ? [[price + 1, 5000], [price + 2, 5000]] : [],
    date,
    time: timeText,
    timestamp: now - 1000,
    tick: `${date.replace(/-/g, '')}${String(hhmm).padStart(4, '0')}00`,
    fetchedAt: now - 500,
  };
}

function buildMinuteRows(basePrice) {
  const stamps = [930, 931, 935, 1000, 1129, 1130, 1300, 1400, 1456, 1500];
  let total = 0;
  return stamps.map((hhmm, idx) => {
    const vol = 20_000;
    total += vol;
    const text = String(hhmm).padStart(4, '0');
    return {
      hhmm,
      time: `${text.slice(0, 2)}:${text.slice(2)}`,
      price: basePrice + idx * 2,
      volume: vol,
      totalVolume: total,
      amount: total * 35,
    };
  });
}

async function run() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-trade-test-'));
  const dbPath = path.join(tempDir, 'trade-test.db');
  const db = openDatabase(dbPath);

  let currentStamp = {
    date: '2026-12-03',
    time: '10:15:00',
    hhmm: 1015,
    now: Date.parse('2026-12-03T10:15:00+08:00'),
    weekday: true,
  };

  const sessionDates = ['2026-12-01', '2026-12-02'];
  const allKnownSymbols = [...new Set([...INDEXES, ...POPULAR, 'sh600036'])];

  const mockFeed = {
    async quotes(symbols) {
      const out = {};
      for (const sym of symbols) {
        if (!allKnownSymbols.includes(sym)) continue;
        const isIndex = INDEXES.includes(sym);
        out[sym] = buildQuote(sym, {
          date: currentStamp.date,
          hhmm: currentStamp.hhmm,
          now: currentStamp.now,
          price: isIndex ? 335000 : 3500,
          prev: isIndex ? 332000 : 3450,
        });
      }
      return out;
    },
    async search(q) {
      if (q.includes('600036') || q.includes('测试')) {
        return [buildQuote('sh600036', {
          date: currentStamp.date,
          hhmm: currentStamp.hhmm,
          now: currentStamp.now,
        })];
      }
      return [];
    },
    async history(symbol) {
      const base = INDEXES.includes(symbol) ? 332000 : 3450;
      return sessionDates.map((date, idx) => ({
        date,
        rows: buildMinuteRows(base + idx * 20),
      }));
    },
    async daily(symbol) {
      const base = INDEXES.includes(symbol) ? 330000 : 3400;
      return [
        { date: '2026-11-27', open: base, close: base + 50, high: base + 80, low: base - 20, volume: 800_000 },
        { date: '2026-11-28', open: base + 50, close: base + 100, high: base + 130, low: base + 10, volume: 850_000 },
        { date: '2026-12-01', open: base + 100, close: base + 150, high: base + 180, low: base + 80, volume: 900_000 },
        { date: '2026-12-02', open: base + 150, close: base + 200, high: base + 230, low: base + 120, volume: 950_000 },
      ];
    },
    async completedSessions() {
      return sessionDates;
    },
    async replaySource(symbol, date, knownQuote) {
      const quote = knownQuote || (await this.quotes([symbol]))[symbol];
      if (!quote) return null;
      const tape = await this.history(symbol);
      const session = tape.find((d) => d.date === date);
      return { quote, rows: session ? session.rows : [], prev: quote.prev };
    },
  };

  const app = express();
  app.use(express.json());
  app.use('/trade/api', createTradeRouter({
    db,
    feed: mockFeed,
    getTime: () => currentStamp,
    schedule: false,
    loadNewsPage: async () => '',
  }));

  const { server, baseUrl } = await listen(app);
  const accountToken = 'a'.repeat(64);
  const buyOrderId = '1'.repeat(32);
  const restingOrderId = '2'.repeat(32);
  const sellSameDayOrderId = '3'.repeat(32);
  const replayOrderId = '4'.repeat(32);

  try {
    // 1. Live market snapshot, search, and charts
    let res = await request(baseUrl, '/trade/api/market?symbols=sh600036');
    assert.equal(res.response.status, 200);
    assert.equal(res.data.status, 'open');
    assert.equal(res.data.active, true);
    assert.ok(res.data.quotes.sh600036);

    res = await request(baseUrl, '/trade/api/search?q=600036');
    assert.equal(res.response.status, 200);
    assert.equal(res.data.quotes.length, 1);
    assert.equal(res.data.quotes[0].symbol, 'sh600036');

    res = await request(baseUrl, '/trade/api/chart/sh600036?range=minute');
    assert.equal(res.response.status, 200);
    assert.ok(Array.isArray(res.data.rows) && res.data.rows.length > 0);

    res = await request(baseUrl, '/trade/api/chart/sh600036?range=day');
    assert.equal(res.response.status, 200);
    assert.equal(res.data.rows.length, 4);

    // 2. Initial CNY 10,000 (1,000,000 cents) account state
    res = await request(baseUrl, '/trade/api/state', {
      method: 'POST',
      body: { key: accountToken, mode: 'live' },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.cash, 1_000_000);
    assert.equal(res.data.available, 1_000_000);

    // 3. Instant buy 100 shares at ask[0] = 3501 (35.01 CNY -> 350,100 cents + 504 cents fee)
    res = await request(baseUrl, '/trade/api/order', {
      method: 'POST',
      body: {
        key: accountToken,
        mode: 'live',
        id: buyOrderId,
        symbol: 'sh600036',
        side: 'buy',
        type: 'instant',
        qty: 100,
        price: 3501,
      },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.positions.length, 1);
    assert.equal(res.data.positions[0].total, 100);
    assert.equal(res.data.positions[0].available, 0); // T+1: bought today, cannot sell today
    const cashAfterBuy = res.data.cash;
    assert.ok(cashAfterBuy < 1_000_000);

    // Idempotent duplicate order ID does not double-execute
    const dup = await request(baseUrl, '/trade/api/order', {
      method: 'POST',
      body: {
        key: accountToken,
        mode: 'live',
        id: buyOrderId,
        symbol: 'sh600036',
        side: 'buy',
        type: 'instant',
        qty: 100,
        price: 3501,
      },
    });
    assert.equal(dup.response.status, 200);
    assert.equal(dup.data.cash, cashAfterBuy);

    // T+1 blocks selling today's newly bought shares
    const tPlusOneBlocked = await request(baseUrl, '/trade/api/order', {
      method: 'POST',
      body: {
        key: accountToken,
        mode: 'live',
        id: sellSameDayOrderId,
        symbol: 'sh600036',
        side: 'sell',
        type: 'instant',
        qty: 100,
        price: 3500,
      },
    });
    assert.equal(tPlusOneBlocked.response.status, 400);

    // 4. Resting limit buy freezes cash, and cancel unfreezes cash
    res = await request(baseUrl, '/trade/api/order', {
      method: 'POST',
      body: {
        key: accountToken,
        mode: 'live',
        id: restingOrderId,
        symbol: 'sh600036',
        side: 'buy',
        type: 'limit',
        qty: 100,
        price: 3480,
      },
    });
    assert.equal(res.response.status, 200);
    assert.ok(res.data.available < cashAfterBuy);

    res = await request(baseUrl, '/trade/api/cancel', {
      method: 'POST',
      body: { key: accountToken, mode: 'live', id: restingOrderId },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.available, cashAfterBuy);

    // 5. Historical replay start, market view, order, and advance
    res = await request(baseUrl, '/trade/api/sessions');
    assert.equal(res.response.status, 200);
    assert.deepEqual(res.data.dates, sessionDates);

    res = await request(baseUrl, '/trade/api/replay/start', {
      method: 'POST',
      body: { key: accountToken, date: '2026-12-01' },
    });
    assert.equal(res.response.status, 200);
    assert.deepEqual(res.data.cursor, { date: '2026-12-01', hhmm: 930 });

    res = await request(baseUrl, '/trade/api/replay/market', {
      method: 'POST',
      body: { key: accountToken, symbol: 'sh600036', range: 'minute', symbols: ['sh600036'] },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.status, 'replay');
    assert.ok(res.data.quotes.sh600036);

    const replayPrice = res.data.quotes.sh600036.price;
    res = await request(baseUrl, '/trade/api/order', {
      method: 'POST',
      body: {
        key: accountToken,
        mode: 'replay',
        id: replayOrderId,
        symbol: 'sh600036',
        side: 'buy',
        type: 'limit',
        qty: 100,
        price: replayPrice + 10,
      },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.positions.length, 1);

    res = await request(baseUrl, '/trade/api/replay/advance', {
      method: 'POST',
      body: { key: accountToken, step: 'day' },
    });
    assert.equal(res.response.status, 200);
    assert.deepEqual(res.data.cursor, { date: '2026-12-02', hhmm: 930 });
    assert.equal(res.data.positions[0].available, 100); // T+1 unlocked on next replay day!

    // 6. Journal & briefs endpoints
    res = await request(baseUrl, '/trade/api/journal', {
      method: 'POST',
      body: { key: accountToken, mode: 'live', offset: 0 },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.days.length, 1);
    assert.equal(res.data.days[0].date, '2026-12-03');

    res = await request(baseUrl, '/trade/api/journal/day', {
      method: 'POST',
      body: {
        key: accountToken,
        mode: 'live',
        run: res.data.days[0].run,
        date: '2026-12-03',
      },
    });
    assert.equal(res.response.status, 200);
    assert.equal(res.data.orders.length, 2);

    res = await request(baseUrl, '/trade/api/briefs?date=2026-12-02');
    assert.equal(res.response.status, 200);
    assert.equal(res.data.date, '2026-12-02');

    console.log('trade smoke test passed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
