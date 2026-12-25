import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadStructure, detectFormat } from '../src/lib/structureLoader.js';
import { summariseStructure, summaryCSV, composition } from '../src/lib/structureSummary.js';
import {
  createLocal, createShared, effectiveSettings, hasLocalSettings, removePairRule, setBondSetting, setPairRule, setSetting,
} from '../src/lib/galleryScope.js';

const POSCAR = `slab\n1.0\n8.0 0 0\n0 8.0 0\n0 0 20\nPt O H\n1 1 1\nDirect\n0 0 0.1\n0 0 0.2\n0 0 0.2485\n`;

test('loader reads CIF, POSCAR and QE output into one shape with degree-correct summaries', () => {
  assert.equal(detectFormat('POSCAR', POSCAR), 'poscar');
  const poscar = loadStructure('POSCAR', POSCAR);
  assert.equal(poscar.cifData.atoms.length, 3);
  assert.ok(Math.abs(poscar.cifData.atoms[1].fz - 0.2) < 1e-9);
  const cif = loadStructure('triclinic.cif', readFileSync('test/fixtures/triclinic.cif', 'utf8'));
  const out = loadStructure('run.out', readFileSync('test/fixtures/vc-relax.out', 'utf8'));
  assert.equal(cif.format, 'cif'); assert.equal(out.format, 'qe-out');
  const s = summariseStructure(poscar.cifData, { scale: 1.15 });
  assert.equal(s.formula, 'HOPt');
  assert.ok(Math.abs(s.cell.alpha - 90) < 1e-9);
  assert.ok(Math.abs(s.volume - 1280) < 1e-6);
  assert.equal(s.bonds['H–O'].count, 1);
  assert.throws(() => loadStructure('notes.txt', 'hello world'), /Unrecognised/);
  assert.equal(composition([{ sym: 'H' }, { sym: 'C' }, { sym: 'C' }, { sym: 'N' }]).formula, 'C2HN');
  const csv = summaryCSV([{ label: 'slab, OH', file: 'POSCAR', format: 'POSCAR', summary: s }]);
  assert.match(csv.split('\n')[0], /H–O count/);
  assert.match(csv.split('\n')[1], /"slab, OH"/);
});

test('"all structures" overrides per-structure settings; "this only" stays local', () => {
  const shared = createShared(), one = { local: createLocal() }, two = { local: createLocal() }, items = [one, two];
  setPairRule(shared, items, one, 'this', { a: 'C', b: 'C', min: 1.3, max: 1.6 });
  setSetting(shared, items, one, 'this', 'box', false);
  assert.equal(effectiveSettings(shared, one.local).box, false);
  assert.equal(effectiveSettings(shared, two.local).box, true);
  assert.equal(effectiveSettings(shared, one.local).bond.rules[0].scope, 'this');
  assert.equal(effectiveSettings(shared, two.local).bond.rules.length, 0);
  assert.ok(hasLocalSettings(one.local));
  // Same pair set for all: replaces the local C–C rule everywhere.
  setPairRule(shared, items, one, 'all', { a: 'C', b: 'C', min: 1.2, max: 1.7 });
  for (const item of items) {
    const rules = effectiveSettings(shared, item.local).bond.rules;
    assert.deepEqual(rules.map(r => [r.min, r.max, r.scope]), [[1.2, 1.7, 'all']]);
  }
  setSetting(shared, items, one, 'all', 'box', true);
  assert.equal(effectiveSettings(shared, one.local).box, true);
  setBondSetting(shared, items, two, 'this', 'scale', 1.3);
  assert.equal(effectiveSettings(shared, two.local).bond.scale, 1.3);
  assert.equal(effectiveSettings(shared, one.local).bond.scale, 1.15);
  removePairRule(shared, one, 'all', 'C', 'C');
  assert.equal(effectiveSettings(shared, one.local).bond.rules.length, 0);
  assert.throws(() => setPairRule(shared, items, one, 'all', { a: 'C', b: 'O', min: 2, max: 1 }), /Maximum/);
});

