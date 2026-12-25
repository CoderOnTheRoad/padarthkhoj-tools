import assert from 'node:assert/strict';
import test from 'node:test';

import { chemPlain, chemRuns } from '../src/lib/chemText.js';

const fmt = t => chemRuns(t).map(r => (r.shift === 'sub' ? `_{${r.text}}` : r.shift === 'sup' ? `^{${r.text}}` : r.text)).join('');

test('formula digits become subscripts, leading numbers and step numbers do not', () => {
  assert.equal(fmt('CO2 + *'), 'CO_{2} + *');
  assert.equal(fmt('*C2H4'), '*C_{2}H_{4}');
  assert.equal(fmt('2H2O'), '2H_{2}O');
  assert.equal(fmt('Fe(OH)2'), 'Fe(OH)_{2}');
  assert.equal(fmt('step 2'), 'step 2');
  assert.equal(fmt('FeN3B'), 'FeN_{3}B');
});

test('charges go up only when they end a species', () => {
  assert.equal(fmt('H+ + e-'), 'H^{+} + e^{−}');
  assert.equal(fmt('*CO-*CO'), '*CO-*CO');
  assert.equal(fmt('CO2 + 2(H+ + e-)'), 'CO_{2} + 2(H^{+} + e^{−})');
});

test('explicit marks and escapes', () => {
  assert.equal(fmt('E_{ads}'), 'E_{ads}');
  assert.equal(fmt('SO4^{2-}'), 'SO_{4}^{2-}');
  assert.equal(fmt('a\\_b'), 'a_b');
  assert.equal(chemPlain('CO2 + *'), 'CO2 + *');
  assert.equal(fmt('x_'), 'x_');
});

test('automatic rules can be switched off', () => {
  assert.equal(chemRuns('CO2', { chem: false }).map(r => r.text + r.shift).join('|'), 'CO2');
});

import { parseCSV, rowsToText } from '../src/lib/freeEnergyParser.js';

test('free-energy CSV: old three-column files still read the same', () => {
  assert.deepEqual(parseCSV('1 a 0.0\n2 a 2.1\n# note\n3 b -1.5'), [
    { branch: 1, subBranch: 'a', energy: 0 }, { branch: 2, subBranch: 'a', energy: 2.1 }, { branch: 3, subBranch: 'b', energy: -1.5 }]);
  assert.equal(parseCSV('branch,sb,energy\n1,a,0\n2,a,1').length, 2);
});

test('free-energy CSV: labels with spaces, named columns in any order, electrons', () => {
  const rows = parseCSV('step,path,energy,label,electrons\n1,main,0,CO2 + *,0\n2,main,0.4,*COOH,1');
  assert.deepEqual(rows[0], { branch: 1, subBranch: 'main', energy: 0, label: 'CO2 + *', electrons: 0 });
  const r2 = parseCSV('label;energy;step;path\n*OOH;3.2;2;oer');
  assert.deepEqual(r2[0], { branch: 2, subBranch: 'oer', energy: 3.2, label: '*OOH' });
  const r3 = parseCSV('1 main 0.0 CO2 + *\n2 main 0.4 *COOH 1');
  assert.equal(r3[0].label, 'CO2 + *'); assert.equal(r3[1].label, '*COOH'); assert.equal(r3[1].electrons, 1);
  const q = parseCSV('1,main,0,"*CO, *H"');
  assert.equal(q[0].label, '*CO, *H');
});

test('free-energy CSV: rows written out read back unchanged', () => {
  const rows = [{ branch: 1, subBranch: 'main', energy: 0, label: 'CO2 + *' }, { branch: 2, subBranch: 'main', energy: -0.25 }];
  assert.deepEqual(parseCSV(rowsToText(rows)), rows);
});

test('free-energy CSV: older header names (sub-branch, ΔG) are understood', () => {
  const rows = parseCSV('branch\tsub-branch\tenergy\n1\tmain\t0\n2\tpath-B\t0.4');
  assert.deepEqual(rows.map(r => r.subBranch), ['main', 'path-B']);
  assert.equal(parseCSV('Step, Route, ΔG (eV)\n1, a, 0.5')[0].energy, 0.5);
  assert.equal(parseCSV('n;whatever;G\n1;x;0.3')[0].subBranch, 'x');
});

import { readFileSync } from 'node:fs';
import { parseCIF } from '../src/lib/cifParser.js';

test('CIF with Cartesian coordinates (molecules for state pictures) keeps the given positions', () => {
  const d = parseCIF(readFileSync(new URL('../public/examples/CO.cif', import.meta.url), 'utf8'));
  assert.equal(d.atoms.length, 2);
  const o = d.atoms.find(a => a.sym === 'O');
  assert.ok(Math.abs(o.x - 7.955581) < 1e-6 && Math.abs(o.y - 8.027765) < 1e-6 && Math.abs(o.z - 9.13895) < 1e-6);
  const skew = parseCIF('data_x\n_cell_length_a 5\n_cell_length_b 6\n_cell_length_c 7\n_cell_angle_alpha 80\n_cell_angle_beta 95\n_cell_angle_gamma 110\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_Cartn_x\n_atom_site_Cartn_y\n_atom_site_Cartn_z\nC1 C 1.1 2.2 3.3\n');
  const c = skew.atoms[0];
  assert.ok(Math.abs(c.x - 1.1) < 1e-9 && Math.abs(c.y - 2.2) < 1e-9 && Math.abs(c.z - 3.3) < 1e-9);
});
