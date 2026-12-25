// ─────────────────────────────────────────────────────────────────────────────
// Free Energy Diagram Studio — electrochemistry (computational hydrogen electrode)
//
// Energies are entered at U = 0 V vs RHE. Each state carries N, the cumulative
// number of (H⁺ + e⁻) pairs transferred to reach it. With the computational
// hydrogen electrode (Nørskov et al., J. Phys. Chem. B 2004):
//   reduction (consumes H⁺ + e⁻):  G(U) = G(0) + N·eU
//   oxidation (releases H⁺ + e⁻):  G(U) = G(0) − N·eU
// On the SHE scale, U_RHE = U_SHE + (k_B T ln10 / e)·pH.
// Limiting potential (largest electrochemical step per electron):
//   reduction  U_L = −max(ΔG/n)      η = U_eq − U_L
//   oxidation  U_L = +max(ΔG/n)      η = U_L − U_eq
// Steps with n = 0 (chemical steps: adsorption, desorption, C–C coupling) do not
// depend on U and are reported separately.
// Pure functions only: no DOM, so they are unit-tested and benchmarked headlessly.
// ─────────────────────────────────────────────────────────────────────────────

export const KB_EV = 8.617333262e-5; // Boltzmann constant, eV/K (CODATA 2018)

/** Thermal voltage factor k_B·T·ln10 / e in V (0.05916 V at 298.15 K). */
export const nernstSlope = (T = 298.15) => KB_EV * T * Math.LN10;

/** Convert an electrode potential to the RHE scale. */
export function toRHE(U, scale = 'RHE', pH = 0, T = 298.15) {
  return scale === 'SHE' ? U + nernstSlope(T) * pH : U;
}

/** Convert an RHE potential to the requested scale. */
export function fromRHE(U, scale = 'RHE', pH = 0, T = 298.15) {
  return scale === 'SHE' ? U - nernstSlope(T) * pH : U;
}

// ── Reaction presets ─────────────────────────────────────────────────────────
// states: names of the states in order; electrons[k]: H⁺/e⁻ pairs transferred from
// state k to state k+1 (0 = chemical step). ueq: equilibrium potential in V vs RHE
// (null = depends on the product phase; enter your own). Names use plain text
// (H2O, *CH2CHO); the diagram formats subscripts.
export const REACTION_PRESETS = [
  { id: 'custom', name: 'Custom', direction: 'reduction', ueq: null, states: [], electrons: [],
    note: 'Set the direction, equilibrium potential and electron transfers yourself.' },
  { id: 'oer', name: 'OER — oxygen evolution (4e⁻)', direction: 'oxidation', ueq: 1.23,
    states: ['* + H2O', '*OH', '*O', '*OOH', '* + O2'], electrons: [1, 1, 1, 1],
    note: '2H₂O → O₂ + 4(H⁺ + e⁻); U_eq = 1.23 V. Steps as in Man et al., ChemCatChem 2011.' },
  { id: 'orr4', name: 'ORR — oxygen reduction to water (4e⁻)', direction: 'reduction', ueq: 1.23,
    states: ['O2', '*OOH', '*O', '*OH', 'H2O'], electrons: [1, 1, 1, 1],
    note: 'O₂ + 4(H⁺ + e⁻) → 2H₂O; U_eq = 1.23 V (Nørskov et al., J. Phys. Chem. B 2004).' },
  { id: 'orr2', name: 'ORR — to H2O2 (2e⁻)', direction: 'reduction', ueq: 0.70,
    states: ['O2', '*OOH', 'H2O2'], electrons: [1, 1],
    note: 'O₂ + 2(H⁺ + e⁻) → H₂O₂; U_eq = 0.70 V.' },
  { id: 'her', name: 'HER — hydrogen evolution', direction: 'reduction', ueq: 0.0,
    states: ['H+ + e-', '*H', '1/2 H2'], electrons: [1, 1],
    note: '2(H⁺ + e⁻) → H₂ via *H; U_eq = 0 V. The overpotential equals |ΔG(*H)|.' },
  { id: 'co2-co', name: 'CO2RR — to CO', direction: 'reduction', ueq: -0.10,
    states: ['CO2', '*COOH', '*CO', 'CO'], electrons: [1, 1, 0],
    note: 'CO₂ + 2(H⁺ + e⁻) → CO + H₂O; U_eq = −0.10 V. CO desorption is a chemical step.' },
  { id: 'co2-hcooh', name: 'CO2RR — to HCOOH', direction: 'reduction', ueq: -0.12,
    states: ['CO2', '*OCHO', 'HCOOH'], electrons: [1, 1],
    note: 'CO₂ + 2(H⁺ + e⁻) → HCOOH; U_eq = −0.12 V.' },
  { id: 'co2-ch3oh', name: 'CO2RR — to CH3OH (6e⁻)', direction: 'reduction', ueq: 0.03,
    states: ['CO2', '*COOH', '*CO', '*CHO', '*CH2O', '*CH3O', 'CH3OH'], electrons: [1, 1, 1, 1, 1, 1],
    note: 'CO₂ + 6(H⁺ + e⁻) → CH₃OH + H₂O; U_eq = 0.03 V.' },
  { id: 'co2-ch4', name: 'CO2RR — to CH4 (8e⁻)', direction: 'reduction', ueq: 0.17,
    states: ['CO2', '*COOH', '*CO', '*CHO', '*CH2O', '*CH3O', '*O + CH4', '*OH', 'H2O'], electrons: [1, 1, 1, 1, 1, 1, 1, 1],
    note: 'CO₂ + 8(H⁺ + e⁻) → CH₄ + 2H₂O; U_eq = 0.17 V.' },
  { id: 'co-c2h4', name: 'CORR — 2CO to C2H4 via C–C coupling', direction: 'reduction', ueq: null,
    states: ['*CO', '*CO-CO', '*COCOH', '*CCO', '*CHCO', '*CHCHO', '*CH2CHO', '*O + C2H4', '*OH', 'H2O'],
    electrons: [0, 1, 1, 1, 1, 1, 1, 1, 1],
    note: '2CO + 8(H⁺ + e⁻) → C₂H₄ + 2H₂O. CO–CO coupling is a chemical step. Enter U_eq for your product.' },
  { id: 'nrr', name: 'NRR — N2 to NH3, distal (6e⁻)', direction: 'reduction', ueq: null,
    states: ['N2', '*N2', '*N2H', '*NNH2', '*N + NH3', '*NH', '*NH2', '*NH3', 'NH3'], electrons: [0, 1, 1, 1, 1, 1, 1, 0],
    note: 'N₂ + 6(H⁺ + e⁻) → 2NH₃. Literature U_eq values differ with the NH₃ phase; enter yours.' },
];

