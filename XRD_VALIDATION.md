# Powder XRD Simulator — method and validation

Padarthkhoj Tools · `src/lib/xrdEngine.js`, `src/lib/xrdCif.js` · tests in `test/xrd.test.js`

## Method

Kinematic powder diffraction for an ideal, randomly oriented powder — the same model VESTA (via RIETAN-FP), pymatgen and GSAS use for a calculated pattern.

| Step | What is computed |
|---|---|
| Reflections | Every h k l of the full cell inside the 2θ range (no symmetry reduction, so multiplicities and systematic absences are exact for any structure); 1/d = \|h a\* + k b\* + l c\*\|, Bragg λ = 2d sinθ |
| Structure factor | F = Σ occ·(f0(s) + f′ + i f″)·T·exp(2πi h·x), s = sinθ/λ |
| f0 | Waasmaier & Kirfel (1995), neutral atoms and ions (O2−, Fe3+ … when the CIF gives charges), valid to s = 6 Å⁻¹ |
| f′, f″ | Chantler (2000) at Cu, Co, Fe, Cr, Mo, Ag Kα₁/Kα₂ (none for a custom wavelength) |
| Debye–Waller | exp(−B s²) from U_iso/B_iso, or the full anisotropic exp(−hᵀβh) from U_ij/B_ij, rotated for every symmetry-generated atom; a default B for atoms without one |
| Intensity | Σ\|F\|² over equivalent reflections × LP, LP = (1 + cos²2θ·cos²2θm)/(sin²θ cosθ (1 + cos²2θm)); graphite (002) monochromator or none |
| Texture | March–Dollase preferred orientation (h k l, r) |
| Profile | Pseudo-Voigt (Thompson–Cox–Hastings): Gaussian width from Caglioti U, V, W; Lorentzian width from crystallite size (Scherrer, K = 0.9) and microstrain; Kα₂ doublet at half intensity |

