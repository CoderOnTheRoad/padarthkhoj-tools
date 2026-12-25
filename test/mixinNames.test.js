// Mixins are copied onto a page's prototype with Object.assign: a method with the same name as one of the
// page's own methods would silently replace it (this broke the DOS Plotter Style tab once). Check every pair.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PAIRS = [
  ['src/pages/ScientificDosPlotter.js', 'src/pages/dosPlotter/plotTools.js'],
  ['src/pages/FigureMaker.js', 'src/pages/figureMaker/fmExtras.js'],
  ['src/pages/FreeEnergyPlotter.js', 'src/pages/freeEnergyPlotter/textTools.js'],
];
const methods = text => new Set([...text.matchAll(/^ {2}(?:async |static |get |set )?([A-Za-z_$][\w$]*)\s*\(/gm)].map(m => m[1]).filter(n => !['if', 'for', 'while', 'switch', 'catch', 'return'].includes(n)));

for (const [page, mixin] of PAIRS) {
  test(`${mixin} does not replace a method of ${page}`, () => {
    const own = methods(readFileSync(page, 'utf8')), mine = methods(readFileSync(mixin, 'utf8'));
    const clash = [...mine].filter(n => own.has(n));
    assert.deepEqual(clash, [], `same names: ${clash.join(', ')}`);
  });
}
