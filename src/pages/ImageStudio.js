// ─────────────────────────────────────────────────────────────────────────────
// Structure Image Studio — publication figures of crystal structures.
// Model: lib/studioModel.js · 3D: lib/studioRenderer.js · 2D: lib/studioOverlay.js
// Files: lib/imageEncode.js (PNG/JPG with DPI, TIFF).
// ─────────────────────────────────────────────────────────────────────────────

import { openSaveAs } from '../lib/saveAsDialog.js';
import { modelFromCifData, writeStructure } from '../lib/structureFormats.js';
import { addTestButton } from '../lib/uiKit.js';
import JSZip from 'jszip';
import { GIFEncoder, quantize, applyPalette } from '../lib/vendor/gifenc.js';
import {
  STYLES, COLOUR_MAPS, SIZE_PRESETS, createState, normaliseStructure, slabCell, buildDisplayAtoms, findStudioBonds,
  resolveAtom, resolveBond, atomValues, coordinationNumbers, displacements, polyhedraList, directionVector, planeNormal,
  selectWithin, selectLayer, buildTemplate, parseTemplate, applyTemplate, parseProject, History,
  exportPixels, parseValues, pairKey, toCart, atomKey, ballRadius,
} from '../lib/studioModel.js';
import { StudioRenderer, LIGHTS, FINISHES } from '../lib/studioRenderer.js';
import { drawOverlay, STUDIO_FONTS, fontStack } from '../lib/studioOverlay.js';
import { arrangeKey, autoBallSize, defaultKeyStyle, keyElements, keyItem, KEY_CORNERS, KEY_LAYOUTS, KEY_TEXT_POS } from '../lib/elementKey.js';
import { groupAtoms, groupKeys, LEGEND_LAYOUTS, legendEntries, removeGroup, tidyGroups, ungroupAtoms } from '../lib/highlightGroups.js';
import { canvasToFile } from '../lib/imageEncode.js';
import { loadStructure, STRUCTURE_ACCEPT } from '../lib/structureLoader.js';
import { takePendingStructure } from '../lib/structureHandoff.js';
import { cropTransparent } from '../lib/pictureUtils.js';
import { atomColour, storeTemplate } from '../lib/atomColours.js';
import { vestaLook } from '../lib/vestaFile.js';
import { XRD_EXAMPLES } from '../lib/xrdExamples.js';
import { showMessage } from '../lib/notify.js';
import { figureEditBar, sendToFigureMaker } from '../lib/figureHandoff.js';
import { imageStudioTool } from '../lib/assistant/tools/imageStudio.js';

const TEMPLATES_KEY = 'pk-studio-templates-v1';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = s => String(s || 'structure').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'structure';
const AXIS_COLOURS = ['#d62728', '#2ca02c', '#1f77b4'];
const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
const setPath = (obj, path, value) => { const keys = path.split('.'); const last = keys.pop(); keys.reduce((o, k) => (o[k] ??= {}), obj)[last] = value; };
const readTemplates = () => { try { return JSON.parse(localStorage.getItem(TEMPLATES_KEY) || '{}'); } catch { return {}; } };
const writeTemplates = t => { try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(t)); } catch { /* storage unavailable */ } };

export class ImageStudioPage {
  /** ✦ Assistant: what may be changed here, and applying the checked changes. */
  assistantSpec() { return imageStudioTool.spec(this); }
  assistantApply(changes) { return imageStudioTool.apply(this, changes); }
  constructor(container, appState, navigate) {
    this.container = container; this.appState = appState; this.navigate = navigate;
    this.structure = null; this.state = createState(); this.history = new History();
    this.selection = new Set(); this.mode = 'rotate'; this.tab = 'style';
    this.reference = null; this.userValues = null; this.panels = [];
    this.items = []; this.activeId = null; this._nextId = 1; // every opened structure
    this.exportOpt = { preset: 'single', widthCm: 8.3, heightCm: 6.2, dpi: 600, format: 'png', transparent: false, tiff: 'lzw', quality: 0.95 };
    this.figureOpt = { columns: 2, widthCm: 17.1, letters: '(a)', gap: 0.2 };
    this.animOpt = { frames: 60, size: 600, fps: 20, format: 'gif' };
  }

