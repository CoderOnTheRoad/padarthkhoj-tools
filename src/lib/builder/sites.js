// ─────────────────────────────────────────────────────────────────────────────
// Adsorption sites on a slab and placing molecules on them.
//
// Sites from the top layer, treated as a 2D periodic set of points: top (on an atom), bridge (between two nearest
// neighbours) and hollow (Voronoi vertices of the top layer = centres of empty circles through three or four atoms).
// Three-fold hollows on close-packed surfaces are called hcp when an atom of the second layer is right below them and
// fcc when the third layer is (the usual naming; cf. pymatgen's AdsorbateSiteFinder, Montoya & Persson,
// npj Comput. Mater. 3, 14 (2017)).
// ─────────────────────────────────────────────────────────────────────────────

import { add, axisNormal, cloneModel, mergeSources, cross, dot, inv3, mulMV, norm, pos, rotationMatrix, rowsOf, scale, sub, unit, covalentRadius } from './core.js';
import { getAtomicMass } from '../../data/elements.js';

function frame(model) {
  const n = model.mat ? axisNormal(model.mat, 2) : [0, 0, 1];
  const a = model.mat ? rowsOf(model.mat)[0] : [1, 0, 0];
  const e1 = unit(sub(a, scale(n, dot(a, n)))), e2 = cross(n, e1);
  return { n, e1, e2 };
}

/** An atom placed on the surface (adsorbate) or added to passivate it. */
export const isAdded = a => Boolean(a?.adsorbate || a?.passivant);

/** Atom layers seen from the top: [{ atoms, h }] top first (tolerance in Å). */
function topLayers(model, tol = 0.8) {
  const { n } = frame(model);
  // molecules placed on the surface and passivating H are not part of the surface
  const hs = model.atoms.map((a, i) => [i, dot(pos(a), n)]).filter(([i]) => !isAdded(model.atoms[i])).sort((x, y) => y[1] - x[1]);
  const out = [];
  hs.forEach(([i, h]) => { const l = out[out.length - 1]; if (l && l.low - h <= tol) { l.atoms.push(i); l.low = h; } else out.push({ atoms: [i], high: h, low: h }); });
  return out.map(l => ({ atoms: l.atoms, h: l.high }));
}

/**
 * Adsorption sites of the top surface. Returns [{ type, label, p (Cartesian point on the surface plane at the top-layer
 * height), atoms (top-layer atoms around it), rho (in-plane distance from the site to those atoms) }].
 */
