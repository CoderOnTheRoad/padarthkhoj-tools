// ─────────────────────────────────────────────────────────────────────────────
// Structure Builder — core geometry and editing.
//
// The builder works on the site-wide structure model (see structureFormats.js):
//   model = { title, mat (3×3 column matrix, Å, columns = a, b, c) | null, pbc, atoms: [{ el, x, y, z, move?, label? }], ... }
// plus two builder fields that survive undo and project files:
//   hiddenBonds: ['i-j-p,q,r', …]   bonds the user hid (display only)
//   bonds:       [{ i, j, order }]   explicit bonds of a molecule being built (null for crystals)
// Every function returns a new model (inputs are never changed), so undo can keep snapshots.
// ─────────────────────────────────────────────────────────────────────────────

import { ELEMENTS } from '../../data/elements.js';

// ─── vectors ────────────────────────────────────────────────────────────────
export const add = (u, v) => [u[0] + v[0], u[1] + v[1], u[2] + v[2]];
export const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
export const scale = (u, s) => [u[0] * s, u[1] * s, u[2] * s];
export const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
export const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
export const norm = u => Math.hypot(u[0], u[1], u[2]);
export const unit = u => { const n = norm(u); return n > 1e-12 ? scale(u, 1 / n) : [0, 0, 0]; };
export const pos = a => [a.x, a.y, a.z];
export const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
export function inv3(m) {
  const d = det3(m);
  if (Math.abs(d) < 1e-12) throw new Error('The cell has zero volume.');
  const [[a, b, c], [e, f, g], [h, i, j]] = m;
  return [[(f * j - g * i) / d, (c * i - b * j) / d, (b * g - c * f) / d], [(g * h - e * j) / d, (a * j - c * h) / d, (c * e - a * g) / d], [(e * i - f * h) / d, (b * h - a * i) / d, (a * f - b * e) / d]];
}
export const mulMV = (m, v) => [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
export const mulMM = (a, b) => [0, 1, 2].map(i => [0, 1, 2].map(j => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j]));
export const transpose = m => [0, 1, 2].map(i => [m[0][i], m[1][i], m[2][i]]);
/** Lattice vectors as rows [a, b, c] from a column matrix, and back. */
export const rowsOf = mat => transpose(mat);
export const matOf = rows => transpose(rows);
export const toFrac = (mat, p) => mulMV(inv3(mat), p);
export const toCart = (mat, f) => mulMV(mat, f);

/** Rotation matrix (rows act on column vectors) about a unit axis by an angle in radians. */
export function rotationMatrix(axis, angle) {
  const [x, y, z] = unit(axis), c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
}

export const covalentRadius = el => ELEMENTS[el]?.r ?? 1.0;
export const BOND_SCALE = 1.15;   // bond when d ≤ 1.15 × (r1 + r2), as in the other viewers

// ─── models ─────────────────────────────────────────────────────────────────
export function cloneModel(model) {
  return {
    ...model,
    mat: model.mat ? model.mat.map(r => [...r]) : null,
    pbc: [...(model.pbc || [false, false, false])],
    atoms: model.atoms.map(a => ({ ...a, move: a.move ? [...a.move] : undefined })),
    hiddenBonds: [...(model.hiddenBonds || [])],
    bonds: model.bonds ? model.bonds.map(b => ({ ...b })) : null,
    notes: [...(model.notes || [])],
    sources: [...(model.sources || [])],
  };
}

/** Sources of both models, each once (same URL or label). */
export function mergeSources(a = [], b = []) {
  const out = [...a];
  b.forEach(s => { if (!out.some(t => (t.url && t.url === s.url) || (!t.url && t.label === s.label))) out.push(s); });
  return out;
}

export function newModel({ title = 'structure', mat = null, atoms = [] } = {}) {
  return { title, mat, pbc: mat ? [true, true, true] : [false, false, false], atoms, hiddenBonds: [], bonds: null, notes: [], source: 'builder' };
}

