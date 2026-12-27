import test from 'node:test';
import assert from 'node:assert/strict';
import { COPY_PIXELS, copyDpi, inkBox, sameMark, selectionDoc } from '../src/lib/figureClipboard.js';
import { bounds, newDoc, newObject, panelLetters } from '../src/lib/figureModel.js';
import { pagePixels } from '../src/lib/figureExport.js';

test('a copied selection: only those objects on a page around them, the figure itself unchanged', () => {
  const d = newDoc('double'), a = newObject('rect', { x: 6, y: 5, w: 2, h: 1 }), b = newObject('line', { points: [[9, 7], [11, 4]] }), c = newObject('ellipse', { x: 1, y: 1, w: 1, h: 1 });
  d.objects.push(a, b, c); d.guides = [{ axis: 'x', at: 3 }]; const before = JSON.stringify(d), s = selectionDoc(d, [a, b]);
  assert.deepEqual(s.objects.map(o => o.id), [a.id, b.id]); assert.equal(JSON.stringify(d), before); assert.deepEqual(s.guides, []); assert.notEqual(s.assets, d.assets);   // a cut may drop the picture from the figure while it is drawn
  for (const o of s.objects) { const q = bounds(o); assert.ok(q.x > 1 && q.y > 1 && q.x + q.w < s.page.w - 1 && q.y + q.h < s.page.h - 1); }
  assert.ok(Math.abs(bounds(s.objects[1]).x - bounds(s.objects[0]).x - 3) < 2e-3);
  assert.equal(selectionDoc(d, [{ ...a, hidden: true }]), null);
});
test('a copied panel keeps its letter', () => {
  const d = newDoc('double'), p = newObject('panel', { x: 0, y: 0, w: 5, h: 5 }), q = newObject('panel', { x: 6, y: 0, w: 5, h: 5 }); d.objects.push(p, q); d.letters = { ...d.letters, show: true };
  const s = selectionDoc(d, [q]); assert.equal(panelLetters(s).get(q.id), panelLetters(d).get(q.id)); assert.notEqual(panelLetters(d).get(q.id), panelLetters(d).get(p.id));
});
test('resolution: 300 dpi, less for very large selections', () => {
  assert.equal(copyDpi(8, 6), 300);
  const dpi = copyDpi(60, 80), px = pagePixels({ page: { w: 60, h: 80 } }, dpi); assert.ok(dpi < 300 && px.w * px.h <= COPY_PIXELS * 1.001);
});
test('trimming keeps every visible pixel, also faint ones', () => {
  const w = 7, h = 5, data = new Uint8ClampedArray(w * h * 4); assert.equal(inkBox(data, w, h), null);
  data[(1 * w + 2) * 4 + 3] = 1; data[(3 * w + 5) * 4 + 3] = 255; assert.deepEqual(inkBox(data, w, h), { x: 2, y: 1, w: 4, h: 3 });
});
test('own picture: small colour shifts are allowed, another size or content is not', () => {
  const mark = (v, w = 100) => ({ w, h: 50, thumb: new Uint8ClampedArray(4096).fill(v) }), other = mark(200); other.thumb.fill(20, 0, 60);
  assert.ok(sameMark(mark(200), mark(202))); assert.ok(!sameMark(mark(200), mark(200, 101))); assert.ok(!sameMark(mark(200), other)); assert.ok(!sameMark(null, mark(1)));
});
