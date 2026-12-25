import * as THREE from 'three';

// ─────────────────────────────────────────────────────────────────────────────
// Compare a structure with a reference: match atoms, compute displacement
// vectors (nearest periodic image) and draw them — coloured glow on moved
// atoms, arrows from the old to the new position, faded unchanged atoms, and
// a marker for atoms that have no partner in the reference (e.g. adsorbates).
// ─────────────────────────────────────────────────────────────────────────────

/** Shortest Cartesian vector from reference atom `r` to atom `a`, using the
 *  target cell for the periodic wrap (works for relax and vc-relax pairs). */
function delta(cif, atom, refAtom) {
  let fx = atom.fx - refAtom.fx, fy = atom.fy - refAtom.fy, fz = atom.fz - refAtom.fz;
  fx -= Math.round(fx); fy -= Math.round(fy); fz -= Math.round(fz);
  const m = cif.mat;
  return [m[0][0] * fx + m[0][1] * fy + m[0][2] * fz, m[1][0] * fx + m[1][1] * fy + m[1][2] * fz, m[2][0] * fx + m[2][1] * fy + m[2][2] * fz];
}

const length = v => Math.hypot(v[0], v[1], v[2]);

/**
 * Compare `cif` with `ref`.
 *  - Same atom count and element order → matched by atom number ("index").
 *  - Otherwise each atom is matched to the nearest unused reference atom of the
 *    same element within `maxMatch` Å ("nearest"); the rest are "new".
 * Returns { mode, atoms:[{ refIndex, vec, d } | null], newAtoms, missing, stats }.
 */
export function compareStructures(cif, ref, { maxMatch = 1.5 } = {}) {
  const sameOrder = cif.atoms.length === ref.atoms.length && cif.atoms.every((atom, i) => atom.sym === ref.atoms[i].sym);
  const atoms = cif.atoms.map(() => null);
  if (sameOrder) {
    cif.atoms.forEach((atom, i) => { const vec = delta(cif, atom, ref.atoms[i]); atoms[i] = { refIndex: i, vec, d: length(vec) }; });
  } else {
    // Greedy global matching: shortest same-element pairs first.
    const candidates = [];
    cif.atoms.forEach((atom, i) => ref.atoms.forEach((refAtom, j) => {
      if (refAtom.sym !== atom.sym) return;
      const vec = delta(cif, atom, refAtom), d = length(vec);
      if (d <= maxMatch) candidates.push({ i, j, vec, d });
    }));
    candidates.sort((p, q) => p.d - q.d);
    const usedRef = new Set();
    candidates.forEach(({ i, j, vec, d }) => {
      if (atoms[i] || usedRef.has(j)) return;
      atoms[i] = { refIndex: j, vec, d }; usedRef.add(j);
    });
  }
  const matchedRef = new Set(atoms.filter(Boolean).map(entry => entry.refIndex));
  const newAtoms = atoms.map((entry, i) => (entry ? -1 : i)).filter(i => i >= 0);
  const missing = ref.atoms.map((_, j) => (matchedRef.has(j) ? -1 : j)).filter(j => j >= 0);
  const ds = atoms.filter(Boolean).map(entry => entry.d);
  const stats = {
    matched: ds.length,
    max: ds.length ? Math.max(...ds) : 0,
    rmsd: ds.length ? Math.sqrt(ds.reduce((sum, d) => sum + d * d, 0) / ds.length) : 0,
  };
  return { mode: sameOrder ? 'index' : 'nearest', atoms, newAtoms, missing, stats };
}

export const movedCount = (result, cutoff) => result.atoms.filter(entry => entry && entry.d >= cutoff).length;

// ── Colour scale: yellow → orange → red ─────────────────────────────────────
const STOPS = [[0, new THREE.Color('#fde047')], [0.5, new THREE.Color('#f97316')], [1, new THREE.Color('#dc2626')]];
export const NEW_ATOM_COLOUR = '#a855f7';
export const SCALE_CSS = 'linear-gradient(90deg, #fde047, #f97316, #dc2626)';

