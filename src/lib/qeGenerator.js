import { getAtomicMass } from '../data/elements.js';
import { requireOrdered } from './cifOrdering.js';
import { defaultPseudo, getPseudosForElement } from '../data/pseudos.js';
import { mixedFunctionals } from './pseudoInfo.js';
import { buildCellVectors, getIbravLabel } from './cifSymmetry.js';
import { basisTransform, bandPathForCell, labelName, reciprocal } from './bandPath.js';
import { bandKPointsCard, bandPathError, bandSegments, isBreak } from './bandPathInput.js';
import { qeBravais, qeCelldm, readQEInput } from './structureFormats.js';

export const PROTOCOLS = [
  {
    id: 'relax', name: 'Structural Relaxation',
    desc: 'Optimize atomic positions, with the cell free or kept fixed, until forces (and stresses) converge.',
    tag: 'calculation = "relax"', color: '#00d4ff',
  },
  {
    id: 'scf', name: 'Self-Consistent Field',
    desc: 'Ground state electron density and total energy via DFT self-consistency.',
    tag: 'calculation = "scf"', color: '#7c3aed',
  },
  {
    id: 'dos', name: 'Density of States',
    desc: 'Electronic density of states from non-self-consistent calculation on a dense k-mesh.',
    tag: 'calculation = "nscf" + DOS', color: '#10b981',
  },
  {
    id: 'band', name: 'Band Structure',
    desc: 'Electronic band structure along high-symmetry k-paths in the Brillouin zone.',
    tag: 'calculation = "bands"', color: '#f59e0b',
  },
  {
    id: 'charge', name: 'Charge Density',
    desc: 'Compute and visualize the real-space charge density of the ground state.',
    tag: 'pp.x — charge', color: '#ef4444',
  },
  {
    id: 'bader', name: 'Bader Charge Calculation',
    desc: 'Generate valence and all-electron cube densities for external Bader charge analysis.',
    tag: 'pw.x + pp.x — Bader', color: '#fb7185',
  },
  {
    id: 'phonon', name: 'Vibrational Energy',
    desc: 'Prepare single-q vibrational inputs (Γ by default); full phonon sampling requires external configuration.',
    tag: 'ph.x — DFPT', color: '#ec4899',
  },
];

// ─── Available ibrav options for the UI selector ──────────────────────────────
export const IBRAV_OPTIONS = [
  { value: 0,   label: 'ibrav=0 — Free (CELL_PARAMETERS)' },
  { value: 1,   label: 'ibrav=1 — Simple Cubic (sc)' },
  { value: 2,   label: 'ibrav=2 — FCC' },
  { value: 3,   label: 'ibrav=3 — BCC' },
  { value: 4,   label: 'ibrav=4 — Hexagonal / Trigonal' },
  { value: 5,   label: 'ibrav=5 — Trigonal (Rhombohedral, hex axes)' },
  { value: -5,  label: 'ibrav=-5 — Trigonal (Rhombohedral, rhomb axes)' },
  { value: 6,   label: 'ibrav=6 — Simple Tetragonal' },
  { value: 7,   label: 'ibrav=7 — Body-centred Tetragonal (bct)' },
  { value: 8,   label: 'ibrav=8 — Simple Orthorhombic' },
  { value: 9,   label: 'ibrav=9 — Base-centred Orthorhombic' },
  { value: 10,  label: 'ibrav=10 — Face-centred Orthorhombic' },
  { value: 11,  label: 'ibrav=11 — Body-centred Orthorhombic' },
  { value: 12,  label: 'ibrav=12 — Simple Monoclinic (unique axis c)' },
  { value: -12, label: 'ibrav=-12 — Simple Monoclinic (unique axis b)' },
  { value: 13,  label: 'ibrav=13 — Base-centred Monoclinic (unique axis c)' },
  { value: -13, label: 'ibrav=-13 — Base-centred Monoclinic (unique axis b)' },
  { value: 14,  label: 'ibrav=14 — Triclinic' },
];

// Canonical pw.x smearing keywords from the official INPUT_PW documentation.
// QE also accepts short aliases, but generated files use the descriptive forms.
export const SMEARING_OPTIONS = [
  { value: '"gaussian"', label: 'Gaussian', note: 'Ordinary Gaussian spreading (QE default)' },
  { value: '"methfessel-paxton"', label: 'Methfessel–Paxton', note: 'First-order Methfessel–Paxton spreading' },
  { value: '"marzari-vanderbilt"', label: 'Marzari–Vanderbilt (cold)', note: 'Cold smearing by Marzari, Vanderbilt, De Vita and Payne' },
  { value: '"fermi-dirac"', label: 'Fermi–Dirac', note: 'Fermi–Dirac occupation broadening' },
];

export const OCCUPATION_OPTIONS = [
  { value: '"smearing"', label: 'Smearing', note: 'Default for SCF, especially metals' },
  { value: '"fixed"', label: 'Fixed', note: 'For insulating systems with a gap' },
  { value: '"tetrahedra"', label: 'Tetrahedra (Blöchl)', note: 'Default for DOS NSCF; requires a uniform automatic k-grid' },
];

// ─── Band paths ──────────────────────────────────────────────────────────────
// The path is worked out for the exact cell pw.x will use (any ibrav, also ibrav = 0): the Bravais
// lattice is found from the cell, the standard path of Setyawan & Curtarolo (2010) is taken, and its
// points are rewritten in this input's reciprocal basis (see bandPath.js).

/** Structure as pw.x will build it from the generated input: { A: cell rows (Å), model }. */
function qeStructure(cifData, params = {}) {
  try {
    const model = readQEInput(generateQEInput('bands-scf', cifData, { ...params, kPath: undefined }));
    return { A: [0, 1, 2].map(k => [model.mat[0][k], model.mat[1][k], model.mat[2][k]]), model };
  } catch {
    const m = cifData.mat;
    return { A: [0, 1, 2].map(k => [m[0][k], m[1][k], m[2][k]]), model: null };
  }
}
/** The same, for tools that also need the atoms: { A, model } (model is null when it could not be read back). */
export const bandStructureModel = qeStructure;
/** Cell vectors (rows, Å) that pw.x will build from the generated input. */
export function qeCellVectors(cifData, params = {}) { return qeStructure(cifData, params).A; }

/**
 * How many primitive cells this cell holds: 1 + the number of pure translations inside the cell that map
 * every atom onto an atom of the same element (e.g. 4 for the conventional cell of an FCC crystal).
 */
export function primitiveCellCount(model, tol = 1e-3) {
  if (!model?.mat || !model.atoms?.length) return 1;
  const B = reciprocal([0, 1, 2].map(k => [model.mat[0][k], model.mat[1][k], model.mat[2][k]]));
  const frac = model.atoms.map(a => B.map(b => { const f = b[0] * a.x + b[1] * a.y + b[2] * a.z; return f - Math.floor(f); }));
  const wrap = x => { const y = x - Math.floor(x); return y > 1 - tol ? 0 : y; };
  const key = (el, f) => `${el}|${f.map(x => Math.round(wrap(x) / tol)).join(',')}`;
  const set = new Set(model.atoms.map((a, i) => key(a.el, frac[i])));
  // a site may sit near a rounding edge: also accept the neighbouring bins
  const has = (el, f) => { const w = f.map(wrap); for (const dx of [0, -tol, tol]) for (const dy of [0, -tol, tol]) for (const dz of [0, -tol, tol]) if (set.has(key(el, [w[0] + dx, w[1] + dy, w[2] + dz]))) return true; return false; };
  const counts = {}; model.atoms.forEach(a => { counts[a.el] = (counts[a.el] || 0) + 1; });
  const rare = Object.keys(counts).sort((x, y) => counts[x] - counts[y])[0];
  const i0 = model.atoms.findIndex(a => a.el === rare);
  let n = 1;
  model.atoms.forEach((a, j) => {
    if (j === i0 || a.el !== rare) return;
    const t = frac[j].map((x, k) => x - frac[i0][k]);
    if (model.atoms.every((b, q) => has(b.el, frac[q].map((x, k) => x + t[k])))) n++;
  });
  return n;
}

/** Same vertices, order and breaks as the standard path (the number of points per segment may differ). */
const isStandardPath = (path, standard) => {
  const sign = list => JSON.stringify(list.map((p, i) => [p.label, ...['x', 'y', 'z'].map(k => +(+p[k]).toFixed(6)), i < list.length - 1 && isBreak(p)]));
  return sign(path) === sign(standard);
};

