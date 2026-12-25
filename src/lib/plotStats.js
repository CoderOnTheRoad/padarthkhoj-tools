// Statistics for the Data Plotter: descriptive summary, t-tests, one-way ANOVA, correlation, and splines.
// p-values use the exact Student-t and F distributions (regularised incomplete beta), as SciPy does.
import { incBeta, tCdf } from './plotAnalysis.js';
import { compileFormula } from './plotCore.js';

const finite = a => a.filter(v => typeof v === 'number' && Number.isFinite(v));

/** Quantile with linear interpolation between order statistics (NumPy / R type 7). */
export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const h = (sorted.length - 1) * q, lo = Math.floor(h);
  return sorted[lo] + (h - lo) * ((sorted[lo + 1] ?? sorted[lo]) - sorted[lo]);
}

/** Summary of one column: n, mean, SD (n − 1), SEM, min, quartiles, median, max, sum, missing. */
export function describe(values) {
  const v = finite(values), n = v.length, s = [...v].sort((a, b) => a - b), sum = v.reduce((a, b) => a + b, 0), mean = n ? sum / n : NaN;
  const sd = n > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : NaN;
  return { n, missing: values.length - n, mean, sd, sem: n > 1 ? sd / Math.sqrt(n) : NaN, min: s[0] ?? NaN, q1: quantile(s, 0.25), median: quantile(s, 0.5), q3: quantile(s, 0.75), max: s[n - 1] ?? NaN, sum };
}

const twoSidedT = (t, dof) => (Number.isFinite(t) ? 2 * (1 - tCdf(Math.abs(t), dof)) : NaN);

/**
 * Student t-tests, two-sided. kind: 'welch' (two samples, unequal variances), 'pooled' (equal variances),
 * 'paired' (pairs row by row), 'one' (one sample against mu). Returns { t, dof, p, diff, ci95: [lo, hi] }.
 */
export function tTest(a, b, { kind = 'welch', mu = 0, level = 0.95 } = {}) {
  let t, dof, diff, se;
  if (kind === 'paired' || kind === 'one') {
    const d = kind === 'paired' ? a.map((v, i) => (typeof v === 'number' && typeof b[i] === 'number' ? v - b[i] : NaN)) : a;
    const s = describe(d); if (s.n < 2) throw new Error('A t-test needs at least two values.');
    diff = s.mean - (kind === 'one' ? mu : 0); se = s.sem; dof = s.n - 1;
  } else {
    const A = describe(a), B = describe(b); if (A.n < 2 || B.n < 2) throw new Error('Each sample needs at least two values.');
    diff = A.mean - B.mean;
    if (kind === 'pooled') { dof = A.n + B.n - 2; const sp2 = ((A.n - 1) * A.sd ** 2 + (B.n - 1) * B.sd ** 2) / dof; se = Math.sqrt(sp2 * (1 / A.n + 1 / B.n)); }
    else { const va = A.sd ** 2 / A.n, vb = B.sd ** 2 / B.n; se = Math.sqrt(va + vb); dof = (va + vb) ** 2 / (va * va / (A.n - 1) + vb * vb / (B.n - 1)); }
  }
  t = diff / se;
  const tc = tCritical(level, dof);
  return { kind, t, dof, p: twoSidedT(t, dof), diff, se, ci: [diff - tc * se, diff + tc * se], level };
}

function tCritical(level, dof) {
  const q = 1 - (1 - level) / 2; let lo = 0, hi = 1;
  while (tCdf(hi, dof) < q && hi < 1e7) hi *= 2;
  for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (tCdf(m, dof) < q) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

/** Upper tail of the F distribution, P(F > f). */
export function fSurvival(f, d1, d2) { return f > 0 ? incBeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2) : 1; }

