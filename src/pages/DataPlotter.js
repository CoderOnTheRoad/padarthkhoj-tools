// ─────────────────────────────────────────────────────────────────────────────
// Data Plotter — an Origin-style workbook + graph for any x–y data.
//   Worksheet: columns with long name, units, role (X, Y, yEr, xEr, Label, ignore), formulas (Set values).
//   Import: CSV / TSV / text (separator, header, units, comment and decimal-comma detection, live preview),
//           .xlsx sheets, and cells pasted from Excel / Origin / a text editor.
//   Graph: line, scatter, line + symbol, column, area, step; error bars; linear/log axes; second Y axis;
//          rich text labels (E_{F}, cm^{-1}, \Delta); click any part of the figure to edit it.
//   Output: journal page sizes, PNG/TIFF at any DPI, vector SVG/PDF, data as CSV/XLSX, project files, templates.
// Model: lib/plotCore.js · import: lib/dataImport.js
// ─────────────────────────────────────────────────────────────────────────────

import { DELIMITERS, colLetter, columnsToCsv, formatDate, letterIndex, parseDelimited, parsePaste, readXlsx, rowsToColumns, writeXlsx } from '../lib/dataImport.js';
import { BAND_PRESETS } from '../lib/plotBands.js';
import { EMPTY_CELL, JOURNAL_STYLES, setShortMarkup, applyJournalStyle, seriesData, PAGE_PRESETS, SERIES_TYPES, TEXT_FONTS, TEXT_STYLE_KEYS, categoryShapes, textAt, textsOf, textSlot, textSource, drawLayout, newLayout, richHtml, drawFigure, figureSizePt, findColumn, hitTest, newFigure, newSeries } from '../lib/plotCore.js';
import { figureFontStack } from '../lib/figureStyle.js';
import { paletteColours } from '../lib/figurePalettes.js';
import { showMessage } from '../lib/notify.js';
import { leanGridSheet, metricsText } from '../lib/plotStats.js';
import { alignShapes, copyShapes, moveShape, newSchematic, newShape, pasteShapes } from '../lib/plotSchematic.js';
import { suggestRecipes, recipeById } from '../lib/plotRecipes.js';
import { CODE_PRESETS, ORDER_PRESETS, codeMapText, levels, parseCodeMap, parseOrder } from '../lib/dataTransform.js';
import '../styles/dataPlotter.css';

import { STORE, PLOT_ICONS, PALETTE_PRESETS, SHORTCUTS, ROLES, esc, num, fmt, uid, opts, download, loadJSZip, invertMap, newGraph, normaliseProject, idb, newSheet, newColumn, parseBoxRowsKeep, assignRoles, TEMPLATES, FOLDS } from './dataPlotter/shared.js';
import { schematicMethods } from './dataPlotter/plotterSchematic.js';
import { recipesMethods } from './dataPlotter/plotterRecipes.js';
import { templatesMethods } from './dataPlotter/plotterTemplates.js';
import { exportMethods } from './dataPlotter/plotterExport.js';
import { analyzeMethods } from './dataPlotter/plotterAnalyze.js';
import { sheetMethods } from './dataPlotter/plotterSheet.js';
import { panelsMethods } from './dataPlotter/plotterPanels.js';
import { enableTexInputs } from '../lib/texInput.js';
import { dataPlotterTool } from '../lib/assistant/tools/dataPlotter.js';

export class DataPlotterPage {
  /** ✦ Assistant: what may be changed here, and applying the checked changes. */
  assistantSpec() { return dataPlotterTool.spec(this); }
  assistantApply(changes) { return dataPlotterTool.apply(this, changes); }
  constructor(container, appState) {
    this.container = container; this.appState = appState;
    this.sel = { kind: 'page', index: null }; this.tsel = null;
    this.axisTab = 'x'; this.tab = 'data'; this.selCols = new Set(); this.activeCol = -1;
    this.history = []; this.future = [];
    this.an = { ser: 0, from: null, to: null, model: 'gauss', expr: 'a*exp(-x/b) + c', p0: '', weights: 'none', residuals: true, pshape: 'gauss', npeaks: 2, components: true, bands: 'none', level: 95, global: false, smooth: 'sg', window: 11, order: 3, base: 'poly', border: 2, norm: 'max', prominence: 0.05, istart: '', istep: '', iend: '', imethod: 'linear', tkind: 'welch', mu: 0 };
    // sheet transforms (filter, sort, group-by, pivot, melt, code labels)
    this.tf = { cond: '', s0: '', d0: 'asc', s1: '', d1: 'asc', s2: '', d2: 'asc', g0: '', g1: '', agg: 'mean,std,count', pr: '', pc: '', pv: '', pagg: 'mean', mvar: 'variable', mval: 'value', mkeep: true, codePreset: 'metal', codeText: codeMapText(CODE_PRESETS.metal.map), mAct: '', mBy: '', mTol: 0.2, gexpr: '0.74*exp(0.58*x*y^2)', gx0: 0.7, gx1: 2, gy0: 0, gy1: 1, gnx: 300, gny: 300, gtype: 'contour' };
    this._load();
  }

  // ═══ state ═══════════════════════════════════════════════════════════════
  _load() {
    try { const p = JSON.parse(localStorage.getItem(STORE) || 'null'); if (p?.sheets?.length) { this.project = normaliseProject(p); return; } } catch { /* nothing saved */ }
    this.project = normaliseProject({ shortMarkup: false, sheets: [newSheet('Sheet1', [Object.assign(newColumn('X', []), { name: '' }), newColumn('Y', [])])] });
  }
  /** Tables handed over by other tools ("Open in Data Plotter"): a sheet and a graph each. */
  _takePending() {
    const list = this.appState?.pendingPlot; if (!list?.length) return;
    this.appState.pendingPlot = null;
    this._snap();
    list.forEach(item => {
      let r; try { r = parseDelimited(item.text, { header: 'auto' }); } catch { return; }
      if (!r.columns.length) return;
      const cols = assignRoles(r.columns.map(c => ({ ...newColumn(), ...c })));
      const sh = newSheet(String(item.name || 'Data').slice(0, 40), cols); this.project.sheets.push(sh); this.project.active = sh.id;
      const g = newGraph(sh.name); this.project.graphs.push(g); this.project.graph = g.id;
      const pc = this._colours(), xj = cols.findIndex(c => c.role === 'X');
      cols.forEach((c, j) => { if (c.role === 'Y') g.figure.series.push({ ...newSeries(sh.id, xj >= 0 ? colLetter(xj) : '', colLetter(j), g.figure.series.length, pc), type: item.type || 'line', label: c.name || colLetter(j), yerr: cols[j + 1]?.role === 'yEr' ? colLetter(j + 1) : '' }); });
      const xc = cols[xj]; g.figure.x.label = xc ? (xc.units ? `${xc.name} (${xc.units})` : xc.name || 'x') : 'x';
      g.figure.y.label = item.yLabel || (g.figure.series.length === 1 ? cols.find(c => c.role === 'Y')?.name || 'y' : 'y');
    });
    this._setFold('spectra', true);   // spectra from DOS / XRD / PDOS: the tools they need are open
    this.selCols.clear(); this.sel = { kind: 'page', index: null }; this.tsel = null;
    this._changed({ sheet: true });
    showMessage(`Opened ${list.length === 1 ? `“${list[0].name}”` : `${list.length} tables`} from the other tool.`, 'info');
  }

  /** Large projects live in IndexedDB (no 4 MB limit); read it once the page is up. */
  async _loadBig() {
    const p = await idb('get');
    if (p?.sheets?.length && (p.savedAt || 0) > (this.project.savedAt || 0)) { this.project = normaliseProject(p); this._afterRestore(); }
  }
  get sheet() { return this.project.sheets.find(s => s.id === this.project.active) || this.project.sheets[0]; }
  get graph() { return this.project.graphs.find(g => g.id === this.project.graph) || this.project.graphs[0]; }
  get fig() { return this.graph.figure; }
  _sheetById(id) { return this.project.sheets.find(s => s.id === id) || null; }
  _colours() { return paletteColours(this.fig.palette); }

