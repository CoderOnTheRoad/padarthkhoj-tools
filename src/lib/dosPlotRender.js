// ─────────────────────────────────────────────────────────────────────────────
// DOS Plotter: one renderer for the screen, PNG/TIFF (canvas) and SVG/PDF (VectorContext).
//
// Everything is clipped to the plot box in data space (no ctx.clip), so vector output is exact.
// Normal orientation: energy → x, DOS → y. Rotated (style.rotate): energy → y (up), DOS → x.
// Style keys whose names start with x… belong to the energy axis and y… to the DOS axis, in both orientations.
// ─────────────────────────────────────────────────────────────────────────────
import { figureFontStack } from './figureStyle.js';
import { fillTex, measureTex, texLiteral } from './texText.js';

export const DASHES = { solid: [], dashed: [8, 5], dotted: [2, 4], dashdot: [9, 4, 2, 4] };
export const dashFor = name => DASHES[name] || [];
const fixed = (value, decimals) => { const d = Math.max(0, Math.min(8, Number(decimals) || 0)); const r = Number(value).toFixed(d); return Number(r) === 0 ? Number(0).toFixed(d) : r; };
/**
 * Decimals for the tick numbers of an axis: the decimals asked for, or more when those would give repeated or
 * misleading numbers (e.g. −1 … 0 in 10 steps with 0 decimals would read −1 −1 −1 … 0). Up to 6.
 */
export function tickDecimals(lo, hi, count, decimals) {
  const n = Math.max(1, Math.round(Number(count) || 1)), step = Math.abs(hi - lo) / n;
  let d = Math.max(0, Math.min(8, Math.round(Number(decimals) || 0)));
  if (!(step > 0) || !Number.isFinite(step)) return d;
  for (; d < 6; d += 1) {
    const vals = Array.from({ length: n + 1 }, (_, i) => lo + (hi - lo) * i / n), labels = vals.map(v => fixed(v, d));
    if (new Set(labels).size === labels.length && vals.every((v, i) => Math.abs(Number(labels[i]) - v) <= step * 0.02 + 1e-12)) break;
  }
  return d;
}
/** How far ticks of an axis stick out of the plot box (px): 0 for ticks pointing in. */
const tickOut = (style, key) => { const dir = style[`${key}TickDirection`], m = style[`${key}ShowMajorTicks`] === false ? 0 : Math.max(0, Number(style[`${key}MajorTickLength`]) || 0); return dir === 'in' ? 0 : dir === 'in-out' ? m / 2 : m; };
const num = (v, d) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? d : Number(v));

// ── clipping in data space ─────────────────────────────────────────────────
/** Visible runs of a polyline [[e, d], …] inside the box (Liang–Barsky per segment). */
export function clipPolyline(points, box) {
  const runs = []; let run = null;
  const finite = p => Number.isFinite(p[0]) && Number.isFinite(p[1]);
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1], b = points[i];
    if (!finite(a) || !finite(b)) { run = null; continue; }
    const seg = clipSegment(a, b, box);
    if (!seg) { run = null; continue; }
    if (!run || seg.entered) { run = [seg.a]; runs.push(run); }
    run.push(seg.b);
    if (seg.left) run = null;
  }
  return runs.filter(r => r.length > 1);
}
function clipSegment(a, b, box) {
  const dx = b[0] - a[0], dy = b[1] - a[1]; let t0 = 0, t1 = 1;
  const edges = [[-dx, a[0] - box.e0], [dx, box.e1 - a[0]], [-dy, a[1] - box.d0], [dy, box.d1 - a[1]]];
  for (const [p, q] of edges) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return { a: [a[0] + t0 * dx, a[1] + t0 * dy], b: [a[0] + t1 * dx, a[1] + t1 * dy], entered: t0 > 0, left: t1 < 1 };
}
/** A polygon clipped to the box (Sutherland–Hodgman). */
export function clipPolygon(points, box) {
  let out = points;
  const planes = [[p => p[0] >= box.e0, (a, b) => cut(a, b, 0, box.e0)], [p => p[0] <= box.e1, (a, b) => cut(a, b, 0, box.e1)], [p => p[1] >= box.d0, (a, b) => cut(a, b, 1, box.d0)], [p => p[1] <= box.d1, (a, b) => cut(a, b, 1, box.d1)]];
  for (const [inside, cross] of planes) {
    const input = out; out = []; if (!input.length) break;
    for (let i = 0; i < input.length; i += 1) {
      const cur = input[i], prev = input[(i + input.length - 1) % input.length];
      if (inside(cur)) { if (!inside(prev)) out.push(cross(prev, cur)); out.push(cur); } else if (inside(prev)) out.push(cross(prev, cur));
    }
  }
  return out;
}
function cut(a, b, k, v) { const t = (v - a[k]) / (b[k] - a[k]); return k === 0 ? [v, a[1] + t * (b[1] - a[1])] : [a[0] + t * (b[0] - a[0]), v]; }

/** Local maxima of a curve inside [from, to], highest first, at least minGap eV apart. */
export function findPeaks(energy, values, { from = -Infinity, to = Infinity, count = 3, minGap = 0.3 } = {}) {
  const cands = [];
  for (let i = 1; i < energy.length - 1; i += 1) {
    const e = energy[i]; if (e < from || e > to) continue;
    if (values[i] > 0 && values[i] >= values[i - 1] && values[i] > values[i + 1]) cands.push({ e, v: values[i] });
  }
  cands.sort((a, b) => b.v - a.v);
  const out = [];
  for (const c of cands) { if (out.length >= count) break; if (out.every(o => Math.abs(o.e - c.e) >= minGap)) out.push(c); }
  return out.sort((a, b) => a.e - b.e);
}

