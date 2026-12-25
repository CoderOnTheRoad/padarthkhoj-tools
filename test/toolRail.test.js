import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RAIL_LABELS, RAIL_TOOLS, builderPayload, indicesOfElement, invertIndices, normaliseElement, parseShift, railStates, shiftPositions } from '../src/lib/toolRail.js';
import { readCIF } from '../src/lib/structureFormats.js';

test('the toolbar has the same tools, in the same order and with a label, everywhere', () => {
  assert.deepEqual(RAIL_TOOLS, ['select', 'move', 'delete', 'element', 'freeze', 'measure', 'undo', 'redo', 'view', 'lock']);
  RAIL_TOOLS.forEach(t => assert.ok(RAIL_LABELS[t], `label for ${t}`));
});

test('Element and Freeze: in place where the viewer can, greyed out where it cannot, Builder hand-off elsewhere', () => {
  const full = railStates({ edit: 'inplace', hasStructure: true, selected: 3, caps: { element: true, freeze: true } });
  assert.equal(full.element.disabled, false); assert.equal(full.freeze.disabled, false);
  const noSel = railStates({ edit: 'inplace', hasStructure: true, selected: 0, caps: { element: true, freeze: true } });
  assert.equal(noSel.element.disabled, true); assert.match(noSel.element.title, /select atoms first/);
  const cannot = railStates({ edit: 'inplace', hasStructure: true, selected: 2 });
  assert.equal(cannot.element.disabled, true); assert.match(cannot.freeze.title, /not available/);
  const away = railStates({ edit: 'builder', hasStructure: true, selected: 2 });
  assert.equal(away.element.handoff, true); assert.equal(away.element.disabled, false); assert.match(away.freeze.title, /Builder/);
  const awayNoSel = railStates({ edit: 'builder', hasStructure: true, selected: 0 });
  assert.equal(awayNoSel.element.disabled, true); assert.match(awayNoSel.element.title, /select atoms first/);
});

test('result viewers: the Edit switch locks every editing tool until it is on', () => {
  const off = railStates({ edit: 'locked', hasStructure: true, selected: 2, editSwitch: { on: false } });
  assert.equal(off.edit.pressed, false);
  assert.ok(['move', 'delete', 'element', 'freeze', 'select'].every(k => off[k].disabled));
  assert.match(off.delete.title, /turn on Edit/);
  const on = railStates({ edit: 'inplace', hasStructure: true, selected: 2, editSwitch: { on: true }, caps: { move: false, delete: true } });
  assert.equal(on.edit.pressed, true);
  assert.equal(on.delete.disabled, false);
  assert.equal(on.move.disabled, true);
  assert.equal(railStates({ edit: 'inplace', hasStructure: true }).edit, null, 'no Edit button where there is no switch');
});

test('Lock, Redo and single-pick viewers', () => {
  assert.equal(railStates({ hasStructure: true, locked: true }).lock.pressed, true);
  assert.equal(railStates({ hasStructure: false, locked: true }).lock.disabled, true);
  assert.equal(railStates({ hasStructure: true, canRedo: true }).redo.disabled, false);
  assert.equal(railStates({ hasStructure: true }).redo.disabled, true);
  assert.doesNotMatch(railStates({ hasStructure: true, multi: false }).select.title, /Shift-drag/);
});

test('selection helpers: invert, by element (replace, add, remove), typed symbols', () => {
  assert.deepEqual(invertIndices(5, [1, 3]), [0, 2, 4]);
  assert.deepEqual(invertIndices(3, []), [0, 1, 2]);
  const els = ['Fe', 'O', 'O', 'Fe', 'H'];
  assert.deepEqual(indicesOfElement(els, 'O'), [1, 2]);
  assert.deepEqual(indicesOfElement(els, 'Fe', [4], 'add'), [4, 0, 3]);
  assert.deepEqual(indicesOfElement(els, 'O', [0, 1, 2, 4], 'remove'), [0, 4]);
  const known = s => ['Fe', 'O', 'Co'].includes(s);
  assert.equal(normaliseElement(' fe ', known), 'Fe'); assert.equal(normaliseElement('CO', known), 'Co');
  assert.equal(normaliseElement('Xx', known), null); assert.equal(normaliseElement('', known), null);
});

