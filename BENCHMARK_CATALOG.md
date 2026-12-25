# Padarthkhoj benchmark catalogue

This document explains the datasets, cases, reference values, tolerances, and pass criteria used by the Padarthkhoj benchmark suite. It is intended for developers, reviewers, and manuscript preparation.

## How to read the benchmark numbers

A **validation unit** is the smallest check reported by a suite. Depending on the module, it may be an analytical case, an Excel sheet, an orbital channel metric, a generated-file rule, a geometry invariant, or an expected rejection. Therefore, validation-unit counts show test coverage but should not be interpreted as equal-sized independent experiments.

The suite uses four evidence classes:

1. **User-supplied real data**: real QE PDOS files, ACF.dat files, SCF inputs, CIF/CONTCAR structures, and the ZPE/TS workbook supplied during development.
2. **Reference-derived structures**: intermediate geometries transcribed from the supplied relaxed structures and stored as molecular templates.
3. **Synthetic controls**: deliberately small transparent files used to isolate parser layouts, invalid inputs, branch logic, unit conversions, and error handling.
4. **External scientific references**: certified or measured standard-reference data (NIST SRM 640c and 674a) and independent established codes: pymatgen for the powder XRD simulator and the heterostructure matcher, ASE for structure file formats, band paths, slabs and measurements, spglib for space groups, NIST CCCBDB for molecular geometries, NIST StRD for non-linear least squares, SciPy/NumPy for statistical tests and splines, pandas for sheet transforms, scikit-learn for model metrics, and matplotlib for colour maps.

All retained external fixtures have SHA-256 hashes where provenance integrity matters.

## 1. Analytical ZPE and TS benchmark

Runner: `benchmarks/scripts/run-benchmarks.js`  
Manifest: `benchmarks/manifest.json`  
Reference implementation: `benchmarks/references/zpe-ts-reference.js`

The website implementation and the reference implementation independently evaluate the harmonic-oscillator expressions using exact SI constants. The compared outputs are ZPE, thermal vibrational energy, entropy, `T*S`, and the free-energy correction.

| Case | Input | Purpose |
|---|---|---|
| `zpe-reference-spectrum-298k` | 7 supplied frequencies at 298.15 K | Primary workbook-derived spectrum |
| `zpe-single-mode-300k` | 10 THz at 300 K | Transparent single-mode calculation |
| `zpe-temperature-100k` | 2.5, 8, 25, 75 THz | Low-temperature behaviour |
| `zpe-temperature-1000k` | Same spectrum | High-temperature behaviour |
| `zpe-low-frequency-298k` | 0.01, 0.05, 0.1 THz | Large-entropy numerical regime |
| `zpe-high-frequency-298k` | 500, 1000, 5000 THz | Exponential-underflow stability |
| `zpe-excluded-modes` | -2, 0, 10 THz | Zero/imaginary-mode exclusion |
| `zpe-empty-spectrum` | No modes | Auditable zero result |
| `zpe-nonfinite-mode` | Invalid text plus 12 THz | Invalid-mode reporting |
| `zpe-invalid-zero-temperature` | 0 K | Expected rejection |
| `zpe-invalid-negative-temperature` | -10 K | Expected rejection |
| `zpe-invalid-text-temperature` | `room` | Expected rejection |

Tolerances are case-specific: normally `1e-12 eV` for energy and `1e-9 J mol-1 K-1` for entropy, tightened or relaxed slightly for numerical-boundary cases.

## 2. Supplied Excel ZPE and TS benchmark

Fixture: `benchmarks/fixtures/zpe-ts/excel-reference-cases.json`  
Runner: `benchmarks/scripts/run-zpe-excel-benchmark.js`

The original workbook contained many sheets. Only the 23 sheets explicitly approved by the user were retained:

`COOH`, `CO`, `CHO`, `COH`, `2CO`, `COCOH`, `CCO`, `CHCO`, `CHCHO`, `CH2CHO`, `O`, `OH`, `CH3CHO`, `CH3CH2O`, `CH3CH2OH`, `CO_free`, `H2`, `O2`, `CO2_free`, `H2O`, `H2O2`, `C2H4`, and `CH4`.

Excluded sheets: `Sheet1`, `Sheet2`, `CH4_ads`, and `CO2_adsorbed`.

For every retained sheet the fixture stores:

- all positive vibrational frequencies in THz;
- the worksheet ZPE and TS values;
- results recalculated with the worksheet's own constants/formulas;
- results recalculated with the website constants.

`CH3CH2OH` uses all 22 modes, as explicitly requested. Its original incomplete worksheet result is retained only as provenance metadata. A case passes when the application reproduces the stored Excel-formula evaluation within `1e-12 eV`. The separately reported website-minus-workbook difference reflects rounded constants and worksheet choices; it is not the independent analytical error.

## 3. Real QE PDOS and orbital-metrics benchmark

Directory: `benchmarks/fixtures/orbital-metrics/qe-real/`  
Manifest: `benchmarks/fixtures/orbital-metrics/qe-real/manifest.json`

Seven user-supplied spin-polarized `projwfc.x` files are used:

| Group | Files | Atom/orbitals | Fermi energy |
|---|---|---|---:|
| C-p | `full.pdos_atm#2(C)_wfc#2(p)` | C atom 2, p | -3.162 eV |
| Cu-pd | `1D_relax.pdos_atm#1(Cu)_wfc#2(p)` and `wfc#3(d)` | Cu atom 1, p+d | -1.6468 eV |
| Ag-pd | `2NCB_Ag.pdos_atm#30(Ag)_wfc#2(p)` and `wfc#3(d)` | Ag atom 30, p+d | -1.894 eV |
| Fe-pd | `2NCB_Fe.pdos_atm#29(Fe)_wfc#2(p)` and `wfc#3(d)` | Fe atom 29, p+d | -1.746 eV |

Point counts are 2460, 2831, 3008, and 2986 respectively. The 54 channel metrics arise from spin-up and spin-down p/d components. Each channel is integrated independently with the trapezoidal rule over the complete grid and from the grid minimum to the supplied Fermi energy. Linear interpolation is used at a Fermi boundary between grid points. Occupancy and centre from the application must match the independent reference calculation within `1e-11`.

## 4. Real QE and VASP Bader benchmark

Directories: `benchmarks/fixtures/bader/`

### Valid VASP case

- Case: `bader-vasp-real-001`
- Files: `ACF.dat` and corrected `CONTCAR`
- 156 atoms: Cu10 S6 O13 F12 N3 C40 H72
- Density convention: valence-only ACF
- Core-electron subtraction: Cu 18, S 10, O 2, F 2, N 2, C 2, H 0
- Maximum coordinate mismatch tolerance: 0.001 Å
- Charge-conservation tolerance: `2e-4 e`

### First QE case

- Case: `bader-qe-real-001`
- Files: `ACF.dat`, `full_scf.in`, and `full.cif`
- 336 atoms: C200 N16 H120
- The benchmark validates SCF atom ordering, ACF mapping, per-atom charge arithmetic, and conservation arithmetic.
- The nonzero summed charge of about `+1.8661 e` is retained as a property of the supplied dataset. It is not presented as a neutral-system physical reference.

### Second QE case

- Case: `bader-qe-real-002`
- Files: `ACF.dat`, `halfc1_scf.in`, and `halfc1.cif`
- 204 atoms: C116 N8 H80
- Core subtraction: C 2, N 2, H 0
- Total charge is approximately `-0.0021 e`, making this the clean neutral QE reference.

### Negative control

`bader-vasp-mismatched-atom-count-001` pairs an ACF file containing 156 atoms with an older CONTCAR containing 152 atoms. Passing means the application rejects the pair before assigning charges to elements.

## 5. QE workflow-generation benchmark

Source structure: real 204-atom `halfc1.cif`.

Eight protocols generate 30 files:

