// ─────────────────────────────────────────────────────────────────────────────
// Band-structure paths for the cell a pw.x input actually uses.
//
//   1. Find the Bravais lattice of the cell from its metric (works for any ibrav, also ibrav = 0).
//   2. Build the standard primitive cell and special points of Setyawan & Curtarolo,
//      Comput. Mater. Sci. 49, 299 (2010) — the convention also used by ASE and AFLOW.
//   3. Find the whole-number matrix that turns that standard cell into the input's cell, and
//      rewrite the special points in the input's reciprocal basis (K_POINTS crystal_b).
//
// A point keeps its physical meaning whatever primitive vectors pw.x uses: f_j = k · a_j / 2π.
// ─────────────────────────────────────────────────────────────────────────────

const TOL = 1e-4;   // relative tolerance for lengths, right angles and equal angles

const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const norm = u => Math.hypot(u[0], u[1], u[2]);
const add = (u, v, k = 1) => [u[0] + k * v[0], u[1] + k * v[1], u[2] + k * v[2]];
const scale = (u, k) => [u[0] * k, u[1] * k, u[2] * k];
const det3 = (a, b, c) => dot(a, cross(b, c));
const combo = (n, A) => [0, 1, 2].map(k => n[0] * A[0][k] + n[1] * A[1][k] + n[2] * A[2][k]);
const near = (x, y, tol = TOL) => Math.abs(x - y) <= tol * Math.max(1, Math.abs(x), Math.abs(y));
const ortho = (u, v) => Math.abs(dot(u, v)) <= TOL * norm(u) * norm(v);
const cosAngle = (u, v) => dot(u, v) / (norm(u) * norm(v));

/** Reciprocal vectors (rows, without 2π): b_i · a_j = δ_ij. */
export function reciprocal(A) {
  const V = det3(A[0], A[1], A[2]);
  return [scale(cross(A[1], A[2]), 1 / V), scale(cross(A[2], A[0]), 1 / V), scale(cross(A[0], A[1]), 1 / V)];
}

/** Shorter, nearly orthogonal basis of the same lattice (pairwise Gauss reduction, repeated). */
export function reduce(A) {
  let B = A.map(v => v.slice());
  for (let iter = 0; iter < 100; iter++) {
    let changed = false;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (i === j) continue;
      const k = Math.round(dot(B[i], B[j]) / dot(B[j], B[j]));
      if (k) { B[i] = add(B[i], B[j], -k); changed = true; }
    }
    // also try sums and differences of pairs
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let s of [1, -1]) {
      if (i === j) continue;
      const t = add(B[i], B[j], s);
      if (norm(t) < norm(B[i]) * (1 - 1e-9) && Math.abs(det3(...B.map((v, q) => (q === i ? t : v)))) > 1e-9) { B[i] = t; changed = true; }
    }
    // and the body diagonals b_i ± b_j ± b_k
    for (let i = 0; i < 3; i++) {
      const [j, k] = [0, 1, 2].filter(q => q !== i);
      for (const s1 of [1, -1]) for (const s2 of [1, -1]) {
        const t = add(add(B[i], B[j], s1), B[k], s2);
        if (norm(t) < norm(B[i]) * (1 - 1e-9) && Math.abs(det3(...B.map((v, q) => (q === i ? t : v)))) > 1e-9) { B[i] = t; changed = true; }
      }
    }
    if (!changed) break;
  }
  return B.sort((u, v) => norm(u) - norm(v));
}

/** Is cartesian vector p a lattice vector of A? */
const isLatticeVector = (p, A) => { const R = reciprocal(A); return [0, 1, 2].every(i => { const f = dot(p, R[i]); return Math.abs(f - Math.round(f)) < 1e-5; }); };

// ═════════════════════════════════════════════════════════════════════════════
//  1. Lattice type from the metric
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Bravais lattice of the cell A (rows, Å).
 * Returns { type, p: conventional parameters in the Setyawan–Curtarolo setting } or { type: 'TRI' }.
 */
