// Measure & scale tools of the 3D viewers (src/lib/measurements.js, src/lib/viewTools.js).
//  1. Distances, angles and dihedrals against ASE (get_distance / get_angle / get_dihedral, mic=True and False) on
//     2×2×1 supercells of 24 crystals with randomly displaced atoms (cubic, hexagonal, tetragonal, rhombohedral cells).
//  2. Known molecular geometry (experimental library molecules) and the dihedral sign convention (IUPAC).
//  3. Scale bar: pixels per ångström from the lens, round bar lengths, the orthographic lens gives the same scale.
//  4. Ruler: tick spacing and numbering at every zoom.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { measure, separation } from '../../src/lib/measurements.js';
import { niceScale, pixelsPerAngstrom, rulerTicks, scaleLabel } from '../../src/lib/viewTools.js';
import { MOLECULE_LIBRARY } from '../../src/data/moleculeLibrary.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = [], cases = [];
let maxDist = 0, maxAngle = 0, values = 0;
const check = (scope, rule, passed, detail) => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail });
const run = (name, fn) => { const t = performance.now(), n0 = rules.length; fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };
const inv3 = m => { const [[a, b, c], [d, e, f], [g, h, i]] = m, det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); return [[(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det], [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det], [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det]]; };

const ref = JSON.parse(await readFile(path.join(root, 'fixtures/builder/measurement-reference.json'), 'utf8'));
run('measurements-vs-ase', () => {
  for (const c of ref.cases) {
    const mat = [0, 1, 2].map(i => [c.cell[0][i], c.cell[1][i], c.cell[2][i]]), inv = inv3(mat);
    const atoms = c.positions.map(([x, y, z], i) => ({ sym: c.symbols[i], x, y, z, fx: inv[0][0] * x + inv[0][1] * y + inv[0][2] * z, fy: inv[1][0] * x + inv[1][1] * y + inv[1][2] * z, fz: inv[2][0] * x + inv[2][1] * y + inv[2][2] * z }));
    const cif = { atoms, mat };
    let ed = 0, e0 = 0, ea = 0, et = 0;
    c.distances.forEach(([i, j, d, d0]) => { ed = Math.max(ed, Math.abs(measure(cif, 'distance', [i, j], true).value - d)); e0 = Math.max(e0, Math.abs(measure(cif, 'distance', [i, j], false).value - d0)); });
    c.angles.forEach(([i, j, k, a]) => { ea = Math.max(ea, Math.abs(measure(cif, 'angle', [i, j, k], true).value - a)); });
    c.dihedrals.forEach(([i, j, k, l, a]) => { const e = Math.abs((((measure(cif, 'dihedral', [i, j, k, l], true).value % 360) + 360) % 360) - a); et = Math.max(et, Math.min(e, 360 - e)); });
    values += c.distances.length * 2 + c.angles.length + c.dihedrals.length;
    maxDist = Math.max(maxDist, ed, e0); maxAngle = Math.max(maxAngle, ea, et);
    check('Measurements vs ASE', `${c.bulk}: ${c.distances.length} distances to the nearest periodic image`, ed < 1e-6, `max deviation ${ed.toExponential(2)} Å`);
    check('Measurements vs ASE', `${c.bulk}: ${c.distances.length} distances without periodicity`, e0 < 1e-6, `max deviation ${e0.toExponential(2)} Å`);
    check('Measurements vs ASE', `${c.bulk}: ${c.angles.length} angles`, ea < 1e-6, `max deviation ${ea.toExponential(2)}°`);
    check('Measurements vs ASE', `${c.bulk}: ${c.dihedrals.length} dihedrals (value and sign)`, et < 1e-6, `max deviation ${et.toExponential(2)}°`);
  }
});

run('known-geometry', () => {
  const mol = id => { const e = MOLECULE_LIBRARY.find(x => x.id === id); return { mat: null, atoms: e.atoms.map(([sym, x, y, z]) => ({ sym, x, y, z })) }; };
  const near = (x, y, tol = 1e-3) => Math.abs(x - y) < tol;
  check('Known geometry', 'water: O–H 0.958 Å, H–O–H 104.5°', near(measure(mol('h2o'), 'distance', [0, 1]).value, 0.958) && near(measure(mol('h2o'), 'angle', [1, 0, 2]).value, 104.5), '');
  check('Known geometry', 'methane: H–C–H 109.47°', near(measure(mol('ch4'), 'angle', [1, 0, 2]).value, 109.4712), '');
  check('Known geometry', 'carbon dioxide: O–C–O 180°', near(measure(mol('co2'), 'angle', [0, 1, 2]).value, 180), '');
  const bz = mol('c6h6');
  check('Known geometry', 'benzene ring: C–C–C 120°, C–C–C–C dihedral 0° (planar)', near(measure(bz, 'angle', [0, 1, 2]).value, 120) && near(measure(bz, 'dihedral', [0, 1, 2, 3]).value, 0), '');
  check('Known geometry', 'benzene: H–C–C–H across a bond 0° (cis), C–C–C–H 180° (trans)', near(measure(bz, 'dihedral', [6, 0, 1, 7]).value, 0) && near(Math.abs(measure(bz, 'dihedral', [0, 1, 2, 8]).value), 180), '');
  // IUPAC sign: looking along the middle bond from atom 2 to atom 3, a clockwise turn from the front to the back bond is positive
  const twist = s => ({ mat: null, atoms: [{ sym: 'H', x: 1, y: 0, z: 0 }, { sym: 'C', x: 0, y: 0, z: 0 }, { sym: 'C', x: 0, y: 0, z: 1.5 }, { sym: 'H', x: Math.cos(s * Math.PI / 3), y: Math.sin(s * Math.PI / 3), z: 1.5 }] });
  check('Known geometry', 'mirror-image twists give dihedrals of opposite sign, ±60° (the sign itself is checked against ASE above)', near(Math.abs(measure(twist(1), 'dihedral', [0, 1, 2, 3]).value), 60) && near(measure(twist(1), 'dihedral', [0, 1, 2, 3]).value, -measure(twist(-1), 'dihedral', [0, 1, 2, 3]).value), `${measure(twist(1), 'dihedral', [0, 1, 2, 3]).value.toFixed(2)}°, ${measure(twist(-1), 'dihedral', [0, 1, 2, 3]).value.toFixed(2)}°`);
  // hexagonal cell: the shortest image is not the one found by rounding fractions
  const a = 3, hex = [[a, -a / 2, 0], [0, a * Math.sqrt(3) / 2, 0], [0, 0, 10]];
  const B = [0.4, 0.6], cart = f => [hex[0][0] * f[0] + hex[0][1] * f[1], hex[1][1] * f[1]];
  const cif = { mat: hex, atoms: [{ sym: 'A', x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 0 }, { sym: 'B', fx: B[0], fy: B[1], fz: 0, x: cart(B)[0], y: cart(B)[1], z: 0 }] };
  const d = Math.hypot(...separation(cif, 0, 1, true)), rounded = Math.hypot(...cart([0.4, -0.4]));
  let brute = Infinity; for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) brute = Math.min(brute, Math.hypot(...cart([B[0] + i, B[1] + j])));
  check('Known geometry', 'hexagonal cell: the nearest image is found where rounding the fractional difference misses it', near(d, brute, 1e-9) && d < rounded - 0.3, `${d.toFixed(4)} Å (rounding gives ${rounded.toFixed(4)} Å)`);
});

