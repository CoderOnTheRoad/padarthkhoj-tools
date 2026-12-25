// ─────────────────────────────────────────────────────────────────────────────
// Element key on top of a 3D structure view (Bader, PDOS structure, pathway tools).
// The key is drawn on a transparent 2D canvas laid over the viewer; boxes can be
// dragged (one box, or the whole key with Shift). The same drawing is put on the
// exported picture. Uses the shared, DOM-free src/lib/elementKey.js.
// ─────────────────────────────────────────────────────────────────────────────
import { arrangeKey, defaultKeyStyle, drawElementKey, keyElements, keyItem, KEY_CORNERS, KEY_LAYOUTS, KEY_TEXT_POS } from '../lib/elementKey.js';
import { atomColour } from '../lib/atomColours.js';
import '../styles/elementKey.css';

const FONT = 'Inter, Arial, Helvetica, sans-serif';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Elements and their colours as shown by a VisSelectViewer-based view (falls back to the element table). */
export function viewerElements(viewer) {
  const extra = (viewer?.placementObjects || []).map(o => o.userData?.keyElement).filter(Boolean);   // adsorbate atoms (pathway tools)
  const els = keyElements([...(viewer?.studioSource?.atoms || []).map(a => a.el), ...extra]);
  const colours = {};
  for (const m of viewer?.atomMeshes || []) {
    const el = m.userData?.element; if (!el || colours[el]) continue;
    const c = m.userData.origColor; if (c?.getHexString) colours[el] = `#${c.getHexString()}`;
  }
  return { elements: els, colourOf: el => colours[el] || atomColour(el) };
}

/** Plain state (kept in projects / undo by the page if it wants): { on, style, items }. */
export function defaultOverlayKey() { return { on: false, style: { ...defaultKeyStyle(), corner: 'tr', ballSize: 14 }, items: [] }; }

