import { DEFAULT_FIGURE_FONT, figureFontStack } from '../lib/figureStyle.js';
import { addTestButton, helpButton, makeMenu, settle } from '../lib/uiKit.js';
import { UndoStack, bindUndoKeys, undoButtons } from '../lib/undoProject.js';
import { buildPdosProjectJson, buildPdosProjectZip, cleanPdosState, PDOS_ZIP_EXT, readPdosProject } from '../lib/pdosProject.js';
import {
  buildPdosExportFilename,
  parseAtomNumberSelection,
  parsePdosUpload,
  pdosResultToCsv,
  summarizePdosRecords,
} from '../lib/pdosAnalysis.js';
import { atomsTitle, pdosCsvHeader, atomValues, bandRows, differenceCurve, rampColour, rampStops, buildPerAtomFiles, parseSelectionManifest, perAtomFileName, selectionManifest, SELECTION_FORMAT, resolvePdosChannels, safeColumnName, atomsWithin, combinePicks, createPdosStore, detectPdosStructure, equivalentAtomNumbers, formatAtomRanges, matchStructureToPdos, parseSupercell, readPdosStructure, selectStoreRecords, sumStoreRecords, symmetryModel } from '../lib/pdosStructure.js';
import { PdosStructureViewer } from '../components/PdosStructureViewer.js';
import { ElementKeyOverlay, viewerElements } from '../components/ElementKeyOverlay.js';
import { checkGroupSet, groupSetFile, isMetalCentre, isPwOutput, makeGroupSet, metalShell, PDOS_GUIDE, PDOS_SHORTCUTS, PLOT_CONTROLS, pickFermi, readGroupLibrary, readGroupSetFile, readQeFermi, recipeOrbitals, writeGroupLibrary } from '../lib/pdosHelpers.js';
import { escapeHTML } from '../lib/html.js';
import { blurWarnings, channelSpin, cumulativeIntegral, findBandEdges, integralsToCsv, isSmoothing, isTotalChannel, smoothCached, smoothingLabel, smoothingWidth, totalCurve, windowIntegrals, windowPreset, withShares } from '../lib/dosAnalysis.js';
import { attachPanZoom, attachWindowDrag, cumulativeAxisMax, defaultDosAnalysisSettings, DosAnalysisPanel, drawCumulativeAxis, drawWindowBand, fillUnderCurve, isShaded, traceCurve } from '../lib/dosWindowControls.js';
import { getDosFillPoints } from '../lib/scientificDosPlot.js';
import { VectorContext } from '../lib/vectorCanvas.js';

import { paletteMap, paletteOptions } from '../lib/figurePalettes.js';
import { openInPlotter, sendToDosPlotter } from '../lib/plotterHandoff.js';
import { sendToFigureMaker } from '../lib/figureHandoff.js';
import { fillTex } from '../lib/texText.js';
import { enableTexInputs } from '../lib/texInput.js';
import { pdosAssistantApply, pdosAssistantSpec } from '../lib/assistant/pdosActions.js';
function downloadText(text, filename, type = 'text/plain') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const COLOR_TEMPLATES = Object.freeze(paletteMap());
const COLORS = COLOR_TEMPLATES.scientific;
// Group curves: strong, distinct from the channel palette's first entries (colour-blind friendly order).
const GROUP_COLOURS = ['#e69f00', '#56b4e9', '#009e73', '#cc79a7', '#d55e00', '#0072b2', '#f0e442', '#9467bd'];

export class PdosAnalysisPage {
  constructor(container) {
    this.container = container;
    this.records = [];
    this.uploads = [];
    this.structure = null;
    this.structureMatch = null;
    this._store = null;
    this.viewer = null;
    this.visualAtoms = new Set();
    this.supercell = [1, 1, 1];
    this.structureCollapsed = false;
    this._previewCache = new Map();
    this.curveSet = { total: true, orbital: true, component: false };
    this.band = { window: 'full', eMin: -10, eMax: 0, mark: true };
    this.diff = { a: '', b: '', perAtom: false, show: false };
    this.diffCurve = null;
    this.colourBy = 'element';   // 'element' | 'ef' | 'window' | 'centre'
    this.colourDelta = 0.1;
    this.spinView = 'mirror';     // 'mirror' | 'both' | 'up' | 'down' | 'sum'
    this.groups = [];            // [{ id, name, atoms:[n…], colour, plot }]
    this.groupCurves = [];
    this.groupsOnly = false;
    this._symmetry = null;       // { key, data } cached moyo result
    this.failures = [];
    this.result = null;
    this.selectedAtoms = new Set();
    this.selectedSpecies = new Set();
    this.selectionMode = 'all';
    this.selectedOrbitals = new Set();
    this.hiddenChannels = new Set();
    this.channelColors = new Map();
    this.viewRange = null;
    this._plotGeometry = null;
    this.exportBase = 'padarthkhoj_all_atoms_all_orbitals_pdos';
    this.vaspMaterialName = '';
    this.lastExportSelection = null;
    this._resizeObserver = null;
    this.filesExpanded = false;
    this.analysis = defaultDosAnalysisSettings();
    this.elementCurves = [];
    this._userColours = new Set();   // channels whose colour the user chose (palette or colour picker); kept in undo and projects
    this._sources = new Map();   // file name → File (or text from a project), kept for "Save project with data files"
    this._pendingState = null;   // settings-only project waiting for its files
    this.quickTab = 'el'; this.analyseTab = 'int';
    this._onTheme = () => { this._draw(); this.viewer?.setTheme(document.documentElement.classList.contains('light-mode')); this._applyAtomColours(); };
  }

  render() {
    enableTexInputs('.pdos-layout');   // LaTeX-style typing help in every label field
    this.container.innerHTML = `
      <div class="pdos-layout">
        <aside class="pdos-controls" id="pdos-controls">
          <div class="pdos-heading">
            <div><h2>QE &amp; VASP PDOS Analyzer</h2><p>Sum and visualize atom-, species-, and orbital-resolved DOS</p></div>
            <span class="pdos-private">Local processing</span>
            <button type="button" class="pdos-link pdos-guide-btn" id="pdos-guide-btn" title="How this page works, and the keyboard / mouse shortcuts">? Guide &amp; shortcuts</button>
          </div>
          <div class="pdos-guide hidden" id="pdos-guide" role="note"></div>

          <section class="pdos-card" id="pdos-files-card">
            <div class="pdos-section-title"><span>1</span> Files</div>
            <label class="pdos-dropzone" id="pdos-dropzone">
              <input id="pdos-files" type="file" multiple>
              <strong class="pdos-dz-full">Drop QE PDOS or VASP files here</strong>
              <small class="pdos-dz-full">QE PDOS files · DOSCAR · optional structure: QE .in, POSCAR/CONTCAR or CIF · a pw.x .out (sets E<sub>F</sub>) · or a saved project</small>
              <strong class="pdos-dz-compact">+ Add files <em>drop or click</em></strong>
            </label>
            <div class="pdos-file-summary" id="pdos-file-summary">No files loaded</div>
            <div class="pdos-structure-status hidden" id="pdos-structure-status" role="status"></div>
            <div class="pdos-companion hidden" id="pdos-structure-offer">
              <span class="pdos-companion-icon" aria-hidden="true">⬡</span>
              <div><strong>Optional: add the structure</strong><small>QE .in, POSCAR/CONTCAR or CIF of this calculation — pick atoms in 3D and check the atom numbering.</small>
                <button type="button" class="pdos-button secondary" data-pick="structure">Add structure file</button></div>
            </div>
            <input type="file" id="pdos-structure-file" hidden aria-label="Structure file">
            <input type="file" id="pdos-pdos-file" multiple hidden aria-label="PDOS files">
            <div class="pdos-file-actions">
              <button class="pdos-button secondary hidden" id="pdos-manage-files">☰ View uploaded files</button>
              <button class="pdos-button subtle hidden" id="pdos-clear">Clear all files</button>
            </div>
            <div class="pdos-file-list compact-collapsed" id="pdos-file-list"></div>
            <label class="pdos-field pdos-vasp-name hidden" id="pdos-vasp-name-wrap"><span>Material name <em>optional</em></span>
              <input id="pdos-vasp-name" type="text" placeholder="e.g. Fe2O3_surface" title="Used in exported CSV and PNG filenames instead of “DOSCAR”.">
            </label>
          </section>

          <section class="pdos-card hidden" id="pdos-selection-card">
            <div class="pdos-section-title"><span>2</span> Atoms &amp; orbitals</div>
            <div class="pdos-label">Which atoms</div>
            <div class="pdos-seg" id="pdos-source-seg" role="radiogroup" aria-label="Which atoms">
              <button type="button" role="radio" data-source="all" title="Every atom with PDOS files">All</button>
              <button type="button" role="radio" data-source="visual" title="Click atoms in the 3D structure">On structure</button>
              <button type="button" role="radio" data-source="species" title="All atoms of chosen elements">Elements</button>
              <button type="button" role="radio" data-source="manual" title="Type atom numbers, e.g. 1, 4, 7-12">Numbers</button>
              <button type="button" role="radio" data-source="detected" title="Tick atoms in a list">List</button>
            </div>
            <select id="pdos-selection-mode" hidden aria-hidden="true" tabindex="-1">
              <option value="all">All detected atoms</option>
              <option value="visual">Pick on structure</option>
              <option value="species">Specific species</option>
              <option value="manual">Type atom numbers</option>
              <option value="detected">Choose detected atoms</option>
            </select>
            <div class="pdos-selection-panel hidden" id="pdos-visual-panel">
              <div class="pdos-picked-head"><span class="pdos-label" id="pdos-picked-label">Picked <b class="pdos-visual-count" id="pdos-visual-count">0</b></span>
                <span class="pdos-inline-actions">
                  <button class="pdos-link" data-visual-action="all">All</button>
                  <button class="pdos-link" data-visual-action="invert">Invert</button>
                  <button class="pdos-link" data-visual-action="none">Clear</button>
                </span>
              </div>
              <div class="pdos-visual-list" id="pdos-visual-list"></div>
              <div class="pdos-quick" id="pdos-quick">
                <div class="pdos-tabs" role="tablist" aria-label="Quick select">
                  <button type="button" role="tab" data-qtab="el" aria-selected="true">Element</button>
                  <button type="button" role="tab" data-qtab="near" aria-selected="false">Distance</button>
                  <button type="button" role="tab" data-qtab="sym" aria-selected="false">Symmetry</button>
                  <button type="button" role="tab" data-qtab="groups" aria-selected="false">Groups <b id="pdos-group-count"></b></button>
                </div>
                <div class="pdos-quick-block" data-qpanel="el">
                  <div class="pdos-chip-list" id="pdos-quick-elements" title="Click: only this element · Shift-click: add · Ctrl/⌘-click: remove"></div>
                  <small class="pdos-selection-note">Click: only this element · Shift: add · Ctrl/⌘: remove</small>
                  <div class="pdos-recipes" id="pdos-recipes"></div>
                </div>
                <div class="pdos-quick-block" data-qpanel="near" hidden>
                  <div class="pdos-quick-grid">
                    <label>Around atom(s)<input id="pdos-near-centre" type="text" placeholder="picked atoms" title="Atom numbers, e.g. 12 or 12, 15-17. Empty: the picked atoms"></label>
                    <label>Radius (Å)<input id="pdos-near-radius" type="number" min="0" max="30" step="0.1" value="2.5"></label>
                    <label>Only<select id="pdos-near-element"><option value="">any element</option></select></label>
                    <label class="pdos-check"><input type="checkbox" id="pdos-near-include" checked> include centre</label>
                  </div>
                  <div class="pdos-inline-actions"><button type="button" class="pdos-button subtle" data-near="replace">Select</button><button type="button" class="pdos-button subtle" data-near="add">Add</button><button type="button" class="pdos-button subtle" data-near="remove">Remove</button></div>
                  <small class="pdos-quick-result" id="pdos-near-result" aria-live="polite"></small>
                </div>
                <div class="pdos-quick-block" data-qpanel="sym" hidden>
                  <div class="pdos-quick-grid">
                    <label>Tolerance<select id="pdos-sym-tol"><option value="0.01">0.01 Å</option><option value="0.05">0.05 Å</option><option value="0.1" selected>0.1 Å</option><option value="0.2">0.2 Å</option></select></label>
                  </div>
                  <div class="pdos-inline-actions"><button type="button" class="pdos-button subtle" data-sym="add">Add equivalent sites of picked atoms</button></div>
                  <small class="pdos-quick-result" id="pdos-sym-result" aria-live="polite"></small>
                </div>
                <div class="pdos-quick-block" data-qpanel="groups" hidden>
                  <div class="pdos-group-save"><input id="pdos-group-name" type="text" placeholder="Name, e.g. pyridinic N" maxlength="40"><button type="button" class="pdos-button subtle" id="pdos-group-save">Save picked</button></div>
                  <div class="pdos-group-list" id="pdos-group-list"></div>
                  <details class="pdos-group-lib" id="pdos-group-lib"><summary>Group library <small>(reuse groups in other projects)</small></summary>
                    <div class="pdos-inline-actions"><button type="button" class="pdos-button subtle" id="pdos-glib-save" title="Keep these groups in this browser to load them in another project">Save groups to library</button><button type="button" class="pdos-button subtle" id="pdos-glib-file" title="A small .json file with the groups (atom numbers, names, colours, orbitals)">Save as file</button><button type="button" class="pdos-button subtle" id="pdos-glib-open">Open group file…</button></div>
                    <input type="file" id="pdos-glib-input" accept=".json,application/json" hidden aria-label="Group file">
                    <div id="pdos-glib-list"></div><small class="pdos-quick-result" id="pdos-glib-result" aria-live="polite"></small>
                  </details>
                </div>
              </div>
            </div>
            <div class="pdos-selection-panel hidden" id="pdos-species-panel">
              <div class="pdos-chip-list" id="pdos-species"></div>
            </div>
            <div class="pdos-selection-panel hidden" id="pdos-manual-panel">
              <label class="pdos-field"><span>Atom numbers</span>
                <input id="pdos-manual-atoms" type="text" placeholder="e.g. 1, 4, 7-12" title="Commas and inclusive ranges; numbering as in the QE PDOS file names">
              </label>
            </div>
            <div class="pdos-selection-panel hidden" id="pdos-detected-panel">
              <div class="pdos-chip-list" id="pdos-atoms"></div>
              <div class="pdos-inline-actions">
                <button class="pdos-link" data-atom-action="all">Select all</button>
                <button class="pdos-link" data-atom-action="none">Clear</button>
              </div>
            </div>
            <div class="pdos-inline-row"><span class="pdos-mini-label">Orbitals</span><div class="pdos-chip-list" id="pdos-orbitals"></div></div>
            <div class="pdos-inline-row"><span class="pdos-mini-label">Curves</span>
              <div class="pdos-curve-set" id="pdos-curve-set">
                <label class="pdos-check" title="One curve: the sum over the ticked orbitals"><input type="checkbox" data-curve="total" checked> Total</label>
                <label class="pdos-check" title="One curve per ticked orbital: s, p, d, f"><input type="checkbox" data-curve="orbital" checked> Each orbital</label>
                <label class="pdos-check" title="m-resolved parts: px, py, pz, dxy, dyz …"><input type="checkbox" data-curve="component"> Components</label>
              </div>
            </div>
            <small class="pdos-selection-note" id="pdos-curve-note"></small>
          </section>

          <section class="pdos-card hidden" id="pdos-settings-card">
            <div class="pdos-section-title"><span>3</span> Energy &amp; display</div>
            <label class="pdos-field"><span>E<sub>ref</sub> / Fermi energy (eV)</span>
              <input id="pdos-fermi" type="number" value="0" step="0.01" title="This value is subtracted from every energy point.">
            </label>
            <div class="pdos-field hidden" id="pdos-spin-wrap"><span>Spin</span>
              <div class="pdos-seg" id="pdos-spin-seg" role="radiogroup" aria-label="Spin" title="Applies to the curves, groups, element curves and the exported CSV">
                <button type="button" role="radio" data-spin="mirror" title="Up and down · down drawn below zero">Mirror</button>
                <button type="button" role="radio" data-spin="both" title="Up and down · both above zero">Both</button>
                <button type="button" role="radio" data-spin="up" title="Spin up only">Up</button>
                <button type="button" role="radio" data-spin="down" title="Spin down only">Down</button>
                <button type="button" role="radio" data-spin="sum" title="Up + down summed">Sum</button>
              </div>
              <select id="pdos-spin-view" hidden aria-hidden="true" tabindex="-1">
                <option value="mirror">Up and down · down drawn below zero</option>
                <option value="both">Up and down · both above zero</option>
                <option value="up">Spin up only</option>
                <option value="down">Spin down only</option>
                <option value="sum">Up + down summed</option>
              </select>
            </div>
            <div class="pdos-field" id="pdos-quick-smooth"><span>Smoothing σ <em>display only</em></span>
              <div class="pdos-range-row"><input type="range" id="pdos-sigma" min="0" max="0.5" step="0.01" value="0.1" aria-label="Smoothing width σ (eV)"><output id="pdos-sigma-out">0.10 eV</output></div>
              <small id="pdos-sigma-note">More smoothing options: card 4 → Smooth + ∫.</small>
            </div>
            <button class="pdos-button primary" id="pdos-run" hidden>Generate PDOS</button>
          </section>

          <section class="pdos-card hidden" id="pdos-analysis-card">
            <div class="pdos-section-title"><span>4</span> Analyse</div>
            <div class="pdos-tabs" role="tablist" aria-label="Analysis">
              <button type="button" role="tab" data-atab="int" aria-selected="true">Smooth + ∫</button>
              <button type="button" role="tab" data-atab="band" aria-selected="false">Band centres</button>
              <button type="button" role="tab" data-atab="diff" aria-selected="false" title="Difference of two groups">Compare</button>
            </div>
            <div data-apanel="int"><div id="pdos-analysis"></div></div>
            <div class="hidden" id="pdos-band-card">
              <div data-apanel="band" hidden>
                <label class="pdos-field"><span id="pdos-band-window-label">Energy window</span>
                  <select id="pdos-band-window" title="Used for the band centres, widths and the atom colours">
                    <option value="full">Whole energy range</option>
                    <option value="occupied">Occupied: up to E_ref (0 eV)</option>
                    <option value="int">Integration window (Smooth + ∫)</option>
                    <option value="custom">Custom</option>
                  </select>
                </label>
                <div class="pdos-quick-grid hidden" id="pdos-band-custom">
                  <label>From (eV)<input id="pdos-band-min" type="number" step="0.1" value="-10"></label>
                  <label>To (eV)<input id="pdos-band-max" type="number" step="0.1" value="0"></label>
                </div>
                <label class="pdos-check"><input type="checkbox" id="pdos-band-mark" checked> Mark the band centres on the plot</label>
                <div class="pdos-band-table" id="pdos-band-table"></div>
                <div class="pdos-inline-actions"><button type="button" class="pdos-button subtle" id="pdos-band-csv">Download table (CSV)</button></div>
              </div>
              <div data-apanel="diff" hidden>
                <div class="pdos-quick-grid">
                  <label>Group A<select id="pdos-diff-a"></select></label>
                  <label>minus group B<select id="pdos-diff-b"></select></label>
                </div>
                <label class="pdos-check"><input type="checkbox" id="pdos-diff-per-atom"> Per atom (each group ÷ its number of atoms)</label>
                <label class="pdos-check"><input type="checkbox" id="pdos-diff-show"> Show A − B on the plot</label>
                <small class="pdos-quick-result" id="pdos-diff-note"></small>
              </div>
            </div>
          </section>

          <details class="pdos-card pdos-cli-card">
            <summary class="pdos-section-title"><span>⌘</span> Command-line version (PKDOS)<i class="pdos-cli-chevron" aria-hidden="true">▸</i></summary>
            <div class="pdos-cli-badges">
              <span>Quantum ESPRESSO only</span><span>Python 3.10+</span><span>Local / HPC</span>
            </div>
            <p><strong>PKDOS CLI</strong> is the downloadable terminal companion for processing the per-atom and per-wavefunction PDOS files produced by Quantum ESPRESSO <code>projwfc.x</code>.</p>
            <ul>
              <li>Scans QE <code>*.pdos_atm#...(species)_wfc#...(orbital)</code> files.</li>
              <li>Creates <code>pkdos_summary.txt</code> with detected atoms, species and orbitals.</li>
              <li>Sums <code>s</code>, <code>p</code>, <code>d</code> or <code>f</code> contributions for all files, selected atoms or selected species.</li>
              <li>Applies a user-entered Fermi-energy shift and checks compatible energy grids.</li>
              <li>Writes processed tables such as <code>tot_dos_s.csv</code> for plotting elsewhere.</li>
            </ul>
            <div class="pdos-cli-note"><strong>Important:</strong> the downloadable CLI currently supports Quantum ESPRESSO PDOS files only. VASP DOSCAR/POSCAR analysis is available in this browser module, not in PKDOS CLI.</div>
            <a class="pdos-button secondary" href="./downloads/pkdos-cli.zip" download>Download PKDOS CLI</a>
            <div class="pdos-cli-commands">
              <span>Install inside the extracted folder</span>
              <code>python -m pip install .</code>
              <span>Discover QE PDOS files</span>
              <code>pkdos summary</code>
              <span>Start the interactive summation menu</span>
              <code>pkdos sum</code>
            </div>
          </details>
        </aside>

        <div class="pdos-splitter" id="pdos-splitter" title="Drag to resize"><span></span></div>

        <main class="pdos-workspace">
          <div class="pdos-toolbar">
            <div id="pdos-result-title"><strong>PDOS plot</strong><span>Upload files to begin</span></div>
            <div class="pdos-toolbar-actions">
              <span class="pdos-undo-slot" data-undo-slot></span>
              <label class="pdos-palette-control">Colors
                <select id="pdos-palette" disabled>
                  ${paletteOptions()}
                  <option value="custom" disabled>Custom</option>
                </select>
              </label>
              <button class="pdos-button subtle" id="pdos-window-mode" aria-pressed="false" title="Then drag on the graph to set the integration window (Alt + drag does the same at any time)">Set window</button>
              <button class="pdos-button subtle" id="pdos-reset-view" disabled title="Full energy range (or double-click the graph)">Reset view</button>
              <button class="pdos-button subtle" id="pdos-proj-save" disabled title="One .pkpdos file with every setting and the data files; opens anywhere">Save project (with data files)</button>
              <button class="pdos-button subtle" id="pdos-proj-save-light" disabled title="A small .pkpdos.json with the settings only; the data files are loaded again when it is opened">Save settings only</button>
              <button class="pdos-button subtle" id="pdos-proj-open" title="Open a .pkpdos or .pkpdos.json project">Open project…</button>
              <button class="pdos-button subtle" id="pdos-csv" disabled>Download CSV</button>
              <button class="pdos-button subtle" id="pdos-per-atom" disabled title="One CSV per atom, with your choice of orbitals for each, in a ZIP">Each atom (ZIP)…</button>
              <button class="pdos-button subtle" id="pdos-plotter" disabled title="Open these curves in the Data Plotter">Open in Data Plotter ↗</button>
              <button class="pdos-button subtle" id="pdos-dosplot" disabled title="Send these curves to the DOS Plotter (named and labelled); this page stays open">Send to DOS Plotter</button>
              <button class="pdos-button subtle" id="pdos-dosplot-marks" disabled title="Send the curves with the band window of card 4: the DOS Plotter sets its integration window and puts the occupation and band-centre texts on the plot">Send to DOS Plotter + occupation &amp; centres</button>
              <button class="pdos-button subtle" id="pdos-png" disabled>Save PNG</button>
              <button class="pdos-button subtle" id="pdos-svg" disabled>Save SVG</button>
              <button class="pdos-button subtle" id="pdos-figure" disabled title="Put this plot (vector) on the Figure Maker page; send again to update it there">Send to Figure Maker</button>
            </div>
          </div>
          <input type="file" id="pdos-proj-file" accept=".pkpdos,.json,.zip" hidden aria-label="Project file">
          <section class="pdos-structure-pane hidden" id="pdos-structure-pane" aria-label="Structure">
            <div class="pdos-structure-head">
              <strong>Structure</strong><span id="pdos-structure-caption"></span>
              <details class="pdos-view-menu" id="pdos-view-menu"><summary title="Supercell, atom colours and labels">⚙ View</summary><div class="pdos-view-pop">
              <label>Supercell <select id="pdos-supercell" title="Periodic images to help picking; any image picks the atom itself">
                <option value="1x1x1">1×1×1</option><option value="2x2x1">2×2×1</option><option value="2x2x2">2×2×2</option><option value="3x3x1">3×3×1</option><option value="3x3x3">3×3×3</option>
              </select></label>
              <label>Colour <select id="pdos-colour-by" title="Colour the atoms by a PDOS value (chosen orbitals, both spins)">
                <option value="element">Element</option>
                <option value="ef">DOS at E_ref</option>
                <option value="window">∫ DOS in the window</option>
                <option value="centre">Band centre</option>
              </select></label>
              <label class="hidden" id="pdos-colour-delta-wrap" title="DOS at E_ref is averaged over E_ref ± this width">± <input id="pdos-colour-delta" type="number" min="0.01" max="2" step="0.05" value="0.1"> eV</label>
              <label>Labels <select id="pdos-labels"><option value="selected">Picked</option><option value="all">All</option><option value="off">Off</option></select></label>
              <div id="pdos-ekey-slot"></div>
              </div></details>
              <button class="pdos-button subtle" id="pdos-structure-toggle" aria-expanded="true">Hide</button>
            </div>
            <div class="pdos-structure-view" id="pdos-structure-view">
              <canvas id="pdos-structure-canvas"></canvas>
              <div class="pdos-structure-block hidden" id="pdos-structure-block" role="status"></div>
              <div class="pdos-colourbar hidden" id="pdos-colourbar" aria-live="polite"></div>
            </div>
          </section>
          <div class="pdos-message" id="pdos-message">
            <div class="pdos-empty-icon">∿</div>
            <h3>Projected density of states</h3>
            <p>Upload Quantum ESPRESSO <code>projwfc.x</code> files or a VASP <code>DOSCAR</code>. Files stay in this browser.</p>
          </div>
          <div class="pdos-plot-wrap hidden" id="pdos-plot-wrap"><canvas id="pdos-canvas"></canvas></div>
          <div class="pdos-legend hidden" id="pdos-legend"></div>
          <section class="pdos-table-card hidden" id="pdos-table-card">
            <div class="pdos-table-heading"><strong>Numerical preview</strong><span id="pdos-table-note"></span></div>
            <div class="pdos-table-wrap"><table id="pdos-table"></table></div>
          </section>
        </main>
      </div>`;

    this._bind();
    const q = sel => this.container.querySelector(sel);
    makeMenu([q('#pdos-proj-save'), q('#pdos-proj-save-light'), q('#pdos-proj-open')], { label: 'Project', title: 'Save or open a project (all settings, optionally the data files)', before: q('#pdos-proj-save') });
    this.undo = new UndoStack({ capture: () => this._pdosState(), restore: state => this._restoreState(state), onChange: () => this._undoUi?.update() });
    this._undoUi = undoButtons(this.undo, { className: 'pdos-button subtle' });
    q('[data-undo-slot]').append(this._undoUi.el);
    this._unbindKeys = bindUndoKeys(this.container, this.undo);
    // Short help behind ? buttons instead of long notes
    helpButton('<p>Click an atom to add or remove it. Shift-drag draws a box (Ctrl-drag removes). The Select tool in the view also picks by element.</p><p>Hover an atom to see its PDOS.</p>', { title: 'Picking atoms', host: q('#pdos-picked-label') });
    helpButton('<p>Save the picked atoms as a named group. Tick <b>Plot</b> to draw a group’s summed PDOS (chosen orbitals) on the graph.</p><p>With nothing picked, only the ticked groups are drawn, so groups can be compared directly. <b>Load</b> picks a group’s atoms again.</p>', { title: 'Groups', host: q('[data-qpanel="groups"]'), before: q('[data-qpanel="groups"]').firstChild });
    helpButton('<p>ε = ∫Eρ dE / ∫ρ dE and W = √(∫(E−ε)²ρ dE / ∫ρ dE), in eV relative to E<sub>ref</sub>, from the raw data (no smoothing).</p><p>“∫ ≤ E<sub>ref</sub>” is the number of states up to E<sub>ref</sub>; with spin, ↑ + ↓ counts both spins. The window also sets the atom colours (⚙ View → Colour).</p>', { title: 'Band centres and widths', host: q('#pdos-band-window-label') });
    makeMenu([this.container.querySelector('#pdos-csv'), this.container.querySelector('#pdos-per-atom'), this.container.querySelector('#pdos-plotter'), this.container.querySelector('#pdos-dosplot'), this.container.querySelector('#pdos-dosplot-marks'), this.container.querySelector('#pdos-png'), this.container.querySelector('#pdos-svg'), this.container.querySelector('#pdos-figure')]);
    this._analysisPanel = new DosAnalysisPanel({
      host: this.container.querySelector('#pdos-analysis'), getSettings: () => this.analysis,
      onChange: patch => { Object.assign(this.analysis, patch); this._syncQuickSmooth(); this._draw(); this._noteChange(); if (this.band.window === 'int') { this._renderBandTable(); this._applyAtomColours(); } },
      computePreset: id => { const ref = this._analysisReference(); return ref ? windowPreset(id, ref.energy, ref.total, ref.edges) : null; },
      onExportCsv: () => this._exportIntegrals(), elementsOption: true,
      fermiNote: 'E_F is the energy reference in card 3. On the graph: drag pans, the wheel zooms, “Set window” (or Alt + drag) sets the window.',
    });
    this._analysisPanel.render();
    addTestButton(this.container.querySelector('#pdos-dropzone'), {
      files: [{ src: '2NCB_Fe_atm29_wfc2_p.pdos', name: '2NCB_Fe.pdos_atm#29(Fe)_wfc#2(p)' }, { src: '2NCB_Fe_atm29_wfc3_d.pdos', name: '2NCB_Fe.pdos_atm#29(Fe)_wfc#3(d)' }], input: this.container.querySelector('#pdos-files'),
      title: 'Load real QE projwfc.x files from the benchmark set: Fe atom 29, p and d orbitals (spin-polarised), Fermi energy −1.746 eV',
      then: async () => { await settle(400); const fermi = this.container.querySelector('#pdos-fermi'); fermi.value = '-1.746'; fermi.dispatchEvent(new Event('input', { bubbles: true })); },
    });
    const cli = this.container.querySelector('.pdos-cli-card');
    if (cli) {
      const body = document.createElement('div'); body.className = 'pdos-cli-pop';
      [...cli.children].forEach(child => { if (child.tagName !== 'SUMMARY') body.appendChild(child); });
      cli.remove();
      helpButton(body, { title: 'Command-line version (PKDOS)', host: this.container.querySelector('.pdos-card .pdos-section-title') });
    }
    this._setupSplitter();
    this._resizeObserver = new ResizeObserver(() => this._draw());
    this._resizeObserver.observe(this.container.querySelector('#pdos-plot-wrap'));
    window.addEventListener('theme-changed', this._onTheme);
  }

