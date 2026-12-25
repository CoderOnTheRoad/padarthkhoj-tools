import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  addFiles, applyVaspEnergy, batchFromCsv, batchFromWorkbook, batchToCsv, batchToWorkbook, checkBatch, compareRows, computeCatalyst,
  diagramFor, expectedNames, fileStem, makeBatch, matchFiles, parseReaction, pathThermo, readEnergy, resultsTable, stateKey,
} from '../src/lib/freeEnergyBatch.js';
import { RY_TO_EV, buildFreeEnergies } from '../src/lib/freeEnergyBuilder.js';

const CO2 = `* + CO2 + H+ + e-  ->  *COOH
* + CO2 + H+ + e-  ->  *OCHO
*COOH + H+ + e-    ->  *CO + H2O
*OCHO + H+ + e-    ->  * + HCOOH
*CO                ->  * + CO`;
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

const qeOut = ({ ry, atoms, relax = true, done = true, converged = true }) => `
     Program PWSCF v.7.2 starts on  1Jan2025
     number of atoms/cell      =           ${atoms.length}
   Cartesian axes

     site n.     atom                  positions (alat units)
${atoms.map((a, i) => `         ${i + 1}           ${a}  tau(${String(i + 1).padStart(4)}) = (   0.0000000   0.0000000   0.${i}000000  )`).join('\n')}

${relax ? '     BFGS Geometry Optimization\n' : ''}!    total energy              =   ${(ry + 0.01).toFixed(8)} Ry
     convergence has been achieved in  12 iterations
!    total energy              =   ${ry.toFixed(8)} Ry
${relax && converged ? '     bfgs converged in   9 scf cycles and   8 bfgs steps\n     End of BFGS Geometry Optimization\n' : relax ? '     The maximum number of steps has been reached.\n' : ''}
${done ? '   JOB DONE.' : ''}
`;
const outcar = ({ e0, f, ewo, els, ions, relaxed = true }) => `
 vasp.6.3.2 12Jan22 (build Mar 01 2023) complex
${els.map(el => `   VRHFIN =${el}: d10 p1`).join('\n')}
   ions per type =            ${ions.join('   ')}
   NSW    =    200    number of steps for IOM
   IBRION =      2    ionic relax: 0-MD 1-quasi-New 2-CG
  free  energy   TOTEN  =       ${(f + 0.5).toFixed(8)} eV
  energy  without entropy=     ${(ewo + 0.5).toFixed(8)}  energy(sigma->0) =     ${(e0 + 0.5).toFixed(8)}
  free  energy   TOTEN  =       ${f.toFixed(8)} eV
  energy  without entropy=     ${ewo.toFixed(8)}  energy(sigma->0) =     ${e0.toFixed(8)}
${relaxed ? ' reached required accuracy - stopping structural energy minimisation' : ''}
 General timing and accounting informations for this job:
`;

