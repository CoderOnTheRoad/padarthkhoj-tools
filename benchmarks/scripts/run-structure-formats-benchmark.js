// Structure file formats — reading, writing and converting (src/lib/structureFormats.js).
//  1. External reference: 31 files written by ASE 3.29 (POSCAR, pw.x input, XSF, extended XYZ, CIF, XYZ)
//     and ASE's own values for them (fixtures/structure-formats/ase/reference.json, made by
//     references/make-structure-format-fixtures.py). Also ASE's reading of the three real pw.x outputs.
//  2. Round trips through every format we write, for real structures and the ASE set.
//  3. pw.x Bravais lattices (all 20 ibrav values) against closed-form cells written out here.
//  4. Unit conversions, format detection from the contents, readable rejections.
//  5. Honest loss reports: what the Save-as window says is lost is exactly what does not survive.
//  6. Molecules: vacuum box sizes, and molecules cut by the cell edge made whole for MOL.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import {
  BOHR, HARTREE, SAVE_FORMATS, boxMolecule, cellParameters, detectFormat, guessBonds, lossesFor, qeBravais, readStructure, writeStructure,
} from '../../src/lib/structureFormats.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.resolve(root, '..');
const rules = [], cases = [];
const check = (scope, rule, passed, detail, error = null) => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail, error });
let maxGeomErr = 0;
const run = async (name, fn) => { const t = performance.now(), n0 = rules.length; await fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };
const read = rel => readFile(path.join(root, rel), 'utf8');
const readProject = rel => readFile(path.join(project, rel), 'utf8');

let seed = 20261115;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const between = (a, b) => a + (b - a) * rand();

const col = (m, k) => [m[0][k], m[1][k], m[2][k]];
const rowsOf = m => [0, 1, 2].map(k => col(m, k));                       // column matrix → lattice vectors
const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
const inv = m => { const d = det(m); return [[(m[1][1] * m[2][2] - m[1][2] * m[2][1]) / d, (m[0][2] * m[2][1] - m[0][1] * m[2][2]) / d, (m[0][1] * m[1][2] - m[0][2] * m[1][1]) / d], [(m[1][2] * m[2][0] - m[1][0] * m[2][2]) / d, (m[0][0] * m[2][2] - m[0][2] * m[2][0]) / d, (m[0][2] * m[1][0] - m[0][0] * m[1][2]) / d], [(m[1][0] * m[2][1] - m[1][1] * m[2][0]) / d, (m[0][1] * m[2][0] - m[0][0] * m[2][1]) / d, (m[0][0] * m[1][1] - m[0][1] * m[1][0]) / d]]; };
const mm = (a, b) => a.map(r => [0, 1, 2].map(k => r[0] * b[0][k] + r[1] * b[1][k] + r[2] * b[2][k]));
const cellErr = (mat, vectors) => Math.max(...vectors.flatMap((v, k) => v.map((x, i) => Math.abs(mat[i][k] - x))));
/** Largest position difference, allowing whole-cell shifts when a cell is given (files may wrap atoms). */
function posErr(atoms, positions, mat) {
  let worst = 0;
  const minv = mat ? inv(mat) : null;
  atoms.forEach((a, i) => {
    let d = [a.x - positions[i][0], a.y - positions[i][1], a.z - positions[i][2]];
    if (minv) { const f = [0, 1, 2].map(r => minv[r][0] * d[0] + minv[r][1] * d[1] + minv[r][2] * d[2]).map(x => x - Math.round(x)); d = [0, 1, 2].map(r => mat[r][0] * f[0] + mat[r][1] * f[1] + mat[r][2] * f[2]); }
    worst = Math.max(worst, Math.hypot(...d));
  });
  return worst;
}
/** Setting-free comparison for CIF (only lengths and angles are stored, and a 60° hexagonal cell is read as the 120° one):
 *  same elements in the same order, same cell volume, and every atom has the same distances to its six nearest neighbours. */
