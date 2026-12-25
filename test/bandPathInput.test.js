import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as moyo from '@spglib/moyo-wasm';
import { bandKPointsCard, bandPathError, bandSegments, isBreak, readCoordinate } from '../src/lib/bandPathInput.js';
import { bandSymmetryNote, latticeOperations } from '../src/lib/bandSymmetry.js';
import { analyzeCrystal, setMoyo } from '../src/lib/builder/symmetry.js';
import { bandStructureModel, generateBandsWorkflow, generateQEInput, getSuggestedBandPath } from '../src/lib/qeGenerator.js';
import { parseCIF } from '../src/lib/cifParser.js';

moyo.initSync({ module: fs.readFileSync(new URL('../node_modules/@spglib/moyo-wasm/moyo_wasm_bg.wasm', import.meta.url)) }); setMoyo(moyo);
const nacl = () => parseCIF(fs.readFileSync(new URL('./fixtures/nacl-fm3m.cif', import.meta.url), 'utf8'));
const p1 = (cell, atoms) => parseCIF(['data_x', ...['a', 'b', 'c'].map((n, i) => `_cell_length_${n} ${cell[i]}`), ...['alpha', 'beta', 'gamma'].map(n => `_cell_angle_${n} 90`), "_symmetry_space_group_name_H-M 'P 1'", 'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z', ...atoms.map((a, i) => `${a[0]}${i + 1} ${a.join(' ')}`)].join('\n'), 'x.cif');
const P = (label, x, y, z, points, more = {}) => ({ label, x, y, z, points, ...more });
const kCard = text => { const l = text.slice(text.search(/^K_POINTS/m)).split('\n'); return l.slice(2, 2 + Number(l[1])).map(r => r.trim().split(/\s+/)); };
/** pw.x: point i is followed by weight(i) steps towards point i + 1. */
const expand = rows => rows.flatMap((r, i) => (i === rows.length - 1 ? [r.slice(0, 3).map(Number)] : Array.from({ length: Number(r[3]) }, (_, j) => [0, 1, 2].map(k => +r[k] + (rows[i + 1][k] - r[k]) * j / r[3]))));