test('the reaction text gives states, molecules, electrons and every route', () => {
  const r = parseReaction(CO2);
  assert.equal(r.ok, true);
  assert.deepEqual(r.states.map(s => `${s.label}=${s.tag}`), ['*=slab', '*COOH=COOH', '*OCHO=OCHO', '*CO=CO']);
  assert.deepEqual(r.molecules, ['H2', 'CO', 'CO2', 'H2O', 'HCOOH']);
  assert.deepEqual(r.steps.map(s => s.n), [1, 1, 1, 1, 0]);
  assert.equal(r.direction, 'reduction');
  assert.deepEqual(r.paths.map(p => `${p.name}: ${p.nodes.map(n => n.label).join(' > ')}`), ['via *COOH: * + CO2 > *COOH > *CO > * + CO', 'via *OCHO: * + CO2 > *OCHO > * + HCOOH']);
  // Other ways of writing the same thing
  for (const text of ['∗ + CO₂ + (H⁺ + e⁻) → ∗COOH', '* + CO2(g) + H+ + e- => *COOH', 'CO2 + * + e- + H+ = *COOH', '* + CO2 + H+ + e-->*COOH']) {
    const q = parseReaction(text);
    assert.equal(q.ok, true, text); assert.equal(q.steps[0].text, '* + CO2 + (H+ + e-) -> *COOH', text);
  }
  // The text written back reads the same
  assert.deepEqual(parseReaction(r.steps.map(s => s.text).join('\n')).steps.map(s => s.text), r.steps.map(s => s.text));
  // Oxidation, coefficients, two adsorbates in one state
  const oer = parseReaction('* + H2O -> *OH + H+ + e-\n*OH -> *O + H+ + e-\n*O + H2O -> *OOH + H+ + e-\n*OOH -> * + O2 + H+ + e-');
  assert.equal(oer.direction, 'oxidation'); assert.deepEqual(oer.steps.map(s => s.n), [-1, -1, -1, -1]);
  const cc = parseReaction('* + 2CO -> *CO + *CO\n*CO + *CO -> *OCCO\n*OCCO + 2(H+ + e-) -> *OCCOH2');
  assert.equal(cc.ok, true); assert.deepEqual(cc.states.map(s => s.tag), ['slab', '2CO', 'OCCO', 'OCCOH2']); assert.equal(cc.steps[2].n, 2);
  assert.equal(stateKey('*CO + *CO'), stateKey('2*CO')); assert.equal(stateKey('*'), ''); assert.equal(stateKey('CO2'), null);
});

test('wrong reactions are explained, not accepted', () => {
  const bad = t => parseReaction(t);
  assert.match(bad('* + CO2 -> *CO').issues[0].text, /not balanced.*C O2.*C O/);
  assert.match(bad('* + CO2 + H+ -> *COOH').issues.map(i => i.text).join(' '), /must come together/);
  assert.match(bad('* + OH- -> *OH + e-').issues.map(i => i.text).join(' '), /charged species/);
  assert.match(bad('* + NH4+ -> *NH3').issues.map(i => i.text).join(' '), /nothing after it/);
  assert.match(bad('CO2 + H2 -> HCOOH').issues.map(i => i.text).join(' '), /no surface/);
  assert.match(bad('* + CO2 + H+ + e- *COOH').issues[0].text, /left -> right/);
  assert.match(bad('* + Xx -> *Xx').issues[0].text, /not a chemical formula/);
  for (const t of ['* + CO2 -> *CO', '* + OH- -> *OH + e-', 'CO2 + H2 -> HCOOH']) assert.equal(bad(t).ok, false);
  const lost = bad('* + H+ + e- -> *H\n*OH + H+ + e- -> * + H2O');
  assert.equal(lost.ok, true); assert.match(lost.issues[0].text, /Line 2 is never reached/);
});

