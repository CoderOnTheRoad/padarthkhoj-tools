// ─────────────────────────────────────────────────────────────────────────────
// Structure Image Studio — data model (no three.js here, so it is unit-testable).
//
//   structure ─► displayed atoms (supercell, cell-boundary copies, cuts)
//             ─► bonds (pair rules, hidden pairs/bonds)
//             ─► resolved look of every atom and bond (global → element → atom)
//             ─► polyhedra, colour-by-value, displacement arrows
//
// Atom overrides are keyed by "baseIndex@i,j,k" (original atom + cell image) so
// styles survive changing the supercell or the cut.
// ─────────────────────────────────────────────────────────────────────────────

import { isFull } from './cifOrdering.js';
import { ELEMENTS } from '../data/elements.js';
import { atomColour } from './atomColours.js';
import { isMetal, looksIonic } from './bonding.js';
import { neighbourPairs } from './descriptors.js';
import { defaultKeyStyle } from './elementKey.js';
import { defaultLegend, groupLook, tidyGroups } from './highlightGroups.js';

export const STUDIO_FORMAT = 'padarthkhoj-image-studio';
export const TEMPLATE_FORMAT = 'padarthkhoj-image-template';

export const STYLES = {
  ball: 'Ball & stick',
  stick: 'Stick',
  space: 'Space-filling',
  wire: 'Wireframe',
};

export function defaultGlobal() {
  return {
    style: 'ball', atomScale: 1, bondsVisible: true, bondRadius: 0.11, stickRadius: 0.16, bondScale: 1.15, skipMetalMetal: null,
    bondColourMode: 'split', bondColour: '#9aa3ab',
    finish: 'glossy', outline: { on: false, width: 1, colour: '#111111' }, ao: { on: true, strength: 1 },
    light: 'studio', depthCue: 0,
    background: 'white', backgroundColour: '#ffffff',
    projection: 'ortho', fov: 30,
    cell: { show: true, colour: '#333333', width: 0.025, dashed: false },
    repeat: [1, 1, 1], boundary: true,
    cut: { plane: { on: false, h: 1, k: 1, l: 1, layers: 3, n1: 3, n2: 3, shift: 0 }, height: { on: false, min: 0, max: 10 } },
    polyhedra: { elements: [], opacity: 0.5, edges: true, complete: true },
    colourBy: { mode: 'none', map: 'viridis', min: null, max: null, bar: true, label: '' },
    arrows: { on: false, scale: 3, colour: '#d62728', width: 0.05 },
    focus: { on: false, fade: 0.25 },
    triad: { show: true, corner: 'bl', size: 1 },
    scaleBar: { show: false, length: 5 },
    text: { size: 14, colour: '#111111', bold: false, font: 'arial' },
    highlight: { colour: '#ffcc00' },   // halo of projects from before highlight groups
    groupLegend: defaultLegend(),
    elementKey: defaultKeyStyle(),
  };
}

export function createState() {
  return {
    global: defaultGlobal(), elements: {}, atoms: {}, pairs: {}, bonds: {}, groups: [],
    annotations: { texts: [], measures: [], key: [] }, views: [],
  };
}

const clone = value => JSON.parse(JSON.stringify(value));
export const atomKey = (base, image = [0, 0, 0]) => `${base}@${image.join(',')}`;
export const pairKey = (a, b) => [a, b].sort().join('|');
export const bondKey = (ka, kb) => [ka, kb].sort().join('~');
const covalent = el => ELEMENTS[el]?.r || 1;

// ── Structure normalisation ──────────────────────────────────────────────────

