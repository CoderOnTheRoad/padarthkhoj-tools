// Cells for the band-path reference: every pw.x ibrav (random parameters covering all Setyawan–Curtarolo
// variants), plus ibrav = 0 cells (rotated, non-reduced bases, conventional cells of centred lattices).
// Writes benchmarks/fixtures/band-paths/cells.json; make-band-path-reference.py adds ASE's paths.
import { writeFileSync } from 'node:fs';
import { BOHR, qeBravais } from '../../src/lib/structureFormats.js';

let seed = 20261115;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const between = (a, b) => a + (b - a) * rand();
const rows = m => [0, 1, 2].map(k => [m[0][k], m[1][k], m[2][k]]);
const cells = [];
const push = (name, A, extra = {}) => cells.push({ name, cell: A.map(v => v.map(x => +x.toFixed(10))), ...extra });

for (const ibrav of [1, 2, 3, -3, 4, 5, -5, 6, 7, 8, 9, -9, 91, 10, 11, 12, -12, 13, -13, 14]) {
  for (let n = 0; n < 12; n++) {
    const a = between(3, 7), cd = { 1: a / BOHR, 2: between(1.05, 1.9), 3: between(0.55, 2.4), 4: between(-0.45, 0.45), 5: between(-0.45, 0.45), 6: between(-0.45, 0.45) };
    if ([5, -5].includes(ibrav)) cd[4] = between(-0.45, 0.9);
    if ([8, 9, -9, 91, 10, 11].includes(ibrav)) cd[3] = between(1.05, 2.4) * (rand() < 0.5 ? 1 : 1 / cd[2]);
    if (ibrav === 14) { const v = 1 + 2 * cd[4] * cd[5] * cd[6] - cd[4] ** 2 - cd[5] ** 2 - cd[6] ** 2; if (v < 0.3) { n--; continue; } }
    push(`ibrav ${ibrav} #${n + 1}`, rows(qeBravais(ibrav, cd)), { ibrav, celldm: cd });
  }
}
// Exact boundary variants: ORCF3 (1/a² = 1/b² + 1/c²), BCT with c = a is cubic, MCLC2/4 are measure-zero and left to ASE
{ const b = 5, c = 7, a = 1 / Math.sqrt(1 / b ** 2 + 1 / c ** 2); push('ORCF3 boundary', [[0, b / 2, c / 2], [a / 2, 0, c / 2], [a / 2, b / 2, 0]]); }
// C-centred monoclinic in the Setyawan–Curtarolo setting, chosen to cover MCLC1, MCLC3 and MCLC5 (a, b ≤ c, α < 90°)
const MCLC = { MCLC1: [[2.8062, 7.0846, 8.5475, 37.6], [2.1527, 5.2485, 8.7717, 46.303], [3.038, 5.2928, 7.8991, 66.54], [4.2482, 4.6338, 6.8537, 73.713]],
  MCLC3: [[4.9726, 4.6969, 7.5008, 74.422], [6.5737, 2.0126, 5.1247, 69.786], [7.0255, 5.3387, 7.6903, 32.828], [5.1256, 4.3595, 6.6319, 22.041]],
  MCLC5: [[3.3726, 7.6716, 8.8691, 22.111], [3.2996, 4.5327, 4.6624, 35.297], [4.6273, 4.9749, 5.9131, 35.93], [7.9553, 7.1597, 7.3822, 42.956]] };
for (const [v, list] of Object.entries(MCLC)) list.forEach(([a, b, c, al], i) => {
  const r = al * Math.PI / 180;
  push(`${v} setting #${i + 1}`, [[a / 2, b / 2, 0], [-a / 2, b / 2, 0], [0, c * Math.cos(r), c * Math.sin(r)]]);
});
// ibrav = 0 cells
const R = (t, u) => { const [x, y, z] = u, c = Math.cos(t), s = Math.sin(t), n = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  const d = n[0] * x + n[1] * y + n[2] * z, cr = [n[1] * z - n[2] * y, n[2] * x - n[0] * z, n[0] * y - n[1] * x];
  return [0, 1, 2].map(k => [x, y, z][k] * c + cr[k] * s + n[k] * d * (1 - c)); };
const mix = (A, M) => M.map(r => [0, 1, 2].map(k => r[0] * A[0][k] + r[1] * A[1][k] + r[2] * A[2][k]));
const unimodular = [[[1, 1, 0], [0, 1, 0], [0, 0, 1]], [[1, 0, 0], [1, 1, 1], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [1, 1, 1]], [[1, -1, 0], [0, 1, 1], [0, 0, 1]]];
let k = 0;
for (const c of cells.filter(x => x.ibrav !== undefined && x.name.endsWith('#1'))) {
  const M = unimodular[k++ % unimodular.length], t = between(0.3, 2.5);
  push(`${c.name.replace(' #1', '')}, ibrav = 0, rotated, non-reduced basis`, mix(c.cell, M).map(v => R(t, v)));
}
for (const c of cells.filter(x => /setting #1$/.test(x.name))) push(`${c.name}, rotated, non-reduced basis`, mix(c.cell, unimodular[1]).map(v => R(1.1, v)));
push('FCC primitive 60° cell (ibrav = 0)', [[0, 2, 2], [2, 0, 2], [2, 2, 0]]);
push('FCC conventional cube (ibrav = 0)', [[4, 0, 0], [0, 4, 0], [0, 0, 4]]);
push('Hexagonal with b at 60° (ibrav = 0)', [[3, 0, 0], [1.5, 3 * Math.sqrt(3) / 2, 0], [0, 0, 5]]);
for (let n = 0; n < 20; n++) {   // random triclinic cells
  const A = [[between(3, 7), 0, 0], [between(-2, 2), between(3, 7), 0], [between(-2, 2), between(-2, 2), between(3, 7)]];
  push(`random cell #${n + 1} (ibrav = 0)`, A);
}
writeFileSync(new URL('../fixtures/band-paths/cells.json', import.meta.url), JSON.stringify(cells, null, 1) + '\n');
console.log(`${cells.length} cells`);
