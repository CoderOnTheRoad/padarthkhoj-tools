// ───────────────────────────────────────────────────────
// Does the standard band path cover a crystal whose atoms have lower symmetry than its lattice?
// The path is chosen from the cell alone. A symmetry operation of the lattice that the crystal lacks can turn a
// path segment into one that is not equivalent to any segment of the path (for example X–M in pyrite, Pa-3).
// Time reversal is assumed, E(k) = E(−k); magnetic order is not considered.
// ───────────────────────────────────────────────────────
import { reciprocal, reduce } from './bandPath.js';
import { isBreak } from './bandPathInput.js';

const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const mul = (X, Y) => X.map(r => [0, 1, 2].map(k => r[0] * Y[0][k] + r[1] * Y[1][k] + r[2] * Y[2][k]));
const apply = (W, f) => W.map(r => dot(r, f));
const transpose = M => [0, 1, 2].map(k => [M[0][k], M[1][k], M[2][k]]);
const TOL = 1e-4, NEAR = 1e-5;

/** Point-group operations of the lattice with cell rows A: whole-number W that act on crystal k coordinates as f′ = W f. */
export function latticeOperations(A) {
  const R = reduce(A), B = reciprocal(A), Br = reciprocal(R);
  const T = R.map(v => B.map(b => Math.round(dot(v, b)))), Ti = A.map(v => Br.map(b => Math.round(dot(v, b))));
  const G = R.map(u => R.map(v => dot(u, v))), vectors = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) if (i || j || k) vectors.push({ n: [i, j, k], v: [0, 1, 2].map(q => i * R[0][q] + j * R[1][q] + k * R[2][q]) });
  const same = (x, i, j) => Math.abs(x - G[i][j]) <= 2 * TOL * Math.sqrt(G[i][i] * G[j][j]);
  const row = [0, 1, 2].map(i => vectors.filter(c => same(dot(c.v, c.v), i, i))), ops = [];
  for (const a of row[0]) for (const b of row[1]) if (same(dot(a.v, b.v), 0, 1)) for (const c of row[2]) if (same(dot(a.v, c.v), 0, 2) && same(dot(b.v, c.v), 1, 2)) ops.push(mul(mul(Ti, [a.n, b.n, c.n]), T));
  return ops;
}

/** Connected vertex pairs of a path: [{ from, to }] with { label, f }. */
const pathSegments = kPath => kPath.slice(0, -1).flatMap((p, i) => (isBreak(p) ? [] : [{ from: { label: p.label, f: [+p.x, +p.y, +p.z] }, to: { label: kPath[i + 1].label, f: [+kPath[i + 1].x, +kPath[i + 1].y, +kPath[i + 1].z] } }]));

/** Is p on the straight line from a to b (ends included)? Crystal coordinates. */
function onLine(p, a, b) {
  const d = b.map((x, k) => x - a[k]), dd = dot(d, d); if (dd < 1e-12) return false;
  const t = dot(p.map((x, k) => x - a[k]), d) / dd;
  return t > -NEAR && t < 1 + NEAR && p.every((x, k) => Math.abs(x - a[k] - t * d[k]) < NEAR);
}
function covered(seg, segments, ops) {
  for (const W of ops) {
    const s = apply(W, seg.from.f), e = apply(W, seg.to.f);
    for (const t of segments) for (const end of [t.from.f, t.to.f]) {
      // a reciprocal-lattice vector that can bring one end onto the segment (its ends, or between them)
      for (const p of [s, e]) { const g = p.map((x, k) => Math.round(x - end[k])); if ([s, e].every(q => onLine(q.map((x, k) => x - g[k]), t.from.f, t.to.f))) return true; }
    }
  }
  return false;
}

/**
 * Segments that a complete path would also need: images of the standard path under lattice operations the crystal lacks.
 * @param {number[][]} A cell rows · @param {number[][][]} rotations crystal rotations R (x′ = R x + t, crystal coordinates)
 * @param {object[]} standard the standard path · @param {object[]} [current] the path in use (segments already added are left out)
 */
export function uncoveredSegments(A, rotations, standard, current = standard) {
  const plus = rotations.map(transpose), ops = [...plus, ...plus.map(W => W.map(r => r.map(x => -x)))];
  const base = pathSegments(standard), have = [...base], out = [];
  const lattice = latticeOperations(A).sort((x, y) => (y[0][0] + y[1][1] + y[2][2]) - (x[0][0] + x[1][1] + x[2][2]));
  for (const W of lattice) for (const seg of base) {
    const clean = f => apply(W, f).map(x => (Math.abs(x) < 1e-9 ? 0 : x));
    const image = { from: { label: seg.from.label, f: clean(seg.from.f) }, to: { label: seg.to.label, f: clean(seg.to.f) } };
    if (!covered(image, have, ops)) { have.push(image); out.push(image); }
  }
  const used = pathSegments(current);
  return current === standard ? out : out.filter(seg => !covered(seg, used, ops));
}

const show = f => `(${f.map(x => { const v = Math.abs(x) < 5e-7 ? 0 : x; return String(+v.toFixed(3)); }).join(', ')})`;
/** The warning for the panel, or ''. found = { A, sg, rotations, standard }. */
export function bandSymmetryNote({ A, sg, rotations, standard }, current) {
  const list = uncoveredSegments(A, rotations, standard, current); if (!list.length) return '';
  const named = list.slice(0, 4).map(s => `${s.from.label} ${show(s.from.f)} – ${s.to.label} ${show(s.to.f)}`).join('; ');
  return `The atoms (space group ${sg.hm.replace(/\s+/g, '')}, No. ${sg.number}) have lower symmetry than the cell. ${list.length === 1 ? 'One more segment is' : `${list.length} more segments are`} not equivalent to any in the path: ${named}${list.length > 4 ? `; and ${list.length - 4} more` : ''}. Add ${list.length === 1 ? 'it' : 'them'} if you need full coverage. Time reversal is assumed and magnetic order is not considered. The path was not changed.`;
}
