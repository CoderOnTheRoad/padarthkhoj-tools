// Figure recipes (S6): every recipe builds and draws from synthetic data; §8 colours; computed tables and numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECIPES, SAC_STYLE, buildRecipe, checkRoles, guessRoles, modelName, presetOrder, recipeById, sacColour } from '../src/lib/plotRecipes.js';
import { drawFigure, drawLayout, figureSizePt, gridXYZ, seriesData, findColumn } from '../src/lib/plotCore.js';
import { VectorContext } from '../src/lib/vectorCanvas.js';
import { parseDelimited } from '../src/lib/dataImport.js';
import { mulberry32, regressionMetrics } from '../src/lib/plotStats.js';

const METALS = ['V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu'], SITES = ['C4', 'N4', 'N3C', 'N2C2', 'NC3', 'pc_system', 'pc_amine', 'tcnq'], MODELS = ['MLR', 'SVR', 'RFR', 'Symbolic'];
let uid = 0;
const sheet = (name, cols) => ({ id: `t${uid++}`, name, columns: Object.entries(cols).map(([n, values]) => ({ name: n, units: '', role: 'Y', comment: '', formula: '', values, ...(values.some(v => typeof v === 'string') ? { text: true } : {}) })) });

/** Synthetic study tables (the real study data never enters the repository). */
function synthetic() {
  const r = mulberry32(7), n = 56, noise = s => (r() - 0.5) * s;
  // rows deliberately not in metal order, so sorting is tested
  const metal = Array.from({ length: n }, (_, i) => METALS[(i * 3) % 7]), site = Array.from({ length: n }, (_, i) => SITES[i % 8]);
  const actual = metal.map((m, i) => +(0.6 + 0.2 * METALS.indexOf(m) + noise(0.3) + (i === 5 ? 1.5 : 0)).toFixed(3));
  const pred = Object.fromEntries(MODELS.map((m, k) => [m, actual.map(a => +(a + noise(0.1 + 0.1 * k)).toFixed(4))]));
  const main = sheet('F03', { system: actual.map((_, i) => `sys_${i}`), metal_name: metal, type_name: site, actual, set: actual.map((_, i) => (i % 4 === 0 ? 'test' : 'train')),
    ...Object.fromEntries(MODELS.map(m => [`pred_${m}`, pred[m]])), ...Object.fromEntries(MODELS.map(m => [`delta_y_${m}`, pred[m].map((p, i) => Math.abs(p - actual[i]))])),
    ...Object.fromEntries(MODELS.map(m => [`err_${m}`, pred[m].map((p, i) => p - actual[i])])) });
  const second = sheet('independent', { y: actual.slice(), ...Object.fromEntries(MODELS.map(m => [`y_${m}`, pred[m].map(v => v + 0.01)])) });
  const heat = sheet('F06', { metal_name: [], type_name: [], mean_abs_error: [], model: [] });
  MODELS.forEach(m => METALS.forEach((mt, a) => SITES.forEach((s, b) => { if (m === 'MLR' && a === 0 && b === 0) return; heat.columns[0].values.push(mt); heat.columns[1].values.push(s); heat.columns[2].values.push(+(0.05 * ((a + b) % 9)).toFixed(3)); heat.columns[3].values.push(m); })));
  const feats = ['f1', 'f2', 'f3', 'f4'], corr = sheet('F02', { feature: feats, ...Object.fromEntries(feats.map((f, j) => [f, feats.map((_, i) => (i === j ? 1 : +(0.3 * Math.cos(i + j)).toFixed(3)))])) });
  const ratio = [0.5, 0.25, 0.12, 0.06, 0.04, 0.02, 0.01], scree = sheet('scree', { pc: ratio.map((_, i) => i + 1), explained_variance_ratio: ratio });
  const sel = sheet('F02b', { feature: ['a', 'b', 'c', 'd', 'e'], pca_importance: [0.1, 0.4, 0.3, 0.05, 0.2], kept_after_pca: [1, 1, 0, 0, 1], r_with_target: [-0.7, 0.1, 0.5, -0.05, 0.3], final_selected: [1, 0, 1, 0, 0] });
  const imp = sheet('F08', { feature: ['a', 'b', 'c'], importance: [0.2, 0.5, 0.3] });
  const z = actual.map((a, i) => (i === 3 ? 9 : +((pred.RFR[i] - a) * 20).toFixed(3))), outl = sheet('F01', { system: main.columns[0].values.slice(), actual, oof_pred: pred.RFR, z, outlier: z.map(v => (Math.abs(v) > 5 ? 1 : 0)) });
  const summary = sheet('summary', { model: MODELS.slice(), train_R2: [0.78, 0.92, 0.98, 0.73], test_R2: [0.76, 0.84, 0.87, 0.79], masked_within: [8, 11, 10, 12] });
  const dz2 = metal.map(m => 0.8 + 0.17 * METALS.indexOf(m) + noise(0.05)), dyz = metal.map(m => 0.1 + 0.13 * METALS.indexOf(m) + noise(0.05)), up = dyz.map(v => v + 0.2);
  const desc = dz2.map((x, i) => x * dyz[i] ** 2), points = sheet('descriptor_points', { metal_name: metal, dz2_occ: dz2, dyz_up_occ: up, dyz_down_occ: dyz, descriptor: desc, y: desc.map(d => 0.74 * Math.exp(0.58 * d)) });
  const means = sheet('means', { metal_name: METALS.slice().reverse(), dz2: METALS.map((_, k) => 0.9 + 0.15 * k).reverse(), dyz_up: METALS.map((_, k) => 0.3 + 0.1 * k).reverse(), dyz_down: METALS.map((_, k) => 0.1 + 0.12 * k).reverse(), y_mean: METALS.map((_, k) => 0.7 + 0.2 * k).reverse(), y_std: METALS.map(() => 0.1) });
  return { main, second, heat, corr, scree, sel, imp, outl, summary, points, means };
}
const D = synthetic();
const INPUT = { T01: [D.main], T02: [D.main], T03: [D.main, D.second], T04: [D.main], T05: [D.main], T06: [D.heat], T07: [D.main], T08: [D.corr], T09: [D.main], T10: [D.summary], T11: [D.main], T12: [D.summary],
  T13: [D.main], T14: [D.main], T15: [D.scree], T16: [D.sel], T17: [D.sel], T18: [D.imp], T19: [D.outl], DR: [D.main], T20: [D.points], T21: [D.points], T22: [D.means], T23: [D.points], T24: [D.main] };
