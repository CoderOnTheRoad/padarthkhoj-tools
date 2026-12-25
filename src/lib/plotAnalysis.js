// ─────────────────────────────────────────────────────────────────────────────
// Data Plotter analysis: curve fitting, smoothing, baseline, normalisation, peaks,
// integration, differentiation, interpolation. Pure functions (no DOM), tested in node.
//
// Fitting: linear least squares (with standard errors) and Levenberg–Marquardt for
// non-linear models, with parameter standard errors from the covariance matrix
// s²·(JᵀJ)⁻¹, s² = χ²/(n − p) — the same convention as Origin, SciPy curve_fit
// (absolute_sigma=False) and the NIST StRD certified values.
// ─────────────────────────────────────────────────────────────────────────────

// ── small linear algebra ─────────────────────────────────────────────────────

/** Solve A·x = b (A n×n, copied) by Gaussian elimination with partial pivoting; null if singular. */
export function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-300) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** Inverse of a symmetric positive matrix (via n solves); null if singular. */
export function invert(A) {
  const n = A.length, cols = [];
  for (let j = 0; j < n; j++) { const e = Array.from({ length: n }, (_, i) => (i === j ? 1 : 0)); const c = solve(A, e); if (!c) return null; cols.push(c); }
  return A.map((_, i) => cols.map(c => c[i]));
}

const finitePairs = (x, y, w = null) => {
  const X = [], Y = [], Wt = [];
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (Number.isFinite(x[i]) && Number.isFinite(y[i]) && (!w || (Number.isFinite(w[i]) && w[i] > 0))) { X.push(x[i]); Y.push(y[i]); Wt.push(w ? w[i] : 1); }
  return { X, Y, W: Wt };
};

/** R² = 1 − SS_res / SS_tot (weighted when weights are given). */
function rSquared(Y, F, W) {
  const sw = W.reduce((a, b) => a + b, 0), mean = Y.reduce((a, v, i) => a + W[i] * v, 0) / sw;
  const ssr = Y.reduce((a, v, i) => a + W[i] * (v - F[i]) ** 2, 0), sst = Y.reduce((a, v, i) => a + W[i] * (v - mean) ** 2, 0);
  return sst > 0 ? 1 - ssr / sst : 1;
}

// ── linear least squares ─────────────────────────────────────────────────────

/**
 * Polynomial fit y = c0 + c1·x + … + c_d·x^d (weights optional, e.g. 1/σ²). x is centred and scaled internally
 * for a well-conditioned solve. Returns { coef, err, r2, chi2, dof, f(x) }.
 */
export function polyFit(x, y, degree = 1, { weights = null } = {}) {
  const { X, Y, W } = finitePairs(x, y, weights), n = X.length, p = degree + 1;
  if (n < p) throw new Error(`A degree-${degree} fit needs at least ${p} points.`);
  const mx = X.reduce((a, b) => a + b, 0) / n, sx = Math.sqrt(X.reduce((a, v) => a + (v - mx) ** 2, 0) / n) || 1;
  const U = X.map(v => (v - mx) / sx);
  const A = Array.from({ length: p }, () => Array(p).fill(0)), b = Array(p).fill(0);
  U.forEach((u, i) => { const pw = Array.from({ length: p }, (_, k) => u ** k); for (let r = 0; r < p; r++) { b[r] += W[i] * pw[r] * Y[i]; for (let c = 0; c < p; c++) A[r][c] += W[i] * pw[r] * pw[c]; } });
  const a = solve(A, b); if (!a) throw new Error('The points are degenerate for this polynomial (e.g. too few different x values).');
  const F = U.map(u => a.reduce((s, ak, k) => s + ak * u ** k, 0));
  const chi2 = Y.reduce((s, v, i) => s + W[i] * (v - F[i]) ** 2, 0), dof = n - p, s2 = dof > 0 ? chi2 / dof : 0;
  const cov = invert(A) || A.map(r => r.map(() => NaN));
  // back to the original x: c_j = Σ_k a_k C(k, j) (−mx)^(k−j) / sx^k ; the same linear map for the covariance
  const binom = (n2, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n2 - k + i) / i; return r; };
  const T = Array.from({ length: p }, (_, j) => Array.from({ length: p }, (_, k) => (k >= j ? binom(k, j) * (-mx) ** (k - j) / sx ** k : 0)));
  const coef = T.map(row => row.reduce((s, t, k) => s + t * a[k], 0));
  const covC = T.map(ri => T.map(rj => ri.reduce((s, t, k) => s + t * rj.reduce((q, u, l) => q + u * cov[k][l], 0), 0)));
  const err = covC.map((r, i) => Math.sqrt(Math.max(0, r[i] * s2)));
  const corr = covC.map((r, i) => r.map((v, j) => v / Math.sqrt(covC[i][i] * covC[j][j])));
  return { coef, err, r2: rSquared(Y, F, W), chi2, dof, redChi2: dof > 0 ? chi2 / dof : NaN, corr, meanInvW: W.reduce((t, w) => t + (w > 0 ? 1 / w : 0), 0) / n, cov: covC.map(r => r.map(v => v * s2)), f: v => coef.reduce((s, c, k) => s + c * v ** k, 0) };
}