export const presetById = id => REACTION_PRESETS.find(p => p.id === id) || REACTION_PRESETS[0];

/** Default reaction settings stored with each diagram. */
export function defaultReaction() {
  return {
    preset: 'custom', direction: 'none', ueq: null,
    U: 0, scale: 'RHE', pH: 0, T: 298.15,
    electrons: {},  // { [stepX]: H⁺/e⁻ pairs transferred INTO this step from the previous one }
    labels: {},     // { [stepX]: state name }
    dg: { mode: 'off', place: 'along', decimals: 2, sign: true, color: '', size: 8 },  // size in pt
    highlight: { on: true, paths: 'main', color: '#1e88e5' },
    showPotential: true,
  };
}

/** Fill in fields missing from older saved diagrams. Updates the object in place and returns it. */
export function migrateReaction(r) {
  const d = defaultReaction();
  if (!r) return d;
  for (const [k, v] of Object.entries(d)) if (r[k] === undefined) r[k] = v;
  r.dg = Object.assign({}, d.dg, r.dg);
  r.highlight = Object.assign({}, d.highlight, r.highlight);
  return r;
}

const uniqueSteps = rows => [...new Set(rows.map(r => r.branch))].sort((a, b) => a - b);

/** Electrons transferred into each step (default 1 for every step after the first). */
export function stepElectrons(rows, reaction) {
  const xs = uniqueSteps(rows), out = new Map();
  xs.forEach((x, i) => {
    const v = reaction?.electrons?.[x];
    out.set(x, i === 0 ? 0 : Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : 1);
  });
  return out;
}

/** Cumulative (H⁺ + e⁻) count N for each step. */
export function cumulativeElectrons(rows, reaction) {
  const per = stepElectrons(rows, reaction), out = new Map();
  let n = 0;
  for (const [x, e] of per) { n += e; out.set(x, n); }
  return out;
}

const sign = direction => (direction === 'oxidation' ? -1 : direction === 'reduction' ? 1 : 0);

/** Energies at the applied potential (new row objects; the input is not changed). */
export function shiftRows(rows, reaction) {
  const r = migrateReaction(reaction), s = sign(r.direction);
  const U = toRHE(Number(r.U) || 0, r.scale, Number(r.pH) || 0, Number(r.T) || 298.15);
  if (!s || !U) return rows.map(row => ({ ...row }));
  const N = cumulativeElectrons(rows, r);
  return rows.map(row => ({ ...row, energy: row.energy + s * N.get(row.branch) * U }));
}

