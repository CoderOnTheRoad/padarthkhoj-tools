// Builds src/data/moleculeLibrary.js — the molecule templates of the Structure Builder.
//
//   node scripts/build-molecule-library.mjs
//
// Small molecules: experimental gas-phase geometries (NIST CCCBDB, Computational Chemistry Comparison and Benchmark
// DataBase, NIST Standard Reference Database 101, "Experimental geometry" values). They are written here from bond
// lengths and angles, so the numbers can be checked against cccbdb.nist.gov.
// Larger molecules: 3D from their SMILES with OpenChemLib (conformer + MMFF94s minimisation, fixed seed), i.e. force-field
// starting geometries. Each entry says which kind it is.

import fs from 'node:fs';
import OCL from 'openchemlib';
import { setOCL, moleculeFromSmiles } from '../src/lib/builder/chem.js';

OCL.Resources.registerFromNodejs();
setOCL(OCL);
const r = Math.PI / 180;

// ── experimental geometries (CCCBDB). Each: atoms from internal coordinates, bonds with orders ─────────────────────
const diatomic = (a, b, d, order) => ({ atoms: [[a, 0, 0, 0], [b, 0, 0, d]], bonds: [[0, 1, order]], params: `r = ${d} Å` });
const bent = (c, x, d, ang, order = 1) => ({ atoms: [[c, 0, 0, 0], [x, d * Math.sin(ang * r / 2), 0, d * Math.cos(ang * r / 2)], [x, -d * Math.sin(ang * r / 2), 0, d * Math.cos(ang * r / 2)]], bonds: [[0, 1, order], [0, 2, order]], params: `r = ${d} Å, angle ${ang}°` });
const linear3 = (a, b, c, d1, d2, o1, o2) => ({ atoms: [[a, 0, 0, -d1], [b, 0, 0, 0], [c, 0, 0, d2]], bonds: [[0, 1, o1], [1, 2, o2]], params: `${a}–${b} ${d1} Å, ${b}–${c} ${d2} Å` });
function pyramidal(c, x, d, ang) {   // C3v XY3 from bond length and Y–X–Y angle
  const cosA = Math.cos(ang * r), sinT = Math.sqrt((2 / 3) * (1 - cosA)), cosT = -Math.sqrt(1 - sinT * sinT);
  const atoms = [[c, 0, 0, 0]];
  for (let k = 0; k < 3; k++) atoms.push([x, d * sinT * Math.cos(2 * Math.PI * k / 3), d * sinT * Math.sin(2 * Math.PI * k / 3), d * cosT]);
  return { atoms, bonds: [[0, 1, 1], [0, 2, 1], [0, 3, 1]], params: `r = ${d} Å, angle ${ang}°` };
}
function tetrahedral(c, x, d) {
  const t = d / Math.sqrt(3);
  return { atoms: [[c, 0, 0, 0], [x, t, t, t], [x, t, -t, -t], [x, -t, t, -t], [x, -t, -t, t]], bonds: [1, 2, 3, 4].map(k => [0, k, 1]), params: `r = ${d} Å, tetrahedral` };
}
const acetylene = (cc, ch) => ({ atoms: [['H', 0, 0, -cc / 2 - ch], ['C', 0, 0, -cc / 2], ['C', 0, 0, cc / 2], ['H', 0, 0, cc / 2 + ch]], bonds: [[0, 1, 1], [1, 2, 3], [2, 3, 1]], params: `C≡C ${cc} Å, C–H ${ch} Å` });
function ethylene(cc, ch, hcc) {
  const x = ch * Math.sin((180 - hcc) * r), z = cc / 2 + ch * Math.cos((180 - hcc) * r);
  return { atoms: [['C', 0, 0, -cc / 2], ['C', 0, 0, cc / 2], ['H', x, 0, -z], ['H', -x, 0, -z], ['H', x, 0, z], ['H', -x, 0, z]], bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1], [1, 4, 1], [1, 5, 1]], params: `C=C ${cc} Å, C–H ${ch} Å, H–C–C ${hcc}°` };
}
function benzene(cc, ch) {
  const atoms = [], bonds = [];
  for (let k = 0; k < 6; k++) { const t = k * 60 * r; atoms.push(['C', cc * Math.cos(t), cc * Math.sin(t), 0]); }
  for (let k = 0; k < 6; k++) { const t = k * 60 * r; atoms.push(['H', (cc + ch) * Math.cos(t), (cc + ch) * Math.sin(t), 0]); }
  for (let k = 0; k < 6; k++) { bonds.push([k, (k + 1) % 6, k % 2 ? 1 : 2]); bonds.push([k, k + 6, 1]); }
  return { atoms, bonds, params: `C–C ${cc} Å, C–H ${ch} Å, D6h` };
}

