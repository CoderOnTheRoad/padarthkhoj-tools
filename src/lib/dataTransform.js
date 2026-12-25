// Sheet transforms for the Data Plotter: filter, multi-key sort with custom category orders, group-by,
// pivot, melt, code → label maps. Pure functions on column arrays; results match pandas
// (groupby(sort=True).agg, std with ddof=1, pivot_table(aggfunc='mean'), melt).

/** Category orders used in the single-atom-catalyst study (editable in the column settings). */
export const ORDER_PRESETS = Object.freeze({
  metals: { label: 'Metals (3d series)', order: ['Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Mo', 'Ru', 'Pd'] },
  sites: { label: 'Site types', order: ['C4', 'N4', 'N3C', 'N2C2', 'NC3', 'pc_system', 'pc_amine', 'tcnq'] },
  models: { label: 'Models', order: ['MLR', 'SVR', 'RFR', 'Symbolic'] },
  sets: { label: 'Data sets', order: ['train', 'cv', 'test', 'oof', 'hold-out'] },
  dimension: { label: 'Dimension', order: ['0', '1D', '2D'] },
  doping: { label: 'Doping', order: ['none', 'O', 'S', 'SO2'] },
});

/** Code → label maps of the study (F-DATA-11). */
export const CODE_PRESETS = Object.freeze({
  metal: { label: 'Metal codes', map: { 1: 'Co', 2: 'Cr', 3: 'Cu', 4: 'Fe', 5: 'Mn', 6: 'Ni', 7: 'Pd', 8: 'Ru', 9: 'Sc', 10: 'V', 11: 'Zn', 12: 'Mo' } },
  type: { label: 'Site-type codes', map: { 1: 'C4', 2: 'N4', 3: 'N3C', 4: 'N2C2', 5: 'NC3', 6: 'pc_system', 7: 'pc_amine', 8: 'tcnq' } },
  doping: { label: 'Doping codes', map: { 0: 'none', 1: 'O', 2: 'S', 3: 'SO2' } },
  dimension: { label: 'Dimension codes', map: { 0: '0', 1: '1D', 2: '2D' } },
});

const blank = v => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
const key = v => (blank(v) ? '' : String(v));

/** "1=Co; 2=Cr" or "1 Co, 2 Cr" → { '1': 'Co', '2': 'Cr' }. */
export function parseCodeMap(text) {
  const out = {};
  String(text || '').split(/[;,\n]+/).forEach(part => {
    const m = /^\s*([^=:\s]+)\s*[=:\s]\s*(.+?)\s*$/.exec(part);
    if (m) out[m[1]] = m[2];
  });
  return out;
}
export const codeMapText = map => Object.entries(map).map(([k, v]) => `${k}=${v}`).join('; ');

/** Labels for a column of codes; unknown codes stay as they are (as text). */
export function applyCodes(values, map) {
  return values.map(v => (blank(v) ? '' : Object.prototype.hasOwnProperty.call(map, String(v)) ? map[String(v)] : String(v)));
}

/** "V, Cr, Mn" → ['V', 'Cr', 'Mn']. */
export const parseOrder = text => String(text || '').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);

/**
 * Compare two cell values for sorting: blanks last; numbers numerically; texts in the custom order first (in that
 * order), then naturally (a2 < a10). dir = 1 ascending, -1 descending (blanks stay last).
 */
export function compareCells(a, b, dir = 1, order = null) {
  const ba = blank(a), bb = blank(b);
  if (ba || bb) return ba - bb;
  if (order && order.length) {
    const ia = order.indexOf(String(a)), ib = order.indexOf(String(b));
    if (ia >= 0 || ib >= 0) { if (ia < 0) return 1; if (ib < 0) return -1; if (ia !== ib) return dir * (ia - ib); return 0; }
  }
  if (typeof a === 'number' && typeof b === 'number') return dir * (a - b);
  if (typeof a === 'number') return -1;
  if (typeof b === 'number') return 1;
  return dir * String(a).localeCompare(String(b), undefined, { numeric: true });
}

