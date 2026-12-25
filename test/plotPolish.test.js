// Plotter clean-up after the S7 review: literal underscores, recipe suggestions, live recipe titles, …
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { richRuns, richHtml, setShortMarkup, plainLabel } from '../src/lib/plotCore.js';
import { buildRecipe, recipeById, suggestRecipes } from '../src/lib/plotRecipes.js';
import { metricsText, regressionMetrics } from '../src/lib/plotStats.js';

const sheet = (name, cols) => ({ id: name, name, columns: Object.entries(cols).map(([n, values]) => ({ name: n, units: '', role: 'Y', values, ...(values.some(v => typeof v === 'string') ? { text: true } : {}) })) });

test('text markup: a bare _ or ^ is literal; _{…} and ^{…} make sub/superscripts; old projects can keep the short rule', () => {
  const was = setShortMarkup(false);
  try {
    assert.deepEqual(richRuns('pred_MLR').map(r => [r.text, r.sub]), [['pred_MLR', false]]);
    assert.equal(richHtml('metal_name'), 'metal_name'); assert.equal(richHtml('x^2'), 'x^2');
    assert.deepEqual(richRuns('ΔG_{N2} (eV) cm^{-1}').filter(r => r.sub || r.sup).map(r => [r.text, r.sub, r.sup]), [['N2', true, false], ['−1', false, true]]);
    assert.equal(richRuns(plainLabel('a_{b}')).map(r => r.text).join(''), 'a_{b}', 'data names stay literal even with braces');
    setShortMarkup(true);
    assert.deepEqual(richRuns('E_F').map(r => [r.text, r.sub]), [['E', false], ['F', true]], 'the old rule, when a project keeps it');
  } finally { setShortMarkup(was); }
});

test('“What next?”: recipes suggested from the shape of the data and names, best fit first', () => {
  const study = sheet('F04', { system: ['a', 'b', 'c', 'd'], metal_name: ['V', 'Cr', 'Mn', 'Fe'], type_name: ['C4', 'N4', 'C4', 'N4'], actual: [1, 2, 3, 4], pred_MLR: [1.1, 2, 3.2, 3.9], pred_SVR: [1, 2.1, 2.8, 4.1] });
  const ids = suggestRecipes(study).map(r => r.id);
  assert.ok(ids.length > 0 && ids.length <= 4); assert.ok(ids.includes('T04') || ids.includes('T01'), ids.join());
  assert.ok(suggestRecipes(sheet('xy', { x: [1, 2], y: [3, 4] })).every(r => !['T06', 'T08', 'T14'].includes(r.id)), 'plain x / y: nothing that needs categories');
  assert.deepEqual(suggestRecipes(sheet('empty', {})), []);
});

test('recipe right titles follow the data: same text as when made, then recomputed after an edit', () => {
  const s = sheet('F04', { metal_name: ['V', 'Cr', 'Mn', 'Fe'], actual: [1, 2, 3, 4], pred_MLR: [1.1, 2, 3.2, 3.9] });
  const res = buildRecipe(recipeById('T04'), [s], { group: 'metal_name', actual: 'actual', preds: ['pred_MLR'], x: '' }), f = res.graphs[0].figure, d = res.sheets[0];
  const live = () => metricsText(f.titleRightMetrics.template, d.columns.find(c => c.name === 'actual').values, d.columns.find(c => c.name === 'pred_MLR').values);
  assert.equal(live(), f.titleRight, 'live text equals the text written when made');
  d.columns.find(c => c.name === 'pred_MLR').values[0] = 3;
  const r = regressionMetrics(d.columns.find(c => c.name === 'actual').values, d.columns.find(c => c.name === 'pred_MLR').values);
  assert.equal(live(), `R² = ${r.R2.toFixed(3)}   MAE = ${r.MAE.toFixed(3)}   RMSE = ${r.RMSE.toFixed(3)}`);
  const t5 = buildRecipe(recipeById('T05'), [s], { group: 'metal_name', actual: 'actual', preds: ['pred_MLR'], x: '' }).graphs[0].figure;
  assert.match(t5.titleRightMetrics.template, /\{meanRes:\+\.3f\}/); assert.equal(metricsText('{meanRes:+.3f}', [1, 2], [0.9, 1.8]), '−0.150');
});

test('journal style sets fonts, lines and ticks only: the size stays', async () => {
  const { applyJournalStyle, newFigure } = await import('../src/lib/plotCore.js');
  const f = { ...newFigure(), widthCm: 12, heightCm: 7, page: 'custom' };
  applyJournalStyle(f, 'slide');
  assert.deepEqual([f.widthCm, f.heightCm, f.page], [12, 7, 'custom']); assert.equal(f.fontSize, 16);
});

