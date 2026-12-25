import { cellParameters, detectFormat, elementOf, FORMAT_LABELS, readStructure, toFrac } from './structureFormats.js';
import { validatePdosCollection } from './pdosAnalysis.js';

// ─────────────────────────────────────────────────────────────────────────────
// Structure files uploaded beside PDOS data (PDOS Analyzer, visual selection V1).
//
//   QE:   pw.x input (.in / .pwi, ATOMIC_POSITIONS + CELL_PARAMETERS or ibrav/celldm,
//         units crystal, alat, bohr, angstrom) or a CIF.
//   VASP: POSCAR / CONTCAR (Direct or Cartesian, selective dynamics) or a CIF.
//
// Structure atom k (1-based, file order) is PDOS atom k: QE numbers atm#k in the
// order of ATOMIC_POSITIONS, VASP numbers ions in POSCAR order.
// ─────────────────────────────────────────────────────────────────────────────

const STRUCTURE_FORMATS = new Set(['qe-in', 'cif', 'poscar']);
const QE_PDOS_NAME = /\.pdos_atm#\d+\(/i;
const DOSCAR_NAME = /^DOSCAR(?:\..*)?$/i;

/** Structure format of an upload ('qe-in' | 'cif' | 'poscar') or null when it is not a structure file. */
export function detectPdosStructure(name, text) {
  const base = String(name || '').split(/[\\/]/).pop().trim();
  if (QE_PDOS_NAME.test(base) || DOSCAR_NAME.test(base) || /\.pdos_tot$/i.test(base)) return null;
  let format;
  try { format = detectFormat(base, text); } catch { return null; }
  return STRUCTURE_FORMATS.has(format) ? format : null;
}

/** Read a structure upload into { atoms:[{index, el, label, cart, frac}], mat, … }. */
export function readPdosStructure(name, text) {
  const format = detectPdosStructure(name, text);
  if (!format) throw new Error('Not a structure file. Use a QE input (.in), POSCAR/CONTCAR or CIF.');
  const model = readStructure(name, text);
  if (!model.mat) throw new Error('The structure has no unit cell.');
  const notes = [...(model.notes || [])];
  const warnings = [];
  if (format === 'cif' && model.symmetryOps > 1) {
    warnings.push(`This CIF was expanded with ${model.symmetryOps} symmetry operations, so its atom order may not be the order of your calculation. The QE input or POSCAR/CONTCAR used for the run is safer.`);
  }
  if (model.partialSites) warnings.push(`${model.partialSites} site${model.partialSites === 1 ? ' has' : 's have'} partial occupancy; a DFT cell needs whole atoms.`);
  const atoms = model.atoms.map((a, i) => {
    const cart = [a.x, a.y, a.z];
    return { index: i + 1, el: a.el, label: a.label || `${a.el}${i + 1}`, cart, frac: toFrac(model.mat, cart) };
  });
  const speciesOrder = [], counts = {};
  atoms.forEach(a => { if (!(a.el in counts)) { speciesOrder.push(a.el); counts[a.el] = 0; } counts[a.el] += 1; });
  return {
    filename: String(name || ''),
    format,
    formatLabel: FORMAT_LABELS[format] || format,
    title: model.title || '',
    mat: model.mat,
    cell: cellParameters(model.mat),
    atoms,
    atomCount: atoms.length,
    speciesOrder,
    counts,
    formula: speciesOrder.map(el => `${el}${counts[el] > 1 ? counts[el] : ''}`).join(''),
    notes,
    warnings,
  };
}

function pdosElement(species) {
  if (!species || species === 'Unknown') return null;
  try { return elementOf(species); } catch { return null; }
}

function listAtoms(numbers, limit = 6) {
  const shown = numbers.slice(0, limit).join(', ');
  return numbers.length > limit ? `${shown} … (${numbers.length} in total)` : shown;
}

/**
 * Check that a structure belongs to the uploaded PDOS data.
 *  pdosAtoms: [{ atomNumber, species }] — species as written in the PDOS data ('Unknown' for DOSCAR).
 *  sourceCode: 'Quantum ESPRESSO' | 'VASP' | 'mixed'.
 * Returns { status: 'ok'|'warning'|'error'|'pending', errors, warnings, info, speciesByAtom, labelByAtom }.
 */
