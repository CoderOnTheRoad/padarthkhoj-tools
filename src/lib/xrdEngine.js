// ─────────────────────────────────────────────────────────────────────────────
// Powder X-ray diffraction simulation (kinematic theory), as in VESTA/RIETAN,
// pymatgen and GSAS for an ideal randomly oriented powder.
//
//   positions   Bragg:  λ = 2d·sinθ,  1/d = |h·a* + k·b* + l·c*|
//   amplitude   F(h) = Σ_j occ_j · (f0_j(s) + f′_j + i f″_j) · T_j(h) · exp(2πi h·x_j),  s = sinθ/λ
//               f0: Waasmaier–Kirfel (neutral atoms or ions); f′, f″: Chantler
//               T_j: exp(−B s²) isotropic, or exp(−hᵀβh) anisotropic
//   intensity   I = Σ_equivalent |F|² · LP(2θ) · P_MD(α)
//               LP = (1 + cos²2θ·cos²2θm) / (sin²θ·cosθ·(1 + cos²2θm)) — 2θm = monochromator angle
//               P_MD: March–Dollase preferred orientation (optional)
//   peak shape  pseudo-Voigt (Thompson–Cox–Hastings): Gaussian part from Caglioti U,V,W,
//               Lorentzian part from crystallite size (Scherrer) and microstrain.
//
// Every reflection of the full cell is enumerated (no symmetry reduction), so
// multiplicities and systematic absences come out exactly, for any structure.
// ─────────────────────────────────────────────────────────────────────────────

import { WK, ANOMALOUS, ANOMALOUS_LINES } from './xrdTables.js';
import { invert3 } from './xrdCif.js';

const DEG = Math.PI / 180;

/** Characteristic lines (Å) — Hölzer et al. (1997) / IUCr values; Kα2/Kα1 ratio ≈ 0.5. */
export const XRAY_SOURCES = Object.freeze({
  Cu: { label: 'Cu Kα', lines: [{ key: 'CuKa1', lambda: 1.5405929, weight: 1 }, { key: 'CuKa2', lambda: 1.5444274, weight: 0.5 }] },
  Co: { label: 'Co Kα', lines: [{ key: 'CoKa1', lambda: 1.7889965, weight: 1 }, { key: 'CoKa2', lambda: 1.7928521, weight: 0.5 }] },
  Fe: { label: 'Fe Kα', lines: [{ key: 'FeKa1', lambda: 1.9360417, weight: 1 }, { key: 'FeKa2', lambda: 1.939973, weight: 0.5 }] },
  Cr: { label: 'Cr Kα', lines: [{ key: 'CrKa1', lambda: 2.289726, weight: 1 }, { key: 'CrKa2', lambda: 2.293651, weight: 0.5 }] },
  Mo: { label: 'Mo Kα', lines: [{ key: 'MoKa1', lambda: 0.7093171, weight: 1 }, { key: 'MoKa2', lambda: 0.713607, weight: 0.5 }] },
  Ag: { label: 'Ag Kα', lines: [{ key: 'AgKa1', lambda: 0.5594218, weight: 1 }, { key: 'AgKa2', lambda: 0.563813, weight: 0.5 }] },
});

/** Graphite (002) diffracted-beam monochromator 2θm for each tube (deg). */
export function graphiteMonochromatorAngle(lambda) {
  return 2 * Math.asin(lambda / (2 * 3.3539)) / DEG;
}

const lineIndex = Object.fromEntries(ANOMALOUS_LINES.map((key, i) => [key, i]));

/** Coefficients for a species; falls back from ion to neutral atom. */
export function formFactorCoefficients(element, ion) {
  return (ion && WK[ion]) || WK[element] || null;
}

/** f0(s) from Waasmaier–Kirfel coefficients, s = sinθ/λ in Å⁻¹. */
export function f0(coeffs, s) {
  const s2 = s * s;
  let f = coeffs[0];
  for (let i = 0; i < 5; i++) f += coeffs[1 + i] * Math.exp(-coeffs[6 + i] * s2);
  return f;
}

