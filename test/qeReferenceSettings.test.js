import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { parseCIF } from '../src/lib/cifParser.js';
import { generatePWWorkflow } from '../src/lib/qeGenerator.js';
const cif = parseCIF(await readFile(new URL('../benchmarks/fixtures/bader/qe-real-002/halfc1.cif', import.meta.url), 'utf8'));
test('reference solver settings survive PW workflow generation and regeneration', () => {
  const first = generatePWWorkflow('relax', cif, { calculation: 'relax', conv_thr: '7.34987D-7', mixing_beta: '0.4', scf_must_converge: '.false.' });
  const text = generatePWWorkflow('relax', cif, first.params).files[0].text;
  assert.match(text, /calculation\s*= 'relax'/);
  assert.match(text, /conv_thr\s*= 7.34987D-7/);
  assert.match(text, /mixing_beta\s*= 0.4/);
  assert.match(text, /scf_must_converge\s*= .false./);
  assert.match(text, /&IONS/);
  assert.doesNotMatch(text, /&CELL/);
});
test('existing PW defaults retain variable-cell relaxation and solver settings', () => {
  const text = generatePWWorkflow('relax', cif).files[0].text;
  assert.match(text, /calculation\s*= 'vc-relax'/);
  assert.match(text, /&CELL/);
  assert.match(text, /conv_thr\s*= 1.0D-7/);
  assert.match(text, /mixing_beta\s*= 0.5/);
  assert.doesNotMatch(text, /scf_must_converge/);
});
test('invalid electronic settings fail instead of producing a misleading input', () => {
  for (const params of [{conv_thr: 'NaN'}, {conv_thr: '0'}, {mixing_beta: '1.1'}, {mixing_beta: '-1'}, {scf_must_converge: 'false'}, {conv_thr: '1e-7, bogus=1'}]) {
    assert.throws(() => generatePWWorkflow('scf', cif, params), /Invalid/);
  }
});

test('editor setting changes regenerate the coordinated input and retain calculation mode', async () => {
  const { InputEditorPage } = await import('../src/pages/InputEditor.js');
  const controls = ['calculation', 'conv_thr', 'mixing_beta', 'scf_must_converge'].map(key => ({ dataset: {param: key}, value: '', addEventListener(event, handler) { this.change = handler; } }));
  const sidebar = {querySelectorAll: selector => selector.includes('input[data-param]') ? controls : [], querySelector: () => null};
  const container = {querySelector: selector => selector === '.editor-sidebar' ? sidebar : null};
  const page = Object.assign(Object.create(InputEditorPage.prototype), { container, activeIdx: 0, undo: { record() {} }, render() {} });
  const workflow = generatePWWorkflow('relax', cif);
  page.files = workflow.files.map(f => ({name: f.filename, content: f.text, protocolId: f.protocolId, params: workflow.params, cifData: cif, workflowId: 'pw-relax'}));
  page._refreshLineNumbers = () => {};
  const html = page._renderSidebar();
  for (const control of controls) assert.ok(html.includes(`data-param="${control.dataset.param}"`));
  page._bindSidebarEvents();
  for (const [i,value] of ['relax','7.34987e-7','0.4','.false.'].entries()) { controls[i].value=value; controls[i].change(); }
  assert.match(page.files[0].content, /calculation\s*= 'relax'/);
  assert.match(page.files[0].content, /conv_thr\s*= 7.34987e-7/);
  assert.match(page.files[0].content, /mixing_beta\s*= 0.4/);
  assert.match(page.files[0].content, /scf_must_converge\s*= .false./);
  assert.doesNotMatch(page.files[0].content, /&CELL/);
});

// ── v2.0.0: calculation names are checked, and a variable cell with vacuum gives a warning ──
const { generateQEInput, generateDOSWorkflow, vacuumDirections } = await import('../src/lib/qeGenerator.js');
const { InputEditorPage: Page } = await import('../src/pages/InputEditor.js');
const nacl = parseCIF(await readFile(new URL('./fixtures/nacl-fm3m.cif', import.meta.url), 'utf8'));
const boxed = (cell, atoms) => parseCIF(['data_x', ...['a', 'b', 'c'].map((n, i) => `_cell_length_${n} ${cell[i]}`), ...['alpha', 'beta', 'gamma'].map((n, i) => `_cell_angle_${n} ${cell[i + 3]}`), "_symmetry_space_group_name_H-M 'P 1'", 'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z', ...atoms.map((a, i) => `${a[0]}${i + 1} ${a.join(' ')}`)].join('\n'));
const panel = (cifData, params, protocolId = 'relax') => { const page = Object.create(Page.prototype); page.activeIdx = 0; page.files = [{ protocolId, workflowId: `pw-${protocolId}`, cifData, params }]; return page._renderSidebar(); };
test('unknown calculation names are refused; empty settings mean the defaults', () => {
  assert.throws(() => generateQEInput('relax', nacl, { calculation: 'abc' }), /Invalid calculation/);
  assert.equal(generateQEInput('relax', nacl, { conv_thr: '', mixing_beta: '', scf_must_converge: '', calculation: '' }), generateQEInput('relax', nacl));
  for (const f of generateDOSWorkflow(nacl, { conv_thr: '1.0D-9' }).files.filter(f => /&ELECTRONS/.test(f.text))) assert.match(f.text, /conv_thr\s*= 1\.0D-9/);
});
test('vacuum is found along the right directions, also across the cell edge and in a tilted cell', () => {
  const found = (cell, atoms) => vacuumDirections(boxed(cell, atoms)).map(v => `${v.axis}${v.gap.toFixed(1)}`).join(' ');
  assert.deepEqual(vacuumDirections(nacl), []);
  assert.equal(found([3, 3, 20, 90, 90, 90], [['Cu', 0, 0, 0.45], ['Cu', 0.5, 0.5, 0.55]]), 'c18.0');
  assert.equal(found([3, 3, 20, 90, 90, 90], [['Cu', 0, 0, 0.95], ['Cu', 0.5, 0.5, 0.05]]), 'c18.0');
  assert.equal(found([3, 3, 20, 90, 60, 90], [['Cu', 0, 0, 0.5]]), 'c17.3');
  assert.equal(found([12, 12, 12, 90, 90, 90], [['O', 0.5, 0.5, 0.5], ['H', 0.55, 0.5, 0.5]]), 'a11.4 b12.0 c12.0');
  assert.equal(found([2.46, 2.46, 6.7, 90, 90, 120], [['C', 0, 0, 0.25], ['C', 0, 0, 0.75]]), '');
});
test('the vacuum warning shows only for a variable cell; "unconverged ionic steps" only for relaxation', () => {
  const slab = boxed([3, 3, 20, 90, 90, 90], [['Cu', 0, 0, 0.45], ['Cu', 0.5, 0.5, 0.55]]);
  assert.match(panel(slab, {}), /data-vacuum-warning[^]*looks like a slab/);
  assert.doesNotMatch(panel(slab, { calculation: 'relax' }), /data-vacuum-warning/);
  assert.doesNotMatch(panel(nacl, {}), /data-vacuum-warning/);
  assert.doesNotMatch(panel(slab, {}, 'scf'), /data-vacuum-warning|Relaxation mode|Allow unconverged/);
  assert.match(panel(slab, {}), /Allow unconverged ionic steps/);
});
