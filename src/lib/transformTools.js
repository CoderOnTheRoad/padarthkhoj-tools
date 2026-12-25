// ─────────────────────────────────────────────────────────────────────────────
// Moving selected atoms: translate, rotate about the selection centre, and work with
// axes — the built-in x, y, z, a, b, c and axes the user draws (two atoms, a bond, the
// normal of three atoms, or two typed points). On an axis the selection can be turned,
// moved along it, flipped (180° turn, mirror in a plane containing the axis, mirror in
// the plane perpendicular to it) or aligned to it.
//
// Pure functions on plain [x, y, z] arrays (Å, Cartesian), so they are unit-tested and
// benchmarked against ASE without a browser. Every function returns new positions
// [[index, [x, y, z]], …] for the moved atoms only, ready for the viewer's onMoveEnd.
// ─────────────────────────────────────────────────────────────────────────────

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = a => Math.hypot(a[0], a[1], a[2]);
export function unit(a) { const n = norm(a); if (!(n > 1e-12)) throw new Error('The direction has zero length.'); return mul(a, 1 / n); }
const DEG = Math.PI / 180;

/** Mean position of the atoms `indices`. */
export function centroid(positions, indices) {
  if (!indices.length) throw new Error('Select atoms first.');
  const s = indices.reduce((acc, i) => add(acc, positions[i]), [0, 0, 0]);
  return mul(s, 1 / indices.length);
}

/** 3×3 rotation matrix for `angleDeg` about the unit vector `axis` (right-handed: counter-clockwise looking down the axis). */
export function rotationMatrix(axis, angleDeg) {
  const [x, y, z] = unit(axis), t = angleDeg * DEG, c = Math.cos(t), s = Math.sin(t), C = 1 - c;
  return [[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]];
}
/** Householder matrix of the mirror whose plane has unit normal `normal`. */
export function mirrorMatrix(normal) {
  const [x, y, z] = unit(normal);
  return [[1 - 2 * x * x, -2 * x * y, -2 * x * z], [-2 * y * x, 1 - 2 * y * y, -2 * y * z], [-2 * z * x, -2 * z * y, 1 - 2 * z * z]];
}
const apply = (m, v) => [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];

/** Apply a 3×3 matrix about the fixed point `pivot` to the atoms `indices`. */
export function transformAbout(positions, indices, matrix, pivot) {
  return [...new Set(indices)].map(i => [i, add(pivot, apply(matrix, sub(positions[i], pivot)))]);
}

export function translate(positions, indices, v) { return [...new Set(indices)].map(i => [i, add(positions[i], v)]); }

/** Turn the selection by `angleDeg` about the line through `point` along `axis`. */
export function rotateAbout(positions, indices, axis, point, angleDeg) { return transformAbout(positions, indices, rotationMatrix(axis, angleDeg), point); }

/** Move the selection `distance` Å along `axis`. */
export function moveAlong(positions, indices, axis, distance) { return translate(positions, indices, mul(unit(axis), distance)); }

/**
 * Flip the selection on an axis (line through `point` along `axis`):
 *  'turn'   180° turn about the axis;
 *  'mirror' mirror in the plane that contains the axis and `inPlane` (default: any direction ⟂ axis);
 *  'perp'   mirror in the plane through `point` perpendicular to the axis.
 */
export function flip(positions, indices, axis, point, kind, inPlane = null) {
  const a = unit(axis);
  if (kind === 'turn') return rotateAbout(positions, indices, a, point, 180);
  if (kind === 'perp') return transformAbout(positions, indices, mirrorMatrix(a), point);
  if (kind === 'mirror') {
    let n = inPlane ? cross(a, inPlane) : [0, 0, 0];
    if (norm(n) < 1e-8) n = cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);   // inPlane ∥ axis: pick any plane containing the axis
    return transformAbout(positions, indices, mirrorMatrix(n), point);
  }
  throw new Error(`Unknown flip “${kind}”.`);
}