test('measurements use the nearest periodic image and transfer by atom number', async () => {
  const { measure, transferMeasurement, measurementsCSV } = await import('../src/lib/measurements.js');
  const { cifDataFromCartesian } = await import('../src/lib/structureLoader.js');
  const mat = [[10, 0, 0], [0, 10, 0], [0, 0, 10]];
  // O at x=0.5 and H at x=9.5 are 1 Å apart through the boundary.
  const cif = cifDataFromCartesian(mat, [{ sym: 'O', x: 0.5, y: 5, z: 5 }, { sym: 'H', x: 9.5, y: 5, z: 5 }, { sym: 'H', x: 0.5, y: 6, z: 5 }]);
  assert.ok(Math.abs(measure(cif, 'distance', [0, 1]).value - 1) < 1e-9);
  assert.ok(Math.abs(measure(cif, 'distance', [0, 1], false).value - 9) < 1e-9);
  assert.ok(Math.abs(measure(cif, 'angle', [1, 0, 2]).value - 90) < 1e-9);
  const square = cifDataFromCartesian(mat, [{ sym: 'C', x: 1, y: 1, z: 1 }, { sym: 'C', x: 2, y: 1, z: 1 }, { sym: 'C', x: 2, y: 2, z: 1 }, { sym: 'C', x: 1, y: 2, z: 1 }]);
  assert.ok(Math.abs(Math.abs(measure(square, 'dihedral', [0, 1, 2, 3]).value)) < 1e-9);
  assert.throws(() => measure(cif, 'angle', [0, 1]), /needs 3/);
  const stretched = cifDataFromCartesian(mat, [{ sym: 'O', x: 0.5, y: 5, z: 5 }, { sym: 'H', x: 9.3, y: 5, z: 5 }, { sym: 'H', x: 0.5, y: 6, z: 5 }]);
  const moved = transferMeasurement(cif, stretched, { type: 'distance', atoms: [0, 1], periodic: true });
  assert.ok(Math.abs(moved.value - 1.2) < 1e-9);
  const swapped = cifDataFromCartesian(mat, [{ sym: 'H', x: 0, y: 0, z: 0 }, { sym: 'O', x: 1, y: 0, z: 0 }]);
  assert.equal(transferMeasurement(cif, swapped, { type: 'distance', atoms: [0, 1], periodic: true }), null);
  const csv = measurementsCSV([{ label: 'a', file: 'a.cif', measurements: [{ name: 'd1', type: 'distance', value: 1, atomsText: 'O1–H2' }] }, { label: 'b', file: 'b.cif', measurements: [] }]);
  assert.match(csv, /d1 \(Å\),d1 atoms/);
  assert.match(csv, /1\.0000,O1–H2/);
});

test('element filter and supercell settings follow the scope rules', async () => {
  const { setElementMode, supercellCif } = await import('../src/lib/galleryScope.js');
  const { cifDataFromCartesian } = await import('../src/lib/structureLoader.js');
  const shared = createShared(), one = { local: createLocal() }, two = { local: createLocal() }, items = [one, two];
  setElementMode(shared, items, one, 'all', 'H', 'hide');
  assert.equal(effectiveSettings(shared, two.local).elements.H, 'hide');
  setElementMode(shared, items, one, 'this', 'H', 'show'); // local override of a shared hide
  assert.equal(effectiveSettings(shared, one.local).elements.H, undefined);
  assert.equal(effectiveSettings(shared, two.local).elements.H, 'hide');
  setElementMode(shared, items, one, 'all', 'H', 'fade'); // "all" replaces the local override
  assert.equal(effectiveSettings(shared, one.local).elements.H, 'fade');
  setSetting(shared, items, two, 'this', 'repeat', [2, 2, 1]);
  assert.deepEqual(effectiveSettings(shared, two.local).repeat, [2, 2, 1]);
  assert.deepEqual(effectiveSettings(shared, one.local).repeat, [1, 1, 1]);
  const cif = cifDataFromCartesian([[3, 0, 0], [0, 4, 0], [0, 0, 5]], [{ sym: 'C', x: 1, y: 1, z: 1 }, { sym: 'O', x: 2, y: 2, z: 2 }]);
  const big = supercellCif(cif, [2, 2, 1]);
  assert.equal(big.atoms.length, 8);
  assert.equal(big.cell.a, 6); assert.equal(big.mat[1][1], 8);
  assert.deepEqual([big.atoms[3].sym, big.atoms[3].x, big.atoms[3].y], ['O', 2, 6]); // copy (0,1,0) of atom 2
  assert.ok(Math.abs(big.atoms[3].fy - 0.75) < 1e-9);
  assert.deepEqual([big.atoms[5].sym, big.atoms[5].x], ['O', 5]); // copy (1,0,0)
  assert.equal(supercellCif(cif, [1, 1, 1]), cif);
});

test('gallery sessions round-trip and reject other files', async () => {
  const { buildSession, parseSession } = await import('../src/lib/gallerySession.js');
  const { cifDataFromCartesian } = await import('../src/lib/structureLoader.js');
  const cif = { ...cifDataFromCartesian([[3, 0, 0], [0, 3, 0], [0, 0, 3]], [{ sym: 'Pt', x: 0, y: 0, z: 0 }]), symmetry: 'junk' };
  const items = [{ id: 7, name: 'a.cif', label: 'slab', format: 'cif', cif, local: createLocal(), measurements: [{ id: 1, name: 'd1', type: 'distance', atoms: [0, 0], periodic: true, value: 3, atomsText: 'Pt1–Pt1' }] },
    { id: 9, name: 'b.cif', label: 'slab+OH', format: 'cif', cif, local: createLocal() }];
  const session = buildSession({ items, shared: createShared(), colours: { O: '#ff8800' }, descriptors: [{ name: 'a', kind: 'cell', params: { field: 'a' } }],
    view: { layout: 'grid' }, compare: { on: true, refId: 9, cutoff: 0.2 }, measureCounts: { d: 1 }, activeId: 9 });
  const back = parseSession(JSON.stringify(session));
  assert.equal(back.structures.length, 2);
  assert.equal(back.structures[0].label, 'slab');
  assert.equal(back.structures[0].cif.symmetry, undefined);
  assert.equal(back.structures[0].measurements[0].name, 'd1');
  assert.equal(back.view.activeIndex, 1); assert.equal(back.compare.refIndex, 1);
  assert.deepEqual(back.colours, { O: '#ff8800' });
  assert.throws(() => parseSession('{"format":"other"}'), /not a Structure Gallery session/);
  assert.throws(() => parseSession('nope'), /not valid JSON/);
});
