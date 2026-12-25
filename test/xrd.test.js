import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { latticeMatrix, parseSymop, readCifForXrd, speciesFromSymbol, tokenizeCif } from '../src/lib/xrdCif.js';
import { computeReflections, graphiteMonochromatorAngle, lorentzPolarization, peakWidth, pseudoVoigt, simulatePattern, XRAY_SOURCES } from '../src/lib/xrdEngine.js';

const fixture = name => readFileSync(new URL(`./fixtures/xrd/${name}`, import.meta.url), 'utf8');
const hasHkl = (peak, [h, k, l]) => peak.hkls.some(q => q[0] === h && q[1] === k && q[2] === l);
const relative = peaks => { const top = Math.max(...peaks.map(p => p.intensity)); return peaks.map(p => ({ ...p, rel: 100 * p.intensity / top })); };

function silicon(a = 5.4311946) {
  const atoms = [];
  [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]].forEach(([x, y, z]) => {
    atoms.push({ element: 'Si', fx: x, fy: y, fz: z }, { element: 'Si', fx: x + 0.25, fy: y + 0.25, fz: z + 0.25 });
  });
  return { mat: latticeMatrix(a, a, a, 90, 90, 90), atoms };
}

test('Si peak positions equal the NIST SRM 640c values (Cu Kα1)', () => {
  const peaks = computeReflections(silicon(), { lambda: 1.5405929, twoThetaMax: 140 });
  const cert = [[[1, 1, 1], 28.4409], [[2, 2, 0], 47.3003], [[3, 1, 1], 56.1193], [[4, 0, 0], 69.1261], [[3, 3, 1], 76.3718],
    [[4, 2, 2], 88.0247], [[5, 1, 1], 94.9463], [[4, 4, 0], 106.7009], [[5, 3, 1], 114.0834], [[6, 2, 0], 127.533], [[5, 3, 3], 136.8789]];
  cert.forEach(([hkl, tt]) => {
    const p = peaks.find(q => hasHkl(q, hkl));
    assert.ok(p, `missing ${hkl}`);
    assert.ok(Math.abs(p.twoTheta - tt) < 2e-4, `${hkl}: ${p.twoTheta} vs ${tt}`);
  });
  // Diamond-structure absences: 200 and 222 are forbidden.
  assert.ok(!peaks.some(p => hasHkl(p, [2, 0, 0]) || hasHkl(p, [2, 2, 2])));
  // Multiplicities, including the 511/333 overlap.
  assert.equal(peaks.find(p => hasHkl(p, [1, 1, 1])).multiplicity, 8);
  assert.equal(peaks.find(p => hasHkl(p, [3, 1, 1])).multiplicity, 24);
  assert.equal(peaks.find(p => hasHkl(p, [5, 1, 1])).multiplicity, 32);
});

test('relative intensities agree with pymatgen for six real structures', () => {
  const ref = JSON.parse(fixture('pymatgen_reference.json'));
  for (const name of ['rutile', 'ZrO2_mono', 'CuAu_disordered', 'CeO2', 'corundum', 'ZnO']) {
    const st = readCifForXrd(fixture(`${name}.cif`));
    const mine = relative(computeReflections(st, { lambda: 1.5405929, twoThetaMin: 10, twoThetaMax: 120, anomalous: false, useIons: false }));
    for (const [tt, I] of ref[name]) {
      const p = mine.reduce((b, q) => Math.abs(q.twoTheta - tt) < Math.abs(b.twoTheta - tt) ? q : b);
      assert.ok(Math.abs(p.twoTheta - tt) < 0.005, `${name} peak at ${tt}`);
      assert.ok(Math.abs(p.rel - I) < 1.0, `${name} ${tt}: ${p.rel.toFixed(2)} vs ${I}`);
    }
  }
});

