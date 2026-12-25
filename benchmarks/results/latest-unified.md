# Padarthkhoj unified benchmark summary

Generated: 2026-12-25T19:39:39.957Z  
Application: v2.0.0  
Environment: linux x64, Node v22.24.0

## Overall result

**3232/3232 validation units passed (100.00%) across 26 benchmark suites.**

| Module | Workload | Scale | Passed | Pass rate | Reported error | Runtime (ms) |
|---|---|---|---:|---:|---|---:|
| ZPE & TS — analytical reference | 12 analytical cases | frequency spectra | 12/12 | 100.00% | 0 declared analytical tolerances (maximum analytical error) | 117.486 |
| ZPE & TS — supplied workbook | 23 workbook sheets | user-supplied reference | 23/23 | 100.00% | 0.00639792 eV (maximum workbook deviation) | 90.159 |
| Real QE orbital metrics | 7 real QE files | 54 channel metrics | 54/54 | 100.00% | 0 mixed integral/eV (maximum numerical error) | 189.621 |
| QE & VASP Bader analysis | 3 valid + mismatch control | 696 atoms | 4/4 | 100.00% | 0.0001 e (maximum charge residual) | 72.679 |
| QE workflow generation | 8 workflows | 30 generated files | 76/76 | 100.00% | —  (structural/rule validation) | 242.078 |
| Preset Intermediate Maker | 7 pathways | 162 placements | 940/940 | 100.00% | 1.332e-15 Å (maximum binding-distance error) | 577.832 |
| Custom Pathway Designer | 3 molecules × 2 catalysts | 6 structures | 42/42 | 100.00% | 6.661e-16 Å (maximum binding-distance error) | 200.650 |
| QE & VASP DOS/PDOS pipeline | 6 QE/VASP datasets | 5 spin + 1 non-spin | 128/128 | 100.00% | 0 mixed occupancy/eV (maximum downstream error) | 4772.733 |
| Free Energy Diagram Studio | 4 input formats | 21 energy states | 89/89 | 100.00% | —  (structural/rule validation) | 128.346 |
| Crystal Structure pipeline | 4 structures | 545 atoms; largest 336 | 82/82 | 100.00% | —  (structural/rule validation) | 251.197 |
| QE Output Studio | 5 output scenarios | 188 energy points | 93/93 | 100.00% | —  (structural/rule validation) | 2437.367 |
| Powder XRD Simulator | 7 structures, 3 reference sets | 204 pymatgen peaks + 20 NIST lines | 236/236 | 100.00% | 0.59202 % of strongest peak (maximum deviation from pymatgen) | 118.600 |
| Structure Image Studio — files & model | 3 image formats, 4 test images | 15 slab cells + values files | 128/128 | 100.00% | —  (structural/rule validation) | 326.254 |
| Free Energy — electrochemistry (CHE) | 9 reference cases, 10 presets | 200 random pathways | 46/46 | 100.00% | 3.503e-7 V or eV (maximum deviation from reference) | 136.277 |
| Free Energy — ΔG builder, labels & formats | 7 pathway types, real QE output, CSV and CIF formats | 200 random pathways, 100 random cells | 22/22 | 100.00% | 1.137e-13 eV or Å (maximum deviation from the chosen values) | 93.404 |
| Structure file formats & conversion | 31 ASE files, 3 real QE outputs, 20 ibrav lattices | 17 structures × 6 formats | 197/197 | 100.00% | 5.479e-5 Å (maximum geometry deviation (ASE files and round trips)) | 5744.562 |
| Band-structure k-paths & the pw.x cell | 299 cells against ASE, generated inputs for 15 crystals | 21 lattice variants | 62/62 | 100.00% | 2.776e-17 Å⁻¹ (maximum distance-from-Γ error) | 3921.134 |
| Surface & Molecule Builder | 77 slabs vs ASE, 40 crystals vs spglib, 8 interfaces vs pymatgen | 96 library molecules | 378/378 | 100.00% | 3.642e-14 Å (maximum deviation from ASE slabs) | 6253.897 |
| Measure & scale tools of the 3D viewers | 960 distances, angles and dihedrals against ASE | 24 periodic structures | 112/112 | 100.00% | 6.253e-13 Å or ° (maximum deviation from ASE measurements) | 65.947 |
| Undo / redo and project files | 800 random undo/redo steps, project files of 7 tools | 43 rules | 43/43 | 100.00% | —  (structural/rule validation) | 131.088 |
| Free energies from a reaction and output files | 225 random pathways of 9 mechanisms, 14436 file names, 5 real pw.x and VASP outputs against ASE | 103 rules | 103/103 | 100.00% | —  (structural/rule validation) | 519.906 |
| Move tools: rotate, flip, mirror and align | 24 operations on 2 real structures vs ASE | 21 rules | 21/21 | 100.00% | 4.351e-15 Å (maximum deviation from ASE) | 33.033 |
| Data Plotter — curve fitting (NIST StRD), analysis & import | 4 NIST StRD fits (2 datasets × 2 starts), peak models, processing, import | 193 rules | 193/193 | 100.00% | 1.253e-9 relative (largest deviation from NIST certified values) | 519.036 |
| Figure Maker — layouts, building blocks, pictures, export & journal checks | 205 building blocks, 16 journal page sizes, 68 planted journal-check problems, 17 clean figures, 500 undo steps | 55 rules | 55/55 | 100.00% | 7.105e-15 cm (maximum snap-point / layout geometry error) | 259.140 |
| PDOS Analyzer — structure, picking & band analysis | 96 neighbour queries vs ASE on 6 cells, 4 cells vs spglib, 32 + 54 band-moment cases vs NumPy | 51 rules | 51/51 | 100.00% | 2.842e-14 Å or eV (maximum deviation from ASE / NumPy) | 7186.441 |
| ✦ Assistant — plan checking, navigation & applying | 534 everyday requests (469 read without a model), 3000 random model plans, 19 tools by name, 8 tools applied | 42 rules | 42/42 | 100.00% | —  (structural/rule validation) | 1795.767 |

## Interpretation notes

- A validation unit is a suite-defined independent rule, analytical case, channel metric, or dataset acceptance/rejection check.
- The workbook deviation is a comparison with the supplied Excel workbook and includes differences caused by rounded constants. The analytical ZPE reference is reported separately.
- Runtime values are single-run wall-clock measurements on the recorded machine; use repeated trials for formal performance claims.
- Every module-specific JSON report contains its detailed provenance, tolerances, cases, and diagnostics.
