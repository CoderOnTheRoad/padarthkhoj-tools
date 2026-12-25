// Figure Maker building blocks (F4): small pieces that draw as vectors, snap points, search; D5 left the Data Plotter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHAPES, SHAPE_CATS, EXAMPLES, shapeById, findShapes, newScience, drawScience, shapeAnchors } from '../src/lib/figureShapes.js';
import { newDoc, parseDoc, serialiseDoc, CM_PER_PT } from '../src/lib/figureModel.js';
import { drawDoc, textMeasurer } from '../src/lib/figureDraw.js';
import { VectorContext } from '../src/lib/vectorCanvas.js';
import { recipeById, allRecipes } from '../src/lib/plotRecipes.js';

const measure = { font: '10px Arial', save() {}, restore() {}, measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

test('the library is building blocks: unique ids, every category filled, defaults for every setting', () => {
  assert.ok(SHAPES.length >= 200, `only ${SHAPES.length} pieces`);
  assert.equal(new Set(SHAPES.map(s => s.id)).size, SHAPES.length);
  for (const s of SHAPES) {
    assert.ok(SHAPE_CATS[s.cat], s.id); assert.ok(s.w > 0 && s.h > 0, s.id); assert.equal(typeof s.draw, 'function', s.id);
    for (const [key] of s.schema) assert.ok(key in s.params, `${s.id}.${key} has no default`);
  }
  Object.keys(SHAPE_CATS).forEach(c => assert.ok(SHAPES.filter(s => s.cat === c).length >= 8, c));
  assert.equal(EXAMPLES.length, 0);                                // no ready-made pictures any more
  ['lobe', 'level', 'spin-up', 'orbital-box', 'well-wall', 'band', 'r-curly', 'bond', 'beaker', 'callout'].forEach(id => assert.ok(shapeById(id), id));
});

test('every piece draws as vectors, also turned, flipped and with odd settings', () => {
  const k = 1 / CM_PER_PT;
  for (const s of SHAPES) {
    const odd = Object.fromEntries(Object.entries(s.params).map(([key, v]) => [key, typeof v === 'number' ? (key === 'n' ? 1 : 0) : typeof v === 'boolean' ? !v : v]));
    for (const params of [{}, odd]) {
      const V = new VectorContext(400, 300, measure), o = { kind: s.id, x: 1, y: 1, w: s.w, h: s.h, rot: 30, flipX: true, params, stroke: '#111111', width: 1 };
      assert.doesNotThrow(() => drawScience(V, o, k, (x, y) => [x * k, y * k]), s.id);
      if (!Object.keys(params).length) assert.ok(V.items.length > 0, `${s.id} drew nothing`);
    }
  }
});

test('snap points follow position, turning and flips', () => {
  const lv = newScience('level', 2, 3); lv.w = 2; lv.h = 0.5;                 // ends at x = 2 and 4, y = 3.25
  const A = shapeAnchors(lv); near(A[0][0], 2); near(A[0][1], 3.25); near(A[2][0], 4);
  lv.rot = 90; const B = shapeAnchors(lv); near(B[0][0], 3); near(B[0][1], 2.25); near(B[2][1], 4.25);
  const lobe = newScience('lobe', 0, 0); lobe.flipX = true; const L = shapeAnchors(lobe); near(L[1][0], 0);   // the tip moves to the other side
  const row = newScience('box-row', 0, 0, { n: 5 }); assert.equal(shapeAnchors(row).length, 7);
});

test('search, and the dashed connector is a real two-point line', () => {
  assert.ok(findShapes('spin').some(s => s.id === 'spin-up'));
  assert.ok(findShapes('', 'lab').every(s => s.cat === 'lab'));
  assert.equal(findShapes('zzzz').length, 0);
  const c = newScience('connector', 1, 1); assert.equal(c.type, 'line'); assert.equal(c.dash, 'dash'); assert.equal(c.points.length, 2);
  assert.throws(() => newScience('nope'), /Unknown shape/);
});

test('pieces save, reopen and export with the page; T24 stays hidden in the Data Plotter', () => {
  const d = newDoc('single'); d.objects.push(newScience('level', 1, 1, { label: 'd_{z^{2}}' }), newScience('spin-pair', 1.5, 0.9));
  const back = parseDoc(serialiseDoc(d)); assert.equal(back.objects[0].kind, 'level'); assert.equal(back.objects[0].params.label, 'd_{z^{2}}');
  const k = 1 / CM_PER_PT, V = new VectorContext(d.page.w * k, d.page.h * k, measure);
  drawDoc(V, d, { k, measure: textMeasurer(measure, d) });
  assert.match(V.toSVG(), /<path/);
  assert.ok(recipeById('T24')?.hidden); assert.ok(allRecipes().some(r => r.id === 'T24'));
});