test('CeO2 and ZnO match the NIST SRM 674a measured intensities', () => {
  const lambda = XRAY_SOURCES.Cu.lines[0].lambda, mono = graphiteMonochromatorAngle(lambda);
  const cases = {
    CeO2: { B: { Ce: 0.27, O: 0.55 }, ref: [1, 1, 1], d: [[[2, 0, 0], 27.8], [[2, 2, 0], 55.2], [[3, 1, 1], 43.8]], tol: 2 },
    ZnO: { B: { Zn: 0.53, O: 0.50 }, ref: [1, 0, 1], d: [[[1, 0, 0], 57.9], [[0, 0, 2], 42.1], [[1, 0, 2], 23.5], [[1, 1, 0], 35.4], [[1, 0, 3], 31.6], [[1, 1, 2], 25.6]], tol: 3.5 },
  };
  for (const [name, c] of Object.entries(cases)) {
    const st = readCifForXrd(fixture(`${name}.cif`));
    st.atoms.forEach(a => { a.B = c.B[a.element]; });
    const peaks = computeReflections(st, { lambda, lineKey: 'CuKa1', twoThetaMax: 90, monochromator2Theta: mono, useIons: false });
    const I100 = peaks.find(p => hasHkl(p, c.ref)).intensity;
    c.d.forEach(([hkl, exp]) => {
      const calc = 100 * peaks.find(p => hasHkl(p, hkl)).intensity / I100;
      assert.ok(Math.abs(calc - exp) < c.tol, `${name} ${hkl}: ${calc.toFixed(1)} vs ${exp}`);
    });
  }
});

test('CIF reader: tokens, symmetry operations and species', () => {
  const tokens = tokenizeCif("_a 'it''s x' \"q\" ; no\n;\nline one\nline two\n;\n_b 3.1(2) # comment");
  assert.deepEqual(tokens.map(t => t.value), ['_a', "it''s x", 'q', ';', 'no', 'line one\nline two', '_b', '3.1(2)']);
  const op = parseSymop('-y+1/2, x-y, z+0.25');
  assert.deepEqual(op.R, [[0, -1, 0], [1, -1, 0], [0, 0, 1]]);
  assert.deepEqual(op.t, [0.5, 0, 0.25]);
  assert.deepEqual(speciesFromSymbol('O2-'), { element: 'O', ion: 'O2-' });
  assert.deepEqual(speciesFromSymbol('Fe+3'), { element: 'Fe', ion: 'Fe3+' });
  assert.deepEqual(speciesFromSymbol('Cu1'), { element: 'Cu', ion: null });
  assert.deepEqual(speciesFromSymbol('D'), { element: 'H', ion: null });
});

const ROCKSALT = (extraHead, siteRows, aniso = '') => `data_test
_cell_length_a 4.2117
_cell_length_b 4.2117
_cell_length_c 4.2117
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'x,y,z' 'x,y+1/2,z+1/2' 'x+1/2,y,z+1/2' 'x+1/2,y+1/2,z'
'-x,-y,-z' '-x,-y+1/2,-z+1/2' '-x+1/2,-y,-z+1/2' '-x+1/2,-y+1/2,-z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
${extraHead}
${siteRows}
${aniso}`;

test('CIF reader keeps occupancy, ions and displacement parameters', () => {
  const st = readCifForXrd(ROCKSALT('_atom_site_U_iso_or_equiv', 'Mg1 Mg2+ 0 0 0 0.9 0.005\nFe1 Fe2+ 0 0 0 0.1 0.005\nO1 O2- 0.5 0.5 0.5 1 0.0063'));
  assert.equal(st.atoms.length, 12); // 4 Mg + 4 Fe (shared site) + 4 O
  assert.equal(st.atoms.filter(a => a.element === 'Fe').length, 4);
  assert.equal(st.atoms.find(a => a.element === 'Fe').occ, 0.1);
  assert.equal(st.atoms.find(a => a.element === 'O').ion, 'O2-');
  assert.ok(Math.abs(st.atoms.find(a => a.element === 'O').B - 8 * Math.PI ** 2 * 0.0063) < 1e-9);
});

