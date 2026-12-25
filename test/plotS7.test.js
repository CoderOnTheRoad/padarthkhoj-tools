// S7: schematic pages (T24), figure templates with parts, recipe presets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxRowsText, d5Starter, drawSchematic, eboxSize, moveShape, newSchematic, newShape, parseBoxRows, resizeShape, schematicAt } from '../src/lib/plotSchematic.js';
import { TEMPLATE_PARTS, applyTemplate, makeTemplate, partsFor, readTemplateFile, templateFile, templateParts, upgradeTemplate } from '../src/lib/plotTemplates.js';
import { PRESET_KIND, buildRecipe, checkPreset, findPresetFile, findPresetSheet, makePreset, presetSheetName, recipeById, resolveSource } from '../src/lib/plotRecipes.js';
import { drawFigure, drawLayout, newFigure, newLayout, newSeries } from '../src/lib/plotCore.js';
import { VectorContext } from '../src/lib/vectorCanvas.js';

const PT = 72 / 2.54;
const measure = { font: '10px Arial', measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
const schem = shapes => ({ ...newFigure(), ...newSchematic(10, 5), canvas: { shapes } });

test('schematic: shapes in cm, drawn at their place, found by a click; drawFigure and layouts draw it', () => {
  const f = schem([newShape('rect', 1, 1), newShape('arrow', 5, 2), newShape('text', 2, 4)]);
  f.canvas.shapes[0].w = 2; f.canvas.shapes[0].h = 1;
  const W = 10 * PT, H = 5 * PT, ctx = new VectorContext(W, H, measure), lay = drawFigure(ctx, f, () => null, W, H, {});
  assert.ok(lay.schematic); const r = lay.regions[0];
  assert.ok(Math.abs(r.x - PT) < 1e-9 && Math.abs(r.w - 2 * PT) < 1e-9 && Math.abs(r.h - PT) < 1e-9, 'rectangle 1 cm in, 2 × 1 cm');
  assert.equal(schematicAt(lay, 2 * PT, 1.5 * PT), 0); assert.equal(schematicAt(lay, 6 * PT, 2 * PT), 1, 'on the arrow'); assert.equal(schematicAt(lay, 9 * PT, 4.8 * PT), -1);
  assert.ok(ctx.toSVG().includes('<text'), 'text drawn as text');
  // in a layout cell half the size, the page scales down and keeps its proportions
  const half = drawFigure(new VectorContext(W / 2, H / 2, measure), f, () => null, W / 2, H / 2, {});
  assert.ok(Math.abs(half.regions[0].w - PT) < 1e-9);
  const page = { ...newFigure(), layout: { ...newLayout(), type: 'row', cells: ['a', 'b'] } }, plot = newFigure(); plot.series = [{ ...newSeries('s', 'A', 'B', 0) }];
  const sheet = { id: 's', columns: [{ name: 'x', values: [1, 2] }, { name: 'y', values: [3, 4] }] };
  const L = drawLayout(new VectorContext(600, 200, measure), page, id => ({ a: f, b: plot })[id], () => sheet, 600, 200, {});
  assert.equal(L.regions.filter(q => q.kind === 'panel').length, 2);
});

test('schematic: move, resize (corner and line ends), energy boxes from text', () => {
  const e = newShape('ellipse', 3, 3), o = JSON.parse(JSON.stringify(e));
  moveShape(e, o, 1, -0.5); assert.deepEqual([e.x, e.y], [4, 2.5]);
  resizeShape(e, o, 'size', 0.5, 0.25); assert.deepEqual([e.w, e.h], [o.w + 1, o.h + 0.5]);
  const a = newShape('arrow', 1, 1), ao = { ...a }; resizeShape(a, ao, 'p2', 1, 1); assert.deepEqual([a.x2, a.y2], [ao.x2 + 1, ao.y2 + 1]); moveShape(a, { ...a }, 1, 0); assert.equal(a.x1, 2);
  const c = newShape('circle', 0, 0); resizeShape(c, { ...c }, 'size', 0.2, 0.5); assert.equal(c.w, 2, 'a circle stays round');
  const rows = parseBoxRows('d_{z²} | ↑↓ | #fff1b8\nd_{xy} | u |\nd_{xz} |  |');
  assert.deepEqual(rows, [{ label: 'd_{z²}', up: true, down: true, fill: '#fff1b8' }, { label: 'd_{xy}', up: true, down: false, fill: '' }, { label: 'd_{xz}', up: false, down: false, fill: '' }]);
  assert.deepEqual(parseBoxRows(boxRowsText(rows)), rows, 'text form round-trips');
  const b = newShape('ebox', 0, 0), s0 = eboxSize(b); resizeShape(b, JSON.parse(JSON.stringify(b)), 'size', s0.w, s0.h); assert.ok(Math.abs(eboxSize(b).h - 2 * s0.h) < 0.05, 'energy boxes scale as a whole');
  // spin arrows are drawn lines (vector-clean), one per electron
  const ctx = new VectorContext(400, 300, measure); drawSchematic(ctx, schem([{ ...b, rows: parseBoxRows('a | ↑↓ |') }]), 400, 300, {});
  assert.equal(ctx.items.filter(it => it.kind === 'path' && it.mode === 'fill' && it.color.hex === '#000000').length, 2, 'two arrow heads');
});

test('T24 recipe: the D5 starter (orbital lobes and two energy-box diagrams) as editable shapes', () => {
  const res = buildRecipe(recipeById('T24'), [{ id: 's', name: 's', columns: [] }], {});
  const S = res.graphs[0].figure.canvas.shapes; assert.equal(S, res.graphs[0].figure.canvas.shapes);
  assert.equal(S.filter(h => h.kind === 'ebox').length, 2); assert.ok(S.filter(h => h.kind === 'ellipse').length >= 6);
  assert.deepEqual(S.find(h => h.kind === 'ebox').rows.map(r => r.label), ['d_{x²−y²}', 'd_{z²}', 'd_{xz}', 'd_{yz}', 'd_{xy}']);
  assert.equal(d5Starter().length, S.length);
});

test('templates: parts chosen when saving; data never kept; parts chosen when applying', () => {
  const f = newFigure(); Object.assign(f, { widthCm: 9, fontSize: 7, colormap: 'Blues', titleLeft: '(a) MLR' });
  Object.assign(f.x, { label: 'Actual', min: 0, max: 2, ticks: 'out' }); f.y.label = 'Predicted';
  f.series = [{ ...newSeries('s1', 'A', 'B', 0), label: 'MLR', color: '#2a78d6', symbol: 'square', size: 5, group: { col: 'C', value: 'x' } }, { ...newSeries('s1', 'A', 'C', 1), label: 'SVR', color: '#eb6834' }];
  f.shapes = [{ kind: 'diag' }]; f.texts = [{ text: 'note', x: 0.1, y: 0.1 }];
  assert.deepEqual(partsFor(f), ['page', 'fonts', 'axes', 'axisTitles', 'plots', 'maps', 'legend', 'titles', 'texts', 'shapes', 'palette', 'catColours']);
  const project = { palettes: { model: 'MLR=#000000' }, palUse: { model: true } };
  const t = makeTemplate(f, { name: 'P', project }), json = JSON.stringify(t);
  assert.ok(!json.includes('"sheet"') && !json.includes('"group"') && !json.includes('"y":"B"'), 'no data references');
  assert.equal(t.parts.axes.x.min, 0); assert.equal(t.parts.axes.x.label, undefined, 'axis titles are their own part'); assert.equal(t.parts.axisTitles.x.label, 'Actual');
  assert.deepEqual(t.parts.plots.series.map(q => q.name), ['MLR', 'SVR']); assert.equal(t.parts.catColours.palettes.model, 'MLR=#000000');
  // saving only some parts
  assert.deepEqual(templateParts(makeTemplate(f, { parts: ['page', 'axes'] })), ['page', 'axes']);
  // applying only the parts asked for; titles and data stay
  const g = newFigure(); g.x.label = 'Mine'; g.series = [{ ...newSeries('s2', 'A', 'B', 0), label: 'SVR' }, { ...newSeries('s2', 'A', 'C', 1), label: 'MLR' }];
  applyTemplate(g, t, { parts: ['page', 'axes', 'plots'] });
  assert.equal(g.widthCm, 9); assert.equal(g.fontSize, 8, 'fonts not asked for'); assert.equal(g.x.min, 0); assert.equal(g.x.label, 'Mine'); assert.equal(g.colormap, undefined);
  assert.deepEqual(g.series.map(s => [s.sheet, s.y, s.label, s.color]), [['s2', 'B', 'SVR', '#2a78d6'], ['s2', 'C', 'MLR', '#eb6834']], 'in order: data and names kept');
  // by name: the style saved for "MLR" goes to the plot called MLR
  const h = newFigure(); h.series = [{ ...newSeries('s2', 'A', 'B', 0), label: 'SVR' }, { ...newSeries('s2', 'A', 'C', 1), label: 'MLR' }, { ...newSeries('s2', 'A', 'D', 2), label: 'other', color: '#123456' }];
  applyTemplate(h, t, { parts: ['plots'], match: 'name' }); assert.deepEqual(h.series.map(s => s.color), ['#eb6834', '#2a78d6', '#123456']); assert.equal(h.series[1].symbol, 'square');
  const p2 = {}; applyTemplate(newFigure(), t, { parts: ['catColours'], project: p2 }); assert.equal(p2.palettes.model, 'MLR=#000000');
  // a metrics box follows the data of the graph it is applied to (never the template's own sheet)
  const m = newFigure(); m.series = [{ ...newSeries('src', 'A', 'B', 0), group: { col: 'D', value: 'train' } }]; m.texts = [{ text: '', x: 0, y: 0, template: 'R²={R2:.3f}', metrics: { sheet: 'src', act: 'A', pred: 'B', by: 'D', tol: 0.2 } }, { text: 'plain', x: 0.5, y: 0.5 }];
  const tm = makeTemplate(m), dst = newFigure(); dst.series = [{ ...newSeries('other', 'C', 'E', 0), group: { col: 'F', value: 'test' } }];
  applyTemplate(dst, tm, { parts: ['texts'] }); assert.deepEqual(dst.texts[0].metrics, { sheet: 'other', act: 'C', pred: 'E', by: 'F', tol: 0.2 }); assert.equal(dst.texts[1].text, 'plain');
  const empty = newFigure(); applyTemplate(empty, tm, { parts: ['texts'] }); assert.deepEqual(empty.texts.map(q => q.text), ['plain'], 'no metrics box on a graph without plots');
});

test('templates: layout pages keep grid settings and their panels’ looks; old templates and files', () => {
  const a = newFigure(), b = newFigure(); a.fontSize = 6; b.fontSize = 7;
  const page = { ...newFigure(), layout: { ...newLayout(), type: 'grid', rows: 2, wr: '1, 2', cells: ['a', 'b'] } }, figs = { a, b };
  const t = makeTemplate(page, { getFigure: id => figs[id] });
  assert.deepEqual(Object.keys(t.parts.layout), ['settings', 'panels']); assert.equal(t.parts.layout.settings.cells, undefined); assert.equal(t.parts.layout.panels[1].parts.fonts.fontSize, 7);
  const c = newFigure(), d = newFigure(), other = { ...newFigure(), layout: { ...newLayout(), cells: ['c', 'd'] } }, f2 = { c, d };
  applyTemplate(other, t, { getFigure: id => f2[id] });
  assert.equal(other.layout.wr, '1, 2'); assert.deepEqual(other.layout.cells, ['c', 'd']); assert.deepEqual([c.fontSize, d.fontSize], [6, 7]);
  // templates saved before parts existed still apply
  const old = { look: { ...newFigure(), widthCm: 12, series: undefined, texts: undefined }, series: [{ color: '#ff0000', type: 'scatter' }], texts: [] };
  const up = upgradeTemplate(old); assert.equal(up.v, 2); assert.equal(up.parts.page.widthCm, 12);
  const q = newFigure(); q.series = [{ ...newSeries('s', 'A', 'B', 0) }]; applyTemplate(q, old); assert.equal(q.series[0].color, '#ff0000');
  // a template file round-trips; anything else gives a readable error
  assert.equal(readTemplateFile(JSON.parse(JSON.stringify(templateFile('ACS', t)))).template.parts.layout.settings.rows, 2);
  assert.throws(() => readTemplateFile({ hello: 1 }), /not a figure template/);
  assert.ok(TEMPLATE_PARTS.every(p => p.key && p.label));
});

test('presets: save, check, switch experiment, find the sheet or the file in a data folder', () => {
  const sheet = { id: 's1', name: 'F03_parity_train_test', columns: [{ name: 'actual', values: [1, 2, 3] }, { name: 'pred_MLR', values: [1.1, 2.1, 2.9] }, { name: 'set', text: true, values: ['train', 'test', 'train'] }] };
  const res = buildRecipe(recipeById('T01'), [sheet], { actual: 'actual', preds: ['pred_MLR'], set: 'set' }, { tol: 0.1 });
  assert.equal(res.spec.id, 'T01'); assert.ok(res.graphs.every(g => g.recipeSpec === res.spec)); assert.deepEqual(res.spec.sheets, [{ id: 's1', name: 'F03_parity_train_test' }]);
  const p = makePreset(res.spec, { experiment: '1_overpotential_7feat' });
  assert.equal(p.kind, PRESET_KIND); assert.deepEqual(p.data, [{ sheet: 'F03_parity_train_test', source: '{experiment}/F03_parity_train_test.csv' }]); assert.deepEqual(p.params, { tol: 0.1 });
  assert.deepEqual(checkPreset(JSON.parse(JSON.stringify(p))), []);
  assert.match(checkPreset({ ...p, recipe: 'T99' }).join(), /Unknown recipe/); assert.match(checkPreset({ ...p, map: { actual: 'actual' } }).join(), /predictions/); assert.match(checkPreset({ ...p, data: [] }).join(), /needs 1 data file/);
  assert.deepEqual(checkPreset('x'), ['This file is not a recipe preset.']);
  // switching the experiment
  const v2 = { experiment: '2_HER_7feat' };
  assert.equal(resolveSource(p.data[0].source, v2), '2_HER_7feat/F03_parity_train_test.csv'); assert.equal(presetSheetName(p.data[0].source, v2), '2_HER_7feat · F03_parity_train_test');
  assert.equal(findPresetSheet([sheet], p.data[0], p.variables, p.variables), sheet, 'the sheet it was saved from');
  assert.equal(findPresetSheet([sheet], p.data[0], v2, p.variables), null, 'another experiment needs its own file');
  const her = { id: 'h', name: '2_HER_7feat · F03_parity_train_test', columns: [] }; assert.equal(findPresetSheet([sheet, her], p.data[0], v2, p.variables), her);
  const files = [{ name: 'F03_parity_train_test.csv', webkitRelativePath: 'data/1_overpotential_7feat/F03_parity_train_test.csv' }, { name: 'F03_parity_train_test.csv', webkitRelativePath: 'data/2_HER_7feat/F03_parity_train_test.csv' }];
  assert.equal(findPresetFile(files, '2_HER_7feat/F03_parity_train_test.csv'), files[1]); assert.equal(findPresetFile(files, '5_N2H/F03_parity_train_test.csv'), null);
});
