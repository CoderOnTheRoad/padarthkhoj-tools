// Free Energy Diagram Studio — ΔG builder, state labels and file-format benchmark.
//  1. Computational hydrogen electrode bookkeeping: 200 random pathways (OER, ORR, CO2RR, NRR, HER)
//     whose free energies are chosen first; the builder must recover them from total energies.
//     The expected hydrogen counts, gases, electrons and directions are written out here by hand,
//     independently of the label reader.
//  2. Atom-balance check: every single-state label mutation that breaks the balance must be caught.
//  3. A real QE output: final energy (Ry → eV) and composition against an independent reading of the file.
//  4. Chemical text (subscripts/superscripts), free-energy CSV formats and round trips.
//  5. CIF files with Cartesian coordinates (molecules for state pictures), incl. 100 random triclinic cells.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { chemRuns } from '../../src/lib/chemText.js';
import { parseCIF } from '../../src/lib/cifParser.js';
import { buildFreeEnergies, qeOutputSummary, RY_TO_EV } from '../../src/lib/freeEnergyBuilder.js';
import { parseCSV, rowsToText } from '../../src/lib/freeEnergyParser.js';
import { parseQEOutput } from '../../src/lib/qeParser.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.resolve(root, '..');
const rules = [], cases = [];
const check = (scope, rule, passed, detail, error = null) => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail, error });
let maxErr = 0;
const near = (a, b, tol = 1e-9) => { const e = Math.abs(a - b); maxErr = Math.max(maxErr, e); return e <= tol; };
const run = async (name, fn) => { const t = performance.now(), n0 = rules.length; await fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };

// Seeded random numbers, so every run checks the same pathways
let seed = 20261114;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const between = (a, b) => a + (b - a) * rand();

// Pathways written out by hand: label, adsorbed?, gases outside the surface, hydrogen count
const T = (label, ads, gases, H) => ({ label, ads, gases, H });
const TEMPLATES = {
  oer: { direction: 'oxidation', states: [T('2H2O + *', false, { H2O: 2 }, 4), T('*OH + H2O', true, { H2O: 1 }, 3), T('*O + H2O', true, { H2O: 1 }, 2), T('*OOH', true, {}, 1), T('O2 + *', false, { O2: 1 }, 0)], electrons: [1, 1, 1, 1] },
  orr: { direction: 'reduction', states: [T('O2 + *', false, { O2: 1 }, 0), T('*OOH', true, {}, 1), T('*O + H2O', true, { H2O: 1 }, 2), T('*OH + H2O', true, { H2O: 1 }, 3), T('2H2O + *', false, { H2O: 2 }, 4)], electrons: [1, 1, 1, 1] },
  'co2-co': { direction: 'reduction', states: [T('CO2 + *', false, { CO2: 1 }, 0), T('*COOH', true, {}, 1), T('*CO + H2O', true, { H2O: 1 }, 2), T('CO + H2O + *', false, { CO: 1, H2O: 1 }, 2)], electrons: [1, 1, 0] },
  'co2-hcooh': { direction: 'reduction', states: [T('CO2 + *', false, { CO2: 1 }, 0), T('*OCHO', true, {}, 1), T('HCOOH + *', false, { CH2O2: 1 }, 2)], electrons: [1, 1] },
  'co2-ch4': { direction: 'reduction', states: [T('CO2 + *', false, { CO2: 1 }, 0), T('*COOH', true, {}, 1), T('*CO + H2O', true, { H2O: 1 }, 2), T('*CHO + H2O', true, { H2O: 1 }, 3), T('*CH2O + H2O', true, { H2O: 1 }, 4), T('*CH3O + H2O', true, { H2O: 1 }, 5), T('*O + CH4 + H2O', true, { CH4: 1, H2O: 1 }, 6), T('*OH + CH4 + H2O', true, { CH4: 1, H2O: 1 }, 7), T('CH4 + 2H2O + *', false, { CH4: 1, H2O: 2 }, 8)], electrons: [1, 1, 1, 1, 1, 1, 1, 1] },
  nrr: { direction: 'reduction', states: [T('N2 + *', false, { N2: 1 }, 0), T('*N2', true, {}, 0), T('*NNH', true, {}, 1), T('*NNH2', true, {}, 2), T('*N + NH3', true, { H3N: 1 }, 3), T('*NH + NH3', true, { H3N: 1 }, 4), T('*NH2 + NH3', true, { H3N: 1 }, 5), T('*NH3 + NH3', true, { H3N: 1 }, 6), T('2NH3 + *', false, { H3N: 2 }, 6)], electrons: [0, 1, 1, 1, 1, 1, 1, 0] },
  her: { direction: 'reduction', states: [T('*', false, {}, 0), T('*H', true, {}, 1), T('H2 + *', false, { H2: 1 }, 2)], electrons: [1, 1] },
};

