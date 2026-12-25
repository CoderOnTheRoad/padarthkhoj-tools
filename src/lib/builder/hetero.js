// ─────────────────────────────────────────────────────────────────────────────
// Heterostructures: matching two surface lattices and stacking the layers.
//
// Two lattices fit together periodically only when a supercell of one is (almost) the same as a supercell of the
// other. The search follows Zur & McGill, J. Appl. Phys. 55, 378 (1984) (also used by pymatgen's ZSLGenerator):
//   1. every supercell of area n is written in Hermite normal form [[a, b], [0, d]] (a·d = n, 0 ≤ b < d), once;
//   2. each supercell is reduced to its shortest vectors (Lagrange–Gauss reduction);
//   3. supercells of A and B with nearly equal areas are compared: vector lengths and the angle between them.
// For a match the deformation F that makes B fit A exactly is F = U_A · U_B⁻¹. Its polar decomposition F = R·U
// separates the rotation R (the twist between the layers) from the strain ε = U − 1 (2×2, symmetric).
// ─────────────────────────────────────────────────────────────────────────────

import { axisNormal, cloneModel, cross, dot, inv3, matOf, mulMV, pos, rowsOf, scale, sub, unit, formula } from './core.js';

const det2 = m => m[0][0] * m[1][1] - m[0][1] * m[1][0];
const inv2 = m => { const d = det2(m); return [[m[1][1] / d, -m[0][1] / d], [-m[1][0] / d, m[0][0] / d]]; };
const mul2 = (a, b) => [[a[0][0] * b[0][0] + a[0][1] * b[1][0], a[0][0] * b[0][1] + a[0][1] * b[1][1]], [a[1][0] * b[0][0] + a[1][1] * b[1][0], a[1][0] * b[0][1] + a[1][1] * b[1][1]]];
const len2 = v => Math.hypot(v[0], v[1]);
const dot2 = (u, v) => u[0] * v[0] + u[1] * v[1];
const cross2 = (u, v) => u[0] * v[1] - u[1] * v[0];
const angle2 = (u, v) => Math.acos(Math.max(-1, Math.min(1, dot2(u, v) / (len2(u) * len2(v))))) * 180 / Math.PI;
const lin = (c, u, v) => [c[0] * u[0] + c[1] * v[0], c[0] * u[1] + c[1] * v[1]];

/** The surface lattice of a slab or 2D material: in-plane vectors in the slab's own 2D frame, the normal, the area. */
export function surfaceLattice(model) {
  if (!model.mat) throw new Error('A heterostructure layer needs a cell (a slab or a 2D material with vacuum).');
  const [a, b] = rowsOf(model.mat), n = axisNormal(model.mat, 2);
  const e1 = unit(sub(a, scale(n, dot(a, n)))), e2 = cross(n, e1);
  const to2 = v => [dot(v, e1), dot(v, e2)];
  return { u: to2(a), v: to2(b), area: Math.abs(cross2(to2(a), to2(b))), frame: { e1, e2, n }, to2 };
}

/** Shortest basis of a 2D lattice, with the integer coefficients that make it from (u, v). Right-handed, |p| ≤ |q|. */
export function reduce2D(u, v) {
  let p = { v: u, c: [1, 0] }, q = { v, c: [0, 1] };
  for (let it = 0; it < 200; it++) {
    if (len2(p.v) > len2(q.v)) [p, q] = [q, p];
    const m = Math.round(dot2(p.v, q.v) / dot2(p.v, p.v));
    if (m === 0) break;
    q = { v: [q.v[0] - m * p.v[0], q.v[1] - m * p.v[1]], c: [q.c[0] - m * p.c[0], q.c[1] - m * p.c[1]] };
  }
  if (len2(p.v) > len2(q.v) + 1e-9) [p, q] = [q, p];
  if (cross2(p.v, q.v) < 0) q = { v: [-q.v[0], -q.v[1]], c: [-q.c[0], -q.c[1]] };
  return { p, q };
}

/** Supercells of area n in Hermite normal form. */
function hnf(n) {
  const out = [];
  for (let a = 1; a <= n; a++) if (n % a === 0) { const d = n / a; for (let b = 0; b < d; b++) out.push([[a, b], [0, d]]); }
  return out;
}