/** Points per segment proportional to its length, about `perSegment` on average (jumps keep weight 1). */
function spreadPoints(kPath, A, perSegment = 20) {
  const B = reciprocal(A);
  const cart = p => [0, 1, 2].map(k => p.x * B[0][k] + p.y * B[1][k] + p.z * B[2][k]);
  const lengths = kPath.map((p, i) => (i < kPath.length - 1 && p.points !== 1 ? Math.hypot(...cart(p).map((v, k) => v - cart(kPath[i + 1])[k])) : 0));
  const used = lengths.filter(Boolean), mean = used.reduce((x, y) => x + y, 0) / (used.length || 1);
  return kPath.map((p, i) => ({ ...p, points: lengths[i] ? Math.max(4, Math.round(perSegment * lengths[i] / mean)) : 1 }));
}

/**
 * Standard band path for the cell pw.x will use. Returns { lattice, variant, name, pathText, kPath, points:[{label, name, x, y, z}] }.
 * `kPath` is ready for K_POINTS crystal_b (crystal coordinates of this input's reciprocal vectors).
 */
export function getSuggestedBandPath(cifData, params = {}) {
  const { A, model } = qeStructure(cifData, params);
  const r = bandPathForCell(A);
  const cells = primitiveCellCount(model);
  return {
    presetId: 'standard', lattice: r.lattice, variant: r.variant, name: r.name, pathText: r.pathText, primitiveCells: cells,
    cellKey: A.map(v => v.map(x => x.toFixed(5)).join(' ')).join(' / '),
    warning: cells > 1 ? `This cell holds ${cells} primitive cells (for example the conventional cell of a centred lattice), so its bands are folded. For a standard band structure use the primitive cell.` : '',
    presetName: `${r.name} (${r.variant}): ${r.pathText}`,
    kPath: spreadPoints(r.kPath, A, Number(params.pointsPerSegment) || 20),
    points: Object.entries(r.points).map(([label, [x, y, z]]) => ({ label, name: labelName(label, r.variant), x, y, z })),
  };
}

const BOHR2ANG = 0.52917720859;
function fmt(v)  { return v.toFixed(8).padStart(14); }
function fmtF(v) { return v.toFixed(8).padStart(14); }

// QE accepts either celldm(1..6) or the more readable A/B/C and cosine
// convention. Keep the generated files in the latter form so lattice lengths
// remain in angstrom, as they appear in the source CIF and in BURAI inputs.
function latticeParametersForIbrav(ibrav, a, b, c, alphaRad, betaRad, gammaRad) {
  const values = {};
  const add = (name, value) => {
    if (Number.isFinite(value)) values[name] = value;
  };

  add('a', a);

  const i = Math.abs(ibrav);
  if ([8, 9, 10, 11, 12, 13, 14].includes(i)) add('b', b);
  if ([4, 6, 7, 8, 9, 10, 11, 12, 13, 14].includes(i)) add('c', c);

  // QE angle names identify the two lattice vectors forming the angle:
  // cosAB = cos(gamma), cosAC = cos(beta), cosBC = cos(alpha).
  if (i === 5 || ibrav === 12 || ibrav === 13 || i === 14) add('cosab', Math.cos(gammaRad));
  if (ibrav === -12 || ibrav === -13 || i === 14) add('cosac', Math.cos(betaRad));
  if (i === 14) add('cosbc', Math.cos(alphaRad));

  return values;
}

function isMetal(sym) {
  const metals = [
    'Li','Be','Na','Mg','Al','K','Ca','Sc','Ti','V','Cr','Mn','Fe','Co','Ni','Cu','Zn',
    'Rb','Sr','Y','Zr','Nb','Mo','Tc','Ru','Rh','Pd','Ag','Cd','In','Sn',
    'Cs','Ba','La','Ce','Pr','Nd','Pm','Sm','Eu','Gd','Tb','Dy','Ho','Er','Tm','Yb','Lu',
    'Hf','Ta','W','Re','Os','Ir','Pt','Au','Hg','Tl','Pb','Bi',
  ];
  return metals.includes(sym);
}

/**
 * Atoms as pw.x will see them: Cartesian Å in pw.x's own frame, one atom per site of the cell pw.x builds.
 * Returns { atoms: [{ sym, x, y, z, fx, fy, fz }], cell: rows (Å) | null, note, copies, mismatch }.
 * `copies` = lattice points per given cell. `mismatch` says why the atoms do not repeat with the centred lattice
 * (for example after one atom was replaced): the smaller cell would then change the crystal and must not be used.
 */
export function placeAtoms(atoms, ibrav, latticeParameters, convVecs) {
  const cart = (f, V) => [0, 1, 2].map(k => f[0] * V[0][k] + f[1] * V[1][k] + f[2] * V[2][k]);
  if (!convVecs) return { atoms: atoms.map(at => ({ ...at })), cell: null, note: '' };
  if (!ibrav) {
    return { atoms: atoms.map(at => { const [x, y, z] = cart([at.fx, at.fy, at.fz], convVecs); return { ...at, x, y, z }; }), cell: convVecs, note: '' };
  }
  const m = qeBravais(ibrav, qeCelldm({ ibrav, ...latticeParameters }, ibrav));
  const P = [0, 1, 2].map(k => [m[0][k], m[1][k], m[2][k]]);
  const det = V => V[0][0] * (V[1][1] * V[2][2] - V[1][2] * V[2][1]) - V[0][1] * (V[1][0] * V[2][2] - V[1][2] * V[2][0]) + V[0][2] * (V[1][0] * V[2][1] - V[1][1] * V[2][0]);
  const ratio = Math.abs(det(convVecs) / det(P)), n = Math.round(ratio);
  // QE's conventional vectors in QE's frame: whole-number rows N with (N·P) having the CIF cell's lengths and angles
  const N = Math.abs(ratio - n) < 1e-4 * n ? basisTransform(P, convVecs, 2, n * Math.sign(det(convVecs) * det(P)), { closest: true }) : null;
  if (!N) {
    return { atoms: atoms.map(at => { const [x, y, z] = cart([at.fx, at.fy, at.fz], convVecs); return { ...at, x, y, z }; }), cell: P,
      note: `WARNING: the CIF cell could not be matched to the ibrav = ${ibrav} cell; check the positions or use ibrav = 0.` };
  }
  const C = N.map(row => cart(row, P));
  const B = reciprocal(P), sites = [];
  for (const at of atoms) {
    const [x, y, z] = cart([at.fx, at.fy, at.fz], C);
    const f = B.map(r => { const v = r[0] * x + r[1] * y + r[2] * z; const w = v - Math.floor(v); return w > 1 - 1e-5 ? 0 : w; });
    // compared as distances (Å), so sites near a rounding edge or on a cell face are still recognised
    const site = sites.find(s => Math.hypot(...cart(f.map((v, k) => v - s.f[k] - Math.round(v - s.f[k])), P)) < SAME_SITE);
    if (site) { site.members.push(at); continue; }
    const p = cart(f, P);
    sites.push({ f, members: [at], atom: { ...at, x: p[0], y: p[1], z: p[2] } });
  }
  const out = sites.map(s => s.atom);
  const broken = sites.find(s => s.members.length !== n || s.members.some(m => m.sym !== s.atom.sym || Boolean(m.fixed) !== Boolean(s.atom.fixed)));
  const mismatch = !broken ? null
    : broken.members.some(m => m.sym !== broken.atom.sym) ? `the ${n} copies of one site hold different elements (${[...new Set(broken.members.map(m => m.sym))].join(', ')})`
      : broken.members.length !== n ? `a ${broken.atom.sym} atom does not repeat ${n} times in the cell`
        : `only some copies of a ${broken.atom.sym} atom are fixed`;
  const note = n > 1 ? `${atoms.length} atoms of the conventional cell → ${out.length} in the primitive cell of ibrav = ${ibrav} (${n} lattice points per conventional cell).` : '';
  return { atoms: out, cell: P, note, copies: n, mismatch };
}
const SAME_SITE = 5e-3;   // Å: coordinates rounded to 3–4 decimals in a CIF still count as the same site
const OVERLAP = 0.1;      // Å: closer than any bond, so two atoms are on one position
const VACUUM_GAP = 8;     // Å between atom centres: wider than any layered crystal gap, narrower than usual slab vacuum

/** Cell lengths, angles and vectors (rows, Å) of the structure as given. */
function givenCell(cifData) {
  const { cell } = cifData, sym = cifData.symmetry || null, cp = sym ? sym.cell : null;
  const a = cp ? cp.a : (cell ? cell.a : null), b = cp ? cp.b : (cell ? cell.b : null), c = cp ? cp.c : (cell ? cell.c : null);
  const alphaRad = cp ? cp.alphaRad : (cell ? cell.alpha : Math.PI / 2);
  const betaRad  = cp ? cp.betaRad  : (cell ? cell.beta  : Math.PI / 2);
  const gammaRad = cp ? cp.gammaRad : (cell ? cell.gamma : Math.PI / 2);
  const vecs = (sym && sym.cellVecsAng) ? sym.cellVecsAng : (a && !isNaN(a)) ? buildCellVectors(a, b, c, alphaRad, betaRad, gammaRad) : null;
  return { a, b, c, alphaRad, betaRad, gammaRad, vecs };
}

