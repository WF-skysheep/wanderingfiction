import { makeChart } from './chart.js?v=1';

const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const load = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem('wf-trade:' + key)) ?? fallback; }
  catch { return fallback; }
};
const store = (key, value) => {
  try { localStorage.setItem('wf-trade:' + key, JSON.stringify(value)); }
  catch { /* The account remains usable until this tab is closed. */ }
};
const randomHex = (size) => Array.from(crypto.getRandomValues(new Uint8Array(size)),
  byte => byte.toString(16).padStart(2, '0')).join('');
const key = load('key', '') || randomHex(32);
store('key', key);

const base = /(^|\.)wanderingfiction\.xyz$/.test(location.hostname)
  ? 'https://api.wanderingfiction.xyz/trade/api' : '/trade/api';
const main = 'sh600036';
const seed = 1_000_000;
const none = '—';
const emptyAccount = { cash: seed, available: seed, positions: [], orders: [], fills: [], cursor: null, revision: 0 };
const names = new Intl.NumberFormat('zh-CN');
const yuan = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shanghai = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const tone = (n) => n > 0 ? 'rise' : n < 0 ? 'fall' : '';
const signed = (n, f) => (n > 0 ? '+' : '') + f(n);
const money = (n) => n == null ? none : yuan.format(n / 100);
const percent = (n) => n == null ? none : signed(n, x => x.toFixed(2) + '%');
const count = (n) => n == null ? none : names.format(n);
const compact = (n) => n == null ? none : n >= 1e8 ? (n / 1e8).toFixed(2) + '亿' : n >= 1e4 ? (n / 1e4).toFixed(2) + '万' : count(n);
const html = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const boardRules = { '主板': [100, 100], '创业板': [100, 100], '科创板': [200, 1], '北交所': [100, 1] };
const labels = { open: '连续竞价', preopen: '开盘前', closing: '收盘集合竞价', break: '午间休市', closed: '已休市', replay: '历史回放' };
const orderStatus = { open: '待成交', filled: '已成交', cancelled: '已撤', expired: '已到期' };
const chart = makeChart($('chart'), $('chart-tooltip'));

let mode = load('mode', 'live') === 'replay' ? 'replay' : 'live';
let symbol = load('symbol', main);
let watch = load('watch', []);
let range = 'minute';
let list = 'popular';
let ledger = 'positions';
let side = 'buy';
let sort = null;
let found = [];
let searchText = '';
let sessions = [];
let market = null;
let marketError = '';
let marketReceived = 0;
let searching = false;
let requestEpoch = 0;
let busy = false;
let refreshing = false;
let toastTimer;
let lastChart = 0;
let pendingOrder;
let attemptedOrder;
let autoPrice = true;
let charts = { rows: [], date: '', error: '', loading: true };
const accounts = { live: emptyAccount, replay: emptyAccount };
const account = () => accounts[mode];
const currentQuote = () => market?.quotes[symbol];

async function api(path, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 16_000);
  try {
    const options = { signal: controller.signal, cache: 'no-store' };
    if (payload) Object.assign(options, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, key }),
    });
    const response = await fetch(base + path, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || '模拟盘暂不可用，请稍后重试。');
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (error) {
    if (error.status) throw error;
    throw new Error('连接未完成，请检查网络后重试。');
  } finally {
    clearTimeout(timeout);
  }
}

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3800);
}

function flash(message = '') {
  $('form-message').textContent = message;
  $('form-message').hidden = !message;
}

function receive(target, data) {
  if (data.revision >= accounts[target].revision) accounts[target] = data;
}

function formatField(id, value, color = '') {
  const element = $(id);
  element.textContent = value;
  element.classList.toggle('rise', color === 'rise');
  element.classList.toggle('fall', color === 'fall');
}