/** From the viewers' cifData ({mat, atoms:[{sym,x,y,z,fx,fy,fz}]}) or a hand-off source. */
export function normaliseStructure(input, name = 'structure') {
  const mat = input.mat || input.lattMat || null;
  const atoms = (input.atoms || []).map(a => {
    const el = a.el || a.element || a.sym;
    let x = a.x ?? a.cx, y = a.y ?? a.cy, z = a.z ?? a.cz;
    let fx = a.fx, fy = a.fy, fz = a.fz;
    if (mat && !Number.isFinite(fx)) [fx, fy, fz] = toFrac(mat, [x, y, z]);
    if (mat && !Number.isFinite(x)) [x, y, z] = toCart(mat, [fx, fy, fz]);
    const occ = a.occupancy ?? a.occ;
    return { el, x: +x, y: +y, z: +z, fx: +fx, fy: +fy, fz: +fz, ...(isFull(occ) ? {} : { occupancy: occ }) };
  }).filter(a => a.el && [a.x, a.y, a.z].every(Number.isFinite));
  if (!atoms.length) throw new Error('No atoms in this structure.');
  return { name, mat: mat ? mat.map(r => r.map(Number)) : null, atoms, ...(input.orderingProblem ? { orderingProblem: input.orderingProblem } : {}) };
}

export function toCart(m, f) { return [0, 1, 2].map(r => m[r][0] * f[0] + m[r][1] * f[1] + m[r][2] * f[2]); }
export function toFrac(m, c) {
  const inv = invert(m);
  return [0, 1, 2].map(r => inv[r][0] * c[0] + inv[r][1] * c[1] + inv[r][2] * c[2]);
}
export function invert(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, -(a * f - c * d) / det], [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
}

// ── Displayed atoms ──────────────────────────────────────────────────────────

/** Atoms to draw: supercell + optional cell-boundary copies, then cuts. */
export function buildDisplayAtoms(structure, g, { repeat = null, boundaryAxes = [0, 1, 2] } = {}) {
  const { atoms, mat } = structure;
  if (!mat) return atoms.map((a, n) => ({ index: n, base: n, image: [0, 0, 0], key: atomKey(n), el: a.el, x: a.x, y: a.y, z: a.z }));
  const rep = (repeat || g.repeat || [1, 1, 1]).map(v => Math.max(1, Math.min(20, Math.round(v) || 1)));
  const tol = 1e-3, out = [];
  for (let n = 0; n < atoms.length; n++) {
    const f0 = [atoms[n].fx, atoms[n].fy, atoms[n].fz].map(v => v - Math.floor(v + 1e-9)); // wrap into [0,1)
    const lo = [0, 0, 0], hi = rep.map(r => r - 1);
    if (g.boundary) boundaryAxes.forEach(k => { if (f0[k] < tol) hi[k] = rep[k]; }); // add the copy on the far face
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) {
      const f = [f0[0] + i, f0[1] + j, f0[2] + k];
      const [x, y, z] = toCart(mat, f);
      out.push({ base: n, image: [i, j, k], key: atomKey(n, [i, j, k]), el: atoms[n].el, x, y, z, f });
    }
  }
  return applyCuts(out, structure, g.cut).map((a, index) => ({ ...a, index }));
}

function applyCuts(list, structure, cut = {}) {
  if (!cut.height?.on) return list;
  return list.filter(a => a.z >= cut.height.min - 1e-6 && a.z <= cut.height.max + 1e-6);
}

// ── Slabs ────────────────────────────────────────────────────────────────────

const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);

/**
 * Re-express a crystal in a cell whose first two vectors lie in the (hkl) plane
 * and whose third vector steps one layer out of it (as VESTA/ASE do for surfaces).
 * Repeating this cell n1 × n2 × layers gives a slab with flat (hkl) faces.
 * `shift` (0–1) moves the cut through the layer to choose the termination.
 * Returns a normalised structure with an extra `slab` description.
 */
