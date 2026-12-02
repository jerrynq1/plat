import {
  createChart,
  CandlestickSeries,
  LineSeries,
  BarSeries,
} from 'https://cdn.jsdelivr.net/npm/lightweight-charts@5.3.0/+esm';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const CONFIGS = {
  USTEC: { label: 'US Tech 100', price: 27300, volatility: 3.8, spread: 0.8, precision: 2, minMove: 0.01, interval: 1 },
  US500: { label: 'US 500', price: 6180, volatility: 1.15, spread: 0.5, precision: 2, minMove: 0.01, interval: 1 },
  XAUUSD: { label: 'Gold', price: 2660, volatility: 0.62, spread: 0.18, precision: 2, minMove: 0.01, interval: 1 },
  EURUSD: { label: 'Euro / US Dollar', price: 1.085, volatility: 0.00016, spread: 0.00008, precision: 5, minMove: 0.00001, interval: 0.00001 },
};
const TF_SECONDS = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400 };
const COLORS = { up: '#3186f6', down: '#ef5963', green: '#20bf91', red: '#f0525e', amber: '#e8ac4d' };

let symbol = 'USTEC';
let config = CONFIGS[symbol];
let marketPrice = config.price;
let previousPrice = marketPrice;
let balance = 100000;
let positions = [];
let pendingOrders = [];
let activeChartId = 0;
let activeTool = 'cursor';
let currentTab = 'positions';
let currentLayout = 4;
let selectedChartType = 'candles';
let emaEnabled = false;
let nextTradeId = 1;
let chartStates = [];
let priceMove = 0;

const chartGrid = $('#chartGrid');
const toastStack = $('#toastStack');

