// Surface & Molecule Builder: crystals, slabs, molecules, clusters and heterostructures in one place.
import { BuilderViewer } from '../components/BuilderViewer.js';
import { readStructure, STRUCTURE_ACCEPT, writeCIF } from '../lib/structureFormats.js';
import { openSaveAs } from '../lib/saveAsDialog.js';
import { refuseUnordered } from '../components/OrderedStructureDialog.js';
import { requireOrdered } from '../lib/cifOrdering.js';
import { showMessage } from '../lib/notify.js';
import { sendStructure } from '../lib/structureHandoff.js';
import { fetchExamples } from '../lib/uiKit.js';
import { UndoStack, bindUndoKeys, downloadProject, parseProject, projectButtons, undoButtons } from '../lib/undoProject.js';
import { ELEMENTS } from '../data/elements.js';
import { MOLECULE_LIBRARY } from '../data/moleculeLibrary.js';
import { INTERMEDIATE_PATHWAYS } from '../data/reactionPathways.js';
import {
  add, axisNormal, boxAround, breakBond, cloneModel, copyAtoms, deleteAtoms, mergeSources, dot, emptyBox, findBonds, formula, invertSelection,
  neighbourLists, newModel, norm, pasteAtoms, pos, removeCell, rotateAtoms, rowsOf, scale, selectByElement, selectByHeight, selectConnected, selectWithin,
  setBondHidden, setElement, setFixed, setVacuum, sub, supercell, SUPERCELL_PRESETS, translateAtoms, unit, vacuumInfo, clashes, covalentRadius, inv3, mulMV, isAllMetal,
} from '../lib/builder/core.js';
import { buildSlab, cutPlanesInBulk, findTerminations, parseMiller, planePolygon, stoichiometry } from '../lib/builder/slab.js';
import { analyzeCrystal, modelFromMoyoCell, moleculePointGroup, opString, rotationOrderAboutC, symmetrizeCrystal, symmetrizeMolecule } from '../lib/builder/symmetry.js';
import { carveCluster, completeShape, familyNormals, passivate, wulffPlanes } from '../lib/builder/passivate.js';
import { buildHeterostructure, findMatches, moirePeriod, surfaceLattice } from '../lib/builder/hetero.js';
import { findSites, placeMolecule, contactsOf } from '../lib/builder/sites.js';
import { addHydrogens, cleanGeometry, fetchPubChem, growAtom, moleculeFromSmiles, perceiveBonds, setBondOrder } from '../lib/builder/chem.js';
import { qeInputFor } from '../lib/builder/qe.js';
import { loadMoyo, loadOCL } from '../lib/builder/loaders.js';
import { autoControlsTool } from '../lib/assistant/tools/autoControls.js';

const ASSIST = autoControlsTool();   // ✦ Assistant: this page's own controls as actions

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f2 = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '—');
const sub2 = s => esc(s).replace(/(\d+)/g, '<sub>$1</sub>');
/** Shift of an atom between two cells (fractional difference wrapped, measured in the second cell). */
const periodicShift = (A, a, b) => {
  const fa = mulMV(inv3(A.mat), pos(a)), fb = mulMV(inv3(A.mat), pos(b));
  return norm(mulMV(A.mat, fa.map((x, k) => { const t = fb[k] - x; return t - Math.round(t); })));
};
const lcm = (a, b) => { const g = (x, y) => (y ? g(y, x % y) : x); return a * b / g(a, b); };

