// ─────────────────────────────────────────────────────────────────────────────
// QE pw.x input helper: what a parameter means, and checks of a whole input file.
// Works without a model (the ✦ Assistant can add a friendlier explanation when one is on).
// Values and rules follow the pw.x input description (INPUT_PW); the checks are the
// common mistakes, not a full validation.
// ─────────────────────────────────────────────────────────────────────────────

import { mixedFunctionals } from './pseudoInfo.js';

/** [namelist, meaning, typical / allowed values]. */
export const PW_PARAMS = {
  calculation: ['CONTROL', 'What pw.x does: scf, nscf, bands, relax (atoms move), md, vc-relax (atoms and cell), vc-md.', "'scf' | 'nscf' | 'bands' | 'relax' | 'md' | 'vc-relax' | 'vc-md'"],
  prefix: ['CONTROL', 'Name used for the files in outdir; nscf / bands / projwfc must use the same prefix as the scf run.', "'pwscf' by default"],
  outdir: ['CONTROL', 'Folder for the wavefunctions and charge density (prefix.save).', "'./' by default; use a fast scratch disk"],
  pseudo_dir: ['CONTROL', 'Folder with the pseudopotential files named in ATOMIC_SPECIES.', "'$HOME/espresso/pseudo/' by default"],
  tprnfor: ['CONTROL', 'Print the forces on atoms.', '.true. for relax runs (already on)'],
  tstress: ['CONTROL', 'Print the stress tensor.', '.true. needed for vc-relax (already on)'],
  forc_conv_thr: ['CONTROL', 'Relaxation stops when every force component is below this (Ry/bohr).', '1.0d-3 (default); 1.0d-4 for accurate geometries'],
  etot_conv_thr: ['CONTROL', 'Relaxation stops when the total energy changes less than this between steps (Ry).', '1.0d-4 (default); 1.0d-5 for accurate'],
  nstep: ['CONTROL', 'Most ionic steps in relax / md.', '50 by default for relax'],
  restart_mode: ['CONTROL', "'from_scratch' or 'restart' (continue an interrupted run from outdir).", "'from_scratch'"],
  max_seconds: ['CONTROL', 'Stop cleanly and write restart files after this many seconds (set below the queue time limit).', 'e.g. 0.95 × wall time'],
  verbosity: ['CONTROL', "'high' prints more, e.g. all k-points and eigenvalues.", "'low' (default) | 'high'"],
  ibrav: ['SYSTEM', 'Bravais lattice. 0 = give the cell in CELL_PARAMETERS; other numbers use celldm(1–6) or A, B, C, cosAB….', '0 is the safest with structures from files'],
  'celldm(1)': ['SYSTEM', 'Lattice parameter a in bohr (1 Å = 1.8897 bohr). Use either celldm or A, not both.', 'e.g. 7.37 for Si'],
  A: ['SYSTEM', 'Lattice parameter a in Å. Use either A or celldm, not both.', ''],
  nat: ['SYSTEM', 'Number of atoms in the cell = lines in ATOMIC_POSITIONS.', ''],
  ntyp: ['SYSTEM', 'Number of atom types = lines in ATOMIC_SPECIES.', ''],
  ecutwfc: ['SYSTEM', 'Plane-wave cut-off for the wavefunctions (Ry). Check the value suggested in the pseudopotential files and test convergence.', '30–60 Ry (NC / USPP / PAW, depends on the pseudopotentials)'],
  ecutrho: ['SYSTEM', 'Cut-off for the charge density (Ry). Default 4 × ecutwfc is right for norm-conserving; ultrasoft and PAW need about 8–12 × ecutwfc.', '4 × ecutwfc (NC), 8–12 × ecutwfc (USPP / PAW)'],
  occupations: ['SYSTEM', "'smearing' for metals and anything that may be metallic; 'fixed' only for insulators with a gap; 'tetrahedra' for DOS in nscf.", "'smearing' | 'fixed' | 'tetrahedra' | 'tetrahedra_opt'"],
  smearing: ['SYSTEM', 'Smearing type with occupations = smearing.', "'gaussian' | 'mv' (Marzari–Vanderbilt) | 'mp' (Methfessel–Paxton) | 'fd'"],
  degauss: ['SYSTEM', 'Smearing width (Ry).', '0.005–0.02 Ry'],
  nspin: ['SYSTEM', '1 = no spin, 2 = spin-polarised (collinear magnetism); set starting_magnetization too.', '1 | 2'],
  'starting_magnetization(i)': ['SYSTEM', 'Starting spin polarisation of type i, from −1 to 1. With nspin = 2 at least one must be non-zero or the run may stay non-magnetic.', 'e.g. 0.5 for Fe'],
  tot_magnetization: ['SYSTEM', 'Fix the total magnetisation (number of up − down electrons).', '−1 = not fixed (default)'],
  nbnd: ['SYSTEM', 'Number of bands. More bands are needed for metals, nscf DOS and band structures (empty states).', 'default: half the electrons (+20 % for metals)'],
  input_dft: ['SYSTEM', 'Override the functional of the pseudopotentials (mixing functionals is usually a mistake).', "e.g. 'PBE', 'PBEsol'"],
  vdw_corr: ['SYSTEM', 'Van der Waals correction.', "'grimme-d3' | 'grimme-d2' | 'ts' | 'xdm' | 'mbd'"],
  lda_plus_u: ['SYSTEM', 'Hubbard U (older syntax; QE ≥ 7.1 uses the HUBBARD card).', '.true. with Hubbard_U(i)'],
  assume_isolated: ['SYSTEM', 'Corrections for molecules / charged cells in a box.', "'mt' (Martyna–Tuckerman) | 'makov-payne' | 'esm'"],
  edir: ['SYSTEM', 'Direction of the dipole correction (1, 2, 3 = a, b, c) with tefield / dipfield, for slabs.', '3 for a slab along c'],
  conv_thr: ['ELECTRONS', 'SCF stops when the estimated energy error is below this (Ry). Scale with system size.', '1.0d-6 (default); 1.0d-8 for phonons / accurate forces'],
  mixing_beta: ['ELECTRONS', 'How much of the new density is mixed in each SCF step. Lower it if the SCF does not converge.', '0.7 (default); 0.1–0.3 for slabs, magnetic or hard cases'],
  mixing_mode: ['ELECTRONS', "'local-TF' helps inhomogeneous systems (slabs, surfaces with adsorbates).", "'plain' | 'TF' | 'local-TF'"],
  electron_maxstep: ['ELECTRONS', 'Most SCF iterations.', '100 (default); 200–300 for hard cases'],
  diagonalization: ['ELECTRONS', 'Eigen-solver.', "'david' (default) | 'cg' (slower, more robust) | 'ppcg' | 'paro'"],
  ion_dynamics: ['IONS', 'Algorithm that moves the atoms.', "'bfgs' (relax) | 'damp' | 'verlet' (md)"],
  cell_dynamics: ['CELL', 'Algorithm that changes the cell in vc-relax.', "'bfgs' | 'damp-w' | 'none'"],
  cell_dofree: ['CELL', 'Which cell parameters may change (e.g. only in-plane for slabs).', "'all' | 'ibrav' | '2Dxy' | 'shape' | 'volume' …"],
  press_conv_thr: ['CELL', 'vc-relax stops when the pressure is below this (kbar).', '0.5 (default)'],
  K_POINTS: ['card', "k-point grid: 'automatic' n1 n2 n3 s1 s2 s3 (Monkhorst–Pack), 'gamma', or a list (tpiba / crystal / *_b for paths).", 'denser for metals; 1 along a vacuum direction'],
  ATOMIC_SPECIES: ['card', 'One line per type: symbol, mass, pseudopotential file.', ''],
  ATOMIC_POSITIONS: ['card', 'One line per atom: symbol, x y z, optional 0/1 flags to fix directions in relax. Units: alat | bohr | angstrom | crystal.', '{crystal} or {angstrom}'],
  CELL_PARAMETERS: ['card', 'The three cell vectors (rows) with ibrav = 0. Units: alat | bohr | angstrom.', '{angstrom}'],
  HUBBARD: ['card', 'Hubbard U / V for QE ≥ 7.1, e.g. "U Fe-3d 4.0" with projection type in braces.', "{ortho-atomic}"],
};
const PARAM_INDEX = new Map(Object.keys(PW_PARAMS).map(k => [k.toLowerCase().replace(/\(.*\)/, ''), k]));

