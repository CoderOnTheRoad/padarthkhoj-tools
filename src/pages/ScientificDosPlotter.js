import { figureFontOptions, figureFontStack } from '../lib/figureStyle.js';
import { addTestButton, helpButton } from '../lib/uiKit.js';

/** Mouse controls of the plot (shown in its help). */
const SDP_PLOT_CONTROLS = [
  ['V · H · Z · W', 'select / pan / zoom box / integration window'], ['T · A · E · D · R · P · M', 'text / text + arrow / energy line / DOS line / region / peak label / measure'], ['C', 'crosshair on / off'],
  ['Drag empty space (Select)', 'pan left / right'], ['Space + drag', 'pan with any tool'], ['Ctrl / ⌘ + wheel, or pinch', 'zoom about the cursor'], ['Double-click empty space', 'automatic ranges'],
  ['Click a mark (Select)', 'select it: its settings show above the plot'], ['Drag a mark', 'move it (text, arrow tip, line, Fermi line, region by its top strip or edges, legend)'],
  ['Double-click a text', 'edit it on the plot'], ['Click a legend entry', 'edit its text, colour and line, “Remove from legend” (Del) or hide the curve; double-click edits the text there'], ['Click the legend frame', '“Show removed entries again”'], ['Texts', 'keep their place when the axis ranges change (Style); “Bring them in” rescues texts outside the figure'], ['Drag an arrow’s tip or square start', 'move that end; it snaps to curves, peaks, lines and the text box (hold Alt: no snapping)'], ['Drag the round handle', 'rotate the text (Shift: 15° steps)'], ['Delete', 'remove the selected mark'], ['L', 'lock / unlock the view (no pan or zoom while editing)'], ['Esc', 'clear / back to Select'], ['Alt + drag', 'draw the integration window'],
];
import JSZip from 'jszip';
import { paletteOptions } from '../lib/figurePalettes.js';
import { applyDosTemplate, buildDosCurves, createDatasetView, clipName, datasetDifference, defaultDosStyle, defaultMember, defaultOverlay, DOS_PALETTES, exportPixelPlan, FIGURE_KEYS, fromSizeUnit, overlayDataset, overlayLook, panelLetter, parseDosCsv, parseDosTemplate, plottedCurvesCsv, RATIO_PRESETS, serializeDosTemplate, shortDatasetNames, SIZE_PRESETS, toSizeUnit } from '../lib/scientificDosPlot.js';
import { panelPads, panelRanges, renderDosPanel, tickDecimals } from '../lib/dosPlotRender.js';
import { VectorContext } from '../lib/vectorCanvas.js';
import { withPngDpi } from '../lib/pngExport.js';
import { encodeTiff } from '../lib/imageEncode.js';
import { blurWarnings, cumulativeIntegral, findBandEdges, integralsToCsv, isSmoothing, smoothCached, smoothingLabel, smoothingWidth, totalCurve, windowIntegrals, windowPreset } from '../lib/dosAnalysis.js';
import { attachPanZoom, attachWindowDrag, DosAnalysisPanel, isShaded, pickDosAnalysisSettings } from '../lib/dosWindowControls.js';
import { escapeHTML } from '../lib/html.js';
import { showMessage } from '../lib/notify.js';
import { UndoStack, bindUndoKeys, buildProject, downloadProject, parseProject, projectButtons, undoButtons } from '../lib/undoProject.js';
import { channelsToCsv, openInPlotter } from '../lib/plotterHandoff.js';
import { figureEditBar, sendToFigureMaker } from '../lib/figureHandoff.js';
import { plotTools } from './dosPlotter/plotTools.js';
import { fillTex, texLiteral } from '../lib/texText.js';
import { enableTexInputs } from '../lib/texInput.js';
import { curveStats, refreshLinkedMarks } from '../lib/dosMarks.js';
import { cleanIntegralName, DEFAULT_INTEGRAL_NAME, emptyStatesWarning, getIntegralName, integralNote, integralOptions, integralTerms, setIntegralName } from '../lib/integralName.js';
import { dosAssistantApply, dosAssistantSpec } from '../lib/assistant/dosPlotterActions.js';

const TEMPLATE_KEY = 'pk-dos-templates-v1';
/** Energy-axis settings shared by all panels of the stacked layout. */
const STACK_KEYS = ['xMin', 'xMax', 'xLabel', 'xTickCount', 'xMinorTickCount', 'xDecimals', 'xTickDirection', 'xMajorTickLength', 'xMinorTickLength', 'xTickWidth', 'xShowMajorTicks', 'xShowMinorTicks', 'showFermiLine', 'fermiPos', 'fermiColor', 'fermiWidth', 'fermiDash', 'fermiLabel', 'regions'];

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function fillOpacity(value) { const number=Number(value); return Number.isFinite(number)?Math.max(0,Math.min(1,number)):.3; }

export class ScientificDosPlotterPage {
  constructor(container, appState = null) {
    this.appState = appState;
    this.container = container; this.datasets = []; this.activeIndex = -1; this.layoutMode = 'individual';
    this.overlay = defaultOverlay(); this.multi = { style: defaultDosStyle(), title: 'DOS' }; this._hoverKey = null; this.failures = []; this.datasetsExpanded = false;
    this.integralName = getIntegralName(); this.templates = this._loadTemplates(); this._ro = null; this._onTheme = () => this._draw(); this._data = new Map();
  }

  render() {
    enableTexInputs('.sdp-layout');   // LaTeX-style typing help in every label field
    this.container.innerHTML = `<div class="sdp-layout">
      <aside class="sdp-sidebar">
        <div class="sdp-head"><div><h2>DOS Plotter</h2><p>Compare, customize, and export DOS/PDOS figures</p></div><span>CSV</span></div>
        <div class="sdp-tabs">
          <button class="active" data-sdp-tab="data">Data</button><button data-sdp-tab="style">Style</button><button data-sdp-tab="overlay" class="hidden" title="Overlay settings: colours, names, order, shift, scale, difference">Overlay</button><button data-sdp-tab="marks" title="Fermi line, extra lines, shaded regions, text and arrows, peak labels">Marks</button><button data-sdp-tab="analysis">Analysis</button><button data-sdp-tab="template">Template</button><button data-sdp-tab="export">Export</button>
        </div>
        <div class="sdp-tab-body" id="sdp-tab-body"></div>
      </aside>
      <div class="sdp-splitter" id="sdp-splitter"><span></span></div>
      <main class="sdp-workspace">
        <div class="sdp-toolbar"><div><strong id="sdp-title">DOS figure</strong><small id="sdp-subtitle">Upload one or more CSV files</small></div>
          <div><label>Layout <select id="sdp-layout-mode"><option value="individual">Individual</option><option value="overlay">Overlay selected</option><option value="multipanel">Multipanel</option><option value="stacked">Stacked (shared energy axis)</option></select></label><span class="sdp-zoom" role="group" aria-label="Preview size"><button id="sdp-fit" title="Fit the figure to the window">Fit</button><button id="sdp-actual" title="Show the figure at its real size (100 %)">100 %</button></span><button id="sdp-reset">Reset view</button><button id="sdp-plotter" title="Open the shown curves in the Data Plotter">Data Plotter ↗</button><span class="pk-undo-bar" data-undo-slot></span></div>
        </div>
        <div class="sdp-empty" id="sdp-empty"><b>∿</b><h3>Build a publication-quality DOS figure</h3><p>Upload CSV files exported by PDOS Analysis. Each file becomes an editable dataset.</p></div>
        <div class="sdp-canvas-wrap hidden" id="sdp-canvas-wrap">${this._toolRailHtml()}<div class="sdp-canvas-stage" id="sdp-canvas-stage"><canvas id="sdp-canvas"></canvas></div><div class="sdp-size-badge" id="sdp-size-badge"></div></div>
      </main>
    </div>`;
    this.activeTab = 'data'; this._bind(); this._renderTab(); this._setupSplitter(); this._setupUndo();
    this._ro = new ResizeObserver(() => this._draw()); this._ro.observe(this.container.querySelector('#sdp-canvas-wrap'));
    const sdpCanvas = this.container.querySelector('#sdp-canvas');
    this._bindTools();   // the tool rail (before pan / window, so its double-click and drags come first)
    this._detachDrag = attachWindowDrag(sdpCanvas, {
      geometry: () => this._geom, pannable: true,
      windowMode: () => this._tool === 'window',
      accept: event => this._windowAllowed(event),
      getWindow: () => { const a = this._analysis(); return { enabled: a.intEnabled, eMin: a.intMin, eMax: a.intMax }; },
      setWindow: (eMin, eMax) => { this._setAnalysis({ intMin: eMin, intMax: eMax, intEnabled: true }); this._analysisPanel?.sync(); },
    });
    // drag pans, Ctrl / ⌘ + wheel (or pinch) zooms, double-click = automatic range: these set the figure's X min / max
    this._detachPan = attachPanZoom(sdpCanvas, {
      geometry: () => this._geom, needModifier: true,
      accept: event => !this._viewLocked && (event.type === 'dblclick' ? this._tool === 'pan' || this._tool === 'zoom' || (this._tool === 'select' && !this._hitMark(this._pointer(event).x, this._pointer(event).y)) : event.type === 'wheel' ? this.layoutMode !== 'multipanel' : this._panAllowed(event)),
      setRange: (min, max, final) => { if (max - min < 1e-3) return; Object.assign(this._figureTarget('xMin'), { xMin: min, xMax: max }); this._draw(final); if (final && this.activeTab === 'style') this._renderTab(); },
      reset: () => { Object.assign(this._figureTarget('xMin'), { xMin: '', xMax: '' }); Object.assign(this._figureTarget('yMin'), { yMin: '', yMax: '' }); this._draw(); if (this.activeTab === 'style') this._renderTab(); },
    });
    window.addEventListener('theme-changed', this._onTheme);
    this._takePending();
  }

  _bind() {
    this.container.querySelectorAll('[data-sdp-tab]').forEach(button => button.addEventListener('click', () => {
      this.activeTab = button.dataset.sdpTab; this.container.querySelectorAll('[data-sdp-tab]').forEach(item => item.classList.toggle('active', item === button)); this._renderTab();
    }));
    this.container.querySelector('#sdp-layout-mode').addEventListener('change', event => { this.layoutMode = event.target.value; this._syncModeUi(); this._syncHeader(); this._renderTab(); this._draw(); });
    this.container.querySelector('#sdp-fit').addEventListener('click', () => { this._figureTarget('previewFit').previewFit = true; this._draw(); });
    this.container.querySelector('#sdp-actual').addEventListener('click', () => { this._figureTarget('previewFit').previewFit = false; this._draw(); });
    const canvas = this.container.querySelector('#sdp-canvas');
    canvas.addEventListener('pointermove', event => this._hover(event));
    canvas.addEventListener('pointerdown', event => this._toolDown(event));
    canvas.addEventListener('pointerleave', () => { this._crossAt = null; if (this._hoverKey !== null || this._cross) { this._hoverKey = null; this._draw(false); } });
    this.container.querySelector('#sdp-reset').addEventListener('click', () => this._draw());
    helpButton(`<table class="pdos-keys">${SDP_PLOT_CONTROLS.map(([k, d]) => `<tr><td><kbd>${k}</kbd></td><td>${d}</td></tr>`).join('')}</table><p>Panning and zooming change X min / X max of the figure (Style tab); Undo brings them back.</p>`, { title: 'Moving around the plot', host: this.container.querySelector('#sdp-plot-help') });
    this.container.querySelector('#sdp-plotter').addEventListener('click', () => {
      const list = this._selectedForLayout().length ? this._selectedForLayout() : this.datasets;
      if (!list.length) { showMessage('Load DOS CSV files first.', 'warning'); return; }
      openInPlotter(list.map(d => ({ name: (d.filename || d.label || 'DOS').replace(/\.[^.]+$/, ''), text: channelsToCsv(d.energy, d.channels), yLabel: 'PDOS (states/eV)' })));
    });
  }

