// Saved recipes (G5): a hand-made graph, layout page or recipe result becomes a recipe of its own whose columns are roles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseForRecipe, checkUserRecipe, makeUserRecipe, toRecipe } from '../src/lib/plotUserRecipes.js';
import { buildRecipe, checkRoles, guessRoles, recipeById, setUserRecipes, allRecipes } from '../src/lib/plotRecipes.js';
import { drawFigure, drawLayout, figureSizePt, newFigure, newLayout, newSeries } from '../src/lib/plotCore.js';
import { VectorContext } from '../src/lib/vectorCanvas.js';
import { regressionMetrics } from '../src/lib/plotStats.js';

let n = 0;
const sheet = (name, cols) => ({ id: `u${n++}`, name, columns: Object.entries(cols).map(([k, values]) => ({ name: k, units: '', role: 'Y', comment: '', formula: '', values, ...(values.some(v => typeof v === 'string') ? { text: true } : {}) })) });
const measure = { font: '10px Arial', measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
const draw = (res, sheets) => res.graphs.forEach(g => { const look = id => [...res.sheets, ...sheets].find(s => s.id === id), f = g.figure, { W, H } = figureSizePt(f), ctx = new VectorContext(W, H, measure); if (f.layout) drawLayout(ctx, f, id => res.graphs.find(x => x.id === id)?.figure, look, W, H); else drawFigure(ctx, f, look, W, H); });
const roundTrip = o => JSON.parse(JSON.stringify(o));

function handMade() {
  const s = sheet('study', { family: ['A', 'B', 'C', 'A', 'B', 'C'], measured: [1, 2, 3, 4, 5, 6], fit: [1.1, 2.2, 2.9, 4.1, 4.8, 6.2], extra: [0, 0, 0, 0, 0, 0] });
  const f = newFigure(); f.x.label = 'measured'; f.y.label = 'fit'; f.titleLeft = '(a) my fit';
  ['A', 'B', 'C'].forEach((v, k) => f.series.push({ ...newSeries(s.id, 'B', 'C', k, ['#111111', '#222222', '#333333']), type: 'scatter', group: { col: 'A', value: v }, label: `group ${v}` }));
  f.texts.push({ text: '', x: 0.05, y: 0.05, template: 'R² = {R2:.3f}', metrics: { sheet: s.id, act: 'B', pred: 'C', by: '', tol: 0.2 } });
  return { s, g: { id: 'g1', name: 'Fit check', figure: f } };
}

test('a hand-made graph: its columns become roles, its look is kept, a category split follows the new data', () => {
  const { s, g } = handMade(), get = id => (id === s.id ? s : null);
  const a = analyseForRecipe([g], 'g1', get);
  assert.equal(a.mode, 'figures'); assert.deepEqual(a.roles.map(r => [r.from, r.kind]), [['measured', 'num'], ['fit', 'num'], ['family', 'text']]);
  const o = roundTrip(makeUserRecipe([g], 'g1', get, { name: 'Fit check', labels: { r0: 'Observed', r1: 'Model' } }));
  assert.deepEqual(checkUserRecipe(o), []); assert.equal(o.figures[0].figure.series.length, 1, 'three series split by family kept as one');
  assert.doesNotMatch(JSON.stringify(o), new RegExp(s.id), 'no sheet ids kept');
  const r = toRecipe(o);
  // the same names are found again by name; new data with other names and other categories
  assert.deepEqual(guessRoles(r, [s]), { r0: 'measured', r1: 'fit', r2: 'family' });
  const d = sheet('other', { kind: ['P', 'Q', 'P', 'Q'], obs: [2, 4, 6, 8], est: [2.5, 3.5, 6.4, 7.7] });
  const map = { r0: 'obs', r1: 'est', r2: 'kind' }, res = buildRecipe(r, [d], map);
  const f = res.graphs[0].figure;
  assert.deepEqual(f.series.map(x => [x.x, x.y, x.group.col, x.group.value, x.label]), [['B', 'C', 'A', 'P', 'P'], ['B', 'C', 'A', 'Q', 'Q']]);
  assert.ok(f.series.every(x => x.sheet === d.id)); assert.notEqual(f.series[0].color, f.series[1].color);
  assert.deepEqual([f.x.label, f.y.label, f.titleLeft], ['obs', 'est', '(a) my fit'], 'axis titles that were column names follow; typed text stays');
  assert.deepEqual(f.texts[0].metrics, { sheet: d.id, act: 'B', pred: 'C', by: '', tol: 0.2 }, 'metrics box re-pointed');
  draw(res, [d]);
  // same categories as when saved: their own colours and names come back
  const again = buildRecipe(r, [s], guessRoles(r, [s])).graphs[0].figure;
  assert.deepEqual(again.series.map(x => [x.color, x.label]), [['#111111', 'group A'], ['#222222', 'group B'], ['#333333', 'group C']]);
  assert.equal(res.spec.id, 'U:Fit check');
});

test('a layout page is saved with its panels; optional roles left empty drop what uses them', () => {
  const { s, g } = handMade(), g2 = { id: 'g2', name: 'Other', figure: { ...newFigure(), series: [{ ...newSeries(s.id, 'B', 'D', 0), type: 'line' }] } };
  const lay = { id: 'L', name: 'Page', figure: { ...newFigure(), layout: { ...newLayout(), cells: ['g1', 'g2'], cols: 2 } } }, get = () => s;
  const o = roundTrip(makeUserRecipe([g, g2, lay], 'L', get, { name: 'Two panels', optional: { r3: true } }));
  assert.equal(o.figures.length, 3); assert.deepEqual(o.figures[2].figure.layout.cells, ['@g0', '@g1']);
  const r = toRecipe(o), d = sheet('d', { grp: ['x', 'y'], a: [1, 2], b: [1, 2] });
  const map = { r0: 'a', r1: 'b', r2: 'grp', r3: '' };
  assert.deepEqual(checkRoles(r, [d], map), []);
  const res = buildRecipe(r, [d], map), page = res.graphs[2].figure;
  assert.deepEqual(page.layout.cells, [res.graphs[0].id, res.graphs[1].id], 'cells point at the new panels');
  assert.equal(res.graphs[1].figure.series.length, 0, 'the line used only the optional column: left out');
  draw(res, [d]);
});

test('a recipe result with your changes: rebuilt from other columns with the same numbers and your changes', () => {
  const s = sheet('F04', { metal_name: ['V', 'Cr', 'Mn', 'Fe', 'V', 'Fe'], actual: [1, 2, 3, 4, 1.5, 3.5], pred_MLR: [1.1, 2.1, 2.8, 4.2, 1.4, 3.6], pred_SVR: [0.9, 2, 3.1, 3.9, 1.6, 3.4] });
  const base = buildRecipe(recipeById('T04'), [s], guessRoles(recipeById('T04'), [s]), {}, { style: 'neutral' }), group = 'grp';
  base.graphs.forEach(g => { g.recipeSpec = { ...base.spec, group }; });
  base.graphs[0].figure.fontSize = 13; base.graphs[0].figure.series[1].color = '#123456';
  const o = roundTrip(makeUserRecipe(base.graphs, base.main, id => [s, ...base.sheets].find(x => x.id === id), { name: 'My profile' }));
  assert.equal(o.mode, 'recipe'); assert.equal(o.base.id, 'T04'); assert.equal(o.base.style, 'neutral'); assert.equal(o.templates.length, base.graphs.length);
  const r = toRecipe(o), d = sheet('renamed', { family: s.columns[0].values, observed: s.columns[1].values, est_a: s.columns[2].values, est_b: s.columns[3].values });
  const map = guessRoles(r, [d]); assert.deepEqual([map.group, map.actual, map.preds], ['family', 'observed', ['est_a', 'est_b']]);
  const res = buildRecipe(r, [d], map), f = res.graphs[0].figure;
  assert.equal(f.fontSize, 13); assert.equal(f.series[1].color, '#123456');
  const P = res.sheets[0], col = nm => P.columns.find(c => c.name === nm).values;
  assert.equal(regressionMetrics(col('observed'), col('est_a')).MAE, regressionMetrics(base.sheets[0].columns.find(c => c.name === 'actual').values, base.sheets[0].columns.find(c => c.name === 'pred_MLR').values).MAE);
  draw(res, [d]);
});

test('checks, registry and limits', () => {
  assert.deepEqual(checkUserRecipe({}), ['This file is not a saved recipe.']);
  assert.match(checkUserRecipe({ kind: 'padarthkhoj-user-recipe', name: 'x', roles: [], mode: 'recipe', base: { id: 'T99' } }).join(), /T99/);
  const { s, g } = handMade(), o = makeUserRecipe([g], 'g1', () => s, { name: 'Reg' });
  setUserRecipes([toRecipe(o)]);
  assert.equal(recipeById('U:Reg').group, 'mine'); assert.ok(allRecipes().some(r => r.id === 'U:Reg'));
  setUserRecipes([]); assert.equal(recipeById('U:Reg'), null);
  const sch = { id: 'k', name: 'k', figure: { ...newFigure(), canvas: { shapes: [] } } };
  assert.match(analyseForRecipe([sch], 'k', () => null).problems.join(), /schematic/);
  const empty = { id: 'e', name: 'e', figure: newFigure() };
  assert.match(analyseForRecipe([empty], 'e', () => null).problems.join(), /no columns/);
});
