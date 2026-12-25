import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cifDataFromCartesian } from '../src/lib/structureLoader.js';
import {
  buildDescriptorTemplate, cleanName, descriptorsCSV, evaluateDescriptors, evaluateFormula, neighbourPairs, parseDescriptorTemplate,
} from '../src/lib/descriptors.js';

// Simple cubic perovskite ABO3 (a = 4 Å): B–O = 2.0 Å (6 per B), A–O = 2.83 Å (12 per A).
const a = 4, mat = [[a, 0, 0], [0, a, 0], [0, 0, a]];
const perovskite = cifDataFromCartesian(mat, [
  { sym: 'Sr', x: 0, y: 0, z: 0 }, { sym: 'Ti', x: 2, y: 2, z: 2 },
  { sym: 'O', x: 2, y: 2, z: 0 }, { sym: 'O', x: 2, y: 0, z: 2 }, { sym: 'O', x: 0, y: 2, z: 2 },
]);
const bond = { visible: true, scale: 1.15, skipMetalMetal: null, rules: [] };
const near = (actual, expected, tol = 1e-6) => assert.ok(Math.abs(actual - expected) < tol, `${actual} ≠ ${expected}`);

test('built-in descriptors give textbook values for a perovskite', () => {
  const r = evaluateDescriptors([
    { name: 'V', kind: 'cell', params: { field: 'volume' } },
    { name: 'xO', kind: 'fraction', params: { element: 'O' } },
    { name: 'TiO', kind: 'bond', params: { a: 'Ti', b: 'O', stat: 'mean' } },
    { name: 'CN_Ti', kind: 'cn', params: { element: 'Ti', neighbor: 'O', stat: 'mean' } },
    { name: 'TiO6', kind: 'neighbors', params: { center: 'Ti', neighbor: 'O', cutoff: 2.1, stat: 'countMean' } },
    { name: 'SrO12', kind: 'neighbors', params: { center: 'Sr', neighbor: 'O', cutoff: 3.0, stat: 'countMean' } },
    { name: 'dSrTi', kind: 'nearest', params: { a: 'Sr', b: 'Ti' } },
    { name: 'strain', kind: 'formula', params: { expr: '(TiO - 1.95) / 1.95 * 100' } },
    { name: 'bad', kind: 'cn', params: { element: 'Co', stat: 'mean' } },
  ], { cif: perovskite, bond });
  near(r.V.value, 64); near(r.xO.value, 60); near(r.TiO.value, 2); near(r.CN_Ti.value, 6);
  near(r.TiO6.value, 6); near(r.SrO12.value, 12); near(r.dSrTi.value, Math.sqrt(12));
  near(r.strain.value, (2 - 1.95) / 1.95 * 100);
  assert.match(r.bad.error, /no Co/);
});

test('surface descriptors, GCN and RMSD', () => {
  // Two-layer square slab with one O adsorbate on top; c = 20 Å.
  const slabMat = [[2.5, 0, 0], [0, 2.5, 0], [0, 0, 20]];
  const slab = cifDataFromCartesian(slabMat, [{ sym: 'Pt', x: 0, y: 0, z: 2 }, { sym: 'Pt', x: 1.25, y: 1.25, z: 4 }, { sym: 'O', x: 1.25, y: 1.25, z: 6 }]);
  const moved = cifDataFromCartesian(slabMat, [{ sym: 'Pt', x: 0, y: 0, z: 2 }, { sym: 'Pt', x: 1.25, y: 1.25, z: 4 }, { sym: 'O', x: 1.25, y: 1.25, z: 6.3 }]);
  const structures = [{ id: 1, cif: slab }, { id: 2, cif: moved }];
  const r = evaluateDescriptors([
    { name: 'h', kind: 'height', params: { adsorbate: 'O', surface: 'Pt' } },
    { name: 'vac', kind: 'vacuum', params: {} },
    { name: 'corr', kind: 'corrugation', params: { element: 'Pt' } },
    { name: 'rmsd', kind: 'rmsd', params: { ref: 1, stat: 'rmsd' } },
    { name: 'maxd', kind: 'rmsd', params: { ref: 1, stat: 'max' } },
    { name: 'gcn', kind: 'gcn', params: { atom: 2, cnMax: 12 } },
  ], { cif: moved, bond, structures });
  near(r.h.value, 2.3); near(r.vac.value, 15.7); near(r.corr.value, 2);
  near(r.rmsd.value, Math.sqrt(0.09 / 3)); near(r.maxd.value, 0.3);
  assert.ok(Number.isFinite(r.gcn.value));
  // Periodic neighbour search finds images beyond the minimum image in a small cell.
  const pairs = neighbourPairs(slab, 2.6).filter(({ i, j }) => i === 0 && j === 0);
  assert.equal(pairs.length, 4); // 4 in-plane periodic copies at 2.5 Å
});

