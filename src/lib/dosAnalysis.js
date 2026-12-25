// ─────────────────────────────────────────────────────────────────────────────
// DOS smoothing and window integration shared by the Scientific DOS Plotter
// and the PDOS Analyzer. Pure functions only (no DOM), so they run in tests and
// benchmarks unchanged.
//
// Rules:
//  • Broadening is for display. Integrals, shares and band edges always use the
//    raw (unbroadened) data.
//  • Broadening keeps the trapezoid area exactly: every source point's kernel is
//    normalised over the actual (possibly uneven) grid, so no weight is lost at
//    the grid ends.
//  • Spin-down channels are integrated as |down| (some codes store them negative).
// ─────────────────────────────────────────────────────────────────────────────

export const FWHM_PER_SIGMA = 2 * Math.sqrt(2 * Math.LN2); // ≈ 2.3548
export const SMOOTHING_KINDS = Object.freeze(['gaussian', 'lorentzian']);
export const SMOOTHING_METHODS = Object.freeze([
  { id: 'none', label: 'None (raw data)' },
  { id: 'gaussian', label: 'Gaussian broadening' },
  { id: 'lorentzian', label: 'Lorentzian broadening' },
  { id: 'savgol', label: 'Savitzky–Golay' },
  { id: 'average', label: 'Adjacent averaging' },
]);
export const WINDOW_PRESETS = Object.freeze([
  { id: 'to-fermi', label: 'Up to E_F' },
  { id: 'valence', label: 'Valence band' },
  { id: 'conduction', label: 'Conduction band' },
  { id: 'fermi-1', label: '±1 eV around E_F' },
]);

const TOTAL_RE = /^(?:ldos|total|tdos|dos|tot|sum)$/i;

/** Trapezoid weights for an uneven grid: ∫f dE ≈ Σ w_i f_i. */
export function trapezoidWeights(energy) {
  const n = energy.length; const w = new Float64Array(n);
  for (let i = 1; i < n; i += 1) { const half = (energy[i] - energy[i - 1]) / 2; w[i - 1] += half; w[i] += half; }
  return w;
}

/** ∫ values dE over the whole grid (trapezoid rule). */
export function trapezoid(energy, values) {
  let area = 0;
  for (let i = 1; i < energy.length; i += 1) area += (energy[i] - energy[i - 1]) * (values[i - 1] + values[i]) / 2;
  return area;
}

function lowerIndex(energy, x) {
  let lo = 0, hi = energy.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (energy[mid] <= x) lo = mid; else hi = mid; }
  return lo;
}

/** Linear interpolation of values at energy x (clamped to the grid). */
export function interpolateAt(energy, values, x) {
  if (x <= energy[0]) return values[0];
  if (x >= energy.at(-1)) return values.at(-1);
  const i = lowerIndex(energy, x); const t = (x - energy[i]) / (energy[i + 1] - energy[i]);
  return values[i] + t * (values[i + 1] - values[i]);
}

/**
 * ∫_{eMin}^{eMax} values dE with the trapezoid rule on the raw grid; the window
 * ends are linearly interpolated, and the window is clipped to the grid.
 */
export function integrateWindow(energy, values, eMin, eMax) {
  if (!energy?.length || energy.length !== values?.length) return 0;
  let a = Number(eMin), b = Number(eMax);
  if (!Number.isFinite(a)) a = energy[0];
  if (!Number.isFinite(b)) b = energy.at(-1);
  if (a > b) [a, b] = [b, a];
  a = Math.max(a, energy[0]); b = Math.min(b, energy.at(-1));
  if (!(b > a)) return 0;
  let area = 0; let x0 = a; let y0 = interpolateAt(energy, values, a);
  for (let i = lowerIndex(energy, a) + 1; i < energy.length && energy[i] < b; i += 1) {
    if (energy[i] <= a) continue;
    area += (energy[i] - x0) * (y0 + values[i]) / 2; x0 = energy[i]; y0 = values[i];
  }
  area += (b - x0) * (y0 + interpolateAt(energy, values, b)) / 2;
  return area;
}

/** Running integral from the bottom of the grid (integrated DOS). */
export function cumulativeIntegral(energy, values) {
  const out = new Array(energy.length).fill(0);
  for (let i = 1; i < energy.length; i += 1) out[i] = out[i - 1] + (energy[i] - energy[i - 1]) * (values[i - 1] + values[i]) / 2;
  return out;
}

