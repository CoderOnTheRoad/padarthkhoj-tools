// ─────────────────────────────────────────────────────────────────────────────
// Slabs: cutting a crystal along a lattice plane (h k l).
//
// Surface cell: the algorithm of ASE's ase.build.surface (Larsen et al., J. Phys.: Condens. Matter 29, 273002 (2017)),
// which finds the shortest pair of in-plane lattice vectors and a third lattice vector out of the plane with
// |det| = 1, so the oriented cell holds exactly one bulk cell. Its height along the normal is the interplanar spacing d.
// Terminations: the planes of atoms inside one oriented cell; every gap between planes is a possible cut.
// Polarity: Tasker, J. Phys. C 12, 4977 (1979) — type I (neutral planes), II (charged planes, no dipole in the
// repeat unit), III (dipole in the repeat unit: polar, needs reconstruction or dipole correction).
// ─────────────────────────────────────────────────────────────────────────────

import { add, axisNormal, cloneModel, covalentRadius, cross, det3, dot, formula, inv3, matOf, mulMV, norm, pos, rowsOf, scale, setVacuum, sub, unit, BOND_SCALE, neighbourPairs } from './core.js';

const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };
/** Extended Euclid as in ASE: returns (x, y) with a·x + b·y = gcd(a, b). */
function extGcd(a, b) {
  if (b === 0) return [1, 0];
  if (((a % b) + Math.abs(b)) % b === 0) return [0, 1];
  const [x, y] = extGcd(b, pmod(a, b));
  return [y, x - y * Math.floor(a / b)];
}
const pmod = (a, b) => a - b * Math.floor(a / b);   // Python's a % b

/** Miller indices from user input: three or four numbers (hexagonal h k i l with i = −(h + k)). Reduced by their gcd. */
export function parseMiller(input) {
  const nums = (Array.isArray(input) ? input : String(input).trim().replace(/[()[\]{}]/g, ' ').split(/[\s,]+/).filter(Boolean)).map(Number);
  if (nums.some(x => !Number.isInteger(x))) throw new Error('Miller indices must be whole numbers, for example 1 1 0 or 1 0 -1 0.');
  let hkl;
  if (nums.length === 4) {
    if (nums[2] !== -(nums[0] + nums[1])) throw new Error(`In four-index (h k i l) notation i must be −(h + k) = ${-(nums[0] + nums[1])}.`);
    hkl = [nums[0], nums[1], nums[3]];
  } else if (nums.length === 3) hkl = nums;
  else throw new Error('Give three Miller indices (h k l) or four for hexagonal cells (h k i l).');
  if (hkl.every(x => x === 0)) throw new Error('(0 0 0) is not a plane.');
  const g = hkl.reduce((a, b) => gcd(a, b));
  return { hkl: hkl.map(x => x / g), reduced: g > 1, fourIndex: nums.length === 4 };
}