/** Perpendicular height of the cell along each axis: volume / |other two crossed|. */
export function heights(mat) {
  const [a, b, c] = rowsOf(mat), v = Math.abs(det3(mat));
  return [v / norm(cross(b, c)), v / norm(cross(a, c)), v / norm(cross(a, b))];
}

/** Unit normal of the plane spanned by the two other axes (pointing to the same side as axis k). */
export function axisNormal(mat, k) {
  const r = rowsOf(mat), [i, j] = [0, 1, 2].filter(t => t !== k);
  const n = unit(cross(r[i], r[j]));
  return dot(n, r[k]) < 0 ? scale(n, -1) : n;
}

export function formula(atoms) {
  const n = {};
  atoms.forEach(a => { n[a.el] = (n[a.el] || 0) + 1; });
  const els = Object.keys(n).sort((x, y) => (x === 'C' ? -1 : y === 'C' ? 1 : x === 'H' ? -1 : y === 'H' ? 1 : x.localeCompare(y)));
  return els.map(e => `${e}${n[e] > 1 ? n[e] : ''}`).join('');
}

/** Fractional coordinates moved into [0, 1). */
export function wrapAtoms(model) {
  if (!model.mat) return cloneModel(model);
  const m = cloneModel(model), inv = inv3(m.mat);
  m.atoms = m.atoms.map(a => {
    const f = mulMV(inv, pos(a)).map((x, k) => (m.pbc[k] === false ? x : x - Math.floor(x + 1e-9)));
    const [x, y, z] = mulMV(m.mat, f);
    return { ...a, x, y, z };
  });
  return m;
}

// ─── supercells, vacuum, boxes ──────────────────────────────────────────────

/** Supercell from a whole-number matrix M (rows): new a_i = Σ_j M_ij a_j. Atoms are repeated |det M| times. */
export function supercell(model, M) {
  if (!model.mat) throw new Error('A supercell needs a unit cell.');
  const d = Math.round(det3(M));
  if (!M.every(r => r.every(Number.isInteger))) throw new Error('The supercell matrix must contain whole numbers.');
  if (d === 0) throw new Error('The supercell matrix has determinant 0 (the new vectors are not independent).');
  const rows = rowsOf(model.mat);
  const newRows = M.map(r => [0, 1, 2].map(k => r[0] * rows[0][k] + r[1] * rows[1][k] + r[2] * rows[2][k]));
  let newMat = matOf(newRows);
  if (det3(newMat) < 0) throw new Error('The supercell matrix is left-handed (negative determinant); swap two rows.');
  // Integer translations covering the new cell: corners of the unit cube mapped by M
  const lo = [0, 0, 0], hi = [0, 0, 0];
  for (let s = 0; s < 8; s++) {
    const c = [0, 1, 2].map(k => ((s >> 0) & 1) * M[0][k] + ((s >> 1) & 1) * M[1][k] + ((s >> 2) & 1) * M[2][k]);
    c.forEach((x, k) => { lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); });
  }
  const inv = inv3(newMat), oldInv = inv3(model.mat), tol = 1e-6, atoms = [];
  const src = model.atoms.map(a => ({ a, f: mulMV(oldInv, pos(a)).map(x => x - Math.floor(x + tol)) }));
  for (let i = lo[0] - 1; i <= hi[0]; i++) for (let j = lo[1] - 1; j <= hi[1]; j++) for (let k = lo[2] - 1; k <= hi[2]; k++) {
    for (const { a, f } of src) {
      const cart = mulMV(model.mat, [f[0] + i, f[1] + j, f[2] + k]);
      const g = mulMV(inv, cart);
      if (g.every(x => x > -tol && x < 1 - tol)) atoms.push({ ...a, move: a.move ? [...a.move] : undefined, x: cart[0], y: cart[1], z: cart[2] });
    }
  }
  const expected = model.atoms.length * Math.abs(d);
  if (atoms.length !== expected) throw new Error(`Supercell gave ${atoms.length} atoms instead of ${expected}; the cell may contain overlapping atoms.`);
  newMat = newMat.map(r => r.map(x => (Math.abs(x) < 1e-12 ? 0 : x)));
  return { ...cloneModel(model), mat: newMat, atoms, hiddenBonds: [], bonds: null, title: `${model.title || 'structure'}_${M.map(r => r.join('')).join('_')}` };
}