export function findSites(model, { layerTol = 0.8, side = 'top' } = {}) {
  if (!model.atoms.some(a => !isAdded(a))) return [];
  let work = model;
  if (side === 'bottom') work = { ...model, atoms: model.atoms.map(a => ({ ...a, x: -a.x, y: -a.y, z: -a.z })), mat: model.mat ? model.mat.map(r => r.map(x => -x)) : null };
  const { n, e1, e2 } = frame(work), L = topLayers(work, layerTol);
  const top = L[0].atoms, h0 = L[0].h;
  const rows = work.mat ? rowsOf(work.mat) : null;
  const in2 = p => [dot(p, e1), dot(p, e2)];
  const latt = rows ? [in2(rows[0]), in2(rows[1])] : null;
  // periodic copies of the top atoms in the plane
  const pts = [];
  const span = rows ? [-1, 0, 1] : [0];
  top.forEach(i => { const q = in2(pos(work.atoms[i])); span.forEach(s => span.forEach(t => { pts.push({ i, q: latt ? [q[0] + s * latt[0][0] + t * latt[1][0], q[1] + s * latt[0][1] + t * latt[1][1]] : q, home: s === 0 && t === 0 }); })); });
  const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let dmin = Infinity;
  pts.filter(p => p.home).forEach(p => pts.forEach(q => { const d = d2(p.q, q.q); if (d > 0.3) dmin = Math.min(dmin, d); }));
  if (!Number.isFinite(dmin)) dmin = 3;
  const sites = [];
  const inv2 = latt ? (() => { const [[a, b], [c, d]] = [[latt[0][0], latt[1][0]], [latt[0][1], latt[1][1]]], det = a * d - b * c; return [[d / det, -b / det], [-c / det, a / det]]; })() : null;
  const keyOf = q => { if (!inv2) return q.map(x => x.toFixed(2)).join(','); const f = [inv2[0][0] * q[0] + inv2[0][1] * q[1], inv2[1][0] * q[0] + inv2[1][1] * q[1]]; return f.map(x => Math.round((((x % 1) + 1) % 1) * 50) % 50).join(','); };
  const seen = new Set();
  const home = q => {
    if (!inv2) return q;
    const f = [inv2[0][0] * q[0] + inv2[0][1] * q[1], inv2[1][0] * q[0] + inv2[1][1] * q[1]].map(x => x - Math.floor(x + 1e-6));
    return [latt[0][0] * f[0] + latt[1][0] * f[1], latt[0][1] * f[0] + latt[1][1] * f[1]];
  };
  const push = (type, q, atoms, rho) => { const k = keyOf(q); if (seen.has(k)) return; seen.add(k); sites.push({ type, q: home(q), atoms, rho }); };
  pts.filter(p => p.home).forEach(p => push('top', p.q, [p.i], 0));
  // bridges
  pts.filter(p => p.home).forEach(p => pts.forEach(q => { const d = d2(p.q, q.q); if (d > 0.3 && d <= 1.25 * dmin) push('bridge', [(p.q[0] + q.q[0]) / 2, (p.q[1] + q.q[1]) / 2], [p.i, q.i], d / 2); }));
  // hollows: circumcentres of triangles with an empty circumcircle
  const near = pts;
  for (let a = 0; a < near.length; a++) {
    if (!near[a].home) continue;
    for (let b = 0; b < near.length; b++) for (let c = b + 1; c < near.length; c++) {
      if (b === a || c === a) continue;
      const A = near[a].q, B = near[b].q, C = near[c].q;
      if (d2(A, B) > 1.6 * dmin || d2(A, C) > 1.6 * dmin || d2(B, C) > 1.6 * dmin) continue;
      const D = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1]));
      if (Math.abs(D) < 1e-6) continue;
      const ux = ((A[0] ** 2 + A[1] ** 2) * (B[1] - C[1]) + (B[0] ** 2 + B[1] ** 2) * (C[1] - A[1]) + (C[0] ** 2 + C[1] ** 2) * (A[1] - B[1])) / D;
      const uy = ((A[0] ** 2 + A[1] ** 2) * (C[0] - B[0]) + (B[0] ** 2 + B[1] ** 2) * (A[0] - C[0]) + (C[0] ** 2 + C[1] ** 2) * (B[0] - A[0])) / D;
      const O = [ux, uy], R = d2(O, A);
      if (pts.some(p => d2(p.q, O) < R - 0.05)) continue;   // not empty: not a Voronoi vertex
      const ring = [...new Set(pts.filter(p => Math.abs(d2(p.q, O) - R) < 0.05).map(p => p.i))];
      const fold = pts.filter(p => Math.abs(d2(p.q, O) - R) < 0.05).length;
      push(fold >= 4 ? 'hollow-4' : 'hollow', O, ring, R);
    }
  }
  // close-packed top layer: six nearest neighbours in the plane
  const closePacked = pts.filter(p => p.home).every(p => pts.filter(q => Math.abs(d2(p.q, q.q) - dmin) < 0.1 * dmin).length === 6);
  // fcc / hcp for three-fold hollows: atom of the 2nd layer below → hcp; else 3rd layer → fcc
  const below = k => (L[k] ? L[k].atoms.map(i => in2(pos(work.atoms[i]))) : []);
  const wide = rows ? [-2, -1, 0, 1, 2] : [0];
  const underneath = (q, k) => below(k).some(b => wide.some(s => wide.some(t => d2(latt ? [b[0] + s * latt[0][0] + t * latt[1][0], b[1] + s * latt[0][1] + t * latt[1][1]] : b, q) < 0.5)));
  sites.forEach(s => {
    if (s.type === 'hollow') s.type = underneath(s.q, 1) ? 'hollow-hcp' : L[1] && (underneath(s.q, 2) || closePacked) ? 'hollow-fcc' : 'hollow-3';
    const p3 = add(add(scale(e1, s.q[0]), scale(e2, s.q[1])), scale(n, h0));
    s.p = side === 'bottom' ? scale(p3, -1) : p3;
    s.label = { top: 'top', bridge: 'bridge', 'hollow-hcp': 'hcp hollow', 'hollow-fcc': 'fcc hollow', 'hollow-3': '3-fold hollow', 'hollow-4': '4-fold hollow' }[s.type];
    s.elements = [...new Set(s.atoms.map(i => model.atoms[i].el))].join('/');
  });
  // a site is taken when an added atom (adsorbate, passivating H) sits above it
  const addedPts = work.atoms.filter(a => isAdded(a) && dot(pos(a), n) > h0 - 0.3).map(a => in2(pos(a)));
  const span2 = rows ? [-1, 0, 1] : [0];
  sites.forEach(st => { st.occupied = addedPts.some(b => span2.some(s => span2.some(t => d2(latt ? [b[0] + s * latt[0][0] + t * latt[1][0], b[1] + s * latt[0][1] + t * latt[1][1]] : b, st.q) < 0.9))); });
  const order = { top: 0, bridge: 1, 'hollow-fcc': 2, 'hollow-hcp': 3, 'hollow-3': 4, 'hollow-4': 5 };
  return sites.sort((a, b) => order[a.type] - order[b.type]).map((s, k) => ({ ...s, id: k, normal: side === 'bottom' ? scale(n, -1) : n }));
}