function renderMode() {
  all('button[data-mode]').forEach(btn => {
    btn.setAttribute('aria-pressed', btn.dataset.mode === mode);
    btn.disabled = busy;
  });
  $('replay-bar').hidden = mode !== 'replay';
  const cursor = account().cursor;
  const replay = mode === 'replay';
  const replayTime = cursor ? cursor.date + '  ' + String(cursor.hhmm).padStart(4, '0').replace(/(\d\d)(\d\d)/, '$1:$2') : '';
  $('replay-clock').textContent = replayTime || '选择交易日后开始';
  $('replay-advance').disabled = busy || !cursor || cursor.hhmm >= 1500;
  $('replay-next').disabled = busy || !cursor || !sessions.some(date => date > cursor.date);
  $('replay-start').disabled = busy || !sessions.length;
  $('replay-start').textContent = cursor ? '重新开始' : '开始回放';
  const status = $('market-status');
  const label = replay ? '历史回放' : marketError ? '行情连接异常' :
    market?.status === 'open' && !market.active ? '盘中行情延迟' : labels[market?.status] || '行情连接中';
  status.lastElementChild.textContent = label;
  status.className = replay ? 'is-replay' : marketError || (market?.status === 'open' && !market.active) ? 'is-stale' : market?.active ? 'is-open' : '';
  $('ledger-mode').textContent = replay ? '历史回放账户' : '实时模拟账户';
}

function renderIndexes() {
  all('.index-card').forEach(button => {
    const quote = market?.quotes[button.dataset.symbol];
    button.classList.toggle('is-selected', button.dataset.symbol === symbol);
    button.querySelector('strong').textContent = quote ? money(quote.price) : none;
    const move = button.querySelector('.index-move');
    move.textContent = percent(quote?.percent);
    move.className = 'index-move ' + tone(quote?.percent);
  });
}

function quoteRow(s) {
  const quote = market?.quotes[s] || found.find(item => item.symbol === s);
  const usable = mode === 'live' ? quote : market?.quotes[s];
  return `<button type="button" class="stock-row ${symbol === s ? 'is-selected' : ''}" data-symbol="${html(s)}" aria-pressed="${symbol === s}">
    <span><strong>${html(quote?.name || s.slice(2))}</strong><small>${html(s.slice(2))}</small></span>
    <span class="${tone(usable?.change)}">${usable ? money(usable.price) : none}</span>
    <span class="${tone(usable?.change)}">${percent(usable?.percent)}</span></button>`;
}