export class ElementKeyOverlay {
  /**
   * host: the element the viewer canvas sits in (position: relative is set here).
   * opts: { source: () => ({ elements, colourOf }), onChange?: () => void, theme?: () => boolean (light) }
   */
  constructor(host, opts = {}) {
    this.host = host; this.opts = opts; this.key = defaultOverlayKey(); this._hits = [];
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    this.canvas = document.createElement('canvas'); this.canvas.className = 'pk-key-overlay';
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '3' });
    host.appendChild(this.canvas);
    this._down = e => this._pointerDown(e);
    host.addEventListener('pointerdown', this._down, true);   // capture: a grabbed box wins over the 3D rotation
    this._move = e => this._hover(e); host.addEventListener('pointermove', this._move);
    this._ro = new ResizeObserver(() => this.draw()); this._ro.observe(host);
    this.draw();
  }
  /** Radius of a ball in frame units. */
  _radius(it) { const st = this.key.style; return (Number(it.size) || Number(st.ballSize) || 14) * (Number(st.ballScale) || 1); }
  _env(light) {
    const src = this.opts.source?.() || { elements: [], colourOf: atomColour };
    return { colourOf: src.colourOf || atomColour, radiusOf: it => this._radius(it), finish: this.key.style.finish || 'glossy', outline: this.key.style.outline ? { on: true, width: 1, colour: '#111111' } : null, fontStack: FONT, textColour: light ? '#111111' : '#f1f5f9' };
  }
  _light() { return this.opts.theme ? this.opts.theme() : document.documentElement.classList.contains('light-mode'); }
  /** Frame = the whole view (the key is placed as fractions of it, so exports at any size match). */
  draw() {
    const c = this.canvas, r = this.host.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext('2d'); if (!ctx) return; ctx.clearRect(0, 0, w, h);
    if (!this.key.on || !this.key.items.length) { this._hits = []; return; }
    this._hits = drawElementKey(ctx, { x: 0, y: 0, w, h }, this.key, this._env(this._light())).map(b => ({ ...b, x0: b.x0 / dpr, x1: b.x1 / dpr, y0: b.y0 / dpr, y1: b.y1 / dpr }));
  }
  /** Draw the key onto an exported picture (any size; same place and relative size as on screen). */
  drawOnto(ctx, width, height, { light = true } = {}) {
    if (!this.key.on || !this.key.items.length) return;
    drawElementKey(ctx, { x: 0, y: 0, w: width, h: height }, this.key, this._env(light));
  }
  /** A PNG blob with the key added on top. */
  async composeBlob(blob, { light = true } = {}) {
    if (!this.key.on || !this.key.items.length || !blob) return blob;
    const bmp = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0); this.drawOnto(ctx, c.width, c.height, { light });
    return new Promise(res => c.toBlob(b => res(b || blob), 'image/png'));
  }
  /** The viewer's picture with the key, at the screen size × scale (renders once so the WebGL buffer is fresh). */
  async snapshot(viewer, scale = 2) {
    viewer.renderer.render(viewer.scene, viewer.camera);
    const src = viewer.canvas, c = document.createElement('canvas');
    const w = Math.round((src.clientWidth || src.width) * scale), h = Math.round((src.clientHeight || src.height) * scale);
    c.width = w; c.height = h; const ctx = c.getContext('2d'); ctx.drawImage(src, 0, 0, w, h);
    this.drawOnto(ctx, w, h, { light: this._light() });
    return new Promise(res => c.toBlob(res, 'image/png'));
  }

  // ── editing ──
  set(state) { this.key = { ...defaultOverlayKey(), ...(state || {}), style: { ...defaultOverlayKey().style, ...(state?.style || {}) }, items: (state?.items || []).map(it => ({ ...it })) }; this.draw(); }
  get() { return JSON.parse(JSON.stringify(this.key)); }
  _aspect() { const r = this.host.getBoundingClientRect(); return r.width && r.height ? r.width / r.height : 1.5; }
  /** Add every element of the structure as a tidy group (keeps texts already edited). */
  addAll() {
    const { elements } = this.opts.source?.() || { elements: [] };
    const old = new Map(this.key.items.map(it => [it.el, it]));
    this.key.items = elements.map(el => ({ ...keyItem(el), ...(old.get(el) || {}) }));
    this.arrange(); this.key.on = this.key.items.length > 0; this._changed();
  }
  arrange() { arrangeKey(this.key.items, this.key.style, this._aspect(), it => this._radius(it)); this.draw(); }
  setStyle(k, v) { this.key.style[k] = v; if (['layout', 'corner', 'textPos', 'textSize', 'ballSize', 'gap'].includes(k)) this.arrange(); this._changed(); }
  setOn(on) { this.key.on = Boolean(on); if (this.key.on && !this.key.items.length) { this.addAll(); return; } this._changed(); }
  _changed() { this.draw(); this.opts.onChange?.(this.get()); }

  _hitAt(e) { const r = this.host.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return { x, y, hit: [...this._hits].reverse().find(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) }; }
  _hover(e) { if (this._drag) return; const { hit } = this._hitAt(e); this.host.style.cursor = hit ? 'grab' : ''; }
  _pointerDown(e) {
    if (!this.key.on || e.button !== 0) return;
    const { x, y, hit } = this._hitAt(e); if (!hit) return;
    e.preventDefault(); e.stopPropagation();
    const r = this.host.getBoundingClientRect(), group = e.shiftKey, start = this.key.items.map(it => [it.x, it.y]);
    this._drag = { x, y }; this.host.style.cursor = 'grabbing';
    const move = ev => {
      const dx = (ev.clientX - r.left - x) / r.width, dy = (ev.clientY - r.top - y) / r.height;
      this.key.items.forEach((it, i) => { if (group || i === hit.i) { it.x = +Math.max(0, Math.min(1, start[i][0] + dx)).toFixed(4); it.y = +Math.max(0, Math.min(1, start[i][1] + dy)).toFixed(4); } });
      this.draw();
    };
    const up = () => { window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); this._drag = null; this.host.style.cursor = ''; this._changed(); };
    window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true);
  }

  /** Controls (a <details> block) for a side panel; bind with bindControls(root). */
  controlsHtml(id = 'ekey', { saveButton = false } = {}) {
    const s = this.key.style, opt = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join('');
    return `<details class="pk-ekey" id="${id}"><summary>Element key (balls + symbols)</summary>
      <label class="pk-ekey-row"><input type="checkbox" data-ek="on" ${this.key.on ? 'checked' : ''}> Show the element key on the picture</label>
      <div class="pk-ekey-grid">
        <label>Layout<select data-ek="layout">${opt(KEY_LAYOUTS, s.layout)}</select></label>
        <label>Corner<select data-ek="corner">${opt(KEY_CORNERS, s.corner)}</select></label>
        <label>Text<select data-ek="textPos">${opt(KEY_TEXT_POS, s.textPos)}</select></label>
        <label>Text size<input type="number" min="6" max="60" step="1" data-ek="textSize" value="${esc(s.textSize)}"></label>
        <label>Ball size<input type="number" min="4" max="45" step="1" data-ek="ballSize" value="${esc(s.ballSize)}"></label>
        <label>Finish<select data-ek="finish">${opt({ glossy: 'Glossy', matte: 'Matte', flat: 'Flat' }, s.finish || 'glossy')}</select></label>
      </div>
      <label class="pk-ekey-row"><input type="checkbox" data-ek="outline" ${s.outline ? 'checked' : ''}> Outline</label>
      <div class="pk-ekey-btns"><button type="button" class="btn btn-ghost btn-sm" data-ek-act="all">Add all elements</button><button type="button" class="btn btn-ghost btn-sm" data-ek-act="arrange">Arrange as group</button>${saveButton ? '<button type="button" class="btn btn-ghost btn-sm" data-ek-act="save">Save picture (PNG)</button>' : ''}</div>
      <p class="pk-ekey-help">Drag a box on the picture to move it; Shift-drag moves the whole key. The key is added to exported pictures.</p>
    </details>`;
  }
  bindControls(root, { onSave } = {}) {
    root.querySelectorAll('[data-ek]').forEach(inp => inp.addEventListener(inp.type === 'number' ? 'input' : 'change', () => {
      const k = inp.dataset.ek, v = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Number(inp.value) : inp.value;
      if (k === 'on') this.setOn(v); else this.setStyle(k, v);
    }));
    root.querySelector('[data-ek-act="all"]')?.addEventListener('click', () => { this.addAll(); const on = root.querySelector('[data-ek="on"]'); if (on) on.checked = this.key.on; });
    root.querySelector('[data-ek-act="arrange"]')?.addEventListener('click', () => { this.arrange(); this._changed(); });
    root.querySelector('[data-ek-act="save"]')?.addEventListener('click', () => onSave?.());
  }
  dispose() { this.host.removeEventListener('pointerdown', this._down, true); this.host.removeEventListener('pointermove', this._move); this._ro.disconnect(); this.canvas.remove(); }
}