// ── layout ─────────────────────────────────────────────────────────────────
/**
 * Legend size; entries fill columns top to bottom; width estimated from the text (same in every output).
 * legendColumns 0 = automatic: as many columns as fit in fit.maxW (outside-bottom), otherwise more columns only when one column is taller than fit.maxH.
 */
export function legendLayout(entries, style, fit = {}) {
  const list = entries.slice(0, 48);
  const size = Number(style.legendTextSize) || 11, lineH = size + 5, chars = e => String(e.text).replace(/\\[a-zA-Z]+|[{}^_\\$]/g, '').length + (e.indent ? 2 : 0);
  const est = Math.max(4, ...list.map(chars)) * size * 0.56;
  const measured = fit.measure ? Math.max(0, ...list.map(e => fit.measure(e) + (e.indent ? 10 : 0))) : 0;
  const colW = 31 + Math.max(est, measured) + 16;
  let cols = Math.max(1, Math.min(4, Number(style.legendColumns) || 1));
  if (Number(style.legendColumns) === 0) {
    const n = list.length;
    if (style.legendPosition === 'outside-bottom' && fit.maxW) cols = Math.max(1, Math.min(4, n, Math.floor(fit.maxW / colW)));
    else if (fit.maxH) { cols = 1; while (cols < 4 && cols < n && Math.ceil(n / cols) * lineH + 6 > fit.maxH && (cols + 1) * colW <= (fit.maxW || Infinity)) cols += 1; }
    else cols = 1;
  }
  const rows = Math.max(1, Math.ceil(list.length / cols));
  return { list, cols, rows, lineH, colW, width: cols * colW, height: rows * lineH + 6 };
}

/** Space around the plot box for one panel. */
export function panelPads(width, height, style, { legend, cumulative, showTitle = true }) {
  const rot = Boolean(style.rotate), tick = Number(style.tickLabelSize) || 11, axisT = Number(style.axisTitleSize) || 13;
  const leftValues = rot ? true : !style.hideYValues;   // rotated: energy numbers on the left
  const bottomValues = rot ? !style.hideYValues : true;
  const left = (leftValues ? Math.max(34, tick * 4.2) : 10) + axisT + 14;
  const bottomBase = (bottomValues ? tick + 10 : 4) + axisT + 18;
  const pad = {
    l: left, r: (legend && style.legendPosition === 'outside-right' ? legend.width + 20 : 18) + (cumulative && !rot ? 64 : 0) + (style.mirrorTicks ? 4 : 0),
    t: showTitle && style.title !== false ? Math.max(30, Number(style.titleSize) * 2.1) : 14, b: bottomBase + (legend && style.legendPosition === 'outside-bottom' ? legend.height + 8 : 0),
  };
  return { pad, bottomBase, pw: Math.max(40, width - pad.l - pad.r), ph: Math.max(40, height - pad.t - pad.b) };
}

/** Energy and DOS ranges of a panel (automatic unless set in the style). */
export function panelRanges(style, prep, { showRaw = false, energyHint = null } = {}) {
  const ce = prep.curves.flatMap(c => [c.energy[0], c.energy.at(-1)]);
  const es = ce.length ? ce : energyHint || [-1, 1];
  let e0 = num(style.xMin, Math.min(...es)), e1 = num(style.xMax, Math.max(...es));
  const inWindow = (c, i) => c.energy[i] >= e0 && c.energy[i] <= e1;
  const ds = prep.curves.flatMap(c => (showRaw ? [...c.values, ...c.raw] : c.values).filter((_, i) => inWindow(c, i % c.values.length))).concat(prep.baselines || []);
  let d0 = num(style.yMin, Math.min(0, ...ds)), d1 = num(style.yMax, Math.max(0, ...ds));
  if (e0 === e1) e1 += 1; if (d0 === d1) d1 += 1;
  if (style.yMin === '' && style.yMax === '') { const p = (d1 - d0) * 0.08; d0 -= p; d1 += p; } else if (style.yMin === '') d0 -= (d1 - d0) * 0.08; else if (style.yMax === '') d1 += (d1 - d0) * 0.08;
  return { e0, e1, d0, d1 };
}

// ── drawing ────────────────────────────────────────────────────────────────
/**
 * Draw one panel. opts: { box?, title, prep, style, ranges?, preview, hoverKey, cumulative: [{energy, values}], decor: { energyTicks, energyLabel, dosLabel, title, letter }, analysis, legendEntries }
 * Returns geometry: plot box, ranges, maps and hit boxes (legend entries, legend frame, annotations).
 */