export function matchStructureToPdos(structure, pdosAtoms, { sourceCode = 'Quantum ESPRESSO' } = {}) {
  const errors = [], warnings = [...(structure?.warnings || [])], info = [];
  const n = structure?.atomCount || 0;
  const speciesByAtom = new Map(), labelByAtom = new Map();
  (structure?.atoms || []).forEach(a => { speciesByAtom.set(a.index, a.el); labelByAtom.set(a.index, a.label); });
  if (!structure) return { status: 'pending', errors, warnings, info, speciesByAtom, labelByAtom };
  if (!pdosAtoms?.length) {
    info.push(`${structure.formula} · ${n} atoms. Add the PDOS files to match them.`);
    return { status: 'pending', errors, warnings, info, speciesByAtom, labelByAtom };
  }
  const numbers = pdosAtoms.map(a => a.atomNumber).sort((a, b) => a - b);
  const beyond = numbers.filter(k => k > n);
  if (beyond.length) {
    errors.push(`The PDOS data refer to atom${beyond.length > 1 ? 's' : ''} ${listAtoms(beyond)}, but ${structure.filename} has only ${n} atoms.`);
  }
  if (sourceCode === 'VASP' && numbers.length !== n) {
    errors.push(`${structure.filename} has ${n} atoms but the DOSCAR has ${numbers.length} ions.`);
  }
  const mismatched = [];
  for (const atom of pdosAtoms) {
    const site = structure.atoms[atom.atomNumber - 1];
    const el = pdosElement(atom.species);
    if (site && el && el !== site.el) mismatched.push({ atomNumber: atom.atomNumber, pdos: el, structure: site.el });
  }
  if (mismatched.length) {
    mismatched.sort((a, b) => a.atomNumber - b.atomNumber);
    const first = mismatched[0];
    errors.push(`Atom ${first.atomNumber} is ${first.pdos} in the PDOS files but ${first.structure} in ${structure.filename}${mismatched.length > 1 ? ` (${mismatched.length} atoms differ)` : ''}. Use the structure of this calculation, with its atom order unchanged.`);
  }
  if (!errors.length && sourceCode !== 'VASP' && numbers.length < n) {
    info.push(`PDOS files cover ${numbers.length} of ${n} atoms; the others cannot be selected.`);
  }
  if (!errors.length) info.unshift(`${structure.formula} · ${n} atoms · matches the PDOS atom numbering.`);
  const status = errors.length ? 'error' : warnings.length ? 'warning' : 'ok';
  return { status, errors, warnings, info, speciesByAtom, labelByAtom, mismatched };
}

// ─── Parse once, sum fast ────────────────────────────────────────────────────
// The records are grouped by atom and orbital once, and their energy grids are
// checked once. Summing a selection then only adds the chosen arrays.

function gridKey(record) {
  const e = record.energy;
  return `${record.spinMode}|${e.length}|${e[0]}|${e[e.length - 1]}`;
}

/** Index of PDOS records: byAtom → orbital → records, plus one checked energy grid per group. */
export function createPdosStore(records) {
  const byAtom = new Map(), groups = new Map();
  for (const record of records) {
    const key = gridKey(record);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
    if (!byAtom.has(record.atomNumber)) byAtom.set(record.atomNumber, new Map());
    const orbitals = byAtom.get(record.atomNumber);
    if (!orbitals.has(record.orbital)) orbitals.set(record.orbital, []);
    orbitals.get(record.orbital).push(record);
  }
  // Each group is checked point by point once; a record that fails becomes its own group.
  const gridOf = new Map();
  let id = 0;
  for (const members of groups.values()) {
    const reference = members[0];
    const ok = [reference];
    for (const record of members.slice(1)) {
      try { validatePdosCollection([reference, record]); ok.push(record); }
      catch { gridOf.set(record, id++); }
    }
    ok.forEach(record => gridOf.set(record, id));
    id += 1;
  }
  return { records, byAtom, gridOf };
}

/** The records of the chosen atoms and orbitals, in upload order. */
export function selectStoreRecords(store, atomNumbers, orbitals) {
  const atoms = atomNumbers instanceof Set ? atomNumbers : new Set(atomNumbers);
  const wanted = orbitals instanceof Set ? orbitals : new Set(orbitals);
  const chosen = new Set();
  for (const atom of atoms) {
    const map = store.byAtom.get(atom);
    if (!map) continue;
    for (const [orbital, list] of map) if (wanted.has(orbital)) list.forEach(record => chosen.add(record));
  }
  return store.records.filter(record => chosen.has(record));
}

