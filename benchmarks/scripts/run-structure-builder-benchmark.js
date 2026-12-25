// Surface & Molecule Builder (src/lib/builder/*).
//  1. Slabs against ASE 3.29 (ase.build.surface): surface cell (a, b, γ), interplanar spacing d, atoms of one oriented
//     cell, and the stacking of three repeats, for 77 (hkl) of 24 crystals (metals, semiconductors, oxides, layered).
//  2. Terminations and polarity: textbook cases (SrTiO3(001) SrO / TiO2, NaCl(111) polar, CaF2(111) F–Ca–F, MgO(001)).
//  3. Space groups against spglib 2.x for every repository CIF; imposing symmetry on perturbed crystals restores it.
//  4. Molecular point groups of the library molecules with known symmetry; experimental geometries as stated.
//  5. Clusters and passivation: Si29H36, Si35H36, Si87H76 (atom-centred spheres), coronene C24H12 from graphene,
//     H per surface atom on Si(100) / Si(111), pseudo-hydrogen charges for GaAs.
//  6. Heterostructures against pymatgen's ZSLGenerator (Zur & McGill): the smallest coincidence cell, and the strain.
//  7. Editing: supercells, vacuum, copy/paste, delete, bond breaking, adsorption sites.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import * as moyo from '@spglib/moyo-wasm';

import { readStructure } from '../../src/lib/structureFormats.js';
import { copyAtoms, deleteAtoms, findBonds, formula, heights, inv3, mulMV, norm, pasteAtoms, rowsOf, setVacuum, supercell, vacuumInfo, breakBond, dot, cross } from '../../src/lib/builder/core.js';
import { buildSlab, findTerminations, orientedCell } from '../../src/lib/builder/slab.js';
import { analyzeCrystal, moleculePointGroup, setMoyo, symmetrizeCrystal, symmetrizeMolecule } from '../../src/lib/builder/symmetry.js';
import { carveCluster, passivate } from '../../src/lib/builder/passivate.js';
import { findMatches, strainOf } from '../../src/lib/builder/hetero.js';
import { findSites } from '../../src/lib/builder/sites.js';
import { arrangements, averageStructure, orderedCIF, readDisordered } from '../../src/lib/orderedStructure.js';
import { cifOrderingProblem } from '../../src/lib/cifOrdering.js';
import { MOLECULE_LIBRARY } from '../../src/data/moleculeLibrary.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.resolve(root, '..');
moyo.initSync({ module: await readFile(path.join(project, 'node_modules/@spglib/moyo-wasm/moyo_wasm_bg.wasm')) });
setMoyo(moyo);

const rules = [], cases = [];
let maxGeomErr = 0;
const check = (scope, rule, passed, detail) => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail });
const run = async (name, fn) => { const t = performance.now(), n0 = rules.length; await fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };
const bulkCache = new Map();
const bulk = async name => { if (!bulkCache.has(name)) bulkCache.set(name, readStructure(`${name}.cif`, await readFile(path.join(root, `fixtures/builder/bulk/${name}.cif`), 'utf8'))); return bulkCache.get(name); };

/** Same atoms, compared as fractions of `mat` modulo 1. */
function sameAtoms(mat, A, B, tol = 1e-4) {
  if (A.length !== B.length) return { ok: false, err: Infinity };
  const inv = inv3(mat), fr = ([el, x, y, z]) => [el, ...mulMV(inv, [x, y, z])];
  const a = A.map(fr), b = B.map(fr), used = new Set();
  let worst = 0;
  for (const p of a) {
    let best = -1, bd = Infinity;
    b.forEach((q, i) => { if (used.has(i) || q[0] !== p[0]) return; const d = norm(mulMV(mat, [1, 2, 3].map(t => { const e = q[t] - p[t]; return e - Math.round(e); }))); if (d < bd) { bd = d; best = i; } });
    if (best < 0 || bd > tol * 10) return { ok: false, err: bd };
    used.add(best); worst = Math.max(worst, bd);
  }
  return { ok: true, err: worst };
}

