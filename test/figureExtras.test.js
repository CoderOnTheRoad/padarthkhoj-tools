// Figure Maker P1–P5: linked graphs (source data, fonts, text sizes), vector PDF of SVG graphs, colour vision,
// diagrams from numbers, Brillouin zone, live structures, tables, free space, same size, caption, panel pages, set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDoc, newObject, addAsset, newImage } from '../src/lib/figureModel.js';
import { drawDoc, tableCells, tableLayout } from '../src/lib/figureDraw.js';
import { VectorContext } from '../src/lib/vectorCanvas.js';
import { sourceDataFiles, svgToDataUrl, svgFromDataUrl, setSvgFont, svgTextStyle, graphTextPt } from '../src/lib/figureLinks.js';
import { replaySvg, parsePath, svgBox } from '../src/lib/svgReplay.js';
import { CVD, simulate, confusablePairs, deltaE } from '../src/lib/figureColour.js';
import { checkFigure, figureColours } from '../src/lib/figureExport.js';
import * as D from '../src/lib/figureDiagrams.js';
import { reciprocal } from '../src/lib/bandPath.js';
import { projectStruct, findBonds, structScale, boxAtScale, axisView, turn, structureFromText } from '../src/lib/figureStructure.js';
import { freeSpot, matchSize, combinedCaption, panelDoc, setLabels } from '../src/lib/figureTools.js';
import { addToInbox } from '../src/lib/figureHandoff.js';

const measure = o => ({ w: String(o.text ?? '').length * (Number(o.size) || 9) * 0.02, h: (Number(o.size) || 9) * 0.035 });
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="300pt" height="200pt" viewBox="0 0 400 300"><g font-family="Arial" font-size="12"><path d="M10 10 L100 100 A20 20 0 0 1 140 100 Z" stroke="#d62728" fill="none"/><text x="20" y="40">E</text><text x="40" y="60" font-size="16">F</text></g><line x1="0" y1="0" x2="50" y2="0" stroke="#2ca02c"/></svg>';
const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);

// ── P1 linked graphs ────────────────────────────────────────────────────────
test('source data: one file per linked graph and diagram, named by panel letter, de-duplicated', () => {
  const d = newDoc('double');
  const p1 = newObject('panel', { x: 0, y: 0, w: 8, h: 6 }), p2 = newObject('panel', { x: 9, y: 0, w: 8, h: 6 }); d.objects.push(p1, p2);
  const a = addAsset(d, { name: 'g', mime: 'image/svg+xml', data: svgToDataUrl(SVG), w: 400, h: 300 });
  const g1 = newImage(d, a, { x: 1, y: 1, w: 6, h: 4 }, 'fit'); g1.link = { tool: 'dos', key: 'dos', label: 'DOS Plotter', data: [{ name: 'plotted.csv', text: 'E,DOS\n0,1\n' }, { name: 'plotted.csv', text: 'x\n' }] };
  const dg = D.catalyticCycle([{ label: 'A', value: 1 }, { label: 'B', value: -1 }], { cx: 13, cy: 3, r: 2 }); dg.objects[0].data = dg.data;
  const bare = newImage(d, a, { x: 1, y: 7, w: 2, h: 2 }, 'fit'); bare.link = { tool: 'xrd', label: 'XRD', data: [] };
  d.objects.push(g1, dg.objects[0], bare);
  const { files, missing, readme } = sourceDataFiles(d, measure);
  assert.deepEqual(files.map(f => f.path), ['a_plotted.csv', 'a_plotted_2.csv', 'b_catalytic_cycle.csv']);
  assert.equal(files[0].text, 'E,DOS\n0,1\n');
  assert.equal(missing.length, 1);
  assert.match(readme, /\(a\)\ta_plotted\.csv/);
});
test('SVG graph fonts and text sizes: font rewritten, sizes in pt at the shown size', () => {
  assert.equal(svgFromDataUrl(svgToDataUrl(SVG)), SVG);
  const t = setSvgFont(SVG, 'Times New Roman'), st = svgTextStyle(t);
  assert.deepEqual([...st.families], ['Times New Roman']);
  // viewBox 400 wide shown 10.583 cm (300 pt): 12 user units = 9 pt; at half width 4.5 pt
  const trueW = 300 / 72 * 2.54, pts = graphTextPt(SVG, trueW, trueW);
  assert.deepEqual([...new Set(pts)].sort((x, y) => x - y), [9, 12]);
  assert.deepEqual([...new Set(graphTextPt(SVG, trueW, trueW / 2))].sort((x, y) => x - y), [4.5, 6]);
});
test('SVG replay: vector PDF keeps graphs as paths and text (no raster image)', async () => {
  const d = newDoc('single'), a = addAsset(d, { name: 'g', mime: 'image/svg+xml', data: svgToDataUrl(SVG), w: 400, h: 300 });
  const o = newImage(d, a, { x: 0.5, y: 0.5, w: 6, h: 4.5 }, 'fit'); d.objects.push(o);
  const sub = new VectorContext(400, 300); assert.equal(replaySvg(sub, SVG), true);
  assert.deepEqual(sub.items.filter(i => i.kind === 'text').map(i => i.text), ['E', 'F']);
  assert.ok(sub.items.filter(i => i.kind === 'path').length >= 2);
  assert.deepEqual(svgBox(SVG), [0, 0, 400, 300]);
  assert.equal(parsePath('M0 0 A10 10 0 0 1 20 0').filter(c => c[0] === 'C').length >= 1, true);
  assert.equal(replaySvg(new VectorContext(10, 10), '<svg viewBox="0 0 10 10"><image href="x.png"/></svg>'), false);
  const img = { width: 400, height: 300, vectorData: svgToDataUrl(SVG) };
  const k = 72 / 2.54, vc = new VectorContext(d.page.w * k, d.page.h * k);
  drawDoc(vc, d, { k, measure, images: () => img });
  const pdf = new TextDecoder('latin1').decode(await vc.toPDF({ widthPt: d.page.w * k, heightPt: d.page.h * k }));
  assert.ok(!/\/Subtype\s*\/Image/.test(pdf), 'no picture in the PDF');
  assert.deepEqual(vc.items.filter(i => i.kind === 'text').map(i => i.text), ['E', 'F']);
  assert.ok(!vc.items.some(i => i.kind === 'image'));
});