/** Rotation matrix that turns unit vector `from` onto unit vector `to`. */
export function alignMatrix(from, to) {
  const f = unit(from), t = unit(to), c = dot(f, t), axis = cross(f, t);
  if (norm(axis) < 1e-10) {
    if (c > 0) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    return rotationMatrix(cross(f, Math.abs(f[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]), 180);   // opposite: any perpendicular 180° turn
  }
  return rotationMatrix(axis, Math.atan2(norm(axis), c) / DEG);
}
/** Turn the selection about `pivot` so the vector from atom `i` to atom `j` points along `axis`. */
export function alignTo(positions, indices, i, j, axis, pivot = positions[i]) {
  return transformAbout(positions, indices, alignMatrix(sub(positions[j], positions[i]), axis), pivot);
}

// ── Axes ──────────────────────────────────────────────────────────────────────

/** Built-in axes: Cartesian x, y, z and the cell vectors a, b, c (when there is a cell). mat rows or columns? columns are a, b, c. */
export function builtInAxes(mat = null) {
  const list = [{ id: 'x', name: 'x', dir: [1, 0, 0] }, { id: 'y', name: 'y', dir: [0, 1, 0] }, { id: 'z', name: 'z', dir: [0, 0, 1] }];
  if (mat) ['a', 'b', 'c'].forEach((n, k) => { const v = [mat[0][k], mat[1][k], mat[2][k]]; if (norm(v) > 1e-8) list.push({ id: n, name: n, dir: unit(v) }); });
  return list;
}
/** A user axis through p1 and p2. */
export function axisFromPoints(p1, p2, name = 'Axis') { return { name, point: [...p1], dir: unit(sub(p2, p1)), kind: 'points' }; }
/** A user axis along the normal of the plane through three atoms, through their centre. */
export function axisFromPlane(p1, p2, p3, name = 'Axis') {
  const n = cross(sub(p2, p1), sub(p3, p1));
  if (norm(n) < 1e-8) throw new Error('The three atoms are on one line: they do not define a plane.');
  return { name, point: mul(add(add(p1, p2), p3), 1 / 3), dir: unit(n), kind: 'plane' };
}
/** Parse "x y z" (commas or spaces). */
export function parsePoint(text) {
  const v = String(text ?? '').trim().split(/[\s,;]+/).filter(Boolean).map(Number);
  if (v.length !== 3 || v.some(x => !Number.isFinite(x))) throw new Error('Type three numbers: x y z (Å).');
  return v;
}

// ── Dragging (shared by every viewer) ───────────────────────────────────────

/**
 * New positions while dragging the selection with the mouse.
 * mode 'rotate': trackball about the selection centre (0.5° per pixel);
 * mode 'axis':   turn about `axis` through `point` (0.5° per pixel left/right).
 * camera: { right, up, view } unit vectors in world space; dx, dy in screen pixels (y down).
 * snap: optional step in degrees (Shift-drag snaps to it). Returns { moved, angle }.
 */
export function dragTransform(base, indices, { mode, dx, dy, camera, axis = null, point = null, snap = 0, degPerPixel = 0.5 }) {
  if (mode === 'axis') {
    let angle = dx * degPerPixel; if (snap > 0) angle = Math.round(angle / snap) * snap;
    return { moved: rotateAbout(base, indices, axis, point, angle), angle };
  }
  const len = Math.hypot(dx, dy); let angle = len * degPerPixel;
  if (snap > 0) angle = Math.round(angle / snap) * snap;
  if (len < 1e-9 || !angle) return { moved: indices.map(i => [i, [...base[i]]]), angle: 0 };
  const drag = add(mul(camera.right, dx), mul(camera.up, -dy));   // screen drag as a world vector
  const ax = cross(drag, camera.view);                            // the near side follows the mouse
  return { moved: rotateAbout(base, indices, ax, centroid(base, indices), angle), angle };
}

// ── Move settings shared by the toolbar and the viewer ─────────────────────

export const AXIS_COLOURS = ['#f59e0b', '#ec4899', '#14b8a6', '#8b5cf6', '#84cc16', '#ef4444'];
/** The per-viewer move state the toolbar edits and the viewer's drag reads. */
export function defaultMoveState() { return { mode: 'translate', axisId: 'z', axes: [], transStep: 0.1, angleStep: 5, rotateAbout: 'z' }; }

/** The axis an id refers to: { dir, point, name }. Built-in axes pass through the selection centre. */
export function resolveAxis(id, state, mat, positions, indices) {
  const custom = (state?.axes || []).find(a => a.id === id);
  if (custom) return { dir: unit(custom.dir), point: [...custom.point], name: custom.name, custom: true };
  const built = builtInAxes(mat).find(a => a.id === id) || builtInAxes(mat).find(a => a.id === 'z');
  return { dir: built.dir, point: indices.length ? centroid(positions, indices) : [0, 0, 0], name: built.name, custom: false };
}

// ── Drawing an axis in 3D ──────────────────────────────────────────────────

/** Points an axis end can snap to: atoms, midpoints of bonds (pairs closer than maxBond Å) and cell corners. */
export function snapCandidates(positions, mat = null, { maxBond = 2.0, maxAtoms = 1500 } = {}) {
  const out = positions.map((p, i) => ({ pos: [...p], kind: 'atom', index: i }));
  if (positions.length <= maxAtoms) {
    for (let i = 0; i < positions.length; i += 1) for (let j = i + 1; j < positions.length; j += 1) {
      const d = Math.hypot(positions[i][0] - positions[j][0], positions[i][1] - positions[j][1], positions[i][2] - positions[j][2]);
      if (d > 0.4 && d <= maxBond) out.push({ pos: mul(add(positions[i], positions[j]), 0.5), kind: 'bond', index: [i, j] });
    }
  }
  if (mat) for (const f of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]]) {
    out.push({ pos: [0, 1, 2].map(r => mat[r][0] * f[0] + mat[r][1] * f[1] + mat[r][2] * f[2]), kind: 'corner', index: f });
  }
  return out;
}

