// Figure Maker F6: journal checks, templates and vector export of graphs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOURNALS, checkFigure, templateOf, journalPages, pagePixels } from '../src/lib/figureExport.js';
import { newDoc, newObject, addAsset, newImage, serialiseDoc, parseDoc } from '../src/lib/figureModel.js';
import { drawDoc } from '../src/lib/figureDraw.js';
import { VectorContext } from '../src/lib/vectorCanvas.js';

const measure = o => ({ w: String(o.text ?? '').length * (Number(o.size) || 9) * 0.02, h: (Number(o.size) || 9) * 0.035 });
const find = (C, id) => C.find(c => c.id === id);

test('every journal preset has widths, text and line minimums and a guide link', () => {
  for (const [id, j] of Object.entries(JOURNALS)) {
    assert.ok(j.text[0] > 0 && j.line[0] > 0 && j.dpi >= 300, id);
    if (id !== 'none') { assert.ok(Object.keys(j.widths).length >= 2, id); assert.match(j.source, /^https:\/\//, id); }
  }
  assert.equal(JOURNALS.nature.widths.single, 8.9); assert.equal(JOURNALS.nature.widths.double, 18.3);
  assert.equal(JOURNALS.rsc.widths.double, 17.1);
  assert.ok(journalPages().some(p => p.id === 'nature:single' && p.w === 8.9));
});

test('checks: width, text, lines, picture resolution, shrunk graphs, outside the page, fonts', () => {
  const d = newDoc('double');                                     // 17.8 × 12 cm
  d.objects.push(newObject('text', { x: 1, y: 1, text: 'tiny', size: 4 }), newObject('text', { x: 1, y: 2, text: 'big', size: 12 }));
  const ln = newObject('line', { points: [[1, 5], [4, 5]] }); ln.width = 0.1; d.objects.push(ln);
  const photo = addAsset(d, { name: 'sem', mime: 'image/png', data: 'data:p', w: 600, h: 400 });
  d.objects.push(newImage(d, photo, { x: 2, y: 6, w: 8, h: 6 }));             // 600 px over 8 cm ≈ 190 dpi
  const graph = addAsset(d, { name: 'xrd', mime: 'image/svg+xml', data: 'data:s', w: 2000, h: 1000 });
  const g = newImage(d, graph, { x: 10, y: 6, w: 8, h: 4 }); g.trueW = 16; d.objects.push(g);   // shown at 50 %
  d.objects.push(newObject('rect', { x: 16, y: 1, w: 4, h: 2 }));           // past the right edge
  d.font = 'Comic Sans MS';
  const C = checkFigure(d, 'nature', measure);
  assert.equal(find(C, 'width').level, 'warn'); assert.equal(find(C, 'width').fix.value, 18.3);
  assert.equal(find(C, 'text').level, 'warn'); assert.match(find(C, 'text').text, /smallest 4 pt/);
  assert.equal(find(C, 'text-big').level, 'info');
  assert.equal(find(C, 'lines').level, 'warn'); assert.deepEqual(find(C, 'lines').ids, [ln.id]);
  assert.equal(find(C, 'dpi').level, 'warn'); assert.match(find(C, 'dpi').text, /19\d dpi/);
  assert.match(find(C, 'scaled').text, /50 %/);
  assert.equal(find(C, 'outside').level, 'warn');
  assert.equal(find(C, 'fonts').level, 'warn');
  // a clean single-column figure passes
  const ok = newDoc('single'); ok.page.w = 8.9; ok.page.h = 7; ok.objects.push(newObject('text', { x: 1, y: 1, text: 'a', size: 6 }));
  const C2 = checkFigure(ok, 'nature', measure);
  assert.deepEqual(C2.filter(c => c.level !== 'ok').map(c => c.id), []);
});

test('templates keep layout and drawings but no pictures, and reopen', () => {
  const d = newDoc('double');
  const a = addAsset(d, { name: 'p', mime: 'image/png', data: 'data:p', w: 10, h: 10 });
  d.objects.push(newObject('panel', { x: 0, y: 0, w: 8, h: 6 }), newObject('text', { text: 'title' }), newImage(d, a, { x: 0, y: 0, w: 4, h: 4 }));
  const t = templateOf(d);
  assert.deepEqual(t.assets, {}); assert.deepEqual(t.objects.map(o => o.type), ['panel', 'text']);
  assert.equal(parseDoc(serialiseDoc(t)).objects.length, 2);
  assert.deepEqual(pagePixels(d, 600), { w: Math.round(17.8 / 2.54 * 600), h: Math.round(12 / 2.54 * 600) });
});

test('a graph (SVG picture) stays vector in SVG export; photos are embedded as pixels', () => {
  const d = newDoc('single');
  const id = addAsset(d, { name: 'g', mime: 'image/svg+xml', data: 'data:image/svg+xml;base64,PHN2Zy8+', w: 200, h: 100 });
  d.objects.push(newImage(d, id, { x: 0, y: 0, w: 8, h: 4 }));
  const img = { width: 200, height: 100, naturalWidth: 200, naturalHeight: 100 };
  const k = 72 / 2.54, vc = new VectorContext(d.page.w * k, d.page.h * k);
  drawDoc(vc, d, { k, measure, images: () => img });
  const svg = vc.toSVG();
  assert.match(svg, /href="data:image\/svg\+xml;base64,PHN2Zy8\+"/);
});
