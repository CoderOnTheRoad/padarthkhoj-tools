# Test data for the "Load test data" buttons

These files are loaded only when someone presses **Load test data** in a tool. They come from the Padarthkhoj benchmark set (`benchmarks/fixtures/`), so the same data that is validated by `npm run benchmark` can be tried in the browser.

| File | Used by | Source |
|---|---|---|
| `halfc1.cif` | Structure-to-QE Studio, Crystal Variant Generator, Preset Reaction Pathways, Custom Pathway Designer (catalyst), Structure Gallery, Image Studio, QE Output Studio (Extract Coordinates) | `bader/qe-real-002/halfc1.cif`: real 204-atom catalyst, C116 N8 H80 |
| `full.cif` | Structure Gallery, QE Output Studio (Extract Coordinates) | `bader/qe-real-001/full.cif`: real 336-atom structure, C200 N16 H120 |
| `rutile.cif`, `CeO2.cif`, `ZnO.cif` | Powder XRD Simulator, Structure Gallery, Image Studio | `xrd/`: standard reference structures (CIFs written by pymatgen) |
| `halfc1_ACF.dat`, `halfc1_scf.in` | Bader Charge Studio, QE Input Studio | `bader/qe-real-002/`: real QE Bader set, valence density, 584.0022 e |
| `2NCB_Fe_atm29_wfc2_p.pdos`, `2NCB_Fe_atm29_wfc3_d.pdos` | QE & VASP PDOS Analyzer | `orbital-metrics/qe-real/`: real spin-polarised `projwfc.x` files for Fe atom 29 (p, d); Fermi energy −1.746 eV. They are stored under plain names because web servers cannot serve the `#` in QE names; the button restores the original names `2NCB_Fe.pdos_atm#29(Fe)_wfc#2(p)` and `…wfc#3(d)`. |
| `2NCB_Fe_atom29_pd_pdos.csv`, `2NCB_Fe_atom29_d_pdos.csv` | DOS Plotter, Orbital Metrics Calculator | Made from the two PDOS files above with the app's own PDOS export (Fermi energy −1.746 eV) |
| `2NCB_Ag_vcrelax.out` | QE Output Studio (OUT → CIF, Interrupted Run Fixer) | `qe-output/real/`: real 49-atom vc-relax output, 14 ionic steps |
| `2NCB_Ag_vcrelax.in` | QE Output Studio (Interrupted Run Fixer, .in + .out mode) | The input that produced `2NCB_Ag_vcrelax.out`, supplied by the author (49 atoms; settings and every starting position match the output to 1e-5 Å). The run itself converged, so the fixer builds a restart from its final geometry. |
| `CO.cif`, `OOH.cif`, `NH3.cif` | Custom Pathway Designer | Molecule CIFs built from the app's intermediate templates, as in the Custom Pathway benchmark |
| `free_energy_branched.csv` | Free Energy Diagram Studio | The `branched-tab` case of the Free Energy benchmark |

The ZPE & TS Calculator's test data (seven frequencies) is built into the page and comes from the supplied ZPE/TS workbook used in the benchmark.

In the public copies of `2NCB_Ag_vcrelax.in`, `2NCB_Ag_vcrelax.out` and `halfc1_scf.in`, the cluster folders (`outdir`, `pseudo_dir` and the matching paths in the output) were replaced with `./tmp` and `./pseudo`, so that no personal account names are published. No other line was changed; the originals in `benchmarks/fixtures/` are untouched.
