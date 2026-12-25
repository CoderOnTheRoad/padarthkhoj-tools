import test from 'node:test';
import assert from 'node:assert/strict';
import { matchTool } from '../src/lib/sidebarNav.js';

test('matchTool ranks name starts above word starts above substrings', () => {
  assert.equal(matchTool('', 'DOS Plotter'), 1);
  assert.equal(matchTool('dos', 'DOS Plotter'), 4);
  assert.equal(matchTool('plot', 'DOS Plotter'), 3);
  assert.equal(matchTool('lott', 'DOS Plotter'), 2);
  assert.equal(matchTool('xyz', 'DOS Plotter'), 0);
});

test('matchTool finds tools by alias words', () => {
  assert.ok(matchTool('d-band', 'Orbital Metrics Calculator', 'd-band centre center orbital metrics') > 0);
  assert.ok(matchTool('acf', 'Bader Charge Studio', 'bader acf charge') > 0);
  assert.equal(matchTool('acf', 'DOS Plotter', 'dos plot'), 0);
});
