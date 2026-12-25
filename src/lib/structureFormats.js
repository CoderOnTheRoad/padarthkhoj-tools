import { atomsOrderingProblem, isFull, orderingMark, requireOrdered } from './cifOrdering.js';
import { parseCIF } from './cifParser.js';
import { isVesta, parseVesta, vestaToCif } from './vestaFile.js';
import { parseQEOutput } from './qeParser.js';
import { ATOMIC_NUMBERS } from './baderAnalysis.js';
import { getAtomicMass } from '../data/elements.js';
import { ELEMENTS } from '../data/elements.js';

// ─────────────────────────────────────────────────────────────────────────────
// Reading and writing structure files in one common model.
//
//   model = {
//     title,
//     mat:   3×3 column matrix in Å (columns = a, b, c) or null for a molecule without a cell,
//     pbc:   [bool, bool, bool],
//     atoms: [{ el, label, x, y, z (Å), occ?, move?:[bool×3] (true = free to move), force?:[fx,fy,fz] (eV/Å) }],
//     moveAxes: 'lattice' | 'cartesian' | null  — what the move flags refer to,
//     bonds: [{ i, j, order }] | null           — bonds written in the file (MOL only),
//     source: format key, notes: [text]         — what was noticed while reading,
//     symmetryOps, partialSites, frames, speciesLabels (true when labels differ from elements)
//   }
//
// Formats: cif, poscar, qe-in, qe-out (read only), xsf, xyz (plain and extended), mol (V2000/V3000; .sdf first record).
// Units in files: XSF Å with forces in Ha/Å; MOL Å; XYZ Å; POSCAR Å (scale may be negative = volume);
// QE celldm in bohr, A/B/C in Å, CELL_PARAMETERS/ATOMIC_POSITIONS in alat, bohr, angstrom or crystal.
// ─────────────────────────────────────────────────────────────────────────────

export const BOHR = 0.529177210903;           // Å
export const HARTREE = 27.211386245988;       // eV
const RY_BOHR_TO_EV_A = HARTREE / 2 / BOHR;   // Ry/bohr → eV/Å

const SYMBOLS = Object.keys(ATOMIC_NUMBERS);
const SYMBOL_OF = Object.fromEntries(SYMBOLS.map((s, i) => [i + 1, s]));

/** Element symbol from a label such as "Fe1", "FE", "fe_up", "O2-" or an atomic number. */
export function elementOf(token) {
  const t = String(token ?? '').trim();
  if (/^\d+$/.test(t)) { const s = SYMBOL_OF[Number(t)]; if (s) return s; throw new Error(`Atomic number ${t} is not a known element.`); }
  const m = /^([A-Za-z])([A-Za-z]?)/.exec(t);
  if (!m) throw new Error(`“${t}” is not an element.`);
  const two = m[1].toUpperCase() + m[2].toLowerCase(), one = m[1].toUpperCase();
  if (m[2] && ATOMIC_NUMBERS[two]) return two;
  if (ATOMIC_NUMBERS[one]) return one;
  throw new Error(`“${t}” is not an element.`);
}

