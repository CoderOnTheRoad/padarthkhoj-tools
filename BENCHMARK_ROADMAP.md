# Padarthkhoj Tools — Research Benchmark Roadmap

## Purpose

This document converts the scientific claims of Padarthkhoj Tools into reproducible, measurable tests for a research-software paper. It is a working checklist: each phase must produce archived inputs, independently determined reference values, machine-readable results, and a short interpretation suitable for the manuscript.

## Current benchmark status

- The repository currently contains 210 automated tests (all passing on the reference machine with the benchmark fixtures present).
- Existing tests cover QE workflow generation, QE/VASP PDOS parsing, Bader analysis, orbital metrics, ZPE/TS calculations, CIF processing (fractional and Cartesian coordinates), reaction intermediates, free-energy data and labels, computational-hydrogen-electrode analysis, ΔG building from DFT energies, structure file formats and conversion, plotting templates, DOS smoothing and window integration, free energies of many catalysts from output files, the 3D-viewer tool rail, bond generation, powder XRD simulation, figure-file encoding (PNG/JPEG/TIFF), and the Structure Image Studio model.
- The reproducible publication benchmark now contains 21 suites and 2,783 validation units; the current reference run (2026-11-17) passes 2,783/2,783 units. The newest suite covers free energies of many catalysts from a typed reaction and pw.x/VASP output files (103 units, energies against ASE), and the DOS/PDOS pipeline suite gained 14 rules for window integration and display smoothing against NumPy, VASP's integrated DOS and pymatgen (now 99 units). Before these, four suites cover band-structure k-paths against ASE (43 units), the Surface & Molecule Builder against ASE, spglib and pymatgen (357 units), the measure and scale tools against ASE (112 units), and undo/redo with project files (39 units). Before these, a suite was added for structure file formats and conversion (196 units) against files written by ASE 3.29 and the pw.x lattice definitions. The two before it cover Free Energy electrochemistry with the computational hydrogen electrode (46 units) and the ΔG builder, state labels and file formats (22 units).
- Frozen real datasets include seven QE PDOS files, real VASP spin and non-spin DOSCAR/structure pairs, three valid QE/VASP Bader datasets, three production QE outputs, two real catalyst structures, and the curated 23-sheet ZPE/TS reference dataset.
- External scientific references now include NIST SRM 640c (certified Si line positions), NIST SRM 674a (measured relative intensities), an independent pymatgen calculation of 204 powder-diffraction peaks for six structures, and 31 structure files written and read back by ASE 3.29.
- Numerical references, tolerances, provenance manifests, SHA-256 fixture protection, machine-readable reports, and supplementary validation text are implemented.
- The remaining publication-strengthening work is external reproduction, repeated multi-platform performance testing, usability evidence, and archival release/DOI preparation; these are not represented by the 100% software-rule pass rate.

## Responsibilities

### Work Codex can prepare

- Benchmark directory and manifest schema
- Reference parsers and independent numerical checks
- Automated benchmark runner
- Error, timing, and memory summaries
- CSV/JSON result files
- Statistical analysis scripts
- Manuscript tables and plots
- Reproducibility instructions
- Validation and limitation text for the paper

### Work requiring Sourav or another researcher

- Confirm scientifically intended settings in disputed cases
- Supply legally shareable QE/VASP example outputs where needed
- Run external QE/VASP calculations when executables are unavailable locally
- Recruit participants for the usability study
- Obtain consent/ethics approval if required by the institution or journal
- Arrange one independent reproduction by a researcher who did not develop the software

## Benchmark questions