/** Cells offered for the QE input. */
export const CELL_CHOICES = Object.freeze({ full: 'Full cell', primitive: 'Primitive cell' });
/** Full cell for every calculation, except bands: a full centred cell folds them. */
export const defaultCellChoice = protocol => (String(protocol || '').startsWith('band') ? 'primitive' : 'full');

/**
 * Which cell the QE input gets. The atoms are checked as they are now, so an edit (replace, delete, move, fix) made
 * after the CIF was read is respected.
 *   params.useIbrav === false → ibrav = 0;  params.ibrav (a number) → that lattice, refused if the atoms do not fit it;
 *   params.cellChoice 'full' | 'primitive'; without one, defaultCellChoice(protocol).
 * Returns { ibrav, choice: 'full' | 'primitive' | 'ibrav', placement, latticeParameters, given, primitive: { available, atoms, reason },
 * edited: true when the atoms no longer repeat with the lattice of the file }.
 */
export function resolveQECell(protocol, cifData, params = {}) {
  const given = givenCell(cifData), { atoms } = cifData;
  const lattice = ibrav => (ibrav !== 0 ? latticeParametersForIbrav(ibrav, given.a, given.b, given.c, given.alphaRad, given.betaRad, given.gammaRad) : {});
  const place = ibrav => { const latticeParameters = lattice(ibrav); return { ibrav, latticeParameters, placement: placeAtoms(atoms, ibrav, latticeParameters, given.vecs) }; };
  const detected = cifData.symmetry?.ibrav ?? 0;
  const own = place(detected), centred = own.placement.copies > 1;
  const primitive = centred && !own.placement.mismatch
    ? { available: true, atoms: own.placement.atoms.length, reason: '' }
    : { available: false, atoms: null, reason: centred ? `Primitive cell not available: ${own.placement.mismatch}.` : 'Primitive cell not available: no smaller cell is known for this lattice setting.' };
  const done = (cell, choice) => ({ ...cell, choice, given, primitive, edited: Boolean(own.placement.mismatch) });

  if (params.useIbrav === false) return done(place(0), 'full');
  if (params.ibrav !== undefined && params.ibrav !== null && params.ibrav !== '') {
    const chosen = place(parseInt(params.ibrav));
    if (chosen.placement.mismatch) throw new Error(`ibrav = ${chosen.ibrav} does not fit this structure: ${chosen.placement.mismatch}. Use the full cell (ibrav = 0).`);
    return done(chosen, 'ibrav');
  }
  const choice = params.cellChoice || defaultCellChoice(protocol);
  if (choice === 'primitive') {
    if (!own.placement.mismatch) return done(own, centred ? 'primitive' : 'full');
    if (params.cellChoice) throw new Error(`The primitive cell cannot be used: ${own.placement.mismatch}. Use the full cell.`);
    return done(place(0), 'full');
  }
  // Full cell: the atoms and vectors as given. A file expanded with symmetry operations, or a centred lattice, is written
  // with its own vectors; a plain P1 box keeps its ibrav (the same cell, e.g. ibrav = 1 for a cubic box).
  return done(centred || cifData.symmetryOperationCount > 1 ? place(0) : own, 'full');
}

/**
 * Cell directions with a wide layer that holds no atom: [{ axis: 'c', gap }] (Å, between atom centres, across the layer).
 * One direction = slab, two = wire, three = molecule in a box.
 */
export function vacuumDirections(cifData, limit = VACUUM_GAP) {
  const cell = givenCell(cifData).vecs;
  if (!cell || !cifData.atoms?.length) return [];
  return reciprocal(cell).flatMap((row, i) => {
    const f = cifData.atoms.map(a => { const v = row[0] * a.x + row[1] * a.y + row[2] * a.z; return v - Math.floor(v); }).sort((p, q) => p - q);
    const widest = Math.max(f[0] + 1 - f.at(-1), ...f.slice(1).map((v, k) => v - f[k]));
    const gap = widest / Math.hypot(...row);
    return gap >= limit ? [{ axis: 'abc'[i], gap }] : [];
  });
}

/** Two atoms on one position (Å, periodic), or null. */
export function overlappingAtoms(atoms, cell, limit = OVERLAP) {
  if (!cell) return null;
  const B = reciprocal(cell), f = atoms.map(a => B.map(r => r[0] * a.x + r[1] * a.y + r[2] * a.z));
  for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
    const d = [0, 1, 2].map(k => { const v = f[i][k] - f[j][k]; return v - Math.round(v); });
    if (Math.hypot(...[0, 1, 2].map(k => d[0] * cell[0][k] + d[1] * cell[1][k] + d[2] * cell[2][k])) < limit) return [i, j];
  }
  return null;
}

/**
 * generateQEInput
 *
 * @param {string} protocol  — protocol id ('relax', 'scf', ...)
 * @param {object} cifData   — parsed CIF data (includes cifData.symmetry from parseCIF)
 * @param {object} params    — user-overridable parameters
 *   params.ibrav           — overridden ibrav (number); if undefined, use auto-detected
 *   params.cellChoice      — 'full' (default) or 'primitive' (default for bands); see resolveQECell
 *   params.useIbrav        — boolean; if false, force ibrav=0 / CELL_PARAMETERS
 */
