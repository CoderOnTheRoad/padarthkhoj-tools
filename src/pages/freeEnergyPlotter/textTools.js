// Every text on the free energy diagram (state names, arrow labels, ΔG labels, title, panel letter, potential and
// added texts) can be clicked, moved, turned and formatted on its own. Mixed into FreeEnergyPlotterPage.
//
// Changes to a drawn text live in styleConfig.textEdits[id] = { text, dx, dy (mm), angle, family, size, bold, italic,
// color, hidden }; an added text keeps its own fields (x, y, fontSize, fontFamily, fontWeight, fontStyle, color, angle).
import { figureFontOptions, figureFontStack } from '../../lib/figureStyle.js';

const FIELD_OF_ANN = { size: 'fontSize', family: 'fontFamily', color: 'color', angle: 'angle', text: 'text' };
const hex = c => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : /^#[0-9a-f]{3}$/i.test(c || '') ? `#${c.slice(1).replace(/./g, d => d + d)}` : '#000000');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const textTools = {
  _txtAnn(id) { return String(id).startsWith('ann:') ? (this._state.annotations || []).find(a => `ann:${a.id}` === id) || null : null; },

  /** Change one text: a field set to null or '' goes back to the shared look. */
  _txtSet(id, patch) {
    const ann = this._txtAnn(id);
    if (ann) {
      for (const [f, v] of Object.entries(patch)) {
        if (f === 'bold') { if (v) ann.fontWeight = 'bold'; else ann.fontWeight = 'normal'; continue; }
        if (f === 'italic') { ann.fontStyle = v ? 'italic' : 'normal'; continue; }
        const k = FIELD_OF_ANN[f]; if (!k) continue;
        if (v == null || v === '') delete ann[k]; else ann[k] = v;
      }
      return;
    }
    const sc = this._state.styleConfig, all = (sc.textEdits ||= {}), e = (all[id] ||= {});
    for (const [f, v] of Object.entries(patch)) { if (v == null || v === '') delete e[f]; else e[f] = v; }
    if (!Object.keys(e).length) delete all[id];
  },

  _txtSelect(id) {
    this._selText = id || null;
    if (id) this._selPic = null;
    this._refreshPlot();
  },

  /** Move a text by (ddx, ddy) canvas pixels from where it started. */
  _txtPlace(id, start, ddx, ddy) {
    const L = this._engine?._layout; if (!L) return;
    const ann = this._txtAnn(id);
    if (ann) {
      ann.x = Math.round((start.x + ddx / L.plotW) * 10000) / 10000;
      ann.y = Math.round((start.y + ddy / L.plotH) * 10000) / 10000;
      return;
    }
    const k = this._engine._pxPerPt * 72 / 25.4;
    this._txtSet(id, { dx: Math.round((start.dx + ddx / k) * 100) / 100 || null, dy: Math.round((start.dy + ddy / k) * 100) / 100 || null });
  },
  _txtStart(id) {
    const ann = this._txtAnn(id);
    if (ann) return { x: Number(ann.x) || 0, y: Number(ann.y) || 0 };
    const e = this._state.styleConfig.textEdits?.[id] || {};
    return { dx: Number(e.dx) || 0, dy: Number(e.dy) || 0 };
  },

  /** Delete an added text; hide any other text (Labels → Texts shows it again). */
  _txtDelete(id) {
    if (this._txtAnn(id)) this._state.annotations = this._state.annotations.filter(a => `ann:${a.id}` !== id);
    else this._txtSet(id, { hidden: true });
    this._selText = null; this._refreshPlot();
  },

  /** Back to the automatic place and the shared look (an added text keeps its place and words). */
  _txtReset(id) {
    const ann = this._txtAnn(id);
    if (ann) { ['fontSize', 'fontFamily', 'fontWeight', 'fontStyle', 'color', 'angle'].forEach(k => delete ann[k]); }
    else if (this._state.styleConfig.textEdits) delete this._state.styleConfig.textEdits[id];
    this._refreshPlot();
  },

  _txtHiddenCount(state = this._state) { return Object.values(state.styleConfig?.textEdits || {}).filter(e => e.hidden).length; },
  _txtChangedCount(state = this._state) { return Object.keys(state.styleConfig?.textEdits || {}).length; },

  /** Labels → Texts buttons. */
  _txtCommand(cmd, sec) {
    const sc = this._state.styleConfig, all = sc.textEdits || {};
    if (cmd === 'show') Object.keys(all).forEach(id => this._txtSet(id, { hidden: null }));
    else if (cmd === 'reset') delete sc.textEdits;
    else if (cmd === 'font') {
      const f = sec?.querySelector('[data-txt-font]')?.value; if (!f) return;
      sc.fontConfig ||= {};
      ['axisLabel', 'tickNumber', 'legend'].forEach(k => { sc.fontConfig[k] = { ...(sc.fontConfig[k] || {}), family: f }; });
      Object.keys(all).forEach(id => this._txtSet(id, { family: null }));
      (this._state.annotations || []).forEach(a => delete a.fontFamily);
    }
    this._renderTab(); this._refreshPlot();
  },

  /** The floating bar over the selected text: font, size, bold, italic, colour, angle, words, reset, hide. */
  _txtBar() {
    const layer = this.container.querySelector('#fep-annotation-layer'); if (!layer) return;
    const E = this._engine, b = this._selText && E?.textBox(this._selText), L = E?._layout;
    let bar = layer.querySelector('.fep-txt-bar');
    if (!b || !L) { bar?.remove(); if (!this._txtEditing) layer.querySelector('.fep-txt-edit')?.remove(); return; }
    const corners = [[b.x0, b.y0], [b.x0 + b.w, b.y0], [b.x0, b.y0 + b.h], [b.x0 + b.w, b.y0 + b.h]].map(([x, y]) => E.textPoint(b, x, y));
    const [hx, hy] = E.textHandle(b);
    const minX = Math.min(...corners.map(c => c[0]), hx), minY = Math.min(...corners.map(c => c[1]), hy - 6), maxY = Math.max(...corners.map(c => c[1]));
    const place = el => {
      el.style.left = `${Math.max(0, Math.min(minX, L.W - 360)) / L.W * 100}%`;
      if (minY > 40) { el.style.top = `calc(${minY / L.H * 100}% - 36px)`; } else { el.style.top = `calc(${maxY / L.H * 100}% + 10px)`; }
    };
    // Typing in a field of the bar: keep it, only move it
    if (bar && bar.dataset.id === b.id && bar.contains(document.activeElement)) { place(bar); return; }
    bar?.remove();
    const ann = !!this._txtAnn(b.id);
    bar = document.createElement('div'); bar.className = 'fep-txt-bar'; bar.dataset.id = b.id;
    bar.innerHTML = `<span class="fep-txt-kind">${esc(b.kind)}</span>
      <select class="fep-sel fep-sel-xs" data-tf="family" title="Font">${figureFontOptions(b.family)}</select>
      <input class="fep-inp" type="number" data-tf="size" value="${b.size}" min="3" max="48" step="0.5" title="Size (pt at the printed size)">
      <button type="button" class="fep-txt-b ${b.bold ? 'on' : ''}" data-tf="bold" title="Bold"><b>B</b></button>
      <button type="button" class="fep-txt-b ${b.italic ? 'on' : ''}" data-tf="italic" title="Italic"><i>I</i></button>
      <input type="color" data-tf="color" value="${hex(b.color)}" title="Colour">
      <input class="fep-inp" type="number" data-tf="angle" value="${Math.round(b.angle * 10) / 10}" min="-180" max="180" step="5" title="Angle (°, counter-clockwise). Or drag the round handle.">°
      <button type="button" class="fep-txt-b" data-tc="a0" title="Flat">0°</button>
      <button type="button" class="fep-txt-b" data-tc="a90" title="Upright">90°</button>
      <button type="button" class="fep-txt-b" data-tc="edit" title="Change the words (or double-click the text)">✎</button>
      <button type="button" class="fep-txt-b" data-tc="reset" title="${ann ? 'Shared look again' : 'Automatic place and shared look again'}">Reset</button>
      <button type="button" class="fep-txt-b fep-txt-del" data-tc="del" title="${ann ? 'Delete this text' : 'Hide this text (Labels → Texts shows it again)'}">${ann ? 'Delete' : 'Hide'}</button>`;
    place(bar);
    const id = b.id, set = (f, v) => { this._txtSet(id, { [f]: v }); this._refreshPlot(); };
    bar.addEventListener('pointerdown', e => e.stopPropagation());
    bar.addEventListener('change', e => {
      const f = e.target.dataset.tf; if (!f) return;
      if (f === 'size') { const v = Number(e.target.value); if (v > 0) set('size', v); }
      else if (f === 'angle') set('angle', Number(e.target.value) || 0);
      else set(f, e.target.value);
    });
    bar.addEventListener('input', e => { if (e.target.dataset.tf === 'color') { this._txtSet(id, { color: e.target.value }); this._engine?.render(this._previewDark()); } });
    bar.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.dispatchEvent(new Event('change', { bubbles: true })); });
    bar.addEventListener('click', e => {
      const t = e.target.closest('[data-tf="bold"], [data-tf="italic"], [data-tc]'); if (!t) return;
      const box = this._engine?.textBox(id);
      if (t.dataset.tf) { set(t.dataset.tf, !box?.[t.dataset.tf]); return; }
      const c = t.dataset.tc;
      if (c === 'a0') set('angle', 0);
      else if (c === 'a90') set('angle', 90);
      else if (c === 'edit') this._txtEditor(id);
      else if (c === 'reset') this._txtReset(id);
      else if (c === 'del') this._txtDelete(id);
    });
    layer.appendChild(bar);
  },

  /** Type the words in place. Enter finishes (Shift+Enter: new line in an added text), Esc cancels. */
  _txtEditor(id, { selectAll = true } = {}) {
    const layer = this.container.querySelector('#fep-annotation-layer'), E = this._engine, b = E?.textBox(id), L = E?._layout;
    if (!layer || !b || !L) return;
    layer.querySelector('.fep-txt-edit')?.remove();
    const ann = this._txtAnn(id), ta = document.createElement('textarea');
    ta.className = 'fep-txt-edit'; ta.value = ann ? ann.text : b.text; ta.spellcheck = false;
    const [cx, cy] = E.textPoint(b, b.x0 + b.w / 2, b.y0 + b.h / 2);
    const w = Math.max(b.w + 24, 80), lines = ta.value.split('\n').length;
    Object.assign(ta.style, {
      left: `${(cx - w / 2) / L.W * 100}%`, top: `${(cy - b.h / 2 - 4) / L.H * 100}%`, width: `${w}px`,
      height: `${Math.max(b.sizePx * 1.3 * lines + 8, 22)}px`, fontSize: `${Math.max(b.sizePx, 11)}px`,
      fontFamily: figureFontStack(b.family), fontWeight: b.bold ? 'bold' : 'normal', fontStyle: b.italic ? 'italic' : 'normal',
    });
    this._txtEditing = true;
    let done = false;
    const finish = keep => {
      if (done) return; done = true; this._txtEditing = false;
      const v = ta.value.replace(/\s+$/, ''); ta.remove();
      if (keep) {
        if (ann) { if (v) ann.text = v; else { this._state.annotations = this._state.annotations.filter(a => a !== ann); this._selText = null; } }
        else this._txtSet(id, { text: v && v !== b.base ? v : null });
      }
      this._refreshPlot();
    };
    ta.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if (e.key === 'Enter' && !(e.shiftKey && ann)) { e.preventDefault(); finish(true); }
    });
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; });
    ta.addEventListener('blur', () => finish(true));
    ta.addEventListener('pointerdown', e => e.stopPropagation());
    layer.appendChild(ta);
    ta.focus(); if (selectAll) ta.select();
  },

  /** Click a text to select it, drag to move, drag the round handle to turn, double-click to type. Runs before the line tools. */
  _setupTextTools(canvas) {
    this._txtAbort?.abort();
    this._txtAbort = new AbortController();
    const opt = { signal: this._txtAbort.signal, capture: true };
    let drag = null;
    const at = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const over = (x, y) => this._engine && (this._engine.textHandleAt(x, y) || this._engine.textAt(x, y));
    canvas.addEventListener('pointerdown', e => {
      if (!this._engine || e.button !== 0) return;
      const { x, y } = at(e), E = this._engine;
      const h = E.textHandleAt(x, y);
      if (h) {
        e.stopImmediatePropagation(); e.preventDefault();
        drag = { mode: 'turn', id: h.id, px: h.px, py: h.py, a0: Math.atan2(y - h.py, x - h.px), angle0: h.angle };
        canvas.setPointerCapture?.(e.pointerId); return;
      }
      const b = E.textAt(x, y);
      if (!b) { if (this._selText) { this._selText = null; this._refreshPlot(); } return; }
      e.stopImmediatePropagation(); e.preventDefault();
      drag = { mode: 'move', id: b.id, x, y, start: this._txtStart(b.id), moved: false };
      canvas.setPointerCapture?.(e.pointerId);
      if (this._selText !== b.id) this._txtSelect(b.id);
    }, opt);
    canvas.addEventListener('pointermove', e => {
      const { x, y } = at(e);
      if (!drag) {
        const b = this._engine?.textHandleAt(x, y) ? 'turn' : this._engine?.textAt(x, y) ? 'text' : null;
        if (b) { e.stopImmediatePropagation(); canvas.style.cursor = b === 'turn' ? 'grab' : 'move'; }
        else if (canvas.style.cursor === 'move' || canvas.style.cursor === 'grab') canvas.style.cursor = '';
        return;
      }
      e.stopImmediatePropagation();
      if (drag.mode === 'turn') {
        let a = drag.angle0 - (Math.atan2(y - drag.py, x - drag.px) - drag.a0) * 180 / Math.PI;
        a = ((a + 540) % 360) - 180;
        const near = Math.round(a / 15) * 15;
        a = e.shiftKey || Math.abs(a - near) < 3 ? near : Math.round(a);
        this._txtSet(drag.id, { angle: a });
        canvas.style.cursor = 'grabbing';
      } else {
        let ddx = x - drag.x, ddy = y - drag.y;
        if (!drag.moved && Math.hypot(ddx, ddy) < 3) return;
        drag.moved = true;
        if (e.shiftKey) { if (Math.abs(ddx) > Math.abs(ddy)) ddy = 0; else ddx = 0; }
        this._txtPlace(drag.id, drag.start, ddx, ddy);
      }
      this._engine.render(this._previewDark()); this._txtBar();
    }, opt);
    const end = e => {
      if (!drag) return;
      e.stopImmediatePropagation();
      drag = null; this._refreshPlot();
    };
    canvas.addEventListener('pointerup', end, opt);
    canvas.addEventListener('pointercancel', end, opt);
    canvas.addEventListener('dblclick', e => {
      const { x, y } = at(e), b = this._engine?.textAt(x, y); if (!b) return;
      e.stopImmediatePropagation(); e.preventDefault();
      this._selText = b.id; this._txtEditor(b.id);
    }, opt);
    // The same press must not reach the line tools or the pictures
    ['mousedown', 'mousemove', 'mouseup', 'click'].forEach(type => canvas.addEventListener(type, e => {
      if (drag || over(at(e).x, at(e).y)) e.stopImmediatePropagation();
    }, opt));
    document.addEventListener('keydown', e => {
      if (!this._selText || !this.container.isConnected || this._txtEditing) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const id = this._selText, k = e.key;
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); this._txtDelete(id); }
      else if (k === 'Escape') { e.stopImmediatePropagation(); this._txtSelect(null); }
      else if (k === 'Enter') { e.preventDefault(); this._txtEditor(id); }
      else if (/^Arrow/.test(k)) {
        e.preventDefault(); e.stopImmediatePropagation();
        const step = e.shiftKey ? 10 : 1;
        this._txtPlace(id, this._txtStart(id), k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0);
        this._refreshPlot();
      }
    }, { signal: this._txtAbort.signal, capture: true });
  },
};
