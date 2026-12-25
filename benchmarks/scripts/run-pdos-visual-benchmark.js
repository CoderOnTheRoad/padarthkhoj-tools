// PDOS Analyzer — structure, picking and band analysis (visual selection V1–V7), src/lib/pdosStructure.js.
//  1. Structure files: positions read from ASE-written .vasp / .pwi / .cif equal ASE's; QE inputs and VASP
//     POSCAR/CONTCAR are matched to real PDOS data, and wrong pairs are refused.
//  2. Neighbours within a radius (periodic, nearest image) against ase.neighborlist.neighbor_list on six cells,
//     including a real 152-atom CONTCAR, a slab and a strongly skewed triclinic cell.
//  3. Symmetry-equivalent sites (moyo) against spglib's equivalent_atoms.
//  4. Band centre, width, area and the part below E_ref against NumPy/SciPy on synthetic curves (uneven grids,
//     mirrored spin-down, four windows each) and on the d band of every ion of a real DOSCAR.
//  5. Identities on real DOSCARs: fast sums = the original sums; per-orbital curves add up to the total;
//     per-atom files add up to the cumulative curves; exported CSVs reload in the DOS Plotter with their names
//     and legend labels; the saved selection reloads; supercell picking maps back to the atoms.
// References: benchmarks/fixtures/pdos-visual/reference.json (benchmarks/references/make-pdos-visual-reference.py).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import * as moyo from '@spglib/moyo-wasm';
import JSZip from 'jszip';
import { buildPdosProjectJson, buildPdosProjectZip, cleanPdosState, readPdosProject } from '../../src/lib/pdosProject.js';
import { buildProject } from '../../src/lib/undoProject.js';
import { checkGroupSet, makeGroupSet, metalShell, pickFermi, readQeFermi } from '../../src/lib/pdosHelpers.js';
import { analyzeCrystal, setMoyo } from '../../src/lib/builder/symmetry.js';
import { toFrac } from '../../src/lib/structureFormats.js';
import { parsePdosUpload, pdosResultToCsv, summarizePdosRecords, sumPdosRecords } from '../../src/lib/pdosAnalysis.js';
import { createDatasetView, parseDosCsv } from '../../src/lib/scientificDosPlot.js';
import {
  atomNumbersToMeshes, atomsWithin, bandMoments, buildPerAtomFiles, createPdosStore, equivalentAtomNumbers, matchStructureToPdos,
  meshesToAtomNumbers, parseSelectionManifest, periodicDistance, pdosCsvHeader, readPdosStructure, resolvePdosChannels, selectStoreRecords,
  selectionManifest, sumStoreRecords, supercellAtoms, symmetryModel,
} from '../../src/lib/pdosStructure.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.resolve(root, '..');
const fixture = (...p) => path.join(root, 'fixtures', ...p);
const text = p => readFile(p, 'utf8');
const ref = JSON.parse(await text(fixture('pdos-visual/reference.json')));
moyo.initSync({ module: await readFile(path.join(project, 'node_modules/@spglib/moyo-wasm/moyo_wasm_bg.wasm')) });
setMoyo(moyo);

const rules = [], cases = [];
const check = (scope, rule, passed, detail = '') => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail: String(detail) });
const run = async (name, fn) => { const t = performance.now(), n0 = rules.length; await fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };
const maxAbs = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
let maxDistanceError = 0, maxMomentError = 0, maxPositionError = 0, neighbourQueries = 0, neighbourPairs = 0;

/** A structure object as readPdosStructure makes it, from ASE's symbols, cell rows and positions. */
function structureFrom({ symbols, cell, positions }, filename) {
  const mat = [0, 1, 2].map(r => [cell[0][r], cell[1][r], cell[2][r]]);
  const atoms = positions.map((p, i) => ({ index: i + 1, el: symbols[i], label: `${symbols[i]}${i + 1}`, cart: p, frac: toFrac(mat, p) }));
  return { filename, mat, atoms, atomCount: atoms.length, formula: '', warnings: [] };
}