/** Same result as sumPdosRecords(records, { fermiEnergy }), using the store's checked grids. */
export function sumStoreRecords(store, records, { fermiEnergy = 0 } = {}) {
  if (!records.length) throw new Error('No valid PDOS files are selected');
  const ids = new Set(records.map(record => store.gridOf.get(record)));
  if (ids.size > 1 || ids.has(undefined)) {
    // Let the original check produce its exact message.
    validatePdosCollection(records);
  }
  const first = records[0];
  const points = first.energy.length;
  const shift = Number(fermiEnergy || 0);
  const energy = first.energy.map(value => value - shift);
  const sums = new Map();
  for (const record of records) {
    for (const [name, values] of Object.entries(record.channels)) {
      let target = sums.get(name);
      if (!target) { target = new Float64Array(points); sums.set(name, target); }
      for (let i = 0; i < points; i += 1) target[i] += values[i];
    }
  }
  const channels = {};
  for (const [name, values] of sums) channels[name] = Array.from(values);
  return { energy, channels, spinMode: first.spinMode, fileCount: records.length };
}

// ─── Supercell view (V2) ─────────────────────────────────────────────────────
// Images are drawn only to help picking: mesh k of an n-image supercell is
// structure atom (k mod N) + 1. The home cell (translation 0 0 0) comes first,
// so meshes 0 … N−1 are the real atoms in file order.

/** Parse "2x2x1", "2 2 1", [2,2,1] … into three whole numbers 1–4. */
export function parseSupercell(value) {
  const parts = Array.isArray(value) ? value : String(value ?? '1').trim().split(/[\s×x*,]+/i).filter(Boolean);
  const n = (parts.length === 1 ? [parts[0], parts[0], parts[0]] : parts.slice(0, 3)).map(Number);
  if (n.length !== 3 || n.some(v => !Number.isInteger(v) || v < 1 || v > 4)) throw new Error('Supercell repeats must be whole numbers from 1 to 4, e.g. 2×2×1.');
  return n;
}

/**
 * Atoms of an na×nb×nc supercell for drawing: [{ element, cx, cy, cz, x, y, z, unique, image:[i,j,k] }]
 * (Cartesian Å; fractional coordinates of the supercell) and the supercell matrix (columns = a, b, c).
 */
export function supercellAtoms(structure, repeats = [1, 1, 1]) {
  const [na, nb, nc] = parseSupercell(repeats);
  const M = structure.mat;
  const mat = M.map(row => [row[0] * na, row[1] * nb, row[2] * nc]);
  const images = [];
  for (let i = 0; i < na; i += 1) for (let j = 0; j < nb; j += 1) for (let k = 0; k < nc; k += 1) images.push([i, j, k]);
  const atoms = [];
  for (const t of images) {
    const shift = [0, 1, 2].map(r => M[r][0] * t[0] + M[r][1] * t[1] + M[r][2] * t[2]);
    for (const a of structure.atoms) {
      atoms.push({
        element: a.el, label: a.label, unique: a.index - 1, image: t,
        cx: a.cart[0] + shift[0], cy: a.cart[1] + shift[1], cz: a.cart[2] + shift[2],
        x: (a.frac[0] + t[0]) / na, y: (a.frac[1] + t[1]) / nb, z: (a.frac[2] + t[2]) / nc,
      });
    }
  }
  return { atoms, mat, repeats: [na, nb, nc], imageCount: images.length };
}

/** Structure atom numbers (1-based, sorted, unique) of supercell mesh indices. */
export function meshesToAtomNumbers(meshIndices, atomCount) {
  const set = new Set();
  for (const m of meshIndices) if (Number.isInteger(m) && m >= 0) set.add((m % atomCount) + 1);
  return [...set].sort((a, b) => a - b);
}

/** All supercell mesh indices of the given atom numbers. */
export function atomNumbersToMeshes(atomNumbers, atomCount, imageCount = 1) {
  const out = [];
  for (let image = 0; image < imageCount; image += 1) for (const n of atomNumbers) if (n >= 1 && n <= atomCount) out.push(image * atomCount + n - 1);
  return out.sort((a, b) => a - b);
}

/** Compact text of atom numbers: 1-3, 7, 9-12. */
export function formatAtomRanges(numbers) {
  const s = [...new Set(numbers)].sort((a, b) => a - b), out = [];
  for (let i = 0; i < s.length; i += 1) {
    let j = i; while (j + 1 < s.length && s[j + 1] === s[j] + 1) j += 1;
    out.push(j > i ? `${s[i]}-${s[j]}` : `${s[i]}`); i = j;
  }
  return out.join(', ');
}

// ─── Quick selectors (V3) ────────────────────────────────────────────────────

/** Perpendicular heights of a cell (Å): distance between opposite faces, for a column matrix (columns = a, b, c). */
export function cellHeights(mat) {
  const col = k => [mat[0][k], mat[1][k], mat[2][k]];
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const [a, b, c] = [col(0), col(1), col(2)];
  const volume = Math.abs(dot(a, cross(b, c)));
  return [volume / Math.hypot(...cross(b, c)), volume / Math.hypot(...cross(c, a)), volume / Math.hypot(...cross(a, b))];
}