| Protocol | Expected files |
|---|---|
| SCF | `halfc1_scf.in`, submit script |
| Structural relaxation | `halfc1_relax.in`, submit script |
| DOS | SCF, NSCF, `dos.x`, submit script |
| Bands | SCF, band-path NSCF, `bands.x`, submit script, path file (`_path.json`) |
| Charge density | SCF, `pp.x`, submit script |
| Bader | SCF, all-electron `pp.x`, valence `pp.x`, submit script |
| Vibrational D3 | SCF, Hessian, `ph.x`, `dynmat.x`, submit script |
| Vibrational non-D3 | Same five-file package, with D3 Hessian execution skipped |

The 76 rules verify filenames, atom preservation, pseudopotentials, calculation modes, SCF/NSCF occupation defaults, band paths and warnings, `plot_num`, absence of `lsym`, executable order, strict shell behaviour, and absence of `NaN`/`undefined`. Structural relaxation currently means `vc-relax`, including `&IONS` and `&CELL`.

## 6. Preset Intermediate Maker benchmark

Catalyst: real 204-atom `halfc1.cif`. Each template is placed at 1.6, 1.8, and 2.2 Å along a controlled outward direction. This produces 162 placements.

Pathways and stored order:

- NO3 to NH3: `NO3 → NO3H → NO2 → NO2H → NO → NOH → NHO → NHOH → N → NH → NH2 → NH2OH → NH3`
- N2 to NH3: `NNH → NNH2 → NHNH → NHNH2 → NH2NH2 → N → NH → NH2 → NH3`
- CO2 to C2H4: `CO2 → COOH → CO → CO-CO → COH → COCOH → CCO → CHCO → CHCHO → CH2CHO → C2H4`
- CO2 to C2H5OH: the shared sequence through `CH2CHO`, then `CH3CHO → CH3CH2O → CH3CH2OH`
- Alternative C1 route: `CO2 → COOH → CO → CHO`
- HER: `H`
- OER/ORR: `O → OH → OOH`

For every placement the benchmark checks binding distance, rigid preservation of every internal pair distance, outward-axis alignment, finite coordinates, element ordering, and CIF export/reparse. Collision and clearance detectors are tested with deliberate negative controls. Collision counts for a fixed benchmark anchor are recorded but are not interpreted as chemical validity because the user controls site and direction.

## 7. Custom Pathway Designer benchmark

Three synthetic molecule-only CIF uploads are used to simulate multi-file input:

- `CO.cif`: 2 atoms, binding atom 1;
- `OOH.cif`: 3 atoms, binding atom 2;
- `NH3.cif`: 4 atoms, binding atom 1.

The ordered pathway is exported to JSON, imported, re-exported, and required to be byte-for-byte deterministic. It is then applied to two real catalysts: `halfc1` (204 atoms) and `full` (336 atoms), creating six structures. Generated CIFs and the two JSON metadata files are placed into ZIP archives, which are reopened and audited.

For deterministic automation, the benchmark chooses the atom with the largest Cartesian z coordinate as the anchor; in these two fixtures that happens to be H. This choice tests software geometry and portability only and is **not** a claim that H is the chemically correct active site.

Negative controls cover malformed JSON, incorrect format, empty pathway, duplicate labels, invalid binding index, and missing intermediate name.

## 8. End-to-end DOS/PDOS pipeline benchmark

The complete tested chain is raw input → selection → Fermi shift → sum → CSV → DOS Plotter → occupancy/centre.

### QE datasets

The four real QE groups and Fermi energies listed in Section 3 are reused.

### Real VASP datasets

- `VASP-real-spin-001`: real 152-atom lm-resolved DOSCAR plus matching CONTCAR; composition Cu10 S6 O10 F12 N2 C40 H72; 2,001 energy points; Fermi energy -3.3484874 eV. The total-DOS block has five columns and each projected row has 19 columns, establishing a collinear spin-polarized layout.
- `VASP-real-nonspin-001`: real 18-atom lm-resolved DOSCAR plus matching POSCAR; composition Mo12 C6; 2,000 energy points; Fermi energy 12.3955736 eV. The total-DOS block has three columns and each projected row has 10 columns, establishing a non-spin-polarized layout.

Both DOSCAR/structure pairs are stored with SHA-256 checksums. The benchmark verifies spin detection, NEDOS, Fermi-energy extraction, atom count, POSCAR/CONTCAR species mapping, species selection, Fermi subtraction, CSV transfer, plotting, and downstream orbital metrics.

For all six datasets the exported CSV must reproduce every channel exactly in the DOS Plotter and orbital-metrics parser. The benchmark also verifies reusable styles, finite-range fill interpolation, recognizable filenames, and rejection of mixed spin modes or descending energy grids.

### Window integration and display smoothing

Reference: `benchmarks/fixtures/dos-pipeline/vasp-real/integration-reference.json`, re-created with `benchmarks/references/make-dos-integration-reference.py` (NumPy `trapezoid`, pymatgen `Dos.get_smeared_densities` and `Dos.get_gap`). The total-DOS block of each DOSCAR, including VASP's integrated-DOS column, is read by `parseVaspTotalDos`.

| Check | Pass criterion | Result (reference run) |
|---|---|---|
| ∫ total DOS up to E<sub>F</sub> (end point interpolated) | equals NumPy, relative error ≤ 1e-10 | exact to rounding |
| ∫ total DOS up to E<sub>F</sub> vs VASP's integrated DOS at E<sub>F</sub> | within 0.25 %, and the same nearest integer | spin: 531.98 vs 532.00 (532 e); non-spin: 191.80 vs 192.00 (192 e) |
| Window integrals: grid start→E<sub>F</sub>, E<sub>F</sub> ± 1 eV, E<sub>F</sub> − 5 eV→E<sub>F</sub>, E<sub>F</sub>→E<sub>F</sub> + 3 eV | up, \|down\| and sum equal NumPy, relative error ≤ 1e-10 | ≤ 1.1e-15 |
| Cumulative ∫DOS at the end of the grid | equals NumPy full-grid trapezoid | ≤ 4e-16 |
| Gaussian and Lorentzian smoothing, σ = 0.1 eV | area unchanged, relative ≤ 1e-10 | ≤ 7e-16 |
| Gaussian smoothing vs pymatgen (more than 6σ from the grid ends) | within 0.5 % of the peak | 0.15 % and 0.07 % |
| Band gap (absolute DOS threshold 1e-3) | pymatgen gap ± 2 grid steps; metal recognised | 1.211 vs 1.233 eV; metal |

The 14 rules check the bookkeeping of the integration and the smoothing. The difference from VASP's integrated column comes from VASP accumulating its own DOS differently, not from the window rule. The electron counts match standard PBE POTCAR valences for the spin dataset's composition and Mo_sv (14 electrons) for Mo₁₂C₆; no POTCAR is stored with the fixtures, so the count is reported, not imposed.

### DOS Plotter figures: PNG text, overlay, renderer, plot values and legend (23 rules)

| Area | Cases | Pass criterion |
|---|---|---|
| PNG export (4) | 3.3 × 2.5 in at 600 DPI, 6 × 4 in at 300, 7 × 5 in at 150, 6 × 4 in at 72 | pixel size = inches × DPI; same layout as the SVG; 12-px text stays 9 pt |
| Overlay (6) | the real spin DOSCAR | shift and scale change only the drawn copy; peak normalisation gives exactly 1; difference A − A = 0 and A − A/2 = A/2 on all 2,001 points; B interpolated onto A's grid (B = 3 + 2E); a file with negative spin-down drawn like the positive file; short names drop shared words |
| Figure renderer (4) | zoomed and rotated vector output; clipping; peaks; plotted-data CSV | all 2,350 curve and fill points inside the plot box; cuts exactly on the straight segments (90 run ends); the 4 highest maxima equal a brute-force search; 18 curves × 2,001 rows read back exactly as drawn |
| Plot values (7) | occupation and band-centre texts on the real spin DOSCAR | occupation = the window integral (↑, \|↓\|, ↑+↓) for 27 rows; ε and W = the PDOS Analyzer band moments for 18 rows; ↑+↓ = ↑ + ↓ with the occupation-weighted centre; overlay scale undone; linked texts follow the window, hand-edited texts kept; present in SVG/PDF and the CSV header |
| Legend (2) | two 33-letter names differing at the end; 20 entries | shortened to 24 letters, still different, start and end kept; automatic columns fit the width and are shorter than one column |