export function classifyLattice(A) {
  const R = reduce(A), V = Math.abs(det3(...R));
  const vecs = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) {
    if (!i && !j && !k) continue;
    if (i < 0 || (i === 0 && j < 0) || (i === 0 && j === 0 && k < 0)) continue;   // one of ±v
    vecs.push(combo([i, j, k], R));
  }
  vecs.sort((u, v) => norm(u) - norm(v));
  const short = vecs.slice(0, 40);
  const ratio = (u, v, w) => Math.abs(det3(u, v, w)) / V;
  const found = {};
  const keep = (type, p, r) => { if (!found[type] || r < found[type].r) found[type] = { type, p, r }; };

  // Rhombohedral (and the cubic ones that look rhombohedral): three equal vectors, equal angles, primitive
  for (let i = 0; i < short.length; i++) for (let j = i + 1; j < short.length; j++) for (let k = j + 1; k < short.length; k++) {
    let [u, v, w] = [short[i], short[j], short[k]];
    if (!near(norm(u), norm(v)) || !near(norm(u), norm(w))) continue;
    if (!near(ratio(u, v, w), 1)) continue;
    // try sign choices so the three angles are equal
    for (const [sv, sw] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const v2 = scale(v, sv), w2 = scale(w, sw);
      const c1 = cosAngle(u, v2), c2 = cosAngle(u, w2), c3 = cosAngle(v2, w2);
      if (near(c1, c2, 1e-5) && near(c1, c3, 1e-5)) keep('RHL', { a: norm(u), alpha: Math.acos(c1) * 180 / Math.PI }, 1);
    }
  }

  // Orthogonal triples: cubic, tetragonal, orthorhombic
  for (let i = 0; i < short.length; i++) for (let j = i + 1; j < short.length; j++) {
    const u = short[i], v = short[j];
    if (!ortho(u, v)) continue;
    for (let k = j + 1; k < short.length; k++) {
      const w = short[k];
      if (!ortho(u, w) || !ortho(v, w)) continue;
      const r = Math.round(ratio(u, v, w));
      if (!near(ratio(u, v, w), r) || ![1, 2, 4].includes(r)) continue;
      const C = [u, v, w];
      const cen = f => isLatticeVector(combo(f, C), R);
      const I = cen([0.5, 0.5, 0.5]), Fc = cen([0, 0.5, 0.5]) && cen([0.5, 0, 0.5]) && cen([0.5, 0.5, 0]);
      const faces = [[0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]].map(cen);   // A, B, C faces
      const L = [norm(u), norm(v), norm(w)];
      const allEq = near(L[0], L[1]) && near(L[0], L[2]);
      if (allEq) {
        if (r === 1) keep('CUB', { a: L[0] }, r);
        else if (r === 2 && I) keep('BCC', { a: L[0] }, r);
        else if (r === 4 && Fc) keep('FCC', { a: L[0] }, r);
        continue;
      }
      // tetragonal: two equal lengths
      const pair = near(L[0], L[1]) ? [0, 1, 2] : near(L[0], L[2]) ? [0, 2, 1] : near(L[1], L[2]) ? [1, 2, 0] : null;
      if (pair) {
        const a = L[pair[0]], c = L[pair[2]];
        if (r === 1) keep('TET', { a, c }, r);
        else if (r === 2 && I) keep('BCT', { a, c }, r);
        continue;
      }
      // orthorhombic, sorted a < b < c as the convention asks
      const s = [...L].sort((x, y) => x - y);
      if (r === 1) keep('ORC', { a: s[0], b: s[1], c: s[2] }, r);
      else if (r === 2 && I) keep('ORCI', { a: s[0], b: s[1], c: s[2] }, r);
      else if (r === 4 && Fc) keep('ORCF', { a: s[0], b: s[1], c: s[2] }, r);
      else if (r === 2) {
        const f = faces.findIndex(Boolean);
        if (f < 0) continue;
        const inFace = [0, 1, 2].filter(q => q !== f).map(q => L[q]).sort((x, y) => x - y);
        keep('ORCC', { a: inFace[0], b: inFace[1], c: L[f] }, r);
      }
    }
  }

  // Hexagonal: two equal vectors at 120° and a third one perpendicular to both, primitive
  for (let i = 0; i < short.length; i++) for (let j = i + 1; j < short.length; j++) {
    const u = short[i], v = short[j];
    if (!near(norm(u), norm(v)) || !near(Math.abs(cosAngle(u, v)), 0.5, 1e-5)) continue;
    for (let k = 0; k < short.length; k++) {
      const w = short[k];
      if (k === i || k === j || !ortho(u, w) || !ortho(v, w)) continue;
      if (near(ratio(u, v, w), 1)) keep('HEX', { a: norm(u), c: norm(w) }, 1);
    }
  }

  for (const t of ['CUB', 'FCC', 'BCC', 'HEX', 'TET', 'BCT', 'RHL', 'ORC', 'ORCF', 'ORCI', 'ORCC']) if (found[t]) return { type: t, p: found[t].p };

  // Monoclinic: an axis perpendicular to two others. Setyawan–Curtarolo: unique axis a, α < 90°.
  let best = null;
  for (let i = 0; i < short.length; i++) {
    const a = short[i];
    const plane = short.filter(v => ortho(a, v) && norm(cross(a, v)) > 1e-6);
    for (let j = 0; j < plane.length; j++) for (let k = j + 1; k < plane.length; k++) {
      let b = plane[j], c = plane[k];
      const r = Math.round(ratio(a, b, c));
      if (!near(ratio(a, b, c), r) || (r !== 1 && r !== 2)) continue;
      if (Math.abs(cosAngle(b, c)) < TOL) continue;                            // that would be orthorhombic
      if (r === 1) {
        if (norm(b) > norm(c)) [b, c] = [c, b];
        let cosA = cosAngle(b, c); if (cosA < 0) cosA = -cosA;
        const cand = { type: 'MCL', p: { a: norm(a), b: norm(b), c: norm(c), alpha: Math.acos(cosA) * 180 / Math.PI }, r, size: norm(b) + norm(c) };
        if (!best || best.r > 1 || cand.size < best.size - 1e-9) best = cand;
      } else if (!best || best.r === 2) {
        // C-centring on the face holding the unique axis a and b: (a + b)/2 is a lattice vector
        for (const [bb, cc] of [[b, c], [c, b]]) {
          if (!isLatticeVector(scale(add(a, bb), 0.5), R)) continue;
          if (isLatticeVector(scale(add(bb, cc), 0.5), R) || isLatticeVector(scale(add(add(a, bb), cc), 0.5), R)) continue;
          // the convention asks b ≤ c: c + n·b spans the same cell, take the shortest one that is not shorter than b
          let c2 = null;
          for (let n = -4; n <= 4; n++) { const t = add(cc, bb, n); if (norm(t) >= norm(bb) * (1 - 1e-9) && (!c2 || norm(t) < norm(c2) - 1e-9)) c2 = t; }
          let cosA = cosAngle(bb, c2); if (cosA < 0) cosA = -cosA;
          const cand = { type: 'MCLC', p: { a: norm(a), b: norm(bb), c: norm(c2), alpha: Math.acos(cosA) * 180 / Math.PI }, r, size: norm(bb) + norm(c2) };
          if (!best || cand.size < best.size - 1e-9) best = cand;
        }
      }
    }
  }
  if (best) return { type: best.type, p: best.p };
  return { type: 'TRI', p: {} };
}