/** Common surface supercells as matrices. */
export const SUPERCELL_PRESETS = [
  { id: '2x2', label: '2×2×1', M: [[2, 0, 0], [0, 2, 0], [0, 0, 1]] },
  { id: '3x3', label: '3×3×1', M: [[3, 0, 0], [0, 3, 0], [0, 0, 1]] },
  { id: '4x4', label: '4×4×1', M: [[4, 0, 0], [0, 4, 0], [0, 0, 1]] },
  { id: '2x2x2', label: '2×2×2', M: [[2, 0, 0], [0, 2, 0], [0, 0, 2]] },
  { id: 'r3', label: '√3×√3 R30° (hexagonal)', M: [[2, 1, 0], [-1, 1, 0], [0, 0, 1]], hex: true },
  { id: 'r2', label: '√2×√2 R45° (square)', M: [[1, 1, 0], [-1, 1, 0], [0, 0, 1]], square: true },
  { id: 'c2x2', label: 'c(2×2) = √2×√2 R45° (square)', M: [[1, 1, 0], [-1, 1, 0], [0, 0, 1]], square: true },
  { id: 'r7', label: '√7×√7 R19.1° (hexagonal)', M: [[3, 1, 0], [-1, 2, 0], [0, 0, 1]], hex: true },
];

/** Positions along axis k (fractions) made contiguous: the largest empty gap is put at the cell edge. Returns { model, lo, hi } (fractions). */
export function unwrapAlong(model, k) {
  const m = wrapAtoms({ ...model, pbc: [true, true, true] }), inv = inv3(m.mat);
  m.pbc = [...(model.pbc || [true, true, true])];
  const f = m.atoms.map(a => mulMV(inv, pos(a)));
  const s = f.map(x => x[k]).sort((x, y) => x - y);
  if (!s.length) return { model: m, lo: 0, hi: 0 };
  let gap = s[0] + 1 - s[s.length - 1], cut = s[0];        // gap across the boundary
  for (let i = 1; i < s.length; i++) if (s[i] - s[i - 1] > gap) { gap = s[i] - s[i - 1]; cut = s[i]; }
  m.atoms = m.atoms.map((a, i) => {
    const g = [...f[i]];
    if (g[k] < cut - 1e-9) g[k] += 1;
    g[k] -= cut;
    const [x, y, z] = mulMV(m.mat, g);
    return { ...a, x, y, z };
  });
  return { model: m, lo: 0, hi: 1 - gap };
}

/** Thickness of the atoms (Å, perpendicular to the a–b plane for k = 2) and the empty gap left in the cell. */
export function vacuumInfo(model, k = 2) {
  if (!model.mat || !model.atoms.length) return { thickness: 0, vacuum: 0, height: 0 };
  const { lo, hi } = unwrapAlong(model, k), h = heights(model.mat)[k];
  return { thickness: (hi - lo) * h, vacuum: (1 - (hi - lo)) * h, height: h };
}

/**
 * Set the empty gap along axis k to `vacuum` Å, measured perpendicular to the other two axes (so tilted cells get the
 * right gap). The axis keeps its direction; atoms keep their positions relative to each other. `centre` puts the atoms
 * in the middle of the cell; otherwise they start at the bottom.
 */
