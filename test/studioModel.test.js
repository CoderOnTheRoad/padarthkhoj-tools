import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyTemplate, atomValues, buildDisplayAtoms, buildTemplate, colourMap, coordinationNumbers, createState, findStudioBonds,
  History, normaliseStructure, parseTemplate, parseValues, planeNormal, polyhedraList, resolveAtom, resolveBond, selectWithin,
} from '../src/lib/studioModel.js';

const rutile = () => {
  const a = 4.594, c = 2.959, u = 0.3048;
  const atoms = [['Ti', 0, 0, 0], ['Ti', 0.5, 0.5, 0.5], ['O', u, u, 0], ['O', 1 - u, 1 - u, 0], ['O', 0.5 + u, 0.5 - u, 0.5], ['O', 0.5 - u, 0.5 + u, 0.5]];
  return normaliseStructure({ mat: [[a, 0, 0], [0, a, 0], [0, 0, c]], atoms: atoms.map(([el, fx, fy, fz]) => ({ el, fx, fy, fz })) }, 'rutile');
};

test('display atoms: supercell, boundary copies and cuts', () => {
  const s = rutile(), st = createState();
  assert.equal(buildDisplayAtoms(s, { ...st.global, boundary: false }).length, 6);
  // Ti at the origin gets 7 extra copies (faces, edges, corner); the two O at z = 0 get a c-face copy each
  assert.equal(buildDisplayAtoms(s, st.global).length, 6 + 7 + 2);
  assert.equal(buildDisplayAtoms(s, { ...st.global, boundary: false, repeat: [2, 2, 3] }).length, 6 * 12);
  const cut = buildDisplayAtoms(s, { ...st.global, boundary: false, repeat: [1, 1, 2], cut: { height: { on: true, min: -0.1, max: 1 }, plane: { on: false } } });
  assert.ok(cut.every(a => a.z <= 1) && cut.length === 3);
  const n = planeNormal(s.mat, [0, 0, 1]);
  assert.ok(Math.abs(n[2] - 1) < 1e-12);
});

test('bonds and coordination: Ti is 6-coordinated in rutile', () => {
  const s = rutile(), st = createState();
  assert.deepEqual(coordinationNumbers(s, st.global).slice(0, 2), [6, 6]);
  assert.deepEqual(coordinationNumbers(s, st.global).slice(2), [3, 3, 3, 3]);
  const atoms = buildDisplayAtoms(s, { ...st.global, repeat: [2, 2, 2] });
  const bonds = findStudioBonds(atoms, st.global);
  assert.ok(bonds.every(b => b.d > 1.8 && b.d < 2.1));
  // Hiding the Ti–O pair removes every bond
  assert.equal(findStudioBonds(atoms, st.global, { 'O|Ti': { hidden: true } }).length, 0);
  const looks = atoms.map(a => resolveAtom(a, st));
  const st2 = { ...st, global: { ...st.global, polyhedra: { elements: ['Ti'], complete: true, opacity: 0.5 } } };
  const cn = coordinationNumbers(s, st.global);
  const polys = polyhedraList(atoms, bonds, looks, st2.global, cn);
  assert.ok(polys.length >= 1 && polys.every(p => p.ligands.length === 6));
});

test('atom looks: element and atom overrides, focus, hidden atoms drop bonds', () => {
  const s = rutile(), st = createState();
  const atoms = buildDisplayAtoms(s, st.global);
  st.elements.O = { colour: '#00ff00', scale: 0.5 };
  st.atoms[atoms[0].key] = { colour: '#123456', style: 'stick', hidden: false, highlight: true };
  const l0 = resolveAtom(atoms[0], st), lo = resolveAtom(atoms.find(a => a.el === 'O'), st);
  assert.equal(l0.colour, '#123456'); assert.equal(l0.style, 'stick'); assert.ok(l0.highlight);
  assert.equal(lo.colour, '#00ff00');
  st.global.focus = { on: true, fade: 0.2 };
  assert.equal(resolveAtom(atoms.find(a => a.el === 'O'), st).opacity, 0.2);
  assert.equal(resolveAtom(atoms[0], st).opacity, 1);
  st.atoms[atoms[0].key].hidden = true;
  const looks = atoms.map(a => resolveAtom(a, st)), bonds = findStudioBonds(atoms, st.global);
  const b = bonds.find(x => x.a === 0 || x.b === 0);
  assert.equal(resolveBond(b, atoms, looks, st), null);
});

