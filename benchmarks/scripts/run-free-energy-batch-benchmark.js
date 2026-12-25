// Reaction → ΔG for one or many catalysts (src/lib/freeEnergyBatch.js).
//  1. Reaction text: spellings that must read the same, and inputs that must be refused with a reason.
//  2. Free energies: nine mechanisms × 25 random catalysts against the state-label ΔG engine (an independent
//     implementation with its own benchmark) and against the formulas written out here; branched networks
//     against their separate linear paths; thermodynamic identities (closed cycles, OER 4.92 eV, HER 0 V).
//  3. File names: 600 catalysts with awkward names in six folder layouts, QE and VASP endings.
//  4. Energies from files: three real pw.x outputs and two real OUTCARs against ASE; controlled OUTCAR, OSZICAR and vasprun.xml.
//  5. Whole run: 2,400 output files → table → master CSV and Excel → the same results.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import {
  addFiles, batchFromCsv, batchFromWorkbook, batchToCsv, batchToWorkbook, buildWorkbook, checkBatch, computeCatalyst, diagramFor, makeBatch,
  matchFiles, parseReaction, pathThermo, readEnergy, stateKey,
} from '../../src/lib/freeEnergyBatch.js';
import { RY_TO_EV, buildFreeEnergies, gasKey } from '../../src/lib/freeEnergyBuilder.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = [], cases = [];
const check = (scope, rule, passed, detail = '') => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail: String(detail) });
const run = async (name, fn) => { const t = performance.now(), n0 = rules.length; await fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };
let seed = 20261116; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const P = '(H+ + e-)';
let pathways = 0, maxErr = 0, filesMatched = 0;

// Each mechanism twice: as steps for the batch tool, and as balanced state labels for the state-label engine
const MECH = [
  { id: 'HER', steps: [`* + ${P} -> *H`, `*H + ${P} -> * + H2`], labels: ['*', '*H', 'H2 + *'] },
  { id: 'OER', steps: [`* + H2O -> *OH + ${P}`, `*OH -> *O + ${P}`, `*O + H2O -> *OOH + ${P}`, `*OOH -> * + O2 + ${P}`], labels: ['* + 2H2O', '*OH + H2O', '*O + H2O', '*OOH', '* + O2'] },
  { id: 'ORR 4e', steps: [`* + O2 + ${P} -> *OOH`, `*OOH + ${P} -> *O + H2O`, `*O + ${P} -> *OH`, `*OH + ${P} -> * + H2O`], labels: ['O2 + *', '*OOH', '*O + H2O', '*OH + H2O', '* + 2H2O'] },
  { id: 'ORR 2e', steps: [`* + O2 + ${P} -> *OOH`, `*OOH + ${P} -> * + H2O2`], labels: ['O2 + *', '*OOH', 'H2O2 + *'] },
  { id: 'CO2 to CO', steps: [`* + CO2 + ${P} -> *COOH`, `*COOH + ${P} -> *CO + H2O`, '*CO -> * + CO'], labels: ['CO2 + *', '*COOH', '*CO + H2O', 'CO + H2O + *'] },
  { id: 'CO2 to HCOOH', steps: [`* + CO2 + ${P} -> *OCHO`, `*OCHO + ${P} -> * + HCOOH`], labels: ['CO2 + *', '*OCHO', 'HCOOH + *'] },
  { id: 'CO2 to CH4', steps: [`* + CO2 + ${P} -> *COOH`, `*COOH + ${P} -> *CO + H2O`, `*CO + ${P} -> *CHO`, `*CHO + ${P} -> *CH2O`, `*CH2O + ${P} -> *CH3O`, `*CH3O + ${P} -> *O + CH4`, `*O + ${P} -> *OH`, `*OH + ${P} -> * + H2O`],
    labels: ['CO2 + *', '*COOH', '*CO + H2O', '*CHO + H2O', '*CH2O + H2O', '*CH3O + H2O', '*O + CH4 + H2O', '*OH + CH4 + H2O', '* + CH4 + 2H2O'] },
  { id: 'NRR distal', steps: ['* + N2 -> *N2', `*N2 + ${P} -> *NNH`, `*NNH + ${P} -> *NNH2`, `*NNH2 + ${P} -> *N + NH3`, `*N + ${P} -> *NH`, `*NH + ${P} -> *NH2`, `*NH2 + ${P} -> *NH3`, '*NH3 -> * + NH3'],
    labels: ['N2 + *', '*N2', '*NNH', '*NNH2', '*N + NH3', '*NH + NH3', '*NH2 + NH3', '*NH3 + NH3', '* + 2NH3'] },
  { id: 'CO coupling', steps: ['* + 2CO -> *CO + *CO', '*CO + *CO -> *OCCO', `*OCCO + ${P} -> *OCCOH`, `*OCCOH + ${P} -> *CCO + H2O`], labels: ['2CO + *', '*CO + *CO', '*OCCO', '*OCCOH', '*CCO + H2O'] },
];
const randomInputs = parsed => {
  const mol = Object.fromEntries(parsed.molecules.map(m => [m, { E: -5 - 30 * rnd(), corr: +(rnd() - 0.6).toFixed(3) }]));
  const corr = Object.fromEntries(parsed.states.map(s => [s.key, s.clean ? 0 : +(rnd() * 0.8).toFixed(3)]));
  const E0 = -100 - 400 * rnd();
  const E = Object.fromEntries(parsed.states.map(s => [s.key, s.clean ? E0 : E0 - 40 * rnd()]));
  return { mol, corr, E };
};