export function slabCell(structure, hkl, shift = 0) {
  if (!structure.mat) throw new Error('A slab needs a unit cell.');
  let [h, k, l] = hkl.map(v => Math.round(Number(v) || 0));
  if (!h && !k && !l) throw new Error('Give a plane (h k l) that is not 0 0 0.');
  const g = gcd(gcd(h, k), l); h /= g; k /= g; l /= g;
  const M = structure.mat, R = 8, cand = [];
  for (let u = -R; u <= R; u++) for (let v = -R; v <= R; v++) for (let w = -R; w <= R; w++) {
    if (!u && !v && !w) continue;
    const c = toCart(M, [u, v, w]);
    cand.push({ uvw: [u, v, w], c, len: Math.hypot(...c), dot: h * u + k * v + l * w });
  }
  cand.sort((a, b) => a.len - b.len);
  const inPlane = cand.filter(x => x.dot === 0);
  const v1 = inPlane[0];
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const v2 = inPlane.find(x => Math.hypot(...cross(v1.c, x.c)) > 1e-6 * v1.len * x.len);
  if (!v1 || !v2) throw new Error('Could not find in-plane lattice vectors for this plane.');
  const normal = cross(v1.c, v2.c), nl = Math.hypot(...normal), nHat = normal.map(x => x / nl);
  // Out-of-plane step: h·u + k·v + l·w = ±1, pointing along the normal, as upright as possible.
  const out = cand.filter(x => Math.abs(x.dot) === 1)
    .map(x => ({ ...x, c: x.c.map(v => v * Math.sign(nHat[0] * x.c[0] + nHat[1] * x.c[1] + nHat[2] * x.c[2])), uvw: x.uvw.map(v => v * Math.sign(nHat[0] * x.c[0] + nHat[1] * x.c[1] + nHat[2] * x.c[2])) }))
    .sort((a, b) => {
      const tilt = x => x.len - Math.abs(x.c[0] * nHat[0] + x.c[1] * nHat[1] + x.c[2] * nHat[2]);
      return tilt(a) - tilt(b) || a.len - b.len;
    });
  const v3 = out[0];
  if (!v3) throw new Error('Could not find a stacking vector for this plane.');
  const P = [0, 1, 2].map(r => [v1.uvw[r], v2.uvw[r], v3.uvw[r]]); // columns = new vectors in old fractional units
  const det = Math.round(det3(P));
  if (Math.abs(det) !== 1) throw new Error('Internal: the surface cell is not primitive.');
  const Pi = invert(P);
  const mat = [0, 1, 2].map(r => [0, 1, 2].map(c => M[r][0] * P[0][c] + M[r][1] * P[1][c] + M[r][2] * P[2][c]));
  const wrap = v => { const x = v - Math.floor(v); return x > 1 - 1e-6 ? 0 : x; };
  const atoms = structure.atoms.map(a => {
    const f = [a.fx, a.fy, a.fz];
    const nf = [0, 1, 2].map(r => Pi[r][0] * f[0] + Pi[r][1] * f[1] + Pi[r][2] * f[2]);
    const fz = wrap(wrap(nf[2]) - (Number(shift) || 0));
    const fr = [wrap(nf[0]), wrap(nf[1]), fz];
    const [x, y, z] = toCart(mat, fr);
    return { el: a.el, fx: fr[0], fy: fr[1], fz: fr[2], x, y, z };
  });
  return {
    name: `${structure.name} (${h}${k}${l})`, mat, atoms,
    slab: { hkl: [h, k, l], normal: nHat, inPlane: [v1.uvw, v2.uvw], stack: v3.uvw, layerSpacing: Math.abs(v3.c[0] * nHat[0] + v3.c[1] * nHat[1] + v3.c[2] * nHat[2]) },
  };
}

// ── Bonds ────────────────────────────────────────────────────────────────────

/** Bonds among displayed atoms (spatial hash). Returns [{ a, b, key }] (indices into atoms). */
export function findStudioBonds(atoms, g, pairs = {}) {
  const skipMM = g.skipMetalMetal ?? looksIonic(atoms.map(a => ({ element: a.el })));
  const scale = Math.max(0.2, Number(g.bondScale) || 1.15);
  const elements = [...new Set(atoms.map(a => a.el))];
  const limit = new Map();
  let maxCut = 0;
  elements.forEach(x => elements.forEach(y => {
    const rule = pairs[pairKey(x, y)] || {};
    if (rule.hidden) return;
    if (!rule.max && skipMM && isMetal(x) && isMetal(y)) return;
    const max = Number(rule.max) > 0 ? Number(rule.max) : (covalent(x) + covalent(y)) * scale;
    const min = Number(rule.min) > 0 ? Number(rule.min) : 0.1;
    limit.set(pairKey(x, y), [min, max]);
    maxCut = Math.max(maxCut, max);
  }));
  if (!maxCut) return [];
  const cell = maxCut, grid = new Map();
  const cellOf = a => [Math.floor(a.x / cell), Math.floor(a.y / cell), Math.floor(a.z / cell)];
  atoms.forEach((a, i) => { const c = cellOf(a).join(','); if (!grid.has(c)) grid.set(c, []); grid.get(c).push(i); });
  const bonds = [];
  atoms.forEach((a, i) => {
    const [cx, cy, cz] = cellOf(a);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = grid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!list) continue;
      for (const j of list) {
        if (j <= i) continue;
        const b = atoms[j], lim = limit.get(pairKey(a.el, b.el)); if (!lim) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        if (d >= lim[0] && d <= lim[1]) bonds.push({ a: i, b: j, d, key: bondKey(a.key, b.key) });
      }
    }
  });
  return bonds;
}

