import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tickDecimals } from '../src/lib/dosPlotRender.js';

test('tick numbers never repeat or mislead: more decimals are used when needed', () => {
  assert.equal(tickDecimals(-1, 0, 10, 0), 1);    // −1.0 −0.9 … 0.0, not −1 −1 … 0
  assert.equal(tickDecimals(-2, 2, 8, 0), 1);     // steps of 0.5
  assert.equal(tickDecimals(-5, 3, 8, 0), 0);     // whole numbers stay whole
  assert.equal(tickDecimals(-4, 4, 5, 2), 2);     // never fewer than asked
  assert.equal(tickDecimals(0, 1, 4, 0), 2);      // 0.25 steps
  assert.equal(tickDecimals(0, 1, 3, 0), 2);      // 0.33 steps: within 2 % of the step
  assert.equal(tickDecimals(1, 1, 4, 0), 0);      // empty range: unchanged
});