test('bands (shared with the Free Energy plotter): overrides, colour modes, seamless gradient', async () => {
  const { parseBandOverrides, bandColour, fillBand, BAND_PRESETS, GRADIENT_STEPS } = await import('../src/lib/plotBands.js');
  assert.deepEqual(parseBandOverrides('Fe=#eda100; Cu=hide\nNi = none'), { Fe: { color: '#eda100' }, Cu: { hidden: true }, Ni: { hidden: true } });
  const st = { mode: 'alternate', color: '#aaa', color2: '' }, cat = g => `cat-${g}`;
  assert.deepEqual([0, 1, 2].map(i => bandColour(i, 'x', st)), ['#aaa', null, '#aaa'], 'alternate, B empty = none');
  assert.equal(bandColour(1, 'x', { ...st, mode: 'all' }), '#aaa');
  assert.equal(bandColour(1, 'Fe', { ...st, mode: 'category' }, cat), 'cat-Fe');
  assert.equal(bandColour(0, 'Cu', st, cat, { Cu: { hidden: true } }), null); assert.equal(bandColour(1, 'Fe', st, cat, { Fe: { color: '#f00' } }), '#f00');
  assert.equal(Object.keys(BAND_PRESETS).length, 3);
  const rects = []; const ctx = { globalAlpha: 1, fillRect: (...r) => rects.push([...r, ctx.globalAlpha]) };
  fillBand(ctx, 0, 0, 10, 100, '#000', { fill: 'solid' }); assert.equal(rects.length, 1);
  rects.length = 0; fillBand(ctx, 0, 0, 10, 100, '#000', { fill: 'gradient', dir: 'up', reach: 50 });
  assert.equal(rects.length, GRADIENT_STEPS); assert.ok(rects.every(r => r[1] + r[3] === 100 && r[3] <= 50 + 1e-9), 'layers start at the strong (bottom) edge, reach half');
  // composited opacity at depth: falls linearly from ~1 to 0 (the ramp the layers are solved for)
  const at = d => 1 - rects.filter(r => 100 - r[1] >= d).reduce((a, r) => a * (1 - r[4]), 1);
  assert.ok(at(0.5) > 0.97 && Math.abs(at(25) - 0.5) < 0.03 && at(50.5) === 0, `${at(0.5)} ${at(25)}`);
  rects.length = 0; fillBand(ctx, 0, 0, 100, 10, '#000', { fill: 'gradient', dir: 'right' });
  assert.ok(rects.every(r => r[0] === 0 && r[3] === 10), 'horizontal bands fade sideways');
});

test('formula grids are saved as formula + range and computed again on load; an edited grid is saved whole', async () => {
  const { evalGrid, leanGridSheet, regenGridSheet } = await import('../src/lib/plotStats.js');
  const g = evalGrid('x*y', [0, 1], [0, 2], 5, 4), mk = () => ({ id: 's', name: 'g', gridSpec: { formula: 'x*y', xr: [0, 1], yr: [0, 2], nx: 5, ny: 4 }, columns: [g.x, g.y, g.z].map(v => ({ name: '', values: [...v] })) });
  const lean = leanGridSheet(mk());
  assert.ok(lean.columns.every(c => c.values.length === 0));
  const back = regenGridSheet(JSON.parse(JSON.stringify(lean)));
  assert.deepEqual(back.columns.map(c => c.values), [g.x, g.y, g.z]);
  const edited = mk(); edited.columns[2].values[3] = 99;
  assert.equal(leanGridSheet(edited), edited, 'edited: kept whole');
  const t20 = buildRecipe(recipeById('T20'), [sheet('d', { dz2_occ: [1, 1.5], dyz_down_occ: [0.2, 0.8], metal_name: ['Fe', 'Co'] })], { x: 'dz2_occ', y: 'dyz_down_occ', group: 'metal_name' }, { n: 20 });
  const gs = t20.sheets.find(s => s.gridSpec); assert.ok(gs, 'T20 grid has its formula and range');
  assert.ok(leanGridSheet(gs).columns[0].values.length === 0, 'and is saved lean');
});

