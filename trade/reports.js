const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const base = /(^|\.)wanderingfiction\.xyz$/.test(location.hostname)
  ? 'https://api.wanderingfiction.xyz/trade/api' : '/trade/api';
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const liveStatus = { filled: '已成交', open: '待成交', expired: '已到期', cancelled: '已撤' };
const price = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const integer = new Intl.NumberFormat('zh-CN');
const money = (x) => x == null ? '—' : '¥' + price.format(x / 100);
const point = (x) => x == null ? '—' : price.format(x / 100);
const count = (x) => integer.format(x);
const change = (x) => x == null ? '—' : (x > 0 ? '+' : '') + x.toFixed(2) + '%';
const signedMoney = (x) => x == null ? '—' : (x < 0 ? '−' : x > 0 ? '+' : '') + money(Math.abs(x));
const color = (x) => x > 0 ? 'rise' : x < 0 ? 'fall' : '';
const number = (text, sign) => '<span class="' + color(sign) + '">' + escape(text) + '</span>';
const status = (text) => '<p class="research-empty">' + escape(text) + '</p>';
const statusAlert = (text) => '<p class="paper-alert">' + escape(text) + '</p>';
const shanghaiDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());

function storage(name) {
  try { return JSON.parse(localStorage.getItem('wf-trade:' + name)); }
  catch { return null; }
}
let view = location.hash === '#journal' ? 'journal' : 'market';
let mode = storage('mode') === 'replay' ? 'replay' : 'live';
let phase;
let market;
let marketRequest = 0;
let journalRequest = 0;
let detailRequest = 0;
let days = [];
let selected;
let more = false;
const identity = () => storage('key');

async function api(path, data) {
  const signal = AbortSignal.timeout(12_000);
  const options = data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {};
  const response = await fetch(base + path, { ...options, signal, cache: 'no-store' });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || '暂时无法读取数据，请稍后重试。');
  return payload;
}

function link(item) {
  let url;
  try { url = new URL(item.url); } catch { return escape(item.title); }
  if (url.protocol !== 'https:') return escape(item.title);
  return `<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${escape(item.title)}</a>`;
}

function facts(items, className) {
  return '<dl class="' + className + '">' + items.map(([label, value]) =>
    '<div><dt>' + escape(label) + '</dt><dd>' + value + '</dd></div>').join('') + '</dl>';
}

