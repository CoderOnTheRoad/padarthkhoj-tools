import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BOHR, HARTREE, cellParameters, detectFormat, guessBonds, lossesFor, needsBox, qeBravais, readStructure,
  writeStructure, SAVE_FORMATS, elementOf,
} from '../src/lib/structureFormats.js';
import { loadStructure } from '../src/lib/structureLoader.js';

const ex = name => fs.readFileSync(new URL(`../public/examples/${name}`, import.meta.url), 'utf8');
const close = (a, b, tol = 1e-5, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} ≠ ${b}`);
const volume = m => Math.abs(m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]));

test('every format round-trips a crystal (cell and positions)', () => {
  const src = readStructure('rutile.cif', ex('rutile.cif'));
  for (const f of SAVE_FORMATS) {
    if (f.key === 'mol') continue;
    const { text, ext } = writeStructure(src, f.key);
    const back = readStructure(`x${ext}`, text);
    assert.equal(back.atoms.length, src.atoms.length, f.key);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) close(back.mat[i][k], src.mat[i][k], 1e-5, `${f.key} cell`);
    // POSCAR reorders by element; rutile is already grouped (Ti then O)
    src.atoms.forEach((a, i) => { close(back.atoms[i].x, a.x, 1e-5, f.key); close(back.atoms[i].z, a.z, 1e-5, f.key); assert.equal(back.atoms[i].el, a.el); });
  }
});

test('pw.x Bravais lattices have the right volumes and shapes', () => {
  const a = 10, b = 1.3, c = 1.7;   // celldm(1) bohr, b/a, c/a
  const A = a * BOHR, B = b * A, C = c * A;
  close(volume(qeBravais(1, { 1: a })), A ** 3, 1e-9);
  close(volume(qeBravais(2, { 1: a })), A ** 3 / 4, 1e-9);
  close(volume(qeBravais(3, { 1: a })), A ** 3 / 2, 1e-9);
  close(volume(qeBravais(-3, { 1: a })), A ** 3 / 2, 1e-9);
  close(volume(qeBravais(4, { 1: a, 3: c })), A * A * C * Math.sqrt(3) / 2, 1e-9);
  close(volume(qeBravais(6, { 1: a, 3: c })), A * A * C, 1e-9);
  close(volume(qeBravais(7, { 1: a, 3: c })), A * A * C / 2, 1e-9);
  close(volume(qeBravais(8, { 1: a, 2: b, 3: c })), A * B * C, 1e-9);
  for (const ib of [9, -9, 91, 11]) close(volume(qeBravais(ib, { 1: a, 2: b, 3: c })), A * B * C / 2, 1e-9, `ibrav ${ib}`);
  close(volume(qeBravais(10, { 1: a, 2: b, 3: c })), A * B * C / 4, 1e-9);
  const cg = 0.2, sg = Math.sqrt(1 - cg * cg);
  close(volume(qeBravais(12, { 1: a, 2: b, 3: c, 4: cg })), A * B * C * sg, 1e-9);
  close(volume(qeBravais(-12, { 1: a, 2: b, 3: c, 5: cg })), A * B * C * sg, 1e-9);
  close(volume(qeBravais(13, { 1: a, 2: b, 3: c, 4: cg })), A * B * C * sg / 2, 1e-9);
  close(volume(qeBravais(-13, { 1: a, 2: b, 3: c, 5: cg })), A * B * C * sg / 2, 1e-9);
  // Trigonal: three equal vectors at angle acos(celldm(4)), both settings
  for (const ib of [5, -5]) {
    const p = cellParameters(qeBravais(ib, { 1: a, 4: 0.3 }));
    close(p.a, A, 1e-9); close(p.b, A, 1e-9); close(p.c, A, 1e-9);
    for (const ang of [p.alpha, p.beta, p.gamma]) close(Math.cos(ang * Math.PI / 180), 0.3, 1e-9, `ibrav ${ib}`);
  }
  // Triclinic: celldm(4) = cos α, (5) = cos β, (6) = cos γ
  const t = cellParameters(qeBravais(14, { 1: a, 2: b, 3: c, 4: 0.1, 5: -0.2, 6: 0.3 }));
  close(Math.cos(t.alpha * Math.PI / 180), 0.1, 1e-9); close(Math.cos(t.beta * Math.PI / 180), -0.2, 1e-9); close(Math.cos(t.gamma * Math.PI / 180), 0.3, 1e-9);
  close(t.b, B, 1e-9); close(t.c, C, 1e-9);
});

const qe = (system, positions, extra = '') => `&CONTROL\n calculation='relax'\n/\n&SYSTEM\n ${system}\n nat=2, ntyp=2\n ecutwfc=30\n/\n&ELECTRONS\n/\n&IONS\n/\nATOMIC_SPECIES\n Fe1 55.845 Fe.pbe.UPF\n O 15.999 O.pbe.UPF\n${extra}${positions}\nK_POINTS automatic\n 4 4 4 0 0 0\n`;

test('QE input: A/B/C, celldm, species labels and if_pos', () => {
  const pos = 'ATOMIC_POSITIONS crystal\n Fe1 0.0 0.0 0.0 0 0 0\n O 0.5 0.5 0.5\n';
  const m1 = readStructure('a.in', qe("ibrav=4, A=3.0, C=5.0", pos));
  const p = cellParameters(m1.mat);
  close(p.a, 3); close(p.c, 5); close(p.gamma, 120, 1e-6);
  assert.equal(m1.atoms[0].el, 'Fe'); assert.equal(m1.atoms[0].label, 'Fe1'); assert.equal(m1.speciesLabels, true);
  assert.deepEqual(m1.atoms[0].move, [false, false, false]); assert.deepEqual(m1.atoms[1].move, [true, true, true]);
  assert.equal(m1.moveAxes, 'cartesian');
  const m2 = readStructure('b.in', qe("ibrav=4, celldm(1)=5.669178, celldm(3)=1.6666667", pos));
  close(cellParameters(m2.mat).a, 3, 1e-5);
  // alat positions, Fortran 1.0d0 numbers, comments
  const m3 = readStructure('c.in', qe("ibrav=1, celldm(1)=10.0d0 ! cubic", 'ATOMIC_POSITIONS alat\n Fe1 0.0 0.0 0.0\n O 0.5d0 0 0\n'));
  close(m3.atoms[1].x, 5 * BOHR, 1e-9);
  // Written back: species labels, masses, pseudopotentials and if_pos are kept
  const out = writeStructure(m1, 'qe-in').text;
  assert.match(out, /Fe1\s+55\.8450\s+Fe\.pbe\.UPF/); assert.match(out, /0 0 0\n/);
  const back = readStructure('d.in', out);
  assert.deepEqual(back.atoms.map(a => a.label), ['Fe1', 'O']); assert.deepEqual(back.atoms[0].move, [false, false, false]);
  assert.throws(() => readStructure('e.in', qe("ibrav=0", pos)), /CELL_PARAMETERS/);
  assert.throws(() => readStructure('f.in', qe("ibrav=1, celldm(1)=10, space_group=225", 'ATOMIC_POSITIONS crystal_sg\n Fe1 0 0 0\n O 0.5 0.5 0.5\n')), /crystal_sg/);
  assert.throws(() => readStructure('g.in', qe("ibrav=1, celldm(1)=10, A=5", pos)), /both celldm and A/);
});

test('POSCAR: selective dynamics, VASP 4 names, negative scale', () => {
  const p5 = 'test\n1.0\n 4 0 0\n 0 4 0\n 0 0 4\n Na Cl\n 1 1\nSelective dynamics\nDirect\n 0 0 0 F F F\n 0.5 0.5 0.5 T T F\n';
  const m = readStructure('POSCAR', p5);
  assert.deepEqual(m.atoms[1].move, [true, true, false]); assert.equal(m.moveAxes, 'lattice');
  const back = readStructure('POSCAR', writeStructure(m, 'poscar').text);
  assert.deepEqual(back.atoms.map(a => a.move), m.atoms.map(a => a.move));
  // if_pos from POSCAR into QE (aligned cell: no warning)
  assert.ok(!lossesFor(m, 'qe-in').some(l => l.level === 'changed' && /fix/i.test(l.text)));
  const v4 = 'Na Cl\n-64.0\n 1 0 0\n 0 1 0\n 0 0 1\n 1 1\nCartesian\n 0 0 0\n 0.5 0.5 0.5\n';
  const m4 = readStructure('CONTCAR', v4);
  assert.deepEqual(m4.atoms.map(a => a.el), ['Na', 'Cl']);
  close(volume(m4.mat), 64, 1e-9);
  close(m4.atoms[1].x, 2, 1e-9);   // Cartesian rows are scaled by the same factor (4 Å here)
  assert.throws(() => readStructure('POSCAR', v4.replace('Na Cl', 'my system')), /VASP 4/);
});

test('fixed atoms: skewed cells warn when only some directions are fixed', () => {
  const pos = 'ATOMIC_POSITIONS crystal\n Fe1 0.0 0.0 0.0 1 1 0\n O 0.5 0.5 0.5\n';
  const m = readStructure('a.in', qe("ibrav=4, A=3.0, C=5.0", pos));
  assert.ok(lossesFor(m, 'poscar').some(l => l.level === 'changed' && /skewed/.test(l.text)));
  assert.ok(lossesFor(m, 'xsf').some(l => l.level === 'lost' && /Fixed-atom/.test(l.text)));
  const x = readStructure('m.xyz', writeStructure(m, 'xyz').text);
  assert.deepEqual(x.atoms[0].move, [true, true, false]);
  assert.ok(lossesFor(m, 'poscar').some(l => /Species labels/.test(l.text)));
});

test('XSF: crystal with forces, molecule, animation', () => {
  const x = 'CRYSTAL\nPRIMVEC\n 3 0 0\n 0 3 0\n 0 0 3\nPRIMCOORD\n 2 1\n 26 0 0 0 0.01 0 0\n 8 1.5 1.5 1.5 0 0 -0.02\n';
  const m = readStructure('a.xsf', x);
  assert.equal(m.atoms[0].el, 'Fe'); close(m.atoms[0].force[0], 0.01 * HARTREE, 1e-9);
  const back = readStructure('b.xsf', writeStructure(m, 'xsf').text);
  close(back.atoms[1].force[2], -0.02 * HARTREE, 1e-7);
  const ext = readStructure('c.xyz', writeStructure(m, 'xyz').text);
  close(ext.atoms[1].force[2], -0.02 * HARTREE, 1e-6); close(ext.mat[2][2], 3);
  const mol = readStructure('d.xsf', 'MOLECULE\nATOMS\n C 0 0 0\n O 0 0 1.128\n');
  assert.equal(mol.mat, null); assert.ok(needsBox(mol, 'cif'));
  const anim = readStructure('e.axsf', 'ANIMSTEPS 2\nCRYSTAL\nPRIMVEC\n 3 0 0\n 0 3 0\n 0 0 3\nPRIMCOORD 1\n 1 1\n H 0 0 0\nPRIMCOORD 2\n 1 1\n H 1 1 1\n');
  assert.equal(anim.frames, 2); close(anim.atoms[0].x, 1);
  const slab = readStructure('f.xsf', x.replace('CRYSTAL', 'SLAB'));
  assert.deepEqual(slab.pbc, [true, true, false]);
  assert.match(writeStructure(slab, 'xsf').text, /^SLAB$/m);
});

test('XYZ: plain multi-frame and extended XYZ', () => {
  const m = readStructure('a.xyz', '2\nfirst\nC 0 0 0\nO 0 0 1.2\n2\nsecond\nC 0 0 0\nO 0 0 1.13\n');
  assert.equal(m.frames, 2); close(m.atoms[1].z, 1.13); assert.equal(m.mat, null);
  const e = readStructure('b.xyz', '1\nLattice="4 0 0 0 5 0 0 0 6" Properties=species:S:1:pos:R:3 pbc="T T F"\nSi 1 2 3\n');
  close(e.mat[1][1], 5); assert.deepEqual(e.pbc, [true, true, false]);
  assert.match(writeStructure(e, 'xyz').text, /pbc="T T F"/);
});

test('MOL: bonds kept, molecules made whole, V3000 beyond 999 atoms', () => {
  const mol = 'CO2\n  test\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.1600    0.0000    0.0000 O   0  0\n   -1.1600    0.0000    0.0000 O   0  0\n  1  2  2  0\n  1  3  2  0\nM  END\n';
  const m = readStructure('a.mol', mol);
  assert.deepEqual(m.bonds.map(b => b.order), [2, 2]);
  const back = readStructure('b.mol', writeStructure(m, 'mol').text);
  assert.deepEqual(back.bonds, m.bonds);
  assert.ok(lossesFor(m, 'cif').some(l => /bond orders/.test(l.text)));
  // CO split across the cell edge comes out whole in MOL
  const split = readStructure('c.xyz', '2\nLattice="10 0 0 0 10 0 0 0 10" Properties=species:S:1:pos:R:3\nC 9.6 5 5\nO 0.73 5 5\n');
  const { atoms, bonds } = guessBonds(split);
  assert.equal(bonds.length, 1); close(Math.abs(atoms[1].x - atoms[0].x), 1.13, 1e-9);
  // An endless network (a NaCl layer) cannot be one finite molecule: the cut bonds are reported
  const layer = readStructure('POSCAR', 'NaCl\n1.0\n 5.64 0 0\n 0 5.64 0\n 0 0 20\n Na Cl\n 2 2\nDirect\n 0 0 0.1\n 0.5 0.5 0.1\n 0.5 0 0.1\n 0 0.5 0.1\n');
  assert.ok(guessBonds(layer).cut > 0);
  assert.ok(lossesFor(layer, 'mol').some(l => /across the cell edge/.test(l.text)));
  const big = { ...split, atoms: Array.from({ length: 1000 }, (_, i) => ({ el: 'He', x: (i % 10) * 3, y: Math.floor(i / 10) % 10 * 3, z: Math.floor(i / 100) * 3 })), mat: null, bonds: [] };
  const v3 = writeStructure(big, 'mol').text;
  assert.match(v3, /V3000/); assert.equal(readStructure('d.mol', v3).atoms.length, 1000);
});

test('molecules get a box for formats that need a cell', () => {
  const m = readStructure('a.xyz', '2\nCO\nC 0 0 0\nO 0 0 1.13\n');
  const cif = writeStructure(m, 'cif', { vacuum: 5 }).text;
  const back = readStructure('b.cif', cif);
  close(back.mat[2][2], 11.13, 1e-5); close(back.mat[0][0], 10, 1e-5);
  assert.match(writeStructure(m, 'qe-in').text, /K_POINTS gamma/);
  const { cifData, notices } = loadStructure('a.xyz', '2\nCO\nC 0 0 0\nO 0 0 1.13\n');
  assert.equal(cifData.atoms.length, 2); assert.ok(notices.some(n => /box/.test(n)));
  assert.throws(() => loadStructure('a.xyz', '2\nCO\nC 0 0 0\nO 0 0 1.13\n', { molecules: false }), /needs a crystal/);
});

test('formats are recognised from their contents', () => {
  assert.equal(detectFormat('file.txt', ex('rutile.cif')), 'cif');
  assert.equal(detectFormat('file.txt', ex('halfc1_scf.in')), 'qe-in');
  assert.equal(detectFormat('job.txt', ex('2NCB_Ag_vcrelax.out')), 'qe-out');
  assert.equal(detectFormat('a.txt', 'CRYSTAL\nPRIMVEC\n1 0 0\n0 1 0\n0 0 1\nPRIMCOORD\n1 1\nH 0 0 0\n'), 'xsf');
  assert.equal(detectFormat('a.txt', '1\n\nH 0 0 0\n'), 'xyz');
  assert.equal(detectFormat('a.txt', 'x\n\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0 0.0 0.0 H\nM  END\n'), 'mol');
  assert.equal(detectFormat('a.txt', 'Si\n1.0\n5 0 0\n0 5 0\n0 0 5\nSi\n1\nDirect\n0 0 0\n'), 'poscar');
  assert.equal(elementOf('FE'), 'Fe'); assert.equal(elementOf('Co2'), 'Co'); assert.equal(elementOf('C1'), 'C'); assert.equal(elementOf(8), 'O');
});

test('QE output: final geometry, forces and the shared loader', () => {
  const r = loadStructure('2NCB_Ag_vcrelax.out', ex('2NCB_Ag_vcrelax.out'));
  assert.equal(r.format, 'qe-out'); assert.equal(r.model.atoms.length, r.cifData.atoms.length);
  const p = cellParameters(r.model.mat);
  close(p.a, r.cifData.cell.a, 1e-5);
  assert.ok(lossesFor(r.model, 'cif').some(l => /geometry is saved/.test(l.text)));
});