/** Integer rows [c1, c2, c3]: c1, c2 span the (hkl) plane, c3 completes a cell with |det| = 1 (ASE algorithm). */
export function surfaceBasis(rows, [h, k, l]) {
  const h0 = h === 0, k0 = k === 0, l0 = l === 0;
  let c1, c2, c3;
  if ((h0 && k0) || (h0 && l0) || (k0 && l0)) {
    if (!h0) [c1, c2, c3] = [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
    if (!k0) [c1, c2, c3] = [[0, 0, 1], [1, 0, 0], [0, 1, 0]];
    if (!l0) [c1, c2, c3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  } else {
    let [p, q] = extGcd(k, l);
    const [a1, a2, a3] = rows;
    const lin = (x, u, y, v) => [0, 1, 2].map(t => x * u[t] - y * v[t]);
    const kh12 = lin(k, a1, h, a2), lh13 = lin(l, a1, h, a3), lk23 = lin(l, a2, k, a3);
    const k1 = dot([0, 1, 2].map(t => p * kh12[t] + q * lh13[t]), lk23);
    const k2 = dot([0, 1, 2].map(t => l * kh12[t] - k * lh13[t]), lk23);
    if (Math.abs(k2) > 1e-10) { const i = -Math.round(k1 / k2); p += i * l; q -= i * k; }
    const [a, b] = extGcd(p * k + q * l, h);
    c1 = [p * k + q * l, -p * h, -q * h];
    const g = Math.abs(gcd(l, k));
    c2 = [0, l / g, -k / g];
    c3 = [b, a * p, a * q];
  }
  return [c1, c2, c3];
}

/** Interplanar spacing d(hkl) of a cell (Å) = 1 / |h b1 + k b2 + l b3| (reciprocal vectors without 2π). */
export function dSpacing(mat, hkl) {
  const B = inv3(mat);   // rows of inv(mat) are the reciprocal vectors b_i (a_i · b_j = δ_ij)
  return 1 / norm([0, 1, 2].map(t => hkl[0] * B[0][t] + hkl[1] * B[1][t] + hkl[2] * B[2][t]));
}

/** Unit normal of (hkl) in Cartesian coordinates of the bulk cell. */
export function planeNormal(mat, hkl) {
  const B = inv3(mat);
  return unit([0, 1, 2].map(t => hkl[0] * B[0][t] + hkl[1] * B[1][t] + hkl[2] * B[2][t]));
}

/**
 * The bulk re-expressed in the surface cell, rotated so a lies along x, b in the xy plane and the surface normal along z.
 * Returns { model (oriented bulk cell), C (integer basis), d (spacing), frame: { e1, e2, e3 } (bulk Cartesian), heights }.
 */
export function orientedCell(bulk, hklIn) {
  if (!bulk.mat) throw new Error('Load a crystal (with a unit cell) to cut a surface.');
  const { hkl } = parseMiller(hklIn);
  const rows = rowsOf(bulk.mat);
  const C = surfaceBasis(rows, hkl);
  let O = C.map(c => [0, 1, 2].map(t => c[0] * rows[0][t] + c[1] * rows[1][t] + c[2] * rows[2][t]));
  if (Math.abs(Math.round(det3(C))) !== 1) throw new Error('Internal error: the surface cell does not hold exactly one bulk cell.');
  if (dot(cross(O[0], O[1]), O[2]) < 0) { O[2] = scale(O[2], -1); C[2] = C[2].map(x => -x); }
  const e1 = unit(O[0]), e3 = unit(cross(O[0], O[1])), e2 = cross(e3, e1);
  const R = [e1, e2, e3];                                   // rotation: bulk Cartesian → surface frame
  const rot = v => R.map(e => dot(e, v));
  const Orot = O.map(rot), mat = matOf(Orot), inv = inv3(mat);
  const atoms = bulk.atoms.map((a, site) => {
    const f = mulMV(inv, rot(pos(a))).map(x => x - Math.floor(x + 1e-9));
    const [x, y, z] = mulMV(mat, f);
    return { ...a, move: undefined, x, y, z, site };
  });
  const d = Orot[2][2];
  return { model: { ...cloneModel(bulk), mat, atoms, title: bulk.title }, C, d, frame: { e1, e2, e3 }, hkl, rotate: rot };
}

/** Planes of atoms in the oriented cell (heights in [0, d)), grouped with tolerance `tol` Å, cyclic. */
export function atomicPlanes(oriented, tol = 0.2) {
  const { model, d } = oriented;
  const hs = model.atoms.map((a, i) => ({ i, z: a.z - d * Math.floor(a.z / d + 1e-9) })).sort((x, y) => x.z - y.z);
  const planes = [];
  hs.forEach(({ i, z }) => {
    const last = planes[planes.length - 1];
    if (last && z - last.top <= tol) { last.atoms.push(i); last.top = z; } else planes.push({ atoms: [i], bottom: z, top: z });
  });
  // merge the last plane with the first one across the periodic boundary
  if (planes.length > 1 && planes[0].bottom + d - planes[planes.length - 1].top <= tol) {
    const last = planes.pop();
    planes[0].atoms.push(...last.atoms); planes[0].bottom = last.bottom - d;
  }
  return planes.map(p => ({ atoms: p.atoms, z: (p.bottom + p.top) / 2, bottom: p.bottom, top: p.top, formula: formula(p.atoms.map(i => model.atoms[i])) }));
}

// ─── oxidation states (for Tasker's polarity test) ──────────────────────────
const ANIONS = { O: -2, S: -2, Se: -2, Te: -2, N: -3, P: -3, F: -1, Cl: -1, Br: -1, I: -1, C: -4, As: -3, Sb: -3, B: -3, Si: -4 };
const CATION_STATES = {
  H: [1], Li: [1], Na: [1], K: [1], Rb: [1], Cs: [1], Be: [2], Mg: [2], Ca: [2], Sr: [2], Ba: [2], Sc: [3], Y: [3], La: [3], Ce: [4, 3], Pr: [3], Nd: [3], Gd: [3],
  Ti: [4, 3, 2], Zr: [4], Hf: [4], V: [5, 4, 3, 2], Nb: [5, 4], Ta: [5], Cr: [3, 6, 2, 4], Mo: [6, 4], W: [6, 4], Mn: [2, 3, 4, 7], Tc: [7, 4], Re: [7, 4],
  Fe: [3, 2], Ru: [4, 3], Os: [4], Co: [2, 3], Rh: [3], Ir: [4, 3], Ni: [2, 3], Pd: [2, 4], Pt: [4, 2], Cu: [2, 1], Ag: [1], Au: [3, 1], Zn: [2], Cd: [2], Hg: [2, 1],
  Al: [3], Ga: [3], In: [3], Tl: [1, 3], Ge: [4, 2], Sn: [4, 2], Pb: [2, 4], Bi: [3, 5], Sb: [3, 5], As: [3, 5], P: [5, 3], S: [6, 4], Se: [4, 6], Te: [4, 6], Si: [4], B: [3], C: [4], N: [5, 3],
};

/**
 * Guessed formal oxidation state per element (most electronegative elements as anions, the others from their common states)
 * so that the crystal is neutral. Returns { el: q } or null when no neutral assignment is found (e.g. metals, intermetallics).
 */
export function guessOxidationStates(atoms) {
  const count = {}; atoms.forEach(a => { count[a.el] = (count[a.el] || 0) + 1; });
  const els = Object.keys(count);
  if (els.length < 2) return null;
  const EN = { F: 3.98, O: 3.44, Cl: 3.16, N: 3.04, Br: 2.96, I: 2.66, S: 2.58, Se: 2.55, C: 2.55, Te: 2.1, P: 2.19, As: 2.18, B: 2.04, Sb: 2.05, Si: 1.9, H: 2.2 };
  const anionEl = els.filter(e => ANIONS[e] !== undefined).sort((a, b) => (EN[b] || 0) - (EN[a] || 0));
  if (!anionEl.length) return null;
  // the most electronegative element is an anion; others may be anions only if they are also in the anion table and more electronegative than 2.5
  const anions = anionEl.filter((e, k) => k === 0 || (EN[e] || 0) >= 2.5);
  const cations = els.filter(e => !anions.includes(e));
  if (!cations.length || cations.some(e => !CATION_STATES[e])) return null;
  const negative = anions.reduce((s, e) => s + ANIONS[e] * count[e], 0);
  let best = null;
  const search = (k, acc, total, rank) => {
    if (k === cations.length) { if (total + negative === 0 && (!best || rank < best.rank)) best = { acc: { ...acc }, rank }; return; }
    const e = cations[k];
    CATION_STATES[e].forEach((q, r) => { acc[e] = q; search(k + 1, acc, total + q * count[e], rank + r); });
  };
  search(0, {}, 0, 0);
  if (!best) return null;
  return { ...best.acc, ...Object.fromEntries(anions.map(e => [e, ANIONS[e]])) };
}

/**
 * Possible terminations of (hkl). Each is a cut in one gap between planes. Duplicates (same planes in the same order with
 * the same spacings) are merged. For each: bottom and top plane, the sequence, gap width, broken bulk bonds per nm²,
 * Tasker type when oxidation states can be guessed.
 */
export function findTerminations(bulk, hkl, { tol = 0.2 } = {}) {
  const or = orientedCell(bulk, hkl);
  const planes = atomicPlanes(or, tol), d = or.d, n = planes.length;
  const area = norm(cross(rowsOf(or.model.mat)[0], rowsOf(or.model.mat)[1]));
  const ox = guessOxidationStates(bulk.atoms);
  const charge = p => (ox ? p.atoms.reduce((s, i) => s + ox[or.model.atoms[i].el], 0) : null);
  // bulk bonds in the oriented cell, for counting bonds cut by each plane
  const bonds = neighbourPairs(or.model, (a, b) => (covalentRadius(a.el) + covalentRadius(b.el)) * BOND_SCALE).filter(b => b.d > 0.4);
  const out = [];
  for (let g = 0; g < n; g++) {
    const below = planes[g], above = planes[(g + 1) % n];
    const zAbove = above.z + (g + 1 >= n ? d : 0), zBelow = below.z;
    const gap = (above.bottom + (g + 1 >= n ? d : 0)) - below.top;
    const cut = (zBelow + zAbove) / 2;                      // cut height inside the oriented cell
    const order = [...Array(n).keys()].map(t => planes[(g + 1 + t) % n]);   // bottom → top after the cut
    const zs = order.map((p, t) => p.z + ((g + 1 + t) >= n ? d : 0) - (zAbove));
    const signature = order.map((p, t) => `${p.formula}@${(t ? zs[t] - zs[t - 1] : 0).toFixed(2)}`).join('|');
    const broken = bonds.filter(b => { const z0 = or.model.atoms[b.i].z, z1 = z0 + b.v[2]; return Math.floor((z0 - cut) / d) !== Math.floor((z1 - cut) / d); }).length;
    let tasker = null;
    if (ox) {
      const q = order.map(charge);
      if (q.every(x => Math.abs(x) < 1e-6)) tasker = { type: 'I', polar: false };
      else {
        const zc = (zs[0] + zs[zs.length - 1]) / 2;
        const dipole = order.reduce((s, p, t) => s + q[t] * (zs[t] - zc), 0);
        tasker = Math.abs(dipole) < 1e-3 ? { type: 'II', polar: false } : { type: 'III', polar: true, dipole: dipole / area };
      }
    }
    out.push({ gapIndex: g, cut, gap, bottom: above.formula, top: below.formula, sequence: order.map(p => p.formula), signature, brokenBonds: broken, brokenPerNm2: broken / area * 100, tasker });
  }
  const unique = [];
  out.forEach(t => {
    const same = unique.find(u => u.signature === t.signature);
    if (same) { same.equivalent.push(t.gapIndex); return; }
    unique.push({ ...t, equivalent: [t.gapIndex] });
  });
  unique.sort((a, b) => a.brokenBonds - b.brokenBonds || b.gap - a.gap);
  unique.forEach((t, k) => { t.id = k; t.label = t.bottom === t.top ? `${t.top}-terminated` : `${t.top} top / ${t.bottom} bottom`; });
  return { terminations: unique, planes, d, area, oxidation: ox, oriented: or };
}

/**
 * Build a slab. options: repeats (oriented cells stacked; each holds one set of planes), termination (from
 * findTerminations, or a cut height in Å), vacuum (Å, total gap), fixBottom (number of atomic planes held fixed),
 * symmetric (remove top planes until the top plane matches the bottom one), tol (plane grouping).
 * The returned model carries `reference`: the oriented bulk cell in the slab frame, and each atom its bulk `site`,
 * which the passivation step uses to know which bulk bonds are missing.
 */
export function buildSlab(bulk, hkl, { repeats = 3, planes = null, termination = null, vacuum = 15, fixBottom = 0, symmetric = false, tol = 0.2 } = {}) {
  const info = findTerminations(bulk, hkl, { tol });
  const or = info.oriented, d = or.d;
  const cut = termination == null ? info.terminations[0].cut : typeof termination === 'number' ? termination : termination.cut;
  if (planes != null) {
    if (!(planes >= 1 && Number.isInteger(planes))) throw new Error('The number of atomic planes must be a whole number ≥ 1.');
    repeats = Math.ceil(planes / info.planes.length);
  }
  if (!(repeats >= 1 && Number.isInteger(repeats))) throw new Error('The number of repeats must be a whole number ≥ 1.');
  const rows = rowsOf(or.model.mat);
  // shift atoms so the cut is at z = 0 (heights in [0, d))
  const base = or.model.atoms.map(a => {
    const f = mulMV(inv3(or.model.mat), [a.x, a.y, a.z - cut]);
    f[2] -= Math.floor(f[2] + 1e-9);
    f[0] -= Math.floor(f[0] + 1e-9); f[1] -= Math.floor(f[1] + 1e-9);
    const [x, y, z] = mulMV(or.model.mat, f);
    return { ...a, x, y, z };
  });
  let atoms = [];
  for (let r = 0; r < repeats; r++) base.forEach(a => { const p = add(pos(a), scale(rows[2], r)); atoms.push({ ...a, x: p[0], y: p[1], z: p[2] }); });
  // provisional height with room above the atoms: the perpendicular c is not a lattice vector, so nothing may wrap across it
  const height = repeats * d + Math.max(10, d);
  let mat = matOf([rows[0], rows[1], [0, 0, height]]);
  // in-plane wrap
  const inv = inv3(mat);
  atoms = atoms.map(a => { const f = mulMV(inv, pos(a)); f[0] -= Math.floor(f[0] + 1e-9); f[1] -= Math.floor(f[1] + 1e-9); const [x, y, z] = mulMV(mat, f); return { ...a, x, y, z }; });
  let slab = { ...cloneModel(bulk), title: `${bulk.title || 'slab'}_${info.oriented.hkl.join('')}`, mat, atoms, pbc: [true, true, true], hiddenBonds: [], bonds: null };
  if (planes != null) {
    const pl = slabLayers(slab, tol);
    if (pl.length > planes) { const keep = new Set(pl.slice(0, planes).flatMap(p => p.atoms)); slab.atoms = slab.atoms.filter((_, i) => keep.has(i)); }
  }
  if (symmetric) slab = symmetriseTermination(slab, tol);
  slab = setVacuum(slab, vacuum, { centre: true });
  if (fixBottom > 0) {
    const pl = slabLayers(slab, tol);
    const fixed = new Set(pl.slice(0, fixBottom).flatMap(p => p.atoms));
    slab.atoms = slab.atoms.map((a, i) => (fixed.has(i) ? { ...a, move: [false, false, false] } : a));
  }
  // reference bulk for passivation: oriented cell (same frame), sites as in `or.model`
  slab.reference = { mat: or.model.mat.map(r => [...r]), atoms: or.model.atoms.map(a => ({ el: a.el, x: a.x, y: a.y, z: a.z })) };
  slab.slabInfo = { hkl: or.hkl, repeats, d, cut, vacuum, area: info.area, nPlanes: slabLayers(slab, tol).length, planesPerCell: info.planes.length };
  return slab;
}

/** Atomic planes of a slab (bottom → top) along the surface normal (z). */
export function slabLayers(slab, tol = 0.2) {
  const n = slab.mat ? axisNormal(slab.mat, 2) : [0, 0, 1];
  const hs = slab.atoms.map((a, i) => [i, dot(pos(a), n)]).sort((x, y) => x[1] - y[1]);
  const out = [];
  hs.forEach(([i, h]) => { const last = out[out.length - 1]; if (last && h - last.top <= tol) { last.atoms.push(i); last.top = h; } else out.push({ atoms: [i], bottom: h, top: h }); });
  return out.map(l => ({ atoms: l.atoms, z: (l.bottom + l.top) / 2, formula: formula(l.atoms.map(i => slab.atoms[i])) }));
}

/** Remove planes from the top until the top plane has the same composition as the bottom one. */
export function symmetriseTermination(slab, tol = 0.2) {
  const pl = slabLayers(slab, tol);
  let k = pl.length - 1;
  while (k > 0 && pl[k].formula !== pl[0].formula) k--;
  if (k <= 0) return slab;
  const keep = new Set(pl.slice(0, k + 1).flatMap(p => p.atoms));
  const m = cloneModel(slab);
  m.atoms = slab.atoms.filter((_, i) => keep.has(i));
  m.notes = [...(m.notes || []), `Removed ${pl.length - 1 - k} top plane(s) so both surfaces are ${pl[0].formula}.`];
  return m;
}

/** Composition of a slab vs the bulk: stoichiometric or not, with the excess per surface. */
export function stoichiometry(bulk, slab) {
  const c = atoms => { const n = {}; atoms.forEach(a => { n[a.el] = (n[a.el] || 0) + 1; }); return n; };
  const b = c(bulk.atoms), s = c(slab.atoms), els = Object.keys(b);
  const ratio = Math.min(...els.map(e => (s[e] || 0) / b[e]));
  const excess = Object.fromEntries(els.map(e => [e, Math.round(((s[e] || 0) - ratio * b[e]) * 1000) / 1000]).filter(([, x]) => Math.abs(x) > 1e-6));
  return { stoichiometric: Object.keys(excess).length === 0, excess, units: ratio };
}

/**
 * Polygon where the plane {r : r·n = offset} cuts a parallelepiped spanned by `rows` (×reps) from `origin`.
 * Returns points (Cartesian), ordered around the polygon, or [] when the plane misses it.
 */
export function planePolygon(rows, n, offset, { origin = [0, 0, 0], reps = [1, 1, 1] } = {}) {
  const R = rows.map((r, k) => scale(r, reps[k]));
  const corners = []; for (let s = 0; s < 8; s++) corners.push(add(origin, [0, 1, 2].reduce((acc, k) => add(acc, scale(R[k], (s >> k) & 1)), [0, 0, 0])));
  const edges = [];
  for (let s = 0; s < 8; s++) for (let k = 0; k < 3; k++) if (!((s >> k) & 1)) edges.push([s, s | (1 << k)]);
  const pts = [];
  edges.forEach(([i, j]) => {
    const a = dot(corners[i], n) - offset, b = dot(corners[j], n) - offset;
    if ((a <= 0 && b >= 0) || (a >= 0 && b <= 0)) {
      if (Math.abs(a - b) < 1e-12) return;
      const t = a / (a - b);
      const p = add(corners[i], scale(sub(corners[j], corners[i]), t));
      if (!pts.some(q => norm(sub(q, p)) < 1e-6)) pts.push(p);
    }
  });
  if (pts.length < 3) return [];
  const c = scale(pts.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / pts.length);
  const u = unit(sub(pts[0], c)), v = cross(n, u);
  return pts.sort((p, q) => Math.atan2(dot(sub(p, c), v), dot(sub(p, c), u)) - Math.atan2(dot(sub(q, c), v), dot(sub(q, c), u)));
}

/** Where to draw the cut planes of a termination in the bulk: the normal and the plane offsets r·n (one per spacing d). */
export function cutPlanesInBulk(bulk, hkl, termination, reps = [2, 2, 2]) {
  const info = findTerminations(bulk, hkl);
  const or = info.oriented, n = or.frame.e3, d = or.d;
  const t = typeof termination === 'number' ? info.terminations[termination] || info.terminations[0] : termination || info.terminations[0];
  // in the oriented cell the cut is at height t.cut above the plane through the origin (r·n = 0)
  const rows = rowsOf(bulk.mat).map((r, k) => scale(r, reps[k]));
  const hs = []; for (let s = 0; s < 8; s++) hs.push(dot([0, 1, 2].reduce((acc, k) => add(acc, scale(rows[k], (s >> k) & 1)), [0, 0, 0]), n));
  const lo = Math.min(...hs), hi = Math.max(...hs), offsets = [];
  for (let m = Math.ceil((lo - t.cut) / d); t.cut + m * d <= hi; m++) offsets.push(t.cut + m * d);
  return { normal: n, d, offsets, termination: t };
}