/** One-way ANOVA over groups (arrays): { F, df1, df2, p, ssBetween, ssWithin, means, n }. */
export function anova(groups) {
  const G = groups.map(finite).filter(g => g.length), k = G.length, N = G.reduce((a, g) => a + g.length, 0);
  if (k < 2) throw new Error('ANOVA needs at least two groups with data.');
  if (N - k < 1) throw new Error('ANOVA needs more values than groups.');
  const grand = G.flat().reduce((a, b) => a + b, 0) / N, means = G.map(g => g.reduce((a, b) => a + b, 0) / g.length);
  const ssB = G.reduce((a, g, j) => a + g.length * (means[j] - grand) ** 2, 0), ssW = G.reduce((a, g, j) => a + g.reduce((s, v) => s + (v - means[j]) ** 2, 0), 0);
  const df1 = k - 1, df2 = N - k, F = (ssB / df1) / (ssW / df2);
  return { F, df1, df2, p: fSurvival(F, df1, df2), ssBetween: ssB, ssWithin: ssW, means, n: G.map(g => g.length) };
}

/** Pearson correlation of two columns (rows where both are numbers): { r, n, t, p }. */
export function pearson(a, b) {
  const X = [], Y = []; a.forEach((v, i) => { if (typeof v === 'number' && typeof b[i] === 'number' && Number.isFinite(v) && Number.isFinite(b[i])) { X.push(v); Y.push(b[i]); } });
  const n = X.length; if (n < 3) return { r: NaN, n, t: NaN, p: NaN };
  const mx = X.reduce((s, v) => s + v, 0) / n, my = Y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0; X.forEach((v, i) => { sxy += (v - mx) * (Y[i] - my); sxx += (v - mx) ** 2; syy += (Y[i] - my) ** 2; });
  const r = sxy / Math.sqrt(sxx * syy), t = r * Math.sqrt((n - 2) / Math.max(1e-300, 1 - r * r));
  return { r, n, t, p: Math.abs(r) >= 1 ? 0 : twoSidedT(t, n - 2) };
}

/** Correlation matrix of several columns: { r: [[…]], p: [[…]], n: [[…]] }. */
export function correlationMatrix(cols) {
  const k = cols.length, r = [], p = [], n = [];
  for (let i = 0; i < k; i++) { r.push([]); p.push([]); n.push([]); for (let j = 0; j < k; j++) { const c = i === j ? { r: 1, p: 0, n: finite(cols[i]).length } : pearson(cols[i], cols[j]); r[i].push(c.r); p[i].push(c.p); n[i].push(c.n); } }
  return { r, p, n };
}

/**
 * Cubic spline through (x, y) evaluated at xs. method: 'natural' (natural cubic spline, smooth second derivative)
 * or 'pchip' (shape-preserving, no overshoot, as SciPy PchipInterpolator). Outside the data range: null.
 */
export function spline(x, y, xs, { method = 'natural' } = {}) {
  const P = x.map((v, i) => [v, y[i]]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b)).sort((a, b) => a[0] - b[0]);
  const X = [], Y = []; P.forEach(([a, b]) => { if (X.length && a === X[X.length - 1]) return; X.push(a); Y.push(b); });
  const n = X.length; if (n < 2) throw new Error('Interpolation needs at least two points.');
  const h = X.slice(1).map((v, i) => v - X[i]), del = h.map((hi, i) => (Y[i + 1] - Y[i]) / hi);
  let m; // first derivatives at the knots (Hermite form)
  if (n === 2) m = [del[0], del[0]];
  else if (method === 'pchip') {
    m = Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) if (del[i - 1] * del[i] > 0) { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / del[i - 1] + w2 / del[i]); }
    const end = (h0, h1, d0, d1) => { let d = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1); if (Math.sign(d) !== Math.sign(d0)) d = 0; else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(d) > Math.abs(3 * d0)) d = 3 * d0; return d; };
    m[0] = end(h[0], h[1], del[0], del[1]); m[n - 1] = end(h[n - 2], h[n - 3], del[n - 2], del[n - 3]);
  } else {
    // natural spline: solve the tridiagonal system for the second derivatives M (M0 = Mn-1 = 0)
    const M = Array(n).fill(0), a = Array(n).fill(0), b = Array(n).fill(1), c = Array(n).fill(0), r = Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) { a[i] = h[i - 1]; b[i] = 2 * (h[i - 1] + h[i]); c[i] = h[i]; r[i] = 6 * (del[i] - del[i - 1]); }
    for (let i = 1; i < n; i++) { const w = a[i] / b[i - 1]; b[i] -= w * c[i - 1]; r[i] -= w * r[i - 1]; }
    for (let i = n - 2; i >= 1; i--) M[i] = (r[i] - c[i] * M[i + 1]) / b[i];
    M[n - 1] = 0;
    m = X.map((_, i) => (i < n - 1 ? del[i] - h[i] * (2 * M[i] + M[i + 1]) / 6 : del[n - 2] + h[n - 2] * (M[n - 2] + 2 * M[n - 1]) / 6));
  }
  return xs.map(v => {
    if (!Number.isFinite(v) || v < X[0] || v > X[n - 1]) return null;
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (X[mid] <= v) lo = mid; else hi = mid; }
    const t = (v - X[lo]) / h[lo], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * Y[lo] + (t3 - 2 * t2 + t) * h[lo] * m[lo] + (-2 * t3 + 3 * t2) * Y[lo + 1] + (t3 - t2) * h[lo] * m[lo + 1];
  });
}