/**
 * Gaussian (σ = standard deviation) or Lorentzian broadening for display.
 * The Lorentzian uses the same FWHM as a Gaussian of the same σ, so the slider
 * means the same width for both. σ ≤ 0 returns a copy of the raw data.
 * Area is preserved exactly (trapezoid rule on the same grid).
 */
export function broaden(energy, values, { sigma = 0, kind = 'gaussian' } = {}) {
  const n = energy.length; const s = Number(sigma);
  if (!(s > 0) || n < 2) return Array.from(values);
  const lorentz = kind === 'lorentzian';
  const gamma = s * FWHM_PER_SIGMA / 2; // Lorentzian half width at half maximum
  const cutoff = lorentz ? 60 * gamma : 6 * s;
  const kernel = lorentz ? d => gamma / (Math.PI * (d * d + gamma * gamma)) : d => Math.exp(-0.5 * (d / s) ** 2) / (s * Math.sqrt(2 * Math.PI));
  const w = trapezoidWeights(energy); const out = new Float64Array(n);
  for (let j = 0; j < n; j += 1) {
    const vj = values[j]; if (!vj || !w[j]) continue;
    let lo = j; while (lo > 0 && energy[j] - energy[lo - 1] <= cutoff) lo -= 1;
    let hi = j; while (hi < n - 1 && energy[hi + 1] - energy[j] <= cutoff) hi += 1;
    let norm = 0; for (let i = lo; i <= hi; i += 1) norm += w[i] * kernel(energy[i] - energy[j]);
    if (!(norm > 0)) { out[j] += vj; continue; } // kernel narrower than the grid: keep the point
    const scale = w[j] * vj / norm;
    for (let i = lo; i <= hi; i += 1) out[i] += scale * kernel(energy[i] - energy[j]);
  }
  return Array.from(out);
}

const broadenCache = new WeakMap();
/** broaden() with a per-array cache, so redraws don't recompute. */
export function broadenCached(energy, values, options = {}) {
  const sigma = Number(options.sigma) || 0;
  if (!(sigma > 0)) return values;
  let byValues = broadenCache.get(values);
  if (!byValues) { byValues = new Map(); broadenCache.set(values, byValues); }
  const key = `${options.kind || 'gaussian'}:${sigma}:${energy.length}:${energy[0]}:${energy.at(-1)}`;
  if (!byValues.has(key)) byValues.set(key, broaden(energy, values, { sigma, kind: options.kind }));
  return byValues.get(key);
}

/** Split a channel name into base name and spin ('up' | 'down' | null). */
export function channelSpin(name) {
  const text = String(name);
  const bare = /^(up|down|dn)$/i.exec(text);
  if (bare) return { base: 'total', spin: /^up$/i.test(bare[1]) ? 'up' : 'down' };
  const m = /^(.+?)[_\s-](up|down|dn)$/i.exec(text);
  if (!m) return { base: text, spin: null };
  return { base: m[1], spin: /^up$/i.test(m[2]) ? 'up' : 'down' };
}
export const isTotalChannel = name => TOTAL_RE.test(channelSpin(name).base);

/**
 * Window integrals per curve, grouped into spin pairs.
 * @param {number[]} energy
 * @param {Record<string, number[]>} channels raw channels (any sign for spin-down)
 * @param {object} options { eMin, eMax, kind: 'orbital' | 'element' | 'total', prefix }
 * @returns rows { curve, kind, isTotal, up, down, sum, spin } with share % filled for non-total rows
 */
export function windowIntegrals(energy, channels, { eMin, eMax, kind = 'orbital', prefix = '' } = {}) {
  const groups = new Map();
  for (const [name, values] of Object.entries(channels)) {
    const { base, spin } = channelSpin(name);
    const g = groups.get(base) || { base, up: null, down: null, value: null };
    const area = integrateWindow(energy, values, eMin, eMax);
    if (spin === 'up') g.up = area; else if (spin === 'down') g.down = Math.abs(area); else g.value = area;
    groups.set(base, g);
  }
  const rows = [...groups.values()].map(g => {
    const spin = g.up !== null || g.down !== null;
    const up = spin ? (g.up ?? 0) : null; const down = spin ? (g.down ?? 0) : null;
    const total = isTotalChannel(g.base);
    return { curve: `${prefix}${g.base}`, base: g.base, kind: total ? 'total' : kind, isTotal: total, spin, up, down, sum: spin ? up + down : g.value, sharePct: null };
  });
  return withShares(rows);
}