/** Equivalent short bases of a reduced lattice (right-handed), to compare with another lattice in every orientation. */
function variants(p, q) {
  const vecs = [p, q, { v: add2(p.v, q.v), c: addc(p.c, q.c) }, { v: sub2(q.v, p.v), c: subc(q.c, p.c) }];
  const all = vecs.flatMap(x => [x, { v: [-x.v[0], -x.v[1]], c: [-x.c[0], -x.c[1]] }]);
  const out = [];
  for (const s of all) for (const t of all) {
    if (cross2(s.v, t.v) <= 1e-9) continue;
    const ang = angle2(s.v, t.v);
    if (ang < 55 || ang > 125) continue;
    if (Math.abs(Math.abs(cross2(s.v, t.v)) - Math.abs(cross2(p.v, q.v))) > 1e-6 * Math.abs(cross2(p.v, q.v))) continue;
    out.push({ p: s, q: t });
  }
  return out;
}
const add2 = (a, b) => [a[0] + b[0], a[1] + b[1]], sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
const addc = add2, subc = sub2;

/** Polar decomposition of a 2×2 matrix: F = R·U. Returns { R, U, angle (deg) }. */
export function polar2(F) {
  const theta = Math.atan2(F[1][0] - F[0][1], F[0][0] + F[1][1]);
  const R = [[Math.cos(theta), -Math.sin(theta)], [Math.sin(theta), Math.cos(theta)]];
  const U = mul2([[R[0][0], R[1][0]], [R[0][1], R[1][1]]], F);
  U[0][1] = U[1][0] = (U[0][1] + U[1][0]) / 2;
  return { R, U, angle: theta * 180 / Math.PI };
}

/** Strain report of a 2×2 deformation: components, principal strains, average and maximum |ε| (fractions). */
export function strainOf(F) {
  const { U, angle } = polar2(F);
  const e = [[U[0][0] - 1, U[0][1]], [U[1][0], U[1][1] - 1]];
  const tr = e[0][0] + e[1][1], df = Math.sqrt(((e[0][0] - e[1][1]) / 2) ** 2 + e[0][1] ** 2);
  const l1 = tr / 2 + df, l2 = tr / 2 - df;
  return { exx: e[0][0], eyy: e[1][1], exy: e[0][1], principal: [l1, l2], max: Math.max(Math.abs(l1), Math.abs(l2)), mean: (Math.abs(l1) + Math.abs(l2)) / 2, rotation: angle, areaChange: det2(U) - 1 };
}

/**
 * All coincidence supercells of two surface lattices.
 * options: maxArea (Å²), maxStrain (fraction, on the largest principal strain), maxAtoms, atomsA, atomsB (atoms per cell),
 *          lengthTol, angleTol (deg) for the first screening.
 * fold: relative twists that differ by a multiple of `fold` degrees are the same interface (360 / lcm of the layers'
 *       rotation orders about the normal, e.g. 60 for graphene on hBN).
 * Returns matches sorted by size then strain: { nA, nB, MA, MB (2×2 integer, rows = new vectors), area, atoms,
 * strain (strainOf), twist (deg), lengthsA, lengthsB, angleA, angleB, mismatch: [along u, along v] (fractions), pareto }.
 */
