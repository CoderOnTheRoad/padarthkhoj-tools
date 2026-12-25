// Figure Maker (F1): document model, geometry, snapping, arrange, history, project file and vector drawing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newDoc, newObject, bounds, hitTest, objectsInBox, moveObject, scaleObject, resizeBox, rotateObject, flipObject, snapMove, snapPoint,
  alignObjects, distributeObjects, reorder, moveToIndex, groupObjects, ungroupObject, duplicate, removeObjects, FigHistory, serialiseDoc,
  parseDoc, pathPoints, curveBeziers, walk, PAGE_PRESETS, CM_PER_PT,
} from '../src/lib/figureModel.js';
import { drawDoc, polygonPoints, textMeasurer } from '../src/lib/figureDraw.js';
import { VectorContext } from '../src/lib/vectorCanvas.js';

const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const measure = { font: '10px Arial', save() {}, restore() {}, measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };

test('new documents use the journal page presets', () => {
  const d = newDoc('single');
  assert.equal(d.page.w, 8.5); assert.equal(d.page.preset, 'single');
  assert.equal(newDoc('nope').page.w, PAGE_PRESETS.double.w);
  assert.deepEqual(d.objects, []);
});

test('bounds, rotation and hit testing of box shapes, paths and text', () => {
  const r = newObject('rect', { x: 1, y: 1, w: 4, h: 2 });
  assert.deepEqual(bounds(r), { x: 1, y: 1, w: 4, h: 2 });
  rotateObject(r, 90, 3, 2);                       // about its own centre
  const b = bounds(r); near(b.w, 2); near(b.h, 4); near(b.x, 2); near(b.y, 0);
  const line = newObject('line', { points: [[0, 0], [4, 0]] });
  const d = newDoc(); d.objects.push(r, line);
  assert.equal(hitTest(d, 2, 0.05, 0.1)?.id, line.id);   // near the line, outside the turned rectangle
  assert.equal(hitTest(d, 3, 3.5, 0.1)?.id, r.id);
  assert.equal(hitTest(d, 10, 10, 0.1), null);
  r.locked = true; assert.equal(hitTest(d, 3, 3.5, 0.1), null);
  const t = newObject('text', { x: 2, y: 2, text: 'ABC', size: 10, align: 'center' });
  const tb = bounds(t); near(tb.x + tb.w / 2, 2);
});

test('resize keeps the opposite corner fixed, also for turned shapes; Shift keeps the ratio', () => {
  const o = newObject('rect', { x: 0, y: 0, w: 4, h: 2 }), orig = { ...o };
  resizeBox(o, orig, 'se', 6, 3);
  assert.deepEqual([o.x, o.y, o.w, o.h], [0, 0, 6, 3]);
  const k = { ...orig }; resizeBox(k, orig, 'e', 8, 1, { keep: true }); near(k.w / k.h, 2);
  // a rectangle turned 90°: dragging its local "east" handle down makes it longer while the west side stays
  const t = newObject('rect', { x: 0, y: 0, w: 4, h: 2 }); rotateObject(t, 90, 2, 1);
  const before = bounds(t), torig = JSON.parse(JSON.stringify(t));
  resizeBox(t, torig, 'e', 2, before.y + before.h + 1);
  const after = bounds(t); near(after.y, before.y); near(after.h, before.h + 1);
});

test('scale, move, flip and rotate groups of objects', () => {
  const a = newObject('rect', { x: 0, y: 0, w: 2, h: 2 }), l = newObject('arrow', { points: [[2, 2], [4, 4]] });
  const from = { x: 0, y: 0, w: 4, h: 4 }, to = { x: 0, y: 0, w: 8, h: 8 };
  scaleObject(a, from, to); scaleObject(l, from, to);
  assert.deepEqual([a.x, a.y, a.w, a.h], [0, 0, 4, 4]); assert.deepEqual(l.points, [[4, 4], [8, 8]]);
  moveObject(l, 1, -1); assert.deepEqual(l.points, [[5, 3], [9, 7]]);
  flipObject(l, 'x', 7); assert.deepEqual(l.points, [[9, 3], [5, 7]]);
  const p = newObject('polygon', { x: 0, y: 0, w: 2, h: 2 }); flipObject(p, 'y', 5); assert.equal(p.y, 8); assert.equal(p.flipY, true);
  const d = newDoc(); d.objects.push(a, l); const g = groupObjects(d, [a.id, l.id]);
  rotateObject(g, 180, 0, 0); near(bounds(g).x, -9);
});