/** Fill sharePct for rows that are not totals (share of the window, %). */
export function withShares(rows, filter = row => !row.isTotal && row.kind === 'orbital') {
  const parts = rows.filter(filter); const denom = parts.reduce((acc, row) => acc + Math.abs(row.sum), 0);
  rows.forEach(row => { row.sharePct = filter(row) && denom > 0 ? 100 * Math.abs(row.sum) / denom : null; });
  return rows;
}

/**
 * The curve treated as "total": an LDOS/total channel when present, otherwise
 * the sum of the other channels. Spin-down is taken as |down|. Returns
 * { values, up, down, source } on the same grid (raw data).
 */
export function totalCurve(energy, channels) {
  const names = Object.keys(channels);
  const totals = names.filter(isTotalChannel);
  const used = totals.length ? totals : names;
  const n = energy.length; const up = new Array(n).fill(0); const down = new Array(n).fill(0); let hasSpin = false;
  for (const name of used) {
    const { spin } = channelSpin(name); const v = channels[name];
    if (spin === 'down') { hasSpin = true; for (let i = 0; i < n; i += 1) down[i] += Math.abs(v[i]); }
    else { if (spin === 'up') hasSpin = true; for (let i = 0; i < n; i += 1) up[i] += v[i]; }
  }
  const values = up.map((v, i) => v + down[i]);
  return { values, up: hasSpin ? up : null, down: hasSpin ? down : null, source: totals.length ? totals.join(' + ') : 'sum of channels' };
}

/**
 * VBM, CBM and gap from raw total DOS around E_F.
 * A state counts when DOS > threshold (default 1 % of the maximum).
 * Metals (DOS(E_F) above threshold) report gap 0 and VBM = CBM = E_F.
 */
export function findBandEdges(energy, total, { fermi = 0, threshold = null, relThreshold = 0.01 } = {}) {
  if (!energy?.length) return null;
  const max = Math.max(...total.map(Math.abs));
  const thr = threshold ?? Math.max(1e-12, relThreshold * max);
  const occupied = i => Math.abs(total[i]) > thr;
  const atFermi = Math.abs(interpolateAt(energy, total, fermi));
  if (fermi < energy[0] || fermi > energy.at(-1)) return { fermi, threshold: thr, metal: false, vbm: null, cbm: null, gap: null, dosAtFermi: null };
  if (atFermi > thr) return { fermi, threshold: thr, metal: true, vbm: fermi, cbm: fermi, gap: 0, dosAtFermi: atFermi };
  let vbm = null, cbm = null;
  for (let i = energy.length - 1; i >= 0; i -= 1) if (energy[i] <= fermi && occupied(i)) { vbm = energy[i]; break; }
  for (let i = 0; i < energy.length; i += 1) if (energy[i] >= fermi && occupied(i)) { cbm = energy[i]; break; }
  return { fermi, threshold: thr, metal: false, vbm, cbm, gap: vbm !== null && cbm !== null ? cbm - vbm : null, dosAtFermi: atFermi };
}

/** Lower/upper end of the contiguous block of states starting at `from`, stepping `dir`; gaps ≥ minGap eV end the block. */
function blockEnd(energy, total, from, dir, thr, minGap = 1) {
  let i = lowerIndex(energy, from); if (dir > 0 && energy[i] < from) i += 1;
  let last = from; let lastOccupied = from;
  while (i >= 0 && i < energy.length) {
    if (Math.abs(total[i]) > thr) lastOccupied = energy[i];
    else if (Math.abs(energy[i] - lastOccupied) >= minGap) break;
    last = lastOccupied; i += dir;
  }
  return last;
}

