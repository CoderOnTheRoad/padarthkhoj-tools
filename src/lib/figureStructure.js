// ─────────────────────────────────────────────────────────────────────────────
// Figure Maker: live structure panel (type 'struct'). A vector ball-and-stick drawing made here (no 3D library),
// so it stays vector in SVG/PDF and can be turned, re-scaled and paired (top + side) on the figure.
//
//   o = { type:'struct', x, y, w, h, structure: { mat (3×3 columns a, b, c, Å) | null, atoms:[{ el, x, y, z }], name },
//         view: 3×3 rows (screen right, screen up, towards the viewer), rot (° in the page), cell: bool, bonds: bool, atomScale, bondWidth (pt),
//         outline: bool, shade: bool, labels: bool }
//
// The drawing fits the box; "same scale" sets several boxes so that 1 Å is the same length in each.
// DOM-free (projection, bonds and scale are tested in node).
// ─────────────────────────────────────────────────────────────────────────────
import { ELEMENTS } from '../data/elements.js';
import { readStructure } from './structureFormats.js';

const r3 = v => Math.round(v * 1000) / 1000;
const norm = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mulM = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const col = (m, k) => [m[0][k], m[1][k], m[2][k]];
export const MAX_STRUCT_ATOMS = 3000;

/** Rotation rows from a camera: looking along dir with up. */
export function rotFromCamera(dir, up = [0, 1, 0]) {
  const z = norm(dir.map(v => -v)); let x = cross(up, z); if (Math.hypot(...x) < 1e-6) x = cross([1, 0, 0], z);
  x = norm(x); const y = cross(z, x); return [x, y, z];
}
/** Looking down a lattice direction (a, b or c; or a Cartesian axis for molecules), the next axis up. */
export function axisView(mat, axis = 'c') {
  const ax = { a: 0, b: 1, c: 2 }[axis] ?? 2, d = mat ? col(mat, ax) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]][ax];
  const u = mat ? col(mat, (ax + 1) % 3) : [[0, 1, 0], [0, 0, 1], [0, 1, 0]][ax];
  const upPerp = norm(u.map((v, i) => v - dot(u, norm(d)) * norm(d)[i]));
  return rotFromCamera(d.map(v => -v), upPerp);
}
/** Turn the view about the screen's right ('x') or up ('y') axis, or in the page ('z'), by deg. */
export function turn(view, axis, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const R = axis === 'x' ? [[1, 0, 0], [0, c, -s], [0, s, c]] : axis === 'y' ? [[c, 0, s], [0, 1, 0], [-s, 0, c]] : [[c, -s, 0], [s, c, 0], [0, 0, 1]];
  return mulM(R, view).map(r => r.map(v => Math.round(v * 1e9) / 1e9));
}
/** A structure from a file's text (CIF, POSCAR, QE, XSF, XYZ, MOL). */
export function structureFromText(name, text) {
  const m = readStructure(name, text);
  return { mat: m.mat || null, atoms: m.atoms.map(a => ({ el: a.el, x: a.x, y: a.y, z: a.z })), name: m.title || name };
}
const elOf = s => { const m = /^([A-Z][a-z]?)/.exec(String(s || '')); return m && ELEMENTS[m[1]] ? m[1] : 'C'; };
export const atomColour = el => ELEMENTS[elOf(el)]?.color || '#909090';
export const atomRadius = el => ELEMENTS[elOf(el)]?.r || 0.8;

const BOND_CACHE = new WeakMap();
/** Bonds where the distance is below 1.15 × the sum of covalent radii (H–H off; cell-grid search). */
export function findBonds(structure) {
  if (BOND_CACHE.has(structure)) return BOND_CACHE.get(structure);
  const A = structure.atoms, out = [], cell = 3.2, grid = new Map(), key = (i, j, k) => `${i},${j},${k}`;
  A.forEach((a, n) => { const k = key(Math.floor(a.x / cell), Math.floor(a.y / cell), Math.floor(a.z / cell)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); });
  A.forEach((a, n) => {
    const ci = Math.floor(a.x / cell), cj = Math.floor(a.y / cell), ck = Math.floor(a.z / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) for (const m of grid.get(key(ci + i, cj + j, ck + k)) || []) {
      if (m <= n) continue; const b = A[m];
      if (elOf(a.el) === 'H' && elOf(b.el) === 'H') continue;
      const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), lim = 1.15 * (atomRadius(a.el) + atomRadius(b.el));
      if (d > 0.4 && d < lim) out.push([n, m]);
    }
  });
  BOND_CACHE.set(structure, out); return out;
}

