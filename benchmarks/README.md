# Padarthkhoj benchmark suite

## Run everything and create paper-ready tables

Run `npm run benchmark` to execute every benchmark suite and regenerate the consolidated reports. The master runner stops if any suite fails and writes `benchmarks/results/latest-unified.json`, `latest-unified.csv`, and `latest-unified.md`, together with timestamped archival copies. The Markdown report is formatted for direct use while preparing the validation section of a manuscript.

This directory contains the reproducible validation evidence used for the Padarthkhoj Tools research paper. It is separate from `test/`: unit tests protect implementation behaviour, while these cases measure scientific agreement, rejected-input behaviour, runtime, and provenance against frozen references.

## Run

```bash
npm run benchmark
```

The runner writes timestamped JSON and CSV reports to `benchmarks/results/` and updates `latest.json` and `latest.csv`. Generated reports include the application version, Git commit, Node version, operating system, CPU, memory, case provenance, tolerances, errors, timing, and pass/fail status.

## Pilot module: ZPE and TS

The ZPE/TS reference implementation in `references/zpe-ts-reference.js` is intentionally independent of `src/lib/zpeTs.js`. It declares exact SI constants separately and evaluates the harmonic-oscillator equations directly. Cases include ordinary molecular spectra, temperature variation, high-frequency modes, low-frequency modes, rejected zero/imaginary modes, invalid temperature, and an invalid non-finite frequency.

This is software verification of the documented harmonic model. It is not experimental validation of the harmonic approximation for a particular material.

### User-calculated Excel reference set

`fixtures/zpe-ts/excel-reference-cases.json` preserves the 23 workbook sheets explicitly approved by Sourav Ghosh. Each record contains its sheet name, positive frequencies used by the worksheet, and the worksheet-reported ZPE and TS values. The workbook's working constants are stored once at dataset level. `Sheet1`, `Sheet2`, `CH4_ads`, and `CO2_adsorbed` are explicitly recorded as excluded. The original workbook remains outside the repository because it may contain unpublished supporting data.

Run the dual-reference comparison with:

```bash
npm run benchmark:zpe-excel
```

This first verifies the stored Excel values by independently recalculating them with the workbook constants. It then compares them descriptively with the website result obtained from exact SI constants at 298.15 K. The expected constants-related difference is reported, not incorrectly classified as application failure.

The `CH3CH2OH` source worksheet originally summed only 9 of its 22 modes for TS (`Q12:Q20`). Following confirmation from the dataset owner that all 22 modes must be included, the fixture stores the corrected 22-mode TS result and retains the original worksheet value plus the correction reason in `referenceCorrection` for provenance.

## Result interpretation

- `expected-valid`: the production result must agree with the independent reference within the manifest tolerances.
- `expected-rejection`: the application must reject the complete calculation with the expected diagnostic.
- A mode-level zero or negative frequency can be an accepted case when the manifest expects the mode to be excluded and reported.
- Timing values are descriptive for this pilot and must not yet be presented as cross-machine performance results.

## Real QE orbital-metrics set

Seven user-supplied spin-polarized `projwfc.x` files are stored under `fixtures/orbital-metrics/qe-real/` with SHA-256 provenance. Run `npm run benchmark:orbital-real` to verify (p/d) channel parsing, compatible energy grids, full-grid metrics, and occupied-state trapezoidal integrals and centres against a raw-column reference reader. The occupied range ends at the user-supplied Fermi energy for each calculation group, with linear interpolation where it lies between sampled grid points.

## Directory contract

- `fixtures/`: frozen input data where a module requires files.
- `references/`: independent reference implementations or archived trusted values.
- `schema/`: benchmark manifest schema.
- `scripts/`: runners and report generators.
- `results/`: generated reports; retain the exact report used in a manuscript release.

## Bader robustness fixtures

`fixtures/bader/vasp-mismatch-001/` preserves a user-supplied real VASP pair in which `ACF.dat` contains 156 atomic records but `CONTCAR` contains 152 atoms. It is intentionally retained as a negative benchmark: the files must be rejected before charge values are assigned to elements.