// ═════════════════════════════════════════════════════════════════════════════
//  2. Standard primitive cells and special points (Setyawan & Curtarolo 2010)
// ═════════════════════════════════════════════════════════════════════════════

const P = (label, x, y, z) => [label, [x, y, z]];
const path = text => text.split(',').map(seg => seg.match(/[A-Z]\d?/g).map(l => l));   // "GXM,RX" → [[G,X,M],[R,X]]

/** Standard primitive vectors (rows), special points (fractions of their reciprocal vectors), path and variant name. */
export function standardBandPath(type, p, Acell = null) {
  const r = Math.PI / 180;
  switch (type) {
    case 'CUB': {
      const { a } = p;
      return { variant: 'CUB', A: [[a, 0, 0], [0, a, 0], [0, 0, a]],
        points: [P('G', 0, 0, 0), P('M', .5, .5, 0), P('R', .5, .5, .5), P('X', 0, .5, 0)], path: path('GXMGRX,MR') };
    }
    case 'FCC': {
      const { a } = p;
      return { variant: 'FCC', A: [[0, a / 2, a / 2], [a / 2, 0, a / 2], [a / 2, a / 2, 0]],
        points: [P('G', 0, 0, 0), P('K', 3 / 8, 3 / 8, 3 / 4), P('L', .5, .5, .5), P('U', 5 / 8, 1 / 4, 5 / 8), P('W', .5, 1 / 4, 3 / 4), P('X', .5, 0, .5)],
        path: path('GXWKGLUWLK,UX') };
    }
    case 'BCC': {
      const { a } = p;
      return { variant: 'BCC', A: [[-a / 2, a / 2, a / 2], [a / 2, -a / 2, a / 2], [a / 2, a / 2, -a / 2]],
        points: [P('G', 0, 0, 0), P('H', .5, -.5, .5), P('P', .25, .25, .25), P('N', 0, 0, .5)], path: path('GHNGPH,PN') };
    }
    case 'TET': {
      const { a, c } = p;
      return { variant: 'TET', A: [[a, 0, 0], [0, a, 0], [0, 0, c]],
        points: [P('G', 0, 0, 0), P('A', .5, .5, .5), P('M', .5, .5, 0), P('R', 0, .5, .5), P('X', 0, .5, 0), P('Z', 0, 0, .5)],
        path: path('GXMGZRAZ,XR,MA') };
    }
    case 'BCT': {
      const { a, c } = p, A = [[-a / 2, a / 2, c / 2], [a / 2, -a / 2, c / 2], [a / 2, a / 2, -c / 2]];
      if (c < a) {
        const e = (1 + c * c / (a * a)) / 4;
        return { variant: 'BCT1', A, points: [P('G', 0, 0, 0), P('M', -.5, .5, .5), P('N', 0, .5, 0), P('P', .25, .25, .25), P('X', 0, 0, .5), P('Z', e, e, -e), P('Z1', -e, 1 - e, e)],
          path: path('GXMGZPNZ1M,XP') };
      }
      const e = (1 + a * a / (c * c)) / 4, z = a * a / (2 * c * c);
      return { variant: 'BCT2', A, points: [P('G', 0, 0, 0), P('N', 0, .5, 0), P('P', .25, .25, .25), P('S', -e, e, e), P('S1', e, 1 - e, -e), P('X', 0, 0, .5), P('Y', -z, z, .5), P('Y1', .5, .5, -z), P('Z', .5, .5, -.5)],
        path: path('GXYSGZS1NPY1Z,XP') };
    }
    case 'ORC': {
      const { a, b, c } = p;
      return { variant: 'ORC', A: [[a, 0, 0], [0, b, 0], [0, 0, c]],
        points: [P('G', 0, 0, 0), P('R', .5, .5, .5), P('S', .5, .5, 0), P('T', 0, .5, .5), P('U', .5, 0, .5), P('X', .5, 0, 0), P('Y', 0, .5, 0), P('Z', 0, 0, .5)],
        path: path('GXSYGZURTZ,YT,UX,SR') };
    }
    case 'ORCF': {
      const { a, b, c } = p, A = [[0, b / 2, c / 2], [a / 2, 0, c / 2], [a / 2, b / 2, 0]];
      const t = 1 / (a * a) - 1 / (b * b) - 1 / (c * c);
      if (Math.abs(t) * a * a < 1e-6 || t > 0) {
        const z = (1 + a * a / (b * b) - a * a / (c * c)) / 4, e = (1 + a * a / (b * b) + a * a / (c * c)) / 4;
        const pts = [P('G', 0, 0, 0), P('A', .5, .5 + z, z), P('A1', .5, .5 - z, 1 - z), P('L', .5, .5, .5), P('T', 1, .5, .5), P('X', 0, e, e), P('X1', 1, 1 - e, 1 - e), P('Y', .5, 0, .5), P('Z', .5, .5, 0)];
        return Math.abs(t) * a * a < 1e-6
          ? { variant: 'ORCF3', A, points: pts, path: path('GYTZGXA1Y,XAZ,LG') }
          : { variant: 'ORCF1', A, points: pts, path: path('GYTZGXA1Y,TX1,XAZ,LG') };
      }
      const e = (1 + a * a / (b * b) - a * a / (c * c)) / 4, f = (1 + c * c / (b * b) - c * c / (a * a)) / 4, d = (1 + b * b / (a * a) - b * b / (c * c)) / 4;
      return { variant: 'ORCF2', A, points: [P('G', 0, 0, 0), P('C', .5, .5 - e, 1 - e), P('C1', .5, .5 + e, e), P('D', .5 - d, .5, 1 - d), P('D1', .5 + d, .5, d), P('L', .5, .5, .5), P('H', 1 - f, .5 - f, .5), P('H1', f, .5 + f, .5), P('X', 0, .5, .5), P('Y', .5, 0, .5), P('Z', .5, .5, 0)],
        path: path('GYCDXGZD1HC,C1Z,XH1,HY,LG') };
    }
    case 'ORCI': {
      const { a, b, c } = p;
      const z = (1 + a * a / (c * c)) / 4, e = (1 + b * b / (c * c)) / 4, d = (b * b - a * a) / (4 * c * c), m = (a * a + b * b) / (4 * c * c);
      return { variant: 'ORCI', A: [[-a / 2, b / 2, c / 2], [a / 2, -b / 2, c / 2], [a / 2, b / 2, -c / 2]],
        points: [P('G', 0, 0, 0), P('L', -m, m, .5 - d), P('L1', m, -m, .5 + d), P('L2', .5 - d, .5 + d, -m), P('R', 0, .5, 0), P('S', .5, 0, 0), P('T', 0, 0, .5), P('W', .25, .25, .25), P('X', -z, z, z), P('X1', z, 1 - z, -z), P('Y', e, -e, e), P('Y1', 1 - e, e, -e), P('Z', .5, .5, -.5)],
        path: path('GXLTWRX1ZGYSW,L1Y,Y1Z') };
    }
    case 'ORCC': {
      const { a, b, c } = p, z = (1 + a * a / (b * b)) / 4;
      return { variant: 'ORCC', A: [[a / 2, -b / 2, 0], [a / 2, b / 2, 0], [0, 0, c]],
        points: [P('G', 0, 0, 0), P('A', z, z, .5), P('A1', -z, 1 - z, .5), P('R', 0, .5, .5), P('S', 0, .5, 0), P('T', -.5, .5, .5), P('X', z, z, 0), P('X1', -z, 1 - z, 0), P('Y', -.5, .5, 0), P('Z', 0, 0, .5)],
        path: path('GXSRAZGYX1A1TY,ZT') };
    }
    case 'HEX': {
      const { a, c } = p;
      return { variant: 'HEX', A: [[a / 2, -a * Math.sqrt(3) / 2, 0], [a / 2, a * Math.sqrt(3) / 2, 0], [0, 0, c]],
        points: [P('G', 0, 0, 0), P('A', 0, 0, .5), P('H', 1 / 3, 1 / 3, .5), P('K', 1 / 3, 1 / 3, 0), P('L', .5, 0, .5), P('M', .5, 0, 0)],
        path: path('GMKGALHA,LM,KH') };
    }
    case 'RHL': {
      const { a, alpha } = p, ca = Math.cos(alpha * r), ch = Math.cos(alpha * r / 2), sh = Math.sin(alpha * r / 2);
      const A = [[a * ch, -a * sh, 0], [a * ch, a * sh, 0], [a * ca / ch, 0, a * Math.sqrt(1 - ca * ca / (ch * ch))]];
      if (alpha < 90) {
        const e = (1 + 4 * ca) / (2 + 4 * ca), n = 3 / 4 - e / 2;
        return { variant: 'RHL1', A, points: [P('G', 0, 0, 0), P('B', e, .5, 1 - e), P('B1', .5, 1 - e, e - 1), P('F', .5, .5, 0), P('L', .5, 0, 0), P('L1', 0, 0, -.5), P('P', e, n, n), P('P1', 1 - n, 1 - n, 1 - e), P('P2', n, n, e - 1), P('Q', 1 - n, n, 0), P('X', n, 0, -n), P('Z', .5, .5, .5)],
          path: path('GLB1,BZGX,QFP1Z,LP') };
      }
      const e = 1 / (2 * Math.tan(alpha * r / 2) ** 2), n = 3 / 4 - e / 2;
      return { variant: 'RHL2', A, points: [P('G', 0, 0, 0), P('F', .5, -.5, 0), P('L', .5, 0, 0), P('P', 1 - n, -n, 1 - n), P('P1', n, n - 1, n - 1), P('Q', e, e, e), P('Q1', 1 - e, -e, -e), P('Z', .5, -.5, .5)],
        path: path('GPZQGFP1Q1LZ') };
    }
    case 'MCL': {
      const { a, b, c, alpha } = p, ca = Math.cos(alpha * r), sa = Math.sin(alpha * r);
      const e = (1 - b * ca / c) / (2 * sa * sa), n = .5 - e * c * ca / b;
      return { variant: 'MCL', A: [[a, 0, 0], [0, b, 0], [0, c * ca, c * sa]],
        points: [P('G', 0, 0, 0), P('A', .5, .5, 0), P('C', 0, .5, .5), P('D', .5, 0, .5), P('D1', .5, 0, -.5), P('E', .5, .5, .5), P('H', 0, e, 1 - n), P('H1', 0, 1 - e, n), P('H2', 0, e, -n), P('M', .5, e, 1 - n), P('M1', .5, 1 - e, n), P('M2', .5, e, -n), P('X', 0, .5, 0), P('Y', 0, 0, .5), P('Y1', 0, 0, -.5), P('Z', .5, 0, 0)],
        path: path('GYHCEM1AXH1,MDZ,YD') };
    }
    case 'MCLC': {
      const { a, b, c, alpha } = p, ca = Math.cos(alpha * r), sa = Math.sin(alpha * r);
      const A = [[a / 2, b / 2, 0], [-a / 2, b / 2, 0], [0, c * ca, c * sa]];
      const B = reciprocal(A), kg = Math.acos(cosAngle(B[0], B[1])) * 180 / Math.PI;
      if (kg >= 90 - 1e-6) {
        const z = (2 - b * ca / c) / (4 * sa * sa), e = .5 + 2 * z * c * ca / b, s = 3 / 4 - a * a / (4 * b * b * sa * sa), f = s + (3 / 4 - s) * b * ca / c;
        const pts = [P('G', 0, 0, 0), P('N', .5, 0, 0), P('N1', 0, -.5, 0), P('F', 1 - z, 1 - z, 1 - e), P('F1', z, z, e), P('F2', -z, -z, 1 - e), P('F3', 1 - z, -z, 1 - e), P('I', f, 1 - f, .5), P('I1', 1 - f, f - 1, .5), P('L', .5, .5, .5), P('M', .5, 0, .5), P('X', 1 - s, s - 1, 0), P('X1', s, 1 - s, 0), P('X2', s - 1, -s, 0), P('Y', .5, .5, 0), P('Y1', -.5, -.5, 0), P('Z', 0, 0, .5)];
        return Math.abs(kg - 90) < 1e-6
          ? { variant: 'MCLC2', A, points: pts, path: path('GYFLI,I1ZF1,NGM') }
          : { variant: 'MCLC1', A, points: pts, path: path('GYFLI,I1ZF1,YX1,XGN,MG') };
      }
      const q = b * ca / c + b * b * sa * sa / (a * a);
      if (q <= 1 + 1e-9) {
        const m = (1 + b * b / (a * a)) / 4, d = b * c * ca / (2 * a * a), z = m - .25 + (1 - b * ca / c) / (4 * sa * sa), e = .5 + 2 * z * c * ca / b, f = 1 + z - 2 * m, s = e - 2 * d;
        const pts = [P('G', 0, 0, 0), P('F', 1 - f, 1 - f, 1 - s), P('F1', f, f - 1, s), P('F2', 1 - f, -f, 1 - s), P('H', z, z, e), P('H1', 1 - z, -z, 1 - e), P('H2', -z, -z, 1 - e), P('I', .5, -.5, .5), P('M', .5, 0, .5), P('N', .5, 0, 0), P('N1', 0, -.5, 0), P('X', .5, -.5, 0), P('Y', m, m, d), P('Y1', 1 - m, -m, -d), P('Y2', -m, -m, -d), P('Y3', m, m - 1, d), P('Z', 0, 0, .5)];
        return Math.abs(q - 1) < 1e-9
          ? { variant: 'MCLC4', A, points: pts, path: path('GYFHZI,H1Y1XGN,MG') }
          : { variant: 'MCLC3', A, points: pts, path: path('GYFHZIF1,H1Y1XGN,MG') };
      }
      const z = (b * b / (a * a) + (1 - b * ca / c) / (sa * sa)) / 4, e = .5 + 2 * z * c * ca / b, m = e / 2 + b * b / (4 * a * a) - b * c * ca / (2 * a * a), n = 2 * m - z;
      const w = (4 * n - 1 - b * b * sa * sa / (a * a)) * c / (2 * b * ca), d = z * c * ca / b + w / 2 - .25, rho = 1 - z * a * a / (b * b);
      return { variant: 'MCLC5', A, points: [P('G', 0, 0, 0), P('F', n, n, w), P('F1', 1 - n, 1 - n, 1 - w), P('F2', n, n - 1, w), P('H', z, z, e), P('H1', 1 - z, -z, 1 - e), P('H2', -z, -z, 1 - e), P('I', rho, 1 - rho, .5), P('I1', 1 - rho, rho - 1, .5), P('L', .5, .5, .5), P('M', .5, 0, .5), P('N', .5, 0, 0), P('N1', 0, -.5, 0), P('X', .5, -.5, 0), P('Y', m, m, d), P('Y1', 1 - m, -m, -d), P('Y2', -m, -m, -d), P('Y3', m, m - 1, d), P('Z', 0, 0, .5)],
        path: path('GYFLI,I1ZHF1,H1Y1XGN,MG') };
    }
    default: {
      // Triclinic: reduced reciprocal cell with all angles > 90° (TRI1a/2a) or all < 90° (TRI1b/2b)
      const Br = reduce(reciprocal(Acell));
      let choice = null;
      for (const s of [[1, 1, 1], [1, 1, -1], [1, -1, 1], [-1, 1, 1]]) {
        const K = Br.map((v, i) => scale(v, s[i]));
        const ang = [[1, 2], [0, 2], [0, 1]].map(([i, j]) => Math.acos(cosAngle(K[i], K[j])) * 180 / Math.PI);
        if (ang.every(x => x > 90 - 1e-9) || ang.every(x => x < 90 + 1e-9)) {
          const obtuse = ang.every(x => x > 90 - 1e-9);
          // order so that kγ (between b1, b2) is the smallest (obtuse) or the largest (acute) angle
          const order = [0, 1, 2].sort((i, j) => (obtuse ? ang[j] - ang[i] : ang[i] - ang[j]));   // angle index = opposite axis
          const Kp = [K[order[0]], K[order[1]], K[order[2]]];
          choice = { K: det3(...Kp) > 0 ? Kp : Kp.map(v => scale(v, -1)), obtuse };
          break;
        }
      }
      if (!choice) {                                                        // not fully reduced (should not happen): keep the reduced cell
        const obtuse = cosAngle(Br[0], Br[1]) < 0;
        choice = { K: det3(...Br) > 0 ? Br : Br.map(v => scale(v, -1)), obtuse };
      }
      const K = choice.K;
      const kg = Math.acos(cosAngle(K[0], K[1])) * 180 / Math.PI;
      const A = reciprocal(K);                                               // real-space vectors dual to K
      const two = Math.abs(kg - 90) < 1e-6;
      if (choice.obtuse) {
        return { variant: two ? 'TRI2a' : 'TRI1a', A, points: [P('G', 0, 0, 0), P('L', .5, .5, 0), P('M', 0, .5, .5), P('N', .5, 0, .5), P('R', .5, .5, .5), P('X', .5, 0, 0), P('Y', 0, .5, 0), P('Z', 0, 0, .5)], path: path('XGY,LGZ,NGM,RG') };
      }
      return { variant: two ? 'TRI2b' : 'TRI1b', A, points: [P('G', 0, 0, 0), P('L', .5, -.5, 0), P('M', 0, 0, .5), P('N', -.5, -.5, .5), P('R', 0, -.5, .5), P('X', 0, -.5, 0), P('Y', .5, 0, 0), P('Z', -.5, 0, .5)], path: path('XGY,LGZ,NGM,RG') };
    }
  }
}