test('point labels keep apart: a crowded label moves to a free side of its point', async () => {
  const { drawFigure, newFigure, newSeries } = await import('../src/lib/plotCore.js');
  const { VectorContext } = await import('../src/lib/vectorCanvas.js');
  const measure = { font: '10px Arial', measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
  const sh = { id: 'p', name: 'p', columns: [{ name: 'x', values: [1, 1.05, 3] }, { name: 'y', values: [1, 1, 2] }, { name: 'lab', text: true, values: ['FeN4', 'CoN4', 'NiN4'] }] };
  const run = repel => { const f = newFigure(); f.labelRepel = repel; Object.assign(f.x, { min: 0, max: 4 }); Object.assign(f.y, { min: 0, max: 3 }); f.series = [{ ...newSeries('p', 'A', 'B', 0), type: 'scatter', pointLabels: 'C' }]; return drawFigure(new VectorContext(300, 200, measure), f, () => sh, 300, 200, {}).texts.filter(t => t.ref.startsWith('dlab:')).map(t => t.bbox); };
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const off = run(false), on = run(true);
  assert.ok(hit(off[0], off[1]), 'without: the two near labels overlap');
  assert.ok(!hit(on[0], on[1]), 'with: they do not');
  assert.deepEqual(on[2], off[2], 'a label with room stays in its usual place');
});

test('schematic editing: snap guides, align and distribute, copy/paste, rotation handle and multi-selection', async () => {
  const S = await import('../src/lib/plotSchematic.js');
  const { newFigure } = await import('../src/lib/plotCore.js');
  const { VectorContext } = await import('../src/lib/vectorCanvas.js');
  // snap: the left edge lands on another box's left edge, within the tolerance only
  const sn = S.snapBox({ x: 103, y: 40, w: 40, h: 10 }, [{ x: 100, y: 0, w: 30, h: 10 }], 5);
  assert.equal(sn.dx, -3); assert.deepEqual(sn.guides, [{ x: 100 }]);
  assert.deepEqual(S.snapBox({ x: 150, y: 400, w: 5, h: 5 }, [{ x: 100, y: 0, w: 30, h: 10 }], 5), { dx: 0, dy: 0, guides: [] });
  assert.equal(S.snapBox({ x: 0, y: 47, w: 10, h: 10 }, [], 5, { w: 200, h: 104 }).dy, 0, 'page centre (52) met by the box centre');
  // align and distribute (cm boxes)
  const shapes = [S.newShape('rect', 1, 1), S.newShape('rect', 4, 2), S.newShape('rect', 9, 3)];
  const boxes = Object.fromEntries(shapes.map((h, i) => [i, { x: h.x, y: h.y, w: h.w, h: h.h }]));
  S.alignShapes(shapes, [0, 1, 2], boxes, 'top'); assert.deepEqual(shapes.map(h => h.y), [1, 1, 1]);
  S.alignShapes(shapes, [0, 1, 2], boxes, 'hdist'); const gaps = [shapes[1].x - (shapes[0].x + 2.5), shapes[2].x - (shapes[1].x + 2.5)];
  assert.ok(Math.abs(gaps[0] - gaps[1]) < 1e-9 && shapes[0].x === 1 && shapes[2].x === 9, gaps.join());
  assert.equal(S.alignShapes(shapes, [0, 1], boxes, 'vdist'), 0, 'distribute needs three');
  // copy / paste: deep copies, shifted
  const clip = S.copyShapes(shapes, [0, 2]), pasted = S.pasteShapes(clip, 0.4, 0.4);
  assert.equal(pasted.length, 2); assert.ok(Math.abs(pasted[0].x - 1.4) < 1e-9); pasted[0].fill = 'red'; assert.notEqual(shapes[0].fill, 'red');
  // rotation: handle above the shape, 15° steps, free with Alt
  const r = S.newShape('rect', 2, 2);
  assert.equal(S.rotateShape(r, 0, 0, 10, 0).rot, 90); assert.equal(S.rotateShape(r, 0, 0, 10, -9.5).rot, 45); assert.ok(Math.abs(S.rotateShape(r, 0, 0, 10, -9.5, true).rot - 46.47) < 0.01);
  const page = { ...newFigure(), ...S.newSchematic(10, 5), canvas: { shapes: [S.newShape('rect', 1, 1), S.newShape('line', 5, 2)] } };
  const measure = { font: '10px Arial', measureText: t => ({ width: String(t).length * 5 }) };
  const L = S.drawSchematic(new VectorContext(300, 150, measure), page, 300, 150, { selected: { kind: 'sch', index: 1, multi: [0, 1] } });
  assert.ok(L.regions[0].handles.some(q => q.set === 'rot' && q.y < L.regions[0].y), 'rectangle: a turn handle above it');
  assert.ok(!L.regions[1].handles.some(q => q.set === 'rot'), 'lines turn by their ends');
  assert.deepEqual(S.schSelected({ kind: 'sch', index: 1, multi: [0, 1] }), [0, 1]); assert.deepEqual(S.schSelected({ kind: 'sch', index: 2 }), [2]); assert.deepEqual(S.schSelected({ kind: 'page' }), []);
});
