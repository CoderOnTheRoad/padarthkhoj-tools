// One-click figure recipes for the Data Plotter: general plot types (parity, profile with group bands, heat map by two
// categories, …) that take any columns, mapped to roles by kind (number / several numbers / category). They began as
// the templates T01–T24 of the SAC plotter brief; those ids stay as tags. A recipe returns ordinary graphs (and a
// layout page) built from the plotter's own plot types and options, in a style: Neutral, or "SAC paper" (the study's
// §8 house style: its colours, fonts, frame and metal order). The data sheets are never changed:
// anything a recipe has to compute (sorted copies, residuals, melted or pivoted tables, fitted curves, formula
// grids) goes into new sheets. Every result stays fully editable afterwards.

import { colLetter } from './dataImport.js';
import { newFigure, newLayout, newSeries, plainLabel } from './plotCore.js';
import { ORDER_PRESETS, levels, melt, sortIndex } from './dataTransform.js';
import { evalGrid, regressionMetrics } from './plotStats.js';
import { compileModel, fitModel } from './plotAnalysis.js';
import { d5Starter, newSchematic } from './plotSchematic.js';

/** House style of the study (§8 of the brief): exact colours, line widths and font sizes. */
export const SAC_STYLE = Object.freeze({
  model: Object.freeze({ MLR: '#2a78d6', SVR: '#eb6834', RFR: '#1baf7a', Symbolic: '#eda100' }),
  metal: Object.freeze({ V: '#6250d6', Cr: '#2a78d6', Mn: '#1baf7a', Fe: '#eda100', Co: '#eb6834', Ni: '#e34948', Cu: '#8a5a2b' }),
  site: Object.freeze({ C4: '#2a78d6', N4: '#eb6834', N3C: '#1baf7a', N2C2: '#eda100', NC3: '#e87ba4', pc_system: '#008300', pc_amine: '#6250d6', tcnq: '#e34948' }),
  train: '#cfcfcb', muted: '#52514e', ref: '#8a8985', band: '#eeeeec', ink: '#0b0b0b', lightBlue: '#86b6ef', darkBlue: '#0d366b', red: '#e34948',
  font: 'DejaVu Sans', fontSize: 9, titleSize: 10.5, rightTitleSize: 8, metricSize: 7.5, suptitleSize: 11,
  lineWidth: 1.1, refWidth: 1, spineWidth: 0.8, edgeWidth: 0.5,
});
// ── recipe styles ─────────────────────────────────────────────────────────────
// Recipes are built inside a style. 'sac' = the study's look (§8 colours by model / metal / site name, DejaVu Sans
// 9 pt, open frame, metal order V → Cu); 'neutral' = the plotter's defaults, colours by place, the data's own order.
export const RECIPE_STYLES = Object.freeze({ neutral: 'Neutral', sac: 'SAC paper' });
const NEUTRAL = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf'];
let STYLE = 'sac', SEEN = [];
/** Run fn with recipes in a style ('sac' or 'neutral'); colours by place restart for each build. */
export function withRecipeStyle(style, fn) {
  const was = [STYLE, SEEN]; STYLE = style === 'neutral' ? 'neutral' : 'sac'; SEEN = [];
  try { return fn(); } finally { [STYLE, SEEN] = was; }
}
export const recipeStyle = () => STYLE;
const sacOnly = (sacValue, neutralValue) => (STYLE === 'sac' ? sacValue : neutralValue);
/** Colours for categories that are not in the study's palettes (fixed by the category's place, never by plot position). */
const FALLBACK = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948', '#8a5a2b', '#0d366b'];
const MODEL_ALIASES = { sym: 'Symbolic', symbolic: 'Symbolic', mlr: 'MLR', svr: 'SVR', rfr: 'RFR' };

/** Colour of a category value: model, metal or site-type colour of §8, else a fixed fallback by its place in `all`. */
export function sacColour(value, all = []) {
  const v = String(value ?? ''), m = MODEL_ALIASES[v.toLowerCase()] || v;
  if (STYLE === 'neutral') {   // by place: in the list given, else in the order first asked for during this build
    let k = all.indexOf(v); if (k < 0) { k = SEEN.indexOf(v); if (k < 0) { SEEN.push(v); k = SEEN.length - 1; } }
    return NEUTRAL[k % NEUTRAL.length];
  }
  const c = SAC_STYLE.model[m] || SAC_STYLE.metal[v] || SAC_STYLE.site[v];
  if (c) return c;
  const k = all.indexOf(v);
  return FALLBACK[(k < 0 ? [...v].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) : k) % FALLBACK.length];
}
/** pred_MLR → MLR, y_sym → Symbolic, delta_y_RFR → RFR, err_SVR → SVR. */
export function modelName(colName) {
  const s = String(colName ?? '').replace(/^(pred|y_pred|delta_y|abs_err|abs_error|err|error|residual|res|y)[_\s]+/i, '');
  return MODEL_ALIASES[s.toLowerCase()] || s || String(colName ?? '');
}
/** The study's category order that contains every value (metals, sites, models, sets), else null. */
export function presetOrder(values) {
  if (STYLE === 'neutral') return null;   // neutral: the data's own order (or the column's category order)
  const v = [...new Set(values.filter(x => x !== null && x !== undefined && x !== '').map(String))];
  if (!v.length) return null;
  for (const p of Object.values(ORDER_PRESETS)) if (v.every(x => p.order.includes(x))) return p.order.slice();
  if (v.every(x => SAC_STYLE.model[MODEL_ALIASES[x.toLowerCase()] || x])) return ORDER_PRESETS.models.order.slice();
  return null;
}

// ── small helpers ────────────────────────────────────────────────────────────
const uid = () => Math.random().toString(36).slice(2, 9);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const truthy = v => v === true || v === 1 || /^(true|yes|1)$/i.test(String(v ?? '').trim());
const isText = c => Boolean(c && (c.text || c.values.some(v => typeof v === 'string' && v !== '')));
const fmt = (v, d = 3) => (isNum(v) ? v.toFixed(d).replace('-', '−') : '—');
const signed = (v, d = 3) => (isNum(v) ? `${v > 0 ? '+' : ''}${v.toFixed(d)}`.replace('-', '−') : '—');
/** A new column in the plotter's format. */
function col(name, values, o = {}) {
  const text = o.text ?? values.some(v => typeof v === 'string' && v !== '');
  return { name, units: o.units || '', comment: o.comment || '', role: o.role || (text ? 'L' : 'Y'), values, formula: '', ...(text ? { text: true } : {}), ...(o.order ? { order: o.order } : {}), ...(o.bool ? { bool: true } : {}) };
}
const sheet = (name, columns) => ({ id: uid(), name, columns });
const L = (sh, name) => { const k = sh.columns.findIndex(c => c.name === name); return k < 0 ? '' : colLetter(k); };
const C = (sh, name) => sh?.columns.find(c => c.name === name) || null;
/** A copy of a column (values copied), with the study's category order when it fits. */
const copyCol = (c, name = c.name) => { const order = c.order || (isText(c) ? presetOrder(c.values) : null); return { ...c, name, values: c.values.slice(), ...(order ? { order } : {}), ...(c.mask ? { mask: c.mask.slice() } : {}) }; };
/** A row-reordered copy of a sheet (rows = list of row indices). */
function reorder(sh, rows, name) {
  return sheet(name, sh.columns.map(c => ({ ...copyCol(c), values: rows.map(i => c.values[i]), ...(c.mask ? { mask: rows.map(i => c.mask[i]) } : {}) })));
}
const extent = arrs => { const v = arrs.flat().filter(isNum); return v.length ? [Math.min(...v), Math.max(...v)] : [0, 1]; };
const padded = ([lo, hi], f = 0.05) => { const d = (hi - lo || Math.abs(hi) || 1) * f; return [lo - d, hi + d]; };
const round = v => +v.toPrecision(4);
const uniq = vals => [...new Set(vals.filter(v => v !== null && v !== undefined && v !== '').map(String))];
const tag = k => `(${String.fromCharCode(97 + k)})`;

/** A figure in the house style (§8): open frame, outward ticks, DejaVu Sans 9 pt, grey spines. */
export function sacFigure(o = {}) {
  const S = SAC_STYLE, f = newFigure();
  if (STYLE === 'neutral') {   // the plotter's own look, at the recipe's size
    Object.assign(f, { page: 'custom', widthCm: o.w ?? 10, heightCm: o.h ?? 8, style: 'neutral' });
    ['x', 'y'].forEach(a => { f[a].label = ''; });
    f.legend = { ...f.legend, show: true, pos: 'tr', frame: false };
    f.shapes = []; f.texts = [];
    return f;
  }
  Object.assign(f, { page: 'custom', widthCm: o.w ?? 10, heightCm: o.h ?? 8, font: S.font, fontSize: S.fontSize, lineWidth: S.lineWidth, frameWidth: S.spineWidth, spineColor: S.muted,
    titleLeftSize: S.titleSize, titleRightSize: S.rightTitleSize, titleRightColor: S.muted, style: 'sac' });
  ['x', 'y'].forEach(a => Object.assign(f[a], { mirror: 'off', ticks: 'out', minor: 0, label: '' }));
  f.legend = { ...f.legend, show: true, pos: 'tr', frame: false };
  f.shapes = []; f.texts = [];
  return f;
}
const graph = (name, figure) => ({ id: uid(), name, figure });
const S_ = (sh, x, y, o = {}) => ({ ...newSeries(sh.id, x, y, 0, ['#000000']), width: null, ...o });
const scatter = (sh, x, y, colour, o = {}) => S_(sh, x, y, { type: 'scatter', color: colour, fillColor: colour, symbol: 'circle', size: 3.6, fill: true, edge: '#ffffff', edgeWidth: SAC_STYLE.edgeWidth, ...o });
const diag = () => ({ kind: 'diag', c: 0, color: SAC_STYLE.ref, width: SAC_STYLE.refWidth, dash: 'dash' });
const hline = (y, o = {}) => ({ kind: 'hline', y1: y, color: SAC_STYLE.ref, width: SAC_STYLE.refWidth, dash: 'dash', ...o });
const vline = (x, o = {}) => ({ kind: 'vline', x1: x, color: SAC_STYLE.ref, width: SAC_STYLE.refWidth, dash: 'dash', ...o });
/** A layout page of graphs (grid, row or stack) in the house style. */
function layoutPage(name, cells, o = {}) {
  const f = sacFigure({ w: o.w ?? 17.8, h: o.h ?? 12 });
  f.layout = { ...newLayout(), type: o.type || 'grid', rows: o.rows || 1, cols: o.cols || cells.length, cells, labels: false, legend: o.legend || 'off', legendCols: o.legendCols || 4,
    colorbar: Boolean(o.colorbar), shareX: o.shareX || 'none', shareY: o.shareY || 'none', suptitle: o.suptitle || '', supAlign: o.supAlign || 'center', supSize: SAC_STYLE.suptitleSize, wr: o.wr || '', hr: o.hr || '', wspace: o.wspace ?? 0, hspace: o.hspace ?? 0 };
  return graph(name, f);
}
const metricsLine = (r, keys = ['R2', 'MAE', 'RMSE']) => keys.map(k => `${k === 'R2' ? 'R²' : k} = ${fmt(r[k])}`).join('   ');

