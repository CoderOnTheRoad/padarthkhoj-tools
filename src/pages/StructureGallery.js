import { ThreeViewer } from '../components/ThreeViewer.js';
import { escapeHTML } from '../lib/html.js';
import { addTestButton, foldSection, makeMenu } from '../lib/uiKit.js';
import { looksIonic } from '../lib/bonding.js';
import { setUnitCellVisible } from '../lib/unitCellVisibility.js';
import { syncPeriodicEdgeAtoms } from '../lib/periodicEdgeAtoms.js';
import { ATOM_STYLES, latticeAxes, refreshAtomColours, resetView, setAtomStyle, setBackdrop, setParallel, viewAlong } from '../lib/vestaStyle.js';
import {
  applyTemplate, atomColour, buildTemplate, customColours, downloadTemplate, isCustomColour, listTemplates,
  parseTemplate, resetAllColours, resetAtomColour, saveTemplate, setAtomColour, storeTemplate, TEMPLATE_FORMAT,
} from '../lib/atomColours.js';
import { SESSION_EXTENSION, buildSession, parseSession } from '../lib/gallerySession.js';
import { sendStructure } from '../lib/structureHandoff.js';
import { exportCIF } from '../lib/cifParser.js';
import { requireOrdered } from '../lib/cifOrdering.js';
import { showMessage } from '../lib/notify.js';
import { openSaveAs } from '../lib/saveAsDialog.js';
import { UndoStack, bindUndoKeys, undoButtons } from '../lib/undoProject.js';
import { modelFromCifData } from '../lib/structureFormats.js';
import { FORMAT_LABELS, STRUCTURE_ACCEPT, loadStructure } from '../lib/structureLoader.js';
import { summariseStructure, summaryCSV } from '../lib/structureSummary.js';
import {
  DESCRIPTOR_KINDS, buildDescriptorTemplate, cleanName, defaultName, deleteDescriptorTemplate, describeDefinition,
  descriptorsCSV, evaluateDescriptors, listDescriptorTemplates, parseDescriptorTemplate, storeDescriptorTemplate, unitFor,
} from '../lib/descriptors.js';
import { NEW_ATOM_COLOUR, SCALE_CSS, clearCompare, compareStructures, drawCompare, movedCount } from '../lib/structureCompare.js';
import { MEASURE_TYPES, atomTag, clearOverlay, drawOverlay, formatValue, measure, measurementsCSV, transferMeasurement } from '../lib/measurements.js';
import {
  clearLocalColours, createLocal, createShared, effectiveSettings, hasLocalSettings, removePairRule,
  setBondSetting, setElementMode, setLocalColour, setPairRule, setSetting, supercellCif,
} from '../lib/galleryScope.js';
import { autoControlsTool } from '../lib/assistant/tools/autoControls.js';

const ASSIST = autoControlsTool();   // ✦ Assistant: this page's own controls as actions

// ─────────────────────────────────────────────────────────────────────────────
// Structure Gallery — load many structures, view them one at a time or in a
// grid, and change display settings for all structures or just one.
// ─────────────────────────────────────────────────────────────────────────────

const GRID_SIZES = { 4: [2, 2], 6: [3, 2], 9: [3, 3] };
const EXPORT_W = 1200, EXPORT_H = 900;
let nextId = 1;

const download = (blob, name) => {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
const slug = text => String(text).replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'structure';
const fmt = (value, digits = 3) => Number.isFinite(value) ? value.toFixed(digits) : '—';
const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const norm = u => Math.hypot(...u);
const angleDeg = (u, v) => Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (norm(u) * norm(v))))) * 180 / Math.PI;

export class StructureGalleryPage {
  /** ✦ Assistant: the page's visible settings and buttons (read from the page), applied like clicks. */
  assistantSpec() { return ASSIST.spec(this); }
  assistantApply(changes) { return ASSIST.apply(this, changes); }
  constructor(container, appState, navigate) {
    this.container = container;
    this.appState = appState;
    this.navigate = navigate;
    this.items = [];
    this.shared = createShared();
    this.activeId = null;
    this.scope = 'all';
    this.layout = 'single';
    this.gridSize = 4;
    this.page = 0;
    this.sync = true;
    this.labelsInExport = true;
    this.tiles = [];
    this.driver = null;
    this.drawer = null; // 'summary' | 'descriptors' | null
    this.descriptors = (() => { try { return JSON.parse(localStorage.getItem('pk-gallery-descriptors') || '[]'); } catch { return []; } })();
    this.dKind = 'bond';
    this.measureOn = false;
    this.measureType = 'distance';
    this.measurePeriodic = true;
    this.measureInExport = true;
    this.measureLabels = true;
    this.picks = { itemId: null, atoms: [] };
    this.measureCounts = { d: 0, a: 0, t: 0 };
    this.compare = { on: false, refId: null, cutoff: 0.1, exaggerate: 5, fade: true, arrows: true };
    this._measureKey = event => {
      if (!this.measureOn || event.target.closest?.('input, select, textarea')) return;
      if (event.key === 'Escape') { if (this.picks.atoms.length) this._clearPicks(); else this._setMeasure(false); }
      else if (event.key === 'Backspace') { event.preventDefault(); this._undoPick(); }
    };
    document.addEventListener('keydown', this._measureKey);
    this._themeListener = event => this.tiles.forEach(tile => tile.viewer.setTheme(event.detail.isLight));
    window.addEventListener('theme-changed', this._themeListener);
  }

  get active() { return this.items.find(item => item.id === this.activeId) || null; }

  // ── Layout ────────────────────────────────────────────────────────────────

  render() {
    this.container.innerHTML = `
      <div class="sg-layout">
        <section class="sg-main">
          <div class="sg-toolbar" role="toolbar" aria-label="Gallery controls">
            <button type="button" class="sg-btn sg-icon" data-act="toggle-nav" aria-pressed="true" title="Hide the left navigation sidebar">
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/></svg></button>
            <button type="button" class="sg-btn sg-primary" data-act="add" title="Add structure files"><span class="sg-ico">＋</span><span class="sg-lbl"> Add structures</span></button>
            <input type="file" id="sg-file" multiple accept="${STRUCTURE_ACCEPT}" hidden>
            <div class="sg-seg" role="group" aria-label="Layout">
              <button type="button" data-layout="single" aria-pressed="true">Single</button>
              <button type="button" data-layout="grid" aria-pressed="false">Grid</button>
            </div>
            <select class="sg-select" data-grid-size aria-label="Grid size" hidden>
              <option value="4">2 × 2</option><option value="6">3 × 2</option><option value="9">3 × 3</option>
            </select>
            <label class="sg-check" data-sync-wrap hidden><input type="checkbox" data-sync checked> Sync rotation</label>
            <div class="sg-seg" role="group" aria-label="View direction">
              <button type="button" data-view="0" class="ax-a" title="View along a (all visible structures)">a</button>
              <button type="button" data-view="1" class="ax-b" title="View along b">b</button>
              <button type="button" data-view="2" class="ax-c" title="View along c">c</button>
              <button type="button" data-act="reset-view" title="Reset view">⟲</button>
            </div>
            <button type="button" class="sg-btn sg-measure-btn" data-act="measure" aria-pressed="false" title="Measure distances, angles and dihedrals by clicking atoms"><span class="sg-ico">⟷</span><span class="sg-lbl"> Measure</span></button>
            <button type="button" class="sg-btn sg-compare-btn" data-act="compare" aria-pressed="false" title="Highlight atoms that moved compared with a reference structure"><span class="sg-ico">⇄</span><span class="sg-lbl"> Compare</span></button>
            <button type="button" class="sg-btn" data-act="descriptors" aria-pressed="false" title="Compute geometric descriptors for every structure and export them"><span class="sg-ico">∑</span><span class="sg-lbl"> Descriptors</span></button>
            <span class="sg-spacer" data-analyse-slot></span>
            <button type="button" class="sg-btn" data-act="summary" aria-pressed="false" title="Summary table of all structures"><span class="sg-ico">▤</span><span class="sg-lbl"> Summary</span></button>
            <div class="sg-menu-wrap">
              <button type="button" class="sg-btn" data-act="export-menu" aria-haspopup="true" title="Save / open session and export"><span class="sg-lbl">File </span>▾</button>
              <div class="sg-menu" data-export-menu hidden>
                <button type="button" data-act="session-save">↓ Save session (${SESSION_EXTENSION})</button>
                <button type="button" data-act="session-open">↑ Open session…</button>
                <input type="file" id="sg-session-file" accept=".json,application/json" hidden>
                <div class="sg-menu-sep">Structure files</div>
                <button type="button" data-act="save-as" title="CIF, POSCAR, QE input, XSF, XYZ or MOL — shows what the format cannot keep">Save selected structure as…</button>
                <button type="button" data-act="save-all-as" title="Every structure in one format, as a ZIP">Save all structures as… (.zip)</button>
                <div class="sg-menu-sep">Export</div>
                <button type="button" data-act="export-zip">PNG of every structure (.zip)</button>
                <button type="button" data-act="export-figure">Combined figure (.png)</button>
                <button type="button" data-act="export-csv">Summary table (.csv)</button>
                <button type="button" data-act="export-measure">Measurements (.csv)</button>
                <button type="button" data-act="export-descriptors">Descriptors (.csv)</button>
                <label class="sg-check"><input type="checkbox" data-export-measure checked> Show measurements on images</label>
                <label class="sg-check"><input type="checkbox" data-export-labels checked> Print labels on images</label>
              </div>
            </div>
            <button type="button" class="sg-btn sg-icon" data-act="toggle-side" aria-pressed="true" title="Hide the right settings panel">
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M15 4v16"/></svg></button>
          </div>
          <div class="sg-measure-bar" data-measure-bar hidden role="region" aria-label="Measure tool"></div>
          <div class="sg-compare-bar" data-compare-bar hidden role="region" aria-label="Compare with reference"></div>
          <div class="sg-stage" data-stage>
            <div class="sg-empty" data-empty>
              <div class="sg-empty-icon">▦</div>
              <h2>Drop structure files here</h2>
              <p>CIF · POSCAR / CONTCAR · Quantum ESPRESSO input & output — as many as you like.</p>
              <button type="button" class="sg-btn sg-primary" data-act="add">Choose files</button>
            </div>
          </div>
          <div class="sg-pager" data-pager hidden></div>
          <div class="sg-strip" data-strip aria-label="Loaded structures"></div>
          <div class="sg-summary" data-summary hidden></div>
          <div class="sg-toast" data-toast role="status" aria-live="polite"></div>
        </section>
        <div class="sg-resizer" data-resizer role="separator" aria-orientation="vertical" aria-label="Resize settings panel" tabindex="0" title="Drag to resize · double-click to reset"></div>
        <aside class="sg-side" data-side></aside>
      </div>`;
    // Fewer toolbar buttons: the three analysis panels share one menu (Measure stays visible as a mode)
    const q = sel => this.container.querySelector(sel);
    makeMenu([q('[data-act="compare"]'), q('[data-act="descriptors"]'), q('[data-act="summary"]')], { label: 'Analyse', title: 'Compare structures, descriptors and summary table', before: q('[data-analyse-slot]').nextSibling });
    addTestButton(this.container.querySelector('[data-empty] [data-act="add"]'), { files: ['halfc1.cif', 'full.cif', 'rutile.cif', 'CeO2.cif', 'ZnO.cif'], input: this.container.querySelector('#sg-file') });
    this._bind();
    this._setupUndo();
    this._renderAll();
  }

  // ── Undo / redo: removing, renaming, per-structure and shared settings, colours, descriptors, measurements ──
  // Snapshots hold everything except the structures themselves, which stay in this._itemStore by id.
  _galleryState() {
    return {
      items: this.items.map(item => ({ id: item.id, label: item.label, local: item.local, measurements: item.measurements || [] })),
      shared: this.shared, descriptors: this.descriptors, colours: customColours(), compareRef: this.compare.refId,
    };
  }
  _applyGalleryState(state) {
    if (this.measureOn) this._setMeasure(false);
    this.items.forEach(item => this._itemStore.set(item.id, item));
    this.items = state.items.filter(entry => this._itemStore.has(entry.id)).map(entry => Object.assign(this._itemStore.get(entry.id), {
      label: entry.label, local: entry.local, measurements: entry.measurements, display: null, cmp: null, summary: null, summaryKey: '',
    }));
    this.shared = state.shared; this.descriptors = state.descriptors; this._saveDescriptors();
    if (JSON.stringify(state.colours) !== JSON.stringify(customColours())) {
      if (state.colours && Object.keys(state.colours).length) { try { resetAllColours(); applyTemplate({ colours: state.colours }); } catch { resetAllColours(); } }
      else resetAllColours();
    }
    if (!this.items.some(item => item.id === this.activeId)) this.activeId = this.items[0]?.id ?? null;
    if (this.items.some(item => item.id === state.compareRef)) this.compare.refId = state.compareRef;
    this.page = Math.min(this.page, Math.max(0, this._pageCount() - 1));
    this._disposeTiles();
    this._renderAll();
    this._renderSide();
  }
  _setupUndo() {
    this._itemStore = new Map();
    this.undo = new UndoStack({ capture: () => this._galleryState(), restore: state => this._applyGalleryState(state), onChange: () => this._undoUi?.update() });
    this._undoUi = undoButtons(this.undo, { className: 'sg-btn' });
    const anchor = this.container.querySelector('[data-act="add"]');
    anchor.after(this._undoUi.el);
    this._unbindUndoKeys = bindUndoKeys(this.container, this.undo);
    // Any click, typing or choice in the gallery may change something: record it once things settle
    const later = () => this.undo.recordSoon(450);
    ['change', 'input', 'click', 'pointerup', 'keyup'].forEach(type => this.container.addEventListener(type, later));
    this.undo.reset();
  }