## 9. Free Energy Diagram Studio benchmark

Four synthetic, auditable datasets contain 21 energy states:

| Case | Format | Purpose |
|---|---|---|
| `single-comma` | CSV | Four-step single path |
| `branched-tab` | TSV | Main and alternative branches |
| `split-merge-semicolon` | Semicolon | Three-way split and merge |
| `unordered-whitespace` | Spaces | Sorting and ignored malformed/header lines |

The 89 rules cover row and energy preservation, branch grouping, sorting, Y padding, tick intervals, automatic connections, canonical connection keys, continuity connectors, legacy configuration migration, multi-plot style propagation, annotation deep-copying, light/dark renderer execution, and PNG dimensions. A 6 x 4 inch export at 300 DPI must equal 1800 x 1200 pixels.

Energy sticks and the rounded-bar symbol are checked on the geometry recorded by the vector (SVG/PDF) writer:
- with sticks on, one stick per state of length 2 × the bar half-width;
- with sticks hidden, no stick of any length (a zero-length line with round caps would leave a dot), and the connecting lines meet at the points;
- one rounded bar per state, 3.6 × 0.84 point sizes and centred on its level, with the lines ending at its rounded ends;
- older settings without the switch still show sticks, and style templates copy the switch;
- the background: colour A and B alternate with one band per step at the chosen width; the gradient's stacked layers composite to a straight fade from full colour to nothing at the chosen height, upward and downward at 30, 60 and 100 % (largest deviation half a layer, 1/96); single bands can be hidden, recoloured (also where there is no band by default) and given their own direction and height while the others keep the general settings; a custom figure colour fills the figure and a plot-area colour exactly the plot box; dark custom colours switch to light text;
- picture resizing from each corner keeps the opposite corner in place (to the 0.01 mm the offset is stored with), follows the drag with the width, keeps the shape, and stays within 3–80 mm;
- each of the four Levels picture buttons draws the expected number of sticks, symbols and rounded bars (one per state, or none) and reads back as the same button; the chosen symbol survives switching styles; saved settings map to the matching button.

## 10. Crystal Structure pipeline benchmark

Four CIFs containing 545 atoms in total are used:

- `triclinic.cif`: two-atom P1 non-orthogonal reference;
- `nacl-symmetry.cif`: symmetry expansion/deduplication reference, producing two Na and one Cl;
- real `halfc1.cif`: 204 atoms;
- real `full.cif`: 336 atoms.

Each structure undergoes a deterministic edit sequence: replace the first element, displace its fractional coordinates by `(0.001, 0.002, 0.003)`, delete the last atom, and add a displaced H atom. Therefore, the final atom count must equal the original while all four edit operations remain observable.

The suite verifies fractional/Cartesian finiteness, cell preservation, lattice and `ibrav` inference, positive k mesh, automatic bond-threshold monotonicity, custom pair rules, periodic minimum-image bonding, CIF round-trip, QE crystal/angstrom conversion, edited species propagation, invalid-input rejection, and timing up to 336 atoms.

## 11. QE Output Studio benchmark

Five output scenarios are used. Three are user-supplied production QE outputs protected by SHA-256 checksums:

- `full_scf.out`: real 352-atom SCF output with 31 SCF iterations and final energy -4296.74159793 Ry;
- `full_relax.out`: real 336-atom fixed-cell relaxation with 171 energy/coordinate records, 2,158 SCF iterations, final energy -4278.31286654 Ry, and final force 0.005299 Ry/Bohr;
- `2NCB_Ag_vcrelax.out`: real 49-atom variable-cell relaxation with 14 ionic snapshots, 134 SCF iterations, 15 energy points, final energy -690.36319702 Ry, final force 0.003586 Ry/Bohr, and final pressure -2.49 kbar;
- `controlled-interrupted-latest`: incomplete vc-relax using Bohr units, a nonconvergence message, and a QE error;
- `controlled-malformed`: text that is not a QE output.

The parser records energy, force, pressure, SCF iterations, convergence, `JOB DONE`, and errors with line numbers. Structure cases test correct selection of `initial`, `latest`, or `final` coordinates, Bohr-to-angstrom conversion, CIF and ATOMIC_POSITIONS export, and invalid-output handling.

The interrupted-run fixer is tested separately: final coordinates and cell replace their original-input blocks while `ecutwfc` and `K_POINTS` remain unchanged. Output-only reconstruction must produce a clean QE input without `NaN` or `undefined`.

**Interrupted real outputs (7 rules):** `full_relax.out` and `2NCB_Ag_vcrelax.out` cut inside the final atoms, before the end marker and inside a middle step, and the vc-relax also inside the final cell. The structure must keep all 336 or 49 atoms, must not be called final, and the restart input must use the same geometry.

## 12. Powder XRD Simulator benchmark

Fixtures: `benchmarks/fixtures/xrd/` (SHA-256 checksums and provenance in `manifest.json`)
Runner: `benchmarks/scripts/run-xrd-benchmark.js`

The simulator uses the kinematic ideal-powder model (the model in `XRD_VALIDATION.md`). Three independent references are used:

| Reference | Cases | What is checked | Tolerance |
|---|---|---|---|
| NIST SRM 640c (certificate) | Si, a = 5.4311946 Å, Cu Kα₁ | 11 line positions 111…533; forbidden 200 and 222 absent; multiplicities of 111 (8), 311 (24), 511/333 (32) | 0.0002° 2θ |
| pymatgen 2026.10.24 `XRDCalculator` | rutile TiO₂, monoclinic ZrO₂, disordered Cu₀.₅Au₀.₅, CeO₂, corundum Al₂O₃, ZnO; 204 peaks ≥ 1 % | position and relative intensity of every peak (λ = 1.5405929 Å, 2θ 10–120°, no thermal or anomalous terms, as in pymatgen) | 0.005° 2θ and 1.0 % of the strongest peak |
| NIST SRM 674a (measured) | CeO₂ (3 lines), ZnO (6 lines) | relative integrated intensities with Cu Kα, f′/f″, graphite monochromator 2θm = 26.6° and literature B values | 2.0 points (CeO₂), 3.5 points (ZnO) |

The tolerances are the limits already used by `test/xrd.test.js`, set during development before this suite existed. The structure CIFs were written by pymatgen for standard reference structures. Silicon is built in the runner from the certified lattice parameter.

The pymatgen comparison checks an independent implementation of the same model. The NIST SRM 674a comparison checks against measured data, so it also contains sample effects (texture, micro-absorption, extinction, particle statistics) that an ideal-powder calculation does not model. The full measured tables, including Cr₂O₃, rutile and corundum where deviations reach about 13 points on some lines, are reported descriptively in `XRD_VALIDATION.md` and are not pass/fail units here.

## 13. Structure Image Studio benchmark — figure files and model

Runner: `benchmarks/scripts/run-image-export-benchmark.js` (all inputs are generated in the runner)

The exported image files are read back with readers written in the runner: zlib's CRC-32 and inflate for PNG, and a separate TIFF reader with a libtiff-style LZW decoder and predictor. The encoder's own helpers are not used to judge it.

| Area | Cases | Pass criterion |
|---|---|---|
| PNG resolution | 72, 150, 300, 600, 1200 DPI; re-saving | exactly one pHYs chunk with the requested DPI (±0.02); every chunk CRC valid; pixel data unchanged |
| JPEG resolution | 72, 300, 600, 1200 DPI; with and without an existing JFIF header | density stored in dots per inch; header added when missing |
| TIFF | flat 64×64, gradient 300×200, random-noise 257×129 (forces LZW table resets), transparent 160×160; each as LZW RGB, LZW RGBA and uncompressed RGB | width, height, 8-bit samples, 600 DPI in inches, and every pixel decoded exactly |
| Print sizes | single (8.3 cm), 1.5 (12 cm), double (17.1 cm) column and slide (25.4 cm, 16:9) at 300 and 600 DPI | pixel size = round(cm / 2.54 × DPI) |
| Surface slabs | NaCl (cubic), rutile (tetragonal), ZnO-type (hexagonal), each for (100), (110), (111), (211), (001) | same cell volume and atom count as bulk; surface vectors perpendicular to the plane normal (< 1e-9 Å); stacking height and layer spacing equal to d(hkl) from the reciprocal lattice (< 1e-9 Å) |
| Values files | Bader `ACF.dat`, plain column, word and `#` headings, atom number (+ element) + value, commas, missing atoms, a file without numbers | expected value per atom; the CHARGE column taken from `ACF.dat`; the file without numbers rejected |