// ── column roles ─────────────────────────────────────────────────────────────
// kind: 'num' one numeric column · 'nums' several numeric columns · 'text' a text (category) column · 'any' any column
// sheet: 0 = the main sheet, 1 = the second sheet (T03)
const R = (key, label, kind, guess = [], o = {}) => ({ key, label, kind, guess, optional: false, sheet: 0, ...o });
const ACTUAL = [/^actual$/i, /^y$/i, /^y_true$/i, /^target$/i, /^dft$/i, /^true$/i];
const PREDS = [/^pred_/i, /^y_(mlr|svr|rfr|sym|symbolic)$/i, /^y_pred/i];
const METAL = [/^metal_name$/i, /^metal$/i, /^element$/i];
const SITE = [/^type_name$/i, /^site(_type)?$/i, /^type$/i];
const SET = [/^set$/i, /^split$/i, /^subset$/i];
const SYSTEM = [/^system$/i, /^name$/i, /^label$/i, /^id$/i];

// General name hints (any dataset), tried after a recipe's own patterns.
const HINTS = {
  target: [/^(y_?)?(true|actual|target|observed|obs|measured|exp|experimental|reference|ref|truth)$/i, /actual|target|observ|measur|truth|^true/i],
  pred: [/pred|forecast|estimat|y_?hat|_hat$|fitted|^fit[_\s]|[_\s]fit$|^model[_\s]|^calc|calculated/i],
  err: [/err|resid|delta|diff|dev/i],
  name: [/^(name|label|id|feature|variable|item|sample|system|descriptor)s?$/i, /name|label|feature|sample|system/i],
  cat: [/^(group|class|category|cat|type|kind|family|set|split|model|method)$/i, /group|class|categor|type|kind|family/i],
};
const HINTS_OF = { actual: 'target', actual2: 'target', y: 'target', c: 'target', value: 'target', preds: 'pred', preds2: 'pred', pred: 'pred', errs: 'err', lines: '', values: '', label: 'name', feature: 'name', group: 'cat', cat: 'cat', row: 'cat', colk: 'cat', model: 'cat', set: 'cat' };
const nLevels = c => new Set(c.values.filter(v => v !== null && v !== undefined && v !== '').map(String)).size;

/**
 * Guess the column of every role. A column is used once. Order: (1) the recipe's own name patterns and the general
 * hints; (2) for roles still empty and not optional, by kind: a category-like text column (2…30 values; for names one
 * value per row), a number column (Y / X role first), and last the remaining numbers for multi-column roles.
 * strict: names only (used for suggestions). why: an object filled with { role: 'name' | 'kind' }.
 * Returns { [role]: name } with arrays for 'nums' roles; roles with no match are '' (or []).
 */
export function guessRoles(recipe, sheets, { strict = false, why = null } = {}) {
  const used = new Set(), out = {}, W = why || {};
  const ok = (c, kind) => (kind === 'text' ? isText(c) : kind === 'num' || kind === 'nums' ? !isText(c) && c.values.some(isNum) : true);
  const colsOf = r => (sheets[r.sheet || 0] ? sheets[r.sheet || 0].columns : []), key = (r, n) => `${r.sheet || 0}:${n}`;
  const free = (r, c, kind) => ok(c, kind) && !used.has(key(r, c.name));
  const take = (r, c) => used.add(key(r, c.name));
  const pats = r => [...(r.guess || []), ...(HINTS[HINTS_OF[r.key]] || [])];
  // 1. names
  recipe.roles.forEach(r => {
    const cols = colsOf(r);
    if (r.kind === 'nums') {
      let hit = [];
      for (const re of pats(r)) { hit = cols.filter(c => re.test(c.name || '') && free(r, c, 'num')); if (hit.length) break; }
      hit.forEach(c => take(r, c)); out[r.key] = hit.map(c => c.name); if (hit.length) W[r.key] = 'name';
      return;
    }
    let found = null;
    for (const re of pats(r)) { found = cols.find(c => re.test(c.name || '') && free(r, c, r.kind)); if (found) break; }
    if (found) { take(r, found); W[r.key] = 'name'; }
    out[r.key] = found ? found.name : '';
  });
  if (strict) return out;
  // 2. single columns by kind
  recipe.roles.forEach(r => {
    if (r.optional || r.kind === 'nums' || out[r.key]) return;
    const cols = colsOf(r).filter(c => free(r, c, r.kind)), n = Math.max(0, ...colsOf(r).map(c => c.values.length));
    let found;
    if (r.kind === 'text') {
      const nameLike = HINTS_OF[r.key] === 'name';
      found = cols.find(c => (nameLike ? nLevels(c) === n : nLevels(c) >= 2 && nLevels(c) <= Math.min(30, Math.max(2, n - 1)))) || cols[0] || null;
    } else if (r.kind === 'num') {
      const want = ['x', 'pc'].includes(r.key) ? 'X' : 'Y';
      found = cols.find(c => c.role === want) || cols[0] || null;
    } else found = cols[0] || null;
    if (found) { take(r, found); out[r.key] = found.name; W[r.key] = 'kind'; }
  });
  // 3. multi-column roles: the numbers left (X columns only when nothing else is left)
  recipe.roles.forEach(r => {
    if (r.optional || r.kind !== 'nums' || out[r.key]?.length) return;
    const cols = colsOf(r).filter(c => free(r, c, 'num')), notX = cols.filter(c => c.role !== 'X'), pick = notX.length ? notX : cols;
    pick.forEach(c => take(r, c)); out[r.key] = pick.map(c => c.name); if (pick.length) W[r.key] = 'kind';
  });
  return out;
}
/** Problems with a mapping (missing roles, wrong kinds), as plain sentences; [] when the recipe can be built. */
export function checkRoles(recipe, sheets, map) {
  const out = [];
  if (recipe.sheets === 2 && !sheets[1]) out.push('Choose the second sheet.');
  recipe.roles.forEach(r => {
    const sh = sheets[r.sheet || 0], v = map[r.key];
    const names = r.kind === 'nums' ? (Array.isArray(v) ? v : []) : v ? [v] : [];
    if (!names.length) { if (!r.optional) out.push(`Choose ${r.label.toLowerCase()}.`); return; }
    names.forEach(n => { const c = C(sh, n); if (!c) out.push(`No column “${n}”.`); else if ((r.kind === 'num' || r.kind === 'nums') && !c.values.some(isNum)) out.push(`“${n}” has no numbers.`); });
  });
  return out;
}

// ── shared building blocks ───────────────────────────────────────────────────
/** Model panels of a parity plot (T01, T03): train grey and small, other sets in the model colour with a black edge. */
function parityPanels(sh, map, o) {
  const A = map.actual, preds = map.preds, SETC = map.set ? C(sh, map.set) : null;
  const sets = SETC ? levels(SETC.values, presetOrder(SETC.values) || ORDER_PRESETS.sets.order) : [];
  const tol = Number(o.tol ?? 0.2), lim = padded(extent([C(sh, A).values, ...preds.map(p => C(sh, p).values)]));
  return preds.map((p, k) => {
    const m = modelName(p), mc = sacColour(m), f = sacFigure({ w: 8.5, h: 8.5 });
    Object.assign(f, { aspect: 'equal', sameRange: true, titleLeft: `${tag(k + (o.tagOffset || 0))} ${m}`, titleRight: o.suffix || '' });
    Object.assign(f.x, { label: o.xLabel || sacOnly('Actual', plainLabel(A)), min: round(lim[0]), max: round(lim[1]) }); Object.assign(f.y, { label: o.yLabel || 'Predicted', min: round(lim[0]), max: round(lim[1]) });
    f.shapes = [...(tol > 0 ? [{ kind: 'tolband', t: tol, c: 0, color: SAC_STYLE.ref, opacity: 0.1 }] : []), diag()];
    if (SETC) {
      sets.forEach(v => {
        const train = /^train/i.test(v);
        f.series.push(scatter(sh, L(sh, A), L(sh, p), train ? SAC_STYLE.train : mc, { group: { col: L(sh, map.set), value: v }, label: plainLabel(v.charAt(0).toUpperCase() + v.slice(1)), size: train ? 2.8 : 4, edge: train ? '#ffffff' : SAC_STYLE.ink, edgeWidth: train ? 0.3 : SAC_STYLE.edgeWidth }));
      });
    } else f.series.push(scatter(sh, L(sh, A), L(sh, p), mc, { label: m }));
    // a metrics box per subset (computed from the data each time it is drawn)
    const lines = SETC ? sets.map(v => `[${v}] ${(v.charAt(0).toUpperCase() + v.slice(1)).padEnd(8)} R²={R2:.3f}  MAE={MAE:.3f}`) : ['R² = {R2:.3f}', 'MAE = {MAE:.3f}', 'RMSE = {RMSE:.3f}'];
    f.texts.push({ text: '', x: 0.03, y: 0.03, size: SAC_STYLE.metricSize, mono: true, box: true, template: lines.join('\\n'), metrics: { sheet: sh.id, act: L(sh, A), pred: L(sh, p), by: SETC ? L(sh, map.set) : '', tol } });
    f.legend = { ...f.legend, show: Boolean(SETC), pos: 'br', size: SAC_STYLE.metricSize };
    return graph(`${o.prefix || ''}${m}`, f);
  });
}
/** Grid shape for n panels: 1 × n up to 3, else 2 rows. */
const gridOf = n => (n <= 3 ? { rows: 1, cols: n } : { rows: 2, cols: Math.ceil(n / 2) });
/** Rows of a sheet sorted by the study's order of a category column (stable), with an index column 1…n. */
function profileSheet(sh, map, name) {
  const G = C(sh, map.group), order = presetOrder(G.values) || levels(G.values);
  const rows = map.x ? Array.from({ length: G.values.length }, (_, i) => i) : sortIndex(G.values.length, [{ values: G.values, dir: 1, order }]);
  const out = reorder(sh, rows, name);
  if (!map.x) { out.columns.unshift(col('index', rows.map((_, i) => i + 1), { role: 'X' })); }
  C(out, map.group).order = order;
  return out;
}

// ── the recipes ──────────────────────────────────────────────────────────────
export const RECIPE_GROUPS = Object.freeze({ compare: 'Compare predicted with actual', profile: 'Profiles along rows', category: 'Values by category', relations: 'Relations between columns', ranking: 'Ranking and importance', schematic: 'Drawings', mine: 'My recipes' });