export function findMatches(latA, latB, { maxArea = 400, maxStrain = 0.03, maxAtoms = 300, atomsA = 1, atomsB = 1, lengthTol = null, angleTol = 3, fold = 360 } = {}) {
  const lt = lengthTol ?? Math.max(maxStrain * 1.5, 0.01);
  const out = [];
  const maxNA = Math.floor(maxArea / latA.area), maxNB = Math.floor(maxArea / latB.area);
  const cacheB = new Map();
  const reducedB = nB => {
    if (!cacheB.has(nB)) cacheB.set(nB, hnf(nB).flatMap(M => { const r = reduce2D(lin(M[0], latB.u, latB.v), lin(M[1], latB.u, latB.v)); return variants(r.p, r.q).map(x => ({ ...x, M })); }));
    return cacheB.get(nB);
  };
  for (let nA = 1; nA <= maxNA; nA++) {
    if (nA * atomsA > maxAtoms) break;
    for (let nB = 1; nB <= maxNB; nB++) {
      if (nA * atomsA + nB * atomsB > maxAtoms) break;
      const ratio = (nB * latB.area) / (nA * latA.area);
      if (Math.abs(ratio - 1) > 2.2 * maxStrain + 1e-9) continue;
      for (const MA of hnf(nA)) {
        const ra = reduce2D(lin(MA[0], latA.u, latA.v), lin(MA[1], latA.u, latA.v));
        const la = [len2(ra.p.v), len2(ra.q.v)], ga = angle2(ra.p.v, ra.q.v);
        for (const rb of reducedB(nB)) {
          const lb = [len2(rb.p.v), len2(rb.q.v)], gb = angle2(rb.p.v, rb.q.v);
          if (Math.abs(la[0] / lb[0] - 1) > lt || Math.abs(la[1] / lb[1] - 1) > lt || Math.abs(ga - gb) > angleTol) continue;
          const UA = [[ra.p.v[0], ra.q.v[0]], [ra.p.v[1], ra.q.v[1]]], UB = [[rb.p.v[0], rb.q.v[0]], [rb.p.v[1], rb.q.v[1]]];
          const F = mul2(UA, inv2(UB)), s = strainOf(F);
          if (s.max > maxStrain + 1e-12) continue;
          // integer matrices (rows: new vectors in terms of the layer's own a, b)
          const cA = [lin(ra.p.c, MA[0], MA[1]), lin(ra.q.c, MA[0], MA[1])].map(r => r.map(Math.round));
          const cB = [lin(rb.p.c, rb.M[0], rb.M[1]), lin(rb.q.c, rb.M[0], rb.M[1])].map(r => r.map(Math.round));
          out.push({
            nA, nB, MA: cA, MB: cB, area: nA * latA.area, atoms: nA * atomsA + nB * atomsB, strain: s, twist: normaliseAngle(s.rotation),
            lengthsA: la, lengthsB: lb, angleA: ga, angleB: gb, mismatch: [la[0] / lb[0] - 1, la[1] / lb[1] - 1], F,
          });
        }
      }
    }
  }
  // keep one match per (nA, nB, twist, strain): the rest are the same interface in another basis
  const seen = new Map();
  out.forEach(m => {
    const tw = ((m.twist % fold) + fold) % fold, twk = Math.min(tw, fold - tw) < 0.005 ? 0 : tw;
    const key = `${m.nA}|${m.nB}|${twk.toFixed(2)}|${m.strain.max.toFixed(5)}|${m.strain.mean.toFixed(5)}`;
    if (!seen.has(key)) seen.set(key, m);
  });
  // drop plain multiples of a smaller match (same strain and twist, both cells k times larger)
  const twistKey = m => { const tw = ((m.twist % fold) + fold) % fold; return Math.min(tw, fold - tw) < 0.005 ? 0 : tw; };
  const all = [...seen.values()];
  const primitive = all.filter(m => !all.some(s => s !== m && s.nA < m.nA && m.nA % s.nA === 0 && m.nB % s.nB === 0 && m.nA / s.nA === m.nB / s.nB
    && Math.abs(s.strain.max - m.strain.max) < 1e-6 && Math.abs(s.strain.mean - m.strain.mean) < 1e-6 && Math.abs(twistKey(s) - twistKey(m)) < 0.01));
  const list = primitive.sort((x, y) => x.atoms - y.atoms || x.strain.max - y.strain.max || Math.abs(x.twist) - Math.abs(y.twist));
  // report the twist in (−fold/2, fold/2]: the equivalent angle closest to zero
  if (fold < 360) list.forEach(m => { let t = ((m.twist % fold) + fold) % fold; if (t > fold / 2) t -= fold; m.twist = Math.abs(t) < 1e-9 ? 0 : t; });
  // Pareto front: no other match is both smaller and less strained
  let bestStrain = Infinity;
  list.forEach(m => { m.pareto = m.strain.max < bestStrain - 1e-9; if (m.pareto) bestStrain = m.strain.max; });
  return list;
}

const normaliseAngle = a => { let x = a % 360; if (x > 180) x -= 360; if (x <= -180) x += 360; return Math.abs(x) < 1e-9 ? 0 : x; };

/** Moiré period of two identical lattices twisted by θ (Å): L = a / (2 sin(θ/2)). */
export const moirePeriod = (a, thetaDeg) => (Math.abs(thetaDeg) < 1e-9 ? Infinity : a / (2 * Math.sin(Math.abs(thetaDeg) * Math.PI / 360)));

