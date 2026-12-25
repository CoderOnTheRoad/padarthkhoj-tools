// Band-structure k-paths and the cell pw.x builds (src/lib/bandPath.js, src/lib/qeGenerator.js).
//  1. 297 cells (all 20 pw.x ibrav values with random parameters, the MCLC variants, and ibrav = 0 cells
//     that are rotated or given in non-reduced bases) against ASE 3.29: Bravais lattice and variant, path, and
//     every special point equal to ASE's up to one symmetry operation of the lattice (and whole reciprocal vectors).
//     Triclinic cells, for which the reduced cell can be chosen in more than one way, are checked for validity.
//  2. Textbook distances of special points from Γ for the cubic and hexagonal lattices (independent of ASE).
//  3. Generated pw.x inputs for ten centred crystals and the repository CIFs: the structure pw.x builds
//     equals the CIF's (density and nearest-neighbour distances), with one atom per site of the primitive cell.
//  4. Cells that hold several primitive cells are found and reported (folded bands).
//  5. SeeK-path 2.2.2: path segments and points for primitive lattices, TiO2 and the FCC / BCC points; and for 215 space
//     groups, whether the crystal needs segments beyond the standard path of its lattice.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { bandPathForCell, reciprocal, reduce } from '../../src/lib/bandPath.js';
import { bandSegments } from '../../src/lib/bandPathInput.js';
import { uncoveredSegments } from '../../src/lib/bandSymmetry.js';
import { parseCIF } from '../../src/lib/cifParser.js';
import { generateBandsWorkflow, generateQEInput, getSuggestedBandPath, primitiveCellCount } from '../../src/lib/qeGenerator.js';
import { BOHR, qeBravais, readQEInput, readStructure } from '../../src/lib/structureFormats.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.resolve(root, '..');
const rules = [], cases = [];
const check = (scope, rule, passed, detail, error = null) => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail, error });
let maxErr = 0;
const run = async (name, fn) => { const t = performance.now(), n0 = rules.length; await fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };

const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const det = M => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
const inv = M => { const d = det(M); return [[(M[1][1] * M[2][2] - M[1][2] * M[2][1]) / d, (M[0][2] * M[2][1] - M[0][1] * M[2][2]) / d, (M[0][1] * M[1][2] - M[0][2] * M[1][1]) / d], [(M[1][2] * M[2][0] - M[1][0] * M[2][2]) / d, (M[0][0] * M[2][2] - M[0][2] * M[2][0]) / d, (M[0][2] * M[1][0] - M[0][0] * M[1][2]) / d], [(M[1][0] * M[2][1] - M[1][1] * M[2][0]) / d, (M[0][1] * M[2][0] - M[0][0] * M[2][1]) / d, (M[0][0] * M[1][1] - M[0][1] * M[1][0]) / d]]; };
const mm = (X, Y) => X.map(r => [0, 1, 2].map(k => r[0] * Y[0][k] + r[1] * Y[1][k] + r[2] * Y[2][k]));
const rows = m => [0, 1, 2].map(k => [m[0][k], m[1][k], m[2][k]]);

/** Point-group operations of the lattice in the basis A: whole-number W with W G Wᵀ = G (found in a reduced basis). */
function latticeOps(A0) {
  const R = reduce(A0), B = reciprocal(A0);
  const T = R.map(v => B.map(b => Math.round(dot(v, b)))), Ti = inv(T);
  const G = R.map(u => R.map(v => dot(u, v)));
  const cand = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) if (i || j || k) cand.push({ n: [i, j, k], v: [0, 1, 2].map(q => i * R[0][q] + j * R[1][q] + k * R[2][q]) });
  const byRow = [0, 1, 2].map(t => cand.filter(c => Math.abs(dot(c.v, c.v) - G[t][t]) < 1e-6 * G[t][t]));
  const ops = [];
  for (const r0 of byRow[0]) for (const r1 of byRow[1]) {
    if (Math.abs(dot(r0.v, r1.v) - G[0][1]) > 1e-6 * G[0][0]) continue;
    for (const r2 of byRow[2]) {
      if (Math.abs(dot(r0.v, r2.v) - G[0][2]) > 1e-6 * G[0][0] || Math.abs(dot(r1.v, r2.v) - G[1][2]) > 1e-6 * G[0][0]) continue;
      ops.push(mm(mm(Ti, [r0.n, r1.n, r2.n]), T).map(r => r.map(Math.round)));
    }
  }
  return ops;
}
const sameModInteger = (f, g) => f.every((x, i) => { const d = x - g[i]; return Math.abs(d - Math.round(d)) < 1e-6; });