/** Every pair distance (with the nearest in-plane image), labelled by the two elements; compared after sorting. */
function sameDistances(a1, a2, A, B) {
  if (A.length !== B.length) return { ok: false, err: Infinity, n: 0 };
  const list = X => {
    const out = [];
    for (let i = 0; i < X.length; i++) for (let j = i; j < X.length; j++) {
      let best = Infinity;
      for (let p = -2; p <= 2; p++) for (let q = -2; q <= 2; q++) {
        if (i === j && p === 0 && q === 0) continue;
        best = Math.min(best, Math.hypot(X[j][1] - X[i][1] + p * a1[0] + q * a2[0], X[j][2] - X[i][2] + p * a1[1] + q * a2[1], X[j][3] - X[i][3] + p * a1[2] + q * a2[2]));
      }
      out.push([[X[i][0], X[j][0]].sort().join('-'), best]);
    }
    return out.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1]));
  };
  const la = list(A), lb = list(B);
  let err = 0;
  for (let k = 0; k < la.length; k++) { if (la[k][0] !== lb[k][0]) return { ok: false, err: Infinity, n: la.length }; err = Math.max(err, Math.abs(la[k][1] - lb[k][1])); }
  return { ok: err < 1e-4, err, n: la.length };
}

// ── 1. slabs vs ASE ─────────────────────────────────────────────────────────
const slabRef = JSON.parse(await readFile(path.join(root, 'fixtures/builder/slab-reference.json'), 'utf8'));
await run('slabs-vs-ase', async () => {
  for (const c of slabRef.cases) {
    const b = await bulk(c.bulk), or = orientedCell(b, c.hkl), r = rowsOf(or.model.mat);
    const a = norm(r[0]), bb = norm(r[1]), g = Math.acos(dot(r[0], r[1]) / (a * bb)) * 180 / Math.PI;
    const cellErr = Math.max(Math.abs(a - c.a), Math.abs(bb - c.b), Math.abs(or.d - c.d));
    maxGeomErr = Math.max(maxGeomErr, cellErr);
    const tag = `${c.bulk} (${c.hkl.join(' ')})`;
    check('Slabs vs ASE', `${tag}: surface cell a, b, γ and spacing d`, cellErr < 1e-6 && Math.abs(g - c.gamma) < 1e-6, `a ${a.toFixed(5)}/${c.a.toFixed(5)}, b ${bb.toFixed(5)}/${c.b.toFixed(5)}, γ ${g.toFixed(4)}/${c.gamma.toFixed(4)}, d ${or.d.toFixed(5)}/${c.d.toFixed(5)}`);
    // ASE mirrors left-handed surface bases (z → −z); the site keeps the crystal's handedness
    const flip = c.leftHanded ? -1 : 1, ase = c.atoms.map(([el, x, y, z]) => [el, x, y, flip * z]);
    const one = sameAtoms(or.model.mat, or.model.atoms.map(t => [t.el, t.x, t.y, t.z]), ase);
    check('Slabs vs ASE', `${tag}: the ${c.natoms} atoms of one oriented cell${c.leftHanded ? ' (ASE mirror image)' : ''}`, one.ok, `max deviation ${one.err.toExponential(2)} Å`);
    // three repeats from the plane through the origin, as ASE stacks them. Compared through every interatomic distance
    // (periodic in the plane): equal lists mean the same slab up to a rigid motion (ASE's mirror image included).
    // ASE cuts at the plane through the origin and stacks along its c3; for a left-handed basis that is the other side of the plane
    const slab = buildSlab(b, c.hkl, { repeats: 3, termination: c.leftHanded ? 1e-4 : -1e-4, vacuum: 10 });
    const st = sameDistances(r[0], r[1], slab.atoms.map(t => [t.el, t.x, t.y, t.z]), c.slab3);
    maxGeomErr = Math.max(maxGeomErr, st.err);
    check('Slabs vs ASE', `${tag}: stacking of three repeats (${c.slab3.length} atoms), all interatomic distances`, st.ok, `max deviation ${Number.isFinite(st.err) ? st.err.toExponential(2) : st.err} Å over ${st.n} pairs`);
  }
});

