import test from 'node:test';
import assert from 'node:assert/strict';
import { chargeColour, chargeScale, roundedChargeScale } from '../src/lib/baderVisualization.js';

test('automatic scale fits the shown charges, each side on its own', () => {
  const r = chargeScale([-1.2, 0.3, 0.6]);
  assert.deepEqual([r.min, r.max, r.fixed], [-1.2, 0.6, false]);
});

test('fixed scale is the same whatever the charges, and counts what lies outside', () => {
  const a = chargeScale([-1.2, 0.6], { min: -1, max: 1 }), b = chargeScale([-0.4, 0.2], { min: -1, max: 1 });
  assert.deepEqual([a.min, a.max, a.below, a.above], [-1, 1, 1, 0]);
  assert.deepEqual([b.min, b.max, b.below, b.above], [-1, 1, 0, 0]);
  // equal charges get equal colours in both figures
  assert.equal(chargeColour(-0.4, a, 'gradient'), chargeColour(-0.4, b, 'gradient'));
  // a sign typed the wrong way round is read as meant
  const c = chargeScale([0.1], { min: 0.5, max: -2 });
  assert.deepEqual([c.min, c.max], [-0.5, 2]);
});

test('rounded range holds the charges, symmetric when asked', () => {
  assert.deepEqual(roundedChargeScale([-1.23, 0.41]), { min: -1.25, max: 1.25 });
  assert.deepEqual(roundedChargeScale([-1.23, 0.41], false), { min: -1.25, max: 0.45 });
  assert.deepEqual(roundedChargeScale([0.2], false), { min: -0.05, max: 0.2 });
});