The CIF reader keeps partial and mixed occupancy, oxidation states, isotropic and anisotropic displacement parameters and all symmetry operations (the structure viewers' parser drops some of these).

## Validation 1 — against pymatgen (independent implementation)

pymatgen 2026.10.24 `XRDCalculator`, λ = 1.5405929 Å, 2θ 10–120°, no thermal factors, no anomalous scattering (pymatgen has none). Peaks ≥ 0.5 %.

| Structure | Space group | Peaks compared | Max \|Δ2θ\| (°) | Max \|ΔI\| (%) | RMS ΔI (%) | Multiplicity mismatches |
|---|---|---|---|---|---|---|
| Si | Fd-3m | 9 | < 0.00001 | 0.41 | 0.23 | 0 |
| NaCl | Fm-3m | 14 | < 0.00001 | 0.57 | 0.24 | 0 |
| Cu | Fm-3m | 6 | < 0.00001 | 0.38 | 0.18 | 0 |
| Pt | Fm-3m | 7 | < 0.00001 | 0.79 | 0.41 | 0 |
| MgO | Fm-3m | 8 | < 0.00001 | 0.28 | 0.18 | 0 |
| CeO₂ | Fm-3m | 13 | < 0.00001 | 0.53 | 0.26 | 0 |
| Rutile TiO₂ | P4₂/mnm | 29 | < 0.00001 | 0.28 | 0.08 | 0 |
| Anatase TiO₂ | I4₁/amd | 30 | < 0.00001 | 0.13 | 0.06 | 0 |
| Corundum Al₂O₃ | R-3c | 36 | < 0.00001 | 0.47 | 0.18 | 0 |
| Cr₂O₃ | R-3c | 37 | < 0.00001 | 0.38 | 0.11 | 0 |
| ZnO | P6₃mc | 21 | < 0.00001 | 0.18 | 0.08 | 0 |
| Graphite | P6₃/mmc | 14 | < 0.00001 | 0.18 | 0.06 | 0 |
| Monoclinic ZrO₂ | P2₁/c | 141 | < 0.00001 | 0.59 | 0.18 | 0 |
| Disordered Cu₀.₅Au₀.₅ | Fm-3m (partial occupancy) | 6 | < 0.00001 | 0.13 | 0.07 | 0 |

All peak positions and multiplicities are identical; the < 1 % intensity differences come from pymatgen's different scattering-factor fit.

## Validation 2 — peak positions against NIST SRM 640c (silicon)

a = 5.4311946 Å, Cu Kα₁. All 11 certificate lines (111 … 533) reproduced within 0.0001° 2θ; forbidden 200 and 222 absent; 511/333 overlap gives multiplicity 32.

## Validation 3 — relative intensities against measured NIST standards

Integrated intensities measured with Cu Kα and a graphite diffracted-beam monochromator (NIST SRM 674a certificate; SRM 676 for α-Al₂O₃). Calculation: Cu Kα₁ with f′/f″, graphite monochromator 2θm = 26.6°, literature isotropic B values. Strongest line = 100.

**ZnO** (NIST SRM 674a) — mean |ΔI| = 1.7, R = 5.3 %

| hkl | 2θ (°) | Measured | Calculated | Δ |
|---|---|---|---|---|
| 100 | 31.78 | 57.9 | 51.7 | -6.2 |
| 002 | 34.42 | 42.1 | 39.5 | -2.6 |
| 101 | 36.26 | 100.0 | 100.0 | +0.0 |
| 102 | 47.55 | 23.5 | 22.7 | -0.8 |
| 110 | 56.61 | 35.4 | 34.3 | -1.1 |
| 103 | 62.86 | 31.6 | 32.1 | +0.5 |
| 200 | 66.39 | 4.8 | 4.9 | +0.1 |
| 112 | 67.96 | 25.6 | 27.8 | +2.2 |

**rutile** (NIST SRM 674a) — mean |ΔI| = 1.2, R = 3.2 %

| hkl | 2θ (°) | Measured | Calculated | Δ |
|---|---|---|---|---|
| 110 | 27.43 | 100.0 | 100.0 | +0.0 |
| 101 | 36.08 | 42.7 | 46.1 | +3.4 |
| 111 | 41.24 | 20.4 | 18.6 | -1.8 |
| 211 | 54.32 | 56.6 | 57.7 | +1.1 |
| 220 | 56.62 | 16.6 | 17.2 | +0.6 |
| 002 | 62.75 | 8.0 | 8.1 | +0.1 |

**Cr2O3** (NIST SRM 674a) — mean |ΔI| = 3.5, R = 8.0 %

| hkl | 2θ (°) | Measured | Calculated | Δ |
|---|---|---|---|---|
| 012 | 24.49 | 67.6 | 68.4 | +0.8 |
| 104 | 33.59 | 100.0 | 100.0 | +0.0 |
| 110 | 36.19 | 80.8 | 93.7 | +12.9 |
| 113 | 41.47 | 30.9 | 28.6 | -2.3 |
| 024 | 50.21 | 36.9 | 39.8 | +2.9 |
| 116 | 54.83 | 92.1 | 92.8 | +0.7 |
| 214 | 63.45 | 28.6 | 32.5 | +3.9 |
| 300 | 65.10 | 37.5 | 42.1 | +4.6 |

**CeO2** (NIST SRM 674a) — mean |ΔI| = 0.6, R = 1.2 %

| hkl | 2θ (°) | Measured | Calculated | Δ |
|---|---|---|---|---|
| 111 | 28.55 | 100.0 | 100.0 | +0.0 |
| 200 | 33.08 | 27.8 | 29.0 | +1.2 |
| 220 | 47.49 | 55.2 | 54.4 | -0.8 |
| 311 | 56.35 | 43.8 | 44.1 | +0.3 |

**corundum** (NIST SRM 676) — mean |ΔI| = 5.5, R = 9.0 %

| hkl | 2θ (°) | Measured | Calculated | Δ |
|---|---|---|---|---|
| 012 | 25.57 | 58.0 | 60.5 | +2.5 |
| 104 | 35.15 | 87.4 | 95.3 | +7.9 |
| 110 | 37.77 | 36.3 | 44.0 | +7.7 |
| 113 | 43.35 | 100.0 | 100.0 | +0.0 |
| 024 | 52.55 | 47.2 | 50.9 | +3.7 |
| 116 | 57.50 | 95.6 | 103.0 | +7.4 |
| 124 | 66.51 | 36.0 | 41.7 | +5.6 |
| 030 | 68.20 | 55.8 | 64.7 | +8.9 |

ZnO, rutile and CeO₂ agree within a few percent. Cr₂O₃ and corundum deviate by up to ~13 points on some lines; these are typical sample effects (particle statistics, micro-absorption, slight texture, extinction) that a calculated pattern for an ideal powder does not include — the same calculation in pymatgen gives the same numbers.

## Limits

- Ideal powder: no absorption/transparency, surface roughness, extinction or instrument aberrations (zero shift, sample displacement).
- A CIF that names a space group but lists no symmetry operations is treated as P1 (a warning is shown).
- POSCAR and QE files carry no occupancies or thermal factors; full occupancy and the chosen default B are used.

Sources: NIST SRM 640c, 674a and 676 certificates (tsapps.nist.gov/srmext/certificates); Waasmaier & Kirfel, Acta Cryst. A51 (1995) 416; Chantler, J. Phys. Chem. Ref. Data 29 (2000) 597; Thompson, Cox & Hastings, J. Appl. Cryst. 20 (1987) 79; March (1932) / Dollase (1986).