await run('reaction-text', () => {
  const want = '* + CO2 + (H+ + e-) -> *COOH';
  const same = ['* + CO2 + H+ + e- -> *COOH', '*+CO2+H+ + e-->*COOH', '∗ + CO₂ + (H⁺ + e⁻) → ∗COOH', 'CO2(g) + * + e- + H+ => *COOH', '* + CO2 + 1H+ + 1e- = *COOH', '* + CO2 + 1(H+ + e-) ⟶ *COOH', '  *  +  CO2  +  H+  +  e−   ->   *COOH   # first step', '* + CO2_g + H+ + e -> *COOH'];
  const got = same.map(t => { const r = parseReaction(t); return r.ok ? r.steps[0].text : `refused: ${r.issues[0]?.text}`; });
  check('Reaction text', `${same.length} ways of writing one step read the same`, got.every(g => g === want), got.filter(g => g !== want).join(' | '));
  const coef = parseReaction('* + 1/2 O2 -> *O\n*O + 2H+ + 2e- -> * + H2O');
  check('Reaction text', 'coefficients: 1/2 O2 and 2H+ + 2e-', coef.ok && coef.steps[0].used[0].count === 0.5 && coef.steps[1].n === 2, JSON.stringify(coef.issues));
  MECH.forEach(m => {
    const r = parseReaction(m.steps.join('\n'));
    const again = parseReaction(r.steps.map(s => s.text).join('\n'));
    check('Reaction text', `${m.id}: balanced, one route of ${m.labels.length} states, and the written-back text reads the same`, r.ok && !r.issues.length && r.paths.length === 1 && r.paths[0].nodes.length === m.labels.length && JSON.stringify(again.steps) === JSON.stringify(r.steps), r.issues.map(i => i.text).join(' '));
  });
  const refuse = [
    ['* + CO2 -> *CO', /not balanced/], ['* + CO2 + H+ + e- -> *COH', /not balanced/], ['* + H2O -> *OH + H+', /must come together/], ['* + H2O + e- -> *OH', /must come together/],
    ['* + OH- -> *OH + e-', /charged species/], ['* + NH4+ -> *NH3 + H+ + e-', /nothing after it|charged/], ['CO2 + H2 -> HCOOH', /no surface/], ['* + CO2 + H+ + e- *COOH', /left -> right/],
    ['* + Zz2 -> *Zz2', /not a chemical formula/], ['* + 2H+ + e- -> *H', /numbers of H⁺ and e⁻ differ/], ['-> *H', /left -> right/],
  ];
  refuse.forEach(([text, re]) => { const r = parseReaction(text); check('Reaction text', `refused with a reason: ${text}`, !r.ok && r.issues.some(i => re.test(i.text)), r.issues.map(i => i.text).join(' ')); });
  const br = parseReaction([...MECH[4].steps, ...MECH[5].steps].join('\n'));
  check('Reaction text', 'two steps from the same state make two routes, named after the state that differs', br.ok && br.paths.length === 2 && br.paths[0].name === 'via *COOH' && br.paths[1].name === 'via *OCHO', br.paths.map(p => p.name).join(', '));
  const nrr = parseReaction('* + N2 -> *N2\n*N2 + H+ + e- -> *NNH\n*NNH + H+ + e- -> *NNH2\n*NNH + H+ + e- -> *NHNH\n*NNH2 + H+ + e- -> *NHNH2\n*NHNH + H+ + e- -> *NHNH2\n*NHNH2 + H+ + e- -> *NH2NH2');
  check('Reaction text', 'routes that split and meet again are both followed to the end', nrr.ok && nrr.paths.length === 2 && nrr.paths.every(p => p.nodes.length === 6 && p.nodes[5].label === '*NH2NH2'), nrr.paths.map(p => p.nodes.map(n => n.label).join('>')).join(' ; '));
  const loop = parseReaction(`* + ${P} -> *H\n*H + ${P} -> * + H2\n*OH + ${P} -> * + H2O`);
  check('Reaction text', 'a cycle ends when it returns to a state; a step that is never reached is reported', loop.ok && loop.paths.length === 1 && loop.paths[0].nodes.length === 3 && loop.issues.some(i => /Line 3 is never reached/.test(i.text)), loop.issues.map(i => i.text).join(' '));
});

