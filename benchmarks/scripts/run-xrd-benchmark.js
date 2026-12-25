// Powder XRD Simulator benchmark.
// Independent references: NIST SRM 640c (Si line positions), NIST SRM 674a (measured relative
// intensities, CeO2 and ZnO) and pymatgen's XRDCalculator (six structures, every peak ≥ 1 %).
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { latticeMatrix, readCifForXrd } from '../../src/lib/xrdCif.js';
import { computeReflections, graphiteMonochromatorAngle, XRAY_SOURCES } from '../../src/lib/xrdEngine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtureDir = path.join(root, 'fixtures', 'xrd');
const manifest = JSON.parse(await readFile(path.join(fixtureDir, 'manifest.json'), 'utf8'));
const tol = manifest.tolerances;
const rules = [], cases = [];
const check = (scope, rule, passed, detail, error = null) => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail, error });
const hasHkl = (peak, [h, k, l]) => peak.hkls.some(q => q[0] === h && q[1] === k && q[2] === l);

// Fixture integrity
for (const [file, expected] of Object.entries(manifest.sha256)) {
  const actual = createHash('sha256').update(await readFile(path.join(fixtureDir, file))).digest('hex');
  check('fixtures', `SHA-256 ${file}`, actual === expected, actual.slice(0, 16));
}

// 1. NIST SRM 640c silicon
{
  const started = performance.now(), a = 5.4311946, atoms = [];
  [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]].forEach(([x, y, z]) => atoms.push({ element: 'Si', fx: x, fy: y, fz: z }, { element: 'Si', fx: x + 0.25, fy: y + 0.25, fz: z + 0.25 }));
  const peaks = computeReflections({ mat: latticeMatrix(a, a, a, 90, 90, 90), atoms }, { lambda: 1.5405929, twoThetaMax: 140 });
  const cert = [[[1, 1, 1], 28.4409], [[2, 2, 0], 47.3003], [[3, 1, 1], 56.1193], [[4, 0, 0], 69.1261], [[3, 3, 1], 76.3718], [[4, 2, 2], 88.0247], [[5, 1, 1], 94.9463], [[4, 4, 0], 106.7009], [[5, 3, 1], 114.0834], [[6, 2, 0], 127.533], [[5, 3, 3], 136.8789]];
  let maxErr = 0;
  cert.forEach(([hkl, tt]) => {
    const p = peaks.find(q => hasHkl(q, hkl)), err = p ? Math.abs(p.twoTheta - tt) : Infinity;
    maxErr = Math.max(maxErr, err);
    check('NIST SRM 640c Si', `2θ of ${hkl.join('')}`, err <= tol.nist640cTwoThetaDeg, p ? `${p.twoTheta.toFixed(5)}° vs ${tt}°` : 'missing', err);
  });
  [[2, 0, 0], [2, 2, 2]].forEach(hkl => check('NIST SRM 640c Si', `forbidden ${hkl.join('')} absent`, !peaks.some(p => hasHkl(p, hkl)), 'diamond-structure extinction'));
  [[[1, 1, 1], 8], [[3, 1, 1], 24], [[5, 1, 1], 32]].forEach(([hkl, m]) => {
    const p = peaks.find(q => hasHkl(q, hkl));
    check('NIST SRM 640c Si', `multiplicity of ${hkl.join('')}`, p?.multiplicity === m, `${p?.multiplicity} (expected ${m}${m === 32 ? ', 511/333 overlap' : ''})`);
  });
  cases.push({ case: 'nist-640c-si', reference: 'NIST SRM 640c', structure: 'Si (Fd-3m)', compared: cert.length, max_two_theta_error_deg: maxErr, max_intensity_error_percent: '', runtime_ms: +(performance.now() - started).toFixed(3) });
}

