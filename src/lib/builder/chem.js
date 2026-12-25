// ─────────────────────────────────────────────────────────────────────────────
// Molecules: SMILES → 3D, hydrogens, geometry clean-up, and PubChem search.
//
// Chemistry: OpenChemLib (Sander, Freyss et al., J. Chem. Inf. Model. 55, 460 (2015); github.com/cheminfo/openchemlib-js,
// BSD licence): SMILES parsing, 3D conformers, and the MMFF94s force field (Halgren, J. Comput. Chem. 17, 490 (1996)).
// A force-field geometry is a good starting point for DFT, not a result.
// PubChem: PUG REST (Kim et al., Nucleic Acids Res. 51, D1373 (2023)); 3D conformers when PubChem has them.
// ─────────────────────────────────────────────────────────────────────────────

import { add, covalentRadius, norm, pos, scale, sub, unit, cloneModel, formula } from './core.js';
import { completeShape } from './passivate.js';
import { readMOL } from '../structureFormats.js';

let OCL = null;
/** Provide the OpenChemLib module (browser: chemLoader.js; tests: import + Resources.registerFromNodejs()). */
export const setOCL = m => { OCL = m; };
export const hasOCL = () => Boolean(OCL);
const need = () => { if (!OCL) throw new Error('The chemistry library is still loading.'); return OCL; };

/** Our model (molecule with explicit bonds) → OpenChemLib molecule (V2000 molfile with 3D coordinates). */
export function toMolfile(model) {
  const atoms = model.atoms, bonds = model.bonds || [];
  const pad = (s, n) => String(s).padStart(n);
  let o = `${(model.title || 'molecule').slice(0, 70)}\n  PadarthKhoj 3D\n\n${pad(atoms.length, 3)}${pad(bonds.length, 3)}  0  0  0  0  0  0  0  0999 V2000\n`;
  atoms.forEach(a => { o += `${[a.x, a.y, a.z].map(v => v.toFixed(4).padStart(10)).join('')} ${a.el.padEnd(3)} 0${pad(a.charge ? 4 - a.charge : 0, 3)}  0  0  0  0  0  0  0  0  0  0\n`; });
  bonds.forEach(b => { o += `${pad(b.i + 1, 3)}${pad(b.j + 1, 3)}${pad(b.order || 1, 3)}  0\n`; });
  return `${o}M  END\n`;
}

/** OpenChemLib molecule → our molecule model (atoms, explicit bonds with orders). */
export function fromOCL(mol, title = 'molecule') {
  const atoms = [], bonds = [];
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    const charge = mol.getAtomCharge(i);
    atoms.push({ el: mol.getAtomLabel(i), label: mol.getAtomLabel(i), x: mol.getAtomX(i), y: mol.getAtomY(i), z: mol.getAtomZ(i), ...(charge ? { charge } : {}) });
  }
  for (let b = 0; b < mol.getAllBonds(); b++) bonds.push({ i: mol.getBondAtom(0, b), j: mol.getBondAtom(1, b), order: Math.max(1, mol.getBondOrder(b)) });
  return { title, mat: null, pbc: [false, false, false], atoms, bonds, hiddenBonds: [], notes: [], source: 'builder' };
}

/** 3D molecule from SMILES: hydrogens added, one conformer, MMFF94s minimised. */
export function moleculeFromSmiles(smiles, { title = null, seed = 42 } = {}) {
  const O = need();
  let mol;
  try { mol = O.Molecule.fromSmiles(String(smiles).trim()); } catch { throw new Error(`“${smiles}” is not a SMILES string OpenChemLib can read.`); }
  if (!mol.getAllAtoms()) throw new Error('This SMILES has no atoms.');
  mol.addImplicitHydrogens();
  const conf = new O.ConformerGenerator(seed).getOneConformerAsMolecule(mol);
  if (!conf) throw new Error('No 3D structure could be generated for this molecule.');
  let note = 'Geometry: MMFF94s force field (OpenChemLib) — a starting point; relax it with DFT.';
  try { new O.ForceFieldMMFF94(conf, O.ForceFieldMMFF94.MMFF94S, {}).minimise({ maxIts: 4000 }); } catch { note = 'Geometry: OpenChemLib conformer (MMFF94 has no parameters for this molecule, so it was not minimised).'; }
  const m = fromOCL(conf, title || smiles);
  m.notes = [note];
  return centre(m);
}

/** Centre of the atoms moved to the origin. */
export function centre(model) {
  const c = scale(model.atoms.reduce((s, a) => add(s, pos(a)), [0, 0, 0]), 1 / model.atoms.length);
  return { ...model, atoms: model.atoms.map(a => ({ ...a, x: a.x - c[0], y: a.y - c[1], z: a.z - c[2] })) };
}