/** Independent free energy of a state from the hand-written template. */
const expectedG = (st, Hmax, sys, slab, gas) => (st.ads ? sys : slab) + Object.entries(st.gases).reduce((s, [g, n]) => s + n * gas[g], 0) + (Hmax - st.H) * gas.H2 / 2;

await run('che-recovery-random', () => {
  const names = Object.keys(TEMPLATES);
  let ok = 0, worst = 0, okElec = 0, okDir = 0, okGasOnly = 0, gasOnlyCount = 0;
  for (let n = 0; n < 200; n++) {
    const name = names[n % names.length], tpl = TEMPLATES[name];
    const gas = { H2: between(-7.2, -6.5), H2O: between(-14.6, -13.9), O2: between(-10.5, -9.0), CO2: between(-23.4, -22.5), CO: between(-15.0, -14.4), CH2O2: between(-30.5, -29.5), CH4: between(-24.3, -23.7), N2: between(-16.9, -16.3), H3N: between(-19.8, -19.2) };
    const gasesTable = Object.fromEntries(Object.entries(gas).map(([k, v]) => { const corr = between(-0.4, 0.8); return [k, { E: v - corr, corr }]; }));
    const slab = between(-900, -100);
    const Hmax = Math.max(...tpl.states.map(s => s.H));
    const states = tpl.states.map((s, i) => ({ key: `p|${i + 1}`, label: s.label, path: 'p', step: i + 1 }));
    const Gref = expectedG(tpl.states[0], Hmax, null, slab, gas);
    const target = tpl.states.map((s, i) => (i === 0 ? 0 : between(-2.5, 2.5)));
    const systems = {};
    tpl.states.forEach((s, i) => {
      if (!s.ads) return;
      const corr = between(0, 0.9);
      const sysG = Gref + target[i] - Object.entries(s.gases).reduce((t, [g, k]) => t + k * gas[g], 0) - (Hmax - s.H) * gas.H2 / 2;
      systems[`p|${i + 1}`] = { E: sysG - corr, corr };
    });
    const out = buildFreeEnergies(states, { slab: { E: slab }, gases: gasesTable, systems });
    let good = !out.missing.length && out.balance.ok;
    tpl.states.forEach((s, i) => {
      const r = out.results[i];
      const want = s.ads || i === 0 ? target[i] : expectedG(s, Hmax, null, slab, gas) - Gref;
      if (!s.ads && i) { gasOnlyCount++; if (r?.dG != null && near(r.dG, want, 1e-8)) okGasOnly++; }
      const e = r?.dG == null ? Infinity : Math.abs(r.dG - want);
      worst = Math.max(worst, e); maxErr = Math.max(maxErr, Number.isFinite(e) ? e : 0);
      if (!(e <= 1e-8)) good = false;
    });
    if (good) ok++;
    const elec = tpl.electrons.every((k, i) => out.electrons[i + 2] === k);
    if (elec) okElec++;
    if (out.direction === tpl.direction) okDir++;
  }
  check('CHE bookkeeping', '200 random pathways: every chosen ΔG recovered (|error| ≤ 1e-8 eV)', ok === 200, `${ok}/200, largest error ${worst.toExponential(2)} eV`, worst);
  check('CHE bookkeeping', 'gas-only states equal the independent sum of their parts', okGasOnly === gasOnlyCount, `${okGasOnly}/${gasOnlyCount}`);
  check('CHE bookkeeping', 'H⁺/e⁻ pairs per step match the written-out pathways (incl. chemical steps)', okElec === 200, `${okElec}/200`);
  check('CHE bookkeeping', 'reduction / oxidation recognised', okDir === 200, `${okDir}/200`);
});

