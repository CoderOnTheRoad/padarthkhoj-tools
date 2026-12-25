import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as moyo from '@spglib/moyo-wasm';
import OCL from 'openchemlib';
import { readStructure } from '../src/lib/structureFormats.js';
import { copyAtoms, deleteAtoms, findBonds, formula, isAllMetal, pasteAtoms, setBondHidden, setVacuum, supercell, vacuumInfo } from '../src/lib/builder/core.js';
import { buildSlab, findTerminations, parseMiller } from '../src/lib/builder/slab.js';
import { analyzeCrystal, moleculePointGroup, setMoyo } from '../src/lib/builder/symmetry.js';
import { carveCluster, completeShape, passivate } from '../src/lib/builder/passivate.js';
import { findMatches, reduce2D, strainOf } from '../src/lib/builder/hetero.js';
import { addHydrogens, cleanGeometry, fetchPubChem, moleculeFromSmiles, setOCL } from '../src/lib/builder/chem.js';
import { qeInputFor } from '../src/lib/builder/qe.js';
import { writeStructure } from '../src/lib/structureFormats.js';
import { placeMolecule, findSites } from '../src/lib/builder/sites.js';
import { MOLECULE_LIBRARY } from '../src/data/moleculeLibrary.js';

moyo.initSync({ module: fs.readFileSync(new URL('../node_modules/@spglib/moyo-wasm/moyo_wasm_bg.wasm', import.meta.url)) });
setMoyo(moyo);
OCL.Resources.registerFromNodejs();
setOCL(OCL);
const bulk = n => readStructure(`${n}.cif`, fs.readFileSync(new URL(`../benchmarks/fixtures/builder/bulk/${n}.cif`, import.meta.url), 'utf8'));

test('Miller indices: three or four numbers, reduced; i must be −(h + k)', () => {
  assert.deepEqual(parseMiller('2 2 2').hkl, [1, 1, 1]);
  assert.deepEqual(parseMiller('(1 0 -1 0)').hkl, [1, 0, 0]);
  assert.throws(() => parseMiller('1 1 1 1'), /i must be/);
  assert.throws(() => parseMiller('0 0 0'), /not a plane/);
});

test('slab: planes, vacuum, fixed layers, polarity, dipole-corrected QE input', () => {
  const s = buildSlab(bulk('Pt_fcc'), [1, 1, 1], { planes: 5, vacuum: 18, fixBottom: 2 });
  assert.equal(s.slabInfo.nPlanes, 5);
  assert.ok(Math.abs(vacuumInfo(s).vacuum - 18) < 1e-9);
  assert.equal(s.atoms.filter(a => a.move).length, 8);
  assert.deepEqual(s.pbc, [true, true, false]);
  const qe = qeInputFor(s, { dipole: true });
  assert.match(qe, /tefield = \.true\./); assert.match(qe, /dipfield = \.true\./); assert.match(qe, /edir = 3/);
  assert.match(qe, /K_POINTS automatic\n\s+\d+ \d+ 1/);
  assert.ok(findTerminations(bulk('NaCl_rs'), [1, 1, 1]).terminations.every(t => t.tasker.polar));
});

test('editing: supercell, vacuum, copy/paste with merging, delete, hidden bonds', () => {
  const si = bulk('Si_diamond');
  assert.equal(supercell(si, [[2, 0, 0], [0, 2, 0], [0, 0, 1]]).atoms.length, 32);
  assert.throws(() => supercell(si, [[1, 0, 0], [1, 0, 0], [0, 0, 1]]), /determinant 0/);
  const v = setVacuum(si, 12);
  assert.ok(Math.abs(vacuumInfo(v).vacuum - 12) < 1e-9);
  const clip = copyAtoms(si, [0, 1]);
  assert.equal(pasteAtoms(si, clip).merged, 2);
  assert.equal(deleteAtoms(si, [0]).atoms.length, 7);
  const b = findBonds(si)[0], hidden = setBondHidden(si, b, true);
  assert.equal(findBonds(hidden).length, findBonds(si).length - 1);
});

test('symmetry: space groups from moyo; molecular point groups', () => {
  assert.equal(analyzeCrystal(bulk('TiO2_rutile')).number, 136);
  assert.equal(analyzeCrystal(bulk('ZnO_wz')).number, 186);
  const w = MOLECULE_LIBRARY.find(e => e.id === 'c6h6').atoms.map(([el, x, y, z]) => ({ el, x, y, z }));
  assert.equal(moleculePointGroup(w).group, 'D6h');
});

test('clusters and passivation: Si35H36; shape completion for missing bonds', () => {
  const c = passivate(carveCluster(bulk('Si_diamond'), { type: 'sphere', radius: 5.6 }, { centre: { atom: 0 } }));
  assert.equal(formula(c.model.atoms), 'H36Si35');
  const d = completeShape([[0, 0, 1], [0.94, 0, -0.33]], 4);
  assert.equal(d.length, 2);
  d.forEach(u => assert.ok(Math.abs(u[0] * 0 + u[1] * 0 + u[2] * 1 - (-1 / 3)) < 0.05));
});

