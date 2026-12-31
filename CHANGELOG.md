# Changelog

All notable changes to Padarthkhoj Tools are listed here, newest first.
The app shows its version in the sidebar.

## 2.0.0 — changes since 1.0.0

### Different from before: results or files that change for the same input
- **QE inputs use the full cell** you see in the viewer; the primitive cell is a choice, and stays the default for Band Structure only. It is offered only when it holds the same atoms.
- **Edited crystals keep every atom.** Replacing one site of a CIF with symmetry changes that atom only, and the edited structure is written in P1.
- **Partly occupied or disordered crystals** are refused by the editing tools and QE inputs. Use **Make ordered structure** (below). XRD, the Gallery, the Image Studio, Bader and PDOS still open them.
- **Values with an uncertainty** in a CIF are read correctly: `0.25(3)` is 0.25 (was 0.253).
- **Starting pseudopotentials:** every element starts with a PBE file. Before, the first file in the list was used, so one input could mix functionals. A name outside the element's list is an error; before, it was replaced without a message.
- **D3 vibrational runs** always use `dftd3_threebody = .false.`, because `d3hess.x` has no three-body second derivatives.
- **Interrupted QE outputs:** only complete geometries are used. An incomplete one is never called final.
- **ZPE & TS Calculator:** a failed calculation clears the old result.
- **Band workflows** make a fifth file, `<name>_path.json`.
- **Fixed atoms** are written with `0 0 0` flags in generated QE inputs.

### Home page (new)
- The app opens on **Home**: two start buttons, four common tasks, all 18 tools with one line each, the article to cite, and links. The first sidebar item, the logo and the name lead back to it.
- **Download and installation:** Home and the version menu lead to the download page and to the installation guide for Mac and Windows; Home also has the PDF manual.
- **New logo:** the Padarthkhoj logo in the sidebar, on Home and in link previews, its sun-and-atom symbol in the browser tab.
- **Lab name:** EMat-AI Lab is now **Padarthkhoj Lab**; the link to the lab website is the same.
- **Themes with group colours:** Plotting has its own colour, and the Quantum ESPRESSO group shows its colour again.

### Versions side by side (new)
- **Version menu:** click the version in the bottom bar to open version 1.0.0, the download page or the installation guide in a new tab.
- **Own settings:** this version uses its own names in the browser's storage. On the first start it copies the look and the DOS and Orbital Metrics templates of 1.0.0 once; after that the two versions do not affect each other.
- **Reset app** deletes only what this version saved. **Layout & look only** now keeps every saved template, the open plotter project and the open figure, as its text says; before, some of them were deleted.

### Visit counter on the website (new)
- The public website counts visits and opened tools with GoatCounter, without cookies. File names, structures, results and typed text are never sent. Home says so and has a switch; browsers that ask not to be tracked are not counted.
- Home on the website shows the number of visits, and of all page views, tool opens and downloads, since 28 December 2026.
- The downloaded app counts nothing.