test('free energies, limiting potential and equilibrium potential', () => {
  const { parsed, batch } = makeBatch(CO2);
  Object.assign(batch.molecules, { H2: { E: -6.77, corr: -0.05 }, CO2: { E: -22.95, corr: -0.26 }, H2O: { E: -14.22, corr: 0.0 }, CO: { E: -14.78, corr: -0.4 }, HCOOH: { E: -29.9, corr: 0.1 } });
  batch.states[stateKey('*COOH')].corr = 0.6; batch.states[stateKey('*CO')].corr = 0.2; batch.states[stateKey('*OCHO')].corr = 0.55;
  const cat = { name: 'Cu', E: { '': -200, [stateKey('*COOH')]: -226.1, [stateKey('*CO')]: -215.3, [stateKey('*OCHO')]: -226.6 } };
  const r = computeCatalyst(parsed, batch, cat);
  const G = { H2: -6.82, CO2: -23.21, H2O: -14.22, CO: -15.18, HCOOH: -29.8, slab: -200, COOH: -225.5, CO_: -215.1, OCHO: -226.05 };
  const d = [G.COOH - G.slab - G.CO2 - G.H2 / 2, G.OCHO - G.slab - G.CO2 - G.H2 / 2, G.CO_ + G.H2O - G.COOH - G.H2 / 2, G.slab + G.HCOOH - G.OCHO - G.H2 / 2, G.slab + G.CO - G.CO_];
  r.stepDG.forEach((v, i) => near(v, d[i]));
  near(r.paths[0].levels[3], d[0] + d[2] + d[4]); near(r.paths[1].levels[2], d[1] + d[3]);
  // Reduction: U_L = −(largest ΔG per electron); the chemical step (CO leaving) does not count
  near(r.paths[0].UL, -Math.max(d[0], d[2])); assert.equal(r.paths[0].pds, d[0] > d[2] ? 0 : 1); assert.equal(r.paths[0].chemMax, 2);
  // The surface cancels over a closed path: ΔG and U_eq follow from the molecules alone
  const th = pathThermo(parsed, batch);
  near(th[0].dG, G.CO + G.H2O - G.CO2 - G.H2); near(th[0].ueq, -(G.CO + G.H2O - G.CO2 - G.H2) / 2);
  near(th[1].ueq, -(G.HCOOH - G.CO2 - G.H2) / 2);
  near(r.paths[0].eta, th[0].ueq - r.paths[0].UL);
  assert.equal(r.best, r.paths[0].UL > r.paths[1].UL ? 0 : 1);
  batch.ueq = -0.1; near(computeCatalyst(parsed, batch, cat).paths[0].eta, -0.1 - r.paths[0].UL);
  // A missing energy leaves only what depends on it empty
  const part = computeCatalyst(parsed, batch, { name: 'Ag', E: { ...cat.E, [stateKey('*OCHO')]: null } });
  assert.deepEqual(part.missing, ['OCHO']); assert.equal(part.paths[1].UL, null); near(part.paths[0].UL, r.paths[0].UL); assert.equal(part.best, 0);
  // Same numbers as the state-label route of the ΔG engine
  const states = parsed.paths[0].nodes.map((n, k) => ({ key: `k${k}`, label: ['CO2 + *', '*COOH', '*CO + H2O', 'CO + H2O + *'][k], path: 'main', step: k + 1 }));
  const old = buildFreeEnergies(states, { slab: { E: -200 }, gases: { H2: { E: -6.77, corr: -0.05 }, CO2: { E: -22.95, corr: -0.26 }, H2O: { E: -14.22, corr: 0 }, CO: { E: -14.78, corr: -0.4 } }, systems: { k1: { E: -226.1, corr: 0.6 }, k2: { E: -215.3, corr: 0.2 } }, refKey: 'k0' });
  old.results.forEach((o, k) => near(o.dG, r.paths[0].levels[k]));
});

test('oxidation: OER steps add up to the water-splitting energy', () => {
  const { parsed, batch } = makeBatch('* + H2O -> *OH + H+ + e-\n*OH -> *O + H+ + e-\n*O + H2O -> *OOH + H+ + e-\n*OOH -> * + O2 + H+ + e-');
  // G(O2) fixed by 2H2O → O2 + 2H2 = 4.92 eV, as is usual with the computational hydrogen electrode
  const gH2 = -6.8, gH2O = -14.2;
  Object.assign(batch.molecules, { H2: { E: gH2 }, H2O: { E: gH2O }, O2: { E: 4.92 + 2 * gH2O - 2 * gH2 } });
  const k = l => stateKey(l);
  const r = computeCatalyst(parsed, batch, { name: 'IrO2', E: { '': -300, [k('*OH')]: -310.1, [k('*O')]: -305.2, [k('*OOH')]: -314.0 } });
  near(r.stepDG.reduce((a, b) => a + b, 0), 4.92, 1e-9);
  near(pathThermo(parsed, batch)[0].ueq, 1.23, 1e-9);
  near(r.paths[0].UL, Math.max(...r.stepDG)); near(r.paths[0].eta, Math.max(...r.stepDG) - 1.23);
  assert.equal(r.paths[0].direction, 'oxidation');
});