export function setVacuum(model, vacuum, { axis = 2, centre = true } = {}) {
  if (!model.mat) throw new Error('Put the molecule in a box first.');
  if (!(vacuum >= 0)) throw new Error('Vacuum must be zero or positive.');
  const { model: m, lo, hi } = unwrapAlong(model, axis);
  const h = heights(m.mat)[axis], thick = (hi - lo) * h;
  const newH = thick + vacuum;
  if (newH < 0.5) throw new Error('The cell would be too thin.');
  const rows = rowsOf(m.mat), factor = newH / h;
  const oldRows = rows.map(r => [...r]);
  rows[axis] = scale(rows[axis], factor);
  const newMat = matOf(rows), n = axisNormal(m.mat, axis);
  // shift so the lowest atom sits at (centre ? vacuum/2 : 0) above the cell's bottom plane
  const heightOf = p => dot(p, n);
  const minH = Math.min(...m.atoms.map(a => heightOf(pos(a))));
  const want = centre ? vacuum / 2 : 0;
  const shift = scale(unit(oldRows[axis]), (want - minH) / dot(unit(oldRows[axis]), n));
  const out = cloneModel(m);
  out.mat = newMat;
  out.atoms = m.atoms.map(a => { const [x, y, z] = add(pos(a), shift); return { ...a, x, y, z }; });
  out.pbc = [...(m.pbc || [true, true, true])];
  out.pbc[axis] = vacuum < 3;   // with a real gap the structure is a slab (one k-point and no bonds across the gap)
  return out;
}

/** Empty cell from lengths (Å) and angles (degrees); a along x, b in the xy plane. */
export function emptyBox({ a = 15, b = 15, c = 15, alpha = 90, beta = 90, gamma = 90, title = 'box' } = {}) {
  const r = Math.PI / 180, ca = Math.cos(alpha * r), cb = Math.cos(beta * r), cg = Math.cos(gamma * r), sg = Math.sin(gamma * r);
  const cx = c * cb, cy = c * (ca - cb * cg) / sg, cz2 = c * c - cx * cx - cy * cy;
  if (!(cz2 > 1e-6)) throw new Error('These angles do not make a valid cell.');
  return newModel({ title, mat: matOf([[a, 0, 0], [b * cg, b * sg, 0], [cx, cy, Math.sqrt(cz2)]]) });
}

/** Molecule (no cell) put in a box with `vacuum` Å on every side. */
export function boxAround(model, vacuum = 7.5) {
  const lo = [0, 1, 2].map(k => Math.min(...model.atoms.map(a => pos(a)[k])));
  const hi = [0, 1, 2].map(k => Math.max(...model.atoms.map(a => pos(a)[k])));
  const size = [0, 1, 2].map(k => Math.max(hi[k] - lo[k] + 2 * vacuum, 1));
  const m = cloneModel(model);
  m.mat = [[size[0], 0, 0], [0, size[1], 0], [0, 0, size[2]]];
  m.pbc = [true, true, true];
  m.atoms = m.atoms.map(a => ({ ...a, x: a.x - lo[0] + vacuum, y: a.y - lo[1] + vacuum, z: a.z - lo[2] + vacuum }));
  m.boxed = vacuum;
  return m;
}

/** Remove the cell (periodicity) and keep Cartesian positions. */
export const removeCell = model => ({ ...cloneModel(model), mat: null, pbc: [false, false, false] });

// ─── neighbours and bonds ───────────────────────────────────────────────────

/**
 * All pairs closer than `cutoff(i, j)` (function or number), with periodic images.
 * Returns [{ i, j, img: [p, q, r], d, v (vector i → image of j) }], each pair once (i < j, or i = j with img > 0).
 */