// ─── small vector helpers ────────────────────────────────────────────────────
const col = (m, k) => [m[0][k], m[1][k], m[2][k]];
const fromRows = rows => [0, 1, 2].map(i => [rows[0][i], rows[1][i], rows[2][i]]);   // rows = vectors → column matrix
const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
export function invert3(m) {
  const d = det3(m);
  if (Math.abs(d) < 1e-12) throw new Error('The cell is singular (zero volume).');
  const [[a, b, c], [e, f, g], [h, i, j]] = m;
  return [
    [(f * j - g * i) / d, (c * i - b * j) / d, (b * g - c * f) / d],
    [(g * h - e * j) / d, (a * j - c * h) / d, (c * e - a * g) / d],
    [(e * i - f * h) / d, (b * h - a * i) / d, (a * f - b * e) / d],
  ];
}
const mul = (m, v) => [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
export const toFrac = (mat, p) => mul(invert3(mat), p);
export const toCart = (mat, f) => mul(mat, f);
const len = v => Math.hypot(...v);
const angleDeg = (u, v) => Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (len(u) * len(v))))) * 180 / Math.PI;
const num = s => Number(String(s).replace(/[dD]/, 'e'));
const isNum = s => s !== undefined && s !== '' && Number.isFinite(num(s));
const fmt = (v, d = 8) => (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toFixed(d);

/** Lengths (Å) and angles (degrees) of a column cell matrix. */
export function cellParameters(mat) {
  const a = col(mat, 0), b = col(mat, 1), c = col(mat, 2);
  return { a: len(a), b: len(b), c: len(c), alpha: angleDeg(b, c), beta: angleDeg(a, c), gamma: angleDeg(a, b) };
}

/** Column cell matrix in the standard orientation (a along x, b in the xy plane) from lengths and angles in degrees. */
export function matFromParameters(a, b, c, alpha, beta, gamma) {
  const r = Math.PI / 180, ca = Math.cos(alpha * r), cb = Math.cos(beta * r), cg = Math.cos(gamma * r), sg = Math.sin(gamma * r);
  const cx = c * cb, cy = c * (ca - cb * cg) / sg, cz = Math.sqrt(Math.max(0, c * c - cx * cx - cy * cy));
  return fromRows([[a, 0, 0], [b * cg, b * sg, 0], [cx, cy, cz]]);
}

function newModel(source, extra = {}) {
  return { title: '', mat: null, pbc: [false, false, false], atoms: [], moveAxes: null, bonds: null, source, notes: [],
    symmetryOps: 1, partialSites: 0, frames: 1, speciesLabels: false, ...extra };
}

function finish(model) {
  if (!model.atoms.length) throw new Error('No atoms could be read from this file.');
  model.atoms.forEach((a, i) => { if (![a.x, a.y, a.z].every(Number.isFinite)) throw new Error(`Atom ${i + 1} has an unreadable position.`); });
  if (model.mat && Math.abs(det3(model.mat)) < 1e-8) throw new Error('The cell is singular (zero volume).');
  return model;
}

// ═════════════════════════════════════════════════════════════════════════════
//  Readers
// ═════════════════════════════════════════════════════════════════════════════

export function readCIF(text) {
  const d = parseCIF(text);
  const m = newModel('cif', { mat: d.mat, pbc: [true, true, true] });
  m.title = /^\s*data_(\S*)/m.exec(text)?.[1] || '';
  m.atoms = d.atoms.map(a => ({ el: elementOf(a.sym), label: a.label, x: a.x, y: a.y, z: a.z, occ: a.occupancy ?? 1 }));
  m.symmetryOps = d.symmetryOperationCount || 1;
  m.asymmetric = d.asymmetricAtomCount || m.atoms.length;
  m.partialSites = m.atoms.filter(a => !isFull(a.occ)).length;
  if (d.orderingProblem) m.orderingProblem = d.orderingProblem;
  m.cifData = d;
  return finish(m);
}

export function readPOSCAR(text) {
  const lines = String(text).split(/\r?\n/);
  let k = 0;
  const next = () => { while (k < lines.length && !lines[k].trim()) k++; return lines[k++]?.trim() ?? ''; };
  const m = newModel('poscar', { pbc: [true, true, true], moveAxes: 'lattice' });
  m.title = lines[0]?.trim() || ''; k = 1;
  const scaleTokens = next().split(/\s+/).map(Number);
  if (!scaleTokens.length || scaleTokens.some(v => !Number.isFinite(v))) throw new Error('Line 2 of a POSCAR must be the scale factor.');
  const vecs = [next(), next(), next()].map((l, i) => {
    const v = l.split(/\s+/).slice(0, 3).map(Number);
    if (v.length < 3 || v.some(x => !Number.isFinite(x))) throw new Error(`Lattice vector ${i + 1} of the POSCAR is unreadable.`);
    return v;
  });
  let raw = fromRows(vecs), scale;
  if (scaleTokens.length === 3) scale = scaleTokens;                       // one factor per Cartesian axis
  else {
    const s = scaleTokens[0];
    if (s === 0) throw new Error('The POSCAR scale factor is zero.');
    const f = s > 0 ? s : Math.cbrt(-s / Math.abs(det3(raw)));         // negative = target volume in Å³
    scale = [f, f, f];
  }
  m.mat = raw.map((row, i) => row.map(v => v * scale[i]));
  let line = next(), names;
  if (/^[A-Za-z]/.test(line)) { names = line.split(/\s+/).map(t => elementOf(t.replace(/\/.*$/, '').replace(/_.*$/, ''))); line = next(); }
  const counts = line.split(/\s+/).map(Number);
  if (!counts.length || counts.some(c => !Number.isInteger(c) || c < 0)) throw new Error('The POSCAR atom counts line is unreadable.');
  if (!names) {
    // VASP 4: element names are often written on the comment line
    const guess = m.title.split(/[\s,;]+/).filter(Boolean);
    try { const els = guess.map(elementOf); if (els.length === counts.length && guess.every(t => /^[A-Z][a-z]?$/.test(t))) names = els; } catch { /* not names */ }
    if (!names) throw new Error('This POSCAR has no element names (VASP 4 format). Add a line with the element names above the atom counts, or put them on the first line.');
    m.notes.push(`Element names taken from the first line (${names.join(' ')}).`);
  }
  if (names.length !== counts.length) throw new Error('The POSCAR has a different number of element names and atom counts.');
  line = next();
  let selective = false;
  if (/^s/i.test(line)) { selective = true; line = next(); }
  const direct = /^d/i.test(line);
  if (!direct && !/^[ck]/i.test(line)) throw new Error('The POSCAR must say Direct or Cartesian before the positions.');
  const els = names.flatMap((el, i) => Array(counts[i]).fill(el));
  const label = {};
  els.forEach((el, i) => {
    const t = next().split(/\s+/);
    const v = t.slice(0, 3).map(Number);
    if (v.length < 3 || v.some(x => !Number.isFinite(x))) throw new Error(`Position ${i + 1} of the POSCAR is unreadable.`);
    const p = direct ? toCart(m.mat, v) : v.map((x, k) => x * scale[k]);   // Cartesian rows are scaled too
    label[el] = (label[el] || 0) + 1;
    const atom = { el, label: `${el}${label[el]}`, x: p[0], y: p[1], z: p[2] };
    if (selective) atom.move = t.slice(3, 6).map(f => !/^f/i.test(f));
    m.atoms.push(atom);
  });
  if (!selective) m.moveAxes = null;
  return finish(m);
}

// ─── Quantum ESPRESSO input ──────────────────────────────────────────────────
/** Namelist variables of a pw.x input: { 'celldm(1)': '10.2', ibrav: '2', ... } (lower-case keys, raw values). */
export function qeNamelist(text) {
  const vars = {};
  const lines = String(text).split(/\r?\n/);
  const CARD = /^\s*(ATOMIC_SPECIES|ATOMIC_POSITIONS|CELL_PARAMETERS|K_POINTS)\b/i;
  const end = lines.findIndex(l => CARD.test(l));
  // Namelists only: strip comments, keep quoted strings intact
  const src = (end < 0 ? lines : lines.slice(0, end)).map(l => l.replace(/!.*$/, '')).join('\n');
  const re = /([A-Za-z_]\w*(?:\(\s*\d+\s*(?:,\s*\d+\s*)?\))?)\s*=\s*('[^']*'|"[^"]*"|[^,\s/]+)/g;
  let m;
  while ((m = re.exec(src))) vars[m[1].toLowerCase().replace(/\s+/g, '')] = m[2].replace(/^['"]|['"]$/g, '');
  return vars;
}

/** Cards of a pw.x input: { NAME: { option, lines:[...] } } (lines are trimmed, comments removed, up to the next card). */
function qeCards(text) {
  const lines = String(text).split(/\r?\n/), cards = {};
  const CARD = /^\s*(ATOMIC_SPECIES|ATOMIC_POSITIONS|CELL_PARAMETERS|K_POINTS|CONSTRAINTS|OCCUPATIONS|ATOMIC_FORCES|ATOMIC_VELOCITIES|ADDITIONAL_K_POINTS|SOLVENTS|HUBBARD)\b\s*[({]?\s*([A-Za-z_]*)/i;
  let cur = null, inNamelist = false;
  for (const raw of lines) {
    const l = raw.replace(/[!#].*$/, '').trim();
    if (/^&/.test(l)) { inNamelist = true; cur = null; continue; }
    if (inNamelist) { if (/^\/\s*$/.test(l)) inNamelist = false; continue; }
    const m = CARD.exec(l);
    if (m) { cur = { option: (m[2] || '').toLowerCase(), lines: [] }; cards[m[1].toUpperCase()] = cur; continue; }
    if (cur && l) cur.lines.push(l);
  }
  return cards;
}

/** Bravais lattice of pw.x (ibrav ≠ 0) as a column matrix in Å. celldm: index 1..6, celldm[1] in bohr. */
export function qeBravais(ibrav, celldm) {
  const a = celldm[1] * BOHR, b = (celldm[2] || 0) * a, c = (celldm[3] || 0) * a;
  const c4 = celldm[4] || 0, c5 = celldm[5] || 0, c6 = celldm[6] || 0;
  const need = (ok, what) => { if (!ok) throw new Error(`ibrav = ${ibrav} needs ${what}.`); };
  need(a > 0, 'celldm(1) or A');
  const R = rows => fromRows(rows);
  switch (Number(ibrav)) {
    case 1: return R([[a, 0, 0], [0, a, 0], [0, 0, a]]);
    case 2: return R([[-a / 2, 0, a / 2], [0, a / 2, a / 2], [-a / 2, a / 2, 0]]);
    case 3: return R([[a / 2, a / 2, a / 2], [-a / 2, a / 2, a / 2], [-a / 2, -a / 2, a / 2]]);
    case -3: return R([[-a / 2, a / 2, a / 2], [a / 2, -a / 2, a / 2], [a / 2, a / 2, -a / 2]]);
    case 4: need(c > 0, 'celldm(3) (c/a) or C'); return R([[a, 0, 0], [-a / 2, a * Math.sqrt(3) / 2, 0], [0, 0, c]]);
    case 5: case -5: {
      need(c4 > -0.5 && c4 < 1, 'celldm(4) = cos(γ) between −0.5 and 1');
      const tx = Math.sqrt((1 - c4) / 2), ty = Math.sqrt((1 - c4) / 6), tz = Math.sqrt((1 + 2 * c4) / 3);
      if (Number(ibrav) === 5) return R([[a * tx, -a * ty, a * tz], [0, 2 * a * ty, a * tz], [-a * tx, -a * ty, a * tz]]);
      const ap = a / Math.sqrt(3), u = tz - 2 * Math.sqrt(2) * ty, v = tz + Math.sqrt(2) * ty;
      return R([[ap * u, ap * v, ap * v], [ap * v, ap * u, ap * v], [ap * v, ap * v, ap * u]]);
    }
    case 6: need(c > 0, 'celldm(3) or C'); return R([[a, 0, 0], [0, a, 0], [0, 0, c]]);
    case 7: need(c > 0, 'celldm(3) or C'); return R([[a / 2, -a / 2, c / 2], [a / 2, a / 2, c / 2], [-a / 2, -a / 2, c / 2]]);
    case 8: need(b > 0 && c > 0, 'celldm(2) and celldm(3) (or B and C)'); return R([[a, 0, 0], [0, b, 0], [0, 0, c]]);
    case 9: need(b > 0 && c > 0, 'celldm(2) and celldm(3)'); return R([[a / 2, b / 2, 0], [-a / 2, b / 2, 0], [0, 0, c]]);
    case -9: need(b > 0 && c > 0, 'celldm(2) and celldm(3)'); return R([[a / 2, -b / 2, 0], [a / 2, b / 2, 0], [0, 0, c]]);
    case 91: need(b > 0 && c > 0, 'celldm(2) and celldm(3)'); return R([[a, 0, 0], [0, b / 2, -c / 2], [0, b / 2, c / 2]]);
    case 10: need(b > 0 && c > 0, 'celldm(2) and celldm(3)'); return R([[a / 2, 0, c / 2], [a / 2, b / 2, 0], [0, b / 2, c / 2]]);
    case 11: need(b > 0 && c > 0, 'celldm(2) and celldm(3)'); return R([[a / 2, b / 2, c / 2], [-a / 2, b / 2, c / 2], [-a / 2, -b / 2, c / 2]]);
    case 12: { need(b > 0 && c > 0, 'celldm(2), celldm(3) and celldm(4)'); const s = Math.sqrt(1 - c4 * c4); return R([[a, 0, 0], [b * c4, b * s, 0], [0, 0, c]]); }
    case -12: { need(b > 0 && c > 0, 'celldm(2), celldm(3) and celldm(5)'); const s = Math.sqrt(1 - c5 * c5); return R([[a, 0, 0], [0, b, 0], [c * c5, 0, c * s]]); }
    case 13: { need(b > 0 && c > 0, 'celldm(2), celldm(3) and celldm(4)'); const s = Math.sqrt(1 - c4 * c4); return R([[a / 2, 0, -c / 2], [b * c4, b * s, 0], [a / 2, 0, c / 2]]); }
    case -13: { need(b > 0 && c > 0, 'celldm(2), celldm(3) and celldm(5)'); const s = Math.sqrt(1 - c5 * c5); return R([[a / 2, b / 2, 0], [-a / 2, b / 2, 0], [c * c5, 0, c * s]]); }
    case 14: {
      need(b > 0 && c > 0, 'celldm(2)–celldm(6)');
      const sg = Math.sqrt(1 - c6 * c6), cy = c * (c4 - c5 * c6) / sg;
      const cz = c * Math.sqrt(Math.max(0, 1 + 2 * c4 * c5 * c6 - c4 * c4 - c5 * c5 - c6 * c6)) / sg;
      return R([[a, 0, 0], [b * c6, b * sg, 0], [c * c5, cy, cz]]);
    }
    default: throw new Error(`ibrav = ${ibrav} is not a pw.x Bravais lattice.`);
  }
}

/** celldm(1..6) of a pw.x namelist (lower-case keys), from celldm(i) or from A, B, C and the cosines. */
export function qeCelldm(v, ibrav = Math.round(num(v.ibrav ?? 0))) {
  const celldm = {};
  for (let i = 1; i <= 6; i++) if (isNum(v[`celldm(${i})`])) celldm[i] = num(v[`celldm(${i})`]);
  if (isNum(v.a)) {
    if (celldm[1]) throw new Error('This input sets both celldm and A, B, C; pw.x accepts only one of them.');
    const A = num(v.a);
    celldm[1] = A / BOHR;
    if (isNum(v.b)) celldm[2] = num(v.b) / A;
    if (isNum(v.c)) celldm[3] = num(v.c) / A;
    const cAB = isNum(v.cosab) ? num(v.cosab) : 0, cAC = isNum(v.cosac) ? num(v.cosac) : 0, cBC = isNum(v.cosbc) ? num(v.cosbc) : 0;
    if (ibrav === 14) { celldm[4] = cBC; celldm[5] = cAC; celldm[6] = cAB; }
    else if (ibrav === -12 || ibrav === -13) celldm[5] = cAC;
    else celldm[4] = cAB;
  }
  return celldm;
}

export function readQEInput(text) {
  const v = qeNamelist(text), cards = qeCards(text);
  const m = newModel('qe-in', { pbc: [true, true, true] });
  m.title = v.prefix || v.title || '';
  const ibrav = Math.round(num(v.ibrav ?? 0));
  const celldm = qeCelldm(v, ibrav);
  const alat = celldm[1] ? celldm[1] * BOHR : null;
  if (ibrav === 0) {
    const card = cards.CELL_PARAMETERS;
    if (!card) throw new Error('ibrav = 0 needs a CELL_PARAMETERS card.');
    const rows = card.lines.slice(0, 3).map(l => l.split(/\s+/).slice(0, 3).map(num));
    if (rows.length < 3 || rows.some(r => r.length < 3 || r.some(x => !Number.isFinite(x)))) throw new Error('CELL_PARAMETERS needs three rows of three numbers.');
    const unit = card.option || (alat ? 'alat' : 'bohr');
    const f = unit.startsWith('ang') ? 1 : unit === 'bohr' ? BOHR : alat;
    if (!f) throw new Error('CELL_PARAMETERS is in alat units, but celldm(1) or A is missing.');
    m.mat = fromRows(rows).map(r => r.map(x => x * f));
  } else m.mat = qeBravais(ibrav, celldm);
  const alatLen = alat ?? (ibrav === 0 ? len(col(m.mat, 0)) : null);

  // Species: label → element, mass, pseudopotential
  const species = {};
  for (const l of cards.ATOMIC_SPECIES?.lines || []) {
    const [label, mass, upf] = l.split(/\s+/);
    if (!label) continue;
    let el;
    try { el = elementOf(label); } catch { el = upf ? elementOf(upf) : null; }
    if (!el) throw new Error(`Species “${label}” in ATOMIC_SPECIES is not an element.`);
    species[label] = { el, mass: num(mass), upf };
  }
  m.qeSpecies = species;
  const pos = cards.ATOMIC_POSITIONS;
  if (!pos) throw new Error('No ATOMIC_POSITIONS card found.');
  const unit = pos.option || 'alat';
  if (unit === 'crystal_sg') throw new Error('ATOMIC_POSITIONS crystal_sg (Wyckoff positions with space_group) cannot be read here. Run pw.x once and open its output, or write the positions as crystal.');
  const nat = isNum(v.nat) ? Math.round(num(v.nat)) : pos.lines.length;
  if (pos.lines.length < nat) throw new Error(`nat = ${nat}, but ATOMIC_POSITIONS has ${pos.lines.length} rows.`);
  const f = unit.startsWith('ang') ? 1 : unit === 'bohr' ? BOHR : unit === 'alat' ? alatLen : null;
  if (unit !== 'crystal' && !f) throw new Error('ATOMIC_POSITIONS is in alat units, but celldm(1) or A is missing.');
  let anyFixed = false;
  for (let i = 0; i < nat; i++) {
    const t = pos.lines[i].split(/\s+/);
    const xyz = t.slice(1, 4).map(num);
    if (xyz.length < 3 || xyz.some(x => !Number.isFinite(x))) throw new Error(`Row ${i + 1} of ATOMIC_POSITIONS is unreadable.`);
    const sp = species[t[0]];
    const el = sp ? sp.el : elementOf(t[0]);
    const p = unit === 'crystal' ? toCart(m.mat, xyz) : xyz.map(x => x * f);
    const atom = { el, label: t[0], x: p[0], y: p[1], z: p[2] };
    if (t.length >= 7 && t.slice(4, 7).every(s => /^[01]$/.test(s))) { atom.move = t.slice(4, 7).map(s => s === '1'); if (atom.move.includes(false)) anyFixed = true; }
    m.atoms.push(atom);
  }
  if (m.atoms.some(a => a.move)) { m.moveAxes = 'cartesian'; m.atoms.forEach(a => { if (!a.move) a.move = [true, true, true]; }); }
  if (!anyFixed) { m.atoms.forEach(a => delete a.move); m.moveAxes = null; }
  m.speciesLabels = m.atoms.some(a => a.label !== a.el);
  m.atoms.forEach(a => { if (!m.speciesLabels) a.label = undefined; });
  relabel(m);
  if (v.assume_isolated && /mt|martyna|m-t|esm/i.test(v.assume_isolated)) m.notes.push(`assume_isolated = '${v.assume_isolated}' (treated as periodic here).`);
  return finish(m);
}

/** Give atoms without labels the usual El1, El2… labels. */
function relabel(m) {
  const n = {};
  m.atoms.forEach(a => { n[a.el] = (n[a.el] || 0) + 1; if (!a.label) a.label = `${a.el}${n[a.el]}`; });
}

export function readQEOutput(text) {
  const r = parseQEOutput(text), g = r.final || r.initial;
  if (!g?.vecs || !g.atoms?.length) throw new Error('No geometry found in this QE output.');
  const m = newModel('qe-out', { pbc: [true, true, true], mat: fromRows(g.vecs) });
  m.atoms = g.atoms.map(a => {
    const p = g.coordType === 'crystal' ? toCart(m.mat, [a.x, a.y, a.z]) : [a.x, a.y, a.z];
    return { el: elementOf(a.elem), label: a.elem, x: p[0], y: p[1], z: p[2] };
  });
  // Fixed atoms: the last ATOMIC_POSITIONS block of the output keeps pw.x's 0/1 flags
  const blocks = [...String(text).matchAll(/ATOMIC_POSITIONS[^\n]*\n((?:[ \t]*[A-Za-z][\w-]*(?:[ \t]+[-+\d.Ee]+){3}(?:[ \t]+[01]){0,3}[ \t]*\n)+)/g)];
  const last = blocks.map(b => b[1].trim().split(/\n/)).filter(b => b.length === m.atoms.length).at(-1);   // skip a cut block
  if (last) {
    last.forEach((l, i) => { const t = l.trim().split(/\s+/); if (t.length >= 7) m.atoms[i].move = t.slice(4, 7).map(s => s === '1'); });
    if (m.atoms.some(a => a.move?.includes(false))) { m.moveAxes = 'cartesian'; m.atoms.forEach(a => { if (!a.move) a.move = [true, true, true]; }); }
    else m.atoms.forEach(a => delete a.move);
  }
  // Forces of the last SCF step (Ry/bohr in the file)
  const fb = [...String(text).matchAll(/Forces acting on atoms[^\n]*\n\s*\n((?:\s*atom\s+\d+\s+type\s+\d+\s+force\s*=\s*[-+\d.Ee\s]+?\n)+)/g)].at(-1);
  if (fb) {
    const rows = fb[1].trim().split(/\n/).map(l => l.split('=')[1].trim().split(/\s+/).map(Number));
    if (rows.length === m.atoms.length && !r.isVcRelax) rows.forEach((f, i) => { m.atoms[i].force = f.map(x => x * RY_BOHR_TO_EV_A); });
  }
  m.speciesLabels = m.atoms.some(a => a.label !== a.el);
  if (!m.speciesLabels) m.atoms.forEach(a => { a.label = undefined; });
  relabel(m);
  m.notes.push(`Geometry: ${g.source === 'final' ? 'final coordinates' : g.source === 'latest' ? 'latest complete step (not confirmed as final)' : 'starting geometry'} of the run.`);
  if (r.warnings.length) m.notes.push(`Interrupted output: ${r.warnings.at(-1)}`);
  return finish(m);
}

// ─── XSF ─────────────────────────────────────────────────────────────────────
export function readXSF(text) {
  const lines = String(text).split(/\r?\n/).map(l => l.replace(/#.*$/, '').trim());
  const m = newModel('xsf');
  let kind = null, mat = null, coords = null, steps = 0;
  const atomRow = l => { const t = l.split(/\s+/); return t.length >= 4 && /^([A-Za-z]{1,2}|\d+)$/.test(t[0]) && t.slice(1, 4).every(isNum) ? t : null; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], key = l.split(/\s+/)[0]?.toUpperCase();
    if (!key) continue;
    if (/^BEGIN_BLOCK_DATAGRID/.test(key) || /^BEGIN_BLOCK_BANDGRID/.test(key)) { const end = lines.findIndex((x, j) => j > i && /^END_BLOCK_/i.test(x)); i = end < 0 ? lines.length : end; m.notes.push('Data grids in the file were skipped.'); continue; }
    if (key === 'ANIMSTEPS') { steps = Number(l.split(/\s+/)[1]) || 0; continue; }
    if (['CRYSTAL', 'SLAB', 'POLYMER', 'MOLECULE'].includes(key)) { kind = key; continue; }
    if (key === 'PRIMVEC') {
      const rows = lines.slice(i + 1, i + 4).map(x => x.split(/\s+/).slice(0, 3).map(Number));
      if (rows.length < 3 || rows.some(r => r.length < 3 || r.some(x => !Number.isFinite(x)))) throw new Error('PRIMVEC needs three rows of three numbers.');
      mat = fromRows(rows); i += 3; continue;
    }
    if (key === 'PRIMCOORD') {
      const n = Number(lines[i + 1]?.split(/\s+/)[0]);
      if (!Number.isInteger(n) || n < 1) throw new Error('PRIMCOORD must be followed by the number of atoms.');
      coords = lines.slice(i + 2, i + 2 + n).map(atomRow);
      if (coords.length < n || coords.some(c => !c)) throw new Error(`PRIMCOORD declares ${n} atoms but the rows are incomplete.`);
      i += 1 + n; continue;
    }
    if (key === 'ATOMS') {
      const rows = []; let j = i + 1;
      while (j < lines.length && atomRow(lines[j])) rows.push(atomRow(lines[j++]));
      coords = rows; i = j - 1; continue;
    }
  }
  if (!coords?.length) throw new Error('No atoms found (expected a PRIMCOORD or ATOMS block).');
  if (steps > 1) { m.frames = steps; m.notes.push(`Animated file with ${steps} steps: the last step was read.`); }
  kind ||= mat ? 'CRYSTAL' : 'MOLECULE';
  m.pbc = kind === 'CRYSTAL' ? [true, true, true] : kind === 'SLAB' ? [true, true, false] : kind === 'POLYMER' ? [true, false, false] : [false, false, false];
  m.mat = kind === 'MOLECULE' ? null : mat;
  if (kind !== 'MOLECULE' && !mat) throw new Error(`${kind} needs a PRIMVEC block.`);
  if (kind === 'SLAB' || kind === 'POLYMER') m.notes.push(`${kind === 'SLAB' ? 'Slab (periodic in a and b)' : 'Polymer (periodic in a)'}: read with its full cell.`);
  m.atoms = coords.map(t => {
    const atom = { el: elementOf(t[0]), x: num(t[1]), y: num(t[2]), z: num(t[3]) };
    if (t.length >= 7 && t.slice(4, 7).every(isNum)) atom.force = t.slice(4, 7).map(x => num(x) * HARTREE);
    return atom;
  });
  relabel(m);
  return finish(m);
}

// ─── XYZ / extended XYZ ──────────────────────────────────────────────────────
function extxyzInfo(comment) {
  const info = {}, re = /(\w+)\s*=\s*("([^"]*)"|'([^']*)'|\{([^}]*)\}|(\S+))/g;
  let m;
  while ((m = re.exec(comment))) info[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? m[6];
  return info;
}

export function readXYZ(text) {
  const lines = String(text).split(/\r?\n/);
  const frames = [];
  for (let i = 0; i < lines.length;) {
    if (!lines[i].trim()) { i++; continue; }
    const n = Number(lines[i].trim());
    if (!Number.isInteger(n) || n < 1) { if (!frames.length) throw new Error('The first line of an XYZ file must be the number of atoms.'); break; }
    const rows = lines.slice(i + 2, i + 2 + n);
    if (rows.length < n || rows.some(r => !r.trim())) throw new Error(`The XYZ file declares ${n} atoms but has fewer rows.`);
    frames.push({ comment: lines[i + 1] ?? '', rows });
    i += 2 + n;
  }
  const f = frames.at(-1);
  const m = newModel('xyz');
  if (frames.length > 1) { m.frames = frames.length; m.notes.push(`${frames.length} frames: the last frame was read.`); }
  const info = extxyzInfo(f.comment);
  let cols = { species: 0, pos: 1, forces: null, move: null };
  if (info.properties) {
    const p = info.properties.split(':'); let c = 0; cols = { species: null, pos: null, forces: null, move: null };
    for (let k = 0; k + 2 < p.length; k += 3) {
      const name = p[k].toLowerCase(), w = Number(p[k + 2]);
      if (name === 'species' || name === 'element') cols.species = c;
      else if (name === 'pos' || name === 'positions') cols.pos = c;
      else if (name === 'forces' || name === 'force') cols.forces = c;
      else if (name === 'move_mask' && w === 3) cols.move = c;          // ASE: T = free to move along x, y, z
      c += w;
    }
    if (cols.species === null || cols.pos === null) throw new Error('Properties= must include species and pos.');
  }
  if (info.lattice) {
    const v = info.lattice.trim().split(/[\s,]+/).map(Number);
    if (v.length !== 9 || v.some(x => !Number.isFinite(x))) throw new Error('Lattice= must hold nine numbers.');
    m.mat = fromRows([v.slice(0, 3), v.slice(3, 6), v.slice(6, 9)]);
    const pb = (info.pbc || 'T T T').trim().split(/[\s,]+/);
    m.pbc = pb.length === 3 ? pb.map(t => /^(t|true|1)$/i.test(t)) : [true, true, true];
  }
  m.title = info.properties || info.lattice ? (info.name || info.config_type || '') : f.comment.trim();
  f.rows.forEach((row, i) => {
    const t = row.trim().split(/\s+/);
    const xyz = t.slice(cols.pos, cols.pos + 3).map(num);
    if (xyz.length < 3 || xyz.some(x => !Number.isFinite(x))) throw new Error(`Row ${i + 1} of the XYZ file is unreadable.`);
    const atom = { el: elementOf(t[cols.species]), x: xyz[0], y: xyz[1], z: xyz[2] };
    if (cols.forces !== null) { const fo = t.slice(cols.forces, cols.forces + 3).map(num); if (fo.length === 3 && fo.every(Number.isFinite)) atom.force = fo; }
    if (cols.move !== null) atom.move = t.slice(cols.move, cols.move + 3).map(f => /^(t|true|1)$/i.test(f));
    m.atoms.push(atom);
  });
  if (m.atoms.some(a => a.move?.includes(false))) m.moveAxes = 'cartesian'; else m.atoms.forEach(a => delete a.move);
  if (m.mat && !m.pbc.some(Boolean)) m.notes.push('Lattice given with pbc = F F F: kept as a box.');
  relabel(m);
  return finish(m);
}

// ─── MOL / SDF ───────────────────────────────────────────────────────────────
export function readMOL(text) {
  const all = String(text).split(/\r?\n/);
  const end = all.findIndex(l => l.startsWith('$$$$'));
  const lines = end >= 0 ? all.slice(0, end) : all;
  const m = newModel('mol', { bonds: [] });
  m.title = lines[0]?.trim() || '';
  if (end >= 0 && all.slice(end + 1).some(l => l.trim())) m.notes.push('SDF with several molecules: the first one was read.');
  const counts = lines[3] || '';
  if (/V3000/i.test(counts)) {
    // Join continuation lines (ending in "-")
    const v30 = []; let buf = '';
    for (const l of lines.slice(4)) {
      if (!/^M {2}V30 /.test(l)) { if (/^M {2}END/.test(l)) break; continue; }
      const body = l.slice(7);
      if (body.endsWith('-')) { buf += body.slice(0, -1); continue; }
      v30.push((buf + body).trim()); buf = '';
    }
    let block = null; const idx = {};
    for (const l of v30) {
      if (/^BEGIN\s+(\w+)/i.test(l)) { block = /^BEGIN\s+(\w+)/i.exec(l)[1].toUpperCase(); continue; }
      if (/^END\s+/i.test(l)) { block = null; continue; }
      const t = l.split(/\s+/);
      if (block === 'ATOM') { idx[t[0]] = m.atoms.length; m.atoms.push({ el: elementOf(t[1]), x: num(t[2]), y: num(t[3]), z: num(t[4]) }); }
      if (block === 'BOND') { const i = idx[t[2]], j = idx[t[3]]; if (i !== undefined && j !== undefined) m.bonds.push({ i, j, order: Number(t[1]) || 1 }); }
    }
  } else {
    const na = Number(counts.slice(0, 3)), nb = Number(counts.slice(3, 6));
    if (!Number.isInteger(na) || na < 1) throw new Error('Line 4 of a MOL file must hold the atom and bond counts.');
    for (let i = 0; i < na; i++) {
      const l = lines[4 + i];
      if (l === undefined || !l.trim() || /^M {2}/.test(l)) throw new Error(`The MOL file declares ${na} atoms but has fewer rows.`);
      let x = num(l.slice(0, 10)), y = num(l.slice(10, 20)), z = num(l.slice(20, 30)), sym = l.slice(31, 34).trim();
      if (![x, y, z].every(Number.isFinite) || !sym) { const t = l.trim().split(/\s+/); [x, y, z] = t.slice(0, 3).map(num); sym = t[3]; }
      m.atoms.push({ el: elementOf(sym), x, y, z });
    }
    for (let k = 0; k < (nb || 0); k++) {
      const l = lines[4 + na + k]; if (!l) break;
      let i = Number(l.slice(0, 3)), j = Number(l.slice(3, 6)), order = Number(l.slice(6, 9));
      if (!(i > 0 && j > 0)) { const t = l.trim().split(/\s+/).map(Number); [i, j, order] = t; }
      if (i > 0 && j > 0 && i <= na && j <= na) m.bonds.push({ i: i - 1, j: j - 1, order: order || 1 });
    }
  }
  relabel(m);
  return finish(m);
}

// ─── detection and dispatch ──────────────────────────────────────────────────
export const FORMAT_LABELS = {
  cif: 'CIF', poscar: 'POSCAR', 'qe-in': 'QE input', 'qe-out': 'QE output', xsf: 'XSF', xyz: 'XYZ', mol: 'MOL', vesta: 'VESTA',
};
export const STRUCTURE_ACCEPT = '.cif,.vesta,.vasp,.poscar,.contcar,.in,.pwi,.out,.pwo,.log,.txt,.xsf,.axsf,.xyz,.extxyz,.mol,.sdf,.sd,POSCAR,CONTCAR';

/** Format of a structure file from its contents (the name is only a hint). */
export function detectFormat(name, text) {
  const lower = String(name || '').toLowerCase().split(/[\\/]/).pop();
  const head = String(text).slice(0, 40000);
  const lines = head.split(/\r?\n/);
  if (isVesta(name, head)) return 'vesta';
  if (/^\s*data_/m.test(head) && /_atom_site_|_cell_length_a/.test(head)) return 'cif';
  if (/Program PWSCF|lattice parameter \(alat\)\s*=|crystal axes:/i.test(head)) return 'qe-out';
  if (/&SYSTEM\b/i.test(head) && /^\s*ATOMIC_POSITIONS\b/im.test(String(text))) return 'qe-in';
  if (/^\s*(PRIMVEC|PRIMCOORD|ATOMS|CRYSTAL|SLAB|POLYMER|MOLECULE|ANIMSTEPS)\b/m.test(head) && /^\s*(PRIMCOORD|ATOMS)\b/m.test(head)) return 'xsf';
  if (/V[23]000/.test(lines[3] || '') || /^M {2}END/m.test(head) && /\.(mol|sdf|sd)$/.test(lower)) return 'mol';
  const first = lines.findIndex(l => l.trim());
  if (first >= 0 && /^\s*\d+\s*$/.test(lines[first])) {
    const row = (lines[first + 2] || '').trim().split(/\s+/);
    if (row.length >= 4 && /^([A-Za-z]{1,3}|\d+)$/.test(row[0]) && row.slice(1, 4).every(isNum)) return 'xyz';
  }
  if (/(poscar|contcar)/.test(lower) || /\.vasp$/.test(lower)) return 'poscar';
  const nz = lines.map(l => l.trim()).filter(Boolean);
  if (nz.length >= 7 && /^[-+\d.Ee\s]+$/.test(nz[1]) && nz.slice(2, 5).every(l => l.split(/\s+/).slice(0, 3).every(isNum))) return 'poscar';
  if (/\.cif$/.test(lower)) return 'cif';
  if (/\.xsf$|\.axsf$/.test(lower)) return 'xsf';
  if (/\.(xyz|extxyz)$/.test(lower)) return 'xyz';
  if (/\.(mol|sdf|sd)$/.test(lower)) return 'mol';
  return null;
}

/** A VESTA project file: its structure (via the CIF reader, symmetry included) and its look in model.vesta. */
export function readVESTA(text) {
  const v = parseVesta(text), m = readCIF(vestaToCif(v));
  m.source = 'vesta'; m.title = v.title || m.title; m.vesta = v;
  return m;
}

const READERS = { vesta: readVESTA, cif: readCIF, poscar: readPOSCAR, 'qe-in': readQEInput, 'qe-out': readQEOutput, xsf: readXSF, xyz: readXYZ, mol: readMOL };

/** Read any supported structure file into the common model. */
export function readStructure(name, text) {
  const format = detectFormat(name, text);
  if (!format) throw new Error('Unrecognised format (expected CIF, VESTA, POSCAR/CONTCAR, Quantum ESPRESSO input or output, XSF, XYZ or MOL).');
  const model = READERS[format](text);
  if (!model.title) model.title = String(name || '').replace(/\.[^.]+$/, '');
  return model;
}

// ═════════════════════════════════════════════════════════════════════════════
//  Molecules in a box, whole molecules, bonds
// ═════════════════════════════════════════════════════════════════════════════

/** Smallest box around the atoms with `vacuum` Å on every side, atoms centred. Returns a new model. */
export function boxMolecule(model, vacuum = 7.5) {
  const v = Math.max(0, Number(vacuum) || 0);
  const lo = [0, 1, 2].map(k => Math.min(...model.atoms.map(a => [a.x, a.y, a.z][k])));
  const hi = [0, 1, 2].map(k => Math.max(...model.atoms.map(a => [a.x, a.y, a.z][k])));
  const size = [0, 1, 2].map(k => Math.max(hi[k] - lo[k] + 2 * v, 1));
  const shift = [0, 1, 2].map(k => size[k] / 2 - (lo[k] + hi[k]) / 2);
  return {
    ...model, mat: [[size[0], 0, 0], [0, size[1], 0], [0, 0, size[2]]], pbc: [true, true, true], boxed: v,
    atoms: model.atoms.map(a => ({ ...a, x: a.x + shift[0], y: a.y + shift[1], z: a.z + shift[2] })),
  };
}

/** Bonds by covalent radii (sum × 1.15, as in the viewers). With a cell, molecules cut by the cell edge are made whole. */
export function guessBonds(model) {
  const atoms = model.atoms, n = atoms.length;
  const cutoff = (a, b) => ((ELEMENTS[a.el]?.r || 1) + (ELEMENTS[b.el]?.r || 1)) * 1.15;
  if (!model.mat) {
    const bonds = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(atoms[j].x - atoms[i].x, atoms[j].y - atoms[i].y, atoms[j].z - atoms[i].z);
      if (d >= 0.1 && d <= cutoff(atoms[i], atoms[j])) bonds.push({ i, j, order: 1 });
    }
    return { atoms, bonds, cut: 0 };
  }
  // Every bond to every neighbouring image: { i, j, v (vector from i to the bonded image of j) }
  const cols = [0, 1, 2].map(k => col(model.mat, k)), links = [];
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
    const max = cutoff(atoms[i], atoms[j]);
    for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (let r = -1; r <= 1; r++) {
      if (i === j && (p > 0 || (p === 0 && (q > 0 || (q === 0 && r >= 0))))) continue;   // each self-image pair once, never itself
      const v = [0, 1, 2].map(k => [atoms[j].x, atoms[j].y, atoms[j].z][k] - [atoms[i].x, atoms[i].y, atoms[i].z][k] + p * cols[0][k] + q * cols[1][k] + r * cols[2][k]);
      const d = len(v);
      if (d >= 0.1 && d <= max) links.push({ i, j, v });
    }
  }
  // Walk along bonds from each unvisited atom and move its neighbours next to it
  const adj = atoms.map(() => []);
  links.forEach(l => { adj[l.i].push([l.j, l.v]); if (l.i !== l.j) adj[l.j].push([l.i, l.v.map(x => -x)]); });
  const pos = atoms.map(() => null);
  atoms.forEach((a, s) => {
    if (pos[s]) return;
    pos[s] = [a.x, a.y, a.z];
    const queue = [s];
    while (queue.length) {
      const i = queue.shift();
      for (const [j, v] of adj[i]) if (!pos[j]) { pos[j] = pos[i].map((x, k) => x + v[k]); queue.push(j); }
    }
  });
  const whole = atoms.map((a, i) => ({ ...a, x: pos[i][0], y: pos[i][1], z: pos[i][2] }));
  // A bond is kept when the whole molecule has it; any other is a bond of an endless (periodic) network
  const bonds = [];
  let cut = 0;
  links.forEach(l => {
    const ok = l.i !== l.j && [0, 1, 2].every(k => Math.abs(pos[l.j][k] - pos[l.i][k] - l.v[k]) < 1e-6);
    if (ok) bonds.push({ i: l.i, j: l.j, order: 1 }); else cut++;
  });
  return { atoms: whole, bonds, cut };
}

// ═════════════════════════════════════════════════════════════════════════════
//  Writers
// ═════════════════════════════════════════════════════════════════════════════

const cleanTitle = t => String(t || 'structure').replace(/[\r\n]+/g, ' ').trim() || 'structure';
const needCell = (model, what) => { if (!model.mat) throw new Error(`${what} needs a unit cell: put the molecule in a box first.`); };
const fracs = model => { const inv = invert3(model.mat); return model.atoms.map(a => mul(inv, [a.x, a.y, a.z])); };

// ─── where the atoms came from (e.g. PubChem), written into every saved file ─────────────
/** One line per source: "PubChem CID 2519 (Caffeine), https://…, retrieved 2026-11-15 …". */
export function sourceLines(model) {
  return (model.sources || []).map(s => [s.label || s.source, s.url, s.retrieved ? `retrieved ${s.retrieved}` : '', s.note].filter(Boolean).join(', ').replace(/[\r\n]+/g, ' '));
}
const shortSources = model => (model.sources || []).map(s => s.short || s.label).filter(Boolean).join('; ');

export function writeCIF(model) {
  needCell(model, 'CIF');
  const p = cellParameters(model.mat), f = fracs(model);
  const partial = model.atoms.some(a => !isFull(a.occ));
  const name = cleanTitle(model.title).replace(/[^A-Za-z0-9_.-]/g, '_');
  let o = `# Generated by Padarthkhoj Tools\n${sourceLines(model).map(l => `# Source: ${l}\n`).join('')}${orderingMark(model.orderingProblem)}data_${name}\n\n`;
  o += `_cell_length_a    ${fmt(p.a, 8)}\n_cell_length_b    ${fmt(p.b, 8)}\n_cell_length_c    ${fmt(p.c, 8)}\n`;
  o += `_cell_angle_alpha ${fmt(p.alpha, 6)}\n_cell_angle_beta  ${fmt(p.beta, 6)}\n_cell_angle_gamma ${fmt(p.gamma, 6)}\n\n`;
  o += `_symmetry_space_group_name_H-M  'P 1'\n_symmetry_Int_Tables_number     1\n\nloop_\n  _symmetry_equiv_pos_as_xyz\n  'x, y, z'\n\n`;
  o += `loop_\n  _atom_site_label\n  _atom_site_type_symbol\n  _atom_site_fract_x\n  _atom_site_fract_y\n  _atom_site_fract_z\n${partial ? '  _atom_site_occupancy\n' : ''}`;
  const n = {};
  model.atoms.forEach((a, i) => {
    n[a.el] = (n[a.el] || 0) + 1;
    o += `  ${`${a.el}${n[a.el]}`.padEnd(7)} ${a.el.padEnd(3)} ${fmt(f[i][0])} ${fmt(f[i][1])} ${fmt(f[i][2])}${partial ? ` ${Number.isFinite(a.occ ?? 1) ? fmt(a.occ ?? 1, 4) : '?'}` : ''}\n`;
  });
  return o;
}

/** Order in which POSCAR writes the atoms (grouped by element, in order of first appearance). */
export function poscarOrder(model) {
  const els = [...new Set(model.atoms.map(a => a.el))];
  return els.flatMap(el => model.atoms.map((a, i) => [a, i]).filter(([a]) => a.el === el).map(([, i]) => i));
}

export function writePOSCAR(model) {
  needCell(model, 'POSCAR');
  const order = poscarOrder(model), f = fracs(model);
  const els = [...new Set(model.atoms.map(a => a.el))];
  const sel = model.atoms.some(a => a.move?.includes(false));
  let o = `${cleanTitle(model.title)}${shortSources(model) ? ` | source: ${shortSources(model)}` : ''}\n   1.0\n`;
  for (let k = 0; k < 3; k++) o += `  ${col(model.mat, k).map(v => fmt(v, 10).padStart(16)).join(' ')}\n`;
  o += `  ${els.map(e => e.padStart(4)).join(' ')}\n  ${els.map(e => String(model.atoms.filter(a => a.el === e).length).padStart(4)).join(' ')}\n`;
  if (sel) o += 'Selective dynamics\n';
  o += 'Direct\n';
  for (const i of order) {
    const a = model.atoms[i];
    o += `  ${f[i].map(v => fmt(v, 10).padStart(14)).join(' ')}${sel ? `   ${(a.move || [true, true, true]).map(b => (b ? 'T' : 'F')).join(' ')}` : ''}\n`;
  }
  return o;
}

function kGrid(model) {
  const p = cellParameters(model.mat);
  return [p.a, p.b, p.c].map((L, k) => (model.pbc[k] === false || model.boxed !== undefined ? 1 : Math.max(1, Math.ceil(30 / L))));
}

export function writeQEInput(model) {
  needCell(model, 'A QE input');
  requireOrdered(model);
  // Species: keep pw.x labels (Fe1, Fe2 …) when the source had them
  const keyOf = a => (model.speciesLabels && a.label ? a.label : a.el);
  const kinds = [...new Set(model.atoms.map(keyOf))];
  const sp = model.qeSpecies || {};
  const f = fracs(model);
  const fixed = model.atoms.some(a => a.move?.includes(false));
  const molecule = model.boxed !== undefined;
  const prefix = cleanTitle(model.title).replace(/[^A-Za-z0-9_.-]/g, '_');
  // "!" comments inside a namelist are allowed by pw.x (INPUT_PW: "exactly as in fortran code")
  let o = `&CONTROL\n${sourceLines(model).map(l => `  ! Source: ${l}\n`).join('')}  calculation = '${fixed ? 'relax' : 'scf'}'\n  prefix = '${prefix}'\n  pseudo_dir = './pseudo'\n  outdir = './tmp'\n${fixed ? "  forc_conv_thr = 1.0d-3\n" : ''}/\n`;
  o += `&SYSTEM\n  ibrav = 0\n  nat = ${model.atoms.length}\n  ntyp = ${kinds.length}\n  ecutwfc = 40\n  ecutrho = 320\n  occupations = 'smearing'\n  smearing = 'mv'\n  degauss = 0.01\n${molecule ? "  assume_isolated = 'mt'\n" : ''}/\n`;
  o += `&ELECTRONS\n  conv_thr = 1.0d-8\n  mixing_beta = 0.4\n/\n${fixed ? '&IONS\n/\n' : ''}\n`;
  o += 'ATOMIC_SPECIES\n';
  for (const k of kinds) {
    const a = model.atoms.find(x => keyOf(x) === k);
    const mass = sp[k]?.mass || getAtomicMass(a.el) || 1;
    o += `  ${k.padEnd(4)} ${fmt(mass, 4).padStart(10)}  ${sp[k]?.upf || `${a.el}.UPF`}\n`;
  }
  o += '\nCELL_PARAMETERS angstrom\n';
  for (let k = 0; k < 3; k++) o += `  ${col(model.mat, k).map(v => fmt(v, 10).padStart(16)).join(' ')}\n`;
  o += '\nATOMIC_POSITIONS crystal\n';
  model.atoms.forEach((a, i) => {
    o += `  ${keyOf(a).padEnd(4)} ${f[i].map(v => fmt(v, 10).padStart(14)).join(' ')}${fixed ? `   ${(a.move || [true, true, true]).map(b => (b ? 1 : 0)).join(' ')}` : ''}\n`;
  });
  o += molecule ? '\nK_POINTS gamma\n' : `\nK_POINTS automatic\n  ${kGrid(model).join(' ')} 0 0 0\n`;
  return o;
}

export function writeXSF(model) {
  const z = a => ATOMIC_NUMBERS[a.el];
  const forces = model.atoms.some(a => a.force);
  const row = a => `${String(z(a)).padStart(3)} ${[a.x, a.y, a.z].map(v => fmt(v, 10).padStart(16)).join(' ')}${forces ? ` ${(a.force || [0, 0, 0]).map(v => fmt(v / HARTREE, 10).padStart(15)).join(' ')}` : ''}`;
  let o = `# ${cleanTitle(model.title)}\n# Generated by Padarthkhoj Tools${forces ? ' (forces in Hartree/Å)' : ''}\n${sourceLines(model).map(l => `# Source: ${l}\n`).join('')}`;
  if (!model.mat) return `${o}MOLECULE\nATOMS\n${model.atoms.map(row).join('\n')}\n`;
  const p = model.pbc;
  const kind = p[0] && p[1] && p[2] ? 'CRYSTAL' : p[0] && p[1] ? 'SLAB' : p[0] ? 'POLYMER' : 'CRYSTAL';
  o += `${kind}\nPRIMVEC\n`;
  for (let k = 0; k < 3; k++) o += `  ${col(model.mat, k).map(v => fmt(v, 10).padStart(16)).join(' ')}\n`;
  o += `PRIMCOORD\n${model.atoms.length} 1\n${model.atoms.map(row).join('\n')}\n`;
  return o;
}

export function writeXYZ(model) {
  const forces = model.atoms.some(a => a.force), fixed = model.atoms.some(a => a.move?.includes(false));
  const props = `Properties=species:S:1:pos:R:3${fixed ? ':move_mask:L:3' : ''}${forces ? ':forces:R:3' : ''}`;
  let comment;
  if (model.mat) {
    const lat = [0, 1, 2].flatMap(k => col(model.mat, k)).map(v => fmt(v, 8)).join(' ');
    comment = `Lattice="${lat}" ${props} pbc="${model.pbc.map(b => (b ? 'T' : 'F')).join(' ')}"`;
  } else comment = forces || fixed ? props : cleanTitle(model.title);
  if (shortSources(model)) comment += ` source="${shortSources(model).replace(/"/g, "'")}"`;
  const rows = model.atoms.map(a => `${a.el.padEnd(3)} ${[a.x, a.y, a.z].map(v => fmt(v, 8).padStart(15)).join(' ')}`
    + (fixed ? `  ${(a.move || [true, true, true]).map(b => (b ? 'T' : 'F')).join(' ')}` : '')
    + (forces ? ` ${(a.force || [0, 0, 0]).map(v => fmt(v, 8).padStart(14)).join(' ')}` : ''));
  return `${model.atoms.length}\n${comment}\n${rows.join('\n')}\n`;
}

/** MOL file: V2000 up to 999 atoms and bonds, otherwise V3000. Bonds come from the file or are guessed by distance. */
export function writeMOL(model) {
  let atoms = model.atoms, bonds = model.bonds;
  if (!bonds) ({ atoms, bonds } = guessBonds(model));
  const title = cleanTitle(model.title).slice(0, 80);
  const header = `${title}\n  Padarthkhoj Tools 3D\n${(shortSources(model) ? `Source: ${shortSources(model)}` : '').slice(0, 80)}\n`;
  if (atoms.length <= 999 && bonds.length <= 999) {
    let o = `${header}${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000\n`;
    for (const a of atoms) o += `${[a.x, a.y, a.z].map(v => fmt(v, 4).padStart(10)).join('')} ${a.el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0\n`;
    for (const b of bonds) o += `${String(b.i + 1).padStart(3)}${String(b.j + 1).padStart(3)}${String(b.order || 1).padStart(3)}  0\n`;
    return `${o}M  END\n`;
  }
  let o = `${header}  0  0  0     0  0            999 V3000\nM  V30 BEGIN CTAB\nM  V30 COUNTS ${atoms.length} ${bonds.length} 0 0 0\nM  V30 BEGIN ATOM\n`;
  atoms.forEach((a, i) => { o += `M  V30 ${i + 1} ${a.el} ${fmt(a.x, 4)} ${fmt(a.y, 4)} ${fmt(a.z, 4)} 0\n`; });
  o += 'M  V30 END ATOM\nM  V30 BEGIN BOND\n';
  bonds.forEach((b, k) => { o += `M  V30 ${k + 1} ${b.order || 1} ${b.i + 1} ${b.j + 1}\n`; });
  return `${o}M  V30 END BOND\nM  V30 END CTAB\nM  END\n`;
}

// ═════════════════════════════════════════════════════════════════════════════
//  Save as: targets, what is lost, writing
// ═════════════════════════════════════════════════════════════════════════════

export const SAVE_FORMATS = [
  { key: 'cif', label: 'CIF', ext: '.cif', write: writeCIF, cell: true },
  { key: 'poscar', label: 'POSCAR (VASP)', ext: '.vasp', write: writePOSCAR, cell: true },
  { key: 'qe-in', label: 'Quantum ESPRESSO input', ext: '.in', write: writeQEInput, cell: true },
  { key: 'xsf', label: 'XSF (XCrySDen, VESTA)', ext: '.xsf', write: writeXSF, cell: false },
  { key: 'xyz', label: 'XYZ / extended XYZ', ext: '.xyz', write: writeXYZ, cell: false },
  { key: 'mol', label: 'MOL (molecule)', ext: '.mol', write: writeMOL, cell: false },
];
const TARGET = Object.fromEntries(SAVE_FORMATS.map(f => [f.key, f]));
const SHORT = { cif: 'CIF', poscar: 'POSCAR', 'qe-in': 'A QE input', xsf: 'XSF', xyz: 'XYZ', mol: 'MOL' };

/** a along x and b in the xy plane (what a CIF reader rebuilds from lengths and angles). */
const standardOrientation = m => Math.abs(m[1][0]) < 1e-6 && Math.abs(m[2][0]) < 1e-6 && Math.abs(m[2][1]) < 1e-6 && m[0][0] > 0 && m[1][1] > 0;

/** True when the target format needs a cell the model does not have. */
export const needsBox = (model, target) => !model.mat && Boolean(TARGET[target]?.cell);

/**
 * What saving `model` as `target` keeps and loses.
 * Returns [{ level: 'lost' | 'changed' | 'note', text }].
 */
export function lossesFor(model, target) {
  const out = [], lost = text => out.push({ level: 'lost', text }), changed = text => out.push({ level: 'changed', text }), note = text => out.push({ level: 'note', text });
  const n = model.atoms.length;
  if (model.symmetryOps > 1) {
    if (target === 'cif') changed(`Space-group symmetry: written as P1 with all ${n} atoms (${model.asymmetric ?? '?'} unique sites × ${model.symmetryOps} operations in the original).`);
    else lost(`Space-group symmetry: ${SHORT[target]} has none, so all ${n} atoms are written out.`);
  }
  const unordered = model.orderingProblem || atomsOrderingProblem(model.atoms);
  if (unordered && target === 'qe-in') lost(`Not possible: ${unordered} pw.x needs one whole atom on every site.`);
  else if (model.partialSites && target !== 'cif') lost(`Partial occupancies on ${model.partialSites} site${model.partialSites > 1 ? 's' : ''}: every site is written as a full atom.`);
  else if (unordered && target === 'cif') changed(`This is not an ordered structure. ${unordered} Where elements share a site only one is saved: keep the original CIF.`);
  else if (unordered) lost(`This is not an ordered structure. ${unordered}`);
  if (model.mat && target === 'mol') lost('The unit cell and periodicity (MOL has no cell).');
  if (model.mat && target === 'mol') {
    const { cut } = guessBonds(model);
    if (cut) lost(`${cut} bond${cut > 1 ? 's' : ''} across the cell edge of an extended network (MOL can only hold a finite molecule).`);
    else note('Bonds are guessed from distances; molecules cut by the cell edge are made whole.');
  } else if (target === 'mol' && !model.bonds) note('Bonds are guessed from distances (all written as single bonds).');
  if (!model.mat && TARGET[target]?.cell) changed('A box is added around the molecule (the format needs a cell).');
  if (model.mat && model.pbc.some(p => !p) && ['cif', 'poscar', 'qe-in'].includes(target)) changed(`Periodicity: the file marks only ${['a', 'b', 'c'].filter((_, k) => model.pbc[k]).join(', ') || 'no'} direction${model.pbc.filter(Boolean).length === 1 ? '' : 's'} as periodic; ${SHORT[target]} treats the cell as periodic in all three.`);
  const fixedCount = model.atoms.filter(a => a.move?.includes(false)).length;
  if (fixedCount) {
    if (target === 'xyz') note(`Fixed atoms (${fixedCount}) are kept as ASE's move_mask column (extended XYZ).`);
    else if (target === 'poscar' || target === 'qe-in') {
      const axesDiffer = (target === 'poscar' && model.moveAxes === 'cartesian') || (target === 'qe-in' && model.moveAxes === 'lattice');
      const aligned = model.mat && [[0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1]].every(([i, k]) => Math.abs(model.mat[i][k]) < 1e-6);
      const partial = model.atoms.some(a => a.move && a.move.some(Boolean) && a.move.includes(false));
      if (axesDiffer && partial && !aligned) changed(`Fixed atoms (${fixedCount}): ${target === 'poscar' ? 'QE fixes x, y, z; POSCAR fixes along a, b, c' : 'POSCAR fixes along a, b, c; QE fixes x, y, z'}. They differ in this skewed cell for atoms fixed in only some directions.`);
      else note(`Fixed atoms (${fixedCount}) are kept${target === 'poscar' ? ' as Selective dynamics' : ' as if_pos flags'}.`);
    } else lost(`Fixed-atom flags on ${fixedCount} atom${fixedCount > 1 ? 's' : ''} (${SHORT[target]} has no place for them).`);
  }
  if (model.atoms.some(a => a.force)) { if (target === 'xsf' || target === 'xyz') note('Forces are kept.'); else lost('Forces on the atoms.'); }
  if (model.bonds?.length && target !== 'mol') lost(`The ${model.bonds.length} bonds written in the MOL file${model.bonds.some(b => b.order > 1) ? ' (with bond orders)' : ''}.`);
  if (model.speciesLabels && target !== 'qe-in') lost(`Species labels (${[...new Set(model.atoms.map(a => a.label))].slice(0, 4).join(', ')}…): atoms are written by element only.`);
  if (target === 'poscar') {
    const order = poscarOrder(model);
    if (order.some((v, i) => v !== i)) changed('Atom order: POSCAR groups atoms by element, so the order changes.');
  }
  if (target === 'cif' && model.mat && !standardOrientation(model.mat)) note('CIF stores only the cell lengths and angles, so the cell is turned to the standard orientation (a along x, b in the xy plane). The crystal itself is unchanged.');
  if (target === 'qe-in') note('Cutoffs, smearing, k-points and pseudopotential file names are placeholders: check them before running.');
  if (target === 'mol' && (n > 999)) note('More than 999 atoms: written as MOL V3000.');
  if (model.source === 'qe-out') note('Only the geometry is saved (energies and other run data stay in the output).');
  if (model.frames > 1) note(`Only the last of ${model.frames} frames is saved.`);
  return out;
}

/** Write `model` as `target`. options.vacuum puts a molecule in a box when the format needs one. Returns { text, ext }. */
export function writeStructure(model, target, { vacuum = 7.5 } = {}) {
  const f = TARGET[target];
  if (!f) throw new Error(`Unknown format “${target}”.`);
  const m = needsBox(model, target) ? boxMolecule(model, vacuum) : model;
  return { text: f.write(m), ext: f.ext };
}

/** Model from a viewer's structure ({ mat | null, atoms:[{ sym | el | element, label, x, y, z, occupancy }] }), e.g. after editing. */
export function modelFromCifData(cifData, extra = {}) {
  const m = newModel(extra.source || 'cif', { mat: cifData.mat || null, ...extra });
  m.atoms = cifData.atoms.map(a => ({ el: elementOf(a.el || a.sym || a.element), label: a.label, x: a.x ?? a.cx, y: a.y ?? a.cy, z: a.z ?? a.cz, occ: a.occupancy ?? 1 }));
  m.pbc = m.mat ? [true, true, true] : [false, false, false];
  relabel(m);
  m.partialSites = m.atoms.filter(a => !isFull(a.occ)).length;
  if (cifData.orderingProblem) m.orderingProblem = cifData.orderingProblem;
  return m;
}
