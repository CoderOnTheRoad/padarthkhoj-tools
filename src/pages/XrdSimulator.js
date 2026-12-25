// ─────────────────────────────────────────────────────────────────────────────
// Powder XRD Simulator — theoretical powder patterns from CIF / POSCAR / QE files.
// Physics in lib/xrdEngine.js (validated against pymatgen and NIST SRM 674a/676).
// ─────────────────────────────────────────────────────────────────────────────

import { addTestButton } from '../lib/uiKit.js';
import { readCifForXrd } from '../lib/xrdCif.js';
import { simulatePattern, structureFromCifData, XRAY_SOURCES, graphiteMonochromatorAngle, dFromTwoTheta } from '../lib/xrdEngine.js';
import { XRD_EXAMPLES } from '../lib/xrdExamples.js';
import { loadStructure, STRUCTURE_ACCEPT, FORMAT_LABELS } from '../lib/structureLoader.js';
import { takePendingStructure } from '../lib/structureHandoff.js';
import { paletteColours, paletteOptions } from '../lib/figurePalettes.js';
import { showMessage } from '../lib/notify.js';
import { buildProject, downloadProject, parseProject } from '../lib/undoProject.js';
import { openInPlotter } from '../lib/plotterHandoff.js';
import { figureEditBar, sendToFigureMaker } from '../lib/figureHandoff.js';
import { texLiteral, texPlain, texSvg } from '../lib/texText.js';
import { enableTexInputs } from '../lib/texInput.js';
import { xrdTool } from '../lib/assistant/tools/xrd.js';

const STORE_KEY = 'pk-xrd-settings-v1';
const FIG_FONT = "Arial, Helvetica, 'Liberation Sans', sans-serif";
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, n) => (Number.isFinite(v) ? v.toFixed(n) : '');
const slug = s => String(s || 'pattern').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'pattern';

const DEFAULTS = {
  source: 'Cu', customLambda: 1.5406, ka2: true, mono: 'graphite', monoAngle: 26.6, anomalous: true,
  min: 10, max: 90, step: 0.02, defaultB: 0, ions: true, poH: 0, poK: 0, poL: 1, poR: 1,
  U: 0.004, V: -0.002, W: 0.004, size: '', strain: 0, palette: 'scientific', layout: 'stack', axis: '2theta', threshold: 0.5,
};

function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}
function saveSettings(s) { try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } }

export class XrdSimulatorPage {
  /** ✦ Assistant: what may be changed here, and applying the checked changes. */
  assistantSpec() { return xrdTool.spec(this); }
  assistantApply(changes) { return xrdTool.apply(this, changes); }
  constructor(container, appState, navigate) {
    this.container = container;
    this.appState = appState;
    this.navigate = navigate;
    this.settings = loadSettings();
    this.items = [];          // { id, name, label, format, structure, warnings, visible, colour, result, error }
    this.experiment = null;   // { name, x:[], y:[] (0–100), visible }
    this.activeId = null;
    this.view = null;         // [x0, x1] zoom in 2θ
    this._timer = null;
    this._nextId = 1;
    this._onTheme = () => this._draw();
    this._resize = null;
  }

