// ─────────────────────────────────────────────────────────────────────────────
// Passivation of dangling bonds, and clusters / nanoparticles / flakes cut from a crystal.
//
// Missing bonds are found against the bulk: every atom made by the slab or cluster tools remembers its bulk site
// (`site`) and the model keeps the bulk (`reference`). A bond that the site has in the bulk but the atom no longer has
// is a dangling bond, and gets a hydrogen along exactly that bulk bond direction, at the element's X–H bond length.
// This is the usual construction of H-terminated nanocrystals (e.g. Öğüt, Chelikowsky & Louie, PRL 79, 1770 (1997)).
// Without a reference, the missing directions are completed from the ideal shape (tetrahedral, trigonal …) of the
// element's highest coordination in the structure.
// Pseudo-hydrogens: for compound semiconductors each dangling bond of an atom with Zv valence electrons and bulk
// coordination N gets a hydrogen with nuclear charge q = 2 − Zv/N (Ga: 1.25, As: 0.75, Zn: 1.5, Se: 0.5), so every
// bond holds two electrons (Huang, Lindgren & Chelikowsky, PRB 71, 165328 (2005)).
// ─────────────────────────────────────────────────────────────────────────────

import { add, axisNormal, boxAround, cloneModel, cross, dot, inv3, mulMV, neighbourLists, norm, pos, rotationMatrix, rowsOf, scale, sub, unit, covalentRadius, xhLength, matOf, formula, heights } from './core.js';

export const VALENCE = { H: 1, Li: 1, Na: 1, K: 1, Be: 2, Mg: 2, Ca: 2, Zn: 2, Cd: 2, Hg: 2, B: 3, Al: 3, Ga: 3, In: 3, Tl: 3, C: 4, Si: 4, Ge: 4, Sn: 4, Pb: 4, Ti: 4, Zr: 4, N: 5, P: 5, As: 5, Sb: 5, Bi: 5, O: 6, S: 6, Se: 6, Te: 6, F: 7, Cl: 7, Br: 7, I: 7 };

/** Bulk neighbour vectors per bulk site, from a reference crystal. */
function referenceVectors(reference) {
  const ref = { ...reference, pbc: [true, true, true], hiddenBonds: [], bonds: null };
  return neighbourLists(ref).map(list => list.map(nb => nb.v));
}

// ideal directions for a coordination number
const T = 1 / Math.sqrt(3);
const IDEAL = {
  1: [[0, 0, 1]],
  2: [[0, 0, 1], [0, 0, -1]],
  3: [[1, 0, 0], [-0.5, Math.sqrt(3) / 2, 0], [-0.5, -Math.sqrt(3) / 2, 0]],
  4: [[T, T, T], [T, -T, -T], [-T, T, -T], [-T, -T, T]],
  5: [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-0.5, Math.sqrt(3) / 2, 0], [-0.5, -Math.sqrt(3) / 2, 0]],
  6: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
};