test('file names: catalyst_state for QE and VASP, folders, molecules', () => {
  const { parsed, batch } = makeBatch(CO2);
  const tags = parsed.states.map(s => ({ key: s.key, tag: batch.states[s.key].tag }));
  assert.deepEqual(expectedNames(tags), ['<catalyst>_slab.out', '<catalyst>_COOH.out', '<catalyst>_OCHO.out', '<catalyst>_CO.out']);
  assert.deepEqual(expectedNames(tags, { code: 'vasp', catalyst: 'Cu' })[1], 'Cu_COOH_OUTCAR');
  assert.equal(fileStem('Cu_111_COOH_OUTCAR'), 'Cu_111_COOH'); assert.equal(fileStem('OUTCAR'), ''); assert.equal(fileStem('pw.out'), ''); assert.equal(fileStem('Cu.COOH.txt'), 'Cu.COOH');
  const m = paths => matchFiles(paths, tags, parsed.molecules).map(x => (x.kind === 'state' ? `${x.catalyst}|${tags.find(t => t.key === x.key).tag}` : x.kind === 'molecule' ? `mol ${x.molecule}` : 'no'));
  assert.deepEqual(m(['Cu_111_slab.out', 'Cu_111_COOH.out', 'Cu_111_CO.txt', 'Cu_111_OCHO_OUTCAR', 'Pt-Ni_cooh.OUT', 'CO.out', 'H2O_OUTCAR', 'gas_CO2.out', 'notes.txt', 'slab.out']),
    ['Cu_111|slab', 'Cu_111|COOH', 'Cu_111|CO', 'Cu_111|OCHO', 'Pt-Ni|COOH', 'mol CO', 'mol H2O', 'mol CO2', 'no', 'no']);
  // A dropped folder: one folder per catalyst, or per calculation
  assert.deepEqual(m(['run/Cu/slab.out', 'run/Cu/CO.out', 'run/Ag/slab.out', 'run/Ag/COOH.out', 'run/gas/CO.out', 'run/gas/H2.out', 'run/HCOOH.out']), ['Cu|slab', 'Cu|CO', 'Ag|slab', 'Ag|COOH', 'mol CO', 'mol H2', 'mol HCOOH']);
  assert.deepEqual(m(['all/Cu_slab/OUTCAR', 'all/Cu_COOH/OUTCAR', 'all/Ag/CO/OUTCAR', 'all/Ag/slab/OUTCAR', 'all/H2O/OUTCAR', 'all/molecules/CO/OUTCAR']), ['Cu|slab', 'Cu|COOH', 'Ag|CO', 'Ag|slab', 'mol H2O', 'mol CO']);
  assert.deepEqual(m(['Cu111/slab/pw.out', 'Cu111/COOH/pw.out', 'Cu111/CO/pw.out']), ['Cu111|slab', 'Cu111|COOH', 'Cu111|CO']);
  assert.deepEqual(m(['Cu111/slab.out', 'Cu111/OCHO.out', 'Cu111/CO.out']), ['Cu111|slab', 'Cu111|OCHO', 'Cu111|CO']);
  assert.deepEqual(m(['all/Cu_slab.out', 'all/Cu_CO.out', 'all/CO.out']), ['Cu|slab', 'Cu|CO', 'mol CO']);
  // The state is what follows the last underscore
  assert.deepEqual(m(['Cu_CO_slab.out', 'slab_CO.out', 'Pt_COOH_CO.txt']), ['Cu_CO|slab', 'slab|CO', 'Pt_COOH|CO']);
});

