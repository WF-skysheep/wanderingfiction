const INITIAL_CASH = 1_000_000;
const OPEN = 'open';
const MARKET_INDEX = 'sh000001';
const INDEXES = [MARKET_INDEX, 'sz399001', 'sz399006', 'sh000688'];
const POPULAR = ['sh600519', 'sz300750', 'sz002594', 'sh600036', 'sh601318', 'sh688981',
  'sh600938', 'sh601857', 'sz000001', 'sz300059', 'sh601398', 'sz000858', 'bj920002'];
const SYMBOL = /^(?:sh(?:00[0-9]|60[0135]|68[89])|sz(?:00[0-3]|30[012]|39[0-9])|bj920)\d{3}$/;
const SHANGHAI = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

class TradeError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function clock(now = Date.now()) {
  const [date, time] = SHANGHAI.format(now).split(' ');
  const hhmm = Number(time.slice(0, 5).replace(':', ''));
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  return { date, time, hhmm, now, weekday: weekday >= 1 && weekday <= 5 };
}

function continuous(hhmm) {
  return (hhmm >= 930 && hhmm < 1130) || (hhmm >= 1300 && hhmm < 1457);
}

function session(time, index) {
  if (!time.weekday || index?.date !== time.date || time.hhmm >= 1500) return 'closed';
  if (time.hhmm < 930) return 'preopen';
  if (time.hhmm >= 1457) return 'closing';
  if (continuous(time.hhmm)) return 'open';
  return 'break';
}

function fresh(quote, time) {
  const age = time.now - quote?.timestamp;
  return quote?.date === time.date && age >= -6_000 && age <= 90_000;
}

function canTradeLive(quote, time, index) {
  return session(time, index) === 'open' && fresh(index, time) && fresh(quote, time) &&
    quote.stock && time.now - quote.fetchedAt <= 25_000 && quote.open > 0 && quote.price > 0;
}

function instrument(symbol) {
  if (symbol.startsWith('sh68')) return { board: '科创板', min: 200, step: 1, limit: 20, cage: 2 };
  if (symbol.startsWith('sz30')) return { board: '创业板', min: 100, step: 100, limit: 20, cage: 2 };
  if (symbol.startsWith('bj')) return { board: '北交所', min: 100, step: 1, limit: 30, cage: 5 };
  return { board: '主板', min: 100, step: 100, limit: 10, cage: 2 };
}

function fees(value, side) {
  if (value === 0) return 0;
  return Math.max(500, Math.round(value * 0.00025)) + Math.round(value * 0.00001) +
    (side === 'sell' ? Math.round(value * 0.0005) : 0);
}

function newAccount() {
  return { cash: INITIAL_CASH, lots: {}, orders: [], fills: [], liquidity: {}, cursor: null };
}

function fundsHeld(order) {
  if (order.status !== OPEN || order.side !== 'buy') return 0;
  const openValue = order.limit * (order.qty - order.filled);
  return openValue + fees(order.value + openValue, order.side) - order.fees;
}

function availableCash(account) {
  return account.cash - account.orders.reduce((sum, order) => sum + fundsHeld(order), 0);
}

function shares(account, symbol, date) {
  let total = 0;
  let settled = 0;
  let cost = 0;
  for (const lot of account.lots[symbol] || []) {
    total += lot.shares;
    cost += lot.cost;
    if (lot.date < date) settled += lot.shares;
  }
  const held = account.orders.filter(o => o.status === OPEN && o.side === 'sell' && o.symbol === symbol)
    .reduce((sum, o) => sum + o.qty - o.filled, 0);
  return { total, cost, available: settled - held, unsettled: total - settled };
}

function validateQuantity(symbol, side, qty, available) {
  const { min, step } = instrument(symbol);
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100_000) throw new TradeError('单笔数量须为 1 至 100,000 股。');
  if (side === 'sell' && qty > available) throw new TradeError('可卖股份不足。今天买入的股份在下一交易日方可卖出。');
  if (side === 'sell' && (qty === available || (step > 1 && qty % step && qty % step === available % step))) return;
  if (qty < min || qty % step) {
    throw new TradeError(step === 1 ? '单笔至少 ' + min + ' 股，零股余量须一次卖出。' :
      '委托数量须为 100 股的整数倍，零股余量须一次卖出。');
  }
}

function validatePrice(quote, side, price, live) {
  if (!Number.isSafeInteger(price) || price <= 0 || price > 10_000_000) {
    throw new TradeError('请填写有效价格，精确到 0.01 元。');
  }
  if ((quote.lower && price < quote.lower) || (quote.upper && price > quote.upper)) {
    throw new TradeError('委托价格超出当日涨跌停范围。');
  }
  if (!live) return;
  const own = side === 'buy' ? quote.bids : quote.asks;
  const other = side === 'buy' ? quote.asks : quote.bids;
  const ref = other[0]?.[0] || own[0]?.[0] || quote.price || quote.prev;
  const span = Math.max(10, Math.round(ref * instrument(quote.symbol).cage / 100));
  if (side === 'buy' && price > ref + span) throw new TradeError('买入限价超出当前买入申报价格范围。');
  if (side === 'sell' && price < ref - span) throw new TradeError('卖出限价超出当前卖出申报价格范围。');
}