function renderList() {
  all('button[data-list]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.list === list));
  $('search-tab').hidden = !searchText;
  let items = list === 'watch' ? [...watch] : list === 'search' ? found.map(row => row.symbol) : [...(market?.popular || [])];
  if (sort) {
    const q = (s) => market?.quotes[s] || (mode === 'live' && found.find(x => x.symbol === s));
    items.sort((a, b) => {
      const first = q(a)?.[sort.column];
      const second = q(b)?.[sort.column];
      if (first == null) return second == null ? 0 : 1;
      if (second == null) return -1;
      return (first - second) * sort.direction;
    });
  }
  $('sort-price').classList.toggle('is-sorted', sort?.column === 'price');
  $('sort-change').classList.toggle('is-sorted', sort?.column === 'percent');
  $('sort-price').textContent = '现价' + (sort?.column === 'price' ? (sort.direction < 0 ? ' ↓' : ' ↑') : '');
  $('sort-change').textContent = '涨跌幅' + (sort?.column === 'percent' ? (sort.direction < 0 ? ' ↓' : ' ↑') : '');
  const empty = list === 'watch' ? '在个股页点击「加自选」' :
    list === 'search' ? (searching ? '正在搜索…' : '没有找到匹配的 A 股') : mode === 'replay' && !account().cursor ? '开始回放后查看历史行情' : '等待行情数据';
  $('stocks').innerHTML = items.length ? items.map(quoteRow).join('') : '<div class="empty-list">' + empty + '</div>';
}

function renderQuote() {
  const quote = currentQuote();
  const seen = quote || found.find(q => q.symbol === symbol);
  $('stock-name').textContent = seen?.name || '行情';
  $('stock-code').textContent = symbol.slice(2);
  $('board').hidden = !seen?.board;
  $('board').textContent = seen?.board || '';
  $('watch-toggle').hidden = !seen?.stock;
  $('watch-toggle').textContent = watch.includes(symbol) ? '已自选' : '加自选';
  $('watch-toggle').setAttribute('aria-pressed', watch.includes(symbol));
  formatField('last-price', quote?.price ? money(quote.price) : none, tone(quote?.change));
  formatField('price-change', quote ? signed(quote.change, money) + '  ' + percent(quote.percent) : none, tone(quote?.change));
  for (const [id, value] of [['open', quote?.open], ['high', quote?.high], ['low', quote?.low], ['previous', quote?.prev]]) {
    formatField(id, value ? money(value) : none, id === 'previous' || !value ? '' : tone(value - quote.prev));
  }
  formatField('amount', compact(quote?.amount));
  formatField('turnover', quote?.turnover == null ? none : quote.turnover.toFixed(2) + '%');
  $('quote-time').textContent = quote ? quote.date + ' ' + quote.time : '';
  $('chart-date').textContent = charts.date || quote?.date || none;
  $('chart-message').hidden = !!charts.rows.length;
  $('chart-message').textContent = charts.loading ? '载入行情中…' : charts.error ||
    (mode === 'replay' && !account().cursor ? '选择日期后查看历史行情' : '暂无该时段行情');
  $('chart').setAttribute('aria-label', (seen?.name || '') + (range === 'minute' ? '分时价格与成交量' : '日 K 线与成交量'));
  all('button[data-range]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.range === range));
  chart(charts.rows, range, quote);
}

function activeTrade() {
  const quote = currentQuote();
  if (!quote?.stock) return false;
  if (mode === 'replay') {
    const time = account().cursor?.hhmm;
    return (time >= 930 && time < 1130) || (time >= 1300 && time < 1457);
  }
  const elapsed = performance.now() - marketReceived;
  const serverNow = market.clock.now + elapsed;
  return !marketError && market.active && elapsed < 30_000 && quote.date === market.clock.date &&
    serverNow - quote.timestamp <= 95_000 && serverNow - quote.fetchedAt <= 28_000;
}

function fee(value, direction) {
  return Math.max(500, Math.round(value * .00025)) + Math.round(value * .00001) + (direction === 'sell' ? Math.round(value * .0005) : 0);
}

function quotePrice() {
  if ($('order-type').value === 'instant') return (side === 'buy' ? currentQuote()?.asks : currentQuote()?.bids)?.[0]?.[0] || 0;
  const parts = $('price').value.trim().match(/^(\d{1,6})(?:\.(\d{0,2}))?$/);
  return parts ? Number(parts[1]) * 100 + Number((parts[2] || '').padEnd(2, '0')) : 0;
}

function sellable() {
  return account().positions.find(row => row.symbol === symbol)?.available || 0;
}

function renderOrder() {
  const quote = currentQuote();
  const executable = activeTrade();
  const instant = $('order-type').value === 'instant';
  const lot = boardRules[quote?.board];
  const [min, step] = lot || [100, 100];
  if (autoPrice || instant) {
    const hint = instant ? quotePrice() : quote?.price;
    $('price').value = hint ? (hint / 100).toFixed(2) : '';
  }
  $('price').disabled = instant;
  $('use-price').disabled = instant || !quote?.price;
  $('price-range').textContent = quote?.lower && quote?.upper ? money(quote.lower) + ' – ' + money(quote.upper) : '涨跌停 —';
  $('lot-rule').textContent = lot ? (step === 1 ? min + ' 股起' : '100 股/手') : none;
  all('button[data-side]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.side === side));
  all('button[data-size]').forEach(btn => { btn.disabled = !quotePrice() || (side === 'sell' && !sellable()); });
  const qty = /^(\d{1,6})$/.test($('qty').value) ? Number($('qty').value) : 0;
  const value = qty * quotePrice();
  const charge = value ? fee(value, side) : 0;
  $('est-label').textContent = side === 'sell' ? '预估卖出净额' : '预估买入总额';
  $('estimate').textContent = value ? '¥ ' + money(value + (side === 'sell' ? -charge : charge)) : none;
  $('fee').textContent = value ? '¥ ' + money(charge) : none;
  const submit = $('submit-order');
  submit.textContent = busy ? '处理中…' : side === 'sell' ? '模拟卖出' : '模拟买入';
  submit.classList.toggle('sell', side === 'sell');
  submit.disabled = busy || !executable || !quotePrice();

  const status = $('trade-status');
  if (mode === 'replay') {
    status.textContent = !account().cursor ? '选择日期可开始历史模拟' :
      !quote ? '当前时点暂无此证券行情' : !quote.stock ? '指数仅供看盘' :
        '回放撮合 · 可卖 ' + count(sellable()) + ' 股';
  } else if (quote && !quote.stock) {
    status.textContent = '指数仅供看盘';
  } else if (market?.status === 'closed') {
    status.innerHTML = '<span>已休市，实时委托暂停</span><button type="button" id="go-replay">历史回放</button>';
  } else if (!executable) {
    status.textContent = marketError ? '等待行情恢复后可下单' : market?.status === 'open' ? '等待该标的有效盘中行情' : '连续竞价期间可提交委托';
  } else {
    status.textContent = '可卖 ' + count(sellable()) + ' 股';
  }
}

function renderDepth() {
  const quote = currentQuote();
  $('book-title').textContent = mode === 'replay' ? '回放可成交量' : '五档盘口';
  if (!quote?.stock) {
    $('depth').innerHTML = '<div class="empty-list">—</div>';
    return;
  }
  const levels = mode === 'replay' ? 1 : 5;
  function rows(side, data) {
    const direction = side === '买' ? 'rise' : 'fall';
    return '<div class="depth-rows">' + Array.from({ length: levels }, (_, i) => {
      const [price, shares] = data[i] || [];
      return `<button type="button" class="depth-row" ${price ? 'data-price="' + price + '"' : 'disabled'}>
        <span>${side}${i + 1}</span><strong class="${direction}">${money(price)}</strong><span>${compact(shares)}</span></button>`;
    }).join('') + '</div>';
  }
  $('depth').innerHTML = rows('买', quote.bids) + rows('卖', quote.asks);
}

function renderAccount() {
  const data = account();
  const entries = data.positions.map(row => {
    const quote = market?.quotes[row.symbol];
    const price = quote?.price;
    const value = price ? price * row.total : null;
    return { ...row, name: quote?.name || row.symbol.slice(2), price, value };
  });
  const valued = entries.every(row => row.value !== null);
  const holdings = valued ? entries.reduce((sum, row) => sum + row.value, 0) : null;
  const total = holdings == null ? null : holdings + data.cash;
  const profit = total == null ? null : total - seed;
  formatField('assets', money(total));
  formatField('returns', profit == null ? none : signed(profit, money), tone(profit));
  if (profit !== null) {
    const ratio = document.createElement('span');
    ratio.className = 'returns-ratio';
    const change = 100 * profit / seed;
    ratio.textContent = change && Math.abs(change) < .01 ? signed(change, n => n.toFixed(4) + '%') : percent(change);
    $('returns').append(ratio);
  }
  formatField('available', money(data.available));
  formatField('market-value', money(holdings));
  formatField('reserved', money(data.cash - data.available));
  $('position-count').textContent = entries.length || '';
  $('order-count').textContent = data.orders.filter(o => o.status === 'open').length || '';
  all('button[data-ledger]').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.ledger === ledger));

  function name(row) {
    return `<button type="button" class="table-symbol" data-symbol="${html(row.symbol)}">${html(row.name)}${row.name !== row.symbol.slice(2) ? '<small>' + html(row.symbol.slice(2)) + '</small>' : ''}</button>`;
  }
  function direction(row) {
    return '<span class="' + (row.side === 'buy' ? 'rise">买入' : 'fall">卖出') + '</span>';
  }
  let columns;
  let records;
  if (ledger === 'positions') {
    columns = ['股票', '持有 / 可卖', '成本价', '现价', '市值', '持仓盈亏'];
    records = entries.map(row => {
      const pl = row.value == null ? null : row.value - row.cost;
      return [name(row), count(row.total) + ' / ' + count(row.available), money(row.cost / row.total), money(row.price), money(row.value),
        '<span class="' + tone(pl) + '">' + (pl == null ? none : signed(pl, money)) + '</span>'];
    });
  } else if (ledger === 'orders') {
    columns = ['股票', '方向', '委托价', '已成 / 委托', '状态', '时间', '操作'];
    records = data.orders.map(row => [name(row), direction(row), money(row.limit), count(row.filled) + ' / ' + count(row.qty),
      row.status === 'open' && row.filled ? '部分成交' : orderStatus[row.status], html(row.date + ' ' + row.time),
      row.status === 'open' ? '<button class="cancel-order" type="button" data-cancel="' + html(row.id) + '">撤单</button>' : none]);
  } else {
    columns = ['股票', '方向', '成交价', '成交数量', '成交金额', '费用', '时间'];
    records = data.fills.map(row => [name(row), direction(row), money(row.price), count(row.qty),
      money(row.price * row.qty), money(row.fee), html(row.date + ' ' + row.time)]);
  }
  const content = records.length ? '<table><thead><tr>' + columns.map(c => '<th scope="col">' + c + '</th>').join('') +
    '</tr></thead><tbody>' + records.map(record => '<tr>' + record.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('') + '</tbody></table>' :
    '<div class="empty-ledger">暂无' + ({ positions: '持仓', orders: '委托', fills: '成交' })[ledger] + '</div>';
  if ($('ledger').dataset.content !== content) {
    $('ledger').innerHTML = content;
    $('ledger').dataset.content = content;
  }
}

function render() {
  renderMode();
  renderIndexes();
  renderList();
  renderQuote();
  renderAccount();
  renderDepth();
  renderOrder();
}

function symbolsFor(target) {
  return [...new Set([symbol, ...accounts[target].positions.map(row => row.symbol), ...watch,
    ...found.map(row => row.symbol)])].slice(0, 65);
}

async function refresh(options = {}) {
  const target = mode;
  const selected = symbol;
  const chartRange = range;
  const epoch = ++requestEpoch;
  const work = [api('/state', { mode: target })];
  if (target === 'live') {
    work.push(api('/market?symbols=' + encodeURIComponent(symbolsFor(target).join(','))));
    if (options.chart || Date.now() - lastChart > 45_000) {
      work.push(api('/chart/' + encodeURIComponent(selected) + '?range=' + chartRange));
    }
  } else {
    work.push(work[0].then(data => data.cursor ?
      api('/replay/market', { symbol: selected, range: chartRange, symbols: symbolsFor(target) }) : null));
  }
  const [stateResult, marketResult, chartResult] = await Promise.allSettled(work);
  if (epoch !== requestEpoch) return;
  if (stateResult.status === 'fulfilled') receive(target, stateResult.value);
  if (marketResult.status === 'fulfilled') {
    market = marketResult.value;
    marketReceived = performance.now();
    marketError = '';
  } else {
    marketError = marketResult.reason.message;
  }
  if (target === 'replay') {
    const current = marketResult.status === 'fulfilled' ? market : null;
    charts = {
      rows: current ? (chartRange === 'day' ? current.daily : current.rows) : [],
      date: current?.clock.date,
      error: marketError,
      loading: false,
    };
  } else if (chartResult) {
    if (chartResult.status === 'fulfilled') {
      const data = chartResult.value;
      charts = { rows: data.rows || [], date: data.date || data.rows?.at(-1)?.date, loading: false };
      lastChart = Date.now();
    } else {
      charts = { ...charts, loading: false, error: '图表连接异常，稍后将重新载入' };
    }
  }
  render();
  if (options.notify && (marketError || stateResult.status === 'rejected')) toast(marketError || stateResult.reason.message);
}

function setMode(next) {
  if (mode === next || busy) return;
  mode = next;
  store('mode', mode);
  market = null;
  marketError = '';
  autoPrice = true;
  charts = { rows: [], loading: true };
  flash();
  render();
  void refresh({ chart: true, notify: true });
  if (mode === 'replay') void refreshDates();
}

async function refreshDates() {
  try {
    sessions = (await api('/sessions')).dates;
    const previous = $('replay-date').value;
    const current = account().cursor?.date;
    $('replay-date').innerHTML = sessions.length ? sessions.map(date =>
      '<option value="' + html(date) + '">' + html(date) + '</option>').join('') : '<option value="">暂无可用交易日</option>';
    $('replay-date').value = [previous, current, sessions.at(-2), sessions[0]].find(date => sessions.includes(date)) || '';
    renderMode();
  } catch (error) {
    $('replay-date').innerHTML = '<option value="">交易日载入失败</option>';
    toast(error.message);
  }
}

function chooseSymbol(next, fromList = false) {
  if (next === symbol) return;
  symbol = next;
  store('symbol', symbol);
  autoPrice = true;
  const rule = boardRules[(currentQuote() || found.find(item => item.symbol === next))?.board];
  if (rule) $('qty').value = String(rule[0]);
  flash();
  charts = { rows: [], loading: true };
  render();
  if (fromList && matchMedia('(max-width: 940px)').matches) document.querySelector('.quote-panel').scrollIntoView();
  void refresh({ chart: true });
}

async function mutate(action, payload, message) {
  if (busy) return false;
  busy = true;
  const target = mode;
  renderMode();
  renderOrder();
  try {
    const response = await api(action, { ...payload, mode: target });
    receive(target, response);
    if (message) toast(typeof message === 'function' ? message(response) : message);
    await refresh({ chart: target === 'replay' });
    return true;
  } catch (error) {
    if (action === '/order') {
      flash(error.message);
      if (!error.status) attemptedOrder = payload;
    } else {
      toast(error.message);
    }
    return false;
  } finally {
    busy = false;
    renderMode();
    renderOrder();
  }
}

$('refresh').addEventListener('click', () => {
  void refresh({ chart: true, notify: true });
  if (mode === 'replay') void refreshDates();
});
all('button[data-mode]').forEach(btn => btn.addEventListener('click', () => setMode(btn.dataset.mode)));
$('clock').textContent = shanghai.format(new Date());
setInterval(() => { $('clock').textContent = shanghai.format(new Date()); }, 1000);
setInterval(async () => {
  if (document.hidden || busy || refreshing || mode !== 'live') return;
  refreshing = true;
  try { await refresh(); }
  finally { refreshing = false; }
}, 10_000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !busy) void refresh({ chart: true });
});