function neighbourDistances(atoms, mat) {
  const v = mat ? [0, 1, 2].map(k => col(mat, k)) : null;
  const shifts = [];
  if (v) for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (let r = -1; r <= 1; r++) shifts.push([0, 1, 2].map(i => p * v[0][i] + q * v[1][i] + r * v[2][i]));
  else shifts.push([0, 0, 0]);
  return atoms.map((a, i) => {
    const d = [];
    atoms.forEach((b, j) => shifts.forEach(s => { const x = Math.hypot(b.x + s[0] - a.x, b.y + s[1] - a.y, b.z + s[2] - a.z); if (i !== j || x > 1e-6) d.push(x); }));
    return d.sort((x, y) => x - y).slice(0, 6);
  });
}
const sameStructure = (scope, name, model, refModel, tol) => {
  const sym = model.atoms.length === refModel.atoms.length && model.atoms.every((a, i) => a.el === refModel.atoms[i].el);
  const ve = model.mat && refModel.mat ? Math.abs(Math.abs(det(model.mat)) - Math.abs(det(refModel.mat))) / Math.abs(det(refModel.mat)) : Infinity;
  let de = Infinity;
  if (sym && model.mat) { const A = neighbourDistances(model.atoms, model.mat), B = neighbourDistances(refModel.atoms, refModel.mat); de = Math.max(...A.flatMap((r, i) => r.map((x, k) => Math.abs(x - B[i][k])))); }
  maxGeomErr = Math.max(maxGeomErr, Number.isFinite(de) ? de : 0);
  check(scope, `${name}: elements, cell volume and neighbour distances`, sym && ve <= 1e-7 && de <= tol, `${model.atoms.length} atoms; volume ${ve.toExponential(1)} (relative), distances ${de.toExponential(1)} Å (tolerance ${tol} Å)`, de);
};
const asModel = ref => ({ mat: ref.cell ? [0, 1, 2].map(i => ref.cell.map(v => v[i])) : null, atoms: ref.positions.map((p, i) => ({ el: ref.symbols[i], x: p[0], y: p[1], z: p[2] })) });
const geom = (scope, name, model, ref, tol) => {
  const sym = model.atoms.length === ref.symbols.length && model.atoms.every((a, i) => a.el === ref.symbols[i]);
  const ce = ref.cell ? (model.mat ? cellErr(model.mat, ref.cell) : Infinity) : (model.mat ? Infinity : 0);
  const pe = sym ? posErr(model.atoms, ref.positions, model.mat) : Infinity;
  maxGeomErr = Math.max(maxGeomErr, Number.isFinite(ce) ? ce : 0, Number.isFinite(pe) ? pe : 0);
  check(scope, `${name}: elements, cell and positions`, sym && ce <= tol && pe <= tol, `${model.atoms.length} atoms; cell ${ce.toExponential(1)} Å, positions ${pe.toExponential(1)} Å (tolerance ${tol} Å)`, Math.max(ce, pe));
};

// ── 1. ASE reference files ───────────────────────────────────────────────────
const ase = JSON.parse(await read('fixtures/structure-formats/ase/reference.json'));
await run('ase-written-files', async () => {
  let hashOk = 0;
  for (const [file, sha] of Object.entries(ase.sha256)) {
    const text = await read(`fixtures/structure-formats/ase/${file}`);
    if (createHash('sha256').update(text).digest('hex') === sha) hashOk++;
  }
  check('ASE fixtures', 'SHA-256 of every frozen file', hashOk === Object.keys(ase.sha256).length, `${hashOk}/${Object.keys(ase.sha256).length}`);
  for (const ref of ase.files) {
    const text = await read(`fixtures/structure-formats/ase/${ref.file}`);
    let model;
    try { model = readStructure(ref.file, text); } catch (err) { check('ASE files', `${ref.file}: read`, false, err.message); continue; }
    if (ref.aseFormat === 'cif') sameStructure('ASE cif', ref.file, model, asModel(ref), 5e-4);   // ASE writes 6-digit fractions
    else geom(`ASE ${ref.aseFormat}`, ref.file, model, ref, 1e-6);
    const fixedRef = ref.move.some(m => m.includes(false));
    if (fixedRef && ['vasp', 'espresso-in', 'extxyz'].includes(ref.aseFormat)) {
      const got = model.atoms.map(a => a.move || [true, true, true]);
      const same = got.every((m, i) => m.every((v, k) => v === ref.move[i][k]));
      check(`ASE ${ref.aseFormat}`, `${ref.file}: fixed atoms`, same, `${ref.move.filter(m => m.includes(false)).length} constrained atoms, flags ${same ? 'identical' : 'differ'}`);
    }
    if (ref.forces) {
      const fe = Math.max(...ref.forces.flatMap((f, i) => f.map((v, k) => Math.abs((model.atoms[i].force?.[k] ?? NaN) - v))));
      check(`ASE ${ref.aseFormat}`, `${ref.file}: forces (eV/Å)`, fe <= 1e-6, `largest difference ${fe.toExponential(1)} eV/Å`, fe);
    }
  }
});

await run('ase-qe-outputs', async () => {
  for (const ref of ase.qeOutputs) {
    const model = readStructure(ref.file, await read(`fixtures/${ref.file}`));
    geom('QE output vs ASE', ref.file, model, ref, 1e-5);
    if (ref.forces) {
      const fe = Math.max(...ref.forces.flatMap((f, i) => f.map((v, k) => Math.abs((model.atoms[i].force?.[k] ?? NaN) - v))));
      check('QE output vs ASE', `${ref.file}: forces of the last SCF step`, fe <= 1e-4, `largest difference ${fe.toExponential(1)} eV/Å (QE prints 8 decimals in Ry/bohr)`, fe);
    }
  }
});