// 2. pymatgen, six structures
const pmg = JSON.parse(await readFile(path.join(fixtureDir, 'pymatgen_reference.json'), 'utf8'));
let pmgMaxTT = 0, pmgMaxI = 0, pmgPeaks = 0;
for (const name of ['rutile', 'ZrO2_mono', 'CuAu_disordered', 'CeO2', 'corundum', 'ZnO']) {
  const started = performance.now();
  const st = readCifForXrd(await readFile(path.join(fixtureDir, `${name}.cif`), 'utf8'));
  const mine = computeReflections(st, { lambda: 1.5405929, twoThetaMin: 10, twoThetaMax: 120, anomalous: false, useIons: false });
  const top = Math.max(...mine.map(p => p.intensity));
  let maxTT = 0, maxI = 0;
  for (const [tt, I] of pmg[name]) {
    const p = mine.reduce((b, q) => (Math.abs(q.twoTheta - tt) < Math.abs(b.twoTheta - tt) ? q : b));
    const dTT = Math.abs(p.twoTheta - tt), dI = Math.abs(100 * p.intensity / top - I);
    maxTT = Math.max(maxTT, dTT); maxI = Math.max(maxI, dI);
    check(`pymatgen ${name}`, `peak at ${tt.toFixed(3)}°`, dTT <= tol.pymatgenTwoThetaDeg && dI <= tol.pymatgenRelativeIntensityPercent, `Δ2θ ${dTT.toExponential(2)}°, ΔI ${dI.toFixed(3)} %`, dI);
  }
  pmgMaxTT = Math.max(pmgMaxTT, maxTT); pmgMaxI = Math.max(pmgMaxI, maxI); pmgPeaks += pmg[name].length;
  cases.push({ case: `pymatgen-${name}`, reference: 'pymatgen 2026.10.24', structure: name, compared: pmg[name].length, max_two_theta_error_deg: maxTT, max_intensity_error_percent: +maxI.toFixed(4), runtime_ms: +(performance.now() - started).toFixed(3) });
}

// 3. NIST SRM 674a measured intensities
const lambda = XRAY_SOURCES.Cu.lines[0].lambda, mono = graphiteMonochromatorAngle(lambda);
const measured = {
  CeO2: { B: { Ce: 0.27, O: 0.55 }, ref: [1, 1, 1], lines: [[[2, 0, 0], 27.8], [[2, 2, 0], 55.2], [[3, 1, 1], 43.8]], tol: tol.nist674aCeO2Points },
  ZnO: { B: { Zn: 0.53, O: 0.50 }, ref: [1, 0, 1], lines: [[[1, 0, 0], 57.9], [[0, 0, 2], 42.1], [[1, 0, 2], 23.5], [[1, 1, 0], 35.4], [[1, 0, 3], 31.6], [[1, 1, 2], 25.6]], tol: tol.nist674aZnOPoints },
};
let nistMaxI = 0;
for (const [name, c] of Object.entries(measured)) {
  const started = performance.now();
  const st = readCifForXrd(await readFile(path.join(fixtureDir, `${name}.cif`), 'utf8'));
  st.atoms.forEach(a => { a.B = c.B[a.element]; });
  const peaks = computeReflections(st, { lambda, lineKey: 'CuKa1', twoThetaMax: 90, monochromator2Theta: mono, useIons: false });
  const I100 = peaks.find(p => hasHkl(p, c.ref)).intensity;
  let maxI = 0;
  c.lines.forEach(([hkl, exp]) => {
    const calc = 100 * peaks.find(p => hasHkl(p, hkl)).intensity / I100, d = Math.abs(calc - exp);
    maxI = Math.max(maxI, d);
    check(`NIST SRM 674a ${name}`, `relative intensity of ${hkl.join('')}`, d <= c.tol, `${calc.toFixed(1)} vs measured ${exp} (tolerance ${c.tol})`, d);
  });
  nistMaxI = Math.max(nistMaxI, maxI);
  cases.push({ case: `nist-674a-${name}`, reference: 'NIST SRM 674a (measured)', structure: name, compared: c.lines.length, max_two_theta_error_deg: '', max_intensity_error_percent: +maxI.toFixed(3), runtime_ms: +(performance.now() - started).toFixed(3) });
}

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Powder XRD Simulator — peak positions, multiplicities and intensities against NIST and pymatgen',
  scopeNote: 'Kinematic ideal-powder model. Sample effects (texture, micro-absorption, extinction, particle statistics) are outside the model; see XRD_VALIDATION.md for the full NIST comparison including Cr2O3, rutile and corundum.',
  datasetVersion: manifest.datasetVersion, tolerances: tol,
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { structures: 1 + 6, referenceSets: 3, pymatgenPeaks: pmgPeaks, nistLines: 11 + 9, maximumTwoThetaErrorDeg: Math.max(pmgMaxTT, ...rules.filter(r => r.scope.startsWith('NIST SRM 640c') && typeof r.error === 'number').map(r => r.error)), maximumPymatgenIntensityErrorPercent: pmgMaxI, maximumNistIntensityErrorPoints: nistMaxI, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
const csv = [Object.keys(cases[0]), ...cases.map(Object.values)].map(row => row.map(v => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',')).join('\n') + '\n';
const results = path.join(root, 'results');
await mkdir(results, { recursive: true });
await Promise.all([writeFile(path.join(results, 'latest-xrd.json'), JSON.stringify(report, null, 2) + '\n'), writeFile(path.join(results, 'latest-xrd-cases.csv'), csv)]);
console.log(`Powder XRD benchmark: ${passed}/${rules.length} rules passed (${pmgPeaks} pymatgen peaks, 20 NIST lines, 7 structures).`);
if (passed !== rules.length) process.exitCode = 1;