  _bind() {
    const q = sel => this.container.querySelector(sel);
    // Segmented buttons drive the (hidden) selects, so every existing handler keeps working.
    const choose = (select, value) => { if (select.value === value) return; select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); };
    q('#pdos-source-seg').addEventListener('click', event => { const b = event.target.closest('[data-source]'); if (b && !b.disabled) choose(q('#pdos-selection-mode'), b.dataset.source); });
    q('#pdos-spin-seg').addEventListener('click', event => { const b = event.target.closest('[data-spin]'); if (b) choose(q('#pdos-spin-view'), b.dataset.spin); });
    // Tabs (quick select; analysis)
    this.container.querySelectorAll('[data-qtab]').forEach(tab => tab.addEventListener('click', () => this._showTab('q', tab.dataset.qtab)));
    this.container.querySelectorAll('[data-atab]').forEach(tab => tab.addEventListener('click', () => this._showTab('a', tab.dataset.atab)));
    // Quick smoothing width (the full settings stay in card 4)
    q('#pdos-sigma').addEventListener('input', event => {
      const sigma = Math.max(0, Math.min(0.5, Number(event.target.value) || 0));
      const broad = ['gaussian', 'lorentzian'].includes(this.analysis.smoothMethod);
      Object.assign(this.analysis, { smoothSigma: sigma, smoothMethod: sigma > 0 ? (broad ? this.analysis.smoothMethod : 'gaussian') : 'none' });
      this._analysisPanel?.sync(); this._syncQuickSmooth(); this._draw(); this._noteChange();
    });
    // Project
    q('#pdos-proj-save').addEventListener('click', () => this._saveProject(true));
    q('#pdos-proj-save-light').addEventListener('click', () => this._saveProject(false));
    q('#pdos-proj-open').addEventListener('click', () => q('#pdos-proj-file').click());
    q('#pdos-proj-file').addEventListener('change', event => { const file = event.target.files[0]; event.target.value = ''; if (file) this._openProject(file); });
    q('#pdos-labels').addEventListener('change', () => this._noteChange());
    q('#pdos-supercell').addEventListener('change', () => this._noteChange());
    const input = this.container.querySelector('#pdos-files');
    const dropzone = this.container.querySelector('#pdos-dropzone');
    input.addEventListener('change', event => this._loadFiles([...event.target.files]));
    dropzone.addEventListener('dragover', event => { event.preventDefault(); dropzone.classList.add('dragging'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragging'));
    dropzone.addEventListener('drop', event => {
      event.preventDefault(); dropzone.classList.remove('dragging'); this._loadFiles([...event.dataTransfer.files]);
    });
    this.container.querySelector('#pdos-clear').addEventListener('click', () => this._clear());
    // Companion buttons: "Add structure file" / "Upload PDOS files" / "Replace structure"
    const structureInput = this.container.querySelector('#pdos-structure-file');
    const pdosInput = this.container.querySelector('#pdos-pdos-file');
    this.container.addEventListener('click', event => {
      const button = event.target.closest('[data-pick]');
      if (!button || !this.container.contains(button)) return;
      event.preventDefault();
      (button.dataset.pick === 'structure' ? structureInput : pdosInput).click();
    });
    structureInput.addEventListener('change', event => { const files = [...event.target.files]; event.target.value = ''; this._loadFiles(files, { expect: 'structure' }); });
    pdosInput.addEventListener('change', event => { const files = [...event.target.files]; event.target.value = ''; this._loadFiles(files, { expect: 'pdos' }); });
    this.container.querySelector('#pdos-manage-files').addEventListener('click', () => { this.filesExpanded=!this.filesExpanded; this._renderLoaded(); });
    this.container.querySelector('#pdos-vasp-name').addEventListener('input', event => {
      this.vaspMaterialName = event.target.value.trim();
      if (this.result && this.lastExportSelection) this._updateExportBase(this.lastExportSelection);
    });
    this.container.querySelector('#pdos-run').addEventListener('click', () => this._analyse());
    ['#pdos-selection-card', '#pdos-settings-card'].forEach(sel => {
      const card = this.container.querySelector(sel);
      card.addEventListener('change', () => this._autoAnalyse());
      card.addEventListener('input', event => { if (event.target.matches('#pdos-fermi, #pdos-manual-atoms')) this._autoAnalyse(600); });
    });
    this.container.querySelector('#pdos-selection-card').addEventListener('click', event => { if (event.target.closest('[data-atom-action]')) this._autoAnalyse(); });
    this.container.querySelector('#pdos-selection-mode').addEventListener('change', event => {
      this.selectionMode = event.target.value;
      this._updateSelectionPanels();
      this._syncStructurePane();
    });
    this.container.querySelectorAll('[data-visual-action]').forEach(button => button.addEventListener('click', () => {
      if (!this.viewer) return;
      const action = button.dataset.visualAction;
      if (action === 'all') this.viewer.selectAll();
      else if (action === 'none') this.viewer.clearSelection();
      else {
        const all = this._pickableAtoms(), picked = new Set(this.viewer.getAtoms());
        this.viewer.setAtoms(all.filter(n => !picked.has(n)), true);
      }
    }));
    this.container.querySelector('#pdos-quick-elements').addEventListener('click', event => {
      const chip = event.target.closest('[data-quick-el]'); if (!chip || !this.viewer) return;
      const how = event.ctrlKey || event.metaKey ? 'remove' : event.shiftKey ? 'add' : 'replace';
      const found = this._pickableAtoms().filter(n => this.structure.atoms[n - 1].el === chip.dataset.quickEl);
      this.viewer.setAtoms(combinePicks(this.viewer.getAtoms(), found, how), true);
    });
    this.container.querySelectorAll('[data-near]').forEach(button => button.addEventListener('click', () => this._selectNear(button.dataset.near)));
    this.container.querySelector('[data-sym]').addEventListener('click', () => this._addEquivalent());
    this.container.querySelector('#pdos-group-save').addEventListener('click', () => this._saveGroup());
    this._bindHelpers();
    this.container.querySelector('#pdos-group-name').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); this._saveGroup(); } });
    this.container.querySelector('#pdos-supercell').addEventListener('change', event => {
      try { this.supercell = parseSupercell(event.target.value); } catch { this.supercell = [1, 1, 1]; }
      if (this.viewer && this.structure) this.viewer.setStructure(this.structure, this.supercell);
    });
    this.container.querySelector('#pdos-colour-by').addEventListener('change', event => {
      this.colourBy = event.target.value;
      this.container.querySelector('#pdos-colour-delta-wrap').classList.toggle('hidden', this.colourBy !== 'ef');
      this._applyAtomColours(); this._noteChange();
    });
    this.container.querySelector('#pdos-colour-delta').addEventListener('change', event => { this.colourDelta = Math.max(0.01, Number(event.target.value) || 0.1); this._applyAtomColours(); this._noteChange(); });
    const bandCard = this.container.querySelector('#pdos-band-card');
    bandCard.addEventListener('change', event => {
      const t = event.target;
      if (t.id === 'pdos-band-window') { this.band.window = t.value; this.container.querySelector('#pdos-band-custom').classList.toggle('hidden', t.value !== 'custom'); }
      if (t.id === 'pdos-band-min') this.band.eMin = Number(t.value);
      if (t.id === 'pdos-band-max') this.band.eMax = Number(t.value);
      if (t.id === 'pdos-band-mark') this.band.mark = t.checked;
      if (t.id === 'pdos-diff-a') this.diff.a = t.value;
      if (t.id === 'pdos-diff-b') this.diff.b = t.value;
      if (t.id === 'pdos-diff-per-atom') this.diff.perAtom = t.checked;
      if (t.id === 'pdos-diff-show') this.diff.show = t.checked;
      if (t.id.startsWith('pdos-diff')) { this._autoAnalyse(60); return; }
      this._renderBandTable(); this._applyAtomColours(); this._draw(); this._noteChange();
    });
    this.container.querySelector('#pdos-band-csv').addEventListener('click', () => this._exportBandTable());
    this.container.querySelector('#pdos-labels').addEventListener('change', event => this.viewer?.setLabelMode(event.target.value));
    this.container.querySelector('#pdos-structure-toggle').addEventListener('click', () => {
      this.structureCollapsed = !this.structureCollapsed;
      this._syncStructurePane(); this._noteChange();
    });
    this.container.querySelector('#pdos-spin-view').addEventListener('change', event => { this.spinView = event.target.value; this._syncSeg(); });
    this.container.querySelectorAll('[data-curve]').forEach(input => input.addEventListener('change', () => {
      this.curveSet[input.dataset.curve] = input.checked;
      if (!this.curveSet.total && !this.curveSet.orbital && !this.curveSet.component) { this.curveSet.total = true; this.container.querySelector('[data-curve="total"]').checked = true; }
    }));
    this.container.querySelector('#pdos-palette').addEventListener('change', event => this._applyColorTemplate(event.target.value));
    this.container.querySelector('#pdos-reset-view').addEventListener('click', () => { this.viewRange = null; this._draw(); this._noteChange(); });
    this.container.querySelector('#pdos-plotter').addEventListener('click', () => { if (this.result) openInPlotter({ name: this.exportBase, text: this._exportText(), yLabel: 'PDOS (states/eV)' }); });
    this.container.querySelector('#pdos-dosplot').addEventListener('click', () => { if (this.result) sendToDosPlotter({ name: this.exportBase, text: this._exportText() }); });
    this.container.querySelector('#pdos-dosplot-marks').addEventListener('click', () => {
      if (!this.result) return; const w = this._bandWindow(), xs = this.result.energy;
      const eMin = Number.isFinite(w.eMin) ? w.eMin : Math.min(...xs), eMax = Number.isFinite(w.eMax) ? w.eMax : Math.max(...xs);
      sendToDosPlotter({ name: this.exportBase, text: this._exportText(), marks: { eMin: +eMin.toFixed(4), eMax: +eMax.toFixed(4), kinds: 'both', label: w.label } });
    });
    this.container.querySelector('#pdos-csv').addEventListener('click', () => {
      if (this.result) downloadText(this._exportText(), `${this.exportBase}.csv`, 'text/csv');
    });
    this.container.querySelector('#pdos-per-atom').addEventListener('click', () => this._openPerAtomExport());
    this.container.querySelector('#pdos-figure').addEventListener('click', () => { const svg = this._buildSvg(true); if (svg) sendToFigureMaker({ name: 'PDOS', svg, data: [{ name: `${this.exportBase}.csv`, text: this._exportText() }], source: { tool: 'pdos', key: 'pdos', label: 'PDOS Analyzer' } }); });
    this.container.querySelector('#pdos-svg').addEventListener('click', () => { const svg = this._buildSvg(); if (svg) downloadText(svg, `${this.exportBase}.svg`, 'image/svg+xml'); });
    this.container.querySelector('#pdos-png').addEventListener('click', () => {
      const canvas = this._exportCanvas(); if (!canvas) return;
      canvas.toBlob(blob => {
        if (!blob) return;
        const url = URL.createObjectURL(blob); const a = document.createElement('a');
        a.href = url; a.download = `${this.exportBase}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
      }, 'image/png');
    });
    const canvas = this.container.querySelector('#pdos-canvas');
    const plotBox = () => { const g = this._plotGeometry; return this.result && g ? { left: g.pad.l, right: g.pad.l + g.plotW, top: g.pad.t, bottom: g.pad.t + g.plotH, xMin: g.xMin, xMax: g.xMax } : null; };
    this._detachDrag = attachWindowDrag(canvas, {
      geometry: plotBox, pannable: true,
      windowMode: () => Boolean(this._windowMode),
      getWindow: () => ({ enabled: this.analysis.intEnabled, eMin: this.analysis.intMin, eMax: this.analysis.intMax }),
      setWindow: (eMin, eMax, final) => { Object.assign(this.analysis, { intMin: eMin, intMax: eMax, intEnabled: true }); this._analysisPanel.sync(); this._draw(); this._noteChange(); if (final) this._setWindowMode(false); },
    });
    this._detachPan = attachPanZoom(canvas, {
      geometry: plotBox,
      setRange: (min, max, final) => { if (max - min < 1e-3) return; this.viewRange = { min, max }; this._draw(); if (final) this._noteChange(); },
      reset: () => { this.viewRange = null; this._draw(); this._noteChange(); },
    });
    this.container.querySelector('#pdos-window-mode').addEventListener('click', () => this._setWindowMode(!this._windowMode));
    helpButton(`<table class="pdos-keys">${PLOT_CONTROLS.map(([k, d]) => `<tr><td><kbd>${k}</kbd></td><td>${d}</td></tr>`).join('')}</table>`, { title: 'Moving around the graph', host: this.container.querySelector('#pdos-window-mode').parentNode, before: this.container.querySelector('#pdos-window-mode') });
  }

  /** "Set window" mode: the next drag on the graph draws the integration window (then the mode turns off). */
  _setWindowMode(on) {
    this._windowMode = on;
    const b = this.container.querySelector('#pdos-window-mode'); if (b) { b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? 'Drag on the graph to set the window… (Esc cancels)' : 'Set window'; }
    if (on) { this._escWindow ||= e => { if (e.key === 'Escape' && this._windowMode) this._setWindowMode(false); }; document.addEventListener('keydown', this._escWindow); }
    else if (this._escWindow) document.removeEventListener('keydown', this._escWindow);
  }

  async _loadFiles(files, { expect = null } = {}) {
    // Read every file first (in parallel), then parse in one go: one wait instead of one per file,
    // so a large drop is not slowed down by the 3D view drawing between files.
    // A project file dropped or picked with the data opens as a project.
    const project = files.find(file => /\.pkpdos(\.json)?$/i.test(file.name));
    if (project && typeof File !== 'undefined' && project instanceof File) { await this._openProject(project); files = files.filter(file => file !== project); if (!files.length) return; }
    const fresh = files.filter((file, i) => !this.uploads.some(upload => upload.filename === file.name) && files.findIndex(f => f.name === file.name) === i);
    const texts = await Promise.all(fresh.map(file => file.text().then(text => ({ text }), error => ({ error }))));
    const rerouted = [], manifests = [], fermis = [];
    for (const [i, file] of fresh.entries()) {
      try {
        if (texts[i].error) throw texts[i].error;
        const text = texts[i].text;
        if (/\.json$/i.test(file.name) && text.includes(SELECTION_FORMAT)) { manifests.push({ name: file.name, data: parseSelectionManifest(text) }); continue; }
        if (detectPdosStructure(file.name, text)) {
          if (expect === 'pdos') rerouted.push(`${file.name} is a structure file — used as the structure.`);
          this._addStructure(file.name, text); this._sources.set(file.name, file); continue;
        }
        if (isPwOutput(text) && !/\.pdos/i.test(file.name)) {   // a pw.x output: only its Fermi energy is used
          const f = readQeFermi(text);
          if (f) { fermis.push({ ...f, file: file.name, src: file }); continue; }
        }
        if (expect === 'structure') rerouted.push(`${file.name} is not a structure file — added to the PDOS files.`);
        const parsed = parsePdosUpload(file.name, text);
        this.records.push(...parsed.records);
        this._sources.set(file.name, file);
        this.uploads.push({ filename: file.name, sourceCode: parsed.sourceCode, companionType: null, recordCount: parsed.records.length, spinMode: parsed.records[0]?.spinMode, fermiEnergy: parsed.fermiEnergy, atomCount: parsed.atomCount, warning: parsed.warning, baseWarning: parsed.warning });
        if (Number.isFinite(parsed.fermiEnergy)) this.container.querySelector('#pdos-fermi').value = String(parsed.fermiEnergy);
      }
      catch (error) { this.failures.push({ filename: file.name, message: error.message }); }
    }
    const ef = pickFermi(fermis);
    if (ef) {
      this.container.querySelector('#pdos-fermi').value = String(ef.fermi);
      this.uploads = this.uploads.filter(u => u.companionType !== 'fermi'); this._sources.set(ef.file, ef.src);
      this.uploads.push({ filename: ef.file, sourceCode: `pw.x ${ef.kind} output`, companionType: 'fermi', recordCount: 0, fermiEnergy: ef.fermi, warning: '' });
      rerouted.push(`E_ref set to ${ef.fermi} eV (${ef.source}) from ${ef.file}${fermis.length > 1 ? ` — the ${ef.kind} run of ${fermis.length} outputs` : ''}.`);
    }
    this._store = null;
    this._previewCache.clear();
    this._applyStructure();
    this._renderLoaded();
    this._refreshViewer();
    if (manifests.length) this._applySelection(manifests.at(-1));
    this._autoAnalyse(0);
    if (!this._hadFiles && this.records.length) { this._hadFiles = true; this.container.querySelector('#pdos-selection-card')?.classList.remove('pk-folded'); }
    if (this._pendingState && this.records.length) {
      const { state, names, label } = this._pendingState; this._pendingState = null;
      clearTimeout(this._autoTimer); this._restoreState(state);
      const have = new Set(this.uploads.map(u => u.filename)), missing = names.filter(n => !have.has(n));
      const { showMessage } = await import('../lib/notify.js');
      showMessage(missing.length ? `${label}: settings applied. Not loaded yet: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''}.` : `${label}: project opened (${names.length} files).`, missing.length ? 'warning' : 'success');
    }
    setTimeout(() => this.undo?.reset(), 30);   // loading files starts a fresh history
    if (rerouted.length) {
      const { showMessage } = await import('../lib/notify.js');
      showMessage(rerouted.length > 2 ? `${rerouted[0]} (and ${rerouted.length - 1} more files sorted the same way)` : rerouted.join(' '), 'info');
    }
  }

  /** One structure file at a time: a new one replaces the old one. */
  _addStructure(filename, text) {
    const structure = readPdosStructure(filename, text);
    const old = this.uploads.findIndex(upload => upload.companionType === 'structure');
    if (old >= 0) this.uploads.splice(old, 1);
    this.structure = structure;
    this.visualAtoms.clear();
    this.groups = [];
    this._symmetry = null;
    this._structureChanged = true;
    this.uploads.push({ filename, sourceCode: structure.formatLabel, companionType: 'structure', recordCount: 0, atomCount: structure.atomCount, warning: null });
  }

  /** PDOS atoms as written in the PDOS data (DOSCAR has no species). */
  _pdosAtoms() {
    const atoms = new Map();
    for (const record of this.records) {
      if (!atoms.has(record.atomNumber)) atoms.set(record.atomNumber, { atomNumber: record.atomNumber, species: record.sourceCode === 'VASP' ? 'Unknown' : record.species });
    }
    return [...atoms.values()];
  }

  /** Match the structure to the PDOS atoms; VASP ions take their species from it. */
  _applyStructure() {
    const vaspRecords = this.records.filter(record => record.sourceCode === 'VASP');
    const codes = new Set(this.records.map(record => record.sourceCode));
    const sourceCode = codes.size > 1 ? 'mixed' : [...codes][0] || 'Quantum ESPRESSO';
    this.structureMatch = this.structure ? matchStructureToPdos(this.structure, this._pdosAtoms(), { sourceCode }) : null;
    const match = this.structureMatch;
    const ok = match && match.status !== 'error' && match.status !== 'pending';
    vaspRecords.forEach(record => { record.species = ok ? (match.speciesByAtom.get(record.atomNumber) || 'Unknown') : 'Unknown'; });
    const structureUpload = this.uploads.find(upload => upload.companionType === 'structure');
    if (structureUpload) structureUpload.warning = match?.status === 'error' ? match.errors.join(' ') : match?.warnings.length ? match.warnings.join(' ') : null;
    for (const upload of this.uploads.filter(item => !item.companionType)) {
      upload.warning = upload.baseWarning || null;
      if (upload.sourceCode === 'VASP') {
        if (!this.structure) upload.warning = 'For species contributions, also upload the matching POSCAR, CONTCAR or CIF. Atom-number selection is available now.';
        else if (match?.status === 'error') upload.warning = 'The structure does not match this DOSCAR; species labels were not applied.';
        else upload.warning = null;
      }
    }
    this._renderStructureStatus();
  }

  _renderStructureStatus() {
    const el = this.container.querySelector('#pdos-structure-status');
    if (!el) return;
    const s = this.structure, m = this.structureMatch;
    this.container.querySelector('#pdos-structure-offer')?.classList.toggle('hidden', Boolean(s) || !this.records.length);
    el.classList.toggle('hidden', !s);
    if (!s) { el.innerHTML = ''; el.className = 'pdos-structure-status hidden'; return; }
    const tone = m?.status === 'error' ? 'bad' : m?.status === 'warning' ? 'warn' : m?.status === 'ok' ? 'ok' : 'pending';
    el.className = `pdos-structure-status ${tone}`;
    const icon = { bad: '!', warn: '⚠', ok: '✓', pending: '…' }[tone];
    const lines = [...(m?.errors || []), ...(m?.info || []), ...(m?.warnings || [])];
    const actions = `<div class="pdos-structure-actions">${tone === 'pending' ? '<button type="button" class="pdos-button secondary" data-pick="pdos">Upload PDOS files</button>' : ''}<button type="button" class="pdos-link" data-pick="structure">Replace structure</button></div>`;
    el.innerHTML = `<span class="pdos-structure-icon" aria-hidden="true">${icon}</span><div><strong>Structure · ${escapeHTML(s.filename)}</strong><small>${escapeHTML(s.formatLabel)} · a ${s.cell.a.toFixed(3)} b ${s.cell.b.toFixed(3)} c ${s.cell.c.toFixed(3)} Å</small>${lines.map(line => `<small>${escapeHTML(line)}</small>`).join('')}${actions}</div>`;
  }

  /** Can atoms be picked on the structure? (a structure that matches the PDOS data) */
  _visualReady() {
    const m = this.structureMatch;
    return Boolean(this.structure && m && (m.status === 'ok' || m.status === 'warning'));
  }

  _pickableAtoms() {
    const have = new Set(this.records.map(record => record.atomNumber));
    return Array.from({ length: this.structure?.atomCount || 0 }, (_, i) => i + 1).filter(n => have.has(n));
  }

  /** Create, update or remove the 3D view after files change. */
  _refreshViewer() {
    if (!this.structure) {
      this._ekey?.dispose(); this._ekey = null; this.viewer?.dispose(); this.viewer = null;
      if (this.selectionMode === 'visual') this.selectionMode = 'all';
      this._syncStructurePane(); this._renderVisualPanel();
      return;
    }
    const pane = this.container.querySelector('#pdos-structure-pane');
    pane.classList.remove('hidden');
    if (!this.viewer) {
      this.viewer = new PdosStructureViewer(this.container.querySelector('#pdos-structure-canvas'));
      this._attachElementKey();
      this.viewer.setLabelMode(this.container.querySelector('#pdos-labels').value);
      this.viewer.onAtomsChange = atoms => {
        this.visualAtoms = new Set(atoms);
        this._renderVisualPanel();
        if (this.selectionMode !== 'visual' && atoms.length) {
          this.selectionMode = 'visual';
          this.container.querySelector('#pdos-selection-mode').value = 'visual';
          this._updateSelectionPanels();
        }
        this._autoAnalyse(120);
      };
      this.viewer.previewFor = n => this._atomPreview(n);
      this.viewer.onHoverAtom = n => this._onAtomHover(n);
      this._structureChanged = true;
    }
    if (this._structureChanged) { this.viewer.setStructure(this.structure, this.supercell); this._structureChanged = false; this._applyAtomColours(); }
    const ready = this._visualReady();
    this.viewer.setPickingBlocked(!ready);
    this.viewer.setPickable(ready ? this._pickableAtoms() : null);
    if (ready) this.viewer.setAtoms([...this.visualAtoms]);
    this.visualAtoms = new Set(this.viewer.getAtoms());
    // A matching structure makes picking the natural way in; switch to it once, on arrival.
    if (ready && this._offerVisual !== this.structure) {
      this._offerVisual = this.structure;
      this.selectionMode = 'visual';
    }
    if (!ready && this.selectionMode === 'visual') this.selectionMode = 'all';
    const select = this.container.querySelector('#pdos-selection-mode');
    select.value = this.selectionMode;
    this._updateSelectionPanels();
    this._syncStructurePane();
    this._renderVisualPanel();
  }

  _syncStructurePane() {
    const pane = this.container.querySelector('#pdos-structure-pane');
    if (!pane) return;
    pane.classList.toggle('hidden', !this.structure);
    pane.classList.toggle('collapsed', this.structureCollapsed);
    const toggle = this.container.querySelector('#pdos-structure-toggle');
    toggle.textContent = this.structureCollapsed ? 'Show' : 'Hide';
    toggle.setAttribute('aria-expanded', String(!this.structureCollapsed));
    const s = this.structure;
    this.container.querySelector('#pdos-structure-caption').textContent = s ? `${s.filename} · ${s.formula} · ${s.atomCount} atoms` : '';
    const block = this.container.querySelector('#pdos-structure-block');
    const blocked = Boolean(s) && !this._visualReady();
    block.classList.toggle('hidden', !blocked);
    block.classList.toggle('pending', this.structureMatch?.status === 'pending');
    if (blocked) {
      const m = this.structureMatch;
      block.innerHTML = m?.status === 'pending'
        ? '<strong>Add the PDOS files</strong><span>Picking starts once the PDOS data are loaded and match this structure.</span><button type="button" class="pdos-button secondary" data-pick="pdos">Upload PDOS files</button>'
        : `<strong>Picking is off</strong><span>${escapeHTML(m?.errors?.[0] || 'This structure does not match the PDOS data.')}</span><button type="button" class="pdos-button secondary" data-pick="structure">Replace structure</button>`;
    }
    const option = this.container.querySelector('#pdos-selection-mode option[value="visual"]');
    if (option) { option.disabled = !this._visualReady(); option.hidden = !s; }
    this._syncSeg();
  }

  _renderVisualPanel() {
    if (this.structure) { this._renderQuickElements(); this._renderGroups(); }
    const list = this.container.querySelector('#pdos-visual-list');
    const count = this.container.querySelector('#pdos-visual-count');
    if (!list) return;
    const atoms = [...this.visualAtoms].sort((a, b) => a - b);
    count.textContent = String(atoms.length);
    if (!atoms.length) { list.innerHTML = '<small class="pdos-selection-note">No atoms picked yet — click atoms in the structure view.</small>'; return; }
    const label = n => { const a = this.structure?.atoms[n - 1]; return a ? `${a.el}${n}` : String(n); };
    const bySpecies = {};
    atoms.forEach(n => { const el = this.structure?.atoms[n - 1]?.el || '?'; (bySpecies[el] ||= []).push(n); });
    const summary = Object.entries(bySpecies).map(([el, ns]) => `${el} ${ns.length}`).join(' · ');
    const chips = atoms.slice(0, 60).map(n => `<button type="button" class="pdos-chip pdos-visual-chip" data-unpick="${n}" title="Remove ${label(n)}">${escapeHTML(label(n))}<span aria-hidden="true">×</span></button>`).join('');
    const open = this._pickedListOpen ? ' open' : '';
    list.innerHTML = `<small class="pdos-selection-note">${escapeHTML(summary)} · atoms ${escapeHTML(formatAtomRanges(atoms))}</small><details class="pdos-picked-chips"${open}><summary>Edit list</summary><div class="pdos-chip-list">${chips}${atoms.length > 60 ? `<small class="pdos-selection-note">+${atoms.length - 60} more</small>` : ''}</div></details>`;
    list.querySelector('details').addEventListener('toggle', event => { this._pickedListOpen = event.target.open; });
    list.querySelectorAll('[data-unpick]').forEach(button => button.addEventListener('click', () => {
      const n = Number(button.dataset.unpick);
      this.viewer?.setAtoms(this.viewer.getAtoms().filter(a => a !== n), true);
    }));
  }

  // ── Quick selectors (V3) ──────────────────────────────────────────────────
  _quickNote(id, text, tone = '') {
    const el = this.container.querySelector(id); if (!el) return;
    el.textContent = text; el.className = `pdos-quick-result ${tone}`;
  }

  /** Within X Å of atom(s): replace, add to or remove from the picks. */
  _selectNear(how) {
    if (!this.viewer || !this._visualReady()) return;
    try {
      const typed = this.container.querySelector('#pdos-near-centre').value.trim();
      const centres = typed ? parseAtomNumberSelection(typed) : this.viewer.getAtoms();
      if (!centres.length) throw new Error('Pick a centre atom on the structure first, or type its number.');
      const outside = centres.filter(n => n > this.structure.atomCount);
      if (outside.length) throw new Error(`The structure has ${this.structure.atomCount} atoms; there is no atom ${outside[0]}.`);
      const radius = Number(this.container.querySelector('#pdos-near-radius').value);
      const el = this.container.querySelector('#pdos-near-element').value;
      const include = this.container.querySelector('#pdos-near-include').checked;
      const found = atomsWithin(this.structure, centres, radius, { includeCentres: include, elements: el ? [el] : null });
      const pickable = new Set(this._pickableAtoms());
      const usable = found.filter(item => pickable.has(item.atomNumber));
      this.viewer.setAtoms(combinePicks(this.viewer.getAtoms(), usable.map(item => item.atomNumber), how), true);
      const label = n => `${this.structure.atoms[n - 1].el}${n}`;
      const others = usable.filter(item => item.distance > 0);
      const nearest = others.slice(0, 6).map(item => `${label(item.atomNumber)} ${item.distance.toFixed(2)} Å`).join(', ');
      const skipped = found.length - usable.length;
      const verb = { replace: 'Selected', add: 'Added', remove: 'Removed' }[how];
      this._quickNote('#pdos-near-result', `${verb} ${usable.length} atom${usable.length === 1 ? '' : 's'} within ${radius} Å of ${centres.length > 3 ? `${centres.length} atoms` : centres.map(label).join(', ')}${others.length ? ` — nearest: ${nearest}${others.length > 6 ? ' …' : ''}` : ' — no neighbours in range'}${skipped ? ` (${skipped} without PDOS files skipped)` : ''}.`);
    } catch (error) { this._quickNote('#pdos-near-result', error.message, 'bad'); }
  }

  /** Add every atom symmetry-equivalent to a picked atom (moyo, the spglib successor). */
  async _addEquivalent() {
    if (!this.viewer || !this._visualReady()) return;
    const picked = this.viewer.getAtoms();
    if (!picked.length) { this._quickNote('#pdos-sym-result', 'Pick one or more atoms first; their equivalent sites are then added.', 'bad'); return; }
    const tol = Number(this.container.querySelector('#pdos-sym-tol').value) || 0.1;
    this._quickNote('#pdos-sym-result', 'Finding the space group…');
    try {
      const key = `${this.structure.filename}|${this.structure.atomCount}|${tol}`;
      if (this._symmetry?.key !== key) {
        const [{ loadMoyo }, { analyzeCrystal }] = await Promise.all([import('../lib/builder/loaders.js'), import('../lib/builder/symmetry.js')]);
        await loadMoyo();
        this._symmetry = { key, data: analyzeCrystal(symmetryModel(this.structure), tol) };
      }
      const data = this._symmetry.data;
      const pickable = new Set(this._pickableAtoms());
      const all = equivalentAtomNumbers(data.orbits, picked);
      const usable = all.filter(n => pickable.has(n));
      const added = usable.filter(n => !picked.includes(n));
      this.viewer.setAtoms(combinePicks(picked, usable, 'add'), true);
      const group = `${data.hm} (No. ${data.number}), ${data.nOps} operations, tolerance ${tol} Å`;
      this._quickNote('#pdos-sym-result', added.length
        ? `${group}: added ${added.length} equivalent site${added.length === 1 ? '' : 's'}${all.length > usable.length ? ` (${all.length - usable.length} without PDOS files skipped)` : ''}.`
        : `${group}: the picked atoms have no other equivalent sites${data.number === 1 ? ' (no symmetry found — try a larger tolerance)' : ''}.`);
    } catch (error) { this._quickNote('#pdos-sym-result', error.message, 'bad'); }
  }

  _saveGroup() {
    if (!this.viewer) return;
    const atoms = this.viewer.getAtoms();
    const input = this.container.querySelector('#pdos-group-name');
    if (!atoms.length) { input.placeholder = 'Pick atoms first'; input.focus(); return; }
    const taken = new Set(this.groups.map(g => g.name));
    let name = input.value.trim() || `Group ${this.groups.length + 1}`;
    for (let k = 2; taken.has(name); k += 1) name = `${input.value.trim() || 'Group'} (${k})`;
    const colour = GROUP_COLOURS[this.groups.length % GROUP_COLOURS.length];
    this.groups.push({ id: `g${Date.now().toString(36)}${this.groups.length}`, name, atoms, colour, plot: true });
    input.value = '';
    this._renderGroups();
    this._autoAnalyse(60);
  }

  _renderGroups() {
    const host = this.container.querySelector('#pdos-group-list');
    if (!host) return;
    const count = this.container.querySelector('#pdos-group-count'); if (count) count.textContent = this.groups.length ? String(this.groups.length) : '';
    if (!this.groups.length) { host.innerHTML = '<small class="pdos-selection-note">No groups yet.</small>'; return; }
    host.innerHTML = this.groups.map(g => `<div class="pdos-group" data-group="${g.id}">
        <i class="pdos-group-swatch" style="background:${g.colour}" aria-hidden="true"></i>
        <div class="pdos-group-main"><input type="text" value="${escapeHTML(g.name)}" data-group-name aria-label="Group name" maxlength="40"><small>${g.atoms.length} atom${g.atoms.length === 1 ? '' : 's'} · ${escapeHTML(formatAtomRanges(g.atoms))}</small><label class="pdos-group-orb">orbitals <select data-group-orb title="Orbitals summed for this group (“as chosen” = the orbitals ticked in card 2)" aria-label="Orbitals of ${escapeHTML(g.name)}">${[['', 'as chosen'], ...this._orbitalNames().map(o => [o, o])].map(([v, t]) => `<option value="${escapeHTML(v)}" ${(g.orbitals?.join(',') || '') === v ? 'selected' : ''}>${escapeHTML(t)}</option>`).join('')}</select></label></div>
        <label class="pdos-group-plot" title="Draw this group's summed PDOS on the graph"><input type="checkbox" data-group-plot ${g.plot ? 'checked' : ''}> Plot</label>
        <button type="button" class="pdos-link" data-group-load title="Pick these atoms on the structure">Load</button>
        <button type="button" class="pdos-group-del" data-group-del title="Delete this group" aria-label="Delete ${escapeHTML(g.name)}">×</button>
      </div>`).join('');
    host.querySelectorAll('.pdos-group').forEach(row => {
      const g = this.groups.find(item => item.id === row.dataset.group);
      row.querySelector('[data-group-name]').addEventListener('change', event => { g.name = event.target.value.trim() || g.name; event.target.value = g.name; this._autoAnalyse(60); });
      row.querySelector('[data-group-plot]').addEventListener('change', event => { g.plot = event.target.checked; this._autoAnalyse(60); });
      row.querySelector('[data-group-orb]').addEventListener('change', event => { g.orbitals = event.target.value ? [event.target.value] : undefined; this._autoAnalyse(60); this._noteChange(); });
      row.addEventListener('mouseenter', () => this._highlightAtoms(g.atoms)); row.addEventListener('mouseleave', () => this._highlightAtoms(null));
      row.querySelector('[data-group-load]').addEventListener('click', () => {
        this.viewer?.setAtoms(g.atoms, true);
        if (this.selectionMode !== 'visual') { this.selectionMode = 'visual'; this.container.querySelector('#pdos-selection-mode').value = 'visual'; this._updateSelectionPanels(); }
      });
      row.querySelector('[data-group-del]').addEventListener('click', () => { this.groups = this.groups.filter(item => item !== g); this._renderGroups(); this._autoAnalyse(60); });
    });
  }

  _renderQuickElements() {
    this._renderRecipes();
    const host = this.container.querySelector('#pdos-quick-elements');
    const select = this.container.querySelector('#pdos-near-element');
    if (!host || !select) return;
    const counts = {};
    this._pickableAtoms().forEach(n => { const el = this.structure.atoms[n - 1].el; counts[el] = (counts[el] || 0) + 1; });
    const els = Object.keys(counts);
    host.innerHTML = els.length ? els.map(el => `<button type="button" class="pdos-chip pdos-visual-chip" data-quick-el="${escapeHTML(el)}" title="Pick all ${counts[el]} ${escapeHTML(el)} atoms with PDOS files">${escapeHTML(el)} <span>${counts[el]}</span></button>`).join('') : '<small class="pdos-selection-note">No atoms to pick.</small>';
    const current = select.value;
    select.innerHTML = '<option value="">any element</option>' + (this.structure?.speciesOrder || []).map(el => `<option value="${escapeHTML(el)}">${escapeHTML(el)}</option>`).join('');
    select.value = (this.structure?.speciesOrder || []).includes(current) ? current : '';
  }

  /** Orbital names present in the loaded files (s, p, d …). */
  _orbitalNames() {
    if (this._orbKey !== this.records.length) { this._orbKey = this.records.length; this._orbList = summarizePdosRecords(this.records).orbitals; }
    return this._orbList || [];
  }

  // ── Ease of use: one-click picks, group library, hover link, guide ─────────
  _bindHelpers() {
    const $ = sel => this.container.querySelector(sel);
    $('#pdos-glib-save').addEventListener('click', () => this._saveGroupLibrary());
    $('#pdos-glib-file').addEventListener('click', () => this._saveGroupFile());
    $('#pdos-glib-open').addEventListener('click', () => $('#pdos-glib-input').click());
    $('#pdos-glib-input').addEventListener('change', async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) this._loadGroupSet(await f.text().then(readGroupSetFile).catch(err => ({ error: err.message })), f.name); });
    $('#pdos-group-lib').addEventListener('toggle', () => this._renderGroupLibrary());
    $('#pdos-guide-btn').addEventListener('click', () => this._toggleGuide());
    let seen = true; try { seen = localStorage.getItem('padarthkhoj-pdos-guide-seen') === '1'; } catch { /* storage off */ }
    if (!seen) this._toggleGuide(true, true);
    // graph → structure: hovering a group / element curve lights up its atoms
    const canvas = $('#pdos-canvas');
    canvas.addEventListener('pointermove', e => {
      if (e.buttons || !this.result || !this._plotGeometry?.curves) return;
      const hit = this._curveAt(e); const key = hit?.base || '';
      if (key === (this._hoverCurve || '')) return;
      this._hoverCurve = key; this._highlightAtoms(hit?.atoms || null); this._emph = hit ? new Set([hit.base]) : null; this._draw();
    });
    canvas.addEventListener('pointerleave', () => { if (!this._hoverCurve) return; this._hoverCurve = ''; this._highlightAtoms(null); this._emph = null; this._draw(); });
  }

  /** The group / element curve under the pointer (within 8 px), with its atoms. */
  _curveAt(e) {
    const g = this._plotGeometry, rect = e.currentTarget.getBoundingClientRect(), x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (x < g.pad.l || x > g.pad.l + g.plotW || y < g.pad.t || y > g.pad.t + g.plotH) return null;
    const xs = this.result.energy, ev = g.xMin + (x - g.pad.l) / g.plotW * (g.xMax - g.xMin);
    let i = 0; for (let k = 1; k < xs.length; k += 1) if (Math.abs(xs[k] - ev) < Math.abs(xs[i] - ev)) i = k;
    const atomsOf = base => this.groupCurves.find(c => c.name === base)?.atomList || this.elementCurves.find(c => c.name === base)?.atomList || null;
    let best = null;
    for (const c of g.curves) {
      const atoms = atomsOf(c.base); if (!atoms) continue;
      const cy = g.pad.t + (g.yMax - c.values[i]) / (g.yMax - g.yMin) * g.plotH, d = Math.abs(cy - y);
      if (d < 8 && (!best || d < best.d)) best = { d, base: c.base, atoms };
    }
    return best;
  }

  /** Light up atoms on the structure (null = none). */
  _highlightAtoms(numbers) { this.viewer?.setHighlight?.(numbers && numbers.length ? numbers : null); }

  /** Structure → graph: hovering an atom makes its groups (and its element curve) stand out. */
  _onAtomHover(n) {
    const names = n ? [...this.groupCurves.filter(c => c.atomList?.includes(n)).map(c => c.name), ...this.elementCurves.filter(c => c.atomList?.includes(n)).map(c => c.name)] : [];
    const key = names.join('|'); if (key === (this._atomHoverKey || '')) return;
    this._atomHoverKey = key; this._emph = names.length ? new Set(names) : null; if (this.result) this._draw();
  }

  /** "M d + neighbours p": one chip per metal element present. */
  _renderRecipes() {
    const host = this.container.querySelector('#pdos-recipes'); if (!host) return;
    if (!this._visualReady()) { host.innerHTML = ''; return; }
    const pickable = new Set(this._pickableAtoms()), metals = [...new Set(this.structure.atoms.filter((a, i) => pickable.has(i + 1) && isMetalCentre(a.el)).map(a => a.el))];
    if (!metals.length) { host.innerHTML = ''; return; }
    const orbs = this._orbitalNames(), r = this._recipeR ?? 2.5;
    host.innerHTML = `<div class="pdos-label">One click <small>(two groups: the metal and its first neighbours)</small></div>
      <div class="pdos-chip-list">${metals.map(el => { const o = recipeOrbitals(el, orbs); return `<button type="button" class="pdos-chip pdos-visual-chip" data-recipe="${escapeHTML(el)}" title="Picks every ${escapeHTML(el)} atom and the atoms within ${r} Å, and saves them as two groups (${escapeHTML(el)} ${o.metal.join('') || 'chosen orbitals'}, neighbours ${o.neighbour.join('') || 'chosen orbitals'})">${escapeHTML(el)} ${o.metal.join('')} + neighbours ${o.neighbour.join('')}</button>`; }).join('')}
      <label class="pdos-recipe-r">within <input type="number" id="pdos-recipe-r" min="1" max="5" step="0.1" value="${r}"> Å</label></div>
      <small class="pdos-quick-result" id="pdos-recipe-result" aria-live="polite"></small>`;
    host.querySelector('#pdos-recipe-r').addEventListener('change', e => { this._recipeR = Math.min(5, Math.max(1, Number(e.target.value) || 2.5)); });
    host.querySelectorAll('[data-recipe]').forEach(b => b.addEventListener('click', () => this._runRecipe(b.dataset.recipe)));
  }
  _runRecipe(el) {
    const radius = this._recipeR ?? 2.5, pickable = this._pickableAtoms();
    const { centres, shell, elements } = metalShell(this.structure, el, pickable, radius, (c, rad) => atomsWithin(this.structure, c, rad, { includeCentres: false }));
    if (!centres.length) return;
    const o = recipeOrbitals(el, this._orbitalNames()), nName = `${el} neighbours`;
    this.groups = this.groups.filter(g => g.name !== el && g.name !== nName);
    const colour = k => GROUP_COLOURS[(this.groups.length + k) % GROUP_COLOURS.length];
    this.groups.push({ id: `g${Date.now().toString(36)}m`, name: el, atoms: centres, colour: colour(0), plot: true, orbitals: o.metal.length ? o.metal : undefined });
    if (shell.length) this.groups.push({ id: `g${Date.now().toString(36)}n`, name: nName, atoms: shell, colour: colour(1), plot: true, orbitals: o.neighbour.length ? o.neighbour : undefined });
    this.viewer?.setAtoms([...centres, ...shell], true);
    this._renderGroups(); this._autoAnalyse(60);
    this._quickNote('#pdos-recipe-result', `${centres.length} ${el} (${o.metal.join('') || 'chosen orbitals'}) + ${shell.length} neighbour${shell.length === 1 ? '' : 's'} within ${radius} Å${elements.length ? ` (${elements.join(', ')}; ${o.neighbour.join('') || 'chosen orbitals'})` : ''} saved as two groups and plotted.${shell.length ? '' : ' No neighbours found — try a larger distance.'}`);
  }

  _currentGroupSet(name) { return makeGroupSet(name, this.groups, this.structure); }
  _saveGroupLibrary() {
    const note = t => this._quickNote('#pdos-glib-result', t);
    if (!this.groups.length) { note('Save some groups first.'); return; }
    const name = (this.container.querySelector('#pdos-group-name').value.trim() || `${this.exportBase || 'groups'}`).slice(0, 60);
    const list = readGroupLibrary(globalThis.localStorage).filter(x => x.name !== name);
    list.unshift(this._currentGroupSet(name));
    note(writeGroupLibrary(globalThis.localStorage, list) ? `Saved “${name}” (${this.groups.length} group${this.groups.length === 1 ? '' : 's'}) to the library in this browser.` : 'The browser did not allow saving (storage full or off). Use “Save as file”.');
    this._renderGroupLibrary();
  }
  _saveGroupFile() {
    if (!this.groups.length) { this._quickNote('#pdos-glib-result', 'Save some groups first.'); return; }
    const blob = new Blob([groupSetFile(this._currentGroupSet(this.exportBase || 'groups'))], { type: 'application/json' });
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = `${this.exportBase || 'pdos'}_groups.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  _renderGroupLibrary() {
    const host = this.container.querySelector('#pdos-glib-list'); if (!host) return;
    const list = readGroupLibrary(globalThis.localStorage);
    if (!list.length) { host.innerHTML = '<small class="pdos-selection-note">Nothing saved yet.</small>'; return; }
    host.innerHTML = list.map((set, i) => { const fit = this._visualReady() ? checkGroupSet(set, this.structure) : { ok: false, problems: ['load the structure'] };
      return `<div class="pdos-glib-row"><div><b>${escapeHTML(set.name)}</b><small>${set.groups.length} group${set.groups.length === 1 ? '' : 's'} · ${escapeHTML(set.formula || '')} · ${escapeHTML(set.saved || '')}${fit.ok ? (fit.exact ? ' · ✓ fits' : ' · fits (other atom count)') : ` · ✕ ${escapeHTML(fit.problems[0] || '')}`}</small></div><button type="button" class="pdos-link" data-glib-load="${i}" ${fit.ok ? '' : 'disabled'}>Load</button><button type="button" class="pdos-group-del" data-glib-del="${i}" aria-label="Delete ${escapeHTML(set.name)}">×</button></div>`; }).join('');
    host.querySelectorAll('[data-glib-load]').forEach(b => b.addEventListener('click', () => this._loadGroupSet(list[Number(b.dataset.glibLoad)])));
    host.querySelectorAll('[data-glib-del]').forEach(b => b.addEventListener('click', () => { list.splice(Number(b.dataset.glibDel), 1); writeGroupLibrary(globalThis.localStorage, list); this._renderGroupLibrary(); }));
  }
  /** Add the groups of a saved set (same names are replaced); refused when the atoms do not fit this structure. */
  _loadGroupSet(set, from = '') {
    const note = (t, tone) => this._quickNote('#pdos-glib-result', t, tone);
    if (!set || set.error) { note(set?.error || 'Could not read the file.', 'bad'); return; }
    if (!this._visualReady()) { note('Load the structure first, so the atom numbers can be checked.', 'bad'); return; }
    const fit = checkGroupSet(set, this.structure);
    if (!fit.ok) { note(`Not loaded: ${fit.problems.join(' ')}`, 'bad'); return; }
    const pickable = new Set(this._pickableAtoms()), names = new Set(set.groups.map(g => g.name));
    this.groups = this.groups.filter(g => !names.has(g.name));
    set.groups.forEach((g, k) => this.groups.push({ id: `g${Date.now().toString(36)}${k}`, name: g.name, atoms: g.atoms.filter(n => pickable.has(n)), colour: g.colour || GROUP_COLOURS[(this.groups.length) % GROUP_COLOURS.length], plot: g.plot !== false, orbitals: g.orbitals?.length ? g.orbitals : undefined }));
    this.groups = this.groups.filter(g => g.atoms.length);
    this._renderGroups(); this._autoAnalyse(60); this._noteChange();
    note(`Loaded ${set.groups.length} group${set.groups.length === 1 ? '' : 's'} from “${set.name}”${from ? ` (${from})` : ''}${fit.exact ? '' : ' — the structure has a different atom count; the elements of every grouped atom match'}.`);
  }

  _toggleGuide(show, first = false) {
    const box = this.container.querySelector('#pdos-guide'); if (!box) return;
    const open = show ?? box.classList.contains('hidden');
    if (!open) { box.classList.add('hidden'); try { localStorage.setItem('padarthkhoj-pdos-guide-seen', '1'); } catch { /* storage off */ } return; }
    box.innerHTML = `<div class="pdos-guide-head"><strong>${first ? 'New here? Four steps' : 'How this page works'}</strong><button type="button" class="pdos-link" data-guide-close aria-label="Close the guide">Got it ×</button></div>
      <ol>${PDOS_GUIDE.map(([t, d]) => `<li><b>${escapeHTML(t)}</b> — ${escapeHTML(d)}</li>`).join('')}</ol>
      <details ${first ? '' : 'open'}><summary>Keyboard &amp; mouse</summary><table class="pdos-keys">${PDOS_SHORTCUTS.map(([k, d]) => `<tr><td><kbd>${escapeHTML(k)}</kbd></td><td>${escapeHTML(d)}</td></tr>`).join('')}</table></details>`;
    box.classList.remove('hidden');
    box.querySelector('[data-guide-close]').addEventListener('click', () => this._toggleGuide(false));
  }

  /** Hover card of one atom: label, position and its total PDOS. */
  _atomPreview(n) {
    const atom = this.structure?.atoms[n - 1];
    if (!atom) return null;
    const f = v => v.toFixed(3);
    const lines = [`x y z ${atom.cart.map(f).join('  ')} Å`, `frac ${atom.frac.map(f).join('  ')}`];
    let curve = null, zero = null;
    const store = this._pdosStore();
    const orbitals = store.byAtom.get(n);
    if (!orbitals) lines.push('No PDOS file for this atom');
    else {
      lines.push(`orbitals ${[...orbitals.keys()].sort().join(', ')}`);
      if (!this._previewCache.has(n)) {
        try {
          const records = [...orbitals.values()].flat();
          const sum = sumStoreRecords(store, records);
          this._previewCache.set(n, { curve: totalCurve(sum.energy, sum.channels), energy: sum.energy });
        } catch { this._previewCache.set(n, null); }
      }
      const cached = this._previewCache.get(n);
      if (cached) {
        curve = cached.curve;
        const ef = Number(this.container.querySelector('#pdos-fermi').value) || 0, e = cached.energy;
        if (ef >= e[0] && ef <= e[e.length - 1]) zero = (ef - e[0]) / (e[e.length - 1] - e[0]);
      }
    }
    const shown = this.atomValueMap?.get(n);
    if (Number.isFinite(shown)) lines.push(`${{ ef: 'DOS at E_ref', window: '∫ DOS in window', centre: 'band centre' }[this.colourBy] || 'value'}: ${shown.toFixed(3)}${this.colourBy === 'centre' ? ' eV' : ''}`);
    return { title: `${escapeHTML(atom.el)}${n} <em>atom ${n}${atom.label && !/^[A-Z][a-z]?\d+$/.test(atom.label) ? ` · ${escapeHTML(atom.label)}` : ''}</em>`, lines: lines.map(escapeHTML), curve, zero };
  }

  _pdosStore() {
    if (!this._store) this._store = createPdosStore(this.records);
    return this._store;
  }

  /** Redraw automatically whenever files or choices change (no separate Generate step). */
  _autoAnalyse(delay = 250) {
    clearTimeout(this._autoTimer);
    this._analysisPending = true;
    this._autoTimer = setTimeout(() => { this._analysisPending = false; if (this.records?.length) this._analyse(); }, delay);
  }

  _renderLoaded() {
    const summaryEl = this.container.querySelector('#pdos-file-summary');
    const list = this.container.querySelector('#pdos-file-list');
    const clear = this.container.querySelector('#pdos-clear');
    const hasAny = this.uploads.length || this.failures.length;
    clear.classList.toggle('hidden', !hasAny);
    const manage=this.container.querySelector('#pdos-manage-files');manage.classList.toggle('hidden',!hasAny);manage.innerHTML=`☰ ${this.filesExpanded?'Hide':'View'} uploaded files <b>${this.uploads.length+this.failures.length}</b>`;list.classList.toggle('compact-collapsed',!this.filesExpanded);
    const hasDoscar = this.uploads.some(upload => upload.sourceCode === 'VASP');
    this.container.querySelector('#pdos-vasp-name-wrap').classList.toggle('hidden', !hasDoscar);
    this.container.querySelector('#pdos-vasp-name').value = this.vaspMaterialName;
    summaryEl.innerHTML = `<strong>${this.uploads.length}</strong> file${this.uploads.length === 1 ? '' : 's'} recognized · ${this.records.length} orbital records${this.failures.length ? ` · <b class="pdos-error-text">${this.failures.length} rejected</b>` : ''}`;
    list.innerHTML = [
      ...this.uploads.map((upload, index) => `<div class="pdos-file ${upload.warning ? 'warn' : 'ok'}"><span>${upload.warning ? '⚠' : '✓'}</span><div><strong>${escapeHTML(upload.filename)}</strong><small>${escapeHTML(upload.sourceCode)}${upload.companionType === 'fermi' ? ` · E_F ${upload.fermiEnergy} eV` : upload.companionType ? ` · ${upload.atomCount} atoms · structure` : ` · ${upload.spinMode} · ${upload.recordCount} orbital records${Number.isFinite(upload.fermiEnergy) ? ` · EF ${upload.fermiEnergy} eV` : ''}`}</small>${upload.warning ? `<small class="pdos-upload-warning">${escapeHTML(upload.warning)}</small>` : ''}</div><button data-remove-upload="${index}" title="Remove">×</button></div>`),
      ...this.failures.map((failure, index) => `<div class="pdos-file bad"><span>!</span><div><strong>${escapeHTML(failure.filename)}</strong><small>${escapeHTML(failure.message)}</small></div><button data-remove-failure="${index}" title="Remove">×</button></div>`),
    ].join('');
    list.querySelectorAll('[data-remove-upload]').forEach(button => button.addEventListener('click', () => {
      const [removed] = this.uploads.splice(Number(button.dataset.removeUpload), 1);
      this._sources.delete(removed.filename);
      this.records = this.records.filter(record => record.sourceFilename !== removed.filename);
      this._store = null;
      if (removed.sourceCode === 'VASP') this.vaspMaterialName = '';
      if (removed.companionType === 'structure') { this.structure = null; this.visualAtoms.clear(); }
      this._previewCache.clear();
      this._applyStructure();
      this._renderLoaded();
      this._refreshViewer();
    }));
    list.querySelectorAll('[data-remove-failure]').forEach(button => button.addEventListener('click', () => {
      this.failures.splice(Number(button.dataset.removeFailure), 1); this._renderLoaded();
    }));
    const ready = this.records.length > 0;
    this.container.querySelector('#pdos-dropzone').classList.toggle('compact', Boolean(this.uploads.length));
    this.container.querySelector('#pdos-proj-save').disabled = !this.uploads.length;
    this.container.querySelector('#pdos-proj-save-light').disabled = !this.uploads.length;
    this.container.querySelector('#pdos-selection-card').classList.toggle('hidden', !ready);
    this.container.querySelector('#pdos-settings-card').classList.toggle('hidden', !ready);
    if (ready) this._renderSelectors();
  }

  _renderSelectors() {
    const summary = summarizePdosRecords(this.records);
    const knownSpecies = summary.species.filter(species => species !== 'Unknown');
    const currentAtoms = new Set(summary.atoms.map(atom => atom.atomNumber));
    if (!this.selectedAtoms.size) currentAtoms.forEach(atom => this.selectedAtoms.add(atom));
    this.selectedAtoms = new Set([...this.selectedAtoms].filter(atom => currentAtoms.has(atom)));
    const currentSpecies = new Set(knownSpecies);
    this.selectedSpecies = new Set([...this.selectedSpecies].filter(species => currentSpecies.has(species)));
    if (!this.selectedSpecies.size && knownSpecies.length) this.selectedSpecies.add(knownSpecies[0]);
    if (!this.selectedOrbitals.size) summary.orbitals.forEach(orbital => this.selectedOrbitals.add(orbital));
    this.selectedOrbitals = new Set([...this.selectedOrbitals].filter(orbital => summary.orbitals.includes(orbital)));

    const atoms = this.container.querySelector('#pdos-atoms');
    atoms.innerHTML = summary.atoms.map(atom => `<label class="pdos-chip"><input type="checkbox" value="${atom.atomNumber}" ${this.selectedAtoms.has(atom.atomNumber) ? 'checked' : ''}><span>${atom.atomNumber} · ${escapeHTML(atom.species)}</span></label>`).join('');
    atoms.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
      if (input.checked) this.selectedAtoms.add(Number(input.value)); else this.selectedAtoms.delete(Number(input.value));
    }));
    this.container.querySelectorAll('[data-atom-action]').forEach(button => button.onclick = () => {
      this.selectedAtoms.clear();
      if (button.dataset.atomAction === 'all') summary.atoms.forEach(atom => this.selectedAtoms.add(atom.atomNumber));
      this._renderSelectors();
    });
    const species = this.container.querySelector('#pdos-species');
    species.innerHTML = knownSpecies.length ? knownSpecies.map(name => `<label class="pdos-chip species"><input type="checkbox" value="${escapeHTML(name)}" ${this.selectedSpecies.has(name) ? 'checked' : ''}><span>${escapeHTML(name)}</span></label>`).join('') : '<small class="pdos-selection-note">Species labels are unavailable in DOSCAR alone. Use atom numbers.</small>';
    species.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
      if (input.checked) this.selectedSpecies.add(input.value); else this.selectedSpecies.delete(input.value);
    }));
    const orbitals = this.container.querySelector('#pdos-orbitals');
    orbitals.innerHTML = summary.orbitals.map(orbital => `<label class="pdos-chip orbital"><input type="checkbox" value="${orbital}" ${this.selectedOrbitals.has(orbital) ? 'checked' : ''}><span>${orbital}</span></label>`).join('');
    orbitals.querySelectorAll('input').forEach(input => input.addEventListener('change', () => {
      if (input.checked) this.selectedOrbitals.add(input.value); else this.selectedOrbitals.delete(input.value);
    }));
    this.container.querySelector('#pdos-selection-mode').value = this.selectionMode;
    this._syncCurveControls();
    this.container.querySelector('#pdos-selection-mode').querySelector('option[value="species"]').disabled = !knownSpecies.length;
    if (this.selectionMode === 'species' && !knownSpecies.length) {
      this.selectionMode = 'manual';
      this.container.querySelector('#pdos-selection-mode').value = 'manual';
    }
    this._updateSelectionPanels();
  }

  /** Components need m-resolved data; the spin choice only appears for spin-polarised data. */
  _syncCurveControls() {
    const mSplit = this.records.some(record => Object.keys(record.channels).some(name => !/^LDOS/.test(name) && name.replace(/_(?:up|down)$/, '') !== record.orbital));
    const box = this.container.querySelector('[data-curve="component"]');
    if (box) {
      box.disabled = !mSplit;
      if (!mSplit && this.curveSet.component) { this.curveSet.component = false; if (!this.curveSet.total && !this.curveSet.orbital) this.curveSet.total = true; }
      this.container.querySelectorAll('[data-curve]').forEach(input => { input.checked = Boolean(this.curveSet[input.dataset.curve]); });
      box.closest('label').title = mSplit ? 'm-resolved parts: px, py, pz, dxy, dyz …' : 'These files are only l-resolved (e.g. VASP LORBIT = 10): no px/py/pz split. Use LORBIT = 11 for components.';
    }
    const note = this.container.querySelector('#pdos-curve-note');
    if (note) note.textContent = mSplit ? '' : 'Components need m-resolved data (QE projwfc, or VASP LORBIT = 11).';
    const spin = this.records.some(record => record.spinMode === 'spin');
    this.container.querySelector('#pdos-spin-wrap')?.classList.toggle('hidden', !spin);
    const select = this.container.querySelector('#pdos-spin-view'); if (select) select.value = this.spinView;
    this._syncSeg(); this._syncQuickSmooth();
  }

  // ── Per-atom export (V5) ─────────────────────────────────────────────────
  /** Name of an atom in files and lists: N12 (structure or PDOS species), or atom12 when unknown. */
  _atomLabel(n) {
    const el = this.structure && this._visualReady() ? this.structure.atoms[n - 1]?.el : null;
    if (el) return `${el}${n}`;
    const species = this.records.find(record => record.atomNumber === n)?.species;
    const clean = species && species !== 'Unknown' ? species.replace(/[^A-Za-z].*$/, '') : '';
    return clean ? `${clean}${n}` : `atom${n}`;
  }

  /** Atoms of the current plot (picked / chosen atoms; in group compare, the groups' atoms). */
  _exportAtoms() { return [...(this.lastExportSelection?.selectedAtoms || [])]; }

  _openPerAtomExport() {
    if (!this.result) return;
    const atoms = this._exportAtoms();
    if (!atoms.length) return;
    const store = this._pdosStore();
    const ORDER = ['s', 'p', 'd', 'f'];
    const has = n => ORDER.filter(o => store.byAtom.get(n)?.has(o));
    const allOrbitals = ORDER.filter(o => atoms.some(n => store.byAtom.get(n)?.has(o)));
    const spinPolarised = this.records.some(record => record.spinMode === 'spin');
    const plan = new Map(atoms.map(n => [n, { include: true, orbitals: new Set(has(n).filter(o => this.selectedOrbitals.has(o))) }]));
    const esc = escapeHTML;
    const curveText = [this.curveSet.total && 'total', this.curveSet.orbital && 'each orbital', this.curveSet.component && 'components'].filter(Boolean).join(' + ');
    const spinText = spinPolarised ? { mirror: 'spin up and down', both: 'spin up and down', up: 'spin up only', down: 'spin down only', sum: 'up + down summed' }[this.spinView] : 'no spin';
    const fermi = Number(this.container.querySelector('#pdos-fermi').value) || 0;
    const wrap = document.createElement('div');
    wrap.className = 'pk-saveas pdos-peratom';
    wrap.innerHTML = `<div class="pk-saveas-win" role="dialog" aria-modal="true" aria-label="Export each atom">
      <header><b>Export each atom</b><span>${atoms.length} atom${atoms.length === 1 ? '' : 's'} · one CSV per atom${atoms.length > 1 ? ', in a ZIP' : ''}</span><button type="button" class="pk-saveas-x" title="Close (Esc)">×</button></header>
      <div class="pdos-peratom-body">
        <p class="pdos-peratom-note">Each file holds <b>${esc(curveText)}</b>, ${esc(spinText)}, energies minus E<sub>ref</sub> = ${fermi} eV — as set in cards 2 and 3. The DOS Plotter opens these files.</p>
        <div class="pdos-peratom-all">
          <span>For all atoms</span>
          ${allOrbitals.map(o => `<label class="pdos-peratom-orb"><input type="checkbox" data-all-orb="${o}" ${atoms.every(n => !store.byAtom.get(n)?.has(o) || plan.get(n).orbitals.has(o)) ? 'checked' : ''}> ${o}</label>`).join('')}
          <button type="button" class="pdos-link" data-apply-all>Apply to all</button>
          <button type="button" class="pdos-link" data-rows="all">Include all</button>
          <button type="button" class="pdos-link" data-rows="none">Include none</button>
        </div>
        <div class="pdos-peratom-table" role="table" aria-label="Atoms and orbitals">
          <div class="pdos-peratom-row head" role="row"><span role="columnheader"></span><span role="columnheader">Atom</span><span role="columnheader">Orbitals</span><span role="columnheader">File</span></div>
          ${atoms.map(n => `<div class="pdos-peratom-row" role="row" data-row="${n}">
            <span role="cell"><input type="checkbox" data-include aria-label="Export ${esc(this._atomLabel(n))}" checked></span>
            <span role="cell" class="pdos-peratom-atom">${esc(this._atomLabel(n))}</span>
            <span role="cell" class="pdos-peratom-orbs">${allOrbitals.map(o => (store.byAtom.get(n)?.has(o)
              ? `<label class="pdos-peratom-orb"><input type="checkbox" data-orb="${o}" ${plan.get(n).orbitals.has(o) ? 'checked' : ''}> ${o}</label>`
              : `<span class="pdos-peratom-orb off" title="No ${o} file for this atom">–</span>`)).join('')}</span>
            <span role="cell" class="pdos-peratom-file" data-file></span>
          </div>`).join('')}
        </div>
        <label class="pdos-check pdos-peratom-json"><input type="checkbox" data-json checked> Add <code>selection.json</code> — drop it on this page later to get the same atoms, orbitals, groups and settings back</label>
      </div>
      <footer><span class="pk-saveas-err" role="alert"></span><button type="button" class="pk-saveas-btn" data-cancel>Cancel</button><button type="button" class="pk-saveas-btn" data-send-dos title="Each atom becomes one dataset in the DOS Plotter; this page stays open">Send to DOS Plotter</button><button type="button" class="pk-saveas-btn pk-saveas-go" data-save>Save</button></footer>
    </div>`;
    document.body.appendChild(wrap);
    const $ = sel => wrap.querySelector(sel);
    // The 3D view is covered: stop drawing it so building the files is not slowed down.
    this.viewer?.setPaused(true);
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); this.viewer?.setPaused(false); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    $('.pk-saveas-x').addEventListener('click', close);
    $('[data-cancel]').addEventListener('click', close);
    wrap.addEventListener('pointerdown', e => { if (e.target === wrap) close(); });
    const ordered = set => ORDER.filter(o => set.has(o));
    const refresh = () => {
      let count = 0;
      wrap.querySelectorAll('[data-row]').forEach(row => {
        const n = Number(row.dataset.row), item = plan.get(n);
        row.querySelector('[data-include]').checked = item.include;
        row.querySelectorAll('[data-orb]').forEach(box => { box.checked = item.orbitals.has(box.dataset.orb); box.disabled = !item.include; });
        const ok = item.include && item.orbitals.size;
        row.classList.toggle('off', !ok);
        row.querySelector('[data-file]').textContent = ok ? perAtomFileName({ label: this._atomLabel(n), orbitals: ordered(item.orbitals), spinView: this.spinView, spinPolarised }) : item.include ? 'no orbital ticked' : 'not exported';
        if (ok) count += 1;
      });
      const json = $('[data-json]').checked;
      $('[data-save]').textContent = count === 1 && !json ? 'Save CSV' : `Save ZIP (${count} file${count === 1 ? '' : 's'}${json ? ' + selection.json' : ''})`;
      $('[data-save]').disabled = !count;
      $('[data-send-dos]').disabled = !count;
      $('.pk-saveas-err').textContent = count ? '' : 'Tick at least one atom with at least one orbital.';
    };
    wrap.addEventListener('change', e => {
      const row = e.target.closest('[data-row]');
      if (row) {
        const item = plan.get(Number(row.dataset.row));
        if (e.target.matches('[data-include]')) item.include = e.target.checked;
        if (e.target.matches('[data-orb]')) { if (e.target.checked) item.orbitals.add(e.target.dataset.orb); else item.orbitals.delete(e.target.dataset.orb); }
      }
      refresh();
    });
    $('[data-apply-all]').addEventListener('click', () => {
      const chosen = [...wrap.querySelectorAll('[data-all-orb]')].filter(b => b.checked).map(b => b.dataset.allOrb);
      plan.forEach((item, n) => { item.orbitals = new Set(chosen.filter(o => store.byAtom.get(n)?.has(o))); });
      refresh();
    });
    wrap.querySelectorAll('[data-rows]').forEach(b => b.addEventListener('click', () => { plan.forEach(item => { item.include = b.dataset.rows === 'all'; }); refresh(); }));
    const buildFiles = () => {
      const chosen = atoms.filter(n => plan.get(n).include && plan.get(n).orbitals.size).map(n => ({ atomNumber: n, label: this._atomLabel(n), orbitals: ordered(plan.get(n).orbitals) }));
      const sources = this.uploads.filter(u => !u.companionType).map(u => u.filename);
      const meta = { structure: this.structure && this._visualReady() ? this.structure.filename : undefined, 'PDOS files': sources.length > 3 ? `${sources.length} files (${sources[0]} …)` : sources.join(', ') };
      return buildPerAtomFiles(store, chosen, { fermiEnergy: fermi, curves: this.curveSet, spinView: this.spinView, toCsv: pdosResultToCsv, meta }).files;
    };
    $('[data-send-dos]').addEventListener('click', () => {
      try { sendToDosPlotter(buildFiles().map(f => ({ name: f.name, text: f.text }))); close(); } catch (error) { $('.pk-saveas-err').textContent = error.message; }
    });
    $('[data-save]').addEventListener('click', async () => {
      try {
        const chosen = atoms.filter(n => plan.get(n).include && plan.get(n).orbitals.size).map(n => ({ atomNumber: n, label: this._atomLabel(n), orbitals: ordered(plan.get(n).orbitals) }));
        const sources = this.uploads.filter(u => !u.companionType).map(u => u.filename);
        const meta = { structure: this.structure && this._visualReady() ? this.structure.filename : undefined, 'PDOS files': sources.length > 3 ? `${sources.length} files (${sources[0]} …)` : sources.join(', ') };
        const { files } = buildPerAtomFiles(store, chosen, { fermiEnergy: fermi, curves: this.curveSet, spinView: this.spinView, toCsv: pdosResultToCsv, meta });
        const json = $('[data-json]').checked;
        if (files.length === 1 && !json) downloadText(files[0].text, files[0].name, 'text/csv');
        else {
          const { default: JSZip } = await import('jszip');
          const zip = new JSZip();
          files.forEach(f => zip.file(f.name, f.text));
          if (json) {
            const manifest = selectionManifest({ structure: this._visualReady() ? this.structure : null, sources, fermiEnergy: fermi, curves: this.curveSet, spinView: this.spinView, plan: chosen, picked: this.selectionMode === 'visual' ? [...this.visualAtoms] : chosen.map(c => c.atomNumber), groups: this.groups });
            zip.file('selection.json', JSON.stringify(manifest, null, 2));
          }
          const blob = await zip.generateAsync({ type: 'blob' });
          const url = URL.createObjectURL(blob), a = document.createElement('a');
          a.href = url; a.download = `${this.exportBase.replace(/_pdos$/, '')}_per_atom.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
        }
        close();
      } catch (error) { $('.pk-saveas-err').textContent = error.message; }
    });
    refresh();
    $('[data-save]').focus();
    return wrap;
  }

  /** selection.json dropped on the page: picks, groups, orbitals, curves, spin and E_ref come back. */
  _applySelection({ name, data }) {
    const notes = [];
    if (data.structure && this.structure && (data.structure.atomCount !== this.structure.atomCount || data.structure.formula !== this.structure.formula)) {
      notes.push(`saved for ${data.structure.formula} (${data.structure.atomCount} atoms), but the loaded structure is ${this.structure.formula} (${this.structure.atomCount} atoms)`);
    }
    this.curveSet = { ...data.curves };
    this.spinView = data.spinView;
    this.container.querySelector('#pdos-fermi').value = String(data.fermiEnergy);
    const orbitals = new Set(data.atoms.flatMap(a => a.orbitals));
    if (orbitals.size) this.selectedOrbitals = orbitals;
    if (this.structure && this._visualReady()) {
      const n = this.structure.atomCount;
      const keep = list => list.filter(a => a <= n);
      this.groups = data.groups.map((g, i) => ({ id: `g${Date.now().toString(36)}${i}`, name: g.name, atoms: keep(g.atoms), colour: g.colour || GROUP_COLOURS[i % GROUP_COLOURS.length], plot: g.plot })).filter(g => g.atoms.length);
      this.viewer?.setAtoms(keep(data.picked));
      this.visualAtoms = new Set(this.viewer ? this.viewer.getAtoms() : keep(data.picked));
      this.selectionMode = 'visual';
    } else {
      this.selectedAtoms = new Set(data.picked);
      this.selectionMode = 'detected';
      if (data.groups.length) notes.push('groups need the matching structure');
    }
    this._renderLoaded();
    this.container.querySelector('#pdos-selection-mode').value = this.selectionMode;
    this._updateSelectionPanels();
    this._renderVisualPanel();
    import('../lib/notify.js').then(({ showMessage }) => showMessage(`${name}: ${data.picked.length} atoms${data.groups.length ? `, ${data.groups.length} group${data.groups.length === 1 ? '' : 's'}` : ''} restored${notes.length ? ` — note: ${notes.join('; ')}` : ''}.`, notes.length ? 'warning' : 'success'));
  }

  // ── Undo / redo and project files ─────────────────────────────────────────
  /** Everything the user set on this page (not the data itself). */
  _pdosState() {
    const q = sel => this.container.querySelector(sel);
    const sorted = set => [...set].sort((a, b) => a - b);
    return {
      selection: { mode: this.selectionMode, picked: sorted(this.visualAtoms), atoms: sorted(this.selectedAtoms), species: [...this.selectedSpecies].sort(), manual: q('#pdos-manual-atoms').value },
      orbitals: [...this.selectedOrbitals].sort(), curves: { ...this.curveSet }, spinView: this.spinView, fermi: q('#pdos-fermi').value,
      groups: this.groups.map(g => ({ id: g.id, name: g.name, atoms: [...g.atoms], colour: g.colour, plot: g.plot, ...(g.orbitals?.length ? { orbitals: [...g.orbitals] } : {}) })),
      diff: { ...this.diff }, band: { ...this.band }, analysis: { ...this.analysis },
      view: {
        colourBy: this.colourBy, colourDelta: this.colourDelta, supercell: q('#pdos-supercell').value, labels: q('#pdos-labels').value,
        structureCollapsed: this.structureCollapsed, palette: q('#pdos-palette').value, hidden: [...this.hiddenChannels].sort(),
        colours: [...this.channelColors.entries()].filter(([name]) => this._userColours.has(name)), range: this.viewRange ? { min: this.viewRange.min, max: this.viewRange.max } : null,
      },
      vaspName: this.vaspMaterialName,
    };
  }

  /** ✦ Assistant: what may be changed here, and applying the checked changes (one undo step). */
  assistantSpec() { return pdosAssistantSpec(this); }
  assistantApply(changes) { return pdosAssistantApply(this, changes); }

  /** Put the page back into a saved state (undo/redo, projects). The data files stay as loaded. */
  _restoreState(raw) {
    const st = cleanPdosState(raw), q = sel => this.container.querySelector(sel);
    this._restoring = true;
    try {
      clearTimeout(this._autoTimer); this._analysisPending = false;
      this.selectedAtoms = new Set(st.selection.atoms); this.selectedSpecies = new Set(st.selection.species);
      if (st.orbitals.length) this.selectedOrbitals = new Set(st.orbitals);
      q('#pdos-manual-atoms').value = st.selection.manual;
      this.curveSet = { ...st.curves }; this.spinView = st.spinView; q('#pdos-fermi').value = st.fermi;
      this.groups = st.groups.map(g => ({ ...g, atoms: [...g.atoms] }));
      this.diff = { ...st.diff }; this.band = { ...st.band }; this.analysis = { ...st.analysis };
      this.colourBy = st.view.colourBy; this.colourDelta = st.view.colourDelta;
      this.structureCollapsed = st.view.structureCollapsed; this.vaspMaterialName = st.vaspName;
      this.channelColors = new Map(st.view.colours); this._userColours = new Set(st.view.colours.map(([name]) => name));
      q('#pdos-colour-by').value = this.colourBy; q('#pdos-colour-delta').value = String(this.colourDelta);
      q('#pdos-colour-delta-wrap').classList.toggle('hidden', this.colourBy !== 'ef');
      q('#pdos-labels').value = st.view.labels; this.viewer?.setLabelMode(st.view.labels);
      if (q('#pdos-supercell').value !== st.view.supercell) {
        q('#pdos-supercell').value = st.view.supercell; this.supercell = parseSupercell(st.view.supercell);
        if (this.viewer && this.structure) this.viewer.setStructure(this.structure, this.supercell);
      }
      const palette = q('#pdos-palette');
      if ([...palette.options].some(o => o.value === st.view.palette)) { if (st.view.palette === 'custom') palette.querySelector('option[value="custom"]').disabled = false; palette.value = st.view.palette; }
      q('#pdos-band-window').value = this.band.window; q('#pdos-band-min').value = String(this.band.eMin); q('#pdos-band-max').value = String(this.band.eMax);
      q('#pdos-band-mark').checked = this.band.mark; q('#pdos-band-custom').classList.toggle('hidden', this.band.window !== 'custom');
      q('#pdos-diff-per-atom').checked = this.diff.perAtom; q('#pdos-diff-show').checked = this.diff.show;
      this._analysisPanel?.sync(); this._syncQuickSmooth();
      this.selectionMode = st.selection.mode === 'visual' && !this._visualReady() ? 'all' : st.selection.mode;
      if (this.viewer && this._visualReady()) {
        const pickable = new Set(this._pickableAtoms());
        this.viewer.setAtoms(st.selection.picked.filter(n => pickable.has(n)));
        this.visualAtoms = new Set(this.viewer.getAtoms());
      } else this.visualAtoms = new Set(st.selection.picked);
      this._renderLoaded();
      q('#pdos-selection-mode').value = this.selectionMode;
      this._updateSelectionPanels(); this._syncStructurePane(); this._renderVisualPanel();
      this._keepView = { hidden: st.view.hidden, range: st.view.range };
      if (this.records.length) this._analyse();
      this._keepView = null;
      this._renderBandTable(); this._applyAtomColours();
    } finally { this._keepView = null; this._restoring = false; }
  }

  _projectBase() {
    const structure = this.structure?.filename?.replace(/\.[^.]+$/, '');
    const first = this.uploads.find(u => !u.companionType)?.filename?.replace(/\.pdos_.*$|\.[^.]+$/, '');
    return (this.vaspMaterialName || structure || first || 'pdos').replace(/[^\w.-]+/g, '_') + '_pdos_project';
  }

  /** withData: one .pkpdos ZIP holding the data files; otherwise a small .pkpdos.json (settings only). */
  async _saveProject(withData) {
    if (!this.uploads.length) return;
    const { showMessage } = await import('../lib/notify.js');
    const state = this._pdosState(), names = this.uploads.map(u => u.filename), base = this._projectBase();
    const save = (blob, name) => { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500); };
    try {
      if (withData) {
        showMessage(`Packing ${names.length} files…`, 'info');
        this.viewer?.setPaused?.(true);
        const files = await Promise.all(names.map(async name => {
          const src = this._sources.get(name);
          if (!src) throw new Error(`${name} is no longer available; load it again.`);
          return { name, text: typeof src === 'string' ? src : await src.text() };
        }));
        const { default: JSZip } = await import('jszip');
        const blob = await buildPdosProjectZip(JSZip, state, files);
        save(blob, `${base}${PDOS_ZIP_EXT}`);
        showMessage(`Saved ${base}${PDOS_ZIP_EXT}: settings and ${files.length} data file${files.length === 1 ? '' : 's'} (${(blob.size / 1048576).toFixed(1)} MB).`, 'success');
      } else {
        save(new Blob([buildPdosProjectJson(state, names)], { type: 'application/json' }), `${base}.pkpdos.json`);
        showMessage(`Saved ${base}.pkpdos.json (settings only — the ${names.length} data files are loaded again when it is opened).`, 'success');
      }
    } catch (error) { showMessage(`Could not save the project: ${error.message}`, 'error'); }
    finally { this.viewer?.setPaused?.(false); }
  }

  async _openProject(file) {
    const { showMessage } = await import('../lib/notify.js');
    let project;
    try {
      const { default: JSZip } = await import('jszip');
      project = await readPdosProject(JSZip, new Uint8Array(await file.arrayBuffer()));
    } catch (error) { showMessage(`${file.name}: ${error.message}`, 'error'); return; }
    if (project.files) {
      this._clear();
      this._pendingState = { state: project.state, names: project.fileNames, label: file.name };
      await this._loadFiles(project.files.map(f => ({ name: f.name, text: async () => f.text })));
      return;
    }
    if (this.records.length) {
      this._restoreState(project.state); this.undo.reset();
      const have = new Set(this.uploads.map(u => u.filename)), missing = project.fileNames.filter(n => !have.has(n));
      showMessage(`${file.name}: settings applied${missing.length ? ` — not loaded: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''}` : ''}.`, missing.length ? 'warning' : 'success');
    } else {
      this._pendingState = { state: project.state, names: project.fileNames, label: file.name };
      showMessage(`${file.name}: settings read. Now load its ${project.fileNames.length} data files (${project.fileNames.slice(0, 2).join(', ')}${project.fileNames.length > 2 ? ' …' : ''}); the settings are applied to them.`, 'info');
    }
  }

  // ── Band analysis (V6) ───────────────────────────────────────────────────
  /** The moments window (eV, relative to E_ref). */
  _bandWindow() {
    const w = this.band.window;
    if (w === 'occupied') return { eMin: -Infinity, eMax: 0, label: 'up to E_ref' };
    if (w === 'int') return this.analysis.intEnabled ? { eMin: this.analysis.intMin, eMax: this.analysis.intMax, label: `${this.analysis.intMin} to ${this.analysis.intMax} eV (integration window)` } : { eMin: -Infinity, eMax: Infinity, label: 'whole range (the integration window is off)' };
    if (w === 'custom') return { eMin: Math.min(this.band.eMin, this.band.eMax), eMax: Math.max(this.band.eMin, this.band.eMax), label: `${Math.min(this.band.eMin, this.band.eMax)} to ${Math.max(this.band.eMin, this.band.eMax)} eV` };
    return { eMin: -Infinity, eMax: Infinity, label: 'whole range' };
  }

  /** Sections of the band table: the plotted atoms, then each plotted group. */
  _bandSections() {
    if (!this.result) return [];
    const window = this._bandWindow(), sections = [];
    if (!this.groupsOnly) sections.push({ name: 'Plotted atoms', rows: bandRows(this.result, window) });
    this.groupCurves.forEach(g => { if (g.resolved) sections.push({ name: `Group: ${g.name}`, colour: g.colour, rows: bandRows(g.resolved, window) }); });
    return sections;
  }

  /** One centre line per orbital or component curve shown (both spins together when spin-polarised). */
  _bandMarks() {
    if (!this.result) return [];
    const rows = bandRows(this.result, this._bandWindow());
    const marks = [];
    const bases = [...new Set(rows.map(r => r.curve))].filter(base => base !== 'total');
    for (const base of bases) {
      const row = rows.find(r => r.curve === base && (r.spin === 'both' || r.spin === null)) || rows.find(r => r.curve === base);
      if (!row || row.centre === null) continue;
      const names = [base, `${base}_up`, `${base}_down`];
      if (names.every(n => !this.result.channels[n] || this.hiddenChannels.has(n))) continue;
      marks.push({ curve: base, centre: row.centre, colour: this.channelColors.get(`${base}_up`) || this.channelColors.get(base) || '#888' });
    }
    return marks;
  }

  _renderBandTable() {
    const host = this.container.querySelector('#pdos-band-table');
    if (!host) return;
    const sections = this._bandSections();
    if (!sections.length) { host.innerHTML = ''; return; }
    const f = (v, d = 3) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(d));
    const spinText = s => ({ up: '↑', down: '↓', both: '↑+↓' }[s] || '');
    host.innerHTML = `<small class="pdos-selection-note">Window: ${escapeHTML(this._bandWindow().label)}</small><table><thead><tr><th>Curve</th><th>ε (eV)</th><th>W (eV)</th><th>∫ρ</th><th>∫ ≤ E<sub>ref</sub></th><th>filled</th></tr></thead><tbody>${sections.map(sec => `
      <tr class="pdos-band-sec"><td colspan="6">${sec.colour ? `<i style="background:${sec.colour}"></i>` : ''}${escapeHTML(sec.name)}</td></tr>
      ${sec.rows.map(r => `<tr class="${r.spin === 'both' || r.curve === 'total' ? 'strong' : ''}"><td>${escapeHTML(r.curve)} ${spinText(r.spin)}</td><td>${f(r.centre)}</td><td>${f(r.width)}</td><td>${f(r.area)}</td><td>${f(r.below)}</td><td>${r.filling === null ? '—' : `${(100 * r.filling).toFixed(1)}%`}</td></tr>`).join('')}`).join('')}</tbody></table>`;
    // Difference selectors follow the groups
    const opts = this.groups.map(g => `<option value="${g.id}">${escapeHTML(g.name)}</option>`).join('');
    const a = this.container.querySelector('#pdos-diff-a'), b = this.container.querySelector('#pdos-diff-b');
    a.innerHTML = opts; b.innerHTML = opts;
    if (!this.groups.some(g => g.id === this.diff.a)) this.diff.a = this.groups[0]?.id || '';
    if (!this.groups.some(g => g.id === this.diff.b) || this.diff.b === this.diff.a) this.diff.b = this.groups.find(g => g.id !== this.diff.a)?.id || '';
    a.value = this.diff.a; b.value = this.diff.b;
    const enough = this.groups.length >= 2 && this._visualReady();
    [a, b, this.container.querySelector('#pdos-diff-per-atom'), this.container.querySelector('#pdos-diff-show')].forEach(el => { el.disabled = !enough; });
    this.container.querySelector('#pdos-diff-show').checked = this.diff.show && enough;
    const note = this.container.querySelector('#pdos-diff-note');
    note.textContent = !this._visualReady() ? 'Needs a matching structure and saved groups (card 2 → On structure → Groups).'
      : this.groups.length < 2 ? 'Save at least two groups (card 2 → On structure → Groups) to compare them.'
        : this.diffCurve ? `Drawn: ${this.diffCurve.name}, summed over the ticked orbitals.` : '';
  }

  _exportBandTable() {
    const sections = this._bandSections(); if (!sections.length) return;
    const fermi = Number(this.container.querySelector('#pdos-fermi').value) || 0;
    const lines = [
      `# band moments · window: ${this._bandWindow().label} · energies relative to E_ref = ${fermi} eV · orbitals ${[...this.selectedOrbitals].sort().join(' ')}`,
      'section,curve,spin,centre_eV,width_eV,integral_states,integral_below_Eref,filling_fraction',
      ...sections.flatMap(sec => sec.rows.map(r => [sec.name, r.curve, r.spin || '', r.centre ?? '', r.width ?? '', r.area, r.below, r.filling ?? ''].map(v => (/[,"]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(','))),
    ];
    downloadText(`${lines.join('\n')}\n`, `${this.exportBase}_band_moments.csv`, 'text/csv');
  }

  /** Colour the 3D atoms by DOS at E_ref, ∫DOS in the window or the band centre (chosen orbitals, both spins). */
  _applyAtomColours() {
    const bar = this.container.querySelector('#pdos-colourbar');
    if (!this.viewer) return;
    if (this.colourBy === 'element' || !this._visualReady() || !this.records.length || !this.selectedOrbitals.size) {
      this.viewer.setAtomColours(null); bar?.classList.add('hidden'); this.atomValueMap = null; return;
    }
    const fermi = Number(this.container.querySelector('#pdos-fermi').value) || 0;
    const win = this._bandWindow();
    const mode = this.colourBy === 'ef' ? { kind: 'ef', delta: this.colourDelta } : { kind: this.colourBy, eMin: win.eMin, eMax: win.eMax };
    let values;
    try { values = atomValues(this._pdosStore(), this._pickableAtoms(), this.selectedOrbitals, { fermiEnergy: fermi, mode }); } catch { values = new Map(); }
    this.atomValueMap = values;
    const list = [...values.values()];
    if (!list.length) { this.viewer.setAtomColours(new Map()); bar?.classList.add('hidden'); return; }
    let lo = Math.min(...list), hi = Math.max(...list);
    if (hi - lo < 1e-12) { lo -= 0.5; hi += 0.5; }
    const dark = !document.documentElement.classList.contains('light-mode');
    this.viewer.setAtomColours(new Map([...values].map(([n, v]) => [n, rampColour((v - lo) / (hi - lo), dark)])));
    const title = { ef: `DOS at E_ref (± ${this.colourDelta} eV), states/eV`, window: `∫ DOS, ${win.label}`, centre: `Band centre (eV), ${win.label}` }[this.colourBy];
    const fmt = v => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toPrecision(2));
    bar.innerHTML = `<b>${escapeHTML(title)}</b><span class="pdos-colourbar-ramp" style="background:linear-gradient(90deg, ${rampStops(dark).join(', ')})"></span><span class="pdos-colourbar-ends"><span>${fmt(lo)}</span><span>${fmt(hi)}</span></span><small>${values.size} atoms · orbitals ${[...this.selectedOrbitals].sort().join(', ')} · grey = no PDOS · picked atoms drawn larger</small>`;
    bar.classList.remove('hidden');
  }

  /** The cumulative CSV with its # header (title, facts, legend labels) — Download CSV, Data Plotter, DOS Plotter. */
  _exportText() {
    const data = this._exportData();
    const atoms = this._exportAtoms();
    const orbitals = [...this.selectedOrbitals].sort((a, b) => 'spdf'.indexOf(a) - 'spdf'.indexOf(b));
    const names = {};
    this.groupCurves.forEach(g => { names[`${this.groupsOnly ? '' : 'group_'}${safeColumnName(g.name)}`] = g.name; });
    if (this.diffCurve) names[this.diffCurve.column] = this.diffCurve.name;
    const elementOf = n => (this.structure && this._visualReady() ? this.structure.atoms[n - 1]?.el : this.records.find(r => r.atomNumber === n)?.species?.replace(/[^A-Za-z].*$/, '')) || '';
    const title = this.groupsOnly
      ? `Groups: ${this.groupCurves.map(g => g.name).join(' vs ')} · ${orbitals.join(', ')}`
      : `${atomsTitle(atoms.map(n => this._atomLabel(n)), atoms.map(elementOf))} · ${orbitals.join(', ')}`;
    const ranges = formatAtomRanges(atoms);
    const sources = this.uploads.filter(u => !u.companionType).map(u => u.filename);
    const spinPolarised = this.records.some(r => r.spinMode === 'spin');
    const header = pdosCsvHeader({
      title,
      facts: {
        atoms: ranges.length > 300 ? `${atoms.length} atoms (${ranges.slice(0, 280)} …)` : ranges,
        orbitals,
        curves: Object.keys(this.curveSet).filter(k => this.curveSet[k]),
        spin: spinPolarised ? this.spinView : 'not spin-polarised',
        'energy reference subtracted (eV)': Number(this.container.querySelector('#pdos-fermi').value) || 0,
        groups: this.groupCurves.map(g => `${g.name} (${g.atoms} atoms)`),
        difference: this.diffCurve?.name,
        structure: this.structure && this._visualReady() ? this.structure.filename : undefined,
        'PDOS files': sources.length > 3 ? `${sources.length} files (${sources[0]} …)` : sources.join(', '),
      },
      columns: Object.keys(data.channels),
      names,
    });
    return `${header}\n${pdosResultToCsv(data)}`;
  }

  /** What Download CSV / Data Plotter get: the plotted curves (+ ticked groups), as displayed for spin. */
  _exportData() {
    const energy = this.result.energy, channels = {};
    if (!this.groupsOnly) Object.assign(channels, this.result.channels);
    for (const g of this.groupCurves) {
      const name = `${this.groupsOnly ? '' : 'group_'}${safeColumnName(g.name)}`;
      this._spinParts(g).forEach(part => { channels[`${name}${part.suffix}`] = part.data; });
    }
    if (this.diffCurve) this._spinParts(this.diffCurve).forEach(part => { channels[`${this.diffCurve.column}${part.suffix}`] = part.data; });
    return { energy, channels };
  }

  /** Up/down parts of a summed curve ({values, up, down}) for the chosen spin view; sign −1 = drawn below zero. */
  _spinParts(curve) {
    if (!curve.up) return [{ suffix: '', label: '', data: curve.values, sign: 1 }];
    switch (this.spinView) {
      case 'up': return [{ suffix: '_up', label: ' (up)', data: curve.up, sign: 1 }];
      case 'down': return [{ suffix: '_down', label: ' (down)', data: curve.down, sign: 1 }];
      case 'sum': return [{ suffix: '', label: '', data: curve.values, sign: 1 }];
      case 'both': return [{ suffix: '_up', label: ' (up)', data: curve.up, sign: 1 }, { suffix: '_down', label: ' (down)', data: curve.down, sign: 1 }];
      default: return [{ suffix: '_up', label: ' (up)', data: curve.up, sign: 1 }, { suffix: '_down', label: ' (down)', data: curve.down, sign: -1 }];
    }
  }

  _updateSelectionPanels() {
    this.container.querySelector('#pdos-species-panel').classList.toggle('hidden', this.selectionMode !== 'species');
    this.container.querySelector('#pdos-manual-panel').classList.toggle('hidden', this.selectionMode !== 'manual');
    this.container.querySelector('#pdos-detected-panel').classList.toggle('hidden', this.selectionMode !== 'detected');
    this.container.querySelector('#pdos-visual-panel').classList.toggle('hidden', this.selectionMode !== 'visual');
    this._syncSeg();
  }

  /** Segmented buttons follow the hidden selects (source and spin), including disabled choices. */
  _syncSeg() {
    const mode = this.container.querySelector('#pdos-selection-mode');
    this.container.querySelectorAll('#pdos-source-seg [data-source]').forEach(b => {
      const option = mode.querySelector(`option[value="${b.dataset.source}"]`);
      b.disabled = Boolean(option?.disabled); b.hidden = Boolean(option?.hidden);
      const on = b.dataset.source === this.selectionMode;
      b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on));
    });
    this.container.querySelectorAll('#pdos-spin-seg [data-spin]').forEach(b => {
      const on = b.dataset.spin === this.spinView;
      b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on));
    });
  }

  _showTab(kind, id) {
    const tabs = this.container.querySelectorAll(`[data-${kind}tab]`), panels = this.container.querySelectorAll(`[data-${kind}panel]`);
    tabs.forEach(t => { const on = t.dataset[`${kind}tab`] === id; t.setAttribute('aria-selected', String(on)); t.classList.toggle('active', on); });
    panels.forEach(p => { p.hidden = p.dataset[`${kind}panel`] !== id; });
    if (kind === 'q') this.quickTab = id; else this.analyseTab = id;
  }

  _syncQuickSmooth() {
    const m = this.analysis.smoothMethod, broad = m === 'gaussian' || m === 'lorentzian';
    const slider = this.container.querySelector('#pdos-sigma'); if (!slider) return;
    const sigma = broad ? this.analysis.smoothSigma : 0;
    if (document.activeElement !== slider) slider.value = String(sigma);
    slider.disabled = m === 'savgol' || m === 'average';
    this.container.querySelector('#pdos-sigma-out').textContent = slider.disabled ? '—' : sigma > 0 ? `${Number(sigma).toFixed(2)} eV` : 'off';
    this.container.querySelector('#pdos-sigma-note').textContent = slider.disabled
      ? `${m === 'savgol' ? 'Savitzky–Golay' : 'Adjacent averaging'} is on — change it in card 4 → Smooth + ∫.`
      : `${m === 'lorentzian' ? 'Lorentzian' : 'Gaussian'} broadening · more options in card 4 → Smooth + ∫.`;
  }

  _resolveSelectedAtoms() {
    const available = new Set(this.records.map(record => record.atomNumber));
    if (this.selectionMode === 'all') return available;
    if (this.selectionMode === 'visual') {
      if (!this._visualReady()) throw new Error('Picking on the structure is off: the structure does not match the PDOS data.');
      return new Set([...this.visualAtoms].filter(n => available.has(n)));
    }
    if (this.selectionMode === 'species') {
      if (!this.selectedSpecies.size) throw new Error('Select at least one species');
      return new Set(this.records.filter(record => this.selectedSpecies.has(record.species)).map(record => record.atomNumber));
    }
    if (this.selectionMode === 'manual') {
      const requested = parseAtomNumberSelection(this.container.querySelector('#pdos-manual-atoms').value);
      const missing = requested.filter(number => !available.has(number));
      if (missing.length) throw new Error(`Atom numbers not found in uploaded PDOS files: ${missing.join(', ')}`);
      return new Set(requested);
    }
    if (!this.selectedAtoms.size) throw new Error('Select at least one atom');
    return new Set(this.selectedAtoms);
  }

  _analyse() {
    try { this._analyseNow(); } finally { this._noteChange(); }
  }

  _analyseNow() {
    try {
      let selectedAtoms = this._resolveSelectedAtoms();
      const plotted = this._visualReady() ? this.groups.filter(g => g.plot) : [];
      this.groupsOnly = false;
      if (this.selectionMode === 'visual' && !selectedAtoms.size) {
        if (!plotted.length) { this._showHint('Pick atoms on the structure', 'Click atoms in the structure view above, or Shift-drag a box. The plot sums the picked atoms.'); return; }
        // Nothing picked but groups are ticked: compare the groups alone.
        const available = new Set(this.records.map(record => record.atomNumber));
        selectedAtoms = new Set(plotted.flatMap(g => g.atoms).filter(n => available.has(n)));
        this.groupsOnly = true;
      }
      if (!this.selectedOrbitals.size) throw new Error('Select at least one orbital');
      const store = this._pdosStore();
      const selected = selectStoreRecords(store, selectedAtoms, this.selectedOrbitals);
      const fermiEnergy = Number(this.container.querySelector('#pdos-fermi').value);
      if (!Number.isFinite(fermiEnergy)) throw new Error('Enter a valid energy reference');
      const spin = this.spinView === 'mirror' || this.spinView === 'both' ? 'both' : this.spinView;
      this.result = resolvePdosChannels(store, selected, { fermiEnergy, curves: this.curveSet, spin });
      const species = [...new Set(selected.map(record => record.species))].filter(name => name && name !== 'Unknown').sort();
      this.elementCurves = species.map(name => { const recs = selected.filter(record => record.species === name), sum = sumStoreRecords(store, recs, { fermiEnergy }); return { name, atomList: [...new Set(recs.map(r => r.atomNumber))].filter(Number.isFinite), ...totalCurve(sum.energy, sum.channels) }; });
      const groupSum = g => {
        const own = (g.orbitals || []).filter(o => this._orbitalNames().includes(o));   // a group may use its own orbitals (e.g. metal d, neighbours p)
        const records = selectStoreRecords(store, g.atoms, own.length ? new Set(own) : this.selectedOrbitals);
        if (!records.length) return null;
        const sum = sumStoreRecords(store, records, { fermiEnergy });
        return { name: g.name, colour: g.colour, atoms: g.atoms.length, atomList: [...g.atoms], orbitals: own, ...totalCurve(sum.energy, sum.channels),
          resolved: resolvePdosChannels(store, records, { fermiEnergy, curves: { total: true, orbital: true }, spin }) };
      };
      this.groupCurves = plotted.map(groupSum).filter(Boolean);
      this.diffCurve = null;
      const ga = this.groups.find(g => g.id === this.diff.a), gb = this.groups.find(g => g.id === this.diff.b);
      if (this.diff.show && ga && gb && ga !== gb && this._visualReady()) {
        const A = groupSum(ga), B = groupSum(gb);
        if (A && B) this.diffCurve = { name: `${ga.name} − ${gb.name}${this.diff.perAtom ? ' (per atom)' : ''}`, column: `diff_${safeColumnName(ga.name)}_minus_${safeColumnName(gb.name)}${this.diff.perAtom ? '_per_atom' : ''}`, ...differenceCurve(A, B, { perAtom: this.diff.perAtom, atomsA: ga.atoms.length, atomsB: gb.atoms.length }) };
      }
      this.lastExportSelection = { selectedAtoms: [...selectedAtoms].sort((a, b) => a - b) };
      this._updateExportBase(this.lastExportSelection);
      this.viewRange = this._keepView ? this._keepView.range : null;
      this.hiddenChannels = new Set(this._keepView ? this._keepView.hidden : []);
      Object.keys(this.result.channels).forEach((name, index) => {
        if (!this.channelColors.has(name)) this.channelColors.set(name, COLORS[index % COLORS.length]);
      });
      this._showResult(selected, fermiEnergy);
      this._renderBandTable();
      this._applyAtomColours();
    } catch (error) { this._showError(error.message); }
  }

  /** A change worth an undo step (one step per gesture: recorded after a short pause). */
  _noteChange() { if (!this._restoring && !this._analysisPending && this.undo) this.undo.recordSoon(250); }

  _showHint(title, text) {
    const panel = this.container.querySelector('#pdos-message');
    panel.classList.remove('hidden', 'error');
    panel.innerHTML = `<div class="pdos-empty-icon">⬡</div><h3>${escapeHTML(title)}</h3><p>${escapeHTML(text)}</p>`;
    this._noteChange();
    ['#pdos-plot-wrap', '#pdos-legend', '#pdos-table-card'].forEach(sel => this.container.querySelector(sel).classList.add('hidden'));
    ['#pdos-csv', '#pdos-per-atom', '#pdos-plotter', '#pdos-dosplot', '#pdos-dosplot-marks', '#pdos-png', '#pdos-svg', '#pdos-figure'].forEach(sel => { this.container.querySelector(sel).disabled = true; });
    this.result = null;
  }

  _showError(message) {
    const panel = this.container.querySelector('#pdos-message');
    panel.classList.remove('hidden'); panel.classList.add('error');
    panel.innerHTML = `<div class="pdos-empty-icon">!</div><h3>Cannot generate PDOS</h3><p>${escapeHTML(message)}</p>`;
  }

  _updateExportBase({ selectedAtoms }) {
    const sourceFilenames = this.uploads.filter(upload => !upload.companionType).map(upload =>
      upload.sourceCode === 'VASP' && this.vaspMaterialName ? this.vaspMaterialName : upload.filename);
    this.exportBase = buildPdosExportFilename({
      sourceFilenames,
      selectionMode: this.selectionMode,
      atomNumbers: selectedAtoms,
      species: [...this.selectedSpecies].sort(),
      orbitals: [...this.selectedOrbitals].sort(),
      spin: this.result?.spinMode === 'up-only' ? 'up' : this.result?.spinMode === 'down-only' ? 'down' : this.spinView === 'sum' && this.records.some(r => r.spinMode === 'spin') ? 'spinsum' : '',
      groupsOnly: this.groupsOnly,
    }).replace(/\.csv$/, '');
    const csvButton = this.container.querySelector('#pdos-csv');
    if (csvButton) csvButton.title = `Download ${this.exportBase}.csv`;
  }

  _showResult(selected, fermiEnergy) {
    this.container.querySelector('#pdos-message').classList.add('hidden');
    this.container.querySelector('#pdos-message').classList.remove('error');
    this.container.querySelector('#pdos-plot-wrap').classList.remove('hidden');
    this.container.querySelector('#pdos-legend').classList.remove('hidden');
    this.container.querySelector('#pdos-table-card').classList.remove('hidden');
    this.container.querySelector('#pdos-analysis-card').classList.remove('hidden');
    this.container.querySelector('#pdos-band-card').classList.remove('hidden');
    ['#pdos-reset-view', '#pdos-csv', '#pdos-per-atom', '#pdos-plotter', '#pdos-dosplot', '#pdos-dosplot-marks', '#pdos-png', '#pdos-svg', '#pdos-figure', '#pdos-palette'].forEach(selector => { this.container.querySelector(selector).disabled = false; });
    const title = this.container.querySelector('#pdos-result-title');
    title.innerHTML = this.groupsOnly
      ? `<strong>Groups compared</strong><span>${this.groupCurves.map(g => escapeHTML(g.name)).join(' · ')} · ${this.result.pointCount || this.result.energy.length} points · E<sub>ref</sub> = ${fermiEnergy} eV</span>`
      : `<strong>Summed PDOS</strong><span>${selected.length} files · ${this.result.pointCount || this.result.energy.length} points · E<sub>ref</sub> = ${fermiEnergy} eV</span>`;
    this._renderLegend(); this._renderTable(); this._draw();
  }

  _renderLegend() {
    const names = this.groupsOnly ? [] : Object.keys(this.result.channels);
    const legend = this.container.querySelector('#pdos-legend');
    const groups = this.groupCurves.map(g => `<span class="pdos-legend-item pdos-legend-group${this.groupsOnly ? ' solid' : ''}" title="Group: ${g.atoms} atoms, summed over the chosen orbitals"><i style="border-color:${g.colour}" aria-hidden="true"></i><b>${escapeHTML(g.name)}</b></span>`).join('');
    const diff = this.diffCurve ? `<span class="pdos-legend-item pdos-legend-group solid pdos-legend-diff" title="Difference of two groups"><i aria-hidden="true"></i><b>${escapeHTML(this.diffCurve.name)}</b></span>` : '';
    legend.innerHTML = groups + diff + names.map((name, i) => {
      const color = this.channelColors.get(name) || COLORS[i % COLORS.length];
      return `<span class="pdos-legend-item ${this.hiddenChannels.has(name) ? 'muted' : ''}">
        <input type="color" data-channel-color="${escapeHTML(name)}" value="${color}" title="Change ${escapeHTML(name)} line color">
        <button data-channel="${escapeHTML(name)}" title="Show or hide ${escapeHTML(name)}">${escapeHTML(name)}</button>
      </span>`;
    }).join('');
    legend.querySelectorAll('.pdos-legend-group:not(.pdos-legend-diff)').forEach((el, i) => {
      const g = this.groupCurves[i]; if (!g) return;
      el.addEventListener('mouseenter', () => { this._highlightAtoms(g.atomList); this._emph = new Set([g.name]); this._draw(); });
      el.addEventListener('mouseleave', () => { this._highlightAtoms(null); this._emph = null; this._draw(); });
    });
    legend.querySelectorAll('[data-channel]').forEach(button => button.addEventListener('click', () => {
      const name = button.dataset.channel;
      if (this.hiddenChannels.has(name)) this.hiddenChannels.delete(name); else this.hiddenChannels.add(name);
      this._renderLegend(); this._draw(); this._noteChange();
    }));
    legend.querySelectorAll('[data-channel-color]').forEach(input => input.addEventListener('input', () => {
      this.channelColors.set(input.dataset.channelColor, input.value); this._userColours.add(input.dataset.channelColor);
      const palette = this.container.querySelector('#pdos-palette');
      palette.querySelector('option[value="custom"]').disabled = false;
      palette.value = 'custom';
      this._draw(); this._noteChange();
    }));
  }

  _applyColorTemplate(templateName) {
    const colors = COLOR_TEMPLATES[templateName];
    if (!colors || !this.result) return;
    Object.keys(this.result.channels).forEach((name, index) => { this.channelColors.set(name, colors[index % colors.length]); this._userColours.add(name); });
    this._renderLegend();
    this._draw(); this._noteChange();
  }

  _renderTable() {
    // Group-compare mode shows the groups' totals; otherwise the summed channels.
    const columns = this.groupsOnly
      ? Object.fromEntries(this.groupCurves.flatMap(g => this._spinParts(g).map(part => [`${g.name}${part.label}`, part.data])))
      : this.result.channels;
    const names = Object.keys(columns);
    const count = Math.min(20, this.result.energy.length);
    const rows = [];
    for (let i = 0; i < count; i += 1) rows.push(`<tr><td>${this.result.energy[i].toFixed(6)}</td>${names.map(name => `<td>${columns[name][i].toExponential(5)}</td>`).join('')}</tr>`);
    this.container.querySelector('#pdos-table').innerHTML = `<thead><tr><th>Energy (eV)</th>${names.map(name => `<th>${escapeHTML(name)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody>`;
    this.container.querySelector('#pdos-table-note').textContent = `First ${count} of ${this.result.energy.length} rows`;
  }

  _draw() {
    if (!this.result) return;
    const canvas = this.container.querySelector('#pdos-canvas');
    const wrap = this.container.querySelector('#pdos-plot-wrap');
    if (!canvas || !wrap || wrap.classList.contains('hidden')) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(360, wrap.clientWidth); const height = Math.max(360, wrap.clientHeight);
    canvas.width = width * dpr; canvas.height = height * dpr; canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
    this._plotGeometry = this._paint(ctx, width, height);
    this._analysisPanel?.setResults(this._computeAnalysis());
  }

  _exportSize() { const wrap = this.container.querySelector('#pdos-plot-wrap'); return { width: Math.max(360, wrap?.clientWidth || 900), height: Math.max(360, wrap?.clientHeight || 560) }; }
  /** PNG export: drawn fresh off-screen at 2× so it carries the shading and cumulative axis. */
  _exportCanvas() {
    if (!this.result) return null; const { width, height } = this._exportSize(); const canvas = document.createElement('canvas');
    canvas.width = width * 2; canvas.height = height * 2; const ctx = canvas.getContext('2d'); ctx.scale(2, 2); this._paint(ctx, width, height); return canvas;
  }
  _buildSvg(print = false) {
    if (!this.result) return null; const { width, height } = this._exportSize(); const vc = new VectorContext(width, height);
    this._paint(vc, width, height, print); return vc.toSVG({ title: this.exportBase });
  }

  /** Curves as displayed: broadened for display, mirrored spin-down when chosen. */
  _displayCurves() {
    const xs = this.result.energy; const allNames = Object.keys(this.result.channels);
    const negativeDown = this.spinView === 'mirror' && this.result.spinMode === 'spin';
    const opts = this.analysis;
    const curves = allNames.filter(name => !this.hiddenChannels.has(name) && !this.groupsOnly).map(name => {
      const sign = negativeDown && name.endsWith('_down') ? -1 : 1; const raw = this.result.channels[name];
      return { name, base: channelSpin(name).base, isTotal: isTotalChannel(name), colour: this.channelColors.get(name) || COLORS[allNames.indexOf(name) % COLORS.length], raw: raw.map(v => sign * v), values: smoothCached(xs, raw, opts).map(v => sign * v), dash: [] };
    });
    if (this.analysis.showElements && !this.groupsOnly) this.elementCurves.forEach((element, index) => {
      const colour = COLORS[(allNames.length + index) % COLORS.length];
      this._spinParts(element).forEach(part => curves.push({ name: `${element.name}${part.label}`, base: element.name, colour, raw: part.data.map(v => part.sign * v), values: smoothCached(xs, part.data, opts).map(v => part.sign * v), dash: [7, 4] }));
    });
    this.groupCurves.forEach(group => {
      const dash = this.groupsOnly ? [] : [10, 3, 2, 3];
      this._spinParts(group).forEach(part => curves.push({ name: `${group.name}${part.label}`, base: group.name, kind: 'group', colour: group.colour, raw: part.data.map(v => part.sign * v), values: smoothCached(xs, part.data, opts).map(v => part.sign * v), dash }));
    });
    if (this.diffCurve) {
      const colour = document.documentElement.classList.contains('light-mode') ? '#334155' : '#e2e8f0';
      // A difference has a sign of its own: draw it as is (spin-down is not mirrored again).
      const parts = this._spinParts(this.diffCurve).map(part => ({ ...part, sign: 1 }));
      parts.forEach(part => curves.push({ name: `${this.diffCurve.name}${part.label}`, base: this.diffCurve.name, kind: 'diff', colour, raw: part.data, values: smoothCached(xs, part.data, opts), dash: part.suffix === '_down' ? [4, 3] : [] }));
    }
    // A dashed total (sum of the channels) so "shade the total" works when no total channel is shown.
    if (this.analysis.intEnabled && this.analysis.shadeTarget === 'total' && !this.groupsOnly && !curves.some(curve => curve.isTotal)) {
      const total = totalCurve(xs, this.result.channels); const colour = document.documentElement.classList.contains('light-mode') ? '#172231' : '#d9e4f0';
      const parts = total.up && this.result.spinMode === 'spin' ? [[total.up, 1], [total.down, negativeDown ? -1 : 1]] : [[total.values, 1]];
      parts.forEach(([data, sign]) => curves.push({ name: 'total (sum)', base: 'total', isTotal: true, colour, raw: data.map(v => sign * v), values: smoothCached(xs, data, opts).map(v => sign * v), dash: [5, 3] }));
    }
    return curves;
  }

  /** Draw the plot on a canvas context or a VectorContext (SVG). Returns the plot geometry. */
  _paint(ctx, width, height, print = false) {
    const a = this.analysis; const showRaw = a.showRawUnderlay && isSmoothing(a); const spline = a.splineLine;
    const light = print || document.documentElement.classList.contains('light-mode');
    const bg = light ? '#ffffff' : '#080d15'; const fg = light ? '#172231' : '#d9e4f0'; const grid = light ? '#dce5ed' : '#243243';
    ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
    const pad = { l: 68, r: a.showCumulative ? 88 : 26, t: 24, b: 56 }; const plotW = width - pad.l - pad.r; const plotH = height - pad.t - pad.b;
    const xs = this.result.energy; const curves = this._displayCurves();
    let xMin = this.viewRange?.min ?? Math.min(...xs); let xMax = this.viewRange?.max ?? Math.max(...xs); if (xMin === xMax) { xMin -= 1; xMax += 1; }
    const visibleIndices = xs.map((x, index) => ({ x, index })).filter(item => item.x >= xMin && item.x <= xMax).map(item => item.index);
    const allY = curves.flatMap(curve => visibleIndices.flatMap(index => showRaw ? [curve.values[index], curve.raw[index]] : [curve.values[index]]));
    let yMin = Math.min(0, ...allY); let yMax = Math.max(0, ...allY);
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMin === yMax) { yMin = 0; yMax = 1; }
    const yPad = (yMax - yMin) * 0.08; yMin -= yPad; yMax += yPad;
    const px = x => pad.l + (x - xMin) / (xMax - xMin) * plotW;
    const py = y => pad.t + (yMax - y) / (yMax - yMin) * plotH;
    const geometry = { pad, plotW, plotH, xMin, xMax, yMin, yMax, curves };
    ctx.font = `12px ${figureFontStack(DEFAULT_FIGURE_FONT)}`; ctx.lineWidth = 1;
    for (let i = 0; i <= 5; i += 1) {
      const x = pad.l + plotW * i / 5; const value = xMin + (xMax - xMin) * i / 5;
      ctx.strokeStyle = grid; ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + plotH); ctx.stroke();
      ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.fillText(value.toFixed(2), x, pad.t + plotH + 22);
      const y = pad.t + plotH * i / 5; const yValue = yMax - (yMax - yMin) * i / 5;
      ctx.strokeStyle = grid; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + plotW, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(yValue.toPrecision(3), pad.l - 9, y + 4);
    }
    const box = { px, top: pad.t, bottom: pad.t + plotH, left: pad.l, right: pad.l + plotW };
    if (a.intEnabled) {
      drawWindowBand(ctx, box, a.intMin, a.intMax, light ? '#5d6b7a' : '#9fb0c2');
      const lo = Math.max(a.intMin, xMin); const hi = Math.min(a.intMax, xMax);
      if (hi > lo) curves.filter(curve => isShaded(a.shadeTarget, curve)).forEach(curve => fillUnderCurve(ctx, getDosFillPoints(xs, curve.values, true, lo, hi), px, py, curve.colour, 0.2, spline));
    }
    if (xMin <= 0 && xMax >= 0) { ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px(0), pad.t); ctx.lineTo(px(0), pad.t + plotH); ctx.stroke(); }
    if (yMin < 0) { ctx.strokeStyle = light ? '#6b7785' : '#8290a0'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pad.l, py(0)); ctx.lineTo(pad.l + plotW, py(0)); ctx.stroke(); }
    const line = (values, colour, width, dash = [], alpha = 1, map = py) => {
      if (!visibleIndices.length) return;
      ctx.save(); ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.globalAlpha = alpha; ctx.setLineDash(dash); ctx.beginPath();
      traceCurve(ctx, xs, values, px, map, { spline, from: visibleIndices[0], to: visibleIndices.at(-1) });
      ctx.stroke(); ctx.restore();
    };
    if (showRaw) curves.forEach(curve => line(curve.raw, curve.colour, 1, [], 0.3));
    const emph = print ? null : this._emph;   // hover link with the structure: the hovered group / element stands out
    curves.forEach(curve => { const on = !emph || emph.has(curve.base); line(curve.values, curve.colour, on && emph ? 3 : 2, curve.dash, on ? 1 : 0.22); });
    // Band centres of the orbital curves (raw data, chosen window)
    if (this.band.mark && !this.groupsOnly) {
      const marks = this._bandMarks();
      ctx.save(); ctx.font = `11px ${figureFontStack(DEFAULT_FIGURE_FONT)}`; ctx.textAlign = 'left';
      marks.forEach((m, k) => {
        if (m.centre < xMin || m.centre > xMax) return;
        const x = px(m.centre);
        ctx.strokeStyle = m.colour; ctx.lineWidth = 1.5; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + plotH); ctx.stroke(); ctx.setLineDash([]);
        const text = `ε${m.curve} ${m.centre.toFixed(2)}`;
        ctx.fillStyle = fg; ctx.fillText(text, Math.min(x + 4, pad.l + plotW - ctx.measureText(text).width - 2), pad.t + 12 + 13 * k);
      });
      ctx.restore();
    }
    if (a.showCumulative) {
      const cumulative = cumulativeIntegral(xs, totalCurve(xs, this.result.channels).values); const max = cumulativeAxisMax(cumulative);
      line(cumulative, fg, 1.5, [2, 3], 1, v => pad.t + plotH - v / max * plotH);
      drawCumulativeAxis(ctx, box, max, { colour: fg, font: `11px ${figureFontStack(DEFAULT_FIGURE_FONT)}` });
    }
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.font = `13px ${figureFontStack(DEFAULT_FIGURE_FONT)}`; fillTex(ctx, 'Energy − reference (eV)', pad.l + plotW / 2, height - 14);
    ctx.save(); ctx.translate(17, pad.t + plotH / 2); ctx.rotate(-Math.PI / 2); fillTex(ctx, 'Projected density of states', 0, 0); ctx.restore();
    return geometry;
  }

  // ── Integration window (raw data only) ─────────────────────────────────────
  _analysisReference() {
    if (!this.result) return null; const total = totalCurve(this.result.energy, this.result.channels);
    return { energy: this.result.energy, total: total.values, source: total.source, edges: findBandEdges(this.result.energy, total.values, { fermi: 0 }) };
  }
  _computeAnalysis() {
    const ref = this._analysisReference(); if (!ref) return { rows: [], warnings: [], edges: null };
    const a = this.analysis; const xs = ref.energy; const allNames = Object.keys(this.result.channels);
    const warnings = blurWarnings(xs, ref.total, smoothCached(xs, ref.total, a), ref.edges, smoothingWidth(xs, a));
    if (!a.intEnabled) return { rows: [], warnings, edges: ref.edges, edgeSource: `summed ${ref.source}` };
    const range = { eMin: a.intMin, eMax: a.intMax };
    const groupRows = () => this.groupCurves.map(group => {
      const [row] = windowIntegrals(xs, group.up ? { [`${group.name}_up`]: group.up, [`${group.name}_down`]: group.down } : { [group.name]: group.values }, { ...range, kind: 'group' });
      row.label = `group: ${group.name} (${group.atoms} atoms)`; row.color = group.colour; return row;
    });
    if (this.groupsOnly) return { rows: withShares(groupRows()), warnings, edges: ref.edges, edgeSource: `summed ${ref.source}` };
    const visible = Object.fromEntries(allNames.filter(name => !this.hiddenChannels.has(name)).map(name => [name, this.result.channels[name]]));
    const rows = windowIntegrals(xs, visible, range);
    if (!rows.some(row => row.isTotal)) {
      const total = totalCurve(xs, this.result.channels); const [row] = windowIntegrals(xs, total.up ? { total_up: total.up, total_down: total.down } : { total: total.values }, range);
      row.label = `total (${total.source})`; rows.unshift(row);
    }
    rows.forEach(row => { row.color = this.channelColors.get(row.base) || this.channelColors.get(`${row.base}_up`); });
    this.elementCurves.forEach((element, index) => {
      const [row] = windowIntegrals(xs, element.up ? { [`${element.name}_up`]: element.up, [`${element.name}_down`]: element.down } : { [element.name]: element.values }, { ...range, kind: 'element' });
      row.color = COLORS[(allNames.length + index) % COLORS.length]; rows.push(row);
    });
    rows.push(...groupRows());
    if (this.diffCurve) {
      const d = this.diffCurve;
      const [row] = windowIntegrals(xs, d.up ? { [`${d.name}_up`]: d.up, [`${d.name}_down`]: d.down } : { [d.name]: d.values }, { ...range, kind: 'diff' });
      row.label = `difference: ${d.name}`; rows.push(row);
    }
    withShares(rows);
    const elements = rows.filter(row => row.kind === 'element'); const elementSum = elements.reduce((acc, row) => acc + Math.abs(row.sum), 0);
    if (elements.length > 1 && elementSum > 0) elements.forEach(row => { row.sharePct = 100 * Math.abs(row.sum) / elementSum; });
    return { rows, warnings, edges: ref.edges, edgeSource: `summed ${ref.source}` };
  }
  _exportIntegrals() {
    const result = this._computeAnalysis(); const a = this.analysis;
    if (!a.intEnabled || !result.rows.length) { this._analysisPanel.setResults({ ...result, warnings: [...result.warnings, 'Turn on the integration window first.'] }); return; }
    const source = this.uploads.filter(upload => !upload.companionType).map(upload => upload.filename).join('; ');
    downloadText(integralsToCsv(result.rows, { eMin: a.intMin, eMax: a.intMax, fermi: Number(this.container.querySelector('#pdos-fermi').value), source, smoothing: smoothingLabel(a) }), `${this.exportBase}_integrals.csv`, 'text/csv');
  }

  _setupSplitter() {
    const splitter = this.container.querySelector('#pdos-splitter'); const controls = this.container.querySelector('#pdos-controls'); const layout = this.container.querySelector('.pdos-layout');
    splitter.addEventListener('pointerdown', event => {
      splitter.setPointerCapture(event.pointerId); document.body.classList.add('pdos-resizing');
      const move = moveEvent => { const rect = layout.getBoundingClientRect(); controls.style.width = `${Math.max(310, Math.min(rect.width * .55, moveEvent.clientX - rect.left))}px`; };
      const up = () => { splitter.removeEventListener('pointermove', move); document.body.classList.remove('pdos-resizing'); };
      splitter.addEventListener('pointermove', move); splitter.addEventListener('pointerup', up, { once: true });
    });
  }

  _clear() {
    this.filesExpanded = false;
    this._sources.clear(); this._pendingState = null; this._hadFiles = false;
    this.records = []; this.uploads = []; this.failures = []; this.structure = null; this.structureMatch = null; this._store = null; this.visualAtoms.clear(); this._previewCache.clear(); this._offerVisual = null; this.groups = []; this.groupCurves = []; this.groupsOnly = false; this._symmetry = null; this.diffCurve = null; this.diff.show = false; this.atomValueMap = null; this._ekey?.dispose(); this._ekey = null; this.viewer?.dispose(); this.viewer = null; this.vaspMaterialName = ''; this.lastExportSelection = null; this.result = null; this.selectedAtoms.clear(); this.selectedSpecies.clear(); this.selectedOrbitals.clear(); this.hiddenChannels.clear(); this.channelColors.clear(); this._userColours.clear(); this.viewRange = null; this.selectionMode = 'all'; this.elementCurves = [];
    this.container.querySelector('#pdos-analysis-card').classList.add('hidden');
    this.container.querySelector('#pdos-band-card').classList.add('hidden');
    this.container.querySelector('#pdos-palette').value = 'scientific';
    this.container.querySelector('#pdos-palette').disabled = true;
    this.container.querySelector('#pdos-files').value = '';
    this.container.querySelector('#pdos-plot-wrap').classList.add('hidden'); this.container.querySelector('#pdos-legend').classList.add('hidden'); this.container.querySelector('#pdos-table-card').classList.add('hidden');
    const message = this.container.querySelector('#pdos-message'); message.classList.remove('hidden', 'error'); message.innerHTML = '<div class="pdos-empty-icon">∿</div><h3>Projected density of states</h3><p>Upload Quantum ESPRESSO <code>projwfc.x</code> files or a VASP <code>DOSCAR</code>. Files stay in this browser.</p>';
    this.container.querySelector('#pdos-result-title').innerHTML = '<strong>PDOS plot</strong><span>Upload files to begin</span>';
    this._renderStructureStatus();
    this._renderLoaded();
    this._syncStructurePane();
    this._renderVisualPanel();
    this._syncQuickSmooth();
    this.undo?.reset();
  }

  /** Element key (balls + symbols) over the structure view; ⚙ View → Element key; "Save picture" = view + key as PNG. */
  _attachElementKey() {
    this._ekey = new ElementKeyOverlay(this.viewer.container, { source: () => viewerElements(this.viewer), theme: () => this.viewer?.isLight, onChange: st => { this._ekeyState = st; } });
    if (this._ekeyState) this._ekey.set(this._ekeyState);
    const slot = this.container.querySelector('#pdos-ekey-slot'); if (!slot) return;
    slot.innerHTML = this._ekey.controlsHtml('pdos-ekey', { saveButton: true });
    this._ekey.bindControls(slot, { onSave: async () => {
      const blob = await this._ekey.snapshot(this.viewer, 2); if (!blob) return;
      const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = `${this.exportBase || 'structure'}_structure.png`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
    } });
  }
  destroy() { this._unbindKeys?.(); clearTimeout(this.undo?._timer); this._ekey?.dispose(); this._ekey = null; this.viewer?.dispose(); this.viewer = null; this._detachDrag?.(); this._detachPan?.(); if (this._escWindow) document.removeEventListener('keydown', this._escWindow); this._resizeObserver?.disconnect(); window.removeEventListener('theme-changed', this._onTheme); }
}
