import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { atomsTitle, channelLabel, pdosCsvHeader, atomValues, bandMoments, bandRows, differenceCurve, rampColour, buildPerAtomFiles, parseSelectionManifest, perAtomFileName, selectionManifest, resolvePdosChannels, safeColumnName, atomNumbersToMeshes, atomsWithin, cellHeights, combinePicks, equivalentAtomNumbers, periodicDistance, symmetryModel, createPdosStore, detectPdosStructure, formatAtomRanges, matchStructureToPdos, meshesToAtomNumbers, parseSupercell, readPdosStructure, selectStoreRecords, sumStoreRecords, supercellAtoms } from '../src/lib/pdosStructure.js';
import { buildPdosExportFilename, pdosResultToCsv, parsePdosFile, parsePdosUpload, summarizePdosRecords, sumPdosRecords } from '../src/lib/pdosAnalysis.js';
import { createDatasetView, parseDosCsv, parseExportHeader } from '../src/lib/scientificDosPlot.js';
import { parseDelimited } from '../src/lib/dataImport.js';
import { BOHR } from '../src/lib/structureFormats.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

const QE_CRYSTAL = `&CONTROL
  calculation = 'scf', prefix = 'feo'
/
&SYSTEM
  ibrav = 0, nat = 3, ntyp = 2
/
&ELECTRONS
/
ATOMIC_SPECIES
Fe1 55.845 Fe.UPF
O   15.999 O.UPF
CELL_PARAMETERS angstrom
4.0 0.0 0.0
0.0 5.0 0.0
0.0 0.0 6.0
ATOMIC_POSITIONS crystal
Fe1 0.0 0.0 0.0
O   0.5 0.5 0.5
O   0.25 0.0 0.5 0 0 1
K_POINTS automatic
2 2 2 0 0 0
`;

test('QE input (crystal units, species labels) gives indexed atoms with fractional coordinates', () => {
  assert.equal(detectPdosStructure('feo_scf.in', QE_CRYSTAL), 'qe-in');
  const s = readPdosStructure('feo_scf.in', QE_CRYSTAL);
  assert.equal(s.atomCount, 3);
  assert.deepEqual(s.atoms.map(a => a.el), ['Fe', 'O', 'O']);
  assert.equal(s.atoms[0].label, 'Fe1');
  assert.deepEqual(s.atoms.map(a => a.index), [1, 2, 3]);
  close(s.atoms[1].cart[1], 2.5); close(s.atoms[2].cart[0], 1.0);
  close(s.atoms[2].frac[0], 0.25); close(s.atoms[2].frac[2], 0.5);
  assert.equal(s.formula, 'FeO2');
  close(s.cell.c, 6);
});

test('QE input in alat and bohr units', () => {
  const alat = QE_CRYSTAL.replace('ibrav = 0, nat = 3', 'ibrav = 1, celldm(1) = 10.0, nat = 3').replace(/CELL_PARAMETERS[\s\S]*?(?=ATOMIC_POSITIONS)/, '').replace('ATOMIC_POSITIONS crystal', 'ATOMIC_POSITIONS alat');
  const a = readPdosStructure('x.in', alat);
  close(a.atoms[1].cart[0], 0.5 * 10 * BOHR, 1e-9);
  close(a.atoms[1].frac[0], 0.5, 1e-12);
  const bohr = alat.replace('ATOMIC_POSITIONS alat', 'ATOMIC_POSITIONS bohr');
  const b = readPdosStructure('x.in', bohr);
  close(b.atoms[1].cart[0], 0.5 * BOHR, 1e-12);
});

test('POSCAR (Direct, selective dynamics) and CONTCAR (Cartesian, scaled)', () => {
  const poscar = ['Fe O', '1.0', '3 0 0', '0 3 0', '0 0 3', 'Fe O', '1 2', 'Selective dynamics', 'Direct', '0 0 0 F F F', '0.5 0.5 0.5 T T T', '0.5 0 0 T T F'].join('\n');
  assert.equal(detectPdosStructure('POSCAR', poscar), 'poscar');
  const p = readPdosStructure('POSCAR', poscar);
  assert.deepEqual(p.atoms.map(a => a.el), ['Fe', 'O', 'O']);
  close(p.atoms[1].cart[2], 1.5);
  const contcar = ['Fe O', '2.0', '1.5 0 0', '0 1.5 0', '0 0 1.5', 'Fe O', '1 2', 'Cartesian', '0 0 0', '0.75 0.75 0.75', '0.75 0 0'].join('\n');
  const c = readPdosStructure('CONTCAR', contcar);
  close(c.atoms[1].cart[0], 1.5); close(c.atoms[1].frac[0], 0.5);
  assert.equal(c.speciesOrder.join(' '), 'Fe O');
});

