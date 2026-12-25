import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alignTo, axisEnds, axisFromEnds, axisFromPlane, axisFromPoints, lockDirection, nearestSnap, snapCandidates, builtInAxes, centroid, cross, dot, dragTransform, flip, moveAlong, parsePoint, rotateAbout, rotationMatrix, translate,
} from '../src/lib/transformTools.js';

const near = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const nearV = (a, b, tol = 1e-9, msg = '') => a.forEach((x, k) => near(x, b[k], tol, `${msg}[${k}]`));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const apply = (pos, moved) => { const out = pos.map(p => [...p]); moved.forEach(([i, p]) => { out[i] = p; }); return out; };
// a small non-planar molecule plus two atoms that must not move
const P = [[0.1, 0.2, 0.3], [1.2, -0.4, 0.9], [-0.7, 1.1, 0.5], [0.3, 0.6, -1.4], [5, 5, 5], [-4, 2, 1]];
const SEL = [0, 1, 2, 3];
const pairs = pos => SEL.flatMap((i, k) => SEL.slice(k + 1).map(j => dist(pos[i], pos[j])));
const handed = pos => dot(cross([0, 1, 2].map(k => pos[1][k] - pos[0][k]), [0, 1, 2].map(k => pos[2][k] - pos[0][k])), [0, 1, 2].map(k => pos[3][k] - pos[0][k]));

test('rotation about an axis through a point: right-handed, distances kept, points on the axis fixed', () => {
  const out = apply(P, rotateAbout(P, SEL, [0, 0, 1], [0, 0, 0], 90));
  nearV(out[1], [0.4, 1.2, 0.9], 1e-12, 'x→y for +90° about z');
  pairs(out).forEach((d, k) => near(d, pairs(P)[k], 1e-12));
  nearV(out[4], P[4]); nearV(out[5], P[5]);
  const axisPt = [1, 1, 0]; const onAxis = [[1, 1, 3]];
  nearV(rotateAbout(onAxis, [0], [0, 0, 1], axisPt, 73)[0][1], [1, 1, 3], 1e-12, 'a point on the axis stays');
  nearV(apply(P, rotateAbout(apply(P, rotateAbout(P, SEL, [1, 2, 3], [0.5, 0, 1], 37)), SEL, [1, 2, 3], [0.5, 0, 1], -37))[2], P[2], 1e-12, 'there and back');
  const m = rotationMatrix([0.3, -0.2, 0.9], 51); near(m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]), 1, 1e-12, 'det = 1');
});

test('the three flips: 180° turn twice is the identity; mirrors keep distances and reverse handedness', () => {
  const axis = [1, 1, 0], pt = [0.2, -0.1, 0.4];
  const turned = apply(P, flip(P, SEL, axis, pt, 'turn'));
  nearV(apply(turned, flip(turned, SEL, axis, pt, 'turn'))[3], P[3], 1e-12);
  near(handed(turned), handed(P), 1e-12, 'a turn keeps handedness');
  for (const kind of ['mirror', 'perp']) {
    const m = apply(P, flip(P, SEL, axis, pt, kind, [0, 0, 1]));
    pairs(m).forEach((d, k) => near(d, pairs(P)[k], 1e-12, kind));
    near(handed(m), -handed(P), 1e-12, `${kind} reverses handedness`);
    const twice = apply(m, flip(m, SEL, axis, pt, kind, [0, 0, 1])); SEL.forEach(i => nearV(twice[i], P[i], 1e-12));
  }
  // mirror containing the axis keeps points on the axis; mirror ⟂ axis sends the axis point's neighbours along the axis to the other side
  nearV(flip([[1.2, 0.9, 0.4]], [0], axis, pt, 'mirror', [0, 0, 1])[0][1], [1.2, 0.9, 0.4], 1e-12, 'on the mirror plane');
  nearV(flip([[1.2, 0.9, 0.4]], [0], axis, pt, 'perp')[0][1], [-0.8, -1.1, 0.4], 1e-12, 'reflected along the axis');
});

test('moving along an axis, translating, and aligning a bond with an axis', () => {
  nearV(moveAlong(P, [0], [0, 3, 4], 2.5)[0][1], [0.1, 1.7, 2.3], 1e-12);
  nearV(translate(P, [1], [1, 1, 1])[0][1], [2.2, 0.6, 1.9], 1e-12);
  const out = apply(P, alignTo(P, SEL, 0, 1, [0, 0, 1]));
  const v = [0, 1, 2].map(k => out[1][k] - out[0][k]);
  near(v[0], 0, 1e-12); near(v[1], 0, 1e-12); near(v[2], dist(P[0], P[1]), 1e-12, 'bond now along +z');
  nearV(out[0], P[0], 1e-12, 'the first atom is the pivot');
  pairs(out).forEach((d, k) => near(d, pairs(P)[k], 1e-12));
  const anti = apply(P, alignTo(P, SEL, 0, 1, [0, 1, 2].map(k => P[0][k] - P[1][k])));
  near(dist(anti[1], [0, 1, 2].map(k => 2 * P[0][k] - P[1][k])), 0, 1e-12, 'opposite direction: a 180° turn');
});

