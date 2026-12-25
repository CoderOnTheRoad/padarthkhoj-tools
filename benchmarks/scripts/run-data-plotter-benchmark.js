// Data Plotter analysis (src/lib/plotAnalysis.js) and import (src/lib/dataImport.js).
//  1. Non-linear least squares against NIST StRD certified values (Misra1a, DanWood; both NIST starting points):
//     parameters and their standard deviations to 6 significant figures, residual sum of squares to 8.
//  2. Built-in peak and decay models recover the parameters of exact synthetic data.
//  3. Linear least squares (with standard errors) against the closed-form solution; polynomial fits are exact on
//     polynomial data.
//  4. Processing: Savitzky–Golay is exact for polynomials up to its order, trapezoid integral and derivative against
//     analytic values, peak positions and FWHM of Gaussians, a baseline under a peak.
//  5. Import: separators, header/units rows, decimal comma.
//  6. Figure recipes (S6, T01–T23 + dot rows): the §8 colours, every recipe builds and draws from synthetic data,
//     and the numbers recipes compute (metrics, best-model wins, fitted curve, scree threshold) against independent
//     computations.
//  7. S7: schematic shapes land at their cm positions; templates keep no data and re-apply to their own figure
//     unchanged; presets survive a JSON round trip and rebuild identical figures; energy-box rows round-trip.
//  8. Polish (P3–P7): journal style leaves the size alone; gradient bands composite to the linear ramp; formula grids
//     save lean and come back identical; point labels do not overlap; align/distribute give exact edges and gaps;
//     the data fingerprint changes with the data only.
//  9. General recipes: every recipe gives the same computed numbers when its columns have meaningless names and it is
//     built in the Neutral style. Saved recipes: every recipe result, saved as a recipe of its own and built again
//     from renamed columns, gives the same numbers and keeps the user's changes; a hand-made graph made again from
//     its own data is the same figure.
// 10. Text engine (texText.js, all plotters): every symbol prints in PDF; simple labels draw exactly as the old
//     one-level engine did; scripts nest and stack; palette entries parse cleanly.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { baseline, derivative, findPeaks, fitBands, fitModel, globalFit, linearFit, polyFit, savitzkyGolay, tCrit, trapz } from '../../src/lib/plotAnalysis.js';
import { parseDelimited } from '../../src/lib/dataImport.js';
import { anova, describe, pearson, spline, tTest, regressionMetrics, mulberry32, evalGrid } from '../../src/lib/plotStats.js';
import { compileFormula, mapColour, drawText, drawFigure, drawLayout, figureSizePt, findColumn, newFigure } from '../../src/lib/plotCore.js';
import { RECIPES, SAC_STYLE, buildRecipe, guessRoles, checkPreset, makePreset } from '../../src/lib/plotRecipes.js';
import { applyTemplate, makeTemplate } from '../../src/lib/plotTemplates.js';
import { boxRowsText, newSchematic, newShape, parseBoxRows } from '../../src/lib/plotSchematic.js';
import { VectorContext } from '../../src/lib/vectorCanvas.js';
import { applyJournalStyle, newSeries } from '../../src/lib/plotCore.js';
import { fillBand, GRADIENT_STEPS } from '../../src/lib/plotBands.js';
import { leanGridSheet, regenGridSheet } from '../../src/lib/plotStats.js';
import { alignShapes } from '../../src/lib/plotSchematic.js';
import { dataSignature } from '../../src/lib/plotRecipes.js';
import { makeUserRecipe, toRecipe } from '../../src/lib/plotUserRecipes.js';
import { TEX_PALETTE, TEX_SYMBOLS, drawTex, texCheck, texLayout } from '../../src/lib/texText.js';
import { pdfPrintable } from '../../src/lib/vectorCanvas.js';
import { groupBy, keepRows, melt, pivot, robustZ, sortIndex, commonPrefix } from '../../src/lib/dataTransform.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nist = JSON.parse(await readFile(path.join(root, 'fixtures/data-plotter/nist-strd.json'), 'utf8'));
const rules = [], cases = [];
const check = (scope, rule, passed, detail = '') => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail: String(detail) });
const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
let maxParamRel = 0, maxSdRel = 0, maxRssRel = 0, maxSynthetic = 0;
const run = (name, fn) => { const t = performance.now(), n0 = rules.length; fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };

run('nist-strd', () => {
  for (const d of nist.datasets) d.starts.forEach((p0, s) => {
    const r = fitModel('custom', d.x, d.y, { expr: d.model, p0 });
    r.params.forEach((v, k) => { const e = rel(v, d.certified.params[k]); maxParamRel = Math.max(maxParamRel, e); check(`${d.name} start ${s + 1}`, `b${k + 1} = certified value (6 significant figures)`, e < 5e-7, `${v} vs ${d.certified.params[k]}`); });
    r.err.forEach((v, k) => { const e = rel(v, d.certified.sd[k]); maxSdRel = Math.max(maxSdRel, e); check(`${d.name} start ${s + 1}`, `sd(b${k + 1}) = certified value (6 significant figures)`, e < 5e-7, `${v} vs ${d.certified.sd[k]}`); });
    const e = rel(r.chi2, d.certified.rss); maxRssRel = Math.max(maxRssRel, e);
    check(`${d.name} start ${s + 1}`, 'residual sum of squares = certified value (8 significant figures)', e < 5e-9, `${r.chi2} vs ${d.certified.rss}`);
  });
});

run('synthetic-models', () => {
  const x = Array.from({ length: 121 }, (_, i) => -6 + i * 0.1);
  const LN2 = Math.LN2;
  const models = [
    ['gauss', [2.5, 0.7, 1.3, 0.3], (p, v) => p[3] + p[0] * Math.exp(-4 * LN2 * (v - p[1]) ** 2 / p[2] ** 2)],
    ['lorentz', [3, -0.5, 0.8, 0.1], (p, v) => p[3] + p[0] / (1 + 4 * (v - p[1]) ** 2 / p[2] ** 2)],
    ['voigt', [2, 0.2, 1.1, 0.4, 0.05], (p, v) => { const u = (v - p[1]) ** 2 / p[2] ** 2; return p[4] + p[0] * (p[3] / (1 + 4 * u) + (1 - p[3]) * Math.exp(-4 * LN2 * u)); }],
  ];
  for (const [m, truth, f] of models) {
    const r = fitModel(m, x, x.map(v => f(truth, v)));
    const e = Math.max(...r.params.map((v, k) => Math.abs(v - truth[k])));
    maxSynthetic = Math.max(maxSynthetic, e);
    check(m, 'recovers the parameters of exact data (|Δ| < 1e-6)', e < 1e-6, r.params.join(', '));
    check(m, 'R² = 1 on exact data', Math.abs(r.r2 - 1) < 1e-12, r.r2);
  }
  const t = x.map(v => v + 6), d = t.map(v => 0.2 + 5 * Math.exp(-v / 1.7));
  const r = fitModel('expdecay', t, d); const e = Math.max(Math.abs(r.params[0] - 5), Math.abs(r.params[1] - 1.7), Math.abs(r.params[2] - 0.2));
  maxSynthetic = Math.max(maxSynthetic, e); check('expdecay', 'recovers A, τ, y0 of exact data', e < 1e-6, r.params.join(', '));
  const T = [300, 350, 400, 450, 500, 550, 600], k = T.map(v => 1e13 * Math.exp(-0.62 / (8.617333262e-5 * v)));
  const a = fitModel('arrhenius', T, k); check('arrhenius', 'Ea = 0.62 eV and A = 1e13 from exact rates', Math.abs(a.params[1] - 0.62) < 1e-9 && rel(a.params[0], 1e13) < 1e-8, a.params.join(', '));
});