  // ── Layout ──────────────────────────────────────────────────────────────
  render() {
    this.container.innerHTML = `
      <div class="ist">
        <div class="ist-bar">
          <div class="ist-group">
            <label class="ist-btn" title="Open one or more structures (CIF, POSCAR, QE, XSF, XYZ, MOL) or an Image Studio project">
              <input type="file" data-open multiple accept="${STRUCTURE_ACCEPT},.json">Open</label>
          </div>
          <div class="ist-seg" role="group" aria-label="Mouse mode">
            <button type="button" data-mode="rotate" class="on" title="Rotate (R) — drag to rotate, right-drag to pan, wheel to zoom; click an atom to select it">⟲ Rotate</button>
            <button type="button" data-mode="select" title="Select (S) — drag a box to select atoms; Shift adds, Alt removes">⬚ Select</button>
          </div>
          <div class="ist-group">
            <button type="button" class="ist-icon" data-act="undo" title="Undo (Ctrl+Z)">↶</button>
            <button type="button" class="ist-icon" data-act="redo" title="Redo (Ctrl+Shift+Z)">↷</button>
          </div>
          <div class="ist-group" data-needs>
            <span class="ist-lab">View</span>
            <button type="button" class="ist-icon" data-view="a" title="View along a">a</button>
            <button type="button" class="ist-icon" data-view="b" title="View along b">b</button>
            <button type="button" class="ist-icon" data-view="c" title="View along c">c</button>
            <button type="button" class="ist-icon" data-act="fit" title="Fit structure in view">⤢</button>
            <div class="ist-pop-wrap">
              <button type="button" class="ist-btn" data-act="viewmenu" aria-haspopup="true">More ▾</button>
              <div class="ist-pop" data-pop="view" hidden>
                <div class="ist-pop-row"><span>Along [u v w]</span><input type="number" data-uvw="0" value="1"><input type="number" data-uvw="1" value="1"><input type="number" data-uvw="2" value="0"><button type="button" data-act="along">Go</button></div>
                <div class="ist-pop-row"><span>Normal to (h k l)</span><input type="number" data-hkl="0" value="1"><input type="number" data-hkl="1" value="1"><input type="number" data-hkl="2" value="1"><button type="button" data-act="normal">Go</button></div>
                <div class="ist-pop-row"><span>Rotate by</span><input type="number" data-rot value="15" step="5"><span>°</span>
                  <button type="button" data-rotate="x">x</button><button type="button" data-rotate="y">y</button><button type="button" data-rotate="z">z</button><button type="button" data-rotate="-z" title="Rotate the other way">−z</button></div>
                <div class="ist-pop-row"><span>Save view as</span><input type="text" data-viewname placeholder="Top view"><button type="button" data-act="saveview">Save</button></div>
                <div class="ist-views" data-views></div>
              </div>
            </div>
          </div>
          <div class="ist-spacer"></div>
          <button type="button" class="ist-btn primary" data-act="quickexport" data-needs title="Export the image with the settings in the Export tab">Export image</button>
        </div>

        <div class="ist-main">
          <div class="ist-stage" data-stage>
            <div class="ist-gl" data-gl></div>
            <canvas class="ist-overlay" data-overlay></canvas>
            <div class="ist-box" data-box hidden></div>
            <div class="ist-empty" data-empty>
              <label class="ist-drop">
                <input type="file" data-open multiple accept="${STRUCTURE_ACCEPT},.json">
                <b>⬡</b><h3>Open structures</h3>
                <p>One or many CIF, POSCAR, Quantum ESPRESSO, XSF, XYZ or MOL files — or drop them here.<br>Tip: every 3D viewer has an “Image Studio” button that sends its structure here.</p>
              </label>
              <div class="ist-examples">Examples: ${XRD_EXAMPLES.map(e => `<button type="button" data-example="${e.id}">${esc(e.short || e.label)}</button>`).join('')}</div>
            </div>
            <div class="ist-hint" data-hint hidden></div>
            <div class="ist-strip" data-strip hidden></div>
          </div>
          <aside class="ist-panel" data-needs-panel>
            <nav class="ist-tabs" role="tablist">
              ${[['style', 'Atoms'], ['bonds', 'Bonds'], ['scene', 'Scene'], ['annotate', 'Annotate'], ['export', 'Export']].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" class="${k === this.tab ? 'on' : ''}">${l}</button>`).join('')}
            </nav>
            <div class="ist-scroll">
              ${this._tabStyle()}${this._tabBonds()}${this._tabScene()}${this._tabAnnotate()}${this._tabExport()}
            </div>
          </aside>
        </div>
      </div>`;
    this.$ = sel => this.container.querySelector(sel);
    this.$$ = sel => [...this.container.querySelectorAll(sel)];
    this.renderer = new StudioRenderer(this.$('[data-gl]'));
    this.container.studio = this; // handy for automated checks
    this.overlay = this.$('[data-overlay]');
    this.renderer.onRender = () => this._drawOverlay();
    this.renderer.onCameraChange = () => { this._cameraMoved = true; };
    this._bind();
    addTestButton(this.$('.ist-examples'), { files: ['halfc1.cif', 'rutile.cif', 'CeO2.cif'], input: this.$('.ist-bar [data-open]'), where: 'before' });
    this._showTab(this.tab);
    this._syncEmpty();
    const pending = this.appState.pendingStudio, many = this.appState.pendingStudioMany;
    if (many?.length) { this.appState.pendingStudioMany = null; this._addStructures(many.map(m => ({ source: m.source, name: m.name }))); }
    else if (pending) { this.appState.pendingStudio = null; this._addStructures([{ source: pending.source, name: pending.name, orientation: pending.orientation }]); }
    else {
      const handed = takePendingStructure(this.appState, 'image-studio');
      if (handed) handed.text().then(text => this._loadText(handed.name, text));
    }
    this._pictureRequestBar();
  }

  /** Opened from the Free Energy Diagram Studio for a state picture: offer to send the view back. */
  _pictureRequestBar() {
    const req = this.appState?.freeEnergyPictureRequest; if (!req) return;
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const bar = document.createElement('div');
    bar.className = 'ist-return';
    bar.innerHTML = `<span>Picture for the free energy diagram: <b>${esc(req.label)}</b>. Turn and style the structure, then send it back. The background is left transparent and empty space is trimmed.</span>
      <button type="button" class="ist-return-send">Send picture back</button><button type="button" class="ist-return-cancel">Cancel</button>`;
    this.$('.ist')?.prepend(bar);
    bar.querySelector('.ist-return-cancel').addEventListener('click', () => { this.appState.freeEnergyPictureRequest = null; this.navigate?.('free-energy-plotter'); });
    bar.querySelector('.ist-return-send').addEventListener('click', () => {
      if (!this.structure) { showMessage('The structure is still loading.'); return; }
      try {
        const view = this.$('[data-gl]'), aspect = Math.max(0.2, (view?.clientWidth || 4) / (view?.clientHeight || 3));
        const width = 1600, height = Math.round(width / aspect);
        // The orientation marker and scale bar belong to the studio view, not to a picture on a diagram
        const g = this.state.global, keep = { triad: g.triad.show, scale: g.scaleBar.show };
        g.triad.show = false; g.scaleBar.show = false;
        let rendered;
        try { rendered = this._renderCanvas(width, height, true); } finally { g.triad.show = keep.triad; g.scaleBar.show = keep.scale; }
        const canvas = cropTransparent(rendered);
        this.appState.freeEnergyPictureResult = { ...req, src: canvas.toDataURL('image/png') };
        this.appState.freeEnergyPictureRequest = null;
        this.navigate?.('free-energy-plotter');
      } catch (err) { showMessage(err.message); }
    });
  }

  destroy() {
    // Leaving without sending a picture cancels the Free Energy request
    if (this.appState?.freeEnergyPictureRequest && !this.appState.freeEnergyPictureResult) this.appState.freeEnergyPictureRequest = null;
    this._abort?.abort();
    this.renderer?.dispose();
    document.removeEventListener('keydown', this._onKey);
    document.removeEventListener('pointerdown', this._closePops, true);
  }

  // ── Tabs ────────────────────────────────────────────────────────────────
  _tabStyle() {
    return `<section class="ist-tab" data-pane="style">
      <div class="ist-card ist-sel" data-selcard hidden>
        <div class="ist-h"><span data-selcount>0 atoms selected</span><button type="button" class="ist-link" data-act="selnone">Clear</button></div>
        <div class="ist-row"><label>Colour</label><input type="color" data-sel="colour" value="#888888"><button type="button" class="ist-mini" data-selreset="colour" title="Back to element colour">↺</button></div>
        <div class="ist-row"><label>Size</label><input type="range" data-sel="scale" min="0.2" max="2.5" step="0.05" value="1"><output data-selout="scale">1.00×</output></div>
        <div class="ist-row"><label>Style</label><select data-sel="style"><option value="">Same as element</option>${Object.entries(STYLES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="ist-row"><label>Opacity</label><input type="range" data-sel="opacity" min="0.05" max="1" step="0.05" value="1"><output data-selout="opacity">100%</output></div>
        <div class="ist-btns">
          <button type="button" data-act="selhide">Hide</button>
          <button type="button" data-act="selhighlight" title="Make a new highlight group from these atoms, in the next colour">Highlight</button>
          <button type="button" data-act="selunhighlight" hidden>Remove highlight</button>
          <button type="button" data-act="selbondshide">Hide their bonds</button>
          <button type="button" data-act="selbondsshow">Show their bonds</button>
          <button type="button" data-act="selreset">Reset style</button>
        </div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Select</div>
        <div class="ist-btns">
          <button type="button" data-act="selall">All</button><button type="button" data-act="selinvert">Invert</button>
          <button type="button" data-act="selnear">Within <input type="number" data-near value="3" step="0.5" min="0.5"> Å</button>
          <button type="button" data-act="sellayer" title="Atoms at the same height (±0.5 Å) as the selection">Same layer</button>
          <button type="button" data-act="showhidden" title="Show every hidden atom again">Unhide all</button>
        </div>
        <div class="ist-chips" data-elchips></div>
      </div>
      <div class="ist-card" data-groupcard>
        <div class="ist-h">Highlight groups</div>
        <div class="ist-list" data-grouplist></div>
        <div class="ist-row"><label>Legend</label><input type="checkbox" data-g="groupLegend.show" aria-label="Show the legend"><select data-g="groupLegend.layout" aria-label="Legend layout">${Object.entries(LEGEND_LAYOUTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="ist-row"><label>Legend text</label><input type="number" data-g="groupLegend.textSize" min="6" max="60" title="Legend text size"><label class="ist-inline"><input type="checkbox" data-g="groupLegend.bold"> bold</label></div>
        <div class="ist-row"><label>Focus mode</label><input type="checkbox" data-g="focus.on" aria-label="Focus mode"><input type="range" data-g="focus.fade" min="0.05" max="0.8" step="0.05" title="Opacity of the other atoms"></div>
        <p class="ist-note">Focus fades every atom that is in no group. Drag the legend on the picture to move it.</p>
      </div>
      <div class="ist-card">
        <div class="ist-h">All atoms</div>
        <div class="ist-row"><label>Style</label><select data-g="style">${Object.entries(STYLES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="ist-row"><label>Size</label><input type="range" data-g="atomScale" min="0.3" max="2" step="0.05"><output data-gout="atomScale"></output></div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Elements</div>
        <div class="ist-elements" data-elements></div>
      </div>
    </section>`;
  }

  _tabBonds() {
    return `<section class="ist-tab" data-pane="bonds">
      <div class="ist-card">
        <div class="ist-row"><label>Show bonds</label><input type="checkbox" data-g="bondsVisible"></div>
        <div class="ist-row"><label>Width</label><input type="range" data-g="bondRadius" min="0.03" max="0.3" step="0.01"><output data-gout="bondRadius"></output></div>
        <div class="ist-row"><label>Stick width</label><input type="range" data-g="stickRadius" min="0.05" max="0.4" step="0.01"><output data-gout="stickRadius"></output></div>
        <div class="ist-row"><label>Colour</label><select data-g="bondColourMode"><option value="split">Half-and-half (atom colours)</option><option value="single">One colour</option></select><input type="color" data-g="bondColour"></div>
        <div class="ist-row"><label>Bond length ×</label><input type="range" data-g="bondScale" min="0.8" max="1.5" step="0.01"><output data-gout="bondScale"></output></div>
        <p class="ist-note">A bond is drawn when two atoms are closer than (r₁ + r₂) × this factor, or within the maximum set for the pair below.</p>
      </div>
      <div class="ist-card"><div class="ist-h">Pairs</div><div class="ist-pairs" data-pairs></div></div>
    </section>`;
  }

  _tabScene() {
    const opts = (obj, val) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${typeof v === 'string' ? v : v.label}</option>`).join('');
    return `<section class="ist-tab" data-pane="scene">
      <div class="ist-card">
        <div class="ist-h">Look</div>
        <div class="ist-row"><label>Finish</label><select data-g="finish">${opts(FINISHES)}</select></div>
        <div class="ist-row"><label>Lighting</label><select data-g="light">${opts(LIGHTS)}</select></div>
        <div class="ist-row"><label>Soft shadows</label><input type="checkbox" data-g="ao.on"><input type="range" data-g="ao.strength" min="0.2" max="2" step="0.1" title="Strength"></div>
        <div class="ist-row"><label>Outline</label><input type="checkbox" data-g="outline.on"><input type="range" data-g="outline.width" min="0.3" max="3" step="0.1" title="Width"><input type="color" data-g="outline.colour"></div>
        <div class="ist-row"><label>Depth fade</label><input type="range" data-g="depthCue" min="0" max="1" step="0.05"></div>
        <div class="ist-row"><label>Background</label><select data-g="background"><option value="white">White</option><option value="transparent">Transparent</option><option value="black">Black</option><option value="custom">Colour…</option></select><input type="color" data-g="backgroundColour"></div>
        <div class="ist-row"><label>Projection</label><select data-g="projection"><option value="ortho">Orthographic</option><option value="persp">Perspective</option></select><input type="number" data-g="fov" min="5" max="90" step="5" title="Field of view (°)"></div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Cell</div>
        <div class="ist-row"><label>Unit cell</label><input type="checkbox" data-g="cell.show"><input type="color" data-g="cell.colour"><input type="range" data-g="cell.width" min="0.005" max="0.08" step="0.005" title="Line width"></div>
        <div class="ist-row"><label>Dashed</label><input type="checkbox" data-g="cell.dashed"></div>
        <div class="ist-row"><label>Repeat a·b·c</label><input type="number" data-g="repeat.0" min="1" max="12"><input type="number" data-g="repeat.1" min="1" max="12"><input type="number" data-g="repeat.2" min="1" max="12"></div>
        <div class="ist-row"><label>Atoms on cell faces</label><input type="checkbox" data-g="boundary"></div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Cut</div>
        <div class="ist-row"><label>Height z (Å)</label><input type="checkbox" data-g="cut.height.on"><input type="number" data-g="cut.height.min" step="0.5"><input type="number" data-g="cut.height.max" step="0.5"></div>
        <div class="ist-row"><label>Slab (h k l)</label><input type="checkbox" data-g="cut.plane.on"><input type="number" data-g="cut.plane.h"><input type="number" data-g="cut.plane.k"><input type="number" data-g="cut.plane.l"></div>
        <div class="ist-row"><label>Layers · width</label><input type="number" data-g="cut.plane.layers" min="1" max="20" title="Number of layers (repeats along the surface normal)"><input type="number" data-g="cut.plane.n1" min="1" max="20" title="Repeats along the first in-plane vector"><input type="number" data-g="cut.plane.n2" min="1" max="20" title="Repeats along the second in-plane vector"></div>
        <div class="ist-row"><label>Termination</label><input type="range" data-g="cut.plane.shift" min="0" max="0.95" step="0.05" title="Moves the cut through the layer to change which atoms form the surface"></div>
        <p class="ist-note" data-slabinfo>Builds a real slab with flat (h k l) faces, like VESTA or ASE. Termination picks which atomic layer is on top.</p>
      </div>
      <div class="ist-card">
        <div class="ist-h">Polyhedra</div>
        <div class="ist-chips" data-polychips></div>
        <div class="ist-row"><label>Opacity</label><input type="range" data-g="polyhedra.opacity" min="0.1" max="1" step="0.05"></div>
        <div class="ist-row"><label>Edges</label><input type="checkbox" data-g="polyhedra.edges"><label class="ist-inline"><input type="checkbox" data-g="polyhedra.complete"> complete only</label></div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Axes &amp; scale</div>
        <div class="ist-row"><label>Axis triad</label><input type="checkbox" data-g="triad.show"><select data-g="triad.corner"><option value="bl">Bottom left</option><option value="br">Bottom right</option><option value="tl">Top left</option><option value="tr">Top right</option></select><input type="range" data-g="triad.size" min="0.5" max="2" step="0.1"></div>
        <div class="ist-row"><label>Scale bar (Å)</label><input type="checkbox" data-g="scaleBar.show"><input type="number" data-g="scaleBar.length" min="0.5" step="0.5"></div>
      </div>
    </section>`;
  }

  _tabAnnotate() {
    return `<section class="ist-tab" data-pane="annotate">
      <div class="ist-card">
        <div class="ist-h">Labels</div>
        <div class="ist-btns"><button type="button" data-act="labelel">Element</button><button type="button" data-act="labelnum">Element + number</button><button type="button" data-act="labelclear">Remove</button></div>
        <div class="ist-row"><input type="text" data-labeltext placeholder="Custom text for selected atoms"><button type="button" class="ist-mini wide" data-act="labelcustom">Set</button></div>
        <div class="ist-row"><label>Font</label><select data-g="text.font">${Object.entries(STUDIO_FONTS).map(([k, f]) => `<option value="${k}" style="font-family:${f.stack.replace(/"/g, "'")}">${f.label}</option>`).join('')}</select></div>
        <div class="ist-row"><label>Text</label><input type="number" data-g="text.size" min="6" max="40" title="Size"><input type="color" data-g="text.colour"><label class="ist-inline"><input type="checkbox" data-g="text.bold"> bold</label></div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Notes on the image</div>
        <div class="ist-row"><input type="text" data-notetext placeholder="e.g. (a) Pt(111)–OH"><button type="button" class="ist-mini wide" data-act="addnote">Add</button></div>
        <p class="ist-note">Drag a note on the image to move it.</p>
        <div class="ist-list" data-notes></div>
      </div>
      <div class="ist-card" data-keycard>
        <div class="ist-h">Element key (balls + symbols)</div>
        <div class="ist-btns"><button type="button" data-act="keyall" title="One ball + symbol per element, placed as a group">Add all elements</button><button type="button" data-act="keyclear">Remove all</button></div>
        <div class="ist-row"><select data-keyadd aria-label="Element to add"></select><button type="button" class="ist-mini wide" data-act="keyone">Add</button></div>
        <div class="ist-row"><label>Group</label><select data-key="layout">${Object.entries(KEY_LAYOUTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><select data-key="corner">${Object.entries(KEY_CORNERS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="ist-btns"><button type="button" data-act="keyarrange" title="Put every box back into the group (row or column) in the chosen corner">Arrange as group</button></div>
        <div class="ist-row"><label>Text</label><select data-key="textPos">${Object.entries(KEY_TEXT_POS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
        <div class="ist-row"><label>Size · colour</label><input type="number" data-key="textSize" min="6" max="60" title="Text size"><input type="color" data-key="textColour" title="Text colour (empty: the text colour above)"><label class="ist-inline"><input type="checkbox" data-key="bold"> bold</label></div>
        <div class="ist-row"><label>Ball size ×</label><input type="number" data-key="ballScale" min="0.2" max="4" step="0.1" title="Ball size relative to the atoms in the picture"><button type="button" class="ist-mini wide" data-act="keyapply" title="Use these text and ball settings for every box (clears each box's own settings)">Apply to all</button></div>
        <div class="ist-btns"><button type="button" data-act="keymatch" title="Take the ball sizes from the atoms as the picture shows them now (after zooming)">Match atom size</button></div>
        <p class="ist-note">Balls follow the finish, outline and element colours of the structure. Drag a box to move it alone; <b>Shift-drag</b> or the <b>✥</b> handle moves the whole group; <b>Ctrl/⌘-click</b> picks several to drag together; arrow keys nudge the picked boxes (Shift: bigger steps).</p>
        <div class="ist-list" data-keylist></div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Measurements</div>
        <div class="ist-btns"><button type="button" data-act="measure">Add from selection</button></div>
        <p class="ist-note">Select 2 atoms for a distance or 3 for an angle (in click order).</p>
        <div class="ist-list" data-measures></div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Colour by value</div>
        <div class="ist-row"><label>Value</label><select data-g="colourBy.mode"><option value="none">None (element colours)</option><option value="z">Height z</option><option value="cn">Coordination number</option><option value="disp">Displacement from reference</option><option value="values">Values from a file</option></select></div>
        <div class="ist-row"><label>Colours</label><select data-g="colourBy.map">${Object.entries(COLOUR_MAPS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></div>
        <div class="ist-row"><label>Range</label><input type="number" data-gnum="colourBy.min" placeholder="auto" step="any"><input type="number" data-gnum="colourBy.max" placeholder="auto" step="any"></div>
        <div class="ist-row"><label>Colour bar</label><input type="checkbox" data-g="colourBy.bar"><input type="text" data-g="colourBy.label" placeholder="Title, e.g. Bader charge (e)"></div>
        <div class="ist-filerow">
          <label class="ist-file">Load values (one per atom, e.g. Bader charges)<input type="file" data-values accept=".txt,.dat,.csv"></label>
          <div class="ist-pop-wrap">
            <button type="button" class="ist-help" data-act="valueshelp" title="What should the file look like?" aria-label="What should the file look like?">?</button>
            <div class="ist-pop ist-helppop" data-pop="valueshelp" hidden>
              <b>Values file</b>
              <p>A plain text file (.txt, .dat or .csv) with one number per atom. Atom 1 is the first atom in your structure file (after symmetry copies are added).</p>
              <p class="ist-help-h">One number per line, in atom order</p>
<pre># Bader charge (e)
1.52
1.48
-0.76
-0.76</pre>
              <p class="ist-help-h">Or atom number, then the value</p>
<pre>1  Ti  1.52
2  Ti  1.48
3  O  -0.76</pre>
              <p class="ist-help-h">Bader ACF.dat</p>
              <p>Load it as it is; the CHARGE column is used. A heading naming a column <code>charge</code>, <code>value</code> or <code>magmom</code> picks that column in any file.</p>
              <p class="ist-help-foot">Spaces, commas or tabs all work. Lines starting with # are skipped. Atoms you leave out keep their element colour.</p>
            </div>
          </div>
        </div>
        <div class="ist-note" data-valuesinfo></div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Displacement arrows</div>
        <label class="ist-file">Load reference structure (same atom order)<input type="file" data-reference accept="${STRUCTURE_ACCEPT}"></label>
        <div class="ist-note" data-refinfo></div>
        <div class="ist-row"><label>Arrows</label><input type="checkbox" data-g="arrows.on"><input type="color" data-g="arrows.colour"></div>
        <div class="ist-row"><label>Length ×</label><input type="number" data-g="arrows.scale" min="0.1" step="0.5"><input type="range" data-g="arrows.width" min="0.02" max="0.15" step="0.01" title="Width"></div>
      </div>
    </section>`;
  }

  _tabExport() {
    return `<section class="ist-tab" data-pane="export">
      <div class="ist-card">
        <div class="ist-h">Image</div>
        <div class="ist-row"><label>Size</label><select data-x="preset">${Object.entries(SIZE_PRESETS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></div>
        <div class="ist-row"><label>Width × height (cm)</label><input type="number" data-x="widthCm" step="0.1" min="1"><input type="number" data-x="heightCm" step="0.1" min="1"></div>
        <div class="ist-row"><label>Resolution</label><select data-x="dpi"><option value="300">300 dpi</option><option value="600">600 dpi</option><option value="1200">1200 dpi</option></select></div>
        <div class="ist-row"><label>Format</label><select data-x="format"><option value="png">PNG</option><option value="tiff">TIFF</option><option value="jpg">JPG</option></select></div>
        <div class="ist-row" data-only="png tiff"><label>Transparent</label><input type="checkbox" data-x="transparent"></div>
        <div class="ist-row" data-only="tiff"><label>Compression</label><select data-x="tiff"><option value="lzw">LZW (lossless)</option><option value="none">None</option></select></div>
        <div class="ist-row" data-only="jpg"><label>Quality</label><input type="range" data-x="quality" min="0.7" max="1" step="0.01"></div>
        <p class="ist-note" data-pxinfo></p>
        <button type="button" class="ist-btn primary block" data-act="export">Export image</button>
        <button type="button" class="ist-btn block" data-act="tofigure" title="Put this picture (size and resolution above) on the Figure Maker page; send again to update it there">Send to Figure Maker</button>
        <p class="ist-note">The dashed frame on the canvas shows exactly what will be exported. JPG cannot be transparent and slightly blurs sharp edges; prefer PNG or TIFF for journals.</p>
      </div>
      <div class="ist-card">
        <div class="ist-h">Figure panels</div>
        <div class="ist-row"><label>Columns</label><input type="number" data-f="columns" min="1" max="4"></div>
        <div class="ist-row"><label>Total width (cm)</label><input type="number" data-f="widthCm" step="0.1" min="2"></div>
        <div class="ist-row"><label>Letters</label><select data-f="letters"><option value="(a)">(a) (b) (c)</option><option value="a">a b c</option><option value="A">A B C</option><option value="">None</option></select></div>
        <div class="ist-btns"><button type="button" data-act="addpanel">Add current view as a panel</button></div>
        <div class="ist-panels" data-panels></div>
        <button type="button" class="ist-btn block" data-act="exportfigure">Export figure</button>
      </div>
      <div class="ist-card">
        <div class="ist-h">All open structures <span class="ist-count" data-allcount></span></div>
        <p class="ist-note">Every structure in the strip under the picture keeps its own styles and view. Export them all at once with the size and format above.</p>
        <div class="ist-btns">
          <button type="button" data-act="lookall" title="Copy finish, lighting, element colours and sizes, bonds, cell and background to all structures">Use this look for all</button>
          <button type="button" data-act="viewall" title="Give all structures this viewing direction (each is zoomed to fit)">Use this view for all</button>
        </div>
        <button type="button" class="ist-btn block" data-act="exportall">Export all as ZIP</button>
      </div>
      <div class="ist-card">
        <div class="ist-h">Structure file</div>
        <p class="ist-note">Save the structure itself as CIF, POSCAR, QE input, XSF, XYZ or MOL. The window lists what the chosen format cannot keep.</p>
        <div class="ist-btns">
          <button type="button" data-act="saveas">Save this structure as…</button>
          <button type="button" data-act="saveallas" title="Every open structure in one format, as a ZIP">Save all as…</button>
        </div>
      </div>
      <div class="ist-card">
        <div class="ist-h">Rotating animation</div>
        <div class="ist-row"><label>Format</label><select data-a="format"><option value="gif">GIF</option><option value="video">Video (WebM / MP4)</option></select><input type="number" data-a="size" min="200" max="1600" step="50" title="Width in px"></div>
        <div class="ist-row"><label>Frames</label><input type="number" data-a="frames" min="12" max="240" step="12"><label>fps</label><input type="number" data-a="fps" min="5" max="60"></div>
        <button type="button" class="ist-btn block" data-act="animate">Make animation</button>
      </div>
      <div class="ist-card">
        <div class="ist-h">Templates</div>
        <div class="ist-row"><input type="text" data-tplname placeholder="Template name"><button type="button" class="ist-mini wide" data-act="tplsave">Save</button></div>
        <label class="ist-inline"><input type="checkbox" data-tplatoms> include per-atom styles and the camera</label>
        <div class="ist-list" data-templates></div>
        <label class="ist-file">Import template…<input type="file" data-tplimport accept=".json"></label>
      </div>
      <div class="ist-card">
        <div class="ist-h">Project</div>
        <p class="ist-note">Saves the structure, every style, label, view and the camera, so the figure can be reopened and changed later.</p>
        <div class="ist-btns"><button type="button" data-act="saveproject">Save project</button><label class="ist-filebtn">Open project<input type="file" data-openproject accept=".json"></label></div>
      </div>
    </section>`;
  }

  _showTab(tab) {
    this.tab = tab;
    this.$$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.$$('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== tab; });
    this._updateFrame();
  }

  // ── Events ──────────────────────────────────────────────────────────────
  _bind() {
    const root = this.container;
    this._abort?.abort();
    this._abort = new AbortController();
    const signal = this._abort.signal; // the page container is shared, so drop these on destroy
    root.addEventListener('change', e => this._onInput(e, true), { signal });
    root.addEventListener('input', e => this._onInput(e, false), { signal });
    root.addEventListener('click', e => this._onClick(e), { signal });
    const stage = this.$('[data-stage]');
    ['dragenter', 'dragover'].forEach(t => stage.addEventListener(t, e => { e.preventDefault(); stage.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(t => stage.addEventListener(t, () => stage.classList.remove('over')));
    stage.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) this._openFiles([...e.dataTransfer.files]); });
    this._bindPointer();
    this._bindKey();
    this._bindGroups();
    this._onKey = e => {
      if (!this.container.isConnected || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (this._keySel?.size && /^Arrow(Left|Right|Up|Down)$/.test(e.key)) { e.preventDefault(); this._keyNudge(e.key, e.shiftKey); return; }
      if (e.key === 'Escape' && this._keySel?.size) { this._keySel.clear(); this._renderKey(); this._redraw(); return; }
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) this._redo(); else this._undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this._redo(); }
      else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); this._select(this.atoms.map((_, i) => i)); }
      else if (e.key === 'Escape') this._select([]);
      else if (e.key === 'r' || e.key === 'R') this._setMode('rotate');
      else if (e.key === 's' || e.key === 'S') this._setMode('select');
      else if ((e.key === 'h' || e.key === 'H') && this.selection.size) this._styleSelection({ hidden: true });
    };
    document.addEventListener('keydown', this._onKey);
    this._closePops = e => { if (!e.target.closest('.ist-pop-wrap')) this.$$('[data-pop]').forEach(p => { p.hidden = true; }); };
    document.addEventListener('pointerdown', this._closePops, true);
  }

  _onInput(e, committed) {
    const el = e.target;
    const val = () => (el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? Number(el.value) : el.value);
    if (el.matches('[data-open]') && committed) { if (el.files.length) this._openFiles([...el.files]); el.value = ''; return; }
    if (el.matches('[data-g]')) {
      const path = el.dataset.g, v = val();
      if ((el.type === 'number') && !Number.isFinite(v)) return;
      if (el.type === 'text' && !committed) { setPath(this.state.global, path, v); this._redrawSoon(); return; }
      if (el.type === 'range' && !committed) { setPath(this.state.global, path, v); this._out(path); this._rebuildSoon(); return; }
      if (!committed && el.type !== 'color') return;
      setPath(this.state.global, path, v); this._out(path);
      if (path === 'background' && v === 'transparent') { this.exportOpt.transparent = true; this._syncExport(); }
      this._rebuildSoon(committed); return;
    }
    if (el.matches('[data-gnum]') && committed) { const n = el.value === '' ? null : Number(el.value); setPath(this.state.global, el.dataset.gnum, Number.isFinite(n) ? n : null); this._rebuildSoon(true); return; }
    if (el.matches('[data-sel]')) { this._onSelectionInput(el, committed); return; }
    if (el.matches('[data-el]')) { this._onElementInput(el, committed); return; }
    if (el.matches('[data-pair]')) { this._onPairInput(el, committed); return; }
    if (el.matches('[data-x]') && committed) { this._onExportInput(el); return; }
    if (el.matches('[data-f]') && committed) { this.figureOpt[el.dataset.f] = el.type === 'number' ? Number(el.value) : el.value; return; }
    if (el.matches('[data-a]') && committed) { this.animOpt[el.dataset.a] = el.type === 'number' ? Number(el.value) : el.value; return; }
    if (!committed) return;
    if (el.matches('[data-values]') && el.files[0]) { this._loadValues(el.files[0]); el.value = ''; }
    else if (el.matches('[data-reference]') && el.files[0]) { this._loadReference(el.files[0]); el.value = ''; }
    else if (el.matches('[data-tplimport]') && el.files[0]) { this._importTemplate(el.files[0]); el.value = ''; }
    else if (el.matches('[data-openproject]') && el.files[0]) { this._openFiles([el.files[0]]); el.value = ''; }
  }

  _onClick(e) {
    const close = e.target.closest('[data-closeitem]');
    if (close) { e.preventDefault(); this._closeItem(Number(close.dataset.closeitem)); return; }
    const t = e.target.closest('button, [data-tab], [data-mode], [data-view], [data-example], [data-item]');
    if (!t || t.disabled) return;
    if (t.dataset.tab) { this._showTab(t.dataset.tab); return; }
    if (t.dataset.mode) { this._setMode(t.dataset.mode); return; }
    if (t.dataset.example) { const ex = XRD_EXAMPLES.find(x => x.id === t.dataset.example); this._loadText(`${ex.id}.cif`, ex.cif); return; }
    if (t.dataset.view) { this._viewAxis(t.dataset.view); this._fit(); return; }
    if (t.dataset.rotate) { const deg = Number(this.$('[data-rot]').value) || 15; const axis = t.dataset.rotate.replace('-', ''); this.renderer.rotateScreen(axis, t.dataset.rotate.startsWith('-') ? -deg : deg); return; }
    if (t.dataset.elchip) { this._select(this.atoms.map((a, i) => (a.el === t.dataset.elchip ? i : -1)).filter(i => i >= 0), e.shiftKey ? 'add' : 'set'); return; }
    if (t.dataset.polychip) { const els = new Set(this.state.global.polyhedra.elements); if (els.has(t.dataset.polychip)) els.delete(t.dataset.polychip); else els.add(t.dataset.polychip); this.state.global.polyhedra.elements = [...els]; this._rebuildSoon(true); this._renderChips(); return; }
    if (t.dataset.selreset) { this._styleSelection({ [t.dataset.selreset]: undefined }); return; }
    if (t.dataset.elvis) { const el = t.dataset.elvis; const s = (this.state.elements[el] ||= {}); s.hidden = !s.hidden; this._rebuildSoon(true); this._renderElements(); return; }
    if (t.dataset.pairvis) { const s = (this.state.pairs[t.dataset.pairvis] ||= {}); s.hidden = !s.hidden; this._rebuildSoon(true); this._renderPairs(); return; }
    if (t.dataset.delnote !== undefined) { this.state.annotations.texts.splice(Number(t.dataset.delnote), 1); this._commit(); this._renderNotes(); this._redraw(); return; }
    if (t.dataset.delmeasure !== undefined) { this.state.annotations.measures.splice(Number(t.dataset.delmeasure), 1); this._commit(); this._renderMeasures(); this._redraw(); return; }
    if (t.dataset.useview !== undefined) { this.renderer.setCamera(this.state.views[Number(t.dataset.useview)].camera); return; }
    if (t.dataset.delview !== undefined) { this.state.views.splice(Number(t.dataset.delview), 1); this._renderViews(); return; }
    if (t.dataset.tplapply) { this._applyTemplate(readTemplates()[t.dataset.tplapply]); return; }
    if (t.dataset.tpldl) { this._download(`${slug(t.dataset.tpldl)}.pkstyle.json`, JSON.stringify(readTemplates()[t.dataset.tpldl], null, 2), 'application/json'); return; }
    if (t.dataset.tpldel) { const all = readTemplates(); delete all[t.dataset.tpldel]; writeTemplates(all); this._renderTemplates(); return; }
    if (t.dataset.delpanel !== undefined) { this.panels.splice(Number(t.dataset.delpanel), 1); this._renderPanels(); return; }
    if (t.dataset.uppanel !== undefined) { const i = Number(t.dataset.uppanel); if (i > 0) [this.panels[i - 1], this.panels[i]] = [this.panels[i], this.panels[i - 1]]; this._renderPanels(); return; }
    if (t.dataset.item) { if (Number(t.dataset.item) !== this.activeId) this._activate(Number(t.dataset.item)); return; }
    const act = t.dataset.act; if (!act) return;
    const actions = {
      undo: () => this._undo(), redo: () => this._redo(),
      fit: () => this._fit(), viewmenu: () => { const p = this.$('[data-pop="view"]'); p.hidden = !p.hidden; },
      valueshelp: () => {
        const p = this.$('[data-pop="valueshelp"]'); p.hidden = !p.hidden; if (p.hidden) return;
        // float beside the panel, kept inside the window (the panel scrolls and would clip it)
        Object.assign(p.style, { left: '0px', top: '0px' });
        const b = this.$('[data-act="valueshelp"]').getBoundingClientRect(), r = p.getBoundingClientRect(); // r: where (0,0) really lands
        const left = Math.max(8, b.left - r.width - 10), top = Math.min(Math.max(8, b.top - r.height / 2), window.innerHeight - r.height - 8);
        Object.assign(p.style, { left: `${left - r.left}px`, top: `${top - r.top}px` });
      },
      along: () => { this._viewDirection('uvw'); this._fit(); }, normal: () => { this._viewDirection('hkl'); this._fit(); },
      saveview: () => { const name = this.$('[data-viewname]').value.trim() || `View ${this.state.views.length + 1}`; this.state.views.push({ name, camera: this.renderer.getCamera() }); this.$('[data-viewname]').value = ''; this._renderViews(); },
      selnone: () => this._select([]), selall: () => this._select(this.atoms.map((_, i) => i)),
      selinvert: () => this._select(this.atoms.map((_, i) => i).filter(i => !this.selection.has(i))),
      selnear: () => this._select([...selectWithin(this.atoms, this.selection, Number(this.$('[data-near]').value) || 3)]),
      sellayer: () => this._select([...selectLayer(this.atoms, this.selection)]),
      showhidden: () => { Object.values(this.state.atoms).forEach(o => { delete o.hidden; }); Object.values(this.state.elements).forEach(o => { delete o.hidden; }); this._rebuildSoon(true); this._renderElements(); },
      selhide: () => this._styleSelection({ hidden: true }),
      selhighlight: () => { const g = groupAtoms(this.state, this._selectedKeys()); this._groupsChanged(); this._showGroup(g?.id); }, selunhighlight: () => { ungroupAtoms(this.state, this._selectedKeys()); this._groupsChanged(); },
      selbondshide: () => this._selectionBonds(true), selbondsshow: () => this._selectionBonds(false),
      selreset: () => { [...this.selection].forEach(i => { delete this.state.atoms[this.atoms[i].key]; }); this._rebuildSoon(true); },
      labelel: () => this._label(i => this.atoms[i].el), labelnum: () => this._label(i => `${this.atoms[i].el}${this.atoms[i].base + 1}`),
      labelclear: () => this._label(() => undefined), labelcustom: () => { const v = this.$('[data-labeltext]').value; if (v) this._label(() => v); },
      keyall: () => this._keyAddAll(), keyone: () => this._keyAdd(this.$('[data-keyadd]').value), keyclear: () => { this._key().length = 0; this._keySel?.clear(); this._keyChanged(); },
      keyarrange: () => this._keyArrange(), keymatch: () => { this._keyMatchAtoms(); this._keyChanged(); }, keyapply: () => { this._key().forEach(it => Object.assign(it, { size: null, textColour: '', textSize: null, bold: null, textPos: '' })); this._keyChanged(); },
      addnote: () => { const text = this.$('[data-notetext]').value.trim(); if (!text) return; this.state.annotations.texts.push({ text, x: 0.04, y: 0.07 + 0.06 * (this.state.annotations.texts.length % 10) }); this.$('[data-notetext]').value = ''; this._commit(); this._renderNotes(); this._redraw(); },
      measure: () => this._addMeasure(),
      export: () => this._exportImage(), quickexport: () => this._exportImage(), tofigure: () => this._sendToFigure(),
      addpanel: () => this._addPanel(), exportfigure: () => this._exportFigure(),
      exportall: () => this._exportAll(), saveas: () => this._saveAs(false), saveallas: () => this._saveAs(true), lookall: () => this._lookForAll(), viewall: () => this._viewForAll(),
      animate: () => this._animate(),
      tplsave: () => this._saveTemplate(), saveproject: () => this._saveProject(),
    };
    actions[act]?.();
  }

  _setMode(mode) {
    this.mode = mode;
    this.$$('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    this.renderer.controls.enabled = mode === 'rotate';
    this.$('[data-stage]').classList.toggle('selecting', mode === 'select');
    this._hint();
  }

  // ── Pointer: picking, box select, dragging notes ─────────────────────────
  _bindPointer() {
    const stage = this.$('[data-stage]'), box = this.$('[data-box]');
    let start = null, noteDrag = null, keyDrag = null, legendDrag = null;
    stage.addEventListener('pointerdown', e => {
      if (!this.structure || e.button !== 0 || e.target.closest('.ist-empty')) return;
      const r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const handle = this._keyHandle;
      if (handle && x >= handle.x && x <= handle.x + handle.s && y >= handle.y && y <= handle.y + handle.s) {
        keyDrag = { list: this._key().map((_, i) => i), x, y }; this.renderer.controls.enabled = false; stage.setPointerCapture(e.pointerId); return;
      }
      const keyHit = (this._keyHits || []).slice().reverse().find(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
      if (keyHit) {
        const sel = (this._keySel ||= new Set());
        if (e.ctrlKey || e.metaKey) { if (sel.has(keyHit.i)) sel.delete(keyHit.i); else sel.add(keyHit.i); this._keySelected = keyHit.i; this._renderKey(); this._redraw(); return; }
        let list;
        if (e.shiftKey) list = this._key().map((_, i) => i);                 // Shift-drag: the whole group
        else if (sel.has(keyHit.i) && sel.size > 1) list = [...sel];         // drag the selected boxes together
        else { sel.clear(); sel.add(keyHit.i); list = [keyHit.i]; }          // one box
        keyDrag = { list, x, y }; this.renderer.controls.enabled = false; stage.setPointerCapture(e.pointerId); this._keySelected = keyHit.i; this._renderKey(); return;
      }
      const L = this._legendBox;
      if (L && x >= L.x0 && x <= L.x1 && y >= L.y0 && y <= L.y1) {
        const f = this.frameRect; legendDrag = { dx: x - L.x0, dy: y - L.y0, w: (L.x1 - L.x0) / f.w, h: (L.y1 - L.y0) / f.h };
        this.renderer.controls.enabled = false; stage.setPointerCapture(e.pointerId); return;
      }
      const note = this._noteAt(x, y);
      if (note !== null) { noteDrag = { index: note, x, y }; this.renderer.controls.enabled = false; stage.setPointerCapture(e.pointerId); return; }
      start = { x, y, cx: e.clientX, cy: e.clientY, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey };
      if (this.mode === 'select') stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', e => {
      const r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (keyDrag) { this._keyMove(keyDrag.list, (x - keyDrag.x) / this.frameRect.w, (y - keyDrag.y) / this.frameRect.h); keyDrag.x = x; keyDrag.y = y; this._redraw(); return; }
      if (legendDrag) {
        const f = this.frameRect, d = legendDrag, inside = (v, size) => +Math.max(0, Math.min(1 - size, v)).toFixed(4);
        Object.assign(this.state.global.groupLegend, { x: inside((x - d.dx - f.x) / f.w, d.w), y: inside((y - d.dy - f.y) / f.h, d.h) }); this._redraw(); return;
      }
      // show the group handle while the pointer is over the key
      const near = this._keyBounds && x >= this._keyBounds.x0 - 24 && x <= this._keyBounds.x1 + 12 && y >= this._keyBounds.y0 - 24 && y <= this._keyBounds.y1 + 12;
      if (near !== Boolean(this._keyHover)) { this._keyHover = near; this._redraw(); }
      if (noteDrag) {
        const f = this.frameRect, n = this.state.annotations.texts[noteDrag.index];
        n.x = Math.max(0, Math.min(1, n.x + (x - noteDrag.x) / f.w)); n.y = Math.max(0, Math.min(1, n.y + (y - noteDrag.y) / f.h));
        noteDrag.x = x; noteDrag.y = y; this._redraw(); return;
      }
      if (!start || this.mode !== 'select') return;
      Object.assign(box.style, { left: `${Math.min(start.x, x)}px`, top: `${Math.min(start.y, y)}px`, width: `${Math.abs(x - start.x)}px`, height: `${Math.abs(y - start.y)}px` });
      box.hidden = Math.hypot(x - start.x, y - start.y) < 4;
    });
    stage.addEventListener('pointerup', e => {
      if (keyDrag) { keyDrag = null; this.renderer.controls.enabled = this.mode === 'rotate'; this._commit(); return; }
      if (legendDrag) { legendDrag = null; this.renderer.controls.enabled = this.mode === 'rotate'; this._commit(); return; }
      if (noteDrag) { noteDrag = null; this.renderer.controls.enabled = this.mode === 'rotate'; this._commit(); return; }
      if (!start) return;
      const r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const moved = Math.hypot(e.clientX - start.cx, e.clientY - start.cy);
      const how = start.alt ? 'remove' : start.shift ? 'add' : start.ctrl ? 'toggle' : 'set';
      if (moved < 4 && this._keySel?.size) { this._keySel.clear(); this._renderKey(); this._redraw(); }
      if (moved < 4) {
        const hit = this.renderer.pick(e.clientX, e.clientY);
        if (hit !== null) this._select([hit], how === 'set' && this.selection.has(hit) && this.selection.size === 1 ? 'set' : how);
        else if (how === 'set') this._select([]);
      } else if (this.mode === 'select') {
        const x0 = Math.min(start.x, x), x1 = Math.max(start.x, x), y0 = Math.min(start.y, y), y1 = Math.max(start.y, y);
        const hits = this.atoms.map((a, i) => [a, i]).filter(([a, i]) => {
          if (this.looks[i].hidden) return false;
          const p = this.renderer.project([a.x, a.y, a.z]);
          return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
        }).map(([, i]) => i);
        this._select(hits, how);
      }
      box.hidden = true; start = null;
    });
  }

  _noteAt(x, y) {
    const boxes = this._noteBoxes || [];
    for (let i = boxes.length - 1; i >= 0; i--) { const b = boxes[i]; if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return i; }
    return null;
  }

  // ── Loading & the list of open structures ──────────────────────────────
  async _openFiles(files) {
    const list = [];
    for (const file of files) {
      try {
        const text = await file.text();
        if (/\.json$/i.test(file.name)) {
          let data; try { data = JSON.parse(text); } catch { throw new Error('This JSON file is not readable.'); }
          if (data?.format === 'padarthkhoj-image-template') this._applyTemplate(data);
          else this._openProject(data);
          continue;
        }
        const { cifData, model } = loadStructure(file.name, text);
        const entry = { structure: normaliseStructure(cifData, file.name.replace(/\.[^.]+$/, '')), model };
        if (model.vesta) { entry.vesta = vestaLook(model.vesta, ballRadius); entry.siteIndex = (model.cifData?.atoms || []).map(a => a.sourceSiteIndex); entry.orientation = entry.vesta.orientation; }
        list.push(entry);
      } catch (err) { showMessage(`${file.name}: ${err.message}`); }
    }
    if (list.length) this._addStructures(list);
  }

  /** A VESTA figure's look: element colours and relative sizes, site colours, bond rules (VESTA's own values). */
  _applyVestaLook(state, entry) {
    const L = entry.vesta, sites = entry.model?.vesta?.sites || [];
    for (const [el, v] of Object.entries(L.elements)) state.elements[el] = { ...(state.elements[el] || {}), colour: v.colour, scale: v.scale };
    for (const [key, rule] of Object.entries(L.pairs)) state.pairs[key] = { ...(state.pairs[key] || {}), ...rule };
    (entry.siteIndex || []).forEach((si, i) => { const c = L.siteColours[sites[si]?.label]; if (c) state.atoms[atomKey(i)] = { ...(state.atoms[atomKey(i)] || {}), colour: c }; });
    const els = Object.keys(L.colours);
    showMessage(`Opened with the VESTA figure’s look: colours and sizes of ${els.join(', ')}${Object.keys(L.pairs).length ? ', its bond lengths' : ''}${L.orientation ? ' and its view' : ''}.`, 'info', {
      action: { label: 'Save these colours as a template', run: () => {
        const name = prompt('Name of the colour template (used by every 3D viewer):', `VESTA ${entry.structure.name}`.slice(0, 60)); if (!name) return;
        try { storeTemplate({ name, colours: L.colours }); showMessage(`Saved the colour template “${name}”. Apply it from any viewer's colour settings (or in Image Studio › Templates).`, 'info'); } catch (err) { showMessage(err.message); }
      } },
    });
  }

  _loadText(name, text) {
    try { const { cifData, model } = loadStructure(name, text); this._addStructures([{ structure: normaliseStructure(cifData, name.replace(/\.[^.]+$/, '')), model }]); }
    catch (err) { showMessage(`${name}: ${err.message}`); }
  }

  /** Add structures ({ structure } or { source, name }); the first new one is shown. */
  _addStructures(entries) {
    const look = this.structure ? JSON.parse(JSON.stringify({ global: this.state.global, elements: this.state.elements, pairs: this.state.pairs })) : null;
    const added = [];
    entries.forEach(entry => {
      try {
        const structure = entry.structure || normaliseStructure(entry.source, entry.name || 'structure');
        const state = createState();
        if (look) Object.assign(state, JSON.parse(JSON.stringify(look))); // new structures start with the current look
        if (entry.vesta) this._applyVestaLook(state, entry);
        const item = { id: this._nextId++, structure, model: entry.model || null, state, camera: null, orientation: entry.orientation || null, history: new History(), reference: null, userValues: null, thumb: null };
        this.items.push(item); added.push(item);
      } catch (err) { showMessage(`${entry.name || 'structure'}: ${err.message}`); }
    });
    if (!added.length) return;
    this._activate(added[0].id);
    if (added.length > 1) this._makeThumbs(added.slice(1));
  }

  /** Save the open structure (or all of them) as a structure file in another format. */
  _saveAs(all) {
    this._saveActive();
    const list = all ? this.items : this.items.filter(i => i.id === this.activeId);
    if (!list.length) { showMessage('Open a structure first.', 'warning'); return; }
    openSaveAs(list.map(i => ({ name: i.structure.name, model: i.model || modelFromCifData(i.structure) })), { title: all ? 'Save all structures as' : `Save ${list[0].structure.name} as`, zipName: 'structures' });
  }

  _saveActive() {
    const item = this.items.find(i => i.id === this.activeId);
    if (!item || !this.structure) return;
    Object.assign(item, { state: this.state, camera: this.renderer.getCamera(), history: this.history, reference: this.reference, userValues: this.userValues });
  }

  /** Load an item into the editor (structure, styles, camera, undo history). */
  _load(item) {
    this.structure = item.structure; this.state = item.state; this.history = item.history;
    this.reference = item.reference; this.userValues = item.userValues;
    this.selection = new Set(); this._shapeKey = null; this._slabKey = null; this._slabCache = null;
    this._rebuild();
    if (item.camera) this.renderer.setCamera(item.camera);
    else {
      this.renderer.frame(this.bounds);
      if (item.orientation?.dir) this.renderer.lookAlong(item.orientation.dir, item.orientation.up);
      else if (this.structure.mat) this._viewDefault();
      this._fit();
    }
  }

  _activate(id) {
    const item = this.items.find(i => i.id === id); if (!item) return;
    this._saveActive();
    this.activeId = id;
    this._load(item);
    this._syncEmpty(); this._syncAll();
    if (!this.history.canUndo && !this.history.past.length) this._commit();
    this._updateUndo();
    this._thumbSoon();
  }

  /** Run fn with another item loaded, then restore the active one exactly. */
  async _withItem(item, fn) {
    this._saveActive();
    this._load(item);
    let result;
    try { result = fn(); } // rendering is synchronous, so nothing else can run in between
    finally {
      item.camera = this.renderer.getCamera();
      const active = this.items.find(i => i.id === this.activeId);
      if (active) this._load(active);
    }
    return result;
  }

  async _makeThumbs(items) {
    for (const item of items) {
      if (!this.items.includes(item)) continue;
      await this._withItem(item, () => { item.thumb = this._thumb(); });
      this._renderStrip();
      await new Promise(r => setTimeout(r));
    }
  }

  _thumb() {
    try { return thumbnail(this._renderCanvas(240, Math.round(240 / this._exportAspect()), false, this.heightFactor, false), 120); }
    catch { return null; }
  }
  _thumbSoon() {
    clearTimeout(this._thumbTimer);
    this._thumbTimer = setTimeout(() => {
      const item = this.items.find(i => i.id === this.activeId);
      if (item && this.items.length > 1) { item.thumb = this._thumb(); this._renderStrip(); }
    }, 700);
  }

  _renderStrip() {
    const strip = this.$('[data-strip]'); if (!strip) return;
    strip.hidden = this.items.length < 2;
    this.$('[data-stage]').classList.toggle('has-strip', this.items.length > 1);
    const count = this.$('[data-allcount]'); if (count) count.textContent = this.items.length ? `(${this.items.length})` : '';
    strip.innerHTML = this.items.map((item, i) => `
      <button type="button" class="ist-thumb ${item.id === this.activeId ? 'on' : ''}" data-item="${item.id}" title="${esc(item.structure.name)} — click to edit">
        ${item.thumb ? `<img src="${item.thumb}" alt="">` : '<span class="ist-thumb-wait">…</span>'}
        <span class="ist-thumb-name">${i + 1}. ${esc(item.structure.name)}</span>
        <span class="ist-thumb-x" data-closeitem="${item.id}" role="button" aria-label="Close ${esc(item.structure.name)}" title="Close">✕</span>
      </button>`).join('')
      + `<label class="ist-thumb add" title="Open more structures"><input type="file" data-open multiple accept="${STRUCTURE_ACCEPT},.json"><b>＋</b><span class="ist-thumb-name">Add</span></label>`;
  }

  _closeItem(id) {
    const index = this.items.findIndex(i => i.id === id); if (index < 0) return;
    this.items.splice(index, 1);
    if (id === this.activeId) {
      this.activeId = null;
      const next = this.items[Math.min(index, this.items.length - 1)];
      if (next) this._activate(next.id);
      else { this.structure = null; this.atoms = null; this.renderer.build({ atoms: [], looks: [], bonds: [], centre: [0, 0, 0], cell: null }); this._syncEmpty(); this._drawOverlay(); }
    }
    this._renderStrip();
  }

  _lookForAll() {
    const look = JSON.parse(JSON.stringify({ global: this.state.global, elements: this.state.elements, pairs: this.state.pairs }));
    this.items.forEach(item => { if (item.id !== this.activeId) { Object.assign(item.state, JSON.parse(JSON.stringify(look))); item.thumb = null; } });
    this._makeThumbs(this.items.filter(i => i.id !== this.activeId));
    showMessage(`Applied this look to ${this.items.length - 1} other structure${this.items.length > 2 ? 's' : ''}.`, 'success');
  }

  _viewForAll() {
    const o = this.renderer.orientation();
    this.items.forEach(item => { if (item.id !== this.activeId) { item.camera = null; item.orientation = { dir: o.dir, up: o.up }; item.thumb = null; } });
    this._makeThumbs(this.items.filter(i => i.id !== this.activeId));
    showMessage('All structures now use this viewing direction.', 'success');
  }

  _viewDefault() {
    // A slightly tilted view down c, like VESTA's default.
    this.renderer.lookAlong(directionVector(this.structure.mat, [0, 0, 1]).map(v => -v), directionVector(this.structure.mat, [0, 1, 0]));
    this.renderer.rotateScreen('x', -60); this.renderer.rotateScreen('y', 20);
  }

  _syncEmpty() {
    const has = Boolean(this.structure);
    this.$('[data-empty]').hidden = has;
    this.$$('[data-needs]').forEach(el => el.classList.toggle('ist-off', !has));
    this.$('.ist-panel').classList.toggle('ist-off', !has);
    this._hint();
  }

  // ── Build ───────────────────────────────────────────────────────────────
  _rebuildSoon(commit = false) {
    if (commit) this._commitSoon = true;
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = null; this._rebuild(); if (this._commitSoon) { this._commitSoon = false; this._commit(); } });
  }
  _redrawSoon() { if (this._raf2) return; this._raf2 = requestAnimationFrame(() => { this._raf2 = null; this._redraw(); }); }

  _rebuild() {
    if (!this.structure) return;
    tidyGroups(this.state);
    const g = this.state.global, keys = new Set([...this.selection].map(i => this.atoms?.[i]?.key));
    const view = this._viewStructure();
    this.view = view;
    this.atoms = buildDisplayAtoms(view.structure, g, { repeat: view.repeat, boundaryAxes: view.boundaryAxes });
    this.bonds = findStudioBonds(this.atoms, g, this.state.pairs);
    const sources = { reference: this.reference, userValues: this.userValues, pairs: this.state.pairs };
    this.values = g.colourBy.mode !== 'none' ? atomValues(g.colourBy.mode, view.structure, this.atoms, this.bonds, g, sources) : null;
    this.looks = this.atoms.map(a => resolveAtom(a, this.state, this.values));
    this.selection = new Set(this.atoms.map((a, i) => (keys.has(a.key) ? i : -1)).filter(i => i >= 0));
    // centre & radius
    const xs = this.atoms.map(a => a.x), ys = this.atoms.map(a => a.y), zs = this.atoms.map(a => a.z);
    const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    if (view.structure.mat && g.cell.show) {
      const m = view.structure.mat, rep = view.repeat.map(v => Math.max(1, Math.round(v) || 1));
      const mid = toCart(m, rep.map(v => v / 2)); centre.splice(0, 3, ...mid);
    }
    this.centre = centre;
    this.bounds = Math.max(...this.atoms.map(a => Math.hypot(a.x - centre[0], a.y - centre[1], a.z - centre[2]))) + 1.5;
    const bondItems = this.bonds.map(b => ({ ...b, look: resolveBond(b, this.atoms, this.looks, this.state) })).filter(b => b.look);
    let cell = null;
    if (view.structure.mat && g.cell.show) {
      const rep = view.repeat.map(v => Math.max(1, Math.round(v) || 1)), m = view.structure.mat;
      const P = f => toCart(m, [f[0] * rep[0], f[1] * rep[1], f[2] * rep[2]]);
      const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
      const edges = [[0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 4], [2, 6], [3, 5], [3, 6], [4, 7], [5, 7], [6, 7]].map(([i, j]) => [P(C[i]), P(C[j])]);
      cell = { edges, colour: this._onDark() && g.cell.colour === '#333333' ? '#c8ced6' : g.cell.colour, width: g.cell.width, dashed: g.cell.dashed };
    }
    let polyhedra = [];
    if (g.polyhedra.elements.length) {
      const cn = view.structure.mat ? coordinationNumbers(view.structure, g, this.state.pairs) : null;
      polyhedra = polyhedraList(this.atoms, this.bonds, this.looks, g, cn).map(p => ({
        points: [p.centre, ...p.ligands].slice(1).map(i => [this.atoms[i].x, this.atoms[i].y, this.atoms[i].z]),
        colour: this.looks[p.centre].colour, opacity: g.polyhedra.opacity, edges: g.polyhedra.edges,
      }));
    }
    let arrows = [];
    if (g.arrows.on && this.reference) {
      const d = displacements(this.structure, this.reference);
      if (d) arrows = this.atoms.filter((a, i) => !this.looks[i].hidden).map(a => {
        const v = d[a.base], len = Math.hypot(...v);
        if (len < 0.02) return null;
        return { from: [a.x, a.y, a.z], to: [a.x + v[0] * g.arrows.scale, a.y + v[1] * g.arrows.scale, a.z + v[2] * g.arrows.scale], colour: g.arrows.colour, width: g.arrows.width };
      }).filter(Boolean);
    }
    this.renderer.setAppearance(g);
    this.renderer.build({ atoms: this.atoms, looks: this.looks, bonds: bondItems, centre, cell, polyhedra, arrows });
    // Re-fit when the set of atoms changes shape (supercell, cut, slab), keeping the viewing direction.
    const shapeKey = JSON.stringify([this.structure.name, this.structure.atoms.length, view.repeat, g.boundary, g.cut]);
    if (this._shapeKey && shapeKey !== this._shapeKey) {
      const slabKey = view.slab ? view.slab.hkl.join(',') : '';
      this.renderer.frame(this.bounds);
      if (view.slab && slabKey !== this._slabKey) this._viewSlabSide();
      this._fit();
      this._slabKey = slabKey;
    }
    this._shapeKey = shapeKey;
    const info = this.$('[data-slabinfo]');
    if (info) info.textContent = view.error ? view.error
      : view.slab ? `Surface cell: a′ = [${view.slab.inPlane[0].join(' ')}], b′ = [${view.slab.inPlane[1].join(' ')}], stacking [${view.slab.stack.join(' ')}] · layer spacing ${view.slab.layerSpacing.toFixed(3)} Å · ${view.structure.atoms.length} atoms per layer cell · thickness ≈ ${(view.slab.layerSpacing * view.repeat[2]).toFixed(1)} Å`
        : 'Builds a real slab with flat (h k l) faces, like VESTA or ASE. Termination picks which atomic layer is on top.';
    this._updateSelectionCard();
    if (this._groupSign() !== this._groupShown) this._renderGroups();
    this._updateFrame();
  }

  /** The structure actually drawn: the crystal, or a slab cell built from it. */
  _viewStructure() {
    const g = this.state.global, p = g.cut.plane;
    if (p.on && this.structure.mat) {
      try {
        const key = JSON.stringify([this.structure.name, this.structure.atoms.length, p.h, p.k, p.l, p.shift]);
        if (this._slabCache?.key !== key) this._slabCache = { key, structure: slabCell(this.structure, [p.h, p.k, p.l], p.shift) };
        const st = this._slabCache.structure;
        return { structure: st, slab: st.slab, repeat: [p.n1, p.n2, p.layers], boundaryAxes: [0, 1] };
      } catch (err) {
        return { structure: this.structure, repeat: g.repeat, boundaryAxes: [0, 1, 2], error: err.message };
      }
    }
    return { structure: this.structure, repeat: g.repeat, boundaryAxes: [0, 1, 2] };
  }

  /** Zoom to the visible atoms inside the export frame. */
  _fit() {
    if (!this.atoms) return;
    this._updateFrame();
    const pts = this.atoms.map((a, i) => (this.looks[i].hidden ? null : [a.x, a.y, a.z, this.looks[i].radius])).filter(Boolean);
    this.renderer.fitPoints(pts, this._exportAspect(), this.heightFactor || 1);
  }

  /** Side view of a slab: surface horizontal, looking along the first in-plane vector. */
  _viewSlabSide() {
    const st = this.view.structure, n = this.view.slab.normal;
    const a = directionVector(st.mat, [1, 0, 0]);
    this.renderer.lookAlong(a.map(v => -v), n);
  }

  // ── Selection & styling ─────────────────────────────────────────────────
  _select(indices, how = 'set') {
    const next = how === 'set' ? new Set() : new Set(this.selection);
    indices.forEach(i => { if (how === 'remove') next.delete(i); else if (how === 'toggle' && next.has(i)) next.delete(i); else next.add(i); });
    this.selection = next;
    this._selOrder = how === 'set' ? [...next] : [...(this._selOrder || []).filter(i => next.has(i)), ...indices.filter(i => next.has(i) && !(this._selOrder || []).includes(i))];
    this._updateSelectionCard();
    this._redraw();
    if (next.size && this.tab !== 'style' && this.tab !== 'annotate' && this.tab !== 'bonds') this._showTab('style');
  }

  _styleSelection(patch) {
    if (!this.selection.size) return;
    [...this.selection].forEach(i => {
      const key = this.atoms[i].key, o = (this.state.atoms[key] ||= {});
      Object.entries(patch).forEach(([k, v]) => { if (v === undefined || v === '') delete o[k]; else o[k] = v; });
      if (!Object.keys(o).length) delete this.state.atoms[key];
    });
    if (patch.hidden) this.selection.clear();
    this._rebuildSoon(true);
  }

  _onSelectionInput(el, committed) {
    const k = el.dataset.sel;
    const v = el.type === 'range' ? Number(el.value) : el.value;
    if (k === 'scale') this.$('[data-selout="scale"]').textContent = `${Number(v).toFixed(2)}×`;
    if (k === 'opacity') this.$('[data-selout="opacity"]').textContent = `${Math.round(v * 100)}%`;
    if (!committed && el.type !== 'range' && el.type !== 'color') return;
    [...this.selection].forEach(i => {
      const key = this.atoms[i].key, o = (this.state.atoms[key] ||= {});
      if (v === '' || (k === 'scale' && v === 1) || (k === 'opacity' && v === 1)) delete o[k]; else o[k] = v;
    });
    this._rebuildSoon(committed);
  }

  _selectionBonds(hide) {
    const sel = new Set([...this.selection].map(i => this.atoms[i].key));
    this.bonds.forEach(b => {
      if (!sel.has(this.atoms[b.a].key) && !sel.has(this.atoms[b.b].key)) return;
      if (hide) this.state.bonds[b.key] = { ...(this.state.bonds[b.key] || {}), hidden: true };
      else if (this.state.bonds[b.key]) { delete this.state.bonds[b.key].hidden; if (!Object.keys(this.state.bonds[b.key]).length) delete this.state.bonds[b.key]; }
    });
    this._rebuildSoon(true);
  }

  _label(fn) {
    if (!this.selection.size) { showMessage('Select atoms to label first.', 'warning'); return; }
    [...this.selection].forEach(i => {
      const key = this.atoms[i].key, o = (this.state.atoms[key] ||= {}), v = fn(i);
      if (v === undefined) delete o.label; else o.label = v;
      if (!Object.keys(o).length) delete this.state.atoms[key];
    });
    this._rebuildSoon(true);
  }

  _addMeasure() {
    const order = (this._selOrder || []).filter(i => this.selection.has(i));
    const list = order.length === this.selection.size ? order : [...this.selection];
    if (list.length !== 2 && list.length !== 3) { showMessage('Select exactly 2 atoms (distance) or 3 atoms (angle).', 'warning'); return; }
    this.state.annotations.measures.push({ keys: list.map(i => this.atoms[i].key) });
    this._commit(); this._renderMeasures(); this._redraw();
  }

  _measureText(points) {
    if (points.length === 2) return `${Math.hypot(...points[0].map((v, k) => v - points[1][k])).toFixed(2)} Å`;
    const u = points[0].map((v, k) => v - points[1][k]), w = points[2].map((v, k) => v - points[1][k]);
    const cos = (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (Math.hypot(...u) * Math.hypot(...w));
    return `${(Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI).toFixed(1)}°`;
  }

  // ── Camera ──────────────────────────────────────────────────────────────
  _viewAxis(axis) {
    if (!this.structure.mat) { this.renderer.lookAlong(axis === 'a' ? [-1, 0, 0] : axis === 'b' ? [0, -1, 0] : [0, 0, -1]); return; }
    const uvw = axis === 'a' ? [1, 0, 0] : axis === 'b' ? [0, 1, 0] : [0, 0, 1];
    const up = axis === 'c' ? [0, 1, 0] : [0, 0, 1];
    this.renderer.lookAlong(directionVector(this.structure.mat, uvw).map(v => -v), directionVector(this.structure.mat, up));
  }
  _viewDirection(kind) {
    if (!this.structure.mat) { showMessage('This structure has no unit cell.', 'warning'); return; }
    const v = [0, 1, 2].map(i => Number(this.$(`[data-${kind}="${i}"]`).value) || 0);
    if (!v.some(Boolean)) return;
    const d = kind === 'uvw' ? directionVector(this.structure.mat, v) : planeNormal(this.structure.mat, v);
    this.renderer.lookAlong(d.map(x => -x));
  }

  // ── Overlay ─────────────────────────────────────────────────────────────
  _redraw() { this._drawOverlay(); }

  _updateFrame() {
    const stage = this.$('[data-stage]'); if (!stage) return;
    const { width, height } = stage.getBoundingClientRect();
    const aspect = this._exportAspect(), va = width / height;
    const fw = aspect <= va ? height * aspect : width, fh = aspect <= va ? height : width / aspect;
    this.frameRect = { x: (width - fw) / 2, y: (height - fh) / 2, w: fw, h: fh };
    this.heightFactor = Math.min(1, va / aspect);
    this._drawOverlay();
  }
  _exportAspect() { return Math.max(0.1, this.exportOpt.widthCm / this.exportOpt.heightCm); }

  _overlayItems(project, rect, pxPerA) {
    const g = this.state.global;
    const labels = [];
    this.atoms?.forEach((a, i) => { const l = this.looks[i]; if (l.label && !l.hidden) labels.push({ pos: [a.x, a.y, a.z], text: l.label }); });
    const byKey = new Map(this.atoms.map((a, i) => [a.key, i]));
    const measures = this.state.annotations.measures.map(m => {
      const idx = m.keys.map(k => byKey.get(k)); if (idx.some(i => i === undefined)) return null;
      const points = idx.map(i => [this.atoms[i].x, this.atoms[i].y, this.atoms[i].z]);
      return { points, text: this._measureText(points) };
    }).filter(Boolean);
    let triad = null;
    if (g.triad.show && this.structure.mat) {
      triad = { corner: g.triad.corner, size: g.triad.size, axes: ['a', 'b', 'c'].map((lab, k) => {
        const [dx, dy] = this.renderer.screenAxis(directionVector(this.structure.mat, [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0]));
        return { dx, dy, label: lab, colour: AXIS_COLOURS[k] };
      }) };
    }
    const dark = this._onDark();
    const text = dark && g.text.colour === '#111111' ? { ...g.text, colour: '#f2f4f7' } : g.text;
    const elementKey = this._keyOverlay(rect, pxPerA);
    return {
      project, text, labels, measures, notes: this.state.annotations.texts, triad, elementKey, groupLegend: this._legendOverlay(),
      scaleBar: g.scaleBar.show && pxPerA ? { length: g.scaleBar.length, pxPerA } : null,
      colourBar: this.values && g.colourBy.bar ? { map: g.colourBy.map, min: this.values.min, max: this.values.max, label: g.colourBy.label } : null,
      darkBackground: dark,
    };
  }

  /** Default dark lines/text switch to light ones on a dark background. */
  _onDark() { const g = this.state.global; return g.background === 'black' || (g.background === 'custom' && isDark(g.backgroundColour)); }

  _drawOverlay() {
    const c = this.overlay; if (!c || !this.renderer) return;
    const { width, height } = this.renderer;
    if (!width) return;
    const pr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(width * pr) || c.height !== Math.round(height * pr)) { c.width = Math.round(width * pr); c.height = Math.round(height * pr); c.style.width = `${width}px`; c.style.height = `${height}px`; }
    const ctx = c.getContext('2d'); ctx.setTransform(pr, 0, 0, pr, 0, 0); ctx.clearRect(0, 0, width, height);
    if (!this.structure || !this.atoms) return;
    const rect = this.frameRect || { x: 0, y: 0, w: width, h: height };
    const pxPerA = this.renderer.pixelsPerAngstrom(height);
    const project = p => this.renderer.project(p);
    const drawn = drawOverlay(ctx, rect, this._overlayItems(project, rect, pxPerA));
    this._keyHits = drawn?.keyHits || []; this._legendBox = drawn?.legendBox || null;
    this._drawKeyGuides(ctx);
    // note hit boxes (approximate, screen only)
    const s = rect.w / 1000, size = (this.state.global.text.size || 14) * 1.2 * s;
    ctx.font = `${this.state.global.text.bold ? 'bold ' : ''}${size}px ${fontStack(this.state.global.text.font)}`;
    this._noteBoxes = this.state.annotations.texts.map(n => {
      const x = rect.x + n.x * rect.w, y = rect.y + n.y * rect.h, w = ctx.measureText(n.text).width;
      return { x0: x - 4, x1: x + w + 4, y0: y - size, y1: y + size };
    });
    // frame guide (screen only)
    ctx.save();
    ctx.fillStyle = 'rgba(120,130,140,0.12)';
    ctx.fillRect(0, 0, width, rect.y); ctx.fillRect(0, rect.y + rect.h, width, height - rect.y - rect.h);
    ctx.fillRect(0, rect.y, rect.x, rect.h); ctx.fillRect(rect.x + rect.w, rect.y, width - rect.x - rect.w, rect.h);
    ctx.setLineDash([5, 4]); ctx.strokeStyle = 'rgba(120,130,140,0.7)'; ctx.lineWidth = 1;
    ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);
    ctx.restore();
    // selection rings (screen only)
    if (this.selection.size) {
      ctx.save(); ctx.strokeStyle = '#2f81f7'; ctx.lineWidth = 2; ctx.setLineDash([]);
      const ppa = pxPerA || 30;
      this.selection.forEach(i => {
        const a = this.atoms[i]; if (!a || this.looks[i].hidden) return;
        const p = this.renderer.project([a.x, a.y, a.z]);
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(6, this.looks[i].radius * ppa + 4), 0, Math.PI * 2); ctx.stroke();
      });
      ctx.restore();
    }
  }

  _hint() {
    const el = this.$('[data-hint]'); if (!el) return;
    el.hidden = !this.structure;
    const n = this.selection.size;
    el.textContent = `${n ? `${n} selected · ` : ''}${this.mode === 'select' ? 'Drag a box to select · Shift adds · Alt removes' : 'Drag to rotate · right-drag to pan · scroll to zoom · click atoms to select (Shift adds)'}`;
  }

  // ── Panel sync ──────────────────────────────────────────────────────────
  _syncAll() {
    this.$$('[data-g]').forEach(el => {
      const v = getPath(this.state.global, el.dataset.g);
      if (el.type === 'checkbox') el.checked = Boolean(v); else if (v !== undefined && v !== null) el.value = v;
      this._out(el.dataset.g);
    });
    this.$$('[data-gnum]').forEach(el => { const v = getPath(this.state.global, el.dataset.gnum); el.value = Number.isFinite(v) ? v : ''; });
    this._syncExport();
    this.$$('[data-f]').forEach(el => { el.value = this.figureOpt[el.dataset.f]; });
    this.$$('[data-a]').forEach(el => { el.value = this.animOpt[el.dataset.a]; });
    this._renderElements(); this._renderPairs(); this._renderChips(); this._renderNotes(); this._renderMeasures(); this._renderKey(); this._renderGroups();
    this._renderViews(); this._renderTemplates(); this._renderPanels(); this._renderStrip(); this._updateSelectionCard();
    this.$('[data-refinfo]').textContent = this.reference ? `Reference: ${this.reference.name} (${this.reference.atoms.length} atoms)` : 'No reference loaded.';
    this.$('[data-valuesinfo]').textContent = this._valuesInfo();
  }

  _out(path) {
    const out = this.$(`[data-gout="${path}"]`); if (!out) return;
    const v = getPath(this.state.global, path);
    out.textContent = path === 'atomScale' || path === 'bondScale' ? `${Number(v).toFixed(2)}×` : `${Number(v).toFixed(2)} Å`;
  }

  _updateSelectionCard() {
    const card = this.$('[data-selcard]'); if (!card) return;
    const n = this.selection.size;
    card.hidden = !n;
    this._hint();
    if (!n) return;
    const lit = this._selectedKeys().some(key => this.state.atoms[key]?.highlight);
    this.$('[data-act="selunhighlight"]').hidden = !lit;
    this.$('[data-selcount]').textContent = `${n} atom${n > 1 ? 's' : ''} selected`;
    const first = [...this.selection][0], o = this.state.atoms[this.atoms[first]?.key] || {};
    this.$('[data-sel="colour"]').value = toHex(this.looks[first]?.colour || '#888888');
    this.$('[data-sel="scale"]').value = o.scale ?? 1; this.$('[data-selout="scale"]').textContent = `${Number(o.scale ?? 1).toFixed(2)}×`;
    this.$('[data-sel="style"]').value = o.style || '';
    this.$('[data-sel="opacity"]').value = o.opacity ?? 1; this.$('[data-selout="opacity"]').textContent = `${Math.round((o.opacity ?? 1) * 100)}%`;
  }

  _elementsPresent() { return this.structure ? [...new Set(this.structure.atoms.map(a => a.el))].sort() : []; }

  _renderChips() {
    const els = this._elementsPresent(), poly = new Set(this.state.global.polyhedra.elements);
    const chip = (attr, el, on = false) => `<button type="button" data-${attr}="${el}" class="${on ? 'on' : ''}"><i style="background:${esc(this.state.elements[el]?.colour || atomColour(el))}"></i>${el}</button>`;
    this.$('[data-elchips]').innerHTML = `<span class="ist-note">Select all:</span>${els.map(el => chip('elchip', el)).join('')}`;
    this.$('[data-polychips]').innerHTML = `<span class="ist-note">Centres:</span>${els.map(el => chip('polychip', el, poly.has(el))).join('')}`;
  }

  _renderElements() {
    const box = this.$('[data-elements]'); if (!box) return;
    box.innerHTML = this._elementsPresent().map(el => {
      const s = this.state.elements[el] || {};
      return `<div class="ist-el ${s.hidden ? 'off' : ''}">
        <input type="color" data-el="${el}" data-elk="colour" value="${esc(toHex(s.colour || atomColour(el)))}" aria-label="${el} colour">
        <b>${el}</b>
        <input type="range" data-el="${el}" data-elk="scale" min="0.3" max="2.5" step="0.05" value="${s.scale ?? 1}" title="Size">
        <select data-el="${el}" data-elk="style"><option value="">Default</option>${Object.entries(STYLES).map(([k, v]) => `<option value="${k}" ${s.style === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button type="button" class="ist-eye" data-elvis="${el}" title="${s.hidden ? 'Show' : 'Hide'} ${el}">${s.hidden ? '◌' : '●'}</button>
      </div>`;
    }).join('');
  }

  _onElementInput(el, committed) {
    const e = el.dataset.el, k = el.dataset.elk, s = (this.state.elements[e] ||= {});
    const v = el.type === 'range' ? Number(el.value) : el.value;
    if (!committed && el.type !== 'range' && el.type !== 'color') return;
    if (v === '' || (k === 'scale' && v === 1)) delete s[k]; else s[k] = v;
    this._rebuildSoon(committed);
    if (committed && k === 'colour') this._renderChips();
  }

  _renderPairs() {
    const box = this.$('[data-pairs]'); if (!box) return;
    const els = this._elementsPresent(), pairs = [];
    els.forEach((a, i) => els.slice(i).forEach(b => pairs.push(pairKey(a, b))));
    const present = new Set((this.bonds || []).map(b => pairKey(this.atoms[b.a].el, this.atoms[b.b].el)));
    box.innerHTML = pairs.filter(p => present.has(p) || this.state.pairs[p]).map(p => {
      const s = this.state.pairs[p] || {};
      return `<div class="ist-pair ${s.hidden ? 'off' : ''}">
        <button type="button" class="ist-eye" data-pairvis="${p}" title="${s.hidden ? 'Show' : 'Hide'} these bonds">${s.hidden ? '◌' : '●'}</button>
        <b>${p.replace('|', '–')}</b>
        <input type="color" data-pair="${p}" data-pk="colour" value="${esc(s.colour || '#9aa3ab')}" title="Colour (applies when set)">
        <button type="button" class="ist-mini" data-pairreset="${p}" title="Use atom colours">↺</button>
        <input type="number" data-pair="${p}" data-pk="max" value="${s.max ?? ''}" placeholder="max Å" step="0.05" min="0.5" title="Maximum bond length (Å)">
      </div>`;
    }).join('') || '<p class="ist-note">No bonds found.</p>';
    box.querySelectorAll('[data-pairreset]').forEach(b => b.addEventListener('click', () => { const s = this.state.pairs[b.dataset.pairreset]; if (s) delete s.colour; this._rebuildSoon(true); this._renderPairs(); }));
  }

  _onPairInput(el, committed) {
    const p = el.dataset.pair, k = el.dataset.pk, s = (this.state.pairs[p] ||= {});
    if (k === 'max') { if (!committed) return; const v = Number(el.value); if (el.value === '' || !(v > 0)) delete s.max; else s.max = v; this._rebuildSoon(true); setTimeout(() => this._renderPairs(), 50); return; }
    s[k] = el.value; this._rebuildSoon(committed);
  }

  // ── Element key: ball + symbol boxes ───────────────────────────────────
  _key() { const a = this.state.annotations; if (!Array.isArray(a.key)) a.key = []; return a.key; }
  _keyStyle() { const g = this.state.global; g.elementKey = { ...defaultKeyStyle(), ...(g.elementKey || {}) }; return g.elementKey; }
  /** Colour and ball radius (frame units) of each element as the atoms in the picture show them. */
  _keyLook(el) { const i = (this.atoms || []).findIndex((a, k) => a.el === el && !this.looks[k].hidden); return { colour: this.state.elements[el]?.colour || atomColour(el), radiusA: i >= 0 ? this.looks[i].radius : null }; }
  /**
   * Ball radius in frame units. A hand-set size wins; otherwise the atoms' size taken once (when added, arranged
   * or "Match atom size") and kept, so zooming the structure does not change the key.
   */
  _keyRadius(item, pxPerA, frameW) {
    if (item.size) return Number(item.size);
    if (!(item.autoSize > 0)) item.autoSize = +autoBallSize(this._keyLook(item.el).radiusA, pxPerA ?? this.renderer?.pixelsPerAngstrom(this.renderer.height), frameW ?? this.frameRect?.w).toFixed(2);
    return item.autoSize * (this._keyStyle().ballScale || 1);
  }
  /** Take the ball sizes from the atoms as the picture shows them now. */
  _keyMatchAtoms() { this._key().forEach(it => { delete it.autoSize; this._keyRadius(it); }); }
  _keyOverlay(rect, pxPerA) {
    const items = this._key(); if (!items.length) return null;
    const g = this.state.global;
    return { items, style: this._keyStyle(), env: { colourOf: el => this._keyLook(el).colour, radiusOf: it => this._keyRadius(it, pxPerA, rect.w), finish: g.finish, outline: g.outline } };
  }
  _keyAdd(el, arrange = false) {
    if (!el) return;
    const items = this._key(), n = items.length, st = this._keyStyle();
    const it = keyItem(el, { x: st.layout === 'column' ? 0.06 : 0.06 + 0.09 * n, y: st.layout === 'column' ? 0.08 + 0.07 * n : 0.08 });
    items.push(it); if (arrange) this._keyArrange(false); this._keyChanged();
  }
  _keyAddAll() {
    const els = keyElements((this.atoms || []).filter((a, i) => !this.looks[i].hidden).map(a => a.el));
    const have = new Set(this._key().map(it => it.el));
    els.filter(el => !have.has(el)).forEach(el => this._key().push(keyItem(el)));
    this._keyArrange(false); this._keyChanged();
  }
  _keyArrange(commit = true) {
    this._keyMatchAtoms();
    const f = this.frameRect || { w: 1000, h: 750 };
    arrangeKey(this._key(), this._keyStyle(), f.w / f.h, it => this._keyRadius(it));
    if (commit) this._keyChanged();
  }
  _keyChanged() { this._commit(); this._renderKey(); this._redraw(); }
  /** Move boxes by a fraction of the frame; the group keeps its shape and stays inside the frame. */
  _keyMove(list, dx, dy) {
    const items = list.map(i => this._key()[i]).filter(Boolean); if (!items.length) return;
    const minX = Math.min(...items.map(it => it.x)), maxX = Math.max(...items.map(it => it.x)), minY = Math.min(...items.map(it => it.y)), maxY = Math.max(...items.map(it => it.y));
    dx = Math.max(-minX, Math.min(1 - maxX, dx)); dy = Math.max(-minY, Math.min(1 - maxY, dy));
    items.forEach(it => { it.x = +(it.x + dx).toFixed(5); it.y = +(it.y + dy).toFixed(5); });
  }
  /** Arrow keys move the selected boxes by 0.2 % of the frame (2 % with Shift). */
  _keyNudge(key, big) {
    const step = big ? 0.02 : 0.002, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
    this._keyMove([...this._keySel], d[0], d[1]); this._redraw();
    clearTimeout(this._nudgeTimer); this._nudgeTimer = setTimeout(() => this._commit(), 400);
  }
  /** Screen only: dashed outlines around selected boxes and the ✥ handle that moves the whole group. */
  _drawKeyGuides(ctx) {
    const hits = this._keyHits || []; this._keyHandle = null; this._keyBounds = null;
    if (!hits.length) return;
    const b = { x0: Math.min(...hits.map(h => h.x0)), y0: Math.min(...hits.map(h => h.y0)), x1: Math.max(...hits.map(h => h.x1)), y1: Math.max(...hits.map(h => h.y1)) };
    this._keyBounds = b;
    ctx.save(); ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.strokeStyle = '#2f81f7';
    hits.filter(h => this._keySel?.has(h.i)).forEach(h => ctx.strokeRect(h.x0 + 0.5, h.y0 + 0.5, h.x1 - h.x0, h.y1 - h.y0));
    if (this._keyHover) {
      const sz = 16, hx = b.x0 - sz - 4, hy = b.y0 - sz - 4;
      this._keyHandle = { x: hx, y: hy, s: sz };
      ctx.globalAlpha = 0.55; ctx.strokeStyle = '#2f81f7'; ctx.strokeRect(b.x0 - 2.5, b.y0 - 2.5, b.x1 - b.x0 + 5, b.y1 - b.y0 + 5);
      ctx.globalAlpha = 1; ctx.setLineDash([]); ctx.fillStyle = '#2f81f7'; ctx.beginPath(); ctx.roundRect?.(hx, hy, sz, sz, 3); if (!ctx.roundRect) ctx.rect(hx, hy, sz, sz); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 12px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('✥', hx + sz / 2, hy + sz / 2 + 0.5);
    }
    ctx.restore();
  }
  _renderKey() {
    const host = this.$('[data-keylist]'); if (!host) return;
    const st = this._keyStyle(), card = this.$('[data-keycard]');
    card.querySelectorAll('[data-key]').forEach(el => { const v = st[el.dataset.key]; if (el.type === 'checkbox') el.checked = Boolean(v); else el.value = v ?? ''; if (el.dataset.key === 'textColour' && !v) el.value = this.state.global.text.colour || '#111111'; });
    const els = keyElements([...(this.atoms || []).map(a => a.el), ...this._key().map(it => it.el)]);
    const add = this.$('[data-keyadd]'); const keep = add.value; add.innerHTML = els.map(el => `<option value="${esc(el)}">${esc(el)}</option>`).join('') + '<option value="__other">Other element…</option>'; if (els.includes(keep)) add.value = keep;
    host.innerHTML = this._key().map((it, i) => `<div class="ist-key ${this._keySel?.has(i) ? 'on' : ''}" data-keyi="${i}">
        <span class="ist-key-ball" style="background:${esc(it.colour || this._keyLook(it.el).colour)}"></span>
        <input type="text" data-ki="text" value="${esc(it.text)}" title="Text (symbol)" aria-label="Text">
        <input type="number" data-ki="size" value="${it.size ?? ''}" placeholder="${Math.round(this._keyRadius(it.size ? { ...it, size: null } : it))}" min="3" max="80" title="Ball radius (empty: from the atoms)" aria-label="Ball size">
        <input type="color" data-ki="colour" value="${esc(toHex(it.colour || this._keyLook(it.el).colour))}" title="Ball colour (follows the element until you change it)">
        <input type="number" data-ki="textSize" value="${it.textSize ?? ''}" placeholder="${st.textSize}" min="6" max="60" title="Text size (empty: as for all)" aria-label="Text size">
        <input type="color" data-ki="textColour" value="${esc(toHex(it.textColour || st.textColour || this.state.global.text.colour || '#111111'))}" title="Text colour">
        <select data-ki="textPos" title="Text position"><option value="">as all</option>${Object.entries(KEY_TEXT_POS).map(([k, v]) => `<option value="${k}" ${it.textPos === k ? 'selected' : ''}>${v.replace(' the ball', '')}</option>`).join('')}</select>
        ${it.colour ? '<button type="button" class="ist-mini" data-kireset title="Follow the element colour again">↺</button>' : ''}<button type="button" class="ist-x" data-kidel title="Remove">✕</button>
      </div>`).join('') || '<p class="ist-note">No element key yet.</p>';
  }
  _bindKey() {
    const card = this.$('[data-keycard]'); if (!card) return;
    card.addEventListener('change', e => {
      const t = e.target, st = this._keyStyle();
      if (t.dataset.key) { const k = t.dataset.key; st[k] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Math.max(0.1, Number(t.value) || defaultKeyStyle()[k]) : t.value; this._keyChanged(); return; }
      if (t.matches('[data-keyadd]') && t.value === '__other') { const el = (prompt('Element symbol, e.g. Pt') || '').trim(); const sym = el ? el[0].toUpperCase() + el.slice(1).toLowerCase() : ''; if (/^[A-Z][a-z]?$/.test(sym)) this._keyAdd(sym); this._renderKey(); return; }
      const row = t.closest('[data-keyi]'); if (!row || !t.dataset.ki) return;
      const it = this._key()[Number(row.dataset.keyi)], k = t.dataset.ki, v = t.value;
      it[k] = k === 'size' || k === 'textSize' ? (v === '' ? null : Math.max(3, Number(v))) : v;
      this._keyChanged();
    });
    card.addEventListener('input', e => {
      const t = e.target, row = t.closest('[data-keyi]'); if (!row || !t.dataset.ki || t.type === 'number' || t.tagName === 'SELECT') return;
      this._key()[Number(row.dataset.keyi)][t.dataset.ki] = t.value; this._redraw();
    });
    card.addEventListener('click', e => {
      const row = e.target.closest('[data-keyi]'); if (!row) return;
      const i = Number(row.dataset.keyi);
      if (e.target.closest('[data-kidel]')) { this._key().splice(i, 1); this._keySelected = null; this._keySel?.clear(); this._keyChanged(); return; }
      if (e.target.closest('[data-kireset]')) { this._key()[i].colour = ''; this._keyChanged(); return; }
      if (e.target.closest('input,select,button')) return;
      const sel = (this._keySel ||= new Set());
      if (e.ctrlKey || e.metaKey || e.shiftKey) { if (sel.has(i)) sel.delete(i); else sel.add(i); } else { sel.clear(); sel.add(i); }
      this._keySelected = i; row.parentElement.querySelectorAll('[data-keyi]').forEach(r => r.classList.toggle('on', sel.has(Number(r.dataset.keyi)))); this._redraw();
    });
  }

  // ── Highlight groups ────────────────────────────────────────────────────
  _selectedKeys() { return [...this.selection].map(i => this.atoms[i].key); }
  _groupsChanged() { this._rebuildSoon(true); this._renderGroups(); }
  /** Open the card if it is folded, and bring the group into view. */
  _showGroup(id) {
    const card = this.$('[data-groupcard]'), head = card?.querySelector('.ist-h'); if (!card || !id) return;
    if (card.classList.contains('pk-folded')) { card.classList.remove('pk-folded'); head.setAttribute('aria-expanded', 'true'); }
    card.querySelector(`[data-group="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  /** Changes when a group gets or loses atoms, so the list is drawn again only then (and keeps the cursor while typing). */
  _groupSign() { return JSON.stringify(this.state.groups.map(g => [g.id, groupKeys(this.state, g.id).length])); }
  _legendOverlay() {
    const g = this.state.global, L = g.groupLegend; if (!L?.show || !this.atoms) return null;
    const ids = new Set(this.atoms.map((a, i) => (this.looks[i].hidden ? null : this.state.atoms[a.key]?.highlight)));
    return { ...L, entries: legendEntries(this.state, ids), env: { finish: g.finish, outline: g.outline } };
  }
  _renderGroups() {
    const host = this.$('[data-grouplist]'); if (!host) return;
    this._groupShown = this._groupSign();
    host.innerHTML = this.state.groups.map(g => { const n = groupKeys(this.state, g.id).length, name = esc(g.name); return `<div class="ist-hg" data-group="${g.id}">
        <input type="text" data-gr="name" value="${name}" maxlength="60" aria-label="Name of the group">
        <button type="button" class="ist-link" data-grsel title="Select these atoms again">${n} atom${n > 1 ? 's' : ''}</button><button type="button" class="ist-x" data-grdel title="Remove this group" aria-label="Remove ${name}">✕</button>
        <div class="ist-hg-look"><label><input type="checkbox" data-gr="halo" ${g.halo ? 'checked' : ''}> Halo</label><input type="color" data-gr="haloColour" value="${esc(toHex(g.haloColour))}" aria-label="Halo colour of ${name}">
          <label><input type="checkbox" data-gr="paint" ${g.paint ? 'checked' : ''}> Atoms</label><input type="color" data-gr="colour" value="${esc(toHex(g.colour))}" aria-label="Atom colour of ${name}">
          <button type="button" class="ist-mini" data-gradd title="Move the selected atoms into this group">+ Selected</button></div>
      </div>`; }).join('') || '<p class="ist-note">Select atoms and click <b>Highlight</b>. Each new selection gets its own colour.</p>';
  }
  _bindGroups() {
    const card = this.$('[data-groupcard]'); if (!card) return;
    const groupOf = t => { const row = t.closest('[data-group]'); return row && this.state.groups.find(g => g.id === Number(row.dataset.group)); };
    const change = (e, done) => {
      const t = e.target, k = t.dataset.gr, g = k && groupOf(t); if (!g || (t.type === 'checkbox' && !done)) return;
      g[k] = t.type === 'checkbox' ? t.checked : t.value;
      if (t.type === 'color') { const on = k === 'colour' ? 'paint' : 'halo'; if (!g[on]) { g[on] = true; t.closest('[data-group]').querySelector(`[data-gr="${on}"]`).checked = true; } }   // choosing a colour switches it on
      if (k === 'name' && !done) this._redrawSoon(); else this._rebuildSoon(done);
    };
    card.addEventListener('input', e => change(e, false)); card.addEventListener('change', e => change(e, true));
    card.addEventListener('click', e => {
      const g = groupOf(e.target); if (!g) return;
      if (e.target.closest('[data-grsel]')) { const keys = new Set(groupKeys(this.state, g.id)); this._select(this.atoms.map((a, i) => (keys.has(a.key) ? i : -1)).filter(i => i >= 0)); }
      else if (e.target.closest('[data-grdel]')) { removeGroup(this.state, g.id); this._groupsChanged(); }
      else if (e.target.closest('[data-gradd]')) { if (!this.selection.size) { showMessage('Select the atoms to add first.', 'warning'); return; } groupAtoms(this.state, this._selectedKeys(), g.id); this._groupsChanged(); }
    });
  }

  _renderNotes() {
    this.$('[data-notes]').innerHTML = this.state.annotations.texts.map((n, i) => `<div class="ist-li"><span>${esc(n.text)}</span><button type="button" class="ist-x" data-delnote="${i}" title="Remove">✕</button></div>`).join('');
  }
  _renderMeasures() {
    const byKey = new Map((this.atoms || []).map((a, i) => [a.key, i]));
    this.$('[data-measures]').innerHTML = this.state.annotations.measures.map((m, i) => {
      const idx = m.keys.map(k => byKey.get(k));
      const name = idx.map(j => (j === undefined ? '?' : `${this.atoms[j].el}${this.atoms[j].base + 1}`)).join('–');
      const val = idx.some(j => j === undefined) ? 'not visible' : this._measureText(idx.map(j => [this.atoms[j].x, this.atoms[j].y, this.atoms[j].z]));
      return `<div class="ist-li"><span>${name} · ${val}</span><button type="button" class="ist-x" data-delmeasure="${i}" title="Remove">✕</button></div>`;
    }).join('');
  }
  _renderViews() {
    this.$('[data-views]').innerHTML = this.state.views.map((v, i) => `<div class="ist-li"><button type="button" class="ist-link" data-useview="${i}">${esc(v.name)}</button><button type="button" class="ist-x" data-delview="${i}">✕</button></div>`).join('');
  }

  // ── History ─────────────────────────────────────────────────────────────
  _snapshot() { return { state: this.state }; }
  _commit() { if (this.structure) this.history.push(this._snapshot()); this._updateUndo(); this._thumbSoon(); }
  _undo() { const s = this.history.undo(this._snapshot()); if (s) { this.state = s.state; this._rebuild(); this._syncAll(); } this._updateUndo(); }
  _redo() { const s = this.history.redo(); if (s) { this.state = s.state; this._rebuild(); this._syncAll(); } this._updateUndo(); }
  _updateUndo() { const u = this.$('[data-act="undo"]'), r = this.$('[data-act="redo"]'); if (u) u.disabled = !this.history.canUndo; if (r) r.disabled = !this.history.canRedo; }

  // ── Extra data ──────────────────────────────────────────────────────────
  _valuesInfo() {
    const v = this.userValues; if (!v) return '';
    const got = v.filter(Number.isFinite).length, all = this.structure?.atoms.length || v.length;
    let msg = `${got} of ${all} atoms have values`;
    if (v.columnName) msg += ` (from the ${v.columnName} column)`;
    msg += '.';
    if (got < all) msg += ' The rest keep their element colour.';
    if (v.lines > all) msg += ` The file has ${v.lines} values; extra ones were ignored.`;
    return msg;
  }
  async _loadValues(file) {
    try {
      this.userValues = parseValues(await file.text(), this.structure.atoms.length);
      this.state.global.colourBy.mode = 'values';
      this._syncAll(); this._rebuildSoon(true);
    } catch (err) { showMessage(`${file.name}: ${err.message}`); }
  }
  async _loadReference(file) {
    try {
      const { cifData } = loadStructure(file.name, await file.text());
      const ref = normaliseStructure(cifData, file.name);
      if (ref.atoms.length !== this.structure.atoms.length) throw new Error(`It has ${ref.atoms.length} atoms; this structure has ${this.structure.atoms.length}.`);
      this.reference = ref; this.state.global.arrows.on = true;
      this._syncAll(); this._rebuildSoon(true);
    } catch (err) { showMessage(`${file.name}: ${err.message}`); }
  }

  // ── Export ──────────────────────────────────────────────────────────────
  _syncExport() {
    const o = this.exportOpt;
    this.$$('[data-x]').forEach(el => { if (el.type === 'checkbox') el.checked = Boolean(o[el.dataset.x]); else el.value = o[el.dataset.x]; });
    this.$$('[data-only]').forEach(el => { el.hidden = !el.dataset.only.split(' ').includes(o.format); });
    const { width, height } = exportPixels(o.widthCm, o.heightCm, o.dpi);
    const info = this.$('[data-pxinfo]');
    if (info) info.textContent = `${width} × ${height} px · ${o.widthCm} × ${o.heightCm} cm at ${o.dpi} dpi`;
    this._updateFrame();
  }

  _onExportInput(el) {
    const k = el.dataset.x, o = this.exportOpt;
    o[k] = el.type === 'checkbox' ? el.checked : ['widthCm', 'heightCm', 'dpi', 'quality'].includes(k) ? Number(el.value) : el.value;
    if (k === 'preset' && SIZE_PRESETS[o.preset].widthCm) {
      const p = SIZE_PRESETS[o.preset]; const aspect = p.aspect || this._exportAspect();
      o.widthCm = p.widthCm; o.heightCm = +(p.widthCm / aspect).toFixed(2);
    } else if (k === 'widthCm' || k === 'heightCm') o.preset = 'custom';
    if (k === 'format' && o.format === 'jpg') o.transparent = false;
    this._syncExport();
  }

  /** Render the current view at an exact pixel size, with overlay. */
  _renderCanvas(width, height, transparent, heightFactor = this.heightFactor, withOverlay = true) {
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; this._rebuild(); } // apply pending edits first
    const img = this.renderer.renderImage(width, height, { heightFactor, transparent });
    if (withOverlay) {
      const cam = img.camera, ctx = img.getContext('2d');
      const project = p => this.renderer.project(p, cam, width, height);
      const pxPerA = cam.isOrthographicCamera ? height / (this.renderer.viewHeight * heightFactor / cam.zoom) : null;
      drawOverlay(ctx, { x: 0, y: 0, w: width, h: height }, this._overlayItems(project, { x: 0, y: 0, w: width, h: height }, pxPerA));
    }
    return img;
  }

  async _exportImage() {
    if (!this.structure) return;
    const o = this.exportOpt, { width, height } = exportPixels(o.widthCm, o.heightCm, o.dpi);
    const transparent = o.format !== 'jpg' && (o.transparent || this.state.global.background === 'transparent');
    try {
      const canvas = this._renderCanvas(width, height, transparent);
      const blob = await canvasToFile(canvas, { format: o.format, dpi: o.dpi, quality: o.quality, transparent, tiffCompression: o.tiff });
      this._downloadBlob(`${slug(this.structure.name)}_${o.dpi}dpi.${o.format === 'tiff' ? 'tif' : o.format}`, blob);
      showMessage(`Saved ${width} × ${height} px ${o.format.toUpperCase()} (${o.widthCm} × ${o.heightCm} cm at ${o.dpi} dpi).`, 'success');
    } catch (err) { showMessage(err.message); }
  }

  /** The current view as a PNG in the Figure Maker, at the export size (cm) and resolution. */
  _sendToFigure() {
    if (!this.structure) return;
    const o = this.exportOpt, { width, height } = exportPixels(o.widthCm, o.heightCm, o.dpi);
    try {
      const canvas = this._renderCanvas(width, height, o.transparent || this.state.global.background === 'transparent');
      this._saveActive();
      const cur = this.items.find(it => it.id === this.activeId), project = cur ? JSON.stringify({ format: 'padarthkhoj-image-studio', version: 2, created: new Date().toISOString(), exportOpt: this.exportOpt, active: 0, items: [{ structure: cur.structure, state: cur.state, camera: cur.camera, orientation: cur.orientation, reference: cur.reference, userValues: cur.userValues }] }) : '';
      let data = [];
      try { const m = modelFromCifData(this.structure), w = writeStructure(m, m.mat ? 'cif' : 'xyz'); data = [{ name: `${slug(this.structure.name)}.${w.ext}`, text: w.text }]; } catch { /* no coordinates file */ }
      sendToFigureMaker({ name: this.structure.name, png: canvas.toDataURL('image/png'), sizeCm: { w: o.widthCm, h: o.heightCm }, data, source: { tool: 'image-studio', key: `image-studio:${this.structure.name}`, label: 'Structure Image Studio', page: 'image-studio', project } });
    } catch (err) { showMessage(err.message); }
  }

  // Figure panels
  _panelSize() {
    const f = this.figureOpt, o = this.exportOpt, cols = Math.max(1, f.columns | 0);
    const panelCm = (f.widthCm - (cols - 1) * f.gap) / cols, aspect = this._exportAspect();
    return exportPixels(panelCm, panelCm / aspect, o.dpi);
  }
  _addPanel() {
    try {
      const { width, height } = this._panelSize();
      const canvas = this._renderCanvas(width, height, false);
      this.panels.push({ canvas, thumb: thumbnail(canvas, 160), name: this.structure.name });
      this._renderPanels();
    } catch (err) { showMessage(err.message); }
  }
  _renderPanels() {
    const box = this.$('[data-panels]'); if (!box) return;
    box.innerHTML = this.panels.map((p, i) => `<figure><img src="${p.thumb}" alt="Panel ${i + 1}"><figcaption>${letter(this.figureOpt.letters, i) || i + 1}
      <span><button type="button" class="ist-mini" data-uppanel="${i}" title="Move earlier">↑</button><button type="button" class="ist-mini" data-delpanel="${i}" title="Remove">✕</button></span></figcaption></figure>`).join('');
  }
  async _exportFigure() {
    if (!this.panels.length) { showMessage('Add at least one panel first.', 'warning'); return; }
    const f = this.figureOpt, o = this.exportOpt, cols = Math.max(1, f.columns | 0), rows = Math.ceil(this.panels.length / cols);
    const pw = this.panels[0].canvas.width, ph = this.panels[0].canvas.height, gap = Math.round(f.gap / 2.54 * o.dpi);
    const out = document.createElement('canvas'); out.width = cols * pw + (cols - 1) * gap; out.height = rows * ph + (rows - 1) * gap;
    const ctx = out.getContext('2d');
    if (o.format === 'jpg' || !o.transparent) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, out.width, out.height); }
    this.panels.forEach((p, i) => {
      const x = (i % cols) * (pw + gap), y = Math.floor(i / cols) * (ph + gap);
      ctx.drawImage(p.canvas, x, y, pw, ph);
      const lab = letter(f.letters, i);
      if (lab) { const s = pw / 1000; ctx.font = `bold ${Math.round(34 * s)}px ${fontStack(this.state.global.text.font)}`; ctx.fillStyle = '#111111'; ctx.textBaseline = 'top'; ctx.fillText(lab, x + 18 * s, y + 14 * s); }
    });
    try {
      const blob = await canvasToFile(out, { format: o.format, dpi: o.dpi, quality: o.quality, transparent: o.transparent && o.format !== 'jpg', tiffCompression: o.tiff });
      this._downloadBlob(`figure_${this.panels.length}panels_${o.dpi}dpi.${o.format === 'tiff' ? 'tif' : o.format}`, blob);
    } catch (err) { showMessage(err.message); }
  }

  // Export every open structure
  async _exportAll() {
    if (!this.items.length) return;
    const o = this.exportOpt, { width, height } = exportPixels(o.widthCm, o.heightCm, o.dpi);
    const zip = new JSZip(), ext = o.format === 'tiff' ? 'tif' : o.format;
    const btn = this.$('[data-act="exportall"]'); btn.disabled = true; btn.textContent = 'Rendering…';
    try {
      for (const [i, item] of this.items.entries()) {
        const blob = await this._withItem(item, () => {
          const transparent = o.format !== 'jpg' && (o.transparent || this.state.global.background === 'transparent');
          const canvas = this._renderCanvas(width, height, transparent);
          return canvasToFile(canvas, { format: o.format, dpi: o.dpi, quality: o.quality, transparent, tiffCompression: o.tiff });
        });
        zip.file(`${String(i + 1).padStart(2, '0')}_${slug(item.structure.name)}.${ext}`, blob);
      }
      this._downloadBlob(`image_studio_${this.items.length}_structures_${o.dpi}dpi.zip`, await zip.generateAsync({ type: 'blob' }));
    } catch (err) { showMessage(err.message); }
    btn.disabled = false; btn.textContent = 'Export all as ZIP';
  }

  // Animation
  async _animate() {
    if (!this.structure) return;
    const a = this.animOpt, width = Math.round(a.size), height = Math.round(a.size / this._exportAspect()), frames = Math.max(6, a.frames | 0);
    const saved = this.renderer.getCamera(), step = 360 / frames;
    const btn = this.$('[data-act="animate"]'); btn.disabled = true; btn.textContent = 'Rendering…';
    try {
      if (a.format === 'gif') {
        const gif = GIFEncoder();
        for (let k = 0; k < frames; k++) {
          const c = this._renderCanvas(width, height, false);
          const { data } = c.getContext('2d').getImageData(0, 0, width, height);
          const palette = quantize(data, 256), index = applyPalette(data, palette);
          gif.writeFrame(index, width, height, { palette, delay: Math.round(1000 / a.fps) });
          this.renderer.rotateScreen('y', step);
          if (k % 6 === 0) await new Promise(r => setTimeout(r));
        }
        gif.finish();
        this._downloadBlob(`${slug(this.structure.name)}_rotation.gif`, new Blob([gif.bytes()], { type: 'image/gif' }));
      } else {
        const mime = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm'].find(m => window.MediaRecorder?.isTypeSupported?.(m));
        if (!mime) throw new Error('This browser cannot record video; choose GIF instead.');
        const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d'), stream = canvas.captureStream(a.fps), rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 });
        const chunks = []; rec.ondataavailable = e => chunks.push(e.data);
        const done = new Promise(r => { rec.onstop = r; });
        rec.start();
        for (let k = 0; k < frames; k++) {
          ctx.drawImage(this._renderCanvas(width, height, false), 0, 0);
          this.renderer.rotateScreen('y', step);
          await new Promise(r => setTimeout(r, 1000 / a.fps));
        }
        rec.stop(); await done;
        const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
        this._downloadBlob(`${slug(this.structure.name)}_rotation.${ext}`, new Blob(chunks, { type: mime.split(';')[0] }));
      }
    } catch (err) { showMessage(err.message); }
    this.renderer.setCamera(saved);
    btn.disabled = false; btn.textContent = 'Make animation';
  }

  // Templates & projects
  _saveTemplate() {
    const name = this.$('[data-tplname]').value.trim();
    if (!name) { showMessage('Give the template a name.', 'warning'); return; }
    const full = this.$('[data-tplatoms]').checked;
    const tpl = buildTemplate(name, this.state, { includeAtoms: full ? this.structure.atoms.length : false, includeCamera: full ? this.renderer.getCamera() : null });
    const all = readTemplates(); all[name] = tpl; writeTemplates(all);
    this.$('[data-tplname]').value = ''; this._renderTemplates();
    showMessage(`Template “${name}” saved in this browser. Use ⤓ to download it as a file.`, 'success');
  }
  _renderTemplates() {
    const box = this.$('[data-templates]'); if (!box) return;
    const all = readTemplates();
    box.innerHTML = Object.keys(all).sort().map(n => `<div class="ist-li"><button type="button" class="ist-link" data-tplapply="${esc(n)}" title="Apply">${esc(n)}</button>
      <span><button type="button" class="ist-mini" data-tpldl="${esc(n)}" title="Download">⤓</button><button type="button" class="ist-x" data-tpldel="${esc(n)}" title="Delete">✕</button></span></div>`).join('') || '<p class="ist-note">No saved templates yet.</p>';
  }
  async _importTemplate(file) {
    try {
      const tpl = parseTemplate(await file.text());
      const all = readTemplates(); all[tpl.name || file.name] = tpl; writeTemplates(all);
      this._renderTemplates(); this._applyTemplate(tpl);
    } catch (err) { showMessage(`${file.name}: ${err.message}`); }
  }
  _applyTemplate(tpl) {
    if (!tpl || !this.structure) return;
    try { tpl = parseTemplate(tpl); } catch (err) { showMessage(err.message); return; }
    const views = this.state.views, annotations = this.state.annotations;
    this.state = applyTemplate(this.state, tpl, this.structure.atoms.length);
    this.state.views = views; this.state.annotations = annotations;
    this._rebuild(); this._syncAll(); this._commit();
    if (tpl.camera) this.renderer.setCamera(tpl.camera);
    showMessage(`Applied template “${tpl.name}”.`, 'success');
  }
  _saveProject() {
    this._saveActive();
    const data = {
      format: 'padarthkhoj-image-studio', version: 2, created: new Date().toISOString(), exportOpt: this.exportOpt,
      active: Math.max(0, this.items.findIndex(i => i.id === this.activeId)),
      items: this.items.map(i => ({ structure: i.structure, state: i.state, camera: i.camera, orientation: i.orientation, reference: i.reference, userValues: i.userValues })),
    };
    const name = this.items.length > 1 ? `image_studio_${this.items.length}_structures` : slug(this.structure.name);
    this._download(`${name}.pkstudio.json`, JSON.stringify(data), 'application/json');
  }
  /** Opened from the Figure Maker ("Edit in Image Studio"): the structure and its look, then "Send back". */
  openFromFigure(edit) { this._openProject(JSON.parse(edit.project)); figureEditBar(this.container, { name: edit.name, onSend: () => this._sendToFigure() }); }
  _openProject(data) {
    const p = parseProject(data);
    if (p.exportOpt) this.exportOpt = { ...this.exportOpt, ...p.exportOpt };
    this._saveActive();
    const added = p.items.map(it => {
      const item = { id: this._nextId++, structure: it.structure, state: it.state, camera: it.camera || null, orientation: it.orientation || null, history: new History(), reference: it.reference || null, userValues: it.userValues || null, thumb: null };
      this.items.push(item); return item;
    });
    const first = added[p.active] || added[0];
    this._activate(first.id);
    this._makeThumbs(added.filter(i => i !== first));
  }

  _download(name, text, type) { this._downloadBlob(name, new Blob([text], { type })); }
  _downloadBlob(name, blob) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
}

function letter(style, i) {
  if (!style) return '';
  const ch = String.fromCharCode(97 + i);
  return style === '(a)' ? `(${ch})` : style === 'A' ? ch.toUpperCase() : ch;
}
function thumbnail(canvas, w) {
  const t = document.createElement('canvas'); t.width = w; t.height = Math.round(w * canvas.height / canvas.width);
  const c = t.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, t.width, t.height); c.drawImage(canvas, 0, 0, t.width, t.height);
  return t.toDataURL('image/png');
}
function toHex(c) {
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  const d = document.createElement('canvas').getContext('2d'); d.fillStyle = c; return d.fillStyle.startsWith('#') ? d.fillStyle : '#888888';
}
function isDark(hex) {
  const n = parseInt(String(hex).slice(1), 16); if (!Number.isFinite(n)) return false;
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255 < 0.4;
}