export const RECIPES = [
  {
    id: 'T01', group: 'compare', type: 'Parity plot', variant: 'One panel per prediction column', name: 'Parity plot — one panel per prediction column', figures: 'F03, F09, M1',
    text: 'Y = x for each prediction column: a ±tolerance band, an optional subset column (the first, e.g. train, grey and small), a metrics box per subset, equal aspect and the same limits in every panel.',
    roles: [R('actual', 'Target (actual values)', 'num', ACTUAL, { fallbackFirst: true }), R('preds', 'Predictions (one or more columns)', 'nums', PREDS), R('set', 'Subset (e.g. train / test)', 'text', SET, { optional: true })],
    params: [{ key: 'tol', label: 'Tolerance band ±', type: 'number', value: 0.2 }],
    build(sheets, map, p) {
      const sh = sheets[0], panels = parityPanels(sh, map, p), g = gridOf(panels.length);
      if (panels.length === 1) return { graphs: panels };
      return { graphs: [...panels, layoutPage('Parity', panels.map(q => q.id), { ...g, w: 8.6 * g.cols, h: 8.6 * g.rows })] };
    },
  },
  {
    id: 'T02', group: 'compare', type: 'Parity plot', variant: 'Points coloured by a category', name: 'Parity plot — points coloured by a category', figures: 'fig1',
    text: 'One parity panel per prediction column in a row, points coloured by a category, one legend at the right.',
    roles: [R('actual', 'Target (actual values)', 'num', ACTUAL, { fallbackFirst: true }), R('preds', 'Predictions (one or more columns)', 'nums', PREDS), R('cat', 'Colour by', 'text', [...SITE, ...METAL])],
    params: [{ key: 'tol', label: 'Tolerance band ±', type: 'number', value: 0 }],
    build([sh], map, p) {
      const G = C(sh, map.cat), cats = levels(G.values, presetOrder(G.values)), lim = padded(extent([C(sh, map.actual).values, ...map.preds.map(q => C(sh, q).values)]));
      const panels = map.preds.map((q, k) => {
        const m = modelName(q), f = sacFigure({ w: 6, h: 6 });
        Object.assign(f, { aspect: 'equal', sameRange: true, titleLeft: `${tag(k)} ${m}` });
        Object.assign(f.x, { label: sacOnly('Actual', plainLabel(map.actual)), min: round(lim[0]), max: round(lim[1]) }); Object.assign(f.y, { label: k ? '' : 'Predicted', min: round(lim[0]), max: round(lim[1]) });
        f.shapes = [...(Number(p.tol) > 0 ? [{ kind: 'tolband', t: Number(p.tol), color: SAC_STYLE.ref, opacity: 0.1 }] : []), diag()];
        cats.forEach(v => f.series.push(scatter(sh, L(sh, map.actual), L(sh, q), sacColour(v, cats), { group: { col: L(sh, map.cat), value: v }, label: plainLabel(v), size: 3.4 })));
        f.legend.show = false;
        return graph(m, f);
      });
      return { graphs: [...panels, layoutPage('Parity by category', panels.map(g => g.id), { type: 'row', rows: 1, cols: panels.length, legend: 'right', w: 5.2 * panels.length + 2.5, h: 6 })] };
    },
  },
  {
    id: 'T03', group: 'compare', type: 'Parity plot', variant: 'Two sheets compared (two rows)', name: 'Parity plot — two sheets compared (two rows)', figures: 'B_yours_vs_independent', sheets: 2,
    text: 'Top row: parity plots of the first sheet; bottom row: the same from a second sheet, on the same limits.',
    roles: [R('actual', 'Target (sheet 1)', 'num', ACTUAL, { fallbackFirst: true }), R('preds', 'Predictions (sheet 1)', 'nums', PREDS),
      R('actual2', 'Target (sheet 2)', 'num', ACTUAL, { sheet: 1, fallbackFirst: true }), R('preds2', 'Predictions (sheet 2)', 'nums', PREDS, { sheet: 1 })],
    params: [{ key: 'name1', label: 'Top row name', type: 'text', value: 'sheet 1', sac: 'yours' }, { key: 'name2', label: 'Bottom row name', type: 'text', value: 'sheet 2', sac: 'independent' }, { key: 'tol', label: 'Tolerance band ±', type: 'number', value: 0.2 }],
    build([a, b], map, p) {
      const n = Math.max(map.preds.length, map.preds2.length);
      const top = parityPanels(a, { actual: map.actual, preds: map.preds }, { ...p, suffix: p.name1 || 'sheet 1', prefix: `${p.name1 || 'A'} ` });
      const bottom = parityPanels(b, { actual: map.actual2, preds: map.preds2 }, { ...p, suffix: p.name2 || 'sheet 2', prefix: `${p.name2 || 'B'} `, tagOffset: n });
      // both rows on the same limits
      const lim = [Math.min(...[...top, ...bottom].map(g => g.figure.x.min)), Math.max(...[...top, ...bottom].map(g => g.figure.x.max))];
      [...top, ...bottom].forEach(g => ['x', 'y'].forEach(ax => Object.assign(g.figure[ax], { min: lim[0], max: lim[1] })));
      const cells = [...top.map(g => g.id), ...Array(n - top.length).fill('__empty__t'), ...bottom.map(g => g.id)];
      return { graphs: [...top, ...bottom, layoutPage('Parity comparison', cells, { rows: 2, cols: n, w: 5.4 * n, h: 12 })] };
    },
  },
  {
    id: 'T04', group: 'profile', type: 'Profile with group bands', variant: '', name: 'Profile with group bands', figures: 'fig2a, F04',
    text: 'Per prediction column: the target (black) and the prediction (colour) along the rows, rows sorted by a group column with alternating group bands and names on top, R² / MAE / RMSE at the right (kept up to date).',
    roles: [R('group', 'Group (bands)', 'text', METAL), R('actual', 'Target (actual values)', 'num', ACTUAL), R('preds', 'Predictions (one or more columns)', 'nums', PREDS), R('x', 'X (empty: rows sorted by group)', 'num', [/^x$/i, /^index$/i], { optional: true })],
    params: [],
    build([sh], map) {
      const d = profileSheet(sh, map, `${sh.name} · T04 profile`), xL = map.x ? L(d, map.x) : 'A', A = C(d, map.actual);
      const panels = map.preds.map((q, k) => {
        const m = modelName(q), f = sacFigure({ w: 9, h: 5.6 }), r = regressionMetrics(A.values, C(d, q).values);
        Object.assign(f, { titleLeft: `${tag(k)} ${m}`, titleRight: metricsLine(r) });
        // the right title follows the data (drawn from this template each time, until the user types their own)
        f.titleRightMetrics = { template: 'R² = {R2:.3f}   MAE = {MAE:.3f}   RMSE = {RMSE:.3f}', metrics: { sheet: d.id, act: L(d, map.actual), pred: L(d, q), by: '', tol: 0.2 }, text: f.titleRight };
        f.x.label = map.x ? plainLabel(map.x) : sacOnly('System', 'Row'); f.y.label = sacOnly('Value', plainLabel(map.actual));
        f.series.push(S_(d, xL, L(d, map.actual), { type: 'linesym', color: SAC_STYLE.ink, symbol: 'circle', size: 2.2, width: 1, label: 'Actual', spansBy: L(d, map.group), spanColor: SAC_STYLE.band }));
        f.series.push(S_(d, xL, L(d, q), { type: 'linesym', color: sacColour(m), symbol: 'circle', size: 2.2, width: 1, label: m }));
        f.legend.show = false;
        return graph(m, f);
      });
      const g = gridOf(panels.length);
      return { sheets: [d], graphs: [...panels, layoutPage('Profile', panels.map(q => q.id), { ...g, legend: 'below', w: 17.8, h: 5.6 * g.rows + 1 })] };
    },
  },
  {
    id: 'T05', group: 'compare', type: 'Residual stems along rows', variant: '', name: 'Residual stems along rows', figures: 'fig2b, F05',
    text: 'Residual = prediction − target as stems along the rows, a zero line, group bands, and mean / std / max of the residual at the right.',
    roles: [R('group', 'Group (bands)', 'text', METAL), R('actual', 'Target (actual values)', 'num', ACTUAL), R('preds', 'Predictions (one or more columns)', 'nums', PREDS), R('x', 'X (empty: rows sorted by group)', 'num', [/^x$/i, /^index$/i], { optional: true })],
    params: [],
    build([sh], map) {
      const d = profileSheet(sh, map, `${sh.name} · T05 residuals`), xL = map.x ? L(d, map.x) : 'A', A = C(d, map.actual).values;
      const panels = map.preds.map((q, k) => {
        const m = modelName(q), P = C(d, q).values, res = A.map((a, i) => (isNum(a) && isNum(P[i]) ? P[i] - a : null));
        d.columns.push(col(`residual ${m}`, res));
        const r = regressionMetrics(A, P), f = sacFigure({ w: 9, h: 5.6 });
        Object.assign(f, { titleLeft: `${tag(k)} ${m}`, titleRight: `mean ${signed(r.meanRes)}   std ${fmt(r.sdRes)}   max ${fmt(r.maxAbs)}` });
        f.titleRightMetrics = { template: 'mean {meanRes:+.3f}   std {sdRes:.3f}   max {maxAbs:.3f}', metrics: { sheet: d.id, act: L(d, map.actual), pred: L(d, q), by: '', tol: 0.2 }, text: f.titleRight };
        f.x.label = map.x ? plainLabel(map.x) : sacOnly('System', 'Row'); f.y.label = sacOnly('Residual (pred − actual)', 'Residual (prediction − target)');
        f.series.push(S_(d, xL, colLetter(d.columns.length - 1), { type: 'stem', color: sacColour(m), symbol: 'circle', size: 2.4, width: 0.8, label: m, spansBy: L(d, map.group), spanColor: SAC_STYLE.band, edge: sacColour(m) }));
        f.legend.show = false;
        return graph(m, f);
      });
      const g = gridOf(panels.length);
      return { sheets: [d], graphs: [...panels, layoutPage('Residual stems', panels.map(q => q.id), { ...g, w: 17.8, h: 5.6 * g.rows })] };
    },
  },
  {
    id: 'T06', group: 'category', type: 'Heat map by two categories', variant: 'Rows and columns from two category columns', name: 'Heat map by two categories — rows and columns from two category columns', figures: 'fig3, F06',
    text: 'A value per (row category × column category) cell, values in the cells, one colour bar; optional one panel per a third category. Several rows in a cell are averaged.',
    roles: [R('row', 'Rows (category)', 'text', METAL), R('colk', 'Columns (category)', 'text', SITE), R('value', 'Value in the cells', 'num', [/mean_abs_error/i, /mae/i, /abs_err/i, /value/i], { fallbackFirst: true }), R('model', 'One panel per (category)', 'text', [/^model$/i], { optional: true })],
    params: [{ key: 'vmax', label: 'Colour range up to (empty: automatic)', type: 'number', value: '', sac: 0.6 }, { key: 'digits', label: 'Digits in the cells', type: 'number', value: 2 }],
    build([sh], map, p) {
      // several rows in one cell (a long table): one row per cell with the mean (and the count); else a plain copy
      const keyCols = [map.row, map.colk, map.model].filter(Boolean).map(n => C(sh, n).values), V = C(sh, map.value).values, cells = new Map();
      V.forEach((v, i) => { if (!isNum(v)) return; const k = JSON.stringify(keyCols.map(c => c[i])); const e = cells.get(k) || cells.set(k, { i, sum: 0, n: 0 }).get(k); e.sum += v; e.n += 1; });
      const d = [...cells.values()].some(e => e.n > 1)
        ? sheet(`${sh.name} · T06 means`, [...[map.row, map.colk, map.model].filter(Boolean).map(n => { const c = C(sh, n); return copyCol({ ...c, values: [...cells.values()].map(e => c.values[e.i]) }); }), col(map.value, [...cells.values()].map(e => e.sum / e.n), { comment: 'mean per cell' }), col('n', [...cells.values()].map(e => e.n))])
        : sheet(`${sh.name} · T06 map`, sh.columns.map(c => copyCol(c)));
      const Mc = map.model ? C(d, map.model) : null, models = Mc ? levels(Mc.values, presetOrder(Mc.values)) : [''];
      const panels = models.map((m, k) => {
        const f = sacFigure({ w: 6, h: 6 });
        Object.assign(f, { colormap: 'Blues', zMin: sacOnly(0, null), zMax: Number(p.vmax) > 0 ? Number(p.vmax) : null, zLabel: sacOnly('Mean absolute error', plainLabel(map.value)), titleLeft: m ? `${tag(k)} ${m}` : '', spines: false });
        f.x.label = ''; f.y.label = ''; f.x.rotate = 45;
        f.series.push(S_(d, L(d, map.colk), L(d, map.row), { type: 'heatmap', z: L(d, map.value), label: 'MAE', cellLabels: true, cellDigits: Number(p.digits ?? 2), cellSize: 5.6, cellGrid: '#ffffff', ...(m ? { group: { col: L(d, map.model), value: m } } : {}) }));
        f.legend.show = false;
        return graph(m || 'Error map', f);
      });
      if (panels.length === 1) return { sheets: [d], graphs: panels };
      return { sheets: [d], graphs: [...panels, layoutPage('Heat maps', panels.map(g => g.id), { type: 'row', cols: panels.length, colorbar: true, shareY: 'all', w: 5.4 * panels.length + 2.6, h: 7 })] };
    },
  },
  {
    id: 'T07', group: 'category', type: 'Heat map by two categories', variant: 'Columns from several number columns (signed)', name: 'Heat map by two categories — columns from several number columns (signed)', figures: 'M3',
    text: 'Rows from a name column, map columns from several number columns (one each), coloured symmetrically around zero, values as +0.00.',
    roles: [R('label', 'Rows (names)', 'text', SYSTEM, { fallbackFirst: true }), R('errs', 'Columns (numbers; one map column each)', 'nums', [/^err_/i, /^residual/i, /^error_/i])],
    params: [{ key: 'digits', label: 'Digits in the cells', type: 'number', value: 2 }],
    build([sh], map, p) {
      const lab = C(sh, map.label), ids = [{ ...copyCol(lab) }], vals = map.errs.map(n => ({ name: modelName(n), values: C(sh, n).values }));
      const m = melt(ids, vals, { varName: 'model', valueName: 'error' });
      const d = sheet(`${sh.name} · T07 long`, m.map(c => col(c.name, c.values, { text: c.text, order: c.name === 'model' ? vals.map(v => v.name) : c.name === lab.name ? uniq(lab.values) : null })));
      const f = sacFigure({ w: 4 + 2.2 * vals.length, h: Math.max(6, 0.5 * uniq(lab.values).length + 2.5) });
      Object.assign(f, { colormap: 'RdBu_r', zSym: true, zLabel: sacOnly('Signed error (pred − actual)', 'Value'), spines: false });
      f.series.push(S_(d, 'B', 'A', { type: 'heatmap', z: 'C', label: 'error', cellLabels: true, cellFormat: 'signed', cellDigits: Number(p.digits ?? 2), cellSize: 6.5, cellGrid: '#ffffff' }));
      f.legend.show = false;
      return { sheets: [d], graphs: [graph('Heat map', f)] };
    },
  },
  {
    id: 'T08', group: 'relations', type: 'Correlation matrix', variant: '', name: 'Correlation matrix', figures: 'F02',
    text: 'A square matrix (first column = row names) coloured from −1 to 1 with the values in the cells; column names rotated 90°.',
    roles: [R('label', 'Row names', 'text', [/^feature$/i, /^name$/i, /^variable$/i], { fallbackFirst: true }), R('values', 'Matrix columns', 'nums', [], { fallbackAll: true })],
    params: [{ key: 'digits', label: 'Digits in the cells', type: 'number', value: 2 }],
    build([sh], map, p) {
      const lab = C(sh, map.label), names = map.values, m = melt([{ ...lab }], names.map(n => ({ name: n, values: C(sh, n).values })), { varName: 'column', valueName: 'r' });
      const d = sheet(`${sh.name} · T08 long`, m.map(c => col(c.name, c.values, { text: c.text, order: c.name === 'column' ? names : c.name === lab.name ? uniq(lab.values) : null })));
      const n = names.length, f = sacFigure({ w: Math.max(9, 1.15 * n + 6), h: Math.max(8, 1.15 * n + 4) });
      Object.assign(f, { colormap: 'RdBu_r', zMin: -1, zMax: 1, zLabel: 'Pearson r', aspect: 'equal', spines: false });
      f.x.rotate = 90;
      f.series.push(S_(d, 'B', 'A', { type: 'heatmap', z: 'C', label: 'r', cellLabels: true, cellDigits: Number(p.digits ?? 2), cellSize: 6.5 }));
      f.legend.show = false;
      return { sheets: [d], graphs: [graph('Correlation matrix', f)] };
    },
  },
  {
    id: 'T09', group: 'category', type: 'Box + jitter', variant: '', name: 'Box + jitter', figures: 'fig4a',
    text: 'One or more number columns as box plots with seeded jittered points on top (absolute values), on a log or linear axis.',
    roles: [R('errs', 'Values (one or more columns)', 'nums', [/^delta_y_/i, /^abs_?err/i, /^err_/i, /^residual/i])],
    params: [{ key: 'log', label: 'Log y axis', type: 'check', value: true }, { key: 'floor', label: 'Lowest value shown (log axis)', type: 'number', value: 0.001 }],
    build([sh], map, p) {
      const d = sheet(`${sh.name} · T09 |error|`, map.errs.map(n => col(modelName(n), C(sh, n).values.map(v => (isNum(v) ? Math.abs(v) : null)))));
      const f = sacFigure({ w: 9, h: 7 });
      Object.assign(f.y, { label: sacOnly('Absolute error', map.errs.length === 1 ? `|${plainLabel(map.errs[0])}|` : '|value|'), scale: p.log ? 'log' : 'linear', min: p.log && Number(p.floor) > 0 ? Number(p.floor) : null }); f.x.label = '';
      d.columns.forEach((c, j) => {
        const m = c.name, mc = sacColour(m);
        f.series.push(S_(d, '', colLetter(j), { type: 'box', color: mc, label: m, showMean: false, size: 3 }));
        f.series.push(S_(d, '', colLetter(j), { type: 'strip', color: mc, label: m, size: 2.2, jitter: 0.45, seed: 42, alpha: 0.55, edgeWidth: 0 }));
      });
      f.legend.show = false;
      return { sheets: [d], graphs: [graph('Box + jitter', f)] };
    },
  },
  {
    id: 'T10', group: 'category', type: 'Grouped bars', variant: '', name: 'Grouped bars', figures: 'fig4b/c, F07, C, M4',
    text: 'n categories × m series side by side. Series from the value columns, or from the rows; optional “(n = …)” under the category names.',
    roles: [R('cat', 'Categories', 'text', [/^model$/i, /^experiment$/i, ...METAL, ...SITE], { fallbackFirst: true }), R('values', 'Values (one column per series)', 'nums', [], { fallbackAll: true }), R('count', 'Counts for “(n = …)”', 'num', [/^n$/i, /^count$/i, /^n_systems$/i], { optional: true })],
    params: [{ key: 'series', label: 'Series from', type: 'select', options: { auto: 'Automatic', columns: 'Value columns', rows: 'Rows (categories)' }, value: 'auto' }, { key: 'labels', label: 'Values on the bars', type: 'check', value: false }],
    build([sh], map, p) {
      const K = C(sh, map.cat), names = map.values.filter(n => n !== map.count), N = map.count ? C(sh, map.count).values : null;
      const rowsMode = p.series === 'rows' || (p.series === 'auto' && Boolean(presetOrder(K.values)) && names.length > 1 && levels(K.values).every(v => SAC_STYLE.model[MODEL_ALIASES[v.toLowerCase()] || v]));
      let d;
      if (rowsMode) d = sheet(`${sh.name} · T10 bars`, [col('category', names, { text: true, order: names, role: 'X' }), ...K.values.map((v, i) => col(String(v), names.map(n => C(sh, n).values[i])))]);
      else d = sheet(`${sh.name} · T10 bars`, [col('category', K.values.map((v, i) => (N && isNum(N[i]) ? `${v}\\n(n = ${N[i]})` : String(v ?? ''))), { text: true, role: 'X' }), ...names.map(n => col(n, C(sh, n).values.slice()))]);
      const ser = d.columns.slice(1), all = ser.map(c => c.name), f = sacFigure({ w: Math.max(9, 1.1 * d.columns[0].values.length + 4), h: 7 });
      f.x.label = ''; f.y.label = rowsMode ? 'Value' : (names.length === 1 ? plainLabel(names[0]) : 'Value');
      ser.forEach((c, j) => f.series.push(S_(d, 'A', colLetter(j + 1), { type: 'column', color: sacColour(modelName(c.name), all), label: plainLabel(c.name), valueLabels: p.labels ? 'top' : 'off', labelDigits: 2 })));
      f.legend = { ...f.legend, show: ser.length > 1, pos: ser.length > 4 ? 'outside' : 'tr' };
      if (d.columns[0].values.length > 6) f.x.rotate = 45;
      return { sheets: [d], graphs: [graph('Grouped bars', f)] };
    },
  },
  {
    id: 'T11', group: 'category', type: 'Winner share (100 % stacked bars)', variant: '', name: 'Winner share (100 % stacked bars)', figures: 'fig5a, fig5b',
    text: 'For every row the column with the smallest absolute value wins; the bars show the share of wins per group, labels inside when the share is above 12 %.',
    roles: [R('group', 'Group', 'text', [...METAL, ...SITE]), R('errs', 'Values (one or more columns)', 'nums', [/^delta_y_/i, /^abs_?err/i, /^err_/i])],
    params: [],
    build([sh], map) {
      const G = C(sh, map.group), errs = map.errs.map(n => C(sh, n).values), models = map.errs.map(modelName);
      const best = G.values.map((_, i) => { let k = -1, b = Infinity; errs.forEach((e, j) => { const v = Math.abs(e[i]); if (isNum(e[i]) && v < b) { b = v; k = j; } }); return k; });
      const order = presetOrder(G.values) || levels(G.values), gl = levels(G.values, order);
      const counts = models.map((_, j) => gl.map(g => G.values.filter((v, i) => String(v) === g && best[i] === j).length));
      const d = sheet(`${sh.name} · T11 wins`, [col(map.group, gl, { text: true, order: gl, role: 'X' }), ...models.map((m, j) => col(m, counts[j])), col('n', gl.map((_, r) => counts.reduce((t, c) => t + c[r], 0)))]);
      const f = sacFigure({ w: 12.5, h: Math.max(5, 0.55 * gl.length + 2.5) });
      Object.assign(f, { barMode: 'stack100', labelMinShare: 0.12, barEdge: '#ffffff' });
      Object.assign(f.x, { label: sacOnly('Share of systems where the model is best (%)', 'Share of rows where the column is lowest (%)'), min: 0, max: 100 }); f.y.label = '';
      models.forEach((m, j) => f.series.push(S_(d, 'A', colLetter(j + 1), { type: 'barh', color: sacColour(m), label: m, valueLabels: 'inside', labelColor: '#ffffff' })));
      f.legend = { ...f.legend, show: true, pos: 'below', cols: models.length };
      return { sheets: [d], graphs: [graph(`Winner share by ${map.group}`, f)] };
    },
  },
  {
    id: 'T12', group: 'category', type: 'Bars with value labels', variant: '', name: 'Bars with value labels', figures: 'fig5c, M4c',
    text: 'One bar per category coloured by the category, the value on top (as an integer, or “k/n” when “out of” is set).',
    roles: [R('cat', 'Categories', 'text', [/^model$/i, ...METAL, ...SITE], { fallbackFirst: true }), R('value', 'Counts', 'num', [/within/i, /^count$/i, /^n$/i], { fallbackFirst: true })],
    params: [{ key: 'outOf', label: 'Out of (shows k/n; 0 = plain)', type: 'number', value: 0 }],
    build([sh], map, p) {
      const K = C(sh, map.cat), V = C(sh, map.value).values, n = Number(p.outOf) || 0;
      const d = sheet(`${sh.name} · T12 counts`, [col(map.cat, K.values.map(String), { text: true, role: 'X', order: presetOrder(K.values) }), col(map.value, V.slice()), col('label', V.map(v => (isNum(v) ? (n > 0 ? `${Math.round(v)}/${n}` : String(Math.round(v))) : '')), { text: true })]);
      const f = sacFigure({ w: Math.max(7, 1.3 * K.values.length + 3), h: 6.5 });
      Object.assign(f.x, { label: '' }); f.y.label = plainLabel(map.value); if (n > 0) f.y.max = n;
      f.series.push(S_(d, 'A', 'B', { type: 'column', color: SAC_STYLE.darkBlue, colorByCat: 'A', label: map.value, valueLabels: 'top', labelCol: 'C' }));
      f.legend.show = false;
      return { sheets: [d], graphs: [graph('Bars with labels', f)] };
    },
  },
  {
    id: 'T13', group: 'compare', type: 'Residual vs actual', variant: '', name: 'Residual vs actual', figures: 'fig6a',
    text: 'Residual (prediction − target) against the target for every prediction column, with a zero line.',
    roles: [R('actual', 'Target (actual values)', 'num', ACTUAL, { fallbackFirst: true }), R('preds', 'Predictions (one or more columns)', 'nums', PREDS)],
    params: [],
    build([sh], map) {
      const A = C(sh, map.actual).values, d = sheet(`${sh.name} · T13 residuals`, [col(map.actual, A.slice(), { role: 'X' }), ...map.preds.map(q => { const P = C(sh, q).values; return col(`residual ${modelName(q)}`, A.map((a, i) => (isNum(a) && isNum(P[i]) ? P[i] - a : null))); })]);
      const f = sacFigure({ w: 10, h: 7 });
      Object.assign(f.x, { label: sacOnly('Actual', plainLabel(map.actual)) }); f.y.label = sacOnly('Residual (pred − actual)', 'Residual (prediction − target)');
      f.shapes = [hline(0, { color: SAC_STYLE.ink, dash: 'solid', width: 0.7 })];
      map.preds.forEach((q, j) => { const m = modelName(q); f.series.push(scatter(d, 'A', colLetter(j + 1), sacColour(m), { label: m, size: 3, alpha: 0.85 })); });
      f.legend = { ...f.legend, pos: 'outside' };
      return { sheets: [d], graphs: [graph('Residual vs actual', f)] };
    },
  },
  {
    id: 'T14', group: 'category', type: 'Strip + mean', variant: '', name: 'Strip + mean', figures: 'fig6b',
    text: 'The values of each group as seeded jittered points in the group colour, with a short bar at the mean.',
    roles: [R('cat', 'Groups', 'text', [...METAL, ...SITE], { fallbackFirst: true }), R('value', 'Values', 'num', [/^y$/i, ...ACTUAL], { fallbackFirst: true })],
    params: [],
    build([sh], map) {
      const K = C(sh, map.cat), gl = levels(K.values, presetOrder(K.values)), f = sacFigure({ w: Math.max(8, 1.1 * gl.length + 3), h: 7 });
      f.x.label = ''; f.y.label = plainLabel(map.value);
      gl.forEach(v => f.series.push(S_(sh, '', L(sh, map.value), { type: 'strip', group: { col: L(sh, map.cat), value: v }, color: sacColour(v, gl), label: plainLabel(v), size: 3, jitter: 0.55, seed: 42, alpha: 0.75, edgeWidth: 0, showMean: true, meanColor: SAC_STYLE.ink })));
      f.legend.show = false;
      return { graphs: [graph('Strip + mean', f)] };
    },
  },
  {
    id: 'T15', group: 'ranking', type: 'Scree / cumulative share', variant: '', name: 'Scree / cumulative share', figures: 'F02b(a)',
    text: 'A share per component as bars, the cumulative share as a line, a dashed line at the threshold and a dotted line at the first component that reaches it.',
    roles: [R('pc', 'Component number (x)', 'num', [/^pc$/i, /^component/i], { fallbackFirst: true }), R('ratio', 'Share per component', 'num', [/explained/i, /ratio/i], { fallbackFirst: true }), R('cum', 'Cumulative (empty: computed)', 'num', [/cumul/i], { optional: true })],
    params: [{ key: 'thr', label: 'Threshold', type: 'number', value: 0.95 }],
    build([sh], map, p) {
      const pc = C(sh, map.pc).values, r = C(sh, map.ratio).values, thr = Number(p.thr) || 0.95;
      let acc = 0; const cum = map.cum ? C(sh, map.cum).values : r.map(v => (acc += isNum(v) ? v : 0));
      const d = sheet(`${sh.name} · T15 scree`, [col('PC', pc.slice(), { role: 'X' }), col('explained', r.slice()), col('cumulative', cum.slice())]);
      const k = cum.findIndex(v => isNum(v) && v >= thr - 1e-12), f = sacFigure({ w: 10, h: 7 });
      Object.assign(f.x, { label: sacOnly('Principal component', plainLabel(map.pc)) }); Object.assign(f.y, { label: sacOnly('Explained variance ratio', plainLabel(map.ratio)), min: 0, max: 1.05 });
      f.series.push(S_(d, 'A', 'B', { type: 'column', color: SAC_STYLE.lightBlue, label: 'Explained', alpha: 1 }));
      f.series.push(S_(d, 'A', 'C', { type: 'linesym', color: SAC_STYLE.ink, symbol: 'circle', size: 2.6, width: 1.1, label: 'Cumulative' }));
      f.shapes = [hline(thr, { label: `${thr}` }), ...(k >= 0 ? [vline(pc[k], { dash: 'dot', label: `n = ${pc[k]}` })] : [])];
      f.legend = { ...f.legend, pos: 'br' };
      return { sheets: [d], graphs: [graph('Scree', f)] };
    },
  },
  {
    id: 'T16', group: 'ranking', type: 'Importance bars', variant: 'Vertical, kept ones highlighted', name: 'Importance bars — vertical, kept ones highlighted', figures: 'F02b(b)',
    text: 'Values sorted from high to low as vertical bars, names rotated 90°; rows flagged in the highlight column in blue, the others grey.',
    roles: [R('feature', 'Names', 'text', [/^feature$/i, /^name$/i], { fallbackFirst: true }), R('value', 'Value', 'num', [/pca_importance/i, /importance/i], { fallbackFirst: true }), R('kept', 'Highlight (True / False)', 'any', [/kept/i, /selected/i], { optional: true })],
    params: [],
    build([sh], map) {
      const F = C(sh, map.feature).values, V = C(sh, map.value).values, K = map.kept ? C(sh, map.kept).values : F.map(() => true);
      const rows = sortIndex(F.length, [{ values: V, dir: -1 }]), d = sheet(`${sh.name} · T16 sorted`, [col('feature', rows.map(i => String(F[i])), { text: true, role: 'X' }), col(map.value, rows.map(i => V[i])), col('status', rows.map(i => (truthy(K[i]) ? 'kept' : 'not kept')), { text: true })]);
      const f = sacFigure({ w: Math.max(10, 0.42 * F.length + 3), h: 8 });
      Object.assign(f, { barMode: 'stack', barEdge: '#ffffff' }); Object.assign(f.x, { label: '', rotate: 90 }); f.y.label = plainLabel(map.value);
      f.series.push(S_(d, 'A', 'B', { type: 'column', color: SAC_STYLE.model.MLR, label: 'Kept', group: { col: 'C', value: 'kept' }, alpha: 1 }));
      if (map.kept) f.series.push(S_(d, 'A', 'B', { type: 'column', color: SAC_STYLE.train, label: 'Not kept', group: { col: 'C', value: 'not kept' }, alpha: 1 }));
      f.legend = { ...f.legend, show: Boolean(map.kept), pos: 'outside' };
      return { sheets: [d], graphs: [graph('Importance (vertical)', f)] };
    },
  },
  {
    id: 'T17', group: 'ranking', type: 'Diverging bars (signed values)', variant: '', name: 'Diverging bars (signed values)', figures: 'F02b(c)',
    text: 'Signed values (e.g. correlations) as horizontal bars sorted by size, dashed lines at ±a band; highlighted rows green, the others grey.',
    roles: [R('feature', 'Names', 'text', [/^feature$/i, /^name$/i], { fallbackFirst: true }), R('value', 'Signed value (e.g. r)', 'num', [/^r_with/i, /^r$/i, /pearson/i, /corr/i], { fallbackFirst: true }), R('kept', 'Highlight (True / False)', 'any', [/final_selected/i, /selected/i, /kept/i], { optional: true })],
    params: [{ key: 'band', label: 'Dashed lines at ±', type: 'number', value: 0.2 }],
    build([sh], map, p) {
      const F = C(sh, map.feature).values, V = C(sh, map.value).values, K = map.kept ? C(sh, map.kept).values : F.map(() => true);
      const rows = sortIndex(F.length, [{ values: V.map(v => (isNum(v) ? Math.abs(v) : null)), dir: -1 }]);
      const d = sheet(`${sh.name} · T17 sorted`, [col('feature', rows.map(i => String(F[i])), { text: true, role: 'X' }), col(map.value, rows.map(i => V[i])), col('status', rows.map(i => (truthy(K[i]) ? 'selected' : 'other')), { text: true })]);
      const b = Math.abs(Number(p.band) || 0), f = sacFigure({ w: 10, h: Math.max(7, 0.38 * F.length + 2) });
      Object.assign(f, { barMode: 'stack', barEdge: '#ffffff' }); Object.assign(f.x, { label: sacOnly('Pearson r with the target', plainLabel(map.value)), min: -1, max: 1 }); f.y.label = '';
      f.series.push(S_(d, 'A', 'B', { type: 'barh', color: SAC_STYLE.model.RFR, label: 'Selected', group: { col: 'C', value: 'selected' }, alpha: 1 }));
      if (map.kept) f.series.push(S_(d, 'A', 'B', { type: 'barh', color: SAC_STYLE.train, label: 'Other', group: { col: 'C', value: 'other' }, alpha: 1 }));
      f.shapes = [vline(0, { color: SAC_STYLE.ink, dash: 'solid', width: 0.7 }), ...(b > 0 ? [vline(-b), vline(b)] : [])];
      f.legend = { ...f.legend, show: Boolean(map.kept), pos: 'below', cols: 2 };
      return { sheets: [d], graphs: [graph('Diverging bars', f)] };
    },
  },
  {
    id: 'T18', group: 'ranking', type: 'Importance bars', variant: 'Horizontal', name: 'Importance bars — horizontal', figures: 'F08',
    text: 'Values as horizontal bars, the largest at the top.',
    roles: [R('feature', 'Names', 'text', [/^feature$/i, /^name$/i], { fallbackFirst: true }), R('value', 'Value', 'num', [/importance/i], { fallbackFirst: true })],
    params: [],
    build([sh], map) {
      const F = C(sh, map.feature).values, V = C(sh, map.value).values, rows = sortIndex(F.length, [{ values: V, dir: -1 }]);
      const d = sheet(`${sh.name} · T18 sorted`, [col('feature', rows.map(i => String(F[i])), { text: true, role: 'X' }), col(map.value, rows.map(i => V[i]))]);
      const f = sacFigure({ w: 9, h: Math.max(5, 0.5 * F.length + 2) });
      Object.assign(f.x, { label: sacOnly('Importance', plainLabel(map.value)) }); f.y.label = '';
      f.series.push(S_(d, 'A', 'B', { type: 'barh', color: SAC_STYLE.model.RFR, label: map.value, alpha: 1 }));
      f.legend.show = false;
      return { sheets: [d], graphs: [graph('Importance', f)] };
    },
  },
  {
    id: 'T19', group: 'ranking', type: 'Outliers (scatter + z bars)', variant: '', name: 'Outliers (scatter + z bars)', figures: 'F01',
    text: '(a) prediction vs target, kept points blue, outliers red with their names; (b) a score per row sorted, red beyond ±threshold.',
    roles: [R('label', 'Row names', 'text', SYSTEM, { fallbackFirst: true }), R('actual', 'Target (actual values)', 'num', ACTUAL), R('pred', 'Prediction', 'num', [/oof_pred/i, /^pred/i, /predict/i]), R('z', 'Score (e.g. robust z)', 'num', [/^z$/i, /robust_z/i, /zscore/i]), R('outlier', 'Outlier flag (empty: |score| above the threshold)', 'any', [/outlier/i], { optional: true })],
    params: [{ key: 'thr', label: 'Threshold |score|', type: 'number', value: 5 }],
    build([sh], map, p) {
      const thr = Math.abs(Number(p.thr) || 5), N = C(sh, map.label).values, Z = C(sh, map.z).values, O = map.outlier ? C(sh, map.outlier).values.map(truthy) : Z.map(v => isNum(v) && Math.abs(v) > thr);
      const d = sheet(`${sh.name} · T19 outliers`, [col('system', N.map(String), { text: true, role: 'L' }), col(map.actual, C(sh, map.actual).values.slice(), { role: 'X' }), col(map.pred, C(sh, map.pred).values.slice()), col('status', O.map(o => (o ? 'outlier' : 'kept')), { text: true }), col('outlier name', N.map((v, i) => (O[i] ? String(v) : '')), { text: true })]);
      const lim = padded(extent([d.columns[1].values, d.columns[2].values]));
      const a = sacFigure({ w: 8, h: 8 });
      Object.assign(a, { aspect: 'equal', sameRange: true, titleLeft: sacOnly('(a) Cross-validated prediction', '(a) Prediction') });
      Object.assign(a.x, { label: sacOnly('Actual', plainLabel(map.actual)), min: round(lim[0]), max: round(lim[1]) }); Object.assign(a.y, { label: sacOnly('Predicted (out of fold)', plainLabel(map.pred)), min: round(lim[0]), max: round(lim[1]) });
      a.shapes = [diag()];
      a.series.push(scatter(d, 'B', 'C', SAC_STYLE.lightBlue, { label: 'Kept', group: { col: 'D', value: 'kept' }, size: 3.2 }));
      a.series.push(scatter(d, 'B', 'C', SAC_STYLE.red, { label: 'Outlier', group: { col: 'D', value: 'outlier' }, size: 4, edge: SAC_STYLE.ink, pointLabels: 'E', plabSize: 6 }));
      a.legend = { ...a.legend, pos: 'br' };
      const rows = sortIndex(Z.length, [{ values: Z, dir: -1 }]), e = sheet(`${sh.name} · T19 z sorted`, [col('system', rows.map(i => String(N[i])), { text: true, role: 'X' }), col(map.z, rows.map(i => Z[i])), col('status', rows.map(i => (isNum(Z[i]) && Math.abs(Z[i]) > thr ? 'beyond' : 'within')), { text: true })]);
      const b = sacFigure({ w: 12, h: 8 });
      Object.assign(b, { titleLeft: sacOnly('(b) Robust z', `(b) ${plainLabel(map.z)}`), barMode: 'stack', barEdge: '#ffffff' }); Object.assign(b.x, { label: '', rotate: 90, tickSize: 4 }); b.y.label = sacOnly('Robust z', plainLabel(map.z));
      b.series.push(S_(e, 'A', 'B', { type: 'column', color: SAC_STYLE.train, label: `|z| ≤ ${thr}`, group: { col: 'C', value: 'within' }, alpha: 1 }));
      b.series.push(S_(e, 'A', 'B', { type: 'column', color: SAC_STYLE.red, label: `|z| > ${thr}`, group: { col: 'C', value: 'beyond' }, alpha: 1 }));
      b.shapes = [hline(thr), hline(-thr)];
      b.legend = { ...b.legend, pos: 'tr' };
      const ga = graph('Outliers (a)', a), gb = graph('Outliers (b)', b);
      return { sheets: [d, e], graphs: [ga, gb, layoutPage('Outliers', [ga.id, gb.id], { type: 'row', cols: 2, wr: '1, 1.6', w: 19, h: 8.5 })] };
    },
  },
  {
    id: 'DR', group: 'compare', type: 'Hit-rate dot rows', variant: '', name: 'Hit-rate dot rows', figures: 'F10, M2',
    text: 'One row per name: each prediction column as a dot in its colour, the target as a large hollow diamond; MAE and the count within ±tolerance in the legend.',
    roles: [R('label', 'Row names', 'text', SYSTEM, { fallbackFirst: true }), R('actual', 'Target (actual values)', 'num', ACTUAL), R('preds', 'Predictions (one or more columns)', 'nums', PREDS)],
    params: [{ key: 'tol', label: 'Tolerance ±', type: 'number', value: 0.2 }],
    build([sh], map, p) {
      const A = C(sh, map.actual).values, n = C(sh, map.label).values.length, tol = Number(p.tol) || 0.2, f = sacFigure({ w: 16, h: Math.max(6, 0.45 * n + 2.5) });
      Object.assign(f.x, { label: 'Value' }); f.y.label = '';
      map.preds.forEach(q => { const m = modelName(q), r = regressionMetrics(A, C(sh, q).values, { tol }); f.series.push(S_(sh, L(sh, map.label), L(sh, q), { type: 'dotrow', color: sacColour(m), fillColor: sacColour(m), symbol: 'circle', size: 4.4, fill: true, edge: '#ffffff', edgeWidth: 0.4, label: `${m}   ${fmt(r.MAE)} · ${r.withinText}` })); });
      f.series.push(S_(sh, L(sh, map.label), L(sh, map.actual), { type: 'dotrow', rowOffset: 0, color: SAC_STYLE.ink, symbol: 'diamond', size: 6, fill: false, edgeWidth: 1, label: sacOnly('Actual (DFT)', plainLabel(map.actual)) }));
      f.legend = { ...f.legend, pos: 'outside', title: `MAE · within ±${tol}` };
      return { graphs: [graph('Dot rows', f)] };
    },
  },
  {
    id: 'T20', group: 'relations', type: 'Contour map from a formula', variant: '', name: 'Contour map from a formula', figures: 'D1',
    text: 'Filled contours of a formula f(x, y) in bands with a stepped colour bar, labelled contour lines, and the data points (optionally by category) on top.',
    roles: [R('x', 'x', 'num', [/^dz2(_occ)?$/i], { fallbackFirst: true }), R('y', 'y', 'num', [/^dyz_down(_occ)?$/i], { fallbackFirst: true }), R('group', 'Colour points by (category)', 'text', METAL, { optional: true })],
    params: [{ key: 'formula', label: 'f(x, y) =', type: 'text', value: 'x*y', sac: '0.74*exp(0.58*x*y^2)' }, { key: 'xr', label: 'x range (empty: the data)', type: 'text', value: '', sac: '0.7, 2.0' }, { key: 'yr', label: 'y range (empty: the data)', type: 'text', value: '', sac: '0, 1' },
      { key: 'levels', label: 'Bands (from:to:n; empty: automatic)', type: 'text', value: '', sac: '0.7:2.6:20' }, { key: 'lines', label: 'Labelled lines at', type: 'text', value: '', sac: '0.8, 1.0, 1.25, 1.5, 2.0' }, { key: 'unit', label: 'Line label unit', type: 'text', value: '', sac: 'eV' }, { key: 'zlabel', label: 'Colour bar title', type: 'text', value: 'f(x, y)', sac: 'η (V)' }, { key: 'n', label: 'Grid points per axis', type: 'number', value: 200 }],
    build([sh], map, p) {
      const pair = (t, dflt) => { const v = String(t ?? '').split(/[,;\s]+/).map(Number).filter(Number.isFinite); return v.length >= 2 && v[1] !== v[0] ? [Math.min(v[0], v[1]), Math.max(v[0], v[1])] : dflt; };
      const xr = pair(p.xr, padded(extent([C(sh, map.x).values]), 0.02)), yr = pair(p.yr, padded(extent([C(sh, map.y).values]), 0.02));
      let grid;
      try { grid = evalGrid(p.formula, xr, yr, Number(p.n) || 200, Number(p.n) || 200); } catch (e) { throw new Error(`The formula cannot be used: ${e.message}`, { cause: e }); }
      if (!grid.z.some(isNum)) throw new Error('The formula gives no numbers in this range.');
      const g = sheet(`T20 grid · ${p.formula}`, [col('x', grid.x, { role: 'X' }), col('y', grid.y), col('f(x, y)', grid.z, { role: 'Z' })]);
      g.gridSpec = { formula: String(p.formula), xr, yr, nx: grid.nx, ny: grid.ny };   // saved without the values (plotStats.leanGridSheet)
      const f = sacFigure({ w: 13, h: 9.5 });
      Object.assign(f, { colormap: 'viridis', zLabel: p.zlabel || 'f(x, y)', title: `f = ${String(p.formula).replace(/\*/g, '·')}`, colorbar: true });
      Object.assign(f.x, { label: plainLabel(map.x), min: xr[0], max: xr[1] }); Object.assign(f.y, { label: plainLabel(map.y), min: yr[0], max: yr[1] });
      f.series.push(S_(g, 'A', 'B', { type: 'contourf', z: 'C', levelList: p.levels || '', lineLevels: p.lines || '', lineColor: '#ffffff', lineLabels: Boolean(String(p.lines || '').trim()), lineLabelColor: '#ffffff', lineFmt: p.unit ? `{v} ${p.unit}` : '{v}', lineWidth: 0.9, label: 'f(x, y)', nolegend: true }));
      if (map.group) { const G = C(sh, map.group), gl = levels(G.values, presetOrder(G.values)); gl.forEach(v => f.series.push(scatter(sh, L(sh, map.x), L(sh, map.y), sacColour(v, gl), { group: { col: L(sh, map.group), value: v }, label: plainLabel(v), size: 3.6, edge: SAC_STYLE.ink, edgeWidth: 0.4 }))); }
      else f.series.push(scatter(sh, L(sh, map.x), L(sh, map.y), '#ffffff', { label: 'data', edge: SAC_STYLE.ink, edgeWidth: 0.5 }));
      f.legend = { ...f.legend, pos: 'outside' };
      return { sheets: [g], graphs: [graph('Contour map', f)] };
    },
  },
  {
    id: 'T21', group: 'relations', type: 'Scatter + fitted curve', variant: '', name: 'Scatter + fitted curve', figures: 'D2',
    text: 'Points (optionally by group), a model fitted to all points (default y = b·exp(a·x)) as a black curve, the fit result at the right and the group names at the group means.',
    roles: [R('x', 'x', 'num', [/^descriptor$/i], { fallbackFirst: true }), R('y', 'y', 'num', [/^y$/i, ...ACTUAL], { fallbackFirst: true }), R('group', 'Group (bands)', 'text', METAL, { optional: true })],
    params: [{ key: 'model', label: 'Model y =', type: 'text', value: 'b*exp(a*x)' }],
    build([sh], map, p) {
      const X = C(sh, map.x).values, Y = C(sh, map.y).values, keep = X.map((v, i) => isNum(v) && isNum(Y[i]));
      const xs = X.filter((_, i) => keep[i]), ys = Y.filter((_, i) => keep[i]);
      let fit; try { fit = fitModel('custom', xs, ys, { expr: p.model }); } catch (e) { throw new Error(`The model cannot be fitted: ${e.message}`, { cause: e }); }
      const [lo, hi] = extent([xs]), n = 200, cx = Array.from({ length: n }, (_, i) => +(lo + (hi - lo) * i / (n - 1)).toPrecision(12)), model = compileModel(p.model), cy = cx.map(v => { const q = model.f(fit.params, v); return isNum(q) ? q : null; });
      const made = [sheet(`T21 fit · ${p.model}`, [col('x', cx, { role: 'X' }), col('fit', cy)])];
      const f = sacFigure({ w: 12, h: 8.5 }), parts = fit.names.map((q, k) => `${q} = ${+fit.params[k].toPrecision(4)} ± ${+(fit.err?.[k] ?? NaN).toPrecision(2)}`);
      Object.assign(f, { titleLeft: `y = ${String(p.model).replace(/\*/g, '·')}`, titleRight: `${parts.join('   ')}   R² = ${fmt(fit.r2)}` });
      Object.assign(f.x, { label: plainLabel(map.x) }); f.y.label = plainLabel(map.y);
      if (map.group) {
        const G = C(sh, map.group), gl = levels(G.values, presetOrder(G.values));
        gl.forEach(v => f.series.push(scatter(sh, L(sh, map.x), L(sh, map.y), sacColour(v, gl), { group: { col: L(sh, map.group), value: v }, label: plainLabel(v), size: 3.4, alpha: 0.85 })));
        // group means: invisible points that carry the metal name at the mean (x, y)
        const mx = gl.map(v => { const r = X.map((_, i) => i).filter(i => keep[i] && String(G.values[i]) === v); return [r.reduce((t, i) => t + X[i], 0) / r.length, r.reduce((t, i) => t + Y[i], 0) / r.length]; });
        made.push(sheet(`T21 means · ${map.group}`, [col(map.group, gl, { text: true }), col(`${map.x} mean`, mx.map(q => q[0]), { role: 'X' }), col(`${map.y} mean`, mx.map(q => q[1]))]));
        f.series.push(S_(made[1], 'B', 'C', { type: 'scatter', symbol: 'none', size: 1, label: 'means', nolegend: true, pointLabels: 'A', plabSize: SAC_STYLE.fontSize, plabColor: SAC_STYLE.ink, plabDx: 4, plabDy: 4 }));
      } else f.series.push(scatter(sh, L(sh, map.x), L(sh, map.y), SAC_STYLE.model.MLR, { label: 'data' }));
      f.series.push(S_(made[0], 'A', 'B', { type: 'line', color: SAC_STYLE.ink, width: 2, label: 'fit' }));
      f.legend = { ...f.legend, pos: 'outside' };
      return { sheets: made, graphs: [graph('Fit', f)], note: `${parts.join(', ')}, R² = ${fmt(fit.r2)}` };
    },
  },
  {
    id: 'T22', group: 'profile', type: 'Stacked trend panels', variant: '', name: 'Stacked trend panels', figures: 'D3',
    text: 'Top: several columns per category as lines with different markers; bottom: one bar per category in its colour with ± error bars; one shared category axis.',
    roles: [R('cat', 'Categories', 'text', METAL, { fallbackFirst: true }), R('lines', 'Top panel (one line per column)', 'nums', [/^(dz2|dyz_up|dyz_down)(_occ)?$/i]), R('bar', 'Bottom panel (bars)', 'num', [/^y_mean$/i, /mean/i]), R('err', 'Error bars (±)', 'num', [/^y_std$/i, /std/i, /sd/i], { optional: true })],
    params: [],
    build([sh], map) {
      const K = C(sh, map.cat), order = presetOrder(K.values) || levels(K.values), rows = sortIndex(K.values.length, [{ values: K.values, order }]);
      const d = sheet(`${sh.name} · T22 sorted`, [col(map.cat, rows.map(i => String(K.values[i])), { text: true, role: 'X', order }), ...map.lines.map(n => col(n, rows.map(i => C(sh, n).values[i]))), col(map.bar, rows.map(i => C(sh, map.bar).values[i])), ...(map.err ? [col(map.err, rows.map(i => C(sh, map.err).values[i]), { role: 'yEr' })] : [])]);
      const top = sacFigure({ w: 9, h: 5.5 }), sym = ['circle', 'square', 'triangle', 'diamond', 'down'], lc = [SAC_STYLE.ink, SAC_STYLE.model.MLR, SAC_STYLE.model.SVR, SAC_STYLE.model.RFR, SAC_STYLE.model.Symbolic];
      Object.assign(top, { titleLeft: '(a)' }); top.y.label = sacOnly('Occupation', map.lines.length === 1 ? plainLabel(map.lines[0]) : 'Value'); top.x.label = '';
      map.lines.forEach((n, j) => top.series.push(S_(d, 'A', colLetter(j + 1), { type: 'linesym', color: lc[j % lc.length], fillColor: lc[j % lc.length], symbol: sym[j % sym.length], size: 3.6, width: 1.1, label: plainLabel(n) })));
      top.legend = { ...top.legend, pos: 'outside' };
      const bot = sacFigure({ w: 9, h: 5.5 }), bk = map.lines.length + 1;
      Object.assign(bot, { titleLeft: '(b)' }); bot.y.label = plainLabel(map.bar); bot.x.label = '';
      bot.series.push(S_(d, 'A', colLetter(bk), { type: 'column', color: SAC_STYLE.darkBlue, colorByCat: 'A', yerr: map.err ? colLetter(bk + 1) : '', label: plainLabel(map.bar), alpha: 1, size: 5 }));
      bot.legend.show = false;
      const a = graph('Trend (a)', top), b = graph('Trend (b)', bot);
      return { sheets: [d], graphs: [a, b, layoutPage('Trend panels', [a.id, b.id], { type: 'stack', w: 11, h: 11 })] };
    },
  },
  {
    id: 'T23', group: 'relations', type: 'Scatter coloured by a value', variant: '', name: 'Scatter coloured by a value', figures: 'D4',
    text: 'x against y coloured by a third column, the y = x line, and a star with its name at each group mean.',
    roles: [R('x', 'x', 'num', [/^dyz_up(_occ)?$/i], { fallbackFirst: true }), R('y', 'y', 'num', [/^dyz_down(_occ)?$/i], { fallbackFirst: true }), R('c', 'Colour by', 'num', [/^y$/i, ...ACTUAL], { fallbackFirst: true }), R('group', 'Stars at the group means of', 'text', METAL, { optional: true })],
    params: [{ key: 'note', label: 'Explanation in the plot', type: 'text', value: '', sac: 'colour: target value\\nstars: metal means' }],
    build([sh], map, p) {
      const f = sacFigure({ w: 11.5, h: 9 });
      Object.assign(f, { colormap: 'viridis', zLabel: plainLabel(map.c), aspect: 'equal', sameRange: true });
      Object.assign(f.x, { label: plainLabel(map.x) }); f.y.label = plainLabel(map.y);
      f.shapes = [diag()];
      f.series.push(scatter(sh, L(sh, map.x), L(sh, map.y), SAC_STYLE.model.MLR, { colorBy: L(sh, map.c), label: plainLabel(map.c), size: 3.6, edge: '#ffffff', edgeWidth: 0.3, ...(map.group ? { meansBy: L(sh, map.group), meanSize: 9, meanColors: Object.fromEntries(levels(C(sh, map.group).values).map((v, k, a) => [v, sacColour(v, a)])) } : {}) }));
      if (p.note) f.texts.push({ text: p.note, x: 0.03, y: 0.03, size: SAC_STYLE.metricSize, box: true });
      f.legend.show = false;
      return { graphs: [graph('Coloured scatter', f)] };
    },
  },
  {
    id: 'T24', hidden: true, group: 'schematic',   // moved to the Figure Maker (example "D5"); kept so old projects still find it
    type: 'Schematic: orbitals and energy boxes', variant: '', name: 'Schematic: orbitals and energy boxes', figures: 'D5',
    text: 'A drawing page without data: an orbital picture of a metal site (d_z² and d_yz lobes) and open- vs closed-shell energy boxes, all as shapes you can move, resize, recolour and edit.',
    roles: [], params: [],
    build() { const f = { ...newFigure(), ...newSchematic(17.8, 9) }; f.canvas = { shapes: d5Starter() }; return { graphs: [graph('Schematic', f)] }; },
  },
];