export function renderDosPanel(ctx, width, height, opts) {
  const { style, prep, preview = false, hoverKey = null, decor = {}, analysis = {} } = opts;
  const rot = Boolean(style.rotate), dark = style.background === 'dark', fg = dark ? '#e8eef5' : style.foreground || '#17202a', gridC = dark ? '#293746' : '#dce3e9';
  const family = figureFontStack(style.fontFamily), fontOf = (size, weight = style.fontWeight) => `${style.fontStyle} ${weight} ${size}px ${family}`;
  const cumOn = Boolean(opts.cumulative?.length) && !rot;
  const entries = (opts.legendEntries || prep.entries || []).filter(e => e.header || e.curve?.inLegend !== false);
  if (!entries.some(e => e.header)) entries.sort((a, b) => (a.curve?.z || 0) - (b.curve?.z || 0));
  const legend = style.showLegend && entries.length && decor.legend !== false ? legendLayout(entries, style, { maxW: (style.legendPosition === 'outside-right' ? 0.45 : 0.9) * width, maxH: 0.8 * height, measure: typeof ctx.measureText === 'function' ? e => { ctx.save(); ctx.font = fontOf(style.legendTextSize, e.header ? '700' : style.fontWeight); const w = measureTex(ctx, e.text); ctx.restore(); return w; } : null }) : null;
  let pad, pw, ph, bottomBase;
  if (opts.box) ({ pad, pw, ph, bottomBase } = opts.box);
  else ({ pad, pw, ph, bottomBase } = panelPads(width, height, style, { legend, cumulative: cumOn, showTitle: decor.title !== false }));
  const showRaw = analysis.showRawUnderlay && analysis.smoothing, spline = Boolean(analysis.splineLine);
  const R = opts.ranges || panelRanges(style, prep, { showRaw });
  const box = { e0: R.e0, e1: R.e1, d0: R.d0, d1: R.d1 };
  // axis titles sit a fixed distance (style.axisTitleGap, px) from the tick numbers, measured from the real labels
  const tickSize = Number(style.tickLabelSize) || 11, axisT = Number(style.axisTitleSize) || 13, titleGap = num(style.axisTitleGap, 6);
  const leftKey = rot ? 'x' : 'y', bottomKey = rot ? 'y' : 'x';
  const leftLabels = rot ? decor.energyTicks !== false : !style.hideYValues, bottomLabels = rot ? !style.hideYValues : decor.energyTicks !== false;
  let leftLabelW = 0;
  if (leftLabels && typeof ctx.measureText === 'function') {
    ctx.save(); ctx.font = fontOf(style.tickLabelSize);
    const lo = rot ? R.e0 : R.d0, hi = rot ? R.e1 : R.d1, n = Math.max(1, Number(style[`${leftKey}TickCount`]) || 1);
    const dl = tickDecimals(lo, hi, n, style[`${leftKey}Decimals`]);
    for (let i = 0; i <= n; i += 1) leftLabelW = Math.max(leftLabelW, ctx.measureText(fixed(lo + (hi - lo) * i / n, dl)).width);
    ctx.restore();
  } else if (leftLabels) leftLabelW = tickSize * 2.6;
  const leftReach = tickOut(style, leftKey) + (leftLabels ? 5 + leftLabelW : 0) + titleGap;                     // axis → title baseline
  const bottomReach = tickOut(style, bottomKey) + (bottomLabels ? 4 + tickSize * 1.22 : 0) + titleGap + axisT * 0.8;   // axis → title baseline
  if (!opts.box) {   // single panel: just enough room for numbers + title (+ a small margin)
    const needL = leftReach + axisT * 1.05 + 4, needB = bottomReach + axisT * 0.3 + 6;
    pad = { ...pad, l: needL, b: pad.b - bottomBase + needB }; bottomBase = needB;
    pw = Math.max(40, width - pad.l - pad.r); ph = Math.max(40, height - pad.t - pad.b);
  }
  const L = pad.l, T = pad.t, W = pw, H = ph;
  const P = rot ? (e, d) => [L + (d - R.d0) / (R.d1 - R.d0) * W, T + (R.e1 - e) / (R.e1 - R.e0) * H] : (e, d) => [L + (e - R.e0) / (R.e1 - R.e0) * W, T + (R.d1 - d) / (R.d1 - R.d0) * H];
  const mine = preview && hoverKey && prep.curves.some(c => c.key === hoverKey);
  const fade = key => (mine && key !== hoverKey ? 0.15 : 1);

  // grid
  const eTicks = Math.max(1, Number(style.xTickCount) || 1), dTicks = Math.max(1, Number(style.yTickCount) || 1);
  ctx.save(); ctx.lineWidth = 1; ctx.strokeStyle = gridC;
  if (style.grid) {
    for (let i = 0; i <= eTicks; i += 1) { const e = R.e0 + (R.e1 - R.e0) * i / eTicks; line(ctx, P(e, R.d0), P(e, R.d1)); }
    for (let i = 0; i <= dTicks; i += 1) { const d = R.d0 + (R.d1 - R.d0) * i / dTicks; line(ctx, P(R.e0, d), P(R.e1, d)); }
  }
  ctx.restore();

  // shaded regions (energy ranges)
  (style.regions || []).forEach(rg => {
    const a = Math.max(R.e0, Math.min(Number(rg.from), Number(rg.to))), b = Math.min(R.e1, Math.max(Number(rg.from), Number(rg.to))); if (!(b > a)) return;
    ctx.save(); ctx.fillStyle = rg.color || '#999999'; ctx.globalAlpha = num(rg.opacity, 0.15); polygon(ctx, [P(a, R.d0), P(b, R.d0), P(b, R.d1), P(a, R.d1)]); ctx.fill(); ctx.restore();
    if (rg.label) { ctx.save(); ctx.fillStyle = fg; ctx.font = fontOf(style.tickLabelSize); ctx.textAlign = 'center'; const [x, y] = P((a + b) / 2, R.d1); fillTex(ctx, rg.label, rot ? L + W - 4 - 20 : x, rot ? y + 14 : T + Number(style.tickLabelSize) + 3); ctx.restore(); }
  });

  // integration window band
  if (analysis.intEnabled) {
    const a = Math.max(R.e0, analysis.intMin), b = Math.min(R.e1, analysis.intMax);
    if (b > a) { const band = dark ? '#9fb0c2' : '#5d6b7a'; ctx.save(); ctx.fillStyle = band; ctx.globalAlpha = 0.07; polygon(ctx, [P(a, R.d0), P(b, R.d0), P(b, R.d1), P(a, R.d1)]); ctx.fill(); ctx.globalAlpha = 0.9; ctx.strokeStyle = band; ctx.setLineDash([4, 3]); [analysis.intMin, analysis.intMax].filter(e => e >= R.e0 && e <= R.e1).forEach(e => line(ctx, P(e, R.d0), P(e, R.d1))); ctx.restore(); }
  }

  const curves = [...prep.curves].sort((a, b) => (a.z || 0) - (b.z || 0));
  // fills
  curves.forEach(c => {
    const alpha = fade(c.key);
    if (c.diffFill) {
      [['pos', v => Math.max(0, v)], ['neg', v => Math.min(0, v)]].forEach(([k, f]) => fillArea(ctx, c.energy, c.values.map(f), 0, box, P, c.diffFill[k], 0.35 * alpha));
      return;
    }
    if (c.fill?.enabled) {
      const lo = c.fill.rangeEnabled && c.fill.xMin !== '' ? Number(c.fill.xMin) : -Infinity, hi = c.fill.rangeEnabled && c.fill.xMax !== '' ? Number(c.fill.xMax) : Infinity;
      fillArea(ctx, c.energy, c.values, c.baseline || 0, box, P, c.fill.color, c.fill.opacity * alpha, lo, hi);
    }
    if (analysis.intEnabled && c.shade) fillArea(ctx, c.energy, c.values, c.baseline || 0, box, P, c.color, 0.22 * alpha, analysis.intMin, analysis.intMax);
  });
  if (showRaw) curves.forEach(c => { ctx.save(); ctx.strokeStyle = c.color; ctx.globalAlpha = 0.3 * fade(c.key) * (c.opacity ?? 1); ctx.lineWidth = Math.max(0.75, (c.width || Number(style.lineWidth)) / 2); strokeCurve(ctx, c.energy, c.raw, box, P, false); ctx.restore(); });

  // zero line, Fermi line, reference lines, stacked baselines
  if (style.showZeroLine && R.d0 < 0 && R.d1 > 0) { ctx.save(); ctx.strokeStyle = fg; ctx.globalAlpha = 0.65; ctx.lineWidth = 1; line(ctx, P(R.e0, 0), P(R.e1, 0)); ctx.restore(); }
  (prep.baselines || []).forEach(b => { if (b < R.d0 || b > R.d1) return; ctx.save(); ctx.strokeStyle = fg; ctx.globalAlpha = 0.35; ctx.lineWidth = 0.75; line(ctx, P(R.e0, b), P(R.e1, b)); ctx.restore(); });
  const refLines = [];
  if (style.showFermiLine) refLines.push({ axis: 'E', value: num(style.fermiPos, 0), color: style.fermiColor || '#e69f00', width: num(style.fermiWidth, 1), dash: style.fermiDash || 'dashed', label: style.fermiLabel || '' });
  (style.refLines || []).forEach(l => refLines.push(l));
  refLines.forEach(l => {
    const v = Number(l.value); const isE = l.axis !== 'D';
    if (isE ? v < R.e0 || v > R.e1 : v < R.d0 || v > R.d1) return;
    const a = isE ? P(v, R.d0) : P(R.e0, v), b = isE ? P(v, R.d1) : P(R.e1, v);
    ctx.save(); ctx.strokeStyle = l.color || fg; ctx.lineWidth = num(l.width, 1); ctx.setLineDash(dashFor(l.dash || 'dashed')); line(ctx, a, b); ctx.restore();
    if (l.label) { ctx.save(); ctx.fillStyle = l.color || fg; ctx.font = fontOf(style.tickLabelSize); ctx.textAlign = isE && !rot ? 'center' : 'right'; const at = b; fillTex(ctx, l.label, isE && !rot ? at[0] : at[0] - 3, isE && !rot ? at[1] - 4 : at[1] - 4); ctx.restore(); }
  });

  // curves (hovered one last)
  const drawC = c => { ctx.save(); ctx.globalAlpha = fade(c.key) * (c.opacity ?? 1); ctx.strokeStyle = c.color; ctx.lineWidth = (c.width || Number(style.lineWidth)) * (preview && hoverKey === c.key ? 1.4 : 1); ctx.setLineDash(dashFor(c.lineStyle)); strokeCurve(ctx, c.energy, c.values, box, P, spline); ctx.restore(); };
  curves.forEach(c => { if (!(preview && hoverKey === c.key)) drawC(c); }); if (preview && hoverKey) curves.filter(c => c.key === hoverKey).forEach(drawC);

  // cumulative ∫DOS (normal orientation only)
  let cumMax = 1;
  if (cumOn) {
    cumMax = Math.max(0, ...opts.cumulative.flatMap(c => c.values)) * 1.05 || 1;
    const cbox = { e0: R.e0, e1: R.e1, d0: 0, d1: cumMax }, CP = (e, v) => [L + (e - R.e0) / (R.e1 - R.e0) * W, T + H - v / cumMax * H];
    ctx.save(); ctx.strokeStyle = fg; ctx.lineWidth = 1.5; ctx.setLineDash([2, 3]); opts.cumulative.forEach(c => strokeCurve(ctx, c.energy, c.values, cbox, CP, false)); ctx.restore();
  }

  // peak labels
  if (style.peaks?.enabled) {
    const src = prep.curves.filter(c => !c.synthetic && c.key !== 'diff');
    const pick = style.peaks.source === 'all' ? src : [src.find(c => c.isTotal && !/_down$/i.test(c.name)) || src[0]].filter(Boolean);
    ctx.save(); ctx.font = fontOf(Math.max(7, Number(style.tickLabelSize) - 1)); ctx.fillStyle = fg; ctx.textAlign = rot ? 'left' : 'center';
    pick.forEach(c => findPeaks(c.energy, c.values.map(v => v - (c.baseline || 0)), { from: num(style.peaks.from, R.e0), to: num(style.peaks.to, R.e1), count: Math.max(1, Math.min(12, num(style.peaks.count, 3))), minGap: num(style.peaks.minGap, 0.3) })
      .forEach(p => { const v = p.v + (c.baseline || 0); if (v > R.d1 || p.e < R.e0 || p.e > R.e1) return; const [x, y] = P(p.e, v); ctx.fillText(fixed(p.e, 2), rot ? x + 4 : x, rot ? y + 4 : y - 5); }));
    ctx.restore();
  }

  // inset (a zoomed energy window in a corner)
  let insetHit = null;
  if (style.inset?.enabled && !opts.noInset) insetHit = drawInset(ctx, { style, prep, P, R, L, T, W, H, fg, fontOf, spline });

  // frame and axes
  const axisW = num(style.axisWidth, 1), frame = style.frame || 'box';
  ctx.save(); ctx.strokeStyle = fg; ctx.lineWidth = axisW;
  if (frame === 'box') ctx.strokeRect(L, T, W, H);
  else if (frame === 'axes') { line(ctx, [L, T], [L, T + H]); line(ctx, [L, T + H], [L + W, T + H]); }
  ctx.restore();
  drawTicks(ctx, { style, R, P, L, T, W, H, fg, fontOf, rot, decor, mirror: Boolean(style.mirrorTicks) });
  if (cumOn) drawCumAxis(ctx, { L, T, W, H, fg, font: fontOf(style.tickLabelSize), max: cumMax });

  // titles
  ctx.save(); ctx.fillStyle = fg; ctx.textAlign = 'center';
  if (decor.title !== false && opts.title) { ctx.font = fontOf(style.titleSize, '600'); fillTex(ctx, opts.title, L + W / 2, Number(style.titleSize) + 5); }
  ctx.font = fontOf(style.axisTitleSize);
  const eLabel = style.xLabel, dLabel = style.yLabel, bottomY = T + H + bottomReach, leftX = Math.max(axisT * 0.85, L - leftReach - axisT * 0.25);
  const leftTitle = text => { ctx.save(); ctx.translate(leftX, T + H / 2); ctx.rotate(-Math.PI / 2); fillTex(ctx, text, 0, 0); ctx.restore(); };
  if (rot) {
    if (decor.dosLabel !== false) fillTex(ctx, dLabel, L + W / 2, bottomY);
    if (decor.energyLabel !== false) leftTitle(eLabel);
  } else {
    if (decor.energyLabel !== false) fillTex(ctx, eLabel, L + W / 2, bottomY);
    if (decor.dosLabel !== false) leftTitle(dLabel);
  }
  if (decor.letter) { ctx.textAlign = 'left'; ctx.font = fontOf(Number(style.axisTitleSize) || 13, '700'); ctx.fillText(decor.letter, L + 6, T + (Number(style.axisTitleSize) || 13) + 3); }
  ctx.restore();

  // annotations: text with optional arrow (data coordinates)
  const annotationHits = [];
  // texts stay where they were put on the plot when the axis ranges change (style.pinTexts, default on): the place is
  // kept as fractions of the plot box (px, py) and taken again from (e, d) whenever those change (drag, typed values)
  const pinned = a => a.pin === 'plot' || (a.pin !== 'data' && style.pinTexts !== false);
  const pinPoint = (a, eKey, dKey, xKey, yKey, atKey) => {
    const e = Number(a[eKey]), d = Number(a[dKey]), at = a[atKey];
    if (!at || at.e !== e || at.d !== d || !Number.isFinite(Number(a[xKey])) || !Number.isFinite(Number(a[yKey]))) {
      const [px, py] = P(e, d); a[xKey] = +((px - L) / W).toFixed(5); a[yKey] = +((py - T) / H).toFixed(5); a[atKey] = { e, d };
    }
    const x = L + Number(a[xKey]) * W, y = T + Number(a[yKey]) * H;
    // keep (e, d) in step with where the text now is, so dragging and the Marks tab use the shown place
    const e2 = +(rot ? R.e1 - (y - T) / H * (R.e1 - R.e0) : R.e0 + (x - L) / W * (R.e1 - R.e0)).toFixed(4), d2 = +(rot ? R.d0 + (x - L) / W * (R.d1 - R.d0) : R.d1 - (y - T) / H * (R.d1 - R.d0)).toFixed(4);
    if (Number.isFinite(e2) && Number.isFinite(d2)) { a[eKey] = e2; a[dKey] = d2; a[atKey] = { e: e2, d: d2 }; }
    return [x, y];
  };
  (style.annotations || []).forEach((a, i) => {
    const pin = pinned(a), [x, y] = pin ? pinPoint(a, 'e', 'd', 'px', 'py', 'pinAt') : P(Number(a.e), Number(a.d)); const size = num(a.size, Number(style.legendTextSize) || 11);
    ctx.save(); ctx.font = fontOf(size); ctx.fillStyle = a.color || fg; ctx.strokeStyle = a.color || fg; const left = a.align === 'left'; ctx.textAlign = left ? 'left' : 'center';
    // angle in degrees, counter-clockwise (90 = reads upwards); turns about the text's anchor point
    const deg = Number(a.angle) || 0, rad = -deg * Math.PI / 180;
    const w = typeof ctx.measureText === 'function' ? measureTex(ctx, a.text || '') : String(a.text || '').length * size * 0.55;
    const box = { x: (left ? x : x - w / 2) - 3, y: y - size, w: w + 6, h: size * 1.35 };
    if (deg) {   // the turned text's outline, as an upright box
      const c = Math.cos(rad), s = Math.sin(rad), pts = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map(([px, py]) => [x + (px - x) * c - (py - y) * s, y + (px - x) * s + (py - y) * c]);
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]); Object.assign(box, { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
    }
    const anchors = textBoxAnchors(box);
    let tip = null, start = null;
    if (a.arrow) {
      tip = P(Number(a.ae), Number(a.ad));
      // the start: a free point, or the text-box point nearest to the tip (corners and side middles, 2 px out)
      start = a.startFree && Number.isFinite(Number(a.se)) && Number.isFinite(Number(a.sd)) ? (pin ? pinPoint(a, 'se', 'sd', 'spx', 'spy', 'startAt') : P(Number(a.se), Number(a.sd))) : nearestAnchor(anchors, tip, box);
      arrow(ctx, start, tip, num(a.width, 1), { head: a.head || 'filled', headSize: num(a.headSize, 1) });
    }
    if (deg) { ctx.translate(x, y); ctx.rotate(rad); fillTex(ctx, a.text || '', 0, 0); } else fillTex(ctx, a.text || '', x, y);
    ctx.restore();
    annotationHits.push({ i, ...box, tip, start, anchors, outside: box.x + box.w < 0 || box.y + box.h < 0 || box.x > width || box.y > height || box.x < -box.w * 0.5 || box.y < -box.h * 0.3 || box.x + box.w * 0.5 > width || box.y + box.h * 0.7 > height });
  });

  // legend
  const legendHits = []; let legendFrame = null;
  if (legend) {
    const placed = placeLegend(legend, style, { L, T, W, H }, bottomBase ?? 50, cumOn); legendFrame = placed.frame;
    if (style.legendFrame) { ctx.save(); ctx.fillStyle = dark ? '#08111b' : '#ffffff'; ctx.globalAlpha = 0.88; ctx.fillRect(legendFrame.x, legendFrame.y, legendFrame.w, legendFrame.h); ctx.globalAlpha = 0.6; ctx.strokeStyle = fg; ctx.lineWidth = 0.75; ctx.strokeRect(legendFrame.x, legendFrame.y, legendFrame.w, legendFrame.h); ctx.restore(); }
    ctx.save(); ctx.textAlign = 'left';
    placed.items.forEach(({ entry, x, y }) => {
      if (entry.header) { ctx.font = fontOf(style.legendTextSize, '700'); ctx.fillStyle = fg; fillTex(ctx, entry.text, x, y + 3); return; }
      const c = entry.curve; ctx.globalAlpha = fade(c.key); ctx.font = fontOf(style.legendTextSize);
      ctx.strokeStyle = c.color; ctx.lineWidth = Math.min(3, c.width || 2); ctx.setLineDash(dashFor(c.lineStyle)); line(ctx, [x, y], [x + 25, y]); ctx.setLineDash([]); ctx.fillStyle = fg; fillTex(ctx, entry.text, x + 31, y + 3); ctx.globalAlpha = 1;
      legendHits.push({ key: c.key, x, y: y - legend.lineH / 2, w: legend.colW - 10, h: legend.lineH, full: entry.full || c.legendFull || c.legendPlain || '' });
    });
    ctx.restore();
  }

  return { left: L, top: T, right: L + W, bottom: T + H, pw: W, ph: H, ranges: R, rot, P, xMin: R.e0, xMax: R.e1, legendHits, legendFrame, annotationHits, insetHit, curves: prep.curves };
}