For that VASP case, provisional neutral-reference electron counts are Cu 11, S 6, O 6, F 7, N 5, C 4, and H 1. The corresponding frozen-core inputs for the current interface formula are Cu 18, S 10, O 2, F 2, N 2, C 2, and H 0. These must be checked against POTCAR `ZVAL` before publication.

`fixtures/bader/vasp-real-001/` contains the corrected matching 156-atom CONTCAR. Its atom order and coordinates agree with ACF.dat within 0.0000192 Å, so it is the first valid real VASP Bader benchmark. The earlier mismatched files remain separately archived as the negative robustness case.

`fixtures/bader/qe-real-001/` contains a valid 336-atom QE set with ACF.dat, SCF input, and CIF. Its composition is C200N16H120. Its ACF total demonstrates reconstructed all-electron density, so the current interface must use zero core subtraction for C, N, and H. This differs from a valence-density VASP ACF and is explicitly documented in the manifest.

`fixtures/bader/qe-real-002/` contains a 204-atom C116N8H80 QE set whose SCF and CIF coordinates agree to numerical precision. Its ACF total is 584.0022 electrons versus an expected 584 valence electrons, so it is a clean neutral valence-density reference using core subtractions C 2, N 2, and H 0.

Run `npm run benchmark:bader-real` to generate per-atom and dataset-level validation reports. The runner checks hashes, atom mapping, density convention, independent charge calculation, element summaries, total charge, and charge conservation for both valid sets, while also confirming rejection of the mismatched VASP pair.

Per-atom arithmetic is checked at strict floating-point tolerance. Total-charge conservation against the ACF footer uses a separate 0.0002-electron tolerance because the footer is printed with fewer decimal places than the individual atomic rows and rounding accumulates across hundreds of atoms.

## Real-CIF QE workflow generation

Run `npm run benchmark:qe-workflows` to generate SCF, relaxation, DOS, bands, charge-density, Bader, DFT-D3 vibrational, and non-D3 vibrational workflows from the real 204-atom halfc1 CIF. The report records every generated filename and independently checks protocol-specific cards, defaults, postprocessors, executable order, atom preservation, pseudopotentials, and cross-file cleanliness.

## Intermediate Maker geometry and export

Run `npm run benchmark:intermediates` to exercise every built-in reaction pathway against the real 204-atom `halfc1.cif` catalyst. The benchmark checks pathway order, binding-atom placement at three requested distances, outward molecular-axis alignment, rigid preservation of every internal pair distance, finite coordinates, CIF export/reparse integrity, unique filenames, sphere suggestions, collision detection, clearance detection, and deterministic generation timing. Results are written to `benchmarks/results/latest-intermediate-maker.json`, `latest-intermediate-geometries.csv`, and `latest-intermediate-performance.csv`.

## Custom Pathway Designer

Run `npm run benchmark:custom-pathways` to simulate a multi-CIF user pathway, explicit attachment-atom choices, JSON export/import, reuse on two real catalysts, complete CIF/JSON ZIP packaging, and malformed-input rejection. Reports are written to `benchmarks/results/latest-custom-pathways.json` and `latest-custom-pathway-placements.csv`.

## End-to-end QE and VASP DOS/PDOS pipeline