// ── Resolved look ────────────────────────────────────────────────────────────

/** Ball-and-stick radius used across the app's viewers. */
export const ballRadius = el => Math.min(covalent(el) * 0.6, 0.8);

export function resolveAtom(atom, state, values = null) {
  const g = state.global, e = state.elements[atom.el] || {}, o = state.atoms[atom.key] || {};
  const style = o.style || e.style || g.style;
  const scale = (o.scale ?? 1) * (e.scale ?? 1) * g.atomScale;
  let radius;
  if (style === 'space') radius = Math.max(0.35, covalent(atom.el) * 1.05) * scale;
  else if (style === 'stick') radius = g.stickRadius * Math.min(1.6, scale);
  else if (style === 'wire') radius = 0.06;
  else radius = ballRadius(atom.el) * scale;
  const group = groupLook(state, o.highlight);
  let colour = group.colour || o.colour || e.colour || atomColour(atom.el);
  if (values && g.colourBy.mode !== 'none' && Number.isFinite(values[atom.index]) && !o.colour && !group.colour) {
    colour = colourMap(g.colourBy.map, values.norm(values[atom.index]));
  }
  let opacity = o.opacity ?? e.opacity ?? 1;
  if (g.focus.on && !o.highlight) opacity = Math.min(opacity, g.focus.fade);
  return {
    style, radius, colour, opacity,
    hidden: Boolean(o.hidden ?? e.hidden ?? false),
    highlight: Boolean(o.highlight), halo: group.halo, label: o.label || '',
  };
}

export function resolveBond(bond, atoms, looks, state) {
  const g = state.global;
  const A = atoms[bond.a], B = atoms[bond.b], la = looks[bond.a], lb = looks[bond.b];
  const override = state.bonds[bond.key] || {}, pair = state.pairs[pairKey(A.el, B.el)] || {};
  if (g.bondsVisible === false || override.hidden || pair.hidden || la.hidden || lb.hidden) return null;
  if (la.style === 'space' && lb.style === 'space') return null;
  const stick = la.style === 'stick' || lb.style === 'stick';
  const wire = la.style === 'wire' && lb.style === 'wire';
  const radius = wire ? 0.035 : stick ? g.stickRadius : g.bondRadius * (pair.width ?? 1) * (override.width ?? 1);
  const single = override.colour || pair.colour || (g.bondColourMode === 'single' ? g.bondColour : null);
  return { radius, colourA: single || la.colour, colourB: single || lb.colour, opacity: Math.min(la.opacity, lb.opacity) };
}

// ── Colour maps ──────────────────────────────────────────────────────────────

