// Move tools of the 3D viewers (src/lib/transformTools.js) against ASE.
//  1. 24 operations on random atom subsets of two real VASP structures (152 and 18 atoms), each against the
//     positions ASE 3.29 / NumPy wrote (benchmarks/fixtures/transform/reference.json):
//     rotate about an axis through a point, 180° turn, mirror in a plane holding the axis, mirror ⟂ the axis,
//     move along the axis, align a bond with the axis.
//  2. Invariants on every case: distances inside the moved group are kept; atoms outside it do not move;
//     turns keep and mirrors reverse handedness.
//  3. Identities: a turn and its inverse, two 180° turns, two mirrors give the start back; user axes from two
//     atoms and from a plane; the mouse drag (trackball direction, axis turns, snapping to the step).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  alignTo, axisFromPlane, axisFromPoints, centroid, cross, dot, dragTransform, flip, moveAlong, rotateAbout, unit,
} from '../../src/lib/transformTools.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ref = JSON.parse(await readFile(path.join(root, 'fixtures/transform/reference.json'), 'utf8'));
const rules = [], cases = [];
const check = (scope, rule, passed, detail = '') => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail: String(detail) });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const apply = (pos, moved) => { const out = pos.map(p => [...p]); moved.forEach(([i, p]) => { out[i] = p; }); return out; };
const handed = (pos, idx) => idx.length < 4 ? 0 : dot(cross(sub(pos[idx[1]], pos[idx[0]]), sub(pos[idx[2]], pos[idx[0]])), sub(pos[idx[3]], pos[idx[0]]));
let maxError = 0, maxDistanceChange = 0;

const run = (name, fn) => { const t = performance.now(), n0 = rules.length; fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };

run('against-ase', () => {
  const kinds = {};
  for (const c of ref.cases) {
    const pos = ref.structures[c.structure].positions, idx = c.indices;
    let moved;
    if (c.kind === 'rotate') moved = rotateAbout(pos, idx, c.axis, c.point, c.angle);
    else if (c.kind === 'turn' || c.kind === 'perp') moved = flip(pos, idx, c.axis, c.point, c.kind);
    else if (c.kind === 'mirror') moved = flip(pos, idx, c.axis, c.point, 'mirror', c.inPlane);
    else if (c.kind === 'along') moved = moveAlong(pos, idx, c.axis, c.distance);
    else moved = alignTo(pos, idx, c.bond[0], c.bond[1], c.axis, pos[c.bond[0]]);
    const byIndex = new Map(moved);
    const err = Math.max(...idx.map((i, k) => dist(byIndex.get(i), c.expected[k])));
    const out = apply(pos, moved);
    let dChange = 0; idx.forEach((i, a) => idx.slice(a + 1).forEach(j => { dChange = Math.max(dChange, Math.abs(dist(out[i], out[j]) - dist(pos[i], pos[j]))); }));
    const untouched = pos.every((p, i) => idx.includes(i) || dist(out[i], p) === 0);
    const h0 = handed(pos, idx), h1 = handed(out, idx), mirrorKind = c.kind === 'mirror' || c.kind === 'perp';
    const handOk = idx.length < 4 || Math.abs(h0) < 1e-6 || (mirrorKind ? Math.abs(h1 + h0) <= 1e-9 * Math.max(1, Math.abs(h0)) : Math.abs(h1 - h0) <= 1e-9 * Math.max(1, Math.abs(h0)));
    maxError = Math.max(maxError, err); maxDistanceChange = Math.max(maxDistanceChange, dChange);
    (kinds[c.kind] ||= []).push({ err, dChange, untouched, handOk });
  }
  const names = { rotate: 'rotate about an axis through a point (ASE Atoms.rotate)', turn: '180° turn (ASE Atoms.rotate)', mirror: 'mirror in a plane holding the axis (NumPy)', perp: 'mirror in the plane ⟂ the axis (NumPy)', along: 'move along the axis (NumPy)', align: 'align a bond with the axis (ASE Atoms.rotate(a, v))' };
  for (const [kind, list] of Object.entries(kinds)) {
    const worst = Math.max(...list.map(x => x.err));
    check('Against ASE', `${names[kind]}: ${list.length} cases on two real structures (≤ 1e-9 Å)`, worst <= 1e-9, `largest difference ${worst.toExponential(2)} Å`);
    check('Invariants', `${kind}: distances inside the group kept, other atoms untouched, handedness ${kind === 'mirror' || kind === 'perp' ? 'reversed' : 'kept'}`, list.every(x => x.dChange <= 1e-9 && x.untouched && x.handOk), `largest distance change ${Math.max(...list.map(x => x.dChange)).toExponential(2)} Å`);
  }
});

