// Data Plotter: export (methods of DataPlotterPage, mixed into its prototype).
import { PAGE_PRESETS, figureSizePt } from '../../lib/plotCore.js';
import { VectorContext } from '../../lib/vectorCanvas.js';
import { withPngDpi } from '../../lib/pngExport.js';
import { encodeTiff } from '../../lib/imageEncode.js';
import { showMessage } from '../../lib/notify.js';
import { sendToFigureMaker, blobToText, figureEditBar } from '../../lib/figureHandoff.js';
import { columnsToCsv } from '../../lib/dataImport.js';
import { esc, num, opts, download } from './shared.js';

export const exportMethods = {

  // ═══ export ══════════════════════════════════════════════════════════════
  /** One graph (figure or layout) as a file: { blob, ext }. format png | tiff | svg | pdf; the graph's own size. */
  async _renderGraph(graphFig, fmtOut, dpi, title) {
    const fig = this._figForDraw(graphFig), { W, H } = figureSizePt(fig);
    if (fmtOut === 'svg' || fmtOut === 'pdf') {
      const vc = new VectorContext(W, H);
      this._paint(vc, W, H, {}, graphFig);
      if (fmtOut === 'svg') return { blob: new Blob([vc.toSVG({ widthPt: W, heightPt: H, title })], { type: 'image/svg+xml' }), ext: 'svg' };
      const pdf = await vc.toPDF({ widthPt: W, heightPt: H, title });
      return { blob: pdf instanceof Blob ? pdf : new Blob([pdf], { type: 'application/pdf' }), ext: 'pdf' };
    }
    const k = dpi / 72, cv = document.createElement('canvas');
    cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    if (cv.width * cv.height > 64e6) throw new Error('That size and DPI exceed 64 megapixels: lower the DPI.');
    const ctx = cv.getContext('2d'); ctx.scale(k, k);
    this._paint(ctx, W, H, {}, graphFig);
    if (fmtOut === 'tiff') {
      const img = ctx.getImageData(0, 0, cv.width, cv.height);
      const out = encodeTiff(img.data, cv.width, cv.height, { dpi, alpha: Boolean(fig.transparent) });
      return { blob: out instanceof Blob ? out : new Blob([out], { type: 'image/tiff' }), ext: 'tif' };
    }
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    const withDpi = await withPngDpi(blob, dpi);
    return { blob: withDpi instanceof Blob ? withDpi : new Blob([withDpi], { type: 'image/png' }), ext: 'png' };
  },


  async _export() {
    if (!this._hasContent()) return showMessage('Plot something first.', 'info');
    const base = this._base().replace(/[^\w.-]+/g, '_');
    try { const r = await this._renderGraph(this.fig, this.fig.exportFormat || 'png', Number(this.fig.dpi) || 600, base); download(r.blob, `${base}.${r.ext}`); this._log('Export', `${this.graph.name} as ${r.ext.toUpperCase()}`); }
    catch (err) { showMessage(err.message); }
  },


  /** The graph as a vector picture in the Figure Maker (true size; sending it again updates that copy). */
  async _sendToFigure() {
    if (!this._hasContent()) return showMessage('Plot something first.', 'info');
    try {
      const r = await this._renderGraph(this.fig, 'svg', 0, this.graph.name), g = this.graph;
      // source data: every sheet the graph's series read from
      const ids = [...new Set((g.figure.series || []).map(sr => sr.sheet))], sheets = this.project.sheets.filter(sh => ids.includes(sh.id));
      const data = sheets.map(sh => ({ name: `${String(g.name).replace(/[^\w.-]+/g, '_')}_${String(sh.name || 'sheet').replace(/[^\w.-]+/g, '_')}.csv`, text: columnsToCsv(sh.columns || []) }));
      const project = JSON.stringify({ tool: 'data-plotter', version: 1, ...this._leanProject(), graph: g.id });
      sendToFigureMaker({ name: g.name, svg: await blobToText(r.blob), data, source: { tool: 'data-plotter', key: `data-plotter:${g.id}`, label: 'Data Plotter', page: 'data-plotter', project } });
    }
    catch (err) { showMessage(err.message || 'Could not send the graph.'); }
  },

  /** Opened from the Figure Maker ("Edit in Data Plotter"): its project, on the sent graph. */
  openFromFigure(edit) {
    this._openProject(edit.project);
    try { const id = JSON.parse(edit.project).graph; if (id) this._goGraph(id); } catch { /* the graph stays the first */ }
    figureEditBar(this.container, { name: edit.name, onSend: () => this._sendToFigure() });
  },

  /** The figure as a PNG on the clipboard, ready to paste into Word, PowerPoint or a chat. */
  async _copyFigure() {
    if (!this._hasContent()) return showMessage('Plot something first.', 'info');
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('This browser cannot put images on the clipboard: use Export instead.');
      const dpi = Math.min(600, Number(this.fig.dpi) || 300);
      // ClipboardItem accepts a promise, so the copy still counts as part of the click in Safari
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': this._renderGraph(this.fig, 'png', dpi, this.graph.name).then(r => r.blob) })]);
      showMessage(`Figure copied (${dpi} DPI PNG): paste it into Word, PowerPoint or a message.`, 'info');
    } catch (err) { showMessage(err.message || 'Could not copy the figure.'); }
  },


  /** Export window: format, size, resolution and a preview of exactly what will be written. */
  _exportDialog() {
    if (!this._hasContent()) return showMessage('Plot something first.', 'info');
    const f = this.fig;
    const wrap = document.createElement('div');
    wrap.className = 'dp-modal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', 'Export figure');
    wrap.innerHTML = `<div class="dp-dialog dp-export">
      <header><b>Export “${esc(this.graph.name)}”</b><button type="button" class="dp-x" data-close aria-label="Close">×</button></header>
      <div class="dp-exp-body"><div class="dp-exp-preview"><canvas data-prev></canvas></div>
        <div class="dp-exp-opts">
          <label>Format<select data-e="exportFormat">${opts({ png: 'PNG', tiff: 'TIFF', svg: 'SVG (vector)', pdf: 'PDF (vector)' }, f.exportFormat || 'png')}</select></label>
          <label>Resolution<select data-e="dpi">${opts({ 300: '300 DPI', 600: '600 DPI', 1200: '1200 DPI' }, f.dpi || 600)}</select></label>
          <label>Journal size<select data-e="page">${opts({ ...Object.fromEntries(Object.entries(PAGE_PRESETS).map(([k, v]) => [k, v.label])), custom: 'Custom' }, f.page)}</select></label>
          <div class="dp-row2"><label>Width (cm)<input type="number" step="0.05" min="2" data-e="widthCm" value="${f.widthCm}"></label><label>Height (cm)<input type="number" step="0.05" min="2" data-e="heightCm" value="${f.heightCm}"></label></div>
          <label class="dp-check"><input type="checkbox" data-e="transparent" ${f.transparent ? 'checked' : ''}> Transparent background</label>
          <p class="dp-hint" data-info></p>
        </div></div>
      <footer><span></span><button type="button" class="btn btn-ghost" data-tofig title="Put this graph (vector, true size) on the Figure Maker page; send again to update it there">Send to Figure Maker</button><button type="button" class="btn btn-ghost" data-copy title="Copy as a PNG to paste into Word, PowerPoint or a chat">Copy to clipboard</button><button type="button" class="btn btn-ghost" data-all title="Pick graphs in the gallery: one file each, in a .zip" ${this.project.graphs.length > 1 ? '' : 'hidden'}>Several graphs…</button><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-go>Export</button></footer></div>`;
    document.body.appendChild(wrap);
    const q = sel => wrap.querySelector(sel);
    q('[data-copy]').addEventListener('click', () => this._copyFigure());
    q('[data-tofig]').addEventListener('click', () => { close(); this._sendToFigure(); });
    q('[data-all]').addEventListener('click', () => { close(); this._galleryDialog(); });
    const paint = () => {
      const fig = this._figForDraw(), { W, H } = figureSizePt(fig), cv = q('[data-prev]'), box = 360, k = Math.min(box / W, box / H) * 1.4, dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(W * k * dpr); cv.height = Math.round(H * k * dpr); cv.style.width = `${Math.round(W * k)}px`; cv.style.height = `${Math.round(H * k)}px`;
      const ctx = cv.getContext('2d'); if (!ctx) return; ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      this._paint(ctx, W, H);
      const vec = ['svg', 'pdf'].includes(f.exportFormat), dpi = Number(f.dpi) || 600;
      q('[data-e="dpi"]').disabled = vec;
      const px = [Math.round(f.widthCm / 2.54 * dpi), Math.round(f.heightCm / 2.54 * dpi)];
      q('[data-info]').textContent = vec ? `${f.widthCm} × ${f.heightCm} cm, vector: sharp at any zoom; text stays text.` : `${f.widthCm} × ${f.heightCm} cm = ${px[0]} × ${px[1]} px at ${dpi} DPI${px[0] * px[1] > 64e6 ? ' — too large: lower the DPI' : ''}.`;
      q('[data-go]').disabled = !vec && px[0] * px[1] > 64e6;
    };
    let snapped = false;
    wrap.addEventListener('change', e => {
      const k = e.target.dataset.e; if (!k) return;
      if (!snapped) { this._snap(); snapped = true; }
      const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (k === 'page') { f.page = v; const pr = PAGE_PRESETS[v]; if (pr) { f.widthCm = pr.w; f.heightCm = pr.h; q('[data-e="widthCm"]').value = pr.w; q('[data-e="heightCm"]').value = pr.h; } }
      else if (k === 'widthCm' || k === 'heightCm') { const n = num(v); if (n > 0) { f[k] = n; f.page = 'custom'; q('[data-e="page"]').value = 'custom'; } }
      else f[k] = k === 'dpi' ? Number(v) : v;
      paint(); this._draw(); this._save();
    });
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esck); this._panel(); };
    const esck = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esck);
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
    q('[data-go]').addEventListener('click', async () => { await this._export(); close(); });
    paint();
  },
};