test('CIF: a P1 file reads cleanly; a symmetry-expanded file warns about atom order', () => {
  const p1 = readPdosStructure('rutile.cif', readFileSync(new URL('../benchmarks/fixtures/structure-formats/ase/rutile.cif', import.meta.url), 'utf8'));
  assert.equal(p1.format, 'cif'); assert.equal(p1.atomCount, 6);
  const sym = readPdosStructure('nacl.cif', readFileSync(new URL('./fixtures/nacl-symmetry.cif', import.meta.url), 'utf8'));
  assert.ok(sym.warnings.some(w => /symmetry operations/.test(w)));
});

test('PDOS and DOSCAR files are never taken for structures', () => {
  assert.equal(detectPdosStructure('calc.pdos_atm#1(Fe)_wfc#1(s)', '# E LDOS\n0 1 1\n'), null);
  assert.equal(detectPdosStructure('DOSCAR', '1 1 1 0\n'), null);
  assert.equal(detectPdosStructure('calc.pdos_tot', '0 1 1\n'), null);
  assert.equal(detectPdosStructure('notes.txt', 'hello'), null);
});

test('matching: species, atom numbers, VASP ion count and partial coverage', () => {
  const s = readPdosStructure('feo_scf.in', QE_CRYSTAL);
  const ok = matchStructureToPdos(s, [{ atomNumber: 1, species: 'Fe1' }, { atomNumber: 2, species: 'O' }, { atomNumber: 3, species: 'O' }]);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.speciesByAtom.get(1), 'Fe');
  const partial = matchStructureToPdos(s, [{ atomNumber: 1, species: 'Fe' }]);
  assert.equal(partial.status, 'ok');
  assert.ok(partial.info.some(line => /cover 1 of 3/.test(line)));
  const wrong = matchStructureToPdos(s, [{ atomNumber: 2, species: 'Fe' }]);
  assert.equal(wrong.status, 'error');
  assert.match(wrong.errors[0], /Atom 2 is Fe in the PDOS files but O/);
  const beyond = matchStructureToPdos(s, [{ atomNumber: 7, species: 'O' }]);
  assert.match(beyond.errors[0], /atom 7, but feo_scf.in has only 3 atoms/);
  const vasp = matchStructureToPdos(s, [{ atomNumber: 1, species: 'Unknown' }, { atomNumber: 2, species: 'Unknown' }], { sourceCode: 'VASP' });
  assert.match(vasp.errors[0], /has 3 atoms but the DOSCAR has 2 ions/);
  assert.equal(matchStructureToPdos(s, []).status, 'pending');
});

test('store sums equal sumPdosRecords and keep its grid errors', () => {
  const rows = (k, w) => Array.from({ length: 50 }, (_, i) => [(-2 + i * 0.1).toFixed(2), ...Array.from({ length: w }, (_, j) => ((i + 1) * (j + k + 1) * 0.01).toFixed(4))].join(' ')).join('\n');
  const records = [
    parsePdosFile('a.pdos_atm#1(Fe)_wfc#1(s)', rows(1, 2)),
    parsePdosFile('a.pdos_atm#1(Fe)_wfc#2(d)', rows(2, 6)),
    parsePdosFile('a.pdos_atm#2(O)_wfc#1(s)', rows(3, 2)),
    parsePdosFile('a.pdos_atm#2(O)_wfc#2(p)', rows(4, 4)),
    parsePdosFile('a.pdos_atm#3(O)_wfc#2(p)', rows(5, 4)),
  ];
  const store = createPdosStore(records);
  const chosen = selectStoreRecords(store, [1, 3], ['s', 'd', 'p']);
  assert.deepEqual(chosen.map(r => r.filename), ['a.pdos_atm#1(Fe)_wfc#1(s)', 'a.pdos_atm#1(Fe)_wfc#2(d)', 'a.pdos_atm#3(O)_wfc#2(p)']);
  assert.deepEqual(sumStoreRecords(store, chosen, { fermiEnergy: -0.3 }), sumPdosRecords(chosen, { fermiEnergy: -0.3 }));
  assert.deepEqual(sumStoreRecords(store, records), sumPdosRecords(records));
  const shifted = parsePdosFile('b.pdos_atm#4(O)_wfc#1(s)', rows(1, 2).replace(/^-2\.00/, '-2.50'));
  const store2 = createPdosStore([...records, shifted]);
  assert.throws(() => sumStoreRecords(store2, [records[0], shifted]), /incompatible energy grid/);
  const spin = parsePdosFile('c.pdos_atm#5(O)_wfc#1(s)', rows(1, 4)); // spin: LDOS↑ LDOS↓ s↑ s↓
  assert.throws(() => sumStoreRecords(createPdosStore([records[0], spin]), [records[0], spin]), /cannot be summed/);
});