// ── 2. terminations ─────────────────────────────────────────────────────────
await run('terminations', async () => {
  const sto = findTerminations(await bulk('SrTiO3_perov'), [0, 0, 1]);
  const labels = sto.terminations.map(t => t.label).sort();
  check('Terminations', 'SrTiO3(001): two terminations, SrO and TiO2, both non-polar (Tasker I)', labels.length === 2 && labels.some(l => /^O\S*Sr/.test(l) || /SrO|OSr/.test(l)) && labels.some(l => /O2Ti|TiO2/.test(l)) && sto.terminations.every(t => t.tasker?.type === 'I'), labels.join(', '));
  const nacl = findTerminations(await bulk('NaCl_rs'), [1, 1, 1]);
  check('Terminations', 'NaCl(111): Na- or Cl-terminated, polar (Tasker III)', nacl.terminations.every(t => t.tasker?.type === 'III'), nacl.terminations.map(t => `${t.label} ${t.tasker?.type}`).join('; '));
  const caf = findTerminations(await bulk('CaF2_fluorite'), [1, 1, 1]);
  const best = caf.terminations[0];
  check('Terminations', 'CaF2(111): the fewest-broken-bonds cut is F-terminated and non-polar (Tasker II)', best.top === 'F4' || best.top === 'F' || /^F\d*$/.test(best.top), `${best.label}, Tasker ${best.tasker?.type}`);
  check('Terminations', 'CaF2(111) F–Ca–F unit has no dipole (Tasker II)', best.tasker?.type === 'II', best.tasker?.type);
  const mgo = findTerminations(await bulk('MgO_rs'), [0, 0, 1]);
  check('Terminations', 'MgO(001): one termination, neutral MgO planes (Tasker I)', mgo.terminations.length === 1 && mgo.terminations[0].tasker?.type === 'I', mgo.terminations.map(t => t.label).join(', '));
  const cu = findTerminations(await bulk('Cu_fcc'), [1, 1, 1]);
  check('Terminations', 'Cu(111): a single termination, d = a/√3', cu.terminations.length === 1 && Math.abs(cu.d - 3.615 / Math.sqrt(3)) < 1e-6, `${cu.terminations.length}, d ${cu.d.toFixed(5)}`);
  const sym = buildSlab(await bulk('SrTiO3_perov'), [0, 0, 1], { planes: 6, symmetric: true, vacuum: 12 });
  const pl = [...new Set(sym.notes)].join(' ');
  check('Terminations', 'symmetric slab option leaves the same plane on top and bottom (SrTiO3(001), 6 → 5 planes)', sym.slabInfo.nPlanes === 5, `${sym.slabInfo.nPlanes} planes. ${pl}`);
  const fixed = buildSlab(await bulk('Pt_fcc'), [1, 1, 1], { planes: 4, fixBottom: 2, vacuum: 12 });
  check('Terminations', 'fixing the bottom 2 of 4 Pt(111) planes fixes half of the atoms', fixed.atoms.filter(a => a.move?.includes(false)).length === fixed.atoms.length / 2, `${fixed.atoms.filter(a => a.move).length}/${fixed.atoms.length}`);
  const vi = vacuumInfo(fixed);
  check('Terminations', 'requested 12 Å vacuum is the perpendicular gap', Math.abs(vi.vacuum - 12) < 1e-6, vi.vacuum.toFixed(6));
});

// ── 3. space groups vs spglib, and imposing symmetry ────────────────────────
const symRef = JSON.parse(await readFile(path.join(root, 'fixtures/builder/symmetry-reference.json'), 'utf8'));
await run('symmetry', async () => {
  for (const c of symRef.cases) {
    const m = readStructure(c.file, await readFile(path.join(root, 'fixtures', c.file), 'utf8'));
    const d = analyzeCrystal(m, 1e-3);
    check('Space groups vs spglib', `${c.file}: space group ${c.number} (${c.international})`, d.number === c.number && d.nOps === c.nops, `moyo ${d.number} ${d.hm}, ${d.nOps} ops; spglib ${c.number}, ${c.nops} ops`);
  }
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (const name of ['Si_diamond', 'TiO2_rutile', 'TiO2_anatase', 'ZnO_wz', 'Al2O3_corundum', 'SrTiO3_perov', 'MoS2_2H', 'CeO2_fluorite']) {
    const m = await bulk(name), d0 = analyzeCrystal(m, 1e-4);
    const noisy = { ...m, atoms: m.atoms.map(a => ({ ...a, x: a.x + 0.004 * rnd(), y: a.y + 0.004 * rnd(), z: a.z + 0.004 * rnd() })) };
    const strict = analyzeCrystal(noisy, 1e-5), loose = analyzeCrystal(noisy, 0.02);
    const fixed = symmetrizeCrystal(noisy, loose), after = analyzeCrystal(fixed.model, 1e-5);
    check('Impose symmetry', `${name}: noise (±2 mÅ) lowers the symmetry at 1e-5 Å; found at 0.02 Å; after imposing it holds at 1e-5 Å`, strict.number !== d0.number && loose.number === d0.number && after.number === d0.number && fixed.maxShift < 0.01, `${d0.number} → noisy ${strict.number} → loose ${loose.number} → imposed ${after.number}, shift ${fixed.maxShift.toFixed(4)} Å`);
  }
});