/** [f′, f″] for an element at a known line key (zero for custom wavelengths). */
export function anomalous(element, lineKey) {
  const row = ANOMALOUS[element], i = lineIndex[lineKey];
  if (!row || i === undefined) return [0, 0];
  return [row[2 * i], row[2 * i + 1]];
}

/** Lorentz–polarisation factor for a Bragg–Brentano powder diffractometer. */
export function lorentzPolarization(twoThetaDeg, monoTwoThetaDeg = 0) {
  const tt = twoThetaDeg * DEG, th = tt / 2;
  const cm = Math.cos(monoTwoThetaDeg * DEG) ** 2;
  return (1 + Math.cos(tt) ** 2 * cm) / (Math.sin(th) ** 2 * Math.cos(th) * (1 + cm));
}

function reflectionRepresentative(list) {
  // Prefer the index with the fewest negative values, then the largest values first.
  const score = ([h, k, l]) => [(h < 0) + (k < 0) + (l < 0), -h, -k, -l];
  return [...list].sort((a, b) => {
    const sa = score(a), sb = score(b);
    for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
    return 0;
  })[0];
}

/**
 * Integrated reflections for one wavelength.
 * structure: { mat (columns a,b,c in Å), atoms:[{element, ion?, fx,fy,fz, occ?, B?, beta?}] }
 * options: { lambda, lineKey?, twoThetaMin, twoThetaMax, anomalous=true, defaultB=0,
 *            monochromator2Theta=0, preferred:{ hkl:[h,k,l], r } | null, useIons=true }
 * Returns peaks sorted by 2θ: { twoTheta, d, intensity (absolute), multiplicity, hkl, hkls, F }
 */