test('snapping to page, guides, objects and grid', () => {
  const d = newDoc('double'); d.guides.push({ axis: 'x', pos: 5 });
  const other = newObject('rect', { x: 10, y: 3, w: 2, h: 2 }); d.objects.push(other);
  const box = { x: 0.1, y: 6, w: 2, h: 1 };
  let s = snapMove(d, box, 4.85, 0, { tol: 0.2 }); near(s.dx, 4.9); assert.ok(s.guides.some(g => g.x === 5));
  s = snapMove(d, box, 0, -2.95, { tol: 0.2 }); near(box.y + s.dy, 3); assert.ok(s.guides.some(g => g.y === 3));
  d.snap.objects = false; s = snapMove(d, box, 0, -2.95, { tol: 0.2 }); near(s.dy, -2.95);
  d.grid = { show: true, step: 0.5, snap: true }; s = snapMove(d, box, 0.73, 0.02, { tol: 0.01 }); near(box.x + s.dx, 1); near(box.y + s.dy, 6);
  assert.deepEqual(snapPoint(d, 5.05, 2.12, 0.1), [5, 2]);
});

test('align, distribute, order, group and ungroup', () => {
  const d = newDoc();
  const A = newObject('rect', { x: 1, y: 1, w: 1, h: 1 }), B = newObject('rect', { x: 4, y: 3, w: 2, h: 1 }), C = newObject('rect', { x: 10, y: 2, w: 1, h: 3 });
  d.objects.push(A, B, C); const ids = [A.id, B.id, C.id];
  alignObjects(d, ids, 'top'); assert.deepEqual([A.y, B.y, C.y], [1, 1, 1]);
  alignObjects(d, ids, 'right'); assert.deepEqual([A.x + A.w, B.x + B.w, C.x + C.w], [11, 11, 11]);
  A.x = 0; B.x = 3; C.x = 10; distributeObjects(d, ids, 'h');
  near(B.x - (A.x + A.w), C.x - (B.x + B.w));
  alignObjects(d, [A.id], 'hcenter'); near(A.x + 0.5, d.page.w / 2);           // one object aligns to the page
  reorder(d, [A.id], 'front'); assert.equal(d.objects.at(-1).id, A.id);
  reorder(d, [A.id], 'backward'); assert.equal(d.objects.at(-2).id, A.id);
  reorder(d, [A.id], 'back'); assert.equal(d.objects[0].id, A.id);
  moveToIndex(d, A.id, 2); assert.equal(d.objects[2].id, A.id);
  const g = groupObjects(d, [B.id, C.id]); assert.equal(d.objects.length, 2); assert.equal(g.children.length, 2);
  const bx = B.x; moveObject(g, 1, 0); near(B.x, bx + 1);
  assert.deepEqual(ungroupObject(d, g.id).sort(), [B.id, C.id].sort()); assert.equal(d.objects.length, 3);
});

test('duplicate gives fresh ids; locked objects are not deleted; marquee selection', () => {
  const d = newDoc(); const a = newObject('ellipse', { x: 1, y: 1, w: 2, h: 1 }); d.objects.push(a);
  const [cid] = duplicate(d, [a.id]); const c = d.objects.find(o => o.id === cid);
  assert.notEqual(cid, a.id); assert.equal(c.x, 1.3);
  a.locked = true; removeObjects(d, [a.id, cid]); assert.deepEqual(d.objects.map(o => o.id), [a.id]);
  a.locked = false; d.objects.push(newObject('rect', { x: 8, y: 8, w: 1, h: 1 }));
  assert.equal(objectsInBox(d, { x: 0, y: 0, w: 5, h: 5 }).length, 1);
});

test('history undoes and redoes snapshots', () => {
  const h = new FigHistory(), d = newDoc();
  h.record(d); d.objects.push(newObject('rect'));
  const back = h.undo(d); assert.equal(back.objects.length, 0); assert.ok(h.canRedo);
  const fwd = h.redo(back); assert.equal(fwd.objects.length, 1);
});

