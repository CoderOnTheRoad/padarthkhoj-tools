// ─────────────────────────────────────────────────────────────────────────────
// Shared UI for DOS smoothing + window integration, used by the Scientific DOS
// Plotter and the PDOS Analyzer: the settings panel, the results table, the
// drag-to-select window on the plot, and small drawing helpers that work on a
// CanvasRenderingContext2D or the VectorContext used for SVG export.
// ─────────────────────────────────────────────────────────────────────────────
import { FWHM_PER_SIGMA, monotoneTangents, SMOOTHING_METHODS, smoothingSettings, WINDOW_PRESETS } from './dosAnalysis.js';
import { escapeHTML } from './html.js';
import { helpButton } from './uiKit.js';
import { fillTex } from './texText.js';

export function defaultDosAnalysisSettings() {
  return {
    smoothMethod: 'gaussian', smoothSigma: 0.1, smoothWindow: 11, smoothOrder: 3, showRawUnderlay: false, splineLine: false,
    intEnabled: false, intMin: -1, intMax: 0, shadeTarget: 'total', showCumulative: false, showElements: false,
  };
}

/** Pick only the analysis keys (with defaults) from any object, e.g. a figure style. Older saved settings (smoothKind) still load. */
export function pickDosAnalysisSettings(source = {}) {
  const base = defaultDosAnalysisSettings(); const out = {};
  for (const key of Object.keys(base)) out[key] = source[key] ?? base[key];
  out.smoothSigma = Math.max(0, Math.min(0.5, Number(out.smoothSigma) || 0));
  if (source.smoothMethod === undefined && source.smoothKind !== undefined) out.smoothMethod = smoothingSettings(source).method;
  if (!SMOOTHING_METHODS.some(m => m.id === out.smoothMethod)) out.smoothMethod = base.smoothMethod;
  let w = Math.max(3, Math.min(101, Math.round(Number(out.smoothWindow) || base.smoothWindow))); if (w % 2 === 0) w += 1; out.smoothWindow = Math.min(101, w);
  out.smoothOrder = Math.max(0, Math.min(6, out.smoothWindow - 1, Math.round(Number(out.smoothOrder)))); if (!Number.isFinite(out.smoothOrder)) out.smoothOrder = base.smoothOrder;
  for (const key of ['intMin', 'intMax']) { const v = Number(out[key]); out[key] = Number.isFinite(v) ? v : base[key]; }
  if (typeof out.shadeTarget !== 'string' || !out.shadeTarget) out.shadeTarget = 'total';
  return out;
}

/** Does a curve get shaded for this target? target: 'total' | 'all' | 'curve:<base name>'. */
export function isShaded(target, { base, isTotal }) {
  if (target === 'all') return true;
  if (target === 'total' || !target) return Boolean(isTotal);
  return target === `curve:${base}`;
}