function place(account, request, quote, stamp, live) {
  const filters = ['buy', 'sell'];
  if (!filters.includes(request.side) || !['limit', 'instant'].includes(request.type)) throw new TradeError('委托类型无效。');
  const { side, type, qty, id } = request;
  const { symbol, name } = quote;
  if (account.orders.some(o => o.id === id)) return;
  if (account.orders.filter(o => o.status === OPEN).length >= 30) throw new TradeError('未完成委托已达 30 笔。');
  const book = side === 'buy' ? quote.asks : quote.bids;
  const limit = type === 'limit' ? request.price : book[0]?.[0];
  if (!limit) throw new TradeError('当前没有可成交的对手报价。');
  validatePrice(quote, side, limit, live);
  const position = shares(account, symbol, stamp.date);
  validateQuantity(symbol, side, qty, position.available);
  const heldOrBuying = new Set([
    ...Object.keys(account.lots),
    ...account.orders.filter(o => o.status === OPEN && o.side === 'buy').map(o => o.symbol),
  ]);
  if (side === 'buy' && !heldOrBuying.has(symbol) && heldOrBuying.size >= 40) {
    throw new TradeError('持仓股票已达 40 只。');
  }
  const order = { id, symbol, name, side, type, qty, limit, date: stamp.date, time: stamp.time,
    status: OPEN, filled: 0, value: 0, fees: 0 };
  if (side === 'buy' && fundsHeld(order) > availableCash(account)) throw new TradeError('可用资金不足。');
  account.orders.push(order);
  match(account, quote, stamp);
  if (type === 'instant' && order.status === OPEN) order.status = 'cancelled';
}

function removeLots(account, symbol, quantity, date) {
  const lots = account.lots[symbol];
  for (const lot of lots) {
    if (lot.date >= date || !quantity) break;
    const deducted = Math.min(lot.shares, quantity);
    lot.cost -= Math.round(lot.cost * deducted / lot.shares);
    lot.shares -= deducted;
    quantity -= deducted;
  }
  if (quantity) throw new Error('Insufficient settled shares to fill order');
  account.lots[symbol] = lots.filter(lot => lot.shares);
  if (!account.lots[symbol].length) delete account.lots[symbol];
}

function fill(account, order, price, qty, stamp) {
  const value = price * qty;
  const prevOrderFees = order.fees;
  order.value += value;
  order.filled += qty;
  const updatedFees = fees(order.value, order.side);
  let charge = Math.max(0, updatedFees - prevOrderFees);
  if (order.side === 'buy') {
    order.fees = prevOrderFees + charge;
    account.cash -= value + charge;
    const lots = account.lots[order.symbol] ||= [];
    let lot = lots.at(-1);
    if (!lot || lot.date !== stamp.date) {
      lot = { date: stamp.date, shares: 0, cost: 0 };
      lots.push(lot);
    }
    lot.shares += qty;
    lot.cost += value + charge;
  } else {
    // Cap micro-sell minimum commission so net proceeds never drive available cash
    // negative or consume cash reserved by resting buy orders.
    const maxSafeCharge = value + Math.max(0, availableCash(account));
    if (charge > maxSafeCharge) charge = maxSafeCharge;
    order.fees = prevOrderFees + charge;
    removeLots(account, order.symbol, qty, stamp.date);
    account.cash += value - charge;
  }
  account.fills.push({ id: order.id, name: order.name, symbol: order.symbol,
    side: order.side, price, qty, fee: charge, date: stamp.date, time: stamp.time, seq: order.filled });
  if (order.filled === order.qty) order.status = 'filled';
}

function reduceDepth(account, quote, side, orders, stamp) {
  const feed = side === 'buy' ? quote.asks : quote.bids;
  const key = quote.symbol + ':' + side;
  let depth = account.liquidity[key];
  if (!depth || depth.tick !== quote.tick) {
    depth = { tick: quote.tick, date: stamp.date, levels: feed.map(level => [...level]) };
    account.liquidity[key] = depth;
  }
  let changed = false;
  for (const order of orders) {
    for (const level of depth.levels) {
      const [price, volume] = level;
      if (side === 'buy' ? price > order.limit : price < order.limit) break;
      const qty = Math.min(order.qty - order.filled, volume);
      if (!qty) continue;
      fill(account, order, price, qty, stamp);
      level[1] -= qty;
      changed = true;
      if (order.status !== OPEN) break;
    }
  }
  return changed;
}

function match(account, quote, stamp) {
  const pending = account.orders.filter(o => o.status === OPEN && o.date === stamp.date && o.symbol === quote.symbol);
  if (!pending.length) return false;
  const buys = pending.filter(o => o.side === 'buy').sort((a, b) => b.limit - a.limit);
  const sells = pending.filter(o => o.side === 'sell').sort((a, b) => a.limit - b.limit);
  const bought = reduceDepth(account, quote, 'buy', buys, stamp);
  return reduceDepth(account, quote, 'sell', sells, stamp) || bought;
}

function expire(account, stamp) {
  let changed = false;
  for (const order of account.orders) {
    if (order.status === OPEN && (order.date < stamp.date || stamp.hhmm >= 1500)) {
      order.status = 'expired';
      changed = true;
    }
  }
  for (const [key, depth] of Object.entries(account.liquidity)) {
    if (depth.date < stamp.date || stamp.hhmm >= 1500) {
      delete account.liquidity[key];
      changed = true;
    }
  }
  return changed;
}

function publicAccount(account, date) {
  const positions = Object.keys(account.lots).map(symbol => ({ symbol, ...shares(account, symbol, date) }));
  return {
    cash: account.cash, available: availableCash(account), positions, cursor: account.cursor,
    orders: account.orders.slice(-80).reverse(), fills: account.fills.slice(-100).reverse(),
  };
}

module.exports = {
  INITIAL_CASH, OPEN, MARKET_INDEX, INDEXES, POPULAR, SYMBOL, TradeError, clock, continuous,
  session, fresh, canTradeLive, instrument, fees, newAccount, place, match, expire, publicAccount,
};