/** Bonds of a molecule from distances, all single (when a file has no bond list). */
export function perceiveBonds(model) {
  const bonds = [];
  for (let i = 0; i < model.atoms.length; i++) for (let j = i + 1; j < model.atoms.length; j++) {
    const d = norm(sub(pos(model.atoms[j]), pos(model.atoms[i])));
    if (d > 0.4 && d <= 1.15 * (covalentRadius(model.atoms[i].el) + covalentRadius(model.atoms[j].el))) bonds.push({ i, j, order: 1 });
  }
  return bonds;
}

const VALENCE_OF = { H: 1, B: 3, C: 4, N: 3, O: 2, F: 1, Si: 4, P: 3, S: 2, Cl: 1, Br: 1, I: 1, Se: 2, Ge: 4, As: 3 };

/** Number of hydrogens each atom is missing for its usual valence (bond orders count). */
export function missingHydrogens(model) {
  const bonds = model.bonds || perceiveBonds(model);
  const used = model.atoms.map(() => 0);
  bonds.forEach(b => { used[b.i] += b.order || 1; used[b.j] += b.order || 1; });
  return model.atoms.map((a, i) => { const v = VALENCE_OF[a.el]; if (v === undefined) return 0; return Math.max(0, v + (a.el === 'N' && (a.charge || 0) > 0 ? 1 : 0) - used[i] + (a.charge && a.el !== 'N' ? -Math.abs(a.charge) : 0)); });
}

/**
 * Add hydrogens to fill valences (C 4, N 3, O 2 …, counting bond orders). New H go along the ideal shape:
 * tetrahedral for 4 neighbours, trigonal for 3, linear for 2. Only atoms in `only` when given.
 */
export function addHydrogens(model, { only = null } = {}) {
  const m = cloneModel(model);
  if (!m.bonds) m.bonds = perceiveBonds(m);
  const need = missingHydrogens(m), set = only ? new Set(only) : null;
  let added = 0;
  m.atoms.slice().forEach((a, i) => {
    if (a.el === 'H' || !need[i] || (set && !set.has(i))) return;
    const nbrs = m.bonds.filter(b => b.i === i || b.j === i);
    const vecs = nbrs.map(b => sub(pos(m.atoms[b.i === i ? b.j : b.i]), pos(a)));
    const multiple = nbrs.some(b => (b.order || 1) >= 2), triple = nbrs.some(b => (b.order || 1) >= 3);
    let target = nbrs.length + need[i];
    if (!triple && multiple && target < 3) target = 3;
    const shape = triple ? 2 : multiple ? 3 : Math.min(4, target);
    let dirs = completeShape(vecs, Math.max(shape, nbrs.length + need[i]) > 4 ? 4 : Math.max(shape, nbrs.length + 1));
    if (shape === 3 && vecs.length === 1 && need[i] >= 1) dirs = completeShape(vecs, 3);
    dirs.slice(0, need[i]).forEach(u => {
      const L = { C: 1.09, N: 1.01, O: 0.97, S: 1.34, Si: 1.48, P: 1.42, B: 1.19 }[a.el] || covalentRadius(a.el) + 0.31;
      const p = add(pos(a), scale(unit(u), L));
      m.bonds.push({ i, j: m.atoms.length, order: 1 });
      m.atoms.push({ el: 'H', label: 'H', x: p[0], y: p[1], z: p[2] });
      added++;
    });
  });
  return { model: m, added };
}

/** MMFF94s minimisation of a molecule with explicit bonds (and hydrogens). Returns { model, energy, note }. */
export function cleanGeometry(model, { maxIts = 4000 } = {}) {
  const O = need();
  const withBonds = model.bonds ? model : { ...model, bonds: perceiveBonds(model) };
  let mol;
  try { mol = O.Molecule.fromMolfile(toMolfile(withBonds)); } catch (e) { throw new Error(`Could not read the molecule for the force field (${e?.message || e}).`, { cause: e }); }
  mol.ensureHelperArrays(O.Molecule.cHelperRings);
  let ff;
  try { ff = new O.ForceFieldMMFF94(mol, O.ForceFieldMMFF94.MMFF94S, {}); } catch (e) {
    throw new Error(`MMFF94 has no parameters for this molecule (${e?.message || 'unsupported atom types'}). It covers organic molecules (H, C, N, O, F, Si, P, S, Cl, Br, I) with complete valences: add hydrogens first.`, { cause: e });
  }
  ff.minimise({ maxIts });
  const energy = ff.getTotalEnergy();
  const out = cloneModel(withBonds);
  out.atoms = withBonds.atoms.map((a, i) => ({ ...a, x: mol.getAtomX(i), y: mol.getAtomY(i), z: mol.getAtomZ(i) }));
  return { model: out, energy, note: 'MMFF94s minimised (OpenChemLib).' };
}

/** Canonical SMILES of a molecule with bonds (for labels and PubChem links). */
export function smilesOf(model) {
  const O = need();
  try { return O.Molecule.fromMolfile(toMolfile(model.bonds ? model : { ...model, bonds: perceiveBonds(model) })).toIsomericSmiles(); } catch { return ''; }
}