/** Ranks with ties given their average rank (1-based), as scipy.stats.rankdata(method='average'). */
export function rankAverage(v) {
  const idx = v.map((x, i) => i).sort((a, b) => v[a] - v[b]), r = Array(v.length);
  for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && v[idx[j + 1]] === v[idx[i]]) j++; const avg = (i + j) / 2 + 1; for (let k = i; k <= j; k++) r[idx[k]] = avg; i = j + 1; }
  return r;
}

/** Spearman rank correlation ρ and its p-value (t approximation, as scipy.stats.spearmanr). */
export function spearman(a, b) {
  const X = [], Y = []; a.forEach((v, i) => { if (typeof v === 'number' && typeof b[i] === 'number' && Number.isFinite(v) && Number.isFinite(b[i])) { X.push(v); Y.push(b[i]); } });
  if (X.length < 3) return { rho: NaN, n: X.length, p: NaN };
  const r = pearson(rankAverage(X), rankAverage(Y));
  return { rho: r.r, n: X.length, p: r.p };
}

/**
 * Regression metrics of predictions against actual values (rows where both are numbers), as scikit-learn:
 * R² = 1 − SS_res/SS_tot, MAE, RMSE, Pearson r, Spearman ρ, residual (pred − actual) mean, SD (n − 1) and
 * largest |error|, and how many predictions lie within ±tol of the actual value (|pred − actual| ≤ tol).
 */
export function regressionMetrics(actual, pred, { tol = 0.2 } = {}) {
  const A = [], P = []; actual.forEach((v, i) => { if (typeof v === 'number' && typeof pred[i] === 'number' && Number.isFinite(v) && Number.isFinite(pred[i])) { A.push(v); P.push(pred[i]); } });
  const n = A.length; if (!n) return { n: 0 };
  const mA = A.reduce((s, v) => s + v, 0) / n, res = P.map((p, i) => p - A[i]);
  const ssRes = res.reduce((s, e) => s + e * e, 0), ssTot = A.reduce((s, v) => s + (v - mA) ** 2, 0);
  const meanRes = res.reduce((s, e) => s + e, 0) / n, sdRes = n > 1 ? Math.sqrt(res.reduce((s, e) => s + (e - meanRes) ** 2, 0) / (n - 1)) : NaN;
  // |e| ≤ tol with a hair of slack for decimal values such as 0.6 − 0.4
  const within = res.filter(e => Math.abs(e) <= tol + 1e-12).length;
  return { n, R2: ssTot > 0 ? 1 - ssRes / ssTot : NaN, MAE: res.reduce((s, e) => s + Math.abs(e), 0) / n, RMSE: Math.sqrt(ssRes / n),
    pearson: pearson(A, P).r, spearman: spearman(A, P).rho, meanRes, sdRes, maxAbs: Math.max(...res.map(Math.abs)), within, withinText: `${within}/${n}`, tol };
}

/** Mulberry32: a small seeded random generator, so jittered plots look the same every time (F-DATA-16). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** n offsets uniform in [−width/2, width/2] from a fixed seed. */
export function jitter(n, width = 0.5, seed = 42) { const r = mulberry32(seed); return Array.from({ length: n }, () => (r() - 0.5) * width); }