/** The ? texts, kept together so they read consistently. */
export const DOS_ANALYSIS_HELP = {
  method: { title: 'Smoothing method', html: '<p>Smoothing changes only how the curves look. Integrals, shares and band edges always use the raw data.</p><ul><li><b>Gaussian / Lorentzian broadening</b> spreads every point over a width σ, like the smearing of a DFT run: peaks become wider and lower, and the area under each curve stays exactly the same.</li><li><b>Savitzky–Golay</b> (as in Origin) fits a small polynomial through each window of points. It removes noise but keeps peak positions, heights and shoulders.</li><li><b>Adjacent averaging</b> replaces each point by the mean of the points in its window.</li></ul>' },
  sigma: { title: 'σ (broadening width)', html: '<p>σ is the standard deviation of the Gaussian in eV. The Lorentzian uses the same full width at half maximum, FWHM = 2.355 σ. σ = 0 shows the raw data; 0.05–0.2 eV is usual.</p>' },
  window: { title: 'Window and polynomial order', html: '<p><b>Points</b>: how many data points each window holds (an odd number). Larger windows smooth more.</p><p><b>Order</b> (Savitzky–Golay): the degree of the fitted polynomial. Higher orders follow sharp peaks more closely and smooth less; 2–4 is usual. Order 0 is the same as adjacent averaging.</p><p>Both methods work on points, so they assume evenly spaced energies, as in projwfc.x and DOSCAR files. Near the ends, Savitzky–Golay uses the polynomial of the first or last full window and averaging uses a smaller window. The area is kept to within rounding when the DOS goes to zero at the ends of the data.</p>' },
  raw: { title: 'Raw curve behind', html: '<p>Draws the unsmoothed data as a faint line under each smoothed curve, so you can see what the smoothing changed.</p>' },
  spline: { title: 'Spline line', html: '<p>Joins the points with a smooth curve that passes through every point and never overshoots between them (like Origin\'s “Spline” line connection). Only the drawing changes; the data and every number are untouched. It works with or without smoothing, and is included in PNG and SVG exports.</p>' },
  integrate: { title: 'Integration window', html: '<p>Shades an energy range and integrates the DOS over it: ∫DOS dE by the trapezoid rule on the <b>raw</b> data, with the window ends interpolated.</p><p>Drag across the plot to set the range, drag a dashed edge to move it, or type the limits. For spin-polarised data the table lists up, |down| and their sum; % is each orbital\'s share of the window.</p>' },
  presets: { title: 'Window presets', html: '<ul><li><b>Up to E<sub>F</sub></b>: from the bottom of the data to E<sub>F</sub>. With a total DOS this is the filled part of ∫DOS in the energy range covered. It equals a number of electrons only if the DOS is normalized to electrons (check the spin convention).</li><li><b>Valence band</b>: the block of states below the valence-band maximum, down to the first gap of at least 1 eV.</li><li><b>Conduction band</b>: the block above the conduction-band minimum, up to the first gap of at least 1 eV.</li><li><b>±1 eV around E<sub>F</sub></b>.</li></ul><p>In a metal both bands start at E<sub>F</sub>.</p>' },
  shade: { title: 'What is shaded', html: '<p>Choose which curves are shaded in the window: the <b>total</b> only, <b>every visible curve</b>, or <b>one curve</b>. When the data have no total channel, a dashed total line (the sum of the channels) is drawn so it can be shaded. The table always lists every curve.</p>' },
  cumulative: { title: 'Cumulative ∫DOS curve', html: '<p>Adds the running integral of the total DOS from the bottom of the data, ∫DOS dE, as a dotted line with its own axis on the right. For a total DOS its value at E<sub>F</sub> is the filled part of ∫DOS in the energy range covered. It equals a number of electrons only if the DOS is normalized to electrons (check the spin convention).</p>' },
  elements: { title: 'Element (species) curves', html: '<p>When the selected atoms belong to more than one element, this draws one dashed curve per element: the summed PDOS of all selected atoms of that element (for example all Fe and all O). Each element also gets a row and a share (%) in the table. Without it you see the orbital channels (s, p, d …) summed over all selected atoms.</p>' },
  edges: { title: 'Band edges', html: '<p>Found from the raw total DOS: a state counts when the DOS is above 1 % of its maximum. If the DOS at E<sub>F</sub> is above that, the material is treated as a metal. The valence/conduction presets and the smoothing warning use these edges.</p>' },
};

const fmt = (value, digits = 4) => value === null || value === undefined || !Number.isFinite(value) ? '—' : Number(value).toFixed(digits);

export class DosAnalysisPanel {
  /**
   * @param {object} options
   * @param {HTMLElement} options.host element to render into
   * @param {() => object} options.getSettings current settings
   * @param {(patch: object) => void} options.onChange apply a settings patch and redraw
   * @param {(id: string) => ({eMin:number,eMax:number}|null)} options.computePreset
   * @param {() => void} options.onExportCsv
   * @param {boolean} [options.elementsOption] show the "element curves" checkbox
   * @param {string} [options.fermiNote] one line on where E_F is
   */
  constructor(options) { this.o = options; this.results = null; }