test('typed coordinates, order and breaks reach the input and the path file (v1.0.0 case)', () => {
  const kPath = [P('GAMMA', 0, 0, 0, 2), P('R', .68, .32, 0, undefined, { breakAfter: true }), P('S', .32, 0, 1, 3), P('M', 0, 0, 1)];
  const w = generateBandsWorkflow(nacl(), { kPath }), file = JSON.parse(w.files[4].text), rows = kCard(w.files[1].text), all = expand(rows);
  assert.equal(file.format, 'padarthkhoj-band-path'); assert.equal(file.version, 1); assert.equal(file.ready, true); assert.equal(file.source, 'manual');
  assert.deepEqual(rows.map(r => r[3]), ['2', '1', '3', '1']);
  assert.deepEqual(file.segments, [{ start: 'GAMMA', end: 'R', firstRow: 0, lastRow: 2 }, { start: 'S', end: 'M', firstRow: 3, lastRow: 6 }]);
  assert.equal(file.totalPoints, all.length); assert.equal(all.length, 7);
  assert.deepEqual([all[2], all[3], all[6]], [[.68, .32, 0], [.32, 0, 1], [0, 0, 1]]);
  assert.doesNotMatch(w.files[3].text, /exit 2/); assert.match(w.files[1].text, /edited by hand/);
});
test('the standard path is unchanged, and each segment in its path file ends on its vertices', () => {
  const w = generateBandsWorkflow(nacl()), file = JSON.parse(w.files[4].text), all = expand(kCard(w.files[1].text));
  assert.deepEqual(kCard(w.files[1].text).map(r => `${r[4].slice(1)}${r[3]}`).join(' '), 'G31 X16 W11 K33 G27 L19 U11 W22 L19 K1 U11 X1');
  assert.equal(file.source, 'standard'); assert.equal(file.segments.length, 10); assert.equal(file.totalPoints, all.length);
  const at = l => { const v = w.params.kPath.find(q => q.label === l); return [v.x, v.y, v.z]; };
  for (const s of file.segments) for (const [row, label] of [[s.firstRow, s.start], [s.lastRow, s.end]]) assert.ok(all[row].every((x, k) => Math.abs(x - at(label)[k]) < 1e-6), `${s.start}–${s.end}`);
});
test('incomplete paths: a draft, a reason, and a runner that stops before pw.x', () => {
  const bad = [[], [P('G', 0, 0, 0, 20)], [P('G', 0, 0, 0, 20), P('Q', '', 0, 1)], [P('G', 0, 0, 0, 20), P('Q', 'abc', 0, 1)], [P('G', 0, 0, 0, 20), P('G', 0, 0, 0)], [P('G', 0, 0, 0, 20000), P('Z', 0, 0, 1)], [P('G', 0, 0, 0, 2.5), P('Z', 0, 0, 1)], [P('G', 0, 0, 0, ''), P('Z', 0, 0, 1)], [P('G', 0, 0, 0, 1), P('Z', 0, 0, 1)], Array.from({ length: 6 }, (_, i) => P('A', i, 0, 0, 10000))];
  for (const kPath of bad) {
    assert.ok(bandPathError(kPath)); const w = generateBandsWorkflow(nacl(), { kPath }), file = JSON.parse(w.files[4].text), run = w.files[3].text;
    assert.match(w.files[1].text, /BAND PATH DRAFT/); assert.doesNotMatch(w.files[1].text, /K_POINTS|&CONTROL/);
    assert.ok(run.indexOf('exit 2') > 0 && run.indexOf('exit 2') < run.indexOf('\npw.x')); assert.equal(file.ready, false); assert.ok(file.message); assert.deepEqual(file.segments, []);
    assert.throws(() => generateQEInput('bands-nscf', nacl(), { kPath }), /Band path:/);
  }
});
test('the single-file band type writes a path, not a mesh', () => {
  const text = generateQEInput('band', nacl());
  assert.match(text, /K_POINTS crystal_b\n12\n/); assert.doesNotMatch(text, /K_POINTS automatic/); assert.match(text, /calculation\s+=\s+'bands'/);
});
test('coordinates can be typed as numbers or fractions; breaks from old paths still count', () => {
  assert.equal(readCoordinate('1/3'), 1 / 3); assert.equal(readCoordinate(' -1 / 2 '), -.5); assert.equal(readCoordinate('0,25'), .25); assert.equal(readCoordinate('−.5'), -.5);
  for (const t of ['', 'x', '1/0', '1/', '1 2']) assert.equal(readCoordinate(t), t);
  assert.ok(isBreak({ points: 1 })); assert.ok(isBreak({ points: 20, breakAfter: true })); assert.ok(!isBreak({ points: 1, breakAfter: false }));
  assert.match(bandKPointsCard([P('A b', 0, 0, 0, 5), P('', 1 / 3, 1 / 3, 0)]), /^K_POINTS crystal_b\n2\n {2}0\.000000 0\.000000 0\.000000 5 !Ab\n {2}0\.333333 0\.333333 0\.000000 1 !K\n$/);
  assert.equal(bandSegments([P('A', 0, 0, 0, 1, { breakAfter: false }), P('B', 0, 0, 1)]).segments.length, 1);
});
test('lattice operations: 48 cubic, 24 hexagonal, 2 triclinic, also in a skewed basis', () => {
  const hex = [[3, 0, 0], [-1.5, 1.5 * Math.sqrt(3), 0], [0, 0, 5]];
  assert.equal(latticeOperations([[0, 2, 2], [2, 0, 2], [2, 2, 0]]).length, 48); assert.equal(latticeOperations(hex).length, 24);
  assert.equal(latticeOperations([hex[0], hex[1].map((x, k) => x + 2 * hex[0][k]), hex[2].map((x, k) => x + hex[0][k])]).length, 24);
  assert.equal(latticeOperations([[5, 0, 0], [1, 6, 0], [.7, 1.1, 7]]).length, 2);
});
test('pyrite gets the X–M warning, which goes when the segment is added; NaCl and zinc blende get none', () => {
  const note = (cif, extra = []) => {
    const { A, model } = bandStructureModel(cif), sg = analyzeCrystal(model, 1e-3), standard = getSuggestedBandPath(cif).kPath;
    return bandSymmetryNote({ A, sg, rotations: sg.operations.map(o => o.R), standard }, [...standard.slice(0, -1), { ...standard.at(-1), points: 1 }, ...extra]);
  };
  const v = .385;
  const pos = [[v, v, v], [.5 - v, -v, .5 + v], [-v, .5 + v, .5 - v], [.5 + v, .5 - v, -v]], wrap = x => ((x % 1) + 1) % 1;
  const pyrite = p1([5.418, 5.418, 5.418], [['Fe', 0, 0, 0], ['Fe', 0, .5, .5], ['Fe', .5, 0, .5], ['Fe', .5, .5, 0], ...pos.flatMap(q => [['S', ...q.map(wrap)], ['S', ...q.map(x => wrap(-x))]])]);
  const text = note(pyrite); assert.match(text, /space group Pa-3, No\. 205/); assert.match(text, /One more segment is not equivalent/); assert.match(text, /X \(.*\) – M \(/);
  const [, x, m] = /X \(([^)]*)\) – M \(([^)]*)\)/.exec(text).map(s => s.split(', ').map(Number));
  assert.equal(note(pyrite, [P('X1', ...x, 20), P('M', ...m, 1)]), '');
  assert.equal(note(nacl()), '');
  const f = [[0, 0, 0], [0, .5, .5], [.5, 0, .5], [.5, .5, 0]];
  assert.equal(note(p1([5.4, 5.4, 5.4], [...f.map(q => ['Zn', ...q]), ...f.map(q => ['S', ...q.map(c => c + .25)])])), '');
});