// ── 1. ASE reference ─────────────────────────────────────────────────────────
const cellsText = await readFile(path.join(root, 'fixtures/band-paths/cells.json'), 'utf8');
const refText = await readFile(path.join(root, 'fixtures/band-paths/reference.json'), 'utf8');
const cells = JSON.parse(cellsText), ref = JSON.parse(refText);
await run('ase-reference', () => {
  const sha = t => createHash('sha256').update(t).digest('hex');
  check('Fixtures', 'cells and ASE reference recorded', ref.cells.length === cells.length, `${cells.length} cells; SHA-256 ${sha(cellsText).slice(0, 12)}… / ${sha(refText).slice(0, 12)}…`);
  const groups = {};
  cells.forEach((c, n) => {
    const r = ref.cells[n], family = r.lattice;
    const g = (groups[family] ||= { total: 0, ok: 0, bad: [] });
    g.total++;
    let mine; try { mine = bandPathForCell(c.cell); } catch (e) { g.bad.push(`${c.name}: ${e.message}`); return; }
    if (family === 'TRI') {
      // Triclinic: the variant depends on which reduced cell is chosen; check what must hold for any choice
      const pts = mine.points, half = Object.values(pts).every(f => f.every(x => Math.abs(2 * x - Math.round(2 * x)) < 1e-9));
      // the reduced reciprocal basis behind the points: TRI…a  b1 = 2X, b2 = 2Y, b3 = 2Z;  TRI…b  b1 = 2Y, b2 = −2X, b3 = 2M
      const two = (f, k = 2) => f.map(v => k * v);
      const [X, Y, Z] = /a$/.test(mine.variant) ? [two(pts.X), two(pts.Y), two(pts.Z)] : [two(pts.Y), two(pts.X, -2), two(pts.M)];
      const basis = Math.abs(Math.abs(det([X, Y, Z])) - 1) < 1e-9;
      const B = reciprocal(c.cell), cart = f => [0, 1, 2].map(k => f[0] * B[0][k] + f[1] * B[1][k] + f[2] * B[2][k]);
      const K = [X, Y, Z].map(cart), ang = (u, v) => Math.acos(dot(u, v) / Math.hypot(...u) / Math.hypot(...v)) * 180 / Math.PI;
      const angs = [ang(K[1], K[2]), ang(K[0], K[2]), ang(K[0], K[1])];
      const typeOk = /a$/.test(mine.variant) ? angs.every(x => x >= 90 - 1e-6) && angs[2] <= Math.min(angs[0], angs[1]) + 1e-6 : angs.every(x => x <= 90 + 1e-6) && angs[2] >= Math.max(angs[0], angs[1]) - 1e-6;
      const shortest = K.every(k => [-1, 1].every(s => K.every(o => o === k || Math.hypot(...k.map((x, q) => x + s * o[q])) >= Math.hypot(...k) - 1e-9)));
      const pathOk = mine.segments.map(s => s.join('')).join(',') === 'XGY,LGZ,NGM,RG';
      if (half && basis && typeOk && shortest && pathOk) g.ok++; else g.bad.push(`${c.name}: half ${half} basis ${basis} angles ${typeOk} reduced ${shortest} path ${pathOk}`);
      return;
    }
    const asePath = r.path.split(',').map(s => s.match(/[A-Z]\d?/g));
    const pathSame = JSON.stringify(asePath) === JSON.stringify(mine.segments);
    const labels = Object.keys(r.points), labelsSame = labels.length === Object.keys(mine.points).length && labels.every(l => mine.points[l]);
    const ops = latticeOps(c.cell);
    const W = labelsSame && ops.find(Wm => labels.every(l => sameModInteger(mine.points[l], Wm.map(row => dot(row, r.points[l])))));
    if (r.variant === mine.variant && pathSame && W) g.ok++;
    else g.bad.push(`${c.name}: ASE ${r.variant} ${r.path}, here ${mine.variant} ${mine.segments.map(s => s.join('')).join(',')}${W ? '' : ' (points differ)'}`);
  });
  for (const [family, g] of Object.entries(groups)) {
    check('ASE 3.29', family === 'TRI' ? `TRI (${g.total} cells): valid reduced cell, half-integer points, variant conditions, path` : `${family} (${g.total} cells): variant, path and all special points`, g.ok === g.total, g.bad.slice(0, 3).join('; ') || `${g.ok}/${g.total}`);
  }
  const variants = new Set(ref.cells.map(c => c.variant));
  check('ASE 3.29', 'variants covered (all but MCLC2, MCLC4, TRI2a and TRI2b, which need an exact 90° reciprocal angle or an exact equality)', variants.size >= 21, [...variants].sort().join(', '));
});

