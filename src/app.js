{
const M = window.PPEABM, A = M.A;
const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NAMES = ['No stockpile', 'N95 stockpile', 'EHMR stockpile'];
const SHORT = ['None', 'N95', 'EHMR'];
const probe = document.createElement('i'); probe.style.display = 'none'; document.body.appendChild(probe);
const cssVar = n => { probe.style.color = `var(${n})`; return getComputedStyle(probe).color; }; // resolves light-dark() for canvas and SVG
const scol = s => cssVar('--s' + s);
const fmt$ = (v, d) => (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: d === undefined ? 0 : d, minimumFractionDigits: d === undefined ? 0 : d });
const fmtS$ = (v, d) => (v > 0 ? '+' : '') + fmt$(v, d);
const pct = (v, d) => (v * 100).toFixed(d === undefined ? 0 : d) + '%';
const num = (v, d) => v.toLocaleString('en-US', { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 });

// ------------------------------------------------------------------ parameters (saved in this browser)
const KEY = 'ppe-abm-params-v1';
let P = M.defaults();
try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) for (const k in s) if (k in P) P[k] = s[k]; } catch (e) { }
function saveP() { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) { } }
const META = {}; M.PARAMS.forEach(p => META[p.key] = p);

// ------------------------------------------------------------------ tabs
function showTab() {
  const t = (location.hash || '#simulate').slice(1);
  const ok = ['simulate', 'company', 'montecarlo', 'policies', 'sectors', 'parameters', 'about'].includes(t) ? t : 'simulate';
  $$('[data-view]').forEach(v => v.classList.toggle('hide', v.id !== 'tab-' + ok));
  $$('#tabs a').forEach(a => { if (a.dataset.tab === ok) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  requestAnimationFrame(redrawAll);
}
window.addEventListener('hashchange', showTab);

// ------------------------------------------------------------------ charts (SVG, drawn at their own width)
const draws = new Map();
function register(el, fn) { draws.set(el, fn); fn(); }
function redrawAll() { for (const [el, fn] of draws) { if (!el.isConnected) { draws.delete(el); continue; } if (el.offsetParent !== null) fn(); } if (ui && ui.sim && $('#grid').offsetParent !== null) drawGrid(); }
const ro = new ResizeObserver(() => redrawAll());
ro.observe(document.body);

function niceStep(v) { const e = Math.pow(10, Math.floor(Math.log10(v))), m = v / e; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * e; }
function niceMax(v) { if (!(v > 0)) return 1; return 4 * niceStep(v / 4); }
function svgEl(tag, attrs) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }

// cfg: {n, series:[{label,color,vals,dash}], yMax, yFmt, xFmt, refs:[{y,label}], bands:[[x0,x1]], stacked, xLabelEvery}
function plot(box, cfg) {
  const svg = box.querySelector('svg'); if (!svg) return;
  const W = svg.clientWidth || 400, H = +svg.getAttribute('height');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = '';
  const ink = cssVar('--ink'), mute = cssVar('--mute'), line = cssVar('--line');
  const L = 46, R = cfg.rightPad || 64, T = 8, B = 22, iw = Math.max(10, W - L - R), ih = H - T - B;
  const n = Math.max(2, cfg.n);
  let ymax = cfg.yMax;
  if (ymax === undefined) { let m = 0; for (const s of cfg.series) for (let i = 0; i < s.vals.length; i++) if (isFinite(s.vals[i])) m = Math.max(m, cfg.stacked ? 0 : s.vals[i]); if (cfg.stacked) { for (let i = 0; i < n; i++) { let t = 0; for (const s of cfg.series) t += s.vals[i] || 0; m = Math.max(m, t); } } for (const r of cfg.refs || []) m = Math.max(m, r.y); ymax = niceMax(m * 1.08); }
  let ymin = 0, ystep = ymax / 4;
  if (cfg.yMin === true) {
    let lo = 0, hi = 0; for (const s of cfg.series) for (const v of s.vals) if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    ystep = niceStep(Math.max(1e-9, (hi - lo) / 4)); ymin = Math.floor(lo / ystep) * ystep; ymax = Math.max(ymin + ystep, Math.ceil(hi / ystep) * ystep);
  }
  const x = i => L + (n === 1 ? 0 : i / (n - 1) * iw), y = v => T + ih - Math.min(1.02, (v - ymin) / (ymax - ymin)) * ih;
  const yf = cfg.yFmt || (v => v);
  const drawBands = () => { for (const [a, b] of cfg.bands || []) svg.appendChild(svgEl('rect', { x: x(a) - (cfg.bandPad || 0), y: T, width: Math.max(2, x(b) - x(a) + 2 * (cfg.bandPad || 0)), height: ih, fill: cfg.bandsOnTop ? ink : cssVar('--soft'), 'fill-opacity': cfg.bandsOnTop ? 0.16 : 1 })); };
  if (!cfg.bandsOnTop) drawBands();
  for (let v = ymin; v <= ymax + ystep * 1e-6; v += ystep) {
    const yy = y(v);
    svg.appendChild(svgEl('line', { x1: L, x2: L + iw, y1: yy, y2: yy, stroke: line, 'stroke-width': 1 }));
    const t = svgEl('text', { x: L - 6, y: yy + 4, 'text-anchor': 'end', 'font-size': 12, fill: mute }); t.textContent = yf(v); svg.appendChild(t);
  }
  const ticks = cfg.xTicks || 5;
  for (let k = 0; k <= ticks; k++) {
    const i = Math.round((n - 1) * k / ticks), t = svgEl('text', { x: x(i), y: H - 5, 'text-anchor': k === 0 ? 'start' : k === ticks ? 'end' : 'middle', 'font-size': 12, fill: mute });
    t.textContent = (cfg.xFmt || (i => i + 1))(i); svg.appendChild(t);
  }
  const labels = [];
  if (cfg.stacked) {
    const base = new Float64Array(n);
    cfg.series.forEach((s, si) => {
      let top = '', bot = '';
      for (let i = 0; i < n; i++) { const v0 = base[i], v1 = v0 + (s.vals[i] || 0); top += (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v1).toFixed(1); bot = 'L' + x(i).toFixed(1) + ',' + y(v0).toFixed(1) + bot; }
      svg.appendChild(svgEl('path', { d: top + bot + 'Z', fill: s.color, 'fill-opacity': 0.85, stroke: cssVar('--panel'), 'stroke-width': 1.5 }));
      const last = n - 1, mid = base[last] + (s.vals[last] || 0) / 2;
      if ((s.vals[last] || 0) > ymax * 0.06) labels.push({ y: y(mid), text: s.label, v: s.vals[last] });
      for (let i = 0; i < n; i++) base[i] += s.vals[i] || 0;
    });
  } else {
    for (const s of cfg.series) {
      let d = '', started = false, lastI = -1;
      const upto = s.upto === undefined ? n : s.upto;
      for (let i = 0; i < upto; i++) { const v = s.vals[i]; if (!isFinite(v)) { started = false; continue; } d += (started ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1); started = true; lastI = i; }
      if (d) svg.appendChild(svgEl('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-dasharray': s.dash || '', 'stroke-linejoin': 'round' }));
      if (lastI >= 0 && cfg.series.length <= 4 && s.label && !cfg.noEndLabels) labels.push({ y: y(s.vals[lastI]), text: s.label, xx: x(lastI) });
    }
  }
  if (cfg.bandsOnTop) drawBands();
  for (const r of cfg.refs || []) {
    const yy = y(r.y);
    svg.appendChild(svgEl('line', { x1: L, x2: L + iw, y1: yy, y2: yy, stroke: ink, 'stroke-width': 1, 'stroke-dasharray': '4 3' }));
    if (r.label) { const t = svgEl('text', { x: L + iw - 4, y: yy - 5, 'text-anchor': 'end', 'font-size': 12, fill: ink }); t.textContent = r.label; svg.appendChild(t); }
  }
  // direct labels at the right, nudged apart
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 14) labels[i].y = labels[i - 1].y + 14;
  for (const lb of labels) { const t = svgEl('text', { x: L + iw + 6, y: Math.min(H - B, lb.y + 4), 'font-size': 12, fill: ink }); t.textContent = lb.text; svg.appendChild(t); }
  // hover
  const tip = box.querySelector('.tip') || box.appendChild(Object.assign(document.createElement('div'), { className: 'tip hide' }));
  const cross = svgEl('line', { y1: T, y2: T + ih, stroke: ink, 'stroke-width': 1, opacity: 0 }); svg.appendChild(cross);
  const hit = svgEl('rect', { x: L, y: T, width: iw, height: ih, fill: 'transparent' }); svg.appendChild(hit);
  const move = ev => {
    const r = svg.getBoundingClientRect(), px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
    const i = Math.max(0, Math.min(n - 1, Math.round((px - L) / iw * (n - 1))));
    const rows = cfg.series.filter(s => (s.upto === undefined || i < s.upto) && isFinite(s.vals[i])).map(s => `<span class="dot" style="background:${s.color}"></span>${esc(s.label || '')} ${esc(yf(s.vals[i], true))}`);
    if (!rows.length) { tip.classList.add('hide'); cross.setAttribute('opacity', 0); return; }
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('opacity', 0.4);
    tip.innerHTML = `<b>${esc((cfg.tipX || cfg.xFmt || (k => k + 1))(i))}</b><br>` + rows.join('<br>');
    tip.classList.remove('hide');
    const bx = box.getBoundingClientRect();
    tip.style.left = Math.max(80, Math.min(bx.width - 80, r.left - bx.left + x(i))) + 'px'; tip.style.top = (r.top - bx.top + T + 4) + 'px';
  };
  hit.addEventListener('mousemove', move); hit.addEventListener('touchstart', move, { passive: true });
  hit.addEventListener('mouseleave', () => { tip.classList.add('hide'); cross.setAttribute('opacity', 0); });
}

function histogram(box, vals, weights, color, lo, hi, what) {
  const svg = box.querySelector('svg'); const W = svg.clientWidth || 400, H = +svg.getAttribute('height');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = '';
  const L = 10, R = 10, T = 8, B = 24, iw = W - L - R, ih = H - T - B, nb = 30, bw = (hi - lo) / nb;
  const bins = new Float64Array(nb); let tot = 0;
  vals.forEach((v, i) => { const b = Math.max(0, Math.min(nb - 1, Math.floor((v - lo) / bw))); bins[b] += weights[i]; tot += weights[i]; });
  const mx = Math.max(...bins) / tot || 1, x = v => L + (v - lo) / (hi - lo) * iw;
  const ink = cssVar('--ink'), mute = cssVar('--mute');
  const tip = box.querySelector('.tip') || box.appendChild(Object.assign(document.createElement('div'), { className: 'tip hide' }));
  for (let b = 0; b < nb; b++) {
    const h = bins[b] / tot / mx * ih, x0 = x(lo + b * bw) + 1, w = Math.max(1, iw / nb - 2);
    const r = svgEl('rect', { x: x0, y: T + ih - h, width: w, height: Math.max(0, h), fill: color, rx: 2 }); svg.appendChild(r);
    const hitR = svgEl('rect', { x: x0 - 1, y: T, width: w + 2, height: ih, fill: 'transparent' });
    hitR.addEventListener('mousemove', () => { tip.innerHTML = `${esc(fmt$(lo + b * bw))} to ${esc(fmt$(lo + (b + 1) * bw))}<br>${pct(bins[b] / tot, 1)} ${what || 'of firms'}`; tip.classList.remove('hide'); tip.style.left = Math.max(70, Math.min(W - 70, x0 + w / 2)) + 'px'; tip.style.top = (T + ih - h + 30) + 'px'; });
    hitR.addEventListener('mouseleave', () => tip.classList.add('hide'));
    svg.appendChild(hitR);
  }
  if (lo < 0 && hi > 0) { svg.appendChild(svgEl('line', { x1: x(0), x2: x(0), y1: T, y2: T + ih, stroke: ink, 'stroke-width': 1.5 })); }
  [lo, lo < 0 && hi > 0 ? 0 : (lo + hi) / 2, hi].forEach((v, k) => { const t = svgEl('text', { x: x(v), y: H - 6, 'font-size': 12, fill: mute, 'text-anchor': ['start', 'middle', 'end'][k] }); t.textContent = fmt$(v); svg.appendChild(t); });
}

