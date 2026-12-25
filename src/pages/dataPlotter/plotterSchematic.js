// Data Plotter: schematic (methods of DataPlotterPage, mixed into its prototype).
import { richHtml } from '../../lib/plotCore.js';
import { showMessage } from '../../lib/notify.js';
import { SCHEMATIC_KINDS, boxRowsText, copyShapes, moveShape, pasteShapes, resizeShape, rotateShape, schSelected, schematicAt, snapBox } from '../../lib/plotSchematic.js';
import { esc, opts, SCHCLIP } from './shared.js';

export const schematicMethods = {

  // ── schematic pages: select (click, Shift+click, box), move with snap guides, resize, turn, edit text in place ──
  _schIds() { return schSelected(this.sel).filter(i => this.fig.canvas?.shapes[i]); },

  _schSetSel(ids) { const u = [...new Set(ids)]; this.sel = u.length ? { kind: 'sch', index: u[u.length - 1], multi: u.length > 1 ? u : undefined } : { kind: 'page', index: null }; },

  /** Boxes of the shapes in cm, from the page as drawn. */
  _schBoxes() { const L = this._layout, sc = L?.scale; if (!sc) return {}; return Object.fromEntries(L.regions.map(r => [r.index, { x: (r.x - sc.ox) / sc.u, y: (r.y - sc.oy) / sc.u, w: r.w / sc.u, h: r.h / sc.u }])); },

  _schDown(e, p) {
    const L = this._layout, S = this.fig.canvas.shapes, tol = 6 / this._view.k, ids = this._schIds();
    if (ids.length === 1) {
      const reg = L.regions.find(g => g.index === ids[0]), hd = reg?.handles?.find(q => Math.hypot(q.x - p.x, q.y - p.y) <= tol);
      if (hd) { this._drag = { kind: 'sch', ids, start: p, handle: hd.set, c: reg.c, orig: { [ids[0]]: JSON.parse(JSON.stringify(S[ids[0]])) }, moved: false }; this.canvas.setPointerCapture(e.pointerId); return; }
    }
    const i = schematicAt(L, p.x, p.y, 4 / this._view.k), add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (i < 0) {
      // empty page: drag a box to select the shapes inside it (Shift adds to the selection)
      if (!add) this.sel = { kind: 'page', index: null };
      this._schBox = { a: p, b: p, add, keep: add ? ids : [] }; this.canvas.setPointerCapture(e.pointerId);
      this.tab = 'plot'; this._panel(); this._draw(); return;
    }
    if (add) { this._schSetSel(ids.includes(i) ? ids.filter(x => x !== i) : [...ids, i]); this.tab = 'plot'; this._panel(); this._draw(); return; }
    const move = ids.includes(i) ? ids : [i];
    this._schSetSel(move.length > 1 ? move : [i]);
    const regs = L.regions, others = regs.filter(r => !move.includes(r.index)), mine = regs.filter(r => move.includes(r.index));
    const x0 = Math.min(...mine.map(r => r.x)), y0 = Math.min(...mine.map(r => r.y)), x1 = Math.max(...mine.map(r => r.x + r.w)), y1 = Math.max(...mine.map(r => r.y + r.h));
    this._drag = { kind: 'sch', ids: move, start: p, handle: null, orig: Object.fromEntries(move.map(k => [k, JSON.parse(JSON.stringify(S[k]))])), box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, others, moved: false };
    this.canvas.setPointerCapture(e.pointerId);
    this.tab = 'plot'; this._panel(); this._draw();
  },

  _schMove(e, p) {
    if (this._schBox) { this._schBox.b = p; this._draw(); return; }
    const d = this._drag;
    if (d?.kind !== 'sch') {
      const ids = this._schIds(), reg = ids.length === 1 && this._layout.regions.find(g => g.index === ids[0]), hd = reg?.handles?.find(q => Math.hypot(q.x - p.x, q.y - p.y) <= 6 / this._view.k);
      this.canvas.style.cursor = hd ? (hd.round ? 'grab' : 'nwse-resize') : schematicAt(this._layout, p.x, p.y, 4 / this._view.k) >= 0 ? 'move' : 'default';
      return;
    }
    if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) < 2 / this._view.k) return;
    if (!d.moved) { this._snap(); d.moved = true; }
    const sc = this._layout.scale, u = sc.u, S = this.fig.canvas.shapes;
    if (d.handle === 'rot') { const h = S[d.ids[0]]; if (h) rotateShape(h, d.c[0], d.c[1], p.x, p.y, e.altKey); this._draw(); return; }
    const grid = v => (e.altKey ? v : Math.round(v * 20) / 20);
    if (d.handle) { const h = S[d.ids[0]]; if (h) resizeShape(h, d.orig[d.ids[0]], d.handle, grid((p.x - d.start.x) / u), grid((p.y - d.start.y) / u)); this._draw(); return; }
    // move: snap the moving group to the other shapes' edges and centres and to the page centre (Alt: free)
    let mx = p.x - d.start.x, my = p.y - d.start.y; this._schGuides = null;
    if (!e.altKey) { const sn = snapBox({ ...d.box, x: d.box.x + mx, y: d.box.y + my }, d.others, 5 / this._view.k, { w: this.canvas.width / (window.devicePixelRatio || 1) / this._view.k, h: this.canvas.height / (window.devicePixelRatio || 1) / this._view.k }); mx += sn.dx; my += sn.dy; this._schGuides = sn.guides.length ? sn.guides : null; }
    const dx = this._schGuides?.some(g => 'x' in g) || e.altKey ? mx / u : grid(mx / u), dy = this._schGuides?.some(g => 'y' in g) || e.altKey ? my / u : grid(my / u);
    d.ids.forEach(k => { if (S[k]) moveShape(S[k], d.orig[k], +dx.toFixed(4), +dy.toFixed(4)); });
    this._draw();
  },

  /** Pointer up on a schematic page: finish a box selection or a drag. Returns true when it handled it. */
  _schUp() {
    if (this._schBox) {
      const b = this._schBox; this._schBox = null;
      const x0 = Math.min(b.a.x, b.b.x), x1 = Math.max(b.a.x, b.b.x), y0 = Math.min(b.a.y, b.b.y), y1 = Math.max(b.a.y, b.b.y);
      if (x1 - x0 > 2 || y1 - y0 > 2) { const inBox = this._layout.regions.filter(r => r.x >= x0 && r.x + r.w <= x1 && r.y >= y0 && r.y + r.h <= y1).map(r => r.index); this._schSetSel([...b.keep, ...inBox]); }
      this._panel(); this._draw(); return true;
    }
    if (this._drag?.kind === 'sch') { const moved = this._drag.moved; this._drag = null; this._schGuides = null; if (moved) { this._save(); this._panel(); } this._draw(); return true; }
    return false;
  },

  _schDbl(p) {
    const i = schematicAt(this._layout, p.x, p.y, 4 / this._view.k), h = this.fig.canvas.shapes[i];
    if (!h) return;
    this._schSetSel([i]);
    if (h.kind !== 'text') { this.tab = 'plot'; this._panel(); this._draw(); return; }
    // edit the words in place, in a box over the text (Enter keeps, Shift+Enter a new line, Esc cancels)
    const reg = this._layout.regions.find(r => r.index === i);
    this._editText(null, { bbox: { x: reg.x, y: reg.y, w: reg.w, h: reg.h }, size: reg.size, text: h.text }, { get: () => h.text, set: v => { h.text = v; } });
  },

  _schCopy() { const ids = this._schIds(); if (!ids.length) return false; this._schClip = copyShapes(this.fig.canvas.shapes, ids); try { localStorage.setItem(SCHCLIP, JSON.stringify(this._schClip)); } catch { /* fine */ } showMessage(`${ids.length} shape${ids.length === 1 ? '' : 's'} copied: paste them on any schematic page (Ctrl+V).`, 'info'); return true; },

  _schPaste() {
    let clip = this._schClip; if (!clip) { try { clip = JSON.parse(localStorage.getItem(SCHCLIP) || 'null'); } catch { clip = null; } }
    if (!this.fig.canvas || !clip?.length) return false;
    this._snap(); const S = this.fig.canvas.shapes, n0 = S.length; S.push(...pasteShapes(clip, 0.4, 0.4)); this._schClip = pasteShapes(clip, 0.4, 0.4);   // the next paste lands a step further
    this._schSetSel(S.slice(n0).map((_, k) => n0 + k)); this._changed(); return true;
  },


  /** Schematic page: add shapes, the list of shapes, and the settings of the selected one. */
  _pSchematic() {
    const S = this.fig.canvas.shapes, ids = this._schIds(), i = ids.length === 1 ? ids[0] : -1, h = S[i];
    const name = q => (q.kind === 'text' ? `“${String(q.text).slice(0, 24)}”` : q.kind === 'ebox' ? `Energy boxes${q.title ? ` — ${q.title}` : ''}` : SCHEMATIC_KINDS[q.kind]);
    const nf = (k, label, v, step = 0.05) => `<label class="dp-f"><span>${label}</span><input type="number" step="${step}" data-k="sch.${k}" data-live value="${esc(v ?? '')}"></label>`;
    const colour = (k, label, v, noKey) => `<label class="dp-f"><span>${label}</span><span class="dp-colrow"><input type="color" data-k="sch.${k}" value="${esc(v && v !== 'none' ? v : '#000000')}" ${v === 'none' ? 'disabled' : ''}>${noKey ? `<label class="dp-check"><input type="checkbox" data-k="sch.${noKey}" ${v === 'none' ? 'checked' : ''}> none</label>` : ''}</span></label>`;
    let ed = '';
    const tools = `<div class="dp-sub">Align</div><div class="dp-btns dp-align">${[['left', '⇤ Left'], ['hcenter', '↔ Centre'], ['right', 'Right ⇥'], ['top', '⤒ Top'], ['vcenter', '↕ Middle'], ['bottom', 'Bottom ⤓']].map(([m, l]) => `<button type="button" class="btn btn-ghost" data-act="sch-align" data-mode="${m}">${l}</button>`).join('')}</div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="sch-align" data-mode="hdist" ${ids.length < 3 ? 'disabled' : ''} title="Equal gaps from left to right (three or more)">Distribute across</button><button type="button" class="btn btn-ghost" data-act="sch-align" data-mode="vdist" ${ids.length < 3 ? 'disabled' : ''} title="Equal gaps from top to bottom (three or more)">Distribute down</button></div>`;
    const clip = `<button type="button" class="btn btn-ghost" data-act="sch-copy" title="Ctrl+C: copy, then paste on any schematic page with Ctrl+V">Copy</button><button type="button" class="btn btn-ghost" data-act="sch-paste" title="Ctrl+V">Paste</button>`;
    if (ids.length > 1) ed = this._sec(`${ids.length} shapes selected`, `${tools}<div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="sch-dup">Duplicate</button>${clip}<button type="button" class="btn btn-ghost" data-act="sch-del">Delete</button></div><p class="dp-hint">Drag one to move them together; arrow keys nudge them all.</p>`);
    if (h) {
      const geo = h.kind === 'line' || h.kind === 'arrow'
        ? `<div class="dp-row2">${nf('x1', 'Start x (cm)', h.x1)}${nf('y1', 'Start y (cm)', h.y1)}</div><div class="dp-row2">${nf('x2', 'End x (cm)', h.x2)}${nf('y2', 'End y (cm)', h.y2)}</div>${h.kind === 'arrow' ? `<div class="dp-row2">${nf('curve', 'Curve (−1 … 1)', h.curve, 0.05)}<label class="dp-f"><span>Heads</span><select data-k="sch.head">${opts({ end: 'At the end', both: 'Both ends' }, h.head || 'end')}</select></label></div>` : ''}`
        : `<div class="dp-row2">${nf('x', h.kind === 'rect' || h.kind === 'ebox' || h.kind === 'text' ? 'x (cm)' : 'Centre x (cm)', h.x)}${nf('y', h.kind === 'rect' || h.kind === 'ebox' ? 'y (cm)' : h.kind === 'text' ? 'y (cm, middle)' : 'Centre y (cm)', h.y)}</div>`;
      const size = h.kind === 'circle' ? nf('w', 'Diameter (cm)', h.w) : h.kind === 'ellipse' || h.kind === 'rect' ? `<div class="dp-row2">${nf('w', 'Width (cm)', h.w)}${nf('h', 'Height (cm)', h.h)}</div>` : '';
      const rot = ['ellipse', 'rect', 'text'].includes(h.kind) ? `<label class="dp-f"><span>Rotation (°)</span><input type="number" step="5" data-k="sch.rot" data-live value="${esc(h.rot ?? 0)}"></label>` : '';
      const look = ['ellipse', 'circle', 'rect', 'line', 'arrow'].includes(h.kind)
        ? `<div class="dp-row2">${colour('stroke', 'Line colour', h.stroke, 'noStroke')}${h.kind === 'line' || h.kind === 'arrow' ? '' : colour('fill', 'Fill', h.fill, 'noFill')}</div>
          <div class="dp-row2">${nf('width', 'Line width', h.width, 0.1)}<label class="dp-f"><span>Dashes</span><select data-k="sch.dash">${opts({ solid: 'Solid', dash: 'Dashed', dot: 'Dotted', dashdot: 'Dash-dot' }, h.dash || 'solid')}</select></label></div>
          ${h.kind === 'line' || h.kind === 'arrow' ? '' : `<label class="dp-f"><span>Fill opacity</span><input type="range" min="0" max="1" step="0.05" data-k="sch.alpha" value="${esc(h.alpha ?? 1)}"></label>`}` : '';
      const text = h.kind === 'text' ? `<label class="dp-f"><span>Text</span><input data-k="sch.text" data-live value="${esc(h.text)}" placeholder="d_{z²}, x^{2}, Δ, ↑"></label>
          <div class="dp-row3">${nf('size', 'Size (pt)', h.size, 0.5)}<label class="dp-f"><span>Colour</span><input type="color" data-k="sch.color" value="${esc(h.color || '#000000')}"></label><label class="dp-f"><span>Align</span><select data-k="sch.align">${opts({ left: 'Left', center: 'Centre', right: 'Right' }, h.align || 'left')}</select></label></div>
          <label class="dp-check"><input type="checkbox" data-k="sch.bold" ${h.bold ? 'checked' : ''}> Bold</label>` : '';
      const eb = h.kind === 'ebox' ? `<label class="dp-f"><span>Title</span><input data-k="sch.title" data-live value="${esc(h.title || '')}"></label>
          <label class="dp-f dp-col"><span>Rows, top first: label | spins | fill</span><textarea data-k="sch.rowsText" rows="6" spellcheck="false">${esc(boxRowsText(h.rows))}</textarea></label>
          <p class="dp-hint">Spins: ↑, ↓ or ↑↓ (or u, d, ud); fill: a colour such as #fff1b8 to highlight a box.</p>
          <div class="dp-row3">${nf('bw', 'Box width (cm)', h.bw)}${nf('bh', 'Box height (cm)', h.bh)}${nf('gap', 'Gap (cm)', h.gap, 0.02)}</div>
          <div class="dp-row2">${nf('size', 'Label size (pt)', h.size, 0.5)}${nf('width', 'Line width', h.width, 0.1)}</div>` : '';
      ed = this._sec(`Selected: ${esc(name(h))}`, `${geo}${size}${rot}${look}${text}${eb}
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="sch-dup">Duplicate</button><button type="button" class="btn btn-ghost" data-act="sch-front">To front</button><button type="button" class="btn btn-ghost" data-act="sch-back">To back</button>${clip}<button type="button" class="btn btn-ghost" data-act="sch-del">Delete</button></div>`);
    }
    return this._sec('Schematic', `<div class="dp-btns dp-sch-add">${Object.entries(SCHEMATIC_KINDS).map(([k, l]) => `<button type="button" class="btn btn-ghost" data-act="sch-add" data-kind="${k}">+ ${l}</button>`).join('')}</div>
        ${S.length ? `<ul class="dp-serlist">${S.map((q, j) => `<li class="${ids.includes(j) ? 'on' : ''}" data-sch="${j}"><i style="background:${esc(q.kind === 'text' ? q.color || '#000' : q.fill && q.fill !== 'none' ? q.fill : q.stroke || '#000')}"></i><span>${richHtml(name(q))}</span></li>`).join('')}</ul>` : ''}
        <p class="dp-hint">Click a shape to select it (Shift+click or drag a box for more), drag to move — it snaps to the other shapes (Alt: free) — drag the square to resize and the round handle to turn it. Arrow keys nudge (Shift: 0.5 cm); double-click a text to edit it in place; Ctrl+C / Ctrl+V copy shapes between schematic pages; Delete removes. Text takes _{sub} and ^{super}. The page size is in Page.</p>`) + ed;
  },
};
