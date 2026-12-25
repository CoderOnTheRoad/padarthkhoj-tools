import test from 'node:test';
import assert from 'node:assert/strict';
import { GLYPHS, SHORTCUTS, iconSvg } from '../src/lib/polish.js';

test('every symbol maps to a drawn icon', () => {
  for (const [glyph, name] of Object.entries(GLYPHS)) {
    const svg = iconSvg(name);
    assert.match(svg, /<path|<circle|<rect|<ellipse/, `${glyph} → ${name}`);
    assert.doesNotMatch(svg, /undefined/, `${glyph} → ${name}`);
  }
});

test('scientific symbols are not treated as icons', () => {
  for (const s of ['Δ', 'ΔG', '½', '∫', 'Å', 'θ', '⇌', '→']) assert.equal(GLYPHS[s], undefined, s);
});

test('the shortcut sheet lists keys and what they do', () => {
  const rows = SHORTCUTS.flatMap(([, r]) => r);
  assert.ok(rows.length >= 10);
  for (const [keys, what] of rows) { assert.ok(keys.length >= 1); assert.ok(what.length > 3); }
});