  // ── Undo / redo and project files ──────────────────────────────────────────
  // Snapshots hold names, styles and choices; the energy and DOS arrays stay in this._data by dataset id.
  _dosState() { return { layoutMode: this.layoutMode, integralName: this.integralName, overlay: clone(this.overlay), multi: clone(this.multi), datasets: this.datasets.map(d => Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'energy' && k !== 'channels'))) }; }
  _applyDosState(state) {
    this.integralName = cleanIntegralName(state.integralName ?? this.integralName); this._markSig = null;
    this.datasets = (state.datasets || []).filter(meta => this._data.has(meta.id)).map(meta => ({ ...meta, ...this._data.get(meta.id) }));
    this.layoutMode = ['individual', 'overlay', 'multipanel', 'stacked'].includes(state.layoutMode) ? state.layoutMode : 'individual';
    this.overlay = this._cleanOverlay(state.overlay); this.multi = { title: state.multi?.title ?? 'DOS', style: { ...defaultDosStyle(), ...(state.multi?.style || {}) } };
    this.container.querySelector('#sdp-layout-mode').value = this.layoutMode;
    this.activeIndex = this.datasets.length ? Math.min(Math.max(0, this.activeIndex), this.datasets.length - 1) : -1;
    this._syncModeUi(); this._refresh();
  }
  _setupUndo() {
    this.undo = new UndoStack({ capture: () => this._dosState(), restore: state => this._applyDosState(state), onChange: () => this._undoUi?.update() });
    this._undoUi = undoButtons(this.undo);
    this.container.querySelector('[data-undo-slot]').append(this._undoUi.el, projectButtons({ onSave: () => this._saveProject(), onOpen: (text, file) => this._openProject(text, file) }));
    this._unbindKeys = bindUndoKeys(this.container, this.undo);
    this.undo.reset();
  }
  _saveProject() {
    if (!this.datasets.length) { showMessage('Nothing to save yet: load DOS CSV files first.', 'warning'); return; }
    const name = downloadProject('dos-plotter', { layoutMode: this.layoutMode, integralName: this.integralName, activeIndex: this.activeIndex, overlay: clone(this.overlay), multi: clone(this.multi), datasets: clone(this.datasets) }, this.datasets[this.activeIndex]?.name || 'dos_figure');
    showMessage(`Saved ${name}.`, 'success');
  }
  _openProject(text, file) {
    try {
      const { data } = parseProject(text, 'dos-plotter');
      const list = Array.isArray(data.datasets) ? data.datasets : [];
      if (!list.length) throw new Error('This project has no datasets.');
      list.forEach((d, i) => {
        const n = d?.energy?.length;
        if (!n || !d.channels || typeof d.channels !== 'object' || Object.values(d.channels).some(v => !Array.isArray(v) || v.length !== n)) throw new Error(`Dataset ${i + 1} in the project is incomplete.`);
      });
      this._data = new Map();
      this.datasets = list.map(d => { const id = d.id || `${Date.now()}-${Math.random().toString(36).slice(2)}`; this._data.set(id, { energy: d.energy, channels: d.channels }); return { ...createDatasetView({ ...d, id }), ...d, id }; });
      this.layoutMode = ['individual', 'overlay', 'multipanel', 'stacked'].includes(data.layoutMode) ? data.layoutMode : 'individual';
      this.overlay = this._cleanOverlay(data.overlay); this.multi = { title: data.multi?.title ?? 'DOS', style: { ...defaultDosStyle(), ...(data.multi?.style || {}) } };
      this.container.querySelector('#sdp-layout-mode').value = this.layoutMode;
      this.activeIndex = Math.min(Math.max(0, Number(data.activeIndex) || 0), this.datasets.length - 1);
      // the figure keeps the name it was saved with; projects from before the choice wrote “occ”
      const marked = [this.overlay.style, this.multi.style, ...this.datasets.map(d => d.style)].some(st => (st?.annotations || []).some(a => a.link?.kind === 'occ'));
      this.integralName = data.integralName ? cleanIntegralName(data.integralName) : marked ? DEFAULT_INTEGRAL_NAME : getIntegralName(); this._markSig = null;
      this._syncModeUi(); this._refresh(); this.undo.reset();
      showMessage(`Opened ${file?.name || 'the project'}: ${this.datasets.length} dataset${this.datasets.length === 1 ? '' : 's'}.`, 'success');
    } catch (error) { showMessage(error.message); }
  }

  _renderTab() {
    const body = this.container.querySelector('#sdp-tab-body');
    if (this.activeTab === 'data') this._renderDataTab(body);
    else if (this.activeTab === 'style') this._renderStyleTab(body);
    else if (this.activeTab === 'template') this._renderTemplateTab(body);
    else if (this.activeTab === 'analysis') this._renderAnalysisTab(body);
    else if (this.activeTab === 'overlay') this._renderOverlayTab(body);
    else if (this.activeTab === 'marks') this._renderMarksTab(body);
    else this._renderExportTab(body);
    if (this.activeTab !== 'analysis') this._analysisPanel = null;
  }

  // ── Smoothing + integration window ─────────────────────────────────────────
  // Settings live in each dataset's style (so templates, projects and undo keep
  // them); the panel edits every dataset in the current figure together.
  _analysis() { return pickDosAnalysisSettings(this.layoutMode === 'overlay' ? this._overlayStyle() : this._selectedForLayout()[0]?.style || defaultDosStyle()); }
  _setAnalysis(patch) { if (this.layoutMode === 'overlay') Object.assign(this._overlayStyle(), patch); else this._selectedForLayout().forEach(dataset => Object.assign(dataset.style, patch)); this._draw(); }

  // ── Figure styles: individual = the dataset's own; overlay = its own style; multipanel = shared figure keys + each panel's axes ──
  _cleanOverlay(raw) {
    const base = defaultOverlay(), o = raw && typeof raw === 'object' ? raw : {};
    return { ...base, ...o, style: o.style ? { ...defaultDosStyle(), ...o.style } : null, diff: { ...base.diff, ...(o.diff || {}) }, members: Object.fromEntries(Object.entries(o.members || {}).map(([k, m]) => [k, { ...defaultMember(), ...m }])), order: Array.isArray(o.order) ? o.order : [] };
  }
  _overlayStyle() {
    if (!this.overlay.style) this.overlay.style = { ...defaultDosStyle(), ...clone((this.datasets.find(d => d.selected) || this.datasets[0])?.style || {}) };
    return this.overlay.style;
  }
  /** The style object a setting is written to in the current layout. */
  _figureTarget(key) {
    if (this.layoutMode === 'overlay') return this._overlayStyle();
    if ((this.layoutMode === 'multipanel' || this.layoutMode === 'stacked') && FIGURE_KEYS.includes(key)) return this.multi.style;
    if (this.layoutMode === 'stacked' && STACK_KEYS.includes(key)) return this.multi.style;
    return this.datasets[this.activeIndex]?.style || this.multi.style;
  }
  /** The style the current figure is drawn and exported with (size, background, fonts …). */
  _figureStyle() {
    if (this.layoutMode === 'overlay') return this._overlayStyle();
    const own = (this.datasets[this.activeIndex] || this.datasets[0])?.style || defaultDosStyle();
    if (this.layoutMode === 'multipanel' || this.layoutMode === 'stacked') return this._panelStyle(this.datasets[this.activeIndex] || this.datasets[0]) || own;
    return own;
  }
  _panelStyle(dataset) {
    if (!dataset) return null;
    if (this.layoutMode === 'multipanel') return { ...dataset.style, ...Object.fromEntries(FIGURE_KEYS.map(k => [k, this.multi.style[k]])) };
    if (this.layoutMode === 'stacked') return { ...dataset.style, ...Object.fromEntries([...FIGURE_KEYS, ...STACK_KEYS].map(k => [k, this.multi.style[k]])) };
    return dataset.style;
  }
  _member(id) { return (this.overlay.members[id] ||= defaultMember()); }
  _overlayOrder(datasets) {
    const ids = datasets.map(d => d.id), order = this.overlay.order.filter(id => ids.includes(id));
    ids.forEach(id => { if (!order.includes(id)) order.push(id); });
    this.overlay.order = [...order, ...this.overlay.order.filter(id => !order.includes(id))];
    return order.map(id => datasets.find(d => d.id === id));
  }
  _syncModeUi() {
    const tab = this.container.querySelector('[data-sdp-tab="overlay"]'); tab.classList.toggle('hidden', this.layoutMode !== 'overlay');
    if (this.layoutMode !== 'overlay' && this.activeTab === 'overlay') { this.activeTab = 'data'; this.container.querySelectorAll('[data-sdp-tab]').forEach(b => b.classList.toggle('active', b.dataset.sdpTab === 'data')); }
  }
  _renderAnalysisTab(body) {
    if (!this.datasets.length) { body.innerHTML = '<div class="sdp-empty-side">Upload and select a dataset first.</div>'; this._analysisPanel = null; return; }
    body.innerHTML = `<section class="sdp-section"><h3>Smoothing &amp; integration</h3><div id="sdp-analysis"></div></section>
      <section class="sdp-section" id="sdp-occ"><div class="sdp-section-head"><h3><i id="sdp-int-label" style="font-style:normal">${integralTerms(this.integralName).label}</i> &amp; centres on the plot</h3><span id="sdp-occ-window"></span></div><label class="sdp-field"><span>Name for ∫DOS</span><select id="sdp-int-name">${integralOptions(this.integralName)}</select></label><p class="sdp-help">${integralNote}</p><p class="sdp-help" id="sdp-int-warn" style="color:var(--warning,#d97706)" role="status" hidden></p><div id="sdp-occ-table"></div><div id="sdp-occ-placed"></div></section>`;
    body.querySelector('#sdp-int-name').addEventListener('change', event => this._setIntegralName(event.target.value));
    this._analysisPanel = new DosAnalysisPanel({
      host: body.querySelector('#sdp-analysis'), getSettings: () => this._analysis(), onChange: patch => this._setAnalysis(patch),
      computePreset: id => { const ref = this._analysisReference(); return ref ? windowPreset(id, ref.energy, ref.total, ref.edges) : null; },
      onExportCsv: () => this._exportIntegrals(),
      fermiNote: 'E_F is taken as 0 eV (CSV energies from PDOS Analysis are already E − E_F).',
    });
    this._analysisPanel.render(); this._analysisPanel.setResults(this._computeAnalysis());
    this._renderMarkValues(); this._renderPlacedMarks();
  }
  /** Raw total DOS of the first dataset in the figure, with its band edges (E_F = 0). */
  _analysisReference() {
    const dataset = this._selectedForLayout()[0]; if (!dataset) return null;
    const total = totalCurve(dataset.energy, dataset.channels);
    return { dataset, energy: dataset.energy, total: total.values, source: total.source, edges: findBandEdges(dataset.energy, total.values, { fermi: 0 }) };
  }
  _computeAnalysis() {
    const a = this._analysis(); const ref = this._analysisReference(); if (!ref) return { rows: [], warnings: [], edges: null };
    const smooth = smoothCached(ref.energy, ref.total, a);
    const warnings = blurWarnings(ref.energy, ref.total, smooth, ref.edges, smoothingWidth(ref.energy, a));
    const rows = [];
    if (a.intEnabled) for (const dataset of this._selectedForLayout()) {
      const visible = Object.fromEntries(Object.entries(dataset.channels).filter(([name]) => dataset.channelStyles[name]?.visible));
      const part = windowIntegrals(dataset.energy, visible, { eMin: a.intMin, eMax: a.intMax });
      if (!part.some(row => row.isTotal)) {
        const total = totalCurve(dataset.energy, dataset.channels); const channels = total.up ? { total_up: total.up, total_down: total.down } : { total: total.values };
        const [row] = windowIntegrals(dataset.energy, channels, { eMin: a.intMin, eMax: a.intMax }); row.label = `total (${total.source})`; part.unshift(row);
      }
      part.forEach(row => { row.dataset = dataset.name; const style = dataset.channelStyles[row.base] || dataset.channelStyles[`${row.base}_up`]; row.label ??= style?.label?.replace(/[_\s-](up|down)$/i, '') || row.base; row.color = style?.color; });
      rows.push(...part);
    }
    return { rows, warnings, edges: ref.edges, edgeSource: ref.source };
  }
  _exportIntegrals() {
    const a = this._analysis(); const result = this._computeAnalysis();
    if (!a.intEnabled || !result.rows.length) { showMessage('Turn on the integration window first.', 'warning'); return; }
    const name = (this.datasets[this.activeIndex]?.name || 'dos').replace(/\W+/g, '_');
    downloadBlob(new Blob([integralsToCsv(result.rows, { eMin: a.intMin, eMax: a.intMax, fermi: 0, source: this._selectedForLayout().map(d => d.filename).join('; '), smoothing: smoothingLabel(a) })], { type: 'text/csv' }), `${name}_dos_integrals.csv`);
  }

  /** ✦ Assistant: what may be changed here, and applying the checked changes (one undo step). */
  assistantSpec() { return dosAssistantSpec(this); }
  assistantApply(changes) { return dosAssistantApply(this, changes); }

  // ── Occupation / band-centre values as marks on the plot (linked to the data, refreshed on every draw) ──
  /** The panel whose values are listed: the overlay, the shown dataset, or the active panel (multipanel / stacked). */
  _markContext() {
    const datasets = this._selectedForLayout(); if (!datasets.length) return null;
    if (this.layoutMode === 'overlay') return { style: this._overlayStyle(), list: datasets, kind: 'overlay', names: this._overlayNames(datasets), index: 0 };
    const d = datasets.includes(this.datasets[this.activeIndex]) ? this.datasets[this.activeIndex] : datasets[0];
    return { style: this.layoutMode === 'individual' ? d.style : this._panelStyle(d), list: [d], kind: 'panel', names: null, index: this.layoutMode === 'individual' ? 0 : datasets.indexOf(d) };
  }
  _overlayNames(datasets) {
    const list = this._overlayOrder(datasets), short = shortDatasetNames(list.map(d => d.name));
    const first = list.map(d => String(d.name).split(/[\s·,;|]+/).filter(Boolean)[0] || d.name), unique = first.every((t, i) => first.indexOf(t) === i);
    return Object.fromEntries(list.map((d, k) => [d.id, this.overlay.members[d.id]?.legendName || (unique ? first[k] : short[k].replace(/[\s·,;:|-]+$/, ''))]));
  }
  _markOpts(style) { return { range: true, decimals: 2, lineLabels: false, scope: 'visible', ...(style.markOpts || {}) }; }
  /** Rows the table and the "+ All" buttons use: the curves on the plot, or every curve. */
  _scopedRows(m) { return m.opts.scope === 'all' ? m.rows : m.rows.filter(r => r.visible); }
  /**
   * Every curve of the panel's datasets, drawn or not: the drawn curves (with their colours) plus each channel that is hidden
   * (Data tab) or left out of the overlay — original values on the plotted energy axis (overlay shift applied).
   * Rows get visible: true when their curve is on the plot.
   */
  _markRows(style, prep, names, datasets) {
    const a = pickDosAnalysisSettings(style), drawn = new Map(prep.curves.map(c => [c.key, c])), curves = prep.curves.filter(c => c.synthetic);
    for (const d of datasets || []) {
      const shift = this.layoutMode === 'overlay' ? Number(this.overlay.members[d.id]?.shift) || 0 : 0, energy = shift ? d.energy.map(e => e + shift) : d.energy;
      for (const name of Object.keys(d.channels)) {
        const c = drawn.get(`${d.id}|${name}`);
        curves.push(c && !c.synthetic ? c : { key: `${d.id}|${name}`, name, energy, dataset: d, source: d.channels[name], color: d.channelStyles[name]?.color || '#555555', hidden: true });
      }
    }
    const shown = new Set(prep.curves.filter(c => !c.hidden).map(c => `${c.dataset?.id ?? c.dataset?.name}|${c.base}`));
    return curveStats(curves, a.intMin, a.intMax, { shortNames: names }).map(r => ({ ...r, visible: shown.has(`${r.datasetId}|${r.base}`) }));
  }
  /** Bring linked texts and centre lines of one panel up to date (called while drawing). */
  _refreshLinks(style, prep, names = null, datasets = null) {
    if (!(style.annotations || []).some(a => a.link) && !(style.refLines || []).some(l => l.link)) return;
    const a = pickDosAnalysisSettings(style), o = this._markOpts(style);
    refreshLinkedMarks(style, this._markRows(style, prep, names, datasets), { eMin: a.intMin, eMax: a.intMax, decimals: o.decimals, range: o.range, sub: integralTerms(this.integralName).plot });
  }
  _currentMarkRows() {
    const c = this._markContext(); if (!c) return null;
    return { ...c, rows: this._markRows(c.style, this._prepare(c.list, c.style, c.kind), c.names, c.list), a: pickDosAnalysisSettings(c.style), opts: this._markOpts(c.style) };
  }
  /** Another name for ∫DOS: labels and the linked texts on the plot follow; no value changes. */
  _setIntegralName(id) {
    this.integralName = setIntegralName(id); this._markSig = null;
    const label = this.container.querySelector('#sdp-int-label'); if (label) label.textContent = integralTerms(this.integralName).label;
    this._draw(); this._renderMarkValues(); this._renderPlacedMarks(); this.undo?.recordSoon(400);
  }
  /** The values table (updated on every draw, so it follows the window). */
  _renderMarkValues() {
    const host = this.container.querySelector('#sdp-occ-table'); if (!host) return;
    const m = this._currentMarkRows(); if (!m) { host.innerHTML = ''; return; }
    const win = this.container.querySelector('#sdp-occ-window'); if (win) win.textContent = `[${m.a.intMin}, ${m.a.intMax}] eV`;
    const name = integralTerms(this.integralName), warn = this.container.querySelector('#sdp-int-warn');
    if (warn) { const text = emptyStatesWarning(this.integralName, m.a.intMax); warn.textContent = text; warn.hidden = !text; }
    const f = (v, d = m.opts.decimals) => (v === null || !Number.isFinite(v) ? '–' : v.toFixed(d).replace('-', '−'));
    const notes = this._figureTarget('annotations').annotations || [], lines = this._figureTarget('refLines').refLines || [];
    const has = (kind, key) => (kind === 'centreLine' ? lines : notes).some(x => x.link?.kind === kind && x.link.key === key);
    const rows = this._scopedRows(m), hiddenCount = m.rows.filter(r => !r.visible).length;
    const sig = JSON.stringify([rows.map(r => [r.key, r.label, r.color, r.visible]), m.opts, m.a.intEnabled, notes.map(n => n.link?.key + n.link?.kind), lines.map(l => l.link?.key)]);
    if (sig === this._markSig && host.firstChild) { // only the numbers changed
      rows.forEach(r => { const tr = host.querySelector(`tr[data-row="${CSS.escape(r.key)}"]`); if (tr) { tr.children[1].textContent = f(r.occ); tr.children[2].textContent = f(r.centre); tr.children[3].textContent = f(r.width); } });
      return;
    }
    this._markSig = sig;
    host.innerHTML = `${m.a.intEnabled ? '' : '<p class="sdp-help">Turn on the integration window above to choose the energy range (now: the whole default window).</p>'}
      <div class="sdp-seg sdp-occ-scope"><button data-scope="visible" class="${m.opts.scope !== 'all' ? 'active' : ''}">Visible curves</button><button data-scope="all" class="${m.opts.scope === 'all' ? 'active' : ''}">All curves${hiddenCount ? ` (+${hiddenCount} hidden)` : ''}</button></div>
      <p class="sdp-help">From the raw data (no smoothing), |↓| for spin-down. ε = ∫Eρ/∫ρ, W = spread (eV). <b>T</b> adds the value as text (drag it on the plot), <b>T+T</b> both; <b>|</b> draws the centre line. Hidden curves (grey) can be marked too.</p>
      <div class="sdp-occ-scroll"><table class="sdp-occ-table"><thead><tr><th>Curve</th><th>${name.plot}</th><th>ε (eV)</th><th>W</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr data-row="${escapeHTML(r.key)}" class="${r.visible ? '' : 'sdp-occ-hidden'}" title="${r.visible ? '' : 'not drawn on the plot'}"><td><i style="background:${escapeHTML(r.color || '#888')}"></i>${escapeHTML(r.label)}</td><td>${f(r.occ)}</td><td>${f(r.centre)}</td><td>${f(r.width)}</td><td class="sdp-occ-act"><button data-mk="occ" class="${has('occ', r.key) ? 'on' : ''}" title="Add ${name.label} text">T ${name.plot}</button><button data-mk="centre" class="${has('centre', r.key) ? 'on' : ''}" title="Add centre text" ${r.centre === null ? 'disabled' : ''}>T ε</button><button data-mk="both" title="Add ${name.label} and centre texts" ${r.centre === null ? 'disabled' : ''}>T+T</button><button data-mk="centreLine" class="${has('centreLine', r.key) ? 'on' : ''}" title="Draw the centre line (click again to remove)" ${r.centre === null ? 'disabled' : ''}>|</button></td></tr>`).join('')}
      </tbody></table></div>
      <div class="sdp-preset-row"><button class="sdp-btn" data-mk-all="occ">+ All ${name.plot}</button><button class="sdp-btn" data-mk-all="centre">+ All centres</button><button class="sdp-btn" data-mk-all="both">+ All ${name.plot} + ε</button><button class="sdp-btn" data-mk-all="centreLine">All centre lines</button></div>
      <div class="sdp-grid3"><label class="sdp-check"><input type="checkbox" data-mo="range" ${m.opts.range ? 'checked' : ''}> Range in text</label><label class="sdp-check"><input type="checkbox" data-mo="lineLabels" ${m.opts.lineLabels ? 'checked' : ''}> Label lines</label><label class="sdp-field"><span>Decimals</span><input type="number" data-mo="decimals" value="${m.opts.decimals}" min="0" max="5" step="1"></label></div>`;
    host.querySelectorAll('tr[data-row] [data-mk]').forEach(b => b.addEventListener('click', () => { const r = m.rows.find(x => x.key === b.closest('tr').dataset.row); if (b.dataset.mk === 'both') this._addBoth(r, m.opts); else this._toggleMark(b.dataset.mk, r); }));
    host.querySelectorAll('[data-scope]').forEach(b => b.addEventListener('click', () => { const st = this._figureTarget('markOpts'); st.markOpts = { ...this._markOpts(st), scope: b.dataset.scope }; this._markSig = null; this._renderMarkValues(); this.undo?.recordSoon(400); }));
    host.querySelectorAll('[data-mk-all]').forEach(b => b.addEventListener('click', () => this._addAllMarks(b.dataset.mkAll)));
    host.querySelectorAll('[data-mo]').forEach(el => el.addEventListener('change', () => {
      const st = this._figureTarget('markOpts'); st.markOpts = { ...this._markOpts(st), [el.dataset.mo]: el.type === 'checkbox' ? el.checked : Math.max(0, Math.min(5, Math.round(Number(el.value) || 0))) };
      (st.refLines || []).forEach(l => { if (l.link?.kind === 'centreLine') l.link.labelled = st.markOpts.lineLabels; });
      this._markSig = null; this._draw(); this._renderPlacedMarks();
    }));
  }
  /** Header lines for the plotted-data CSV when occupation / centre marks are on the plot. */
  _markNotes() {
    const t = this._figureTarget('annotations'), l = this._figureTarget('refLines');
    if (!(t.annotations || []).some(a => a.link) && !(l.refLines || []).some(x => x.link)) return [];
    const m = this._currentMarkRows(); if (!m) return [];
    const f = v => (v === null || !Number.isFinite(v) ? '' : v.toFixed(4));
    return [`window ${m.a.intMin} to ${m.a.intMax} eV (raw data, |down|): curve; ${integralTerms(this.integralName).plot} (∫DOS dE, states as normalized in the file); centre (eV); width (eV)`, ...m.rows.map(r => `${r.label}; ${f(r.occ)}; ${f(r.centre)}; ${f(r.width)}`)];
  }
  /** A new linked text (top of the plot, one line below the previous one) or centre line. */
  _newMark(kind, r, opts) {
    const notes = (this._figureTarget('annotations').annotations ||= []), lines = (this._figureTarget('refLines').refLines ||= []);
    if (kind === 'centreLine') { lines.push({ axis: 'E', value: +r.centre.toFixed(4), color: r.color || '#555555', width: 1, dash: 'dashed', label: '', link: { kind, key: r.key, labelled: opts.lineLabels } }); return; }
    const c = this._markContext(), g = (this._panels || [])[c?.index ?? 0] || this._panels?.[0], R = g?.ranges || { e0: -5, e1: 5, d0: 0, d1: 1 };
    const size = Number(this._figureTarget('legendTextSize').legendTextSize) || 11, step = Math.min(0.09, (size * 1.5) / Math.max(60, g?.ph || 300));
    const perCol = Math.max(1, Math.floor(0.86 / step)), k = notes.filter(n => n.link).length, col = Math.floor(k / perCol) % 2;
    const e = +(R.e0 + (R.e1 - R.e0) * (0.04 + 0.42 * col)).toFixed(3), d = +(R.d1 - (R.d1 - R.d0) * (0.07 + step * (k % perCol))).toFixed(3);
    notes.push({ text: '', e, d, size, color: r.color || '#17202a', arrow: false, ae: e, ad: d, width: 1, align: 'left', link: { kind, key: r.key, edited: false } });
  }
  _toggleMark(kind, r) {
    if (!r) return;
    const c = this._markContext(), opts = this._markOpts(c.style), list = kind === 'centreLine' ? (this._figureTarget('refLines').refLines ||= []) : (this._figureTarget('annotations').annotations ||= []);
    const i = list.findIndex(x => x.link?.kind === kind && x.link.key === r.key);
    if (i >= 0) list.splice(i, 1); else this._newMark(kind, r, opts);
    this._markSig = null; this._draw(); this._renderPlacedMarks();
  }
  /** Occupation and centre texts of one row (each only if not there yet). */
  _addBoth(r, opts) {
    if (!r) return; const notes = (this._figureTarget('annotations').annotations ||= []);
    ['occ', 'centre'].forEach(kind => { if ((kind === 'occ' || r.centre !== null) && !notes.some(x => x.link?.kind === kind && x.link.key === r.key)) this._newMark(kind, r, opts); });
    this._markSig = null; this._draw(); this._renderPlacedMarks();
  }
  _addAllMarks(kind) {
    const m = this._currentMarkRows(); if (!m) return;
    if (kind === 'both') { ['occ', 'centre'].forEach(k => this._addAllMarks(k)); return; }
    const list = kind === 'centreLine' ? (this._figureTarget('refLines').refLines ||= []) : (this._figureTarget('annotations').annotations ||= []);
    this._scopedRows(m).filter(r => (kind === 'occ' || r.centre !== null) && !list.some(x => x.link?.kind === kind && x.link.key === r.key)).forEach(r => this._newMark(kind, r, m.opts));
    this._markSig = null; this._draw(); this._renderPlacedMarks();
  }
  /** The linked marks already on the plot: edit text and colour, refresh, remove. */
  _renderPlacedMarks() {
    const host = this.container.querySelector('#sdp-occ-placed'); if (!host) return;
    const notes = this._figureTarget('annotations').annotations || [], lines = this._figureTarget('refLines').refLines || [];
    const items = [...notes.map((x, i) => ({ x, list: notes, i })).filter(o => o.x.link), ...lines.map((x, i) => ({ x, list: lines, i })).filter(o => o.x.link)];
    if (!items.length) { host.innerHTML = ''; return; }
    host.innerHTML = `<h4 class="sdp-occ-sub">On the plot <small>(LaTeX-style: _{${integralTerms(this.integralName).plot}}; edited texts stop updating, ↻ brings back the value)</small></h4>${items.map((o, k) => `<div class="sdp-occ-mark" data-pm="${k}"><input type="color" data-pk="color" value="${escapeHTML(o.x.color || '#17202a')}" title="Colour">${o.x.link.kind === 'centreLine' ? `<span class="sdp-occ-line">| centre line at ${(+o.x.value).toFixed(2)} eV</span>` : `<input type="text" data-pk="text" value="${escapeHTML(o.x.text || '')}"><input type="number" data-pk="size" value="${o.x.size ?? 11}" min="6" step="1" title="Text size">`}${o.x.link.kind !== 'centreLine' ? `<button data-pk-reset title="Back to the computed value" ${o.x.link.edited ? '' : 'disabled'}>↻</button>` : ''}<button data-pk-del title="Remove">×</button></div>`).join('')}`;
    host.querySelectorAll('[data-pm]').forEach(row => {
      const o = items[Number(row.dataset.pm)];
      row.querySelectorAll('[data-pk]').forEach(el => el.addEventListener('input', () => {
        const k = el.dataset.pk; o.x[k] = el.type === 'number' ? Number(el.value) : el.value;
        if (k === 'text') { o.x.link.edited = true; row.querySelector('[data-pk-reset]')?.removeAttribute('disabled'); }
        this._draw();
      }));
      row.querySelector('[data-pk-reset]')?.addEventListener('click', () => { o.x.link.edited = false; this._draw(); this._renderPlacedMarks(); });
      row.querySelector('[data-pk-del]').addEventListener('click', () => { o.list.splice(o.list.indexOf(o.x), 1); this._markSig = null; this._draw(); this._renderPlacedMarks(); });
    });
  }

  _renderDataTab(body) {
    body.innerHTML = `<section class="sdp-section"><h3>Upload processed CSV</h3><label class="sdp-drop" id="sdp-drop"><input type="file" id="sdp-files" accept=".csv,.txt,.zip" multiple><strong>Drop multiple DOS CSV files</strong><small>Exports from the PDOS Analyzer · CSV or the per-atom ZIP</small></label>${this.failures.map(item => `<div class="sdp-warning">${escapeHTML(item)}</div>`).join('')}</section>
      <section class="sdp-section"><div class="sdp-section-head"><h3>Datasets</h3><span>${this.datasets.filter(item=>item.selected).length}/${this.datasets.length} included</span></div><div class="sdp-datasets" id="sdp-datasets">${this.datasets.length ? '' : '<small>No datasets loaded.</small>'}</div></section>
      <section class="sdp-section ${this.activeIndex < 0 ? 'hidden' : ''}"><h3>Curves &amp; legend text</h3><p class="sdp-help">Edit the text field for the exact label displayed in the legend.</p><div id="sdp-channels" class="sdp-channels"></div></section>`;
    const input = body.querySelector('#sdp-files'); const drop = body.querySelector('#sdp-drop');
    if (!this.datasets.length) addTestButton(drop, { files: ['2NCB_Fe_atom29_pd_pdos.csv', '2NCB_Fe_atom29_d_pdos.csv'], input, title: 'Load two CSV exports made by the PDOS Analyzer from the benchmark Fe PDOS files' });
    input.addEventListener('change', event => this._loadFiles([...event.target.files]));
    drop.addEventListener('dragover', event => { event.preventDefault(); drop.classList.add('drag'); }); drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
    drop.addEventListener('drop', event => { event.preventDefault(); drop.classList.remove('drag'); this._loadFiles([...event.dataTransfer.files]); });
    this._renderDatasetList(); this._renderChannels();
  }

  _renderDatasetList() {
    const host = this.container.querySelector('#sdp-datasets'); if (!host || !this.datasets.length) return;
    host.innerHTML = `<div class="sdp-compact-nav"><button data-step="-1" ${this.activeIndex<=0?'disabled':''}>‹</button><select id="sdp-active-dataset">${this.datasets.map((dataset,index)=>`<option value="${index}" ${index===this.activeIndex?'selected':''}>${escapeHTML(dataset.name)}</option>`).join('')}</select><button data-step="1" ${this.activeIndex>=this.datasets.length-1?'disabled':''}>›</button><button id="sdp-manage" class="${this.datasetsExpanded?'active':''}">☰ <b>${this.datasets.length}</b></button></div><div class="sdp-dataset-manager ${this.datasetsExpanded?'open':''}"><div class="sdp-manager-tools"><input id="sdp-dataset-search" type="search" placeholder="Search datasets…"><button data-selection="all">All</button><button data-selection="none">None</button></div><div class="sdp-manager-scroll">${this.datasets.map((dataset, index) => `<div class="sdp-dataset ${index === this.activeIndex ? 'active' : ''}" data-dataset="${index}" data-name="${escapeHTML(dataset.name.toLowerCase())}"><input type="checkbox" data-dataset-select="${index}" ${dataset.selected ? 'checked' : ''} title="Include in overlay or multipanel"><div><strong>${escapeHTML(dataset.name)}</strong><small>${dataset.pointCount} points · ${dataset.spinMode} · ${Object.keys(dataset.channels).length} channels</small></div><button data-remove="${index}">×</button></div>`).join('')}</div></div>`;
    host.querySelector('#sdp-active-dataset').addEventListener('change',event=>{this.activeIndex=Number(event.target.value);this._renderTab();this._draw();});
    host.querySelectorAll('[data-step]').forEach(button=>button.addEventListener('click',()=>{this.activeIndex+=Number(button.dataset.step);this._renderTab();this._draw();}));
    host.querySelector('#sdp-manage').addEventListener('click',()=>{this.datasetsExpanded=!this.datasetsExpanded;this._renderDatasetList();});
    host.querySelector('#sdp-dataset-search').addEventListener('input',event=>{const query=event.target.value.trim().toLowerCase();host.querySelectorAll('[data-name]').forEach(row=>row.hidden=!row.dataset.name.includes(query));});
    host.querySelectorAll('[data-selection]').forEach(button=>button.addEventListener('click',()=>{const selected=button.dataset.selection==='all';this.datasets.forEach(dataset=>dataset.selected=selected);this._renderTab();this._draw();}));
    host.querySelectorAll('[data-dataset]').forEach(row => row.addEventListener('click', event => { if (event.target.closest('input,button')) return; this.activeIndex = Number(row.dataset.dataset); this._renderTab(); this._draw(); }));
    host.querySelectorAll('[data-dataset-select]').forEach(input => input.addEventListener('change', () => { this.datasets[Number(input.dataset.datasetSelect)].selected = input.checked; this._draw(); }));
    host.querySelectorAll('[data-remove]').forEach(button => button.addEventListener('click', () => { this.datasets.splice(Number(button.dataset.remove), 1); this.activeIndex = Math.min(this.activeIndex, this.datasets.length - 1); this._refresh(); }));
  }

  _renderChannels() {
    const host = this.container.querySelector('#sdp-channels'); const dataset = this.datasets[this.activeIndex]; if (!host || !dataset) return;
    host.innerHTML = Object.entries(dataset.channelStyles).map(([name, style]) => `<div class="sdp-channel-card"><div class="sdp-channel"><input type="checkbox" data-visible="${escapeHTML(name)}" ${style.visible ? 'checked' : ''}><input type="color" data-color="${escapeHTML(name)}" value="${style.color}" title="Line colour"><input type="text" data-label="${escapeHTML(name)}" value="${escapeHTML(style.label)}" aria-label="Legend text"><select data-line="${escapeHTML(name)}"><option value="solid">solid</option><option value="dashed" ${style.lineStyle === 'dashed' ? 'selected' : ''}>dashed</option><option value="dotted" ${style.lineStyle === 'dotted' ? 'selected' : ''}>dotted</option><option value="dashdot" ${style.lineStyle === 'dashdot' ? 'selected' : ''}>dash-dot</option></select></div><div class="sdp-curve-more" title="Only for this curve"><label>Width<input type="number" data-cs="width" data-name="${escapeHTML(name)}" value="${style.width ?? ''}" placeholder="${dataset.style.lineWidth}" step="0.25" min="0.25"></label><label>Scale ×<input type="number" data-cs="scale" data-name="${escapeHTML(name)}" value="${style.scale ?? 1}" step="0.5"></label><label>Offset<input type="number" data-cs="offset" data-name="${escapeHTML(name)}" value="${style.offset ?? 0}" step="0.5"></label><label>Opacity<input type="number" data-cs="opacity" data-name="${escapeHTML(name)}" value="${style.opacity ?? 1}" step="0.1" min="0.05" max="1"></label><label>Order<input type="number" data-cs="z" data-name="${escapeHTML(name)}" value="${style.z ?? 0}" step="1" title="Higher numbers are drawn on top (and listed later in the legend)"></label><label class="sdp-check"><input type="checkbox" data-cs="inLegend" data-name="${escapeHTML(name)}" ${style.inLegend !== false ? 'checked' : ''}> In legend</label></div><div class="sdp-fill-controls"><label class="sdp-check"><input type="checkbox" data-fill="${escapeHTML(name)}" ${style.fillEnabled ? 'checked' : ''}> Fill curve to Y = 0</label><div class="sdp-fill-options ${style.fillEnabled ? '' : 'hidden'}" data-fill-options="${escapeHTML(name)}"><div class="sdp-grid2"><label class="sdp-field"><span>Fill colour</span><input type="color" data-fill-color="${escapeHTML(name)}" value="${style.fillColor || style.color}"></label><label class="sdp-field"><span>Transparency (%)</span><input type="number" min="0" max="100" step="5" data-fill-transparency="${escapeHTML(name)}" value="${Math.round((1-(style.fillOpacity ?? .3))*100)}"></label></div><label class="sdp-check"><input type="checkbox" data-fill-range="${escapeHTML(name)}" ${style.fillRangeEnabled ? 'checked' : ''}> Limit fill to an X range</label><div class="sdp-grid2 ${style.fillRangeEnabled ? '' : 'hidden'}" data-fill-range-options="${escapeHTML(name)}"><label class="sdp-field"><span>From X</span><input type="number" step="any" data-fill-min="${escapeHTML(name)}" value="${style.fillXMin ?? ''}" placeholder="−∞"></label><label class="sdp-field"><span>To X</span><input type="number" step="any" data-fill-max="${escapeHTML(name)}" value="${style.fillXMax ?? ''}" placeholder="+∞"></label></div><p class="sdp-help">Full range: −∞ to +∞. Empty range endpoints use the available curve limit.</p></div></div></div>`).join('');
    host.querySelectorAll('[data-visible]').forEach(input => input.addEventListener('change', () => { dataset.channelStyles[input.dataset.visible].visible = input.checked; this._draw(); }));
    host.querySelectorAll('[data-cs]').forEach(input => input.addEventListener(input.type === 'checkbox' ? 'change' : 'input', () => {
      const st = dataset.channelStyles[input.dataset.name], k = input.dataset.cs, v = input.value;
      st[k] = k === 'inLegend' ? input.checked : k === 'width' ? (v === '' ? null : Math.max(0.25, Number(v))) : k === 'scale' ? (Number(v) || 1) : k === 'opacity' ? Math.max(0.05, Math.min(1, Number(v) || 1)) : (Number(v) || 0);
      this._draw();
    }));
    host.querySelectorAll('[data-color]').forEach(input => input.addEventListener('input', () => { dataset.channelStyles[input.dataset.color].color = input.value; this._draw(); }));
    host.querySelectorAll('[data-label]').forEach(input => input.addEventListener('input', () => { dataset.channelStyles[input.dataset.label].label = input.value; this._draw(); }));
    host.querySelectorAll('[data-line]').forEach(select => select.addEventListener('change', () => { dataset.channelStyles[select.dataset.line].lineStyle = select.value; this._draw(); }));
    host.querySelectorAll('[data-fill]').forEach(input => input.addEventListener('change', () => { const name=input.dataset.fill; dataset.channelStyles[name].fillEnabled=input.checked; host.querySelector(`[data-fill-options="${CSS.escape(name)}"]`).classList.toggle('hidden',!input.checked); this._draw(); }));
    host.querySelectorAll('[data-fill-color]').forEach(input => input.addEventListener('input', () => { dataset.channelStyles[input.dataset.fillColor].fillColor=input.value; this._draw(); }));
    host.querySelectorAll('[data-fill-transparency]').forEach(input => input.addEventListener('input', () => { dataset.channelStyles[input.dataset.fillTransparency].fillOpacity=1-Math.max(0,Math.min(100,Number(input.value)))/100; this._draw(); }));
    host.querySelectorAll('[data-fill-range]').forEach(input => input.addEventListener('change', () => { const name=input.dataset.fillRange; dataset.channelStyles[name].fillRangeEnabled=input.checked; host.querySelector(`[data-fill-range-options="${CSS.escape(name)}"]`).classList.toggle('hidden',!input.checked); this._draw(); }));
    host.querySelectorAll('[data-fill-min]').forEach(input => input.addEventListener('input', () => { dataset.channelStyles[input.dataset.fillMin].fillXMin=input.value; this._draw(); }));
    host.querySelectorAll('[data-fill-max]').forEach(input => input.addEventListener('input', () => { dataset.channelStyles[input.dataset.fillMax].fillXMax=input.value; this._draw(); }));
  }

  _renderStyleTab(body) {
    const dataset = this.datasets[this.activeIndex]; if (!dataset) { body.innerHTML = '<div class="sdp-empty-side">Upload and select a dataset first.</div>'; return; }
    const mode = this.layoutMode, overlay = mode === 'overlay', stacked = mode === 'stacked';
    const s = overlay ? this._overlayStyle() : mode === 'multipanel' || stacked ? this._panelStyle(dataset) : dataset.style;
    const title = overlay ? this.overlay.title : stacked ? this.multi.title : dataset.name;
    const editing = overlay ? '<b>Overlay</b> — its own style; the datasets keep theirs. Curve colours, names and order: <b>Overlay</b> tab.'
      : mode === 'multipanel' ? `<b>Multipanel</b> — figure size, fonts, line width and background are shared by all panels; axes, ticks and legend belong to the panel of <b>${escapeHTML(dataset.name)}</b> (choose another in the Data tab).`
        : stacked ? `<b>Stacked</b> — size, fonts, background, frame, rotation and the energy axis (range, ticks, Fermi line, regions) are shared; each panel keeps its DOS axis, curves, legend and marks: now <b>${escapeHTML(dataset.name)}</b> (choose another in the Data tab).`
          : `<b>${escapeHTML(dataset.name)}</b>`;
    body.innerHTML = `<div class="sdp-editing">Editing: ${editing}</div>
      <section class="sdp-section"><h3>Canvas size</h3><div id="sdp-canvas-size"></div></section>
      <section class="sdp-section"><h3>Figure style</h3>
      ${stacked ? `<div class="sdp-grid3">${this._field('Gap between panels (px)', 'sdp-stack-gap', s.stackGap, 'number', '1')}${this._select('Panel letters', 'sdp-letter-style', s.panelLetters ? s.letterStyle : 'none', ['none', '(a)', 'a)', 'a', 'A', '(A)'])}</div>` : ''}
      ${this._field(overlay || stacked ? 'Plot title' : mode === 'multipanel' ? 'Panel title (dataset name)' : 'Plot title', 'sdp-name', title, 'text')}<label class="sdp-field"><span>Palette</span><select id="sdp-palette">${paletteOptions(s.palette)}</select></label>${overlay ? '<p class="sdp-help">In the overlay the palette colours the curves when <b>Colour by</b> (Overlay tab) is dataset or orbital.</p>' : ''}
      <div class="sdp-grid2">${this._field('Line width', 'sdp-line-width', s.lineWidth, 'number', '0.25')}${this._field('Base font size', 'sdp-font', s.fontSize, 'number', '1')}</div>
      <label class="sdp-field"><span>Font family</span><select id="sdp-font-family">${figureFontOptions(s.fontFamily)}</select></label><div class="sdp-grid2">${this._select('Font weight', 'sdp-font-weight', s.fontWeight, ['normal', 'bold'])}${this._select('Font style', 'sdp-font-style', s.fontStyle, ['normal', 'italic'])}</div>
      <div class="sdp-grid2">${this._field('Figure title size', 'sdp-title-size', s.titleSize, 'number', '1')}${this._field('Axis title size', 'sdp-axis-title-size', s.axisTitleSize, 'number', '1')}${this._field('Axis value size', 'sdp-tick-label-size', s.tickLabelSize, 'number', '1')}${this._field('Legend text size', 'sdp-legend-text-size', s.legendTextSize, 'number', '1')}</div><div class="sdp-grid2">${this._field('Axis title distance (px)', 'sdp-axis-title-gap', s.axisTitleGap ?? 6, 'number', '1')}<span></span></div>
      ${this._select('Background', 'sdp-background', s.background, ['white', 'dark', 'transparent'])}
      <label class="sdp-check"><input id="sdp-grid" type="checkbox" ${s.grid ? 'checked' : ''}> Major grid</label><label class="sdp-check"><input id="sdp-fermi" type="checkbox" ${s.showFermiLine ? 'checked' : ''}> Fermi/reference line at 0 eV</label><label class="sdp-check"><input id="sdp-mirror" type="checkbox" ${s.mirrorSpinDown ? 'checked' : ''}> Mirror spin-down channels</label><label class="sdp-check" title="Spin-down stored as negative numbers in some files is drawn the same way as positive spin-down, so every file follows one convention"><input id="sdp-match-spin" type="checkbox" ${s.matchSpin !== false ? 'checked' : ''}> Same spin convention for every file</label><label class="sdp-check"><input id="sdp-legend" type="checkbox" ${s.showLegend ? 'checked' : ''}> Show legend</label>
      </section><section class="sdp-section"><h3>Axes</h3>${this._field('X label', 'sdp-x-label', s.xLabel, 'text')}${this._field('Y label', 'sdp-y-label', s.yLabel, 'text')}<div class="sdp-grid2">${this._field('X min', 'sdp-xmin', s.xMin, 'number', '0.1')}${this._field('X max', 'sdp-xmax', s.xMax, 'number', '0.1')}${this._field('Y min', 'sdp-ymin', s.yMin, 'number', '0.1')}${this._field('Y max', 'sdp-ymax', s.yMax, 'number', '0.1')}</div><button class="sdp-btn" id="sdp-auto-range">Automatic ranges</button>
        <div class="sdp-grid2">${this._select('Frame', 'sdp-frame', s.frame || 'box', ['box', 'axes', 'none'])}${this._field('Axis line width', 'sdp-axis-width', s.axisWidth ?? 1, 'number', '0.25')}</div>
        <label class="sdp-check"><input id="sdp-mirror-ticks" type="checkbox" ${s.mirrorTicks ? 'checked' : ''}> Ticks also on the top and right</label>
        <label class="sdp-check"><input id="sdp-hide-y" type="checkbox" ${s.hideYValues ? 'checked' : ''}> Hide the DOS numbers</label><label class="sdp-check" title="Texts keep their place on the plot when the axis ranges change (arrow tips stay on their data point). Off: texts move with their energy / DOS values."><input id="sdp-pin-texts" type="checkbox" ${s.pinTexts !== false ? 'checked' : ''}> Texts keep their place when the ranges change</label>
        <label class="sdp-check" title="Energy on the vertical axis, to sit beside a band structure"><input id="sdp-rotate" type="checkbox" ${s.rotate ? 'checked' : ''}> Rotate: energy on the vertical axis</label>
        <p class="sdp-help">X settings always belong to the energy axis and Y settings to the DOS axis, also when rotated.</p></section>
      <section class="sdp-section"><h3>Zoom inset</h3><label class="sdp-check"><input id="sdp-inset" type="checkbox" ${s.inset?.enabled ? 'checked' : ''}> Show an inset of a small energy window</label>
        <div class="sdp-grid2">${this._field('From (eV)', 'sdp-inset-from', s.inset?.xMin ?? -1, 'number', '0.1')}${this._field('To (eV)', 'sdp-inset-to', s.inset?.xMax ?? 1, 'number', '0.1')}${this._select('Corner', 'sdp-inset-corner', s.inset?.corner || 'top-left', ['top-left', 'top-right', 'bottom-left', 'bottom-right'])}${this._field('Size (fraction)', 'sdp-inset-size', s.inset?.size ?? 0.38, 'number', '0.02')}</div></section>
      <section class="sdp-section"><h3>X-axis ticks (bottom)</h3><div class="sdp-grid2">${this._field('Major intervals', 'sdp-x-tick-count', s.xTickCount, 'number', '1')}${this._field('Minor ticks / interval', 'sdp-x-minor-tick-count', s.xMinorTickCount, 'number', '1')}${this._field('Decimals (at least)', 'sdp-x-decimals', s.xDecimals, 'number', '1')}${this._select('Direction', 'sdp-x-tick-direction', s.xTickDirection, ['out', 'in', 'in-out'])}${this._field('Major length', 'sdp-x-major-tick-length', s.xMajorTickLength, 'number', '1')}${this._field('Minor length', 'sdp-x-minor-tick-length', s.xMinorTickLength, 'number', '1')}${this._field('Line width', 'sdp-x-tick-width', s.xTickWidth, 'number', '0.25')}</div><label class="sdp-check"><input id="sdp-x-major-ticks" type="checkbox" ${s.xShowMajorTicks ? 'checked' : ''}> Show X major ticks</label><label class="sdp-check"><input id="sdp-x-minor-ticks" type="checkbox" ${s.xShowMinorTicks ? 'checked' : ''}> Show X minor ticks</label></section>
      <section class="sdp-section"><h3>Y-axis ticks (left)</h3><div class="sdp-grid2">${this._field('Major intervals', 'sdp-y-tick-count', s.yTickCount, 'number', '1')}${this._field('Minor ticks / interval', 'sdp-y-minor-tick-count', s.yMinorTickCount, 'number', '1')}${this._field('Decimals (at least)', 'sdp-y-decimals', s.yDecimals, 'number', '1')}${this._select('Direction', 'sdp-y-tick-direction', s.yTickDirection, ['out', 'in', 'in-out'])}${this._field('Major length', 'sdp-y-major-tick-length', s.yMajorTickLength, 'number', '1')}${this._field('Minor length', 'sdp-y-minor-tick-length', s.yMinorTickLength, 'number', '1')}${this._field('Line width', 'sdp-y-tick-width', s.yTickWidth, 'number', '0.25')}</div><label class="sdp-check"><input id="sdp-y-major-ticks" type="checkbox" ${s.yShowMajorTicks ? 'checked' : ''}> Show Y major ticks</label><label class="sdp-check"><input id="sdp-y-minor-ticks" type="checkbox" ${s.yShowMinorTicks ? 'checked' : ''}> Show Y minor ticks</label></section>
      <section class="sdp-section"><h3>Legend</h3>${this._select('Position', 'sdp-legend-position', s.legendPosition, ['top-right', 'top-left', 'bottom-right', 'bottom-left', 'outside-right', 'outside-bottom', 'custom'])}<div class="sdp-grid2 sdp-custom-legend ${s.legendPosition === 'custom' ? '' : 'hidden'}" id="sdp-custom-legend">${this._field('X position (%)', 'sdp-legend-x', s.legendX, 'number', '1')}${this._field('Y position (%)', 'sdp-legend-y', s.legendY, 'number', '1')}</div><div class="sdp-grid2"><label class="sdp-field"><span>Columns</span><select id="sdp-legend-columns">${[['0', 'Auto (fit)'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']].map(([v, t]) => `<option value="${v}" ${String(s.legendColumns ?? 1) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>${this._field('Shorten names over (letters, 0 = off)', 'sdp-legend-max', s.legendMaxChars ?? 24, 'number', '1')}</div><label class="sdp-check"><input id="sdp-legend-frame" type="checkbox" ${s.legendFrame ? 'checked' : ''}> Frame and background behind the legend</label><p class="sdp-help">${overlay ? 'Legend names, grouping by dataset and short names: Overlay tab.' : 'Edit each legend entry in the Data tab.'} Long names are shortened in the middle; hover a legend entry to see the full name. Position and typography are saved in templates.</p></section>`;
    this._canvasSection(body.querySelector('#sdp-canvas-size'));
    const target = key => this._figureTarget(key);
    const sync = (id, key, transform = value => value) => body.querySelector(`#${id}`).addEventListener('input', event => { target(key)[key] = transform(event.target.type === 'checkbox' ? event.target.checked : event.target.value); this._draw(); });
    body.querySelector('#sdp-name').addEventListener('input', event => { if (overlay) this.overlay.title = event.target.value; else if (stacked) this.multi.title = event.target.value; else dataset.name = event.target.value; this._syncHeader(); this._draw(); });
    const inset = () => { const t = target('inset'); t.inset = { enabled: false, xMin: -1, xMax: 1, corner: 'top-left', size: 0.38, ...(t.inset || {}) }; return t.inset; };
    body.querySelector('#sdp-frame').addEventListener('change', e => { target('frame').frame = e.target.value; this._draw(); });
    body.querySelector('#sdp-axis-width').addEventListener('input', e => { target('axisWidth').axisWidth = Math.max(0.25, Number(e.target.value) || 1); this._draw(); });
    body.querySelector('#sdp-mirror-ticks').addEventListener('change', e => { target('mirrorTicks').mirrorTicks = e.target.checked; this._draw(); });
    body.querySelector('#sdp-hide-y').addEventListener('change', e => { target('hideYValues').hideYValues = e.target.checked; this._draw(); });
    body.querySelector('#sdp-pin-texts').addEventListener('change', e => { const t = target('pinTexts'); t.pinTexts = e.target.checked; (t.annotations || []).forEach(n => { delete n.pinAt; delete n.startAt; }); this._draw(); });
    body.querySelector('#sdp-rotate').addEventListener('change', e => { target('rotate').rotate = e.target.checked; this._draw(); });
    body.querySelector('#sdp-inset').addEventListener('change', e => { inset().enabled = e.target.checked; this._draw(); });
    body.querySelector('#sdp-inset-from').addEventListener('input', e => { inset().xMin = Number(e.target.value); this._draw(); });
    body.querySelector('#sdp-inset-to').addEventListener('input', e => { inset().xMax = Number(e.target.value); this._draw(); });
    body.querySelector('#sdp-inset-corner').addEventListener('change', e => { inset().corner = e.target.value; this._draw(); });
    body.querySelector('#sdp-inset-size').addEventListener('input', e => { inset().size = Math.max(0.2, Math.min(0.6, Number(e.target.value) || 0.38)); this._draw(); });
    body.querySelector('#sdp-stack-gap')?.addEventListener('input', e => { this.multi.style.stackGap = Math.max(0, Number(e.target.value) || 0); this._draw(); });
    body.querySelector('#sdp-letter-style')?.addEventListener('change', e => { const v = e.target.value; this.multi.style.panelLetters = v !== 'none'; if (v !== 'none') this.multi.style.letterStyle = v; this._draw(); });
    sync('sdp-line-width', 'lineWidth', Number); sync('sdp-font', 'fontSize', Number); sync('sdp-title-size', 'titleSize', Number); sync('sdp-axis-title-size', 'axisTitleSize', Number); sync('sdp-axis-title-gap', 'axisTitleGap', v => Math.max(0, Number(v) || 0)); sync('sdp-tick-label-size', 'tickLabelSize', Number); sync('sdp-legend-text-size', 'legendTextSize', Number); sync('sdp-font-family', 'fontFamily'); sync('sdp-font-weight', 'fontWeight'); sync('sdp-font-style', 'fontStyle'); sync('sdp-background', 'background'); sync('sdp-grid', 'grid'); sync('sdp-fermi', 'showFermiLine'); sync('sdp-mirror', 'mirrorSpinDown'); sync('sdp-match-spin', 'matchSpin'); sync('sdp-legend', 'showLegend'); sync('sdp-x-label', 'xLabel'); sync('sdp-y-label', 'yLabel'); sync('sdp-legend-x', 'legendX', Number); sync('sdp-legend-y', 'legendY', Number); sync('sdp-legend-columns', 'legendColumns', Number); sync('sdp-legend-max', 'legendMaxChars', Number); sync('sdp-legend-frame', 'legendFrame');
    for (const axis of ['x', 'y']) { sync(`sdp-${axis}-tick-count`, `${axis}TickCount`, value => Math.max(1, Math.min(20, Number(value)))); sync(`sdp-${axis}-minor-tick-count`, `${axis}MinorTickCount`, value => Math.max(0, Math.min(10, Number(value)))); sync(`sdp-${axis}-decimals`, `${axis}Decimals`, value => Math.max(0, Math.min(8, Number(value)))); sync(`sdp-${axis}-major-tick-length`, `${axis}MajorTickLength`, Number); sync(`sdp-${axis}-minor-tick-length`, `${axis}MinorTickLength`, Number); sync(`sdp-${axis}-tick-width`, `${axis}TickWidth`, Number); sync(`sdp-${axis}-tick-direction`, `${axis}TickDirection`); sync(`sdp-${axis}-major-ticks`, `${axis}ShowMajorTicks`); sync(`sdp-${axis}-minor-ticks`, `${axis}ShowMinorTicks`); }
    body.querySelector('#sdp-legend-position').addEventListener('change', event => { target('legendPosition').legendPosition = event.target.value; body.querySelector('#sdp-custom-legend').classList.toggle('hidden', event.target.value !== 'custom'); this._draw(); });
    ['xmin', 'xmax', 'ymin', 'ymax'].forEach(key => sync(`sdp-${key}`, key[0] + key.slice(1).replace('min', 'Min').replace('max', 'Max')));
    body.querySelector('#sdp-palette').addEventListener('change', event => {
      target('palette').palette = event.target.value;
      if (!overlay) { const colors = DOS_PALETTES[event.target.value]; Object.keys(dataset.channelStyles).forEach((name, index) => { dataset.channelStyles[name].color = colors[index % colors.length]; }); }
      this._draw();
    });
    body.querySelector('#sdp-auto-range').addEventListener('click', () => { Object.assign(target('xMin'), { xMin: '', xMax: '', yMin: '', yMax: '' }); this._renderTab(); this._draw(); });
  }

  /** Canvas size like the other plotters: units, journal and ratio presets, lock ratio, DPI; written to the current figure's style. */
  _canvasSection(host) {
    if (!host) return;
    const t = () => this._figureTarget('widthIn');
    const render = () => {
      const s = t(), unit = s.sizeUnit || 'in', dec = unit === 'px' ? 0 : unit === 'cm' ? 2 : 2;
      const w = +toSizeUnit(s.widthIn, unit, s.dpi).toFixed(dec), h = +toSizeUnit(s.heightIn, unit, s.dpi).toFixed(dec);
      const plan = exportPixelPlan(s);
      host.innerHTML = `<div class="sdp-grid3">${this._field(`Width (${unit})`, 'sdp-width', w, 'number', unit === 'px' ? '10' : '0.1')}${this._field(`Height (${unit})`, 'sdp-height', h, 'number', unit === 'px' ? '10' : '0.1')}${this._select('Unit', 'sdp-size-unit', unit, ['in', 'cm', 'px'])}</div>
        <div class="sdp-grid2"><label class="sdp-field"><span>Journal size</span><select id="sdp-size-preset"><option value="">Choose…</option>${SIZE_PRESETS.map(p => `<option value="${p.id}">${p.label}</option>`).join('')}</select></label><label class="sdp-field"><span>Aspect ratio</span><select id="sdp-ratio-preset"><option value="">Choose…</option>${RATIO_PRESETS.map(p => `<option value="${p.id}">${p.id}</option>`).join('')}</select></label></div>
        <div class="sdp-grid2">${this._field('DPI (PNG)', 'sdp-dpi', s.dpi, 'number', '50')}<label class="sdp-check sdp-lock"><input type="checkbox" id="sdp-lock-ratio" ${s.lockRatio ? 'checked' : ''}> Lock ratio</label></div>
        <p class="sdp-help sdp-export-size" id="sdp-export-size">${(s.widthIn * 2.54).toFixed(1)} × ${(s.heightIn * 2.54).toFixed(1)} cm · ${plan.pixelWidth} × ${plan.pixelHeight} px at ${plan.dpi} DPI · ${s.fontSize}-px text = ${(s.fontSize * 0.75).toFixed(1)} pt. The preview shows this size (Fit or 100 % above the plot).</p>`;
      const ratio = s.widthIn / s.heightIn;
      host.querySelector('#sdp-width').addEventListener('change', e => { const v = fromSizeUnit(e.target.value, unit, s.dpi); if (!(v > 0.3)) return render(); s.widthIn = +v.toFixed(4); if (s.lockRatio) s.heightIn = +(s.widthIn / ratio).toFixed(4); this._draw(); render(); });
      host.querySelector('#sdp-height').addEventListener('change', e => { const v = fromSizeUnit(e.target.value, unit, s.dpi); if (!(v > 0.3)) return render(); s.heightIn = +v.toFixed(4); if (s.lockRatio) s.widthIn = +(s.heightIn * ratio).toFixed(4); this._draw(); render(); });
      host.querySelector('#sdp-size-unit').addEventListener('change', e => { s.sizeUnit = e.target.value; render(); });
      host.querySelector('#sdp-dpi').addEventListener('change', e => { s.dpi = Math.max(30, Math.min(2400, Number(e.target.value) || 300)); render(); });
      host.querySelector('#sdp-lock-ratio').addEventListener('change', e => { s.lockRatio = e.target.checked; this._draw(); });
      host.querySelector('#sdp-size-preset').addEventListener('change', e => { const p = SIZE_PRESETS.find(x => x.id === e.target.value); if (!p) return; s.widthIn = +p.widthIn.toFixed(4); s.heightIn = +(p.widthIn / ratio).toFixed(4); this._draw(); render(); });
      host.querySelector('#sdp-ratio-preset').addEventListener('change', e => { const p = RATIO_PRESETS.find(x => x.id === e.target.value); if (!p) return; s.heightIn = +(s.widthIn / p.r).toFixed(4); this._draw(); render(); });
    };
    render();
  }

  _field(label, id, value, type, step = '') { return `<label class="sdp-field"><span>${label}</span><input id="${id}" type="${type}" value="${escapeHTML(String(value))}" ${step ? `step="${step}"` : ''}></label>`; }
  _select(label, id, value, options) { return `<label class="sdp-field"><span>${label}</span><select id="${id}">${options.map(option => `<option value="${option}" ${option === value ? 'selected' : ''}>${option}</option>`).join('')}</select></label>`; }

  _renderTemplateTab(body) {
    const dataset = this.datasets[this.activeIndex];
    body.innerHTML = `<section class="sdp-section"><h3>Save current style</h3><input class="sdp-wide-input" id="sdp-template-name" placeholder="e.g. Journal two-column"><button class="sdp-btn primary" id="sdp-save-template" ${dataset ? '' : 'disabled'}>Save template</button></section>
      <section class="sdp-section"><p class="sdp-template-explain">A template copies axis ranges, typography, colors, line and fill styles, fill X ranges, background, grid, spin convention, legend position, figure size, and export resolution.</p><div class="sdp-section-head"><h3>Saved templates</h3><span>${this.templates.length}</span></div><div id="sdp-template-list">${this.templates.length ? this.templates.map((template, index) => `<div class="sdp-template-row"><div><strong>${escapeHTML(template.name)}</strong><small>${template.style.fontFamily} · ${template.style.palette} · ${template.style.widthIn} × ${template.style.heightIn} in</small></div><button data-apply-current="${index}">Apply current</button><button data-apply-all="${index}">Apply all</button><button data-export-template="${index}">↓</button><button data-delete-template="${index}">×</button></div>`).join('') : '<small>No saved templates.</small>'}</div></section>
      <section class="sdp-section"><h3>Import template</h3><label class="sdp-file-btn"><input type="file" id="sdp-import-template" accept=".json">Choose template JSON</label></section>`;
    const ov = this.layoutMode === 'overlay';
    if (ov) body.querySelector('#sdp-save-template').insertAdjacentHTML('afterend', '<p class="sdp-help">Overlay selected: the template saves the overlay style and its setup (colour by, names, grouping, stack offset); <b>Apply current</b> applies a template to the overlay.</p>');
    body.querySelector('#sdp-save-template').addEventListener('click', () => { const name = body.querySelector('#sdp-template-name').value.trim() || `DOS template ${this.templates.length + 1}`;
      if (ov) { const o = this.overlay; const parsed = parseDosTemplate(serializeDosTemplate(name, this._overlayStyle(), {})); parsed.overlay = { colourBy: o.colourBy, shortNames: o.shortNames, legendGroup: o.legendGroup, stackStep: o.stackStep }; this.templates.push(parsed); this._saveTemplates(); this._renderTab(); return; }
      const entries=Object.entries(dataset.channelStyles);const byName=Object.fromEntries(entries.map(([channel,channelStyle])=>[channel,{...channelStyle}]));const byIndex=entries.map(([,channelStyle])=>({...channelStyle})); const parsed = parseDosTemplate(serializeDosTemplate(name, dataset.style, { byName,byIndex, down: { lineStyle: 'dashed' }, up: { lineStyle: 'solid' } })); this.templates.push(parsed); this._saveTemplates(); this._renderTab(); });
    body.querySelectorAll('[data-apply-current]').forEach(button => button.addEventListener('click', () => {
      const template = clone(this.templates[Number(button.dataset.applyCurrent)]);
      if (ov) { this.overlay.style = { ...this._overlayStyle(), ...template.style }; if (template.overlay) Object.assign(this.overlay, template.overlay); }
      else if (dataset) applyDosTemplate(dataset, template);
      this._draw();
    }));
    body.querySelectorAll('[data-apply-all]').forEach(button => button.addEventListener('click', () => { const template = this.templates[Number(button.dataset.applyAll)]; this.datasets.forEach(item => applyDosTemplate(item, clone(template))); this._draw(); }));
    body.querySelectorAll('[data-export-template]').forEach(button => button.addEventListener('click', () => { const template = this.templates[Number(button.dataset.exportTemplate)]; downloadBlob(new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' }), `${template.name.replace(/\W+/g, '_')}.json`); }));
    body.querySelectorAll('[data-delete-template]').forEach(button => button.addEventListener('click', () => { this.templates.splice(Number(button.dataset.deleteTemplate), 1); this._saveTemplates(); this._renderTab(); }));
    body.querySelector('#sdp-import-template').addEventListener('change', async event => { try { this.templates.push(parseDosTemplate(await event.target.files[0].text())); this._saveTemplates(); this._renderTab(); } catch (error) { this.failures.push(error.message); } });
  }

  _renderExportTab(body) {
    const has = this.datasets.length > 0;
    const what = this.layoutMode === 'overlay' ? 'the overlay' : this.layoutMode === 'multipanel' ? 'the multipanel figure' : this.layoutMode === 'stacked' ? 'the stacked figure' : 'the current dataset';
    body.innerHTML = `<section class="sdp-section"><h3>Publication export</h3><p class="sdp-help">Size of ${what} (the same as in the Style tab):</p><div id="sdp-canvas-size"></div><p class="sdp-help">PNG: the figure at this size, sharper at higher DPI — text and lines keep their size. SVG stays fully scalable.</p><div class="sdp-export-row"><button class="sdp-btn primary" id="sdp-export-png" ${has ? '' : 'disabled'} title="The plot as shown (${what}) as one PNG, with its DPI written in the file">PNG</button><button class="sdp-btn" id="sdp-export-tiff" ${has ? '' : 'disabled'} title="TIFF at the chosen DPI (transparent background kept)">TIFF</button><button class="sdp-btn" id="sdp-export-svg" ${has ? '' : 'disabled'} title="Vector SVG at true size">SVG</button><button class="sdp-btn" id="sdp-export-pdf" ${has ? '' : 'disabled'} title="Vector PDF at true size">PDF</button></div><button class="sdp-btn" id="sdp-export-data" ${has ? '' : 'disabled'} title="The curves exactly as drawn (after shift, scale, normalising, offset, mirroring and smoothing) as CSV">Export plotted data (CSV)</button><button class="sdp-btn" id="sdp-to-figure" ${has ? '' : 'disabled'} title="Put this plot (vector, true size) on the Figure Maker page; send again to update it there">Send to Figure Maker</button><button class="sdp-btn" id="sdp-export-all" ${has ? '' : 'disabled'} title="One PNG per ticked dataset (each drawn on its own), plus style_template.json to reuse the style">Export each plot separately (ZIP)</button><p class="sdp-help">Each plot separately: one PNG per ticked dataset in the Data tab, each with its own style, size and DPI, plus <code>style_template.json</code>.</p></section>`;
    if (!has) return;
    this._canvasSection(body.querySelector('#sdp-canvas-size'));
    body.querySelector('#sdp-export-png').addEventListener('click', () => this._exportPng()); body.querySelector('#sdp-export-svg').addEventListener('click', () => this._exportSvg()); body.querySelector('#sdp-export-tiff').addEventListener('click', () => this._exportTiff()); body.querySelector('#sdp-export-pdf').addEventListener('click', () => this._exportPdf()); body.querySelector('#sdp-export-data').addEventListener('click', () => this._exportPlotted()); body.querySelector('#sdp-to-figure').addEventListener('click', () => this._sendToFigure()); body.querySelector('#sdp-export-all').addEventListener('click', () => this._exportZip());
  }

  // ── Marks tab: Fermi line, extra lines, shaded regions, text and arrows, peak labels ─────────────
  _renderMarksTab(body) {
    if (!this.datasets.length) { body.innerHTML = '<div class="sdp-empty-side">Upload and select a dataset first.</div>'; return; }
    const T = key => this._figureTarget(key), f = T('fermiPos'), lines = (T('refLines').refLines ||= []), regions = (T('regions').regions ||= []), notes = (T('annotations').annotations ||= []);
    const pk = (T('peaks').peaks = { enabled: false, from: -5, to: 5, count: 3, source: 'total', minGap: 0.3, ...(T('peaks').peaks || {}) });
    const where = this.layoutMode === 'overlay' ? 'the overlay' : this.layoutMode === 'individual' ? `<b>${escapeHTML(this.datasets[this.activeIndex].name)}</b>` : `the panel of <b>${escapeHTML(this.datasets[this.activeIndex].name)}</b>${this.layoutMode === 'stacked' ? ' (Fermi line and regions: all panels)' : ''}`;
    const dashSel = (attr, v) => `<select ${attr}>${['solid', 'dashed', 'dotted', 'dashdot'].map(d => `<option value="${d}" ${d === v ? 'selected' : ''}>${d}</option>`).join('')}</select>`;
    const n = (attr, v, step = '0.1', extra = '') => `<input type="number" ${attr} value="${escapeHTML(String(v ?? ''))}" step="${step}" ${extra}>`;
    body.innerHTML = `<div class="sdp-editing">Marks of ${where}. Drag text, arrow tips and the legend on the plot (individual and overlay); <b>Click adds</b> above the plot places lines and text where you click.</div>
      <section class="sdp-section"><h3>Fermi / reference line</h3>
        <label class="sdp-check"><input type="checkbox" data-fermi="showFermiLine" ${f.showFermiLine ? 'checked' : ''}> Show</label>
        <div class="sdp-grid3"><label class="sdp-field"><span>At (eV)</span>${n('data-fermi="fermiPos"', f.fermiPos ?? 0, '0.01')}</label><label class="sdp-field"><span>Colour</span><input type="color" data-fermi="fermiColor" value="${f.fermiColor || '#e69f00'}"></label><label class="sdp-field"><span>Width</span>${n('data-fermi="fermiWidth"', f.fermiWidth ?? 1, '0.25', 'min="0.25"')}</label></div>
        <div class="sdp-grid2"><label class="sdp-field"><span>Dash</span>${dashSel('data-fermi="fermiDash"', f.fermiDash || 'dashed')}</label><label class="sdp-field"><span>Label</span><input type="text" data-fermi="fermiLabel" value="${escapeHTML(f.fermiLabel || '')}" placeholder="e.g. E_F"></label></div></section>
      <section class="sdp-section"><div class="sdp-section-head"><h3>Lines</h3><span>${lines.length}</span></div>
        ${lines.map((l, i) => `<div class="sdp-mark" data-line="${i}"><div class="sdp-grid3"><label class="sdp-field"><span>Axis</span><select data-k="axis"><option value="E" ${l.axis !== 'D' ? 'selected' : ''}>energy</option><option value="D" ${l.axis === 'D' ? 'selected' : ''}>DOS</option></select></label><label class="sdp-field"><span>At</span>${n('data-k="value"', l.value, '0.01')}</label><label class="sdp-field"><span>Colour</span><input type="color" data-k="color" value="${l.color || '#555555'}"></label></div><div class="sdp-grid3"><label class="sdp-field"><span>Width</span>${n('data-k="width"', l.width ?? 1, '0.25', 'min="0.25"')}</label><label class="sdp-field"><span>Dash</span>${dashSel('data-k="dash"', l.dash || 'dashed')}</label><label class="sdp-field"><span>Label</span><input type="text" data-k="label" value="${escapeHTML(l.label || '')}" placeholder="VBM, CBM…"></label></div><button class="sdp-link" data-del>Remove</button></div>`).join('')}
        <button class="sdp-btn" data-add-line="E">+ Energy line</button><button class="sdp-btn" data-add-line="D">+ DOS line</button></section>
      <section class="sdp-section"><div class="sdp-section-head"><h3>Shaded regions</h3><span>${regions.length}</span></div>
        ${regions.map((r, i) => `<div class="sdp-mark" data-region="${i}"><div class="sdp-grid3"><label class="sdp-field"><span>From (eV)</span>${n('data-k="from"', r.from, '0.05')}</label><label class="sdp-field"><span>To (eV)</span>${n('data-k="to"', r.to, '0.05')}</label><label class="sdp-field"><span>Colour</span><input type="color" data-k="color" value="${r.color || '#999999'}"></label></div><div class="sdp-grid2"><label class="sdp-field"><span>Opacity</span>${n('data-k="opacity"', r.opacity ?? 0.15, '0.05', 'min="0" max="1"')}</label><label class="sdp-field"><span>Label</span><input type="text" data-k="label" value="${escapeHTML(r.label || '')}" placeholder="band gap"></label></div><button class="sdp-link" data-del>Remove</button></div>`).join('')}
        <button class="sdp-btn" data-add-region>+ Region</button><button class="sdp-btn" data-add-region-window title="Use the integration window of the Analysis tab">+ From the integration window</button></section>
      <section class="sdp-section"><div class="sdp-section-head"><h3>Text and arrows</h3><span>${notes.length}</span></div>
        ${notes.map((a, i) => `<div class="sdp-mark" data-note="${i}"><label class="sdp-field"><span>Text (LaTeX-style: d_{z^2}, E_F)</span><input type="text" data-k="text" value="${escapeHTML(a.text || '')}"></label><div class="sdp-grid3"><label class="sdp-field"><span>E</span>${n('data-k="e"', a.e, '0.05')}</label><label class="sdp-field"><span>DOS</span>${n('data-k="d"', a.d, '0.1')}</label><label class="sdp-field"><span>Size</span>${n('data-k="size"', a.size ?? 11, '1', 'min="6"')}</label></div><div class="sdp-grid3"><label class="sdp-field"><span>Colour</span><input type="color" data-k="color" value="${a.color || '#17202a'}"></label><label class="sdp-field" title="Degrees, counter-clockwise: 90 reads upwards, −90 downwards"><span>Angle (°)</span>${n('data-k="angle"', a.angle ?? 0, '15', 'min="-180" max="180"')}</label><label class="sdp-check"><input type="checkbox" data-k="arrow" ${a.arrow ? 'checked' : ''}> Arrow</label></div><div class="sdp-angle-btns" role="group" aria-label="Quick angles">${[0, 90, -90, 45].map(v => `<button type="button" class="sdp-link" data-angle="${v}">${v}°</button>`).join(' ')}</div>${a.arrow ? `<div class="sdp-grid3"><label class="sdp-field"><span>Tip E</span>${n('data-k="ae"', a.ae, '0.05')}</label><label class="sdp-field"><span>Tip DOS</span>${n('data-k="ad"', a.ad, '0.1')}</label><label class="sdp-field"><span>Width</span>${n('data-k="width"', a.width ?? 1, '0.25')}</label></div>` : ''}<button class="sdp-link" data-del>Remove</button></div>`).join('')}
        <button class="sdp-btn" data-add-note>+ Text</button><button class="sdp-btn" data-add-note-arrow>+ Text with arrow</button></section>
      <section class="sdp-section"><h3>Peak labels</h3><label class="sdp-check"><input type="checkbox" data-pk="enabled" ${pk.enabled ? 'checked' : ''}> Label the highest peaks with their energy</label>
        <div class="sdp-grid3"><label class="sdp-field"><span>From (eV)</span>${n('data-pk="from"', pk.from, '0.1')}</label><label class="sdp-field"><span>To (eV)</span>${n('data-pk="to"', pk.to, '0.1')}</label><label class="sdp-field"><span>How many</span>${n('data-pk="count"', pk.count, '1', 'min="1" max="12"')}</label></div>
        <div class="sdp-grid2"><label class="sdp-field"><span>Curves</span><select data-pk="source"><option value="total" ${pk.source !== 'all' ? 'selected' : ''}>total (or first curve)</option><option value="all" ${pk.source === 'all' ? 'selected' : ''}>every curve</option></select></label><label class="sdp-field"><span>Min. gap (eV)</span>${n('data-pk="minGap"', pk.minGap, '0.05', 'min="0"')}</label></div></section>`;
    const redraw = (re = false) => { this._draw(); if (re) this._renderTab(); };
    const val = el => (el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value);
    body.querySelectorAll('[data-fermi]').forEach(el => el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => { const k = el.dataset.fermi; T(k)[k] = val(el); redraw(); }));
    const bindList = (sel, list, structural = []) => body.querySelectorAll(sel).forEach(card => {
      const item = list[Number(Object.values(card.dataset)[0])];
      card.querySelectorAll('[data-k]').forEach(el => el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => { item[el.dataset.k] = val(el); if (item.link && el.dataset.k === 'text') item.link.edited = true; if (item.link?.kind === 'centreLine' && el.dataset.k === 'value') delete item.link; redraw(structural.includes(el.dataset.k)); }));
      card.querySelector('[data-del]').addEventListener('click', () => { list.splice(list.indexOf(item), 1); redraw(true); });
    });
    bindList('[data-line]', lines); bindList('[data-region]', regions); bindList('[data-note]', notes, ['arrow']);
    body.querySelectorAll('[data-note] [data-angle]').forEach(b => b.addEventListener('click', () => { const card = b.closest('[data-note]'), a = notes[Number(card.dataset.note)]; if (!a) return; a.angle = Number(b.dataset.angle); const inp = card.querySelector('[data-k="angle"]'); if (inp) inp.value = a.angle; redraw(false); }));
    const R = this._panels?.[0]?.ranges || { e0: -5, e1: 5, d0: 0, d1: 1 }, fg = '#17202a';
    body.querySelectorAll('[data-add-line]').forEach(b => b.addEventListener('click', () => { lines.push(b.dataset.addLine === 'D' ? { axis: 'D', value: +((R.d0 + R.d1) / 2).toFixed(2), color: '#555555', width: 1, dash: 'dotted', label: '' } : { axis: 'E', value: +((R.e0 + R.e1) / 2).toFixed(2), color: '#555555', width: 1, dash: 'dashed', label: '' }); redraw(true); }));
    body.querySelector('[data-add-region]').addEventListener('click', () => { regions.push({ from: -1, to: 0, color: '#999999', opacity: 0.15, label: '' }); redraw(true); });
    body.querySelector('[data-add-region-window]').addEventListener('click', () => { const a = this._analysis(); regions.push({ from: a.intMin, to: a.intMax, color: '#56b4e9', opacity: 0.15, label: '' }); redraw(true); });
    const addNote = arrow => { const e = +((R.e0 * 0.4 + R.e1 * 0.6)).toFixed(2), d = +(R.d0 + (R.d1 - R.d0) * 0.8).toFixed(2); notes.push({ text: 'label', e, d, size: this._figureTarget('legendTextSize').legendTextSize || 11, color: fg, arrow, ae: +(e - (R.e1 - R.e0) * 0.08).toFixed(2), ad: +(R.d0 + (R.d1 - R.d0) * 0.55).toFixed(2), width: 1 }); redraw(true); };
    body.querySelector('[data-add-note]').addEventListener('click', () => addNote(false));
    body.querySelector('[data-add-note-arrow]').addEventListener('click', () => addNote(true));
    body.querySelectorAll('[data-pk]').forEach(el => el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => { pk[el.dataset.pk] = val(el); redraw(); }));
  }

  // ── Overlay tab ────────────────────────────────────────────────────────────
  _renderOverlayTab(body) {
    const list = this._overlayOrder(this._selectedForLayout());
    if (!list.length) { body.innerHTML = '<div class="sdp-empty-side">Tick two or more datasets in the Data tab.</div>'; return; }
    const o = this.overlay, short = shortDatasetNames(list.map(d => d.name));
    const common = (a, b) => (a && b ? Object.keys(a.channels).filter(n => n in b.channels) : []);
    const byId = id => list.find(d => d.id === id);
    if (!byId(o.diff.a)) o.diff.a = list[0]?.id || ''; if (!byId(o.diff.b) || o.diff.b === o.diff.a) o.diff.b = list.find(d => d.id !== o.diff.a)?.id || '';
    const diffChannels = common(byId(o.diff.a), byId(o.diff.b)); if (!diffChannels.includes(o.diff.channel)) o.diff.channel = diffChannels.find(n => /total/i.test(n)) || diffChannels[0] || '';
    const opt = (v, cur, label = v) => `<option value="${escapeHTML(v)}" ${v === cur ? 'selected' : ''}>${escapeHTML(label)}</option>`;
    body.innerHTML = `<section class="sdp-section"><h3>Quick setups</h3><div class="sdp-preset-row"><button class="sdp-btn" data-ov-preset="datasets" title="One colour per dataset, dash per orbital, legend grouped by dataset and placed outside">Compare datasets</button><button class="sdp-btn" data-ov-preset="orbitals" title="One colour per orbital, dash per dataset">Compare orbitals</button></div><p class="sdp-help">Save your own setup in the Template tab (with Overlay selected).</p></section>
      <section class="sdp-section"><h3>Colours and legend</h3>
        <label class="sdp-field"><span>Colour by</span><select id="sdp-ov-colour">${opt('own', o.colourBy, 'Each curve’s own colour (Data tab)')}${opt('dataset', o.colourBy, 'Dataset — dash per orbital')}${opt('orbital', o.colourBy, 'Orbital — dash per dataset')}</select></label>
        <label class="sdp-check"><input type="checkbox" id="sdp-ov-short" ${o.shortNames ? 'checked' : ''}> Short names (drop the words all names share)</label>
        <label class="sdp-check"><input type="checkbox" id="sdp-ov-group" ${o.legendGroup ? 'checked' : ''}> Group the legend by dataset</label>
        <div class="sdp-grid2">${this._field('Stack offset (y per dataset)', 'sdp-ov-stack', o.stackStep, 'number', '0.5')}</div>
        <p class="sdp-help">Hover a legend entry or a curve on the plot to fade the others.</p></section>
      <section class="sdp-section"><div class="sdp-section-head"><h3>Datasets</h3><span>first drawn at the bottom</span></div>
        ${list.map((d, k) => { const m = this._member(d.id); const names = Object.keys(d.channels); return `<div class="sdp-ov-card" data-ov="${escapeHTML(d.id)}">
          <div class="sdp-ov-head"><b>${k + 1}</b><input type="text" data-ov-name value="${escapeHTML(m.legendName)}" placeholder="${escapeHTML(o.shortNames ? short[k] : d.name)}" title="Legend name in the overlay (empty: automatic)"><button data-ov-move="-1" ${k === 0 ? 'disabled' : ''} title="Draw earlier (further back)">↑</button><button data-ov-move="1" ${k === list.length - 1 ? 'disabled' : ''} title="Draw later (on top)">↓</button></div>
          <div class="sdp-grid3">${this._field('Shift (eV)', `sdp-ov-shift-${k}`, m.shift, 'number', '0.05').replace('<input ', '<input data-ov-key="shift" ')}${this._field('Scale ×', `sdp-ov-scale-${k}`, m.scale, 'number', '0.5').replace('<input ', '<input data-ov-key="scale" ')}<label class="sdp-field"><span>Normalise</span><select data-ov-key="normalise">${opt('none', m.normalise, 'no')}${opt('peak', m.normalise, 'peak = 1')}${opt('atoms', m.normalise, 'per atom')}</select></label></div>
          <div class="sdp-grid3">${m.normalise === 'atoms' ? this._field('Atoms', `sdp-ov-atoms-${k}`, m.atoms, 'number', '1').replace('<input ', '<input data-ov-key="atoms" min="1" ') : ''}${this._field('Fill opacity', `sdp-ov-fill-${k}`, m.fillOpacity ?? '', 'number', '0.05').replace('<input ', '<input data-ov-key="fillOpacity" min="0" max="1" placeholder="own" ')}</div>
          <div class="sdp-ov-chans" title="Curves of this dataset in the overlay (the dataset itself is not changed)">${names.map(n => `<button class="sdp-ov-chan ${(m.channels ? m.channels.includes(n) : d.channelStyles[n]?.visible !== false) ? 'on' : ''}" data-ov-chan="${escapeHTML(n)}">${escapeHTML(d.channelStyles[n]?.label || n)}</button>`).join('')}${m.channels ? '<button class="sdp-link" data-ov-chan-reset>as in Data tab</button>' : ''}</div>
        </div>`; }).join('')}
      </section>
      <section class="sdp-section"><h3>Difference curve</h3>
        <label class="sdp-check"><input type="checkbox" id="sdp-ov-diff" ${o.diff.enabled ? 'checked' : ''}> Draw A − B</label>
        <div class="sdp-grid2"><label class="sdp-field"><span>A</span><select id="sdp-ov-diff-a">${list.map((d, k) => opt(d.id, o.diff.a, o.shortNames ? short[k] : d.name)).join('')}</select></label><label class="sdp-field"><span>minus B</span><select id="sdp-ov-diff-b">${list.map((d, k) => opt(d.id, o.diff.b, o.shortNames ? short[k] : d.name)).join('')}</select></label></div>
        <div class="sdp-grid2"><label class="sdp-field"><span>Curve</span><select id="sdp-ov-diff-ch">${diffChannels.length ? diffChannels.map(n => opt(n, o.diff.channel, byId(o.diff.a).channelStyles[n]?.label || n)).join('') : '<option value="">no common curve</option>'}</select></label><label class="sdp-field"><span>Colour</span><input type="color" id="sdp-ov-diff-colour" value="${o.diff.colour}"></label></div>
        <label class="sdp-check"><input type="checkbox" id="sdp-ov-diff-fill" ${o.diff.fill ? 'checked' : ''}> Fill above and below zero</label>
        <div class="sdp-grid2 ${o.diff.fill ? '' : 'hidden'}"><label class="sdp-field"><span>A &gt; B</span><input type="color" id="sdp-ov-diff-pos" value="${o.diff.posColour}"></label><label class="sdp-field"><span>A &lt; B</span><input type="color" id="sdp-ov-diff-neg" value="${o.diff.negColour}"></label></div>
        <p class="sdp-help">Uses each dataset’s shift and scale; B is interpolated onto A’s energies.</p></section>`;
    const redraw = (re = false) => { this._draw(); if (re) this._renderTab(); };
    body.querySelectorAll('[data-ov-preset]').forEach(b => b.addEventListener('click', () => this._overlayPreset(b.dataset.ovPreset)));
    body.querySelector('#sdp-ov-colour').addEventListener('change', e => { o.colourBy = e.target.value; redraw(); });
    body.querySelector('#sdp-ov-short').addEventListener('change', e => { o.shortNames = e.target.checked; redraw(true); });
    body.querySelector('#sdp-ov-group').addEventListener('change', e => { o.legendGroup = e.target.checked; redraw(); });
    body.querySelector('#sdp-ov-stack').addEventListener('input', e => { o.stackStep = Number(e.target.value) || 0; redraw(); });
    body.querySelectorAll('[data-ov]').forEach(card => {
      const id = card.dataset.ov, m = this._member(id), d = byId(id);
      card.querySelector('[data-ov-name]').addEventListener('input', e => { m.legendName = e.target.value; redraw(); });
      card.querySelectorAll('[data-ov-move]').forEach(b => b.addEventListener('click', () => { const order = this.overlay.order, i = order.indexOf(id); const ids = list.map(x => x.id); const k = ids.indexOf(id), k2 = k + Number(b.dataset.ovMove); if (i < 0 || k2 < 0 || k2 >= ids.length) return; const other = ids[k2], oi = order.indexOf(other); [order[i], order[oi]] = [order[oi], order[i]]; redraw(true); }));
      card.querySelectorAll('[data-ov-key]').forEach(input => input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', e => {
        const key = input.dataset.ovKey; const v = e.target.value;
        m[key] = key === 'normalise' ? v : key === 'fillOpacity' ? (v === '' ? null : Math.max(0, Math.min(1, Number(v)))) : key === 'scale' ? (Number(v) || 1) : key === 'atoms' ? Math.max(1, Number(v) || 1) : (Number(v) || 0);
        redraw(key === 'normalise');
      }));
      card.querySelectorAll('[data-ov-chan]').forEach(b => b.addEventListener('click', () => {
        const all = Object.keys(d.channels); const cur = m.channels ? [...m.channels] : all.filter(n => d.channelStyles[n]?.visible !== false);
        const n = b.dataset.ovChan; m.channels = cur.includes(n) ? cur.filter(x => x !== n) : all.filter(x => cur.includes(x) || x === n);
        redraw(true);
      }));
      card.querySelector('[data-ov-chan-reset]')?.addEventListener('click', () => { m.channels = null; redraw(true); });
    });
    body.querySelector('#sdp-ov-diff').addEventListener('change', e => { o.diff.enabled = e.target.checked; redraw(); });
    body.querySelector('#sdp-ov-diff-a').addEventListener('change', e => { o.diff.a = e.target.value; redraw(true); });
    body.querySelector('#sdp-ov-diff-b').addEventListener('change', e => { o.diff.b = e.target.value; redraw(true); });
    body.querySelector('#sdp-ov-diff-ch').addEventListener('change', e => { o.diff.channel = e.target.value; redraw(); });
    body.querySelector('#sdp-ov-diff-colour').addEventListener('input', e => { o.diff.colour = e.target.value; redraw(); });
    body.querySelector('#sdp-ov-diff-fill').addEventListener('change', e => { o.diff.fill = e.target.checked; redraw(true); });
    body.querySelector('#sdp-ov-diff-pos')?.addEventListener('input', e => { o.diff.posColour = e.target.value; redraw(); });
    body.querySelector('#sdp-ov-diff-neg')?.addEventListener('input', e => { o.diff.negColour = e.target.value; redraw(); });
  }

  /** One-click overlay setups. */
  _overlayPreset(id) {
    const o = this.overlay, s = this._overlayStyle();
    if (id === 'datasets') Object.assign(o, { colourBy: 'dataset', legendGroup: true, shortNames: true });
    else Object.assign(o, { colourBy: 'orbital', legendGroup: false, shortNames: true });
    Object.assign(s, { showLegend: true, legendPosition: 'outside-right', legendColumns: 1, mirrorSpinDown: true, matchSpin: true });
    this._renderTab(); this._draw();
    showMessage(id === 'datasets' ? 'Compare datasets: one colour per dataset, dash per orbital, legend grouped.' : 'Compare orbitals: one colour per orbital, dash per dataset.', 'success');
  }

  async _loadFiles(files) {
    this.failures = [];
    const items = [];
    for (const file of files) {
      if (/\.zip$/i.test(file.name)) {
        // The PDOS Analyzer's per-atom ZIP (or any ZIP of DOS CSVs): every .csv / .txt inside is a dataset.
        try {
          const zip = await JSZip.loadAsync(await file.arrayBuffer());
          const entries = Object.values(zip.files).filter(entry => !entry.dir && /\.(csv|txt)$/i.test(entry.name) && !/(^|\/)__MACOSX\//.test(entry.name));
          if (!entries.length) this.failures.push(`${file.name} holds no CSV files`);
          for (const entry of entries) items.push({ name: entry.name.split('/').pop(), text: await entry.async('string') });
        } catch (error) { this.failures.push(`${file.name}: ${error.message}`); }
      } else items.push({ name: file.name, text: await file.text() });
    }
    this._addTables(items);
  }

  /** Add CSV tables ({ name, text }) as datasets; the # header (title, legend labels) is used when present. */
  _addTables(items) {
    for (const item of items) {
      if (this.datasets.some(dataset => dataset.filename === item.name)) continue;
      try { const view = createDatasetView(parseDosCsv(item.text, item.name)); this._data.set(view.id, { energy: view.energy, channels: view.channels }); this.datasets.push(view); } catch (error) { this.failures.push(error.message); }
    }
    if (this.activeIndex < 0 && this.datasets.length) this.activeIndex = 0;
    this._refresh();
  }

  /** Tables sent by other tools ("Send to DOS Plotter"). */
  _takePending() {
    const list = this.appState?.dosInbox;
    if (!list?.length) return;
    this.appState.dosInbox = [];
    const before = this.datasets.length;
    this.failures = [];
    this._addTables(list.map(item => ({ name: item.name.endsWith('.csv') ? item.name : `${item.name}.csv`, text: item.text })));
    const added = this.datasets.length - before;
    if (added) { this.activeIndex = before; this._refresh(); showMessage(`Opened ${added} dataset${added === 1 ? '' : 's'} sent from another tool.`, 'success'); }
    // "Send + occupation & centres" (PDOS Analyzer): same window, and the marks placed for the sent curves
    const marks = list.find(item => item.marks)?.marks;
    if (added && marks && Number.isFinite(marks.eMin) && Number.isFinite(marks.eMax) && marks.eMax > marks.eMin) {
      this._setAnalysis({ intMin: marks.eMin, intMax: marks.eMax, intEnabled: true }); this._analysisPanel?.sync?.();
      this._addAllMarks(marks.kinds === 'occ' || marks.kinds === 'centre' ? marks.kinds : 'both');
      showMessage(`Integration window ${marks.eMin} to ${marks.eMax} eV${marks.label ? ` (${marks.label})` : ''}; ${integralTerms(this.integralName).label} and band-centre texts placed — drag them where you like.`, 'info');
    }
  }
  _refresh() { const has = this.datasets.length > 0; this.container.querySelector('#sdp-empty').classList.toggle('hidden', has); this.container.querySelector('#sdp-canvas-wrap').classList.toggle('hidden', !has); this._syncHeader(); this._renderTab(); this._draw(); }
  _syncHeader() {
    const has = this.datasets.length > 0, active = this.datasets[this.activeIndex], n = this._selectedForLayout().length;
    this.container.querySelector('#sdp-title').textContent = this.layoutMode === 'overlay' && has ? (this.overlay.title || 'Overlay') : active?.name || 'DOS figure';
    this.container.querySelector('#sdp-subtitle').textContent = has ? (this.layoutMode === 'individual' ? `${this.datasets.length} dataset${this.datasets.length === 1 ? '' : 's'} · individual` : `${n} of ${this.datasets.length} datasets · ${this.layoutMode}`) : 'Upload one or more CSV files';
  }

  _selectedForLayout() { if (this.layoutMode === 'individual') return this.datasets[this.activeIndex] ? [this.datasets[this.activeIndex]] : []; const chosen = this.datasets.filter(dataset => dataset.selected); return chosen.length ? chosen : this.datasets; }
  /** Preview at the figure's true size (96 px per inch), fitted to the window or at 100 %. */
  _draw(record = true) {
    if (record) this.undo?.recordSoon(400);
    if (this.container.querySelector('#sdp-title')) this._syncHeader();
    const wrap = this.container.querySelector('#sdp-canvas-wrap'); if (!wrap || wrap.classList.contains('hidden')) return;
    const canvas = this.container.querySelector('#sdp-canvas'); const datasets = this._selectedForLayout(); if (!datasets.length) return;
    const fs = this._figureStyle(), plan = exportPixelPlan(fs);
    const availW = Math.max(200, wrap.clientWidth - 32 - 60), availH = Math.max(200, wrap.clientHeight - 40);   // 60 px: the tool rail
    const zoom = fs.previewFit !== false ? Math.min(availW / plan.cssWidth, availH / plan.cssHeight) : 1;
    const dpr = Math.min(devicePixelRatio || 1, 2); const cw = plan.cssWidth * zoom, ch = plan.cssHeight * zoom;
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); canvas.style.width = `${cw}px`; canvas.style.height = `${ch}px`;
    wrap.classList.toggle('actual', fs.previewFit === false);
    const ctx = canvas.getContext('2d'); ctx.scale(dpr * zoom, dpr * zoom);
    this._zoom = zoom;
    const panels = this._renderFigure(ctx, plan.cssWidth, plan.cssHeight, datasets, this.layoutMode, { preview: true });
    const oldPanels = this._panels; this._panels = panels; this._retarget?.(oldPanels);
    if (this._cross && panels?.length) this._drawCrosshair(ctx, panels);
    this._drawToolOverlay?.(ctx);
    const g = panels?.[0];
    this._geom = g && !g.rot ? { left: g.left * zoom, right: g.right * zoom, top: g.top * zoom, bottom: g.bottom * zoom, xMin: g.xMin, xMax: g.xMax } : null;
    this.container.querySelector('#sdp-size-badge').textContent = `${(plan.widthIn * 2.54).toFixed(1)} × ${(plan.heightIn * 2.54).toFixed(1)} cm · ${Math.round(zoom * 100)} %`;
    this.container.querySelector('#sdp-fit')?.classList.toggle('active', fs.previewFit !== false); this.container.querySelector('#sdp-actual')?.classList.toggle('active', fs.previewFit === false);
    this._analysisPanel?.setResults(this._computeAnalysis());
    if (this._analysisPanel) this._renderMarkValues();
  }

  /** Analysis settings in the form the renderer wants. */
  _renderAnalysis(style) { const a = pickDosAnalysisSettings(style); return { ...a, smoothing: isSmoothing(a) }; }

  /**
   * Draw the figure for the current layout into any 2D context (canvas or VectorContext).
   * Returns the panels' geometry (for the preview's hover, drag and crosshair).
   */
  _renderFigure(ctx, width, height, datasets, mode, { preview = false } = {}) {
    if (!datasets.length) return [];
    const fs = mode === 'overlay' ? this._overlayStyle() : mode === 'individual' ? datasets[0].style : this._panelStyle(datasets[0]);
    ctx.save(); ctx.clearRect?.(0, 0, width, height);
    if (fs.background !== 'transparent') { ctx.fillStyle = fs.background === 'dark' ? '#08111b' : '#ffffff'; ctx.fillRect(0, 0, width, height); }
    ctx.restore();
    const common = { preview, hoverKey: preview ? this._hoverKey : null };
    if (mode === 'overlay' || mode === 'individual' || datasets.length === 1) {
      const style = mode === 'overlay' ? fs : mode === 'individual' ? datasets[0].style : this._panelStyle(datasets[0]);
      const prep = this._prepare(datasets, style, mode === 'overlay' ? 'overlay' : 'panel');
      this._refreshLinks(style, prep, mode === 'overlay' ? this._overlayNames(datasets) : null, datasets);
      const g = renderDosPanel(ctx, width, height, { ...common, style, prep, title: mode === 'overlay' ? this.overlay.title : datasets[0].name, analysis: this._renderAnalysis(style), cumulative: this._cumulativeFor(style, datasets) });
      return [{ ...g, offsetX: 0, offsetY: 0, style }];
    }
    if (mode === 'multipanel') {
      const cols = Math.ceil(Math.sqrt(datasets.length)), rows = Math.ceil(datasets.length / cols), w = width / cols, h = height / rows;
      return datasets.map((dataset, index) => {
        const ox = (index % cols) * w, oy = Math.floor(index / cols) * h, style = this._panelStyle(dataset);
        ctx.save(); ctx.translate(ox, oy);
        const prep = this._prepare([dataset], style, 'panel'); this._refreshLinks(style, prep, null, [dataset]);
        const g = renderDosPanel(ctx, w, h, { ...common, style, prep, title: dataset.name, analysis: this._renderAnalysis(style), cumulative: this._cumulativeFor(style, [dataset]) });
        ctx.restore();
        return { ...g, offsetX: ox, offsetY: oy, style };
      });
    }
    return this._renderStacked(ctx, width, height, datasets, common);
  }

  /** Stacked panels sharing one energy axis (rows; columns when rotated), with panel letters and a chosen gap. */
  _renderStacked(ctx, width, height, datasets, common) {
    const shared = this._panelStyle(datasets[0]), rot = Boolean(shared.rotate), n = datasets.length, gap = Math.max(0, Number(shared.stackGap) || 0);
    const preps = datasets.map(d => { const st = this._panelStyle(d); return { d, st, prep: this._prepare([d], { ...st, ...this._stackShared() }, 'panel') }; });
    const es = preps.flatMap(p => p.prep.curves.flatMap(c => [c.energy[0], c.energy.at(-1)]));
    const e0 = shared.xMin === '' ? Math.min(...es) : Number(shared.xMin), e1 = shared.xMax === '' ? Math.max(...es) : Number(shared.xMax);
    const { pad, bottomBase, pw, ph } = panelPads(width, height, { ...shared, legendPosition: 'top-right' }, { legend: null, cumulative: false });
    const out = [];
    ctx.save(); ctx.fillStyle = shared.background === 'dark' ? '#e8eef5' : shared.foreground || '#17202a'; ctx.textAlign = 'center';
    ctx.font = `${shared.fontStyle} 600 ${shared.titleSize}px ${figureFontStack(shared.fontFamily)}`; fillTex(ctx, this.multi.title || 'DOS', pad.l + pw / 2, Number(shared.titleSize) + 5); ctx.restore();
    preps.forEach(({ d, st, prep }, k) => {
      this._refreshLinks(st, prep, null, [d]);
      const style = { ...st, ...this._stackShared(), xMin: e0, xMax: e1, legendPosition: ['outside-right', 'outside-bottom'].includes(st.legendPosition) ? 'top-right' : st.legendPosition };
      const size = ((rot ? pw : ph) - gap * (n - 1)) / n;
      const box = rot ? { pad: { l: pad.l + k * (size + gap), t: pad.t, r: 0, b: 0 }, pw: size, ph, bottomBase } : { pad: { l: pad.l, t: pad.t + k * (size + gap), r: 0, b: 0 }, pw, ph: size, bottomBase };
      const last = rot ? k === 0 : k === n - 1;
      const g = renderDosPanel(ctx, width, height, {
        ...common, style, prep, box, title: '', analysis: this._renderAnalysis(style),
        ranges: { ...panelRanges(style, prep), e0, e1 },
        decor: { title: false, energyTicks: last, energyLabel: rot ? k === 0 : last, dosLabel: rot, skipLastDosTick: rot ? k < n - 1 : k > 0, letter: shared.panelLetters ? panelLetter(k, shared.letterStyle) : '' },
      });
      out.push({ ...g, offsetX: 0, offsetY: 0, style, dataset: d });
    });
    if (!rot) { // one DOS axis title for the whole stack
      ctx.save(); ctx.fillStyle = shared.background === 'dark' ? '#e8eef5' : shared.foreground || '#17202a'; ctx.textAlign = 'center';
      // place it a fixed distance (axisTitleGap) left of the widest DOS number of the panels
      ctx.font = `${shared.fontStyle} ${shared.fontWeight} ${shared.tickLabelSize}px ${figureFontStack(shared.fontFamily)}`;
      let labelW = 0;
      if (!shared.hideYValues) for (const g of out) { const n = Math.max(1, Number(g.style.yTickCount) || 1), d = tickDecimals(g.ranges.d0, g.ranges.d1, n, g.style.yDecimals); for (let i = 0; i <= n; i += 1) labelW = Math.max(labelW, ctx.measureText((g.ranges.d0 + (g.ranges.d1 - g.ranges.d0) * i / n).toFixed(d)).width); }
      const st0 = out[0]?.style || shared, m = st0.yShowMajorTicks === false ? 0 : Math.max(0, Number(st0.yMajorTickLength) || 0), tickOut = st0.yTickDirection === 'in' ? 0 : st0.yTickDirection === 'in-out' ? m / 2 : m;
      const axisT = Number(shared.axisTitleSize) || 13, gap = Number.isFinite(Number(shared.axisTitleGap)) && shared.axisTitleGap !== '' ? Number(shared.axisTitleGap) : 6;
      const x = Math.max(axisT * 0.85, pad.l - tickOut - (shared.hideYValues ? 0 : 5 + labelW) - gap - axisT * 0.25);
      ctx.font = `${shared.fontStyle} ${shared.fontWeight} ${shared.axisTitleSize}px ${figureFontStack(shared.fontFamily)}`; ctx.translate(x, pad.t + ph / 2); ctx.rotate(-Math.PI / 2); fillTex(ctx, shared.yLabel, 0, 0); ctx.restore();
    }
    return out;
  }
  /** Energy-axis settings shared by every stacked panel (kept in the figure style). */
  _stackShared() { const m = this.multi.style; return Object.fromEntries(STACK_KEYS.map(k => [k, m[k]])); }

  _cumulativeFor(style, datasets) { return pickDosAnalysisSettings(style).showCumulative ? this._cumulativeCurves(datasets) : []; }

  /**
   * The curves of one panel, ready to draw: energy, values, colour, dash, width, opacity, legend text, fill, baseline.
   * Per curve: scale ×n and offset (Data tab). Overlay: each dataset shifted / scaled / normalised / stacked and coloured by the overlay setup.
   */
  _prepare(datasets, style, kind) {
    const analysis = pickDosAnalysisSettings(style);
    const fillOf = st => ({ enabled: Boolean(st.fillEnabled), color: st.fillColor || st.color, opacity: fillOpacity(st.fillOpacity), rangeEnabled: st.fillRangeEnabled, xMin: st.fillXMin, xMax: st.fillXMax });
    const finish = (c, look, extra = {}) => {
      const st = c.style, sc = Number(st.scale) || 1, off = (Number(st.offset) || 0) + (extra.offset || 0);
      const tag = sc !== 1 ? ` ×${+sc.toFixed(3)}` : '';
      const map = v => v * sc + off;
      const curve = {
        key: extra.key || `${c.dataset.id}|${c.name}`, name: c.name, energy: c.dataset.energy, values: c.values.map(map), raw: c.raw.map(map),
        color: look.color, lineStyle: look.lineStyle, width: Number(st.width) > 0 ? Number(st.width) : null, opacity: Number.isFinite(Number(st.opacity)) ? Math.max(0.05, Math.min(1, Number(st.opacity))) : 1,
        inLegend: st.inLegend !== false, z: Number(st.z) || 0, fill: { ...fillOf(st), ...(extra.fill || {}) }, baseline: off, base: c.base, isTotal: c.isTotal, synthetic: c.synthetic, dataset: c.dataset, source: c.raw,
      };
      curve.legend = `${extra.prefix || ''}${st.label}${tag}`; curve.legendPlain = `${extra.plainPrefix || ''}${st.label}${tag}`; curve.legendFull = `${extra.fullPrefix ?? extra.plainPrefix ?? ''}${st.label}${tag}`;
      curve.shade = !off && isShaded(analysis.shadeTarget, curve);
      return curve;
    };
    if (kind !== 'overlay') {
      const curves = buildDosCurves(datasets, style).map(c => finish(c, { color: c.style.color, lineStyle: c.style.lineStyle }));
      return { curves, baselines: [...new Set(curves.map(c => c.baseline).filter(Boolean))], entries: curves.map(curve => ({ curve, text: curve.legend })) };
    }
    const o = this.overlay, list = this._overlayOrder(datasets), short = shortDatasetNames(list.map(d => d.name));
    const palette = DOS_PALETTES[style.palette] || DOS_PALETTES.scientific;
    const orbitals = [], curves = [], entries = [], baselines = [], names = {};
    list.forEach((d, k) => {
      const m = { ...defaultMember(), ...(o.members[d.id] || {}) }, od = overlayDataset(d, m);
      const sc = Number(m.scale) || 1;
      const fullName = m.legendName || (o.shortNames ? short[k] : d.name), shown = m.legendName ? fullName : clipName(fullName, style.legendMaxChars);
      const tail = `${sc !== 1 ? ` ×${+sc.toFixed(3)}` : ''}${m.normalise === 'peak' ? ' (norm.)' : m.normalise === 'atoms' ? ' /atom' : ''}`;
      const plain = `${shown}${tail}`, fullPlain = `${d.name}${tail}`;
      names[d.id] = shown;
      const off = (Number(o.stackStep) || 0) * k; if (off) baselines.push(off);
      const cs = buildDosCurves([od], style);
      if (o.legendGroup && cs.length) entries.push({ header: true, text: texLiteral(plain), full: fullPlain });
      cs.forEach(c => {
        if (!orbitals.includes(c.base)) orbitals.push(c.base);
        const look = c.synthetic ? { color: c.style.color, lineStyle: c.style.lineStyle } : overlayLook(o.colourBy, { palette, datasetIndex: k, orbitalIndex: orbitals.indexOf(c.base), own: c.style });
        const fill = {}; if (o.colourBy !== 'own' && !c.style.fillColor) fill.color = look.color; if (m.fillOpacity !== null && m.fillOpacity !== undefined && m.fillOpacity !== '') fill.opacity = fillOpacity(m.fillOpacity);
        const curve = finish(c, look, { key: `${d.id}|${c.name}`, offset: off, fill, prefix: o.legendGroup ? '' : `${texLiteral(plain)} · `, plainPrefix: o.legendGroup ? '' : `${plain} · `, fullPrefix: `${fullPlain} · ` });
        curves.push(curve); entries.push({ curve, text: curve.legend, indent: o.legendGroup });
      });
    });
    const diff = this._overlayDifference(list, style, names); if (diff) { curves.push(diff); entries.push({ curve: diff, text: diff.legend }); }
    return { curves, baselines, entries };
  }

  /** A − B for the chosen curve, after each dataset's shift and scale; B interpolated onto A's energies. */
  _overlayDifference(list, style, names) {
    const dset = this.overlay.diff; if (!dset.enabled) return null;
    const A = list.find(d => d.id === dset.a), B = list.find(d => d.id === dset.b), ch = dset.channel;
    if (!A || !B || A === B || !(ch in A.channels) || !(ch in B.channels)) return null;
    const scaled = d => { const m = { ...defaultMember(), ...(this.overlay.members[d.id] || {}) }; const od = overlayDataset(d, m); const f = od.overlayFactor; return { energy: od.energy, values: d.channels[ch].map(v => v * f) }; };
    const down = /_down$/i.test(ch), conv = v => (down && style.matchSpin !== false ? Math.abs(v) : v), sign = down && style.mirrorSpinDown ? -1 : 1;
    const a = scaled(A), b = scaled(B), r = datasetDifference(a.energy, a.values.map(conv), b.energy, b.values.map(conv));
    if (r.energy.length < 2) return null;
    const analysis = pickDosAnalysisSettings(style);
    const chLabel = A.channelStyles[ch]?.label || ch;
    return { key: 'diff', name: 'diff', energy: r.energy, values: smoothCached(r.energy, r.values, analysis).map(v => sign * v), raw: r.values.map(v => sign * v), color: dset.colour, lineStyle: 'solid', width: null, opacity: 1, inLegend: true, z: 1000, legend: `${texLiteral(names[A.id])} − ${texLiteral(names[B.id])} · ${chLabel}`, legendPlain: `${names[A.id]} − ${names[B.id]} · ${chLabel}`, fill: { enabled: false }, diffFill: dset.fill ? { pos: dset.posColour, neg: dset.negColour } : null, baseline: 0, base: 'diff', isTotal: false, synthetic: false, shade: false, dataset: { name: 'A − B', energy: r.energy } };
  }

  // ── preview interactions: hover, crosshair, drag (legend, text, arrows), click to place ────────────────
  /** Screen point (in figure px) → the panel under it and its energy / DOS there. */
  _locate(x, y) {
    for (const g of this._panels || []) {
      const lx = x - g.offsetX, ly = y - g.offsetY;
      if (lx < g.left || lx > g.right || ly < g.top || ly > g.bottom) continue;
      const R = g.ranges, e = g.rot ? R.e1 - (ly - g.top) / g.ph * (R.e1 - R.e0) : R.e0 + (lx - g.left) / g.pw * (R.e1 - R.e0);
      const d = g.rot ? R.d0 + (lx - g.left) / g.pw * (R.d1 - R.d0) : R.d1 - (ly - g.top) / g.ph * (R.d1 - R.d0);
      return { g, e, d, lx, ly };
    }
    return null;
  }
  _pointer(event) { const r = this.container.querySelector('#sdp-canvas').getBoundingClientRect(), z = this._zoom || 1; return { x: (event.clientX - r.left) / z, y: (event.clientY - r.top) / z }; }
  _nearestCurve(hit) {
    const { g, e } = hit; let best = 8 / (this._zoom || 1) + 4, key = null, value = null, label = '';
    for (const c of g.curves) {
      const E = c.energy; if (!E.length || e < E[0] || e > E.at(-1)) continue;
      let lo = 0, hi = E.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (E[mid] < e) lo = mid; else hi = mid; }
      const t = E[hi] === E[lo] ? 0 : (e - E[lo]) / (E[hi] - E[lo]), v = c.values[lo] + t * (c.values[hi] - c.values[lo]);
      const [sx, sy] = g.P(e, v), dist = Math.hypot(sx - hit.lx, sy - hit.ly);
      if (dist < best) { best = dist; key = c.key; value = v; label = c.legendFull || c.legendPlain || c.name; }
    }
    return { key, value, label };
  }
  _hover(event) {
    if (this._drag) return;
    const { x, y } = this._pointer(event);
    const g0 = (this._panels || []).find(g => (g.legendHits || []).some(b => x - g.offsetX >= b.x && x - g.offsetX <= b.x + b.w && y - g.offsetY >= b.y && y - g.offsetY <= b.y + b.h));
    const lh = g0 ? g0.legendHits.find(b => x - g0.offsetX >= b.x && x - g0.offsetX <= b.x + b.w && y - g0.offsetY >= b.y && y - g0.offsetY <= b.y + b.h) : null;
    let key = lh ? lh.key : null;
    const hit = this._locate(x, y); let near = null;
    if (hit) near = this._nearestCurve(hit);
    if (!key && near) key = near.key;
    this._crossAt = hit ? { ...hit, near } : null;
    const canvas = this.container.querySelector('#sdp-canvas');
    canvas.style.cursor = this._toolCursor(x, y, Boolean(hit));
    const tip = lh?.full || ''; if (canvas.title !== tip) canvas.title = tip;   // full legend name on hover
    if (key !== this._hoverKey || this._cross) { this._hoverKey = key; this._draw(false); }
  }
  _drawCrosshair(ctx, panels) {
    const c = this._crossAt; if (!c) return;
    const g = c.g, st = g.style, fg = st.background === 'dark' ? '#e8eef5' : '#17202a';
    ctx.save(); ctx.translate(g.offsetX, g.offsetY); ctx.strokeStyle = fg; ctx.globalAlpha = 0.5; ctx.lineWidth = 0.75; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(c.lx, g.top); ctx.lineTo(c.lx, g.bottom); ctx.moveTo(g.left, c.ly); ctx.lineTo(g.right, c.ly); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    const lines = [`E = ${c.e.toFixed(3)} eV`, `DOS = ${c.d.toFixed(3)}`]; if (c.near?.key) lines.push(`${c.near.label}: ${c.near.value.toFixed(3)}`);
    ctx.font = '11px Inter, Arial, sans-serif'; const w = Math.max(...lines.map(t => ctx.measureText(t).width)) + 12, h = lines.length * 14 + 8;
    let bx = c.lx + 12, by = c.ly + 12; if (bx + w > g.right) bx = c.lx - w - 12; if (by + h > g.bottom) by = c.ly - h - 12;
    ctx.fillStyle = 'rgba(20,28,38,.88)'; ctx.fillRect(bx, by, w, h); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; lines.forEach((t, i) => ctx.fillText(t, bx + 6, by + 16 + i * 14));
    ctx.restore(); void panels;
  }

  /** Raw integrated total DOS (from the bottom of the grid) for each dataset in a panel. */
  _cumulativeCurves(datasets) { return datasets.map(dataset => ({ energy: dataset.energy, values: cumulativeIntegral(dataset.energy, totalCurve(dataset.energy, dataset.channels).values) })); }

  /** A PNG canvas at width × DPI pixels, laid out at true size (96 px/in) and scaled, so text keeps its size at any DPI. */
  _pngCanvas(style, datasets, mode) {
    const plan = exportPixelPlan(style), canvas = document.createElement('canvas');
    if (plan.pixelWidth * plan.pixelHeight > 64e6) throw new Error('That size and DPI exceed 64 megapixels: lower the DPI.');
    canvas.width = plan.pixelWidth; canvas.height = plan.pixelHeight;
    const ctx = canvas.getContext('2d'); ctx.scale(plan.pixelWidth / plan.cssWidth, plan.pixelHeight / plan.cssHeight);
    this._renderFigure(ctx, plan.cssWidth, plan.cssHeight, datasets, mode);
    return canvas;
  }
  _vector() { const fs = this._figureStyle(), plan = exportPixelPlan(fs), vc = new VectorContext(plan.cssWidth, plan.cssHeight); this._renderFigure(vc, plan.cssWidth, plan.cssHeight, this._selectedForLayout(), this.layoutMode); return { vc, plan }; }

  _exportCanvas() { return this._pngCanvas(this._figureStyle(), this._selectedForLayout(), this.layoutMode); }
  _exportName(ext) { const base = this.layoutMode === 'overlay' ? (this.overlay.title || 'dos_overlay') : this.layoutMode === 'stacked' ? (this.multi.title || 'dos_stacked') : (this.datasets[this.activeIndex]?.name || 'dos_plot'); return `${base.replace(/[^\w.-]+/g, '_')}.${ext}`; }
  async _exportPng() {
    try { const fs = this._figureStyle(); const blob = await new Promise(r => this._exportCanvas().toBlob(r, 'image/png')); downloadBlob(await withPngDpi(blob, exportPixelPlan(fs).dpi), this._exportName('png')); }
    catch (error) { showMessage(error.message, 'error'); }
  }
  _exportTiff() {
    try {
      const fs = this._figureStyle(), cv = this._exportCanvas(), img = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
      const out = encodeTiff(img.data, cv.width, cv.height, { dpi: exportPixelPlan(fs).dpi, alpha: fs.background === 'transparent' });
      downloadBlob(out instanceof Blob ? out : new Blob([out], { type: 'image/tiff' }), this._exportName('tif'));
    } catch (error) { showMessage(error.message, 'error'); }
  }
  _exportSvg() { downloadBlob(new Blob([this._buildSvg()], { type: 'image/svg+xml' }), this._exportName('svg')); }
  async _exportPdf() {
    try { const { vc, plan } = this._vector(); const pdf = await vc.toPDF({ widthPt: plan.cssWidth * 0.75, heightPt: plan.cssHeight * 0.75, title: this._exportName('pdf') }); downloadBlob(pdf instanceof Blob ? pdf : new Blob([pdf], { type: 'application/pdf' }), this._exportName('pdf')); }
    catch (error) { showMessage(`Could not write the PDF: ${error.message}`, 'error'); }
  }
  _exportPlotted() {
    const curves = (this._panels || []).flatMap(g => g.curves || []);
    if (!curves.length) { showMessage('Nothing is plotted yet.', 'warning'); return; }
    downloadBlob(new Blob([plottedCurvesCsv(curves, { title: this._exportName('csv').replace(/\.csv$/, ''), notes: this._markNotes() })], { type: 'text/csv' }), this._exportName('csv').replace(/\.csv$/, '_plotted.csv'));
  }
  /** Send the figure to the Figure Maker with its plotted data (source data) and the project (Edit in DOS Plotter). */
  _sendToFigure() {
    const svg = this._buildSvg(), curves = (this._panels || []).flatMap(g => g.curves || []), base = this._exportName('csv').replace(/\.csv$/, '');
    sendToFigureMaker({ name: 'DOS plot', svg, data: curves.length ? [{ name: `${base}_plotted.csv`, text: plottedCurvesCsv(curves, { title: base, notes: this._markNotes() }) }] : [],
      source: { tool: 'dos', key: 'dos', label: 'DOS Plotter', page: 'scientific-dos-plotter', project: this._projectText() } });
  }
  _projectText() { return this.datasets.length ? buildProject('dos-plotter', { layoutMode: this.layoutMode, activeIndex: this.activeIndex, overlay: clone(this.overlay), multi: clone(this.multi), datasets: clone(this.datasets) }) : ''; }
  /** Opened from the Figure Maker ("Edit in DOS Plotter"): load the graph's project and offer to send it back. */
  openFromFigure(edit) { this._openProject(edit.project, null); figureEditBar(this.container, { label: 'DOS Plotter', name: edit.name, onSend: () => this._sendToFigure() }); }
  _buildSvg() { const { vc, plan } = this._vector(); return vc.toSVG({ widthPt: plan.cssWidth * 0.75, heightPt: plan.cssHeight * 0.75, title: this._exportName('svg') }); }
  async _exportZip() { const zip = new JSZip(); for (const dataset of this.datasets.filter(item => item.selected)) { const canvas = this._pngCanvas(dataset.style, [dataset], 'individual'); const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png')); zip.file(`${dataset.name.replace(/\W+/g, '_')}.png`, blob); } const active=this.datasets[this.activeIndex]||this.datasets[0];const entries=Object.entries(active.channelStyles);const policy={byName:Object.fromEntries(entries.map(([name,channelStyle])=>[name,{...channelStyle}])),byIndex:entries.map(([,channelStyle])=>({...channelStyle}))};zip.file('style_template.json', serializeDosTemplate('Exported DOS style',active.style,policy)); downloadBlob(await zip.generateAsync({ type: 'blob' }), 'scientific_dos_plots.zip'); }
  _loadTemplates() { try { const value = JSON.parse(localStorage.getItem(TEMPLATE_KEY) || '[]'); return Array.isArray(value) ? value.map(template => ({ ...template, style: { ...defaultDosStyle(), ...template.style } })) : []; } catch { return []; } }
  _saveTemplates() { localStorage.setItem(TEMPLATE_KEY, JSON.stringify(this.templates)); }
  _setupSplitter() { const splitter = this.container.querySelector('#sdp-splitter'); const side = this.container.querySelector('.sdp-sidebar'); const layout = this.container.querySelector('.sdp-layout'); splitter.addEventListener('pointerdown', event => { splitter.setPointerCapture(event.pointerId); const move = e => { const rect = layout.getBoundingClientRect(); side.style.width = `${Math.max(320, Math.min(rect.width * .55, e.clientX - rect.left))}px`; }; splitter.addEventListener('pointermove', move); splitter.addEventListener('pointerup', () => splitter.removeEventListener('pointermove', move), { once: true }); }); }
  destroy() { this._detachDrag?.(); this._detachPan?.(); this._unbindTools?.(); this._unbindKeys?.(); this._ro?.disconnect(); window.removeEventListener('theme-changed', this._onTheme); }
}

Object.assign(ScientificDosPlotterPage.prototype, plotTools);