  render() {
    const host = this.o.host; const help = key => `<span class="dosa-help-slot" data-help="${key}"></span>`;
    host.innerHTML = `<div class="dosa-panel">
      <div class="dosa-block"><div class="dosa-title">Smoothing <em>display only</em></div>
        <label class="dosa-field"><span>Method ${help('method')}</span><select data-dosa="smoothMethod">${SMOOTHING_METHODS.map(m => `<option value="${m.id}">${escapeHTML(m.label)}</option>`).join('')}</select></label>
        <div data-dosa-group="sigma"><label class="dosa-slider"><span>σ ${help('sigma')}</span><input type="range" min="0" max="0.5" step="0.01" data-dosa="smoothSigma"><input type="number" min="0" max="0.5" step="0.01" data-dosa-number="smoothSigma"><span>eV</span></label></div>
        <div data-dosa-group="window"><label class="dosa-slider"><span>Points ${help('window')}</span><input type="range" min="3" max="101" step="2" data-dosa="smoothWindow"><input type="number" min="3" max="101" step="2" data-dosa-number="smoothWindow"><span></span></label>
          <label class="dosa-slider" data-dosa-group="order"><span>Order</span><input type="range" min="0" max="6" step="1" data-dosa="smoothOrder"><input type="number" min="0" max="6" step="1" data-dosa-number="smoothOrder"><span></span></label></div>
        <small class="dosa-help" data-dosa-width></small>
        <label class="dosa-check"><input type="checkbox" data-dosa="showRawUnderlay"> Show raw curve faintly behind ${help('raw')}</label>
        <label class="dosa-check"><input type="checkbox" data-dosa="splineLine"> Spline line ${help('spline')}</label>
        <div class="dosa-warnings" data-dosa-warnings></div>
      </div>
      <div class="dosa-block"><div class="dosa-title">Integration window</div>
        <label class="dosa-check"><input type="checkbox" data-dosa="intEnabled"> Shade and integrate a window ${help('integrate')}</label>
        <div class="dosa-grid2"><label><span>From (eV)</span><input type="number" step="0.01" data-dosa-number="intMin"></label><label><span>To (eV)</span><input type="number" step="0.01" data-dosa-number="intMax"></label></div>
        <div class="dosa-label">Presets ${help('presets')}</div>
        <div class="dosa-presets">${WINDOW_PRESETS.map(p => `<button type="button" data-dosa-preset="${p.id}">${escapeHTML(p.label).replace('E_F', 'E<sub>F</sub>')}</button>`).join('')}</div>
        <label class="dosa-field"><span>Shade ${help('shade')}</span><select data-dosa="shadeTarget"></select></label>
        <label class="dosa-check"><input type="checkbox" data-dosa="showCumulative"> Cumulative ∫DOS curve (right axis) ${help('cumulative')}</label>
        ${this.o.elementsOption ? `<label class="dosa-check"><input type="checkbox" data-dosa="showElements"> Draw element (species) curves ${help('elements')}</label>` : ''}
        <small class="dosa-help">Drag across the plot to set the window; drag an edge to move it.${this.o.fermiNote ? ` ${escapeHTML(this.o.fermiNote)}` : ''}</small>
        <div class="dosa-edges"><span data-dosa-edges></span> ${help('edges')}</div>
        <div class="dosa-table-wrap"><table class="dosa-table" data-dosa-table></table></div>
        <button type="button" class="dosa-export" data-dosa-export>Export integrals CSV</button>
      </div>
    </div>`;
    host.querySelectorAll('[data-help]').forEach(slot => { const h = DOS_ANALYSIS_HELP[slot.dataset.help]; if (h) helpButton(h.html, { title: h.title, host: slot }); });
    host.querySelectorAll('.dosa-help-slot').forEach(slot => slot.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); })); // a ? inside a label must not toggle its check box
    this._shadeOptions(); this.sync();
    const set = patch => { this.o.onChange(patch); this.sync(); };
    const num = (key, clamp = v => v) => value => { const v = Number(value); return Number.isFinite(v) ? set({ [key]: clamp(v) }) : null; };
    const odd = v => { let w = Math.max(3, Math.min(101, Math.round(v))); if (w % 2 === 0) w += 1; return Math.min(101, w); };
    const setters = { smoothSigma: num('smoothSigma', v => Math.max(0, Math.min(0.5, v))), smoothWindow: num('smoothWindow', odd), smoothOrder: num('smoothOrder', v => Math.max(0, Math.min(6, Math.round(v)))) };
    for (const key of Object.keys(setters)) {
      host.querySelector(`[data-dosa="${key}"]`).addEventListener('input', e => setters[key](e.target.value));
      host.querySelector(`[data-dosa-number="${key}"]`).addEventListener('change', e => setters[key](e.target.value));
    }
    host.querySelector('[data-dosa="smoothMethod"]').addEventListener('change', e => { const patch = { smoothMethod: e.target.value }; if ((e.target.value === 'gaussian' || e.target.value === 'lorentzian') && !(this.o.getSettings().smoothSigma > 0)) patch.smoothSigma = 0.1; set(patch); });
    host.querySelector('[data-dosa="shadeTarget"]').addEventListener('change', e => set({ shadeTarget: e.target.value }));
    for (const key of ['showRawUnderlay', 'splineLine', 'intEnabled', 'showCumulative', 'showElements']) host.querySelector(`[data-dosa="${key}"]`)?.addEventListener('change', e => set({ [key]: e.target.checked }));
    for (const key of ['intMin', 'intMax']) host.querySelector(`[data-dosa-number="${key}"]`).addEventListener('change', e => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ [key]: v, intEnabled: true }); });
    host.querySelectorAll('[data-dosa-preset]').forEach(button => button.addEventListener('click', () => {
      const w = this.o.computePreset(button.dataset.dosaPreset);
      if (w && Number.isFinite(w.eMin) && Number.isFinite(w.eMax) && w.eMax > w.eMin) set({ intMin: round(w.eMin), intMax: round(w.eMax), intEnabled: true });
      else this._setWarnings([...(this.results?.warnings || []), 'This preset needs a band edge that could not be found in the loaded data.']);
    }));
    host.querySelector('[data-dosa-export]').addEventListener('click', () => this.o.onExportCsv());
    if (this.results) this.setResults(this.results);
  }

  /** Push current settings into the inputs (after a drag, preset, undo, …). */
  sync() {
    const host = this.o.host; const s = this.o.getSettings(); const panel = host.querySelector('.dosa-panel'); if (!panel) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const value = (sel, v) => host.querySelectorAll(sel).forEach(el => { if (el !== active) el.value = v; });
    for (const key of ['smoothSigma', 'smoothWindow', 'smoothOrder', 'intMin', 'intMax']) value(`[data-dosa="${key}"], [data-dosa-number="${key}"]`, s[key]);
    value('[data-dosa="smoothMethod"]', s.smoothMethod);
    const shade = host.querySelector('[data-dosa="shadeTarget"]'); if (shade && ![...shade.options].some(o => o.value === s.shadeTarget)) this._shadeOptions();
    if (shade) shade.value = s.shadeTarget;
    for (const key of ['showRawUnderlay', 'splineLine', 'intEnabled', 'showCumulative', 'showElements']) { const el = host.querySelector(`[data-dosa="${key}"]`); if (el) el.checked = Boolean(s[key]); }
    const m = s.smoothMethod; const broad = m === 'gaussian' || m === 'lorentzian';
    host.querySelector('[data-dosa-group="sigma"]').hidden = !broad;
    host.querySelector('[data-dosa-group="window"]').hidden = !(m === 'savgol' || m === 'average');
    host.querySelector('[data-dosa-group="order"]').hidden = m !== 'savgol';
    host.querySelector('[data-dosa-width]').textContent = m === 'none' ? 'Raw data' : broad ? (s.smoothSigma > 0 ? `FWHM ${(s.smoothSigma * FWHM_PER_SIGMA).toFixed(3)} eV · area under each curve is kept` : 'σ = 0: raw data') : m === 'savgol' ? `${s.smoothWindow}-point window, order ${Math.min(s.smoothOrder, s.smoothWindow - 1)}` : `${s.smoothWindow}-point moving average`;
    panel.classList.toggle('dosa-window-off', !s.intEnabled);
  }

  /** Shade drop-down: total, all, and one entry per curve in the table. */
  _shadeOptions() {
    const select = this.o.host.querySelector('[data-dosa="shadeTarget"]'); if (!select) return;
    const seen = new Set(); const curves = (this.results?.rows || []).filter(r => !r.isTotal && !seen.has(r.base) && seen.add(r.base));
    const s = this.o.getSettings();
    const options = [['total', 'Total only'], ['all', 'All visible curves'], ...curves.map(r => [`curve:${r.base}`, `${r.kind === 'element' ? 'Element' : 'Curve'}: ${r.label ?? r.base}`])];
    if (s.shadeTarget.startsWith('curve:') && !options.some(([v]) => v === s.shadeTarget)) options.push([s.shadeTarget, `Curve: ${s.shadeTarget.slice(6)}`]);
    const html = options.map(([v, l]) => `<option value="${escapeHTML(v)}">${escapeHTML(l)}</option>`).join('');
    if (select.innerHTML !== html) { select.innerHTML = html; select.value = s.shadeTarget; }
  }

  /** @param {{rows: object[], warnings: string[], edges: object|null, edgeSource?: string}} results */
  setResults(results) {
    this.results = results; const host = this.o.host; if (!host.querySelector('.dosa-panel')) return;
    this._setWarnings(results.warnings || []); this._shadeOptions();
    const e = results.edges;
    host.querySelector('[data-dosa-edges]').innerHTML = e ? (e.metal ? `Metallic at E<sub>F</sub> (DOS = ${fmt(e.dosAtFermi, 3)})` : `VBM ${fmt(e.vbm, 3)} eV · CBM ${fmt(e.cbm, 3)} eV · gap ${fmt(e.gap, 3)} eV`) + `<small> from raw ${escapeHTML(results.edgeSource || 'total DOS')}</small>` : '';
    const s = this.o.getSettings(); const table = host.querySelector('[data-dosa-table]');
    if (!s.intEnabled || !results.rows?.length) { table.innerHTML = s.intEnabled ? '<tr><td>No visible curves.</td></tr>' : ''; return; }
    const spin = results.rows.some(r => r.spin); const multi = new Set(results.rows.map(r => r.dataset ?? '')).size > 1;
    table.innerHTML = `<thead><tr><th>Curve</th>${spin ? '<th>↑</th><th>|↓|</th>' : ''}<th>∫DOS dE</th><th>%</th></tr></thead><tbody>${results.rows.map(r => `<tr class="dosa-${r.kind}"><td><i style="background:${escapeHTML(r.color || 'transparent')}"></i>${escapeHTML(`${multi && r.dataset ? `${r.dataset} · ` : ''}${r.label ?? r.curve}`)}</td>${spin ? `<td>${r.spin ? fmt(r.up) : ''}</td><td>${r.spin ? fmt(r.down) : ''}</td>` : ''}<td><b>${fmt(r.sum)}</b></td><td>${r.sharePct === null ? '' : r.sharePct.toFixed(1)}</td></tr>`).join('')}</tbody>`;
  }

  _setWarnings(list) {
    const box = this.o.host.querySelector('[data-dosa-warnings]'); if (!box) return;
    box.innerHTML = list.map(text => `<div class="dosa-warning">⚠ ${escapeHTML(text)}</div>`).join('');
  }
}

