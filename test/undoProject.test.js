import test from 'node:test';
import assert from 'node:assert/strict';
import { PROJECT_TOOLS, UndoStack, buildProject, parseProject, projectOwner } from '../src/lib/undoProject.js';

test('undo stack: records changes only, undo/redo, a new change clears redo', () => {
  let state = { n: 0 };
  const stack = new UndoStack({ capture: () => state, restore: s => { state = s; } });
  stack.reset();
  assert.equal(stack.canUndo, false);
  stack.record();                              // nothing changed
  assert.equal(stack.list.length, 1);
  state = { n: 1 }; stack.record();
  state = { n: 2 }; stack.record();
  assert.ok(stack.undo()); assert.deepEqual(state, { n: 1 });
  assert.ok(stack.undo()); assert.deepEqual(state, { n: 0 });
  assert.equal(stack.undo(), false);
  assert.ok(stack.redo()); assert.deepEqual(state, { n: 1 });
  state = { n: 5 }; stack.record();
  assert.equal(stack.canRedo, false);
  assert.ok(stack.undo()); assert.deepEqual(state, { n: 1 });
});

test('undo stack: restoring does not record, the limit drops the oldest steps', () => {
  let state = { n: 0 };
  const stack = new UndoStack({ capture: () => state, restore: s => { state = s; stack.record(); }, limit: 5 });
  stack.reset();
  for (let i = 1; i <= 10; i++) { state = { n: i }; stack.record(); }
  assert.equal(stack.list.length, 5);
  stack.undo(); stack.undo();
  assert.deepEqual(state, { n: 8 });
  assert.equal(stack.list.length, 5);         // the restore did not add a step
  let undos = 0; while (stack.undo()) undos++;
  assert.equal(undos, 2);
  assert.deepEqual(state, { n: 6 });
});

test('undo stack: a pending (debounced) change becomes its own step before undo', async () => {
  let state = { n: 0 };
  const stack = new UndoStack({ capture: () => state, restore: s => { state = s; } });
  stack.reset();
  state = { n: 1 }; stack.recordSoon(10000);
  stack.undo();
  assert.deepEqual(state, { n: 0 });
  stack.redo();
  assert.deepEqual(state, { n: 1 });
});

test('project files: round trip, wrong tool and old formats are named', () => {
  for (const tool of Object.keys(PROJECT_TOOLS)) {
    const text = buildProject(tool, { a: 1 });
    assert.deepEqual(parseProject(text, tool).data, { a: 1 });
    const other = Object.keys(PROJECT_TOOLS).find(t => t !== tool);
    assert.throws(() => parseProject(text, other), new RegExp(`This is a ${PROJECT_TOOLS[tool].name} project`));
  }
  assert.throws(() => parseProject('{"app":"padarthkhoj-free-energy","tabs":[]}', 'xrd'), /Free Energy Diagram Studio project/);
  assert.throws(() => parseProject('{"format":"padarthkhoj-gallery-session"}', 'xrd'), /Structure Gallery project/);
  assert.throws(() => parseProject('{"format":"padarthkhoj-image-studio"}', 'xrd'), /Image Studio project/);
  assert.throws(() => parseProject('not json', 'xrd'), /not valid JSON/);
  assert.throws(() => parseProject('{"x":1}', 'xrd'), /not a Powder XRD Simulator project/);
  assert.equal(projectOwner({ format: 'padarthkhoj-project', tool: 'dos-plotter' }), 'DOS Plotter');
});