/** Row order for a multi-key sort: keys = [{ values, dir, order }]. Stable (ties keep their order). */
export function sortIndex(n, keys) {
  const idx = Array.from({ length: n }, (_, i) => i);
  idx.sort((i, j) => { for (const k of keys) { const c = compareCells(k.values[i], k.values[j], k.dir || 1, k.order); if (c) return c; } return i - j; });
  return idx;
}

/** Distinct values of a column in display order: custom order first, then natural order (pandas sort=True). */
export function levels(values, order = null) {
  const seen = new Map(); values.forEach(v => { if (!blank(v)) { const k = key(v); if (!seen.has(k)) seen.set(k, v); } });
  return [...seen.values()].sort((a, b) => compareCells(a, b, 1, order)).map(key);
}

const nums = a => a.filter(v => typeof v === 'number' && Number.isFinite(v));
export const AGGREGATES = Object.freeze({
  mean: { label: 'mean', f: a => { const v = nums(a); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; } },
  std: { label: 'std (n − 1)', f: a => { const v = nums(a); if (v.length < 2) return null; const m = v.reduce((s, x) => s + x, 0) / v.length; return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)); } },
  count: { label: 'count', f: a => a.filter(v => !blank(v)).length },
  min: { label: 'min', f: a => { const v = nums(a); return v.length ? Math.min(...v) : null; } },
  max: { label: 'max', f: a => { const v = nums(a); return v.length ? Math.max(...v) : null; } },
  sum: { label: 'sum', f: a => nums(a).reduce((s, x) => s + x, 0) },
  median: { label: 'median', f: a => { const v = nums(a).sort((x, y) => x - y), n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : null; } },
});

/**
 * Group rows by one or two key columns and aggregate value columns.
 * keys: [{ name, values, order }]; vals: [{ name, values }]; aggs: names from AGGREGATES plus 'share'
 * ('share' = rows in the group ÷ rows in its first-key group, or ÷ all rows with one key).
 * Returns columns [{ name, values, text }] — key columns first, then `<value> <agg>` columns, then n / share.
 */
export function groupBy(keys, vals, aggs, { mask = null } = {}) {
  const n = keys[0].values.length, rows = Array.from({ length: n }, (_, i) => i).filter(i => !(mask && mask[i]) && keys.every(k => !blank(k.values[i])));
  const lv = keys.map(k => levels(rows.map(i => k.values[i]), k.order));
  const groups = new Map();
  rows.forEach(i => { const g = keys.map(k => key(k.values[i])).join('\u0001'); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); });
  const ordered = [...groups.keys()].sort((a, b) => { const A = a.split('\u0001'), B = b.split('\u0001'); for (let k = 0; k < keys.length; k++) { const d = lv[k].indexOf(A[k]) - lv[k].indexOf(B[k]); if (d) return d; } return 0; });
  const firstTotals = new Map(); rows.forEach(i => { const f = key(keys[0].values[i]); firstTotals.set(f, (firstTotals.get(f) || 0) + 1); });
  const out = keys.map((k, j) => {
    const raw = ordered.map(g => g.split('\u0001')[j]), numeric = raw.every(v => v !== '' && Number.isFinite(Number(v))) && k.values.some(v => typeof v === 'number');
    return { name: k.name, values: numeric ? raw.map(Number) : raw, text: !numeric };
  });
  vals.forEach(v => aggs.filter(a => AGGREGATES[a]).forEach(a => out.push({ name: `${v.name} ${a}`, values: ordered.map(g => AGGREGATES[a].f(groups.get(g).map(i => v.values[i]))) })));
  if (!vals.length || (aggs.includes('share') && !aggs.includes('count'))) out.push({ name: 'n', values: ordered.map(g => groups.get(g).length) });
  if (aggs.includes('share')) out.push({ name: 'share', values: ordered.map(g => groups.get(g).length / (keys.length > 1 ? firstTotals.get(g.split('\u0001')[0]) : rows.length)) });
  return out;
}