/**
 * Trace a curve on a 2D context (canvas or VectorContext): straight segments, or a
 * monotone spline through every point. `from`/`to` limit the points drawn;
 * `connect` continues the current path (for fills) instead of starting it.
 */
export function traceCurve(ctx, xs, ys, px, py, { spline = false, from = 0, to = xs.length - 1, connect = false } = {}) {
  if (to < from) return;
  if (connect) ctx.lineTo(px(xs[from]), py(ys[from])); else ctx.moveTo(px(xs[from]), py(ys[from]));
  if (!spline || to - from < 2) { for (let i = from + 1; i <= to; i += 1) ctx.lineTo(px(xs[i]), py(ys[i])); return; }
  const sx = xs.slice(from, to + 1); const sy = ys.slice(from, to + 1); const m = monotoneTangents(sx, sy);
  for (let i = 0; i < sx.length - 1; i += 1) {
    const h = (sx[i + 1] - sx[i]) / 3;
    ctx.bezierCurveTo(px(sx[i] + h), py(sy[i] + m[i] * h), px(sx[i + 1] - h), py(sy[i + 1] - m[i + 1] * h), px(sx[i + 1]), py(sy[i + 1]));
  }
}

/** The same as traceCurve, as SVG path data. */
export function svgCurvePath(xs, ys, px, py, { spline = false, connect = false } = {}) {
  const f = v => v.toFixed(2); const n = xs.length; if (!n) return '';
  let d = `${connect ? 'L' : 'M'}${f(px(xs[0]))},${f(py(ys[0]))}`;
  if (!spline || n < 3) { for (let i = 1; i < n; i += 1) d += ` L${f(px(xs[i]))},${f(py(ys[i]))}`; return d; }
  const m = monotoneTangents(xs, ys);
  for (let i = 0; i < n - 1; i += 1) { const h = (xs[i + 1] - xs[i]) / 3; d += ` C${f(px(xs[i] + h))},${f(py(ys[i] + m[i] * h))} ${f(px(xs[i + 1] - h))},${f(py(ys[i + 1] - m[i + 1] * h))} ${f(px(xs[i + 1]))},${f(py(ys[i + 1]))}`; }
  return d;
}