await run('balance-detection', () => {
  // Break one label at a time: drop a gas that carries heavy atoms, or one heavy atom from an adsorbate
  let tried = 0, caught = 0;
  for (const [name, tpl] of Object.entries(TEMPLATES)) {
    tpl.states.forEach((s, i) => {
      let broken = null;
      const gasHeavy = Object.keys(s.gases).find(g => g !== 'H2');
      if (gasHeavy && / \+ /.test(s.label)) broken = s.label.replace(/\s*\+\s*\d*(H2O|CO2|CO|CH4|NH3|N2|O2|HCOOH)(?=\s*(\+|$))/, '');
      else if (s.ads) broken = s.label.replace(/(\*[A-Z]*?)([CNO])(?!.*[CNO])/, '$1');
      if (!broken || broken === s.label) return;
      tried++;
      const states = tpl.states.map((x, j) => ({ key: `p|${j + 1}`, label: j === i ? broken : x.label, path: 'p', step: j + 1 }));
      const out = buildFreeEnergies(states, {});
      if (!out.balance.ok) caught++;
      else check('Atom balance', `${name}: “${broken}” must be flagged`, false, 'not flagged');
    });
  }
  check('Atom balance', 'every unbalanced label is reported', tried > 20 && caught === tried, `${caught}/${tried} broken labels caught`);
  const fine = Object.values(TEMPLATES).every(tpl => buildFreeEnergies(tpl.states.map((x, j) => ({ key: `p|${j + 1}`, label: x.label, path: 'p', step: j + 1 })), {}).balance.ok);
  check('Atom balance', 'balanced pathways are not flagged (no false alarms)', fine, `${Object.keys(TEMPLATES).length} pathways`);
});

await run('qe-output-real', async () => {
  const fixture = [path.join(root, 'fixtures/qe-output/real/2NCB_Ag_vcrelax.out'), path.join(project, 'public/examples/2NCB_Ag_vcrelax.out')].find(existsSync);
  if (!fixture) { check('QE output', 'real vc-relax output available', false, 'file not found'); return; }
  const text = await readFile(fixture, 'utf8');
  const s = qeOutputSummary(parseQEOutput(text));
  // Independent reading: last "!" total energy and the atoms of the final ATOMIC_POSITIONS block
  const lastRy = Number([...text.matchAll(/!\s*total energy\s*=\s*([-\d.]+)\s*Ry/g)].at(-1)[1]);
  const block = text.slice(text.lastIndexOf('Begin final coordinates'), text.lastIndexOf('End final coordinates'));
  const pos = block.slice(block.search(/ATOMIC_POSITIONS/));
  const counts = {};
  pos.split('\n').slice(1).forEach(l => { const m = /^\s*([A-Z][a-z]?)\d*\s+[-\d.]+\s+[-\d.]+\s+[-\d.]+/.exec(l); if (m) counts[m[1]] = (counts[m[1]] || 0) + 1; });
  check('QE output', 'final energy = last “! total energy” × 13.605693122994 eV/Ry', near(s.E, lastRy * 13.605693122994, 1e-9), `${s.E.toFixed(6)} eV`, Math.abs(s.E - lastRy * 13.605693122994));
  check('QE output', 'composition of the final structure', JSON.stringify(Object.entries(s.comp).sort()) === JSON.stringify(Object.entries(counts).sort()), Object.entries(counts).map(([k, v]) => `${k}${v}`).join(' '));
  check('QE output', 'converged run recognised', s.converged === true, String(s.converged));
  check('Constants', 'Ry → eV is CODATA 2018', RY_TO_EV === 13.605693122994, String(RY_TO_EV));
});