// ═════════════════════════════════════════════════════════════════════════════
//  3. Rewrite in the input's own basis
// ═════════════════════════════════════════════════════════════════════════════

/** Whole-number matrix M with  a_target_i = Σ_j M_ij a_std_j  (up to a rotation) and |det M| = 1 (or det M = wantDet), or null. */
export function basisTransform(Astd, Atarget, range = 3, wantDet = 1, { closest = false } = {}) {
  const G = A => A.map(u => A.map(v => dot(u, v)));
  const Gt = G(Atarget);
  const cands = [];
  for (let i = -range; i <= range; i++) for (let j = -range; j <= range; j++) for (let k = -range; k <= range; k++) if (i || j || k) cands.push({ n: [i, j, k], v: combo([i, j, k], Astd) });
  const rows = [0, 1, 2].map(t => cands.filter(c => near(dot(c.v, c.v), Gt[t][t], 1e-6)));
  let best = null;
  for (const r0 of rows[0]) for (const r1 of rows[1]) {
    if (!near(dot(r0.v, r1.v), Gt[0][1], 1e-6) && Math.abs(dot(r0.v, r1.v) - Gt[0][1]) > 1e-6 * Gt[0][0]) continue;
    for (const r2 of rows[2]) {
      if (Math.abs(dot(r0.v, r2.v) - Gt[0][2]) > 1e-6 * Gt[0][0] || Math.abs(dot(r1.v, r2.v) - Gt[1][2]) > 1e-6 * Gt[0][0]) continue;
      const M = [r0.n, r1.n, r2.n];
      const d = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
      if (!(wantDet === 1 ? Math.abs(d) === 1 : d === wantDet)) continue;
      if (!closest) return M;
      // keep the match that also lines up with the target in space (no needless rotation of the crystal)
      const C = [r0.v, r1.v, r2.v], off = C.reduce((s, v, i) => s + Math.hypot(...v.map((x, k) => x - Atarget[i][k])), 0);
      if (!best || off < best.off - 1e-12) best = { M, off };
      if (off < 1e-9) return M;
    }
  }
  return best ? best.M : null;
}