test('colour by height, value files, selection helpers', () => {
  const s = rutile(), st = createState(); st.global.colourBy.mode = 'z';
  const atoms = buildDisplayAtoms(s, st.global);
  const v = atomValues('z', s, atoms, [], st.global);
  assert.equal(v.min, 0); assert.ok(Math.abs(v.max - 2.959) < 1e-9);
  assert.equal(colourMap('viridis', 0), '#440154'); assert.equal(colourMap('viridis', 1), '#fde725');
  assert.deepEqual(parseValues('1 0.5\n3 -0.2', 4).map(x => (Number.isFinite(x) ? x : null)), [0.5, null, -0.2, null]);
  assert.deepEqual([...parseValues('0.1\n0.2\n0.3', 3)], [0.1, 0.2, 0.3]);
  // a text heading must not shift the values
  assert.deepEqual([...parseValues('charge\n1.5\n-0.7', 2)], [1.5, -0.7]);
  // "index element value"
  assert.deepEqual([...parseValues('1 Ti 1.5\n2 O -0.7', 2)], [1.5, -0.7]);
  // Bader ACF.dat: use the CHARGE column, not the last one
  const acf = parseValues(`    #         X           Y           Z       CHARGE      MIN DIST   ATOMIC VOL
 ----------------------------------------------------------------
    1    0.0000    0.0000    0.0000    10.2100     1.0500    12.3000
    2    2.3000    2.3000    1.4800     6.9000     0.9000    14.1000
 ----------------------------------------------------------------
    VACUUM CHARGE:               0.0000
    NUMBER OF ELECTRONS:        40.0000`, 2);
  assert.deepEqual([...acf], [10.21, 6.9]); assert.equal(acf.columnName, 'CHARGE');
  assert.ok(selectWithin(atoms, new Set([0]), 2.1).size > 1);
});

test('templates round-trip and history undo/redo', () => {
  const st = createState(); st.global.finish = 'matte'; st.elements.Ti = { colour: '#abcdef' };
  const tpl = parseTemplate(JSON.stringify(buildTemplate('mine', st)));
  const applied = applyTemplate(createState(), tpl, 6);
  assert.equal(applied.global.finish, 'matte'); assert.equal(applied.elements.Ti.colour, '#abcdef');
  assert.equal(applied.global.cell.show, true); // missing keys filled with defaults
  const h = new History(); h.push({ a: 1 }); h.push({ a: 2 }); h.push({ a: 3 });
  assert.deepEqual(h.undo(), { a: 2 }); assert.deepEqual(h.undo(), { a: 1 }); assert.equal(h.undo(), null);
  assert.deepEqual(h.redo(), { a: 2 });
});

test('slab cells: flat (hkl) faces, same atom count, correct layer spacing', async () => {
  const { slabCell } = await import('../src/lib/studioModel.js');
  const a = 5.6402, nacl = normaliseStructure({ mat: [[a, 0, 0], [0, a, 0], [0, 0, a]], atoms: [[0, 0, 0, 'Na'], [0, 0.5, 0.5, 'Na'], [0.5, 0, 0.5, 'Na'], [0.5, 0.5, 0, 'Na'], [0.5, 0.5, 0.5, 'Cl'], [0.5, 0, 0, 'Cl'], [0, 0.5, 0, 'Cl'], [0, 0, 0.5, 'Cl']].map(([fx, fy, fz, el]) => ({ el, fx, fy, fz })) });
  for (const hkl of [[1, 1, 1], [1, 1, 0], [0, 0, 1], [2, 1, 0], [2, 2, 2]]) {
    const s = slabCell(nacl, hkl);
    assert.equal(s.atoms.length, 8);
    const red = hkl.map(v => v / (hkl.includes(2) && hkl.every(x => x % 2 === 0) ? 2 : 1));
    assert.ok(Math.abs(s.slab.layerSpacing - a / Math.hypot(...red)) < 1e-9, `${hkl}`);
    // in-plane vectors are perpendicular to the plane normal
    const n = s.slab.normal, col = k => [0, 1, 2].map(r => s.mat[r][k]);
    [0, 1].forEach(k => assert.ok(Math.abs(col(k).reduce((t, v, i) => t + v * n[i], 0)) < 1e-9));
  }
  // Rutile (110): 6 atoms per layer cell, displayed slab of 3 layers × 2 × 2
  const s = rutile(), st = createState();
  const sl = slabCell(s, [1, 1, 0]);
  const atoms = buildDisplayAtoms(sl, { ...st.global, boundary: false }, { repeat: [2, 2, 3] });
  assert.equal(atoms.length, 6 * 12);
  const heights = atoms.map(x => x.x * sl.slab.normal[0] + x.y * sl.slab.normal[1] + x.z * sl.slab.normal[2]);
  assert.ok(Math.max(...heights) - Math.min(...heights) < 3 * sl.slab.layerSpacing + 1e-6);
});