function line(ctx, a, b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
function polygon(ctx, pts) { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); }
function arrow(ctx, from, to, width = 1, { head = 'filled', headSize = 1 } = {}) {
  const a = Math.atan2(to[1] - from[1], to[0] - from[0]), s = (6 + width * 2) * Math.max(0.2, headSize);
  ctx.lineWidth = width;
  // a filled head covers the line's end; stop the line a little short so its square end does not poke out
  const back = head === 'filled' ? Math.min(s * 0.6, Math.hypot(to[0] - from[0], to[1] - from[1])) : 0;
  line(ctx, from, [to[0] - back * Math.cos(a), to[1] - back * Math.sin(a)]);
  if (head === 'none') return;
  ctx.beginPath(); ctx.moveTo(to[0] - s * Math.cos(a - 0.4), to[1] - s * Math.sin(a - 0.4)); ctx.lineTo(to[0], to[1]); ctx.lineTo(to[0] - s * Math.cos(a + 0.4), to[1] - s * Math.sin(a + 0.4));
  if (head === 'open') { ctx.lineJoin = 'miter'; ctx.stroke(); } else { ctx.closePath(); ctx.fill(); }
}

/** The 8 points of a text box where an arrow can start (corners and side middles), 2 px outside. */
export function textBoxAnchors(b) {
  const x0 = b.x - 2, y0 = b.y - 2, x1 = b.x + b.w + 2, y1 = b.y + b.h + 2, xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
  return [[x0, y0], [xm, y0], [x1, y0], [x1, ym], [x1, y1], [xm, y1], [x0, y1], [x0, ym]];
}
/** The anchor an attached arrow starts from: the one nearest to the tip (side middles win small ties, as they look tidier). */
export function nearestAnchor(anchors, tip) {
  let best = anchors[0], bd = Infinity;
  anchors.forEach((p, k) => { const d = Math.hypot(p[0] - tip[0], p[1] - tip[1]) - (k % 2 ? 3 : 0); if (d < bd) { bd = d; best = p; } });
  return best;
}