await run('free-energies', () => {
  MECH.forEach(m => {
    let worst = 0, worstUL = 0, nOk = true;
    for (let c = 0; c < 25; c++) {
      const { parsed, batch } = makeBatch(m.steps.join('\n'));
      const { mol, corr, E } = randomInputs(parsed);
      Object.assign(batch.molecules, mol);
      parsed.states.forEach(s => { batch.states[s.key].corr = corr[s.key]; });
      const res = computeCatalyst(parsed, batch, { name: 'c', E });
      const nodes = parsed.paths[0].nodes;
      // State-label engine
      const states = m.labels.map((label, k) => ({ key: `k${k}`, label, path: 'main', step: k + 1 }));
      const systems = Object.fromEntries(nodes.map((n, k) => [`k${k}`, { E: E[n.state], corr: corr[n.state] }]));
      const old = buildFreeEnergies(states, { slab: { E: E[''] }, gases: Object.fromEntries(Object.entries(mol).map(([m, v]) => [gasKey(m), v])), systems, refKey: 'k0' });
      old.results.forEach((o, k) => { worst = Math.max(worst, Math.abs(o.dG - res.paths[0].levels[k])); });
      // Electrons and limiting potential from the formulas
      const G = name => mol[name].E + mol[name].corr, lv = [0];
      nodes.slice(1).forEach((n, k) => {
        const s = parsed.steps[n.step];
        const d = E[s.to] + corr[s.to] - E[s.from] - corr[s.from] + s.made.reduce((t, x) => t + x.count * G(x.name), 0) - s.used.reduce((t, x) => t + x.count * G(x.name), 0) - (s.n ? s.n * G('H2') / 2 : 0);
        lv.push(lv[k] + d);
        if (s.n !== old.results[k].pairs - old.results[k + 1].pairs) nOk = false;
      });
      lv.forEach((v, k) => { worst = Math.max(worst, Math.abs(v - res.paths[0].levels[k])); });
      const per = nodes.slice(1).map((n, k) => ({ n: parsed.steps[n.step].n, d: lv[k + 1] - lv[k] })).filter(x => x.n);
      const ox = per[0].n < 0;
      const UL = ox ? Math.max(...per.map(x => x.d / -x.n)) : -Math.max(...per.map(x => x.d / x.n));
      worstUL = Math.max(worstUL, Math.abs(UL - res.paths[0].UL));
      pathways++;
    }
    maxErr = Math.max(maxErr, worst, worstUL);
    check('Free energies', `${m.id}: ΔG of every state for 25 random catalysts equals the state-label engine and the written-out formula (≤ 1e-9 eV)`, worst <= 1e-9, `largest difference ${worst.toExponential(2)} eV`);
    check('Free energies', `${m.id}: electrons per step and the limiting potential`, nOk && worstUL <= 1e-9, `largest difference in U_L ${worstUL.toExponential(2)} V`);
  });

  // A branched network gives the same numbers as its two paths taken alone
  {
    const both = makeBatch([...MECH[4].steps, ...MECH[5].steps].join('\n'));
    const { mol, corr, E } = randomInputs(both.parsed);
    Object.assign(both.batch.molecules, mol); both.parsed.states.forEach(s => { both.batch.states[s.key].corr = corr[s.key]; });
    const res = computeCatalyst(both.parsed, both.batch, { name: 'c', E });
    let worst = 0;
    [MECH[4], MECH[5]].forEach((m, i) => {
      const one = makeBatch(m.steps.join('\n'));
      Object.assign(one.batch.molecules, mol); one.parsed.states.forEach(s => { one.batch.states[s.key].corr = corr[s.key]; });
      const r1 = computeCatalyst(one.parsed, one.batch, { name: 'c', E });
      r1.paths[0].levels.forEach((v, k) => { worst = Math.max(worst, Math.abs(v - res.paths[i].levels[k])); });
      worst = Math.max(worst, Math.abs(r1.paths[0].UL - res.paths[i].UL));
    });
    check('Free energies', 'a branched reaction gives each path the values it has on its own', worst <= 1e-12, worst.toExponential(2));
    const better = res.paths[0].UL > res.paths[1].UL ? 0 : 1;
    check('Free energies', 'the best path of a reduction is the one with the highest limiting potential', res.best === better, `${res.paths.map(p => p.UL.toFixed(3))} → ${res.best}`);
    const d = diagramFor(both.parsed, res);
    check('Free energies', 'diagram rows: paths that end in different products are drawn whole, with their electrons', d.continuity === false && d.rows.length === 7 && d.rows.filter(r => r.subBranch === 'via *COOH').map(r => r.electrons).join('') === '0110' && d.direction === 'reduction', JSON.stringify(d.rows.map(r => [r.subBranch, r.branch])));
  }

  // Identities that hold for any catalyst
  {
    const { parsed, batch } = makeBatch(MECH[1].steps.join('\n'));
    const gH2 = -6.8 - rnd(), gH2O = -14.2 - rnd();
    Object.assign(batch.molecules, { H2: { E: gH2 }, H2O: { E: gH2O }, O2: { E: 4.92 + 2 * gH2O - 2 * gH2 } });
    let worst = 0, worstU = 0;
    for (let c = 0; c < 50; c++) {
      const E0 = -300 * rnd(), E = Object.fromEntries(parsed.states.map(s => [s.key, s.clean ? E0 : E0 - 20 * rnd()]));
      const r = computeCatalyst(parsed, batch, { name: 'c', E });
      worst = Math.max(worst, Math.abs(r.stepDG.reduce((a, b) => a + b, 0) - 4.92));
      worstU = Math.max(worstU, Math.abs(r.paths[0].UL - Math.max(...r.stepDG)), Math.abs(r.paths[0].eta - (Math.max(...r.stepDG) - 1.23)));
    }
    check('Identities', 'OER: the four steps add up to 4.92 eV on 50 random catalysts when G(O2) is fixed by water splitting', worst <= 1e-9, worst.toExponential(2));
    check('Identities', 'OER: U_eq = 1.23 V from the molecules; U_L is the largest step and η = U_L − 1.23 V', Math.abs(pathThermo(parsed, batch)[0].ueq - 1.23) <= 1e-12 && worstU <= 1e-9, worstU.toExponential(2));
    // The ideal catalyst: every step 1.23 eV
    const k = l => stateKey(l), gO2 = batch.molecules.O2.E;
    const E = { '': -100 }; E[k('*OH')] = E[''] + gH2O - gH2 / 2 + 1.23; E[k('*O')] = E[k('*OH')] - gH2 / 2 + 1.23; E[k('*OOH')] = E[k('*O')] + gH2O - gH2 / 2 + 1.23;
    const ideal = computeCatalyst(parsed, batch, { name: 'ideal', E });
    check('Identities', 'the ideal OER catalyst (all steps 1.23 eV) has zero overpotential', ideal.stepDG.every(v => Math.abs(v - 1.23) < 1e-9) && Math.abs(ideal.paths[0].eta) < 1e-9 && Math.abs(E[k('*OOH')] + 1.23 - (E[''] + gO2 + gH2 / 2)) < 1e-9, `${ideal.stepDG.map(v => v.toFixed(6))} η ${ideal.paths[0].eta}`);
    // ORR is OER backwards: its limiting potential is the smallest OER step
    const orr = makeBatch(MECH[2].steps.join('\n'));
    Object.assign(orr.batch.molecules, batch.molecules);
    const E2 = { '': -50, [k('*OH')]: -60.3, [k('*O')]: -55.9, [k('*OOH')]: -64.1 };
    const a = computeCatalyst(parsed, batch, { name: 'x', E: E2 }), b = computeCatalyst(orr.parsed, orr.batch, { name: 'x', E: E2 });
    check('Identities', 'ORR is OER run backwards: same steps with opposite sign, and U_L(ORR) is the smallest OER step', a.stepDG.every((v, i) => Math.abs(v + b.stepDG[3 - i]) < 1e-9) && Math.abs(b.paths[0].UL - Math.min(...a.stepDG)) < 1e-9 && b.paths[0].direction === 'reduction' && a.paths[0].direction === 'oxidation', `${b.paths[0].UL} vs ${Math.min(...a.stepDG)}`);
  }
  {
    const { parsed, batch } = makeBatch(MECH[0].steps.join('\n'));
    batch.molecules.H2 = { E: -6.77, corr: -0.04 }; batch.states[stateKey('*H')].corr = 0.24;
    const r = computeCatalyst(parsed, batch, { name: 'Pt', E: { '': -210.5, [stateKey('*H')]: -214.2 } });
    const dGH = -214.2 + 0.24 + 210.5 - (-6.81) / 2;
    check('Identities', 'HER: U_eq = 0 V, the two steps are ±ΔG(*H), and η = |ΔG(*H)|', pathThermo(parsed, batch)[0].ueq === 0 && Math.abs(r.stepDG[0] - dGH) < 1e-12 && Math.abs(r.stepDG[1] + dGH) < 1e-12 && Math.abs(r.paths[0].eta - Math.abs(dGH)) < 1e-12, `ΔG(*H) = ${dGH.toFixed(4)} eV, η = ${r.paths[0].eta}`);
    const shifted = computeCatalyst(parsed, batch, { name: 'Pt', E: { '': -210.5 + 1234.5, [stateKey('*H')]: -214.2 + 1234.5 } });
    check('Identities', 'adding a constant to every energy of a catalyst changes nothing', shifted.stepDG.every((v, i) => Math.abs(v - r.stepDG[i]) < 1e-9));
    const part = computeCatalyst(parsed, batch, { name: 'Pt', E: { '': -210.5 } });
    check('Identities', 'a missing energy gives no number, and is named', part.stepDG.every(v => v === null) && part.paths[0].UL === null && part.missing.join() === 'H', JSON.stringify(part.missing));
    batch.molecules.H2 = {};
    check('Identities', 'without the H2 energy no step with H⁺ + e⁻ is given', computeCatalyst(parsed, batch, { name: 'Pt', E: { '': -210.5, [stateKey('*H')]: -214.2 } }).stepDG.every(v => v === null));
  }
});