/** Default of an option in a style: the study's value under SAC paper (q.sac), else the general one. */
export const paramDefault = (q, style = 'sac') => (style === 'sac' && q.sac !== undefined ? q.sac : q.value);

// Recipes the user saved (plotUserRecipes.toRecipe), registered by the page.
let USER = [];
export function setUserRecipes(list) { USER = Array.isArray(list) ? list : []; }
/** Built-in recipes, then the user's. */
export const allRecipes = () => [...RECIPES, ...USER];

/** A recipe by id (built-in or saved by the user). */
export const recipeById = id => RECIPES.find(r => r.id === id) || USER.find(r => r.id === id) || null;

/** A short fingerprint of the data of some sheets (names, masks and values), to tell when a recipe's graphs are out of date. */
export function dataSignature(sheets) {
  let h = 0x811c9dc5;
  const add = str => { for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } };
  (sheets || []).forEach(s => (s?.columns || []).forEach(c => { add(`|${c.name}|`); (c.values || []).forEach((v, i) => add(`${v ?? ''}${c.mask?.[i] ? '*' : ''},`)); }));
  return h.toString(36);
}

/**
 * Build a recipe. sheets: [main, second]; map: column names per role (as guessRoles gives); params: values of the
 * recipe's params. Returns { sheets: [new sheets], graphs: [new graphs, the layout last], main: id to show }.
 */