const LATTICE_NAMES = {
  CUB: 'simple cubic', FCC: 'face-centred cubic', BCC: 'body-centred cubic', TET: 'tetragonal', BCT: 'body-centred tetragonal',
  ORC: 'orthorhombic', ORCF: 'face-centred orthorhombic', ORCI: 'body-centred orthorhombic', ORCC: 'C-centred orthorhombic',
  HEX: 'hexagonal', RHL: 'rhombohedral', MCL: 'monoclinic', MCLC: 'C-centred monoclinic', TRI: 'triclinic',
};
const LABEL_NAMES = { G: 'Γ', S: 'Σ', S1: 'Σ₁' };
/** Display name of a label (G → Γ; Σ is used for S only in BCT2, as in the paper). */
export const labelName = (label, variant) => (label === 'G' ? 'Γ' : variant === 'BCT2' && LABEL_NAMES[label] ? LABEL_NAMES[label] : label.replace(/(\d)$/, d => '₀₁₂₃'[d] || d));

/**
 * Standard band path for a cell (rows, any length unit), written in that cell's reciprocal basis.
 * Returns { lattice, variant, name, points: {label: [f1,f2,f3]}, segments: [[label…]…], pathText,
 *           kPath: [{label, x, y, z, points}] for K_POINTS crystal_b (a jump between segments gets weight 1) }.
 */