Run `npm run benchmark:dos-pipeline` to validate raw QE PDOS and VASP DOSCAR/POSCAR ingestion, atom/species/orbital selection, Fermi-level shifting, summed CSV export, DOS Plotter parsing and reusable styling, fill-range interpolation, and downstream orbital occupancy/centre calculations. The VASP coverage uses two user-supplied real datasets stored under `fixtures/dos-pipeline/vasp-real/`: a 152-atom spin-polarized DOSCAR/CONTCAR pair with 2,001 energy points and an 18-atom non-spin-polarized DOSCAR/POSCAR pair with 2,000 energy points. SHA-256 manifests protect both pairs, and the runner verifies spin layout, Fermi energy, atom count, composition mapping, species selection, and downstream numerical preservation. The same suite checks window integration and display smoothing on the total DOS of both DOSCARs: ∫ total DOS up to E<sub>F</sub> against NumPy and VASP's own integrated DOS (532 and 192 valence electrons), window integrals (spin up, |down| and sum) and the cumulative curve against NumPy, area-preserving Gaussian and Lorentzian smoothing against pymatgen `get_smeared_densities`, and the band gap against pymatgen `get_gap`. The reference is `fixtures/dos-pipeline/vasp-real/integration-reference.json`, re-created with `python3 benchmarks/references/make-dos-integration-reference.py` (NumPy, SciPy, pymatgen). It also checks the DOS Plotter figures: PNG text size at 72–600 DPI, overlays (shift, scale, normalisation, difference curves, spin sign), the renderer (vector output inside the plot box normal and rotated, exact clipping, peaks against brute force, the plotted-data CSV), occupation and band-centre texts against direct integration and the PDOS band moments, and legend shortening and automatic columns. Reports are written to `benchmarks/results/latest-dos-pipeline.json` (the `integration` block holds these results) and `latest-dos-pipeline-metrics.csv`.

## Free Energy Diagram Studio

Run `npm run benchmark:free-energy` to test comma/tab/semicolon/whitespace ingestion, single and branched pathways, energy and order preservation, automatic connectivity, branch continuity, connection-key round trips, axis migration, multi-plot style templates, light/dark canvas rendering, inch/pixel PNG export dimensions, the energy-stick switch, rounded-bar symbol and Levels picker, the background and striped bands (alternating colours, width, gradient fade, single bands, custom figure and plot-area colours), and picture resizing (geometry read back from the recorded drawing). Reports are written to `benchmarks/results/latest-free-energy.json` and `latest-free-energy-cases.csv`.

## Crystal Structure pipeline

Run `npm run benchmark:crystal-pipeline` to validate CIF parsing, symmetry expansion, deterministic atom replacement/displacement/deletion/addition, bond generation with periodic and custom thresholds, CIF export/re-import, QE coordinate conversion, lattice/ibrav/k-mesh inference, invalid-CIF rejection, and performance on structures up to 336 atoms. Reports are written to `benchmarks/results/latest-crystal-pipeline.json` and `latest-crystal-pipeline-cases.csv`.

## QE Output Studio

Run `npm run benchmark:qe-output` to validate SCF, relax, vc-relax, interrupted, unit-conversion, and malformed output handling; energy/force/pressure/iteration histories; convergence and error diagnostics; latest/final structure selection; CIF and ATOMIC_POSITIONS export; and interrupted-run input patching. The primary fixtures are three user-supplied production outputs stored under `fixtures/qe-output/real/`: a 352-atom SCF output, a 336-atom fixed-cell relaxation, and a 49-atom variable-cell relaxation. Controlled interrupted and malformed cases remain solely for failure handling. Reports are written to `benchmarks/results/latest-qe-output.json` and `latest-qe-output-cases.csv`.

## Powder XRD Simulator

Run `npm run benchmark:xrd` to compare the simulated powder patterns with three independent references:

- **NIST SRM 640c:** the 11 certified silicon line positions (Cu Kα₁), the forbidden 200 and 222 reflections, and the 111, 311 and 511/333 multiplicities.
- **NIST SRM 674a:** measured relative intensities for CeO₂ and ZnO (Cu Kα, graphite diffracted-beam monochromator, literature B values).
- **pymatgen 2026.10.24 `XRDCalculator`:** every peak ≥ 1 % for six structures (rutile, monoclinic ZrO₂, disordered Cu₀.₅Au₀.₅, CeO₂, corundum and ZnO), 204 peaks in total.

The fixtures under `fixtures/xrd/` are protected by SHA-256 checksums in `fixtures/xrd/manifest.json`. That manifest also records the provenance and the tolerances, which are the same limits used by `test/xrd.test.js`. Reports are written to `benchmarks/results/latest-xrd.json` and `latest-xrd-cases.csv`. The full NIST intensity tables, including Cr₂O₃, rutile and corundum, are in `XRD_VALIDATION.md`.

## Structure Image Studio — figure files and model