/** Straight line y = a + b·x: { intercept, slope, errors, r2, f }. */
export function linearFit(x, y, opts) {
  const r = polyFit(x, y, 1, opts);
  return { ...r, intercept: r.coef[0], slope: r.coef[1], interceptErr: r.err[0], slopeErr: r.err[1] };
}

// ── non-linear least squares (Levenberg–Marquardt) ───────────────────────────

/**
 * Fit y ≈ model(params, x) by Levenberg–Marquardt with a numerical Jacobian.
 * opts: { weights, fixed: [bool per parameter], maxIter, tol }.
 * Returns { params, err, r2, chi2, dof, iterations, converged, f }.
 */
export function levenbergMarquardt(model, x, y, p0, { weights = null, fixed = null, lower = null, upper = null, maxIter = 400, tol = 1e-12 } = {}) {
  const lo = k => (lower && Number.isFinite(lower[k]) ? lower[k] : -Infinity), up = k => (upper && Number.isFinite(upper[k]) ? upper[k] : Infinity);
  const clamp = q => q.map((v, k) => Math.min(up(k), Math.max(lo(k), v)));
  p0 = clamp(p0);
  const { X, Y, W } = finitePairs(x, y, weights), n = X.length;
  const free = p0.map((_, k) => !(fixed && fixed[k])), idx = free.map((f, k) => (f ? k : -1)).filter(k => k >= 0), m = idx.length;
  if (n < m) throw new Error(`This model has ${m} free parameters but there are only ${n} points.`);
  let p = [...p0];
  const resid = q => { let s = 0; const r = Y.map((v, i) => { const e = v - model(q, X[i]); s += W[i] * e * e; return e; }); return { r, s }; };
  let cur = resid(p);
  if (!Number.isFinite(cur.s)) throw new Error('The model cannot be evaluated at the starting values: change them.');
  let lambda = 1e-3, it, converged = false;
  const jac = q => X.map(xi => idx.map(k => { const h = 1e-6 * (Math.abs(q[k]) || 1e-3), a = [...q], b = [...q]; a[k] += h; b[k] -= h; return (model(a, xi) - model(b, xi)) / (2 * h); }));
  let J = jac(p);
  for (it = 0; it < maxIter; it++) {
    const A = Array.from({ length: m }, () => Array(m).fill(0)), g = Array(m).fill(0);
    J.forEach((row, i) => { for (let a = 0; a < m; a++) { g[a] += W[i] * row[a] * cur.r[i]; for (let b = 0; b < m; b++) A[a][b] += W[i] * row[a] * row[b]; } });
    let improved = false;
    for (let tries = 0; tries < 12; tries++) {
      const Ad = A.map((r, a) => r.map((v, b) => (a === b ? v * (1 + lambda) + 1e-300 : v)));
      const d = solve(Ad, g); if (!d) { lambda *= 10; continue; }
      let q = [...p]; idx.forEach((k, a) => { q[k] += d[a]; }); q = clamp(q);
      const nxt = resid(q);
      if (Number.isFinite(nxt.s) && nxt.s <= cur.s) {
        const rel = (cur.s - nxt.s) / Math.max(cur.s, 1e-300), step = d.reduce((s, v, a) => Math.max(s, Math.abs(v) / (Math.abs(p[idx[a]]) + 1e-12)), 0);
        p = q; cur = nxt; lambda = Math.max(lambda / 10, 1e-15); improved = true;
        if (rel < tol || step < 1e-10) converged = true;
        break;
      }
      lambda *= 10;
    }
    if (!improved) { converged = true; break; }
    J = jac(p);
    if (converged) break;
  }
  const A = Array.from({ length: m }, () => Array(m).fill(0));
  J.forEach((row, i) => { for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) A[a][b] += W[i] * row[a] * row[b]; });
  const cov = invert(A), dof = n - m, s2 = dof > 0 ? cur.s / dof : 0;
  const err = p.map(() => 0); idx.forEach((k, a) => { err[k] = cov ? Math.sqrt(Math.max(0, cov[a][a] * s2)) : NaN; });
  // correlation matrix of the free parameters (full size, 0 for fixed ones)
  const corr = p.map((_, i) => p.map((__, j) => (i === j ? 1 : 0)));
  if (cov) idx.forEach((ki, a) => idx.forEach((kj, b) => { corr[ki][kj] = cov[a][b] / Math.sqrt(cov[a][a] * cov[b][b]); }));
  const atBound = p.map((v, k) => free[k] && ((Number.isFinite(lo(k)) && Math.abs(v - lo(k)) <= 1e-9 * (Math.abs(lo(k)) + 1)) || (Number.isFinite(up(k)) && Math.abs(v - up(k)) <= 1e-9 * (Math.abs(up(k)) + 1))));
  const F = X.map(xi => model(p, xi));
  const meanInvW = W.reduce((t, w) => t + (w > 0 ? 1 / w : 0), 0) / (n || 1);
  return { model, meanInvW, params: p, err, r2: rSquared(Y, F, W), chi2: cur.s, dof, redChi2: dof > 0 ? cur.s / dof : NaN, iterations: it + 1, converged, atBound, corr, cov: cov && s2 ? cov.map(r => r.map(v => v * s2)) : null, free: idx, f: v => model(p, v) };
}

