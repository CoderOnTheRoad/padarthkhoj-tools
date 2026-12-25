// Free Energy Diagram Studio — electrochemistry benchmark (computational hydrogen electrode).
// Checks limiting potentials, overpotentials, potential shifts and presets against
// published reference cases (Man et al., ChemCatChem 2011) and against an independent
// brute-force search for the limiting potential.
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { analyseDiagram, applyPreset, cumulativeElectrons, defaultReaction, nernstSlope, REACTION_PRESETS, reactionPaths, shiftRows } from '../../src/lib/freeEnergyScience.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOL = 1e-9;
const rules = [], cases = [];
const check = (scope, rule, passed, detail, error = null) => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail, error });
const ladder = (energies, sb = 'a', start = 1) => energies.map((energy, i) => ({ branch: start + i, subBranch: sb, energy }));
const reaction = over => ({ ...defaultReaction(), ...over });
let maxErr = 0;
const near = (a, b, tol = TOL) => { const e = Math.abs(a - b); maxErr = Math.max(maxErr, e); return e <= tol; };
const run = (name, fn) => { const t = performance.now(); const n0 = rules.length; fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };

// 1. Man et al. 2011: ideal OER catalyst (ΔG_HO* = 1.23, ΔG_O* = 2.46, ΔG_HOO* = 3.69 eV at U = 0)
run('man2011-ideal-oer', () => {
  const [r] = analyseDiagram(ladder([0, 1.23, 2.46, 3.69, 4.92]), reaction({ direction: 'oxidation', ueq: 1.23 }));
  check('OER (Man 2011)', 'ideal catalyst: U_L = 1.23 V', near(r.UL, 1.23), `${r.UL.toFixed(6)} V`, Math.abs(r.UL - 1.23));
  check('OER (Man 2011)', 'ideal catalyst: η = 0', near(r.eta, 0), `${r.eta.toExponential(2)} V`, Math.abs(r.eta));
  check('OER (Man 2011)', 'ideal catalyst: four equal 1.23 eV steps', r.steps.every(s => near(s.dG, 1.23)), r.steps.map(s => s.dG.toFixed(2)).join(', '));
});

// 2. Man et al. 2011: universal ΔG_HOO* − ΔG_HO* = 3.2 eV ⇒ minimum η = (3.2 − 2.46)/2 = 0.37 V at ΔG_O* − ΔG_HO* = 1.6 eV
run('man2011-scaling-minimum', () => {
  for (const x of [0.2, 0.6, 1.0, 1.4]) {
    const [r] = analyseDiagram(ladder([0, x, x + 1.6, x + 3.2, 4.92]), reaction({ direction: 'oxidation', ueq: 1.23 }));
    check('OER (Man 2011)', `scaling optimum, ΔG_HO* = ${x} eV: η = 0.37 V`, near(r.eta, 0.37), `${r.eta.toFixed(6)} V`, Math.abs(r.eta - 0.37));
  }
  // Away from the optimum the overpotential is larger, as on the volcano
  const [off] = analyseDiagram(ladder([0, 0.8, 0.8 + 2.0, 0.8 + 3.2, 4.92]), reaction({ direction: 'oxidation', ueq: 1.23 }));
  check('OER (Man 2011)', 'ΔG_O* − ΔG_HO* = 2.0 eV: η = 0.77 V (O* step limits)', near(off.eta, 0.77) && off.pds.from.branch === 2, `${off.eta.toFixed(3)} V`, Math.abs(off.eta - 0.77));
});

// 3. Reduction (ORR) ladder: closed form, and the diagram at U = U_L
run('orr-ladder', () => {
  const rows = ladder([4.92, 4.10, 2.60, 0.90, 0.0]);
  const [r] = analyseDiagram(rows, reaction({ direction: 'reduction', ueq: 1.23 }));
  check('ORR', 'U_L = 0.82 V, η = 0.41 V, PDS O2 → *OOH', near(r.UL, 0.82) && near(r.eta, 0.41) && r.pds.from.branch === 1, `U_L ${r.UL.toFixed(3)}, η ${r.eta.toFixed(3)}`, Math.abs(r.UL - 0.82));
  const [at] = analyseDiagram(shiftRows(rows, reaction({ direction: 'reduction', U: r.UL })), reaction({ direction: 'reduction' }));
  check('ORR', 'at U = U_L every electrochemical step is downhill or flat', at.steps.every(s => s.dG <= TOL), at.steps.map(s => s.dG.toFixed(3)).join(', '));
  check('ORR', 'at U = U_L the potential-determining step is exactly flat', near(at.steps[0].dG, 0), at.steps[0].dG.toExponential(2), Math.abs(at.steps[0].dG));
});