run('identities', () => {
  const pos = ref.structures[0].positions, idx = ref.cases[0].indices, ax = [0.3, -0.5, 0.81], pt = centroid(pos, idx);
  const there = apply(pos, rotateAbout(pos, idx, ax, pt, 73.4)), back = apply(there, rotateAbout(there, idx, ax, pt, -73.4));
  check('Identities', 'a turn followed by its inverse gives the start back', idx.every(i => dist(back[i], pos[i]) <= 1e-12), '');
  for (const kind of ['turn', 'mirror', 'perp']) {
    const once = apply(pos, flip(pos, idx, ax, pt, kind, [0, 0, 1])), twice = apply(once, flip(once, idx, ax, pt, kind, [0, 0, 1]));
    check('Identities', `${kind === 'turn' ? '180° turn' : kind === 'mirror' ? 'mirror ∥' : 'mirror ⟂'} twice is the identity`, idx.every(i => dist(twice[i], pos[i]) <= 1e-12), '');
  }
  const a = axisFromPoints(pos[0], pos[5]), p = axisFromPlane(pos[0], pos[5], pos[9]);
  check('Axes', 'an axis from two atoms runs from the first through the second', dist(a.point, pos[0]) === 0 && Math.abs(dot(a.dir, unit(sub(pos[5], pos[0]))) - 1) < 1e-12, '');
  check('Axes', 'a plane-normal axis is ⟂ to the three atoms and passes through their centre', Math.abs(dot(p.dir, sub(pos[5], pos[0]))) < 1e-10 && Math.abs(dot(p.dir, sub(pos[9], pos[0]))) < 1e-10 && dist(p.point, centroid(pos, [0, 5, 9])) < 1e-12, '');
});

run('dragging', () => {
  const camera = { right: [1, 0, 0], up: [0, 1, 0], view: [0, 0, -1] }, pair = [[0, 0, 1], [0, 0, -1]];
  const r = apply(pair, dragTransform(pair, [0, 1], { mode: 'rotate', dx: 180, dy: 0, camera }).moved);
  check('Mouse', 'trackball: dragging right turns the side facing you to the right (0.5° per pixel)', dist(r[0], [1, 0, 0]) < 1e-12, JSON.stringify(r[0].map(v => +v.toFixed(6))));
  const u = apply(pair, dragTransform(pair, [0, 1], { mode: 'rotate', dx: 0, dy: -180, camera }).moved);
  check('Mouse', 'trackball: dragging up turns it up', dist(u[0], [0, 1, 0]) < 1e-12, '');
  const s = dragTransform([[1, 0, 0]], [0], { mode: 'axis', dx: 37, dy: 80, camera, axis: [0, 0, 1], point: [0, 0, 0], snap: 15 });
  check('Mouse', 'axis drag: left/right only, Shift snaps to the step (18.5° → 15°)', Math.abs(s.angle - 15) < 1e-12 && dist(s.moved[0][1], [Math.cos(Math.PI / 12), Math.sin(Math.PI / 12), 0]) < 1e-12, `${s.angle}°`);
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Move tools: rotate, flip, mirror, move along and align',
  scopeNote: 'The geometry behind Move · Translate / Rotate / Axis. Mouse handling in the browser (picking atoms, the drag itself) is checked by hand, not here.',
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  reference: ref.generator,
  summary: { cases: cases.length, operations: ref.cases.length, structures: ref.structures.length, maximumPositionError: maxError, maximumDistanceChange: maxDistanceChange, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
await mkdir(path.join(root, 'results'), { recursive: true });
await writeFile(path.join(root, 'results/latest-transform.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`Move tools benchmark: ${passed}/${rules.length} rules passed (${ref.cases.length} operations on ${ref.structures.length} real structures against ASE; largest error ${maxError.toExponential(2)} Å).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