// ── 2. Textbook distances from Γ ────────────────────────────────────────────
await run('distances', () => {
  const kLen = (A, f) => { const B = reciprocal(A); return Math.hypot(...[0, 1, 2].map(k => f[0] * B[0][k] + f[1] * B[1][k] + f[2] * B[2][k])); };
  const a = 5.4, c = 6.1;
  const want = {
    1: { X: 1 / (2 * a), M: Math.SQRT2 / (2 * a), R: Math.sqrt(3) / (2 * a) },
    2: { X: 1 / a, L: Math.sqrt(3) / (2 * a), W: Math.sqrt(5) / (2 * a), K: 3 * Math.SQRT2 / (4 * a), U: 3 * Math.SQRT2 / (4 * a) },
    3: { H: 1 / a, N: Math.SQRT2 / (2 * a), P: Math.sqrt(3) / (2 * a) },
    '-3': { H: 1 / a, N: Math.SQRT2 / (2 * a), P: Math.sqrt(3) / (2 * a) },
    4: { M: 1 / (Math.sqrt(3) * a), K: 2 / (3 * a), A: 1 / (2 * c), L: Math.hypot(1 / (Math.sqrt(3) * a), 1 / (2 * c)), H: Math.hypot(2 / (3 * a), 1 / (2 * c)) },
    6: { X: 1 / (2 * a), M: Math.SQRT2 / (2 * a), Z: 1 / (2 * c), A: Math.hypot(Math.SQRT2 / (2 * a), 1 / (2 * c)) },
    8: { X: 1 / (2 * a), Y: 1 / (2 * c), Z: 1 / (2 * 1.3 * a) },        // the convention orders the axes a < b < c: here 5.4 < 6.1 < 7.02 Å
  };
  for (const [ib, pts] of Object.entries(want)) {
    const A = rows(qeBravais(Number(ib), { 1: a / BOHR, 2: 1.3, 3: c / a }));
    const p = bandPathForCell(A).points;
    const e = Math.max(...Object.entries(pts).map(([l, v]) => Math.abs(kLen(A, p[l]) - v)));
    maxErr = Math.max(maxErr, e);
    check('Distances from Γ', `ibrav = ${ib}: ${Object.keys(pts).join(', ')}`, e < 1e-12, `largest difference ${e.toExponential(1)} Å⁻¹ (no 2π)`, e);
  }
});