/** Rotation taking unit vector u onto unit vector v. */
function rotateOnto(u, v) {
  const c = dot(u, v);
  if (c > 1 - 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  if (c < -1 + 1e-12) { const p = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; return rotationMatrix(unit(cross(u, p)), Math.PI); }
  return rotationMatrix(unit(cross(u, v)), Math.acos(c));
}

/** Directions to add so that `existing` (unit vectors) become an ideal shape of `target` bonds. */
export function completeShape(existing, target) {
  const shape = IDEAL[target];
  if (!shape || existing.length >= target) return [];
  const ex = existing.map(unit);
  if (!ex.length) return shape.map(v => [...v]);
  let best = null;
  for (let a = 0; a < shape.length; a++) {
    const R1 = rotateOnto(unit(shape[a]), ex[0]);
    const s1 = shape.map(v => mulMV(R1, v));
    const spins = ex.length > 1 ? s1.map((_, b) => b).filter(b => b !== a) : [null];
    for (const b of spins) {
      let S = s1;
      if (b !== null) {
        // spin about ex[0] so that vertex b lines up with ex[1] as well as it can
        const proj = w => unit(sub(w, scale(ex[0], dot(w, ex[0]))));
        const pb = proj(s1[b]), pe = proj(ex[1]);
        if (norm(pb) < 1e-9 || norm(pe) < 1e-9) continue;
        const ang = Math.atan2(dot(cross(pb, pe), ex[0]), dot(pb, pe));
        const R2 = rotationMatrix(ex[0], ang);
        S = s1.map(v => mulMV(R2, v));
      }
      const used = new Set(); let err = 0;
      for (const e of ex) {
        let bi = -1, bd = Infinity;
        S.forEach((v, k) => { if (used.has(k)) return; const d = norm(sub(v, e)); if (d < bd) { bd = d; bi = k; } });
        used.add(bi); err += bd;
      }
      if (!best || err < best.err) best = { err, S, used };
    }
  }
  return best.S.filter((_, k) => !best.used.has(k));
}

/**
 * Dangling bonds of each atom: [{ i, dirs: [unit vectors], lengths: [bulk bond lengths], partners: [element of the missing neighbour] }].
 * `only`: restrict to these atom indices.
 */
export function danglingBonds(model, { only = null, tol = 0.45 } = {}) {
  const lists = neighbourLists(model);
  const out = [];
  const consider = only ? new Set(only) : null;
  if (model.reference && model.atoms.some(a => Number.isInteger(a.site))) {
    const refVec = referenceVectors(model.reference), refEl = model.reference.atoms.map(a => a.el);
    const refLists = neighbourLists({ ...model.reference, pbc: [true, true, true], hiddenBonds: [], bonds: null });
    model.atoms.forEach((a, i) => {
      if (consider && !consider.has(i)) return;
      if (!Number.isInteger(a.site) || !refVec[a.site]) return;
      const have = lists[i].map(nb => nb.v);
      const miss = [];
      refVec[a.site].forEach((v, k) => { if (!have.some(w => norm(sub(w, v)) < tol)) miss.push({ v, el: refEl[refLists[a.site][k].j] }); });
      if (miss.length) out.push({ i, dirs: miss.map(m => unit(m.v)), lengths: miss.map(m => norm(m.v)), partners: miss.map(m => m.el), bulkCN: refVec[a.site].length });
    });
    return out;
  }
  // no reference: complete the ideal shape of the element's highest coordination
  const cnMax = {};
  model.atoms.forEach((a, i) => { cnMax[a.el] = Math.max(cnMax[a.el] || 0, lists[i].length); });
  model.atoms.forEach((a, i) => {
    if (consider && !consider.has(i)) return;
    const target = Math.min(cnMax[a.el], 6), have = lists[i].map(nb => nb.v);
    if (have.length >= target || target < 1) return;
    const dirs = completeShape(have, target);
    if (dirs.length) out.push({ i, dirs, lengths: dirs.map(() => null), partners: dirs.map(() => null), bulkCN: target, guessed: true });
  });
  return out;
}

/** Which atoms are on the bottom / top surface (along the cell's c axis, or z for molecules). */
function sideFilter(model, side) {
  if (side === 'all' || !side) return null;
  const n = model.mat ? axisNormal(model.mat, 2) : [0, 0, 1];
  const h = model.atoms.map(a => dot(pos(a), n)), lo = Math.min(...h), hi = Math.max(...h), mid = (lo + hi) / 2;
  return model.atoms.map((_, i) => i).filter(i => (side === 'bottom' ? h[i] < mid : h[i] >= mid));
}

/**
 * Add passivating atoms on dangling bonds.
 * options: side ('all' | 'bottom' | 'top'), only (indices), mode ('H' | 'pseudoH' | 'water'),
 *          removeCrowded (drop atoms that would need ≥ maxH hydrogens first, repeated), maxH (default 3).
 * Returns { model, added, perAtom: { 'SiH': n, 'SiH2': n … }, clashes: [[i, j, d]], charges, notes }.
 */
export function passivate(model, { side = 'all', only = null, mode = 'H', removeCrowded = false, maxH = 3 } = {}) {
  let m = cloneModel(model);
  const notes = [];
  if (removeCrowded) {
    for (let pass = 0; pass < 10; pass++) {
      const db = danglingBonds(m, { only: only || sideFilter(m, side) });
      const crowded = db.filter(d => d.dirs.length >= maxH).map(d => d.i);
      if (!crowded.length) break;
      const del = new Set(crowded);
      const keep = m.atoms.map((_, i) => i).filter(i => !del.has(i));
      m.atoms = keep.map(i => m.atoms[i]); m.hiddenBonds = [];
      notes.push(`Removed ${crowded.length} atom(s) that would have needed ${maxH} or more passivating atoms.`);
      if (only) only = null;   // indices changed
    }
  }
  const db = danglingBonds(m, { only: only || sideFilter(m, side) });
  const added = [], perAtom = {}, charges = {};
  const ANION = new Set(['O', 'S', 'Se', 'Te', 'N', 'F', 'Cl', 'Br', 'I']);
  const cation = el => !ANION.has(el) && el !== 'H';
  for (const d of db) {
    const a = m.atoms[d.i], p = pos(a);
    const key = `${a.el}H${d.dirs.length > 1 ? d.dirs.length : ''}`;
    perAtom[key] = (perAtom[key] || 0) + 1;
    d.dirs.forEach((u, k) => {
      if (mode === 'water' && cation(a.el) && a.el !== 'H') {
        const lenMO = d.partners[k] === 'O' && d.lengths[k] ? d.lengths[k] : covalentRadius(a.el) + covalentRadius('O');
        const o = add(p, scale(u, lenMO)), h = add(o, scale(u, 0.97));
        added.push(m.atoms.length); m.atoms.push({ el: 'O', label: 'O', x: o[0], y: o[1], z: o[2], passivant: true });
        added.push(m.atoms.length); m.atoms.push({ el: 'H', label: 'H', x: h[0], y: h[1], z: h[2], passivant: true });
        return;
      }
      let label = 'H';
      if (mode === 'pseudoH') {
        const zv = VALENCE[a.el], q = zv ? 2 - zv / d.bulkCN : 1;
        if (Math.abs(q - 1) > 1e-6) { label = `H${String(Math.round(q * 100) / 100).replace('.', 'p')}`; charges[label] = q; }
      }
      const h = add(p, scale(u, xhLength(a.el)));
      added.push(m.atoms.length);
      m.atoms.push({ el: 'H', label, x: h[0], y: h[1], z: h[2], passivant: true, ...(label !== 'H' ? { pseudoCharge: charges[label] } : {}) });
    });
  }
  if (Object.keys(charges).length) { m.speciesLabels = true; notes.push(`Pseudo-hydrogens: ${Object.entries(charges).map(([l, q]) => `${l} has nuclear charge ${q}`).join(', ')}. They need pseudopotentials made for that charge.`); }
  if (db.some(d => d.guessed)) notes.push('No bulk reference: directions completed from the ideal shape of each element’s highest coordination. Check them, or build the structure with the slab / cluster tools.');
  // H that came too close to each other (crowded corners)
  const clashes = [];
  for (let a = 0; a < added.length; a++) for (let b = a + 1; b < added.length; b++) {
    const i = added[a], j = added[b];
    if (m.atoms[i].el !== 'H' || m.atoms[j].el !== 'H') continue;
    const dd = norm(sub(pos(m.atoms[i]), pos(m.atoms[j])));
    if (dd < 1.4) clashes.push([i, j, dd]);
  }
  if (clashes.length) notes.push(`${clashes.length} pair(s) of added H are closer than 1.4 Å (crowded corners). “Remove atoms needing ${maxH}+ H” usually fixes this.`);
  return { model: m, added, perAtom, clashes, charges, notes, dangling: db.reduce((s, d) => s + d.dirs.length, 0) };
}

// ═════════════════════════════════════════════════════════════════════════════
//  Clusters, nanoparticles and flakes
// ═════════════════════════════════════════════════════════════════════════════

/** Unit normals of the planes of a family {hkl} under the crystal's point group (Cartesian rotations). */
export function familyNormals(bulk, hkl, rotations = null) {
  const B = inv3(bulk.mat);   // rows: reciprocal vectors
  const n0 = unit([0, 1, 2].map(t => hkl[0] * B[0][t] + hkl[1] * B[1][t] + hkl[2] * B[2][t]));
  if (!rotations?.length) return [n0];
  const A = bulk.mat, Ai = inv3(A);
  const out = [];
  rotations.forEach(R => {
    const Rc = [0, 1, 2].map(i => [0, 1, 2].map(j => [0, 1, 2].reduce((s, k) => s + A[i][k] * [0, 1, 2].reduce((s2, l) => s2 + R[k][l] * Ai[l][j], 0), 0)));
    const n = unit(mulMV(Rc, n0));
    if (!out.some(m => norm(sub(m, n)) < 1e-6)) out.push(n);
  });
  return out;
}

/**
 * Cut a finite piece out of a crystal.
 * shape: { type: 'sphere', radius }
 *      | { type: 'planes', planes: [{ normal, distance }] }         (polyhedron: every plane r·n ≤ distance)
 *      | { type: 'flake', polygon: 'hexagon'|'triangle'|'square'|'circle', radius, rotation (deg) }   (in the a–b plane, all heights)
 *      | { type: 'atoms', indices }                                   (keep these atoms of the crystal)
 * centre: { atom: index } | { frac: [x, y, z] } — the centre of the shape (default: the centroid of the cell).
 * minNeighbours: atoms with fewer bonds than this are removed, repeatedly (1 = drop isolated atoms).
 * Returns a molecule-like model (no cell) whose atoms remember their bulk `site`, with `reference` = the bulk.
 */
export function carveCluster(bulk, shape, { centre = null, minNeighbours = 1, vacuum = null } = {}) {
  if (!bulk.mat) throw new Error('Cut clusters from a crystal (a structure with a cell).');
  const rows = rowsOf(bulk.mat);
  let c;
  if (centre?.atom !== undefined) c = pos(bulk.atoms[centre.atom]);
  else if (centre?.frac) c = mulMV(bulk.mat, centre.frac);
  else c = mulMV(bulk.mat, [0.5, 0.5, 0.5]);
  const flake = shape.type === 'flake';
  let R;
  if (shape.type === 'sphere') R = shape.radius;
  else if (shape.type === 'planes') R = Math.max(...shape.planes.map(p => p.distance)) * 1.8;
  else if (flake) R = shape.radius * 1.2;
  else R = 0;
  let inside;
  const nz = axisNormal(bulk.mat, 2);
  if (shape.type === 'sphere') inside = p => norm(sub(p, c)) <= shape.radius + 1e-6;
  else if (shape.type === 'planes') inside = p => shape.planes.every(pl => dot(sub(p, c), pl.normal) <= pl.distance + 1e-6);
  else if (flake) {
    const e1 = unit(rows[0]), e2 = cross(nz, e1), rot = (shape.rotation || 0) * Math.PI / 180;
    const sides = { hexagon: 6, triangle: 3, square: 4 }[shape.polygon];
    inside = p => {
      const d = sub(p, c), x = dot(d, e1), y = dot(d, e2);
      if (shape.polygon === 'circle' || !sides) return Math.hypot(x, y) <= shape.radius + 1e-6;
      const apothem = shape.radius * Math.cos(Math.PI / sides);
      for (let k = 0; k < sides; k++) { const t = rot + (2 * Math.PI * k) / sides; if (x * Math.cos(t) + y * Math.sin(t) > apothem + 1e-6) return false; }
      return true;
    };
  }
  let atoms;
  if (shape.type === 'atoms') {
    atoms = shape.indices.map(i => ({ ...bulk.atoms[i], site: i, move: undefined }));
  } else {
    const h = heights(bulk.mat);
    const reps = h.map((x, k) => (flake && k === 2 ? 0 : Math.ceil(R / x) + 1));
    const inv = inv3(bulk.mat), fc = mulMV(inv, c).map(Math.floor);
    atoms = [];
    bulk.atoms.forEach((a, site) => {
      const f = mulMV(inv, pos(a)).map(x => x - Math.floor(x + 1e-9));
      for (let i = -reps[0]; i <= reps[0]; i++) for (let j = -reps[1]; j <= reps[1]; j++) for (let k = -reps[2]; k <= reps[2]; k++) {
        const p = mulMV(bulk.mat, [f[0] + i + fc[0], f[1] + j + fc[1], f[2] + k + (flake ? 0 : fc[2])]);
        if (inside(p)) atoms.push({ el: a.el, label: a.label || a.el, x: p[0], y: p[1], z: p[2], site });
      }
    });
  }
  let m = { title: `${bulk.title || 'cluster'}_cluster`, mat: null, pbc: [false, false, false], atoms, hiddenBonds: [], bonds: null, notes: [], source: 'builder', reference: { mat: bulk.mat.map(r => [...r]), atoms: bulk.atoms.map(a => ({ el: a.el, x: a.x, y: a.y, z: a.z })) } };
  if (flake && bulk.pbc && vacuum === null) { /* a flake keeps its layer: no extra handling */ }
  // trim under-coordinated atoms
  let removed = 0;
  for (let pass = 0; pass < 50 && minNeighbours > 0; pass++) {
    const lists = neighbourLists(m);
    const bad = new Set(m.atoms.map((_, i) => i).filter(i => lists[i].length < minNeighbours));
    if (!bad.size) break;
    removed += bad.size;
    m = { ...m, atoms: m.atoms.filter((_, i) => !bad.has(i)) };
  }
  if (removed) m.notes = [`Removed ${removed} atom(s) with fewer than ${minNeighbours} neighbour(s).`];
  if (!m.atoms.length) throw new Error('Nothing is left inside this shape; make it bigger.');
  if (vacuum !== null) m = { ...boxAround(m, vacuum), reference: m.reference };
  m.title = `${bulk.title || 'cluster'}_${formula(m.atoms)}`;
  return m;
}

/** Wulff construction: plane distances proportional to surface energies (Wulff 1901). planes: [{ hkl, gamma }], size: distance of the lowest-energy plane (Å). */
export function wulffPlanes(bulk, planes, size, rotations) {
  const gmin = Math.min(...planes.map(p => p.gamma));
  if (!(gmin > 0)) throw new Error('Surface energies must be positive.');
  return planes.flatMap(p => familyNormals(bulk, p.hkl, rotations).map(normal => ({ normal, distance: size * p.gamma / gmin, hkl: p.hkl })));
}

/** Count of atoms in shells around a centre (for the help text and the tests). */
export function shellCounts(bulk, centreAtom, rmax) {
  const m = carveCluster(bulk, { type: 'sphere', radius: rmax }, { centre: { atom: centreAtom }, minNeighbours: 0 });
  const c = pos(bulk.atoms[centreAtom]), r = m.atoms.map(a => norm(sub(pos(a), c))).sort((a, b) => a - b);
  const shells = [];
  r.forEach(x => { const s = shells[shells.length - 1]; if (s && x - s.r < 0.05) s.n++; else shells.push({ r: x, n: 1 }); });
  return shells;
}

export { matOf };
