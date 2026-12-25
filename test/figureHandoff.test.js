// Figure Maker F5: "Send to Figure Maker" — the inbox, true-size placement and updating a linked graph in place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addToInbox } from '../src/lib/figureHandoff.js';
import { newDoc, newImage, addAsset, placeAtSize, swapAsset, serialiseDoc, parseDoc } from '../src/lib/figureModel.js';
import { svgSize } from '../src/lib/figureImages.js';

test('the inbox keeps one waiting copy per graph (the newest)', () => {
  let box = addToInbox([], { name: 'XRD', svg: '<svg/>', source: { key: 'xrd' } });
  box = addToInbox(box, { name: 'PDOS', svg: '<svg/>', source: { key: 'pdos' } });
  box = addToInbox(box, { name: 'XRD v2', svg: '<svg/>', source: { key: 'xrd' } });
  assert.deepEqual(box.map(i => i.name), ['PDOS', 'XRD v2']);
  box = addToInbox(box, { name: 'no key', png: 'data:' });
  box = addToInbox(box, { name: 'no key', png: 'data:' });
  assert.equal(box.length, 4);                          // items without a source are never merged
});

test('a graph keeps its true size when it fits, and shrinks to fit otherwise', () => {
  const o = { x: 0, y: 0, w: 1, h: 1 };
  assert.equal(placeAtSize(o, { x: 1, y: 1, w: 10, h: 8 }, { w: 8.5, h: 6 }), 1);
  assert.deepEqual([o.x, o.y, o.w, o.h], [1.75, 2, 8.5, 6]);   // centred in the box
  const k = placeAtSize(o, { x: 0, y: 0, w: 8.5, h: 4 }, { w: 17, h: 6 });
  assert.equal(k, 0.5); assert.deepEqual([o.w, o.h], [8.5, 3]);
});

test('SVG sizes in pt / px / viewBox give the true size the graph was made at', () => {
  const s = svgSize('<svg xmlns="http://www.w3.org/2000/svg" width="241pt" height="170pt" viewBox="0 0 241 170">');
  assert.ok(Math.abs(s.w * 2.54 / 96 - 241 / 72 * 2.54) < 0.02);  // 8.5 cm
  assert.deepEqual(svgSize('<svg viewBox="0 0 400 200">'), { w: 400, h: 200 });
});

test('sending a linked graph again swaps its picture in place; the link survives save and reopen', () => {
  const d = newDoc('double');
  const a1 = addAsset(d, { name: 'XRD', mime: 'image/svg+xml', data: 'data:1', w: 2000, h: 1000 });
  const o = newImage(d, a1, { x: 1, y: 1, w: 8, h: 6 }); o.link = { tool: 'xrd', key: 'xrd', label: 'XRD Simulator' }; d.objects.push(o);
  const a2 = addAsset(d, { name: 'XRD', mime: 'image/svg+xml', data: 'data:2', w: 2000, h: 1500 });
  o.crop = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
  swapAsset(d, o, a2);
  assert.equal(o.asset, a2); assert.equal(o.x, 1); assert.equal(o.w, 8); assert.equal(o.h, 6); assert.deepEqual(o.crop, { x: 0, y: 0, w: 1, h: 1 });
  const back = parseDoc(serialiseDoc(d)).objects.find(q => q.id === o.id);
  assert.deepEqual(back.link, o.link);
});