export function neighbourPairs(model, cutoff, { maxCut = null } = {}) {
  const atoms = model.atoms, n = atoms.length;
  const cut = typeof cutoff === 'function' ? cutoff : () => cutoff;
  const els = [...new Set(atoms.map(a => a.el))];
  const rc = maxCut ?? (typeof cutoff === 'number' ? cutoff : Math.max(0.1, ...els.flatMap(e1 => els.map(e2 => cut({ el: e1 }, { el: e2 })))));
  const out = [];
  if (!n) return out;
  // periodic images within rc
  const imgs = [];
  if (model.mat) {
    const h = heights(model.mat), reps = h.map((x, k) => (model.pbc?.[k] === false ? 0 : Math.ceil(rc / x)));
    for (let p = -reps[0]; p <= reps[0]; p++) for (let q = -reps[1]; q <= reps[1]; q++) for (let r = -reps[2]; r <= reps[2]; r++) imgs.push([p, q, r]);
  } else imgs.push([0, 0, 0]);
  const rows = model.mat ? rowsOf(model.mat) : null;
  const shiftOf = img => (rows ? [0, 1, 2].map(k => img[0] * rows[0][k] + img[1] * rows[1][k] + img[2] * rows[2][k]) : [0, 0, 0]);
  // cell list over all image copies
  const P = atoms.map(pos);
  const bins = new Map(), key = (x, y, z) => `${x},${y},${z}`, b = c => Math.floor(c / rc);
  imgs.forEach(img => {
    const s = shiftOf(img);
    P.forEach((p, j) => {
      const q = add(p, s), k = key(b(q[0]), b(q[1]), b(q[2]));
      let list = bins.get(k); if (!list) bins.set(k, list = []);
      list.push([j, img, q]);
    });
  });
  const positive = img => img[0] > 0 || (img[0] === 0 && (img[1] > 0 || (img[1] === 0 && img[2] > 0)));
  P.forEach((p, i) => {
    const bx = b(p[0]), by = b(p[1]), bz = b(p[2]);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = bins.get(key(bx + dx, by + dy, bz + dz));
      if (!list) continue;
      for (const [j, img, q] of list) {
        if (j < i || (j === i && !positive(img))) continue;
        const v = sub(q, p), d = norm(v);
        if (d < 1e-6) continue;
        if (d <= cut(atoms[i], atoms[j])) out.push({ i, j, img, d, v });
      }
    }
  });
  return out;
}

export const bondKey = (i, j, img) => (i < j || (i === j) ? `${i}-${j}-${img.join(',')}` : `${j}-${i}-${img.map(x => -x).join(',')}`);

/** Bonds by covalent radii (or the explicit bonds of a molecule being built), minus the hidden ones. */
export function findBonds(model, { scaleFactor = BOND_SCALE, includeHidden = false } = {}) {
  let bonds;
  if (model.bonds && !model.mat) {
    bonds = model.bonds.map(b => { const v = sub(pos(model.atoms[b.j]), pos(model.atoms[b.i])); return { i: b.i, j: b.j, img: [0, 0, 0], d: norm(v), v, order: b.order || 1 }; });
  } else {
    bonds = neighbourPairs(model, (a, b) => (covalentRadius(a.el) + covalentRadius(b.el)) * scaleFactor).filter(b => b.d > 0.4).map(b => ({ ...b, order: 1 }));
  }
  const hidden = new Set(model.hiddenBonds || []);
  return includeHidden ? bonds.map(b => ({ ...b, hidden: hidden.has(bondKey(b.i, b.j, b.img)) })) : bonds.filter(b => !hidden.has(bondKey(b.i, b.j, b.img)));
}

/** Neighbour list per atom: [[{ j, img, v, d }]] (both directions). */
export function neighbourLists(model, opts) {
  const lists = model.atoms.map(() => []);
  findBonds(model, { ...opts, includeHidden: true }).forEach(b => {
    lists[b.i].push({ j: b.j, img: b.img, v: b.v, d: b.d });
    lists[b.j].push({ j: b.i, img: b.img.map(x => -x), v: scale(b.v, -1), d: b.d });
  });
  return lists;
}

// ─── editing ────────────────────────────────────────────────────────────────

function remapAfterDelete(model, keep) {
  const map = new Map(); keep.forEach((old, k) => map.set(old, k));
  const hidden = (model.hiddenBonds || []).map(k => k.split('-')).filter(([i, j]) => map.has(+i) && map.has(+j)).map(([i, j, img]) => `${map.get(+i)}-${map.get(+j)}-${img}`);
  const bonds = model.bonds ? model.bonds.filter(b => map.has(b.i) && map.has(b.j)).map(b => ({ ...b, i: map.get(b.i), j: map.get(b.j) })) : null;
  return { hidden, bonds };
}