export function buildRecipe(recipe, sheets, map, params = {}, { style = 'sac' } = {}) {
  const problems = checkRoles(recipe, sheets, map);
  if (problems.length) throw new Error(problems.join(' '));
  const base = style === 'neutral' ? 'neutral' : 'sac';
  const p = Object.fromEntries((recipe.params || []).map(q => [q.key, params[q.key] ?? paramDefault(q, base)]));
  const out = withRecipeStyle(base, () => recipe.build(sheets, map, p));
  const graphs = out.graphs || [], made = out.sheets || [], group = uid();
  // provenance, for presets and Rebuild: which recipe, columns, options and sheets made these graphs
  const spec = { id: recipe.id, group, map: JSON.parse(JSON.stringify(map)), params: p, sheets: (sheets || []).slice(0, recipe.sheets === 2 ? 2 : 1).map(s => (s ? { id: s.id, name: s.name } : null)), sig: dataSignature((sheets || []).slice(0, recipe.sheets === 2 ? 2 : 1)), style: base };
  graphs.forEach(g => { g.recipe = recipe.id; g.recipeSpec = spec; });
  made.forEach(s => { s.fromRecipe = group; });
  return { sheets: made, graphs, main: graphs[graphs.length - 1]?.id, note: out.note || '', spec };
}