/** Project the structure: atoms on screen (Å, y up), sorted far → near, cell edges, and the extent. */
export function projectStruct(o) {
  const S = o.structure || { atoms: [] }, R = o.view || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], sc = Number(o.atomScale) || 0.4;
  const P = p => [dot(R[0], p), dot(R[1], p), dot(R[2], p)];
  const atoms = S.atoms.slice(0, MAX_STRUCT_ATOMS).map((a, i) => { const [x, y, z] = P([a.x, a.y, a.z]); return { i, el: elOf(a.el), x, y, z, r: atomRadius(a.el) * sc }; });
  const edges = [];
  if (S.mat && o.cell !== false) {
    const a = col(S.mat, 0), b = col(S.mat, 1), c = col(S.mat, 2), V = [0, 1].flatMap(i => [0, 1].flatMap(j => [0, 1].map(k => [0, 1, 2].map(t => i * a[t] + j * b[t] + k * c[t])))) ;
    const idx = (i, j, k) => i * 4 + j * 2 + k;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) {
      if (!i) edges.push([V[idx(i, j, k)], V[idx(1, j, k)]]); if (!j) edges.push([V[idx(i, j, k)], V[idx(i, 1, k)]]); if (!k) edges.push([V[idx(i, j, k)], V[idx(i, j, 1)]]);
    }
  }
  const pe = edges.map(([p, q]) => [P(p), P(q)]);
  const xs = [...atoms.flatMap(a => [a.x - a.r, a.x + a.r]), ...pe.flatMap(([p, q]) => [p[0], q[0]])], ys = [...atoms.flatMap(a => [a.y - a.r, a.y + a.r]), ...pe.flatMap(([p, q]) => [p[1], q[1]])];
  const box = xs.length ? { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } : { x0: -1, x1: 1, y0: -1, y1: 1 };
  const zs = atoms.map(a => a.z), zmid = zs.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : 0;
  return { atoms, edges: pe, box, w: Math.max(0.5, box.x1 - box.x0), h: Math.max(0.5, box.y1 - box.y0), zmid };
}
const PAD = 0.04;   // part of the box left free on each side
/** cm per Å with which the drawing fits its box. */
export function structScale(o, proj = projectStruct(o)) { return Math.min(o.w * (1 - 2 * PAD) / proj.w, o.h * (1 - 2 * PAD) / proj.h); }
/** Box size (cm) at a given cm per Å (for "same scale"). */
export function boxAtScale(o, cmPerA, proj = projectStruct(o)) { return { w: r3(proj.w * cmPerA / (1 - 2 * PAD)), h: r3(proj.h * cmPerA / (1 - 2 * PAD)) }; }

const shade = (hex, f) => { const v = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)); return `#${v.map(c => Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f).toString(16).padStart(2, '0')).join('')}`; };