| ID | Claim to test | Primary measurement | Reference |
|---|---|---|---|
| C1 | Generated QE workflows are syntactically and semantically consistent | Valid-file rate, normalized parameter agreement, executable order | Official QE documentation and manually verified inputs |
| C2 | QE and VASP PDOS data are parsed correctly | Maximum absolute error, RMSE, channel/species identification accuracy | Independently implemented parser and hand-checks |
| C3 | Bader charges preserve atom identity and charge convention | Atom mapping accuracy, MAE, charge-sum consistency | Hand-calculated ACF cases |
| C4 | Orbital occupancy and centres are numerically correct | Absolute and relative integration errors | Independent high-precision integration |
| C5 | ZPE and TS values are correct | Absolute error per mode and total | Analytical harmonic-oscillator calculation |
| C6 | Generated intermediates satisfy requested geometry constraints | Anchor-distance error, orientation error, collision count | Direct geometry calculation |
| C7 | Multiple-file workflows remain reliable and responsive | Runtime, peak memory, successful completion | Controlled scaling datasets |
| C8 | The interface reduces effort without reducing correctness | Completion time, error count, success rate, workload score | Randomized crossover user study |
| C9 | Results are reproducible across supported environments | Output hash/numerical agreement and reproduction success | Clean-machine/browser repetitions |
| C10 | Simulated powder XRD patterns are correct for an ideal powder | Peak-position error, multiplicities, relative-intensity error | NIST SRM 640c and 674a; pymatgen |
| C11 | Exported figures carry the requested size and resolution without altering pixels | DPI metadata, pixel-exact decoding, print-size arithmetic | Independent PNG/TIFF readers; Pillow cross-check |

## Phased execution

### Phase 1 — Benchmark infrastructure

- [x] Create `benchmarks/` with reference, result, script, and schema areas; the fixtures area will be added with the first file-backed module.
- [x] Define a JSON manifest containing case ID, module, input data, provenance, expected outcome, and tolerance.
- [x] Add a benchmark command that does not replace the fast unit-test command.
- [x] Record environment metadata: application commit, Node version, OS, CPU, and memory. Browser metadata will be added for UI/performance phases.
- [x] Produce a one-row result for every case, including pass/fail, numerical error, runtime, and diagnostic message.

**Exit condition:** one example ZPE case runs end-to-end and creates JSON and CSV results. **Completed with a 12-case ZPE/TS pilot.**

### Phase 2 — Exact numerical modules