// ── 3. The structure pw.x builds ─────────────────────────────────────────────
const vol = m => Math.abs(det(rows(m.mat)));
function nearestByElement(m) {
  const A = rows(m.mat), out = {};
  m.atoms.forEach(a => {
    let best = Infinity;
    m.atoms.forEach(b => { for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (let r = -1; r <= 1; r++) {
      const d = Math.hypot(...[0, 1, 2].map(k => b[['x', 'y', 'z'][k]] + p * A[0][k] + q * A[1][k] + r * A[2][k] - a[['x', 'y', 'z'][k]]));
      if (d > 1e-3 && d < best) best = d;
    } });
    (out[a.el] ||= new Set()).add(best.toFixed(4));
  });
  return JSON.stringify(Object.fromEntries(Object.entries(out).sort().map(([k, v]) => [k, [...v].sort()])));
}
const EXPECT = { Fe_bcc: ['BCC', 1], NaCl: ['FCC', 1], Si_diamond: ['FCC', 1], TiO2_anatase: ['BCT2', 1], In_bct: ['BCT2', 1], alpha_U: ['ORCC', 1], TiSi2_Fddd: ['ORCF', 1], Immm_example: ['ORCI', 1], C2m_example: ['MCLC', 1], Bi_R3m_hex: ['HEX', 3], CeO2: ['FCC', 1], corundum: ['HEX', 3], rutile: ['TET', 1], ZnO: ['HEX', 1], ZrO2_mono: ['MCL', 1] };
await run('generated-inputs', async () => {
  const dirs = ['fixtures/band-paths/centred', 'fixtures/xrd'];
  for (const dir of dirs) for (const f of (await readdir(path.join(root, dir))).filter(n => n.endsWith('.cif')).sort()) {
    const text = await readFile(path.join(root, dir, f), 'utf8'), name = f.replace(/\.cif$/, '');
    if (name === 'CuAu_disordered') continue;                                     // partial occupancies: not a pw.x structure
    const cif = parseCIF(text); cif.filename = f;
    const input = generateQEInput('bands-scf', cif), q = readQEInput(input), refModel = readStructure(f, text);
    const density = (q.atoms.length / vol(q)) / (refModel.atoms.length / vol(refModel));
    const same = nearestByElement(q) === nearestByElement(refModel);
    const s = getSuggestedBandPath(cif);
    const [variant, cellsWanted] = EXPECT[name] || [];
    const vOk = !variant || s.variant.startsWith(variant);
    check('Generated pw.x input', `${name} (ibrav = ${cif.symmetry?.ibrav}): structure, ${s.variant} path, ${s.primitiveCells} primitive cell${s.primitiveCells > 1 ? 's' : ''}`,
      same && Math.abs(density - 1) < 1e-6 && vOk && (!cellsWanted || s.primitiveCells === cellsWanted) && primitiveCellCount(q) === s.primitiveCells,
      `${refModel.atoms.length} → ${q.atoms.length} atoms; density ratio ${density.toFixed(8)}; nearest distances ${same ? 'equal' : 'differ'}${variant ? `; expected ${variant}` : ''}`);
  }
  // Full cell (the default outside bands): every atom of the file, the same volume and distances; an edited centred cell is never reduced
  for (const f of ['Fe_bcc', 'NaCl', 'Si_diamond', 'TiO2_anatase', 'In_bct', 'alpha_U', 'TiSi2_Fddd', 'Immm_example', 'C2m_example']) {
    const text = await readFile(path.join(root, `fixtures/band-paths/centred/${f}.cif`), 'utf8'), cif = parseCIF(text), refModel = readStructure(`${f}.cif`, text);
    const q = readQEInput(generateQEInput('scf', cif)), edited = parseCIF(text);
    edited.atoms[0].sym = 'Kr';
    const e = readQEInput(generateQEInput('bands-scf', edited));
    let refused = false; try { generateQEInput('scf', edited, { cellChoice: 'primitive' }); } catch { refused = true; }
    check('Full and edited cells', `${f}: full cell keeps all ${cif.atoms.length} atoms; one replaced atom blocks the primitive cell`,
      q.atoms.length === cif.atoms.length && Math.abs(vol(q) / vol(refModel) - 1) < 1e-6 && nearestByElement(q) === nearestByElement(refModel)
        && e.atoms.length === cif.atoms.length && e.atoms.filter(a => a.el === 'Kr').length === 1 && refused,
      `${q.atoms.length} atoms, volume ratio ${(vol(q) / vol(refModel)).toFixed(8)}; edited: ${e.atoms.length} atoms, primitive ${refused ? 'refused' : 'accepted'}`);
  }
  // ibrav = -13 is written with cosAC (C-centred monoclinic, unique axis b)
  const c2m = parseCIF(await readFile(path.join(root, 'fixtures/band-paths/centred/C2m_example.cif'), 'utf8'));
  const t = generateQEInput('scf', c2m, { cellChoice: 'primitive' });
  check('Generated pw.x input', 'C2/m: ibrav = -13 with cosAC (not cosAB)', /ibrav\s+=\s+-13,/.test(t) && /cosac\s+=/i.test(t) && !/cosab\s+=/i.test(t), (t.match(/cos\w+\s+=\s+[-\d.]+/gi) || []).join(', '));
  // The written K_POINTS match the suggested path, with a jump weight of 1
  const nacl = parseCIF(await readFile(path.join(root, 'fixtures/band-paths/centred/NaCl.cif'), 'utf8'));
  const nscf = generateBandsWorkflow(nacl, { baseName: 'nacl' }).files[1].text;
  const block = nscf.slice(nscf.indexOf('K_POINTS crystal_b')).split('\n');
  const n = Number(block[1]), pts = block.slice(2, 2 + n).map(l => l.trim().split(/\s+/));
  const sug = getSuggestedBandPath(nacl);
  const written = pts.every((p, i) => sameModInteger(p.slice(0, 3).map(Number), [sug.kPath[i].x, sug.kPath[i].y, sug.kPath[i].z]) && p[4] === `!${sug.kPath[i].label}`);
  check('Generated pw.x input', 'NaCl bands input: K_POINTS crystal_b equal the FCC path (U | X jump has weight 1)', n === 12 && written && pts[9][3] === '1', `${n} points; ${pts.map(p => p[4].slice(1)).join(' ')}`);
});