run('scale-bar', () => {
  const t = f => Math.tan(f * Math.PI / 360);
  check('Scale bar', '600 px view of a 45° lens at 10 Å shows 2·10·tan(22.5°) Å', Math.abs(pixelsPerAngstrom(600, 10, 45) - 600 / (20 * t(45))) < 1e-9, pixelsPerAngstrom(600, 10, 45).toFixed(4));
  for (const [persp, par] of [[45, 3], [40, 3]]) {
    const k = t(persp) / t(par);
    check('Scale bar', `orthographic lens (${par}°) pulled back by tan(${persp / 2}°)/tan(${par / 2}°) gives the same scale as the ${persp}° view`, Math.abs(pixelsPerAngstrom(700, 37 * k, par) - pixelsPerAngstrom(700, 37, persp)) < 1e-9, '');
    // an atom 10 Å nearer than the view centre looks larger by d/(d−10)
    const dPar = 37 * k, dPer = 37;
    check('Scale bar', `depth error for an atom 10 Å in front of the centre: under 2 % orthographic, ${((dPer / (dPer - 10) - 1) * 100).toFixed(0)} % in perspective`, dPar / (dPar - 10) - 1 < 0.02 && dPer / (dPer - 10) - 1 > 0.2, `${((dPar / (dPar - 10) - 1) * 100).toFixed(2)} %`);
  }
  let ok = true, widths = [];
  for (let p = 0.3; p < 400; p *= 1.07) { const L = niceScale(p), w = L * p; widths.push(w); if (w > 120 + 1e-9 || (w < 40 && L < 1000 && L > 0.1) || !/^[125]0*$|^0\.[125]$/.test(String(L))) ok = false; }
  check('Scale bar', 'at every zoom the bar is a round length (1, 2 or 5 × 10ⁿ Å), at most 120 px and at least 40 px wide', ok && Math.min(...widths) >= 40, `${Math.min(...widths).toFixed(0)}–${Math.max(...widths).toFixed(0)} px`);
  check('Scale bar', 'labels: Å below 10 Å, with nm from 10 Å', scaleLabel(5) === '5 Å' && scaleLabel(10) === '10 Å (1 nm)' && scaleLabel(200) === '200 Å (20 nm)', '');
});

run('ruler', () => {
  let ok = true, detail = '';
  for (let p = 0.2; p < 600; p *= 1.05) {
    const { step, every } = rulerTicks(p), major = step * every;
    if (step * p < 7 - 1e-9 || (step > 0.1 && step * p > 36) || ![0.5, 1, 5, 10, 50, 100, 500, 1000].includes(major)) { ok = false; detail = `${p.toFixed(2)} px/Å: step ${step}, numbers every ${major}`; }
  }
  check('Ruler', 'ticks are 7–36 px apart at every zoom, numbered at 0.5, 1, 5, 10, 50, 100 … Å', ok, detail);
  check('Ruler', '0.1 Å ticks when zoomed in (73 px/Å), 1 Å ticks at 8 px/Å, 5 Å ticks at 1.5 px/Å', rulerTicks(73).step === 0.1 && rulerTicks(8).step === 1 && rulerTicks(1.5).step === 5, '');
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Measure & scale tools: distances, angles, dihedrals, scale bar and ruler',
  scopeNote: 'Measured values against ASE on periodic structures; the scale bar and ruler maths. The on-screen drawing itself is checked in the browser, not here.',
  references: [ref.generator, 'NIST CCCBDB (library geometries)', 'IUPAC torsion-angle sign convention'],
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, structures: ref.cases.length, values, maximumDistanceError: maxDist, maximumAngleError: maxAngle, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
await mkdir(path.join(root, 'results'), { recursive: true });
await writeFile(path.join(root, 'results/latest-view-tools.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`View tools benchmark: ${passed}/${rules.length} rules passed (${values} distances, angles and dihedrals on ${ref.cases.length} structures against ASE).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
