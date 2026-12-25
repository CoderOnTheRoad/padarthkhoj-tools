// ─────────────────────────────────────────────────────────────────────────────
// Symmetry: finding and imposing it.
//
// Crystals and slabs: moyo (Shinohara, Togo et al., the successor of spglib; github.com/spglib/moyo), compiled to
// WebAssembly. It returns the space group, Wyckoff letters, site symmetries and the operations in the input basis.
// Molecules: the point group is found here, from the operations that map the molecule onto itself
// (axes, mirror planes, inversion, improper axes), classified with the usual Schoenflies flow chart.
// "Impose" moves atoms (and the cell) to the exact symmetric positions by averaging each atom over its images.
// ─────────────────────────────────────────────────────────────────────────────

import { ATOMIC_NUMBERS } from '../baderAnalysis.js';
import { getAtomicMass } from '../../data/elements.js';
import { add, cloneModel, cross, det3, dot, inv3, matOf, mulMM, mulMV, norm, pos, rotationMatrix, rowsOf, scale, sub, transpose, unit } from './core.js';

const SYMBOL = Object.fromEntries(Object.entries(ATOMIC_NUMBERS).map(([s, z]) => [z, s]));
let moyo = null;
/** Provide the initialised moyo-wasm module (browser: symmetryLoader.js; tests: initSync). */
export const setMoyo = m => { moyo = m; };
export const hasMoyo = () => Boolean(moyo);

const colMajor = r => [[r[0], r[3], r[6]], [r[1], r[4], r[7]], [r[2], r[5], r[8]]];

/** Space-group analysis of a crystal or slab. symprec in Å. */
export function analyzeCrystal(model, symprec = 1e-2) {
  if (!moyo) throw new Error('The symmetry library is still loading.');
  if (!model.mat) throw new Error('Space groups need a unit cell; molecules get a point group instead.');
  const inv = inv3(model.mat), rows = rowsOf(model.mat);
  const cell = { lattice: { basis: rows.flat() }, positions: model.atoms.map(a => mulMV(inv, pos(a)).map(x => x - Math.floor(x))), numbers: model.atoms.map(a => ATOMIC_NUMBERS[a.el] || 0) };
  let data;
  try { data = moyo.analyze_cell(JSON.stringify(cell), symprec, 'Standard'); } catch (e) { throw new Error(`Symmetry search failed at tolerance ${symprec} Å (${e?.message || e}). Try a larger or smaller tolerance.`, { cause: e }); }
  const type = moyo.space_group_type(data.number);
  const ops = data.operations.map(o => ({ R: colMajor(o.rotation).map(r => r.map(Math.round)), t: [...o.translation] }));
  return {
    number: data.number, hm: data.hm_symbol, hall: data.hall_number, pearson: data.pearson_symbol, symprec,
    pointGroup: type.geometric_crystal_class, crystalSystem: type.crystal_system, latticeSystem: type.lattice_system, bravais: type.bravais_class,
    operations: ops, wyckoffs: data.wyckoffs, siteSymmetry: data.site_symmetry_symbols, orbits: data.orbits,
    nOps: ops.length, std: data.std_cell, prim: data.prim_std_cell,
    flipsSlab: ops.some(o => o.R[2][2] === -1 && o.R[2][0] === 0 && o.R[2][1] === 0),
  };
}

/** Symmetry operation in "x, y, z" notation. */
export function opString({ R, t }) {
  const v = ['x', 'y', 'z'];
  const frac = x => { const y = x - Math.floor(x + 1e-6); if (Math.abs(y) < 1e-6) return ''; for (const d of [2, 3, 4, 6, 8, 12]) { const n = Math.round(y * d); if (Math.abs(n / d - y) < 1e-4) return `+${n}/${d}`; } return `+${y.toFixed(4)}`; };
  return R.map((row, i) => {
    let s = row.map((c, j) => (c === 0 ? '' : `${c > 0 ? '+' : '-'}${Math.abs(c) === 1 ? '' : Math.abs(c)}${v[j]}`)).join('');
    s = s.replace(/^\+/, '') + frac(t[i]);
    return s || '0';
  }).join(', ');
}