Run `npm run benchmark:image-studio` to check the files and geometry behind exported figures. The image files are read with readers written in the runner (zlib CRC and inflate for PNG, and a separate TIFF reader with a libtiff-style LZW decoder), not with the encoder's own helpers. The checks cover:

- PNG resolution (pHYs) at 72–1200 DPI, with valid chunk CRCs and unchanged pixels;
- JPEG JFIF density, both in an existing header and in a header added when missing;
- TIFF size, samples, resolution and exact pixel decoding for LZW (with and without alpha) and uncompressed files, on flat, gradient, noise and transparent test images;
- journal print sizes in pixels;
- (h k l) surface-slab cells for cubic, tetragonal and hexagonal structures (same volume and atom count as the bulk, surface vectors in the plane, stacking height equal to d(hkl));
- values files for colour-by-value, including Bader `ACF.dat`;
- the element key: placement and size at any export size, row and column arrangements, ball size from the atoms, and the Figure Maker key group.

WebGL rendering itself needs a browser and is outside this headless suite. Reports are written to `benchmarks/results/latest-image-export.json` and `latest-image-export-cases.csv`.

## Free Energy Diagram Studio — electrochemistry (CHE)

Run `npm run benchmark:free-energy-electrochem` to check the computational hydrogen electrode in the Reaction tab: limiting potentials, overpotentials and potential-determining steps for the OER cases of Man et al. (ChemCatChem 2011; ideal catalyst and the 0.37 V scaling minimum), an ORR ladder and HER on both sides of the volcano; chemical and two-electron steps; RHE/SHE conversion with pH; the electron counts and equilibrium potentials of every reaction preset; main-path and side-branch handling; and 200 random pathways whose closed-form U<sub>L</sub> must equal an independent bisection search. Reports are written to `benchmarks/results/latest-free-energy-electrochem.json` and `latest-free-energy-electrochem-cases.csv`.

## Free Energy Diagram Studio — ΔG builder, labels and formats

Run `npm run benchmark:free-energy-builder` to check how free energies are built from DFT total energies:

- 200 seeded random pathways of seven kinds (OER, ORR, CO₂ → CO, HCOOH, CH₄, NRR, HER) whose ΔG values are chosen first and must be recovered from the total energies to 1e-8 eV, with H⁺/e⁻ counts and directions written out by hand in the runner;
- the atom-balance check: every broken label is reported, no balanced pathway is;
- the real vc-relax output in `fixtures/qe-output/real/` (energy in eV from the last “! total energy”, composition of the final structure);
- chemical typesetting of state labels, every free-energy CSV layout and its round trip through the data table;
- CIF files with Cartesian coordinates: the CO, OOH and NH₃ molecule files and 100 random triclinic cells.

It checks the bookkeeping only; the DFT energies and corrections are the user's. Reports are written to `benchmarks/results/latest-free-energy-builder.json` and `latest-free-energy-builder-cases.csv`.

## Structure file formats and conversion

Run `npm run benchmark:structure-formats` to check reading and writing of CIF, POSCAR/CONTCAR, pw.x input and output, XSF, XYZ/extended XYZ and MOL:

- 31 files written by ASE 3.29, compared with ASE's own reading of them (geometry, fixed atoms, forces), and ASE's reading of the three real pw.x outputs in `fixtures/qe-output/real/`;
- 17 structures written in all six formats and read back;
- all 20 pw.x `ibrav` lattices against the vectors of the pw.x documentation, with `A, B, C` giving the same cell as `celldm`;
- units, format detection from the contents, readable rejection of broken files;
- the Save-as loss list against what actually survives, molecule boxes, and molecules cut by the cell edge made whole for MOL.

The ASE files and their reference values are in `fixtures/structure-formats/ase/` with SHA-256 checksums. To re-create them, run `python3 benchmarks/references/make-structure-format-fixtures.py` with ASE 3.29.0. Reports are written to `benchmarks/results/latest-structure-formats.json` and `latest-structure-formats-cases.csv`.

## Band-structure k-paths

Run `npm run benchmark:band-paths` to check the band paths written for Quantum ESPRESSO:

- lattice type, variant, path and every special point against ASE 3.29 for 299 cells covering all 21 lattice variants, including rotated cells, non-reduced bases and every pw.x `ibrav`;
- each special point at the right distance from Γ;
- the generated `scf` and `bands` inputs of 15 crystals (10 centred ones in `fixtures/band-paths/centred/`): one atom per site of the pw.x primitive cell, and the path stated with its source.

The cells and ASE's answers are in `fixtures/band-paths/`. To re-create them, run `python3 benchmarks/references/make-band-path-reference.py` and `make-centred-cifs.py` with ASE 3.29. The report is `benchmarks/results/latest-band-paths.json`.

## Surface & Molecule Builder

Run `npm run benchmark:structure-builder` to check the builder against other codes:

- 77 slabs of 24 crystals against `ase.build.surface` (surface cell, spacing, atoms of one cell, every interatomic distance of three repeats);
- terminations and Tasker types of textbook surfaces;
- space groups of 40 crystals against spglib; symmetry imposed on perturbed crystals;
- molecular point groups, and library geometries against the NIST CCCBDB values they state;
- known clusters (Si₂₉H₃₆, Si₃₅H₃₆, Si₈₇H₇₆, coronene), hydrides on Si(100)/Si(111), pseudo-hydrogen charges;
- the smallest coincidence cell of eight interfaces against pymatgen's `ZSLGenerator`;
- supercells, vacuum, copy/paste, bond breaking and adsorption sites.

The crystals are in `fixtures/builder/bulk/`, the references in `fixtures/builder/*.json`. To re-create them, run the `make-builder-*.py` scripts in `benchmarks/references/` (ASE 3.29, spglib 2, pymatgen). Force-field molecule geometries are starting points and are only checked for sane bond lengths. Reports: `benchmarks/results/latest-structure-builder.json` and `latest-structure-builder-cases.csv`.

## Measure & scale tools

Run `npm run benchmark:view-tools` to check the measure tool, scale bar and ruler of the 3D viewers:

- 960 distances, angles and dihedrals (value and sign) on 2×2×1 supercells of the 24 builder crystals against ASE `get_distance`, `get_angle` and `get_dihedral`, with and without the minimum-image convention. The atoms are displaced at random by about 0.08 Å so that the nearest image is never a tie;
- known molecular geometry and the nearest image in a hexagonal cell;
- pixels per ångström from the lens, the orthographic lens giving the same scale, round scale-bar lengths, and ruler ticks at every zoom.

The reference is `fixtures/builder/measurement-reference.json`, re-created with `python3 benchmarks/references/make-measurement-reference.py`. The drawing on the screen is checked in the browser, not here. Report: `benchmarks/results/latest-view-tools.json`.

## Undo / redo and project files

Run `npm run benchmark:undo-project` to check the shared undo stack and project files:

- 800 random edits, undos and redos replayed against a reference history, with a long and a short step limit;
- the rules of the stack (unchanged states, redo cleared by a new edit, restoring does not record, debounced edits);
- project files of every tool (the PDOS Analyzer included): exact round trip, wrong-tool and old-format files named, damaged files refused;
- the builder project: several windows, positions and cell bit-for-bit, fixed atoms, bonds, sources and measurements.

What each page puts into its snapshots is checked in the browser, not here. Report: `benchmarks/results/latest-undo-project.json`.

## Free energies from a reaction and output files

Run `npm run benchmark:free-energy-batch` to check the Reaction → ΔG window of the Free Energy Diagram Studio:

- reaction text: equivalent spellings read the same; broken reactions are refused with a reason;
- nine mechanisms × 25 random catalysts against the state-label ΔG engine and the formulas written out in the runner; branched networks against their separate paths; closed cycles, OER (4.92 eV, 1.23 V), ORR and HER identities;
- 600 catalysts with awkward names in six folder layouts (14,436 file names), QE and VASP endings;
- final energies of three real pw.x outputs and two example OUTCARs against ASE, and controlled OUTCAR, OSZICAR and vasprun.xml files;
- a whole run of 2,400 output files through the table and the master CSV and Excel files.