/** Stroke a curve clipped to the box; spline runs use monotone cubic segments (control points mapped by P). */
export function strokeCurve(ctx, energy, values, box, P, spline = false) {
  const pts = energy.map((e, i) => [e, values[i]]);
  for (const run of clipPolyline(pts, box)) {
    ctx.beginPath();
    const [x0, y0] = P(run[0][0], run[0][1]); ctx.moveTo(x0, y0);
    if (!spline || run.length < 3) { for (let i = 1; i < run.length; i += 1) { const [x, y] = P(run[i][0], run[i][1]); ctx.lineTo(x, y); } }
    else {
      const ex = run.map(p => p[0]), dy = run.map(p => p[1]), m = monotone(ex, dy);
      for (let i = 0; i < run.length - 1; i += 1) {
        const h = (ex[i + 1] - ex[i]) / 3;
        const c1 = P(ex[i] + h, dy[i] + m[i] * h), c2 = P(ex[i + 1] - h, dy[i + 1] - m[i + 1] * h), end = P(ex[i + 1], dy[i + 1]);
        ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], end[0], end[1]);
      }
    }
    ctx.stroke();
  }
}
function monotone(x, y) {
  const n = x.length, d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i += 1) d.push((y[i + 1] - y[i]) / ((x[i + 1] - x[i]) || 1));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i += 1) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
  return m;
}