// ── 2. Round trips through every format ──────────────────────────────────────
const realFiles = [
  'fixtures/bader/vasp-real-001/CONTCAR', 'fixtures/dos-pipeline/vasp-real/nonspin-001/POSCAR', 'fixtures/bader/qe-real-001/full_scf.in',
  'fixtures/bader/qe-real-001/full.cif', 'fixtures/xrd/corundum.cif', 'fixtures/xrd/ZrO2_mono.cif', 'fixtures/qe-output/real/2NCB_Ag_vcrelax.out',
];
const sources = [];
await run('round-trips', async () => {
  for (const rel of realFiles) sources.push({ name: rel, model: readStructure(rel, await read(rel)) });
  for (const ref of ase.files.filter(f => ['vasp', 'xyz'].includes(f.aseFormat))) sources.push({ name: `ase/${ref.file}`, model: readStructure(ref.file, await read(`fixtures/structure-formats/ase/${ref.file}`)) });
  for (const molecule of ['CO.cif', 'OOH.cif', 'NH3.cif']) sources.push({ name: `examples/${molecule}`, model: readStructure(molecule, await readProject(`public/examples/${molecule}`)) });
  for (const src of sources) {
    for (const f of SAVE_FORMATS) {
      const m = src.model;
      if (f.key === 'mol' && m.mat) continue;                              // crystals: see the MOL checks below
      const { text, ext } = writeStructure(m, f.key);
      const back = readStructure(`x${ext}`, text);
      const order = f.key === 'poscar' ? [...new Set(m.atoms.map(a => a.el))].flatMap(el => m.atoms.filter(a => a.el === el)) : m.atoms;
      const boxed = !m.mat && f.cell ? boxMolecule(m) : null;
      const ref = { symbols: order.map(a => a.el), positions: (boxed ? (f.key === 'poscar' ? [...new Set(boxed.atoms.map(a => a.el))].flatMap(el => boxed.atoms.filter(a => a.el === el)) : boxed.atoms) : order).map(a => [a.x, a.y, a.z]), cell: (boxed || m).mat ? rowsOf((boxed || m).mat) : null };
      if (f.key === 'cif') sameStructure(`round trip → ${f.label}`, `${src.name} → cif`, back, boxed || m, 1e-6);
      else geom(`round trip → ${f.label}`, `${src.name} → ${f.key}`, back, ref, f.key === 'mol' ? 1e-4 : 1e-7);
    }
  }
});

