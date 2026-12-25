// Partial occupancy and disorder, numbers with uncertainties, frozen atoms in QE inputs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cifOrderingProblem, requireOrdered } from '../src/lib/cifOrdering.js';
import { exportCIF, parseCIF } from '../src/lib/cifParser.js';
import { applyCombination, parseCIF as parseVariant } from '../src/lib/cifGenerator.js';
import { generateDOSWorkflow, generateQEInput } from '../src/lib/qeGenerator.js';
import { lossesFor, readQEInput, readStructure, writeStructure } from '../src/lib/structureFormats.js';
import { loadStructure } from '../src/lib/structureLoader.js';
import { compactCif } from '../src/lib/gallerySession.js';

const read = f => fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const NACL = read('nacl-fm3m.cif'), CUAU = read('xrd/CuAu_disordered.cif');
const p1 = ({ head = '', cols = [], rows, coords = 'fract' }) => `data_t\n_cell_length_a 5\n_cell_length_b 5\n_cell_length_c 5\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\n${head}loop_\n_atom_site_label\n_atom_site_type_symbol\n${['x', 'y', 'z'].map(k => `_atom_site_${coords}_${k}\n`).join('')}${cols.map(c => `_atom_site_${c}\n`).join('')}${rows.join('\n')}\n`;
const INVERSION = "loop_\n_symmetry_equiv_pos_as_xyz\n'x, y, z'\n'-x, -y, -z'\n";

const BAD = {
  'occupancy 0.5': [p1({ cols: ['occupancy'], rows: ['Na1 Na 0 0 0 0.5', 'Cl1 Cl 0.5 0.5 0.5 1'] }), /Na1 has occupancy 0\.5/],
  'unknown occupancy': [p1({ cols: ['occupancy'], rows: ['Na1 Na 0 0 0 ?'] }), /Na1 has an unknown occupancy/],
  'occupancy 0': [p1({ cols: ['occupancy'], rows: ['Na1 Na 0 0 0 0', 'Cl1 Cl 0.5 0.5 0.5 1'] }), /Na1 has occupancy 0\./],
  'disorder group': [p1({ cols: ['disorder_group'], rows: ['C1 C 0 0 0 1', 'O1 O 0.3 0 0 .'] }), /C1 belongs to disorder group 1/],
  'disorder assembly': [p1({ cols: ['disorder_assembly'], rows: ['C1 C 0 0 0 A'] }), /disorder assembly A/],
  'two elements on one site': [p1({ rows: ['Cu1 Cu 0 0 0', 'Au1 Au 1 0 0'] }), /Cu1 and Au1 hold different elements/],
  'elements meeting after symmetry': [p1({ head: INVERSION, rows: ['Cu1 Cu 0.2 0.2 0.2', 'Au1 Au 0.8 0.8 0.8'] }), /Symmetry puts Cu and Au/],
  'space group without operations': [p1({ head: "_symmetry_space_group_name_H-M 'F m -3 m'\n", rows: ['Na1 Na 0 0 0'] }), /lists no symmetry operations/],
  'Cartesian coordinates with symmetry': [p1({ head: INVERSION, coords: 'Cartn', rows: ['Na1 Na 1 1 1'] }), /only Cartesian coordinates/],
};
for (const [name, [text, message]] of Object.entries(BAD)) {
  test(`${name}: read for viewing, refused for editing and QE`, () => {
    const cif = parseCIF(text);
    assert.ok(cif.atoms.length);
    assert.match(cif.orderingProblem, message);
    assert.throws(() => requireOrdered(cif), /ordered, fully occupied CIF/);
    assert.throws(() => requireOrdered(parseVariant(text)), message);
    assert.throws(() => generateQEInput('scf', cif), message);
    assert.throws(() => generateDOSWorkflow(cif), message);
    assert.throws(() => writeStructure(readStructure('x.cif', text), 'qe-in'), message);
    // handed on as CIF text or through a gallery session, the problem is still known
    assert.throws(() => requireOrdered(parseCIF(exportCIF({ cifData: cif }))));
    assert.throws(() => requireOrdered(parseCIF(writeStructure(readStructure('x.cif', text), 'cif').text)));
    assert.throws(() => requireOrdered(compactCif(cif)));
  });
}