$('search-form').addEventListener('submit', async event => {
  event.preventDefault();
  const q = $('search').value.trim();
  if (!q) return;
  searchText = q;
  searching = true;
  found = [];
  list = 'search';
  renderList();
  try {
    const data = await api('/search?q=' + encodeURIComponent(q));
    if (q !== searchText) return;
    found = data.quotes;
    void refresh();
  } catch (error) {
    if (q === searchText) toast(error.message);
  } finally {
    if (q === searchText) {
      searching = false;
      renderList();
    }
  }
});

all('button[data-list]').forEach(btn => btn.addEventListener('click', () => {
  list = btn.dataset.list;
  renderList();
}));
for (const [id, column] of [['sort-price', 'price'], ['sort-change', 'percent']]) {
  $(id).addEventListener('click', () => {
    sort = { column, direction: sort?.column === column ? -sort.direction : -1 };
    renderList();
  });
}
$('watch-toggle').addEventListener('click', () => {
  if (watch.includes(symbol)) watch = watch.filter(s => s !== symbol);
  else {
    if (watch.length >= 35) return toast('自选列表最多保存 35 只股票。');
    watch = [...watch, symbol];
  }
  store('watch', watch);
  renderQuote();
  renderList();
});
$('jump-search').addEventListener('click', () => $('search').focus());