// ── 3. pw.x Bravais lattices ─────────────────────────────────────────────────
// Conventional cells and the number of lattice points in them, written out from the pw.x documentation.
const conv = (a, b, c, cg = 0, cb = 0) => [[a, 0, 0], [b * cg, b * Math.sqrt(1 - cg * cg), 0], [c * cb, 0, c * Math.sqrt(1 - cb * cb)]];
const IBRAV = [
  [1, 'cubic P', p => conv(p.a, p.a, p.a), 1], [2, 'cubic F', p => conv(p.a, p.a, p.a), 4], [3, 'cubic I', p => conv(p.a, p.a, p.a), 2], [-3, 'cubic I (symmetric)', p => conv(p.a, p.a, p.a), 2],
  [4, 'hexagonal', p => [[p.a, 0, 0], [-p.a / 2, p.a * Math.sqrt(3) / 2, 0], [0, 0, p.c]], 1],
  [5, 'trigonal R (3-fold along z)', null, 1], [-5, 'trigonal R (3-fold along 111)', null, 1],
  [6, 'tetragonal P', p => conv(p.a, p.a, p.c), 1], [7, 'tetragonal I', p => conv(p.a, p.a, p.c), 2],
  [8, 'orthorhombic P', p => conv(p.a, p.b, p.c), 1], [9, 'orthorhombic C', p => conv(p.a, p.b, p.c), 2], [-9, 'orthorhombic C (alternative)', p => conv(p.a, p.b, p.c), 2],
  [91, 'orthorhombic A', p => conv(p.a, p.b, p.c), 2], [10, 'orthorhombic F', p => conv(p.a, p.b, p.c), 4], [11, 'orthorhombic I', p => conv(p.a, p.b, p.c), 2],
  [12, 'monoclinic P, unique c', p => conv(p.a, p.b, p.c, p.c4), 1], [-12, 'monoclinic P, unique b', p => conv(p.a, p.b, p.c, 0, p.c5), 1],
  [13, 'monoclinic C, unique c', p => conv(p.a, p.b, p.c, p.c4), 2], [-13, 'monoclinic C, unique b', p => conv(p.a, p.b, p.c, 0, p.c5), 2],
  [14, 'triclinic', null, 1],
];
// The exact primitive vectors, copied in the notation of the pw.x documentation (INPUT_PW, ibrav). Crystal
// coordinates in an input refer to these exact vectors, so an equivalent but different basis is an error.
const DOC = (ib, a, b, c, c4, c5, c6) => {
  const s3 = Math.sqrt(3), h = a / 2;
  const tx = Math.sqrt((1 - c4) / 2), ty = Math.sqrt((1 - c4) / 6), tz = Math.sqrt((1 + 2 * c4) / 3);
  const u = tz - 2 * Math.sqrt(2) * ty, v = tz + Math.sqrt(2) * ty, ap = a / s3;
  const g = Math.sqrt(1 - c4 * c4), bt = Math.sqrt(1 - c5 * c5), gt = Math.sqrt(1 - c6 * c6);
  const S = (k, ...vs) => vs.map(x => x.map(y => y * k));
  return {
    1: [[a, 0, 0], [0, a, 0], [0, 0, a]],
    2: S(h, [-1, 0, 1], [0, 1, 1], [-1, 1, 0]),
    3: S(h, [1, 1, 1], [-1, 1, 1], [-1, -1, 1]),
    '-3': S(h, [-1, 1, 1], [1, -1, 1], [1, 1, -1]),
    4: [[a, 0, 0], [-a / 2, a * s3 / 2, 0], [0, 0, c]],
    5: S(a, [tx, -ty, tz], [0, 2 * ty, tz], [-tx, -ty, tz]),
    '-5': S(ap, [u, v, v], [v, u, v], [v, v, u]),
    6: [[a, 0, 0], [0, a, 0], [0, 0, c]],
    7: [[a / 2, -a / 2, c / 2], [a / 2, a / 2, c / 2], [-a / 2, -a / 2, c / 2]],
    8: [[a, 0, 0], [0, b, 0], [0, 0, c]],
    9: [[a / 2, b / 2, 0], [-a / 2, b / 2, 0], [0, 0, c]],
    '-9': [[a / 2, -b / 2, 0], [a / 2, b / 2, 0], [0, 0, c]],
    91: [[a, 0, 0], [0, b / 2, -c / 2], [0, b / 2, c / 2]],
    10: [[a / 2, 0, c / 2], [a / 2, b / 2, 0], [0, b / 2, c / 2]],
    11: [[a / 2, b / 2, c / 2], [-a / 2, b / 2, c / 2], [-a / 2, -b / 2, c / 2]],
    12: [[a, 0, 0], [b * c4, b * g, 0], [0, 0, c]],
    '-12': [[a, 0, 0], [0, b, 0], [c * c5, 0, c * bt]],
    13: [[a / 2, 0, -c / 2], [b * c4, b * g, 0], [a / 2, 0, c / 2]],
    '-13': [[a / 2, b / 2, 0], [-a / 2, b / 2, 0], [c * c5, 0, c * bt]],
    14: [[a, 0, 0], [b * c6, b * gt, 0], [c * c5, c * (c4 - c5 * c6) / gt, c * Math.sqrt(1 + 2 * c4 * c5 * c6 - c4 * c4 - c5 * c5 - c6 * c6) / gt]],
  }[ib];
};
await run('bravais-lattices', () => {
  for (const [ibrav, name, convFn, points] of IBRAV) {
    let ok = 0, worst = 0, okInput = 0;
    for (let n = 0; n < 10; n++) {
      const p = { a: between(3, 9), b: between(3, 12), c: between(3, 15), c4: between(-0.45, 0.45), c5: between(-0.45, 0.45), c6: between(-0.45, 0.45) };
      const A = p.a, celldm = { 1: A / BOHR, 2: p.b / A, 3: p.c / A, 4: p.c4, 5: p.c5, 6: p.c6 };
      if ([5, -5].includes(ibrav)) celldm[4] = p.c4 = between(-0.45, 0.9);
      if (ibrav === 14) { const v = 1 + 2 * p.c4 * p.c5 * p.c6 - p.c4 ** 2 - p.c5 ** 2 - p.c6 ** 2; if (v < 0.3) { n--; continue; } }
      const P = qeBravais(ibrav, celldm);
      let e;
      if (convFn) {
        // Conventional vectors must be whole-number combinations of the primitive ones, with |det| = lattice points
        const C = convFn(p).map(v => v.slice()), Cm = [0, 1, 2].map(i => [C[0][i], C[1][i], C[2][i]]);
        const M = mm(inv(P), Cm);
        e = Math.max(...M.flat().map(x => Math.abs(x - Math.round(x))), Math.abs(Math.abs(det(M)) - points));
        e = Math.max(e, Math.abs(Math.abs(det(P)) - Math.abs(det(Cm)) / points) / Math.abs(det(P)));
      } else {
        // Trigonal and triclinic: lengths and angles of the cell itself
        const cp = cellParameters(P), cos = d => Math.cos(d * Math.PI / 180);
        const want = ibrav === 14 ? [A, p.b, p.c, p.c4, p.c5, p.c6] : [A, A, A, p.c4, p.c4, p.c4];
        e = Math.max(Math.abs(cp.a - want[0]), Math.abs(cp.b - want[1]), Math.abs(cp.c - want[2]), Math.abs(cos(cp.alpha) - want[3]), Math.abs(cos(cp.beta) - want[4]), Math.abs(cos(cp.gamma) - want[5]));
      }
      // …and the exact vectors of the documentation
      e = Math.max(e, cellErr(P, DOC(String(ibrav), A, p.b, p.c, celldm[4], celldm[5], celldm[6])));
      worst = Math.max(worst, e); if (e < 1e-9) ok++;
      // The same lattice given as A, B, C, cosAB… in a pw.x input
      const cosKeys = ibrav === 14 ? `cosBC=${p.c4}, cosAC=${p.c5}, cosAB=${p.c6}` : [-12, -13].includes(ibrav) ? `cosAC=${p.c5}` : `cosAB=${p.c4}`;
      const text = `&SYSTEM\n ibrav=${ibrav}, A=${A}, B=${p.b}, C=${p.c}, ${cosKeys}, nat=1, ntyp=1\n/\nATOMIC_SPECIES\n Si 28.085 Si.UPF\nATOMIC_POSITIONS crystal\n Si 0.1 0.2 0.3\n`;
      const viaInput = readStructure('x.in', text);
      if (cellErr(viaInput.mat, rowsOf(P)) < 1e-9) okInput++;
    }
    check('pw.x lattices', `ibrav = ${ibrav} (${name}): 10 random cells, exact vectors and lattice points`, ok === 10, `${ok}/10, largest deviation ${worst.toExponential(1)}`, worst);
    check('pw.x lattices', `ibrav = ${ibrav}: A, B, C and cosines give the same cell as celldm`, okInput === 10, `${okInput}/10`);
  }
});