// ------------------------------------------------------------------ single run
const ui = { sim: null, playing: false, raf: 0, frame: 0, selected: null, layout: null };
function quickSync() {
  $('#q-mode').value = P.mode; $('#q-n95').value = Math.round(P.mix_n95 * 100); $('#q-ehmr').value = Math.round(P.mix_ehmr * 100);
  $('#q-market').value = P.market_mode;
  const fixed = P.mode === 'fixed';
  $('#q-mix1').classList.toggle('hide', !fixed); $('#q-mix2').classList.toggle('hide', !fixed);
  $('#q-yearlab').classList.toggle('hide', $('#q-timing').value !== 'forced');
}
function setP(k, v) { P[k] = v; saveP(); paramsChanged(); }
$('#q-mode').addEventListener('change', e => setP('mode', e.target.value));
$('#q-market').addEventListener('change', e => setP('market_mode', e.target.value));
$('#q-n95').addEventListener('change', e => { const v = Math.max(0, Math.min(100, +e.target.value || 0)) / 100; P.mix_n95 = v; if (P.mix_n95 + P.mix_ehmr > 1) P.mix_ehmr = 1 - v; setP('mix_n95', v); });
$('#q-ehmr').addEventListener('change', e => { const v = Math.max(0, Math.min(100 - P.mix_n95 * 100, +e.target.value || 0)) / 100; setP('mix_ehmr', v); });
$('#q-timing').addEventListener('change', () => { quickSync(); resetSim(); });
$('#q-year').addEventListener('change', resetSim);
$('#q-seed').addEventListener('change', resetSim);

function resetSim() {
  stop();
  const fy = Math.max(1, Math.round(+$('#q-year').value || 5)) - 1;
  ui.sim = new M.Simulation(P, { seed: +$('#q-seed').value || 1, timing: $('#q-timing').value, forcedYear: fy, record: true });
  ui.selected = null;
  $('#firmpanel').innerHTML = '<div class="empty">Select a firm on the map to see its traits, its choices and how each strategy would have worked for it.</div>';
  renderSim(true);
}
function stop() { ui.playing = false; cancelAnimationFrame(ui.raf); $('#b-play').textContent = 'Run'; }
function play() {
  if (!ui.sim || ui.sim.done) resetSim();
  ui.playing = true; $('#b-play').textContent = 'Pause';
  const loop = () => {
    if (!ui.playing) return;
    const sp = $('#q-speed').value, s = ui.sim;
    ui.frame++;
    let steps = 0;
    if (s.phase === 'event') steps = sp === 'slow' ? (ui.frame % 4 === 0 ? 1 : 0) : sp === 'normal' ? (ui.frame % 2 === 0 ? 1 : 0) : 5;
    else steps = sp === 'slow' ? (ui.frame % 24 === 0 ? 1 : 0) : sp === 'normal' ? (ui.frame % 8 === 0 ? 1 : 0) : 1;
    let changed = false;
    for (let i = 0; i < steps && !s.done; i++) { s.advance(); changed = true; if (s.phase === 'endyear') { s.advance(); } }
    if (changed) renderSim(false);
    if (s.done) { stop(); renderSim(true); return; }
    ui.raf = requestAnimationFrame(loop);
  };
  ui.raf = requestAnimationFrame(loop);
}
$('#b-play').addEventListener('click', () => ui.playing ? stop() : play());
$('#b-step').addEventListener('click', () => { stop(); if (!ui.sim || ui.sim.done) resetSim(); const s = ui.sim; s.advance(); if (s.phase === 'endyear') s.advance(); renderSim(true); });
$('#b-end').addEventListener('click', () => { stop(); if (!ui.sim || ui.sim.done) resetSim(); ui.sim.runToEnd(); renderSim(true); });
$('#b-reset').addEventListener('click', resetSim);

function gridLayout(canvas, n) {
  const W = canvas.clientWidth || 500;
  const target = Math.max(300, Math.min(600, W * 0.95));
  const cols = Math.max(8, Math.ceil(Math.sqrt(n * W / target)));
  const cell = W / cols, rows = Math.ceil(n / cols);
  return { W, cols, cell, rows, H: Math.ceil(rows * cell) };
}
function drawGrid() {
  const c = $('#grid'), s = ui.sim; if (!s) return;
  const firms = s.firms.slice().sort((a, b) => a.rank - b.rank);
  const lay = gridLayout(c, firms.length); ui.layout = lay; ui.order = firms;
  const dpr = window.devicePixelRatio || 1;
  c.width = lay.W * dpr; c.height = lay.H * dpr; c.style.height = lay.H + 'px';
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, lay.W, lay.H);
  const maxN = Math.sqrt(firms[0].N), cols = [scol(0), scol(1), scol(2)], crit = cssVar('--crit'), ink = cssVar('--ink'), soft = cssVar('--soft');
  const inEvent = s.phase === 'event' && s.E;
  firms.forEach((f, i) => {
    const cx = (i % lay.cols) * lay.cell, cy = Math.floor(i / lay.cols) * lay.cell, pad = lay.cell * 0.08;
    g.fillStyle = soft; g.fillRect(cx + 1, cy + 1, lay.cell - 2, lay.cell - 2);
    const side = (lay.cell - 2 * pad) * (0.32 + 0.68 * Math.sqrt(f.N) / maxN), o = (lay.cell - side) / 2;
    g.fillStyle = cols[f.strat];
    g.beginPath(); g.roundRect ? g.roundRect(cx + o, cy + o, side, side, 2) : g.rect(cx + o, cy + o, side, side); g.fill();
    if (inEvent && f.ev) { const st = f.ev[f.strat]; if (st.absent > f.tol * f.N) { g.strokeStyle = crit; g.lineWidth = Math.max(2, lay.cell * 0.09); g.strokeRect(cx + pad * 0.6, cy + pad * 0.6, lay.cell - pad * 1.2, lay.cell - pad * 1.2); } }
    if (ui.selected === f.id) { g.strokeStyle = ink; g.lineWidth = 2; g.strokeRect(cx + 1, cy + 1, lay.cell - 2, lay.cell - 2); }
  });
}
function firmAt(ev) {
  const c = $('#grid'), r = c.getBoundingClientRect(), lay = ui.layout; if (!lay) return null;
  const col = Math.floor((ev.clientX - r.left) / lay.cell), row = Math.floor((ev.clientY - r.top) / lay.cell), i = row * lay.cols + col;
  return col >= 0 && col < lay.cols && i >= 0 && i < ui.order.length ? { f: ui.order[i], col, row } : null;
}
$('#grid').addEventListener('mousemove', ev => {
  const h = firmAt(ev), tip = $('#gridtip'); if (!h) { tip.classList.add('hide'); return; }
  const f = h.f, s = ui.sim; let extra = '';
  if (s.phase === 'event' && f.ev) extra = `<br>Absent today: ${pct(f.ev[f.strat].absent / f.N)} (absorbs ${pct(f.tol)})`;
  tip.innerHTML = `<b>Firm ${f.id + 1}</b>: ${num(f.N)} workers<br>${NAMES[f.strat]}${extra}`;
  const c = $('#grid'), stage = c.parentElement.getBoundingClientRect(), r = c.getBoundingClientRect();
  tip.style.left = Math.max(90, Math.min(stage.width - 90, r.left - stage.left + (h.col + 0.5) * ui.layout.cell)) + 'px';
  tip.style.top = (r.top - stage.top + h.row * ui.layout.cell) + 'px'; tip.classList.remove('hide');
});
$('#grid').addEventListener('mouseleave', () => $('#gridtip').classList.add('hide'));
$('#grid').addEventListener('click', ev => { const h = firmAt(ev); if (!h) return; ui.selected = h.f.id; drawGrid(); renderFirm(); });

function renderStatus() {
  const s = ui.sim, H = s.H;
  const yr = Math.min(s.year + 1, H);
  let phase = s.done ? `Run finished: ${H} years` : s.phase === 'event' ? `Year ${s.year + 1}: pandemic, day ${s.E.day} of ${s.E.D}` : `Year ${yr} of ${H}`;
  const cnt = [0, 0, 0], wk = [0, 0, 0]; let W = 0; for (const f of s.firms) { cnt[f.strat]++; wk[f.strat] += f.N; W += f.N; }
  let mk = '';
  if (s.phase === 'event' && s.E.day > 0) { const d = s.E.day - 1; mk = `<div><b>${pct(s.E.phi[d])}</b> <span>of requests filled today, at ${s.E.mult[d].toFixed(1)}× price</span></div>`; }
  $('#status').innerHTML = `<div><b>${esc(phase)}</b></div>
    <div><b>${pct((wk[1] + wk[2]) / W)}</b> <span>of workers covered (${cnt[1]} N95 and ${cnt[2]} EHMR firms of ${s.firms.length})</span></div>${mk}`;
}
function renderEventCharts() {
  const s = ui.sim, E = s.E || s.lastEvent;
  const boxes = ['#c-abs', '#c-fill', '#c-price'].map(q => $(q));
  if (!E) {
    boxes.forEach(b => { draws.delete(b); b.querySelector('svg').innerHTML = ''; let e = b.querySelector('.empty'); if (!e) { e = document.createElement('div'); e.className = 'empty'; b.appendChild(e); } e.textContent = s.done ? 'No pandemic occurred in this run.' : 'No pandemic yet in this run.'; b.querySelector('svg').classList.add('hide'); });
    return;
  }
  boxes.forEach(b => { const e = b.querySelector('.empty'); if (e) e.remove(); b.querySelector('svg').classList.remove('hide'); });
  const upto = s.phase === 'event' ? E.day : E.D;
  const series = [];
  let tolW = 0, NW = 0; for (const f of s.firms) { tolW += f.tol * f.N; NW += f.N; }
  for (let k = 0; k < 3; k++) if (E.grpN[k] > 0) series.push({ label: SHORT[k], color: scol(k), vals: Array.from(E.grpAbs[k], v => v / E.grpN[k]), upto });
  const xf = i => 'Day ' + (i + 1);
  register(boxes[0], () => plot(boxes[0], { n: E.D, series, noEndLabels: true, rightPad: 12, yFmt: v => pct(v), xFmt: i => String(i + 1), tipX: xf, refs: [{ y: tolW / NW, label: 'Typical absence a firm absorbs' }] }));
  register(boxes[1], () => plot(boxes[1], { n: E.D, noEndLabels: true, rightPad: 12, series: [{ label: 'Filled', color: scol(0), vals: Array.from(E.phi), upto }], yMax: 1, yFmt: v => pct(v), xFmt: i => String(i + 1), tipX: xf }));
  register(boxes[2], () => plot(boxes[2], { n: E.D, noEndLabels: true, rightPad: 12, series: [{ label: 'Price', color: scol(0), vals: Array.from(E.mult), upto }], yMax: Math.max(2, niceMax(P.market_mode === 'fixed' ? P.mult_surge : P.price_cap)), yFmt: (v, t) => t ? v.toFixed(1) + '×' : v.toFixed(0) + '×', xFmt: i => String(i + 1), tipX: xf }));
}
function renderAdoption() {
  const s = ui.sim, h = s.history, box = $('#c-adopt'), H = s.H;
  const vals = [1, 2].map(k => { const a = new Array(H).fill(NaN); h.forEach((r, i) => a[i] = r.workers[k] / r.totalWorkers); return a; });
  const bands = h.filter(r => r.event).map(r => [r.year, r.year]);
  if (s.phase === 'event') bands.push([s.year, s.year]);
  register(box, () => plot(box, { n: H, stacked: true, series: [{ label: 'N95', color: scol(1), vals: vals[0].map(v => isFinite(v) ? v : 0) }, { label: 'EHMR', color: scol(2), vals: vals[1].map(v => isFinite(v) ? v : 0) }], yMax: 1, yFmt: v => pct(v), xFmt: i => 'Yr ' + (i + 1), tipX: i => 'Year ' + (i + 1), bands, bandsOnTop: true, bandPad: box.querySelector('svg').clientWidth / H / 2.4, xTicks: Math.min(5, H - 1) }));
}
function renderSim(full) {
  if (!ui.sim) return;
  renderStatus(); drawGrid(); renderEventCharts();
  if (full || ui.sim.phase !== 'event') renderAdoption();
  if (full || ui.sim.done) renderRunResults();
  if (ui.selected !== null && (full || ui.frame % 10 === 0)) renderFirm();
}