  _bind() {
    const root = this.container;
    const fileInput = root.querySelector('#sg-file');
    const sessionInput = root.querySelector('#sg-session-file');
    sessionInput.addEventListener('change', () => {
      const file = sessionInput.files?.[0]; sessionInput.value = '';
      if (file) file.text().then(text => this._openSession(text, file.name)).catch(error => this._toast(error.message, true));
    });
    fileInput.addEventListener('change', () => { this._addFiles([...fileInput.files]); fileInput.value = ''; });
    const stage = root.querySelector('[data-stage]');
    stage.addEventListener('dragover', event => { event.preventDefault(); stage.classList.add('dragging'); });
    stage.addEventListener('dragleave', () => stage.classList.remove('dragging'));
    stage.addEventListener('drop', event => {
      event.preventDefault(); stage.classList.remove('dragging');
      this._addFiles([...(event.dataTransfer?.files || [])]);
    });

    root.querySelector('.sg-main').addEventListener('click', event => {
      const target = event.target.closest('button'); if (!target) return;
      const act = target.dataset.act;
      if (act === 'add') fileInput.click();
      else if (target.dataset.layout) this._setLayout(target.dataset.layout);
      else if (target.dataset.view !== undefined) this._viewAlong(Number(target.dataset.view));
      else if (act === 'reset-view') this._eachViewer(viewer => resetView(viewer));
      else if (act === 'summary' || act === 'descriptors') { this.drawer = this.drawer === act ? null : act; this._renderSummary(); }
      else if (act === 'export-menu') this._toggleExportMenu(target);
      else if (act === 'save-as') this._saveAs(false);
      else if (act === 'save-all-as') this._saveAs(true);
      else if (act === 'export-zip') this._exportImages('zip');
      else if (act === 'export-figure') this._exportImages('figure');
      else if (act === 'export-csv') this._exportCSV();
      else if (act === 'export-measure') this._exportMeasurements();
      else if (act === 'session-save') this._saveSession();
      else if (act === 'session-open') root.querySelector('#sg-session-file').click();
      else if (act === 'export-descriptors') this._exportDescriptors();
      else if (act === 'measure') this._setMeasure(!this.measureOn);
      else if (act === 'compare') this._setCompare(!this.compare.on);
      else if (act === 'toggle-nav') this._setPanels({ nav: !this.panels.nav });
      else if (act === 'toggle-side') this._setPanels({ side: !this.panels.side });
      else if (target.dataset.measureType) { this.measureType = target.dataset.measureType; this._clearPicks(); }
      else if (act === 'pick-undo') this._undoPick();
      else if (act === 'pick-clear') this._clearPicks();
      else if (act === 'page-prev') this._setPage(this.page - 1);
      else if (act === 'page-next') this._setPage(this.page + 1);
      else if (target.dataset.select) this._setActive(Number(target.dataset.select), { reveal: true });
      else if (target.dataset.remove) this._removeItem(Number(target.dataset.remove));
      if ((act?.startsWith('export-') && act !== 'export-menu') || act?.startsWith('session-')) root.querySelector('[data-export-menu]').hidden = true;
    });
    root.querySelector('[data-grid-size]').addEventListener('change', event => {
      this.gridSize = Number(event.target.value); this.page = 0; this._renderStage();
    });
    root.querySelector('[data-sync]').addEventListener('change', event => { this.sync = event.target.checked; });
    root.querySelector('[data-export-labels]').addEventListener('change', event => { this.labelsInExport = event.target.checked; });
    root.querySelector('[data-export-measure]').addEventListener('change', event => { this.measureInExport = event.target.checked; });
    const compareBar = root.querySelector('[data-compare-bar]');
    const compareInput = event => {
      const t = event.target, c = this.compare;
      if (t.matches('[data-cmp-ref]')) c.refId = Number(t.value);
      else if (t.matches('[data-cmp-cutoff]')) c.cutoff = Math.max(0, Number(t.value) || 0);
      else if (t.matches('[data-cmp-ex]')) { c.exaggerate = Number(t.value); t.nextElementSibling.textContent = `×${t.value}`; }
      else if (t.matches('[data-cmp-fade]')) c.fade = t.checked;
      else if (t.matches('[data-cmp-arrows]')) c.arrows = t.checked;
      else return;
      this._applyCompareAll();
      if (!t.matches('[data-cmp-ex]')) this._renderCompareBar();
    };
    compareBar.addEventListener('input', event => { if (event.target.matches('[data-cmp-ex]')) compareInput(event); });
    compareBar.addEventListener('change', compareInput);
    compareBar.addEventListener('keydown', event => event.stopPropagation());
    root.querySelector('[data-measure-bar]').addEventListener('change', event => {
      if (event.target.matches('[data-measure-periodic]')) this.measurePeriodic = event.target.checked;
    });
    this._outside = event => {
      const menu = root.querySelector('[data-export-menu]');
      if (menu && !menu.hidden && !event.target.closest('.sg-menu-wrap')) menu.hidden = true;
    };
    document.addEventListener('pointerdown', this._outside);

    // Rename from the strip (double-click) or the summary table.
    root.querySelector('[data-strip]').addEventListener('dblclick', event => {
      const chip = event.target.closest('[data-select]'); if (chip) this._rename(Number(chip.dataset.select));
    });
    root.querySelector('[data-summary]').addEventListener('change', event => {
      const id = Number(event.target.dataset.labelFor); if (!id) return;
      const item = this.items.find(entry => entry.id === id);
      if (item) { item.label = event.target.value.trim() || item.name; this._renderStrip(); this._updateTileLabels(); }
    });
    root.querySelector('[data-summary]').addEventListener('click', event => {
      if (event.target.closest('[data-act="export-csv"]')) this._exportCSV();
      else this._descriptorClick(event);
    });
    root.querySelector('[data-summary]').addEventListener('change', event => this._descriptorChange(event));
    root.querySelector('[data-summary]').addEventListener('keydown', event => event.stopPropagation());

    this._bindSide();
    this._bindResizer();
    this._setPanels({});
    this._syncLoop();
  }

  // ── Panels: show/hide both sides, drag to resize the right panel ─────────

  _readPanels() {
    const fallback = { nav: true, side: true, width: 330 };
    try { return { ...fallback, ...JSON.parse(localStorage.getItem('pk-gallery-panels') || '{}') }; } catch { return fallback; }
  }

  _setPanels(change) {
    this.panels = { ...(this.panels || this._readPanels()), ...change };
    const { nav, side, width } = this.panels;
    try { localStorage.setItem('pk-gallery-panels', JSON.stringify(this.panels)); } catch { /* optional */ }
    // The app's navigation sidebar lives outside this page; hide it with a
    // root class that destroy() removes, so other tools are unaffected.
    document.documentElement.classList.toggle('sg-nav-hidden', !nav);
    const layout = this.container.querySelector('.sg-layout');
    layout.classList.toggle('sg-side-hidden', !side);
    layout.style.setProperty('--sg-side-w', `${width}px`);
    const navButton = this.container.querySelector('[data-act="toggle-nav"]');
    navButton.setAttribute('aria-pressed', String(nav));
    navButton.title = nav ? 'Hide the left navigation sidebar' : 'Show the left navigation sidebar';
    const sideButton = this.container.querySelector('[data-act="toggle-side"]');
    sideButton.setAttribute('aria-pressed', String(side));
    sideButton.title = side ? 'Hide the right settings panel' : 'Show the right settings panel';
  }

