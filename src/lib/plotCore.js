// ─────────────────────────────────────────────────────────────────────────────
// Data Plotter core: axis ticks, rich-text labels, column formulas and the figure
// renderer. The renderer draws with the CanvasRenderingContext2D API in points, so
// the same code paints the screen, PNG/TIFF (scaled) and vector SVG/PDF (through
// VectorContext). It returns hit regions, so a click on the figure can open the
// settings of the axis, series or legend under the mouse.
// ─────────────────────────────────────────────────────────────────────────────

import { levels as catLevels } from './dataTransform.js';
import { drawSchematic } from './plotSchematic.js';
import { TEX_SYMBOLS, drawTex, setTexShortScripts, texHtml, texLayout, texLines, texLiteral, texRuns, texShortScripts } from './texText.js';
import { fillBand, bandColour, parseBandOverrides } from './plotBands.js';
import { letterIndex } from './dataImport.js';

// ── ticks ────────────────────────────────────────────────────────────────────

/** A "nice" step (1, 2, 2.5 or 5 × 10ⁿ) giving about `target` intervals over span. */
export function niceStep(span, target = 5) {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const raw = span / Math.max(1, target), p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/** Major tick values between lo and hi (inclusive, with a small tolerance). */
export function linearTicks(lo, hi, step) {
  const out = [], eps = step * 1e-9;
  for (let v = Math.ceil((lo - eps) / step) * step; v <= hi + eps; v += step) out.push(Math.abs(v) < eps ? 0 : +v.toPrecision(12));
  return out;
}

/** Decades (and 2…9 minor ticks) of a log axis. */
export function logTicks(lo, hi) {
  const a = Math.floor(Math.log10(lo)), b = Math.ceil(Math.log10(hi)), major = [], minor = [];
  for (let e = a; e <= b; e++) { const d = 10 ** e; if (d >= lo * 0.999 && d <= hi * 1.001) major.push(d); for (let k = 2; k <= 9; k++) { const v = k * d; if (v > lo && v < hi) minor.push(v); } }
  return { major, minor };
}

/**
 * The axis range and ticks. auto: round out to nice ticks; fixed min/max are kept as given.
 * Returns { lo, hi, ticks, minor, step }.
 */
export function axisLayout({ dataMin, dataMax, min = null, max = null, scale = 'linear', step = null, target = 5, minorCount = 1, tight = false } = {}) {
  if (tight && scale !== 'log' && Number.isFinite(dataMin) && Number.isFinite(dataMax) && dataMax > dataMin) { min = Number.isFinite(min) ? min : dataMin; max = Number.isFinite(max) ? max : dataMax; }
  const fixedLo = Number.isFinite(min), fixedHi = Number.isFinite(max);
  if (scale === 'log') {
    let lo = fixedLo && min > 0 ? min : dataMin > 0 ? dataMin : 1, hi = fixedHi && max > 0 ? max : dataMax > 0 ? dataMax : 10;
    if (!fixedLo) lo = 10 ** Math.floor(Math.log10(lo) + 1e-9);
    if (!fixedHi) hi = 10 ** Math.ceil(Math.log10(hi) - 1e-9);
    if (hi <= lo) hi = lo * 10;
    const t = logTicks(lo, hi);
    return { lo, hi, ticks: t.major, minor: t.minor, step: null };
  }
  let lo = fixedLo ? min : dataMin, hi = fixedHi ? max : dataMax;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
  if (hi === lo) { const d = Math.abs(lo) * 0.1 || 1; lo -= d; hi += d; }
  if (hi < lo) [lo, hi] = [hi, lo];
  let s = Number(step) > 0 ? Number(step) : niceStep(hi - lo, target);
  if (!(Number(step) > 0) && !(fixedLo && fixedHi)) {
    // of the nice steps near the target, the one that wastes the least room around the data (Origin-like)
    const span = hi - lo, cands = [...new Set([target - 1, target, target + 1, target + 2].map(t => niceStep(span, Math.max(2, t))))];
    const score = st => { const a = fixedLo ? lo : Math.floor(lo / st + 1e-9) * st, b = fixedHi ? hi : Math.ceil(hi / st - 1e-9) * st, n = Math.round((b - a) / st); return (b - a) / span + 0.04 * Math.abs(n - target) + (n < 3 || n > 10 ? 1 : 0); };
    s = cands.reduce((best, st) => (score(st) < score(best) - 1e-9 ? st : best), cands[0]);
  }
  if (!fixedLo) lo = Math.floor(lo / s + 1e-9) * s;
  if (!fixedHi) hi = Math.ceil(hi / s - 1e-9) * s;
  const ticks = linearTicks(lo, hi, s);
  const minor = [];
  if (minorCount > 0) { const ms = s / (minorCount + 1); for (let v = Math.ceil(lo / ms - 1e-9) * ms; v <= hi + ms * 1e-9; v += ms) { if (!ticks.some(t => Math.abs(t - v) < ms * 1e-6)) minor.push(+v.toPrecision(12)); } }
  return { lo, hi, ticks, minor, step: s };
}

const DAY = 86400000;
/** A time axis (values in ms): calendar-aligned ticks from seconds to decades, labelled to suit the step. */
export function dateAxis(lo, hi, min = null, max = null) {
  lo = Number.isFinite(min) ? min : lo; hi = Number.isFinite(max) ? max : hi;
  if (!(hi > lo)) { hi = lo + DAY; }
  const span = hi - lo, S = 1000, M = 60 * S, Hr = 60 * M;
  const fixed = [S, 2 * S, 5 * S, 10 * S, 15 * S, 30 * S, M, 2 * M, 5 * M, 10 * M, 15 * M, 30 * M, Hr, 2 * Hr, 3 * Hr, 6 * Hr, 12 * Hr, DAY, 2 * DAY, 7 * DAY, 14 * DAY];
  const months = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600];
  const ticks = [];
  let unit, n;
  const st = fixed.find(v => span / v <= 7);
  if (st) {
    unit = 'ms'; n = st;
    for (let t = Math.ceil(lo / st) * st; t <= hi + 1e-6; t += st) ticks.push(t);
  } else {
    unit = 'month'; n = months.find(m => span / (m * 30.44 * DAY) <= 7) || 1200;
    const d0 = new Date(lo); let y = d0.getUTCFullYear(), m = d0.getUTCMonth();
    m = Math.ceil((y * 12 + m) / n) * n; y = Math.floor(m / 12); m %= 12;
    for (let k = 0; k < 200; k++) { const t = Date.UTC(y, m + k * n, 1); if (t > hi) break; if (t >= lo) ticks.push(t); }
  }
  const iso = t => new Date(t).toISOString();
  const fmt = unit === 'month' ? (n >= 12 ? t => iso(t).slice(0, 4) : t => iso(t).slice(0, 7))
    : n >= DAY ? t => iso(t).slice(0, 10)
    : n >= M ? t => { const s = iso(t); return s.slice(11, 16) === '00:00' ? s.slice(5, 10) : s.slice(11, 16); }
    : t => iso(t).slice(11, 19);
  return { lo, hi, ticks, minor: [], step: null, dateFmt: fmt };
}

/** Tick label text: the fewest decimals that tell the ticks apart; very large/small values in ×10ⁿ form. */
/** "1=Pt; 2=Pd" → Map(1 → 'Pt', 2 → 'Pd') (own tick labels). */
export function customTicks(text) {
  if (!text) return null;
  const m = new Map();
  String(text).split(/[;\n]/).forEach(p => { const k = p.indexOf('='); if (k > 0) { const v = Number(p.slice(0, k).trim()); if (Number.isFinite(v)) m.set(v, p.slice(k + 1).trim()); } });
  return m.size ? m : null;
}

export function tickLabel(v, step, { scale = 'linear', plain = false, cats = null, format = 'auto', digits = 2, custom = null, dateFmt = null } = {}) {
  if (cats) return cats[Math.round(v) - 1] ?? '';
  if (dateFmt) return dateFmt(v);
  if (custom) { for (const [k, t] of custom) if (Math.abs(k - v) <= Math.abs(v) * 1e-9 + 1e-12) return t; }
  if (format === 'fixed') return v.toFixed(Math.max(0, Math.min(10, digits ?? 2))).replace('-', '−');
  if (format === 'signed') { const t = v.toFixed(Math.max(0, Math.min(10, digits ?? 2))); return Number(t) > 0 ? `+${t}` : t.replace('-', '−'); }
  if (format === 'pct') return `${+v.toFixed(Math.max(0, Math.min(10, digits ?? 0)))}%`.replace('-', '−');
  if (format === 'pct100') return `${+(v * 100).toFixed(Math.max(0, Math.min(10, digits ?? 0)))}%`.replace('-', '−');
  if (format === 'sci') { if (v === 0) return '0'; const e = Math.floor(Math.log10(Math.abs(v))), m = (v / 10 ** e).toFixed(Math.max(0, Math.min(6, digits ?? 1))); return `${m.replace('-', '−')}×10^{${e}}`; }
  if (format === 'pow' && scale !== 'log') { if (v === 0) return '0'; const e = Math.round(Math.log10(Math.abs(v))); return Math.abs(v - 10 ** e) < 1e-9 * Math.abs(v) ? `10^{${e}}` : String(+v.toPrecision(3)); }
  if (scale === 'log') { const e = Math.round(Math.log10(v)); return Math.abs(Math.log10(v) - e) < 1e-9 ? (plain ? String(+(10 ** e).toPrecision(6)) : `10^{${e}}`) : String(+v.toPrecision(3)); }
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) { const e = Math.floor(Math.log10(a)), m = +(v / 10 ** e).toPrecision(3); return m === 1 ? `10^{${e}}` : `${m}×10^{${e}}`; }
  const st = step ? String(+step.toPrecision(6)) : '';
  const dec = !step ? 3 : st.includes('e') ? Math.max(0, -Math.floor(Math.log10(step))) : (st.split('.')[1] || '').length;
  return v.toFixed(dec).replace(/^-0(\.0*)?$/, '0').replace('-', '−');
}

// ── rich text ────────────────────────────────────────────────────────────────

// ── rich text: the shared LaTeX-style engine (texText.js) ─────────────────────
/** Symbol commands (\alpha → α, \pm → ±, …); kept under its old name. */
export const GREEK = TEX_SYMBOLS;

// Bare _x and ^x as sub/superscripts was the rule of projects made before 2026-11-25 ("E_F"); since then only
// _{x} and ^{x} are markup in text (and anything in $…$), so data names such as pred_MLR show as written. The Data
// Plotter sets this from the open project (older projects keep their look until switched).
/** Use the old short rule (bare _x, ^x) for rich text; returns the previous setting. */
export function setShortMarkup(on) { return setTexShortScripts(on); }
export const shortMarkup = () => texShortScripts();

/** Split a label into runs (first level of scripts): [{ text, sub, sup, bold, italic }]. */
export const richRuns = text => texRuns(text);

/** Text from data shown literally: markup characters are escaped so _ and ^ do not make sub/superscripts. */
export const plainLabel = texLiteral;

/** A label as HTML for the worksheet and lists; `plain` gives text for <option>s. */
export function richHtml(text, { plain = false } = {}) { return texHtml(text, { plain }); }

/** Width of a rich label at a font size (points). */
export function richWidth(ctx, text, size, family, weight, italic = false) {
  return texLayout(ctx, text, { size, family, weight, italic }).w;
}

/** Draw a rich label. align: 'left' | 'center' | 'right'; y is the text's middle. rotate: radians about (x, y). */
export function drawRich(ctx, text, x, y, { size = 8, family = 'Arial', color = '#000', align = 'left', rotate = 0, weight = 'normal', italic = false, underline = false } = {}) {
  return drawTex(ctx, text, x, y, { size, family, color, align, rotate, weight, italic, underline, mode: 'middle' }).w;
}

// ── text objects (Origin-style: every title, axis title, legend text, text box and data label) ─────────

/** Fonts offered for text objects; any other installed font name also works. */
export const TEXT_FONTS = Object.freeze(['Arial', 'Helvetica', 'Times New Roman', 'Georgia', 'Garamond', 'Calibri', 'Verdana', 'Courier New', 'DejaVu Sans']);
/** Settings a text style may hold; unset = automatic (the figure's own). rotate in degrees, counter-clockwise; dx, dy in points (right, down). */
export const TEXT_STYLE_KEYS = Object.freeze(['font', 'size', 'bold', 'italic', 'underline', 'color', 'bg', 'border', 'align', 'lineSpacing', 'rotate', 'dx', 'dy']);
const num0 = v => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * Draw a text object at anchor (x, y) with automatic settings `base`
 * ({ size, family, color, align, weight, rotate (radians, canvas sense), multiline, firstLine, box }) and a user style `st`.
 * Several lines (\n). Rotation about the (moved) anchor. Returns { poly, bbox, x, y, angle, w, h } for hit-testing.
 * With no style the drawing is exactly the old drawRich call.
 */
export function drawText(ctx, text, x, y, base = {}, st = null) {
  st = st || {};
  const size = num0(st.size) > 0 ? num0(st.size) : base.size || 8;
  const family = st.font ? `"${String(st.font).replace(/"/g, '')}", ${base.family || 'Arial'}` : base.family || 'Arial';
  const color = st.color || base.color || '#000', align = st.align || base.align || 'left';
  const weight = st.bold === true ? 'bold' : st.bold === false ? 'normal' : base.weight || 'normal';
  const italic = Boolean(st.italic), underline = Boolean(st.underline);
  const angle = num0(st.rotate) !== null ? -num0(st.rotate) * Math.PI / 180 : base.rotate || 0;
  let ax = x + (num0(st.dx) || 0), ay = y + (num0(st.dy) || 0);
  const lines = base.multiline === false ? [String(text ?? '').replace(/\n/g, ' ')] : texLines(text);
  const lh = size * (num0(st.lineSpacing) > 0 ? num0(st.lineSpacing) : base.lineH || 1.25), n = lines.length;
  const meas = l => richWidth(ctx, l, size, family, weight, italic);
  const widths = lines.map(meas), w = Math.max(0, ...widths);
  const lx0 = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;
  const top = base.firstLine ? -size * 0.62 : -(n * lh) / 2, h = n * lh;
  const lineY = i => (base.firstLine ? i * lh : (i - (n - 1) / 2) * lh);
  const cos = Math.cos(angle), sin = Math.sin(angle), at = (u, v) => [ax + u * cos - v * sin, ay + u * sin + v * cos];
  // background / frame (st.bg: a colour or "white"; st.border: true or a colour); base.box = the old white text box
  const pad = size * 0.35, bg = st.bg || (base.box ? 'rgba(255,255,255,0.8)' : ''), border = st.border || (base.box && st.border !== false ? '#c8c8c4' : '');
  const p = Math.max(1.5, bg || border ? pad : 1.5);
  const outline = () => [[lx0 - p, top - p], [lx0 + w + p, top - p], [lx0 + w + p, top + h + p], [lx0 - p, top + h + p]].map(([u, v]) => at(u, v));
  let poly = outline();
  // keep the text on the page: a text dragged or turned past an edge is drawn against that edge
  if (base.bounds) {
    const B = base.bounds, xs0 = poly.map(q => q[0]), ys0 = poly.map(q => q[1]), lo = [Math.min(...xs0), Math.min(...ys0)], hi = [Math.max(...xs0), Math.max(...ys0)];
    const sx = lo[0] < B.x0 ? B.x0 - lo[0] : hi[0] > B.x1 ? Math.max(B.x0 - lo[0], B.x1 - hi[0]) : 0;
    const sy = lo[1] < B.y0 ? B.y0 - lo[1] : hi[1] > B.y1 ? Math.max(B.y0 - lo[1], B.y1 - hi[1]) : 0;
    if (sx || sy) { ax += sx; ay += sy; poly = outline(); }
  }
  if (bg || border) {
    ctx.save(); ctx.translate(ax, ay); if (angle) ctx.rotate(angle);
    const bx = lx0 - pad, by = top - (base.box ? size * 0.13 : pad * 0.5), bw = w + 2 * pad, bh = h + (base.box ? size * 0.2 : pad);
    if (bg) { ctx.fillStyle = bg === 'white' ? '#ffffff' : bg; ctx.fillRect(bx, by, bw, bh); }
    if (border) { ctx.strokeStyle = border === true ? '#000000' : border; ctx.lineWidth = base.boxLine || Math.max(0.4, size * 0.05); ctx.setLineDash([]); ctx.strokeRect(bx, by, bw, bh); }
    ctx.restore();
  }
  lines.forEach((l, i) => {
    const v = lineY(i);
    // each line is anchored at its own (rotated) point, so an unrotated one-line text is the plain drawRich call
    const [px, py] = n === 1 && !v ? [ax, ay] : at(0, v);
    drawRich(ctx, l, px, py, { size, family, color, align, rotate: angle, weight, italic, underline });
  });
  const xs = poly.map(q => q[0]), ys = poly.map(q => q[1]);
  // the settings actually used (for the text toolbar: shows what you see, also where nothing was set)
  return { poly, bbox: { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }, x: ax, y: ay, angle, w, h, size, color, bold: weight === 'bold', italic, underline, align, font: st.font || '', bg: st.bg || (base.box ? 'white' : ''), border: st.border || '', lineSpacing: num0(st.lineSpacing) || null };
}

/**
 * Where the style of a text object lives: { obj, key } (obj[key] is the style; key null = the object itself, as for text boxes).
 * Refs: title, titleLeft, titleRight, xlabel, ylabel, y2label, zlabel, item:K (text box), legend:title, legend:all,
 * legend:e:NAME (one entry), dlab:K (all data labels of plot K), dlab:K:ROW (one label).
 */
export function textSlot(fig, ref) {
  const [a, b, ...rest] = String(ref).split(':'), c = rest.join(':');
  switch (a) {
    case 'title': return { obj: fig, key: 'titleStyle' };
    case 'titleLeft': return { obj: fig, key: 'titleLeftStyle' };
    case 'titleRight': return { obj: fig, key: 'titleRightStyle' };
    case 'xlabel': return { obj: fig.x, key: 'labelStyle' };
    case 'ylabel': return { obj: fig.y, key: 'labelStyle' };
    case 'y2label': return fig.y2 ? { obj: fig.y2, key: 'labelStyle' } : null;
    case 'zlabel': return { obj: fig, key: 'zLabelStyle' };
    case 'item': return fig.texts?.[Number(b)] ? { obj: fig.texts[Number(b)], key: null } : null;
    case 'legend':
      if (b === 'title') return { obj: fig.legend, key: 'titleStyle' };
      if (b === 'all') return { obj: fig.legend, key: 'textStyle' };
      if (b === 'e') return { obj: (fig.legend.entryStyles = fig.legend.entryStyles || {}), key: c };
      return null;
    case 'dlab': {
      const s = fig.series?.[Number(b)]; if (!s) return null;
      if (rest.length || c !== '') return { obj: (s.labelOverrides = s.labelOverrides || {}), key: c };
      return { obj: s, key: 'labelStyle' };
    }
    default: return null;
  }
}
const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
/** The text object under (x, y): the last drawn one whose (rotated) outline holds the point, or null. */
export function textAt(layout, x, y) {
  const T = layout?.texts || [];
  for (let i = T.length - 1; i >= 0; i--) if (T[i].poly && inPoly(T[i].poly, x, y)) return T[i];
  return null;
}
/** The drawn texts of a selection ref: dlab:K stands for every data label of plot K. */
export function textsOf(layout, ref) {
  const T = layout?.texts || [], grp = /^dlab:\d+$/.test(ref);
  return T.filter(t => t.ref === ref || (grp && t.ref.startsWith(`${ref}:`)));
}
/** Where the words of a text object come from, for editing in place: { get(), set(v) }, or null (text made from the data). */
export function textSource(fig, ref) {
  const [a, b, ...rest] = String(ref).split(':'), c = rest.join(':');
  const field = (obj, key) => (obj ? { get: () => obj[key] ?? '', set: v => { obj[key] = v; } } : null);
  switch (a) {
    case 'title': case 'titleLeft': case 'titleRight': return field(fig, a);
    case 'xlabel': return field(fig.x, 'label');
    case 'ylabel': return field(fig.y, 'label');
    case 'y2label': return field(fig.y2, 'label');
    case 'zlabel': return field(fig, 'zLabel');
    case 'item': { const t = fig.texts?.[Number(b)]; return t ? field(t, t.metrics ? 'template' : 'text') : null; }
    case 'legend': {
      if (b === 'title') return field(fig.legend, 'title');
      if (b !== 'e') return null;
      const s = (fig.series || []).find(q => q.label === c); if (s) return field(s, 'label');
      const e = (fig.legend.extra || []).find(q => q.label === c); return e ? field(e, 'label') : null;
    }
    case 'dlab': {
      const s = fig.series?.[Number(b)]; if (!s || c === '') return null;
      return { get: () => s.labelOverrides?.[c]?.text ?? null, set: v => { s.labelOverrides = s.labelOverrides || {}; const o = { ...(s.labelOverrides[c] || {}) }; if (v === null || v === undefined) delete o.text; else o.text = v; s.labelOverrides[c] = o; } };
    }
    default: return null;
  }
}
/** A short name of a text object for the panel ("X axis title", "Data labels of plot 2" …). */
export function textName(fig, ref) {
  const [a, b, ...rest] = String(ref).split(':'), c = rest.join(':');
  const N = { title: 'Title', titleLeft: 'Left title', titleRight: 'Right title', xlabel: 'X axis title', ylabel: 'Y axis title', y2label: 'Right Y axis title', zlabel: 'Colour bar title' };
  if (N[a]) return N[a];
  if (a === 'item') { const t = fig.texts?.[Number(b)]; return t?.metrics ? 'Metrics box' : `Text “${String(t?.text ?? '').split(/\\n|\n/)[0].slice(0, 24)}”`; }
  if (a === 'legend') return b === 'title' ? 'Legend title' : `Legend entry “${c}”`;
  if (a === 'dlab') return c === '' ? `Data labels of plot ${Number(b) + 1}` : `Data label (plot ${Number(b) + 1}, ${/^\d+$/.test(c) ? `row ${Number(c) + 1}` : c})`;
  return ref;
}
/** The style a text object is drawn with (a single data label or legend entry also takes its group's style). */
export function textStyleOf(fig, ref) {
  const slot = textSlot(fig, ref); if (!slot) return {};
  const own = slot.key === null ? slot.obj : slot.obj[slot.key] || {};
  const parts = String(ref).split(':');
  if (parts[0] === 'dlab' && parts.length > 2) return { ...(fig.series[Number(parts[1])]?.labelStyle || {}), ...own };
  if (parts[0] === 'legend' && parts[1] === 'e') return { ...(fig.legend.textStyle || {}), ...own };
  return own;
}