// ── models ───────────────────────────────────────────────────────────────────

const LN2 = Math.LN2;
/** Built-in models: parameter names, formula text, function, and a starting guess from the data. */
export const MODELS = {
  linear: { label: 'Linear', names: ['a', 'b'], text: 'y = a + b·x' },
  poly2: { label: 'Polynomial (2nd order)', names: ['c0', 'c1', 'c2'], text: 'y = c0 + c1·x + c2·x²' },
  poly3: { label: 'Polynomial (3rd order)', names: ['c0', 'c1', 'c2', 'c3'], text: 'y = c0 + … + c3·x³' },
  gauss: {
    label: 'Gaussian', names: ['A', 'xc', 'FWHM', 'y0'], text: 'y = y0 + A·exp(−4 ln2 (x − xc)²/FWHM²)',
    f: (p, x) => p[3] + p[0] * Math.exp(-4 * LN2 * (x - p[1]) ** 2 / (p[2] * p[2])),
  },
  lorentz: {
    label: 'Lorentzian', names: ['A', 'xc', 'FWHM', 'y0'], text: 'y = y0 + A / (1 + 4 (x − xc)²/FWHM²)',
    f: (p, x) => p[3] + p[0] / (1 + 4 * (x - p[1]) ** 2 / (p[2] * p[2])),
  },
  voigt: {
    label: 'Pseudo-Voigt', names: ['A', 'xc', 'FWHM', 'η', 'y0'], text: 'y = y0 + A·[η·L + (1 − η)·G], same FWHM',
    // η is the Lorentzian share, kept within 0…1
    f: (p, x) => { const u = (x - p[1]) ** 2 / (p[2] * p[2]), e = Math.min(1, Math.max(0, p[3])); return p[4] + p[0] * (e / (1 + 4 * u) + (1 - e) * Math.exp(-4 * LN2 * u)); },
  },
  expdecay: { label: 'Exponential decay', names: ['A', 'τ', 'y0'], text: 'y = y0 + A·exp(−x/τ)', f: (p, x) => p[2] + p[0] * Math.exp(-x / p[1]) },
  expgrow: { label: 'Exponential growth', names: ['A', 'τ', 'y0'], text: 'y = y0 + A·exp(x/τ)', f: (p, x) => p[2] + p[0] * Math.exp(x / p[1]) },
  power: { label: 'Power law', names: ['A', 'n'], text: 'y = A·xⁿ', f: (p, x) => p[0] * x ** p[1] },
  arrhenius: { label: 'Arrhenius (x = T in K)', names: ['A', 'Ea (eV)'], text: 'y = A·exp(−Ea / kB·T)', f: (p, x) => p[0] * Math.exp(-p[1] / (8.617333262e-5 * x)) },
  peaks: { label: 'Several peaks (deconvolution)', names: [], text: 'y = y0 + Σ peakᵢ(x)' },
  custom: { label: 'Your own formula…', names: [], text: '' },
};

/** A starting guess for a peak: height, position and width from the data. */
function peakGuess(X, Y) {
  let k = 0; Y.forEach((v, i) => { if (v > Y[k]) k = i; });
  const base = Math.min(...Y), half = base + (Y[k] - base) / 2;
  let l = k, r = k; while (l > 0 && Y[l] > half) l--; while (r < Y.length - 1 && Y[r] > half) r++;
  const fwhm = Math.abs(X[r] - X[l]) || (Math.max(...X) - Math.min(...X)) / 10 || 1;
  return { A: Y[k] - base, xc: X[k], fwhm, y0: base };
}

/** Initial parameters for a built-in model. */
export function guess(model, x, y) {
  const { X, Y } = finitePairs(x, y);
  if (!X.length) return [];
  const o = X.map((_, i) => i).sort((a, b) => X[a] - X[b]), xs = o.map(i => X[i]), ys = o.map(i => Y[i]);
  if (model === 'gauss' || model === 'lorentz') { const g = peakGuess(xs, ys); return [g.A, g.xc, g.fwhm, g.y0]; }
  if (model === 'voigt') { const g = peakGuess(xs, ys); return [g.A, g.xc, g.fwhm, 0.5, g.y0]; }
  if (model === 'expdecay' || model === 'expgrow') {
    const y0 = model === 'expdecay' ? ys[ys.length - 1] : ys[0], span = xs[xs.length - 1] - xs[0] || 1;
    return [model === 'expdecay' ? ys[0] - y0 : ys[ys.length - 1] - y0 || 1, span / 3, y0];
  }
  if (model === 'power') { const pos = xs.map((v, i) => [v, ys[i]]).filter(([a, b]) => a > 0 && b > 0); if (pos.length > 1) { const l = polyFit(pos.map(q => Math.log(q[0])), pos.map(q => Math.log(q[1])), 1); return [Math.exp(l.coef[0]), l.coef[1]]; } return [1, 1]; }
  if (model === 'arrhenius') { const pos = xs.map((v, i) => [v, ys[i]]).filter(([a, b]) => a > 0 && b > 0); if (pos.length > 1) { const l = polyFit(pos.map(q => 1 / q[0]), pos.map(q => Math.log(q[1])), 1); return [Math.exp(l.coef[0]), -l.coef[1] * 8.617333262e-5]; } return [1, 0.5]; }
  return [];
}

