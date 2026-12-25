// ─────────────────────────────────────────────────────────────────────────────
// DOS Plotter: the tool rail on the left of the plot (select / pan / zoom box / integration window / text /
// arrow / energy line / DOS line / region / peak label / measure / crosshair), selection with a small edit bar,
// inline text editing, a rotate handle, and keyboard shortcuts. Mixed into ScientificDosPlotterPage.
// Every tool edits the marks the figure already has (annotations, refLines, regions, Fermi line, legend), so
// projects, templates, undo and exports need nothing new.
// ─────────────────────────────────────────────────────────────────────────────
import { escapeHTML } from '../../lib/html.js';
import { FIGURE_KEYS } from '../../lib/scientificDosPlot.js';

const STACK_ONLY = ['xMin', 'xMax', 'regions', 'showFermiLine', 'fermiPos', 'fermiColor', 'fermiWidth', 'fermiDash', 'fermiLabel'];
const r3 = v => Math.round(v * 1000) / 1000;
const ico = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

export const DOS_TOOLS = [
  { id: 'select', key: 'V', label: 'Select / move', hint: 'Click a text, arrow tip, line, region or the legend to select it and drag it. Double-click a text to edit it. Drag on empty space pans.', icon: ico('<path d="M5 3l14 8-6 2-3 6z"/>') },
  { id: 'pan', key: 'H', label: 'Pan', hint: 'Drag to move the energy axis. Ctrl/⌘ + wheel zooms. Hold Space with any tool to pan.', icon: ico('<path d="M8 13V5.5a1.5 1.5 0 013 0V12m0-6.5a1.5 1.5 0 013 0V12m0-5a1.5 1.5 0 013 0v7c0 4-2.5 7-6.5 7S6 18 5 15l-1.6-3.2a1.4 1.4 0 012.3-1.5L8 13"/>') },
  { id: 'zoom', key: 'Z', label: 'Zoom box', hint: 'Drag a box to zoom into it (energy and DOS). Double-click: automatic ranges.', icon: ico('<circle cx="10" cy="10" r="6"/><path d="M15 15l5 5M7 10h6M10 7v6"/>') },
  { id: 'window', key: 'W', label: 'Integration window', hint: 'Drag across an energy range to set the integration window. Drag a dashed edge to move it.', icon: ico('<path d="M6 4v16M18 4v16"/><path d="M6 12h12" stroke-dasharray="2 2"/>') },
  { sep: true },
  { id: 'text', key: 'T', label: 'Text', hint: 'Click on the plot to place a text, then type. Enter finishes, Esc cancels.', icon: ico('<path d="M5 5h14M12 5v14M9 19h6"/>') },
  { id: 'arrow', key: 'A', label: 'Text with arrow', hint: 'Drag from where the text goes to what the arrow points at, then type the text.', icon: ico('<path d="M5 19L18 6M11 6h7v7"/>') },
  { id: 'eline', key: 'E', label: 'Energy line', hint: 'Click to place a vertical line at that energy (e.g. a band centre or a peak).', icon: ico('<path d="M12 3v18" stroke-dasharray="3 2"/>') },
  { id: 'dline', key: 'D', label: 'DOS line', hint: 'Click to place a horizontal line at that DOS value.', icon: ico('<path d="M3 12h18" stroke-dasharray="3 2"/>') },
  { id: 'region', key: 'R', label: 'Shaded region', hint: 'Drag across an energy range to shade it.', icon: ico('<rect x="7" y="4" width="10" height="16" rx="1" fill="currentColor" fill-opacity=".25"/>') },
  { id: 'peak', key: 'P', label: 'Peak label', hint: 'Click near a peak: the label snaps to the top of the nearest curve and shows its energy.', icon: ico('<path d="M3 19c4 0 5-13 9-13s5 13 9 13"/><path d="M12 3v2"/>') },
  { id: 'measure', key: 'M', label: 'Measure', hint: 'Click two points: ΔE and ΔDOS between them. “Keep” turns it into marks. Esc clears.', icon: ico('<path d="M4 17L17 4l3 3L7 20z"/><path d="M8 13l2 2M11 10l2 2M14 7l2 2"/>') },
  { sep: true },
  { id: 'lock', key: 'L', label: 'Lock the view (on / off)', hint: 'While locked, nothing pans or zooms the plot (drag, wheel, double-click, zoom box): edit marks without moving the axes.', toggle: true, icon: ico('<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 018 0v3"/>') },
  { id: 'cross', key: 'C', label: 'Crosshair (on / off)', hint: 'Shows energy and DOS under the cursor, and the nearest curve.', toggle: true, icon: ico('<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>') },
];
const MARK_TOOLS = ['text', 'arrow', 'eline', 'dline', 'region', 'peak'];

