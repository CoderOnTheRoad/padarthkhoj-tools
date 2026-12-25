import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampInside, clampPanelWidth, loadUiState, saveUiState, snapSide, uiKey } from '../src/lib/dockLayout.js';

test('a dropped toolbar snaps to the nearest edge within the threshold, otherwise floats', () => {
  const view = { width: 1000, height: 700 };
  assert.equal(snapSide({ x: 12, y: 200, w: 100, h: 300 }, view), 'left');
  assert.equal(snapSide({ x: 870, y: 200, w: 100, h: 300 }, view), 'right');
  assert.equal(snapSide({ x: 300, y: 5, w: 500, h: 60 }, view), 'top');
  assert.equal(snapSide({ x: 300, y: 630, w: 500, h: 60 }, view), 'bottom');
  assert.equal(snapSide({ x: 400, y: 300, w: 100, h: 100 }, view), 'float');
  assert.equal(snapSide({ x: 10, y: 8, w: 100, h: 100 }, view), 'top', 'a corner goes to the nearer edge');
});

test('a floating toolbar stays inside the view', () => {
  const view = { width: 800, height: 600 };
  assert.deepEqual(clampInside(-50, 900, 100, 200, view), { x: 8, y: 392 });
  assert.deepEqual(clampInside(300, 200, 100, 200, view), { x: 300, y: 200 });
});

test('panel widths stay within their limits on wide and narrow pages', () => {
  assert.equal(clampPanelWidth(100, { pageWidth: 1400 }), 260);
  assert.equal(clampPanelWidth(5000, { pageWidth: 1400 }), 840);
  assert.equal(clampPanelWidth(600, { pageWidth: 700 }), 380, 'leaves room for the view');
  assert.equal(clampPanelWidth(600, { pageWidth: 500 }), 260, 'never below the minimum');
});

test('UI state: defaults, saved values of the right type only, bad storage ignored', () => {
  const store = new Map(); const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const defaults = { side: 'left', hidden: false, x: null };
  assert.deepEqual(loadUiState('a', defaults, storage), defaults);
  saveUiState('a', { side: 'top', hidden: true, x: 40, junk: 1 }, storage);
  assert.deepEqual(loadUiState('a', defaults, storage), { side: 'top', hidden: true, x: 40 });
  store.set('b', '{"side": 3, "hidden": "yes"}'); assert.deepEqual(loadUiState('b', defaults, storage), defaults);
  store.set('c', '{not json'); assert.deepEqual(loadUiState('c', defaults, storage), defaults);
  assert.deepEqual(loadUiState('d', defaults, null), defaults);
  assert.equal(uiKey('dock', 'structure-builder'), 'pk-ui:dock:structure-builder');
});
