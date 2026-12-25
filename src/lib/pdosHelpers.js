// ─────────────────────────────────────────────────────────────────────────────
// PDOS Analyzer ease-of-use helpers (DOM-free, tested):
//  • E_F from a pw.x output dropped with the PDOS files
//  • "metal + first neighbours" one-click picks
//  • a group library kept between projects (checked against the structure)
//  • the first-use guide and the keyboard / mouse shortcuts
// ─────────────────────────────────────────────────────────────────────────────

/** Is this a pw.x output (scf / nscf / bands / relax)? */
export function isPwOutput(text) { return /Program PWSCF/.test(String(text || '').slice(0, 20000)) || /the Fermi energy is|highest occupied(, lowest unoccupied)? level/i.test(String(text || '')); }

/**
 * The Fermi energy printed by pw.x (last one in the file, eV) with the run type.
 * → { fermi, kind: 'scf' | 'nscf' | 'relax' | 'bands' | 'pw', source, up?, down? } or null.
 * Spin with two Fermi energies: their mean (and both). Insulators: the highest occupied level
 * (or mid-gap when the lowest unoccupied level is printed too).
 */
export function readQeFermi(text) {
  const s = String(text || '');
  const kind = /Band Structure Calculation/.test(s) ? (/calculation\s*=\s*['"]?bands/i.test(s) ? 'bands' : 'nscf')
    : /BFGS Geometry Optimization|bfgs converged|vc-relax|Geometry Optimization/i.test(s) ? 'relax'
      : /Self-consistent Calculation/.test(s) ? 'scf' : 'pw';
  const last = (re) => { let m, out = null; const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`); while ((m = r.exec(s))) out = m; return out; };
  let m = last(/the Fermi energy is\s+(-?\d+\.\d+)\s*ev/i);
  if (m) return { fermi: Number(m[1]), kind, source: 'Fermi energy' };
  m = last(/the spin up\/dw Fermi energies are\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s*ev/i);
  if (m) { const up = Number(m[1]), down = Number(m[2]); return { fermi: +((up + down) / 2).toFixed(4), kind, source: 'mean of the spin-up / spin-down Fermi energies', up, down }; }
  m = last(/highest occupied, lowest unoccupied level \(ev\):\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)/i);
  if (m) { const vbm = Number(m[1]), cbm = Number(m[2]); return { fermi: vbm, kind, source: `highest occupied level (gap ${(cbm - vbm).toFixed(3)} eV; mid-gap ${((vbm + cbm) / 2).toFixed(4)})`, vbm, cbm }; }
  m = last(/highest occupied level \(ev\):\s+(-?\d+\.\d+)/i);
  if (m) return { fermi: Number(m[1]), kind, source: 'highest occupied level' };
  return null;
}

/** Of several pw.x outputs, the one projwfc.x most likely used: nscf > scf > relax > others; later files win ties. */
export function pickFermi(list) {
  const rank = { nscf: 4, bands: 1, scf: 3, relax: 2, pw: 0 };
  return list.filter(x => x?.fermi !== undefined).reduce((best, x) => (!best || rank[x.kind] >= rank[best.kind] ? x : best), null);
}

// ── one-click picks ──
const D_BLOCK = new Set('Sc Ti V Cr Mn Fe Co Ni Cu Zn Y Zr Nb Mo Tc Ru Rh Pd Ag Cd Hf Ta W Re Os Ir Pt Au Hg La Ce Pr Nd Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Th U'.split(' '));
export const isMetalCentre = el => D_BLOCK.has(el);

/** The orbital a "metal + neighbours" recipe uses for each side: d (f for lanthanides / actinides) and p (s for H). */
export function recipeOrbitals(el, available) {
  const has = o => available.includes(o);
  const metal = /^(La|Ce|Pr|Nd|Sm|Eu|Gd|Tb|Dy|Ho|Er|Tm|Yb|Lu|Th|U)$/.test(el) && has('f') ? ['f'] : has('d') ? ['d'] : [];
  return { metal, neighbour: has('p') ? ['p'] : has('s') ? ['s'] : [] };
}

/**
 * "M + first neighbours": centres = every M atom (with PDOS), shell = atoms within `radius` Å of any of them
 * (not M itself). withinFn(centres, radius) → [{atomNumber, distance}] (pdosStructure.atomsWithin).
 */
export function metalShell(structure, el, pickable, radius, withinFn) {
  const ok = new Set(pickable);
  const centres = structure.atoms.map((a, i) => (a.el === el ? i + 1 : 0)).filter(n => n && ok.has(n));
  if (!centres.length) return { centres: [], shell: [], elements: [] };
  const shell = [...new Set(withinFn(centres, radius).map(x => x.atomNumber))].filter(n => ok.has(n) && structure.atoms[n - 1].el !== el).sort((a, b) => a - b);
  const elements = [...new Set(shell.map(n => structure.atoms[n - 1].el))];
  return { centres, shell, elements };
}

// ── group library ──
export const GROUP_LIBRARY_KEY = 'padarthkhoj-pdos-group-library';

/** A saved set of groups with what is needed to check it fits another structure. */
export function makeGroupSet(name, groups, structure) {
  return {
    name: String(name || 'Groups').slice(0, 60), saved: new Date().toISOString().slice(0, 10),
    atomCount: structure?.atomCount || 0, formula: formulaOf(structure),
    groups: groups.map(g => ({ name: g.name, colour: g.colour, plot: g.plot !== false, atoms: [...g.atoms], orbitals: g.orbitals?.length ? [...g.orbitals] : undefined, elements: g.atoms.map(n => structure?.atoms?.[n - 1]?.el || '?') })),
  };
}
export function formulaOf(structure) {
  const c = {}; (structure?.atoms || []).forEach(a => { c[a.el] = (c[a.el] || 0) + 1; });
  return Object.entries(c).map(([el, n]) => `${el}${n > 1 ? n : ''}`).join('');
}
/** Does a saved set fit this structure? → { ok, exact, problems[] } (same atom numbers must be the same elements). */
export function checkGroupSet(set, structure) {
  const problems = [];
  if (!structure?.atoms?.length) return { ok: false, exact: false, problems: ['Load the structure first.'] };
  let wrong = 0, outside = 0;
  for (const g of set.groups || []) g.atoms.forEach((n, i) => { const a = structure.atoms[n - 1]; if (!a) outside += 1; else if (g.elements?.[i] && g.elements[i] !== a.el) wrong += 1; });
  if (outside) problems.push(`${outside} atom number${outside === 1 ? ' is' : 's are'} beyond this structure (${structure.atomCount || structure.atoms.length} atoms).`);
  if (wrong) problems.push(`${wrong} atom${wrong === 1 ? ' has' : 's have'} a different element here.`);
  const exact = !problems.length && (set.atomCount === (structure.atomCount || structure.atoms.length));
  return { ok: !outside && !wrong, exact, problems };
}
export function readGroupLibrary(storage) {
  try { const v = JSON.parse(storage?.getItem(GROUP_LIBRARY_KEY) || '[]'); return Array.isArray(v) ? v.filter(s => s && Array.isArray(s.groups)) : []; } catch { return []; }
}
export function writeGroupLibrary(storage, list) {
  try { storage?.setItem(GROUP_LIBRARY_KEY, JSON.stringify(list.slice(0, 40))); return true; } catch { return false; }
}
/** A group-set file (to share or keep with the data). */
export const GROUP_FILE_FORMAT = 'padarthkhoj-pdos-groups-v1';
export function groupSetFile(set) { return JSON.stringify({ format: GROUP_FILE_FORMAT, ...set }, null, 2); }
export function readGroupSetFile(text) {
  const d = JSON.parse(text);
  if (d?.format !== GROUP_FILE_FORMAT || !Array.isArray(d.groups)) throw new Error('Not a PDOS group file.');
  return { name: d.name, saved: d.saved, atomCount: d.atomCount, formula: d.formula, groups: d.groups.filter(g => Array.isArray(g.atoms) && g.atoms.length) };
}

// ── first-use guide and shortcuts ──
export const PDOS_GUIDE = [
  ['Drop the files', 'All projwfc.x *.pdos_atm#… files (or a VASP DOSCAR) plus the structure (.in / POSCAR / CIF). A pw.x .out dropped with them sets E_F.'],
  ['Pick atoms', 'Click atoms on the structure, or use the quick tabs: an element, everything near an atom, symmetry-equivalent sites, or “metal + neighbours”.'],
  ['Choose curves', 'Orbitals (s, p, d …), spin view and smoothing in cards 2–3. Save picks as groups to compare them on one graph.'],
  ['Analyse and send', 'Integration window, band centres and occupations in card 4; send the curves to the DOS Plotter (with the marks) or the Figure Maker.'],
];
/** Mouse controls of the PDOS graphs (PDOS Analyzer, DOS Plotter help). */
export const PLOT_CONTROLS = [
  ['Drag', 'pan left / right'], ['Wheel', 'zoom about the cursor'], ['Double-click', 'full energy range'],
  ['Set window, then drag', 'draw the integration window'], ['Alt + drag', 'draw the window at any time'], ['Drag a dashed edge', 'move that edge of the window'], ['Esc', 'leave “Set window”'],
];
export const PDOS_SHORTCUTS = [
  ['Ctrl / ⌘ + Z', 'undo'], ['Ctrl / ⌘ + Shift + Z, Ctrl + Y', 'redo'],
  ['Click an atom', 'pick / unpick it'], ['Drag on the structure', 'rotate it (wheel zooms)'],
  ['Drag on the graph', 'pan the energy axis (left / right)'], ['Mouse wheel on the graph', 'zoom the energy axis'], ['Double-click the graph', 'full energy range again'],
  ['“Set window”, then drag', 'set the integration window'], ['Alt + drag on the graph', 'set the integration window directly'], ['Drag a window edge', 'move that edge'],
  ['Hover a group (legend or curve)', 'its atoms light up on the structure'], ['Hover an atom', 'its PDOS preview; its groups stand out on the graph'],
  ['Enter in the group name', 'save the picked atoms as a group'], ['Ctrl / ⌘ + /', 'open the ✦ Assistant'],
];