test('project file round trip; foreign files are refused; duplicate ids are repaired', () => {
  const d = newDoc('single'); d.objects.push(newObject('text', { text: '$\\Delta G$' }), newObject('curve', { points: [[0, 0], [1, 1], [2, 0]] }));
  d.guides.push({ axis: 'y', pos: 2 });
  const back = parseDoc(serialiseDoc(d));
  assert.deepEqual(back.objects, d.objects); assert.deepEqual(back.guides, d.guides); assert.equal(back.page.w, 8.5);
  assert.throws(() => parseDoc('{"objects":[]}'), /not a Figure Maker/);
  assert.throws(() => parseDoc(JSON.stringify({ kind: 'padarthkhoj-figure', version: 99, objects: [] })), /newer/);
  const dup = JSON.parse(serialiseDoc(d)); dup.objects[1].id = dup.objects[0].id;
  const fixed = parseDoc(dup); assert.equal(new Set([...walk(fixed.objects)].map(o => o.id)).size, 2);
});

test('curves pass through their points; polygons and stars', () => {
  const c = newObject('curve', { points: [[0, 0], [2, 2], [4, 0]] });
  const P = pathPoints(c); assert.deepEqual(P[0], [0, 0]); assert.deepEqual(P.at(-1), [4, 0]);
  assert.ok(P.some(([x, y]) => Math.abs(x - 2) < 1e-9 && Math.abs(y - 2) < 1e-9));
  assert.equal(curveBeziers(c).length, 2);
  const hex = polygonPoints({ sides: 6 }, 2, 2); assert.equal(hex.length, 6); near(hex[0][1], -1);
  assert.equal(polygonPoints({ sides: 5, star: 0.5 }, 2, 2).length, 10);
});

test('the same drawing code writes a vector file with text, arrows and shapes', () => {
  const d = newDoc('single');
  d.objects.push(newObject('rect', { x: 0.5, y: 0.5, w: 3, h: 2 }), newObject('arrow', { points: [[1, 4], [6, 4]] }), newObject('text', { x: 1, y: 5, text: '$\\Delta G_{1}$' }), newObject('polygon', { x: 5, y: 1, w: 2, h: 2, star: 0.4 }));
  const k = 1 / CM_PER_PT, V = new VectorContext(d.page.w * k, d.page.h * k, measure);
  drawDoc(V, d, { k, measure: textMeasurer(measure, d), clip: true });
  const svg = V.toSVG();
  assert.match(svg, /<svg/); assert.match(svg, /Δ/);
  assert.ok((svg.match(/<path/g) || []).length >= 4);
});

// ── F2: panels and letters ──
import { letterFor, panelLetters, panelOrder, layoutBoxes, applyLayout, mergePanels, splitPanel, contentsOf, letterBox, PANEL_LAYOUTS } from '../src/lib/figureModel.js';

test('letters in every style, including double letters and roman numerals', () => {
  assert.deepEqual([0, 1, 25, 26].map(i => letterFor(i, 'a')), ['a', 'b', 'z', 'aa']);
  assert.equal(letterFor(2, '(a)'), '(c)'); assert.equal(letterFor(1, 'A'), 'B'); assert.equal(letterFor(0, '(A)'), '(A)');
  assert.equal(letterFor(1, 'a)'), 'b)'); assert.equal(letterFor(3, 'i'), 'iv'); assert.equal(letterFor(8, '(i)'), '(ix)');
});

test('every preset layout fits the page without overlaps', () => {
  const page = { w: 17.8, h: 12 };
  for (const key of Object.keys(PANEL_LAYOUTS)) {
    const B = layoutBoxes(page, key, { gap: 0.3, margin: 0.2 });
    B.forEach(b => assert.ok(b.x >= 0.2 - 1e-9 && b.y >= 0.2 - 1e-9 && b.x + b.w <= 17.6 + 1e-6 && b.y + b.h <= 11.8 + 1e-6, key));
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) { const a = B[i], c = B[j]; assert.ok(a.x + a.w <= c.x + 1e-6 || c.x + c.w <= a.x + 1e-6 || a.y + a.h <= c.y + 1e-6 || c.y + c.h <= a.y + 1e-6, `${key} ${i}/${j} overlap`); }
  }
  assert.equal(layoutBoxes(page, 'custom', { rows: 2, cols: 3 }).length, 6);
  const big = layoutBoxes(page, 'big-left', { gap: 0.3 }); assert.ok(big[0].h > big[1].h * 1.9);
  assert.throws(() => layoutBoxes({ w: 2, h: 2 }, '3x3', { gap: 1 }), /no room/);
});