/**
 * Compile your own model, e.g. "a*exp(-x/b) + c": x is the variable; any other single letters or words that are
 * not functions become parameters (in order of appearance). Returns { names, f(p, x) }.
 */
export function compileModel(expr, { columns = [] } = {}) {
  const FN = { sin: 'Math.sin', cos: 'Math.cos', tan: 'Math.tan', exp: 'Math.exp', ln: 'Math.log', log: 'Math.log10', log10: 'Math.log10', sqrt: 'Math.sqrt', abs: 'Math.abs', pow: 'Math.pow', atan: 'Math.atan', tanh: 'Math.tanh', cosh: 'Math.cosh', sinh: 'Math.sinh' };
  const CONST = { pi: 'Math.PI', kB: '8.617333262e-5' };
  const src = String(expr ?? '').trim().replace(/^y\s*=\s*/i, '');
  if (!src) throw new Error('Type a model, e.g. a*exp(-x/b) + c');
  // sheet columns named in the model (dz2_occ, `delG*N2H`) are input variables, read row by row (F-DATA-14)
  const cols = new Set(columns), vars = [], varIdx = w => { if (!vars.includes(w)) vars.push(w); return vars.indexOf(w); };
  const names = []; let out = '', i = 0;
  while (i < src.length) {
    const rest = src.slice(i); let m;
    if ((m = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(rest))) { out += m[0]; i += m[0].length; continue; }
    if ((m = /^\x60([^\x60]+)\x60/.exec(rest))) { if (!cols.has(m[1])) throw new Error(`No column “${m[1]}” in this sheet.`); out += `D[${varIdx(m[1])}][r]`; i += m[0].length; continue; }
    if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest))) {
      const w = m[0];
      if (w === 'x') out += 'x'; else if (FN[w]) out += FN[w]; else if (CONST[w]) out += `(${CONST[w]})`;
      else if (cols.has(w)) out += `D[${varIdx(w)}][r]`;
      else { if (!names.includes(w)) names.push(w); out += `p[${names.indexOf(w)}]`; }
      i += w.length; continue;
    }
    if (rest[0] === '^') { out += '**'; i++; continue; }
    if (/^[+\-*/(),.\s]/.test(rest)) { out += rest[0]; i++; continue; }
    throw new Error(`Unexpected “${rest[0]}” in the model.`);
  }
  if (!names.length) throw new Error('The model has no parameters to fit (use letters such as a, b, c).');
  let fn;
  try { fn = new Function('p', 'x', 'D', 'r', `"use strict"; return (${out});`); } catch { throw new Error('The model is not complete (check the brackets).'); }
  // with input columns the model is evaluated per row: bind(data, xs) → f(p, r) with r the row number in data
  return { names, vars, f: (p, x) => fn(p, x, [], 0), bind: (data, xs) => { const D = vars.map(v => data[v]); return (p, r) => fn(p, xs ? xs[r] : NaN, D, r); } };
}

/**
 * Fit a named model (or 'custom' with opts.expr). x/y from the plot; opts: { weights, p0, fixed, expr }.
 * Returns { names, params, err, r2, chi2, dof, f, text, converged }.
 */