export const plotTools = {
  _toolRailHtml() {
    return `<nav class="sdp-rail" id="sdp-rail" aria-label="Plot tools">${DOS_TOOLS.map(t => (t.sep ? '<i class="sdp-rail-sep"></i>' : `<button type="button" data-tool="${t.id}" title="${escapeHTML(`${t.label} (${t.key})`)}" aria-label="${escapeHTML(t.label)}" aria-pressed="false">${t.icon}<kbd>${t.key}</kbd></button>`)).join('')}<span class="sdp-rail-help" id="sdp-plot-help"></span></nav>
      <div class="sdp-selbar hidden" id="sdp-selbar" role="toolbar" aria-label="Selected mark"></div>
      <div class="sdp-toolhint" id="sdp-toolhint" aria-live="polite"></div>
      <div class="sdp-offplot hidden" id="sdp-offplot" role="status"></div>`;
  },

  _bindTools() {
    this._tool = 'select'; this._sel = null; this._measure = null;
    const rail = this.container.querySelector('#sdp-rail');
    rail.addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) this.setTool(b.dataset.tool); });
    const canvas = this.container.querySelector('#sdp-canvas');
    canvas.addEventListener('dblclick', e => this._toolDblClick(e));
    this._onToolKey = e => this._toolKey(e);
    this._onToolKeyUp = e => { if (e.key === ' ' && this._spacePan) { this._spacePan = false; this._hintTool(); } };
    document.addEventListener('keydown', this._onToolKey); document.addEventListener('keyup', this._onToolKeyUp);
    this.setTool('select');
    let locked = false; try { locked = localStorage.getItem('pk-sdp-view-lock') === '1'; } catch { /* storage off */ }
    this.setViewLock(locked);
  },
  _unbindTools() { document.removeEventListener('keydown', this._onToolKey); document.removeEventListener('keyup', this._onToolKeyUp); this._closeInlineEditor?.(false); },

  setTool(id) {
    const t = DOS_TOOLS.find(x => x.id === id); if (!t) return;
    if (id === 'lock') { this.setViewLock(!this._viewLocked); return; }
    if (t.toggle) { this._cross = !this._cross; this.container.querySelector('[data-tool="cross"]')?.setAttribute('aria-pressed', String(this._cross)); this._draw(false); return; }
    this._tool = id; this._draft = null;
    if (id !== 'measure') this._measure = null;
    this.container.querySelectorAll('#sdp-rail [data-tool]').forEach(b => { if (b.dataset.tool !== 'cross') b.setAttribute('aria-pressed', String(b.dataset.tool === id)); });
    this._hintTool(); this._renderSelBar(); this._draw(false);
  },
  /** Lock the view: no pan / zoom / range reset from the mouse (the range fields in Style still work). Remembered. */
  setViewLock(on) {
    this._viewLocked = Boolean(on); try { localStorage.setItem('pk-sdp-view-lock', on ? '1' : '0'); } catch { /* storage off */ }
    const b = this.container.querySelector('[data-tool="lock"]'); if (b) { b.setAttribute('aria-pressed', String(this._viewLocked)); b.title = this._viewLocked ? 'View locked: click (or L) to unlock' : 'Lock the view (L)'; }
    if (this._viewLocked && (this._tool === 'pan' || this._tool === 'zoom')) this.setTool('select'); else this._hintTool();
  },
  _hintTool(text) {
    const h = this.container.querySelector('#sdp-toolhint'); if (!h) return;
    const t = DOS_TOOLS.find(x => x.id === this._tool);
    const marksOk = this._markLayoutOk();
    h.textContent = text ?? (this._viewLocked && ['pan', 'zoom'].includes(this._tool) ? '🔒 The view is locked: unlock it (L) to pan or zoom.' : this._spacePan && !this._viewLocked ? 'Panning (Space held)' : `${t.label}: ${t.hint}${MARK_TOOLS.includes(this._tool) && !marksOk ? ' — not in the Multipanel layout with rotated plots.' : ''}${this._viewLocked ? '  🔒 View locked.' : ''}`);
  },
  _markLayoutOk() { return Boolean(this._panels?.length); },

  /** The style object that owns a key for a panel (marks are saved where the Marks tab saves them). */
  _markStyle(g, key) {
    const mode = this.layoutMode, idx = Math.max(0, (this._panels || []).indexOf(g)), data = this._selectedForLayout()[idx];
    if (mode === 'overlay' || mode === 'individual') return this._figureTarget(key);
    if (FIGURE_KEYS.includes(key)) return this.multi.style;
    if (mode === 'stacked' && STACK_ONLY.includes(key)) return this.multi.style;
    return data?.style || this.multi.style;
  },
  _list(g, key) { const s = this._markStyle(g, key); return (s[key] ||= []); },
  /** Figure px → data of a panel (not clamped to the plot box). */
  _toData(g, x, y) {
    const lx = x - g.offsetX, ly = y - g.offsetY, R = g.ranges;
    const e = g.rot ? R.e1 - (ly - g.top) / g.ph * (R.e1 - R.e0) : R.e0 + (lx - g.left) / g.pw * (R.e1 - R.e0);
    const d = g.rot ? R.d0 + (lx - g.left) / g.pw * (R.d1 - R.d0) : R.d1 - (ly - g.top) / g.ph * (R.d1 - R.d0);
    return { e, d, lx, ly };
  },
  _panelAt(x, y) { return (this._panels || []).find(g => { const lx = x - g.offsetX, ly = y - g.offsetY; return lx >= g.left - 6 && lx <= g.right + 6 && ly >= g.top - 6 && ly <= g.bottom + 6; }) || null; },

  /** What is under a point: { g, kind: 'handle'|'tip'|'text'|'line'|'fermi'|'legend'|'region'|'regionEdge', i, edge }. */
  _hitMark(x, y) {
    const tol = 5 / (this._zoom || 1) + 1.5;
    for (const g of this._panels || []) {
      const lx = x - g.offsetX, ly = y - g.offsetY, R = g.ranges, st = g.style;
      if (this._sel?.g === g && this._sel.kind === 'text') { const h = this._rotHandle(g, this._sel.i); if (h && Math.hypot(lx - h[0], ly - h[1]) < tol + 2) return { g, kind: 'handle', i: this._sel.i }; }
      for (const a of g.annotationHits || []) {
        if (a.tip && Math.hypot(lx - a.tip[0], ly - a.tip[1]) < tol + 2) return { g, kind: 'tip', i: a.i };
        if (a.start && this._sel?.g === g && this._sel.kind === 'text' && this._sel.i === a.i && Math.hypot(lx - a.start[0], ly - a.start[1]) < tol + 2) return { g, kind: 'start', i: a.i };
        if (lx >= a.x && lx <= a.x + a.w && ly >= a.y && ly <= a.y + a.h) return { g, kind: 'text', i: a.i };
      }
      const segDist = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((lx - p[0]) * dx + (ly - p[1]) * dy) / L)); return Math.hypot(lx - p[0] - t * dx, ly - p[1] - t * dy); };
      const lineEnds = l => (l.axis === 'D' ? [g.P(R.e0, Number(l.value)), g.P(R.e1, Number(l.value))] : [g.P(Number(l.value), R.d0), g.P(Number(l.value), R.d1)]);
      const lines = st.refLines || [];
      for (let i = lines.length - 1; i >= 0; i--) { const [p, q] = lineEnds(lines[i]); if (segDist(p, q) < tol) return { g, kind: 'line', i }; }
      if (st.showFermiLine) { const [p, q] = lineEnds({ axis: 'E', value: Number(st.fermiPos) || 0 }); if (segDist(p, q) < tol) return { g, kind: 'fermi' }; }
      const le = (g.legendHits || []).find(b => lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h);
      if (le && le.key != null) return { g, kind: 'legendEntry', key: le.key };
      const f = g.legendFrame; if (f && lx >= f.x && lx <= f.x + f.w && ly >= f.y && ly <= f.y + f.h) return { g, kind: 'legend' };
      const regs = st.regions || [];
      for (let i = regs.length - 1; i >= 0; i--) {
        const p = g.P(Number(regs[i].from), R.d0), q = g.P(Number(regs[i].to), R.d1), x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
        if (lx < x0 - tol || lx > x1 + tol || ly < y0 - tol || ly > y1 + tol) continue;
        const edgeFrom = g.rot ? Math.abs(ly - p[1]) < tol : Math.abs(lx - p[0]) < tol, edgeTo = g.rot ? Math.abs(ly - q[1]) < tol : Math.abs(lx - q[0]) < tol;
        if (edgeFrom || edgeTo) return { g, kind: 'regionEdge', i, edge: edgeFrom ? 'from' : 'to' };
        if (this._sel?.kind === 'region' && this._sel.i === i && this._sel.g === g) return { g, kind: 'region', i };
        if (lx > x0 && lx < x1 && ly > y0 && ly < y1 && this._tool === 'select' && (ly < y0 + 18)) return { g, kind: 'region', i };   // grab a region by its top strip
      }
    }
    return null;
  },
  _rotHandle(g, i) { const a = (g.annotationHits || []).find(h => h.i === i); return a ? [a.x + a.w / 2, a.y - 12 / (this._zoom || 1)] : null; },

  /** Pointer down on the plot (registered before pan / zoom): returns after handling or leaves the event alone. */
  _toolDown(event) {
    if (event.button !== 0 || this._spacePan) return;
    const { x, y } = this._pointer(event), tool = this._tool;
    if (tool === 'pan' || tool === 'window') return;   // the pan / window handlers take these
    const g = this._panelAt(x, y), pi = (this._panels || []).indexOf(g), fresh = () => this._panels?.[pi] || g;
    if (tool === 'select') {
      const hit = this._hitMark(x, y);
      if (!hit) { if (this._sel) { this._sel = null; this._renderSelBar(); this._draw(false); } return; }   // empty: pan
      event.preventDefault(); event.stopPropagation();
      this._selectMark(hit.kind === 'handle' || hit.kind === 'tip' || hit.kind === 'start' ? { g: hit.g, kind: 'text', i: hit.i } : hit.kind === 'regionEdge' ? { g: hit.g, kind: 'region', i: hit.i } : hit);
      this._dragMark(event, hit, x, y);
      return;
    }
    if (!g) return;
    event.preventDefault(); event.stopPropagation();
    const start = this._toData(g, x, y);
    if (tool === 'eline' || tool === 'dline') {
      const list = this._list(g, 'refLines'); list.push(tool === 'eline' ? { axis: 'E', value: r3(start.e), color: '#555555', width: 1, dash: 'dashed', label: '' } : { axis: 'D', value: r3(start.d), color: '#555555', width: 1, dash: 'dotted', label: '' });
      this._afterAdd(g, 'line', list.length - 1); return;
    }
    if (tool === 'text') { const list = this._list(g, 'annotations'); list.push(this._newNote(g, start.e, start.d)); this._afterAdd(g, 'text', list.length - 1, true); return; }
    if (tool === 'peak') { this._addPeak(g, start); return; }
    if (tool === 'measure') {
      if (!this._measure || this._measure.b || this._measure.g !== g) this._measure = { g, a: { e: start.e, d: start.d }, b: null };
      else this._measure.b = { e: start.e, d: start.d };
      this._renderSelBar(); this._draw(false); return;
    }
    if (tool === 'zoom' && this._viewLocked) { this._hintTool(); return; }
    // drag tools: arrow, region, zoom (rubber band)
    this._draft = { tool, g, pi, a: start, b: start };
    const canvas = this.container.querySelector('#sdp-canvas'); canvas.setPointerCapture?.(event.pointerId);
    const move = e => { const gf = fresh(), p = this._pointer(e); this._draft.b = tool === 'arrow' ? this._snap(gf, p.x, p.y, { alt: e.altKey }) : this._toData(gf, p.x, p.y); this._draw(false); };
    const up = e => {
      canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
      const gf = fresh(), p = this._pointer(e), b = tool === 'arrow' ? this._snap(gf, p.x, p.y, { alt: e.altKey }) : this._toData(gf, p.x, p.y), a = this._draft.a; this._draft = null; this._snapMark = null;
      const moved = Math.hypot(p.x - x, p.y - y) > 4 / (this._zoom || 1);
      if (tool === 'arrow') {
        const list = this._list(gf, 'annotations'), n = this._newNote(gf, a.e, a.d); Object.assign(n, { arrow: true, ae: r3(moved ? b.e : a.e + (gf.ranges.e1 - gf.ranges.e0) * 0.06), ad: r3(moved ? b.d : a.d - (gf.ranges.d1 - gf.ranges.d0) * 0.12), width: 1 });
        list.push(n); this._afterAdd(gf, 'text', list.length - 1, true);
      } else if (tool === 'region') {
        if (!moved) { this._draw(false); return; }
        const list = this._list(gf, 'regions'); list.push({ from: r3(Math.min(a.e, b.e)), to: r3(Math.max(a.e, b.e)), color: '#999999', opacity: 0.15, label: '' }); this._afterAdd(gf, 'region', list.length - 1);
      } else if (tool === 'zoom') {
        if (!moved) { this._draw(false); return; }
        Object.assign(this._markStyle(gf, 'xMin'), { xMin: r3(Math.min(a.e, b.e)), xMax: r3(Math.max(a.e, b.e)) });
        Object.assign(this._markStyle(gf, 'yMin'), { yMin: r3(Math.min(a.d, b.d)), yMax: r3(Math.max(a.d, b.d)) });
        this._draw(); if (this.activeTab === 'style') this._renderTab();
      }
    };
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  },
  _newNote(g, e, d) { const st = g.style, fg = st.background === 'dark' ? '#e8eef5' : st.foreground || '#17202a'; return { text: '', e: r3(e), d: r3(d), size: Number(st.legendTextSize) || 11, color: fg, arrow: false, ae: r3(e), ad: r3(d), angle: 0 }; },
  _afterAdd(g, kind, i, edit = false) {
    this._sel = { g, kind, i, pi: Math.max(0, this._panels.indexOf(g)) }; this.setTool('select'); this._draw();
    if (this.activeTab === 'marks') this._renderTab();
    this._renderSelBar();
    if (edit && this._sel) this._editText(this._sel.g, i, true);   // at once, so the first typed letter is not taken as a tool key
  },
  /** Panels are rebuilt on every draw: point the selection, draft and measurement at the new ones. */
  _retarget(old) {
    for (const o of [this._sel, this._draft, this._measure]) {
      if (!o?.g) continue;
      const k = old ? old.indexOf(o.g) : -1; if (k >= 0) o.pi = k;
      if (o.pi != null && this._panels?.[o.pi]) o.g = this._panels[o.pi];
    }
    if (this._sel && !this._selObj()) { this._sel = null; this._renderSelBar(); }
  },

  _addPeak(g, start) {
    const R = g.ranges, span = R.e1 - R.e0, win = Math.max(0.15, span * 0.02);
    let best = null;
    for (const c of g.curves || []) {
      const E = c.energy, V = c.values; if (!E?.length) continue;
      for (let k = 0; k < E.length; k++) {
        if (Math.abs(E[k] - start.e) > win) continue;
        const v = V[k]; if (!Number.isFinite(v)) continue;
        const [px, py] = g.P(E[k], v), dist = Math.hypot(px - (start.lx), py - (start.ly));
        if (!best || (dist < best.dist - 25) || (Math.abs(dist - best.dist) <= 25 && Math.abs(v) > Math.abs(best.v))) best = { e: E[k], v, dist, c };
      }
    }
    if (!best) { this._hintTool('No curve there: click closer to a peak.'); return; }
    // climb to the local top of that curve
    const E = best.c.energy, V = best.c.values, sign = best.v < 0 ? -1 : 1; let k = E.indexOf(best.e);
    for (;;) { const nk = [k - 1, k + 1].filter(j => j >= 0 && j < E.length).sort((a, b) => sign * (V[b] - V[a]))[0]; if (nk == null || sign * V[nk] <= sign * V[k]) break; k = nk; }
    const pe = E[k], pv = V[k], list = this._list(g, 'annotations'), off = Math.max(-(pv - R.d0) * 0.9, Math.min((R.d1 - R.d0) * 0.1 * sign, (R.d1 - pv) - (R.d1 - R.d0) * 0.04));   // above the peak, kept inside the plot
    list.push({ ...this._newNote(g, pe, pv + off), text: `${pe.toFixed(2)} eV`, arrow: true, ae: r3(pe), ad: r3(pv), width: 1, size: Math.max(7, (Number(g.style.legendTextSize) || 11) - 1) });
    this._afterAdd(g, 'text', list.length - 1);
  },

  /** Drag the hit mark (text, tip, rotate handle, line, Fermi line, region or its edge, legend). */
  _dragMark(event, hit0, x0, y0) {
    const hit = hit0.kind === 'legendEntry' ? { ...hit0, kind: 'legend' } : hit0;
    const g = hit.g, st = g.style, canvas = this.container.querySelector('#sdp-canvas'), start = this._toData(g, x0, y0), gpi = (this._panels || []).indexOf(g), gNow = () => this._panels?.[gpi] || g;
    const notes = st.annotations || [], lines = st.refLines || [], regs = st.regions || [];
    const orig = hit.kind === 'text' || hit.kind === 'tip' || hit.kind === 'start' || hit.kind === 'handle' ? { ...notes[hit.i] } : hit.kind === 'line' ? { ...lines[hit.i] } : hit.kind.startsWith('region') ? { ...regs[hit.i] } : hit.kind === 'fermi' ? { v: Number(st.fermiPos) || 0 } : null;
    const lg = hit.kind === 'legend' ? (() => { const s = this._markStyle(g, 'legendX'), f = g.legendFrame; const custom = s.legendPosition === 'custom'; return { s, lx: custom ? Number(s.legendX) : (f.x + 6 - g.left) / g.pw * 100, ly: custom ? Number(s.legendY) : (f.y + 3 - g.top) / g.ph * 100 }; })() : null;
    let moved = false; this._drag = hit;
    canvas.setPointerCapture?.(event.pointerId);
    const move = e => {
      const p = this._pointer(e); if (!moved && Math.hypot(p.x - x0, p.y - y0) < 3 / (this._zoom || 1)) return; moved = true;
      const q = this._toData(g, p.x, p.y), de = q.e - start.e, dd = q.d - start.d;
      if (hit.kind === 'text') { const a = notes[hit.i]; a.e = r3(orig.e + de); a.d = r3(orig.d + dd); }   // the arrow tip stays where it points
      else if (hit.kind === 'tip') { const a = notes[hit.i], sn = this._snap(gNow(), p.x, p.y, { alt: e.altKey, note: hit.i }); a.ae = r3(sn.e); a.ad = r3(sn.d); }
      else if (hit.kind === 'start') {
        const a = notes[hit.i], sn = this._snap(gNow(), p.x, p.y, { alt: e.altKey, note: hit.i, start: true });
        if (sn.anchor) { a.startFree = false; } else { a.startFree = true; a.se = r3(sn.e); a.sd = r3(sn.d); }
      }
      else if (hit.kind === 'handle') {
        const a = notes[hit.i], [ax, ay] = g.P(Number(a.e), Number(a.d)); let deg = Math.atan2(-(q.ly - ay), q.lx - ax) * 180 / Math.PI - 90;
        deg = ((deg + 540) % 360) - 180; a.angle = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
      }
      else if (hit.kind === 'line') { const l = lines[hit.i]; l.value = r3(l.axis === 'D' ? orig.value + dd : orig.value + de); if (l.link?.kind === 'centreLine') delete l.link; }
      else if (hit.kind === 'fermi') this._markStyle(gNow(), 'fermiPos').fermiPos = r3(orig.v + de);
      else if (hit.kind === 'region') { const r = regs[hit.i]; r.from = r3(orig.from + de); r.to = r3(orig.to + de); }
      else if (hit.kind === 'regionEdge') { const r = regs[hit.i]; r[hit.edge] = r3(orig[hit.edge] + de); }
      else if (hit.kind === 'legend') { const s = lg.s; s.legendPosition = 'custom'; s.legendX = +(lg.lx + (p.x - x0) / g.pw * 100).toFixed(1); s.legendY = +(lg.ly + (p.y - y0) / g.ph * 100).toFixed(1); }
      this._draw(false); this._renderSelBar(true);
    };
    const up = () => {
      canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); this._drag = null; this._snapMark = null;
      if (hit.kind === 'regionEdge') { const r = regs[hit.i]; if (r.from > r.to) [r.from, r.to] = [r.to, r.from]; }
      if (moved) { this._draw(); if (['style', 'marks'].includes(this.activeTab)) this._renderTab(); this._renderSelBar(); }
    };
    canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  },

  /**
   * Where a dragged arrow end lands: the nearest of a curve point, a peak top, an energy / DOS / Fermi / zero line,
   * or (for the start) a point of its own text box, within 8 screen px. Alt = no snapping. Sets the marker shown.
   */
  _snap(g, x, y, { alt = false, note = null, start = false } = {}) {
    const q = this._toData(g, x, y), lx = q.lx, ly = q.ly, tol = 9 / (this._zoom || 1), R = g.ranges, st = g.style;
    this._snapMark = null;
    if (alt) return q;
    let best = null;
    const take = (e, d, px, py, label, bonus = 0, extra = {}) => { const dist = Math.hypot(px - lx, py - ly) - bonus; if (dist <= tol && (!best || dist < best.dist)) best = { e, d, px, py, label, dist, ...extra }; };
    // the text's own box (start only): snap back to it
    if (start && note != null) { const h = (g.annotationHits || []).find(a => a.i === note); (h?.anchors || []).forEach(([px, py]) => { const t = this._toData(g, px + g.offsetX, py + g.offsetY); take(t.e, t.d, px, py, 'text box', 1, { anchor: true }); }); }
    // curves: the point under the cursor and the nearest peak top
    const span = R.e1 - R.e0, win = span * 0.02;
    for (const c of g.curves || []) {
      const E = c.energy, V = c.values; if (!E?.length || q.e < E[0] || q.e > E.at(-1)) continue;
      let lo = 0, hi = E.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (E[mid] < q.e) lo = mid; else hi = mid; }
      const t = E[hi] === E[lo] ? 0 : (q.e - E[lo]) / (E[hi] - E[lo]), v = V[lo] + t * (V[hi] - V[lo]), [px, py] = g.P(q.e, v);
      if (Math.hypot(px - lx, py - ly) > tol * 3) continue;
      take(q.e, v, px, py, c.legendPlain || c.name || 'curve');
      const sign = v < 0 ? -1 : 1; let k = lo;
      for (let j = lo; j >= 0 && E[j] >= q.e - win; j--) if (sign * V[j] > sign * V[k]) k = j;
      for (let j = lo; j < E.length && E[j] <= q.e + win; j++) if (sign * V[j] > sign * V[k]) k = j;
      const isPeak = k > 0 && k < E.length - 1 && sign * V[k] >= sign * V[k - 1] && sign * V[k] >= sign * V[k + 1];
      if (isPeak) { const [kx, ky] = g.P(E[k], V[k]); take(E[k], V[k], kx, ky, `peak ${E[k].toFixed(2)} eV`, 3); }
    }
    // lines: keep the cursor's other coordinate
    const eLine = (v, label) => { const [px, py] = g.P(v, q.d); take(v, q.d, px, py, label, -1); };
    const dLine = (v, label) => { const [px, py] = g.P(q.e, v); take(q.e, v, px, py, label, -1); };
    (st.refLines || []).forEach(l => (l.axis === 'D' ? dLine(Number(l.value), 'DOS line') : eLine(Number(l.value), 'energy line')));
    if (st.showFermiLine) eLine(Number(st.fermiPos) || 0, 'Fermi line');
    if (R.d0 < 0 && R.d1 > 0) dLine(0, 'zero line');
    if (!best) return q;
    this._snapMark = { g, px: best.px, py: best.py, label: best.label };
    return { e: best.e, d: best.d, lx: best.px, ly: best.py, anchor: Boolean(best.anchor) };
  },

  /** The channel behind a legend entry: { d (dataset), name, cs (its channel style) }. Keys are "datasetId|name" or a name. */
  _legendChannel(g, key) {
    if (key == null) return null;
    const c = (g.curves || []).find(x => x.key === key), k = String(key), bar = k.indexOf('|');
    // the real dataset (an overlay curve's own dataset is a per-draw copy): by the id in the key first
    let d = (bar >= 0 ? this.datasets.find(x => String(x.id) === k.slice(0, bar)) : null) || this.datasets.find(x => x === c?.dataset) || (c?.dataset?.id != null ? this.datasets.find(x => x.id === c.dataset.id) : null);
    const name = c?.name ?? (bar >= 0 ? k.slice(bar + 1) : k);
    if (!d) { const idx = Math.max(0, (this._panels || []).indexOf(g)); d = this.layoutMode === 'individual' ? this.datasets[this.activeIndex] : this._selectedForLayout()[idx]; }
    d ||= this.datasets.find(x => x.channelStyles?.[name]);
    const cs = d?.channelStyles?.[name]; return cs ? { d, name, cs } : null;
  },
  /** Legend entries taken out of the legend (for "show them again"). */
  _hiddenLegend(g) {
    const ds = this.layoutMode === 'individual' ? [this._legendChannel(g, (g.curves || [])[0]?.key)?.d].filter(Boolean) : this._selectedForLayout();
    return ds.flatMap(d => Object.entries(d.channelStyles || {}).filter(([, cs]) => cs.inLegend === false && cs.visible !== false).map(([name, cs]) => ({ d, name, cs })));
  },
  _afterLegendEdit() { this._draw(); if (this.activeTab === 'data' || this.activeTab === 'overlay') this._renderTab(); this._renderSelBar(); },
  _editLegendLabel(g, key) {
    this._closeInlineEditor?.(true);
    const ch = this._legendChannel(g, key), hit = (g.legendHits || []).find(b => b.key === key); if (!ch || !hit) return;
    const canvas = this.container.querySelector('#sdp-canvas'), r = canvas.getBoundingClientRect(), z = this._zoom || 1;
    const input = document.createElement('input'); input.type = 'text'; input.className = 'sdp-inline-text'; input.value = ch.cs.label ?? ch.name; input.placeholder = 'Legend text (LaTeX-style works, e.g. d_{z^2} \\uparrow)';
    input.style.left = `${r.left + (hit.x + g.offsetX) * z}px`; input.style.top = `${r.top + (hit.y + g.offsetY) * z - 4}px`; input.style.fontSize = `${Math.max(11, (Number(g.style.legendTextSize) || 11) * z)}px`;
    document.body.appendChild(input); input.focus(); input.select();
    const before = ch.cs.label; let closed = false;
    const done = keep => { if (closed) return; closed = true; this._closeInlineEditor = null; if (input.isConnected) input.remove(); ch.cs.label = keep ? input.value : before; this._afterLegendEdit(); };
    this._closeInlineEditor = done;
    input.addEventListener('input', () => { ch.cs.label = input.value; this._draw(false); });
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); });
    input.addEventListener('blur', () => done(true));
  },

  _selectMark(sel) { this._sel = { ...sel, pi: Math.max(0, (this._panels || []).indexOf(sel.g)) }; this._renderSelBar(); this._draw(false); },
  /** The selected mark's object (re-found after redraws). */
  _selObj() {
    const s = this._sel; if (!s?.g) return null;
    const st = s.g.style;
    if (s.kind === 'text') return st.annotations?.[s.i] || null;
    if (s.kind === 'line') return st.refLines?.[s.i] || null;
    if (s.kind === 'region') return st.regions?.[s.i] || null;
    if (s.kind === 'fermi') return this._markStyle(s.g, 'fermiPos');
    if (s.kind === 'legend') return this._markStyle(s.g, 'legendX');
    if (s.kind === 'legendEntry') return this._legendChannel(s.g, s.key)?.cs || null;
    return null;
  },
  deleteSelected() {
    const s = this._sel; if (!s) return; const st = s.g.style;
    const list = s.kind === 'text' ? st.annotations : s.kind === 'line' ? st.refLines : s.kind === 'region' ? st.regions : null;
    if (s.kind === 'legendEntry') { const ch = this._legendChannel(s.g, s.key); if (ch) ch.cs.inLegend = false; this._sel = null; this._afterLegendEdit(); return; }
    if (s.kind === 'fermi') this._markStyle(s.g, 'showFermiLine').showFermiLine = false;
    else if (list) list.splice(s.i, 1); else return;
    this._sel = null; this._renderSelBar(); this._draw(); if (this.activeTab === 'marks') this._renderTab();
  },

  /** The small bar above the plot with the selected mark's main settings (or the measurement). */
  _renderSelBar(valuesOnly = false) {
    const bar = this.container.querySelector('#sdp-selbar'); if (!bar) return;
    if (this._tool === 'measure' && this._measure) {
      const m = this._measure, b = m.b;
      bar.innerHTML = b ? `<b>Measure</b> <span>ΔE = <b>${Math.abs(b.e - m.a.e).toFixed(3)}</b> eV</span> <span>ΔDOS = <b>${Math.abs(b.d - m.a.d).toFixed(3)}</b></span> <span class="sdp-sel-dim">(${m.a.e.toFixed(2)} → ${b.e.toFixed(2)} eV)</span><button type="button" data-sb="keep">Keep as marks</button><button type="button" data-sb="clear">Clear</button>`
        : '<b>Measure</b> <span class="sdp-sel-dim">Click the second point…</span>';
      bar.classList.remove('hidden'); this._bindSelBar(bar); return;
    }
    const o = this._selObj(), s = this._sel;
    if (!o || !s) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
    if (valuesOnly && bar.querySelector('[data-sf]')) { bar.querySelectorAll('[data-sf]').forEach(el => { const k = el.dataset.sf, v = s.kind === 'fermi' ? o[{ value: 'fermiPos', color: 'fermiColor', label: 'fermiLabel' }[k]] : o[k]; if (document.activeElement !== el && el.type !== 'checkbox') el.value = v ?? ''; }); return; }
    const f = (k, label, v, type = 'number', step = '0.05', extra = '') => `<label><span>${label}</span><input data-sf="${k}" type="${type}" ${type === 'number' ? `step="${step}"` : ''} value="${escapeHTML(String(v ?? ''))}" ${extra}></label>`;
    const del = '<button type="button" data-sb="del" title="Delete (Del)">Delete</button>';
    let html = '';
    if (s.kind === 'text') html = `<b>Text</b>${f('text', 'Text', o.text, 'text', '', 'class="sdp-sel-wide" placeholder="LaTeX-style: d_{z^2}, E_F"')}${f('size', 'Size', o.size ?? 11, 'number', '1', 'min="5"')}${f('color', '', o.color || '#17202a', 'color')}${f('angle', 'Angle °', o.angle ?? 0, 'number', '15')}<label title="On the plot: the text keeps its place when the axis ranges change. With the data: it moves with its energy and DOS values."><span>Stays</span><select data-sf="pin"><option value="plot" ${o.pin === 'data' || (o.pin !== 'plot' && s.g.style.pinTexts === false) ? '' : 'selected'}>on the plot</option><option value="data" ${o.pin === 'data' || (o.pin !== 'plot' && s.g.style.pinTexts === false) ? 'selected' : ''}>with the data</option></select></label><label class="sdp-sel-check"><input type="checkbox" data-sf="arrow" ${o.arrow ? 'checked' : ''}> Arrow</label>${o.arrow ? `<label><span>Start</span><select data-sf="startFree"><option value="" ${o.startFree ? '' : 'selected'}>on the text</option><option value="1" ${o.startFree ? 'selected' : ''}>free</option></select></label><label><span>Head</span><select data-sf="head">${['filled', 'open', 'none'].map(h => `<option ${(o.head || 'filled') === h ? 'selected' : ''}>${h}</option>`).join('')}</select></label>${f('headSize', 'Head ×', o.headSize ?? 1, 'number', '0.25', 'min="0.25" max="4"')}${f('width', 'Width', o.width ?? 1, 'number', '0.25', 'min="0.25"')}` : ''}${del}`;
    else if (s.kind === 'line') html = `<b>${o.axis === 'D' ? 'DOS' : 'Energy'} line</b>${f('value', o.axis === 'D' ? 'DOS' : 'E (eV)', o.value)}${f('color', '', o.color || '#555555', 'color')}<label><span>Style</span><select data-sf="dash">${['solid', 'dashed', 'dotted'].map(d => `<option ${o.dash === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label>${f('label', 'Label', o.label, 'text')}${del}`;
    else if (s.kind === 'region') html = `<b>Region</b>${f('from', 'From', o.from)}${f('to', 'To', o.to)}${f('color', '', o.color || '#999999', 'color')}${f('opacity', 'Opacity', o.opacity ?? 0.15, 'number', '0.05', 'min="0" max="1"')}${f('label', 'Label', o.label, 'text')}${del}`;
    else if (s.kind === 'fermi') html = `<b>Fermi line</b>${f('value', 'E (eV)', o.fermiPos ?? 0)}${f('color', '', o.fermiColor || '#e69f00', 'color')}${f('label', 'Label', o.fermiLabel, 'text')}<button type="button" data-sb="del" title="Hide the Fermi line">Hide</button>`;
    else if (s.kind === 'legendEntry') {
      const ch = this._legendChannel(s.g, s.key);
      html = `<b>Legend entry</b>${f('label', 'Text', o.label ?? ch?.name ?? '', 'text', '', 'class="sdp-sel-wide" placeholder="LaTeX-style: d_{z^2} \\uparrow"')}${f('color', '', o.color || '#555555', 'color')}<label><span>Line</span><select data-sf="lineStyle">${['solid', 'dashed', 'dotted', 'dashdot'].map(d => `<option ${(o.lineStyle || 'solid') === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label><button type="button" data-sb="del" title="Take this entry out of the legend (the curve stays; Del)">Remove from legend</button><button type="button" data-sb="hidecurve" title="Hide the curve and its legend entry">Hide curve</button>${this.layoutMode === 'overlay' ? '<span class="sdp-sel-dim">The dataset part of the name is set in the Overlay tab.</span>' : ''}`;
    }
    else if (s.kind === 'legend') html = `<b>Legend</b> <span class="sdp-sel-dim">Drag to move it; columns, size and frame are in the Style tab.</span><button type="button" data-sb="legendauto">Back to top-right</button>${(() => { const n = this._hiddenLegend(s.g).length; return n ? `<button type="button" data-sb="legendall">Show ${n} removed entr${n === 1 ? 'y' : 'ies'} again</button>` : ''; })()}`;
    bar.innerHTML = html; bar.classList.remove('hidden'); this._bindSelBar(bar);
  },
  _bindSelBar(bar) {
    bar.querySelectorAll('[data-sf]').forEach(el => el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'color' ? 'change' : 'input', () => {
      const o = this._selObj(), s = this._sel; if (!o) return; const k = el.dataset.sf;
      const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
      if (el.type === 'number' && !Number.isFinite(v)) return;
      if (s.kind === 'fermi') o[{ value: 'fermiPos', color: 'fermiColor', label: 'fermiLabel' }[k]] = v;
      else {
        o[k] = v;
        if (s.kind === 'text' && k === 'text' && o.link) o.link.edited = true;
        if (s.kind === 'line' && k === 'value' && o.link?.kind === 'centreLine') delete o.link;
        if (k === 'pin') { delete o.pinAt; delete o.startAt; }   // take the place again from (e, d)
        if (k === 'startFree') { o.startFree = Boolean(v); if (o.startFree && !Number.isFinite(Number(o.se))) { const h = (s.g.annotationHits || []).find(a => a.i === s.i); const t = h?.start ? this._toData(s.g, h.start[0] + s.g.offsetX, h.start[1] + s.g.offsetY) : { e: o.e, d: o.d }; o.se = r3(t.e); o.sd = r3(t.d); } }
        if (s.kind === 'text' && k === 'arrow' && v && o.ae === o.e && o.ad === o.d) { const R = s.g.ranges; o.ae = r3(o.e + (R.e1 - R.e0) * 0.06); o.ad = r3(o.d - (R.d1 - R.d0) * 0.12); }
      }
      this._draw(); if (this.activeTab === 'marks' && el.type !== 'text') this._renderTab();
      if (k === 'arrow') this._renderSelBar();
    }));
    bar.querySelectorAll('[data-sb]').forEach(b => b.addEventListener('click', () => {
      const act = b.dataset.sb;
      if (act === 'del') this.deleteSelected();
      else if (act === 'hidecurve') { const ch = this._legendChannel(this._sel.g, this._sel.key); if (ch) ch.cs.visible = false; this._sel = null; this._afterLegendEdit(); }
      else if (act === 'legendall') { this._hiddenLegend(this._sel.g).forEach(x => { x.cs.inLegend = true; }); this._afterLegendEdit(); }
      else if (act === 'legendauto') { this._markStyle(this._sel.g, 'legendPosition').legendPosition = 'top-right'; this._draw(); }
      else if (act === 'clear') { this._measure = null; this._renderSelBar(); this._draw(false); }
      else if (act === 'keep') this._keepMeasure();
    }));
  },
  _keepMeasure() {
    const m = this._measure; if (!m?.b) return; const g = this._panels.includes(m.g) ? m.g : this._panels[0];
    const lines = this._list(g, 'refLines'), notes = this._list(g, 'annotations'), [a, b] = [m.a, m.b].sort((p, q) => p.e - q.e), R = g.ranges;
    lines.push({ axis: 'E', value: r3(a.e), color: '#777777', width: 0.75, dash: 'dotted', label: '' }, { axis: 'E', value: r3(b.e), color: '#777777', width: 0.75, dash: 'dotted', label: '' });
    notes.push({ ...this._newNote(g, (a.e + b.e) / 2, Math.max(a.d, b.d) + (R.d1 - R.d0) * 0.05), text: `ΔE = ${(b.e - a.e).toFixed(2)} eV` });
    this._measure = null; this._afterAdd(g, 'text', notes.length - 1);
  },

  /** Inline text editor over the plot. */
  _editText(g, i, isNew = false) {
    this._closeInlineEditor?.(true);
    const a = g?.style?.annotations?.[i]; if (!a) return;
    const canvas = this.container.querySelector('#sdp-canvas'), r = canvas.getBoundingClientRect(), z = this._zoom || 1, [px, py] = g.P(Number(a.e), Number(a.d));
    const input = document.createElement('input'); input.type = 'text'; input.className = 'sdp-inline-text'; input.value = a.text || ''; input.placeholder = 'Type the text (LaTeX-style works)';
    input.style.left = `${r.left + (px + g.offsetX) * z - 4}px`; input.style.top = `${r.top + (py + g.offsetY) * z - (Number(a.size) || 11) * z - 6}px`; input.style.fontSize = `${Math.max(11, (Number(a.size) || 11) * z)}px`;
    document.body.appendChild(input); input.focus(); input.select();
    let closed = false;
    const done = keep => {
      if (closed) return; closed = true; this._closeInlineEditor = null; if (input.isConnected) input.remove();
      const list = g.style.annotations || [], idx = list.indexOf(a);
      if (keep) { a.text = input.value; if (a.link) a.link.edited = true; }
      if ((!keep && isNew) || !String(a.text || '').trim()) { if (idx >= 0) list.splice(idx, 1); this._sel = null; }
      this._draw(); this._renderSelBar(); if (this.activeTab === 'marks') this._renderTab();
    };
    this._closeInlineEditor = done;
    input.addEventListener('input', () => { a.text = input.value; this._draw(false); });
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); });
    input.addEventListener('blur', () => done(true));
  },
  _toolDblClick(event) {
    const { x, y } = this._pointer(event);
    if (this._tool === 'select') { const hit = this._hitMark(x, y); if (hit?.kind === 'legendEntry') { event.preventDefault(); this._selectMark({ g: hit.g, kind: 'legendEntry', key: hit.key }); this._editLegendLabel(hit.g, hit.key); return; } }
    if (this._tool === 'select') { const hit = this._hitMark(x, y); if (hit && (hit.kind === 'text' || hit.kind === 'tip')) { event.preventDefault(); this._selectMark({ g: hit.g, kind: 'text', i: hit.i }); this._editText(hit.g, hit.i); } }
  },

  _toolKey(e) {
    if (!this.container.isConnected || !this.container.querySelector('#sdp-canvas-wrap:not(.hidden)')) return;
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key === ' ') { if (!this._spacePan) { this._spacePan = true; this._hintTool(); } e.preventDefault(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this._sel) { e.preventDefault(); this.deleteSelected(); return; }
    if (e.key === 'Escape') { if (this._measure) { this._measure = null; this._renderSelBar(); this._draw(false); } else if (this._sel) { this._sel = null; this._renderSelBar(); this._draw(false); } else if (this._tool !== 'select') this.setTool('select'); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tool = DOS_TOOLS.find(x => x.key && x.key.toLowerCase() === e.key.toLowerCase()); if (tool) { e.preventDefault(); this.setTool(tool.id); }
  },
  /** Should the pan handler take a drag here? */
  _panAllowed(event) {
    if (this.layoutMode === 'multipanel' || this._viewLocked) return false;
    if (this._spacePan || this._tool === 'pan') return true;
    if (this._tool !== 'select') return false;
    const { x, y } = this._pointer(event); return !this._hitMark(x, y);
  },
  _windowAllowed(event) {
    if (this._spacePan) return false;
    if (this._tool === 'window') return true;
    if (this._tool !== 'select') return false;
    const { x, y } = this._pointer(event); return !this._hitMark(x, y);
  },
  _toolCursor(x, y, overPlot) {
    if (this._viewLocked && (this._spacePan || this._tool === 'pan' || this._tool === 'zoom')) return overPlot ? 'not-allowed' : '';
    if (this._spacePan || this._tool === 'pan') return overPlot ? 'grab' : '';
    if (this._tool === 'select') {
      const h = this._hitMark(x, y); if (!h) return overPlot && !this._viewLocked ? 'grab' : '';
      if (h.kind === 'handle') return 'alias';
      if (h.kind === 'tip' || h.kind === 'start') return 'crosshair';
      if (h.kind === 'regionEdge' || h.kind === 'fermi') return 'ew-resize';
      if (h.kind === 'line') return h.g.style.refLines?.[h.i]?.axis === 'D' ? 'ns-resize' : 'ew-resize';
      return 'move';
    }
    if (this._tool === 'window') return overPlot ? 'crosshair' : '';
    return overPlot ? (this._tool === 'text' ? 'text' : 'crosshair') : '';
  },

  /** Texts outside the figure (e.g. after the DOS range shrank): say so and offer to bring them in. */
  _offPlotCheck() {
    const el = this.container.querySelector('#sdp-offplot'); if (!el) return;
    const out = (this._panels || []).flatMap(g => (g.annotationHits || []).filter(h => h.outside).map(h => ({ g, i: h.i })));
    if (!out.length) { el.classList.add('hidden'); el.innerHTML = ''; return; }
    el.classList.remove('hidden');
    el.innerHTML = `⚠ ${out.length} text${out.length === 1 ? ' is' : 's are'} outside the figure <button type="button" data-offplot>Bring ${out.length === 1 ? 'it' : 'them'} in</button>`;
    el.querySelector('[data-offplot]').onclick = () => this.bringTextsIn();
  },
  /** Move texts that are outside the figure back inside the plot box (keeping them fixed on the plot). */
  bringTextsIn() {
    let n = 0;
    for (const g of this._panels || []) for (const h of g.annotationHits || []) {
      if (!h.outside) continue; const a = g.style.annotations?.[h.i]; if (!a) continue;
      const clamp = v => Math.min(0.94, Math.max(0.06, Number.isFinite(Number(v)) ? Number(v) : 0.5));
      a.pin = 'plot'; a.px = clamp(a.px ?? (h.x + h.w / 2 - g.left) / g.pw); a.py = clamp(a.py ?? (h.y + h.h / 2 - g.top) / g.ph);
      a.pinAt = { e: Number(a.e), d: Number(a.d) }; n++;
    }
    this._draw(); if (this.activeTab === 'marks') this._renderTab();
    if (n) this._hintTool(`${n} text${n === 1 ? '' : 's'} moved inside the plot.`);
  },
  /** Preview-only drawing on top of the figure: selection, rotate handle, drafts, measurement. */
  _drawToolOverlay(ctx) {
    this._offPlotCheck();
    const z = this._zoom || 1, accent = '#2b7bd6';
    ctx.save(); ctx.lineWidth = 1 / z;
    const s = this._sel;
    if (s && this._panels?.includes(s.g)) {
      const g = s.g; ctx.save(); ctx.translate(g.offsetX, g.offsetY); ctx.strokeStyle = accent; ctx.setLineDash([3 / z, 2 / z]);
      const R = g.ranges;
      if (s.kind === 'text') {
        const h = (g.annotationHits || []).find(q => q.i === s.i);
        if (h) { ctx.strokeRect(h.x, h.y, h.w, h.h); const hp = this._rotHandle(g, s.i); ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(h.x + h.w / 2, h.y); ctx.lineTo(hp[0], hp[1]); ctx.stroke(); ctx.beginPath(); ctx.arc(hp[0], hp[1], 3.5 / z, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.stroke(); if (h.tip) { ctx.beginPath(); ctx.arc(h.tip[0], h.tip[1], 3 / z, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill(); }
          if (h.start) { const r = 3.2 / z; ctx.fillStyle = '#ffffff'; ctx.fillRect(h.start[0] - r, h.start[1] - r, 2 * r, 2 * r); ctx.strokeRect(h.start[0] - r, h.start[1] - r, 2 * r, 2 * r); } }
      } else if (s.kind === 'line' || s.kind === 'fermi') {
        const l = s.kind === 'fermi' ? { axis: 'E', value: Number(g.style.fermiPos) || 0 } : g.style.refLines?.[s.i];
        if (l) { const [p, q] = l.axis === 'D' ? [g.P(R.e0, Number(l.value)), g.P(R.e1, Number(l.value))] : [g.P(Number(l.value), R.d0), g.P(Number(l.value), R.d1)]; ctx.lineWidth = 3 / z; ctx.globalAlpha = 0.35; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
      } else if (s.kind === 'region') {
        const r = g.style.regions?.[s.i]; if (r) { const p = g.P(Number(r.from), R.d0), q = g.P(Number(r.to), R.d1); ctx.strokeRect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); }
      } else if (s.kind === 'legendEntry') { const h = (g.legendHits || []).find(b => b.key === s.key); if (h) ctx.strokeRect(h.x - 2, h.y - 1, h.w + 4, h.h + 2);
      } else if (s.kind === 'legend' && g.legendFrame) { const f = g.legendFrame; ctx.strokeRect(f.x - 2, f.y - 2, f.w + 4, f.h + 4); }
      ctx.restore();
    }
    const d = this._draft;
    if (d && this._panels?.includes(d.g)) {
      const g = d.g, R = g.ranges; ctx.save(); ctx.translate(g.offsetX, g.offsetY); ctx.strokeStyle = accent; ctx.fillStyle = accent;
      if (d.tool === 'zoom') { const p = g.P(d.a.e, d.a.d), q = g.P(d.b.e, d.b.d); ctx.setLineDash([4 / z, 3 / z]); ctx.strokeRect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); ctx.globalAlpha = 0.08; ctx.fillRect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); }
      else if (d.tool === 'region') { const p = g.P(d.a.e, R.d0), q = g.P(d.b.e, R.d1); ctx.globalAlpha = 0.15; ctx.fillRect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); }
      else if (d.tool === 'arrow') { const p = g.P(d.a.e, d.a.d), q = g.P(d.b.e, d.b.d); ctx.lineWidth = 1.2 / z; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.beginPath(); ctx.arc(q[0], q[1], 2.5 / z, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    const sm = this._snapMark;
    if (sm && this._panels?.includes(sm.g)) {
      const g = sm.g; ctx.save(); ctx.translate(g.offsetX, g.offsetY); ctx.strokeStyle = '#e8590c'; ctx.lineWidth = 1.5 / z;
      ctx.beginPath(); ctx.arc(sm.px, sm.py, 5 / z, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(sm.px - 8 / z, sm.py); ctx.lineTo(sm.px + 8 / z, sm.py); ctx.moveTo(sm.px, sm.py - 8 / z); ctx.lineTo(sm.px, sm.py + 8 / z); ctx.stroke();
      ctx.font = `${10 / z}px Inter, Arial, sans-serif`; const w = ctx.measureText(sm.label).width + 8 / z; ctx.fillStyle = 'rgba(232,89,12,.92)'; ctx.fillRect(sm.px + 9 / z, sm.py - 18 / z, w, 14 / z); ctx.fillStyle = '#ffffff'; ctx.fillText(sm.label, sm.px + 13 / z, sm.py - 7.5 / z);
      ctx.restore();
    }
    const m = this._measure;
    if (m && this._panels?.includes(m.g)) {
      const g = m.g; ctx.save(); ctx.translate(g.offsetX, g.offsetY); ctx.strokeStyle = '#d1373f'; ctx.fillStyle = '#d1373f';
      const p = g.P(m.a.e, m.a.d); ctx.beginPath(); ctx.arc(p[0], p[1], 3 / z, 0, Math.PI * 2); ctx.fill();
      if (m.b) {
        const q = g.P(m.b.e, m.b.d); ctx.beginPath(); ctx.arc(q[0], q[1], 3 / z, 0, Math.PI * 2); ctx.fill();
        ctx.setLineDash([4 / z, 3 / z]); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.setLineDash([]);
        const label = `ΔE ${Math.abs(m.b.e - m.a.e).toFixed(3)} eV · ΔDOS ${Math.abs(m.b.d - m.a.d).toFixed(3)}`;
        ctx.font = `${11 / z}px Inter, Arial, sans-serif`; const w = ctx.measureText(label).width + 10 / z, mx = (p[0] + q[0]) / 2 - w / 2, my = Math.min(p[1], q[1]) - 22 / z;
        ctx.fillStyle = 'rgba(20,28,38,.88)'; ctx.fillRect(mx, my, w, 17 / z); ctx.fillStyle = '#ffffff'; ctx.fillText(label, mx + 5 / z, my + 12.5 / z);
      }
      ctx.restore();
    }
    ctx.restore();
  },
};