// 4. HER: η = |ΔG_H*| on both sides of the volcano
run('her-volcano', () => {
  for (const g of [-0.3, -0.1, 0, 0.08, 0.25]) {
    const [r] = analyseDiagram(ladder([0, g, 0]), reaction({ direction: 'reduction', ueq: 0 }));
    check('HER', `ΔG_H* = ${g} eV: η = |ΔG_H*|`, near(r.eta, Math.abs(g)), `${r.eta.toFixed(3)} V`, Math.abs(r.eta - Math.abs(g)));
  }
});

// 5. Chemical steps, multi-electron steps
run('chemical-and-multielectron-steps', () => {
  const rows = ladder([0, 0.4, -0.3, 0.0]);
  const [r] = analyseDiagram(rows, applyPreset(defaultReaction(), 'co2-co', rows));
  check('Steps', 'CO desorption (chemical, +0.3 eV) does not set U_L', near(r.UL, -0.4), `${r.UL.toFixed(3)} V`);
  check('Steps', 'uphill chemical step is reported', r.chemicalMax && near(r.chemicalMax.dG, 0.3), `${r.chemicalMax?.dG.toFixed(3)} eV`);
  const two = ladder([0, 1.0, 0.2]);
  const [t] = analyseDiagram(two, reaction({ direction: 'reduction', electrons: { 2: 2, 3: 1 } }));
  check('Steps', 'a 2 H⁺/e⁻ step is compared per electron (1.0 eV / 2)', near(t.dGmax, 0.5) && near(t.UL, -0.5), `${t.dGmax.toFixed(3)} eV per e⁻`);
  const shifted = shiftRows(two, reaction({ direction: 'reduction', U: -0.5, electrons: { 2: 2, 3: 1 } }));
  check('Steps', 'a 2 H⁺/e⁻ step shifts by 2eU', near(shifted[1].energy - two[1].energy, -1.0), `${(shifted[1].energy - two[1].energy).toFixed(3)} eV`);
});

// 6. RHE/SHE scales
run('rhe-she-scales', () => {
  check('Scales', 'k_B·T·ln10/e at 298.15 K = 0.059160 V', near(nernstSlope(298.15), 0.0591597, 1e-6), `${nernstSlope().toFixed(7)} V`);
  const rows = ladder([0, 0.5, 1.1, 1.0, 0.2]);
  for (const pH of [0, 7, 14]) {
    const Ushe = -0.4, Urhe = Ushe + nernstSlope() * pH;
    const a = shiftRows(rows, reaction({ direction: 'reduction', U: Ushe, scale: 'SHE', pH }));
    const b = shiftRows(rows, reaction({ direction: 'reduction', U: Urhe, scale: 'RHE' }));
    check('Scales', `pH ${pH}: U_SHE = −0.40 V equals U_RHE = ${Urhe.toFixed(3)} V`, a.every((r, i) => near(r.energy, b[i].energy)), 'identical energies');
  }
});

// 7. Independent check: brute-force limiting potential for random pathways
run('random-pathways-vs-bisection', () => {
  let seed = 20261114; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  let agree = 0, worst = 0;
  for (let k = 0; k < 200; k++) {
    const n = 3 + Math.floor(rnd() * 8), dir = rnd() < 0.5 ? 'reduction' : 'oxidation';
    const energies = [0]; for (let i = 1; i < n; i++) energies.push(energies[i - 1] + (rnd() * 3 - 1.5));
    const electrons = {}; for (let i = 2; i <= n; i++) electrons[i] = rnd() < 0.15 ? 0 : 1;
    if (!Object.values(electrons).some(Boolean)) electrons[2] = 1;
    const rows = ladder(energies), rx = reaction({ direction: dir, electrons });
    const [r] = analyseDiagram(rows, rx);
    // Bisection on U for "every electrochemical step downhill"; reduction: highest such U, oxidation: lowest
    const ok = U => analyseDiagram(shiftRows(rows, { ...rx, U }), rx)[0].steps.every(s => !s.electrochemical || s.dG <= 1e-12);
    let lo = -20, hi = 20;
    for (let it = 0; it < 80; it++) { const mid = (lo + hi) / 2; if (dir === 'reduction' ? ok(mid) : !ok(mid)) lo = mid; else hi = mid; }
    const brute = (lo + hi) / 2, err = Math.abs(brute - r.UL);
    worst = Math.max(worst, err);
    if (err < 1e-9) agree++;
  }
  maxErr = Math.max(maxErr, worst);
  check('Independent check', '200 random pathways: closed-form U_L equals bisection U_L', agree === 200, `${agree}/200 agree, worst difference ${worst.toExponential(2)} V`, worst);
});