  _bindResizer() {
    const handle = this.container.querySelector('[data-resizer]'), layout = this.container.querySelector('.sg-layout');
    const clamp = width => Math.round(Math.max(260, Math.min(width, Math.min(720, layout.clientWidth - 360))));
    handle.addEventListener('pointerdown', event => {
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      layout.classList.add('sg-resizing');
      const move = moveEvent => {
        const width = clamp(layout.getBoundingClientRect().right - moveEvent.clientX);
        this.panels.width = width;
        layout.style.setProperty('--sg-side-w', `${width}px`);
      };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        layout.classList.remove('sg-resizing');
        this._setPanels({});
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up, { once: true });
      handle.addEventListener('pointercancel', up, { once: true });
    });
    handle.addEventListener('dblclick', () => this._setPanels({ width: 330 }));
    handle.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      this._setPanels({ width: clamp(this.panels.width + (event.key === 'ArrowLeft' ? 20 : -20)) });
    });
  }

  /** Open the export menu toward whichever side has room, so it never slides
   *  under the sidebar when the toolbar wraps and the button sits at the left. */
  _toggleExportMenu(button) {
    const menu = this.container.querySelector('[data-export-menu]');
    menu.hidden = !menu.hidden;
    if (menu.hidden) return;
    const area = this.container.querySelector('.sg-main').getBoundingClientRect();
    const anchor = button.getBoundingClientRect(), width = menu.offsetWidth;
    const fitsRight = anchor.left + width <= area.right - 8;
    menu.style.left = fitsRight ? '0' : 'auto';
    menu.style.right = fitsRight ? 'auto' : '0';
  }

  _renderAll() {
    if (this.compare.on) {
      if (this.items.length < 2) this._setCompare(false);
      else {
        if (!this.items.some(item => item.id === this.compare.refId)) this.compare.refId = this.items[0].id;
        this._renderCompareBar();
      }
    }
    this._renderToolbar();
    this._renderStage();
    this._renderStrip();
    this._renderSide();
    this._renderSummary();
  }

  _renderToolbar() {
    const root = this.container;
    root.querySelectorAll('[data-layout]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.layout === this.layout)));
    root.querySelector('[data-grid-size]').hidden = this.layout !== 'grid';
    root.querySelector('[data-grid-size]').value = String(this.gridSize);
    root.querySelector('[data-sync-wrap]').hidden = this.layout !== 'grid';
    root.querySelector('[data-act="summary"]').setAttribute('aria-pressed', String(this.drawer === 'summary'));
    root.querySelector('[data-act="descriptors"]').setAttribute('aria-pressed', String(this.drawer === 'descriptors'));
  }

  // ── Files ─────────────────────────────────────────────────────────────────

  async _addFiles(files) {
    if (!files.length) return;
    const errors = [], added = [], notes = [];
    for (const file of files) {
      try {
        const text = await file.text();
        if (/\.json$/i.test(file.name) && text.includes('padarthkhoj-gallery-session')) { this._openSession(text, file.name); return; }
        const { cifData, format, model, notices } = loadStructure(file.name, text);
        const item = { id: nextId++, name: file.name, label: file.name.replace(/\.[^.]+$/, ''), format, cif: cifData, model, local: createLocal(), summary: null, summaryKey: '' };
        this.items.push(item); added.push(item);
        notices.filter(n => /box|frames|steps|first one/.test(n)).forEach(n => notes.push(`${file.name}: ${n}`));
      } catch (error) { errors.push(`${file.name}: ${error.message}`); }
    }
    added.forEach(item => this._itemStore.set(item.id, item));
    if (added.length && !this.active) this.activeId = added[0].id;
    if (added.length > 1 && this.items.length > 1 && this.layout === 'single' && this.items.length === added.length) {
      this.layout = 'grid'; // a fresh batch of several files opens as a grid
    }
    this._renderAll();
    if (added.length) this.undo.record();
    if (errors.length) this._toast(`${added.length} loaded · ${errors.length} skipped — ${errors.slice(0, 3).join(' | ')}`, true);
    else this._toast(`${added.length} structure${added.length === 1 ? '' : 's'} loaded${notes.length ? ` — ${notes.slice(0, 2).join(' | ')}` : ''}`);
  }

  /** Save the selected structure (or all of them) in another format. */
  _saveAs(all) {
    const list = all ? this.items : [this.active].filter(Boolean);
    if (!list.length) { this._toast('Load a structure first', true); return; }
    openSaveAs(list.map(item => ({ name: item.label || item.name, model: item.model || modelFromCifData(item.cif) })), { title: all ? 'Save all structures as' : `Save ${list[0].label} as`, zipName: 'structures' });
  }

  _removeItem(id) {
    this.items = this.items.filter(item => item.id !== id);
    if (this.activeId === id) this.activeId = this.items[0]?.id ?? null;
    this.page = Math.min(this.page, Math.max(0, this._pageCount() - 1));
    this._renderAll();
  }

  _rename(id) {
    const item = this.items.find(entry => entry.id === id); if (!item) return;
    const chip = this.container.querySelector(`[data-strip] [data-select="${id}"] .sg-chip-label`); if (!chip) return;
    const input = document.createElement('input');
    input.className = 'sg-rename'; input.value = item.label; input.maxLength = 80;
    chip.replaceWith(input); input.focus(); input.select();
    const done = commit => {
      if (commit) item.label = input.value.trim() || item.name;
      this._renderStrip(); this._updateTileLabels(); this._renderSummary();
    };
    input.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Enter') done(true); else if (event.key === 'Escape') done(false);
    });
    input.addEventListener('blur', () => done(true), { once: true });
  }

  // ── Stage: single view or grid of tiles ──────────────────────────────────

  _pageCount() { return this.layout === 'grid' ? Math.ceil(this.items.length / this.gridSize) : this.items.length; }

  _visibleItems() {
    if (!this.items.length) return [];
    if (this.layout === 'single') return this.active ? [this.active] : [];
    return this.items.slice(this.page * this.gridSize, (this.page + 1) * this.gridSize);
  }

  _disposeTiles() {
    this.tiles.forEach(({ viewer, el }) => {
      viewer.dispose();
      try { viewer.renderer.forceContextLoss(); } catch { /* already released */ }
      el.remove();
    });
    this.tiles = [];
    this.driver = null;
  }

  _setLayout(layout) {
    if (layout === this.layout) return;
    this.layout = layout;
    if (layout === 'grid') this.page = Math.max(0, Math.floor(this.items.findIndex(item => item.id === this.activeId) / this.gridSize));
    this._renderToolbar();
    this._renderStage();
  }

  _setPage(page) {
    const max = this._pageCount() - 1;
    this.page = Math.max(0, Math.min(max, page));
    this._renderStage();
  }

  /** Toolbar buttons that need structures are disabled (with a reason) until some are loaded. */
  _updateToolbarState() {
    const root = this.container, count = this.items.length;
    const set = (el, off, reason) => {
      if (!el) return;
      if (el.dataset.pkTitle === undefined) el.dataset.pkTitle = el.getAttribute('title') || '';
      el.disabled = off;
      if (off) el.title = reason; else if (el.dataset.pkTitle) el.title = el.dataset.pkTitle; else el.removeAttribute('title');
    };
    const none = count === 0, first = 'Add structures first';
    root.querySelectorAll('.sg-toolbar [data-layout], .sg-toolbar [data-view], .sg-toolbar [data-act="reset-view"], .sg-toolbar [data-grid-size], .sg-toolbar [data-sync]')
      .forEach(el => set(el, none, first));
    ['measure', 'descriptors', 'summary'].forEach(act => set(root.querySelector(`.sg-toolbar [data-act="${act}"]`), none, first));
    set(root.querySelector('.sg-toolbar [data-act="compare"]'), count < 2, none ? first : 'Load at least two structures to compare');
    root.querySelectorAll('[data-export-menu] [data-act^="export-"], [data-export-menu] [data-act="session-save"]').forEach(el => set(el, none, first));
  }

  _renderStage() {
    const stage = this.container.querySelector('[data-stage]');
    const empty = stage.querySelector('[data-empty]');
    empty.hidden = this.items.length > 0;
    this._updateToolbarState();
    stage.classList.toggle('sg-grid', this.layout === 'grid');
    const visible = this._visibleItems();

    // Single view keeps one viewer alive and just swaps structures into it.
    if (this.layout === 'single' && this.tiles.length === 1 && !this.tiles[0].grid && visible.length === 1) {
      this._loadIntoTile(this.tiles[0], visible[0]);
      this._renderPager();
      return;
    }
    this._disposeTiles();
    if (this.layout === 'grid') {
      const [cols, rows] = GRID_SIZES[this.gridSize];
      stage.style.setProperty('--sg-cols', String(Math.min(cols, Math.max(1, visible.length))));
      stage.style.setProperty('--sg-rows', String(Math.min(rows, Math.ceil(visible.length / cols)) || 1));
    }
    visible.forEach(item => {
      const el = document.createElement('div');
      el.className = 'sg-tile' + (this.layout === 'grid' ? ' sg-tile-grid' : '');
      el.innerHTML = `<canvas></canvas><div class="sg-tile-label"></div><div class="sg-tile-cmp" hidden></div><div class="sg-tile-info" hidden></div>`;
      stage.appendChild(el);
      const viewer = new ThreeViewer(el.querySelector('canvas'));
      viewer.viewTools?.setMeasureEnabled(false);   // the gallery has its own Measure tool (shared by all tiles); scale and cell lengths stay
      const tile = { el, viewer, item: null, grid: this.layout === 'grid' };
      viewer.onSelectAtomCallback = indices => this._showSelection(tile, indices);
      // In measure mode, atom clicks become measurement picks instead of selection.
      const baseSelect = viewer.selectAtom.bind(viewer);
      tile.baseSelect = baseSelect;
      viewer.selectAtom = (index, toggle) => (this.measureOn ? this._pick(tile, index)
        : this.compare.on ? this._compareInfo(tile, index) : baseSelect(index, toggle));
      el.addEventListener('pointerdown', event => { tile.down = { x: event.clientX, y: event.clientY }; });
      el.addEventListener('pointerup', event => {
        tile.dragged = tile.down ? Math.hypot(event.clientX - tile.down.x, event.clientY - tile.down.y) > 4 : false;
      });
      const drive = () => { this.driver = tile; if (this.activeId !== tile.item?.id) this._setActive(tile.item.id); };
      el.addEventListener('pointerdown', drive);
      el.addEventListener('wheel', () => { this.driver = tile; }, { passive: true });
      this.tiles.push(tile);
      this._loadIntoTile(tile, item);
    });
    this._renderPager();
    this._markActiveTile();
  }

  _preBuild(viewer, item) {
    const eff = effectiveSettings(this.shared, item.local);
    viewer.colourOverrides = eff.colours;
    viewer.bondSettings = {
      visible: eff.bond.visible, scale: eff.bond.scale, rules: eff.bond.rules,
      skipMetalMetal: Boolean(eff.bond.skipMetalMetal), metalMetalUserSet: eff.bond.skipMetalMetal !== null,
    };
    viewer.periodicEdgeVisible = eff.edges;
    if (viewer.vesta) viewer.vesta.style = eff.style;
    return eff;
  }

  /** Structure as displayed: the original cell, or a view-only supercell. */
  _displayCif(item, eff = effectiveSettings(this.shared, item.local)) {
    const repeat = eff.repeat || [1, 1, 1], key = repeat.join('x');
    if (item.display?.key !== key || item.display.source !== item.cif) item.display = { key, source: item.cif, cif: supercellCif(item.cif, repeat) };
    return item.display.cif;
  }

  /** Hide/fade elements: bonds to hidden atoms are dropped (call before compare). */
  _applyElementBonds(viewer, eff) {
    const modes = eff.elements || {};
    const anyHidden = Object.values(modes).includes('hide');
    viewer.bondAtomVisible = anyHidden ? i => modes[viewer.bondAtoms[i]?.element] !== 'hide' : null;
    // Bonds between two faded atoms fade too; bonds to a shown atom (e.g. slab–adsorbate) stay solid.
    const anyFaded = Object.values(modes).includes('fade');
    viewer.bondFade = anyFaded ? (i, j) => modes[viewer.bondAtoms[i]?.element] === 'fade' && modes[viewer.bondAtoms[j]?.element] === 'fade' : null;
    viewer.rerenderBonds?.();
  }

  /** Per-atom part of the element filter (call after compare, which resets materials). */
  _applyElementMaterials(viewer, eff) {
    const modes = eff.elements || {}, comparing = Boolean(viewer.compareState);
    viewer.atomMeshes.forEach(mesh => {
      const mode = modes[mesh.userData.element], material = mesh.material;
      // Layer 31 is neither rendered nor hit by clicks (raycasts use layer 0).
      if (mode === 'hide') mesh.layers.set(31); else mesh.layers.set(0);
      if (mode === 'fade') { material.transparent = true; material.opacity = 0.16; material.depthWrite = false; }
      else if (!comparing) { material.transparent = false; material.opacity = 1; material.depthWrite = true; }
    });
    syncPeriodicEdgeAtoms(viewer);
  }

  _loadIntoTile(tile, item) {
    tile.item = item;
    const eff = this._preBuild(tile.viewer, item);
    const display = this._displayCif(item, eff);
    tile.display = display; tile.repeatKey = (eff.repeat || [1, 1, 1]).join('x');
    tile.viewer.buildStructure(display);
    setUnitCellVisible(tile.viewer, eff.box);
    setAtomStyle(tile.viewer, eff.style);
    this._applyElementBonds(tile.viewer, eff);
    tile.el.dataset.id = String(item.id);
    tile.el.querySelector('.sg-tile-info').hidden = true;
    this._drawMeasureOverlay(tile);
    this._applyCompare(tile);
    this._updateTileLabels();
  }

  // ── Compare with a reference ─────────────────────────────────────────────

  _setCompare(on) {
    if (on && this.items.length < 2) { this._toast('Load at least two structures to compare.', true); return; }
    if (on && this.measureOn) this._setMeasure(false);
    this.compare.on = on;
    if (on && !this.items.some(item => item.id === this.compare.refId)) this.compare.refId = this.items[0].id;
    this.tiles.forEach(tile => { tile.baseSelect?.(-1, false); tile.el.querySelector('.sg-tile-info').hidden = true; });
    this.container.querySelector('[data-act="compare"]').setAttribute('aria-pressed', String(on));
    this._applyCompareAll();
    this._renderCompareBar();
  }

  _compareResult(item) {
    const ref = this.items.find(entry => entry.id === this.compare.refId);
    if (!ref || ref === item) return null;
    if (item.cmp?.refId !== ref.id) item.cmp = { refId: ref.id, result: compareStructures(item.cif, ref.cif) };
    return item.cmp.result;
  }

  /** Top of the colour scale: the largest displacement among compared structures. */
  _compareTop() {
    const max = Math.max(0, ...this.items.map(item => this._compareResult(item)?.stats.max || 0));
    return Math.max(max, this.compare.cutoff * 2, 0.05);
  }

  _applyCompare(tile, top = null) {
    this._drawCompareLine(tile, top);
    if (tile.item) this._applyElementMaterials(tile.viewer, effectiveSettings(this.shared, tile.item.local));
  }

  _drawCompareLine(tile, top) {
    const line = tile.el.querySelector('.sg-tile-cmp');
    if (!this.compare.on || !tile.item) { clearCompare(tile.viewer); line.hidden = true; return; }
    const result = this._compareResult(tile.item);
    line.hidden = false;
    if (!result) { clearCompare(tile.viewer); line.innerHTML = '<b>Reference</b>'; line.className = 'sg-tile-cmp ref'; return; }
    const c = this.compare;
    drawCompare(tile.viewer, tile.display || tile.item.cif, result, { cutoff: c.cutoff, top: top ?? this._compareTop(), exaggerate: c.exaggerate, fade: c.fade, arrows: c.arrows });
    const moved = movedCount(result, c.cutoff);
    line.className = 'sg-tile-cmp';
    line.innerHTML = `<b>${moved}</b> moved ≥ ${c.cutoff} Å · max <b>${result.stats.max.toFixed(3)}</b> Å · RMSD ${result.stats.rmsd.toFixed(3)} Å` +
      (result.newAtoms.length ? ` · <span class="new">${result.newAtoms.length} new</span>` : '') +
      (result.missing.length ? ` · ${result.missing.length} only in reference` : '') +
      (result.mode === 'nearest' ? ' <small title="Atom order or count differs, so atoms were matched to the nearest same-element atom">(matched by position)</small>' : '');
  }

  _applyCompareAll() {
    const top = this.compare.on ? this._compareTop() : null;
    this.tiles.forEach(tile => this._applyCompare(tile, top));
  }

  _renderCompareBar() {
    const bar = this.container.querySelector('[data-compare-bar]'), c = this.compare;
    bar.hidden = !c.on;
    if (!c.on) return;
    const top = this._compareTop();
    bar.innerHTML = `
      <label class="sg-field sg-inline">Reference
        <select data-cmp-ref>${this.items.map((item, index) => `<option value="${item.id}" ${item.id === c.refId ? 'selected' : ''}>${index + 1}. ${escapeHTML(item.label)}</option>`).join('')}</select></label>
      <label class="sg-field sg-inline">Moved if ≥ <input type="number" data-cmp-cutoff value="${c.cutoff}" min="0" step="0.01"> Å</label>
      <label class="sg-check"><input type="checkbox" data-cmp-arrows ${c.arrows ? 'checked' : ''}> Arrows</label>
      <label class="sg-field sg-inline sg-ex">Arrow length <input type="range" data-cmp-ex min="1" max="20" step="1" value="${c.exaggerate}" ${c.arrows ? '' : 'disabled'}><b>×${c.exaggerate}</b></label>
      <label class="sg-check"><input type="checkbox" data-cmp-fade ${c.fade ? 'checked' : ''}> Fade unchanged</label>
      <span class="sg-legend" title="Glow colour = how far the atom moved">
        <small>${c.cutoff} Å</small><i style="background:${SCALE_CSS}"></i><small>${top.toFixed(2)} Å</small>
        <i class="sg-legend-new" style="background:${NEW_ATOM_COLOUR}"></i><small>no partner</small></span>
      <button type="button" class="sg-btn" data-act="compare">Done</button>`;
  }

  _compareInfo(tile, index) {
    const info = tile.el.querySelector('.sg-tile-info');
    if (index < 0 || tile.dragged || !tile.item) { info.hidden = true; return; }
    index %= tile.item.cif.atoms.length; // supercell copies map back to the original atom
    const atom = tile.item.cif.atoms[index], result = this._compareResult(tile.item);
    const name = `${escapeHTML(atom.sym)}${index + 1}`;
    if (!result) { info.innerHTML = `<b>${name}</b><span>This is the reference structure</span>`; info.hidden = false; return; }
    const entry = result.atoms[index], ref = this.items.find(item => item.id === this.compare.refId);
    info.innerHTML = entry
      ? `<b>${name}</b><span>moved ${entry.d.toFixed(4)} Å</span><small>Δx ${entry.vec[0].toFixed(3)} · Δy ${entry.vec[1].toFixed(3)} · Δz ${entry.vec[2].toFixed(3)} Å<br>matched to ${escapeHTML(ref.cif.atoms[entry.refIndex].sym)}${entry.refIndex + 1} in ${escapeHTML(ref.label)}</small>`
      : `<b>${name}</b><span>no partner in the reference</span><small>No ${escapeHTML(atom.sym)} atom of ${escapeHTML(ref.label)} within 1.5 Å — e.g. an added adsorbate.</small>`;
    info.hidden = false;
  }

  // ── Measure tool ─────────────────────────────────────────────────────────

  _setMeasure(on) {
    if (on && this.compare.on) this._setCompare(false);
    this.measureOn = on;
    this._clearPicks({ silent: true });
    this.tiles.forEach(tile => { tile.baseSelect?.(-1, false); tile.el.querySelector('.sg-tile-info').hidden = true; });
    this.container.querySelector('.sg-main').classList.toggle('measuring', on);
    this.container.querySelector('[data-act="measure"]').setAttribute('aria-pressed', String(on));
    this._renderMeasureBar();
    this._renderSide();
  }

  _renderMeasureBar() {
    const bar = this.container.querySelector('[data-measure-bar]');
    bar.hidden = !this.measureOn;
    if (!this.measureOn) return;
    const need = MEASURE_TYPES[this.measureType].atoms, have = this.picks.atoms.length;
    const item = this.items.find(entry => entry.id === this.picks.itemId);
    const picked = item ? this.picks.atoms.map(index => atomTag(item.cif, index)).join(' → ') : '';
    bar.innerHTML = `
      <div class="sg-seg" role="group" aria-label="Measurement type">${Object.entries(MEASURE_TYPES).map(([key, spec]) =>
        `<button type="button" data-measure-type="${key}" aria-pressed="${key === this.measureType}">${spec.label}</button>`).join('')}</div>
      <span class="sg-measure-status">${have
        ? `<b>${escapeHTML(picked)}</b> — pick ${need - have} more atom${need - have === 1 ? '' : 's'}`
        : `Click ${need} atoms${this.measureType === 'angle' ? ' (middle atom = vertex)' : ''}`}</span>
      <label class="sg-check" title="Use the nearest periodic image, so bonds across the cell boundary measure correctly"><input type="checkbox" data-measure-periodic ${this.measurePeriodic ? 'checked' : ''}> Periodic</label>
      <button type="button" class="sg-btn" data-act="pick-undo" ${have ? '' : 'disabled'} title="Undo last pick (Backspace)">Undo</button>
      <button type="button" class="sg-btn" data-act="pick-clear" ${have ? '' : 'disabled'} title="Clear picks (Esc)">Clear</button>
      <button type="button" class="sg-btn" data-act="measure" title="Leave measure mode">Done</button>`;
  }

  _pick(tile, index) {
    if (index < 0 || tile.dragged || !tile.item) return;
    const item = tile.item;
    index %= item.cif.atoms.length; // measurements always refer to the original cell
    if (this.picks.itemId !== item.id) this._clearPicks({ silent: true });
    this.picks.itemId = item.id;
    if (this.picks.atoms[this.picks.atoms.length - 1] === index) return;
    this.picks.atoms.push(index);
    if (this.activeId !== item.id) this._setActive(item.id);
    if (this.picks.atoms.length === MEASURE_TYPES[this.measureType].atoms) {
      try {
        const record = measure(item.cif, this.measureType, this.picks.atoms, this.measurePeriodic);
        const prefix = MEASURE_TYPES[this.measureType].prefix;
        this._addMeasurement(item, { ...record, name: `${prefix}${++this.measureCounts[prefix]}` });
        this._toast(`${record.atoms.map(i => atomTag(item.cif, i)).join('–')}: ${formatValue(record.type, record.value)}`);
      } catch (error) { this._toast(error.message, true); }
      this.picks.atoms = [];
      this._renderSide();
    }
    this._drawMeasureOverlays(item.id);
    this._renderMeasureBar();
  }

  _addMeasurement(item, record) {
    const entry = {
      id: nextId++, name: record.name, type: record.type, atoms: record.atoms, periodic: record.periodic,
      value: record.value, atomsText: record.atoms.map(index => atomTag(item.cif, index)).join('–'),
    };
    item.measurements = (item.measurements || []).filter(m => m.name !== entry.name);
    item.measurements.push(entry);
    return entry;
  }

  _undoPick() {
    if (!this.picks.atoms.length) return;
    this.picks.atoms.pop();
    this._drawMeasureOverlays(this.picks.itemId);
    this._renderMeasureBar();
  }

  _clearPicks({ silent = false } = {}) {
    const id = this.picks.itemId;
    this.picks = { itemId: null, atoms: [] };
    if (id !== null) this._drawMeasureOverlays(id);
    if (!silent) this._renderMeasureBar();
  }

  _drawMeasureOverlay(tile) {
    if (!tile.item) return;
    const picks = this.picks.itemId === tile.item.id ? this.picks.atoms : [];
    if (!(tile.item.measurements?.length) && !picks.length) { clearOverlay(tile.viewer); return; }
    drawOverlay(tile.viewer, tile.item.cif, tile.item.measurements || [], picks, { labels: this.measureLabels });
  }

  _drawMeasureOverlays(itemId) {
    this.tiles.forEach(tile => { if (itemId === undefined || tile.item?.id === itemId) this._drawMeasureOverlay(tile); });
    if (this.drawer === 'descriptors' && !this.picks.atoms.length) this._renderSummary();
  }

  /** Measure the same atom numbers in every other structure where they exist
   *  and are the same elements (e.g. relaxation steps, adsorbate series). */
  _measureInAll(item, entry) {
    let done = 0; const skipped = [];
    this.items.forEach(other => {
      if (other === item) return;
      const record = transferMeasurement(item.cif, other.cif, entry);
      if (record) { this._addMeasurement(other, { ...record, name: entry.name }); done++; } else skipped.push(other.label);
    });
    this._drawMeasureOverlays();
    this._toast(`${entry.name} measured in ${done} other structure${done === 1 ? '' : 's'}` +
      (skipped.length ? ` · skipped ${skipped.length} (atoms ${entry.atomsText} not present or different elements)` : ''), Boolean(skipped.length && !done));
  }

  _exportMeasurements() {
    const rows = this.items.map(item => ({ label: item.label, file: item.name, measurements: item.measurements || [] }));
    if (!rows.some(row => row.measurements.length)) return this._toast('No measurements yet — use ⟷ Measure first.', true);
    download(new Blob([measurementsCSV(rows)], { type: 'text/csv' }), 'structure_measurements.csv');
  }

  /** Re-apply effective settings to the viewer(s) showing these items. */
  _refreshItems(items) {
    const ids = new Set(items.map(item => item.id));
    this.tiles.forEach(tile => {
      if (!tile.item || !ids.has(tile.item.id)) return;
      const viewer = tile.viewer, eff = effectiveSettings(this.shared, tile.item.local);
      if ((eff.repeat || [1, 1, 1]).join('x') !== tile.repeatKey) { this._loadIntoTile(tile, tile.item); return; }
      clearCompare(viewer); // restore true atom colours before re-colouring
      viewer.colourOverrides = eff.colours;
      viewer.bondSettings = {
        visible: eff.bond.visible, scale: eff.bond.scale, rules: eff.bond.rules,
        skipMetalMetal: eff.bond.skipMetalMetal ?? looksIonic(viewer.bondAtoms), metalMetalUserSet: true,
      };
      viewer.periodicEdgeVisible = eff.edges;
      setUnitCellVisible(viewer, eff.box);
      if (viewer.vesta?.style !== eff.style) setAtomStyle(viewer, eff.style);
      refreshAtomColours(viewer); // also redraws bonds and edge atoms
      this._applyElementBonds(viewer, eff);
      this._applyCompare(tile);
    });
    items.forEach(item => { item.summaryKey = ''; });
    this._renderStrip();
    if (this.drawer) this._renderSummary();
  }

  _scopeItems() { return this.scope === 'all' ? this.items : (this.active ? [this.active] : []); }

  _updateTileLabels() {
    this.tiles.forEach(tile => {
      const index = this.items.indexOf(tile.item);
      tile.el.querySelector('.sg-tile-label').innerHTML = tile.item
        ? `<b>${index + 1}</b> ${escapeHTML(tile.item.label)}${hasLocalSettings(tile.item.local) ? ' <i title="Has its own settings">●</i>' : ''}` : '';
    });
  }

  _markActiveTile() {
    this.tiles.forEach(tile => tile.el.classList.toggle('active', tile.item?.id === this.activeId && this.layout === 'grid'));
  }

  _renderPager() {
    const pager = this.container.querySelector('[data-pager]');
    const pages = this._pageCount();
    pager.hidden = this.layout !== 'grid' || pages <= 1;
    if (pager.hidden) return;
    const start = this.page * this.gridSize + 1, end = Math.min(this.items.length, start + this.gridSize - 1);
    pager.innerHTML = `<button type="button" class="sg-btn" data-act="page-prev" ${this.page === 0 ? 'disabled' : ''}>‹ Prev</button>
      <span>Structures ${start}–${end} of ${this.items.length}</span>
      <button type="button" class="sg-btn" data-act="page-next" ${this.page >= pages - 1 ? 'disabled' : ''}>Next ›</button>`;
  }

  _setActive(id, { reveal = false } = {}) {
    if (!this.items.some(item => item.id === id)) return;
    if (id === this.activeId && !(reveal && this.layout === 'grid')) return;
    this.activeId = id;
    if (this.layout === 'single') this._renderStage();
    else if (reveal) {
      const page = Math.floor(this.items.findIndex(item => item.id === id) / this.gridSize);
      if (page !== this.page) { this.page = page; this._renderStage(); }
    }
    this._markActiveTile();
    this._renderStrip();
    this._renderSide();
  }

  _renderStrip() {
    const strip = this.container.querySelector('[data-strip]');
    strip.hidden = !this.items.length;
    strip.innerHTML = this.items.map((item, index) => `
      <div class="sg-chip${item.id === this.activeId ? ' active' : ''}">
        <button type="button" class="sg-chip-main" data-select="${item.id}" title="${escapeHTML(item.name)} — double-click to rename">
          <span class="sg-chip-num">${index + 1}</span>
          <span class="sg-chip-label">${escapeHTML(item.label)}</span>
          <span class="sg-chip-fmt">${FORMAT_LABELS[item.format] || item.format}</span>
          ${hasLocalSettings(item.local) ? '<span class="sg-chip-own" title="Has its own settings">●</span>' : ''}
        </button>
        <button type="button" class="sg-chip-x" data-remove="${item.id}" title="Remove ${escapeHTML(item.label)}" aria-label="Remove ${escapeHTML(item.label)}">×</button>
      </div>`).join('');
  }

  _eachViewer(fn) { this.tiles.forEach(tile => fn(tile.viewer)); }

  _viewAlong(index) {
    this._eachViewer(viewer => viewAlong(viewer, latticeAxes(viewer)[index]));
  }

  /** Keep all grid tiles at the same orientation and relative zoom as the one being moved. */
  _syncLoop() {
    this._syncFrame = requestAnimationFrame(() => this._syncLoop());
    if (this.layout !== 'grid' || !this.sync || !this.driver || this.tiles.length < 2) return;
    const source = this.driver.viewer, s = source.sphericalRot, home = source.vesta?.homeRadius || s.r;
    const key = [s.phi, s.theta, s.r, source.panOffset.x, source.panOffset.y, source.vesta?.parallel].join('|');
    if (key === this._syncKey) return;
    this._syncKey = key;
    const zoom = s.r / home;
    this.tiles.forEach(tile => {
      if (tile === this.driver) return;
      const viewer = tile.viewer, t = viewer.sphericalRot;
      if (source.vesta && viewer.vesta && viewer.vesta.parallel !== source.vesta.parallel) setParallel(viewer, source.vesta.parallel);
      const otherHome = viewer.vesta?.homeRadius || t.r;
      t.phi = s.phi; t.theta = s.theta; t.r = otherHome * zoom;
      const panScale = otherHome / home;
      viewer.panOffset = { x: source.panOffset.x * panScale, y: source.panOffset.y * panScale };
      viewer._updateCamera();
    });
  }

  _showSelection(tile, indices) {
    const info = tile.el.querySelector('.sg-tile-info'), atoms = (tile.display || tile.item?.cif)?.atoms || [];
    const picked = indices.map(index => atoms[index]).filter(Boolean), n0 = tile.item?.cif.atoms.length || 1;
    if (!picked.length) { info.hidden = true; return; }
    const names = picked.map((atom, n) => `${escapeHTML(atom.sym)}${(indices[n] % n0) + 1}`).join(' · ');
    let value;
    if (picked.length === 1) value = `x ${fmt(picked[0].x)} · y ${fmt(picked[0].y)} · z ${fmt(picked[0].z)} Å`;
    else if (picked.length === 2) value = `distance ${fmt(norm(sub(picked[1], picked[0])), 4)} Å`;
    else if (picked.length === 3) value = `angle ${fmt(angleDeg(sub(picked[0], picked[1]), sub(picked[2], picked[1])), 2)}°`;
    else if (picked.length === 4) {
      const b1 = sub(picked[1], picked[0]), b2 = sub(picked[2], picked[1]), b3 = sub(picked[3], picked[2]);
      const n1 = cross(b1, b2), n2 = cross(b2, b3), m = cross(n1, b2.map(v => v / norm(b2)));
      value = `dihedral ${fmt(Math.atan2(dot(m, n2), dot(n1, n2)) * 180 / Math.PI, 2)}°`;
    } else value = `${picked.length} atoms selected`;
    info.innerHTML = `<b>${names}</b><span>${value}</span><small>Shift-click to add atoms · direct Cartesian distance</small>`;
    info.hidden = false;
  }

  // ── Side panel (display settings with scope) ─────────────────────────────

  _elementsInScope() {
    const items = this.scope === 'all' ? this.items : (this.active ? [this.active] : []);
    return [...new Set(items.flatMap(item => item.cif.atoms.map(atom => atom.sym)))];
  }

  _contextSettings() {
    return this.scope === 'this' && this.active ? effectiveSettings(this.shared, this.active.local)
      : { ...effectiveSettings(this.shared), bond: { ...this.shared.bond, rules: this.shared.bond.rules.map(rule => ({ ...rule, scope: 'all' })) } };
  }

  _renderSide() {
    const side = this.container.querySelector('aside[data-side]'); if (!side) return;
    if (this.scope === 'this' && !this.active) this.scope = 'all';
    const active = this.active, ctx = this._contextSettings(), elements = this._elementsInScope();
    const thisMode = this.scope === 'this';
    const options = elements.map(el => `<option value="${el}">${el}</option>`).join('');
    const colourOf = el => thisMode ? (active.local.colours[el] || atomColour(el)) : atomColour(el);
    const ownColour = el => thisMode ? Boolean(active.local.colours[el]) : isCustomColour(el);
    const templates = Object.keys(listTemplates());
    const mm = ctx.bond.skipMetalMetal === null ? 'auto' : ctx.bond.skipMetalMetal ? 'on' : 'off';
    side.innerHTML = `
      <div class="sg-scope">
        <div class="sg-scope-label">Apply changes to</div>
        <div class="sg-seg sg-seg-wide" role="radiogroup" aria-label="Scope">
          <button type="button" role="radio" data-scope="all" aria-checked="${!thisMode}">All structures</button>
          <button type="button" role="radio" data-scope="this" aria-checked="${thisMode}" ${active ? '' : 'disabled'}>This structure only</button>
        </div>
        <p class="sg-scope-note">${thisMode
          ? `Editing <b>${escapeHTML(active.label)}</b> only.${hasLocalSettings(active.local) ? ' It has its own settings. <button type="button" class="sg-link" data-act="reset-local">Reset to shared</button>' : ''}`
          : this.items.length ? `Changes reach all ${this.items.length} structures and replace any “this structure only” setting for the same option.`
          : 'No structures yet. Settings you choose here are applied to every structure you add.'}</p>
      </div>

      ${this._measureSectionHTML()}
      <section class="sg-sec" data-fold="display"><h3>Display</h3>
        <div class="sg-style-grid">${Object.entries(ATOM_STYLES).map(([key, { label }]) =>
          `<button type="button" data-style="${key}" aria-pressed="${ctx.style === key}">${label}</button>`).join('')}</div>
        ${this._backgroundHTML()}
        <label class="sg-check"><input type="checkbox" data-box ${ctx.box ? 'checked' : ''}> Show unit-cell box</label>
        <label class="sg-check"><input type="checkbox" data-edges ${ctx.edges ? 'checked' : ''}> Show periodic edge atoms</label>
      </section>

      <section class="sg-sec" data-fold="supercell"><h3>Supercell &amp; elements</h3>
        <div class="sg-sub">Supercell view <small>(display only — files, measurements and descriptors use the original cell)</small></div>
        <div class="sg-repeat">${['a', 'b', 'c'].map((axis, k) => `<label>${axis}<input type="number" min="1" max="6" step="1" value="${(ctx.repeat || [1, 1, 1])[k]}" data-repeat="${k}" aria-label="Repeat along ${axis}"></label>`).join('<span>×</span>')}
          <button type="button" class="sg-btn" data-repeat-preset="2,2,1">2×2×1</button><button type="button" class="sg-btn" data-repeat-preset="3,3,1">3×3×1</button><button type="button" class="sg-btn" data-repeat-preset="1,1,1">Reset</button></div>
        <div class="sg-sub">Show / fade / hide elements <small>(click to cycle)</small></div>
        <div class="sg-elements">${elements.length ? elements.map(el => {
          const mode = ctx.elements?.[el] || 'show';
          return `<button type="button" class="sg-el ${mode}" data-el-mode="${el}" title="${el}: ${mode} — click for ${mode === 'show' ? 'fade' : mode === 'fade' ? 'hide' : 'show'}"><i style="background:${colourOf(el)}"></i>${el}<small>${mode === 'show' ? '' : mode}</small></button>`;
        }).join('') : '<p class="sg-muted">Load structures first.</p>'}</div>
      </section>

      <section class="sg-sec" data-fold="bonds"><h3>Bonds</h3>
        <label class="sg-check"><input type="checkbox" data-bond-visible ${ctx.bond.visible ? 'checked' : ''}> Show bonds</label>
        <label class="sg-field">Automatic threshold <b data-scale-out>${Math.round(ctx.bond.scale * 100)}%</b>
          <input type="range" min="60" max="200" value="${Math.round(ctx.bond.scale * 100)}" data-bond-scale></label>
        <label class="sg-field sg-inline">Skip metal–metal bonds
          <select data-bond-mm><option value="auto" ${mm === 'auto' ? 'selected' : ''}>Auto</option><option value="on" ${mm === 'on' ? 'selected' : ''}>On</option><option value="off" ${mm === 'off' ? 'selected' : ''}>Off</option></select></label>
        <div class="sg-sub">Pair cutoffs (Å)</div>
        <div class="sg-rules">${ctx.bond.rules.length ? ctx.bond.rules.map(rule => `
          <div class="sg-rule"><b>${escapeHTML(rule.a)}–${escapeHTML(rule.b)}</b><span>${rule.min.toFixed(2)} – ${rule.max.toFixed(2)} Å</span>
            <em class="sg-tag ${rule.scope}">${rule.scope === 'all' ? 'all' : 'this only'}</em>
            <button type="button" class="sg-x" data-rule-remove="${escapeHTML(rule.a)}|${escapeHTML(rule.b)}|${rule.scope}" aria-label="Remove ${escapeHTML(rule.a)}–${escapeHTML(rule.b)} cutoff">×</button></div>`).join('')
          : '<p class="sg-muted">No pair cutoffs — the automatic covalent-radius threshold is used.</p>'}</div>
        <div class="sg-rule-form">
          <select data-rule-a aria-label="First element">${options}</select>
          <select data-rule-b aria-label="Second element">${options}</select>
          <input type="number" data-rule-min value="0.10" min="0" step="0.05" aria-label="Minimum distance (Å)" title="Minimum Å">
          <input type="number" data-rule-max value="2.00" min="0.1" step="0.05" aria-label="Maximum distance (Å)" title="Maximum Å">
          <button type="button" class="sg-btn" data-act="rule-add" ${elements.length ? '' : 'disabled'}>Set</button>
        </div>
      </section>

      <section class="sg-sec" data-fold="colours"><h3>Atom colours</h3>
        <div class="sg-colours">${elements.length ? elements.map(el => `
          <label class="sg-colour${ownColour(el) ? ' custom' : ''}">
            <input type="color" value="${colourOf(el)}" data-colour="${el}" aria-label="Colour for ${el}">
            <b>${el}</b><code>${colourOf(el)}</code>
            <button type="button" class="sg-x" data-colour-reset="${el}" title="Reset ${el}" aria-label="Reset ${el} colour">↺</button>
          </label>`).join('') : '<p class="sg-muted">Load structures to edit colours.</p>'}</div>
        <div class="sg-sub">Colour templates</div>
        <div class="sg-row"><select data-tpl-select aria-label="Saved colour templates" ${templates.length ? '' : 'disabled'}>${templates.length
          ? templates.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('') : '<option>No saved templates</option>'}</select>
          <button type="button" class="sg-btn" data-act="tpl-apply" ${templates.length ? '' : 'disabled'}>Apply</button></div>
        <div class="sg-row"><input type="text" data-tpl-name maxlength="60" placeholder="Template name" aria-label="Template name">
          <button type="button" class="sg-btn" data-act="tpl-save">Save</button></div>
        <div class="sg-row"><button type="button" class="sg-btn" data-act="tpl-export">Export file</button>
          <button type="button" class="sg-btn" data-act="tpl-import">Import file</button>
          <input type="file" data-tpl-file accept=".json,application/json" hidden></div>
      </section>
      <section class="sg-sec" data-fold="send"><h3>Open in another tool</h3>
        <p class="sg-muted">${active ? `Sends <b>${escapeHTML(active.label)}</b> (original cell, as CIF) to:` : 'Select a structure first.'}</p>
        <div class="sg-row sg-send">
          <button type="button" class="sg-btn" data-send="structure-builder" ${active ? '' : 'disabled'} title="Open this structure as a new window of the Surface & Molecule Builder">Surface &amp; Molecule Builder →</button>
          <button type="button" class="sg-btn" data-send="cif-editor" ${active ? '' : 'disabled'}>Structure-to-QE Studio →</button>
          <button type="button" class="sg-btn" data-send="vis-multi-cif-generator" ${active ? '' : 'disabled'}>Crystal Variant Generator →</button>
          <button type="button" class="sg-btn" data-send="image-studio" ${active ? '' : 'disabled'}>Structure Image Studio →</button>
          <button type="button" class="sg-btn" data-sendall="image-studio" ${this.items.length > 1 ? '' : 'disabled'} title="Open every structure of the gallery in the Image Studio">All ${this.items.length || ''} to Image Studio →</button>
          <button type="button" class="sg-btn" data-send="xrd-simulator" ${active ? '' : 'disabled'}>Powder XRD Simulator →</button>
        </div>
      </section>`;    // Short panel: only Display (and Measurements) start open; the rest fold away and remember their state
    side.querySelectorAll('[data-fold]').forEach(sec => foldSection(sec, { key: `sg-${sec.dataset.fold}`, open: ['display', 'measure'].includes(sec.dataset.fold) }));
  }

  _measureSectionHTML() {
    const active = this.active, list = active?.measurements || [];
    if (!this.measureOn && !list.length) return '';
    const total = this.items.reduce((sum, item) => sum + (item.measurements?.length || 0), 0);
    return `<section class="sg-sec sg-measure-sec" data-fold="measure"><h3>Measurements${active ? ` <small>· ${escapeHTML(active.label)}</small>` : ''}</h3>
      ${list.length ? `<div class="sg-meas-list">${list.map(m => `
        <div class="sg-meas">
          <input type="text" value="${escapeHTML(m.name)}" data-meas-name="${m.id}" maxlength="24" aria-label="Measurement name">
          <span class="sg-meas-atoms" title="${m.periodic ? 'Nearest periodic image' : 'Direct (non-periodic)'}">${escapeHTML(m.atomsText)}</span>
          <b>${formatValue(m.type, m.value)}</b>
          <button type="button" class="sg-x sg-meas-all" data-meas-all="${m.id}" title="Measure the same atom numbers in all structures">⇉</button>
          <button type="button" class="sg-x" data-meas-del="${m.id}" aria-label="Delete ${escapeHTML(m.name)}">×</button>
        </div>`).join('')}</div>`
        : '<p class="sg-muted">Click atoms in the viewer to measure. Results appear here and in 3D.</p>'}
      <label class="sg-check"><input type="checkbox" data-meas-labels ${this.measureLabels ? 'checked' : ''}> Show value labels in 3D</label>
      <div class="sg-row">
        <button type="button" class="sg-btn" data-act="meas-export" ${total ? '' : 'disabled'}>Export CSV (${total})</button>
        <button type="button" class="sg-btn" data-act="meas-clear" ${list.length ? '' : 'disabled'}>Clear these</button>
      </div>
      <p class="sg-muted">⇉ repeats a measurement in every structure with the same atom numbering (same elements).</p>
    </section>`;
  }

  _backdropState() {
    const viewer = this.tiles[0]?.viewer;
    let mode = viewer?.vesta?.backdrop, colour = viewer?.vesta?.backdropColour;
    try { mode ||= localStorage.getItem('pk-viewer-backdrop'); colour ||= localStorage.getItem('pk-viewer-backdrop-colour'); } catch { /* optional */ }
    return { mode: mode || 'theme', colour: colour || '#ffffff' };
  }

  _backgroundHTML() {
    const { mode, colour } = this._backdropState();
    const options = [['theme', 'Theme', ''], ['white', 'White', '#ffffff'], ['black', 'Black', '#000000'], ['studio', 'Gradient', '']];
    return `<div class="sg-sub">Background <small>(all structures)</small></div>
      <div class="sg-bg-row" role="radiogroup" aria-label="Background">
        ${options.map(([key, label, swatch]) => `<button type="button" role="radio" data-bg="${key}" aria-checked="${mode === key}" title="${label}">
          <i class="sg-bg-swatch sg-bg-${key}" ${swatch ? `style="background:${swatch}"` : ''}></i><span>${label}</span></button>`).join('')}
        <label class="sg-bg-custom${mode === 'custom' ? ' on' : ''}" title="Choose any colour">
          <input type="color" data-bg-colour value="${colour}" aria-label="Custom background colour"><span>Custom</span></label>
      </div>`;
  }

  _applyBackdrop(mode, colour) {
    this.tiles.forEach(tile => setBackdrop(tile.viewer, mode, colour));
    if (!this.tiles.length) { try { localStorage.setItem('pk-viewer-backdrop', mode); if (colour) localStorage.setItem('pk-viewer-backdrop-colour', colour); } catch { /* optional */ } }
    const row = this.container.querySelector('.sg-bg-row'); if (!row) return;
    row.querySelectorAll('[data-bg]').forEach(button => button.setAttribute('aria-checked', String(button.dataset.bg === mode)));
    row.querySelector('.sg-bg-custom').classList.toggle('on', mode === 'custom');
  }

  _bindSide() {
    const side = this.container.querySelector('aside[data-side]');
    side.addEventListener('click', event => {
      const button = event.target.closest('[data-bg]'); if (button) this._applyBackdrop(button.dataset.bg);
    });
    // Live while dragging in the colour picker.
    side.addEventListener('input', event => { if (event.target.matches('[data-bg-colour]')) this._applyBackdrop('custom', event.target.value); });
    side.addEventListener('click', event => {
      const button = event.target.closest('button'); if (!button) return;
      const active = this.active; if (!active) return;
      const find = id => active.measurements?.find(m => m.id === Number(id));
      if (button.dataset.measAll) { const entry = find(button.dataset.measAll); if (entry) this._measureInAll(active, entry); }
      else if (button.dataset.measDel) {
        active.measurements = active.measurements.filter(m => m.id !== Number(button.dataset.measDel));
        this._drawMeasureOverlays(active.id); this._renderSide();
      } else if (button.dataset.act === 'meas-export') this._exportMeasurements();
      else if (button.dataset.act === 'meas-clear') { active.measurements = []; this._drawMeasureOverlays(active.id); this._renderSide(); }
    });
    side.addEventListener('change', event => {
      if (event.target.matches('[data-meas-labels]')) { this.measureLabels = event.target.checked; this._drawMeasureOverlays(); return; }
      const id = Number(event.target.dataset.measName); if (!id || !this.active) return;
      const entry = this.active.measurements.find(m => m.id === id);
      const name = event.target.value.trim().replace(/\s+/g, '_');
      if (entry && name) { entry.name = name; this._drawMeasureOverlays(this.active.id); }
    });
    side.addEventListener('keydown', event => event.stopPropagation());
    side.addEventListener('click', event => {
      const button = event.target.closest('button'); if (!button) return;
      const active = this.active, items = this.items;
      try {
        if (button.dataset.scope) { this.scope = button.dataset.scope; this._renderSide(); return; }
        if (button.dataset.act === 'reset-local' && active) {
          active.local = createLocal(); this._refreshItems([active]); this._updateTileLabels(); this._renderSide(); return;
        }
        if (button.dataset.send) { this._sendTo(button.dataset.send); return; }
        if (button.dataset.sendall) { this._sendAllToStudio(); return; }
        if (button.dataset.elMode) {
          const el = button.dataset.elMode, current = this._contextSettings().elements?.[el] || 'show';
          const next = { show: 'fade', fade: 'hide', hide: 'show' }[current];
          setElementMode(this.shared, items, active, this.scope, el, next);
          this._changed();
        } else if (button.dataset.repeatPreset) {
          this._setRepeat(button.dataset.repeatPreset.split(',').map(Number));
        } else if (button.dataset.style) {
          setSetting(this.shared, items, active, this.scope, 'style', button.dataset.style);
          this._changed();
        } else if (button.dataset.act === 'rule-add') {
          const get = sel => side.querySelector(sel).value;
          setPairRule(this.shared, items, active, this.scope, { a: get('[data-rule-a]'), b: get('[data-rule-b]'), min: get('[data-rule-min]'), max: get('[data-rule-max]') });
          this._changed();
        } else if (button.dataset.ruleRemove) {
          const [a, b, scope] = button.dataset.ruleRemove.split('|');
          removePairRule(this.shared, active, scope, a, b);
          this._changed(scope === 'all' ? items : [active]);
        } else if (button.dataset.colourReset) {
          const el = button.dataset.colourReset;
          if (this.scope === 'all') { clearLocalColours(items, [el]); resetAtomColour(el); }
          else setLocalColour(active, el, null);
          this._changed();
        } else if (button.dataset.act === 'tpl-apply') {
          const template = listTemplates()[side.querySelector('[data-tpl-select]').value];
          if (template) { this._applyColourTemplate(template); this._toast(`Applied “${template.name}”`); }
        } else if (button.dataset.act === 'tpl-save') {
          const name = side.querySelector('[data-tpl-name]').value.trim();
          if (!name) throw new Error('Give the template a name first.');
          if (this.scope === 'all') saveTemplate(name, this._elementsInScope());
          else storeTemplate({ format: TEMPLATE_FORMAT, name, colours: this._effectiveColours(active) });
          this._toast(`Saved colour template “${name}”`); this._renderSide();
        } else if (button.dataset.act === 'tpl-export') {
          const name = side.querySelector('[data-tpl-name]').value.trim() || (this.scope === 'all' ? 'Gallery colours' : `${active.label} colours`);
          downloadTemplate(this.scope === 'all' ? buildTemplate(name, this._elementsInScope())
            : { format: TEMPLATE_FORMAT, version: 1, name, colours: this._effectiveColours(active) });
        } else if (button.dataset.act === 'tpl-import') side.querySelector('[data-tpl-file]').click();
      } catch (error) { this._toast(error.message, true); }
    });

    let frame = 0;
    side.addEventListener('input', event => {
      const target = event.target;
      if (target.matches('[data-bond-scale]')) {
        side.querySelector('[data-scale-out]').textContent = `${target.value}%`;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          setBondSetting(this.shared, this.items, this.active, this.scope, 'scale', Number(target.value) / 100);
          this._changed(undefined, { keepSide: true });
        });
      } else if (target.dataset.colour) {
        // Live preview while dragging; committed on "change".
        const el = target.dataset.colour;
        target.closest('.sg-colour').querySelector('code').textContent = target.value;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => this._setColour(el, target.value, true));
      }
    });
    side.addEventListener('change', event => {
      const target = event.target, active = this.active;
      try {
        if (target.dataset.colour) this._setColour(target.dataset.colour, target.value, false);
        else if (target.matches('[data-box]')) { setSetting(this.shared, this.items, active, this.scope, 'box', target.checked); this._changed(); }
        else if (target.matches('[data-edges]')) { setSetting(this.shared, this.items, active, this.scope, 'edges', target.checked); this._changed(); }
        else if (target.matches('[data-repeat]')) {
          const repeat = [...side.querySelectorAll('[data-repeat]')].map(input => Math.max(1, Math.min(6, Math.round(Number(input.value) || 1))));
          this._setRepeat(repeat);
        }
        else if (target.matches('[data-bond-visible]')) { setBondSetting(this.shared, this.items, active, this.scope, 'visible', target.checked); this._changed(); }
        else if (target.matches('[data-bond-mm]')) {
          setBondSetting(this.shared, this.items, active, this.scope, 'skipMetalMetal', { auto: null, on: true, off: false }[target.value]);
          this._changed();
        } else if (target.matches('[data-tpl-file]')) {
          const file = target.files?.[0]; target.value = '';
          if (!file) return;
          file.text().then(text => {
            const parsed = storeTemplate(text);
            this._applyColourTemplate(parsed);
            this._toast(`Imported and applied “${parsed.name}”${parsed.skipped.length ? ` (skipped ${parsed.skipped.join(', ')})` : ''}`);
          }).catch(error => this._toast(error.message, true));
        }
      } catch (error) { this._toast(error.message, true); }
    });
  }

  // ── Session save / open ───────────────────────────────────────────────────

  _saveSession() {
    if (!this.items.length) return this._toast('Load structures first.', true);
    const { mode, colour } = this._backdropState();
    const session = buildSession({
      items: this.items, shared: this.shared, colours: customColours(), descriptors: this.descriptors,
      view: { layout: this.layout, gridSize: this.gridSize, sync: this.sync, backdrop: { mode, colour },
        labelsInExport: this.labelsInExport, measureLabels: this.measureLabels, measureInExport: this.measureInExport },
      compare: { ...this.compare }, measureCounts: this.measureCounts, activeId: this.activeId,
    });
    const name = `structure_gallery_${new Date().toISOString().slice(0, 10)}${SESSION_EXTENSION}`;
    download(new Blob([JSON.stringify(session)], { type: 'application/json' }), name);
    this._toast(`Session saved: ${this.items.length} structures with all settings`);
  }

  _openSession(text, fileName = 'session') {
    let data;
    try { data = parseSession(text); } catch (error) { this._toast(error.message, true); return; }
    if (this.items.length && !window.confirm(`Open “${fileName}”? This replaces the ${this.items.length} structures currently in the gallery.`)) return;
    if (this.measureOn) this._setMeasure(false);
    this.items = data.structures.map(entry => ({
      id: nextId++, name: entry.name || 'structure', label: entry.label || entry.name || 'structure', format: entry.format || 'cif',
      cif: entry.cif, local: { ...createLocal(), ...(entry.local || {}) }, summary: null, summaryKey: '',
      measurements: (entry.measurements || []).map(m => ({ ...m, id: nextId++ })),
    }));
    this.shared = { ...createShared(), ...(data.shared || {}), bond: { ...createShared().bond, ...(data.shared?.bond || {}) } };
    this.descriptors = Array.isArray(data.descriptors) ? data.descriptors : [];
    this._saveDescriptors();
    if (data.colours && Object.keys(data.colours).length) { try { applyTemplate({ colours: data.colours }); } catch { resetAllColours(); } }
    else resetAllColours();
    const view = data.view || {};
    this.layout = view.layout === 'grid' ? 'grid' : 'single';
    this.gridSize = [4, 6, 9].includes(view.gridSize) ? view.gridSize : 4;
    this.sync = view.sync !== false;
    this.labelsInExport = view.labelsInExport !== false;
    this.measureLabels = view.measureLabels !== false;
    this.measureInExport = view.measureInExport !== false;
    this.activeId = this.items[Math.min(this.items.length - 1, view.activeIndex || 0)].id;
    this.measureCounts = { d: 0, a: 0, t: 0, ...(data.measureCounts || {}) };
    const cmp = data.compare || {};
    this.compare = { on: false, cutoff: 0.1, exaggerate: 5, fade: true, arrows: true, ...cmp, refId: this.items[Math.min(this.items.length - 1, cmp.refIndex || 0)].id };
    const wasComparing = Boolean(cmp.on) && this.items.length > 1;
    this.compare.on = false;
    this.page = 0; this.scope = 'all';
    this._disposeTiles();
    this.container.querySelector('[data-sync]').checked = this.sync;
    this.container.querySelector('[data-export-labels]').checked = this.labelsInExport;
    this.container.querySelector('[data-export-measure]').checked = this.measureInExport;
    this._renderAll();
    if (view.backdrop?.mode) this._applyBackdrop(view.backdrop.mode, view.backdrop.colour);
    if (wasComparing) this._setCompare(true);
    this._renderSide();
    this._itemStore = new Map(this.items.map(item => [item.id, item]));
    this.undo.reset();
    this._toast(`Opened session: ${this.items.length} structures${this.descriptors.length ? `, ${this.descriptors.length} descriptors` : ''}`);
  }

  // ── Send to another tool ─────────────────────────────────────────────────

  _sendTo(target) {
    const item = this.active; if (!item || !this.navigate) return;
    if (target !== 'image-studio') {
      // The gallery shows one element per site, so a disordered structure must not be handed on as if it were complete
      try { requireOrdered(item.cif); }
      catch (error) { showMessage(target === 'xrd-simulator' ? `${item.cif.orderingProblem || 'This is not an ordered structure.'} Open the original CIF in the Powder XRD Simulator, which reads every partial site.` : error.message); return; }
    }
    const cif = { ...item.cif, atoms: item.cif.atoms.map(atom => ({ ...atom })) };
    const text = exportCIF({ cifData: cif }).replace('# CIF generated by Padarthkhoj Tools', `# Sent from Structure Gallery: ${item.label} (${item.name})`);
    sendStructure(this.appState, target, { text, name: `${slug(item.label)}.cif` });
    this.navigate(target);
  }

  /** Every gallery structure → Image Studio (in gallery order, with their labels). */
  _sendAllToStudio() {
    if (!this.items.length || !this.navigate) return;
    this.appState.pendingStudioMany = this.items.map(item => ({ source: item.cif, name: item.label }));
    this.navigate('image-studio');
  }

  _setRepeat(repeat) {
    const scopeItems = this._scopeItems();
    const biggest = Math.max(0, ...scopeItems.map(item => item.cif.atoms.length));
    const copies = repeat[0] * repeat[1] * repeat[2];
    if (biggest * copies > 6000) throw new Error(`That would draw ${biggest * copies} atoms — keep it under 6000 (try a smaller repeat).`);
    setSetting(this.shared, this.items, this.active, this.scope, 'repeat', repeat);
    this._changed();
  }

  _effectiveColours(item) {
    const colours = {};
    new Set(item.cif.atoms.map(atom => atom.sym)).forEach(el => { colours[el] = item.local.colours[el] || atomColour(el); });
    return colours;
  }

  _setColour(el, hex, preview) {
    if (this.scope === 'all') {
      clearLocalColours(this.items, [el]);
      setAtomColour(el, hex, { silent: preview }); // non-silent: persists and notifies every viewer in the app
      this._refreshItems(this.items);
    } else {
      setLocalColour(this.active, el, hex);
      this._refreshItems([this.active]);
    }
    if (!preview) { this._updateTileLabels(); this._renderSide(); }
  }

  _applyColourTemplate(template) {
    const { colours } = parseTemplate(template);
    if (this.scope === 'all') {
      clearLocalColours(this.items, Object.keys(colours));
      applyTemplate(template);
      this._refreshItems(this.items);
    } else if (this.active) {
      this.active.local.colours = { ...colours };
      this._refreshItems([this.active]);
    }
    this._updateTileLabels(); this._renderSide();
  }

  _changed(items, { keepSide = false } = {}) {
    this._refreshItems(items || this._scopeItems());
    this._updateTileLabels();
    if (!keepSide) this._renderSide();
  }

  // ── Summary table ────────────────────────────────────────────────────────

  _summary(item) {
    const eff = effectiveSettings(this.shared, item.local);
    const key = JSON.stringify(eff.bond);
    if (item.summaryKey !== key) { item.summary = summariseStructure(item.cif, eff.bond); item.summaryKey = key; }
    return item.summary;
  }

  _renderSummary() {
    const panel = this.container.querySelector('[data-summary]');
    this._renderToolbar();
    panel.hidden = !this.drawer;
    panel.classList.toggle('sg-drawer-descriptors', this.drawer === 'descriptors');
    if (!this.drawer) return;
    if (this.drawer === 'descriptors') { this._renderDescriptors(panel); return; }
    if (!this.items.length) { panel.innerHTML = '<p class="sg-muted">Load structures to see their summary.</p>'; return; }
    const rows = this.items.map((item, index) => {
      const s = this._summary(item), bonds = Object.entries(s.bonds).sort((p, q) => q[1].count - p[1].count);
      return `<tr class="${item.id === this.activeId ? 'active' : ''}">
        <td>${index + 1}</td>
        <td><input type="text" value="${escapeHTML(item.label)}" data-label-for="${item.id}" aria-label="Label for structure ${index + 1}"></td>
        <td class="sg-file" title="${escapeHTML(item.name)}">${escapeHTML(item.name)}</td>
        <td>${FORMAT_LABELS[item.format] || ''}</td>
        <td><b>${escapeHTML(s.formula)}</b></td><td>${s.atoms}</td>
        <td>${fmt(s.cell.a)}</td><td>${fmt(s.cell.b)}</td><td>${fmt(s.cell.c)}</td>
        <td>${fmt(s.cell.alpha, 2)}</td><td>${fmt(s.cell.beta, 2)}</td><td>${fmt(s.cell.gamma, 2)}</td>
        <td>${fmt(s.volume, 2)}</td><td>${fmt(s.density, 3)}</td>
        <td class="sg-bonds">${bonds.length ? bonds.map(([pair, b]) => `<span title="${pair}: ${b.count} bonds, ${b.min.toFixed(3)}–${b.max.toFixed(3)} Å (mean ${b.mean.toFixed(3)})">${pair} <b>${b.count}</b></span>`).join('') : '—'}</td>
      </tr>`;
    }).join('');
    panel.innerHTML = `
      <div class="sg-summary-head"><h3>Summary · ${this.items.length} structures</h3>
        <span class="sg-muted">Bond counts use each structure’s current bond settings.</span>
        <button type="button" class="sg-btn" data-act="export-csv">Export CSV</button></div>
      <div class="sg-table-wrap"><table class="sg-table">
        <thead><tr><th>#</th><th>Label</th><th>File</th><th>Format</th><th>Formula</th><th>Atoms</th>
          <th>a (Å)</th><th>b (Å)</th><th>c (Å)</th><th>α (°)</th><th>β (°)</th><th>γ (°)</th><th>V (Å³)</th><th>ρ (g/cm³)</th><th>Bonds</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`;
  }

  // ── Descriptors ──────────────────────────────────────────────────────────

  _saveDescriptors() {
    try { localStorage.setItem('pk-gallery-descriptors', JSON.stringify(this.descriptors)); } catch { /* optional */ }
    this.items.forEach(item => { item.dKey = ''; });
  }

  _allElements() { return [...new Set(this.items.flatMap(item => item.cif.atoms.map(atom => atom.sym)))]; }
  _allMeasurementNames() { return [...new Set(this.items.flatMap(item => (item.measurements || []).map(m => m.name)))]; }

  _descriptorResults(item) {
    const eff = effectiveSettings(this.shared, item.local);
    const key = JSON.stringify([this.descriptors, eff.bond, (item.measurements || []).map(m => [m.name, m.value]), this.items.map(entry => entry.id)]);
    if (item.dKey !== key) {
      item.dResults = evaluateDescriptors(this.descriptors, { cif: item.cif, bond: eff.bond, structures: this.items, measurements: item.measurements || [] });
      item.dKey = key;
    }
    return item.dResults;
  }

  _fieldHTML(field) {
    const id = `data-d-field="${field.key}"`;
    if (field.type === 'element') {
      const elements = this._allElements();
      return `<select ${id}>${field.any ? '<option value="*">any element</option>' : ''}${elements.map(el => `<option value="${el}">${el}</option>`).join('')}</select>`;
    }
    if (field.type === 'select') return `<select ${id}>${field.options.map(([value, label]) => `<option value="${value}">${escapeHTML(label)}</option>`).join('')}</select>`;
    if (field.type === 'structure') return `<select ${id}>${this.items.map((item, index) => `<option value="${item.id}">${index + 1}. ${escapeHTML(item.label)}</option>`).join('')}</select>`;
    if (field.type === 'measurement') {
      const names = this._allMeasurementNames();
      return names.length ? `<select ${id}>${names.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('')}</select>`
        : `<select ${id} disabled><option>No measurements yet — use ⟷ Measure</option></select>`;
    }
    if (field.type === 'text') return `<input type="text" ${id} placeholder="${escapeHTML(field.placeholder || '')}" spellcheck="false">`;
    return `<input type="number" ${id} value="${field.value ?? ''}" min="${field.min ?? ''}" step="${field.step ?? 'any'}">`;
  }

  _renderDescriptors(panel) {
    const kind = DESCRIPTOR_KINDS[this.dKind] || DESCRIPTOR_KINDS.bond;
    const groups = {};
    Object.entries(DESCRIPTOR_KINDS).forEach(([key, k]) => { (groups[k.group] ||= []).push([key, k.label]); });
    const templates = Object.keys(listDescriptorTemplates());
    const structureName = id => this.items.find(item => String(item.id) === String(id))?.label ?? `#${id}`;
    const defs = this.descriptors;
    const rows = this.items.map((item, index) => {
      const results = this._descriptorResults(item);
      return `<tr class="${item.id === this.activeId ? 'active' : ''}"><td>${index + 1}</td><td class="sg-file" title="${escapeHTML(item.name)}">${escapeHTML(item.label)}</td>${defs.map(def => {
        const r = results[def.name];
        return r && Number.isFinite(r.value) ? `<td class="num">${Number(r.value.toPrecision(6))}</td>` : `<td class="na" title="${escapeHTML(r?.error || '')}">—</td>`;
      }).join('')}</tr>`;
    }).join('');
    panel.innerHTML = `
      <div class="sg-summary-head"><h3>Descriptors · ${defs.length} defined · ${this.items.length} structures</h3>
        <span class="sg-muted">Hover a “—” to see why a value is missing.</span>
        <button type="button" class="sg-btn" data-act="d-export" ${defs.length && this.items.length ? '' : 'disabled'}>Export CSV</button></div>
      <div class="sg-dgrid">
        <div class="sg-dbuild">
          <label class="sg-field">Descriptor type
            <select data-d-kind>${Object.entries(groups).map(([group, entries]) => `<optgroup label="${escapeHTML(group)}">${entries.map(([key, label]) =>
              `<option value="${key}" ${key === this.dKind ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}</optgroup>`).join('')}</select></label>
          <p class="sg-muted">${escapeHTML(kind.help)}</p>
          <div class="sg-dfields">${kind.fields.map(field => `<label class="sg-field">${escapeHTML(field.label)}${this._fieldHTML(field)}</label>`).join('')}
            <label class="sg-field">Column name <input type="text" data-d-name placeholder="automatic" maxlength="40" spellcheck="false"></label></div>
          ${this.dKind === 'formula' && defs.length ? `<p class="sg-muted">Names you can use: ${defs.map(def => `<code>${escapeHTML(def.name)}</code>`).join(' ')}</p>` : ''}
          <button type="button" class="sg-btn sg-primary" data-act="d-add" ${this.items.length ? '' : 'disabled'}>＋ Add descriptor</button>
          <div class="sg-row sg-quick">
            <button type="button" class="sg-btn" data-act="d-starter" title="a, b, c, volume, density, vacuum">Starter set</button>
            <button type="button" class="sg-btn" data-act="d-measures" ${this._allMeasurementNames().length ? '' : 'disabled'} title="Add every ⟷ measurement as a column">All measurements</button>
          </div>
          <div class="sg-sub">Your descriptors</div>
          <div class="sg-dlist">${defs.length ? defs.map((def, index) => `
            <div class="sg-dchip" title="${escapeHTML(describeDefinition(def, structureName))}">
              <b>${escapeHTML(def.name)}</b><span>${escapeHTML(describeDefinition(def, structureName))}</span>
              <button type="button" class="sg-x" data-d-up="${index}" ${index ? '' : 'disabled'} aria-label="Move ${escapeHTML(def.name)} up">↑</button>
              <button type="button" class="sg-x" data-d-del="${index}" aria-label="Remove ${escapeHTML(def.name)}">×</button>
            </div>`).join('') : '<p class="sg-muted">None yet. Pick a type above and press Add, or try the starter set.</p>'}</div>
          ${defs.length ? '<button type="button" class="sg-link" data-act="d-clear">Remove all</button>' : ''}
          <div class="sg-sub">Descriptor templates</div>
          <div class="sg-row"><select data-d-tpl ${templates.length ? '' : 'disabled'}>${templates.length ? templates.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join('') : '<option>No saved templates</option>'}</select>
            <button type="button" class="sg-btn" data-act="d-tpl-apply" ${templates.length ? '' : 'disabled'} title="Replace the current descriptors with this template">Load</button>
            <button type="button" class="sg-btn sg-icon" data-act="d-tpl-del" ${templates.length ? '' : 'disabled'} title="Delete saved template">×</button></div>
          <div class="sg-row"><input type="text" data-d-tpl-name maxlength="60" placeholder="Template name">
            <button type="button" class="sg-btn" data-act="d-tpl-save" ${defs.length ? '' : 'disabled'}>Save</button></div>
          <div class="sg-row"><button type="button" class="sg-btn" data-act="d-tpl-export" ${defs.length ? '' : 'disabled'}>Export file</button>
            <button type="button" class="sg-btn" data-act="d-tpl-import">Import file</button>
            <input type="file" data-d-tpl-file accept=".json,application/json" hidden></div>
        </div>
        <div class="sg-table-wrap">${defs.length && this.items.length ? `<table class="sg-table sg-dtable">
          <thead><tr><th>#</th><th>Structure</th>${defs.map(def => `<th title="${escapeHTML(describeDefinition(def, structureName))}">${escapeHTML(def.name)}${unitFor(def) ? ` <small>(${escapeHTML(unitFor(def))})</small>` : ''}</th>`).join('')}</tr></thead>
          <tbody>${rows}</tbody></table>`
          : `<div class="sg-dempty"><p>${this.items.length ? 'Add descriptors on the left — each becomes a column, with one row per structure.' : 'Load structures first.'}</p>
             <p class="sg-muted">Examples: mean Co–N bond length · CN of Co · neighbours of O within 2.5 Å · GCN of a site · adsorbate height · RMSD from the initial structure · <code>(dmean_CoN - 1.90) / 1.90 * 100</code></p></div>`}</div>
      </div>`;
  }

  _readDescriptorForm(panel) {
    const kind = DESCRIPTOR_KINDS[this.dKind], params = {};
    kind.fields.forEach(field => {
      const input = panel.querySelector(`[data-d-field="${field.key}"]`); if (!input) return;
      params[field.key] = field.type === 'number' ? Number(input.value) : input.value;
    });
    if (this.dKind === 'formula' && !String(params.expr || '').trim()) throw new Error('Type a formula first.');
    if (this.dKind === 'measurement' && !this._allMeasurementNames().length) throw new Error('Make a measurement with ⟷ Measure first.');
    let name = cleanName(panel.querySelector('[data-d-name]').value || defaultName(this.dKind, params));
    if (this.dKind === 'formula' && !panel.querySelector('[data-d-name]').value) {
      let n = 1; while (this.descriptors.some(def => def.name === `f${n}`)) n++; name = `f${n}`;
    }
    return { name, kind: this.dKind, params };
  }

  _addDescriptors(list) {
    list.forEach(def => {
      const index = this.descriptors.findIndex(existing => existing.name === def.name);
      if (index >= 0) this.descriptors[index] = def; else this.descriptors.push(def);
    });
    this._saveDescriptors(); this._renderSummary();
  }

  _descriptorClick(event) {
    const button = event.target.closest('button'); if (!button || this.drawer !== 'descriptors') return;
    const panel = this.container.querySelector('[data-summary]'), act = button.dataset.act;
    try {
      if (act === 'd-add') { const def = this._readDescriptorForm(panel); this._addDescriptors([def]); this._toast(`Added ${def.name}`); }
      else if (act === 'd-starter') this._addDescriptors(['a', 'b', 'c', 'volume', 'density'].map(field => ({ name: field, kind: 'cell', params: { field } })).concat([{ name: 'vacuum', kind: 'vacuum', params: {} }]));
      else if (act === 'd-measures') this._addDescriptors(this._allMeasurementNames().map(name => ({ name: cleanName(name), kind: 'measurement', params: { measure: name } })));
      else if (button.dataset.dDel !== undefined) { this.descriptors.splice(Number(button.dataset.dDel), 1); this._saveDescriptors(); this._renderSummary(); }
      else if (button.dataset.dUp !== undefined) {
        const i = Number(button.dataset.dUp); [this.descriptors[i - 1], this.descriptors[i]] = [this.descriptors[i], this.descriptors[i - 1]];
        this._saveDescriptors(); this._renderSummary();
      } else if (act === 'd-clear') { this.descriptors = []; this._saveDescriptors(); this._renderSummary(); }
      else if (act === 'd-export') this._exportDescriptors();
      else if (act === 'd-tpl-apply') {
        const template = listDescriptorTemplates()[panel.querySelector('[data-d-tpl]').value];
        if (template) { this.descriptors = parseDescriptorTemplate(template).descriptors; this._saveDescriptors(); this._renderSummary(); this._toast(`Loaded “${template.name}”`); }
      } else if (act === 'd-tpl-del') { deleteDescriptorTemplate(panel.querySelector('[data-d-tpl]').value); this._renderSummary(); }
      else if (act === 'd-tpl-save') {
        const name = panel.querySelector('[data-d-tpl-name]').value.trim();
        if (!name) throw new Error('Give the template a name first.');
        storeDescriptorTemplate(buildDescriptorTemplate(name, this.descriptors)); this._renderSummary(); this._toast(`Saved descriptor template “${name}”`);
      } else if (act === 'd-tpl-export') {
        const name = panel.querySelector('[data-d-tpl-name]').value.trim() || 'My descriptors';
        download(new Blob([JSON.stringify(buildDescriptorTemplate(name, this.descriptors), null, 2)], { type: 'application/json' }), `${slug(name)}.descriptors.json`);
      } else if (act === 'd-tpl-import') panel.querySelector('[data-d-tpl-file]').click();
    } catch (error) { this._toast(error.message, true); }
  }

  _descriptorChange(event) {
    if (this.drawer !== 'descriptors') return;
    const target = event.target;
    if (target.matches('[data-d-kind]')) { this.dKind = target.value; this._renderSummary(); }
    else if (target.matches('[data-d-tpl-file]')) {
      const file = target.files?.[0]; target.value = ''; if (!file) return;
      file.text().then(text => {
        const parsed = storeDescriptorTemplate(text);
        this.descriptors = parsed.descriptors; this._saveDescriptors(); this._renderSummary();
        this._toast(`Imported and loaded “${parsed.name}” (${parsed.descriptors.length} descriptors)`);
      }).catch(error => this._toast(error.message, true));
    }
  }

  _exportDescriptors() {
    if (!this.descriptors.length || !this.items.length) return this._toast('Add descriptors and structures first.', true);
    const structureName = id => this.items.find(item => String(item.id) === String(id))?.label ?? `#${id}`;
    const csv = descriptorsCSV(this.descriptors, this.items.map(item => ({ label: item.label, file: item.name, results: this._descriptorResults(item) })),
      def => describeDefinition(def, structureName));
    download(new Blob([csv], { type: 'text/csv' }), 'structure_descriptors.csv');
  }

  _exportCSV() {
    if (!this.items.length) return this._toast('Nothing to export yet.', true);
    const csv = summaryCSV(this.items.map(item => ({ label: item.label, file: item.name, format: FORMAT_LABELS[item.format], summary: this._summary(item) })));
    download(new Blob([csv], { type: 'text/csv' }), 'structure_summary.csv');
  }

  // ── Image export ─────────────────────────────────────────────────────────

  async _exportImages(kind) {
    if (!this.items.length) return this._toast('Load structures first.', true);
    if (this._exporting) return;
    this._exporting = true;
    this._toast(`Rendering ${this.items.length} structure${this.items.length === 1 ? '' : 's'}…`);
    const holder = document.createElement('div');
    holder.className = 'sg-offscreen';
    holder.style.cssText = `position:fixed;left:-12000px;top:0;width:${EXPORT_W}px;height:${EXPORT_H}px;`;
    holder.innerHTML = '<canvas></canvas>';
    document.body.appendChild(holder);
    const viewer = new ThreeViewer(holder.querySelector('canvas'));
    const reference = (this.driver || this.tiles.find(tile => tile.item?.id === this.activeId) || this.tiles[0])?.viewer;
    try {
      if (reference?.vesta && viewer.vesta.parallel !== reference.vesta.parallel) setParallel(viewer, reference.vesta.parallel);
      const images = [];
      for (const item of this.items) {
        const eff = this._preBuild(viewer, item), display = this._displayCif(item, eff);
        clearOverlay(viewer); clearCompare(viewer);
        viewer.buildStructure(display);
        setUnitCellVisible(viewer, eff.box);
        setAtomStyle(viewer, eff.style);
        this._applyElementBonds(viewer, eff);
        if (this.measureInExport && item.measurements?.length) drawOverlay(viewer, item.cif, item.measurements, [], { labels: this.measureLabels });
        const comparison = this.compare.on ? this._compareResult(item) : null;
        if (comparison) {
          const c = this.compare;
          drawCompare(viewer, display, comparison, { cutoff: c.cutoff, top: this._compareTop(), exaggerate: c.exaggerate, fade: c.fade, arrows: c.arrows });
        }
        this._applyElementMaterials(viewer, eff);
        if (reference) {
          const s = reference.sphericalRot, home = reference.vesta?.homeRadius || s.r;
          viewer.sphericalRot.phi = s.phi; viewer.sphericalRot.theta = s.theta;
          viewer.sphericalRot.r = (viewer.vesta?.homeRadius || viewer.sphericalRot.r) * (s.r / home);
          viewer._updateCamera();
        }
        images.push({ item, canvas: this._capture(viewer, kind === 'figure' ? 1 : 2) });
        await new Promise(resolve => setTimeout(resolve, 0)); // keep the page responsive
      }
      if (kind === 'zip') {
        const { default: JSZip } = await import('jszip');
        const zip = new JSZip();
        for (const [index, { item, canvas }] of images.entries()) {
          const blob = await new Promise(resolve => this._labelled(canvas, item, index).toBlob(resolve, 'image/png'));
          zip.file(`${String(index + 1).padStart(2, '0')}_${slug(item.label)}.png`, blob);
        }
        download(await zip.generateAsync({ type: 'blob' }), 'structure_gallery.zip');
      } else {
        const figure = this._composeFigure(images);
        download(await new Promise(resolve => figure.toBlob(resolve, 'image/png')), 'structure_gallery_figure.png');
      }
      this._toast('Export ready.');
    } catch (error) {
      this._toast(`Export failed: ${error.message}`, true);
    } finally {
      viewer.dispose(); holder.remove();
      try { viewer.renderer.forceContextLoss(); } catch { /* already released */ }
      this._exporting = false;
    }
  }

  _capture(viewer, scale) {
    const renderer = viewer.renderer;
    viewer._exporting = true;
    renderer.setPixelRatio(scale);
    renderer.setSize(EXPORT_W, EXPORT_H, false);
    viewer.camera.aspect = EXPORT_W / EXPORT_H; viewer.camera.updateProjectionMatrix();
    renderer.render(viewer.scene, viewer.camera);
    const out = document.createElement('canvas');
    out.width = viewer.canvas.width; out.height = viewer.canvas.height;
    out.getContext('2d').drawImage(viewer.canvas, 0, 0);
    viewer.viewTools?.drawScaleBar(out.getContext('2d'), out.width, out.height);
    viewer._exporting = false;
    return out;
  }

  _isDark(canvas) {
    const [r, g, b] = canvas.getContext('2d').getImageData(2, 2, 1, 1).data;
    return (0.299 * r + 0.587 * g + 0.114 * b) < 128;
  }

  _labelled(canvas, item, index) {
    if (!this.labelsInExport) return canvas;
    const ctx = canvas.getContext('2d'), size = Math.round(canvas.height * 0.034);
    ctx.font = `600 ${size}px "Inter", "Segoe UI", sans-serif`;
    ctx.fillStyle = this._isDark(canvas) ? '#e2e8f0' : '#0f172a';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`(${index + 1}) ${item.label}`, size, canvas.height - size * 0.8);
    return canvas;
  }

  _composeFigure(images) {
    const n = images.length, cols = Math.min(n, Math.ceil(Math.sqrt(n))), rows = Math.ceil(n / cols);
    const cellW = images[0].canvas.width, cellH = images[0].canvas.height, labelH = this.labelsInExport ? Math.round(cellH * 0.09) : 0;
    const out = document.createElement('canvas');
    out.width = cols * cellW; out.height = rows * (cellH + labelH);
    const ctx = out.getContext('2d'), dark = this._isDark(images[0].canvas);
    // Fill gaps and label strips with the scene's own background colour.
    const [r, g, b] = images[0].canvas.getContext('2d').getImageData(2, 2, 1, 1).data;
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`; ctx.fillRect(0, 0, out.width, out.height);
    images.forEach(({ item, canvas }, index) => {
      const x = (index % cols) * cellW, y = Math.floor(index / cols) * (cellH + labelH);
      ctx.drawImage(canvas, x, y);
      if (labelH) {
        ctx.font = `600 ${Math.round(labelH * 0.42)}px "Inter", "Segoe UI", sans-serif`;
        ctx.fillStyle = dark ? '#e2e8f0' : '#0f172a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(`(${String.fromCharCode(97 + (index % 26))}) ${item.label}`, x + cellW / 2, y + cellH + labelH / 2);
      }
    });
    return out;
  }

  // ── Misc ─────────────────────────────────────────────────────────────────

  _toast(message, isError = false) {
    const toast = this.container.querySelector('[data-toast]'); if (!toast) return;
    toast.textContent = message; toast.classList.toggle('error', isError); toast.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => toast.classList.remove('show'), isError ? 7000 : 3200);
  }

  destroy() {
    cancelAnimationFrame(this._syncFrame);
    document.removeEventListener('keydown', this._measureKey);
    document.documentElement.classList.remove('sg-nav-hidden');
    clearTimeout(this._toastTimer);
    window.removeEventListener('theme-changed', this._themeListener);
    document.removeEventListener('pointerdown', this._outside);
    this._unbindUndoKeys?.();
    this._disposeTiles();
  }
}

