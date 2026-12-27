import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeDock } from '../src/lib/vestaStyle.js';

// A dock whose height, like in the browser, is only final when nothing inside it is animating:
// just after leaving the compact size it still reads 24 px too small.
function fakeDock() {
  const classes = new Set();
  const dock = {
    style: {}, offsetWidth: 110, pkDock: { side: 'left' }, querySelectorAll: () => [],
    classList: { contains: c => classes.has(c), add: c => classes.add(c), remove: c => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
  };
  let was = false;
  Object.defineProperty(dock, 'offsetHeight', { get: () => {
    const compact = classes.has('vesta-compact'), settled = compact === was || classes.has('pk-dock-measuring');
    if (settled) was = compact;
    return compact ? 384 : settled ? 631 : 607;
  } });
  return { dock, classes };
}

test('the tool panel keeps one size when the window has room for the half-animated panel only', () => {
  const { dock, classes } = fakeDock();
  const badge = { classList: { contains: () => false }, tagName: 'DIV', getBoundingClientRect: () => ({ left: 14, right: 1038, top: 14, bottom: 48, width: 1024, height: 34 }) };
  const help = { classList: { contains: () => false }, tagName: 'DIV', getBoundingClientRect: () => ({ left: 14, right: 40, top: 688, bottom: 714, width: 26, height: 26 }) };
  const container = { children: [dock, badge, help], closest: () => null, getBoundingClientRect: () => ({ left: 0, right: 1052, top: 0, bottom: 728, width: 1052, height: 728 }) };
  const viewer = { vesta: { dock }, container, canvas: null };
  const seen = new Set();
  for (let i = 0; i < 6; i++) { placeDock(viewer); seen.add(`${classes.has('vesta-compact')} ${dock.style.top}`); assert.equal(classes.has('pk-dock-measuring'), false); }
  assert.deepEqual([...seen], ['true 176px']);
});

test('nothing inside the panel animates while it is measured', () => {
  assert.match(readFileSync(new URL('../src/styles/vestaViewer.css', import.meta.url), 'utf8'), /\.pk-dock-measuring \* \{ transition: none !important; \}/);
});