test('anisotropic U with equal diagonal gives the same pattern as U_iso', () => {
  const iso = readCifForXrd(ROCKSALT('_atom_site_U_iso_or_equiv', 'Mg1 Mg 0 0 0 1 0.008\nO1 O 0.5 0.5 0.5 1 0.008'));
  const ani = readCifForXrd(ROCKSALT('_atom_site_adp_type', 'Mg1 Mg 0 0 0 1 Uani\nO1 O 0.5 0.5 0.5 1 Uani',
    'loop_\n_atom_site_aniso_label\n_atom_site_aniso_U_11\n_atom_site_aniso_U_22\n_atom_site_aniso_U_33\n_atom_site_aniso_U_12\n_atom_site_aniso_U_13\n_atom_site_aniso_U_23\nMg1 0.008 0.008 0.008 0 0 0\nO1 0.008 0.008 0.008 0 0 0'));
  const a = computeReflections(iso, { lambda: 1.5405929, twoThetaMax: 120 });
  const b = computeReflections(ani, { lambda: 1.5405929, twoThetaMax: 120 });
  assert.equal(a.length, b.length);
  a.forEach((p, i) => assert.ok(Math.abs(p.intensity - b[i].intensity) / p.intensity < 1e-9));
});

test('a CIF naming a space group but no operations is flagged', () => {
  const text = `data_x\n_cell_length_a 4\n_cell_length_b 4\n_cell_length_c 4\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\n_symmetry_space_group_name_H-M 'F m -3 m'\nloop_\n_atom_site_label\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nCu1 0 0 0`;
  const st = readCifForXrd(text);
  assert.equal(st.atoms.length, 1);
  assert.match(st.warnings[0], /no symmetry operations/);
});

test('LP factor, preferred orientation and profiles behave as expected', () => {
  // Unpolarised LP ∝ (1 + cos²2θ)/(sin²θ·cosθ): ratio between 2θ = 30° and 90°
  const lp = tt => { const t = tt * Math.PI / 360; return (1 + Math.cos(2 * t) ** 2) / (Math.sin(t) ** 2 * Math.cos(t)); };
  assert.ok(Math.abs(lorentzPolarization(30) / lorentzPolarization(90) - lp(30) / lp(90)) < 1e-12);
  // Graphite monochromator with Cu: 2θm ≈ 26.57°
  assert.ok(Math.abs(graphiteMonochromatorAngle(1.5405929) - 26.57) < 0.02);
  // Pseudo-Voigt integrates to 1
  for (const eta of [0, 0.5, 1]) {
    let area = 0; for (let x = -60; x <= 60; x += 0.001) area += pseudoVoigt(x, 0.1, eta) * 0.001;
    assert.ok(Math.abs(area - 1) < (eta ? 2e-3 : 1e-6), `eta ${eta}: ${area}`);
  }
  // Smaller crystallites → wider peaks (Scherrer)
  assert.ok(peakWidth(40, 1.54, { sizeNm: 10 }).fwhm > peakWidth(40, 1.54, { sizeNm: 100 }).fwhm);
  // March–Dollase r < 1 (plates ⟂ 001) strengthens 00l relative to hk0 in rutile
  const st = readCifForXrd(fixture('rutile.cif'));
  const ratio = r => { const p = computeReflections(st, { lambda: 1.54, twoThetaMax: 70, preferred: r ? { hkl: [0, 0, 1], r } : null });
    return p.find(q => hasHkl(q, [0, 0, 2])).intensity / p.find(q => hasHkl(q, [1, 1, 0])).intensity; };
  assert.ok(ratio(0.7) > ratio(null) * 1.5);
});

test('simulated pattern is normalised and includes the Kα2 shoulder', () => {
  const pattern = simulatePattern(silicon(), { lines: XRAY_SOURCES.Cu.lines, twoThetaMin: 20, twoThetaMax: 100, step: 0.01, defaultB: 0.46 });
  assert.equal(Math.round(Math.max(...pattern.y)), 100);
  assert.equal(Math.round(pattern.reflections[0].relative), 100);
  // Kα2 of Si 111 sits ~0.07° above Kα1 at 28.44°
  const at = tt => pattern.y[Math.round((tt - 20) / 0.01)];
  assert.ok(at(28.515) > 0.3 * at(28.441));
});