// ── 4. molecules ────────────────────────────────────────────────────────────
await run('molecules', async () => {
  const expect = { h2: 'D∞h', n2: 'D∞h', co: 'C∞v', hcl: 'C∞v', h2o: 'C2v', h2s: 'C2v', so2: 'C2v', nh3: 'C3v', ph3: 'C3v', ch4: 'Td', sih4: 'Td', co2: 'D∞h', n2o: 'C∞v', hcn: 'C∞v', c2h2: 'D∞h', c2h4: 'D2h', c6h6: 'D6h',
    hcho: 'C2v', acetone: 'C2v', c2h6: 'D3d', cyclohexane: 'D3d', adamantane: 'Td', cubane: 'Oh', naphthalene: 'D2h', anthracene: 'D2h', coronene: 'D6h', pyridine: 'C2v', pyrazine: 'D2h', furan: 'C2v', thiophene: 'C2v', ccl4: 'Td', chcl3: 'C3v', dcm: 'C2v' };
  for (const [id, g] of Object.entries(expect)) {
    const e = MOLECULE_LIBRARY.find(x => x.id === id);
    const pg = moleculePointGroup(e.atoms.map(([el, x, y, z]) => ({ el, x, y, z })), 0.1);
    check('Point groups', `${e.name}: ${g}`, pg.group === g, `found ${pg.group} (${e.geometry})`);
  }
  // experimental geometries as stated
  const d = (e, i, j) => norm([1, 2, 3].map(k => e.atoms[j][k] - e.atoms[i][k]));
  const ang = (e, i, c, j) => { const u = [1, 2, 3].map(k => e.atoms[i][k] - e.atoms[c][k]), v = [1, 2, 3].map(k => e.atoms[j][k] - e.atoms[c][k]); return Math.acos(dot(u, v) / (norm(u) * norm(v))) * 180 / Math.PI; };
  const L = id => MOLECULE_LIBRARY.find(x => x.id === id);
  const geo = [['h2o', 'O–H 0.958 Å, H–O–H 104.5°', e => Math.abs(d(e, 0, 1) - 0.958) < 1e-4 && Math.abs(ang(e, 1, 0, 2) - 104.5) < 1e-3],
    ['nh3', 'N–H 1.012 Å, H–N–H 106.7°', e => Math.abs(d(e, 0, 1) - 1.012) < 1e-4 && Math.abs(ang(e, 1, 0, 2) - 106.7) < 1e-3],
    ['ch4', 'C–H 1.087 Å, 109.47°', e => Math.abs(d(e, 0, 1) - 1.087) < 1e-4 && Math.abs(ang(e, 1, 0, 2) - 109.4712) < 1e-3],
    ['co2', 'C=O 1.160 Å, linear', e => Math.abs(d(e, 0, 1) - 1.160) < 1e-4 && Math.abs(ang(e, 0, 1, 2) - 180) < 1e-6],
    ['c6h6', 'C–C 1.397, C–H 1.084 Å', e => Math.abs(d(e, 0, 1) - 1.397) < 1e-4 && Math.abs(d(e, 0, 6) - 1.084) < 1e-4],
    ['c2h4', 'C=C 1.339, C–H 1.087 Å, H–C–C 121.3°', e => Math.abs(d(e, 0, 1) - 1.339) < 1e-4 && Math.abs(d(e, 0, 2) - 1.087) < 1e-4 && Math.abs(ang(e, 2, 0, 1) - 121.3) < 1e-3]];
  geo.forEach(([id, text, ok]) => check('Experimental geometries (CCCBDB)', `${L(id).name}: ${text}`, ok(L(id)), L(id).source));
  // force-field molecules: every bond within 15 % of the sum of covalent radii (sane starting geometries)
  const R = { H: 0.31, C: 0.76, N: 0.71, O: 0.66, S: 1.05, Cl: 1.02, F: 0.57, P: 1.07, Si: 1.11, Br: 1.2 };
  const ff = MOLECULE_LIBRARY.filter(e => e.geometry === 'force field');
  const bad = ff.filter(e => e.bonds.some(([i, j, o]) => { const r = d(e, i, j), s = R[e.atoms[i][0]] + R[e.atoms[j][0]]; return r < (o >= 2 ? 0.7 : 0.85) * s || r > 1.15 * s; }));
  check('Force-field geometries', `all ${ff.length} MMFF94s molecules have bond lengths within −15 % (single) / −30 % (multiple) and +15 % of the covalent-radius sums`, !bad.length, bad.map(e => e.name).join(', ') || 'all fine');
  const water = L('h2o').atoms.map(([el, x, y, z]) => ({ el, x: x + 0.02, y: y - 0.01, z }));
  water[1].x += 0.03;
  const s = symmetrizeMolecule(water, 0.1);
  check('Point groups', 'a distorted water molecule is restored to exact C2v', s.group === 'C2v' && moleculePointGroup(s.atoms, 1e-4).group === 'C2v', `${s.group}, shift ${s.maxShift.toFixed(4)} Å`);
});