/** Fill between a curve and its baseline inside [lo, hi], clipped to the box. */
function fillArea(ctx, energy, values, base, box, P, color, alpha, lo = -Infinity, hi = Infinity) {
  const pts = [];
  for (let i = 0; i < energy.length; i += 1) if (energy[i] >= lo && energy[i] <= hi) pts.push([energy[i], values[i]]);
  if (pts.length < 2) return;
  const poly = clipPolygon([[pts[0][0], base], ...pts, [pts.at(-1)[0], base]], box);
  if (poly.length < 3) return;
  ctx.save(); ctx.fillStyle = color; ctx.globalAlpha = alpha; polygon(ctx, poly.map(p => P(p[0], p[1]))); ctx.fill(); ctx.restore();
}

function drawTicks(ctx, { style, R, P, fg, fontOf, rot, decor, mirror }) {
  const offs = (len, dir) => (dir === 'in' ? [-len, 0] : dir === 'in-out' ? [-len / 2, len / 2] : [0, len]);
  const axes = [
    { q: 'E', key: 'x', count: Math.max(1, Number(style.xTickCount) || 1), minor: Math.max(0, Number(style.xMinorTickCount) || 0), lo: R.e0, hi: R.e1, labels: decor.energyTicks !== false },
    { q: 'D', key: 'y', count: Math.max(1, Number(style.yTickCount) || 1), minor: Math.max(0, Number(style.yMinorTickCount) || 0), lo: R.d0, hi: R.d1, labels: !style.hideYValues, skipLast: Boolean(decor.skipLastDosTick) },
  ];
  ctx.save(); ctx.strokeStyle = fg; ctx.fillStyle = fg; ctx.font = fontOf(style.tickLabelSize);
  for (const ax of axes) {
    // which side: normal → E bottom, D left; rotated → E left, D bottom
    const onBottom = (ax.q === 'E') !== rot;
    const pos = v => (ax.q === 'E' ? P(v, R.d0) : P(R.e0, v));
    const far = v => (ax.q === 'E' ? P(v, R.d1) : P(R.e1, v));
    const dir = style[`${ax.key}TickDirection`], major = Number(style[`${ax.key}MajorTickLength`]), minorL = Number(style[`${ax.key}MinorTickLength`]);
    const tick = (p, len, farSide) => {
      const [a, b] = offs(len, dir), s = farSide ? -1 : 1;
      if (onBottom) line(ctx, [p[0], p[1] + s * a], [p[0], p[1] + s * b]); else line(ctx, [p[0] - s * a, p[1]], [p[0] - s * b, p[1]]);
    };
    ctx.lineWidth = Number(style[`${ax.key}TickWidth`]) || 1;
    const decimals = tickDecimals(ax.lo, ax.hi, ax.count, style[`${ax.key}Decimals`]);
    for (let i = 0; i <= ax.count; i += 1) {
      const v = ax.lo + (ax.hi - ax.lo) * i / ax.count, p = pos(v);
      if (style[`${ax.key}ShowMajorTicks`]) { tick(p, major, false); if (mirror) tick(far(v), major, true); }
      if (style[`${ax.key}ShowMinorTicks`] && i < ax.count) for (let k = 1; k <= ax.minor; k += 1) { const vm = v + (ax.hi - ax.lo) / ax.count * k / (ax.minor + 1); tick(pos(vm), minorL, false); if (mirror) tick(far(vm), minorL, true); }
      if (ax.labels && !(ax.skipLast && i === ax.count)) {
        const text = fixed(v, decimals);
        const out = tickOut(style, ax.key);
        if (onBottom) { ctx.textAlign = 'center'; ctx.fillText(text, p[0], p[1] + out + Number(style.tickLabelSize) + 4); }
        else { ctx.textAlign = 'right'; ctx.fillText(text, p[0] - out - 5, p[1] + Number(style.tickLabelSize) * 0.35); }
      }
    }
  }
  ctx.restore();
}