// ── 4. Units, detection, rejections ──────────────────────────────────────────
await run('units', () => {
  const pos = 'Si\n-125.0\n 1 0 0\n 0 1 0\n 0 0 1\n Si\n 1\nCartesian\n 0.2 0.4 0.6\n';
  const m = readStructure('POSCAR', pos);
  check('Units', 'POSCAR negative scale = cell volume (Å³), Cartesian rows scaled too', Math.abs(m.mat[0][0] - 5) < 1e-12 && Math.abs(m.atoms[0].z - 3) < 1e-12, `a = ${m.mat[0][0]}, z = ${m.atoms[0].z}`);
  const m3 = readStructure('POSCAR', 'Si\n2 3 4\n 1 0 0\n 0 1 0\n 0 0 1\n Si\n 1\nDirect\n 0.5 0.5 0.5\n');
  check('Units', 'POSCAR scale per axis', [m3.mat[0][0], m3.mat[1][1], m3.mat[2][2]].join() === '2,3,4' && m3.atoms[0].z === 2, `${[m3.mat[0][0], m3.mat[1][1], m3.mat[2][2]]}`);
  const base = u => `&SYSTEM\n ibrav=1, celldm(1)=10.0, nat=1, ntyp=1\n/\nATOMIC_SPECIES\n Si 28.085 Si.UPF\nATOMIC_POSITIONS ${u}\n Si 0.1 0.2 0.3\n`;
  const want = { alat: 0.1 * 10 * BOHR, bohr: 0.1 * BOHR, angstrom: 0.1, crystal: 0.1 * 10 * BOHR };
  for (const [u, x] of Object.entries(want)) { const got = readStructure('x.in', base(u)).atoms[0].x; check('Units', `QE positions in ${u}`, Math.abs(got - x) < 1e-12, `x = ${got} Å, expected ${x}`); }
  const cellBohr = readStructure('x.in', '&SYSTEM\n ibrav=0, nat=1, ntyp=1\n/\nCELL_PARAMETERS bohr\n 10 0 0\n 0 10 0\n 0 0 10\nATOMIC_SPECIES\n Si 1 Si.UPF\nATOMIC_POSITIONS crystal\n Si 0 0 0\n');
  check('Units', 'CELL_PARAMETERS bohr (bohr = 0.529177210903 Å, CODATA 2018)', Math.abs(cellBohr.mat[0][0] - 10 * BOHR) < 1e-12, `${cellBohr.mat[0][0]}`);
  const xsf = readStructure('a.xsf', 'CRYSTAL\nPRIMVEC\n 3 0 0\n 0 3 0\n 0 0 3\nPRIMCOORD\n 1 1\n 1 0 0 0 0.1 0 0\n');
  check('Units', 'XSF forces in Ha/Å → eV/Å (1 Ha = 27.211386245988 eV)', Math.abs(xsf.atoms[0].force[0] - 0.1 * HARTREE) < 1e-12, `${xsf.atoms[0].force[0]}`);
  const back = readStructure('b.xsf', writeStructure(xsf, 'xsf').text);
  check('Units', 'XSF forces written back in Ha/Å', Math.abs(back.atoms[0].force[0] - 0.1 * HARTREE) < 1e-9, `${back.atoms[0].force[0]}`);
});

