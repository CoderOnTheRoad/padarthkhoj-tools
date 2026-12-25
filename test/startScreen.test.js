import test from 'node:test';
import assert from 'node:assert/strict';
import { START_SCREENS, PREVIEWS } from '../src/lib/startScreen.js';

test('every starting screen has a drawing and three steps', () => {
  for (const [tool, spec] of Object.entries(START_SCREENS)) {
    assert.ok(PREVIEWS[spec.preview], `${tool}: drawing ${spec.preview}`);
    assert.equal(spec.steps.length, 3, `${tool}: three steps`);
    assert.ok(['inside', 'after'].includes(spec.place), `${tool}: place`);
  }
});

test('drawings are plain SVG fragments without scripts or event handlers', () => {
  for (const [name, svg] of Object.entries(PREVIEWS)) {
    assert.ok(svg.length > 20, name);
    assert.doesNotMatch(svg, /<script|on\w+=|javascript:/i, name);
  }
});