test('axes: built-in, two atoms, plane of three atoms, typed points', () => {
  assert.deepEqual(builtInAxes().map(a => a.id), ['x', 'y', 'z']);
  const cell = builtInAxes([[4, 2, 0], [0, 3.4641016, 0], [0, 0, 6]]);
  assert.deepEqual(cell.map(a => a.id), ['x', 'y', 'z', 'a', 'b', 'c']);
  nearV(cell.find(a => a.id === 'b').dir, [0.5, 0.8660254, 0], 1e-7);
  const ax = axisFromPoints([1, 1, 1], [1, 1, 4]); nearV(ax.dir, [0, 0, 1]); nearV(ax.point, [1, 1, 1]);
  const pl = axisFromPlane([0, 0, 0], [1, 0, 0], [0, 1, 0]); nearV(pl.dir, [0, 0, 1]); nearV(pl.point, [1 / 3, 1 / 3, 0], 1e-12);
  assert.throws(() => axisFromPlane([0, 0, 0], [1, 1, 1], [2, 2, 2]), /one line/);
  assert.throws(() => axisFromPoints([1, 1, 1], [1, 1, 1]), /zero length/);
  assert.deepEqual(parsePoint('1, 2.5  -3'), [1, 2.5, -3]); assert.throws(() => parsePoint('1 2'), /three numbers/);
});

test('dragging: trackball about the selection centre, axis turns, snapping to the step', () => {
  const camera = { right: [1, 0, 0], up: [0, 1, 0], view: [0, 0, -1] };   // looking down −z
  const c = centroid(P, SEL);
  const r = dragTransform(P, SEL, { mode: 'rotate', dx: 90, dy: 0, camera });   // 45° about +y
  near(r.angle, 45, 1e-12);
  const moved = apply(P, r.moved); nearV(centroid(moved, SEL), c, 1e-12, 'centre stays');
  const pair = [[0, 0, 1], [0, 0, -1]]; const t = apply(pair, dragTransform(pair, [0, 1], { mode: 'rotate', dx: 180, dy: 0, camera }).moved);
  nearV(t[0], [1, 0, 0], 1e-12, 'the side towards the viewer follows the mouse to the right');
  const u = apply(pair, dragTransform(pair, [0, 1], { mode: 'rotate', dx: 0, dy: -180, camera }).moved);
  nearV(u[0], [0, 1, 0], 1e-12, 'and up when the mouse goes up');
  const a = dragTransform(P, SEL, { mode: 'axis', dx: 37, dy: 50, camera, axis: [0, 0, 1], point: [0, 0, 0], snap: 15 });
  near(a.angle, 15, 1e-12, '18.5° snaps to 15°');
  nearV(a.moved[1][1], rotateAbout(P, [1], [0, 0, 1], [0, 0, 0], 15)[0][1], 1e-12);
  assert.equal(dragTransform(P, SEL, { mode: 'rotate', dx: 0, dy: 0, camera }).angle, 0);
});


test('drawing an axis: snap points, nearest snap on screen, Shift direction lock, end points', () => {
  const pos = [[0, 0, 0], [1.4, 0, 0], [5, 0, 0]];
  const c = snapCandidates(pos, [[3, 0, 0], [0, 3, 0], [0, 0, 3]]);
  assert.equal(c.filter(x => x.kind === 'atom').length, 3);
  assert.deepEqual(c.filter(x => x.kind === 'bond').map(x => x.pos), [[0.7, 0, 0]], 'only the bonded pair has a midpoint');
  assert.equal(c.filter(x => x.kind === 'corner').length, 8);
  const screen = [{ sx: 100, sy: 100, depth: 5, kind: 'atom' }, { sx: 101, sy: 100, depth: 2, kind: 'bond' }, { sx: 140, sy: 100, depth: 1, kind: 'atom' }];
  assert.equal(nearestSnap(104, 100, screen).kind, 'bond', 'within 2 px the nearer (in depth) one wins');
  assert.equal(nearestSnap(200, 200, screen), null, 'nothing within the radius');
  const l = lockDirection([0.2, -3, 0.4]); assert.equal(l.axis, '−y'); nearV(l.vec, [0, -3, 0]);
  const lc = lockDirection([1.9, 3.1, 0], [[4, 2, 0], [0, 3.4641016, 0], [0, 0, 6]]); assert.equal(lc.axis, 'b');
  const a = axisFromEnds([1, 1, 1], [1, 1, 3]); nearV(a.dir, [0, 0, 1]); nearV(axisEnds(a)[1], [1, 1, 3]);
  nearV(axisEnds(axisFromPoints([0, 0, 0], [0, 2, 0]), 5)[1], [0, 5, 0], 1e-12, 'older axes get an end along the direction');
});