/** In-plane supercell of a layer from a 2×2 integer matrix (rows = new vectors). */
function layerSupercell(model, M2) {
  const rows = rowsOf(model.mat);
  const newRows = [lin3(M2[0], rows), lin3(M2[1], rows), rows[2]];
  const det = M2[0][0] * M2[1][1] - M2[0][1] * M2[1][0];
  const inv = inv3(model.mat), newMat = matOf(newRows), newInv = inv3(newMat), atoms = [];
  const span = Math.max(...M2.flat().map(Math.abs)) + 1;
  model.atoms.forEach(a => {
    const f = mulMV(inv, pos(a)); f[0] -= Math.floor(f[0] + 1e-9); f[1] -= Math.floor(f[1] + 1e-9);
    for (let i = -span; i <= span; i++) for (let j = -span; j <= span; j++) {
      const p = mulMV(model.mat, [f[0] + i, f[1] + j, f[2]]), g = mulMV(newInv, p);
      if (g[0] > -1e-6 && g[0] < 1 - 1e-6 && g[1] > -1e-6 && g[1] < 1 - 1e-6) atoms.push({ ...a, x: p[0], y: p[1], z: p[2] });
    }
  });
  if (atoms.length !== model.atoms.length * Math.abs(det)) throw new Error('Could not build the layer supercell.');
  return { ...cloneModel(model), mat: newMat, atoms };
}
const lin3 = (c, rows) => [0, 1, 2].map(t => c[0] * rows[0][t] + c[1] * rows[1][t]);

/**
 * Build the heterostructure for a match: layer B on top of layer A.
 * strainOn: 'top' (B takes A's lattice), 'bottom' (A takes B's), 'both' (they meet half way).
 * distance: gap between the top atom of A and the bottom atom of B (Å). shift: in-plane shift of B (fractions of the new cell).
 */
export function buildHeterostructure(A, B, match, { strainOn = 'top', distance = 3.3, shift = [0, 0], vacuum = 15 } = {}) {
  const sa = layerSupercell(A, match.MA), sb = layerSupercell(B, match.MB);
  const la = surfaceLattice(sa), lb = surfaceLattice(sb);
  const UA = [[la.u[0], la.v[0]], [la.u[1], la.v[1]]], UB = [[lb.u[0], lb.v[0]], [lb.u[1], lb.v[1]]];
  const { R } = polar2(mul2(UA, inv2(UB)));
  const RUB = mul2(R, UB);
  const target = strainOn === 'bottom' ? RUB : strainOn === 'both' ? UA.map((r, i) => r.map((x, j) => (x + RUB[i][j]) / 2)) : UA;
  const FA = mul2(target, inv2(UA)), FB = mul2(target, inv2(UB));
  const place = (layer, lat, F) => layer.atoms.map(a => {
    const p = pos(a), xy = [dot(p, lat.frame.e1), dot(p, lat.frame.e2)], z = dot(p, lat.frame.n);
    const q = [F[0][0] * xy[0] + F[0][1] * xy[1], F[1][0] * xy[0] + F[1][1] * xy[1]];
    return { ...a, x: q[0], y: q[1], z, layer: layer === sa ? 'A' : 'B' };
  });
  const atomsA = place(sa, la, FA), atomsB = place(sb, lb, FB);
  const topA = Math.max(...atomsA.map(a => a.z)), botA = Math.min(...atomsA.map(a => a.z)), botB = Math.min(...atomsB.map(a => a.z));
  const t2 = [[target[0][0], target[0][1]], [target[1][0], target[1][1]]];
  const sh = [t2[0][0] * shift[0] + t2[0][1] * shift[1], t2[1][0] * shift[0] + t2[1][1] * shift[1]];
  atomsB.forEach(a => { a.z += topA + distance - botB; a.x += sh[0]; a.y += sh[1]; });
  const all = [...atomsA, ...atomsB].map(a => ({ ...a, z: a.z - botA + vacuum / 2 }));
  const top = Math.max(...all.map(a => a.z));
  const mat = matOf([[target[0][0], target[1][0], 0], [target[0][1], target[1][1], 0], [0, 0, top + vacuum / 2]]);
  const inv = inv3(mat);
  const atoms = all.map(a => { const f = mulMV(inv, pos(a)); f[0] -= Math.floor(f[0] + 1e-9); f[1] -= Math.floor(f[1] + 1e-9); const [x, y, z] = mulMV(mat, f); return { ...a, x, y, z, move: undefined }; });
  const strainA = strainOf(FA), strainB = strainOf(FB);
  return {
    model: { title: `${A.title || 'A'}_${B.title || 'B'}_hetero`, mat, pbc: [true, true, false], atoms, hiddenBonds: [], bonds: null, notes: [], source: 'builder', heteroInfo: { formula: formula(atoms), strainA, strainB, twist: match.twist, distance, strainOn } },
    strainA, strainB,
  };
}

