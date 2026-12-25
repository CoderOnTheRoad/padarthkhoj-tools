import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDosCurves, createDatasetView, datasetDifference, defaultDosStyle, fromSizeUnit, overlayDataset, overlayLook, shortDatasetNames, toSizeUnit } from '../src/lib/scientificDosPlot.js';

const view = (name, channels, energy = [-2, -1, 0, 1, 2]) => createDatasetView({ id: name, name, filename: `${name}.csv`, energy, channels, spinMode: 'spin' });

test('short overlay names drop the words every dataset name shares', () => {
  assert.deepEqual(shortDatasetNames(['2NCB_Fe_atom29_d_pdos', '2NCB_Fe_atom29_pd_pdos']), ['d', 'pd']);
  assert.deepEqual(shortDatasetNames(['N12 · s, p', 'N14 · s, p', 'C3 · s, p']), ['N12', 'N14', 'C3']);
  assert.deepEqual(shortDatasetNames(['same', 'same']), ['same', 'same']);   // nothing left → full names
  assert.deepEqual(shortDatasetNames(['only.csv']), ['only.csv']);
});

test('an overlay dataset is shifted, scaled, normalised and filtered without touching the original', () => {
  const d = view('A', { total_up: [0, 1, 4, 1, 0], total_down: [0, 2, 2, 2, 0], s_up: [0, 1, 1, 1, 0] });
  const before = JSON.stringify(d);
  const o = overlayDataset(d, { shift: 0.5, scale: 3, channels: ['total_up', 'total_down'] });
  assert.deepEqual(o.energy, [-1.5, -0.5, 0.5, 1.5, 2.5]);
  assert.deepEqual(Object.keys(o.channels), ['total_up', 'total_down']);
  assert.deepEqual(o.channels.total_up, [0, 3, 12, 3, 0]);
  assert.equal(JSON.stringify(d), before);
  assert.equal(Math.max(...overlayDataset(d, { normalise: 'peak' }).channels.total_up), 1);
  assert.deepEqual(overlayDataset(d, { normalise: 'atoms', atoms: 4 }).channels.s_up, [0, 0.25, 0.25, 0.25, 0]);
  d.channelStyles.s_up.visible = false;
  assert.deepEqual(Object.keys(overlayDataset(d, {}).channels), ['total_up', 'total_down']);   // no pick: as in the Data tab
});

test('A − B interpolates B onto A inside the common energy range', () => {
  const r = datasetDifference([-1, 0, 1, 2, 3], [1, 2, 3, 4, 5], [0, 2], [0, 2]);
  assert.deepEqual(r.energy, [0, 1, 2]);
  assert.deepEqual(r.values, [2, 2, 2]);
});

test('overlay colours: by dataset (dash = orbital) or by orbital (dash = dataset)', () => {
  const palette = ['#a', '#b', '#c'], own = { color: '#own', lineStyle: 'dotted' };
  assert.deepEqual(overlayLook('dataset', { palette, datasetIndex: 1, orbitalIndex: 2, own }), { color: '#b', lineStyle: 'dotted' });
  assert.deepEqual(overlayLook('orbital', { palette, datasetIndex: 1, orbitalIndex: 2, own }), { color: '#c', lineStyle: 'dashed' });
  assert.deepEqual(overlayLook('own', { palette, datasetIndex: 1, orbitalIndex: 2, own }), own);
});

test('one spin convention: spin-down stored as negative numbers is drawn like positive spin-down', () => {
  const pos = view('P', { d_up: [0, 1, 2, 1, 0], d_down: [0, 1, 2, 1, 0] }), neg = view('N', { d_up: [0, 1, 2, 1, 0], d_down: [0, -1, -2, -1, 0] });
  const style = defaultDosStyle();
  const down = d => buildDosCurves([d], style).find(c => c.name === 'd_down').values;
  assert.deepEqual(down(neg), down(pos));
  assert.equal(Math.min(...down(pos)), -2);
  assert.deepEqual(buildDosCurves([neg], { ...style, matchSpin: false }).find(c => c.name === 'd_down').values.map(v => v + 0), [0, 1, 2, 1, 0]);   // off: as stored, then mirrored
});

test('canvas size units', () => {
  assert.equal(toSizeUnit(1, 'cm'), 2.54);
  assert.equal(toSizeUnit(2, 'px', 300), 600);
  assert.equal(fromSizeUnit(17.4, 'cm').toFixed(4), (17.4 / 2.54).toFixed(4));
  assert.equal(fromSizeUnit(600, 'px', 300), 2);
});