await run('detection', async () => {
  const files = [...realFiles.map(rel => ({ rel, path: rel })), ...ase.files.map(f => ({ rel: f.file, path: `fixtures/structure-formats/ase/${f.file}` }))];
  const kind = name => (/\.out$/.test(name) ? 'qe-out' : /\.(in|pwi)$/.test(name) ? 'qe-in' : /\.cif$/.test(name) ? 'cif' : /(POSCAR|CONTCAR|\.vasp)$/.test(name) ? 'poscar' : /\.xsf$/.test(name) ? 'xsf' : /xyz$/.test(name) ? 'xyz' : null);
  let ok = 0; const wrong = [];
  for (const f of files) { const got = detectFormat('upload.txt', await read(f.path)); if (got === kind(f.rel)) ok++; else wrong.push(`${f.rel}: ${got}`); }
  check('Detection', `${files.length} files named “upload.txt”: format found from the contents`, ok === files.length, wrong.join('; ') || `${ok}/${files.length}`);
});

await run('rejections', () => {
  const bad = [
    ['POSCAR without element names (VASP 4) and no names on line 1', 'POSCAR', 'my system\n1.0\n 1 0 0\n 0 1 0\n 0 0 1\n 1\nDirect\n 0 0 0\n', /VASP 4/],
    ['POSCAR with a zero-volume cell', 'POSCAR', 'Si\n1.0\n 1 0 0\n 2 0 0\n 0 0 1\n Si\n 1\nDirect\n 0 0 0\n', /singular/],
    ['QE input with crystal_sg positions', 'x.in', '&SYSTEM\n ibrav=1, celldm(1)=10, space_group=225, nat=1, ntyp=1\n/\nATOMIC_SPECIES\n Na 1 Na.UPF\nATOMIC_POSITIONS crystal_sg\n Na 0 0 0\n', /crystal_sg/],
    ['QE input with both celldm and A', 'x.in', '&SYSTEM\n ibrav=1, celldm(1)=10, A=5, nat=1, ntyp=1\n/\nATOMIC_SPECIES\n Na 1 Na.UPF\nATOMIC_POSITIONS crystal\n Na 0 0 0\n', /both/],
    ['QE input, ibrav = 0 without CELL_PARAMETERS', 'x.in', '&SYSTEM\n ibrav=0, nat=1, ntyp=1\n/\nATOMIC_SPECIES\n Na 1 Na.UPF\nATOMIC_POSITIONS crystal\n Na 0 0 0\n', /CELL_PARAMETERS/],
    ['QE input with fewer rows than nat', 'x.in', '&SYSTEM\n ibrav=1, celldm(1)=10, nat=2, ntyp=1\n/\nATOMIC_SPECIES\n Na 1 Na.UPF\nATOMIC_POSITIONS crystal\n Na 0 0 0\n', /nat = 2/],
    ['XYZ with missing rows', 'a.xyz', '3\n\nC 0 0 0\nO 0 0 1\n', /fewer rows/],
    ['XSF PRIMCOORD with missing rows', 'a.xsf', 'CRYSTAL\nPRIMVEC\n 3 0 0\n 0 3 0\n 0 0 3\nPRIMCOORD\n 2 1\n 1 0 0 0\n', /incomplete/],
    ['MOL with missing atom rows', 'a.mol', 'x\n\n\n  3  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0\n', /fewer rows/],
    ['Unknown element', 'a.xyz', '1\n\nQq 0 0 0\n', /not an element/],
    ['Not a structure file', 'notes.txt', 'Hello, these are my notes.\n', /Unrecognised format/],
  ];
  for (const [name, file, text, re] of bad) {
    let msg = null, type = null;
    try { readStructure(file, text); } catch (err) { msg = err.message; type = err.constructor.name; }
    check('Rejections', name, Boolean(msg && re.test(msg) && type === 'Error'), msg ? `${type}: ${msg}` : 'accepted');
  }
});