export function displacementColour(d, cutoff, top) {
  const t = Math.max(0, Math.min(1, top > cutoff ? (d - cutoff) / (top - cutoff) : 1));
  for (let k = 1; k < STOPS.length; k++) {
    if (t <= STOPS[k][0]) {
      const [t0, c0] = STOPS[k - 1], [t1, c1] = STOPS[k];
      return c0.clone().lerp(c1, (t - t0) / (t1 - t0));
    }
  }
  return STOPS[STOPS.length - 1][1].clone();
}

// ── 3D overlay ───────────────────────────────────────────────────────────────

function arrow(from, to, colour, headSize) {
  const dir = to.clone().sub(from), len = dir.length();
  const group = new THREE.Group();
  if (len < 1e-6) return group;
  const head = Math.min(headSize, len * 0.45), shaft = len - head, radius = headSize * 0.3;
  const material = new THREE.MeshBasicMaterial({ color: colour, depthTest: false, transparent: true, opacity: 0.95 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, shaft, 10), material);
  body.position.y = shaft / 2;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.3, head, 14), material);
  tip.position.y = shaft + head / 2;
  group.add(body, tip);
  group.position.copy(from);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  group.traverse(object => { object.renderOrder = 998; });
  return group;
}

/** Undo everything drawCompare changed on this viewer. */
export function clearCompare(viewer) {
  const state = viewer.compareState; if (!state) return;
  state.group.traverse(object => { object.geometry?.dispose(); object.material?.dispose(); });
  viewer.scene.remove(state.group);
  viewer.atomMeshes.forEach(mesh => {
    if (mesh.userData.preCompareColour) { mesh.material.color.copy(mesh.userData.preCompareColour); delete mesh.userData.preCompareColour; }
    mesh.material.emissive?.setHex(0x000000); mesh.material.emissiveIntensity = 1;
    mesh.material.transparent = false; mesh.material.opacity = 1; mesh.material.depthWrite = true;
  });
  const bonds = viewer.chemicalBondObject?.material;
  if (bonds) { bonds.transparent = false; bonds.opacity = 1; bonds.depthWrite = true; }
  viewer.compareState = null;
}

/**
 * Draw a comparison on a viewer that shows `cif`.
 * options: { cutoff, top (colour-scale maximum), exaggerate, fade, arrows }
 */
export function drawCompare(viewer, cif, result, { cutoff = 0.1, top = 0.5, exaggerate = 5, fade = true, arrows = true } = {}) {
  clearCompare(viewer);
  const group = new THREE.Group(); group.name = 'compare';
  const centre = viewer.bondCentre || { x: 0, y: 0, z: 0 };
  const size = Math.max(cif.cell?.a || 10, cif.cell?.b || 10, cif.cell?.c || 10);
  const headSize = Math.min(0.55, Math.max(0.28, size * 0.016));
  // With a display supercell, mesh i is copy ⌊i/N⌋ of original atom i mod N.
  const n = result.atoms.length || 1;
  viewer.atomMeshes.forEach((mesh, i) => {
    const entry = result.atoms[i % n], material = mesh.material;
    const tint = colour => {
      // Recolour the atom itself (restored by clearCompare) plus a soft glow,
      // so the highlight is strong even on near-white elements like Pt.
      mesh.userData.preCompareColour = material.color.clone();
      material.color.copy(colour); material.emissive.copy(colour); material.emissiveIntensity = 0.35;
    };
    if (!entry) { tint(new THREE.Color(NEW_ATOM_COLOUR)); return; } // no partner in the reference
    if (entry.d < cutoff) {
      if (fade) { material.transparent = true; material.opacity = 0.22; material.depthWrite = false; }
      return;
    }
    const colour = displacementColour(entry.d, cutoff, top);
    tint(colour);
    if (arrows) {
      const atom = cif.atoms[i], now = new THREE.Vector3(atom.x - centre.x, atom.y - centre.y, atom.z - centre.z);
      const before = now.clone().sub(new THREE.Vector3(...entry.vec).multiplyScalar(exaggerate));
      group.add(arrow(before, now, colour, headSize));
    }
  });
  const bonds = viewer.chemicalBondObject?.material;
  if (bonds && fade) { bonds.transparent = true; bonds.opacity = 0.3; bonds.depthWrite = false; }
  viewer.scene.add(group);
  viewer.compareState = { group, result };
}