test('letters follow reading order and renumber when panels move; own letters and hidden letters', () => {
  const d = newDoc('double'); applyLayout(d, '2x2', { gap: 0.3 });
  const [p1, p2, p3, p4] = d.objects;
  assert.deepEqual([...panelLetters(d).values()], ['a', 'b', 'c', 'd']);
  assert.equal(panelLetters(d).get(p2.id), 'b');
  d.letters.order = 'cols'; assert.equal(panelLetters(d).get(p2.id), 'c'); d.letters.order = 'rows';
  // swap the two top panels
  const x1 = p1.x; p1.x = p2.x; p2.x = x1; assert.equal(panelLetters(d).get(p2.id), 'a');
  p3.letter = '(x)'; assert.equal(panelLetters(d).get(p3.id), '(x)');
  p4.showLetter = false; assert.equal(panelLetters(d).has(p4.id), false);
  d.letters.style = '(A)'; assert.equal(panelLetters(d).get(p1.id), '(B)');
  d.letters.show = false; assert.equal(panelLetters(d).size, 0);
  assert.equal(panelOrder(d).length, 4);
});

test('applying a layout replaces the old panels (or keeps them) and leaves drawings alone; panels stay at the bottom', () => {
  const d = newDoc(); d.objects.push(newObject('rect', { x: 1, y: 1 }));
  applyLayout(d, '1x2'); assert.equal(d.objects.filter(o => o.type === 'panel').length, 2); assert.equal(d.objects.at(-1).type, 'rect');
  applyLayout(d, '2x2'); assert.equal(d.objects.filter(o => o.type === 'panel').length, 4);
  applyLayout(d, '1x1', { replace: false }); assert.equal(d.objects.filter(o => o.type === 'panel').length, 5);
  assert.equal(d.objects.length, 6); assert.equal(d.objects.at(-1).type, 'rect');
});

test('merge and split panels; contents and hit testing of panels', () => {
  const d = newDoc(); const [a, b] = applyLayout(d, '1x2', { gap: 0.4 });
  const id = mergePanels(d, [a, b]); const p = d.objects.find(o => o.id === id);
  near(p.w, d.page.w); assert.equal(d.objects.length, 1);
  const parts = splitPanel(d, id, 2, 2, 0.2); assert.equal(parts.length, 4); assert.equal(d.objects.length, 4);
  const first = d.objects[0], r = newObject('rect', { x: first.x + 1, y: first.y + 1, w: 1, h: 1 }), far = newObject('rect', { x: 30, y: 30 });
  d.objects.push(r, far);
  assert.deepEqual(contentsOf(d, first).map(o => o.id), [r.id]);
  // a panel is hit on its edge and on its letter, not in its empty middle (shapes inside win)
  const mid = [first.x + first.w / 2, first.y + first.h * 0.8];
  assert.equal(hitTest(d, ...mid, 0.05), null);
  assert.equal(hitTest(d, first.x + first.w, mid[1], 0.05)?.id, first.id);
  const lb = letterBox(d, first, 'a'); assert.equal(hitTest(d, lb.x + lb.w / 2, lb.y + lb.h / 2, 0.02)?.id, first.id);
  assert.equal(hitTest(d, first.x + 1.5, first.y + 1.5, 0.05)?.id, r.id);
});

test('letters print in exports; panel guide frames do not', () => {
  const d = newDoc('single'); applyLayout(d, '1x2'); d.objects[1].caption = 'Fe–N_{4}';
  const k = 1 / CM_PER_PT, V = new VectorContext(d.page.w * k, d.page.h * k, measure);
  drawDoc(V, d, { k, measure: textMeasurer(measure, d) });
  const svg = V.toSVG();
  assert.match(svg, />a</); assert.match(svg, />b</); assert.match(svg, /Fe–N/);
  assert.doesNotMatch(svg, /stroke-dasharray/);
  const back = parseDoc(serialiseDoc(d)); assert.equal(back.letters.style, 'a'); assert.equal(back.objects[0].type, 'panel');
});