// ── presets (F-PRESET): a recipe with its columns, options and data files, as a JSON file ─────────────────────
export const PRESET_KIND = 'padarthkhoj-recipe-preset';
/** "{experiment}/F03.csv" with { experiment: '2_HER_7feat' } → "2_HER_7feat/F03.csv". Unknown variables stay. */
export const resolveSource = (source, vars = {}) => String(source ?? '').replace(/\{(\w+)\}/g, (all, k) => (vars[k] !== undefined && vars[k] !== '' ? String(vars[k]) : all));
/** File name without folders and extension. */
export const sourceStem = source => String(source ?? '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
/** Sheet name a preset file gets when imported: "2_HER_7feat · F03_parity_train_test" (just the stem without an experiment). */
export const presetSheetName = (source, vars = {}) => (vars.experiment ? `${vars.experiment} · ${sourceStem(resolveSource(source, vars))}` : sourceStem(resolveSource(source, vars)));

/** A preset from the provenance of a recipe build (spec) and the data file names (one per sheet). */
export function makePreset(spec, { title = '', experiment = '', sources = [] } = {}) {
  const strip = n => String(n ?? '').replace(/^.* · /, '');
  return { kind: PRESET_KIND, version: 1, recipe: spec.id, title: title || recipeById(spec.id)?.type || spec.id, variables: { experiment },
    data: (spec.sheets || []).filter(Boolean).map((s, i) => ({ sheet: s.name, source: sources[i] || (experiment ? `{experiment}/${strip(s.name)}.csv` : `${strip(s.name)}.csv`) })),
    map: JSON.parse(JSON.stringify(spec.map || {})), params: JSON.parse(JSON.stringify(spec.params || {})), ...(spec.style ? { style: spec.style } : {}) };
}

/** Problems with a preset, as readable sentences (F-PRESET-06); [] when it can be used. */
export function checkPreset(obj) {
  const out = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return ['This file is not a recipe preset.'];
  if (obj.kind !== PRESET_KIND) out.push('This file is not a recipe preset (it has no "kind": "padarthkhoj-recipe-preset").');
  const r = recipeById(obj.recipe);
  if (!r) { out.push(`Unknown recipe “${obj.recipe ?? ''}”.`); return out; }
  if (!obj.map || typeof obj.map !== 'object') out.push('The preset has no column mapping ("map").');
  else r.roles.forEach(role => {
    const v = obj.map[role.key];
    if (role.kind === 'nums') { if (v !== undefined && !(Array.isArray(v) && v.every(x => typeof x === 'string'))) out.push(`“${role.key}” must be a list of column names.`); else if (!role.optional && !(v || []).length) out.push(`The preset does not say which columns are ${role.label.toLowerCase()} (“${role.key}”).`); }
    else if (v !== undefined && typeof v !== 'string') out.push(`“${role.key}” must be a column name.`);
    else if (!role.optional && !v) out.push(`The preset does not say which column is ${role.label.toLowerCase()} (“${role.key}”).`);
  });
  const need = r.roles.length ? (r.sheets === 2 ? 2 : 1) : 0;
  if (!Array.isArray(obj.data) || obj.data.length < need) out.push(`The recipe needs ${need} data file${need === 1 ? '' : 's'} ("data").`);
  else obj.data.forEach((d, i) => { if (!d || (typeof d.source !== 'string' && typeof d.sheet !== 'string')) out.push(`Data entry ${i + 1} has no "source" file or "sheet" name.`); });
  if (obj.params !== undefined && (typeof obj.params !== 'object' || Array.isArray(obj.params))) out.push('"params" must be an object.');
  if (obj.variables !== undefined && (typeof obj.variables !== 'object' || Array.isArray(obj.variables))) out.push('"variables" must be an object.');
  return out;
}

/**
 * The sheet that holds a preset's data entry: the imported file for these variables ("exp · stem"), else, when the
 * variables are the ones the preset was saved with (or there are none), the sheet of the same name or file stem.
 */
export function findPresetSheet(sheets, entry, vars = {}, savedVars = {}) {
  const want = presetSheetName(entry.source || entry.sheet, vars), same = (vars.experiment || '') === (savedVars.experiment || '');
  return sheets.find(s => s.name === want) || (same ? sheets.find(s => s.name === entry.sheet) || sheets.find(s => s.name === sourceStem(entry.source)) : null) || null;
}
/** The file in a chosen data folder (File objects with webkitRelativePath) that matches a resolved source path. */
export function findPresetFile(files, source) {
  const want = String(source).replace(/\\/g, '/').replace(/^\.?\//, ''), rel = f => String(f.webkitRelativePath || f.name).replace(/\\/g, '/');
  return [...files].find(f => rel(f) === want || rel(f).endsWith(`/${want}`)) || [...files].find(f => f.name === want.split('/').pop() && !want.includes('/')) || null;
}

/** The shape of a sheet: number columns, category columns (2…30 values), name columns (one value per row), … */
export function sheetShape(sheet) {
  const cols = sheet?.columns || [], rows = Math.max(0, ...cols.map(c => c.values.length));
  const nums = cols.filter(c => !isText(c) && c.values.some(isNum)), texts = cols.filter(isText);
  const cats = texts.filter(c => nLevels(c) >= 2 && nLevels(c) <= Math.min(30, Math.max(2, rows - 1))), names = texts.filter(c => nLevels(c) === rows && rows > 1);
  const hit = h => cols.some(c => HINTS[h].some(re => re.test(c.name || '')));
  return { rows, nums: nums.length, cats: cats.length, names: names.length, target: hit('target'), preds: hit('pred'), errs: hit('err'),
    negative: nums.some(c => c.values.some(v => isNum(v) && v < 0)), square: names.length > 0 && nums.length === rows && rows > 1 };
}
// How well each recipe suits a shape (0 = only when its column names match).
const SHAPE_WEIGHT = {
  T01: P => (P.target && P.preds ? 3 : P.nums >= 2 ? 0.6 : 0), T02: P => (P.cats && P.nums >= 2 ? (P.target && P.preds ? 2 : 0.4) : 0), T03: () => 0,
  T04: P => (P.cats && P.nums >= 2 ? (P.target && P.preds ? 2.5 : 0.8) : 0), T05: P => (P.cats && P.target && P.preds ? 2 : 0), T13: P => (P.target && P.preds ? 1.2 : 0),
  DR: P => (P.target && P.preds && P.names && P.rows <= 40 ? 1.5 : 0), T06: P => (P.cats >= 2 && P.nums ? 2 : 0), T07: P => (P.names && P.nums >= 2 ? 0.8 : 0),
  T08: P => (P.square ? 4 : 0), T09: P => (P.nums ? 0.6 : 0), T10: P => ((P.names || P.cats) && P.nums && P.rows <= 30 ? 1.5 : 0),
  T11: P => (P.cats && P.nums >= 2 && P.errs ? 1.5 : 0), T12: P => (P.names && P.nums === 1 && P.rows <= 30 ? 1 : 0), T14: P => (P.cats && P.nums ? 1.4 : 0),
  T15: () => 0, T16: P => (P.names && P.nums && P.rows <= 60 ? 0.8 : 0), T17: P => (P.names && P.negative && P.nums ? 1 : 0), T18: P => (P.names && P.nums && P.rows <= 40 ? 1.2 : 0),
  T19: () => 0, T20: P => (P.nums >= 2 ? 0.3 : 0), T21: P => (P.nums >= 2 ? 0.9 : 0), T22: P => ((P.cats || P.names) && P.nums >= 3 && P.rows <= 30 ? 0.7 : 0), T23: P => (P.nums >= 3 ? 0.7 : 0),
};
/** Can a recipe be made from these sheets? { ok, reason } (the reason in words when it cannot). */
export function recipeFit(recipe, sheets) {
  if (!recipe.roles.length) return { ok: true, reason: '' };
  if (recipe.sheets === 2 && !sheets[1]) return { ok: false, reason: 'needs a second sheet' };
  const P = checkRoles(recipe, sheets, guessRoles(recipe, sheets));
  if (!P.length) return { ok: true, reason: '' };
  const need = recipe.roles.filter(r => !r.optional), nText = need.filter(r => r.kind === 'text').length, nNum = need.filter(r => r.kind !== 'text').length;
  const sh = sheets[0], texts = (sh?.columns || []).filter(isText).length, nums = (sh?.columns || []).filter(c => !isText(c) && c.values.some(isNum)).length;
  if (texts < nText) return { ok: false, reason: `needs ${nText} text (category) column${nText === 1 ? '' : 's'}` };
  if (nums < nNum) return { ok: false, reason: `needs ${nNum} number column${nNum === 1 ? '' : 's'}` };
  return { ok: false, reason: P[0].replace(/\.$/, '').toLowerCase() };
}
/**
 * Recipes that suit a sheet, best first: from its shape (kinds and counts of columns, a target-like column, …) and
 * from column names that match. [{ id, name, score, why }]
 */
export function suggestRecipes(sheet, n = 4) {
  if (!sheet?.columns?.length) return [];
  const P = sheetShape(sheet);
  return RECIPES.filter(r => r.roles.length && r.sheets !== 2).map(r => {
    if (!recipeFit(r, [sheet]).ok) return null;
    const m = guessRoles(r, [sheet], { strict: true }), named = r.roles.filter(q => (Array.isArray(m[q.key]) ? m[q.key].length : m[q.key])).length, w = (SHAPE_WEIGHT[r.id] || (() => 0))(P);
    if (!w && named < 2) return null;
    return { id: r.id, name: r.type || r.name, score: w + 0.5 * named, why: named ? 'shape and column names' : 'shape of the data' };
  }).filter(Boolean).sort((a, b) => b.score - a.score).filter((x, k, a) => a.findIndex(y => recipeById(y.id).type === recipeById(x.id).type) === k).slice(0, n);
}