await run('file-names', () => {
  const { parsed, batch } = makeBatch([...MECH[4].steps, ...MECH[5].steps].join('\n'));
  const tags = parsed.states.map(s => ({ key: s.key, tag: batch.states[s.key].tag }));
  const odd = ['Cu_111', 'Pt-Ni_3x3', 'Cu_CO_rich', 'MoS2_edge', 'PtCO', 'slab_A', 'Fe.N4.C', 'gasket', 'Co_slab_v2', 'H2O_covered_Pt', 'cat 7', 'ÅgPd'];
  const names = Array.from({ length: 600 }, (_, i) => `${odd[i % odd.length]}${i < odd.length ? '' : `_${i}`}`);
  const mols = parsed.molecules;
  const layouts = {
    'catalyst_state.out': (c, t) => `${c}_${t}.out`, 'catalyst_state.txt': (c, t) => `${c}_${t}.txt`, 'catalyst_state_OUTCAR': (c, t) => `${c}_${t}_OUTCAR`,
    'folder/catalyst/state.out': (c, t) => `run/${c}/${t}.out`, 'folder/catalyst/state/OUTCAR': (c, t) => `run/${c}/${t}/OUTCAR`, 'folder/catalyst_state/pw.out': (c, t) => `all/${c}_${t}/pw.out`,
  };
  const molLayouts = { 'catalyst_state.out': m => `${m}.out`, 'catalyst_state.txt': m => `gas_${m}.txt`, 'catalyst_state_OUTCAR': m => `${m}_OUTCAR`, 'folder/catalyst/state.out': m => `run/gas/${m}.out`, 'folder/catalyst/state/OUTCAR': m => `run/molecules/${m}/OUTCAR`, 'folder/catalyst_state/pw.out': m => `all/${m}/pw.out` };
  Object.entries(layouts).forEach(([name, make]) => {
    const want = [], paths = [];
    names.forEach(c => tags.forEach(t => { paths.push(make(c, t.tag)); want.push(`${c}|${t.key}`); }));
    mols.forEach(m => { paths.push(molLayouts[name](m)); want.push(`mol|${m}`); });
    paths.push(name.startsWith('folder') ? 'run/notes.txt' : 'notes.txt'); want.push('none');
    const got = matchFiles(paths, tags, mols).map(x => (x.kind === 'state' ? `${x.catalyst}|${x.key}` : x.kind === 'molecule' ? `mol|${x.molecule}` : 'none'));
    const wrong = got.map((g, i) => (g === want[i] ? null : `${paths[i]} → ${g}`)).filter(Boolean);
    filesMatched += paths.length;
    check('File names', `${name}: ${paths.length} files of 600 catalysts with awkward names go to the right catalyst, state or molecule`, !wrong.length, wrong.slice(0, 4).join(' ; '));
  });
  const one = paths => matchFiles(paths, tags, mols).map(x => (x.kind === 'state' ? `${x.catalyst}|${tags.find(t => t.key === x.key).tag}` : x.kind === 'molecule' ? `mol ${x.molecule}` : 'none')).join(', ');
  check('File names', 'a file called CO is the molecule on its own, and *CO inside a catalyst folder', one(['CO.out', 'Cu/slab.out', 'Cu/CO.out', 'gas/CO.out']) === 'mol CO, Cu|slab, Cu|CO, mol CO', one(['CO.out', 'Cu/slab.out', 'Cu/CO.out', 'gas/CO.out']));
  check('File names', 'state names are matched without regard to case; the catalyst keeps its spelling', one(['cu_Slab.OUT', 'cu_cooh.out', 'Cu_COOH.out']) === 'cu|slab, cu|COOH, Cu|COOH', one(['cu_Slab.OUT', 'cu_cooh.out', 'Cu_COOH.out']));
  check('File names', 'a state name without a catalyst, and unrelated files, are left out with a reason', matchFiles(['slab.out', 'COOH_OUTCAR', 'INCAR', 'Cu_OH.out'], tags, mols).every(x => x.kind === 'unmatched' && x.why), one(['slab.out', 'COOH_OUTCAR', 'INCAR', 'Cu_OH.out']));
  check('File names', 'one dropped folder of a single catalyst gives that catalyst', one(['Cu111/slab.out', 'Cu111/COOH.out', 'Cu111/OCHO.out', 'Cu111/CO.out']) === 'Cu111|slab, Cu111|COOH, Cu111|OCHO, Cu111|CO', one(['Cu111/slab.out', 'Cu111/COOH.out', 'Cu111/OCHO.out', 'Cu111/CO.out']));
  check('File names', 'the state is what follows the last underscore, whatever the catalyst name contains', one(['Cu_CO_slab.out', 'slab_CO.out', 'CO_COOH_OUTCAR', 'Pt_COOH_CO.txt']) === 'Cu_CO|slab, slab|CO, CO|COOH, Pt_COOH|CO', one(['Cu_CO_slab.out', 'slab_CO.out', 'CO_COOH_OUTCAR', 'Pt_COOH_CO.txt']));
});