// 8. Presets
run('presets', () => {
  const expected = { oer: 4, orr4: 4, orr2: 2, her: 2, 'co2-co': 2, 'co2-hcooh': 2, 'co2-ch3oh': 6, 'co2-ch4': 8, 'co-c2h4': 8, nrr: 6 };
  const ueq = { oer: 1.23, orr4: 1.23, orr2: 0.70, her: 0, 'co2-co': -0.10, 'co2-hcooh': -0.12, 'co2-ch3oh': 0.03, 'co2-ch4': 0.17 };
  for (const p of REACTION_PRESETS.filter(x => x.id !== 'custom')) {
    const rows = ladder(p.states.map(() => 0));
    const N = cumulativeElectrons(rows, applyPreset(defaultReaction(), p.id, rows));
    check('Presets', `${p.id}: ${expected[p.id]} H⁺/e⁻ pairs over ${p.states.length} states`, N.get(rows.length) === expected[p.id], `${N.get(rows.length)} transferred`);
    if (p.id in ueq) check('Presets', `${p.id}: U_eq = ${ueq[p.id]} V vs RHE`, p.ueq === ueq[p.id], `${p.ueq} V`);
  }
});

// 9. Branch paths
run('branch-paths', () => {
  const rows = [...ladder([0, -2.45, -2.28, -2.0, -2.75, -2.6, -3.3, -3.3, -2.64, -2.2], 'main'), ...ladder([-2.42, -4.45, -2.75], 'ethanol', 8)];
  const paths = reactionPaths(rows);
  check('Paths', 'longest branch becomes the main path', paths[0].name === 'main', paths.map(p => p.name).join(', '));
  check('Paths', 'side branch follows the main path up to where it starts', paths[1].states.slice(0, 7).every(s => s.subBranch === 'main') && paths[1].states.length === 10, `${paths[1].states.length} states`);
  const [m] = analyseDiagram(rows, applyPreset(defaultReaction(), 'co-c2h4', rows));
  check('Paths', 'main path: largest step +0.66 eV (*O + C2H4 → *OH), U_L = −0.66 V', near(m.UL, -0.66) && m.pds.from.branch === 8, `${m.UL.toFixed(2)} V`);
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Free Energy Diagram Studio — electrochemistry (computational hydrogen electrode)',
  scopeNote: 'Thermodynamic CHE model: energies at U = 0 V vs RHE; kinetic barriers are not part of this model.',
  references: ['Nørskov et al., J. Phys. Chem. B 108 (2004) 17886', 'Man et al., ChemCatChem 3 (2011) 1159'],
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, randomPathways: 200, presets: REACTION_PRESETS.length - 1, maximumAbsoluteError: maxErr, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
const csv = [['case', 'rules', 'runtime_ms'], ...cases.map(c => [c.case, c.rules, c.runtime_ms])].map(r => r.map(v => `"${v}"`).join(',')).join('\n') + '\n';
const results = path.join(root, 'results');
await mkdir(results, { recursive: true });
await Promise.all([writeFile(path.join(results, 'latest-free-energy-electrochem.json'), JSON.stringify(report, null, 2) + '\n'), writeFile(path.join(results, 'latest-free-energy-electrochem-cases.csv'), csv)]);
console.log(`Free Energy electrochemistry benchmark: ${passed}/${rules.length} rules passed (${cases.length} cases, 200 random pathways, maximum error ${maxErr.toExponential(2)}).`);
if (passed !== rules.length) process.exitCode = 1;