export function fitModel(model, x, y, opts = {}) {
  if (model === 'linear' || model === 'poly2' || model === 'poly3') {
    const deg = { linear: 1, poly2: 2, poly3: 3 }[model], r = polyFit(x, y, deg, opts);
    const out = { model: (q, v) => q.reduce((t, c, k) => t + c * v ** k, 0), meanInvW: r.meanInvW, names: MODELS[model].names, params: r.coef, err: r.err, r2: r.r2, chi2: r.chi2, dof: r.dof, redChi2: r.redChi2, corr: r.corr, cov: r.cov, free: r.coef.map((_, k) => k), f: r.f, text: MODELS[model].text, converged: true, atBound: r.coef.map(() => false) };
    return { ...out, warnings: fitWarnings(out.names, out) };
  }
  let names, f, text;
  let rowWise = false;
  if (model === 'custom') {
    const c = compileModel(opts.expr, { columns: Object.keys(opts.columns || {}) }); names = c.names; text = `y = ${opts.expr}`;
    // a model of several columns: fit row by row (x = row number), e.g. b·exp(a·dz2_occ·dyz_down_occ²)
    if (c.vars.length) { f = c.bind(opts.columns, x); rowWise = c.vars; x = x.map((_, r) => r); } else f = c.f;
  }
  else if (model === 'peaks') { const c = peakSumModel(opts.shape, opts.npeaks); names = c.names; f = c.f; text = c.text; }
  else { const M = MODELS[model]; if (!M?.f) throw new Error('Unknown model.'); names = M.names; f = M.f; text = M.text; }
  const p0 = opts.p0 && opts.p0.length === names.length && opts.p0.every(Number.isFinite) ? opts.p0 : (model === 'custom' ? names.map(() => 1) : model === 'peaks' ? guessPeaks(opts.shape, opts.npeaks, x, y) : guess(model, x, y));
  // physical limits of the built-in models (a width is positive, η is a share); your own limits come on top
  const lower = names.map((_, k) => opts.lower?.[k]), upper = names.map((_, k) => opts.upper?.[k]);
  const setLo = (k, v) => { if (!Number.isFinite(lower[k]) || lower[k] < v) lower[k] = v; }, setUp = (k, v) => { if (!Number.isFinite(upper[k]) || upper[k] > v) upper[k] = v; };
  if (['gauss', 'lorentz', 'voigt'].includes(model)) setLo(2, 1e-12);
  if (model === 'voigt') { setLo(3, 0); setUp(3, 1); }
  if (model === 'peaks') peakSumModel(opts.shape, opts.npeaks).limits.forEach(([k, a, b]) => { if (Number.isFinite(a)) setLo(k, a); if (Number.isFinite(b)) setUp(k, b); });
  if (model === 'expdecay' || model === 'expgrow') setLo(1, 1e-300);
  const r = levenbergMarquardt(f, x, y, p0, { ...opts, lower, upper });
  const extra = model === 'peaks' ? { components: peakSumModel(opts.shape, opts.npeaks).components(r.params) } : {};
  return { names, ...r, ...extra, text, p0, rowWise, warnings: fitWarnings(names, r, { userBounded: names.map((_, k) => Number.isFinite(opts.lower?.[k]) || Number.isFinite(opts.upper?.[k])) }) };
}

/** Plain-language warnings about a fit that may not be trustworthy. */
export function fitWarnings(names, r, { userBounded = [] } = {}) {
  const w = [];
  if (!r.converged) w.push('The fit stopped before converging: try other start values or a narrower x range.');
  if (r.dof <= 0) w.push('There are no more points than free parameters: the errors cannot be estimated.');
  (r.atBound || []).forEach((b, k) => { if (b) w.push(`${names[k]} ended at ${userBounded[k] ? 'one of your limits' : 'its physical limit'} — the best value may lie beyond it.`); });
  r.params.forEach((v, k) => { const e = r.err?.[k]; if (Number.isFinite(e) && e > 0 && Math.abs(v) > 0 && e > Math.abs(v) && !(r.free && !r.free.includes(k))) w.push(`${names[k]} is poorly determined (error larger than the value).`); });
  if (Number.isFinite(r.r2) && r.r2 < 0.9) w.push(`R² = ${r.r2.toFixed(3)}: the model describes the data poorly — check the model, the range or the start values.`);
  if (r.corr) { for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (Math.abs(r.corr[i][j]) > 0.98) w.push(`${names[i]} and ${names[j]} are strongly correlated (r = ${r.corr[i][j].toFixed(3)}): the data cannot tell them apart well.`); }
  return w;
}


// ── several peaks, bands, global fits ───────────────────────────────────────

const PEAK_SHAPES = {
  gauss: { label: 'Gaussian', par: ['A', 'xc', 'w'], f: (A, xc, w, x) => A * Math.exp(-4 * LN2 * (x - xc) ** 2 / (w * w)) },
  lorentz: { label: 'Lorentzian', par: ['A', 'xc', 'w'], f: (A, xc, w, x) => A / (1 + 4 * (x - xc) ** 2 / (w * w)) },
  voigt: { label: 'Pseudo-Voigt', par: ['A', 'xc', 'w', 'η'], f: (A, xc, w, x, e) => { const u = (x - xc) ** 2 / (w * w); e = Math.min(1, Math.max(0, e)); return A * (e / (1 + 4 * u) + (1 - e) * Math.exp(-4 * LN2 * u)); } },
};
export const PEAK_SHAPE_LABELS = Object.fromEntries(Object.entries(PEAK_SHAPES).map(([k, v]) => [k, v.label]));

/**
 * A sum of n peaks of one shape on a flat background: parameters A1, xc1, w1 (, η1), A2, …, y0 (w = FWHM).
 * Returns { names, f, text, limits: [[index, lower, upper]], components(p) → [f1, f2, …] (each without y0) }.
 */
export function peakSumModel(shape = 'gauss', n = 2) {
  const S = PEAK_SHAPES[shape] || PEAK_SHAPES.gauss, k = S.par.length; n = Math.max(1, Math.min(20, Math.round(n) || 1));
  const names = []; for (let j = 1; j <= n; j++) S.par.forEach(q => names.push(`${q}${j}`)); names.push('y0');
  const one = (p, j, x) => S.f(p[j * k], p[j * k + 1], p[j * k + 2], x, p[j * k + 3]);
  const f = (p, x) => { let t = p[n * k]; for (let j = 0; j < n; j++) t += one(p, j, x); return t; };
  const limits = []; for (let j = 0; j < n; j++) { limits.push([j * k + 2, 1e-12, Infinity]); if (k === 4) limits.push([j * k + 3, 0, 1]); }
  return { names, f, limits, text: `y = y0 + Σ ${n} ${S.label.toLowerCase()} peaks (w = FWHM)`, components: p => Array.from({ length: n }, (_, j) => x => one(p, j, x)) };
}