// ── 5. Loss reports agree with what survives ─────────────────────────────────
const features = {
  'fixed atoms': (m) => m.atoms.some(a => a.move?.includes(false)),
  forces: (m) => m.atoms.some(a => a.force),
  'MOL bonds': (m) => Boolean(m.bonds?.length),
  'species labels': (m) => m.speciesLabels,
  'unit cell': (m) => Boolean(m.mat),
};
const lossKey = { 'fixed atoms': /Fixed-atom/, forces: /^Forces/, 'MOL bonds': /bonds written in the MOL/, 'species labels': /Species labels/, 'unit cell': /unit cell and periodicity/ };
await run('loss-reports', async () => {
  const extra = [];
  const qeLabels = readStructure('x.in', '&SYSTEM\n ibrav=1, celldm(1)=10, nat=2, ntyp=2\n/\nATOMIC_SPECIES\n Fe1 55.845 Fe.UPF\n Fe2 55.845 Fe.UPF\nATOMIC_POSITIONS crystal\n Fe1 0 0 0 0 0 0\n Fe2 0.5 0.5 0.5\n');
  extra.push({ name: 'QE input with Fe1/Fe2 and a fixed atom', model: qeLabels });
  extra.push({ name: 'MOL with double bonds', model: readStructure('a.mol', 'CO2\n\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0\n    1.1600    0.0000    0.0000 O   0\n   -1.1600    0.0000    0.0000 O   0\n  1  2  2  0\n  1  3  2  0\nM  END\n') });
  extra.push({ name: 'ASE slab with forces and fixed atoms (extended XYZ)', model: readStructure('s.extxyz', await read('fixtures/structure-formats/ase/Pt111_slab.extxyz')) });
  let agree = 0, total = 0; const wrong = [];
  for (const src of [...sources, ...extra]) {
    for (const f of SAVE_FORMATS) {
      const reported = lossesFor(src.model, f.key).filter(l => l.level === 'lost').map(l => l.text);
      const back = readStructure(`x${f.ext}`, writeStructure(src.model, f.key).text);
      for (const [feat, has] of Object.entries(features)) {
        if (!has(src.model)) continue;
        total++;
        const survives = feat === 'species labels' ? back.speciesLabels : feat === 'MOL bonds' ? Boolean(back.bonds?.length) && back.bonds.every((b, k) => b.order === src.model.bonds[k]?.order) : has(back);
        const saysLost = reported.some(t => lossKey[feat].test(t));
        if (survives !== saysLost) agree++; else wrong.push(`${src.name} → ${f.key}: ${feat} ${survives ? 'survives but reported lost' : 'lost but not reported'}`);
      }
    }
  }
  check('Loss reports', `every kept or lost feature reported correctly (${total} feature × format pairs)`, agree === total, wrong.slice(0, 5).join('; ') || `${agree}/${total}`);
  // Symmetry and partial occupancy are reported for every format (CIF: written as P1 / as occupancies)
  const corundum = sources.find(s => /corundum/.test(s.name)).model;
  check('Loss reports', 'space-group symmetry reported for every format', SAVE_FORMATS.every(f => lossesFor(corundum, f.key).some(l => /Space-group symmetry/.test(l.text))), `${corundum.symmetryOps} operations`);
  const cuau = readStructure('CuAu.cif', await read('fixtures/xrd/CuAu_disordered.cif'));
  const occOk = cuau.partialSites > 0 && SAVE_FORMATS.every(f => f.key === 'cif' || lossesFor(cuau, f.key).some(l => (f.key === 'qe-in' ? /Not possible/ : /Partial occupancies/).test(l.text)));
  let refusal = ''; try { writeStructure(cuau, 'qe-in'); } catch (e) { refusal = e.message; }
  check('Loss reports', 'Cu0.5Au0.5: no QE input is written from a partly occupied structure', /one whole atom on every site/.test(refusal), refusal || 'written');
  const occBack = readStructure('x.cif', writeStructure(cuau, 'cif').text);
  check('Loss reports', 'partial occupancies kept in CIF, reported lost elsewhere', occOk && occBack.partialSites === cuau.partialSites, `${cuau.partialSites} partial sites; ${occBack.partialSites} after CIF round trip`);
});