// ── P4 colour vision ───────────────────────────────────────────────────────
test('colour-vision simulation = Machado 2009 matrices in linear RGB; red/green pairs flagged', () => {
  const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), srgb = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  for (const [type, M] of Object.entries(CVD)) {
    const want = M.map(r => Math.round(Math.min(1, Math.max(0, srgb(Math.min(1, Math.max(0, r[0] * lin(1) + r[1] * lin(0x80 / 255) + r[2] * lin(0)))))) * 255));
    const got = simulate('#ff8000', type).slice(1).match(/../g).map(h => parseInt(h, 16));
    got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= 1, `${type} channel ${i}`));
    // rows of each matrix sum to ~1: white stays white
    assert.ok(deltaE(simulate('#ffffff', type), '#ffffff') < 2, type);
  }
  assert.equal(simulate('#808080', 'grey'), '#808080');
  const pairs = confusablePairs(['#d62728', '#2ca02c', '#1f77b4']);
  assert.ok(pairs.some(p => [p.a, p.b].sort().join() === ['#2ca02c', '#d62728'].sort().join() && p.type !== 'tritanopia'));
  assert.ok(!pairs.some(p => p.a === '#1f77b4' && p.b === '#d62728'));
});
test('export check names red/green colour pairs, also inside SVG graphs', () => {
  const d = newDoc('single'), a = addAsset(d, { name: 'g', mime: 'image/svg+xml', data: svgToDataUrl(SVG), w: 400, h: 300 });
  d.objects.push(newImage(d, a, { x: 0.5, y: 0.5, w: 6, h: 4.5 }, 'fit'));
  assert.deepEqual(figureColours(d).sort(), ['#2ca02c', '#d62728']);
  const c = checkFigure(d, 'none', measure).find(x => x.id === 'cvd'); assert.equal(c.level, 'warn');
  const ok = newDoc('single'); ok.objects.push(newObject('rect', { stroke: '#1f77b4' }), newObject('rect', { stroke: '#ff7f0e' }));
  assert.equal(checkFigure(ok, 'none', measure).find(x => x.id === 'cvd').level, 'ok');
});

