import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkGroupSet, groupSetFile, isPwOutput, makeGroupSet, metalShell, pickFermi, readGroupLibrary, readGroupSetFile, readQeFermi, recipeOrbitals, writeGroupLibrary } from '../src/lib/pdosHelpers.js';
import { atomsWithin } from '../src/lib/pdosStructure.js';
import { cleanPdosState } from '../src/lib/pdosProject.js';

test('E_F from pw.x outputs: real runs, spin pair, insulator; nscf preferred', () => {
  const scf = readFileSync(new URL('../benchmarks/fixtures/qe-output/real/full_scf.out', import.meta.url), 'utf8');
  assert.ok(isPwOutput(scf));
  assert.deepEqual(readQeFermi(scf), { fermi: -2.2177, kind: 'scf', source: 'Fermi energy' });
  const relax = readQeFermi(readFileSync(new URL('../benchmarks/fixtures/qe-output/real/2NCB_Ag_vcrelax.out', import.meta.url), 'utf8'));
  assert.equal(relax.fermi, -1.8553); assert.equal(relax.kind, 'relax');   // the last value in the file
  const spin = readQeFermi('     Program PWSCF\n     Self-consistent Calculation\n     the spin up/dw Fermi energies are    -1.2000   -1.0000 ev\n');
  assert.equal(spin.fermi, -1.1); assert.equal(spin.up, -1.2);
  const ins = readQeFermi('     Program PWSCF\n     highest occupied, lowest unoccupied level (ev):     5.1234    6.2234\n');
  assert.equal(ins.fermi, 5.1234); assert.match(ins.source, /gap 1\.100/);
  const nscf = readQeFermi('     Program PWSCF\n     Band Structure Calculation\n     the Fermi energy is    -2.0100 ev\n');
  assert.equal(nscf.kind, 'nscf');
  assert.equal(pickFermi([nscf, { fermi: -2.2, kind: 'scf' }]).fermi, -2.01);
  assert.equal(readQeFermi('# energy  dos\n -1 0.2'), null); assert.equal(isPwOutput('#E (eV) ldos(E) pdos(E)'), false);
});

test('metal + first neighbours: shell from real distances, orbitals per side', () => {
  const s = { atomCount: 4, atoms: [{ el: 'Fe', cart: [0, 0, 0] }, { el: 'N', cart: [1.9, 0, 0] }, { el: 'C', cart: [4.5, 0, 0] }, { el: 'N', cart: [0, 2.0, 0] }], mat: [[20, 0, 0], [0, 20, 0], [0, 0, 20]] };
  s.atoms.forEach((a, i) => { a.index = i + 1; a.frac = a.cart.map(v => v / 20); });
  const r = metalShell(s, 'Fe', [1, 2, 3, 4], 2.5, (c, rad) => atomsWithin(s, c, rad, { includeCentres: false }));
  assert.deepEqual(r.centres, [1]); assert.deepEqual(r.shell, [2, 4]); assert.deepEqual(r.elements, ['N']);
  assert.deepEqual(recipeOrbitals('Fe', ['s', 'p', 'd']), { metal: ['d'], neighbour: ['p'] });
  assert.deepEqual(recipeOrbitals('Ce', ['s', 'p', 'd', 'f']).metal, ['f']);
  assert.deepEqual(recipeOrbitals('Fe', ['s']).neighbour, ['s']);
});

test('group library: fits only where the atoms are the same elements; file round trip; orbitals kept in projects', () => {
  const st = { atomCount: 3, atoms: [{ el: 'Fe' }, { el: 'N' }, { el: 'N' }] };
  const set = makeGroupSet('FeN4', [{ name: 'Fe', atoms: [1], colour: '#e69f00', plot: true, orbitals: ['d'] }, { name: 'N', atoms: [2, 3], colour: '#56b4e9' }], st);
  assert.equal(set.formula, 'FeN2'); assert.deepEqual(set.groups[1].elements, ['N', 'N']);
  assert.deepEqual(checkGroupSet(set, st), { ok: true, exact: true, problems: [] });
  assert.equal(checkGroupSet(set, { atomCount: 4, atoms: [...st.atoms, { el: 'C' }] }).exact, false);
  assert.equal(checkGroupSet(set, { atomCount: 3, atoms: [{ el: 'Co' }, { el: 'N' }, { el: 'N' }] }).ok, false);
  assert.equal(checkGroupSet(set, { atomCount: 2, atoms: st.atoms.slice(0, 2) }).ok, false);
  const back = readGroupSetFile(groupSetFile(set));
  assert.equal(back.groups[0].orbitals[0], 'd'); assert.throws(() => readGroupSetFile('{"a":1}'));
  const mem = new Map(), store = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.ok(writeGroupLibrary(store, [set])); assert.equal(readGroupLibrary(store)[0].name, 'FeN4');
  assert.deepEqual(readGroupLibrary({ getItem: () => 'oops' }), []);
  const clean = cleanPdosState({ groups: [{ id: 'g1', name: 'Fe', atoms: [1], colour: '#e69f00', plot: true, orbitals: ['d'] }] });
  assert.deepEqual(clean.groups[0].orbitals, ['d']);
});
