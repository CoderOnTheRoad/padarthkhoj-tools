import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blurWarnings, broaden, channelSpin, cumulativeIntegral, findBandEdges, integralsToCsv, integrateWindow,
  interpolateAt, parseVaspTotalDos, totalCurve, trapezoid, windowIntegrals, windowPreset,
  adjacentAverage, monotoneTangents, savitzkyGolay, smoothCurve, smoothingSettings, smoothingWidth, splineAt,
} from '../src/lib/dosAnalysis.js';

const grid = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b}, got ${a} (tol ${tol})`);

// Uneven grid: denser near 0, like a refined DOS mesh.
const uneven = grid(-1, 1, 301).map(t => 6 * Math.sign(t) * t * t);
const spiky = e => e.map((x, i) => (i % 17 === 0 ? 3 : 0) + Math.exp(-((x - 1.3) ** 2) / 0.02) + (x > -2 && x < -1 ? 0.5 : 0));

test('broadening keeps the area (Gaussian and Lorentzian, even and uneven grids)', () => {
  for (const energy of [grid(-8, 6, 1401), uneven]) {
    const values = spiky(energy); const area = trapezoid(energy, values);
    for (const kind of ['gaussian', 'lorentzian']) for (const sigma of [0.02, 0.1, 0.25, 0.5]) {
      const smooth = broaden(energy, values, { sigma, kind });
      near(trapezoid(energy, smooth), area, 1e-10 * Math.max(1, area), `${kind} σ=${sigma}`);
      assert.ok(smooth.every(v => v >= -1e-14), 'non-negative input stays non-negative');
    }
  }
});

test('broadening with σ = 0 returns the raw data; a delta becomes a Gaussian of the right width', () => {
  const energy = grid(-5, 5, 2001); const values = energy.map(() => 0); values[1000] = 1 / 0.005; // unit area spike at 0
  assert.deepEqual(broaden(energy, values, { sigma: 0 }), values);
  const sigma = 0.2; const g = broaden(energy, values, { sigma });
  near(g[1000], 1 / (sigma * Math.sqrt(2 * Math.PI)), 2e-3, 'peak height');
  near(interpolateAt(energy, g, sigma) / g[1000], Math.exp(-0.5), 2e-3, 'value at 1σ');
  const l = broaden(energy, values, { sigma, kind: 'lorentzian' }); const hwhm = sigma * Math.sqrt(2 * Math.LN2);
  near(interpolateAt(energy, l, hwhm) / l[1000], 0.5, 5e-3, 'Lorentzian half maximum at the same FWHM');
});

test('window integration: analytic cases and interpolated window ends', () => {
  const energy = grid(-3, 3, 601);
  near(integrateWindow(energy, energy.map(() => 2), -1, 1.5), 5, 1e-12, 'box');
  near(integrateWindow(energy, energy.map(x => x), 0, 2), 2, 1e-12, 'linear is exact');
  near(integrateWindow(energy, energy.map(x => x), 0.0037, 1.2345), (1.2345 ** 2 - 0.0037 ** 2) / 2, 1e-12, 'off-grid ends');
  near(integrateWindow(energy, energy.map(x => Math.exp(-x * x / 0.5)), -3, 3), Math.sqrt(0.5 * Math.PI), 1e-4, 'Gaussian');
  near(integrateWindow(energy, energy.map(() => 1), 2, -2), 4, 1e-12, 'reversed window');
  near(integrateWindow(energy, energy.map(() => 1), -10, 10), 6, 1e-12, 'clipped to grid');
  assert.equal(integrateWindow(energy, energy.map(() => 1), 5, 7), 0);
  const values = spiky(uneven);
  near(integrateWindow(uneven, values, uneven[0], uneven.at(-1)), trapezoid(uneven, values), 1e-12, 'full window = trapezoid');
  near(cumulativeIntegral(uneven, values).at(-1), trapezoid(uneven, values), 1e-12, 'cumulative end');
  const cut = 0.4321; near(integrateWindow(uneven, values, uneven[0], cut) + integrateWindow(uneven, values, cut, uneven.at(-1)), trapezoid(uneven, values), 1e-12, 'additive');
});

test('spin channels: up, |down| and sum; shares add to 100 %', () => {
  const energy = grid(-2, 2, 401); const one = energy.map(() => 1);
  const channels = { LDOS_up: one.map(v => 3 * v), LDOS_down: one.map(v => -3 * v), s_up: one, s_down: one.map(v => -v), p_up: one.map(v => 2 * v), p_down: one.map(v => 2 * v) };
  const rows = windowIntegrals(energy, channels, { eMin: -1, eMax: 0 });
  const s = rows.find(r => r.base === 's'); const p = rows.find(r => r.base === 'p'); const ldos = rows.find(r => r.base === 'LDOS');
  near(s.up, 1, 1e-12); near(s.down, 1, 1e-12, 'down taken as absolute value'); near(s.sum, 2, 1e-12);
  near(p.sum, 4, 1e-12); assert.equal(ldos.kind, 'total'); assert.equal(ldos.sharePct, null);
  near(s.sharePct + p.sharePct, 100, 1e-9); near(p.sharePct, 200 / 3, 1e-9);
  assert.deepEqual(channelSpin('dx2-y2_down'), { base: 'dx2-y2', spin: 'down' });
  assert.deepEqual(channelSpin('pz'), { base: 'pz', spin: null });
  const total = totalCurve(energy, channels); near(total.values[10], 6, 1e-12, 'LDOS used as total, |down|');
  const noTotal = totalCurve(energy, { s: one, p: one }); near(noTotal.values[0], 2, 1e-12, 'sum when no total channel');
});

test('band edges, presets and blur warnings', () => {
  const energy = grid(-6, 6, 1201);
  const dos = energy.map(x => (x > -5 && x < -0.5 ? 1 : 0) + (x > 1 && x < 4 ? 1 : 0)); // gap 1.5 eV, E_F = 0
  const edges = findBandEdges(energy, dos, { fermi: 0 });
  assert.equal(edges.metal, false); near(edges.vbm, -0.51, 1e-9); near(edges.cbm, 1.01, 1e-9); near(edges.gap, 1.52, 1e-9);
  const vb = windowPreset('valence', energy, dos, edges); near(vb.eMin, -4.99, 1e-9); near(vb.eMax, -0.51, 1e-9);
  const cb = windowPreset('conduction', energy, dos, edges); near(cb.eMin, 1.01, 1e-9); near(cb.eMax, 3.99, 1e-9);
  assert.deepEqual(windowPreset('to-fermi', energy, dos, edges), { eMin: -6, eMax: 0 });
  assert.deepEqual(windowPreset('fermi-1', energy, dos, edges), { eMin: -1, eMax: 1 });
  assert.deepEqual(blurWarnings(energy, dos, broaden(energy, dos, { sigma: 0.05 }), edges, 0.05), []);
  assert.ok(blurWarnings(energy, dos, broaden(energy, dos, { sigma: 0.4 }), edges, 0.4).length >= 1);
  const metal = findBandEdges(energy, energy.map(() => 1), { fermi: 0 }); assert.equal(metal.metal, true); assert.equal(metal.gap, 0);
});

test('integrals CSV and DOSCAR total-DOS parser', () => {
  const csv = integralsToCsv([{ dataset: 'a,b', curve: 's', kind: 'orbital', up: 1, down: 0.5, sum: 1.5, sharePct: 100 }], { eMin: -1, eMax: 0 });
  assert.match(csv, /raw, unsmoothed/); assert.match(csv, /"a,b",s,orbital,1,0.5,1.5,100/);
  const header = ['1 1 1 0', '0 0 0 0 0', '1e-4', 'CAR', 'test'];
  const spin = parseVaspTotalDos([...header, ' 1.0 -1.0 3 0.5 1', '-1.0 0.1 0.1 0 0', ' 0.0 0.2 0.2 1 1', ' 1.0 0.3 0.3 2 2'].join('\n'));
  assert.equal(spin.spinMode, 'spin'); assert.equal(spin.fermiEnergy, 0.5); assert.deepEqual(spin.idosDown, [0, 1, 2]);
  assert.throws(() => parseVaspTotalDos('x'), /incomplete/);
});

test('Savitzky–Golay keeps polynomials up to its order, everywhere including the ends', () => {
  const x = grid(-3, 3, 121);
  for (const order of [2, 3, 4]) {
    const poly = x.map(v => 0.3 - 1.2 * v + (order >= 2 ? 0.7 * v * v : 0) + (order >= 3 ? -0.2 * v ** 3 : 0) + (order >= 4 ? 0.05 * v ** 4 : 0));
    const out = savitzkyGolay(poly, { window: 15, order });
    out.forEach((v, i) => near(v, poly[i], 1e-9, `order ${order}, point ${i}`));
  }
  const line = x.map(v => 2 * v + 1); savitzkyGolay(line, { window: 9, order: 2 }).forEach((v, i) => near(v, line[i], 1e-10));
  // order 0 is a plain moving average in the interior
  const noisy = x.map((v, i) => Math.sin(v) + (i % 2 ? 0.1 : -0.1));
  const sg0 = savitzkyGolay(noisy, { window: 5, order: 0 }); const avg = adjacentAverage(noisy, { window: 5 });
  for (let i = 2; i < x.length - 2; i += 1) near(sg0[i], avg[i], 1e-12);
});

test('adjacent averaging: constants stay, the window shrinks at the ends, noise drops', () => {
  const c = new Array(50).fill(3.5); adjacentAverage(c, { window: 7 }).forEach(v => near(v, 3.5, 1e-12));
  const v = [0, 0, 9, 0, 0, 0]; const out = adjacentAverage(v, { window: 3 });
  assert.deepEqual(out.map(n => +n.toFixed(12)), [0, 3, 3, 3, 0, 0]);
  assert.equal(adjacentAverage([1, 2, 3], { window: 4 }).length, 3, 'even window made odd and clipped to the data');
});

test('point smoothing keeps the area when the curve vanishes near the ends', () => {
  const energy = grid(-8, 6, 1401); const values = spiky(energy).map((v, i) => (i < 40 || i > 1360 ? 0 : v));
  const area = trapezoid(energy, values);
  near(trapezoid(energy, adjacentAverage(values, { window: 11 })), area, 1e-9 * area, 'average');
  near(trapezoid(energy, savitzkyGolay(values, { window: 21, order: 3 })), area, 1e-9 * area, 'Savitzky–Golay');
});

test('smoothing settings: methods, old saved settings, widths', () => {
  assert.equal(smoothingSettings({ smoothSigma: 0.1, smoothKind: 'lorentzian' }).method, 'lorentzian', 'old template');
  assert.equal(smoothingSettings({ smoothMethod: 'gaussian', smoothSigma: 0 }).method, 'none');
  const e = grid(0, 10, 1001);
  near(smoothingWidth(e, { smoothMethod: 'average', smoothWindow: 11 }), 0.11, 1e-12);
  near(smoothingWidth(e, { smoothMethod: 'gaussian', smoothSigma: 0.1 }), 0.23548, 1e-4);
  const v = spiky(e); assert.equal(smoothCurve(e, v, { smoothMethod: 'none' }), v);
});

test('spline line passes through every point and never overshoots', () => {
  const xs = [0, 0.4, 1, 1.3, 2.2, 3, 3.1, 4]; const ys = [0, 2, 2.1, 5, 5, 0.2, 0, 3];
  const m = monotoneTangents(xs, ys);
  xs.forEach((x, i) => near(splineAt(xs, ys, m, x), ys[i], 1e-12));
  for (let i = 0; i < xs.length - 1; i += 1) {
    const lo = Math.min(ys[i], ys[i + 1]); const hi = Math.max(ys[i], ys[i + 1]);
    for (let k = 1; k < 50; k += 1) { const y = splineAt(xs, ys, m, xs[i] + (xs[i + 1] - xs[i]) * k / 50); assert.ok(y >= lo - 1e-12 && y <= hi + 1e-12, `segment ${i}: ${y}`); }
  }
});