export function deleteAtoms(model, indices) {
  const del = new Set(indices);
  const keep = model.atoms.map((_, i) => i).filter(i => !del.has(i));
  const m = cloneModel(model);
  const { hidden, bonds } = remapAfterDelete(model, keep);
  m.atoms = keep.map(i => ({ ...model.atoms[i] }));
  m.hiddenBonds = hidden; m.bonds = bonds;
  return m;
}

/** Atoms (and the bonds among them) as a clipboard: { atoms, bonds, centre }. Periodic molecules are made whole first. */
export function copyAtoms(model, indices) {
  const set = [...new Set(indices)].sort((a, b) => a - b);
  if (!set.length) return null;
  let P = set.map(i => pos(model.atoms[i]));
  if (model.mat) {   // make the copied group whole across the cell edge: walk along bonds and use the nearest image
    const lists = neighbourLists(model), idx = new Map(set.map((i, k) => [i, k])), placed = new Array(set.length).fill(false);
    set.forEach((s, k0) => {
      if (placed[k0]) return;
      placed[k0] = true;
      const queue = [s];
      while (queue.length) {
        const i = queue.shift(), ki = idx.get(i);
        for (const nb of lists[i]) {
          const kj = idx.get(nb.j);
          if (kj === undefined || placed[kj]) continue;
          P[kj] = add(P[ki], nb.v); placed[kj] = true; queue.push(nb.j);
        }
      }
    });
  }
  const atoms = set.map((i, k) => ({ ...model.atoms[i], move: model.atoms[i].move ? [...model.atoms[i].move] : undefined, x: P[k][0], y: P[k][1], z: P[k][2] }));
  const bonds = model.bonds ? model.bonds.filter(b => set.includes(b.i) && set.includes(b.j)).map(b => ({ i: set.indexOf(b.i), j: set.indexOf(b.j), order: b.order })) : null;
  const centre = scale(atoms.reduce((s, a) => add(s, pos(a)), [0, 0, 0]), 1 / atoms.length);
  return { atoms, bonds, centre, sources: [...(model.sources || [])] };
}

/**
 * Paste clipboard atoms. `at` = where the clipboard centre goes (Cartesian), default: where it was.
 * Atoms landing within `mergeTol` Å of an existing atom of the same element are dropped (reported in .merged).
 * Returns { model, added: [indices], merged, clashes: [[i, j, d]] }.
 */
export function pasteAtoms(model, clip, { at = null, mergeTol = 0.3 } = {}) {
  if (!clip?.atoms?.length) throw new Error('The clipboard is empty.');
  const shift = at ? sub(at, clip.centre) : [0, 0, 0];
  const m = cloneModel(model), start = m.atoms.length, added = [], indexMap = new Map();
  m.sources = mergeSources(m.sources, clip.sources);
  let merged = 0;
  clip.atoms.forEach((a, k) => {
    const p = add(pos(a), shift);
    const same = m.atoms.findIndex((b, i) => i < start && b.el === a.el && periodicDistance(model, p, pos(b)) < mergeTol);
    if (same >= 0) { merged++; indexMap.set(k, same); return; }
    indexMap.set(k, m.atoms.length);
    added.push(m.atoms.length);
    m.atoms.push({ ...a, move: a.move ? [...a.move] : undefined, x: p[0], y: p[1], z: p[2] });
  });
  if (clip.bonds && !m.mat) {
    m.bonds = m.bonds || [];
    clip.bonds.forEach(b => { const i = indexMap.get(b.i), j = indexMap.get(b.j); if (i !== j) m.bonds.push({ i, j, order: b.order || 1 }); });
  }
  return { model: m, added, merged, clashes: clashes(m, added) };
}

/** Shortest distance between two points with the cell's periodicity. */
export function periodicDistance(model, p, q) {
  const d = sub(q, p);
  if (!model.mat) return norm(d);
  const inv = inv3(model.mat), f = mulMV(inv, d).map((x, k) => (model.pbc?.[k] === false ? x : x - Math.round(x)));
  let best = Infinity;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const g = [f[0] + (model.pbc?.[0] === false ? 0 : i), f[1] + (model.pbc?.[1] === false ? 0 : j), f[2] + (model.pbc?.[2] === false ? 0 : k)];
    best = Math.min(best, norm(mulMV(model.mat, g)));
  }
  return best;
}