### Article and citation
- The article about Padarthkhoj Tools (*ACS Applied Energy Materials*, 2026, https://doi.org/10.1021/acsaem.6c03654) is shown on Home and the developer page. **Cite**, at the top of every page, copies the citation or BibTeX and downloads the citation file for Zotero, Reference Manager, EasyBib, Bookends, Mendeley, Papers, EndNote, EndNote Fusion and BibTeX.

### Structure Image Studio: highlight groups (new)
- **Several highlights in different colours:** every selection you highlight becomes a group with its own halo colour, its own atom colour, or both. Rename a group, select its atoms again, add atoms or remove it. An atom is in one group.
- **Legend** (off by default): names the groups on the picture, in a column or a row. Drag it to move it; exported images contain it.
- **Focus mode** keeps all groups clear. The highlight settings moved from the Annotate tab to the Atoms tab.
- Projects from before open with their highlighted atoms as one group in the old colour. **Remove highlight** replaces the second click on Highlight.

### Quantum ESPRESSO inputs
- **Cell in QE input:** full or primitive, with the reason when the primitive cell does not fit. Two atoms closer than 0.1 Å stop the input.
- **Relaxation mode:** variable cell and atoms (`vc-relax`, default) or atoms only in a fixed cell (`relax`). A warning appears when a slab, wire or molecule is relaxed with a variable cell.
- **SCF settings:** `conv_thr`, `mixing_beta` and the SCF convergence policy; invalid values are errors and the last valid setting stays.
- **Pseudopotentials:** a warning when the file names show different functionals (pw.x then stops unless `input_dft` is set). The UPF files are not read, and every input says that the defaults are starting values.
- **Three-body D3 term** can be turned off for relaxation and SCF, to match a later vibrational run.
- **Vibrational Energy** is described as what it is: single-q inputs, Γ by default.
- **Band paths:** type the label and coordinates of any point (fractions allowed), change the order, set breaks. An incomplete path gives a draft and the submit script stops before pw.x. The path file lists the rows of each segment in the band output. A warning names the extra segments needed when the atoms have lower symmetry than the cell.

### Make ordered structure (new)
- From the refusal message of the five editing tools: choose a supercell and get ordered structures with the wanted composition, with symmetry-equal ones listed once and their number of arrangements.
- Handles vacancies, split sites and disorder groups. All arrangements up to 60,000 are checked; above that a seeded random sample is drawn. There is no energy ranking.

### QE Output Studio
- A status box says whether the geometry is final, the latest complete one or the starting one; saved names end in `_final`, `_latest` or `_initial`. The Interrupted Run Fixer refuses when no complete geometry exists.

### ZPE & TS and free energies
- The thermal vibrational energy is shown in the results and the CSV. A scope statement and warnings for imaginary, zero and invalid modes appear on screen and in both exports.
- Frequencies in THz or cm⁻¹; values too high for THz are questioned.
- The frequency box of the Free Energy Diagram Studio no longer gives a 0 eV correction when no positive mode is left, or when the temperature is empty or zero.

### Names for ∫DOS
- Orbital Metrics Calculator and DOS Plotter: choose **occupancy** (default), **occ**, **integrated_weight** or **ISW** for labels, column names and plot texts. The number is the same; a note says that it is not automatically an electron count, and occupancy names warn when the window goes above 0 eV.
- The Excel definitions sheet gives the energies really integrated.
- Templates work between 1.0.0 and 2.0.0. The total column is found under both its names, `LDOS…` (1.0.0) and `total…`.

### Benchmarks of these changes
- `npm run benchmark`: **26 suites, 3,232/3,232** validation units passed. New checks: 21 ordered-structure cases against pymatgen StructureMatcher; band paths against SeeK-path 2.2.2 (six-atom TiO₂, four primitive lattices, pyrite, FCC and BCC points, 215 space groups); cell choice, disorder and interrupted outputs.

### New tools

#### Data Plotter (Origin-style)
A worksheet and a graph for any x–y data, in the new **Plotting** group of the sidebar.
- **Import:** CSV, TSV, text (`.txt`, `.dat`, `.xy`, `.out`) and Excel `.xlsx` (sheet picker; read with the zip library already in the app, so nothing extra is downloaded). An import window previews the columns and detects the separator (comma, tab, semicolon, spaces, `|` or any character), the names row, a units row (`Energy (eV)` is split into name and units), comment lines, lines to skip and a decimal comma (`1,5`); every guess can be changed. Files can also be dropped on the window. Old `.xls` files are refused with a message (save as `.xlsx` or CSV).
- **Paste:** <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>V</kbd> on the sheet pastes columns copied from Excel, Origin or a text file (into the selected column, or as new columns), or use the Paste window.
- **Worksheet:**
  - columns A, B, C… with a role (X, Y, Y error, X error, Label, ignored), long name, units and comment;
  - several sheets;
  - double-click a cell to edit it;
  - **Set values** formulas: `col(B)*Ha`, `ln(col(C))`, `col("Energy")^2`, `i` (row number), with `pi`, `kB` (eV/K), `Ha` and `Ry` (eV). Only these names are accepted, so a formula cannot run other code;
  - N, mean, standard deviation, minimum and maximum of the selected column.
- **Plots:** line, scatter, line + symbol, column, area and step; X and Y error bars; linear or log axes; a second Y axis on the right; an offset per curve for stacked spectra. Selected Y columns are plotted against the X column to their left, as in Origin.
- **Click to edit:** click a curve, an axis, the legend or a label on the figure to open its settings. Drag the legend and text labels anywhere; the bottom bar reads x and y under the mouse.
- **Labels:** `E_{F}`, `cm^{-1}`, `\Delta`, `\alpha`, `\AA` (Å), `**bold**`, `*italic*`, also shown in the worksheet headers.
- **Axes:** automatic ranges choose the tick step that wastes the least room and never push an axis across zero; fixed range and step; ticks in, out or both; minor ticks; mirror axes (box frame); grid; separate label and tick sizes.
- **Journal output:** page sizes for ACS, RSC, Elsevier, Nature and APS (single and double column) or any size in cm; fonts in true points; PNG and TIFF at 300, 600 or 1200 DPI with the resolution in the file; vector SVG and PDF with curves clipped exactly at the axes; transparent background.
- **Data out, projects, templates:** the sheet as CSV or Excel; project files (`.dataplot.json`) with all sheets and the figure; templates that keep the look of a figure (sizes, fonts, axes, plot styles) without its data; undo/redo; the work is kept in the browser between visits.- **Worksheet tools:** drag-select blocks of cells, copy them to Excel (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>C</kbd>) and paste into any cell; insert and delete rows; mask points (left out of plots and fits); fill a column with a series; sort; move columns with the plots following; number format per column; drag column widths; import several files at once with the same settings (one sheet, or one each); sheet / both / graph view switch.
- **Several graphs per project** (tabs); data from another sheet opens in its own graph. **Multi-panel layouts** (⊞) of existing graphs: stacked with a shared x axis, grid, side by side or inset, with (a), (b) labels and aligned plot areas.
- **More plot types:** histogram (Freedman–Diaconis bins or your own count, counts or density), box plot (quartiles, 1.5 IQR whiskers, outliers, mean), violin (kernel density), heat map and contour from X, Y, Z columns (regular grids or scattered points; viridis, magma, cool–warm or grey with a colour bar), polar, and waterfall stacking.
- **Axes and annotation:** top and right axes as line with ticks, line only or none; reversed axes; axis breaks; tick labels as automatic, fixed decimals, scientific or powers of ten, rotated, or your own (`1=Pt; 2=Pd`); text X columns as category axes; vertical/horizontal lines, shaded x or y ranges, arrows, lines and boxes in data units; symbol edge and fill colours; legend in several columns or reversed.
- **Analyze tab:** curve fitting by Levenberg–Marquardt with standard errors from the covariance matrix (linear, polynomial, Gaussian, Lorentzian, pseudo-Voigt, exponential, power law, Arrhenius, or any formula you type), weights from Y errors, fitted curve and residual columns, copyable results; Savitzky–Golay and moving-average smoothing; baseline subtraction (straight line or ModPoly polynomial); normalisation; peak finding with FWHM; area, running integral, derivative and interpolation. Zoom box, rescale button, and a reader that snaps to the nearest point.
- **Export window** with a preview, journal size and the final pixel size.
- **Safer storage:** large projects are kept in IndexedDB (no 4 MB limit) with a warning if they cannot be kept; undo memory is capped. Messages when a formula names a missing column or a log axis has to leave out values ≤ 0. Columns named err, σ, std … become Y errors on import.
- **Open in Data Plotter** buttons in the XRD Simulator, PDOS Analyzer, DOS Plotter and Orbital Metrics Calculator.
- **Sheet transforms** (Data tab): filter rows with a condition on column names (`Metal == "Fe" and dG < 0.5`, `isin()`), sort by several keys with your own category order (e.g. metals V … Cu), **Group by** (mean, SD with n − 1, count, min, max, sum, median, share), **Pivot** (wide table from two category columns), **Melt** (wide → long, with a common prefix removed) and **Codes → labels** (e.g. `1=Fe; 2=Co`). Results go into new sheets; they agree with pandas. Formulas also take bare column names (`dz2_occ*dyz_down_occ^2`, or `` `delG*N2H` `` in backticks for unusual names), comparisons, `residual()` and `abs_error()`, and True/False columns are read as 1/0.
- **Metrics and fits for model studies:** R², MAE, RMSE, Pearson r, Spearman ρ (ties handled), residual mean and SD, max |error| and the count within ±tolerance (equal to scikit-learn, SciPy and NumPy); a **Metrics box** text whose numbers update with the data (`{R2:.3f} {MAE:.3f} {RMSE:.3f} {n} {within}`, `[train]` for one subset); fits of two-input models such as `b*exp(a*u*v^2)` (equal to SciPy `curve_fit`); formula grids for contour maps, saved as formula + range and computed again on load.
- **Layouts for papers:** equal aspect and the same x/y range in every panel, panel titles, grid ratios, shared axes, empty cells, one shared legend or colour bar.
- **More plot types and labels:** stacked and 100 % stacked bars, horizontal bars, value labels on bars (or from a text column such as `11/16`), dot rows, box + strip with seeded jitter, residual stems, filled areas between two columns, category heat maps with a missing-cell colour, filled contours with your own levels and labelled contour lines, points coloured by category or shaped by a column, hover labels; **Shade groups by** a column (alternating bands with the group names above, solid or gradient, shared with the Free Energy plotter); **point labels** that move to a free side when crowded; colour maps Blues and RdBu_r added (as in matplotlib); data names with underscores print as typed (`pred_MLR`).
- **One style for all text:** titles, axis titles, legend, text boxes and data labels share font, size, colour, rotation and offset; click any of them to edit it, and the toolbar shows the settings it is drawn with.
- **Figure recipes (Recipes button):** 23 finished figures from your columns in one click, in five groups: compare predicted with actual (parity plots one panel per model, coloured by a category, or two sheets compared; residual stems; residual vs actual; hit-rate dot rows), profiles along rows (profile with group bands, stacked trend panels), values by category (category heat maps, box + jitter, grouped bars, winner share, bars with value labels, strip + mean), relations between columns (correlation matrix, contour map from a formula, scatter + fitted curve, scatter coloured by a value) and ranking (scree / cumulative share, importance bars, diverging bars, outliers with z bars). Each recipe finds its columns by name or kind (every column can be changed), asks only for its options (tolerance band, threshold…), puts computed tables into new sheets and leaves your sheets as they are; everything it makes is an ordinary, editable graph. Two styles: **SAC paper** (the study's colours for models, metals and site types) and **Neutral** (plotter colours, data order, neutral wording).
- **What next?** under an empty graph suggests recipes from the shape and names of your data, best fit first; recipes the data cannot make say why.
- **Recipe graphs stay linked to their data:** a badge shows when the data changed since the figure was made, and **Rebuild from the data** makes it again; right titles that show numbers are recomputed after an edit; **Open in Recipes…** reopens a figure's columns and options.
- **Save as recipe:** any graph made by hand, a layout page or a recipe result (with your changes) becomes a recipe of your own whose columns are roles, to make the same figure from other data; a column split into one curve per category follows the categories of the new data. **My recipes** are kept in the browser and in project files, and can be downloaded and imported as `.json`.
- **Presets:** a recipe with its columns, options and data-file names saved in the project or as a `.json` file; opening one checks it, finds the sheet (or the file in a chosen data folder) and rebuilds the same figure, for the next experiment.
- **Templates in parts:** when saving a template choose what it keeps (page, axes, fonts, plot styles, legend, text, layout pages and their panels' looks) and, when applying, what to use; templates never keep data. Older templates and files still open.
- **Journal style** now changes fonts, line widths and ticks only and leaves the figure size alone.
- **Schematic page:** a drawing page without axes for small pictures (shapes in cm, energy boxes typed as text) with snap guides, align and distribute, copy/paste, a rotation handle and multi-selection. (The D5 starter recipe was retired in favour of the Figure Maker; old projects that used it still open.)
- **Benchmark:** a new suite (now 193 rules; see Benchmarks below) checks the fits against the NIST StRD certified values for Misra1a and DanWood (agreement to about 10 significant figures from both NIST starting points), the peak models, smoothing, integrals, peaks, baseline and import against analytic references, and the statistics and splines against SciPy.
- **Correct data handling:**
  - an empty or non-numeric cell now breaks a line instead of joining across the gap (masked points are only left out);
  - date and time columns (ISO `2024-01-31 12:00`, `2024/01/31`, day-first `31.01.2024`) are read as dates and plotted on a date axis;
  - Savitzky–Golay smoothing uses the real x values when the spacing is uneven.
- **Fitting you can trust:**
  - a parameter table per model: start value, **Fix**, lower and upper limit, and **Guess starts** from the data;
  - built-in physical limits (widths > 0, pseudo-Voigt η between 0 and 1, decay times > 0);
  - reduced χ², the correlation matrix of the parameters, and plain-language warnings: not converged, a parameter at a limit, an error larger than the value, R² < 0.9, strongly correlated parameters;
  - every fit is kept as a report in the project (list of all fits), and **Save as sheet** writes a report sheet.
- **Peaks, bands and global fits:**
  - **Several peaks (deconvolution):** 1–20 Gaussian, Lorentzian or pseudo-Voigt peaks on a common background, with automatic start values from the most prominent peaks and each peak drawn as its own curve;
  - **confidence and prediction bands** at any level (Student-t, from the parameter covariance);
  - **global fit:** one model on every curve of a graph, with the parameters ticked **Share** common to all curves (for example one decay time for a series of measurements).
- **Data tools:**
  - formulas reach other sheets (`col(Sheet2!B)`, `col("My sheet"!"Energy")`), use `if()`, `and` and `or`, and whole-column `mean`, `std`, `sum`, `median`, `count`, `min`, `max`, plus row-by-row `cumsum`, `diff` and `norm` (for example `col(A) - mean(col(A))`);
  - **Statistics** in the Data tab on the selected columns: summary table (N, mean, SD, SE, quartiles), correlation matrix with p-values, one-way ANOVA, and t-tests (Welch, equal variance, paired, one sample) with 95 % confidence intervals; results go into a new sheet;
  - **Split by** a group column: long-format data become one plot per group;
  - asymmetric errors (a separate **Y error −** column) and errors drawn as a **shaded band**;
  - scatter points **coloured by** a column (with a colour bar) or **sized by** a column (bubble plot);
  - interpolation by natural cubic spline or shape-preserving PCHIP (no overshoot) besides linear.
- **Easier to use:**
  - toolbar: Line, Scatter, Line + symbol and Column buttons plus **More plots ▾** with every type by name;
  - **Plot setup** window: choose the sheet, type, X, Y columns and errors, and the target graph yourself;
  - right-click menus on column headers, sheet cells and the graph;
  - a warnings bar and a **Results** row under the graph (fits and statistics, click to open);
  - keyboard shortcuts (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>S</kbd> save, +<kbd>E</kbd> export, +<kbd>Shift</kbd>+<kbd>P</kbd> plot setup, +<kbd>Shift</kbd>+<kbd>C</kbd> copy figure, R rescale, Z zoom, 1/2/3 views, Delete, Esc, ? for the list);
  - coloured tags in the sheet headers show which plots use each column;
  - double-click the splitter to hide the sheet;
  - lines, arrows, boxes, reference lines and shaded bands can be dragged, and resized by handles at their ends, corners or edges (positions stay in data units); a diagonal line is only picked when the click is on the line.
- **Output and large data:**
  - curves with millions of points draw and export fast: each narrow x column keeps its first, lowest, highest and last point, so peaks, dips and gaps look the same (a million-point spectrum renders in about 0.4 s as a 55 KB SVG); hidden duplicate scatter symbols are skipped;
  - **All graphs (.zip)** exports every graph of the project, one file each;
  - **Copy to clipboard** puts the figure on the clipboard as a PNG for Word, PowerPoint or a chat;
  - **journal styles** (ACS, RSC, Elsevier, Nature, APS, slides) set size, font, line widths, ticks and frame in one step, for one graph or all;
  - an **analysis log** records imports, formulas, fits, processing, statistics, sorting, masking, styles and exports; it is saved with the project and can be copied or saved as text.

#### Figure Maker
A page for whole figures in the **Plotting** group: graphs, pictures and drawings on one page, with panel letters, journal checks and export.
- **Page and panels:** page sizes and journal column widths; 14 panel layouts plus any rows × columns, with gap and margin; merge and split panels; contents move with their panel. Panel letters a, (a), a), A, (A), i, (i) by rows or columns, inside or outside, with a panel's own letter or caption when wanted.
- **Drawing:** lines, arrows (six head styles), polylines, curves, boxes, rounded boxes, ellipses, polygons and stars, and text with the shared LaTeX-style text engine. Rulers and draggable guides, grid, snapping to objects, page and guides, layers, groups, align and distribute, rotate and flip, lock and hide, copy/paste and undo/redo.
- **Building blocks (205 pieces, our own drawings):** orbital pieces, energy diagrams (levels, spin arrows with full or half heads, orbital boxes), wells and bands, reaction arrows, atoms and crystals, molecules and adsorbates (H₂ to COOH*), materials and catalysts, computational pieces, electrochemistry and energy devices, characterisation instruments, lab equipment, physics and circuit symbols, mini plot icons, condition and process symbols, and general annotation shapes. Each has its own settings; snap points let pieces click together (Alt places freely). Search, favourites and **My shapes**. Solid arrows are drawn as one clean outline; double bonds are drawn ring-style.
- **Pictures:** PNG, JPG, GIF, WebP, BMP, SVG, TIFF (UTIF, MIT) and the first page of a PDF (pdf.js, Apache-2.0); drop, paste or pick several to fill empty panels. Crop, fit, fill, masks, brightness, contrast, greyscale; calibration from a known length and a scale bar that follows the picture; zoom boxes (rectangle, rounded or circle) with an enlarged copy; labels can be pinned to a picture.
- **Send to Figure Maker** from the Data Plotter, Free Energy Diagram Studio, DOS Plotter, PDOS Analyzer and XRD Simulator (vector, true size, so text keeps its point size) and from Structure Image Studio and Bader Charge Studio (picture at the chosen size and dpi). The tool stays open; a message offers **Open Figure Maker**. Sending the same graph again updates the copy on the page in place; **Unlink** keeps a copy as it is. PDOS plots are sent in print colours.
- **Export:** PDF and SVG (vector), PNG and TIFF at 300, 600 or 1200 dpi, transparent or white. Graphs sent from tools stay vector in SVG (embedded as pictures of about 600 dpi in PDF).
- **Copy to other programs:** copied objects are also on the clipboard as a picture (300 dpi, transparent, cropped to the objects), so they can be pasted into PowerPoint, Word or Keynote; pasted in the Figure Maker they are still editable objects. **Copy page as picture** in the Export window does the same for the whole page.
- **Journal checks** for Nature, ACS, RSC, Elsevier, Wiley and Science (the last two marked approximate) or general rules: width (one-click fix), height, smallest text, thinnest line, photo resolution, shrunk graphs, missing pictures, objects outside the page and fonts, each with **Show** to select the objects, and a link to the journal's figure guide.
- **Files and templates:** `.pkfig` project files with the pictures inside (Save, Open, or drop on the page); templates that keep page, panels, letters, text and drawings without the pictures; the figure is kept in the browser (IndexedDB) between visits.
- The Data Plotter's D5 schematic starter moved out: the Figure Maker replaces it (old projects that used it still open).

#### Powder XRD Simulator
- Calculates the powder X-ray diffraction pattern of one or more structures (CIF with occupancies, ions and displacement parameters, POSCAR, or QE input/output). It uses the same kinematic model as VESTA/RIETAN-FP, pymatgen and GSAS.
- Includes:
  - Waasmaier–Kirfel atomic form factors for neutral atoms and ions;
  - Chantler anomalous-dispersion corrections for Cu, Co, Fe, Cr, Mo and Ag Kα₁/Kα₂;
  - isotropic or anisotropic Debye–Waller factors;
  - Lorentz–polarisation with an optional graphite monochromator;
  - March–Dollase preferred orientation;
  - pseudo-Voigt peak profiles (Caglioti U, V, W instrument resolution, crystallite size, microstrain) with the Kα₂ doublet;
  - a custom wavelength or 2θ range.
- Overlay a measured pattern (`.xy`, `.csv`, `.dat`, `.txt`) and compare several structures, stacked or overlaid.
- Exports the pattern (CSV), the reflection list, and the figure as PNG or SVG. Built-in example structures are included.
- Validated against pymatgen and NIST reference data. The method and the full comparison tables are in [`XRD_VALIDATION.md`](./XRD_VALIDATION.md).

#### Structure Image Studio
Makes publication-quality images of crystal structures (PNG, TIFF, JPG) with the resolution (DPI) written into the file.
- **Selecting atoms:** click, Shift-click or drag a box to select. Select by element, by distance ("within x Å") or by layer, or invert the selection.
- **Styling selected atoms:**
  - colour, size, opacity, and style: ball-and-stick, space-filling, stick or wireframe;
  - hide and unhide atoms;
  - add labels.
- **Bonds:** show or hide, width, single colour or half-and-half, length cut-off, and per-element-pair colours and cut-offs.
- **Scene:**
  - **Finish and light:** finishes, lighting presets and soft shadows (ambient occlusion);
  - **View:** perspective or parallel view, any background colour or a transparent one;
  - **Cell and cuts:** unit-cell style, supercell repeats, height cut;
  - **Slabs:** a real (h k l) surface-slab builder;
  - **Polyhedra.**
- **Annotation:**
  - labels, distance and angle measurements, free text notes;
  - axis triad, scale bar, colour bar;
  - highlight halos and a "focus" mode;
  - colour atoms by height, coordination number, displacement from a reference structure, or by values loaded from a file;
  - displacement arrows.
- **Export:**
  - journal size presets and custom sizes;
  - PNG, TIFF (LZW compressed) and JPG;
  - multi-panel figures with panel letters;
  - rotating animations as GIF or video.
- **Saving and undo:** undo/redo, saved views, style templates (save, import, export), and project files.
- **Several structures at once:**
  - Open accepts many files, and they appear as a row of thumbnails under the picture, each keeping its own style and view;
  - "Use this look for all" and "Use this view for all" copy the current structure's settings to the others;
  - "Export all as ZIP" exports every structure in one step.
- **Getting structures in:**
  - from the 3D viewers in other tools, with a new "Open in Image Studio" button;
  - from the Structure Gallery, one structure or "All N to Image Studio".
- Text font choice: Arial / Helvetica (default), Times New Roman, Bookman Old Style, Calibri or Inter.
- **Values file for colour-by-value:** a ? button explains the format. Bader `ACF.dat` files load directly and use the CHARGE column.

#### Surface & Molecule Builder
A new page for making starting structures: slabs, molecules, clusters and heterostructures. Its **📖 Methods** page explains every method with 20 references.
- **Slabs:**
  - Miller indices (h k l) or (h k i l); the cut plane and every atomic plane are drawn through the crystal before cutting;
  - every termination with its gap, broken bonds per nm² and Tasker type (I, II, or III = polar);
  - number of atomic planes, vacuum, fixed bottom planes, same plane on top and bottom.
- **Structure and editing:**
  - supercells from presets (2×2, √3×√3 R30°, c(2×2), √7×√7 R19.1°) or any whole-number matrix; vacuum measured perpendicular to the surface; empty boxes; remove the cell;
  - select by click, box drag, element, layer height, distance, or whole molecule;
  - copy, cut, paste (atoms landing on existing ones are merged, clashes reported), delete, change element, fix/free, move and rotate;
  - drag selected atoms with the mouse while bonds update, with the nearest contact shown as bonded or too close;
  - hide a bond (display only) or break it (pull apart, optionally capped with H).
- **Symmetry:** space group, point group, Wyckoff positions and operations from moyo (the successor of spglib) in the browser; impose the symmetry; conventional and primitive standard cells. Molecules: point group with axes and mirror planes drawn, and impose.
- **Molecules:** about 100 templates (25 with NIST CCCBDB experimental geometries, the rest MMFF94s force-field geometries from OpenChemLib), the adsorbate fragments of the pathway tools, and online PubChem search. Placement on top, bridge and fcc/hcp hollow sites with orientation, spin, tilt and height.
- **Build molecule:** SMILES to 3D, grow atoms from a selected atom, bond orders, add hydrogens, force-field clean-up.
- **Passivation:** hydrogen along the missing bulk bonds at the element's X–H length; pseudo-hydrogens with charge 2 − Zv/N for compound semiconductors; H/OH for oxides.
- **Clusters:** sphere, polyhedron, Wulff shape, 2D flake or selected atoms, with edge trimming, passivation and a vacuum box.
- **Heterostructures:** Zur–McGill coincidence-cell search with the strain tensor, mismatch along each vector, twist angle, a ★ for the best size/strain trade-offs, strain in the top layer, bottom layer or both, and the moiré period.
- **Several windows:**
  - every file, example, molecule, box and result opens in its own window: tabs, two or four side by side, or floating windows; each with its own view, selection and undo;
  - one clipboard for all windows; drag atoms onto another window or its tab; "Send to another window";
  - tools take inputs from open windows (bulk for a slab, top layer of a heterostructure, molecule to place);
  - compare two windows (formula, cell, atom shifts); linked views;
  - pop a window out into its own browser window; it stays connected (same browser, same computer);
  - windows are kept when switching tools or reloading, and saved in the project file.
- **PubChem source credit:** structures containing atoms from PubChem carry the compound number, link and retrieval date. It follows the atoms through placing, pasting, slabs, clusters and heterostructures, and is written into every saved file (CIF, XSF, pw.x input, POSCAR, XYZ, MOL).
- **Output:** Save as (CIF, POSCAR, pw.x input, XSF, XYZ, MOL); pw.x input with an optional dipole correction; hand-off to Structure-to-QE Studio and Image Studio. New **Open in Builder** buttons in the Structure Gallery, Structure-to-QE Studio and QE Output Studio.
- Two new libraries, loaded only when needed: `@spglib/moyo-wasm` (symmetry) and `openchemlib` (molecules).

### Free Energy Diagram Studio — major update

#### Electrochemistry (new Reaction tab)
- Computational hydrogen electrode: every state is shifted by N·eU at the applied potential, against RHE or SHE (with pH and temperature).
- Presets: OER, ORR (4e and 2e), HER, CO₂ → CO, HCOOH, CH₃OH and CH₄, CO → C₂H₄, and NRR. Each sets the H⁺/e⁻ pairs per step, the state names and the equilibrium potential; all can be edited.
- Results per path:
  - the limiting potential U<sub>L</sub>, the overpotential η and the potential-determining step, which is highlighted on the plot;
  - a warning when an uphill chemical step does not change with potential;
  - **Download table (CSV)**.
- ΔG written on the steps: on every step or only the potential-determining one, along the line or flat.
- "U = U<sub>L</sub>" sets the potential at which every electrochemical step becomes downhill.

#### ΔG builder (new)
- Builds ΔG for every state from DFT total energies with the CHE. Sources:
  - the clean surface;
  - each state with adsorbates;
  - the gas references.
- Energies come from QE output files (final total energy, Ry → eV) or are typed in. Corrections are typed or worked out from vibrational frequencies (ZPE + ∫Cp − TS, harmonic).
- Labels carry the chemistry: `*COOH` is adsorbed, `CO2 + *` is a gas over the clean surface. From them the builder knows:
  - which gas references are needed;
  - how many H⁺/e⁻ pairs each state has used;
  - whether every element other than H balances.
- When a state's file and the clean-surface file are both given, the adsorbate in the file is checked against the label.
- **Use these ΔG values** writes the energies into the table and the H⁺/e⁻ pairs into the Reaction tab. **Download table (CSV)** lists every term for the supporting information.

#### Reaction → ΔG for one or many catalysts (new)
- **Reaction → ΔG…** opens a window where the reaction is typed once, one step per line (`* + CO2 + H+ + e- -> *COOH`). Branches are two steps that start from the same state. Common spellings (`∗`, `CO₂`, `H⁺ + e⁻`, `→`, `=>`) are read the same way, and a wrong reaction is refused with the reason.
- Free molecules get one energy each and a ZPE − TS correction, typed or worked out from vibrational frequencies. Each (H⁺ + e⁻) pair is worth ½ G(H₂) at 0 V vs RHE (computational hydrogen electrode).
- **Output files fill the table:** name every output `catalyst_state` (for example `Cu111_COOH.out` or `Cu111_COOH_OUTCAR`), or use one folder per catalyst, and drop the files or a whole folder. pw.x outputs, OUTCAR, OSZICAR and vasprun.xml are read, with a choice of VASP energy (energy(sigma→0), free energy TOTEN, or energy without entropy). Unconverged runs, wrong atoms and mixed codes are reported.
- **Results:** ΔG of every step, U<sub>L</sub>, the limiting step and η for every catalyst and route, and the equilibrium potential from the molecules alone (to check the molecule energies against experiment).
- **Master file:** one CSV or Excel workbook with the reaction, molecules, corrections and every energy. It opens here again, also after editing in a spreadsheet. **Save results (CSV)** lists ΔG, U<sub>L</sub> and the limiting step of every catalyst.
- **Compare ticked** draws one line per ticked catalyst; **Open diagrams** opens one diagram per catalyst. An example table (CO₂ reduction on six surfaces, invented energies) shows every step filled in.

#### Comparing catalysts (new)
- **Compare…** puts one path from each of several open diagrams into a new diagram, one path per catalyst. The Reaction tab then lists U<sub>L</sub> and η for each.
- In a comparison, each catalyst's potential-determining step is highlighted in its own colour, and ΔG labels move apart so they don't overlap.

#### Data
- **CSV:**
  - optional `label` and `electrons` columns;
  - header names in any order (step/path/energy/label/electrons);
  - quoted fields, and labels with spaces.
  
  Old three-column files read as before. A **?** next to Upload CSV shows the format.
- The data preview is now an **editable table**: add, delete and sort rows.
- With several files open, a **drop-down** (with ‹ › buttons, a file count and ×) replaces the row of tabs.
- **Undo/redo** (buttons and <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd>), and **project files** that save and reopen every open diagram.
- Diagrams stay open while you use other tools (for the browser session).

#### Labels, pictures and look
- **State names:**
  - beside each level (automatically above or below, avoiding levels and other names) or under the x-axis (flat or tilted 30/45/90°);
  - typeset chemically: CO2 → CO₂, H+ → H⁺, and `_{…}`/`^{…}` for anything else.
- **Background and paths:**
  - striped bands behind the steps:
    - two alternating colours (A, and an optional B for the bands in between) and a band width (20–100 % of the step);
    - solid or **gradient**: fading upward or downward, and gone at a chosen share of the plot height;
    - **single bands:** each band can have its own colour, fill and direction, its own "gone at" height (typed, or with a slider that opens when the box is clicked), or be hidden; a dot and a count show which bands were changed;
  - figure background: white, transparent, dark or a **custom colour** (text and axes turn light on dark colours), plus an optional **plot-area colour**;
  - faded (grey) paths drawn behind the others;
  - paths can be hidden from the legend;
  - "Fade every path except main".
- **Off-path states and arrows:** switch off Lines for a path, then add arrows (straight or bent, dashed, coloured, with text) from any state to any other.
- **Title and panel letter:** a title (inside a corner or above the plot) and a panel letter such as (a).
- **Structure pictures beside states:**
  - from an image file;
  - or drawn in Structure Image Studio and sent back with a transparent background.
  
  They move with their state and avoid covering levels. Drag a picture to move it; click it and drag a corner to resize it (the opposite corner stays put, and the width in mm follows).
- **Levels picker:** four picture buttons choose what each energy level looks like, and only the size controls that apply are shown.
  - **Sticks:** the classic step diagram.
  - **Sticks + symbol.**
  - **Symbols only:** the lines meet at the points, giving a dots-and-lines plot.
  - **Rounded bars ▬:** a new symbol, a short horizontal line with round ends, where the lines end.
  
  The last symbol chosen is kept when you switch styles, and saved diagrams open on the matching button.
- **Connecting lines** (type and width) have their own section.
- **Paths** (previously "Branch Colors") sets colour, lines and symbol per path. "—" follows the general settings; a blue dot marks a path with its own style, and ↺ resets it.
- Editing handles appear only while the mouse is over the figure, so the preview looks like the export.

#### Figures for journals (new Export tab)
- **Size:**
  - journal widths: single column 8.3 cm, 1.5 column 12 cm, double column 17.1 cm, slide 25.4 cm;
  - ratio presets with a lock, and a ratio suggested from the number of steps and the width;
  - sizes in cm, mm, inch or pixels.
- **Formats:** PNG, TIFF and JPG with the DPI stored, and **vector SVG and PDF**.
- **Options:**
  - white, transparent, dark or custom-colour background;
  - export the whole diagram, each path separately, or both;
  - a file-name prefix.
- **True preview:** the figure is drawn at its printed shape and background, and text sizes are in points. Older diagrams are converted once.
- **Same plot box for all open diagrams:** one figure size and one set of margins (the largest each side needs), so the axes of several figures line up exactly. Margins can also be fixed in mm.

### ✦ Assistant (optional, runs on your own computer)
An assistant panel in every tool (**✦ Assistant** in the top bar, or <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>/</kbd>). It is **off by default**; nothing leaves your computer.
- **Works without a model:** a quick reader understands common requests at once ("energy range −5 to 2", "legend outside right", "turn off the grid", "open the surfaces tab"); suggestions appear while typing; **☰ What can I do here?** lists every action of the tool with an example; vague requests open fill-in forms that start from the current values.
- **With a model (optional):** [Ollama](https://ollama.com) on your computer, or WebLLM in the browser (WebGPU). Only models with free licences are offered (Apache-2.0, MIT, BSD, …); models with restricted licences are hidden and named with the reason. ⚙ lists recommended Ollama models (qwen3:8b recommended for 16 GB) with **Download**, progress and **Use this**. The model gets only the actions that fit the request, answers in a fixed format that is checked against the tool's own action list, streams its answer, retries once if something is off, and asks a short question with buttons when a request is unclear.
- **Preview before anything changes:** every change is shown as an editable form — **Apply**, **Try it** (then Keep or Undo) or Cancel. Apply is one undo step; **"undo that"**, "same again" and ↑ / ↓ (earlier requests) work in the panel. On wide screens the panel sits beside the page.
- **Tools with their own actions:** DOS Plotter, PDOS Analyzer, Data Plotter, Free Energy Diagram Studio, Powder XRD Simulator, Structure Image Studio, Figure Maker and Bader Charge Studio. Builder, Structure-to-QE Studio, QE Input Studio, QE Output Studio, Structure Gallery, Crystal Variant Generator and both pathway tools: the assistant uses the settings and buttons on the page itself (never delete, clear, reset or upload buttons).
- **Writing and explaining:** "write a caption" / "methods text" drafts both from the current settings (a model can polish the wording without changing the numbers); paste a QE error to get the known cause and what to try (16 common errors: SCF not converged, cdiaghg / Cholesky, atoms too close, BFGS stalled, time or memory limit, missing pseudopotential, namelist typos, symmetry, …); "what is ecutrho?" explains 45 pw.x parameters; **"check my input"** checks the input open in QE Input Studio (or a pasted one) for common mistakes (nat / ntyp vs the cards, ecutrho below 4× or below 8–12× ecutwfc for USPP / PAW, smearing without degauss, nspin = 2 without starting magnetisation, missing &IONS / &CELL, units, k-points …).
- **Figure Maker:** "add a beaker", "add a battery icon" (any of the 205 building blocks) and "element key for "Fe N C"".
- `npm run assistant:eval -- --model qwen3:8b` scores a real Ollama model on 534 everyday requests.

### DOS Plotter — more figure tools
- **Overlay as its own figure:** its own style, title, colour by dataset / orbital / own colours, short or grouped legend names, stack offset, per-dataset shift, scale, normalise (peak or per atom), fill and order, and a **difference A − B** curve. Multi-panel figures share fonts and sizes.
- **Canvas size:** in, cm or px, journal presets (8.3 / 12 / 17.4 cm, 3.3 / 7 / 10 in), aspect presets and lock, DPI; the preview shows the true size (Fit / 100 %).
- **Marks tab:** Fermi line style and label, extra energy or DOS lines, shaded regions (also from the integration window), text and arrows (LaTeX-style), peak labels. **Per curve:** width, scale (×n in the legend), offset, opacity, order, in legend or not.
- **Axes:** rotate (energy vertical), frame box / axes / none, mirror ticks, axis width, hide DOS values, an inset of a chosen energy range.
- **Stacked panels** with a shared energy axis and (a), (b) letters.
- **Preview helpers:** crosshair (E, DOS, nearest curve), click to add a line or text, drag the legend, texts and arrows.
- **Occupation and band centres on the plot (Analysis tab):** for every curve (↑, ↓, ↑+↓) the occupation and centre ε in the integration window as texts like `p↑_{occ}[−2, 0] = 3.42` and `ε_{p↑} = −1.95 eV`, and centre lines; one click per curve or **+ All**; for the visible curves or **all curves** (also hidden ones). The texts follow the line colour, can be dragged and edited, and update when the window changes.
- **Legend:** long dataset names are shortened in the middle (letters setting; hover shows the full name); **Columns: Auto** fits the legend to the space; widths are measured with the real font so entries never overlap.
- **Exports:** PNG (with its DPI), TIFF, SVG, PDF and **plotted data (CSV)**; everything is clipped to the plot box.

### PDOS Analyzer — undo, projects, simpler screen and quicker picking
- **Undo / redo** (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd>) for picks, groups, orbitals, curves, spin, smoothing, windows, colours and zoom.
- **Project ▾:** save a `.pkpdos` file with every setting and the data files (opens anywhere), or settings only (`.pkpdos.json`); open either from the toolbar or by dropping it.
- **Simpler screen:** compact file area after loading; source buttons; quick-select tabs (Element · Distance · Symmetry · Groups); spin buttons; one **4 · Analyse** card with tabs (Smooth + ∫ · Band centres · Compare); a ⚙ View menu on the structure bar.
- **One-click picks:** "Fe d + neighbours p" (one chip per metal in the structure) picks the metal and every atom within a set distance and saves them as two groups, each with its own orbitals. Groups can now use **their own orbitals** (e.g. metal d, neighbours p) instead of the ones ticked in card 2.
- **Group library:** save groups in the browser or as a small `.json` file and load them in another project; they load only where every grouped atom is the same element.
- **Hover link:** hovering a group (legend, list or curve) lights up its atoms on the structure; hovering an atom makes its groups and element stand out on the graph.
- **E<sub>F</sub> from pw.x:** a pw.x `.out` dropped with the PDOS files sets E<sub>ref</sub> (an nscf run is preferred over scf, scf over relax; spin pairs and insulators handled).
- **Send to DOS Plotter + occupation & centres:** the DOS Plotter opens with the same window and the occupation and band-centre texts already placed.
- **? Guide & shortcuts:** four steps shown on the first visit, and the keyboard / mouse shortcuts.

### Element key (balls + symbols) in more places
- **Structure Image Studio:** an element key on the picture — one box per element, drag a box (Shift-drag or ✥ for the whole key, Ctrl/⌘-click to select several, arrow keys to nudge), row / column, corner, text left / right / below / inside, ball size (fixed while zooming; **Match atom size**), colours, in projects, templates and undo.
- **Bader Charge Studio, PDOS Analyzer (⚙ View) and both pathway tools:** the same key over the 3D view, draggable, and on the saved pictures (**Save picture (PNG)** in PDOS and the pathway tools).
- **Figure Maker:** **Element key** in Building blocks — a ball and a symbol per element as one group of ordinary shapes.

### LaTeX-style text in every plotter
One text engine for the Data Plotter, Free Energy Diagram Studio, DOS Plotter, PDOS Analyzer, XRD Simulator and Figure Maker, drawn the same on screen, in PNG/TIFF and in SVG/PDF.
- About 320 symbols (`\alpha` … `\Omega`, `\pm`, `\times`, `\leq`, `\approx`, `\rightarrow`, `\rightleftharpoons`, `\partial`, `\hbar`, `\AA`, `\degree`, `\ddagger`…); unknown commands are shown as typed and reported.
- Sub- and superscripts that nest and stack like LaTeX (`e^{-E_{a}/k_{B}T}`, `\Delta G_{N_2}^{\ddagger}`); `$…$` math mode with italic letters and LaTeX spacing; `\mathrm`, `\mathbf`, `\text`, `\textbf`, `*italic*`, `**bold**`.
- Fractions, roots, accents (`\hat`, `\bar`, `\vec`, `\dot`), `\overset`/`\underset`, colours (`\textcolor{red}{…}`), sizes (`\tiny` … `\Huge`), underline and strike-through, line breaks `\\`.
- Chemistry and units: `\ce{Fe^{3+}}`, `\ce{H2O}`, `\SI{1.25}{eV}`, `\si{kJ.mol^{-1}}`, `\num`, `\ang`.
- Typing help in every label box: autocomplete for commands and a palette of symbols.
- Every symbol prints in PDF (a font character, a near character or a drawn shape). A bare `_` or `^` is now literal, so data names like `pred_MLR` print as typed; `_{…}` and `^{…}` make scripts (old projects can keep the short `_x` rule). Simple labels look exactly as before.

### Quantum ESPRESSO band structures: standard k-paths
- The band path is now chosen from the crystal instead of a fixed list. The Bravais lattice is found from the cell pw.x builds; the standard path of Setyawan & Curtarolo (2010) for that lattice and variant is used (all 14 lattices, including the five C-centred monoclinic and the triclinic variants); and the points are written in the reciprocal vectors of the input, so they are correct for every `ibrav`, for `ibrav = 0`, and for rotated or non-reduced cells.
- The band-path panel shows the lattice and the standard path, offers that lattice's own special points, and has a **↺ Use the standard path** button. The path resets when the cell changes.
- A warning appears when the cell holds more than one primitive cell (folded bands), in the panel and in the generated input.
- **Documentation page** (`docs/k-paths.html`), opened from the panel at the user's own lattice: how the path is chosen step by step, a worked example, limits, every variant with its parameters, special points and path, the cells pw.x builds, and references with DOIs. The tables are generated from the definitions the code uses, and a test fails if the page and the code disagree.

### PDOS Analyzer: pick atoms on the structure
- **Structure upload:** with the PDOS files (or before or after them) add the structure of the same calculation: pw.x input with `ATOMIC_POSITIONS` (crystal, alat, bohr or angstrom; `ibrav`/`celldm` or `CELL_PARAMETERS`), CIF, or for VASP `POSCAR`/`CONTCAR`. After either upload a button offers the other one. Files are read in parallel, so large sets (hundreds of PDOS files) load quickly.
- **Matching check:** atom *k* of the structure must be atom *k* of the PDOS files. The element of every atom, the atom count and the VASP ion count are compared; a mismatch is a clear warning naming the first wrong atom, and atoms without PDOS files are greyed out and cannot be picked. A CIF expanded by symmetry gets a warning that its atom order may differ from the calculation.
- **Pick on structure:** a 3D view under the toolbar; click, Shift-click and Shift-drag box selection, All/None/Invert/By element, supercells (images map back to their atom), labels by number or element, and a hover card with the atom's DOS.
- **Quick select:** element chips; **within X Å of atom N** (nearest periodic images, optionally one element only, centre in or out); **symmetry-equivalent sites** (space group from moyo); named **groups**, which can be plotted as separate curves to compare.
- **Curves to plot:** Total, each orbital (s, p, d, f) and the m-components (px, py, pz, d<sub>xy</sub> …), with the spin views as before (both above zero, down mirrored, up, down, up + down).
- **Plot cumulative:** the summed curve of the selected atoms and orbitals; CSV, PNG and SVG export, with the atoms and spin in the file name.
- **Export each atom:** a list of the selected atoms with orbital tick boxes for each atom (set all at once or per atom); every atom is a separate CSV file, saved in one ZIP with `selection.json`. Loading `selection.json` again restores the atoms, orbitals, groups, spin view and E<sub>ref</sub>.
- **5 · Band analysis (new card):** band centre ε, width W, area and the part up to E<sub>ref</sub> for each atom or group in an energy window (also d-band centre), with the window marked on the plot and a table to export as CSV; **Colour atoms by** any of these values in 3D with a one-hue colour bar; the **difference curve** of two groups (e.g. N − C).
- **DOS Plotter:** CSV files from PDOS Analysis now start with a short `#` header (`# padarthkhoj: pdos-export v1`, title, atoms, orbitals, spin, E<sub>ref</sub> and legend labels such as `p ↑`, `d_{z^2}`); the DOS Plotter names the dataset and legend from it, and files without a header are read as before. It also opens a ZIP of per-atom files in one step. **Send to DOS Plotter** in PDOS Analysis passes the curves directly; a message offers to open the DOS Plotter.
- **Fixed:** Band analysis now lists the component curves (px, py, pz, d<sub>xy</sub> …) when **Components** is ticked, each under its orbital, with their own centre lines on the plot and rows in the band CSV.
- **Changed:** the cumulative curve's columns are now `total_*` (was `LDOS_*`). The "∫ ≤ E<sub>ref</sub>" value counts states from the PDOS as written by the code; it is not a corrected electron count.

### DOS Plotter and PDOS Analyzer: smoothing and integration windows
- **Smoothing (display only):** Gaussian broadening with a σ slider (0–0.5 eV, default 0.1 eV; 0 shows the raw data), or a Lorentzian of the same width. The area under every curve is kept exactly, also on uneven grids and at the grid ends. The raw curve can be shown faintly behind.
- A warning appears when σ is wide enough to blur the band gap or the DOS at E<sub>F</sub>. Band edges (VBM, CBM, gap) are found from the raw total DOS.
- **Integration window:** drag across the plot (or drag either edge, or type the limits) to shade the area under every visible curve. The table gives ∫DOS dE for the total, each element and each orbital, from the raw data (trapezoid rule); spin-polarised data show up, |down| and the sum.
- Presets: **Up to E<sub>F</sub>**, **Valence band**, **Conduction band** and **±1 eV around E<sub>F</sub>**.
- Each orbital's share (%) of the window, and an optional cumulative ∫DOS curve on a second axis.
- **Export integrals CSV**; the shading, raw curve and cumulative axis are included in PNG and SVG exports.
- **DOS Plotter:** a new **Analysis** tab. The settings are saved with templates, project files and undo, and apply to every dataset in the current figure. E<sub>F</sub> is taken as 0 eV (CSV files from PDOS Analysis are already shifted).
- **PDOS Analyzer:** a new card **4 · Smoothing & integration**, optional element (species) curves with their own rows and shares, a new **Save SVG** button, and PNG export drawn fresh so it carries the shading. Panning the plot is now **Shift-drag** (the mouse wheel still zooms), because a plain drag sets the window.
- The smoothing and integration code is shared by both tools (`src/lib/dosAnalysis.js`, `src/lib/dosWindowControls.js`).

### One tool rail in every 3D viewer
- Every 3D viewer has the same six tools, in the same order and with the same icons, at the top of the left dock: **Select · Move · Delete · Measure · Undo · View**.
  - **Select:** click atoms, Shift- or Ctrl-click to add or remove; in the Builder, drag a box.
  - **Move:** drag a selected atom to move the whole selection (bonds follow while dragging), or type an exact shift in Å with **Shift by (Å)**. One move is one undo step.
  - **Delete:** deletes the selected atoms.
  - **Measure:** the measure & scale menu.
  - **Undo:** the tool's own history.
  - **View:** dragging only turns the view; clicks do not change the selection.
- The Surface & Molecule Builder and the CIF Editor move and delete atoms in place. In the other viewers (Bader, Intermediate Maker, Custom Pathway Designer, …) **Move** and **Delete** open the structure in the Builder instead; a molecule without a cell is given a box.
- **Move tools: translate, rotate and axes.**
  - **Translate:** drag in the screen plane, nudge with ▲ ▼ ◀ ▶ or the arrow keys by a step (Shift: 10 steps), or type Δx, Δy, Δz.
  - **Rotate:** drag to turn the selection about its centre (trackball), or type an angle about x, y or z.
  - **Axis:** turn the selection about x, y, z, the cell vectors a, b, c, or your own axis by dragging or by a typed angle. Draw an axis in 3D with **✎ Draw** (ends snap to atoms, bond midpoints and cell corners; Alt places freely; Shift keeps it along x, y, z, a, b or c; handles to adjust it), or make one toward the viewer, from two atoms, as the normal of three atoms, or from typed points.
  - On an axis: **move along**, **flip** (180° turn), **mirror ∥** and **mirror ⟂** (handedness reversed), and **align a bond** with the axis.
  - Shift-drag snaps to the step; a live readout shows the angle or shift; every drag or Apply is one undo step; Esc cancels.

### Measuring, scale bar and ruler in every 3D viewer
- A ruler menu in every 3D viewer (Structure-to-QE Studio, Crystal Variant Generator, Intermediate Maker, Custom Pathway Designer, Bader, Structure Gallery, Surface & Molecule Builder):
  - **Measure:** distance, angle and dihedral by clicking atoms; drawn on the structure, listed, removable, CSV export; nearest periodic image optional;
  - **Scale bar (Å):** off by default; follows the zoom in round steps; drawn on saved images while it is on;
  - **Orthographic / perspective** switch: the scale bar and the ruler switch to orthographic, where sizes do not depend on depth;
  - **Cell lengths** written on the cell edges, and **tick marks** every 1 Å along them;
  - **Ruler:** a graduated line dragged over the view; ends stick to atoms; reads the true distance between two atoms, or the on-screen distance otherwise.
- In the builder, measurements belong to the structure: they follow atoms being dragged and are saved in the project file.
- The parallel ("orthographic") view of the viewers now uses a 3° lens instead of 8°, so sizes differ by about 1 % across a cell instead of several per cent.

### Undo, redo and project files
- **Undo / redo** (buttons and Ctrl/⌘+Z, Shift+Z, Y) in the Structure-to-QE Studio (delete, change element, freeze), Intermediate Maker, Custom Pathway Designer, DOS Plotter, Input Editor, Structure Gallery and the Surface & Molecule Builder. Typing fields keep their own undo.
- **Project files** for the Intermediate Maker (`.pkintermediates.json`), Custom Pathway Designer (`.pkpathway.json`, older pathway files still open), DOS Plotter (`.pkdos.json`), XRD Simulator (`.pkxrd.json`), the multi-structure generator (`.pkvariants.json`) and the builder (`.pkbuilder.json`).
- A project opened in the wrong tool, including older Gallery, Free Energy and Image Studio files, is refused with a message naming the right tool.

### Structure files: more formats and "Save as"
- **More formats everywhere:** every tool that shows or uses a structure now opens CIF, POSCAR/CONTCAR, QE input, QE output, XSF, XYZ / extended XYZ and MOL/SDF. This covers:
  - CIF Editor, Structure Gallery, Image Studio and the XRD Simulator;
  - Intermediate Maker, Custom Pathway Designer, the multi-structure generator, the Bader visualisation upload and the CIF → QE converter, which used to take CIF only.
- **Format from the contents:** the format is recognised from what is in the file, so a pw.x input saved as `.txt` opens correctly.
- **QE input reading**, which used to cover `ibrav` 1, 4, 6 and 8 only, now reads:
  - every `ibrav` (all 20 lattices of pw.x), given by `celldm` or by `A, B, C` and the cosines;
  - every unit of `CELL_PARAMETERS` and `ATOMIC_POSITIONS`;
  - species labels such as `Fe1`/`Fe2` (the element is taken from the label or the pseudopotential file);
  - fixed atoms (`if_pos`).
  
  `crystal_sg` positions get a clear message.
- **POSCAR reading:** selective dynamics, a negative (volume) scale or one scale per axis, and VASP 4 files whose element names are on the first line.
- **QE output reading:** the final geometry now also brings its fixed atoms and the forces of the last step.
- **Frozen atoms:** atoms fixed in all three directions in a POSCAR or QE file show as frozen in the CIF Editor.
- **Molecules without a cell** (XYZ, MOL) open in a box with 7.5 Å of vacuum on each side, with a note saying so. The XRD Simulator asks for a crystal instead.
- **New "Save as" window** writes CIF, POSCAR, QE input, XSF, XYZ / extended XYZ or MOL:
  - in the Structure Gallery (File menu, one structure or all of them as a ZIP), the CIF Editor (top-bar button, replacing "Export CIF") and Image Studio (Export tab);
  - before saving, it lists exactly what the chosen format cannot keep: symmetry, occupancies, fixed atoms, forces, bonds and bond orders, species labels, or the cell;
  - it also says what changes: POSCAR reorders atoms by element, CIF turns the cell to the standard orientation, and POSCAR and QE fix atoms along different axes in a skewed cell;
  - it asks for the vacuum only when a molecule needs a box;
  - for MOL, molecules cut by the cell edge are made whole, and bonds of an endless network that cross the edge are reported.
- **CIF output** now writes cell lengths with 8 decimals and angles with 6.

### New look and easier navigation
- **Sidebar:** tools in five coloured groups with line icons; a search box (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>, arrow keys, Enter) that also finds tools by what they do; a collapse button; one **Settings** menu for menu mode, comfort, text size, style and themes.
- **Themes:** Graphite, Graphite with group tints, Aurora, Periodic and Notebook, each in dark and light. Contrast checked in every theme (text meets WCAG AA).
- **Reset app** (Settings): clears this app's saved settings and data in the browser, with a choice to keep templates; nothing else in the browser is touched.
- **Starting screens:** every tool opens with a short "how it works" card, a preview and a **Try with example data** button.
- **One main button per screen**; disabled buttons say why in their tooltip; keyboard-shortcuts sheet (<kbd>?</kbd>).
- **Settings panels:** resizable and hideable (<kbd>\</kbd>) in every tool, the same width everywhere, stacked on narrow screens. One shared panel style: section titles on a light band of the tool's group colour, lightly tinted buttons, rounded fields with a coloured focus ring, faded disabled buttons, remove buttons in red.
- **Less clutter:** in crowded panels only the first section of each tab starts open (Free Energy, Image Studio, XRD, Structure Gallery, PDOS, DOS Plotter); the others fold to one line and the app remembers the sections you open yourself.
- **Surface & Molecule Builder panel:** tabs in three groups (Structure, Surfaces, Molecules); window name, rename and pop-out in a ⋯ menu; **Save as…** and **Send to ▾** always at the bottom; hints behind **?**. The Edit tab has joined All · None · Invert · Molecule buttons, Copy / Cut / Paste / Delete as icon tiles, Fix / Free together, dx dy dz and Move on one row, and one hint card instead of greyed-out controls when nothing is selected.
- Free Energy Diagram Studio: before anything is plotted the empty figure follows the app theme (dark in dark mode, light in light mode); once a diagram is plotted, the preview shows the chosen figure background (white stays white in dark mode), exactly as it will be exported.

### Fixes in the 3D viewers and the Builder
- The 3D toolbar stays visible during the surface preview, with an **Exit preview** button.
- In viewers that hand editing to the Builder, Delete, Element and Freeze wait for a selection (like in the Builder), say "… in the Builder ↗", and the selected atoms arrive selected in the Builder.
- After Delete, or when a new window opens, the Builder goes back from Move to Select.
- Windows built from another window are named after it (`Pt_fcc_111`, `Pt_fcc_111_Pt65`) instead of the CIF data name (`image0_111`).
- Cluster: with nothing selected, "centred on the selected atom" falls back to the cell centre; the new default passivation **auto** adds H except to metal clusters.
- Passivate warns before putting H on a metal surface.
- Surface sites are grouped by kind with a count ("top Pt · 14/16 free") and ◀ ▶ to step through them; sites already taken by a placed molecule or passivating H are marked, the placed molecule is no longer read as the surface, and after placing, the next free site is chosen. The binding-atom list shows the elements (C1, O2) instead of "undefined".
- The Move flyout is smaller; the Surfaces sub-tabs no longer get cut off.
- Bader Charge Studio: the example fills in the core-electron counts and opens the 3D view.
- Image Studio: an example could fail after visiting the Builder (left-over listeners); each tool now starts on a fresh page.

### Improvements across the app

#### Readability fixes (site-wide check)
- Every tool was checked in all four themes, light and dark, at 1280–1440 px wide and with larger text, for contrast, overlaps, clipped and off-screen controls.
- Toolbars wrap instead of hiding buttons; the main buttons in dark themes and several light-mode labels and badges now meet the WCAG 4.5 : 1 contrast; Bader charge labels keep clear of the colour palette; the info icon in messages is readable.

#### Look and layout
- **Left menu panel:** a new Full / Minimal / Hidden switch at the bottom of the panel.
  - Minimal shows icons only, with each tool's name on hover.
  - Hidden shows a ☰ button in the top bar to bring the panel back.
  - <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>B</kbd> switches between hidden and shown.
  - The choice is remembered.
- **Phones and small windows:** the tool menu becomes a slide-in drawer opened from ☰.
- Every tool shows a short description next to its name in the top bar.
- The app is named "Padarthkhoj Tools" consistently everywhere.
- Text is never smaller than 11 px, and low-contrast text was made easier to read.
- Headings that repeated the top-bar title inside a tool were removed.
- Empty screens ("drop a file to begin") look the same in every tool.
- Emoji icons were replaced with plain symbols.
- Pages load faster: each tool is loaded only when opened, and images are smaller.
- Better link previews when the app is shared: page description, icon and share card.

#### Messages and buttons
- Browser pop-up alerts were replaced with in-app messages, which no longer block buttons while the mouse is over them.
- Buttons that can't be used yet are greyed out and say why on hover. For example, Structure Gallery buttons stay disabled until a file is loaded.

#### Figures and colours
- Free Energy, DOS Plotter, PDOS and Structure Image Studio share one figure-font list (Arial/Helvetica, Times New Roman, Bookman Old Style, Calibri, Inter).
- The CIF reader accepts Cartesian coordinates (`_atom_site_Cartn_x/y/z`). The CO, OOH and NH₃ molecule files could not be opened in Image Studio before.
- Every colour picker offers a set of ready-made colour palettes (Scientific, colour-blind safe Okabe–Ito, high contrast, warm/cool, pastel, greyscale for print, viridis) as well as free colour choice.

#### 3D structure viewers
- The view toolbar is hidden until a structure is loaded.
- It is now shorter. Parallel projection, auto-rotate, background and "Open in Image Studio" are in a ⋯ menu, with their names written out.
- The mouse-controls box is now a small ? chip that opens on hover.

#### Simpler tool screens (every feature kept)
- **Export menus:** PDOS Analyzer, ZPE & TS, Orbital Metrics and QE Output Studio have a single **Export ▾** menu instead of separate download buttons.
- **Help behind ? buttons:** the Free Energy mouse shortcuts, the Bader file-format note, the ZPE scientific-scope note and the PDOS command-line (PKDOS) instructions.
- **Crystal Variant Generator:** the Substitutions and Generate sections appear only when they can be used.
- **Structure Gallery:**
  - the settings panel is split into foldable sections (Display, Supercell & elements, Bonds, Atom colours, Open in another tool), and the open or closed state is remembered;
  - Compare, Descriptors and Summary share an **Analyse ▾** menu.
- **Bader Charge Studio:** after loading `ACF.dat`, a clear second step asks for the matching structure file.
- **PDOS Analyzer:** the plot draws as soon as files are loaded and updates when settings change, so there's no separate Generate button.
- **ZPE & TS:** results show 5 significant figures, with a **Full precision** switch, and the long explanation sections fold away. Exports always keep full precision.
- **QE Input Studio:** once a file is open, the upload area shrinks to a slim strip, and the settings column appears only for protocol-generated files.
- **Free Energy Diagram:** manual data entry and branch options fold away until opened.

#### Scientific look
- Fields, drop-downs, sliders, check boxes, colour wells and tables now share an instrument-style look in every tool:
  - hairline borders, square corners and a fine accent outline on focus;
  - monospaced, column-aligned numbers in number fields and tables;
  - one compact font for every drop-down;
  - dashed borders on fields that can't be used yet;
  - red borders on invalid numbers.
- All of it is in `src/styles/scientificUI.css`; removing its line in `index.html` restores the previous look.

#### Test data in every tool
- Every tool has a **▸ Load test data** button that loads real files from the benchmark set, so the tool can be tried without your own data.
  - Structure tools: `halfc1.cif` (204 atoms), `full.cif` (336 atoms), rutile, CeO₂ and ZnO.
  - Bader: the QE `ACF.dat` with its SCF input.
  - PDOS: the Fe p and d `projwfc.x` files, with the Fermi energy set to −1.746 eV.
  - DOS Plotter and Orbital Metrics: CSV exports made from those files.
  - QE Input Studio: `halfc1_scf.in`.
  - QE Output Studio: `2NCB_Ag_vcrelax.out`, and for the Interrupted Run Fixer the matching `2NCB_Ag_vcrelax.in` + `.out` pair.
  - Custom Pathway: CO, OOH and NH₃.
  - Free Energy: a branched case.
  - ZPE & TS: the existing example, renamed to match.
- The files (2.7 MB) are in `public/examples/` and download only when a button is pressed. `public/examples/README.md` lists the source of each file.
- In the public copies, cluster folder paths (`outdir`, `pseudo_dir` and the matching paths in the output) were replaced with `./tmp` and `./pseudo`, so no personal account names are published. Nothing else in those files was changed.

### Fixes
- **DOS Plotter PNG text size:** PNG export drew the text about DPI/96 times too small (at 300 DPI a 12-px title came out near 3 pt); text now keeps its size at every DPI (title 11 pt at 150, 300 and 600 DPI), and the Export tab shows the final size in pixels and points.
- **Redo after undo** could stop working after a redraw (the DOS Plotter overlay was affected); fixed for every tool.
- Free Energy: a figure set to a white background was drawn black in the preview when the app was in dark mode.
- Data Plotter: with a right Y axis, the colour bar of a heat map or a coloured scatter plot sat outside its space and its labels were cut off.
- Data Plotter: **Plot setup** could put curves into a histogram graph; a graph now keeps one kind of plot, and other kinds open a new graph.
- QE input for centred lattices (`ibrav` 2, 3, 7, 9, 10, 11, 13 …): the atoms of the conventional cell were written although pw.x builds the primitive cell, so atoms were duplicated (fluorite CeO₂: 12 atoms instead of 3) and their coordinates were in the wrong frame. The input now holds one atom per site of the pw.x cell.
- QE input: C-centred monoclinic cells are written as `ibrav = -13` with the right unique axis and cosine.
- Measurements: the nearest periodic image was wrong in skewed cells (for example hexagonal), giving distances that were too long.
- Measurements: the sign of dihedral angles was opposite to the IUPAC convention used by ASE and other codes. Magnitudes were right.
- Free Energy: the bottom axis title could be cut off. Margins now follow the real tick and title sizes.
- Free Energy: tick numbers mixed formats ("0" next to "−1.00"); each axis now uses one format.
- Free Energy: tick direction was reversed ("In" drew ticks outward).
- Free Energy: after changing the figure ratio, the plot was drawn at the old shape and stretched.
- Free Energy: the first and last states touched the axes; the automatic range now leaves half a step at each end.
- Help (?) pop-ups next to the left edge of a tool were hidden behind the side menu.
- SVG export failed when the figure contained an image.
- Structure Image Studio: switching pages no longer leaves old event handlers behind, which stopped project files from opening after a Structure Gallery hand-off.
- Values files: a text heading no longer shifts every value by one atom, and `index element value` lines are read correctly.
- The shared menu and help-button code no longer assumes a browser when it is loaded, so the headless Free Energy benchmark runs again.
- QE PDOS file names contain `#`, which static web servers can't serve, so the test copies are stored under plain names and get their original names back when loaded. If a test file ever fails to load, the tool now shows an error instead of silently reading a web page.

### Benchmarks
- `npm run benchmark` reached **26 suites, 3,164/3,164** validation units passed:
  - new suite **✦ Assistant (42 rules):** 534 everyday requests over 8 tools (469 read without a model, never wrong when read); the action list sent to a model always holds the needed action; 3,000 random model plans checked; the answer format; 18 tools found by name; applying on real data (DOSCAR, PDOS); pw.x input checks (no false errors on 4 real inputs, 10 planted mistakes in a real vc-relax input all found), 45 parameters explained, 16 QE error messages recognised, captions for every tool;
  - **DOS/PDOS pipeline 128 rules**: PNG text size at 150 / 300 / 600 DPI, overlay on a real spin DOSCAR, the figure renderer (everything inside the plot box, normal and rotated; peaks against brute force; plotted-data CSV round trip), occupation and centre texts against direct integration, legend shortening and automatic columns;
  - **PDOS Analyzer 51 rules** (+8): project files, E<sub>F</sub> from three real pw.x outputs, "metal + neighbours" on a real cell against brute-force periodic distances, the group-library check;
  - **Structure Image Studio 128 rules** (+6), **Undo / redo and project files 43 rules**: the element key (Image Studio and the Figure Maker key), the redo fix.
- New suite **PDOS Analyzer — structure, picking & band analysis (43 rules)**, bringing `npm run benchmark` to **25 suites and 3,081/3,081** validation units passed:
  - POSCAR, pw.x input and CIF files written by ASE 3.30 for five cells read at ASE's positions (≤ 1e-6 Å, up to a lattice vector; largest difference 4.6e-15 Å);
  - atoms within 1.2–4.6 Å of a centre against ASE `neighbor_list` on six cells, including a real 152-atom CONTCAR and a skewed triclinic cell (96 queries, 581 neighbours, distances to 2.7e-15 Å);
  - symmetry-equivalent sites against spglib 2.8 (rutile, corundum, monoclinic ZrO<sub>2</sub>, a Pt(111) slab);
  - band centre, width, area and occupied part against NumPy/SciPy for 32 synthetic curve × window cases and the d bands of all 18 ions of a real DOSCAR in three windows (≤ 1e-9; largest difference 2.8e-14);
  - structures that match and structures that are refused (wrong atom count, wrong element); the CIF atom-order warning;
  - on two real DOSCARs: indexed sums equal the original sums, s + p + d adds up to the total, per-atom files reloaded in the DOS Plotter add up to the cumulative curve, the cumulative CSV keeps its title and labels, `selection.json` round trip, and supercell picking.
  - Reference: `benchmarks/fixtures/pdos-visual/reference.json`, made by `benchmarks/references/make-pdos-visual-reference.py` (synthetic cells and files already in the repository).
- New suite **Move tools: rotate, flip, mirror and align (21 rules)**, all passing: 24 operations on random atom subsets of two real VASP structures (152 and 18 atoms) against ASE 3.29 `Atoms.rotate` and NumPy reflections (largest difference 4.4e-15 Å); distances inside the moved group kept, other atoms untouched, handedness kept by turns and reversed by mirrors; a turn and its inverse, two 180° turns and two mirrors give the start back; axes from two atoms and from a plane; the trackball and axis-drag rules (0.5° per pixel, Shift snapping). Reference: `benchmarks/fixtures/transform/reference.json`, made by `benchmarks/references/make-transform-reference.py`.
- **Data Plotter suite now 193 rules** (was 63), all passing; new references stored in `benchmarks/fixtures/data-plotter/` (pandas 3.0, scikit-learn 1.9, SciPy 1.18, NumPy 2.5, matplotlib 3.11; synthetic seeded data, generated once):
  - sheet transforms (group-by, two-key groups and shares, pivot, melt, custom-order sort, robust z, row filters) equal pandas;
  - R², MAE, RMSE, Pearson r, residual statistics and Spearman ρ with ties equal scikit-learn / SciPy; two-input model fits equal SciPy `curve_fit` (parameters and standard errors); a 300 × 300 formula grid equals NumPy; the seeded jitter stream equals an independent implementation; colour maps equal matplotlib;
  - rotated text outlines and anchors exact to 1e-9 pt (500 texts);
  - all 24 figure recipes (23 shown and the retired schematic starter) build from synthetic data, draw and leave the data sheets unchanged; their numbers (panel metrics, metal order, best-model wins, 95 % scree threshold, the fitted y = 0.74·e<sup>0.58x</sup>) against independent computations; the study colours exact;
  - general recipes: the same numbers with meaningless column names in the Neutral style (23 recipes); saved recipes: every recipe result saved as a recipe and built again from renamed columns gives the same graphs and numbers and keeps the user's change (24);
  - schematic shapes at their cm positions, templates without data and unchanged when re-applied, presets that rebuild identical figures, journal style keeping the size, gradient bands on the linear ramp, formula grids saved lean, point labels apart, exact align and distribute, the rebuild badge's data fingerprint;
  - text engine: all 322 symbol commands print in PDF, every palette entry parses, simple labels draw exactly as before, scripts stack and nest.
- New suite **Figure Maker (35 rules)**, bringing `npm run benchmark` to **24 suites and 3,038/3,038** validation units passed (synthetic figures only):
  - all 14 layouts and a custom grid tile 4 page sizes with 3 gap/margin settings exactly (inside the margins, no overlaps, every cell used); panel letters by rows and columns in all 7 styles;
  - all 205 building blocks draw as vectors; 2,132 snap points follow turning and flips to 1.3e-15 cm;
  - picture fit, fill and crop; a scale bar from a calibration (µm and nm, following the picture when it is resized); graphs placed at true size or shrunk keeping their shape; a re-sent graph updated in place;
  - export sizes for every journal width at 300, 600 and 1200 dpi, SVG and PDF page sizes in points, graphs kept vector in SVG;
  - journal checks find all 61 planted problems across the 7 presets and raise no warnings on 17 clean figures;
  - `.pkfig` round trip, damaged / foreign / newer files refused, duplicate ids repaired, 500 random undo/redo steps against a reference history.
- **Data Plotter suite now 63 rules** (was 41), bringing `npm run benchmark` to **23 suites and 2,873** validation units:
  - Student-t critical values against the statistical tables; confidence and prediction bands of a straight line against the closed-form formulas (≤ 1e-9 relative);
  - two overlapping Gaussians separated from automatic start values; a global fit recovering a shared decay time and per-curve amplitudes, with the degrees of freedom counting shared parameters once;
  - t-tests (Welch, pooled, paired, one sample) with confidence intervals, one-way ANOVA, Pearson r and p, summary statistics, natural cubic spline and PCHIP against SciPy 1.18 (≤ 5e-14 relative); the SciPy values are stored in `benchmarks/fixtures/data-plotter/scipy-stats.json`;
  - column formulas: whole-column functions, `if()` and references to another sheet.
- New suite **Free energies from a reaction and output files (103 units)** and 14 new rules in the DOS/PDOS pipeline suite (now 99), bringing `npm run benchmark` to **21 suites and 2,783/2,783** validation units passed:
  - **Free Energy batch:**
    - reaction text: equivalent spellings read the same, and wrong reactions are refused with a reason;
    - nine mechanisms × 25 random catalysts against the state-label ΔG engine and the formulas written out by hand (≤ 1e-9 eV); branched networks against their separate paths; closed cycles, OER summing to 4.92 eV, ORR as OER reversed, and HER;
    - 600 catalysts with awkward names in six folder layouts (14,436 file names), QE and VASP endings;
    - final energies of three real pw.x outputs and two example OUTCARs against ASE (≤ 1e-8 Ry / eV), and controlled OUTCAR, OSZICAR and vasprun.xml files;
    - a whole run of 2,400 output files → table → master CSV and Excel → the same results.
  - **DOS integration and smoothing** on the two real VASP DOSCARs:
    - ∫ total DOS up to E<sub>F</sub> equals NumPy's trapezoid rule and VASP's own integrated DOS (531.98 vs 532.00 and 191.80 vs 192.00 electrons, within 0.25 %), giving 532 and 192 valence electrons;
    - window integrals (spin up, |down| and sum) and the cumulative curve against NumPy (≤ 1e-10 relative);
    - Gaussian and Lorentzian smoothing keep the area (≤ 1e-10), and the Gaussian matches pymatgen `get_smeared_densities` to within 0.15 % of the peak;
    - the band gap against pymatgen `get_gap` within two grid steps (1.211 vs 1.233 eV; the metal recognised as a metal).
- New command: `npm run benchmark:free-energy-batch`. The references are re-created with `benchmarks/references/make-free-energy-batch-reference.py` (ASE) and `make-dos-integration-reference.py` (NumPy, SciPy, pymatgen).
- Four new suites, bringing `npm run benchmark` to **20 suites and 2,664/2,664** validation units passed:
  - **Band-structure k-paths (43 units):** lattice, variant, path and special points against ASE 3.29 for 299 cells (21 lattice variants, rotated and non-reduced cells, every `ibrav`); each point at the right distance from Γ; generated inputs of 15 crystals, including 10 centred ones.
  - **Surface & Molecule Builder (357 units):**
    - 77 (h k l) slabs of 24 crystals against ASE: surface cell, spacing, atoms, and every interatomic distance of a three-repeat slab;
    - terminations and Tasker types of textbook surfaces (SrTiO₃(001), NaCl(111), CaF₂(111), MgO(001));
    - space groups of 40 crystals against spglib, and symmetry imposed on perturbed crystals;
    - point groups of 33 molecules and the experimental geometries as stated by NIST CCCBDB;
    - Si₂₉H₃₆, Si₃₅H₃₆, Si₈₇H₇₆ and coronene from cutting and passivating; H per surface atom on Si(100) and Si(111); GaAs pseudo-hydrogen charges;
    - the smallest coincidence cell of eight interfaces against pymatgen's ZSLGenerator; graphene/h-BN mismatch and the commensurate twist angles of bilayer graphene;
    - supercells, vacuum, copy/paste, bond breaking and adsorption sites.
  - **Measure & scale tools (112 units):** 960 distances, angles and dihedrals on 24 periodic structures against ASE (with and without the minimum-image convention), known molecular geometry, the scale-bar and orthographic-lens maths, and ruler ticks at every zoom. This suite found the two measurement bugs listed under Fixes.
  - **Undo and project files (39 units):** 800 random edits, undos and redos against a reference history; the rules of the undo stack; project files of all six tools; and the builder project (several windows, positions bit-for-bit, fixed atoms, bonds, sources, measurements).
- New commands: `npm run benchmark:band-paths`, `benchmark:structure-builder`, `benchmark:view-tools` and `benchmark:undo-project`. The reference files are re-created with the `make-band-path-reference.py`, `make-builder-*.py` and `make-measurement-reference.py` scripts in `benchmarks/references/` (ASE 3.29, spglib, pymatgen).
- New suite **Structure file formats and conversion (196 units)**, bringing `npm run benchmark` to **16 suites and 2,113/2,113** validation units passed:
  - 31 files written by ASE 3.29 (POSCAR, pw.x input, XSF, extended XYZ, CIF, XYZ), compared with ASE's own reading of them: elements, cell, positions (≤ 1e-6 Å; CIF ≤ 5e-4 Å), fixed atoms and forces. The files and values are frozen with SHA-256 checksums;
  - the three real pw.x outputs against ASE: geometry within 1e-5 Å and forces within 1e-8 eV/Å;
  - 17 structures (real CONTCAR/POSCAR, pw.x input and output, CIFs, the ASE set and three molecules) through all six formats and back;
  - all 20 `ibrav` lattices, 10 random cells each:
    - the exact vectors of the pw.x documentation;
    - the conventional cell as a whole-number combination of them, with the right number of lattice points;
    - `A, B, C` and the cosines giving the same cell as `celldm`;
  - units (bohr, alat, crystal, Ha/Å, POSCAR volume scale), the format of 38 files found from their contents, 11 broken files rejected with readable messages;
  - the Save-as list compared with what survives (144 feature × format pairs), molecule boxes, and 50 molecules cut by the cell edge coming out whole in MOL.
  
  Planting a bug (a different but equivalent `ibrav = -3` basis, unconverted XSF forces, a wrong POSCAR volume scale, a missing "forces lost" line, or MOL bonds across the edge) makes the suite fail.
- New command: `npm run benchmark:structure-formats`. The ASE reference files are re-created with `benchmarks/references/make-structure-format-fixtures.py`.
- Two more suites, bringing `npm run benchmark` to **15 suites and 1,917/1,917** validation units passed:
  - **Free Energy electrochemistry (46 units):**
    - the OER reference cases of Man et al. (2011): ideal catalyst, 0.37 V scaling minimum, O*-limited case;
    - an ORR ladder and HER;
    - chemical and two-electron steps, RHE/SHE with pH, and all presets;
    - 200 random pathways whose U<sub>L</sub> must equal an independent bisection search.
  - **Free Energy ΔG builder, labels and formats (22 units):**
    - 200 random pathways of seven kinds whose chosen ΔG values must be recovered from total energies (≤ 1e-8 eV), with the expected bookkeeping written out by hand;
    - the atom-balance check (every broken label caught, no false alarms);
    - the real vc-relax QE output;
    - chemical typesetting, all CSV layouts, and Cartesian CIFs (three molecules and 100 random cells).
  
  Planting a bug (for example dropping the ½ in ½G(H₂)) makes the suite fail.
- The Free Energy Diagram suite has 26 new rules (now 89) for the energy sticks, the rounded-bar symbol, the Levels picker, the background and stripes, and picture resizing. Their geometry is read back from the recorded drawing commands. They check:
  - no stick of any length when sticks are hidden;
  - the lines meeting at the points or at the bar ends;
  - the bar's exact size;
  - each picture button giving the right number of sticks, symbols and bars;
  - the chosen symbol being kept;
  - older saved settings mapping to the right button;
  - alternating stripe colours and band width;
  - the gradient compositing to a straight fade that is gone at the chosen height (up and down, three heights, within one layer of 1/48);
  - single bands: hidden, own colour, own direction and height, unchanged bands untouched;
  - the custom figure and plot-area colours, and light text on dark colours;
  - picture resizing from all four corners (fixed corner, width, shape kept) and the 3–80 mm limits.
- New commands: `npm run benchmark:free-energy-electrochem` and `npm run benchmark:free-energy-builder`.
- Two new suites in `npm run benchmark`, bringing it to 13 suites and **1,823/1,823** validation units passed (previously 11 suites and 1,465 units):
  - **Powder XRD Simulator (236 units):** NIST SRM 640c silicon line positions, forbidden reflections and multiplicities; NIST SRM 674a measured CeO₂ and ZnO intensities; and pymatgen agreement for 204 peaks in six structures (largest difference 0.59 % of the strongest peak). The fixtures are in `benchmarks/fixtures/xrd/` with SHA-256 checksums.
  - **Structure Image Studio, files and model (122 units):** PNG and JPEG resolution, TIFF decoded pixel-for-pixel by an independent reader (LZW and uncompressed, with and without alpha), journal print sizes, (h k l) surface slabs for 15 planes, and values files.
- New commands: `npm run benchmark:xrd` and `npm run benchmark:image-studio`.
- `BENCHMARK_CATALOG.md`, `BENCHMARK_ROADMAP.md` and `benchmarks/README.md` describe the new suites, references and tolerances.

### Testing
- 427 unit tests in total. New: `test/assistant.test.js` (12: answers, plan checks, prompt order, streaming, model downloads, quick reader), `test/qeHelp.test.js` (6: pw.x input checks and help, QE errors, captions), `test/pdosHelpers.test.js` (3), `test/pdosProject.test.js` (3), `test/dosOverlay.test.js` (6), `test/dosPlotRender.test.js` (7), `test/dosMarks.test.js` (5), `test/elementKey.test.js` (5).
- New automated tests for the PDOS structure tools (23 in `test/pdosStructure.test.js`): reading and matching structures, supercells, atom ranges, neighbours across the cell edge, symmetry orbits, channel sums and spin views, per-atom files and `selection.json`, band moments (also of component curves), the colour ramp, the difference curve and the DOS Plotter CSV header. 379 unit tests in total.
- New automated tests for the Move tools (6 in `test/transformTools.test.js`): rotations, axes from atoms and planes, flips, mirrors, align, translations and the drag rules.
- New automated tests for the Data Plotter's recipes and tools: 17 in `test/plotRecipes.test.js` (every recipe from synthetic data, study colours, column guessing, computed tables, general recipes, styles and suggestions), 4 in `test/plotUserRecipes.test.js` (saved recipes), 6 in `test/plotS7.test.js` (schematic page, templates in parts, presets), 8 in `test/plotPolish.test.js` (literal underscores, What next?, live titles, journal style, bands, formula grids, point labels, schematic editing), and 10 more in `test/dataPlotter.test.js` (transforms, metrics and fits, layouts, plot types, maps and labels, text objects); 9 in `test/texText.test.js` for the text engine.
- New automated tests for the Figure Maker (37 in `test/figureModel.test.js`, `test/figureShapes.test.js`, `test/figureHandoff.test.js`, `test/figureExport.test.js`): the document model, layouts and letters, pictures, the 205 building blocks drawn with odd settings, snap points, Send to Figure Maker (inbox, true size, linked updates), journal checks, templates and vector export. 356 unit tests in total.
- New automated tests for the Data Plotter (15 in `test/dataPlotter.test.js`): gaps, dates and uneven Savitzky–Golay; fit limits, fixed parameters and warnings; several peaks, bands and global fits; formulas, statistics, splines, groups, asymmetric errors and colour/size columns; large-data decimation (the lowest and highest point of every drawn column kept exactly) and journal styles.
- New automated tests: DOS smoothing (area kept for Gaussian and Lorentzian on even and uneven grids, the width of a broadened spike), window integration (analytic cases, interpolated window ends, spin up/|down|, shares adding to 100 %), band edges, presets, blur warnings and the DOSCAR total-DOS reader.
- New automated tests: the Free Energy batch (reaction text, ΔG and limiting potentials, OER identities, file names, reading pw.x and VASP energies, master CSV and Excel files, diagram rows) and the tool rail (the same six tools everywhere, Move/Delete in place or via the Builder, exact shifts, the CIF handed to the Builder). 210 unit tests in total.
- New automated tests: band paths and the pw.x primitive cell, the k-path documentation against the generator, the Surface & Molecule Builder, undo/redo and project files, and the measure, scale and ruler maths. 187 unit tests in total.
- New automated tests for structure formats: round trips through every format, all `ibrav` lattices, QE species labels and `if_pos`, POSCAR selective dynamics and VASP 4 names, XSF forces and animations, extended XYZ, MOL bonds, molecule boxes, format detection and the loss list.
- New automated tests: CHE analysis and presets, the ΔG builder, chemical text, free-energy CSV formats, and Cartesian CIFs.
- New automated tests: powder XRD (against reference patterns), image encoding (PNG/JPG resolution, TIFF LZW), the Image Studio model (slabs, values files including Bader `ACF.dat`, templates, undo/redo).
- All 210 unit tests pass with the benchmark sample files present. Five of them read files under `benchmarks/fixtures/` (ZPE Excel reference cases and real Bader cases) and fail when that folder is missing.