  render() {
    enableTexInputs('.xrd-layout');   // LaTeX-style typing help in every label field
    const s = this.settings;
    const sourceOptions = Object.entries(XRAY_SOURCES).map(([k, v]) => `<option value="${k}" ${s.source === k ? 'selected' : ''}>${v.label} · ${v.lines[0].lambda.toFixed(4)} Å</option>`).join('');
    this.container.innerHTML = `
      <div class="xrd-layout">
        <aside class="xrd-controls">
          <section class="xrd-card">
            <div class="xrd-title"><span>1</span> Structures</div>
            <label class="xrd-drop" data-drop>
              <input type="file" id="xrd-files" multiple accept="${STRUCTURE_ACCEPT}">
              <strong>Drop structure files here</strong>
              <small>CIF (with occupancies, ions and ADPs) · POSCAR · QE input/output</small>
            </label>
            <div class="xrd-examples">
              <span>Examples:</span>
              ${XRD_EXAMPLES.map(e => `<button type="button" class="xrd-chip" data-example="${e.id}" title="${esc(`${e.label} — ${e.note}`)}">${esc(e.short || e.label)}</button>`).join('')}
            </div>
            <div class="xrd-list" data-list></div>
          </section>

          <section class="xrd-card">
            <div class="xrd-title"><span>2</span> Radiation</div>
            <label class="xrd-field"><span>X-ray source</span>
              <select data-k="source">${sourceOptions}<option value="custom" ${s.source === 'custom' ? 'selected' : ''}>Custom wavelength…</option></select>
            </label>
            <label class="xrd-field" data-show="custom"><span>Wavelength λ (Å)</span><input type="number" data-k="customLambda" step="0.0001" min="0.1" max="5" value="${s.customLambda}">
              <small>Synchrotron or other source. Anomalous scattering is only applied for the tube lines above.</small></label>
            <label class="xrd-check" data-hide="custom"><input type="checkbox" data-k="ka2" ${s.ka2 ? 'checked' : ''}> Include Kα₂ (half the Kα₁ intensity)</label>
            <label class="xrd-field"><span>Monochromator</span>
              <select data-k="mono">
                <option value="none" ${s.mono === 'none' ? 'selected' : ''}>None / mirror (unpolarised)</option>
                <option value="graphite" ${s.mono === 'graphite' ? 'selected' : ''}>Graphite (002), diffracted beam</option>
                <option value="custom" ${s.mono === 'custom' ? 'selected' : ''}>Custom 2θ<sub>m</sub></option>
              </select>
            </label>
            <label class="xrd-field" data-mono="custom"><span>Monochromator 2θ<sub>m</sub> (°)</span><input type="number" data-k="monoAngle" step="0.1" min="0" max="90" value="${s.monoAngle}"></label>
            <label class="xrd-check"><input type="checkbox" data-k="anomalous" ${s.anomalous ? 'checked' : ''}> Anomalous scattering f′, f″</label>
          </section>

          <section class="xrd-card">
            <div class="xrd-title"><span>3</span> Range &amp; sample</div>
            <div class="xrd-row3">
              <label class="xrd-field"><span>2θ min</span><input type="number" data-k="min" step="1" min="1" max="170" value="${s.min}"></label>
              <label class="xrd-field"><span>2θ max</span><input type="number" data-k="max" step="1" min="2" max="175" value="${s.max}"></label>
              <label class="xrd-field"><span>Step</span><input type="number" data-k="step" step="0.005" min="0.002" max="0.2" value="${s.step}"></label>
            </div>
            <label class="xrd-field"><span>B for atoms without one in the file (Å²)</span><input type="number" data-k="defaultB" step="0.1" min="0" max="10" value="${s.defaultB}">
              <small>Debye–Waller factor. 0 = static lattice (like most databases); 0.3–1 is typical at room temperature.</small></label>
            <label class="xrd-check"><input type="checkbox" data-k="ions" ${s.ions ? 'checked' : ''}> Use ionic scattering factors when the CIF gives charges (O2−, Fe3+ …)</label>
            <div class="xrd-sub">Preferred orientation (March–Dollase)</div>
            <div class="xrd-row4">
              <label class="xrd-field"><span>h</span><input type="number" data-k="poH" step="1" value="${s.poH}"></label>
              <label class="xrd-field"><span>k</span><input type="number" data-k="poK" step="1" value="${s.poK}"></label>
              <label class="xrd-field"><span>l</span><input type="number" data-k="poL" step="1" value="${s.poL}"></label>
              <label class="xrd-field"><span>r</span><input type="number" data-k="poR" step="0.05" min="0.2" max="3" value="${s.poR}"></label>
            </div>
            <small class="xrd-note">r = 1 is a random powder. r &lt; 1: plates lying ⟂ to (hkl); r &gt; 1: needles.</small>
          </section>

          <section class="xrd-card">
            <div class="xrd-title"><span>4</span> Peak shape</div>
            <div class="xrd-row2">
              <label class="xrd-field"><span>Crystallite size (nm)</span><input type="number" data-k="size" step="1" min="1" placeholder="∞" value="${s.size}"></label>
              <label class="xrd-field"><span>Microstrain (%)</span><input type="number" data-k="strain" step="0.01" min="0" max="5" value="${s.strain}"></label>
            </div>
            <details class="xrd-adv">
              <summary>Instrument resolution (Caglioti U, V, W)</summary>
              <div class="xrd-row3">
                <label class="xrd-field"><span>U (°²)</span><input type="number" data-k="U" step="0.001" value="${s.U}"></label>
                <label class="xrd-field"><span>V (°²)</span><input type="number" data-k="V" step="0.001" value="${s.V}"></label>
                <label class="xrd-field"><span>W (°²)</span><input type="number" data-k="W" step="0.001" value="${s.W}"></label>
              </div>
              <small class="xrd-note">Gaussian FWHM² = U·tan²θ + V·tanθ + W. Size (Scherrer, K = 0.9) and strain add the Lorentzian part; profiles are pseudo-Voigt (Thompson–Cox–Hastings).</small>
              <button type="button" class="xrd-link" data-act="reset-shape">Reset to a typical lab diffractometer</button>
            </details>
          </section>

          <section class="xrd-card">
            <div class="xrd-title"><span>5</span> Compare with a measurement</div>
            <label class="xrd-drop small">
              <input type="file" id="xrd-exp" accept=".xy,.xye,.dat,.txt,.csv,.asc">
              <strong>Load measured pattern</strong>
              <small>Two columns: 2θ and intensity (.xy, .csv, .dat, .txt)</small>
            </label>
            <div class="xrd-exp" data-exp></div>
          </section>
        </aside>

        <div class="xrd-splitter" title="Drag to resize"></div>

        <section class="xrd-workspace">
          <div class="xrd-toolbar">
            <div class="xrd-heading" data-heading><strong>Powder pattern</strong><span>Load a structure or pick an example</span></div>
            <div class="xrd-actions">
              <label class="xrd-inline">Axis <select data-k="axis"><option value="2theta" ${s.axis === '2theta' ? 'selected' : ''}>2θ (°)</option><option value="d" ${s.axis === 'd' ? 'selected' : ''}>d (Å)</option><option value="q" ${s.axis === 'q' ? 'selected' : ''}>Q (Å⁻¹)</option></select></label>
              <label class="xrd-inline">Layout <select data-k="layout"><option value="stack" ${s.layout === 'stack' ? 'selected' : ''}>Stacked</option><option value="overlay" ${s.layout === 'overlay' ? 'selected' : ''}>Overlaid</option></select></label>
              <label class="xrd-inline">Colours <select data-k="palette">${paletteOptions(s.palette)}</select></label>
              <button type="button" class="xrd-btn" data-act="reset-zoom" title="Show the full 2θ range (or double-click the plot)">Full range</button>
              <div class="xrd-menu-wrap">
                <button type="button" class="xrd-btn primary" data-act="export-menu" aria-haspopup="true" title="Export the figure and data, or save / open a project">File ▾</button>
                <div class="xrd-menu" data-menu hidden>
                  <button type="button" data-act="project-save" title="Structures, settings, measured pattern and zoom in one file">Save project…</button>
                  <label class="xrd-menu-file" title="Open a saved XRD project">Open project…<input type="file" accept=".json,application/json" data-proj-open hidden></label>
                  <div class="xrd-menu-sep">Export</div>
                  <button type="button" data-act="export-png">Figure · PNG (300 dpi)</button>
                  <button type="button" data-act="export-svg">Figure · SVG</button>
                  <button type="button" data-act="export-figure" title="Put the pattern (vector) on the Figure Maker page; send again to update it there">Figure → Figure Maker</button>
                  <button type="button" data-act="export-pattern">Pattern · CSV</button>
                  <button type="button" data-act="export-refl">Reflection list · CSV</button>
                  <button type="button" data-act="export-plot" title="Open the pattern in the Data Plotter (fit peaks, stack, export)">Pattern → Data Plotter ↗</button>
                </div>
              </div>
            </div>
          </div>
          <div class="xrd-plot" data-plot>
            <div class="pk-empty" data-empty><b>⫶</b><h3>No pattern yet</h3><p>Load a CIF, POSCAR, QE, XSF or extended-XYZ crystal, or try one of the examples in the panel.</p></div>
            <svg data-svg role="img" aria-label="Simulated powder diffraction pattern"></svg>
            <div class="xrd-tip" data-tip hidden></div>
          </div>
          <div class="xrd-table-wrap" data-table-wrap hidden>
            <div class="xrd-table-head">
              <div class="xrd-tabs" data-tabs></div>
              <label class="xrd-inline">Show peaks ≥ <input type="number" data-k="threshold" step="0.1" min="0" max="100" value="${s.threshold}"> %</label>
            </div>
            <div class="xrd-table-scroll"><table class="xrd-table" data-table></table></div>
          </div>
        </section>
      </div>`;
    this._bind();
    this.container.querySelector('[data-proj-open]').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; this._toggleMenu(false); if (f) this._openProject(await f.text(), f); });
    addTestButton(this.container.querySelector('.xrd-examples'), { files: ['rutile.cif', 'CeO2.cif'], input: this.container.querySelector('#xrd-files'), where: 'before', title: 'Load rutile and CeO2 from the XRD benchmark set (validated against NIST and pymatgen)' });
    this._syncVisibility();
    window.addEventListener('theme-changed', this._onTheme);
    this._resize = new ResizeObserver(() => this._draw());
    this._resize.observe(this.container.querySelector('[data-plot]'));
    const handed = takePendingStructure(this.appState, 'xrd-simulator');
    if (handed) this._addFiles([handed]);
  }

  destroy() {
    clearTimeout(this._timer);
    this._resize?.disconnect();
    window.removeEventListener('theme-changed', this._onTheme);
    document.removeEventListener('pointerdown', this._closeMenu, true);
  }

  // ── Events ──────────────────────────────────────────────────────────────
  _bind() {
    const root = this.container;
    root.querySelector('#xrd-files').addEventListener('change', e => { this._addFiles([...e.target.files]); e.target.value = ''; });
    root.querySelector('#xrd-exp').addEventListener('change', e => { if (e.target.files[0]) this._loadExperiment(e.target.files[0]); e.target.value = ''; });
    const drop = root.querySelector('[data-drop]');
    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
    drop.addEventListener('drop', e => { e.preventDefault(); this._addFiles([...e.dataTransfer.files]); });

    root.addEventListener('input', e => this._onSetting(e));
    root.addEventListener('change', e => this._onSetting(e));
    root.addEventListener('click', e => {
      const ex = e.target.closest('[data-example]');
      if (ex) { const item = XRD_EXAMPLES.find(x => x.id === ex.dataset.example); this._addText(`${item.id}.cif`, item.cif, item.label); return; }
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      if (act === 'reset-shape') { Object.assign(this.settings, { U: DEFAULTS.U, V: DEFAULTS.V, W: DEFAULTS.W }); ['U', 'V', 'W'].forEach(k => { root.querySelector(`[data-k="${k}"]`).value = DEFAULTS[k]; }); this._schedule(); }
      else if (act === 'reset-zoom') { this.view = null; this._draw(); }
      else if (act === 'export-menu') this._toggleMenu();
      else if (act === 'project-save') { this._toggleMenu(false); this._saveProject(); }
      else if (act.startsWith('export-')) { this._toggleMenu(false); this._export(act.slice(7)); }
    });
    root.querySelector('[data-list]').addEventListener('click', e => {
      const row = e.target.closest('[data-id]'); if (!row) return;
      const item = this.items.find(i => i.id === Number(row.dataset.id)); if (!item) return;
      if (e.target.closest('[data-remove]')) { this.items = this.items.filter(i => i !== item); if (this.activeId === item.id) this.activeId = this.items[0]?.id ?? null; this._refresh(); }
      else if (e.target.closest('[data-vis]')) { item.visible = e.target.closest('[data-vis]').checked; this._draw(); }
      else if (!e.target.closest('input')) { this.activeId = item.id; this._renderList(); this._renderTable(); }
    });
    root.querySelector('[data-list]').addEventListener('input', e => {
      const row = e.target.closest('[data-id]'); const item = row && this.items.find(i => i.id === Number(row.dataset.id));
      if (item && e.target.matches('[data-colour]')) { item.colour = e.target.value; item.customColour = true; this._draw(); this._renderTabs(); }
    });
    root.querySelector('[data-exp]').addEventListener('click', e => {
      if (e.target.closest('[data-exp-remove]')) { this.experiment = null; this._renderExperiment(); this._draw(); }
    });
    root.querySelector('[data-exp]').addEventListener('change', e => {
      if (e.target.matches('[data-exp-vis]') && this.experiment) { this.experiment.visible = e.target.checked; this._draw(); }
    });
    root.querySelector('[data-tabs]').addEventListener('click', e => {
      const tab = e.target.closest('[data-tab]'); if (!tab) return;
      this.activeId = Number(tab.dataset.tab); this._renderList(); this._renderTable();
    });
    this._bindPlot();
    this._bindSplitter();
  }

  _onSetting(e) {
    const el = e.target.closest('[data-k]'); if (!el) return;
    const k = el.dataset.k, s = this.settings;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number' && k !== 'size') { v = Number(v); if (!Number.isFinite(v)) return; }
    if (e.type === 'input' && el.tagName === 'SELECT') return; // handled on change
    if (s[k] === v) return;
    s[k] = v;
    saveSettings(s);
    if (k === 'palette') { this._recolour(true); this._draw(); this._renderList(); this._renderTabs(); return; }
    if (k === 'axis' || k === 'layout') { this.view = null; this._draw(); return; }
    if (k === 'threshold') { this._renderTable(); return; }
    if (k === 'min' || k === 'max') this.view = null;
    this._syncVisibility();
    this._schedule();
  }

  _syncVisibility() {
    const s = this.settings, root = this.container;
    root.querySelectorAll('[data-show="custom"]').forEach(el => { el.hidden = s.source !== 'custom'; });
    root.querySelectorAll('[data-hide="custom"]').forEach(el => { el.hidden = s.source === 'custom'; });
    root.querySelectorAll('[data-mono="custom"]').forEach(el => { el.hidden = s.mono !== 'custom'; });
  }

  _schedule() { clearTimeout(this._timer); this._timer = setTimeout(() => this._computeAll(), 120); }

  // ── Loading ─────────────────────────────────────────────────────────────
  async _addFiles(files) {
    for (const file of files) {
      try { this._addText(file.name, await file.text()); }
      catch (err) { showMessage(`${file.name}: ${err.message}`); }
    }
  }

  _addText(name, text, label) {
    let structure, warnings, format;
    try {
      const isCif = /\.cif$/i.test(name) || (/^\s*data_/m.test(text) && /_cell_length_a/.test(text));
      if (isCif) {
        const st = readCifForXrd(text);
        structure = st; warnings = st.warnings; format = 'CIF';
      } else {
        const { cifData, format: f } = loadStructure(name, text, { molecules: false });
        structure = structureFromCifData(cifData); format = FORMAT_LABELS[f] || f;
        warnings = ['No occupancies or displacement parameters in this format: full occupancy and the default B are used.'];
      }
    } catch (err) { showMessage(`${name}: ${err.message}`); return; }
    const item = { id: this._nextId++, name, label: label || name.replace(/\.[^.]+$/, ''), format, structure, warnings, visible: true, colour: null, result: null, error: null, source: text };
    this.items.push(item);
    this.activeId = item.id;
    this._recolour();
    this.view = null;
    this._computeAll();
  }

  _recolour(all = false) {
    const colours = paletteColours(this.settings.palette);
    this.items.forEach((item, i) => { if (all || !item.colour) { item.colour = colours[i % colours.length]; item.customColour = false; } });
  }

  async _loadExperiment(file) {
    try {
      const text = await file.text();
      const x = [], y = [];
      text.split(/\r?\n/).forEach(line => {
        const t = line.trim(); if (!t || /^[#;!%]/.test(t)) return;
        const parts = t.split(/[\s,;]+/).map(Number);
        if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) { x.push(parts[0]); y.push(parts[1]); }
      });
      if (x.length < 5) throw new Error('No two-column numeric data (2θ, intensity) found.');
      const lo = Math.min(...y), hi = Math.max(...y);
      this.experiment = { name: file.name, x, y: y.map(v => 100 * (v - lo) / ((hi - lo) || 1)), visible: true };
      this._renderExperiment();
      this._draw();
    } catch (err) { showMessage(`${file.name}: ${err.message}`); }
  }

  // ── Project files: structures (their file text), settings, measured pattern, zoom ──
  _projectData() {
    return {
      settings: this.settings, view: this.view, experiment: this.experiment,
      active: Math.max(0, this.items.findIndex(i => i.id === this.activeId)),
      items: this.items.map(i => ({ name: i.name, label: i.label, text: i.source, visible: i.visible, colour: i.colour, customColour: Boolean(i.customColour) })),
    };
  }
  /** Opened from the Figure Maker ("Edit in XRD Simulator"). */
  openFromFigure(edit) { this._openProject(edit.project, null); figureEditBar(this.container, { label: 'XRD Simulator', name: edit.name, onSend: () => this._export('figure') }); }
  /** CSV text of the pattern or the reflection list (also the source data sent to the Figure Maker). */
  _csvText(kind, items) {
    const o = this.lastOptions;
    if (kind === 'pattern') {
      const head = ['2theta_deg', ...items.map(i => slug(i.label))], n = items[0].result.x.length;
      const lines = [`# Padarthkhoj Tools — simulated powder XRD, lambda = ${o.lambda} A${o.lines.length > 1 ? ' (+Ka2)' : ''}, monochromator 2theta = ${o.monochromator2Theta.toFixed(2)} deg`, head.join(',')];
      for (let k = 0; k < n; k++) lines.push([items[0].result.x[k].toFixed(4), ...items.map(i => i.result.y[k].toFixed(4))].join(','));
      return lines.join('\n');
    }
    const lines = [`# Padarthkhoj Tools — reflection list, lambda = ${o.lines[0].lambda} A (K-alpha1)`, 'structure,h,k,l,two_theta_deg,d_A,F_abs,multiplicity,I_rel_percent'];
    items.forEach(i => i.result.reflections.forEach(p => lines.push([`"${i.label.replace(/"/g, "'")}"`, ...p.hkl, p.twoTheta.toFixed(4), p.d.toFixed(5), p.F.toFixed(3), p.multiplicity, p.relative.toFixed(3)].join(','))));
    return lines.join('\n');
  }
  _saveProject() {
    if (!this.items.length && !this.experiment) { showMessage('Nothing to save yet: load a structure first.', 'warning'); return; }
    const data = {
      settings: this.settings, view: this.view, experiment: this.experiment,
      active: Math.max(0, this.items.findIndex(i => i.id === this.activeId)),
      items: this.items.map(i => ({ name: i.name, label: i.label, text: i.source, visible: i.visible, colour: i.colour, customColour: Boolean(i.customColour) })),
    };
    const name = downloadProject('xrd', data, this.items.length === 1 ? `${slug(this.items[0].label)}_xrd` : 'xrd_patterns');
    showMessage(`Saved ${name}.`, 'success');
  }
  _openProject(text, file) {
    try {
      const { data } = parseProject(text, 'xrd');
      const list = Array.isArray(data.items) ? data.items : [];
      if (list.some(i => typeof i?.text !== 'string')) throw new Error('A structure in this project is missing its file text.');
      this.settings = { ...DEFAULTS, ...(data.settings || {}) };
      saveSettings(this.settings);
      this._applySettingsToInputs();
      this.items = []; this.activeId = null;
      list.forEach(i => {
        this._addText(i.name || 'structure.cif', i.text, i.label);
        const item = this.items[this.items.length - 1];
        if (item && item.source === i.text) { item.visible = i.visible !== false; if (i.colour) { item.colour = i.colour; item.customColour = Boolean(i.customColour); } }
      });
      this.activeId = this.items[Math.min(this.items.length - 1, Number(data.active) || 0)]?.id ?? null;
      const e = data.experiment;
      this.experiment = e && Array.isArray(e.x) && Array.isArray(e.y) && e.x.length === e.y.length ? { name: String(e.name || 'measured'), x: e.x.map(Number), y: e.y.map(Number), visible: e.visible !== false } : null;
      this._renderExperiment();
      this.view = Array.isArray(data.view) && data.view.length === 2 ? data.view.map(Number) : null;
      this._computeAll();
      showMessage(`Opened ${file?.name || 'the project'}: ${this.items.length} structure${this.items.length === 1 ? '' : 's'}${this.experiment ? ' and a measured pattern' : ''}.`, 'success');
    } catch (err) { showMessage(err.message); }
  }
  /** Put the settings into every control on the page. */
  _applySettingsToInputs() {
    this.container.querySelectorAll('[data-k]').forEach(el => {
      const v = this.settings[el.dataset.k];
      if (v === undefined) return;
      if (el.type === 'checkbox') el.checked = Boolean(v); else el.value = String(v);
    });
    this._syncVisibility();
  }

  // ── Computation ─────────────────────────────────────────────────────────
  _options() {
    const s = this.settings;
    const custom = s.source === 'custom';
    const lambda = custom ? Number(s.customLambda) : XRAY_SOURCES[s.source].lines[0].lambda;
    const lines = custom ? [{ key: null, lambda, weight: 1 }] : XRAY_SOURCES[s.source].lines.filter((l, i) => i === 0 || s.ka2);
    const mono = s.mono === 'graphite' ? graphiteMonochromatorAngle(lambda) : s.mono === 'custom' ? Number(s.monoAngle) : 0;
    const size = Number(s.size);
    const preferred = Number(s.poR) !== 1 && (s.poH || s.poK || s.poL) ? { hkl: [s.poH, s.poK, s.poL].map(Number), r: Number(s.poR) } : null;
    return {
      lambda, lines, monochromator2Theta: mono, anomalous: s.anomalous, defaultB: Number(s.defaultB) || 0, useIons: s.ions,
      twoThetaMin: Math.max(0.5, Math.min(s.min, s.max - 1)), twoThetaMax: Math.min(175, Math.max(s.max, s.min + 1)), step: Math.max(0.002, s.step),
      preferred, profile: { U: Number(s.U), V: Number(s.V), W: Number(s.W), sizeNm: size > 0 ? size : Infinity, strain: (Number(s.strain) || 0) / 100 },
    };
  }

  _computeAll() {
    const opts = this._options();
    this.items.forEach(item => {
      try { item.result = simulatePattern(item.structure, opts); item.error = null; }
      catch (err) { item.result = null; item.error = err.message; }
    });
    this.lastOptions = opts;
    this._refresh();
  }

  _refresh() {
    this._renderList();
    this._renderTabs();
    this._renderTable();
    this._draw();
    const head = this.container.querySelector('[data-heading]');
    const o = this.lastOptions;
    if (head) {
      head.innerHTML = this.items.length
        ? `<strong>Powder pattern · ${this.items.length} structure${this.items.length > 1 ? 's' : ''}</strong><span>λ = ${o ? o.lambda.toFixed(5) : ''} Å${o && o.lines.length > 1 ? ' + Kα₂' : ''} · ${o?.monochromator2Theta ? `monochromator 2θm = ${o.monochromator2Theta.toFixed(1)}°` : 'no monochromator'} · drag to zoom</span>`
        : '<strong>Powder pattern</strong><span>Load a structure or pick an example</span>';
    }
  }

  // ── Side lists ──────────────────────────────────────────────────────────
  _renderList() {
    const list = this.container.querySelector('[data-list]');
    list.innerHTML = this.items.map(item => `
      <div class="xrd-item ${item.id === this.activeId ? 'active' : ''}" data-id="${item.id}" title="Click to show its reflection list">
        <input type="checkbox" data-vis ${item.visible ? 'checked' : ''} aria-label="Show ${esc(item.label)}">
        <input type="color" data-colour value="${item.colour}" aria-label="Colour of ${esc(item.label)}">
        <div class="xrd-item-text"><strong>${esc(item.label)}</strong>
          <small>${esc(item.format)} · ${item.structure.atoms.length} atoms${item.structure.symmetryCount > 1 ? ` · ${item.structure.symmetryCount} sym. ops` : ''}${item.result ? ` · ${item.result.reflections.length} peaks` : ''}</small>
          ${item.error ? `<em class="err">${esc(item.error)}</em>` : ''}
          ${item.warnings.map(w => `<em>${esc(w)}</em>`).join('')}
        </div>
        <button type="button" class="xrd-x" data-remove title="Remove">✕</button>
      </div>`).join('');
  }

  _renderExperiment() {
    const box = this.container.querySelector('[data-exp]');
    box.innerHTML = this.experiment ? `
      <div class="xrd-item"><input type="checkbox" data-exp-vis ${this.experiment.visible ? 'checked' : ''} aria-label="Show measured pattern">
        <span class="xrd-exp-swatch"></span>
        <div class="xrd-item-text"><strong>${esc(this.experiment.name)}</strong><small>${this.experiment.x.length} points · scaled to 0–100</small></div>
        <button type="button" class="xrd-x" data-exp-remove title="Remove">✕</button></div>` : '';
  }

  _renderTabs() {
    const tabs = this.container.querySelector('[data-tabs]');
    tabs.innerHTML = this.items.map(item => `<button type="button" data-tab="${item.id}" class="${item.id === this.activeId ? 'active' : ''}"><i style="background:${item.colour}"></i>${esc(item.label)}</button>`).join('');
  }

  _renderTable() {
    const wrap = this.container.querySelector('[data-table-wrap]'), table = this.container.querySelector('[data-table]');
    const item = this.items.find(i => i.id === this.activeId) || this.items[0];
    wrap.hidden = !item;
    if (!item) return;
    this.container.querySelectorAll('[data-tab]').forEach(t => t.classList.toggle('active', Number(t.dataset.tab) === item.id));
    if (!item.result) { table.innerHTML = `<tbody><tr><td>${esc(item.error || 'No result')}</td></tr></tbody>`; return; }
    const rows = item.result.reflections.filter(p => p.relative >= (Number(this.settings.threshold) || 0));
    table.innerHTML = `<thead><tr><th>#</th><th>h k l</th><th>2θ (°)</th><th>d (Å)</th><th>|F|</th><th>Mult.</th><th>I (%)</th><th></th></tr></thead>
      <tbody>${rows.map((p, i) => `<tr data-tt="${p.twoTheta}"><td>${i + 1}</td><td>${p.hkl.join(' ')}</td><td>${fmt(p.twoTheta, 3)}</td><td>${fmt(p.d, 4)}</td><td>${fmt(p.F, 2)}</td><td>${p.multiplicity}</td><td>${fmt(p.relative, 1)}</td>
        <td><span class="xrd-bar" style="width:${Math.max(1, p.relative)}%;background:${item.colour}"></span></td></tr>`).join('')}</tbody>`;
  }

  // ── Plot ────────────────────────────────────────────────────────────────
  _axisValue(tt) {
    const ax = this.settings.axis, lambda = this.lastOptions?.lambda || 1.5406;
    if (ax === 'd') return dFromTwoTheta(tt, lambda);
    if (ax === 'q') return 4 * Math.PI * Math.sin(tt * Math.PI / 360) / lambda;
    return tt;
  }

  _theme(paper) {
    if (paper) return { bg: '#ffffff', fg: '#111111', dim: '#555555', grid: '#e6e6e6', exp: '#222222' };
    const cs = getComputedStyle(document.documentElement);
    const v = (n, f) => cs.getPropertyValue(n).trim() || f;
    return { bg: v('--bg-deep', '#0b1118'), fg: v('--text', '#e8eef3'), dim: v('--text-dim', '#8a9aa8'), grid: v('--border', '#1f2a36'), exp: v('--text-mid', '#c7d0d8') };
  }

  _figure(width, height, paper = false) {
    const o = this.lastOptions, items = this.items.filter(i => i.visible && i.result);
    const exp = this.experiment?.visible ? this.experiment : null;
    if (!o || (!items.length && !exp)) return null;
    const th = this._theme(paper), ax = this.settings.axis;
    const range = this.view || [o.twoThetaMin, o.twoThetaMax];
    const m = { l: 62, r: 22, t: 18, b: 54 };
    const W = width - m.l - m.r, H = height - m.t - m.b;
    const xa = this._axisValue(range[0]), xb = this._axisValue(range[1]);
    const X = tt => m.l + W * (this._axisValue(tt) - xa) / (xb - xa);
    const stack = this.settings.layout === 'stack' && items.length > 1;
    const n = Math.max(1, items.length) + (exp && stack ? 1 : 0);
    const band = stack ? H / n : H, tickH = Math.min(10, band * 0.08);
    const parts = [];
    const font = `font-family:${FIG_FONT}`;
    parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${th.bg}"/>`);
    // grid + x ticks
    const ticks = niceTicks(Math.min(xa, xb), Math.max(xa, xb), Math.max(4, Math.floor(W / 90)));
    ticks.forEach(t => {
      const x = m.l + W * (t - xa) / (xb - xa);
      parts.push(`<line x1="${x}" y1="${m.t}" x2="${x}" y2="${m.t + H}" stroke="${th.grid}" stroke-width="1"/>`);
      parts.push(`<line x1="${x}" y1="${m.t + H}" x2="${x}" y2="${m.t + H + 5}" stroke="${th.fg}" stroke-width="1.2"/>`);
      parts.push(`<text x="${x}" y="${m.t + H + 19}" text-anchor="middle" font-size="12" fill="${th.fg}" style="${font}">${trimNum(t)}</text>`);
    });
    const xLabel = ax === 'd' ? 'd (Å)' : ax === 'q' ? 'Q (Å⁻¹)' : '2θ (°)';
    // titles and labels go through the shared LaTeX-style text engine (\ce{}, \alpha, _{ }, ^{ } …)
    const tx = (text, x, y, size, extra = {}) => texSvg(text, { x, y, size, family: FIG_FONT, color: th.fg, ...extra });
    parts.push(tx(`${xLabel}${ax === '2theta' ? ` — λ = ${o.lambda.toFixed(4)} Å` : ''}`, m.l + W / 2, height - 12, 13, { anchor: 'middle' }));
    parts.push(tx('Intensity (a.u.)', 18, m.t + H / 2, 13, { anchor: 'middle', rotate: -90 }));
    parts.push(`<defs><clipPath id="xrd-clip"><rect x="${m.l}" y="${m.t}" width="${W}" height="${H}"/></clipPath></defs>`);

    const drawLine = (xs, ys, y0, scale, colour, widthPx = 1.4, dash = '') => {
      let d = '', started = false;
      for (let i = 0; i < xs.length; i++) {
        const tt = xs[i]; if (tt < range[0] - 1 || tt > range[1] + 1) continue;
        const x = X(tt), y = y0 - ys[i] * scale;
        d += `${started ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`; started = true;
      }
      if (d) parts.push(`<path d="${d}" fill="none" stroke="${colour}" stroke-width="${widthPx}" stroke-linejoin="round" ${dash ? `stroke-dasharray="${dash}"` : ''} clip-path="url(#xrd-clip)"/>`);
    };
    // y scale: max within view → 92 % of band
    const viewMax = (xs, ys) => { let mx = 1e-9; for (let i = 0; i < xs.length; i++) if (xs[i] >= range[0] && xs[i] <= range[1] && ys[i] > mx) mx = ys[i]; return mx; };
    const legend = [];
    if (exp) {
      const y0 = stack ? m.t + H : m.t + H - (items.length ? 0 : 0);
      const sc = (band - tickH * 2.5) * 0.92 / viewMax(exp.x, exp.y);
      drawLine(exp.x, exp.y, stack ? y0 : m.t + H, sc, th.exp, 1.1);
      legend.push({ label: `Measured: ${exp.name}`, colour: th.exp });
    }
    items.forEach((item, idx) => {
      const level = stack ? idx + (exp ? 1 : 0) : 0;
      const y0 = m.t + H - level * band - (stack ? 0 : 0);
      const baseY = y0 - tickH * 2.2;
      const sc = (band - tickH * 3) * 0.92 / viewMax(item.result.x, item.result.y);
      drawLine(item.result.x, item.result.y, baseY, sc, item.colour, 1.5);
      // reflection ticks (Kα1)
      const tickRow = stack ? baseY + tickH * 0.6 : m.t + H - tickH * (items.length - idx) * 1.25;
      item.result.reflections.forEach(p => {
        if (p.twoTheta < range[0] || p.twoTheta > range[1] || p.relative < 0.05) return;
        const x = X(p.twoTheta);
        parts.push(`<line x1="${x.toFixed(2)}" y1="${tickRow.toFixed(2)}" x2="${x.toFixed(2)}" y2="${(tickRow + tickH).toFixed(2)}" stroke="${item.colour}" stroke-width="1"/>`);
      });
      if (stack) parts.push(tx(item.label, m.l + W - 6, y0 - band + 16, 12, { anchor: 'end', weight: 'bold', color: item.colour }));
      legend.push({ label: item.label, colour: item.colour });
    });
    if (!stack && legend.length > 1) {
      parts.push(`<rect x="${m.l + W - 196}" y="${m.t + 4}" width="190" height="${legend.length * 17 + 8}" rx="4" fill="${th.bg}" fill-opacity="0.85" stroke="${th.grid}"/>`);
      legend.forEach((l, i) => {
        const y = m.t + 18 + i * 17;
        const plain = texPlain(l.label), text = plain.length > 26 ? texLiteral(`${plain.slice(0, 25)}…`) : l.label;
        parts.push(`<line x1="${m.l + W - 188}" y1="${y - 4}" x2="${m.l + W - 166}" y2="${y - 4}" stroke="${l.colour}" stroke-width="2.4"/>`);
        parts.push(tx(text, m.l + W - 160, y, 12));
      });
    } else if (stack && exp) {
      parts.push(`<text x="${m.l + W - 6}" y="${(m.t + H - band + 16).toFixed(1)}" text-anchor="end" font-size="12" font-weight="bold" fill="${th.exp}" style="${font}">Measured</text>`);
    }
    parts.push(`<rect x="${m.l}" y="${m.t}" width="${W}" height="${H}" fill="none" stroke="${th.fg}" stroke-width="1.2"/>`);
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`, geom: { m, W, H, range, X } };
  }

  _draw() {
    const plot = this.container.querySelector('[data-plot]'); if (!plot) return;
    const svg = plot.querySelector('[data-svg]');
    const { width, height } = plot.getBoundingClientRect();
    const fig = width > 50 && height > 50 ? this._figure(Math.round(width), Math.round(height)) : null;
    plot.querySelector('[data-empty]').hidden = Boolean(fig);
    if (!fig) { svg.innerHTML = ''; svg.removeAttribute('viewBox'); this._geom = null; return; }
    svg.setAttribute('viewBox', `0 0 ${Math.round(width)} ${Math.round(height)}`);
    svg.setAttribute('width', Math.round(width)); svg.setAttribute('height', Math.round(height));
    svg.innerHTML = fig.svg.replace(/^<svg[^>]*>|<\/svg>$/g, '') + '<rect data-brush x="0" y="0" width="0" height="0" fill="rgba(74,163,223,.15)" stroke="rgba(74,163,223,.6)" visibility="hidden"/><line data-cursor x1="0" x2="0" y1="0" y2="0" stroke="rgba(127,127,127,.6)" stroke-dasharray="3 3" visibility="hidden"/>';
    this._geom = fig.geom;
  }

  _bindPlot() {
    const plot = this.container.querySelector('[data-plot]');
    const toTT = clientX => {
      const g = this._geom; if (!g) return null;
      const rect = plot.getBoundingClientRect(), f = (clientX - rect.left - g.m.l) / g.W;
      // invert monotone X() by bisection (works for 2θ, d and Q axes)
      let lo = g.range[0], hi = g.range[1];
      const target = g.m.l + f * g.W;
      const inc = g.X(hi) > g.X(lo);
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if ((g.X(mid) < target) === inc) lo = mid; else hi = mid; }
      return (lo + hi) / 2;
    };
    let dragStart = null;
    plot.addEventListener('pointerdown', e => { if (!this._geom || e.button !== 0) return; dragStart = e.clientX; plot.setPointerCapture(e.pointerId); });
    plot.addEventListener('pointermove', e => {
      const g = this._geom; if (!g) return;
      const rect = plot.getBoundingClientRect(), x = e.clientX - rect.left;
      const cursor = plot.querySelector('[data-cursor]'), tip = plot.querySelector('[data-tip]');
      if (x < g.m.l || x > g.m.l + g.W) { cursor?.setAttribute('visibility', 'hidden'); tip.hidden = true; }
      else {
        cursor?.setAttribute('x1', x); cursor?.setAttribute('x2', x); cursor?.setAttribute('y1', g.m.t); cursor?.setAttribute('y2', g.m.t + g.H); cursor?.setAttribute('visibility', 'visible');
        const tt = toTT(e.clientX), lambda = this.lastOptions.lambda;
        const tol = Math.max(0.15, (g.range[1] - g.range[0]) / 150);
        const near = this.items.filter(i => i.visible && i.result).map(i => {
          const p = i.result.reflections.reduce((b, q) => (!b || Math.abs(q.twoTheta - tt) < Math.abs(b.twoTheta - tt) ? q : b), null);
          return p && Math.abs(p.twoTheta - tt) <= tol && p.relative >= 0.05 ? `<div><i style="background:${i.colour}"></i><b>${esc(i.label)}</b> (${p.hkl.join(' ')}) · 2θ ${p.twoTheta.toFixed(3)}° · d ${p.d.toFixed(4)} Å · I ${p.relative.toFixed(1)} % · m ${p.multiplicity}</div>` : '';
        }).join('');
        tip.innerHTML = `<div class="xrd-tip-pos">2θ ${tt.toFixed(3)}° · d ${dFromTwoTheta(tt, lambda).toFixed(4)} Å</div>${near}`;
        tip.hidden = false;
        const tw = tip.offsetWidth;
        tip.style.left = `${Math.min(rect.width - tw - 8, Math.max(8, x + 14))}px`;
        tip.style.top = `${g.m.t + 8}px`;
      }
      if (dragStart !== null) {
        const brush = plot.querySelector('[data-brush]'), x0 = dragStart - rect.left;
        brush.setAttribute('x', Math.min(x0, x)); brush.setAttribute('width', Math.abs(x - x0));
        brush.setAttribute('y', g.m.t); brush.setAttribute('height', g.H); brush.setAttribute('visibility', 'visible');
      }
    });
    plot.addEventListener('pointerup', e => {
      if (dragStart === null) return;
      const a = toTT(dragStart), b = toTT(e.clientX); dragStart = null;
      if (a !== null && Math.abs(e.clientX - (plot.getBoundingClientRect().left)) >= 0 && Math.abs(b - a) > 0.05) this.view = [Math.min(a, b), Math.max(a, b)];
      this._draw();
    });
    plot.addEventListener('pointerleave', () => { plot.querySelector('[data-cursor]')?.setAttribute('visibility', 'hidden'); plot.querySelector('[data-tip]').hidden = true; });
    plot.addEventListener('dblclick', () => { this.view = null; this._draw(); });
  }

  _bindSplitter() {
    const split = this.container.querySelector('.xrd-splitter'), side = this.container.querySelector('.xrd-controls');
    split.addEventListener('pointerdown', e => {
      split.setPointerCapture(e.pointerId);
      const start = e.clientX, w0 = side.getBoundingClientRect().width;
      const move = ev => { side.style.width = `${Math.max(280, Math.min(620, w0 + ev.clientX - start))}px`; };
      const up = () => { split.removeEventListener('pointermove', move); split.removeEventListener('pointerup', up); this._draw(); };
      split.addEventListener('pointermove', move); split.addEventListener('pointerup', up);
    });
  }

  // ── Export ──────────────────────────────────────────────────────────────
  _toggleMenu(force) {
    const menu = this.container.querySelector('[data-menu]');
    const open = force ?? menu.hidden;
    menu.hidden = !open;
    if (open) {
      this._closeMenu = ev => { if (!ev.target.closest('.xrd-menu-wrap')) this._toggleMenu(false); };
      setTimeout(() => document.addEventListener('pointerdown', this._closeMenu, true));
    } else if (this._closeMenu) document.removeEventListener('pointerdown', this._closeMenu, true);
  }

  _export(kind) {
    const items = this.items.filter(i => i.result);
    if (!items.length) { showMessage('Load a structure first.', 'warning'); return; }
    const base = items.length === 1 ? `${slug(items[0].label)}_xrd` : 'padarthkhoj_xrd';
    if (kind === 'pattern' || kind === 'plot') {
      const text = this._csvText('pattern', items);
      if (kind === 'plot') openInPlotter({ name: `${base} pattern`, text: text.replace('2theta_deg', '2θ (°)'), yLabel: 'Intensity (a.u.)' });
      else download(`${base}_pattern.csv`, text, 'text/csv');
    } else if (kind === 'refl') {
      download(`${base}_reflections.csv`, this._csvText('refl', items), 'text/csv');
    } else {
      const fig = this._figure(1000, 140 + 220 * Math.max(1, this.settings.layout === 'stack' ? items.filter(i => i.visible).length + (this.experiment?.visible ? 1 : 0) : 1.6), true);
      if (!fig) return;
      if (kind === 'svg') { download(`${base}.svg`, fig.svg, 'image/svg+xml'); return; }
      if (kind === 'figure') {
        // drawn at 600 px = 15.9 cm wide (96 px per inch), so its 12 px text lands at 9 pt in the Figure Maker
        const n = Math.max(1, this.settings.layout === 'stack' ? items.filter(i => i.visible).length + (this.experiment?.visible ? 1 : 0) : 1.6), small = this._figure(600, Math.round(90 + 130 * n), true);
        if (small) sendToFigureMaker({ name: items.length === 1 ? `${items[0].label} XRD` : 'XRD patterns', svg: small.svg,
          data: [{ name: `${base}_pattern.csv`, text: this._csvText('pattern', items) }, { name: `${base}_reflections.csv`, text: this._csvText('refl', items) }],
          source: { tool: 'xrd', key: 'xrd', label: 'XRD Simulator', page: 'xrd-simulator', project: buildProject('xrd', this._projectData()) } });
        return;
      }
      const img = new Image(), scale = 3.125; // 1000 px wide → 3125 px ≈ 10.4 in at 300 dpi
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width * scale; canvas.height = img.height * scale;
        const ctx = canvas.getContext('2d'); ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
        canvas.toBlob(blob => downloadBlob(`${base}.png`, blob), 'image/png');
      };
      img.onerror = () => showMessage('The PNG could not be created in this browser; export SVG instead.');
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fig.svg)}`;
    }
  }
}

function niceTicks(a, b, count) {
  const span = b - a, raw = span / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => span / x <= count) || 10 * mag;
  const out = [];
  for (let t = Math.ceil(a / step) * step; t <= b + 1e-9; t += step) out.push(+t.toFixed(10));
  return out;
}
function trimNum(t) { return String(+t.toFixed(4)); }
function download(name, text, type) { downloadBlob(name, new Blob([text], { type })); }
function downloadBlob(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