// ── P2 diagrams ────────────────────────────────────────────────────────────
test('band alignment: NHE ↔ vacuum, water levels with pH, alignment type, source data', () => {
  assert.equal(D.vacToNhe(-4.44), 0); assert.equal(D.nheToVac(1.23), -5.67);
  const w = D.waterLevels(7); assert.ok(Math.abs(w.h2 - (-4.44 + 0.0591 * 7)) < 1e-9); assert.ok(Math.abs(w.o2 - w.h2 + 1.229) < 1e-9);
  assert.equal(D.alignmentType({ vbm: -7, cbm: -3 }, { vbm: -6, cbm: -4 }), 'I');
  assert.equal(D.alignmentType({ vbm: -7.25, cbm: -4.05 }, { vbm: -6.1, cbm: -3.4 }), 'II');
  assert.equal(D.alignmentType({ vbm: -6, cbm: -5 }, { vbm: -4.8, cbm: -3 }), 'III');
  const r = D.bandAlignment([{ name: 'X', vbm: 2.8, cbm: -0.4 }], { input: 'nhe', pH: 0 });
  assert.ok(Math.abs(r.info.mats[0].vbm - (-7.24)) < 1e-9 && Math.abs(r.info.mats[0].cbm - (-4.04)) < 1e-9);
  assert.match(r.data[0].text, /^material,VBM_eV_vs_vacuum/);
  assert.equal(r.objects[0].type, 'group');
});
test('crystal field: unpaired electrons, spin-only moment and CFSE match textbook values', () => {
  const C = (g, n, s) => D.fillD(g, n, s);
  assert.equal(C('octahedral', 6, 'low').unpaired, 0); assert.equal(C('octahedral', 6, 'low').cfse, -2.4);
  assert.equal(C('octahedral', 6, 'high').unpaired, 4); assert.equal(C('octahedral', 6, 'high').cfse, -0.4);
  assert.equal(C('octahedral', 5, 'high').cfse, 0); assert.equal(C('octahedral', 3, 'high').cfse, -1.2);
  assert.equal(C('octahedral', 8, 'low').unpaired, 2);
  assert.ok(Math.abs(C('octahedral', 5, 'high').muSpinOnly - Math.sqrt(35)) < 1e-12);
  assert.equal(C('tetrahedral', 7, 'high').unpaired, 3);
  assert.equal(C('square-planar', 8, 'low').unpaired, 0);
  for (const g of Object.keys(D.CF_GEOMETRIES)) assert.equal(D.fillD(g, 10).levels.reduce((t, l) => t + l.occ.reduce((a, b) => a + b, 0), 0), 10, g);
});
test('diatomic MOs: bond orders and unpaired electrons of B₂…F₂ and O₂ ions', () => {
  const want = { B: [1, 2], C: [2, 0], N: [3, 0], O: [2, 2], F: [1, 0], Ne: [0, 0] };
  for (const [el, [bo, up]] of Object.entries(want)) { const r = D.diatomicMO(el); assert.equal(r.bondOrder, bo, el); assert.equal(r.unpaired, up, el); }
  assert.equal(D.diatomicMO('O', 1).bondOrder, 2.5); assert.equal(D.diatomicMO('O', -1).bondOrder, 1.5); assert.equal(D.diatomicMO('O', -2).unpaired, 0);
  assert.equal(D.diatomicMO('N', 1).bondOrder, 2.5);
});
test('catalytic cycle and periodic heatmap: data and colour scale', () => {
  const c = D.catalyticCycle([{ label: '*', value: 0.5 }, { label: '*OH', value: -0.2 }, { label: '*O', value: 1.1 }]);
  assert.ok(Math.abs(c.info.sum - 1.4) < 1e-12); assert.equal(c.info.largest, 1.1);
  assert.throws(() => D.catalyticCycle([{ label: 'A' }]));
  const { values, unknown } = D.parseElementValues('Fe, 1.2\nCo 0.5\nXx,3\nNi\t-0.4\n# comment');
  assert.deepEqual(values, { Fe: 1.2, Co: 0.5, Ni: -0.4 }); assert.deepEqual(unknown, ['Xx']);
  const h = D.periodicHeatmap(values, { subset: '3d', cmap: 'viridis' }); assert.equal(h.info.shown, 10);
  assert.equal(D.cmapColour('viridis', 0), '#440154'); assert.equal(D.cmapColour('viridis', 1), '#fde725');
  const fe = h.objects[0].children.find(o => o.type === 'rect' && o.fill === '#fde725'); assert.ok(fe, 'max value gets the top colour');
  assert.equal(D.periodicHeatmap({ Fe: 1 }, { subset: 'all' }).info.shown, 90);
  assert.equal(Object.keys(D.PT_POS).length, 118);
});
test('Brillouin zone: volume = reciprocal-cell volume; fcc 14 faces, bcc 12, hexagonal 8', () => {
  const a = 3.6, cells = { fcc: [[[0, a / 2, a / 2], [a / 2, 0, a / 2], [a / 2, a / 2, 0]], 14], bcc: [[[-a / 2, a / 2, a / 2], [a / 2, -a / 2, a / 2], [a / 2, a / 2, -a / 2]], 12], hex: [[[3, 0, 0], [-1.5, 1.5 * Math.sqrt(3), 0], [0, 0, 5]], 8], sc: [[[a, 0, 0], [0, a, 0], [0, 0, a]], 6] };
  for (const [name, [A, nf]] of Object.entries(cells)) {
    const z = D.brillouinZone(A); assert.equal(z.faces.length, nf, name);
    assert.ok(Math.abs(D.polyVolume(z.faces) - Math.abs(det3(reciprocal(A)))) < 1e-6, name);
  }
  const r = D.bzDiagram(cells.fcc[0]); assert.match(r.info.path.pathText, /Γ–X–W–K–Γ–L/);
  assert.match(r.data[0].text, /^label,k1_frac/);
});