const EXPERIMENTAL = [
  ['h2', 'Hydrogen', 'H2', 'gas', '[H][H]', diatomic('H', 'H', 0.741, 1)],
  ['n2', 'Nitrogen', 'N2', 'gas', 'N#N', diatomic('N', 'N', 1.098, 3)],
  ['o2', 'Oxygen (triplet)', 'O2', 'gas', 'O=O', diatomic('O', 'O', 1.208, 2)],
  ['co', 'Carbon monoxide', 'CO', 'gas', '[C-]#[O+]', diatomic('C', 'O', 1.128, 3)],
  ['no', 'Nitric oxide', 'NO', 'gas', '[N]=O', diatomic('N', 'O', 1.151, 2)],
  ['f2', 'Fluorine', 'F2', 'gas', 'FF', diatomic('F', 'F', 1.412, 1)],
  ['cl2', 'Chlorine', 'Cl2', 'gas', 'ClCl', diatomic('Cl', 'Cl', 1.988, 1)],
  ['hf', 'Hydrogen fluoride', 'HF', 'gas', 'F', diatomic('H', 'F', 0.917, 1)],
  ['hcl', 'Hydrogen chloride', 'HCl', 'gas', 'Cl', diatomic('H', 'Cl', 1.275, 1)],
  ['h2o', 'Water', 'H2O', 'gas', 'O', bent('O', 'H', 0.958, 104.5)],
  ['h2s', 'Hydrogen sulfide', 'H2S', 'gas', 'S', bent('S', 'H', 1.336, 92.1)],
  ['so2', 'Sulfur dioxide', 'SO2', 'gas', 'O=S=O', bent('S', 'O', 1.431, 119.3, 2)],
  ['no2', 'Nitrogen dioxide', 'NO2', 'gas', 'O=[N]=O', bent('N', 'O', 1.193, 134.1, 2)],
  ['o3', 'Ozone', 'O3', 'gas', '[O-][O+]=O', { ...bent('O', 'O', 1.278, 116.8), bonds: [[0, 1, 2], [0, 2, 1]] }],
  ['nh3', 'Ammonia', 'NH3', 'gas', 'N', pyramidal('N', 'H', 1.012, 106.7)],
  ['ph3', 'Phosphine', 'PH3', 'gas', 'P', pyramidal('P', 'H', 1.420, 93.3)],
  ['ch4', 'Methane', 'CH4', 'gas', 'C', tetrahedral('C', 'H', 1.087)],
  ['sih4', 'Silane', 'SiH4', 'gas', '[SiH4]', tetrahedral('Si', 'H', 1.480)],
  ['co2', 'Carbon dioxide', 'CO2', 'gas', 'O=C=O', linear3('O', 'C', 'O', 1.160, 1.160, 2, 2)],
  ['cs2', 'Carbon disulfide', 'CS2', 'gas', 'S=C=S', linear3('S', 'C', 'S', 1.553, 1.553, 2, 2)],
  ['n2o', 'Nitrous oxide', 'N2O', 'gas', '[N-]=[N+]=O', linear3('N', 'N', 'O', 1.128, 1.184, 2, 2)],
  ['hcn', 'Hydrogen cyanide', 'HCN', 'gas', 'C#N', linear3('H', 'C', 'N', 1.065, 1.153, 1, 3)],
  ['c2h2', 'Acetylene', 'C2H2', 'gas', 'C#C', acetylene(1.203, 1.063)],
  ['c2h4', 'Ethylene', 'C2H4', 'gas', 'C=C', ethylene(1.339, 1.087, 121.3)],
  ['c6h6', 'Benzene', 'C6H6', 'aromatic', 'c1ccccc1', benzene(1.397, 1.084)],
];