/** Polar decomposition: the rotation closest to M. */
function polarRotation(M) {
  let X = M.map(r => [...r]);
  for (let k = 0; k < 50; k++) {
    const it = transpose(inv3(X));
    const Y = X.map((r, i) => r.map((x, j) => (x + it[i][j]) / 2));
    const diff = Math.max(...Y.flatMap((r, i) => r.map((x, j) => Math.abs(x - X[i][j]))));
    X = Y;
    if (diff < 1e-14) break;
  }
  return X;
}

/** Column cell matrix from a metric tensor (a along x, b in the xy plane). */
function matFromMetric(G) {
  const a = Math.sqrt(G[0][0]), b = Math.sqrt(G[1][1]), c = Math.sqrt(G[2][2]);
  const cg = G[0][1] / (a * b), cb = G[0][2] / (a * c), ca = G[1][2] / (b * c), sg = Math.sqrt(1 - cg * cg);
  const cx = c * cb, cy = c * (ca - cb * cg) / sg, cz = Math.sqrt(Math.max(0, c * c - cx * cx - cy * cy));
  return matOf([[a, 0, 0], [b * cg, b * sg, 0], [cx, cy, cz]]);
}

/**
 * Move atoms and the cell to exact symmetric positions for the operations found at `symprec`, keeping the crystal's
 * orientation and origin. Returns { model, maxShift (Å), cellChange (Å) }.
 */
export function symmetrizeCrystal(model, data) {
  const A = model.mat, inv = inv3(A), n = data.operations.length;
  const G = mulMM(transpose(A), A);
  const Gs = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  data.operations.forEach(({ R }) => { const t = mulMM(mulMM(transpose(R), G), R); t.forEach((r, i) => r.forEach((x, j) => { Gs[i][j] += x / n; })); });
  const A0 = matFromMetric(Gs), Q = polarRotation(mulMM(A, inv3(A0)));
  let Anew = mulMM(Q, A0);
  if (Math.sign(det3(Anew)) !== Math.sign(det3(A))) Anew = A;
  const F = model.atoms.map(a => mulMV(inv, pos(a)));
  const acc = F.map(() => [0, 0, 0]);
  const tol = Math.max(3 * data.symprec, 0.05);
  for (const { R, t } of data.operations) {
    F.forEach((f, i) => {
      const g = add(mulMV(R, f), t);
      let best = -1, bestD = Infinity, bestDelta = null;
      F.forEach((h, j) => {
        if (model.atoms[j].el !== model.atoms[i].el) return;
        const d = sub(g, h).map(x => x - Math.round(x)), dd = norm(mulMV(A, d));
        if (dd < bestD) { bestD = dd; best = j; bestDelta = d; }
      });
      if (best < 0 || bestD > tol) throw new Error('The operations do not map the atoms onto each other at this tolerance; find the symmetry again.');
      const c = add(F[best], bestDelta);
      acc[best] = add(acc[best], c);
    });
  }
  const Fn = acc.map(c => scale(c, 1 / n));
  const m = cloneModel(model);
  m.mat = Anew;
  m.atoms = model.atoms.map((a, i) => { const [x, y, z] = mulMV(Anew, Fn[i]); return { ...a, x, y, z }; });
  const maxShift = Math.max(0, ...m.atoms.map((a, i) => norm(sub(pos(a), pos(model.atoms[i])))));
  const cellChange = Math.max(...[0, 1, 2].map(k => norm(sub(rowsOf(Anew)[k], rowsOf(A)[k]))));
  return { model: m, maxShift, cellChange };
}

/** Model from a moyo cell (standardised conventional or primitive cell). */
export function modelFromMoyoCell(cell, title = 'structure') {
  const rows = [cell.lattice.basis.slice(0, 3), cell.lattice.basis.slice(3, 6), cell.lattice.basis.slice(6, 9)];
  const mat = matOf(rows);
  return {
    title, mat, pbc: [true, true, true], hiddenBonds: [], bonds: null, notes: [], source: 'builder',
    atoms: cell.positions.map((f, i) => { const g = f.map(x => x - Math.floor(x + 1e-9)); const [x, y, z] = mulMV(mat, g); return { el: SYMBOL[cell.numbers[i]], label: SYMBOL[cell.numbers[i]], x, y, z }; }),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
//  Molecules: point groups
// ═════════════════════════════════════════════════════════════════════════════

const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const NEG = [[-1, 0, 0], [0, -1, 0], [0, 0, -1]];
const mirror = n => { const u = unit(n); return I3.map((r, i) => r.map((x, j) => x - 2 * u[i] * u[j])); };
const improper = (axis, order) => mulMM(mirror(axis), rotationMatrix(axis, 2 * Math.PI / order));

function jacobiEigen(S) {
  const a = S.map(r => [...r]), v = I3.map(r => [...r]);
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) off += a[i][j] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
    }
  }
  return { values: [0, 1, 2].map(i => a[i][i]), vectors: [0, 1, 2].map(k => [v[0][k], v[1][k], v[2][k]]) };
}