// ── column formulas ──────────────────────────────────────────────────────────

const FUNCS = { sin: 'Math.sin', cos: 'Math.cos', tan: 'Math.tan', asin: 'Math.asin', acos: 'Math.acos', atan: 'Math.atan', sinh: 'Math.sinh', cosh: 'Math.cosh', tanh: 'Math.tanh',
  exp: 'Math.exp', ln: 'Math.log', log: 'Math.log10', log10: 'Math.log10', log2: 'Math.log2', sqrt: 'Math.sqrt', abs: 'Math.abs', pow: 'Math.pow', min: 'Math.min', max: 'Math.max',
  floor: 'Math.floor', ceil: 'Math.ceil', round: 'Math.round', sign: 'Math.sign',
  // helpers (F-DATA-06): residual(pred, actual) = pred − actual; abs_error = |pred − actual|; isin(x, "Fe", "Co", …)
  residual: 'H.residual', abs_error: 'H.absError', isin: 'H.isin' };
const STREAMS = new Map();
function seededStream(seed, k) {
  let st = STREAMS.get(seed);
  if (!st) { let a = seed >>> 0; st = { next: () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, vals: [] }; STREAMS.set(seed, st); }
  while (st.vals.length < k) st.vals.push(st.next());
  return st.vals[k - 1];
}
const HELPERS = Object.freeze({
  residual: (p, a) => p - a,
  absError: (p, a) => Math.abs(p - a),
  // jitter(width = 0.5, seed = 42): row i gets the i-th number of a Mulberry32 stream, so strip plots are reproducible
  jitter: (row, width = 0.5, seed = 42) => (seededStream(seed, row) - 0.5) * width,
  isin: (x, ...list) => list.some(v => v === x || (typeof x === 'number' && Number(v) === x && v !== '') || String(v) === String(x)),
});
const CONSTS = { pi: 'Math.PI', e: 'Math.E', kB: '8.617333262e-5', h: '4.135667696e-15', c: '299792458', NA: '6.02214076e23', Ha: '27.211386245988', Ry: '13.605693122994' };

// Only the names below are allowed, so a formula cannot run other code.
// a column reference inside col( … ): A, "Energy", 'Energy', Sheet2!B, "My sheet"!"Energy"
const REF_SRC = String.raw`(?:(?:"([^"]+)"|'([^']+)'|([A-Za-z_][A-Za-z0-9_]*))\s*!\s*)?(?:"([^"]+)"|'([^']+)'|([A-Za-z]{1,3}))`;
const refKey = m => { const sh = m[1] ?? m[2] ?? m[3], c = m[4] ?? m[5] ?? m[6]; return sh ? `${sh}!${c}` : c; };
const VEC = ['mean', 'std', 'sum', 'median', 'count', 'cumsum', 'diff', 'norm', 'min', 'max', 'robust_z0', 'robust_z'];

/** Whole-column statistics used by mean(col(A)), std(col(A)) …, cached per column array. */
const vecCache = new WeakMap();
function columnStats(values) {
  let st = vecCache.get(values); if (st) return st;
  const nums = values.filter(v => typeof v === 'number' && Number.isFinite(v)), n = nums.length, sum = nums.reduce((a, b) => a + b, 0), mean = n ? sum / n : NaN;
  const sorted = [...nums].sort((a, b) => a - b), median = n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : NaN;
  const cum = []; let run = 0; values.forEach(v => { if (typeof v === 'number' && Number.isFinite(v)) run += v; cum.push(typeof v === 'number' ? run : NaN); });
  const dev = [...nums].map(v => Math.abs(v - median)).sort((a, b) => a - b), mad = n ? (n % 2 ? dev[(n - 1) / 2] : (dev[n / 2 - 1] + dev[n / 2]) / 2) : NaN;
  st = { n, sum, mean, median, mad, std: n > 1 ? Math.sqrt(nums.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)) : NaN, min: n ? sorted[0] : NaN, max: n ? sorted[n - 1] : NaN, absmax: n ? Math.max(...nums.map(Math.abs)) : NaN, cum };
  vecCache.set(values, st); return st;
}

/**
 * Compile an Origin-style column formula: col(B), col("Energy"), col(Sheet2!B) (another sheet), i (row number,
 * from 1), math functions, constants, if(condition, a, b), and whole-column functions mean, std, sum, median,
 * count, min, max of col(…) plus row-wise cumsum, diff and norm (÷ largest |value|).
 * Returns run(getColumn, row) → number | null; run.refs lists the column references.
 */
export function compileFormula(expr, { names = null } = {}) {
  const src = String(expr ?? '').trim();
  if (!src) throw new Error('Type a formula, e.g. col(B)*27.2114 or col(A)^2.');
  // bare long names (dz2_occ) and `quoted names` (`delG*N2H`) are columns too, when the sheet has them
  const named = new Set(names || []);
  const colRe = new RegExp(String.raw`^col\(\s*${REF_SRC}\s*\)`), vecRe = new RegExp(String.raw`^(${VEC.join('|')})\(\s*col\(\s*${REF_SRC}\s*\)\s*\)`);
  const vecName = new RegExp(String.raw`^(${VEC.join('|')})\(\s*(?:\x60([^\x60]+)\x60|([A-Za-z_][A-Za-z0-9_]*))\s*\)`);
  let out = '', i = 0; const refs = [];
  while (i < src.length) {
    const rest = src.slice(i);
    let m;
    if ((m = vecRe.exec(rest))) { const key = refKey(m.slice(1)); refs.push(key); out += `V(${JSON.stringify(m[1])},${JSON.stringify(key)})`; i += m[0].length; continue; }
    if ((m = vecName.exec(rest)) && (m[2] || named.has(m[3]))) { const key = m[2] ?? m[3]; refs.push(key); out += `V(${JSON.stringify(m[1])},${JSON.stringify(key)})`; i += m[0].length; continue; }
    if ((m = colRe.exec(rest))) { const key = refKey(m); refs.push(key); out += `C(${JSON.stringify(key)})`; i += m[0].length; continue; }
    if ((m = /^\x60([^\x60]+)\x60/.exec(rest))) { refs.push(m[1]); out += `C(${JSON.stringify(m[1])})`; i += m[0].length; continue; }
    if ((m = /^"([^"\\]*)"|^'([^'\\]*)'/.exec(rest))) { out += JSON.stringify(m[1] ?? m[2]); i += m[0].length; continue; }
    if ((m = /^(<=|>=|==|!=|=)/.exec(rest))) { out += { '<=': '<=', '>=': '>=', '==': '===', '!=': '!==', '=': '===' }[m[1]]; i += m[0].length; continue; }
    if ((m = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(rest))) { out += m[0]; i += m[0].length; continue; }
    if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest))) {
      const w = m[0];
      if (w === 'i') out += 'I';
      else if (w === 'if') out += 'IF';
      else if (w === 'jitter' && /^\s*\(/.test(src.slice(i + w.length))) { out += 'H.jitter(I,'; i += src.slice(i).indexOf('(') + 1; continue; }
      else if (w === 'and') out += '&&';
      else if (w === 'or') out += '||';
      else if (FUNCS[w]) out += FUNCS[w];
      else if (CONSTS[w]) out += `(${CONSTS[w]})`;
      else if (named.has(w)) { refs.push(w); out += `C(${JSON.stringify(w)})`; }
      else if (VEC.includes(w)) throw new Error(`${w}( ) takes one column, e.g. ${w}(col(B)) or ${w}(name).`);
      else throw new Error(`Unknown name “${w}”. Use a column name, col(A), \`name with * or spaces\`, i, numbers and functions such as sin, exp, ln, sqrt, if, mean.`);
      i += w.length; continue;
    }
    if (rest[0] === '^') { out += '**'; i++; continue; }
    if (rest.startsWith('&&') || rest.startsWith('||')) { out += rest.slice(0, 2); i += 2; continue; }
    if (/^[+\-*/(),.\s%<>?:!]/.test(rest)) { out += rest[0]; i++; continue; }
    throw new Error(`Unexpected “${rest[0]}” in the formula.`);
  }
  let fn;
  try { fn = new Function('C', 'I', 'V', 'IF', 'H', `"use strict"; return (${out});`); } catch { throw new Error('The formula is not complete (check the brackets).'); }
  const IF = (c, a, b) => (c && !Number.isNaN(c) ? a : b);
  const run = (getColumn, row) => {
    // numbers as numbers, texts as texts (for comparisons such as metal_name == "Fe"), blanks as NaN
    const C = name => { const col = getColumn(name); const v = col ? col[row] : undefined; return typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? v : NaN; };
    const V = (f, name) => {
      const col = getColumn(name); if (!col) return NaN;
      const st = columnStats(col), v = col[row], num = typeof v === 'number' ? v : NaN;
      if (f === 'cumsum') return st.cum[row] ?? NaN;
      if (f === 'diff') { const p = col[row - 1]; return row > 0 && typeof p === 'number' ? num - p : NaN; }
      if (f === 'norm') return st.absmax ? num / st.absmax : NaN;
      if (f === 'robust_z') return st.mad > 0 ? (num - st.median) / (1.4826 * st.mad) : NaN;
      if (f === 'robust_z0') return st.mad > 0 ? num / (1.4826 * st.mad) : NaN;
      return f === 'count' ? st.n : st[f];
    };
    const v = fn(C, row + 1, V, IF, HELPERS);
    // text results (if(outlier, system, "")) are kept as text; empty text is a blank cell
    return typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'boolean' ? Number(v) : typeof v === 'string' && v !== '' ? v : null;
  };
  run.refs = refs;
  return run;
}

/** Resolve a column reference (letter or name) in a sheet. */
export function findColumn(sheet, ref) {
  if (!sheet || ref === null || ref === undefined || ref === '') return null;
  const k = letterIndex(ref);
  if (k >= 0 && sheet.columns[k]) return sheet.columns[k];
  return sheet.columns.find(c => c.name === ref) || null;
}

// ── figure model ─────────────────────────────────────────────────────────────

export const SERIES_TYPES = Object.freeze({ line: 'Line', scatter: 'Scatter', linesym: 'Line + symbol', column: 'Column', barh: 'Horizontal bar', area: 'Area', step: 'Step', stem: 'Stem', hist: 'Histogram', box: 'Box plot', violin: 'Violin', strip: 'Strip (jitter)', dotrow: 'Dot row (per system)', heatmap: 'Heat map (x, y, z)', contourf: 'Filled contour (x, y, z)', contour: 'Contour lines (x, y, z)' });
const isDist = t => t === 'box' || t === 'violin' || t === 'strip';
// horizontal kinds: the X column holds the categories (rows), the Y column the values, drawn along x
const isHoriz = t => t === 'barh' || t === 'dotrow';
const isMap = t => t === 'heatmap' || t === 'contour' || t === 'contourf';