const round = v => Math.round(v * 1e4) / 1e4;

/**
 * Drag on a plot to set an energy window, or drag one of its edges.
 * @param {HTMLCanvasElement} canvas
 * @param {object} o
 * @param {() => ({left:number,right:number,top:number,bottom:number,xMin:number,xMax:number}|null)} o.geometry plot box in CSS px
 * @param {() => ({enabled:boolean,eMin:number,eMax:number})} o.getWindow
 * @param {(eMin:number, eMax:number, final:boolean) => void} o.setWindow
 * @param {(event: PointerEvent) => boolean} [o.accept] return false to leave the event to other handlers
 * @param {() => boolean} [o.windowMode] when given, a new window is drawn only in window mode or with Alt held;
 *   otherwise the drag is left to the pan handler. The edges of an existing window can always be dragged.
 * @param {boolean} [o.pannable] show a hand cursor where a plain drag pans
 * @returns {() => void} detach
 */
export function attachWindowDrag(canvas, o) {
  const drawing = event => !o.windowMode || o.windowMode() || event.altKey;
  const local = event => { const r = canvas.getBoundingClientRect(); return { x: event.clientX - r.left, y: event.clientY - r.top }; };
  const toEnergy = (g, x) => g.xMin + (Math.max(g.left, Math.min(g.right, x)) - g.left) / (g.right - g.left) * (g.xMax - g.xMin);
  const toX = (g, e) => g.left + (e - g.xMin) / (g.xMax - g.xMin) * (g.right - g.left);
  const inside = (g, p) => p.x >= g.left && p.x <= g.right && p.y >= g.top && p.y <= g.bottom;
  const edgeAt = (g, p) => {
    const w = o.getWindow(); if (!w?.enabled) return null;
    const d0 = Math.abs(toX(g, w.eMin) - p.x); const d1 = Math.abs(toX(g, w.eMax) - p.x);
    if (Math.min(d0, d1) > 7) return null; return d0 <= d1 ? 'min' : 'max';
  };
  const down = event => {
    if (event.button !== 0 || (o.accept && !o.accept(event))) return;
    const g = o.geometry(); if (!g) return; const p = local(event); if (!inside(g, p)) return;
    const edge = edgeAt(g, p); if (!edge && !drawing(event)) return;   // a plain drag pans the graph
    event.preventDefault(); event.stopImmediatePropagation(); canvas.setPointerCapture?.(event.pointerId);
    const w = o.getWindow(); const startX = p.x; const anchor = toEnergy(g, p.x);
    let moved = false;
    const current = q => {
      const e = toEnergy(g, q.x);
      if (edge === 'min') return [Math.min(e, w.eMax), Math.max(e, w.eMax)];
      if (edge === 'max') return [Math.min(e, w.eMin), Math.max(e, w.eMin)];
      return [Math.min(anchor, e), Math.max(anchor, e)];
    };
    const move = moveEvent => { const q = local(moveEvent); if (!moved && Math.abs(q.x - startX) < 3) return; moved = true; const [a, b] = current(q); o.setWindow(round(a), round(b), false); };
    const up = upEvent => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); if (moved) { const [a, b] = current(local(upEvent)); if (b > a) o.setWindow(round(a), round(b), true); } };
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  };
  const hover = event => {
    if (event.buttons) return; const g = o.geometry(); if (!g) { canvas.style.cursor = ''; return; }
    const p = local(event); canvas.style.cursor = !inside(g, p) || (o.accept && !o.accept(event)) ? '' : edgeAt(g, p) ? 'ew-resize' : drawing(event) ? 'crosshair' : o.pannable ? 'grab' : '';
  };
  canvas.addEventListener('pointerdown', down, true); canvas.addEventListener('pointermove', hover);
  return () => { canvas.removeEventListener('pointerdown', down, true); canvas.removeEventListener('pointermove', hover); };
}