/**
 * The candidate nearest to the screen point (x, y) within `radius` px; candidates carry screen
 * coordinates sx, sy and a depth (smaller = nearer). Nearer candidates win ties within 2 px.
 */
export function nearestSnap(x, y, candidates, radius = 12) {
  let best = null, bestD = Infinity;
  for (const c of candidates) {
    if (!(c.visible ?? true)) continue;
    const d = Math.hypot(c.sx - x, c.sy - y);
    if (d > radius) continue;
    if (d < bestD - 2 || (Math.abs(d - bestD) <= 2 && best && c.depth < best.depth)) { best = c; bestD = d; }
  }
  return best;
}

/** Shift while drawing: turn `raw` (end − start) onto the nearest built-in direction (±x, y, z, a, b, c), keeping its length along it. */
export function lockDirection(raw, mat = null) {
  if (norm(raw) < 1e-9) return { vec: [0, 0, 0], axis: null };
  let best = null, bestDot = -1;
  for (const a of builtInAxes(mat)) { const d = dot(raw, a.dir) / norm(raw); if (Math.abs(d) > bestDot) { bestDot = Math.abs(d); best = { a, sign: Math.sign(d) || 1 }; } }
  const along = dot(raw, best.a.dir);
  return { vec: mul(best.a.dir, along), axis: `${best.sign < 0 ? '−' : ''}${best.a.name}` };
}

/** A user axis from its two end points (keeps them, so the ends can be edited later). */
export function axisFromEnds(p1, p2, name = 'Axis', kind = 'drawn') { return { ...axisFromPoints(p1, p2, name), p2: [...p2], kind }; }
/** The two end points of any user axis (older axes have only a point and a direction). */
export function axisEnds(axis, length = 4) { return [axis.point, axis.p2 || add(axis.point, mul(unit(axis.dir), length))]; }
