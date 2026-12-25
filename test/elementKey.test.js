import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeKey, autoBallSize, drawElementKey, itemBox, keyElements, keyItem, defaultKeyStyle } from '../src/lib/elementKey.js';
import { createState, defaultGlobal, parseProject } from '../src/lib/studioModel.js';
import { VectorContext } from '../src/lib/vectorCanvas.js';

test('element key: elements once each, ball size from the atoms in the picture', () => {
  assert.deepEqual(keyElements(['C', 'N', 'C', 'H', 'N']), ['C', 'N', 'H']);
  assert.equal(autoBallSize(0.5, 40, 1000), 20);        // 0.5 Å × 40 px/Å on a 1000-px frame
  assert.equal(autoBallSize(0.5, 40, 2000), 10);        // same picture at twice the size: same fraction
  assert.equal(autoBallSize(null, 40, 1000), 14);       // no atom / perspective: fixed size
  assert.ok(itemBox(keyItem('Pt'), defaultKeyStyle(), 10).w > itemBox(keyItem('Pt'), { ...defaultKeyStyle(), textPos: 'inside' }, 10).w);
});

test('arrange as a group: a row (same height, left to right) or a column, in the chosen corner', () => {
  const items = ['C', 'N', 'H'].map(el => keyItem(el)), r = () => 12;
  arrangeKey(items, { ...defaultKeyStyle(), layout: 'row', corner: 'tl' }, 4 / 3, r);
  assert.ok(items[0].x < items[1].x && items[1].x < items[2].x && new Set(items.map(i => i.y)).size === 1);
  assert.ok(items[0].x < 0.1 && items[0].y < 0.1);
  arrangeKey(items, { ...defaultKeyStyle(), layout: 'column', corner: 'br' }, 4 / 3, r);
  assert.ok(items[0].y < items[1].y && items[1].y < items[2].y && new Set(items.map(i => i.x)).size === 1);
  assert.ok(items[2].y > 0.9 && items[0].x > 0.85);
});

test('drawn boxes: one hit box per item, at its own position (each can be dragged alone)', () => {
  const vc = new VectorContext(1000, 750), rect = { x: 0, y: 0, w: 1000, h: 750 };
  const key = { items: [keyItem('C', { x: 0.1, y: 0.1 }), keyItem('N', { x: 0.7, y: 0.6, colour: '#ff0000', size: 30, textPos: 'below' })], style: defaultKeyStyle() };
  const hits = drawElementKey(vc, rect, key, { colourOf: () => '#909090', radiusOf: it => it.size || 12, finish: 'flat', outline: { on: true, width: 1, colour: '#000000' }, fontStack: 'Arial' });
  assert.equal(hits.length, 2);
  assert.ok(hits[0].x0 < 100 && hits[0].x1 > 100 && hits[1].y0 < 450 && hits[1].y1 > 450 + 30);
  assert.ok(vc.items.some(i => i.kind === 'text' && i.text === 'N'));
  assert.ok(vc.items.some(i => i.kind === 'path' && i.color?.hex?.toLowerCase() === '#ff0000'));
});

test('studio state has an empty key; old projects without one still open', () => {
  assert.deepEqual(createState().annotations.key, []);
  assert.deepEqual(defaultGlobal().elementKey, defaultKeyStyle());
  const old = { format: 'padarthkhoj-image-studio', version: 1, structure: { atoms: [{ el: 'C', x: 0, y: 0, z: 0 }] }, state: { annotations: { texts: [], measures: [] } } };
  const p = parseProject(old);
  assert.equal(p.items[0].state.global.elementKey.layout, 'row');
});

test('element key reuse: Figure Maker key group and element list parsing', async () => {
  const { parseElementList, elementKeyObjects } = await import('../src/lib/figureElementKey.js');
  assert.deepEqual(parseElementList('fe, N c  Xx fe'), ['Fe', 'N', 'C']);
  const [g] = elementKeyObjects(['Fe', 'N'], { x: 1, y: 2 });
  assert.equal(g.type, 'group'); assert.equal(g.children.length, 4);
  const [ball, text, ball2] = g.children;
  assert.equal(ball.kind, 'atom'); assert.equal(ball.params.colour, '#e06633'); assert.equal(text.text, 'Fe');
  assert.ok(ball2.x > text.x, 'row: next ball to the right of the first symbol');
  const [col] = elementKeyObjects(['Fe', 'N'], { layout: 'column' });
  assert.equal(col.children[2].x, col.children[0].x); assert.ok(col.children[2].y > col.children[0].y);
  assert.deepEqual(elementKeyObjects([]), []);
});