run('linear-least-squares', () => {
  const x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], y = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2, 13.8, 16.1, 18.0, 20.2], n = x.length;
  const mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n, sxx = x.reduce((a, v) => a + (v - mx) ** 2, 0), sxy = x.reduce((a, v, i) => a + (v - mx) * (y[i] - my), 0);
  const b = sxy / sxx, a0 = my - b * mx, s2 = y.reduce((s, v, i) => s + (v - a0 - b * x[i]) ** 2, 0) / (n - 2);
  const r = linearFit(x, y);
  check('linear', 'slope and intercept = closed form', Math.abs(r.slope - b) < 1e-12 && Math.abs(r.intercept - a0) < 1e-12, `${r.slope}, ${r.intercept}`);
  check('linear', 'standard errors = closed form', rel(r.slopeErr, Math.sqrt(s2 / sxx)) < 1e-10 && rel(r.interceptErr, Math.sqrt(s2 * (1 / n + mx * mx / sxx))) < 1e-10, `${r.slopeErr}, ${r.interceptErr}`);
  const xs = Array.from({ length: 30 }, (_, i) => 100 + i * 0.5), p = polyFit(xs, xs.map(v => 3 - 0.2 * v + 0.004 * v * v - 1e-5 * v ** 3), 3);
  check('polynomial', 'cubic data far from x = 0 → exact coefficients (centred, scaled solve)', rel(p.coef[3], -1e-5) < 1e-6 && rel(p.coef[2], 0.004) < 1e-6, p.coef.join(', '));
});

run('processing', () => {
  const x = Array.from({ length: 81 }, (_, i) => -4 + i * 0.1);
  const cub = x.map(v => v ** 3 - 2 * v), sg = savitzkyGolay(cub, 9, 3);
  check('savitzky-golay', 'order 3 is exact for a cubic (ends included)', Math.max(...sg.map((v, i) => Math.abs(v - cub[i]))) < 1e-9);
  const sq = x.map(v => v * v);
  check('integral', '∫ x² dx on [−4, 4] by trapezoids = 128/3 + h²·(b−a)/6·2', Math.abs(trapz(x, sq) - (128 / 3 + 0.01 * 8 / 6)) < 1e-9, trapz(x, sq));
  check('integral', 'partial range [−1, 2] with interpolated ends', Math.abs(trapz(x, x.map(() => 2), -1, 2) - 6) < 1e-12);
  const dv = derivative(x, sq);
  check('derivative', 'central differences are exact for x² inside the range', Math.max(...dv.slice(1, -1).map((v, i) => Math.abs(v - 2 * x[i + 1]))) < 1e-9);
  const y = x.map(v => Math.exp(-((v + 2) ** 2) / 0.1) + 0.5 * Math.exp(-((v - 1.5) ** 2) / 0.05));
  const pk = findPeaks(x, y).sort((p, q) => p.x - q.x);
  check('peaks', 'two Gaussians found at −2 and 1.5', pk.length === 2 && Math.abs(pk[0].x + 2) < 1e-9 && Math.abs(pk[1].x - 1.5) < 1e-9, pk.map(p => p.x).join(', '));
  check('peaks', 'FWHM within 2 % of 2√(2 ln2)·σ', Math.abs(pk[0].fwhm / (2 * Math.sqrt(2 * Math.LN2) * Math.sqrt(0.05)) - 1) < 0.02 && Math.abs(pk[1].fwhm / (2 * Math.sqrt(2 * Math.LN2) * Math.sqrt(0.025)) - 1) < 0.02, pk.map(p => p.fwhm).join(', '));
  const bl = baseline(x, x.map(v => 0.5 + 0.2 * v + Math.exp(-(v * v) / 0.1)), { order: 1 });
  check('baseline', 'linear background under a peak recovered (ModPoly)', Math.max(...bl.map((v, i) => Math.abs(v - (0.5 + 0.2 * x[i])))) < 1e-3);
});

run('import', () => {
  const a = parseDelimited('E (eV),DOS\n-1,0.2\n0,0.5\n');
  check('import', 'CSV with "name (units)" header', a.delimiter === ',' && a.columns[0].name === 'E' && a.columns[0].units === 'eV' && a.columns[1].values[1] === 0.5);
  const b = parseDelimited('# QE pdos\n -1.000  0.200\n  0.000  0.500\n');
  check('import', 'whitespace columns with a comment line', b.delimiter === 'ws' && b.columns[1].values[0] === 0.2);
  const c = parseDelimited('1;2,5\n2;3,5');
  check('import', 'semicolon + decimal comma', c.delimiter === ';' && c.decimalComma && c.columns[1].values[1] === 3.5);
});

run('fit uncertainty and global fits', () => {
  // Student-t critical values (two-sided), standard statistical tables
  [[0.95, 1, 12.7062], [0.95, 10, 2.2281], [0.95, 30, 2.0423], [0.99, 5, 4.0321], [0.90, 20, 1.7247]].forEach(([lv, dof, ref]) => {
    const v = tCrit(lv, dof); check('bands', `t(${lv}, ${dof}) = ${ref}`, Math.abs(v - ref) < 1e-4, v.toFixed(5));
  });
  const xs = [1, 2, 3, 4, 5, 6, 7, 8], ys = [3.1, 4.9, 7.2, 8.8, 11.1, 13.2, 14.8, 17.1], L = fitModel('linear', xs, ys), b = fitBands(L, [1, 4.5, 8]);
  const s = Math.sqrt(L.chi2 / 6), t = tCrit(0.95, 6), conf = x0 => t * s * Math.sqrt(1 / 8 + (x0 - 4.5) ** 2 / 42), pred = x0 => t * s * Math.sqrt(1 + 1 / 8 + (x0 - 4.5) ** 2 / 42);
  const ce = Math.max(...[1, 4.5, 8].map((x0, i) => Math.abs(b.conf[i] - conf(x0)) / conf(x0))), pe = Math.max(...[1, 4.5, 8].map((x0, i) => Math.abs(b.pred[i] - pred(x0)) / pred(x0)));
  check('bands', 'straight-line confidence band equals the closed form', ce < 1e-7, ce.toExponential(2));
  check('bands', 'straight-line prediction band equals the closed form', pe < 1e-7, pe.toExponential(2));
  const x = [...Array(301)].map((_, i) => i * 0.1), g = (a, c, w, v) => a * Math.exp(-4 * Math.LN2 * (v - c) ** 2 / w ** 2), ref = [10, 12, 3, 6, 17, 4, 2];
  const pk = fitModel('peaks', x, x.map(v => 2 + g(10, 12, 3, v) + g(6, 17, 4, v)), { shape: 'gauss', npeaks: 2 }), pkErr = Math.max(...ref.map((v, k) => Math.abs(pk.params[k] - v) / v));
  check('peaks', 'two overlapping Gaussians separated (automatic start values)', pkErr < 1e-6, pkErr.toExponential(2));
  const X = [...Array(40)].map((_, i) => i * 0.25), m = { names: ['A', 'τ', 'y0'], f: (p, v) => p[2] + p[0] * Math.exp(-v / p[1]) };
  const G = globalFit(m, [{ x: X, y: X.map(v => 1 + 5 * Math.exp(-v / 2)) }, { x: X, y: X.map(v => 0.5 + 3 * Math.exp(-v / 2)) }], { shared: [false, true, false], p0: [[4, 1, 1], [4, 1, 1]], lower: [undefined, 1e-9] });
  check('global', 'shared τ recovered from two decays', Math.abs(G.params[0] - 2) < 1e-8, G.params[0]);
  check('global', 'per-curve amplitudes recovered', Math.abs(G.per[0].params[0] - 5) < 1e-8 && Math.abs(G.per[1].params[0] - 3) < 1e-8);
  check('global', 'degrees of freedom count shared parameters once', G.dof === 75, G.dof);
});