test('energies are read from pw.x and VASP outputs, with a convergence flag and the atoms', () => {
  const q = readEnergy(qeOut({ ry: -1234.56789012, atoms: ['Cu', 'Cu', 'Cu1', 'C', 'O', 'O', 'H'] }));
  near(q.E, -1234.56789012 * RY_TO_EV, 1e-9); assert.equal(q.code, 'qe'); assert.equal(q.converged, true); assert.deepEqual(q.comp, { Cu: 3, C: 1, O: 2, H: 1 });
  assert.equal(readEnergy(qeOut({ ry: -10, atoms: ['H', 'H'], converged: false })).converged, false);
  assert.match(readEnergy(qeOut({ ry: -10, atoms: ['H', 'H'], done: false, relax: false })).why, /JOB DONE/);
  assert.equal(readEnergy(qeOut({ ry: -10, atoms: ['H', 'H'], relax: false })).converged, true);
  const o = outcar({ e0: -150.12345678, f: -150.2, ewo: -150.05, els: ['Cu', 'C', 'O'], ions: [36, 1, 2] });
  const v = readEnergy(o);
  assert.equal(v.code, 'vasp'); near(v.E, -150.12345678); assert.deepEqual(v.comp, { Cu: 36, C: 1, O: 2 }); assert.equal(v.converged, true);
  near(readEnergy(o, { vaspEnergy: 'free' }).E, -150.2); near(readEnergy(o, { vaspEnergy: 'noEntropy' }).E, -150.05);
  assert.equal(readEnergy(outcar({ e0: -1, f: -1, ewo: -1, els: ['H'], ions: [2], relaxed: false })).converged, false);
  const osz = readEnergy('   1 F= -.11111111E+03 E0= -.11100000E+03  d E =-.111E+03\n   2 F= -.15020000E+03 E0= -.15012346E+03  d E =-.39E+02\n');
  assert.equal(osz.kind, 'OSZICAR'); near(osz.E, -150.12346); assert.equal(osz.converged, null); near(readEnergy('  9 F= -.15020000E+03 E0= -.15012346E+03', { vaspEnergy: 'noEntropy' }).E, -150.12346);
  const xml = readEnergy('<calculation><energy><i name="e_fr_energy">   -150.20000000 </i><i name="e_wo_entrp">   -150.05000000 </i><i name="e_0_energy">   -150.12345678 </i></energy></calculation>');
  assert.equal(xml.kind, 'vasprun.xml'); near(xml.E, -150.12345678);
  assert.throws(() => readEnergy('hello'), /no energy found/);
  assert.throws(() => readEnergy('     Program PWSCF v.7.2\n     total energy              =   -10.0 Ry\n'), /SCF did not finish/);
});

