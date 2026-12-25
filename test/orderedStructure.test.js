// "Make ordered structure": whole atoms from partial occupancy, vacancies and disorder groups.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as moyo from '@spglib/moyo-wasm';
import { analyzeCrystal, setMoyo } from '../src/lib/builder/symmetry.js';
import { arrangements, averageStructure, compositionFor, defaultGroups, formulaOf, orderedCIF, orderedModel, readDisordered, suggestSupercell } from '../src/lib/orderedStructure.js';
import { cifOrderingProblem } from '../src/lib/cifOrdering.js';
import { exportCIF, parseCIF } from '../src/lib/cifParser.js';
import { generateQEInput } from '../src/lib/qeGenerator.js';

moyo.initSync({ module: fs.readFileSync(new URL('../node_modules/@spglib/moyo-wasm/moyo_wasm_bg.wasm', import.meta.url)) });
setMoyo(moyo);
const CUAU = fs.readFileSync(new URL('./fixtures/xrd/CuAu_disordered.cif', import.meta.url), 'utf8');
const alloy = cu => CUAU.replace(/(Cu {2}Cu.*)0\.5$/gm, `$1${cu}`).replace(/(Au {2}Au.*)0\.5$/gm, `$1${+(1 - cu).toFixed(3)}`);
const avg = (text, groups) => { const dis = readDisordered(text); return averageStructure(dis, { groups: groups || defaultGroups(dis), analyze: analyzeCrystal }); };
const cell = (rows, { cols = [], a = 6, head = '' } = {}) => `data_t\n_cell_length_a ${a}\n_cell_length_b ${a}\n_cell_length_c ${a}\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\n${head}loop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\n_atom_site_occupancy\n${cols.map(c => `_atom_site_${c}\n`).join('')}${rows.join('\n')}\n`;

test('Cu0.5Au0.5 and Cu0.75Au0.25 in the unit cell: 6 → 1 and 4 → 1 structures, right composition', () => {
  for (const [cu, ways, formula] of [[0.5, 6, 'Au2 Cu2'], [0.75, 4, 'Au Cu3']]) {
    const s = avg(alloy(cu)), r = arrangements(s, [1, 1, 1]);
    assert.deepEqual([Math.round(r.ways), r.distinct, r.mode, r.comp.exact], [ways, 1, 'all', true]);
    assert.equal(formulaOf(orderedModel(s, r, 0).atoms), formula);
    assert.equal(s.symmetry, 'found');   // the file is P1, so its own operations would leave copies
    assert.deepEqual(suggestSupercell(s), [1, 1, 1]);
  }
});

test('a ratio that does not fit is reported, and a supercell that fits is suggested', () => {
  const s = avg(alloy(0.333)), one = compositionFor(s, [1, 1, 1]);
  assert.equal(one.exact, false); assert.ok(Math.abs(one.worst - 0.083) < 1e-9);
  const n = suggestSupercell(s);
  assert.equal(n[0] * n[1] * n[2], 3); assert.equal(compositionFor(s, n).exact, true);
});

test('every structure is ordered, reads back, and gives a full-cell QE input', () => {
  const s = avg(CUAU), r = arrangements(s, [2, 1, 1]);
  assert.equal(r.distinct, 7);
  assert.equal(r.structures.reduce((x, y) => x + y.ways, 0), 70);
  r.structures.forEach((_, i) => {
    const text = orderedCIF(s, r, i, 'CuAu.cif'), cif = parseCIF(text);
    assert.equal(cifOrderingProblem(text), null); assert.equal(cif.atoms.length, 8);
    assert.match(text, /made from CuAu\.cif/); assert.match(text, /Supercell 2 x 1 x 1/);
    assert.match(generateQEInput('scf', cif), /nat\s*= 8,/);
  });
});