const measure = { font: '10px Arial', measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
const make = (id, map = {}, params = {}) => { const r = recipeById(id), sh = INPUT[id]; const res = buildRecipe(r, sh, { ...guessRoles(r, sh), ...map }, params); return { ...res, look: x => [...res.sheets, ...sh].find(s => s.id === x) }; };

test('§8 style constants: model, metal and site-type colours and the greys are exact', () => {
  assert.deepEqual({ ...SAC_STYLE.model }, { MLR: '#2a78d6', SVR: '#eb6834', RFR: '#1baf7a', Symbolic: '#eda100' });
  assert.deepEqual({ ...SAC_STYLE.metal }, { V: '#6250d6', Cr: '#2a78d6', Mn: '#1baf7a', Fe: '#eda100', Co: '#eb6834', Ni: '#e34948', Cu: '#8a5a2b' });
  assert.deepEqual(Object.values(SAC_STYLE.site), ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948']);
  assert.deepEqual([SAC_STYLE.train, SAC_STYLE.muted, SAC_STYLE.ref, SAC_STYLE.band, SAC_STYLE.ink, SAC_STYLE.lightBlue, SAC_STYLE.darkBlue, SAC_STYLE.red], ['#cfcfcb', '#52514e', '#8a8985', '#eeeeec', '#0b0b0b', '#86b6ef', '#0d366b', '#e34948']);
  // colours go by value, never by position; y_sym and pred_Symbolic are the same model
  assert.equal(sacColour('sym'), '#eda100'); assert.equal(modelName('y_sym'), 'Symbolic'); assert.equal(modelName('pred_RFR'), 'RFR'); assert.equal(modelName('delta_y_MLR'), 'MLR');
  assert.equal(sacColour('zz', ['aa', 'zz']), sacColour('zz', ['bb', 'zz'])); assert.deepEqual(presetOrder(['Fe', 'V']).slice(2, 6), ['V', 'Cr', 'Mn', 'Fe']);
});

test('columns are guessed from their names; missing roles are reported in words', () => {
  const r = recipeById('T01'), m = guessRoles(r, [D.main]);
  assert.deepEqual(m, { actual: 'actual', preds: ['pred_MLR', 'pred_SVR', 'pred_RFR', 'pred_Symbolic'], set: 'set' });
  assert.deepEqual(guessRoles(recipeById('T03'), [D.main, D.second]).preds2, ['y_MLR', 'y_SVR', 'y_RFR', 'y_Symbolic']);
  assert.deepEqual(checkRoles(r, [D.main], { ...m, preds: [] }), ['Choose predictions (one or more columns).']);
  assert.match(checkRoles(r, [D.main], { ...m, actual: 'metal_name' }).join(), /no numbers/);
  assert.throws(() => buildRecipe(recipeById('T03'), [D.main], {}), /second sheet/);
});

test('every recipe builds from synthetic data and every graph and layout page draws', () => {
  assert.equal(RECIPES.length, 25); assert.equal(new Set(RECIPES.map(r => r.id)).size, 25);
  for (const r of RECIPES) {
    const res = make(r.id);
    assert.ok(res.graphs.length >= 1, r.id); assert.equal(res.main, res.graphs.at(-1).id);
    const before = JSON.stringify(INPUT[r.id]);
    for (const g of res.graphs) {
      const f = g.figure, { W, H } = figureSizePt(f), ctx = new VectorContext(W, H, measure);
      if (f.layout) { const L = drawLayout(ctx, f, id => res.graphs.find(x => x.id === id)?.figure, res.look, W, H, {}); assert.ok(L.regions.some(q => q.kind === 'panel'), `${r.id} layout`); f.layout.cells.forEach(c => assert.ok(c.startsWith('__empty__') || res.graphs.some(x => x.id === c))); continue; }
      if (f.canvas) { drawFigure(ctx, f, res.look, W, H, {}); assert.ok(ctx.items.length > 50, `${r.id} schematic draws`); continue; }
      // every series points at existing columns, and has data
      f.series.forEach(s => { const sh = res.look(s.sheet); assert.ok(sh, `${r.id} sheet`); assert.ok(findColumn(sh, s.y), `${r.id} y ${s.y}`); });
      assert.ok(seriesData(f, res.look).some(d => d.x.length), `${r.id} ${g.name} has data`);
      drawFigure(ctx, f, res.look, W, H, {});
      assert.ok(ctx.toSVG().length > 500, `${r.id} draws`);
    }
    assert.equal(JSON.stringify(INPUT[r.id]), before, `${r.id} leaves the data sheets unchanged`);
  }
});

test('parity recipe (T01): same limits and equal aspect in every panel, y = x and ±0.2 band, train grey, a metrics box per subset', () => {
  const { graphs } = make('T01'), panels = graphs.filter(g => !g.figure.layout);
  assert.equal(panels.length, 4); const L = graphs.at(-1).figure.layout; assert.equal(L.rows, 2); assert.equal(L.cols, 2);
  const lim = panels.map(g => [g.figure.x.min, g.figure.x.max, g.figure.y.min, g.figure.y.max].join());
  assert.equal(new Set(lim).size, 1); assert.ok(panels.every(g => g.figure.aspect === 'equal' && g.figure.sameRange));
  const f = panels[1].figure; assert.deepEqual(f.shapes.map(s => s.kind), ['tolband', 'diag']); assert.equal(f.shapes[0].t, 0.2);
  assert.equal(f.titleLeft, '(b) SVR'); assert.equal(f.series.find(s => s.label === 'Train').color, '#cfcfcb'); assert.equal(f.series.find(s => s.label === 'Test').color, '#eb6834');
  assert.equal(f.texts[0].template, '[train] Train    R²={R2:.3f}  MAE={MAE:.3f}\\n[test] Test     R²={R2:.3f}  MAE={MAE:.3f}');
});

test('profile and residual recipes (T04, T05): rows sorted by metal order into a new sheet, metrics in the right title', () => {
  const { sheets, graphs } = make('T04', { x: '' }), d = sheets[0], metal = findColumn(d, 'metal_name').values;
  assert.deepEqual([...new Set(metal)], METALS); assert.deepEqual(findColumn(d, 'index').values.slice(0, 3), [1, 2, 3]);
  const A = findColumn(d, 'actual').values, P = findColumn(d, 'pred_RFR').values, r = regressionMetrics(A, P);
  assert.equal(graphs[2].figure.titleRight, `R² = ${r.R2.toFixed(3)}   MAE = ${r.MAE.toFixed(3)}   RMSE = ${r.RMSE.toFixed(3)}`.replace(/-/g, '−'));
  assert.equal(graphs[0].figure.series[0].spansBy, 'C'); assert.equal(graphs.at(-1).figure.layout.legend, 'below');
  const res = make('T05', { x: '' }), e = res.sheets[0], resid = findColumn(e, 'residual MLR').values, a = findColumn(e, 'actual').values, p = findColumn(e, 'pred_MLR').values;
  assert.ok(resid.every((v, i) => Math.abs(v - (p[i] - a[i])) < 1e-12)); assert.equal(res.graphs[0].figure.series[0].type, 'stem');
});

test('heat-map recipes (T06–T08): category maps with a missing cell, signed errors, correlation matrix', () => {
  const { graphs, look } = make('T06'), mlr = graphs[0].figure, [d] = seriesData(mlr, look);
  assert.equal(d.grid.xs.length, 8); assert.equal(d.grid.ys.length, 7); assert.ok(Number.isNaN(d.grid.Z[0][0]), 'the missing V × C4 cell stays empty');
  assert.equal(mlr.colormap, 'Blues'); assert.equal(mlr.zMax, 0.6); assert.ok(graphs.at(-1).figure.layout.colorbar);
  const t7 = make('T07').graphs[0].figure; assert.equal(t7.colormap, 'RdBu_r'); assert.ok(t7.zSym); assert.equal(t7.series[0].cellFormat, 'signed');
  const t8 = make('T08'), [c] = seriesData(t8.graphs[0].figure, t8.look);
  assert.deepEqual(c.categories, ['f1', 'f2', 'f3', 'f4']); assert.deepEqual(c.ycats, ['f1', 'f2', 'f3', 'f4']); assert.equal(t8.graphs[0].figure.zMin, -1);
});

test('bars and counts (T10–T12): series from rows for models, best-model wins counted per metal, k/n labels', () => {
  const t10 = make('T10'), f10 = t10.graphs[0].figure;
  assert.deepEqual(f10.series.map(s => s.label), MODELS); assert.deepEqual(findColumn(t10.sheets[0], 'category').values, ['train_R2', 'test_R2', 'masked_within']);
  const t11 = make('T11'), wins = t11.sheets[0], main = D.main, G = findColumn(main, 'metal_name').values, errs = MODELS.map(m => findColumn(main, `delta_y_${m}`).values);
  METALS.forEach((mt, r) => MODELS.forEach((m, j) => { const brute = G.filter((g, i) => g === mt && errs.every((e, k) => k === j || errs[j][i] < e[i] || (errs[j][i] === e[i] && j < k))).length; assert.equal(findColumn(wins, m).values[r], brute, `${mt} ${m}`); }));
  assert.equal(t11.graphs[0].figure.barMode, 'stack100');
  const t12 = make('T12', { value: 'masked_within' }, { outOf: 16 }); assert.deepEqual(findColumn(t12.sheets[0], 'label').values, ['8/16', '11/16', '10/16', '12/16']);
});

test('feature selection and outliers (T15–T19): threshold component, sorted bars, |z| beyond the threshold', () => {
  const t15 = make('T15').graphs[0].figure; assert.equal(t15.shapes.find(s => s.kind === 'vline').x1, 5, 'cumulative 0.97 ≥ 0.95 first at PC 5');
  const t16 = make('T16'); assert.deepEqual(findColumn(t16.sheets[0], 'feature').values, ['b', 'c', 'e', 'a', 'd']); assert.deepEqual(findColumn(t16.sheets[0], 'status').values, ['kept', 'not kept', 'kept', 'kept', 'not kept']);
  const t17 = make('T17'); assert.deepEqual(findColumn(t17.sheets[0], 'feature').values, ['a', 'c', 'e', 'b', 'd']); assert.deepEqual(t17.graphs[0].figure.shapes.map(s => s.x1), [0, -0.2, 0.2]);
  const t19 = make('T19'), st = findColumn(t19.sheets[1], 'status').values, z = findColumn(t19.sheets[1], 'z').values;
  assert.ok(z.every((v, i) => !i || v <= z[i - 1]), 'z sorted from high to low'); assert.ok(st.every((s, i) => (s === 'beyond') === (Math.abs(z[i]) > 5)));
  assert.ok(findColumn(t19.sheets[0], 'outlier name').values.some(Boolean));
});

test('dot rows and descriptor recipes (DR, T20–T23): within-tolerance counts, formula grid, fitted curve, means', () => {
  const dr = make('DR').graphs[0].figure, A = findColumn(D.main, 'actual').values, r = regressionMetrics(A, findColumn(D.main, 'pred_SVR').values, { tol: 0.2 });
  assert.ok(dr.series[1].label.includes(r.withinText)); assert.equal(dr.series.at(-1).symbol, 'diamond'); assert.equal(dr.series.at(-1).rowOffset, 0);
  const t20 = make('T20', {}, { n: 50 }), g = t20.sheets[0]; assert.equal(g.columns[0].values.length, 2500);
  assert.ok(Math.abs(findColumn(g, 'f(x, y)').values[0] - 0.74 * Math.exp(0.58 * 0.7 * 0)) < 1e-12); assert.equal(t20.graphs[0].figure.series[0].levelList, '0.7:2.6:20');
  // the descriptor data are exact: the fit returns a = 0.58, b = 0.74
  const t21 = make('T21'); assert.match(t21.note, /b = 0\.74 ± /); assert.match(t21.note, /a = 0\.58 ± /); assert.match(t21.note, /R² = 1\.000/);
  const fit = findColumn(t21.sheets[0], 'fit').values, xs = findColumn(t21.sheets[0], 'x').values; assert.ok(xs.every((x, i) => Math.abs(fit[i] - 0.74 * Math.exp(0.58 * x)) < 1e-9));
  assert.deepEqual(findColumn(t21.sheets[1], 'metal_name').values, METALS);
  const t22 = make('T22'); assert.deepEqual(findColumn(t22.sheets[0], 'metal_name').values, METALS); assert.equal(t22.graphs.at(-1).figure.layout.type, 'stack');
  const t23 = make('T23').graphs[0].figure.series[0]; assert.equal(t23.colorBy, 'F'); assert.equal(t23.meansBy, 'A'); assert.equal(t23.meanColors.Fe, '#eda100');
  assert.throws(() => make('T20', {}, { formula: 'x +* y' }), /formula/);
});

test('import: a data row with a unit-like word (V for vanadium) is not taken as a units row', () => {
  const a = parseDelimited('metal_name,type_name,mean_abs_error,model\nV,C4,0.38,MLR\nV,N4,0.03,MLR');
  assert.deepEqual(a.columns.map(c => c.units), ['', '', '', '']); assert.deepEqual(a.columns[0].values, ['V', 'V']);
  assert.deepEqual(parseDelimited('T,k\nK,s^-1\n300,2').columns.map(c => c.units), ['K', 's^-1']);
});

test('grids: values on an incomplete lattice keep their cells (missing pairs empty); scattered points are binned', () => {
  const g = gridXYZ([1, 2, 1], [1, 1, 2], [5, 6, 7]); assert.deepEqual(g.xs, [1, 2]); assert.deepEqual(g.ys, [1, 2]); assert.ok(Number.isNaN(g.Z[1][1])); assert.equal(g.Z[1][0], 7);
  const r = mulberry32(3), x = Array.from({ length: 200 }, () => r()), y = x.map(() => r()); assert.equal(gridXYZ(x, y, x, 10).xs.length, 10);
});

test('box plots stay inside the frame on a log axis (a whisker down to 1e-15)', () => {
  const s = sheet('b', { e: [1e-15, 0.05, 0.08, 0.1, 0.12, 0.2] }), f = make('T09').graphs[0].figure;
  f.series = [{ ...f.series[0], sheet: s.id, y: 'A' }]; f.y.min = 1e-3;
  const ctx = new VectorContext(300, 200, measure), lay = drawFigure(ctx, f, () => s, 300, 200, {}), P = lay.plot;
  const ys = ctx.items.filter(it => it.kind === 'path' && it.mode === 'stroke' && it.color.hex === '#2a78d6').flatMap(it => it.d.filter(c => c[0] === 'L' || c[0] === 'M').map(c => c[2]));
  assert.ok(ys.length && ys.every(v => v <= P.y + P.h + 1e-6), 'no stroke below the x axis');
});

// ── general recipes (G1–G4): any column names, styles, suggestions from the shape of the data ──────────────────
const opaque = sheets => {   // every column renamed col_<k>; returns renamed copies and the rename map
  const ren = {};
  return { sheets: sheets.map(s => s && ({ ...s, id: `${s.id}_o`, columns: s.columns.map((c, k) => { const n = `c${k}_${s.id}`; ren[`${s.id}:${c.name}`] = n; return { ...c, name: n, values: c.values.slice() }; }) })), ren };
};
const renMap = (map, sheets, r, ren) => Object.fromEntries(Object.entries(map).map(([k, v]) => { const sh = sheets[r.roles.find(q => q.key === k)?.sheet || 0]; const f = n => (n ? ren[`${sh.id}:${n}`] : n); return [k, Array.isArray(v) ? v.map(f) : f(v)]; }));
const numbersOf = res => res.sheets.flatMap(s => s.columns.flatMap(c => c.values.filter(v => typeof v === 'number'))).map(v => +v.toPrecision(10)).sort((a, b) => a - b);

test('general: every recipe builds from columns with meaningless names, with the same numbers, in both styles', () => {
  for (const r of RECIPES.filter(q => q.roles.length)) {
    const sh = INPUT[r.id], map = guessRoles(r, sh), o = opaque(sh), m2 = renMap(map, sh, r, o.ren);
    const a = buildRecipe(r, sh, map, {}, { style: 'sac' }), b = buildRecipe(r, o.sheets, m2, {}, { style: 'sac' }), c = buildRecipe(r, o.sheets, m2, {}, { style: 'neutral' });
    assert.equal(b.graphs.length, a.graphs.length, r.id); assert.equal(c.graphs.length, a.graphs.length, r.id);
    if (r.id !== 'T20') assert.deepEqual(numbersOf(c), numbersOf(a), `${r.id}: the computed numbers do not depend on names or style`);
    assert.equal(c.spec.style, 'neutral'); assert.equal(a.spec.style, 'sac');
    for (const g of c.graphs) {
      const look = id => [...c.sheets, ...o.sheets].find(s => s.id === id), fig = g.figure, { W, H } = figureSizePt(fig), ctx = new VectorContext(W, H, measure);
      if (fig.layout) drawLayout(ctx, fig, id => c.graphs.find(x => x.id === id)?.figure, look, W, H); else drawFigure(ctx, fig, look, W, H);
    }
  }
});

test('general: columns are found by kind when no name matches; every required role is filled and marked', () => {
  for (const r of RECIPES.filter(q => q.roles.length)) {
    const o = opaque(INPUT[r.id]), why = {}, m = guessRoles(r, o.sheets, { why });
    assert.deepEqual(checkRoles(r, o.sheets, m), [], `${r.id}: ${JSON.stringify(m)}`);
    r.roles.filter(q => !q.optional).forEach(q => assert.equal(why[q.key], 'kind', `${r.id}.${q.key} guessed by kind`));
  }
  // general name hints: any dataset's target / prediction / group names
  const s = sheet('g', { sample: ['a', 'b', 'c', 'd'], family: ['x', 'x', 'y', 'y'], measured: [1, 2, 3, 4], fit_linear: [1.1, 2, 2.9, 4.2], estimate_tree: [1, 2.2, 3, 3.9] }), why = {};
  assert.deepEqual(guessRoles(recipeById('T04'), [s], { why }), { group: 'family', actual: 'measured', preds: ['fit_linear', 'estimate_tree'], x: '' });
  assert.deepEqual(why, { group: 'name', actual: 'name', preds: 'name' });
  assert.deepEqual(guessRoles(recipeById('T04'), [s], { strict: true }).group, 'family');
});

test('general: plot types and neutral wording; study ids kept as tags', () => {
  const types = new Set(RECIPES.map(r => r.type));
  assert.ok(types.size <= 22 && types.has('Parity plot') && types.has('Heat map by two categories') && types.has('Importance bars'));
  assert.deepEqual(RECIPES.filter(r => r.type === 'Parity plot').map(r => r.id), ['T01', 'T02', 'T03']);
  const words = RECIPES.flatMap(r => [r.type, r.variant, r.text, ...r.roles.map(q => q.label)]).join(' ');
  assert.doesNotMatch(words.replace(/metal site/, ''), /\b(metal|MLR|SVR|RFR|site type|DFT)\b/, 'no study words in names, texts or column roles');
});

test('styles: SAC paper = the study look (old graphs rebuild in it); Neutral = plotter defaults, colours by place, data order', async () => {
  const { newFigure } = await import('../src/lib/plotCore.js');
  const { paramDefault, withRecipeStyle } = await import('../src/lib/plotRecipes.js');
  const r = recipeById('T01'), sac = buildRecipe(r, [D.main], guessRoles(r, [D.main])), neu = buildRecipe(r, [D.main], guessRoles(r, [D.main]), {}, { style: 'neutral' });
  assert.equal(sac.graphs[0].figure.font, 'DejaVu Sans'); assert.equal(sac.spec.style, 'sac', 'no style given = SAC paper (old graphs and presets)');
  assert.equal(neu.graphs[0].figure.font, newFigure().font); assert.equal(neu.graphs[0].figure.fontSize, newFigure().fontSize);
  assert.equal(sac.graphs[0].figure.series.at(-1).color, SAC_STYLE.model.MLR); assert.equal(neu.graphs[0].figure.series.at(-1).color, '#1f77b4');
  assert.equal(neu.graphs[1].figure.series.at(-1).color, '#ff7f0e', 'second panel: second colour');
  assert.equal(withRecipeStyle('neutral', () => presetOrder(['Fe', 'V'])), null); assert.ok(presetOrder(['Fe', 'V']).indexOf('V') < presetOrder(['Fe', 'V']).indexOf('Fe'), 'SAC paper: periodic order');
  const f = recipeById('T20').params.find(q => q.key === 'formula');
  assert.equal(paramDefault(f, 'sac'), '0.74*exp(0.58*x*y^2)'); assert.equal(paramDefault(f, 'neutral'), 'x*y');
  assert.match(neu.graphs[0].figure.x.label, /actual/, 'axis titles from the column names');
});

test('suggestions from the shape of the data; types the data cannot make say why', async () => {
  const { suggestRecipes, recipeFit, sheetShape } = await import('../src/lib/plotRecipes.js');
  const s = sheet('g', { sample: Array.from({ length: 12 }, (_, i) => `s${i}`), batch: Array.from({ length: 12 }, (_, i) => 'ABC'[i % 3]), phase: Array.from({ length: 12 }, (_, i) => 'PQ'[i % 2]), measured: Array.from({ length: 12 }, (_, i) => i / 3), fit_a: Array.from({ length: 12 }, (_, i) => i / 3 + 0.1) });
  const P = sheetShape(s); assert.deepEqual([P.nums, P.cats, P.names, P.target, P.preds], [2, 2, 1, true, true]);
  assert.equal(suggestRecipes(s)[0].id, 'T01');
  const cats = sheet('c', { a: ['x', 'y', 'x', 'y'], b: ['p', 'p', 'q', 'q'], v: [1, 2, 3, 4] });
  assert.ok(suggestRecipes(cats).some(r => r.id === 'T06'), 'two categories + a value → heat map');
  assert.deepEqual(recipeFit(recipeById('T06'), [sheet('n', { v: [1, 2], w: [3, 4] })]), { ok: false, reason: 'needs 2 text (category) columns' });
  assert.deepEqual(recipeFit(recipeById('T03'), [s]), { ok: false, reason: 'needs a second sheet' });
  assert.ok(new Set(suggestRecipes(D.main).map(r => recipeById(r.id).type)).size === suggestRecipes(D.main).length, 'one suggestion per plot type');
});