// ── 6. Molecules ─────────────────────────────────────────────────────────────
await run('molecules', async () => {
  let ok = 0; let worst = 0;
  const mols = [...sources.filter(s => !s.model.mat), ...sources.filter(s => /examples\//.test(s.name))];
  for (const s of mols) for (const v of [0, 5, 7.5, 12]) {
    const b = boxMolecule({ ...s.model, mat: null }, v);
    const ext = [0, 1, 2].map(k => Math.max(...s.model.atoms.map(a => [a.x, a.y, a.z][k])) - Math.min(...s.model.atoms.map(a => [a.x, a.y, a.z][k])));
    const gaps = [0, 1, 2].map(k => Math.min(...b.atoms.map(a => [a.x, a.y, a.z][k])));
    const e = Math.max(...[0, 1, 2].map(k => Math.abs(b.mat[k][k] - Math.max(ext[k] + 2 * v, 1))), ...gaps.map((g, k) => (ext[k] + 2 * v >= 1 ? Math.abs(g - v) : 0)));
    worst = Math.max(worst, e); if (e < 1e-9) ok++;
  }
  check('Molecules', `box = molecule size + 2 × vacuum, molecule centred (${mols.length} molecules × 4 vacuum sizes)`, ok === mols.length * 4, `${ok}/${mols.length * 4}, ${worst.toExponential(1)} Å`, worst);
  // Molecules cut by the cell edge come out whole: put each one at random places in random cells
  let whole = 0, trials = 0; const fails = [];
  for (const s of mols) for (let n = 0; n < 10; n++) {
    trials++;
    const L = [between(14, 20), between(14, 20), between(14, 20)];
    const shift = [between(0, L[0]), between(0, L[1]), between(0, L[2])];
    const cut = { ...s.model, mat: [[L[0], 0, 0], [0, L[1], 0], [0, 0, L[2]]], pbc: [true, true, true], bonds: null,
      atoms: s.model.atoms.map(a => { const p = [a.x + shift[0], a.y + shift[1], a.z + shift[2]].map((x, k) => ((x % L[k]) + L[k]) % L[k]); return { ...a, x: p[0], y: p[1], z: p[2] }; }) };
    const ref = guessBonds({ ...s.model, mat: null });
    const back = readStructure('x.mol', writeStructure(cut, 'mol').text);
    const dist = (A, i, j) => Math.hypot(A[i].x - A[j].x, A[i].y - A[j].y, A[i].z - A[j].z);
    let e = 0;
    for (let i = 0; i < s.model.atoms.length; i++) for (let j = i + 1; j < s.model.atoms.length; j++) e = Math.max(e, Math.abs(dist(back.atoms, i, j) - dist(s.model.atoms, i, j)));
    if (back.bonds.length === ref.bonds.length && e < 1e-3) whole++; else fails.push(`${s.name}: ${back.bonds.length}/${ref.bonds.length} bonds, ${e.toExponential(1)} Å`);
  }
  check('Molecules', `molecules cut by the cell edge are whole in MOL (${trials} random placements)`, whole === trials, fails.slice(0, 3).join('; ') || `${whole}/${trials}; all interatomic distances kept to 1e-3 Å (MOL has 4 decimals)`);
  // An endless network is reported, not silently cut
  const nacl = readStructure('POSCAR', 'NaCl\n1.0\n 5.64 0 0\n 0 5.64 0\n 0 0 5.64\n Na Cl\n 4 4\nDirect\n0 0 0\n0 .5 .5\n.5 0 .5\n.5 .5 0\n.5 0 0\n0 .5 0\n0 0 .5\n.5 .5 .5\n');
  const { cut } = guessBonds(nacl);
  check('Molecules', 'rock-salt NaCl: bonds across the cell edge counted and reported for MOL', cut > 0 && lossesFor(nacl, 'mol').some(l => /across the cell edge/.test(l.text)), `${cut} bonds across the edge`);
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Structure file formats — reading, writing and converting',
  scopeNote: 'Checks reading and writing of CIF, POSCAR, pw.x input/output, XSF, XYZ/extended XYZ and MOL against files and values from ASE, closed-form pw.x lattices, round trips and the Save-as loss reports. It does not check that a converted file is a sensible calculation setup (cutoffs, pseudopotentials and k-points in a written QE input are placeholders).',
  references: [`${ase.generator} (Larsen et al., J. Phys.: Condens. Matter 29 (2017) 273002)`, 'pw.x input documentation (Quantum ESPRESSO): ibrav, celldm, CELL_PARAMETERS, ATOMIC_POSITIONS', 'CODATA 2018: bohr = 0.529177210903 Å, Hartree = 27.211386245988 eV'],
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, aseFiles: ase.files.length, qeOutputs: ase.qeOutputs.length, roundTripSources: sources.length, formats: SAVE_FORMATS.length, ibravValues: IBRAV.length, maximumGeometryError: maxGeomErr, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
const csv = [['case', 'rules', 'runtime_ms'], ...cases.map(c => [c.case, c.rules, c.runtime_ms])].map(r => r.map(v => `"${v}"`).join(',')).join('\n') + '\n';
const results = path.join(root, 'results');
await mkdir(results, { recursive: true });
await Promise.all([writeFile(path.join(results, 'latest-structure-formats.json'), JSON.stringify(report, null, 2) + '\n'), writeFile(path.join(results, 'latest-structure-formats-cases.csv'), csv)]);
console.log(`Structure formats benchmark: ${passed}/${rules.length} rules passed (${ase.files.length} ASE files, ${sources.length} structures × ${SAVE_FORMATS.length} formats, ${IBRAV.length} ibrav values; largest geometry error ${maxGeomErr.toExponential(2)} Å).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
