// ────────────────────────────────────────────────────────────────────────────
// Figure Maker — a page-sized canvas (like PowerPoint or Photoshop) for whole figures: draw lines, arrows,
// shapes and LaTeX text, arrange them with snapping, guides, rulers, layers and groups.
// Model: lib/figureModel.js · drawing: lib/figureDraw.js
// ────────────────────────────────────────────────────────────────────────────

import {
  PAGE_PRESETS, OBJECT_TYPES, DASH_STYLES, ARROW_HEADS, PX_PER_CM, CM_PER_PT, newDoc, newObject, isPath, isGroup, walk,
  topLevel, bounds, unionBox, localBox, corners, hitTest, objectsInBox, moveObject, scaleObject, resizeBox, rotateObject, flipObject,
  movePoint, snapMove, snapPoint, alignObjects, distributeObjects, reorder, moveToIndex, groupObjects, ungroupObject, reId, duplicate,
  removeObjects, FigHistory, serialiseDoc, parseDoc, pathPoints, isPanel, PANEL_LAYOUTS, LETTER_STYLES, LETTER_DEFAULTS, applyLayout,
  layoutBoxes, mergePanels, splitPanel, contentsOf, panelLetters, panelOrder, isImage, addAsset, newImage, fitImage, fullBox, cropTo, panCrop, calibrate,
  parseLength, niceBarLength, syncLinked, pinnedTo, followPins, pruneAssets, LENGTH_UNITS, IMAGE_MASKS, ZOOM_SHAPES, croppedPx,
  placeAtSize, swapAsset,
} from '../lib/figureModel.js';
import { readPicture, PICTURE_ACCEPT, loadImage, clipboardPictures, pictureKind, pictureFromSvg, pictureFromDataUrl } from '../lib/figureImages.js';
import { storeFigure, loadFigure } from '../lib/figureStore.js';
import { copyDpi, fileMark, pictureMark, sameMark, selectionDoc, trimCanvas, writePicture } from '../lib/figureClipboard.js';
import { JOURNALS, checkFigure, pagePixels, MAX_PIXELS, templateOf, journalPages } from '../lib/figureExport.js';
import { VectorContext } from '../lib/vectorCanvas.js';
import { withPngDpi } from '../lib/pngExport.js';
import { encodeTiff } from '../lib/imageEncode.js';
import { SHAPE_CATS, EXAMPLES, shapeById, findShapes, newScience, drawScience, shapeAnchors } from '../lib/figureShapes.js';

const FAVS = 'pk-figmaker-fav-v1', MINE = 'pk-figmaker-myshapes-v1', TEMPLATES = 'pk-figmaker-templates-v1';
const readJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || '') ?? d; } catch { return d; } };
const writeJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
import { drawDoc, textMeasurer, FIG_FONTS } from '../lib/figureDraw.js';
import { enableTexInputs } from '../lib/texInput.js';
import { showMessage } from '../lib/notify.js';
import '../styles/figureMaker.css';
import { figureMakerTool } from '../lib/assistant/tools/figureMaker.js';
import { elementKeyObjects, parseElementList } from '../lib/figureElementKey.js';
import { fmExtras, freeBoxFor } from './figureMaker/fmExtras.js';

const STORE = 'pk-figmaker-doc-v1';
const RULER = 20;                           // ruler band (px)
const HANDLE = 4.5;                         // half size of a resize handle (px)
const SEL = '#2f81f7', GUIDE = '#00a8c6', SNAP = '#d6336c';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ico = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const clone = v => JSON.parse(JSON.stringify(v));
const fmt = v => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '');

/** The drawing tools: key, label, shortcut, icon. */
const TOOLS = [
  ['select', 'Select and move', 'V', '<path d="M6 3.5l12 8.2-5.4 1.2 3.3 6.3-2.4 1.2-3.3-6.3L6 17.5z"/>'],
  ['hand', 'Pan (or hold Space)', 'H', '<path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10.5v-6a1.5 1.5 0 0 1 3 0v6M14 10.5v-4a1.5 1.5 0 0 1 3 0v7.5c0 4-2.5 6.5-6 6.5-2.6 0-4.1-1.3-5.5-3.4L4 14a1.4 1.4 0 0 1 2.3-1.6L8 14.5"/>'],
  ['line', 'Line', 'L', '<path d="M5 19L19 5"/>'],
  ['arrow', 'Arrow', 'A', '<path d="M5 19L18 6M10 6h8v8"/>'],
  ['polyline', 'Polyline — click points, double-click or Enter to finish', 'P', '<path d="M4 18l5-9 5 6 6-10"/>'],
  ['curve', 'Smooth curve — click points, double-click or Enter to finish', 'C', '<path d="M4 17c3-9 6-9 8-4s5 5 8-5"/>'],
  ['rect', 'Rectangle (Shift: square)', 'R', '<rect x="4.5" y="6.5" width="15" height="11"/>'],
  ['roundrect', 'Rounded box', 'U', '<rect x="4.5" y="6.5" width="15" height="11" rx="3"/>'],
  ['ellipse', 'Ellipse (Shift: circle)', 'E', '<ellipse cx="12" cy="12" rx="8" ry="5.8"/>'],
  ['polygon', 'Polygon or star', 'G', '<path d="M12 4l7.6 5.5-2.9 9H7.3l-2.9-9z"/>'],
  ['text', 'Text (LaTeX: $\\Delta G$, x_{1}^{2}, \\ce{H2O})', 'T', '<path d="M5 6.5V5h14v1.5M12 5v14M9 19h6"/>'],
  ['panel', 'Panel — a frame that gets a letter (a), (b)…; its contents move with it', 'F', '<rect x="3.5" y="4.5" width="17" height="15" rx="1" stroke-dasharray="3 2"/><path d="M6.5 7.5h3M6.5 7.5v4" stroke-width="2.2"/>'],
];
const TYPE_MARK = { line: '╱', arrow: '→', polyline: '⋀', curve: '∿', rect: '▭', roundrect: '▢', ellipse: '◯', polygon: '⬠', text: 'T', group: 'G', panel: '▦', image: '▣', scalebar: '┅', zoombox: '⊡', sci: '✦', table: '▤', struct: '⚛' };
const TOOL_KEYS = Object.fromEntries(TOOLS.map(([k, , key]) => [key.toLowerCase(), k]));
const BOX_TOOLS = new Set(['rect', 'roundrect', 'ellipse', 'polygon', 'panel']);
const HANDLES = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };
let CLIPBOARD = null;   // copied objects, kept while the app is open
let CLIP_PICTURE = null;   // the picture of them on the computer's clipboard: a promise of its mark, or of null when it could not be put there
let CLIP_WRITING = 0;   // pictures of objects on their way to the clipboard

export class FigureMakerPage {
  /** ✦ Assistant: what may be changed here, and applying the checked changes. */
  assistantSpec() { return figureMakerTool.spec(this); }
  assistantApply(changes) { return figureMakerTool.apply(this, changes); }
  constructor(container, appState, navigate) {
    this.container = container; this.appState = appState; this.navigate = navigate;
    this.doc = this._restore() || newDoc('double');
    this.history = new FigHistory();
    this.tool = 'select'; this.sel = []; this.tab = 'props';
    this.view = null; this.drag = null; this.hover = null; this.drawing = null; this.editing = null;
    this.space = false; this.snapLines = []; this.cursor = null; this.rulers = true;
    this.imgs = new Map(); this.cropping = null; this.measuring = null;
    if (this.doc) pruneAssets(this.doc);
    this._storeLoading = true;
  }
  /** The decoded picture of an asset, or null while it loads (a redraw follows). */
  _imgSrc(id) {
    const a = this.doc.assets?.[id]; if (!a?.data) return null;
    let e = this.imgs.get(id);
    if (!e || e.data !== a.data) { e = { data: a.data, img: null }; this.imgs.set(id, e); loadImage(a.data).then(im => { e.img = im; this.redraw(); }).catch(() => { e.failed = true; this.redraw(); }); }
    return e.img;
  }