function centred(atoms) {
  const m = atoms.map(a => getAtomicMass(a.el) || 1), M = m.reduce((s, x) => s + x, 0);
  const c = scale(atoms.reduce((s, a, i) => add(s, scale(pos(a), m[i])), [0, 0, 0]), 1 / M);
  return { P: atoms.map(a => sub(pos(a), c)), centre: c, masses: m };
}

/**
 * Point group of a molecule (Schoenflies symbol). tol: how far (Å) an image may be from an atom.
 * Returns { group, order, elements: { axes: [{ axis, order }], mirrors: [normal], inversion, improper: [{ axis, order }] }, centre, operations }.
 */
export function moleculePointGroup(atoms, tol = 0.1) {
  const n = atoms.length;
  if (!n) throw new Error('No atoms.');
  const { P, centre, masses } = centred(atoms);
  if (n === 1) return { group: 'Kh', order: Infinity, elements: { axes: [], mirrors: [], inversion: true, improper: [] }, centre, operations: [I3] };
  const els = atoms.map(a => a.el);
  const isOp = M => {
    const used = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const q = mulMV(M, P[i]);
      let hit = -1;
      for (let j = 0; j < n; j++) if (!used[j] && els[j] === els[i] && norm(sub(q, P[j])) < tol) { hit = j; break; }
      if (hit < 0) return false;
      used[hit] = 1;
    }
    return true;
  };
  // linear molecules
  const far = P.reduce((b, p) => (norm(p) > norm(b) ? p : b), [0, 0, 0]), axis0 = unit(far);
  if (P.every(p => norm(cross(p, axis0)) < tol)) {
    const inv = isOp(NEG);
    return { group: inv ? 'D∞h' : 'C∞v', order: Infinity, linear: true, elements: { axes: [{ axis: axis0, order: Infinity }], mirrors: inv ? [axis0] : [], inversion: inv, improper: [] }, centre, operations: [I3] };
  }
  // the smallest shell (atoms of one element at one distance from the centre) gives the candidate directions
  const shells = new Map();
  P.forEach((p, i) => { const r = norm(p); if (r < tol) return; const k = `${els[i]}|${Math.round(r / tol)}`; (shells.get(k) || shells.set(k, []).get(k)).push(i); });
  // the smallest shells (≥ 2 atoms) give the candidate directions; several shells are needed when the smallest lies on one axis
  const sorted = [...shells.values()].sort((a, b) => a.length - b.length);
  const useShells = sorted.filter(s => s.length >= 2).slice(0, 3);
  if (!useShells.length && sorted.length) useShells.push(sorted[0]);
  const inertia = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  P.forEach((p, i) => { const r2 = dot(p, p); for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) inertia[a][b] += masses[i] * ((a === b ? r2 : 0) - p[a] * p[b]); });
  const cands = [...jacobiEigen(inertia).vectors];
  for (const shell of useShells) {
    shell.forEach(i => cands.push(P[i]));
    for (let a = 0; a < shell.length; a++) for (let b = a + 1; b < shell.length; b++) {
      const p = P[shell[a]], q = P[shell[b]];
      cands.push(add(p, q), cross(p, q), sub(p, q));
    }
  }
  const dirs = [];
  cands.forEach(c => { if (norm(c) < 1e-6) return; const u = unit(c); if (!dirs.some(d => Math.abs(dot(d, u)) > 1 - 1e-4)) dirs.push(u); });
  // proper axes
  const axes = [];
  dirs.forEach(u => { for (let k = 8; k >= 2; k--) if (isOp(rotationMatrix(u, 2 * Math.PI / k))) { axes.push({ axis: u, order: k }); break; } });
  const mirrors = dirs.filter(u => isOp(mirror(u)));
  const inversion = isOp(NEG);
  const high = axes.filter(a => a.order >= 3);
  const improperAxes = [];
  let group;
  if (high.length >= 2) {
    if (axes.some(a => a.order === 5)) group = inversion ? 'Ih' : 'I';
    else if (axes.some(a => a.order === 4)) group = inversion ? 'Oh' : 'O';
    else group = inversion ? 'Th' : mirrors.length ? 'Td' : 'T';
  } else if (!axes.length) {
    group = mirrors.length ? 'Cs' : inversion ? 'Ci' : 'C1';
  } else {
    const nmax = Math.max(...axes.map(a => a.order));
    const principal = axes.find(a => a.order === nmax).axis;
    const perpC2 = axes.filter(a => a.order === 2 && Math.abs(dot(a.axis, principal)) < 1e-3).length;
    const sigmaH = mirrors.some(u => Math.abs(dot(u, principal)) > 1 - 1e-3);
    const sigmaV = mirrors.filter(u => Math.abs(dot(u, principal)) < 1e-3).length;
    const s2n = isOp(improper(principal, 2 * nmax));
    if (s2n) improperAxes.push({ axis: principal, order: 2 * nmax });
    if (perpC2 >= nmax) group = sigmaH ? `D${nmax}h` : sigmaV >= nmax ? `D${nmax}d` : `D${nmax}`;
    else group = sigmaH ? `C${nmax}h` : sigmaV >= nmax ? `C${nmax}v` : s2n ? `S${2 * nmax}` : `C${nmax}`;
  }
  // all operations: closure of what was found
  const gens = [...axes.map(a => rotationMatrix(a.axis, 2 * Math.PI / a.order)), ...mirrors.map(mirror), ...(inversion ? [NEG] : []), ...improperAxes.map(a => improper(a.axis, a.order))];
  const operations = closure(gens);
  return { group, order: operations.length, elements: { axes, mirrors, inversion, improper: improperAxes }, centre, operations };
}