// ── force-field geometries from SMILES ──────────────────────────────────────────────────────────────────────────────
const FORCE_FIELD = [
  ['h2o2', 'Hydrogen peroxide', 'small', 'OO'], ['n2h4', 'Hydrazine', 'small', 'NN'], ['nh2oh', 'Hydroxylamine', 'small', 'NO'],
  ['hno3', 'Nitric acid', 'small', 'O[N+](=O)[O-]'], ['h2co3', 'Carbonic acid', 'small', 'OC(O)=O'], ['urea', 'Urea', 'small', 'NC(N)=O'],
  ['ch3oh', 'Methanol', 'alcohols', 'CO'], ['c2h5oh', 'Ethanol', 'alcohols', 'CCO'], ['propanol', '1-Propanol', 'alcohols', 'CCCO'], ['ipa', '2-Propanol', 'alcohols', 'CC(C)O'],
  ['eg', 'Ethylene glycol', 'alcohols', 'OCCO'], ['glycerol', 'Glycerol', 'alcohols', 'OCC(O)CO'],
  ['hcho', 'Formaldehyde', 'carbonyls & acids', 'C=O'], ['ch3cho', 'Acetaldehyde', 'carbonyls & acids', 'CC=O'], ['acetone', 'Acetone', 'carbonyls & acids', 'CC(C)=O'],
  ['hcooh', 'Formic acid', 'carbonyls & acids', 'OC=O'], ['ch3cooh', 'Acetic acid', 'carbonyls & acids', 'CC(O)=O'], ['oxalic', 'Oxalic acid', 'carbonyls & acids', 'OC(=O)C(O)=O'],
  ['benzoic', 'Benzoic acid', 'carbonyls & acids', 'OC(=O)c1ccccc1'], ['mehcooh', 'Methyl formate', 'carbonyls & acids', 'COC=O'],
  ['c2h6', 'Ethane', 'hydrocarbons', 'CC'], ['c3h8', 'Propane', 'hydrocarbons', 'CCC'], ['c4h10', 'n-Butane', 'hydrocarbons', 'CCCC'], ['c3h6', 'Propene', 'hydrocarbons', 'CC=C'],
  ['cyclohexane', 'Cyclohexane', 'hydrocarbons', 'C1CCCCC1'], ['adamantane', 'Adamantane', 'hydrocarbons', 'C1C2CC3CC1CC(C2)C3'], ['cubane', 'Cubane', 'hydrocarbons', 'C12C3C4C1C5C2C3C45'],
  ['toluene', 'Toluene', 'aromatic', 'Cc1ccccc1'], ['phenol', 'Phenol', 'aromatic', 'Oc1ccccc1'], ['aniline', 'Aniline', 'aromatic', 'Nc1ccccc1'], ['styrene', 'Styrene', 'aromatic', 'C=Cc1ccccc1'],
  ['nitrobenzene', 'Nitrobenzene', 'aromatic', '[O-][N+](=O)c1ccccc1'], ['naphthalene', 'Naphthalene', 'aromatic', 'c1ccc2ccccc2c1'], ['anthracene', 'Anthracene', 'aromatic', 'c1ccc2cc3ccccc3cc2c1'],
  ['pyrene', 'Pyrene', 'aromatic', 'c1cc2ccc3cccc4ccc(c1)c2c34'], ['coronene', 'Coronene', 'aromatic', 'c1cc2ccc3ccc4ccc5ccc6ccc1c7c2c3c4c5c67'],
  ['thiophenol', 'Thiophenol', 'aromatic', 'Sc1ccccc1'], ['bdt', '1,4-Benzenedithiol', 'aromatic', 'Sc1ccc(S)cc1'],
  ['pyridine', 'Pyridine', 'heterocycles', 'c1ccncc1'], ['pyrazine', 'Pyrazine', 'heterocycles', 'c1cnccn1'], ['pyrrole', 'Pyrrole', 'heterocycles', 'c1cc[nH]c1'], ['furan', 'Furan', 'heterocycles', 'c1ccoc1'],
  ['thiophene', 'Thiophene', 'heterocycles', 'c1ccsc1'], ['imidazole', 'Imidazole', 'heterocycles', 'c1c[nH]cn1'], ['caffeine', 'Caffeine', 'heterocycles', 'Cn1cnc2c1c(=O)n(C)c(=O)n2C'],
  ['ch3nh2', 'Methylamine', 'amines & thiols', 'CN'], ['dma', 'Dimethylamine', 'amines & thiols', 'CNC'], ['ch3sh', 'Methanethiol', 'amines & thiols', 'CS'], ['etsh', 'Ethanethiol', 'amines & thiols', 'CCS'],
  ['glycine', 'Glycine', 'amines & thiols', 'NCC(O)=O'], ['alanine', 'L-Alanine', 'amines & thiols', 'C[C@H](N)C(O)=O'], ['cysteine', 'L-Cysteine', 'amines & thiols', 'N[C@@H](CS)C(O)=O'],
  ['mecn', 'Acetonitrile', 'solvents', 'CC#N'], ['dmso', 'Dimethyl sulfoxide', 'solvents', 'CS(C)=O'], ['dmf', 'N,N-Dimethylformamide', 'solvents', 'CN(C)C=O'], ['thf', 'Tetrahydrofuran', 'solvents', 'C1CCOC1'],
  ['dcm', 'Dichloromethane', 'solvents', 'ClCCl'], ['chcl3', 'Chloroform', 'solvents', 'ClC(Cl)Cl'], ['ccl4', 'Carbon tetrachloride', 'solvents', 'ClC(Cl)(Cl)Cl'], ['etoac', 'Ethyl acetate', 'solvents', 'CCOC(C)=O'],
  ['ec', 'Ethylene carbonate', 'solvents', 'O=C1OCCO1'], ['pc', 'Propylene carbonate', 'solvents', 'CC1COC(=O)O1'], ['dme', '1,2-Dimethoxyethane', 'solvents', 'COCCOC'], ['dioxane', '1,4-Dioxane', 'solvents', 'C1COCCO1'],
  ['bipy', '2,2′-Bipyridine', 'ligands', 'c1ccc(nc1)-c1ccccn1'], ['phen', '1,10-Phenanthroline', 'ligands', 'c1cnc2c(c1)ccc1cccnc12'], ['acac', 'Acetylacetone (enol)', 'ligands', 'CC(O)=CC(C)=O'],
  ['porphine', 'Porphine', 'ligands', 'C1=CC2=CC3=CC=C(N3)C=C4C=CC(=N4)C=C5C=CC(N5)=CC1=N2'], ['bdc', 'Terephthalic acid (MOF linker)', 'ligands', 'OC(=O)c1ccc(cc1)C(O)=O'],
  ['btc', 'Trimesic acid (MOF linker)', 'ligands', 'OC(=O)c1cc(cc(c1)C(O)=O)C(O)=O'], ['imid2', '2-Methylimidazole (ZIF linker)', 'ligands', 'Cc1ncc[nH]1'],
];