  // ── layout ──────────────────────────────────────────────────────────────
  render() {
    enableTexInputs('.fm-layout');
    const tb = (act, title, path, extra = '') => `<button type="button" class="fm-tb fm-icon" data-act="${act}" title="${title}" aria-label="${title}" ${extra}>${ico(path)}</button>`;
    this.container.innerHTML = `<div class="fm-layout">
      <div class="fm-main">
        <div class="fm-bar" role="toolbar" aria-label="Figure Maker">
          <button type="button" class="fm-tb" data-act="new" title="Start a new, empty figure">${ico('<path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5v4h4M12 11v6M9 14h6"/>')}<span>New</span></button>
          <button type="button" class="fm-tb" data-act="open" title="Open a saved figure (.pkfig) (Ctrl/⌘+O)">${ico('<path d="M3.5 7.5V18.5h17V9.5h-9l-2-2z"/>')}<span>Open</span></button>
          <button type="button" class="fm-tb" data-act="save" title="Save the figure with its pictures as one .pkfig file (Ctrl/⌘+S)">${ico('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>')}<span>Save</span></button>
          <input type="file" data-openfile accept=".pkfig,.json,application/json" hidden>
          <i class="fm-sep"></i>
          ${tb('undo', 'Undo (Ctrl/⌘+Z)', '<path d="M9 14L4 9l5-5"/><path d="M4.5 9H14a5.5 5.5 0 0 1 0 11h-3"/>', 'disabled')}
          ${tb('redo', 'Redo (Ctrl/⌘+Shift+Z)', '<path d="M15 14l5-5-5-5"/><path d="M19.5 9H10a5.5 5.5 0 0 0 0 11h3"/>', 'disabled')}
          <i class="fm-sep"></i>
          ${tb('zoom-out', 'Zoom out (−)', '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M8 10.5h5"/>')}
          <button type="button" class="fm-tb fm-zoom" data-act="zoom-100" title="Actual size (1)"><span data-zoom>100%</span></button>
          ${tb('zoom-in', 'Zoom in (+)', '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M8 10.5h5M10.5 8v5"/>')}
          ${tb('fit', 'Fit the page (0)', '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}
 <label class="fm-tb" title="Add pictures: PNG, JPG, GIF, WebP, BMP, SVG, TIFF or PDF (first page). Several at once fill empty panels in order. You can also drop files on the page or paste a picture.">${ico('<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-5 4 4 3-3 4 4"/>')}<span>Picture</span><input type="file" data-picture multiple accept="${PICTURE_ACCEPT}" hidden></label>
          <i class="fm-sep"></i>
 <button type="button" class="fm-tb" data-act="layout" title="Panel layouts (1 × 2, 2 × 2, 3 × 1, big + 2…) and the letters a, b, c">${ico('<rect x="3.5" y="4.5" width="17" height="15" rx="1"/><path d="M12 4.5v15M3.5 12h8.5"/>')}<span>Layout</span></button>
          <button type="button" class="fm-tb" data-act="diagrams" title="Diagrams from your numbers: band alignment, crystal field, MO, catalytic cycle, periodic-table heatmap, Brillouin zone; tables and live structures">${ico('<path d="M4 19h16M6 16V9M10 16V5M14 16v-5M18 16V8"/>')}<span>Diagrams</span></button>
          <button type="button" class="fm-tb" data-act="style" aria-pressed="false" title="One font for the figure and its graphs, graph text sizes, colour-vision preview">${ico('<path d="M5 19L11 5h2l6 14M8 13h8"/>')}<span>Style</span></button>
          <button type="button" class="fm-tb" data-act="set" title="Figure set: Figures 1…n and S1…Sn, exported together">${ico('<rect x="7" y="3.5" width="13" height="15" rx="1"/><path d="M4 7v13.5h12"/>')}<span>Set</span></button>
          <i class="fm-sep"></i>
          <button type="button" class="fm-tb" data-act="grid" aria-pressed="${this.doc.grid.show}" title="Show the grid (Ctrl/⌘+')">${ico('<path d="M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16"/>')}<span>Grid</span></button>
          <button type="button" class="fm-tb" data-act="rulers" aria-pressed="true" title="Show rulers (Ctrl/⌘+R). Drag from a ruler to add a guide">${ico('<path d="M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4"/>')}<span>Rulers</span></button>
          <button type="button" class="fm-tb fm-export" data-act="export" title="Export PDF, SVG, PNG or TIFF, with journal checks (Ctrl/⌘+E)">${ico('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>')}<span>Export</span></button>
        </div>
        <div class="fm-work">
          <div class="fm-tools" role="toolbar" aria-orientation="vertical" aria-label="Drawing tools">
            ${TOOLS.map(([k, label, key, p]) => `<button type="button" class="fm-tool${k === this.tool ? ' on' : ''}" data-tool="${k}" title="${esc(label)} (${key})" aria-label="${esc(label)}">${ico(p)}</button>`).join('')}
          </div>
          <div class="fm-stage" tabindex="0" aria-label="Figure canvas">
            <canvas class="fm-canvas"></canvas>
            <textarea class="fm-tedit" hidden spellcheck="false" aria-label="Edit text"></textarea>
          </div>
        </div>
        <div class="fm-status"><span data-pos>—</span><span class="fm-hint" data-hint></span><span data-info></span></div>
      </div>
      <aside class="fm-panel" aria-label="Figure settings">
        <div class="fm-tabs" role="tablist"><button type="button" role="tab" data-tab="props">Properties</button><button type="button" role="tab" data-tab="shapes">Shapes</button><button type="button" role="tab" data-tab="layers">Layers</button></div>
        <div class="fm-body" data-body></div>
      </aside>
    </div>`;
    this.stage = this.container.querySelector('.fm-stage');
    this.canvas = this.container.querySelector('.fm-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.measure = textMeasurer(document.createElement('canvas').getContext('2d'), this.doc);
    this.tedit = this.container.querySelector('.fm-tedit');
    this._bind();
    this._resize();
    this.fit();
    this._panel(); this._hint();
    // the full figure (with pictures) lives in IndexedDB; the quick copy in localStorage has no picture data
    loadFigure().then(t => {
      this._storeLoading = false;
      if (!t) this._save();
      if (t) { try { const d = parseDoc(t); if ((d.savedAt || 0) >= (this.doc.savedAt || 0) && !this.history.canUndo) { pruneAssets(d); this.doc = d; this._changed(); } } catch { /* keep the quick copy */ } }
      this.redraw();
      this.takeInbox();
    });
  }

  destroy() {
    this._modal?.close();
    this._commitText();
    this._save(true);
    document.removeEventListener('keydown', this._onKey, true);
    document.removeEventListener('keyup', this._onKeyUp, true);
    document.removeEventListener('paste', this._onPaste);
    window.removeEventListener('resize', this._onResize);
    this._ro?.disconnect();
    cancelAnimationFrame(this._raf);
  }

  // ── events ──────────────────────────────────────────────────────────────
  _bind() {
    const C = this.container;
    C.querySelector('.fm-bar').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) this._act(b.dataset.act); });
    C.querySelector('.fm-tools').addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) this.setTool(b.dataset.tool); });
    C.querySelector('.fm-tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { this.tab = b.dataset.tab; this._panel(); } });
    C.querySelector('[data-openfile]').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) this.openProject(f); });
    C.querySelector('[data-picture]').addEventListener('change', e => { const files = [...e.target.files]; e.target.value = ''; this.importFiles(files); });
    this.stage.addEventListener('dragover', e => { const types = [...(e.dataTransfer?.types || [])]; if (types.includes('text/x-fm-shape')) { e.preventDefault(); return; } if ([...(e.dataTransfer?.items || [])].some(i => i.kind === 'file')) { e.preventDefault(); this.stage.classList.add('fm-drop'); } });
    this.stage.addEventListener('dragleave', () => this.stage.classList.remove('fm-drop'));
    this.stage.addEventListener('drop', e => { e.preventDefault(); this.stage.classList.remove('fm-drop'); const kind = e.dataTransfer?.getData('text/x-fm-shape'); if (kind) { this.addShape(kind, this.toCm(...this._xy(e))); return; } const files = [...(e.dataTransfer?.files || [])]; if (files.length) this.importFiles(files, this.toCm(...this._xy(e))); });
    this._onPaste = e => {
      if (!this.container.isConnected) return;
      const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA)$/.test(t.tagName))) return;
      this._pasteSeen = true;
      const pics = clipboardPictures(e);
      if (pics.length) { e.preventDefault(); this._pastePictures(pics); }
      else if (CLIPBOARD) { e.preventDefault(); this.paste(); }
    };
    document.addEventListener('paste', this._onPaste);
    const body = C.querySelector('[data-body]');
    body.addEventListener('input', e => this._field(e.target, false));
    body.addEventListener('change', e => { if (e.target.matches('[data-replace]')) { const f = e.target.files[0]; e.target.value = ''; this.replacePicture(f); return; } this._field(e.target, true); });
    body.addEventListener('click', e => this._panelClick(e));
    this._bindLayers(body);
    body.addEventListener('dragstart', e => { const t = e.target.closest?.('[data-drag-shape]'); if (!t) return; e.dataTransfer.setData('text/x-fm-shape', t.dataset.dragShape); e.dataTransfer.effectAllowed = 'copy'; });
    const cv = this.canvas;
    cv.addEventListener('pointerdown', e => this._down(e));
    cv.addEventListener('pointermove', e => this._move(e));
    cv.addEventListener('pointerup', e => this._up(e));
    cv.addEventListener('pointercancel', e => this._up(e));
    cv.addEventListener('dblclick', e => this._dbl(e));
    cv.addEventListener('pointerleave', () => { this.cursor = null; this._status(); });
    cv.addEventListener('wheel', e => this._wheel(e), { passive: false });
    cv.addEventListener('contextmenu', e => e.preventDefault());
    this.tedit.addEventListener('blur', () => this._commitText());
    this.tedit.addEventListener('input', () => { if (this.editing) { this.editing.o.text = this.tedit.value; this._placeEditor(); this.redraw(); } });
    this.tedit.addEventListener('keydown', e => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); this._commitText(); this.stage.focus(); }
    });
    this._onKey = e => this._key(e); this._onKeyUp = e => { if (e.code === 'Space') { this.space = false; this._cursor(); } };
    document.addEventListener('keydown', this._onKey, true);
    document.addEventListener('keyup', this._onKeyUp, true);
    this._onResize = () => this._resize();
    window.addEventListener('resize', this._onResize);
    if (typeof ResizeObserver !== 'undefined') { this._ro = new ResizeObserver(() => this._resize()); this._ro.observe(this.stage); }
  }

  _act(act) {
    const d = this.doc;
    if (act === 'new') this.newDialog();
    else if (act === 'open') this.container.querySelector('[data-openfile]').click();
    else if (act === 'save') this.saveProject();
    else if (act === 'export') this.exportDialog();
    else if (act === 'undo') this.undo();
    else if (act === 'redo') this.redo();
    else if (act === 'zoom-in') this.zoomBy(1.25);
    else if (act === 'zoom-out') this.zoomBy(0.8);
    else if (act === 'zoom-100') this.zoomTo(PX_PER_CM);
    else if (act === 'fit') this.fit();
    else if (act === 'grid') { d.grid.show = !d.grid.show; this._changed(false); }
    else if (act === 'layout') { this._finishDrawing(); this.tab = 'props'; this.select([]); requestAnimationFrame(() => { const sec = this.container.querySelector('[data-sec="panels"]'); if (sec) { sec.scrollIntoView({ block: 'start', behavior: 'smooth' }); sec.classList.add('fm-flash'); setTimeout(() => sec.classList.remove('fm-flash'), 1200); } }); }
    else if (act === 'rulers') { this.rulers = !this.rulers; if (this._autoFit) this.fit(); else this.redraw(); }
    else this._extraAct(act);
    this._bar();
  }

  setTool(t) {
    if (!TOOLS.some(x => x[0] === t)) return;
    this._finishDrawing(); this._commitText();
    this.tool = t;
    this.container.querySelectorAll('.fm-tool').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    this._cursor(); this._hint(); this.redraw();
  }

  // ── keyboard ────────────────────────────────────────────────────────────
  _key(e) {
    if (!this.container.isConnected || this._modalOpen) return;
    const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (typing) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (e.code === 'Space') { if (!this.space) { this.space = true; this._cursor(); } e.preventDefault(); return; }
    const handled = () => { e.preventDefault(); e.stopPropagation(); };
    if (mod && k === 'z') { handled(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (mod && k === 'y') { handled(); this.redo(); return; }
    if (mod && k === 'a') { handled(); this.select(this.doc.objects.filter(o => !o.locked && !o.hidden).map(o => o.id)); return; }
    if (mod && k === 'c') { if (this.sel.length) { handled(); this.copy(); } return; }
    if (mod && k === 'x') { if (this.sel.length) { handled(); this.copy(); this.deleteSel(); } return; }
    if (mod && k === 'v') {   // the paste event decides (a picture on the clipboard, else copied objects); browsers that send no paste event here get the objects
      this._pasteSeen = false;
      setTimeout(() => { if (!this._pasteSeen && CLIPBOARD && this.container.isConnected && !this._modalOpen) this.paste(); }, 150);
      return;
    }
    if (mod && k === 'd') { handled(); this.duplicateSel(); return; }
    if (mod && k === 'g') { handled(); if (e.shiftKey) this.ungroupSel(); else this.groupSel(); return; }
    if (mod && k === "'") { handled(); this._act('grid'); return; }
    if (mod && k === 'r') { handled(); this._act('rulers'); return; }
    if (mod && k === 's') { handled(); this.saveProject(); return; }
    if (mod && k === 'o') { handled(); this._act('open'); return; }
    if (mod && k === 'e') { handled(); this.exportDialog(); return; }
    if (mod) return;
    if ((k === 'escape' || k === 'enter') && (this.cropping || this.measuring)) { handled(); this.cropping = null; this.measuring = null; this._hint(); this._changed(); return; }
    if (k === 'escape') { if (this.drawing) this._finishDrawing(); else if (this.sel.length) this.select([]); else this.setTool('select'); handled(); return; }
    if (k === 'enter' && this.drawing) { handled(); this._finishDrawing(); return; }
    if (k === 'enter' && this.sel.length === 1) { const o = this._one(); if (o?.type === 'text') { handled(); this._editText(o); } return; }
    if ((k === 'delete' || k === 'backspace') && this.sel.length) { handled(); this.deleteSel(); return; }
    if (k.startsWith('arrow') && this.sel.length) {
      handled(); const step = e.shiftKey ? 0.5 : this.doc.grid.snap ? this.doc.grid.step : 0.05;
      const [dx, dy] = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[k];
      this._edit('nudge'); this._withContents(topLevel(this.doc, this.sel).filter(o => !o.locked)).forEach(o => moveObject(o, dx, dy)); this._changed(); return;
    }
    if (k === ']' || k === '[') { handled(); this.order(k === ']' ? (e.shiftKey ? 'front' : 'forward') : (e.shiftKey ? 'back' : 'backward')); return; }
    if (k === '+' || k === '=') { handled(); this.zoomBy(1.25); return; }
    if (k === '-') { handled(); this.zoomBy(0.8); return; }
    if (k === '0') { handled(); this.fit(); return; }
    if (k === '1') { handled(); this.zoomTo(PX_PER_CM); return; }
    if (TOOL_KEYS[k] && !e.altKey) { handled(); this.setTool(TOOL_KEYS[k]); }
  }

  // ── view ────────────────────────────────────────────────────────────────
  _resize() {
    if (!this.stage) return;
    const r = this.stage.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const W = Math.max(50, Math.floor(r.width)), H = Math.max(50, Math.floor(r.height));
    if (this.W === W && this.H === H && this.dpr === dpr) return;
    const first = !this.W;
    this.W = W; this.H = H; this.dpr = dpr;
    this.canvas.width = W * dpr; this.canvas.height = H * dpr; this.canvas.style.width = `${W}px`; this.canvas.style.height = `${H}px`;
    if (first || !this.view || this._autoFit) this.fit(); else this.redraw();
  }
  get _off() { return this.rulers ? RULER : 0; }
  fit() {
    if (!this.W) return;
    const pad = 28, o = this._off, { w, h } = this.doc.page;
    const k = Math.max(2, Math.min((this.W - o - 2 * pad) / w, (this.H - o - 2 * pad) / h));
    this.view = { k, x: o + (this.W - o - w * k) / 2, y: o + (this.H - o - h * k) / 2 };
    this._autoFit = true;   // keep fitting while the window changes, until the user zooms or pans
    this.redraw(); this._bar();
  }
  zoomTo(k, cx = this.W / 2, cy = this.H / 2) {
    const v = this.view; if (!v) return;
    const nk = Math.max(PX_PER_CM * 0.1, Math.min(PX_PER_CM * 16, k));
    const [px, py] = [(cx - v.x) / v.k, (cy - v.y) / v.k];
    this.view = { k: nk, x: cx - px * nk, y: cy - py * nk }; this._autoFit = false;
    this.redraw(); this._bar(); this._placeEditor();
  }
  zoomBy(f, cx, cy) { this.zoomTo(this.view.k * f, cx, cy); }
  _wheel(e) {
    e.preventDefault();
    const [x, y] = this._xy(e);
    if (e.ctrlKey || e.metaKey) this.zoomBy(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), x, y);
    else { const f = e.deltaMode ? 30 : 1, dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY; this.view.x -= dx * f; this.view.y -= dy * f; this._autoFit = false; this.redraw(); this._placeEditor(); }
  }
  /** Screen px (canvas CSS) of an event. */
  _xy(e) { const r = this.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  toCm(x, y) { const v = this.view; return [(x - v.x) / v.k, (y - v.y) / v.k]; }
  toPx(x, y) { const v = this.view; return [v.x + x * v.k, v.y + y * v.k]; }

  // ── selection & commands ────────────────────────────────────────────────
  select(ids) { this.sel = [...new Set(ids)].filter(id => this.doc.objects.some(o => o.id === id)); this._panel(); this.redraw(); this._status(); }
  /** Objects to move: the selection plus, for selected panels, what lies on them (unless turned off). */
  _withContents(objs) {
    let out = [...objs];
    if (this.doc.letters?.contents !== false && objs.some(isPanel)) out.push(...objs.filter(isPanel).flatMap(p => contentsOf(this.doc, p, this.measure)));
    out.filter(isImage).forEach(im => out.push(...pinnedTo(this.doc, im.id)));          // labels, scale bars, zoom boxes on a picture
    return [...new Set(out)].filter(o => !o.locked);
  }
  /** Snap points of every building block and the ends of plain lines, except the given ids. */
  _anchorPts(exclude = []) {
    const out = [];
    for (const o of walk(this.doc.objects)) {
      if (exclude.includes(o.id) || o.hidden) continue;
      if (o.type === 'sci') shapeAnchors(o).forEach(p => out.push(p));
      else if (isPath(o) && o.points?.length) { out.push(o.points[0], o.points[o.points.length - 1]); }
    }
    return out;
  }
  /** Nearest snap point to (x, y) within tol, or null. */
  _nearAnchor(x, y, tol, exclude) { let best = null, bd = tol; for (const [ax, ay] of this._anchorPts(exclude)) { const d = Math.hypot(ax - x, ay - y); if (d <= bd) { bd = d; best = [ax, ay]; } } return best; }
  _one() { return this.sel.length === 1 ? this.doc.objects.find(o => o.id === this.sel[0]) : null; }
  _selObjs() { return topLevel(this.doc, this.sel); }
  /** Copy the selection: the objects for this app, and a picture of them for other programs. */
  copy() {
    CLIPBOARD = clone(this._selObjs()); if (!CLIPBOARD.length) return null;
    const n = `${CLIPBOARD.length} object${CLIPBOARD.length === 1 ? '' : 's'} copied`, doc = selectionDoc(this.doc, CLIPBOARD, this.measure);
    return this._toClipboard(async () => {
      const cv = doc && trimCanvas(await this._raster(doc, copyDpi(doc.page.w, doc.page.h), true)); if (!cv) throw new Error('There is nothing visible to copy.'); return cv;
    }).then(() => this._toast(`${n}. Paste them here, or as a picture in PowerPoint or Word.`), () => this._toast(`${n}. Paste them here. For other programs use Export: the browser did not allow a picture on the clipboard.`));
  }
  /** The whole page as a picture on the clipboard. */
  async copyPage({ dpi = 300, transparent = false } = {}) {
    this._commitText();
    const at = copyDpi(this.doc.page.w, this.doc.page.h, dpi, 32e6);
    await this._toClipboard(() => this._raster(this.doc, at, transparent), true); return at;
  }
  _toClipboard(make, page = false) {
    let mark = null;
    const done = writePicture(async () => { const cv = await make(); mark = pictureMark(cv, cv.width, cv.height); return cv; });
    if (!page) { CLIP_WRITING++; const end = () => { CLIP_WRITING--; }; done.then(end, end); }
    CLIP_PICTURE = page ? done.then(() => ({ page: true }), () => null) : done.then(() => mark, () => null);
    return done;
  }
  /** A picture on the clipboard: our own stands for the copied objects, any other is newer and is placed on the page. */
  async _pastePictures(pics) {
    if (CLIPBOARD && CLIP_WRITING) { this.paste(); return; }   // copied a moment ago: the picture on the clipboard is still the one before
    if (CLIPBOARD) { const mark = await CLIP_PICTURE; if (!mark || (!mark.page && pics.length === 1 && sameMark(mark, await fileMark(pics[0])))) { this.paste(); return; } }
    this.importFiles(pics.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `pasted-${i + 1}.png`, { type: f.type }))));
  }
  paste() {
    if (!CLIPBOARD?.length) return;
    this._record();
    const copies = CLIPBOARD.map(o => moveObject(reId(o), 0.3, 0.3)); CLIPBOARD = clone(copies);
    this.doc.objects.push(...copies); this.sel = copies.map(o => o.id); this._changed();
  }
  duplicateSel() { if (!this.sel.length) return; this._record(); this.sel = duplicate(this.doc, this.sel); this._changed(); }
  deleteSel() {
    if (!this.sel.length) return; this._record();
    const ids = new Set(this.sel);
    this.doc.objects.forEach(o => {   // a zoom box and its enlarged copy go together; a deleted picture takes its zoom boxes
      if (o.type === 'zoombox' && (ids.has(o.id) || ids.has(o.image) || ids.has(o.inset))) { ids.add(o.id); if (o.inset) ids.add(o.inset); }
    });
    removeObjects(this.doc, [...ids]); this.sel = this.sel.filter(id => this.doc.objects.some(o => o.id === id)); this._changed();
  }
  groupSel() { if (this.sel.length < 2) return; this._record(); const g = groupObjects(this.doc, this.sel); this.sel = g ? [g.id] : []; this._changed(); }
  ungroupSel() { const gs = this._selObjs().filter(isGroup); if (!gs.length) return; this._record(); this.sel = gs.flatMap(g => ungroupObject(this.doc, g.id)); this._changed(); }
  order(op) { if (!this.sel.length) return; this._record(); reorder(this.doc, this.sel, op); this._changed(); }
  align(mode) { if (!this.sel.length) return; this._record(); alignObjects(this.doc, this.sel, mode, this.alignTo || 'selection', this.measure); this._changed(); }
  distribute(axis) { if (this.sel.length < 3) return; this._record(); distributeObjects(this.doc, this.sel, axis, this.measure); this._changed(); }
  flip(axis) { const objs = this._selObjs().filter(o => !o.locked); if (!objs.length) return; this._record(); const b = unionBox(objs.map(o => bounds(o, this.measure))); objs.forEach(o => flipObject(o, axis, axis === 'x' ? b.x + b.w / 2 : b.y + b.h / 2, this.measure)); this._changed(); }
  rotateSel(deg) { const objs = this._selObjs().filter(o => !o.locked); if (!objs.length) return; this._record(); const b = unionBox(objs.map(o => bounds(o, this.measure))); objs.forEach(o => rotateObject(o, deg, b.x + b.w / 2, b.y + b.h / 2)); this._changed(); }
  /** Put a panel layout on the page (replacing the old panels unless "keep" is ticked). */
  applyLayout(key) {
    this._record();
    try {
      const ids = applyLayout(this.doc, key, { rows: this.layRows || 2, cols: this.layCols || 2, gap: this.layGap ?? 0.3, margin: this.layMargin ?? 0, replace: !this.layKeep });
      this.sel = []; this._changed(); this._toast(`${ids.length} panel${ids.length === 1 ? '' : 's'} on the page — drag their edges to adjust, or draw inside them`);
    } catch (err) { this.history.undo(this.doc); showMessage(err.message); }
  }
  // ── files, export, templates (F6) ────────────────────────────────────────
  /** A dialog over the page; returns { el, close }. */
  _dialog(title, body, foot = '', cls = '') {
    this._modal?.close(); this._commitText(); this._finishDrawing?.();
    const wrap = document.createElement('div'); wrap.className = 'fm-modal';
    wrap.innerHTML = `<div class="fm-dialog ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><b>${esc(title)}</b><button type="button" class="fm-x" data-close aria-label="Close">×</button></header><div class="fm-dbody">${body}</div>${foot ? `<footer>${foot}</footer>` : ''}</div>`;
    document.body.appendChild(wrap);
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); this._modalOpen = false; this._modal = null; this.stage?.focus?.(); };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
    this._modalOpen = true; this._modal = { el: wrap, close };
    setTimeout(() => wrap.querySelector('[data-focus]')?.focus());
    return this._modal;
  }
  _fileName(ext) { return `${String(this.doc.name || 'figure').trim().replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_') || 'figure'}.${ext}`; }
  _download(blob, name) { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); }

  /** The whole figure (pictures included) as one .pkfig file. */
  saveProject() {
    this._commitText();
    const d = JSON.parse(JSON.stringify(this.doc)); pruneAssets(d);
    const text = serialiseDoc(d), name = this._fileName('pkfig');
    this._download(new Blob([text], { type: 'application/json' }), name);
    this._toast(`Saved “${name}” (${(text.length / 1048576).toFixed(text.length > 1048576 ? 1 : 2)} MB, pictures included). Open it again with Open or by dropping it on the page.`);
  }
  async openProject(file) {
    try {
      const d = parseDoc(await file.text());
      if (this.doc.objects.length && !confirm(`Open “${file.name}”? The current figure is replaced (Undo brings it back).`)) return;
      this._record();
      d.assets = { ...this.doc.assets, ...d.assets };     // so Undo can still show the old pictures
      if (!d.name || d.name === 'Figure') d.name = file.name.replace(/\.(pkfig|json)$/i, '');
      this.doc = d; this.sel = []; this.measure = textMeasurer(document.createElement('canvas').getContext('2d'), this.doc);
      this.fit(); this._changed(); this._toast(`Opened “${file.name}”.`);
    } catch (err) { showMessage(err.message || `Could not open “${file.name}”.`); }
  }

  // New: page sizes, journal widths and saved templates
  newDialog() {
    const T = readJSON(TEMPLATES, []);
    const btn = (key, label, sub = '') => `<button type="button" class="fm-newb" data-new="${esc(key)}"><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`;
    const pages = Object.entries(PAGE_PRESETS).filter(([k]) => k !== 'custom').map(([k, p]) => btn(`page:${k}`, p.label, `${p.w} × ${p.h} cm`)).join('');
    const journals = journalPages().map(j => btn(`journal:${j.id}`, j.label, `${j.w} × ${j.h} cm · checks set to this journal`)).join('');
    const mine = T.length ? T.map((t, i) => `<div class="fm-tplrow">${btn(`tpl:${i}`, t.name, `${t.w} × ${t.h} cm · ${t.panels} panel${t.panels === 1 ? '' : 's'}`)}<button type="button" class="fm-ib" data-deltpl="${i}" title="Delete this template" aria-label="Delete template ${esc(t.name)}">×</button></div>`).join('') : '<p class="fm-note">None yet. “Save current as template” keeps the page, panels, letters, text and drawings (not the pictures).</p>';
    const m = this._dialog('New figure', `
      <p class="fm-note">The current figure is replaced (Undo brings it back). Save it first with Save if you want a file.</p>
      <h4>Blank page</h4><div class="fm-newgrid">${pages}</div>
      <h4>Journal width</h4><div class="fm-newgrid">${journals}</div>
      <h4>My templates</h4><div class="fm-newgrid">${mine}</div>`,
    '<button type="button" class="btn btn-ghost" data-savetpl>Save current as template…</button><span></span><button type="button" class="btn btn-ghost" data-close data-focus>Cancel</button>', 'fm-newdlg');
    m.el.addEventListener('click', e => {
      const del = e.target.closest('[data-deltpl]');
      if (del) { const L = readJSON(TEMPLATES, []), t = L[+del.dataset.deltpl]; if (t && confirm(`Delete the template “${t.name}”?`)) { L.splice(+del.dataset.deltpl, 1); writeJSON(TEMPLATES, L); this.newDialog(); } return; }
      if (e.target.closest('[data-savetpl]')) { this.saveTemplate(); return; }
      const b = e.target.closest('[data-new]'); if (!b) return;
      const [kind, a, c] = b.dataset.new.split(':');
      let d;
      try {
        if (kind === 'page') d = newDoc(a);
        else if (kind === 'journal') { const j = journalPages().find(x => x.id === `${a}:${c}`); d = newDoc('custom'); Object.assign(d.page, { preset: 'custom', w: j.w, h: j.h }); d.export = { ...(d.export || {}), journal: a }; }
        else { const t = readJSON(TEMPLATES, [])[+a]; d = parseDoc(t.doc); d.name = 'Figure'; }
      } catch (err) { showMessage(err.message); return; }
      m.close();
      this._record(); d.assets = { ...this.doc.assets };       // Undo can still show the old pictures
      this.doc = d; this.sel = []; this.fit(); this._changed();
    });
  }
  saveTemplate() {
    const name = window.prompt('Template name (it keeps the page, panels, letters, text and drawings — not the pictures):', `${this.doc.page.w} cm, ${panelOrder(this.doc).length || 'no'} panels`);
    if (!name?.trim()) return;
    const L = readJSON(TEMPLATES, []).filter(t => t.name !== name.trim());
    L.unshift({ name: name.trim(), w: this.doc.page.w, h: this.doc.page.h, panels: panelOrder(this.doc).length, doc: serialiseDoc(templateOf(this.doc)), savedAt: Date.now() });
    if (!writeJSON(TEMPLATES, L.slice(0, 40))) { showMessage('Could not save the template (browser storage is full).'); return; }
    this._toast(`Template “${name.trim()}” saved. Find it under New › My templates.`);
    if (this._modal?.el.querySelector('.fm-newdlg')) this.newDialog();
  }

  // Export: format, resolution, background, and the journal checks
  get exportOpt() { this.doc.export ||= {}; return Object.assign(this.doc.export, { format: 'pdf', dpi: 600, transparent: false, journal: 'none', ...this.doc.export }); }
  exportDialog() {
    const o = this.exportOpt, J = JOURNALS;
    const m = this._dialog('Export figure', `
      <div class="fm-exp">
        <div class="fm-exp-prev"><div class="fm-exp-canvas" data-bg><canvas data-prev></canvas></div><p class="fm-note" data-size></p></div>
        <div class="fm-exp-opts">
          <label class="fm-f"><span>Check for</span><select data-x="journal" data-focus>${Object.entries(J).map(([k, j]) => `<option value="${k}" ${k === o.journal ? 'selected' : ''}>${esc(j.label)}</option>`).join('')}</select></label>
          <p class="fm-note" data-jnote></p>
          <div class="fm-checks" data-checks role="list" aria-label="Checks"></div>
          <div class="fm-f"><span>Format</span><div class="fm-seg" role="radiogroup" aria-label="Format">${[['pdf', 'PDF'], ['svg', 'SVG'], ['png', 'PNG'], ['tiff', 'TIFF']].map(([v, l]) => `<label><input type="radio" name="fm-exfmt" value="${v}" ${o.format === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
          <label class="fm-f" data-raster><span>Resolution</span><select data-x="dpi">${[300, 600, 1200].map(v => `<option value="${v}" ${+o.dpi === v ? 'selected' : ''}>${v} dpi</option>`).join('')}</select></label>
          <label class="fm-check"><input type="checkbox" data-x="transparent" ${o.transparent ? 'checked' : ''}> Transparent background</label>
          <label class="fm-f"><span>File name</span><input type="text" data-x="name" value="${esc(this.doc.name || 'Figure')}"></label>
          <p class="fm-note" data-info></p>
          ${this._exportExtrasHtml()}
        </div>
      </div>`, '<button type="button" class="btn btn-ghost" data-copypage title="The whole page on the clipboard, with the resolution and background above">Copy page as picture</button><span></span><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-go>Export</button>', 'fm-expdlg');
    const q = sel => m.el.querySelector(sel);
    const refresh = () => {
      const j = J[o.journal] || J.none, vec = o.format === 'pdf' || o.format === 'svg', px = pagePixels(this.doc, +o.dpi);
      q('[data-jnote]').innerHTML = `${esc(j.note)}${j.source ? ` <a href="${esc(j.source)}" target="_blank" rel="noopener">Journal guide ↗</a> — confirm before submitting.` : ''}`;
      const C = checkFigure(this.doc, o.journal, this.measure), icon = { ok: '✓', warn: '!', error: '✕', info: 'i' };
      q('[data-checks]').innerHTML = C.map((c, i) => `<div class="fm-chk ${c.level}" role="listitem"><span class="fm-chk-i" aria-label="${c.level}">${icon[c.level]}</span><span class="fm-chk-t">${esc(c.text)}</span>${c.ids?.length ? `<button type="button" class="btn btn-ghost" data-showc="${i}">Show</button>` : ''}${c.fix ? `<button type="button" class="btn btn-ghost" data-fixc="${i}">${esc(c.fix.label)}</button>` : ''}</div>`).join('');
      this._checks = C;
      q('[data-raster]').hidden = vec;
      const svgs = [...walk(this.doc.objects)].some(x => isImage(x) && this.doc.assets[x.asset]?.mime === 'image/svg+xml');
      q('[data-info]').textContent = vec
        ? `${this.doc.page.w} × ${this.doc.page.h} cm, vector: text stays text and lines stay sharp.${o.format === 'pdf' ? ' PDF uses the standard Helvetica/Times fonts.' : ' SVG keeps your font names.'}${svgs ? ' Graphs sent from other tools stay vector.' : ''} Photos are embedded at their own resolution.`
        : `${this.doc.page.w} × ${this.doc.page.h} cm = ${px.w} × ${px.h} px at ${o.dpi} dpi${px.w * px.h > MAX_PIXELS ? ' — too large for the browser: choose a lower resolution.' : '.'}${o.format === 'tiff' ? ' TIFF with LZW compression.' : ''}`;
      q('[data-go]').disabled = !vec && px.w * px.h > MAX_PIXELS;
      q('[data-bg]').classList.toggle('fm-checker', Boolean(o.transparent));
      this._paintPreview(q('[data-prev]'), o.transparent);
      q('[data-size]').textContent = `${this.doc.page.w} × ${this.doc.page.h} cm · ${o.format.toUpperCase()}`;
    };
    m.el.addEventListener('change', e => {
      const k = e.target.dataset.x;
      if (e.target.name === 'fm-exfmt') o.format = e.target.value;
      else if (k === 'transparent') o.transparent = e.target.checked;
      else if (k === 'dpi') o.dpi = +e.target.value;
      else if (k === 'journal') o.journal = e.target.value;
      else if (k === 'name') { this.doc.name = e.target.value.trim() || 'Figure'; }
      this._save(); refresh();
    });
    m.el.addEventListener('click', async e => {
      const ex = e.target.closest('[data-extra]');
      if (ex) { ex.disabled = true; try { await this._exportExtra(ex.dataset.extra, o); } catch (err) { showMessage(err.message || String(err)); } ex.disabled = false; return; }
      const cp = e.target.closest('[data-copypage]');
      if (cp) { cp.disabled = true; try { const at = await this.copyPage(o); m.close(); this._toast(`Page copied as a picture (${at} dpi). Paste it in PowerPoint or Word.`); } catch (err) { showMessage(err.message || 'The page could not be copied: use Export instead.'); } cp.disabled = false; return; }
      const sh = e.target.closest('[data-showc]'), fx = e.target.closest('[data-fixc]');
      if (sh) { const ids = this._checks[+sh.dataset.showc].ids; m.close(); this.select(this._topIds(ids)); this._toast('Selected. Press Ctrl/⌘+E to open Export again.'); return; }
      if (fx) { const f = this._checks[+fx.dataset.fixc].fix; if (f.kind === 'width') { this._record(); this.doc.page.w = f.value; this.doc.page.preset = 'custom'; this.fit(); this._changed(); this._toast(`Page width set to ${f.value} cm. Move or resize the contents to fit the new width.`); } refresh(); return; }
      if (e.target.closest('[data-go]')) {
        const go = e.target.closest('[data-go]'); go.disabled = true; go.textContent = 'Exporting…';
        try { const { blob, ext } = await this.exportBlob(o); const name = this._fileName(ext); this._download(blob, name); m.close(); this._toast(`Exported “${name}”.`); }
        catch (err) { showMessage(err.message || 'Export failed.'); go.disabled = false; go.textContent = 'Export'; }
      }
    });
    refresh();
  }
  /** Top-level objects holding these ids (what can be selected). */
  _topIds(ids) { const want = new Set(ids); return this.doc.objects.filter(o => [...walk([o])].some(x => want.has(x.id))).map(o => o.id); }
  _paintPreview(cv, transparent) {
    const d = this.doc, box = 330, k = Math.min(box / d.page.w, 300 / d.page.h), dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(d.page.w * k * dpr); cv.height = Math.round(d.page.h * k * dpr); cv.style.width = `${Math.round(d.page.w * k)}px`; cv.style.height = `${Math.round(d.page.h * k)}px`;
    const ctx = cv.getContext('2d'); if (!ctx) return; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawDoc(ctx, transparent ? { ...d, page: { ...d.page, transparent: true } } : d, { k, measure: this.measure, clip: true, images: id => this._imgSrc(id) });
  }
  /** A document with its pictures loaded, ready to draw. */
  async _readyDoc(d0, transparent) {
    const imgs = new Map(), measure = d0 === this.doc ? this.measure : textMeasurer(document.createElement('canvas').getContext('2d'), d0);
    for (const o of walk(d0.objects)) if (isImage(o) && !imgs.has(o.asset) && d0.assets?.[o.asset]) imgs.set(o.asset, await loadImage(d0.assets[o.asset].data));
    return { d: { ...d0, page: { ...d0.page, transparent: Boolean(transparent) } }, images: id => imgs.get(id) || null, measure };
  }
  /** A page drawn on a canvas at a resolution. */
  async _raster(doc, dpi, transparent) {
    const { d, images, measure } = await this._readyDoc(doc, transparent), px = pagePixels(d, dpi);
    if (px.w * px.h > MAX_PIXELS) throw new Error('That size and resolution exceed 64 megapixels: choose a lower resolution.');
    const cv = document.createElement('canvas'); cv.width = px.w; cv.height = px.h;
    const ctx = cv.getContext('2d'); if (!ctx) throw new Error('The browser could not make a picture this large.');
    drawDoc(ctx, d, { k: px.w / d.page.w, measure, clip: true, images }); return cv;
  }
  /** The figure as a file: { blob, ext }. opts: { format pdf | svg | png | tiff, dpi, transparent }. */
  async exportBlob({ format = 'pdf', dpi = 600, transparent = false, doc = null } = {}) {
    this._commitText();
    const { d, images, measure } = await this._readyDoc(doc || this.doc, transparent);
    if (format === 'svg' || format === 'pdf') {
      const k = 72 / 2.54, W = d.page.w * k, H = d.page.h * k, vc = new VectorContext(W, H);
      drawDoc(vc, d, { k, measure, clip: true, images });
      if (format === 'svg') return { blob: new Blob([vc.toSVG({ widthPt: W, heightPt: H, title: d.name || 'Figure' })], { type: 'image/svg+xml' }), ext: 'svg' };
      const pdf = await vc.toPDF({ widthPt: W, heightPt: H, title: d.name || 'Figure' });
      return { blob: pdf instanceof Blob ? pdf : new Blob([pdf], { type: 'application/pdf' }), ext: 'pdf' };
    }
    const cv = await this._raster(doc || this.doc, dpi, transparent);
    if (format === 'tiff') { const img = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height), out = encodeTiff(img.data, cv.width, cv.height, { dpi, alpha: Boolean(transparent) }); return { blob: out instanceof Blob ? out : new Blob([out], { type: 'image/tiff' }), ext: 'tif' }; }
    const blob = await new Promise(r => cv.toBlob(r, 'image/png')); if (!blob) throw new Error('The browser could not make the PNG.');
    const withDpi = await withPngDpi(blob, dpi);
    return { blob: withDpi instanceof Blob ? withDpi : new Blob([withDpi], { type: 'image/png' }), ext: 'png' };
  }

  // ── pictures ─────────────────────────────────────────────────────────────
  /** Read picture files and place them: on the panel under the drop point, the selected panel, or (several) the
   * empty panels in reading order; otherwise centred on the page. */
  async importFiles(files, at = null) {
    const proj = files.find(f => /\.pkfig$/i.test(f.name || '')); if (proj) { this.openProject(proj); return; }
    const pics = files.filter(f => pictureKind(f)); const skipped = files.length - pics.length;
    if (!pics.length) { showMessage(skipped ? 'These files are not pictures (PNG, JPG, GIF, WebP, BMP, SVG, TIFF or PDF).' : 'No file.'); return; }
    this._toast(`Reading ${pics.length} picture${pics.length === 1 ? '' : 's'}…`);
    const assets = [];
    for (const f of pics) { try { assets.push(await readPicture(f)); } catch (err) { showMessage(err.message || `Could not read “${f.name}”.`); } }
    if (!assets.length) return;
    this._record();
    const added = this._placePictures(assets.map(a => ({ asset: a })), at);
    const pages = assets.filter(a => a.pages > 1).map(a => a.name), shrunk = assets.filter(a => a.shrunkFrom);
    this._toast(`${added.length} picture${added.length === 1 ? '' : 's'} added${added.some(o => this._panelUnder(o)) ? ' to the panels' : ''}. Double-click a picture to crop it.${pages.length ? ' Only the first page of a PDF is used.' : ''}${shrunk.length ? ` ${shrunk.map(a => `“${a.name}” (${a.shrunkFrom[0]} × ${a.shrunkFrom[1]} px) was scaled to ${a.w} × ${a.h} px`).join('; ')}, still about ${Math.round(Math.min(...shrunk.map(a => a.w)) / (17.8 / 2.54))} dpi across a full page width.` : ''}${skipped ? ` ${skipped} file${skipped === 1 ? ' was' : 's were'} not a picture.` : ''}`);
  }
  /**
   * Put new pictures on the page: on the panel under the drop point, the selected panel, or the empty panels in
   * reading order; otherwise centred on the page. entries: [{ asset, link? }]; an asset with sizeCm (a graph) keeps
   * its true size when it fits, so its text keeps its point size. Returns the new picture objects (selected).
   */
  _placePictures(entries, at = null) {
    const d = this.doc, panels = panelOrder(d), empty = panels.filter(p => !contentsOf(d, p, this.measure).some(isImage));
    const atPanel = at ? [...panels].reverse().find(p => at[0] >= p.x && at[0] <= p.x + p.w && at[1] >= p.y && at[1] <= p.y + p.h) : null;
    const selPanel = this._selObjs().find(isPanel);
    const targets = atPanel ? [atPanel, ...empty.filter(p => p !== atPanel)] : selPanel ? [selPanel, ...empty.filter(p => p !== selPanel)] : empty;
    // graphs with no panel to go to share the page in a grid (one graph: the whole page), so they never overlap
    const rest = Math.max(0, entries.length - targets.length), cols = rest > 1 ? 2 : 1, rows = Math.ceil(rest / cols) || 1, g = 0.3;
    const cell = j => { const w = (d.page.w - g * (cols + 1)) / cols, h = (d.page.h - g * (rows + 1)) / rows; return { x: g + (j % cols) * (w + g), y: g + Math.floor(j / cols) * (h + g), w, h }; };
    this._shrunk = [];
    const taken = [];   // spots given to the pictures placed in this call
    const added = entries.map(({ asset: a, link }, i) => {
      const id = addAsset(d, a), p = targets[i];
      const pad = p ? Math.min(0.1, p.w * 0.02) : 0;
      const want = !p ? (a.sizeCm ? { w: a.sizeCm.w, h: a.sizeCm.h } : a.w > 0 && a.h > 0 ? { w: d.page.w * 0.45, h: d.page.w * 0.45 * a.h / a.w } : null) : null;
      const free = want && !at ? freeBoxFor(d, want.w, want.h, taken, this.measure) : null;
      if (free) taken.push(free);
      const box = p ? { x: p.x + pad, y: p.y + pad, w: p.w - 2 * pad, h: p.h - 2 * pad }
        : free || a.sizeCm ? free || cell(i - targets.length)
          : (() => { const w = d.page.w * 0.6, h = d.page.h * 0.6, c = at || [d.page.w / 2, d.page.h / 2]; return { x: c[0] - w / 2 + i * 0.4, y: c[1] - h / 2 + i * 0.4, w, h }; })();
      const o = newImage(d, id, box, 'fit');
      if (a.sizeCm) { const k = placeAtSize(o, box, a.sizeCm); o.trueW = +a.sizeCm.w.toFixed(3); if (k < 0.995) this._shrunk.push([o.name, k]); }
      if (link) o.link = { ...link };
      return o;
    });
    const firstDrawing = d.objects.findIndex(o => !isPanel(o) && !isImage(o));   // pictures go above panels, under drawings
    d.objects.splice(firstDrawing < 0 ? d.objects.length : firstDrawing, 0, ...added);
    this.sel = added.map(o => o.id); this.setToolAfter(); this._changed();
    return added;
  }
  /** Graphs and pictures sent from other tools ("Send to Figure Maker"). A graph sent before (same source) is updated
   * in place: same position and width, new content. */
  async takeInbox() {
    const all = this.appState?.figureInbox; if (!all?.length) return;
    this.appState.figureInbox = [];
    const structs = all.filter(it => it.structure && !it.svg && !it.png), inbox = all.filter(it => !structs.includes(it));
    if (structs.length) this._takeStructures(structs);
    const got = [];
    for (const it of inbox) {
      try { const asset = it.svg ? await pictureFromSvg(it.name, it.svg) : await pictureFromDataUrl(it.name, it.png); if (it.sizeCm?.w > 0 && it.sizeCm?.h > 0) asset.sizeCm = { ...it.sizeCm }; got.push({ it, asset }); }
      catch (err) { showMessage(`“${it.name}” could not be added: ${err.message || err}`); }
    }
    if (!got.length) return;
    this._record();
    const d = this.doc, fresh = [], updated = [];
    for (const g of got) {
      const key = g.it.source?.key, old = key ? [...walk(d.objects)].find(o => isImage(o) && o.link?.key === key) : null;
      if (old) {
        const before = bounds(old, this.measure); swapAsset(d, old, addAsset(d, g.asset)); followPins(d, old.id, before, bounds(old, this.measure), this.measure);
        if (old.name === old.link.name) old.name = g.it.name;
        if (g.asset.sizeCm) old.trueW = +g.asset.sizeCm.w.toFixed(3);   // follow the tool's name unless renamed here
        Object.assign(old.link, { ...(g.it.source || {}), name: g.it.name, sent: g.it.at || Date.now(), data: g.it.data || [] }); updated.push(old);
      }
      else fresh.push({ asset: g.asset, link: g.it.source ? { ...g.it.source, name: g.it.name, sent: g.it.at || Date.now(), data: g.it.data || [] } : null });
    }
    const added = fresh.length ? this._placePictures(fresh) : [];
    if (!added.length) { this.sel = updated.map(o => o.id); this._changed(); }
    const parts = [];
    if (added.length) parts.push(`${added.length === 1 ? `“${added[0].name}”` : `${added.length} items`} added from ${added.length === 1 ? `the ${added[0].link?.label || 'other tool'}` : 'other tools'}`);
    if (updated.length) parts.push(`${updated.length} updated in place (${updated.map(o => `“${o.name}”`).join(', ')}; Ctrl+Z undoes)`);
    const shrunk = added.length ? (this._shrunk || []).map(([n, k]) => `“${n}” to ${Math.round(k * 100)} %`) : [];
    this._toast(`${parts.join('; ')}.${shrunk.length ? ` Scaled down to fit the space: ${shrunk.join(', ')}.` : added.some(o => this.doc.assets[o.asset]?.sizeCm || o.link) ? ' Placed at true size, so text keeps its point size.' : ''}`);
  }
  /** Replace the selected picture's file, keeping its place, size and settings. */
  async replacePicture(file) {
    const o = this._one(); if (!isImage(o) || !file) return;
    try { const a = await readPicture(file); this._record(); o.asset = addAsset(this.doc, a); o.name = a.name.replace(/\.[^.]+$/, ''); o.crop = { x: 0, y: 0, w: 1, h: 1 }; fitImage(this.doc, o, { x: o.x, y: o.y, w: o.w, h: o.h }, 'fit'); this._changed(); }
    catch (err) { showMessage(err.message); }
  }
  /** The panel a picture sits on (its centre), if any. */
  _panelUnder(o) { const b = bounds(o, this.measure), cx = b.x + b.w / 2, cy = b.y + b.h / 2; return [...this.doc.objects].reverse().find(p => isPanel(p) && cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h) || null; }
  /** The picture under an object's centre (for pinning labels). */
  _imageUnder(o) { const b = bounds(o, this.measure), cx = b.x + b.w / 2, cy = b.y + b.h / 2; return [...this.doc.objects].reverse().find(p => isImage(p) && p.id !== o.id && !p.zoomOf && cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h) || null; }
  fitToPanel(mode) {
    const o = this._one(), p = o && this._panelUnder(o); if (!isImage(o) || !p) return;
    this._record(); const before = bounds(o, this.measure);
    if (mode === 'fill') o.crop = { x: 0, y: 0, w: 1, h: 1 };
    fitImage(this.doc, o, { x: p.x, y: p.y, w: p.w, h: p.h }, mode);
    followPins(this.doc, o.id, before, bounds(o, this.measure), this.measure); this._changed();
  }
  startCrop(o) {
    if (o.zoomOf) { this._toast('This is an enlarged copy: move or resize its zoom box on the picture instead.'); return; }
    if (o.rot) { showMessage('Set the rotation to 0 to crop by dragging (turn it again afterwards).', 'info'); return; }
    this.cropping = o.id; this.measuring = null; this.sel = [o.id]; this._hint(); this._changed();
  }
  startMeasure() { const o = this._one(); if (!isImage(o)) return; this.measuring = o.id; this.cropping = null; this._hint(); this._cursor('crosshair'); this.redraw(); }
  _finishMeasure(D) {
    const o = this.doc.objects.find(q => q.id === this.measuring); this.measuring = null; this._hint();
    const lenCm = Math.hypot(D.x1 - D.x0, D.y1 - D.y0); if (!o || lenCm * this.view.k < 5) { this.redraw(); return; }
    const lengthPx = lenCm / (o.w / croppedPx(this.doc, o).w);
    const ans = window.prompt(`The line is ${Math.round(lengthPx)} pixels of the picture. How long is it really? (e.g. 50 nm, 2 µm, 5 Å)`, o.calib ? `${+(lengthPx * o.calib.size).toPrecision(4)} ${o.calib.unit}` : '');
    const L = parseLength(ans);
    if (!L) { if (ans) showMessage('Write a number and a unit, e.g. 50 nm.'); this.redraw(); return; }
    this._record(); calibrate(o, lengthPx, L.value, L.unit); this._changed();
    this._toast(`Calibrated: one pixel = ${+o.calib.size.toPrecision(4)} ${o.calib.unit}. Add a scale bar from the picture's settings.`);
  }
  addScaleBar() {
    const o = this._one(); if (!isImage(o)) return;
    if (!o.calib) { showMessage('First set the pixel size or measure a known distance on the picture.', 'info'); return; }
    this._record();
    const { length, unit } = niceBarLength(this.doc, o), sb = newObject('scalebar', { image: o.id, length, unit, x: o.x, y: o.y });
    syncLinked({ ...this.doc, objects: [o, sb] });
    sb.x = +(o.x + o.w - sb.w - 0.25).toFixed(3); sb.y = +(o.y + o.h - sb.h - 0.2).toFixed(3);
    sb.color = this._lightAt(o, sb) ? '#000000' : '#ffffff';   // readable on the part of the picture under it
    this.doc.objects.push(sb); this.sel = [sb.id]; this._changed();
  }
  /** Is the picture light under a box (cm)? Samples the decoded picture; true when unknown. */
  _lightAt(o, box) {
    const src = this._imgSrc(o.asset); if (!src) return true;
    try {
      const nw = src.naturalWidth || src.width, nh = src.naturalHeight || src.height, c = o.crop;
      const fx = (box.x - o.x) / o.w, fy = (box.y - o.y) / o.h, fw = box.w / o.w, fh = box.h / o.h;
      const sx = (c.x + Math.max(0, fx) * c.w) * nw, sy = (c.y + Math.max(0, fy) * c.h) * nh, sw = Math.max(1, fw * c.w * nw), sh = Math.max(1, fh * c.h * nh);
      const cv = document.createElement('canvas'); cv.width = 24; cv.height = 8; const g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(src, sx, sy, sw, sh, 0, 0, 24, 8);
      const p = g.getImageData(0, 0, 24, 8).data; let sum = 0;
      for (let i = 0; i < p.length; i += 4) sum += 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
      return sum / (p.length / 4) > 140;
    } catch { return true; }
  }
  addZoomInset() {
    const o = this._one(); if (!isImage(o) || o.zoomOf) return;
    this._record();
    const z = newObject('zoombox', { image: o.id, x: o.x + o.w * 0.35, y: o.y + o.h * 0.35, w: o.w * 0.25, h: o.h * 0.25 });
    const room = this.doc.page.w - (o.x + o.w), w = Math.min(o.w * 0.6, Math.max(2, room - 0.4));
    const pos = room > 2.4 ? { x: o.x + o.w + 0.3, y: o.y } : { x: o.x + o.w - w, y: o.y + o.h + 0.3 };
    const inset = newObject('image', { asset: o.asset, name: `${o.name} (zoom)`, ...pos, w, h: w, zoomOf: z.id });
    z.inset = inset.id;
    this.doc.objects.push(inset, z);   // on top, so other pictures never hide the enlarged copy
    syncLinked(this.doc, this.measure); this.sel = [z.id]; this._changed();
    this._toast('Move or resize the red box on the picture; the enlarged copy follows. Drag the copy anywhere.');
  }

  undo() { const d = this.history.undo(this.doc); if (!d) return; this.doc = d; this._afterHistory(); }
  redo() { const d = this.history.redo(this.doc); if (!d) return; this.doc = d; this._afterHistory(); }
  _afterHistory() { this.editing = null; this.tedit.hidden = true; this.sel = this.sel.filter(id => this.doc.objects.some(o => o.id === id)); this._lastEdit = null; this._changed(); }
  _record() { this.history.record(this.doc); this._lastEdit = null; }
  /** One undo step for a run of edits with the same key (typing in a field, nudging) within a second. */
  _edit(key) { const now = Date.now(); if (!this._lastEdit || this._lastEdit.key !== key || now - this._lastEdit.at > 1000) this.history.record(this.doc); this._lastEdit = { key, at: now }; }
  _changed(panel = true) { if (panel) this._panel(); this.redraw(); this._bar(); this._status(); this._save(); }

  // ── pointer ─────────────────────────────────────────────────────────────
  _down(e) {
    if (e.button === 2) return;
    this.stage.focus({ preventScroll: true });
    if (this.editing) this._commitText();
    const [x, y] = this._xy(e), [cx, cy] = this.toCm(x, y);
    this.canvas.setPointerCapture(e.pointerId);
    if (e.button === 1 || this.space || this.tool === 'hand') { this.drag = { mode: 'pan', sx: x, sy: y, vx: this.view.x, vy: this.view.y }; this._cursor('grabbing'); return; }
    // rulers: drag out a guide
    if (this.rulers && (x < RULER || y < RULER) && !(x < RULER && y < RULER)) { this.drag = { mode: 'guide', axis: y < RULER ? 'y' : 'x', guide: null }; return; }
    if (this.measuring) { this.drag = { mode: 'measure', x0: cx, y0: cy, x1: cx, y1: cy }; return; }
    if (this.cropping) {
      const o = this.doc.objects.find(q => q.id === this.cropping), h = this._handleAt(x, y);
      if (o && h?.kind === 'crop') { this._record(); this.drag = { mode: 'crop', h: h.h, o, box: { x: o.x, y: o.y, w: o.w, h: o.h } }; return; }
      if (o && cx >= o.x && cx <= o.x + o.w && cy >= o.y && cy <= o.y + o.h) { this._record(); this.drag = { mode: 'croppan', o, x0: cx, y0: cy, crop: { ...o.crop } }; return; }
      this.cropping = null; this._hint(); this._changed();
    }
    if (this.tool === 'select') {
      const h = this._handleAt(x, y);
      if (h) return this._startHandle(h, x, y, cx, cy, e);
      const g = this._guideAt(x, y);
      if (g) { this._record(); this.drag = { mode: 'guide', axis: g.axis, guide: g }; return; }
      const o = hitTest(this.doc, cx, cy, 5 / this.view.k, this.measure);
      if (o) {
        const dup = (e.ctrlKey || e.metaKey) && e.shiftKey;   // Ctrl/⌘+Shift+drag: drag out a copy
        if (dup) { if (!this.sel.includes(o.id)) this.select([o.id]); this._record(); this.sel = duplicate(this.doc, this.sel, 0); this._changed(); }
        else if (e.shiftKey) { this.select(this.sel.includes(o.id) ? this.sel.filter(i => i !== o.id) : [...this.sel, o.id]); if (!this.sel.includes(o.id)) return; }
        else if (!this.sel.includes(o.id)) this.select([o.id]);
        const objs = this._selObjs().filter(q => !q.locked), moving = this._withContents(objs);
        this.drag = { mode: 'move', x0: cx, y0: cy, orig: moving.map(q => [q, clone(q)]), box: unionBox(objs.map(q => bounds(q, this.measure))), moved: false, dup, exclude: moving.map(q => q.id) };
        return;
      }
      this.drag = { mode: 'marquee', x0: cx, y0: cy, x1: cx, y1: cy, add: e.shiftKey ? [...this.sel] : [] };
      if (!e.shiftKey) this.select([]);
      return;
    }
    const [sx, sy] = e.altKey ? [cx, cy] : snapPoint(this.doc, cx, cy, 6 / this.view.k);
    if (this.tool === 'text') { e.preventDefault(); this._record(); const o = newObject('text', { x: sx, y: sy, text: '', size: 9 }); this.doc.objects.push(o); this.select([o.id]); this._editText(o, true); this.setToolAfter(); return; }
    if (this.tool === 'polyline' || this.tool === 'curve') {
      if (!this.drawing) { this._record(); const o = newObject(this.tool, { points: [[sx, sy], [sx, sy]] }); this.doc.objects.push(o); this.drawing = o; this.select([o.id]); }
      else this.drawing.points.push([sx, sy]);
      this.redraw(); return;
    }
    if (this.tool === 'line' || this.tool === 'arrow') { this._record(); const o = newObject(this.tool, { points: [[sx, sy], [sx, sy]] }); this.doc.objects.push(o); this.drag = { mode: 'draw-line', o, x0: sx, y0: sy }; this.select([o.id]); return; }
    if (BOX_TOOLS.has(this.tool)) { this._record(); const o = newObject(this.tool, { x: sx, y: sy, w: 0.02, h: 0.02 }); this.doc.objects.push(o); this.drag = { mode: 'draw-box', o, x0: sx, y0: sy, moved: false }; this.select([o.id]); }
  }
  setToolAfter() { this.tool = 'select'; this.container.querySelectorAll('.fm-tool').forEach(b => b.classList.toggle('on', b.dataset.tool === 'select')); this._hint(); }

  _move(e) {
    const [x, y] = this._xy(e), [cx, cy] = this.toCm(x, y), D = this.drag;
    this.cursor = [cx, cy];
    if (!D) {
      if (this.drawing) { const P = this.drawing.points; P[P.length - 1] = e.altKey ? [cx, cy] : snapPoint(this.doc, cx, cy, 6 / this.view.k); this.redraw(); }
      else this._hoverCursor(x, y, cx, cy);
      this._status(); return;
    }
    const tol = 6 / this.view.k, snapOn = !e.altKey;
    if (D.mode === 'pan') { this._autoFit = false; this.view.x = D.vx + x - D.sx; this.view.y = D.vy + y - D.sy; this._placeEditor(); }
    else if (D.mode === 'guide') {
      const pos = D.axis === 'x' ? cx : cy, onRuler = D.axis === 'x' ? x < this._off : y < this._off;
      if (!D.guide) { if (onRuler) return; this._record(); D.guide = { axis: D.axis, pos }; this.doc.guides.push(D.guide); }
      D.guide.pos = Math.round(pos * 100) / 100; D.remove = onRuler;
    } else if (D.mode === 'move') {
      let dx = cx - D.x0, dy = cy - D.y0;
      if (!D.moved && Math.hypot(dx, dy) * this.view.k < 3) return;
      if (!D.moved) { if (!D.dup) this._record(); D.moved = true; }
      if (e.shiftKey && !D.dup) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      this.snapLines = [];
      if (snapOn && D.box) { const s = snapMove(this.doc, D.box, dx, dy, { exclude: D.exclude || this.sel, tol, measure: this.measure }); if (!e.shiftKey || dx) dx = s.dx; if (!e.shiftKey || dy) dy = s.dy; this.snapLines = s.guides; }
      // building blocks: their snap points click onto other pieces' snap points
      this.snapDot = null;
      if (snapOn) {
        const pieces = D.orig.filter(([o]) => o.type === 'sci' && this.sel.includes(o.id)), others = this._anchorPts(D.exclude || this.sel);
        let best = null;
        pieces.forEach(([, c]) => shapeAnchors(c).forEach(([ax, ay]) => others.forEach(([bx, by]) => { const d = Math.hypot(bx - (ax + (cx - D.x0)), by - (ay + (cy - D.y0))); if (d <= tol * 1.2 && (!best || d < best.d)) best = { d, dx: bx - ax, dy: by - ay, at: [bx, by] }; })));
        if (best) { dx = best.dx; dy = best.dy; this.snapLines = []; this.snapDot = best.at; }
      }
      D.orig.forEach(([o, c]) => { Object.assign(o, clone(c)); moveObject(o, dx, dy); });
    } else if (D.mode === 'marquee') { D.x1 = cx; D.y1 = cy; }
    else if (D.mode === 'draw-line') {
      const near = snapOn ? this._nearAnchor(cx, cy, tol * 1.2, [D.o.id]) : null; this.snapDot = near;
      let [px, py] = near || (snapOn ? snapPoint(this.doc, cx, cy, tol) : [cx, cy]);
      if (e.shiftKey) { const a = Math.round(Math.atan2(py - D.y0, px - D.x0) / (Math.PI / 12)) * Math.PI / 12, r = Math.hypot(px - D.x0, py - D.y0); px = D.x0 + r * Math.cos(a); py = D.y0 + r * Math.sin(a); }
      D.o.points[1] = [Math.round(px * 1000) / 1000, Math.round(py * 1000) / 1000];
    } else if (D.mode === 'draw-box') {
      let [px, py] = snapOn ? snapPoint(this.doc, cx, cy, tol) : [cx, cy];
      let w = px - D.x0, h = py - D.y0;
      if (e.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s; }
      const x0 = e.altKey ? D.x0 - w : D.x0, y0 = e.altKey ? D.y0 - h : D.y0, W = e.altKey ? 2 * w : w, H = e.altKey ? 2 * h : h;
      const r = v => Math.round(v * 1000) / 1000; Object.assign(D.o, { x: r(Math.min(x0, x0 + W)), y: r(Math.min(y0, y0 + H)), w: r(Math.max(0.02, Math.abs(W))), h: r(Math.max(0.02, Math.abs(H))) });
      D.moved = D.moved || Math.hypot(w, h) * this.view.k > 4;
    } else if (D.mode === 'resize') this._dragResize(D, cx, cy, e);
    else if (D.mode === 'measure') { D.x1 = cx; D.y1 = cy; if (e.shiftKey) { if (Math.abs(cx - D.x0) > Math.abs(cy - D.y0)) D.y1 = D.y0; else D.x1 = D.x0; } }
    else if (D.mode === 'crop') {
      const b = D.box; let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
      if (D.h.includes('w')) x0 = cx; if (D.h.includes('e')) x1 = cx; if (D.h.includes('n')) y0 = cy; if (D.h.includes('s')) y1 = cy;
      cropTo(D.o, { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });
    } else if (D.mode === 'croppan') { D.o.crop = { ...D.crop }; panCrop(D.o, cx - D.x0, cy - D.y0); }
    else if (D.mode === 'rotate') {
      let a = Math.atan2(cy - D.cy, cx - D.cx) * 180 / Math.PI - D.a0;
      // whole degrees, and the object's own angle lands on 15° steps (always with Shift, within 2° without)
      const base = D.orig.length === 1 ? Number(D.orig[0][1].rot) || 0 : 0;
      const step = Math.round((base + a) / 15) * 15 - base;
      a = e.shiftKey || Math.abs(a - step) < 2 ? step : Math.round(a);
      D.orig.forEach(([o, c]) => { Object.assign(o, clone(c)); rotateObject(o, a, D.cx, D.cy); });
      D.angle = a;
      // the panel's Rotation field follows the turn, so it never disagrees with the canvas
      const field = this.container.querySelector('[data-k="o.rot"]'), one = D.orig.length === 1 ? D.orig[0][0] : null;
      if (field && one && document.activeElement !== field) field.value = Math.round((one.rot || 0) * 10) / 10;
    } else if (D.mode === 'vertex') {
      const near = snapOn ? this._nearAnchor(cx, cy, tol * 1.2, [D.o.id]) : null; this.snapDot = near;
      const [px, py] = near || (snapOn ? snapPoint(this.doc, cx, cy, tol) : [cx, cy]);
      movePoint(D.o, D.index, px, py);
    }
    this.redraw(); this._status();
  }

  _up(e) {
    const D = this.drag; this.drag = null; this.snapLines = []; this.snapDot = null;
    try { this.canvas.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (!D) return;
    if (D.mode === 'pan') { this._cursor(); return; }
    if (D.mode === 'measure') { this._finishMeasure(D); return; }
    if (D.mode === 'guide') { if (D.guide && D.remove) this.doc.guides = this.doc.guides.filter(g => g !== D.guide); this._changed(false); return; }
    if (D.mode === 'marquee') {
      const box = { x: Math.min(D.x0, D.x1), y: Math.min(D.y0, D.y1), w: Math.abs(D.x1 - D.x0), h: Math.abs(D.y1 - D.y0) };
      this.select([...D.add, ...objectsInBox(this.doc, box, this.measure).map(o => o.id)]); return;
    }
    if (D.mode === 'draw-line') {
      const [p, q] = D.o.points;
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.05) D.o.points[1] = [p[0] + 3, p[1]];
      this.setToolAfter(); this._changed(); return;
    }
    if (D.mode === 'draw-box') {
      if (!D.moved) { const dw = D.o.type === 'panel' ? 6 : D.o.type === 'ellipse' || D.o.type === 'polygon' ? 2 : 3; Object.assign(D.o, { w: dw, h: D.o.type === 'panel' ? 4.5 : 2 }); }
      if (isPanel(D.o)) moveToIndex(this.doc, D.o.id, this.doc.objects.filter(o => isPanel(o) && o.id !== D.o.id).length);   // panels stay under the drawing
      this.setToolAfter(); this._changed(); return;
    }
    if (D.mode === 'move' && !D.moved) {
      if (D.dup) { this.undo(); return; }   // no drag: no copy left hidden on top of the original
      // a click on an already-selected object among several picks it alone
      if (!e.shiftKey && this.sel.length > 1) { const [cx, cy] = this.toCm(...this._xy(e)); const o = hitTest(this.doc, cx, cy, 5 / this.view.k, this.measure); if (o) this.select([o.id]); }
      return;
    }
    this._changed();
  }

  _dbl(e) {
    const [cx, cy] = this.toCm(...this._xy(e));
    if (this.drawing) {
      // the double-click added two points at the same place: drop the extra one
      const P = this.drawing.points; while (P.length > 2 && Math.hypot(P[P.length - 1][0] - P[P.length - 2][0], P[P.length - 1][1] - P[P.length - 2][1]) < 0.02) P.pop();
      this._finishDrawing(false); return;   // the last click is a real point, not the rubber band
    }
    if (this.tool !== 'select') return;
    const o = hitTest(this.doc, cx, cy, 5 / this.view.k, this.measure);
    if (o?.type === 'text') { this.select([o.id]); this._editText(o); return; }
    if (isImage(o)) { this.select([o.id]); this.startCrop(o); return; }
    if (o && (o.type === 'polyline' || o.type === 'curve')) {
      // add a point on the nearest segment
      const P = o.points; let best = -1, bd = Infinity;
      for (let i = 1; i < P.length; i++) { const [x1, y1] = P[i - 1], [x2, y2] = P[i], dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / ((dx * dx + dy * dy) || 1))), d = Math.hypot(cx - x1 - t * dx, cy - y1 - t * dy); if (d < bd) { bd = d; best = i; } }
      if (best > 0) { this._record(); P.splice(best, 0, [Math.round(cx * 1000) / 1000, Math.round(cy * 1000) / 1000]); this.select([o.id]); this._changed(); }
    }
  }

  _finishDrawing(dropRubber = true) {
    const o = this.drawing; if (!o) return;
    this.drawing = null;
    const P = o.points; if (dropRubber && P.length > 2) P.pop();   // the rubber-band point under the cursor
    if (P.length < 2 || (P.length === 2 && Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) < 0.05)) removeObjects(this.doc, [o.id]);
    this.setToolAfter(); this.select(this.doc.objects.some(q => q.id === o.id) ? [o.id] : []); this._changed();
  }

  // ── handles ─────────────────────────────────────────────────────────────
  /** The handles of the current selection in screen px: { kind: 'resize' | 'rotate' | 'vertex', ... }. */
  _handles() {
    if (this.cropping) {
      const o = this.doc.objects.find(q => q.id === this.cropping); if (!o) return [];
      const [x0, y0] = this.toPx(o.x, o.y), w = o.w * this.view.k, h = o.h * this.view.k;
      return Object.entries(HANDLES).map(([k, [u, v]]) => ({ kind: 'crop', h: k, x: x0 + w * u, y: y0 + h * v, rot: 0 }));
    }
    const objs = this._selObjs(); if (!objs.length || this.drawing || this.editing || this.measuring) return [];
    if (objs.length === 1 && objs[0].type === 'scalebar') return [];
    if (objs.some(o => o.locked)) return [];
    const one = objs.length === 1 ? objs[0] : null, out = [];
    if (one && isPath(one)) { one.points.forEach((p, i) => { const [x, y] = this.toPx(...p); out.push({ kind: 'vertex', index: i, x, y }); }); return out; }
    if (one && !isGroup(one) && one.type !== 'text') {
      const C = corners(one, this.measure).map(p => this.toPx(...p)), at = (u, v) => [C[0][0] + (C[1][0] - C[0][0]) * u + (C[3][0] - C[0][0]) * v, C[0][1] + (C[1][1] - C[0][1]) * u + (C[3][1] - C[0][1]) * v];
      Object.entries(HANDLES).forEach(([h, [u, v]]) => { const [x, y] = at(u, v); out.push({ kind: 'resize', h, x, y, rot: one.rot || 0 }); });
      if (isPanel(one)) return out;
      const a = (one.rot || 0) * Math.PI / 180, [tx, ty] = at(0.5, 0);
      out.push({ kind: 'rotate', x: tx + 22 * Math.sin(a), y: ty - 22 * Math.cos(a), from: [tx, ty] });
      return out;
    }
    const b = unionBox(objs.map(o => bounds(o, this.measure))); if (!b) return [];
    const [x0, y0] = this.toPx(b.x, b.y), w = b.w * this.view.k, h = b.h * this.view.k;
    const keys = one?.type === 'text' ? ['nw', 'ne', 'se', 'sw'] : Object.keys(HANDLES);
    keys.forEach(k => { const [u, v] = HANDLES[k]; out.push({ kind: 'resize', h: k, x: x0 + w * u, y: y0 + h * v, rot: 0, box: true }); });
    if (!objs.some(isPanel)) out.push({ kind: 'rotate', x: x0 + w / 2, y: y0 - 22, from: [x0 + w / 2, y0] });
    return out;
  }
  _handleAt(x, y) { return this._handles().find(h => Math.abs(h.x - x) <= HANDLE + 2 && Math.abs(h.y - y) <= HANDLE + 2) || null; }
  _guideAt(x, y) { return (this.doc.guides || []).find(g => { const [gx, gy] = this.toPx(g.pos, g.pos); return g.axis === 'x' ? Math.abs(gx - x) <= 3 : Math.abs(gy - y) <= 3; }) || null; }

  _startHandle(h, x, y, cx, cy, e) {
    const objs = this._selObjs(); this._record();
    if (h.kind === 'vertex') {
      const o = objs[0];
      if (e.altKey && o.points.length > 2) { o.points.splice(h.index, 1); this._changed(); return; }   // Alt+click removes a point
      this.drag = { mode: 'vertex', o, index: h.index }; return;
    }
    const b = unionBox(objs.map(o => bounds(o, this.measure)));
    if (h.kind === 'rotate') {
      const one = objs.length === 1 && !isGroup(objs[0]) && !isPath(objs[0]) ? objs[0] : null, c = one ? localBox(one, this.measure) : b;
      const pcx = c.x + c.w / 2, pcy = c.y + c.h / 2;
      this.drag = { mode: 'rotate', cx: pcx, cy: pcy, a0: Math.atan2(cy - pcy, cx - pcx) * 180 / Math.PI, orig: objs.map(o => [o, clone(o)]) }; return;
    }
    const pins = objs.filter(isImage).flatMap(im => pinnedTo(this.doc, im.id)).map(o => [o, clone(o)]);
    this.drag = { mode: 'resize', h: h.h, box: b, single: !h.box ? objs[0] : null, orig: objs.map(o => [o, clone(o)]), pins };
  }
  _dragResize(D, cx, cy, e) {
    const one = D.orig.length === 1 ? D.orig[0][0] : null;
    const keep = one?.type === 'text' || Boolean(one?.square) || (isImage(one) ? !e.shiftKey : e.shiftKey), centre = e.altKey;
    const pins = () => { D.pins.forEach(([o, c]) => Object.assign(o, clone(c))); D.orig.filter(([o]) => isImage(o)).forEach(([o, c]) => followPins(this.doc, o.id, bounds(c, this.measure), bounds(o, this.measure), this.measure)); };
    if (D.single) { const [o, c] = D.orig[0]; Object.assign(o, clone(c)); resizeBox(o, c, D.h, cx, cy, { keep, centre }); pins(); return; }
    const b = D.box; let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
    const [px, py] = e.altKey ? [cx, cy] : snapPoint(this.doc, cx, cy, 6 / this.view.k);
    if (D.h.includes('w')) x0 = Math.min(px, x1 - 0.05); if (D.h.includes('e')) x1 = Math.max(px, x0 + 0.05);
    if (D.h.includes('n')) y0 = Math.min(py, y1 - 0.05); if (D.h.includes('s')) y1 = Math.max(py, y0 + 0.05);
    if (keep && b.w && b.h) {
      const f = D.h.length === 2 ? Math.max((x1 - x0) / b.w, (y1 - y0) / b.h) : D.h === 'n' || D.h === 's' ? (y1 - y0) / b.h : (x1 - x0) / b.w;
      const w = b.w * f, h = b.h * f;
      if (D.h.includes('w')) x0 = x1 - w; else x1 = x0 + w;
      if (D.h.includes('n')) y0 = y1 - h; else y1 = y0 + h;
    }
    const to = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    D.orig.forEach(([o, c]) => { Object.assign(o, clone(c)); scaleObject(o, b, to, this.measure); });
    pins();
  }

  _hoverCursor(x, y, cx, cy) {
    if (this.space || this.tool === 'hand') return this._cursor('grab');
    if (this.rulers && (x < RULER || y < RULER)) return this._cursor(y < RULER ? 'row-resize' : 'col-resize');
    if (this.measuring) return this._cursor('crosshair');
    if (this.tool !== 'select') return this._cursor('crosshair');
    if (this.cropping) { const h = this._handleAt(x, y); if (h) return this._cursor(CURSORS[h.h]); const o = this.doc.objects.find(q => q.id === this.cropping); return this._cursor(o && cx >= o.x && cx <= o.x + o.w && cy >= o.y && cy <= o.y + o.h ? 'grab' : 'default'); }
    const h = this._handleAt(x, y);
    if (h) {
      if (h.kind === 'rotate') return this._cursor('grab');
      if (h.kind === 'vertex') return this._cursor('move');
      if (h.kind === 'crop') return this._cursor(CURSORS[h.h]);
      const order = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'], step = Math.round(((h.rot % 360) + 360) % 360 / 45);
      return this._cursor(CURSORS[order[(order.indexOf(h.h) + step) % 8]]);
    }
    const g = this._guideAt(x, y); if (g) return this._cursor(g.axis === 'x' ? 'col-resize' : 'row-resize');
    const o = hitTest(this.doc, cx, cy, 5 / this.view.k, this.measure);
    if (o?.id !== this.hover) { this.hover = o?.id || null; this.redraw(); }
    this._cursor(o ? 'move' : 'default');
  }
  _cursor(c) { this.canvas.style.cursor = c || (this.space || this.tool === 'hand' ? 'grab' : this.tool === 'select' ? 'default' : this.tool === 'text' ? 'text' : 'crosshair'); }

  // ── text editing ────────────────────────────────────────────────────────
  _editText(o, fresh = false) {
    this.editing = { o, fresh, before: o.text };
    if (!fresh) this._record();
    this.tedit.hidden = false; this.tedit.value = o.text;
    this._placeEditor(); this.redraw();
    const focus = () => { if (this.editing?.o !== o) return; this.tedit.focus(); if (!fresh) this.tedit.select(); };
    focus(); setTimeout(() => { if (document.activeElement !== this.tedit) focus(); }, 0);
  }
  _placeEditor() {
    const E = this.editing; if (!E || !this.view) return;
    const o = E.o, b = localBox(o.text ? o : { ...o, text: 'M' }, this.measure), [x, y] = this.toPx(b.x, b.y), size = o.size * CM_PER_PT * this.view.k;
    Object.assign(this.tedit.style, { left: `${x - 3}px`, top: `${y - 3}px`, minWidth: `${Math.max(60, b.w * this.view.k + 14)}px`, minHeight: `${Math.max(size * 1.4, b.h * this.view.k) + 6}px`, fontSize: `${Math.max(10, size)}px`, color: o.color || '#111', fontWeight: o.bold ? 'bold' : 'normal', fontStyle: o.italic ? 'italic' : 'normal', textAlign: o.align || 'left' });
  }
  _commitText() {
    const E = this.editing; if (!E) return;
    this.editing = null; this.tedit.hidden = true;
    E.o.text = this.tedit.value.replace(/\s+$/, '');
    if (!E.o.text.trim()) { removeObjects(this.doc, [E.o.id]); this.sel = this.sel.filter(id => id !== E.o.id); }
    this._changed();
  }

  // ── drawing ─────────────────────────────────────────────────────────────
  redraw() { if (this._raf) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this._paint(); }); }
  _paint() {
    const ctx = this.ctx, v = this.view; if (!ctx || !v) return;
    const { W, H } = this, dpr = this.dpr || 1, k = v.k, d = this.doc;
    syncLinked(d, this.measure);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(this.stage);
    ctx.fillStyle = css.getPropertyValue('--fm-paste').trim() || '#d9dde3'; ctx.fillRect(0, 0, W, H);
    // the page, its shadow and (transparent pages) a checkerboard
    const pw = d.page.w * k, ph = d.page.h * k;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.22)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2; ctx.fillStyle = '#fff'; ctx.fillRect(v.x, v.y, pw, ph); ctx.restore();
    if (!d.page.transparent && d.page.background && d.page.background !== '#ffffff') { ctx.fillStyle = d.page.background; ctx.fillRect(v.x, v.y, pw, ph); }
    if (d.page.transparent) { const s = 8; ctx.save(); ctx.beginPath(); ctx.rect(v.x, v.y, pw, ph); ctx.clip(); ctx.fillStyle = '#e8e8e8'; for (let yy = 0; yy < ph; yy += s) for (let xx = (Math.floor(yy / s) % 2) * s; xx < pw; xx += 2 * s) ctx.fillRect(v.x + xx, v.y + yy, s, s); ctx.restore(); }
    if (d.grid.show && d.grid.step > 0) {
      const g = d.grid.step * k; if (g >= 4) { ctx.save(); ctx.beginPath(); ctx.rect(v.x, v.y, pw, ph); ctx.clip(); ctx.strokeStyle = 'rgba(70,110,160,0.28)'; ctx.lineWidth = 1; ctx.beginPath(); for (let x = v.x; x <= v.x + pw + 0.5; x += g) { ctx.moveTo(Math.round(x) + 0.5, v.y); ctx.lineTo(Math.round(x) + 0.5, v.y + ph); } for (let y = v.y; y <= v.y + ph + 0.5; y += g) { ctx.moveTo(v.x, Math.round(y) + 0.5); ctx.lineTo(v.x + pw, Math.round(y) + 0.5); } ctx.stroke(); ctx.restore(); }
    }
    // the page background is painted above, so the grid sits between it and the drawing
    drawDoc(ctx, d, { k, ox: v.x, oy: v.y, measure: this.measure, background: false, screen: true, skip: this.editing ? new Set([this.editing.o.id]) : null, images: id => this._imgSrc(id) });
    if (this.cropping) this._paintCrop(ctx);
    // outside the page: a light veil so it is clear what will not be exported
    ctx.save(); ctx.fillStyle = 'rgba(128,128,128,0.28)'; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(v.x, v.y, pw, ph); ctx.fill('evenodd'); ctx.restore();
    ctx.save(); ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1; ctx.strokeRect(Math.round(v.x) - 0.5, Math.round(v.y) - 0.5, Math.round(pw) + 1, Math.round(ph) + 1); ctx.restore();
    this._overlay(ctx);
    if (this.rulers) this._rulers(ctx);
  }

  _overlay(ctx) {
    const d = this.doc, { W, H } = this, D = this.drag;
    ctx.save();
    // guides
    ctx.lineWidth = 1; ctx.strokeStyle = GUIDE;
    (d.guides || []).forEach(g => { ctx.globalAlpha = D?.guide === g && D.remove ? 0.3 : 0.9; const [gx, gy] = this.toPx(g.pos, g.pos); ctx.beginPath(); if (g.axis === 'x') { ctx.moveTo(Math.round(gx) + 0.5, 0); ctx.lineTo(Math.round(gx) + 0.5, H); } else { ctx.moveTo(0, Math.round(gy) + 0.5); ctx.lineTo(W, Math.round(gy) + 0.5); } ctx.stroke(); });
    ctx.globalAlpha = 1;
    // snap lines while moving
    if (this.snapLines.length) { ctx.strokeStyle = SNAP; ctx.setLineDash([4, 3]); this.snapLines.forEach(g => { ctx.beginPath(); if ('x' in g) { const [x] = this.toPx(g.x, 0); ctx.moveTo(x, 0); ctx.lineTo(x, H); } else { const [, y] = this.toPx(0, g.y); ctx.moveTo(0, y); ctx.lineTo(W, y); } ctx.stroke(); }); ctx.setLineDash([]); }
    if (this.snapDot && D) { const [sx, sy] = this.toPx(...this.snapDot); ctx.save(); ctx.strokeStyle = SNAP; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sx, sy, 6, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(sx, sy, 2, 0, Math.PI * 2); ctx.fillStyle = SNAP; ctx.fill(); ctx.restore(); }
    // hover outline
    if (this.hover && !this.sel.includes(this.hover) && !D && this.tool === 'select') { const o = d.objects.find(q => q.id === this.hover); if (o) this._outline(ctx, o, 'rgba(47,129,247,0.55)'); }
    // selection
    const objs = this._selObjs();
    objs.forEach(o => this._outline(ctx, o, o.locked ? '#999' : SEL));
    if (objs.length > 1) { const b = unionBox(objs.map(o => bounds(o, this.measure))); const [x, y] = this.toPx(b.x, b.y); ctx.strokeStyle = SEL; ctx.setLineDash([4, 3]); ctx.strokeRect(x - 0.5, y - 0.5, b.w * this.view.k + 1, b.h * this.view.k + 1); ctx.setLineDash([]); }
    this._handles().forEach(h => {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = SEL; ctx.lineWidth = 1.2;
      if (h.kind === 'rotate') { ctx.beginPath(); ctx.moveTo(...h.from); ctx.lineTo(h.x, h.y); ctx.stroke(); ctx.beginPath(); ctx.arc(h.x, h.y, HANDLE, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else if (h.kind === 'vertex') { ctx.beginPath(); ctx.arc(h.x, h.y, HANDLE, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else { ctx.save(); ctx.translate(h.x, h.y); ctx.rotate(h.rot * Math.PI / 180); ctx.fillRect(-HANDLE, -HANDLE, 2 * HANDLE, 2 * HANDLE); ctx.strokeRect(-HANDLE, -HANDLE, 2 * HANDLE, 2 * HANDLE); ctx.restore(); }
    });
    // calibration line
    if (D?.mode === 'measure') { const [x0, y0] = this.toPx(D.x0, D.y0), [x1, y1] = this.toPx(D.x1, D.y1); ctx.strokeStyle = SNAP; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); [[x0, y0], [x1, y1]].forEach(([a, b]) => { ctx.beginPath(); ctx.arc(a, b, 3.5, 0, Math.PI * 2); ctx.fillStyle = SNAP; ctx.fill(); }); }
    // marquee
    if (D?.mode === 'marquee') { const [x0, y0] = this.toPx(D.x0, D.y0), [x1, y1] = this.toPx(D.x1, D.y1); ctx.fillStyle = 'rgba(47,129,247,0.08)'; ctx.strokeStyle = SEL; ctx.setLineDash([4, 3]); ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); ctx.setLineDash([]); }
    // a live readout while moving, resizing or turning
    if (D && ['move', 'resize', 'rotate', 'draw-box', 'draw-line'].includes(D.mode) && this.cursor) {
      const o = this._one() || null, b = o ? bounds(o, this.measure) : null;
      const turned = D.mode === 'rotate' && D.orig.length === 1 && (D.orig[0][0].rot != null) ? D.orig[0][0].rot : null;   // one object: its angle, as in the panel; several: how far they turned
      const txt = D.mode === 'rotate' ? (turned != null ? `${Math.round(turned * 10) / 10}°` : `${D.angle > 0 ? '+' : ''}${Math.round(D.angle || 0)}°`) : D.mode === 'draw-line' && o ? `${fmt(Math.hypot(o.points[1][0] - o.points[0][0], o.points[1][1] - o.points[0][1]))} cm` : b ? `${fmt(b.w)} × ${fmt(b.h)} cm` : '';
      if (txt) { const [x, y] = this.toPx(...this.cursor); ctx.font = '11px Arial, sans-serif'; const w = ctx.measureText(txt).width + 10; ctx.fillStyle = 'rgba(20,24,30,0.85)'; ctx.fillRect(x + 14, y + 14, w, 18); ctx.fillStyle = '#fff'; ctx.fillText(txt, x + 19, y + 27); }
    }
    ctx.restore();
  }
  /** Crop mode: the whole picture faintly, the kept part fully, and the crop handles. */
  _paintCrop(ctx) {
    const o = this.doc.objects.find(q => q.id === this.cropping), src = o && this._imgSrc(o.asset); if (!o) return;
    const F = fullBox(o), [fx, fy] = this.toPx(F.x, F.y), k = this.view.k, [x, y] = this.toPx(o.x, o.y);
    if (src) {
      ctx.save(); ctx.globalAlpha = 0.35; ctx.drawImage(src, fx, fy, F.w * k, F.h * k);
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.rect(x, y, o.w * k, o.h * k); ctx.clip(); ctx.drawImage(src, fx, fy, F.w * k, F.h * k); ctx.restore();
    }
    ctx.save(); ctx.strokeStyle = SEL; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.strokeRect(fx, fy, F.w * k, F.h * k); ctx.setLineDash([]); ctx.lineWidth = 1.5; ctx.strokeRect(x, y, o.w * k, o.h * k);
    ctx.globalAlpha = 0.5; ctx.beginPath(); for (const f of [1 / 3, 2 / 3]) { ctx.moveTo(x + o.w * k * f, y); ctx.lineTo(x + o.w * k * f, y + o.h * k); ctx.moveTo(x, y + o.h * k * f); ctx.lineTo(x + o.w * k, y + o.h * k * f); } ctx.stroke(); ctx.restore();
  }
  _outline(ctx, o, color) {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1;
    if (isPath(o)) { const P = pathPoints(o).map(p => this.toPx(...p)); ctx.beginPath(); P.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.stroke(); }
    else if (isGroup(o)) { const b = bounds(o, this.measure); const [x, y] = this.toPx(b.x, b.y); ctx.setLineDash([2, 2]); ctx.strokeRect(x - 0.5, y - 0.5, b.w * this.view.k + 1, b.h * this.view.k + 1); }
    else { const C = corners(o, this.measure).map(p => this.toPx(...p)); ctx.beginPath(); C.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.closePath(); ctx.stroke(); }
    ctx.restore();
  }
  _rulers(ctx) {
    const { W, H } = this, v = this.view, k = v.k, css = getComputedStyle(this.stage);
    const bg = css.getPropertyValue('--fm-ruler').trim() || '#f1f3f5', fg = css.getPropertyValue('--fm-ruler-fg').trim() || '#5b6470';
    ctx.save(); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, RULER); ctx.fillRect(0, 0, RULER, H);
    ctx.strokeStyle = fg; ctx.fillStyle = fg; ctx.lineWidth = 1; ctx.font = '9px Arial, sans-serif';
    // label every 1, 2, 5 or 10 cm, ticks every mm / 5 mm depending on zoom
    const major = [0.5, 1, 2, 5, 10, 20].find(s => s * k >= 48) || 50, minor = major / (major === 0.5 || major === 5 || major === 50 ? 5 : major === 2 || major === 20 ? 4 : 10);
    const cm0x = Math.floor(-v.x / k / minor) * minor, cm1x = (W - v.x) / k, cm0y = Math.floor(-v.y / k / minor) * minor, cm1y = (H - v.y) / k;
    ctx.beginPath();
    for (let c = cm0x; c <= cm1x; c += minor) { const x = Math.round(v.x + c * k) + 0.5; if (x < RULER) continue; const isMaj = Math.abs(c / major - Math.round(c / major)) < 1e-6; ctx.moveTo(x, RULER); ctx.lineTo(x, RULER - (isMaj ? 9 : 4)); if (isMaj) ctx.fillText(String(Math.round(c * 10) / 10), x + 2, 9); }
    for (let c = cm0y; c <= cm1y; c += minor) { const y = Math.round(v.y + c * k) + 0.5; if (y < RULER) continue; const isMaj = Math.abs(c / major - Math.round(c / major)) < 1e-6; ctx.moveTo(RULER, y); ctx.lineTo(RULER - (isMaj ? 9 : 4), y); if (isMaj) { ctx.save(); ctx.translate(9, y + 2); ctx.rotate(-Math.PI / 2); ctx.fillText(String(Math.round(c * 10) / 10), 0, 0); ctx.restore(); } }
    ctx.stroke();
    // the page span and the cursor on the rulers
    ctx.fillStyle = 'rgba(47,129,247,0.18)'; ctx.fillRect(Math.max(RULER, v.x), 0, Math.min(W, v.x + this.doc.page.w * k) - Math.max(RULER, v.x), 3); ctx.fillRect(0, Math.max(RULER, v.y), 3, Math.min(H, v.y + this.doc.page.h * k) - Math.max(RULER, v.y));
    if (this.cursor) { const [x, y] = this.toPx(...this.cursor); ctx.strokeStyle = SNAP; ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, RULER); ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(RULER, Math.round(y) + 0.5); ctx.stroke(); }
    ctx.fillStyle = bg; ctx.fillRect(0, 0, RULER, RULER); ctx.fillStyle = fg; ctx.fillText('cm', 3, 13);
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.beginPath(); ctx.moveTo(0, RULER - 0.5); ctx.lineTo(W, RULER - 0.5); ctx.moveTo(RULER - 0.5, 0); ctx.lineTo(RULER - 0.5, H); ctx.stroke();
    ctx.restore();
  }

  // ── top bar, status, hints ──────────────────────────────────────────────
  _bar() {
    const q = s => this.container.querySelector(s); if (!q('.fm-bar')) return;
    q('[data-act="undo"]').disabled = !this.history.canUndo; q('[data-act="redo"]').disabled = !this.history.canRedo;
    if (this.view) q('[data-zoom]').textContent = `${Math.round(this.view.k / PX_PER_CM * 100)}%`;
    q('[data-act="grid"]').setAttribute('aria-pressed', String(Boolean(this.doc.grid.show)));
    q('[data-act="rulers"]').setAttribute('aria-pressed', String(this.rulers));
  }
  _status() {
    const p = this.container.querySelector('[data-pos]'), i = this.container.querySelector('[data-info]'); if (!p) return;
    p.textContent = this.cursor ? `x ${this.cursor[0].toFixed(2)}  y ${this.cursor[1].toFixed(2)} cm` : `Page ${fmt(this.doc.page.w)} × ${fmt(this.doc.page.h)} cm`;
    const objs = this._selObjs();
    if (!objs.length) i.textContent = `${this.doc.objects.length} object${this.doc.objects.length === 1 ? '' : 's'}`;
    else { const b = unionBox(objs.map(o => bounds(o, this.measure))); i.textContent = `${objs.length === 1 ? objs[0].name || objs[0].type : `${objs.length} selected`} · ${fmt(b.x)}, ${fmt(b.y)} · ${fmt(b.w)} × ${fmt(b.h)} cm`; }
  }
  _hint() {
    const h = this.container.querySelector('[data-hint]'); if (!h) return;
    h.textContent = {
      select: 'Click to select · Shift adds · drag to move (Alt: no snapping) · Ctrl/⌘+wheel zooms',
      hand: 'Drag to pan', line: 'Drag to draw · Shift: 15° steps', arrow: 'Drag to draw · Shift: 15° steps',
      polyline: 'Click points · double-click or Enter to finish · Esc to stop', curve: 'Click points · double-click or Enter to finish',
      rect: 'Drag to draw · Shift: square · Alt: from the centre', roundrect: 'Drag to draw · Shift: square', ellipse: 'Drag to draw · Shift: circle · Alt: from the centre', polygon: 'Drag to draw · sides and star in Properties',
      text: 'Click to place text · LaTeX works: $\\Delta G$, x_{1}^{2}, \\ce{CO2}',
    }[this.tool] || '';
  }
  _toast(t) { showMessage(t, 'info'); }

  // ── side panel ──────────────────────────────────────────────────────────
  _panel() {
    const body = this.container.querySelector('[data-body]'); if (!body) return;
    this.container.querySelectorAll('.fm-tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === this.tab)));
    if (body.contains(document.activeElement) && document.activeElement.matches('input[type="text"], input:not([type]), textarea')) { this._panelLater = true; return; }
    body.innerHTML = this.tab === 'layers' ? this._layersHtml() : this.tab === 'shapes' ? this._shapesHtml() : this._propsHtml();
    if (this.tab === 'shapes') this._drawThumbs();
  }
  _sec(title, inner) { return `<section class="fm-sec"><h3>${title}</h3>${inner}</section>`; }
  _propsHtml() {
    const objs = this._selObjs();
    if (!objs.length) return this._pageHtml();
    const one = objs.length === 1 ? objs[0] : null, leaves = [...walk(objs)].filter(o => !isGroup(o));
    const nf = (k, label, val, step = 0.05, extra = '') => `<label class="fm-f"><span>${label}</span><input type="number" data-k="${k}" value="${fmt(val)}" step="${step}" ${extra}></label>`;
    const parts = [];
    if (one) {
      const b = bounds(one, this.measure);
      let geo = `<div class="fm-row2">${nf('geo.x', 'X (cm)', b.x)}${nf('geo.y', 'Y (cm)', b.y)}</div>`;
      if (!isPath(one) && !isGroup(one) && one.type !== 'text') geo += `<div class="fm-row2">${nf('o.w', 'Width (cm)', one.w, 0.05, 'min="0.02"')}${nf('o.h', 'Height (cm)', one.h, 0.05, 'min="0.02"')}</div>${isPanel(one) ? '' : `<div class="fm-row2">${nf('o.rot', 'Rotation (°)', one.rot || 0, 1)}<span></span></div>`}`;
      else if (one.type === 'text') geo += `<div class="fm-row2">${nf('o.rot', 'Rotation (°)', one.rot || 0, 1)}<span></span></div>`;
      else geo += `<div class="fm-row2">${nf('geo.w', 'Width (cm)', b.w, 0.05, 'min="0.02"')}${nf('geo.h', 'Height (cm)', b.h, 0.05, 'min="0.02"')}</div>`;
      const typeName = OBJECT_TYPES[one.type] || one.type;
      if (one.type === 'scalebar') geo = `<div class="fm-row2">${nf('geo.x', 'X (cm)', b.x)}${nf('geo.y', 'Y (cm)', b.y)}</div>`;
      const under = !isImage(one) && one.type !== 'panel' && one.type !== 'zoombox' && one.type !== 'scalebar' ? (this.doc.objects.find(q => q.id === one.pin) || this._imageUnder(one)) : null;
      const pin = under ? `<label class="fm-check"><input type="checkbox" data-k="o.pin" data-pin="${under.id}" ${one.pin === under.id ? 'checked' : ''}> Pin to picture “${esc(under.name)}” (moves and scales with it)</label>` : '';
      parts.push(this._sec(`${esc(one.name)}${one.name !== typeName ? ` <small>${esc(typeName)}</small>` : ''}`, `<label class="fm-f"><span>Name</span><input type="text" data-k="o.name" value="${esc(one.name)}"></label>${geo}${pin}`));
    }
    if (isImage(one)) parts.push(this._imageHtml(one));
    if (one?.type === 'sci') parts.push(this._sciHtml(one));
    const extra = this._extraProps(one); if (extra) parts.push(extra);
    if (one?.type === 'scalebar') parts.push(this._scaleBarHtml(one));
    if (one?.type === 'zoombox') {
      const ins = this.doc.objects.find(q => q.id === one.inset);
      parts.push(this._sec('Zoom box', `<div class="fm-row2"><label class="fm-f"><span>Shape</span><select data-k="o.shape">${Object.entries(ZOOM_SHAPES).map(([k, l]) => `<option value="${k}" ${(one.shape || 'rect') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>${one.shape === 'rounded' ? `<label class="fm-f"><span>Corner radius (cm)</span><input type="number" data-k="o.radius" value="${fmt(one.radius ?? 0.15)}" min="0" step="0.05"></label>` : '<span></span>'}</div>
        <div class="fm-checks"><label><input type="checkbox" data-k="o.square" ${one.square ? 'checked' : ''}> ${one.shape === 'circle' ? 'Keep it round' : 'Keep it square'}</label><label><input type="checkbox" data-k="o.connectors" ${one.connectors !== false ? 'checked' : ''}> Lines to the enlarged copy</label></div>
        <p class="fm-note">Move or resize this box on the picture; the enlarged copy shows what it covers and takes its shape. Shift while resizing keeps the proportions. Colour, width and dash are in Style.</p>
        <div class="fm-btns">${ins ? `<button type="button" class="btn btn-ghost" data-cmd="select:${ins.id}">Select the enlarged copy</button>` : ''}</div>`));
    }
    if (isPanel(one)) {
      const auto = panelLetters({ ...this.doc, objects: this.doc.objects.map(o => (o.id === one.id ? { ...o, letter: '' } : o)) }).get(one.id) || '';
      parts.push(this._sec('Panel', `
        <div class="fm-row2"><label class="fm-f"><span>Letter</span><input type="text" data-k="o.letter" value="${esc(one.letter || '')}" placeholder="${esc(auto || 'auto')}" data-notex title="Leave empty for the automatic letter"></label><label class="fm-check"><input type="checkbox" data-k="o.showLetter" ${one.showLetter !== false ? 'checked' : ''}> Show letter</label></div>
        <label class="fm-f fm-col"><span>Caption under the panel (optional, LaTeX works)</span><input type="text" data-k="o.caption" value="${esc(one.caption || '')}" placeholder="e.g. Fe–N₄ site"></label>
        <div class="fm-row2"><label class="fm-f"><span>Split into rows</span><input type="number" data-k="ui.splitRows" value="${this.splitRows || 1}" min="1" max="6" step="1"></label><label class="fm-f"><span>× columns</span><input type="number" data-k="ui.splitCols" value="${this.splitCols || 2}" min="1" max="6" step="1"></label></div>
        <div class="fm-btns"><button type="button" class="btn btn-ghost" data-cmd="split">Split panel</button></div>
        <p class="fm-note">Shapes and text on a panel move with it${this.doc.letters?.contents === false ? ' (turned off in Page › Panels and letters)' : ''}. The dashed frame is only a guide; give the panel a line colour to print a border.</p>`));
    }
    if (one?.type === 'text') {
      parts.push(this._sec('Text', `<label class="fm-f fm-col"><span>Text (LaTeX: $\\Delta G$, x_{1}^{2}, \\ce{H2O}, \\\\ for a new line)</span><textarea data-k="o.text" rows="3" data-tex>${esc(one.text)}</textarea></label>
        <div class="fm-row2"><label class="fm-f"><span>Font</span><select data-k="o.font"><option value="">Figure font (${esc(this.doc.font)})</option>${FIG_FONTS.map(f => `<option ${one.font === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label>${nf('o.size', 'Size (pt)', one.size, 0.5, 'min="1"')}</div>
        <div class="fm-row2"><label class="fm-f"><span>Colour</span><input type="color" data-k="o.color" value="${esc(one.color || '#111111')}"></label><label class="fm-f"><span>Align</span><select data-k="o.align">${['left', 'center', 'right'].map(a => `<option value="${a}" ${one.align === a ? 'selected' : ''}>${a[0].toUpperCase() + a.slice(1)}</option>`).join('')}</select></label></div>
        <div class="fm-checks"><label><input type="checkbox" data-k="o.bold" ${one.bold ? 'checked' : ''}> Bold</label><label><input type="checkbox" data-k="o.italic" ${one.italic ? 'checked' : ''}> Italic</label></div>`));
    }
    const shapes = leaves.filter(o => !['text', 'image', 'scalebar', 'struct'].includes(o.type));
    if (shapes.length) {
      const f = shapes[0], same = k => shapes.every(o => o[k] === f[k]);
      const fillable = shapes.some(o => (!isPath(o) && o.type !== 'sci') || o.closed);
      const colour = (k, label, val, none) => `<label class="fm-f"><span>${label}</span><span class="fm-colour"><input type="color" data-k="s.${k}" value="${esc(val && val !== 'none' ? val : '#ffffff')}" ${val === 'none' ? 'data-none' : ''}><label class="fm-none"><input type="checkbox" data-none="${k}" ${val === 'none' ? 'checked' : ''}> ${none}</label></span></label>`;
      let st = `<div class="fm-row2">${fillable ? colour('fill', 'Fill', same('fill') ? f.fill : 'none', 'None') : '<span></span>'}${colour('stroke', 'Line', same('stroke') ? f.stroke : '#111111', 'None')}</div>
        <div class="fm-row2">${nf('s.width', 'Line width (pt)', same('width') ? f.width : '', 0.25, 'min="0"')}<label class="fm-f"><span>Dash</span><select data-k="s.dash">${Object.keys(DASH_STYLES).map(dsh => `<option value="${dsh}" ${same('dash') && f.dash === dsh ? 'selected' : ''}>${{ solid: 'Solid', dash: 'Dashed', dot: 'Dotted', dashdot: 'Dash-dot', long: 'Long dash' }[dsh]}</option>`).join('')}</select></label></div>
        <label class="fm-f"><span>Opacity</span><span class="fm-range"><input type="range" data-k="s.opacity" min="0" max="1" step="0.05" value="${same('opacity') ? f.opacity ?? 1 : 1}"><output>${Math.round((same('opacity') ? f.opacity ?? 1 : 1) * 100)}%</output></span></label>`;
      if (one && (one.type === 'rect' || one.type === 'roundrect')) st += nf('o.radius', 'Corner radius (cm)', one.radius || 0, 0.05, 'min="0"');
      if (one?.type === 'polygon') st += `<div class="fm-row2">${nf('o.sides', 'Sides', one.sides, 1, 'min="3" max="64"')}${nf('o.star', 'Star depth (0–0.9)', one.star || 0, 0.05, 'min="0" max="0.9"')}</div>`;
      if (one && isPath(one)) {
        const heads = sel => Object.entries(ARROW_HEADS).map(([k, l]) => `<option value="${k}" ${sel === k ? 'selected' : ''}>${l}</option>`).join('');
        st += `<div class="fm-row2"><label class="fm-f"><span>Start</span><select data-k="o.arrowStart">${heads(one.arrowStart)}</select></label><label class="fm-f"><span>End</span><select data-k="o.arrowEnd">${heads(one.arrowEnd)}</select></label></div>
          <div class="fm-row2">${nf('o.headSize', 'Head size', one.headSize ?? 1, 0.1, 'min="0.2" max="5"')}${one.type === 'polyline' || one.type === 'curve' ? `<label class="fm-check"><input type="checkbox" data-k="o.closed" ${one.closed ? 'checked' : ''}> Closed shape</label>` : '<span></span>'}</div>
          <p class="fm-note">Drag the round points to reshape. ${one.type === 'polyline' || one.type === 'curve' ? 'Double-click the line to add a point; Alt+click a point to remove it.' : ''}</p>`;
      }
      parts.push(this._sec('Style', st));
    }
    // arrange
    const n = objs.length, b = (act, title, path, dis = false) => `<button type="button" class="fm-ib" data-cmd="${act}" title="${title}" aria-label="${title}" ${dis ? 'disabled' : ''}>${ico(path)}</button>`;
    parts.push(this._sec('Arrange', `
      <div class="fm-btnrow">${b('align:left', 'Align left', '<path d="M4 3v18M8 7h10v4H8zM8 14h6v4H8z"/>')}${b('align:hcenter', 'Align centres horizontally', '<path d="M12 3v18M6 7h12v4H6zM9 14h6v4H9z"/>')}${b('align:right', 'Align right', '<path d="M20 3v18M6 7h10v4H6zM10 14h6v4h-6z"/>')}${b('align:top', 'Align top', '<path d="M3 4h18M7 8v10h4V8zM14 8v6h4V8z"/>')}${b('align:vcenter', 'Align centres vertically', '<path d="M3 12h18M7 6v12h4V6zM14 9v6h4V9z"/>')}${b('align:bottom', 'Align bottom', '<path d="M3 20h18M7 6v10h4V6zM14 10v6h4v-6z"/>')}</div>
      <div class="fm-row2"><label class="fm-f"><span>Align to</span><select data-k="ui.alignTo"><option value="selection" ${this.alignTo !== 'page' ? 'selected' : ''}>${n > 1 ? 'Selection' : 'Page (one object)'}</option><option value="page" ${this.alignTo === 'page' ? 'selected' : ''}>Page</option></select></label>
        <span class="fm-btnrow fm-end">${b('dist:h', 'Distribute horizontally (3 or more)', '<path d="M4 4v16M20 4v16M10 8h4v8h-4z"/>', n < 3)}${b('dist:v', 'Distribute vertically (3 or more)', '<path d="M4 4h16M4 20h16M8 10v4h8v-4z"/>', n < 3)}</span></div>
      <div class="fm-btnrow">${b('order:front', 'Bring to front (Shift+])', '<rect x="8" y="8" width="11" height="11" fill="currentColor" opacity=".35"/><path d="M5 5h9v3M5 5v9h3"/>')}${b('order:forward', 'Bring forward (])', '<path d="M12 18V6M7 11l5-5 5 5"/>')}${b('order:backward', 'Send backward ([)', '<path d="M12 6v12M7 13l5 5 5-5"/>')}${b('order:back', 'Send to back (Shift+[)', '<rect x="5" y="5" width="11" height="11"/><path d="M8 19h11V8" />')}
        ${b('flip:x', 'Flip horizontally', '<path d="M12 3v18M9 7L4 12l5 5zM15 7l5 5-5 5z"/>')}${b('flip:y', 'Flip vertically', '<path d="M3 12h18M7 9l5-5 5 5zM7 15l5 5 5-5z"/>')}${b('rot:-90', 'Turn 90° left', '<path d="M9 5H4v5"/><path d="M4.5 9.5A8 8 0 1 1 6 17"/>')}${b('rot:90', 'Turn 90° right', '<path d="M15 5h5v5"/><path d="M19.5 9.5A8 8 0 1 0 18 17"/>')}</div>
      <div class="fm-btns">
        <button type="button" class="btn btn-ghost" data-cmd="group" ${n < 2 ? 'disabled' : ''}>Group</button>
        <button type="button" class="btn btn-ghost" data-cmd="ungroup" ${objs.some(isGroup) ? '' : 'disabled'}>Ungroup</button>
        ${objs.filter(isPanel).length >= 2 ? '<button type="button" class="btn btn-ghost" data-cmd="merge" title="Join the selected panels into one">Merge panels</button>' : ''}
        <button type="button" class="btn btn-ghost" data-cmd="copy" title="Copy for this page, or as a picture for PowerPoint and Word (Ctrl/⌘+C)">Copy</button>
        <button type="button" class="btn btn-ghost" data-cmd="duplicate">Duplicate</button>
        <button type="button" class="btn btn-ghost" data-cmd="saveshape" title="Keep the selection in Shapes › My shapes, to use in any figure">Save as my shape…</button>
        <button type="button" class="btn btn-ghost" data-cmd="lock">${objs.every(o => o.locked) ? 'Unlock' : 'Lock'}</button>
        <button type="button" class="btn btn-ghost fm-danger" data-cmd="delete">Delete</button>
      </div>${this._sameSizeHtml(n)}`));
    return parts.join('');
  }
  _pageHtml() {
    const d = this.doc, p = d.page;
    return this._sec('Page', `
        <label class="fm-f"><span>Size</span><select data-k="page.preset">${Object.entries(PAGE_PRESETS).map(([k, v]) => `<option value="${k}" ${p.preset === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
        <div class="fm-row2"><label class="fm-f"><span>Width (cm)</span><input type="number" data-k="page.w" value="${fmt(p.w)}" step="0.1" min="1" max="200"></label><label class="fm-f"><span>Height (cm)</span><input type="number" data-k="page.h" value="${fmt(p.h)}" step="0.1" min="1" max="200"></label></div>
        <div class="fm-row2"><label class="fm-f"><span>Background</span><input type="color" data-k="page.background" value="${esc(p.background || '#ffffff')}"></label><label class="fm-check"><input type="checkbox" data-k="page.transparent" ${p.transparent ? 'checked' : ''}> Transparent</label></div>
        <label class="fm-f"><span>Figure font</span><select data-k="doc.font">${FIG_FONTS.map(f => `<option ${d.font === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
        <p class="fm-note">Anything in the grey area outside the page stays in the file but is not exported.</p>`)
      + this._panelsHtml()
      + this._sec('Grid, guides and snapping', `
        <div class="fm-checks"><label><input type="checkbox" data-k="grid.show" ${d.grid.show ? 'checked' : ''}> Show grid</label><label><input type="checkbox" data-k="grid.snap" ${d.grid.snap ? 'checked' : ''}> Snap to grid</label></div>
        <label class="fm-f"><span>Grid step (cm)</span><input type="number" data-k="grid.step" value="${fmt(d.grid.step)}" step="0.05" min="0.05"></label>
        <div class="fm-checks"><label><input type="checkbox" data-k="snap.objects" ${d.snap.objects !== false ? 'checked' : ''}> Snap to objects</label><label><input type="checkbox" data-k="snap.page" ${d.snap.page !== false ? 'checked' : ''}> Snap to page</label><label><input type="checkbox" data-k="snap.guides" ${d.snap.guides !== false ? 'checked' : ''}> Snap to guides</label></div>
        <p class="fm-note">Drag from a ruler to add a guide; drag a guide back onto the ruler to remove it. Hold Alt while dragging to turn snapping off.</p>
        <div class="fm-btns"><button type="button" class="btn btn-ghost" data-cmd="guides:clear" ${d.guides.length ? '' : 'disabled'}>Remove all guides (${d.guides.length})</button></div>`)
      + this._sec('Keys', `<p class="fm-note fm-keys">V select · H pan (or Space) · L line · A arrow · P polyline · C curve · R rectangle · U rounded box · E ellipse · G polygon · T text<br>Ctrl/⌘: Z undo · Shift+Z redo · C/X/V copy, cut, paste · D duplicate · Shift+drag drags out a copy · G group · Shift+G ungroup · A select all<br>Arrows nudge (Shift ×10) · [ ] order · Delete · + − zoom · 0 fit · 1 actual size</p>`);
  }

  // ── science shapes ─────────────────────────────────────────────────────────
  _shapeGridHtml() {
    const q = this.shapeQuery || '', cat = this.shapeCat || '', favs = new Set(readJSON(FAVS, [])), list = findShapes(q, cat);
    const tile = s => `<div class="fm-shape" draggable="true" data-drag-shape="${s.id}"><button type="button" class="fm-shape-add" data-cmd="addshape:${s.id}" title="${esc(s.name)} — click to add, or drag onto the page"><canvas width="96" height="64" data-thumb="${s.id}"></canvas><span>${esc(s.name)}</span></button><button type="button" class="fm-fav ${favs.has(s.id) ? 'on' : ''}" data-cmd="fav:${s.id}" title="${favs.has(s.id) ? 'Remove from favourites' : 'Add to favourites'}" aria-label="Favourite">${favs.has(s.id) ? '★' : '☆'}</button></div>`;
    const favList = findShapes('').filter(s => favs.has(s.id) && list.includes(s));
    const groups = Object.entries(SHAPE_CATS).map(([c, label]) => { const L = list.filter(s => s.cat === c); return L.length ? `<h4 class="fm-sub">${label}</h4><div class="fm-shapes">${L.map(tile).join('')}</div>` : ''; }).join('');
    return `<div data-shape-grid>${favList.length ? `<h4 class="fm-sub">★ Favourites</h4><div class="fm-shapes">${favList.map(tile).join('')}</div>` : ''}${groups || '<p class="fm-note">No shape matches. Try another word, or clear the category.</p>'}</div>`;
  }
  _shapesHtml() {
    const mine = readJSON(MINE, []), q = this.shapeQuery || '';
    return this._sec('Building blocks <small>our own drawings · snap together</small>', `
      <input type="search" data-k="ui.shapeQuery" value="${esc(q)}" placeholder="Search: orbital, band, cycle, beaker…" aria-label="Search shapes" data-notex>
      <div class="fm-chips">${Object.entries(SHAPE_CATS).map(([c, l]) => `<button type="button" class="fm-chip ${this.shapeCat === c ? 'on' : ''}" data-cmd="shapecat:${c}">${l}</button>`).join('')}</div>
      ${this._shapeGridHtml()}`)
      + (EXAMPLES.length ? this._sec('Examples', EXAMPLES.map(e => `<button type="button" class="btn btn-ghost fm-wide" data-cmd="example:${e.id}">${esc(e.name)}</button>`).join('') + '<p class="fm-note">Examples are made of ordinary shapes and text: change anything.</p>') : '')
      + this._sec('Element key <small>ball + symbol per element</small>', `<input type="text" id="fm-ekey-els" value="${esc(this.ekeyEls || '')}" placeholder="Elements, e.g. Fe N C O" aria-label="Elements" data-notex>
        <div class="fm-row2"><select id="fm-ekey-layout" aria-label="Layout"><option value="row">In a row</option><option value="column">In a column</option></select><button type="button" class="btn btn-ghost" data-cmd="elementkey">Add key</button></div>
        <p class="fm-note">Atom colours as in the structure tools. The key is a group of ordinary balls and texts: ungroup to change one.</p>`)
      + this._sec('My shapes', mine.length ? `<div class="fm-mine">${mine.map((m, i) => `<div class="fm-mine-row"><button type="button" class="btn btn-ghost" data-cmd="mine:${i}" title="Add to the page">${esc(m.name)}</button><button type="button" class="fm-lb" data-cmd="delmine:${i}" title="Remove" aria-label="Remove">✕</button></div>`).join('')}</div>` : '<p class="fm-note">Select things on the page and use “Save as my shape…” (in Properties › Arrange) to keep them here for any figure.</p>');
  }
  /** Draw the library thumbnails with the same code as the page. */
  _drawThumbs() {
    this.container.querySelectorAll('canvas[data-thumb]').forEach(cv => {
      const d = shapeById(cv.dataset.thumb); if (!d) return;
      const dpr = window.devicePixelRatio || 1, W = 96, H = 64; cv.width = W * dpr; cv.height = H * dpr; cv.style.width = `${W}px`; cv.style.height = `${H}px`;
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
      const k = Math.min((W - 8) / d.w, (H - 8) / d.h), o = { kind: d.id, x: 0, y: 0, w: d.w, h: d.h, params: {}, stroke: '#111111', width: 1 };
      drawScience(g, o, k, (x, y) => [(W - d.w * k) / 2 + x * k, (H - d.h * k) / 2 + y * k]);
    });
  }
  /** Where new shapes go: the middle of the selected panel, else of the page. */
  _dropCentre() { const p = this._selObjs().find(isPanel); return p ? [p.x + p.w / 2, p.y + p.h / 2] : [this.doc.page.w / 2, this.doc.page.h / 2]; }
  addShape(kind, at = null) {
    const d = shapeById(kind); if (!d) return;
    const [cx, cy] = at || this._dropCentre(); this._record();
    const o = newScience(kind, +(cx - d.w / 2).toFixed(3), +(cy - d.h / 2).toFixed(3));
    this.doc.objects.push(o); this.sel = [o.id]; this.tab = 'props'; this.setToolAfter(); this._changed();
  }
  /** Element key (atom balls + symbols) as one group in the middle of the selected panel / page. */
  addElementKey(elements, layout = 'row') {
    if (!elements?.length) { this._toast('Type the elements first, e.g. Fe N C.'); return null; }
    this._record();
    const objs = elementKeyObjects(elements, { layout }), b = unionBox(objs.map(o => bounds(o, this.measure))), [cx, cy] = this._dropCentre();
    objs.forEach(o => moveObject(o, cx - (b.x + b.w / 2), cy - (b.y + b.h / 2)));
    this.doc.objects.push(...objs); this.sel = objs.map(o => o.id); this.tab = 'props'; this._changed();
    return objs[0];
  }
  addExample(id) {
    const ex = EXAMPLES.find(e => e.id === id); if (!ex) return; this._record();
    const objs = ex.build(), b = unionBox(objs.map(o => bounds(o, this.measure))), [cx, cy] = this._dropCentre();
    objs.forEach(o => moveObject(o, cx - (b.x + b.w / 2), cy - (b.y + b.h / 2)));
    this.doc.objects.push(...objs); this.sel = objs.map(o => o.id); this.tab = 'props'; this._changed();
    this._toast('Example added — every part is an ordinary shape or text you can change. Group them (Ctrl/⌘+G) to move them together.');
  }
  saveMyShape() {
    const objs = this._selObjs(); if (!objs.length) return;
    if ([...walk(objs)].some(isImage)) { showMessage('Pictures cannot be kept in My shapes (they can be very large). Save the drawing without the picture.', 'info'); return; }
    const name = window.prompt('Name for this shape in My shapes:', objs.length === 1 ? objs[0].name : 'My shape'); if (!name?.trim()) return;
    const b = unionBox(objs.map(o => bounds(o, this.measure))), copy = clone(objs).map(o => moveObject(o, -b.x, -b.y));
    const L = readJSON(MINE, []); L.push({ name: name.trim(), objects: copy, w: b.w, h: b.h });
    if (!writeJSON(MINE, L)) { showMessage('Could not save: the browser storage is full.'); return; }
    this._toast(`“${name.trim()}” is in Shapes › My shapes.`);
  }
  addMine(i) {
    const m = readJSON(MINE, [])[i]; if (!m) return; this._record();
    const [cx, cy] = this._dropCentre(), objs = m.objects.map(o => moveObject(reId(o), cx - m.w / 2, cy - m.h / 2));
    this.doc.objects.push(...objs); this.sel = objs.map(o => o.id); this.tab = 'props'; this._changed();
  }
  _sciHtml(o) {
    const d = shapeById(o.kind); if (!d) return this._sec('Shape', '<p class="fm-note fm-warn">This shape is not in this version of the library.</p>');
    const p = { ...d.params, ...o.params };
    const field = ([key, label, type, opt = {}]) => {
      const v = p[key];
      if (type === 'textarea') return `<label class="fm-f fm-col"><span>${esc(label)}</span><textarea data-k="p.${key}" rows="${Math.min(8, Math.max(3, String(v).split('\n').length + 1))}" data-tex>${esc(v)}</textarea></label>`;
      if (type === 'check') return `<label class="fm-check"><input type="checkbox" data-k="p.${key}" ${v ? 'checked' : ''}> ${esc(label)}</label>`;
      if (type === 'select') return `<label class="fm-f"><span>${esc(label)}</span><select data-k="p.${key}">${Object.entries(opt).map(([a, b]) => `<option value="${a}" ${String(v) === a ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>`;
      if (type === 'color') return `<label class="fm-f"><span>${esc(label)}</span><span class="fm-colour"><input type="color" data-k="p.${key}" value="${esc(v && v !== 'none' ? v : '#ffffff')}" ${v === 'none' ? 'data-pnone' : ''}>${opt.none ? `<label class="fm-none"><input type="checkbox" data-pnone-cb="${key}" ${v === 'none' ? 'checked' : ''}> None</label>` : ''}</span></label>`;
      if (type === 'number') return `<label class="fm-f"><span>${esc(label)}</span><input type="number" data-k="p.${key}" value="${v}" ${opt.min !== undefined ? `min="${opt.min}"` : ''} ${opt.max !== undefined ? `max="${opt.max}"` : ''} step="${opt.step ?? 'any'}"></label>`;
      return `<label class="fm-f"><span>${esc(label)}</span><input type="text" data-k="p.${key}" value="${esc(v)}"></label>`;
    };
    return this._sec(esc(d.name), `${d.schema.map(field).join('')}${d.note ? `<p class="fm-note">${esc(d.note)}</p>` : ''}<p class="fm-note">Line colour and width are in Style; resize and turn it like any shape; it snaps to other pieces (Alt: no snapping). LaTeX works in its text.</p>`);
  }
  _imageHtml(o) {
    const a = this.doc.assets?.[o.asset], px = croppedPx(this.doc, o), p = this._panelUnder(o), dpi = px.w / (o.w / 2.54);
    const range = (k, label, v, min, max, unit = '%') => `<label class="fm-f"><span>${label}</span><span class="fm-range"><input type="range" data-k="o.${k}" min="${min}" max="${max}" step="1" value="${v}"><output>${v}${unit}</output></span></label>`;
    const colour = `<label class="fm-f"><span>Border</span><span class="fm-colour"><input type="color" data-k="s.stroke" value="${esc(o.stroke && o.stroke !== 'none' ? o.stroke : '#000000')}" ${o.stroke === 'none' ? 'data-none' : ''}><label class="fm-none"><input type="checkbox" data-none="stroke" ${o.stroke === 'none' ? 'checked' : ''}> None</label></span></label>`;
    if (o.zoomOf) return this._sec('Enlarged copy', `<p class="fm-note">Shows what its zoom box covers on “${esc(this.doc.objects.find(q => q.id === this.doc.objects.find(z => z.id === o.zoomOf)?.image)?.name || 'the picture')}”. Move and resize it freely; its height follows the box's shape.</p><div class="fm-btns"><button type="button" class="btn btn-ghost" data-cmd="select:${o.zoomOf}">Select the zoom box</button></div>${range('brightness', 'Brightness', o.brightness ?? 100, 20, 200)}${range('contrast', 'Contrast', o.contrast ?? 100, 20, 200)}`);
    const link = this._linkHtml(o);
    return this._sec('Picture', `${link}
      <p class="fm-note">${esc(a?.name || 'Picture data missing')} · ${a?.mime === 'image/svg+xml' ? 'vector (SVG): sharp at any size' : `${Math.round(px.w)} × ${Math.round(px.h)} px shown · <span class="${dpi < 300 ? 'fm-warn' : ''}" title="Journals usually ask for 300 dpi or more for photos">${Math.round(dpi)} dpi at this size</span>`}</p>
      <div class="fm-btns">
        <button type="button" class="btn btn-ghost" data-cmd="fit:fit" ${p ? '' : 'disabled'} title="${p ? 'Whole picture inside the panel' : 'Put the picture on a panel first'}">Fit panel</button>
        <button type="button" class="btn btn-ghost" data-cmd="fit:fill" ${p ? '' : 'disabled'} title="${p ? 'Cover the panel; the rest is cropped' : 'Put the picture on a panel first'}">Fill panel</button>
        <button type="button" class="btn btn-ghost" data-cmd="crop" title="Or double-click the picture">Crop…</button>
        <button type="button" class="btn btn-ghost" data-cmd="uncrop" ${o.crop.w < 1 || o.crop.h < 1 ? '' : 'disabled'}>Remove crop</button>
        <button type="button" class="btn btn-ghost" data-cmd="natural" title="The size at which it prints at 300 dpi">300 dpi size</button>
        <label class="btn btn-ghost">Replace…<input type="file" data-replace accept="${PICTURE_ACCEPT}" hidden></label>
      </div>
      <div class="fm-row2"><label class="fm-f"><span>Shape</span><select data-k="o.mask">${Object.entries(IMAGE_MASKS).map(([k, l]) => `<option value="${k}" ${o.mask === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>${o.mask === 'rounded' ? `<label class="fm-f"><span>Corner radius (cm)</span><input type="number" data-k="o.radius" value="${fmt(o.radius)}" min="0" step="0.05"></label>` : '<span></span>'}</div>
      ${range('brightness', 'Brightness', o.brightness ?? 100, 20, 200)}${range('contrast', 'Contrast', o.contrast ?? 100, 20, 200)}${range('opacityPct', 'Opacity', Math.round((o.opacity ?? 1) * 100), 0, 100)}
      <div class="fm-row2"><label class="fm-check"><input type="checkbox" data-k="o.gray" ${o.gray ? 'checked' : ''}> Greyscale</label><span></span></div>
      <div class="fm-row2">${colour}<label class="fm-f"><span>Border width (pt)</span><input type="number" data-k="s.width" value="${fmt(o.width)}" min="0" step="0.25"></label></div>
      <h4 class="fm-sub">Scale</h4>
      <div class="fm-row2"><label class="fm-f"><span>One pixel =</span><input type="number" data-k="calib.size" value="${o.calib ? +o.calib.size.toPrecision(5) : ''}" min="0" step="any" placeholder="not set"></label><label class="fm-f"><span>Unit</span><select data-k="calib.unit">${Object.keys(LENGTH_UNITS).map(u => `<option ${(o.calib?.unit || 'nm') === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label></div>
      <div class="fm-btns"><button type="button" class="btn btn-ghost" data-cmd="measure" title="Drag a line along something of known length on the picture">Measure a known distance…</button><button type="button" class="btn btn-ghost" data-cmd="scalebar" ${o.calib ? '' : 'disabled'}>Add scale bar</button><button type="button" class="btn btn-ghost" data-cmd="zoom">Add zoom inset</button></div>
      <p class="fm-note">Text, arrows and lines placed on the picture can be pinned to it (in their settings); scale bars and zoom boxes are pinned automatically.</p>`);
  }
  _scaleBarHtml(o) {
    const img = this.doc.objects.find(q => q.id === o.image);
    return this._sec('Scale bar', `
      ${img?.calib ? `<p class="fm-note">Measured from “${esc(img.name)}”: the bar's length follows the picture when it is resized.</p>` : '<p class="fm-note fm-warn">Its picture is gone or not calibrated, so the length is fixed.</p>'}
      <div class="fm-row2"><label class="fm-f"><span>Length</span><input type="number" data-k="o.length" value="${o.length}" min="0" step="any"></label><label class="fm-f"><span>Unit</span><select data-k="o.unit">${Object.keys(LENGTH_UNITS).map(u => `<option ${o.unit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label></div>
      <div class="fm-row2"><label class="fm-f"><span>Bar thickness (pt)</span><input type="number" data-k="o.thick" value="${o.thick}" min="0.5" step="0.5"></label><label class="fm-f"><span>Colour</span><input type="color" data-k="o.color" value="${esc(o.color)}"></label></div>
      <div class="fm-row2"><label class="fm-f"><span>Label</span><select data-k="o.label">${[['above', 'Above the bar'], ['below', 'Below the bar'], ['none', 'No label']].map(([k, l]) => `<option value="${k}" ${o.label === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="fm-f"><span>Label size (pt)</span><input type="number" data-k="o.size" value="${o.size}" min="4" step="0.5"></label></div>
      <div class="fm-checks"><label><input type="checkbox" data-k="o.bold" ${o.bold ? 'checked' : ''}> Bold label</label><label><input type="checkbox" data-k="o.box" ${o.box ? 'checked' : ''}> Background box</label></div>`);
  }
  _panelsHtml() {
    const d = this.doc, L = { ...LETTER_DEFAULTS, ...d.letters }, n = d.objects.filter(isPanel).length;
    const gap = this.layGap ?? 0.3, margin = this.layMargin ?? 0, W = 46, H = Math.max(18, Math.min(60, W * d.page.h / d.page.w));
    const tile = key => {
      let boxes; try { boxes = layoutBoxes({ w: W, h: H }, key, { gap: 2, margin: 0 }); } catch { boxes = []; }
      return `<button type="button" class="fm-lay" data-cmd="layout:${key}" title="${esc(PANEL_LAYOUTS[key].label)}" aria-label="${esc(PANEL_LAYOUTS[key].label)}"><svg viewBox="-1 -1 ${W + 2} ${H + 2}" width="${W + 2}" height="${H + 2}" aria-hidden="true">${boxes.map(b => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="1.5"/>`).join('')}</svg></button>`;
    };
    const sel = (k, opts, v) => `<select data-k="letters.${k}">${Object.entries(opts).map(([a, b]) => `<option value="${a}" ${String(v) === a ? 'selected' : ''}>${b}</option>`).join('')}</select>`;
    return `<section class="fm-sec" data-sec="panels"><h3>Panels and letters <small>${n ? `${n} panel${n === 1 ? '' : 's'}` : 'none yet'}</small></h3>
      <div class="fm-lays">${Object.keys(PANEL_LAYOUTS).map(tile).join('')}</div>
      <div class="fm-row2"><label class="fm-f"><span>Rows</span><input type="number" data-k="ui.layRows" value="${this.layRows || 2}" min="1" max="12" step="1"></label><label class="fm-f"><span>Columns</span><input type="number" data-k="ui.layCols" value="${this.layCols || 2}" min="1" max="12" step="1"></label></div>
      <div class="fm-row2"><label class="fm-f"><span>Gap (cm)</span><input type="number" data-k="ui.layGap" value="${fmt(gap)}" min="0" step="0.05"></label><label class="fm-f"><span>Margin (cm)</span><input type="number" data-k="ui.layMargin" value="${fmt(margin)}" min="0" step="0.05"></label></div>
      <div class="fm-btns"><button type="button" class="btn btn-ghost" data-cmd="layout:custom">Make rows × columns</button></div>
      <label class="fm-check"><input type="checkbox" data-k="ui.layKeep" ${this.layKeep ? 'checked' : ''}> Keep the panels already on the page</label>
      <h4 class="fm-sub">Letters</h4>
      <div class="fm-checks"><label><input type="checkbox" data-k="letters.show" ${L.show ? 'checked' : ''}> Show letters</label><label><input type="checkbox" data-k="letters.bold" ${L.bold ? 'checked' : ''}> Bold</label><label><input type="checkbox" data-k="letters.italic" ${L.italic ? 'checked' : ''}> Italic</label></div>
      <div class="fm-row2"><label class="fm-f"><span>Style</span>${sel('style', LETTER_STYLES, L.style)}</label><label class="fm-f"><span>Order</span>${sel('order', { rows: 'Across, then down', cols: 'Down, then across' }, L.order)}</label></div>
      <div class="fm-row2"><label class="fm-f"><span>Corner</span>${sel('pos', { tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' }, L.pos)}</label><label class="fm-f"><span>Place</span>${sel('place', { inside: 'Inside the panel', above: 'Above / below', left: 'Beside (outside)' }, L.place)}</label></div>
      <div class="fm-row2"><label class="fm-f"><span>Size (pt)</span><input type="number" data-k="letters.size" value="${fmt(L.size)}" min="4" max="40" step="0.5"></label><label class="fm-f"><span>Colour</span><input type="color" data-k="letters.color" value="${esc(L.color || '#000000')}"></label></div>
      <div class="fm-row2"><label class="fm-f"><span>Offset x (cm)</span><input type="number" data-k="letters.dx" value="${fmt(L.dx)}" min="0" step="0.05"></label><label class="fm-f"><span>Offset y (cm)</span><input type="number" data-k="letters.dy" value="${fmt(L.dy)}" min="0" step="0.05"></label></div>
      <div class="fm-row2"><label class="fm-f"><span>Font</span><select data-k="letters.font"><option value="">Figure font</option>${FIG_FONTS.map(f => `<option ${L.font === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label><label class="fm-f"><span>Caption size (pt)</span><input type="number" data-k="letters.captionSize" value="${fmt(L.captionSize)}" min="4" max="30" step="0.5"></label></div>
      <label class="fm-check"><input type="checkbox" data-k="letters.contents" ${L.contents !== false ? 'checked' : ''}> Shapes on a panel move with it</label>
      <p class="fm-note">Letters follow the reading order and renumber when panels move. Give one panel its own letter in its settings (click its dashed edge or its letter). Draw a single panel with the Panel tool (F).</p>
    </section>`;
  }

  /** A field in the panel changed. done = the change event (commit), else live input. */
  _field(el, done) {
    if (el.dataset.none !== undefined && el.type === 'checkbox') { this._edit(`none:${el.dataset.none}`); const key = el.dataset.none, colour = el.closest('.fm-colour').querySelector('input[type=color]'); this._setStyle(key, el.checked ? 'none' : colour.value); this._changed(false); return; }
    if (el.dataset.pnoneCb !== undefined) { const o = this._one(); if (o?.type !== 'sci' || !done) return; const key2 = el.dataset.pnoneCb; this._edit(`p.${key2}`); o.params = { ...o.params, [key2]: el.checked ? 'none' : el.closest('.fm-colour').querySelector('input[type=color]').value }; this.redraw(); this._save(); return; }
    const k = el.dataset.k; if (!k) return;
    if (el.type === 'range') { const out = el.parentElement.querySelector('output'); if (out) out.textContent = `${Number(el.max) > 1 ? Math.round(el.value) : Math.round(el.value * 100)}%`; }
    if (!done && (el.tagName === 'SELECT' || el.type === 'checkbox')) return;     // those fire change only
    if (done && el.type !== 'checkbox' && el.tagName !== 'SELECT' && el.type !== 'color' && el.type !== 'range' && el.type !== 'number' && el.tagName !== 'TEXTAREA' && el.type !== 'text') return;
    const val = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? Number(el.value) : el.value;
    if (el.type === 'number' && (el.value === '' || !Number.isFinite(val))) return;
    const [scope, key] = k.split('.');
    if (scope === 'ui') { this[key] = val; if (key === 'shapeQuery') { const g = this.container.querySelector('[data-shape-grid]'); if (g) { g.outerHTML = this._shapeGridHtml(); this._drawThumbs(); } } return; }
    if (scope === 'p') {
      const o = this._one(); if (o?.type !== 'sci') return; this._edit(k);
      if (el.dataset.none !== undefined && el.type === 'checkbox') return;
      o.params = { ...o.params, [key]: el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value };
      if (el.matches('[data-pnone]')) { el.removeAttribute('data-pnone'); const cb = el.closest('.fm-colour')?.querySelector('[data-pnone-cb]'); if (cb) cb.checked = false; }
      this.redraw(); this._save(); return;
    }
    if (scope === 'calib') {
      const o = this._one(); if (!isImage(o)) return; this._edit(k);
      if (key === 'size') { if (val > 0) o.calib = { size: val, unit: o.calib?.unit || this.container.querySelector('[data-k="calib.unit"]')?.value || 'nm' }; else o.calib = null; }
      else if (o.calib) o.calib = { ...o.calib, unit: val };
      this.redraw(); this._save(); if (done) this._panel(); return;
    }
    if (k === 'o.pin') { const o = this._one(); if (!o) return; this._edit(k); o.pin = el.checked ? el.dataset.pin : null; this._save(); return; }
    if (k === 'o.opacityPct') { const o = this._one(); if (!o) return; this._edit(k); o.opacity = val / 100; this.redraw(); this._save(); return; }
    if (scope === 'letters') { this._edit(k); this.doc.letters = { ...LETTER_DEFAULTS, ...this.doc.letters, [key]: el.type === 'number' ? Math.max(0, val) : val }; this.redraw(); this._save(); if (done && (el.tagName === 'SELECT' || el.type === 'checkbox')) this._panel(); return; }
    this._edit(k);
    const d = this.doc;
    if (scope === 'page') {
      if (key === 'preset') { const p = PAGE_PRESETS[val]; d.page.preset = val; if (p?.w) { d.page.w = p.w; d.page.h = p.h; } this.fit(); this._changed(); return; }
      if (key === 'w' || key === 'h') { d.page[key] = Math.max(1, Math.min(200, val)); d.page.preset = 'custom'; if (done) this._changed(); else { this.redraw(); this._save(); } return; }
      d.page[key] = val;
    } else if (scope === 'grid' || scope === 'snap') d[scope][key] = key === 'step' ? Math.max(0.05, val) : val;
    else if (scope === 'doc') { d[key] = val; this.measure = textMeasurer(document.createElement('canvas').getContext('2d'), d); }
    else if (scope === 's') { if ((key === 'fill' || key === 'stroke') && el.hasAttribute('data-none')) { el.removeAttribute('data-none'); const cb = el.closest('.fm-colour')?.querySelector('[data-none]'); if (cb) cb.checked = false; } this._setStyle(key, val); }
    else if (scope === 'o') { const o = this._one(); if (!o) return; const before0 = isImage(o) ? bounds(o, this.measure) : null; o[key] = key === 'sides' ? Math.max(3, Math.min(64, Math.round(val))) : key === 'size' ? Math.max(1, val) : val; if (key === 'name') { this._status(); this._save(); return; } if (isImage(o) && (key === 'w' || key === 'h') && val > 0) { const ratio = croppedPx(this.doc, o).w / croppedPx(this.doc, o).h, before = before0; if (key === 'w') o.h = +(val / ratio).toFixed(3); else o.w = +(val * ratio).toFixed(3); followPins(this.doc, o.id, before, bounds(o, this.measure), this.measure); if (done) this._panel(); } if (key === 'square' && val && o.w !== o.h) { const m = Math.min(o.w, o.h), cx = o.x + o.w / 2, cy = o.y + o.h / 2; Object.assign(o, { x: +(cx - m / 2).toFixed(3), y: +(cy - m / 2).toFixed(3), w: m, h: m }); } }
    else if (scope === 'geo') { const o = this._one(); if (!o) return; const b = bounds(o, this.measure); if (key === 'x') moveObject(o, val - b.x, 0); else if (key === 'y') moveObject(o, 0, val - b.y); else scaleObject(o, b, { ...b, [key]: Math.max(0.02, val) }, this.measure); }
    this.redraw(); this._status(); this._bar(); this._save();
    if (done && (el.tagName === 'SELECT' || el.type === 'checkbox') && scope !== 's') this._panel();
  }
  _setStyle(key, val) { this._selObjs().forEach(o => [...walk([o])].filter(q => !isGroup(q) && q.type !== 'text').forEach(q => { q[key] = key === 'width' ? Math.max(0, val) : val; })); }

  _panelClick(e) {
    const b = e.target.closest('[data-cmd]'); if (!b) return;
    const [cmd, arg] = b.dataset.cmd.split(':');
    if (this._extraCmd(cmd, arg)) return;
    if (cmd === 'align') this.align(arg);
    else if (cmd === 'dist') this.distribute(arg);
    else if (cmd === 'order') this.order(arg);
    else if (cmd === 'flip') this.flip(arg);
    else if (cmd === 'rot') this.rotateSel(Number(arg));
    else if (cmd === 'layout') this.applyLayout(arg);
    else if (cmd === 'addshape') this.addShape(arg);
    else if (cmd === 'example') this.addExample(arg);
    else if (cmd === 'mine') this.addMine(Number(arg));
    else if (cmd === 'delmine') { const L = readJSON(MINE, []); const it = L[Number(arg)]; if (it && confirm(`Remove “${it.name}” from My shapes?`)) { L.splice(Number(arg), 1); writeJSON(MINE, L); this._panel(); } }
    else if (cmd === 'fav') { const F = new Set(readJSON(FAVS, [])); if (F.has(arg)) F.delete(arg); else F.add(arg); writeJSON(FAVS, [...F]); this._panel(); }
    else if (cmd === 'shapecat') { this.shapeCat = this.shapeCat === arg ? '' : arg; this._panel(); }
    else if (cmd === 'saveshape') this.saveMyShape();
    else if (cmd === 'elementkey') { const els = this.container.querySelector('#fm-ekey-els')?.value || ''; this.ekeyEls = els; this.addElementKey(parseElementList(els), this.container.querySelector('#fm-ekey-layout')?.value || 'row'); }
    else if (cmd === 'fit') this.fitToPanel(arg);
    else if (cmd === 'unlink') { const o = this._one(); if (!o?.link) return; this._record(); delete o.link; this._changed(); this._toast('Unlinked: sending that graph again adds a new picture.'); }
    else if (cmd === 'crop') { const o = this._one(); if (isImage(o)) this.startCrop(o); }
    else if (cmd === 'uncrop') { const o = this._one(); if (!isImage(o)) return; this._record(); const F = fullBox(o); o.crop = { x: 0, y: 0, w: 1, h: 1 }; Object.assign(o, { x: F.x, y: F.y, w: F.w, h: F.h }); this._changed(); }
    else if (cmd === 'natural') { const o = this._one(); if (!isImage(o)) return; this._record(); const px = croppedPx(this.doc, o), b = bounds(o, this.measure); o.w = +(px.w / 300 * 2.54).toFixed(3); o.h = +(px.h / 300 * 2.54).toFixed(3); followPins(this.doc, o.id, b, bounds(o, this.measure), this.measure); this._changed(); }
    else if (cmd === 'measure') this.startMeasure();
    else if (cmd === 'scalebar') this.addScaleBar();
    else if (cmd === 'zoom') this.addZoomInset();
    else if (cmd === 'select') this.select([arg]);
    else if (cmd === 'merge') { this._record(); const id = mergePanels(this.doc, this.sel); if (id) this.sel = [id]; this._changed(); }
    else if (cmd === 'split') { const o = this._one(); if (!isPanel(o)) return; this._record(); this.sel = splitPanel(this.doc, o.id, this.splitRows || 1, this.splitCols || 2, this.layGap ?? 0.3); this._changed(); }
    else if (cmd === 'group') this.groupSel();
    else if (cmd === 'ungroup') this.ungroupSel();
    else if (cmd === 'copy') this.copy();
    else if (cmd === 'duplicate') this.duplicateSel();
    else if (cmd === 'delete') this.deleteSel();
    else if (cmd === 'lock') { this._record(); const objs = this._selObjs(), to = !objs.every(o => o.locked); objs.forEach(o => { o.locked = to; }); this._changed(); }
    else if (cmd === 'guides') { this._record(); this.doc.guides = []; this._changed(); }
    else if (cmd === 'eye' || cmd === 'lk') { const o = this.doc.objects.find(q => q.id === arg); if (!o) return; this._record(); if (cmd === 'eye') o.hidden = !o.hidden; else o.locked = !o.locked; if (o.hidden || o.locked) this.sel = this.sel.filter(id => id !== o.id); this._changed(); }
    else if (cmd === 'layer') { const id = arg; this.select(e.shiftKey ? (this.sel.includes(id) ? this.sel.filter(i => i !== id) : [...this.sel, id]) : [id]); }
  }

  // ── layers ──────────────────────────────────────────────────────────────
  _layersHtml() {
    const letters = panelLetters(this.doc);
    const row = (o, depth = 0) => {
      const top = depth === 0, kids = isGroup(o) ? o.children.slice().reverse().map(c => row(c, depth + 1)).join('') : '';
      return `<li class="fm-layer${this.sel.includes(o.id) ? ' on' : ''}${o.hidden ? ' off' : ''}" ${top ? `draggable="true" data-id="${o.id}"` : ''} style="--d:${depth}">
        ${top ? `<button type="button" class="fm-lb" data-cmd="eye:${o.id}" title="${o.hidden ? 'Show' : 'Hide'}" aria-label="${o.hidden ? 'Show' : 'Hide'}">${ico(o.hidden ? '<path d="M3 3l18 18M10.6 6.2A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a15 15 0 0 1-3.2 3.7M6.6 6.7C4.3 8.3 3 12 3 12s4 6 9 6a8.6 8.6 0 0 0 4.1-1"/>' : '<path d="M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/>')}</button>
        <button type="button" class="fm-lb" data-cmd="lk:${o.id}" title="${o.locked ? 'Unlock' : 'Lock'}" aria-label="${o.locked ? 'Unlock' : 'Lock'}">${ico(o.locked ? '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>' : '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 7.5-2" opacity=".5"/>')}</button>` : '<span class="fm-lpad"></span>'}
        <span class="fm-ltype" title="${esc(OBJECT_TYPES[o.type] || o.type)}">${TYPE_MARK[o.type] || '•'}</span>
        <span class="fm-lname" ${top ? `data-cmd="layer:${o.id}" data-rename="${o.id}"` : ''} title="${top ? 'Click to select · double-click to rename · drag to reorder' : ''}">${esc(o.name)}${letters?.get(o.id) ? ` <em class="fm-ltag">${esc(letters.get(o.id))}</em>` : ''}</span>
      </li>${kids}`;
    };
    const L = this.doc.objects.slice().reverse();
    return this._sec('Layers <small>top first</small>', L.length ? `<ul class="fm-layers">${L.map(o => row(o)).join('')}</ul><p class="fm-note">Drag to change the order. Objects inside a group move with it; Ungroup to edit them alone.</p>` : '<p class="fm-note">Nothing drawn yet. Pick a tool on the left and draw on the page.</p>');
  }
  _bindLayers(body) {
    let dragId = null;
    body.addEventListener('dragstart', e => { const li = e.target.closest('.fm-layer[data-id]'); if (!li) return; dragId = li.dataset.id; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragId); } catch { /* old browsers */ } li.classList.add('drag'); });
    body.addEventListener('dragend', () => { dragId = null; body.querySelectorAll('.fm-layer').forEach(li => li.classList.remove('drag', 'drop-above', 'drop-below')); });
    body.addEventListener('dragover', e => {
      const li = e.target.closest('.fm-layer[data-id]'); if (!li || !dragId) return; e.preventDefault();
      const r = li.getBoundingClientRect(), above = e.clientY < r.top + r.height / 2;
      body.querySelectorAll('.fm-layer').forEach(x => x.classList.remove('drop-above', 'drop-below')); li.classList.add(above ? 'drop-above' : 'drop-below');
    });
    body.addEventListener('drop', e => {
      const li = e.target.closest('.fm-layer[data-id]'); if (!li || !dragId || li.dataset.id === dragId) return; e.preventDefault();
      const r = li.getBoundingClientRect(), above = e.clientY < r.top + r.height / 2;
      this._record();
      const objs = this.doc.objects, target = objs.findIndex(o => o.id === li.dataset.id), from = objs.findIndex(o => o.id === dragId);
      // the list shows the top object first: "above" in the list = later in the drawing order
      let idx = above ? target + 1 : target; if (from < idx) idx -= 1;
      moveToIndex(this.doc, dragId, idx); this._changed();
    });
    body.addEventListener('dblclick', e => {
      const n = e.target.closest('[data-rename]'); if (!n) return;
      const o = this.doc.objects.find(q => q.id === n.dataset.rename); if (!o) return;
      const inp = document.createElement('input'); inp.type = 'text'; inp.value = o.name; inp.className = 'fm-rename'; n.replaceWith(inp); inp.focus(); inp.select();
      const done = ok => { if (ok && inp.value.trim() && inp.value.trim() !== o.name) { this._record(); o.name = inp.value.trim(); this._save(); } this._panelLater = false; inp.blur(); this._panel(); };
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') done(true); else if (ev.key === 'Escape') done(false); ev.stopPropagation(); });
      inp.addEventListener('blur', () => done(true), { once: true });
    });
    body.addEventListener('focusout', () => { if (this._panelLater) { this._panelLater = false; setTimeout(() => this._panel(), 0); } });
  }

  // ── autosave ────────────────────────────────────────────────────────────
  _save(now = false) {
    clearTimeout(this._saveT);
    const write = () => {
      this.doc.savedAt = Date.now();
      const quick = { ...this.doc, assets: Object.fromEntries(Object.entries(this.doc.assets || {}).map(([k, a]) => [k, { ...a, data: '' }])) };
      try { localStorage.setItem(STORE, serialiseDoc(quick)); } catch { /* storage full or blocked */ }
      if (!this._storeLoading) storeFigure(serialiseDoc(this.doc));   // never overwrite the full copy before it has been read
    };
    if (now) write(); else this._saveT = setTimeout(write, 600);
  }
  _restore() { try { const t = localStorage.getItem(STORE); return t ? parseDoc(t) : null; } catch { return null; } }
}

Object.assign(FigureMakerPage.prototype, fmExtras);
