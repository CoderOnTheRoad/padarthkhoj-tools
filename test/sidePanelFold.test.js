import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PANEL_SECTIONS, startsOpen } from '../src/lib/sidePanel.js';

test('panel sections: all open by default; “first” opens only the first of each group', () => {
  assert.equal(startsOpen(undefined, 3), true);
  assert.equal(startsOpen('first', 0), true);
  assert.equal(startsOpen('first', 1), false);
  assert.equal(PANEL_SECTIONS['image-studio'][2], 'first');
  assert.match(PANEL_SECTIONS['image-studio'][0], /:not\(\.ist-sel\)/);   // the selection card never folds
});