/**
 * Reaction paths: the main branch, and every other branch joined to the main
 * branch before and after it (the same rule the diagram uses to draw them).
 */
export function reactionPaths(rows, mainBranch = null, continuity = true) {
  const groups = new Map();
  rows.forEach(r => { if (!groups.has(r.subBranch)) groups.set(r.subBranch, []); groups.get(r.subBranch).push(r); });
  groups.forEach(list => list.sort((a, b) => a.branch - b.branch));
  const names = [...groups.keys()].sort();
  if (!names.length) return [];
  // Main path: the one chosen by the user, otherwise the branch with the most states (ties: the earliest start)
  const guess = [...names].sort((a, b) => groups.get(b).length - groups.get(a).length || groups.get(a)[0].branch - groups.get(b)[0].branch)[0];
  const main = mainBranch && groups.has(mainBranch) ? mainBranch : guess;
  const mainStates = groups.get(main);
  const paths = [{ name: main, main: true, states: mainStates }];
  names.filter(n => n !== main).forEach(name => {
    const own = groups.get(name);
    if (!continuity) { paths.push({ name, main: false, states: own }); return; }
    const first = own[0].branch, last = own[own.length - 1].branch;
    paths.push({ name, main: false, states: [...mainStates.filter(s => s.branch < first), ...own, ...mainStates.filter(s => s.branch > last)] });
  });
  return paths;
}

/**
 * Analyse one path at U = 0 V vs RHE.
 * Returns the steps, the potential-determining step (PDS), U_L and η.
 */
export function analysePath(states, rows, reaction) {
  const r = migrateReaction(reaction), N = cumulativeElectrons(rows, r), s = sign(r.direction);
  const steps = [];
  for (let i = 0; i < states.length - 1; i++) {
    const a = states[i], b = states[i + 1];
    const n = N.get(b.branch) - N.get(a.branch);
    steps.push({ from: a, to: b, dG: b.energy - a.energy, n, electrochemical: n !== 0 });
  }
  const echem = steps.filter(st => st.electrochemical);
  const chem = steps.filter(st => !st.electrochemical);
  const result = { steps, pds: null, dGmax: null, UL: null, eta: null, chemicalMax: null, totalElectrons: steps.reduce((t, st) => t + st.n, 0) };
  if (chem.length) result.chemicalMax = chem.reduce((m, st) => (st.dG > m.dG ? st : m));
  if (!s || !echem.length) return result;
  // Per-electron free-energy change of each electrochemical step; the largest one limits the reaction
  const pds = echem.reduce((m, st) => (st.dG / st.n > m.dG / m.n ? st : m));
  result.pds = pds;
  result.dGmax = pds.dG / pds.n;
  result.UL = s > 0 ? -result.dGmax : result.dGmax;
  if (r.ueq !== null && r.ueq !== '' && Number.isFinite(Number(r.ueq))) {
    result.eta = s > 0 ? Number(r.ueq) - result.UL : result.UL - Number(r.ueq);
  }
  return result;
}

/** Analyse every path of a diagram. */
export function analyseDiagram(rows, reaction, { mainBranch = null, continuity = true } = {}) {
  if (!rows?.length) return [];
  return reactionPaths(rows, mainBranch, continuity).map(p => ({ ...p, ...analysePath(p.states, rows, reaction) }));
}

/** Apply a preset to the steps present in the data (by order of step number). */
export function applyPreset(reaction, presetId, rows) {
  const p = presetById(presetId), r = migrateReaction(structuredClone(reaction || defaultReaction())), xs = uniqueSteps(rows || []);
  r.preset = p.id;
  if (p.id === 'custom') return r;
  r.direction = p.direction;
  r.ueq = p.ueq;
  r.electrons = {}; r.labels = {};
  xs.forEach((x, i) => {
    if (i > 0 && i - 1 < p.electrons.length) r.electrons[x] = p.electrons[i - 1];
    if (i < p.states.length) r.labels[x] = p.states[i];
  });
  return r;
}

/** Text such as "+0.66 eV" for a free-energy change. */
export function formatDG(value, { decimals = 2, sign: withSign = true, unit = true } = {}) {
  const v = Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value;
  const t = v.toFixed(decimals);
  return `${withSign && v > 0 ? '+' : ''}${t.replace('-', '−')}${unit ? ' eV' : ''}`;
}