/** Start values for n peaks: the n most prominent maxima (spread evenly if fewer are found). */
export function guessPeaks(shape = 'gauss', n = 2, x, y) {
  const { X, Y } = finitePairs(x, y); n = Math.max(1, Math.min(20, Math.round(n) || 1));
  const k = (PEAK_SHAPES[shape] || PEAK_SHAPES.gauss).par.length;
  if (!X.length) return Array(n * k + 1).fill(1);
  const o = X.map((_, i) => i).sort((a, b) => X[a] - X[b]), xs = o.map(i => X[i]), ys = o.map(i => Y[i]);
  const base = Math.min(...ys), span = xs[xs.length - 1] - xs[0] || 1;
  let pk = findPeaks(xs, ys, { prominence: 0.02, distance: 2, max: 50 }).sort((a, b) => b.prominence - a.prominence).slice(0, n);
  while (pk.length < n) { const xc = xs[0] + span * (pk.length + 0.5) / n, i = xs.findIndex(v => v >= xc); pk.push({ x: xc, y: ys[Math.max(0, i)], prominence: ys[Math.max(0, i)] - base, fwhm: span / (4 * n) }); }
  pk.sort((a, b) => a.x - b.x);
  const out = [];
  pk.forEach(q => { out.push(Math.max(q.y - base, 1e-12), q.x, q.fwhm > 0 ? q.fwhm : span / (4 * n)); if (k === 4) out.push(0.5); });
  out.push(base);
  return out;
}

function lnGamma(z) {
  const c = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  z -= 1; let a = 0.99999999999980993; c.forEach((v, i) => { a += v / (z + i + 1); });
  const t = z + 7.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}
function betacf(a, b, x) {
  let c = 1, d = 1 - (a + b) * x / (a + 1); d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m; let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); c = 1 + aa / c; c = Math.abs(c) < 1e-300 ? 1e-300 : c; h *= d * c;
    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; d = 1 / (Math.abs(d) < 1e-300 ? 1e-300 : d); c = 1 + aa / c; c = Math.abs(c) < 1e-300 ? 1e-300 : c;
    const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}