/** Height above the top layer that puts `el` at the sum of covalent radii from the site's atoms. */
export function siteHeight(model, site, el) {
  const L = Math.min(...site.atoms.map(i => covalentRadius(model.atoms[i].el) + covalentRadius(el)));
  return Math.sqrt(Math.max(0.36, L * L - site.rho * site.rho));
}

function centroid(atoms) {
  const m = atoms.map(a => getAtomicMass(a.el) || 1), M = m.reduce((s, x) => s + x, 0);
  return scale(atoms.reduce((s, a, i) => add(s, scale(pos(a), m[i])), [0, 0, 0]), 1 / M);
}

/** Rotation taking unit vector u to unit vector v. */
function rotateOnto(u, v) {
  const c = dot(u, v);
  if (c > 1 - 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  if (c < -1 + 1e-12) { const p = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; return rotationMatrix(unit(cross(u, p)), Math.PI); }
  return rotationMatrix(unit(cross(u, v)), Math.acos(c));
}

/** Smallest-moment plane normal of a molecule (the normal of a flat molecule). */
function planeNormal(atoms) {
  const c = centroid(atoms), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  atoms.forEach(a => { const d = sub(pos(a), c); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i][j] += d[i] * d[j]; });
  // power iteration on (trace·I − S) gives the direction of least spread
  const t = S[0][0] + S[1][1] + S[2][2] + 1e-9, M = S.map((r, i) => r.map((x, j) => (i === j ? t : 0) - x));
  let v = [0.3, 0.5, 0.8];
  for (let k = 0; k < 100; k++) v = unit(mulMV(M, v));
  return v;
}

/**
 * Put a molecule on a site. molecule: { atoms, bonds? }; anchor: index of the binding atom in the molecule;
 * orientation: 'upright' (anchor down, rest pointing away from the surface), 'flat' (molecular plane parallel to the
 * surface), 'as-is'; spin and tilt in degrees; height in Å above the top layer (default: covalent-radius contact).
 * Returns { model, added: [indices] }.
 */
export function placeMolecule(model, molecule, site, { anchor = 0, orientation = 'upright', spin = 0, tilt = 0, height = null } = {}) {
  let atoms = molecule.atoms.map(a => ({ ...a }));
  const n = site.normal || [0, 0, 1];
  const A = pos(atoms[anchor]);
  atoms = atoms.map(a => ({ ...a, x: a.x - A[0], y: a.y - A[1], z: a.z - A[2] }));
  let R = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  if (orientation === 'upright' && atoms.length > 1) {
    const c = centroid(atoms);
    if (norm(c) > 0.2) R = rotateOnto(unit(c), n);
    else R = rotateOnto(planeNormal(atoms), n.map(x => x));   // anchor at the centre (e.g. C of CO2): long axis in the plane
  } else if (orientation === 'flat' && atoms.length > 2) R = rotateOnto(planeNormal(atoms), n);
  const { e1 } = frame(model);
  const Rt = rotationMatrix(e1, tilt * Math.PI / 180), Rs = rotationMatrix(n, spin * Math.PI / 180);
  atoms = atoms.map(a => { const p = mulMV(Rs, mulMV(Rt, mulMV(R, pos(a)))); return { ...a, x: p[0], y: p[1], z: p[2] }; });
  if (orientation === 'flat') {   // lowest atom of the flat molecule at the anchor height
    const low = Math.min(...atoms.map(a => dot(pos(a), n)));
    atoms = atoms.map(a => { const p = sub(pos(a), scale(n, low)); return { ...a, x: p[0], y: p[1], z: p[2] }; });
  }
  const h = height ?? siteHeight(model, site, molecule.atoms[anchor].el);
  const origin = add(site.p, scale(n, h));
  const m = cloneModel(model), start = m.atoms.length;
  m.sources = mergeSources(m.sources, molecule.sources);
  atoms.forEach(a => { const p = add(origin, pos(a)); m.atoms.push({ el: a.el, label: a.el, x: p[0], y: p[1], z: p[2], adsorbate: true }); });
  if (m.bonds && molecule.bonds) molecule.bonds.forEach(b => m.bonds.push({ i: b.i + start, j: b.j + start, order: b.order || 1 }));
  return { model: m, added: atoms.map((_, k) => start + k) };
}

/** Distances (Å) from each atom in `indices` to its nearest atom outside the group (with periodicity). */
export function contactsOf(model, indices) {
  const set = new Set(indices), out = [];
  const inv = model.mat ? inv3(model.mat) : null;
  indices.forEach(i => {
    let best = null;
    model.atoms.forEach((b, j) => {
      if (set.has(j)) return;
      let d = sub(pos(b), pos(model.atoms[i]));
      if (inv) { const f = mulMV(inv, d).map((x, k) => (model.pbc?.[k] === false ? x : x - Math.round(x))); d = mulMV(model.mat, f); }
      const r = norm(d);
      if (!best || r < best.d) best = { i, j, d: r };
    });
    if (best) out.push(best);
  });
  return out.sort((a, b) => a.d - b.d);
}
