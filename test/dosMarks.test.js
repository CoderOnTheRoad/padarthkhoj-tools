import test from 'node:test';
import assert from 'node:assert/strict';
import { centreText, curveStats, occText, orbitalName, plainName, refreshLinkedMarks, windowMoments } from '../src/lib/dosMarks.js';
import { integrateWindow } from '../src/lib/dosAnalysis.js';
import { bandMoments } from '../src/lib/pdosStructure.js';

const E = Array.from({ length: 201 }, (_, i) => -5 + i * 0.05);
const gauss = (c, w, a = 1) => E.map(e => a * Math.exp(-(((e - c) / w) ** 2) / 2));

test('orbital names are short LaTeX-style', () => {
  assert.equal(orbitalName('p'), 'p');
  assert.equal(orbitalName('dxy'), 'd_{xy}');
  assert.equal(orbitalName('dz2'), 'd_{z^2}');
  assert.equal(orbitalName('dx2-y2'), 'd_{x^2-y^2}');
  assert.equal(orbitalName('total'), 'tot');
  assert.equal(orbitalName('Fe_d'), 'Fe d');
  assert.equal(plainName('d_{x^2-y^2}'), 'dx2-y2');
});

test('occupation and centre texts', () => {
  assert.equal(occText('p', 'none', 3.4167, { eMin: -2, eMax: 0 }), 'p_{occ}[−2, 0] = 3.42');
  assert.equal(occText('p', 'up', 1.2, { eMin: -2, eMax: 0, suffix: '(Fe)' }), 'p↑_{occ}(Fe)[−2, 0] = 1.20');
  assert.equal(occText('p', 'up', 1.7, { eMin: -1.5, eMax: 0.25 }), 'p↑_{occ}[−1.5, 0.25] = 1.70');
  assert.equal(occText('tot', 'sum', 8, { range: false }), 'tot↑+↓_{occ} = 8.00');
  assert.equal(centreText('d_{xy}', 'up', -1.953), 'ε_{d_{xy}↑} = −1.95 eV');
});

test('window moments match bandMoments and integrateWindow', () => {
  const v = gauss(-1, 0.6, 2);
  const m = windowMoments(E, v, -3.1, 0.37), b = bandMoments(E, v, { eMin: -3.1, eMax: 0.37 });
  assert.ok(Math.abs(m.area - b.area) < 1e-12 && Math.abs(m.centre - b.centre) < 1e-12 && Math.abs(m.width - b.width) < 1e-12);
  assert.ok(Math.abs(m.area - integrateWindow(E, v, -3.1, 0.37)) < 1e-12);
});

test('curve stats: spin rows, |down|, sum and overlay factor undone', () => {
  const up = gauss(-1, 0.5), down = gauss(-0.5, 0.5).map(x => -x);
  const ds = { id: 'a', name: 'A', overlayFactor: 2, channels: { p_up: up.map(x => 2 * x), p_down: down.map(x => 2 * x) } };
  const rows = curveStats([{ key: 'p_up', name: 'p_up', energy: E, dataset: ds, color: '#f00' }, { key: 'p_down', name: 'p_down', energy: E, dataset: ds, color: '#00f' }], -3, 1);
  assert.deepEqual(rows.map(r => r.spin), ['up', 'down', 'sum']);
  const [u, d, s] = rows;
  assert.ok(Math.abs(u.centre + 1) < 0.01 && Math.abs(d.centre + 0.5) < 0.01);
  assert.ok(d.occ > 0 && Math.abs(s.occ - u.occ - d.occ) < 1e-9);
  assert.equal(s.color, '#f00');
});

test('linked marks refresh until edited', () => {
  const rows = [{ key: 'a|p|up', name: 'p', spin: 'up', suffix: '', occ: 1.234, centre: -1.5 }];
  const style = { annotations: [{ text: '', link: { kind: 'occ', key: 'a|p|up' } }, { text: 'mine', link: { kind: 'occ', key: 'a|p|up', edited: true } }],
    refLines: [{ axis: 'E', value: 0, label: '', link: { kind: 'centreLine', key: 'a|p|up', labelled: true } }] };
  assert.equal(refreshLinkedMarks(style, rows, { eMin: -2, eMax: 0 }), true);
  assert.equal(style.annotations[0].text, 'p↑_{occ}[−2, 0] = 1.23');
  assert.equal(style.annotations[1].text, 'mine');
  assert.equal(style.refLines[0].value, -1.5);
  assert.equal(style.refLines[0].label, 'ε_{p↑} = −1.50 eV');
  assert.equal(refreshLinkedMarks(style, rows, { eMin: -2, eMax: 0 }), false);
});