/** Regularised incomplete beta I_x(a, b). */
export function incBeta(x, a, b) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}
/** Student-t cumulative probability. */
export function tCdf(t, dof) { const p = 0.5 * incBeta(dof / (dof + t * t), dof / 2, 0.5); return t >= 0 ? 1 - p : p; }
/** Two-sided Student-t critical value, e.g. tCrit(0.95, 10) = 2.228. */
export function tCrit(level, dof) {
  if (!(dof > 0)) return NaN;
  const q = 1 - (1 - level) / 2; let lo = 0, hi = 1;
  while (tCdf(hi, dof) < q && hi < 1e7) hi *= 2;
  for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (tCdf(m, dof) < q) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

/**
 * Confidence band (where the true curve lies) and prediction band (where a new measurement lies) of a fit
 * at the points xs, from the parameter covariance (delta method, Student-t). Returns { fit, conf, pred, t }
 * with conf/pred the half-widths.
 */
export function fitBands(r, xs, { level = 0.95 } = {}) {
  const t = tCrit(level, r.dof), free = r.free || r.params.map((_, k) => k), C = r.cov;
  const fit = xs.map(v => r.model(r.params, v));
  if (!C || !Number.isFinite(t)) return { fit, conf: xs.map(() => NaN), pred: xs.map(() => NaN), t };
  const s2 = Number.isFinite(r.redChi2) ? r.redChi2 * (r.meanInvW ?? 1) : 0;
  const conf = [], pred = [];
  xs.forEach(v => {
    const g = free.map(k => { const h = 1e-6 * (Math.abs(r.params[k]) || 1e-3), a = [...r.params], b = [...r.params]; a[k] += h; b[k] -= h; return (r.model(a, v) - r.model(b, v)) / (2 * h); });
    let q = 0; g.forEach((ga, i) => g.forEach((gb, j) => { q += ga * C[i][j] * gb; }));
    conf.push(t * Math.sqrt(Math.max(0, q))); pred.push(t * Math.sqrt(Math.max(0, q + s2)));
  });
  return { fit, conf, pred, t };
}

/**
 * Fit one model to several curves at once; parameters marked shared take one common value, the others are
 * fitted per curve. sets: [{ x, y, w }]; opts: { shared, p0: [per set arrays], fixed, lower, upper }.
 * Returns { names (expanded), params, err, per: [{ params, err, f }], index, … LM statistics }.
 */
export function globalFit(model, sets, opts = {}) {
  const { names, f } = model, K = names.length, shared = names.map((_, k) => Boolean(opts.shared?.[k]));
  if (!sets.length) throw new Error('There are no curves to fit.');
  // global parameter vector: shared ones first, then the local ones of each curve
  const index = sets.map(() => Array(K)), gNames = [], p0 = [], lower = [], upper = [], fixed = [];
  const push = (nm, s, k) => { gNames.push(nm); p0.push(opts.p0?.[s]?.[k] ?? 1); lower.push(opts.lower?.[k]); upper.push(opts.upper?.[k]); fixed.push(Boolean(opts.fixed?.[k])); return gNames.length - 1; };
  names.forEach((nm, k) => { if (shared[k]) { const g = push(nm, 0, k); sets.forEach((_, s) => { index[s][k] = g; }); } });
  sets.forEach((_, s) => names.forEach((nm, k) => { if (!shared[k]) index[s][k] = push(`${nm} [${opts.labels?.[s] ?? s + 1}]`, s, k); }));
  const X = [], Y = [], W = [], setOf = [], xOf = []; let weighted = sets.every(d => d.w);
  sets.forEach((d, s) => d.x.forEach((v, i) => { if (!Number.isFinite(v) || !Number.isFinite(d.y[i])) return; X.push(X.length); Y.push(d.y[i]); W.push(weighted ? d.w[i] : 1); setOf.push(s); xOf.push(v); }));
  const local = (q, s) => index[s].map(g => q[g]);
  const gModel = (q, i) => f(local(q, setOf[i]), xOf[i]);
  const r = levenbergMarquardt(gModel, X, Y, p0, { weights: weighted ? W : null, fixed, lower, upper });
  const per = sets.map((_, s) => ({ params: local(r.params, s), err: index[s].map(g => r.err[g]), f: v => f(local(r.params, s), v) }));
  return { ...r, names: gNames, index, per, sharedNames: names.filter((_, k) => shared[k]), warnings: fitWarnings(gNames, r) };
}

// ── processing ───────────────────────────────────────────────────────────────

/** Savitzky–Golay smoothing (odd window, polynomial order < window); ends use the shortened window. */
export function savitzkyGolay(y, window = 11, order = 3, x = null) {
  const n = y.length; window = Math.max(3, window | 1); order = Math.min(order, window - 1);
  // uneven x spacing: a local least-squares polynomial in the real x around every point (classic SG assumes equal steps)
  if (x && x.length === n && n > 2) {
    const steps = x.slice(1).map((v, i) => v - x[i]), mean = (x[n - 1] - x[0]) / (n - 1);
    if (steps.some(d => Math.abs(d - mean) > 1e-6 * Math.abs(mean))) {
      const h = (window - 1) / 2;
      return y.map((_, i) => {
        const lo = Math.max(0, Math.min(i - h, n - window)), hi = Math.min(n - 1, lo + window - 1);
        const xs = x.slice(lo, hi + 1).map(v => v - x[i]), ys = y.slice(lo, hi + 1);
        try { return polyFit(xs, ys, Math.min(order, xs.length - 1)).coef[0]; } catch { return y[i]; }
      });
    }
  }
  const h = (window - 1) / 2, out = new Array(n);
  // coefficients for the centre point from a local polynomial fit (least squares on −h…h)
  const coeffs = (lo, hi, at) => {
    const pts = []; for (let j = lo; j <= hi; j++) pts.push(j);
    const p = Math.min(order, pts.length - 1) + 1;
    const A = Array.from({ length: p }, (_, r) => Array.from({ length: p }, (_, c) => pts.reduce((s, j) => s + j ** (r + c), 0)));
    const inv = invert(A); if (!inv) return pts.map(j => (j === at ? 1 : 0));
    // value at `at` of the least-squares polynomial: c_j = Σ_r Σ_c at^r (A⁻¹)_rc j^c
    return pts.map(j => inv.reduce((s, row, r) => s + at ** r * row.reduce((q, v, c) => q + v * j ** c, 0), 0));
  };
  const centre = coeffs(-h, h, 0);
  for (let i = 0; i < n; i++) {
    if (i >= h && i < n - h) { let s = 0; for (let j = -h; j <= h; j++) s += centre[j + h] * y[i + j]; out[i] = s; }
    else { const lo = Math.max(-h, -i), hi = Math.min(h, n - 1 - i), c = coeffs(lo, hi, 0); let s = 0; for (let j = lo; j <= hi; j++) s += c[j - lo] * y[i + j]; out[i] = s; }
  }
  return out;
}

/** Moving average over an odd window (shortened at the ends). */
export function movingAverage(y, window = 5) {
  const h = Math.max(1, window | 1) >> 1;
  return y.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - h); j <= Math.min(y.length - 1, i + h); j++) { s += y[j]; c++; } return s / c; });
}

/**
 * Baseline: 'linear' (through the two end points) or 'poly' (iterative polynomial fit that clips peaks,
 * the ModPoly method of Lieber & Mahadevan-Jansen, Appl. Spectrosc. 57, 1363 (2003)). Returns the baseline values.
 */
export function baseline(x, y, { method = 'poly', order = 3, iterations = 100 } = {}) {
  const n = y.length;
  if (method === 'linear') { const s = (y[n - 1] - y[0]) / ((x[n - 1] - x[0]) || 1); return x.map(v => y[0] + s * (v - x[0])); }
  let cur = [...y], b = null;
  for (let it = 0; it < iterations; it++) {
    const f = polyFit(x, cur, Math.min(order, n - 1));
    b = x.map(f.f);
    const next = cur.map((v, i) => Math.min(v, b[i]));
    if (next.every((v, i) => Math.abs(v - cur[i]) <= 1e-9 * (Math.abs(v) + 1))) break;
    cur = next;
  }
  return b;
}