// ── 4. Folded cells ──────────────────────────────────────────────────────────
await run('folded-cells', async () => {
  const nacl = parseCIF(await readFile(path.join(root, 'fixtures/band-paths/centred/NaCl.cif'), 'utf8'));
  const conv = getSuggestedBandPath(nacl, { useIbrav: false });
  check('Folded cells', 'NaCl written as its conventional cube (ibrav = 0): 4 primitive cells, folded-bands warning, simple-cubic path', conv.primitiveCells === 4 && /4 primitive cells/.test(conv.warning) && conv.variant === 'CUB', `${conv.primitiveCells}; ${conv.variant}`);
  const prim = getSuggestedBandPath(nacl);
  check('Folded cells', 'NaCl with ibrav = 2: one primitive cell, no warning', prim.primitiveCells === 1 && !prim.warning, `${prim.primitiveCells}`);
  const examples = await Promise.all(['halfc1.cif', 'CO.cif'].map(async f => getSuggestedBandPath(parseCIF(await readProject(`public/examples/${f}`)))));
  check('Folded cells', 'real catalyst slab and a molecule box: no false folding warning', examples.every(s => s.primitiveCells === 1), examples.map(s => s.primitiveCells).join(', '));
});
async function readProject(rel) { return readFile(path.join(project, rel), 'utf8'); }