/**
 * Pan and zoom the energy axis of a plot: drag left / right pans, the wheel zooms about the cursor (with
 * needModifier, only Ctrl / ⌘ + wheel or a trackpad pinch, so the page still scrolls), double-click resets.
 * A drag that another handler already took (event.defaultPrevented) is left alone.
 * @param {HTMLCanvasElement} canvas
 * @param {object} o
 * @param {() => ({left:number,right:number,top:number,bottom:number,xMin:number,xMax:number}|null)} o.geometry plot box in CSS px
 * @param {(min:number, max:number, final:boolean) => void} o.setRange
 * @param {() => void} o.reset back to the full range
 * @param {(event: Event) => boolean} [o.accept]
 * @param {boolean} [o.needModifier]
 * @returns {() => void} detach
 */
export function attachPanZoom(canvas, o) {
  const local = event => { const r = canvas.getBoundingClientRect(); return { x: event.clientX - r.left, y: event.clientY - r.top }; };
  const inside = (g, p) => p.x >= g.left && p.x <= g.right && p.y >= g.top && p.y <= g.bottom;
  const ok = event => !o.accept || o.accept(event);
  const down = event => {
    if (event.button !== 0 || event.defaultPrevented || !ok(event)) return;
    const g = o.geometry(); if (!g) return; const p = local(event); if (!inside(g, p)) return;
    event.preventDefault(); canvas.setPointerCapture?.(event.pointerId);
    const span = g.xMax - g.xMin, width = g.right - g.left; let moved = false, last = [g.xMin, g.xMax];
    const move = e => { const dx = local(e).x - p.x; if (!moved && Math.abs(dx) < 3) return; moved = true; canvas.style.cursor = 'grabbing'; const shift = -dx / width * span; last = [round(g.xMin + shift), round(g.xMax + shift)]; o.setRange(last[0], last[1], false); };
    const up = () => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); canvas.style.cursor = ''; if (moved) o.setRange(last[0], last[1], true); };
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  };
  const wheel = event => {
    if (o.needModifier && !event.ctrlKey && !event.metaKey) return;
    const g = o.geometry(); if (!g || !ok(event)) return; const p = local(event); if (!inside(g, p)) return;
    event.preventDefault();
    const anchor = g.xMin + (p.x - g.left) / (g.right - g.left) * (g.xMax - g.xMin), factor = event.deltaY > 0 ? 1.18 : 0.84;
    o.setRange(round(anchor - (anchor - g.xMin) * factor), round(anchor + (g.xMax - anchor) * factor), true);
  };
  const dbl = event => { const g = o.geometry(); if (event.defaultPrevented || !g || !ok(event) || !inside(g, local(event))) return; event.preventDefault(); o.reset(); };
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('wheel', wheel, { passive: false }); canvas.addEventListener('dblclick', dbl);
  return () => { canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('wheel', wheel); canvas.removeEventListener('dblclick', dbl); };
}