/** Pairs involving `indices` that are closer than `factor` × (sum of covalent radii): too close to be real. */
export function clashes(model, indices = null, factor = 0.6) {
  const only = indices ? new Set(indices) : null;
  return neighbourPairs(model, (a, b) => (covalentRadius(a.el) + covalentRadius(b.el)) * factor)
    .filter(p => !only || only.has(p.i) || only.has(p.j)).map(p => [p.i, p.j, p.d]);
}

export function translateAtoms(model, indices, v) {
  const m = cloneModel(model), set = new Set(indices);
  m.atoms = m.atoms.map((a, i) => (set.has(i) ? { ...a, x: a.x + v[0], y: a.y + v[1], z: a.z + v[2] } : a));
  return m;
}

export function rotateAtoms(model, indices, axis, angleDeg, centre = null) {
  const set = [...new Set(indices)];
  const c = centre || scale(set.reduce((s, i) => add(s, pos(model.atoms[i])), [0, 0, 0]), 1 / set.length);
  const R = rotationMatrix(axis, angleDeg * Math.PI / 180), m = cloneModel(model), s = new Set(set);
  m.atoms = m.atoms.map((a, i) => { if (!s.has(i)) return a; const [x, y, z] = add(c, mulMV(R, sub(pos(a), c))); return { ...a, x, y, z }; });
  return m;
}

export function setElement(model, indices, el) {
  const m = cloneModel(model), s = new Set(indices);
  m.atoms = m.atoms.map((a, i) => (s.has(i) ? { ...a, el, label: el } : a));
  return m;
}

/** Fix (move = [false, false, false]) or free the atoms. */
export function setFixed(model, indices, fixed) {
  const m = cloneModel(model), s = new Set(indices);
  m.atoms = m.atoms.map((a, i) => (s.has(i) ? { ...a, move: fixed ? [false, false, false] : undefined } : a));
  return m;
}

/** Hide (display only) or show a bond. */
export function setBondHidden(model, bond, hidden) {
  const m = cloneModel(model), k = bondKey(bond.i, bond.j, bond.img || [0, 0, 0]);
  m.hiddenBonds = m.hiddenBonds.filter(x => x !== k);
  if (hidden) m.hiddenBonds.push(k);
  return m;
}

/** Atoms reachable from `start` along bonds without crossing `skip` (a bond). */
function fragment(model, start, skip) {
  const lists = neighbourLists(model), seen = new Set([start]), queue = [start];
  const skipK = skip ? bondKey(skip.i, skip.j, skip.img) : null;
  while (queue.length) {
    const i = queue.shift();
    for (const nb of lists[i]) {
      if (skipK && bondKey(i, nb.j, nb.img) === skipK) continue;
      if (!seen.has(nb.j)) { seen.add(nb.j); queue.push(nb.j); }
    }
  }
  return seen;
}

/** Typical X–H bond lengths (Å): CCCBDB experimental values for small hydrides, rounded. */
export const XH_LENGTH = { H: 0.74, B: 1.19, C: 1.09, N: 1.01, O: 0.97, F: 0.92, Al: 1.59, Si: 1.48, P: 1.42, S: 1.34, Cl: 1.27, Ga: 1.58, Ge: 1.53, As: 1.52, Se: 1.47, Br: 1.41, In: 1.75, Sn: 1.71, Sb: 1.70, Te: 1.66, I: 1.61, Zn: 1.53, Cd: 1.68, Ti: 1.70, Mo: 1.68 };
export const xhLength = el => XH_LENGTH[el] ?? (covalentRadius(el) + covalentRadius('H'));

/**
 * Break a bond for real: the side of `bond.j` moves away along the bond by `distance` Å. If the bond is in a ring the two
 * sides cannot be separated, so only atom j moves. With `cap`, both ends get an H along the old bond direction.
 * Returns { model, moved: [indices], ring: bool, capped: [indices] }.
 */