export function bandPathForCell(A, { pointsPerSegment = 20 } = {}) {
  const lat = classifyLattice(A);
  const std = standardBandPath(lat.type, lat.p, A);
  const M = basisTransform(std.A, A);
  if (!M) throw new Error(`Could not match the ${LATTICE_NAMES[lat.type]} standard cell to this cell.`);
  // f_target_j = Σ_i M_ji f_std_i
  const points = {};
  for (const [label, f] of std.points) {
    points[label] = M.map(row => {
      const v = row[0] * f[0] + row[1] * f[1] + row[2] * f[2];
      return Math.abs(v) < 1e-12 ? 0 : v;
    });
  }
  const kPath = [];
  std.path.forEach((seg, s) => seg.forEach((label, i) => {
    const last = i === seg.length - 1, jump = last && s < std.path.length - 1, end = last && s === std.path.length - 1;
    const [x, y, z] = points[label];
    kPath.push({ label, x, y, z, points: end ? 1 : jump ? 1 : pointsPerSegment });
  }));
  return {
    lattice: lat.type, variant: std.variant, name: LATTICE_NAMES[lat.type], parameters: lat.p, points,
    segments: std.path, pathText: std.path.map(seg => seg.map(l => labelName(l, std.variant)).join('–')).join(' | '), kPath,
  };
}