for (const id of ['indexes', 'stocks', 'ledger']) {
  $(id).addEventListener('click', event => {
    const button = event.target.closest('button[data-symbol]');
    if (button) chooseSymbol(button.dataset.symbol, id !== 'indexes');
    const cancel = event.target.closest('button[data-cancel]');
    if (cancel) void mutate('/cancel', { id: cancel.dataset.cancel }, response => {
      const order = response.orders.find(o => o.id === cancel.dataset.cancel);
      return order?.status === 'cancelled' ? '已撤销未成交部分' : '委托已更新';
    });
  });
}
all('button[data-range]').forEach(btn => btn.addEventListener('click', () => {
  if (range === btn.dataset.range) return;
  range = btn.dataset.range;
  charts = { rows: [], loading: true };
  renderQuote();
  void refresh({ chart: true });
}));
all('button[data-ledger]').forEach(btn => btn.addEventListener('click', () => {
  ledger = btn.dataset.ledger;
  renderAccount();
}));

$('trade-status').addEventListener('click', event => {
  if (event.target.closest('#go-replay')) setMode('replay');
});
$('rules').addEventListener('click', () => $('rules-dialog').showModal());
for (const btn of all('button[data-side]')) btn.addEventListener('click', () => {
  side = btn.dataset.side;
  flash();
  renderOrder();
});
$('order-type').addEventListener('change', () => {
  autoPrice = true;
  flash();
  renderOrder();
});
$('use-price').addEventListener('click', () => { autoPrice = true; renderOrder(); });
$('depth').addEventListener('click', event => {
  const node = event.target.closest('[data-price]');
  if (!node || $('order-type').value === 'instant') return;
  autoPrice = false;
  $('price').value = (Number(node.dataset.price) / 100).toFixed(2);
  renderOrder();
});
$('price').addEventListener('input', () => {
  autoPrice = false;
  flash();
  renderOrder();
});
$('qty').addEventListener('input', () => { flash(); renderOrder(); });
for (const btn of all('button[data-size]')) btn.addEventListener('click', () => {
  const fraction = Number(btn.dataset.size);
  const [min, step] = boardRules[currentQuote()?.board] || [100, 100];
  const price = quotePrice();
  let qty;
  if (side === 'sell') {
    const available = sellable();
    qty = fraction === 1 && available <= 100_000 ? available :
      Math.floor(Math.min(100_000, available * fraction) / step) * step;
    if (qty !== available && qty < min) qty = 0;
  } else {
    const budget = Math.floor(account().available * fraction);
    let low = 0;
    let high = Math.floor(Math.min(100_000, budget / price) / step);
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      const total = middle * step * price;
      if (total + fee(total, side) <= budget) low = middle;
      else high = middle - 1;
    }
    qty = low * step >= min ? low * step : 0;
  }
  $('qty').value = qty ? String(qty) : '';
  renderOrder();
});