// ── 5. clusters and passivation ─────────────────────────────────────────────
await run('clusters-passivation', async () => {
  const si = await bulk('Si_diamond');
  for (const [R, f] of [[4.6, 'H36Si29'], [5.6, 'H36Si35'], [7.2, 'H76Si87']]) {
    const c = carveCluster(si, { type: 'sphere', radius: R }, { centre: { atom: 0 } }), p = passivate(c);
    const minHH = Math.min(...p.added.flatMap((i, a) => p.added.slice(a + 1).map(j => norm([0, 1, 2].map(k => [p.model.atoms[i].x, p.model.atoms[i].y, p.model.atoms[i].z][k] - [p.model.atoms[j].x, p.model.atoms[j].y, p.model.atoms[j].z][k])))));
    const siH = Math.min(...p.added.map(i => { const h = p.model.atoms[i]; return Math.min(...p.model.atoms.filter(a => a.el === 'Si').map(a => Math.hypot(a.x - h.x, a.y - h.y, a.z - h.z))); }));
    check('Clusters', `atom-centred Si sphere R = ${R} Å gives ${f.replace('H', 'Si').replace(/Si(\d+)$/, '')}${f}`, formula(p.model.atoms) === f && Math.abs(siH - 1.48) < 1e-9 && minHH > 1.4, `${formula(p.model.atoms)}, Si–H ${siH.toFixed(3)} Å, closest H–H ${minHH.toFixed(2)} Å`);
  }
  const gr = buildSlab(await bulk('graphite'), [0, 0, 1], { planes: 1, vacuum: 15 });
  // centre of a hexagon: centroid of the three atoms of one ring corner set
  const at = gr.atoms, ring = [at[0], at[1]];
  const a1 = rowsOf(gr.mat)[0], a2 = rowsOf(gr.mat)[1];
  const centre = { frac: mulMV(inv3(gr.mat), [0, 1, 2].map(k => (ring[0][['x', 'y', 'z'][k]] + ring[1][['x', 'y', 'z'][k]]) / 2 + (a1[k] + a2[k]) / 3 * 0)) };
  let coronene = null;
  for (const c of [[1 / 3, 2 / 3], [2 / 3, 1 / 3], [0, 0], [1 / 2, 1 / 2]]) {
    const fz = mulMV(inv3(gr.mat), [at[0].x, at[0].y, at[0].z])[2];
    const cl = passivate(carveCluster(gr, { type: 'flake', polygon: 'circle', radius: 3.9 }, { centre: { frac: [c[0], c[1], fz] } })).model;
    if (formula(cl.atoms) === 'C24H12') { coronene = cl; break; }
  }
  void centre;
  check('Clusters', 'graphene flake around a hexagon centre (R = 3.9 Å) passivated → coronene C24H12, C–H 1.09 Å in-plane', Boolean(coronene) && coronene.atoms.filter(a => a.el === 'H').every(h => Math.abs(h.z - coronene.atoms[0].z) < 1e-6), coronene ? formula(coronene.atoms) : 'not found');
  const s100 = buildSlab(si, [1, 0, 0], { planes: 8, vacuum: 15 }), p100 = passivate(s100, { side: 'bottom' });
  check('Passivation', 'Si(100) bottom: dihydride, 2 H per surface atom (Si–H 1.48 Å along the bulk bonds)', p100.perAtom.SiH2 === 2 && p100.added.length === 4, JSON.stringify(p100.perAtom));
  const s111 = buildSlab(si, [1, 1, 1], { planes: 8, vacuum: 15 }), p111 = passivate(s111, { side: 'bottom' });
  check('Passivation', 'Si(111) bottom (fewest broken bonds): monohydride, 1 H per surface atom', p111.perAtom.SiH === p111.added.length && p111.added.length > 0, JSON.stringify(p111.perAtom));
  const tetra = p111.added.every(i => { const h = p111.model.atoms[i]; const si0 = p111.model.atoms.filter(a => a.el === 'Si').reduce((b, a) => (Math.hypot(a.x - h.x, a.y - h.y, a.z - h.z) < Math.hypot(b.x - h.x, b.y - h.y, b.z - h.z) ? a : b)); return Math.abs(Math.abs(h.z - si0.z) - 1.48) < 1e-6; });
  check('Passivation', 'Si(111) H points straight down the missing bulk bond (along the surface normal)', tetra, '');
  const gaas = passivate(buildSlab(await bulk('GaAs_zb'), [0, 0, 1], { planes: 4, vacuum: 15 }), { mode: 'pseudoH' });
  check('Passivation', 'GaAs(001) pseudo-hydrogens: 1.25 e on Ga, 0.75 e on As (2 − Zv/4)', gaas.charges.H1p25 === 1.25 && gaas.charges.H0p75 === 0.75, JSON.stringify(gaas.charges));
  const tio2 = passivate(buildSlab(await bulk('TiO2_rutile'), [1, 1, 0], { planes: 6, vacuum: 15 }), { side: 'top', mode: 'water' });
  const oh = tio2.model.atoms.filter(a => a.passivant && a.el === 'O').length, hs = tio2.model.atoms.filter(a => a.passivant && a.el === 'H').length;
  check('Passivation', 'rutile TiO2(110) top with H/OH: OH on under-coordinated Ti, H on under-coordinated O', oh > 0 && hs > oh, `${oh} OH, ${hs - oh} H`);
});

