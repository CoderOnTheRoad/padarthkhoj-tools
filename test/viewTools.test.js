import test from 'node:test';
import assert from 'node:assert/strict';
import { niceScale, pixelsPerAngstrom, rulerTicks, scaleLabel } from '../src/lib/viewTools.js';
import { measure } from '../src/lib/measurements.js';

test('scale bar: pixels per ångström from the lens, and round bar lengths', () => {
  // a 600 px high view of a 45° lens at 10 Å distance shows 2·10·tan(22.5°) = 8.284 Å
  assert.ok(Math.abs(pixelsPerAngstrom(600, 10, 45) - 600 / 8.2842712) < 1e-4);
  // the narrow "orthographic" lens pulled back by tan(22.5°)/tan(1.5°) gives the same scale
  const k = Math.tan(22.5 * Math.PI / 180) / Math.tan(1.5 * Math.PI / 180);
  assert.ok(Math.abs(pixelsPerAngstrom(600, 10 * k, 3) - pixelsPerAngstrom(600, 10, 45)) < 1e-9);
  assert.equal(niceScale(72.4), 1);      // 1 Å = 72 px fits in 120 px, 2 Å does not
  assert.equal(niceScale(26.3), 2);
  assert.equal(niceScale(11), 10);
  assert.equal(niceScale(0.5), 200);
  assert.equal(scaleLabel(5), '5 Å');
  assert.equal(scaleLabel(20), '20 Å (2 nm)');
});

test('measurements across the cell edge use the nearest image', () => {
  const cif = { mat: [[4, 0, 0], [0, 4, 0], [0, 0, 4]], atoms: [{ sym: 'A', x: 0.2, y: 0, z: 0, fx: 0.05, fy: 0, fz: 0 }, { sym: 'B', x: 3.8, y: 0, z: 0, fx: 0.95, fy: 0, fz: 0 }, { sym: 'C', x: 0.2, y: 1, z: 0, fx: 0.05, fy: 0.25, fz: 0 }] };
  assert.ok(Math.abs(measure(cif, 'distance', [0, 1], true).value - 0.4) < 1e-9);
  assert.ok(Math.abs(measure(cif, 'distance', [0, 1], false).value - 3.6) < 1e-9);
  assert.ok(Math.abs(measure(cif, 'angle', [1, 0, 2], true).value - 90) < 1e-9);
});

test('ruler ticks: at least 7 px apart, numbered at round values', () => {
  assert.deepEqual(rulerTicks(73), { step: 0.1, every: 5 });   // 0.1 Å ticks, numbers every 0.5 Å
  assert.deepEqual(rulerTicks(20), { step: 0.5, every: 2 });   // numbers every 1 Å
  assert.deepEqual(rulerTicks(8), { step: 1, every: 5 });
  assert.deepEqual(rulerTicks(1.5), { step: 5, every: 2 });    // numbers every 10 Å
});