// ── P3 structures ──────────────────────────────────────────────────────────
const NACL = 'data_x\n_cell_length_a 5.64\n_cell_length_b 5.64\n_cell_length_c 5.64\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\n_symmetry_space_group_name_H-M \'P 1\'\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nNa1 Na 0 0 0\nCl1 Cl 0.5 0 0\nNa2 Na 0.5 0.5 0\nCl2 Cl 0 0.5 0\n';
test('live structure: read, bonds, projection, axis views, turning, scale and same-scale boxes', () => {
  const st = structureFromText('nacl.cif', NACL); assert.equal(st.atoms.length, 4); assert.ok(st.mat);
  const water = { mat: null, atoms: [{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.96, y: 0, z: 0 }, { el: 'H', x: -0.24, y: 0.93, z: 0 }] };
  assert.deepEqual(findBonds(water).map(b => b.join('-')).sort(), ['0-1', '0-2']);   // no H–H bond
  const o = newObject('struct', { structure: st, view: axisView(st.mat, 'c'), w: 4, h: 4 });
  const p = projectStruct(o); assert.equal(p.atoms.length, 4); assert.equal(p.edges.length, 12);
  assert.ok(Math.abs(p.w - p.h) < 1e-6, 'square cell seen down c');
  const V = turn(o.view, 'x', 90); assert.ok(Math.abs(det3(V) - 1) < 1e-9);
  const back = turn(V, 'x', -90); back.forEach((r, i) => r.forEach((v, j) => assert.ok(Math.abs(v - o.view[i][j]) < 1e-9)));
  const s = structScale(o), B = boxAtScale(o, s); assert.ok(Math.abs(B.w - o.w) < 0.01 && Math.abs(B.h - o.h) < 0.01);
  const half = boxAtScale(o, s / 2); assert.ok(Math.abs(half.w - o.w / 2) < 0.01);
});
test('a structure sent from a 3D viewer passes the hand-off and draws as vector paths', async () => {
  const st = structureFromText('nacl.cif', NACL);
  const list = addToInbox([], { name: 'NaCl', structure: st, orientation: { dir: [0, 0, -1], up: [0, 1, 0] } }); assert.equal(list.length, 1);
  const d = newDoc('single'), o = newObject('struct', { structure: st, x: 1, y: 1, w: 4, h: 4, view: axisView(st.mat, 'a') });
  const t = newObject('table', { x: 1, y: 5.2, w: 6, h: 1.2 }); const sci = newObject('rect'); void sci;
  d.objects.push(o, t);
  const k = 72 / 2.54, vc = new VectorContext(d.page.w * k, d.page.h * k); drawDoc(vc, d, { k, measure });
  assert.ok(vc.items.filter(i => i.kind === 'path').length > 12);
  assert.ok(vc.items.filter(i => i.kind === 'text').some(i => /Material/.test(i.text)));
  const pdf = await vc.toPDF({ widthPt: d.page.w * k, heightPt: d.page.h * k }); assert.ok(pdf.length > 500);
});