test('real VASP fixture: POSCAR matches its DOSCAR and supplies the species', () => {
  const dir = new URL('../benchmarks/fixtures/dos-pipeline/vasp-real/nonspin-001/', import.meta.url);
  const s = readPdosStructure('POSCAR', readFileSync(new URL('POSCAR', dir), 'utf8'));
  const doscar = parsePdosUpload('DOSCAR', readFileSync(new URL('DOSCAR', dir), 'utf8'));
  const atoms = summarizePdosRecords(doscar.records).atoms;
  const m = matchStructureToPdos(s, atoms, { sourceCode: 'VASP' });
  assert.equal(m.status, 'ok');
  assert.equal(s.atomCount, 18);
  assert.equal(m.speciesByAtom.get(1), s.atoms[0].el);
});

test('supercell for picking: images map back to the structure atom', () => {
  const s = readPdosStructure('feo_scf.in', QE_CRYSTAL);
  assert.deepEqual(parseSupercell('2x2x1'), [2, 2, 1]);
  assert.deepEqual(parseSupercell('3'), [3, 3, 3]);
  assert.deepEqual(parseSupercell('2 × 1 × 2'), [2, 1, 2]);
  assert.throws(() => parseSupercell('5x1x1'), /1 to 4/);
  const sc = supercellAtoms(s, [2, 1, 2]);
  assert.equal(sc.imageCount, 4);
  assert.equal(sc.atoms.length, 12);
  // the home cell comes first, in file order
  assert.deepEqual(sc.atoms.slice(0, 3).map(a => a.unique), [0, 1, 2]);
  assert.deepEqual(sc.atoms.slice(0, 3).map(a => a.image), [[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  // an image is the atom shifted by a lattice vector; supercell fractions stay in [0, 1)
  const img = sc.atoms.find(a => a.unique === 1 && a.image.join() === '1,0,1');
  close(img.cx, 2 + 4); close(img.cz, 3 + 6); close(img.x, 0.75); close(img.z, 0.75); close(img.y, 0.5);
  close(sc.mat[0][0], 8); close(sc.mat[2][2], 12); close(sc.mat[1][1], 5);
});

test('mesh indices ↔ atom numbers, and compact atom ranges', () => {
  assert.deepEqual(meshesToAtomNumbers([0, 4, 5, 8, 2], 3), [1, 2, 3]);
  assert.deepEqual(meshesToAtomNumbers([4, 7], 3), [2]);
  assert.deepEqual(atomNumbersToMeshes([2, 3], 3, 2), [1, 2, 4, 5]);
  assert.deepEqual(atomNumbersToMeshes([4], 3, 2), []);
  // invert over all images = the other atoms (what the tool rail's Invert relies on)
  const picked = atomNumbersToMeshes([2], 3, 4), all = Array.from({ length: 12 }, (_, i) => i);
  assert.deepEqual(meshesToAtomNumbers(all.filter(i => !picked.includes(i)), 3), [1, 3]);
  assert.equal(formatAtomRanges([9, 1, 2, 3, 7, 10, 11, 3]), '1-3, 7, 9-11');
  assert.equal(formatAtomRanges([]), '');
});

// Brute-force reference: every image within ±4 cells.
function bruteDistance(mat, fi, fj) {
  let best = Infinity;
  for (let i = -4; i <= 4; i += 1) for (let j = -4; j <= 4; j += 1) for (let k = -4; k <= 4; k += 1) {
    const f = [fj[0] - fi[0] + i, fj[1] - fi[1] + j, fj[2] - fi[2] + k];
    const v = [0, 1, 2].map(r => mat[r][0] * f[0] + mat[r][1] * f[1] + mat[r][2] * f[2]);
    best = Math.min(best, Math.hypot(...v));
  }
  return best;
}

test('periodic distances: nearest image, also in a strongly skewed cell', () => {
  const cubic = [[4, 0, 0], [0, 4, 0], [0, 0, 4]];
  close(periodicDistance(cubic, [0.05, 0, 0], [0.95, 0, 0]), 0.4);
  const h = cellHeights(cubic); close(h[0], 4); close(h[2], 4);
  // triclinic, gamma ≈ 20°: plain rounding of the fractional difference is not enough here
  const skew = [[5, 5 * Math.cos(Math.PI / 9), 0.7], [0, 5 * Math.sin(Math.PI / 9), 0.4], [0, 0, 6]];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 300; n += 1) {
    const a = [rnd(), rnd(), rnd()], b = [rnd(), rnd(), rnd()];
    close(periodicDistance(skew, a, b, 3), bruteDistance(skew, a, b), 1e-9);
  }
});

test('atoms within a radius: periodic, element filter, centres, errors', () => {
  const s = readPdosStructure('feo_scf.in', QE_CRYSTAL); // Fe(0,0,0), O(2,2.5,3), O(1,0,3) in a 4×5×6 Å box
  const near = atomsWithin(s, [1], 3.2);
  assert.deepEqual(near.map(x => x.atomNumber), [1, 3]);
  close(near[1].distance, Math.hypot(1, 0, 3));
  const wide = atomsWithin(s, [1], 4.5, { includeCentres: false });
  assert.deepEqual(wide.map(x => x.atomNumber), [3, 2]);
  close(wide[1].distance, Math.hypot(2, 2.5, 3));
  assert.deepEqual(atomsWithin(s, [1], 4.5, { elements: ['Fe'] }).map(x => x.atomNumber), [1]);
  // two centres: each atom keeps its nearest centre
  const both = atomsWithin(s, [2, 3], 0.5);
  assert.deepEqual(both.map(x => x.atomNumber).sort(), [2, 3]);
  assert.throws(() => atomsWithin(s, [], 2), /centre atom/);
  assert.throws(() => atomsWithin(s, [1], -1), /radius/);
  // a periodic neighbour across the cell face: Fe at x = 0 and an O at x = 3.8 Å are 0.2 Å apart
  const edge = readPdosStructure('edge.in', QE_CRYSTAL.replace('O   0.5 0.5 0.5', 'O   0.95 0.0 0.0'));
  const e = atomsWithin(edge, [1], 0.5, { includeCentres: false });
  assert.deepEqual(e.map(x => x.atomNumber), [2]); close(e[0].distance, 0.2);
});

test('equivalent sites from moyo orbits, and combining picks', () => {
  // orbits[i] = representative (0-based) of atom i
  const orbits = [0, 0, 2, 2, 2, 5];
  assert.deepEqual(equivalentAtomNumbers(orbits, [2]), [1, 2]);
  assert.deepEqual(equivalentAtomNumbers(orbits, [4, 6]), [3, 4, 5, 6]);
  assert.deepEqual(equivalentAtomNumbers([], [3]), [3]);
  assert.deepEqual(combinePicks([1, 2, 5], [5, 7], 'add'), [1, 2, 5, 7]);
  assert.deepEqual(combinePicks([1, 2, 5], [5, 7], 'remove'), [1, 2]);
  assert.deepEqual(combinePicks([1, 2, 5], [7, 5], 'replace'), [5, 7]);
});

test('equivalent sites with moyo on real cells: rutile Ti and O orbits', async () => {
  const fs = await import('node:fs');
  const moyo = await import('@spglib/moyo-wasm');
  moyo.initSync({ module: fs.readFileSync(new URL('../node_modules/@spglib/moyo-wasm/moyo_wasm_bg.wasm', import.meta.url)) });
  const { setMoyo, analyzeCrystal } = await import('../src/lib/builder/symmetry.js');
  setMoyo(moyo);
  const rutile = readPdosStructure('rutile.cif', readFileSync(new URL('../benchmarks/fixtures/structure-formats/ase/rutile.cif', import.meta.url), 'utf8'));
  const data = analyzeCrystal(symmetryModel(rutile), 0.01);
  assert.equal(data.number, 136);
  const ti = rutile.atoms.filter(a => a.el === 'Ti').map(a => a.index), o = rutile.atoms.filter(a => a.el === 'O').map(a => a.index);
  assert.deepEqual(equivalentAtomNumbers(data.orbits, [ti[0]]), ti);
  assert.deepEqual(equivalentAtomNumbers(data.orbits, [o[0]]), o);
});

test('cumulative curves: total, per orbital, components and spin views (QE, spin-polarised)', () => {
  // s file: E LDOSup LDOSdw s_up s_dw ; p file: E LDOSup LDOSdw pz_up pz_dw px_up px_dw py_up py_dw
  const sRows = '-1 1 2 1 2\n0 3 4 3 4\n', pRows = '-1 6 3 1 .5 2 1 3 1.5\n0 9 6 2 1 3 2 4 3\n';
  const records = [
    parsePdosFile('a.pdos_atm#1(Fe)_wfc#1(s)', sRows), parsePdosFile('a.pdos_atm#1(Fe)_wfc#2(p)', pRows),
    parsePdosFile('a.pdos_atm#2(Fe)_wfc#1(s)', sRows),
  ];
  const store = createPdosStore(records);
  const r = resolvePdosChannels(store, records, { curves: { total: true, orbital: true, component: false } });
  assert.deepEqual(Object.keys(r.channels), ['total_up', 'total_down', 's_up', 's_down', 'p_up', 'p_down']);
  assert.deepEqual(r.channels.s_up, [2, 6]);            // two s files
  assert.deepEqual(r.channels.p_down, [3, 6]);          // the p file's LDOS_dw
  assert.deepEqual(r.channels.total_up, [8, 15]);       // s + p
  assert.equal(r.hasComponents, true);
  const c = resolvePdosChannels(store, records, { curves: { total: false, orbital: false, component: true } });
  assert.deepEqual(Object.keys(c.channels), ['s_up', 's_down', 'pz_up', 'pz_down', 'px_up', 'px_down', 'py_up', 'py_down']);
  // the m components of p add up to the p LDOS here
  assert.deepEqual(c.channels.pz_up.map((v, i) => v + c.channels.px_up[i] + c.channels.py_up[i]), r.channels.p_up);
  const up = resolvePdosChannels(store, records, { spin: 'up' });
  assert.deepEqual(Object.keys(up.channels), ['total_up', 's_up', 'p_up']); assert.equal(up.spinMode, 'up-only');
  const sum = resolvePdosChannels(store, records, { spin: 'sum' });
  assert.deepEqual(Object.keys(sum.channels), ['total', 's', 'p']); assert.deepEqual(sum.channels.p, [9, 15]); assert.equal(sum.spinMode, 'non-spin');
  assert.throws(() => resolvePdosChannels(store, records, { curves: {} }), /at least one kind/);
  // the total equals the old sum's LDOS (same atoms and orbitals)
  const old = sumPdosRecords(records);
  assert.deepEqual(r.channels.total_up, old.channels.LDOS_up);
});

test('cumulative curves from VASP DOSCAR: l-resolved has no components; lm-resolved does', () => {
  const lText = ['2 2 1 0', '1 1 1 1 1', '0', 'CAR', 'X', '10 -10 2 4.5 1', '-1 1 0', '0 2 0',
    '10 -10 2 4.5 1', '-1 1 2 3', '0 4 5 6', '10 -10 2 4.5 1', '-1 1 1 1', '0 1 1 1'].join('\n');
  const l = parsePdosUpload('DOSCAR', lText).records;
  const ls = createPdosStore(l);
  const r = resolvePdosChannels(ls, l, { curves: { total: true, orbital: true, component: true } });
  assert.equal(r.hasComponents, false);
  assert.deepEqual(Object.keys(r.channels), ['total', 's', 'p', 'd']);
  assert.deepEqual(r.channels.p, [3, 6]); assert.deepEqual(r.channels.total, [9, 18]);
  assert.deepEqual(Object.keys(resolvePdosChannels(ls, l, { curves: { component: true } }).channels), ['s', 'p', 'd']);
  const real = parsePdosUpload('DOSCAR', readFileSync(new URL('../benchmarks/fixtures/dos-pipeline/vasp-real/nonspin-001/DOSCAR', import.meta.url), 'utf8')).records;
  const rs = createPdosStore(real);
  const picked = selectStoreRecords(rs, [1, 2, 13], ['s', 'p', 'd']);
  const res = resolvePdosChannels(rs, picked, { curves: { total: true, orbital: true, component: true } });
  const old = sumPdosRecords(picked);
  // per-orbital curves equal the old summed channels; total = their sum
  for (const o of res.orbitals) {
    const expect = Object.keys(old.channels).filter(name => name === o || name.startsWith(o)).reduce((acc, name) => acc.map((v, i) => v + old.channels[name][i]), new Array(old.energy.length).fill(0));
    res.channels[o].forEach((v, i) => close(v, expect[i], 1e-9));
  }
  res.channels.total.forEach((v, i) => close(v, res.orbitals.reduce((acc, o) => acc + res.channels[o][i], 0), 1e-9));
  assert.equal(safeColumnName('pyridinic N, site 2'), 'pyridinic_N_site_2');
});

test('cumulative export: file name and a CSV the DOS Plotter reads', () => {
  const src = ['full.pdos_atm#12(N)_wfc#2(p)'];
  assert.equal(buildPdosExportFilename({ sourceFilenames: src, selectionMode: 'visual', atomNumbers: [14, 12, 13, 20], orbitals: ['p', 's'] }), 'full_atoms_12-14_20_p_s_pdos.csv');
  const many = Array.from({ length: 40 }, (_, i) => i * 3 + 1);
  assert.equal(buildPdosExportFilename({ sourceFilenames: src, selectionMode: 'visual', atomNumbers: many, orbitals: ['p'], spin: 'up' }), 'full_atoms_40atoms_p_up_pdos.csv');
  assert.equal(buildPdosExportFilename({ sourceFilenames: src, selectionMode: 'visual', groupsOnly: true, orbitals: ['p'] }), 'full_groups_p_pdos.csv');
  // the old names stay as they were
  assert.equal(buildPdosExportFilename({ sourceFilenames: ['DOSCAR'], selectionMode: 'manual', atomNumbers: [1, 4, 7], orbitals: ['p', 'd'], extension: 'png' }), 'DOSCAR_atoms_1_4_7_p_d_pdos.png');
  const sRows = '-1 1 2 1 2\n0 3 4 3 4\n', pRows = '-1 6 3 1 .5 2 1 3 1.5\n0 9 6 2 1 3 2 4 3\n';
  const records = [parsePdosFile('a.pdos_atm#1(Fe)_wfc#1(s)', sRows), parsePdosFile('a.pdos_atm#1(Fe)_wfc#2(p)', pRows)];
  const r = resolvePdosChannels(createPdosStore(records), records, { curves: { total: true, orbital: true, component: true } });
  const dataset = parseDosCsv(pdosResultToCsv(r), 'x.csv');
  assert.equal(dataset.spinMode, 'spin');
  assert.deepEqual(Object.keys(dataset.channels), Object.keys(r.channels));
  assert.deepEqual(dataset.channels.total_up, r.channels.total_up);
});

test('per-atom export: names, one CSV per atom that adds up to the cumulative sum, selection.json round trip', () => {
  assert.equal(perAtomFileName({ label: 'Fe1', orbitals: ['d'], spinView: 'mirror', spinPolarised: true }), 'Fe1_d_spin.csv');
  assert.equal(perAtomFileName({ label: 'N12', orbitals: ['s', 'p'], spinView: 'up', spinPolarised: true }), 'N12_s_p_up.csv');
  assert.equal(perAtomFileName({ label: 'O5', orbitals: ['p'], spinPolarised: false }), 'O5_p.csv');
  const sRows = '-1 1 2 1 2\n0 3 4 3 4\n', pRows = '-1 6 3 1 .5 2 1 3 1.5\n0 9 6 2 1 3 2 4 3\n';
  const records = [
    parsePdosFile('a.pdos_atm#1(Fe)_wfc#1(s)', sRows), parsePdosFile('a.pdos_atm#1(Fe)_wfc#2(p)', pRows),
    parsePdosFile('a.pdos_atm#2(O)_wfc#1(s)', sRows), parsePdosFile('a.pdos_atm#2(O)_wfc#2(p)', pRows),
  ];
  const store = createPdosStore(records);
  const curves = { total: true, orbital: true, component: false };
  const plan = [{ atomNumber: 1, label: 'Fe1', orbitals: ['s', 'p'] }, { atomNumber: 2, label: 'O2', orbitals: ['p'] }, { atomNumber: 3, label: 'X3', orbitals: [] }];
  const { files, skipped } = buildPerAtomFiles(store, plan, { fermiEnergy: 0.5, curves, spinView: 'mirror', toCsv: pdosResultToCsv, meta: { structure: 'x.in' } });
  assert.deepEqual(files.map(f => f.name), ['Fe1_s_p_spin.csv', 'O2_p_spin.csv']);
  assert.deepEqual(skipped, [3]);
  assert.deepEqual(files[1].columns, ['total_up', 'total_down', 'p_up', 'p_down']);
  assert.match(files[0].text, /^# PDOS of one atom: Fe1 \(atom 1\)$/m);
  assert.match(files[0].text, /^# energy reference subtracted \(eV\): 0.5$/m);
  // the DOS Plotter reads each file; per-atom totals add up to the cumulative total of the same orbitals
  const a = parseDosCsv(files[0].text, files[0].name), b = parseDosCsv(files[1].text, files[1].name);
  assert.equal(a.spinMode, 'spin'); assert.deepEqual(a.energy, [-1.5, -0.5]);
  const all = resolvePdosChannels(store, [records[0], records[1], records[3]], { fermiEnergy: 0.5, curves });
  assert.deepEqual(a.channels.total_up.map((v, i) => v + b.channels.total_up[i]), all.channels.total_up);
  // selection.json
  const m = selectionManifest({ structure: { filename: 'x.in', formula: 'FeO', atomCount: 2 }, sources: ['a'], fermiEnergy: 0.5, curves, spinView: 'up', plan: plan.slice(0, 2), picked: [1, 2], groups: [{ name: 'metal', atoms: [1], colour: '#e69f00', plot: true }] });
  const back = parseSelectionManifest(JSON.stringify(m));
  assert.deepEqual(back.picked, [1, 2]); assert.equal(back.spinView, 'up'); assert.equal(back.fermiEnergy, 0.5);
  assert.deepEqual(back.atoms, [{ atom: 1, orbitals: ['s', 'p'] }, { atom: 2, orbitals: ['p'] }]);
  assert.deepEqual(back.groups, [{ name: 'metal', atoms: [1], colour: '#e69f00', plot: true }]);
  assert.throws(() => parseSelectionManifest('{"a":1}'), /not a PDOS selection/);
  assert.throws(() => parseSelectionManifest('nope'), /could not be read/);
});

test('band moments: Gaussian centre, width, area, filling; window clipping', () => {
  const energy = Array.from({ length: 4001 }, (_, i) => -20 + i * 0.01);
  const gauss = (mu, sig, A) => energy.map(e => A * Math.exp(-((e - mu) ** 2) / (2 * sig * sig)) / (sig * Math.sqrt(2 * Math.PI)));
  const g = bandMoments(energy, gauss(-2.5, 0.8, 3));
  close(g.area, 3, 1e-6); close(g.centre, -2.5, 1e-6); close(g.width, 0.8, 1e-5); close(g.filling, 0.999111, 1e-5);        // Φ(2.5 / 0.8): the tail above E_F is empty
  const sym = bandMoments(energy, gauss(0, 1, 1));
  close(sym.filling, 0.5, 1e-6); close(sym.below, 0.5, 1e-6);
  // a window cuts the curve: the moments are of the part inside
  const half = bandMoments(energy, gauss(0, 1, 1), { eMin: 0, eMax: 20 });
  close(half.area, 0.5, 1e-6); close(half.centre, Math.sqrt(2 / Math.PI), 1e-4); close(half.below, 0, 1e-12);
  // spin-down drawn below zero counts with its size
  close(bandMoments(energy, gauss(-1, 0.5, 2).map(v => -v)).centre, -1, 1e-6);
  assert.equal(bandMoments(energy, energy.map(() => 0)).centre, null);
});

test('band moments agree with the Orbital Metrics tool on a real QE d file', async () => {
  const { calculateOrbitalMetric, parseOrbitalMetricsCsv } = await import('../src/lib/orbitalMetrics.js');
  const text = readFileSync(new URL('../benchmarks/fixtures/orbital-metrics/qe-real/2NCB_Fe.pdos_atm%2329(Fe)_wfc%233(d)', import.meta.url), 'utf8');
  const records = [parsePdosFile('2NCB_Fe.pdos_atm#29(Fe)_wfc#3(d)', text)];
  const store = createPdosStore(records);
  const r = resolvePdosChannels(store, records, { fermiEnergy: -1.746, curves: { orbital: true } });
  const rows = bandRows(r, {});
  const up = rows.find(x => x.curve === 'd' && x.spin === 'up');
  const dataset = parseOrbitalMetricsCsv(pdosResultToCsv(r), 'fe.csv');
  const ref = calculateOrbitalMetric(dataset, { type: 'centre', sourceName: 'd_up', rangeEnabled: false });
  close(up.centre, ref.value, 1e-9);
  const occ = bandMoments(r.energy, r.channels.d_up, { eMax: 0 });
  const refOcc = calculateOrbitalMetric(dataset, { type: 'centre', sourceName: 'd_up', rangeEnabled: true, xMin: r.energy[0], xMax: 0 });
  close(occ.centre, refOcc.value, 1e-9);
  assert.deepEqual([...new Set(rows.map(x => x.spin))], ['up', 'down', 'both']);
});

test('atom values for colouring, the colour ramp, and the difference curve', () => {
  const sRows = '-1 1 2 1 2\n0 3 4 3 4\n1 1 1 1 1\n', pRows = '-1 6 3 1 .5 2 1 3 1.5\n0 9 6 2 1 3 2 4 3\n1 2 2 1 1 .5 .5 .5 .5\n';
  const records = [parsePdosFile('a.pdos_atm#1(Fe)_wfc#1(s)', sRows), parsePdosFile('a.pdos_atm#1(Fe)_wfc#2(p)', pRows), parsePdosFile('a.pdos_atm#2(O)_wfc#1(s)', sRows)];
  const store = createPdosStore(records);
  const win = atomValues(store, [1, 2, 3], ['s', 'p'], { mode: { kind: 'window', eMin: -1, eMax: 1 } });
  assert.deepEqual([...win.keys()], [1, 2]);                       // atom 3 has no files
  close(win.get(2), bandMoments([-1, 0, 1], [3, 7, 2]).area);    // s up + down
  close(atomValues(store, [2], ['s'], { mode: { kind: 'ef', delta: 0.5 } }).get(2), 5.875, 1e-12); // mean over ±0.5 eV: ((5+7)/2·0.5 + (7+4.5)/2·0.5) / 1
  assert.equal(rampColour(0, false), '#ff864a'); assert.equal(rampColour(1, false), '#643c2c');
  assert.equal(rampColour(0, true), '#875038'); assert.equal(rampColour(1, true), '#ffd3ad');
  const a = { values: [4, 6], up: [2, 3], down: [2, 3] }, b = { values: [1, 1], up: [0.5, 0.5], down: [0.5, 0.5] };
  assert.deepEqual(differenceCurve(a, b).values, [3, 5]);
  assert.deepEqual(differenceCurve(a, b, { perAtom: true, atomsA: 2, atomsB: 1 }).up, [0.5, 1]);
});

test('export header: legend labels, titles, and the DOS Plotter / Data Plotter reading it', () => {
  assert.equal(channelLabel('p_up'), 'p ↑');
  assert.equal(channelLabel('total_down'), 'total ↓');
  assert.equal(channelLabel('dxy_up'), 'd_{xy} ↑');
  assert.equal(channelLabel('dx2-y2'), 'd_{x^2-y^2}');
  assert.equal(channelLabel('f3_down'), 'f_{3} ↓');
  assert.equal(channelLabel('group_all_N_up', { group_all_N: 'all N' }), 'all N ↑');
  assert.equal(atomsTitle(['N12', 'N14'], ['N', 'N']), 'N12, N14');
  assert.equal(atomsTitle(['N12', 'N14', 'C3', 'C4'], ['N', 'N', 'C', 'C']), '4 atoms (N2 C2)');
  const header = pdosCsvHeader({ title: 'N12 · s, p', facts: { orbitals: ['s', 'p'], spin: 'mirror', 'energy reference subtracted (eV)': -3.2 }, columns: ['total_up', 'total_down', 'pz_up', 'group_all_N_up'], names: { group_all_N: 'all N' } });
  const csv = `${header}\nEnergy_eV,total_up,total_down,pz_up,group_all_N_up\n-1,1,2,3,4\n0,2,3,4,5\n`;
  const { meta, labels } = parseExportHeader(csv);
  assert.equal(meta.padarthkhoj, 'pdos-export v1'); assert.equal(meta.title, 'N12 · s, p'); assert.equal(meta.orbitals, 's, p'); assert.equal(meta['energy reference subtracted (eV)'], '-3.2');
  assert.equal(labels.pz_up, 'p_{z} ↑');
  const d = parseDosCsv(csv, 'N12_s_p_spin.csv');
  assert.equal(d.name, 'N12 · s, p'); assert.equal(d.filename, 'N12_s_p_spin.csv'); assert.equal(d.spinMode, 'spin');
  const view = createDatasetView(d);
  assert.equal(view.channelStyles.total_up.label, 'total ↑'); assert.equal(view.channelStyles.group_all_N_up.label, 'all N ↑');
  // a CSV without a header loads as before
  const plain = createDatasetView(parseDosCsv('Energy_eV,d_up,d_down\n-1,2,1\n0,3,2\n', 'Fe.csv'));
  assert.equal(plain.name, 'Fe'); assert.equal(plain.channelStyles.d_up.label, 'd_up');
  // the Data Plotter skips the # lines and finds the five columns
  const table = parseDelimited(csv, { header: 'auto' });
  assert.equal(table.columns.length, 5); assert.equal(table.headerRows, 1); assert.equal(table.columns[1].name, 'total_up'); assert.equal(table.columns[1].values.length, 2);
});

test('band moments include the component curves, listed under their orbital', () => {
  const sRows = '-1 1 2 1 2\n0 3 4 3 4\n1 1 1 1 1\n', pRows = '-1 6 3 1 .5 2 1 3 1.5\n0 9 6 2 1 3 2 4 3\n1 2 2 1 1 .5 .5 .5 .5\n';
  const records = [parsePdosFile('a.pdos_atm#1(Fe)_wfc#1(s)', sRows), parsePdosFile('a.pdos_atm#1(Fe)_wfc#2(p)', pRows)];
  const store = createPdosStore(records);
  const r = resolvePdosChannels(store, records, { curves: { total: true, orbital: true, component: true } });
  const rows = bandRows(r, {});
  const order = [...new Set(rows.map(x => x.curve))];
  assert.equal(order[0], 'total'); assert.equal(order[1], 's'); assert.equal(order[2], 'p');
  const comps = order.slice(3);
  assert.equal(comps.length, 3); assert.ok(comps.every(c => c.startsWith('p') && c !== 'p'));
  for (const spin of ['up', 'down', 'both']) {
    const area = c => rows.find(x => x.curve === c && x.spin === spin).area;
    close(comps.reduce((a, c) => a + area(c), 0), area('p'), 1e-12);
  }
  // components only: s (no m split) stands for itself, then the p parts
  const only = bandRows(resolvePdosChannels(store, records, { curves: { component: true } }), {});
  assert.deepEqual([...new Set(only.map(x => x.curve))], ['s', ...comps]);
});