// ── F3: pictures ──
import { addAsset, pruneAssets, newImage, fitImage, fullBox, cropTo, panCrop, calibrate, parseLength, niceBarLength, syncLinked, followPins, croppedPx, shownCrop } from '../src/lib/figureModel.js';
const asset = (w = 1000, h = 500, data = 'data:image/png;base64,AAA') => ({ name: 'photo.png', mime: 'image/png', data, w, h });

test('assets are stored once and pruned when unused', () => {
  const d = newDoc(); const a = addAsset(d, asset()), b = addAsset(d, asset());
  assert.equal(a, b); assert.equal(Object.keys(d.assets).length, 1);
  const c = addAsset(d, asset(10, 10, 'data:x')); d.objects.push(newImage(d, a, { x: 0, y: 0, w: 4, h: 4 }));
  pruneAssets(d); assert.deepEqual(Object.keys(d.assets), [a]); assert.equal(d.assets[c], undefined);
});

test('fit keeps the whole picture; fill covers the box and crops the rest', () => {
  const d = newDoc(); const id = addAsset(d, asset(1000, 500));
  const fit = newImage(d, id, { x: 0, y: 0, w: 4, h: 4 }, 'fit');
  assert.deepEqual([fit.x, fit.y, fit.w, fit.h], [0, 1, 4, 2]);
  const fill = newImage(d, id, { x: 0, y: 0, w: 4, h: 4 }, 'fill');
  assert.deepEqual([fill.w, fill.h], [4, 4]); near(fill.crop.w, 0.5); near(fill.crop.x, 0.25); near(fill.crop.h, 1);
  assert.deepEqual(croppedPx(d, fill), { w: 500, h: 500 });
  fitImage(d, fill, { x: 1, y: 1, w: 2, h: 8 }, 'fit'); near(fill.w, 2); near(fill.h, 2); near(fill.y, 4);
});

test('cropping keeps the picture scale; panning moves the content; flipped pictures crop what is shown', () => {
  const d = newDoc(); const o = newImage(d, addAsset(d, asset(1000, 500)), { x: 0, y: 0, w: 10, h: 5 });
  cropTo(o, { x: 2, y: 1, w: 4, h: 2 });
  near(o.crop.x, 0.2); near(o.crop.w, 0.4); near(o.crop.y, 0.2); near(o.crop.h, 0.4); assert.deepEqual([o.x, o.y, o.w, o.h], [2, 1, 4, 2]);
  const F = fullBox(o); near(F.x, 0); near(F.w, 10);
  panCrop(o, -1, 0); near(o.crop.x, 0.3); assert.equal(o.x, 2);
  panCrop(o, -100, 0); near(o.crop.x, 0.6);           // stops at the picture's edge
  const f = newImage(d, Object.keys(d.assets)[0], { x: 0, y: 0, w: 10, h: 5 }); f.flipX = true;
  cropTo(f, { x: 0, y: 0, w: 2, h: 5 });               // the left fifth as shown = the right fifth of the file
  near(f.crop.x, 0.8); near(shownCrop(f).x, 0);
});

test('lengths, calibration and a round scale-bar length', () => {
  assert.deepEqual(parseLength('50 nm'), { value: 50, unit: 'nm' });
  assert.deepEqual(parseLength('2.5um'), { value: 2.5, unit: 'µm' });
  assert.deepEqual(parseLength('3 Å'), { value: 3, unit: 'Å' });
  assert.equal(parseLength('abc'), null); assert.equal(parseLength('-2 nm'), null);
  const d = newDoc(); const o = newImage(d, addAsset(d, asset(1000, 500)), { x: 0, y: 0, w: 10, h: 5 });
  calibrate(o, 200, 50, 'nm'); near(o.calib.size, 0.25);       // 1000 px = 250 nm wide → a quarter ≈ 62.5 → 50 nm
  assert.deepEqual(niceBarLength(d, o), { length: 50, unit: 'nm' });
  calibrate(o, 100, 1, 'µm'); assert.deepEqual(niceBarLength(d, o), { length: 2, unit: 'µm' });
  assert.throws(() => calibrate(o, 0, 5, 'nm'), /positive/);
});