/** Shortest periodic distance (Å) between two fractional positions, checking every image that can be within `reach`. */
export function periodicDistance(mat, fi, fj, reach = Infinity) {
  const d = [0, 1, 2].map(k => { const x = fj[k] - fi[k]; return x - Math.round(x); });
  const h = cellHeights(mat);
  // Images further than one cell away matter only for very skewed cells or long reaches.
  const n = h.map(hk => (Number.isFinite(reach) ? Math.max(1, Math.ceil(reach / hk)) : 1));
  let best = Infinity;
  for (let i = -n[0]; i <= n[0]; i += 1) for (let j = -n[1]; j <= n[1]; j += 1) for (let k = -n[2]; k <= n[2]; k += 1) {
    const f = [d[0] + i, d[1] + j, d[2] + k];
    const x = mat[0][0] * f[0] + mat[0][1] * f[1] + mat[0][2] * f[2];
    const y = mat[1][0] * f[0] + mat[1][1] * f[1] + mat[1][2] * f[2];
    const z = mat[2][0] * f[0] + mat[2][1] * f[1] + mat[2][2] * f[2];
    const r = Math.hypot(x, y, z);
    if (r < best) best = r;
  }
  return best;
}

/**
 * Atoms within `radius` Å of any centre atom (periodic, nearest image).
 * Returns [{ atomNumber, el, distance, centre }] sorted by distance; centres themselves are included (distance 0)
 * unless includeCentres is false. `elements` (array) keeps only those elements.
 */
export function atomsWithin(structure, centres, radius, { includeCentres = true, elements = null } = {}) {
  const r = Number(radius);
  if (!Number.isFinite(r) || r < 0) throw new Error('Enter a radius in Å (0 or more).');
  if (r > 30) throw new Error('Use a radius of at most 30 Å.');
  const list = [...new Set(centres)].filter(n => Number.isInteger(n) && n >= 1 && n <= structure.atomCount);
  if (!list.length) throw new Error('Choose a centre atom: type its number or pick it on the structure.');
  const keep = elements?.length ? new Set(elements) : null;
  const centreSet = new Set(list);
  const best = new Map();
  for (const c of list) {
    const fc = structure.atoms[c - 1].frac;
    for (const atom of structure.atoms) {
      if (centreSet.has(atom.index)) continue;
      if (keep && !keep.has(atom.el)) continue;
      const d = periodicDistance(structure.mat, fc, atom.frac, r);
      if (d <= r + 1e-9 && (!best.has(atom.index) || d < best.get(atom.index).distance)) best.set(atom.index, { atomNumber: atom.index, el: atom.el, distance: d, centre: c });
    }
  }
  const out = [...best.values()];
  if (includeCentres) list.forEach(c => { if (!keep || keep.has(structure.atoms[c - 1].el)) out.push({ atomNumber: c, el: structure.atoms[c - 1].el, distance: 0, centre: c }); });
  return out.sort((a, b) => a.distance - b.distance || a.atomNumber - b.atomNumber);
}

/** Model for the Builder's symmetry finder (analyzeCrystal). */
export function symmetryModel(structure) {
  return { mat: structure.mat, atoms: structure.atoms.map(a => ({ el: a.el, x: a.cart[0], y: a.cart[1], z: a.cart[2] })) };
}

/** Atom numbers in the same symmetry orbit as any of `atomNumbers`. orbits[i] = representative index of atom i (0-based, moyo). */
export function equivalentAtomNumbers(orbits, atomNumbers) {
  if (!Array.isArray(orbits) || !orbits.length) return [...atomNumbers];
  const wanted = new Set(atomNumbers.filter(n => n >= 1 && n <= orbits.length).map(n => orbits[n - 1]));
  return orbits.map((rep, i) => (wanted.has(rep) ? i + 1 : 0)).filter(Boolean);
}

/** Apply a quick-select result to the current picks: 'replace' | 'add' | 'remove'. */
export function combinePicks(current, found, how = 'replace') {
  const f = new Set(found);
  if (how === 'add') return [...new Set([...current, ...found])].sort((a, b) => a - b);
  if (how === 'remove') return current.filter(n => !f.has(n)).sort((a, b) => a - b);
  return [...f].sort((a, b) => a - b);
}

// ─── Cumulative curves (V4) ──────────────────────────────────────────────────
const L_ORDER = ['s', 'p', 'd', 'f'];
const isLdos = name => /^LDOS(?:_(?:up|down))?$/.test(name);
const spinOf = name => (/_up$/.test(name) ? 'up' : /_down$/.test(name) ? 'down' : null);
const baseOf = name => name.replace(/_(?:up|down)$/, '');

