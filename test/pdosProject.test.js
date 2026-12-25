import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { buildProject } from '../src/lib/undoProject.js';
import { buildPdosProjectJson, buildPdosProjectZip, cleanPdosState, defaultPdosState, readPdosProject } from '../src/lib/pdosProject.js';

const state = cleanPdosState({
  selection: { mode: 'visual', picked: [14, 12, 12, 0, 'x'], atoms: [1, 2], species: ['N'], manual: '1-3' },
  orbitals: ['p', 's', 'g'], curves: { total: false, orbital: false, component: true }, spinView: 'sum', fermi: '-3.2',
  groups: [{ id: 'g1', name: 'pyridinic N', atoms: [12, 14], colour: '#56b4e9', plot: true }, { name: 'empty', atoms: [] }],
  diff: { a: 'g1', b: 'g2', perAtom: true, show: true }, band: { window: 'custom', eMin: -8, eMax: 1, mark: false },
  analysis: { smoothMethod: 'lorentzian', smoothSigma: 0.2, intEnabled: true, intMin: -2, intMax: 0 },
  view: { colourBy: 'centre', supercell: '2x2x1', labels: 'all', hidden: ['s_up'], colours: [['p_up', '#123456'], ['bad', 'red']], range: { min: -5, max: 2 }, palette: 'custom' },
  vaspName: 'graphene_N',
});

test('a PDOS state is cleaned: bad values dropped, defaults filled', () => {
  assert.deepEqual(state.selection.picked, [12, 14]);
  assert.deepEqual(state.orbitals, ['p', 's']);
  assert.deepEqual(state.curves, { total: false, orbital: false, component: true });
  assert.equal(state.groups.length, 1);
  assert.deepEqual(state.view.colours, [['p_up', '#123456']]);
  assert.equal(state.analysis.smoothMethod, 'lorentzian');
  const odd = cleanPdosState({ selection: { mode: 'nope' }, spinView: 'sideways', curves: { total: false }, view: { supercell: '9x9x9', range: { min: 'a' } } });
  assert.equal(odd.selection.mode, 'all'); assert.equal(odd.spinView, 'mirror'); assert.equal(odd.curves.total, true);
  assert.equal(odd.view.supercell, '1x1x1'); assert.equal(odd.view.range, null);
  assert.deepEqual(cleanPdosState(defaultPdosState()), defaultPdosState());   // cleaning is idempotent
  assert.deepEqual(cleanPdosState(state), state);
});

test('a .pkpdos project keeps the state and every data file exactly', async () => {
  const files = [{ name: 'full.pdos_atm#12(N)_wfc#2(p)', text: '# E (eV)  ldos\n-1 0.5\n0 1.25\n' }, { name: 'full_scf.in', text: '&control\n/\n' }];
  const bytes = await buildPdosProjectZip(JSZip, state, files, { type: 'uint8array' });
  const back = await readPdosProject(JSZip, bytes);
  assert.deepEqual(back.state, state);
  assert.deepEqual(back.files, files);
  assert.deepEqual(back.fileNames, files.map(f => f.name));
});

test('a settings-only project names the files; foreign and damaged projects are refused', async () => {
  const text = buildPdosProjectJson(state, ['a.pdos', 'b.in']);
  const back = await readPdosProject(JSZip, new TextEncoder().encode(text));
  assert.equal(back.files, null); assert.deepEqual(back.fileNames, ['a.pdos', 'b.in']); assert.deepEqual(back.state, state);
  await assert.rejects(readPdosProject(JSZip, new TextEncoder().encode(buildProject('xrd', { a: 1 }))), /Powder XRD Simulator project/);
  const noProject = new JSZip(); noProject.file('x.txt', 'hi');
  await assert.rejects(readPdosProject(JSZip, await noProject.generateAsync({ type: 'uint8array' })), /no project\.json/);
  const missing = new JSZip(); missing.file('project.json', buildPdosProjectJson(state, ['a.pdos']).replace('"includesData": false', '"includesData": true'));
  await assert.rejects(readPdosProject(JSZip, await missing.generateAsync({ type: 'uint8array' })), /missing 1 data file/);
});
