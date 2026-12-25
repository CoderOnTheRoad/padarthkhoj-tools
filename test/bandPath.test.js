import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bandPathForCell, classifyLattice, reciprocal } from '../src/lib/bandPath.js';
import { BOHR, qeBravais, readQEInput, readStructure } from '../src/lib/structureFormats.js';
import { generateBandsWorkflow, generateQEInput, getSuggestedBandPath, primitiveCellCount } from '../src/lib/qeGenerator.js';
import { parseCIF } from '../src/lib/cifParser.js';

const rows = m => [0, 1, 2].map(k => [m[0][k], m[1][k], m[2][k]]);
const cell = (ibrav, cd) => rows(qeBravais(ibrav, cd));
/** |k| (1/Å, without 2π) of each special point, from its crystal coordinates in the cell's reciprocal basis. */
const lengths = (A, points) => { const B = reciprocal(A); return Object.fromEntries(Object.entries(points).map(([l, f]) => [l, Math.hypot(...[0, 1, 2].map(k => f[0] * B[0][k] + f[1] * B[1][k] + f[2] * B[2][k]))])); };
const close = (x, y, msg) => assert.ok(Math.abs(x - y) < 1e-9, `${msg}: ${x} ≠ ${y}`);

test('special points of the cubic lattices are at the textbook distances from Γ (pw.x ibrav 1, 2, 3, -3)', () => {
  const a = 5.4;
  const sc = bandPathForCell(cell(1, { 1: a / BOHR })), L1 = lengths(cell(1, { 1: a / BOHR }), sc.points);
  close(L1.X, 1 / (2 * a), 'sc X'); close(L1.M, Math.SQRT2 / (2 * a), 'sc M'); close(L1.R, Math.sqrt(3) / (2 * a), 'sc R');
  const fcc = bandPathForCell(cell(2, { 1: a / BOHR })), L2 = lengths(cell(2, { 1: a / BOHR }), fcc.points);
  assert.equal(fcc.variant, 'FCC');
  close(L2.X, 1 / a, 'fcc X'); close(L2.L, Math.sqrt(3) / (2 * a), 'fcc L'); close(L2.W, Math.sqrt(5) / (2 * a), 'fcc W'); close(L2.K, 3 * Math.SQRT2 / (4 * a), 'fcc K'); close(L2.U, 3 * Math.SQRT2 / (4 * a), 'fcc U');
  for (const ib of [3, -3]) {
    const A = cell(ib, { 1: a / BOHR }), b = bandPathForCell(A), L = lengths(A, b.points);
    assert.equal(b.variant, 'BCC');
    close(L.H, 1 / a, `bcc(${ib}) H`); close(L.N, Math.SQRT2 / (2 * a), `bcc(${ib}) N`); close(L.P, Math.sqrt(3) / (2 * a), `bcc(${ib}) P`);
  }
});

test('hexagonal and tetragonal points; rhombohedral and body-centred tetragonal variants', () => {
  const a = 3.2, c = 5.1;
  const A = cell(4, { 1: a / BOHR, 3: c / a }), h = bandPathForCell(A), L = lengths(A, h.points);
  close(L.M, 1 / (Math.sqrt(3) * a), 'hex M'); close(L.K, 2 / (3 * a), 'hex K'); close(L.A, 1 / (2 * c), 'hex A');
  assert.equal(h.pathText, 'Γ–M–K–Γ–A–L–H–A | L–M | K–H');
  assert.equal(bandPathForCell(cell(7, { 1: 4 / BOHR, 3: 0.8 })).variant, 'BCT1');
  assert.equal(bandPathForCell(cell(7, { 1: 4 / BOHR, 3: 1.6 })).variant, 'BCT2');
  assert.equal(bandPathForCell(cell(5, { 1: 4 / BOHR, 4: 0.3 })).variant, 'RHL1');
  assert.equal(bandPathForCell(cell(-5, { 1: 4 / BOHR, 4: -0.3 })).variant, 'RHL2');
  // ibrav 5 and -5 are the same lattice in two orientations: the same path
  assert.equal(bandPathForCell(cell(5, { 1: 4 / BOHR, 4: 0.3 })).pathText, bandPathForCell(cell(-5, { 1: 4 / BOHR, 4: 0.3 })).pathText);
});

test('the lattice is found from the cell alone (ibrav = 0, rotated, non-reduced bases)', () => {
  assert.equal(classifyLattice([[0, 2, 2], [2, 0, 2], [2, 2, 0]]).type, 'FCC');
  assert.equal(classifyLattice([[4, 0, 0], [0, 4, 0], [0, 0, 4]]).type, 'CUB');            // conventional fcc cube = simple cubic cell
  assert.equal(classifyLattice([[0, 2, 2], [2, 2, 4], [2, 2, 0]]).type, 'FCC');           // a1 + a2 instead of a2
  assert.equal(classifyLattice([[3, 0, 0], [1.5, 3 * Math.sqrt(3) / 2, 0], [0, 0, 5]]).type, 'HEX');
});

test('centred lattices: pw.x gets one atom per site of its primitive cell, in its own frame', () => {
  const cif = parseCIF(fs.readFileSync(new URL('../benchmarks/fixtures/xrd/CeO2.cif', import.meta.url), 'utf8'));
  const input = generateQEInput('scf', cif, { cellChoice: 'primitive' });
  assert.match(input, /ibrav\s+=\s+2,/);
  assert.match(input, /nat\s+=\s+3,/);
  const q = readQEInput(input), ref = readStructure('CeO2.cif', fs.readFileSync(new URL('../benchmarks/fixtures/xrd/CeO2.cif', import.meta.url), 'utf8'));
  // Ce–O and O–O nearest distances of fluorite are kept
  const nearest = (m, el1, el2) => { const A = rows(m.mat); let best = Infinity; m.atoms.filter(x => x.el === el1).forEach(p => m.atoms.filter(x => x.el === el2).forEach(q2 => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const d = Math.hypot(...[0, 1, 2].map(t => q2[['x', 'y', 'z'][t]] + i * A[0][t] + j * A[1][t] + k * A[2][t] - p[['x', 'y', 'z'][t]])); if (d > 1e-3) best = Math.min(best, d); } })); return best; };
  close(nearest(q, 'Ce', 'O'), nearest(ref, 'Ce', 'O'), 'Ce–O'); close(nearest(q, 'O', 'O'), nearest(ref, 'O', 'O'), 'O–O');
  assert.equal(primitiveCellCount(q), 1);
  assert.equal(getSuggestedBandPath(cif).variant, 'FCC');
});

test('a cell holding several primitive cells gets a folded-bands warning', () => {
  const cif = parseCIF(fs.readFileSync(new URL('../benchmarks/fixtures/xrd/corundum.cif', import.meta.url), 'utf8'));
  const s = getSuggestedBandPath(cif);
  assert.equal(s.primitiveCells, 3);
  assert.match(s.warning, /3 primitive cells/);
  assert.match(generateBandsWorkflow(cif, { baseName: 'al2o3' }).files[1].text, /WARNING: This cell holds 3 primitive cells/);
});