/**
 * Summed curves of the chosen records, as the user wants to see them.
 *  curves: { total, orbital, component } — which curve families to make (at least one).
 *   total      the sum over all chosen orbitals → "total"
 *   orbital    one curve per orbital (s, p, d, f) → "s", "p" … (QE: the file's LDOS; VASP: the l-sum)
 *   component  m-resolved curves (px, py, pz, dxy …); an orbital without an m split (s, VASP l-resolved) appears as itself
 *  spin: 'both' (keep _up/_down) | 'up' | 'down' | 'sum' (up + down, no suffix). Ignored for non-spin data.
 * Returns { energy, channels, spinMode, fileCount, orbitals, hasComponents }.
 */
export function resolvePdosChannels(store, records, { fermiEnergy = 0, curves = { total: true, orbital: true, component: false }, spin = 'both' } = {}) {
  if (!records.length) throw new Error('No valid PDOS files are selected');
  if (!curves.total && !curves.orbital && !curves.component) throw new Error('Choose at least one kind of curve: total, orbitals or components.');
  const all = sumStoreRecords(store, records, { fermiEnergy });   // checks the energy grids once for the whole set
  const { energy, spinMode } = all;
  const n = energy.length;
  const spins = spinMode === 'spin' ? ['up', 'down'] : [null];
  const key = (base, s) => (s ? `${base}_${s}` : base);
  const add = (target, values) => { for (let i = 0; i < n; i += 1) target[i] += values[i]; };
  const byL = new Map();
  for (const record of records) { if (!byL.has(record.orbital)) byL.set(record.orbital, []); byL.get(record.orbital).push(record); }
  const orbitals = [...byL.keys()].sort((a, b) => L_ORDER.indexOf(a) - L_ORDER.indexOf(b));
  const lTotals = new Map(), components = [];
  let hasComponents = false;
  for (const l of orbitals) {
    const sum = sumStoreRecords(store, byL.get(l), { fermiEnergy });
    const names = Object.keys(sum.channels);
    const comps = names.filter(name => !isLdos(name));
    const totals = {};
    for (const s of spins) {
      const ldos = names.find(name => isLdos(name) && spinOf(name) === s);
      if (ldos) totals[s ?? ''] = [...sum.channels[ldos]];
      else { const v = new Array(n).fill(0); comps.filter(name => spinOf(name) === s).forEach(name => add(v, sum.channels[name])); totals[s ?? ''] = v; }
    }
    lTotals.set(l, totals);
    // m-resolved parts (px, py, pz, dxy …). An orbital without an m split (s, or VASP l-resolved data)
    // stands for itself, so the components always add up to the chosen orbitals.
    const m = comps.filter(name => baseOf(name) !== l);
    if (m.length) { hasComponents = true; m.forEach(name => components.push([name, sum.channels[name]])); }
    else for (const s of spins) components.push([key(l, s), totals[s ?? '']]);
  }
  let channels = {};
  if (curves.total) for (const s of spins) { const v = new Array(n).fill(0); lTotals.forEach(t => add(v, t[s ?? ''])); channels[key('total', s)] = v; }
  if (curves.orbital) for (const l of orbitals) for (const s of spins) channels[key(l, s)] = lTotals.get(l)[s ?? ''];
  if (curves.component) components.forEach(([name, values]) => { channels[name] = values; });
  let outSpin = spinMode;
  if (spinMode === 'spin' && spin !== 'both') {
    const out = {};
    for (const [name, values] of Object.entries(channels)) {
      const s = spinOf(name), base = baseOf(name);
      if (spin === 'sum') { if (!out[base]) out[base] = new Array(n).fill(0); add(out[base], values); }
      else if (s === spin) out[name] = values;
    }
    channels = out;
    outSpin = spin === 'sum' ? 'non-spin' : `${spin}-only`;
  }
  return { energy, channels, spinMode: outSpin, fileCount: records.length, orbitals, hasComponents };
}

