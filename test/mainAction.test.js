import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseMain, MAIN_ACTIONS, findCandidates } from '../src/lib/mainAction.js';

test('chooseMain prefers the first enabled candidate, else the first one', () => {
  const a = { disabled: true }, b = { disabled: false }, c = { disabled: false };
  assert.equal(chooseMain([[a], [b, c]]), b);
  assert.equal(chooseMain([[a], []]), a);
  assert.equal(chooseMain([[], []]), null);
});

test('every tool in the menu has a main action', () => {
  const tools = ['structure-builder', 'vis-multi-cif-generator', 'structure-gallery', 'image-studio', 'xrd-simulator', 'intermediate-maker',
    'custom-pathway-builder', 'bader-charge-analysis', 'pdos-analysis', 'scientific-dos-plotter', 'orbital-metrics-calculator',
    'zpe-ts-calculator', 'free-energy-plotter', 'cif-editor', 'input-editor', 'output-processor'];
  for (const t of tools) assert.ok(MAIN_ACTIONS[t]?.pick?.length, t);
});

test('findCandidates splits only at the first | and skips on/off toggles', () => {
  const mk = (text, isToggle = false) => ({ textContent: text, matches: () => isToggle });
  const els = [mk('Create empty box'), mk('Save as…'), mk('Make supercell'), mk('Excel only', true)];
  const root = { querySelectorAll: () => els };
  assert.deepEqual(findCandidates(root, '.x|^(create|make)').map(e => e.textContent), ['Create empty box', 'Make supercell']);
  assert.equal(findCandidates(root, '.x').length, 3);
});