/** Window [eMin, eMax] for a preset. Valence/conduction need edges from findBandEdges(). */
export function windowPreset(id, energy, total, edges, { minGap = 1 } = {}) {
  const lo = energy[0]; const hi = energy.at(-1); const ef = edges?.fermi ?? 0;
  if (id === 'to-fermi') return { eMin: lo, eMax: Math.min(hi, ef) };
  if (id === 'fermi-1') return { eMin: Math.max(lo, ef - 1), eMax: Math.min(hi, ef + 1) };
  if (!edges || !total) return null;
  const thr = edges.threshold;
  if (id === 'valence') {
    const top = edges.vbm ?? ef; return { eMin: blockEnd(energy, total, top, -1, thr, minGap), eMax: top };
  }
  if (id === 'conduction') {
    const bottom = edges.cbm ?? ef; return { eMin: bottom, eMax: blockEnd(energy, total, bottom, 1, thr, minGap) };
  }
  return null;
}

/**
 * Warnings when the display broadening is wide enough to blur E_F or the gap.
 * Compares raw vs broadened DOS at E_F and FWHM vs the gap/edge distances.
 */
export function blurWarnings(energy, total, broadened, edges, width) {
  const out = []; const fwhm = Number(width);
  if (!(fwhm > 0) || !edges) return out;
  if (!edges.metal && edges.gap !== null && edges.gap > 0) {
    if (fwhm >= edges.gap / 2) out.push(`Smoothing width ${fwhm.toFixed(2)} eV is at least half the ${edges.gap.toFixed(2)} eV gap: the gap looks narrower than it is.`);
    const nearest = Math.min(Math.abs(edges.fermi - edges.vbm), Math.abs(edges.cbm - edges.fermi));
    if (fwhm >= nearest) out.push(`Smoothing spreads states across E_F (nearest band edge is ${nearest.toFixed(2)} eV away).`);
  }
  if (edges.fermi >= energy[0] && edges.fermi <= energy.at(-1)) {
    const raw = interpolateAt(energy, total, edges.fermi); const smooth = interpolateAt(energy, broadened, edges.fermi);
    const scale = Math.max(Math.abs(raw), 0.01 * Math.max(...total.map(Math.abs)), 1e-12);
    const change = Math.abs(smooth - raw) / scale;
    if (change > 0.25 && !out.some(text => text.includes('E_F'))) out.push(`Smoothing changes the DOS at E_F by ${(100 * change).toFixed(0)} %.`);
  }
  return out;
}

const csvCell = value => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(Number(value.toPrecision(10))) : '';
  const text = String(value); return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** CSV of window integrals. rows from windowIntegrals(); meta adds header comments. */
export function integralsToCsv(rows, { eMin, eMax, fermi = 0, source = '', sigma = 0, kind = 'gaussian', smoothing = null } = {}) {
  const lines = [
    `# DOS window integrals (trapezoid rule on raw, unsmoothed data)`,
    `# window_eV,${csvCell(eMin)},${csvCell(eMax)}`,
    `# fermi_reference_eV,${csvCell(fermi)}`,
    `# display_smoothing,${csvCell(smoothing ?? (Number(sigma) > 0 ? `${kind} sigma=${sigma} eV` : 'none'))}${(smoothing ?? (Number(sigma) > 0 ? 'x' : 'none')) !== 'none' ? ' (not used in integrals)' : ''}`,
  ];
  if (source) lines.push(`# source,${csvCell(source)}`);
  lines.push('dataset,curve,type,integral_up,integral_down_abs,integral_total,share_pct');
  rows.forEach(row => lines.push([row.dataset ?? '', row.curve, row.kind, row.up, row.down, row.sum, row.sharePct].map(csvCell).join(',')));
  return `${lines.join('\n')}\n`;
}

/**
 * Total-DOS block of a VASP DOSCAR, including VASP's own integrated DOS.
 * Non-spin: E, DOS, IDOS. Spin: E, DOS↑, DOS↓, IDOS↑, IDOS↓.
 */