**Element key (6 rules):** boxes keep their place and size relative to the picture at 1,000 px and 3,543 px; a row runs left to right and a column top to bottom inside the frame without overlap; the ball size follows the atoms (radius in Å × px per Å, the same fraction of the frame at any size); the Figure Maker key keeps only known elements, one ball and one symbol each, as one group, in a row or a column.

In a separate one-off check during development, the TIFF files were also opened with Pillow, an independent image library. It read the size, DPI and LZW compression correctly and decoded every pixel identically, both for RGB and RGBA. WebGL rendering is outside this headless suite.

## 14. Free Energy Diagram Studio — electrochemistry (computational hydrogen electrode)

Runner: `benchmarks/scripts/run-free-energy-electrochem-benchmark.js` (all inputs are declared in the runner)

The Reaction tab shifts every state by N·eU (N = H⁺/e⁻ pairs transferred so far) and reports the limiting potential U<sub>L</sub>, the overpotential η and the potential-determining step (Nørskov et al., J. Phys. Chem. B 108 (2004) 17886).

| Area | Cases | Pass criterion |
|---|---|---|
| OER, Man et al., ChemCatChem 3 (2011) 1159 | ideal catalyst (four 1.23 eV steps); scaling optimum ΔG<sub>HOO*</sub> − ΔG<sub>HO*</sub> = 3.2 eV for three ΔG<sub>HO*</sub>; an O*-limited case | U<sub>L</sub> = 1.23 V and η = 0; η = 0.37 V; η = 0.77 V (all to 1e-9) |
| ORR | four-step ladder | U<sub>L</sub> = 0.82 V, η = 0.41 V, PDS O₂ → *OOH; at U = U<sub>L</sub> every electrochemical step is downhill or flat and the PDS is exactly flat |
| HER | ΔG<sub>H*</sub> on both sides of the volcano | η = \|ΔG<sub>H*</sub>\| |
| Chemical and multi-electron steps | an uphill CO desorption; a 2 H⁺/e⁻ step | a chemical step does not set U<sub>L</sub> but is reported; a 2-electron step is compared per electron and shifts by 2eU |
| Potential scales | RHE and SHE at pH 0–14 | k<sub>B</sub>T ln10 / e = 0.059160 V at 298.15 K; U<sub>SHE</sub> and the equivalent U<sub>RHE</sub> give the same diagram |
| Independent check | 200 random pathways | the closed-form U<sub>L</sub> equals a bisection search for the potential at which every electrochemical step becomes downhill |
| Presets | OER, ORR (4e and 2e), HER, CO₂ → CO / HCOOH / CH₃OH / CH₄, CO → C₂H₄, NRR | number of H⁺/e⁻ pairs and the equilibrium potentials used |
| Paths | a main path and a side branch | longest branch is the main path; the side branch follows the main path up to where it starts |

## 15. Free Energy Diagram Studio — ΔG builder, state labels and file formats

Runner: `benchmarks/scripts/run-free-energy-builder-benchmark.js`

The ΔG builder turns DFT total energies into free energies: G(state) = E(surface + adsorbates) + correction + Σ G(gas) + (H<sub>max</sub> − H<sub>state</sub>) · ½ G(H₂), and ΔG is taken relative to a reference state. The chemistry of every state is read from its label (`*COOH`, `CO2 + *`, `*O + C2H4`). The expected hydrogen counts, gas terms, electrons per step and directions are written out by hand in the runner, independently of the label reader.

| Area | Cases | Pass criterion |
|---|---|---|
| CHE bookkeeping | 200 seeded random pathways of seven kinds (OER, ORR, CO₂ → CO, CO₂ → HCOOH, CO₂ → CH₄, NRR, HER) with random surface, gas, correction and target ΔG values | every chosen ΔG recovered from the total energies (≤ 1e-8 eV); gas-only states equal the independent sum of their parts; H⁺/e⁻ pairs per step (including chemical steps) and reduction/oxidation as written out |
| Atom-balance check | every single-label mutation that removes a heavy atom or a heavy gas from one state; the seven balanced pathways | every broken label reported; no false alarm on balanced pathways |
| Real QE output | the 49-atom vc-relax output in `fixtures/qe-output/real/` | energy = last “! total energy” × 13.605693122994 eV/Ry (CODATA 2018); composition equal to an independent reading of the final ATOMIC_POSITIONS block; converged run recognised |
| Chemical text | 15 labels (CO₂, C₂H₄, Fe(OH)₂, H⁺ + e⁻, SO₄²⁻, explicit `_{}` and `^{}`, escapes, step numbers) | sub- and superscripts exactly as expected |
| Free-energy CSV | original three columns, older and named headers in any order, quoted labels, electrons column, labels with spaces, comments and broken lines | rows as expected; rows written by the data table read back unchanged |
| CIF with Cartesian coordinates | CO, OOH and NH₃ molecule files; 100 random triclinic cells | atoms at the given positions (< 1e-9 Å); Cartesian → fractional → Cartesian round trip (< 1e-9) |

Mutation check during development: dropping the ½ in ½ G(H₂), ignoring the reference state, or switching off the balance check each makes the suite fail.

## 16. Structure file formats and conversion

Runner: `benchmarks/scripts/run-structure-formats-benchmark.js`  
External reference: `benchmarks/fixtures/structure-formats/ase/` (files and `reference.json`, SHA-256 protected), re-created with `benchmarks/references/make-structure-format-fixtures.py` (ASE 3.29.0)

The tools read CIF, POSCAR/CONTCAR, pw.x input and output, XSF, XYZ/extended XYZ and MOL/SDF into one model, and the Save-as window writes six of them (`src/lib/structureFormats.js`). The reference values for the ASE files are what ASE reads back from the file it wrote, so they describe the file itself and not the structure before writing.

| Area | Cases | Pass criterion |
|---|---|---|
| Files written by ASE | rutile, corundum, monoclinic ZrO₂, a random triclinic cell and a Pt(111) slab (two fixed layers, one atom fixed in z only, forces) as POSCAR, pw.x input, XSF, extended XYZ and CIF; ethanol and benzene as XYZ, XSF and extended XYZ (31 files) | same elements in the same order; cell and positions ≤ 1e-6 Å (CIF: same volume and six nearest-neighbour distances per atom ≤ 5e-4 Å, as ASE writes 6-digit fractions); fixed-atom flags identical; forces ≤ 1e-6 eV/Å |
| Real pw.x outputs | `full_scf.out` (352 atoms), `full_relax.out` (336), `2NCB_Ag_vcrelax.out` (49), read by ASE | geometry ≤ 1e-5 Å (the output prints the cell to 6 decimals in alat); forces of the last step ≤ 1e-4 eV/Å (largest found 2e-9) |
| Round trips | 17 structures: the real CONTCAR, POSCAR, pw.x input and output, two CIFs, the ASE set and three molecule CIFs, each written in every format and read back | ≤ 1e-7 Å (MOL ≤ 1e-4 Å, 4 decimals); CIF compared without orientation (cell volume and neighbour distances ≤ 1e-6 Å); POSCAR compared after its grouping by element; molecules compared with their vacuum box |
| pw.x lattices | all 20 `ibrav` values (1, 2, 3, −3, 4, 5, −5, 6, 7, 8, 9, −9, 91, 10, 11, 12, −12, 13, −13, 14), 10 random cells each | exactly the primitive vectors of the pw.x documentation (INPUT_PW; −13 as defined since QE 6.4.1) ≤ 1e-9 Å; the conventional cell is a whole-number combination of them, with |det| = number of lattice points; the same cell from `A, B, C, cosAB, cosAC, cosBC` |
| Units | POSCAR negative scale (volume) and per-axis scale; pw.x positions in alat, bohr, angstrom and crystal; `CELL_PARAMETERS bohr`; XSF forces in Ha/Å | bohr = 0.529177210903 Å and Hartree = 27.211386245988 eV (CODATA 2018), exact to 1e-12 |
| Detection | 38 files (real and ASE) uploaded under the name `upload.txt` | format recognised from the contents |
| Rejections | 11 broken files: VASP 4 without names, zero-volume cell, `crystal_sg`, `celldm` together with `A`, `ibrav = 0` without a cell, too few rows (pw.x, XYZ, XSF, MOL), an unknown element, a text file | rejected with a readable message (never a programming error) |
| Save-as loss list | every source and format: fixed atoms, forces, MOL bonds with orders, species labels, unit cell (144 feature × format pairs); symmetry and partial occupancies | a feature is reported lost exactly when it does not survive writing and reading back |
| Molecules | five molecules, vacuum 0, 5, 7.5 and 12 Å; 50 random placements cut by the edges of random cells; rock-salt NaCl | box = molecule size + 2 × vacuum with the molecule centred; MOL keeps every interatomic distance (≤ 1e-3 Å) and every bond; the bonds of an endless network across the cell edge are counted and reported |