test('scale bars follow their picture; zoom insets show what their box covers; pins move along', () => {
  const d = newDoc(); const img = newImage(d, addAsset(d, asset(1000, 500)), { x: 0, y: 0, w: 10, h: 5 }); calibrate(img, 100, 10, 'nm');  // 1 px = 0.1 nm
  const sb = newObject('scalebar', { image: img.id, length: 20, unit: 'nm' }); d.objects.push(img, sb);
  syncLinked(d); near(sb.w, 2);                     // 20 nm = 200 px = 2 cm (1000 px over 10 cm)
  img.w = 20; img.h = 10; syncLinked(d); near(sb.w, 4);
  sb.unit = 'Å'; syncLinked(d); near(sb.w, 0.4);
  const z = newObject('zoombox', { image: img.id, x: 5, y: 2.5, w: 4, h: 2 }), ins = newObject('image', { asset: img.asset, x: 22, y: 0, w: 6, h: 6, zoomOf: z.id });
  z.inset = ins.id; d.objects.push(ins, z); syncLinked(d);
  near(ins.crop.x, 0.25); near(ins.crop.w, 0.2); near(ins.crop.y, 0.25); near(ins.crop.h, 0.2); near(ins.h, 3);
  const label = newObject('text', { x: 10, y: 5, text: 'Pt' }); label.pin = img.id; d.objects.push(label);
  const before = bounds(img), lb = bounds(label);
  img.x = 2; img.w = 40; img.h = 20;
  followPins(d, img.id, before, bounds(img));
  near(bounds(z).w, 8); const la = bounds(label); near(la.x + la.w / 2, 2 + (lb.x + lb.w / 2) * 2);
});

test('undo snapshots leave the picture data out but undo keeps it', () => {
  const h = new FigHistory(), d = newDoc(); const id = addAsset(d, asset(10, 10, `data:image/png;base64,${'A'.repeat(5000)}`));
  h.record(d); d.objects.push(newImage(d, id, { x: 0, y: 0, w: 1, h: 1 }));
  assert.ok(h.past[0].length < 2000);
  const back = h.undo(d); assert.equal(back.objects.length, 0); assert.ok(back.assets[id].data.length > 5000);
  const doc2 = parseDoc(serialiseDoc(d)); assert.equal(doc2.assets[id].w, 10);
});

test('zoom box shapes carry over to the enlarged copy; circle connectors touch both circles', async () => {
  const { tangentLines } = await import('../src/lib/figureDraw.js');
  const d = newDoc(); const img = newImage(d, addAsset(d, asset(1000, 500)), { x: 0, y: 0, w: 10, h: 5 });
  const z = newObject('zoombox', { image: img.id, x: 2, y: 1, w: 2, h: 2, shape: 'circle' }), ins = newObject('image', { asset: img.asset, x: 12, y: 0, w: 4, h: 4, zoomOf: z.id });
  z.inset = ins.id; d.objects.push(img, ins, z); syncLinked(d); assert.equal(ins.mask, 'circle');
  z.shape = 'rounded'; z.radius = 0.2; syncLinked(d); assert.equal(ins.mask, 'rounded'); near(ins.radius, 0.4);
  z.shape = 'rect'; syncLinked(d); assert.equal(ins.mask, 'none');
  assert.equal(newObject('zoombox', {}).shape, 'rect');
  // two circles: r = 1 at (0,0) and r = 2 at (10,0); each line touches both (distance to centre = radius, at right angles)
  const L = tangentLines(-1, -1, 2, 2, 8, -2, 4, 4); assert.equal(L.length, 2);
  for (const [x1, y1, x2, y2] of L) {
    near(Math.hypot(x1, y1), 1); near(Math.hypot(x2 - 10, y2), 2);
    near((x2 - x1) * x1 + (y2 - y1) * y1, 0);
  }
  assert.deepEqual(tangentLines(0, 0, 4, 4, 1, 1, 1, 1), []);   // one inside the other: no lines
});