export function parseVaspTotalDos(text) {
  const lines = String(text).split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 7) throw new Error('DOSCAR is incomplete');
  const header = lines[5].trim().split(/\s+/).map(Number);
  const nedos = Math.trunc(header[2]); const fermiEnergy = header[3];
  if (!Number.isInteger(nedos) || nedos < 2 || !Number.isFinite(fermiEnergy)) throw new Error('Could not read NEDOS / E_F from DOSCAR');
  const rows = lines.slice(6, 6 + nedos).map(line => line.trim().split(/\s+/).map(Number));
  if (rows.length !== nedos || rows.some(row => row.some(v => !Number.isFinite(v)))) throw new Error('DOSCAR total-DOS block is incomplete');
  const width = rows[0].length;
  if (width !== 3 && width !== 5) throw new Error(`Unsupported total-DOS layout with ${width} columns`);
  const col = k => rows.map(row => row[k]);
  return width === 3
    ? { spinMode: 'non-spin', fermiEnergy, energy: col(0), dos: col(1), idos: col(2) }
    : { spinMode: 'spin', fermiEnergy, energy: col(0), dosUp: col(1), dosDown: col(2), idosUp: col(3), idosDown: col(4) };
}

// ── Origin-style data smoothing (point based; assumes an evenly spaced grid) ──

function solve(matrix, rhs) {
  const n = rhs.length; const a = matrix.map((row, i) => [...row, rhs[i]]);
  for (let c = 0; c < n; c += 1) {
    let p = c; for (let r = c + 1; r < n; r += 1) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = 0; r < n; r += 1) if (r !== c) { const f = a[r][c] / a[c][c]; for (let k = c; k <= n; k += 1) a[r][k] -= f * a[c][k]; }
  }
  return a.map((row, i) => row[n] / row[i]);
}

/** Least-squares weights that evaluate a degree-`order` polynomial fitted to points −h…h at position t. */
export function savgolWeights(window, order, t = 0) {
  const h = (window - 1) / 2; const m = order + 1;
  const ata = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => { let sum = 0; for (let k = -h; k <= h; k += 1) sum += k ** (i + j); return sum; }));
  const coef = solve(ata, Array.from({ length: m }, (_, i) => t ** i)); // (AᵀA)⁻¹ e(t)
  return Array.from({ length: window }, (_, idx) => { const k = idx - h; let w = 0; for (let i = 0; i < m; i += 1) w += coef[i] * k ** i; return w; });
}

/** Clamp window (odd, ≥ 3, ≤ n) and order (< window). */
export function smoothingParams(n, window, order) {
  let w = Math.max(3, Math.round(Number(window) || 3)); if (w % 2 === 0) w += 1;
  const maxOdd = n % 2 ? n : n - 1; w = Math.min(w, Math.max(3, maxOdd));
  const o = Math.max(0, Math.min(w - 1, Math.round(Number(order) || 0)));
  return { window: w, order: o };
}

/**
 * Savitzky–Golay smoothing (as in Origin, and SciPy savgol_filter with mode='interp'):
 * a polynomial of the given order is fitted to each window of points; near the ends the
 * polynomial fitted to the first/last full window is used.
 */
export function savitzkyGolay(values, { window = 11, order = 3 } = {}) {
  const n = values.length; if (n < 3) return Array.from(values);
  const p = smoothingParams(n, window, order); if (p.window > n) return Array.from(values);
  const h = (p.window - 1) / 2; const centre = savgolWeights(p.window, p.order, 0); const out = new Array(n);
  for (let i = h; i < n - h; i += 1) { let sum = 0; for (let k = 0; k < p.window; k += 1) sum += centre[k] * values[i - h + k]; out[i] = sum; }
  for (let i = 0; i < h; i += 1) {
    const left = savgolWeights(p.window, p.order, i - h); const right = savgolWeights(p.window, p.order, h - i);
    let a = 0, b = 0; for (let k = 0; k < p.window; k += 1) { a += left[k] * values[k]; b += right[k] * values[n - p.window + k]; }
    out[i] = a; out[n - 1 - i] = b;
  }
  return out;
}

/** Adjacent averaging (moving average) over `window` points; the window shrinks symmetrically at the ends. */
export function adjacentAverage(values, { window = 5 } = {}) {
  const n = values.length; const { window: w } = smoothingParams(n, window, 0); const h = (w - 1) / 2;
  const prefix = new Float64Array(n + 1); for (let i = 0; i < n; i += 1) prefix[i + 1] = prefix[i] + values[i];
  return Array.from({ length: n }, (_, i) => { const r = Math.min(h, i, n - 1 - i); return (prefix[i + r + 1] - prefix[i - r]) / (2 * r + 1); });
}