In a separate one-off check during development, it was also tested the other way round. Files written by this tool for five structures were read back by ASE 3.29: the Pt slab with fixed atoms and forces, the triclinic cell, corundum, the real CONTCAR and a real pw.x input. Each was written as POSCAR, pw.x input, XSF, extended XYZ and CIF. ASE found the same elements and order and the same cell and positions (≤ 5e-9 Å; CIF ≤ 1e-6 in volume and fractions). It also found identical fixed-atom flags and the same forces (≤ 2e-9 eV/Å).

Mutation check during development: each of these planted bugs makes the suite fail:
- an equivalent but different `ibrav = −3` basis;
- XSF forces left in Ha/Å;
- the POSCAR volume scale used as a length;
- the "forces lost" line removed;
- MOL keeping bonds across the cell edge;
- ASE's `move_mask` ignored.

## 17. Band-structure k-paths and the pw.x cell

Runner: `benchmarks/scripts/run-band-path-benchmark.js`  
External reference: `benchmarks/fixtures/band-paths/cells.json` and `reference.json`, re-created with `benchmarks/references/make-band-path-reference.py` (ASE 3.29, which implements Setyawan & Curtarolo, *Comput. Mater. Sci.* 49, 299 (2010))

| Area | Cases | Pass criterion |
|---|---|---|
| Lattice and variant | 299 cells: all 21 lattice variants, rotated cells, non-reduced bases, every pw.x `ibrav` | the same lattice type and variant as ASE |
| Special points and path | every special point of every cell | the same path; each point at the same distance from Γ as ASE's (points are compared by |k| because equivalent bases differ) |
| Generated inputs | 15 crystals, 10 of them centred (`fixtures/band-paths/centred/`) | one atom per site of the pw.x primitive cell, nearest-neighbour distances kept, `K_POINTS crystal_b` in the input's own reciprocal basis, the path stated with its source, folded cells warned |
| Cell choice | centred crystals before and after one atom is replaced | the primitive cell only while every copy matches; an edited crystal keeps all atoms and refuses the primitive cell |
| SeeK-path 2.2.2 (9 rules) | six-atom rutile TiO₂, four primitive lattices, pyrite, FCC and BCC points; 215 space groups (orthorhombic to cubic) | the same segments and points up to one lattice operation; missing segments reported for exactly the space groups for which SeeK-path adds them (210 agree; 79, 80, 82, 87 and 88 also report Σ–Y, which is in the Setyawan–Curtarolo path but not in SeeK-path's) |
| Path file | TiO₂ | nine segments whose end rows are the path vertices |

The SeeK-path reference `seekpath.json` is made by `benchmarks/references/make-seekpath-reference.py`. The suite checks reciprocal geometry, not band energies.

62 rules. Mutation check during development: five planted bugs each made the suite fail.

## 18. Surface & Molecule Builder

Runner: `benchmarks/scripts/run-structure-builder-benchmark.js`  
External references: `benchmarks/fixtures/builder/slab-reference.json` (ASE 3.29 `ase.build.surface`), `symmetry-reference.json` (spglib 2, symprec 1e-3 Å), `hetero-reference.json` (pymatgen `ZSLGenerator`), re-created with the `make-builder-*.py` scripts

| Area | Cases | Pass criterion |
|---|---|---|
| Slabs | 77 (h k l) of 24 crystals: fcc, bcc, hcp metals, diamond, zincblende, rocksalt, fluorite, perovskite, rutile, anatase, corundum, wurtzite, graphite, MoS₂, h-BN, cuprite | surface cell a, b, γ and spacing d ≤ 1e-6; the atoms of one oriented cell ≤ 1e-4 Å; every interatomic distance of a three-repeat slab ≤ 1e-4 Å. For a left-handed surface basis ASE returns the mirror image; the builder keeps the crystal's handedness, and the comparison allows for it |
| Terminations | SrTiO₃(001), NaCl(111), CaF₂(111), MgO(001), Cu(111); symmetric slab; fixed planes; vacuum | the known terminations and Tasker types; the requested vacuum is the perpendicular gap |
| Space groups | 40 crystals (builder, XRD and band-path fixtures) | the same space-group number and number of operations as spglib |
| Impose symmetry | 8 crystals with ±2 mÅ random displacements | lower symmetry at 1e-5 Å, the right group at 0.02 Å, and after imposing it holds at 1e-5 Å with shifts < 0.01 Å |
| Molecules | 33 library molecules with known point groups; 6 experimental geometries; all force-field molecules | the known point group; bond lengths and angles as stated (≤ 1e-4 Å, 1e-3°); force-field bond lengths within −15 % (single) / −30 % (multiple) and +15 % of the covalent-radius sums |
| Clusters and passivation | atom-centred Si spheres of 4.6, 5.6 and 7.2 Å; a graphene flake; Si(100) and Si(111); GaAs(001); rutile TiO₂(110) | Si₂₉H₃₆, Si₃₅H₃₆, Si₈₇H₇₆ with Si–H 1.48 Å and no H–H below 1.4 Å; coronene C₂₄H₁₂; dihydride and monohydride; charges 1.25 and 0.75; OH on Ti and H on O |
| Heterostructures | 8 interfaces (graphene/h-BN, Ni and Cu(111)/graphene, MoS₂/graphene, Pt and Au(111)/MoS₂, SrTiO₃/Si(001), TiO₂(110)/SrTiO₃) with pymatgen's tolerances; graphene/h-BN; twisted bilayer graphene | the same smallest coincidence cell as pymatgen; 1.62 % mismatch; the commensurate angles 21.79° and 13.17° without strain |
| Ordered structures (21 rules) | six partly occupied crystals (Cu–Au, Cu₃Au, Fe–Cr, NaCl and TiO₂ with vacancies, (Zn,Mg)O) and a ternary alloy in cells of 1 to 4 units (`fixtures/ordered-structures/`) | the number of arrangements, of different crystals and the size of every group equal pymatgen `StructureMatcher` (`make-ordered-structure-reference.py`) |
| Editing and sites | supercell matrix, vacuum, copy/paste across the cell edge, merging, delete, bond breaking; Pt(111), Cu(100), Ru(0001) | atom counts and volumes; no clashes; the textbook numbers of top, bridge and hollow sites |

378 rules. Force-field molecule geometries are starting points, not reference data. Writing this suite found one bug (wrong stacking at the top of thicker slabs), which was fixed before release.

## 19. Measure & scale tools of the 3D viewers

Runner: `benchmarks/scripts/run-view-tools-benchmark.js`  
External reference: `benchmarks/fixtures/builder/measurement-reference.json`, re-created with `benchmarks/references/make-measurement-reference.py` (ASE 3.29 `get_distance`, `get_angle`, `get_dihedral`)

| Area | Cases | Pass criterion |
|---|---|---|
| Measurements | 2×2×1 supercells of 24 crystals with atoms displaced by about 0.08 Å (so the nearest image is never a tie): 288 distances with and 288 without the minimum-image convention, 192 angles, 192 dihedrals | ≤ 1e-6 Å and ≤ 1e-6°, dihedral sign included |
| Known geometry | water, methane, CO₂, benzene; mirror-image twists; a hexagonal cell where rounding fractional differences misses the nearest image | the stated values; opposite signs; the true nearest image |
| Scale bar | lens formula; 3° orthographic lens against the 45° and 40° perspective views; all zoom levels | the same pixels per ångström; depth error under 2 % for an atom 10 Å in front of the centre; bars of 1, 2 or 5 × 10ⁿ Å, 40–120 px wide |
| Ruler | all zoom levels | ticks 7–36 px apart, numbered at 0.5, 1, 5, 10, 50, 100 … Å |

112 rules. This suite found two bugs, both fixed: the nearest image in skewed cells, and the sign of dihedral angles. The drawing on the screen (overlay, ruler dragging, snapping to atoms) is checked in the browser, not by this suite.

## 20. Undo / redo and project files

Runner: `benchmarks/scripts/run-undo-project-benchmark.js`  
Reference: an independent history model written out in the runner

| Area | Cases | Pass criterion |
|---|---|---|
| Random walk | 400 random edits, undos and redos, with limits of 100 and 8 steps | state, can-undo and can-redo equal the reference history after every step |
| Stack rules | unchanged state, restore, new edit after undo, the step limit, debounced edits, copies | as specified |
| Project files | all six tools: nested data with Unicode and extreme numbers | exact round trip; the file states format, tool, version and date; every other tool refuses it and names the right one |
| Other files | older Gallery, Free Energy and Image Studio formats; non-JSON, foreign JSON, empty and cut-off files | named or refused with a readable message |
| Builder project | a Pt(111) slab (fixed atoms, a hidden bond, a PubChem source, a measurement) and a water molecule in two windows | positions and cell bit-for-bit; everything else kept; the same pw.x input written before and after; the first single-structure format still opens |

43 rules (the project files of the PDOS Analyzer included, and a check that redo still works after a redraw changes the order of the saved keys). What each page stores in its snapshots, and the buttons and keys, are checked in the browser, not by this suite.

## 21. Free energies from a reaction and output files (batch)

Runner: `benchmarks/scripts/run-free-energy-batch-benchmark.js`  
External reference: `benchmarks/fixtures/free-energy-batch/energy-reference.json`, re-created with `benchmarks/references/make-free-energy-batch-reference.py` (ASE 3.29 reading of the real outputs)

| Area | Cases | Pass criterion |
|---|---|---|
| Reaction text (25 rules) | equivalent spellings (`∗`, subscripts, `H⁺ + e⁻`, `→`, `=>`, `=`) and broken reactions | the same states, molecules and electrons; broken reactions refused with a readable reason |
| Free energies (29 rules) | nine mechanisms × 25 random catalysts; branched networks | ΔG of every state equals the independent state-label engine and the formula written out in the runner (≤ 1e-9 eV); each branch equals its separate linear path (≤ 1e-12 eV) |
| Identities | closed cycles; OER on 50 random catalysts; the ideal OER catalyst; ORR as reversed OER; HER; a constant energy shift | OER steps add up to 4.92 eV, U<sub>eq</sub> = 1.23 V; η = 0 for the ideal catalyst; ORR steps opposite to OER; U<sub>eq</sub>(HER) = 0 V; nothing changes under a shift |
| File names (11 rules) | 600 catalysts with awkward names in six folder layouts, QE and VASP endings (14,436 names) | every file matched to the right catalyst and state |
| Energies from files (26 rules) | three real pw.x outputs, two made-up OUTCARs in VASP's layout, controlled OUTCAR, OSZICAR and vasprun.xml | final energy equals ASE (≤ 1e-8 Ry or eV); convergence flag and atoms read |
| Whole run and master file (12 rules) | 2,400 output files → table → master CSV and Excel → reopened; a workbook written by a spreadsheet program | 599 complete catalysts: ΔG and U<sub>L</sub> equal the energies written into the files (≤ 1e-6 eV); the master files give the same results |

103 rules; the largest energy error in the reference run is 1.3e-8 eV. The suite checks the computational-hydrogen-electrode bookkeeping and file handling, not the DFT energies or the free-energy corrections themselves.

## 22. Data Plotter — curve fitting (NIST StRD), statistics, analysis, recipes and the text engine

Runner: `benchmarks/scripts/run-data-plotter-benchmark.js`  
External references: `benchmarks/fixtures/data-plotter/nist-strd.json` (NIST/ITL Statistical Reference Datasets, Nonlinear Regression: certified parameters, standard deviations and residual sums of squares); `benchmarks/fixtures/data-plotter/scipy-stats.json` (SciPy 1.18 / NumPy results for the statistics and spline cases, generated once and stored); `pandas-transforms.json` (pandas 3.0.5 / NumPy 2.5.3 group-by, pivot, melt, sort, robust z and filter results on seeded synthetic data); `sklearn-metrics.json` (scikit-learn 1.9.1 / SciPy 1.18.1 / NumPy 2.5.3 metrics, `curve_fit` of a two-input model, a 300 × 300 formula grid and an independent Mulberry32 stream); `matplotlib-colormaps.json` (matplotlib 3.11.2 Blues and RdBu_r)

| Area | Cases | Pass criterion |
|---|---|---|
| NIST StRD (20 rules) | Misra1a (14 points, y = b1(1 − e<sup>−b2·x</sup>)) and DanWood (6 points, y = b1·x<sup>b2</sup>), each from both NIST starting points | parameters and standard deviations equal the certified values to 6 significant figures; residual sum of squares to 8 |
| Built-in models (8 rules) | exact Gaussian, Lorentzian, pseudo-Voigt, exponential decay and Arrhenius data | parameters recovered (\|Δ\| < 1e-6; E<sub>a</sub> to 1e-9 eV); R² = 1 |
| Linear least squares (3 rules) | 10-point line; a cubic at x = 100–115 | slope, intercept and standard errors equal the closed form; cubic coefficients exact (centred, scaled solve) |
| Processing (7 rules) | Savitzky–Golay on a cubic, ∫x², partial-range integral, d(x²)/dx, two Gaussian peaks, a background under a peak | exact or within the stated tolerance (FWHM within 2 %, baseline within 1e-3) |
| Import (4 rules) | CSV with units in the header, whitespace with comments, semicolons with a decimal comma; a data row with a unit-like word (V = vanadium) | separator, names, units and values read correctly; the row stays data |
| Uncertainty bands (7 rules) | Student-t critical values (0.90–0.99, 1–30 degrees of freedom); confidence and prediction band of an 8-point straight line at three x | t to 1e-4 of the tables; bands equal t·s·√(1/n + (x₀ − x̄)²/S<sub>xx</sub>) (and 1 + … for prediction) to 1e-7 relative |
| Several peaks (1 rule) | two overlapping Gaussians on a background, automatic start values | all seven parameters to 1e-6 relative |
| Global fit (3 rules) | two exponential decays sharing τ | shared τ and both amplitudes to 1e-8; degrees of freedom count the shared parameter once |
| Statistics (7 rules) | Welch, pooled, paired and one-sample t-tests with 95 % CI; one-way ANOVA (3 groups); Pearson r; mean, SD, SEM and quartiles | equal to SciPy / NumPy to 1e-9 relative |
| Interpolation (2 rules) | natural cubic spline and PCHIP on an uneven 6-point set | equal to SciPy `CubicSpline(bc_type='natural')` and `PchipInterpolator` to 1e-9 relative |
| Formulas (3 rules) | `mean`, `std`, `cumsum`, `diff`; `if()` with a reference to another sheet; bare and `quoted` names with `residual()` and `abs_error()` | exact |
| Sheet transforms (8 rules) | group-by in a custom category order (mean, SD n − 1, count, min, max, sum, median), two-key groups with shares, pivot (mean), melt with the common prefix removed, custom-order stable sort, robust z (1.4826 · MAD), row filters with names, text and `isin()` | equal to pandas (numbers to 1e-12) |
| Metrics, fits, grids (8 rules) | R², MAE, RMSE, Pearson r, residual mean / SD, max \|error\|; Spearman ρ with ties; count within ±0.2 at the edge; two-input model b·e<sup>a·u·v²</sup>; 300 × 300 formula grid; seeded jitter | equal to scikit-learn / SciPy / NumPy (parameters to 1e-6, standard errors to 1e-4 relative); grid in under 200 ms; Mulberry32(42) stream identical |
| Text objects and colour maps (4 rules) | 500 rotated multi-line texts; Blues and RdBu_r at 41 points | outlines and line anchors exact to 1e-9 pt; colours within rounding of matplotlib's 256-entry tables |
| Figure recipes (34 rules) | the study colours; all 24 recipes from synthetic data; T04 metrics and metal order, T11 best-model wins, T15 95 % threshold, T21 fitted curve | colours exact; every recipe builds, draws and leaves the data sheets unchanged; numbers equal independent computations (y = 0.74·e<sup>0.58x</sup> recovered) |
| General and saved recipes (47 rules) | 23 recipes built from columns with meaningless names in the Neutral style; 24 recipe results saved as recipes and rebuilt from renamed columns | the same computed numbers; the same graphs, with the user's change kept |
| Schematic, templates, presets, polish (17 rules) | schematic shapes in cm and energy-box rows; templates; presets after a JSON round trip; journal style; gradient bands at 25/50/100 % reach; three formula grids; crowded point labels; align and distribute; the rebuild fingerprint | exact positions (1 cm = 72/2.54 pt); no data kept and unchanged when re-applied; identical rebuilt figures; size kept; opacity on the linear ramp (1e-9); identical after load; no overlaps; equal edges and gaps; changes only with the data |
| Text engine (10 rules) | all 322 symbol commands in PDF; every palette entry; six common labels; stacked and nested scripts | every symbol printed (font, near character or drawn); no parse problems; drawn exactly as the old engine; scripts stacked at the same x, nested ones smaller and placed from their own base |

193 rules; in the reference run the largest relative deviation from the NIST certified values is 2.8e-10 in the parameters and 1.3e-9 in their standard deviations, from SciPy 5e-14, and the largest error on exact synthetic data 4.4e-16. The suite checks the numerical methods and that recipes compute the right numbers, not whether a chosen model or figure suits a user's data.

## 23. Figure Maker — layouts, building blocks, pictures, export and journal checks

Runner: `benchmarks/scripts/run-figure-maker-benchmark.js`  
Evidence class: synthetic controls only (no user files). Journal numbers are taken from the publishers' figure guides linked in `src/lib/figureExport.js` (Nature research figure guide, ACS author guidelines, RSC figures and graphics, Elsevier artwork sizing); the Wiley and Science presets are marked approximate.

| Area | Cases | Pass criterion |
|---|---|---|
| Layouts (3 rules) | 14 preset layouts + a custom 3 × 4 grid on 4 page sizes (8.9 × 6.7 to 21 × 29.7 cm) with 3 gap/margin settings (180 layouts); 1 × 2 on 17.8 cm; an impossible gap | every panel inside the margins, no overlaps, every grid cell used; 8.75 cm panels at x = 9.05 cm; refused with a message |
| Panel letters (4 rules) | 2 × 3 panels by rows and by columns; 7 letter styles at the 1st, 2nd, 26th and 27th panel; a panel's own letter | exact strings (a…f; z, aa; xxvi, xxvii) |
| Building blocks (4 rules) | all 205 pieces with default settings; 2,132 snap points under 4 turn/flip combinations | every piece draws; snap points inside the piece; each point equals the rigid transform to 1e-9 cm |
| Pictures (11 rules) | 2048 × 1536 px picture fitted, filled, cropped; calibration 2048 px = 10 µm with 1 µm and 500 nm bars, picture enlarged × 2; invalid calibrations; true-size placement of 4 graph sizes; a re-sent graph; the send inbox | 8 × 6 cm centred; crop 0.75 / 0.125; bars 0.8 / 0.4 / 0.8 cm; 3 refusals; true size or shrunk keeping the shape; place and width kept, height from the new shape; one copy per graph |
| Export (5 rules) | 16 journal widths × 300 / 600 / 1200 dpi; SVG and PDF page size; a graph and text in SVG | pixels = cm × dpi / 2.54 (rounded); SVG width/height and PDF MediaBox equal the page in points; graph embedded as SVG; text kept as text |
| Journal checks (3 rules) | 61 planted problems (text, lines, dpi, outside, missing picture, shrunk graph, font, width, height) across 7 presets; 17 clean figures at every journal width | every problem reported as a warning or error; no warnings on clean figures; nearest width offered as a fix |
| Project file and undo (5 rules) | `.pkfig` with layout, picture, link, text, pieces and export settings; a template; 5 bad files; duplicate ids; 500 random edits, undos and redos (30-step limit) | byte-identical round trip; template without pictures; each bad file refused with a readable message; ids repaired; history matches a reference model |

55 rules (the table lists the main groups; the others cover diagrams, editing, structures, the Brillouin zone, vector PDF, colour vision and source data); in the reference run the largest geometry error (snap points and layouts) is 1.3e-15 cm. The suite checks the arithmetic and rules of the Figure Maker, not how a figure looks on screen (checked in the browser) or whether a journal's current guide still gives the same numbers.

## 24. Move tools of the 3D viewers — rotate, flip, mirror and align

Runner: `benchmarks/scripts/run-transform-benchmark.js`  
External reference: `benchmarks/fixtures/transform/reference.json`, made by `benchmarks/references/make-transform-reference.py` with ASE 3.29 and NumPy from two real structures (the VASP benchmark CONTCAR, 152 atoms, and POSCAR, 18 atoms) and fixed random subsets of their atoms.

| Area | Cases | Pass criterion |
|---|---|---|
| Against ASE / NumPy (6 rules) | rotate about an axis through a point (ASE `Atoms.rotate`), 180° turn, mirror in a plane holding the axis, mirror in the plane ⟂ the axis (NumPy Householder reflection), move along the axis, align a bond with the axis (`Atoms.rotate(a, v)`); 4 cases each on the two structures | every moved position within 1e-9 Å of the reference |
| Invariants (6 rules) | the same 24 operations | distances inside the moved group kept, atoms outside it unmoved, handedness kept by turns and moves and reversed by mirrors |
| Identities (4 rules) | a turn and its inverse; two 180° turns; two mirrors ∥; two mirrors ⟂ | the start positions back |
| Axes (2 rules) | an axis from two atoms; a plane normal from three atoms | direction from the first atom through the second; perpendicular to the plane through the centre of the three |
| Mouse (3 rules) | trackball drag right and up; axis drag with Shift | the side facing the user turns the way of the drag (0.5° per pixel); left/right only, 18.5° snapped to 15° |

21 rules; in the reference run the largest position difference from ASE is 4.4e-15 Å and the largest change of a distance inside a moved group 5.3e-15 Å. The suite checks the geometry of the tools, not how they behave on screen.

## 25. PDOS Analyzer — structure, picking and band analysis

Runner: `benchmarks/scripts/run-pdos-visual-benchmark.js`  
External reference: `benchmarks/fixtures/pdos-visual/reference.json`, made by `benchmarks/references/make-pdos-visual-reference.py` (seed 20261129) with ASE 3.30 (`write`, `neighbor_list`), spglib 2.8 (`equivalent_atoms`, symprec 1e-2) and NumPy/SciPy, from synthetic cells and curves and files already in the repository (the real VASP DOSCAR/POSCAR/CONTCAR sets and a real pw.x input). No user data.

| Area | Cases | Pass criterion |
|---|---|---|
| Structure files (15 rules) | rutile, corundum, monoclinic ZrO<sub>2</sub>, a skewed triclinic cell and a Pt(111) slab, each written by ASE as POSCAR, pw.x input and CIF | same atom count and elements; every position within 1e-6 Å of ASE's at the nearest periodic image |
| Matching (6 rules) | real POSCAR (18) and CONTCAR (152) against their DOSCARs; a POSCAR of another calculation; a real 336-atom pw.x input against a QE PDOS file; an input with the wrong element at atom 30; a symmetry-expanded CIF | matches give every ion its element; mismatches refused with a message naming the problem; CIF carries the atom-order warning |
| Within X Å (6 rules) | 16 queries on each of six cells (four ASE cells, the real 152-atom CONTCAR, a triclinic cell with γ = 20°), radii 1.2, 2.1, 3.0 and 4.6 Å, centre excluded | the same neighbours as ASE `neighbor_list` (581 in total) and the same distances within 1e-9 Å |
| Symmetry (4 rules) | rutile (136), corundum (167), ZrO<sub>2</sub> (14), Pt(111) slab (164) | same space group and the same equivalent sites for every atom as spglib |
| Band moments (2 rules) | 8 synthetic curves × 4 windows on uneven grids with mirrored spin-down; d bands of all 18 ions of a real non-spin DOSCAR in three windows | area, centre ε, width W and the part below E<sub>ref</sub> within 1e-9 of NumPy/SciPy |
| Pipeline (10 rules) | the real non-spin (6 ions) and spin (51 ions) DOSCAR sets | indexed sums equal the original sums exactly; s + p + d equals the total; per-atom files reloaded in the DOS Plotter add up to the cumulative curve; the cumulative CSV reloads with its title, columns and labels; `selection.json` restores the atoms, orbitals, groups, spin view and E<sub>ref</sub>; 20 random picks in a 2×2×1 supercell map back to their atoms |

| Project files (4 rules) | the real non-spin and spin DOSCAR sets; a settings-only project; foreign files | a `.pkpdos` project reopens with the same settings, byte-identical data files and identical summed curves; settings-only keeps every setting and names its data files; other tools' projects, other JSON and ZIPs without `project.json` refused |
| Ease of use (4 rules) | three real pw.x outputs (scf, relax, vc-relax); the real 49-atom 2NCB-Ag cell; a saved group set | E<sub>F</sub> = the last "the Fermi energy is" value of each file; the scf value is chosen over relax; "Ag + neighbours" within 2.6 Å equals a brute-force periodic distance search; a group set fits its own structure and is refused when a grouped atom is another element |

51 rules; in the reference run the largest position difference is 4.6e-15 Å, the largest neighbour-distance difference 2.7e-15 Å and the largest band-moment difference 2.8e-14. The suite checks the geometry, bookkeeping and file round trips of the tool; it does not make projected populations or band centres unique physical quantities (they depend on the code's projection settings).

## 26. ✦ Assistant — plan checking, request reading, applying and QE help

Runner: `benchmarks/scripts/run-assistant-benchmark.js` (`npm run benchmark:assistant`)  
Request set: `benchmarks/scripts/assistant-sentences.js` (534 everyday requests with the expected change, over 8 tools)  
No language model is used: the suite checks everything around the model. A real model can be scored separately with `npm run assistant:eval -- --model qwen3:8b` (needs Ollama; not part of `npm run benchmark`).

| Area | Cases | Pass criterion |
|---|---|---|
| Plan checking (3) | 3,000 random plans (8,782 actions); prototype names; reversed and too large values | every accepted change is a listed action with arguments of the right type, range and options; `__proto__`, `constructor` … never accepted; reversed ranges refused, large numbers lowered with a note |
| Model answers (2) | 8 answer shapes small models give; a plain-words answer | all read; plain words change nothing |
| Navigation (3) | 18 tools by name; 6 everyday requests; unrelated requests | the right tool without a model; nothing opened otherwise |
| Applying (6) | DOS Plotter on the real spin DOSCAR; PDOS centres by element and numbers | exactly the asked curves, ranges, colours, window and size; one apply = one undo step and one redraw; overlay settings go to the overlay; centres = every atom of the element, numbers outside the structure ignored |
| Suggestions (5) | every DOS and PDOS action's own example; 12 everyday words; vague requests; forms | each found in the top 3; one- or two-word requests open forms; forms start from the current values |
| Other tools (8) | Data Plotter, Free Energy, XRD, Image Studio, Figure Maker, Bader (82 actions) | each action found by its example; applied as one undo step, or through the page's controls with a working "undo this" |
| Request set (5) | 534 requests | the quick reader is right every time it answers (469); it answers ≥ 85 % overall (88 %) and ≥ 70 % per tool; the shortened action list keeps the needed action for all 534 (5.8 actions on average); the answer schema lists exactly the tool's actions; several requests in one sentence become several changes |
| Licences (4) | 13 licence texts; in-browser models; an Ollama list; a restricted model chosen earlier | only free licences (Apache-2.0, MIT, BSD …) pass; restricted models hidden with the reason and never asked |
| Helpers (6) | 4 real pw.x inputs; 10 planted mistakes in a real vc-relax input; 45 parameters; 16 QE error lines; the 534 requests; captions for 8 tools | no false errors; every planted mistake reported; every parameter found by name; every error recognised first; no request mistaken for an error log or a caption request; captions and methods text use only the page's numbers |

42 rules. The suite does not measure how well a particular model understands requests; that depends on the model and is what `assistant:eval` reports.

## Reproducing and inspecting the results

Run every suite:

```bash
npm run benchmark
```

Primary consolidated reports:

- `benchmarks/results/latest-unified.md`
- `benchmarks/results/latest-unified.csv`
- `benchmarks/results/latest-unified.json`

Every module also writes a detailed `latest-*.json` report containing individual rules or cases. CSV reports provide spreadsheet-friendly numerical tables. Benchmark fixtures are stored under `benchmarks/fixtures/`, while synthetic controls are declared directly in their runner scripts so their expected values remain visible beside the test logic.

## What the present benchmark does not yet establish

- The band-path suite does not run a band calculation, and the symmetry warning assumes time reversal and ignores magnetic order.
- Ordered structures are checked for counting and symmetry, not for their energies.
- Pseudopotential functionals are read from file names only.
- It is not a blinded external inter-laboratory validation.
- The real VASP datasets validate the supported spin and non-spin DOSCAR layouts and downstream numerical preservation, but no claim is made that the integrated orbital populations are unique physical observables independent of VASP projection settings.
- The DOS integration checks confirm the window integrals and the electron count from the total DOS; they do not make smoothed curves or window integrals of projected DOS into unique physical quantities, since projections depend on the code's projection settings.
- Fixed geometric placement validates rigid transformations, distances, collision detection, and export—not the energetic stability of an adsorbate. DFT relaxation remains required.
- The structure-format suite checks that files are read and written faithfully, not that a converted QE input is a sensible calculation: its cutoffs, smearing, k-points and pseudopotential names are placeholders.
- The ΔG builder suite checks the bookkeeping of the computational hydrogen electrode, not the DFT energies or free-energy corrections themselves; the choice of functional, corrections for gases and solvation remain the user's responsibility. Kinetic barriers are not part of the CHE model.
- The Data Plotter suite validates the least-squares engine, the uncertainty bands, the statistical tests and the processing methods against certified, analytic and SciPy references; it does not judge whether a model, a fit range, a smoothing window or a statistical test is appropriate for a particular measurement (for example whether the data are independent and roughly normal).
- The pw.x input checks cover common mistakes only; an input that passes them is not thereby a converged or sensible calculation. The QE error explanations name the usual causes, not the cause of a particular run.
- Single-run timings are development diagnostics. Formal performance claims require repeated trials, uncertainty intervals, and controlled hardware conditions.
- A 100% software-rule pass rate does not mean every automatically generated scientific input is physically appropriate for every material; convergence, pseudopotentials, magnetic states, k meshes, pathways, and active sites still require expert judgement.