test('heterostructures: graphene/h-BN mismatch, reduced bases and strain', () => {
  const hex = a => ({ u: [a, 0], v: [-a / 2, a * Math.sqrt(3) / 2], area: a * a * Math.sqrt(3) / 2 });
  const m = findMatches(hex(2.464), hex(2.504), { maxStrain: 0.03, fold: 60 })[0];
  assert.equal(m.nA, 1);
  assert.ok(Math.abs(m.strain.max - (1 - 2.464 / 2.504)) < 1e-9);
  const r = reduce2D([1, 0], [5, 1]);
  assert.deepEqual(r.q.v, [0, 1]);
  assert.ok(Math.abs(strainOf([[1.02, 0], [0, 1.02]]).max - 0.02) < 1e-12);
});

test('molecules: SMILES to 3D, hydrogens, MMFF clean-up; PubChem with a fake network', async () => {
  const eth = moleculeFromSmiles('CCO');
  assert.equal(formula(eth.atoms), 'C2H6O');
  const bare = { ...eth, atoms: eth.atoms.filter(a => a.el !== 'H'), bonds: [{ i: 0, j: 1, order: 1 }, { i: 1, j: 2, order: 1 }] };
  const withH = addHydrogens(bare).model;
  assert.equal(formula(withH.atoms), 'C2H6O');
  const clean = cleanGeometry(withH);
  const d = (i, j) => Math.hypot(clean.model.atoms[i].x - clean.model.atoms[j].x, clean.model.atoms[i].y - clean.model.atoms[j].y, clean.model.atoms[i].z - clean.model.atoms[j].z);
  assert.ok(Math.abs(d(0, 1) - 1.51) < 0.03 && Math.abs(d(1, 2) - 1.42) < 0.03);
  const fake = async url => {
    if (url.includes('/property/')) return { ok: true, status: 200, json: async () => ({ PropertyTable: { Properties: [{ CID: 702, Title: 'Ethanol', MolecularFormula: 'C2H6O', SMILES: 'CCO' }] } }) };
    return { ok: false, status: 404, text: async () => '' };
  };
  const r = await fetchPubChem('ethanol', { fetchImpl: fake });
  assert.equal(r.cid, 702); assert.equal(formula(r.model.atoms), 'C2H6O'); assert.match(r.source, /built here/);
  // the source travels with the atoms and is written into every saved file
  assert.equal(r.sources[0].short, 'PubChem CID 702');
  const slab = buildSlab(bulk('Pt_fcc'), [1, 1, 1], { planes: 3, vacuum: 15 });
  const placed = placeMolecule(slab, r.model, findSites(slab)[0], { anchor: 2 }).model;
  assert.equal(placed.sources.length, 1);
  const copy = pasteAtoms(slab, copyAtoms(placed, placed.atoms.map((_, i) => i).slice(-3))).model;
  assert.equal(copy.sources[0].cid, 702);
  assert.match(writeStructure(placed, 'cif').text, /^# Source: PubChem CID 702 \(Ethanol\), https:\/\/pubchem\.ncbi\.nlm\.nih\.gov\/compound\/702, retrieved \d{4}-\d\d-\d\d/m);
  assert.match(writeStructure(placed, 'qe-in').text, /^ {2}! Source: PubChem CID 702/m);
  assert.match(writeStructure(placed, 'poscar').text.split('\n')[0], /source: PubChem CID 702/);
  assert.match(writeStructure(placed, 'xyz').text.split('\n')[1], /source="PubChem CID 702"/);
  assert.match(writeStructure(r.model, 'mol').text.split('\n')[2], /Source: PubChem CID 702/);
  assert.match(writeStructure(placed, 'xsf').text, /# Source: PubChem CID 702/);
  assert.doesNotMatch(writeStructure(slab, 'cif').text, /Source:/);
});

test('sites: a placed molecule takes its site and is not read as the surface', () => {
  const slab = buildSlab(bulk('Pt_fcc'), [1, 1, 1], { planes: 3, vacuum: 15 });
  const before = findSites(slab);
  assert.ok(before.length && before.every(s => !s.occupied));
  const top = before.find(s => s.type === 'top');
  const co = { atoms: [{ el: 'C', x: 0, y: 0, z: 0 }, { el: 'O', x: 0, y: 0, z: 1.13 }] };
  const placed = placeMolecule(slab, co, top, { anchor: 0 }).model;
  const after = findSites(placed);
  assert.equal(after.length, before.length);                     // CO does not become a new “top layer”
  assert.ok(after.every(s => s.elements === before.find(b => b.type === s.type).elements));
  const taken = after.filter(s => s.occupied);
  assert.equal(taken.length, 1); assert.equal(taken[0].type, 'top');
});

test('isAllMetal tells metals (left bare by “auto” passivation) from everything else', () => {
  assert.equal(isAllMetal(bulk('Pt_fcc')), true);
  assert.equal(isAllMetal({ atoms: [{ el: 'Ga' }, { el: 'As' }] }), false);
  assert.equal(isAllMetal({ atoms: [{ el: 'Ti' }, { el: 'O' }] }), false);
  assert.equal(isAllMetal({ atoms: [] }), false);
});