/** Normalise smoothing settings (also reads the older smoothKind + smoothSigma pair). */
export function smoothingSettings(source = {}) {
  const sigma = Math.max(0, Math.min(0.5, Number(source.smoothSigma) || 0));
  let method = source.smoothMethod;
  if (!SMOOTHING_METHODS.some(m => m.id === method)) method = sigma > 0 ? (source.smoothKind === 'lorentzian' ? 'lorentzian' : 'gaussian') : 'none';
  if ((method === 'gaussian' || method === 'lorentzian') && !(sigma > 0)) method = 'none';
  return { method, sigma, window: Math.max(3, Math.min(101, Math.round(Number(source.smoothWindow) || 11))), order: Math.max(0, Math.min(6, Math.round(Number(source.smoothOrder) || 0))) };
}
export const isSmoothing = source => smoothingSettings(source).method !== 'none';

/** Display smoothing with any method; the stored data are never changed. */
export function smoothCurve(energy, values, source = {}) {
  const s = smoothingSettings(source);
  if (s.method === 'gaussian' || s.method === 'lorentzian') return broaden(energy, values, { sigma: s.sigma, kind: s.method });
  if (s.method === 'savgol') return savitzkyGolay(values, { window: s.window, order: s.order });
  if (s.method === 'average') return adjacentAverage(values, { window: s.window });
  return values;
}

const smoothCache = new WeakMap();
export function smoothCached(energy, values, source = {}) {
  const s = smoothingSettings(source); if (s.method === 'none') return values;
  let byValues = smoothCache.get(values); if (!byValues) { byValues = new Map(); smoothCache.set(values, byValues); }
  const key = `${s.method}:${s.sigma}:${s.window}:${s.order}:${energy.length}:${energy[0]}:${energy.at(-1)}`;
  if (!byValues.has(key)) byValues.set(key, smoothCurve(energy, values, s.method === source.smoothMethod ? source : { ...source, smoothMethod: s.method }));
  return byValues.get(key);
}

/** Approximate width (eV) a smoothing setting blurs over, for the blur warning. */
export function smoothingWidth(energy, source = {}) {
  const s = smoothingSettings(source); const step = energy.length > 1 ? (energy.at(-1) - energy[0]) / (energy.length - 1) : 0;
  if (s.method === 'gaussian' || s.method === 'lorentzian') return s.sigma * FWHM_PER_SIGMA;
  if (s.method === 'average') return smoothingParams(energy.length, s.window, 0).window * step;
  if (s.method === 'savgol') { const p = smoothingParams(energy.length, s.window, s.order); return p.window * step / (1 + p.order / 2); }
  return 0;
}

// ── Spline line (drawing only) ────────────────────────────────────────────────

/** Fritsch–Carlson tangents: the cubic Hermite curve through every point never overshoots. */
export function monotoneTangents(xs, ys) {
  const n = xs.length; const m = new Array(n).fill(0); if (n < 2) return m;
  const d = []; for (let i = 0; i < n - 1; i += 1) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i += 1) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i += 1) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i]; const b = m[i + 1] / d[i]; const r = a * a + b * b;
    if (r > 9) { const t = 3 / Math.sqrt(r); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return m;
}

/** Value of the monotone spline at x (for tests and hit-testing). */
export function splineAt(xs, ys, tangents, x) {
  if (x <= xs[0]) return ys[0]; if (x >= xs.at(-1)) return ys.at(-1);
  const i = lowerIndex(xs, x); const h = xs[i + 1] - xs[i]; const t = (x - xs[i]) / h;
  const h00 = 2 * t ** 3 - 3 * t ** 2 + 1, h10 = t ** 3 - 2 * t ** 2 + t, h01 = -2 * t ** 3 + 3 * t ** 2, h11 = t ** 3 - t ** 2;
  return h00 * ys[i] + h10 * h * tangents[i] + h01 * ys[i + 1] + h11 * h * tangents[i + 1];
}

/** Short text for a smoothing setting, e.g. for CSV headers. */
export function smoothingLabel(source = {}) {
  const s = smoothingSettings(source);
  if (s.method === 'gaussian' || s.method === 'lorentzian') return `${s.method} sigma=${s.sigma} eV`;
  if (s.method === 'savgol') return `Savitzky-Golay ${s.window} points order ${Math.min(s.order, s.window - 1)}`;
  if (s.method === 'average') return `adjacent averaging ${s.window} points`;
  return 'none';
}
