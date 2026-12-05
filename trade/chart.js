const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const fmt = (value) => number.format(value / 100);
const compact = (n) => n >= 1e8 ? (n / 1e8).toFixed(2) + '亿' : n >= 1e4 ? (n / 1e4).toFixed(1) + '万' : String(n);
const minuteIndex = (hhmm) => {
  const mins = Math.floor(hhmm / 100) * 60 + hhmm % 100;
  return hhmm <= 1130 ? mins - 570 : mins - 659;
};

export function makeChart(canvas, tooltip) {
  const ctx = canvas.getContext('2d');
  let rows = [];
  let range = 'minute';
  let quote;
  let selected = -1;
  let pointerX;
  let frame = 0;

  function requestDraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    tooltip.hidden = true;
    if (!rows.length) return;

    const left = 14;
    const right = width - (Math.max(...rows.map(row => row.high ?? row.price)) >= 100_000 ? 66 : 57);
    const top = 16;
    const priceBottom = Math.round(height * .74);
    const volumeTop = priceBottom + 14;
    const volumeBottom = height - 23;
    const span = right - left;
    const minute = range === 'minute';
    const prev = minute && quote?.prev;
    const extremes = rows.flatMap(row => minute ? [row.price] : [row.low, row.high]);
    if (prev) extremes.push(prev);
    const highest = Math.max(...extremes);
    const lowest = Math.min(...extremes);
    const pad = Math.max((highest - lowest) * .09, highest * .0005, 1);
    const min = lowest - pad;
    const max = highest + pad;
    const maxVol = Math.max(1, ...rows.map(row => row.volume));
    const y = (value) => top + (max - value) * (priceBottom - top) / (max - min);
    const x = (row, i) => minute ? left + span * (minuteIndex(row.hhmm) / 241) : left + span * (i + .5) / rows.length;
    const labelY = height - 6;

    ctx.font = '11px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#928b7e';
    ctx.strokeStyle = 'rgba(240, 232, 218, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i += 1) {
      const value = max - (max - min) * i / 4;
      const py = Math.round(y(value)) + .5;
      ctx.beginPath();
      ctx.moveTo(left, py);
      ctx.lineTo(right, py);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(fmt(value), width - 8, py);
    }
    const axis = minute
      ? [[0, '09:30'], [60 / 241, '10:30'], [.5, width < 390 ? '午间' : '11:30 / 13:00'], [181 / 241, '14:00'], [1, '15:00']]
      : [];
    if (!minute) {
      const count = Math.min(5, rows.length);
      for (let i = 0; i < count; i += 1) {
        const index = count <= 1 ? 0 : Math.round((rows.length - 1) * i / (count - 1));
        axis.push([(index + .5) / rows.length, rows[index].date.slice(5)]);
      }
    }
    axis.forEach(([fraction, label], i) => {
      const px = Math.round(left + fraction * span) + .5;
      ctx.beginPath();
      ctx.moveTo(px, top);
      ctx.lineTo(px, volumeBottom);
      ctx.stroke();
      ctx.textAlign = i === 0 ? 'left' : i === axis.length - 1 ? 'right' : 'center';
      ctx.fillText(label, px, labelY);
    });
    ctx.textAlign = 'right';
    ctx.fillText(compact(maxVol), width - 8, volumeTop + 2);
    ctx.fillText('量', width - 8, volumeBottom - 2);

    if (prev) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(212, 170, 98, 0.45)';
      ctx.beginPath();
      ctx.moveTo(left, y(prev));
      ctx.lineTo(right, y(prev));
      ctx.stroke();
      ctx.restore();
    }

    if (minute) {
      const gradient = ctx.createLinearGradient(0, top, 0, priceBottom);
      gradient.addColorStop(0, 'rgba(212, 170, 98, 0.28)');
      gradient.addColorStop(1, 'rgba(212, 170, 98, 0.01)');
      function line() {
        ctx.beginPath();
        rows.forEach((row, i) => {
          if (i) ctx.lineTo(x(row, i), y(row.price));
          else ctx.moveTo(x(row, i), y(row.price));
        });
      }
      line();
      ctx.lineTo(x(rows.at(-1)), priceBottom);
      ctx.lineTo(x(rows[0]), priceBottom);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();
      line();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#d8ae64';
      ctx.stroke();
      const latest = rows.at(-1);
      ctx.fillStyle = '#f1cf8a';
      ctx.beginPath();
      ctx.arc(x(latest), y(latest.price), 2.8, 0, 2 * Math.PI);
      ctx.fill();
    }
    const column = Math.max(1, Math.min(12, (span / (minute ? 242 : rows.length)) * .68));
    rows.forEach((row, i) => {
      const px = x(row, i);
      const rise = minute ? row.price >= (rows[i - 1]?.price || prev || row.price) : row.close >= row.open;
      const color = rise ? '#f25c62' : '#29c78f';
      if (!minute) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(px) + .5, y(row.high));
        ctx.lineTo(Math.round(px) + .5, y(row.low));
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.fillRect(px - column / 2, y(Math.max(row.open, row.close)), column, Math.max(1, Math.abs(y(row.open) - y(row.close))));
      }
      if (row.volume) {
        const size = Math.max(1, (volumeBottom - volumeTop) * row.volume / maxVol);
        ctx.fillStyle = color + '8a';
        ctx.fillRect(px - column / 2, volumeBottom - size, column, size);
      }
    });

    if (pointerX !== undefined) {
      selected = rows.reduce((closest, row, i) =>
        Math.abs(x(row, i) - pointerX) < Math.abs(x(rows[closest], closest) - pointerX) ? i : closest, 0);
    }
    if (selected < 0) return;

    selected = Math.min(rows.length - 1, selected);
    const point = rows[selected];
    const px = x(point, selected);
    const py = y(minute ? point.price : point.close);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(240, 232, 218, 0.42)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.lineTo(px, volumeBottom);
    ctx.moveTo(left, py);
    ctx.lineTo(right, py);
    ctx.stroke();
    ctx.restore();
    tooltip.textContent = minute ? point.time + '   ' + fmt(point.price) + '\n成交量  ' + compact(point.volume) :
      point.date + '\n开 ' + fmt(point.open) + '  收 ' + fmt(point.close) +
      '\n高 ' + fmt(point.high) + '  低 ' + fmt(point.low) + '\n成交量  ' + compact(point.volume);
    tooltip.hidden = false;
    tooltip.style.left = Math.max(5, px < width / 2 ? px + 9 : px - tooltip.offsetWidth - 9) + 'px';
  }

  new ResizeObserver(requestDraw).observe(canvas);
  canvas.addEventListener('pointermove', (event) => {
    pointerX = event.offsetX;
    requestDraw();
  });
  function hidePointer() {
    pointerX = undefined;
    selected = -1;
    requestDraw();
  }
  canvas.addEventListener('pointerleave', hidePointer);
  canvas.addEventListener('blur', hidePointer);
  canvas.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || !rows.length) return;
    event.preventDefault();
    pointerX = undefined;
    selected = selected < 0 ? rows.length - 1 :
      Math.min(rows.length - 1, Math.max(0, selected + (event.key === 'ArrowLeft' ? -1 : 1)));
    requestDraw();
  });

  return (data, kind, currentQuote) => {
    if (kind !== range || quote?.symbol !== currentQuote?.symbol) hidePointer();
    rows = data;
    range = kind;
    quote = currentQuote;
    requestDraw();
  };
}