test('large supercells: a random sample of different structures, the same for the same seed', () => {
  const s = avg(CUAU), key = r => r.structures.map(x => x.fill.join('')).join('|');
  const a = arrangements(s, [2, 2, 2], { seed: 7, wanted: 12 }), b = arrangements(s, [2, 2, 2], { seed: 7, wanted: 12 }), c = arrangements(s, [2, 2, 2], { seed: 8, wanted: 12 });
  assert.equal(a.mode, 'sample'); assert.equal(a.structures.length, 12); assert.equal(key(a), key(b)); assert.notEqual(key(a), key(c));
  assert.equal(new Set(a.structures.map(x => x.fill.join(''))).size, 12);
  assert.equal(formulaOf(orderedModel(s, a, 3).atoms), 'Au16 Cu16');
  assert.match(orderedCIF(s, a, 0), /random sample \(seed 7\)/);
});

test('vacancies: occupancy below 1 leaves sites empty; occupancy 0 leaves the site out', () => {
  const s = avg(cell(['Na1 Na 0 0 0 1', 'Cl1 Cl 0.5 0 0 0.5', 'Cl2 Cl 0 0.5 0 0.5', 'K1 K 0.5 0.5 0.5 0']));
  const r = arrangements(s, [1, 1, 1]);
  assert.equal(r.distinct, 1); assert.equal(formulaOf(orderedModel(s, r, 0).atoms), 'Cl Na');
});

test('disorder groups: the chosen group is kept whole, the other one is left out', () => {
  const text = cell(['N1 N 0.5 0.5 0.5 1 .', 'O1 O 0.7 0.5 0.5 0.6 1', 'H1 H 0.86 0.5 0.5 0.6 1', 'O2 O 0.5 0.7 0.5 0.4 2', 'H2 H 0.5 0.86 0.5 0.4 2'], { cols: ['disorder_group'] });
  const dis = readDisordered(text);
  assert.deepEqual(dis.assemblies[0].groups.map(g => [g.group, g.labels.length]), [['1', 2], ['2', 2]]);
  for (const [group, x] of [['1', 0.7], ['2', 0.5]]) {
    const s = avg(text, { '': group }), r = arrangements(s, [1, 1, 1]), m = orderedModel(s, r, 0);
    assert.equal(formulaOf(m.atoms), 'H N O'); assert.ok(Math.abs(m.atoms.find(a => a.el === 'O').x / 6 - x) < 1e-9);
  }
});

test('split positions: two half-filled positions 0.4 Å apart are never both filled', () => {
  const s = avg(cell(['Fe1 Fe 0 0 0 1', 'O1 O 0.5 0.5 0.47 0.5', 'O2 O 0.5 0.5 0.53 0.5'])), r = arrangements(s, [2, 1, 1]);
  r.structures.forEach((_, i) => { const o = orderedModel(s, r, i).atoms.filter(a => a.el === 'O'); assert.equal(o.length, 2); assert.ok(Math.hypot(o[0].x - o[1].x, o[0].y - o[1].y, o[0].z - o[1].z) > 2); });
});

test('refused with a reason: unknown, above 1, negative group, missing operations, merged copies', () => {
  const bad = [
    [cell(['Na1 Na 0 0 0 ?']), /unknown occupancy/],
    [cell(['Na1 Na 0 0 0 0.7', 'K1 K 0 0 0 0.7']), /add up to 1\.4/],
    [cell(['Na1 Na 0 0 0 1.2']), /not between 0 and 1/],
    [cell(['C1 C 0.1 0 0 0.5 -1'], { cols: ['disorder_group'] }), /symmetry element/],
    [cell(['Na1 Na 0 0 0 0.5'], { head: "_symmetry_space_group_name_H-M 'F m -3 m'\n" }), /no symmetry operations/],
    [cell(['Fe1 Fe 0 0 0 1', 'O1 O 0.05 0 0 0.5']), /only 0\.30 Å apart/],
    [exportCIF({ cifData: parseCIF(CUAU) }), /Open the original CIF/],
  ];
  for (const [text, message] of bad) assert.throws(() => avg(text), message);
});