export function breakBond(model, bond, { distance = 1.5, cap = false } = {}) {
  const side = fragment(model, bond.j, bond);
  const ring = side.has(bond.i);
  const moved = ring ? [bond.j] : [...side];
  const dir = unit(bond.v || sub(pos(model.atoms[bond.j]), pos(model.atoms[bond.i])));
  let m = translateAtoms(model, moved, scale(dir, distance));
  m = setBondHidden(m, bond, false);
  if (m.bonds) m.bonds = m.bonds.filter(b => !((b.i === bond.i && b.j === bond.j) || (b.i === bond.j && b.j === bond.i)));
  const capped = [];
  if (cap) {
    const ai = m.atoms[bond.i], aj = m.atoms[bond.j];
    const hi = add(pos(ai), scale(dir, xhLength(ai.el))), hj = add(pos(aj), scale(dir, -xhLength(aj.el)));
    capped.push(m.atoms.length, m.atoms.length + 1);
    m.atoms.push({ el: 'H', label: 'H', x: hi[0], y: hi[1], z: hi[2] }, { el: 'H', label: 'H', x: hj[0], y: hj[1], z: hj[2] });
    if (m.bonds) m.bonds.push({ i: bond.i, j: capped[0], order: 1 }, { i: bond.j, j: capped[1], order: 1 });
  }
  return { model: m, moved, ring, capped };
}

// ─── selection helpers ──────────────────────────────────────────────────────

export const selectByElement = (model, el) => model.atoms.map((a, i) => (a.el === el ? i : -1)).filter(i => i >= 0);

/** Atoms whose height along axis k (Å, perpendicular to the other two axes; Cartesian z without a cell) is in [lo, hi]. */
export function selectByHeight(model, lo, hi, k = 2) {
  const n = model.mat ? axisNormal(model.mat, k) : [0, 0, 1];
  return model.atoms.map((a, i) => [i, dot(pos(a), n)]).filter(([, h]) => h >= lo - 1e-9 && h <= hi + 1e-9).map(([i]) => i);
}

export function selectWithin(model, centreIndex, radius) {
  const c = pos(model.atoms[centreIndex]);
  return model.atoms.map((a, i) => [i, periodicDistance(model, c, pos(a))]).filter(([, d]) => d <= radius + 1e-9).map(([i]) => i);
}

/** Every atom connected to the given atoms by bonds (the whole molecule). */
export function selectConnected(model, indices) {
  const all = new Set();
  indices.forEach(i => fragment(model, i, null).forEach(j => all.add(j)));
  return [...all].sort((a, b) => a - b);
}

export const invertSelection = (model, indices) => { const s = new Set(indices); return model.atoms.map((_, i) => i).filter(i => !s.has(i)); };

/** Atomic layers along axis k: groups of atoms whose heights differ by less than tol (Å). Returns [{ h, atoms: [i] }] bottom → top. */
export function layers(model, tol = 0.3, k = 2) {
  const n = model.mat ? axisNormal(model.mat, k) : [0, 0, 1];
  const hs = model.atoms.map((a, i) => [i, dot(pos(a), n)]).sort((x, y) => x[1] - y[1]);
  const out = [];
  hs.forEach(([i, h]) => {
    const last = out[out.length - 1];
    if (last && h - last.top <= tol) { last.atoms.push(i); last.top = h; last.sum += h; } else out.push({ atoms: [i], top: h, sum: h });
  });
  return out.map(l => ({ h: l.sum / l.atoms.length, atoms: l.atoms }));
}

const NON_METALS = new Set(['H', 'He', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Si', 'P', 'S', 'Cl', 'Ar', 'Ge', 'As', 'Se', 'Br', 'Kr', 'Sb', 'Te', 'I', 'Xe', 'At', 'Rn']);
/** True when every atom is a metal (or metalloid-free alloy): such surfaces and clusters are usually left bare. */
export function isAllMetal(model) { return Boolean(model?.atoms?.length) && model.atoms.every(a => !NON_METALS.has(a.el)); }