/** Column name safe for CSV and the DOS Plotter (no commas or spaces). */
export function safeColumnName(text) {
  return String(text).trim().replace(/[,\s]+/g, '_').replace(/[^\w.+\-()#↑↓]/g, '') || 'curve';
}

// ─── Per-atom export (V5) ────────────────────────────────────────────────────
export const SELECTION_FORMAT = 'padarthkhoj-pdos-selection';
const SPIN_TAG = { both: 'spin', mirror: 'spin', up: 'up', down: 'down', sum: 'spinsum' };

/** File name of one atom's export: N12_s_p_spin.csv (spin tag only for spin-polarised data). */
export function perAtomFileName({ label, orbitals, spinView = 'mirror', spinPolarised = false }) {
  const safe = t => String(t).replace(/[^\w.+-]+/g, '_').replace(/^_+|_+$/g, '');
  const tag = spinPolarised ? SPIN_TAG[spinView] || 'spin' : '';
  return `${safe(label) || 'atom'}_${orbitals.map(safe).join('_') || 'none'}${tag ? `_${tag}` : ''}.csv`;
}

/** Comment lines on top of an exported CSV (the DOS Plotter skips lines starting with #). */
export function exportHeader(fields) {
  return Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `# ${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join('\n');
}

/**
 * One CSV per atom. plan: [{ atomNumber, label, orbitals:[…] }] (atoms without orbitals are skipped).
 * Uses resolvePdosChannels, so each file has the same kind of columns as the cumulative export.
 * Returns { files:[{ name, text, atomNumber, orbitals, columns }], skipped:[atomNumber …] }.
 */
export function buildPerAtomFiles(store, plan, { fermiEnergy = 0, curves, spinView = 'mirror', toCsv, meta = {} }) {
  const spin = spinView === 'mirror' || spinView === 'both' ? 'both' : spinView;
  const files = [], skipped = [], used = new Set();
  for (const item of plan) {
    const records = item.orbitals?.length ? selectStoreRecords(store, [item.atomNumber], item.orbitals) : [];
    if (!records.length) { skipped.push(item.atomNumber); continue; }
    const result = resolvePdosChannels(store, records, { fermiEnergy, curves, spin });
    const orbitals = result.orbitals;
    let name = perAtomFileName({ label: item.label, orbitals, spinView, spinPolarised: records[0].spinMode === 'spin' });
    for (let k = 2; used.has(name); k += 1) name = name.replace(/(_\d+)?\.csv$/, `_${k}.csv`);
    used.add(name);
    const header = pdosCsvHeader({
      title: `${item.label} · ${orbitals.join(', ')}`,
      facts: {
        'PDOS of one atom': `${item.label} (atom ${item.atomNumber})`, orbitals, curves: Object.keys(curves).filter(k => curves[k]),
        spin: records[0].spinMode === 'spin' ? spinView : 'not spin-polarised', 'energy reference subtracted (eV)': fermiEnergy, ...meta,
      },
      columns: Object.keys(result.channels),
    });
    files.push({ name, text: `${header}\n${toCsv(result)}`, atomNumber: item.atomNumber, orbitals, columns: Object.keys(result.channels), title: `${item.label} · ${orbitals.join(', ')}` });
  }
  return { files, skipped };
}

/** The selection, as saved in selection.json. */
export function selectionManifest({ structure, sources = [], fermiEnergy = 0, curves, spinView, plan = [], picked = [], groups = [] }) {
  return {
    format: SELECTION_FORMAT, version: 1, created: new Date().toISOString(),
    structure: structure ? { filename: structure.filename, formula: structure.formula, atomCount: structure.atomCount } : null,
    pdosSources: sources, fermiEnergy, curves, spinView,
    atoms: plan.map(p => ({ atom: p.atomNumber, label: p.label, orbitals: p.orbitals })),
    picked, groups: groups.map(g => ({ name: g.name, atoms: g.atoms, colour: g.colour, plot: g.plot })),
  };
}

/** Read selection.json back; throws on anything that is not ours. Returns the cleaned manifest. */
export function parseSelectionManifest(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This JSON file could not be read.'); }
  if (data?.format !== SELECTION_FORMAT) throw new Error('This JSON file is not a PDOS selection saved by this tool.');
  const ints = list => (Array.isArray(list) ? list.map(Number).filter(n => Number.isInteger(n) && n >= 1) : []);
  const curves = { total: Boolean(data.curves?.total), orbital: Boolean(data.curves?.orbital), component: Boolean(data.curves?.component) };
  if (!curves.total && !curves.orbital && !curves.component) curves.total = true;
  return {
    structure: data.structure || null,
    fermiEnergy: Number.isFinite(Number(data.fermiEnergy)) ? Number(data.fermiEnergy) : 0,
    curves,
    spinView: ['mirror', 'both', 'up', 'down', 'sum'].includes(data.spinView) ? data.spinView : 'mirror',
    atoms: (Array.isArray(data.atoms) ? data.atoms : []).map(a => ({ atom: Number(a.atom), orbitals: (a.orbitals || []).filter(o => ['s', 'p', 'd', 'f'].includes(o)) })).filter(a => Number.isInteger(a.atom) && a.atom >= 1),
    picked: ints(data.picked),
    groups: (Array.isArray(data.groups) ? data.groups : []).map(g => ({ name: String(g.name || 'Group').slice(0, 40), atoms: ints(g.atoms), colour: /^#[0-9a-f]{6}$/i.test(g.colour) ? g.colour : null, plot: Boolean(g.plot) })).filter(g => g.atoms.length),
  };
}

// ─── Band analysis (V6) ──────────────────────────────────────────────────────

/** Points of a curve inside [a, b] with linearly interpolated end points (as the Orbital Metrics tool does). */
function windowPoints(energy, values, a, b) {
  const n = energy.length, pts = [];
  const lo = Math.max(Math.min(a, b), energy[0]), hi = Math.min(Math.max(a, b), energy[n - 1]);
  if (!(hi > lo)) return pts;
  const at = x => { let i = 0; while (i < n - 2 && energy[i + 1] < x) i += 1; const t = (x - energy[i]) / (energy[i + 1] - energy[i]); return values[i] + t * (values[i + 1] - values[i]); };
  pts.push([lo, at(lo)]);
  for (let i = 0; i < n; i += 1) if (energy[i] > lo && energy[i] < hi) pts.push([energy[i], values[i]]);
  pts.push([hi, at(hi)]);
  return pts;
}

/**
 * Moments of a DOS curve in [eMin, eMax] (trapezoid on the raw grid):
 *   area = ∫ρ dE, centre ε = ∫Eρ dE / ∫ρ dE, width W = sqrt(∫(E−ε)²ρ dE / ∫ρ dE),
 *   below = ∫ρ dE for E ≤ 0 (inside the window), filling = below / area.
 * Spin-down values may be negative (mirrored); their magnitude is used.
 */
export function bandMoments(energy, values, { eMin = -Infinity, eMax = Infinity } = {}) {
  const v = values.map(Math.abs);
  const a = Number.isFinite(eMin) ? eMin : energy[0], b = Number.isFinite(eMax) ? eMax : energy[energy.length - 1];
  const pts = windowPoints(energy, v, a, b);
  if (pts.length < 2) return { area: 0, centre: null, width: null, below: 0, filling: null };
  let area = 0, m1 = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], dx = x1 - x0;
    area += dx * (y0 + y1) / 2; m1 += dx * (x0 * y0 + x1 * y1) / 2;
  }
  const centre = Math.abs(area) > 1e-14 ? m1 / area : null;
  let m2 = 0;
  if (centre !== null) for (let i = 1; i < pts.length; i += 1) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    m2 += (x1 - x0) * ((x0 - centre) ** 2 * y0 + (x1 - centre) ** 2 * y1) / 2;
  }
  const occ = windowPoints(energy, v, a, Math.min(b, 0));
  let below = 0;
  for (let i = 1; i < occ.length; i += 1) below += (occ[i][0] - occ[i - 1][0]) * (occ[i][1] + occ[i - 1][1]) / 2;
  return { area, centre, width: centre !== null ? Math.sqrt(Math.max(0, m2 / area)) : null, below, filling: area > 1e-14 ? below / area : null };
}

/**
 * Band moments of every total, orbital and component curve in a resolvePdosChannels() result.
 * Spin data give rows for up, down and both (up + down). Returns [{ curve, spin, area, centre, width, below, filling }].
 */
export function bandRows(result, window = {}) {
  const { energy, channels } = result;
  const names = Object.keys(channels), rows = [];
  // total first, then each orbital followed by its components (px, py, pz; dxy …) in the order they were made
  const found = [...new Set(names.map(baseOf))].filter(base => base === 'total' || L_ORDER.includes(base[0]));
  const rank = base => (base === 'total' ? -1 : L_ORDER.indexOf(base[0]) * 1000 + (L_ORDER.includes(base) ? 0 : 1 + found.indexOf(base)));
  const bases = found.sort((a, b) => rank(a) - rank(b));
  for (const base of bases) {
    const up = channels[`${base}_up`], down = channels[`${base}_down`], plain = channels[base];
    if (plain) rows.push({ curve: base, spin: null, ...bandMoments(energy, plain, window) });
    if (up) rows.push({ curve: base, spin: 'up', ...bandMoments(energy, up, window) });
    if (down) rows.push({ curve: base, spin: 'down', ...bandMoments(energy, down, window) });
    if (up && down) rows.push({ curve: base, spin: 'both', ...bandMoments(energy, up.map((x, i) => Math.abs(x) + Math.abs(down[i])), window) });
  }
  return rows;
}

/** One number per atom for colouring the structure. mode: { kind: 'ef', delta } | { kind: 'window', eMin, eMax } | { kind: 'centre', eMin, eMax }. */
export function atomValues(store, atomNumbers, orbitals, { fermiEnergy = 0, mode }) {
  const out = new Map();
  for (const n of atomNumbers) {
    const records = selectStoreRecords(store, [n], orbitals);
    if (!records.length) continue;
    const r = resolvePdosChannels(store, records, { fermiEnergy, curves: { total: true }, spin: 'sum' });
    const v = r.channels.total;
    if (mode.kind === 'ef') {
      const d = Math.max(1e-3, Number(mode.delta) || 0.1);
      out.set(n, bandMoments(r.energy, v, { eMin: -d, eMax: d }).area / (2 * d));
    } else if (mode.kind === 'window') out.set(n, bandMoments(r.energy, v, mode).area);
    else { const c = bandMoments(r.energy, v, mode).centre; if (c !== null) out.set(n, c); }
  }
  return out;
}

/** Sequential one-hue (orange) ramp, low → high; light mode runs light → dark, dark mode dark → light (validated stops). */
const RAMP_LIGHT = ['#ff864a', '#e76c31', '#ba5c31', '#875038', '#643c2c'];
const RAMP_DARK = ['#875038', '#ba5c31', '#e76c31', '#ff864a', '#ffaa76', '#ffd3ad'];
export function rampColour(t, dark = false) {
  const stops = dark ? RAMP_DARK : RAMP_LIGHT;
  const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  const rgb = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
  const [a, b] = [rgb(stops[i]), rgb(stops[i + 1])];
  return '#' + a.map((c, k) => Math.round(c + (b[k] - c) * f).toString(16).padStart(2, '0')).join('');
}
export const rampStops = dark => [...(dark ? RAMP_DARK : RAMP_LIGHT)];

/** a − b of two summed curves ({values, up, down}); perAtom divides each by its atom count first. */
export function differenceCurve(a, b, { perAtom = false, atomsA = 1, atomsB = 1 } = {}) {
  const ka = perAtom ? 1 / Math.max(1, atomsA) : 1, kb = perAtom ? 1 / Math.max(1, atomsB) : 1;
  const sub = (x, y) => x.map((v, i) => ka * v - kb * y[i]);
  const out = { values: sub(a.values, b.values), up: null, down: null };
  if (a.up && b.up) { out.up = sub(a.up, b.up); out.down = sub(a.down, b.down); }
  return out;
}

// ─── Export headers for the DOS Plotter (V7) ─────────────────────────────────
export const EXPORT_MARKER = 'pdos-export v1';
const M_LABEL = { px: 'p_{x}', py: 'p_{y}', pz: 'p_{z}', dxy: 'd_{xy}', dyz: 'd_{yz}', dxz: 'd_{xz}', dzx: 'd_{zx}', dzy: 'd_{zy}', dz2: 'd_{z^2}', 'dx2-y2': 'd_{x^2-y^2}' };

/**
 * Legend text of an exported column: p_up → "p ↑", dxy_down → "d_{xy} ↓", total → "total",
 * group_<g>_up → "<group name> ↑", diff_… → "A − B ↑". `names` maps column stems to display names.
 */
export function channelLabel(column, names = {}) {
  const m = /^(.*?)_(up|down)$/.exec(column);
  const stem = m ? m[1] : column, arrow = m ? (m[2] === 'up' ? ' ↑' : ' ↓') : '';
  let text = names[stem];
  if (!text) text = M_LABEL[stem] || (/^f\d$/.test(stem) ? `f_{${stem.slice(1)}}` : stem);
  return `${text}${arrow}`;
}

/** `#` header for a PDOS CSV: marker, title, facts, then one "label <column>: <text>" line per column. */
export function pdosCsvHeader({ title, facts = {}, columns = [], names = {} }) {
  const lines = [`# padarthkhoj: ${EXPORT_MARKER}`, `# title: ${title}`];
  const head = exportHeader(facts);
  if (head) lines.push(head);
  columns.forEach(c => lines.push(`# label ${c}: ${channelLabel(c, names)}`));
  return lines.join('\n');
}

/** Short title of a set of atoms: "N12", "N12, N14", "16 atoms (N16)", "200 atoms (C200)". */
export function atomsTitle(labels, elements) {
  if (labels.length <= 3) return labels.join(', ');
  const counts = {};
  elements.forEach(el => { if (el) counts[el] = (counts[el] || 0) + 1; });
  const formula = Object.entries(counts).map(([el, n]) => `${el}${n}`).join(' ');
  return `${labels.length} atoms${formula ? ` (${formula})` : ''}`;
}