const fmt = x => Math.round(x * 1e5) / 1e5;
const entries = [];
for (const [id, name, formula, category, smiles, g] of EXPERIMENTAL) {
  entries.push({ id, name, formula, category, smiles, geometry: 'experimental', source: `NIST CCCBDB experimental geometry: ${g.params}`, atoms: g.atoms.map(([e, x, y, z]) => [e, fmt(x), fmt(y), fmt(z)]), bonds: g.bonds });
}
for (const [id, name, category, smiles] of FORCE_FIELD) {
  try {
    const m = moleculeFromSmiles(smiles, { title: name, seed: 42 });
    const f = {}; m.atoms.forEach(a => { f[a.el] = (f[a.el] || 0) + 1; });
    const formula = Object.keys(f).sort((a, b) => (a === 'C' ? -1 : b === 'C' ? 1 : a === 'H' ? -1 : b === 'H' ? 1 : a.localeCompare(b))).map(e => `${e}${f[e] > 1 ? f[e] : ''}`).join('');
    entries.push({ id, name, formula, category, smiles, geometry: 'force field', source: m.notes[0], atoms: m.atoms.map(a => [a.el, fmt(a.x), fmt(a.y), fmt(a.z)]), bonds: m.bonds.map(b => [b.i, b.j, b.order]) });
  } catch (e) { console.warn(`skipped ${name}: ${e.message}`); }
}

const out = `// Generated by scripts/build-molecule-library.mjs — do not edit by hand.
// Small molecules: NIST CCCBDB experimental geometries. Others: OpenChemLib conformer + MMFF94s (force-field starting geometries).
// Each entry: { id, name, formula, category, smiles, geometry: 'experimental' | 'force field', source, atoms: [[el, x, y, z]] (Å), bonds: [[i, j, order]] }.
export const MOLECULE_LIBRARY = ${JSON.stringify(entries)};
`;
fs.writeFileSync(new URL('../src/data/moleculeLibrary.js', import.meta.url), out);
console.log(`Wrote ${entries.length} molecules (${EXPERIMENTAL.length} experimental).`);