/** Normalise: 'max' (largest = 1), 'minmax' (0…1), 'area' (∫ = 1 by trapezoids). */
export function normalise(x, y, how = 'max') {
  if (how === 'minmax') { const lo = Math.min(...y), hi = Math.max(...y); return y.map(v => (hi > lo ? (v - lo) / (hi - lo) : 0)); }
  if (how === 'area') { const a = Math.abs(trapz(x, y)); return y.map(v => (a > 0 ? v / a : v)); }
  const m = Math.max(...y.map(Math.abs)); return y.map(v => (m > 0 ? v / m : v));
}

/** ∫ y dx by trapezoids, optionally only for from ≤ x ≤ to (x need not be sorted). */
export function trapz(x, y, from = -Infinity, to = Infinity) {
  const o = x.map((_, i) => i).filter(i => Number.isFinite(x[i]) && Number.isFinite(y[i])).sort((a, b) => x[a] - x[b]);
  let s = 0;
  for (let k = 1; k < o.length; k++) {
    let x0 = x[o[k - 1]], x1 = x[o[k]], y0 = y[o[k - 1]], y1 = y[o[k]];
    if (x1 <= from || x0 >= to) continue;
    if (x0 < from) { y0 = y0 + (y1 - y0) * (from - x0) / (x1 - x0); x0 = from; }
    if (x1 > to) { y1 = y0 + (y1 - y0) * (to - x0) / (x1 - x0); x1 = to; }
    s += (x1 - x0) * (y0 + y1) / 2;
  }
  return s;
}

/** Running integral (same length as x, sorted by x as given). */
export function cumulativeIntegral(x, y) { const out = [0]; for (let i = 1; i < x.length; i++) out.push(out[i - 1] + (x[i] - x[i - 1]) * (y[i] + y[i - 1]) / 2); return out; }

/** dy/dx by central differences (one-sided at the ends; works for uneven spacing). */
export function derivative(x, y) {
  const n = x.length;
  return y.map((_, i) => {
    if (n < 2) return 0;
    if (i === 0) return (y[1] - y[0]) / (x[1] - x[0]);
    if (i === n - 1) return (y[n - 1] - y[n - 2]) / (x[n - 1] - x[n - 2]);
    const h1 = x[i] - x[i - 1], h2 = x[i + 1] - x[i];
    return (y[i + 1] * h1 * h1 - y[i - 1] * h2 * h2 + y[i] * (h2 * h2 - h1 * h1)) / (h1 * h2 * (h1 + h2));
  });
}

/** Linear interpolation of (x, y) at new points xs (x sorted ascending); outside the data → null. */
export function interpolate(x, y, xs) {
  return xs.map(v => {
    if (v < x[0] || v > x[x.length - 1]) return null;
    let lo = 0, hi = x.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (x[mid] <= v) lo = mid; else hi = mid; }
    return x[hi] === x[lo] ? y[lo] : y[lo] + (y[hi] - y[lo]) * (v - x[lo]) / (x[hi] - x[lo]);
  });
}

/**
 * Peaks: local maxima with a prominence of at least `prominence` (fraction of the data range) and at least
 * `distance` points apart. Returns [{ i, x, y, prominence, fwhm }] highest first.
 */
export function findPeaks(x, y, { prominence = 0.05, distance = 3, max = 20 } = {}) {
  const n = y.length, range = Math.max(...y) - Math.min(...y) || 1, cand = [];
  for (let i = 1; i < n - 1; i++) {
    if (!(y[i] > y[i - 1] && y[i] >= y[i + 1])) continue;
    let l = i, lmin = y[i]; while (l > 0 && y[l - 1] <= y[i]) { l--; lmin = Math.min(lmin, y[l]); }
    let r = i, rmin = y[i]; while (r < n - 1 && y[r + 1] <= y[i]) { r++; rmin = Math.min(rmin, y[r]); }
    const prom = y[i] - Math.max(lmin, rmin);
    if (prom < prominence * range) continue;
    const half = y[i] - prom / 2;
    let a = i; while (a > 0 && y[a] > half) a--; let b = i; while (b < n - 1 && y[b] > half) b++;
    const xa = a < i && y[a + 1] !== y[a] ? x[a] + (x[a + 1] - x[a]) * (half - y[a]) / (y[a + 1] - y[a]) : x[a];
    const xb = b > i && y[b - 1] !== y[b] ? x[b - 1] + (x[b] - x[b - 1]) * (half - y[b - 1]) / (y[b] - y[b - 1]) : x[b];
    cand.push({ i, x: x[i], y: y[i], prominence: prom, fwhm: Math.abs(xb - xa) });
  }
  cand.sort((p, q) => q.y - p.y);
  const kept = [];
  for (const c of cand) if (kept.every(k => Math.abs(k.i - c.i) >= distance)) kept.push(c);
  return kept.slice(0, max);
}