function drawCumAxis(ctx, { L, T, W, H, fg, font, max }) {
  const right = L + W; ctx.save(); ctx.strokeStyle = fg; ctx.fillStyle = fg; ctx.lineWidth = 1; ctx.font = font; ctx.textAlign = 'left';
  line(ctx, [right, T], [right, T + H]);
  for (let i = 0; i <= 5; i += 1) { const y = T + H - H * i / 5, v = max * i / 5; line(ctx, [right, y], [right + 5, y]); ctx.fillText(Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3), right + 8, y + 4); }
  ctx.translate(right + 50, T + H / 2); ctx.rotate(Math.PI / 2); ctx.textAlign = 'center'; fillTex(ctx, '∫DOS dE (states)', 0, 0); ctx.restore();
}

function placeLegend(leg, style, { L, T, W, H }, bottomBase, cumOn) {
  const pos = style.legendPosition;
  let x = L + W - leg.width - 6, y = T + 8;
  if (pos === 'top-left' || pos === 'bottom-left') x = L + 10;
  if (pos === 'bottom-left' || pos === 'bottom-right') y = T + H - leg.height - 2;
  if (pos === 'outside-right') { x = L + W + (cumOn ? 64 : 0) + 12; y = T + 4; }
  if (pos === 'outside-bottom') { x = L + Math.max(0, (W - leg.width) / 2); y = T + H + bottomBase + 2; }
  if (pos === 'custom') { x = L + W * Math.max(-20, Math.min(120, Number(style.legendX))) / 100; y = T + H * Math.max(-20, Math.min(120, Number(style.legendY))) / 100; }
  return {
    frame: { x: x - 6, y: y - 3, w: leg.width + 4, h: leg.height },
    items: leg.list.map((entry, i) => ({ entry, x: x + Math.floor(i / leg.rows) * leg.colW + (entry.indent ? 10 : 0), y: y + (i % leg.rows) * leg.lineH + leg.lineH * 0.6 })),
  };
}