export function computeReflections(structure, options) {
  const {
    lambda, lineKey = null, twoThetaMin = 5, twoThetaMax = 90, anomalous: useAnomalous = true,
    defaultB = 0, monochromator2Theta = 0, preferred = null, useIons = true,
  } = options;
  if (!(lambda > 0)) throw new Error('The wavelength must be positive.');
  const ttMax = Math.min(179.9, twoThetaMax), ttMin = Math.max(0.01, twoThetaMin);
  const gMax = 2 * Math.sin(ttMax * DEG / 2) / lambda, gMin = 2 * Math.sin(ttMin * DEG / 2) / lambda;

  const inv = invert3(structure.mat);            // rows = a*, b*, c* (Å⁻¹, no 2π)
  const cols = [0, 1, 2].map(k => [structure.mat[0][k], structure.mat[1][k], structure.mat[2][k]]);
  const hMax = Math.ceil(gMax * Math.hypot(...cols[0])), kMax = Math.ceil(gMax * Math.hypot(...cols[1])), lMax = Math.ceil(gMax * Math.hypot(...cols[2]));
  if ((2 * hMax + 1) * (2 * kMax + 1) * (2 * lMax + 1) > 8e6) throw new Error('Too many reflections for this cell and angle range — lower the maximum 2θ or use a smaller cell.');

  // Group atoms by scattering species for speed.
  const species = new Map();
  const missing = new Set();
  for (const atom of structure.atoms) {
    const key = useIons && atom.ion ? atom.ion : atom.element;
    const coeffs = formFactorCoefficients(atom.element, useIons ? atom.ion : null);
    if (!coeffs) { missing.add(atom.element); continue; }
    if (!species.has(key)) {
      const [fp, fpp] = useAnomalous ? anomalous(atom.element, lineKey) : [0, 0];
      species.set(key, { coeffs, fp, fpp, atoms: [] });
    }
    species.get(key).atoms.push(atom);
  }
  if (missing.size) throw new Error(`No X-ray scattering factors for: ${[...missing].join(', ')}.`);

  // Preferred-orientation direction in reciprocal space.
  let pref = null;
  if (preferred && preferred.r > 0 && preferred.r !== 1 && preferred.hkl?.some(v => v)) {
    const g = [0, 1, 2].map(c => preferred.hkl[0] * inv[0][c] + preferred.hkl[1] * inv[1][c] + preferred.hkl[2] * inv[2][c]);
    const n = Math.hypot(...g);
    pref = { u: g.map(v => v / n), r: preferred.r };
  }

  const refl = [];
  const TWO_PI = 2 * Math.PI;
  for (let h = -hMax; h <= hMax; h++) for (let k = -kMax; k <= kMax; k++) for (let l = -lMax; l <= lMax; l++) {
    if (!h && !k && !l) continue;
    const gx = h * inv[0][0] + k * inv[1][0] + l * inv[2][0];
    const gy = h * inv[0][1] + k * inv[1][1] + l * inv[2][1];
    const gz = h * inv[0][2] + k * inv[1][2] + l * inv[2][2];
    const g = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (g > gMax || g < gMin) continue;
    const s = g / 2;
    let re = 0, im = 0;
    for (const sp of species.values()) {
      const fr = f0(sp.coeffs, s) + sp.fp, fi = sp.fpp;
      for (const atom of sp.atoms) {
        let T;
        if (atom.beta) {
          const b = atom.beta;
          T = Math.exp(-(h * h * b[0][0] + k * k * b[1][1] + l * l * b[2][2] + 2 * h * k * b[0][1] + 2 * h * l * b[0][2] + 2 * k * l * b[1][2]));
        } else T = Math.exp(-(atom.B ?? defaultB) * s * s);
        const w = (atom.occ ?? 1) * T, phase = TWO_PI * (h * atom.fx + k * atom.fy + l * atom.fz);
        const c = Math.cos(phase), sn = Math.sin(phase);
        re += w * (fr * c - fi * sn);
        im += w * (fr * sn + fi * c);
      }
    }
    const F2 = re * re + im * im;
    let weight = 1;
    if (pref) {
      const cosA = (gx * pref.u[0] + gy * pref.u[1] + gz * pref.u[2]) / g;
      weight = (pref.r * pref.r * cosA * cosA + (1 - cosA * cosA) / pref.r) ** -1.5;
    }
    refl.push({ g, F2, weighted: F2 * weight, hkl: [h, k, l] });
  }

  // Reflections with the same d (within 1e-6 relative) form one powder line.
  refl.sort((a, b) => a.g - b.g);
  const groups = [];
  for (const r of refl) {
    const last = groups[groups.length - 1];
    if (last && r.g - last.g0 <= 1e-6 * r.g) { last.sumF2 += r.F2; last.sumWeighted += r.weighted; last.hkls.push(r.hkl); last.gSum += r.g; }
    else groups.push({ g0: r.g, gSum: r.g, sumF2: r.F2, sumWeighted: r.weighted, hkls: [r.hkl] });
  }
  groups.forEach(grp => { grp.g = grp.gSum / grp.hkls.length; });

  const peaks = [];
  for (const grp of groups) {
    const d = 1 / grp.g, twoTheta = 2 * Math.asin(Math.min(1, lambda * grp.g / 2)) / DEG;
    const intensity = grp.sumWeighted * lorentzPolarization(twoTheta, monochromator2Theta);
    peaks.push({
      twoTheta, d, intensity, multiplicity: grp.hkls.length, hkls: grp.hkls,
      hkl: reflectionRepresentative(grp.hkls), F: Math.sqrt(grp.sumF2 / grp.hkls.length),
    });
  }
  // Systematic absences (F = 0 by symmetry) are dropped; numerical zeros are ~1e-30.
  const strongest = Math.max(0, ...peaks.map(p => p.intensity));
  const present = peaks.filter(p => p.intensity > strongest * 1e-9);
  present.sort((a, b) => a.twoTheta - b.twoTheta);
  return present;
}

/**
 * Full simulation: reflections for every line of the source, relative intensities
 * (strongest Kα1 peak = 100), and the profile on a 2θ grid.
 * options: computeReflections options + { lines:[{key, lambda, weight}], step, profile, hideBelow }
 *   profile: { U, V, W (deg²), sizeNm (∞ = none), strain (fraction), shape:'pv' }
 */