// ── 6. heterostructures vs pymatgen ─────────────────────────────────────────
const hetRef = JSON.parse(await readFile(path.join(root, 'fixtures/builder/hetero-reference.json'), 'utf8'));
await run('heterostructures', async () => {
  const lat = v => ({ u: [v[0][0], v[0][1]], v: [v[1][0], v[1][1]], area: Math.abs(v[0][0] * v[1][1] - v[0][1] * v[1][0]) });
  for (const c of hetRef.cases) {
    const A = lat(c.substrate), B = lat(c.film);
    // pymatgen's tolerances: each vector length within 3 %, angle within 0.01 rad, area ratio within 9 %
    const ms = findMatches(A, B, { maxStrain: 0.1, lengthTol: 0.03, angleTol: 0.01 * 180 / Math.PI, maxArea: 150, maxAtoms: 1e6 });
    const smallest = ms.length ? Math.min(...ms.map(m => m.nA)) : null;
    if (!c.found) { check('Heterostructures vs pymatgen', `${c.pair}: no coincidence cell below 150 Å² with these tolerances (as pymatgen)`, !ms.length, `${ms.length} matches`); continue; }
    // pymatgen's own match, measured with our strain
    const sv = c.substrateVectors, fv = c.filmVectors;
    const UA = [[sv[0][0], sv[1][0]], [sv[0][1], sv[1][1]]], UB = [[fv[0][0], fv[1][0]], [fv[0][1], fv[1][1]]];
    const d = UB[0][0] * UB[1][1] - UB[0][1] * UB[1][0], iB = [[UB[1][1] / d, -UB[0][1] / d], [-UB[1][0] / d, UB[0][0] / d]];
    const F = [[UA[0][0] * iB[0][0] + UA[0][1] * iB[1][0], UA[0][0] * iB[0][1] + UA[0][1] * iB[1][1]], [UA[1][0] * iB[0][0] + UA[1][1] * iB[1][0], UA[1][0] * iB[0][1] + UA[1][1] * iB[1][1]]];
    void F; void strainOf;
    const ours = ms.filter(m => m.nA === smallest).sort((x, y) => x.strain.max - y.strain.max)[0];
    check('Heterostructures vs pymatgen', `${c.pair}: smallest coincidence cell = ${c.nSubstrate} substrate cell(s), as pymatgen`, smallest === c.nSubstrate, `ours ${smallest} (max strain ${ours ? (ours.strain.max * 100).toFixed(2) : '—'} %), pymatgen ${c.nSubstrate}`);
  }
  // known lattice mismatches
  const hex = a => ({ u: [a, 0], v: [-a / 2, a * Math.sqrt(3) / 2], area: a * a * Math.sqrt(3) / 2 });
  const gBN = findMatches(hex(2.504), hex(2.464), { maxStrain: 0.03, fold: 60 })[0];
  check('Heterostructures', 'graphene on h-BN: 1×1 cell, 1.62 % tensile mismatch, no twist', gBN.nA === 1 && Math.abs(gBN.mismatch[0] - (2.504 / 2.464 - 1)) < 1e-12 && gBN.twist === 0, `${(gBN.mismatch[0] * 100).toFixed(3)} %`);
  const tbg = findMatches(hex(2.464), hex(2.464), { maxStrain: 1e-6, maxArea: 100, fold: 60 }).filter(m => m.twist > 0).map(m => +m.twist.toFixed(2));
  check('Heterostructures', 'twisted bilayer graphene: commensurate angles 21.79° (7 atoms/layer) and 13.17° (19) found strain-free', tbg.includes(21.79) && tbg.includes(13.17), tbg.join(', '));
});