run('statistics and splines (SciPy reference)', () => {
  const sp = JSON.parse(readFileSync(path.join(root, 'fixtures/data-plotter/scipy-stats.json'), 'utf8')), { a, b, c, x, y, xs, mu } = sp.inputs, R = sp.ref;
  const rel = (p, q) => Math.abs(p - q) / Math.max(Math.abs(q), 1e-12), worst = pairs => Math.max(...pairs.map(([p, q]) => rel(p, q)));
  const tol = 1e-9;
  for (const k of ['welch', 'pooled']) { const r = tTest(a, b, { kind: k }), e = worst([[r.t, R[k].t], [r.p, R[k].p], [r.dof, R[k].dof], [r.ci[0], R[k].ci[0]], [r.ci[1], R[k].ci[1]]]); check('statistics', `${k} t-test: t, p, dof and 95% CI`, e < tol, e.toExponential(2)); }
  { const r = tTest(a.slice(0, 6), b, { kind: 'paired' }), e = worst([[r.t, R.paired.t], [r.p, R.paired.p]]); check('statistics', 'paired t-test', e < tol, e.toExponential(2)); }
  { const r = tTest(a, null, { kind: 'one', mu }), e = worst([[r.t, R.one.t], [r.p, R.one.p]]); check('statistics', 'one-sample t-test', e < tol, e.toExponential(2)); }
  { const r = anova([a, b, c]), e = worst([[r.F, R.anova.F], [r.p, R.anova.p]]); check('statistics', 'one-way ANOVA: F and p', e < tol, e.toExponential(2)); }
  { const r = pearson(a.slice(0, 6), b), e = worst([[r.r, R.pearson.r], [r.p, R.pearson.p]]); check('statistics', 'Pearson r and p', e < tol, e.toExponential(2)); }
  { const d = describe(a), e = worst(Object.keys(R.describe).map(k => [d[k], R.describe[k]])); check('statistics', 'summary: mean, SD, SEM, quartiles (NumPy type 7)', e < tol, e.toExponential(2)); }
  for (const m of ['natural', 'pchip']) { const v = spline(x, y, xs, { method: m }), e = worst(v.map((q, i) => [q, R[m][i]])); check('interpolation', `${m === 'natural' ? 'natural cubic spline' : 'PCHIP'} matches SciPy`, e < tol, e.toExponential(2)); }
  const cols = { A: [1, 2, 3, 4], 'S2!A': [5, 6, 7, 8] }, f = (e, r) => compileFormula(e)(n => cols[n], r);
  check('formulas', 'mean(col(A)), std(col(A)), cumsum, diff', f('mean(col(A))', 0) === 2.5 && Math.abs(f('std(col(A))', 0) - Math.sqrt(5 / 3)) < 1e-15 && f('cumsum(col(A))', 3) === 10 && f('diff(col(A))', 2) === 1);
  check('formulas', 'if() and another sheet (Sheet!A)', f('if(col(A) > 2, col(S2!A), 0)', 3) === 8 && f('if(col(A) > 2, col(S2!A), 0)', 0) === 0);
});

run('sheet transforms and formulas (pandas reference)', () => {
  const fx = JSON.parse(readFileSync(path.join(root, 'fixtures/data-plotter/pandas-transforms.json'), 'utf8')), d = fx.data, R = fx.ref, order = fx.metal_order;
  const same = (a, b) => a.length === b.length && a.every((v, i) => (v === null || b[i] === null ? v === b[i] : Math.abs(v - b[i]) <= 1e-12 * Math.max(1, Math.abs(b[i]))));
  const g = groupBy([{ name: 'metal', values: d.metal, order }], [{ name: 'y', values: d.y }, { name: 'pred_A', values: d.pred_A }], ['mean', 'std', 'count', 'min', 'max', 'sum', 'median']), G = Object.fromEntries(g.map(c => [c.name, c.values]));
  check('transforms', 'group-by keys in the custom category order', JSON.stringify(G.metal) === JSON.stringify(R.group_keys));
  const aggBad = Object.keys(R.group).filter(k => !same(G[k], R.group[k]));
  check('transforms', 'group-by mean, std (n − 1), count, min, max, sum, median (blanks skipped)', !aggBad.length, aggBad.join(', ') || '14 columns');
  const g2 = groupBy([{ name: 'metal', values: d.metal, order }, { name: 'site', values: d.site }], [], ['share']), G2 = Object.fromEntries(g2.map(c => [c.name, c.values]));
  check('transforms', 'two-key groups, sizes and shares within the first key', JSON.stringify(G2.metal.map((m, i) => [m, G2.site[i]])) === JSON.stringify(R.group2_keys) && same(G2.n, R.group2_n) && same(G2.share, R.group2_share));
  const pv = pivot({ name: 'metal', values: d.metal }, { name: 'site', values: d.site }, { values: d.pred_A }, 'mean'), PV = Object.fromEntries(pv.map(c => [c.name, c.values]));
  check('transforms', 'pivot table (mean), rows and columns', JSON.stringify(PV.metal) === JSON.stringify(R.pivot_rows) && JSON.stringify(pv.slice(1).map(c => c.name)) === JSON.stringify(R.pivot_cols) && R.pivot_cols.every(k => same(PV[k], R.pivot[k])));
  const ml = melt([{ name: 'metal', values: d.metal }], [{ name: 'pred_A', values: d.pred_A }, { name: 'pred_B', values: d.pred_B }], { varName: 'model', valueName: 'value', stripPrefix: commonPrefix(['pred_A', 'pred_B']) }), ML = Object.fromEntries(ml.map(c => [c.name, c.values]));
  check('transforms', 'melt (wide → long) with the common prefix removed', JSON.stringify(ML.model) === JSON.stringify(R.melt_model) && JSON.stringify(ML.metal) === JSON.stringify(R.melt_metal) && same(ML.value, R.melt_value));
  check('transforms', 'sort by a custom order, then descending, stable', JSON.stringify(sortIndex(d.metal.length, [{ values: d.metal, dir: 1, order }, { values: d.pred_A, dir: -1 }])) === JSON.stringify(R.sort_custom_then_desc));
  check('transforms', 'robust z and centred-at-zero robust z (1.4826 · MAD)', same(robustZ(d.pred_A), R.robust_z) && same(robustZ(d.pred_A, { center: false }), R.robust_z0));
  const names = Object.keys(d), get = n => d[n], f = compileFormula('pred_A <= 0.8 and isin(metal, "Fe", "Co")', { names });
  const kept = keepRows(d.metal.length, i => f(get, i)).map((k, i) => (k ? i : -1)).filter(i => i >= 0);
  check('transforms', 'row filter with column names, text and isin()', JSON.stringify(kept) === JSON.stringify(R.filter_rows), `${kept.length} rows`);
  const h = compileFormula('abs_error(pred_A, y) + residual(pred_B, pred_A) - `pred_B` + pred_A', { names });
  check('formulas', 'bare and `quoted` names, residual() and abs_error()', d.y.every((v, i) => (v === null ? h(get, i) === null : Math.abs(h(get, i) - Math.abs(d.pred_A[i] - v)) < 1e-12)));
});