/** Colour maps for heat maps and contours (perceptually uniform where it matters). */
export const COLOR_MAPS = Object.freeze({
  viridis: ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'],
  magma: ['#000004', '#180f3d', '#440f76', '#721f81', '#9e2f7f', '#cd4071', '#f1605d', '#fd9668', '#feca8d', '#fcfdbf'],
  coolwarm: ['#3b4cc0', '#5977e3', '#7b9ff9', '#9ebeff', '#c0d4f5', '#dddcdc', '#f2cbb7', '#f7ac8e', '#ee8468', '#d65244', '#b40426'],
  grey: ['#000000', '#ffffff'],
  // ColorBrewer stops as in matplotlib (linear interpolation between them): sequential Blues, diverging RdBu reversed
  Blues: ['#f7fbff', '#deebf7', '#c6dbef', '#9ecae1', '#6baed6', '#4292c6', '#2171b5', '#08519c', '#08306b'],
  RdBu_r: ['#053061', '#2166ac', '#4393c3', '#92c5de', '#d1e5f0', '#f7f7f7', '#fddbc7', '#f4a582', '#d6604d', '#b2182b', '#67001f'],
});
/** Colour at t ∈ [0, 1] of a map. */
export function mapColour(t, name = 'viridis') {
  // like matplotlib: a 256-entry table (t → entry ⌊256·t⌋, at (entry)/255), interpolated linearly between the stops
  const tt = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)), lut = Math.min(255, Math.floor(tt * 256)) / 255;
  const c = COLOR_MAPS[name] || COLOR_MAPS.viridis, u = lut * (c.length - 1), i = Math.min(c.length - 2, Math.floor(u)), f = u - i;
  const h = k => [1, 3, 5].map(j => parseInt(c[k].slice(j, j + 2), 16));
  const a = h(i), b = h(i + 1);
  return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * f)).join(',')})`;
}

/** Quartiles, whiskers (1.5 IQR) and outliers of a sample (linear interpolation between order statistics). */
export function boxStats(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b), n = v.length;
  if (!n) return null;
  const q = p => { const h = (n - 1) * p, lo = Math.floor(h), hi = Math.ceil(h); return v[lo] + (v[hi] - v[lo]) * (h - lo); };
  const q1 = q(0.25), med = q(0.5), q3 = q(0.75), iqr = q3 - q1;
  const lo = v.find(x => x >= q1 - 1.5 * iqr), hi = [...v].reverse().find(x => x <= q3 + 1.5 * iqr);
  return { n, q1, med, q3, lo, hi, mean: v.reduce((a, b) => a + b, 0) / n, outliers: v.filter(x => x < lo || x > hi), min: v[0], max: v[n - 1] };
}

/** Gaussian kernel density (Silverman bandwidth) at m points between the data limits. */
export function kde(values, m = 64) {
  const v = values.filter(Number.isFinite), n = v.length; if (n < 2) return [];
  const mean = v.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) || 1;
  const st = boxStats(v), h = 0.9 * Math.min(sd, (st.q3 - st.q1) / 1.34 || sd) * n ** -0.2 || 1;
  return Array.from({ length: m }, (_, i) => { const y = st.min + (st.max - st.min) * i / (m - 1); return { y, d: v.reduce((a, x) => a + Math.exp(-0.5 * ((y - x) / h) ** 2), 0) / (n * h * Math.sqrt(2 * Math.PI)) }; });
}

/** Histogram: bin edges and counts (bins: a number, or auto by the Freedman–Diaconis rule, 5…200 bins). */
export function histogram(values, bins = 'auto') {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b), n = v.length;
  if (!n) return { edges: [], counts: [] };
  const lo = v[0], hi = v[n - 1] > lo ? v[n - 1] : lo + 1;
  let k = Number(bins);
  if (!(k > 0)) { const st = boxStats(v), w = 2 * (st.q3 - st.q1) * n ** (-1 / 3); k = w > 0 ? Math.ceil((hi - lo) / w) : Math.ceil(Math.sqrt(n)); }
  k = Math.max(1, Math.min(200, Math.round(k)));
  const edges = Array.from({ length: k + 1 }, (_, i) => lo + (hi - lo) * i / k), counts = Array(k).fill(0);
  v.forEach(x => { counts[Math.min(k - 1, Math.floor((x - lo) / (hi - lo) * k))]++; });
  return { edges, counts };
}

/** x, y, z triples → a grid. Regular data (every x with every y) is used as is; scattered data is averaged into cells. */
export function gridXYZ(x, y, z, cells = 60) {
  const xs = [...new Set(x)].sort((a, b) => a - b), ys = [...new Set(y)].sort((a, b) => a - b);
  // values on a lattice (every x × y pair at most once): cells as given, missing pairs stay empty (NaN), e.g. a metal ×
  // site-type map with one combination not computed; scattered points are binned below
  const pairs = new Set(x.map((v, k) => `${v}\u0001${y[k]}`));
  if (xs.length > 1 && ys.length > 1 && pairs.size === x.length && (xs.length * ys.length === x.length || xs.length * ys.length <= Math.max(64, 2 * x.length))) {
    const ix = new Map(xs.map((v, i) => [v, i])), iy = new Map(ys.map((v, i) => [v, i])), Z = ys.map(() => Array(xs.length).fill(NaN));
    x.forEach((v, k) => { Z[iy.get(y[k])][ix.get(v)] = z[k]; });
    return { xs, ys, Z };
  }
  const x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y), nx = cells, ny = cells;
  const sum = Array.from({ length: ny }, () => Array(nx).fill(0)), cnt = Array.from({ length: ny }, () => Array(nx).fill(0));
  x.forEach((v, k) => { const i = Math.min(nx - 1, Math.floor((v - x0) / ((x1 - x0) || 1) * nx)), j = Math.min(ny - 1, Math.floor((y[k] - y0) / ((y1 - y0) || 1) * ny)); sum[j][i] += z[k]; cnt[j][i]++; });
  return { xs: Array.from({ length: nx }, (_, i) => x0 + (x1 - x0) * (i + 0.5) / nx), ys: Array.from({ length: ny }, (_, j) => y0 + (y1 - y0) * (j + 0.5) / ny), Z: sum.map((r, j) => r.map((v, i) => (cnt[j][i] ? v / cnt[j][i] : NaN))) };
}

/** Contour lines of a grid at a level (marching squares): an array of segments [x1, y1, x2, y2] in data units. */
export function contourSegments({ xs, ys, Z }, level) {
  const seg = [];
  for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    const v = [Z[j][i], Z[j][i + 1], Z[j + 1][i + 1], Z[j + 1][i]];
    if (!v.every(Number.isFinite)) continue;
    const P = [[xs[i], ys[j]], [xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]];
    const cut = (a, b) => { const t = (level - v[a]) / (v[b] - v[a]); return [P[a][0] + (P[b][0] - P[a][0]) * t, P[a][1] + (P[b][1] - P[a][1]) * t]; };
    const pts = [];
    for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]]) if ((v[a] < level) !== (v[b] < level)) pts.push(cut(a, b));
    if (pts.length === 2) seg.push([...pts[0], ...pts[1]]);
    else if (pts.length === 4) { seg.push([...pts[0], ...pts[1]], [...pts[2], ...pts[3]]); }
  }
  return seg;
}
export const SYMBOLS = Object.freeze({ circle: '● Circle', square: '■ Square', triangle: '▲ Triangle', diamond: '◆ Diamond', star: '★ Star', down: '▼ Down', cross: '✕ Cross', plus: '+ Plus', none: 'None' });
/** Edge thickness of symbols: the plot's edgeWidth (0 = no edge), else the default. */
const isSet = v => v !== undefined && v !== null && v !== '' && Number(v) >= 0;
const edgeW = (s, dflt) => (isSet(s.edgeWidth) ? Number(s.edgeWidth) : dflt);
/** Shapes given to categories in order (F-SYM: shape by a text column); none, cross and plus come last. */
export const SHAPE_ORDER = Object.freeze(['circle', 'square', 'triangle', 'diamond', 'down', 'star', 'cross', 'plus']);
/** Shape of each category of a "shape by" column: the plot's own choices (s.shapeMap), else the next shape in order. */
export function categoryShapes(s, col) {
  if (!col) return [];
  return catLevels(col.values, col.order).map((value, i) => ({ value, symbol: (s.shapeMap && SYMBOLS[s.shapeMap[value]] && s.shapeMap[value]) || SHAPE_ORDER[i % SHAPE_ORDER.length] }));
}
/** Style set on single points by clicking them: s.pointStyle = { [row]: { color, edge, edgeWidth, size, symbol } } (empty fields = the plot's). */
export function pointStyleAt(s, row) {
  const p = s.pointStyle && s.pointStyle[row];
  return p && (p.color || p.edge || Number(p.size) > 0 || isSet(p.edgeWidth) || p.symbol) ? p : null;
}
export const DASHES = Object.freeze({ solid: [], dash: [4, 2], dot: [1, 1.6], dashdot: [4, 1.6, 1, 1.6] });
/** Journal column widths (cm). */
export const PAGE_PRESETS = Object.freeze({
  'acs-1': { label: 'ACS · single column (8.25 cm)', w: 8.25, h: 6.2 }, 'acs-2': { label: 'ACS · double column (17.78 cm)', w: 17.78, h: 9 },
  'rsc-1': { label: 'RSC · single column (8.3 cm)', w: 8.3, h: 6.2 }, 'rsc-2': { label: 'RSC · double column (17.1 cm)', w: 17.1, h: 9 },
  'els-1': { label: 'Elsevier · single column (9 cm)', w: 9, h: 6.75 }, 'els-2': { label: 'Elsevier · double column (19 cm)', w: 19, h: 9.5 },
  'nat-1': { label: 'Nature · single column (8.9 cm)', w: 8.9, h: 6.7 }, 'nat-2': { label: 'Nature · double column (18.3 cm)', w: 18.3, h: 9 },
  'aps-1': { label: 'APS · single column (8.6 cm)', w: 8.6, h: 6.45 }, 'aps-2': { label: 'APS · double column (17.8 cm)', w: 17.8, h: 9 },
  slide: { label: 'Slide (16:9, 25 cm)', w: 25, h: 14.06 },
});

/**
 * Journal styles: the look of a figure (size, font, line widths, ticks, frame) set in one step. Data, colours,
 * axis titles and ranges are kept. Values follow the journals' artwork guides (7–8 pt sans-serif, ≥0.5 pt lines).
 */
export const JOURNAL_STYLES = Object.freeze({
  acs: { label: 'ACS (JACS, ACS Catal., …)', page: 'acs-1', font: 'Arial', fontSize: 7.5, lineWidth: 0.75, frameWidth: 0.75, ticks: 'in', mirror: 'ticks', minor: 1, legendFrame: false },
  rsc: { label: 'RSC (J. Mater. Chem., PCCP, …)', page: 'rsc-1', font: 'Arial', fontSize: 7, lineWidth: 0.7, frameWidth: 0.7, ticks: 'in', mirror: 'ticks', minor: 1, legendFrame: false },
  elsevier: { label: 'Elsevier (Appl. Catal. B, …)', page: 'els-1', font: 'Arial', fontSize: 8, lineWidth: 0.75, frameWidth: 0.75, ticks: 'in', mirror: 'ticks', minor: 1, legendFrame: false },
  nature: { label: 'Nature family (open frame)', page: 'nat-1', font: 'Arial', fontSize: 7, lineWidth: 0.6, frameWidth: 0.6, ticks: 'out', mirror: 'off', minor: 0, legendFrame: false },
  aps: { label: 'APS (Phys. Rev., serif)', page: 'aps-1', font: 'Times New Roman', fontSize: 8, lineWidth: 0.75, frameWidth: 0.75, ticks: 'in', mirror: 'ticks', minor: 1, legendFrame: false },
  slide: { label: 'Slides and posters (large)', page: 'slide', font: 'Arial', fontSize: 16, lineWidth: 1.8, frameWidth: 1.6, ticks: 'out', mirror: 'off', minor: 1, legendFrame: false },
});
/** Apply a journal style to a figure in place: fonts, lines, ticks and frame only (size, data, colours,
 *  titles and ranges stay; the size is set separately in Page → Size). */
export function applyJournalStyle(fig, key) {
  const st = JOURNAL_STYLES[key]; if (!st) return fig;
  Object.assign(fig, { font: st.font, fontSize: st.fontSize, lineWidth: st.lineWidth, frameWidth: st.frameWidth, style: key });
  ['x', 'y'].forEach(a => Object.assign(fig[a], { ticks: st.ticks, mirror: st.mirror, minor: st.minor, labelSize: null, tickSize: null }));
  if (fig.y2) Object.assign(fig.y2, { ticks: st.ticks, minor: st.minor, labelSize: null, tickSize: null });
  fig.legend = { ...fig.legend, frame: st.legendFrame, size: null };
  (fig.series || []).forEach(s => { s.width = null; });
  return fig;
}

/** Top/right copy of an axis: 'off' (open frame), 'line' (box without ticks) or 'ticks' (box with ticks). */
export function mirrorMode(a) { return a.mirror === true || a.mirror === 'ticks' ? 'ticks' : a.mirror === 'line' ? 'line' : 'off'; }

export function newAxis(label = '') { return { label, min: null, max: null, step: null, scale: 'linear', minor: 1, ticks: 'in', mirror: 'ticks', grid: false, labelSize: null, tickSize: null }; }

export function newFigure() {
  return {
    page: 'acs-1', widthCm: 8.25, heightCm: 6.2, font: 'Arial', fontSize: 8, lineWidth: 0.8, frameWidth: 0.8, palette: 'scientific', background: '#ffffff', transparent: false,
    title: '', x: newAxis('x'), y: newAxis('y'), y2: { ...newAxis(''), enabled: false, mirror: 'off' },
    legend: { show: true, pos: 'tr', frame: false, size: null, x: 0.97, y: 0.05 },
    series: [], texts: [],
  };
}

export function newSeries(sheetId, x, y, k = 0, colours = ['#1f77b4']) {
  return { sheet: sheetId, x, y, yerr: '', xerr: '', type: 'line', color: colours[k % colours.length], width: null, dash: 'solid', symbol: 'circle', size: 4, fill: true, axis: 'y', label: '', offset: 0, visible: true };
}

const PT_PER_CM = 72 / 2.54;
export const figureSizePt = fig => ({ W: fig.widthCm * PT_PER_CM, H: fig.heightCm * PT_PER_CM });

// ── renderer ─────────────────────────────────────────────────────────────────

const toPx = (scale, lo, hi, a, b) => scale === 'log' ? v => (v > 0 ? a + (Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)) * (b - a) : NaN) : v => a + (v - lo) / (hi - lo) * (b - a);

/** A usable axis break { from, to } inside (lo, hi) on a linear axis, else null. */
export function axisBreak(ax, lo, hi) {
  const b = ax.break;
  return b && ax.scale !== 'log' && Number.isFinite(b.from) && Number.isFinite(b.to) && b.to > b.from && b.from > lo && b.to < hi ? b : null;
}
const BREAK_GAP = 0.025;
/** Data → page mapping for an axis: linear/log, reversed, with an optional break (values in the gap map to NaN). */
export function makeMap(ax, lo, hi, a, b) {
  const [A, B] = ax.reverse ? [b, a] : [a, b];
  const brk = axisBreak(ax, lo, hi);
  if (!brk) return toPx(ax.scale, lo, hi, A, B);
  const span = (hi - lo) - (brk.to - brk.from), L = B - A, use = L * (1 - BREAK_GAP);
  return v => (v <= brk.from ? A + (v - lo) / span * use : v >= brk.to ? A + ((brk.from - lo) + (v - brk.to)) / span * use + L * BREAK_GAP : NaN);
}

function symbolPath(ctx, kind, x, y, s) {
  const r = s / 2;
  ctx.beginPath();
  if (kind === 'square') ctx.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
  else if (kind === 'triangle') { ctx.moveTo(x, y - r * 1.1); ctx.lineTo(x + r, y + r * 0.75); ctx.lineTo(x - r, y + r * 0.75); ctx.closePath(); }
  else if (kind === 'down') { ctx.moveTo(x, y + r * 1.1); ctx.lineTo(x + r, y - r * 0.75); ctx.lineTo(x - r, y - r * 0.75); ctx.closePath(); }
  else if (kind === 'diamond') { ctx.moveTo(x, y - r * 1.15); ctx.lineTo(x + r * 0.9, y); ctx.lineTo(x, y + r * 1.15); ctx.lineTo(x - r * 0.9, y); ctx.closePath(); }
  else if (kind === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * 0.45 : r * 1.15; if (i) ctx.lineTo(x + q * Math.cos(a), y + q * Math.sin(a)); else ctx.moveTo(x + q * Math.cos(a), y + q * Math.sin(a)); } ctx.closePath(); }
  else if (kind === 'cross') { ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); }
  else if (kind === 'plus') { ctx.moveTo(x - r, y); ctx.lineTo(x + r, y); ctx.moveTo(x, y - r); ctx.lineTo(x, y + r); }
  else ctx.arc(x, y, r, 0, Math.PI * 2);
}
const openSymbol = k => k === 'cross' || k === 'plus';

// Geometric clipping to the plot area, so vector output (SVG/PDF) never draws outside the axes.
/** Liang–Barsky: the part of segment (x0,y0)–(x1,y1) inside R, or null. */
export function clipSegment(x0, y0, x1, y1, R) {
  let t0 = 0, t1 = 1; const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - R.x], [dx, R.x + R.w - x0], [-dy, y0 - R.y], [dy, R.y + R.h - y0]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}
/** Stroke a polyline clipped to R (gaps where points are not finite). */
/**
 * Large curves: keep, for each run of consecutive points that fall in the same narrow x column (cell, in points),
 * only the first, lowest, highest and last point. The drawn line is the same at that resolution (peaks kept),
 * but a million-point spectrum draws and exports fast. NaN entries (line breaks) are kept.
 */
export function decimatePath(pts, cell = 0.25, min = 4000) {
  if (pts.length <= min) return pts;
  const out = []; let i = 0;
  while (i < pts.length) {
    const p = pts[i];
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) { out.push(p); i++; continue; }
    const b = Math.floor(p.x / cell); let j = i, lo = i, hi = i;
    while (j + 1 < pts.length && Number.isFinite(pts[j + 1].x) && Number.isFinite(pts[j + 1].y) && Math.floor(pts[j + 1].x / cell) === b) { j++; if (pts[j].y < pts[lo].y) lo = j; if (pts[j].y > pts[hi].y) hi = j; }
    [...new Set([i, lo, hi, j])].sort((a, c) => a - c).forEach(k => out.push(pts[k]));
    i = j + 1;
  }
  return out;
}
/** Relative luminance (0 dark … 1 light) of a #rrggbb colour, for black / white text on cells. */
export function luminance(col) { const m = /rgb\((\d+),\s*(\d+),\s*(\d+)/.exec(col), h = String(col).replace('#', ''), c = (m ? [m[1], m[2], m[3]].map(v => Number(v) / 255) : [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255)).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }

/** Contour levels: "0.8, 1, 1.25" or "0.7:2.6:20" (20 bands → 21 levels), else n levels across [lo, hi]. */
export function contourLevels(s, lo, hi, key = 'levelList') {
  const txt = String(s[key] ?? '').trim();
  const r = /^\s*(-?[\d.eE+-]+)\s*:\s*(-?[\d.eE+-]+)\s*:\s*(\d+)\s*$/.exec(txt);
  if (r) { const a = Number(r[1]), b = Number(r[2]), n = Math.max(1, Number(r[3])); return Array.from({ length: n + 1 }, (_, i) => +(a + (b - a) * i / n).toPrecision(12)); }
  const list = txt.split(/[,;\s]+/).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (list.length >= 2) return list;
  const n = Math.max(2, Math.min(40, Number(s.levels) || 10));
  return Array.from({ length: n + 1 }, (_, i) => lo + (hi - lo) * i / n);
}

/** Join contour segments [x0, y0, x1, y1] (screen points) into polylines. */
function chainSegments(segs) {
  const key = (x, y) => `${Math.round(x * 50)},${Math.round(y * 50)}`, ends = new Map(), used = new Array(segs.length).fill(false), out = [];
  segs.forEach((g, i) => { for (const e of [key(g[0], g[1]), key(g[2], g[3])]) { if (!ends.has(e)) ends.set(e, []); ends.get(e).push(i); } });
  segs.forEach((g, i) => {
    if (used[i]) return; used[i] = true;
    const line = [[g[0], g[1]], [g[2], g[3]]];
    for (const dir of [1, 0]) {
      for (;;) {
        const p = dir ? line[line.length - 1] : line[0], next = (ends.get(key(p[0], p[1])) || []).find(j => !used[j]); if (next === undefined) break;
        used[next] = true; const q = segs[next], a = key(q[0], q[1]) === key(p[0], p[1]) ? [q[2], q[3]] : [q[0], q[1]];
        if (dir) line.push(a); else line.unshift(a);
      }
    }
    out.push(line);
  });
  return out;
}

/**
 * A tick label split into lines ("O\\n(n=12)" or a real line break) with an optional colour: "Pt@#e34948" in custom
 * ticks, or the axis's labelColors ("dz2_occ=#e34948; dyz_up=#e34948") by label text (F-AXIS-04).
 */
function tickParts(t, ax) {
  let text = String(t ?? ''), color = null;
  const m = /@(#[0-9a-fA-F]{3,8})\s*$/.exec(text); if (m) { color = m[1]; text = text.slice(0, m.index); }
  if (!color && ax?.labelColors) {
    const plain = richRuns(text).map(r => r.text).join('');
    String(ax.labelColors).split(/[;\n]/).forEach(pair => { const k = pair.lastIndexOf('='); if (k > 0 && pair.slice(0, k).trim() === plain) color = pair.slice(k + 1).trim(); });
  }
  return { lines: text.split(/\\n|\n/), color };
}

/** Mulberry32 seeded random numbers (the same generator as the formulas' jitter()). */
function mulberry32Local(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Large scatter plots: one symbol per tiny cell (cell in points); hidden duplicates are skipped. Returns indices. */
export function thinPoints(pts, cell = 0.3, min = 4000) {
  if (pts.length <= min) return null;
  const seen = new Set(), keep = [];
  pts.forEach((p, i) => { if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return; const key = `${Math.round(p.x / cell)},${Math.round(p.y / cell)}`; if (!seen.has(key)) { seen.add(key); keep.push(i); } });
  return keep;
}

function strokeClipped(ctx, pts, R) {
  ctx.beginPath();
  let last = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) { last = null; continue; }
    const c = clipSegment(a.x, a.y, b.x, b.y, R);
    if (!c) { last = null; continue; }
    if (!last || Math.abs(last[0] - c[0]) > 1e-6 || Math.abs(last[1] - c[1]) > 1e-6) ctx.moveTo(c[0], c[1]);
    ctx.lineTo(c[2], c[3]); last = [c[2], c[3]];
  }
  ctx.stroke();
}
/** Sutherland–Hodgman: polygon clipped to R. */
function clipPolygon(poly, R) {
  const edges = [[p => p.x >= R.x, (a, b) => ({ x: R.x, y: a.y + (b.y - a.y) * (R.x - a.x) / (b.x - a.x) })], [p => p.x <= R.x + R.w, (a, b) => ({ x: R.x + R.w, y: a.y + (b.y - a.y) * (R.x + R.w - a.x) / (b.x - a.x) })],
    [p => p.y >= R.y, (a, b) => ({ x: a.x + (b.x - a.x) * (R.y - a.y) / (b.y - a.y), y: R.y })], [p => p.y <= R.y + R.h, (a, b) => ({ x: a.x + (b.x - a.x) * (R.y + R.h - a.y) / (b.y - a.y), y: R.y + R.h })]];
  let out = poly.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));
  for (const [inside, cut] of edges) {
    const inp = out; out = [];
    inp.forEach((cur, i) => { const prev = inp[(i + inp.length - 1) % inp.length]; if (inside(cur)) { if (!inside(prev)) out.push(cut(prev, cur)); out.push(cur); } else if (inside(prev)) out.push(cut(prev, cur)); });
    if (!out.length) break;
  }
  return out;
}
const inside = (p, R, tol = 0.5) => p.x >= R.x - tol && p.x <= R.x + R.w + tol && p.y >= R.y - tol && p.y <= R.y + R.h + tol;

/** Data of every visible series: [{ s, k, x, y, yerr, xerr }] (rows where x and y are both numbers). */
export function seriesData(fig, getSheet) {
  const list = fig.series.map((s, k) => {
    const sheet = getSheet(s.sheet);
    const X = findColumn(sheet, s.x), Y = findColumn(sheet, s.y), YE = findColumn(sheet, s.yerr), XE = findColumn(sheet, s.xerr), Zc = findColumn(sheet, s.z);
    // asymmetric errors (minus column), a group filter (long-format data), and colour / size by a column
    const YL = findColumn(sheet, s.yerrLo), G = s.group ? findColumn(sheet, s.group.col) : null, CZ = findColumn(sheet, s.colorBy), SZ = findColumn(sheet, s.sizeBy);
    // group shading (spans), group-mean stars, fill to a second column, value-label texts
    const SP = findColumn(sheet, s.spansBy), MB = findColumn(sheet, s.meansBy), F2 = findColumn(sheet, s.fillTo), LB = findColumn(sheet, s.labelCol);
    const CC = findColumn(sheet, s.colorByCat), PL = findColumn(sheet, s.pointLabels), TP = findColumn(sheet, s.tipCol), SH = findColumn(sheet, s.shapeBy);
    const shapes = SH ? categoryShapes(s, SH) : null, shapeOf = shapes ? new Map(shapes.map(q => [q.value, q.symbol])) : null;
    // heat maps of categories (metal × site type): text X / Y columns become rows and columns in their category order
    const textCol = c => c && (c.text || c.values.some(v => typeof v === 'string' && v !== ''));
    const mapCX = isMap(s.type) && textCol(X) ? catLevels(X.values, X.order) : null, mapCY = isMap(s.type) && textCol(Y) ? catLevels(Y.values, Y.order) : null;
    const out = { s, k, x: [], y: [], yerr: [], xerr: [], name: s.nolegend ? '' : s.label || (Y ? (Y.name || '') : '') };
    if (!Y) return out;
    const n = Y.values.length, off = Number(s.offset) || 0;
    // a text X column (sample names, catalysts …) puts the rows at 1, 2, 3 … with the texts as tick labels
    const cat = !mapCX && X && (X.text || X.values.some(v => typeof v === 'string' && v !== ''));
    if (cat) out.categories = X.values.map(v => (v === null || v === undefined ? '' : plainLabel(v)));
    if (X?.date) out.dateX = true;
    // an empty or non-numeric cell between values breaks the line there (masked points do not: they are just left out)
    out.breaks = []; out.row = [];
    if (shapes) out.shapeLegend = [];
    let gap = false;
    for (let i = 0; i < n; i++) {
      const xv = mapCX ? mapCX.indexOf(groupKey(X.values[i])) + 1 || NaN : !X || cat ? i + 1 : X.values[i], yv = mapCY ? mapCY.indexOf(groupKey(Y.values[i])) + 1 || NaN : Y.values[i];
      if ((Y.mask && Y.mask[i]) || (X?.mask && X.mask[i])) continue;
      if (G && groupKey(G.values[i]) !== String(s.group.value)) continue;
      if (typeof xv !== 'number' || typeof yv !== 'number') { if (out.x.length) gap = true; continue; }
      if (gap) { out.breaks.push(out.x.length); gap = false; }
      out.x.push(xv); out.y.push(yv + off); out.row.push(i);
      out.yerr.push(YE && typeof YE.values[i] === 'number' ? Math.abs(YE.values[i]) : 0);
      out.xerr.push(XE && typeof XE.values[i] === 'number' ? Math.abs(XE.values[i]) : 0);
      if (YL) (out.yerrLo = out.yerrLo || []).push(typeof YL.values[i] === 'number' ? Math.abs(YL.values[i]) : 0);
      if (CZ) (out.cz = out.cz || []).push(typeof CZ.values[i] === 'number' ? CZ.values[i] : NaN);
      if (SZ) (out.sz = out.sz || []).push(typeof SZ.values[i] === 'number' ? SZ.values[i] : NaN);
      if (Zc) (out.z = out.z || []).push(typeof Zc.values[i] === 'number' ? Zc.values[i] : NaN);
      if (SP) (out.gval = out.gval || []).push(groupKey(SP.values[i]));
      if (MB) (out.mval = out.mval || []).push(groupKey(MB.values[i]));
      if (F2) (out.fill2 = out.fill2 || []).push(typeof F2.values[i] === 'number' ? F2.values[i] + off : NaN);
      if (CC) (out.catcol = out.catcol || []).push(catColour(fig, groupKey(CC.values[i]), CC));
      if (SH) { const key = groupKey(SH.values[i]); (out.catsym = out.catsym || []).push(shapeOf.get(key) || s.symbol || 'circle'); if (key !== '' && !out.shapeLegend.some(q => q.name === key)) out.shapeLegend.push({ name: key, symbol: shapeOf.get(key), col: CC === SH ? catColour(fig, key, CC) : null }); }
      if (TP) (out.tip = out.tip || []).push(TP.values[i] === null || TP.values[i] === undefined ? '' : String(TP.values[i]));
      if (PL) (out.plab = out.plab || []).push(PL.values[i] === null || PL.values[i] === undefined ? '' : String(PL.values[i]));
      if (LB) (out.vlab = out.vlab || []).push(LB.values[i] === null || LB.values[i] === undefined ? '' : String(LB.values[i]));
    }
    if (out.shapeLegend) out.shapeLegend.sort((a, b) => shapes.findIndex(q => q.value === a.name) - shapes.findIndex(q => q.value === b.name));
    if (s.type === 'hist') {
      const h = histogram(out.y.map(v => v - off), s.bins || 'auto'), tot = out.y.length, wbin = h.edges[1] - h.edges[0] || 1;
      const ys = h.counts.map(c => (s.density ? c / (tot * wbin) : c));
      Object.assign(out, { x: h.edges.slice(0, -1).map((e, i) => (e + h.edges[i + 1]) / 2), y: ys, yerr: ys.map(() => 0), xerr: ys.map(() => 0), yerrLo: undefined, cz: undefined, sz: undefined, catsym: undefined, shapeLegend: undefined, row: undefined, hist: h, categories: undefined });
    } else if (isDist(s.type)) {
      out.stats = boxStats(out.y); out.raw = out.y;
    } else if (isHoriz(s.type)) {
      // rows of categories on y (first row at the top), values along x; error bars become horizontal
      [out.x, out.y] = [out.y, out.x]; out.xerr = out.yerr; out.yerr = out.y.map(() => 0); out.yerrLo = undefined;
      out.ycats = out.categories || null; out.categories = undefined;
    } else if (isMap(s.type) && out.z) {
      if (mapCX) out.categories = mapCX.map(plainLabel);
      if (mapCY) out.ycats = mapCY.map(plainLabel);
      const keep = out.z.map((v, i) => Number.isFinite(v) ? i : -1).filter(i => i >= 0);
      out.grid = gridXYZ(keep.map(i => out.x[i]), keep.map(i => out.y[i]), keep.map(i => out.z[i]));
      const zz = keep.map(i => out.z[i]); out.zRange = [Math.min(...zz), Math.max(...zz)];
    }
    return out;
  });
  // box and violin plots sit side by side at 1, 2, 3 … with the plot names below
  const dist = list.filter(d => isDist(d.s.type) && d.stats && d.s.visible !== false);
  if (dist.length) {
    // a box and a strip plot of the same group share one position, so the strip can sit on the box
    const names = [...new Set(dist.map(d => d.name || `${d.k + 1}`))];
    dist.forEach(d => { const st = d.stats, pos = names.indexOf(d.name || `${d.k + 1}`) + 1, ys = d.s.type === 'strip' ? d.raw : [st.lo, st.hi, ...st.outliers, st.min, st.max]; Object.assign(d, { pos, x: ys.map(() => pos), y: ys, yerr: ys.map(() => 0), xerr: ys.map(() => 0), categories: names }); });
  }
  // dot rows: several series in one row are offset a little (−0.24 … +0.24); an own offset wins
  const rowsSer = list.filter(d => d.s.type === 'dotrow' && d.s.visible !== false), auto = rowsSer.filter(d => !Number.isFinite(Number(d.s.rowOffset)) || d.s.rowOffset === '' || d.s.rowOffset === null);
  rowsSer.forEach(d => { const own = Number(d.s.rowOffset), j = auto.indexOf(d), off = j < 0 ? own : auto.length > 1 ? -0.24 + 0.48 * j / (auto.length - 1) : 0; d.y = d.y.map(v => v + off); });
  // stacked and 100 % stacked bars (F-MARK-04/05): each bar starts where the one before it ends
  const mode = fig.barMode || 'group';
  if (mode === 'stack' || mode === 'stack100') {
    for (const kind of ['column', 'barh']) {
      const bs = list.filter(d => d.s.type === kind && d.s.visible !== false && d.s.axis !== 'y2'); if (!bs.length) continue;
      const vk = kind === 'column' ? 'y' : 'x', pk = kind === 'column' ? 'x' : 'y', tot = new Map(), up = new Map(), dn = new Map();
      bs.forEach(d => d[pk].forEach((p, i) => tot.set(p, (tot.get(p) || 0) + Math.abs(d[vk][i]))));
      bs.forEach(d => {
        d.val = d[vk].slice(); d.share = d[pk].map((p, i) => (tot.get(p) ? Math.abs(d.val[i]) / tot.get(p) : 0));
        const v = mode === 'stack100' ? d.val.map((x, i) => Math.sign(x) * d.share[i] * 100) : d.val;
        d.base = d[pk].map((p, i) => { const m = v[i] >= 0 ? up : dn, b = m.get(p) || 0; m.set(p, b + v[i]); return b; });
        d[vk] = v.map((x, i) => d.base[i] + x);
        if (kind === 'column') d.yerr = d.yerr.map(() => 0); else d.xerr = d.xerr.map(() => 0);
      });
    }
  }
  // waterfall: each next curve shifted up (and right) so stacked spectra do not overlap
  const wf = fig.waterfall;
  if (wf?.on) {
    const shown = list.filter(d => d.s.visible !== false && !isDist(d.s.type) && !isMap(d.s.type));
    const span = Math.max(...shown.map(d => (d.y.length ? Math.max(...d.y) - Math.min(...d.y) : 0)), 0) || 1;
    const dy = Number.isFinite(wf.dy) ? wf.dy : span * 0.6, dx = Number(wf.dx) || 0;
    shown.forEach((d, j) => { d.y = d.y.map(v => v + j * dy); d.x = d.x.map(v => v + j * dx); });
  }
  return list;
}

/**
 * Colour of a category value (F-COL-02): the figure's category palette by value (fig.catPalette, set from the
 * project's palettes), otherwise a fixed colour from the series palette by the value's place in the column's
 * category order — never by position in the plot, so filtering never changes a colour.
 */
const CAT_FALLBACK = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf'];
export function catColour(fig, value, col = null) {
  const pal = fig.catPalette || {};
  if (pal[value]) return pal[value];
  // the place in the column's full category order, else a fixed hash of the value: present values never matter
  const k = col?.order ? col.order.indexOf(value) : -1;
  return CAT_FALLBACK[(k < 0 ? [...String(value)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) : k) % CAT_FALLBACK.length];
}

/** Group key of a cell (long-format data): numbers and texts compare as text. */
export const groupKey = v => (v === null || v === undefined ? '' : String(v));

function extent(list, key, errKey, positiveOnly) {
  let lo = Infinity, hi = -Infinity;
  list.forEach(d => d[key].forEach((v, i) => { const e = d[errKey][i] || 0, el = d[`${errKey}Lo`] ? d[`${errKey}Lo`][i] || 0 : e; for (const w of [v - el, v + e]) if (Number.isFinite(w) && (!positiveOnly || w > 0)) { if (w < lo) lo = w; if (w > hi) hi = w; } }));
  return [lo, hi];
}

/**
 * Draw the figure into ctx (2D context in points, W × H). getSheet(id) → sheet.
 * opts: { selected: { kind, index } } draws a highlight around the selected element (screen only).
 * Returns { regions: [{ kind, index, x, y, w, h }], points: [[{x,y}…] per series], plot: {x,y,w,h} }.
 */
/**
 * Size and painter of a legend box: items [{ name, s, col }] in cols columns. Returns { w, h, draw(x, y) }.
 * Used by each graph and by layouts for one shared legend (F-LAYOUT-09).
 */
export function legendBox(ctx, items, { ls = 9, cols = 1, fam = 'Arial', lw = 1, ink = '#000', styleOf = null } = {}) {
  const sts = items.map(d => (styleOf ? styleOf(d) : null) || {}), szOf = k => (Number(sts[k].size) > 0 ? Number(sts[k].size) : ls);
  const rowH = Math.max(ls, ...items.map((_, k) => szOf(k))) * 1.45, sample = ls * 2.2, nc = Math.max(1, Math.min(items.length, Number(cols) || 1)), nr = Math.ceil(items.length / nc);
  const wOf = (d, k) => { const st = sts[k], fam2 = st.font ? `"${st.font}", ${fam}` : fam; return richWidth(ctx, d.name, szOf(k), fam2, st.bold ? 'bold' : 'normal') * (st.italic ? 1.04 : 1); };
  const colW = Math.max(0, ...items.map(wOf)) + sample + ls * 1.2;
  return {
    w: colW * nc, h: nr * rowH + ls * 0.5,
    draw(lx, ly) {
      const out = [];
      items.forEach((d, r) => {
        const s = d.s, cy = ly + ls * 0.25 + rowH * (Math.floor(r / nc) + 0.5), col = d.col || '#000', x0 = lx + ls * 0.4 + colW * (r % nc);
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = Number(s.width) || lw * 1.2; ctx.setLineDash((DASHES[s.dash] || []).map(v => v * ctx.lineWidth));
        if (s.type === 'column' || s.type === 'area' || s.type === 'barh') { ctx.globalAlpha = s.type === 'area' ? 0.4 : 0.85; ctx.fillRect(x0 + sample * 0.15, cy - ls * 0.35, sample * 0.7, ls * 0.7); ctx.globalAlpha = 1; }
        else if (!['scatter', 'strip', 'dotrow'].includes(s.type)) { ctx.beginPath(); ctx.moveTo(x0, cy); ctx.lineTo(x0 + sample, cy); ctx.stroke(); }
        ctx.setLineDash([]);
        if (['scatter', 'linesym', 'strip', 'dotrow', 'stem'].includes(s.type) && s.symbol !== 'none') { ctx.lineWidth = edgeW(s, lw * 0.8); symbolPath(ctx, s.symbol, x0 + sample / 2, cy, s.size || 4); if (s.fill && !openSymbol(s.symbol)) { ctx.fillStyle = s.fillColor || col; ctx.fill(); } if (s.edge) ctx.strokeStyle = s.edge; if (ctx.lineWidth > 0 && edgeW(s, 1) > 0) ctx.stroke(); }
        out.push({ name: d.name, r: drawText(ctx, d.name, x0 + sample + ls * 0.45, cy, { size: ls, family: fam, color: ink, multiline: false }, sts[r]) });
      });
      return out;
    },
  };
}

/** Legend entries of one plot: one entry, or one per category when its shape is set by a column ("Pt" ●, "Pd" ■ …). */
function legendEntries(d, col) {
  if (!d.shapeLegend || !d.shapeLegend.length) return [{ name: d.name, s: d.s, col }];
  return d.shapeLegend.map(q => ({ name: plainLabel(q.name), s: { ...d.s, symbol: q.symbol, type: d.s.type === 'linesym' ? 'scatter' : d.s.type }, col: q.col || col }));
}

export function drawFigure(ctx, fig, getSheet, W, H, opts = {}) {
  // hideX / hideY: no tick labels or title on that axis (shared axes in layouts); zRange, noColorbar, noLegend: a layout
  // draws one colour bar and one legend for all panels; shareX / shareY: { lo, hi } forced ranges of shared axes
  const { selected = null, colours = ['#1f77b4'], hideX = false, hideY = false, margins = null, compactTop = false } = opts;
  if (fig.polar) return drawPolar(ctx, fig, getSheet, W, H, opts);
  if (fig.canvas) return drawSchematic(ctx, fig, W, H, opts);
  const fam = fig.fontStack || fig.font || 'Arial', fs = fig.fontSize, lw = fig.lineWidth;
  const data = seriesData(fig, getSheet).filter(d => d.s.visible !== false);
  const left = data.filter(d => d.s.axis !== 'y2'), right = data.filter(d => d.s.axis === 'y2');
  const useY2 = fig.y2?.enabled || right.length > 0;
  const isBar = d => d.s.type === 'column' || d.s.type === 'area' || d.s.type === 'hist';
  const maps = data.filter(d => isMap(d.s.type) && d.grid), czs = data.filter(d => d.cz && (d.s.type === 'scatter' || d.s.type === 'linesym'));
  const zAll = [...maps.flatMap(d => d.zRange), ...czs.flatMap(d => d.cz.filter(Number.isFinite))];
  let zLo = zAll.length ? Math.min(...zAll) : 0, zHi = zAll.length ? Math.max(...zAll) : 1;
  // filled contours: the levels set the colour range (matplotlib: norm over the first … last level)
  const cf = maps.find(d => d.s.type === 'contourf'), cfLevels = cf ? contourLevels(cf.s, zLo, zHi) : null;
  if (cfLevels) { zLo = cfLevels[0]; zHi = cfLevels[cfLevels.length - 1]; }
  // capped (vmin / vmax) or symmetric (±max, for signed errors and correlations) colour ranges
  if (fig.zSym) { const m = Math.max(Math.abs(zLo), Math.abs(zHi)); zLo = -m; zHi = m; }
  if (Number.isFinite(fig.zMin)) zLo = fig.zMin;
  if (Number.isFinite(fig.zMax)) zHi = fig.zMax;
  if (opts.zRange) { zLo = opts.zRange[0]; zHi = opts.zRange[1]; }
  const cmap = fig.colormap || 'viridis', zt = z => (zHi > zLo ? (z - zLo) / (zHi - zLo) : 0.5);
  const bars = left.some(isBar), bars2 = right.some(isBar);

  const [xlo, xhi] = extent(data, 'x', 'xerr', fig.x.scale === 'log');
  let [ylo, yhi] = extent(left.length ? left : data, 'y', 'yerr', fig.y.scale === 'log');
  let [y2lo, y2hi] = extent(right, 'y', 'yerr', fig.y2?.scale === 'log');
  if (bars && fig.y.scale !== 'log') { ylo = Math.min(ylo, 0); yhi = Math.max(yhi, 0); }
  if (data.some(d => d.s.type === 'stem') && fig.y.scale !== 'log') { const b = Number(data.find(d => d.s.type === 'stem').s.base) || 0; ylo = Math.min(ylo, b); yhi = Math.max(yhi, b); }
  // value labels on top of columns need a little room
  if (data.some(d => d.s.type === 'column' && d.s.valueLabels === 'top')) yhi += (yhi - ylo) * 0.08;
  if (bars2 && fig.y2?.scale !== 'log') { y2lo = Math.min(y2lo, 0); y2hi = Math.max(y2hi, 0); }
  // a little air above and below curves (Origin's auto rescale) that never pushes the axis across zero
  const pad = (lo, hi, f, log) => { if (log) return [lo, hi]; const d = (hi - lo) * f; return [lo >= 0 && lo - d < 0 ? 0 : lo - d, hi <= 0 && hi + d > 0 ? 0 : hi + d]; };
  // columns need half a bar of room at both ends
  let xl = xlo, xh = xhi;
  const horizBars = data.some(d => d.s.type === 'barh');
  if (horizBars && fig.x.scale !== 'log') { xl = Math.min(xl, 0); xh = Math.max(xh, 0); if (data.some(d => d.s.type === 'barh' && d.s.valueLabels === 'top')) xh += (xh - xl) * 0.12; }
  if ((fig.barMode === 'stack100') && horizBars) { xl = 0; xh = 100; }
  if (data.some(d => d.s.type === 'column')) { const xs = [...new Set(data.filter(d => d.s.type === 'column').flatMap(d => d.x))].sort((a, b) => a - b); let dx = Infinity; for (let i = 1; i < xs.length; i++) dx = Math.min(dx, xs[i] - xs[i - 1]); if (Number.isFinite(dx)) { xl -= dx * 0.6; xh += dx * 0.6; } }
  const cats = data.length && data.every(d => d.categories) ? data[0].categories : null;
  const ycats = data.length && data.every(d => d.ycats) ? data[0].ycats : null;
  if (fig.barMode === 'stack100' && data.some(d => d.s.type === 'column')) { ylo = 0; yhi = 100; }
  // heat maps and contours fill the frame: axes end at the outer cell edges
  const mapBox = maps.length ? (() => { const e = a => [a[0] - (a[1] - a[0]) / 2, a[a.length - 1] + (a[a.length - 1] - a[a.length - 2]) / 2]; const bx = maps.map(d => e(d.grid.xs)), by = maps.map(d => e(d.grid.ys)); return { x: [Math.min(...bx.map(v => v[0])), Math.max(...bx.map(v => v[1]))], y: [Math.min(...by.map(v => v[0])), Math.max(...by.map(v => v[1]))] }; })() : null;
  if (mapBox && maps.length === data.length) { xl = mapBox.x[0]; xh = mapBox.x[1]; }
  const dates = !cats && data.length && data.every(d => d.dateX) && fig.x.scale !== 'log';
  let xa = dates ? dateAxis(xl, xh, fig.x.min, fig.x.max) : cats ? { lo: Number.isFinite(fig.x.min) ? fig.x.min : 0.5, hi: Number.isFinite(fig.x.max) ? fig.x.max : cats.length + 0.5, ticks: cats.map((_, i) => i + 1), minor: [], step: 1, cats }
    : axisLayout({ dataMin: xl, dataMax: xh, min: fig.x.min, max: fig.x.max, scale: fig.x.scale, step: fig.x.step, minorCount: fig.x.minor, tight: Boolean(mapBox && maps.length === data.length) });
  const onlyMaps = Boolean(mapBox && maps.length === data.length);
  const ypad = onlyMaps ? mapBox.y : pad(ylo, yhi, 0.04, fig.y.scale === 'log');
  let ya = ycats ? { lo: Number.isFinite(fig.y.min) ? fig.y.min : 0.5, hi: Number.isFinite(fig.y.max) ? fig.y.max : ycats.length + 0.5, ticks: ycats.map((_, i) => i + 1), minor: [], step: 1, cats: ycats }
    : axisLayout({ dataMin: ypad[0], dataMax: ypad[1], min: fig.y.min, max: fig.y.max, scale: fig.y.scale, step: fig.y.step, minorCount: fig.y.minor, tight: onlyMaps });
  // parity plots: one range for both axes (F-LAYOUT-04 with shared limits)
  if (fig.sameRange && !cats && !dates && !ycats) {
    const lo = Math.min(xa.lo, ya.lo), hi = Math.max(xa.hi, ya.hi), mn = Number.isFinite(fig.x.min) ? fig.x.min : fig.y.min, mx = Number.isFinite(fig.x.max) ? fig.x.max : fig.y.max, st = fig.x.step || fig.y.step;
    xa = axisLayout({ dataMin: lo, dataMax: hi, min: mn, max: mx, scale: fig.x.scale, step: st, minorCount: fig.x.minor });
    ya = axisLayout({ dataMin: lo, dataMax: hi, min: mn, max: mx, scale: fig.y.scale, step: st, minorCount: fig.y.minor });
  }
  // shared axes in a layout: the same range in every panel of the row / column
  if (opts.shareX && !cats && !dates) xa = axisLayout({ dataMin: opts.shareX.lo, dataMax: opts.shareX.hi, min: opts.shareX.lo, max: opts.shareX.hi, scale: fig.x.scale, step: fig.x.step, minorCount: fig.x.minor });
  if (opts.shareY) ya = axisLayout({ dataMin: opts.shareY.lo, dataMax: opts.shareY.hi, min: opts.shareY.lo, max: opts.shareY.hi, scale: fig.y.scale, step: fig.y.step, minorCount: fig.y.minor });
  const y2pad = pad(y2lo, y2hi, 0.04, fig.y2?.scale === 'log');
  const y2a = useY2 ? axisLayout({ dataMin: y2pad[0], dataMax: y2pad[1], min: fig.y2.min, max: fig.y2.max, scale: fig.y2.scale, step: fig.y2.step, minorCount: fig.y2.minor }) : null;
  const plainLog = lay => lay.ticks.every(v => v >= 0.01 && v <= 1000);
  for (const [ax, lay] of [[fig.x, xa], [fig.y, ya], [fig.y2, y2a]]) { const ct = lay && customTicks(ax?.custom); if (ct) { lay.ticks = [...ct.keys()].filter(v => v >= Math.min(lay.lo, lay.hi) && v <= Math.max(lay.lo, lay.hi)); lay.minor = []; } }
  const lblOpt = (ax, lay) => ({ scale: ax.scale, plain: ax.scale === 'log' && plainLog(lay), cats: lay.cats, dateFmt: lay.dateFmt, format: ax.format, digits: ax.digits, custom: customTicks(ax.custom) });

  // margins from the real label sizes
  const tsz = a => a.tickSize || fs, lsz = a => (Number(a.labelStyle?.size) > 0 ? Number(a.labelStyle.size) : a.labelSize || fs * 1.1);
  // every title, axis title, legend text, text box and data label is a text object: drawn with its style, outline kept for clicks
  const texts = [];
  const TX = (ref, text, x, y, base) => { const st = textStyleOf(fig, ref), t = st.text !== undefined && st.text !== null && !String(ref).startsWith('item:') ? st.text : text; const r = drawText(ctx, t, x, y, { bounds: { x0: 0, y0: 0, x1: W, y1: H }, ...base }, st); texts.push({ ref, text: t, ...r }); return r; };
  const dlab = (k, key) => `dlab:${k}:${key}`;
  const tickLen = fs * 0.45;
  const maxW = (a, ax) => Math.max(0, ...a.ticks.map(v => Math.max(...tickParts(tickLabel(v, a.step, lblOpt(ax, a)), ax).lines.map(t => richWidth(ctx, t, tsz(ax), fam)))));
  const xLines = Math.max(1, ...xa.ticks.map(v => tickParts(tickLabel(v, xa.step, lblOpt(fig.x, xa)), fig.x).lines.length));
  const out = t => (t === 'out' || t === 'both' ? tickLen : 0);
  const rot = (fig.x.rotate || 0) * Math.PI / 180;
  const xLabH = rot ? Math.max(0, ...xa.ticks.map(v => richWidth(ctx, tickLabel(v, xa.step, lblOpt(fig.x, xa)), tsz(fig.x), fam))) * Math.sin(rot) + tsz(fig.x) * Math.cos(rot) : tsz(fig.x) * (1.1 + 1.15 * (xLines - 1));
  let mL = hideY ? out(fig.y.ticks) + 3 : maxW(ya, fig.y) + out(fig.y.ticks) + fs * 0.5 + (fig.y.label ? lsz(fig.y) * 1.5 : 0) + 4;
  const y2W = useY2 ? maxW(y2a, fig.y2) + out(fig.y2.ticks) + fs * 0.5 + (fig.y2.label ? lsz(fig.y2) * 1.5 : 0) + 4 : 0;
  let mR = useY2 ? y2W : Math.max(8, richWidth(ctx, tickLabel(xa.ticks[xa.ticks.length - 1] ?? 0, xa.step, lblOpt(fig.x, xa)), tsz(fig.x), fam) / 2 + 4);
  const hasTitle = fig.title || fig.titleLeft || fig.titleRight;
  const spanSer = data.find(d => d.gval && d.gval.length), spanLab = spanSer && spanSer.s.spanLabels !== false && spanSer.s.spanAxis !== 'y' ? fs * 1.15 : 0;
  let mT = (compactTop && !hasTitle ? tsz(fig.y) * 0.6 + 1 : (hasTitle ? Math.max(fs * 2, (Number(fig.titleStyle?.size) || 0) * 1.7) + (Number(fig.titlePad) || 0) : fs * 0.9) + 2) + spanLab;
  let mB = hideX ? out(fig.x.ticks) + 2 : xLabH + out(fig.x.ticks) + fs * 0.4 + (fig.x.label ? lsz(fig.x) * 1.6 : 0) + 4;
  const cb = (maps.length || czs.length) && fig.colorbar !== false && !opts.noColorbar ? { w: fs * 0.8, gap: fs * 0.7 } : null;
  if (cb) { cb.ticks = cfLevels ? cfLevels.filter((_, i) => i % Math.max(1, Math.ceil((cfLevels.length - 1) / 6)) === 0 || i === cfLevels.length - 1) : axisLayout({ dataMin: zLo, dataMax: zHi, target: 4, minorCount: 0 }).ticks.filter(v => v >= zLo - 1e-12 && v <= zHi + 1e-12); cb.lab = Math.max(0, ...cb.ticks.map(v => richWidth(ctx, tickLabel(v, cb.ticks[1] - cb.ticks[0]), fs, fam))); mR += cb.gap + cb.w + fs * 0.4 + cb.lab + (fig.zLabel ? fs * 1.6 : 0); }
  if (fig.legend?.show && (fig.legend.pos === 'outside' || fig.legend.pos === 'below') && !opts.noLegend) {
    const items = [...data.filter(d => d.name && !isMap(d.s.type) && !isDist(d.s.type)).flatMap(d => legendEntries(d, d.s.color)), ...(fig.legend.extra || []).filter(e => e.label).map(e => ({ name: e.label, s: { type: e.kind || 'scatter', symbol: e.symbol || 'circle' }, col: e.color }))];
    if (items.length) { const bx = legendBox(ctx, items, { ls: fig.legend.size || fs, cols: fig.legend.pos === 'below' ? fig.legend.cols || items.length : fig.legend.cols, fam, lw, styleOf: d => textStyleOf(fig, `legend:e:${d.name}`) }), th = fig.legend.title ? (fig.legend.size || fs) * 1.4 : 0; if (fig.legend.pos === 'below') mB += bx.h + th + fs * 0.6; else mR += bx.w + fs * 0.8; }
  }
  if (margins) { mL = margins.l ?? mL; mR = margins.r ?? mR; mT = margins.t ?? mT; mB = margins.b ?? mB; }
  const P = { x: mL, y: mT, w: Math.max(20, W - mL - mR), h: Math.max(20, H - mT - mB) };
  // equal aspect (parity plots): one data unit is as long on x as on y; the plot area shrinks and stays centred
  if (fig.aspect === 'equal' && !dates && fig.x.scale !== 'log' && fig.y.scale !== 'log') {
    const ux = P.w / Math.abs(xa.hi - xa.lo), uy = P.h / Math.abs(ya.hi - ya.lo);
    if (Number.isFinite(ux) && Number.isFinite(uy)) { if (ux > uy) { const w = P.w * uy / ux; P.x += (P.w - w) / 2; P.w = w; } else { const h = P.h * ux / uy; P.y += (P.h - h) / 2; P.h = h; } }
  }
  // legend entries of the plots, plus entries for things that are not plots (F-LEG-02), e.g. "Actual (DFT)" ◇
  const legendItems = [...data.filter(d => d.name && !isMap(d.s.type) && !isDist(d.s.type)).flatMap(d => legendEntries(d, d.s.color || colours[d.k % colours.length])),
    ...(fig.legend?.extra || []).filter(e => e.label).map(e => ({ name: e.label, col: e.color || '#000', s: { type: e.kind || 'scatter', symbol: e.symbol || 'circle', size: e.size || 5, fill: e.fill !== false, color: e.color, edge: e.edge, dash: e.dash || 'solid' } }))];
  const X = makeMap(fig.x, xa.lo, xa.hi, P.x, P.x + P.w);
  // category rows run from the top down (first row at the top), as in ranked bar charts
  const Y = makeMap(ycats ? { ...fig.y, reverse: !fig.y.reverse } : fig.y, ya.lo, ya.hi, P.y + P.h, P.y);
  const Y2 = useY2 ? makeMap(fig.y2, y2a.lo, y2a.hi, P.y + P.h, P.y) : null;
  if (opts.measureOnly) return { margins: { l: mL, r: mR, t: mT, b: mB }, plot: P, xr: [xa.lo, xa.hi], yr: [ya.lo, ya.hi], cats: Boolean(cats || dates), zRange: zAll.length || opts.zRange ? [zLo, zHi] : null, cmap, zLabel: fig.zLabel, legendItems };
  const xBrk = axisBreak(fig.x, xa.lo, xa.hi);
  const regions = [], points = [];
  let dropped = 0;

  // background
  if (!fig.transparent) { ctx.fillStyle = fig.background || '#fff'; ctx.fillRect(0, 0, W, H); }
  const ink = '#000';

  // grid
  const grid = (a, map, horizontal) => {
    if (!a.grid) return;
    ctx.save(); ctx.strokeStyle = '#d0d0d0'; ctx.lineWidth = lw * 0.5; ctx.setLineDash([2, 2]);
    a.ticks.forEach(v => { const p = map(v); if (!Number.isFinite(p)) return; ctx.beginPath(); if (horizontal) { ctx.moveTo(P.x, p); ctx.lineTo(P.x + P.w, p); } else { ctx.moveTo(p, P.y); ctx.lineTo(p, P.y + P.h); } ctx.stroke(); });
    ctx.restore();
  };
  grid({ ...fig.x, ticks: xa.ticks }, X, false); grid({ ...fig.y, ticks: ya.ticks }, Y, true);
  // shaded bands sit under the data
  const shapes = fig.shapes || [];
  const sx = v => X(v), sy = (v, ax) => (ax === 'y2' && Y2 ? Y2 : Y)(v);
  shapes.forEach((h, k) => {
    if (h.kind !== 'vband' && h.kind !== 'hband') return;
    const r = h.kind === 'vband' ? (() => { const a = sx(h.x1), b = sx(h.x2); return { x: Math.min(a, b), y: P.y, w: Math.abs(b - a), h: P.h }; })() : (() => { const a = sy(h.y1, h.axis), b = sy(h.y2, h.axis); return { x: P.x, y: Math.min(a, b), w: P.w, h: Math.abs(b - a) }; })();
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite)) return;
    const x0 = Math.max(P.x, r.x), y0 = Math.max(P.y, r.y), x1 = Math.min(P.x + P.w, r.x + r.w), y1 = Math.min(P.y + P.h, r.y + r.h);
    if (x1 <= x0 || y1 <= y0) return;
    ctx.save(); ctx.globalAlpha = h.opacity ?? 0.18; ctx.fillStyle = h.color || '#888888'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.restore();
    const handles = h.kind === 'vband' ? [{ set: { x: 'x1' }, x: sx(h.x1), y: P.y + P.h / 2 }, { set: { x: 'x2' }, x: sx(h.x2), y: P.y + P.h / 2 }] : [{ set: { y: 'y1' }, x: P.x + P.w / 2, y: sy(h.y1, h.axis) }, { set: { y: 'y2' }, x: P.x + P.w / 2, y: sy(h.y2, h.axis) }];
    regions.push({ kind: 'shape', index: k, x: x0, y: y0, w: x1 - x0, h: y1 - y0, back: true, handles });
    if (h.label) drawRich(ctx, h.label, (x0 + x1) / 2, y0 + fs * 0.75, { size: fs * 0.9, family: fam, color: '#333', align: 'center' });
  });

  // y = x ± t tolerance band (parity plots, F-MARK-13), behind the data
  shapes.forEach((h, k) => {
    if (h.kind !== 'tolband') return;
    const t = Math.abs(Number(h.t ?? 0.2)), a = Math.min(xa.lo, xa.hi), b = Math.max(xa.lo, xa.hi), c = Number(h.c) || 0;
    const poly = clipPolygon([{ x: X(a), y: Y(a + c - t) }, { x: X(b), y: Y(b + c - t) }, { x: X(b), y: Y(b + c + t) }, { x: X(a), y: Y(a + c + t) }].filter(q => Number.isFinite(q.x) && Number.isFinite(q.y)), P);
    if (poly.length < 3) return;
    ctx.save(); ctx.globalAlpha = h.opacity ?? 0.1; ctx.fillStyle = h.color || '#8a8985'; ctx.beginPath(); poly.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.fill(); ctx.restore();
    const xs = poly.map(q => q.x), ys = poly.map(q => q.y);
    regions.push({ kind: 'shape', index: k, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), back: true });
  });
  // alternating shaded spans per group along x, with the group names above the plot (F-MARK-14)
  if (spanSer) {
    // bands: solid or gradient, colours A/B, by category or all one colour, opacity, width and per-group overrides (plotBands)
    const S = spanSer.s, horiz = S.spanAxis === 'y', xs = horiz ? spanSer.y : spanSer.x, g = spanSer.gval, runs = [], M = horiz ? Y : X;
    xs.forEach((v, i) => { if (!Number.isFinite(v)) return; const last = runs[runs.length - 1]; if (last && last.g === g[i]) { last.lo = Math.min(last.lo, v); last.hi = Math.max(last.hi, v); } else runs.push({ g: g[i], lo: v, hi: v }); });
    let step = Infinity; const sx2 = [...new Set(xs)].sort((a, b) => a - b); for (let i = 1; i < sx2.length; i++) step = Math.min(step, sx2[i] - sx2[i - 1]); if (!Number.isFinite(step)) step = 1;
    const st = { mode: S.spanMode || 'alternate', color: S.spanColor || '#eeeeec', color2: S.spanColor2 || '' }, ov = parseBandOverrides(S.spanBands);
    const look = { fill: S.spanFill || 'solid', dir: horiz ? (S.spanDir === 'down' ? 'left' : 'right') : S.spanDir || 'up', reach: S.spanReach ?? 100 };
    const alpha = Math.min(1, Math.max(0, S.spanAlpha ?? 1)), wk = Math.min(1, Math.max(0.1, Number(S.spanWidth) || 1));
    const lo0 = horiz ? P.y : P.x, hi0 = horiz ? P.y + P.h : P.x + P.w;
    runs.forEach((r, i) => {
      const a = M(r.lo - step / 2), b = M(r.hi + step / 2), mid = (a + b) / 2, half = Math.abs(b - a) / 2 * wk;
      const c0 = Math.max(lo0, mid - half), c1 = Math.min(hi0, mid + half);
      if (c1 <= c0) return;
      const col = bandColour(i, r.g, st, v => catColour(fig, v), ov);
      if (col) { ctx.save(); ctx.globalAlpha = alpha; if (horiz) fillBand(ctx, P.x, c0, P.w, c1 - c0, col, look); else fillBand(ctx, c0, P.y, c1 - c0, P.h, col, look); ctx.restore(); }
      if (S.spanLabels === false) return;
      if (horiz) drawRich(ctx, plainLabel(r.g), P.x + P.w - fs * 0.3, (c0 + c1) / 2 + fs * 0.3, { size: fs * 0.8, family: fam, color: '#52514e', align: 'right' });
      else if (spanLab) drawRich(ctx, plainLabel(r.g), (c0 + c1) / 2, P.y - fs * 0.55, { size: fs * 0.9, family: fam, color: '#52514e', align: 'center' });
    });
  }
  // light guide lines for dot rows (F-MARK-16)
  if (ycats && data.some(d => d.s.type === 'dotrow')) { ctx.save(); ctx.strokeStyle = '#e4e4e1'; ctx.lineWidth = lw * 0.5; ya.ticks.forEach(v => { const p = Y(v); if (p >= P.y && p <= P.y + P.h) { ctx.beginPath(); ctx.moveTo(P.x, p); ctx.lineTo(P.x + P.w, p); ctx.stroke(); } }); ctx.restore(); }

  // series (clipped to the plot)
  ctx.save(); ctx.beginPath(); ctx.rect(P.x, P.y, P.w, P.h); ctx.clip();
  const barSeries = data.filter(d => d.s.type === 'column');
  data.forEach(d => {
    const s = d.s, map = s.axis === 'y2' && Y2 ? Y2 : Y, col = s.color || colours[d.k % colours.length], w = Number(s.width) || lw * 1.2;
    const pts = d.x.map((v, i) => ({ x: X(v), y: map(d.y[i]) }));
    dropped += pts.filter(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)).length;
    // a line must not run across an axis break
    const yBrk = axisBreak(s.axis === 'y2' && fig.y2 ? fig.y2 : fig.y, (s.axis === 'y2' && y2a ? y2a : ya).lo, (s.axis === 'y2' && y2a ? y2a : ya).hi);
    const across = (a, b, k) => k && ((a <= k.from && b >= k.to) || (b <= k.from && a >= k.to));
    const gapped = [];
    const brk = new Set(d.breaks || []);
    pts.forEach((p, i) => { if (i && (brk.has(i) || across(d.x[i - 1], d.x[i], xBrk) || across(d.y[i - 1], d.y[i], yBrk))) gapped.push({ x: NaN, y: NaN }); gapped.push(p); });
    points[d.k] = pts;
    if (s.type === 'line' || s.type === 'linesym' || s.type === 'area') { const dec = decimatePath(gapped); if (dec !== gapped) { gapped.length = 0; dec.forEach(q => gapped.push(q)); } }
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.setLineDash((DASHES[s.dash] || []).map(v => v * w));
    if (s.type === 'hist' && d.hist) {
      const base = map(fig.y.scale === 'log' ? ya.lo : 0); ctx.setLineDash([]);
      d.y.forEach((c, i) => {
        const ax = Math.max(P.x, Math.min(X(d.hist.edges[i]), X(d.hist.edges[i + 1]))), bx = Math.min(P.x + P.w, Math.max(X(d.hist.edges[i]), X(d.hist.edges[i + 1]))), yy = map(c);
        const ay = Math.max(P.y, Math.min(yy, base)), by = Math.min(P.y + P.h, Math.max(yy, base));
        if (!(bx > ax && by > ay)) return;
        ctx.globalAlpha = 0.8; ctx.fillStyle = col; ctx.fillRect(ax, ay, bx - ax, by - ay); ctx.globalAlpha = 1; ctx.lineWidth = lw * 0.5; ctx.strokeStyle = '#000'; ctx.strokeRect(ax, ay, bx - ax, by - ay);
      });
      return;
    }
    if (s.type === 'strip' && d.stats) {
      // seeded jitter (Mulberry32), so the picture is the same every time (F-MARK-08)
      const rnd = mulberry32Local(Number(s.seed) || 42), wj = Number(s.jitter ?? 0.5), st = d.stats, sz = s.size || 4;
      ctx.setLineDash([]); ctx.lineWidth = edgeW(s, lw * 0.6);
      const sp = d.raw.map(v => ({ x: X(d.pos + (rnd() - 0.5) * wj), y: map(v) }));
      sp.forEach(q => { symbolPath(ctx, s.symbol || 'circle', q.x, q.y, sz); ctx.globalAlpha = s.alpha ?? 0.75; ctx.fillStyle = s.fillColor || col; if (s.fill !== false && !openSymbol(s.symbol)) ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = s.edge || col; if (edgeW(s, 1) > 0) ctx.stroke(); });
      if (s.showMean) { const m = map(st.mean), half = Math.abs(X(d.pos + 0.25) - X(d.pos)); ctx.strokeStyle = s.meanColor || '#0b0b0b'; ctx.lineWidth = lw * 1.8; ctx.beginPath(); ctx.moveTo(X(d.pos) - half, m); ctx.lineTo(X(d.pos) + half, m); ctx.stroke(); }
      points[d.k] = sp;
      return;
    }
    if (isDist(s.type) && d.stats) {
      // box parts stay inside the frame (vector export has no clipping), e.g. a whisker down to 1e-15 on a log axis
      const st = d.stats, cx = X(d.pos), half = Math.abs(X(d.pos + 0.32) - cx), mapIn = v => { const q = map(v); return Number.isFinite(q) ? Math.max(P.y, Math.min(P.y + P.h, q)) : P.y + P.h; }; ctx.setLineDash([]); ctx.lineWidth = lw;
      if (s.type === 'violin') {
        const k = kde(d.raw), dm = Math.max(...k.map(q => q.d)) || 1;
        if (k.length) { ctx.beginPath(); k.forEach((q, i) => { const px = cx + half * q.d / dm, py = mapIn(q.y); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }); [...k].reverse().forEach(q => ctx.lineTo(cx - half * q.d / dm, mapIn(q.y))); ctx.closePath(); ctx.globalAlpha = 0.35; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke(); }
        const bw = half * 0.18; ctx.fillStyle = '#222'; ctx.fillRect(cx - bw / 2, mapIn(st.q3), bw, mapIn(st.q1) - mapIn(st.q3));
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, mapIn(st.med), Math.max(1.2, bw * 0.45), 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.globalAlpha = 0.3; ctx.fillRect(cx - half, mapIn(st.q3), 2 * half, mapIn(st.q1) - mapIn(st.q3)); ctx.globalAlpha = 1;
        ctx.strokeRect(cx - half, mapIn(st.q3), 2 * half, mapIn(st.q1) - mapIn(st.q3));
        ctx.beginPath(); ctx.lineWidth = lw * 1.6; ctx.moveTo(cx - half, mapIn(st.med)); ctx.lineTo(cx + half, mapIn(st.med)); ctx.stroke(); ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(cx, mapIn(st.q3)); ctx.lineTo(cx, mapIn(st.hi)); ctx.moveTo(cx, mapIn(st.q1)); ctx.lineTo(cx, mapIn(st.lo)); ctx.moveTo(cx - half * 0.45, mapIn(st.hi)); ctx.lineTo(cx + half * 0.45, mapIn(st.hi)); ctx.moveTo(cx - half * 0.45, mapIn(st.lo)); ctx.lineTo(cx + half * 0.45, mapIn(st.lo)); ctx.stroke();
        if (s.showMean !== false) { symbolPath(ctx, 'square', cx, mapIn(st.mean), (s.size || 4) * 0.8); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke(); }
        st.outliers.forEach(v => { const q = map(v); if (!(q >= P.y && q <= P.y + P.h)) return; symbolPath(ctx, 'circle', cx, q, (s.size || 4) * 0.7); ctx.stroke(); });
      }
      points[d.k] = [{ x: cx, y: mapIn(st.med) }, { x: cx, y: mapIn(st.q1) }, { x: cx, y: mapIn(st.q3) }];
      return;
    }
    if (isMap(s.type) && d.grid) {
      const { xs, ys, Z } = d.grid, edge = (a, i) => (a.length < 2 ? a[0] + (i <= 0 ? -0.5 : 0.5) : i <= 0 ? a[0] - (a[1] - a[0]) / 2 : i >= a.length ? a[a.length - 1] + (a[a.length - 1] - a[a.length - 2]) / 2 : (a[i - 1] + a[i]) / 2);
      ctx.setLineDash([]);
      if (s.type === 'heatmap') {
        for (let j = 0; j < ys.length; j++) for (let i = 0; i < xs.length; i++) {
          const z = Z[j][i]; if (!Number.isFinite(z)) continue;
          const x0 = X(edge(xs, i)), x1 = X(edge(xs, i + 1)), y0 = map(edge(ys, j)), y1 = map(edge(ys, j + 1));
          const ax = Math.max(P.x, Math.min(x0, x1)), bx = Math.min(P.x + P.w, Math.max(x0, x1)), ay = Math.max(P.y, Math.min(y0, y1)), by = Math.min(P.y + P.h, Math.max(y0, y1));
          if (!(bx > ax && by > ay)) continue;
          const fill = mapColour(zt(z), cmap); ctx.fillStyle = fill; ctx.fillRect(ax, ay, bx - ax + 0.25, by - ay + 0.25);
          if (s.cellGrid) { ctx.strokeStyle = s.cellGrid === true ? '#ffffff' : s.cellGrid; ctx.lineWidth = lw * 0.6; ctx.strokeRect(ax, ay, bx - ax, by - ay); }
          // cell values (F-MARK-09): white text on dark cells, black on light ones; NaN cells stay blank
          if (s.cellLabels) {
            const dg = Number.isFinite(Number(s.cellDigits)) ? Number(s.cellDigits) : 2, t = tickLabel(z, null, { format: s.cellFormat || 'fixed', digits: dg });
            const tc = s.cellTextColor || (luminance(fill) < (Number(s.cellThreshold) || 0.5) ? '#ffffff' : '#000000');
            TX(dlab(d.k, `${j}_${i}`), t, (ax + bx) / 2, (ay + by) / 2, { size: s.cellSize || fs * 0.8, family: fam, color: tc, align: 'center', multiline: false });
          }
        }
      }
      if (s.type === 'contourf') {
        // filled contour in discrete bands (F-MARK-10): each grid cell takes the colour of its band; runs of one band merge
        const L = cfLevels || contourLevels(s, zLo, zHi), nb = L.length - 1, band = z => { if (!(z >= L[0] && z <= L[nb])) return -1; let lo = 0, hi = nb; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (z >= L[m]) lo = m; else hi = m; } return lo; };
        const colourOf = b => mapColour(zt((L[b] + L[b + 1]) / 2), cmap);
        for (let j = 0; j < ys.length; j++) {
          const y0 = map(edge(ys, j)), y1 = map(edge(ys, j + 1)), ay = Math.max(P.y, Math.min(y0, y1)), by = Math.min(P.y + P.h, Math.max(y0, y1)); if (!(by > ay)) continue;
          let i = 0;
          while (i < xs.length) {
            const b = band(Z[j][i]); let k = i; while (k + 1 < xs.length && band(Z[j][k + 1]) === b) k++;
            if (b >= 0) { const x0 = X(edge(xs, i)), x1 = X(edge(xs, k + 1)), ax = Math.max(P.x, Math.min(x0, x1)), bx = Math.min(P.x + P.w, Math.max(x0, x1)); if (bx > ax) { ctx.fillStyle = colourOf(b); ctx.fillRect(ax, ay, bx - ax + 0.25, by - ay + 0.25); } }
            i = k + 1;
          }
        }
      }
      // contour lines: automatic levels for "contour", or the chosen line levels on any map; labels along the line (F-MARK-11)
      const lineLv = String(s.lineLevels ?? '').trim() ? contourLevels(s, zLo, zHi, 'lineLevels') : s.type === 'contour' || s.lines ? (() => { const nl = Math.max(2, Math.min(30, Number(s.levels) || 8)); return Array.from({ length: nl }, (_, k) => zLo + (zHi - zLo) * (k + 1) / (nl + 1)); })() : [];
      ctx.lineWidth = Number(s.lineWidth) || Number(s.width) || lw;
      lineLv.forEach((lev, li) => {
        const segs = contourSegments(d.grid, lev).map(g => clipSegment(X(g[0]), map(g[1]), X(g[2]), map(g[3]), P)).filter(Boolean);
        if (!segs.length) return;
        ctx.strokeStyle = s.lineColor || (s.type === 'contour' && !s.mono ? mapColour(zt(lev), cmap) : '#000');
        let gapAt = null;
        if (s.lineLabels) {
          const lines = chainSegments(segs), len = l => l.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
          const best = lines.sort((a, b) => len(b) - len(a))[0], half = len(best) / 2;
          let acc = 0, at = best[0], ang = 0;
          for (let i = 1; i < best.length; i++) { const a = best[i - 1], b = best[i], dl = Math.hypot(b[0] - a[0], b[1] - a[1]); if (acc + dl >= half) { const f = dl ? (half - acc) / dl : 0; at = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); break; } acc += dl; }
          if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
          const text = String(s.lineFmt || '{v}').replace('{v}', String(+lev.toPrecision(4))), ls = s.lineLabelSize || fs * 0.8, tw = richWidth(ctx, text, ls, fam);
          gapAt = { x: at[0], y: at[1], r: tw / 2 + ls * 0.35, text, ang, ls };
        }
        ctx.beginPath();
        segs.forEach(c => { if (gapAt && Math.hypot((c[0] + c[2]) / 2 - gapAt.x, (c[1] + c[3]) / 2 - gapAt.y) < gapAt.r) return; ctx.moveTo(c[0], c[1]); ctx.lineTo(c[2], c[3]); });
        ctx.stroke();
        if (gapAt) TX(dlab(d.k, `L${li}`), gapAt.text, gapAt.x, gapAt.y, { size: gapAt.ls, family: fam, color: s.lineLabelColor || s.lineColor || '#000', align: 'center', rotate: gapAt.ang, multiline: false });
      });
      points[d.k] = [];
      return;
    }
    if (s.type === 'column' || s.type === 'barh') {
      // vertical or horizontal bars: side by side (grouped) or stacked; width = barWidth of the category spacing
      const horiz = s.type === 'barh', stacked = d.base !== undefined, same = horiz ? data.filter(q => q.s.type === 'barh') : barSeries;
      const nb = stacked ? 1 : same.length, j = stacked ? 0 : same.indexOf(d), ps = [...(horiz ? d.y : d.x)].sort((a, b) => a - b), PM = horiz ? Y : X;
      let dp = Infinity; for (let i = 1; i < ps.length; i++) dp = Math.min(dp, ps[i] - ps[i - 1]);
      if (!Number.isFinite(dp)) dp = horiz ? 1 : (xa.hi - xa.lo) / 10;
      const full = Math.abs(PM(ps[0] + dp) - PM(ps[0])) * (Number(fig.barWidth) || 0.8), bw = full / nb;
      const zero = horiz ? X(fig.x.scale === 'log' ? xa.lo : 0) : map(s.axis === 'y2' && y2a ? (fig.y2.scale === 'log' ? y2a.lo : 0) : (fig.y.scale === 'log' ? ya.lo : 0));
      const sep = stacked ? (fig.barEdge || '#ffffff') : (fig.barEdge || '#000000');
      ctx.setLineDash([]);
      const fmtV = v => (s.labelFormat === 'int' ? String(Math.round(v)) : (+v).toFixed(Number.isFinite(Number(s.labelDigits)) ? Number(s.labelDigits) : 2));
      pts.forEach((p, i) => {
        const b0 = stacked ? (horiz ? X(d.base[i]) : map(d.base[i])) : zero;
        let r;
        if (horiz) { const c = p.y - full / 2 + j * bw; r = { x0: Math.min(p.x, b0), x1: Math.max(p.x, b0), y0: c, y1: c + bw }; }
        else { const c = p.x - full / 2 + j * bw; r = { x0: c, x1: c + bw, y0: Math.min(p.y, b0), y1: Math.max(p.y, b0) }; }
        const ax = Math.max(P.x, r.x0), bx = Math.min(P.x + P.w, r.x1), ay = Math.max(P.y, r.y0), by = Math.min(P.y + P.h, r.y1);
        if (!(bx > ax && by > ay)) return;
        ctx.fillStyle = (d.catcol && d.catcol[i]) || col; ctx.globalAlpha = s.alpha ?? 0.9; ctx.fillRect(ax, ay, bx - ax, by - ay); ctx.globalAlpha = 1;
        ctx.lineWidth = stacked ? lw * 0.8 : lw * 0.5; ctx.strokeStyle = sep; ctx.strokeRect(ax, ay, bx - ax, by - ay);
        // value labels (F-MARK-04/05): on top / at the end, or centred inside (100 % stacks: only for shares above the threshold)
        const mode = s.valueLabels || 'off'; if (mode === 'off') return;
        const share = d.share ? d.share[i] : null, text = (d.vlab?.[i] && plainLabel(d.vlab[i])) || (fig.barMode === 'stack100' && share !== null ? `${Math.round(share * 100)}%` : fmtV(d.val ? d.val[i] : horiz ? d.x[i] : d.y[i]));
        const ls = s.labelSize || fs * 0.85;
        if (mode === 'inside') {
          if (share !== null && share < (Number(fig.labelMinShare) || 0.12)) return;
          if (horiz ? bx - ax < richWidth(ctx, text, ls, fam) + 2 : by - ay < ls * 1.1) return;
          TX(dlab(d.k, d.row?.[i] ?? i), text, (ax + bx) / 2, (ay + by) / 2, { size: ls, family: fam, color: s.labelColor || '#ffffff', align: 'center', multiline: false });
        } else if (horiz) TX(dlab(d.k, d.row?.[i] ?? i), text, (p.x >= b0 ? bx + ls * 0.3 : ax - ls * 0.3), (ay + by) / 2, { size: ls, family: fam, color: ink, align: p.x >= b0 ? 'left' : 'right', multiline: false });
        else TX(dlab(d.k, d.row?.[i] ?? i), text, (ax + bx) / 2, p.y <= b0 ? ay - ls * 0.6 : by + ls * 0.7, { size: ls, family: fam, color: ink, align: 'center', multiline: false });
      });
      if (fig.zeroLine !== false && !horiz && Number.isFinite(zero) && zero > P.y && zero < P.y + P.h && ya.lo < 0) { ctx.strokeStyle = ink; ctx.lineWidth = lw * 0.6; ctx.beginPath(); ctx.moveTo(P.x, zero); ctx.lineTo(P.x + P.w, zero); ctx.stroke(); }
    } else if (s.type === 'stem') {
      // a vertical line from the base (0) to each value, with a marker at the value (F-MARK-03)
      const b0 = map(Number(s.base) || 0); ctx.setLineDash([]); ctx.lineWidth = Number(s.width) || lw;
      pts.forEach(p => { if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < P.x || p.x > P.x + P.w) return; const c = clipSegment(p.x, b0, p.x, p.y, P); if (c) { ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(c[2], c[3]); ctx.stroke(); } });
      if (s.baseLine !== false && b0 > P.y && b0 < P.y + P.h) { ctx.save(); ctx.strokeStyle = ink; ctx.lineWidth = lw * 0.6; ctx.beginPath(); ctx.moveTo(P.x, b0); ctx.lineTo(P.x + P.w, b0); ctx.stroke(); ctx.restore(); }
    } else if (s.type === 'area' && d.fill2) {
      // fill between this curve and a second column (F-MARK-18)
      const idx = d.x.map((_, i) => i).filter(i => Number.isFinite(d.fill2[i]) && Number.isFinite(d.y[i]));
      const poly = clipPolygon([...idx.map(i => ({ x: X(d.x[i]), y: map(d.y[i]) })), ...[...idx].reverse().map(i => ({ x: X(d.x[i]), y: map(d.fill2[i]) }))], P);
      if (poly.length > 2) { ctx.beginPath(); poly.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.globalAlpha = s.alpha ?? 0.3; ctx.fill(); ctx.globalAlpha = 1; }
      if (s.outline !== false) strokeClipped(ctx, gapped, P);
    } else if (s.type === 'area') {
      const base = map(s.axis === 'y2' && y2a ? (fig.y2.scale === 'log' ? y2a.lo : 0) : (fig.y.scale === 'log' ? ya.lo : 0));
      const runs = []; let cur = [];
      gapped.forEach(p => { if (Number.isFinite(p.x) && Number.isFinite(p.y)) cur.push(p); else { if (cur.length) runs.push(cur); cur = []; } }); if (cur.length) runs.push(cur);
      runs.forEach(r => {
        const poly = clipPolygon([{ x: r[0].x, y: base }, ...r, { x: r[r.length - 1].x, y: base }], P);
        if (poly.length > 2) { ctx.beginPath(); poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.globalAlpha = 0.3; ctx.fill(); ctx.globalAlpha = 1; }
      });
      strokeClipped(ctx, gapped, P);
    } else if (s.type === 'line' || s.type === 'linesym' || s.type === 'step') {
      const path = s.type === 'step' ? gapped.flatMap((p, i) => (i && Number.isFinite(gapped[i - 1].y) ? [{ x: p.x, y: gapped[i - 1].y }, p] : [p])) : gapped;
      strokeClipped(ctx, path, P);
    }
    ctx.setLineDash([]);
    // error bars
    const lowErr = i => (d.yerrLo ? d.yerrLo[i] : d.yerr[i]), band = s.errStyle === 'band' && (d.yerr.some(e => e > 0) || d.yerrLo?.some(e => e > 0));
    if (band) {
      // a shaded band from y − error to y + error (continuous data), broken where the line breaks
      const brk = new Set(d.breaks || []), runs = []; let cur = [];
      d.x.forEach((v, i) => { if (brk.has(i) && cur.length) { runs.push(cur); cur = []; } cur.push(i); }); if (cur.length) runs.push(cur);
      ctx.fillStyle = s.fillColor || col; ctx.globalAlpha = 0.22;
      runs.forEach(r => {
        const poly = clipPolygon([...r.map(i => ({ x: X(d.x[i]), y: map(d.y[i] + d.yerr[i]) })), ...[...r].reverse().map(i => ({ x: X(d.x[i]), y: map(d.y[i] - lowErr(i)) }))].filter(q => Number.isFinite(q.x) && Number.isFinite(q.y)), P);
        if (poly.length > 2) { ctx.beginPath(); poly.forEach((q, j) => (j ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.fill(); }
      });
      ctx.globalAlpha = 1;
    }
    if ((!band && (d.yerr.some(e => e > 0) || d.yerrLo?.some(e => e > 0))) || d.xerr.some(e => e > 0)) {
      ctx.lineWidth = lw * 0.8; const cap = (s.size || 4) * 0.45;
      d.x.forEach((v, i) => {
        const ey = band ? 0 : d.yerr[i], el = band ? 0 : lowErr(i), ex = d.xerr[i], p = pts[i];
        if (!inside(p, P)) return;
        const segs = [];
        if (ey > 0 || el > 0) { let a = map(d.y[i] - el); const b = map(d.y[i] + ey); if (!Number.isFinite(a)) a = P.y + P.h; segs.push([p.x, a, p.x, b], [p.x - cap, a, p.x + cap, a], [p.x - cap, b, p.x + cap, b]); }
        if (ex > 0) { const a = X(v - ex), b = X(v + ex); segs.push([a, p.y, b, p.y], [a, p.y - cap, a, p.y + cap], [b, p.y - cap, b, p.y + cap]); }
        ctx.beginPath();
        segs.forEach(g => { const c = clipSegment(g[0], g[1], g[2], g[3], P); if (c) { ctx.moveTo(c[0], c[1]); ctx.lineTo(c[2], c[3]); } });
        ctx.stroke();
      });
    }
    // symbols
    const pstyled = s.pointStyle && d.row ? d.row.map(r => pointStyleAt(s, r)) : null, anyPs = pstyled && pstyled.some(Boolean);
    if (['scatter', 'linesym', 'stem', 'dotrow'].includes(s.type) && (s.symbol !== 'none' || d.catsym || anyPs)) {
      // symbol edge thickness: the plot's own (0 = no edge), else 0.8 × the line width
      const baseEdge = edgeW(s, lw * 0.8);
      const szv = d.sz ? d.sz.filter(Number.isFinite) : [], sLo = szv.length ? Math.min(...szv) : 0, sHi = szv.length ? Math.max(...szv) : 1;
      // bubble area grows with the value (radius ∝ √value), from half to three times the set size; a clicked point's own size wins
      const ps = i => (anyPs ? pstyled[i] : null);
      const sizeAt = i => (Number(ps(i)?.size) > 0 ? Number(ps(i).size) : d.sz && Number.isFinite(d.sz[i]) ? (s.size || 4) * (0.5 + 2.5 * Math.sqrt(sHi > sLo ? (d.sz[i] - sLo) / (sHi - sLo) : 0.5)) : s.size || 4);
      const fillAt = i => ps(i)?.color || (d.cz && Number.isFinite(d.cz[i]) ? mapColour(zt(d.cz[i]), cmap) : d.catcol ? d.catcol[i] : s.fillColor || col);
      const symAt = i => ps(i)?.symbol || (d.catsym ? d.catsym[i] : s.symbol);
      const thin = d.cz || d.sz || d.catsym ? null : thinPoints(pts), show = thin ? new Set(thin) : null;
      if (show && anyPs) pstyled.forEach((q, i) => { if (q) show.add(i); });
      pts.forEach((p, i) => {
        const sym = symAt(i), pc = ps(i)?.color, pe = ps(i)?.edge, pw = isSet(ps(i)?.edgeWidth) ? Number(ps(i).edgeWidth) : baseEdge;
        if ((show && !show.has(i)) || sym === 'none' || !Number.isFinite(p.y) || !inside(p, P) || (d.sz && !Number.isFinite(d.sz[i]) && !ps(i)?.size)) return;
        symbolPath(ctx, sym, p.x, p.y, sizeAt(i));
        if (d.sz || s.alpha !== undefined) ctx.globalAlpha = s.alpha ?? 0.75;
        if ((s.fill || d.cz || d.catcol || pc) && !openSymbol(sym)) { ctx.fillStyle = fillAt(i); ctx.fill(); } else if (!openSymbol(sym)) { ctx.fillStyle = fig.transparent ? 'rgba(255,255,255,0)' : (fig.background || '#fff'); ctx.fill(); }
        ctx.strokeStyle = pe || (pc && (!s.edge || openSymbol(sym) || !s.fill) ? pc : d.cz && !s.edge ? 'rgba(0,0,0,0.6)' : s.edge || col);
        if (pw > 0) { ctx.lineWidth = pw; ctx.stroke(); } ctx.globalAlpha = 1;   // canvas ignores lineWidth 0, so a 0 edge is simply not drawn
      });
    }
  });
  // point labels from a column (F-ANN-03): only rows with text, e.g. outlier system names
  // Automatic separation (fig.labelRepel, on by default): each label takes the first of sixteen places around its point
  // that covers no label placed before it and the fewest points; with room, that is the usual place up and right.
  const repel = fig.labelRepel !== false && data.some(d => d.plab), placed = [], obst = [];
  if (repel) data.forEach(d => (points[d.k] || []).forEach(q => { if (Number.isFinite(q.x) && Number.isFinite(q.y)) obst.push(q); }));
  const cover = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  data.forEach(d => {
    if (!d.plab) return;
    const s = d.s, map = s.axis === 'y2' && Y2 ? Y2 : Y, ls = s.plabSize || fs * 0.75, dx = Number(s.plabDx ?? 3), dy = Number(s.plabDy ?? 3);
    d.x.forEach((v, i) => {
      const t = d.plab[i]; if (!t) return; const px = X(v), py = map(d.y[i]); if (!Number.isFinite(px) || !Number.isFinite(py) || !inside({ x: px, y: py }, P)) return;
      const ref = dlab(d.k, d.row?.[i] ?? i), text = plainLabel(t), base = { size: ls, family: fam, color: s.plabColor || ink, multiline: false };
      const own = textStyleOf(fig, ref);
      if (!repel || num0(own.dx) || num0(own.dy)) { TX(ref, text, px + dx, py - dy, base); return; }   // a label moved by hand stays where it was put
      const lsz = num0(own.size) > 0 ? num0(own.size) : ls, w = richWidth(ctx, text, lsz, fam) + lsz * 0.5, h = lsz * 1.75, r = ls * 0.45;   // the text's box with its padding
      const ring = e => [[px + dx, py - dy - e, 'left'], [px + dx, py + dy + e, 'left'], [px - dx, py - dy - e, 'right'], [px - dx, py + dy + e, 'right'], [px + dx + r + e, py, 'left'], [px - dx - r - e, py, 'right'], [px, py - dy - h * 0.5 - e, 'center'], [px, py + dy + h * 0.5 + e, 'center']];
      const cands = [...ring(0), ...ring(h)];   // a second ring one line further out, used only when the first is crowded
      let best = null;
      cands.forEach(([x, y, al], n) => {
        const x0 = (al === 'left' ? x : al === 'right' ? x - w : x - w / 2) + (al === 'left' ? -lsz * 0.25 : al === 'right' ? lsz * 0.25 : 0), box = { x0, y0: y - h / 2, x1: x0 + w, y1: y + h / 2 };
        let cost = n * 1e-3 + placed.reduce((a, q) => a + cover(box, q), 0) * 100;   // labels over labels are worst, then over points, then outside the plot
        obst.forEach(q => { if (q.x === px && q.y === py) return; if (q.x + r > box.x0 && q.x - r < box.x1 && q.y + r > box.y0 && q.y - r < box.y1) cost += h * h; });
        if (box.x0 < P.x || box.x1 > P.x + P.w || box.y0 < P.y || box.y1 > P.y + P.h) cost += h * h * 4;
        if (!best || cost < best.cost) best = { cost, x, y, al, box };
      });
      placed.push(best.box);
      TX(ref, text, best.x, best.y, { ...base, align: best.al });
    });
  });
  // group-mean stars (F-MARK-17): the mean x and y of each group, a large star with a black edge and the group name
  data.forEach(d => {
    if (!d.mval) return;
    const s = d.s, map = s.axis === 'y2' && Y2 ? Y2 : Y, g = new Map();
    d.x.forEach((v, i) => { if (!Number.isFinite(v) || !Number.isFinite(d.y[i]) || !d.mval[i]) return; const e = g.get(d.mval[i]) || { sx: 0, sy: 0, n: 0 }; e.sx += v; e.sy += d.y[i]; e.n++; g.set(d.mval[i], e); });
    g.forEach((e, name) => {
      const px = X(e.sx / e.n), py = map(e.sy / e.n); if (!Number.isFinite(px) || !Number.isFinite(py)) return;
      symbolPath(ctx, 'star', px, py, Number(s.meanSize) || 12); ctx.fillStyle = (s.meanColors && s.meanColors[name]) || s.color || colours[d.k % colours.length]; ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = lw * 0.8; ctx.stroke();
      if (s.meanLabels !== false) drawRich(ctx, plainLabel(name), px + (Number(s.meanSize) || 12) * 0.6, py - (Number(s.meanSize) || 12) * 0.55, { size: fs * 0.9, family: fam, color: ink, weight: 'bold' });
    });
  });
  ctx.restore();

  // reference lines, arrows, lines and boxes on top of the data
  shapes.forEach((h, k) => {
    if (h.kind === 'vband' || h.kind === 'hband' || h.kind === 'tolband') return;
    ctx.save();
    ctx.strokeStyle = h.color || '#000'; ctx.fillStyle = h.color || '#000'; ctx.lineWidth = Number(h.width) || lw; ctx.setLineDash((DASHES[h.dash] || []).map(v => v * ctx.lineWidth));
    let r = null;
    if (h.kind === 'diag') {
      // y = x (+ offset) across the whole plot (parity plots, F-MARK-12)
      const c = Number(h.c) || 0, a = Math.min(xa.lo, xa.hi), b = Math.max(xa.lo, xa.hi), seg = clipSegment(X(a), sy(a + c, h.axis), X(b), sy(b + c, h.axis), P);
      if (seg) { ctx.beginPath(); ctx.moveTo(seg[0], seg[1]); ctx.lineTo(seg[2], seg[3]); ctx.stroke(); r = { x: Math.min(seg[0], seg[2]) - 4, y: Math.min(seg[1], seg[3]) - 4, w: Math.abs(seg[2] - seg[0]) + 8, h: Math.abs(seg[3] - seg[1]) + 8, seg }; }
    } else if (h.kind === 'vline' || h.kind === 'hline') {
      const v = h.kind === 'vline' ? sx(h.x1) : sy(h.y1, h.axis);
      if (Number.isFinite(v) && (h.kind === 'vline' ? v >= P.x && v <= P.x + P.w : v >= P.y && v <= P.y + P.h)) {
        ctx.beginPath(); if (h.kind === 'vline') { ctx.moveTo(v, P.y); ctx.lineTo(v, P.y + P.h); } else { ctx.moveTo(P.x, v); ctx.lineTo(P.x + P.w, v); } ctx.stroke();
        r = h.kind === 'vline' ? { x: v - 3, y: P.y, w: 6, h: P.h, handles: [{ set: { x: 'x1' }, x: v, y: P.y + P.h / 2 }] } : { x: P.x, y: v - 3, w: P.w, h: 6, handles: [{ set: { y: 'y1' }, x: P.x + P.w / 2, y: v }] };
        ctx.setLineDash([]);
        if (h.label) drawRich(ctx, h.label, h.kind === 'vline' ? v + fs * 0.3 : P.x + P.w - fs * 0.3, h.kind === 'vline' ? P.y + fs * 0.8 : v - fs * 0.6, { size: fs * 0.9, family: fam, color: h.color || ink, align: h.kind === 'vline' ? 'left' : 'right' });
      }
    } else {
      const x1 = sx(h.x1), y1 = sy(h.y1, h.axis), x2 = sx(h.x2), y2 = sy(h.y2, h.axis);
      if ([x1, y1, x2, y2].every(Number.isFinite)) {
        if (h.kind === 'rect') { ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); r = { x: Math.min(x1, x2) - 3, y: Math.min(y1, y2) - 3, w: Math.abs(x2 - x1) + 6, h: Math.abs(y2 - y1) + 6, handles: [{ set: { x: 'x1', y: 'y1' }, x: x1, y: y1 }, { set: { x: 'x2', y: 'y2' }, x: x2, y: y2 }, { set: { x: 'x1', y: 'y2' }, x: x1, y: y2 }, { set: { x: 'x2', y: 'y1' }, x: x2, y: y1 }] }; }
        else {
          // straight, or curved like matplotlib's arc3,rad: the control point sits rad × length off the middle
          const rad = Number(h.curve) || 0, cxp = (x1 + x2) / 2 + rad * (y2 - y1), cyp = (y1 + y2) / 2 - rad * (x2 - x1);
          ctx.beginPath(); ctx.moveTo(x1, y1);
          if (rad) for (let q = 1; q <= 32; q++) { const t = q / 32, u = 1 - t; ctx.lineTo(u * u * x1 + 2 * u * t * cxp + t * t * x2, u * u * y1 + 2 * u * t * cyp + t * t * y2); } else ctx.lineTo(x2, y2);
          ctx.stroke(); ctx.setLineDash([]);
          if (h.kind === 'arrow') { const a = rad ? Math.atan2(y2 - cyp, x2 - cxp) : Math.atan2(y2 - y1, x2 - x1), L = Math.max(4, ctx.lineWidth * 5); ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - L * Math.cos(a - 0.4), y2 - L * Math.sin(a - 0.4)); ctx.lineTo(x2 - L * Math.cos(a + 0.4), y2 - L * Math.sin(a + 0.4)); ctx.closePath(); ctx.fill(); }
          r = { x: Math.min(x1, x2) - 4, y: Math.min(y1, y2) - 4, w: Math.abs(x2 - x1) + 8, h: Math.abs(y2 - y1) + 8, seg: [x1, y1, x2, y2], handles: [{ set: { x: 'x1', y: 'y1' }, x: x1, y: y1 }, { set: { x: 'x2', y: 'y2' }, x: x2, y: y2 }] };
        }
        ctx.setLineDash([]);
        if (h.label) drawRich(ctx, h.label, x1, y1 + (y1 <= y2 ? -fs * 0.7 : fs * 0.7), { size: fs * 0.9, family: fam, color: h.color || ink, align: 'center' });
      }
    }
    ctx.restore();
    if (r) regions.push({ kind: 'shape', index: k, ...r });
  });

  // frame and ticks (spine and tick colour: fig.spineColor, e.g. #52514e)
  ctx.strokeStyle = fig.spineColor || ink; ctx.lineWidth = fig.frameWidth || lw; ctx.setLineDash([]);
  if (fig.spines === false) ctx.strokeStyle = 'rgba(0,0,0,0)';
  const side = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
  side(P.x, P.y + P.h, P.x + P.w, P.y + P.h); side(P.x, P.y, P.x, P.y + P.h);
  if (mirrorMode(fig.x) !== 'off') side(P.x, P.y, P.x + P.w, P.y);
  if (mirrorMode(fig.y) !== 'off' || useY2) side(P.x + P.w, P.y, P.x + P.w, P.y + P.h);
  const tick = (pos, len, dir, mode, horizontal, base) => {
    const a = mode === 'out' ? 0 : mode === 'both' ? -len : -len, b = mode === 'in' ? 0 : len;
    const [s0, s1] = mode === 'in' ? [-len, 0] : mode === 'out' ? [0, len] : [a, b];
    ctx.beginPath();
    if (horizontal) { ctx.moveTo(pos, base + dir * s0); ctx.lineTo(pos, base + dir * s1); } else { ctx.moveTo(base - dir * s0, pos); ctx.lineTo(base - dir * s1, pos); }
    ctx.stroke();
  };
  const ticksOn = (a, lay, map, horizontal, base, dir, mirrorBase) => {
    lay.ticks.forEach(v => { const p = map(v); if (Number.isFinite(p)) { tick(p, tickLen, dir, a.ticks, horizontal, base); if (mirrorBase !== null) tick(p, tickLen, -dir, a.ticks, horizontal, mirrorBase); } });
    lay.minor.forEach(v => { const p = map(v); if (Number.isFinite(p)) { tick(p, tickLen * 0.55, dir, a.ticks, horizontal, base); if (mirrorBase !== null) tick(p, tickLen * 0.55, -dir, a.ticks, horizontal, mirrorBase); } });
  };
  ticksOn(fig.x, xa, X, true, P.y + P.h, 1, mirrorMode(fig.x) === 'ticks' ? P.y : null);
  ticksOn(fig.y, ya, Y, false, P.x, 1, mirrorMode(fig.y) === 'ticks' && !useY2 ? P.x + P.w : null);
  if (useY2) ticksOn(fig.y2, y2a, Y2, false, P.x + P.w, -1, null);
  // axis breaks: a white gap across the frame with two slanted marks
  const breakMarks = (map, lay, ax, horizontal) => {
    const b = axisBreak(ax, lay.lo, lay.hi); if (!b) return;
    const p0 = map(b.from), p1 = p0 + (horizontal ? P.w : -P.h) * BREAK_GAP * (ax.reverse ? -1 : 1), m = fs * 0.45;
    const sides = horizontal ? [P.y + P.h, ...(mirrorMode(ax) !== 'off' ? [P.y] : [])] : [P.x, ...(mirrorMode(ax) !== 'off' || useY2 ? [P.x + P.w] : [])];
    ctx.save(); ctx.lineWidth = fig.frameWidth || lw;
    sides.forEach(c => {
      ctx.fillStyle = fig.transparent ? 'rgba(255,255,255,1)' : (fig.background || '#fff');
      if (horizontal) ctx.fillRect(Math.min(p0, p1), c - m, Math.abs(p1 - p0), 2 * m); else ctx.fillRect(c - m, Math.min(p0, p1), 2 * m, Math.abs(p1 - p0));
      ctx.strokeStyle = ink; ctx.beginPath();
      for (const q of [p0, p1]) { if (horizontal) { ctx.moveTo(q - m * 0.4, c + m); ctx.lineTo(q + m * 0.4, c - m); } else { ctx.moveTo(c - m, q + m * 0.4); ctx.lineTo(c + m, q - m * 0.4); } }
      ctx.stroke();
    });
    ctx.restore();
  };
  breakMarks(X, xa, fig.x, true); breakMarks(Y, ya, fig.y, false);
  if (cb) {
    const bx = P.x + P.w + y2W + cb.gap, n = 64;
    // filled contours get a stepped bar: one block per band, ticks at the levels (F-COL-01)
    if (cfLevels) cfLevels.slice(0, -1).forEach((a, i) => { const b = cfLevels[i + 1], y0 = P.y + P.h - zt(b) * P.h, y1 = P.y + P.h - zt(a) * P.h; ctx.fillStyle = mapColour(zt((a + b) / 2), cmap); ctx.fillRect(bx, y0, cb.w, y1 - y0 + 0.3); });
    else for (let i = 0; i < n; i++) { ctx.fillStyle = mapColour((i + 0.5) / n, cmap); ctx.fillRect(bx, P.y + P.h - P.h * (i + 1) / n, cb.w, P.h / n + 0.3); }
    ctx.strokeStyle = ink; ctx.lineWidth = lw * 0.6; ctx.strokeRect(bx, P.y, cb.w, P.h);
    const st = cb.ticks[1] - cb.ticks[0];
    cb.ticks.forEach(v => { const py = P.y + P.h - zt(v) * P.h; ctx.beginPath(); ctx.moveTo(bx + cb.w - fs * 0.25, py); ctx.lineTo(bx + cb.w, py); ctx.stroke(); drawRich(ctx, tickLabel(v, st), bx + cb.w + fs * 0.3, py, { size: fs, family: fam, color: ink }); });
    if (fig.zLabel) TX('zlabel', fig.zLabel, bx + cb.w + fs * 0.6 + cb.lab + fs * 0.7, P.y + P.h / 2, { size: fs * 1.1, family: fam, color: ink, align: 'center', rotate: Math.PI / 2 });
    regions.push({ kind: 'colorbar', x: bx, y: P.y, w: cb.w + cb.lab + fs, h: P.h });
  }

  // tick labels and axis titles
  const xOut = out(fig.x.ticks), yOut = out(fig.y.ticks);
  if (!hideX) xa.ticks.forEach(v => {
    const p = X(v); if (!Number.isFinite(p)) return;
    const { lines, color } = tickParts(tickLabel(v, xa.step, lblOpt(fig.x, xa)), fig.x), sz = tsz(fig.x);
    if (rot) drawRich(ctx, lines.join(' '), p + sz * 0.25, P.y + P.h + xOut + fs * 0.3, { size: sz, family: fam, color: color || ink, align: 'right', rotate: -rot });
    else lines.forEach((t, li) => drawRich(ctx, t, p, P.y + P.h + xOut + fs * 0.25 + sz * 0.55 + li * sz * 1.15, { size: sz, family: fam, color: color || ink, align: 'center' }));
  });
  if (!hideY) ya.ticks.forEach(v => { const p = Y(v); if (!Number.isFinite(p)) return; const { lines, color } = tickParts(tickLabel(v, ya.step, lblOpt(fig.y, ya)), fig.y), sz = tsz(fig.y); lines.forEach((t, li) => drawRich(ctx, t, P.x - yOut - fs * 0.35, p + (li - (lines.length - 1) / 2) * sz * 1.15, { size: sz, family: fam, color: color || ink, align: 'right' })); });
  if (useY2) y2a.ticks.forEach(v => { const p = Y2(v); if (Number.isFinite(p)) drawRich(ctx, tickLabel(v, y2a.step, lblOpt(fig.y2, y2a)), P.x + P.w + out(fig.y2.ticks) + fs * 0.35, p, { size: tsz(fig.y2), family: fam, color: ink, align: 'left' }); });
  const xLabY = P.y + P.h + xOut + fs * 0.25 + xLabH + lsz(fig.x) * 0.85;
  if (fig.x.label && !hideX) TX('xlabel', fig.x.label, P.x + P.w / 2, xLabY, { size: lsz(fig.x), family: fam, color: ink, align: 'center' });
  const yLabX = P.x - yOut - fs * 0.35 - maxW(ya, fig.y) - lsz(fig.y) * 0.85;
  if (fig.y.label && !hideY) TX('ylabel', fig.y.label, yLabX, P.y + P.h / 2, { size: lsz(fig.y), family: fam, color: ink, align: 'center', rotate: -Math.PI / 2 });
  if (useY2 && fig.y2.label) TX('y2label', fig.y2.label, P.x + P.w + out(fig.y2.ticks) + fs * 0.35 + maxW(y2a, fig.y2) + lsz(fig.y2) * 0.85, P.y + P.h / 2, { size: lsz(fig.y2), family: fam, color: ink, align: 'center', rotate: Math.PI / 2 });
  if (fig.title) TX('title', fig.title, P.x + P.w / 2, Math.max(fs * 0.9, (Number(fig.titleStyle?.size) || 0) * 0.75) + 1, { size: fs * 1.2, family: fam, color: ink, align: 'center', weight: 'bold' });
  // panel titles (F-LAYOUT-07): a bold title on the left (e.g. "(a) MLR") and a small grey one on the right (metrics), same baseline
  const tBase = P.y - fs * 0.55 - (Number(fig.titlePad) || 0) - spanLab;
  if (fig.titleLeft) TX('titleLeft', fig.titleLeft, P.x, tBase, { size: fig.titleLeftSize || fs * 1.15, family: fam, color: ink, align: 'left', weight: 'bold' });
  if (fig.titleRight) {
    // keep clear of the left title: use the free room right of the plot, then shrink the text a little if needed
    const gap = fs * 0.8, wl = fig.titleLeft ? richWidth(ctx, fig.titleLeft, fig.titleLeftSize || fs * 1.15, fam) * 1.08 : 0;
    let size = fig.titleRightSize || fs * 0.9, wr = richWidth(ctx, fig.titleRight, size, fam);
    const room = W - 2 - (P.x + wl + gap);
    if (wr > room && room > 0) { size = Math.max(fs * 0.62, size * room / wr); wr = richWidth(ctx, fig.titleRight, size, fam); }
    const xr = Math.min(W - 2, Math.max(P.x + P.w, P.x + wl + gap + wr));
    TX('titleRight', fig.titleRight, xr, tBase, { size, family: fam, color: fig.titleRightColor || '#52514e', align: 'right' });
  }
  regions.push({ kind: 'x', x: P.x, y: P.y + P.h - 4, w: P.w, h: H - (P.y + P.h) + 4 });
  regions.push({ kind: 'y', x: 0, y: P.y, w: P.x + 4, h: P.h });
  if (useY2) regions.push({ kind: 'y2', x: P.x + P.w - 4, y: P.y, w: W - (P.x + P.w) + 4, h: P.h });
  if (hasTitle) regions.push({ kind: 'title', x: P.x, y: 0, w: P.w, h: P.y });

  // legend
  const named = legendItems.slice();
  if (fig.legend.reverse) named.reverse();
  if (fig.legend.show && named.length && !opts.noLegend) {
    const ls = fig.legend.size || fs, pos = fig.legend.pos, box = legendBox(ctx, named, { ls, cols: pos === 'below' ? fig.legend.cols || named.length : fig.legend.cols, fam, lw, styleOf: d => textStyleOf(fig, `legend:e:${d.name}`) }), m = fs * 0.5, th = fig.legend.title ? ls * 1.4 : 0;
    box.h += th;
    let lx, ly;
    if (pos === 'custom') { lx = Math.max(1, Math.min(W - box.w - 1, P.x + fig.legend.x * P.w - box.w)); ly = Math.max(1, Math.min(H - box.h - 1, P.y + fig.legend.y * P.h)); }
    else if (pos === 'outside') { lx = Math.min(W - box.w - 1, P.x + P.w + fs * 0.6 + (useY2 ? y2W : 0) + (cb ? cb.gap + cb.w + cb.lab + fs * 1.2 : 0)); ly = P.y; }
    else if (pos === 'below') { lx = Math.max(1, P.x + P.w / 2 - box.w / 2); ly = H - box.h - fs * 0.2; }
    else { lx = pos.endsWith('l') ? P.x + m : P.x + P.w - box.w - m; ly = pos.startsWith('t') ? P.y + m : P.y + P.h - box.h - m; }
    if (fig.legend.frame) { ctx.save(); ctx.fillStyle = fig.transparent ? 'rgba(255,255,255,0.85)' : (fig.background || '#fff'); ctx.strokeStyle = ink; ctx.lineWidth = lw * 0.6; ctx.fillRect(lx, ly, box.w, box.h); ctx.strokeRect(lx, ly, box.w, box.h); ctx.restore(); }
    if (th) TX('legend:title', fig.legend.title, lx + ls * 0.4, ly + ls * 0.75, { size: ls, family: fam, color: ink, weight: 'bold' });
    box.draw(lx, ly + th).forEach(e => texts.push({ ref: `legend:e:${e.name}`, text: e.name, ...e.r }));
    regions.push({ kind: 'legend', x: lx, y: ly, w: box.w, h: box.h });
  }

  // free text on the figure (position in fractions of the plot area)
  (fig.texts || []).forEach((t, k) => {
    // several lines (\n), monospace (metric boxes), a white semi-transparent box (F-ANN-04), rotation and the other text settings
    const size = t.size || fs, family = t.mono ? '"DejaVu Sans Mono", Menlo, Consolas, "Courier New", monospace' : fam;
    const r = TX(`item:${k}`, t.text ?? '', P.x + t.x * P.w, P.y + t.y * P.h, { size, family, color: ink, align: 'left', weight: 'normal', firstLine: true, box: t.box, boxLine: lw * 0.5 });
    regions.push({ kind: 'text', index: k, x: r.bbox.x, y: r.bbox.y, w: r.bbox.w, h: r.bbox.h });
  });

  if (selected) {
    const r = selected.kind === 'series' ? null : regions.find(g => g.kind === selected.kind && (g.index ?? null) === (selected.index ?? null));
    ctx.save(); ctx.strokeStyle = '#2f81f7'; ctx.lineWidth = 1; ctx.setLineDash([3, 2]);
    if (r?.seg) { ctx.lineWidth = 3; ctx.globalAlpha = 0.3; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(r.seg[0], r.seg[1]); ctx.lineTo(r.seg[2], r.seg[3]); ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 1; }
    else if (r) ctx.strokeRect(r.x, r.y, r.w, r.h);
    // shapes: square handles to drag an end, a corner or an edge
    if (r?.handles) { ctx.setLineDash([]); ctx.lineWidth = 1; r.handles.forEach(q => { if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return; ctx.fillStyle = '#ffffff'; ctx.fillRect(q.x - 2.6, q.y - 2.6, 5.2, 5.2); ctx.strokeRect(q.x - 2.6, q.y - 2.6, 5.2, 5.2); }); }
    if (selected.kind === 'series' && selected.row !== undefined && points[selected.index]) {
      const d = data.find(q => q.k === selected.index), i = d?.row ? d.row.indexOf(selected.row) : -1, q = i >= 0 ? points[selected.index][i] : null;
      if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) { ctx.setLineDash([2, 1.5]); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(5, (Number(pointStyleAt(d.s, selected.row)?.size) || d.s.size || 4) + 3), 0, 2 * Math.PI); ctx.stroke(); }
    } else if (selected.kind === 'series' && points[selected.index]) { ctx.lineWidth = 3; ctx.globalAlpha = 0.25; ctx.setLineDash([]); ctx.beginPath(); points[selected.index].forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke(); }
    ctx.restore();
  }
  return { regions, texts, points, plot: P, axes: { x: xa, y: ya, y2: y2a }, map: { X, Y, Y2 }, dropped, legendItems, zRange: zAll.length || opts.zRange ? [zLo, zHi] : null, cmap };
}

/** What is under (x, y) in figure points: a series (near its curve), the legend, a text, an axis, or the plot. */
export function hitTest(layout, x, y, tol = 4) {
  if (!layout) return null;
  const inR = r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  for (const kind of ['text', 'legend']) { const r = layout.regions.find(g => g.kind === kind && inR(g)); if (r) return { kind, index: r.index ?? null }; }
  const nearSeg = g => { const [ax, ay, bx, by] = g.seg, vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy, t = L > 0 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L)) : 0; return Math.hypot(ax + t * vx - x, ay + t * vy - y) <= tol + 1; };
  const sh = layout.regions.find(g => g.kind === 'shape' && !g.back && (g.seg ? nearSeg(g) : inR(g))); if (sh) return { kind: 'shape', index: sh.index };
  let best = null;
  layout.points.forEach((pts, k) => {
    if (!pts) return;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[i + 1];
      let d = Math.hypot(p.x - x, p.y - y);
      if (q) { const vx = q.x - p.x, vy = q.y - p.y, L = vx * vx + vy * vy; if (L > 0) { const t = Math.max(0, Math.min(1, ((x - p.x) * vx + (y - p.y) * vy) / L)); d = Math.min(d, Math.hypot(p.x + t * vx - x, p.y + t * vy - y)); } }
      if (d < tol && (!best || d < best.d)) best = { kind: 'series', index: k, d };
    }
  });
  if (best) return { kind: 'series', index: best.index };
  const band = layout.regions.find(g => g.kind === 'shape' && g.back && inR(g)); if (band) return { kind: 'shape', index: band.index };
  for (const kind of ['title', 'x', 'y', 'y2']) { const r = layout.regions.find(g => g.kind === kind && inR(g)); if (r) return { kind, index: null }; }
  const P = layout.plot;
  if (x >= P.x && x <= P.x + P.w && y >= P.y && y <= P.y + P.h) return { kind: 'plot', index: null };
  return { kind: 'page', index: null };
}

// ── multi-panel layouts ──────────────────────────────────────────────────────

export const LAYOUT_TYPES = Object.freeze({ stack: 'Stacked, shared x axis', grid: 'Grid', row: 'Side by side', inset: 'Inset' });

export function newLayout() {
  return { type: 'stack', cells: [], rows: 2, cols: 2, labels: true, labelStyle: '(a)', gap: 0.35, inset: { x: 0.52, y: 0.06, w: 0.42, h: 0.42 },
    // grid ratios and spacing (fractions of the mean cell), shared axes, figure title, one legend / colour bar for all panels
    wr: '', hr: '', wspace: 0, hspace: 0, shareX: 'none', shareY: 'none', suptitle: '', supAlign: 'center', supSize: null, legend: 'off', legendCols: 4, colorbar: false };
}
/** Id of an empty cell in a layout (F-LAYOUT-11). */
export const EMPTY_CELL = '__empty__';
const ratios = (text, n) => { const v = String(text || '').split(/[,;\s]+/).map(Number).filter(x => x > 0); return Array.from({ length: n }, (_, i) => v[i] || 1); };

/** Panel letter k (0-based) in the chosen style: (a), a, a), (A), A. */
export function panelLetter(k, style = '(a)') {
  const ch = String.fromCharCode(97 + (k % 26));
  return { '(a)': `(${ch})`, a: ch, 'a)': `${ch})`, '(A)': `(${ch.toUpperCase()})`, A: ch.toUpperCase(), '**a**': `**${ch}**` }[style] ?? `(${ch})`;
}

/**
 * Draw a layout page: several graphs' figures placed as stacked panels (one shared x axis), a grid, a row,
 * or an inset inside the first graph. getFigure(id) → figure. Returns { regions: [{ kind: 'panel', index, …rect }] }.
 */
export function drawLayout(ctx, page, getFigure, getSheet, W, H, opts = {}) {
  const L = { ...newLayout(), ...(page.layout || {}) };
  // empty cells stay as gaps; graphs that no longer exist are dropped
  const figs = L.cells.map(id => (String(id).startsWith(EMPTY_CELL) ? null : getFigure(id))).filter(f => f !== undefined);
  if (!page.transparent) { ctx.fillStyle = page.background || '#fff'; ctx.fillRect(0, 0, W, H); }
  const regions = [];
  if (!figs.some(Boolean)) return { regions, empty: true };
  const fsP = page.fontSize || figs.find(Boolean).fontSize || 9, famP = page.fontStack || page.font || 'Arial';
  const panel = (fig, k, x, y, w, h, extra = {}) => {
    ctx.save(); ctx.translate(x, y);
    const f = { ...fig, transparent: true, fontStack: page.fontStack || fig.fontStack };
    const lay = drawFigure(ctx, f, getSheet, w, h, { ...opts, ...extra, selected: null });
    if (L.labels && L.type !== 'inset') drawRich(ctx, panelLetter(k, L.labelStyle), lay.plot.x + (page.fontSize || fig.fontSize) * 0.45, lay.plot.y + (page.fontSize || fig.fontSize) * 0.85, { size: (page.fontSize || fig.fontSize) * 1.05, family: f.fontStack || 'Arial', color: '#000', weight: 'bold' });
    ctx.restore();
    regions.push({ kind: 'panel', index: k, x, y, w, h, plot: { ...lay.plot, x: lay.plot.x + x, y: lay.plot.y + y } });
    return lay;
  };
  const measure = (fig, w, h, extra = {}) => drawFigure(ctx, { ...fig, fontStack: page.fontStack || fig.fontStack }, getSheet, w, h, { ...extra, measureOnly: true });
  if (L.type === 'inset') {
    const base = panel(figs[0], 0, 0, 0, W, H);
    if (figs[1]) {
      const P = base.plot, r = { x: P.x + L.inset.x * P.w, y: P.y + L.inset.y * P.h, w: L.inset.w * P.w, h: L.inset.h * P.h };
      ctx.save(); ctx.fillStyle = page.transparent ? 'rgba(255,255,255,0.9)' : (page.background || '#fff'); ctx.fillRect(r.x, r.y, r.w, r.h); ctx.restore();
      const f = figs[1], k = 0.85;   // insets: slightly smaller text, legend only when asked for
      panel({ ...f, fontSize: f.fontSize * k, legend: { ...f.legend, show: Boolean(L.insetLegend) }, x: { ...f.x, labelSize: f.x.labelSize && f.x.labelSize * k, tickSize: f.x.tickSize && f.x.tickSize * k }, y: { ...f.y, labelSize: f.y.labelSize && f.y.labelSize * k, tickSize: f.y.tickSize && f.y.tickSize * k } }, 1, r.x, r.y, r.w, r.h, { compactTop: true });
    }
    return { regions };
  }
  const n = figs.length;
  const rows = L.type === 'stack' ? n : L.type === 'row' ? 1 : Math.max(1, Math.min(n, Number(L.rows) || 1));
  const cols = L.type === 'stack' ? 1 : L.type === 'row' ? n : Math.max(1, Math.ceil(n / rows));
  const at = k => ({ r: Math.floor(k / cols), c: k % cols });

  // figure title (suptitle, F-LAYOUT-06): several lines, left or centred
  const supLines = String(L.suptitle || '').split(/\\n|\n/).filter(t => t.trim() !== ''), supSize = Number(L.supSize) || fsP * 1.2;
  const top = supLines.length ? supLines.length * supSize * 1.3 + supSize * 0.4 : 0;
  // one legend for the whole figure (F-LAYOUT-09): entries of every panel, each name once
  const pre = figs.map(f => (f ? measure(f, W / cols, H / rows) : null));
  const seen = new Set(), items = [];
  if (L.legend !== 'off') pre.forEach(m => (m?.legendItems || []).forEach(it => { const key = `${it.name}|${it.col}|${it.s.type}|${it.s.symbol}`; if (!seen.has(key)) { seen.add(key); items.push(it); } }));
  const box = items.length ? legendBox(ctx, items, { ls: fsP, cols: L.legend === 'right' ? 1 : Math.max(1, Number(L.legendCols) || items.length), fam: famP, lw: page.lineWidth || 1 }) : null;
  const below = box && L.legend === 'below' ? box.h + fsP * 0.8 : 0, rightLeg = box && L.legend === 'right' ? box.w + fsP * 1.2 : 0;
  // one colour bar for all panels (F-LAYOUT-10): every map uses the joint z range
  const zs = pre.filter(m => m?.zRange).map(m => m.zRange), sharedCb = L.colorbar && zs.length > 0;
  const zRange = sharedCb ? [Math.min(...zs.map(z => z[0])), Math.max(...zs.map(z => z[1]))] : null;
  const cbTicks = sharedCb ? axisLayout({ dataMin: zRange[0], dataMax: zRange[1], target: 5, minorCount: 0 }).ticks.filter(v => v >= zRange[0] - 1e-12 && v <= zRange[1] + 1e-12) : [];
  const cbLab = sharedCb ? Math.max(0, ...cbTicks.map(v => richWidth(ctx, tickLabel(v, cbTicks[1] - cbTicks[0]), fsP, famP))) : 0;
  const cbLabel = sharedCb ? pre.find(m => m?.zRange)?.zLabel : '';
  const rightCb = sharedCb ? fsP * 0.8 + fsP * 0.7 + fsP * 0.4 + cbLab + (cbLabel ? fsP * 1.6 : 0) + 4 : 0;
  const shared = { ...(L.legend !== 'off' ? { noLegend: true } : {}), ...(sharedCb ? { noColorbar: true, zRange } : {}) };
  const IW = W - rightLeg - rightCb, IH = H - top - below;

  // shared axes (F-LAYOUT-03): one range per column / row (or for all), inner tick labels hidden
  const shX = L.type === 'stack' ? 'all' : L.shareX, shY = L.type === 'stack' ? 'none' : L.shareY;
  const union = (list, key) => { const v = list.filter(m => m && !m.cats).map(m => m[key]); return v.length ? { lo: Math.min(...v.map(a => Math.min(a[0], a[1]))), hi: Math.max(...v.map(a => Math.max(a[0], a[1]))) } : null; };
  const shareFor = k => {
    const { r, c } = at(k), out = {};
    if (shX !== 'none') out.shareX = union(pre.filter((_, j) => shX === 'all' || at(j).c === c), 'xr');
    if (shY !== 'none') out.shareY = union(pre.filter((_, j) => shY === 'all' || at(j).r === r), 'yr');
    const below2 = figs.some((f, j) => f && at(j).c === c && at(j).r > r);
    return { ...out, ...(shX !== 'none' && below2 ? { hideX: true } : {}), ...(shY !== 'none' && c > 0 ? { hideY: true } : {}) };
  };
  if (L.type === 'stack') {
    // the same left/right margins for every panel so the plot areas line up; x labels only on the bottom panel
    const hb = IH / n, ms = figs.map((f, k) => (f ? measure(f, IW, hb, { ...shared, ...shareFor(k), hideX: k < n - 1, compactTop: k > 0 }).margins : null));
    const ml = Math.max(...ms.filter(Boolean).map(m => m.l)), mr = Math.max(...ms.filter(Boolean).map(m => m.r));
    // heights so that every plot area is the same: the bottom panel also holds the x axis labels
    const each = Math.max(10, (IH - ms.reduce((t, m) => t + (m ? m.t + m.b : 0), 0)) / Math.max(1, ms.filter(Boolean).length));
    let y = top;
    figs.forEach((f, k) => { if (!f) { y += each; return; } const h = ms[k].t + each + ms[k].b; panel(f, k, 0, y, IW, h, { ...shared, ...shareFor(k), hideX: k < n - 1, compactTop: k > 0, margins: { l: ml, r: mr } }); y += h; });
  } else {
    // grid with width / height ratios (F-LAYOUT-02) and extra spacing as a fraction of the mean cell
    const wr = ratios(L.wr, cols), hr = ratios(L.hr, rows), gapW = (Number(L.wspace) || 0) * IW / cols, gapH = (Number(L.hspace) || 0) * IH / rows;
    const aw = IW - gapW * (cols - 1), ah = IH - gapH * (rows - 1), sw = wr.reduce((a, b) => a + b, 0), sh = hr.reduce((a, b) => a + b, 0);
    const cw = wr.map(v => aw * v / sw), rh = hr.map(v => ah * v / sh);
    const cx = cw.map((_, c) => cw.slice(0, c).reduce((a, b) => a + b, 0) + gapW * c), ry = rh.map((_, r) => top + rh.slice(0, r).reduce((a, b) => a + b, 0) + gapH * r);
    // per column the same left / right margin, per row the same top / bottom margin, so plot areas line up
    const ms = figs.map((f, k) => (f ? measure(f, cw[at(k).c], rh[at(k).r], { ...shared, ...shareFor(k) }).margins : null));
    const colM = cw.map((_, c) => { const m = ms.filter((x, k) => x && at(k).c === c); return m.length ? { l: Math.max(...m.map(x => x.l)), r: Math.max(...m.map(x => x.r)) } : {}; });
    const rowM = rh.map((_, r) => { const m = ms.filter((x, k) => x && at(k).r === r); return m.length ? { t: Math.max(...m.map(x => x.t)), b: Math.max(...m.map(x => x.b)) } : {}; });
    figs.forEach((f, k) => { if (!f) return; const { r, c } = at(k); panel(f, k, cx[c], ry[r], cw[c], rh[r], { ...shared, ...shareFor(k), margins: { ...colM[c], ...rowM[r] } }); });
  }
  if (supLines.length) {
    const plots = regions.filter(g => g.kind === 'panel').map(g => g.plot), x0 = Math.min(...plots.map(p => p.x)), x1 = Math.max(...plots.map(p => p.x + p.w));
    supLines.forEach((t, i) => drawRich(ctx, t, L.supAlign === 'left' ? x0 : (x0 + x1) / 2, supSize * (0.85 + i * 1.3), { size: supSize, family: famP, color: '#000', align: L.supAlign === 'left' ? 'left' : 'center', weight: i === 0 ? 'bold' : 'normal' }));
    regions.push({ kind: 'suptitle', x: 0, y: 0, w: W, h: top });
  }
  const plots = regions.filter(g => g.kind === 'panel').map(g => g.plot);
  const py0 = Math.min(...plots.map(p => p.y)), py1 = Math.max(...plots.map(p => p.y + p.h)), px0 = Math.min(...plots.map(p => p.x)), px1 = Math.max(...plots.map(p => p.x + p.w));
  if (sharedCb) {
    // the bar spans the panels that hold maps or coloured points
    const mp = regions.filter(g => g.kind === 'panel' && figs[g.index] && pre[g.index]?.zRange).map(g => g.plot), py0 = Math.min(...mp.map(p => p.y)), py1 = Math.max(...mp.map(p => p.y + p.h));
    const cmap = pre.find(m => m?.zRange)?.cmap || 'viridis', bw = fsP * 0.8, bx = IW + fsP * 0.7, nseg = 64, zt = v => (zRange[1] > zRange[0] ? (v - zRange[0]) / (zRange[1] - zRange[0]) : 0.5);
    for (let i = 0; i < nseg; i++) { ctx.fillStyle = mapColour((i + 0.5) / nseg, cmap); ctx.fillRect(bx, py1 - (py1 - py0) * (i + 1) / nseg, bw, (py1 - py0) / nseg + 0.3); }
    ctx.strokeStyle = '#000'; ctx.lineWidth = (page.lineWidth || 1) * 0.6; ctx.strokeRect(bx, py0, bw, py1 - py0);
    cbTicks.forEach(v => { const yy = py1 - zt(v) * (py1 - py0); ctx.beginPath(); ctx.moveTo(bx + bw - fsP * 0.25, yy); ctx.lineTo(bx + bw, yy); ctx.stroke(); drawRich(ctx, tickLabel(v, cbTicks[1] - cbTicks[0]), bx + bw + fsP * 0.3, yy, { size: fsP, family: famP, color: '#000' }); });
    if (cbLabel) drawRich(ctx, cbLabel, bx + bw + fsP * 0.6 + cbLab + fsP * 0.7, (py0 + py1) / 2, { size: fsP * 1.1, family: famP, color: '#000', align: 'center', rotate: Math.PI / 2 });
    regions.push({ kind: 'colorbar', x: bx, y: py0, w: rightCb, h: py1 - py0 });
  }
  if (box) {
    const lx = L.legend === 'below' ? Math.max(0, (px0 + px1) / 2 - box.w / 2) : W - box.w - fsP * 0.3, ly = L.legend === 'below' ? H - box.h - fsP * 0.2 : (py0 + py1) / 2 - box.h / 2;
    box.draw(lx, ly);
    regions.push({ kind: 'legend', x: lx, y: ly, w: box.w, h: box.h });
  }
  return { regions };
}

// ── polar plots ──────────────────────────────────────────────────────────────

/** Polar plot: x is the angle (degrees, 0° at the right, counter-clockwise), y the radius. */
export function drawPolar(ctx, fig, getSheet, W, H, opts = {}) {
  const { colours = ['#1f77b4'], selected = null } = opts;
  const fam = fig.fontStack || fig.font || 'Arial', fs = fig.fontSize, lw = fig.lineWidth, ink = '#000';
  const data = seriesData(fig, getSheet).filter(d => d.s.visible !== false);
  if (!fig.transparent) { ctx.fillStyle = fig.background || '#fff'; ctx.fillRect(0, 0, W, H); }
  const rmaxData = Math.max(0, ...data.flatMap(d => d.y.map(Math.abs)));
  const ra = axisLayout({ dataMin: 0, dataMax: rmaxData || 1, min: 0, max: Number.isFinite(fig.y.max) ? fig.y.max : null, step: fig.y.step, minorCount: 0 });
  const R = Math.max(10, Math.min(W, H) / 2 - fs * 2.6), cx = W / 2, cy = H / 2 + (fig.title ? fs * 0.6 : 0);
  const rad = deg => deg * Math.PI / 180, pt = (th, r) => ({ x: cx + (r / ra.hi) * R * Math.cos(rad(th)), y: cy - (r / ra.hi) * R * Math.sin(rad(th)) });
  // grid: circles at the radial ticks, spokes every 30°
  ctx.save(); ctx.strokeStyle = '#cfcfcf'; ctx.lineWidth = lw * 0.5; ctx.setLineDash([2, 2]);
  ra.ticks.forEach(v => { if (v <= 0 || v >= ra.hi) return; ctx.beginPath(); ctx.arc(cx, cy, v / ra.hi * R, 0, Math.PI * 2); ctx.stroke(); });
  for (let a = 0; a < 360; a += 30) { const q = pt(a, ra.hi); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(q.x, q.y); ctx.stroke(); }
  ctx.restore();
  ctx.strokeStyle = ink; ctx.lineWidth = fig.frameWidth || lw; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  for (let a = 0; a < 360; a += 30) { const q = pt(a, ra.hi * 1.1); drawRich(ctx, `${a}°`, q.x, q.y, { size: fs, family: fam, color: ink, align: 'center' }); const t1 = pt(a, ra.hi), t2 = pt(a, ra.hi * 0.97); ctx.beginPath(); ctx.moveTo(t1.x, t1.y); ctx.lineTo(t2.x, t2.y); ctx.stroke(); }
  ra.ticks.forEach(v => { if (v <= 0 || v >= ra.hi) return; const q = pt(fig.polarLabelAngle ?? 15, v); drawRich(ctx, tickLabel(v, ra.step), q.x + fs * 0.15, q.y - fs * 0.45, { size: fs * 0.85, family: fam, color: '#444' }); });
  if (fig.title) drawText(ctx, fig.title, W / 2, fs * 0.9 + 1, { size: fs * 1.2, family: fam, color: ink, align: 'center', weight: 'bold' }, textStyleOf(fig, 'title'));
  const points = [], regions = [];
  data.forEach(d => {
    const s = d.s, col = s.color || colours[d.k % colours.length], pts = d.x.map((th, i) => pt(th, d.y[i]));
    points[d.k] = pts;
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = Number(s.width) || lw * 1.2; ctx.setLineDash((DASHES[s.dash] || []).map(v => v * ctx.lineWidth));
    if (s.type !== 'scatter') { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); if (s.closed) ctx.closePath(); ctx.stroke(); }
    ctx.setLineDash([]);
    if (s.type === 'scatter' || s.type === 'linesym') pts.forEach(p => { symbolPath(ctx, s.symbol, p.x, p.y, s.size || 4); if (s.fill) ctx.fill(); ctx.stroke(); });
  });
  const named = data.filter(d => d.name);
  if (fig.legend.show && named.length) {
    const ls = fig.legend.size || fs, rowH = ls * 1.45, colW = Math.max(...named.map(d => richWidth(ctx, d.name, ls, fam))) + ls * 3.4, lx = W - colW - 2, ly = 2;
    named.forEach((d, r) => { const y = ly + rowH * (r + 0.5); ctx.strokeStyle = d.s.color || colours[d.k % colours.length]; ctx.lineWidth = lw * 1.2; ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + ls * 2.2, y); ctx.stroke(); drawRich(ctx, d.name, lx + ls * 2.6, y, { size: ls, family: fam, color: ink }); });
    regions.push({ kind: 'legend', x: lx, y: ly, w: colW, h: named.length * rowH });
  }
  if (selected?.kind === 'series' && points[selected.index]) { ctx.save(); ctx.strokeStyle = '#2f81f7'; ctx.globalAlpha = 0.25; ctx.lineWidth = 3; ctx.beginPath(); points[selected.index].forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke(); ctx.restore(); }
  return { regions, points, plot: { x: cx - R, y: cy - R, w: 2 * R, h: 2 * R }, polar: true, dropped: 0, axes: {}, map: {} };
}