/**
 * Draw the window on a 2D context (canvas or VectorContext): a light band,
 * dashed edges and small handles. px maps energy → x; box = {top, bottom}.
 */
export function drawWindowBand(ctx, { px, top, bottom, left, right }, eMin, eMax, colour = '#7a8796') {
  const x0 = Math.max(left, px(eMin)); const x1 = Math.min(right, px(eMax)); if (!(x1 > x0)) return;
  ctx.save(); ctx.fillStyle = colour; ctx.globalAlpha = 0.07; ctx.fillRect(x0, top, x1 - x0, bottom - top);
  ctx.globalAlpha = 0.9; ctx.strokeStyle = colour; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
  for (const x of [px(eMin), px(eMax)]) if (x >= left && x <= right) { ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); }
  ctx.setLineDash([]); ctx.fillStyle = colour;
  for (const x of [px(eMin), px(eMax)]) if (x >= left && x <= right) { ctx.beginPath(); ctx.rect(x - 3, top, 6, 9); ctx.fill(); }
  ctx.restore();
}

/** Fill the area between a curve and y = 0 inside [eMin, eMax] (curve drawn as displayed). */
export function fillUnderCurve(ctx, points, px, py, colour, alpha = 0.22, spline = false) {
  if (!points || points.length < 2) return;
  ctx.save(); ctx.beginPath(); ctx.moveTo(px(points[0].x), py(0));
  traceCurve(ctx, points.map(p => p.x), points.map(p => p.y), px, py, { spline, connect: true });
  ctx.lineTo(px(points.at(-1).x), py(0)); ctx.closePath(); ctx.fillStyle = colour; ctx.globalAlpha = alpha; ctx.fill(); ctx.restore();
}

/** Right-hand axis with ticks for the cumulative ∫DOS curve. */
export function drawCumulativeAxis(ctx, { right, top, bottom }, max, { colour, font, label = '∫DOS dE (states)', ticks = 5 } = {}) {
  ctx.save(); ctx.strokeStyle = colour; ctx.fillStyle = colour; ctx.lineWidth = 1; if (font) ctx.font = font; ctx.textAlign = 'left';
  ctx.beginPath(); ctx.moveTo(right, top); ctx.lineTo(right, bottom); ctx.stroke();
  for (let i = 0; i <= ticks; i += 1) {
    const y = bottom - (bottom - top) * i / ticks; const v = max * i / ticks;
    ctx.beginPath(); ctx.moveTo(right, y); ctx.lineTo(right + 5, y); ctx.stroke();
    ctx.fillText(Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3), right + 8, y + 4);
  }
  ctx.translate(right + 50, (top + bottom) / 2); ctx.rotate(Math.PI / 2); ctx.textAlign = 'center'; fillTex(ctx, label, 0, 0);
  ctx.restore();
}

export function cumulativeAxisMax(values) { const m = Math.max(0, ...values); return m > 0 ? m * 1.05 : 1; }