/**
 * Pivot: one row per value of rowKey, one column per value of colKey, cells = aggregate of value (pandas
 * pivot_table, default mean). Empty cells are null. Returns columns [{ name, values, text }].
 */
export function pivot(rowKey, colKey, value, agg = 'mean', { mask = null } = {}) {
  const n = rowKey.values.length, rows = Array.from({ length: n }, (_, i) => i).filter(i => !(mask && mask[i]) && !blank(rowKey.values[i]) && !blank(colKey.values[i]));
  const R = levels(rows.map(i => rowKey.values[i]), rowKey.order), Cs = levels(rows.map(i => colKey.values[i]), colKey.order);
  const cell = new Map(); rows.forEach(i => { const k = `${key(rowKey.values[i])}\u0001${key(colKey.values[i])}`; if (!cell.has(k)) cell.set(k, []); cell.get(k).push(value.values[i]); });
  const f = AGGREGATES[agg]?.f || AGGREGATES.mean.f;
  const numericRows = R.every(v => Number.isFinite(Number(v))) && rowKey.values.some(v => typeof v === 'number');
  return [{ name: rowKey.name, values: numericRows ? R.map(Number) : R, text: !numericRows },
    ...Cs.map(c => ({ name: c, values: R.map(r => { const v = cell.get(`${r}\u0001${c}`); return v ? f(v) : null; }) }))];
}

/**
 * Melt (wide → long): every value column becomes rows of (id columns…, variable, value).
 * ids/values: [{ name, values, text }]. Row order as pandas: all rows of the first value column, then the next.
 */
export function melt(ids, values, { varName = 'variable', valueName = 'value', stripPrefix = '' } = {}) {
  const n = Math.max(0, ...ids.map(c => c.values.length), ...values.map(c => c.values.length));
  const out = ids.map(c => ({ name: c.name, values: [], text: c.text }));
  const vr = { name: varName, values: [], text: true }, vl = { name: valueName, values: [] };
  values.forEach(v => {
    const label = stripPrefix && v.name.startsWith(stripPrefix) ? v.name.slice(stripPrefix.length) : v.name;
    for (let i = 0; i < n; i++) { ids.forEach((c, j) => out[j].values.push(c.values[i] ?? null)); vr.values.push(label); vl.values.push(v.values[i] ?? null); }
  });
  return [...out, vr, vl];
}

/** Longest common prefix of column names ending in _ or space (pred_MLR, pred_SVR → "pred_"), for melt labels. */
export function commonPrefix(names) {
  if (names.length < 2) return '';
  let p = names[0]; names.forEach(nm => { while (!nm.startsWith(p)) p = p.slice(0, -1); });
  const cut = Math.max(p.lastIndexOf('_'), p.lastIndexOf(' '));
  return cut >= 0 ? p.slice(0, cut + 1) : '';
}

/** Rows kept by a condition: run(row) → truthy. Returns a boolean array (true = keep). */
export function keepRows(n, run) { return Array.from({ length: n }, (_, i) => { try { const v = run(i); return v !== null && v !== 0 && v !== false && !Number.isNaN(v); } catch { return false; } }); }

/**
 * Robust z-score with MAD = median |x − median| and the normal-consistency factor 1.4826 (as in the study):
 * centre: true → (x − median) / (1.4826·MAD) (robust_z); false → x / (1.4826·MAD) (robust_z0, for residuals that
 * are already centred on zero — this is how the outlier z of F01_outlier_detection.csv was computed).
 */
export const MAD_SCALE = 1.4826;
export function robustStats(values) {
  const v = nums(values).sort((a, b) => a - b), med = AGGREGATES.median.f(v);
  return { median: med, mad: AGGREGATES.median.f(v.map(x => Math.abs(x - med))) };
}
export function robustZ(values, { center = true } = {}) {
  const { median, mad } = robustStats(values);
  return values.map(x => (typeof x === 'number' && Number.isFinite(x) && mad > 0 ? (x - (center ? median : 0)) / (MAD_SCALE * mad) : null));
}