/**
 * Evaluate a formula of x and y on an nx × ny grid over [x0, x1] × [y0, y1] (F-DATA-15), e.g. 0.74*exp(0.58*x*y^2).
 * Returns long columns { x, y, z } (x fastest), ready for a heat map or contour plot.
 */
export function evalGrid(expr, [x0, x1], [y0, y1], nx = 100, ny = 100) {
  nx = Math.max(2, Math.min(1000, Math.round(nx))); ny = Math.max(2, Math.min(1000, Math.round(ny)));
  const f = compileFormula(expr, { names: ['x', 'y'] }), N = nx * ny, X = new Array(N), Y = new Array(N);
  for (let j = 0; j < ny; j++) { const yv = y0 + (y1 - y0) * j / (ny - 1); for (let i = 0; i < nx; i++) { X[j * nx + i] = +(x0 + (x1 - x0) * i / (nx - 1)).toPrecision(12); Y[j * nx + i] = +yv.toPrecision(12); } }
  const get = name => (name === 'x' ? X : name === 'y' ? Y : undefined), Z = new Array(N);
  for (let k = 0; k < N; k++) Z[k] = f(get, k);
  return { x: X, y: Y, z: Z, nx, ny };
}

/**
 * Sheets made by a formula on a grid carry gridSpec { formula, xr, yr, nx, ny }. Saved, they keep only that (the values
 * are computed again on load), but only while the values still are exactly what the formula gives: an edited grid is
 * saved whole.
 */
export function leanGridSheet(s) {
  const G = s?.gridSpec; if (!G || s.columns.length < 3) return s;
  let g; try { g = evalGrid(G.formula, G.xr, G.yr, G.nx, G.ny); } catch { return s; }
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i] || (!Number.isFinite(v) && !Number.isFinite(b[i])));
  if (![g.x, g.y, g.z].every((v, k) => same(s.columns[k].values, v))) return s;
  return { ...s, columns: s.columns.map((c, k) => (k < 3 ? { ...c, values: [] } : c)) };
}
/** Fill a lean grid sheet again (in place). */
export function regenGridSheet(s) {
  const G = s?.gridSpec; if (!G || s.columns.length < 3 || s.columns[0].values?.length) return s;
  try { const g = evalGrid(G.formula, G.xr, G.yr, G.nx, G.ny); [g.x, g.y, g.z].forEach((v, k) => { s.columns[k].values = v; }); } catch { /* left empty */ }
  return s;
}

/**
 * Fill a metrics template (F-ANN-04): "{R2:.3f}", "{MAE:.3f}", "{RMSE}", "{n}", "{within}" (e.g. 11/16), "{spearman:.2f}".
 * Each line may start with [subset] to use only the rows whose subset column equals it, e.g.
 * "[train] Train  R²={R2:.3f}  MAE={MAE:.3f}\n[test] Test   R²={R2:.3f}  MAE={MAE:.3f}".
 */
export function metricsText(template, actual, pred, { subset = null, tol = 0.2 } = {}) {
  return String(template ?? '').split(/\\n|\n/).map(line => {
    const m = /^\s*\[([^\]]+)\]\s?/.exec(line), want = m ? m[1] : null, body = m ? line.slice(m[0].length) : line;
    const idx = actual.map((_, i) => i).filter(i => !want || (subset && String(subset[i] ?? '') === want));
    const r = regressionMetrics(idx.map(i => actual[i]), idx.map(i => pred[i]), { tol });
    // {R2:.3f} fixed digits; {meanRes:+.3f} with a sign (+0.012, −0.034)
    return body.replace(/\{(\w+)(?::(\+?)\.(\d+)f)?\}/g, (all, k, sg, dg) => {
      if (k === 'within') return r.withinText ?? '—';
      const v = r[k]; if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
      if (sg) return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(Number(dg))}`;
      return dg !== undefined ? v.toFixed(Number(dg)) : k === 'n' ? String(v) : String(+v.toPrecision(4));
    });
  }).join('\n');
}
