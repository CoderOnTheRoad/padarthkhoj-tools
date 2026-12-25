// Undo / redo and project files shared by the tools (src/lib/undoProject.js), and the builder's multi-window project.
//  1. Undo stack: a random sequence of 400 edits, undos and redos is replayed against a reference history model.
//  2. Rules: unchanged states are not recorded, a new edit clears redo, restoring does not record, the step limit,
//     a pending (debounced) edit becomes its own step.
//  3. Project files of every tool: round trip of nested data, wrong-tool and old-format files are named, damaged
//     files are refused with a readable message.
//  4. Structure Builder: a structure survives the project round trip exactly (positions, cell, fixed atoms, bonds,
//     hidden bonds, sources, measurements, several windows).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { PROJECT_FORMAT, PROJECT_TOOLS, UndoStack, buildProject, parseProject, projectOwner } from '../../src/lib/undoProject.js';
import { readStructure, writeStructure } from '../../src/lib/structureFormats.js';
import { buildSlab } from '../../src/lib/builder/slab.js';
import { cloneModel, setBondHidden, findBonds } from '../../src/lib/builder/core.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = [], cases = [];
const check = (scope, rule, passed, detail = '') => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail });
const run = async (name, fn) => { const t = performance.now(), n0 = rules.length; await fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let steps = 0;

await run('undo-key-order', () => {
  // A tool whose restored state comes back with its keys in another order (spread defaults) must not lose redo.
  let state = { a: 1, b: { x: 1, y: 2 } };
  const stack = new UndoStack({ capture: () => state, restore: s => { state = { b: { y: s.b.y, x: s.b.x }, a: s.a }; } });
  stack.reset(); state = { a: 2, b: { x: 1, y: 2 } }; stack.record();
  stack.undo(); stack.record();   // a redraw after the restore records "again"
  check('Undo rules', 'a restored state that only differs in key order is not a new step (redo stays)', stack.canRedo && stack.redo() && state.a === 2);
});

await run('undo-random-walk', () => {
  let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (const limit of [100, 8]) {
    let state = { v: 0, list: [] };
    const stack = new UndoStack({ capture: () => state, restore: s => { state = s; }, limit });
    stack.reset();
    let hist = [JSON.stringify(state)], idx = 0, ok = true, where = '';
    for (let n = 0; n < 400 && ok; n++) {
      const r = rnd();
      if (r < 0.5) { state = { v: n + 1, list: [...state.list.slice(-3), n] }; stack.record(); hist = hist.slice(0, idx + 1); hist.push(JSON.stringify(state)); if (hist.length > limit) hist.shift(); idx = hist.length - 1; }
      else if (r < 0.55) { stack.record(); }                                              // nothing changed
      else if (r < 0.8) { const did = stack.undo(); if (did !== idx > 0) { ok = false; where = `undo at ${n}`; } if (did) idx--; }
      else { const did = stack.redo(); if (did !== idx < hist.length - 1) { ok = false; where = `redo at ${n}`; } if (did) idx++; }
      if (JSON.stringify(state) !== hist[idx] || stack.canUndo !== idx > 0 || stack.canRedo !== idx < hist.length - 1) { ok = false; where = `state after step ${n}`; }
      steps++;
    }
    check('Undo stack', `400 random edits, undos and redos follow the reference history (limit ${limit} steps)`, ok, where || `${stack.list.length} steps kept`);
  }
});

await run('undo-rules', async () => {
  let state = { n: 0 }, changes = 0;
  const stack = new UndoStack({ capture: () => state, restore: s => { state = s; stack.record(); }, onChange: () => changes++, limit: 5 });
  stack.reset(); stack.record();
  check('Undo stack', 'an unchanged state is not recorded', stack.list.length === 1 && !stack.canUndo);
  for (let i = 1; i <= 3; i++) { state = { n: i }; stack.record(); }
  stack.undo(); stack.undo();
  check('Undo stack', 'restoring a state does not add a step', stack.list.length === 4 && same(state, { n: 1 }) && stack.canRedo);
  state = { n: 9 }; stack.record();
  check('Undo stack', 'a new edit after undo clears the redo steps', !stack.canRedo && stack.list.length === 3);
  for (let i = 10; i < 20; i++) { state = { n: i }; stack.record(); }
  let undos = 0; while (stack.undo()) undos++;
  check('Undo stack', 'the limit keeps the newest 5 states (4 undo steps)', stack.list.length === 5 && undos === 4 && same(state, { n: 15 }), `${undos} undos → ${JSON.stringify(state)}`);
  check('Undo stack', 'buttons are told about every change (onChange)', changes > 15, `${changes} calls`);
  const s2 = { n: 0 }; let st = s2;
  const d = new UndoStack({ capture: () => st, restore: s => { st = s; } });
  d.reset(); st = { n: 1 }; d.recordSoon(60000); d.undo();
  check('Undo stack', 'a pending (debounced) edit becomes its own step before undo', same(st, { n: 0 }) && d.canRedo);
  st = { n: 2 }; d.recordSoon(20); await new Promise(r => setTimeout(r, 60));
  check('Undo stack', 'a debounced edit is recorded after its pause', d.list.length === 2 && same(JSON.parse(d.list[1]), { n: 2 }), `${d.list.length} states`);
  const deep = { a: [1, { b: 'ü', c: [true, null] }], m: [[1.5, 0, 0], [0, 2, 0], [0, 0, 3]] }; let cur = deep;
  const e = new UndoStack({ capture: () => cur, restore: s => { cur = s; } });
  e.reset(); cur = { other: 1 }; e.record(); e.undo(); cur.a[1].b = 'changed'; e.redo(); e.undo();
  check('Undo stack', 'snapshots are copies: changing a restored state does not change the history', same(cur, deep));
});

await run('project-files', () => {
  const data = { title: 'ünïcode ✓', numbers: [1e-12, -0.5, 3.141592653589793, 6.02e23], nested: { list: [{ a: null, b: false }], text: 'line1\nline2 "quoted"' } };
  for (const [tool, spec] of Object.entries(PROJECT_TOOLS)) {
    const text = buildProject(tool, data), obj = JSON.parse(text), back = parseProject(text, tool);
    check('Project files', `${spec.name}: round trip keeps nested data, numbers and text exactly`, same(back.data, data) && back.version === 1);
    check('Project files', `${spec.name}: file says what it is (format, tool, tool name, version, date; extension ${spec.ext})`, obj.format === PROJECT_FORMAT && obj.tool === tool && obj.toolName === spec.name && !Number.isNaN(Date.parse(obj.saved)) && /^\.pk[a-z]+\.json$/.test(spec.ext));
    const others = Object.keys(PROJECT_TOOLS).filter(t => t !== tool);
    const named = others.every(o => { try { parseProject(text, o); return false; } catch (err) { return err.message === `This is a ${spec.name} project. Open it in ${spec.name}.`; } });
    check('Project files', `${spec.name}: opening its file in any other tool names the right tool`, named);
  }
  const msg = (text, tool = 'xrd') => { try { parseProject(text, tool); return ''; } catch (e) { return e.message; } };
  check('Project files', 'older formats are recognised: Gallery session, Free Energy project, Image Studio project and template',
    /Structure Gallery project/.test(msg('{"format":"padarthkhoj-gallery-session"}')) && /Free Energy Diagram Studio project/.test(msg('{"app":"padarthkhoj-free-energy"}')) && /Image Studio project/.test(msg('{"format":"padarthkhoj-image-studio"}')) && /Image Studio project/.test(msg('{"format":"padarthkhoj-image-template"}')));
  check('Project files', 'not JSON, other JSON, empty data and a cut-off file are refused with a readable message',
    /not valid JSON/.test(msg('&CONTROL\n/')) && /not a Powder XRD Simulator project/.test(msg('{"x":1}')) && /empty or damaged/.test(msg(JSON.stringify({ format: PROJECT_FORMAT, tool: 'xrd' }))) && /not valid JSON/.test(msg(buildProject('xrd', data).slice(0, 80))));
  check('Project files', 'extensions are different for every tool', new Set(Object.values(PROJECT_TOOLS).map(t => t.ext)).size === Object.keys(PROJECT_TOOLS).length);
  check('Project files', 'an unknown tool cannot write a project', (() => { try { buildProject('nope', {}); return false; } catch { return true; } })());
  check('Project files', 'projectOwner names the tool of a project object', projectOwner({ format: PROJECT_FORMAT, tool: 'dos-plotter' }) === 'DOS Plotter' && projectOwner({ x: 1 }) === null);
});

await run('builder-project', async () => {
  const pt = readStructure('Pt.cif', await readFile(path.join(root, 'fixtures/builder/bulk/Pt_fcc.cif'), 'utf8'));
  let slab = buildSlab(pt, [1, 1, 1], { planes: 4, vacuum: 15, fixBottom: 2 });
  slab = setBondHidden(slab, findBonds(slab)[0], true);
  slab.sources = [{ source: 'PubChem', cid: 281, label: 'PubChem CID 281 (Carbon monoxide)', short: 'PubChem CID 281', url: 'https://pubchem.ncbi.nlm.nih.gov/compound/281', retrieved: '2026-11-15' }];
  const water = { title: 'water', mat: null, pbc: [false, false, false], atoms: [{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.757, y: 0, z: 0.587 }, { el: 'H', x: -0.757, y: 0, z: 0.587 }], bonds: [{ i: 0, j: 1, order: 1 }, { i: 0, j: 2, order: 1 }], hiddenBonds: [] };
  const windows = [{ title: 'Pt(111)', model: slab, selection: [0, 3], measurements: [{ type: 'distance', atoms: [0, 1], periodic: true, value: 2.7747, name: 'd1' }] }, { title: 'water', model: water, selection: [], measurements: [] }];
  const text = buildProject('structure-builder', { version: 2, layout: 'split2', windows });
  const back = parseProject(text, 'structure-builder').data;
  check('Builder project', 'two windows, the layout, selections and measurements come back', back.windows.length === 2 && back.layout === 'split2' && same(back.windows[0].selection, [0, 3]) && back.windows[0].measurements[0].name === 'd1');
  const m = back.windows[0].model;
  const maxShift = Math.max(...m.atoms.map((a, i) => Math.hypot(a.x - slab.atoms[i].x, a.y - slab.atoms[i].y, a.z - slab.atoms[i].z)));
  check('Builder project', 'slab: every position and the cell are bit-for-bit the same', maxShift === 0 && same(m.mat, slab.mat) && same(m.pbc, slab.pbc), `max shift ${maxShift} Å`);
  check('Builder project', 'slab: fixed atoms, hidden bonds, the bulk reference for passivation and sources are kept', m.atoms.filter(a => a.move).length === slab.atoms.filter(a => a.move).length && same(m.hiddenBonds, slab.hiddenBonds) && same(m.reference, slab.reference) && m.sources[0].cid === 281);
  check('Builder project', 'molecule: explicit bonds and their orders are kept', same(back.windows[1].model.bonds, water.bonds));
  check('Builder project', 'the restored slab writes the same QE input as the original', writeStructure(cloneModel(m), 'qe-in').text === writeStructure(cloneModel(slab), 'qe-in').text);
  const old = parseProject(buildProject('structure-builder', { model: water, selection: [1] }), 'structure-builder').data;
  check('Builder project', 'a single-structure project (first version of the builder) still opens', Boolean(old.model) && !old.windows && old.selection[0] === 1);
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Undo / redo and project files',
  scopeNote: 'The shared undo stack and project-file format, and the builder project. What each page puts into its snapshots is checked in the browser, not here.',
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, tools: Object.keys(PROJECT_TOOLS).length, randomSteps: steps, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
await mkdir(path.join(root, 'results'), { recursive: true });
await writeFile(path.join(root, 'results/latest-undo-project.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`Undo & project benchmark: ${passed}/${rules.length} rules passed (${steps} random undo steps, project files of ${Object.keys(PROJECT_TOOLS).length} tools).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