await run('energies-from-files', async () => {
  const ref = JSON.parse(await readFile(path.join(root, 'fixtures/free-energy-batch/energy-reference.json'), 'utf8'));
  for (const [name, want] of Object.entries(ref.files)) {
    const text = await readFile(path.join(root, 'fixtures/qe-output/real', name), 'utf8');
    const r = readEnergy(text);
    const dRy = Math.abs(r.E / RY_TO_EV - want.energy_ry);
    check('Energies from files', `${name}: final energy equals ASE ${ref.ase} (≤ 1e-8 Ry) and the run counts as converged`, dRy <= 1e-8 && r.converged === true && r.code === 'qe', `${(r.E / RY_TO_EV).toFixed(8)} Ry, difference ${dRy.toExponential(1)}`);
    check('Energies from files', `${name}: the atoms equal ASE's`, JSON.stringify(Object.entries(r.comp).sort()) === JSON.stringify(Object.entries(want.atoms).sort()), JSON.stringify(r.comp));
    // A very large output is read from its two ends only
    const cut = `${text.slice(0, 1024 * 1024)}\n${text.slice(Math.max(0, text.length - 4 * 1024 * 1024))}`;
    const r2 = readEnergy(text.length > 6 * 1024 * 1024 ? cut : text);
    check('Energies from files', `${name}: the same energy and atoms from the first and last megabytes alone`, r2.E === r.E && JSON.stringify(r2.comp) === JSON.stringify(r.comp), `${(text.length / 1e6).toFixed(1)} MB`);
    // The same run stopped early
    const lines = text.split('\n'), stopped = lines.slice(0, lines.findLastIndex(l => l.startsWith('!')) + 1).join('\n');
    const r3 = readEnergy(stopped);
    check('Energies from files', `${name}: cut off after the last energy, it is flagged as not finished`, r3.converged === false && r3.why.length > 0 && r3.E === r.E, r3.why);
  }
  for (const [name, want] of Object.entries(ref.vasp)) {
    const text = await readFile(path.join(root, 'fixtures/free-energy-batch', name), 'utf8');
    const r = readEnergy(text);
    check('Energies from files', `example OUTCAR (${name}): final energy(sigma→0) equals ASE ${ref.ase} (≤ 1e-8 eV)`, Math.abs(r.E - want.energy_ev) <= 1e-8 && r.code === 'vasp' && r.kind === 'OUTCAR', `${r.E} eV`);
    check('Energies from files', `example OUTCAR (${name}): the atoms equal ASE's`, JSON.stringify(Object.entries(r.comp).sort()) === JSON.stringify(Object.entries(want.atoms).sort()), JSON.stringify(r.comp));
    check('Energies from files', `example OUTCAR (${name}): ${want.converged ? 'the finished relaxation counts as converged' : 'the relaxation that ran into NSW is flagged as not converged'}`, r.converged === want.converged && (want.converged || /step limit/.test(r.why)), r.why || 'converged');
  }
  {
    // The two example files as one catalyst: clean surface and adsorbed O
    const { parsed, batch } = makeBatch('* + H2O -> *O + 2(H+ + e-)');
    const rep = addFiles(parsed, batch, [{ path: 'Cu111_slab_OUTCAR', text: await readFile(path.join(root, 'fixtures/free-energy-batch/OUTCAR_example_slab'), 'utf8') }, { path: 'Cu111_O_OUTCAR', text: await readFile(path.join(root, 'fixtures/free-energy-batch/OUTCAR_example_O'), 'utf8') }]);
    const chk = checkBatch(parsed, batch), cells = Object.entries(chk.cells);
    const c = batch.catalysts[0];
    check('Energies from files', 'the two example OUTCARs as Cu111_slab and Cu111_O: both read, the atoms of the O file are the clean surface plus one O, and only the unconverged run is marked', rep.added === 2 && c.name === 'Cu111' && c.E[''] === ref.vasp.OUTCAR_example_slab.energy_ev && c.E[stateKey('*O')] === ref.vasp.OUTCAR_example_O.energy_ev && cells.length === 1 && cells[0][0] === `Cu111|${stateKey('*O')}` && cells[0][1].level === 'warn', cells.map(([k, v]) => `${k}: ${v.text}`).join(' '));
    const swapped = makeBatch('* + H2O -> *O + 2(H+ + e-)');
    addFiles(swapped.parsed, swapped.batch, [{ path: 'Cu111_O_OUTCAR', text: await readFile(path.join(root, 'fixtures/free-energy-batch/OUTCAR_example_slab'), 'utf8') }, { path: 'Cu111_slab_OUTCAR', text: await readFile(path.join(root, 'fixtures/free-energy-batch/OUTCAR_example_O'), 'utf8') }]);
    check('Energies from files', 'the same two files with their names swapped are caught: the “O” file has fewer atoms than the “slab” file', checkBatch(swapped.parsed, swapped.batch).cells[`Cu111|${stateKey('*O')}`]?.level === 'error', checkBatch(swapped.parsed, swapped.batch).cells[`Cu111|${stateKey('*O')}`]?.text);
  }
  const outcar = ({ e0, f, ewo, relaxed = true, ended = true, nsw = 200 }) => ` vasp.6.3.2 12Jan22 (build Mar 01 2023) complex\n   VRHFIN =Cu: d10 p1\n   VRHFIN =C: s2p2\n   VRHFIN =O: s2p4\n   ions per type =              36   1   2\n   NSW    =    ${nsw}    number of steps for IOM\n   IBRION =      2    ionic relax\n  free  energy   TOTEN  =       ${(f + 1).toFixed(8)} eV\n  energy  without entropy=     ${(ewo + 1).toFixed(8)}  energy(sigma->0) =     ${(e0 + 1).toFixed(8)}\n  free  energy   TOTEN  =       ${f.toFixed(8)} eV\n  energy  without entropy=     ${ewo.toFixed(8)}  energy(sigma->0) =     ${e0.toFixed(8)}\n${relaxed ? ' reached required accuracy - stopping structural energy minimisation\n' : ''}${ended ? ' General timing and accounting informations for this job:\n' : ''}`;
  const o = outcar({ e0: -150.12345678, f: -150.2, ewo: -150.05 });
  const picks = ['sigma0', 'free', 'noEntropy'].map(v => readEnergy(o, { vaspEnergy: v }).E);
  check('Energies from files', 'OUTCAR (controlled): the last of each of the three energies is read, sigma→0 by default', picks.join() === '-150.12345678,-150.2,-150.05' && readEnergy(o).E === -150.12345678 && readEnergy(o).code === 'vasp', picks.join());
  check('Energies from files', 'OUTCAR (controlled): atoms from VRHFIN and “ions per type”', JSON.stringify(readEnergy(o).comp) === '{"Cu":36,"C":1,"O":2}');
  check('Energies from files', 'OUTCAR (controlled): a relaxation without “reached required accuracy”, or a run that did not end, is flagged; a single point is not', readEnergy(outcar({ e0: -1, f: -1, ewo: -1, relaxed: false })).converged === false && readEnergy(outcar({ e0: -1, f: -1, ewo: -1, ended: false, relaxed: false, nsw: 0 })).converged === false && readEnergy(outcar({ e0: -1, f: -1, ewo: -1, relaxed: false, nsw: 0 })).converged === true);
  const osz = readEnergy('   1 F= -.11111111E+03 E0= -.11100000E+03  d E =-.111E+03\n   2 F= -.15020000E+03 E0= -.15012346E+03  d E =-.39E+02\n');
  check('Energies from files', 'OSZICAR or VASP screen output (controlled): the last F and E0; convergence is said to be unknown', osz.E === -150.12346 && osz.energies.free === -150.2 && osz.converged === null && /does not say/.test(osz.why));
  const xml = readEnergy('<calculation><energy><i name="e_fr_energy"> -1.0 </i><i name="e_wo_entrp"> -1.0 </i><i name="e_0_energy"> -1.0 </i></energy></calculation><calculation><energy><i name="e_fr_energy">   -150.20000000 </i><i name="e_wo_entrp">   -150.05000000 </i><i name="e_0_energy">   -150.12345678 </i></energy></calculation>');
  check('Energies from files', 'vasprun.xml (controlled): the last energies', xml.E === -150.12345678 && xml.energies.free === -150.2 && xml.energies.noEntropy === -150.05);
  let msg = ''; try { readEnergy('     Program PWSCF v.7.2\n     total energy              =   -10.0 Ry\n'); } catch (e) { msg = e.message; }
  let msg2 = ''; try { readEnergy('%chk=a.chk\n SCF Done:  E(RB3LYP) =  -76.4 A.U.'); } catch (e) { msg2 = e.message; }
  check('Energies from files', 'a pw.x run without a converged SCF, and a file of another program, are refused with a reason', /SCF did not finish/.test(msg) && /no energy found/.test(msg2), `${msg} | ${msg2}`);
});