export function generateQEInput(protocol, cifData, params = {}) {
  requireOrdered(cifData);
  const { atoms } = cifData;
  const sym = cifData.symmetry || null;

  const uniqueElems = [...new Set(atoms.map(a => a.sym))];
  const ntyp  = uniqueElems.length;
  const speciesParams = params.speciesParams || {};

  // ── Cell, ibrav and atoms ────────────────────────────────────────────────────
  // For a centred ibrav, pw.x uses the primitive cell: each atom is placed with QE's own conventional vectors (a
  // whole-number combination of its primitive ones) and atoms that are the same site are written once.
  const resolved = resolveQECell(protocol, cifData, params);
  const { ibrav, latticeParameters, placement } = resolved;
  const { a, b, c, alphaRad, betaRad, gammaRad } = resolved.given;
  const cellParams = sym ? sym.cell : null;
  const clash = overlappingAtoms(placement.atoms, placement.cell);
  if (clash) {
    const [p1, p2] = clash.map(i => placement.atoms[i].sym);
    throw new Error(`The QE input was not written: atoms ${clash[0] + 1} (${p1}) and ${clash[1] + 1} (${p2}) are at the same position${resolved.choice === 'ibrav' ? ` with ibrav = ${ibrav}. Use the full cell (ibrav = 0)` : '. Remove or move one of them'}.`);
  }
  const placedAtoms = placement.atoms;
  const nat = placedAtoms.length;

  // ── K-points ──────────────────────────────────────────────────────────────────
  let kpts = (sym && sym.kpts) ? sym.kpts : { kx: 1, ky: 1, kz: 1 };
  if (params.kx !== undefined) kpts = { kx: parseInt(params.kx)||1, ky: parseInt(params.ky)||1, kz: parseInt(params.kz)||1 };

  // ── Cell vectors (for ibrav=0) ────────────────────────────────────────────────
  let cellVecsBohr = (sym && sym.cellVecsBohr) ? sym.cellVecsBohr : null;
  if (!cellVecsBohr && a && !isNaN(a)) {
    const vecsAng = buildCellVectors(a, b, c, alphaRad, betaRad, gammaRad);
    cellVecsBohr = vecsAng.map(v => v.map(x => x / BOHR2ANG));
  }

  // ── Protocol-specific calculation keyword ────────────────────────────────────
  const calcMap = { relax: 'vc-relax', scf: 'scf', 'dos-scf': 'scf', 'dos-nscf': 'nscf', 'bands-scf': 'scf', 'bands-nscf': 'bands', 'charge-scf': 'scf', 'bader-scf': 'scf', band: 'bands', charge: 'scf', phonon: 'scf' };
  const calculation = params.calculation || calcMap[protocol] || 'scf';
  if (!['scf', 'nscf', 'bands', 'relax', 'vc-relax'].includes(calculation)) throw new Error(`Invalid calculation “${calculation}”: use scf, nscf, bands, relax or vc-relax.`);

  const convThr = numericSetting(params, 'conv_thr', '1.0D-7', value => value > 0, 'a number above 0, for example 1.0D-7');
  const mixingBeta = numericSetting(params, 'mixing_beta', '0.5', value => value > 0 && value <= 1, 'a number above 0 and at most 1');
  const scfPolicy = params.scf_must_converge || '';
  if (scfPolicy && !['.true.', '.false.'].includes(scfPolicy)) throw new Error('Invalid scf_must_converge: use .true. or .false.');

  // ── Merged parameter defaults ─────────────────────────────────────────────────
  const p = {
    prefix:       params.prefix        || `'${(cifData.filename || 'structure').replace('.cif','')}_${protocol}'`,
    outdir:       params.outdir        || "'./tmp'",
    pseudo_dir:   params.pseudo_dir    || "'./upf_files'",
    forc_conv_thr:params.forc_conv_thr || '1.0e-3',
    etot_conv_thr:params.etot_conv_thr || '1.0e-4',
    nstep:        params.nstep        || '400',
    ecutwfc:      params.ecutwfc       || '60',
    ecutrho:      params.ecutrho       || '480',
    nspin:        params.nspin         || '2',
    vdw_corr:     params.vdw_corr      || "'dft-d3'",
    occupations:  params.occupations  || "'smearing'",
    smearing:     params.smearing      || "'gaussian'",
    degauss:      params.degauss       || '1.0e-2',
  };

  // ── Comments header ──────────────────────────────────────────────────────────
  let out = `! Generated by Padarthkhoj Tools (cif2qe algorithm)\n`;
  if (protocol === 'dos-scf') {
    out += `! DOS workflow — step 1/3: run this file with pw.x before the NSCF step.\n`;
  } else if (protocol === 'dos-nscf') {
    out += `! DOS workflow — step 2/3: run this file with pw.x after a successful SCF step.\n`;
  } else if (protocol === 'bands-scf') {
    out += `! Bands workflow — step 1/3: converge the charge density with pw.x.\n`;
  } else if (protocol === 'bands-nscf' || protocol === 'band') {
    out += protocol === 'band' ? `! Band path: run this file with pw.x after an SCF run with the same prefix and outdir.\n` : `! Bands workflow — step 2/3: run the non-self-consistent band path with pw.x.\n`;
    try {
      const sug = getSuggestedBandPath(cifData, params);
      const custom = Array.isArray(params.kPath) && !isStandardPath(params.kPath, sug.kPath);
      out += custom
        ? `! K path: edited by hand. The standard path for this cell (${sug.name}, ${sug.variant}) is ${sug.pathText}.\n`
        : `! K path: standard path for this cell, ${sug.name} (${sug.variant}): ${sug.pathText}\n!   Setyawan & Curtarolo, Comput. Mater. Sci. 49, 299 (2010); points written in this input's reciprocal basis.\n`;
      if (sug.warning) out += `! WARNING: ${sug.warning}\n`;
      out += `!   A point with weight 1 before another point is a jump (the path breaks there).\n`;
      out += `!   Check the path for your crystal: symmetry, reciprocal basis and segment coverage. SeeK-path is not run.\n`;
    } catch { out += `! K path: check it against the Brillouin zone of this cell.\n`; }
  } else if (protocol === 'charge-scf') {
    out += `! Charge-density workflow — step 1/2: converge the ground-state density with pw.x.\n`;
  } else if (protocol === 'bader-scf') {
    out += `! Bader workflow — step 1/3: converge the ground-state density with pw.x.\n`;
  }
  if (protocol.startsWith('dos-') || protocol.startsWith('bands-') || protocol.startsWith('charge-') || protocol.startsWith('bader-')) {
    out += `! IMPORTANT: prefix and outdir must remain identical throughout this workflow.\n`;
  }
  out += `! IMPORTANT: verify ecutwfc/ecutrho, pseudopotentials, spin, and k-point convergence for your material.\n`;
  out += `! Defaults are starting values, not converged recommendations. UPF contents and compatibility are not checked.\n`;
  out += `! Verify XC consistency, valence/relativistic treatment, cutoff requirements, and files in pseudo_dir.\n`;
  if (sym) {
    out += `!   Space Group: ${sym.sgName || '–'}\n`;
    out += `!   IT Number:   ${sym.itNumber || '–'}\n`;
    out += `!   Lattice:     ${sym.lattice || '–'}\n`;
    if (a && !isNaN(a))
      out += `!   a=${a.toFixed(4)}  b=${(b||0).toFixed(4)}  c=${(c||0).toFixed(4)}  α=${(cellParams.alpha||90).toFixed(2)}°  β=${(cellParams.beta||90).toFixed(2)}°  γ=${(cellParams.gamma||90).toFixed(2)}°\n`;
    if (resolved.edited) out += `!   The space group and lattice above are those of the original file; the atoms no longer follow them.\n`;
    out += `!   ibrav=${ibrav}${ibrav !== 0 ? ` (${getIbravLabel(ibrav).replace(/^ibrav=\d+\s*—\s*/,'')})` : ' → CELL_PARAMETERS used'}\n`;
    out += `!   Cell written: ${resolved.choice === 'primitive' ? `primitive cell, ${nat} of ${atoms.length} atoms` : `${nat} atoms${nat === atoms.length ? ' (full cell)' : ''}`}\n`;
    if (nat < atoms.length) out += `!   An automatic k mesh is estimated from the full cell; the smaller cell needs a denser mesh for the same accuracy.\n`;
  }
  out += `!\n`;

  // ── &CONTROL ─────────────────────────────────────────────────────────────────
  out += `&CONTROL\n`;
  out += `  calculation   = '${calculation}',\n`;
  out += `  restart_mode  = 'from_scratch',\n`;
  out += `  prefix        = ${p.prefix},\n`;
  out += `  outdir        = ${p.outdir},\n`;
  out += `  pseudo_dir    = ${p.pseudo_dir},\n`;
  out += `  tprnfor       = .true.,\n`;
  out += `  tstress       = .true.,\n`;
  out += `  etot_conv_thr = ${p.etot_conv_thr},\n`;
  out += `  forc_conv_thr = ${p.forc_conv_thr},\n`;
  out += `  nstep         = ${p.nstep},\n`;
  out += `/\n\n`;

  // ── &SYSTEM ───────────────────────────────────────────────────────────────────
  out += `&SYSTEM\n`;
  out += `  ibrav         = ${ibrav},\n`;

  if (ibrav !== 0) {
    Object.entries(latticeParameters).forEach(([name, value]) => {
      out += `  ${name.padEnd(13)} = ${value.toFixed(6)},\n`;
    });
  }

  out += `  nat           = ${nat},\n`;
  out += `  ntyp          = ${ntyp},\n`;
  out += `  ecutwfc       = ${p.ecutwfc},\n`;
  out += `  ecutrho       = ${p.ecutrho},\n`;
  out += `  nspin         = ${p.nspin},\n`;

  if (params.nbnd !== undefined && params.nbnd !== null && params.nbnd !== '') {
    out += `  nbnd          = ${Math.max(1, parseInt(params.nbnd) || nat * 4)},  ! IMPORTANT for NSCF: include enough empty bands\n`;
  }

  if (p.nspin == '2') {
    uniqueElems.forEach((elem, i) => {
      const sp  = speciesParams[elem] || {};
      const val = (sp.mag !== undefined && sp.mag !== '') ? sp.mag : (isMetal(elem) ? '0.2' : '0.0');
      out += `  starting_magnetization(${i+1}) = ${val},\n`;
    });
  }

  out += `  occupations   = ${p.occupations},\n`;
  if (/['"]smearing['"]/i.test(p.occupations)) {
    out += `  smearing      = ${p.smearing},  ! IMPORTANT: choose consistently with the material\n`;
    out += `  degauss       = ${p.degauss},  ! IMPORTANT: convergence-test this broadening\n`;
  } else {
    out += `  ! smearing and degauss are omitted because occupations is not 'smearing'\n`;
  }
  out += `  vdw_corr      = ${p.vdw_corr},\n`;
  if (/['"]dft-d3['"]/i.test(p.vdw_corr)) {
    const vibrational = protocol === 'phonon-scf';
    const threebody = vibrational ? requireTwoBodyD3(params.dftd3_threebody) : d3ThreeBody(params.dftd3_threebody);
    if (threebody) out += `  dftd3_threebody = ${threebody},${vibrational ? '  ! Required: d3hess.x supports two-body D3 derivatives only' : threebody === '.false.' ? '  ! Two-body D3, as the vibrational workflow needs' : ''}\n`;
    if (vibrational) out += `  ! Use a geometry relaxed with the same two-body-D3 model (dftd3_threebody = .false.; pw.x turns the term on by default).\n`;
  }
  if (/['"]xdm['"]/i.test(p.vdw_corr)) {
    out += `  ! For PBE/B86bPBE/PW86PBE/BLYP, QE supplies XDM damping coefficients.\n`;
    if (params.xdm_a1 !== undefined && params.xdm_a1 !== '') {
      out += `  xdm_a1        = ${params.xdm_a1},  ! OPTIONAL advanced override; verify for the chosen functional\n`;
    }
    if (params.xdm_a2 !== undefined && params.xdm_a2 !== '') {
      out += `  xdm_a2        = ${params.xdm_a2},  ! OPTIONAL advanced override in angstrom\n`;
    }
  }
  out += `/\n\n`;

  // ── &ELECTRONS ───────────────────────────────────────────────────────────────
  out += `&ELECTRONS\n`;
  out += `  electron_maxstep = 200,\n`;
  out += `  conv_thr      = ${convThr},\n`;
  out += `  mixing_beta   = ${mixingBeta},\n`;
  if (scfPolicy) out += `  scf_must_converge = ${scfPolicy},\n`;
  out += `  mixing_ndim   = 8,\n`;
  out += `  mixing_mode   = 'plain',\n`;
  out += `  diagonalization = 'david',\n`;
  out += `/\n\n`;

  // ── &IONS / &CELL ─────────────────────────────────────────────────────────────
  if (calculation === 'relax' || calculation === 'vc-relax') {
    out += `&IONS\n  ion_dynamics  = 'bfgs',\n/\n\n`;
  }
  if (calculation === 'vc-relax') {
    out += `&CELL\n  cell_dynamics = 'bfgs',\n/\n\n`;
  }

  // ── ATOMIC_SPECIES ────────────────────────────────────────────────────────────
  const pseudos = uniqueElems.map(elem => [elem, choosePseudo(elem, speciesParams[elem]?.pseudo)]);
  const mixed = mixedFunctionals(pseudos);
  if (mixed) out += `! WARNING: pseudopotentials made with different functionals (from the file names): ${mixed}.\n! pw.x stops with "conflicting values" unless input_dft is set; use one functional for all elements.\n`;
  out += `ATOMIC_SPECIES\n`;
  pseudos.forEach(([elem, pseudo]) => { out += `  ${elem.padEnd(4)} ${getAtomicMass(elem).toFixed(5)}   ${pseudo}\n`; });
  out += `\n`;

  // ── CELL_PARAMETERS (only for ibrav=0) ────────────────────────────────────────
  if (ibrav === 0) {
    const cellVecsAng = (sym && sym.cellVecsAng) ? sym.cellVecsAng : null;
    if (cellVecsAng) {
      out += `CELL_PARAMETERS (angstrom)\n`;
      cellVecsAng.forEach(v => {
        out += `  ${fmtF(v[0])}  ${fmtF(v[1])}  ${fmtF(v[2])}\n`;
      });
    } else if (cellVecsBohr) {
      out += `CELL_PARAMETERS {bohr}\n`;
      cellVecsBohr.forEach(v => {
        out += `  ${fmt(v[0])}  ${fmt(v[1])}  ${fmt(v[2])}\n`;
      });
    } else if (cifData.mat) {
      out += `CELL_PARAMETERS (angstrom)\n`;
      [0,1,2].forEach(i => {
        const row = [cifData.mat[0][i], cifData.mat[1][i], cifData.mat[2][i]];
        out += `  ${fmtF(row[0])}  ${fmtF(row[1])}  ${fmtF(row[2])}\n`;
      });
    }
    out += `\n`;
  }

  // ── K_POINTS ──────────────────────────────────────────────────────────────────
  if (protocol === 'bands-nscf' || protocol === 'band') {
    out += `${bandKPointsCard(Array.isArray(params.kPath) ? params.kPath : getSuggestedBandPath(cifData, params).kPath)}\n`;
  } else {
    out += `K_POINTS automatic\n  ${kpts.kx} ${kpts.ky} ${kpts.kz}   0 0 0\n\n`;
  }

  // ── ATOMIC_POSITIONS ───────────────────────────────────────────────────────────
  const coordFormat = params.coordFormat || 'angstrom';
  // Frozen atoms: if_pos flags 0 0 0 (pw.x then keeps them where they are); written for every atom, as pw.x examples do
  const anyFixed = placedAtoms.some(atom => atom.fixed);
  const flags = atom => (anyFixed ? (atom.fixed ? '   0 0 0' : '   1 1 1') : '');
  if (placement.note) out += `! ${placement.note}\n`;
  if (coordFormat === 'crystal' && placement.cell) {
    const B = reciprocal(placement.cell), wrap = v => { v = ((v % 1) + 1) % 1; return v > 1 - 1e-9 ? 0 : v; };
    out += `ATOMIC_POSITIONS {crystal}\n`;
    placedAtoms.forEach(atom => {
      const f = B.map(r => wrap(r[0] * atom.x + r[1] * atom.y + r[2] * atom.z));
      out += `  ${atom.sym.padEnd(4)} ${fmtF(f[0])}  ${fmtF(f[1])}  ${fmtF(f[2])}${flags(atom)}\n`;
    });
  } else if (placement.cell) {
    out += `ATOMIC_POSITIONS {angstrom}\n`;
    placedAtoms.forEach(atom => { out += `  ${atom.sym.padEnd(4)} ${fmtF(atom.x)}  ${fmtF(atom.y)}  ${fmtF(atom.z)}${flags(atom)}\n`; });
  } else {
    out += `ATOMIC_POSITIONS {crystal}\n`;
    placedAtoms.forEach(atom => { out += `  ${atom.sym.padEnd(4)} ${fmtF(atom.fx)}  ${fmtF(atom.fy)}  ${fmtF(atom.fz)}${flags(atom)}\n`; });
  }
  out += `\n`;

  // ── Protocol-specific comments ───────────────────────────────────────────────
  if (protocol === 'phonon') {
    out += `\n! ─── After SCF: run ph.x ───\n`;
    out += `! &inputph\n!   tr2_ph = 1.0e-14, prefix='pwscf', outdir='./tmp',\n!   epsil = .true., ldisp = .true.,\n!   nq1=4, nq2=4, nq3=4, fildyn='dyn',\n! /\n`;
  }

  return out;
}

function unquote(value) {
  return String(value ?? '').trim().replace(/^['"]|['"]$/g, '');
}

function qeQuote(value) {
  return `'${unquote(value).replace(/'/g, "''")}'`;
}

function safeBaseName(value) {
  const base = String(value || 'structure').replace(/\.cif$/i, '');
  return base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'structure';
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'"'"'`)}'`;
}

/**
 * Generate the complete DOS workflow: SCF, NSCF, dos.x, and a sequential shell runner.
 * All artifacts intentionally share prefix/outdir and a single mutable params object.
 */
export function generateDOSWorkflow(cifData, params = {}) {
  const baseName = safeBaseName(params.baseName || cifData.filename || 'structure');
  const prefix = qeQuote(params.prefix || baseName);
  const outdir = params.outdir || "'./tmp'";
  const autoK = cifData.symmetry?.kpts || { kx: 1, ky: 1, kz: 1 };
  const scfK = {
    kx: Math.max(1, parseInt(params.scfKx ?? params.kx ?? autoK.kx) || 1),
    ky: Math.max(1, parseInt(params.scfKy ?? params.ky ?? autoK.ky) || 1),
    kz: Math.max(1, parseInt(params.scfKz ?? params.kz ?? autoK.kz) || 1),
  };
  const nscfK = {
    kx: Math.max(1, parseInt(params.nscfKx) || scfK.kx * 3),
    ky: Math.max(1, parseInt(params.nscfKy) || scfK.ky * 3),
    kz: Math.max(1, parseInt(params.nscfKz) || scfK.kz * 3),
  };
  const nbnd = Math.max(1, parseInt(params.nbnd) || cifData.atoms.length * 4);

  const shared = {
    ...params,
    baseName,
    prefix,
    outdir,
    scfKx: scfK.kx, scfKy: scfK.ky, scfKz: scfK.kz,
    nscfKx: nscfK.kx, nscfKy: nscfK.ky, nscfKz: nscfK.kz,
    nbnd,
    dosEmin: params.dosEmin ?? '-20.0',
    dosEmax: params.dosEmax ?? '20.0',
    dosDeltaE: params.dosDeltaE ?? '0.01',
    occupations: params.occupations || '"smearing"',
    nscfOccupations: params.nscfOccupations || '"tetrahedra"',
    speciesParams: params.speciesParams || {},
  };

  const scfText = generateQEInput('dos-scf', cifData, {
    ...shared,
    calculation: 'scf',
    occupations: shared.occupations,
    kx: scfK.kx, ky: scfK.ky, kz: scfK.kz,
    nbnd: undefined,
  });
  const nscfText = generateQEInput('dos-nscf', cifData, {
    ...shared,
    calculation: 'nscf',
    occupations: shared.nscfOccupations,
    kx: nscfK.kx, ky: nscfK.ky, kz: nscfK.kz,
    nbnd,
  });

  const dosText = `! Generated by Padarthkhoj Tools\n` +
    `! DOS workflow — step 3/3: run with dos.x only after SCF and NSCF finish successfully.\n` +
    `! IMPORTANT: prefix and outdir must exactly match both pw.x inputs.\n` +
    `! OPTIONAL: Emin/Emax limit the reported energy window; choose values around the states of interest.\n` +
    `! OPTIONAL: DeltaE controls energy-grid spacing; smaller values increase resolution and output size.\n` +
    `&DOS\n` +
    `  prefix = ${prefix},\n` +
    `  outdir = ${outdir},\n` +
    `  fildos = ${qeQuote(`${baseName}.dos`)},\n` +
    `  Emin   = ${shared.dosEmin},\n` +
    `  Emax   = ${shared.dosEmax},\n` +
    `  DeltaE = ${shared.dosDeltaE},\n` +
    `/\n`;

  const names = {
    scf: `${baseName}_scf.in`,
    nscf: `${baseName}_nscf.in`,
    dos: `${baseName}_dos.in`,
    submit: `${baseName}_submit.sh`,
  };
  const submitText = `#!/usr/bin/env bash\n` +
    `# Generated by Padarthkhoj Tools — sequential DOS workflow runner.\n` +
    `# IMPORTANT: run this script where all three input files are present.\n` +
    `# IMPORTANT: pw.x and dos.x must be available on PATH; load your QE module first if needed.\n` +
    `# IMPORTANT: set -o pipefail makes a QE failure stop the workflow even when output is piped through tee.\n` +
    `# OPTIONAL: add mpirun/srun and scheduler directives required by your computing environment.\n` +
    `# CAREFUL: do not run NSCF or DOS using stale data from a different prefix/outdir.\n` +
    `set -euo pipefail\n\n` +
    `pw.x -i ${shellQuote(names.scf)} | tee ${shellQuote(`${baseName}_scf.out`)}\n` +
    `pw.x -i ${shellQuote(names.nscf)} | tee ${shellQuote(`${baseName}_nscf.out`)}\n` +
    `dos.x -i ${shellQuote(names.dos)} | tee ${shellQuote(`${baseName}_dos.out`)}\n`;

  return {
    params: shared,
    files: [
      { filename: names.scf, protocolId: 'dos-scf', text: scfText },
      { filename: names.nscf, protocolId: 'dos-nscf', text: nscfText },
      { filename: names.dos, protocolId: 'dos-post', text: dosText },
      { filename: names.submit, protocolId: 'dos-submit', text: submitText },
    ],
  };
}

/** Generate SCF, band-path pw.x, bands.x, and a sequential runner sharing prefix/outdir. */
export function generateBandsWorkflow(cifData, params = {}) {
  const baseName = safeBaseName(params.baseName || cifData.filename || 'structure');
  const prefix = qeQuote(params.prefix || baseName);
  const outdir = params.outdir || "'./tmp'";
  const autoK = cifData.symmetry?.kpts || { kx: 1, ky: 1, kz: 1 };
  const scfK = {
    kx: Math.max(1, parseInt(params.scfKx ?? params.kx ?? autoK.kx) || 1),
    ky: Math.max(1, parseInt(params.scfKy ?? params.ky ?? autoK.ky) || 1),
    kz: Math.max(1, parseInt(params.scfKz ?? params.kz ?? autoK.kz) || 1),
  };
  const suggested = getSuggestedBandPath(cifData, params);
  // A path written for another cell (ibrav or lattice changed) refers to other reciprocal vectors: start again
  const sameCell = !params.bandCellKey || params.bandCellKey === suggested.cellKey;
  const kPath = (sameCell && Array.isArray(params.kPath) ? params.kPath : suggested.kPath)
    .map(point => ({ ...point }));
  const pathError = bandPathError(kPath);   // an incomplete path gives a draft, and the runner stops before pw.x
  const shared = {
    ...params, baseName, prefix, outdir, kPath, bandPathError: pathError,
    bandPathPreset: suggested.presetId, bandLattice: `${suggested.name} (${suggested.variant})`, bandWarning: suggested.warning, bandPathText: suggested.pathText, bandPoints: suggested.points, bandCellKey: suggested.cellKey, bandPathReset: !sameCell,
    scfKx: scfK.kx, scfKy: scfK.ky, scfKz: scfK.kz,
    occupations: params.occupations || '"smearing"',
    nscfOccupations: params.nscfOccupations || '"smearing"',
    nscfSmearing: params.nscfSmearing || '"gaussian"',
    filband: params.filband || `${baseName}_H1.out`,
    speciesParams: params.speciesParams || {},
  };
  const scfText = generateQEInput('bands-scf', cifData, {
    ...shared, calculation: 'scf', occupations: shared.occupations,
    kx: scfK.kx, ky: scfK.ky, kz: scfK.kz,
  });
  const nscfText = pathError ? `! BAND PATH DRAFT: this file cannot be run yet.\n! ${pathError.replace(/\s+/g, ' ')}\n! Correct the path in the panel; the input is then written here.\n` : generateQEInput('bands-nscf', cifData, {
    ...shared, calculation: 'bands', occupations: shared.nscfOccupations,
    smearing: shared.nscfSmearing, kPath,
  });
  const bandsText = `! Generated by Padarthkhoj Tools\n` +
    `! Run with bands.x after the SCF and band-path pw.x calculations finish.\n` +
    `! IMPORTANT: prefix and outdir must exactly match both pw.x inputs.\n` +
    `&BANDS\n` +
    `  outdir  = ${outdir},\n` +
    `  prefix  = ${prefix},\n` +
    `  filband = ${qeQuote(shared.filband)},\n` +
    `/\n`;
  const names = {
    scf: `${baseName}_scf.in`,
    nscf: `${baseName}_nscf.in`,
    bands: `${baseName}_bands.in`,
    submit: `${baseName}_submit.sh`,
    path: `${baseName}_path.json`,
  };
  // Same format as v1.0.0. v1.0.0 lists every point (crystal), so a vertex between two segments is there twice; here it is one shared row.
  const pathText = JSON.stringify({
    format: 'padarthkhoj-band-path', version: 1, ready: !pathError, message: pathError,
    basis: 'Fractional reciprocal coordinates of the QE calculation cell; verify the SCF cell setting.',
    source: isStandardPath(kPath, suggested.kPath) ? 'standard' : 'manual', lattice: `${suggested.name} (${suggested.variant})`, sampling: 'crystal_b',
    vertices: kPath, ...(pathError ? { totalPoints: 0, segments: [] } : bandSegments(kPath)),
    plotting: 'Zero-based row indices, both endpoints included. Connected segments share their common row. Plot each segment separately; do not connect branches.',
  }, null, 2) + '\n';
  const submitText = `#!/usr/bin/env bash\n` +
    `# Generated by Padarthkhoj Tools — sequential Bands workflow runner.\n` +
    `# IMPORTANT: run this script where all three input files are present.\n` +
    `# IMPORTANT: pw.x and bands.x must be available on PATH; load your QE module first if needed.\n` +
    `# IMPORTANT: set -o pipefail makes a QE failure stop the workflow even when output is piped through tee.\n` +
    `# OPTIONAL: add mpirun/srun and scheduler directives required by your computing environment.\n` +
    `# CAREFUL: do not reuse stale data from another prefix/outdir.\n` +
    `set -euo pipefail\n\n` +
    (pathError ? `echo 'The band path is not complete. Correct it in Padarthkhoj Tools before running this workflow.' >&2\nexit 2\n\n` : '') +
    `pw.x -i ${shellQuote(names.scf)} | tee ${shellQuote(`${baseName}_scf.out`)}\n` +
    `pw.x -i ${shellQuote(names.nscf)} | tee ${shellQuote(`${baseName}_nscf.out`)}\n` +
    `bands.x -i ${shellQuote(names.bands)} | tee ${shellQuote(`${baseName}_bands.out`)}\n`;
  return {
    params: shared,
    files: [
      { filename: names.scf, protocolId: 'bands-scf', text: scfText },
      { filename: names.nscf, protocolId: 'bands-nscf', text: nscfText },
      { filename: names.bands, protocolId: 'bands-post', text: bandsText },
      { filename: names.submit, protocolId: 'bands-submit', text: submitText },
      { filename: names.path, protocolId: 'bands-path', text: pathText },
    ],
  };
}

/** Generate an SCF input, pp.x charge-density input, and sequential runner. */
export function generateChargeWorkflow(cifData, params = {}) {
  const baseName = safeBaseName(params.baseName || cifData.filename || 'structure');
  const prefix = qeQuote(params.prefix || baseName);
  const outdir = params.outdir || "'./tmp'";
  const autoK = cifData.symmetry?.kpts || { kx: 1, ky: 1, kz: 1 };
  const scfK = {
    kx: Math.max(1, parseInt(params.scfKx ?? params.kx ?? autoK.kx) || 1),
    ky: Math.max(1, parseInt(params.scfKy ?? params.ky ?? autoK.ky) || 1),
    kz: Math.max(1, parseInt(params.scfKz ?? params.kz ?? autoK.kz) || 1),
  };
  const shared = {
    ...params, baseName, prefix, outdir,
    scfKx: scfK.kx, scfKy: scfK.ky, scfKz: scfK.kz,
    occupations: params.occupations || '"smearing"',
    chargeFilplot: params.chargeFilplot || baseName,
    chargePlotNum: params.chargePlotNum ?? '0',
    chargeNfile: params.chargeNfile ?? '1',
    chargeIflag: params.chargeIflag ?? '3',
    chargeOutputFormat: params.chargeOutputFormat ?? '6',
    chargeFileout: params.chargeFileout || `${baseName}.cube`,
    speciesParams: params.speciesParams || {},
  };
  const scfText = generateQEInput('charge-scf', cifData, {
    ...shared, calculation: 'scf', kx: scfK.kx, ky: scfK.ky, kz: scfK.kz,
  });
  const chargeText = `! Generated by Padarthkhoj Tools\n` +
    `! Charge-density workflow — step 2/2: run with pp.x after SCF finishes successfully.\n` +
    `! IMPORTANT: prefix and outdir must exactly match the pw.x SCF input.\n` +
    `! plot_num=0 selects total electron density; output_format=6 writes a Gaussian cube file.\n` +
    `&INPUTPP\n` +
    `  prefix   = ${prefix},\n` +
    `  outdir   = ${outdir},\n` +
    `  filplot  = ${qeQuote(shared.chargeFilplot)},\n` +
    `  plot_num = ${shared.chargePlotNum},\n` +
    `/\n` +
    `&PLOT\n` +
    `  nfile         = ${shared.chargeNfile},\n` +
    `  iflag         = ${shared.chargeIflag},\n` +
    `  output_format = ${shared.chargeOutputFormat},\n` +
    `  fileout       = ${qeQuote(shared.chargeFileout)},\n` +
    `/\n`;
  const names = {
    scf: `${baseName}_scf.in`, charge: `${baseName}_charge.in`, submit: `${baseName}_submit.sh`,
  };
  const submitText = `#!/usr/bin/env bash\n` +
    `# Generated by Padarthkhoj Tools — sequential Charge Density workflow runner.\n` +
    `# IMPORTANT: run this script where both input files are present.\n` +
    `# IMPORTANT: pw.x and pp.x must be available on PATH; load your QE module first if needed.\n` +
    `# OPTIONAL: add mpirun/srun and scheduler directives required by your computing environment.\n` +
    `set -euo pipefail\n\n` +
    `pw.x -i ${shellQuote(names.scf)} | tee ${shellQuote(`${baseName}_scf.out`)}\n` +
    `pp.x -i ${shellQuote(names.charge)} | tee ${shellQuote(`${baseName}_charge.out`)}\n`;
  return {
    params: shared,
    files: [
      { filename: names.scf, protocolId: 'charge-scf', text: scfText },
      { filename: names.charge, protocolId: 'charge-post', text: chargeText },
      { filename: names.submit, protocolId: 'charge-submit', text: submitText },
    ],
  };
}

/** Generate SCF plus all-electron and valence cube inputs used for Bader analysis. */
export function generateBaderWorkflow(cifData, params = {}) {
  const baseName = safeBaseName(params.baseName || cifData.filename || 'structure');
  const prefix = qeQuote(params.prefix || baseName);
  const outdir = params.outdir || "'./tmp'";
  const autoK = cifData.symmetry?.kpts || { kx: 1, ky: 1, kz: 1 };
  const scfK = {
    kx: Math.max(1, parseInt(params.scfKx ?? params.kx ?? autoK.kx) || 1),
    ky: Math.max(1, parseInt(params.scfKy ?? params.ky ?? autoK.ky) || 1),
    kz: Math.max(1, parseInt(params.scfKz ?? params.kz ?? autoK.kz) || 1),
  };
  const shared = {
    ...params, baseName, prefix, outdir,
    scfKx: scfK.kx, scfKy: scfK.ky, scfKz: scfK.kz,
    occupations: params.occupations || '"smearing"',
    allFilplot: params.allFilplot || `${baseName}_allelec`,
    allFileout: params.allFileout || `${baseName}_allelec.cube`,
    valenceFilplot: params.valenceFilplot || `${baseName}_valence`,
    valenceFileout: params.valenceFileout || `${baseName}_valence.cube`,
    baderNfile: params.baderNfile ?? '1',
    baderIflag: params.baderIflag ?? '3',
    baderOutputFormat: params.baderOutputFormat ?? '6',
    speciesParams: params.speciesParams || {},
  };
  const scfText = generateQEInput('bader-scf', cifData, {
    ...shared, calculation: 'scf', kx: scfK.kx, ky: scfK.ky, kz: scfK.kz,
  });
  const makePPInput = ({ kind, filplot, fileout, plotNum }) => `! Generated by Padarthkhoj Tools\n` +
    `! Bader workflow — ${kind}; run with pp.x after a successful SCF calculation.\n` +
    `! IMPORTANT: prefix and outdir must exactly match the pw.x SCF input.\n` +
    `&INPUTPP\n` +
    `  prefix   = ${prefix},\n` +
    `  outdir   = ${outdir},\n` +
    `  filplot  = ${qeQuote(filplot)},\n` +
    `  plot_num = ${plotNum},\n` +
    `/\n` +
    `&PLOT\n` +
    `  nfile         = ${shared.baderNfile},\n` +
    `  iflag         = ${shared.baderIflag},\n` +
    `  output_format = ${shared.baderOutputFormat},\n` +
    `  fileout       = ${qeQuote(fileout)},\n` +
    `/\n`;
  const allText = makePPInput({ kind: 'all-electron density (plot_num=21)', filplot: shared.allFilplot, fileout: shared.allFileout, plotNum: 21 });
  const valenceText = makePPInput({ kind: 'valence density (plot_num=0)', filplot: shared.valenceFilplot, fileout: shared.valenceFileout, plotNum: 0 });
  const names = {
    scf: `${baseName}_scf.in`,
    all: `${baseName}_allelectron.in`,
    valence: `${baseName}_valenceelectron.in`,
    submit: `${baseName}_submit.sh`,
  };
  const submitText = `#!/usr/bin/env bash\n` +
    `# Generated by Padarthkhoj Tools — sequential Bader density workflow.\n` +
    `# pw.x creates the SCF data; pp.x writes all-electron and valence cube files.\n` +
    `# OPTIONAL: add locally required scheduler, module, mpirun, or srun commands.\n` +
    `set -euo pipefail\n\n` +
    `pw.x -i ${shellQuote(names.scf)} | tee ${shellQuote(`${baseName}_scf.out`)}\n` +
    `pp.x -i ${shellQuote(names.all)} | tee ${shellQuote(`${baseName}_allelectron.out`)}\n` +
    `pp.x -i ${shellQuote(names.valence)} | tee ${shellQuote(`${baseName}_valenceelectron.out`)}\n`;
  return {
    params: shared,
    files: [
      { filename: names.scf, protocolId: 'bader-scf', text: scfText },
      { filename: names.all, protocolId: 'bader-all', text: allText },
      { filename: names.valence, protocolId: 'bader-valence', text: valenceText },
      { filename: names.submit, protocolId: 'bader-submit', text: submitText },
    ],
  };
}

/** A number typed by the user (Fortran D exponents allowed), written as typed; empty = the default; anything else is an error. */
function numericSetting(params, name, fallback, valid, rule) {
  const raw = params[name];
  if (raw === undefined || raw === null || raw === '') return fallback;
  const text = String(raw).trim(), value = Number(text.replace(/d/i, 'e'));
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?$/.test(text) || !Number.isFinite(value) || !valid(value)) throw new Error(`Invalid ${name} “${text}”: use ${rule}.`);
  return text;
}

/** The chosen file, or the starting file when nothing was chosen. A choice outside the catalogue is an error, never replaced. */
function choosePseudo(elem, chosen) {
  const allowed = getPseudosForElement(elem);
  if (chosen !== undefined && !allowed.includes(chosen)) {
    throw new Error(`Invalid pseudopotential selection for ${elem}: choose a filename from this element's catalogue. UPF compatibility must be verified independently.`);
  }
  const pseudo = chosen === undefined ? defaultPseudo(elem) : chosen;
  if (!pseudo) throw new Error(`No allowed pseudopotential is configured for ${elem}`);
  return pseudo;
}

/** '' (QE default: on), '.true.' or '.false.' for the D3 three-body term; anything else is an error. */
function d3ThreeBody(value) {
  if (value === undefined || value === null || value === '') return '';
  const text = String(value).trim();
  if (/^\.?(?:false|f)\.?$/i.test(text)) return '.false.';
  if (/^\.?(?:true|t)\.?$/i.test(text)) return '.true.';
  throw new Error(`dftd3_threebody must be .true. or .false., not “${text}”.`);
}

// d3hess.x has no second derivatives of the D3 three-body term. An unsupported request is refused, not changed
// silently, because that would change the dispersion model.
function requireTwoBodyD3(value) {
  if (value === undefined || value === null || value === false || /^\s*\.(?:false|f)\.\s*$/i.test(String(value))) return '.false.';
  throw new Error('DFT-D3 vibrational workflows require dftd3_threebody=.false.: d3hess.x does not implement three-body second derivatives. Use a consistently relaxed two-body-D3 structure and SCF calculation.');
}

/** Generate SCF, optional D3 Hessian, phonon, dynmat, and sequential runner inputs. */
export function generateVibrationalWorkflow(cifData, params = {}) {
  const baseName = safeBaseName(params.baseName || cifData.filename || 'structure');
  const prefix = qeQuote(params.prefix || baseName);
  const outdir = params.outdir || "'./tmp'";
  const autoK = cifData.symmetry?.kpts || { kx: 1, ky: 1, kz: 1 };
  const scfK = {
    kx: Math.max(1, parseInt(params.scfKx ?? params.kx ?? autoK.kx) || 1),
    ky: Math.max(1, parseInt(params.scfKy ?? params.ky ?? autoK.ky) || 1),
    kz: Math.max(1, parseInt(params.scfKz ?? params.kz ?? autoK.kz) || 1),
  };
  const vdwCorr = params.vdw_corr || '"dft-d3"';
  const usesD3 = /['"]dft-d3['"]/i.test(vdwCorr);
  const shared = {
    ...params, baseName, prefix, outdir, vdw_corr: vdwCorr, usesD3,
    scfKx: scfK.kx, scfKy: scfK.ky, scfKz: scfK.kz,
    occupations: params.occupations || '"smearing"',
    dftd3_threebody: usesD3 ? requireTwoBodyD3(params.dftd3_threebody) : (params.dftd3_threebody ?? '.false.'),
    hessFile: params.hessFile || `${baseName}.hess`,
    hessStep: params.hessStep || '',
    phTr2: params.phTr2 || '1.0d-14',
    dynFile: params.dynFile || `${baseName}.dyn`,
    qx: params.qx ?? '0.00', qy: params.qy ?? '0.00', qz: params.qz ?? '0.00',
    dynAsr: params.dynAsr || 'crystal',
    speciesParams: params.speciesParams || {},
  };
  const scfText = generateQEInput('phonon-scf', cifData, {
    ...shared, calculation: 'scf', kx: scfK.kx, ky: scfK.ky, kz: scfK.kz,
  });
  const hessText = usesD3
    ? `! Generated by Padarthkhoj Tools\n! DFT-D3 Hessian; run with d3hess.x after SCF and before ph.x.\n! Requires dftd3_threebody=.false. and a consistently relaxed two-body-D3 geometry.\n&INPUT\n  outdir = ${outdir},\n  prefix = ${prefix},\n  filhess = ${qeQuote(shared.hessFile)},\n${shared.hessStep ? `  step = ${shared.hessStep},\n` : ''}/\n`
    : `! Generated by Padarthkhoj Tools\n! Hessian stage is not required because vdw_corr is not DFT-D3.\n! The submit script intentionally skips d3hess.x.\n`;
  const phText = `! Generated by Padarthkhoj Tools\n! Run with ph.x after SCF${usesD3 ? ' and d3hess.x' : ''}.\n&INPUTPH\n` +
    `  outdir = ${outdir},\n  prefix = ${prefix},\n  tr2_ph = ${shared.phTr2},\n  fildyn = ${qeQuote(shared.dynFile)},\n` +
    (usesD3 ? `  dftd3_hess = ${qeQuote(shared.hessFile)},\n` : '') +
    `/\n${shared.qx} ${shared.qy} ${shared.qz}\n`;
  const dynText = `! Generated by Padarthkhoj Tools\n! Run with dynmat.x after ph.x.\n&INPUT\n  fildyn = ${qeQuote(shared.dynFile)},\n  asr = ${qeQuote(shared.dynAsr)},\n/\n`;
  const names = {
    scf: `${baseName}_scf.in`, hess: `${baseName}_hess.in`, ph: `${baseName}_ph.in`, dyn: `${baseName}_dyn.in`, submit: `${baseName}_submit.sh`,
  };
  const submitText = `#!/usr/bin/env bash\n# Generated by Padarthkhoj Tools — sequential Vibrational Energy workflow.\n` +
    `# d3hess.x is run only for a DFT-D3 SCF calculation.\n# OPTIONAL: add locally required scheduler, module, mpirun, or srun commands.\nset -euo pipefail\n\n` +
    `pw.x -i ${shellQuote(names.scf)} | tee ${shellQuote(`${baseName}_scf.out`)}\n` +
    (usesD3 ? `d3hess.x -i ${shellQuote(names.hess)} | tee ${shellQuote(`${baseName}_hess.out`)}\n` : `# d3hess.x skipped: SCF vdw_corr is not DFT-D3.\n`) +
    `ph.x -i ${shellQuote(names.ph)} | tee ${shellQuote(`${baseName}_ph.out`)}\n` +
    `dynmat.x -i ${shellQuote(names.dyn)} | tee ${shellQuote(`${baseName}_dyn.out`)}\n`;
  return {
    params: shared,
    files: [
      { filename: names.scf, protocolId: 'phonon-scf', text: scfText },
      { filename: names.hess, protocolId: 'phonon-hess', text: hessText },
      { filename: names.ph, protocolId: 'phonon-ph', text: phText },
      { filename: names.dyn, protocolId: 'phonon-dyn', text: dynText },
      { filename: names.submit, protocolId: 'phonon-submit', text: submitText },
    ],
  };
}

/** Generate a single pw.x calculation input plus a safe submit script. */
export function generatePWWorkflow(protocol, cifData, params = {}) {
  if (protocol !== 'scf' && protocol !== 'relax') throw new Error(`Unsupported pw.x workflow: ${protocol}`);
  const baseName = safeBaseName(params.baseName || cifData.filename || 'structure');
  const autoK = cifData.symmetry?.kpts || { kx: 1, ky: 1, kz: 1 };
  const k = {
    kx: Math.max(1, parseInt(params.kx ?? autoK.kx) || 1),
    ky: Math.max(1, parseInt(params.ky ?? autoK.ky) || 1),
    kz: Math.max(1, parseInt(params.kz ?? autoK.kz) || 1),
  };
  const inputName = `${baseName}_${protocol}.in`;
  const outputName = `${baseName}_${protocol}.out`;
  const shared = {
    ...params, baseName, ...k,
    prefix: params.prefix || qeQuote(`${baseName}_${protocol}`),
    occupations: params.occupations || '"smearing"',
    speciesParams: params.speciesParams || {},
  };
  const inputText = generateQEInput(protocol, cifData, shared);
  const submitText = `#!/usr/bin/env bash\n` +
    `# Generated by Padarthkhoj Tools — ${protocol === 'scf' ? 'SCF' : 'Structural Relaxation'} runner.\n` +
    `# IMPORTANT: pw.x must be available on PATH; load your QE module first if needed.\n` +
    `# OPTIONAL: add locally required scheduler, module, mpirun, or srun commands.\n` +
    `set -euo pipefail\n\n` +
    `pw.x -i ${shellQuote(inputName)} | tee ${shellQuote(outputName)}\n`;
  return {
    params: shared,
    files: [
      { filename: inputName, protocolId: protocol, text: inputText },
      { filename: `${baseName}_submit.sh`, protocolId: `${protocol}-submit`, text: submitText },
    ],
  };
}