  /** Record an undo step before a change. */
  _snap() {
    this.history.push(JSON.stringify(this.project));
    // keep at most 60 steps and about 60 MB of history (big sheets make big steps)
    let bytes = this.history.reduce((t, h) => t + h.length, 0);
    while (this.history.length > 60 || (bytes > 6e7 && this.history.length > 1)) bytes -= this.history.shift().length;
    this.future = []; this._undoButtons();
  }
  _undo() { if (!this.history.length) return; this.future.push(JSON.stringify(this.project)); this.project = JSON.parse(this.history.pop()); this._afterRestore(); }
  _redo() { if (!this.future.length) return; this.history.push(JSON.stringify(this.project)); this.project = JSON.parse(this.future.pop()); this._afterRestore(); }
  _afterRestore() { this.selCols.clear(); this._renderSheet(); this._graphTabs(); this._panel(); this._draw(); this._undoButtons(); this._save(); }
  _undoButtons() { const u = this.$('[data-act="undo"]'), r = this.$('[data-act="redo"]'); if (u) u.disabled = !this.history.length; if (r) r.disabled = !this.future.length; }
  _save() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(async () => {
      this.project.savedAt = Date.now();
      const lean = this._leanProject(), s = JSON.stringify(lean);
      let small = false;
      try { if (s.length < 3e6) { localStorage.setItem(STORE, s); small = true; } else localStorage.removeItem(STORE); } catch { /* storage full */ }
      const ok = await idb('put', lean);
      if (!ok && !small && !this._warnedSave) { this._warnedSave = true; showMessage('This project is too big to keep in the browser: use Save to keep it as a file.'); }
    }, 500);
  }
  /** The project as saved: formula grids without their values (computed again on load). */
  _leanProject() { return this.project.sheets.some(s => s.gridSpec) ? { ...this.project, sheets: this.project.sheets.map(leanGridSheet) } : this.project; }
  /** A change to data or figure: redraw, keep the panel in step, autosave. */
  _changed({ sheet = false, panel = true } = {}) { if (sheet) this._renderSheet(); else this._paintTags(); this._graphTabs(); if (panel) this._panel(); this._draw(); this._save(); }

  _setView(v, remember = true) {
    const split = this.$('.dp-split'); if (!split) return;
    split.dataset.view = v;
    this.container.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
    if (remember) { try { localStorage.setItem('pk-dataplotter-view', v); } catch { /* storage */ } }
    requestAnimationFrame(() => this._draw());
  }

  /** Graph tabs: one figure each (double-click to rename). */
  /** The graph bar: one dropdown of graphs (grouped by the recipe that made them), ‹ › to step, New ▾, Gallery, ⋯. */
  _graphTabs() {
    const host = this.$('[data-graphtabs]'); if (!host) return;
    const G = this.project.graphs, k = G.findIndex(g => g.id === this.graph.id), g = this.graph;
    host.innerHTML = `<button type="button" class="dp-pick" data-pick="graph" title="Choose a graph (Ctrl+PgUp / PgDn: previous / next; double-click: rename)" aria-haspopup="listbox"><span class="dp-pick-ico">${g.figure.layout ? '⊞' : g.figure.canvas ? '✎' : '📈'}</span><span class="dp-pick-name">${esc(g.name)}</span><small>${k + 1} / ${G.length}</small><span aria-hidden="true">▾</span></button>
      <button type="button" class="dp-pick-step" data-act="graph-step" data-d="-1" title="Previous graph (Ctrl+PgUp)" aria-label="Previous graph" ${G.length < 2 ? 'disabled' : ''}>‹</button><button type="button" class="dp-pick-step" data-act="graph-step" data-d="1" title="Next graph (Ctrl+PgDn)" aria-label="Next graph" ${G.length < 2 ? 'disabled' : ''}>›</button>
      ${g.recipeSpec && recipeById(g.recipeSpec.id)?.roles.length ? (() => { const stale = this._recipeStale(g); return `<button type="button" class="dp-pick-badge ${stale ? 'stale' : ''}" data-act="recipe-rebuild" title="Made by ${esc(g.recipeSpec.id)}${stale ? ': the data changed since — rebuild its graphs from the current data' : ': rebuild its graphs from the current data'}">↻ ${esc(g.recipeSpec.id.startsWith('U:') ? g.recipeSpec.id.slice(2) : g.recipeSpec.id)}${stale ? ' · data changed' : ''}</button>`; })() : ''}
      <span class="dp-pick-gap"></span>
      <button type="button" class="dp-pick-btn" data-act="new-menu" title="New graph, layout page or schematic" aria-haspopup="menu">+ New ▾</button><button type="button" class="dp-pick-btn" data-act="gallery" title="Every graph as a thumbnail: open one, or export the ones you pick">▦ Gallery</button><button type="button" class="dp-pick-btn" data-act="graph-menu" title="Rename, duplicate or delete this graph" aria-label="Graph actions">⋯</button>`;
    host.querySelector('[data-pick="graph"]').addEventListener('dblclick', () => this._renameGraph());
  }
  /** Sheets in dropdown order: each data sheet followed by the sheets recipes computed from it. */
  _sheetOrder() {
    const S = this.project.sheets, top = S.filter(x => !x.fromRecipe || !S.some(y => y.id === x.fromSheet)), out = [];
    top.forEach(t => { out.push(t); S.filter(x => x.fromRecipe && x.fromSheet === t.id).forEach(x => out.push(x)); });
    return out;
  }
  _openPick(btn) {
    if (btn.dataset.pick === 'graph') return this._picker(btn, this._graphEntries(), this.graph.id, id => this._goGraph(id));
    const show = this.project.showComputed, cur = this.sheet.id, S = this.project.sheets;
    const entries = this._sheetOrder().filter(x => !x.fromRecipe || show || x.id === cur).map(x => ({ id: x.id, label: x.name, icon: x.fromRecipe ? '↳' : '▤', indent: Boolean(x.fromRecipe && S.some(y => y.id === x.fromSheet)), hint: `${this._rows(x)} rows` }));
    const n = S.filter(x => x.fromRecipe).length;
    return this._picker(btn, entries, cur, id => { this.project.active = id; this.selCols.clear(); this.activeCol = -1; this._renderSheet(); this._panel(); this._save(); },
      n ? [{ label: `Show computed sheets (${n})`, check: Boolean(show), run: () => { this.project.showComputed = !show; this._renderSheet(); this._save(); } }] : []);
  }
  _renameGraph() {
    const g = this.graph, name = prompt('Graph name', g.name);
    if (name && name.trim()) { this._snap(); g.name = name.trim().slice(0, 40); this._graphTabs(); this._save(); }
  }
  _goGraph(id) { if (!id || !this.project.graphs.some(g => g.id === id)) return; this.project.graph = id; this.sel = { kind: 'page', index: null }; this._graphTabs(); this._paintTags(); this._panel(); this._draw(); this._save(); }
  /** Graphs for the dropdown: ones a recipe made are grouped under it; layouts ⊞ and schematics ✎ marked. */
  _graphEntries() {
    const out = [], done = new Set(), icon = g => (g.figure.layout ? '⊞' : g.figure.canvas ? '✎' : '');
    this.project.graphs.forEach(g => {
      const gr = g.recipeSpec?.group;
      if (!gr) { out.push({ id: g.id, label: g.name, icon: icon(g) }); return; }
      if (done.has(gr)) return; done.add(gr);
      const sp = g.recipeSpec, src = sp.sheets?.filter(Boolean).map(x => this._sheetById(x.id)?.name || x.name).join(', ');
      out.push({ head: `${sp.id} · ${recipeById(sp.id)?.name || ''}${src ? ` — ${src}` : ''}` });
      this.project.graphs.filter(x => x.recipeSpec?.group === gr).forEach(x => out.push({ id: x.id, label: x.name, icon: icon(x), indent: true }));
    });
    return out;
  }
  /**
   * A dropdown list under an element: entries { head } or { id, label, icon, indent, hint }; a search box when the
   * list is long; arrow keys / Enter / Esc. footer: extra rows { label, run, check }.
   */
  _picker(anchor, entries, current, onPick, footer = []) {
    document.querySelector('.dp-picker')?.remove();
    const m = document.createElement('div'), long = entries.filter(e => e.id).length > 8;
    m.className = 'dp-picker'; m.setAttribute('role', 'listbox');
    const draw = q => {
      const t = (q || '').toLowerCase(), keep = entries;
      const rows = [];
      keep.forEach((e, k) => {
        if (e.head !== undefined) { const kids = []; for (let j = k + 1; j < keep.length && keep[j].head === undefined && keep[j].indent; j++) kids.push(keep[j]); if (!t || kids.some(x => x.label.toLowerCase().includes(t)) || e.head.toLowerCase().includes(t)) rows.push(`<div class="dp-picker-h">${esc(e.head)}</div>`); return; }
        if (t && !e.label.toLowerCase().includes(t) && !(e.hint || '').toLowerCase().includes(t)) return;
        rows.push(`<button type="button" role="option" class="${e.id === current ? 'on' : ''}${e.indent ? ' in' : ''}" data-id="${e.id}" aria-selected="${e.id === current}"><span class="dp-picker-ico">${e.icon || ''}</span><span>${esc(e.label)}</span>${e.hint ? `<small>${esc(e.hint)}</small>` : ''}</button>`);
      });
      m.querySelector('[data-list]').innerHTML = rows.join('') || '<p class="dp-hint">Nothing matches.</p>';
    };
    m.innerHTML = `${long ? '<input type="search" class="dp-picker-q" placeholder="Search…" aria-label="Search">' : ''}<div data-list class="dp-picker-list"></div>${footer.length ? `<div class="dp-picker-foot">${footer.map((f, k) => `<button type="button" data-foot="${k}">${f.check !== undefined ? `<span class="dp-picker-ico">${f.check ? '☑' : '☐'}</span>` : ''}${esc(f.label)}</button>`).join('')}</div>` : ''}`;
    document.body.appendChild(m); draw('');
    const r = anchor.getBoundingClientRect(), vh = window.innerHeight || 800;
    m.style.left = `${Math.max(4, r.left)}px`; m.style.top = `${Math.min(r.bottom + 4, vh - 120)}px`; m.style.maxHeight = `${Math.max(160, vh - r.bottom - 16)}px`; m.style.minWidth = `${Math.max(240, r.width)}px`;
    const close = () => { m.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', keys, true); };
    const outside = e => { if (!m.contains(e.target) && e.target !== anchor) close(); };
    const opts2 = () => [...m.querySelectorAll('[data-id], [data-foot]')];
    const keys = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus?.(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const b = opts2(), i = b.indexOf(document.activeElement), j = i < 0 ? (e.key === 'ArrowDown' ? 0 : b.length - 1) : (i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length; b[j]?.focus(); }
      if (e.key === 'Enter' && document.activeElement?.classList.contains('dp-picker-q')) { e.preventDefault(); m.querySelector('[data-id]')?.click(); }
    };
    m.addEventListener('input', e => { if (e.target.classList.contains('dp-picker-q')) draw(e.target.value); });
    m.addEventListener('click', e => {
      const b = e.target.closest('[data-id]'); if (b) { close(); onPick(b.dataset.id); return; }
      const f = e.target.closest('[data-foot]'); if (f) { close(); footer[Number(f.dataset.foot)].run(); }
    });
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', keys, true); (m.querySelector('.dp-picker-q') || m.querySelector('[data-id].on') || m.querySelector('[data-id]'))?.focus({ preventScroll: true }); m.querySelector('[data-id].on')?.scrollIntoView({ block: 'nearest' }); }, 0);
    return m;
  }
  _deleteGraph(id) {
    if (this.project.graphs.length < 2) return;
    const g = this.project.graphs.find(x => x.id === id);
    if (g.figure.series.length && !confirm(`Delete the graph “${g.name}”? (The data stays in its sheet.)`)) return;
    this._snap();
    this.project.graphs = this.project.graphs.filter(x => x.id !== id);
    this.project.graphs.forEach(x => { if (x.figure.layout) x.figure.layout.cells = x.figure.layout.cells.filter(c => c !== id); });
    if (this.project.graph === id) this.project.graph = this.project.graphs[0].id;
    this.sel = { kind: 'page', index: null }; this.tsel = null;
    this._changed();
  }

  $(s) { return this.container.querySelector(s); }

  // ═══ page ════════════════════════════════════════════════════════════════
  render() {
    enableTexInputs('.dp-layout, .dp-modal, .dp-tedit, .dp-menu');   // LaTeX-style typing help in every label field
    this._syncUserRecipes();
    const ico = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
    const plotBtn = (t, p) => `<button type="button" class="dp-tb dp-plot" data-plot="${t}" title="Plot the selected columns as ${SERIES_TYPES[t]}">${ico(p)}<span>${SERIES_TYPES[t]}</span></button>`;
    this.container.innerHTML = `<div class="dp-layout">
      <div class="dp-main">
        <div class="dp-toolbar" role="toolbar" aria-label="Data Plotter">
          <label class="dp-tb" title="Import CSV, TSV, text or Excel (.xlsx) files">${ico('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/>')}<span>Import</span><input type="file" data-import multiple accept=".csv,.tsv,.txt,.dat,.xy,.out,.prn,.xlsx,text/plain,text/csv" hidden></label>
          <button type="button" class="dp-tb" data-act="paste" title="Paste cells copied from Excel, Origin or a text file (or press Ctrl/⌘+V on the sheet)">${ico('<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3.5h6v1M9 11h6M9 15h4"/>')}<span>Paste</span></button>
          <i class="dp-sep"></i>
          <button type="button" class="dp-tb" data-act="add-col" title="Add a column">${ico('<path d="M12 5v14M5 12h14"/>')}<span>Column</span></button>
          <button type="button" class="dp-tb" data-act="add-sheet" title="Add a sheet">${ico('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M9 4v16"/>')}<span>Sheet</span></button>
          <i class="dp-sep"></i>
          ${plotBtn('line', PLOT_ICONS.line)}${plotBtn('scatter', PLOT_ICONS.scatter)}${plotBtn('linesym', PLOT_ICONS.linesym)}${plotBtn('column', PLOT_ICONS.column)}
          <button type="button" class="dp-tb" data-act="plot-menu" aria-haspopup="menu" title="Every plot type, and Plot setup to choose the columns yourself">${ico('<path d="M4 6h16M4 12h16M4 18h10"/>')}<span>More plots ▾</span></button>
          <button type="button" class="dp-tb" data-act="recipes" title="Figure recipes: finished multi-panel figures (parity plots, profiles, heat maps, bars, descriptor maps) from your columns in one click">${ico('<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><path d="M14 18.5l2 2 4-5"/>')}<span>Recipes</span></button>
          <i class="dp-sep"></i>
          <button type="button" class="dp-tb dp-icon" data-act="undo" title="Undo (Ctrl/⌘+Z)" aria-label="Undo" disabled>${ico('<path d="M9 14L4 9l5-5"/><path d="M4.5 9H14a5.5 5.5 0 0 1 0 11h-3"/>')}</button>
          <button type="button" class="dp-tb dp-icon" data-act="redo" title="Redo (Ctrl/⌘+Shift+Z)" aria-label="Redo" disabled>${ico('<path d="M15 14l5-5-5-5"/><path d="M19.5 9H10a5.5 5.5 0 0 0 0 11h3"/>')}</button>
          <i class="dp-sep"></i>
          <button type="button" class="dp-tb dp-icon" data-act="zoom" title="Zoom: drag a box on the plot" aria-label="Zoom box">${ico('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M8 10.5h5M10.5 8v5"/>')}</button>
          <button type="button" class="dp-tb dp-icon" data-act="rescale" title="Rescale: show all the data" aria-label="Rescale">${ico('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}</button>
          <span class="dp-grow"></span>
          <div class="dp-views" role="group" aria-label="Show">${[['sheet', 'Sheet only', '<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M4 10h16M4 14.5h16M10 5v14"/>'], ['both', 'Sheet and graph', '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M11 5v14"/>'], ['graph', 'Graph only', '<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M7 15l3-4 3 2 4-5"/>']].map(([k, l, p]) => `<button type="button" class="dp-tb dp-icon" data-view="${k}" title="${l}" aria-label="${l}">${ico(p)}</button>`).join('')}</div>
          <label class="dp-tb" title="Open a Data Plotter project (.json)">${ico('<path d="M3.5 7.5h6l2 2h9v9a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 18.5z"/>')}<span>Open</span><input type="file" data-open-project accept=".json,application/json" hidden></label>
          <button type="button" class="dp-tb" data-act="save-project" title="Save data, sheets and figure as one project file">${ico('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>')}<span>Save</span></button>
          <button type="button" class="dp-tb dp-export-btn" data-act="export" title="Export the figure (the format and DPI are in Page)">${ico('<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19h14"/>')}<span>Export</span></button>
        </div>
        <div class="dp-split">
          <section class="dp-sheet" aria-label="Worksheet">
            <div class="dp-sheettabs" data-sheettabs></div>
            <div class="dp-grid" data-grid tabindex="0"></div>
          </section>
          <div class="dp-splitter" data-splitter title="Drag to resize · double-click to hide or show the sheet"></div>
          <section class="dp-graph" aria-label="Graph">
            <div class="dp-graphtabs" data-graphtabs></div>
            <div class="dp-canvas-wrap" data-wrap tabindex="-1"><canvas data-canvas></canvas><div class="dp-empty" data-empty></div></div><div class="dp-mkbanner" data-mkbanner hidden></div>
            <div class="dp-readout" data-readout></div>
            <div class="dp-results" data-results></div>
          </section>
        </div>
      </div>
      <aside class="dp-panel" aria-label="Settings">
        <nav class="dp-tabs" role="tablist">${[['data', 'Data'], ['plot', 'Plot'], ['axes', 'Axes'], ['text', 'Text'], ['analyze', 'Analyze'], ['page', 'Page']].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}">${l}</button>`).join('')}</nav>
        <div class="dp-body" data-body></div>
      </aside>
    </div>`;
    this.canvas = this.$('[data-canvas]'); this.ctx = this.canvas.getContext('2d');
    this._bind();
    this._setView(localStorage.getItem('pk-dataplotter-view') || 'both', false);
    this._renderSheet(); this._graphTabs(); this._panel(); this._draw(); this._undoButtons();
    this._loadBig().then(() => this._takePending());
    this._ro = new ResizeObserver(() => this._draw()); this._ro.observe(this.$('[data-wrap]'));
  }

  destroy() { this._ro?.disconnect(); this._ac?.abort(); clearTimeout(this._saveT); }

  // ═══ events ══════════════════════════════════════════════════════════════
  _bind() {
    this._ac = new AbortController();
    const on = (el, type, fn, o = {}) => el.addEventListener(type, fn, { ...o, signal: this._ac.signal });
    const c = this.container;
    on(c, 'toggle', e => { const d = e.target; if (d?.dataset?.fold) this._setFold(d.dataset.fold, d.open); }, { capture: true });
    on(c, 'click', e => {
      const pk = e.target.closest('[data-pick]');
      if (pk) { this._openPick(pk); return; }
      const t = e.target.closest('[data-act],[data-plot],[data-tab],[data-view],[data-shape],[data-lay-cell],[data-lay-up],[data-graph],[data-del-graph],[data-sheet],[data-axis-tab],[data-ser],[data-ser-text],[data-col-head],[data-del-sheet]');
      if (!t || !c.contains(t)) return;
      if (t.dataset.tab) { this.tab = t.dataset.tab; this._panel(); return; }
      if (t.dataset.view) { this._setView(t.dataset.view); return; }
      if (t.dataset.shape !== undefined && !e.target.closest('button')) { this.sel = { kind: 'shape', index: Number(t.dataset.shape) }; this._panel(); this._draw(); return; }
      if (t.dataset.layUp) { const c = this.fig.layout.cells, i = c.indexOf(t.dataset.layUp); if (i > 0) { this._snap(); [c[i - 1], c[i]] = [c[i], c[i - 1]]; this._changed(); } return; }
      if (t.dataset.layCell && e.target.matches('input')) { this._snap(); const c = this.fig.layout.cells, id = t.dataset.layCell; if (e.target.checked) { if (!c.includes(id)) c.push(id); } else this.fig.layout.cells = c.filter(x => x !== id); this._changed(); return; }
      if (t.dataset.delGraph) { e.stopPropagation(); this._deleteGraph(t.dataset.delGraph); return; }
      if (t.dataset.graph) { this.project.graph = t.dataset.graph; this.sel = { kind: 'page', index: null }; this._graphTabs(); this._paintTags(); this._panel(); this._draw(); this._save(); return; }
      if (t.dataset.axisTab) { this.axisTab = t.dataset.axisTab; this.sel = { kind: this.axisTab, index: null }; this._panel(); this._draw(); return; }
      if (t.dataset.plot) { this._plot(t.dataset.plot); return; }
      if (t.dataset.delSheet) { e.stopPropagation(); this._deleteSheet(t.dataset.delSheet); return; }
      if (t.dataset.sheet) { this.project.active = t.dataset.sheet; this.selCols.clear(); this.activeCol = -1; this._renderSheet(); this._panel(); return; }
      if (t.dataset.sch !== undefined && !e.target.closest('button')) { this.sel = { kind: 'sch', index: Number(t.dataset.sch) }; this._panel(); this._draw(); return; }
      if (t.dataset.serText !== undefined && !e.target.closest('button')) { this.sel = { kind: 'text', index: Number(t.dataset.serText) }; this._panel(); this._draw(); return; }
      if (t.dataset.ser !== undefined && !e.target.closest('input,select,button:not([data-ser])')) { this.sel = { kind: 'series', index: Number(t.dataset.ser) }; this._panel(); this._draw(); return; }
      if (t.dataset.colHead !== undefined && !e.target.closest('select,[data-colgrip]')) { this._clickHeader(Number(t.dataset.colHead), e); return; }
      if (t.dataset.act) this._act(t.dataset.act, t, e);
    });
    on(c, 'change', e => {
      const T = e.target;
      if (T.dataset.actCheck === 'markup') { this._snap(); this.project.shortMarkup = T.checked; this.project.markupAsked = true; this._changed({ sheet: true }); return; }
      if (T.dataset.tplImport !== undefined) { const f = T.files?.[0]; T.value = ''; if (f) this._importTemplate(f); return; }
      // legend extra entries, metric-box columns, category palettes
      if (T.dataset.legx !== undefined) { const it = this.fig.legend.extra?.[Number(T.dataset.legx)]; if (!it) return; this._snap(); it[T.dataset.f] = T.type === 'checkbox' ? T.checked : T.value; this._draw(); this._save(); return; }
      if (T.dataset.txm) { const t = this.fig.texts?.[this.sel.index]; if (!t?.metrics) return; this._snap(); t.metrics[T.dataset.txm] = T.value; this._draw(); this._save(); return; }
      if (T.dataset.shp !== undefined) { const se = this.fig.series[this.sel.index]; const col = se && findColumn(this._sheetById(se.sheet), se.shapeBy), q = col && categoryShapes(se, col)[Number(T.dataset.shp)]; if (!q) return; this._snap(); se.shapeMap = { ...(se.shapeMap || {}), [q.value]: T.value }; this._draw(); this._save(); return; }
      if (T.dataset.pt) { const se = this.fig.series[this.sel.index], r = this.sel.row; if (!se || r === undefined) return; this._snap(); const p = { ...(se.pointStyle?.[r] || {}) }; const f = T.dataset.pt, isNum = f === 'size' || f === 'edgeWidth', val = isNum ? (T.value === '' ? null : Number(T.value)) : T.value; if (val === null || val === '' || (f === 'size' && !(val > 0)) || (f === 'edgeWidth' && !(val >= 0))) delete p[f]; else p[f] = val; se.pointStyle = { ...(se.pointStyle || {}) }; if (Object.keys(p).length) se.pointStyle[r] = p; else delete se.pointStyle[r]; if (!Object.keys(se.pointStyle).length) delete se.pointStyle; this._draw(); this._save(); if (T.tagName === 'SELECT' || f === 'color' || f === 'edge') this._panel(); return; }
      if (T.dataset.ts) {
        // text objects: one change applies to every selected text, as one undo step
        const key = T.dataset.ts, num = T.type === 'number';
        let v = T.type === 'checkbox' ? T.checked : T.value;
        if (v === '__mixed') return;
        if (num) v = T.value === '' ? null : Number(T.value);
        if (key === 'bgMode') { this._tsApply('bg', v === 'none' ? null : v === 'white' ? 'white' : '#fff6cc'); if (v === 'none') { this.tsel.refs.filter(r => /^item:/.test(r)).forEach(r => { delete this._tstyle(r).box; }); this._save(); this._draw(); this._panel(); } return; }
        if (key === 'border') { this._tsApply('border', v ? (this._tsVal('borderColor').v || '#000000') : null); return; }
        if (key === 'borderColor' && !this._tsLive) { this._tsApply('border', v); return; }
        if (key === 'font' || key === 'align') v = v || null;
        if (T.type === 'color' && this._tsLive) { this._tsLive = false; this._tsApply({ borderColor: 'border' }[key] || key, v, { snap: false }); return; }
        this._tsApply(key, v); return;
      }
      if (T.dataset.pal) { this._snap(); if (T.type === 'checkbox') this.project.palUse = { ...(this.project.palUse || {}), [T.dataset.pal]: T.checked }; else this.project.palettes = { ...(this.project.palettes || {}), [T.dataset.pal]: T.value }; this._draw(); this._save(); return; }
      if (e.target.dataset.par) { const ps = this._parSettings(), q = ps[e.target.dataset.par] = ps[e.target.dataset.par] || {}; q[e.target.dataset.pk] = e.target.type === 'checkbox' ? e.target.checked : e.target.value.trim(); return; } this._input(e.target, true); });
    on(c, 'input', e => {
      // text colours change live while the colour picker is open (one undo step for the whole pick)
      if (e.target.dataset?.ts && e.target.type === 'color') { const key = { borderColor: 'border' }[e.target.dataset.ts] || e.target.dataset.ts; if (!this._tsLive) { this._snap(); this._tsLive = true; } this._tsApply(key, e.target.value, { snap: false, panel: false }); return; }
      if (e.target.matches('input[type=range],input[type=color],[data-live]')) this._input(e.target, false);
    });
    on(this.$('[data-import]'), 'change', e => { const files = [...e.target.files]; e.target.value = ''; this._importFiles(files); });
    on(this.$('[data-open-project]'), 'change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) this._openProject(await f.text()); });
    // paste on the sheet (or anywhere but a text field)
    on(c, 'paste', e => { if (e.target.closest('input,textarea,[contenteditable]')) return; const text = e.clipboardData?.getData('text/plain'); if (text) { e.preventDefault(); this._pasteText(text); } });
    on(c, 'keydown', e => {
      if (e.target.closest('input,textarea,select')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && this.fig.canvas && !e.target.closest('[data-grid]') && ((e.key.toLowerCase() === 'c' && this._schIds().length) || e.key.toLowerCase() === 'v') && (e.key.toLowerCase() === 'c' ? this._schCopy() : this._schPaste())) { e.preventDefault(); return; }
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) this._redo(); else this._undo(); }
      else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); this._act('save-project', {}); }
      else if (mod && (e.key === 'PageUp' || e.key === 'PageDown')) { e.preventDefault(); this._act(e.shiftKey ? 'sheet-step' : 'graph-step', { dataset: { d: e.key === 'PageUp' ? -1 : 1 } }); }
      else if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); this._exportDialog(); }
      else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); this._plotSetup(); }
      else if (mod && e.shiftKey && e.key.toLowerCase() === 'c' && !e.target.closest('[data-grid]')) { e.preventDefault(); this._copyFigure(); }
      else if (!mod && !e.altKey && !e.target.closest('[data-grid]') && this._graphKey(e)) e.preventDefault();
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this._redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && this.cellSel && e.target.closest('[data-grid]')) { e.preventDefault(); this._cells('clear'); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && this.selCols.size && e.target.closest('[data-grid]')) { e.preventDefault(); this._deleteColumns(); }
      else if (this.cellSel && e.target.closest('[data-grid]') && /^Arrow/.test(e.key)) {
        e.preventDefault(); const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key], cs = this.cellSel;
        const r = Math.max(0, cs.r1 + d[0]), cc = Math.max(0, Math.min(this.sheet.columns.length - 1, cs.c1 + d[1]));
        if (e.shiftKey) Object.assign(cs, { r1: r, c1: cc }); else this.cellSel = { r0: r, c0: cc, r1: r, c1: cc };
        this._paintCells(); this.$(`td[data-r="${r}"][data-c="${cc}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } else if (this.cellSel && e.target.closest('[data-grid]') && (e.key === 'Enter' || e.key === 'F2')) { e.preventDefault(); const td = this.$(`td[data-r="${this.cellSel.r1}"][data-c="${this.cellSel.c1}"]`); if (td) this._editCell(td); }
    });
    on(c, 'contextmenu', e => this._contextMenu(e));
    // drag files onto the tool
    on(c, 'dragover', e => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); c.querySelector('.dp-layout').classList.add('dp-drop'); } });
    on(c, 'dragleave', e => { if (!c.contains(e.relatedTarget)) c.querySelector('.dp-layout')?.classList.remove('dp-drop'); });
    on(c, 'drop', e => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); c.querySelector('.dp-layout').classList.remove('dp-drop'); this._importFiles([...e.dataTransfer.files]); });
    // column widths: drag the right edge of a header
    on(this.$('[data-grid]'), 'pointerdown', e => {
      const g = e.target.closest('[data-colgrip]'); if (!g) return;
      e.preventDefault(); e.stopPropagation();
      const j = Number(g.dataset.colgrip), th = g.parentElement, x0 = e.clientX, w0 = th.getBoundingClientRect().width, col = this.sheet.columns[j];
      g.setPointerCapture(e.pointerId);
      const move = ev => { const w = Math.max(56, Math.min(480, Math.round(w0 + ev.clientX - x0))); col.width = w; th.style.width = th.style.minWidth = th.style.maxWidth = `${w}px`; };
      const up = () => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); this._save(); };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
    });
    on(this.$('[data-grid]'), 'dblclick', e => { const g = e.target.closest('[data-colgrip]'); if (!g) return; e.stopPropagation(); delete this.sheet.columns[Number(g.dataset.colgrip)].width; this._renderSheet(); this._save(); }, { capture: true });
    // cells: drag to select a block; Shift-click extends it
    on(this.$('[data-grid]'), 'pointerdown', e => {
      const td = e.target.closest('td[data-r]'); if (!td || e.target.closest('input') || e.button !== 0) return;
      const r = Number(td.dataset.r), c0 = Number(td.dataset.c);
      if (e.shiftKey && this.cellSel) Object.assign(this.cellSel, { r1: r, c1: c0 }); else this.cellSel = { r0: r, c0, r1: r, c1: c0 };
      this.selCols.clear(); this.$('[data-grid]').querySelectorAll('.sel').forEach(x => x.classList.remove('sel'));
      this._paintCells(); this._cellDrag = true; this.$('[data-grid]').focus({ preventScroll: true });
    });
    on(this.$('[data-grid]'), 'pointerover', e => { if (!this._cellDrag || !(e.buttons & 1)) { this._cellDrag = false; return; } const td = e.target.closest('td[data-r]'); if (td) { Object.assign(this.cellSel, { r1: Number(td.dataset.r), c1: Number(td.dataset.c) }); this._paintCells(); } });
    on(window, 'pointerup', () => { if (this._cellDrag) { this._cellDrag = false; if (this.tab === 'data') this._panel(); } });
    on(c, 'copy', e => { if (e.target.closest('input,textarea')) return; const t = this._copyText(); if (t) { e.preventDefault(); e.clipboardData.setData('text/plain', t); showMessage('Copied — paste it into Excel, Origin or another sheet.', 'info'); } });
    // grid cell editing
    on(this.$('[data-grid]'), 'dblclick', e => { const td = e.target.closest('td[data-r]'); if (td) this._editCell(td); });
    on(this.$('[data-grid]'), 'focusout', e => { if (e.target.matches('[data-cell-input]')) this._commitCell(e.target); });
    on(this.$('[data-grid]'), 'keydown', e => { if (e.target.matches('[data-cell-input]')) { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const td = e.target.closest('td'); this._commitCell(e.target); const next = e.key === 'Tab' ? td.nextElementSibling : this.$(`td[data-r="${Number(td.dataset.r) + 1}"][data-c="${td.dataset.c}"]`); if (next?.dataset.r !== undefined) this._editCell(next); } else if (e.key === 'Escape') { e.target.dataset.cancel = '1'; e.target.blur(); } } });
    // figure: click to edit, drag legend/text, read values
    const toFig = e => { const r = this.canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / this._view.k, y: (e.clientY - r.top) / this._view.k }; };
    on(this.canvas, 'pointerdown', e => {
      this.$('[data-wrap]')?.focus({ preventScroll: true });
      if (!this._layout || e.button === 2) return;
      const p = toFig(e);
      if (this._layout.layoutPage) {   // a layout: double-click a panel to open its graph
        const r = this._layout.regions.find(g => p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h);
        if (r && e.detail >= 2) { this.project.graph = this.fig.layout.cells[r.index]; this.sel = { kind: 'page', index: null }; this._graphTabs(); this._panel(); this._draw(); }
        return;
      }
      if (this._layout.schematic) { this._schDown(e, p); return; }
      if (this._zoomMode && !this._layout.layoutPage && !this._layout.polar) { this._zoomBox = { a: p, b: p }; this.canvas.setPointerCapture(e.pointerId); return; }
      // a selected shape: grab one of its handles to resize it
      if (this.sel.kind === 'shape') {
        const reg = this._layout.regions.find(g => g.kind === 'shape' && g.index === this.sel.index), tol = 6 / this._view.k;
        const hd = reg?.handles?.find(q => Math.hypot(q.x - p.x, q.y - p.y) <= tol);
        if (hd) { this._drag = { kind: 'shape', index: this.sel.index, start: p, set: hd.set, orig: { ...this.fig.shapes[this.sel.index] }, moved: false }; this.canvas.setPointerCapture(e.pointerId); return; }
      }
      // texts (titles, axis titles, text boxes, data labels, legend entries with Ctrl) come first; Alt-click reaches what is underneath
      if (this.tsel?.mode === 'rotate') {
        const hd = this._rotHandle();
        if (hd && Math.hypot(hd.x - p.x, hd.y - p.y) <= 7 / this._view.k) { this._drag = { kind: 'trot', start: p, c: hd.c, orig: this._tselOrig(), moved: false }; this.canvas.setPointerCapture(e.pointerId); return; }
      }
      const tx = e.altKey ? null : textAt(this._layout, p.x, p.y);
      if (tx && this._clickText(tx, e, p)) return;
      const hit = hitTest(this._layout, p.x, p.y);
      this.sel = hit || { kind: 'page', index: null };
      if (!e.shiftKey) this.tsel = null;
      // drag on empty space: a box that selects the texts inside it (Shift adds to the selection)
      if ((!hit || hit.kind === 'plot' || hit.kind === 'page') && !this._zoomMode) { this._rubber = { a: p, b: p, add: e.shiftKey, pid: e.pointerId }; this.canvas.setPointerCapture(e.pointerId); }
      // a single symbol under the mouse: select that point (its row) to give it its own colour, size or shape
      if (!hit || !['text', 'legend', 'shape'].includes(hit.kind)) {
        let near = null;
        const tol = 6 / this._view.k, sd = seriesData(this.fig, id => this._sheetById(id));
        this._layout.points.forEach((pts, k) => { const s = this.fig.series[k]; if (!pts || !s || !['scatter', 'linesym', 'stem', 'dotrow'].includes(s.type) || !sd[k]?.row) return; pts.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d <= tol && (!near || d < near.d)) near = { d, k, row: sd[k].row[i] }; }); });
        if (near) this.sel = { kind: 'series', index: near.k, row: near.row };
      }
      if (hit?.kind === 'shape' && this.fig.shapes?.[hit.index]) { this._drag = { kind: 'shape', index: hit.index, start: p, set: null, orig: { ...this.fig.shapes[hit.index] }, moved: false }; this.canvas.setPointerCapture(e.pointerId); }
      this.tab = { series: 'plot', x: 'axes', y: 'axes', y2: 'axes', legend: 'text', text: 'text', shape: 'text', title: 'text', plot: 'axes', page: 'page' }[this.sel.kind] || this.tab;
      if (['x', 'y', 'y2'].includes(this.sel.kind)) this.axisTab = this.sel.kind;
      if (hit?.kind === 'legend' || hit?.kind === 'text') {
        const P = this._layout.plot, L = this._layout.regions.find(r => r.kind === 'legend');
        const from = hit.kind === 'legend' ? (this.fig.legend.pos === 'custom' ? { x: this.fig.legend.x, y: this.fig.legend.y } : { x: (L.x + L.w - P.x) / P.w, y: (L.y - P.y) / P.h }) : { x: this.fig.texts[hit.index].x, y: this.fig.texts[hit.index].y };
        this._drag = { kind: hit.kind, index: hit.index, start: p, from, moved: false };
        this.canvas.setPointerCapture(e.pointerId);
      }
      this._panel(); this._draw();
    });
    on(this.canvas, 'pointermove', e => {
      if (this._layout?.schematic) { this._schMove(e, toFig(e)); return; }
      if (!this._layout || this._layout.layoutPage || this._layout.polar) return;
      const p = toFig(e), P = this._layout.plot;
      if (this._zoomBox) { this._zoomBox.b = p; this._draw(); const z = this._zoomBox, k = this._view.k * (window.devicePixelRatio || 1); this.ctx.save(); this.ctx.setTransform(k, 0, 0, k, 0, 0); this.ctx.strokeStyle = '#2f81f7'; this.ctx.setLineDash([3, 2]); this.ctx.lineWidth = 0.8; this.ctx.strokeRect(Math.min(z.a.x, z.b.x), Math.min(z.a.y, z.b.y), Math.abs(z.b.x - z.a.x), Math.abs(z.b.y - z.a.y)); this.ctx.restore(); return; }
      if (this._rubber) { this._rubber.b = p; if (Math.hypot(p.x - this._rubber.a.x, p.y - this._rubber.a.y) > 3 / this._view.k) this._rubber.on = true; if (this._rubber.on) this._draw(); return; }
      if (this._drag && (this._drag.kind === 'tmove' || this._drag.kind === 'trot')) {
        const d = this._drag;
        if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) < 2 / this._view.k) return;
        if (!d.moved) { this._snap(); d.moved = true; }
        if (d.kind === 'tmove') this._moveTexts(d.orig, p.x - d.start.x, p.y - d.start.y);
        else { let deg = -Math.atan2(p.y - d.c.y, p.x - d.c.x) * 180 / Math.PI - 90; deg = ((deg + 540) % 360) - 180; deg = e.shiftKey ? Math.round(deg / 15) * 15 : [0, 90, -90, 180, -180, 45, -45].find(a => Math.abs(deg - a) < 2.5) ?? Math.round(deg * 10) / 10; this._rotateTexts(d.orig, deg === -180 ? 180 : deg); }
        this._draw(); return;
      }
      if (this._drag) {
        if (!this._drag.moved) { this._snap(); this._drag.moved = true; }
        const d = this._drag;
        if (d.kind === 'shape') { this._dragShape(d, p); this._draw(); return; }
        const nx = d.from.x + (p.x - d.start.x) / P.w, ny = d.from.y + (p.y - d.start.y) / P.h;
        if (d.kind === 'legend') Object.assign(this.fig.legend, { pos: 'custom', x: Math.max(-0.2, Math.min(1.6, nx)), y: Math.max(-0.4, Math.min(1.2, ny)) });
        else Object.assign(this.fig.texts[d.index], { x: nx, y: ny });
        this._draw(); return;
      }
      if (p.x >= P.x && p.x <= P.x + P.w && p.y >= P.y && p.y <= P.y + P.h) {
        const a = this._layout.axes, inv = (lay, scale, px, a0, a1) => invertMap(lay, scale, px, a0 === P.x ? this._layout.map.X : this._layout.map.Y) ?? (scale === 'log' ? 10 ** (Math.log10(lay.lo) + (px - a0) / (a1 - a0) * (Math.log10(lay.hi) - Math.log10(lay.lo))) : lay.lo + (px - a0) / (a1 - a0) * (lay.hi - lay.lo));
        const xv = inv(a.x, this.fig.x.scale, p.x, P.x, P.x + P.w), yv = inv(a.y, this.fig.y.scale, p.y, P.y + P.h, P.y);
        // data reader: the nearest point of a curve within a few pixels
        let near = null;
        this._layout.points.forEach((pts, k) => (pts || []).forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < 6 / this._view.k && (!near || d < near.d)) near = { d, k, i }; }));
        if (near) { const sd = seriesData(this.fig, id => this._sheetById(id))[near.k]; const lbl = (sd.tip?.[near.i] ? `${sd.tip[near.i]} · ` : '') + (this.fig.series[near.k]?.label || `plot ${near.k + 1}`); this.$('[data-readout]').textContent = `${lbl}:  x = ${this._layout.axes.x?.dateFmt ? formatDate(sd.x[near.i]) : fmt(+sd.x[near.i].toPrecision(7))}   y = ${fmt(+sd.y[near.i].toPrecision(7))}   (point ${near.i + 1})`; }
        else this.$('[data-readout]').textContent = `x = ${a.x?.dateFmt ? formatDate(xv, true) : fmt(+xv.toPrecision(5))}   y = ${fmt(+yv.toPrecision(5))}`;
        this._hover = true;
      } else { this._hover = false; this.$('[data-readout]').textContent = this._note || ''; }
      const overText = textAt(this._layout, p.x, p.y);
      if (this.tsel?.mode === 'rotate') { const hd = this._rotHandle(); if (hd && Math.hypot(hd.x - p.x, hd.y - p.y) <= 7 / this._view.k) { this.canvas.style.cursor = 'grab'; return; } }
      if (overText) { this.canvas.style.cursor = 'move'; return; }
      const h = hitTest(this._layout, p.x, p.y);
      const selReg = this.sel.kind === 'shape' && this._layout.regions.find(g => g.kind === 'shape' && g.index === this.sel.index);
      const onHandle = selReg?.handles?.some(q => Math.hypot(q.x - p.x, q.y - p.y) <= 6 / this._view.k);
      if (onHandle) { this.canvas.style.cursor = 'grab'; return; }
      this.canvas.style.cursor = h && ['legend', 'text', 'shape'].includes(h.kind) ? 'move' : h && h.kind !== 'page' && h.kind !== 'plot' ? 'pointer' : 'crosshair';
    });
    on(this.canvas, 'pointerup', () => {
      if (this._layout?.schematic && this._schUp()) return;
      if (this._rubber) {
        const r = this._rubber; this._rubber = null;
        if (r.on) {
          const x0 = Math.min(r.a.x, r.b.x), x1 = Math.max(r.a.x, r.b.x), y0 = Math.min(r.a.y, r.b.y), y1 = Math.max(r.a.y, r.b.y);
          const refs = (this._layout.texts || []).filter(t => t.bbox.x >= x0 && t.bbox.x + t.bbox.w <= x1 && t.bbox.y >= y0 && t.bbox.y + t.bbox.h <= y1).map(t => t.ref);
          const all = [...new Set([...(r.add && this.tsel ? this.tsel.refs : []), ...refs])];
          this._setTextSel(all.length ? all : null);
        }
        this._panel(); this._draw(); return;
      }
      if (this._drag && (this._drag.kind === 'tmove' || this._drag.kind === 'trot')) { const moved = this._drag.moved; this._drag = null; if (this._lastTextClick) this._lastTextClick.moved = moved; if (moved) { this._save(); this._panel(); } return; }
      if (this._zoomBox) {
        const z = this._zoomBox, L = this._layout; this._zoomBox = null;
        if (Math.abs(z.b.x - z.a.x) > 4 && Math.abs(z.b.y - z.a.y) > 4) {
          const xs = [z.a.x, z.b.x].map(px => invertMap(L.axes.x, this.fig.x.scale, px, L.map.X)), ys = [z.a.y, z.b.y].map(py => invertMap(L.axes.y, this.fig.y.scale, py, L.map.Y));
          if ([...xs, ...ys].every(Number.isFinite)) { this._snap(); this.fig.x.min = +Math.min(...xs).toPrecision(6); this.fig.x.max = +Math.max(...xs).toPrecision(6); this.fig.y.min = +Math.min(...ys).toPrecision(6); this.fig.y.max = +Math.max(...ys).toPrecision(6); this._changed(); return; }
        }
        this._draw(); return;
      } if (this._drag?.moved) { this._save(); this._panel(); } this._drag = null; });
    on(this.canvas, 'dblclick', e => {
      if (this._layout?.schematic) { this._schDbl(toFig(e)); return; }
      if (!this._layout || this._layout.layoutPage) return;
      const p = toFig(e), t = textAt(this._layout, p.x, p.y); if (!t) return;
      this._editText(t.ref, t);   // a data label: that one label's own words
    });
    // splitter between sheet and graph
    on(this.$('[data-splitter]'), 'dblclick', () => this._setView(this.$('.dp-split').dataset.view === 'graph' ? 'both' : 'graph'));
    on(this.$('[data-splitter]'), 'pointerdown', e => {
      const split = this.$('.dp-split'), sheet = this.$('.dp-sheet'), r = split.getBoundingClientRect();
      e.target.setPointerCapture(e.pointerId);
      const move = ev => { sheet.style.flexBasis = `${Math.max(180, Math.min(r.width - 240, ev.clientX - r.left))}px`; };
      const up = () => { e.target.removeEventListener('pointermove', move); e.target.removeEventListener('pointerup', up); this._draw(); };
      e.target.addEventListener('pointermove', move); e.target.addEventListener('pointerup', up);
    });
  }

  _act(act, el) {
    switch (act) {
      case 'undo': return this._undo();
      case 'zoom': return this._toggleZoom();
      case 'rescale': { this._snap(); ['x', 'y', 'y2'].forEach(k => { const a = this.fig[k]; if (a) { a.min = null; a.max = null; } }); this._changed(); return; }
      case 'fit': return this._fit();
      case 'rows-filter-mask': return this._filterRows('mask');
      case 'rows-filter-copy': return this._filterRows('copy');
      case 'rows-unmask-all': return this._filterRows('unmask');
      case 'rows-sort': return this._sortRows();
      case 'group-by': return this._groupBy();
      case 'pivot': return this._pivot();
      case 'melt': return this._melt();
      case 'code-labels': return this._codeLabels();
      case 'metrics': return this._metrics();
      case 'pt-reset': { const se = this.fig.series[this.sel.index]; if (!se?.pointStyle) return; this._snap(); delete se.pointStyle[this.sel.row]; if (!Object.keys(se.pointStyle).length) delete se.pointStyle; this._changed(); return; }
      case 'pt-clear': { const se = this.fig.series[this.sel.index]; if (!se?.pointStyle) return; this._snap(); delete se.pointStyle; this._changed(); return; }
      case 'legx-add': { this._snap(); const L = this.fig.legend; L.extra = [...(L.extra || []), { label: 'Actual (DFT)', symbol: 'diamond', color: '#0b0b0b', fill: false }]; this._changed(); return; }
      case 'legx-del': { this._snap(); this.fig.legend.extra.splice(Number(el.dataset.k), 1); this._changed(); return; }
      case 'add-metrics-text': {
        const se = this.fig.series[0]; if (!se) return showMessage('Plot the predictions first.', 'info');
        this._snap(); this.fig.texts = this.fig.texts || [];
        this.fig.texts.push({ text: '', x: 0.03, y: 0.05, size: Math.max(5, this.fig.fontSize - 1.5), mono: true, box: true, template: 'n = {n}\\nR² = {R2:.3f}\\nMAE = {MAE:.3f}\\nRMSE = {RMSE:.3f}', metrics: { sheet: se.sheet, act: se.x, pred: se.y, by: '', tol: 0.2 } });
        this.sel = { kind: 'text', index: this.fig.texts.length - 1 }; this._changed(); return;
      }
      case 'pal-reset': { this._snap(); const k = el.dataset.k; this.project.palettes = { ...(this.project.palettes || {}), [k]: PALETTE_PRESETS[k]?.text ?? '' }; this._changed({ panel: true }); return; }
      case 'lay-empty': { const L = this.fig.layout; if (!L) return; this._snap(); L.cells.push(`${EMPTY_CELL}${uid()}`); this._changed(); return; }
      case 'lay-empty-del': { const L = this.fig.layout; if (!L) return; this._snap(); L.cells = L.cells.filter(x => x !== el.dataset.k); this._changed(); return; }
      case 'grid-formula': return this._gridFormula();
      case 'col-order-data': { const c = this.sheet.columns[this.activeCol]; if (!c) return; this._snap(); c.order = levels(c.values); this._changed({ panel: true }); return; }
      case 'plot-menu': { const r = el.getBoundingClientRect(); return this._menu(r.left, r.bottom + 4, this._plotMenuItems()); }
      case 'plot-setup': return this._plotSetup();
      case 'copy-figure': return this._copyFigure();
      case 'export-all': return this._galleryDialog();
      case 'apply-style': {
        const key = this.$('[data-style]')?.value, all = this.$('[data-style-all]')?.checked; if (!JOURNAL_STYLES[key]) return;
        this._snap();
        (all ? this.project.graphs.filter(g => !g.figure.layout) : [this.graph]).forEach(g => applyJournalStyle(g.figure, key));
        this._log('Journal style', `${JOURNAL_STYLES[key].label}${all ? ' (all graphs)' : ` (${this.graph.name})`}`);
        this._changed(); return;
      }
      case 'log-copy': { const t = this._logText(); navigator.clipboard?.writeText(t).then(() => showMessage('Analysis log copied.', 'info'), () => {}); return; }
      case 'log-save': return download(new Blob([this._logText()], { type: 'text/plain' }), `${this._base().replace(/[^\w.-]+/g, '_')}_analysis-log.txt`);
      case 'log-clear': { if (!confirm('Clear the analysis log of this project?')) return; this._snap(); this.project.log = []; this._changed({ panel: true }); return; }
      case 'shortcuts': return this._shortcuts();
      case 'res-toggle': { this.resOpen = !this.resOpen; this._results(); return; }
      case 'res-fit': { const r = (this.project.reports || []).find(x => x.id === el.dataset.id); if (r) { this.lastFit = r; this.tab = 'analyze'; this._panel(); } return; }
      case 'res-stats': { const r = (this.project.reports || []).find(x => x.id === el.dataset.id); if (r) { this.lastStats = { title: { summary: 'Statistics', ttest: 't-test', anova: 'ANOVA', corr: 'Correlation' }[r.test], html: r.html, from: r.sheet }; this.tab = 'data'; this._panel(); } return; }
      case 'warn-hide': { (this._hiddenWarn = this._hiddenWarn || new Set()).add(el.dataset.w); this._results(); return; }
      case 'ser-group': return this._splitByGroup(this.$('[data-groupcol]')?.value);
      case 'st-summary': case 'st-ttest': case 'st-anova': case 'st-corr': return this._stats(act.slice(3));
      case 'an-smooth': case 'an-baseline': case 'an-normalise': case 'an-derivative': case 'an-cumulative': case 'an-interp': return this._process(act.slice(3));
      case 'an-peaks': return this._peaks(false);
      case 'an-peaks-mark': return this._peaks(true);
      case 'an-integrate': return this._integrate();
      case 'an-visible': { const a = this._layout?.axes?.x; if (a) { this.an.from = +Math.min(a.lo, a.hi).toPrecision(6); this.an.to = +Math.max(a.lo, a.hi).toPrecision(6); this._panel(); } return; }
      case 'fit-guess': return this._guessStarts();
      case 'fit-clear': { delete this.an.pars?.[this._parKey()]; this._panel(); return; }
      case 'fit-sheet': return this._reportSheet(this.lastFit);
      case 'report-show': { this.lastFit = (this.project.reports || []).find(r => r.id === el.dataset.id) || this.lastFit; this._panel(); return; }
      case 'copy-fit': { const t = this._fitText(); if (t) navigator.clipboard?.writeText(t).then(() => showMessage('Fit results copied.', 'info'), () => {}); return; }
      case 'redo': return this._redo();
      case 'paste': return this._pasteDialog();
      case 'example': return this._example();
      case 'add-col': { this._snap(); const s = this.sheet; s.columns.push(newColumn('Y', Array(this._rows(s)).fill(null))); this._changed({ sheet: true }); return; }
      case 'add-sheet': { this._snap(); const s = newSheet(`Sheet${this.project.sheets.length + 1}`, [newColumn('X', []), newColumn('Y', [])]); this.project.sheets.push(s); this.project.active = s.id; this._changed({ sheet: true }); return; }
      case 'del-cols': return this._deleteColumns();
      case 'cells-clear': return this._cells('clear');
      case 'cells-mask': return this._cells('mask');
      case 'cells-unmask': return this._cells('unmask');
      case 'rows-insert': return this._cells('insert');
      case 'rows-delete': return this._cells('delete-rows');
      case 'cells-copy': { const t = this._copyText(); if (t) navigator.clipboard?.writeText(t).then(() => showMessage('Copied.', 'info'), () => showMessage('Use Ctrl/⌘+C on the sheet to copy.', 'info')); return; }
      case 'fill': return this._fillSeries();
      case 'sort-asc': return this._sortBy(1);
      case 'sort-desc': return this._sortBy(-1);
      case 'col-left': return this._moveColumn(-1);
      case 'col-right': return this._moveColumn(1);
      case 'set-values': return this._setValues();
      case 'save-project': return download(new Blob([JSON.stringify({ tool: 'data-plotter', version: 1, ...this._leanProject(), templates: this._templates(), userRecipes: Object.values(this._userRecipeStore()) }, null, 1)], { type: 'application/json' }), `${this._base()}.dataplot.json`);
      case 'export': return this._exportDialog();
      case 'recipes': return this._recipesDialog(el.dataset.rid ? { id: el.dataset.rid } : null);
      case 'quick-plot': {
        const x = this.$('[data-qx]')?.value, y = this.$('[data-qy]')?.value, type = this.$('[data-qt]')?.value || 'scatter', s = this.sheet;
        if (!y) return showMessage('Choose the Y column.', 'info');
        this._snap(); const k = this.fig.series.length; this.fig.series.push({ ...newSeries(s.id, x || '', y, k, this._colours()), type });
        const C = c => s.columns[letterIndex(c)], title = c => (c.units ? `${c.name || 'value'} (${c.units})` : c.name || 'value'); this.fig.x.label = x ? title(C(x)) : 'Row'; this.fig.y.label = title(C(y));
        this._changed(); return;
      }
      case 'markup-literal': { this._snap(); this.project.shortMarkup = false; this.project.markupAsked = true; this._changed({ sheet: true }); showMessage('Underscores now show as typed. Type _{…} and ^{…} for sub- and superscripts.', 'info'); return; }
      case 'markup-keep': { this.project.markupAsked = true; this._save(); this._markupBanner(); return; }
      case 'gallery': return this._galleryDialog();
      case 'graph-step': case 'sheet-step': {
        const list = act === 'graph-step' ? this.project.graphs : this._sheetOrder(), cur = act === 'graph-step' ? this.graph.id : this.sheet.id, k = list.findIndex(x => x.id === cur), d = Number(el.dataset?.d) || 1;
        if (list.length < 2) return; const next = list[(k + d + list.length) % list.length];
        if (act === 'graph-step') this._goGraph(next.id); else { this.project.active = next.id; this.selCols.clear(); this.activeCol = -1; this._renderSheet(); this._panel(); this._save(); }
        return;
      }
      case 'new-menu': { const r = el.getBoundingClientRect(); this._menu(r.left, r.bottom + 4, [{ label: 'Graph', hint: 'an empty graph', run: () => this._act('new-graph', {}) }, { label: 'Layout page', hint: 'several graphs on one page', run: () => this._act('new-layout', {}) }, { label: 'Schematic', hint: 'a drawing page (orbitals, energy boxes)', run: () => this._act('new-schematic', {}) }, { sep: true }, { label: 'From a recipe…', run: () => this._act('recipes', {}) }]); return; }
      case 'graph-menu': {
        const r = el.getBoundingClientRect(), g = this.graph;
        this._menu(r.left - 120, r.bottom + 4, [{ label: 'Rename…', run: () => this._renameGraph() }, { label: 'Duplicate', run: () => { this._snap(); const c = JSON.parse(JSON.stringify(g)); c.id = uid(); c.name = `${g.name} copy`.slice(0, 40); delete c.recipeSpec; delete c.recipe; this.project.graphs.splice(this.project.graphs.indexOf(g) + 1, 0, c); this.project.graph = c.id; this._changed(); this._graphTabs(); } },
          ...(g.recipeSpec ? [{ label: 'Open in Recipes…', run: () => this._openRecipeOf(g) }] : []), ...(g.figure.canvas ? [] : [{ label: 'Save as recipe…', run: () => this._saveRecipeDialog() }]), { sep: true }, { label: 'Delete', disabled: this.project.graphs.length < 2, run: () => { this._deleteGraph(g.id); } }]);
        return;
      }
      case 'sheet-menu': {
        const r = el.getBoundingClientRect(), sh = this.sheet;
        this._menu(r.left - 120, r.bottom + 4, [{ label: 'Rename…', run: () => this._act('sheet-rename', {}) }, { label: 'Duplicate', run: () => this._act('sheet-dup', {}) }, { label: 'New empty sheet', run: () => this._act('add-sheet', {}) }, { sep: true },
          { label: this.project.showComputed ? 'Hide computed sheets' : 'Show computed sheets', run: () => { this.project.showComputed = !this.project.showComputed; this._renderSheet(); this._save(); } }, { sep: true }, { label: 'Delete', disabled: this.project.sheets.length < 2, run: () => this._deleteSheet(sh.id) }]);
        return;
      }
      case 'sheet-rename': { const sh = this.sheet, name = prompt('Sheet name', sh.name); if (name && name.trim()) { this._snap(); sh.name = name.trim().slice(0, 60); this._changed({ sheet: true }); } return; }
      case 'sheet-dup': { this._snap(); const sh = this.sheet, c = JSON.parse(JSON.stringify(sh)); c.id = uid(); c.name = `${sh.name} copy`; delete c.fromRecipe; delete c.fromSheet; this.project.sheets.splice(this.project.sheets.indexOf(sh) + 1, 0, c); this.project.active = c.id; this._changed({ sheet: true }); return; }
      case 'recipe-rebuild': return this._rebuildRecipe();
      case 'recipe-save': return this._saveRecipeDialog();
      case 'recipe-open': return this._openRecipeOf(this.graph);
      case 'tpl-save': return this._templateSaveDialog();
      case 'tpl-apply': return this._templateApplyDialog();
      case 'export-csv': return download(new Blob([columnsToCsv(this.sheet.columns)], { type: 'text/csv' }), `${this.sheet.name || 'data'}.csv`);
      case 'export-xlsx': return loadJSZip().then(Z => writeXlsx(this.sheet.columns, Z, this.sheet.name)).then(b => download(b, `${this.sheet.name || 'data'}.xlsx`)).catch(err => showMessage(err.message));
      case 'ser-up': case 'ser-down': { const k = this.sel.index, j = k + (act === 'ser-up' ? -1 : 1), S = this.fig.series; if (k === null || j < 0 || j >= S.length) return; this._snap(); [S[k], S[j]] = [S[j], S[k]]; this.sel.index = j; this._changed(); return; }
      case 'ser-del': { const k = Number(el.dataset.k ?? this.sel.index); if (!this.fig.series[k]) return; this._snap(); this.fig.series.splice(k, 1); this.sel = { kind: 'page', index: null }; this._changed(); return; }
      case 'ser-clear': { if (!this.fig.series.length) return; this._snap(); this.fig.series = []; this.sel = { kind: 'page', index: null }; this._changed(); return; }
      case 'sym-reset': { const se = this.fig.series[this.sel.index]; if (!se) return; this._snap(); delete se.fillColor; delete se.edge; this._changed(); return; }
      case 'recolour': { this._snap(); const pc = this._colours(); this.fig.series.forEach((s, k) => { s.color = pc[k % pc.length]; }); this._changed(); return; }
      case 'add-text': { this._snap(); this.fig.texts.push({ text: '(a)', x: 0.04, y: 0.08, size: null, color: '#000000' }); this.sel = { kind: 'text', index: this.fig.texts.length - 1 }; this._changed(); return; }
      case 'del-text': { const k = Number(el.dataset.k); this._snap(); this.fig.texts.splice(k, 1); this.sel = { kind: 'page', index: null }; this.tsel = null; this._changed(); return; }
      case 'ts-toggle': { const key = el.dataset.key, cur = this._tsVal(key); this._tsApply(key, !(cur.v && !cur.mixed)); return; }
      case 'ts-size': { if (!this.tsel) return; const d = Number(el.dataset.d) || 1; this._snap(); this.tsel.refs.forEach((ref, i) => { const st = this._tstyle(ref), cur = this._tsDrawn(ref)?.size || 10; if (st) st.size = Math.max(3, Math.round((cur + d) * 2) / 2); if (/^dlab:\d+$/.test(ref)) this._tsClearOverrides(ref, 'size'); return i; }); this._save(); this._panel(); this._draw(); return; }
      case 'ts-auto': this._tsApply(el.dataset.key, null); return;
      case 'txt-reset-style': {
        if (!this.tsel) return; this._snap();
        this.tsel.refs.forEach(ref => { const st = this._tstyle(ref); if (!st) return; TEXT_STYLE_KEYS.filter(q => !['dx', 'dy', 'rotate'].includes(q)).forEach(q => delete st[q]); if (/^item:/.test(ref)) delete st.bold; if (/^dlab:\d+$/.test(ref)) TEXT_STYLE_KEYS.forEach(q => !['dx', 'dy', 'rotate'].includes(q) && this._tsClearOverrides(ref, q)); });
        this._save(); this._panel(); this._draw(); return;
      }
      case 'txt-reset-pos': case 'txt-reset-rot': {
        if (!this.tsel) return; this._snap();
        const keys = act === 'txt-reset-pos' ? ['dx', 'dy'] : ['rotate'];
        this.tsel.refs.forEach(ref => {
          const sl = textSlot(this.fig, ref); if (!sl || sl.key === null && act === 'txt-reset-pos') return;
          const st = sl.key === null ? sl.obj : sl.obj[sl.key]; if (st) keys.forEach(q => delete st[q]);
          const m = /^dlab:(\d+)$/.exec(ref); if (m) Object.values(this.fig.series[Number(m[1])]?.labelOverrides || {}).forEach(o => keys.forEach(q => delete o[q]));
        });
        this._save(); this._panel(); this._draw(); return;
      }
      case 'axis-auto': { this._snap(); const a = this.fig[this.axisTab]; a.min = null; a.max = null; a.step = null; this._changed(); return; }
      case 'save-template': return this._templateSaveDialog();
      case 'apply-template': return this._templateApplyDialog(this.$('[data-template]')?.value);
      case 'del-template': { const t = this._templates(); delete t[this.$('[data-template]')?.value]; try { localStorage.setItem(TEMPLATES, JSON.stringify(t)); } catch { /* storage */ } this._panel(); return; }
      case 'new-project': { if (!confirm('Start a new, empty project? (Save the current one first if you need it.)')) return; this._snap(); localStorage.removeItem(STORE); idb('delete'); this._load(); this.selCols.clear(); this._changed({ sheet: true }); return; }
      case 'new-layout': {
        this._snap();
        const cells = this.project.graphs.filter(g => !g.figure.layout && (g.figure.series.length || g.figure.canvas)).slice(0, 2).map(g => g.id);
        const g = newGraph(`Layout${this.project.graphs.filter(x => x.figure.layout).length + 1}`, { ...newFigure(), widthCm: 8.25, heightCm: 10, page: 'custom', layout: { ...newLayout(), cells } });
        this.project.graphs.push(g); this.project.graph = g.id; this.tab = 'plot'; this.sel = { kind: 'page', index: null };
        this._changed(); return;
      }
      case 'add-shape': {
        const kind = el.dataset.kind, lay = this._layout, a = lay?.axes;
        if (!a) return showMessage('Plot something first.', 'info');
        const mx = (a.x.lo + a.x.hi) / 2, my = (a.y.lo + a.y.hi) / 2, dx = (a.x.hi - a.x.lo) / 8, dy = (a.y.hi - a.y.lo) / 8;
        const base = { kind, color: kind === 'diag' || kind === 'tolband' ? '#8a8985' : kind.endsWith('band') ? '#f59e0b' : '#000000', width: null, dash: kind === 'vline' || kind === 'hline' || kind === 'diag' ? 'dash' : 'solid', opacity: kind === 'tolband' ? 0.1 : 0.2, label: '', axis: 'y' };
        const pos = { vline: { x1: a.x.lo <= 0 && a.x.hi >= 0 ? 0 : +mx.toPrecision(3) }, hline: { y1: a.y.lo <= 0 && a.y.hi >= 0 ? 0 : +my.toPrecision(3) }, vband: { x1: +(mx - dx).toPrecision(3), x2: +(mx + dx).toPrecision(3) }, hband: { y1: +(my - dy).toPrecision(3), y2: +(my + dy).toPrecision(3) },
          diag: { c: 0 }, tolband: { t: 0.2, c: 0 },
          arrow: { x1: +(mx + 2 * dx).toPrecision(3), y1: +(my + 2 * dy).toPrecision(3), x2: +mx.toPrecision(3), y2: +my.toPrecision(3) }, line: { x1: +(mx - 2 * dx).toPrecision(3), y1: +my.toPrecision(3), x2: +(mx + 2 * dx).toPrecision(3), y2: +my.toPrecision(3) }, rect: { x1: +(mx - dx).toPrecision(3), y1: +(my - dy).toPrecision(3), x2: +(mx + dx).toPrecision(3), y2: +(my + dy).toPrecision(3) } }[kind];
        this._snap(); this.fig.shapes = this.fig.shapes || []; this.fig.shapes.push({ ...base, ...pos });
        this.sel = { kind: 'shape', index: this.fig.shapes.length - 1 }; this._changed(); return;
      }
      case 'del-shape': { const k = Number(el.dataset.k); this._snap(); this.fig.shapes.splice(k, 1); this.sel = { kind: 'page', index: null }; this._changed(); return; }
      case 'new-schematic': { this._snap(); const g = newGraph(`Schematic${this.project.graphs.filter(x => x.figure.canvas).length + 1}`, { ...newFigure(), ...newSchematic() }); this.project.graphs.push(g); this.project.graph = g.id; this.sel = { kind: 'page', index: null }; this.tab = 'plot'; this._changed(); this._graphTabs(); return; }
      case 'sch-add': { if (!this.fig.canvas) return; this._snap(); const S = this.fig.canvas.shapes, n = S.length % 6; S.push(newShape(el.dataset.kind, 1.5 + n * 0.6, 1.5 + n * 0.6)); this.sel = { kind: 'sch', index: S.length - 1 }; this._changed(); return; }
      case 'sch-del': { const S = this.fig.canvas?.shapes, ids = this._schIds(); if (!ids.length) return; this._snap(); ids.sort((a, b) => b - a).forEach(i => S.splice(i, 1)); this.sel = { kind: 'page', index: null }; this._changed(); return; }
      case 'sch-dup': { const S = this.fig.canvas?.shapes, ids = this._schIds(); if (!ids.length) return; this._snap(); const n0 = S.length; S.push(...pasteShapes(copyShapes(S, ids))); this._schSetSel(ids.map((_, k) => n0 + k)); this._changed(); return; }
      case 'sch-copy': return void this._schCopy();
      case 'sch-paste': return void this._schPaste();
      case 'sch-align': { const ids = this._schIds(); if (ids.length < 2) return; this._snap(); const n = alignShapes(this.fig.canvas.shapes, ids, this._schBoxes(), el.dataset.mode); if (!n) { showMessage('Distribute needs three shapes or more.', 'info'); return; } this._changed(); return; }
      case 'sch-front': case 'sch-back': { const S = this.fig.canvas?.shapes, i = this.sel.index; if (!S?.[i] || this.sel.kind !== 'sch') return; this._snap(); const [h] = S.splice(i, 1); if (act === 'sch-front') S.push(h); else S.unshift(h); this.sel = { kind: 'sch', index: act === 'sch-front' ? S.length - 1 : 0 }; this._changed(); return; }
      case 'new-graph': { this._snap(); const g = newGraph(`Graph${this.project.graphs.length + 1}`); this.project.graphs.push(g); this.project.graph = g.id; this.sel = { kind: 'page', index: null }; this._changed(); this._graphTabs(); return; }
      default:
    }
  }

  // ═══ menus, plot setup, results, shortcuts ═══════════════════════════════
  /** A small menu at (x, y): items { label, run, disabled, sep, hint, icon }. Arrow keys move, Enter runs, Esc closes. */
  _menu(x, y, items) {
    document.querySelector('.dp-menu')?.remove();
    const m = document.createElement('div');
    m.className = 'dp-menu'; m.setAttribute('role', 'menu');
    m.innerHTML = items.map((it, k) => (it.sep ? '<hr>' : it.head ? `<div class="dp-menu-h">${esc(it.head)}</div>` : `<button type="button" role="menuitem" data-k="${k}" ${it.disabled ? 'disabled' : ''}>${it.icon ? `<svg viewBox="0 0 24 24" aria-hidden="true">${it.icon}</svg>` : '<i></i>'}<span>${esc(it.label)}</span>${it.hint ? `<small>${esc(it.hint)}</small>` : ''}</button>`)).join('');
    document.body.appendChild(m);
    const r = m.getBoundingClientRect(), vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
    m.style.left = `${Math.max(4, Math.min(x, vw - r.width - 4))}px`; m.style.top = `${Math.max(4, Math.min(y, vh - r.height - 4))}px`;
    const btns = [...m.querySelectorAll('button:not(:disabled)')];
    const close = () => { m.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', keys, true); window.removeEventListener('blur', close); };
    const outside = e => { if (!m.contains(e.target)) close(); };
    const keys = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const i = btns.indexOf(document.activeElement), j = (i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length; btns[j]?.focus(); }
    };
    m.addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (!b) return; close(); items[Number(b.dataset.k)].run(); });
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', keys, true); window.addEventListener('blur', close); btns[0]?.focus({ preventScroll: true }); }, 0);
    return m;
  }

  _plotMenuItems() {
    const groups = [['Curves', ['line', 'scatter', 'linesym', 'step', 'stem', 'area', 'column']], ['Rows (categories on y)', ['barh', 'dotrow']], ['Distributions', ['hist', 'box', 'violin', 'strip']], ['Maps (x, y, z)', ['heatmap', 'contour']]];
    return [...groups.flatMap(([h, ts]) => [{ head: h }, ...ts.map(t => ({ label: SERIES_TYPES[t], icon: PLOT_ICONS[t], run: () => this._plot(t) }))]), { sep: true }, { label: 'Plot setup…', hint: 'Ctrl+Shift+P', run: () => this._plotSetup() }];
  }

  /** Right-click: a column header, sheet cells or the graph. */
  _contextMenu(e) {
    const th = e.target.closest('th[data-col-head]'), td = e.target.closest('td[data-r]'), onCanvas = e.target === this.canvas;
    if (!th && !td && !onCanvas) return;
    e.preventDefault();
    let items;
    if (th) {
      const j = Number(th.dataset.colHead);
      if (!this.selCols.has(j)) { this.selCols = new Set([j]); this.activeCol = j; this.cellSel = null; this._renderSheet(); this._panel(); }
      const role = r => () => { this._snap(); this.selCols.forEach(k => { this.sheet.columns[k].role = r; }); this._changed({ sheet: true }); };
      items = [{ head: `Column${this.selCols.size > 1 ? `s (${this.selCols.size})` : ` ${colLetter(j)}`}` },
        ...['line', 'scatter', 'column'].map(t => ({ label: `Plot as ${SERIES_TYPES[t]}`, icon: PLOT_ICONS[t], run: () => this._plot(t) })),
        { label: 'Plot setup…', run: () => this._plotSetup() }, { sep: true },
        ...Object.entries({ X: 'Set as X', Y: 'Set as Y', yEr: 'Set as Y error', L: 'Set as labels' }).map(([r, l]) => ({ label: l, run: role(r) })), { sep: true },
        { label: 'Sort rows ↑ by this column', run: () => this._sortBy(1), disabled: this.selCols.size > 1 }, { label: 'Sort rows ↓', run: () => this._sortBy(-1), disabled: this.selCols.size > 1 },
        { label: 'Statistics of the selection', run: () => this._stats('summary') }, { label: 'Set values (formula)…', run: () => { this.tab = 'data'; this._panel(); this.$('[data-col-formula]')?.focus(); }, disabled: this.selCols.size > 1 }, { sep: true },
        { label: 'Insert a column', run: () => this._act('add-col', {}) }, { label: `Delete column${this.selCols.size > 1 ? 's' : ''}`, hint: 'Del', run: () => this._deleteColumns() }];
    } else if (td) {
      const r = Number(td.dataset.r), c0 = Number(td.dataset.c), cs = this.cellSel;
      const inside = cs && r >= Math.min(cs.r0, cs.r1) && r <= Math.max(cs.r0, cs.r1) && c0 >= Math.min(cs.c0, cs.c1) && c0 <= Math.max(cs.c0, cs.c1);
      if (!inside) { this.cellSel = { r0: r, c0, r1: r, c1: c0 }; this.selCols.clear(); this._paintCells(); }
      items = [{ head: 'Cells' }, { label: 'Copy', hint: 'Ctrl+C', run: () => this._act('cells-copy', {}) }, { label: 'Clear', hint: 'Del', run: () => this._cells('clear') }, { sep: true },
        { label: 'Mask (leave out of plots and fits)', run: () => this._cells('mask') }, { label: 'Unmask', run: () => this._cells('unmask') }, { sep: true },
        { label: 'Insert rows above', run: () => this._cells('insert') }, { label: 'Delete rows', run: () => this._cells('delete-rows') }];
    } else {
      if (!this._layout || this._layout.layoutPage) return;
      const rc = this.canvas.getBoundingClientRect(), hit = hitTest(this._layout, (e.clientX - rc.left) / this._view.k, (e.clientY - rc.top) / this._view.k);
      const go = (tab, sel) => () => { this.sel = sel; this.tab = tab; this._panel(); this._draw(); };
      items = [];
      if (hit?.kind === 'series') {
        const k = hit.index, se = this.fig.series[k];
        items.push({ head: se.label || `Plot ${k + 1}` }, { label: 'Plot properties', run: go('plot', { kind: 'series', index: k }) },
          { label: 'Fit this plot…', run: () => { this.an.ser = k; this.sel = { kind: 'series', index: k }; this.tab = 'analyze'; this._panel(); this._draw(); } },
          { label: 'Hide', run: () => { this._snap(); se.visible = false; this._changed(); } },
          { label: 'Bring to front', run: () => { this._snap(); this.fig.series.push(this.fig.series.splice(k, 1)[0]); this.sel = { kind: 'series', index: this.fig.series.length - 1 }; this._changed(); }, disabled: k === this.fig.series.length - 1 },
          { label: 'Remove', hint: 'Del', run: () => this._act('ser-del', { dataset: { k: String(k) } }) }, { sep: true });
      } else if (hit && ['x', 'y', 'y2'].includes(hit.kind)) items.push({ label: `${hit.kind.toUpperCase()} axis…`, run: () => { this.axisTab = hit.kind; go('axes', { kind: hit.kind, index: null })(); } }, { sep: true });
      const hidden = this.fig.series.filter(x => x.visible === false).length;
      items.push({ head: 'Graph' }, { label: 'Rescale', hint: 'R', run: () => this._act('rescale', {}) }, { label: this._zoomMode ? 'Leave zoom' : 'Zoom box', hint: 'Z', run: () => this._toggleZoom() },
        ...(hidden ? [{ label: `Show ${hidden} hidden plot${hidden === 1 ? '' : 's'}`, run: () => { this._snap(); this.fig.series.forEach(x => { x.visible = true; }); this._changed(); } }] : []),
        { label: 'Add text', run: () => this._act('add-text', {}) }, { label: 'Axes…', run: go('axes', { kind: 'x', index: null }) }, { label: 'Page size…', run: go('page', { kind: 'page', index: null }) }, { sep: true },
        { label: 'Copy figure', hint: 'Ctrl+Shift+C', run: () => this._copyFigure() }, { label: 'Send to Figure Maker', run: () => this._sendToFigure() }, { label: 'Export…', hint: 'Ctrl+E', run: () => this._exportDialog() });
    }
    this._menu(e.clientX, e.clientY, items);
  }

  /** Single-key shortcuts outside the sheet; returns true when the key was used. */
  _graphKey(e) {
    const k = e.key;
    if (k === '?') { this._shortcuts(); return true; }
    if (k === '1' || k === '2' || k === '3') { this._setView(['sheet', 'both', 'graph'][Number(k) - 1]); return true; }
    if (k === 'r' || k === 'R') { this._act('rescale', {}); return true; }
    if (k === 'z' || k === 'Z') { this._toggleZoom(); return true; }
    if (k === 'Escape') { if (this._zoomMode) this._toggleZoom(); this.sel = { kind: 'page', index: null }; this.tsel = null; this._panel(); this._draw(); return true; }
    if (this.tsel && /^Arrow/.test(k)) {
      // nudge the selected texts 1 pt (10 pt with Shift), one undo step per key press
      const st = e.shiftKey ? 10 : 1, [dx, dy] = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[k];
      this._snap(); this._moveTexts(this._tselOrig(), dx, dy); this._save(); this._panel(); this._draw(); return true;
    }
    if (this.sel.kind === 'sch' && this._schIds().length && /^Arrow/.test(k)) {
      // nudge the selected shapes 0.05 cm (0.5 cm with Shift)
      const st = e.shiftKey ? 0.5 : 0.05, [dx, dy] = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[k];
      this._snap(); this._schIds().forEach(i => { const h = this.fig.canvas.shapes[i]; moveShape(h, JSON.parse(JSON.stringify(h)), dx, dy); }); this._save(); this._panel(); this._draw(); return true;
    }
    if (k === 'Delete' || k === 'Backspace') {
      const { kind, index } = this.sel;
      if (kind === 'sch' && this.fig.canvas?.shapes[index]) { this._act('sch-del', {}); return true; }
      if (kind === 'series' && this.fig.series[index]) { this._act('ser-del', { dataset: { k: String(index) } }); return true; }
      if (kind === 'text' && this.fig.texts[index]) { this.tsel = null; this._act('del-text', { dataset: { k: String(index) } }); return true; }
      if (kind === 'shape' && this.fig.shapes?.[index]) { this._act('del-shape', { dataset: { k: String(index) } }); return true; }
    }
    return false;
  }

  /** Colour tags for the sheet header: which plots of the current graph use each column (dot = Y, ring = X, small = error …). */
  _tagMaker(s) {
    const uses = new Map();
    (this.fig.layout ? [] : this.fig.series).forEach((se, k) => {
      if (se.sheet !== s.id) return;
      [['y', 'Y'], ['x', 'X'], ['yerr', 'error'], ['yerrLo', 'error'], ['z', 'Z'], ['colorBy', 'colour'], ['sizeBy', 'size']].forEach(([f, what]) => { const L = se[f]; if (L && letterIndex(L) >= 0) { const j = letterIndex(L); if (!uses.has(j)) uses.set(j, []); uses.get(j).push({ k, what, color: se.color, label: se.label || se.y }); } });
    });
    return j => `<div class="dp-tags">${(uses.get(j) || []).slice(0, 6).map(u => `<i class="t-${u.what.toLowerCase()}" style="--c:${esc(u.color)}" title="${esc(`${u.label}: ${u.what}`)}"></i>`).join('')}</div>`;
  }
  _paintTags() {
    const grid = this.$('[data-grid]'); if (!grid) return;
    const tags = this._tagMaker(this.sheet);
    grid.querySelectorAll('th[data-col-head]').forEach(th => { const t = th.querySelector('.dp-tags'); if (t) t.outerHTML = tags(Number(th.dataset.colHead)); });
  }

  /**
   * Drag a shape: with d.set (a handle) only those coordinates follow the pointer, otherwise the whole shape moves.
   * Positions are converted back to data values through the axes (log axes and breaks included).
   */
  _dragShape(d, p) {
    const L = this._layout, h = this.fig.shapes[d.index]; if (!h || !L?.map) return;
    const yMap = h.axis === 'y2' && L.map.Y2 ? L.map.Y2 : L.map.Y, yLay = h.axis === 'y2' && L.axes.y2 ? L.axes.y2 : L.axes.y, yScale = (h.axis === 'y2' ? this.fig.y2?.scale : this.fig.y.scale) || 'linear';
    const toX = px => invertMap(L.axes.x, this.fig.x.scale, px, L.map.X), toY = py => invertMap(yLay, yScale, py, yMap);
    const dx = p.x - d.start.x, dy = p.y - d.start.y, o = d.orig, r5 = v => (Number.isFinite(v) ? +v.toPrecision(5) : v);
    const keys = d.set ? Object.values(d.set) : ['x1', 'x2', 'y1', 'y2'].filter(k => Number.isFinite(o[k]));
    keys.forEach(k => {
      if (!Number.isFinite(o[k])) return;
      const isX = k[0] === 'x', v = isX ? toX(L.map.X(o[k]) + dx) : toY(yMap(o[k]) + dy);
      if (Number.isFinite(v)) h[k] = r5(v);
    });
  }

  /** The analysis log: what was done to the data, kept in the project (and in saved project files). */
  _log(action, detail = '') {
    const L = (this.project.log = this.project.log || []);
    L.push({ t: new Date().toISOString(), a: action, d: String(detail), sheet: this.sheet?.name || '', graph: this.graph?.name || '' });
    if (L.length > 1000) L.splice(0, L.length - 1000);
  }
  _logText() {
    return [`Data Plotter analysis log — ${new Date().toISOString()}`, ...(this.project.log || []).map(e => `${e.t.replace('T', ' ').slice(0, 19)}\t${e.a}\t${e.d}${e.sheet ? `\t[sheet: ${e.sheet}]` : ''}`)].join('\n');
  }

  _toggleZoom() { this._zoomMode = !this._zoomMode; this.$('[data-act="zoom"]')?.setAttribute('aria-pressed', String(this._zoomMode)); this.canvas.style.cursor = this._zoomMode ? 'zoom-in' : ''; }

  /** Plot setup: choose the sheet, type, X, Y columns and errors explicitly (like Origin's Plot Setup). */
  _plotSetup() {
    const st = { sheet: this.sheet.id, type: 'line', x: '', ys: new Set([...this.selCols].map(colLetter)), yerr: '', xerr: '', target: this.fig.series.length && !this.fig.layout ? 'add' : 'new' };
    const sh = () => this._sheetById(st.sheet);
    { const s = sh(), xj = s.columns.findIndex(c => c.role === 'X'); st.x = xj >= 0 ? colLetter(xj) : ''; st.ys.delete(st.x); if (!st.ys.size) s.columns.forEach((c, j) => { if (c.role === 'Y') st.ys.add(colLetter(j)); }); }
    const wrap = document.createElement('div');
    wrap.className = 'dp-modal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', 'Plot setup');
    const colOpts = (cur, blank) => this._colOptions(sh(), cur, blank);
    const draw = () => {
      const s = sh(), fam = st.type === 'hist' || st.type === 'box' || st.type === 'violin', map = st.type === 'heatmap' || st.type === 'contour';
      wrap.innerHTML = `<div class="dp-dialog dp-setup">
        <header><b>Plot setup</b><button type="button" class="dp-x" data-close aria-label="Close">×</button></header>
        <div class="dp-opts">
          <label>Sheet<select data-s="sheet">${this.project.sheets.map(x => `<option value="${x.id}" ${x.id === st.sheet ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
          <label>Plot type<select data-s="type">${opts(SERIES_TYPES, st.type)}</select></label>
          ${fam ? '' : `<label>X<select data-s="x">${colOpts(st.x, 'row number')}</select></label>`}
          ${fam || map ? '' : `<label>Y error<select data-s="yerr">${colOpts(st.yerr, 'none')}</select></label><label>X error<select data-s="xerr">${colOpts(st.xerr, 'none')}</select></label>`}
          <label>Into<select data-s="target"><option value="new" ${st.target === 'new' ? 'selected' : ''}>a new graph</option><option value="add" ${st.target === 'add' ? 'selected' : ''} ${this.fig.layout ? 'disabled' : ''}>the current graph (${esc(this.graph.name)})</option></select></label>
        </div>
        <div class="dp-setup-cols"><div class="dp-sub">${map ? 'Choose exactly two columns: Y, then Z' : fam ? 'Columns to show (one plot each)' : 'Y columns (one plot each)'}</div>
          <div class="dp-setup-list">${s.columns.map((c, j) => { const L = colLetter(j), numeric = c.values.some(v => typeof v === 'number'); return `<label class="${numeric ? '' : 'off'}"><input type="checkbox" data-y="${L}" ${st.ys.has(L) ? 'checked' : ''} ${numeric && L !== st.x ? '' : 'disabled'}><b>${L}</b><span>${richHtml(c.name || '', { plain: true }) || '—'}${c.units ? ` (${esc(c.units)})` : ''}</span><small>${ROLES[c.role]}</small></label>`; }).join('')}</div></div>
        <footer><span>${st.ys.size} column${st.ys.size === 1 ? '' : 's'} chosen</span><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-ok ${st.ys.size ? '' : 'disabled'}>Plot</button></footer></div>`;
    };
    draw();
    document.body.appendChild(wrap);
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esck); };
    const esck = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esck);
    wrap.addEventListener('change', e => {
      const k = e.target.dataset.s;
      if (k) { st[k] = e.target.value; if (k === 'sheet') { st.ys.clear(); st.x = ''; st.yerr = ''; st.xerr = ''; } if (k === 'x') st.ys.delete(st.x); }
      else if (e.target.dataset.y) { if (e.target.checked) st.ys.add(e.target.dataset.y); else st.ys.delete(e.target.dataset.y); }
      draw();
    });
    wrap.addEventListener('click', e => {
      if (e.target === wrap || e.target.closest('[data-close]')) return close();
      if (!e.target.closest('[data-ok]')) return;
      const s = sh(), ys = [...st.ys].sort((a, b) => letterIndex(a) - letterIndex(b));
      if (!ys.length) return;
      const map = st.type === 'heatmap' || st.type === 'contour';
      if (map && ys.length !== 2) return showMessage('A map needs X plus two chosen columns: Y and Z.', 'info');
      this._snap();
      // one family of plots per graph (curves, histograms, box/violin, maps), as with the toolbar buttons
      const family = t => (t === 'hist' ? 'hist' : t === 'box' || t === 'violin' || t === 'strip' ? 'dist' : t === 'heatmap' || t === 'contour' ? 'map' : t === 'barh' || t === 'dotrow' ? 'rows' : 'xy');
      const mixed = this.fig.series.some(x => family(x.type) !== family(st.type)) || (map && this.fig.series.length) || this.fig.polar;
      if (st.target === 'new' || this.fig.layout || this.fig.canvas || mixed) { const g = newGraph(s.name); this.project.graphs.push(g); this.project.graph = g.id; if (st.target === 'add' && mixed) showMessage('These plots went into a new graph: a graph holds one kind of plot (curves, histograms, box plots or a map).', 'info'); }
      const fig = this.fig, pc = this._colours(), fam = st.type === 'hist' || st.type === 'box' || st.type === 'violin';
      if (map) fig.series.push({ ...newSeries(s.id, st.x, ys[0], fig.series.length, pc), type: st.type, z: ys[1], label: findColumn(s, ys[1])?.name || ys[1] });
      else ys.forEach(y => fig.series.push({ ...newSeries(s.id, fam ? '' : st.x, y, fig.series.length, pc), type: st.type, yerr: fam ? '' : st.yerr, xerr: fam ? '' : st.xerr, label: findColumn(s, y)?.name || y }));
      const lab = c => (c ? (c.units ? `${c.name || 'x'} (${c.units})` : c.name || '') : '');
      if (!fam && (!fig.x.label || fig.x.label === 'x')) fig.x.label = lab(findColumn(s, st.x)) || fig.x.label;
      if (!map && ys.length === 1 && (!fig.y.label || fig.y.label === 'y')) fig.y.label = lab(findColumn(s, ys[0])) || fig.y.label;
      this.project.active = s.id; this.sel = { kind: 'series', index: fig.series.length - 1 }; this.tab = 'plot';
      close();
      this._changed({ sheet: true });
    });
    wrap.querySelector('select')?.focus();
  }

  _shortcuts() {
    const wrap = document.createElement('div');
    wrap.className = 'dp-modal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', 'Keyboard shortcuts');
    wrap.innerHTML = `<div class="dp-dialog dp-keys"><header><b>Keyboard shortcuts</b><button type="button" class="dp-x" data-close aria-label="Close">×</button></header><table>${SHORTCUTS.map(([k, d]) => `<tr><th><kbd>${esc(k)}</kbd></th><td>${esc(d)}</td></tr>`).join('')}</table></div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esck); };
    const esck = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esck);
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  }

  /** Warnings about the current graph, and the fits and statistics of the project, under the graph. */
  _results() {
    const host = this.$('[data-results]'); if (!host) return;
    const hide = this._hiddenWarn || new Set(), warns = [];
    if (!this.fig.layout) {
      const data = seriesData(this.fig, id => this._sheetById(id));
      data.forEach(d => { if (d.s.visible !== false && !d.x.length && !d.grid && !d.stats) warns.push({ id: `empty:${this.graph.id}:${d.k}`, text: `“${d.s.label || d.s.y}” has no points to show (check its X and Y columns).`, act: 'ser', k: d.k }); });
      const hidden = this.fig.series.filter(x => x.visible === false).length;
      if (hidden) warns.push({ id: `hidden:${this.graph.id}:${hidden}`, text: `${hidden} plot${hidden === 1 ? ' is' : 's are'} hidden.` });
    }
    const reps = (this.project.reports || []);
    reps.filter(r => r.kind === 'fit' && r.graph === this.graph.name && r.warnings?.length).slice(-3).forEach(r => warns.push({ id: `fit:${r.id}`, text: `Fit of ${r.series} (${r.model}): ${r.warnings[0]}${r.warnings.length > 1 ? ` (+${r.warnings.length - 1} more)` : ''}`, fit: r.id }));
    const shown = warns.filter(w => !hide.has(w.id));
    const mine = reps.filter(r => (r.kind === 'fit' && r.graph === this.graph.name) || r.kind === 'stats').slice(-12).reverse();
    const chip = r => (r.kind === 'fit'
      ? `<button type="button" class="dp-chip" data-act="res-fit" data-id="${r.id}" title="${esc(r.text || '')}"><b>Fit</b> ${esc(r.series)} · ${esc(r.model)} <small>R² ${Number.isFinite(r.r2) ? r.r2.toFixed(4) : '—'}</small>${r.warnings?.length ? '<i>⚠</i>' : ''}</button>`
      : `<button type="button" class="dp-chip" data-act="res-stats" data-id="${r.id}"><b>${esc({ summary: 'Statistics', ttest: 't-test', anova: 'ANOVA', corr: 'Correlation' }[r.test] || 'Stats')}</b> ${esc((r.columns || []).join(', ').slice(0, 40))}</button>`);
    host.innerHTML = `${shown.map(w => `<div class="dp-warnbar" role="status"><span>⚠ ${esc(w.text)}</span>${w.fit ? `<button type="button" class="dp-link" data-act="res-fit" data-id="${w.fit.slice(0)}">Show</button>` : ''}<button type="button" class="dp-x" data-act="warn-hide" data-w="${esc(w.id)}" aria-label="Dismiss">×</button></div>`).join('')}
      ${mine.length ? `<div class="dp-resrow ${this.resOpen ? 'open' : ''}"><button type="button" class="dp-restoggle" data-act="res-toggle" aria-expanded="${Boolean(this.resOpen)}">Results (${mine.length}) ${this.resOpen ? '▾' : '▸'}</button>${this.resOpen ? `<div class="dp-chips">${mine.map(chip).join('')}</div>` : `<span class="dp-reslast">${chip(mine[0])}</span>`}</div>` : ''}`;
  }

  _base() { return (this.fig.series[0] && findColumn(this._sheetById(this.fig.series[0].sheet), this.fig.series[0].y)?.name) || this.sheet.name || 'figure'; }

  // ═══ worksheet ═══════════════════════════════════════════════════════════
  _rows(s) { return Math.max(0, ...s.columns.map(c => c.values.length)); }

  /** The open project's markup rule (literal _ unless it is an older project kept on the short rule). */
  _mk() { setShortMarkup(this.project.shortMarkup === true); }

  // ═══ import ══════════════════════════════════════════════════════════════
  async _importFiles(files) {
    // several text files: one window, the same settings for all of them
    const texts = files.filter(f => !/\.xlsx?$/i.test(f.name));
    if (texts.length > 1) {
      const loaded = await Promise.all(texts.map(async f => ({ name: f.name, text: await f.text() })));
      this._importDialog({ ...loaded[0], batch: loaded.slice(1) });
      files = files.filter(f => /\.xlsx?$/i.test(f.name));
    }
    for (const f of files) {
      if (/\.xlsx$/i.test(f.name)) {
        try { const Z = await loadJSZip(); const sheets = await readXlsx(await f.arrayBuffer(), Z); this._importDialog({ name: f.name, xlsx: sheets }); } catch (err) { showMessage(err.message); }
      } else if (/\.xls$/i.test(f.name)) showMessage('Old .xls files can’t be read here: save it as .xlsx or CSV and import that.');
      else this._importDialog({ name: f.name, text: await f.text() });
    }
  }

  _pasteDialog() {
    this._importDialog({ name: 'Pasted', text: '', paste: true });
  }

  _pasteText(text) {
    const s = this.sheet;
    // into the selected cell: values only, from that cell on (like Excel)
    if (this.cellSel) {
      const r = parsePaste(text, { header: false, units: false });
      if (!r.columns.length) return;
      this._snap();
      const { r: r0, c: c0 } = this._block();
      r.columns.forEach((col, k) => {
        while (s.columns.length <= c0 + k) s.columns.push(newColumn('Y', []));
        const t = s.columns[c0 + k];
        col.values.forEach((v, i) => { while (t.values.length < r0 + i) t.values.push(null); t.values[r0 + i] = v; });
      });
      this.cellSel = { r0, c0, r1: r0 + Math.max(...r.columns.map(c => c.values.length)) - 1, c1: c0 + r.columns.length - 1 };
      this._changed({ sheet: true });
      return;
    }
    // into the selected column (from the first row), else as new columns
    const r = parsePaste(text, { header: 'auto' });
    if (!r.columns.length) return;
    this._snap();
    const at = this.selCols.size ? Math.min(...this.selCols) : -1;
    const emptySheet = s.columns.every(c => !c.values.some(v => v !== null && v !== ''));
    if (emptySheet) { s.columns = assignRoles(r.columns.map(c => ({ ...newColumn(), ...c }))); }
    else if (at >= 0) r.columns.forEach((c, k) => { const t = s.columns[at + k]; if (t) { t.values = c.values; if (c.name) t.name = c.name; if (c.units) t.units = c.units; } else s.columns.push({ ...newColumn('Y'), ...c }); });
    else s.columns.push(...r.columns.map(c => ({ ...newColumn(c.text ? 'L' : 'Y'), ...c })));
    this._changed({ sheet: true });
    showMessage(`Pasted ${r.columns.length} column${r.columns.length === 1 ? '' : 's'} × ${Math.max(...r.columns.map(c => c.values.length))} rows.`, 'info');
  }

  /** Import wizard with a live preview: separator, header and units rows, comments, decimal comma, target. */
  _importDialog(src) {
    const o = { delimiter: 'auto', custom: '', skip: 0, comment: '#%!', header: 'auto', units: 'auto', decimalComma: 'auto', target: src.batch ? 'combine' : 'new', sheet: 0 };
    const wrap = document.createElement('div');
    wrap.className = 'dp-modal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', 'Import data');
    const tri = (k, l) => `<label>${l}<select data-o="${k}"><option value="auto">Auto</option><option value="yes">Yes</option><option value="no">No</option></select></label>`;
    wrap.innerHTML = `<div class="dp-dialog">
      <header><b>${src.paste ? 'Paste data' : `Import ${esc(src.name)}`}</b><button type="button" class="dp-x" data-close aria-label="Close">×</button></header>
      ${src.paste ? '<textarea data-paste-text placeholder="Paste columns here (Ctrl/⌘+V): from Excel, Origin, a CSV or a text file" spellcheck="false"></textarea>' : ''}
      <div class="dp-opts">
        ${src.xlsx ? `<label>Sheet<select data-o="sheet">${src.xlsx.map((s, k) => `<option value="${k}">${esc(s.name)}</option>`).join('')}</select></label>` : `<label>Separator<select data-o="delimiter">${opts({ ...DELIMITERS, custom: 'Other…' }, 'auto')}</select></label><label data-custom hidden>Character<input data-o="custom" maxlength="3" size="3"></label>
        <label>Skip first lines<input type="number" min="0" value="0" data-o="skip"></label><label>Comment lines start with<input data-o="comment" value="#%!" size="5"></label>`}
        ${tri('header', 'First row = names')}${tri('units', 'Units row')}${src.xlsx ? '' : tri('decimalComma', 'Decimal comma (1,5)')}
        ${src.batch ? `<label>${src.batch.length + 1} files<select data-o="target"><option value="combine">one sheet: X from the first, the Y columns of every file</option><option value="new">a sheet for each file</option></select></label>` : ''}
        <label ${src.batch ? 'hidden' : ''}>Put into<select data-o="target"><option value="new">a new sheet</option><option value="append">new columns in “${esc(this.sheet.name)}”</option><option value="replace">“${esc(this.sheet.name)}” (replace)</option></select></label>
      </div>
      <div class="dp-preview" data-preview></div>
      <footer><span data-summary></span><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-ok>Import</button></footer></div>`;
    document.body.appendChild(wrap);
    const q = s => wrap.querySelector(s);
    let result = null;
    const tv = v => (v === 'yes' ? true : v === 'no' ? false : 'auto');
    const parseText = text => parseDelimited(text, { delimiter: o.delimiter === 'custom' ? (o.custom || ',') : o.delimiter, skip: Number(o.skip) || 0, comment: o.comment, header: tv(o.header), units: tv(o.units), decimalComma: tv(o.decimalComma) });
    const parse = () => {
      try {
        if (src.xlsx) { const rows = src.xlsx[Number(o.sheet)]?.rows || []; const r = rowsToColumns(rows, { header: tv(o.header), units: tv(o.units) }); result = { ...r, rows }; }
        else {
          const text = src.paste ? q('[data-paste-text]').value : src.text;
          result = parseText(text);
        }
      } catch (err) { result = null; q('[data-preview]').innerHTML = `<p class="dp-err">${esc(err.message)}</p>`; return; }
      const cols = result.columns, n = Math.max(0, ...cols.map(c => c.values.length));
      const roles = assignRoles(cols.map(c => ({ ...c })));
      q('[data-preview]').innerHTML = cols.length ? `<table class="dp-table"><thead><tr><th></th>${cols.map((c, j) => `<th class="role-${roles[j].role}"><div class="dp-h1"><b>${colLetter(j)}</b><span>${ROLES[roles[j].role]}</span></div><div class="dp-h2">${richHtml(c.name) || '<i>—</i>'}</div><div class="dp-h3">${richHtml(c.units) || '&nbsp;'}</div></th>`).join('')}</tr></thead>
        <tbody>${Array.from({ length: Math.min(n, 8) }, (_, i) => `<tr><th>${i + 1}</th>${cols.map(c => `<td class="${typeof c.values[i] === 'string' ? 'txt' : ''}">${esc(fmt(c.values[i]))}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="dp-err">No columns found yet.</p>';
      const dname = { ',': 'comma', '\t': 'tab', ';': 'semicolon', ws: 'spaces', '|': 'bar' }[result.delimiter] || `“${result.delimiter}”`;
      q('[data-summary]').textContent = cols.length ? `${cols.length} column${cols.length === 1 ? '' : 's'} × ${n} rows${src.xlsx ? '' : ` · separated by ${dname}${result.decimalComma ? ' · decimal comma' : ''}`}` : '';
      q('[data-ok]').disabled = !cols.length;
    };
    wrap.addEventListener('input', e => {
      const k = e.target.dataset.o;
      if (k) { o[k] = e.target.value; if (k === 'delimiter') q('[data-custom]').hidden = e.target.value !== 'custom'; }
      parse();
    });
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esck); };
    const esck = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esck);
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
    q('[data-ok]').addEventListener('click', () => {
      if (!result?.columns.length) return;
      this._snap();
      const cols = assignRoles(result.columns.map(c => ({ ...newColumn(), ...c })));
      const base = (src.xlsx ? src.xlsx[Number(o.sheet)].name : src.name).replace(/\.[^.]+$/, '').slice(0, 28) || 'Data';
      const s = this.sheet;
      const empty = s.columns.every(c => !c.values.some(v => v !== null && v !== ''));
      if (src.batch) {
        // the same settings for every file
        const files = [{ name: src.name, cols }, ...src.batch.map(f => { try { return { name: f.name, cols: assignRoles(parseText(f.text).columns.map(c => ({ ...newColumn(), ...c }))) }; } catch { return { name: f.name, cols: [] }; } })];
        const stem = n => n.replace(/\.[^.]+$/, '').slice(0, 28);
        if (o.target === 'combine') {
          const all = [...files[0].cols];
          files.forEach((f, k) => { if (k) all.push(...f.cols.filter(c => c.role !== 'X')); });
          files.forEach((f, k) => f.cols.forEach(c => { if (c.role !== 'X' && (k || files.length > 1)) c.name = `${stem(f.name)}${c.name ? `: ${c.name}` : ''}`; }));
          const ns = newSheet(`${stem(files[0].name)} +${files.length - 1}`, all); this.project.sheets.push(ns); this.project.active = ns.id;
        } else files.forEach(f => { const ns = newSheet(stem(f.name), f.cols); this.project.sheets.push(ns); this.project.active = ns.id; });
        const bad = files.filter(f => !f.cols.length).map(f => f.name);
        if (bad.length) showMessage(`No columns found in ${bad.join(', ')} with these settings.`);
      } else if (o.target === 'replace' || (o.target === 'new' && empty)) { s.columns = cols; if (empty) s.name = base; }
      else if (o.target === 'append') s.columns.push(...cols.map(c => (c.role === 'X' ? { ...c, role: 'X' } : c)));
      else { const ns = newSheet(base, cols); this.project.sheets.push(ns); this.project.active = ns.id; }
      this.selCols = new Set(); this.activeCol = -1;
      this._log(src.paste ? 'Paste' : 'Import', `${src.paste ? 'pasted text' : src.name}${src.batch ? ` + ${src.batch.length} files` : ''}: ${result.columns.length} columns → ${o.target}`);
      close();
      this._changed({ sheet: true });
      // nothing is plotted on its own: the empty graph shows "What next?" with recipes that fit these columns
    });
    if (src.paste) setTimeout(() => q('[data-paste-text]').focus(), 30);
    parse();
  }

  _example() {
    this._snap();
    const E = [], dos = [], up = [], err = [], T = [], rate = [];
    for (let i = 0; i <= 120; i++) { const e = -6 + i * 0.1; E.push(+e.toFixed(2)); const g = (c, w, a) => a * Math.exp(-((e - c) ** 2) / (2 * w * w)); dos.push(+(g(-3.2, 0.6, 1.8) + g(-1.1, 0.35, 2.6) + g(1.4, 0.5, 1.2) + 0.15).toFixed(4)); up.push(+(g(-2.8, 0.7, 1.5) + g(-0.6, 0.4, 2.1) + g(2.1, 0.6, 1.0) + 0.1).toFixed(4)); }
    for (let k = 0; k < 9; k++) { const t = 300 + k * 50; T.push(t); rate.push(+(1e13 * Math.exp(-0.62 / (8.617e-5 * t)) * (1 + 0.04 * Math.sin(k * 1.7))).toPrecision(4)); err.push(+(rate[k] * 0.08).toPrecision(3)); }
    const s1 = newSheet('DOS', [
      { ...newColumn('X', E), name: 'E − E_{F}', units: 'eV' }, { ...newColumn('Y', dos), name: 'Pt d', units: 'states/eV' }, { ...newColumn('Y', up), name: 'Pt d + CO', units: 'states/eV' }]);
    const s2 = newSheet('Arrhenius', [{ ...newColumn('X', T), name: 'T', units: 'K' }, { ...newColumn('Y', rate), name: 'k', units: 's^{-1}' }, { ...newColumn('yEr', err), name: 'σ(k)', units: 's^{-1}' }]);
    this.project.sheets = [s1, s2]; this.project.active = s1.id;
    const fig = newFigure(); const pc = paletteColours(fig.palette);
    fig.x.label = 'E − E_{F} (eV)'; fig.y.label = 'PDOS (states/eV)';
    fig.series = [{ ...newSeries(s1.id, 'A', 'B', 0, pc), label: 'Pt(111) d' }, { ...newSeries(s1.id, 'A', 'C', 1, pc), label: 'Pt(111) d + CO*', dash: 'dash' }];
    fig.texts = [{ text: '(a)', x: 0.04, y: 0.08, size: null, color: '#000000' }];
    const g2 = newFigure(); g2.y.scale = 'log'; g2.x.label = 'T (K)'; g2.y.label = 'k (s^{-1})';
    g2.series = [{ ...newSeries(s2.id, 'A', 'B', 0, pc), type: 'linesym', yerr: 'C', label: 'k(T)' }];
    this.project.graphs = [newGraph('PDOS', fig), newGraph('Arrhenius', g2)]; this.project.graph = this.project.graphs[0].id;
    this.selCols.clear(); this.sel = { kind: 'page', index: null };
    this._changed({ sheet: true });
  }

  // ═══ plotting ════════════════════════════════════════════════════════════
  /** Plot the selected columns (or every Y column) against their X column, as Origin does. */
  _plot(type) {
    const s = this.sheet, cols = s.columns;
    if (type === 'heatmap' || type === 'contour') return this._plotMap(type);
    let ys = [...this.selCols].sort((a, b) => a - b).filter(j => cols[j] && cols[j].role !== 'X' && cols[j].role !== 'L' && cols[j].role !== 'N' && cols[j].role !== 'yEr' && cols[j].role !== 'xEr');
    if (!ys.length) ys = cols.map((c, j) => (c.role === 'Y' ? j : -1)).filter(j => j >= 0);
    ys = ys.filter(j => cols[j].role !== 'Z');
    if (!ys.length) return showMessage('Set at least one column to Y (or click Y column headers), then plot.', 'info');
    if (!ys.some(j => cols[j].values.some(v => typeof v === 'number'))) return showMessage('The chosen columns have no numbers yet: import or paste data first.', 'info');
    this._snap();
    const selX = [...this.selCols].find(j => cols[j]?.role === 'X') ?? [...this.selCols].find(j => cols[j]?.role === 'L');
    // data from another sheet than the current graph shows gets its own graph (like a new graph window in Origin)
    // a graph holds one family of plots: x–y curves, histograms, box/violin plots (maps are always on their own)
    const fam = t => (t === 'hist' ? 'hist' : t === 'box' || t === 'violin' || t === 'strip' ? 'dist' : t === 'heatmap' || t === 'contour' ? 'map' : t === 'barh' || t === 'dotrow' ? 'rows' : 'xy');
    if (this.fig.layout || this.fig.polar || this.fig.canvas || (this.fig.series.length && (!this.fig.series.some(x => x.sheet === s.id) || this.fig.series.some(x => fam(x.type) !== fam(type))))) { const g = newGraph(s.name); this.project.graphs.push(g); this.project.graph = g.id; }
    const pc = this._colours(), fig = this.fig;
    const start = fig.series.length;
    ys.forEach((j, n) => {
      let xj = selX ?? -1;
      if (xj < 0) for (let k = j - 1; k >= 0; k--) if (cols[k].role === 'X') { xj = k; break; }
      if (xj < 0) xj = cols.findIndex(c => c.role === 'X');
      if (xj < 0) xj = cols.findIndex(c => c.role === 'L');
      const err = cols[j + 1]?.role === 'yEr' ? colLetter(j + 1) : '';
      const xerr = cols.find(c => c.role === 'xEr') ? colLetter(cols.findIndex(c => c.role === 'xEr')) : '';
      if (type === 'hist' || type === 'box' || type === 'violin') xj = -1;   // distributions use the Y values only
      const ser = newSeries(s.id, xj >= 0 ? colLetter(xj) : '', colLetter(j), start + n, pc);
      Object.assign(ser, { type, yerr: err, xerr, label: cols[j].name || colLetter(j) });
      fig.series.push(ser);
    });
    // axis titles from the columns, the first time
    if (type === 'hist') { const yc0 = cols[ys[0]]; if (!fig.x.label || fig.x.label === 'x') fig.x.label = yc0.units ? `${yc0.name || 'value'} (${yc0.units})` : yc0.name || 'value'; if (!fig.y.label || fig.y.label === 'y') fig.y.label = 'Count'; }
    const xc = type === 'hist' || type === 'box' || type === 'violin' ? null : cols[cols.findIndex(c => c.role === 'X')];
    if ((!fig.x.label || fig.x.label === 'x') && xc) fig.x.label = xc.units ? `${xc.name || 'x'} (${xc.units})` : xc.name || 'x';
    const yc = cols[ys[0]];
    if ((!fig.y.label || fig.y.label === 'y') && yc) fig.y.label = ys.length === 1 ? (yc.units ? `${yc.name || 'y'} (${yc.units})` : yc.name || 'y') : (yc.units ? `y (${yc.units})` : 'y');
    this.sel = { kind: 'series', index: fig.series.length - 1 }; this.tab = 'plot';
    this._changed();
  }

  /** Heat map or contour from X, Y and Z columns (selected, or the columns with those roles). */
  _plotMap(type) {
    const s = this.sheet, cols = s.columns, sel = [...this.selCols].sort((a, b) => a - b);
    const pick = role => sel.find(j => cols[j]?.role === role) ?? cols.findIndex(c => c.role === role);
    let xj = pick('X'), yj = sel.find(j => cols[j]?.role === 'Y') ?? cols.findIndex(c => c.role === 'Y'), zj = pick('Z');
    if (zj < 0 && sel.length === 3) [xj, yj, zj] = sel;
    if (zj < 0) { const ysAll = cols.map((c, j) => (c.role === 'Y' ? j : -1)).filter(j => j >= 0); if (ysAll.length >= 2) [yj, zj] = ysAll; }
    if (xj < 0 || yj < 0 || zj < 0) return showMessage('A heat map needs three columns: set their roles to X, Y and Z (or select three columns in that order).', 'info');
    this._snap();
    if (this.fig.layout || this.fig.canvas || this.fig.series.length) { const g = newGraph(`${s.name} map`); this.project.graphs.push(g); this.project.graph = g.id; }
    const fig = this.fig, lab = c => (c.units ? `${c.name || 'x'} (${c.units})` : c.name || '');
    fig.series.push({ ...newSeries(s.id, colLetter(xj), colLetter(yj), 0, this._colours()), z: colLetter(zj), type, levels: 8, lines: type === 'heatmap' ? false : undefined, label: cols[zj].name || 'z' });
    fig.x.label = lab(cols[xj]) || 'x'; fig.y.label = lab(cols[yj]) || 'y'; fig.zLabel = lab(cols[zj]); fig.x.mirror = 'ticks'; fig.legend.show = false;
    this.sel = { kind: 'series', index: fig.series.length - 1 }; this.tab = 'plot';
    this._changed();
  }

  /** Paint the figure to the screen, scaled to fit the graph area. */
  // ── text objects: select, move, rotate, edit in place (Origin-style) ────────────────────────────
  /** A click on a text. Returns false when the click belongs to something else (a legend without Ctrl). */
  _clickText(t, e, p) {
    const mod = e.ctrlKey || e.metaKey, add = e.shiftKey, now = performance.now();
    let ref = t.ref;
    const m = /^dlab:(\d+):/.exec(ref);
    if (ref.startsWith('legend:') && !mod && !add) return false;      // the legend box is selected and dragged as a whole
    if (m && !mod) ref = `dlab:${m[1]}`;                               // first click: all labels of that plot
    const was = this.tsel?.refs || [], last = this._lastTextClick;
    let refs = [ref], mode = 'move';
    if (add || (mod && !m && !ref.startsWith('legend:'))) refs = was.includes(ref) ? was.filter(r => r !== ref) : [...was, ref];
    else if (was.length === 1 && was[0] === ref && last && last.ref === ref && !last.moved && now - last.t > 350) mode = this.tsel.mode === 'rotate' ? 'move' : 'rotate';   // second click after a pause
    else if (was.includes(ref) && was.length > 1) refs = was;          // keep a multiple selection to drag it
    this._setTextSel(refs.length ? refs : null, mode);
    this._lastTextClick = { t: now, ref, moved: false };
    if (this.tsel) { this._drag = { kind: 'tmove', start: p, orig: this._tselOrig(), moved: false }; this.canvas.setPointerCapture(e.pointerId); }
    this._panel(); this._draw();
    return true;
  }
  _setTextSel(refs, mode = 'move') {
    this.tsel = refs && refs.length ? { refs, mode: refs.length === 1 ? mode : 'move' } : null;
    const one = this.tsel?.refs.length === 1 ? /^item:(\d+)$/.exec(this.tsel.refs[0]) : null;
    this.sel = !this.tsel ? { kind: 'page', index: null } : one ? { kind: 'text', index: Number(one[1]) } : { kind: 'textobj', index: null };
    if (this.tsel) this.tab = 'text';
  }
  /** The first drawn text of a selection ref (what you see: size, colour, bold … also when nothing was set). */
  _tsDrawn(ref) { return this._layout?.texts ? textsOf(this._layout, ref)[0] || null : null; }
  /** The value of a text setting over the selection: { v, mixed }. */
  _tsVal(key) {
    const vals = (this.tsel?.refs || []).map(ref => {
      const t = this._tsDrawn(ref); if (!t) return undefined;
      if (key === 'rotate') return Math.round(-t.angle * 180 / Math.PI * 10) / 10 || 0;
      if (key === 'size') return Math.round(t.size * 10) / 10;
      if (key === 'borderColor') return typeof t.border === 'string' ? t.border : '';
      if (key === 'bgMode') return !t.bg ? 'none' : t.bg === 'white' ? 'white' : 'colour';
      return t[key];
    });
    const v = vals[0], mixed = vals.some(x => x !== v);
    return { v, mixed };
  }
  _tsClearOverrides(ref, key) { const m = /^dlab:(\d+)$/.exec(ref); if (m) Object.values(this.fig.series[Number(m[1])]?.labelOverrides || {}).forEach(o => delete o[key]); }
  /** Set (or with null clear) one setting on every selected text: a plot's labels as a group also lose that setting on single labels. */
  _tsApply(key, v, { snap = true, panel = true } = {}) {
    if (!this.tsel) return;
    if (snap) this._snap();
    this.tsel.refs.forEach(ref => {
      const st = this._tstyle(ref); if (!st) return;
      if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) delete st[key]; else st[key] = v;
      this._tsClearOverrides(ref, key);
    });
    this._save(); this._draw(); if (panel) this._panel();
  }
  /** The text settings, for the panel and the floating toolbar (fields that differ between the selected texts say "mixed"). */
  _tsFields(compact = false) {
    const V = k => this._tsVal(k), hex = c => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : /^#[0-9a-f]{3}$/i.test(c || '') ? `#${c.slice(1).split('').map(x => x + x).join('')}` : '#000000');
    const mixedOpt = m => (m ? '<option value="__mixed" selected disabled>— mixed —</option>' : '');
    const tog = (k, label, title) => { const q = V(k); return `<button type="button" class="dp-tbtn${q.v && !q.mixed ? ' on' : ''}${q.mixed ? ' mixed' : ''}" data-act="ts-toggle" data-key="${k}" title="${title}" aria-pressed="${Boolean(q.v && !q.mixed)}">${label}</button>`; };
    const sz = V('size'), col = V('color'), rot = V('rotate');
    if (compact) {
      return `<button type="button" class="dp-tbtn" data-act="ts-size" data-d="-1" title="Smaller (1 pt)">A−</button><input type="number" step="0.5" min="3" max="96" data-ts="size" value="${sz.mixed ? '' : sz.v ?? ''}" placeholder="${sz.mixed ? 'mixed' : ''}" title="Size (pt)"><button type="button" class="dp-tbtn" data-act="ts-size" data-d="1" title="Larger (1 pt)">A+</button>
        ${tog('bold', '<b>B</b>', 'Bold')}${tog('italic', '<i>I</i>', 'Italic')}${tog('underline', '<u>U</u>', 'Underline')}
        <input type="color" data-ts="color" value="${hex(col.v)}" title="${col.mixed ? 'Colour (mixed)' : 'Colour'}">
        <input type="number" step="1" min="-180" max="180" data-ts="rotate" value="${rot.mixed ? '' : rot.v ?? 0}" placeholder="${rot.mixed ? 'mixed' : ''}" title="Rotation (°, counter-clockwise)"><span class="dp-tunit">°</span>`;
    }
    const font = V('font'), al = V('align'), bgm = V('bgMode'), bgc = V('bg'), bc = V('borderColor'), ls = V('lineSpacing');
    return `<div class="dp-row2"><label class="dp-f"><span>Font</span><select data-ts="font">${mixedOpt(font.mixed)}<option value="" ${!font.mixed && !font.v ? 'selected' : ''}>Automatic (figure font)</option>${TEXT_FONTS.map(f => `<option ${!font.mixed && font.v === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
        <label class="dp-f"><span>Size (pt)</span><input type="number" step="0.5" min="3" max="96" data-ts="size" value="${sz.mixed ? '' : sz.v ?? ''}" placeholder="${sz.mixed ? 'mixed' : 'auto'}"></label></div>
      <div class="dp-tstyle">${tog('bold', '<b>B</b>', 'Bold')}${tog('italic', '<i>I</i>', 'Italic')}${tog('underline', '<u>U</u>', 'Underline')}
        <label class="dp-f dp-inl"><span>Colour${col.mixed ? ' (mixed)' : ''}</span><input type="color" data-ts="color" value="${hex(col.v)}"></label><button type="button" class="btn btn-ghost" data-act="ts-auto" data-key="color" title="Back to the automatic colour">Auto</button></div>
      <div class="dp-row2"><label class="dp-f"><span>Rotation (°)</span><input type="number" step="1" min="-180" max="180" data-ts="rotate" value="${rot.mixed ? '' : rot.v ?? 0}" placeholder="${rot.mixed ? 'mixed' : ''}" title="Counter-clockwise, as in Origin"></label>
        <label class="dp-f"><span>Align</span><select data-ts="align">${mixedOpt(al.mixed)}${['left', 'center', 'right'].map(a => `<option value="${a}" ${!al.mixed && al.v === a ? 'selected' : ''}>${a[0].toUpperCase() + a.slice(1)}</option>`).join('')}</select></label></div>
      <div class="dp-row2"><label class="dp-f"><span>Background</span><select data-ts="bgMode">${mixedOpt(bgm.mixed)}${[['none', 'None'], ['white', 'White'], ['colour', 'Colour…']].map(([v, l]) => `<option value="${v}" ${!bgm.mixed && bgm.v === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        ${!bgm.mixed && bgm.v === 'colour' ? `<label class="dp-f"><span>Background colour</span><input type="color" data-ts="bg" value="${hex(bgc.v)}"></label>` : '<span></span>'}</div>
      <div class="dp-row2"><label class="dp-check"><input type="checkbox" data-ts="border" ${bc.v && !bc.mixed ? 'checked' : ''}> Border</label>${bc.v && !bc.mixed ? `<label class="dp-f"><span>Border colour</span><input type="color" data-ts="borderColor" value="${hex(bc.v === true ? '#000000' : bc.v)}"></label>` : '<span></span>'}</div>
      <label class="dp-f"><span>Line spacing (× size)</span><input type="number" step="0.05" min="0.8" max="3" data-ts="lineSpacing" value="${ls.mixed ? '' : ls.v ?? ''}" placeholder="${ls.mixed ? 'mixed' : 'auto (1.25)'}"></label>`;
  }
  /** The floating text toolbar (like Origin's Mini Toolbar), just above the selected text(s). */
  _textToolbar() {
    const wrap = this.$('[data-wrap]'); if (!wrap) return;
    let bar = wrap.querySelector('[data-ttb]');
    const T = this.tsel && this._layout?.texts ? this.tsel.refs.flatMap(r => textsOf(this._layout, r)) : [];
    if (!T.length || this._drag?.moved) { bar?.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.className = 'dp-ttb'; bar.dataset.ttb = ''; wrap.appendChild(bar); }
    const html = this._tsFields(true);
    if (!bar.contains(document.activeElement) && bar._html !== html) { bar.innerHTML = html; bar._html = html; }
    const k = this._view.k, x0 = Math.min(...T.map(t => t.bbox.x)), y0 = Math.min(...T.map(t => t.bbox.y));
    const left = this.canvas.offsetLeft + x0 * k, top = this.canvas.offsetTop + y0 * k - (bar.offsetHeight || 30) - 8;
    bar.style.left = `${Math.max(4, Math.min(left, wrap.clientWidth - (bar.offsetWidth || 300) - 4))}px`;
    bar.style.top = `${Math.max(4, top < 4 ? this.canvas.offsetTop + Math.max(...T.map(t => t.bbox.y + t.bbox.h)) * k + 8 : top)}px`;
  }
  /** The style object of a text (created when missing); a text box is its own style. */
  _tstyle(ref) { const sl = textSlot(this.fig, ref); if (!sl) return null; if (sl.key === null) return sl.obj; if (!sl.obj[sl.key] || typeof sl.obj[sl.key] !== 'object') sl.obj[sl.key] = {}; return sl.obj[sl.key]; }
  _tselOrig() {
    return (this.tsel?.refs || []).map(ref => {
      const st = textSlot(this.fig, ref); if (!st) return null;
      const own = st.key === null ? st.obj : st.obj[st.key] || {};
      const T = this._layout?.texts ? textsOf(this._layout, ref) : [];
      const box = T.length ? { x0: Math.min(...T.map(t => t.bbox.x)), y0: Math.min(...T.map(t => t.bbox.y)), x1: Math.max(...T.map(t => t.bbox.x + t.bbox.w)), y1: Math.max(...T.map(t => t.bbox.y + t.bbox.h)) } : null;
      return { ref, item: st.key === null, x: own.x, y: own.y, dx: Number(own.dx) || 0, dy: Number(own.dy) || 0, rot: own.rotate, box };
    }).filter(Boolean);
  }
  /** Move texts by (dx, dy) points: a text box keeps its place as a fraction of the plot; other texts an offset from their automatic place. */
  _moveTexts(orig, dx, dy) {
    const P = this._layout.plot, r1 = v => Math.round(v * 10) / 10, { W, H } = figureSizePt(this.fig);
    // texts stay on the page: the move (of all selected texts together) stops at the edges
    const cl = (d, lo, hi) => (lo > hi ? d : Math.max(lo, Math.min(hi, d)));
    orig.forEach(o => { if (o.box) { dx = cl(dx, -o.box.x0, W - o.box.x1); dy = cl(dy, -o.box.y0, H - o.box.y1); } });
    orig.forEach(o => {
      const st = this._tstyle(o.ref); if (!st) return;
      if (o.item) { st.x = o.x + dx / P.w; st.y = o.y + dy / P.h; } else { st.dx = r1(o.dx + dx); st.dy = r1(o.dy + dy); if (!st.dx) delete st.dx; if (!st.dy) delete st.dy; }
    });
  }
  _rotateTexts(orig, deg) { orig.forEach(o => { const st = this._tstyle(o.ref); if (st) st.rotate = deg; }); }
  /** The rotation handle of the selection: above the top edge of the text (its own "up"), and the centre it turns about. */
  _rotHandle() {
    if (!this.tsel || this.tsel.mode !== 'rotate' || !this._layout?.texts) return null;
    const T = this.tsel.refs.flatMap(ref => textsOf(this._layout, ref)); if (!T.length) return null;
    const t = T[0], k = this._view.k, up = [Math.sin(t.angle), -Math.cos(t.angle)];
    const top = [(t.poly[0][0] + t.poly[1][0]) / 2, (t.poly[0][1] + t.poly[1][1]) / 2];
    return { x: top[0] + up[0] * 14 / k, y: top[1] + up[1] * 14 / k, from: { x: top[0], y: top[1] }, c: { x: t.x, y: t.y } };
  }
  _drawTextSel(ctx) {
    if (!this._layout) return;
    const k = this._view.k;
    ctx.save(); ctx.strokeStyle = '#2f81f7'; ctx.lineWidth = 1 / k;
    if (this.tsel) {
      const T = this.tsel.refs.flatMap(ref => textsOf(this._layout, ref));
      if (!T.length) this.tsel = null;
      ctx.setLineDash([3 / k, 2 / k]);
      T.forEach(t => { ctx.beginPath(); t.poly.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.stroke(); });
      const hd = this._rotHandle();
      if (hd) { ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(hd.from.x, hd.from.y); ctx.lineTo(hd.x, hd.y); ctx.stroke(); ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(hd.x, hd.y, 4 / k, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(hd.c.x, hd.c.y, 2 / k, 0, 2 * Math.PI); ctx.fillStyle = '#2f81f7'; ctx.fill(); }
    }
    if (this._rubber?.on) { const r = this._rubber; ctx.setLineDash([3 / k, 2 / k]); ctx.fillStyle = 'rgba(47,129,247,0.06)'; ctx.fillRect(Math.min(r.a.x, r.b.x), Math.min(r.a.y, r.b.y), Math.abs(r.b.x - r.a.x), Math.abs(r.b.y - r.a.y)); ctx.strokeRect(Math.min(r.a.x, r.b.x), Math.min(r.a.y, r.b.y), Math.abs(r.b.x - r.a.x), Math.abs(r.b.y - r.a.y)); }
    ctx.restore();
  }
  /** Double-click: edit the words in place, in a box over the text (Enter keeps, Shift+Enter a new line, Esc cancels). */
  _editText(ref, t, custom = null) {
    const src = custom || textSource(this.fig, ref);
    if (!src) { showMessage('This text comes from the data: change it in the sheet, or in the plot’s label.', 'info'); return; }
    this.$('[data-tedit]')?.remove();
    const r = this.canvas.getBoundingClientRect(), k = this._view.k, b = t.bbox, box = document.createElement('textarea');
    box.dataset.tedit = ''; box.className = 'dp-tedit';
    const cur = src.get();
    box.value = String(cur ?? t.text ?? '').replace(/\\n/g, '\n');
    Object.assign(box.style, { position: 'fixed', left: `${r.left + b.x * k}px`, top: `${r.top + b.y * k}px`, minWidth: `${Math.max(60, b.w * k + 16)}px`, minHeight: `${Math.max(20, b.h * k)}px`, fontSize: `${Math.max(11, (t.size || 10) * k)}px`, zIndex: 50 });
    document.body.appendChild(box); box.focus(); box.select();
    let done = false;
    const finish = keep => {
      if (done) return; done = true; box.remove();
      if (!keep || box.value === String(cur ?? t.text ?? '')) return;
      this._snap(); src.set(box.value.replace(/\n/g, '\\n')); this._save(); this._panel(); this._draw();
    };
    box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
    box.addEventListener('blur', () => finish(true));
  }

  _draw() {
    const wrap = this.$('[data-wrap]'); if (!wrap || !this.ctx) return;
    const { W, H } = figureSizePt(this.fig);
    const bw = wrap.clientWidth - 32, bh = wrap.clientHeight - 32;
    const k = Math.max(0.2, Math.min(bw / W, bh / H, 4));
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(W * k * dpr); this.canvas.height = Math.round(H * k * dpr);
    this.canvas.style.width = `${Math.round(W * k)}px`; this.canvas.style.height = `${Math.round(H * k)}px`;
    this._view = { k };
    const ctx = this.ctx; ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const has = this._hasContent();
    this.$('[data-empty]').hidden = has; this.canvas.hidden = !has;
    if (!has) this._emptyCard();
    this._markupBanner();
    if (!has) { this._layout = null; this.$('[data-ttb]')?.remove(); return; }
    this._layout = this._paint(ctx, W, H, { selected: this.sel.kind === 'page' || this.sel.kind === 'plot' || this.sel.kind === 'textobj' || (this.sel.kind === 'text' && this.tsel) ? null : this.sel, colours: this._colours(), guides: this._schGuides, box: this._schBox ? { x: Math.min(this._schBox.a.x, this._schBox.b.x), y: Math.min(this._schBox.a.y, this._schBox.b.y), w: Math.abs(this._schBox.b.x - this._schBox.a.x), h: Math.abs(this._schBox.b.y - this._schBox.a.y) } : null });
    this._drawTextSel(ctx); this._textToolbar();
    const lost = this._layout.dropped;
    this._note = lost ? `${lost} point${lost === 1 ? '' : 's'} not shown (${this.fig.y.scale === 'log' || this.fig.x.scale === 'log' ? 'zero or negative on a log axis' : 'not a number'})` : '';
    const ro = this.$('[data-readout]'); if (ro && !this._hover) ro.textContent = this._note;
    this._results();
  }
  _figForDraw(fig = this.fig) {
    const out = { ...fig, fontStack: figureFontStack(fig.font), catPalette: this._catPalette() };
    // metric boxes: the text is computed from the data each time (F-ANN-04)
    if ((fig.texts || []).some(t => t.metrics)) out.texts = fig.texts.map(t => (t.metrics ? { ...t, text: this._metricsFor(t) } : t));
    // a right title made by a recipe (R² · MAE · RMSE …) is worked out from the data the same way
    // (until the user types their own right title)
    if (fig.titleRightMetrics?.metrics && fig.titleRight === fig.titleRightMetrics.text) out.titleRight = this._metricsFor(fig.titleRightMetrics);
    return out;
  }
  /** The project's category colours (value → colour), from the palettes that are switched on. */
  _catPalette() {
    const P = this.project.palettes || {}, use = this.project.palUse || { model: true, metal: true, site: true, set: true }, out = {};
    Object.keys(PALETTE_PRESETS).concat('custom').forEach(k => { if (use[k] === false) return; Object.assign(out, parseCodeMap(P[k] ?? PALETTE_PRESETS[k]?.text ?? '')); });
    return out;
  }
  _metricsFor(t, sheetOf = id => this._sheetById(id)) {
    const m = t.metrics, sh = sheetOf(m.sheet), A = findColumn(sh, m.act), Pc = findColumn(sh, m.pred), B = m.by ? findColumn(sh, m.by) : null;
    if (!A || !Pc) return t.template || '';
    const mask = i => sh.columns.some(c => c.mask?.[i]), keep = A.values.map((_, i) => !mask(i));
    return metricsText(t.template || 'R² = {R2:.3f}\\nMAE = {MAE:.3f}', A.values.filter((_, i) => keep[i]), Pc.values.filter((_, i) => keep[i]), { subset: B ? B.values.filter((_, i) => keep[i]) : null, tol: Number(m.tol) || 0.2 });
  }
  /** Has the current graph anything to draw? */
  _hasContent() { return this.fig.canvas ? true : this.fig.layout ? this.fig.layout.cells.some(id => this.project.graphs.some(g => g.id === id && (g.figure.series.length || g.figure.canvas))) : this.fig.series.length > 0; }
  /** Paint the current graph (a figure, or a layout of several graphs) into any 2D context. */
  _paint(ctx, W, H, extra = {}, graphFig = this.fig) {
    this._mk();
    const fig = this._figForDraw(graphFig);
    if (fig.layout) {
      const getFigure = id => { const g = this.project.graphs.find(x => x.id === id && !x.figure.layout); return g ? this._figForDraw(g.figure) : undefined; };
      return { ...drawLayout(ctx, fig, getFigure, id => this._sheetById(id), W, H, { colours: this._colours() }), layoutPage: true, dropped: 0 };
    }
    return drawFigure(ctx, fig, id => this._sheetById(id), W, H, { colours: this._colours(), ...extra });
  }

  /** The empty graph: "What next?" with recipes that fit the active sheet's columns, a quick X–Y plot, or the example. */
  _emptyCard() {
    const el = this.$('[data-empty]'), s = this.sheet, rows = Math.max(0, ...s.columns.map(c => c.values.length));
    if (!el) return;
    if (!rows || this.fig.layout || this.fig.canvas) {
      el.innerHTML = this.fig.layout ? '<b>Empty layout</b><span>Choose graphs for its cells in the Plot tab.</span>' : `<b>No plot yet</b><span>Import or paste data — or try the example.</span><div><button type="button" class="btn btn-ghost" data-act="example">Try with example data</button></div>`;
      return;
    }
    const sug = suggestRecipes(s), cols = s.columns.map((c, i) => ({ c, L: colLetter(i) })).filter(({ c }) => c.values.some(v => typeof v === 'number'));
    const opt = (list, pick) => list.map(({ c, L }) => `<option value="${L}" ${L === pick ? 'selected' : ''}>${esc(c.name || L)}</option>`).join('');
    const xi = s.columns.findIndex(c => c.role === 'X'), yi = s.columns.findIndex((c, i) => i !== xi && c.values.some(v => typeof v === 'number'));
    el.innerHTML = `<b>What next?</b><span>“${esc(s.name)}”: ${rows} rows, ${s.columns.length} columns.</span>
      ${sug.length ? `<div class="dp-next"><i>Figures that fit these columns</i><div class="dp-next-cards">${sug.map(r => `<button type="button" class="dp-next-card" data-act="recipes" data-rid="${r.id}" title="Suggested from the ${esc(r.why)}"><canvas data-thumb="${r.id}"></canvas><span>${esc(r.name)}</span></button>`).join('')}</div></div>` : ''}
      <div class="dp-next"><i>Or plot two columns</i><span class="dp-next-row"><select data-qx aria-label="X column"><option value="">Row number</option>${opt(cols, xi >= 0 ? colLetter(xi) : '')}</select><span>→</span><select data-qy aria-label="Y column">${opt(cols, yi >= 0 ? colLetter(yi) : '')}</select><select data-qt aria-label="Plot type">${opts({ scatter: 'Scatter', line: 'Line', linesym: 'Line + symbol', column: 'Columns' }, 'scatter')}</select><button type="button" class="btn btn-primary" data-act="quick-plot">Plot</button></span></div>
      <div class="dp-next"><button type="button" class="btn btn-ghost" data-act="recipes">All recipes…</button></div>`;
    if (sug.length) requestAnimationFrame(() => this._drawThumbs(el, s));
  }
  /** Older projects keep bare _x / ^x as sub/superscripts: a one-time offer to switch to literal underscores. */
  _markupBanner() {
    const b = this.$('[data-mkbanner]'); if (!b) return;
    const show = this.project.shortMarkup === true && !this.project.markupAsked;
    b.hidden = !show;
    if (show) b.innerHTML = `<span>This project uses the old text rule: a bare <code>_</code> or <code>^</code> makes a sub/superscript, so <code>pred_MLR</code> shows as pred<sub>M</sub>LR.</span><button type="button" class="btn btn-primary" data-act="markup-literal">Use literal underscores</button><button type="button" class="btn btn-ghost" data-act="markup-keep">Keep</button>`;
  }

  _openProject(text) {
    try {
      const p = JSON.parse(text);
      if (!p?.sheets?.length || !(p.figure || p.graphs?.length)) throw new Error('This is not a Data Plotter project file.');
      this._snap();
      // templates travel with the project file: add the ones this browser does not have yet
      const UR = Array.isArray(p.userRecipes) ? p.userRecipes : []; delete p.userRecipes;
      const addedR = this._addUserRecipes(UR);
      const T = p.templates && typeof p.templates === 'object' ? p.templates : null; delete p.templates;
      const mine = this._templates(), add = T ? Object.keys(T).filter(k => !mine[k]) : [];
      if (add.length) { add.forEach(k => { mine[k] = T[k]; }); try { localStorage.setItem(TEMPLATES, JSON.stringify(mine)); } catch { /* storage */ } }
      this.project = normaliseProject(p);
      this.selCols.clear(); this.sel = { kind: 'page', index: null };
      this._changed({ sheet: true });
      if (add.length) showMessage(`${add.length} template${add.length === 1 ? '' : 's'} from the project added: ${add.join(', ')}.`, 'info');
      if (addedR.length) showMessage(`From the project, added to My recipes: ${addedR.join(', ')}.`, 'info');
    } catch (err) { showMessage(err.message); }
  }
  // ═══ settings panel ══════════════════════════════════════════════════════
  _panel() {
    this._mk();
    const body = this.$('[data-body]'); if (!body) return;
    this.container.querySelectorAll('.dp-tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === this.tab)));
    body.innerHTML = { data: () => this._pData(), plot: () => this._pPlot(), axes: () => this._pAxes(), text: () => this._pText(), analyze: () => this._pAnalyze(), page: () => this._pPage() }[this.tab]();
    this._undoButtons();
  }

  _sub(title, inner) { return `<div class="dp-sub">${title}</div>${inner}`; }
  _sec(title, inner, cls = '') { return `<section class="dp-sec ${cls}"><h3>${title}</h3>${inner}</section>`; }
  /** A section that folds; its open state is remembered in this browser. */
  _fold(id, title, inner, def = false) {
    return `<details class="dp-sec dp-fold" data-fold="${id}" ${this._foldOpen(id, def) ? 'open' : ''}><summary><h3>${title}</h3></summary>${inner}</details>`;
  }
  _folds() { if (!this._fd) { try { this._fd = JSON.parse(localStorage.getItem(FOLDS) || '{}') || {}; } catch { this._fd = {}; } } return this._fd; }
  _foldOpen(id, def = false) { const F = this._folds(); return id in F ? F[id] : def; }
  _setFold(id, open) { this._folds()[id] = Boolean(open); try { localStorage.setItem(FOLDS, JSON.stringify(this._fd)); } catch { /* fine */ } }

  /** A setting changed in the panel (data-k="group.key"). commit: false while typing/dragging (no undo step yet). */
  _input(el, commit) {
    const k = el.dataset.k;
    if (!k) return;
    const [grp, key] = k.split('.');
    let v = el.type === 'checkbox' ? el.checked : el.value;
    const numeric = el.type === 'number';
    if (numeric) v = el.value === '' ? null : num(el.value);
    if (!this._typing && grp !== 'an') { this._snap(); this._typing = true; }
    if (commit) this._typing = false;
    const S = this.fig.series[this.sel.index];
    switch (grp) {
      case 'sheet': this.sheet[key] = v; this._renderSheet(); break;
      case 'col': {
        const c = this.sheet.columns[this.activeCol]; if (!c) return;
        if (key === 'orderText') c.order = parseOrder(v);
        else if (key === 'orderPreset') { if (ORDER_PRESETS[v]) c.order = [...ORDER_PRESETS[v].order]; this._panel(); }
        else c[key] = v;
        this._renderSheet(); break;
      }
      case 'tf': {
        if (key.startsWith('agg:')) { const set = new Set(String(this.tf.agg).split(',').filter(Boolean)); if (v) set.add(key.slice(4)); else set.delete(key.slice(4)); this.tf.agg = [...set].join(','); return; }
        this.tf[key] = v;
        if (key === 'codePreset' && CODE_PRESETS[v]) { this.tf.codeText = codeMapText(CODE_PRESETS[v].map); this._panel(); }
        if (/^d\d$/.test(key)) this._panel();
        return;
      }
      case 'ser': if (!S) return; if (key === 'spanWidthPct') { if (v > 0) S.spanWidth = Math.min(1, Math.max(0.1, v / 100)); break; } if (key === 'spanPreset') { if (BAND_PRESETS[v]) Object.assign(S, Object.fromEntries(Object.entries(BAND_PRESETS[v]).filter(([q]) => q !== 'label'))); break; } if (key === 'sheet') { S.sheet = v; S.x = ''; S.y = ''; S.yerr = ''; S.xerr = ''; } else S[key] = numeric && v === null && key === 'offset' ? 0 : v; break;
      case 'ax': {
        const a = this.fig[this.axisTab];
        if (key === 'breakFrom' || key === 'breakTo') { a.break = { ...(a.break || {}), [key === 'breakFrom' ? 'from' : 'to']: v }; if (!Number.isFinite(a.break.from) && !Number.isFinite(a.break.to)) delete a.break; }
        else a[key] = key === 'minor' || key === 'rotate' ? Number(v) : v;
        break;
      }
      case 'wf': this.fig.waterfall = { ...(this.fig.waterfall || {}), [key]: v }; break;
      case 'an': this.an[key] = key === 'ser' ? Number(v) : v; if (key === 'model') this.an.p0 = ''; break;
      case 'shp': { const h = (this.fig.shapes || [])[this.sel.index]; if (h) h[key] = v; break; }
      case 'sch': {
        const h = this.sel.kind === 'sch' ? this.fig.canvas?.shapes[this.sel.index] : null; if (!h) return;
        if (key === 'rowsText') h.rows = parseBoxRowsKeep(v, h.rows);
        else if (key === 'noFill') { if (v) { h.lastFill = h.fill; h.fill = 'none'; } else h.fill = h.lastFill && h.lastFill !== 'none' ? h.lastFill : '#86b6ef'; }
        else if (key === 'noStroke') { if (v) { h.lastStroke = h.stroke; h.stroke = 'none'; } else h.stroke = h.lastStroke && h.lastStroke !== 'none' ? h.lastStroke : '#0b0b0b'; }
        else h[key] = numeric && v === null ? 0 : v;
        break;
      }
      case 'lay': {
        const L = this.fig.layout; if (!L) return;
        if (key.startsWith('inset')) { const m = { insetX: 'x', insetY: 'y', insetW: 'w', insetH: 'h' }[key]; if (m && Number.isFinite(v)) L.inset[m] = v; else if (key === 'insetLegend') L.insetLegend = v; }
        else L[key] = key === 'rows' ? Math.max(1, Number(v) || 1) : key === 'legendCols' ? Math.max(1, Number(v) || 1) : v;
        break;
      }
      case 'leg': this.fig.legend[key] = v; break;
      case 'txt': { const t = this.fig.texts[this.sel.index]; if (t) t[key] = v; break; }
      case 'fig':
        if (key === 'page') { const p = PAGE_PRESETS[v]; this.fig.page = v; if (p) { this.fig.widthCm = p.w; this.fig.heightCm = p.h; } }
        else if (key === 'widthCm' || key === 'heightCm') { if (v > 0) { this.fig[key] = v; this.fig.page = 'custom'; } }
        else if (key === 'widthU' || key === 'heightU') { if (v > 0) { this.fig[key === 'widthU' ? 'widthCm' : 'heightCm'] = +(v * (this.fig.sizeUnit === 'in' ? 2.54 : 1)).toFixed(4); this.fig.page = 'custom'; } }
        else if (key === 'palette') { this.fig.palette = v; const pc = this._colours(); this.fig.series.forEach((s, i) => { s.color = pc[i % pc.length]; }); }
        else this.fig[key] = v;
        break;
      default: return;
    }
    this._draw(); this._save();
    // re-render the panel only when the change alters what it shows (keep focus while typing)
    if (commit && grp === 'sch' && ['noFill', 'noStroke', 'rowsText', 'head'].includes(key)) { this._panel(); return; }
    if (commit && (['type', 'sheet', 'scale', 'enabled', 'page', 'exportFormat', 'role', 'palette', 'show', 'pos', 'format', 'fillColor', 'edge', 'labels', 'polar', 'on', 'sizeUnit', 'aspect', 'barMode', 'valueLabels', 'cellLabels', 'lineLabels', 'colorByCat', 'shapeBy', 'spansBy', 'spanPreset'].includes(key) || grp === 'lay' || (grp === 'shp' && key !== 'label') || (grp === 'an' && ['model', 'smooth', 'base', 'ser'].includes(key)))) this._panel();
  }
}

// the page’s parts, kept in their own modules
Object.assign(DataPlotterPage.prototype, schematicMethods, recipesMethods, templatesMethods, exportMethods, analyzeMethods, sheetMethods, panelsMethods);