/** Explain one parameter: { name, namelist, text, typical } or null. */
export function explainParam(word) {
  const key = String(word || '').trim().toLowerCase().replace(/\(.*\)$/, '').replace(/^&/, '');
  const k = PARAM_INDEX.get(key) || PARAM_INDEX.get(key.replace(/s$/, ''));
  if (!k) return null;
  const [namelist, text, typical] = PW_PARAMS[k];
  return { name: k, namelist, text, typical };
}

/** Parameters named in a sentence ("what is ecutrho", "explain degauss and smearing"). */
export function paramsIn(sentence) {
  const out = [];
  for (const w of String(sentence || '').toLowerCase().split(/[^a-z0-9_()]+/)) { const e = explainParam(w); if (e && !out.some(x => x.name === e.name)) out.push(e); }
  return out;
}

// ── reading an input file ──
const num = v => { const t = String(v).trim().replace(/[dD]/, 'e'); const n = Number(t); return Number.isFinite(n) ? n : null; };
const str = v => String(v).trim().replace(/^['"]|['"]$/g, '');

/** { namelists: { CONTROL: {k: raw}, … }, cards: { NAME: { option, lines[] } } } — enough for the checks below. */
export function readPwInput(text) {
  const namelists = {}, cards = {};
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  let nl = null, card = null;
  for (const raw of lines) {
    const line = raw.replace(/!.*$/, '').trim(); if (!line) continue;
    const m = /^&(\w+)/.exec(line);
    if (m) { nl = m[1].toUpperCase(); namelists[nl] ||= {}; card = null; const rest = line.slice(m[0].length); if (rest.trim()) assign(namelists[nl], rest); continue; }
    if (nl) { if (line === '/') { nl = null; continue; } assign(namelists[nl], line.replace(/\/\s*$/, '')); if (/\/\s*$/.test(line)) nl = null; continue; }
    const c = /^([A-Z_]+)\s*[({]?\s*([\w-]*)\s*[)}]?\s*$/.exec(line);
    if (c && /^(ATOMIC_SPECIES|ATOMIC_POSITIONS|K_POINTS|CELL_PARAMETERS|OCCUPATIONS|CONSTRAINTS|ATOMIC_FORCES|ADDITIONAL_K_POINTS|SOLVENTS|HUBBARD)$/.test(c[1])) { card = c[1]; cards[card] = { option: c[2].toLowerCase(), lines: [] }; continue; }
    if (card) cards[card].lines.push(line);
  }
  return { namelists, cards };
}
function assign(target, text) {
  for (const part of text.split(/,(?=\s*[A-Za-z_][\w()]*\s*=)/)) {
    const m = /^\s*([A-Za-z_][\w]*(?:\(\s*\d+\s*(?:,\s*\d+\s*)*\))?)\s*=\s*(.+?)\s*,?\s*$/.exec(part);
    if (m) target[m[1].toLowerCase().replace(/\s+/g, '')] = m[2];
  }
}

/**
 * Checks of a pw.x input: [{ level: 'error' | 'warning' | 'tip', param, text }].
 * Only clear rules from the pw.x documentation and common practice.
 */
export function checkPwInput(text) {
  const { namelists: N, cards: C } = readPwInput(text), out = [];
  const add = (level, param, msg) => out.push({ level, param, text: msg });
  const ctl = N.CONTROL || {}, sys = N.SYSTEM || {}, el = N.ELECTRONS || {};
  if (!N.SYSTEM) { add('error', 'SYSTEM', 'No &SYSTEM namelist: pw.x needs ibrav, nat, ntyp and ecutwfc there.'); return out; }
  const calc = str(ctl.calculation || 'scf').toLowerCase();
  const nat = num(sys.nat), ntyp = num(sys.ntyp), ibrav = num(sys.ibrav), ecw = num(sys.ecutwfc), ecr = num(sys.ecutrho);
  if (sys.ibrav === undefined) add('error', 'ibrav', 'ibrav is missing (use 0 and give CELL_PARAMETERS).');
  if (nat === null) add('error', 'nat', 'nat is missing.');
  if (ntyp === null) add('error', 'ntyp', 'ntyp is missing.');
  if (ecw === null) add('error', 'ecutwfc', 'ecutwfc is missing.');
  const species = C.ATOMIC_SPECIES?.lines || [], positions = C.ATOMIC_POSITIONS?.lines || [];
  if (!C.ATOMIC_SPECIES) add('error', 'ATOMIC_SPECIES', 'ATOMIC_SPECIES card is missing.');
  else if (ntyp !== null && species.length !== ntyp) add('error', 'ntyp', `ntyp = ${ntyp} but ATOMIC_SPECIES has ${species.length} line${species.length === 1 ? '' : 's'}.`);
  if (!C.ATOMIC_POSITIONS) add('error', 'ATOMIC_POSITIONS', 'ATOMIC_POSITIONS card is missing.');
  else {
    if (nat !== null && positions.length !== nat) add('error', 'nat', `nat = ${nat} but ATOMIC_POSITIONS has ${positions.length} line${positions.length === 1 ? '' : 's'}.`);
    if (!C.ATOMIC_POSITIONS.option) add('warning', 'ATOMIC_POSITIONS', 'ATOMIC_POSITIONS has no units: pw.x then assumes alat (and warns). Write {crystal} or {angstrom}.');
    const known = new Set(species.map(l => l.split(/\s+/)[0]));
    const unknown = [...new Set(positions.map(l => l.split(/\s+/)[0]).filter(s => s && !known.has(s)))];
    if (species.length && unknown.length) add('error', 'ATOMIC_SPECIES', `Atoms ${unknown.join(', ')} in ATOMIC_POSITIONS have no line in ATOMIC_SPECIES.`);
    if (calc === 'scf' || calc === 'nscf' || calc === 'bands') { if (positions.some(l => /\s[01]\s+[01]\s+[01]\s*$/.test(l) && l.trim().split(/\s+/).length === 7)) add('tip', 'ATOMIC_POSITIONS', 'Fix flags (0/1) only matter in relax / md runs.'); }
  }
  const mixed = mixedFunctionals(species.map(l => l.split(/\s+/)).map(w => [w[0], w[2]]));
  if (mixed && !str(sys.input_dft || '')) add('warning', 'ATOMIC_SPECIES', `Pseudopotentials made with different functionals (from the file names): ${mixed}. pw.x stops with "conflicting values" unless input_dft is set.`);
  if (ibrav === 0 && !C.CELL_PARAMETERS) add('error', 'CELL_PARAMETERS', 'ibrav = 0 needs the CELL_PARAMETERS card.');
  if (ibrav !== null && ibrav !== 0 && sys['celldm(1)'] === undefined && sys.a === undefined) add('error', 'celldm(1)', `ibrav = ${ibrav} needs celldm(1) or A.`);
  if (sys['celldm(1)'] !== undefined && sys.a !== undefined) add('error', 'A', 'Give either celldm(1) or A, not both.');
  if (C.CELL_PARAMETERS && !C.CELL_PARAMETERS.option && sys['celldm(1)'] === undefined && sys.a === undefined) add('warning', 'CELL_PARAMETERS', 'CELL_PARAMETERS without units: write {angstrom} or {bohr}.');
  if (!C.K_POINTS) add('warning', 'K_POINTS', 'No K_POINTS card: pw.x uses only the Γ point.');
  else if (C.K_POINTS.option === 'automatic') {
    const k = (C.K_POINTS.lines[0] || '').split(/\s+/).map(Number);
    if (k.length < 6 || k.slice(0, 3).some(v => !(v >= 1))) add('error', 'K_POINTS', 'K_POINTS automatic needs a line "n1 n2 n3 s1 s2 s3".');
    else if (k.slice(0, 3).every(v => v === 1) && (str(sys.occupations) === 'smearing')) add('warning', 'K_POINTS', 'Only one k-point with smearing: a metal needs a denser grid (unless this is a large molecule / cluster).');
  }
  if (ecw !== null && ecr !== null) {
    const uspp = species.some(l => /(uspp|rrkjus|\.us\.|paw|gbrv)/i.test(l));
    if (ecr < 4 * ecw - 1e-9) add('error', 'ecutrho', `ecutrho (${ecr}) is below 4 × ecutwfc (${4 * ecw}); it must be at least that.`);
    else if (uspp && ecr < 8 * ecw - 1e-9) add('warning', 'ecutrho', `Ultrasoft / PAW pseudopotentials usually need ecutrho ≈ 8–12 × ecutwfc (now ${+(ecr / ecw).toFixed(1)} ×).`);
  } else if (ecw !== null && species.some(l => /(uspp|rrkjus|\.us\.|paw|gbrv)/i.test(l))) add('warning', 'ecutrho', `Ultrasoft / PAW pseudopotentials: set ecutrho ≈ 8–12 × ecutwfc (default is only 4 × = ${4 * ecw} Ry).`);
  if (ecw !== null && ecw < 20) add('warning', 'ecutwfc', `ecutwfc = ${ecw} Ry is very low for most pseudopotentials.`);
  const occ = str(sys.occupations || 'fixed').toLowerCase();
  if (occ === 'smearing' && sys.degauss === undefined) add('warning', 'degauss', 'occupations = smearing without degauss (default 0): set degauss, e.g. 0.01 Ry.');
  if (occ !== 'smearing' && sys.degauss !== undefined) add('tip', 'degauss', 'degauss is set but occupations is not smearing, so it is not used.');
  if (occ === 'fixed' && num(sys.nspin) === 2 && sys.tot_magnetization === undefined) add('error', 'occupations', "nspin = 2 with occupations = 'fixed' needs tot_magnetization (or use smearing).");
  if (num(sys.nspin) === 2 && !Object.keys(sys).some(k => k.startsWith('starting_magnetization') && Math.abs(num(sys[k]) || 0) > 0) && sys.tot_magnetization === undefined) add('warning', 'starting_magnetization(i)', 'nspin = 2 but no starting_magnetization: the run will likely end non-magnetic.');
  if ((calc === 'relax' || calc === 'vc-relax' || calc === 'md' || calc === 'vc-md') && !N.IONS) add('error', 'ion_dynamics', `calculation = '${calc}' needs an &IONS namelist (it can be empty).`);
  if ((calc === 'vc-relax' || calc === 'vc-md') && !N.CELL) add('error', 'cell_dynamics', `calculation = '${calc}' needs a &CELL namelist.`);
  if ((calc === 'nscf' || calc === 'bands') && ctl.prefix === undefined) add('tip', 'prefix', `${calc} reads the scf result: use the same prefix and outdir as the scf run.`);
  if (calc === 'nscf' && occ === 'smearing') add('tip', 'occupations', "For a DOS in nscf, occupations = 'tetrahedra_opt' with a denser k grid gives smoother results.");
  const ct = num(el.conv_thr); if (ct !== null && ct > 1e-5) add('warning', 'conv_thr', `conv_thr = ${el.conv_thr} is loose; 1.0d-6 or lower is usual (1.0d-8 for accurate forces).`);
  if (ct !== null && (calc === 'relax' || calc === 'vc-relax') && ct > 1e-6) add('tip', 'conv_thr', 'Relaxations need accurate forces: conv_thr ≤ 1.0d-7 is safer.');
  const beta = num(el.mixing_beta); if (beta !== null && (beta <= 0 || beta > 1)) add('error', 'mixing_beta', 'mixing_beta must be between 0 and 1.');
  if (str(sys.vdw_corr || '') && str(sys.input_dft || '').toLowerCase().includes('vdw')) add('warning', 'vdw_corr', 'Both a vdW functional and vdw_corr: the dispersion is counted twice.');
  if (!out.length) add('tip', '', 'No problems found by these checks (they cover common mistakes only).');
  return out;
}