- [x] ZPE/TS analytical reference set: 12 cases, plus 23 curated workbook sheets.
- [x] Orbital occupancy/centre set: 54 real QE channel metrics.
- [x] Bader set: 696 per-atom records across three valid datasets plus a mismatched negative control.
- [x] PDOS pipeline set: four real QE groups and two real VASP datasets spanning spin and non-spin modes.
- [x] Free-energy electrochemistry: limiting potentials and overpotentials against the Man et al. (2011) OER reference cases, ORR and HER, RHE/SHE conversion, and 200 random pathways against an independent bisection search.
- [x] ΔG builder bookkeeping: 200 random pathways of seven kinds recovered exactly from total energies, the atom-balance check, and the energy and composition of a real QE output.
- [x] DOS window integration and display smoothing: ∫ total DOS up to E<sub>F</sub> against NumPy and VASP's integrated DOS (valence-electron count) on both real DOSCARs, window integrals against NumPy, area-preserving smoothing against pymatgen, and the band gap against pymatgen.
- [x] Free energies of many catalysts from output files: nine mechanisms against the state-label engine, OER/ORR/HER identities, and real pw.x outputs and OUTCARs against ASE.
- [ ] DOS integration for a QE total DOS (`dos.x` output with its integrated column) as a second code.
- [ ] Rebuild a published free-energy diagram from its reported DFT energies with the ΔG builder (needs a dataset with total energies and corrections, e.g. from the group's own CO₂RR work).

**Exit condition:** every numerical quantity has an independent reference and documented tolerance.

### Phase 3 — QE workflow generation

- [x] SCF and relaxation cases.
- [x] DOS workflow cases.
- [x] Band-structure workflow cases.
- [x] Charge-density and Bader workflow cases.
- [x] Vibrational workflow cases with and without DFT-D3 Hessian steps.
- [x] Compare parsed scientific content so formatting differences do not count as scientific errors.
- [ ] Where possible, perform QE parser or dry-run validation.

**Exit condition:** at least 25 workflows are assessed with parameter-level results.

### Phase 4 — Structures and intermediates

- [x] CIF parsing and round-trip cases across representative crystal systems and real structures.
- [x] Preset HER, ORR/OER, NRR, and CO2RR cases.
- [x] Custom-pathway cases with different binding atoms.
- [x] Measure distance, orientation, periodic-boundary collisions, and export validity.

**Exit condition:** at least 15 geometry cases with explicit geometric metrics and no unsupported energetic claims.

### Phase 4b — Diffraction and figure output

- [x] Powder XRD: NIST SRM 640c line positions, NIST SRM 674a measured intensities (CeO₂, ZnO), and pymatgen agreement for six structures (204 peaks).
- [x] Figure files: PNG/JPEG resolution metadata, TIFF LZW and uncompressed decoding, print sizes, (h k l) surface-slab cells and values files.
- [ ] Add the remaining NIST SRM 674a/676 materials (rutile, Cr₂O₃, corundum) as descriptive, not pass/fail, rows in the benchmark report.
- [ ] Browser-based rendering checks for Structure Image Studio (WebGL output) on at least two browsers.

**Exit condition:** every diffraction quantity has an external reference; every exported figure format is decoded by an independent reader.

### Phase 5 — Robustness and scaling

- [x] Malformed, empty, inconsistent, and mismatched inputs.
- [x] Atom counts up to 336, real DOS grids up to 3,008 QE points and 2,001 VASP points, and multi-file workflows.
- [ ] Repeat each timing case sufficiently to report median and interquartile range.
- [ ] Test at least three browsers and two hardware classes for the final paper.

**Exit condition:** failure detection and scaling curves are ready for the manuscript.

### Phase 6 — User study

- [ ] Define 4–6 realistic computational-materials tasks.
- [ ] Prepare manual-workflow and Padarthkhoj instructions of comparable completeness.
- [ ] Randomize task order with a crossover design.
- [ ] Record completion time, correctness, errors, retries, documentation consultations, confidence, and workload.
- [ ] Predefine statistical tests and exclusions before collecting data.

**Exit condition:** anonymized raw data, analysis script, effect sizes, confidence intervals, and study limitations are archived.

### Phase 7 — Reproducibility package

- [ ] Clean-machine independent reproduction.
- [ ] Tagged release and archived dataset with persistent identifier.
- [ ] License, citation metadata, contribution guide, and versioned manual.
- [ ] Generate all manuscript benchmark tables and figures from archived results.

**Exit condition:** a reviewer can regenerate the reported benchmark results without editing the source code.

## Required reporting rules

1. Never use the production implementation itself as its only numerical reference.
2. Record failures as results; do not silently remove difficult cases.
3. Define tolerances before examining the final aggregate scores.
4. Separate syntax validity, numerical correctness, scientific appropriateness, and usability.
5. Do not describe unrelaxed intermediate geometries as stable adsorption structures.
6. Do not claim that existing tools are obsolete. Report measurable coverage, correctness, or efficiency differences.
7. Publish software version, dataset version, hardware, browser, and command used for every benchmark table.

## Initial target dataset

| Module | Valid cases | Invalid/boundary cases | Initial total |
|---|---:|---:|---:|
| ZPE/TS | 8 | 4 | 12 |
| Orbital metrics | 10 | 5 | 15 |
| Bader | 8 | 4 | 12 |
| QE/VASP PDOS | 14 | 6 | 20 |
| QE workflows | 20 | 5 | 25 |
| Structures/intermediates | 12 | 5 | 17 |
| Plot and export handling | 8 | 4 | 12 |
| **Total** | **80** | **33** | **113** |

## Immediate next step

Freeze a tagged software release and archive the benchmark fixtures/results with a persistent identifier. Then perform an independent clean-machine reproduction and repeated browser/hardware timing study. These external steps should remain separate from the completed deterministic software-validation result.