await run('structure-files', async () => {
  const ase = JSON.parse(await text(fixture('structure-formats/ase/reference.json')));
  const parse = s => (typeof s === 'string' ? JSON.parse(s.replace(/True/g, 'true').replace(/False/g, 'false').replace(/'/g, '"')) : s);
  for (const name of ['rutile', 'corundum', 'ZrO2_mono', 'triclinic', 'Pt111_slab']) {
    for (const ext of ['vasp', 'pwi', 'cif']) {
      const file = `${name}.${ext}`, expected = ase.files.find(f => f.file === file);
      const s = readPdosStructure(file, await text(fixture('structure-formats/ase', file)));
      const pos = parse(expected.positions), sym = parse(expected.symbols);
      // match atoms by position (a CIF may list them in another order), then compare
      let worst = 0, sameElements = s.atomCount === pos.length;
      // Positions in a periodic file are defined up to whole lattice vectors (ASE wraps CIF atoms into the cell),
      // so atoms are compared at their nearest periodic image.
      for (const a of s.atoms) {
        let best = Infinity, bestEl = null;
        pos.forEach((p, k) => { const d = periodicDistance(s.mat, a.frac, toFrac(s.mat, p)); if (d < best) { best = d; bestEl = sym[k]; } });
        worst = Math.max(worst, best); if (bestEl !== a.el) sameElements = false;
      }
      maxPositionError = Math.max(maxPositionError, worst);
      check('Structure files', `${file}: ${s.atomCount} atoms at ASE's positions, up to lattice vectors (≤ 1e-6 Å), same elements`, worst <= 1e-6 && sameElements, `largest difference ${worst.toExponential(2)} Å`);
    }
  }
  // matching structures to real PDOS data
  for (const [dir, file] of [['nonspin-001', 'POSCAR'], ['spin-001', 'CONTCAR']]) {
    const s = readPdosStructure(file, await text(fixture('dos-pipeline/vasp-real', dir, file)));
    const dos = parsePdosUpload('DOSCAR', await text(fixture('dos-pipeline/vasp-real', dir, 'DOSCAR')));
    const m = matchStructureToPdos(s, summarizePdosRecords(dos.records).atoms, { sourceCode: 'VASP' });
    check('Matching', `VASP ${dir}: ${file} (${s.atomCount} atoms) matches its DOSCAR and gives every ion its element`, m.status === 'ok' && m.speciesByAtom.size === s.atomCount, m.status);
  }
  const poscar18 = readPdosStructure('POSCAR', await text(fixture('dos-pipeline/vasp-real/nonspin-001/POSCAR')));
  const doscar152 = parsePdosUpload('DOSCAR', await text(fixture('dos-pipeline/vasp-real/spin-001/DOSCAR')));
  const wrong = matchStructureToPdos(poscar18, summarizePdosRecords(doscar152.records).atoms, { sourceCode: 'VASP' });
  check('Matching', 'a POSCAR of another calculation (18 atoms) is refused for a 152-ion DOSCAR', wrong.status === 'error' && /152 ions/.test(wrong.errors.join(' ')), wrong.errors[0]);
  const fullIn = readPdosStructure('full_scf.in', await text(fixture('bader/qe-real-001/full_scf.in')));
  const cFile = 'full.pdos_atm#2(C)_wfc#2(p)';
  const cRec = parsePdosUpload(cFile, await text(fixture('orbital-metrics/qe-real', cFile))).records;
  const okQe = matchStructureToPdos(fullIn, summarizePdosRecords(cRec).atoms);
  check('Matching', `QE: full_scf.in (${fullIn.atomCount} atoms) matches atm#2(C), and says the other atoms have no PDOS file`, okQe.status === 'ok' && okQe.info.some(t => /1 of 336/.test(t)), okQe.info.join(' '));
  const agIn = readPdosStructure('2NCB_Ag_vcrelax.in', await text(path.join(project, 'public/examples/2NCB_Ag_vcrelax.in')));
  const agFile = '2NCB_Ag.pdos_atm#30(Ag)_wfc#3(d)';
  const agRec = parsePdosUpload(agFile, await text(fixture('orbital-metrics/qe-real', agFile))).records;
  const badQe = matchStructureToPdos(agIn, summarizePdosRecords(agRec).atoms);
  check('Matching', 'QE: an input whose atom 30 is C is refused for a PDOS file of Ag atom 30', badQe.status === 'error' && /Atom 30 is Ag/.test(badQe.errors[0]), badQe.errors[0]);
  const nacl = readPdosStructure('nacl.cif', await text(path.join(project, 'test/fixtures/nacl-symmetry.cif')));
  check('Matching', 'a CIF expanded by symmetry carries the atom-order warning', nacl.warnings.some(w => /symmetry operations/.test(w)));
});

await run('neighbours-vs-ase', () => {
  for (const cell of ref.neighbours) {
    const s = structureFrom(cell, cell.name);
    let worst = 0, sameSets = true, pairs = 0;
    for (const q of cell.queries) {
      const got = atomsWithin(s, [q.centre], q.radius, { includeCentres: false });
      const want = new Map(q.expected.map(([n, d]) => [n, d]));
      // ASE uses d < cutoff; an atom exactly at the radius (rounding) may fall either way
      const strict = got.filter(x => x.distance < q.radius - 1e-9);
      const wantStrict = [...want].filter(([, d]) => d < q.radius - 1e-9);
      if (strict.length !== wantStrict.length || strict.some(x => !want.has(x.atomNumber))) sameSets = false;
      for (const x of got) if (want.has(x.atomNumber)) worst = Math.max(worst, Math.abs(x.distance - want.get(x.atomNumber)));
      pairs += want.size; neighbourQueries += 1;
    }
    neighbourPairs += pairs; maxDistanceError = Math.max(maxDistanceError, worst);
    check('Neighbours (ASE)', `${cell.name}: ${cell.queries.length} queries, ${pairs} neighbours — same atoms as ASE and the same distances (≤ 1e-9 Å)`, sameSets && worst <= 1e-9, `largest difference ${worst.toExponential(2)} Å`);
  }
});

await run('symmetry-vs-spglib', () => {
  for (const cell of ref.symmetry) {
    const s = structureFrom(cell, cell.name);
    const data = analyzeCrystal(symmetryModel(s), cell.symprec);
    const ours = s.atoms.map(a => equivalentAtomNumbers(data.orbits, [a.index]).join(','));
    const theirs = s.atoms.map((_, i) => cell.equivalentAtoms.map((rep, k) => (rep === cell.equivalentAtoms[i] ? k + 1 : 0)).filter(Boolean).join(','));
    check('Symmetry (spglib)', `${cell.name}: space group ${cell.spaceGroup} and the same equivalent sites for every atom (${new Set(cell.equivalentAtoms).size} orbits)`, data.number === cell.spaceGroup && ours.every((o, i) => o === theirs[i]), `moyo No. ${data.number}`);
  }
});

await run('band-moments-vs-numpy', async () => {
  const cmp = (got, want) => ['area', 'centre', 'width', 'below'].reduce((m, k) => (want[k] === null ? (got[k] === null ? m : Infinity) : Math.max(m, Math.abs(got[k] - want[k]))), 0);
  let worst = 0, count = 0;
  for (const c of ref.moments) c.windows.forEach((w, k) => {
    const got = bandMoments(c.energy, c.values, { eMin: w[0] ?? -Infinity, eMax: w[1] ?? Infinity });
    worst = Math.max(worst, cmp(got, c.expected[k])); count += 1;
  });
  maxMomentError = Math.max(maxMomentError, worst);
  check('Band moments (NumPy)', `${count} curve × window cases (uneven grids, mirrored spin-down): area, centre, width and the part below 0 (≤ 1e-9)`, worst <= 1e-9, `largest difference ${worst.toExponential(2)}`);
  const dos = parsePdosUpload('DOSCAR', await text(fixture(ref.doscar.file)));
  const store = createPdosStore(dos.records);
  let worstD = 0;
  for (const ion of ref.doscar.dBand) {
    const r = resolvePdosChannels(store, selectStoreRecords(store, [ion.ion], ['d']), { fermiEnergy: ref.doscar.fermiEnergy, curves: { orbital: true } });
    worstD = Math.max(worstD,
      cmp(bandMoments(r.energy, r.channels.d), ion.full),
      cmp(bandMoments(r.energy, r.channels.d, { eMax: 0 }), ion.occupied),
      cmp(bandMoments(r.energy, r.channels.d, { eMin: -6, eMax: 3 }), ion.window));
  }
  maxMomentError = Math.max(maxMomentError, worstD);
  check('Band moments (NumPy)', `real DOSCAR: d-band centre, width, area and occupied part of all ${ref.doscar.ions} ions, three windows (≤ 1e-9)`, worstD <= 1e-9, `largest difference ${worstD.toExponential(2)}`);
});

await run('pipeline-identities', async () => {
  for (const dir of ['nonspin-001', 'spin-001']) {
    const dos = parsePdosUpload('DOSCAR', await text(fixture('dos-pipeline/vasp-real', dir, 'DOSCAR')));
    const store = createPdosStore(dos.records);
    const atoms = summarizePdosRecords(dos.records).atoms.map(a => a.atomNumber);
    const pick = atoms.filter((_, i) => i % 3 === 0);
    const chosen = selectStoreRecords(store, pick, ['s', 'p', 'd']);
    const fast = sumStoreRecords(store, chosen, { fermiEnergy: 1.5 }), plain = sumPdosRecords(chosen, { fermiEnergy: 1.5 });
    check('Identities', `${dir}: the indexed sum of ${pick.length} ions equals the original sum exactly`, JSON.stringify(fast) === JSON.stringify(plain));
    const r = resolvePdosChannels(store, chosen, { curves: { total: true, orbital: true, component: true } });
    const spins = r.spinMode === 'spin' ? ['_up', '_down'] : [''];
    let dev = 0;
    for (const sfx of spins) {
      const sumL = r.energy.map((_, i) => r.orbitals.reduce((acc, o) => acc + r.channels[`${o}${sfx}`][i], 0));
      dev = Math.max(dev, maxAbs(sumL, r.channels[`total${sfx}`]));
    }
    check('Identities', `${dir}: s + p + d curves add up to the total curve`, dev <= 1e-9, dev.toExponential(2));
    const plan = pick.map(n => ({ atomNumber: n, label: `ion${n}`, orbitals: ['s', 'p', 'd'] }));
    const { files } = buildPerAtomFiles(store, plan, { curves: { total: true, orbital: true }, spinView: 'mirror', toCsv: pdosResultToCsv });
    const loaded = files.map(f => parseDosCsv(f.text, f.name));
    let dev2 = 0;
    for (const sfx of spins) {
      const sumAtoms = r.energy.map((_, i) => loaded.reduce((acc, d) => acc + d.channels[`total${sfx}`][i], 0));
      dev2 = Math.max(dev2, maxAbs(sumAtoms, r.channels[`total${sfx}`]));
    }
    check('Identities', `${dir}: ${files.length} per-atom files reload in the DOS Plotter and add up to the cumulative total`, dev2 <= 1e-9 && loaded.every((d, k) => d.name === files[k].title), dev2.toExponential(2));
    const header = pdosCsvHeader({ title: 'round trip', columns: Object.keys(r.channels) });
    const view = createDatasetView(parseDosCsv(`${header}\n${pdosResultToCsv(r)}`, 'x.csv'));
    check('Identities', `${dir}: the cumulative CSV reloads with its title, ${Object.keys(r.channels).length} columns and legend labels`, view.name === 'round trip' && Object.keys(view.channels).length === Object.keys(r.channels).length && Object.values(view.channelStyles).every(st => !/_(up|down)$/.test(st.label)));
  }
  const m = selectionManifest({ structure: { filename: 'x', formula: 'X', atomCount: 9 }, curves: { total: true, orbital: true, component: false }, spinView: 'sum', fermiEnergy: -1.25, plan: [{ atomNumber: 3, label: 'X3', orbitals: ['d'] }], picked: [3, 5], groups: [{ name: 'g', atoms: [5], colour: '#e69f00', plot: true }] });
  const back = parseSelectionManifest(JSON.stringify(m));
  check('Identities', 'selection.json reloads the atoms, orbitals, groups, spin view and E_ref', JSON.stringify([back.picked, back.atoms, back.groups.map(g => g.atoms), back.spinView, back.fermiEnergy]) === JSON.stringify([[3, 5], [{ atom: 3, orbitals: ['d'] }], [[5]], 'sum', -1.25]));
  const s = readPdosStructure('CONTCAR', await text(fixture('dos-pipeline/vasp-real/spin-001/CONTCAR')));
  const sc = supercellAtoms(s, [2, 2, 1]);
  let ok = sc.atoms.length === 4 * s.atomCount;
  for (let t = 0; t < 20 && ok; t += 1) {
    const picked = [...new Set(Array.from({ length: 1 + (t * 7) % 30 }, (_, k) => 1 + ((t * 31 + k * 17) % s.atomCount)))].sort((a, b) => a - b);
    const meshes = atomNumbersToMeshes(picked, s.atomCount, sc.imageCount);
    ok = JSON.stringify(meshesToAtomNumbers(meshes, s.atomCount)) === JSON.stringify(picked) && meshes.every(k => sc.atoms[k].unique + 1 === picked.find(n => n === sc.atoms[k].unique + 1));
  }
  check('Identities', `supercell picking (2×2×1 of ${s.atomCount} atoms): every image maps back to its atom, 20 random selections`, ok);
});

await run('project-files', async () => {
  const state = cleanPdosState({
    selection: { mode: 'detected', atoms: [1, 4, 5], picked: [1, 4] }, orbitals: ['s', 'd'], curves: { total: true, orbital: true, component: true },
    spinView: 'sum', fermi: '1.5', groups: [{ id: 'g1', name: 'A', atoms: [1, 4], colour: '#56b4e9', plot: true }],
    band: { window: 'custom', eMin: -6, eMax: 1 }, analysis: { smoothMethod: 'lorentzian', smoothSigma: 0.15, intEnabled: true, intMin: -2, intMax: 0 },
    view: { colourBy: 'centre', supercell: '2x2x1', hidden: ['s'], range: { min: -8, max: 3 } },
  });
  const curvesOf = files => {
    const dos = parsePdosUpload('DOSCAR', files.find(f => f.name === 'DOSCAR').text);
    const store = createPdosStore(dos.records);
    const chosen = selectStoreRecords(store, state.selection.atoms, state.orbitals);
    return resolvePdosChannels(store, chosen, { fermiEnergy: Number(state.fermi), curves: state.curves, spin: state.spinView });
  };
  for (const dir of ['nonspin-001', 'spin-001']) {
    const files = [];
    for (const name of ['DOSCAR', dir === 'spin-001' ? 'CONTCAR' : 'POSCAR']) files.push({ name, text: await text(fixture('dos-pipeline/vasp-real', dir, name)) });
    const bytes = await buildPdosProjectZip(JSZip, state, files, { type: 'uint8array' });
    const back = await readPdosProject(JSZip, bytes);
    const same = JSON.stringify(curvesOf(back.files)) === JSON.stringify(curvesOf(files));
    check('Project files', `${dir}: a .pkpdos project reopens with the same settings, byte-identical data files and identical summed curves`,
      JSON.stringify(back.state) === JSON.stringify(state) && back.files.every((f, k) => f.name === files[k].name && f.text === files[k].text) && same,
      `${(bytes.length / 1024).toFixed(0)} KB for ${(files.reduce((a, f) => a + f.text.length, 0) / 1024).toFixed(0)} KB of text`);
  }
  const light = await readPdosProject(JSZip, new TextEncoder().encode(buildPdosProjectJson(state, ['DOSCAR', 'POSCAR'])));
  check('Project files', 'a settings-only project keeps every setting and names its data files', JSON.stringify(light.state) === JSON.stringify(state) && light.files === null && light.fileNames.join() === 'DOSCAR,POSCAR');
  const refused = [];
  for (const bad of [new TextEncoder().encode(buildProject('xrd', {})), new TextEncoder().encode('{"format":"other"}'), await new JSZip().file('x', 'y').generateAsync({ type: 'uint8array' })]) {
    try { await readPdosProject(JSZip, bad); refused.push(false); } catch { refused.push(true); }
  }
  check('Project files', 'projects of other tools, other JSON and ZIPs without project.json are refused with a message', refused.every(Boolean));
});

// ── Ease of use: E_F from pw.x outputs, metal + neighbours, group library ──
{
  const outs = ['full_scf.out', 'full_relax.out', '2NCB_Ag_vcrelax.out'];
  const got = [];
  for (const f of outs) {
    const t = await text(fixture('qe-output/real', f)), all = [...t.matchAll(/the Fermi energy is\s+(-?\d+\.\d+)/g)];
    got.push({ f, r: readQeFermi(t), want: Number(all.at(-1)[1]) });
  }
  check('Ease of use', 'E_F read from 3 real pw.x outputs = the last "the Fermi energy is" value in each', got.every(g => g.r?.fermi === g.want), got.map(g => `${g.f} ${g.r?.fermi} (${g.r?.kind})`).join('; '));
  check('Ease of use', 'of an scf and a relax output dropped together, the scf E_F is used (closest to what projwfc read)', pickFermi(got.map(g => g.r)).kind === 'scf');
  const st = readPdosStructure('2NCB_Ag_vcrelax.in', await text(path.join(project, 'public/examples/2NCB_Ag_vcrelax.in')));
  const all = st.atoms.map((a, i) => i + 1), metal = [...new Set(st.atoms.map(a => a.el))].find(el => ['Ag', 'Fe', 'Co', 'Ni', 'Cu', 'Pt'].includes(el));
  const R = 2.6, r = metalShell(st, metal, all, R, (c, rad) => atomsWithin(st, c, rad, { includeCentres: false }));
  const brute = all.filter(n => st.atoms[n - 1].el !== metal && r.centres.some(c => periodicDistance(st.mat, st.atoms[c - 1].frac, st.atoms[n - 1].frac, R) <= R + 1e-9));
  check('Ease of use', `"${metal} + neighbours" on the real 2NCB-Ag cell: shell = brute-force periodic distances ≤ ${R} Å`, r.centres.length > 0 && JSON.stringify(r.shell) === JSON.stringify(brute), `${r.centres.length} ${metal}, ${r.shell.length} neighbours (${r.elements.join(', ')})`);
  const set = makeGroupSet('test', [{ name: metal, atoms: r.centres, colour: '#e69f00' }, { name: 'shell', atoms: r.shell, colour: '#56b4e9' }], st);
  const other = { ...st, atoms: st.atoms.map((a, i) => (i === r.centres[0] - 1 ? { ...a, el: 'Zn' } : a)) };
  check('Ease of use', 'group library: a saved set fits its own structure and is refused when a grouped atom is another element', checkGroupSet(set, st).exact && !checkGroupSet(set, other).ok);
}
const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'PDOS Analyzer — structure files, picking, neighbours, symmetry, band analysis and exports',
  scopeNote: 'Library behind the PDOS Analyzer\'s structure view (src/lib/pdosStructure.js) and the DOS Plotter\'s reading of the exports. Clicking atoms in the browser is checked by hand / Playwright, not here.',
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  reference: ref.generator,
  summary: {
    rules: rules.length, passed, failed: rules.length - passed,
    neighbourCells: ref.neighbours.length, neighbourQueries, neighbourPairs, symmetryCells: ref.symmetry.length,
    momentCases: ref.moments.reduce((n, c) => n + c.windows.length, 0), doscarIons: ref.doscar.ions,
    maximumDistanceError: maxDistanceError, maximumMomentError: maxMomentError, maximumPositionError: maxPositionError,
  },
  rules, cases,
};
await mkdir(path.join(root, 'results'), { recursive: true });
await writeFile(path.join(root, 'results/latest-pdos-visual.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`PDOS visual-selection benchmark: ${passed}/${rules.length} rules passed (${neighbourQueries} neighbour queries vs ASE, ${ref.symmetry.length} cells vs spglib, ${report.summary.momentCases} + ${ref.doscar.ions * 3} band-moment cases vs NumPy; largest errors ${maxDistanceError.toExponential(2)} Å, ${maxMomentError.toExponential(2)}).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