function table(head, rows) {
  if (!rows.length) return status('暂无记录。');
  return '<div class="table-scroll research-table"><table><thead><tr>' +
    head.map(item => '<th scope="col">' + escape(item) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(item => '<td>' + item + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
}

function renderMarket() {
  if (!market) return;
  const phaseInfo = market.phases.find(x => x.id === phase);
  for (const btn of all('[data-phase]')) {
    const key = btn.dataset.phase;
    btn.setAttribute('aria-pressed', String(key === phase));
    btn.querySelector('small').textContent = market.reports[key] ? (market.reports[key].backfill ? '补录' : '已发布') :
      market.date === market.today ? '待发布' : '';
  }
  const report = market.reports[phase];
  if (!report) {
    $('market-report').innerHTML = market.date === market.today
      ? status(phaseInfo.title + '预计于 ' + phaseInfo.time + ' 发布。')
      : status('这一天还没有这份简报。');
    return;
  }
  const note = report.backfill
    ? statusAlert('补录简报。行情按对应时点重建，要闻限于可确认已在 ' + report.cutoff + ' 前发布的内容。')
    : report.status === 'unconfirmed' ? statusAlert('交易日状态待确认，盘前情景以最近交易日数据为依据。') : '';
  const briefTitle = phaseInfo.title + ' · ' + market.date;
  const metrics = facts(report.indexes.map(row => [row.name,
    escape(point(row.price)) + '<small class="' + color(row.percent) + '">' + change(row.percent) + '</small>']), 'report-indexes');
  const points = report.points.length ? '<div class="paper-block"><h3>盘面解读</h3><ul class="notes">' +
    report.points.map(item => '<li><b>' + escape(item.title) + '</b>　' + escape(item.text) + '</li>').join('') + '</ul></div>' : '';
  const news = report.news.length ? '<ul class="news-items">' + report.news.map(item =>
    '<li><div class="news-meta"><b>' + escape(item.category) + '</b><span>' + escape(item.source) +
    '</span><time>' + escape(item.date + (item.time ? ' ' + item.time : '')) + '</time></div>' + link(item) + (item.summary ? '<span class="news-meta">' + escape(item.summary) + '</span>' : '') + '</li>').join('') +
    '</ul>' : status('这个时段没有已核实的要闻条目。');
  const indexLabel = report.phase === 'morning' || report.status === 'closed' ? '最近交易日收盘' :
    report.phase === 'midday' ? '上午收盘快照' : '当日收盘快照';
  $('market-report').innerHTML = '<div class="paper-head"><h2>' + escape(report.headline) + '</h2><span>' + escape(briefTitle) +
    '</span></div>' + note + '<p class="paper-summary">' + escape(report.summary) + '</p><div class="paper-block"><h3>' +
    indexLabel + '</h3>' + metrics + '</div>' + points + '<div class="paper-block"><h3>' +
    (report.phase === 'midday' ? '午间要闻与公告' : '相关要闻与公告') + '</h3>' + news +
    '</div><div class="report-foot">' + report.sources.map(link).join('') + '</div>';
}

async function loadMarket(date = $('market-date').value, reset = false) {
  const request = ++marketRequest;
  try {
    const next = await api('/briefs' + (date ? '?date=' + encodeURIComponent(date) : ''));
    if (request !== marketRequest) return;
    market = next;
    $('market-date').max = next.today;
    $('market-date').value = next.date;
    if (!phase || reset) phase = ['evening', 'midday', 'morning'].find(id => market.reports[id]) || 'morning';
    renderMarket();
  } catch (error) {
    if (request === marketRequest) $('market-report').innerHTML = status(error.message || '简报连接失败。');
  }
}

function renderDays() {
  const choose = days.map((row, i) => {
    const active = row.date === selected?.date && row.run === selected.run;
    const updated = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(row.updated);
    return `<button class="day-button" type="button" data-day="${i}" aria-pressed="${active}">
      <strong>${escape(row.date)}</strong><span>${row.reviewed ? '已复盘' : row.ready ? '待分析' : '已记录'}${mode === 'replay' ? ' · ' + escape(updated) : ''}</span></button>`;
  });
  $('journal-days').innerHTML = choose.join('') || status('暂无交易日');
  $('older-days').hidden = !more;
  for (const btn of all('[data-log-mode]')) btn.setAttribute('aria-pressed', btn.dataset.logMode === mode);
}

function renderDay(data) {
  const review = data.report;
  let analysis;
  if (review) {
    const highlights = facts([
      ['当日盈亏', number(signedMoney(review.pnl), review.pnl)],
      ['期末总资产', money(review.endAssets)],
      ['成交总额', money(review.buy + review.sell)],
      ['交易费用', money(review.fees)],
    ], 'report-stats');
    const performance = review.executions.map(line => [
      escape(line.name + ' ' + line.symbol.slice(2)), count(line.buyQty), point(line.buyAverage),
      count(line.sellQty), point(line.sellAverage), point(line.close),
    ]);
    const notes = review.notes.length ? '<ul class="notes">' + review.notes.map(x => '<li>' + escape(x) + '</li>').join('') + '</ul>' : '';
    const overview = '共 ' + count(review.orders) + ' 笔委托，' + count(review.filled) + ' 笔有成交。' +
      (review.turnover != null ? '买卖成交额为期初资产的 ' + change(review.turnover).replace('+', '') + '。' : '') +
      (review.concentration != null ? '最大单只持仓占收盘资产 ' + change(review.concentration).replace('+', '') + '。' : '') +
      (review.periodReturn != null && review.benchmark != null ?
        '组合当日 ' + change(review.periodReturn) + '，同期上证指数 ' + change(review.benchmark) + '。' : '');
    analysis = highlights + '<p class="paper-summary">' + escape(overview) + '</p>' +
      '<div class="paper-block"><h3>交易复盘</h3>' + notes + '</div>' +
      (performance.length ? '<div class="paper-block"><h3>成交均价与收盘对照</h3>' +
        table(['股票', '买入股数', '买入均价', '卖出股数', '卖出均价', '收盘价'], performance) + '</div>' : '');
  } else {
    analysis = status(data.ready ? '盘后复盘正在生成，委托与成交已保存。' :
      data.endedEarly ? '本局提前结束，已保留操作记录。' : mode === 'live' ? '当前显示已记录的操作。交易日收盘后生成复盘。' : '当前显示已记录的操作。完成这一日回放后生成复盘。');
  }
  const orders = data.orders.map(row => [
    escape(row.name + ' ' + row.symbol.slice(2)), escape(row.time), row.side === 'buy' ? '买入' : '卖出',
    point(row.limit), count(row.filled) + ' / ' + count(row.qty), escape(liveStatus[row.status]),
  ]);
  const fills = data.fills.map(row => [
    escape(row.name + ' ' + row.symbol.slice(2)), escape(row.time), row.side === 'buy' ? '买入' : '卖出',
    point(row.price), count(row.qty), money(row.fee),
  ]);
  $('journal-report').innerHTML = '<div class="paper-head"><h2>' + escape(data.date) + ' 操盘记录</h2><span>' +
    (mode === 'live' ? '实时模拟' : '历史回放') + '</span></div>' + analysis +
    '<details' + (orders.length ? ' open' : '') + '><summary>委托记录 · ' + orders.length + '</summary>' +
    table(['股票', '时间', '方向', '限价', '已成 / 委托', '状态'], orders) +
    '</details><details><summary>成交明细 · ' + fills.length + '</summary>' +
    table(['股票', '时间', '方向', '成交价', '成交股数', '费用'], fills) + '</details>';
}

async function loadDay(row) {
  selected = row;
  renderDays();
  const request = ++detailRequest;
  try {
    const data = await api('/journal/day', { key: identity(), mode, run: row.run, date: row.date });
    if (request === detailRequest && view === 'journal') renderDay(data);
  } catch (error) {
    if (request === detailRequest) $('journal-report').innerHTML = status(error.message);
  }
}

async function loadJournal(append = false) {
  const request = ++journalRequest;
  ++detailRequest;
  const key = identity();
  if (!key) {
    renderDays();
    $('journal-report').innerHTML = status('请用交易时的浏览器打开这里。模拟盘开始记录后，每日日志会出现在此处。');
    return;
  }
  try {
    const next = await api('/journal', { key, mode, offset: append ? days.length : 0 });
    if (request !== journalRequest || view !== 'journal') return;
    const old = selected;
    days = append ? [...days, ...next.days] : next.days;
    more = next.more;
    if (days.length) await loadDay(days.find(x => x.date === old?.date && x.run === old.run) || days[0]);
    else {
      renderDays();
      $('journal-report').innerHTML = status(mode === 'live' ? '暂无实时记录。提交首笔模拟委托后，操盘日志会自动保存。' : '暂无回放记录。开始历史回放后，可在这里查看每一局。');
    }
  } catch (error) {
    if (request === journalRequest) $('journal-report').innerHTML = status(error.message);
  }
}

function show(next) {
  view = next;
  for (const btn of all('[data-view]')) btn.setAttribute('aria-pressed', btn.dataset.view === view);
  $('market-view').hidden = view !== 'market';
  $('journal-view').hidden = view !== 'journal';
  if (view === 'market') void loadMarket();
  else void loadJournal();
}

all('[data-view]').forEach(btn => btn.addEventListener('click', () => {
  history.replaceState(null, '', btn.dataset.view === 'journal' ? '#journal' : location.pathname + location.search);
  show(btn.dataset.view);
}));
all('[data-phase]').forEach(btn => btn.addEventListener('click', () => {
  phase = btn.dataset.phase;
  renderMarket();
}));
all('[data-log-mode]').forEach(btn => btn.addEventListener('click', () => {
  mode = btn.dataset.logMode;
  selected = null;
  days = [];
  more = false;
  renderDays();
  $('journal-report').innerHTML = status('正在加载操盘日志…');
  void loadJournal();
}));
$('journal-days').addEventListener('click', event => {
  const button = event.target.closest('[data-day]');
  if (button) void loadDay(days[Number(button.dataset.day)]);
});
$('older-days').addEventListener('click', () => void loadJournal(true));
$('market-date').addEventListener('change', () => void loadMarket($('market-date').value, true));
$('market-date').value = shanghaiDate();
show(view);
setInterval(() => {
  if (document.hidden) return;
  if (view === 'market' && $('market-date').value === shanghaiDate()) void loadMarket();
  if (view === 'journal' && days.length <= 30 && !selected?.reviewed) void loadJournal();
}, 45_000);