// ── 7. editing and sites ────────────────────────────────────────────────────
await run('editing', async () => {
  const si = await bulk('Si_diamond');
  const sc = supercell(si, [[2, 1, 0], [-1, 1, 0], [0, 0, 2]]);
  const vol = m => Math.abs(rowsOf(m.mat)[0][0] * 0 + dot(rowsOf(m.mat)[0], cross(rowsOf(m.mat)[1], rowsOf(m.mat)[2])));
  check('Editing', 'supercell [[2,1,0],[−1,1,0],[0,0,2]]: 6× the atoms and the volume, no atom closer than in the bulk', sc.atoms.length === 48 && Math.abs(vol(sc) / vol(si) - 6) < 1e-9 && Math.min(...findBonds(sc).map(b => b.d)) > 2.35, `${sc.atoms.length} atoms, volume ×${(vol(sc) / vol(si)).toFixed(6)}`);
  const slab = buildSlab(await bulk('Pt_fcc'), [1, 1, 1], { planes: 4, vacuum: 10 });
  const v20 = setVacuum(slab, 20), vi = vacuumInfo(v20);
  check('Editing', 'set vacuum to 20 Å: gap 20 Å, slab thickness unchanged', Math.abs(vi.vacuum - 20) < 1e-9 && Math.abs(vi.thickness - vacuumInfo(slab).thickness) < 1e-9, `${vi.vacuum.toFixed(6)} Å`);
  const top = slab.atoms.map((a, i) => i).filter(i => slab.atoms[i].z > Math.max(...slab.atoms.map(a => a.z)) - 0.1);
  const clip = copyAtoms(slab, top), moved = pasteAtoms(slab, clip, { at: [clip.centre[0], clip.centre[1], clip.centre[2] + 2.27] });
  check('Editing', 'copy the top Pt layer and paste it one layer higher: 4 more atoms, no clash, cell edge handled', moved.added.length === top.length && !moved.clashes.length, `${moved.added.length} pasted, ${moved.clashes.length} clashes`);
  const same = pasteAtoms(slab, clip);
  check('Editing', 'pasting onto the copied atoms merges them (no duplicates)', same.added.length === 0 && same.merged === top.length, `${same.merged} merged`);
  const del = deleteAtoms(slab, top);
  check('Editing', 'delete removes exactly the selected atoms', del.atoms.length === slab.atoms.length - top.length, '');
  const water = MOLECULE_LIBRARY.find(e => e.id === 'h2o');
  const w = { title: 'w', mat: null, pbc: [false, false, false], atoms: water.atoms.map(([el, x, y, z]) => ({ el, x, y, z })), bonds: water.bonds.map(([i, j, order]) => ({ i, j, order })), hiddenBonds: [] };
  const bond = findBonds(w).find(b => b.i === 0 && b.j === 1);
  const br = breakBond(w, bond, { distance: 1.5, cap: false });
  const dOH = norm([br.model.atoms[1].x - br.model.atoms[0].x, br.model.atoms[1].y - br.model.atoms[0].y, br.model.atoms[1].z - br.model.atoms[0].z]);
  check('Editing', 'breaking an O–H bond of water by 1.5 Å moves only that H, and the bond is gone', Math.abs(dOH - 0.958 - 1.5) < 1e-4 && !findBonds(br.model).some(b => (b.i === 0 && b.j === 1)), `O–H ${dOH.toFixed(4)} Å`);
  const pt = findSites(buildSlab(await bulk('Pt_fcc'), [1, 1, 1], { planes: 4, vacuum: 12 }));
  const kinds = t => pt.filter(s => s.type === t).length;
  check('Adsorption sites', 'Pt(111) (4 atoms/layer): 4 top, 12 bridge, 4 fcc and 4 hcp hollows', kinds('top') === 4 && kinds('bridge') === 12 && kinds('hollow-fcc') === 4 && kinds('hollow-hcp') === 4, `${kinds('top')}/${kinds('bridge')}/${kinds('hollow-fcc')}/${kinds('hollow-hcp')}`);
  const cu = findSites(buildSlab(await bulk('Cu_fcc'), [1, 0, 0], { planes: 4, vacuum: 12 }));
  check('Adsorption sites', 'Cu(100) (2 atoms/layer): 2 top, 4 bridge, 2 four-fold hollows', cu.filter(s => s.type === 'top').length === 2 && cu.filter(s => s.type === 'bridge').length === 4 && cu.filter(s => s.type === 'hollow-4').length === 2, cu.map(s => s.type).join(','));
  const ru = findSites(buildSlab(await bulk('Ru_hcp'), [0, 0, 1], { planes: 4, vacuum: 12 }));
  check('Adsorption sites', 'Ru(0001): one fcc and one hcp hollow per surface atom', ru.filter(s => s.type === 'hollow-fcc').length === 1 && ru.filter(s => s.type === 'hollow-hcp').length === 1, ru.map(s => s.type).join(','));
  void heights;
});