/** Place a new atom bonded to atom i, along the free direction of the ideal shape (sum of covalent radii). */
export function growAtom(model, i, el, { order = 1 } = {}) {
  const m = cloneModel(model);
  if (!m.bonds) m.bonds = perceiveBonds(m);
  const a = m.atoms[i], nbrs = m.bonds.filter(b => b.i === i || b.j === i);
  const vecs = nbrs.map(b => sub(pos(m.atoms[b.i === i ? b.j : b.i]), pos(a)));
  const target = order >= 3 ? 2 : order === 2 || nbrs.some(b => b.order >= 2) ? 3 : Math.max(4, Math.min(6, nbrs.length + 1));
  let dirs = completeShape(vecs, Math.max(target, nbrs.length + 1));
  if (!dirs.length) dirs = [vecs.length ? unit(scale(vecs.reduce((s, v) => add(s, unit(v)), [0, 0, 0]), -1)) : [1, 0, 0]];
  // the free direction farthest from other atoms
  const score = u => Math.min(...m.atoms.map((b, k) => (k === i ? Infinity : norm(sub(pos(b), add(pos(a), u))))));
  const u = dirs.map(unit).sort((x, y) => score(y) - score(x))[0];
  const L = (covalentRadius(a.el) + covalentRadius(el)) * (order === 2 ? 0.87 : order === 3 ? 0.78 : 1);
  const p = add(pos(a), scale(u, L));
  m.bonds.push({ i, j: m.atoms.length, order });
  m.atoms.push({ el, label: el, x: p[0], y: p[1], z: p[2] });
  return m;
}

/** Set (or remove with order 0) the bond between two atoms of a molecule. */
export function setBondOrder(model, i, j, order) {
  const m = cloneModel(model);
  if (!m.bonds) m.bonds = perceiveBonds(m);
  m.bonds = m.bonds.filter(b => !((b.i === i && b.j === j) || (b.i === j && b.j === i)));
  if (order > 0) m.bonds.push({ i: Math.min(i, j), j: Math.max(i, j), order });
  return m;
}

// ─── PubChem (online) ───────────────────────────────────────────────────────
const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';

/**
 * Search PubChem by name (or CID / SMILES). Uses PubChem's 3D conformer when there is one, otherwise builds 3D from
 * its SMILES with the force field. Returns { model, cid, title, formula, smiles, source }.
 */
export async function fetchPubChem(query, { fetchImpl = globalThis.fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) throw new Error('Type a name, for example “caffeine”.');
  const by = /^\d+$/.test(q) ? `cid/${q}` : `name/${encodeURIComponent(q)}`;
  let res;
  try { res = await fetchImpl(`${PUG}/compound/${by}/property/Title,MolecularFormula,IsomericSMILES,SMILES/JSON`); } catch { throw new Error('PubChem could not be reached (offline?). The built-in library still works.'); }
  if (res.status === 404) throw new Error(`PubChem has no compound called “${q}”.`);
  if (!res.ok) throw new Error(`PubChem answered ${res.status}. Try again in a moment.`);
  const prop = (await res.json())?.PropertyTable?.Properties?.[0];
  if (!prop) throw new Error(`PubChem has no compound called “${q}”.`);
  const cid = prop.CID, smiles = prop.IsomericSMILES || prop.SMILES;
  let model = null, source, sdfUsed = false;
  try {
    const sdf = await fetchImpl(`${PUG}/compound/cid/${cid}/SDF?record_type=3d`);
    if (sdf.ok) {
      const text = await sdf.text();
      const mol = readMOL(text);
      model = { title: prop.Title || q, mat: null, pbc: [false, false, false], atoms: mol.atoms.map(a => ({ el: a.el, label: a.el, x: a.x, y: a.y, z: a.z })), bonds: (mol.bonds || []).map(b => ({ ...b })), hiddenBonds: [], notes: [], source: 'builder' };
      source = `PubChem CID ${cid}, 3D conformer (computed by PubChem with the MMFF94s force field)`;
      sdfUsed = true;
    }
  } catch { /* fall back to SMILES */ }
  if (!model) {
    if (!smiles) throw new Error('PubChem gave no structure for this compound.');
    model = moleculeFromSmiles(smiles, { title: prop.Title || q });
    source = `PubChem CID ${cid} (SMILES), 3D built here with MMFF94s — PubChem has no 3D conformer for it`;
  }
  model = centre(model);
  model.notes = [source];
  const retrieved = new Date().toISOString().slice(0, 10), url = `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`;
  model.sources = [{ source: 'PubChem', cid, url, retrieved, short: `PubChem CID ${cid}`,
    label: `PubChem CID ${cid} (${prop.Title || q})`,
    note: `${sdfUsed ? '3D conformer computed by PubChem' : '3D built from the PubChem SMILES with MMFF94s'}; data from PubChem, U.S. National Library of Medicine (Kim et al., Nucleic Acids Res. 51, D1373 (2023))` }];
  return { model, cid, title: prop.Title || q, formula: prop.MolecularFormula || formula(model.atoms), smiles, source, url, sources: model.sources };
}