/** Draw a struct object. P maps cm → px, k = px per cm. */
export function drawStruct(ctx, o, k, P, { label = null } = {}) {
  const pr = projectStruct(o), s = structScale(o, pr), [x0, y0] = P(o.x, o.y), W = o.w * k, H = o.h * k;
  const cx = x0 + W / 2, cy = y0 + H / 2, mx = (pr.box.x0 + pr.box.x1) / 2, my = (pr.box.y0 + pr.box.y1) / 2;
  const X = x => cx + (x - mx) * s * k, Y = y => cy - (y - my) * s * k, ptk = k * 2.54 / 72;
  ctx.save(); ctx.globalAlpha *= Math.max(0, Math.min(1, Number(o.opacity ?? 1)));
  ctx.translate(cx, cy); if (o.rot) ctx.rotate(o.rot * Math.PI / 180); ctx.translate(-cx, -cy);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // the cell: edges behind the middle dashed
  for (const [p, q] of pr.edges) {
    const back = (p[2] + q[2]) / 2 < pr.zmid - 1e-6;
    ctx.strokeStyle = o.cellColour || '#333333'; ctx.lineWidth = Math.max(0.3, 0.6 * ptk); ctx.setLineDash(back ? [3 * ptk, 2 * ptk] : []);
    ctx.beginPath(); ctx.moveTo(X(p[0]), Y(p[1])); ctx.lineTo(X(q[0]), Y(q[1])); ctx.stroke();
  }
  ctx.setLineDash([]);
  // atoms and bonds by depth (far first)
  const items = pr.atoms.map(a => ({ z: a.z, a }));
  if (o.bonds !== false) {
    const byI = new Map(pr.atoms.map(a => [a.i, a]));
    for (const [i, j] of findBonds(o.structure)) { const a = byI.get(i), b = byI.get(j); if (a && b) items.push({ z: (a.z + b.z) / 2 - 1e-3, bond: [a, b] }); }
  }
  items.sort((p, q) => p.z - q.z);
  const bw = Math.max(0.4, (Number(o.bondWidth) || 3) * ptk), outline = o.outline !== false;
  for (const it of items) {
    if (it.bond) {
      const [a, b] = it.bond, dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      const ax = a.x + ux * a.r * 0.6, ay = a.y + uy * a.r * 0.6, bx = b.x - ux * b.r * 0.6, by = b.y - uy * b.r * 0.6, mx2 = (ax + bx) / 2, my2 = (ay + by) / 2;
      if (L <= (a.r + b.r) * 0.6) continue;    // seen end-on: hidden behind the atoms
      [[ax, ay, mx2, my2, a.el], [mx2, my2, bx, by, b.el]].forEach(([p1, q1, p2, q2, el]) => {
        if (outline) { ctx.strokeStyle = '#222222'; ctx.lineWidth = bw + Math.max(0.5, 0.5 * ptk) * 2; ctx.beginPath(); ctx.moveTo(X(p1), Y(q1)); ctx.lineTo(X(p2), Y(q2)); ctx.stroke(); }
        ctx.strokeStyle = o.bondColour || atomColour(el); ctx.lineWidth = bw; ctx.beginPath(); ctx.moveTo(X(p1), Y(q1)); ctx.lineTo(X(p2), Y(q2)); ctx.stroke();
      });
    } else {
      const a = it.a, R = a.r * s * k, c = atomColour(a.el);
      ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), R, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
      if (o.shade !== false) {   // flat vector shading: a darker rim and a light spot (no gradients, so PDF/SVG stay simple)
        ctx.beginPath(); ctx.arc(X(a.x) + R * 0.12, Y(a.y) + R * 0.12, R * 0.86, 0, Math.PI * 2); ctx.fillStyle = shade(c, -0.18); ctx.globalAlpha *= 0.5; ctx.fill(); ctx.globalAlpha /= 0.5;
        ctx.beginPath(); ctx.arc(X(a.x) - R * 0.05, Y(a.y) - R * 0.05, R * 0.7, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
        ctx.beginPath(); ctx.arc(X(a.x) - R * 0.32, Y(a.y) - R * 0.32, R * 0.24, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.globalAlpha *= 0.55; ctx.fill(); ctx.globalAlpha /= 0.55;
      }
      if (outline) { ctx.beginPath(); ctx.arc(X(a.x), Y(a.y), R, 0, Math.PI * 2); ctx.strokeStyle = '#222222'; ctx.lineWidth = Math.max(0.3, 0.5 * ptk); ctx.stroke(); }
      if (o.labels && label) label(a.el, X(a.x), Y(a.y), R);
    }
  }
  ctx.restore();
  return { scale: s, proj: pr };
}
/** Elements present (for a key) in order of first appearance. */
export const structElements = o => [...new Set((o.structure?.atoms || []).map(a => elOf(a.el)))];
