import { parseCSV, rowsToText, getSubBranches, PALETTE } from '../lib/freeEnergyParser.js';
import { paletteColours, paletteOptions } from '../lib/figurePalettes.js';
import { PlotEngine, migrateStyleConfig, defaultStyleConfig, defaultAxisConfig, computeGhosts, normConn, connToKey, parseSegKey, UNIT_PT } from '../lib/freeEnergyPlot.js';
import { InteractionLayer } from '../lib/freeEnergyInteraction.js';
import { downloadBlob, downloadZIP } from '../lib/freeEnergyExport.js';
import { canvasToFile } from '../lib/imageEncode.js';

import { showMessage } from '../lib/notify.js';
import { sendToFigureMaker, blobToText, figureEditBar } from '../lib/figureHandoff.js';
import { addTestButton, foldSection, helpButton } from '../lib/uiKit.js';
import { figureFontOptions } from '../lib/figureStyle.js';
import { imageFileToPng } from '../lib/pictureUtils.js';
import { STRUCTURE_ACCEPT } from '../lib/structureLoader.js';
import { sendStructure } from '../lib/structureHandoff.js';
import { openFreeEnergyBatch } from './freeEnergyBatchDialog.js';
import { analyseDiagram, applyPreset, defaultReaction, formatDG, fromRHE, migrateReaction, presetById, REACTION_PRESETS, reactionPaths, shiftRows, stepElectrons, toRHE } from '../lib/freeEnergyScience.js';
import { enableTexInputs } from '../lib/texInput.js';
import { freeEnergyTool } from '../lib/assistant/tools/freeEnergy.js';
import { textTools } from './freeEnergyPlotter/textTools.js';

const UNIT_FACTOR = { cm: 2.54, mm: 25.4, inch: 1 };
const JOURNAL_WIDTHS = {
  custom: { label: 'Custom' },
  single: { label: 'Single column — 8.3 cm', cm: 8.3 },
  onehalf: { label: '1.5 column — 12 cm', cm: 12 },
  double: { label: 'Double column — 17.1 cm', cm: 17.1 },
  slide: { label: 'Slide — 25.4 cm, 16:9', cm: 25.4, ratio: '16:9' },
};
const RATIOS = {
  free: { label: 'Free (no fixed ratio)' }, '1:1': { label: '1 : 1', value: 1 }, '4:3': { label: '4 : 3', value: 4 / 3 },
  '3:2': { label: '3 : 2', value: 1.5 }, golden: { label: 'Golden ratio (1.618 : 1)', value: (1 + Math.sqrt(5)) / 2 },
  '16:9': { label: '16 : 9', value: 16 / 9 }, '2:1': { label: '2 : 1', value: 2 }, '2.5:1': { label: '2.5 : 1 (long pathways)', value: 2.5 },
};
/** A width-to-height ratio that leaves room for the labels of n steps: ~4:3 for 4 steps, ~2.6:1 for 10. */
/**
 * Suggested width : height for a diagram with n states. Long pathways want wide figures, but the plot
 * must stay at least ~5.5 cm tall to be readable, so narrow (single-column) figures are kept taller.
 */
export const suggestedRatio = (n, widthCm = null) => {
  const byLength = Math.min(3.2, Math.max(4 / 3, 0.22 * (n || 0) + 0.4));
  return widthCm > 0 ? Math.max(4 / 3, Math.min(byLength, widthCm / 5.5)) : byLength;
};

const escapeHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// ─── Central state factory ────────────────────────────────────────────────────
function createState() {
  return {
    rows:        [],
    styleConfig: defaultStyleConfig(),
    axisConfig:  defaultAxisConfig(),
    exportConfig: {
      // Default: a single-column journal figure (8.3 cm wide, 3:2) at 300 DPI
      dpi: 300, widthIn: 8.3 / 2.54, heightIn: 8.3 / 2.54 / 1.5, widthPx: 980, heightPx: 653,
      unitMode: 'cm', journal: 'single', ratio: '3:2', lockRatio: true, format: 'png',
      background: 'white', mode: 'combined', prefix: '',
    },
    activeTab: 'data',
    annotations: [],
    reaction: defaultReaction(),
    pictures: [],          // [{ id, srcId, key:'path|step', widthMm, place, dx, dy, frame, name }]
    arrows: [],            // [{ id, from:'path|step', to:'path|step', text, curve, dashed, color }]
    pictureSources: {},    // { srcId: PNG data URL } — kept out of undo history
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
export class FreeEnergyPlotterPage {
  /** ✦ Assistant: what may be changed here, and applying the checked changes. */
  assistantSpec() { return freeEnergyTool.spec(this); }
  assistantApply(changes) { return freeEnergyTool.apply(this, changes); }
  constructor(container, appState, navigate) {
    this.container     = container;
    this.appState      = appState;
    this.navigate      = navigate;
    this._state        = createState();
    this._engine       = null;
    this._interact     = null;
    this._ro           = null;
    // Multi-file tab system
    this._plotTabs     = [];   // [{name, state}]
    this._activeTabIdx = -1;   // -1 = manual/no file tabs

    this._onThemeChanged = () => {
      if (this._engine) this._refreshPlot();
    };
  }

  // ─── Main render ─────────────────────────────────────────────────────────────
  render() {
    enableTexInputs('.fep-layout, .fep-modal, .fep-modal-backdrop, .fep-bld-win');   // LaTeX-style typing help in every label field
    // Diagrams stay open while you visit other tools (kept in memory for this browser session)
    const session = this.appState?.freeEnergySession;
    if (session) {
      this._plotTabs = session.tabs || [];
      this._activeTabIdx = this._plotTabs.length ? Math.min(Math.max(0, session.active), this._plotTabs.length - 1) : -1;
      this._state = this._plotTabs[this._activeTabIdx]?.state || session.solo || createState();
      this.appState.freeEnergySession = null;
    }
    this.container.innerHTML = `
      <div class="fep-layout" id="fep-layout">

        <!-- SIDEBAR -->
        <div class="fep-sidebar" id="fep-sidebar">
          <!-- File-plot tab bar (hidden until files are loaded) -->
          <div class="fep-file-tab-bar hidden" id="fep-file-tab-bar"></div>
          <!-- Data / Style / Export tabs -->
          <div class="fep-tabs">
            <button class="fep-tab active" data-tab="data">Data</button>
            <button class="fep-tab"        data-tab="reaction" title="Reaction, applied potential, limiting potential and ΔG labels">Reaction</button>
            <button class="fep-tab"        data-tab="style">Style</button>
            <button class="fep-tab"        data-tab="export">Export</button>
          </div>
          <div class="fep-tab-body" id="fep-tab-body"></div>
        </div>

        <!-- SPLITTER -->
        <div class="fep-splitter" id="fep-splitter"><div class="fep-splitter-grip"></div></div>

        <!-- PLOT AREA -->
        <div class="fep-plot-area" id="fep-plot-area">
          <div class="fep-toolbar" id="fep-toolbar">
            <span class="fep-tb-help" data-fep-help></span>
            <button class="fep-tb-btn" id="fep-undo-btn" title="Undo (Ctrl/⌘+Z)" disabled>↶ Undo</button>
            <button class="fep-tb-btn" id="fep-redo-btn" title="Redo (Ctrl/⌘+Shift+Z)" disabled>↷ Redo</button>
            <span class="fep-tb-sep"></span>
            <button class="fep-tb-btn" id="fep-compare-btn" title="Put the main path of several open diagrams (e.g. different catalysts) into one comparison diagram">⇉ Compare…</button>
            <button class="fep-tb-btn" id="fep-save-proj-btn" title="Save every open diagram — data, styles, labels, reaction settings and size — in one project file">⤓ Save project</button>
            <label class="fep-tb-btn fep-tb-file" title="Open a saved Free Energy project">⤒ Open project<input type="file" id="fep-open-proj" accept=".json,.fep.json" hidden></label>
            <span class="fep-tb-sep"></span>
            <button class="fep-tb-btn" id="fep-add-text-btn" title="Add draggable text label to canvas">＋ Add Text</button>
            <button class="fep-tb-btn" id="fep-reset-elem-btn" title="Remove all individual element color overrides">Reset element colors</button>
          </div>

          <div class="fep-stage" id="fep-stage">
            <div class="fep-figure" id="fep-figure">
              <canvas id="fep-canvas" oncontextmenu="return false"></canvas>
              <div class="fep-annotation-layer" id="fep-annotation-layer"></div>
              <div class="fep-tooltip" id="fep-tooltip" style="display:none"></div>
              <div class="fep-palette-popup" id="fep-palette-popup" style="display:none"></div>
            </div>
            <div class="fep-figure-size" id="fep-figure-size"></div>
          </div>

          <div class="fep-plot-hint pk-empty" id="fep-plot-hint">
            <b>ΔG</b><h3>No diagram yet</h3><p>Upload a CSV or enter data in the Data tab to begin plotting.</p>
          </div>
        </div>

      </div>
    `;

    this._bindStaticEvents();
    const helpSlot = this.container.querySelector('[data-fep-help]');
    helpSlot?.replaceWith(helpButton(`<ul>
      <li><b>Click</b> a line to select it</li>
      <li><b>Double-click</b> a line to change its style</li>
      <li><b>Right-click</b> or <kbd>Del</kbd> deletes the selected line</li>
      <li><b>Drag a socket ●</b> to draw a new line</li>
      <li><b>Drag a diamond ◆</b> to move a line's end point</li>
      <li>Sockets and diamonds appear while the mouse is over the figure</li>
      <li><b>Click a text</b> (state name, label, ΔG, title, added text) to select it: drag moves it, the round handle turns it, the bar above it sets font, size, bold, italic and colour</li>
      <li><b>Double-click a text</b> or press <kbd>Enter</kbd> to change the words; <kbd>Del</kbd> hides it, arrow keys nudge</li></ul>`, { title: 'Mouse shortcuts on the diagram' }));
    this._renderTab();
    this._initCanvas();
    this._setupSplitter();

    const addTextBtn = this.container.querySelector('#fep-add-text-btn');
    if (addTextBtn) {
      addTextBtn.addEventListener('click', () => {
        this._addAnnotation(0.5, 0.5); // Add in center
      });
    }

    window.addEventListener('theme-changed', this._onThemeChanged);
    this._bindHistoryAndProject();
    if (this._plotTabs.length) { this._rerenderFileTabBar(); this._refreshPlot(); }
    this._takeStudioPicture();
  }

  // ─── Undo / redo and project files ───────────────────────────────────────────
  /** What a diagram looks like, without the colours that only follow the screen theme. */
  _snapshot(state = this._state) {
    const THEME = new Set(['bg', 'grid', 'axis', 'axisLine', 'text']);
    return JSON.stringify({ rows: state.rows, styleConfig: state.styleConfig, axisConfig: state.axisConfig, annotations: state.annotations, reaction: state.reaction, exportConfig: state.exportConfig, pictures: state.pictures || [], arrows: state.arrows || [] },
      function replacer(k, v) { return this === state.styleConfig && THEME.has(k) ? undefined : v; });
  }

  _history(state = this._state) {
    if (!this._histories) this._histories = new WeakMap();
    if (!this._histories.has(state)) this._histories.set(state, { list: [], index: -1 });
    return this._histories.get(state);
  }

  /** Record the current diagram if it changed (called after every redraw, debounced). */
  _recordHistory() {
    if (this._restoring) return;
    clearTimeout(this._histTimer);
    this._histTimer = setTimeout(() => {
      const h = this._history(), snap = this._snapshot();
      if (h.list[h.index] === snap) return;
      h.list.splice(h.index + 1); h.list.push(snap);
      if (h.list.length > 80) h.list.shift();
      h.index = h.list.length - 1;
      this._updateHistoryButtons();
    }, 350);
  }

  _updateHistoryButtons() {
    const h = this._history();
    const u = this.container.querySelector('#fep-undo-btn'), r = this.container.querySelector('#fep-redo-btn');
    if (u) u.disabled = h.index <= 0;
    if (r) r.disabled = h.index >= h.list.length - 1;
    const c = this.container.querySelector('#fep-compare-btn');
    if (c) c.disabled = this._plotTabs.filter(t => t.state.rows.length).length < 2;
  }

  _undoRedo(step) {
    clearTimeout(this._histTimer);
    const h = this._history(), target = h.index + step;
    if (target < 0 || target >= h.list.length) return;
    h.index = target;
    const data = JSON.parse(h.list[target]);
    this._restoring = true;
    Object.assign(this._state, data);
    this._renderTab(); this._refreshPlot();
    this._restoring = false;
    this._updateHistoryButtons();
  }

  _bindHistoryAndProject() {
    const q = sel => this.container.querySelector(sel);
    q('#fep-undo-btn')?.addEventListener('click', () => this._undoRedo(-1));
    q('#fep-redo-btn')?.addEventListener('click', () => this._undoRedo(1));
    this._onKey = e => {
      if (!(e.ctrlKey || e.metaKey) || !this.container.isConnected) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); this._undoRedo(-1); }
      else if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); this._undoRedo(1); }
    };
    document.addEventListener('keydown', this._onKey);
    q('#fep-save-proj-btn')?.addEventListener('click', () => this._saveProject());
    q('#fep-compare-btn')?.addEventListener('click', () => this._openCompare());
    q('#fep-open-proj')?.addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await this._openProject(f); });
  }

  _saveProject() {
    const tabs = this._plotTabs.length ? this._plotTabs : [{ name: 'diagram', state: this._state }];
    if (!tabs.some(t => t.state.rows.length)) { showMessage('Nothing to save yet: load or enter data first.', 'warning'); return; }
    const project = { app: 'padarthkhoj-free-energy', version: 1, savedAt: new Date().toISOString(), active: Math.max(0, this._activeTabIdx), tabs: tabs.map(t => ({ name: t.name, state: { ...JSON.parse(this._snapshot(t.state)), pictureSources: this._usedSources(t.state), builder: t.state.builder || null } })) };
    const name = `${(this._state.exportConfig.prefix || '').replace(/[^\w.-]+/g, '_')}free_energy_project.json`;
    downloadBlob(new Blob([JSON.stringify(project, null, 1)], { type: 'application/json' }), name);
    showMessage(`Saved ${tabs.length} diagram${tabs.length > 1 ? 's' : ''} to ${name}.`, 'success');
  }

  /** Opened from the Figure Maker ("Edit in Free Energy"): the diagram comes in as its own tab. */
  async openFromFigure(edit) {
    // a tab with the same name would make the link ambiguous: drop the old one first
    const name = JSON.parse(edit.project).tabs?.[0]?.name;
    const old = this._plotTabs.findIndex(t => t.name === name); if (old >= 0 && this._plotTabs.length > 1) { this._plotTabs.splice(old, 1); if (this._activeTabIdx >= this._plotTabs.length) this._activeTabIdx = 0; }
    await this._openProject(new File([edit.project], `${name || 'diagram'}.json`, { type: 'application/json' }));
    figureEditBar(this.container, { name: edit.name, onSend: () => this._sendToFigure() });
  }
  async _openProject(file) {
    let project;
    try { project = JSON.parse(await file.text()); } catch { showMessage('This file is not a Free Energy project (not valid JSON).', 'error'); return; }
    if (project?.app !== 'padarthkhoj-free-energy' || !Array.isArray(project.tabs)) { showMessage('This file is not a Free Energy project.', 'error'); return; }
    const first = this._plotTabs.length;
    for (const t of project.tabs) {
      const state = createState();
      Object.assign(state, t.state, { activeTab: 'data' });
      state.reaction = migrateReaction(state.reaction);
      this._migrateExport(state.exportConfig);
      this._plotTabs.push({ name: String(t.name || 'diagram'), state });
    }
    this._rerenderFileTabBar();
    this._switchPlotTab(first + Math.min(project.active || 0, project.tabs.length - 1));
    showMessage(`Opened ${project.tabs.length} diagram${project.tabs.length > 1 ? 's' : ''} from ${file.name}.`, 'success');
  }

  // ─── Tab switching ────────────────────────────────────────────────────────────
  _bindStaticEvents() {
    this.container.querySelectorAll('.fep-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        this._state.activeTab = btn.dataset.tab;
        this.container.querySelectorAll('.fep-tab').forEach(b => b.classList.toggle('active', b === btn));
        this._renderTab();
      });
    });
  }

  _renderTab() {
    const body = this.container.querySelector('#fep-tab-body');
    body.innerHTML = '';
    if      (this._state.activeTab === 'data')   this._buildDataTab(body);
    else if (this._state.activeTab === 'reaction') this._buildReactionTab(body);
    else if (this._state.activeTab === 'style')  this._buildStyleTab(body);
    else if (this._state.activeTab === 'export') this._buildExportTab(body);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  DATA TAB
  // ═══════════════════════════════════════════════════════════════════════════
  _buildDataTab(body) {
    const sc  = this._state.styleConfig;
    const sbs = getSubBranches(this._state.rows);

    body.innerHTML = `
      <div class="fep-section" id="fep-batch-sec">
        <div class="fep-sh"><span class="fep-si">⚗</span><span class="fep-st">From DFT outputs</span></div>
        <p class="fep-note" style="margin:0 0 7px">Type the reaction once, drop the output files of one catalyst or of hundreds (<code>catalyst_state.out</code>), and get ΔG, limiting potentials, the diagrams and one master file.</p>
        <button class="fep-btn fep-btn-p fep-btn-full" id="fep-batch-btn" title="Free energies from a typed reaction (with branches), free-molecule energies and QE or VASP output files">Reaction → ΔG…</button>
      </div>

      <div class="fep-section">
        <div class="fep-sh"><span class="fep-si">⬇</span><span class="fep-st">Upload CSV</span></div>
        <div class="fep-dropzone" id="fep-dz">
          <input type="file" id="fep-file-inp" accept=".csv,.txt" multiple>
          <span class="fep-dz-ico">⇪</span>
          <div class="fep-dz-t">Drop CSV files here</div>
          <div class="fep-dz-s">step · path · energy · label (optional)</div>
        </div>
      </div>

      <div class="fep-section" data-fold="fep-manual">
        <div class="fep-sh">
          <span class="fep-si">✎</span><span class="fep-st">Manual Data</span>
          <span class="fep-sh-meta">step  path  energy  label</span>
        </div>
        <textarea class="fep-textarea" id="fep-manual" rows="11"
          placeholder="1  main  0.00  CO2 + *&#10;2  main  0.42  *COOH&#10;3  main -0.25  *CO&#10;4  main  0.05  CO + *&#10;3  side  0.80  *OCHO"></textarea>
        <div class="fep-row" style="gap:6px;margin-top:6px">
          <button class="fep-btn fep-btn-p" id="fep-parse-btn">Parse &amp; Plot</button>
          <button class="fep-btn fep-btn-s" id="fep-clear-btn">Clear</button>
        </div>
      </div>

      <div class="fep-section" data-fold="fep-branch">
        <div class="fep-sh"><span class="fep-si">⇌</span><span class="fep-st">Branch Continuity</span></div>
        <label class="fep-ck-row">
          <input type="checkbox" id="fep-cont-chk" ${sc.continuity ? 'checked' : ''}>
          Auto-connect sub-branches to main
        </label>
        <div class="fep-row" style="margin-top:6px">
          <span class="fep-lbl">Main branch</span>
          <select class="fep-sel" id="fep-main-branch">
            <option value="">auto</option>
            ${sbs.map(sb => `<option value="${sb}" ${sc.mainBranch === sb ? 'selected' : ''}>${sb}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="fep-section" id="fep-pic-sec" data-fold="fep-pics">
        <div class="fep-sh"><span class="fep-si">⬚</span><span class="fep-st">Structure pictures</span><span class="fep-sh-meta" id="fep-pic-count"></span></div>
        <div id="fep-pic-body"></div>
      </div>

      <div class="fep-section" id="fep-data-preview-section" style="display:none">
        <div class="fep-sh">
          <span class="fep-si">◈</span><span class="fep-st">Data table</span>
          <span class="fep-badge" id="fep-row-count"></span>
        </div>
        <div class="fep-preview-wrap" id="fep-preview-wrap"></div>
        <div class="fep-row" style="gap:6px;margin-top:6px">
          <button class="fep-btn fep-btn-s" id="fep-row-add" title="Add a state after the last one">+ Add row</button>
          <button class="fep-btn fep-btn-s" id="fep-row-sort" title="Sort by path, then step">Sort</button>
        </div>
      </div>
    `;
    this._redrawPictures();
    this._bindPictures(body.querySelector('#fep-pic-body'));
    // Upload stays open; typing data by hand and branch options fold away until needed
    body.querySelectorAll('[data-fold]').forEach(sec => foldSection(sec, { key: sec.dataset.fold, heading: sec.querySelector('.fep-sh') }));

    const dz  = body.querySelector('#fep-dz');
    const upHead = dz.closest('.fep-section')?.querySelector('.fep-sh');
    if (upHead) helpButton(`<p>One row per state. Columns, separated by commas, tabs, semicolons or spaces:</p>
      <pre>step,path,energy,label,electrons
1,main,0.00,CO2 + *,0
2,main,0.42,*COOH,1
3,main,-0.25,*CO,1
3,formate,0.80,*OCHO,1</pre>
      <ul><li><b>step</b>: position on the reaction coordinate (1, 2, 3 …)</li>
      <li><b>path</b>: name of the pathway; several paths share steps where they branch</li>
      <li><b>energy</b>: free energy in eV</li>
      <li><b>label</b> (optional): state name. CO2 becomes CO₂ and H+ becomes H⁺; use _{…} or ^{…} for anything else</li>
      <li><b>electrons</b> (optional): H⁺/e⁻ pairs transferred to reach this state (used by the Reaction tab)</li></ul>
      <p>With a header row the columns may come in any order. Without one they are read as step, path, energy, label, electrons. Lines starting with # are skipped.</p>`, { title: 'Free energy file format', host: upHead });
    addTestButton(dz, { files: ['free_energy_branched.csv'], input: () => body.querySelector('#fep-file-inp'), title: 'Load the branched-pathway case from the Free Energy benchmark (main route and an alternative branch)' });
    const inp = body.querySelector('#fep-file-inp');
    inp.addEventListener('change', e => this._loadFiles([...e.target.files]));
    dz.addEventListener('dragover',  e => { e.preventDefault(); dz.classList.add('fep-drag'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('fep-drag'));
    dz.addEventListener('drop', e => { e.preventDefault(); dz.classList.remove('fep-drag'); this._loadFiles([...e.dataTransfer.files]); });

    body.querySelector('#fep-parse-btn').addEventListener('click', () => {
      this._applyRows(parseCSV(body.querySelector('#fep-manual').value));
    });
    body.querySelector('#fep-clear-btn').addEventListener('click', () => {
      body.querySelector('#fep-manual').value = '';
      this._applyRows([]);
    });
    body.querySelector('#fep-cont-chk').addEventListener('change', e => {
      this._state.styleConfig.continuity = e.target.checked;
      this._refreshPlot();
    });
    body.querySelector('#fep-main-branch').addEventListener('change', e => {
      this._state.styleConfig.mainBranch = e.target.value || null;
      this._refreshPlot();
    });

    body.querySelector('#fep-row-add').addEventListener('click', () => {
      const rows = this._state.rows, last = rows[rows.length - 1];
      rows.push(last ? { branch: last.branch + 1, subBranch: last.subBranch, energy: last.energy } : { branch: 1, subBranch: 'main', energy: 0 });
      this._applyRows(rows);
    });
    body.querySelector('#fep-batch-btn').addEventListener('click', () => this._openBatch());
    body.querySelector('#fep-row-sort').addEventListener('click', () => {
      this._state.rows.sort((a, b) => String(a.subBranch).localeCompare(String(b.subBranch)) || a.branch - b.branch);
      this._renderPreview(body);
    });

    if (this._state.rows.length) {
      body.querySelector('#fep-manual').value = rowsToText(this._state.rows);
      this._renderPreview(body);
    }
  }

  // One tab per file — each retains its own complete state
  async _loadFiles(files) {
    for (const f of files) {
      const rows = parseCSV(await f.text());
      if (!rows.length) continue;
      this._createPlotTab(f.name, rows);
    }
  }

  /** An electrons column in the data sets the H⁺/e⁻ count of each main-path step in the Reaction tab. */
  _absorbElectrons(state) {
    const withE = state.rows.filter(r => r.electrons != null);
    if (!withE.length) return;
    const main = this._mainPath(state);
    state.reaction = migrateReaction(state.reaction || defaultReaction());
    withE.filter(r => r.subBranch === main || withE.every(x => x.subBranch === r.subBranch)).forEach(r => { state.reaction.electrons[r.branch] = r.electrons; });
  }

  _createPlotTab(name, rows) {
    // Strip extension for display
    const label = name.replace(/\.[^.]+$/, '');
    const state = createState();
    state.rows  = rows;
    this._absorbElectrons(state);
    // Auto-assign branch colours
    getSubBranches(rows).forEach((sb, i) => {
      state.styleConfig.branchStyles[sb] = { color: PALETTE[i % PALETTE.length] };
    });
    this._plotTabs.push({ name: label, state });
    this._rerenderFileTabBar();
    // Auto-switch to the newly added tab
    this._switchPlotTab(this._plotTabs.length - 1);
  }

  _switchPlotTab(idx) {
    this._activeTabIdx = idx;
    this._state = this._plotTabs[idx].state;
    this._rerenderFileTabBar();
    this._updateHistoryButtons();
    // Re-render the sidebar content to reflect the new tab's data
    this._renderTab();
    this._refreshPlot();
    const hint = this.container.querySelector('#fep-plot-hint');
    if (hint) hint.style.display = this._state.rows.length ? 'none' : '';
  }

  _rerenderFileTabBar() {
    const bar = this.container.querySelector('#fep-file-tab-bar');
    if (!bar) return;
    if (!this._plotTabs.length) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    if(this._plotTabs.length>1){bar.innerHTML=`<div class="fep-compact-files"><button data-file-step="-1" ${this._activeTabIdx<=0?'disabled':''}>‹</button><select id="fep-active-file">${this._plotTabs.map((tab,index)=>`<option value="${index}" ${index===this._activeTabIdx?'selected':''}>${escapeHtml(tab.name)}</option>`).join('')}</select><button data-file-step="1" ${this._activeTabIdx>=this._plotTabs.length-1?'disabled':''}>›</button><span title="Files open">${this._plotTabs.length} files</span><button data-close-current title="Close current dataset">×</button></div>`;bar.querySelector('#fep-active-file').addEventListener('change',event=>this._switchPlotTab(Number(event.target.value)));bar.querySelectorAll('[data-file-step]').forEach(button=>button.addEventListener('click',()=>this._switchPlotTab(this._activeTabIdx+Number(button.dataset.fileStep))));bar.querySelector('[data-close-current]').addEventListener('click',()=>this._closePlotTab(this._activeTabIdx));return;}
    bar.innerHTML = this._plotTabs.map((tab, i) => `
      <button class="fep-file-tab ${i === this._activeTabIdx ? 'active' : ''}" data-idx="${i}" title="${tab.name}">
        <span>${tab.name}</span>
        <span class="fep-file-tab-close" data-close="${i}" title="Close tab">✕</span>
      </button>
    `).join('');
    // Bind tab clicks
    bar.querySelectorAll('.fep-file-tab').forEach(btn => {
      btn.addEventListener('click', e => {
        const closeBtn = e.target.closest('[data-close]');
        if (closeBtn) {
          e.stopPropagation();
          const closeIdx = Number(closeBtn.dataset.close);
          this._closePlotTab(closeIdx);
          return;
        }
        this._switchPlotTab(Number(btn.dataset.idx));
      });
    });
  }

  _closePlotTab(idx) {
    this._plotTabs.splice(idx, 1);
    if (!this._plotTabs.length) {
      // Back to manual mode
      this._activeTabIdx = -1;
      this._state = createState();
      this._rerenderFileTabBar();
      this._renderTab();
      this._refreshPlot();
      return;
    }
    // Switch to nearest remaining tab
    const newIdx = Math.min(idx, this._plotTabs.length - 1);
    this._switchPlotTab(newIdx);
  }

  _applyRows(rows) {
    this._state.rows = rows;
    this._absorbElectrons(this._state);
    const sbs = getSubBranches(rows);
    sbs.forEach((sb, i) => {
      if (!this._state.styleConfig.branchStyles[sb])
        this._state.styleConfig.branchStyles[sb] = { color: PALETTE[i % PALETTE.length] };
    });
    this._refreshPlot();
    const tabBody = this.container.querySelector('#fep-tab-body');
    if (tabBody && this._state.activeTab === 'data') this._renderPreview(tabBody);
  }

  _renderPreview(body) {
    const rows = this._state.rows;
    const sec  = body.querySelector('#fep-data-preview-section');
    const wrap = body.querySelector('#fep-preview-wrap');
    const cnt  = body.querySelector('#fep-row-count');
    if (!sec || !wrap) return;
    if (!rows.length)  { sec.style.display = 'none'; return; }
    sec.style.display = '';
    if (cnt) cnt.textContent = `${rows.length} rows`;
    const main = this._mainPath(this._state), names = this._state.reaction?.labels || {};
    wrap.innerHTML = `<table class="fep-table fep-edit-table"><thead><tr><th title="Position on the reaction coordinate">Step</th><th>Path</th><th>G (eV)</th><th title="State name, e.g. *COOH or CO2 + *">Label</th><th></th></tr></thead><tbody>${rows.map((r, i) => {
      const hint = !r.label && r.subBranch === main && names[r.branch] ? names[r.branch] : '';
      return `<tr data-i="${i}">
        <td><input class="fep-cell fep-cell-n" type="number" step="1" data-f="branch" value="${r.branch}"></td>
        <td><input class="fep-cell" data-f="subBranch" value="${escapeHtml(r.subBranch)}"></td>
        <td><input class="fep-cell fep-cell-e" type="number" step="0.01" data-f="energy" value="${r.energy}"></td>
        <td><input class="fep-cell" data-f="label" value="${escapeHtml(r.label ?? '')}" placeholder="${escapeHtml(hint)}"></td>
        <td><button class="fep-cell-del" data-del="${i}" title="Delete this row">×</button></td></tr>`;
    }).join('')}</tbody></table>`;
    if (wrap._bound) return;
    wrap._bound = true;
    const commit = (el, structural) => {
      const i = Number(el.closest('tr')?.dataset.i), r = this._state.rows[i]; if (!r) return;
      const f = el.dataset.f;
      if (f === 'branch') { const v = parseInt(el.value); if (!Number.isFinite(v)) return; r.branch = v; }
      else if (f === 'energy') { const v = parseFloat(el.value); if (!Number.isFinite(v)) return; r.energy = v; }
      else if (f === 'subBranch') { const v = el.value.trim(); if (!v) return; r.subBranch = v; }
      else if (f === 'label') { const v = el.value.trim(); if (v) r.label = v; else delete r.label; }
      // A structural change rebuilds the table; wait until the browser has finished moving focus
      if (structural) setTimeout(() => this._applyRows(this._state.rows), 0); else this._refreshPlot();
      const manual = body.querySelector('#fep-manual'); if (manual) manual.value = rowsToText(this._state.rows);
    };
    wrap.addEventListener('input', e => { const el = e.target.closest('[data-f]'); if (el && (el.dataset.f === 'energy' || el.dataset.f === 'label')) commit(el, false); });
    wrap.addEventListener('change', e => { const el = e.target.closest('[data-f]'); if (el) commit(el, el.dataset.f === 'branch' || el.dataset.f === 'subBranch'); });
    wrap.addEventListener('click', e => {
      const del = e.target.closest('[data-del]'); if (!del) return;
      this._state.rows.splice(Number(del.dataset.del), 1);
      this._applyRows(this._state.rows);
      const manual = body.querySelector('#fep-manual'); if (manual) manual.value = rowsToText(this._state.rows);
    });
  }


  // ═══════════════════════════════════════════════════════════════════════════
  //  REACTION TAB — presets, applied potential, limiting potential, ΔG labels
  // ═══════════════════════════════════════════════════════════════════════════
  _buildReactionTab(body) {
    const st = this._state, r = st.reaction = migrateReaction(st.reaction);
    const xs = [...new Set(st.rows.map(row => row.branch))].sort((a, b) => a - b);
    const per = stepElectrons(st.rows, r);
    const preset = presetById(r.preset);
    const opt = (v, cur, label) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label}</option>`;
    const noData = !st.rows.length;
    body.innerHTML = `
      <div class="fep-section">
        <div class="fep-sh"><span class="fep-si">⚗</span><span class="fep-st">Reaction</span></div>
        <div class="fep-row"><span class="fep-lbl">Preset</span>
          <select class="fep-sel" data-rx="preset">${REACTION_PRESETS.map(p => opt(p.id, r.preset, p.name)).join('')}</select></div>
        <p class="fep-rx-note">${escapeHtml(preset.note)}</p>
        <div class="fep-row"><span class="fep-lbl">Type</span>
          <select class="fep-sel" data-rx="direction">
            ${opt('reduction', r.direction, 'Reduction — consumes H⁺ + e⁻')}
            ${opt('oxidation', r.direction, 'Oxidation — releases H⁺ + e⁻')}
            ${opt('none', r.direction, 'No electrochemistry (plot only)')}
          </select></div>
        <div class="fep-row"><span class="fep-lbl">U<sub>eq</sub></span>
          <input class="fep-inp fep-inp-sm" type="number" step="0.01" data-rx="ueq" value="${r.ueq ?? ''}" placeholder="—">
          <span class="fep-unit">V vs RHE</span></div>
        <p class="fep-rx-hint">Energies are taken as entered at U = 0 V vs RHE.</p>
      </div>

      <div class="fep-section" data-fold="fep-rx-steps">
        <div class="fep-sh"><span class="fep-si">⇢</span><span class="fep-st">Steps</span><span class="fep-sh-meta">${xs.length} steps</span></div>
        ${noData ? '<p class="fep-rx-hint">Load or enter data first; one row appears here for each step.</p>' : `
        <table class="fep-table fep-rx-steps"><thead><tr><th>Step</th><th>State</th><th title="H⁺ + e⁻ pairs transferred to reach this step from the previous one">H⁺/e⁻</th></tr></thead><tbody>
          ${xs.map((x, i) => `<tr><td>${x}</td>
            <td><input class="fep-inp" data-rx-label="${x}" value="${escapeHtml(r.labels[x] ?? '')}" placeholder="e.g. *OOH"></td>
            <td>${i === 0 ? '<span class="fep-rx-dim">start</span>' : `<select class="fep-sel fep-sel-xs" data-rx-e="${x}">${[0, 1, 2, 3, 4].map(n => opt(n, per.get(x), n === 0 ? '0 (chemical)' : String(n))).join('')}</select>`}</td></tr>`).join('')}
        </tbody></table>`}
      </div>

      <div class="fep-section">
        <div class="fep-sh"><span class="fep-si">⚡</span><span class="fep-st">Applied potential</span></div>
        <div class="fep-row fep-rx-u">
          <input type="range" min="-3" max="3" step="0.01" data-rx="U" value="${r.U}">
          <input class="fep-inp fep-inp-sm" type="number" step="0.01" data-rx="Unum" value="${r.U}">
          <span class="fep-unit">V</span></div>
        <div class="fep-row"><span class="fep-lbl">Scale</span>
          <select class="fep-sel fep-sel-xs" data-rx="scale">${opt('RHE', r.scale, 'RHE')}${opt('SHE', r.scale, 'SHE')}</select>
          <span class="fep-lbl" data-rx-ph-wrap ${r.scale === 'SHE' ? '' : 'hidden'}>pH</span>
          <input class="fep-inp fep-inp-sm" type="number" step="0.1" min="0" max="14" data-rx="pH" value="${r.pH}" ${r.scale === 'SHE' ? '' : 'hidden'}></div>
        <div class="fep-row" style="gap:6px">
          <button class="fep-btn fep-btn-s" data-rx-act="zero">0 V</button>
          <button class="fep-btn fep-btn-p" data-rx-act="ul" title="Set the potential to the limiting potential of the main path">U = U<sub>L</sub></button>
        </div>
        <label class="fep-ck-row"><input type="checkbox" data-rx="showPotential" ${r.showPotential ? 'checked' : ''}> Write U on the plot</label>
      </div>

      <div class="fep-section">
        <div class="fep-sh"><span class="fep-si">∑</span><span class="fep-st">Limiting potential</span></div>
        <div data-rx-results></div>
      </div>

      <div class="fep-section">
        <div class="fep-sh"><span class="fep-si">Δ</span><span class="fep-st">ΔG labels &amp; highlight</span></div>
        <div class="fep-row"><span class="fep-lbl">ΔG labels</span>
          <select class="fep-sel" data-rx-dg="mode">${opt('off', r.dg.mode, 'Off')}${opt('pds', r.dg.mode, 'Potential-determining step only')}${opt('all', r.dg.mode, 'Every step')}</select></div>
        <div class="fep-row"><span class="fep-lbl">Position</span>
          <select class="fep-sel" data-rx-dg="place">${opt('along', r.dg.place, 'Along the line')}${opt('flat', r.dg.place, 'Horizontal')}</select></div>
        <div class="fep-row"><span class="fep-lbl">Decimals</span>
          <select class="fep-sel fep-sel-xs" data-rx-dg="decimals">${[1, 2, 3].map(n => opt(n, r.dg.decimals, n)).join('')}</select>
          <span class="fep-lbl">Size (pt)</span><input class="fep-inp fep-inp-sm" type="number" min="4" max="30" step="0.5" data-rx-dg="size" value="${r.dg.size}"></div>
        <label class="fep-ck-row"><input type="checkbox" data-rx-dg="sign" ${r.dg.sign ? 'checked' : ''}> Show + for uphill steps</label>
        <label class="fep-ck-row"><input type="checkbox" data-rx-hl="on" ${r.highlight.on ? 'checked' : ''}> Highlight the potential-determining step</label>
        <div class="fep-row"><span class="fep-lbl">For</span>
          <select class="fep-sel" data-rx-hl="paths">${opt('main', r.highlight.paths, 'Main path')}${opt('all', r.highlight.paths, 'Every path')}</select>
          <input type="color" data-rx-hl="color" value="${r.highlight.color}" title="Highlight colour"></div>
      </div>`;
    body.querySelectorAll('[data-fold]').forEach(sec => foldSection(sec, { key: sec.dataset.fold, heading: sec.querySelector('.fep-sh'), open: true }));
    this._renderReactionResults(body);

    // The sidebar body is shared by all tabs and this tab redraws itself: replace, never stack, its listeners
    this._rxAbort?.abort();
    this._rxAbort = new AbortController();
    const signal = this._rxAbort.signal;
    const update = (rebuild = false) => { this._refreshPlot(); if (rebuild) this._buildReactionTab(body); else this._renderReactionResults(body); };
    const num = v => (v === '' || v === null || !Number.isFinite(Number(v)) ? null : Number(v));
    body.addEventListener('input', e => {
      if (this._state.activeTab !== 'reaction') return;
      const t = e.target, k = t.dataset.rx;
      if (k === 'U' || k === 'Unum') {
        r.U = Math.max(-10, Math.min(10, Number(t.value) || 0));
        body.querySelector(k === 'U' ? '[data-rx="Unum"]' : '[data-rx="U"]').value = r.U;
        update();
      } else if (k === 'pH') { r.pH = Number(t.value) || 0; update(); }
      else if (k === 'ueq') { r.ueq = num(t.value); update(); }
      else if (t.dataset.rxLabel !== undefined) { r.labels[t.dataset.rxLabel] = t.value; }
      else if (t.dataset.rxDg === 'size') { r.dg.size = Number(t.value) || 11; update(); }
    }, { signal });
    body.addEventListener('change', e => {
      if (this._state.activeTab !== 'reaction') return;
      const t = e.target, k = t.dataset.rx;
      if (k === 'preset') {
        Object.assign(r, applyPreset(r, t.value, st.rows));
        if (r.direction !== 'none' && r.dg.mode === 'off') r.dg.mode = 'pds';
        update(true);
        const p = presetById(t.value), xsN = new Set(st.rows.map(row => row.branch)).size;
        if (p.id !== 'custom' && st.rows.length && xsN !== p.states.length) showMessage(`${p.name} has ${p.states.length} states but your data has ${xsN} steps. The first ${Math.min(xsN, p.states.length)} were filled in — check the Steps list.`, 'warning');
      } else if (k === 'direction') { r.direction = t.value; update(); }
      else if (k === 'scale') {
        const rhe = toRHE(Number(r.U) || 0, r.scale, Number(r.pH) || 0, r.T);
        r.scale = t.value; r.U = +fromRHE(rhe, r.scale, Number(r.pH) || 0, r.T).toFixed(3);
        update(true);
      } else if (k === 'showPotential') { r.showPotential = t.checked; update(); }
      else if (t.dataset.rxE !== undefined) { r.electrons[t.dataset.rxE] = Number(t.value); update(); }
      else if (t.dataset.rxDg) { const key = t.dataset.rxDg; r.dg[key] = t.type === 'checkbox' ? t.checked : key === 'decimals' ? Number(t.value) : t.value; update(); }
      else if (t.dataset.rxHl) { const key = t.dataset.rxHl; r.highlight[key] = t.type === 'checkbox' ? t.checked : t.value; update(); }
    }, { signal });
    body.addEventListener('click', e => {
      if (this._state.activeTab !== 'reaction') return;
      const act = e.target.closest('[data-rx-act]')?.dataset.rxAct;
      if (act === 'zero') { r.U = 0; update(true); }
      if (act === 'ul') {
        const main = this._scienceFor(st).results.find(p => p.main);
        if (!main?.pds) { showMessage('No limiting potential yet: choose a reaction type and mark at least one H⁺/e⁻ step.', 'warning'); return; }
        r.U = +fromRHE(main.UL, r.scale, Number(r.pH) || 0, r.T).toFixed(3);
        update(true);
      }
    }, { signal });
  }

  _renderReactionResults(body) {
    const box = body.querySelector('[data-rx-results]');
    if (!box) return;
    const st = this._state, r = st.reaction;
    if (!st.rows.length) { box.innerHTML = '<p class="fep-rx-hint">No data yet.</p>'; return; }
    if (r.direction === 'none') { box.innerHTML = '<p class="fep-rx-hint">Choose a reduction or oxidation reaction to calculate the limiting potential.</p>'; return; }
    const { results } = this._scienceFor(st);
    const pts = this._labelsFor(st).points;
    const plain = s => pts.get(`${s.subBranch}|${s.branch}`) || r.labels[s.branch] || `step ${s.branch}`;
    const name = s => escapeHtml(plain(s));
    const v = x => (x == null ? '—' : x.toFixed(2).replace('-', '−'));
    const rowsHtml = results.map(p => `<tr class="${p.main ? 'fep-rx-main' : ''}">
        <td>${escapeHtml(st.styleConfig.legendLabels?.[p.name] || p.name)}${p.main ? ' <small>main</small>' : ''}</td>
        <td>${p.pds ? `${name(p.pds.from)} → ${name(p.pds.to)}` : '—'}</td>
        <td>${p.dGmax == null ? '—' : formatDG(p.dGmax, { unit: false })}</td>
        <td>${v(p.UL)}</td><td>${v(p.eta)}</td></tr>`).join('');
    const chem = results.filter(p => p.chemicalMax && p.chemicalMax.dG > 0 && (!p.pds || p.chemicalMax.dG > Math.abs(p.dGmax ?? 0)));
    box.innerHTML = `<table class="fep-table fep-rx-res"><thead><tr><th>Path</th><th>Potential-determining step</th><th title="Per H⁺/e⁻ pair, at U = 0 V vs RHE">ΔG<sub>max</sub> (eV)</th><th>U<sub>L</sub> (V)</th><th>η (V)</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <p class="fep-rx-hint">U<sub>L</sub> vs RHE${r.ueq == null ? '. Enter U<sub>eq</sub> above to get the overpotential η.' : `; η relative to U<sub>eq</sub> = ${Number(r.ueq).toFixed(2)} V.`}</p>
      ${chem.map(p => `<p class="fep-rx-warn">${escapeHtml(p.name)}: the chemical step ${name(p.chemicalMax.from)} → ${name(p.chemicalMax.to)} is uphill by ${p.chemicalMax.dG.toFixed(2)} eV and does not change with potential.</p>`).join('')}
      <button class="fep-btn fep-btn-s" data-rx-csv title="Path, potential-determining step, ΔGmax, UL and η of every path">Download table (CSV)</button>`;
    box.querySelector('[data-rx-csv]').addEventListener('click', () => {
      const q = t => `"${String(t ?? '').replace(/"/g, '""')}"`, f = x => (x == null ? '' : x.toFixed(4));
      const lines = ['path,main,potential_determining_step,dG_max_eV,U_L_V_vs_RHE,eta_V,largest_uphill_chemical_step_eV'];
      results.forEach(p => lines.push([q(st.styleConfig.legendLabels?.[p.name] || p.name), p.main ? 'yes' : '', q(p.pds ? `${plain(p.pds.from)} -> ${plain(p.pds.to)}` : ''), f(p.dGmax), f(p.UL), f(p.eta), p.chemicalMax && p.chemicalMax.dG > 0 ? p.chemicalMax.dG.toFixed(4) : ''].join(',')));
      lines.push('', `# ${r.direction}; U_eq = ${r.ueq ?? 'not set'} V; computational hydrogen electrode`);
      downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), `${(st.exportConfig.prefix || '').replace(/[^\w.-]+/g, '_')}limiting_potentials.csv`);
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  STYLE TAB
  // ═══════════════════════════════════════════════════════════════════════════
  _buildStyleTab(body) {
    const sc  = this._state.styleConfig;
    const ac  = this._state.axisConfig;
    const sbs = getSubBranches(this._state.rows);

    const axisSect = (side, label) => {
      const cfg = ac[side];
      const isY = side==='left' || side==='right';
      const rangeLabel = isY ? 'Auto Y' : 'Auto X';
      const minId = isY ? `ax-${side}-ymin` : `ax-${side}-xmin`;
      const maxId = isY ? `ax-${side}-ymax` : `ax-${side}-xmax`;
      
      return `
        <div class="fep-subsect">
          <b class="fep-sub-title">${label}</b>
          <label class="fep-ck-row"><input type="checkbox" id="ax-${side}-show" ${cfg.show?'checked':''}> Show axis</label>
          <label class="fep-ck-row"><input type="checkbox" id="ax-${side}-ticks" ${cfg.showTicks?'checked':''}> Major ticks</label>
          <label class="fep-ck-row"><input type="checkbox" id="ax-${side}-minor" ${cfg.showMinorTicks?'checked':''}> Minor ticks</label>
          <label class="fep-ck-row"><input type="checkbox" id="ax-${side}-lbls" ${cfg.showLabels?'checked':''}> Tick labels</label>
          <div class="fep-row">
            <span class="fep-lbl">Maj len</span>
            <input class="fep-inp fep-inp-sm" type="number" id="ax-${side}-tlen" value="${cfg.tickLen}" min="1" max="20">
            <span class="fep-lbl">Min len</span>
            <input class="fep-inp fep-inp-sm" type="number" id="ax-${side}-mlen" value="${cfg.minorTickLen}" min="1" max="20">
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Direction</span>
            <select class="fep-sel" id="ax-${side}-dir">
              <option value="out" ${cfg.tickDir==='out'?'selected':''}>Out</option>
              <option value="in"  ${cfg.tickDir==='in' ?'selected':''}>In</option>
            </select>
          </div>
          <label class="fep-ck-row"><input type="checkbox" id="ax-${side}-auto" ${cfg.auto?'checked':''}> ${rangeLabel}</label>
          <div class="fep-row" id="ax-${side}-range" style="${cfg.auto?'display:none':''}">
            <span class="fep-lbl">Min</span><input class="fep-inp fep-inp-sm" id="${minId}" value="${cfg.min??''}">
            <span class="fep-lbl">Max</span><input class="fep-inp fep-inp-sm" id="${maxId}" value="${cfg.max??''}">
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Interval</span>
            <input class="fep-inp fep-inp-sm" id="ax-${side}-maj" placeholder="auto" value="${cfg.majInterval??''}">
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Decimals</span>
            <select class="fep-sel" id="ax-${side}-dec">
              <option value="" ${cfg.decimals==null?'selected':''}>Auto</option>
              <option value="0" ${cfg.decimals===0?'selected':''}>0</option>
              <option value="1" ${cfg.decimals===1?'selected':''}>1</option>
              <option value="2" ${cfg.decimals===2?'selected':''}>2</option>
              <option value="3" ${cfg.decimals===3?'selected':''}>3</option>
              <option value="4" ${cfg.decimals===4?'selected':''}>4</option>
            </select>
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Label</span>
            <input class="fep-inp" id="ax-${side}-label" value="${cfg.label??''}">
          </div>
        </div>`;
    };

    let templateHtml = '';
    if (this._plotTabs.length > 1) {
      templateHtml = `
        <div class="fep-section" style="background: color-mix(in srgb, var(--accent) 3%, transparent); border-bottom: 1px solid var(--border-hi)">
          <div class="fep-sh"><span class="fep-si">⧉</span><span class="fep-st">Style Template</span></div>
          <button class="fep-btn fep-btn-p fep-btn-full" id="fep-apply-template-btn">Apply Current Style as Template…</button>
        </div>`;
    }

    const fc = sc.fontConfig || {
      axisLabel:  { family: 'Arial', size: 13.5, weight: 'normal', color: null },
      tickNumber: { family: 'Arial', size: 11.5, weight: 'normal', color: null },
      legend:     { family: 'Arial', size: 10.5, weight: 'normal', color: null },
      legendPos:  'top-right'
    };

    migrateStyleConfig(sc);
    body.innerHTML = `
      ${templateHtml}

      ${this._accordion('Labels &amp; look', 'look', this._lookHtml(sc, sbs))}

      ${this._accordion('Axes — Bottom / Top', 'axbt', axisSect('bottom','▼ Bottom') + axisSect('top','▲ Top'))}
      ${this._accordion('Axes — Left / Right', 'axlr', axisSect('left','◀ Left') + axisSect('right','▶ Right'))}

      ${this._accordion('Levels', 'line', this._levelsHtml(sc))}

      ${this._accordion('Connecting lines', 'conn', `
        <div class="fep-row">
          <span class="fep-lbl">Type</span>
          <select class="fep-sel" id="ls-type">
            <option value="dashed" ${sc.lineType==='dashed'?'selected':''}>Dashed</option>
            <option value="solid"  ${sc.lineType==='solid' ?'selected':''}>Solid</option>
            <option value="dotted" ${sc.lineType==='dotted'?'selected':''}>Dotted</option>
          </select>
        </div>
        <div class="fep-row">
          <span class="fep-lbl">Width</span>
          <input class="fep-inp fep-inp-sm" type="number" id="ls-width" value="${sc.lineWidth}" step="0.5" min="0.5" max="8">
          <span class="fep-unit-hint">sticks are 1.4× this</span>
        </div>
      `)}

      ${this._accordion('Paths', 'bc', `
        <label class="fep-bc-palette"><span>Palette</span>
          <select class="fep-sel" id="bc-palette" ${sbs.length ? '' : 'disabled'}><option value="">Apply a palette…</option>${paletteOptions('').replace(/ selected/g, '')}</select>
        </label>
        <div id="fep-branch-colors">
          ${sbs.length ? `<div class="fep-bc-head"><span>Path</span><span>Colour</span><span title="Connecting lines of this path">Lines</span><span title="Symbol on this path's levels">Symbol</span><span></span></div>` + sbs.map((sb, i) => {
              const bsc = sc.branchStyles[sb] || {};
              const col = bsc.color || PALETTE[i % PALETTE.length];
              const custom = !!(bsc.lineType || bsc.pointShape);
              const legacyPill = bsc.pointShape === 'pill' ? `<option value="pill" selected>▬</option>` : '';
              return `
                <div class="fep-bc-row ${custom ? 'custom' : ''}">
                  <span class="fep-bc-label" title="${escapeHtml(sb)}">${custom ? '<i class="fep-bc-dot" title="This path has its own lines or symbol"></i>' : ''}${escapeHtml(sb)}</span>
                  <input type="color" class="fep-color-inp" id="bc-${sb}" data-sb="${sb}" value="${col}">
                  <select class="fep-sel fep-sel-xs" id="bcl-${sb}" data-sb="${sb}" title="Connecting lines of this path">
                    <option value="">—</option>
                    <option value="solid"  ${bsc.lineType==='solid' ?'selected':''}>solid</option>
                    <option value="dashed" ${bsc.lineType==='dashed'?'selected':''}>dashed</option>
                    <option value="dotted" ${bsc.lineType==='dotted'?'selected':''}>dotted</option>
                  </select>
                  <select class="fep-sel fep-sel-xs" id="bcs-${sb}" data-sb="${sb}" title="Symbol on this path's levels">
                    <option value="">—</option>
                    <option value="circle"   ${bsc.pointShape==='circle'  ?'selected':''}>●</option>
                    <option value="square"   ${bsc.pointShape==='square'  ?'selected':''}>■</option>
                    <option value="triangle" ${bsc.pointShape==='triangle'?'selected':''}>▲</option>
                    <option value="diamond"  ${bsc.pointShape==='diamond' ?'selected':''}>◆</option>
                    <option value="none"     ${bsc.pointShape==='none'    ?'selected':''}>none</option>${legacyPill}
                  </select>
                  <button class="fep-cell-del" data-bc-reset="${escapeHtml(sb)}" title="Use the general Levels and Connecting lines settings again" ${custom ? '' : 'style="visibility:hidden"'}>↺</button>
                </div>`;
            }).join('') + `<p class="fep-note">— means the path follows the Levels and Connecting lines sections. A blue dot marks a path with its own style; ↺ resets it.</p>` : '<div class="fep-empty">Load data first</div>'}
        </div>
      `)}

      ${this._accordion('Legend', 'leg', `
        <label class="fep-ck-row"><input type="checkbox" id="leg-show" ${sc.showLegend?'checked':''}> Show legend</label>
        <label class="fep-ck-row"><input type="checkbox" id="sc-grid"  ${sc.gridLines ?'checked':''}> Grid lines</label>
        ${sbs.map(sb => `
          <div class="fep-row">
            <span class="fep-lbl">${sb}</span>
            <input class="fep-inp" data-sb="${sb}" id="ll-${sb}" placeholder="custom label…" value="${sc.legendLabels[sb]||''}">
          </div>`).join('')}
      `)}

      ${this._accordion('Typography', 'typo', `
        <div class="fep-subsect">
          <b class="fep-sub-title">Axis Labels</b>
          <div class="fep-row">
            <span class="fep-lbl">Family</span>
            <select class="fep-sel" id="typo-ax-fam">
              ${figureFontOptions(fc.axisLabel?.family)}
            </select>
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Size (pt)</span>
            <input class="fep-inp fep-inp-sm" type="number" id="typo-ax-sz" step="0.5" min="4" max="36">
            <span class="fep-lbl">Weight</span>
            <select class="fep-sel" id="typo-ax-wt">
              <option value="normal">Normal</option>
              <option value="bold">Bold</option>
              <option value="italic">Italic</option>
              <option value="bold italic">Bold Italic</option>
            </select>
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Color</span>
            <input type="color" class="fep-color-inp" id="typo-ax-cl" style="flex:1">
            <button class="fep-btn fep-btn-xs" id="typo-ax-cl-reset">Auto</button>
          </div>
        </div>

        <div class="fep-subsect" style="margin-top:12px">
          <b class="fep-sub-title">Tick Labels</b>
          <div class="fep-row">
            <span class="fep-lbl">Family</span>
            <select class="fep-sel" id="typo-tk-fam">
              ${figureFontOptions(fc.tickNumber?.family)}
            </select>
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Size</span>
            <input class="fep-inp fep-inp-sm" type="number" id="typo-tk-sz" step="0.5" min="4" max="36">
            <span class="fep-lbl">Weight</span>
            <select class="fep-sel" id="typo-tk-wt">
              <option value="normal">Normal</option>
              <option value="bold">Bold</option>
              <option value="italic">Italic</option>
              <option value="bold italic">Bold Italic</option>
            </select>
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Color</span>
            <input type="color" class="fep-color-inp" id="typo-tk-cl" style="flex:1">
            <button class="fep-btn fep-btn-xs" id="typo-tk-cl-reset">Auto</button>
          </div>
        </div>

        <div class="fep-subsect" style="margin-top:12px">
          <b class="fep-sub-title">Legend Text</b>
          <div class="fep-row">
            <span class="fep-lbl">Family</span>
            <select class="fep-sel" id="typo-lg-fam">
              ${figureFontOptions(fc.legend?.family)}
            </select>
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Size</span>
            <input class="fep-inp fep-inp-sm" type="number" id="typo-lg-sz" step="0.5" min="4" max="36">
            <span class="fep-lbl">Weight</span>
            <select class="fep-sel" id="typo-lg-wt">
              <option value="normal">Normal</option>
              <option value="bold">Bold</option>
              <option value="italic">Italic</option>
              <option value="bold italic">Bold Italic</option>
            </select>
          </div>
          <div class="fep-row">
            <span class="fep-lbl">Color</span>
            <input type="color" class="fep-color-inp" id="typo-lg-cl" style="flex:1">
            <button class="fep-btn fep-btn-xs" id="typo-lg-cl-reset">Auto</button>
          </div>
          <div class="fep-row" style="margin-top:6px">
            <span class="fep-lbl">Position</span>
            <select class="fep-sel" id="typo-lg-pos">
              <option value="top-right">Top-Right</option>
              <option value="top-left">Top-Left</option>
              <option value="bottom-right">Bottom-Right</option>
              <option value="bottom-left">Bottom-Left</option>
              <option value="custom">Custom (Drag)</option>
            </select>
          </div>
        </div>
      `)}
    `;

    // Populate typography values
    const setSel = (id, val) => { const el = body.querySelector(`#${id}`); if (el) el.value = val || ''; };
    const setNum = (id, val) => { const el = body.querySelector(`#${id}`); if (el) el.value = val != null ? val : ''; };
    
    setSel('typo-ax-fam', fc.axisLabel?.family);
    setNum('typo-ax-sz',  fc.axisLabel?.size);
    setSel('typo-ax-wt',  fc.axisLabel?.weight);
    setSel('typo-ax-cl',  fc.axisLabel?.color || '#c8d6e5');

    setSel('typo-tk-fam', fc.tickNumber?.family);
    setNum('typo-tk-sz',  fc.tickNumber?.size);
    setSel('typo-tk-wt',  fc.tickNumber?.weight);
    setSel('typo-tk-cl',  fc.tickNumber?.color || '#c8d6e5');

    setSel('typo-lg-fam', fc.legend?.family);
    setNum('typo-lg-sz',  fc.legend?.size);
    setSel('typo-lg-wt',  fc.legend?.weight);
    setSel('typo-lg-cl',  fc.legend?.color || '#c8d6e5');
    setSel('typo-lg-pos', fc.legendPos);

    this._bindStyleEvents(body);
    this._bindLook(body);
  }

  /** State names, chemical text, stripes, title, panel letter, faded paths. */
  _lookHtml(sc, sbs) {
    const sl = sc.stateLabels, tt = sc.title, pl = sc.panelLetter;
    const o = (v, cur, l) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
    const main = this._mainPath(this._state);
    const labelled = this._state.rows.filter(r => r.label).length + Object.values(this._state.reaction?.labels || {}).filter(Boolean).length;
    return `
      <div class="fep-subsect">
        <b class="fep-sub-title">State names</b>
        <div class="fep-row"><span class="fep-lbl">Show</span>
          <select class="fep-sel" data-lk="stateLabels.mode">${o('off', sl.mode, 'Off')}${o('points', sl.mode, 'Beside each level')}${o('axis', sl.mode, 'Under the x-axis')}${o('both', sl.mode, 'Both')}</select></div>
        <div class="fep-row"><span class="fep-lbl">Place</span>
          <select class="fep-sel" data-lk="stateLabels.place">${o('auto', sl.place, 'Automatic')}${o('above', sl.place, 'Above')}${o('below', sl.place, 'Below')}</select>
          <span class="fep-lbl">pt</span><input class="fep-inp fep-inp-sm" type="number" step="0.5" min="4" max="20" data-lk="stateLabels.size" value="${sl.size}"></div>
        <div class="fep-row"><span class="fep-lbl">Axis tilt</span>
          <select class="fep-sel" data-lk="stateLabels.rotate">${o(0, sl.rotate, 'Flat')}${o(30, sl.rotate, '30°')}${o(45, sl.rotate, '45°')}${o(90, sl.rotate, '90°')}</select></div>
        <label class="fep-ck-row"><input type="checkbox" data-lk="stateLabels.mainOnly" ${sl.mainOnly ? 'checked' : ''}> Beside levels: only the main path${main ? ` (${escapeHtml(main)})` : ''}</label>
        <label class="fep-ck-row"><input type="checkbox" data-lk="chemText" ${sc.chemText !== false ? 'checked' : ''}> Chemical formatting (CO2 → CO₂, H+ → H⁺)</label>
        <p class="fep-note">${labelled ? `${labelled} names set.` : 'No names yet.'} Type them in the Data table (Label column) or the Reaction tab, or add a <code>label</code> column to the CSV. Use _{…} and ^{…} for anything else.</p>
      </div>
      <div class="fep-subsect" id="fep-bg-sub">${this._bgHtml(sc)}</div>
      <div class="fep-subsect">
        <b class="fep-sub-title">Title &amp; panel letter</b>
        <div class="fep-row"><span class="fep-lbl">Title</span><input class="fep-inp" data-lk="title.text" value="${escapeHtml(tt.text)}" placeholder="e.g. FeN3B"></div>
        <div class="fep-row"><span class="fep-lbl">Where</span>
          <select class="fep-sel" data-lk="title.pos">${o('inside-tl', tt.pos, 'Inside, top left')}${o('inside-tr', tt.pos, 'Inside, top right')}${o('above', tt.pos, 'Above the plot')}</select>
          <span class="fep-lbl">pt</span><input class="fep-inp fep-inp-sm" type="number" step="0.5" min="5" max="24" data-lk="title.size" value="${tt.size}"></div>
        <div class="fep-row"><span class="fep-lbl">Panel letter</span>
          <select class="fep-sel" data-lk="panelLetter.text">${['', 'a', 'b', 'c', 'd', '(a)', '(b)', '(c)', '(d)', 'A', 'B', 'C', 'D'].map(v => o(v, pl.text, v || 'None')).join('')}</select>
          <span class="fep-lbl">pt</span><input class="fep-inp fep-inp-sm" type="number" step="0.5" min="6" max="24" data-lk="panelLetter.size" value="${pl.size}"></div>
      </div>
      <div class="fep-subsect">
        <b class="fep-sub-title">Texts</b>
        <p class="fep-note">Click any text on the plot to select it: drag to move, drag the round handle to turn (Shift: 15° steps), and change its font, size, bold, italic and colour in the bar above it. Double-click (or Enter) to change the words; Delete hides it. Arrow keys nudge.</p>
        <div class="fep-row"><span class="fep-lbl">One font</span><select class="fep-sel" data-txt-font>${figureFontOptions(sc.fontConfig?.axisLabel?.family || 'Arial')}</select>
          <button class="fep-btn fep-btn-s" data-txt-cmd="font" title="Axis titles, numbers, legend, state names, labels and added texts">Use for all texts</button></div>
        <div class="fep-row">${this._txtHiddenCount() ? `<button class="fep-btn fep-btn-s" data-txt-cmd="show">Show ${this._txtHiddenCount()} hidden text${this._txtHiddenCount() === 1 ? '' : 's'}</button>` : ''}
          ${this._txtChangedCount() ? `<button class="fep-btn fep-btn-s" data-txt-cmd="reset" title="Moved, turned or restyled state names, labels, title and letter go back to normal">Reset ${this._txtChangedCount()} changed text${this._txtChangedCount() === 1 ? '' : 's'}</button>` : ''}</div>
      </div>
      <div class="fep-subsect">
        <b class="fep-sub-title">Paths</b>
        ${sbs.length ? `<table class="fep-look-paths"><thead><tr><th>Path</th><th title="Connect the states with lines. Off: stand-alone (off-path) states, e.g. a product reached by an arrow">Lines</th><th title="Draw in grey behind the others">Faded</th><th>In legend</th></tr></thead><tbody>
          ${sbs.map(sb => { const b = sc.branchStyles[sb] || {}; return `<tr><td>${escapeHtml(sb)}</td><td><input type="checkbox" data-lk-path="lines" data-sb="${escapeHtml(sb)}" ${b.offPath ? '' : 'checked'}></td><td><input type="checkbox" data-lk-path="faded" data-sb="${escapeHtml(sb)}" ${b.faded ? 'checked' : ''}></td><td><input type="checkbox" data-lk-path="legend" data-sb="${escapeHtml(sb)}" ${b.hideLegend ? '' : 'checked'}></td></tr>`; }).join('')}
        </tbody></table>
        ${main && sbs.length > 1 ? `<button class="fep-btn fep-btn-s fep-btn-full" data-lk-fade-others>Fade every path except ${escapeHtml(main)}</button>` : ''}` : '<div class="fep-empty">Load data first</div>'}
      </div>
      <div class="fep-subsect" id="fep-arrows">${this._arrowsHtml()}</div>`;
  }

  _arrowsHtml() {
    const st = this._state, opts = this._stateOptions(st), arrows = st.arrows || [];
    if (!st.rows.length) return '<b class="fep-sub-title">Arrows</b><div class="fep-empty">Load data first</div>';
    const sel = (cur, attr) => `<select class="fep-sel fep-sel-xs" ${attr}>${opts.map(x => `<option value="${escapeHtml(x.key)}" ${x.key === cur ? 'selected' : ''}>${escapeHtml(x.text)}</option>`).join('')}</select>`;
    const o = (v, cur, l) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${l}</option>`;
    return `<b class="fep-sub-title">Arrows</b>
      <div class="fep-arrow-new">${sel(opts[0]?.key, 'data-an="from"')}<span>→</span>${sel(opts[1]?.key ?? opts[0]?.key, 'data-an="to"')}<button class="fep-btn fep-btn-s" data-arrow-add>Add arrow</button></div>
      ${arrows.map(a => `<div class="fep-arrow-row" data-arrow="${a.id}">
        <div class="fep-arrow-ends">${sel(a.from, 'data-af="from"')}<span>→</span>${sel(a.to, 'data-af="to"')}</div>
        <div class="fep-pic-ctl">
          <input class="fep-inp" data-af="text" value="${escapeHtml(a.text || '')}" placeholder="text, e.g. −H2O">
          <select class="fep-sel fep-sel-xs" data-af="curve">${o(0, a.curve, 'straight')}${o(-0.35, a.curve, 'bend ↶')}${o(0.35, a.curve, 'bend ↷')}</select>
          <label><input type="checkbox" data-af="dashed" ${a.dashed ? 'checked' : ''}> dashed</label>
          <input type="color" class="fep-color-inp" data-af="color" value="${a.color || '#444444'}" title="Arrow colour">
          <button class="fep-cell-del" data-arrow-del title="Remove this arrow">×</button>
        </div></div>`).join('')}
      <p class="fep-note">For off-path states, switch off <b>Lines</b> for their path above, then point an arrow at them.</p>`;
  }

  /** Background: figure colour, plot-area colour, and striped bands (colours, width, solid or gradient). */
  _bgHtml(sc) {
    const ec = this._state.exportConfig, st = sc.stripes, o = (v, cur, l, extra = '') => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''} ${extra}>${l}</option>`;
    const mode = ec.background || 'white';
    return `
      <b class="fep-sub-title">Background</b>
      <div class="fep-row"><span class="fep-lbl">Figure</span>
        <select class="fep-sel" data-bg="mode">${o('white', mode, 'White')}${o('transparent', mode, 'Transparent', ec.format === 'jpg' ? 'disabled' : '')}${o('dark', mode, 'Dark')}${o('custom', mode, 'Custom colour…')}</select>
        <input type="color" class="fep-color-inp" data-bg="color" value="${ec.bgColor || '#f6f3ec'}" ${mode === 'custom' ? '' : 'hidden'} title="Figure background colour"></div>
      <div class="fep-row"><label class="fep-ck-row" style="flex:1"><input type="checkbox" data-bg="plot" ${sc.plotBg ? 'checked' : ''}> Colour the plot area</label>
        <input type="color" class="fep-color-inp" data-lk="plotBg" value="${sc.plotBg || '#f5f7fa'}" ${sc.plotBg ? '' : 'hidden'} title="Colour inside the axes"></div>
      <label class="fep-ck-row"><input type="checkbox" data-lk="stripes.on" ${st.on ? 'checked' : ''}> Striped bands behind the steps</label>
      <div class="fep-st-opts" ${st.on ? '' : 'hidden'}>
        <div class="fep-row"><span class="fep-lbl">Colour A</span><input type="color" class="fep-color-inp" data-lk="stripes.color" value="${st.color || '#eef1f5'}">
          <button class="fep-btn fep-btn-s" data-lk-reset="stripes.color" title="Back to the automatic light grey">Auto</button></div>
        <div class="fep-row"><span class="fep-lbl">Colour B</span><label class="fep-ck-row" title="Off: the bands in between show the background"><input type="checkbox" data-st2 ${st.color2 ? 'checked' : ''}> in between</label>
          <input type="color" class="fep-color-inp" data-lk="stripes.color2" value="${st.color2 || '#dde5ee'}" ${st.color2 ? '' : 'hidden'}></div>
        <div class="fep-row"><span class="fep-lbl">Band width</span><input type="range" min="20" max="100" step="5" data-stw value="${Math.round((st.width ?? 1) * 100)}" style="flex:1"><span class="fep-range-val" data-stw-val>${Math.round((st.width ?? 1) * 100)} %</span></div>
        <div class="fep-row"><span class="fep-lbl">Fill</span><select class="fep-sel" data-lk="stripes.fill">${o('solid', st.fill || 'solid', 'Solid')}${o('gradient', st.fill, 'Gradient')}</select></div>
        <div class="fep-grad-opts" ${st.fill === 'gradient' ? '' : 'hidden'}>
          <div class="fep-row"><span class="fep-lbl">Fades</span><select class="fep-sel" data-lk="stripes.dir">${o('up', st.dir || 'up', 'Upward (colour at the bottom)')}${o('down', st.dir, 'Downward (colour at the top)')}</select></div>
          <div class="fep-row"><span class="fep-lbl">Gone at</span><input type="range" min="10" max="100" step="5" data-lk="stripes.reach" value="${st.reach ?? 100}" style="flex:1"><span class="fep-range-val" data-reach-val>${st.reach ?? 100} %</span></div>
          <p class="fep-note">The colour fades evenly and is gone at this share of the plot height.</p>
        </div>
        ${this._bandsHtml(sc)}
      </div>`;
  }

  /** Single bands: each step's band can have its own colour or fill, or be hidden. */
  _bandsHtml(sc) {
    const st = sc.stripes, bands = st.bands || {};
    const steps = [...new Set(this._state.rows.map(r => r.branch))].sort((a, b) => a - b);
    if (!steps.length) return '';
    const names = this._labelsFor(this._state).axis;
    const colA = st.color || '#eef1f5', colB = st.color2 || '';
    const custom = Object.values(bands).filter(b => b && (b.color || b.fill || b.dir || b.reach || b.hidden)).length;
    const o = (v, cur, l) => `<option value="${v}" ${(cur || '') === v ? 'selected' : ''}>${l}</option>`;
    return `<details class="fep-bands" ${this._bandsOpen ? 'open' : ''}><summary>Single bands${custom ? ` <em>${custom} changed</em>` : ''}</summary>
      <div class="fep-bands-head"><span>Step</span><span>Colour</span><span>Fill</span><span title="Where this band's gradient is gone, in % of the plot height">Gone at</span><span title="Show this band">Show</span><span></span></div>
      ${steps.map((u, i) => {
        const b = bands[u] || {}, own = !!(b.color || b.fill || b.dir || b.reach || b.hidden);
        const base = i % 2 === 0 ? colA : colB;
        const name = names.get(u);
        return `<div class="fep-band-row ${own ? 'own' : ''}" data-band="${u}">
          <span class="fep-band-name" title="${escapeHtml(name || '')}">${own ? '<i class="fep-bc-dot"></i>' : ''}${u}${name ? ` <small>${escapeHtml(name)}</small>` : ''}</span>
          <input type="color" class="fep-color-inp" data-bf="color" value="${b.color || base || '#ffffff'}" title="${b.color ? 'Own colour' : base ? 'Same as the others' : 'No band here yet; pick a colour to add one'}">
          <select class="fep-sel fep-sel-xs" data-bf="fill" title="Solid, or a gradient fading up or down, for this band">${(() => { const cur = b.fill === 'solid' ? 'solid' : b.fill === 'gradient' ? (b.dir || st.dir || 'up') : ''; return o('', cur, '—') + o('solid', cur, 'solid') + o('up', cur, '↑ fade') + o('down', cur, '↓ fade'); })()}</select>
          <input class="fep-inp fep-band-pct" type="number" min="10" max="100" step="5" data-bf="reach" value="${b.reach ?? ''}" placeholder="${st.reach ?? 100}" title="Gradient gone at this % of the plot height (empty: ${st.reach ?? 100} % as set above)">
          <input type="checkbox" data-bf="show" ${b.hidden ? '' : 'checked'} title="Show this band">
          <button class="fep-cell-del" data-bf="reset" title="Back to the settings above" ${own ? '' : 'style="visibility:hidden"'}>↺</button>
        </div>`;
      }).join('')}
      <p class="fep-note">— follows the settings above. Fade ↑ has the colour at the bottom, fade ↓ at the top. “Gone at” sets how far up (or down) the plot a band's gradient reaches; empty follows the value above. Pick a colour on a step that has no band to add one there.</p></details>`;
  }

  /** Light or dark text and lines for the export background (a custom colour picks by its brightness). */
  _bgIsDark(ec) {
    if (ec.background === 'dark') return true;
    if (ec.background !== 'custom') return false;
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(ec.bgColor || '');
    if (!m) return false;
    const lin = v => { const c = parseInt(v, 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(m[1]) + 0.7152 * lin(m[2]) + 0.0722 * lin(m[3]) < 0.18;
  }

  _bindLook(body) {
    const sec = body.querySelector('#fep-acc-look'); if (!sec) return;
    const sc = this._state.styleConfig, st = this._state;
    const bgSub = sec.querySelector('#fep-bg-sub');
    const redrawBg = () => { if (bgSub) bgSub.innerHTML = this._bgHtml(sc); };
    // Single bands
    const bandOf = t => { const row = t.closest('[data-band]'); if (!row) return null; const step = Number(row.dataset.band); sc.stripes.bands ||= {}; return (sc.stripes.bands[step] ||= {}); };
    bgSub?.addEventListener('toggle', e => { if (e.target.matches('.fep-bands')) this._bandsOpen = e.target.open; }, true);
    // Keep a row's "changed" dot, reset button and the list count in step without rebuilding the list
    const markBand = row => {
      if (!row) return;
      const b = sc.stripes.bands?.[Number(row.dataset.band)] || {}, own = !!(b.color || b.fill || b.dir || b.reach || b.hidden);
      row.classList.toggle('own', own);
      const name = row.querySelector('.fep-band-name'), dot = name?.querySelector('.fep-bc-dot');
      if (own && !dot) name.insertAdjacentHTML('afterbegin', '<i class="fep-bc-dot"></i>'); else if (!own && dot) dot.remove();
      const reset = row.querySelector('[data-bf="reset"]'); if (reset) reset.style.visibility = own ? '' : 'hidden';
      const n = Object.values(sc.stripes.bands || {}).filter(x => x && (x.color || x.fill || x.dir || x.reach || x.hidden)).length;
      const sum = bgSub.querySelector('.fep-bands summary'); if (sum) sum.innerHTML = `Single bands${n ? ` <em>${n} changed</em>` : ''}`;
    };
    // Clicking a band's "Gone at" box opens a slider under that band
    const closeSlider = () => bgSub.querySelector('.fep-band-slider')?.remove();
    const openSlider = box => {
      const row = box.closest('[data-band]'); if (!row) return;
      if (row.nextElementSibling?.classList.contains('fep-band-slider')) return;
      closeSlider();
      const step = Number(row.dataset.band), gen = sc.stripes.reach ?? 100;
      const cur = sc.stripes.bands?.[step]?.reach ?? gen;
      row.insertAdjacentHTML('afterend', `<div class="fep-band-slider" data-slider-for="${step}">
        <span>Step ${step}: gone at</span>
        <input type="range" min="10" max="100" step="1" value="${cur}" data-bslider aria-label="Step ${step}: gradient gone at, % of the plot height">
        <b data-bslider-val>${cur} %</b>
        <button type="button" class="fep-btn fep-btn-s" data-bslider-general title="Use the general value (${gen} %)">General</button>
        <button type="button" class="fep-btn fep-btn-s" data-bslider-done>Done</button></div>`);
      row.nextElementSibling.querySelector('[data-bslider]').focus();
    };
    let quietFocus = false;   // focus returned to the box after Escape must not reopen the slider
    bgSub?.addEventListener('focusin', e => { if (e.target.dataset?.bf === 'reach' && !quietFocus) openSlider(e.target); });
    bgSub?.addEventListener('pointerdown', e => {
      if (e.target.dataset?.bf === 'reach') { setTimeout(() => openSlider(e.target), 0); return; }
      if (e.target.closest('.fep-band-slider')) return;
      closeSlider();
    });
    bgSub?.addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.closest('.fep-band-slider')) { const step = e.target.closest('.fep-band-slider').dataset.sliderFor; closeSlider(); quietFocus = true; bgSub.querySelector(`[data-band="${step}"] [data-bf="reach"]`)?.focus(); quietFocus = false; } });
    bgSub?.addEventListener('click', e => {
      const sl = e.target.closest('.fep-band-slider');
      if (sl) {
        const step = Number(sl.dataset.sliderFor), box = bgSub.querySelector(`[data-band="${step}"] [data-bf="reach"]`);
        if (e.target.closest('[data-bslider-done]')) { closeSlider(); return; }
        if (e.target.closest('[data-bslider-general]')) {
          if (sc.stripes.bands?.[step]) delete sc.stripes.bands[step].reach;
          const gen = sc.stripes.reach ?? 100;
          sl.querySelector('[data-bslider]').value = gen; sl.querySelector('[data-bslider-val]').textContent = `${gen} %`;
          if (box) box.value = '';
          this._refreshPlot(); markBand(box?.closest('[data-band]'));
        }
        return;
      }
      const t = e.target.closest('[data-bf="reset"]'); if (!t) return;
      const step = Number(t.closest('[data-band]').dataset.band);
      delete sc.stripes.bands?.[step];
      this._refreshPlot(); redrawBg();
    });
    bgSub?.addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.bslider !== undefined) {
        // The slider moves the band's own value live, and the number box follows
        const sl = t.closest('.fep-band-slider'), step = Number(sl.dataset.sliderFor), v = Number(t.value);
        sc.stripes.bands ||= {}; (sc.stripes.bands[step] ||= {}).reach = v;
        sl.querySelector('[data-bslider-val]').textContent = `${v} %`;
        const box = bgSub.querySelector(`[data-band="${step}"] [data-bf="reach"]`); if (box) box.value = v;
        this._refreshPlot(); markBand(box?.closest('[data-band]'));
        e.stopPropagation(); return;
      }
      if (t.dataset.bf === 'color') { bandOf(t).color = t.value; this._refreshPlot(); e.stopPropagation(); return; }
      if (t.dataset.bf === 'reach') {
        // Live while typing; an empty box means the general value
        const v = Number(t.value), b = bandOf(t);
        if (t.value === '') delete b.reach; else if (v >= 10 && v <= 100) b.reach = v; else { e.stopPropagation(); return; }
        this._refreshPlot(); e.stopPropagation(); return;
      }
      if (t.dataset.stw !== undefined) { sc.stripes.width = Number(t.value) / 100; bgSub.querySelector('[data-stw-val]').textContent = `${t.value} %`; this._refreshPlot(); e.stopPropagation(); return; }
      if (t.dataset.lk === 'stripes.reach') { const v = bgSub.querySelector('[data-reach-val]'); if (v) v.textContent = `${t.value} %`; }
      if (t.dataset.bg === 'color') { this._state.exportConfig.bgColor = t.value; this._refreshPlot(); e.stopPropagation(); }
    });
    bgSub?.addEventListener('change', e => {
      const t = e.target, ec = this._state.exportConfig;
      if (t.dataset.bslider !== undefined) { e.stopPropagation(); return; }
      if (t.dataset.bf) {
        const b = bandOf(t);
        if (t.dataset.bf === 'fill') {
          // One menu for fill and direction: solid, fade up or fade down for this band
          if (!t.value) { delete b.fill; delete b.dir; }
          else if (t.value === 'solid') { b.fill = 'solid'; delete b.dir; }
          else { b.fill = 'gradient'; b.dir = t.value; }
        }
        if (t.dataset.bf === 'show') b.hidden = !t.checked;
        if (t.dataset.bf === 'reach') {
          // Saved without rebuilding the list, so a slider opened from this box stays put
          const v = Math.min(100, Math.max(10, Number(t.value)));
          if (t.value === '' || !Number.isFinite(v)) delete b.reach; else { b.reach = v; t.value = v; }
          e.stopPropagation(); this._refreshPlot(); markBand(t.closest('[data-band]')); return;
        }
        if (t.dataset.bf === 'color') b.color = t.value;
        e.stopPropagation(); this._refreshPlot(); redrawBg(); return;
      }
      if (t.dataset.bg === 'mode') { ec.background = t.value; if (t.value === 'custom' && !ec.bgColor) ec.bgColor = '#f6f3ec'; }
      else if (t.dataset.bg === 'color') ec.bgColor = t.value;
      else if (t.dataset.bg === 'plot') sc.plotBg = t.checked ? (sc.plotBg || '#f5f7fa') : '';
      else if (t.dataset.st2 !== undefined) sc.stripes.color2 = t.checked ? '#dde5ee' : '';
      else if (t.dataset.stw !== undefined) { e.stopPropagation(); return; }
      else return setTimeout(() => { if (['stripes.on', 'stripes.fill'].includes(t.dataset.lk)) redrawBg(); }, 0);
      e.stopPropagation(); this._refreshPlot(); redrawBg();
    });
    const arrowsBox = sec.querySelector('#fep-arrows');
    const redrawArrows = () => { if (arrowsBox) arrowsBox.innerHTML = this._arrowsHtml(); };
    arrowsBox?.addEventListener('click', e => {
      if (e.target.closest('[data-arrow-add]')) {
        const from = arrowsBox.querySelector('[data-an="from"]')?.value, to = arrowsBox.querySelector('[data-an="to"]')?.value;
        if (!from || !to || from === to) { showMessage('Pick two different states for the arrow.', 'warning'); return; }
        (st.arrows ||= []).push({ id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, from, to, text: '', curve: 0, dashed: false, color: '' });
        this._refreshPlot(); redrawArrows(); return;
      }
      const row = e.target.closest('[data-arrow]');
      if (row && e.target.closest('[data-arrow-del]')) { st.arrows = st.arrows.filter(a => a.id !== row.dataset.arrow); this._refreshPlot(); redrawArrows(); }
    });
    const arrowEdit = e => {
      const row = e.target.closest('[data-arrow]'), f = e.target.dataset.af; if (!row || !f) return;
      const a = st.arrows.find(x => x.id === row.dataset.arrow); if (!a) return;
      a[f] = f === 'dashed' ? e.target.checked : f === 'curve' ? Number(e.target.value) : e.target.value;
      this._refreshPlot();
      e.stopPropagation();
    };
    arrowsBox?.addEventListener('input', arrowEdit);
    arrowsBox?.addEventListener('change', arrowEdit);
    const setPath = (path, v) => { const [a, b] = path.split('.'); if (b) sc[a][b] = v; else sc[a] = v; };
    const read = el => (el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' || el.dataset.lk === 'stateLabels.rotate' ? Number(el.value) : el.value);
    sec.addEventListener('input', e => {
      const el = e.target.closest('[data-lk]'); if (!el || el.type === 'checkbox' || el.tagName === 'SELECT') return;
      if (el.type === 'number' && !(Number(el.value) > 0)) return;
      setPath(el.dataset.lk, read(el)); this._refreshPlot();
    });
    sec.addEventListener('change', e => {
      const el = e.target;
      if (el.dataset.lk) { setPath(el.dataset.lk, read(el)); this._refreshPlot(); return; }
      if (el.dataset.lkPath) {
        const b = (sc.branchStyles[el.dataset.sb] ||= {});
        if (el.dataset.lkPath === 'faded') b.faded = el.checked;
        else if (el.dataset.lkPath === 'lines') b.offPath = !el.checked;
        else b.hideLegend = !el.checked;
        this._refreshPlot();
      }
    });
    sec.addEventListener('click', e => {
      const tc = e.target.closest('[data-txt-cmd]');
      if (tc) { this._txtCommand(tc.dataset.txtCmd, sec); return; }
      const reset = e.target.closest('[data-lk-reset]');
      if (reset) { setPath(reset.dataset.lkReset, ''); this._refreshPlot(); return; }
      if (e.target.closest('[data-lk-fade-others]')) {
        const main = this._mainPath(this._state);
        getSubBranches(this._state.rows).forEach(sb => { (sc.branchStyles[sb] ||= {}).faded = sb !== main; });
        this._refreshPlot(); this._renderTab();
      }
    });
  }

  _accordion(title, id, content) {
    return `
      <div class="fep-section fep-acc" id="fep-acc-${id}">
        <div class="fep-acc-head" data-acc="${id}">
          <span>${title}</span><span class="fep-acc-arrow">▾</span>
        </div>
        <div class="fep-acc-body">${content}</div>
      </div>`;
  }

  /** Which of the four level styles the settings describe. */
  _levelStyleOf(sc) {
    if (sc.pointShape === 'pill') return 'pill';
    if (sc.showSticks === false) return 'dot';
    return sc.pointShape === 'none' ? 'stick' : 'stick-dot';
  }

  /** Set the plot settings for a level style; the last symbol used is kept for the symbol styles. */
  _applyLevelStyle(sc, v) {
    const sym = ['circle', 'square', 'triangle', 'diamond'].includes(sc.pointShape) ? sc.pointShape : (sc.symbol || 'circle');
    sc.symbol = sym;
    if (v === 'stick')     { sc.showSticks = true;  sc.pointShape = 'none'; }
    if (v === 'stick-dot') { sc.showSticks = true;  sc.pointShape = sym; }
    if (v === 'dot')       { sc.showSticks = false; sc.pointShape = sym; }
    if (v === 'pill')      { sc.showSticks = false; sc.pointShape = 'pill'; }
    return sc;
  }

  /** One picker for what each energy level looks like; only the controls that matter are shown. */
  _levelsHtml(sc) {
    const cur = this._levelStyleOf(sc);
    const sym = ['circle', 'square', 'triangle', 'diamond'].includes(sc.pointShape) ? sc.pointShape : (sc.symbol || 'circle');
    // Small drawings of two levels joined by a dashed line
    const pic = kind => {
      const line = '<path d="M14 25 L30 13" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2.5" fill="none"/>';
      const stick = (x, y) => `<path d="M${x - 9} ${y} H${x + 9}" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`;
      const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="3.6" fill="currentColor"/>`;
      const pill = (x, y) => `<rect x="${x - 8}" y="${y - 2.4}" width="16" height="4.8" rx="2.4" fill="currentColor"/>`;
      const at = { stick: [stick], 'stick-dot': [stick, dot], dot: [dot], pill: [pill] }[kind];
      const lines = kind === 'dot' ? '<path d="M6 25 L38 13" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2.5" fill="none"/>'
        : kind === 'pill' ? '<path d="M13 25 L31 13" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2.5" fill="none"/>' : line;
      const pts = kind === 'dot' ? [[6, 25], [38, 13]] : [[5, 25], [39, 13]];
      return `<svg viewBox="-6 4 56 28" width="56" height="28" aria-hidden="true">${lines}${pts.map(([x, y]) => at.map(f => f(x, y)).join('')).join('')}</svg>`;
    };
    const card = (v, label) => `<label class="fep-lv-card ${cur === v ? 'on' : ''}"><input type="radio" name="lv-style" value="${v}" ${cur === v ? 'checked' : ''}>${pic(v)}<span>${label}</span></label>`;
    const show = list => `data-lv="${list}" ${list.split(' ').includes(cur) ? '' : 'hidden'}`;
    return `
      <div class="fep-lv-grid">${card('stick', 'Sticks')}${card('stick-dot', 'Sticks + symbol')}${card('dot', 'Symbols only')}${card('pill', 'Rounded bars')}</div>
      <div class="fep-row" ${show('stick stick-dot')}>
        <span class="fep-lbl">Stick length</span>
        <input type="range" id="ls-barw" value="${sc.barWidth}" min="0.1" max="0.9" step="0.05" style="flex:1">
        <span id="ls-barw-val" style="min-width:30px;font-size:max(11px, 0.65rem)">${Number(sc.barWidth).toFixed(2)}</span>
      </div>
      <div class="fep-row" ${show('stick-dot dot')}>
        <span class="fep-lbl">Symbol</span>
        <select class="fep-sel" id="pt-shape">
          <option value="circle"   ${sym==='circle'  ?'selected':''}>● Circle</option>
          <option value="square"   ${sym==='square'  ?'selected':''}>■ Square</option>
          <option value="triangle" ${sym==='triangle'?'selected':''}>▲ Triangle</option>
          <option value="diamond"  ${sym==='diamond' ?'selected':''}>◆ Diamond</option>
        </select>
      </div>
      <div class="fep-row" ${show('stick-dot dot pill')}>
        <span class="fep-lbl" id="pt-size-lbl">${cur === 'pill' ? 'Bar size' : 'Symbol size'}</span>
        <input class="fep-inp fep-inp-sm" type="number" id="pt-size" value="${sc.pointSize}" min="2" max="24">
      </div>
      <div class="fep-row" ${show('stick-dot dot')}>
        <span class="fep-lbl">Outline</span>
        <input class="fep-inp fep-inp-sm" type="number" id="pt-border" value="${sc.pointBorder}" step="0.5" min="0" max="5">
      </div>`;
  }

  /** Show which paths have their own lines or symbol. */
  _markCustomPaths(body) {
    body.querySelectorAll('.fep-bc-row').forEach(row => {
      const sb = row.querySelector('[data-sb]')?.dataset.sb, b = this._state.styleConfig.branchStyles[sb] || {};
      const custom = !!(b.lineType || b.pointShape);
      row.classList.toggle('custom', custom);
      const lbl = row.querySelector('.fep-bc-label');
      if (lbl) lbl.innerHTML = `${custom ? '<i class="fep-bc-dot" title="This path has its own lines or symbol"></i>' : ''}${escapeHtml(sb)}`;
      const btn = row.querySelector('[data-bc-reset]'); if (btn) btn.style.visibility = custom ? '' : 'hidden';
    });
  }

  _bindStyleEvents(body) {
    body.querySelectorAll('.fep-acc-head').forEach(h => {
      h.addEventListener('click', () => {
        const b = body.querySelector(`#fep-acc-${h.dataset.acc} .fep-acc-body`);
        const a = h.querySelector('.fep-acc-arrow');
        b.classList.toggle('fep-acc-collapsed');
        a.style.transform = b.classList.contains('fep-acc-collapsed') ? 'rotate(-90deg)' : '';
      });
    });

    const upd = () => this._refreshPlot();
    const SIDES = ['bottom','top','left','right'];

    SIDES.forEach(side => {
      this._ckBind(body, `ax-${side}-show`,  v => { this._state.axisConfig[side].show          = v; upd(); });
      this._ckBind(body, `ax-${side}-ticks`, v => { this._state.axisConfig[side].showTicks      = v; upd(); });
      this._ckBind(body, `ax-${side}-minor`, v => { this._state.axisConfig[side].showMinorTicks = v; upd(); });
      this._ckBind(body, `ax-${side}-lbls`,  v => { this._state.axisConfig[side].showLabels     = v; upd(); });
      this._inpBind(body, `ax-${side}-tlen`, v => { this._state.axisConfig[side].tickLen       = Number(v)||6; upd(); });
      this._inpBind(body, `ax-${side}-mlen`, v => { this._state.axisConfig[side].minorTickLen  = Number(v)||3; upd(); });
      this._selBind(body, `ax-${side}-dir`,  v => { this._state.axisConfig[side].tickDir       = v; upd(); });
      this._inpBind(body, `ax-${side}-label`,v => { this._state.axisConfig[side].label         = v; upd(); });

      const autoChk  = body.querySelector(`#ax-${side}-auto`);
      const rangeRow = body.querySelector(`#ax-${side}-range`);
      if (autoChk) autoChk.addEventListener('change', () => {
        this._state.axisConfig[side].auto = autoChk.checked;
        if (rangeRow) rangeRow.style.display = autoChk.checked ? 'none' : '';
        upd();
      });

      const isY = side==='left' || side==='right';
      const minId = isY ? `ax-${side}-ymin` : `ax-${side}-xmin`;
      const maxId = isY ? `ax-${side}-ymax` : `ax-${side}-xmax`;

      this._inpBind(body, minId, v => { this._state.axisConfig[side].min = v ? Number(v) : null; upd(); });
      this._inpBind(body, maxId, v => { this._state.axisConfig[side].max = v ? Number(v) : null; upd(); });
      this._inpBind(body, `ax-${side}-maj`,  v => { this._state.axisConfig[side].majInterval = v ? Number(v) : null; upd(); });

      // Decimals dropdown
      const decSel = body.querySelector(`#ax-${side}-dec`);
      if (decSel) decSel.addEventListener('change', () => {
        this._state.axisConfig[side].decimals = decSel.value !== '' ? Number(decSel.value) : null;
        upd();
      });
    });

    this._selBind(body, 'ls-type',  v => { this._state.styleConfig.lineType  = v;            upd(); });
    this._inpBind(body, 'ls-width', v => { this._state.styleConfig.lineWidth  = Number(v)||2; upd(); });
    const barwI = body.querySelector('#ls-barw'), barwV = body.querySelector('#ls-barw-val');
    if (barwI) barwI.addEventListener('input', () => {
      this._state.styleConfig.barWidth = Number(barwI.value);
      if (barwV) barwV.textContent = Number(barwI.value).toFixed(2);
      upd();
    });

    // Level style picker: writes the same settings the plot has always used (sticks on/off + symbol)
    body.querySelectorAll('[name="lv-style"]').forEach(r => r.addEventListener('change', () => {
      if (!r.checked) return;
      const v = r.value;
      this._applyLevelStyle(this._state.styleConfig, v);
      body.querySelectorAll('.fep-lv-card').forEach(c => c.classList.toggle('on', c.querySelector('input').checked));
      body.querySelectorAll('[data-lv]').forEach(row => { row.hidden = !row.dataset.lv.split(' ').includes(v); });
      const lbl = body.querySelector('#pt-size-lbl'); if (lbl) lbl.textContent = v === 'pill' ? 'Bar size' : 'Symbol size';
      upd();
    }));
    this._selBind(body, 'pt-shape',  v => { this._state.styleConfig.pointShape = v; this._state.styleConfig.symbol = v; upd(); });
    this._inpBind(body, 'pt-size',   v => { this._state.styleConfig.pointSize   = Number(v)||7; upd(); });
    this._inpBind(body, 'pt-border', v => { this._state.styleConfig.pointBorder = Number(v)||1.8;upd(); });

    body.querySelector('#bc-palette')?.addEventListener('change', event => {
      if (!event.target.value) return;
      const colours = paletteColours(event.target.value);
      getSubBranches(this._state.rows || []).forEach((sb, i) => {
        this._ensureBranchStyle(sb); this._state.styleConfig.branchStyles[sb].color = colours[i % colours.length];
        const input = body.querySelector(`#bc-${CSS.escape(sb)}`); if (input) input.value = colours[i % colours.length];
      });
      event.target.value = ''; upd();
    });
    body.querySelectorAll('.fep-color-inp').forEach(inp => {
      inp.addEventListener('input', () => {
        const sb = inp.dataset.sb;
        this._ensureBranchStyle(sb); this._state.styleConfig.branchStyles[sb].color = inp.value; upd();
      });
    });
    body.querySelectorAll('[id^="bcl-"]').forEach(sel => {
      sel.addEventListener('change', () => {
        const sb = sel.dataset.sb;
        this._ensureBranchStyle(sb); this._state.styleConfig.branchStyles[sb].lineType = sel.value||null; upd();
      });
    });
    body.querySelectorAll('[id^="bcs-"]').forEach(sel => {
      sel.addEventListener('change', () => {
        const sb = sel.dataset.sb;
        this._ensureBranchStyle(sb); this._state.styleConfig.branchStyles[sb].pointShape = sel.value||null; upd(); this._markCustomPaths(body);
      });
    });
    body.querySelectorAll('[id^="bcl-"]').forEach(sel => sel.addEventListener('change', () => this._markCustomPaths(body)));
    body.querySelectorAll('[data-bc-reset]').forEach(btn => btn.addEventListener('click', () => {
      const b = this._state.styleConfig.branchStyles[btn.dataset.bcReset]; if (!b) return;
      b.lineType = null; b.pointShape = null;
      const row = btn.closest('.fep-bc-row');
      row.querySelectorAll('select').forEach(s => { s.value = ''; });
      upd(); this._markCustomPaths(body);
    }));

    this._ckBind(body, 'leg-show', v => { this._state.styleConfig.showLegend = v; upd(); });
    this._ckBind(body, 'sc-grid',  v => { this._state.styleConfig.gridLines  = v; upd(); });
    body.querySelectorAll('[id^="ll-"]').forEach(inp => {
      inp.addEventListener('input', () => {
        this._state.styleConfig.legendLabels[inp.dataset.sb] = inp.value; upd();
      });
    });

    // Typography bindings
    const fc = this._state.styleConfig.fontConfig;
    if (fc) {
      const bindTypo = (id, targetObj, key, isNum = false) => {
        const el = body.querySelector(`#${id}`);
        if (el) {
          el.addEventListener(isNum ? 'input' : 'change', () => {
            targetObj[key] = isNum ? Number(el.value) : el.value;
            upd();
          });
        }
      };

      bindTypo('typo-ax-fam', fc.axisLabel, 'family');
      bindTypo('typo-ax-sz',  fc.axisLabel, 'size', true);
      bindTypo('typo-ax-wt',  fc.axisLabel, 'weight');
      const axColorInp = body.querySelector('#typo-ax-cl');
      if (axColorInp) {
        axColorInp.addEventListener('input', () => {
          fc.axisLabel.color = axColorInp.value;
          upd();
        });
      }
      const axColorReset = body.querySelector('#typo-ax-cl-reset');
      if (axColorReset) {
        axColorReset.addEventListener('click', () => {
          fc.axisLabel.color = null;
          if (axColorInp) axColorInp.value = '#c8d6e5';
          upd();
        });
      }

      bindTypo('typo-tk-fam', fc.tickNumber, 'family');
      bindTypo('typo-tk-sz',  fc.tickNumber, 'size', true);
      bindTypo('typo-tk-wt',  fc.tickNumber, 'weight');
      const tkColorInp = body.querySelector('#typo-tk-cl');
      if (tkColorInp) {
        tkColorInp.addEventListener('input', () => {
          fc.tickNumber.color = tkColorInp.value;
          upd();
        });
      }
      const tkColorReset = body.querySelector('#typo-tk-cl-reset');
      if (tkColorReset) {
        tkColorReset.addEventListener('click', () => {
          fc.tickNumber.color = null;
          if (tkColorInp) tkColorInp.value = '#c8d6e5';
          upd();
        });
      }

      bindTypo('typo-lg-fam', fc.legend, 'family');
      bindTypo('typo-lg-sz',  fc.legend, 'size', true);
      bindTypo('typo-lg-wt',  fc.legend, 'weight');
      const lgColorInp = body.querySelector('#typo-lg-cl');
      if (lgColorInp) {
        lgColorInp.addEventListener('input', () => {
          fc.legend.color = lgColorInp.value;
          upd();
        });
      }
      const lgColorReset = body.querySelector('#typo-lg-cl-reset');
      if (lgColorReset) {
        lgColorReset.addEventListener('click', () => {
          fc.legend.color = null;
          if (lgColorInp) lgColorInp.value = '#c8d6e5';
          upd();
        });
      }

      const lgPosSel = body.querySelector('#typo-lg-pos');
      if (lgPosSel) {
        lgPosSel.addEventListener('change', () => {
          fc.legendPos = lgPosSel.value;
          if (fc.legendPos !== 'custom') {
            fc.legendX = null;
            fc.legendY = null;
          }
          upd();
        });
      }
    }

    // Style Template button trigger
    const tplBtn = body.querySelector('#fep-apply-template-btn');
    if (tplBtn) {
      tplBtn.addEventListener('click', () => {
        this._buildTemplateModal();
      });
    }
  }

  _ensureBranchStyle(sb) {
    if (!this._state.styleConfig.branchStyles[sb]) this._state.styleConfig.branchStyles[sb] = {};
  }
  _ckBind  (b, id, fn) { const el = b.querySelector(`#${id}`); if (el) el.addEventListener('change', () => fn(el.checked)); }
  _selBind (b, id, fn) { const el = b.querySelector(`#${id}`); if (el) el.addEventListener('change', () => fn(el.value)); }
  _inpBind (b, id, fn) { const el = b.querySelector(`#${id}`); if (el) el.addEventListener('input',  () => fn(el.value)); }

  // ═══════════════════════════════════════════════════════════════════════════
  //  EXPORT TAB
  // ═══════════════════════════════════════════════════════════════════════════
  _buildExportTab(body) {
    const ec = this._migrateExport(this._state.exportConfig);
    const { widthIn, heightIn } = this._figureInches();
    const u = ec.unitMode, f = UNIT_FACTOR[u] || 1, dec = u === 'mm' ? 1 : u === 'px' ? 0 : 2;
    const w = u === 'px' ? ec.widthPx : +(widthIn * f).toFixed(dec), h = u === 'px' ? ec.heightPx : +(heightIn * f).toFixed(dec);
    const opt = (v, cur, label) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label}</option>`;
    const steps = new Set(this._state.rows.map(r => r.branch)).size;
    const raster = ['png', 'tiff', 'jpg'].includes(ec.format);
    body.innerHTML = `
      <div class="fep-section">
        <div class="fep-sh"><span class="fep-si">▭</span><span class="fep-st">Figure size</span></div>
        <div class="fep-row"><span class="fep-lbl">Width</span>
          <select class="fep-sel" data-ex="journal">${Object.entries(JOURNAL_WIDTHS).map(([k, j]) => opt(k, ec.journal, j.label)).join('')}</select></div>
        <div class="fep-row"><span class="fep-lbl">Ratio</span>
          <select class="fep-sel" data-ex="ratio">${Object.entries(RATIOS).map(([k, r]) => opt(k, ec.ratio, r.label)).join('')}${opt('auto', ec.ratio, `Suggested for ${steps || 'n'} steps at this width (${suggestedRatio(steps, this._figureInches().widthIn * 2.54).toFixed(2)} : 1)`)}</select></div>
        <label class="fep-ck-row"><input type="checkbox" data-ex="lockRatio" ${ec.lockRatio ? 'checked' : ''}> Keep the ratio when the width or height changes</label>
        <div class="fep-row"><span class="fep-lbl">Units</span>
          <select class="fep-sel fep-sel-xs" data-ex="unitMode">${opt('cm', u, 'cm')}${opt('mm', u, 'mm')}${opt('inch', u, 'inch')}${opt('px', u, 'pixels')}</select></div>
        <div class="fep-row"><span class="fep-lbl">W</span>
          <input class="fep-inp fep-inp-sm" type="number" step="any" min="0" data-ex="w" value="${w}">
          <span class="fep-lbl">H</span>
          <input class="fep-inp fep-inp-sm" type="number" step="any" min="0" data-ex="h" value="${h}"></div>
        <div class="fep-row"><span class="fep-lbl">DPI</span>
          <select class="fep-sel fep-sel-xs" data-ex="dpi">${[150, 300, 600, 1200].map(d => opt(d, ec.dpi, d)).join('')}${[150, 300, 600, 1200].includes(Number(ec.dpi)) ? '' : opt(ec.dpi, ec.dpi, ec.dpi)}</select>
          <span class="fep-unit">${raster ? 'for PNG, TIFF and JPG' : 'not used by vector files'}</span></div>
        <div class="fep-px-preview" id="exp-size-info"></div>
      </div>

      <div class="fep-section" id="fep-plotbox">${this._plotBoxHtml()}</div>

      <div class="fep-section">
        <div class="fep-sh"><span class="fep-si">⎙</span><span class="fep-st">Format</span></div>
        <div class="fep-ex-formats">
          ${[['png', 'PNG', 'Image with DPI stored'], ['tiff', 'TIFF', 'LZW-compressed, journals'], ['jpg', 'JPG', 'Small files, no transparency'], ['svg', 'SVG', 'Vector, exact fonts'], ['pdf', 'PDF', 'Vector, Helvetica/Times']].map(([v, l, d]) => `
            <label class="fep-ex-format ${ec.format === v ? 'on' : ''}"><input type="radio" name="exp-format" value="${v}" ${ec.format === v ? 'checked' : ''}><b>${l}</b><small>${d}</small></label>`).join('')}
        </div>
        ${ec.format === 'pdf' ? '<p class="fep-rx-hint">PDF text uses the standard Helvetica and Times fonts (not embedded). For your exact font, use SVG.</p>' : ''}
      </div>

      <div class="fep-section">
        <div class="fep-sh"><span class="fep-si">⬡</span><span class="fep-st">Background</span></div>
        <label class="fep-ck-row"><input type="radio" name="exp-bg" value="white"       ${ec.background === 'white' ? 'checked' : ''}> White</label>
        <label class="fep-ck-row"><input type="radio" name="exp-bg" value="transparent" ${ec.background === 'transparent' ? 'checked' : ''} ${ec.format === 'jpg' ? 'disabled' : ''}> Transparent</label>
        <label class="fep-ck-row"><input type="radio" name="exp-bg" value="dark"        ${ec.background === 'dark' ? 'checked' : ''}> Dark</label>
        <div class="fep-row"><label class="fep-ck-row" style="flex:1"><input type="radio" name="exp-bg" value="custom" ${ec.background === 'custom' ? 'checked' : ''}> Custom colour</label>
          <input type="color" class="fep-color-inp" id="exp-bg-color" value="${ec.bgColor || '#f6f3ec'}" title="Figure background colour"></div>
      </div>

      <div class="fep-section">
        <div class="fep-sh"><span class="fep-si">◈</span><span class="fep-st">What to export</span></div>
        <label class="fep-ck-row"><input type="radio" name="exp-mode" value="combined" ${ec.mode === 'combined' ? 'checked' : ''}> The whole diagram</label>
        <label class="fep-ck-row"><input type="radio" name="exp-mode" value="each"     ${ec.mode === 'each' ? 'checked' : ''}> Each path separately (ZIP)</label>
        <label class="fep-ck-row"><input type="radio" name="exp-mode" value="both"     ${ec.mode === 'both' ? 'checked' : ''}> Both (ZIP)</label>
        <div class="fep-row" style="margin-top:8px"><span class="fep-lbl">File name</span>
          <input class="fep-inp" id="exp-prefix" placeholder="prefix, e.g. ORR_" value="${escapeHtml(ec.prefix)}"></div>
      </div>

      <div class="fep-section">
        <button class="fep-btn fep-btn-p fep-btn-full" id="exp-single-btn">↓ Export figure (${ec.format.toUpperCase()})</button>
        <button class="fep-btn fep-btn-full" id="exp-figure-btn" title="Put this diagram (vector, true size) on the Figure Maker page; send again to update it there">Send to Figure Maker</button>
        ${this._plotTabs.length > 1 ? `<button class="fep-btn fep-btn-all fep-btn-full" id="exp-all-btn">↓ Export all ${this._plotTabs.length} diagrams (ZIP)</button>` : ''}
        <div class="fep-progress" id="exp-progress" style="display:none">
          <div class="fep-progress-bar" id="exp-progress-fill"></div>
          <div class="fep-progress-msg" id="exp-progress-msg"></div>
        </div>
      </div>
    `;
    this._bindExportEvents(body);
    this._updateSizeInfo(body);
  }

  /** Bring older export settings (inch/px only) up to date. */
  _migrateExport(ec) {
    if (!ec.unitMode || ec.unitMode === 'in') ec.unitMode = 'inch';
    if (!ec.format) ec.format = 'png';
    if (!ec.journal) ec.journal = 'custom';
    if (!ec.ratio) ec.ratio = 'free';
    if (ec.lockRatio === undefined) ec.lockRatio = ec.ratio !== 'free';
    if (ec.background === undefined) ec.background = 'white';
    return ec;
  }

  /** Plot box: automatic margins, or fixed margins in mm so several figures get the same axes box. */
  _plotBoxHtml() {
    const ec = this._state.exportConfig, pb = ec.plotBox, now = this._engine?.marginsMm();
    const mm = v => (v == null ? '' : (Math.round(v * 10) / 10).toString());
    const multi = this._plotTabs.filter(t => t.state.rows.length).length > 1;
    return `<div class="fep-sh"><span class="fep-si">⊡</span><span class="fep-st">Plot box</span></div>
      <label class="fep-ck-row"><input type="radio" name="exp-pb" value="auto" ${pb ? '' : 'checked'}> Automatic (fits the labels)</label>
      <label class="fep-ck-row"><input type="radio" name="exp-pb" value="fixed" ${pb ? 'checked' : ''}> Fixed margins (mm)</label>
      ${pb ? `<div class="fep-pb-grid">${['left', 'right', 'top', 'bottom'].map(k => `<label>${k[0].toUpperCase() + k.slice(1)} <input class="fep-inp fep-inp-sm" type="number" min="0" step="0.5" data-pb="${k}" value="${mm(pb[k])}"></label>`).join('')}</div>`
        : now ? `<p class="fep-rx-hint">Now: left ${mm(now.left)} · right ${mm(now.right)} · top ${mm(now.top)} · bottom ${mm(now.bottom)} mm</p>` : ''}
      ${multi ? `<button class="fep-btn fep-btn-s fep-btn-full" id="exp-same-box" title="Every open diagram gets this figure size and the same margins (the largest each side needs), so the axes line up when the figures sit side by side">Same plot box for all open diagrams</button>` : ''}`;
  }

  /** Give every open diagram this figure's size and one set of margins wide enough for all of them. */
  _samePlotBox() {
    const src = this._state.exportConfig, tabs = this._plotTabs.filter(t => t.state.rows.length);
    const sizeKeys = ['widthIn', 'heightIn', 'widthPx', 'heightPx', 'dpi', 'unitMode', 'journal', 'ratio', 'lockRatio'];
    const canvas = document.createElement('canvas'), need = { left: 0, right: 0, top: 0, bottom: 0 };
    for (const t of tabs) {
      sizeKeys.forEach(k => { t.state.exportConfig[k] = src[k]; });
      const keep = t.state.exportConfig.plotBox; t.state.exportConfig.plotBox = null;
      const engine = new PlotEngine(canvas);
      this._prepareEngine(engine, t.state);
      const { widthIn, heightIn } = this._figureInches(t.state);
      engine.renderToOffscreen(Math.round(widthIn * 96), Math.round(heightIn * 96), false);
      const m = engine.marginsMm();
      if (m) Object.keys(need).forEach(k => { need[k] = Math.max(need[k], m[k]); });
      t.state.exportConfig.plotBox = keep;
    }
    const box = Object.fromEntries(Object.entries(need).map(([k, v]) => [k, Math.ceil(v * 10) / 10]));
    tabs.forEach(t => { t.state.exportConfig.plotBox = { ...box }; });
    this._refreshPlot();
    showMessage(`${tabs.length} diagrams now share a ${(src.widthIn * 2.54).toFixed(1)} × ${(src.heightIn * 2.54).toFixed(1)} cm figure with margins L ${box.left} · R ${box.right} · T ${box.top} · B ${box.bottom} mm.`, 'success');
  }

  _bindExportEvents(body) {
    const ec = this._state.exportConfig;
    const pbSec = body.querySelector('#fep-plotbox');
    pbSec?.addEventListener('change', e => {
      const t = e.target;
      if (t.name === 'exp-pb') {
        if (t.value === 'fixed') { const m = this._engine?.marginsMm() || { left: 12, right: 3, top: 3, bottom: 10 }; ec.plotBox = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v * 10) / 10])); }
        else ec.plotBox = null;
        this._refreshPlot(); pbSec.innerHTML = this._plotBoxHtml(); return;
      }
      if (t.dataset.pb && ec.plotBox) { const v = Number(t.value); if (v >= 0) { ec.plotBox[t.dataset.pb] = v; this._refreshPlot(); } }
    });
    pbSec?.addEventListener('input', e => { const t = e.target; if (t.dataset.pb && ec.plotBox) { const v = Number(t.value); if (t.value !== '' && v >= 0) { ec.plotBox[t.dataset.pb] = v; this._refreshPlot(); } } });
    pbSec?.addEventListener('click', e => { if (e.target.closest('#exp-same-box')) { this._samePlotBox(); pbSec.innerHTML = this._plotBoxHtml(); } });
    const rebuild = () => { this._refreshPlot(); this._buildExportTab(body); };
    const steps = () => new Set(this._state.rows.map(r => r.branch)).size;
    const ratioValue = wIn => (ec.ratio === 'auto' ? suggestedRatio(steps(), (wIn ?? current().widthIn) * 2.54) : RATIOS[ec.ratio]?.value || null);
    const setInches = (wIn, hIn) => {
      ec.widthIn = Math.max(0.2, wIn); ec.heightIn = Math.max(0.2, hIn);
      ec.widthPx = Math.round(ec.widthIn * ec.dpi); ec.heightPx = Math.round(ec.heightIn * ec.dpi);
    };
    const current = () => this._figureInches();
    body.querySelectorAll('[data-ex]').forEach(el => el.addEventListener('change', () => {
      const k = el.dataset.ex, { widthIn, heightIn } = current();
      if (k === 'journal') {
        ec.journal = el.value;
        const j = JOURNAL_WIDTHS[el.value];
        if (j.cm) {
          if (j.ratio) { ec.ratio = j.ratio; ec.lockRatio = true; }
          const r = ratioValue(j.cm / 2.54) || widthIn / heightIn;
          setInches(j.cm / 2.54, j.cm / 2.54 / r);
          if (ec.unitMode === 'px') ec.unitMode = 'cm';
        }
      } else if (k === 'ratio') {
        ec.ratio = el.value; ec.lockRatio = el.value !== 'free';
        const r = ratioValue(widthIn); if (r) setInches(widthIn, widthIn / r);
      } else if (k === 'lockRatio') { ec.lockRatio = el.checked; if (!el.checked) ec.ratio = 'free'; }
      else if (k === 'unitMode') { ec.unitMode = el.value; setInches(widthIn, heightIn); }
      else if (k === 'dpi') {
        ec.dpi = Number(el.value) || 300;
        if (ec.unitMode === 'px') { /* keep pixels, printed size follows */ } else setInches(widthIn, heightIn);
      } else if (k === 'w' || k === 'h') {
        const v = Number(el.value); if (!(v > 0)) return;
        // Typing a size keeps the current shape (the suggestion would otherwise change with the width)
        const r = ec.lockRatio ? ((ec.ratio === 'auto' ? null : ratioValue()) || widthIn / heightIn) : null;
        ec.journal = 'custom';
        if (ec.unitMode === 'px') {
          if (k === 'w') { ec.widthPx = Math.round(v); if (r) ec.heightPx = Math.round(v / r); } else { ec.heightPx = Math.round(v); if (r) ec.widthPx = Math.round(v * r); }
          ec.widthIn = ec.widthPx / ec.dpi; ec.heightIn = ec.heightPx / ec.dpi;
        } else {
          const inch = v / UNIT_FACTOR[ec.unitMode];
          if (k === 'w') setInches(inch, r ? inch / r : heightIn); else setInches(r ? inch * r : widthIn, inch);
        }
      }
      rebuild();
    }));
    body.querySelectorAll('[name="exp-format"]').forEach(r => r.addEventListener('change', () => { if (!r.checked) return; ec.format = r.value; if (ec.format === 'jpg' && ec.background === 'transparent') ec.background = 'white'; rebuild(); }));
    body.querySelectorAll('[name="exp-mode"]').forEach(r => r.addEventListener('change', () => { if (r.checked) ec.mode = r.value; }));
    body.querySelectorAll('[name="exp-bg"]').forEach(r => r.addEventListener('change', () => { if (r.checked) { ec.background = r.value; if (r.value === 'custom' && !ec.bgColor) ec.bgColor = '#f6f3ec'; this._refreshPlot(); } }));
    body.querySelector('#exp-bg-color')?.addEventListener('input', e => { ec.bgColor = e.target.value; ec.background = 'custom'; const r = body.querySelector('[name="exp-bg"][value="custom"]'); if (r) r.checked = true; this._refreshPlot(); });
    body.querySelector('#exp-prefix').addEventListener('input', e => { ec.prefix = e.target.value; });
    body.querySelector('#exp-single-btn').addEventListener('click', () => this._exportCurrent(body));
    body.querySelector('#exp-figure-btn').addEventListener('click', () => this._sendToFigure());
    body.querySelector('#exp-all-btn')?.addEventListener('click', () => this._exportAllTabsZip(body));
  }

  _updateSizeInfo(body) {
    const inf = body.querySelector('#exp-size-info');
    if (!inf) return;
    const ec = this._state.exportConfig, { widthIn, heightIn } = this._figureInches();
    const { w, h } = this._pixelSize(this._state);
    const fc = this._state.styleConfig.fontConfig || {};
    inf.innerHTML = `${(widthIn * 2.54).toFixed(2)} × ${(heightIn * 2.54).toFixed(2)} cm (${widthIn.toFixed(2)} × ${heightIn.toFixed(2)} in) · ratio ${(widthIn / heightIn).toFixed(2)} : 1<br>${['png', 'tiff', 'jpg'].includes(ec.format) ? `${w} × ${h} px at ${ec.dpi} DPI` : 'vector: sharp at any size'} · text ${fc.tickNumber?.size ?? 8}–${fc.axisLabel?.size ?? 9} pt`;
  }

  /** Pixel size of the exported image for a diagram state. */
  _pixelSize(state) {
    const ec = state.exportConfig;
    if (ec.unitMode === 'px') return { w: Math.round(Number(ec.widthPx) || 1800), h: Math.round(Number(ec.heightPx) || 1200) };
    const { widthIn, heightIn } = this._figureInches(state), dpi = Number(ec.dpi) || 300;
    return { w: Math.round(widthIn * dpi), h: Math.round(heightIn * dpi) };
  }

  /** Render one diagram to a file Blob in the chosen format. `rowsFilter` limits it to one path. */
  async _renderFile(state, engine, rowsFilter = null) {
    await this._ensureImages(state);
    const ec = state.exportConfig, fmt = ec.format || 'png';
    const rows = this._prepareEngine(engine, state);
    if (rowsFilter) engine.setData(rows.filter(rowsFilter));
    const dark = this._bgIsDark(ec), transparent = ec.background === 'transparent' && fmt !== 'jpg';
    const { widthIn, heightIn } = this._figureInches(state);
    try {
      if (fmt === 'svg' || fmt === 'pdf') {
        const W = Math.round(widthIn * 96), H = Math.round(heightIn * 96);
        const vc = engine.renderToVector(W, H, dark, { transparent });
        const opts = { widthPt: widthIn * 72, heightPt: heightIn * 72, title: 'Free energy diagram' };
        return fmt === 'svg' ? new Blob([vc.toSVG(opts)], { type: 'image/svg+xml' }) : new Blob([await vc.toPDF(opts)], { type: 'application/pdf' });
      }
      const { w, h } = this._pixelSize(state);
      const canvas = engine.renderToOffscreen(w, h, dark, { transparent });
      return await canvasToFile(canvas, { format: fmt, dpi: Number(ec.dpi) || 300, transparent });
    } finally {
      if (rowsFilter) engine.setData(rows);
    }
  }

  /** The diagram as a vector picture in the Figure Maker; one link per diagram tab, so sending again updates it. */
  async _sendToFigure() {
    if (!this._engine || !this._state.rows.length) { showMessage('Load or enter data first.', 'warning'); return; }
    try {
      const st = this._state, blob = await this._renderFile({ ...st, exportConfig: { ...st.exportConfig, format: 'svg' } }, this._engine);
      const tab = this._plotTabs[this._activeTabIdx]?.name || 'Free energy diagram';
      const t = this._plotTabs[this._activeTabIdx] || { name: tab, state: st };
      const project = JSON.stringify({ app: 'padarthkhoj-free-energy', version: 1, savedAt: new Date().toISOString(), active: 0, tabs: [{ name: t.name, state: { ...JSON.parse(this._snapshot(t.state)), pictureSources: this._usedSources(t.state), builder: t.state.builder || null } }] });
      sendToFigureMaker({ name: tab, svg: await blobToText(blob), data: [{ name: `${tab.replace(/[^\w.-]+/g, '_')}_free_energy.csv`, text: rowsToText(st.rows) }],
        source: { tool: 'free-energy', key: `free-energy:${tab}`, label: 'Free Energy Diagram Studio', page: 'free-energy-plotter', project } });
    } catch (err) { showMessage(err.message || 'Could not send the diagram.'); }
  }

  async _exportCurrent(body) {
    if (!this._engine || !this._state.rows.length) { showMessage('Load or enter data first.', 'warning'); return; }
    const ec = this._state.exportConfig, ext = ec.format === 'tiff' ? 'tif' : ec.format, prefix = ec.prefix || '';
    const btn = body.querySelector('#exp-single-btn'); if (btn) btn.disabled = true;
    try {
      const files = [];
      if (ec.mode === 'combined' || ec.mode === 'both') files.push({ name: `${prefix}free_energy.${ext}`, blob: await this._renderFile(this._state, this._engine) });
      if (ec.mode === 'each' || ec.mode === 'both') {
        for (const sb of getSubBranches(this._state.rows)) {
          files.push({ name: `${prefix}path_${sb}.${ext}`, blob: await this._renderFile(this._state, this._engine, r => r.subBranch === sb) });
        }
      }
      if (files.length === 1) downloadBlob(files[0].blob, files[0].name);
      else await downloadZIP(files, `${prefix}free_energy_${ext}.zip`);
      showMessage(`Exported ${files.length === 1 ? files[0].name : `${files.length} files (ZIP)`}.`, 'success');
    } catch (err) {
      showMessage(`Export failed: ${err.message}`, 'error');
    } finally {
      if (btn) btn.disabled = false;
      this._refreshPlot();
    }
  }

  // ─── Export ALL file-tabs as a single ZIP ─────────────────────────────────────────
  async _exportAllTabsZip(body) {
    if (!this._plotTabs.length) return;
    const prog = body.querySelector('#exp-progress'), fill = body.querySelector('#exp-progress-fill'), msg = body.querySelector('#exp-progress-msg');
    const setProgress = (text, done, total) => { if (msg) msg.textContent = text; if (fill) fill.style.width = total ? `${(done / total) * 100}%` : '100%'; };
    if (prog) prog.style.display = '';
    // The current diagram's size, format and background are used for every diagram
    const ec = this._state.exportConfig, ext = ec.format === 'tiff' ? 'tif' : ec.format, prefix = ec.prefix || '';
    const files = [], total = this._plotTabs.length, offCanvas = document.createElement('canvas');
    try {
      for (let i = 0; i < total; i++) {
        const tab = this._plotTabs[i];
        setProgress(`Rendering “${tab.name}” — ${i + 1} of ${total}…`, i, total);
        await new Promise(r => setTimeout(r, 0));
        const shared = { ...tab.state, exportConfig: { ...ec } };
        files.push({ name: `${prefix}${tab.name}.${ext}`, blob: await this._renderFile(shared, new PlotEngine(offCanvas)) });
      }
      setProgress('Bundling ZIP…', total, total);
      await downloadZIP(files, `${prefix}free_energy_all_${ext}.zip`);
      setProgress(`Done — ${total} diagrams saved.`, total, total);
    } catch (err) { showMessage(`Export failed: ${err.message}`, 'error'); }
    setTimeout(() => { if (prog) prog.style.display = 'none'; }, 3000);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  CANVAS + ENGINE + INTERACTION
  // ═══════════════════════════════════════════════════════════════════════════
  _initCanvas() {
    const canvas = this.container.querySelector('#fep-canvas');
    if (!canvas) return;
    this._engine = new PlotEngine(canvas);
    this.container.freeEnergy = this;   // handy for automated checks
    this._setupTextTools(canvas);     // texts first: they sit on top of everything
    this._setupPictureDrag(canvas);   // before the line-editing tools, so grabbing a picture never edits a line
    // Editing handles show only while the mouse is over the figure, so the preview matches the export
    this._engine.showHandles = false;
    const fig = this.container.querySelector('#fep-figure');
    if (fig) {
      fig.addEventListener('mouseenter', () => { this._engine.showHandles = true; this._engine.render(); });
      fig.addEventListener('mouseleave', () => { this._engine.showHandles = false; this._engine.render(); });
    }

    const area = this.container.querySelector('#fep-plot-area');
    this._ro = new ResizeObserver(() => this._refreshPlot());
    this._ro.observe(area);

    this._interact = new InteractionLayer(canvas, this._engine, {
      onBranchClick:       (sb, ox, oy)            => this._showPalette('branch', sb, null, ox, oy),
      onElementClick:      (type, key, sb, ox, oy) => this._showPalette(type, sb, key, ox, oy),
      onConnectionReRoute: (info)                  => this._onConnectionReRoute(info),
      onConnectionDelete:  (info)                  => this._onConnectionDelete(info),
      onConnectionAdd:     (info)                  => this._onConnectionAdd(info),
      onEmptyDblClick:     (xFrac, yFrac)          => this._addAnnotation(xFrac, yFrac),
      onLegendMoved:       ()                      => {
        const sel = this.container.querySelector('#typo-lg-pos');
        if (sel) sel.value = 'custom';
      }
    });

    const resetBtn = this.container.querySelector('#fep-reset-elem-btn');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      this._state.styleConfig.elementStyles =
        { points: {}, segments: {}, pointSizes: {}, barWidths: {}, segmentWidths: {}, segmentTypes: {} };
      this._state.styleConfig.connections = null;   // also reset re-routed connections
      this._refreshPlot();
    });

    this._refreshPlot();
  }

  // ─── Palette popup ────────────────────────────────────────────────────────
  /**
   * @param {'branch'|'point'|'segment'} mode
   * @param {string}      subBranch
   * @param {string|null} elementKey  null for branch; 'sb|branch' (2-part) or 6-part segKey
   * @param {number}      ox   CSS px in plot area
   * @param {number}      oy
   */
  _showPalette(mode, subBranch, elementKey, ox, oy) {
    const sc    = this._state.styleConfig;
    const popup = this.container.querySelector('#fep-palette-popup');
    if (!popup) return;

    const isElement = mode !== 'branch';
    const isPoint   = mode === 'point';
    const isSeg     = mode === 'segment';
    const sbs       = getSubBranches(this._state.rows);
    const es        = sc.elementStyles || {};
    if (!es.segmentTypes) es.segmentTypes = {};

    // ── Resolve current colour ─────────────────────────────────────────────
    const palIdx  = sbs.indexOf(subBranch) % PALETTE.length;
    const brColor = sc.branchStyles?.[subBranch]?.color || PALETTE[palIdx >= 0 ? palIdx : 0] || '#4f87ff';
    let currentColor = brColor;
    if (isElement && elementKey) {
      const isPointKey = elementKey.split('|').length === 2;
      currentColor = (isPointKey ? es.points?.[elementKey] : es.segments?.[elementKey]) || brColor;
    }

    // ── Resolve current width ──────────────────────────────────────────────
    const brLW      = sc.branchStyles?.[subBranch]?.lineWidth ?? sc.lineWidth ?? 2;
    const brPS      = sc.branchStyles?.[subBranch]?.pointSize ?? sc.pointSize ?? 7;
    let   currentW  = brLW;
    let   currentPS = brPS;
    if (isElement && elementKey) {
      const isPointKey = elementKey.split('|').length === 2;
      if (isPointKey) {
        currentW  = es.barWidths?.[elementKey]  ?? brLW * 1.4;
        currentPS = es.pointSizes?.[elementKey] ?? brPS;
      } else {
        currentW  = es.segmentWidths?.[elementKey] ?? brLW * 0.8;
      }
    }

    // ── Resolve current segment line type ─────────────────────────────────
    const brLT      = sc.branchStyles?.[subBranch]?.lineType || sc.lineType || 'dashed';
    const currentST = (isSeg && elementKey) ? (es.segmentTypes?.[elementKey] || brLT) : brLT;

    // ── Title ───────────────────────────────────────────────────────────────
    const parts = elementKey?.split('|') ?? [];
    let title;
    if (!isElement) {
      title = `Branch · ${subBranch}`;
    } else if (isPoint) {
      title = `Point · ${parts[0]} step ${parts[1]}`;
    } else {
      // 6-part segKey: fromSb|from|fromEdge|toSb|to|toEdge
      const [fSb, fBr, fEdge, tSb, tBr, tEdge] = parts;
      title = fSb === tSb
        ? `${fSb} [${fBr}·${fEdge} → ${tBr}·${tEdge}]`
        : `${fSb}[${fBr}·${fEdge}] → ${tSb}[${tBr}·${tEdge}]`;
    }

    // ── Width controls (context-sensitive) ────────────────────────────────
    const lineTypeSelect = (id, val) => `
      <select class="fep-sel fep-sel-xs" id="${id}" style="font-size:max(11px, 0.62rem)">
        <option value="dashed"  ${val==='dashed' ?'selected':''}>Dashed</option>
        <option value="solid"   ${val==='solid'  ?'selected':''}>Solid</option>
        <option value="dotted"  ${val==='dotted' ?'selected':''}>Dotted</option>
      </select>`;
    const widthControls = !isElement
      ? `<!-- branch: line-type + line-width + point-size -->
         <div class="fep-pal-width-row">
           <label class="fep-pal-clbl">Style</label>
           ${lineTypeSelect('fep-pal-lt', brLT)}
         </div>
         <div class="fep-pal-width-row">
           <label class="fep-pal-clbl">Line W</label>
           <input type="range" id="fep-pal-lw" min="0.5" max="8" step="0.25" value="${brLW.toFixed(2)}">
           <span class="fep-pal-wval" id="fep-pal-lw-val">${brLW.toFixed(1)}</span>
         </div>
         <div class="fep-pal-width-row">
           <label class="fep-pal-clbl">Pt size</label>
           <input type="range" id="fep-pal-ps" min="2" max="20" step="0.5" value="${brPS.toFixed(1)}">
           <span class="fep-pal-wval" id="fep-pal-ps-val">${brPS.toFixed(1)}</span>
         </div>`
      : isPoint
        ? `<!-- point: bar-width + marker-size -->
           <div class="fep-pal-width-row">
             <label class="fep-pal-clbl">Bar W</label>
             <input type="range" id="fep-pal-lw" min="0.5" max="10" step="0.25" value="${currentW.toFixed(2)}">
             <span class="fep-pal-wval" id="fep-pal-lw-val">${currentW.toFixed(1)}</span>
           </div>
           <div class="fep-pal-width-row">
             <label class="fep-pal-clbl">Mrkr sz</label>
             <input type="range" id="fep-pal-ps" min="2" max="20" step="0.5" value="${currentPS.toFixed(1)}">
             <span class="fep-pal-wval" id="fep-pal-ps-val">${currentPS.toFixed(1)}</span>
           </div>`
        : `<!-- segment: line-type + connector width -->
           <div class="fep-pal-width-row">
             <label class="fep-pal-clbl">Style</label>
             ${lineTypeSelect('fep-pal-lt', currentST)}
           </div>
           <div class="fep-pal-width-row">
             <label class="fep-pal-clbl">Line W</label>
             <input type="range" id="fep-pal-lw" min="0.5" max="8" step="0.25" value="${currentW.toFixed(2)}">
             <span class="fep-pal-wval" id="fep-pal-lw-val">${currentW.toFixed(1)}</span>
           </div>`;

    popup.innerHTML = `
      <div class="fep-pal-header">
        <span class="fep-pal-title">${title}</span>
        <button class="fep-pal-close">✕</button>
      </div>
      <div class="fep-pal-swatches">
        ${PALETTE.map(col =>
          `<button class="fep-pal-swatch ${col === currentColor ? 'active' : ''}"
            style="background:${col}" data-color="${col}" title="${col}"></button>`
        ).join('')}
      </div>
      <div class="fep-pal-custom">
        <label class="fep-pal-clbl">Custom</label>
        <input type="color" id="fep-pal-inp" value="${currentColor}">
      </div>
      <div class="fep-pal-widths">
        ${widthControls}
      </div>
      ${isElement ? `<button class="fep-pal-reset">↺ Reset to branch</button>` : ''}
      ${isSeg && elementKey ? `<button class="fep-pal-delete-conn" id="fep-pal-del-conn">✕ Delete Connection</button>` : ''}
    `;

    // Position near click
    const plotArea = this.container.querySelector('#fep-plot-area');
    const popH     = isPoint || !isElement ? 310 : 270;
    popup.style.left    = Math.max(4, Math.min(ox + 12, plotArea.clientWidth  - 210)) + 'px';
    popup.style.top     = Math.max(4, Math.min(oy - 10, plotArea.clientHeight - popH)) + 'px';
    popup.style.display = '';

    // ── Wire events ────────────────────────────────────────────────────────
    const applyColor = color => this._applyStyle('color', color, mode, subBranch, elementKey);
    const applyLW    = v     => this._applyStyle('lw',    v,     mode, subBranch, elementKey);
    const applyPS    = v     => this._applyStyle('ps',    v,     mode, subBranch, elementKey);
    const applyLT    = v     => this._applyStyle('lt',    v,     mode, subBranch, elementKey);

    popup.querySelectorAll('.fep-pal-swatch').forEach(sw => {
      sw.addEventListener('click', e => {
        e.stopPropagation();
        popup.querySelectorAll('.fep-pal-swatch').forEach(s => s.classList.remove('active'));
        sw.classList.add('active');
        popup.querySelector('#fep-pal-inp').value = sw.dataset.color;
        applyColor(sw.dataset.color);
      });
    });
    popup.querySelector('#fep-pal-inp').addEventListener('input', e => {
      e.stopPropagation(); applyColor(e.target.value);
    });

    const lwSlider = popup.querySelector('#fep-pal-lw');
    if (lwSlider) {
      const lwVal = popup.querySelector('#fep-pal-lw-val');
      lwSlider.addEventListener('input', e => {
        e.stopPropagation();
        const v = Number(e.target.value);
        if (lwVal) lwVal.textContent = v.toFixed(1);
        applyLW(v);
      });
    }
    const psSlider = popup.querySelector('#fep-pal-ps');
    if (psSlider) {
      const psVal = popup.querySelector('#fep-pal-ps-val');
      psSlider.addEventListener('input', e => {
        e.stopPropagation();
        const v = Number(e.target.value);
        if (psVal) psVal.textContent = v.toFixed(1);
        applyPS(v);
      });
    }

    popup.querySelector('.fep-pal-reset')?.addEventListener('click', e => {
      e.stopPropagation();
      this._clearElementStyle(elementKey);
      this._hidePalette();
    });

    // Delete Connection button (segment mode only)
    popup.querySelector('#fep-pal-del-conn')?.addEventListener('click', e => {
      e.stopPropagation();
      this._hidePalette();
      if (elementKey) this._onConnectionDelete({ segKey: elementKey });
    });

    // Line type selector
    const ltSel = popup.querySelector('#fep-pal-lt');
    if (ltSel) {
      ltSel.addEventListener('change', e => { e.stopPropagation(); applyLT(ltSel.value); });
    }

    popup.querySelector('.fep-pal-close').addEventListener('click', e => {
      e.stopPropagation(); this._hidePalette();
    });
    popup.addEventListener('click', e => e.stopPropagation());

    const closeHandler = () => { this._hidePalette(); document.removeEventListener('click', closeHandler); };
    setTimeout(() => document.addEventListener('click', closeHandler), 0);
  }

  _hidePalette() {
    const popup = this.container.querySelector('#fep-palette-popup');
    if (popup) popup.style.display = 'none';
  }

  /**
   * Apply a style property to a branch or individual element.
   * @param {'color'|'lw'|'ps'} prop
   * @param {any}    value
   * @param {'branch'|'point'|'segment'} mode
   * @param {string} subBranch
   * @param {string|null} elementKey
   */
  _applyStyle(prop, value, mode, subBranch, elementKey) {
    const sc = this._state.styleConfig;
    // Ensure sub-dicts exist
    if (!sc.elementStyles) sc.elementStyles = {};
    ['points','segments','pointSizes','barWidths','segmentWidths','segmentTypes'].forEach(k => {
      if (!sc.elementStyles[k]) sc.elementStyles[k] = {};
    });

    if (mode === 'branch') {
      if (!sc.branchStyles[subBranch]) sc.branchStyles[subBranch] = {};
      if (prop === 'color') {
        sc.branchStyles[subBranch].color = value;
        // Sync colour input in Style tab if visible
        if (this._state.activeTab === 'style') {
          const inp = this.container.querySelector(`#bc-${subBranch}`);
          if (inp) inp.value = value;
        }
      } else if (prop === 'lw') {
        sc.branchStyles[subBranch].lineWidth = Number(value);
      } else if (prop === 'ps') {
        sc.branchStyles[subBranch].pointSize = Number(value);
      } else if (prop === 'lt') {
        sc.branchStyles[subBranch].lineType = value;
      }
    } else if (mode === 'point' && elementKey) {
      if (prop === 'color')  sc.elementStyles.points[elementKey]    = value;
      else if (prop === 'lw') sc.elementStyles.barWidths[elementKey] = Number(value);
      else if (prop === 'ps') sc.elementStyles.pointSizes[elementKey]= Number(value);
    } else if (mode === 'segment' && elementKey) {
      if (prop === 'color')   sc.elementStyles.segments[elementKey]      = value;
      else if (prop === 'lw') sc.elementStyles.segmentWidths[elementKey] = Number(value);
      else if (prop === 'lt') sc.elementStyles.segmentTypes[elementKey]  = value;
    }
    this._refreshPlot();
  }

  _clearElementStyle(elementKey) {
    if (!elementKey) return;
    const sc = this._state.styleConfig;
    const partCount = elementKey.split('|').length;
    if (partCount === 2) { // 'sb|branch' — point key
      delete sc.elementStyles?.points?.[elementKey];
      delete sc.elementStyles?.barWidths?.[elementKey];
      delete sc.elementStyles?.pointSizes?.[elementKey];
    } else { // 6-part segment key: 'fromSb|from|fromEdge|toSb|to|toEdge'
      delete sc.elementStyles?.segments?.[elementKey];
      delete sc.elementStyles?.segmentWidths?.[elementKey];
      delete sc.elementStyles?.segmentTypes?.[elementKey];
    }
    this._refreshPlot();
  }

  // ─── Connection re-routing ────────────────────────────────────────────────
  // segKey format: 'fromSb|from|fromEdge|toSb|to|toEdge'  (6 parts)
  _onConnectionReRoute({ segKey, side, newBranch, newSubBranch, newEdge }) {
    const sc = this._state.styleConfig;
    if (!sc.connections) sc.connections = this._engine.initConnectionsFromData();

    const parsed = parseSegKey(segKey);
    if (!parsed) return;
    const { fromSb, from: fromB, toSb, to: toB } = parsed;

    const idx = sc.connections.findIndex(c => {
      const n = normConn(c);
      return n.fromSb === fromSb && n.from === fromB && n.toSb === toSb && n.to === toB;
    });
    if (idx < 0) return;

    const conn = { ...normConn(sc.connections[idx]) };
    const fixedBranch = side === 'from' ? conn.to   : conn.from;
    const fixedSb     = side === 'from' ? conn.toSb : conn.fromSb;
    if (Number(newBranch) === fixedBranch && newSubBranch === fixedSb) return; // self-loop

    if (side === 'from') {
      conn.fromSb   = newSubBranch;
      conn.from     = Number(newBranch);
      conn.fromEdge = newEdge || 'right';
    } else {
      conn.toSb   = newSubBranch;
      conn.to     = Number(newBranch);
      conn.toEdge = newEdge || 'left';
    }

    // Migrate element styles to new key
    const newKey = connToKey(conn);
    const es = sc.elementStyles;
    if (es?.segments?.[segKey])      { es.segments[newKey]      = es.segments[segKey];      delete es.segments[segKey]; }
    if (es?.segmentWidths?.[segKey]) { es.segmentWidths[newKey] = es.segmentWidths[segKey]; delete es.segmentWidths[segKey]; }
    if (es?.segmentTypes?.[segKey])  { es.segmentTypes[newKey]  = es.segmentTypes[segKey];  delete es.segmentTypes[segKey]; }

    sc.connections[idx] = conn;
    this._refreshPlot();
  }

  // ─── Delete a connector (right-click / Delete key / popup button) ────────
  _onConnectionDelete({ segKey }) {
    const sc = this._state.styleConfig;
    if (!sc.connections) sc.connections = this._engine.initConnectionsFromData();

    const parsed = parseSegKey(segKey);
    if (!parsed) return;
    const { fromSb, from: fromB, toSb, to: toB } = parsed;

    sc.connections = sc.connections.filter(c => {
      const n = normConn(c);
      return !(n.fromSb === fromSb && n.from === fromB && n.toSb === toSb && n.to === toB);
    });
    const es = sc.elementStyles;
    delete es?.segments?.[segKey];
    delete es?.segmentWidths?.[segKey];
    delete es?.segmentTypes?.[segKey];
    // Clear selection if it was the deleted segment
    if (this._engine?.getSelectedSegKey() === segKey) {
      this._engine.setSelectedSegKey(null);
    }
    this._refreshPlot();
  }

  // ─── Add a new connector (socket-drag) ───────────────────────────────────
  _onConnectionAdd({ fromSb, from, fromEdge, toSb, to, toEdge }) {
    const sc = this._state.styleConfig;
    if (!sc.connections) sc.connections = this._engine.initConnectionsFromData();

    const newConn = normConn({ fromSb, from: Number(from), fromEdge: fromEdge || 'right', toSb, to: Number(to), toEdge: toEdge || 'left' });
    const newKey  = connToKey(newConn);
    // Prevent exact duplicate keys
    if (sc.connections.some(c => connToKey(normConn(c)) === newKey)) return;

    sc.connections.push(newConn);
    this._refreshPlot();
  }

  // ─── Refresh plot ─────────────────────────────────────────────────────────
  /** Rows at the applied potential, plus the electrochemistry overlay for the engine. */
  _scienceFor(state) {
    const reaction = state.reaction = migrateReaction(state.reaction);
    const sc = state.styleConfig, rows = state.rows;
    if (!rows.length || reaction.direction === 'none') return { rows, analysis: null, results: [] };
    const results = analyseDiagram(this._linkedRows(state, rows), reaction, { mainBranch: sc.mainBranch, continuity: sc.continuity });
    const chosen = reaction.highlight.paths === 'all' ? results : results.filter(r => r.main);
    const pds = chosen.filter(r => r.pds).map(r => ({ fromSb: r.pds.from.subBranch, from: r.pds.from.branch, toSb: r.pds.to.subBranch, to: r.pds.to.branch }));
    const U = Number(reaction.U) || 0;
    const potentialText = reaction.showPotential && U ? `U = ${U.toFixed(2).replace('-', '−')} V vs ${reaction.scale}${reaction.scale === 'SHE' ? `, pH ${reaction.pH}` : ''}` : '';
    return {
      rows: shiftRows(rows, reaction),
      analysis: { dg: { ...reaction.dg }, pds, highlightOn: !!reaction.highlight.on, highlightColor: reaction.highlight.color, potentialText },
      results,
    };
  }

  /** Older diagrams stored text sizes in drawing units; convert them once to points (1 unit = 0.6 pt). */
  _migrateUnits(state) {
    const sc = state.styleConfig;
    if (sc.units === 'pt') return;
    const pt = v => Math.max(5, Math.round(v * UNIT_PT * 2) / 2);
    ['axisLabel', 'tickNumber', 'legend'].forEach(k => { if (sc.fontConfig?.[k]?.size) sc.fontConfig[k].size = pt(sc.fontConfig[k].size); });
    (state.annotations || []).forEach(a => { a.fontSize = pt(a.fontSize || 14); });
    sc.units = 'pt';
  }

  /** Printed figure size in inches (pixel mode: pixels ÷ DPI). */
  _figureInches(state = this._state) {
    const ec = state.exportConfig, dpi = Number(ec.dpi) || 300;
    if (ec.unitMode === 'px') return { widthIn: (Number(ec.widthPx) || 1800) / dpi, heightIn: (Number(ec.heightPx) || 1200) / dpi };
    return { widthIn: Number(ec.widthIn) || 6, heightIn: Number(ec.heightIn) || 4 };
  }

  /** Give the on-screen figure exactly the shape of the exported file (what you see is what you export). */
  _fitFigure() {
    const stage = this.container.querySelector('#fep-stage'), fig = this.container.querySelector('#fep-figure');
    if (!stage || !fig) return;
    const { widthIn, heightIn } = this._figureInches();
    const aspect = widthIn / heightIn, pad = 16;
    const sw = Math.max(80, stage.clientWidth - pad * 2), sh = Math.max(60, stage.clientHeight - pad * 2 - 18);
    let w = sw, h = w / aspect;
    if (h > sh) { h = sh; w = h * aspect; }
    fig.style.width = `${Math.round(w)}px`; fig.style.height = `${Math.round(h)}px`;
    // Size the canvas directly too, so it is drawn at the new shape straight away (not one step late)
    const cv = this.container.querySelector('#fep-canvas');
    if (cv) { cv.style.width = `${Math.round(w)}px`; cv.style.height = `${Math.round(h)}px`; }
    if (this._engine) this._engine.displaySize = { w: Math.round(w), h: Math.round(h) };
    const info = this.container.querySelector('#fep-figure-size');
    if (info) {
      const ec = this._state.exportConfig, cm = v => (v * 2.54).toFixed(1);
      info.textContent = `${cm(widthIn)} × ${cm(heightIn)} cm · ${(ec.format || 'png').toUpperCase()}${['png', 'tiff', 'jpg'].includes(ec.format || 'png') ? ` · ${ec.dpi} DPI` : ' · vector'} · shown at ${Math.round(100 * w / (widthIn * 96))}% of print size`;
    }
  }

  /** Load a diagram state into an engine (screen, single export and ZIP export all use this). */
  // ═══════════════════════════════════════════════════════════════════════════
  //  STRUCTURE PICTURES — images (or Image Studio renders) next to states
  // ═══════════════════════════════════════════════════════════════════════════

  /** Pictures with loaded images for the engine; images still loading redraw the plot when ready. */
  _picturesFor(state) {
    if (!this._imgCache) this._imgCache = new Map();
    return (state.pictures || []).map(p => {
      const src = state.pictureSources?.[p.srcId];
      if (!src) return null;
      let img = this._imgCache.get(src);
      if (!img) {
        img = new Image();
        img.onload = () => { if (this._engine) this._refreshPlot(); };
        img.src = src;
        this._imgCache.set(src, img);
      }
      return img.complete && img.naturalWidth ? { ...p, img } : null;
    }).filter(Boolean);
  }

  /** Wait until every picture of a diagram has loaded (before exporting). */
  async _ensureImages(state) {
    this._picturesFor(state);
    const waits = (state.pictures || []).map(p => this._imgCache.get(state.pictureSources?.[p.srcId])).filter(img => img && !img.complete)
      .map(img => new Promise(res => { img.addEventListener('load', res, { once: true }); img.addEventListener('error', res, { once: true }); }));
    await Promise.all(waits);
  }

  _usedSources(state) {
    const out = {};
    (state.pictures || []).forEach(p => { if (state.pictureSources?.[p.srcId]) out[p.srcId] = state.pictureSources[p.srcId]; });
    return out;
  }

  /** States a picture can be attached to: "*COOH (main, step 2)". */
  _stateOptions(state) {
    const { points } = this._labelsFor(state);
    return [...state.rows].sort((a, b) => a.branch - b.branch || String(a.subBranch).localeCompare(String(b.subBranch)))
      .map(r => { const key = `${r.subBranch}|${r.branch}`, name = points.get(key); return { key, text: name ? `${name} (${r.subBranch}, step ${r.branch})` : `${r.subBranch}, step ${r.branch}` }; });
  }

  _addPicture(state, key, src, name = '') {
    state.pictures ||= []; state.pictureSources ||= {};
    const srcId = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    state.pictureSources[srcId] = src;
    const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    state.pictures.push({ id, srcId, key, widthMm: 12, place: 'auto', dx: 0, dy: 0, frame: false, name });
    this._selPic = id;
    return id;
  }

  _picturesHtml() {
    const st = this._state, opts = this._stateOptions(st), pics = st.pictures || [];
    const label = key => opts.find(o => o.key === key)?.text || `${key.replace('|', ', step ')} (state removed)`;
    const o = (v, cur, l) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
    return `
      ${st.rows.length ? `
      <div class="fep-row"><span class="fep-lbl">State</span>
        <select class="fep-sel" id="fep-pic-state">${opts.map(x => `<option value="${escapeHtml(x.key)}">${escapeHtml(x.text)}</option>`).join('')}</select></div>
      <div class="fep-row" style="gap:6px">
        <label class="fep-btn fep-btn-s fep-pic-pick" title="PNG, JPG, WebP or SVG — e.g. a picture saved from VESTA or Image Studio">Add image…<input type="file" id="fep-pic-img" accept="image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg" hidden></label>
        <label class="fep-btn fep-btn-s fep-pic-pick" title="Open a structure (CIF, POSCAR, QE input/output, XSF, XYZ, MOL) in Structure Image Studio, style it there, then send the picture back">Draw structure in Image Studio…<input type="file" id="fep-pic-struct" accept="${STRUCTURE_ACCEPT}" hidden></label>
      </div>
      <div class="fep-pic-list">${pics.map(p => `
        <div class="fep-pic-row ${p.id === this._selPic ? 'sel' : ''}" data-pic="${p.id}">
          <img src="${st.pictureSources?.[p.srcId] || ''}" alt="">
          <div class="fep-pic-main">
            <select class="fep-sel fep-sel-xs" data-pf="key" title="State">${opts.map(x => `<option value="${escapeHtml(x.key)}" ${x.key === p.key ? 'selected' : ''}>${escapeHtml(x.text)}</option>`).join('')}${opts.some(x => x.key === p.key) ? '' : `<option selected value="${escapeHtml(p.key)}">${escapeHtml(label(p.key))}</option>`}</select>
            <div class="fep-pic-ctl">
              <label title="Printed width">W <input class="fep-inp fep-inp-sm" type="number" min="3" max="80" step="0.5" data-pf="widthMm" value="${p.widthMm}"> mm</label>
              <select class="fep-sel fep-sel-xs" data-pf="place" title="Where, before any dragging">${o('auto', p.place, 'auto')}${o('above', p.place, 'above')}${o('below', p.place, 'below')}</select>
              <label title="Thin frame around the picture"><input type="checkbox" data-pf="frame" ${p.frame ? 'checked' : ''}> frame</label>
              <button class="fep-cell-del" data-pic-reset title="Back to the automatic position">↺</button>
              <button class="fep-cell-del" data-pic-del title="Remove this picture">×</button>
            </div>
          </div>
        </div>`).join('')}</div>
      <p class="fep-note">${pics.length ? 'Drag a picture on the figure to move it; click it and drag a corner to resize. ↺ puts it back.' : 'Pictures sit above or below their state and move with it.'}</p>` : '<div class="fep-empty">Load data first</div>'}`;
  }

  /** Redraw the picture list in the Data tab (if it is showing). */
  _redrawPictures() {
    const body = this.container.querySelector('#fep-pic-body'); if (!body) return;
    body.innerHTML = this._picturesHtml();
    const cnt = this.container.querySelector('#fep-pic-count'); if (cnt) cnt.textContent = this._state.pictures?.length ? `${this._state.pictures.length}` : '';
  }

  _bindPictures(sec) {
    const st = this._state;
    const redraw = () => this._redrawPictures();
    sec.addEventListener('change', async e => {
      const t = e.target;
      if (t.id === 'fep-pic-img' && t.files?.[0]) {
        try {
          const src = await imageFileToPng(t.files[0]);
          this._addPicture(st, sec.querySelector('#fep-pic-state').value, src, t.files[0].name);
          this._refreshPlot(); redraw();
        } catch (err) { showMessage(err.message, 'error'); }
        t.value = ''; return;
      }
      if (t.id === 'fep-pic-struct' && t.files?.[0]) { this._sendToStudio(t.files[0], sec.querySelector('#fep-pic-state').value); t.value = ''; return; }
      const row = t.closest('[data-pic]'), pic = row && st.pictures.find(p => p.id === row.dataset.pic); if (!pic || !t.dataset.pf) return;
      const f = t.dataset.pf;
      if (f === 'widthMm') { const v = Number(t.value); if (v > 0) pic.widthMm = v; }
      else if (f === 'frame') pic.frame = t.checked;
      else pic[f] = t.value;
      if (f === 'key' || f === 'place') { pic.dx = 0; pic.dy = 0; }
      this._selPic = pic.id; this._refreshPlot();
    });
    sec.addEventListener('input', e => {
      const t = e.target; if (t.dataset.pf !== 'widthMm') return;
      const row = t.closest('[data-pic]'), pic = row && st.pictures.find(p => p.id === row.dataset.pic), v = Number(t.value);
      if (pic && v > 0) { pic.widthMm = v; this._refreshPlot(); }
    });
    sec.addEventListener('click', e => {
      const row = e.target.closest('[data-pic]'); if (!row) return;
      const i = st.pictures.findIndex(p => p.id === row.dataset.pic); if (i < 0) return;
      if (e.target.closest('[data-pic-del]')) { st.pictures.splice(i, 1); this._selPic = null; this._refreshPlot(); redraw(); return; }
      if (e.target.closest('[data-pic-reset]')) { Object.assign(st.pictures[i], { dx: 0, dy: 0, place: 'auto' }); this._refreshPlot(); redraw(); return; }
      if (e.target.closest('input,select,button,label')) return;
      this._selPic = st.pictures[i].id; this._refreshPlot(); redraw();
    });
  }

  /**
   * Resize a picture from a corner drag. The opposite corner (fixedX, fixedY) stays where it is and the shape is kept;
   * the result is written back as the printed width (mm) and the offset from the automatic position (mm).
   */
  _resizePicture({ box: b, corner: c, fixedX, fixedY, pic }, x, y) {
    const k = b.pxPerMm;
    // Width from the horizontal or vertical pull, whichever is larger
    const wx = c.includes('e') ? x - fixedX : fixedX - x, wy = (c.includes('s') ? y - fixedY : fixedY - y) / b.aspect;
    const wMm = Math.min(80, Math.max(3, Math.max(wx, wy) / k));
    const w = wMm * k, h = w * b.aspect;
    const x0 = c.includes('e') ? fixedX : fixedX - w, y0 = c.includes('s') ? fixedY : fixedY - h;
    pic.widthMm = Math.round(wMm * 10) / 10;
    pic.dx = Math.round((x0 - b.cx + w / 2) / k * 100) / 100;
    pic.dy = Math.round((y0 - (b.place === 'below' ? b.cy + b.gap : b.cy - b.gap - h)) / k * 100) / 100;
    return pic;
  }

  /** Mouse cursor over pictures: resize arrows on the selected picture's corners, a move cross on a picture. */
  _pictureCursor(x, y, corner = null) {
    const c = corner || this._engine?.pictureHandleAt(x, y)?.corner;
    if (c) return c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize';
    return this._engine?.pictureAt(x, y) ? 'move' : '';
  }

  /** Drag pictures on the figure; runs before the line-editing tools so a picture grab never edits a line. */
  _setupPictureDrag(canvas) {
    this._picAbort?.abort();
    this._picAbort = new AbortController();
    const opt = { signal: this._picAbort.signal, capture: true };
    let drag = null;
    const at = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener('pointerdown', e => {
      if (!this._engine || e.button !== 0) return;
      const { x, y } = at(e);
      // A corner handle of the selected picture: resize, keeping the opposite corner in place
      const handle = this._engine.pictureHandleAt(x, y);
      if (handle) {
        const pic = this._state.pictures?.find(p => p.id === handle.box.id); if (!pic) return;
        e.stopImmediatePropagation(); e.preventDefault();
        const b = handle.box, c = handle.corner;
        pic.place = b.place;   // pin above/below so the picture cannot jump while resizing
        drag = { mode: 'resize', pic, box: b, corner: c, fixedX: c.includes('e') ? b.x0 : b.x1, fixedY: c.includes('s') ? b.y0 : b.y1 };
        canvas.setPointerCapture?.(e.pointerId);
        return;
      }
      const hit = this._engine.pictureAt(x, y); if (!hit) return;
      const pic = this._state.pictures?.find(p => p.id === hit.id); if (!pic) return;
      e.stopImmediatePropagation(); e.preventDefault();
      pic.place = hit.place;   // pin above/below so the picture follows the mouse exactly
      drag = { pic, x, y, dx: Number(pic.dx) || 0, dy: Number(pic.dy) || 0, pxPerMm: hit.pxPerMm, moved: false };
      this._selPic = pic.id; this._selText = null;
      canvas.setPointerCapture?.(e.pointerId);
      this._refreshPlot();
    }, opt);
    canvas.addEventListener('pointermove', e => {
      if (!drag) {
        if (this._engine) canvas.style.cursor = this._pictureCursor(at(e).x, at(e).y);
        return;
      }
      e.stopImmediatePropagation();
      const { x, y } = at(e);
      if (drag.mode === 'resize') {
        this._resizePicture(drag, x, y);
        canvas.style.cursor = this._pictureCursor(x, y, drag.corner);
        this._engine.setPictures(this._picturesFor(this._state)); this._engine.render(this._previewDark());
        return;
      }
      drag.pic.dx = Math.round((drag.dx + (x - drag.x) / drag.pxPerMm) * 10) / 10;
      drag.pic.dy = Math.round((drag.dy + (y - drag.y) / drag.pxPerMm) * 10) / 10;
      drag.moved = true;
      this._engine.setPictures(this._picturesFor(this._state)); this._engine.render(this._previewDark());
    }, opt);
    const end = e => {
      if (!drag) return;
      e.stopImmediatePropagation();
      drag = null; this._refreshPlot();
      this._redrawPictures();
    };
    canvas.addEventListener('pointerup', end, opt);
    canvas.addEventListener('pointercancel', end, opt);
    // Mouse events from the same press must not reach the line-editing tools either
    ['mousedown', 'mousemove', 'mouseup', 'click', 'dblclick'].forEach(type => canvas.addEventListener(type, e => {
      if (drag || this._engine?.pictureHandleAt(at(e).x, at(e).y) || this._engine?.pictureAt(at(e).x, at(e).y)) {
        e.stopImmediatePropagation();
        if (type === 'mousemove') canvas.style.cursor = this._pictureCursor(at(e).x, at(e).y, drag?.corner);
      }
    }, opt));
  }

  /** Open a structure file in Image Studio; its "Send picture back" button returns a picture for this state. */
  async _sendToStudio(file, key) {
    if (!this.navigate) { showMessage('Image Studio is not available here.', 'error'); return; }
    const text = await file.text();
    const tabId = this._tabId(this._state);
    const opt = this._stateOptions(this._state).find(o => o.key === key);
    this.appState.freeEnergyPictureRequest = { tabId, key, label: opt?.text || key, name: file.name };
    sendStructure(this.appState, 'image-studio', { text, name: file.name });
    this.navigate('image-studio');
  }

  /** A stable id for a diagram, so a picture coming back from Image Studio lands on the right one. */
  _tabId(state) { if (!state._tabId) Object.defineProperty(state, '_tabId', { value: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, enumerable: false }); return state._tabId; }

  /** Picture returned from Image Studio (after the page is back). */
  _takeStudioPicture() {
    const res = this.appState?.freeEnergyPictureResult; if (!res) return;
    this.appState.freeEnergyPictureResult = null;
    const idx = this._plotTabs.findIndex(t => t.state._tabId === res.tabId);
    const state = idx >= 0 ? this._plotTabs[idx].state : (this._state._tabId === res.tabId ? this._state : null);
    if (!state) { showMessage('The diagram for this picture is no longer open.', 'warning'); return; }
    if (idx >= 0 && idx !== this._activeTabIdx) this._switchPlotTab(idx);
    this._addPicture(state, res.key, res.src, res.name);
    this._state.activeTab = 'data';
    this._renderTab(); this._refreshPlot();
    showMessage(`Picture added to ${res.label}. Drag it on the figure to move it.`, 'success');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  COMPARE CATALYSTS — one path from each open diagram, in one new diagram
  // ═══════════════════════════════════════════════════════════════════════════
  _openCompare() {
    const tabs = this._plotTabs.map((t, i) => ({ t, i })).filter(({ t }) => t.state.rows.length);
    if (tabs.length < 2) { showMessage('Open at least two diagrams (one per catalyst) to compare them.', 'warning'); return; }
    const wrap = document.createElement('div');
    wrap.className = 'fep-bld';
    const pathsOf = st => getSubBranches(st.rows);
    wrap.innerHTML = `<div class="fep-bld-win fep-cmp-win" role="dialog" aria-label="Compare diagrams">
      <header><div><b>Compare catalysts</b><span>One path from each diagram goes into a new diagram. Steps are matched by number; the first diagram gives the state names, reaction settings, style and size.</span></div><button type="button" class="fep-bld-x" title="Close">×</button></header>
      <div class="fep-bld-body"><table class="fep-bld-t"><thead><tr><th></th><th>Diagram</th><th>Path</th><th>Name in the comparison</th></tr></thead><tbody>
        ${tabs.map(({ t, i }) => { const main = this._mainPath(t.state); return `<tr data-ci="${i}">
          <td><input type="checkbox" data-c="on" checked></td><td>${escapeHtml(t.name)}</td>
          <td><select class="fep-sel fep-sel-xs" data-c="path">${pathsOf(t.state).map(sb => `<option value="${escapeHtml(sb)}" ${sb === main ? 'selected' : ''}>${escapeHtml(sb)}${sb === main ? ' (main)' : ''}</option>`).join('')}</select></td>
          <td><input class="fep-inp" data-c="name" value="${escapeHtml(t.name)}"></td></tr>`; }).join('')}
      </tbody></table>
      <p class="fep-note">The Reaction tab of the new diagram lists U<sub>L</sub> and η for every catalyst (Download table gives them as CSV).</p></div>
      <footer><span class="fep-bld-status"></span><button type="button" class="fep-btn fep-btn-p" data-make>Create comparison</button></footer></div>`;
    this.container.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.querySelector('.fep-bld-x').addEventListener('click', close);
    wrap.addEventListener('pointerdown', e => { if (e.target === wrap) close(); });
    const status = wrap.querySelector('.fep-bld-status'), make = wrap.querySelector('[data-make]');
    const read = () => [...wrap.querySelectorAll('tr[data-ci]')].map(tr => ({ i: Number(tr.dataset.ci), on: tr.querySelector('[data-c="on"]').checked, path: tr.querySelector('[data-c="path"]').value, name: tr.querySelector('[data-c="name"]').value.trim() })).filter(x => x.on);
    const check = () => {
      const sel = read(), names = sel.map(x => x.name);
      const msg = sel.length < 2 ? 'Choose at least two.' : names.some(n => !n) ? 'Every catalyst needs a name.' : new Set(names).size !== names.length ? 'Names must be different.' : `${sel.length} catalysts`;
      status.textContent = msg; make.disabled = !/catalysts$/.test(msg);
    };
    wrap.addEventListener('input', check); wrap.addEventListener('change', check); check();
    make.addEventListener('click', () => {
      const sel = read(), first = this._plotTabs[sel[0].i].state;
      const st = createState();
      const clone = o => JSON.parse(JSON.stringify(o));
      st.styleConfig = clone(first.styleConfig);
      Object.assign(st.styleConfig, { connections: null, branchStyles: {}, legendLabels: {}, mainBranch: sel[0].name, continuity: true, elementStyles: { points: {}, segments: {}, pointSizes: {}, barWidths: {}, segmentWidths: {}, segmentTypes: {} } });
      st.axisConfig = clone(first.axisConfig);
      st.exportConfig = clone(first.exportConfig);
      st.reaction = migrateReaction(clone(first.reaction));
      st.reaction.highlight.paths = 'all';
      // Names of the states: the first diagram's names for its chosen path
      const firstNames = this._labelsFor(first).points;
      sel.forEach(({ i, path, name }) => {
        const src = this._plotTabs[i].state;
        src.rows.filter(r => r.subBranch === path).forEach(r => {
          const label = firstNames.get(`${sel[0].path}|${r.branch}`) || r.label;
          st.rows.push({ branch: r.branch, subBranch: name, energy: r.energy, ...(label ? { label } : {}) });
        });
      });
      sel.forEach(({ name }, k) => { st.styleConfig.branchStyles[name] = { color: PALETTE[k % PALETTE.length] }; });
      // Names beside every level would repeat; under the axis once is clearer
      if (st.styleConfig.stateLabels?.mode === 'points' || st.styleConfig.stateLabels?.mode === 'both') st.styleConfig.stateLabels.mode = 'axis';
      this._plotTabs.push({ name: `compare ${sel.map(x => x.name).join(' · ')}`.slice(0, 60), state: st });
      this._rerenderFileTabBar();
      this._switchPlotTab(this._plotTabs.length - 1);
      close();
      showMessage(`Comparison of ${sel.length} catalysts created. The Reaction tab lists U_L and η for each.`, 'success');
    });
  }

  /** Reaction → ΔG: a typed reaction and output files of one or many catalysts become diagrams. */
  _openBatch() {
    const store = (this.appState.freeEnergyBatch ||= {});
    const add = (name, spec) => {
      const state = createState();
      state.rows = spec.rows.map(r => ({ ...r }));
      state.styleConfig.continuity = spec.continuity;
      state.styleConfig.mainBranch = spec.mainBranch;
      state.reaction = migrateReaction(state.reaction);
      if (spec.direction !== 'none') state.reaction.direction = spec.direction;
      if (Number.isFinite(spec.ueq)) state.reaction.ueq = Math.round(spec.ueq * 1000) / 1000;
      this._absorbElectrons(state);
      // Steps that only a longer side path has get their H⁺/e⁻ count from that path
      state.rows.forEach(r => { if (r.electrons != null && state.reaction.electrons[r.branch] === undefined) state.reaction.electrons[r.branch] = r.electrons; });
      getSubBranches(state.rows).forEach((sb, i) => { state.styleConfig.branchStyles[sb] = { color: PALETTE[i % PALETTE.length] }; });
      this._plotTabs.push({ name: String(name).slice(0, 60), state });
      return state;
    };
    const show = () => { this._rerenderFileTabBar(); this._switchPlotTab(this._plotTabs.length - 1); };
    this._batchDialog = openFreeEnergyBatch(this.container, {
      store,
      onDiagrams: list => {
        list.forEach(({ name, spec }) => add(name, spec));
        show();
        const note = list.find(x => x.spec.note)?.spec.note;
        showMessage(`${list.length} diagram${list.length === 1 ? '' : 's'} opened${note ? `. ${note}` : '.'}`, note ? 'warning' : 'success');
      },
      onCompare: ({ name, spec }) => {
        const st = add(name, spec);
        st.reaction.highlight.paths = 'all';
        // Catalyst names are names, not formulas: keep their underscores as typed in the legend
        getSubBranches(st.rows).forEach(sb => { if (sb.includes('_')) st.styleConfig.legendLabels[sb] = sb.replace(/_/g, '\\_'); });
        if (st.styleConfig.stateLabels?.mode === 'points' || st.styleConfig.stateLabels?.mode === 'both') st.styleConfig.stateLabels.mode = 'axis';
        show();
        showMessage(`Comparison of ${getSubBranches(st.rows).length} catalysts opened. The Reaction tab lists U_L and η for each.`, 'success');
      },
    });
  }

  /** Rows of the paths drawn with lines (off-path states are left out of path analysis). */
  _linkedRows(state, rows = state.rows) {
    const bs = state.styleConfig.branchStyles || {};
    return rows.some(r => bs[r.subBranch]?.offPath) ? rows.filter(r => !bs[r.subBranch]?.offPath) : rows;
  }

  /** Name of the main path (the user's choice, otherwise the longest). */
  _mainPath(state) {
    if (!state.rows.length) return null;
    const rows = this._linkedRows(state, state.rows); if (!rows.length) return null;
    try { return reactionPaths(rows, state.styleConfig.mainBranch, state.styleConfig.continuity)[0]?.name ?? null; } catch { return null; }
  }

  /** State names for the plot: each row's own label, the Reaction tab's step names for the main path. */
  _labelsFor(state) {
    const main = this._mainPath(state), stepNames = state.reaction?.labels || {};
    const points = new Map(), axis = new Map();
    for (const r of state.rows) {
      const text = r.label || (r.subBranch === main ? stepNames[r.branch] : '') || '';
      if (text) points.set(`${r.subBranch}|${r.branch}`, text);
    }
    const steps = [...new Set(state.rows.map(r => r.branch))].sort((a, b) => a - b);
    for (const b of steps) {
      const onMain = state.rows.find(r => r.branch === b && r.subBranch === main);
      const any = state.rows.find(r => r.branch === b && points.has(`${r.subBranch}|${r.branch}`));
      axis.set(b, (onMain && points.get(`${main}|${b}`)) || (any && points.get(`${any.subBranch}|${b}`)) || '');
    }
    if (![...axis.values()].some(Boolean)) axis.clear();
    return { points, axis, main };
  }

  _prepareEngine(engine, state) {
    this._migrateUnits(state);
    const sc = state.styleConfig;
    const { rows, analysis } = this._scienceFor(state);
    const linked = this._linkedRows(state, rows);
    const ghosts = (sc.continuity && linked.length) ? computeGhosts(linked, sc.mainBranch) : [];
    engine.setData(rows);
    engine.setStyle(sc);
    engine.setAxis(state.axisConfig);
    engine.setGhosts(ghosts);
    engine.setAnnotations(state.annotations);
    engine.setAnalysis(analysis);
    engine.setLabels(this._labelsFor(state));
    engine.setPictures(this._picturesFor(state));
    engine.setArrows(state.arrows || []);
    engine.setSelectedPicture(state === this._state ? this._selPic : null);
    engine.setSelectedText(state === this._state ? this._selText : null);
    engine.setFigure(this._figureInches(state));
    engine.setFixedMargins(state.exportConfig?.plotBox || null);
    engine.bgColor = state.exportConfig?.background === 'custom' ? (state.exportConfig.bgColor || '#f6f3ec') : null;
    return rows;
  }

  /** The preview is drawn on the export background, so the screen shows what the file will look like. */
  _previewDark() {
    const ec = this._state?.exportConfig || {}, bg = ec.background || 'white';
    // Nothing plotted yet: the empty figure follows the app theme (dark in dark mode, light in light mode).
    if (!this._state?.rows?.length) {
      if (this._engine) { this._engine.previewTransparent = false; this._engine.bgColor = null; }
      this.container.querySelector('#fep-figure')?.classList.remove('is-transparent');
      return !document.documentElement.classList.contains('light-mode');
    }
    // With a plot, the preview shows the chosen figure background (White is white in the dark app theme too).
    const transparent = bg === 'transparent' && ec.format !== 'jpg';
    if (this._engine) this._engine.previewTransparent = transparent;
    this.container.querySelector('#fep-figure')?.classList.toggle('is-transparent', transparent);
    return this._bgIsDark(ec);
  }

  _refreshPlot() {
    if (!this._engine) return;
    this._fitFigure();
    this._recordHistory();
    const rows = this._state.rows;
    this._prepareEngine(this._engine, this._state);
    this._engine.render(this._previewDark());

    const hint = this.container.querySelector('#fep-plot-hint');
    if (hint) hint.style.display = rows.length ? 'none' : '';

    this._txtBar();
  }

  // ─── Splitter ─────────────────────────────────────────────────────────────
  _setupSplitter() {
    const splitter = this.container.querySelector('#fep-splitter');
    const layout   = this.container.querySelector('#fep-layout');
    let drag = null;
    const onMove = e => {
      if (!drag) return;
      const newW = Math.max(260, Math.min(520, e.clientX - layout.getBoundingClientRect().left));
      drag.sidebar.style.width = newW + 'px';
      if (this._engine) {
        this._engine.render(this._previewDark());
      }
    };
    const onUp = () => {
      drag = null;
      document.body.style.cursor = document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    splitter.addEventListener('mousedown', e => {
      e.preventDefault();
      drag = { sidebar: this.container.querySelector('#fep-sidebar') };
      document.body.style.cursor     = 'col-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  // ─── Template Style Application ───────────────────────────────────────────
  _buildTemplateModal() {
    // Remove existing if any
    const existing = document.querySelector('.fep-modal-backdrop');
    if (existing) existing.remove();
    
    const backdrop = document.createElement('div');
    backdrop.className = 'fep-modal-backdrop';
    
    const currentTab = this._plotTabs[this._activeTabIdx];
    const otherTabs = this._plotTabs.filter((t, i) => i !== this._activeTabIdx);
    
    backdrop.innerHTML = `
      <div class="fep-modal-dialog">
        <div class="fep-modal-header">
          <span class="fep-modal-title">Apply Style Template</span>
          <button class="fep-modal-close-btn">✕</button>
        </div>
        <div class="fep-modal-body">
          <p class="fep-modal-subtitle">
            Copy the styling configurations of the current plot <strong>“${currentTab.name}”</strong> as a template to other plots.
          </p>
          
          <div class="fep-modal-section-title">1. Select Properties to Apply</div>
          <div class="fep-modal-checklist">
            <label class="fep-ck-row">
              <input type="checkbox" id="tmpl-cat-all" checked>
              <strong>All Styling Properties</strong>
            </label>
            <div style="margin-left: 20px; display: flex; flex-direction: column; gap: 6px;">
              <label class="fep-ck-row">
                <input type="checkbox" class="tmpl-cat-sub" value="axis" checked>
                Axis Styles & Scale (major ticks, ticks display, tick length/dir)
              </label>
              <label class="fep-ck-row">
                <input type="checkbox" class="tmpl-cat-sub" value="style" checked>
                Line & Point Styles (line width/type, bar width, shape/size/border)
              </label>
              <label class="fep-ck-row">
                <input type="checkbox" class="tmpl-cat-sub" value="color" checked>
                Branch &amp; Segment Colors (colors + per-connection colors by matching connection)
              </label>
              <label class="fep-ck-row">
                <input type="checkbox" class="tmpl-cat-sub" value="legend" checked>
                Legend (visibility, custom branch labels, position)
              </label>
              <label class="fep-ck-row">
                <input type="checkbox" class="tmpl-cat-sub" value="typography" checked>
                Typography (fonts, sizes, colors for axes and labels)
              </label>
              <label class="fep-ck-row">
                <input type="checkbox" class="tmpl-cat-sub" value="annotations" checked>
                Draggable Annotations — Copy all (text + position + style)
              </label>
              <label class="fep-ck-row" style="margin-left: 14px;">
                <input type="checkbox" class="tmpl-cat-sub" value="annStyle" checked>
                &nbsp;↳ Apply text style only (font, size, bold/italic, color) to existing annotations
              </label>
            </div>
          </div>
          
          <div class="fep-modal-section-title">2. Select Target Plots</div>
          <div class="fep-modal-checklist">
            <label class="fep-ck-row">
              <input type="checkbox" id="tmpl-target-all" checked>
              <strong>All Other Plots (${otherTabs.length})</strong>
            </label>
            <div style="margin-left: 20px; display: flex; flex-direction: column; gap: 6px;" id="tmpl-targets-list">
              ${this._plotTabs.map((t, idx) => {
                if (idx === this._activeTabIdx) return '';
                return `
                  <label class="fep-ck-row">
                    <input type="checkbox" class="tmpl-target-sub" value="${idx}" checked>
                    ${t.name}
                  </label>
                `;
              }).join('')}
            </div>
          </div>
        </div>
        <div class="fep-modal-footer">
          <button class="fep-btn fep-btn-s" id="tmpl-btn-cancel">Cancel</button>
          <button class="fep-btn fep-btn-p" id="tmpl-btn-apply">Apply Template</button>
        </div>
      </div>
    `;
    
    // Bind all elements/events inside the modal
    const closeBtn = backdrop.querySelector('.fep-modal-close-btn');
    const cancelBtn = backdrop.querySelector('#tmpl-btn-cancel');
    const applyBtn = backdrop.querySelector('#tmpl-btn-apply');
    const catAll = backdrop.querySelector('#tmpl-cat-all');
    const catSubs = backdrop.querySelectorAll('.tmpl-cat-sub');
    const targetAll = backdrop.querySelector('#tmpl-target-all');
    const targetSubs = backdrop.querySelectorAll('.tmpl-target-sub');
    
    const closeModal = () => backdrop.remove();
    
    closeBtn.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', e => {
      if (e.target === backdrop) closeModal();
    });
    
    // Handle All category checkbox
    catAll.addEventListener('change', () => {
      catSubs.forEach(cb => cb.checked = catAll.checked);
    });
    catSubs.forEach(cb => {
      cb.addEventListener('change', () => {
        const allChecked = Array.from(catSubs).every(c => c.checked);
        catAll.checked = allChecked;
      });
    });
    
    // Handle All targets checkbox
    targetAll.addEventListener('change', () => {
      targetSubs.forEach(cb => cb.checked = targetAll.checked);
    });
    targetSubs.forEach(cb => {
      cb.addEventListener('change', () => {
        const allChecked = Array.from(targetSubs).every(c => c.checked);
        targetAll.checked = allChecked;
      });
    });
    
    applyBtn.addEventListener('click', () => {
      const selectedCats = Array.from(catSubs).filter(c => c.checked).map(c => c.value);
      const selectedTargets = Array.from(targetSubs).filter(c => c.checked).map(c => Number(c.value));
      
      if (!selectedCats.length) {
        showMessage('Please select at least one property category to apply.', 'warning');
        return;
      }
      if (!selectedTargets.length) {
        showMessage('Please select at least one target plot.', 'warning');
        return;
      }
      
      this._applyStyleTemplate(selectedCats, selectedTargets);
      closeModal();
    });
    
    document.body.appendChild(backdrop);
  }

  _applyStyleTemplate(categories, targetIndices) {
    this._plotTabs.forEach(t => this._migrateUnits(t.state)); this._migrateUnits(this._state);
    const srcState = this._state;
    targetIndices.forEach(idx => {
      const destState = this._plotTabs[idx].state;
      
      if (categories.includes('axis')) {
        const newAxis = JSON.parse(JSON.stringify(srcState.axisConfig));
        for (const side of ['bottom', 'top', 'left', 'right']) {
          if (destState.axisConfig[side]) {
            newAxis[side].label = destState.axisConfig[side].label;
          }
        }
        destState.axisConfig = newAxis;
      }
      
      if (categories.includes('style')) {
        destState.styleConfig.lineType = srcState.styleConfig.lineType;
        destState.styleConfig.lineWidth = srcState.styleConfig.lineWidth;
        destState.styleConfig.barWidth = srcState.styleConfig.barWidth;
        destState.styleConfig.showSticks = srcState.styleConfig.showSticks;
        destState.styleConfig.symbol = srcState.styleConfig.symbol;
        destState.styleConfig.pointShape = srcState.styleConfig.pointShape;
        destState.styleConfig.pointSize = srcState.styleConfig.pointSize;
        destState.styleConfig.pointBorder = srcState.styleConfig.pointBorder;
        destState.styleConfig.continuity = srcState.styleConfig.continuity;
        destState.styleConfig.mainBranch = srcState.styleConfig.mainBranch;
        // Look: state-name style, stripes, chemical text; title and panel letter keep their own text
        const src = migrateStyleConfig(srcState.styleConfig), dst = migrateStyleConfig(destState.styleConfig);
        dst.chemText = src.chemText;
        dst.stateLabels = { ...src.stateLabels };
        dst.stripes = { ...src.stripes, bands: JSON.parse(JSON.stringify(src.stripes?.bands || {})) };
        dst.plotBg = src.plotBg;
        dst.title = { ...src.title, text: dst.title.text };
        dst.panelLetter = { ...src.panelLetter, text: dst.panelLetter.text };
      }
      
      if (categories.includes('color')) {
        // Copy branch-level styles for matching sub-branch labels
        for (const sb in srcState.styleConfig.branchStyles) {
          if (!destState.styleConfig.branchStyles[sb]) {
            destState.styleConfig.branchStyles[sb] = {};
          }
          const srcBs = srcState.styleConfig.branchStyles[sb];
          if (srcBs.color !== undefined)      destState.styleConfig.branchStyles[sb].color      = srcBs.color;
          if (srcBs.lineType !== undefined)   destState.styleConfig.branchStyles[sb].lineType   = srcBs.lineType;
          if (srcBs.pointShape !== undefined) destState.styleConfig.branchStyles[sb].pointShape = srcBs.pointShape;
          if (srcBs.faded !== undefined)      destState.styleConfig.branchStyles[sb].faded      = srcBs.faded;
          if (srcBs.hideLegend !== undefined) destState.styleConfig.branchStyles[sb].hideLegend = srcBs.hideLegend;
        }
        // Copy per-segment element colors for matching connection keys
        const srcSeg = srcState.styleConfig.elementStyles?.segmentTypes || {};
        if (!destState.styleConfig.elementStyles) destState.styleConfig.elementStyles = {};
        if (!destState.styleConfig.elementStyles.segmentTypes) destState.styleConfig.elementStyles.segmentTypes = {};
        for (const key in srcSeg) {
          // key format: "fromSb|from|toSb|to" — only copy if same connection exists in dest
          destState.styleConfig.elementStyles.segmentTypes[key] = {
            ...destState.styleConfig.elementStyles.segmentTypes[key],
            ...srcSeg[key]
          };
        }
      }

      if (categories.includes('legend')) {
        // Copy legend visibility
        destState.styleConfig.showLegend = srcState.styleConfig.showLegend;
        // Copy custom legend labels only for branches that exist in the destination
        const destBranches = new Set((destState.rows || []).map(r => r.subBranch));
        if (!destState.styleConfig.legendLabels) destState.styleConfig.legendLabels = {};
        for (const sb in srcState.styleConfig.legendLabels) {
          if (!destBranches.size || destBranches.has(sb)) {
            destState.styleConfig.legendLabels[sb] = srcState.styleConfig.legendLabels[sb];
          }
        }
        // Copy legend font + position from fontConfig
        if (!destState.styleConfig.fontConfig) destState.styleConfig.fontConfig = {};
        const srcFc = srcState.styleConfig.fontConfig;
        if (srcFc.legend)    destState.styleConfig.fontConfig.legend    = JSON.parse(JSON.stringify(srcFc.legend));
        if (srcFc.legendPos) destState.styleConfig.fontConfig.legendPos = srcFc.legendPos;
        if (srcFc.legendX != null) destState.styleConfig.fontConfig.legendX = srcFc.legendX;
        if (srcFc.legendY != null) destState.styleConfig.fontConfig.legendY = srcFc.legendY;
      }

      if (categories.includes('typography')) {
        // Copy axis/label fonts but preserve legend fields (handled by 'legend' category above)
        const srcFc = srcState.styleConfig.fontConfig || {};
        const destFc = destState.styleConfig.fontConfig || {};
        destState.styleConfig.fontConfig = {
          ...destFc,
          // Keep these names aligned with the renderer and Typography controls.
          // The old tickNum/axisLbl keys were never read, so their sizes did not
          // propagate when a template was applied to other plots.
          tickNumber: srcFc.tickNumber
            ? JSON.parse(JSON.stringify(srcFc.tickNumber))
            : destFc.tickNumber,
          axisLabel: srcFc.axisLabel
            ? JSON.parse(JSON.stringify(srcFc.axisLabel))
            : destFc.axisLabel,
          // Only copy legend typography if 'legend' category is NOT selected (avoid double-apply)
          ...(categories.includes('legend') ? {} : {
            legend:    srcFc.legend    ? JSON.parse(JSON.stringify(srcFc.legend)) : destFc.legend,
            legendPos: srcFc.legendPos || destFc.legendPos,
            legendX:   srcFc.legendX  ?? destFc.legendX,
            legendY:   srcFc.legendY  ?? destFc.legendY,
          })
        };
      }

      if (categories.includes('annotations')) {
        destState.annotations = JSON.parse(JSON.stringify(srcState.annotations));
      } else if (categories.includes('annStyle')) {
        // Apply text style from source's first annotation to all existing annotations in dest
        const srcAnns = srcState.annotations || [];
        if (srcAnns.length > 0) {
          const refStyle = {
            fontFamily:  srcAnns[0].fontFamily  || 'Inter',
            fontSize:    srcAnns[0].fontSize    || 9,
            fontWeight:  srcAnns[0].fontWeight  || 'normal',
            fontStyle:   srcAnns[0].fontStyle   || 'normal',
            color:       srcAnns[0].color       || '#ff4d4f',
          };
          (destState.annotations || []).forEach(ann => {
            Object.assign(ann, refStyle);
          });
        }
      }
    });
    // Refresh current plot so style tab shows updated values immediately
    this._refreshPlot();
    // Visual feedback
    showMessage('Style template successfully applied to selected plots.', 'success');
  }

  // ─── Annotations overlay rendering ────────────────────────────────────────
  /** A new text in the middle of the plot, ready to type. It is drawn like every other text on the figure. */
  _addAnnotation(xFrac, yFrac) {
    if (!this._state.annotations) this._state.annotations = [];
    const ann = { id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`, text: 'Text', x: xFrac, y: yFrac };
    this._state.annotations.push(ann);
    this._selText = `ann:${ann.id}`; this._selPic = null;
    this._refreshPlot();
    this._txtEditor(this._selText);
  }

  destroy() {
    this._txtAbort?.abort();
    if (this.appState) this.appState.freeEnergySession = { tabs: this._plotTabs, active: this._activeTabIdx, solo: this._plotTabs.length ? null : this._state };
    this._picAbort?.abort();
    this._rxAbort?.abort();
    if (this._onKey) document.removeEventListener('keydown', this._onKey);
    clearTimeout(this._histTimer);
    window.removeEventListener('theme-changed', this._onThemeChanged);
    if (this._ro)       { this._ro.disconnect(); this._ro = null; }
    if (this._interact) { this._interact.dispose(); this._interact = null; }
    this._engine = null;
  }
}

Object.assign(FreeEnergyPlotterPage.prototype, textTools);