test('files fill the table; wrong atoms, unconverged runs and mixed codes are reported', () => {
  const { parsed, batch } = makeBatch(CO2);
  const slab = Array(4).fill('Cu');
  const files = [
    { path: 'Cu_slab.out', text: qeOut({ ry: -400, atoms: slab }) },
    { path: 'Cu_COOH.out', text: qeOut({ ry: -470, atoms: [...slab, 'C', 'O', 'O', 'H'] }) },
    { path: 'Cu_CO.out', text: qeOut({ ry: -445, atoms: [...slab, 'C', 'O'], converged: false }) },
    { path: 'Cu_OCHO.out', text: qeOut({ ry: -470.1, atoms: [...slab, 'C', 'O'] }) },          // wrong file under this name
    { path: 'Cu_COOH.txt', text: qeOut({ ry: -471, atoms: slab }) },                           // duplicate
    { path: 'H2.out', text: qeOut({ ry: -2.33, atoms: ['H', 'H'] }) },
    { path: 'readme.txt', text: 'hello' }, { path: 'Ag_slab.out', text: 'broken' },
  ];
  const rep = addFiles(parsed, batch, files);
  assert.deepEqual([rep.added, rep.molecules, rep.unmatched.length, rep.problems.length], [4, 1, 1, 2]);
  assert.match(rep.problems.map(p => p.text).join(' | '), /second file for Cu, COOH.*no energy found/);
  assert.equal(batch.catalysts.length, 1); near(batch.catalysts[0].E[stateKey('*COOH')], -470 * RY_TO_EV, 1e-7); near(batch.molecules.H2.E, -2.33 * RY_TO_EV, 1e-7);
  const chk = checkBatch(parsed, batch);
  assert.match(chk.cells[`Cu|${stateKey('*OCHO')}`].text, /file has C O more than the clean surface, but \*OCHO needs C H O2/);
  assert.equal(chk.cells[`Cu|${stateKey('*CO')}`].level, 'warn'); assert.equal(chk.cells[`Cu|${stateKey('*COOH')}`], undefined);
  assert.equal(chk.messages.filter(m => m.level === 'error').length, 1);
  // A VASP file among QE files
  addFiles(parsed, batch, [{ path: 'CO2_OUTCAR', text: outcar({ e0: -22.9, f: -22.95, ewo: -22.85, els: ['C', 'O'], ions: [1, 2] }) }]);
  assert.match(checkBatch(parsed, batch).messages.map(m => m.text).join(' '), /Quantum ESPRESSO and VASP files are mixed/);
  near(batch.molecules.CO2.E, -22.9); applyVaspEnergy(batch, 'free'); near(batch.molecules.CO2.E, -22.95); near(batch.molecules.H2.E, -2.33 * RY_TO_EV, 1e-7);
  // Reading again replaces, and renamed states are found under their new name
  batch.states[stateKey('*COOH')].tag = 'carboxyl';
  const again = addFiles(parsed, batch, [{ path: 'Cu_carboxyl.out', text: qeOut({ ry: -469, atoms: [...slab, 'C', 'O', 'O', 'H'] }) }, { path: 'Cu_COOH.out', text: 'x' }]);
  assert.deepEqual([again.replaced, again.unmatched.length], [1, 1]); near(batch.catalysts[0].E[stateKey('*COOH')], -469 * RY_TO_EV, 1e-7);
});

test('master file: CSV and Excel hold the reaction, molecules, corrections and every energy', async () => {
  const { parsed, batch } = makeBatch(CO2);
  Object.assign(batch.molecules, { H2: { E: -6.77, corr: -0.05 }, CO2: { E: -22.95123456, corr: -0.26 }, H2O: { E: -14.22 }, CO: { E: -14.78, corr: -0.4, src: { file: 'gas/CO.out' } }, HCOOH: { E: -29.9, corr: 0.1 } });
  batch.states[stateKey('*COOH')] = { tag: 'carboxyl', corr: 0.6 }; batch.ueq = -0.11; batch.vaspEnergy = 'free';
  let seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 600; i++) batch.catalysts.push({ name: i === 7 ? 'Pt, "odd" name' : `cat_${i}`, E: Object.fromEntries(parsed.states.map(s => [s.key, i === 5 && s.tag === 'CO' ? null : -200 - 30 * rnd()])) });
  const before = batch.catalysts.map(c => computeCatalyst(parsed, batch, c));
  const same = b => {
    assert.equal(b.batch.catalysts.length, 600); assert.equal(b.batch.states[stateKey('*COOH')].tag, 'carboxyl'); assert.equal(b.batch.ueq, -0.11); assert.equal(b.batch.vaspEnergy, 'free');
    assert.equal(b.batch.catalysts[7].name, 'Pt, "odd" name'); assert.equal(b.batch.catalysts[5].E[stateKey('*CO')], null); assert.equal(b.batch.molecules.CO.src.file, 'gas/CO.out');
    b.batch.catalysts.forEach((c, i) => { const r = computeCatalyst(b.parsed, b.batch, c); assert.deepEqual(r.stepDG, before[i].stepDG); assert.deepEqual(r.paths.map(p => p.UL), before[i].paths.map(p => p.UL)); });
  };
  const csv = batchToCsv(parsed, batch);
  assert.match(csv.split('\n')[0], /^#PadarthKhoj free-energy batch,1$/); assert.match(csv, /\ncatalyst,slab,carboxyl,OCHO,CO,Note\n/i);
  same(batchFromCsv(csv));
  same(batchFromCsv(`\uFEFF${csv.replace(/\n/g, '\r\n')}`));                       // as saved by Excel on Windows
  const blob = await batchToWorkbook(JSZip, parsed, batch, before).generateAsync({ type: 'uint8array' });
  same(await batchFromWorkbook(JSZip, blob));
  assert.throws(() => batchFromCsv('step,path,energy\n1,main,0'), /not a free-energy batch file/);
  assert.throws(() => batchFromCsv(csv.replace('Catalyst,slab', 'Catalyst,sla')), /columns that are not states.*sla/i);
  // A table typed by hand: only the reaction and the energies
  const hand = batchFromCsv('#PadarthKhoj free-energy batch,1\n#reaction,* + H+ + e- -> *H\n#reaction,*H + H+ + e- -> * + H2\n#molecule,H2,-6.8,0\ncatalyst,slab,H\nPt,-100,-103.5\nAu,-90,-93.0\n');
  assert.deepEqual(hand.batch.catalysts.map(c => c.name), ['Pt', 'Au']);
  near(computeCatalyst(hand.parsed, hand.batch, hand.batch.catalysts[0]).paths[0].UL, -0.1);  // steps −0.1 and +0.1
  // Results table
  const t = resultsTable(parsed, before);
  assert.equal(t.length, 601); assert.equal(t[0][0], 'Catalyst'); assert.match(t[0][1], /dG step 1 \(eV\): \* \+ CO2/); assert.equal(t[6][t[0].length - 1], 'CO');
});