The reference is `fixtures/free-energy-batch/energy-reference.json`, re-created with `python3 benchmarks/references/make-free-energy-batch-reference.py` (ASE 3.29). Report: `benchmarks/results/latest-free-energy-batch.json`.

## Data Plotter — curve fitting (NIST StRD), analysis, recipes and text

Run `npm run benchmark:data-plotter` to check the fitting and analysis behind the Data Plotter's Analyze tab, its file import, sheet tools, figure recipes and the shared text engine (193 rules):

- non-linear least squares (Levenberg–Marquardt) on the NIST Statistical Reference Datasets Misra1a and DanWood, from both NIST starting points: the parameters and their standard deviations must equal the certified values to 6 significant figures and the residual sum of squares to 8 (the reference run agrees to about 10);
- the built-in Gaussian, Lorentzian, pseudo-Voigt, exponential-decay and Arrhenius models recover the parameters of exact synthetic data;
- linear fits and their standard errors against the closed-form solution; a cubic far from x = 0 recovered exactly;
- Savitzky–Golay smoothing exact for polynomials up to its order (ends included), trapezoid integrals and derivatives against analytic values, peak positions and FWHM of Gaussians, a straight background recovered under a peak (ModPoly baseline);
- import of CSV with `name (units)` headers, whitespace columns with comment lines, and semicolon-separated files with a decimal comma;
- Student-t critical values against the statistical tables, and the confidence and prediction bands of a straight-line fit against the closed-form formulas;
- deconvolution of two overlapping Gaussians from automatic start values, and a global fit of two decays with a shared time constant;
- t-tests (Welch, pooled, paired, one sample) with 95 % confidence intervals, one-way ANOVA, Pearson correlation, summary statistics (NumPy quantiles), natural cubic spline and PCHIP interpolation against SciPy, to 1e-9 relative (the reference run agrees to about 1e-14);
- column formulas: whole-column functions, `if()` and references to another sheet, bare and quoted names, `residual()` and `abs_error()`;
- sheet transforms (group-by, two-key groups and shares, pivot, melt, custom-order sort, robust z, row filters) against pandas;
- R², MAE, RMSE, Pearson r, Spearman ρ with ties and the within-tolerance count against scikit-learn / SciPy / NumPy; a two-input model fit against SciPy `curve_fit`; a 300 × 300 formula grid against NumPy (and its speed); the seeded jitter stream; Blues and RdBu_r against matplotlib;
- rotated text outlines and anchors exact to 1e-9 pt;
- every figure recipe builds from synthetic data, draws and leaves the data sheets unchanged, with the computed numbers (panel metrics, metal order, best-model wins, scree threshold, fitted curve) against independent computations; the same numbers from meaningless column names in the Neutral style; every recipe result saved as a recipe and rebuilt from renamed columns, keeping the user's change;
- schematic shapes, templates, presets, journal style, gradient bands, formula grids, point labels, align/distribute and the rebuild fingerprint;
- the text engine: all 322 symbol commands print in PDF, palette entries parse, simple labels draw exactly as before, scripts stack and nest.

The certified values and data are in `fixtures/data-plotter/nist-strd.json` (source: NIST/ITL StRD, Nonlinear Regression); the SciPy reference values are in `fixtures/data-plotter/scipy-stats.json` (SciPy 1.18, NumPy), the pandas values in `pandas-transforms.json` (pandas 3.0.5), the scikit-learn values in `sklearn-metrics.json` (scikit-learn 1.9.1) and the colour maps in `matplotlib-colormaps.json` (matplotlib 3.11.2); all were generated once from seeded synthetic data and stored. Report: `benchmarks/results/latest-data-plotter.json`.

## Move tools: rotate, flip, mirror and align

Run `npm run benchmark:transform` to check the Move tools of the 3D viewers against ASE 3.29 and NumPy:

- 24 operations on fixed random atom subsets of two real VASP structures (152 and 18 atoms): rotate about an axis through a point, 180° turn, mirror in a plane holding the axis, mirror ⟂ the axis, move along the axis, align a bond with the axis — every position within 1e-9 Å (the reference run agrees to about 4e-15 Å);
- on every case, distances inside the moved group are kept, other atoms do not move, turns keep and mirrors reverse handedness;
- a turn and its inverse, two 180° turns and two mirrors give the start back; axes from two atoms and from a plane;
- the mouse rules: trackball direction (0.5° per pixel), axis drags left/right only, Shift snapping to the step.

The reference is `fixtures/transform/reference.json`, re-created with `python3 benchmarks/references/make-transform-reference.py` (ASE 3.29). Report: `benchmarks/results/latest-transform.json`.

## Figure Maker — layouts, building blocks, export and journal checks

Run `npm run benchmark:figure-maker` to check the Figure Maker on synthetic figures (no user files):

- all 14 panel layouts and a custom grid tile the page exactly on four page sizes with three gap/margin settings; panel letters by rows and columns in every style;
- all 205 building blocks draw as vectors, and their 2,132 snap points follow turning and flips exactly;
- picture fit, fill and crop arithmetic; scale bars from a calibration in µm and nm that follow the picture; graphs sent from other tools placed at true size (or shrunk keeping their shape) and updated in place when sent again;
- export sizes for every journal column width at 300, 600 and 1200 dpi, SVG and PDF page sizes in points, graphs kept vector in SVG;
- journal checks: 61 planted problems across 7 presets are all reported, 17 clean figures raise no warnings;
- `.pkfig` project files round-trip exactly, bad files are refused with a message, and 500 random undo/redo steps follow a reference history.

Report: `benchmarks/results/latest-figure-maker.json`.

## PDOS Analyzer — structure, picking and band analysis

Run `npm run benchmark:pdos-visual` to check the structure tools of PDOS Analysis (51 rules):

- POSCAR, pw.x input and CIF files written by ASE for five cells are read at ASE's positions (≤ 1e-6 Å, up to a lattice vector);
- structures that match their PDOS/DOSCAR files are accepted, wrong atom counts and elements are refused;
- **within X Å of atom N** against ASE `neighbor_list` (96 queries on six cells, 581 neighbours, ≤ 1e-9 Å);
- symmetry-equivalent sites against spglib for four space groups;
- band centre, width, area and occupied part against NumPy/SciPy (32 synthetic cases, 18 real DOSCAR ions × 3 windows);
- exact sums through the cumulative and per-atom exports, reloading in the DOS Plotter, `selection.json` and supercell picking on two real DOSCAR sets;
- `.pkpdos` projects reopened with identical settings, data files and curves; foreign files refused;
- E<sub>F</sub> from three real pw.x outputs, "metal + neighbours" on a real cell against brute-force periodic distances, and the group-library check.

The reference is `fixtures/pdos-visual/reference.json`, re-created with `python3 benchmarks/references/make-pdos-visual-reference.py` (ASE 3.30, spglib 2.8, NumPy, SciPy). Report: `benchmarks/results/latest-pdos-visual.json`.

## ✦ Assistant — plan checking, request reading, applying and QE help

Run `npm run benchmark:assistant` (42 rules). No language model is used; the suite checks everything around it:

- 3,000 random model plans: every accepted change is a listed action with valid arguments; prototype names never accepted;
- the 8 answer shapes small models produce are read; navigation to all 18 tools without a model;
- applying on real data (DOS Plotter on the real spin DOSCAR, PDOS centres) as one undo step; six more tools through their own actions or the page's controls;
- 534 everyday requests with the expected change (`scripts/assistant-sentences.js`): the quick reader answers 88 % at once and is right every time it answers; the shortened action list always keeps the needed action;
- licence filtering (only free licences offered);
- pw.x input checks (no false errors on 4 real inputs; 10 planted mistakes found), 45 parameters explained, 16 QE error messages recognised, captions for 8 tools.

A real model is scored separately: `npm run assistant:eval -- --model qwen3:8b` (needs Ollama; writes `results/assistant-eval-<model>.json`). Report: `benchmarks/results/latest-assistant.json`.