$('order-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!activeTrade() || busy) return;
  const quote = currentQuote();
  const qty = /^(\d{1,6})$/.test($('qty').value) ? Number($('qty').value) : 0;
  const price = quotePrice();
  const type = $('order-type').value;
  const [min, step] = boardRules[quote.board];
  if (!qty || qty > 100_000) return flash('单笔数量须为 1 至 100,000 股。');
  if (side === 'sell' && qty > sellable()) return flash('可卖股份不足。今天买入的股份在下一交易日方可卖出。');
  const oddLot = side === 'sell' && (qty === sellable() || (step > 1 && qty % step && qty % step === sellable() % step));
  if (!oddLot && (qty < min || qty % step)) {
    return flash(step === 1 ? '该板块委托至少 ' + min + ' 股。' : '请填 100 股的整数倍。');
  }
  if (!price) return flash('请填写有效价格，精确到 0.01 元。');
  const value = qty * price;
  const estimated = value + fee(value, side);
  if (side === 'buy' && estimated > account().available) return flash('可用资金不足。');
  const matchesAttempt = attemptedOrder && attemptedOrder.symbol === symbol && attemptedOrder.side === side &&
    attemptedOrder.qty === qty && attemptedOrder.type === type && (type === 'instant' || attemptedOrder.price === price) && attemptedOrder.mode === mode;
  pendingOrder = { id: matchesAttempt ? attemptedOrder.id : randomHex(16), symbol, side, type, qty, price, mode };
  $('confirm-title').textContent = '确认模拟' + (side === 'buy' ? '买入' : '卖出');
  const fields = [['股票', quote.name + ' ' + symbol.slice(2)], ['委托方式', type === 'limit' ? '限价' : '对手价即时'],
    [type === 'limit' ? '委托价格' : '参考对手价', '¥ ' + money(price)], ['数量', count(qty) + ' 股']];
  $('confirm-summary').innerHTML = fields.map(([label, value]) => '<div><dt>' + label + '</dt><dd>' + html(value) + '</dd></div>').join('');
  $('confirm-note').textContent = type === 'limit' ? '以设定价格或更优价格撮合，未成交部分保留至当日收盘。' :
    '以确认时的对手一档价格撮合，未成交部分自动撤销。';
  $('confirm-dialog').returnValue = '';
  $('confirm-dialog').showModal();
});