function closure(gens, max = 240) {
  const same = (A, B) => A.every((r, i) => r.every((x, j) => Math.abs(x - B[i][j]) < 2e-3));
  const ops = [I3];
  const queue = [...gens];
  while (queue.length && ops.length < max) {
    const g = queue.shift();
    if (ops.some(o => same(o, g))) continue;
    ops.push(g);
    ops.forEach(o => { queue.push(mulMM(o, g), mulMM(g, o)); });
  }
  return ops;
}

/** Move a molecule's atoms to exact positions of its point group (averaging each atom over its images). */
export function symmetrizeMolecule(atoms, tol = 0.1) {
  let current = atoms.map(a => ({ ...a }));
  let pg = moleculePointGroup(current, tol);
  for (let iter = 0; iter < 4; iter++) {
    const { P, centre } = centred(current), n = current.length;
    const acc = P.map(() => [0, 0, 0]);
    for (const M of pg.operations) {
      P.forEach((p, i) => {
        const q = mulMV(M, p);
        let best = -1, bd = Infinity;
        P.forEach((r, j) => { if (current[j].el !== current[i].el) return; const d = norm(sub(q, r)); if (d < bd) { bd = d; best = j; } });
        acc[best] = add(acc[best], q);
      });
    }
    current = current.map((a, i) => { const [x, y, z] = add(centre, scale(acc[i], 1 / pg.operations.length)); return { ...a, x, y, z }; });
    if (n < 2) break;
    pg = moleculePointGroup(current, tol);
  }
  const maxShift = Math.max(0, ...current.map((a, i) => norm(sub(pos(a), pos(atoms[i])))));
  return { atoms: current, group: pg.group, maxShift };
}

export const POINT_GROUP_NOTE = 'Schoenflies notation. Linear molecules: C∞v or D∞h.';

/** Highest order of a rotation about the cell's c axis among the operations (for a slab or a 2D layer). */
export function rotationOrderAboutC(data) {
  let best = 1;
  for (const { R } of data.operations) {
    if (R[2][0] !== 0 || R[2][1] !== 0 || R[2][2] !== 1 || R[0][2] !== 0 || R[1][2] !== 0) continue;
    if (R[0][0] * R[1][1] - R[0][1] * R[1][0] !== 1) continue;
    let M = R, k = 1;
    const isI = X => X[0][0] === 1 && X[1][1] === 1 && X[0][1] === 0 && X[1][0] === 0;
    while (!isI(M) && k < 7) { M = mulMM(M, R); k++; }
    if (k < 7) best = Math.max(best, k);
  }
  return best;
}