function formatPrice(value) {
  return Number(value).toLocaleString('en-US', { minimumFractionDigits: config.precision, maximumFractionDigits: config.precision });
}
function formatMoney(value) {
  return Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatTime(timestamp) {
  return new Date(timestamp * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
function randomBetween(min, max) { return min + Math.random() * (max - min); }
function roundPrice(value) {
  const decimals = config.precision;
  return Number(value.toFixed(decimals));
}
function toast(message, kind = '') {
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.textContent = message;
  toastStack.append(node);
  setTimeout(() => node.remove(), 3000);
}
function quote() {
  return { bid: marketPrice - config.spread / 2, ask: marketPrice + config.spread / 2 };
}
function updateHeader() {
  const q = quote();
  const delta = marketPrice - previousPrice;
  const pct = previousPrice ? delta / previousPrice * 100 : 0;
  $('#lastPrice').textContent = formatPrice(marketPrice);
  $('#priceChange').textContent = `${delta >= 0 ? '+' : ''}${formatPrice(delta)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
  $('#priceChange').className = delta >= 0 ? 'positive' : 'negative';
  $('#bidPrice').textContent = formatPrice(q.bid);
  $('#askPrice').textContent = formatPrice(q.ask);
  $('#sellButtonPrice').textContent = formatPrice(q.bid);
  $('#buyButtonPrice').textContent = formatPrice(q.ask);
  $('#spreadLabel').textContent = `Spread ${formatPrice(config.spread)}`;
  $('#instrumentSub').textContent = `${config.label} · Synthetic USD feed`;
  $('#equityValue').textContent = `${formatMoney(balance + floatingPnl())} USD`;
}
function floatingPnl() {
  return positions.reduce((sum, p) => sum + (marketPrice - p.entry) * (p.side === 'buy' ? 1 : -1) * p.qty, 0);
}
function updateAccount() {
  const floating = floatingPnl();
  $('#balanceValue').textContent = formatMoney(balance);
  $('#floatingValue').textContent = `${floating >= 0 ? '+' : ''}${formatMoney(floating)}`;
  $('#floatingValue').className = floating > 0 ? 'positive' : floating < 0 ? 'negative' : 'neutral';
  $('#positionCount').textContent = String(positions.length);
  $('#positionsBadge').textContent = String(positions.length);
  $('#ordersBadge').textContent = String(pendingOrders.length);
  $('#equityValue').textContent = `${formatMoney(balance + floating)} USD`;
  renderManagementList();
}
function chartOptions(host) {
  return {
    width: Math.max(100, host.clientWidth),
    height: Math.max(100, host.clientHeight),
    layout: {
      background: { type: 'solid', color: '#10171d' },
      textColor: '#8d9da7',
      fontFamily: "'DM Mono', ui-monospace, monospace",
      fontSize: 10,
      attributionLogo: true,
    },
    grid: {
      vertLines: { visible: false },
      horzLines: { visible: false },
    },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.10 }, minimumWidth: 55 },
    leftPriceScale: { visible: false },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 5, fixLeftEdge: true, tickMarkFormatter: (time) => {
      const d = typeof time === 'number' ? new Date(time * 1000) : new Date(Date.UTC(time.year, time.month - 1, time.day));
      return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    } },
    crosshair: {
      vertLine: { color: '#526574', width: 1, style: 3, labelBackgroundColor: '#2b4050' },
      horzLine: { color: '#526574', width: 1, style: 3, labelBackgroundColor: '#2b4050' },
    },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
  };
}
function generateCandles(count, interval, startPrice) {
  const now = Math.floor(Date.now() / 1000);
  const baseTime = Math.floor(now / interval) * interval - count * interval;
  let previous = startPrice;
  const output = [];
  for (let i = 0; i < count; i++) {
    const open = previous;
    const drift = (Math.random() - 0.49) * config.volatility * 3.2;
    const close = roundPrice(open + drift);
    const wick = Math.random() * config.volatility * 1.5;
    output.push({
      time: baseTime + i * interval,
      open: roundPrice(open),
      high: roundPrice(Math.max(open, close) + wick),
      low: roundPrice(Math.min(open, close) - wick * randomBetween(0.45, 1.15)),
      close,
    });
    previous = close;
  }
  const adjustment = startPrice - output[output.length - 1].close;
  return output.map((bar) => ({ time: bar.time, open: roundPrice(bar.open + adjustment), high: roundPrice(bar.high + adjustment), low: roundPrice(bar.low + adjustment), close: roundPrice(bar.close + adjustment) }));
}
function makeChartCard(id, tf) {
  const card = document.createElement('article');
  card.className = `chart-card ${id === activeChartId ? 'active-chart' : ''}`;
  card.dataset.chartId = String(id);
  card.innerHTML = `
    <div class="chart-card-head">
      <div class="chart-title-group"><span class="chart-symbol">${symbol}</span><span class="chart-description">${config.label}</span><span class="chart-card-price">${formatPrice(marketPrice)}</span></div>
      <div class="chart-card-tools"><select class="chart-tf-select" aria-label="Chart ${id + 1} timeframe">${Object.keys(TF_SECONDS).map((key) => `<option value="${key}" ${tf === key ? 'selected' : ''}>${key.toUpperCase()}</option>`).join('')}</select></div>
    </div>
    <div class="chart-stage">
      <div class="chart-host"></div>
      <svg class="drawing-layer" aria-hidden="true"></svg>
      <div class="trade-overlay"></div>
    </div>`;
  chartGrid.append(card);
  const host = $('.chart-host', card);
  const stage = $('.chart-stage', card);
  const chart = createChart(host, chartOptions(host));
  const candleSeries = chart.addSeries(CandlestickSeries, {
    upColor: COLORS.up, downColor: COLORS.down,
    borderUpColor: COLORS.up, borderDownColor: COLORS.down,
    wickUpColor: COLORS.up, wickDownColor: COLORS.down,
    priceLineColor: '#627c8d', priceLineStyle: 2, priceLineWidth: 1,
    lastValueVisible: true, priceLineVisible: true,
  });
  candleSeries.applyOptions({ priceFormat: { type: 'price', precision: config.precision, minMove: config.minMove } });
  const interval = TF_SECONDS[tf];
  const data = generateCandles(180, interval, marketPrice);
  candleSeries.setData(data);
  const state = { id, tf, card, stage, host, chart, series: candleSeries, candles: data, lastBarAt: Date.now(), drawings: [], pendingAnchor: null, emaSeries: null, lineSeries: null, barsSeries: null };
  chartStates[id] = state;
  chart.timeScale().fitContent();
  chart.subscribeClick((param) => onChartClick(state, param));
  const observer = new ResizeObserver(() => {
    if (host.clientWidth > 0 && host.clientHeight > 0) {
      chart.applyOptions({ width: host.clientWidth, height: host.clientHeight });
      renderDrawings(state);
      renderTradeLines();
    }
  });
  observer.observe(stage);
  state.observer = observer;
  card.addEventListener('click', () => setActiveChart(id));
  $('.chart-tf-select', card).addEventListener('change', (event) => {
    event.stopPropagation();
    changeTimeframe(state, event.target.value);
  });
  if (emaEnabled) addEma(state);
  return state;
}
function buildCharts() {
  chartStates.forEach((state) => {
    if (state) {
      state.observer?.disconnect();
      state.chart.remove();
    }
  });
  chartStates = [];
  chartGrid.innerHTML = '';
  const tfs = ['1m', '5m', '15m', '1h'];
  tfs.forEach((tf, id) => makeChartCard(id, tf));
  applyLayout(currentLayout);
  setActiveChart(activeChartId);
  renderTradeLines();
}
function applyLayout(layout) {
  currentLayout = layout;
  chartGrid.classList.remove('one-up', 'two-up', 'four-up');
  chartGrid.classList.add(layout === 1 ? 'one-up' : layout === 2 ? 'two-up' : 'four-up');
  chartStates.forEach((state, index) => {
    state.card.classList.toggle('hidden-card', index >= layout);
  });
  $$('.layout-button').forEach((button) => button.classList.toggle('active', Number(button.dataset.layout) === layout));
  setTimeout(() => chartStates.forEach((state) => {
    if (!state.card.classList.contains('hidden-card')) {
      state.chart.applyOptions({ width: state.host.clientWidth, height: state.host.clientHeight });
      renderDrawings(state);
    }
  }), 40);
}
function setActiveChart(id) {
  activeChartId = id;
  chartStates.forEach((state) => state.card.classList.toggle('active-chart', state.id === id));
  const tf = chartStates[id]?.tf;
  $('#activeChartLabel').textContent = `Chart ${id + 1} active · ${tf?.toUpperCase() || ''}`;
  $$('.tf-button').forEach((button) => button.classList.toggle('active', button.dataset.tf === tf));
  renderTradeLines();
}
function changeTimeframe(state, tf) {
  state.tf = tf;
  const data = generateCandles(180, TF_SECONDS[tf], marketPrice);
  state.candles = data;
  state.series.setData(selectedChartType === 'line' ? data.map((bar) => ({ time: bar.time, value: bar.close })) : data);
  state.lastBarAt = Date.now();
  if (state.emaSeries) updateEma(state);
  state.chart.timeScale().fitContent();
  $('.chart-tf-select', state.card).value = tf;
  if (state.id === activeChartId) {
    $$('.tf-button').forEach((b) => b.classList.toggle('active', b.dataset.tf === tf));
    $('#activeChartLabel').textContent = `Chart ${state.id + 1} active · ${tf.toUpperCase()}`;
  }
  renderDrawings(state);
}
function switchSymbol(nextSymbol) {
  symbol = nextSymbol;
  config = CONFIGS[symbol];
  previousPrice = config.price;
  marketPrice = config.price;
  priceMove = 0;
  positions = [];
  pendingOrders = [];
  $('#symbolSelect').value = symbol;
  $('#slInput').value = '';
  $('#tpInput').value = '';
  $('#limitPriceInput').value = '';
  buildCharts();
  if (selectedChartType !== 'candles') setChartType(selectedChartType);
  updateHeader();
  updateAccount();
  toast(`Đã chuyển sang ${symbol} · dữ liệu giả lập`, 'success');
}
function addEma(state) {
  if (state.emaSeries) return;
  state.emaSeries = state.chart.addSeries(LineSeries, { color: '#e8b45d', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: 'EMA 20' });
  updateEma(state);
}
function removeEma(state) {
  if (!state.emaSeries) return;
  state.chart.removeSeries(state.emaSeries);
  state.emaSeries = null;
}
function updateEma(state) {
  if (!state.emaSeries) return;
  const period = 20;
  const alpha = 2 / (period + 1);
  let ema = state.candles[0]?.close ?? marketPrice;
  const values = state.candles.map((bar, index) => {
    ema = index === 0 ? bar.close : bar.close * alpha + ema * (1 - alpha);
    return { time: bar.time, value: ema };
  });
  state.emaSeries.setData(values);
}
function setChartType(type) {
  selectedChartType = type;
  chartStates.forEach((state) => {
    // Remove the currently active main series exactly once before replacing it.
    if (state.series) state.chart.removeSeries(state.series);
    state.series = null;
    state.lineSeries = null;
    state.barsSeries = null;

    if (type === 'candles') {
      state.series = state.chart.addSeries(CandlestickSeries, {
        upColor: COLORS.up, downColor: COLORS.down, borderUpColor: COLORS.up, borderDownColor: COLORS.down,
        wickUpColor: COLORS.up, wickDownColor: COLORS.down, priceLineVisible: true, lastValueVisible: true,
      });
      state.series.applyOptions({ priceFormat: { type: 'price', precision: config.precision, minMove: config.minMove } });
      state.series.setData(state.candles);
    } else if (type === 'line') {
      state.lineSeries = state.chart.addSeries(LineSeries, { color: '#49a2ff', lineWidth: 2, priceLineVisible: true, lastValueVisible: true });
      state.lineSeries.applyOptions({ priceFormat: { type: 'price', precision: config.precision, minMove: config.minMove } });
      state.lineSeries.setData(state.candles.map((bar) => ({ time: bar.time, value: bar.close })));
      state.series = state.lineSeries;
    } else {
      state.barsSeries = state.chart.addSeries(BarSeries, { upColor: COLORS.up, downColor: COLORS.down, openVisible: true, thinBars: true, priceLineVisible: true, lastValueVisible: true });
      state.barsSeries.applyOptions({ priceFormat: { type: 'price', precision: config.precision, minMove: config.minMove } });
      state.barsSeries.setData(state.candles);
      state.series = state.barsSeries;
    }
    if (emaEnabled && state.emaSeries) updateEma(state);
  });
  const labels = { candles: 'Candles', line: 'Line', bars: 'Bars' };
  $('#chartTypeButton').innerHTML = `▥ <span>${labels[type]}</span>⌄`;
  renderTradeLines();
  renderDrawingsAll();
}
function onChartClick(state, param) {
  if (!param?.point || !state.series) return;
  const { x, y } = param.point;
  const price = state.series.coordinateToPrice(y);
  const time = param.time || state.chart.timeScale().coordinateToTime(x);
  if (activeTool === 'horizontal' && price != null) {
    state.drawings.push({ type: 'horizontal', price, color: '#d9a85c' });
    renderDrawings(state);
    toast(`Horizontal line · ${formatPrice(price)}`);
  } else if (activeTool === 'vertical' && time != null) {
    state.drawings.push({ type: 'vertical', time, color: '#9aabb5' });
    renderDrawings(state);
    toast(`Vertical line · ${formatTime(Number(time))}`);
  } else if (['trend', 'ray', 'measure'].includes(activeTool) && price != null && time != null) {
    if (!state.pendingAnchor) {
      state.pendingAnchor = { time, price };
      toast('Chọn điểm thứ hai trên chart.');
    } else {
      state.drawings.push({ type: activeTool, p1: state.pendingAnchor.price, t1: state.pendingAnchor.time, p2: price, t2: time, color: activeTool === 'measure' ? '#e6b35e' : '#6eaee7' });
      state.pendingAnchor = null;
      renderDrawings(state);
    }
  } else if (activeTool === 'text' && price != null && time != null) {
    const note = window.prompt('Nội dung ghi chú:');
    if (note) { state.drawings.push({ type: 'text', time, price, text: note.slice(0, 60), color: '#e2b667' }); renderDrawings(state); }
  } else if (activeTool === 'erase') {
    state.drawings.pop();
    renderDrawings(state);
  }
}
function renderDrawingsAll() { chartStates.forEach(renderDrawings); }
function renderDrawings(state) {
  const svg = $('.drawing-layer', state.card);
  if (!svg || !state.series) return;
  const width = Math.max(1, state.stage.clientWidth - 58);
  const height = Math.max(1, state.stage.clientHeight - 25);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  const parts = [];
  for (const item of state.drawings) {
    if (item.type === 'horizontal') {
      const y = state.series.priceToCoordinate(item.price);
      if (y == null) continue;
      parts.push(`<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="${item.color}" stroke-width="1.2" stroke-dasharray="5 4" opacity=".9"/>`);
      parts.push(`<text x="8" y="${Math.max(12, y - 5)}" fill="${item.color}" font-size="9">${formatPrice(item.price)}</text>`);
    } else if (item.type === 'vertical') {
      const x = state.chart.timeScale().timeToCoordinate(item.time);
      if (x == null) continue;
      parts.push(`<line x1="${x}" y1="0" x2="${x}" y2="${height}" stroke="${item.color}" stroke-width="1.2" stroke-dasharray="4 4" opacity=".85"/>`);
    } else if (['trend', 'ray', 'measure'].includes(item.type)) {
      const x1 = state.chart.timeScale().timeToCoordinate(item.t1);
      const y1 = state.series.priceToCoordinate(item.p1);
      const x2raw = state.chart.timeScale().timeToCoordinate(item.t2);
      const y2raw = state.series.priceToCoordinate(item.p2);
      if ([x1, y1, x2raw, y2raw].some((v) => v == null)) continue;
      let x2 = x2raw, y2 = y2raw;
      if (item.type === 'ray' && x2 !== x1) y2 = y1 + (y2raw - y1) * (width - x1) / (x2raw - x1), x2 = width;
      parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${item.color}" stroke-width="1.5" ${item.type === 'measure' ? 'stroke-dasharray="4 3"' : ''}/>`);
      parts.push(`<circle cx="${x1}" cy="${y1}" r="2.5" fill="${item.color}"/><circle cx="${x2raw}" cy="${y2raw}" r="2.5" fill="${item.color}"/>`);
      if (item.type === 'measure') {
        const delta = item.p2 - item.p1;
        const label = `${delta >= 0 ? '+' : ''}${formatPrice(delta)} (${(delta / item.p1 * 100).toFixed(2)}%)`;
        parts.push(`<text x="${Math.min(width - 100, Math.max(4, (x1 + x2raw) / 2))}" y="${Math.max(12, (y1 + y2raw) / 2 - 7)}" fill="${item.color}" font-size="9">${label}</text>`);
      }
    } else if (item.type === 'text') {
      const x = state.chart.timeScale().timeToCoordinate(item.time);
      const y = state.series.priceToCoordinate(item.price);
      if (x == null || y == null) continue;
      const safeText = item.text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
      parts.push(`<rect x="${x}" y="${y - 19}" width="${Math.max(38, safeText.length * 6 + 12)}" height="21" rx="4" fill="#29333a" stroke="${item.color}"/><text x="${x + 6}" y="${y - 5}" fill="#f2d9a8" font-size="9">${safeText}</text>`);
    }
  }
  if (state.pendingAnchor) {
    const x = state.chart.timeScale().timeToCoordinate(state.pendingAnchor.time);
    const y = state.series.priceToCoordinate(state.pendingAnchor.price);
    if (x != null && y != null) parts.push(`<circle cx="${x}" cy="${y}" r="4" fill="#e8ad4e" stroke="#10171d" stroke-width="2"/>`);
  }
  svg.innerHTML = parts.join('');
}
function setTool(tool) {
  activeTool = tool;
  chartStates.forEach((state) => { state.pendingAnchor = null; state.stage.classList.toggle('drawing-mode', !['cursor', 'crosshair'].includes(tool)); });
  $$('.tool-button').forEach((button) => button.classList.toggle('active', button.dataset.tool === tool));
  const hints = { cursor: 'Cursor mode', crosshair: 'Crosshair mode', trend: 'Trend line · click 2 points', horizontal: 'Horizontal line · click chart', vertical: 'Vertical line · click chart', ray: 'Ray · click 2 points', measure: 'Measure · click 2 points', text: 'Text note · click chart', erase: 'Erase · remove last drawing' };
  $('#toolHint').textContent = hints[tool] || 'Cursor mode';
}
function renderTradeLines() {
  chartStates.forEach((state) => {
    const overlay = $('.trade-overlay', state.card);
    if (!overlay || !state.series) return;
    const lines = [];
    positions.forEach((position) => {
      const entryLabel = `${position.side.toUpperCase()} ${position.qty.toFixed(2)} · ${formatPrice(position.entry)}`;
      lines.push(makeLineMarkup(state, position.entry, 'entry-line', entryLabel, false, position.id, 'entry'));
      if (position.sl != null) lines.push(makeLineMarkup(state, position.sl, 'sl-line', `SL ${formatPrice(position.sl)}`, true, position.id, 'sl'));
      if (position.tp != null) lines.push(makeLineMarkup(state, position.tp, 'tp-line', `TP ${formatPrice(position.tp)}`, true, position.id, 'tp'));
    });
    pendingOrders.forEach((order) => {
      lines.push(makeLineMarkup(state, order.price, 'pending-line', `${order.side.toUpperCase()} LIMIT ${order.qty.toFixed(2)} · ${formatPrice(order.price)}`, true, order.id, 'price'));
    });
    overlay.innerHTML = lines.filter(Boolean).join('');
    $$('.price-line[data-draggable="1"]', overlay).forEach((line) => {
      line.addEventListener('pointerdown', (event) => startLineDrag(event, state, line));
    });
  });
}
function makeLineMarkup(state, price, cssClass, label, draggable, id, field) {
  const y = state.series.priceToCoordinate(price);
  if (y == null || !Number.isFinite(y) || y < -20 || y > state.stage.clientHeight + 20) return '';
  const isActive = state.id === activeChartId;
  return `<div class="price-line ${cssClass}" data-draggable="${draggable && isActive ? '1' : '0'}" data-id="${id}" data-field="${field}" style="top:${y}px"><span class="line-label">${label}</span>${draggable && isActive ? '<span class="drag-hint">↕ drag</span>' : ''}</div>`;
}
function getTradeObject(id, field) {
  const position = positions.find((p) => p.id === id);
  if (position) return { object: position, field, kind: 'position' };
  const order = pendingOrders.find((o) => o.id === id);
  if (order) return { object: order, field, kind: 'order' };
  return null;
}
function startLineDrag(event, state, line) {
  if (line.dataset.draggable !== '1') return;
  event.preventDefault();
  event.stopPropagation();
  const id = Number(line.dataset.id);
  const field = line.dataset.field;
  const target = getTradeObject(id, field);
  if (!target) return;
  line.setPointerCapture(event.pointerId);
  const move = (moveEvent) => {
    const rect = state.stage.getBoundingClientRect();
    const y = Math.max(1, Math.min(state.stage.clientHeight - 28, moveEvent.clientY - rect.top));
    const price = state.series.coordinateToPrice(y);
    if (price == null) return;
    const rounded = roundPrice(price);
    target.object[field] = rounded;
    line.style.top = `${y}px`;
    const label = $('.line-label', line);
    if (label) label.textContent = target.kind === 'order' ? `${target.object.side.toUpperCase()} LIMIT ${target.object.qty.toFixed(2)} · ${formatPrice(rounded)}` : `${field.toUpperCase()} ${formatPrice(rounded)}`;
  };
  const end = () => {
    line.removeEventListener('pointermove', move);
    line.removeEventListener('pointerup', end);
    line.removeEventListener('pointercancel', end);
    renderTradeLines();
    updateAccount();
    toast(`${field.toUpperCase()} updated`, 'success');
  };
  line.addEventListener('pointermove', move);
  line.addEventListener('pointerup', end, { once: true });
  line.addEventListener('pointercancel', end, { once: true });
}
function openPosition(side, qty, entry, sl, tp) {
  const position = { id: nextTradeId++, side, qty, entry, sl, tp, openedAt: Date.now() };
  positions.push(position);
  updateAccount();
  renderTradeLines();
  toast(`${side.toUpperCase()} ${qty.toFixed(2)} opened at ${formatPrice(entry)}`, 'success');
}
function submitOrder(side) {
  const qty = Number($('#quantityInput').value);
  if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) {
    toast('Quantity phải lớn hơn 0 và không quá 1,000.', 'error');
    return;
  }
  const type = $('#orderType').value;
  const slRaw = $('#slInput').value.trim();
  const tpRaw = $('#tpInput').value.trim();
  const sl = slRaw ? Number(slRaw) : null;
  const tp = tpRaw ? Number(tpRaw) : null;
  if ((slRaw && !Number.isFinite(sl)) || (tpRaw && !Number.isFinite(tp))) { toast('SL / TP không hợp lệ.', 'error'); return; }
  if (type === 'market') {
    const q = quote();
    const entry = roundPrice(side === 'buy' ? q.ask : q.bid);
    openPosition(side, qty, entry, sl, tp);
    $('#slInput').value = '';
    $('#tpInput').value = '';
  } else {
    let price = Number($('#limitPriceInput').value);
    if (!Number.isFinite(price) || price <= 0) price = marketPrice + (side === 'buy' ? -1 : 1) * config.volatility * 3;
    const order = { id: nextTradeId++, side, qty, price: roundPrice(price), sl, tp, createdAt: Date.now() };
    pendingOrders.push(order);
    updateAccount();
    renderTradeLines();
    toast(`${side.toUpperCase()} LIMIT placed at ${formatPrice(order.price)}`, 'success');
    $('#slInput').value = '';
    $('#tpInput').value = '';
  }
}
function closePosition(id) {
  const index = positions.findIndex((p) => p.id === id);
  if (index < 0) return;
  const [position] = positions.splice(index, 1);
  const exit = marketPrice;
  const pnl = (exit - position.entry) * (position.side === 'buy' ? 1 : -1) * position.qty;
  balance += pnl;
  updateAccount();
  renderTradeLines();
  toast(`Position closed · ${pnl >= 0 ? '+' : ''}${formatMoney(pnl)} USD`, pnl >= 0 ? 'success' : 'error');
}
function cancelOrder(id) {
  pendingOrders = pendingOrders.filter((order) => order.id !== id);
  updateAccount();
  renderTradeLines();
  toast('Pending order cancelled.');
}
function renderManagementList() {
  const list = $('#managementList');
  if (currentTab === 'positions') {
    if (!positions.length) {
      list.innerHTML = '<div class="empty-state"><b>No open positions</b><span>Paper positions you open will appear here. Use Buy or Sell to create a simulated trade.</span></div>';
      return;
    }
    list.innerHTML = positions.map((p) => {
      const pnl = (marketPrice - p.entry) * (p.side === 'buy' ? 1 : -1) * p.qty;
      return `<div class="position-card"><div class="position-card-head"><span class="side-badge ${p.side}">${p.side.toUpperCase()} · ${p.qty.toFixed(2)}</span><strong class="card-pnl ${pnl >= 0 ? 'positive' : 'negative'}">${pnl >= 0 ? '+' : ''}${formatMoney(pnl)}</strong></div><div class="card-meta"><span>Entry <strong>${formatPrice(p.entry)}</strong></span><span>Mark <strong>${formatPrice(marketPrice)}</strong></span></div><div class="card-meta"><span>SL <strong>${p.sl == null ? '—' : formatPrice(p.sl)}</strong></span><span>TP <strong>${p.tp == null ? '—' : formatPrice(p.tp)}</strong></span></div><div class="card-actions"><button class="tiny-action close-action" data-close-position="${p.id}">Close position</button></div></div>`;
    }).join('');
    $$('[data-close-position]', list).forEach((button) => button.addEventListener('click', () => closePosition(Number(button.dataset.closePosition))));
  } else {
    if (!pendingOrders.length) {
      list.innerHTML = '<div class="empty-state"><b>No pending orders</b><span>Choose Limit in the order panel to place a draggable simulated pending order.</span></div>';
      return;
    }
    list.innerHTML = pendingOrders.map((o) => `<div class="order-card"><div class="order-card-head"><span class="side-badge ${o.side}">${o.side.toUpperCase()} LIMIT · ${o.qty.toFixed(2)}</span><strong class="card-pnl">${formatPrice(o.price)}</strong></div><div class="card-meta"><span>Created ${new Date(o.createdAt).toLocaleTimeString('en-GB')}</span><span>Drag line to edit</span></div><div class="card-actions"><button class="tiny-action close-action" data-cancel-order="${o.id}">Cancel order</button></div></div>`).join('');
    $$('[data-cancel-order]', list).forEach((button) => button.addEventListener('click', () => cancelOrder(Number(button.dataset.cancelOrder))));
  }
}
function updateOrderType() {
  const isLimit = $('#orderType').value === 'limit';
  $('#limitPriceWrap').classList.toggle('hidden', !isLimit);
  $('#orderHint').textContent = isLimit ? 'Limit orders fill automatically when simulated price reaches the order level.' : 'Market execution at simulated bid / ask.';
  if (isLimit && !$('#limitPriceInput').value) $('#limitPriceInput').value = formatPrice(marketPrice - config.volatility * 3);
}
function processTriggers() {
  const filled = [];
  pendingOrders.forEach((order) => {
    const hit = order.side === 'buy' ? marketPrice <= order.price : marketPrice >= order.price;
    if (hit) filled.push(order);
  });
  if (filled.length) {
    pendingOrders = pendingOrders.filter((order) => !filled.some((item) => item.id === order.id));
    filled.forEach((order) => {
      openPosition(order.side, order.qty, order.price, order.sl, order.tp);
      toast(`Pending ${order.side.toUpperCase()} filled`, 'success');
    });
  }
  const closeIds = [];
  positions.forEach((p) => {
    const stopHit = p.sl != null && (p.side === 'buy' ? marketPrice <= p.sl : marketPrice >= p.sl);
    const takeHit = p.tp != null && (p.side === 'buy' ? marketPrice >= p.tp : marketPrice <= p.tp);
    if (stopHit || takeHit) closeIds.push({ id: p.id, reason: stopHit ? 'Stop loss' : 'Take profit' });
  });
  closeIds.forEach(({ id, reason }) => { toast(`${reason} triggered.`, 'success'); closePosition(id); });
}
function tickMarket() {
  previousPrice = marketPrice;
  const drift = randomBetween(-config.volatility * 0.44, config.volatility * 0.44);
  marketPrice = roundPrice(Math.max(config.price * 0.6, marketPrice + drift));
  chartStates.forEach((state) => {
    const last = state.candles[state.candles.length - 1];
    if (!last) return;
    const now = Date.now();
    if (now - state.lastBarAt > 6500) {
      const interval = TF_SECONDS[state.tf];
      const next = { time: last.time + interval, open: last.close, high: Math.max(last.close, marketPrice), low: Math.min(last.close, marketPrice), close: marketPrice };
      state.candles.push(next);
      if (state.candles.length > 240) state.candles.shift();
      state.lastBarAt = now;
    } else {
      last.high = Math.max(last.high, marketPrice);
      last.low = Math.min(last.low, marketPrice);
      last.close = marketPrice;
    }
    const current = state.candles[state.candles.length - 1];
    if (selectedChartType === 'line') state.series.update({ time: current.time, value: current.close });
    else state.series.update(current);
    if (state.emaSeries) updateEma(state);
    $('.chart-card-price', state.card).textContent = formatPrice(marketPrice);
  });
  updateHeader();
  processTriggers();
  updateAccount();
  renderTradeLines();
}
function resetDemo() {
  balance = 100000;
  positions = [];
  pendingOrders = [];
  nextTradeId = 1;
  $('#slInput').value = '';
  $('#tpInput').value = '';
  $('#limitPriceInput').value = '';
  updateAccount();
  renderTradeLines();
  toast('Demo account reset to 100,000 USD.', 'success');
}