test('rows for the diagram: branches that rejoin are compact, others are drawn whole', () => {
  const { parsed, batch } = makeBatch(CO2);
  Object.assign(batch.molecules, { H2: { E: -6.8 }, CO2: { E: -23 }, H2O: { E: -14.2 }, CO: { E: -15 }, HCOOH: { E: -29.8 } });
  const cat = { name: 'Cu', E: { '': -200, [stateKey('*COOH')]: -226, [stateKey('*CO')]: -215, [stateKey('*OCHO')]: -226.5 } };
  const res = computeCatalyst(parsed, batch, cat), d = diagramFor(parsed, res);
  assert.equal(d.continuity, false); assert.equal(d.rows.length, 7); assert.equal(d.direction, 'reduction');
  assert.deepEqual(d.rows.filter(r => r.subBranch === 'via *COOH').map(r => [r.branch, r.label, r.electrons]), [[1, '* + CO2', 0], [2, '*COOH', 1], [3, '*CO', 1], [4, '* + CO', 0]]);
  // Two routes to the same product through different intermediates
  const two = makeBatch('* + N2 -> *N2\n*N2 + H+ + e- -> *NNH\n*NNH + H+ + e- -> *NNH2\n*NNH + H+ + e- -> *NHNH\n*NNH2 + H+ + e- -> *NHNH2\n*NHNH + H+ + e- -> *NHNH2');
  Object.assign(two.batch.molecules, { H2: { E: -6.8 }, N2: { E: -16.6 } });
  const E = Object.fromEntries(two.parsed.states.map((s, i) => [s.key, -100 - 4 * i]));
  const r2 = computeCatalyst(two.parsed, two.batch, { name: 'Ru', E }), d2 = diagramFor(two.parsed, r2);
  assert.equal(two.parsed.paths.length, 2); assert.equal(d2.continuity, true); assert.equal(d2.rows.length, 6);
  assert.deepEqual(d2.rows.filter(r => r.subBranch !== d2.mainBranch).map(r => r.branch), [4]);
  const cmp = compareRows(parsed, [res, computeCatalyst(parsed, batch, { name: 'Ag', E: { ...cat.E, '': -199.5 } }), computeCatalyst(parsed, batch, { name: 'none', E: {} })], 0);
  assert.deepEqual([...new Set(cmp.rows.map(r => r.subBranch))], ['Cu', 'Ag']); assert.equal(cmp.rows.length, 8);
});