test('ordered files pass: no occupancy column, 1, 1.00(2), "." disorder codes, P1 with and without operations', () => {
  const good = [NACL, p1({ rows: ['Na1 Na 0 0 0'] }), p1({ cols: ['occupancy', 'disorder_group'], rows: ['Na1 Na 0 0 0 1.00(2) .', 'Cl1 Cl 0.5 0.5 0.5 1 .'] }), p1({ head: "_symmetry_space_group_name_H-M 'P 1'\n_symmetry_Int_Tables_number 1\n", rows: ['Na1 Na 0 0 0'] })];
  for (const text of good) { assert.equal(cifOrderingProblem(text), null); const cif = parseCIF(text); assert.equal(cif.orderingProblem, null); generateQEInput('scf', cif); }
  for (const dir of ['../public/examples/', '../benchmarks/fixtures/builder/bulk/', '../benchmarks/fixtures/band-paths/centred/']) {
    const url = new URL(dir, import.meta.url); if (!fs.existsSync(url)) continue;
    for (const f of fs.readdirSync(url).filter(n => n.endsWith('.cif'))) assert.equal(cifOrderingProblem(fs.readFileSync(new URL(f, url), 'utf8')), null, f);
  }
});

test('the Cu–Au alloy opens in viewers but cannot become a QE input without Au', () => {
  const { cifData, model } = loadStructure('CuAu.cif', CUAU);
  assert.throws(() => generateQEInput('scf', cifData), /occupancy 0\.5/);
  assert.match(lossesFor(model, 'qe-in').map(l => l.text).join(' '), /Not possible/);
  assert.match(lossesFor(model, 'poscar').map(l => l.text).join(' '), /Partial occupancies/);
  const parsed = parseVariant(CUAU);
  assert.throws(() => applyCombination(parsed, [{ atomId: 0, element: 'Ag' }], 'x'), /occupancy/);
});

test('uncertainties in brackets are not digits: 0.25(3) is 0.25', () => {
  const cif = parseCIF(p1({ rows: ['Na1 Na 0.25(3) 0.1234(12) 0.5()'] }).replace('_cell_length_a 5', '_cell_length_a 5.64(2)'));
  assert.deepEqual(['fx', 'fy', 'fz'].map(k => Number(cif.atoms[0][k].toFixed(8))), [0.25, 0.1234, 0.5]);
  assert.equal(cif.cell.a, 5.64);
  assert.equal(cif.symmetry.cell.a, 5.64);
});

test('frozen atoms get if_pos flags 0 0 0 and read back as fixed', () => {
  for (const coordFormat of ['angstrom', 'crystal']) {
    const cif = parseCIF(NACL); cif.atoms[2].fixed = true;
    const text = generateQEInput('relax', cif, { coordFormat }), back = readQEInput(text);
    assert.deepEqual(back.atoms.map(a => Boolean(a.move?.every(m => !m))), cif.atoms.map(a => Boolean(a.fixed)));
    assert.equal((text.split('ATOMIC_POSITIONS')[1].match(/ {3}0 0 0$/gm) || []).length, 1);
  }
  const free = generateQEInput('relax', parseCIF(NACL)).split('ATOMIC_POSITIONS')[1];
  assert.doesNotMatch(free, /1 1 1/);
  const all = parseCIF(NACL); all.atoms.forEach(a => { a.fixed = true; });
  assert.equal((generateQEInput('relax', all, { cellChoice: 'primitive' }).split('ATOMIC_POSITIONS')[1].match(/0 0 0$/gm) || []).length, 2);
});