// UI event wiring
$$('.tool-button').forEach((button) => button.addEventListener('click', () => setTool(button.dataset.tool)));
$('#symbolSelect').addEventListener('change', (event) => switchSymbol(event.target.value));
$$('.tf-button').forEach((button) => button.addEventListener('click', () => {
  const state = chartStates[activeChartId];
  if (state) changeTimeframe(state, button.dataset.tf);
  $$('.tf-button').forEach((b) => b.classList.toggle('active', b === button));
}));
$$('.layout-button').forEach((button) => button.addEventListener('click', () => applyLayout(Number(button.dataset.layout))));
$('#indicatorsButton').addEventListener('click', (event) => { event.stopPropagation(); $('#indicatorsMenu').classList.toggle('open'); $('#chartTypeMenu').classList.remove('open'); });
$('#chartTypeButton').addEventListener('click', (event) => { event.stopPropagation(); $('#chartTypeMenu').classList.toggle('open'); $('#indicatorsMenu').classList.remove('open'); });
document.addEventListener('click', (event) => {
  if (!event.target.closest('.menu-wrap')) { $('#indicatorsMenu').classList.remove('open'); $('#chartTypeMenu').classList.remove('open'); }
});
$('#emaToggle').addEventListener('change', (event) => {
  emaEnabled = event.target.checked;
  chartStates.forEach((state) => emaEnabled ? addEma(state) : removeEma(state));
});
$$('[data-chart-type]').forEach((button) => button.addEventListener('click', () => { setChartType(button.dataset.chartType); $('#chartTypeMenu').classList.remove('open'); }));
$('#orderType').addEventListener('change', updateOrderType);
$$('[data-side]').forEach((button) => button.addEventListener('click', () => submitOrder(button.dataset.side)));
$$('.management-tab').forEach((button) => button.addEventListener('click', () => {
  currentTab = button.dataset.tab;
  $$('.management-tab').forEach((tab) => tab.classList.toggle('active', tab === button));
  renderManagementList();
}));
$('#resetDemo').addEventListener('click', resetDemo);
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { setTool('cursor'); $('#indicatorsMenu').classList.remove('open'); $('#chartTypeMenu').classList.remove('open'); } });

// Boot
buildCharts();
updateHeader();
updateAccount();
updateOrderType();
setTool('cursor');
setInterval(tickMarket, 1000);
setInterval(() => { $('#clockLabel').textContent = new Date().toLocaleTimeString('en-GB'); }, 500);