await run('whole-run', async () => {
  const text = [...MECH[4].steps, ...MECH[5].steps].join('\n');
  const { parsed, batch } = makeBatch(text);
  const qe = (ev, atoms, ok = true) => `     Program PWSCF v.7.2 starts\n     site n.     atom                  positions (alat units)\n${atoms.map((a, i) => `         ${i + 1}           ${a}  tau(${String(i + 1).padStart(4)}) = (   0.0000000   0.0000000   0.0000000  )`).join('\n')}\n\n     BFGS Geometry Optimization\n!    total energy              =   ${(ev / RY_TO_EV).toFixed(8)} Ry\n${ok ? '     bfgs converged in   9 scf cycles and   8 bfgs steps\n' : '     The maximum number of steps has been reached.\n'}\n   JOB DONE.\n`;
  const truth = {}, files = [];
  const mol = { H2: -31.74, CO2: -1024.6, H2O: -469.5, CO: -588.4, HCOOH: -1056.1 };
  Object.entries(mol).forEach(([m, e]) => files.push({ path: `gas/${m}.out`, text: qe(e, ['H', 'H']) }));
  const metals = ['Cu', 'Ag', 'Au', 'Pt', 'Pd', 'Ni'];
  for (let i = 0; i < 600; i++) {
    const m = metals[i % 6], name = `${m}_${100 + i}`, slab = Array(4).fill(m), E0 = -2000 - 500 * rnd();
    const e = { slab: E0, COOH: E0 - 1057.2 + 0.9 * rnd(), OCHO: E0 - 1057.5 + 0.9 * rnd(), CO: E0 - 588.9 + 0.9 * rnd() };
    truth[name] = e;
    files.push({ path: `${name}_slab.out`, text: qe(e.slab, slab) }, { path: `${name}_OCHO.out`, text: qe(e.OCHO, i === 33 ? [...slab, 'C', 'O'] : [...slab, 'C', 'O', 'O', 'H'], i !== 44) }, { path: `${name}_CO.out`, text: qe(e.CO, [...slab, 'C', 'O']) });
    if (i !== 17) files.push({ path: `${name}_COOH.out`, text: qe(e.COOH, [...slab, 'C', 'O', 'O', 'H']) });
  }
  files.push({ path: 'README.txt', text: 'x' });
  const rep = addFiles(parsed, batch, files);
  check('Whole run', `${files.length} files: 2,399 surface energies and 5 molecules read, 1 file left out, none refused`, rep.added === 2399 && rep.molecules === 5 && rep.unmatched.length === 1 && rep.problems.length === 0 && batch.catalysts.length === 600, JSON.stringify([rep.added, rep.molecules, rep.unmatched.length, rep.problems.length]));
  const thermo = pathThermo(parsed, batch), results = batch.catalysts.map(c => computeCatalyst(parsed, batch, c, thermo));
  let worst = 0, n = 0;
  const r8 = v => Math.round(v / RY_TO_EV * 1e8) / 1e8 * RY_TO_EV;   // what the file can hold: 8 decimals in Ry
  results.forEach(r => {
    if (r.missing.length) return;
    const e = Object.fromEntries(Object.entries(truth[r.name]).map(([k, v]) => [k, r8(v)])), g = Object.fromEntries(Object.entries(mol).map(([k, v]) => [k, r8(v)]));
    const d = [e.COOH - e.slab - g.CO2 - g.H2 / 2, e.CO + g.H2O - e.COOH - g.H2 / 2, e.slab + g.CO - e.CO, e.OCHO - e.slab - g.CO2 - g.H2 / 2, e.slab + g.HCOOH - e.OCHO - g.H2 / 2];
    d.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - r.stepDG[i])); });
    worst = Math.max(worst, Math.abs(r.paths[0].UL + Math.max(d[0], d[1])), Math.abs(r.paths[1].UL + Math.max(d[3], d[4]))); n++;
  });
  maxErr = Math.max(maxErr, worst);
  check('Whole run', '599 complete catalysts: ΔG of every step and U_L of both paths equal the energies written into the files (≤ 1e-6 eV)', n === 599 && worst <= 1e-6, `largest difference ${worst.toExponential(2)} eV`);
  const inc = results.filter(r => r.missing.length);
  check('Whole run', 'the catalyst with a missing file is named, keeps the path it has, and loses only the other', inc.length === 1 && inc[0].name === 'Ni_117' && inc[0].missing.join() === 'COOH' && inc[0].paths[0].UL === null && inc[0].paths[1].UL !== null, inc.map(r => `${r.name}: ${r.missing}`).join());
  const chk = checkBatch(parsed, batch), cells = Object.entries(chk.cells);
  check('Whole run', 'the one file with the wrong atoms and the one unconverged run are the only cells marked', cells.length === 2 && chk.cells[`Pt_133|${stateKey('*OCHO')}`]?.level === 'error' && chk.cells[`Au_144|${stateKey('*OCHO')}`]?.level === 'warn', cells.map(([k, v]) => `${k}:${v.level}`).join(' '));

  // Master file
  batch.states[stateKey('*COOH')].corr = 0.53; batch.molecules.CO.corr = -0.39; batch.ueq = -0.1;
  const before = batch.catalysts.map(c => computeCatalyst(parsed, batch, c));
  const sameAs = got => got.batch.catalysts.length === 600 && got.batch.catalysts.every((c, i) => { const r = computeCatalyst(got.parsed, got.batch, c); return JSON.stringify(r.stepDG) === JSON.stringify(before[i].stepDG) && JSON.stringify(r.paths.map(p => [p.UL, p.eta])) === JSON.stringify(before[i].paths.map(p => [p.UL, p.eta])); });
  const csv = batchToCsv(parsed, batch);
  check('Master file', 'CSV: reaction, molecules, corrections, settings and 600 × 4 energies come back with identical results', sameAs(batchFromCsv(csv)), `${csv.split('\n').length} lines, ${(csv.length / 1024).toFixed(0)} kB`);
  check('Master file', 'CSV saved again by a spreadsheet (BOM, CRLF, semicolons) reads the same', sameAs(batchFromCsv(`\uFEFF${csv.replace(/\n/g, '\r\n')}`)) && sameAs(batchFromCsv(csv.split('\n').map(l => l.replace(/,/g, ';')).join('\n'))));
  const xlsx = await batchToWorkbook(JSZip, parsed, batch, before).generateAsync({ type: 'uint8array' });
  check('Master file', 'Excel workbook: identical results, with a Results sheet beside the five input sheets', sameAs(await batchFromWorkbook(JSZip, xlsx)) && Object.keys((await JSZip.loadAsync(xlsx)).files).filter(f => /sheet\d+\.xml$/.test(f)).length === 6, `${(xlsx.length / 1024).toFixed(0)} kB`);
  // A workbook as a spreadsheet program writes it: shared strings, sparse cells, another sheet order
  const zip = buildWorkbook(JSZip, { Notes: [['mine']], Energies: [['Catalyst', 'slab', 'H'], ['Pt', -100, -103.5]], Reaction: [['Reaction step'], ['x'], ['y']], Molecules: [['Molecule', 'E (eV)'], ['H2', -6.8]] });
  zip.file('xl/sharedStrings.xml', '<sst><si><t>Reaction step</t></si><si><t>* + H+ + e- -&gt; *H</t></si><si><r><t>*H + H+ + e- </t></r><r><t>-&gt; * + H2</t></r></si></sst>');
  zip.file('xl/worksheets/sheet3.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row><row r="4"><c r="A4" t="s"><v>2</v></c><c r="C4"/></row></sheetData></worksheet>');
  const hand = await batchFromWorkbook(JSZip, await zip.generateAsync({ type: 'uint8array' }));
  const hr = computeCatalyst(hand.parsed, hand.batch, hand.batch.catalysts[0]);
  check('Master file', 'a workbook written by a spreadsheet program (shared strings, sparse cells, extra sheet) is read', hand.parsed.steps.length === 2 && Math.abs(hr.paths[0].UL + 0.1) < 1e-9, `U_L ${hr.paths[0].UL}`);
  const refuse = [['a diagram CSV', 'step,path,energy\n1,main,0'], ['an unknown state column', csv.replace('Catalyst,slab', 'Catalyst,slabb')], ['a catalyst listed twice', `${csv}Cu_100,1,2,3,4\n`], ['no reaction', '#PadarthKhoj free-energy batch,1\nCatalyst,slab\nA,1\n']];
  refuse.forEach(([what, t]) => { let m = ''; try { batchFromCsv(t); } catch (e) { m = e.message; } check('Master file', `refused with a reason: ${what}`, m.length > 20, m); });
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Free energies from a reaction and output files (Reaction → ΔG)',
  scopeNote: 'Reaction text, free energies with the computational hydrogen electrode, file-name matching, energies read from pw.x and VASP files, and the master file. The pw.x energies are checked against ASE on three real outputs and the OUTCAR reader on two real relaxations; the choice between the three VASP energies, the OSZICAR and the vasprun.xml readers are checked on controlled files only. The window itself (dropping files, tables, hand-off to the diagram) is checked in the browser, not here.',
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, mechanisms: MECH.length, pathways, filesMatched, realOutputs: 5, maxErrorEv: maxErr, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
await mkdir(path.join(root, 'results'), { recursive: true });
await writeFile(path.join(root, 'results/latest-free-energy-batch.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`Free Energy batch benchmark: ${passed}/${rules.length} rules passed (${pathways} random pathways of ${MECH.length} mechanisms, ${filesMatched} file names, 3 real pw.x outputs and 2 example OUTCARs against ASE; largest error ${maxErr.toExponential(2)} eV).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