export function simulatePattern(structure, options) {
  const { lines, step = 0.02, profile = {}, twoThetaMin = 5, twoThetaMax = 90, hideBelow = 0 } = options;
  const lineResults = lines.map(line => ({
    line, peaks: computeReflections(structure, { ...options, lambda: line.lambda, lineKey: line.key, twoThetaMin, twoThetaMax }),
  }));
  const primary = lineResults[0].peaks;
  const top = Math.max(1e-30, ...primary.map(p => p.intensity));
  lineResults.forEach(({ peaks }) => peaks.forEach(p => { p.relative = 100 * p.intensity / top; }));
  const table = primary.filter(p => p.relative >= hideBelow);

  // Profile
  const n = Math.max(2, Math.round((twoThetaMax - twoThetaMin) / step) + 1);
  const x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = twoThetaMin + i * step;
  lineResults.forEach(({ line, peaks }) => {
    peaks.forEach(p => {
      const area = p.relative * line.weight;
      if (area < 1e-6) return;
      const { fwhm, eta } = peakWidth(p.twoTheta, line.lambda, profile);
      const reach = fwhm * (eta > 0.05 ? 25 : 4);
      const i0 = Math.max(0, Math.floor((p.twoTheta - reach - twoThetaMin) / step));
      const i1 = Math.min(n - 1, Math.ceil((p.twoTheta + reach - twoThetaMin) / step));
      for (let i = i0; i <= i1; i++) y[i] += area * pseudoVoigt(x[i] - p.twoTheta, fwhm, eta);
    });
  });
  const ymax = Math.max(1e-30, ...y);
  for (let i = 0; i < n; i++) y[i] = 100 * y[i] / ymax;
  return { reflections: table, allLines: lineResults, x, y };
}

/** FWHM (deg) and Lorentzian fraction from the Thompson–Cox–Hastings mix. */
export function peakWidth(twoTheta, lambda, { U = 0.004, V = -0.002, W = 0.004, sizeNm = Infinity, strain = 0, K = 0.9 } = {}) {
  const th = twoTheta * DEG / 2, tan = Math.tan(th), cos = Math.cos(th);
  const HG = Math.sqrt(Math.max(1e-8, U * tan * tan + V * tan + W));
  let HL = 0;
  if (Number.isFinite(sizeNm) && sizeNm > 0) HL += (K * lambda / (sizeNm * 10 * cos)) / DEG; // Scherrer, Å → rad → deg
  if (strain > 0) HL += (4 * strain * tan) / DEG;
  const H = (HG ** 5 + 2.69269 * HG ** 4 * HL + 2.42843 * HG ** 3 * HL ** 2 + 4.47163 * HG ** 2 * HL ** 3 + 0.07842 * HG * HL ** 4 + HL ** 5) ** 0.2;
  const q = HL / H;
  const eta = Math.min(1, Math.max(0, 1.36603 * q - 0.47719 * q * q + 0.1116 * q ** 3));
  return { fwhm: H, eta };
}

/** Unit-area pseudo-Voigt. */
export function pseudoVoigt(dx, fwhm, eta) {
  const g = Math.sqrt(4 * Math.LN2 / Math.PI) / fwhm * Math.exp(-4 * Math.LN2 * dx * dx / (fwhm * fwhm));
  const l = (2 / (Math.PI * fwhm)) / (1 + 4 * dx * dx / (fwhm * fwhm));
  return eta * l + (1 - eta) * g;
}

/** Structure from the viewer's cifData (POSCAR / QE files): full occupancy, no ADPs. */
export function structureFromCifData(cifData) {
  return {
    mat: cifData.mat,
    atoms: cifData.atoms.map(a => ({ element: a.sym === 'D' ? 'H' : a.sym, ion: null, label: a.label, fx: a.fx, fy: a.fy, fz: a.fz, occ: a.occupancy ?? 1 })),
  };
}

/** Bragg 2θ ↔ d helpers. */
export const twoThetaFromD = (d, lambda) => 2 * Math.asin(Math.min(1, lambda / (2 * d))) / DEG;
export const dFromTwoTheta = (tt, lambda) => lambda / (2 * Math.sin(tt * DEG / 2));