// ── P5 editing ─────────────────────────────────────────────────────────────
test('tables: cells from CSV / tabs / pipes, quoted commas, columns fill the width', () => {
  assert.deepEqual(tableCells('a,b\n"1,5",2'), [['a', 'b'], ['1,5', '2']]);
  assert.deepEqual(tableCells('a\tb\tc\n1\t2'), [['a', 'b', 'c'], ['1', '2', '']]);
  assert.deepEqual(tableCells('a | b\n\n1 | 2'), [['a', 'b'], ['1', '2']]);
  const o = newObject('table', { w: 6, h: 2 }), L = tableLayout(o, measure);
  assert.ok(Math.abs(L.cols.reduce((x, y) => x + y, 0) - 6) < 1e-9); assert.equal(L.rows.length, 3);
});
test('free space: new items avoid what is on the page; null when nothing fits', () => {
  const d = newDoc('single'); d.page.w = 10; d.page.h = 6;
  d.objects.push(newObject('rect', { x: 0, y: 0, w: 6, h: 6 }));
  const at = freeSpot(d, 3, 3, { measure }); assert.ok(at && at[0] >= 6, 'right of the box');
  assert.equal(freeSpot(d, 5, 5, { measure }), null);
  const two = freeSpot(d, 3, 2, { measure, taken: [{ x: at[0], y: at[1], w: 3, h: 3 }] }); assert.ok(two[1] >= at[1] + 3 - 1e-9);
});
test('same width / height / size; pictures keep their shape', () => {
  const ref = newObject('rect', { x: 0, y: 0, w: 4, h: 2 }), r = newObject('rect', { x: 5, y: 5, w: 1, h: 1 });
  const d = newDoc('single'), a = addAsset(d, { name: 'p', mime: 'image/png', data: 'data:image/png;base64,AA', w: 200, h: 100 }), img = newImage(d, a, { x: 1, y: 1, w: 2, h: 1 }, 'fit');
  matchSize([ref, r, img], ref, 'w', measure);
  assert.equal(r.w, 4); assert.equal(r.h, 1); assert.equal(img.w, 4); assert.equal(img.h, 2);
  matchSize([ref, r], ref, 'both', measure); assert.equal(r.w, 4); assert.equal(r.h, 2); assert.equal(r.x, 5);
});
test('combined caption, one panel as a page, figure-set labels', () => {
  const d = newDoc('double'); d.letters.style = '(a)';
  const p1 = newObject('panel', { x: 0, y: 0, w: 8, h: 6, caption: 'DOS of Fe–N₄' }), p2 = newObject('panel', { x: 9, y: 0, w: 8, h: 6, caption: 'Free-energy diagram.' }), p3 = newObject('panel', { x: 0, y: 7, w: 8, h: 4 });
  d.objects.push(p1, p2, p3, newObject('rect', { x: 9.5, y: 1, w: 2, h: 2 }));
  assert.equal(combinedCaption(d, { title: 'Oxygen evolution on Fe–N–C' }), 'Oxygen evolution on Fe–N–C. (a) DOS of Fe–N₄; (b) Free-energy diagram.');
  const pd = panelDoc(d, p2); assert.equal(pd.page.w, 8); const r = pd.objects.find(o => o.type === 'rect'); assert.equal(r.x, 0.5);
  assert.equal(d.objects[3].x, 9.5, 'original untouched');
  assert.deepEqual(setLabels([{}, { supp: true }, {}, { supp: true }]), ['Figure 1', 'Figure S1', 'Figure 2', 'Figure S2']);
});
test('text in flipped building blocks reads normally (not mirrored)', () => {
  for (const [fx, fy] of [[true, false], [false, true], [true, true]]) {
    const d = newDoc('single'), o = newObject('sci', { kind: 'energy-axis', x: 1, y: 1, w: 0.6, h: 4 }); o.params = { label: 'E', size: 9 }; o.flipX = fx; o.flipY = fy;
    d.objects.push(o); const vc = new VectorContext(400, 300); drawDoc(vc, d, { k: 37.8, measure });
    const T = vc.items.filter(i => i.kind === 'text'); assert.ok(T.length >= 1);
    for (const t of T) assert.ok(Math.abs(t.angle) < 1e-9, `upright text (flip ${fx},${fy})`);
  }
});