test('in-place viewers: Move is a mode, Delete needs a selection, Undo follows the history', () => {
  const none = railStates({ mode: 'select', edit: 'inplace', hasStructure: true, selected: 0, canUndo: false });
  assert.equal(none.select.pressed, true);
  assert.equal(none.delete.disabled, true);
  assert.equal(none.undo.disabled, true);
  assert.equal(none.shift.disabled, true);
  assert.equal(none.handoff, false);
  const two = railStates({ mode: 'move', edit: 'inplace', hasStructure: true, selected: 2, canUndo: true });
  assert.equal(two.move.pressed, true);
  assert.equal(two.select.pressed, false);
  assert.equal(two.delete.disabled, false);
  assert.match(two.delete.title, /2 selected atoms/);
  assert.equal(two.undo.disabled, false);
  assert.equal(two.shift.disabled, false);
});

test('hand-off viewers: Move and Delete open the Builder and are never a mode', () => {
  const st = railStates({ mode: 'move', edit: 'builder', hasStructure: true, selected: 0 });
  assert.equal(st.handoff, true);
  assert.equal(st.move.pressed, false);
  assert.equal(st.move.disabled, false);
  assert.equal(st.delete.disabled, true);   // like in the Builder, Delete waits for a selection
  assert.match(st.delete.title, /select atoms first/);
  assert.equal(railStates({ edit: 'builder', hasStructure: true, selected: 2 }).delete.disabled, false);
  assert.match(st.move.title, /Builder/);
  assert.match(st.delete.title, /Builder/);
  const empty = railStates({ edit: 'builder', hasStructure: false });
  assert.ok(['select', 'move', 'delete', 'view'].every(k => empty[k].disabled));
});

test('View mode is pressed on its own', () => {
  const st = railStates({ mode: 'view', edit: 'inplace', hasStructure: true });
  assert.deepEqual([st.select.pressed, st.move.pressed, st.view.pressed], [false, false, true]);
});

test('exact shift: numbers in, null for zero or nonsense', () => {
  assert.deepEqual(parseShift(['0.5', '', '-1.25']), [0.5, 0, -1.25]);
  assert.equal(parseShift(['0', '0', '']), null);
  assert.equal(parseShift(['1', 'abc', '0']), null);
});

test('shiftPositions moves only the selected atoms, once each', () => {
  const atoms = [{ x: 0, y: 0, z: 0 }, { x: 1, y: 2, z: 3 }, { x: -1, y: 0, z: 5 }];
  assert.deepEqual(shiftPositions(atoms, [2, 0, 2, 9], [0.5, -1, 2]), [[2, [-0.5, -1, 7]], [0, [0.5, -1, 2]]]);
});

test('builderPayload writes a CIF the Builder reads back with the same atoms and cell', () => {
  const mat = [[4, 0, 0], [0, 5, 0], [0, 0, 6]];
  const out = builderPayload({ mat, name: 'halfc1_scf.in', atoms: [{ el: 'C', x: 1, y: 1, z: 1 }, { el: 'O', x: 2, y: 2.5, z: 3 }] });
  assert.equal(out.name, 'halfc1_scf.cif');
  const back = readCIF(out.text);
  assert.deepEqual(back.atoms.map(a => a.el), ['C', 'O']);
  assert.ok(Math.abs(back.atoms[1].x - 2) < 1e-6 && Math.abs(back.atoms[1].y - 2.5) < 1e-6 && Math.abs(back.atoms[1].z - 3) < 1e-6);
  assert.ok(Math.abs(Math.hypot(...back.mat.map(r => r[2])) - 6) < 1e-6);
  assert.equal(builderPayload({ atoms: [] }), null);
});

test('builderPayload boxes a molecule that has no cell', () => {
  const out = builderPayload({ mat: null, name: 'water', atoms: [{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.96, y: 0, z: 0 }] });
  assert.equal(out.name, 'water.cif');
  assert.equal(readCIF(out.text).atoms.length, 2);
});
