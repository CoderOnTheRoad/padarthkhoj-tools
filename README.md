# Padarthkhoj Tools

<img src="./public/padarthkhoj-logo.webp" alt="Padarthkhoj: AI-DFT Platform for Materials Discovery" width="480">

Padarthkhoj Tools is a browser-based computational materials-science workbench from Padarthkhoj Lab. It combines crystal editing and visualization, a surface and molecule builder (slabs, molecules, clusters and heterostructures), a multi-structure gallery, publication-quality structure images, powder X-ray diffraction simulation, preset and custom reaction-pathway construction, Quantum ESPRESSO input/output workflows, QE and VASP Bader-charge analysis, QE and VASP projected density-of-states analysis, DOS plotting, orbital metrics, vibrational thermochemistry, and free-energy diagrams.

The article about Padarthkhoj Tools is published in *ACS Applied Energy Materials* (2026): [https://doi.org/10.1021/acsaem.6c03654](https://doi.org/10.1021/acsaem.6c03654). See [Citation](#citation).

What has changed since version 1.0.0 is listed in [CHANGELOG.md](./CHANGELOG.md). Both versions can be opened or downloaded: [Downloads](https://coderontheroad.github.io/padarthkhoj-tools/versions/). Step-by-step help for Mac and Windows: [Installation guide](https://coderontheroad.github.io/padarthkhoj-tools/install/).

The application is a static, client-side SPA built with vanilla JavaScript, Vite, Three.js, and JSZip. Uploaded scientific files remain in the browser; no backend is required.

## Requirements

- Node.js 20 or newer
- npm
- A modern browser with WebGL support

## Development

```bash
npm ci
npm run dev
```

For architecture, data contracts, directory ownership, and contributor guidance, see [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md).

## PDOS analysis and PKDOS CLI

The **PDOS Analysis** module reads multiple standard Quantum ESPRESSO `projwfc.x` files or a projected VASP `DOSCAR` locally in the browser. It detects atoms, orbital channels, spin mode and supported orbital resolution; validates energy grids; applies an optional energy-reference shift; plots the summed curves; and exports CSV, PNG or SVG files. For VASP species contributions, upload the matching `POSCAR` or `CONTCAR` alongside DOSCAR; the application validates the atom count and maps the ordered DOSCAR ions to their chemical species.

**Pick atoms on the structure.** Add the structure of the same calculation — the pw.x input (`.in`, with `ATOMIC_POSITIONS`), a CIF, or for VASP a `POSCAR`/`CONTCAR` — together with the PDOS files or later (a button offers the other half after either upload). Atom *k* of the structure must be atom *k* of the PDOS files: the element of every atom and the atom/ion count are checked, and a mismatch is shown as a warning that names the first wrong atom. Choose **Pick on structure** to:

- click, Shift-click or box-select atoms in the 3D view (supercell images map back to their atom; hover shows the atom's DOS); labels by number or element;
- **Quick select:** by element, **within X Å of atom N** (periodic nearest images), **symmetry-equivalent sites** (space group from moyo), and saved **groups** that can be compared as separate curves;
- **Curves to plot:** total, s/p/d(/f) and the m-components, with the spin view (both, up, down, sum) as before;
- **Plot cumulative:** the summed curve of the selection, exported as CSV with the chosen orbitals;
- **Export each atom:** a list of the selected atoms with orbital tick boxes per atom; every atom becomes its own CSV file, saved together in a ZIP with a `selection.json` that restores the selection when it is loaded again;
- **5 · Band analysis:** band centre, width, area and the part up to E<sub>ref</sub> per atom or group in a window, a table to export, atoms coloured in 3D by any of these values (one-hue colour bar), and the difference curve of two groups.
- **One-click picks:** "Fe d + neighbours p" (one chip per metal) saves the metal and its first neighbours as two groups, each with its own orbitals; any group can use its own orbitals.
- **Group library:** keep groups in the browser or as a `.json` file and load them into another project (only where every grouped atom is the same element).
- **Hover link:** hovering a group's curve, legend entry or row lights up its atoms; hovering an atom makes its groups stand out on the graph.
- **E<sub>F</sub> from pw.x:** drop a pw.x `.out` with the PDOS files and E<sub>ref</sub> is set from it (nscf before scf before relax).
- **Undo / redo, projects and a guide:** <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd>; **Project ▾** saves a `.pkpdos` file with the data (or settings only); **? Guide & shortcuts**; an element key over the structure with **Save picture (PNG)**.
- **Send to DOS Plotter + occupation & centres** opens the curves there with the same window and the occupation and band-centre texts placed.

The column names of the cumulative curve changed from `LDOS_*` to `total_*`. The "∫ ≤ E<sub>ref</sub>" value is the number of states in the window from the PDOS as written by the code, not a corrected electron count.

Both PDOS Analysis (card **4 · Smoothing & integration**) and the DOS Plotter (**Analysis** tab) share the same smoothing and integration tools:

- **Smoothing for display:** Gaussian broadening with a σ slider (0–0.5 eV, default 0.1 eV; 0 = raw) or a Lorentzian of the same width. The area under each curve is kept exactly, the raw curve can be shown faintly behind, and a warning appears when σ would blur the band gap or the DOS at E<sub>F</sub>.
- **Integration window:** drag across the plot, drag either edge, type the limits, or use a preset (up to E<sub>F</sub>, valence band, conduction band, ±1 eV around E<sub>F</sub>). The area under each visible curve is shaded and ∫DOS dE is listed for the total, each element and each orbital, with up, |down| and their sum for spin-polarised data, and each orbital's share in %. An optional cumulative ∫DOS curve uses a second axis.
- Integrals, shares and band edges always come from the **raw** data (trapezoid rule), never from the smoothed curve. The table exports as CSV, and the shading is part of PNG and SVG exports.
- In PDOS Analysis, Shift-drag pans the plot and the wheel zooms. In the DOS Plotter, E<sub>F</sub> is taken as 0 eV, as in CSV files exported by PDOS Analysis.

The independently installable Python command-line edition is kept in [`tools/pkdos-cli`](./tools/pkdos-cli). The web application offers the prepared archive at `public/downloads/pkdos-cli.zip`.

## DOS Plotter

The separate **DOS Plotter** consumes one or more standardized CSV files exported by PDOS Analysis. Each CSV becomes an editable dataset with per-channel visibility, labels, colors, and line styles. Figures can be rendered individually, as selected overlays, or as automatic multipanel layouts. Spin-down columns are recognized from their names and can be mirrored below zero.

CSV files from PDOS Analysis carry a short `#` header (title, atoms, orbitals, spin, E<sub>ref</sub>, legend labels such as `p ↑` or `d_{z^2}`), which the DOS Plotter uses for the dataset name and legend; files without it are read as before. A ZIP of per-atom files is opened in one step, and **Send to DOS Plotter** in PDOS Analysis hands the curves over directly (a message offers to open the DOS Plotter).

Plot styles include palettes, fonts, line width, background, grid, legend, Fermi/reference line, axis labels, and manual/automatic ranges. A finished style can be saved in browser storage as a named template, applied to the current dataset or every uploaded dataset, and imported/exported as versioned JSON. Output includes size/DPI-aware PNG (text keeps its point size at any DPI), TIFF, editable vector SVG, PDF, the plotted data as CSV, and batch ZIP export of selected datasets.

- **Overlay** is a figure of its own: colour by dataset or orbital, short or grouped legend names, stack offset, per-dataset shift / scale / normalise, and a difference A − B curve. **Stacked panels** share the energy axis, with (a), (b) letters.
- **Canvas size** in in, cm or px with journal presets and a true-size preview. **Marks:** Fermi line, extra lines, shaded regions, text and arrows, peak labels; per-curve width, scale, offset, opacity and order; rotated axes, frames and an inset.
- **Occupation and band centres on the plot:** texts such as `p↑_{occ}[−2, 0] = 3.42` and `ε_{p↑} = −1.95 eV` and centre lines, for visible or all curves, coloured like their curve, draggable and editable, updated with the window.
- Long legend names are shortened in the middle (hover shows them in full); **Columns: Auto** fits the legend to the space.

## Surface & Molecule Builder

The **Surface & Molecule Builder** makes starting structures for DFT. Every tool is explained, with references, on its **📖 Methods** page (`public/docs/structure-builder.html`).

- **Slabs:** type (h k l) or (h k i l); the plane is drawn through the crystal before you cut. Every termination is listed with its gap, broken bonds per nm² and Tasker polarity type. Choose the number of atomic planes, the vacuum, fixed bottom planes, and the same plane on top and bottom.
- **Editing:** supercells (presets such as √3×√3 R30° or any whole-number matrix), vacuum measured perpendicular to the surface, empty boxes; select by click, box, element, layer, distance or whole molecule; copy, cut, paste (duplicates are merged), delete, change element, fix atoms; move and turn atoms with the mouse while the bonds update; hide a bond (display only) or break it (optionally capped with H).
- **Symmetry:** space group, Wyckoff positions and operations (moyo, the successor of spglib, running in the browser); impose the symmetry; conventional and primitive standard cells. Molecules get their point group, with the axes and mirror planes drawn.
- **Molecules:** about 100 templates. 25 small molecules use experimental geometries (NIST CCCBDB); the rest are force-field geometries (OpenChemLib, MMFF94s). Online search fetches any compound from PubChem; its compound number, link and retrieval date are written into every file saved from that structure. Molecules are placed on top, bridge and fcc/hcp hollow sites.
- **Build molecule:** from SMILES, by growing atoms from a selected atom, with bond orders, automatic hydrogens and a force-field clean-up.
- **Passivation:** hydrogen along the missing bulk bonds, pseudo-hydrogens for compound semiconductors, or H/OH for oxides.
- **Clusters:** spheres, polyhedra, Wulff shapes and 2D flakes cut from a crystal, with passivated edges and a vacuum box.
- **Heterostructures:** coincidence cells by the Zur–McGill method, with the strain tensor, the mismatch along each vector, the twist angle and the moiré period; the strain can go into either layer or both.
- **Several windows:** every structure opens in its own window (tabs, two or four side by side, or floating). Windows share one clipboard, accept atoms dragged from another window, and feed each other's tools (bulk for a slab, top layer of a heterostructure, molecule to place). A window can be popped out into its own browser window and stays connected. Results open in a new window.
- **Output:** CIF, POSCAR, pw.x input (with an optional dipole correction for slabs), XSF, XYZ and MOL; "Open in Builder" buttons in the Structure Gallery, Structure-to-QE Studio and QE Output Studio.

All geometries from the builder are starting points: relax them with DFT.

## Quantum ESPRESSO inputs

**Structure-to-QE Studio** and **QE Input Studio** write inputs for SCF, relaxation, DOS, bands, charge density, Bader and vibrational runs, with a submit script. All values are starting points: converge cutoffs, k-points and smearing for your material.

- **Cell in QE input:** the full cell you see in the viewer (default), or the primitive cell (default for bands). The primitive cell is offered only when it holds the same atoms.
- **Relaxation mode:** `vc-relax` (atoms and cell) or `relax` (atoms only). For a slab, wire or molecule, atoms only is the usual choice, and the panel says so.
- **SCF:** `conv_thr`, `mixing_beta` and whether an unconverged SCF stops the run.
- **Pseudopotentials** come from a fixed list per element and start with a PBE file. A warning appears when the names show different functionals. The UPF files are not read, so check valence, relativistic treatment, cutoffs and `pseudo_dir` yourself.
- **DFT-D3 and vibrations:** the vibrational workflow uses two-body D3 (`dftd3_threebody = .false.`), because `d3hess.x` supports nothing else. Relax the geometry with the same setting (**Three-body D3 term → Off**).
- **Vibrational inputs are single-q** (Γ by default). Full phonon sampling needs external configuration.

## Band-structure k-paths

For a Quantum ESPRESSO `bands` workflow the Input Editor chooses a starting k-point path itself. It finds the Bravais lattice from the cell that pw.x builds, takes the standard path of Setyawan & Curtarolo (*Comput. Mater. Sci.* 49, 299 (2010)) for that lattice and its variant, and writes the points in the reciprocal vectors of the input, so they are correct for every `ibrav`. A warning appears when the cell holds several primitive cells (folded bands). The link **📖 How the path is chosen** in the band-path panel opens `public/docs/k-paths.html`, which lists every lattice variant with its points, path and references. For centred lattices the generated input now holds the atoms of the primitive cell that pw.x builds.

You can type your own points (label and coordinates, fractions allowed), change the order and set breaks. An incomplete path gives a draft, and the submit script stops before pw.x. The file `<name>_path.json` lists the rows of each segment in the band output, for plotting.

The path is chosen from the cell alone. When the atoms have lower symmetry than the cell, a warning names the extra segments. It assumes time reversal and does not consider magnetic order. SeeK-path is not run in the app, so check the path for your crystal.

## Partly occupied and disordered crystals

A calculation needs whole atoms, so the editing tools and QE inputs refuse a crystal with partial, unknown or alternative sites. **Make ordered structure…** in the message builds ordered supercells with the wanted composition: vacancies, split sites and disorder groups are handled, symmetry-equal arrangements are listed once, and large cases are sampled at random from a seed. The structures are not ranked by energy. XRD and the viewers still open the original file.

## QE outputs of interrupted runs

**QE Output Studio** uses only complete geometries and says whether the one shown is final, the latest complete one or the starting one. Saved names end in `_final`, `_latest` or `_initial`. "Final" means that pw.x printed complete final coordinates; check convergence separately.

## ZPE & TS Calculator

Harmonic vibrational contributions (ZPE, thermal energy, entropy and TS) from frequencies in THz or cm⁻¹. Only positive modes are used; imaginary, zero and invalid values are listed and counted. The result is the contribution of the accepted modes, not a complete thermochemical correction. A failed calculation clears the old result.

## Names for ∫DOS

The Orbital Metrics Calculator and the DOS Plotter can call the integral of the DOS **occupancy** (default), **occ**, **integrated_weight** or **ISW** (integrated spectral weight). It is the same number and is not automatically an electron count: it depends on normalization, spin convention, projection and energy window.

## Structure files: formats and conversion

Every tool that shows or uses a crystal structure opens these formats: CIF Editor, Structure Gallery, Structure Image Studio, Powder XRD Simulator, the Intermediate Maker, the Custom Pathway Designer, the multi-structure generator, the Bader visualisation and the CIF → QE converter.

- **CIF**, with symmetry, occupancies and fractional or Cartesian coordinates;
- **POSCAR / CONTCAR (VASP)**, with selective dynamics and a negative (volume) scale. A VASP 4 file without an element line is read when the element names are on its first line;
- **Quantum ESPRESSO input (pw.x)**, with:
  - every `ibrav`, given by `celldm` or by `A, B, C` and the cosines;
  - `CELL_PARAMETERS` and `ATOMIC_POSITIONS` in any unit;
  - species labels such as `Fe1`/`Fe2`;
  - fixed atoms (`if_pos`);
- **Quantum ESPRESSO output**: the final (or latest) geometry, the fixed atoms and the forces of the last step;
- **XSF (XCrySDen, VESTA)**, with crystals, slabs, polymers, molecules, forces, and the last step of an animation;
- **XYZ and extended XYZ**: the last frame. Extended XYZ adds `Lattice`, `pbc`, forces and ASE's `move_mask`;
- **MOL / SDF** (V2000 and V3000), with its bonds and bond orders.

The format is recognised from the contents, so a pw.x input saved as `.txt` opens correctly. A molecule without a cell (XYZ, MOL) is shown in a box with 7.5 Å of vacuum on each side. The Powder XRD Simulator asks for a crystal instead.

**Save as** (Structure Gallery: File menu, one structure or all of them as a ZIP; CIF Editor: top bar; Image Studio: Export tab) writes any of six formats. Before saving, it lists exactly what the chosen format cannot keep. When a molecule is saved in a format that needs a cell, it asks for the vacuum.

| Kept in the file | CIF | POSCAR | QE input | XSF | XYZ | MOL |
|---|---|---|---|---|---|---|
| Unit cell | ✓ | ✓ | ✓ | ✓ (also slab/polymer) | ✓ extended XYZ | — |
| Space-group symmetry | written as P1 | — | — | — | — | — |
| Partial occupancies | ✓ | — | — | — | — | — |
| Fixed atoms | — | ✓ along a, b, c | ✓ along x, y, z | — | ✓ `move_mask` | — |
| Forces | — | — | — | ✓ | ✓ | — |
| Bonds and bond orders | — | — | — | — | — | ✓ |
| Species labels (Fe1, Fe2) | — | — | ✓ | — | — | — |

POSCAR groups the atoms by element, so their order can change. The window says so. CIF stores only lengths and angles, so the cell is turned to the standard orientation. In a written QE input the cutoffs, smearing, k-points and pseudopotential file names are placeholders to check. For MOL, molecules cut by the cell edge are made whole, and bonds of an endless network that cross the edge are reported as lost.

## Powder XRD Simulator

The **Powder XRD Simulator** calculates the powder diffraction pattern of one or more structures (CIF with occupancies, ions and displacement parameters, POSCAR, QE input/output, XSF or extended XYZ) using the kinematic model also used by VESTA/RIETAN-FP, pymatgen and GSAS. It includes:

- Waasmaier–Kirfel form factors and Chantler anomalous-dispersion corrections;
- isotropic or anisotropic Debye–Waller factors;
- Lorentz–polarisation with an optional monochromator;
- March–Dollase preferred orientation;
- pseudo-Voigt profiles (Caglioti U, V, W instrument resolution, crystallite size, microstrain) with the Kα₂ doublet.

A measured pattern can be overlaid for comparison. Patterns, reflection lists and figures (PNG, SVG) can be exported. The method and its validation against pymatgen and NIST standards are documented in [`XRD_VALIDATION.md`](./XRD_VALIDATION.md).

## Structure Image Studio

The **Structure Image Studio** produces journal-quality images of crystal structures as PNG, TIFF (LZW) or JPG, with the DPI stored in the file.

- **Selecting atoms:** click, Shift-click or drag a box; select by element, distance or layer.
- **Styling:** change the colour, size, style and opacity of the selected atoms; hide them; set bond widths and colours.
- **Highlight groups:** highlight several selections, each with its own halo colour, atom colour or both, with an optional legend.
- **Scene:**
  - finishes, lighting and soft shadows;
  - supercells, cuts and (h k l) surface slabs;
  - polyhedra.
- **Annotation:**
  - labels, measurements and notes;
  - axis triad, scale bar and colour bar;
  - colour atoms by height, coordination number, displacement or values loaded from a file (for example a Bader `ACF.dat`).
- **Text and export:**
  - the text font can be Arial/Helvetica, Times New Roman, Bookman Old Style, Calibri or Inter;
  - journal size presets, multi-panel figures, and rotating animations (GIF/video).
- **Templates and projects:** style templates and project files save the whole setup.

An **element key** (one ball and symbol per element) can be added and dragged box by box or as a group; the same key is available over the 3D views of the Bader Charge Studio, PDOS Analyzer and pathway tools, and as a block in the Figure Maker.

Several structures can be open at once: they appear as thumbnails under the picture, share a look or a view on request, and can all be exported as a ZIP. Structures can also be sent from the 3D viewers in other tools and from the Structure Gallery. When the Free Energy Diagram Studio asks for a picture of a state, a **Send picture back** bar returns the styled view with a transparent background.

## Free Energy Diagram Studio

The **Free Energy Diagram Studio** draws reaction free-energy diagrams for papers and analyses them with the computational hydrogen electrode (CHE).

- **Data:**
  - CSV with `step, path, energy` and optional `label` and `electrons` columns, in any order when a header names them;
  - an editable table: add, delete and sort rows;
  - several files open at once, chosen from a drop-down with ‹ › buttons;
  - undo/redo, project files, and diagrams that stay open while you use other tools.
- **Reaction tab (CHE):**
  - presets for OER, ORR (4e/2e), HER, CO₂ → CO / HCOOH / CH₃OH / CH₄, CO → C₂H₄ and NRR;
  - the applied potential vs RHE or SHE (with pH);
  - limiting potential U<sub>L</sub>, overpotential η and the potential-determining step, highlighted on the plot;
  - ΔG written on the steps; results as CSV.
- **ΔG builder:** free energies from DFT total energies. It reads QE outputs or typed energies for:
  - the clean surface, each adsorbed state and the gas references;
  - corrections, typed in or worked out from vibrational frequencies.
  
  The chemistry of each state comes from its label (`*COOH`, `CO2 + *`, `*O + C2H4`), including the number of H⁺/e⁻ pairs. An atom-balance check catches mistyped labels, and the full table downloads as CSV.
- **Reaction → ΔG for many catalysts:** type the reaction once (`* + CO2 + H+ + e- -> *COOH`, one step per line, branches allowed), give each free molecule an energy and correction, and drop the pw.x or VASP outputs (OUTCAR, OSZICAR, vasprun.xml) of any number of catalysts, named `catalyst_state` or one folder per catalyst. The table gives ΔG of every step, U<sub>L</sub>, the limiting step and η per catalyst, saves as one master CSV or Excel file that opens again after editing, and turns ticked catalysts into a comparison diagram or one diagram each.
- **Comparing catalysts:** **Compare…** puts one path from several open diagrams into one figure. The Reaction tab then lists U<sub>L</sub> and η for each catalyst.
- **Look:**
  - state names beside the levels or under the x-axis, with chemical formatting (CO2 → CO₂, H+ → H⁺);
  - background: white, transparent, dark or any custom colour (text turns light on dark colours), and an optional colour for the plot area;
  - striped bands behind the steps: two alternating colours, band width, solid or a gradient fading up or down that is gone at a chosen height. Each band can also have its own colour, fill, direction and height (with a slider), or be hidden;
  - faded (grey) alternative paths, off-path states and labelled arrows;
  - a **Levels** picker with four picture buttons (Sticks, Sticks + symbol, Symbols only, Rounded bars) that shows only the size controls for the chosen style. **Connecting lines** have their own section, and **Paths** sets each path's colour, lines and symbol, with a mark and a reset for paths styled on their own;
  - a title and panel letter;
  - structure pictures beside states, from an image file or drawn in Structure Image Studio. Drag them to move them; drag a corner to resize.
- **Export:**
  - journal widths (8.3, 12, 17.1 cm, slides), ratio presets with a lock, and a ratio suggested from the number of steps;
  - sizes in cm, mm, inch or pixels, with text sizes in points;
  - PNG, TIFF and JPG with the DPI stored, or vector SVG and PDF;
  - the preview has the exact shape and background of the file (before anything is plotted, the empty figure follows the app's light or dark theme);
  - **Same plot box for all open diagrams** gives several figures identical axes, so panels line up.

## Data Plotter

An Origin-style worksheet and graph for any x–y data (sidebar → **Plotting**).

1. **Get data in:** **Import** (CSV, TSV, `.txt`/`.dat`/`.xy`/`.out`, Excel `.xlsx`), drop files on the window, or copy columns in Excel/Origin and press <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>V</kbd> on the sheet. The import window shows a live preview and detects the separator, names and units rows, comment lines and a decimal comma; change anything that was guessed wrong.
2. **Set the columns:** each column has a role (X, Y, Y error, X error, Label) in its header. Click a header to rename it, set units, or calculate it with **Set values** (`col(B)*Ha`, `ln(col(C))`, `i`).
3. **Plot:** select Y columns (click headers; Shift/Ctrl for more) and press Line, Scatter, Line + symbol or Column, or pick any type from **More plots ▾**. A Y-error column right after a Y column becomes its error bars. **Plot setup** (in the same menu, or <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>) lets you choose the sheet, X, Y and error columns and the target graph yourself.
4. **Edit by clicking:** click a curve, an axis, the legend or a label on the figure; its settings open on the right. Drag the legend and labels. Labels accept `E_{F}`, `cm^{-1}`, `\Delta`, `\AA`, `**bold**`.
5. **Export:** **Export** opens a window with a preview, the journal size (ACS, RSC, Elsevier, Nature, APS, or any size in cm) and the final pixel size; save PNG/TIFF (300–1200 DPI) or vector SVG/PDF, **Copy to clipboard** (PNG for Word or PowerPoint), or **All graphs (.zip)**. The Page tab's **Journal style** sets size, font, line widths, ticks and frame for ACS, RSC, Elsevier, Nature, APS or slides in one step. Save the look as a template, or the whole project as a file.

**Worksheet.** Drag over cells to select a block; <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>C</kbd> copies it to Excel and <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>V</kbd> pastes from the selected cell. The Data tab inserts and deletes rows, masks points (left out of plots and fits), fills a column with a series, sorts, moves columns (plots follow) and sets the number format. Several files can be imported at once with the same settings, into one sheet or one sheet each. The view buttons show the sheet, the graph or both.

**Graphs.** A project holds several graphs (tabs above the figure); data from another sheet opens in a new graph. Plot types: line, scatter, line + symbol, column, area, step, histogram, box plot, violin, heat map and contour (X, Y, Z columns, with a colour bar), and polar; **Waterfall** stacks curves (XRD, DOS, spectra). The Axes tab sets linear/log scale, range and step, reversed axes (e.g. binding energy), axis breaks, the top and right axes (line with ticks, line only, or none), tick-label format and rotation, and your own tick labels (`1=Pt; 2=Pd`). A text column used as X becomes category labels. The Text tab adds lines and regions in data units (a dashed line at E<sub>F</sub>, a shaded energy window, arrows, boxes), text labels, and legend columns and order. **⊞** makes a multi-panel layout of existing graphs: stacked with a shared x axis, grid, side by side, or an inset, with (a), (b) labels and the plot areas lined up.

**Analyze tab.** Fits (linear, polynomial, Gaussian, Lorentzian, pseudo-Voigt, exponential, power law, Arrhenius, **several peaks** for deconvolution, or your own formula such as `a*exp(-x/b) + c`) report each parameter with its standard error, R², χ², reduced χ² and the parameter correlations, optionally weighted by the Y errors; the fitted curve and residuals are added as columns. Each parameter can be given a start value, fixed, or limited, and warnings flag fits that should not be trusted (not converged, a parameter at a limit, errors larger than values, strongly correlated parameters). Confidence and prediction bands can be drawn at any level, and a **global fit** fits every curve of a graph at once with shared parameters. Every fit is kept in the project and can be saved as a sheet. Also: Savitzky–Golay or moving-average smoothing, polynomial or straight baseline subtraction, normalisation, peak finding with FWHM (and marking the peaks), area, running integral, derivative, and interpolation onto a new grid. Choose the x range by typing it or by zooming (zoom box in the toolbar) and pressing **Use the visible range**. Moving over a curve reads the nearest point. Interpolation can be linear, natural cubic spline or shape-preserving PCHIP. The **Analysis log** at the bottom of the tab records what was done to the data (imports, formulas, fits, processing, statistics, exports) and is saved with the project.

**Statistics and data tools.** The Data tab's **Statistics** works on the selected columns: summary table, correlation matrix with p-values, one-way ANOVA and t-tests (Welch, equal variance, paired, one sample), checked against SciPy. Formulas can read another sheet (`col(Sheet2!B)`), use `if()`, and whole-column functions (`col(A) - mean(col(A))`, `cumsum`, `diff`, `norm`). Date columns are recognised and plotted on a date axis; an empty cell breaks a line. In the Plot tab, **Split by** turns long-format data into one plot per group, a **Y error −** column gives asymmetric errors, errors can be drawn as a shaded band, and scatter points can be **coloured by** or **sized by** another column.

**Working faster.** Right-click a column header, cells or the graph for a menu. The warnings bar and **Results** row under the graph show fit warnings and every fit and statistics result. Coloured dots in the column headers show which plots use a column. Lines, arrows, boxes and bands can be dragged and resized by their handles. Press <kbd>?</kbd> for the keyboard shortcuts. Curves with millions of points stay fast: only what can be seen at the drawing resolution is drawn, so peaks and dips are kept.

**Figure recipes.** **Recipes** in the toolbar makes finished, editable figures from your columns in one click: parity plots (one panel per model, coloured by a category, or two sheets compared), residual stems and residual vs actual, hit-rate dot rows, profiles with group bands and stacked trend panels, category heat maps, box + jitter, grouped bars, winner shares, bars with value labels, strip + mean, correlation matrices, contour maps from a formula, scatter + fitted curve, scatter coloured by a value, scree plots, importance and diverging bars, and outliers with z bars. Each recipe guesses its columns from their names or kinds (change any of them), asks only for its options, puts computed tables into new sheets and never changes your sheets. Choose the **SAC paper** style (the study's colours for models, metals and site types) or **Neutral**. Under an empty graph, **What next?** suggests recipes that suit your data. A recipe graph shows a badge when its data changed; **Rebuild from the data** makes it again. **Save as recipe** turns any graph, layout page or recipe result (with your changes) into a recipe of your own to use on other data; **presets** keep a recipe with its columns, options and data-file names for the next experiment.

**Reshape and summarise.** The Data tab filters rows (`Metal == "Fe" and dG < 0.5`), sorts by several keys with your own category order, groups (mean, SD, count, min, max, sum, median, share), pivots, melts and maps codes to labels; results go into new sheets. Metrics (R², MAE, RMSE, Pearson r, Spearman ρ, count within ±tolerance) can be shown in a **Metrics box** that updates with the data. **Shade groups by** a column draws alternating bands with group names; crowded **point labels** move to a free side; templates are saved and applied in parts (page, axes, fonts, plot styles, legend, text, layouts) and never keep data. The **schematic page** is a drawing page without axes for small pictures; for full figures use the Figure Maker.

**From other tools.** The XRD Simulator (export menu), PDOS Analyzer, DOS Plotter and Orbital Metrics Calculator have an **Open in Data Plotter** button that opens their curves or table as a new sheet and graph. **Send to Figure Maker** (Export window or the graph's right-click menu) puts the graph into a multi-panel figure.

Projects are kept in the browser between visits (large ones in IndexedDB). Excel files are read in the browser with the zip library the app already uses (old `.xls` files: save as `.xlsx` or CSV). Code: `src/pages/DataPlotter.js` and `src/pages/dataPlotter/` (sheet, panels, analysis, recipes, templates, schematic, export); `src/lib/dataImport.js` (import); `src/lib/dataTransform.js` (filter, sort, group-by, pivot, melt, codes); `src/lib/plotRecipes.js` and `src/lib/plotUserRecipes.js` (recipes, styles, presets, saved recipes); `src/lib/plotTemplates.js`, `src/lib/plotSchematic.js`, `src/lib/plotBands.js`; `src/lib/plotCore.js` (axes, labels, formulas, plot types, layouts and the renderer used for screen, PNG and SVG/PDF); `src/lib/plotAnalysis.js` (fitting, bands, global fits and processing) and `src/lib/plotStats.js` (statistics and splines), both validated in `benchmarks/scripts/run-data-plotter-benchmark.js`; `src/lib/plotterHandoff.js`. Unit tests: `test/dataPlotter.test.js`, `test/plotRecipes.test.js`, `test/plotUserRecipes.test.js`, `test/plotS7.test.js`, `test/plotPolish.test.js`.

## LaTeX-style text in the plotters

Every label box in the Data Plotter, Free Energy Diagram Studio, DOS Plotter, PDOS Analyzer, XRD Simulator and Figure Maker uses one text engine, drawn the same on screen and in PNG, TIFF, SVG and PDF:

- symbols such as `\alpha`, `\Delta`, `\pm`, `\leq`, `\rightarrow`, `\AA`, `\degree` (about 320), with autocomplete and a symbol palette while typing;
- sub- and superscripts that nest and stack: `E_{F}`, `cm^{-1}`, `e^{-E_{a}/k_{B}T}`, `\Delta G_{N_2}^{\ddagger}`; `$…$` for math (italic letters, LaTeX spacing);
- `\mathrm`, `\mathbf`, `\text`, `*italic*`, `**bold**`, fractions, roots, accents, colours (`\textcolor{red}{…}`), sizes and line breaks (`\\`);
- chemistry and units: `\ce{Fe^{3+}}`, `\ce{H2O}`, `\SI{1.25}{eV}`, `\si{kJ.mol^{-1}}`.

A bare `_` or `^` is printed as typed, so column names like `pred_MLR` stay readable; use `_{…}` and `^{…}` for scripts. Unknown commands are shown as typed. Code: `src/lib/texText.js`, `src/lib/texInput.js`; tests `test/texText.test.js`.

## Figure Maker

A page for whole figures (sidebar → **Plotting**): put graphs, pictures and drawings together, add panel letters, check the figure against a journal and export it.

1. **Page and panels:** **New** starts from a page size, a journal column width (Nature, ACS, RSC, Elsevier, Wiley, Science) or one of your templates. **Layout** splits the page into panels (1 × 2, 2 × 2, 3 × 1, big + 2, or any rows × columns) and letters them a, b, c (or (a), A, i…) by rows or columns; panels can be merged and split, and what is on a panel moves with it.
2. **Draw:** lines, arrows, curves, boxes, ellipses, polygons and text (with `E_{F}`, `\Delta`, `cm^{-1}` as in the plotters), with rulers, guides, a grid, snapping, layers, grouping, alignment and undo/redo.
3. **Building blocks** (Shapes tab): 205 small pieces to build science pictures yourself, like Office shapes: orbital lobes, energy levels, spin arrows (full or half heads), orbital boxes, wells and bands, reaction and curly arrows, atoms and bonds, molecules and adsorbates (H₂, CO₂, H₂O, OH*, OOH*, COOH*…), material motifs (graphene, nanoparticles, perovskite, MOF node…), computational pieces (supercell, slab, Brillouin zones, k-paths), electrochemical cells and devices, characterisation instruments, lab glassware, physics and circuit symbols, mini plots and condition symbols. Search them, star favourites, drag them onto the page and save your own groups as **My shapes**. Pieces have snap points, so a spin pair clicks onto a level and a connector onto a level's end (hold Alt to place freely). All are drawn by the app's own code.
4. **Pictures:** **Picture**, drag and drop, or paste (PNG, JPG, GIF, WebP, BMP, SVG, TIFF, PDF first page). Crop, fit or fill a panel, round or circular masks, brightness and contrast; set the pixel size from a known length and add a scale bar that follows the picture; zoom boxes with an enlarged copy and connecting lines.
5. **Graphs from the other tools:** **Send to Figure Maker** in the Data Plotter, Free Energy Diagram Studio, DOS Plotter, PDOS Analyzer and XRD Simulator puts the graph on the page as a vector picture at its true size (so its text keeps its point size); Structure Image Studio and Bader Charge Studio send a picture at the size and resolution set there. You stay in the tool and can send several, then open the Figure Maker. Sending the same graph again updates the copy on the page (same place and width); **Unlink** keeps a copy as it is.
6. **Export** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>E</kbd>): PDF or SVG (vector; text stays text), PNG or TIFF at 300, 600 or 1200 dpi, white or transparent background. **Check for** a journal lists what to fix before submitting: page width (one click sets the journal width) and height, text smaller than the journal's minimum, lines thinner than its minimum, photos below the needed dpi, graphs that were shrunk (their text is smaller than set in the tool), missing pictures, anything outside the page and non-standard fonts; **Show** selects the objects. Each journal's numbers link to its figure guide; confirm them there before submitting. Graphs sent from tools stay vector in SVG; in PDF they are embedded as pictures (about 600 dpi).
7. **To PowerPoint or Word:** copy objects with <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>C</kbd> and paste them there as a picture with a transparent background. **Copy page as picture** in the Export window copies the whole page. For editable parts, export SVG and use **Convert to Shape** in PowerPoint.
8. **Files:** **Save** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>S</kbd>) writes one `.pkfig` file with the pictures inside; **Open** or drop it on the page to continue. **Save current as template** (in New) keeps the page, panels, letters, text and drawings without the pictures. The figure is also kept in the browser between visits.

Code: `src/pages/FigureMaker.js`; `src/lib/figureModel.js` (document, geometry, layouts, letters, pictures, undo, project file), `src/lib/figureDraw.js` (drawing for screen, PNG and SVG/PDF), `src/lib/figureShapes.js` and `src/lib/figureShapesMore.js` (building blocks), `src/lib/figureImages.js` and `src/lib/figureStore.js` (pictures, IndexedDB), `src/lib/figureHandoff.js` (Send to Figure Maker), `src/lib/figureExport.js` (journal presets, checks, templates). Unit tests: `test/figureModel.test.js`, `test/figureShapes.test.js`, `test/figureHandoff.test.js`, `test/figureExport.test.js`; benchmark `benchmarks/scripts/run-figure-maker-benchmark.js`. TIFF pictures are read with UTIF (MIT) and PDF pages with pdf.js (Apache-2.0), loaded only when such a file is opened.

## Tool rail in the 3D viewers

Every 3D viewer has the same six tools at the top of its left dock: **Select · Move · Delete · Measure · Undo · View**. Select picks atoms (Shift/Ctrl-click to add; a box in the Builder); Move drags the selection or shifts it by an exact amount in Å; View only turns the view. The Surface & Molecule Builder and the CIF Editor move and delete atoms in place; the other viewers open the structure in the Builder for Move and Delete.

**Move** has three modes:

- **Translate:** drag a selected atom in the screen plane, nudge with ▲ ▼ ◀ ▶ or the arrow keys by a step (Shift: 10 steps), or type Δx, Δy, Δz.
- **Rotate:** drag to turn the selection about its own centre, or type an angle about x, y or z.
- **Axis:** choose x, y, z, the cell vectors a, b, c, or your own axis, then drag left/right (or type an angle) to turn the selection about it. Draw your own axis across the structure with **✎ Draw** (its ends snap to atoms, bond midpoints and cell corners; Shift keeps it along x, y, z, a, b or c; drag its handles to adjust it), or make it **toward me** (along the line of sight), from **two atoms**, as a **plane normal** (three atoms) or from typed points. On an axis you can **move along** it, **flip** (180° turn), **mirror ∥** (in the plane holding the axis) or **mirror ⟂** (in the plane perpendicular to it; mirrors change handedness), and **align a bond** with it (click two atoms).

Shift-drag snaps to the step; every drag or Apply is one undo step and Esc cancels a drag. The geometry is checked against ASE (`npm run benchmark:transform`). Code: `src/lib/transformTools.js`, `src/lib/axisDraw.js`, `src/lib/toolRail.js`.

## Measuring, scale bar and ruler

Every 3D viewer has a ruler menu:

- **Measure:** click 2, 3 or 4 atoms for a distance, angle or dihedral. Values are drawn on the structure, listed, and saved as CSV. Distances use the nearest periodic image.
- **Scale bar (Å):** off by default; follows the zoom in round steps. Switching it on switches to the orthographic view, where the bar holds at every depth; in perspective it holds at the view centre and says so.
- **Cell lengths and tick marks on the cell edges:** a, b, c written on the cell, and a tick every 1 Å.
- **Ruler:** a graduated line you drag over the view. An end dropped on an atom sticks to it; between two atoms it reads the true distance, otherwise the distance as seen on the screen.

## ✦ Assistant (optional)

**✦ Assistant** in the top bar (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>/</kbd>) changes a tool's settings from plain requests such as "energy range −5 to 2", "legend outside right" or "open the surfaces tab". It is off by default and runs only on your computer.

- **Without a model** a quick reader handles common requests at once; suggestions, fill-in forms and **☰ What can I do here?** cover the rest.
- **With a model:** [Ollama](https://ollama.com) (recommended: `qwen3:8b` on 16 GB machines; downloads from ⚙ in the panel; models can live on an external disk via `OLLAMA_MODELS`) or WebLLM in the browser. Only freely licensed models are offered. Answers are checked against the tool's own action list and shown as an editable preview (Apply / Try it / Cancel, one undo step).
- **Writing and QE help:** figure captions and methods sentences from the current settings; explanations of common QE errors; pw.x parameter help; "check my input" for QE Input Studio.
- `npm run assistant:eval -- --model qwen3:8b` scores a real model on 534 requests.

## Undo, redo and project files

Undo and redo (buttons, <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd>, <kbd>Shift</kbd>+<kbd>Z</kbd> or <kbd>Y</kbd>) work in the Structure-to-QE Studio, Intermediate Maker, Custom Pathway Designer, DOS Plotter, PDOS Analyzer, Input Editor, Structure Gallery and the Surface & Molecule Builder. The Intermediate Maker, Custom Pathway Designer, DOS Plotter, XRD Simulator, multi-structure generator and the builder save and open **project files** (`.pk….json`). A project opened in the wrong tool is refused with a message naming the right one.

## Interface

- **Home** is the opening page: start buttons, common tasks, all tools with one line each, and the article to cite. Return to it with **Home** in the sidebar or by clicking the logo or the name.
- **Finding tools:** the sidebar groups the tools by topic (each with its own colour) and has a search box (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>) that also matches what a tool does ("band", "charge", "origin").
- **Settings** (bottom of the sidebar): menu mode, comfort, text size, style, **themes** (Graphite, Graphite with group tints, Aurora, Periodic, Notebook; dark and light), keyboard shortcuts (<kbd>?</kbd>) and **Reset app**, which clears this app's saved settings and data in the browser.
- **Settings panels** can be resized and hidden (<kbd>\</kbd>) in every tool and share one style; in crowded panels only the first section of each tab starts open.
- **Left menu panel:** a Full / Minimal (icons only) / Hidden switch at its bottom. When hidden, a ☰ button in the top bar brings it back, and <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>B</kbd> switches it too. On phones the menu is a slide-in drawer.
- **Uncluttered tool screens:**
  - downloads are grouped in an **Export ▾** menu;
  - explanations sit behind **?** buttons;
  - optional settings fold away until opened;
  - sections appear when they become usable.
- **Colour pickers** offer ready-made scientific palettes, including colour-blind-safe and greyscale sets.
- **Figure fonts:** Free Energy, DOS Plotter, PDOS and Image Studio share one font list (Arial/Helvetica, Times New Roman, Bookman Old Style, Calibri, Inter), so figures from different tools match.
- **Instrument-style controls:**
  - fields, drop-downs, sliders, check boxes and tables share one precise look;
  - number fields use monospaced, column-aligned figures;
  - invalid numbers are outlined in red.

  The whole look lives in `src/styles/scientificUI.css`, so removing its one line in `index.html` restores the previous style.

## Try it with test data

Every tool has a **▸ Load test data** button next to its upload area. It loads real files from the benchmark set, the same data that `npm run benchmark` validates, so each tool can be tried without your own calculations:

- catalyst and reference crystal structures;
- a QE Bader set;
- spin-polarised QE PDOS files and their CSV exports;
- a vc-relax input/output pair;
- molecule CIFs;
- a free-energy case.

The files sit in `public/examples/` and download only when the button is pressed. Their sources are listed in `public/examples/README.md`. In the public copies, cluster folder paths were replaced with `./tmp` and `./pseudo`.

## Data privacy and scientific responsibility

Uploaded structures and result files are processed locally in the browser. The static application does not require a server-side upload service. The public website counts visits and opened tools with [GoatCounter](https://www.goatcounter.com), without cookies and without anything from your files; Home has a switch to turn this off. The downloaded app counts nothing. Users remain responsible for validating pseudopotentials, convergence parameters, magnetic states, k-point paths, adsorption geometries, charge conventions, and all generated scientific results before using them in research.

## Citation

If you use Padarthkhoj Tools in your research, please cite the article, and give the release or commit you used:

> Ghosh, S.; Jadhav, O.; Thapa, R. Padarthkhoj Tools: Platform-Independent Web-Based, Plugin for AI/ML-Assisted Pipeline in Material Discovery. ACS Appl. Energy Mater. 2026. https://doi.org/10.1021/acsaem.6c03654

```bibtex
@article{ghosh_padarthkhoj_tools,
  author  = {Ghosh, Sourav and Jadhav, Om and Thapa, Ranjit},
  title   = {Padarthkhoj Tools: Platform-Independent Web-Based, Plugin for {AI/ML}-Assisted Pipeline in Material Discovery},
  journal = {ACS Applied Energy Materials},
  year    = {2026},
  month   = {12},
  issn    = {2574-0962},
  doi     = {10.1021/acsaem.6c03654},
  url     = {https://doi.org/10.1021/acsaem.6c03654}
}
```

The same details are in [`CITATION.cff`](./CITATION.cff), and behind **Cite** at the top of every page in the app.

## Verification

Run the complete local quality gate before submitting a change:

```bash
npm run check
```

This runs ESLint, the scientific regression suite, and the production build. The tests use checked-in CIF and QE fixtures to verify:

- Bravais lattice classification and `ibrav` mapping
- non-orthogonal cell vectors, `celldm`, and k-point meshes
- CIF symmetry expansion and special-position deduplication
- CIF export/reparse round trips within explicit numerical tolerances
- agreement between the CIF editor and batch-generator parsing workflows
- reaction-intermediate radius constraints, collision checks, and exported-CIF reparsing
- ACF.dat parsing, signed Bader-charge calculation, and formula-driven Excel export
- fractional and Cartesian CIF-to-QE coordinate conversion
- QE `vc-relax` final-coordinate extraction and CIF generation, and outputs cut at 150 random places
- the cell choice of QE inputs after edits, partial occupancies and disorder, and ordered structures
- relaxation mode, SCF settings, pseudopotential selection and two-body D3 for vibrational inputs
- ZPE & TS scope, mode counts and units; the four names for ∫DOS and templates written by version 1.0.0
- free-energy CSV parsing (labels, named columns, electrons), grouping, and ranges
- computational-hydrogen-electrode limiting potentials, overpotentials and presets
- ΔG building from total energies, label chemistry and the atom-balance check
- chemical typesetting of labels (subscripts and superscripts)
- CIF files with Cartesian coordinates
- escaping of file-derived values used in HTML
- spin and non-spin QE PDOS parsing, energy-grid validation, Fermi-level shifting, and summation
- standardized DOS CSV validation and reusable scientific plot-template round trips
- PDOS structure matching (pw.x input, CIF, POSCAR/CONTCAR), periodic neighbours, symmetry-equivalent sites, per-atom and cumulative exports, `selection.json`, band moments and the DOS Plotter CSV header
- DOS smoothing that keeps the area, window integration with spin up/|down|, orbital shares, band edges and window presets
- free energies of many catalysts from a typed reaction and pw.x/VASP output files, and the master CSV/Excel file
- the shared 3D-viewer tool rail (in-place versus Builder hand-off, exact shifts) and the Move tools (rotate, axes, flips, mirrors, align)
- powder XRD reflections, structure factors, multiplicities and intensities against reference patterns
- PNG/JPG resolution metadata and TIFF LZW encoding
- Structure Image Studio surface slabs, values files (including Bader `ACF.dat`), templates and undo/redo
- reading and writing CIF, POSCAR, pw.x input and output, XSF, XYZ/extended XYZ and MOL: every `ibrav`, units, fixed atoms, forces, bonds, molecule boxes and the Save-as loss list
- band-structure k-paths: lattice recognition, special points, typed and incomplete paths, the path file, missing segments of low-symmetry crystals, the pw.x primitive cell of centred lattices, and the documentation page against the generator
- the Surface & Molecule Builder: slabs, supercells, vacuum, copy/paste, symmetry, clusters and passivation, heterostructure matching, SMILES to 3D, and the PubChem source line in saved files
- undo/redo history and project files of every tool
- the scale bar and ruler maths, and measurements across the cell edge
- Data Plotter sheet transforms against pandas, model metrics against scikit-learn and SciPy, every figure recipe built from synthetic data (also from renamed columns and as a saved recipe), templates, presets, schematic pages and point labels
- the LaTeX-style text engine: symbols, nested scripts, math mode, chemistry and units, PDF printing of every symbol
- the Figure Maker: layouts and panel letters, building blocks and their snap points, pictures and scale bars, Send to Figure Maker, journal checks, templates and vector export
- the DOS Plotter figure renderer (clipping, rotation, peaks, plotted-data CSV), overlays, occupation and centre marks, and legend shortening
- the element key, PDOS projects and helpers (E<sub>F</sub> from pw.x outputs, metal + neighbours, group library)
- the ✦ Assistant: model answers and plan checks, the quick reader, licence filtering, pw.x input checks and help, QE error explanations and captions

Some regression tests use real benchmark files under `benchmarks/fixtures/`; keep that folder with the project.

GitHub Actions runs the same quality gate for pushes and pull requests.

### Scientific benchmark

```bash
npm run benchmark
```

This runs 26 benchmark suites against frozen real data, external references and synthetic controls. It writes paper-ready reports to `benchmarks/results/latest-unified.{md,csv,json}`. The latest run (25 December 2026) passed 3,232/3,232 validation units. The suites and their tolerances are described in [BENCHMARK_CATALOG.md](./BENCHMARK_CATALOG.md). They include:

- **Data Plotter fitting, statistics and recipes (193 rules):** Levenberg–Marquardt fits on the NIST StRD reference datasets Misra1a and DanWood agree with the certified parameters, standard deviations and residual sums of squares to about 10 significant figures; peak models, smoothing, integrals, peaks, baseline and import are checked against analytic values; confidence and prediction bands against the closed form; t-tests, ANOVA, correlation and splines against SciPy (to about 1e-14); sheet transforms against pandas, model metrics against scikit-learn, two-input fits against SciPy `curve_fit`, colour maps against matplotlib; all 24 figure recipes, general and saved recipes, templates, presets and the text engine;
- **Powder XRD Simulator:** checked against NIST SRM 640c line positions, NIST SRM 674a measured intensities and pymatgen (204 peaks, six structures);
- **Structure Image Studio:** PNG/JPEG/TIFF resolution and pixel-exact decoding, print sizes, surface slabs and values files;
- **Free Energy electrochemistry:** limiting potentials and overpotentials against the reference cases of Man et al. (2011) and an independent bisection search over 200 pathways;
- **Free Energy ΔG builder:** 200 random pathways recovered exactly from total energies, the atom-balance check, a real QE output, label typesetting, CSV formats and Cartesian CIFs.
- **Free Energy batch:** nine reaction mechanisms on 25 random catalysts each against the state-label engine, OER/ORR/HER identities, 14,436 file names in six folder layouts, real pw.x outputs and OUTCARs against ASE, and a 2,400-file run through the master CSV and Excel files;
- **DOS integration and smoothing:** on two real VASP DOSCARs, ∫ total DOS up to E<sub>F</sub> against NumPy and VASP's integrated DOS (532 and 192 valence electrons), window integrals against NumPy, smoothing that keeps the area and matches pymatgen, and the band gap against pymatgen;
- **Band-structure k-paths:** lattice, variant, path and every special point against ASE 3.29 for 299 cells (all 21 lattice variants, rotated and non-reduced cells, every pw.x `ibrav`), the generated inputs of 15 crystals, and SeeK-path 2.2.2 for primitive lattices, TiO₂ and the extra segments of 215 space groups;
- **Surface & Molecule Builder:** 77 slabs of 24 crystals against ASE, space groups of 40 crystals against spglib, eight interfaces against pymatgen's Zur–McGill matcher, 21 ordered-structure cases against pymatgen's StructureMatcher, molecule geometries against NIST CCCBDB values, and known clusters (Si₂₉H₃₆, Si₃₅H₃₆, Si₈₇H₇₆, coronene);
- **Measure & scale tools:** 960 distances, angles and dihedrals on 24 periodic structures against ASE, and the scale-bar and ruler maths;
- **Undo and project files:** 800 random undo/redo steps against a reference history, and the project files of every tool;
- **Move tools:** rotate about an axis, 180° turn, both mirrors, move along an axis and bond alignment on two real VASP structures against ASE 3.29 / NumPy (largest difference 4e-15 Å), with distances kept, other atoms untouched, handedness kept or reversed, and the mouse-drag rules;
- **Figure Maker:** every layout tiles the page exactly, the snap points of all 205 building blocks follow turning and flips to 1e-15 cm, picture fit/crop/scale-bar arithmetic, exact export sizes for every journal width at 300–1200 dpi, graphs kept vector in SVG, journal checks that find all 61 planted problems with no false alarms on clean figures, `.pkfig` round trips and undo;
- **PDOS Analyzer structure and picking (51 rules):** structures read from POSCAR, pw.x input and CIF at ASE's positions for five cells; atoms within a distance against ASE `neighbor_list` (96 queries, 581 neighbours, six cells including a real 152-atom CONTCAR and a skewed triclinic cell); symmetry-equivalent sites against spglib for four space groups; band centre and width against NumPy/SciPy (32 synthetic cases and 18 real DOSCAR ions); matching and refused structures; and exact sums through the cumulative and per-atom exports back into the DOS Plotter; project files; E<sub>F</sub> from three real pw.x outputs; and "metal + neighbours" on a real cell against brute-force periodic distances;
- **✦ Assistant (42 rules):** 534 everyday requests over eight tools (469 read without a model, none wrong), 3,000 random model plans checked against the action lists, the answer format, applying on real data, pw.x input checks on real inputs with planted mistakes, and QE error recognition;
- **Structure file formats:** 31 files written by ASE and ASE's reading of three real pw.x outputs; round trips of 17 structures through all six formats; all 20 pw.x `ibrav` lattices against the vectors in the pw.x documentation; and the Save-as loss list against what actually survives.

Single suites run with `npm run benchmark:<name>`, for example `benchmark:xrd`, `benchmark:image-studio`, `benchmark:free-energy-builder`, `benchmark:structure-formats`, `benchmark:band-paths`, `benchmark:structure-builder`, `benchmark:view-tools`, `benchmark:undo-project`, `benchmark:free-energy-batch`, `benchmark:dos-pipeline`, `benchmark:pdos-visual`, `benchmark:transform`, `benchmark:figure-maker` or `benchmark:assistant`.

## Production build

```bash
npm run build
npm run preview
```

The deployable static application is written to `dist/`.

## GitHub Pages

The website holds both versions, each as its own app with its own saved settings:

| Address | What it opens |
|---|---|
| https://coderontheroad.github.io/padarthkhoj-tools/ | The default version (2.0.0) |
| https://coderontheroad.github.io/padarthkhoj-tools/v1/ | Version 1.0.0 (branch `main`) |
| https://coderontheroad.github.io/padarthkhoj-tools/v2/ | Version 2.0.0 (branch `v2`) |
| https://coderontheroad.github.io/padarthkhoj-tools/versions/ | All versions and downloads |

The `Deploy GitHub Pages` workflow on `main` tests and builds both branches and publishes them together with `site/build-site.mjs`; when a check fails, the published website stays as it is. It runs on every push to `main`. After a push to `v2`, start it by hand: Actions → Deploy GitHub Pages → Run workflow (branch `main`). In repository Settings → Pages, the deployment source must be **GitHub Actions**. The default version is one line in `site/index.html` on `main`.

## License

Copyright © 2026 Sourav Ghosh. Padarthkhoj Tools is distributed under the [GNU General Public License v3.0](./LICENSE). Third-party dependencies and scientific data retain their respective licences and attribution requirements.