/** The inset: a small panel in a corner showing [inset.xMin, inset.xMax] with automatic DOS range; its window is marked on the main plot. */
function drawInset(ctx, { style, prep, P, R, L, T, W, H, fg, fontOf, spline }) {
  const ins = style.inset, rot = Boolean(style.rotate), size = Math.max(0.2, Math.min(0.6, num(ins.size, 0.38)));
  const e0 = Math.min(num(ins.xMin, -1), num(ins.xMax, 1)), e1 = Math.max(num(ins.xMin, -1), num(ins.xMax, 1)); if (!(e1 > e0)) return null;
  const vals = prep.curves.flatMap(c => c.values.filter((_, i) => c.energy[i] >= e0 && c.energy[i] <= e1));
  if (!vals.length) return null;
  let d0 = Math.min(0, ...vals), d1 = Math.max(0, ...vals); const p = (d1 - d0) * 0.08 || 1; d0 -= p; d1 += p;
  const w = W * size, h = H * size, m = 10, corner = ins.corner || 'top-left';
  const x = corner.includes('right') ? L + W - w - m : L + m + 30, y = corner.includes('bottom') ? T + H - h - m - 14 : T + m;
  // mark the window on the main plot
  ctx.save(); ctx.strokeStyle = fg; ctx.globalAlpha = 0.6; ctx.setLineDash([3, 3]); ctx.lineWidth = 0.75;
  const a = P(Math.max(e0, R.e0), Math.max(d0, R.d0)), b = P(Math.min(e1, R.e1), Math.min(d1, R.d1));
  ctx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); ctx.restore();
  // inset box
  const dark = style.background === 'dark';
  ctx.save(); ctx.fillStyle = dark ? '#08111b' : '#ffffff'; ctx.fillRect(x, y, w, h); ctx.strokeStyle = fg; ctx.lineWidth = 1; ctx.strokeRect(x, y, w, h); ctx.restore();
  const IP = rot ? (e, d) => [x + (d - d0) / (d1 - d0) * w, y + (e1 - e) / (e1 - e0) * h] : (e, d) => [x + (e - e0) / (e1 - e0) * w, y + (d1 - d) / (d1 - d0) * h];
  const ibox = { e0, e1, d0, d1 };
  [...prep.curves].sort((A, B) => (A.z || 0) - (B.z || 0)).forEach(c => { ctx.save(); ctx.strokeStyle = c.color; ctx.globalAlpha = c.opacity ?? 1; ctx.lineWidth = Math.max(0.75, (c.width || Number(style.lineWidth)) * 0.75); ctx.setLineDash(dashFor(c.lineStyle)); strokeCurve(ctx, c.energy, c.values, ibox, IP, spline); ctx.restore(); });
  if (style.showFermiLine) { const v = num(style.fermiPos, 0); if (v >= e0 && v <= e1) { ctx.save(); ctx.strokeStyle = style.fermiColor || '#e69f00'; ctx.setLineDash([4, 3]); line(ctx, IP(v, d0), IP(v, d1)); ctx.restore(); } }
  ctx.save(); ctx.fillStyle = fg; ctx.font = fontOf(Math.max(7, Number(style.tickLabelSize) - 2)); ctx.textAlign = 'center';
  [e0, (e0 + e1) / 2, e1].forEach(e => { const [px, py] = IP(e, d0); if (rot) { ctx.textAlign = 'right'; ctx.fillText(fixed(e, 2), x - 3, py + 3); } else ctx.fillText(fixed(e, 2), px, y + h + 10); });
  ctx.restore();
  return { x, y, w, h };
}

/** Text for the legend of a dataset name (kept literal: underscores are not subscripts). */
export const literal = texLiteral;