// ── 5. SeeK-path ─────────────────────────────────────────────────────────────
await run('seekpath', async () => {
  const sk = JSON.parse(await readFile(path.join(root, 'fixtures/band-paths/seekpath.json'), 'utf8')), tool = sk.provenance.generator;
  const pair = (a, b) => [a, b].map(l => (l === 'GAMMA' ? 'G' : l)).sort().join('–');
  for (const [name, c] of Object.entries(sk.cases)) {
    const mine = bandPathForCell(c.cell), theirs = Object.fromEntries(Object.entries(c.points).map(([l, f]) => [l === 'GAMMA' ? 'G' : l, f]));
    // one lattice operation must bring all points with the same name onto SeeK-path's (FCC and BCC: the paths differ, the points do not)
    const shared = Object.keys(mine.points).filter(l => theirs[l] && !(c.bravais === 'cF2' && ['K', 'U'].includes(l)));
    const W = latticeOps(c.cell).find(Wm => shared.every(l => sameModInteger(mine.points[l], Wm.map(row => dot(row, theirs[l])))));
    if (/^c[FI]/.test(c.bravais)) { check(tool, `${name}: points ${shared.join(', ')}`, Boolean(W) && shared.length >= 4, `${shared.length} points`); continue; }
    const a = mine.segments.flatMap(s => s.slice(1).map((l, i) => pair(s[i], l))).sort(), b = c.path.map(s => pair(...s)).filter(s => !s.includes('_')).sort();
    const extra = uncoveredSegments(c.cell, sk.spaceGroups[c.number].rotations, mine.kPath).length, wanted = c.path.length - b.length;
    check(tool, `${name}: all ${c.path.length} segments and ${shared.length} points${wanted ? ` (${wanted} of them reported as missing from the standard path)` : ''}`, a.join() === b.join() && Boolean(W) && shared.length === Object.keys(mine.points).length && extra === wanted, `${a.join(' ')}${extra ? `; reported: ${extra}` : ''}`);
  }
  const wrong = [], other = []; let agree = 0;
  for (const [n, g] of Object.entries(sk.spaceGroups)) {
    const p = bandPathForCell(g.cell), found = uncoveredSegments(g.cell, g.rotations, p.kPath);
    if ((found.length > 0) === g.extended) agree++;
    else if (!g.extended && g.bravais === 'tI2' && found.length === 1 && [found[0].from.label, found[0].to.label].sort().join() === 'S,Y') other.push(n);
    else wrong.push(n);
  }
  check(tool, 'extra segments are reported exactly for the space groups for which SeeK-path adds them (orthorhombic to cubic)', !wrong.length && agree === 210 && other.length === 5, `${agree} of ${Object.keys(sk.spaceGroups).length} agree; ${other.join(', ')} (4/m, long body-centred cell) also report Σ–Y, which is in the Setyawan–Curtarolo path but not in SeeK-path's${wrong.length ? `; WRONG ${wrong.join(', ')}` : ''}`);
  const rutile = bandPathForCell(sk.cases[Object.keys(sk.cases)[0]].cell), rows = bandSegments(rutile.kPath);
  check('Path file', 'TiO2: nine segments, their end rows are the path vertices', rows.segments.length === 9 && rows.segments.every(s => s.lastRow > s.firstRow) && rows.segments.at(-1).lastRow === rows.totalPoints - 1, `${rows.totalPoints} rows`);
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Band-structure k-paths and the cell pw.x builds',
  scopeNote: 'Checks the Bravais lattice, standard path and special points written for any pw.x cell against ASE and closed-form distances, and that generated inputs describe the CIF structure in the cell pw.x builds. It does not check band energies.',
  references: ['Setyawan & Curtarolo, Comput. Mater. Sci. 49 (2010) 299', `${ref.generator} (Larsen et al., J. Phys.: Condens. Matter 29 (2017) 273002)`, 'pw.x input documentation (ibrav)', 'SeeK-path 2.2.2 (Hinuma, Pizzi, Kumagai, Oba, Tanaka, Comput. Mater. Sci. 128 (2017) 140)'],
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, cells: cells.length, variants: new Set(ref.cells.map(c => c.variant)).size, maximumDistanceError: maxErr, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
const csv = [['case', 'rules', 'runtime_ms'], ...cases.map(c => [c.case, c.rules, c.runtime_ms])].map(r => r.map(v => `"${v}"`).join(',')).join('\n') + '\n';
await mkdir(path.join(root, 'results'), { recursive: true });
await Promise.all([writeFile(path.join(root, 'results/latest-band-paths.json'), JSON.stringify(report, null, 2) + '\n'), writeFile(path.join(root, 'results/latest-band-paths-cases.csv'), csv)]);
console.log(`Band-path benchmark: ${passed}/${rules.length} rules passed (${cells.length} cells, ${report.summary.variants} lattice variants against ASE; generated inputs for ${Object.keys(EXPECT).length} crystals).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