/** The panel groups its tabs by task: a 3-way switch, then one row of sub-tabs. */
const TAB_GROUPS = [
  ['structure', 'Structure', [['structure', 'Cell'], ['edit', 'Edit atoms'], ['symmetry', 'Symmetry']]],
  ['surfaces', 'Surfaces', [['surface', 'Surface'], ['passivate', 'Passivate'], ['cluster', 'Cluster'], ['hetero', 'Hetero']]],
  ['molecules', 'Molecules', [['molecules', 'Library'], ['build', 'Build']]],
];
const GROUP_OF = Object.fromEntries(TAB_GROUPS.flatMap(([g, , tabs]) => tabs.map(([t]) => [t, g])));
const TAB_ICON = {
  structure: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5L12 12l8-4.5M12 12v9"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  symmetry: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/>',
  surface: '<path d="M3 15l9 4 9-4"/><path d="M3 11l9 4 9-4"/><path d="M3 7l9-4 9 4-9 4z"/>',
  passivate: '<circle cx="12" cy="12" r="8"/><path d="M9 8v8M15 8v8M9 12h6"/>',
  cluster: '<circle cx="12" cy="12" r="8"/><circle cx="9" cy="10" r="1.6"/><circle cx="14.5" cy="9" r="1.6"/><circle cx="11" cy="15" r="1.6"/><circle cx="15.5" cy="14" r="1.6"/>',
  hetero: '<rect x="4" y="5" width="16" height="5" rx="1.5"/><rect x="4" y="14" width="16" height="5" rx="1.5"/>',
  molecules: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
  build: '<circle cx="8" cy="15" r="3"/><circle cx="16" cy="8" r="3"/><path d="M10.2 13l3.6-3"/><path d="M18 15v6M15 18h6"/>',
};
const ED_ICON = {
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  cut: '<circle cx="6" cy="18" r="2.6"/><circle cx="18" cy="18" r="2.6"/><path d="M7.8 16.2 17 4M16.2 16.2 7 4"/>',
  paste: '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3.5h6v1M9 11h6M9 15h4"/>',
  delete: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.8 7l.9 13h8.6l.9-13M10 10.5v6.5M14 10.5v6.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7"/>',
  cursor: '<path d="M6 3.5l12.5 8-5.6 1.3 3.1 6.1-2.3 1.2-3.1-6.1L6.5 18z"/>',
};
const ico = (path, size = 14) => `<svg class="sb-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const SITE_COLOURS = { top: 0x22c55e, bridge: 0x3b82f6, 'hollow-fcc': 0xf59e0b, 'hollow-hcp': 0xef4444, 'hollow-3': 0xa855f7, 'hollow-4': 0xec4899 };
const EXAMPLES = [['builder_Pt_fcc.cif', 'Pt (fcc)'], ['builder_Si_diamond.cif', 'Si (diamond)'], ['builder_TiO2_rutile.cif', 'TiO₂ rutile'], ['builder_SrTiO3_perov.cif', 'SrTiO₃'], ['builder_GaAs_zb.cif', 'GaAs'], ['builder_graphite.cif', 'Graphite'], ['builder_hBN.cif', 'h-BN'], ['builder_MoS2_2H.cif', 'MoS₂ (2H)']];

/** Adsorbate fragments of the reaction-pathway tools, as extra library entries. */
function fragmentEntries() {
  const seen = new Set(), out = [];
  INTERMEDIATE_PATHWAYS.forEach(p => (p.templates || []).forEach(t => {
    if (!t.atoms?.length || seen.has(t.id)) return;
    seen.add(t.id);
    out.push({ id: `frag-${t.id}`, name: `*${t.label || t.id}`, formula: t.label || t.id, category: 'adsorbates (fragments)', geometry: 'fragment', source: 'Adsorbate fragment from the Reaction Pathways tool (binding atom first).',
      anchor: t.bindingAtom || 0, atoms: t.atoms.map(a => [a.element, a.x, a.y, a.z]), bonds: [] });
  }));
  return out;
}

const siteGroup = st => `${st.type}|${st.elements}`;

export class StructureBuilderPage {
  /** ✦ Assistant: the page's visible settings and buttons (read from the page), applied like clicks. */
  assistantSpec() { return ASSIST.spec(this); }
  assistantApply(changes) { return ASSIST.apply(this, changes); }
  constructor(container, appState, navigate) {
    this.container = container; this.appState = appState; this.navigate = navigate;
    this.docs = []; this.activeDocId = null; this.panes = []; this.activePane = 0; this.layout = 'tabs'; this.linkViews = false; this.resultsNewWindow = true;
    this.popout = /#builder-popout=([\w-]+)/.exec(location.hash)?.[1] || null;
    this.clipboard = null; this.tab = 'structure'; this.selectedBond = -1;
    this.slab = { bulk: null, hkl: '1 1 1', info: null, term: 0, planes: 6, vacuum: 15, fix: 2, symmetric: false, preview: false };
    this.sym = { tol: 0.01, data: null, pg: null, show: false };
    this.place = { molecule: null, anchor: 0, orientation: 'upright', spin: 0, tilt: 0, height: '', sites: null, site: -1, side: 'top', category: 'gas' };
    this.cluster = { shape: 'sphere', radius: 6, planes: [{ hkl: '1 1 1', d: 6 }, { hkl: '1 0 0', d: 6.5 }], wulff: [{ hkl: '1 1 1', g: 1.0 }, { hkl: '1 0 0', g: 1.15 }], size: 6, polygon: 'hexagon', rotation: 0, centre: 'atom', minNb: 1, passivate: 'auto', crowded: false, vacuum: 10, family: true };
    this.pas = { side: 'bottom', mode: 'H', crowded: false };
    this.het = { B: null, matches: null, idx: 0, maxStrain: 3, maxAtoms: 300, maxArea: 400, strainOn: 'top', distance: 3.3, shift: [0, 0], vacuum: 15, hklB: '0 0 1', planesB: 1 };
    this.library = [...MOLECULE_LIBRARY, ...fragmentEntries()];
    this._theme = e => this.panes.forEach(p => p.viewer?.setTheme(e.detail.isLight));
    window.addEventListener('theme-changed', this._theme);
  }

  // ═══ workspace: several structures, each in its own window ═══════════════
  get doc() { return this.docs.find(d => d.id === this.activeDocId) || null; }
  get model() { return this.doc?.model ?? null; }
  set model(m) { if (this.doc) this.doc.model = m; else if (m) this._newDoc(m); }
  get selection() { return this.doc?.selection ?? []; }
  set selection(s) { if (this.doc) this.doc.selection = s; }
  get bonds() { return this.doc?.bonds ?? []; }
  set bonds(b) { if (this.doc) this.doc.bonds = b; }
  get viewer() { return this.panes[this.activePane]?.viewer; }
  get undo() { return this.doc?.undo || { record() {}, reset() {}, recordSoon() {} }; }
  _paneEl(k = this.activePane) { return this.container.querySelector(`.sb-pane[data-pane="${k}"]`); }

  _makeUndo(doc) {
    const u = new UndoStack({
      capture: () => ({ model: doc.model, selection: doc.selection }),
      restore: s => { doc.model = s.model; doc.selection = s.selection || []; if (doc.id === this.activeDocId) this._show({ record: false }); else this._renderDocPanes(doc); },
      onChange: () => { this.undoUI?.update(); this._persistSoon(); },
    });
    if (doc._undoList) { u.list = doc._undoList; u.index = doc._undoIndex; delete doc._undoList; delete doc._undoIndex; }
    return u;
  }

  /** A new window for a structure. Shown in the active pane (tabs) or in the next pane (split views). */
  _newDoc(model, { select = [], fit = true, title = null, id = null, popped = false, show = true } = {}) {
    if (this.popout && this.docs.length) {   // a popped-out window holds one structure: new ones go to the main window
      this._post({ type: 'new-doc', title: title || model.title, model });
      showMessage(`“${title || model.title || 'structure'}” opened as a new window in the main builder.`, 'info');
      return null;
    }
    this._backToSelect();
    const doc = { id: id || `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: title || model.title || 'structure', model, selection: select, bonds: [], popped };
    doc.undo = this._makeUndo(doc);
    this.docs.push(doc);
    if (show && !popped) {
      if (this.layout === 'float') { this._assignPanes(); this.activePane = this.panes.findIndex(p => p.docId === doc.id); this._buildPanes(); }
      else {
        let k = this.activePane;
        if (this.panes.length > 1 && this.panes[k]?.docId && this.docs.some(d => d.id === this.panes[k].docId && d.id !== doc.id)) {
          const free = this.panes.findIndex(p => !p.docId);
          k = free >= 0 ? free : (k + 1) % this.panes.length;
        }
        this.panes[k].docId = doc.id;
        this.activePane = k;
      }
      this.activeDocId = doc.id;
      this._markActivePane();
      this._show({ record: false, fit });
      doc.undo.reset();
    }
    this._docsChanged();
    return doc;
  }

  _closeDoc(id) {
    const k = this.docs.findIndex(d => d.id === id);
    if (k < 0) return;
    const [doc] = this.docs.splice(k, 1);
    if (doc.popped) this._post({ type: 'bring-back', id, close: true });
    this._closed = { title: doc.title, model: doc.model, selection: doc.selection };
    this.panes.forEach(p => { if (p.docId === id) p.docId = null; });
    if (this.layout === 'float') this._assignPanes();
    else this.panes.forEach(p => { if (!p.docId) { const free = this.docs.find(d => !d.popped && !this.panes.some(q => q.docId === d.id)); if (free) p.docId = free.id; } });
    this.activeDocId = this.panes[this.activePane]?.docId || this.panes.find(p => p.docId)?.docId || null;
    if (this.layout === 'float') this._buildPanes(); else { this._renderAllPanes(); this._afterActivate(); }
    this._docsChanged();
  }

  _docsChanged() {
    this._renderDocTabs();
    this._post({ type: 'docs', list: this.docs.map(d => ({ id: d.id, title: d.title, formula: formula(d.model.atoms), popped: d.popped })) });
    this._persistSoon();
  }

  _renderDocTabs() {
    const bar = this.container.querySelector('#sb-doctabs');
    if (!bar) return;
    bar.innerHTML = this.docs.map(d => `<span class="sb-doctab ${d.id === this.activeDocId ? 'on' : ''} ${d.popped ? 'popped' : ''}" data-doc-tab="${d.id}" title="${esc(d.title)} — ${esc(formula(d.model.atoms))}${d.popped ? ' (in its own browser window)' : ''}"><button data-doc-show="${d.id}">${d.popped ? '⇱ ' : ''}${esc(d.title)}<small>${sub2(formula(d.model.atoms))}</small></button>${this.popout ? '' : `<button class="sb-doctab-x" data-doc-close="${d.id}" aria-label="Close ${esc(d.title)}">×</button>`}</span>`).join('')
      + (this.popout ? '' : `<button class="sb-doctab-new" data-act="new-window" title="New window: open a file, an example, a molecule or an empty box">＋</button>${this._closed ? `<button class="sb-doctab-new" data-act="reopen-closed" title="Reopen “${esc(this._closed.title)}”">↺ Reopen</button>` : ''}`);
  }

  /** How many panes each layout has; floating windows: one per structure. */
  _assignPanes() {
    const n = { tabs: 1, split2: 2, grid4: 4 }[this.layout];
    const shown = this.docs.filter(d => !d.popped);
    if (this.layout === 'float') {
      const old = new Map(this.panes.map(p => [p.docId, p]));
      this.panes = shown.map((d, k) => ({ docId: d.id, box: old.get(d.id)?.box || { x: 16 + 28 * (k % 8), y: 12 + 28 * (k % 8), w: 520, h: 380 } }));
      if (!this.panes.length) this.panes = [{ docId: null, box: { x: 16, y: 12, w: 520, h: 380 } }];
    } else {
      const ids = this.panes.map(p => p.docId).filter(id => shown.some(d => d.id === id));
      shown.forEach(d => { if (ids.length < n && !ids.includes(d.id)) ids.push(d.id); });
      this.panes = Array.from({ length: n }, (_, k) => ({ docId: ids[k] || null }));
      if (this.activeDocId && shown.some(d => d.id === this.activeDocId) && !this.panes.some(p => p.docId === this.activeDocId)) this.panes[0].docId = this.activeDocId;
    }
    this.activePane = Math.max(0, this.panes.findIndex(p => p.docId === this.activeDocId));
  }

  _startCard() {
    return `<div class="sb-empty-card"><h3>Start a structure</h3>
      <label class="sb-drop"><input type="file" accept="${STRUCTURE_ACCEPT}" data-open hidden><b>Open a file</b><span>CIF, POSCAR, QE input/output, XSF, XYZ or MOL — or drop it here</span></label>
      <div class="sb-empty-row"><button class="btn btn-ghost" data-act="new-box">Empty box</button><button class="btn btn-ghost" data-act="go-molecules">Molecule from the library</button><button class="btn btn-ghost" data-act="go-build">Draw / SMILES</button></div>
      <div class="sb-empty-ex"><span>Examples:</span>${EXAMPLES.map(([f, l]) => `<button class="pk-test-btn" data-example="${f}">${l}</button>`).join('')}</div>
      ${this.docs.length ? `<div class="sb-empty-ex"><span>Or show an open window:</span>${this.docs.filter(d => !d.popped).map(d => `<button class="pk-test-btn" data-doc-show="${d.id}">${esc(d.title)}</button>`).join('')}</div>` : ''}</div>`;
  }

  /** (Re)create the panes and their 3D viewers for the current layout. */
  _buildPanes() {
    (this._paneViewers || []).forEach(v => v.dispose());
    this._paneViewers = [];
    const host = this.container.querySelector('#sb-panes');
    host.className = `sb-panes sb-l-${this.layout}`;
    host.innerHTML = this.panes.map((p, k) => `<div class="sb-pane" data-pane="${k}" ${p.box ? `style="left:${p.box.x}px;top:${p.box.y}px;width:${p.box.w}px;height:${p.box.h}px"` : ''}>
      <div class="sb-pane-head" ${this.layout === 'float' ? 'data-pane-drag' : ''}><span class="sb-pane-title"></span>
        ${this.popout ? '' : `<button data-pane-pop="${k}" title="Pop out into its own browser window">⇱</button>`}${this.layout === 'float' && !this.popout ? `<button data-pane-close="${k}" title="Close this window">×</button>` : ''}</div>
      <div class="sb-canvas-wrap"><canvas aria-label="3D structure"></canvas><div class="sb-empty" hidden></div><div class="sb-hud" aria-live="polite"></div><div class="sb-legend" hidden></div></div></div>`).join('');
    this.panes.forEach((p, k) => {
      const canvas = host.querySelector(`.sb-pane[data-pane="${k}"] canvas`);
      p.viewer = new BuilderViewer(canvas, {
        onPointerDown: () => this._activatePane(k),
        onSelectionChange: sel => { const d = this._paneDoc(k); if (!d) return; d.selection = sel; this.selectedBond = -1; this._hud(); this._refreshPanelLight(); this._persistSoon(); },
        onBondClick: b => { this.selectedBond = b; if (b >= 0 && this.tab !== 'edit') this._tab('edit'); else this._panel(); },
        onMoveEnd: moved => this._applyMove(moved),
        liveBonds: (m, sel) => { this._liveContacts(m, sel); return findBonds(m, { includeHidden: true }); },
        onSiteClick: s => { this.place.site = s; this._drawSites(); this._panel(); },
        onCamera: v => { if (!this.linkViews) return; const view = v.getView(); this.panes.forEach(q => { if (q.viewer && q.viewer !== v && q.viewer.model) q.viewer.setView(view); }); },
        onDropOutside: (indices, x, y) => this._dropAtoms(k, indices, x, y),
        lockMove: () => false,
        // the shared tool rail: one mouse mode for every window, Delete and Undo of the active window
        onModeChange: mode => { this.mouseMode = mode; this.panes.forEach(q => { if (q.viewer && q.viewer !== p.viewer) q.viewer.setMode(mode); }); },
        onDelete: () => this._action('delete'),
        undo: () => this.undoProxy.undo(),
        canUndo: () => Boolean(this._paneDoc(k)?.undo.canUndo),
        redo: () => this.undoProxy.redo(),
        canRedo: () => Boolean(this._paneDoc(k)?.undo.canRedo),
        // the toolbar's Element and Freeze act on this window's selection, like the Edit tab
        onChangeElement: sym => { this._activatePane(k); if (this.selection.length) this._set(setElement(this.model, this.selection, sym), { select: this.selection }); },
        onFreeze: on => { this._activatePane(k); if (this.selection.length) this._set(setFixed(this.model, this.selection, on), { select: this.selection }); },
        onLockChange: on => this.panes.forEach(q => { if (q.viewer && q.viewer !== p.viewer && q.viewer.locked !== on) q.viewer.setLocked(on); }),
        fileName: () => (this._paneDoc(k)?.title || 'structure').replace(/[^\w.-]+/g, '_'),
        // the user's own axes belong to the structure (saved with the window and in project files)
        getAxes: () => { const d = this._paneDoc(k); if (!d) return null; if (!Array.isArray(d.axes)) d.axes = []; return d.axes; },
        onAxesChange: axes => { const d = this._paneDoc(k); if (d) { d.axes = axes; this._persistSoon(); } },
      });
      p.viewer.setMode(this.mouseMode || 'select');
      // measurements belong to the structure shown in the pane, not to the pane
      p.viewer.viewTools.store = { get: () => this._paneDoc(k)?.measurements || [], set: r => { const d = this._paneDoc(k); if (d) { d.measurements = r; this._persistSoon(); } } };
      this._paneViewers.push(p.viewer);
    });
    if (this.layout === 'float') this._bindFloat(host);
    this._renderAllPanes();
    this._afterActivate();
  }

  _paneDoc(k) { return this.docs.find(d => d.id === this.panes[k]?.docId) || null; }

  _renderAllPanes() { this.panes.forEach((_, k) => this._renderPane(k)); }

  _renderDocPanes(doc) { this.panes.forEach((p, k) => { if (p.docId === doc.id) this._renderPane(k); }); }

  _renderPane(k, { fit = false } = {}) {
    const p = this.panes[k], el = this._paneEl(k), doc = this._paneDoc(k);
    if (!el || !p.viewer) return;
    el.querySelector('.sb-pane-title').innerHTML = doc ? `${esc(doc.title)} <small>${sub2(formula(doc.model.atoms))}</small>` : '<small>empty — open or pick a structure</small>';
    const empty = el.querySelector('.sb-empty');
    empty.hidden = Boolean(doc);
    if (!doc) { empty.innerHTML = this._startCard(); p.viewer.setModel({ title: '', mat: null, atoms: [], pbc: [false, false, false] }, []); el.querySelector('.sb-hud').innerHTML = ''; return; }
    doc.bonds = doc.model.atoms.length <= 6000 ? findBonds(doc.model, { includeHidden: true }) : [];
    doc.selection = (doc.selection || []).filter(i => i < doc.model.atoms.length);
    const first = p.shownDoc !== doc.id;
    p.viewer.setModel(doc.model, doc.bonds, { fit: fit || first });
    if (fit || first) requestAnimationFrame(() => p.viewer?.fit());   // again once the pane has its final size
    p.shownDoc = doc.id;
    p.viewer.setSelection(doc.selection, { silent: true });
    if (k !== this.activePane) el.querySelector('.sb-hud').innerHTML = `<b>${sub2(formula(doc.model.atoms))}</b> · ${doc.model.atoms.length} atoms`;
  }

  _activatePane(k) {
    if (k === this.activePane && this.panes[k]?.docId === this.activeDocId) return;
    if (this.slab.preview) { this.slab.preview = false; this.viewer?.setOverlay('planes', null); this.viewer?.setOverlay('ghost', null); this._renderPane(this.activePane); }
    this.viewer?.setOverlay('sites', null); this.viewer?.setOverlay('symmetry', null); this._legend('');
    this.activePane = k;
    this.activeDocId = this.panes[k]?.docId || null;
    this._afterActivate();
  }

  _markActivePane() { this.container.querySelectorAll('.sb-pane').forEach(el => el.classList.toggle('active', Number(el.dataset.pane) === this.activePane)); }

  _afterActivate() {
    this._markActivePane();
    this.selectedBond = -1; this.sym.data = null; this.sym.pg = null; this.place.sites = null;
    this._renderDocTabs(); this.undoUI?.update(); this._hud(); this._panel();
    this._persistSoon();
  }

  /** Show a structure in the active pane (tabs) or bring its pane forward. */
  _showDoc(id) {
    const doc = this.docs.find(d => d.id === id);
    if (!doc) return;
    if (doc.popped) { this._post({ type: 'focus', id }); showMessage(`“${doc.title}” is in its own browser window.`, 'info'); return; }
    const k = this.panes.findIndex(p => p.docId === id);
    if (k >= 0 && this.layout !== 'tabs') { this._activatePane(k); return; }
    if (this.layout === 'float') { this._assignPanes(); this._buildPanes(); return; }
    this.panes[this.activePane].docId = id;
    this.activeDocId = id;
    this._renderPane(this.activePane);
    this._afterActivate();
  }

  _setLayout(layout) {
    this.layout = layout;
    this._assignPanes();
    this._buildPanes();
    this.container.querySelectorAll('[data-layout]').forEach(b => b.classList.toggle('on', b.dataset.layout === layout));
  }

  _bindFloat(host) {
    host.querySelectorAll('[data-pane-drag]').forEach(h => {
      h.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        const pane = h.closest('.sb-pane'), k = Number(pane.dataset.pane), sx = e.clientX, sy = e.clientY, x0 = pane.offsetLeft, y0 = pane.offsetTop;
        h.setPointerCapture(e.pointerId);
        const move = ev => { pane.style.left = `${Math.max(0, x0 + ev.clientX - sx)}px`; pane.style.top = `${Math.max(0, y0 + ev.clientY - sy)}px`; };
        const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); this.panes[k].box = { ...this.panes[k].box, x: pane.offsetLeft, y: pane.offsetTop }; this._persistSoon(); };
        h.addEventListener('pointermove', move); h.addEventListener('pointerup', up);
        this._activatePane(k);
        host.appendChild(pane);   // bring to front
      });
    });
    const ro = new ResizeObserver(entries => entries.forEach(en => { const el = en.target, k = Number(el.dataset.pane); if (this.panes[k]?.box) this.panes[k].box = { ...this.panes[k].box, w: el.offsetWidth, h: el.offsetHeight }; }));
    host.querySelectorAll('.sb-pane').forEach(el => ro.observe(el));
    this._floatRO?.disconnect(); this._floatRO = ro;
  }

  // ═══ layout ═══════════════════════════════════════════════════════════════
  render() {
    const pop = this.popout;
    if (pop) document.documentElement.classList.add('pk-popout');
    this.container.innerHTML = `<div class="sb-layout ${pop ? 'sb-popout' : ''}">
      <section class="sb-stage">
        <div class="sb-toolbar" role="toolbar" aria-label="Viewer tools">
          <div class="sb-seg" role="group" aria-label="View direction"><button data-view="a" title="Look along a">a</button><button data-view="b" title="Look along b">b</button><button data-view="c" title="Look along c">c</button><button data-view="top" title="Look down onto the a–b plane (surface)">⊤</button><button data-view="reset" title="Fit and reset the view">⤢</button></div>
          <div class="sb-seg" role="group" aria-label="Clipboard"><button data-act="copy" title="Copy selected atoms (Ctrl/⌘+C) — the clipboard is shared by all windows">Copy</button><button data-act="cut" title="Cut (Ctrl/⌘+X)">Cut</button><button data-act="paste" title="Paste (Ctrl/⌘+V) into the active window">Paste</button></div>
          ${pop ? `<button class="btn btn-ghost sb-small" data-act="bring-back" title="Close this browser window and show the structure in the main builder again">⇲ Back to the main window</button>`
            : `<div class="sb-seg" role="group" aria-label="Window layout"><button data-layout="tabs" title="One window at a time, as tabs">▭ Tabs</button><button data-layout="split2" title="Two windows side by side">◫ 2</button><button data-layout="grid4" title="Four windows">▦ 4</button><button data-layout="float" title="Floating windows you can move and resize">❐ Float</button></div>
          <label class="sb-link" title="Rotating one window rotates the others the same way"><input type="checkbox" data-link-views ${this.linkViews ? 'checked' : ''}> Link views</label>`}
          <span class="sb-undo" data-undo-slot></span>
        </div>
        <div class="sb-doctabs" id="sb-doctabs" role="tablist" aria-label="Open structures"></div>
        <div class="sb-panes" id="sb-panes"></div>
      </section>
      <aside class="sb-panel" data-group="${GROUP_OF[this.tab] || 'structure'}">
        <header class="sb-head2">
          <div class="sb-ident" data-ident></div>
          <div class="sb-more-wrap">
            <button type="button" class="sb-more" data-sb-more aria-haspopup="true" aria-expanded="false" title="Window and project: rename, duplicate, pop out, save or open a project, methods">${ico('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>', 16)}<span class="sb-sr">Window and project</span></button>
            <div class="sb-more-pop" data-sb-more-pop hidden>
              <div data-win-slot></div>
              <div class="sb-more-row"><div class="sb-proj" data-proj-slot></div><a class="sb-help" href="docs/structure-builder.html" target="_blank" rel="noopener" title="How each tool works, with references">Methods</a></div>
              ${pop ? '<p class="sb-hint sb-more-note">Popped-out window — connected to the main builder.</p>' : ''}
            </div>
          </div>
        </header>
        <div class="sb-groups" role="tablist" aria-label="Builder tasks">${TAB_GROUPS.map(([g, label, tabs]) => { const t = this._groupTab?.[g] || tabs[0][0]; return `<button type="button" role="tab" data-tab="${t}" data-group-btn="${g}" aria-selected="${GROUP_OF[this.tab] === g}">${label}</button>`; }).join('')}</div>
        <nav class="sb-tabs" role="tablist" aria-label="Builder tools">${TAB_GROUPS.flatMap(([g, , tabs]) => tabs.map(([id, label]) => `<button type="button" role="tab" data-tab="${id}" data-grp="${g}" aria-selected="${id === this.tab}">${ico(TAB_ICON[id])}<span>${label}</span></button>`)).join('')}</nav>
        <div class="sb-body" id="sb-body"></div>
        <footer class="sb-foot" data-sb-foot hidden></footer>
      </aside>
    </div>`;
    this.$ = s => this.container.querySelector(s);
    this._setupPanelChrome();
    this._setupUndo();
    this._bind();
    this._restoreWorkspace();
    this._assignPanes();
    this._buildPanes();
    this.container.querySelectorAll('[data-layout]').forEach(b => b.classList.toggle('on', b.dataset.layout === this.layout));
    this._openChannel();
    const handed = this.appState?.pendingStructure?.target === 'structure-builder' ? this.appState.pendingStructure : null;
    if (handed) { this.appState.pendingStructure = null; this._loadText(handed.name, handed.text, { select: handed.selection || [] }); }
  }

  _setupUndo() {
    const self = this;
    this.undoProxy = { undo: () => self.doc?.undo.undo(), redo: () => self.doc?.undo.redo(), get canUndo() { return Boolean(self.doc?.undo.canUndo); }, get canRedo() { return Boolean(self.doc?.undo.canRedo); } };
    this.undoUI = undoButtons(this.undoProxy);
    this.$('[data-undo-slot]').appendChild(this.undoUI.el);
    if (!this.popout) this.$('[data-proj-slot]').appendChild(projectButtons({ onSave: () => this._saveProject(), onOpen: text => this._openProject(text) }));
    this._unbindKeys = bindUndoKeys(this.container, this.undoProxy);
  }

  // ─── keeping the windows: across tools (in memory) and reloads (session storage) ───
  _workspaceState(full = true) {
    return {
      layout: this.layout, linkViews: this.linkViews, resultsNewWindow: this.resultsNewWindow, activeDocId: this.activeDocId, activePane: this.activePane,
      panes: this.panes.map(p => ({ docId: p.docId, box: p.box })),
      docs: this.docs.map(d => ({ id: d.id, title: d.title, model: d.model, selection: d.selection, popped: d.popped, measurements: d.measurements || [], axes: d.axes || [], ...(full ? { _undoList: d.undo.list, _undoIndex: d.undo.index } : {}) })),
    };
  }

  _persistSoon() {
    if (this.popout) { this._persistPopout(); return; }
    clearTimeout(this._persistT);
    this._persistT = setTimeout(() => {
      if (this.appState) this.appState.builderWorkspace = this._workspaceState(true);
      try { sessionStorage.setItem('pk-builder-workspace', JSON.stringify(this._workspaceState(false))); } catch { /* too large or blocked: the in-memory copy still works */ }
    }, 300);
  }

  _restoreWorkspace() {
    if (this.popout) return;
    let ws = this.appState?.builderWorkspace;
    if (!ws) { try { ws = JSON.parse(sessionStorage.getItem('pk-builder-workspace') || 'null'); } catch { ws = null; } }
    if (!ws?.docs?.length) return;
    Object.assign(this, { layout: ws.layout || 'tabs', linkViews: Boolean(ws.linkViews), resultsNewWindow: ws.resultsNewWindow !== false });
    this.docs = ws.docs.map(d => { const doc = { ...d, popped: false, bonds: [] }; doc.undo = this._makeUndo(doc); if (!doc.undo.list.length) doc.undo.reset(); return doc; });
    this.panes = (ws.panes || []).map(p => ({ docId: p.docId, box: p.box }));
    this.activeDocId = ws.activeDocId || this.docs[0].id;
  }

  // ─── separate browser windows (BroadcastChannel, same browser) ───
  _openChannel() {
    if (typeof BroadcastChannel === 'undefined') return;
    this.channel = new BroadcastChannel('padarthkhoj-builder');
    this.channel.onmessage = e => this._onChannel(e.data || {});
    if (this.popout) {
      this._post({ type: 'hello', id: this.popout });
      setTimeout(() => { if (!this.docs.length) { try { const saved = JSON.parse(sessionStorage.getItem(`pk-popout-${this.popout}`) || 'null'); if (saved) this._newDoc(saved.model, { id: this.popout, title: saved.title }); } catch { /* nothing saved */ } } }, 900);
      this._unload = () => { if (this.docs[0]) this._post({ type: 'closed', id: this.popout, model: this.docs[0].model, title: this.docs[0].title }); };
      window.addEventListener('beforeunload', this._unload);
    } else {
      this._post({ type: 'main-hello' });
      this._docsChanged();
      // write the open windows at once when the page is closed or reloaded
      this._pagehide = () => { try { sessionStorage.setItem('pk-builder-workspace', JSON.stringify(this._workspaceState(false))); } catch { /* storage full */ } };
      window.addEventListener('pagehide', this._pagehide);
    }
  }

  _post(msg) { if (!this.channel || this._channelClosed) return; try { this.channel.postMessage(msg); } catch { /* window closing */ } }

  _onChannel(msg) {
    const doc = msg.id ? this.docs.find(d => d.id === msg.id) : null;
    if (msg.type === 'clipboard') { this.clipboard = msg.clip; this._refreshPanelLight(); return; }
    if (this.popout) {
      const mine = msg.id === this.popout;
      if (msg.type === 'doc' && mine && !this.docs.length) this._newDoc(msg.model, { id: msg.id, title: msg.title });
      else if (msg.type === 'main-hello' && this.docs[0]) { this._post({ type: 'announce', id: this.popout, title: this.docs[0].title, model: this.docs[0].model }); }
      else if (msg.type === 'docs') { this.remoteDocs = msg.list.filter(d => d.id !== this.popout); if (this.tab === 'edit' || this.tab === 'hetero' || this.tab === 'surface' || this.tab === 'molecules') this._panel(); }
      else if (msg.type === 'paste' && mine) this._pasteClip(msg.clip, { at: null, record: true });
      else if (msg.type === 'bring-back' && mine) { if (msg.close) window.removeEventListener('beforeunload', this._unload); window.close(); }
      else if (msg.type === 'focus' && mine) window.focus();
      else if (msg.type === 'model-reply' && msg.to === this.popout) { this._pendingModel?.(msg.model); this._pendingModel = null; }
      return;
    }
    switch (msg.type) {
      case 'hello': if (doc) { doc.popped = true; this._post({ type: 'doc', id: doc.id, title: doc.title, model: doc.model }); this._afterPop(); } break;
      case 'announce': if (doc) { doc.popped = true; doc.model = msg.model; } else this._newDoc(msg.model, { id: msg.id, title: msg.title, popped: true, show: false }); this._afterPop(); break;
      case 'update': if (doc) { doc.model = msg.model; doc.title = msg.title || doc.title; this._docsChanged(); } break;
      case 'closed': if (doc) { doc.popped = false; doc.model = msg.model; doc.undo.record(); this._assignPanes(); this._buildPanes(); this._docsChanged(); } break;
      case 'new-doc': this._newDoc(msg.model, { title: msg.title }); break;
      case 'send': { const clip = msg.clip; if (msg.target === 'new') this._newDoc(this._clipModel(clip, msg.title)); else { const t = this.docs.find(d => d.id === msg.target); if (t?.popped) this._post({ type: 'paste', id: t.id, clip }); else if (t) this._pasteInto(t, clip, null); } break; }
      case 'model?': { const t = this.docs.find(d => d.id === msg.target); if (t) this._post({ type: 'model-reply', to: msg.from, model: t.model }); break; }
      case 'list?': this._docsChanged(); break;
      default: break;
    }
  }

  _afterPop() { this._assignPanes(); this._buildPanes(); this._docsChanged(); }

  _persistPopout() {
    const d = this.docs[0];
    if (!d) return;
    clearTimeout(this._popT);
    this._popT = setTimeout(() => {
      this._post({ type: 'update', id: d.id, title: d.title, model: d.model });
      try { sessionStorage.setItem(`pk-popout-${d.id}`, JSON.stringify({ title: d.title, model: d.model })); } catch { /* storage full */ }
    }, 250);
  }

  _popOut(k = this.activePane) {
    const doc = this._paneDoc(k);
    if (!doc) { showMessage('This pane is empty.', 'info'); return; }
    const url = `${location.href.split('#')[0]}#builder-popout=${doc.id}`;
    const w = window.open(url, `pk-builder-${doc.id}`, 'width=1200,height=820');
    if (!w) { showMessage('The browser blocked the new window. Allow pop-ups for this site and try again.'); return; }
    doc.popped = true;
    this._afterPop();
  }

  // ─── moving atoms between windows ───
  _clipModel(clip, title = 'pasted') {
    const m = newModel({ title });
    m.bonds = clip.bonds || [];
    return pasteAtoms(m, clip, { at: null }).model;
  }

  _pasteInto(doc, clip, at, { select = true } = {}) {
    const base = doc.model;
    if (!base.mat && !base.bonds) base.bonds = [];
    const r = pasteAtoms(base, clip, { at });
    doc.model = r.model;
    if (select) doc.selection = r.added;
    doc.undo.record();
    if (doc.id === this.activeDocId) this._show({ record: false }); else this._renderDocPanes(doc);
    this._docsChanged();
    if (r.merged) showMessage(`${r.merged} atom(s) landed on existing atoms of the same element and were merged.`, 'info');
    if (r.clashes.length) showMessage(`${r.clashes.length} pasted atom pair(s) are too close in “${doc.title}”; drag them to a free place.`, 'error');
    return r;
  }

  _pasteClip(clip, { at = null } = {}) { if (this.doc) this._pasteInto(this.doc, clip, at); else this._newDoc(this._clipModel(clip)); }

  /** Atoms dragged out of pane `k` and dropped on another pane, a window tab, or outside. */
  _dropAtoms(k, indices, x, y) {
    const src = this._paneDoc(k);
    if (!src || !indices.length) return;
    const clip = copyAtoms(src.model, indices);
    const el = document.elementFromPoint(x, y);
    const tab = el?.closest?.('[data-doc-tab]'), pane = el?.closest?.('.sb-pane');
    if (tab) { const t = this.docs.find(d => d.id === tab.dataset.docTab); if (t && t.id !== src.id) { if (t.popped) this._post({ type: 'paste', id: t.id, clip }); else this._pasteInto(t, clip, this._centreOf(t.model)); showMessage(`Copied ${indices.length} atom(s) to “${t.title}”.`, 'info'); } return; }
    if (pane) {
      const j = Number(pane.dataset.pane), t = this._paneDoc(j);
      if (j === k) return;
      const at = this.panes[j].viewer.worldAt(x, y);
      if (t) this._pasteInto(t, clip, at); else { this.activePane = j; this._newDoc(this._clipModel(clip, `${src.title}_part`)); }
      this._activatePane(j);
      showMessage(`Copied ${indices.length} atom(s) to “${(t || this.doc)?.title}”.`, 'info');
    }
  }

  _centreOf(m) {
    if (m.mat) return [0, 1, 2].map(i => (m.mat[i][0] + m.mat[i][1] + m.mat[i][2]) / 2);
    if (!m.atoms.length) return [0, 0, 0];
    return m.atoms.reduce((s, a) => add(s, scale(pos(a), 1 / m.atoms.length)), [0, 0, 0]);
  }

  /** <option>s for the other open windows (and, in a popped-out window, the main builder's windows). */
  _windowOptions({ exclude = this.activeDocId, filter = () => true, newWindow = false } = {}) {
    const list = this.popout ? (this.remoteDocs || []) : this.docs.filter(d => d.id !== exclude && filter(d)).map(d => ({ id: d.id, title: d.title, formula: formula(d.model.atoms) }));
    return `${list.map(d => `<option value="${d.id}">${esc(d.title)} (${esc(d.formula)})</option>`).join('')}${newWindow ? '<option value="new">New window</option>' : ''}`;
  }

  /** Model of another window (asks the main builder when this is a popped-out window). */
  async _modelOf(id) {
    const local = this.docs.find(d => d.id === id);
    if (local) return local.model;
    if (!this.popout || !this.channel) throw new Error('That window is not open any more.');
    return new Promise((resolve, reject) => {
      this._pendingModel = resolve;
      this._post({ type: 'model?', target: id, from: this.popout });
      setTimeout(() => { if (this._pendingModel === resolve) { this._pendingModel = null; reject(new Error('The main builder window did not answer.')); } }, 2000);
    });
  }

  _bind() {
    // Every listener below sits on the page area that all tools share, so it must go when the Builder
    // closes; otherwise a later tool's events (e.g. a file chosen in Image Studio) reach a closed Builder.
    this._bindAC?.abort();
    const ac = (this._bindAC = new AbortController());
    const c = this.container, add = c.addEventListener.bind(c);
    const on = (type, fn, opt) => add(type, fn, typeof opt === 'boolean' ? { capture: opt, signal: ac.signal } : { ...(opt || {}), signal: ac.signal });
    on('pointerdown', e => { const pane = e.target.closest('.sb-pane'); if (pane) this._activatePane(Number(pane.dataset.pane)); }, true);
    on('click', e => {
      const t = e.target.closest('[data-tab],[data-mode],[data-view],[data-act],[data-example],[data-match],[data-mol],[data-site],[data-site-group],[data-site-step],[data-grow-el],[data-layout],[data-doc-show],[data-doc-close],[data-pane-pop],[data-pane-close]');
      if (!t || !c.contains(t)) return;
      if (t.tagName === 'A' && t.getAttribute('href') === '#') e.preventDefault();
      if (t.dataset.tab) return this._tab(t.dataset.tab);
      if (t.dataset.layout) return this._setLayout(t.dataset.layout);
      if (t.dataset.docShow) return this._showDoc(t.dataset.docShow);
      if (t.dataset.docClose) return this._closeDoc(t.dataset.docClose);
      if (t.dataset.panePop !== undefined) return this._popOut(Number(t.dataset.panePop));
      if (t.dataset.paneClose !== undefined) { const d = this._paneDoc(Number(t.dataset.paneClose)); if (d) this._closeDoc(d.id); return; }
      if (t.dataset.match !== undefined) { this.het.idx = Number(t.dataset.match); this._panel(); return; }
      if (t.dataset.mol !== undefined) { const entry = this.library.find(x => x.id === t.dataset.mol); this.place.molecule = entry; this.place.anchor = entry.anchor || 0; this._panel(); return; }
      if (t.dataset.site !== undefined) { this.place.site = Number(t.dataset.site); this._drawSites(); this._panel(); return; }
      if (t.dataset.siteGroup !== undefined) { this.place.site = this._nextSite(t.dataset.siteGroup, 1, true); this._drawSites(); this._panel(); return; }
      if (t.dataset.siteStep !== undefined) { const cur = this.place.sites?.[this.place.site]; if (cur) { this.place.site = this._nextSite(siteGroup(cur), Number(t.dataset.siteStep)); this._drawSites(); this._panel(); } return; }
      if (t.dataset.growEl !== undefined) { this._growEl = t.dataset.growEl; this._panel(); return; }
      if (t.dataset.mode) { this.mouseMode = t.dataset.mode; this.panes.forEach(p => p.viewer?.setMode(t.dataset.mode)); c.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b === t)); return; }
      if (t.dataset.view) return this.viewer?.viewAlong(t.dataset.view);
      if (t.dataset.example) return this._example(t.dataset.example);
      this._action(t.dataset.act, t);
    });
    on('change', e => {
      if (e.target.matches('[data-link-views]')) { this.linkViews = e.target.checked; this._persistSoon(); return; }
      if (e.target.matches('[data-results-new]')) { this.resultsNewWindow = e.target.checked; this._persistSoon(); return; }
      this._field(e.target);
    });
    on('input', e => { if (e.target.matches('[data-live]')) this._field(e.target, true); });
    on('dragover', e => { const d = e.target.closest('.sb-pane'); if (d && e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); d.classList.add('drag'); } });
    on('dragleave', e => e.target.closest?.('.sb-pane')?.classList.remove('drag'));
    on('drop', async e => { const d = e.target.closest('.sb-pane'); if (!d || !e.dataTransfer?.files?.length) return; e.preventDefault(); d.classList.remove('drag'); this._activatePane(Number(d.dataset.pane)); for (const f of e.dataTransfer.files) this._loadText(f.name, await f.text()); });
    this._keys = e => {
      if (!c.isConnected || e.target.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.pk-saveas')) return;
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      if ((k === 'delete' || k === 'backspace') && this.selection.length) { e.preventDefault(); this._action('delete'); }
      else if (mod && k === 'c') { this._action('copy'); }
      else if (mod && k === 'x') { e.preventDefault(); this._action('cut'); }
      else if (mod && k === 'v') { e.preventDefault(); this._action('paste'); }
      else if (mod && k === 'a' && this.model) { e.preventDefault(); this._select(this.model.atoms.map((_, i) => i)); }
      else if (k === 'escape') this._select([]);
    };
    document.addEventListener('keydown', this._keys);
  }

  // ═══ state ════════════════════════════════════════════════════════════════
  /** Show the active window's structure (recompute bonds, redraw every pane showing it, refresh the panel); record an undo step. */
  _show({ record = true, fit = false } = {}) {
    const doc = this.doc;
    if (doc) this.panes.forEach((p, k) => { if (p.docId === doc.id) this._renderPane(k, { fit: fit && k === this.activePane }); });
    this.selectedBond = -1;
    this.sym.data = null; this.sym.pg = null;
    this.place.sites = null;
    if (this.viewer) {
      if (!this.slab.preview) { this.viewer.setOverlay('planes', null); this.viewer.setOverlay('ghost', null); }
      this.viewer.setOverlay('sites', null); this.viewer.setOverlay('symmetry', null);
    }
    this._legend('');
    this._hud(); this._panel();
    if (record) this.undo.record();
    if (doc) this._docsChanged();
  }

  /**
   * Put a structure in the active window, or in a new window: always when `newWindow`, and for tool results
   * (`result`) when “open results in a new window” is on.
   */
  _set(model, { select = [], fit = false, record = true, newWindow = false, result = false } = {}) {
    this.slab.preview = false;
    if (!this.doc || newWindow || (result && this.resultsNewWindow)) { this._newDoc(model, { select, fit: true }); return; }
    this.doc.model = model;
    this.doc.selection = select;
    if (model.title && model.title !== this.doc.title && result) this.doc.title = model.title;
    this._show({ record, fit });
  }

  _select(indices) { this.selection = indices; this.viewer?.setSelection(indices, { silent: true }); this._hud(); this._refreshPanelLight(); this._persistSoon(); }

  _loadText(name, text, { select = [] } = {}) {
    try {
      const m = readStructure(name, text);
      requireOrdered(m);
      const model = { ...m, title: name.replace(/\.[^.]+$/, '') || m.title, hiddenBonds: [], bonds: m.mat ? null : (m.bonds?.length ? m.bonds : null), notes: m.notes || [], atoms: m.atoms.map(a => ({ el: a.el, label: a.el, x: a.x, y: a.y, z: a.z, ...(a.move ? { move: a.move } : {}) })) };
      if (!model.mat && !model.bonds) model.bonds = perceiveBonds(model);
      // a file opened from an empty pane fills that pane; otherwise it opens in a new window
      if (this.doc && !this._paneDoc(this.activePane)) this.activeDocId = null;
      this._newDoc(model, { title: name.replace(/\.[^.]+$/, ''), select: select.filter(i => i >= 0 && i < model.atoms.length) });
      if (model.notes?.length) showMessage(model.notes.join(' '), 'info');
    } catch (e) {
      if (e.code === 'ORDERING_REQUIRED') refuseUnordered(e, { name, text, onUse: (file, cif) => this._loadText(file, cif) });
      else showMessage(e.message);
    }
  }

  /** Material B of an interface. */
  _loadHetB(name, text) {
    try {
      const B = readStructure(name, text); requireOrdered(B); this.het.B = { ...B, hiddenBonds: [], bonds: null, atoms: B.atoms.map(a => ({ el: a.el, label: a.el, x: a.x, y: a.y, z: a.z })) }; if (this.het.B.mat && vacuumInfo(this.het.B).vacuum > 5) this.het.B.pbc = [true, true, false]; this.het.matches = null; this._panel();
    } catch (e) {
      if (e.code === 'ORDERING_REQUIRED') refuseUnordered(e, { name, text, onUse: (file, cif) => this._loadHetB(file, cif) });
      else showMessage(e.message);
    }
  }

  async _example(file) { try { const [f] = await fetchExamples([file]); this._loadText(f.name.replace(/^builder_/, ''), await f.text()); } catch (e) { showMessage(e.message); } }

  _saveProject() {
    if (!this.docs.length) { showMessage('Nothing to save yet.', 'info'); return; }
    downloadProject('structure-builder', { version: 2, layout: this.layout, windows: this.docs.map(d => ({ title: d.title, model: d.model, selection: d.selection, measurements: d.measurements || [], axes: d.axes || [] })) }, this.doc?.title || 'workspace');
  }

  _openProject(text) {
    try {
      const { data } = parseProject(text, 'structure-builder');
      const wins = data.windows || [{ title: data.model?.title || 'structure', model: data.model, selection: data.selection || [] }];
      const wasEmpty = !this.docs.length;
      if (data.layout && wasEmpty) { this.layout = data.layout; }
      wins.forEach(w => { this.activeDocId = this.docs.length ? this.activeDocId : null; const d = this._newDoc(w.model, { title: w.title, select: w.selection || [] }); if (d && Array.isArray(w.axes)) d.axes = w.axes; if (d && w.measurements?.length) { d.measurements = w.measurements; this._renderDocPanes(d); } });
      if (wasEmpty) this._setLayout(this.layout);
      showMessage(`Opened ${wins.length} window${wins.length === 1 ? '' : 's'}.`, 'info');
    } catch (e) { showMessage(e.message); }
  }

  _tab(id) {
    this.tab = id;
    this.container.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
    const g = GROUP_OF[id] || 'structure';
    (this._groupTab ||= {})[g] = id;            // a group button reopens the sub-tab last used in it
    const panelEl = this.$('.sb-panel'); if (panelEl) panelEl.dataset.group = g;
    this.container.querySelectorAll('[data-group-btn]').forEach(b => { if (b.dataset.groupBtn === g) b.dataset.tab = id; b.setAttribute('aria-selected', String(b.dataset.groupBtn === g)); });
    if (id !== 'surface' && this.slab.preview) { this.slab.preview = false; this.viewer?.setOverlay('planes', null); this.viewer?.setOverlay('ghost', null); this._renderPane(this.activePane); }
    if (id !== 'molecules') { this.viewer?.setOverlay('sites', null); if (!this.slab.preview) this._legend(''); }
    if (id !== 'symmetry') this.viewer?.setOverlay('symmetry', null);
    if (['symmetry', 'hetero', 'cluster'].includes(id)) loadMoyo().then(() => { if (id === 'symmetry') this._panel(); }).catch(e => showMessage(e.message));
    if (['build', 'molecules'].includes(id)) loadOCL().catch(() => {});
    this._panel();
    if (id === 'molecules' && this.model?.mat && this.place.sites) this._drawSites();
  }

  // ═══ HUD ══════════════════════════════════════════════════════════════════
  _hud() {
    const hud = this._paneEl()?.querySelector('.sb-hud');
    if (!hud) return;
    if (!this.model) { hud.innerHTML = ''; return; }
    const m = this.model, n = m.atoms.length, sel = this.selection;
    let s = `<b>${sub2(formula(m.atoms)) || '—'}</b> · ${n} atom${n === 1 ? '' : 's'}`;
    if (m.mat) s += ` · cell ${f2(norm(rowsOf(m.mat)[0]))} × ${f2(norm(rowsOf(m.mat)[1]))} × ${f2(norm(rowsOf(m.mat)[2]))} Å${m.pbc?.[2] === false ? ` · slab (vacuum ${f2(vacuumInfo(m).vacuum, 1)} Å)` : ''}`;
    else s += ' · no cell (molecule)';
    if (sel.length) {
      s += `<br><span class="sb-sel">${sel.length} selected: ${sub2(formula(sel.map(i => m.atoms[i])))}</span>`;
      if (sel.length === 2) s += ` · distance ${f2(this._dist(sel[0], sel[1]), 3)} Å`;
      if (sel.length === 3) s += ` · angle ${f2(this._angle(...sel), 1)}°`;
    }
    hud.innerHTML = s;
  }

  _dist(i, j) { const lists = neighbourLists({ ...this.model, hiddenBonds: [] }); const nb = lists[i].find(x => x.j === j); return nb ? nb.d : norm(sub(pos(this.model.atoms[j]), pos(this.model.atoms[i]))); }
  _angle(i, j, k) { const a = sub(pos(this.model.atoms[i]), pos(this.model.atoms[j])), b = sub(pos(this.model.atoms[k]), pos(this.model.atoms[j])); return Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (norm(a) * norm(b))))) * 180 / Math.PI; }

  _liveContacts(m, sel) {
    const c = contactsOf(m, sel).slice(0, 1)[0], hud = this._paneEl()?.querySelector('.sb-hud');
    if (!c || !hud) return;
    const a = m.atoms[c.i], b = m.atoms[c.j], min = 0.6 * (covalentRadius(a.el) + covalentRadius(b.el)), bond = 1.15 * (covalentRadius(a.el) + covalentRadius(b.el));
    const state = c.d < min ? 'clash' : c.d <= bond ? 'bonded' : 'free';
    hud.innerHTML = `<b>Moving ${sel.length} atom${sel.length === 1 ? '' : 's'}</b> <span class="sb-hint">(drop on another window to copy them there)</span><br><span class="sb-contact ${state}">nearest: ${a.el}${c.i + 1}–${b.el}${c.j + 1} ${f2(c.d, 2)} Å · ${state === 'clash' ? 'too close' : state === 'bonded' ? 'bonded' : 'not bonded'}</span>`;
  }

  // ═══ panels ═══════════════════════════════════════════════════════════════
  _panel() {
    const body = this.$('#sb-body');
    const fn = { structure: this._pStructure, edit: this._pEdit, surface: this._pSurface, symmetry: this._pSymmetry, molecules: this._pMolecules, build: this._pBuild, passivate: this._pPassivate, cluster: this._pCluster, hetero: this._pHetero }[this.tab];
    const scroll = body.scrollTop;
    body.innerHTML = fn.call(this);
    body.scrollTop = scroll;
    this._panelChrome();
  }

  // ═══ panel chrome: one-line header, ⋯ window menu, pinned Save & send, ? explanations ═══
  _setupPanelChrome() {
    this._chromeAC?.abort();
    const ac = (this._chromeAC = new AbortController()), opt = { signal: ac.signal };
    const more = this.$('[data-sb-more]'), pop = this.$('[data-sb-more-pop]'), foot = this.$('[data-sb-foot]'), body = this.$('#sb-body');
    const setMore = open => { pop.hidden = !open; more.setAttribute('aria-expanded', String(open)); if (open) this._renderWindowMenu(); };
    more.addEventListener('click', () => setMore(pop.hidden));
    const setSend = open => { const p = foot.querySelector('[data-sb-send-pop]'), b = foot.querySelector('[data-sb-send]'); if (!p) return; p.hidden = !open; b.setAttribute('aria-expanded', String(open)); };
    foot.addEventListener('click', e => {
      if (e.target.closest('[data-sb-send]')) { setSend(foot.querySelector('[data-sb-send-pop]')?.hidden); return; }
      if (e.target.closest('.sb-send-pop [data-act]')) setTimeout(() => setSend(false), 0);
    });
    document.addEventListener('pointerdown', e => {
      if (!pop.hidden && !e.target.closest('.sb-more-wrap')) setMore(false);
      if (!e.target.closest('.sb-send-wrap')) setSend(false);
    }, opt);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!pop.hidden) { setMore(false); more.focus(); } setSend(false); } }, opt);
    pop.addEventListener('click', e => {
      if (!e.target.closest('[data-act]')) return;
      setTimeout(() => { this._panelChrome(); if (e.target.closest('[data-act="duplicate"], [data-act="pop-out"]')) setMore(false); }, 0);   // header shows the new name
    });
    pop.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-rename]')) { e.preventDefault(); pop.querySelector('[data-act="rename"]')?.click(); } });
    body.addEventListener('click', e => {
      const b = e.target.closest('.sb-hint-btn'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const sec = b.closest('.sb-sec'), key = sec.querySelector(':scope > h3')?.textContent.replace('?', '').trim();
      const open = sec.classList.toggle('sb-hints-open'); b.setAttribute('aria-expanded', String(open));
      (this._hintOpen ||= new Set())[open ? 'add' : 'delete'](key);
    });
  }

  _windowSection() {
    if (!this.doc) return '<p class="sb-note">No structure open.</p>';
    return `<div class="sb-row"><input type="text" value="${esc(this.doc.title)}" data-rename size="18" aria-label="Window name"><button class="btn btn-ghost" data-act="rename">Rename</button></div>
      <div class="sb-row"><button class="btn btn-ghost" data-act="duplicate">Duplicate</button>${this.popout ? '' : '<button class="btn btn-ghost" data-act="pop-out" title="Move this structure into its own browser window (e.g. a second monitor)">Pop out</button>'}</div>
      ${this.popout ? '' : `<label class="sb-check"><input type="checkbox" data-results-new ${this.resultsNewWindow ? 'checked' : ''}> Open results (slab, cluster, heterostructure, standard cells) in a new window</label>`}
      <p class="sb-hint">${this.docs.length} window${this.docs.length === 1 ? '' : 's'} open. Copy/paste works between all of them (one shared clipboard); you can also drag selected atoms onto another window or onto a window’s tab.</p>`;
  }

  _renderWindowMenu() { const slot = this.$('[data-win-slot]'); if (slot) slot.innerHTML = this._windowSection(); }

  _panelChrome() {
    const m = this.model;
    const ident = this.$('[data-ident]');
    if (ident) {
      if (!m) ident.innerHTML = '<b>No structure open</b><span>Open a file or start from an empty box</span>';
      else {
        const L = m.mat ? rowsOf(m.mat).map(norm) : null;
        ident.innerHTML = `<b title="${esc(this.doc?.title || m.title || '')}">${esc(this.doc?.title || m.title || 'Structure')}</b><span>${sub2(formula(m.atoms)) || '—'} · ${m.atoms.length} atom${m.atoms.length === 1 ? '' : 's'}${L ? ` · ${L.map(x => f2(x, 2)).join(' × ')} Å` : ' · no cell'}</span>`;
      }
    }
    if (this.$('[data-sb-more-pop]')?.hidden) this._renderWindowMenu();
    const foot = this.$('[data-sb-foot]');
    if (foot) {
      foot.hidden = !m;
      if (m) {
        const prev = foot.querySelector('[data-dipole]');
        const dipole = prev ? prev.checked : (m.pbc?.[2] === false && !this._symmetricSlab());
        const wasOpen = foot.querySelector('[data-sb-send-pop]') && !foot.querySelector('[data-sb-send-pop]').hidden;
        foot.innerHTML = `<button class="btn btn-primary sb-foot-main" data-act="save-as">Save as…</button>
          <div class="sb-send-wrap"><button type="button" class="btn btn-ghost sb-send" data-sb-send aria-haspopup="true" aria-expanded="${wasOpen}">Send to ${ico('<path d="M6 9l6 6 6-6"/>', 13)}</button>
            <div class="sb-send-pop" data-sb-send-pop ${wasOpen ? '' : 'hidden'}>
              <button class="sb-send-item" data-act="qe-input" ${m.mat ? '' : 'disabled title="Needs a cell"'}>QE input file (pw.x)</button>
              ${m.mat ? `<label class="sb-check"><input type="checkbox" data-dipole ${dipole ? 'checked' : ''}> Dipole correction along c (slabs that differ top and bottom)</label>` : ''}
              <button class="sb-send-item" data-act="send-qe" ${m.mat ? '' : 'disabled title="Needs a cell"'}>Open in Structure-to-QE Studio</button>
              <button class="sb-send-item" data-act="send-image">Open in Image Studio</button>
              <p class="sb-hint">Fixed atoms are kept in QE, POSCAR and extended XYZ files.</p>
            </div></div>`;
      }
    }
    // long explanations sit behind a ? on their section heading
    this.$('#sb-body')?.querySelectorAll(':scope > .sb-sec').forEach(sec => {
      const h = sec.querySelector(':scope > h3');
      if (!h || !sec.querySelector(':scope > .sb-hint') || h.querySelector('.sb-hint-btn')) return;
      const key = h.textContent.trim(), open = this._hintOpen?.has(key);
      if (open) sec.classList.add('sb-hints-open');
      h.insertAdjacentHTML('beforeend', `<button type="button" class="sb-hint-btn" aria-label="Show the explanation" aria-expanded="${Boolean(open)}" title="Show the explanation">?</button>`);
    });
  }

  /** Small refresh after a selection change: only parts that show the selection. */
  _refreshPanelLight() { if (['edit', 'build', 'cluster', 'passivate'].includes(this.tab)) this._panel(); }

  _needModel(text = 'Open or build a structure first.') {
    if (this.model) return '';
    if (this.tab === 'structure') return `<p class="sb-note">${text}</p>`;
    const g = TAB_GROUPS.flatMap(([, , t]) => t).find(([id]) => id === this.tab);
    return `<div class="sb-empty-tab">${ico(TAB_ICON[this.tab] || TAB_ICON.structure, 22)}<b>${esc(g ? g[1] : 'This tool')} needs a structure</b><span>${text}</span>
      <div class="sb-row"><label class="btn btn-ghost sb-file">Open file…<input type="file" accept="${STRUCTURE_ACCEPT}" data-open hidden></label><button class="btn btn-ghost" data-act="new-box">Empty box…</button></div></div>`;
  }

  _pStructure() {
    const m = this.model;
    let cellInfo = '';
    if (m?.mat) {
      const r = rowsOf(m.mat), L = r.map(norm), ang = (u, v) => Math.acos(dot(u, v) / (norm(u) * norm(v))) * 180 / Math.PI;
      const vi = vacuumInfo(m);
      cellInfo = `<table class="sb-kv"><tr><th>a, b, c</th><td>${L.map(x => f2(x, 4)).join(', ')} Å</td></tr><tr><th>α, β, γ</th><td>${f2(ang(r[1], r[2]), 2)}°, ${f2(ang(r[0], r[2]), 2)}°, ${f2(ang(r[0], r[1]), 2)}°</td></tr>
        <tr><th>Volume</th><td>${f2(Math.abs(r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1]) - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0]) + r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0])), 2)} Å³</td></tr>
        <tr><th>Along c</th><td>atoms ${f2(vi.thickness, 2)} Å thick, gap ${f2(vi.vacuum, 2)} Å${m.pbc?.[2] === false ? ' (slab)' : ''}</td></tr></table>`;
    }
    const others = this.docs.length > 1;
    const cmp = this._compare;
    return `${this._needModel('Open a file, start from an empty box, or pick a molecule.')}
      ${others && !this.popout ? `<section class="sb-sec"><h3>Compare two windows</h3>
        <div class="sb-row"><select data-cmp-a>${this.docs.map(d => `<option value="${d.id}" ${d.id === this.activeDocId ? 'selected' : ''}>${esc(d.title)}</option>`).join('')}</select><span>vs</span><select data-cmp-b>${this.docs.map((d, k) => `<option value="${d.id}" ${d.id !== this.activeDocId && k === this.docs.findIndex(x => x.id !== this.activeDocId) ? 'selected' : ''}>${esc(d.title)}</option>`).join('')}</select><button class="btn btn-ghost" data-act="compare">Compare</button></div>
        ${cmp ? `<table class="sb-kv">${cmp.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</table>` : ''}</section>` : ''}
      <section class="sb-sec"><h3>Open &amp; new</h3>
        <div class="sb-row"><label class="btn btn-ghost sb-file">Open file…<input type="file" accept="${STRUCTURE_ACCEPT}" data-open hidden></label><button class="btn btn-ghost" data-act="new-box">Empty box…</button></div>
        <div class="sb-grid3" data-boxform ${this._boxForm ? '' : 'hidden'}>
          ${['a', 'b', 'c'].map(k => `<label>${k} (Å)<input type="number" step="0.1" min="1" value="15" data-box="${k}"></label>`).join('')}
          ${['alpha', 'beta', 'gamma'].map(k => `<label>${{ alpha: 'α', beta: 'β', gamma: 'γ' }[k]} (°)<input type="number" step="1" min="10" max="170" value="90" data-box="${k}"></label>`).join('')}
          <button class="btn btn-primary sb-span3" data-act="make-box">Create empty box</button></div>
      </section>
      ${m ? `<section class="sb-sec"><h3>${esc(this.doc?.title || m.title || 'Structure')}</h3>${cellInfo || '<p class="sb-note">No cell: a molecule or cluster. Put it in a box to save it for pw.x.</p>'}
        ${m.sources?.length ? `<p class="sb-hint"><b>Sources</b> (written into every file you save):<br>${m.sources.map(s => `${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>` : esc(s.label)}${s.retrieved ? `, retrieved ${esc(s.retrieved)}` : ''}`).join('<br>')}</p>` : ''}</section>
      ${m.mat ? `<section class="sb-sec"><h3>Supercell</h3>
        <div class="sb-row"><select data-sc-preset>${SUPERCELL_PRESETS.map(p => `<option value="${p.id}">${p.label}</option>`).join('')}<option value="custom">Custom matrix…</option></select><button class="btn btn-primary" data-act="supercell">Make supercell</button></div>
        <div class="sb-matrix" data-sc-matrix hidden>${[0, 1, 2].map(i => [0, 1, 2].map(j => `<input type="number" step="1" value="${i === j ? 1 : 0}" data-m="${i}${j}" aria-label="row ${i + 1} column ${j + 1}">`).join('')).join('')}<small>Rows: new a, b, c as whole-number combinations of the old ones.</small></div>
      </section>
      <section class="sb-sec"><h3>Vacuum</h3>
        <div class="sb-row"><label>Gap along <select data-vac-axis><option value="2">c</option><option value="0">a</option><option value="1">b</option></select></label><label><input type="number" min="0" max="100" step="0.5" value="15" data-vac> Å</label></div>
        <label class="sb-check"><input type="checkbox" data-vac-centre checked> Centre the atoms in the cell</label>
        <button class="btn btn-primary" data-act="vacuum">Set vacuum</button>
        <p class="sb-hint">The gap is measured perpendicular to the other two axes, so tilted cells get the right vacuum. 15 Å or more keeps periodic images from interacting.</p></section>
      <section class="sb-sec"><h3>Make it finite</h3><button class="btn btn-ghost" data-act="remove-cell">Remove the cell (keep atoms)</button><p class="sb-hint">For a cluster or a nanoparticle with hydrogen at the edges use the <a href="#" data-tab="cluster">Cluster</a> tab.</p></section>`
        : `<section class="sb-sec"><h3>Box</h3><div class="sb-row"><label><input type="number" min="0" max="50" step="0.5" value="7.5" data-boxvac> Å vacuum on each side</label><button class="btn btn-primary" data-act="box-molecule">Put in a box</button></div></section>`}
` : ''}`;
  }

  _symmetricSlab() { try { const s = this.model?.slabInfo; return Boolean(s?.symmetric); } catch { return false; } }

  _pEdit() {
    const m = this.model;
    if (!m) return this._needModel();
    const sel = this.selection, els = [...new Set(m.atoms.map(a => a.el))];
    const b = this.selectedBond >= 0 ? this.bonds[this.selectedBond] : null;
    const hiddenCount = (m.hiddenBonds || []).length;
    const off = sel.length ? '' : 'disabled';
    const pasteBtn = `<button class="sb-act" data-act="paste" ${this.clipboard ? '' : 'disabled'} title="Paste the copied atoms">${ico(ED_ICON.paste, 16)}<span>Paste${this.clipboard ? ` <small>${this.clipboard.atoms.length}</small>` : ''}</span></button>`;
    const pasteAt = `<label class="sb-field">Paste<select data-paste-at><option value="same">at the copied position</option><option value="centre">at the centre of the view</option><option value="next">next to the selected atom</option></select></label>`;
    return `<section class="sb-sec"><h3>Select</h3>
        <p class="sb-hint">Click atoms; Shift-click adds; drag a box on empty space (Shift adds, Ctrl/⌘ removes). Drag selected atoms to move them, Shift-drag to turn them.</p>
        <div class="sb-seg" role="group" aria-label="Select"><button data-act="sel-all">All</button><button data-act="sel-none">None</button><button data-act="sel-invert">Invert</button><button data-act="sel-connected" ${off} title="Every atom bonded to the selection">Molecule</button></div>
        <div class="sb-line"><span class="sb-lab">Element</span><select data-sel-el aria-label="Element">${els.map(e => `<option>${e}</option>`).join('')}</select><button class="btn btn-ghost" data-act="sel-element">Select all</button></div>
        <div class="sb-line"><span class="sb-lab">Height</span><span class="sb-range"><input type="number" step="0.1" data-sel-lo value="${this._hLo ?? ''}" placeholder="min" aria-label="Height from"><i>–</i><input type="number" step="0.1" data-sel-hi value="${this._hHi ?? ''}" placeholder="max" aria-label="Height to"><em>Å</em></span><button class="btn btn-ghost" data-act="sel-height">Select layer</button></div>
        <div class="sb-line"><span class="sb-lab">Within</span><span class="sb-range"><input type="number" step="0.1" min="0" value="3" data-sel-r aria-label="Distance"><em>Å</em></span><button class="btn btn-ghost" data-act="sel-within" ${sel.length === 1 ? '' : 'disabled'} title="${sel.length === 1 ? 'Atoms within this distance of the selected atom' : 'Select one atom first'}">Neighbours</button></div>
      </section>
      <section class="sb-sec"><h3>Selected atoms ${sel.length ? `<span class="sb-count">${sel.length}</span>` : ''}</h3>
        ${sel.length ? `<div class="sb-acts">
          <button class="sb-act" data-act="copy">${ico(ED_ICON.copy, 16)}<span>Copy</span></button>
          <button class="sb-act" data-act="cut">${ico(ED_ICON.cut, 16)}<span>Cut</span></button>
          ${pasteBtn}
          <button class="sb-act sb-act-danger" data-act="delete" title="Delete (Del)">${ico(ED_ICON.delete, 16)}<span>Delete</span></button></div>
        ${this.clipboard ? pasteAt : ''}
        <div class="sb-sub">Element &amp; constraints</div>
        <div class="sb-line"><input type="text" size="3" maxlength="2" data-new-el placeholder="Fe" aria-label="New element"><button class="btn btn-ghost" data-act="set-element">Change element</button></div>
        <div class="sb-seg" role="group" aria-label="Constraints"><button data-act="fix" title="Fix the selected atoms in relaxations">${ico(ED_ICON.lock, 14)}Fix</button><button data-act="free" title="Let the selected atoms move in relaxations">${ico(ED_ICON.unlock, 14)}Free</button></div>
        <div class="sb-sub">Move</div>
        <div class="sb-xyz"><label><i>dx</i><input type="number" step="0.1" value="0" data-mv="0"></label><label><i>dy</i><input type="number" step="0.1" value="0" data-mv="1"></label><label><i>dz</i><input type="number" step="0.1" value="0" data-mv="2"></label><button class="btn btn-ghost" data-act="move">Move</button></div>
        <div class="sb-line"><span class="sb-lab">Turn</span><span class="sb-range"><input type="number" step="5" value="90" data-rot-ang aria-label="Angle"><em>°</em></span><select data-rot-axis aria-label="Axis"><option value="z">about z</option><option value="x">about x</option><option value="y">about y</option><option value="c">about c (normal)</option><option value="a">about a</option><option value="b">about b</option></select><button class="btn btn-ghost" data-act="rotate">Turn</button></div>`
        : `<div class="sb-nosel">${ico(ED_ICON.cursor, 18)}<span>Click atoms in the view, or use <b>Select</b> above, to copy, delete, change or move them.</span></div>
        ${this.clipboard ? `<div class="sb-acts sb-acts-one">${pasteBtn}</div>${pasteAt}` : ''}`}
      </section>
      <section class="sb-sec"><h3>Send to another window</h3>
        <div class="sb-row"><select data-send-target>${this._windowOptions({ newWindow: true })}</select><button class="btn btn-ghost" data-act="send-sel" ${sel.length ? '' : 'disabled'}>Send selected</button><button class="btn btn-ghost" data-act="send-all">Send whole structure</button></div>
        <p class="sb-hint">Sent atoms are added to that window (at its centre) and stay selected there. Or drag selected atoms onto another window.</p></section>
      <section class="sb-sec"><h3>Bonds</h3>
        ${b ? `<p>Bond <b>${m.atoms[b.i].el}${b.i + 1}–${m.atoms[b.j].el}${b.j + 1}</b>, ${f2(b.d, 3)} Å${b.img?.some(x => x) ? ' (across the cell edge)' : ''}${b.hidden ? ' · hidden' : ''}</p>
          <div class="sb-row"><button class="btn btn-ghost" data-act="${b.hidden ? 'show-bond' : 'hide-bond'}">${b.hidden ? 'Show this bond' : 'Hide bond (display only)'}</button></div>
          <div class="sb-row"><label>Break: pull apart by <input type="number" step="0.1" min="0.2" value="1.5" data-break-d> Å</label></div>
          <label class="sb-check"><input type="checkbox" data-break-cap> Cap both ends with H</label>
          <button class="btn btn-primary" data-act="break-bond">Break bond</button>
          <p class="sb-hint">Bonds are not stored in DFT; they are drawn when atoms are closer than 1.15 × the sum of covalent radii. “Hide” only changes the picture. “Break” moves the side of the second atom away (only that atom if the bond is in a ring).</p>`
        : `<p class="sb-note">Click a bond in the viewer to hide or break it.</p>`}
        ${hiddenCount ? `<button class="btn btn-ghost" data-act="show-all-bonds">Show all ${hiddenCount} hidden bond${hiddenCount === 1 ? '' : 's'}</button>` : ''}
      </section>`;
  }

  _pSurface() {
    const s = this.slab, info = s.info;
    const bulk = s.bulk;
    const terms = info?.terminations || [];
    return `<section class="sb-sec"><h3>1 · Bulk crystal</h3>
        ${bulk ? `<p>${sub2(formula(bulk.atoms))} (${bulk.atoms.length} atoms) <button class="btn btn-ghost sb-small" data-act="slab-use-current" ${this.model?.mat ? '' : 'disabled'}>Use current structure instead</button></p>` : `<p class="sb-note">Use the open crystal as the bulk.</p><button class="btn btn-primary" data-act="slab-use-current" ${this.model?.mat ? '' : 'disabled'}>Use current structure</button>`}
        ${this._windowOptions() ? `<div class="sb-row"><span>or from window</span><select data-bulk-win>${this._windowOptions()}</select><button class="btn btn-ghost sb-small" data-act="bulk-from-window">Use</button></div>` : ''}
        <p class="sb-hint">Miller indices refer to the cell as loaded. For conventional indices of a centred lattice, open the conventional cell (Symmetry tab → conventional cell).</p></section>
      ${bulk ? `<section class="sb-sec"><h3>2 · Plane (h k l)</h3>
        <div class="sb-row"><input type="text" value="${esc(s.hkl)}" data-hkl size="12" aria-label="Miller indices" placeholder="1 1 1 or 1 0 -1 0"><button class="btn btn-primary" data-act="slab-find">Show plane &amp; terminations</button></div>
        ${info ? `<p class="sb-hint">d(${info.oriented.hkl.join(' ')}) = ${f2(info.d, 4)} Å · ${info.planes.length} atomic plane${info.planes.length === 1 ? '' : 's'} per repeat · surface cell ${f2(norm(rowsOf(info.oriented.model.mat)[0]), 3)} × ${f2(norm(rowsOf(info.oriented.model.mat)[1]), 3)} Å, area ${f2(info.area, 2)} Å²</p>` : ''}
      </section>` : ''}
      ${info ? `<section class="sb-sec"><h3>3 · Termination</h3>
        <p class="sb-hint">Each choice is a cut between two planes (orange in the viewer). Fewer broken bonds usually means a more stable surface.${info.oxidation ? ` Charges for the polarity test: ${Object.entries(info.oxidation).map(([e, q]) => `${e} ${q > 0 ? '+' : ''}${q}`).join(', ')}.` : ''}</p>
        <div class="sb-terms" role="radiogroup">${terms.map((t, k) => `<label class="sb-term ${k === s.term ? 'on' : ''}"><input type="radio" name="sb-term" value="${k}" ${k === s.term ? 'checked' : ''} data-term>
          <b>${sub2(t.label)}</b><span>gap ${f2(t.gap, 2)} Å · ${f2(t.brokenPerNm2, 1)} broken bonds/nm²${t.tasker ? ` · Tasker ${t.tasker.type}${t.tasker.polar ? ' <em class="sb-warn">polar</em>' : ''}` : ''}</span>
          <small>planes from the bottom: ${t.sequence.map(sub2).join(' · ')}</small></label>`).join('')}</div>
      </section>
      <section class="sb-sec"><h3>4 · Slab</h3>
        <div class="sb-grid2"><label>Atomic planes<input type="number" min="1" max="200" step="1" value="${s.planes}" data-slab="planes"></label><label>Vacuum (Å)<input type="number" min="0" max="100" step="0.5" value="${s.vacuum}" data-slab="vacuum"></label>
        <label>Fix bottom planes<input type="number" min="0" max="200" step="1" value="${s.fix}" data-slab="fix"></label><label class="sb-check"><input type="checkbox" data-slab="symmetric" ${s.symmetric ? 'checked' : ''}> Same plane on top and bottom</label></div>
        <button class="btn btn-primary" data-act="slab-build">Build slab</button>
        ${terms[s.term]?.tasker?.polar ? '<p class="sb-warn">This termination is polar (Tasker type III): the repeat unit has a dipole. Use the dipole correction, a symmetric slab, or a reconstruction.</p>' : ''}
      </section>` : ''}`;
  }

  _pSymmetry() {
    const m = this.model;
    if (!m) return this._needModel();
    const d = this.sym.data, pg = this.sym.pg;
    if (!m.mat) {
      return `<section class="sb-sec"><h3>Point group of the molecule</h3>
        <div class="sb-row"><label>Tolerance <input type="number" min="0.001" max="1" step="0.01" value="${this.sym.molTol ?? 0.1}" data-mol-tol> Å</label><button class="btn btn-primary" data-act="pg-find">Find</button></div>
        ${pg ? `<p class="sb-big">${esc(pg.group)}</p><p class="sb-hint">${pg.elements.axes.length ? `${pg.elements.axes.length} rotation ax${pg.elements.axes.length === 1 ? 'is' : 'es'} (${[...new Set(pg.elements.axes.map(a => `C${a.order === Infinity ? '∞' : a.order}`))].join(', ')})` : 'no rotation axes'}, ${pg.elements.mirrors.length} mirror plane${pg.elements.mirrors.length === 1 ? '' : 's'}${pg.elements.inversion ? ', inversion centre' : ''} · ${Number.isFinite(pg.order) ? `${pg.order} operations` : 'linear'}. Axes red (n ≥ 3) / blue (C₂), mirror planes purple.</p>
          <button class="btn btn-ghost" data-act="pg-impose">Impose ${esc(pg.group)} (make exact)</button>` : ''}
        <p class="sb-hint">Point groups in Schoenflies notation, found from the operations that map the molecule onto itself.</p></section>`;
    }
    const wy = d ? (() => { const rows = new Map(); m.atoms.forEach((a, i) => { const k = `${a.el}|${d.wyckoffs[i]}|${d.siteSymmetry[i]}`; rows.set(k, (rows.get(k) || 0) + 1); }); return [...rows.entries()].map(([k, n]) => { const [el, w, ss] = k.split('|'); return `<tr><td>${el}</td><td>${n}${w}</td><td>${esc(ss)}</td></tr>`; }).join(''); })() : '';
    return `<section class="sb-sec"><h3>Space group</h3>
        <div class="sb-row"><label>Tolerance <input type="number" min="0.00001" max="0.5" step="0.001" value="${this.sym.tol}" data-sym-tol> Å</label><button class="btn btn-primary" data-act="sym-find">Find symmetry</button></div>
        ${d ? `<p class="sb-big">${esc(d.hm)} <small>(No. ${d.number})</small></p>
          <table class="sb-kv"><tr><th>Point group</th><td>${esc(d.pointGroup)}</td></tr><tr><th>Crystal system</th><td>${esc(d.crystalSystem)} (${esc(d.bravais)})</td></tr><tr><th>Pearson</th><td>${esc(d.pearson)}</td></tr><tr><th>Operations</th><td>${d.nOps}</td></tr>${m.pbc?.[2] === false ? `<tr><th>Slab</th><td>${d.flipsSlab ? 'top and bottom are equivalent' : 'top and bottom differ'}</td></tr>` : ''}</table>
          <details><summary>Wyckoff positions</summary><table class="sb-table"><tr><th>El.</th><th>Wyckoff</th><th>Site symmetry</th></tr>${wy}</table></details>
          <details><summary>Symmetry operations (${d.nOps})</summary><ol class="sb-ops">${d.operations.map(o => `<li>${esc(opString(o))}</li>`).join('')}</ol></details>
          <div class="sb-row"><button class="btn btn-primary" data-act="sym-impose">Impose ${esc(d.hm)} (make exact)</button></div>
          <div class="sb-row"><button class="btn btn-ghost" data-act="sym-conv">Conventional standard cell</button><button class="btn btn-ghost" data-act="sym-prim">Primitive standard cell</button></div>` : ''}
        <p class="sb-hint">Found with moyo (the successor of spglib). The tolerance is how far (Å) atoms may be from exact symmetric positions; a larger tolerance finds higher symmetry in relaxed or noisy structures.</p></section>`;
  }

  _pMolecules() {
    const p = this.place, cats = [...new Set(this.library.map(e => e.category))];
    const list = this.library.filter(e => e.category === p.category);
    const mol = p.molecule;
    const sites = p.sites;
    return `<section class="sb-sec"><h3>Search PubChem</h3>
        <div class="sb-row"><input type="search" placeholder="name, e.g. caffeine" data-pubchem aria-label="PubChem search"><button class="btn btn-primary" data-act="pubchem">Search</button></div>
        <p class="sb-hint">Online: PubChem’s 3D structure when it has one, otherwise 3D built here from its SMILES.</p></section>
      ${this._windowOptions() ? `<section class="sb-sec"><h3>From an open window</h3><div class="sb-row"><select data-mol-win>${this._windowOptions()}</select><button class="btn btn-ghost" data-act="mol-from-window">Use as the molecule</button></div><p class="sb-hint">E.g. a molecule you built or relaxed in another window, to place on this surface.</p></section>` : ''}
      <section class="sb-sec"><h3>Library</h3>
        <select data-cat>${cats.map(c => `<option ${c === p.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <div class="sb-mols">${list.map(e => `<button class="sb-mol ${mol?.id === e.id ? 'on' : ''}" data-mol="${esc(e.id)}" title="${esc(e.source)}">${esc(e.name)}<small>${sub2(e.formula)}${e.geometry === 'experimental' ? ' · exp.' : ''}</small></button>`).join('')}</div></section>
      ${mol ? `<section class="sb-sec"><h3>${esc(mol.name)} <small>${sub2(mol.formula || formula(this._moleculeModel().atoms))}</small></h3>
        <p class="sb-hint">${esc(mol.source)}${mol.url ? ` · <a href="${esc(mol.url)}" target="_blank" rel="noopener">PubChem page</a>` : ` · <a href="https://pubchem.ncbi.nlm.nih.gov/#query=${encodeURIComponent(mol.name)}" target="_blank" rel="noopener">find on PubChem</a>`}</p>
        <div class="sb-row"><button class="btn btn-ghost" data-act="mol-open">Open on its own</button><button class="btn btn-ghost" data-act="mol-add" ${this.model ? '' : 'disabled'}>Add at view centre</button></div>
        ${this.model?.mat ? `<h4>Place on a surface site</h4>
          <div class="sb-row"><label>Side <select data-place="side"><option value="top" ${p.side === 'top' ? 'selected' : ''}>top</option><option value="bottom" ${p.side === 'bottom' ? 'selected' : ''}>bottom</option></select></label><button class="btn btn-ghost" data-act="find-sites">Find sites</button></div>
          ${sites ? this._sitesPicker() : ''}
          <div class="sb-grid2"><label>Binding atom<select data-place="anchor">${this._moleculeModel().atoms.map((a, i) => `<option value="${i}" ${i === p.anchor ? 'selected' : ''}>${esc(a.el)}${i + 1}</option>`).join('')}</select></label>
            <label>Orientation<select data-place="orientation">${['upright', 'flat', 'as-is'].map(o => `<option ${o === p.orientation ? 'selected' : ''}>${o}</option>`).join('')}</select></label>
            <label>Spin about normal (°)<input type="number" step="15" value="${p.spin}" data-place="spin"></label><label>Tilt (°)<input type="number" step="5" value="${p.tilt}" data-place="tilt"></label>
            <label>Height (Å)<input type="number" step="0.05" min="0.3" value="${p.height}" placeholder="auto" data-place="height"></label></div>
          <button class="btn btn-primary" data-act="place" ${sites && p.site >= 0 ? '' : 'disabled'}>Place on site</button>
          <p class="sb-hint">Auto height: the binding atom at the sum of covalent radii from the site’s atoms. After placing, the molecule stays selected: drag it to move, Shift-drag to turn; the bonds update live.</p>` : ''}
      </section>` : ''}`;
  }

  _pBuild() {
    const m = this.model, sel = this.selection;
    const els = ['C', 'H', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'Si', 'B'];
    return `<section class="sb-sec"><h3>From SMILES</h3>
        <div class="sb-row"><input type="text" placeholder="e.g. CCO (ethanol)" data-smiles size="18" aria-label="SMILES"><button class="btn btn-primary" data-act="smiles-new">Build 3D</button><button class="btn btn-ghost" data-act="smiles-add" ${m ? '' : 'disabled'}>Add</button></div>
        <p class="sb-hint">SMILES describes a molecule in one line: C, N, O… atoms; = double, # triple bonds; ( ) branches; ring closures with digits (c1ccccc1 = benzene). Hydrogens are added automatically.</p></section>
      <section class="sb-sec"><h3>Grow from an atom</h3>
        <div class="sb-els">${els.map(e => `<button class="sb-el ${this._growEl === e ? 'on' : ''}" data-grow-el="${e}" style="--c:${ELEMENTS[e]?.color || '#999'}">${e}</button>`).join('')}<input type="text" size="3" maxlength="2" value="${esc(this._growEl || 'C')}" data-grow-input aria-label="Element"></div>
        <div class="sb-row"><label>Bond <select data-grow-order><option value="1">single</option><option value="2">double</option><option value="3">triple</option></select></label><button class="btn btn-primary" data-act="grow" ${m && sel.length === 1 ? '' : 'disabled'}>Add to selected atom</button><button class="btn btn-ghost" data-act="new-atom">New atom</button></div>
        <p class="sb-hint">Select one atom, pick an element, and the new atom goes in the free direction of the ideal shape (tetrahedral, trigonal, linear) at the bond length from covalent radii.</p></section>
      <section class="sb-sec"><h3>Bonds &amp; hydrogens</h3>
        <div class="sb-row"><span>Bond between the 2 selected:</span>${[1, 2, 3].map(o => `<button class="btn btn-ghost" data-act="bond-order" data-order="${o}" ${sel.length === 2 ? '' : 'disabled'}>${['', 'single', 'double', 'triple'][o]}</button>`).join('')}<button class="btn btn-ghost" data-act="bond-order" data-order="0" ${sel.length === 2 ? '' : 'disabled'}>none</button></div>
        <div class="sb-row"><button class="btn btn-ghost" data-act="add-h" ${m ? '' : 'disabled'}>Add hydrogens${sel.length ? ' (selected)' : ''}</button><button class="btn btn-primary" data-act="clean" ${m && !m.mat ? '' : 'disabled'}>Clean geometry (MMFF94s)</button></div>
        <p class="sb-hint">“Clean” relaxes the molecule with the MMFF94s force field (OpenChemLib): good starting geometries for organic molecules; relax with DFT afterwards.</p></section>`;
  }

  _pPassivate() {
    const m = this.model, p = this.pas;
    if (!m) return this._needModel();
    const ref = Boolean(m.reference && m.atoms.some(a => Number.isInteger(a.site)));
    return `<section class="sb-sec"><h3>Passivate dangling bonds</h3>
      <p class="sb-hint">${ref ? 'This structure was cut by the site, so the missing bonds are known exactly from the bulk crystal.' : 'No bulk reference (the structure was opened from a file): missing bonds are completed from the ideal shape of each element’s highest coordination. Cutting the slab or cluster here gives exact directions.'}</p>
      <div class="sb-grid2"><label>Where<select data-pas="side">${[['bottom', 'bottom surface'], ['top', 'top surface'], ['all', 'everywhere'], ['selected', 'selected atoms']].map(([v, l]) => `<option value="${v}" ${p.side === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>With<select data-pas="mode">${[['H', 'hydrogen'], ['pseudoH', 'pseudo-hydrogen (fractional charge)'], ['water', 'H on anions, OH on cations (oxides)']].map(([v, l]) => `<option value="${v}" ${p.mode === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <label class="sb-check"><input type="checkbox" data-pas="crowded" ${p.crowded ? 'checked' : ''}> First remove atoms that would need 3 or more passivating atoms</label>
      ${isAllMetal(m) ? '<p class="sb-warn">This is a metal. Metal surfaces are usually left bare: passivating puts H (often PtH₃-like groups) on every surface atom.</p>' : ''}
      <button class="btn btn-primary" data-act="passivate">Passivate</button>
      <p class="sb-hint">Hydrogen sits along each missing bulk bond at the element’s X–H length (Si–H 1.48 Å, C–H 1.09 Å …). Pseudo-hydrogens for compound semiconductors carry charge 2 − Zv/N (Ga 1.25, As 0.75) so each bond has two electrons.</p></section>`;
  }

  _pCluster() {
    const m = this.model, c = this.cluster;
    if (!m?.mat) return this._needModel('Open a crystal (with a cell) to cut a cluster, nanoparticle or flake from it.');
    const rowsPl = list => list.map((r, k) => `<div class="sb-row"><input type="text" size="8" value="${esc(r.hkl)}" data-cl-hkl="${k}" aria-label="hkl"><input type="number" step="0.1" min="0" value="${r.d ?? r.g}" data-cl-val="${k}" aria-label="value"><button class="btn btn-ghost sb-small" data-act="cl-del" data-k="${k}">×</button></div>`).join('');
    return `<section class="sb-sec"><h3>Shape</h3>
        <select data-cl="shape">${[['sphere', 'Sphere'], ['planes', 'Polyhedron from planes'], ['wulff', 'Wulff shape (surface energies)'], ['flake', 'Flake (2D: cut in the a–b plane)'], ['atoms', 'Selected atoms only']].map(([v, l]) => `<option value="${v}" ${c.shape === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${c.shape === 'sphere' ? `<label>Radius (Å)<input type="number" min="1" step="0.1" value="${c.radius}" data-cl="radius"></label>` : ''}
        ${c.shape === 'planes' ? `<p class="sb-hint">Planes (h k l) and their distance from the centre (Å).</p>${rowsPl(c.planes)}<button class="btn btn-ghost sb-small" data-act="cl-add">+ plane</button><label class="sb-check"><input type="checkbox" data-cl="family" ${c.family ? 'checked' : ''}> Include all symmetry-equivalent planes {h k l}</label>` : ''}
        ${c.shape === 'wulff' ? `<p class="sb-hint">Families {h k l} and surface energies γ (any unit; only ratios matter). Plane distance ∝ γ (Wulff construction).</p>${rowsPl(c.wulff)}<button class="btn btn-ghost sb-small" data-act="cl-add">+ family</button><label>Distance of the lowest-γ planes (Å)<input type="number" min="1" step="0.1" value="${c.size}" data-cl="size"></label>` : ''}
        ${c.shape === 'flake' ? `<div class="sb-grid2"><label>Outline<select data-cl="polygon">${['hexagon', 'triangle', 'square', 'circle'].map(p => `<option ${p === c.polygon ? 'selected' : ''}>${p}</option>`).join('')}</select></label><label>Radius (Å)<input type="number" min="1" step="0.1" value="${c.radius}" data-cl="radius"></label><label>Rotation (°)<input type="number" step="15" value="${c.rotation}" data-cl="rotation"></label></div><p class="sb-hint">For graphene, hBN, MoS₂ …: open a single layer (Surface tab, 1–3 planes). Rotate by 30° to switch zigzag ↔ armchair edges of a hexagon.</p>` : ''}
        ${c.shape === 'atoms' ? `<p class="sb-hint">Keeps the ${this.selection.length} selected atoms as a finite piece.</p>` : ''}
      </section>
      ${c.shape !== 'atoms' ? `<section class="sb-sec"><h3>Centre</h3><select data-cl="centre"><option value="atom" ${c.centre === 'atom' ? 'selected' : ''}>on the selected atom (else cell centre)</option><option value="cell" ${c.centre === 'cell' ? 'selected' : ''}>cell centre</option><option value="origin" ${c.centre === 'origin' ? 'selected' : ''}>cell origin</option></select>
        <p class="sb-hint">Atom-centred and between-atom centres give different clusters (e.g. Si₂₉H₃₆, Si₃₅H₃₆ and Si₈₇H₇₆ are atom-centred spheres).</p></section>` : ''}
      <section class="sb-sec"><h3>Edges</h3>
        <label>Remove atoms with fewer than <input type="number" min="0" max="6" step="1" value="${c.minNb}" data-cl="minNb"> neighbours</label>
        <label>Passivate<select data-cl="passivate">${[['auto', 'auto (H; none for metals)'], ['none', 'no'], ['H', 'with hydrogen'], ['pseudoH', 'pseudo-hydrogen'], ['water', 'H / OH (oxides)']].map(([v, l]) => `<option value="${v}" ${c.passivate === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="sb-check"><input type="checkbox" data-cl="crowded" ${c.crowded ? 'checked' : ''}> Remove atoms that would need 3+ H (no XH₃ groups)</label>
        <label>Vacuum box (Å each side, 0 = no cell)<input type="number" min="0" step="0.5" value="${c.vacuum}" data-cl="vacuum"></label>
        <button class="btn btn-primary" data-act="cluster">Cut cluster</button>
        <p class="sb-hint">Hydrogens go along the missing bulk bonds (exact directions). In pw.x use Γ-point only and assume_isolated = 'mt' for isolated clusters.</p></section>`;
  }

  _pHetero() {
    const m = this.model, h = this.het;
    if (!m?.mat) return this._needModel('Open or build the bottom layer first (a slab or a 2D material with vacuum).');
    const la = surfaceLattice(m);
    const len2 = v => Math.hypot(v[0], v[1]);
    const ang2 = (u, v) => Math.acos((u[0] * v[0] + u[1] * v[1]) / (len2(u) * len2(v))) * 180 / Math.PI;
    const B = h.B;
    let lb; try { lb = B ? surfaceLattice(B) : null; } catch { lb = null; }
    const rows = h.matches?.slice(0, 60).map((x, k) => `<tr class="${k === h.idx ? 'on' : ''}" data-match="${k}"><td>${x.pareto ? '★' : ''}</td><td>${x.atoms}</td><td>${x.nA}/${x.nB}</td><td>${f2(x.strain.max * 100, 2)}</td><td>${f2(x.strain.mean * 100, 2)}</td><td>${x.mismatch.map(v => f2(v * 100, 2)).join(' / ')}</td><td>${f2(x.twist, 1)}°</td></tr>`).join('') || '';
    const cur = h.matches?.[h.idx];
    return `<section class="sb-sec"><h3>Bottom layer (A) = current structure</h3>
        <p>${sub2(formula(m.atoms))} · a ${f2(len2(la.u), 3)} Å, b ${f2(len2(la.v), 3)} Å, γ ${f2(ang2(la.u, la.v), 2)}° · area ${f2(la.area, 2)} Å²</p></section>
      <section class="sb-sec"><h3>Top layer (B)</h3>
        ${this._windowOptions() ? `<div class="sb-row"><select data-het-win>${this._windowOptions()}</select><button class="btn btn-primary" data-act="het-from-window">Use this window</button></div>` : '<p class="sb-hint">Open the top layer in another window (＋ tab) to pick it here, or:</p>'}
        <div class="sb-row"><label class="btn btn-ghost sb-file">Open file…<input type="file" accept="${STRUCTURE_ACCEPT}" data-het-open hidden></label><button class="btn btn-ghost" data-act="het-same">Same as A</button></div>
        ${B ? `<p>${sub2(formula(B.atoms))} ${lb && B.pbc?.[2] === false ? `· a ${f2(len2(lb.u), 3)} Å, b ${f2(len2(lb.v), 3)} Å, γ ${f2(ang2(lb.u, lb.v), 2)}°` : ''}</p>
          ${B.pbc?.[2] !== false ? `<p class="sb-note">B looks like a bulk crystal. Cut a layer from it:</p><div class="sb-row"><input type="text" size="8" value="${esc(h.hklB)}" data-het="hklB" aria-label="hkl"><label>planes <input type="number" min="1" step="1" value="${h.planesB}" data-het="planesB"></label><button class="btn btn-ghost" data-act="het-cut">Cut layer</button></div>` : ''}` : ''}
      </section>
      ${B && B.pbc?.[2] === false ? `<section class="sb-sec"><h3>Lattice match</h3>
        <div class="sb-grid3"><label>Max strain (%)<input type="number" min="0.01" max="15" step="0.1" value="${h.maxStrain}" data-het="maxStrain"></label><label>Max atoms<input type="number" min="2" step="10" value="${h.maxAtoms}" data-het="maxAtoms"></label><label>Max area (Å²)<input type="number" min="5" step="10" value="${h.maxArea}" data-het="maxArea"></label></div>
        <button class="btn btn-primary" data-act="het-search">Find matching supercells</button>
        ${h.matches ? (h.matches.length ? `<div class="sb-tablewrap"><table class="sb-table sb-match"><thead><tr><th title="Pareto: no other match is both smaller and less strained">★</th><th>atoms</th><th>n<sub>A</sub>/n<sub>B</sub></th><th>max ε %</th><th>mean ε %</th><th>mismatch u / v %</th><th>twist</th></tr></thead><tbody>${rows}</tbody></table></div>
          <p class="sb-hint">Strain needed to make B fit A (principal strains of U from F = R·U). Mismatch along each matched vector: (|a<sub>A</sub>| − |a<sub>B</sub>|)/|a<sub>B</sub>|.</p>` : '<p class="sb-note">No match within these limits. Allow more strain or larger cells.</p>') : ''}
      </section>` : ''}
      ${cur ? `<section class="sb-sec"><h3>Build</h3>
        <div class="sb-grid2"><label>Strain applied to<select data-het="strainOn"><option value="top" ${h.strainOn === 'top' ? 'selected' : ''}>top layer B</option><option value="bottom" ${h.strainOn === 'bottom' ? 'selected' : ''}>bottom layer A</option><option value="both" ${h.strainOn === 'both' ? 'selected' : ''}>both (meet half way)</option></select></label>
          <label>Interlayer distance (Å)<input type="number" min="0.5" step="0.05" value="${h.distance}" data-het="distance"></label>
          <label>Shift of B along a (fraction)<input type="number" step="0.05" value="${h.shift[0]}" data-het="shift0"></label><label>along b<input type="number" step="0.05" value="${h.shift[1]}" data-het="shift1"></label>
          <label>Vacuum (Å)<input type="number" min="0" step="0.5" value="${h.vacuum}" data-het="vacuum"></label></div>
        ${Math.abs(cur.twist) > 0.01 && Math.abs(cur.strain.max) < 1e-3 ? `<p class="sb-hint">Twisted layers: moiré period ≈ ${f2(moirePeriod(Math.min(len2(la.u), len2(la.v)), cur.twist), 1)} Å.</p>` : ''}
        <button class="btn btn-primary" data-act="het-build">Build heterostructure (${cur.atoms} atoms)</button>
        <p class="sb-hint">Van der Waals stacks: ~3.2–3.5 Å; turn on a dispersion correction (e.g. DFT-D3) in the QE input.</p></section>` : ''}`;
  }

  // ═══ fields (inputs that change state without an action) ═════════════════
  _field(t, live = false) {
    if (t.matches('[data-open]')) { const f = t.files[0]; t.value = ''; if (f) f.text().then(x => this._loadText(f.name, x)); return; }
    if (t.matches('[data-het-open]')) { const f = t.files[0]; t.value = ''; if (f) f.text().then(x => this._loadHetB(f.name, x)); return; }
    if (t.matches('[data-sc-preset]')) { this.$('[data-sc-matrix]').hidden = t.value !== 'custom'; return; }
    if (t.matches('[data-term]')) { this.slab.term = Number(t.value); this._slabPreview(); this._panel(); return; }
    if (t.matches('[data-slab]')) { const k = t.dataset.slab; this.slab[k] = t.type === 'checkbox' ? t.checked : Number(t.value); return; }
    if (t.matches('[data-hkl]')) { this.slab.hkl = t.value; return; }
    if (t.matches('[data-sym-tol]')) { this.sym.tol = Number(t.value) || 0.01; return; }
    if (t.matches('[data-mol-tol]')) { this.sym.molTol = Number(t.value) || 0.1; return; }
    if (t.matches('[data-cat]')) { this.place.category = t.value; this._panel(); return; }
    if (t.matches('[data-place]')) {
      const k = t.dataset.place;
      if (k === 'side') { this.place.side = t.value; this.place.sites = null; this.place.site = -1; this.viewer.setOverlay('sites', null); this._panel(); return; }
      this.place[k] = ['spin', 'tilt', 'anchor'].includes(k) ? Number(t.value) : t.value; return;
    }
    if (t.matches('[data-pas]')) { this.pas[t.dataset.pas] = t.type === 'checkbox' ? t.checked : t.value; return; }
    if (t.matches('[data-cl]')) { const k = t.dataset.cl; this.cluster[k] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value; if (k === 'shape') this._panel(); return; }
    if (t.matches('[data-cl-hkl],[data-cl-val]')) {
      const list = this.cluster.shape === 'wulff' ? this.cluster.wulff : this.cluster.planes, k = Number(t.dataset.clHkl ?? t.dataset.clVal);
      if (t.dataset.clHkl !== undefined) list[k].hkl = t.value; else if (this.cluster.shape === 'wulff') list[k].g = Number(t.value); else list[k].d = Number(t.value);
      return;
    }
    if (t.matches('[data-het]')) {
      const k = t.dataset.het;
      if (k === 'shift0' || k === 'shift1') this.het.shift[Number(k.slice(-1))] = Number(t.value);
      else this.het[k] = t.type === 'number' ? Number(t.value) : t.value;
      return;
    }
    if (t.matches('[data-grow-input]')) { this._growEl = t.value.trim(); return; }
    void live;
  }

  // ═══ actions ══════════════════════════════════════════════════════════════
  async _action(act, el) {
    try {
      const m = this.model, sel = this.selection;
      switch (act) {
        case 'new-window': {
          if (this.layout === 'tabs' || !this.panes.some(p => !p.docId)) { this.activeDocId = null; this.panes[this.activePane].docId = this.layout === 'float' ? this.panes[this.activePane].docId : null; }
          if (this.layout !== 'float') { const free = this.panes.findIndex(p => !p.docId); this.activePane = free >= 0 ? free : this.activePane; this.panes[this.activePane].docId = null; this.activeDocId = null; this._renderPane(this.activePane); this._afterActivate(); }
          else { this._boxForm = true; this._tab('structure'); }
          break;
        }
        case 'reopen-closed': if (this._closed) { const c = this._closed; this._closed = null; this._newDoc(c.model, { title: c.title, select: c.selection }); } break;
        case 'bring-back': if (this._unload) this._unload(); window.removeEventListener('beforeunload', this._unload); this._unload = null; window.close(); break;
        case 'pop-out': this._popOut(); break;
        case 'duplicate': this._newDoc(cloneModel(m), { title: `${this.doc.title} (copy)` }); break;
        case 'rename': { const t = (this.$('[data-rename]')?.value || '').trim(); if (t) { this.doc.title = t; this.doc.model = { ...this.doc.model, title: t }; this._docsChanged(); this._renderPane(this.activePane); } break; }
        case 'send-sel': case 'send-all': {
          const target = this.$('[data-send-target]').value;
          const clip = act === 'send-sel' ? copyAtoms(m, sel) : copyAtoms(m, m.atoms.map((_, i) => i));
          if (!clip) throw new Error('Select atoms to send.');
          const title = act === 'send-all' ? `${this.doc.title} (copy)` : `${this.doc.title}_part`;
          if (this.popout) { this._post({ type: 'send', target, clip, title }); showMessage('Sent to the main builder.', 'info'); break; }
          if (target === 'new') { const nm = act === 'send-all' ? { ...cloneModel(m), title } : this._clipModel(clip, title); this._newDoc(nm); break; }
          const t = this.docs.find(d => d.id === target);
          if (t.popped) this._post({ type: 'paste', id: t.id, clip }); else this._pasteInto(t, clip, act === 'send-all' && t.model.mat ? null : this._centreOf(t.model));
          showMessage(`Sent ${clip.atoms.length} atom(s) to “${t.title}”.`, 'info');
          break;
        }
        case 'bulk-from-window': { const id = this.$('[data-bulk-win]').value; this.slab.bulk = { ...cloneModel(await this._modelOf(id)), title: this.docs.find(d => d.id === id)?.title || 'slab' }; this.slab.info = null; this.slab.term = 0; this._panel(); break; }
        case 'het-from-window': { const B = cloneModel(await this._modelOf(this.$('[data-het-win]').value)); if (B.mat && vacuumInfo(B).vacuum > 5) B.pbc = [true, true, false]; this.het.B = B; this.het.matches = null; this._panel(); break; }
        case 'mol-from-window': {
          const mm = await this._modelOf(this.$('[data-mol-win]').value);
          this.place.molecule = { id: 'window', name: mm.title || 'molecule', atoms: mm.atoms.map(a => ({ el: a.el, x: a.x, y: a.y, z: a.z })), bonds: mm.bonds || null, source: 'From an open window', formula: formula(mm.atoms), sources: mm.sources || [] };
          this.place.anchor = 0; this._panel(); break;
        }
        case 'compare': this._compare = this._compareDocs(this.$('[data-cmp-a]').value, this.$('[data-cmp-b]').value); this._panel(); break;
        case 'new-box': this._boxForm = true; this._tab('structure'); this.$('[data-boxform]').hidden = false; break;
        case 'make-box': {
          const v = k => Number(this.$(`[data-box="${k}"]`).value);
          this._set(emptyBox({ a: v('a'), b: v('b'), c: v('c'), alpha: v('alpha'), beta: v('beta'), gamma: v('gamma') }), { fit: true, newWindow: true });
          this._boxForm = false; showMessage('Empty box ready. Paste atoms into it, or add a molecule (Molecules tab).', 'info');
          break;
        }
        case 'go-molecules': this._tab('molecules'); break;
        case 'go-build': this._tab('build'); break;
        case 'supercell': {
          const id = this.$('[data-sc-preset]').value;
          const M = id === 'custom' ? [0, 1, 2].map(i => [0, 1, 2].map(j => Number(this.$(`[data-m="${i}${j}"]`).value))) : SUPERCELL_PRESETS.find(p => p.id === id).M;
          this._set(supercell(m, M));
          break;
        }
        case 'vacuum': this._set(setVacuum(m, Number(this.$('[data-vac]').value), { axis: Number(this.$('[data-vac-axis]').value), centre: this.$('[data-vac-centre]').checked })); break;
        case 'remove-cell': this._set(removeCell(m), { fit: true }); break;
        case 'box-molecule': this._set(boxAround(m, Number(this.$('[data-boxvac]').value)), { fit: true }); break;
        case 'save-as': openSaveAs([{ name: `${m.title || 'structure'}.cif`, model: { ...m, source: 'cif' } }], { title: 'Save structure as' }); break;
        case 'qe-input': {
          const text = qeInputFor(m, { dipole: Boolean(this.$('[data-dipole]')?.checked) });
          const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = `${(m.title || 'structure').replace(/[^\w.-]+/g, '_')}.in`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
          break;
        }
        case 'send-qe': sendStructure(this.appState, 'cif-editor', { text: writeCIF(m), name: `${m.title || 'structure'}.cif` }); this.navigate('cif-editor'); break;
        case 'send-image': sendStructure(this.appState, 'image-studio', { text: writeCIF(m.mat ? m : boxAround(m, 5)), name: `${m.title || 'structure'}.cif` }); this.navigate('image-studio'); break;
        // ── selection ──
        case 'sel-element': this._select(selectByElement(m, this.$('[data-sel-el]').value)); break;
        case 'sel-height': { const lo = Number(this.$('[data-sel-lo]').value || -1e9), hi = Number(this.$('[data-sel-hi]').value || 1e9); this._hLo = this.$('[data-sel-lo]').value; this._hHi = this.$('[data-sel-hi]').value; this._select(selectByHeight(m, lo, hi)); break; }
        case 'sel-within': this._select(selectWithin(m, sel[0], Number(this.$('[data-sel-r]').value))); break;
        case 'sel-connected': this._select(selectConnected(m, sel)); break;
        case 'sel-all': this._select(m.atoms.map((_, i) => i)); break;
        case 'sel-invert': this._select(invertSelection(m, sel)); break;
        case 'sel-none': this._select([]); break;
        // ── clipboard ──
        case 'copy': if (!sel.length) break; this.clipboard = copyAtoms(m, sel); this._shareClipboard(); showMessage(`Copied ${sel.length} atom${sel.length === 1 ? '' : 's'}.`, 'info'); this._refreshPanelLight(); break;
        case 'cut': if (!sel.length) break; this.clipboard = copyAtoms(m, sel); this._shareClipboard(); this._set(deleteAtoms(m, sel)); break;
        case 'paste': await this._paste(); break;
        case 'delete': if (!sel.length) break; this._set(deleteAtoms(m, sel)); this._backToSelect(); break;
        case 'set-element': { const e = (this.$('[data-new-el]').value || '').trim(); const el2 = e ? e[0].toUpperCase() + e.slice(1).toLowerCase() : ''; if (!ELEMENTS[el2]) throw new Error(`“${e}” is not an element.`); this._set(setElement(m, sel, el2), { select: sel }); break; }
        case 'fix': this._set(setFixed(m, sel, true), { select: sel }); break;
        case 'free': this._set(setFixed(m, sel, false), { select: sel }); break;
        case 'move': { const v = [0, 1, 2].map(k => Number(this.container.querySelector(`[data-mv="${k}"]`).value) || 0); this._set(translateAtoms(m, sel, v), { select: sel }); break; }
        case 'rotate': {
          const ax = this.$('[data-rot-axis]').value, ang = Number(this.$('[data-rot-ang]').value) || 0;
          const axis = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[ax] || (m.mat ? (ax === 'c' ? axisNormal(m.mat, 2) : rowsOf(m.mat)[ax === 'a' ? 0 : 1]) : [0, 0, 1]);
          this._set(rotateAtoms(m, sel, axis, ang), { select: sel }); break;
        }
        // ── bonds ──
        case 'hide-bond': this._set(setBondHidden(m, this.bonds[this.selectedBond], true)); break;
        case 'show-bond': this._set(setBondHidden(m, this.bonds[this.selectedBond], false)); break;
        case 'show-all-bonds': this._set({ ...cloneModel(m), hiddenBonds: [] }); break;
        case 'break-bond': {
          const r = breakBond(m, this.bonds[this.selectedBond], { distance: Number(this.$('[data-break-d]').value) || 1.5, cap: this.$('[data-break-cap]').checked });
          this._set(r.model, { select: [...r.moved, ...r.capped] });
          if (r.ring) showMessage('This bond is in a ring, so only the second atom was moved.', 'info');
          break;
        }
        // ── surface ──
        case 'slab-back': this.slab.preview = false; this.viewer.setOverlay('planes', null); this.viewer.setOverlay('ghost', null); this._legend(''); if (this.model) this._show({ record: false, fit: true }); else this.viewer.setModel(newModel(), []); break;
        case 'slab-use-current': this.slab.bulk = { ...cloneModel(m), title: this._baseName() }; this.slab.info = null; this.slab.term = 0; this._panel(); break;
        case 'slab-find': {
          const { reduced, fourIndex, hkl } = parseMiller(this.slab.hkl);
          this.slab.info = findTerminations(this.slab.bulk, hkl);
          this.slab.term = 0; this._slabPreview(); this._panel();
          if (reduced) showMessage(`Reduced to (${hkl.join(' ')}): the same plane family.`, 'info');
          if (fourIndex) showMessage(`(h k i l) read as (${hkl.join(' ')}) in three-index notation.`, 'info');
          break;
        }
        case 'slab-build': {
          const s = this.slab, t = s.info.terminations[s.term];
          const slab = buildSlab(s.bulk, s.info.oriented.hkl, { planes: s.planes, termination: t, vacuum: s.vacuum, fixBottom: s.fix, symmetric: s.symmetric });
          slab.slabInfo = { ...slab.slabInfo, symmetric: s.symmetric, termination: t.label };
          this.slab.preview = false; this.viewer.setOverlay('planes', null); this.viewer.setOverlay('ghost', null);
          this._set(slab, { fit: true, result: true });
          const st = stoichiometry(s.bulk, slab);
          showMessage(`Slab built: ${formula(slab.atoms)}, ${slab.slabInfo.nPlanes} plane${slab.slabInfo.nPlanes === 1 ? '' : 's'}${st.stoichiometric ? ', stoichiometric' : `, not stoichiometric (excess ${Object.entries(st.excess).map(([e, x]) => `${e} ${x > 0 ? '+' : ''}${x}`).join(', ')})`}.${slab.notes?.length ? ' ' + slab.notes.join(' ') : ''}`, 'info');
          break;
        }
        // ── symmetry ──
        case 'sym-find': await loadMoyo(); this.sym.data = analyzeCrystal(m, this.sym.tol); this._panel(); break;
        case 'sym-impose': {
          const r = symmetrizeCrystal(m, this.sym.data);
          const hm = this.sym.data.hm;
          this._set(r.model);
          showMessage(`Imposed ${hm}: atoms moved up to ${f2(r.maxShift, 4)} Å, cell vectors changed up to ${f2(r.cellChange, 4)} Å.`, 'info');
          break;
        }
        case 'sym-conv': case 'sym-prim': {
          const d = this.sym.data, cell = act === 'sym-conv' ? d.std : d.prim;
          this._set({ ...modelFromMoyoCell(cell, `${m.title || 'structure'}_${act === 'sym-conv' ? 'conventional' : 'primitive'}`), sources: [...(m.sources || [])] }, { fit: true, result: true });
          break;
        }
        case 'pg-find': { this.sym.pg = moleculePointGroup(m.atoms, this.sym.molTol ?? 0.1); this._drawSymmetry(); this._panel(); break; }
        case 'pg-impose': { const r = symmetrizeMolecule(m.atoms, this.sym.molTol ?? 0.1); this._set({ ...cloneModel(m), atoms: r.atoms }); showMessage(`Now exactly ${r.group}; atoms moved up to ${f2(r.maxShift, 4)} Å.`, 'info'); break; }
        // ── molecules ──
        case 'pubchem': {
          const q = this.$('[data-pubchem]').value;
          el.disabled = true; el.textContent = 'Searching…';
          await loadOCL();
          const r = await fetchPubChem(q);
          this.place.molecule = { id: `pubchem-${r.cid}`, name: r.title, atoms: r.model.atoms, bonds: r.model.bonds, source: r.source, url: r.url, sources: r.sources };
          this.place.anchor = 0; this._panel();
          break;
        }
        case 'mol-open': this._set(this._moleculeModel(), { fit: true, newWindow: true }); break;
        case 'mol-add': { const mm = this._moleculeModel(); const r = pasteAtoms(m, { atoms: mm.atoms, bonds: mm.bonds, centre: [0, 0, 0], sources: mm.sources }, { at: this._viewCentre() }); this._set(r.model, { select: r.added }); break; }
        case 'find-sites': this.place.sites = findSites(m, { side: this.place.side }); this.place.site = this.place.sites.findIndex(st => !st.occupied); this._drawSites(); this.viewer.viewAlong('top'); this._panel(); break;
        case 'place': {
          const p = this.place, site = p.sites[p.site];
          const r = placeMolecule(m, this._moleculeModel(), site, { anchor: p.anchor, orientation: p.orientation, spin: p.spin, tilt: p.tilt, height: p.height === '' ? null : Number(p.height) });
          const group = siteGroup(site);
          this._set(r.model, { select: r.added });
          // the sites stay on screen, now with this one taken: the next click places on the next free site
          p.sites = findSites(this.model, { side: p.side }); p.site = -1; p.site = this._nextSite(group, 1, true); this._drawSites(); this._panel();
          const bad = clashes(r.model, r.added);
          if (bad.length) showMessage(`${bad.length} atom pair(s) are too close — change the spin, tilt or height.`, 'error');
          break;
        }
        // ── build ──
        case 'smiles-new': case 'smiles-add': {
          await loadOCL();
          const mol = moleculeFromSmiles(this.$('[data-smiles]').value);
          if (act === 'smiles-new' || !m) this._set(mol, { fit: true, newWindow: true });
          else { const r = pasteAtoms(m, { atoms: mol.atoms, bonds: mol.bonds, centre: [0, 0, 0] }, { at: this._viewCentre() }); this._set(r.model, { select: r.added }); }
          break;
        }
        case 'grow': this._grow(); break;
        case 'new-atom': {
          const e = this._growElement(), base = m || newModel({ title: 'molecule' });
          if (!base.mat && !base.bonds) base.bonds = [];
          const r = pasteAtoms(base, { atoms: [{ el: e, label: e, x: 0, y: 0, z: 0 }], bonds: [], centre: [0, 0, 0] }, { at: m ? this._viewCentre() : [0, 0, 0] });
          this._set(r.model, { select: r.added, fit: !m });
          break;
        }
        case 'bond-order': {
          if (m.mat) throw new Error('Bond orders are for molecules (no cell). Remove the cell or build the molecule first.');
          this._set(setBondOrder(m, sel[0], sel[1], Number(el.dataset.order)), { select: sel }); break;
        }
        case 'add-h': {
          if (m.mat) { const r = passivate(m, { side: sel.length ? 'all' : 'all', only: sel.length ? sel : null }); this._set(r.model, { select: r.added }); showMessage(`Added ${r.added.length} H.`, 'info'); break; }
          const r = addHydrogens(m, { only: sel.length ? sel : null }); this._set(r.model); showMessage(`Added ${r.added} H.`, 'info'); break;
        }
        case 'clean': { await loadOCL(); const r = cleanGeometry(m); this._set(r.model); showMessage(`${r.note} Energy ${f2(r.energy, 2)} kcal/mol.`, 'info'); break; }
        // ── passivate ──
        case 'passivate': {
          const p = this.pas;
          const r = passivate(m, { side: p.side === 'selected' ? 'all' : p.side, only: p.side === 'selected' ? sel : null, mode: p.mode, removeCrowded: p.crowded });
          this._set(r.model, { select: r.added });
          showMessage(`Added ${r.added.length} atom(s) on ${r.dangling} dangling bond(s)${Object.keys(r.perAtom).length ? ` (${Object.entries(r.perAtom).map(([k, n]) => `${n} ${k}`).join(', ')})` : ''}. ${r.notes.join(' ')}`, r.clashes.length ? 'error' : 'info');
          break;
        }
        // ── cluster ──
        case 'cl-add': (this.cluster.shape === 'wulff' ? this.cluster.wulff : this.cluster.planes).push(this.cluster.shape === 'wulff' ? { hkl: '1 1 0', g: 1.2 } : { hkl: '1 1 0', d: 6 }); this._panel(); break;
        case 'cl-del': (this.cluster.shape === 'wulff' ? this.cluster.wulff : this.cluster.planes).splice(Number(el.dataset.k), 1); this._panel(); break;
        case 'cluster': await this._cluster(); break;
        // ── hetero ──
        case 'het-same': this.het.B = cloneModel(m); this.het.matches = null; this._panel(); break;
        case 'het-cut': { const { hkl } = parseMiller(this.het.hklB); this.het.B = buildSlab(this.het.B, hkl, { planes: this.het.planesB, vacuum: 15 }); this.het.matches = null; this._panel(); break; }
        case 'het-search': await this._heteroSearch(el); break;
        case 'het-build': {
          const h = this.het, r = buildHeterostructure(m, h.B, h.matches[h.idx], { strainOn: h.strainOn, distance: h.distance, shift: h.shift, vacuum: h.vacuum });
          r.model.sources = mergeSources(m.sources, h.B.sources);
          this._set(r.model, { fit: true, result: true });
          showMessage(`Built ${formula(r.model.atoms)}. Strain: bottom ${f2(r.strainA.max * 100, 2)} %, top ${f2(r.strainB.max * 100, 2)} %.`, 'info');
          break;
        }
        default: break;
      }
    } catch (e) {
      showMessage(e.message || String(e));
      if (act === 'pubchem') this._panel();
    }
  }

  _applyMove(moved) {
    const m = cloneModel(this.model);
    moved.forEach(([i, p]) => { [m.atoms[i].x, m.atoms[i].y, m.atoms[i].z] = p; });
    this.model = m;
    this._show();
  }

  /** Formula, cell and atom shifts between two windows. */
  _compareDocs(a, b) {
    const A = this.docs.find(d => d.id === a)?.model, B = this.docs.find(d => d.id === b)?.model;
    if (!A || !B) throw new Error('Pick two open windows.');
    const rows = [['Formula', `${sub2(formula(A.atoms))} vs ${sub2(formula(B.atoms))}`], ['Atoms', `${A.atoms.length} vs ${B.atoms.length}`]];
    if (A.mat && B.mat) {
      const la = rowsOf(A.mat).map(norm), lb = rowsOf(B.mat).map(norm);
      rows.push(['a, b, c (Å)', `${la.map(x => f2(x, 3)).join(', ')} vs ${lb.map(x => f2(x, 3)).join(', ')}`]);
      rows.push(['Δ a, b, c', la.map((x, k) => `${f2((lb[k] / x - 1) * 100, 2)} %`).join(', ')]);
    }
    if (A.atoms.length === B.atoms.length && A.atoms.every((x, i) => x.el === B.atoms[i].el)) {
      const d = A.atoms.map((x, i) => (A.mat && B.mat ? periodicShift(A, x, B.atoms[i]) : norm(sub(pos(B.atoms[i]), pos(x)))));
      const k = d.indexOf(Math.max(...d));
      rows.push(['Largest atom shift', `${f2(d[k], 3)} Å (${A.atoms[k].el}${k + 1})`], ['Mean shift', `${f2(d.reduce((s, x) => s + x, 0) / d.length, 3)} Å`]);
    } else rows.push(['Atom shifts', 'not compared: different atoms or order']);
    return rows;
  }

  _viewCentre() { const t = this.viewer.target; return [t.x, t.y, t.z]; }

  _shareClipboard() { this._post({ type: 'clipboard', clip: this.clipboard }); this._writeSystemClipboard(); }

  _writeSystemClipboard() {
    const c = this.clipboard;
    const text = `${c.atoms.length}\nPadarthKhoj atoms\n${c.atoms.map(a => `${a.el} ${a.x.toFixed(6)} ${a.y.toFixed(6)} ${a.z.toFixed(6)}`).join('\n')}\n`;
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  async _paste() {
    if (!this.clipboard) {
      // try the system clipboard: XYZ text from another program
      try {
        const text = await navigator.clipboard.readText();
        const r = readStructure('clipboard.xyz', text);
        this.clipboard = { atoms: r.atoms.map(a => ({ el: a.el, label: a.el, x: a.x, y: a.y, z: a.z })), bonds: null, centre: [0, 0, 0] };
        const n = this.clipboard.atoms.length; this.clipboard.centre = this.clipboard.atoms.reduce((s, a) => add(s, scale(pos(a), 1 / n)), [0, 0, 0]);
      } catch { throw new Error('Copy some atoms first (or XYZ text from another program).'); }
    }
    const m = this.model || newModel({ title: 'pasted' });
    if (!m.mat && !m.bonds) m.bonds = [];
    const where = this.$('[data-paste-at]')?.value || 'same';
    let at = null;
    if (where === 'centre' || !this.model) at = this.model ? this._viewCentre() : null;
    if (where === 'next' && this.selection.length) { const a = this.model.atoms[this.selection[0]]; at = add(pos(a), [2.5, 0, 0]); }
    const r = pasteAtoms(m, this.clipboard, { at });
    this._set(r.model, { select: r.added, fit: !this.model });
    if (r.merged) showMessage(`${r.merged} pasted atom(s) landed on existing atoms of the same element and were merged.`, 'info');
    if (r.clashes.length) showMessage(`${r.clashes.length} pasted atom pair(s) are too close; drag the pasted atoms to a free place.`, 'error');
  }

  _growElement() { const e = (this._growEl || this.$('[data-grow-input]')?.value || 'C').trim(); const el = e[0].toUpperCase() + e.slice(1).toLowerCase(); if (!ELEMENTS[el]) throw new Error(`“${e}” is not an element.`); return el; }

  _grow() {
    const m = this.model, i = this.selection[0], el = this._growElement(), order = Number(this.$('[data-grow-order]').value) || 1;
    if (!m.mat) { const g = growAtom(m, i, el, { order }); this._set(g, { select: [g.atoms.length - 1] }); return; }
    // crystals: use the periodic neighbours for the free direction
    const lists = neighbourLists(m), vecs = lists[i].map(nb => nb.v);
    const dirs = completeShape(vecs, Math.max(4, vecs.length + 1));
    const u = dirs.length ? dirs[0] : [0, 0, 1];
    const p = add(pos(m.atoms[i]), scale(unit(u), covalentRadius(m.atoms[i].el) + covalentRadius(el)));
    const mm = cloneModel(m); mm.atoms.push({ el, label: el, x: p[0], y: p[1], z: p[2] });
    this._set(mm, { select: [mm.atoms.length - 1] });
  }

  _moleculeModel() {
    const mol = this.place.molecule;
    if (!mol) throw new Error('Pick a molecule first.');
    const atoms = mol.atoms.map(a => (Array.isArray(a) ? { el: a[0], label: a[0], x: a[1], y: a[2], z: a[3] } : { el: a.el, label: a.el, x: a.x, y: a.y, z: a.z }));
    const bonds = (mol.bonds || []).map(b => (Array.isArray(b) ? { i: b[0], j: b[1], order: b[2] } : { ...b }));
    const m = { title: mol.name, mat: null, pbc: [false, false, false], atoms, bonds: bonds.length ? bonds : null, hiddenBonds: [], notes: [mol.source], source: 'builder', sources: mol.sources || [] };
    if (!m.bonds) m.bonds = perceiveBonds(m);
    return m;
  }

  // ═══ surface preview ══════════════════════════════════════════════════════
  _slabPreview() {
    const s = this.slab, info = s.info;
    if (!info) return;
    const bulk = s.bulk, reps = [2, 2, 2];
    const t = info.terminations[s.term];
    const cp = cutPlanesInBulk(bulk, info.oriented.hkl, t, reps);
    const rows = rowsOf(bulk.mat);
    const ghost = [];
    for (let i = 0; i < reps[0]; i++) for (let j = 0; j < reps[1]; j++) for (let k = 0; k < reps[2]; k++) bulk.atoms.forEach(a => {
      const p = add(pos(a), add(add(scale(rows[0], i), scale(rows[1], j)), scale(rows[2], k)));
      const h = dot(p, cp.normal), near = cp.offsets.some(o => Math.abs(((h - o) % cp.d + cp.d) % cp.d - 0) < 0.25 || Math.abs(((h - o) % cp.d + cp.d) % cp.d - cp.d) < 0.25);
      ghost.push({ el: a.el, x: p[0], y: p[1], z: p[2], highlight: near });
    });
    // all atomic planes faint, the cut planes solid
    const planes = [];
    info.planes.forEach(pl => {
      const zHere = pl.z; // in the oriented cell; cut at t.cut → atomic planes at cut + (z − cut)
      for (let m = -6; m <= 6; m++) {
        const off = zHere + m * cp.d;
        const poly = planePolygon(rows, cp.normal, off, { reps });
        if (poly.length) planes.push({ points: poly, color: 0x60a5fa, opacity: 0.08 });
      }
    });
    const mid = (Math.min(...cp.offsets) + Math.max(...cp.offsets)) / 2;
    const main = cp.offsets.reduce((b, o) => (Math.abs(o - mid) < Math.abs(b - mid) ? o : b), cp.offsets[0]);
    cp.offsets.forEach(o => { const poly = planePolygon(rows, cp.normal, o, { reps }); if (poly.length) planes.push({ points: poly, color: 0xf59e0b, opacity: o === main ? 0.55 : 0.12 }); });
    this.slab.preview = true;
    this.viewer.setOverlay('ghost', { atoms: ghost, opacity: 0.85, cell: rows, origin: [0, 0, 0] });
    this.viewer.setOverlay('planes', planes);
    this.viewer.setModel({ ...newModel({ title: 'preview' }), mat: null, atoms: [] }, []);
    this.viewer.fit();
    this.viewer.toolDock?.setEmpty(false);   // the toolbar stays during the preview (view, reset, picture)
    this._legend(`<span><i style="background:#f59e0b"></i>cut (${esc(t.label)})</span><span><i style="background:#60a5fa"></i>atomic planes</span><button class="btn btn-primary sb-small" data-act="slab-back" title="Leave the preview and show the structure again">Exit preview</button>`);
  }

  /** One button per kind of site (top Pt, bridge Pt …) with how many are free; ◀ ▶ step through that kind. */
  _sitesPicker() {
    const p = this.place, sites = p.sites, cur = sites[p.site];
    if (!sites.length) return '<p class="sb-note">No surface found on this side.</p>';
    const groups = [...new Set(sites.map(siteGroup))];
    const chips = groups.map(g => {
      const all = sites.filter(st => siteGroup(st) === g), free = all.filter(st => !st.occupied).length, first = all[0];
      const colour = (SITE_COLOURS[first.type] || 0x888888).toString(16).padStart(6, '0');
      return `<button class="sb-site ${cur && siteGroup(cur) === g ? 'on' : ''}" data-site-group="${esc(g)}" ${free ? '' : 'disabled'} title="${free} of ${all.length} free"><i style="background:#${colour}"></i>${esc(first.label)} <small>${esc(first.elements)} · ${free === all.length ? `×${all.length}` : `${free}/${all.length} free`}</small></button>`;
    }).join('');
    let nav = '';
    if (cur) { const same = sites.filter(st => siteGroup(st) === siteGroup(cur)); nav = `<div class="sb-site-nav"><button class="btn btn-ghost sb-small" data-site-step="-1" aria-label="Previous site of this kind">◀</button><span>${esc(cur.label)} ${same.indexOf(cur) + 1} of ${same.length}${cur.occupied ? ' · <b>taken</b>' : ''}</span><button class="btn btn-ghost sb-small" data-site-step="1" aria-label="Next site of this kind">▶</button></div>`; }
    return `<div class="sb-sites">${chips}</div>${nav}<p class="sb-hint">Or click a coloured marker in the viewer.</p>`;
  }

  /** Index of the next (dir 1) or previous (−1) site of a kind after the current one; free sites only when `freeOnly`. */
  _nextSite(group, dir = 1, freeOnly = false) {
    const sites = this.place.sites || [], idx = sites.map((st, k) => k).filter(k => siteGroup(sites[k]) === group && (!freeOnly || !sites[k].occupied));
    if (!idx.length) return this.place.site;
    const at = idx.indexOf(this.place.site);
    return at < 0 ? idx[0] : idx[(at + dir + idx.length) % idx.length];
  }

  /** Move has nothing to act on once its atoms are gone or a new window opens: go back to Select, the starting mode. */
  _backToSelect() {
    if (this.mouseMode !== 'move') return;
    this.mouseMode = 'select';
    this.panes.forEach(p => p.viewer?.setMode('select'));
    this.container.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === 'select'));
  }

  /** The window's name, used to name results built from it (the CIF data name is often “image0”). */
  _baseName() { return this.doc?.title || this.model?.title || 'structure'; }

  _legend(html) { const l = this._paneEl()?.querySelector('.sb-legend'); if (!l) return; l.hidden = !html; l.innerHTML = html || ''; }

  _drawSites() {
    const p = this.place;
    if (!p.sites) { this.viewer.setOverlay('sites', null); this._legend(''); return; }
    this.viewer.setOverlay('sites', p.sites.map((s, k) => ({ p: add(s.p, scale(s.normal, 0.6)), color: s.occupied ? 0x6b7280 : SITE_COLOURS[s.type], active: k === p.site })));
    const types = [...new Set(p.sites.map(s => s.type))];
    this._legend(types.map(t => `<span><i style="background:#${SITE_COLOURS[t].toString(16).padStart(6, '0')}"></i>${p.sites.find(s => s.type === t).label}</span>`).join(''));
  }

  _drawSymmetry() {
    const pg = this.sym.pg, m = this.model;
    if (!pg) return;
    const size = Math.max(2, ...m.atoms.map(a => norm(sub(pos(a), pg.centre)))) + 1;
    this.viewer.setOverlay('symmetry', { centre: pg.centre, size, axes: pg.elements.axes.filter(a => Number.isFinite(a.order)), mirrors: pg.elements.mirrors, inversion: pg.elements.inversion });
  }

  // ═══ cluster ══════════════════════════════════════════════════════════════
  async _cluster() {
    const m = this.model, c = this.cluster;
    let shape, centre = null;
    const notes = [];
    if (c.centre === 'atom') {
      if (this.selection.length === 1) centre = { atom: this.selection[0] };
      else if (c.shape !== 'atoms') notes.push(this.selection.length ? 'More than one atom was selected, so the cluster is centred on the cell centre.' : 'No atom was selected, so the cluster is centred on the cell centre.');
    }
    else if (c.centre === 'origin') centre = { frac: [0, 0, 0] };
    let rotations = null;
    if ((c.shape === 'planes' && c.family) || c.shape === 'wulff') { await loadMoyo(); rotations = analyzeCrystal(m, 0.01).operations.map(o => o.R); }
    if (c.shape === 'sphere') shape = { type: 'sphere', radius: c.radius };
    else if (c.shape === 'planes') shape = { type: 'planes', planes: c.planes.flatMap(p => familyNormals(m, parseMiller(p.hkl).hkl, c.family ? rotations : null).map(normal => ({ normal, distance: p.d }))) };
    else if (c.shape === 'wulff') shape = { type: 'planes', planes: wulffPlanes(m, c.wulff.map(w => ({ hkl: parseMiller(w.hkl).hkl, gamma: w.g })), c.size, rotations) };
    else if (c.shape === 'flake') shape = { type: 'flake', polygon: c.polygon, radius: c.radius, rotation: c.rotation };
    else shape = { type: 'atoms', indices: this.selection };
    if (shape.type === 'atoms' && !shape.indices.length) throw new Error('Select the atoms to keep.');
    let cl = carveCluster(m, shape, { centre, minNeighbours: c.minNb });
    cl.sources = [...(m.sources || [])];
    notes.unshift(...(cl.notes || []));
    if (c.shape === 'flake' && m.pbc?.[2] === false) { /* the layer keeps its thickness */ }
    let pmode = c.passivate;
    if (pmode === 'auto') { pmode = isAllMetal(cl) ? 'none' : 'H'; if (pmode === 'none') notes.push('Metal cluster: no H added (choose a passivation to add it anyway).'); }
    if (pmode !== 'none') { const r = passivate(cl, { mode: pmode, removeCrowded: c.crowded }); cl = { ...r.model, reference: cl.reference }; notes.push(...r.notes); }
    if (c.vacuum > 0) cl = { ...boxAround(cl, c.vacuum), reference: cl.reference };
    cl.title = `${this._baseName()}_${formula(cl.atoms)}`;
    this._set(cl, { fit: true, result: true });
    showMessage(`Cluster ${formula(cl.atoms)} (${cl.atoms.length} atoms). ${notes.join(' ')}`, 'info');
  }

  // ═══ heterostructure ══════════════════════════════════════════════════════
  async _heteroSearch(btn) {
    const A = this.model, B = this.het.B, h = this.het;
    btn.disabled = true; btn.textContent = 'Searching…';
    await new Promise(r => setTimeout(r, 30));
    try {
      let fold = 360;
      try { await loadMoyo(); const oa = rotationOrderAboutC(analyzeCrystal(A, 0.01)), ob = rotationOrderAboutC(analyzeCrystal(B, 0.01)); fold = 360 / lcm(oa, ob); } catch { fold = 360; }
      h.matches = findMatches(surfaceLattice(A), surfaceLattice(B), { maxStrain: h.maxStrain / 100, maxAtoms: h.maxAtoms, maxArea: h.maxArea, atomsA: A.atoms.length, atomsB: B.atoms.length, fold });
      h.idx = 0;
    } finally { this._panel(); }
    this.container.querySelectorAll('[data-match]').forEach(tr => tr.addEventListener('click', () => { h.idx = Number(tr.dataset.match); this._panel(); }));
  }

  destroy() {
    this._bindAC?.abort();   // remove the listeners on the shared page area
    this._chromeAC?.abort();
    window.removeEventListener('theme-changed', this._theme);
    document.removeEventListener('keydown', this._keys);
    this._unbindKeys?.();
    this._persistSoon();
    clearTimeout(this._persistT);
    if (!this.popout && this.appState) this.appState.builderWorkspace = this._workspaceState(true);
    if (this._unload) { window.removeEventListener('beforeunload', this._unload); this._unload(); }
    if (this._pagehide) { this._pagehide(); window.removeEventListener('pagehide', this._pagehide); }
    this._channelClosed = true;
    this.channel?.close();
    this._floatRO?.disconnect();
    (this._paneViewers || []).forEach(v => v.dispose());
  }
}