const CATS = [
  ['Stockpile purchases and restocking', A.PURCH], ['Storage, management, readiness, fees', A.HOLD], ['Event-time purchases, fit testing, cleaning', A.EVOPS],
  ['Lost output from absence', A.ABS], ['Disruption above what the firm absorbs', A.CONT], ["Workers' comp claims", A.WC], ['Legal costs', A.LEGAL],
  ['Smoke season: filters, cleaning, evaluations', A.SMOPS], ['Smoke season: lost output', A.SMLOSS], ['Credits received', A.CREDIT], ['Buyback received', A.BUYBACK], ['Stock left at the end (value)', A.RESID]
];
function breakdownTable(bd, withSoc, scale, unit) {
  scale = scale || 1; unit = unit || 'per worker per year';
  const d = scale === 1 ? 2 : 0;
  const emp = bd.map(a => CATS.reduce((t, [, k]) => t + a[k], 0) * scale);
  const soc = bd.map(a => M.societalTotal(a) * scale);
  let rows = CATS.filter(([, k]) => bd.some(a => Math.abs(a[k]) > 0.005)).map(([n, k]) => `<tr><td>${n}</td>${bd.map(a => `<td>${fmt$(a[k] * scale, d)}</td>`).join('')}</tr>`).join('');
  rows += `<tr class="tot"><td>Total cost to the employer, ${unit}</td>${emp.map(v => `<td>${fmt$(v, d)}</td>`).join('')}</tr>`;
  rows += `<tr><td>Net benefit vs no stockpile, employer</td>${emp.map((v, i) => `<td class="${i ? (emp[0] - v >= 0 ? 'pos' : 'neg') : ''}">${i ? fmtS$(emp[0] - v, d) : ''}</td>`).join('')}</tr>`;
  if (withSoc) rows += `<tr><td>Net benefit vs no stockpile, society</td>${soc.map((v, i) => `<td class="${i ? (soc[0] - v >= 0 ? 'pos' : 'neg') : ''}">${i ? fmtS$(soc[0] - v, d) : ''}</td>`).join('')}</tr>`;
  return `<div class="scroll"><table class="stack"><thead><tr><th>${unit[0].toUpperCase() + unit.slice(1)} (present value)</th><th>No stockpile</th><th>N95</th><th>EHMR</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function renderRunResults() {
  const s = ui.sim, el = $('#runresults');
  if (!s.done) { el.innerHTML = `<div class="empty">Results appear when the run reaches its last year (now year ${Math.min(s.year + 1, s.H)} of ${s.H}).</div>`; return; }
  const bd = s.breakdown(), emp = bd.map(a => M.employerTotal(a)), soc = bd.map(a => M.societalTotal(a));
  const n1 = emp[0] - emp[1], n2 = emp[0] - emp[2];
  const fr = s.firmResults(); let g1 = 0, g2 = 0; fr.forEach(f => { if (f.netEmp[1] > 0) g1++; if (f.netEmp[2] > 0) g2++; });
  const ev = s.events.length;
  const head = ev ? `In this history, with ${ev === 1 ? 'one pandemic' : ev + ' pandemics'}, an EHMR stockpile ${n2 >= 0 ? 'returned' : 'cost'} ${fmt$(Math.abs(n2))} and an N95 stockpile ${n1 >= 0 ? 'returned' : 'cost'} ${fmt$(Math.abs(n1))} per worker per year, against holding nothing.`
    : `With no pandemic in this history, holding a stockpile cost ${fmt$(-n1)} (N95) and ${fmt$(-n2)} (EHMR) per worker per year more than holding nothing.`;
  el.innerHTML = `<p class="big">${esc(head)}</p>
    <p class="mute">Every firm is simulated under all three strategies on the same pandemics and smoke seasons, so these are paired comparisons. Stockpiling would have paid off for ${pct(g1 / fr.length)} of firms with N95s and ${pct(g2 / fr.length)} with EHMRs. Benefits to society add medical costs, deaths and onward cases avoided, and leave out transfers such as comp claims and incentives.</p>
    ${breakdownTable(bd, true)}
    <p class="mute" style="margin-bottom:0">Annualized over ${s.H} years at a ${pct(P.disc, 1)} discount rate, averaged over all ${num(fr.reduce((t, f) => t + f.N, 0))} workers. Negative entries are money coming back to the firm.</p>`;
}
function renderFirm() {
  const s = ui.sim, f = s.firms[ui.selected], el = $('#firmpanel'); if (!f) return;
  const hist = Array.from(f.stratHist).slice(0, Math.min(s.year + (s.phase === 'year' ? 0 : 1), s.H));
  let res = '';
  if (s.done) {
    const r = s.firmResults()[f.id];
    res = `<p style="margin:10px 0 4px"><b>How each strategy would have worked for this firm</b></p>
    <table><thead><tr><th></th><th>N95</th><th>EHMR</th></tr></thead><tbody>
    <tr><td>Net benefit vs none, employer</td><td class="${r.netEmp[1] >= 0 ? 'pos' : 'neg'}">${fmtS$(r.netEmp[1], 2)}</td><td class="${r.netEmp[2] >= 0 ? 'pos' : 'neg'}">${fmtS$(r.netEmp[2], 2)}</td></tr>
    <tr><td>Net benefit vs none, society</td><td>${fmtS$(r.netSoc[1], 2)}</td><td>${fmtS$(r.netSoc[2], 2)}</td></tr></tbody></table>
    <p class="mute" style="margin:4px 0 0">Per worker per year.</p>`;
  }
  el.innerHTML = `<h3>Firm ${f.id + 1}: ${NAMES[f.strat]}</h3>
    <dl><dt>Covered workers</dt><dd>${num(f.N)}</dd><dt>Compensation per hour</dt><dd>${fmt$(f.comp_hr, 2)}</dd>
    <dt>Absence it absorbs before output falls</dt><dd>${pct(f.tol)}</dd><dt>Value lost per day above that, × pay</dt><dd>${f.var_mult.toFixed(1)}</dd>
    <dt>Smoke-prone region</dt><dd>${f.smokeProne ? 'Yes' : 'No'}</dd><dt>Uses respirators routinely</dt><dd>${f.routine ? 'Yes' : 'No'}</dd>
    <dt>Perceived pandemic risk now</dt><dd>${pct(s.perceivedRisk(f), 2)} a year</dd></dl>
    <button id="b-examine" style="margin:4px 0 10px">Examine this company on its own</button>
    <div class="mute">Strategy by year</div><div class="strip">${hist.map(k => `<i style="background:${scol(k)}" title="${SHORT[k]}"></i>`).join('')}${'<i style="background:var(--soft)"></i>'.repeat(Math.max(0, s.H - hist.length))}</div>
    <div class="chart" id="c-firm" style="margin-top:12px"><h3 style="font-size:15px">Absence in the last pandemic under each strategy</h3><p class="sub">${[1, 2, 0].map(k => `<span style="white-space:nowrap;margin-right:12px"><i class="dot" style="background:${scol(k)}"></i>${SHORT[k]}</span>`).join('')}</p><svg height="150"></svg></div>${res}`;
  $('#b-examine').addEventListener('click', () => {
    setCompany({ N: f.N, comp_hr: +f.comp_hr.toFixed(2), tol: f.tol, var_mult: +f.var_mult.toFixed(1), smokeMean: f.smokeMean, smoke_share: f.smoke_share, routine: f.routine, bias: f.bias });
    location.hash = '#company'; window.scrollTo(0, 0); runCompany();
  });
  const box = $('#c-firm');
  if (f.series && (s.E || s.lastEvent)) {
    const E = s.E || s.lastEvent, upto = s.phase === 'event' ? E.day : E.D;
    register(box, () => plot(box, { n: E.D, noEndLabels: true, rightPad: 12, series: [0, 1, 2].map(k => ({ label: SHORT[k], color: scol(k), vals: Array.from(f.series[k]), upto })), yFmt: v => pct(v), xFmt: i => String(i + 1), tipX: i => 'Day ' + (i + 1), refs: [{ y: f.tol, label: 'Absorbs' }] }));
  } else { draws.delete(box); box.querySelector('svg').remove(); box.insertAdjacentHTML('beforeend', '<div class="empty">No pandemic yet.</div>'); }
}

// ------------------------------------------------------------------ one company
const CKEY = 'ppe-abm-company-v1';
function typicalCompany() { return { N: Math.round(P.size_median), comp_hr: P.comp_hr, tol: P.tol, var_mult: P.var_mult, smokeMean: +(P.smoke_days_prone * P.smoke_prone_share).toFixed(1), smoke_share: P.smoke_share, routine: false, bias: P.perc_median }; }
let C = typicalCompany();
try { const c = JSON.parse(localStorage.getItem(CKEY) || 'null'); if (c && c.N > 0) C = Object.assign(C, c); } catch (e) { }
const CF = [['c-N', 'N', 1, 1], ['c-comp', 'comp_hr', 1, 5], ['c-tol', 'tol', 100, 0], ['c-var', 'var_mult', 1, 0], ['c-smoke', 'smokeMean', 1, 0], ['c-share', 'smoke_share', 100, 0], ['c-bias', 'bias', 100, 0.01]];
function setCompany(c) { C = Object.assign({}, C, c); try { localStorage.setItem(CKEY, JSON.stringify(C)); } catch (e) { } syncCompany(); }
function syncCompany() {
  for (const [id, k, sc] of CF) $('#' + id).value = +(C[k] * sc).toPrecision(6);
  $('#c-routine').checked = !!C.routine;
  const mix = P.mode === 'fixed' ? `${pct(P.mix_n95)} of them holding N95s and ${pct(P.mix_ehmr)} EHMRs` : 'firms deciding each year whether to stockpile';
  $('#c-market').textContent = `The rest of the market: ${P.n_firms} firms with ${mix}, and a ${P.market_mode === 'shared' ? 'shared, supply-limited' : 'fixed'} respirator market (change these on the Single run or Parameters tabs).`;
}
for (const [id, k, sc, mn] of CF) $('#' + id).addEventListener('change', e => { let v = +e.target.value; if (!isFinite(v)) return syncCompany(); v = Math.max(mn, v) / sc; if (k === 'N') v = Math.max(1, Math.round(v)); if (k === 'tol' || k === 'smoke_share') v = Math.min(1, v); setCompany({ [k]: v }); });
$('#c-routine').addEventListener('change', e => setCompany({ routine: e.target.checked }));
$$('.presets [data-n]').forEach(b => b.addEventListener('click', () => setCompany({ N: +b.dataset.n })));
$('#c-typical').addEventListener('click', () => setCompany(typicalCompany()));
$('#c-timing').addEventListener('change', e => $('#c-yearlab').classList.toggle('hide', e.target.value !== 'forced'));
const SWEEP = [20, 50, 100, 250, 500, 1000, 2500, 10000];
let cJob = null, cView = 'worker';
function runCompany() {
  if (cJob && !cJob.done) return;
  const fy = Math.max(1, +$('#c-year').value || 5) - 1;
  const sizes = SWEEP.filter(n => n !== C.N);
  const st = new M.CompanyStudy(P, Object.assign({}, C), +$('#c-runs').value, $('#c-timing').value, fy, sizes);
  cJob = { st, stopped: false, P: Object.assign({}, P), C: Object.assign({}, C), timing: $('#c-timing').value };
  $('#c-run').disabled = true; $('#c-stop').disabled = false;
  const tick = () => {
    if (cJob.stopped) return finishCompany();
    const t0 = performance.now();
    while (performance.now() - t0 < 40 && !st.done) st.step(1);
    $('#c-prog').style.width = pct(st.i / st.plan.length, 1); $('#c-progtxt').textContent = `${st.i} of ${st.plan.length} runs`;
    if (st.done) finishCompany(); else setTimeout(tick, 0);
  };
  tick();
}
$('#c-run').addEventListener('click', runCompany);
$('#c-stop').addEventListener('click', () => { if (cJob) cJob.stopped = true; });
function finishCompany() {
  $('#c-run').disabled = false; $('#c-stop').disabled = true;
  cJob.done = true;
  if (!cJob.st.res.length) return;
  cJob.sum = cJob.st.summary(); renderCompany();
}
function renderCompany() {
  const { sum: S, P: PP, C: CC, timing } = cJob, N = CC.N, tot = cView === 'company', sc = tot ? N : 1, unit = tot ? 'company total per year' : 'per worker per year', d = tot ? 0 : 2;
  const spec = M.companySpec(PP, CC), view = M.companyView(PP, CC);
  const m = v => fmt$(v * sc, d), ms = v => fmtS$(v * sc, d);
  const e1 = S.netEmp[1].mean, e2 = S.netEmp[2].mean, best = e2 >= e1 ? 2 : 1, bv = Math.max(e1, e2);
  const title = bv > 0
    ? `For this ${num(N)}-worker company, ${best === 2 ? 'an EHMR' : 'an N95'} stockpile is worth about ${fmt$(bv * N)} a year to the employer (${fmt$(bv, 2)} per worker) over holding nothing.`
    : `For this ${num(N)}-worker company, neither stockpile pays for itself on average: the better one, ${best === 2 ? 'EHMRs' : 'N95s'}, costs about ${fmt$(-bv * N)} a year more than holding nothing (${fmt$(-bv, 2)} per worker).`;
  const pm = st => `${ms(st.mean)} <small>\u00b1 ${fmt$(2 * st.se * sc, d)}</small>`;
  const deg = S.deg;
  const rows = [
    ['Upfront purchase (one time)', m(spec.n95.upfront / N), m(spec.ehmr.upfront / N)],
    ['What is held', `${num(spec.n95.units)} N95s`, `${num(spec.ehmr.faces)} facepieces, ${num(spec.ehmr.pairs)} filter pairs`],
    ['Storage', `${spec.n95.pallets.toFixed(1)} pallet positions`, `${spec.ehmr.pallets.toFixed(1)} pallet positions`],
    ['Yearly cost of holding it, with replacement at expiry', m((spec.n95.hold + spec.n95.replace) / N), m((spec.ehmr.hold + spec.ehmr.replace) / N)],
    ['Expected net benefit vs no stockpile, employer', pm(S.netEmp[1]), pm(S.netEmp[2])],
    ['Expected net benefit vs no stockpile, society', pm(S.netSoc[1]), pm(S.netSoc[2])],
    [`Chance it pays off for the employer over ${PP.years} years`, pct(S.gain[1]), pct(S.gain[2])],
    ['Break-even annual pandemic risk (Sheet formulas)', isFinite(view.full.n95.pstar) ? pct(view.full.n95.pstar, 2) : 'n/a', isFinite(view.full.ehmr.pstar) ? pct(view.full.ehmr.pstar, 2) : 'n/a'],
    deg ? [`Days disrupted per pandemic (no stockpile: ${deg[0].toFixed(0)})`, deg[1].toFixed(0), deg[2].toFixed(0)] : null
  ].filter(Boolean);
  const pv = view.perceived, bestOwn = Math.max(pv.n95.net, pv.ehmr.net - PP.ehmr_penalty);
  const own = `Counting ${pct(PP.recognition)} of the willingness and continuity benefits and seeing pandemic risk at ${pct(CC.bias)} of its true level, this company would value an EHMR stockpile at ${fmtS$(pv.ehmr.net * sc, d)} and an N95 stockpile at ${fmtS$(pv.n95.net * sc, d)} (${unit}), with any incentives set on the Parameters tab.
    ${view.mandated ? 'It is large enough to fall under the mandate set on the Parameters tab.' : ''} When it reviews the question, it would choose to stockpile ${pct(view.pStock)} of the time${view.pStock > 0.02 ? `, mostly ${view.pEhmr >= 0.5 ? 'EHMRs' : 'N95s'}` : ''}.
    ${bestOwn < 0 ? `An annual credit of about ${fmt$(view.creditToBreakEven, 2)} per worker (${fmt$(view.creditToBreakEven * N)} a year) would make stockpiling break even in its own estimate.` : 'In its own estimate, stockpiling already pays.'}`;
  $('#cout').innerHTML = `<h2 style="margin:20px 0 6px">${esc(title)}</h2>
    <p class="mute lead">${S.runs} runs of ${PP.years} years (${S.eventRuns} with a pandemic${timing === 'weighted' ? ', weighted by probability' : ''}). Expected values are averages over those histories, with about 95% intervals. Money is in present value, spread evenly over the years.</p>
    <div class="bar" style="margin:10px 0"><span class="mute">Show money as</span><div class="seg" role="group"><button data-v="worker" aria-pressed="${!tot}">Per worker per year</button><button data-v="company" aria-pressed="${tot}">Company total per year</button></div></div>
    <div class="panel scroll"><table class="glance stack"><thead><tr><th>${esc(unit[0].toUpperCase() + unit.slice(1))}</th><th>N95 stockpile</th><th>EHMR stockpile</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table></div>
    <div class="panel" style="margin:16px 0"><h3>Would this company stockpile on its own?</h3><p style="margin:6px 0 0">${own}</p></div>
    <div class="two">
      <div class="panel chart" id="ch1"><h3>N95 stockpile vs none, by history</h3><p class="sub">Employer net benefit, ${esc(unit)}</p><svg height="160"></svg></div>
      <div class="panel chart" id="ch2"><h3>EHMR stockpile vs none, by history</h3><p class="sub">Employer net benefit, ${esc(unit)}</p><svg height="160"></svg></div>
    </div>
    <div class="two" style="margin-top:16px">
      <div class="panel chart" id="csample"><h3>Absence in one simulated pandemic</h3><p class="sub">Share of this company&rsquo;s workers absent each day under each strategy ${[1, 2, 0].map(k => `<span style="white-space:nowrap;margin-left:8px"><i class="dot" style="background:${scol(k)}"></i>${SHORT[k]}</span>`).join('')}</p><svg height="170"></svg></div>
      <div class="panel chart" id="csize"><h3>Does workforce size matter?</h3><p class="sub">Employer net benefit per worker per year, the same company at other sizes</p><svg height="170"></svg></div>
    </div>
    <p class="mute lead">Per worker, size matters little in this model: costs and losses scale with the workforce, so a larger company mainly sees larger totals, and differences of a few dollars between sizes are mostly simulation noise. Size starts to matter if you add a fixed cost per company or let the largest buyers be served first in a shortage (both on the Parameters tab).</p>
    <div class="panel" style="margin:16px 0 40px">${breakdownTable(S.bd, true, sc, unit)}</div>`;
  $$('#cout .seg button').forEach(b => b.addEventListener('click', () => { cView = b.dataset.v; renderCompany(); }));
  const dist = S.dist, all = dist.n95.concat(dist.ehmr).map(v => v * sc).sort((a, b) => a - b);
  const lo = Math.min(-1, all[Math.floor(all.length * 0.01)]), hi = Math.max(1, all[Math.floor(all.length * 0.99)]);
  register($('#ch1'), () => histogram($('#ch1'), dist.n95.map(v => v * sc), dist.w, scol(1), lo, hi, 'of histories'));
  register($('#ch2'), () => histogram($('#ch2'), dist.ehmr.map(v => v * sc), dist.w, scol(2), lo, hi, 'of histories'));
  const smp = S.sample, sb = $('#csample');
  if (smp) register(sb, () => plot(sb, { n: smp.D, noEndLabels: true, rightPad: 12, series: [0, 1, 2].map(k => ({ label: SHORT[k], color: scol(k), vals: smp.series[k] })), yFmt: v => pct(v), xFmt: i => String(i + 1), tipX: i => 'Day ' + (i + 1), refs: [{ y: smp.tol, label: 'Absence it absorbs' }] }));
  else { sb.querySelector('svg').remove(); sb.insertAdjacentHTML('beforeend', '<div class="empty">No pandemic in these runs.</div>'); }
  const pts = S.sizes.map(z => ({ N: z.N, a: z.n95.mean, b: z.ehmr.mean })).concat([{ N, a: e1, b: e2, me: true }]).sort((x, y) => x.N - y.N);
  const zb = $('#csize');
  register(zb, () => plot(zb, { n: pts.length, xTicks: pts.length - 1, series: [{ label: 'N95', color: scol(1), vals: pts.map(p => p.a) }, { label: 'EHMR', color: scol(2), vals: pts.map(p => p.b) }], yMin: true, yFmt: (v, t) => fmt$(v, t ? 2 : 0), xFmt: i => pts[i].me ? num(pts[i].N) + '*' : (pts[i].N >= 1000 ? pts[i].N / 1000 + 'k' : String(pts[i].N)), tipX: i => num(pts[i].N) + ' workers' + (pts[i].me ? ' (this company)' : ''), refs: [{ y: 0, label: '' }] }));
}

// ------------------------------------------------------------------ many runs
let mcJob = null;
$('#m-timing').addEventListener('change', e => $('#m-yearlab').classList.toggle('hide', e.target.value !== 'forced'));
$('#m-run').addEventListener('click', () => {
  const R = +$('#m-runs').value, timing = $('#m-timing').value, fy = Math.max(1, +$('#m-year').value || 5) - 1;
  const mc = new M.MonteCarlo(P, R, timing, fy); mcJob = { mc, stopped: false, P: Object.assign({}, P), timing };
  $('#m-run').disabled = true; $('#m-stop').disabled = false;
  const tick = () => {
    if (mcJob.stopped) return finishMC();
    const t0 = performance.now(); let p = 0;
    while (performance.now() - t0 < 40 && !mc.done) p = mc.step(1);
    $('#m-prog').style.width = pct(mc.i / mc.plan.length, 1); $('#m-progtxt').textContent = `${mc.i} of ${mc.plan.length} runs`;
    if (mc.done) finishMC(); else setTimeout(tick, 0);
  };
  tick();
});
$('#m-stop').addEventListener('click', () => { if (mcJob) mcJob.stopped = true; });
function finishMC() {
  $('#m-run').disabled = false; $('#m-stop').disabled = true;
  const { mc, P: PP, timing } = mcJob; if (!mc.runs.length) return;
  const s = mc.summary();
  { const e = s.breakdown.map(a => M.employerTotal(a)), so = s.breakdown.map(a => M.societalTotal(a)); s.netEmp = [0, e[0] - e[1], e[0] - e[2]]; s.netSoc = [0, so[0] - so[1], so[0] - so[2]]; }
  const sc = M.sheetCalc(PP, M.sheetTraits(PP), PP.p_event, PP.f0, PP.mult_surge, 1);
  const better = s.netEmp[2] >= s.netEmp[1] ? 2 : 1;
  const title = `On average, ${better === 2 ? 'an EHMR' : 'an N95'} stockpile ${s.netEmp[better] >= 0 ? 'pays the employer' : 'costs the employer'} ${fmt$(Math.abs(s.netEmp[better]))} per worker per year; ${better === 2 ? 'an N95' : 'an EHMR'} stockpile ${s.netEmp[3 - better] >= 0 ? 'pays' : 'costs'} ${fmt$(Math.abs(s.netEmp[3 - better]))}.`;
  const recs = mc.firmRecs;
  const all = recs.map(r => r[2]).concat(recs.map(r => r[3])).sort((a, b) => a - b);
  const lo = Math.min(-10, all[Math.floor(all.length * 0.01)]), hi = Math.max(10, all[Math.floor(all.length * 0.99)]);
  const adaptive = PP.mode === 'adaptive';
  $('#mcout').innerHTML = `<h2 style="margin:20px 0 6px">${esc(title)}</h2>
   <p class="mute lead">Worker-weighted averages over ${s.runs} runs of ${PP.years} years and ${PP.n_firms} firms (${s.eventRuns} runs with a pandemic${timing === 'weighted' ? ', weighted by probability' : ''}). Each firm is compared with itself holding no stockpile.</p>
   <div class="kpis">
     <div class="kpi"><b class="${s.netEmp[1] >= 0 ? 'pos' : 'neg'}">${fmtS$(s.netEmp[1], 2)}</b><span>N95 vs none, employer, per worker per year</span></div>
     <div class="kpi"><b class="${s.netEmp[2] >= 0 ? 'pos' : 'neg'}">${fmtS$(s.netEmp[2], 2)}</b><span>EHMR vs none, employer</span></div>
     <div class="kpi"><b>${fmtS$(s.netSoc[1], 2)}</b><span>N95 vs none, society</span></div>
     <div class="kpi"><b>${fmtS$(s.netSoc[2], 2)}</b><span>EHMR vs none, society</span></div>
     <div class="kpi"><b>${pct(s.shareFirmsGain[1])} / ${pct(s.shareFirmsGain[2])}</b><span>Firm histories where N95 / EHMR stockpiling paid off for the employer</span></div>
   </div>
   <div class="two">
     <div class="panel chart" id="h1"><h3>N95 stockpile vs none, by firm and history</h3><p class="sub">Employer net benefit, $ per worker per year</p><svg height="170"></svg></div>
     <div class="panel chart" id="h2"><h3>EHMR stockpile vs none, by firm and history</h3><p class="sub">Employer net benefit, $ per worker per year</p><svg height="170"></svg></div>
   </div>
   <p class="mute lead">Most histories have no pandemic, so most firms pay for stock they never use (left of zero); the average is carried by the minority of histories with a pandemic. That gap between the typical outcome and the average is one reason firms under-stockpile without an incentive.</p>
   <div class="panel" style="margin:16px 0">${breakdownTable(s.breakdown, true)}
   <p class="mute" style="margin-bottom:0">For reference, the Sheet&rsquo;s expected values with these inputs are ${fmt$(sc.n95.net, 2)} (N95) and ${fmt$(sc.ehmr.net, 2)} (EHMR) per worker per year, for one typical firm with a fixed market. The simulation differs for three reasons: absence follows a daily curve, which keeps firms above their tolerance longer than the Sheet&rsquo;s flat 20-day peak (raising the value of protection); in a shared market, the more firms that stockpile, the more those without stock can buy (lowering it); and firms differ in wages, tolerance and smoke exposure.</p></div>
   ${adaptive ? `<div class="panel chart" id="madopt" style="margin-bottom:16px"><h3>Workers covered by a stockpile, average across runs</h3><p class="sub">Firms decide each year</p><svg height="170"></svg></div>` : ''}
   <div class="btns" style="margin:0 0 40px"><button id="m-copy">Copy firm-level results as CSV</button><button id="m-dl">Download CSV</button> <span class="mute" id="m-copymsg"></span></div>`;
  const w = recs.map(r => r[0] * r[1]);
  register($('#h1'), () => histogram($('#h1'), recs.map(r => r[2]), w, scol(1), lo, hi));
  register($('#h2'), () => histogram($('#h2'), recs.map(r => r[3]), w, scol(2), lo, hi));
  if (adaptive) { const b = $('#madopt'); register(b, () => plot(b, { n: PP.years, stacked: true, series: [{ label: 'N95', color: scol(1), vals: s.covMean.map(c => c[0]) }, { label: 'EHMR', color: scol(2), vals: s.covMean.map(c => c[1]) }], yMax: 1, yFmt: v => pct(v), xFmt: i => 'Yr ' + (i + 1), tipX: i => 'Year ' + (i + 1) })); }
  const csv = () => 'run_weight,workers,net_n95_employer,net_ehmr_employer,net_n95_society,net_ehmr_society,had_pandemic,final_strategy\n' + recs.map(r => [r[0].toExponential(6), r[1], r[2].toFixed(3), r[3].toFixed(3), r[4].toFixed(3), r[5].toFixed(3), r[6], SHORT[r[7]]].join(',')).join('\n');
  $('#m-copy').addEventListener('click', () => copyText(csv(), '#m-copymsg'));
  if (inClaude && dlNS === null) $('#m-dl').classList.add('hide');
  $('#m-dl').addEventListener('click', () => download('ppe-abm-firm-results.csv', csv(), '#m-copymsg'));
}
function copyText(t, msgSel) { navigator.clipboard.writeText(t).then(() => { $(msgSel).textContent = 'Copied.'; }, () => { $(msgSel).textContent = 'Copying was blocked here; use Download, or open the standalone file.'; }); }
// In claude.ai the page saves through the downloads capability; opened as a standalone file it uses a normal link.
let dlNS; const inClaude = !!(window.claude && window.claude.use);
if (inClaude) window.claude.use('downloads').then(n => { dlNS = n; if (!n) $$('#m-dl').forEach(b => b.classList.add('hide')); }, () => { dlNS = null; });
function download(name, text, msgSel) {
  if (inClaude) {
    if (!dlNS) { $(msgSel).textContent = 'Saving files is not available in this view; use Copy instead.'; return; }
    dlNS.save({ filename: name, data: text }).then(() => { $(msgSel).textContent = 'Saved.'; },
      e => { $(msgSel).textContent = e && e.code === 'declined' ? '' : e && e.code === 'rate_limited' ? 'Another save is open; try again in a moment.' : 'Saving is not available here; use Copy instead.'; });
    return;
  }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  catch (e) { $(msgSel).textContent = 'Downloads are blocked here; use Copy instead.'; }
}

// ------------------------------------------------------------------ incentives
const SCEN = [
  { id: 'grant', on: true, name: 'Tax credit or grant for purchases', unit: '% of purchase cost', val: 50, over: v => ({ subsidy_rate: v / 100, subsidy_target: 'both' }) },
  { id: 'grantE', on: true, name: 'Grant for reusable (EHMR) purchases only', unit: '% of purchase cost', val: 50, over: v => ({ subsidy_rate: v / 100, subsidy_target: 'ehmr' }) },
  { id: 'loan', on: false, name: 'Low-interest loan for purchases', unit: '% interest', val: 1, over: v => ({ loan_on: true, loan_rate: v / 100 }) },
  { id: 'buyback', on: false, name: 'Buyback of unused stock at expiry (market guarantee)', unit: '% of price', val: 50, over: v => ({ buyback: v / 100 }) },
  { id: 'credit', on: true, name: 'Annual credit per covered worker (e.g., insurance premium)', unit: '$ per worker per year', val: 25, over: v => ({ credit: v }) },
  { id: 'mandate', on: true, name: 'Requirement for firms at or above a size (standard or rule)', unit: 'workers', val: 500, over: v => ({ mandate_size: v }) },
  { id: 'shield', on: false, name: 'Liability shield for firms with a stockpile', unit: '$ legal cost per work-acquired case', val: 5000, over: v => ({ liability_shield: true }), base: v => ({ legal_cost: v }) },
  { id: 'vmi', on: false, name: 'N95 subscription with vendor-managed inventory', unit: '% of stock value per year', val: 15, over: v => ({ vmi_on: true, vmi_fee: v / 100 }) }
];
function renderScen() {
  $('#scenlist').innerHTML = `<label><input type="checkbox" checked disabled><span class="nm"><b>Status quo</b>: no incentives</span></label>` +
    SCEN.map(s => `<label><input type="checkbox" data-s="${s.id}" ${s.on ? 'checked' : ''}><span class="nm">${esc(s.name)}</span><input type="number" data-v="${s.id}" value="${s.val}" step="any" aria-label="${esc(s.unit)}"><span class="mute">${esc(s.unit)}</span></label>`).join('');
  $$('#scenlist [data-s]').forEach(c => c.addEventListener('change', e => { SCEN.find(s => s.id === e.target.dataset.s).on = e.target.checked; }));
  $$('#scenlist [data-v]').forEach(c => c.addEventListener('change', e => { SCEN.find(s => s.id === e.target.dataset.v).val = +e.target.value; }));
}
$('#p-timing').addEventListener('change', e => $('#p-yearlab').classList.toggle('hide', e.target.value !== 'forced'));
let pJob = null;
$('#p-run').addEventListener('click', () => {
  const base = Object.assign({}, P, { mode: 'adaptive', subsidy_rate: 0, credit: 0, mandate_size: 0, loan_on: false, buyback: 0, liability_shield: false, vmi_on: false });
  const on = SCEN.filter(s => s.on);
  const shield = on.find(s => s.id === 'shield');
  if (shield) base.legal_cost = shield.val; // every scenario faces the same legal exposure; only the shield differs
  const scen = [{ name: 'Status quo', over: {} }].concat(on.map(s => ({ name: s.name, over: s.over(s.val), unit: s.unit, val: s.val })));
  const fy = Math.max(1, +$('#p-year').value || 5) - 1;
  const pc = new M.PolicyCompare(base, scen, +$('#p-runs').value, $('#p-timing').value, fy);
  pJob = { pc, stopped: false };
  $('#p-run').disabled = true; $('#p-stop').disabled = false;
  const tick = () => {
    if (pJob.stopped) return finishP();
    const t0 = performance.now();
    while (performance.now() - t0 < 40 && !pc.done) pc.step(1);
    $('#p-prog').style.width = pct(pc.i / pc.plan.length, 1); $('#p-progtxt').textContent = `${pc.i} of ${pc.plan.length} histories`;
    if (pc.done) finishP(); else setTimeout(tick, 0);
  };
  tick();
});
$('#p-stop').addEventListener('click', () => { if (pJob) pJob.stopped = true; });
function finishP() {
  $('#p-run').disabled = false; $('#p-stop').disabled = true;
  const pc = pJob.pc; if (!pc.scen[0].res.length) return;
  const rows = pc.scen.map((sc, k) => {
    const g = key => pc.stat(k, key), d = key => pc.stat(k, key, true);
    const soc = d('societal'), gov = g('gov'), emp = d('employer');
    return { name: sc.name, k, cov: g('covered'), end: g('coverEnd'), ehmr: g('ehmrEnd'), dsoc: { mean: -soc.mean, se: soc.se }, gov, demp: { mean: -emp.mean, se: emp.se }, fill: g('fill'), deg: g('deg'), deaths: d('deaths') };
  });
  const best = rows.slice(1).sort((a, b) => b.dsoc.mean - a.dsoc.mean)[0];
  const sq = rows[0];
  const title = best ? `${best.name} adds the most for society: ${fmtS$(best.dsoc.mean, 2)} per worker per year, with ${pct(best.cov.mean)} of workers covered on average against ${pct(sq.cov.mean)} today.` : 'Status quo only.';
  const lo = Math.min(0, ...rows.slice(1).map(r => r.dsoc.mean - 2 * r.dsoc.se)), hi = Math.max(1, ...rows.slice(1).map(r => Math.max(r.dsoc.mean + 2 * r.dsoc.se, r.gov.mean)));
  const X = v => (v - lo) / (hi - lo) * 78; // leave room on the right for the value
  const bar = (v, se, color) => {
    const z = X(0), a = X(Math.min(0, v)), b = X(Math.max(0, v)), e0 = se ? X(v - 2 * se) : null, e1 = se ? X(v + 2 * se) : null;
    const lab = Math.max(b, e1 || 0) + 1.5;
    return `<div class="track"><div class="zero" style="left:${z}%"></div><div class="b ${v < 0 ? 'negb' : ''}" style="left:${a}%;width:${b - a}%;background:${color}"></div>${se ? `<div class="err" style="left:${e0}%;width:${e1 - e0}%"></div>` : ''}<span class="v" style="left:${lab}%">${fmtS$(v, 2)}</span></div>`;
  };
  const chartRows = rows.slice(1).map(r => `<div>${esc(r.name)}</div><div>${bar(r.dsoc.mean, r.dsoc.se, cssVar('--good'))}${bar(r.gov.mean, 0, cssVar('--s0'))}</div>`).join('');
  const per$ = r => r.gov.mean > 0.01 ? (r.dsoc.mean / r.gov.mean).toFixed(1) : '—';
  $('#pout').innerHTML = `<h2 style="margin:20px 0 6px">${esc(title)}</h2>
  <p class="mute lead">Averages over ${pc.plan.length} histories of ${pc.base.years} years and ${pc.base.n_firms} firms, with firms deciding each year. Whiskers show about 95% intervals for the difference from the status quo; the scenarios share random numbers, so those differences are much more precise than the levels.</p>
  <div class="panel" style="margin:12px 0"><h3>Net benefit to society vs status quo, and public cost</h3><p class="mute" style="margin:2px 0 0"><span class="dot" style="background:var(--good)"></span>Net benefit to society &nbsp; <span class="dot" style="background:var(--s0)"></span>Public cost; both $ per worker per year</p>
  <div class="hbar">${chartRows || '<div>No incentives chosen.</div>'}</div></div>
  <div class="panel scroll" style="margin:12px 0 40px"><table class="stack"><thead><tr><th>Incentive</th><th>Workers covered, average</th><th>Covered, final year</th><th>EHMR share of covered</th><th>Net benefit to society</th><th>Public cost</th><th>Society’s gain per public dollar</th><th>Net gain to employers</th><th>Market fill in a pandemic</th><th>Days disrupted per firm</th></tr></thead><tbody>
  ${rows.map(r => `<tr><td>${esc(r.name)}</td><td>${pct(r.cov.mean)}</td><td>${pct(r.end.mean)}</td><td>${pct(r.ehmr.mean)}</td><td>${r.k ? fmtS$(r.dsoc.mean, 2) + ' ± ' + fmt$(2 * r.dsoc.se, 2) : '—'}</td><td>${fmt$(r.gov.mean, 2)}</td><td>${r.k ? per$(r) : '—'}</td><td>${r.k ? fmtS$(-r.demp.mean, 2) : '—'}</td><td>${isFinite(r.fill.mean) ? pct(r.fill.mean) : '—'}</td><td>${isFinite(r.deg.mean) ? r.deg.mean.toFixed(1) : '—'}</td></tr>`).join('')}
  </tbody></table>
  <p class="mute" style="margin-bottom:0">Money figures are per worker per year, present value. Society&rsquo;s net benefit counts avoided illness, deaths, lost output and disruption minus the full cost of stockpiling; incentive payments, comp claims and legal costs are transfers and cancel out. Market fill and disrupted days are averages over histories with a pandemic.</p></div>`;
}

// ------------------------------------------------------------------ sectors (a separate population)
const SKEY = 'ppe-abm-sectors-v1';
let SECT = M.sectorDefaults();
try { const v = JSON.parse(localStorage.getItem(SKEY) || 'null'); if (Array.isArray(v)) SECT = M.sectorDefaults().map(d => Object.assign(d, v.find(x => x.id === d.id) || {})); } catch (e) { }
function saveSect() { try { localStorage.setItem(SKEY, JSON.stringify(SECT.map(s => ({ id: s.id, wage: s.wage, onsite: s.onsite, ws: s.ws, tol: s.tol, var_mult: s.var_mult, routine: s.routine, outdoor: s.outdoor, priority: s.priority, weight: s.weight, include: s.include, elig: s.elig })))); } catch (e) { } }
const SCOLS = [ // key, header, scale, step, min, max
  ['wage', 'Wage, $/hr', 1, 0.01, 5, 300], ['onsite', 'On-site, %', 100, 1, 1, 100], ['ws', 'Infection at work, %', 100, 1, 0, 100],
  ['tol', 'Absence absorbed, %', 100, 1, 0, 90], ['var_mult', 'Disruption cost, \u00d7 pay', 1, 0.5, 0, 20], ['routine', 'Routine respirator use, %', 100, 5, 0, 100],
  ['outdoor', 'Outdoor exposure, %', 100, 5, 0, 100]];
function renderSectTable() {
  const D = M.sectorDefaults();
  $('#stab').innerHTML = `<thead><tr><th>Include</th><th>Sector</th>${SCOLS.map(c => `<th>${c[1]}</th>`).join('')}<th>Priority</th><th>Relative number of firms</th><th>Incentives</th></tr></thead><tbody>` +
    SECT.map((s, i) => `<tr class="${s.include ? '' : 'off'}"><td><input type="checkbox" data-i="${i}" data-k="include" ${s.include ? 'checked' : ''} aria-label="Include ${esc(s.name)}"></td><td>${esc(s.name)}${s.publicNote ? `<span class="tag">${esc(s.publicNote)}</span>` : ''}</td>` +
      SCOLS.map(([k, , sc, st, mn, mx]) => `<td><input type="number" data-i="${i}" data-k="${k}" value="${+(s[k] * sc).toPrecision(6)}" step="${st}" min="${mn}" max="${mx}" aria-label="${esc(s.name)}: ${esc(k)}"${k === 'wage' ? ` title="BLS: ${esc(s.wageSrc)}"` : k === 'onsite' ? ` title="Dingel and Neiman: ${esc(s.onsiteSrc)}"` : ''}${s[k] !== D[i][k] ? ' style="border-color:var(--accent)"' : ''}></td>`).join('') +
      `<td><select data-i="${i}" data-k="priority" aria-label="${esc(s.name)} priority">${[1, 2, 3].map(p => `<option ${s.priority === p ? 'selected' : ''}>${p}</option>`).join('')}</select></td>` +
      `<td><input type="number" data-i="${i}" data-k="weight" value="${s.weight}" step="0.5" min="0" max="20"></td>` +
      `<td><input type="checkbox" data-i="${i}" data-k="elig" ${s.elig ? 'checked' : ''} aria-label="Incentives apply to ${esc(s.name)}"></td></tr>`).join('') + '</tbody>';
  $$('#stab [data-k]').forEach(el => el.addEventListener('change', () => {
    const s = SECT[+el.dataset.i], k = el.dataset.k, col = SCOLS.find(c => c[0] === k);
    if (k === 'include' || k === 'elig') s[k] = el.checked;
    else if (k === 'priority') s[k] = +el.value;
    else { let v = +el.value; if (!isFinite(v)) { renderSectTable(); return; } if (col) v = Math.max(col[4], Math.min(col[5], v)) / col[2]; else v = Math.max(0, v); s[k] = v; }
    saveSect(); renderSectTable();
  }));
}
function incText() {
  const on = [];
  if (P.subsidy_rate > 0) on.push(`a ${pct(P.subsidy_rate)} purchase subsidy${P.subsidy_target === 'ehmr' ? ' (EHMRs only)' : P.subsidy_target === 'n95' ? ' (N95s only)' : ''}`);
  if (P.loan_on) on.push(`loans at ${pct(P.loan_rate, 1)}`);
  if (P.buyback > 0) on.push(`a ${pct(P.buyback)} buyback`);
  if (P.credit > 0) on.push(`a ${fmt$(P.credit)} annual credit per worker`);
  if (P.mandate_size > 0) on.push(`a requirement for firms of ${num(P.mandate_size)}+ workers`);
  if (P.liability_shield) on.push('a liability shield');
  if (P.vmi_on) on.push('an N95 subscription');
  $('#s-inc').textContent = on.length ? `Incentives from the Parameters tab, applied to sectors with \u201cIncentives\u201d checked: ${on.join(', ')}.` : 'No incentives are set on the Parameters tab, so firms decide on their own.';
}
$('#s-reset').addEventListener('click', () => { SECT = M.sectorDefaults(); saveSect(); renderSectTable(); });
$('#s-copyset').addEventListener('click', () => copyText(JSON.stringify(SECT.map(s => { const o = Object.assign({}, s); delete o.wageSrc; delete o.onsiteSrc; return o; }), null, 1), '#s-setmsg'));
$('#s-timing').addEventListener('change', e => $('#s-yearlab').classList.toggle('hide', e.target.value !== 'forced'));
let sJob = null;
$('#s-run').addEventListener('click', () => {
  if (!SECT.some(s => s.include && s.weight > 0)) { $('#sout').innerHTML = '<div class="empty">Include at least one sector.</div>'; return; }
  const mode = $('#s-mode').value, alloc = $('#s-alloc').value;
  const PP = Object.assign({}, P, mode === 'none' ? { mode: 'fixed', mix_n95: 0, mix_ehmr: 0 } : { mode: 'adaptive' });
  const fy = Math.max(1, +$('#s-year').value || 5) - 1;
  const st = new M.SectorStudy(PP, SECT.map(s => Object.assign({}, s)), +$('#s-runs').value, $('#s-timing').value, fy, alloc);
  sJob = { st, stopped: false, P: PP, mode, alloc, timing: $('#s-timing').value, sect: SECT.map(s => Object.assign({}, s)) };
  $('#s-run').disabled = true; $('#s-stop').disabled = false;
  const tick = () => {
    if (sJob.stopped) return finishSectors();
    const t0 = performance.now();
    while (performance.now() - t0 < 40 && !st.done) st.step(1);
    $('#s-prog').style.width = pct(st.i / st.plan.length, 1); $('#s-progtxt').textContent = `${st.i} of ${st.plan.length} runs`;
    if (st.done) finishSectors(); else setTimeout(tick, 0);
  };
  tick();
});
$('#s-stop').addEventListener('click', () => { if (sJob) sJob.stopped = true; });
function finishSectors() {
  $('#s-run').disabled = false; $('#s-stop').disabled = true;
  const { st, P: PP, mode, alloc, timing } = sJob; if (!st.rows.length) return;
  const rows = st.summary().map(r => Object.assign(r, { view: M.sectorView(PP, r.sector) }));
  const sorted = rows.slice().sort((a, b) => b.netEmp[2].mean - a.netEmp[2].mean);
  const top = sorted[0], bot = sorted[sorted.length - 1];
  const allocTxt = { prorata: 'every firm gets the same share of scarce respirators', priority: 'priority sectors are served first in a shortage', largeFirst: 'the largest buyers are served first in a shortage' }[alloc];
  const title = `When ${allocTxt}, an EHMR stockpile is worth most to ${top.sector.name} (${fmtS$(top.netEmp[2].mean)} per on-site worker per year) and least to ${bot.sector.name} (${fmtS$(bot.netEmp[2].mean)}).`;
  const lo = Math.min(0, ...rows.map(r => Math.min(r.netEmp[1].mean, r.netEmp[2].mean - 2 * r.netEmp[2].se)));
  const hi = Math.max(1, ...rows.map(r => Math.max(r.netEmp[1].mean, r.netEmp[2].mean + 2 * r.netEmp[2].se)));
  const X = v => (v - lo) / (hi - lo) * 82;
  const bar = (v, se, color) => { const z = X(0), a = X(Math.min(0, v)), b = X(Math.max(0, v)), e0 = se ? X(v - 2 * se) : 0, e1 = se ? X(v + 2 * se) : 0;
    return `<div class="track"><div class="zero" style="left:${z}%"></div><div class="b ${v < 0 ? 'negb' : ''}" style="left:${a}%;width:${b - a}%;background:${color}"></div>${se ? `<div class="err" style="left:${e0}%;width:${e1 - e0}%"></div>` : ''}<span class="v" style="left:${Math.max(b, e1) + 1}%">${fmtS$(v)}</span></div>`; };
  const tierTxt = alloc === 'priority' && st.tier ? ` In the first simulated pandemic, firms without enough stock got ${pct(st.tier[1])} of what they asked for in priority 1 sectors, ${pct(st.tier[2])} in priority 2 and ${pct(st.tier[3])} in priority 3.` : '';
  const adaptive = mode === 'adaptive';
  $('#sout').innerHTML = `<h2 style="margin:20px 0 6px">${esc(title)}</h2>
  <p class="mute lead">${st.rows.length} runs of ${PP.years} years with ${num(rows.reduce((a, r) => a + r.firms, 0))} firms${timing === 'weighted' ? ', probability-weighted' : ''}. Values are employer net benefit compared with holding no stockpile, per on-site (covered) worker per year, present value; whiskers show about 95% intervals for EHMRs. For a figure per employee, multiply by the sector&rsquo;s on-site share.${tierTxt}</p>
  <div class="panel"><p class="mute" style="margin:0"><span class="dot" style="background:${scol(2)}"></span>EHMR stockpile &nbsp; <span class="dot" style="background:${scol(1)}"></span>N95 stockpile</p>
  <div class="sbar">${sorted.map(r => `<div class="nm">${esc(r.sector.name)}</div><div>${bar(r.netEmp[2].mean, r.netEmp[2].se, scol(2))}${bar(r.netEmp[1].mean, 0, scol(1))}</div>`).join('')}</div></div>
  <div class="panel scroll" style="margin:16px 0"><table class="stack"><thead><tr><th>Sector</th><th>Firms</th><th>N95 vs none, employer</th><th>EHMR vs none, employer</th><th>EHMR vs none, society</th><th>Chance EHMR pays off</th><th>Days disrupted per pandemic: none / EHMR</th>${adaptive ? '<th>Workers covered, average</th><th>EHMR share of covered, final year</th>' : ''}<th>Credit for stockpiling to break even in a typical firm&rsquo;s own estimate</th></tr></thead><tbody>
  ${sorted.map(r => `<tr><td>${esc(r.sector.name)}</td><td>${r.firms}</td><td>${fmtS$(r.netEmp[1].mean, 2)}</td><td>${fmtS$(r.netEmp[2].mean, 2)} <small>\u00b1 ${fmt$(2 * r.netEmp[2].se, 2)}</small></td><td>${fmtS$(r.netSoc[2].mean, 2)}</td><td>${pct(r.gain[2])}</td><td>${r.deg ? r.deg[0].toFixed(0) + ' / ' + r.deg[2].toFixed(0) : '\u2014'}</td>${adaptive ? `<td>${pct(r.cov)}</td><td>${isFinite(r.ehmrEnd) ? pct(r.ehmrEnd) : '\u2014'}</td>` : ''}<td>${fmt$(r.view.creditToBreakEven, 2)}</td></tr>`).join('')}
  </tbody></table>
  <p class="mute" style="margin-bottom:0">Money is per on-site worker per year. The break-even credit uses the Sheet&rsquo;s formulas for a typical firm in the sector, counting ${pct(PP.recognition)} of willingness and continuity benefits, seeing pandemic risk at ${pct(PP.perc_median)} of its true level and expecting the Sheet&rsquo;s ${pct(PP.f0)} market access; $0 means stockpiling already looks worthwhile. The respirator supply in a pandemic is defined as what reaches these firms after hospitals are served, so the Healthcare row stands for health firms that compete for that remaining supply.</p></div>
  <div class="btns" style="margin:0 0 40px"><button id="s-copy">Copy sector results as CSV</button><button id="s-dl">Download CSV</button> <span class="mute" id="s-msg"></span></div>`;
  const csv = () => 'sector,firms,onsite_share,n95_vs_none_employer,ehmr_vs_none_employer,ehmr_se,ehmr_vs_none_society,chance_ehmr_pays_off,days_disrupted_none,days_disrupted_ehmr,workers_covered_avg,credit_to_break_even\n' +
    sorted.map(r => [`"${r.sector.name}"`, r.firms, r.sector.onsite, r.netEmp[1].mean.toFixed(2), r.netEmp[2].mean.toFixed(2), r.netEmp[2].se.toFixed(2), r.netSoc[2].mean.toFixed(2), r.gain[2].toFixed(3), r.deg ? r.deg[0].toFixed(1) : '', r.deg ? r.deg[2].toFixed(1) : '', adaptive ? r.cov.toFixed(3) : '', r.view.creditToBreakEven.toFixed(2)].join(',')).join('\n');
  $('#s-copy').addEventListener('click', () => copyText(csv(), '#s-msg'));
  if (inClaude && dlNS === null) $('#s-dl').classList.add('hide');
  $('#s-dl').addEventListener('click', () => download('ppe-abm-sector-results.csv', csv(), '#s-msg'));
}

// ------------------------------------------------------------------ parameters tab
const GROUP_ORDER = []; M.PARAMS.forEach(p => { if (!GROUP_ORDER.includes(p.group)) GROUP_ORDER.push(p.group); });
function paramInput(p) {
  const v = P[p.key];
  if (p.kind === 'bool') return `<input type="checkbox" id="pp-${p.key}" ${v ? 'checked' : ''} style="width:22px;height:22px;accent-color:var(--accent)">`;
  if (p.kind === 'select') return `<select id="pp-${p.key}">${p.options.map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const show = p.kind === 'pct' ? +(v * 100).toPrecision(6) : v;
  const st = p.kind === 'pct' ? +(p.step * 100).toPrecision(6) : p.step;
  return `<input type="number" id="pp-${p.key}" value="${show}" step="${st}" min="${p.kind === 'pct' ? p.min * 100 : p.min}" max="${p.kind === 'pct' ? p.max * 100 : p.max}">`;
}
function renderParams() {
  const D = M.defaults();
  $('#params').innerHTML = GROUP_ORDER.map((g, gi) => `<details class="grp" ${gi < 2 ? 'open' : ''}><summary>${esc(g)}</summary>${M.PARAMS.filter(p => p.group === g).map(p => {
    const unit = p.kind === 'pct' ? '%' + (p.unit ? ' ' + p.unit : '') : (p.unit || '');
    return `<div class="prow ${P[p.key] !== D[p.key] ? 'changed' : ''}" id="row-${p.key}"><div class="lab"><label for="pp-${p.key}">${esc(p.label)}</label></div><div class="ctl">${paramInput(p)}<span class="unit">${esc(unit)}</span></div>${p.note || p.sheet ? `<div class="note">${p.note ? esc(p.note) : ''}${p.sheet ? ` Sheet key: ${esc(p.sheet)}.` : ''}</div>` : ''}</div>`;
  }).join('')}</details>`).join('');
  for (const p of M.PARAMS) {
    const el = $('#pp-' + p.key);
    el.addEventListener('change', () => {
      let v;
      if (p.kind === 'bool') v = el.checked; else if (p.kind === 'select') v = el.value;
      else { v = +el.value; if (!isFinite(v)) { el.value = p.kind === 'pct' ? P[p.key] * 100 : P[p.key]; return; } if (p.kind === 'pct') v /= 100; v = Math.max(p.min, Math.min(p.max, v)); if (p.kind === 'int') v = Math.round(v); }
      P[p.key] = v; saveP();
      $('#row-' + p.key).classList.toggle('changed', v !== D[p.key]);
      paramsChanged(true);
    });
  }
}
function renderSheetCheck() {
  const sc = M.sheetCalc(P, M.sheetTraits(P), P.p_event, P.f0, P.mult_surge, 1);
  const f = o => `${fmt$(o.net, 2)} per worker per year (benefit-cost ratio ${(o.benefit / o.cost).toFixed(2)}, break-even risk ${isFinite(o.pstar) ? pct(o.pstar, 2) : 'n/a'})`;
  $('#sheetcheck').innerHTML = `<h3>The Sheet&rsquo;s result with these inputs</h3><p style="margin:6px 0 0">N95: ${f(sc.n95)}. EHMR: ${f(sc.ehmr)}.</p><p class="mute" style="margin:4px 0 0">Computed here with the Sheet&rsquo;s own formulas for one typical firm, as a check on the inputs. With the defaults (a just-in-time fit-testing program) this matches the Sheet&rsquo;s original base case, $38.28 and $47.90; set the program to Annual to reproduce the Sheet&rsquo;s base case of December 16, 2026, −$24.21 and −$11.70.</p>`;
}
function paramsChanged(fromParams) {
  quickSync(); renderSheetCheck(); syncCompany(); incText();
  if (fromParams !== true) renderParams();
  resetSim();
}
$('#r-reset').addEventListener('click', () => { P = M.defaults(); saveP(); renderParams(); paramsChanged(true); });
$('#r-export').addEventListener('click', () => {
  const D = M.defaults(), diff = {}; for (const k in P) if (P[k] !== D[k]) diff[k] = P[k];
  $('#iobox').classList.remove('hide'); $('#io-apply').classList.add('hide');
  $('#iomsg').textContent = Object.keys(diff).length ? 'Settings that differ from the defaults. Copy this text to share or save them.' : 'All settings are at their defaults.';
  $('#io').value = JSON.stringify(Object.keys(diff).length ? diff : P, null, 1);
  navigator.clipboard && navigator.clipboard.writeText($('#io').value).then(() => { $('#iomsg').textContent += ' Copied to the clipboard.'; }, () => { });
});
$('#r-import').addEventListener('click', () => { $('#iobox').classList.remove('hide'); $('#io-apply').classList.remove('hide'); $('#iomsg').textContent = 'Paste settings copied from this tool, then Apply. Settings not listed keep their current values.'; $('#io').value = ''; $('#io').focus(); });
$('#io-close').addEventListener('click', () => $('#iobox').classList.add('hide'));
$('#io-apply').addEventListener('click', () => {
  try {
    const o = JSON.parse($('#io').value); let n = 0;
    for (const k in o) if (k in META) { const p = META[k]; const v = o[k]; if (p.kind === 'bool' ? typeof v === 'boolean' : p.kind === 'select' ? p.options.some(x => x[0] === v) : typeof v === 'number' && isFinite(v)) { P[k] = v; n++; } }
    saveP(); renderParams(); paramsChanged(true); $('#iomsg').textContent = `Applied ${n} setting${n === 1 ? '' : 's'}.`;
  } catch (e) { $('#iomsg').textContent = 'That text is not valid settings. Copy it again from this tool.'; }
});

// ------------------------------------------------------------------ about
$('#aboutText').innerHTML = `
<p><b>Status: draft working model (December 2026), not a released or reviewed product.</b> Built for internal use on the NCDP / Blueprint Biosecurity private-sector PPE stockpiling project. Several inputs are placeholder assumptions to be calibrated with the project&rsquo;s Phase 2 interviews, so every result is an illustration of how the model behaves, not an estimate to act on.</p>
<h2>What the model is for</h2>
<p>The project&rsquo;s cost-benefit Sheet answers what a stockpile is worth to one typical firm, on average. This model asks what a spreadsheet cannot: what happens to many different firms that share one respirator market through rare, random pandemics, and how incentives change what they decide to hold.</p>
<h2>The agents</h2>
<p>Each agent is a firm with a number of covered workers, a wage, the absence it can absorb before output falls, the value lost beyond that point, a smoke-prone region or not, routine respirator use or not, and its own sense of pandemic risk. When firms differ, these are drawn from the Sheet&rsquo;s Low and High ranges (triangular, peaking at Base) and firm size is lognormal.</p>
<h2>One year in the model</h2>
<ol>
<li><b>Stock expires and firms decide.</b> In fixed mode, firms replace expiring stock. In adaptive mode, firms without stock reconsider now and then, and firms with stock reconsider when it expires. They estimate each option with the Sheet&rsquo;s formulas, using their own traits, their perceived risk and what they last saw of the market, plus any incentive. They then choose in two steps (stockpile or not, then which type) with some noise and a preference for the status quo.</li>
<li><b>Holding costs.</b> Storage, inventory management, readiness programs, subscription fees and credits. The fit-testing and training program is a setting: <b>just in time</b> (the default; workers are evaluated, fit tested and trained when a pandemic starts), <b>annual</b> (every worker kept ready, which is the Sheet&rsquo;s base case as of December 16, 2026), or <b>none</b> (nothing is spent, and respirators protect less because they are not fit tested; sector firms with routine respirator use keep their own programs). With none, the employer gives up little in this model, because the willingness-to-work benefit follows assured supply rather than actual fit, while the lost protection shows up in illness, deaths and the societal result. OSHA requires fit testing wherever respirator use is required, and a medical evaluation even for voluntary EHMR use, so none is closest to a voluntary-use N95 posture.</li>
<li><b>Maybe a pandemic.</b> It lasts 120 working days in two waves. Each day, workers are ill, stay away for fear (less so when protection is assured) or are absent for other reasons, all following the waves. Firms use their stock; the rest go to one shared market whose supply ramps up over about five months, and the price rises with unmet demand. Protection lowers work-acquired infection. Output is lost for every absent worker-day, and more when absence passes what the firm absorbs.</li>
<li><b>Smoke season.</b> Smoke days vary by region and year. Firms with stock issue respirators to exposed workers.</li>
<li><b>After a pandemic.</b> Stock is replenished at normal prices, perceived risk jumps (more for firms that were disrupted) and then fades.</li>
</ol>
<h2>How outcomes are compared</h2>
<p>Every firm is also simulated as if it had held no stockpile, N95s or EHMRs all along, on the same random draws. The difference is a paired estimate of what each strategy is worth to that firm. Shadow strategies buy from the market as price-takers and do not change it; only firms&rsquo; actual choices do.</p>
<p>The employer view counts purchases, holding, event-time costs, lost output, disruption, comp claims, legal costs and incentive payments received. The societal view adds medical costs, deaths at the value per statistical life and onward cases, and drops transfers (comp claims, legal costs, credits, buybacks; subsidies count at their full cost).</p>
<h2>Examining one company</h2>
<p>The One company tab adds a company you describe (or any firm from the Single run map) to every simulated history. It faces the same pandemics, smoke seasons and respirator market as the other firms, buying from the market as a price-taker, but it takes no part in the market and draws from its own random numbers, so adding it changes nothing for anyone else. Results are shown per worker per year or as company totals per year. The same company is also run at other workforce sizes on matched random draws.</p>
<p>With the default inputs, workforce size barely changes the result per worker, because every cost and loss in the model grows with headcount; a larger company mainly sees larger totals. Size starts to matter in two cases, both set on the Parameters tab: a fixed yearly cost per company of running a stockpile (such as program administration or a minimum storage lease), and serving the largest buyers first in a shortage.</p>
<h2>The Sectors tab</h2>
<p>The Sectors tab builds its own population, separate from the other tabs, from CISA&rsquo;s 16 critical infrastructure sectors (Government Facilities is left out by default; Dams, Emergency Services and Water are flagged as largely public). Each included sector gets the same number of firms unless its relative weight is changed. Within a sector, firms share the sector&rsquo;s wage, on-site share, share of infection acquired at work, absence they can absorb, cost of a disrupted day, outdoor exposure and priority in a shortage; firm size, smoke region, routine respirator use and perceived risk still vary. Workers who can work from home are not covered, so firm size counts on-site workers only. Firms that use respirators routinely already run a respiratory protection program, so they pay no extra fit testing or training and can rotate stock.</p>
<p>Wages come from BLS Employer Costs for Employee Compensation for June 2026, using the nearest industry (state and local government for Emergency Services and Government Facilities; manufacturing stands in for Food and Agriculture, which BLS does not cover and which likely pays less). On-site shares are 1 minus the share of jobs that can be done at home in the nearest NAICS sector (Dingel and Neiman, 2020); Emergency Services is a judgment. Every other sector value is a placeholder for the interviews.</p>
<p>The rule for scarce respirators matters a great deal. With equal shares, sectors with high wages and costly disruptions (energy, nuclear, water, emergency services, communications) gain the most from their own stock. If priority sectors are served first, those sectors get most of what they need without stock, and the sectors served last (financial services, IT, communications at priority 2) gain the most. Incentives set on the Parameters tab apply only to sectors with &ldquo;Incentives&rdquo; checked, so they can be targeted. After a pandemic, firms learn the access their own priority tier actually had.</p>
<h2>Incentives modeled</h2>
<p>These follow the options in Pathway Policy&rsquo;s report <i>Stockpiling of Reusable Respirators: Incentives for Private Sector Stockpiling</i> (October 2025):</p>
<ul>
<li><b>Tax credits and grants</b>: government pays a share of stockpile purchases, for both types or EHMRs only.</li>
<li><b>Loans</b>: purchases financed at a low rate; counted as the equivalent subsidy.</li>
<li><b>Market guarantees</b>: government buys back stock that expires unused.</li>
<li><b>Insurance-model credits</b>: a yearly payment per covered worker, such as an insurance premium credit.</li>
<li><b>Worker protection standards, agency rules, state requirements</b>: a requirement for firms above a size, with partial compliance.</li>
<li><b>Liability protection</b>: firms with stock are shielded from legal costs for work-acquired cases (the expected legal cost is an input).</li>
<li><b>Subscription model</b>: a vendor holds and rotates N95s for an annual fee, the investment model the report describes.</li>
</ul>
<p>Critical infrastructure planning (CISA&rsquo;s IRPF) is a process rather than a payment, so it is not modeled directly; its effect would show up as higher perceived risk or partial compliance.</p>
<h2>How it compares with the Sheet</h2>
<p>With firms set to be alike and the market fixed, one simulated pandemic reproduces the Sheet&rsquo;s per-event cases averted (0.027 per worker for N95s), comp claims avoided and willingness to work within about 3%. Yearly holding costs match within about $0.50 per worker. The main difference is disruption: absence here rises and falls with each wave, so firms spend longer above their tolerance than the Sheet&rsquo;s flat 20-day peak implies, and the continuity benefit per event is about 2.3 times the Sheet&rsquo;s. The Parameters tab shows the Sheet&rsquo;s own result for the current inputs.</p>
<h2>Assumptions to calibrate with the Phase 2 interviews</h2>
<ul>
<li>How much absence operations absorb, and what a disrupted day costs.</li>
<li>Whether fear-driven absence tracks the waves, and how stated unwillingness turns into absence.</li>
<li>How firms weigh benefits when deciding (the default counts 25% of willingness and continuity benefits, which keeps adoption low without incentives), how they perceive risk and how fast urgency fades.</li>
<li>How much of the market reaches non-healthcare firms in the first months, and who gets served first.</li>
<li>Which firms use respirators routinely and could rotate stock.</li>
<li>The expected legal cost per work-acquired case, which the liability shield needs before it can be assessed (it is $0 now, so the shield has no effect).</li>
<li>Whether running a stockpile carries a fixed cost per company that does not grow with the workforce, which decides how much company size matters.</li>
<li>Whether a vendor-managed N95 subscription is realistic, and at what yearly fee.</li>
</ul>
<h2>Results with the default settings: a snapshot</h2>
<p><b>These figures were run on December 16, 2026 with the default inputs and do not update when you change settings.</b> For current values, rerun the Many runs, One company or Compare incentives tabs. Many inputs are still assumptions, so treat these as illustrations of how the model behaves, not estimates.</p>
<h3>Value of a stockpile to a firm</h3>
<p>Net benefit compared with holding no stockpile, in dollars per worker per year; 400 probability-weighted runs, one third of firms in each strategy, shared market:</p>
<div class="scroll"><table class="stack"><thead><tr><th></th><th>N95 stockpile</th><th>EHMR stockpile</th></tr></thead><tbody>
<tr><td>Employer</td><td>&minus;$0.61</td><td>+$9.92</td></tr>
<tr><td>Society</td><td>+$5.98</td><td>+$14.56</td></tr>
<tr><td>Firm histories where stockpiling paid off for the employer</td><td>28%</td><td>31%</td></tr>
</tbody></table></div>
<p>Only about three in ten firm histories come out ahead; the average is carried by the histories with a pandemic. A stockpile is also worth less when many other firms hold one: when 5% of firms hold each type, stockpiling is worth about +$57 (N95s) and +$67 (EHMRs) per worker per year to a firm, and when 45% hold each, about &minus;$29 and &minus;$18, because firms without stock can then buy what they need. A firm is not paid for the supply its stockpile leaves for others, which supports an incentive.</p>
<h3>Incentives</h3>
<p>Firms deciding each year; 300 probability-weighted histories. With no incentive, 33% of workers are covered on average. Intervals are about 95%.</p>
<div class="scroll"><table class="stack"><thead><tr><th>Incentive</th><th>Workers covered, average</th><th>Net benefit to society vs status quo</th><th>Public cost</th><th>Society&rsquo;s gain per public dollar</th></tr></thead><tbody>
<tr><td>Annual credit, $25 per worker</td><td>75%</td><td>+$37.54 &plusmn; $3.55</td><td>$17.16</td><td>2.2</td></tr>
<tr><td>Requirement for firms of 500+ workers</td><td>66%</td><td>+$36.54 &plusmn; $4.55</td><td>$0</td><td>&mdash;</td></tr>
<tr><td>N95 subscription at a 15% yearly fee</td><td>50%</td><td>+$20.64 &plusmn; $1.73</td><td>$0</td><td>&mdash;</td></tr>
<tr><td>Grant for 50% of purchases</td><td>50%</td><td>+$17.10 &plusmn; $1.63</td><td>$5.00</td><td>3.4</td></tr>
<tr><td>Grant for 50% of EHMR purchases only</td><td>48%</td><td>+$15.42 &plusmn; $1.56</td><td>$3.02</td><td>5.1</td></tr>
<tr><td>Buyback of expiring stock at 50%</td><td>42%</td><td>+$9.78 &plusmn; $1.47</td><td>$2.23</td><td>4.4</td></tr>
<tr><td>Loan at 1%</td><td>39%</td><td>+$6.08 &plusmn; $1.19</td><td>$1.21</td><td>5.0</td></tr>
</tbody></table></div>
<p>Money is per worker per year, present value. The liability shield was not run, because the expected legal cost is still $0.</p>
<h3>Company size</h3>
<p>With the default inputs, per-worker results for the same company at 20 to 10,000 workers differ by only a few dollars, within the simulation&rsquo;s noise. With a fixed cost of $2,000 a year per company, a 20-worker company loses about $90 per worker per year on either stockpile, while a 10,000-worker company is barely affected.</p>
<h2>Limits</h2>
<ul>
<li>Sector values other than wages and on-site shares are placeholders, and sectors do not yet affect one another (a power or water outage does not raise disruption elsewhere).</li>
<li>Workers within a firm are counted, not tracked one by one, and absent workers keep the same infection risk at work as the rest.</li>
<li>Firms do not hoard or resell during a pandemic, and a public stockpile release is not modeled (raise the supply settings to stand in for one).</li>
<li>A firm switching strategies does so only when its stock expires.</li>
<li>Results scale with the inputs, many of which are assumptions on the Parameters tab.</li>
</ul>
<h2>Running it outside the browser tab</h2>
<p>The whole model is one HTML file with no outside dependencies apart from an optional web font. Saved to a computer, it opens offline in any current browser. The engine is plain JavaScript and can also run under Node.js for batch runs.</p>`;

// ------------------------------------------------------------------ start
if (window.innerWidth < 700) $('#q-set').removeAttribute('open');
renderScen(); renderParams(); renderSheetCheck(); quickSync(); syncCompany(); renderSectTable(); incText(); showTab();
resetSim();
if (!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) play(); else { ui.sim.runToEnd(); renderSim(true); }
}