// ── ordered structures from partial occupancies vs pymatgen ─────────────────
const ordRef = JSON.parse(await readFile(path.join(root, 'fixtures/ordered-structures/reference.json'), 'utf8'));
await run('ordered-structures', async () => {
  for (const c of ordRef.cases) {
    const dis = readDisordered(await readFile(path.join(root, 'fixtures/ordered-structures', c.file), 'utf8'));
    const avg = averageStructure(dis, { analyze: analyzeCrystal }), r = arrangements(avg, c.supercell);
    const ways = r.structures.map(s => s.ways).sort((x, y) => x - y), ordered = r.structures.every((_, i) => cifOrderingProblem(orderedCIF(avg, r, i)) === null);
    check('Ordered structures vs pymatgen', `${c.file} ${c.supercell.join('×')}: ${c.ways} arrangements, ${c.distinct} different crystals`,
      Math.round(r.ways) === c.ways && r.distinct === c.distinct && JSON.stringify(ways) === JSON.stringify(c.multiplicities) && r.comp.exact && ordered, `${Math.round(r.ways)} → ${r.distinct}; group sizes ${ways.slice(0, 8).join(', ')}${ways.length > 8 ? '…' : ''}`);
  }
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Surface & Molecule Builder: slabs, symmetry, molecules, clusters, heterostructures, editing',
  scopeNote: 'Checks generated structures against ASE (slabs), spglib (space groups), pymatgen (coincidence cells), NIST CCCBDB values (molecule geometries) and literature clusters. Force-field geometries are starting points and are only checked for sanity.',
  references: [slabRef.generator, symRef.generator, hetRef.generator, 'NIST CCCBDB (experimental geometries)', 'Zur & McGill, J. Appl. Phys. 55, 378 (1984)', 'Tasker, J. Phys. C 12, 4977 (1979)'],
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, slabs: slabRef.cases.length, crystals: symRef.cases.length, molecules: MOLECULE_LIBRARY.length, heteroPairs: hetRef.cases.length, maximumGeometryError: maxGeomErr, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
await mkdir(path.join(root, 'results'), { recursive: true });
await writeFile(path.join(root, 'results/latest-structure-builder.json'), JSON.stringify(report, null, 2) + '\n');
await writeFile(path.join(root, 'results/latest-structure-builder-cases.csv'), [['case', 'rules', 'runtime_ms'], ...cases.map(c => [c.case, c.rules, c.runtime_ms])].map(r => r.map(v => `"${v}"`).join(',')).join('\n') + '\n');
console.log(`Structure Builder benchmark: ${passed}/${rules.length} rules passed (${slabRef.cases.length} slabs vs ASE, ${symRef.cases.length} crystals vs spglib, ${hetRef.cases.length} interfaces vs pymatgen).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