test('formula parser is safe and supports functions and precedence', () => {
  assert.equal(evaluateFormula('2^3^2 - -1 + max(1, sqrt(16))', {}), 517);
  assert.equal(evaluateFormula('abs(x - 3) * 2', { x: 1 }), 4);
  assert.throws(() => evaluateFormula('alert(1)', {}), /unknown function/);
  assert.throws(() => evaluateFormula('y + 1', {}), /unknown name/);
  assert.throws(() => evaluateFormula('1 +', {}), /end of formula/);
});

test('descriptor templates round-trip and CSV includes definitions', () => {
  const defs = [{ name: 'CN_Co', kind: 'cn', params: { element: 'Co', stat: 'mean' } }];
  const parsed = parseDescriptorTemplate(JSON.stringify(buildDescriptorTemplate('Paper set', defs)));
  assert.equal(parsed.name, 'Paper set');
  assert.deepEqual(parsed.descriptors, defs);
  assert.throws(() => parseDescriptorTemplate('{}'), /No “descriptors”/);
  assert.equal(cleanName('d Co-N (Å)'), 'd_Co_N');
  const csv = descriptorsCSV(defs, [{ label: 's1', file: 's1.cif', results: { CN_Co: { value: 4 } } }]);
  assert.match(csv, /^#,label,file,CN_Co\n1,s1,s1\.cif,4\n/);
  assert.match(csv, /# CN_Co: Coordination number of an element/);
});

test('compare: matching by number, by position, periodic wrap and new atoms', async () => {
  const { compareStructures, movedCount } = await import('../src/lib/structureCompare.js');
  const m = [[10, 0, 0], [0, 10, 0], [0, 0, 10]];
  const ref = cifDataFromCartesian(m, [{ sym: 'Pt', x: 0.05, y: 5, z: 5 }, { sym: 'Pt', x: 5, y: 5, z: 5 }]);
  // Atom 1 moves across the periodic boundary by 0.1 Å (to x = 9.95); atom 2 moves 0.3 Å.
  const relaxed = cifDataFromCartesian(m, [{ sym: 'Pt', x: 9.95, y: 5, z: 5 }, { sym: 'Pt', x: 5, y: 5, z: 5.3 }]);
  const r = compareStructures(relaxed, ref);
  assert.equal(r.mode, 'index');
  near(r.atoms[0].d, 0.1); near(r.atoms[1].d, 0.3); near(r.stats.max, 0.3);
  assert.equal(movedCount(r, 0.2), 1);
  // Same slab with an O adsorbate inserted first: matched by position, O is "new".
  const withO = cifDataFromCartesian(m, [{ sym: 'O', x: 5, y: 5, z: 7 }, { sym: 'Pt', x: 5, y: 5, z: 5.3 }, { sym: 'Pt', x: 9.95, y: 5, z: 5 }]);
  const r2 = compareStructures(withO, ref);
  assert.equal(r2.mode, 'nearest');
  assert.deepEqual(r2.newAtoms, [0]);
  assert.equal(r2.atoms[1].refIndex, 1); assert.equal(r2.atoms[2].refIndex, 0);
  near(r2.atoms[1].d, 0.3);
  assert.deepEqual(r2.missing, []);
  // Descriptor uses the same matching.
  const d = evaluateDescriptors([
    { name: 'n_new', kind: 'rmsd', params: { ref: 1, stat: 'new' } },
    { name: 'n_moved', kind: 'rmsd', params: { ref: 1, stat: 'moved', cutoff: 0.2 } },
  ], { cif: withO, bond, structures: [{ id: 1, cif: ref }] });
  assert.equal(d.n_new.value, 1); assert.equal(d.n_moved.value, 1);
});