await run('chemical-text', () => {
  const fmt = t => chemRuns(t).map(r => (r.shift === 'sub' ? `_{${r.text}}` : r.shift === 'sup' ? `^{${r.text}}` : r.text)).join('');
  const table = [
    ['CO2 + *', 'CO_{2} + *'], ['*C2H4', '*C_{2}H_{4}'], ['2H2O', '2H_{2}O'], ['Fe(OH)2', 'Fe(OH)_{2}'], ['FeN3B', 'FeN_{3}B'],
    ['step 2', 'step 2'], ['H+ + e-', 'H^{+} + e^{−}'], ['*CO-*CO', '*CO-*CO'], ['SO4^{2-}', 'SO_{4}^{2-}'], ['E_{ads}', 'E_{ads}'],
    ['C2H5OH', 'C_{2}H_{5}OH'], ['*CH3CHOH', '*CH_{3}CHOH'], ['NH4+', 'NH_{4}^{+}'], ['O2', 'O_{2}'], ['a\\_b', 'a_b'],
  ];
  const bad = table.filter(([a, b]) => fmt(a) !== b);
  check('Chemical text', `${table.length} labels typeset as expected`, !bad.length, bad.length ? bad.map(([a]) => `${a} → ${fmt(a)}`).join('; ') : `${table.length}/${table.length}`);
});

await run('csv-formats', () => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ref = [{ branch: 1, subBranch: 'main', energy: 0 }, { branch: 2, subBranch: 'main', energy: 0.42 }];
  check('CSV', 'three columns, spaces (original format)', same(parseCSV('1 main 0\n2 main 0.42'), ref), 'ok');
  check('CSV', 'header branch / sub-branch / energy with tabs', same(parseCSV('branch\tsub-branch\tenergy\n1\tmain\t0\n2\tmain\t0.42'), ref), 'ok');
  const lab = parseCSV('label;energy;step;path\nCO2 + *;0;1;main\n*COOH;0.42;2;main');
  check('CSV', 'named columns in any order, labels with spaces', lab[0].label === 'CO2 + *' && lab[1].energy === 0.42 && lab[1].branch === 2, lab.map(r => r.label).join(' | '));
  const q = parseCSV('step,path,energy,label,electrons\n1,main,0,"*CO, *H",0');
  check('CSV', 'quoted label with a comma; electrons column', q[0].label === '*CO, *H' && q[0].electrons === 0, q[0].label);
  const ws = parseCSV('1 main 0.0 CO2 + *\n2 main 0.4 *COOH 1');
  check('CSV', 'spaces: label is the rest of the line, a trailing whole number is the electrons', ws[0].label === 'CO2 + *' && ws[1].electrons === 1, `${ws[0].label} | ${ws[1].label}`);
  const rows = [{ branch: 1, subBranch: 'main', energy: 0, label: 'CO2 + *' }, { branch: 2, subBranch: 'side B', energy: -0.25 }, { branch: 3, subBranch: 'main', energy: 1e-3, label: '*O + C2H4' }];
  check('CSV', 'rows written by the table read back unchanged', same(parseCSV(rowsToText(rows)), rows), `${rows.length} rows`);
  check('CSV', 'comments and broken lines are skipped', parseCSV('# note\n1 main 0\nbad row here\n2 main x').length === 1, 'ok');
});