run('text objects: rotated outlines and line anchors (exact geometry)', () => {
  // 500 seeded random texts (1–4 lines, 3 alignments, any angle, offsets, line spacing): the outline and the anchor of every line
  // must be the exact rotation of the unrotated layout about the moved anchor (rotation angles are counter-clockwise, Origin-style)
  const rnd = mulberry32(2024);
  let worstPoly = 0, worstLine = 0, worstCount = 0;
  for (let c = 0; c < 500; c++) {
    const n = 1 + Math.floor(rnd() * 4), size = 6 + rnd() * 18, align = ['left', 'center', 'right'][Math.floor(rnd() * 3)];
    const deg = rnd() * 360 - 180, dx = rnd() * 40 - 20, dy = rnd() * 40 - 20, ls = 1 + rnd(), x = rnd() * 500, y = rnd() * 400;
    const lines = Array.from({ length: n }, (_, i) => 'x'.repeat(1 + ((c + i * 7) % 11)));
    const anchors = []; let tx = 0, ty = 0;
    const ctx = new Proxy({ measureText: t => ({ width: String(t).length * 0.55 * parseFloat(/([\d.]+)px/.exec(ctx.font || '10px')[1]) }), translate: (a, b) => { tx = a; ty = b; }, fillText: (t, u) => { if (u <= 0 || anchors.length < n) anchors.push([tx, ty]); } },
      { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
    const r = drawText(ctx, lines.join('\n'), x, y, { size, align }, { rotate: deg, dx, dy, lineSpacing: ls });
    const a = -deg * Math.PI / 180, ax = x + dx, ay = y + dy, rot = (u, v) => [ax + u * Math.cos(a) - v * Math.sin(a), ay + u * Math.sin(a) + v * Math.cos(a)];
    const w = Math.max(...lines.map(l => l.length * 0.55 * Number(size.toFixed(2)))),   // fonts are set to 0.01 px
      lh = size * ls, h = n * lh, x0 = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;
    const exp = [[x0 - 1.5, -h / 2 - 1.5], [x0 + w + 1.5, -h / 2 - 1.5], [x0 + w + 1.5, h / 2 + 1.5], [x0 - 1.5, h / 2 + 1.5]].map(([u, v]) => rot(u, v));
    r.poly.forEach((q, i) => { worstPoly = Math.max(worstPoly, Math.hypot(q[0] - exp[i][0], q[1] - exp[i][1])); });
    if (anchors.length !== n) worstCount++;
    anchors.slice(0, n).forEach((q, i) => { const e = rot(0, (i - (n - 1) / 2) * lh); worstLine = Math.max(worstLine, Math.hypot(q[0] - e[0], q[1] - e[1])); });
  }
  check('text objects', 'outline of 500 rotated texts is the exact rotated box (≤ 1e-9 pt)', worstPoly <= 1e-9, worstPoly.toExponential(2));
  check('text objects', 'every line is anchored at its exact rotated position (≤ 1e-9 pt)', worstLine <= 1e-9 && worstCount === 0, `${worstLine.toExponential(2)}, ${worstCount} miscounted`);
});

run('colour maps (matplotlib reference)', () => {
  const fx = JSON.parse(readFileSync(path.join(root, 'fixtures/data-plotter/matplotlib-colormaps.json'), 'utf8'));
  for (const n of ['Blues', 'RdBu_r']) {
    let w = 0;
    fx.t.forEach((t, i) => { const m = /rgb\((\d+),\s*(\d+),\s*(\d+)/.exec(mapColour(t, n)).slice(1).map(Number); fx.ref[n][i].forEach((v, j) => { w = Math.max(w, Math.abs(m[j] - v * 255)); }); });
    check('colour maps', `${n} matches matplotlib at ${fx.t.length} points (256-entry table, within rounding: |Δ| ≤ 0.5 of 255)`, w <= 0.5 + 1e-9, w.toFixed(2));
  }
});

run('model metrics, two-variable fits, grids, seeded jitter (scikit-learn / SciPy reference)', () => {
  const fx = JSON.parse(readFileSync(path.join(root, 'fixtures/data-plotter/sklearn-metrics.json'), 'utf8')), R = fx.ref;
  const m = regressionMetrics(fx.metrics.actual, fx.metrics.pred, { tol: fx.metrics.tol });
  const rel = (p, q) => Math.abs(p - q) / Math.max(1e-12, Math.abs(q));
  const e = Math.max(...['R2', 'MAE', 'RMSE', 'pearson', 'meanRes', 'sdRes', 'maxAbs'].map(k => rel(m[k], R[k])));
  check('metrics', 'R², MAE, RMSE, Pearson r, residual mean / SD, max |error| equal scikit-learn / NumPy', e < 1e-12, e.toExponential(2));
  check('metrics', 'Spearman ρ with tied values equals scipy.stats.spearmanr', rel(m.spearman, R.spearman) < 1e-12, m.spearman);
  check('metrics', 'count within ±0.2 includes values exactly at the tolerance', m.within === R.within && m.withinText === `${R.within}/${R.n}`, m.withinText);
  const r = fitModel('custom', fx.fit.x1, fx.fit.y, { expr: 'b*exp(a*u*v^2)', columns: { u: fx.fit.x1, v: fx.fit.x2 }, p0: [0.7, 0.5] });
  const ia = r.names.indexOf('a'), ib = r.names.indexOf('b'), fe = Math.max(rel(r.params[ia], R.fit.a), rel(r.params[ib], R.fit.b)), se = Math.max(rel(r.err[ia], R.fit.sa), rel(r.err[ib], R.fit.sb));
  check('fitting', 'two-input model b·exp(a·u·v²) equals scipy curve_fit: parameters', fe < 1e-6, fe.toExponential(2));
  check('fitting', 'two-input model: standard errors equal curve_fit', se < 1e-4, se.toExponential(2));
  const g = evalGrid('0.74*exp(0.58*x*y^2)', [0.7, 2], [0, 1], 300, 300), at = (i, j) => g.z[j * 300 + i];
  const ge = Math.max(rel(at(0, 0), R.grid.z00), rel(at(299, 299), R.grid.z_end), rel(at(150, 150), R.grid.z_mid), rel(g.z.reduce((s, v) => s + v, 0), R.grid.sum));
  check('grids', '300 × 300 grid of a formula equals NumPy', ge < 1e-12, ge.toExponential(2));
  const t0 = performance.now(); evalGrid('0.74*exp(0.58*x*y^2)', [0.7, 2], [0, 1], 300, 300); const ms = performance.now() - t0;
  check('grids', '300 × 300 grid evaluated in under 200 ms', ms < 200, `${ms.toFixed(1)} ms`);
  const rnd = mulberry32(42), seq = R.mulberry32_42.map(() => rnd());
  check('jitter', 'Mulberry32(42) stream equals an independent implementation', seq.every((v, i) => v === R.mulberry32_42[i]));
});

run('figure-recipes', () => {
  // §8 of the brief, written out independently
  const want = { model: 'MLR #2a78d6 SVR #eb6834 RFR #1baf7a Symbolic #eda100', metal: 'V #6250d6 Cr #2a78d6 Mn #1baf7a Fe #eda100 Co #eb6834 Ni #e34948 Cu #8a5a2b', site: 'C4 #2a78d6 N4 #eb6834 N3C #1baf7a N2C2 #eda100 NC3 #e87ba4 pc_system #008300 pc_amine #6250d6 tcnq #e34948' };
  Object.entries(want).forEach(([k, t]) => check('recipes', `§8 ${k} colours are exact`, Object.entries(SAC_STYLE[k]).flat().join(' ') === t, Object.entries(SAC_STYLE[k]).flat().join(' ')));
  check('recipes', '§8 greys, ink and blues are exact', [SAC_STYLE.train, SAC_STYLE.muted, SAC_STYLE.ref, SAC_STYLE.band, SAC_STYLE.ink, SAC_STYLE.lightBlue, SAC_STYLE.darkBlue, SAC_STYLE.red].join() === '#cfcfcb,#52514e,#8a8985,#eeeeec,#0b0b0b,#86b6ef,#0d366b,#e34948');
  // synthetic study tables (the study's own data never enter the repository)
  const r = mulberry32(11), M = ['V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu'], S = ['C4', 'N4', 'N3C', 'N2C2', 'NC3', 'pc_system', 'pc_amine', 'tcnq'], MD = ['MLR', 'SVR', 'RFR', 'Symbolic'];
  let id = 0; const sh = cols => ({ id: `b${id++}`, name: `bench${id}`, columns: Object.entries(cols).map(([name, values]) => ({ name, units: '', role: 'Y', values, ...(values.some(v => typeof v === 'string') ? { text: true } : {}) })) });
  const n = 63, metal = Array.from({ length: n }, (_, i) => M[(i * 4) % 7]), site = Array.from({ length: n }, (_, i) => S[i % 8]), act = metal.map(m => 0.5 + 0.25 * M.indexOf(m) + (r() - 0.5) * 0.3);
  const pred = MD.map((_, k) => act.map(a => a + (r() - 0.5) * (0.1 + 0.15 * k)));
  const main = sh({ system: act.map((_, i) => `s${i}`), metal_name: metal, type_name: site, actual: act, set: act.map((_, i) => (i % 3 ? 'train' : 'test')), ...Object.fromEntries(MD.map((m, k) => [`pred_${m}`, pred[k]])), ...Object.fromEntries(MD.map((m, k) => [`delta_y_${m}`, pred[k].map((p, i) => Math.abs(p - act[i]))])), ...Object.fromEntries(MD.map((m, k) => [`err_${m}`, pred[k].map((p, i) => p - act[i])])) });
  const heat = sh({ metal_name: MD.flatMap(() => M.flatMap(m => S.map(() => m))), type_name: MD.flatMap(() => M.flatMap(() => S)), mean_abs_error: MD.flatMap(() => M.flatMap(() => S.map(() => r() * 0.5))), model: MD.flatMap(m => M.flatMap(() => S.map(() => m))) });
  const corr = sh({ feature: ['a', 'b', 'c'], a: [1, 0.5, -0.2], b: [0.5, 1, 0.3], c: [-0.2, 0.3, 1] }), ratio = [0.6, 0.2, 0.1, 0.06, 0.03, 0.01], scree = sh({ pc: ratio.map((_, i) => i + 1), explained_variance_ratio: ratio });
  const sel = sh({ feature: ['a', 'b', 'c', 'd'], pca_importance: [0.3, 0.1, 0.4, 0.2], kept_after_pca: [1, 0, 1, 1], r_with_target: [0.4, -0.6, 0.1, -0.3], final_selected: [1, 1, 0, 0] });
  const z = act.map((a, i) => (i === 7 ? 8 : (pred[2][i] - a) * 10)), outl = sh({ system: act.map((_, i) => `s${i}`), actual: act, oof_pred: pred[2], z, outlier: z.map(v => (Math.abs(v) > 5 ? 1 : 0)) });
  const summ = sh({ model: MD.slice(), train_R2: [0.8, 0.9, 0.95, 0.7], masked_within: [8, 11, 10, 12] }), imp = sh({ feature: ['a', 'b', 'c'], importance: [0.2, 0.5, 0.3] });
  const dz = metal.map(m => 0.8 + 0.18 * M.indexOf(m) + (r() - 0.5) * 0.04), dy = metal.map(m => 0.08 + 0.14 * M.indexOf(m) + (r() - 0.5) * 0.04), desc = dz.map((x, i) => x * dy[i] ** 2);
  const points = sh({ metal_name: metal, dz2_occ: dz, dyz_up_occ: dy.map(v => v + 0.2), dyz_down_occ: dy, descriptor: desc, y: desc.map(d => 0.74 * Math.exp(0.58 * d)) });
  const means = sh({ metal_name: M.slice(), dz2: M.map((_, k) => 0.9 + 0.1 * k), dyz_up: M.map((_, k) => 0.3 + 0.1 * k), dyz_down: M.map((_, k) => 0.1 + 0.1 * k), y_mean: M.map((_, k) => 0.7 + 0.2 * k), y_std: M.map(() => 0.1) });
  const input = { T01: [main], T02: [main], T03: [main, main], T04: [main], T05: [main], T06: [heat], T07: [main], T08: [corr], T09: [main], T10: [summ], T11: [main], T12: [summ], T13: [main], T14: [main], T15: [scree], T16: [sel], T17: [sel], T18: [imp], T19: [outl], DR: [main], T20: [points], T21: [points], T22: [means], T23: [points], T24: [main] };
  const meas = { font: '10px Arial', measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
  const built = {};
  RECIPES.forEach(rc => {
    let ok = false, detail;
    try {
      const sheets = input[rc.id], before = JSON.stringify(sheets), res = buildRecipe(rc, sheets, guessRoles(rc, sheets), rc.id === 'T20' ? { n: 60 } : {}), look = x => [...res.sheets, ...sheets].find(q => q.id === x);
      res.graphs.forEach(g => { const f = g.figure, { W, H } = figureSizePt(f), ctx = new VectorContext(W, H, meas); if (f.layout) drawLayout(ctx, f, q => res.graphs.find(x => x.id === q)?.figure, look, W, H, {}); else drawFigure(ctx, f, look, W, H, {}); if (ctx.items.length < 20) throw new Error(`${g.name} drew nothing`); });
      if (JSON.stringify(sheets) !== before) throw new Error('changed the data sheet');
      built[rc.id] = { ...res, look }; ok = true; detail = `${res.graphs.length} graphs, ${res.sheets.length} new sheets`;
    } catch (e) { detail = e.message; }
    check('recipes', `${rc.id} (${rc.name}) builds from synthetic data, draws, and leaves the data sheets unchanged`, ok, detail);
  });
  // general recipes: the same data under meaningless column names, mapped by kind, in the Neutral style, gives the same numbers
  RECIPES.filter(rc => rc.roles.length && rc.id !== 'T20' && built[rc.id]).forEach(rc => {
    let ok = false, detail;
    try {
      const sheets = input[rc.id], ren = {}, opq = sheets.map((q, j) => ({ ...q, id: `${q.id}~${j}`, columns: q.columns.map((c, k) => { ren[`${j}:${c.name}`] = `v${k}`; return { ...c, name: `v${k}`, values: c.values.slice() }; }) }));
      const map = guessRoles(rc, sheets), m2 = Object.fromEntries(Object.entries(map).map(([k, v]) => { const j = rc.roles.find(q => q.key === k)?.sheet || 0, f = n => (n ? ren[`${j}:${n}`] : n); return [k, Array.isArray(v) ? v.map(f) : f(v)]; }));
      const nums = res => res.sheets.flatMap(q => q.columns.flatMap(c => c.values.filter(v => typeof v === 'number'))).map(v => +v.toPrecision(10)).sort((x, y) => x - y);
      const a = nums(built[rc.id]), b = nums(buildRecipe(rc, opq, m2, {}, { style: 'neutral' }));
      ok = a.length === b.length && a.every((v, i) => v === b[i]); detail = `${a.length} numbers`;
    } catch (e) { detail = e.message; }
    check('general recipes', `${rc.id}: same numbers with meaningless column names in the Neutral style`, ok, detail);
  });
  // saved recipes (G5): each result saved as "my recipe" (with a change to its first graph), then made from renamed columns
  RECIPES.filter(rc => rc.roles.length && rc.id !== 'T20' && built[rc.id]).forEach(rc => {
    let ok = false, detail;
    try {
      const sheets = input[rc.id], b0 = built[rc.id], grp = `g-${rc.id}`;
      b0.graphs.forEach(g => { g.recipeSpec = { ...b0.spec, group: grp }; }); b0.graphs[0].figure.fontSize = 12.5;
      const o = JSON.parse(JSON.stringify(makeUserRecipe(b0.graphs, b0.main, id => [...b0.sheets, ...sheets].find(q => q.id === id), { name: `mine ${rc.id}` }))), r = toRecipe(o);
      const ren = {}, opq = sheets.map((q, j) => ({ ...q, id: `${q.id}#${j}`, columns: q.columns.map((c, k) => { ren[`${j}:${c.name}`] = `w${k}`; return { ...c, name: `w${k}`, values: c.values.slice() }; }) }));
      const m0 = b0.spec.map, m2 = Object.fromEntries(Object.entries(m0).map(([k, v]) => { const j = rc.roles.find(q => q.key === k)?.sheet || 0, f = n => (n ? ren[`${j}:${n}`] : n); return [k, Array.isArray(v) ? v.map(f) : f(v)]; }));
      const res = buildRecipe(r, opq, m2), nums = x => x.sheets.flatMap(q => q.columns.flatMap(c => c.values.filter(v => typeof v === 'number'))).map(v => +v.toPrecision(10)).sort((p1, p2) => p1 - p2);
      const a = nums(b0), b = nums(res);
      ok = res.graphs.length === b0.graphs.length && res.graphs[0].figure.fontSize === 12.5 && a.length === b.length && a.every((v, i) => v === b[i]); detail = `${res.graphs.length} graphs, ${a.length} numbers`;
    } catch (e) { detail = e.message; }
    check('saved recipes', `${rc.id} saved as a recipe of its own: same graphs and numbers from renamed columns, the user's change kept`, ok, detail);
  });
  {
    // a hand-made graph (one series per category, a metrics box), saved and made again from its own data: the same figure
    const hs = { id: 'hand', name: 'hand', columns: [{ name: 'grp', text: true, values: ['a', 'b', 'a', 'b'] }, { name: 'u', values: [1, 2, 3, 4] }, { name: 'v', values: [1.2, 1.9, 3.1, 4.2] }] };
    const f = newFigure(); f.x.label = 'u'; f.y.label = 'v';
    ['a', 'b'].forEach((v, k) => f.series.push({ ...newSeries('hand', 'B', 'C', k), type: 'scatter', group: { col: 'A', value: v }, label: v }));
    f.texts.push({ text: '', x: 0.1, y: 0.1, template: 'MAE {MAE:.3f}', metrics: { sheet: 'hand', act: 'B', pred: 'C', by: '', tol: 0.2 } });
    const g = { id: 'h1', name: 'Hand', figure: f }, o = JSON.parse(JSON.stringify(makeUserRecipe([g], 'h1', () => hs, { name: 'hand' }))), r = toRecipe(o);
    const again = buildRecipe(r, [hs], guessRoles(r, [hs])).graphs[0].figure;
    check('saved recipes', 'a hand-made graph made again from its own data is the same figure', JSON.stringify(again) === JSON.stringify(f), JSON.stringify(again).length);
  }
  // T04: metrics in the right title against the textbook formulas
  const B4 = built.T04, d4 = B4.sheets[0], A = findColumn(d4, 'actual').values, P = findColumn(d4, 'pred_RFR').values, mA = A.reduce((t, v) => t + v, 0) / A.length;
  const ssr = A.reduce((t, a, i) => t + (P[i] - a) ** 2, 0), sst = A.reduce((t, a) => t + (a - mA) ** 2, 0), ref = `R² = ${(1 - ssr / sst).toFixed(3)}   MAE = ${(A.reduce((t, a, i) => t + Math.abs(P[i] - a), 0) / A.length).toFixed(3)}   RMSE = ${Math.sqrt(ssr / A.length).toFixed(3)}`;
  check('recipes', 'T04 panel metrics (R², MAE, RMSE) equal the textbook formulas', B4.graphs[2].figure.titleRight === ref, `${B4.graphs[2].figure.titleRight} | ${ref}`);
  check('recipes', 'T04 rows sorted by the metal order V … Cu (stable)', [...new Set(findColumn(d4, 'metal_name').values)].join() === M.join());
  // T11: wins per metal by brute force
  const w = built.T11.sheets[0]; let same = true;
  M.forEach((m, row) => MD.forEach((md, j) => { const cnt = act.filter((_, i) => metal[i] === m && MD.every((_, k) => k === j || Math.abs(pred[j][i] - act[i]) < Math.abs(pred[k][i] - act[i]))).length; if (findColumn(w, md).values[row] !== cnt) same = false; }));
  check('recipes', 'T11 best-model wins per metal equal a brute-force count', same);
  // T15: first component reaching 0.95 cumulative
  let c = 0; const k95 = ratio.findIndex(v => (c += v) >= 0.95) + 1;
  check('recipes', 'T15 dotted line at the first component reaching 95 % cumulative variance', built.T15.graphs[0].figure.shapes.find(q => q.kind === 'vline')?.x1 === k95, k95);
  // T21: exact synthetic data y = 0.74·exp(0.58·x) → the fit returns the parameters
  const fx = findColumn(built.T21.sheets[0], 'x').values, fy = findColumn(built.T21.sheets[0], 'fit').values, fe = Math.max(...fx.map((x, i) => rel(fy[i], 0.74 * Math.exp(0.58 * x))));
  check('recipes', 'T21 fitted curve recovers y = 0.74·exp(0.58·x) from exact data', fe < 1e-8, fe.toExponential(2));
  // import: "V, C4, 0.38, MLR" is data, not a units row
  const imp2 = parseDelimited('metal_name,type_name,mae,model\nV,C4,0.38,MLR\nCr,N4,0.1,MLR');
  check('import', 'a data row with a unit-like word (V = vanadium) is not taken as units', imp2.columns[0].values.length === 2 && imp2.columns.every(q => q.units === ''));
});

run('s7-schematic-templates-presets', () => {
  const PT = 72 / 2.54, meas = { font: '10px Arial', measureText: t => ({ width: String(t).length * 5 }) };
  const f = { ...newFigure(), ...newSchematic(10, 5), canvas: { shapes: [{ ...newShape('rect', 1, 1), w: 2, h: 1 }, { ...newShape('line', 2, 3), x2: 7, y2: 3 }] } };
  const lay = drawFigure(new VectorContext(10 * PT, 5 * PT, meas), f, () => null, 10 * PT, 5 * PT, {}), r0 = lay.regions[0], r1 = lay.regions[1];
  const err = Math.max(Math.abs(r0.x - PT), Math.abs(r0.y - PT), Math.abs(r0.w - 2 * PT), Math.abs(r0.h - PT), Math.abs(r1.seg[0] - 2 * PT), Math.abs(r1.seg[2] - 7 * PT));
  check('schematic', 'shapes land at their positions in cm (1 cm = 72/2.54 pt)', err < 1e-9, err.toExponential(2));
  const rows = parseBoxRows('d_{x²−y²} |  |\nd_{z²} | ↑↓ | #fff1b8\nd_{xy} | ↑ |');
  check('schematic', 'energy-box rows round-trip through their text form', JSON.stringify(parseBoxRows(boxRowsText(rows))) === JSON.stringify(rows));
  // templates
  const sh = { id: 'tb', name: 'tb', columns: [{ name: 'actual', values: [1, 2, 3, 4] }, { name: 'pred_MLR', values: [1.2, 1.9, 3.1, 4.2] }, { name: 'set', text: true, values: ['train', 'test', 'train', 'train'] }] };
  const res = buildRecipe(RECIPES.find(q => q.id === 'T01'), [sh], { actual: 'actual', preds: ['pred_MLR'], set: 'set' }), fig = res.graphs[0].figure;
  const tpl = makeTemplate(fig), txt = JSON.stringify(tpl.parts.plots) + JSON.stringify(tpl.parts.axes);
  check('templates', 'a template keeps no data references (sheet, columns, groups)', !/"(sheet|x|y|group|colorBy|spansBy)":/.test(txt.replace(/"(x|y|y2)":\{/g, '')));
  const copy = JSON.parse(JSON.stringify(fig)); applyTemplate(copy, tpl);
  const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(q => [q, x[q]])) : x));
  check('templates', 'applying a figure’s own full template leaves it unchanged', canon(copy) === canon(fig));
  // presets
  const preset = JSON.parse(JSON.stringify(makePreset(res.spec, { experiment: 'exp1' })));
  check('presets', 'a saved preset passes its own check after a JSON round trip', checkPreset(preset).length === 0, checkPreset(preset).join(' '));
  const again = buildRecipe(RECIPES.find(q => q.id === preset.recipe), [sh], preset.map, preset.params), strip = g => JSON.stringify(g.figure).replace(/"(sheet|id)":"[^"]*"/g, '');
  check('presets', 'a preset rebuilds figures identical to the original build', again.graphs.length === res.graphs.length && again.graphs.every((g, k) => strip(g) === strip(res.graphs[k])));
});

run('polish', () => {
  const f = { ...newFigure(), widthCm: 12.3, heightCm: 7.1, page: 'custom' }; applyJournalStyle(f, 'acs');
  check('journal style', 'sets fonts and lines but not the size', f.widthCm === 12.3 && f.heightCm === 7.1 && f.page === 'custom' && f.fontSize > 0);
  [25, 50, 100].forEach(reach => {
    const R = []; const ctx = { globalAlpha: 1, fillRect: (...r) => R.push([...r, ctx.globalAlpha]) };
    fillBand(ctx, 0, 0, 10, 200, '#000', { fill: 'gradient', dir: 'up', reach });
    const at = d => 1 - R.filter(r => 200 - r[1] >= d).reduce((a, r) => a * (1 - r[4]), 1), len = 200 * reach / 100;
    let worst = 0; for (let k = 1; k <= GRADIENT_STEPS; k++) { const d = (k - 0.5) * len / GRADIENT_STEPS; worst = Math.max(worst, Math.abs(at(d) - (1 - (k - 0.5) / GRADIENT_STEPS))); }
    check('bands', `gradient at reach ${reach}%: composited opacity on the linear ramp (±1e-9), nothing past the reach`, worst < 1e-9 && at(len + 0.01) === 0, worst);
  });
  ['x*y', 'sin(x)+y^2', 'exp(-(x^2+y^2))'].forEach(formula => {
    const g = evalGrid(formula, [-1, 2], [0, 3], 31, 17), sh = { id: 'g', name: 'g', gridSpec: { formula, xr: [-1, 2], yr: [0, 3], nx: 31, ny: 17 }, columns: [g.x, g.y, g.z].map(v => ({ name: '', values: [...v] })) };
    const back = regenGridSheet(JSON.parse(JSON.stringify(leanGridSheet(sh))));
    check('formula grids', `${formula}: saved as formula + range, identical after load`, back.columns.every((c, k) => c.values.length === [g.x, g.y, g.z][k].length && c.values.every((v, i) => Object.is(v, [g.x, g.y, g.z][k][i]))));
  });
  const measure = { font: '10px Arial', measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
  const xs = [1, 1.04, 1.08, 2, 2.03, 3], sh = { id: 'p', name: 'p', columns: [{ name: 'x', values: xs }, { name: 'y', values: [1, 1.02, 0.98, 2, 2.01, 1.5] }, { name: 'lab', text: true, values: ['FeN4', 'CoN4', 'NiN4', 'CuN4', 'ZnN4', 'MnN4'] }] };
  const fig = newFigure(); Object.assign(fig.x, { min: 0, max: 4 }); Object.assign(fig.y, { min: 0, max: 3 }); fig.series = [{ ...newSeries('p', 'A', 'B', 0), type: 'scatter', pointLabels: 'C' }];
  const B = drawFigure(new VectorContext(400, 260, measure), fig, () => sh, 400, 260, {}).texts.filter(t => t.ref.startsWith('dlab:')).map(t => t.bbox);
  const hits = B.flatMap((a, i) => B.slice(i + 1).filter(b => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)).length;
  check('point labels', 'six labels on crowded points: none overlap', B.length === 6 && hits === 0, `${B.length} labels, ${hits} overlaps`);
  const shapes = [1, 4.5, 9, 6].map((x, k) => ({ ...newShape('rect', x, 1 + k), w: 1 + k * 0.5 })), boxes = Object.fromEntries(shapes.map((h, i) => [i, { x: h.x, y: h.y, w: h.w, h: h.h }]));
  alignShapes(shapes, [0, 1, 2, 3], boxes, 'right'); check('align', 'right edges equal', new Set(shapes.map(h => +(h.x + h.w).toFixed(9))).size === 1);
  const s2 = [1, 4.5, 9, 6].map((x, k) => ({ ...newShape('rect', x, 1), w: 1 + k * 0.5 })), b2 = Object.fromEntries(s2.map((h, i) => [i, { x: h.x, y: h.y, w: h.w, h: h.h }]));
  alignShapes(s2, [0, 1, 2, 3], b2, 'hdist'); const o = [...s2].sort((a, b) => a.x - b.x), gaps = o.slice(1).map((h, i) => h.x - o[i].x - o[i].w);
  check('distribute', 'equal gaps, outer shapes stay', Math.max(...gaps) - Math.min(...gaps) < 1e-9 && o[0].x === 1 && Math.abs(Math.max(...o.map(h => h.x + h.w)) - 11) < 1e-9, gaps.join());
  const d = { id: 'd', name: 'd', columns: [{ name: 'a', values: [1, 2, 3] }] }, sig = dataSignature([d]);
  check('rebuild badge', 'fingerprint is stable, changes with a value, a name or a mask', sig === dataSignature([JSON.parse(JSON.stringify(d))]) && sig !== dataSignature([{ ...d, columns: [{ name: 'a', values: [1, 2, 4] }] }]) && sig !== dataSignature([{ ...d, columns: [{ name: 'b', values: [1, 2, 3] }] }]) && sig !== dataSignature([{ ...d, columns: [{ name: 'a', values: [1, 2, 3], mask: [0, 1, 0] }] }]));
});

run('text engine', () => {
  const meas = { font: '10px Arial', measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: [...String(t)].length * (m ? +m[1] : 10) * 0.55 }; } };
  const bad = Object.entries(TEX_SYMBOLS).filter(([, ch]) => ![...ch].every(c => pdfPrintable(c) || ['ℏ', '∓', '⇌'].includes(c))).map(([k]) => k);
  check('text engine', `all ${Object.keys(TEX_SYMBOLS).length} symbol commands print in PDF (font, near character or drawn)`, !bad.length, bad.join(' '));
  const pal = Object.values(TEX_PALETTE).flat().filter(([cmd]) => texCheck(`\\${cmd}`).length).map(([c]) => c);
  check('text engine', 'every palette entry parses without problems', !pal.length, pal.join(' '));
  // the old engine (one level of _{ } / ^{ }, Greek, **bold** / *italic*), written out here as the reference
  const legacy = (ctx, runs, x, y, size) => { let cx = x; ctx.fillStyle = '#000'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; for (const r of runs) { ctx.font = `${r.it ? 'italic ' : ''}${r.bf ? 'bold ' : ''}${(r.sh ? size * 0.7 : size).toFixed(2)}px Arial`; ctx.fillText(r.t, cx, y + (r.sh === 'sub' ? size * 0.28 : r.sh === 'sup' ? -size * 0.36 : 0)); cx += ctx.measureText(r.t).width; } };
  const cases = [['E − E_{F} (eV)', [{ t: 'E − E' }, { t: 'F', sh: 'sub' }, { t: ' (eV)' }]], ['cm^{-1}', [{ t: 'cm' }, { t: '−1', sh: 'sup' }]], ['ΔG_{N2}', [{ t: 'ΔG' }, { t: 'N2', sh: 'sub' }]], ['**R²** = 0.877', [{ t: 'R²', bf: true }, { t: ' = 0.877' }]], ['pred\\_MLR', [{ t: 'pred_MLR' }]], ['T = 300 K', [{ t: 'T = 300 K' }]]];
  cases.forEach(([label, runs]) => {
    const a = new VectorContext(300, 60, meas), b = new VectorContext(300, 60, meas);
    legacy(a, runs, 20, 30, 9); drawTex(b, label, 20, 30, { size: 9, family: 'Arial' });
    check('text engine', `“${label}” draws exactly as before`, a.toSVG() === b.toSVG());
  });
  const L = t => texLayout(new VectorContext(10, 10, meas), t, { size: 10 }).lines[0].box.items.filter(i => i.kind === 'text');
  const st = L('x_{i}^{2}'), ne = L('e^{-E_{a}}');
  check('text engine', 'sub- and superscript on one letter are stacked (same x)', st[1].x === st[2].x && st[1].y < 0 && st[2].y > 0);
  check('text engine', 'a script inside a script is smaller and placed from its own base', ne[2].size < ne[1].size && ne[2].y > ne[1].y);
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Data Plotter: curve fitting (NIST StRD), analysis and import',
  scopeNote: 'Fitting, processing and file parsing. Drawing and mouse handling are checked in the browser and by unit tests.',
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  reference: nist.source,
  summary: { cases: cases.length, nistDatasets: nist.datasets.length, nistFits: nist.datasets.reduce((s, d) => s + d.starts.length, 0), maximumParameterRelativeError: maxParamRel, maximumSdRelativeError: maxSdRel, maximumRssRelativeError: maxRssRel, maximumSyntheticError: maxSynthetic, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
await mkdir(path.join(root, 'results'), { recursive: true });
await writeFile(path.join(root, 'results/latest-data-plotter.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`Data Plotter benchmark: ${passed}/${rules.length} rules passed (NIST StRD: largest relative error ${maxParamRel.toExponential(2)} in parameters, ${maxSdRel.toExponential(2)} in standard deviations).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