$('confirm-dialog').addEventListener('close', async () => {
  if ($('confirm-dialog').returnValue !== 'confirm' || !pendingOrder) return;
  const request = pendingOrder;
  pendingOrder = null;
  if (request.mode !== mode) return;
  flash();
  const success = await mutate('/order', request, response => {
    const order = response.orders.find(row => row.id === request.id);
    if (order?.status === 'filled') return '模拟成交 ' + count(order.filled) + ' 股';
    if (order?.status === 'cancelled') return order.filled ? '已部分成交，余量撤销' : '暂无成交，余量已撤销';
    return order?.filled ? '已部分成交，其余等待撮合' : '已提交限价委托';
  });
  if (success) {
    attemptedOrder = null;
    ledger = 'orders';
    renderAccount();
  }
});

$('replay-start').addEventListener('click', () => {
  const date = $('replay-date').value;
  if (!date) return;
  if (account().cursor && !window.confirm('重新开始会重置回放持仓和可用资金，旧记录会留在操盘日志。确定重新开始？')) return;
  void mutate('/replay/start', { date }, '已进入 ' + date + ' 的历史回放');
});
$('replay-advance').addEventListener('click', () => {
  void mutate('/replay/advance', { step: Number($('replay-step').value) });
});
$('replay-next').addEventListener('click', () => {
  void mutate('/replay/advance', { step: 'day' }, response => '已进入 ' + response.cursor.date);
});

render();
void refresh({ chart: true, notify: true });
if (mode === 'replay') void refreshDates();