await run('cartesian-cif', async () => {
  for (const [file, atoms] of [['CO.cif', 2], ['OOH.cif', 3], ['NH3.cif', 4]]) {
    const p = path.join(project, 'public/examples', file);
    if (!existsSync(p)) { check('CIF (Cartesian)', `${file} available`, false, 'not found'); continue; }
    const text = await readFile(p, 'utf8');
    const d = parseCIF(text);
    const given = [...text.matchAll(/^\s*\w+\s+([A-Z][a-z]?)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*$/gm)].map(m => m.slice(2).map(Number));
    const err = d ? Math.max(...d.atoms.map((a, i) => Math.max(Math.abs(a.x - given[i][0]), Math.abs(a.y - given[i][1]), Math.abs(a.z - given[i][2])))) : Infinity;
    maxErr = Math.max(maxErr, Number.isFinite(err) ? err : 0);
    check('CIF (Cartesian)', `${file}: ${atoms} atoms at the given positions`, d?.atoms.length === atoms && err < 1e-9, `${d?.atoms.length ?? 0} atoms, max deviation ${Number.isFinite(err) ? err.toExponential(1) : '—'} Å`, err);
  }
  let worst = 0, ok = 0;
  for (let n = 0; n < 100; n++) {
    const a = between(3, 15), b = between(3, 15), c = between(3, 25), al = between(60, 120), be = between(60, 120), ga = between(60, 120);
    const r = Math.PI / 180, cg = Math.cos(ga * r), sg = Math.sin(ga * r), cb = Math.cos(be * r), ca = Math.cos(al * r);
    const v = Math.sqrt(1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg); if (!Number.isFinite(v) || v < 0.2) { n--; continue; }
    const M = [[a, b * cg, c * cb], [0, b * sg, c * (ca - cb * cg) / sg], [0, 0, c * v / sg]];
    const f = [between(0.05, 0.95), between(0.05, 0.95), between(0.05, 0.95)];
    const x = [0, 1, 2].map(k => M[k][0] * f[0] + M[k][1] * f[1] + M[k][2] * f[2]);
    const cif = `data_t\n_cell_length_a ${a}\n_cell_length_b ${b}\n_cell_length_c ${c}\n_cell_angle_alpha ${al}\n_cell_angle_beta ${be}\n_cell_angle_gamma ${ga}\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_Cartn_x\n_atom_site_Cartn_y\n_atom_site_Cartn_z\nC1 C ${x[0]} ${x[1]} ${x[2]}\n`;
    const at = parseCIF(cif)?.atoms?.[0];
    const e = at ? Math.max(Math.abs(at.x - x[0]), Math.abs(at.y - x[1]), Math.abs(at.z - x[2]), Math.abs(at.fx - f[0]), Math.abs(at.fy - f[1]), Math.abs(at.fz - f[2])) : Infinity;
    worst = Math.max(worst, e); if (e < 1e-9) ok++;
  }
  maxErr = Math.max(maxErr, Number.isFinite(worst) ? worst : 0);
  check('CIF (Cartesian)', '100 random triclinic cells: Cartesian → fractional → Cartesian', ok === 100, `${ok}/100, max deviation ${worst.toExponential(1)}`, worst);
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Free Energy Diagram Studio — ΔG builder, state labels and file formats',
  scopeNote: 'Checks the bookkeeping of the computational hydrogen electrode (not the DFT energies themselves), the atom-balance check, QE output reading, chemical typesetting, CSV formats and Cartesian CIF reading.',
  references: ['Nørskov et al., J. Phys. Chem. B 108 (2004) 17886', 'CODATA 2018: 1 Ry = 13.605693122994 eV'],
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, randomPathways: 200, randomCells: 100, pathwayTypes: Object.keys(TEMPLATES).length, maximumAbsoluteError: maxErr, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
const csv = [['case', 'rules', 'runtime_ms'], ...cases.map(c => [c.case, c.rules, c.runtime_ms])].map(r => r.map(v => `"${v}"`).join(',')).join('\n') + '\n';
const results = path.join(root, 'results');
await mkdir(results, { recursive: true });
await Promise.all([writeFile(path.join(results, 'latest-free-energy-builder.json'), JSON.stringify(report, null, 2) + '\n'), writeFile(path.join(results, 'latest-free-energy-builder-cases.csv'), csv)]);
console.log(`Free Energy ΔG builder benchmark: ${passed}/${rules.length} rules passed (200 random pathways of ${Object.keys(TEMPLATES).length} kinds, 100 random cells, maximum error ${maxErr.toExponential(2)}).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
