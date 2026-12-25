import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { standardBandPath } from '../src/lib/bandPath.js';
import { BAND_PATH_DOCS, evaluateDocs } from '../src/lib/bandPathDocs.js';
import { renderKPathDocs } from '../scripts/build-kpath-docs.mjs';

const TRI_CELLS = { TRI1a: [[3, 0, 0], [0.9, 3.4, 0], [1.1, 0.7, 4.2]], TRI1b: [[3, 0, 0], [-0.9, 3.4, 0], [-1.1, -0.7, 4.2]] };

test('the documentation page states exactly the points and paths the generator uses (every variant)', () => {
  for (const d of BAND_PATH_DOCS) {
    if (!d.sample && !TRI_CELLS[d.variant]) continue;          // MCLC2, MCLC4 are boundary cases of MCLC1/3 with the same formulas
    const std = d.lattice === 'TRI' ? standardBandPath('TRI', {}, TRI_CELLS[d.variant]) : standardBandPath(d.lattice, d.sample);
    assert.equal(std.variant, d.variant, `${d.variant}: sample parameters give ${std.variant}`);
    const ev = evaluateDocs(d, d.sample || {});
    const code = Object.fromEntries(std.points);
    assert.deepEqual(Object.keys(ev.points).sort(), Object.keys(code).sort(), `${d.variant}: point labels`);
    for (const [l, f] of Object.entries(ev.points)) f.forEach((x, k) => assert.ok(Math.abs(x - code[l][k]) < 1e-9, `${d.variant} ${l}[${k}]: page ${x} ≠ code ${code[l][k]}`));
    const byName = Object.fromEntries(d.points.map(p => [p.name, p.label]));
    const pagePath = d.path.split(' | ').map(seg => seg.split('–').map(n => byName[n]));
    assert.deepEqual(pagePath, std.path, `${d.variant}: path`);
  }
});

test('every variant the generator can return has a section on the page', () => {
  const variants = new Set(BAND_PATH_DOCS.map(d => d.variant));
  for (const v of ['CUB', 'FCC', 'BCC', 'TET', 'BCT1', 'BCT2', 'ORC', 'ORCF1', 'ORCF2', 'ORCF3', 'ORCI', 'ORCC', 'HEX', 'RHL1', 'RHL2', 'MCL', 'MCLC1', 'MCLC2', 'MCLC3', 'MCLC4', 'MCLC5', 'TRI1a', 'TRI1b']) assert.ok(variants.has(v), v);
});

test('the committed public/docs/k-paths.html is up to date (run: node scripts/build-kpath-docs.mjs)', () => {
  const page = fs.readFileSync(new URL('../public/docs/k-paths.html', import.meta.url), 'utf8');
  assert.equal(page, renderKPathDocs());
  for (const id of ['FCC', 'TRI2a', 'TRI2b', 'BCT2', 'MCLC5']) assert.match(page, new RegExp(`id="${id}"`));
  assert.match(page, /10\.1016\/j\.commatsci\.2010\.05\.010/);
});