export const COLOUR_MAPS = {
  viridis: { label: 'Viridis', stops: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'] },
  plasma: { label: 'Plasma', stops: ['#0d0887', '#7e03a8', '#cc4778', '#f89540', '#f0f921'] },
  coolwarm: { label: 'Blue–white–red (diverging)', stops: ['#3b4cc0', '#8db0fe', '#f2f2f2', '#f49a7b', '#b40426'] },
  bwr: { label: 'Blue–red', stops: ['#2166ac', '#67a9cf', '#d1e5f0', '#fddbc7', '#ef8a62', '#b2182b'] },
  greys: { label: 'Greyscale', stops: ['#f0f0f0', '#bdbdbd', '#737373', '#252525'] },
};

export function colourMap(name, t) {
  const stops = (COLOUR_MAPS[name] || COLOUR_MAPS.viridis).stops;
  const x = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  const p = hexRgb(stops[i]), q = hexRgb(stops[i + 1]);
  return rgbHex(p.map((v, k) => v + (q[k] - v) * f));
}
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgbHex = c => `#${c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/**
 * Per-displayed-atom values for colouring. Returns an array (by display index)
 * with .min/.max/.norm, or null.
 * sources: { reference (normalised structure), userValues (array by base index) }
 */
export function atomValues(mode, structure, atoms, bonds, g, sources = {}) {
  let v;
  if (mode === 'z') v = atoms.map(a => a.z);
  else if (mode === 'cn') {
    const cn = coordinationNumbers(structure, g, sources.pairs);
    v = atoms.map(a => cn[a.base]);
  } else if (mode === 'disp') {
    const d = displacements(structure, sources.reference);
    if (!d) return null;
    v = atoms.map(a => Math.hypot(...d[a.base]));
  } else if (mode === 'values') {
    if (!sources.userValues) return null;
    v = atoms.map(a => sources.userValues[a.base]);
  } else return null;
  const finite = v.filter(Number.isFinite);
  if (!finite.length) return null;
  const min = Number.isFinite(g.colourBy.min) ? g.colourBy.min : Math.min(...finite);
  const max = Number.isFinite(g.colourBy.max) ? g.colourBy.max : Math.max(...finite);
  v.min = min; v.max = max;
  v.norm = x => (max > min ? (x - min) / (max - min) : 0.5);
  return v;
}

/** Coordination numbers of the original atoms, counted over periodic images. */
export function coordinationNumbers(structure, g, pairs = {}) {
  const n = structure.atoms.length, cn = new Array(n).fill(0);
  if (!structure.mat) {
    findStudioBonds(structure.atoms.map((a, i) => ({ ...a, key: String(i) })), g, pairs).forEach(b => { cn[b.a]++; cn[b.b]++; });
    return cn;
  }
  const scale = Math.max(0.2, Number(g.bondScale) || 1.15);
  const skipMM = g.skipMetalMetal ?? looksIonic(structure.atoms.map(a => ({ element: a.el })));
  const els = [...new Set(structure.atoms.map(a => a.el))];
  let cutoff = 0;
  els.forEach(x => els.forEach(y => { const r = pairs[pairKey(x, y)] || {}; cutoff = Math.max(cutoff, r.max > 0 ? r.max : (covalent(x) + covalent(y)) * scale); }));
  neighbourPairs({ mat: structure.mat, atoms: structure.atoms }, cutoff).forEach(({ i, j, d }) => {
    const x = structure.atoms[i].el, y = structure.atoms[j].el, r = pairs[pairKey(x, y)] || {};
    if (r.hidden) return;
    if (!(r.max > 0) && skipMM && isMetal(x) && isMetal(y)) return;
    const max = r.max > 0 ? r.max : (covalent(x) + covalent(y)) * scale, min = r.min > 0 ? r.min : 0.1;
    if (d >= min && d <= max) cn[i]++;
  });
  return cn;
}

/** Cartesian displacement of each atom from a reference (same order), minimum image. */
export function displacements(structure, reference) {
  if (!reference || reference.atoms.length !== structure.atoms.length) return null;
  return structure.atoms.map((a, i) => {
    const r = reference.atoms[i];
    if (structure.mat && Number.isFinite(r.fx)) {
      const df = [a.fx - r.fx, a.fy - r.fy, a.fz - r.fz].map(v => v - Math.round(v));
      return toCart(structure.mat, df);
    }
    return [a.x - r.x, a.y - r.y, a.z - r.z];
  });
}

// ── Polyhedra ────────────────────────────────────────────────────────────────

/** [{ centre, ligands:[indices] }] for the chosen centre elements (≥ 4 ligands). */
export function polyhedraList(atoms, bonds, looks, g, cnBase = null) {
  const centres = new Set(g.polyhedra.elements || []);
  if (!centres.size) return [];
  const nb = atoms.map(() => []);
  bonds.forEach(b => { nb[b.a].push(b.b); nb[b.b].push(b.a); });
  const out = [];
  atoms.forEach((a, i) => {
    if (!centres.has(a.el) || looks[i].hidden) return;
    const ligands = nb[i].filter(j => !centres.has(atoms[j].el));
    if (ligands.length < 4) return;
    if (g.polyhedra.complete && cnBase && ligands.length < cnBase[a.base]) return;
    out.push({ centre: i, ligands });
  });
  return out;
}

// ── Camera directions ────────────────────────────────────────────────────────

/** Cartesian unit vector along a lattice direction [uvw]. */
export function directionVector(mat, uvw) {
  const v = toCart(mat, uvw), n = Math.hypot(...v);
  return v.map(x => x / n);
}
/** Cartesian unit normal of the (hkl) plane. */
export function planeNormal(mat, hkl) {
  const inv = invert(mat);
  const g = [0, 1, 2].map(c => hkl[0] * inv[0][c] + hkl[1] * inv[1][c] + hkl[2] * inv[2][c]);
  const n = Math.hypot(...g);
  return g.map(x => x / n);
}

// ── Selection helpers ────────────────────────────────────────────────────────

export function selectWithin(atoms, selected, radius) {
  const out = new Set(selected);
  const sel = [...selected].map(i => atoms[i]);
  atoms.forEach((a, i) => { if (sel.some(s => Math.hypot(a.x - s.x, a.y - s.y, a.z - s.z) <= radius)) out.add(i); });
  return out;
}
export function selectLayer(atoms, selected, tolerance = 0.5) {
  const zs = [...selected].map(i => atoms[i].z), out = new Set(selected);
  atoms.forEach((a, i) => { if (zs.some(z => Math.abs(a.z - z) <= tolerance)) out.add(i); });
  return out;
}

// ── Templates, project files, history ────────────────────────────────────────

export function buildTemplate(name, state, { includeAtoms = false, includeCamera = null } = {}) {
  return {
    format: TEMPLATE_FORMAT, version: 1, name, created: new Date().toISOString(),
    global: clone(state.global), elements: clone(state.elements), pairs: clone(state.pairs),
    ...(includeAtoms ? { atoms: clone(state.atoms), bonds: clone(state.bonds), groups: clone(state.groups || []), atomCount: includeAtoms } : {}),
    ...(includeCamera ? { camera: clone(includeCamera) } : {}),
  };
}

export function parseTemplate(input) {
  let data = input;
  if (typeof input === 'string') { try { data = JSON.parse(input); } catch { throw new Error('The template file is not valid JSON.'); } }
  if (data?.format !== TEMPLATE_FORMAT || typeof data.global !== 'object') throw new Error('This is not an Image Studio template.');
  return data;
}

/** Apply a template; atom-level styles only when the atom count matches. */
export function applyTemplate(state, template, atomCount) {
  const next = clone(state);
  next.global = mergeDeep(defaultGlobal(), template.global || {});
  next.elements = clone(template.elements || {});
  next.pairs = clone(template.pairs || {});
  if (template.atoms && template.atomCount === atomCount) { next.atoms = clone(template.atoms); next.bonds = clone(template.bonds || {}); next.groups = clone(template.groups || []); }
  return tidyGroups(next);
}

export function mergeDeep(base, extra) {
  const out = clone(base);
  Object.entries(extra || {}).forEach(([k, v]) => {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? mergeDeep(out[k], v) : clone(v);
  });
  return out;
}

export function buildProject(structure, state, camera, extras = {}) {
  return { format: STUDIO_FORMAT, version: 1, created: new Date().toISOString(), structure, state: clone(state), camera, ...extras };
}

export function parseProject(input) {
  let data = input;
  if (typeof input === 'string') { try { data = JSON.parse(input); } catch { throw new Error('The project file is not valid JSON.'); } }
  if (data?.format !== STUDIO_FORMAT) throw new Error('This is not an Image Studio project file.');
  // Version 2 holds several structures; version 1 held one.
  const raw = Array.isArray(data.items) ? data.items : [{ structure: data.structure, state: data.state, camera: data.camera, reference: data.reference, userValues: data.userValues }];
  if (!raw.length || raw.some(it => !it?.structure?.atoms?.length)) throw new Error('This is not an Image Studio project file.');
  const items = raw.map(it => ({ ...it, state: tidyGroups({ ...createState(), ...it.state, global: mergeDeep(defaultGlobal(), it.state?.global || {}) }) }));
  return { ...data, items, active: Math.min(items.length - 1, Math.max(0, data.active | 0)) };
}

export class History {
  constructor(limit = 80) { this.limit = limit; this.past = []; this.future = []; }
  push(snapshot) {
    const s = JSON.stringify(snapshot);
    if (this.past[this.past.length - 1] === s) return;
    this.past.push(s); if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }
  undo(current) { if (this.past.length < 2) return null; this.future.push(this.past.pop()); return JSON.parse(this.past[this.past.length - 1] ?? JSON.stringify(current)); }
  redo() { if (!this.future.length) return null; const s = this.future.pop(); this.past.push(s); return JSON.parse(s); }
  get canUndo() { return this.past.length > 1; }
  get canRedo() { return this.future.length > 0; }
}

// ── Export sizes ─────────────────────────────────────────────────────────────

export const SIZE_PRESETS = {
  single: { label: 'Single column · 8.3 cm', widthCm: 8.3 },
  onehalf: { label: '1.5 column · 12 cm', widthCm: 12 },
  double: { label: 'Double column · 17.1 cm', widthCm: 17.1 },
  slide: { label: 'Slide · 25.4 cm (16:9)', widthCm: 25.4, aspect: 16 / 9 },
  custom: { label: 'Custom size', widthCm: null },
};

export function exportPixels(widthCm, heightCm, dpi) {
  const px = cm => Math.max(16, Math.round(cm / 2.54 * dpi));
  return { width: px(widthCm), height: px(heightCm) };
}

/** Line-by-line value file: "value" per atom, or "index value" (1-based). */
export function parseValues(text, count) {
  const values = new Array(count).fill(NaN);
  const WANTED = /^(charge|value|values|bader|magmom|moment|q)$/i;
  const INDEX_WORD = /^(atom|atoms|index|idx|n|no|nr|ion|site|id)$/i;
  let header = null, column = null, columnName = null, n = 0, found = 0;
  text.split(/\r?\n/).forEach(line => {
    const t = line.trim(); if (!t) return;
    const comment = /^[#%!]/.test(t);
    const words = t.replace(/^[#%!]+/, '').trim().split(/[\s,;:]+/).filter(Boolean);
    const nums = words.map(Number);
    // Heading line (words only): remember it if it names a value column
    if (!nums.some(Number.isFinite)) { if (!header && words.some(w => WANTED.test(w))) header = words; return; }
    if (comment || !Number.isFinite(nums[0])) return; // comments, "VACUUM CHARGE: 0.0" footers
    const indexed = nums.length >= 2 && Number.isInteger(nums[0]) && nums[0] >= 1 && nums[0] <= count;
    if (header && column === null) {
      const k = header.findIndex(w => WANTED.test(w));
      // Headings such as Bader's "# X Y Z CHARGE ..." do not name the leading atom-number column
      column = k + (indexed && !INDEX_WORD.test(header[0]) ? 1 : 0);
      columnName = header[k];
    }
    let v;
    if (column !== null) v = nums[column];
    else if (indexed) v = nums.slice(1).filter(Number.isFinite).at(-1); // "1 Ti 1.52" or "1 1.52"
    else v = nums[0];
    if (!Number.isFinite(v)) return;
    if (indexed) values[nums[0] - 1] = v; else if (n < count) values[n++] = v;
    found++;
  });
  if (!found) throw new Error('No numbers found. Use one value per atom, or "atom-number value" lines.');
  values.columnName = columnName;
  values.lines = found;
  return values;
}
