// ─────────────────────────────────────────────────────────────────────────────
// Vector canvas: a stand-in for CanvasRenderingContext2D that records what a
// plot draws and writes it out as SVG or PDF, so the same drawing code produces
// both the on-screen picture and journal-ready vector files.
//
// Supported: paths (lines, rectangles, arcs, arcTo, Bézier curves), fill/stroke,
// dashes, caps/joins, alpha, transforms, text (fillText/strokeText with font,
// alignment, baseline and rotation) and images (drawImage).
// PDF text uses the standard Helvetica/Times fonts (+ Symbol for Greek letters,
// arrows and the minus sign); subscript/superscript digits use text rise.
// ─────────────────────────────────────────────────────────────────────────────
import { figureFont, pdfFontName } from './figureStyle.js';
import { replaySvg, svgBox, svgTextOf } from './svgReplay.js';

const TAU = Math.PI * 2;
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleOf = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
const r4 = v => Math.round(v * 1e4) / 1e4;

/** Parse a canvas font shorthand such as "italic 600 12.5px Arial, sans-serif". */
export function parseFont(font) {
  const m = /^\s*((?:(?:normal|italic|oblique|bold|bolder|lighter|small-caps|\d{3})\s+)*)([\d.]+)px\s+(.+)$/i.exec(font || '');
  if (!m) return { style: 'normal', weight: 'normal', size: 10, family: 'Arial, sans-serif' };
  const words = m[1].trim().toLowerCase().split(/\s+/).filter(Boolean);
  const style = words.find(w => w === 'italic' || w === 'oblique') || 'normal';
  const weightWord = words.find(w => /^\d{3}$/.test(w) || w === 'bold' || w === 'bolder' || w === 'lighter');
  const weight = weightWord === 'bold' || weightWord === 'bolder' || Number(weightWord) >= 600 ? 'bold' : weightWord && /^\d{3}$/.test(weightWord) ? weightWord : 'normal';
  return { style, weight, size: Number(m[2]), family: m[3].trim() };
}

export class VectorContext {
  /**
   * @param {number} width  drawing width in px (the same numbers the plot uses)
   * @param {number} height drawing height in px
   * @param {CanvasRenderingContext2D} [measure] a real 2D context used only to measure text and normalise colours
   */
  constructor(width, height, measure = null) {
    this.width = width; this.height = height;
    this.items = [];
    this._m = measure || (typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null);
    this.canvas = { width, height };
    this._stack = [];
    this._path = []; this._cur = null; this._start = null;
    Object.assign(this, { fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, globalAlpha: 1, font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', lineDashOffset: 0, shadowBlur: 0, shadowColor: 'transparent', globalCompositeOperation: 'source-over', imageSmoothingEnabled: true });
    this._dash = []; this._t = [1, 0, 0, 1, 0, 0];
  }

  // ── state ──
  save() { this._stack.push({ t: [...this._t], dash: [...this._dash], p: ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha', 'font', 'textAlign', 'textBaseline', 'lineDashOffset'].map(k => [k, this[k]]) }); }
  restore() { const s = this._stack.pop(); if (!s) return; this._t = s.t; this._dash = s.dash; s.p.forEach(([k, v]) => { this[k] = v; }); }
  setLineDash(d) { this._dash = Array.isArray(d) ? d.map(Number).filter(Number.isFinite) : []; }
  getLineDash() { return [...this._dash]; }
  translate(x, y) { this._t = mul(this._t, [1, 0, 0, 1, x, y]); }
  scale(x, y) { this._t = mul(this._t, [x, 0, 0, y, 0, 0]); }
  rotate(a) { const c = Math.cos(a), s = Math.sin(a); this._t = mul(this._t, [c, s, -s, c, 0, 0]); }
  transform(a, b, c, d, e, f) { this._t = mul(this._t, [a, b, c, d, e, f]); }
  setTransform(a = 1, b = 0, c = 0, d = 1, e = 0, f = 0) { if (typeof a === 'object') ({ a, b, c, d, e, f } = a); this._t = [a, b, c, d, e, f]; }
  resetTransform() { this._t = [1, 0, 0, 1, 0, 0]; }
  getTransform() { const [a, b, c, d, e, f] = this._t; return { a, b, c, d, e, f }; }
  clip() { /* not needed by the plots; kept so callers do not fail */ }
  createLinearGradient() { const stops = []; return { addColorStop: (o, c) => stops.push(c), toString: () => stops[0] || '#000000', _stops: stops }; }
  createRadialGradient() { return this.createLinearGradient(); }
  createPattern() { return '#000000'; }

  // ── paths (stored in device coordinates) ──
  beginPath() { this._path = []; this._cur = null; this._start = null; }
  _pt(x, y) { return apply(this._t, x, y); }
  moveTo(x, y) { this._path.push(['M', ...this._pt(x, y)]); this._cur = [x, y]; this._start = [x, y]; }
  lineTo(x, y) { if (!this._cur) return this.moveTo(x, y); this._path.push(['L', ...this._pt(x, y)]); this._cur = [x, y]; }
  closePath() { if (this._cur) { this._path.push(['Z']); this._cur = this._start ? [...this._start] : null; } }
  bezierCurveTo(x1, y1, x2, y2, x, y) { if (!this._cur) this.moveTo(x1, y1); this._path.push(['C', ...this._pt(x1, y1), ...this._pt(x2, y2), ...this._pt(x, y)]); this._cur = [x, y]; }
  quadraticCurveTo(qx, qy, x, y) { const [x0, y0] = this._cur || [qx, qy]; this.bezierCurveTo(x0 + 2 / 3 * (qx - x0), y0 + 2 / 3 * (qy - y0), x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), x, y); }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  roundRect(x, y, w, h, r = 0) { const rr = Math.min(Number(Array.isArray(r) ? r[0] : r) || 0, Math.abs(w) / 2, Math.abs(h) / 2); this.moveTo(x + rr, y); this.arcTo(x + w, y, x + w, y + h, rr); this.arcTo(x + w, y + h, x, y + h, rr); this.arcTo(x, y + h, x, y, rr); this.arcTo(x, y, x + w, y, rr); this.closePath(); }
  arc(cx, cy, r, a0, a1, ccw = false) {
    let sweep = a1 - a0;
    if (!ccw && sweep < 0) sweep = (sweep % TAU) + TAU; else if (ccw && sweep > 0) sweep = (sweep % TAU) - TAU;
    if (Math.abs(a1 - a0) >= TAU) sweep = ccw ? -TAU : TAU;
    const sx = cx + r * Math.cos(a0), sy = cy + r * Math.sin(a0);
    if (this._cur) this.lineTo(sx, sy); else this.moveTo(sx, sy);
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9)), step = sweep / n, k = 4 / 3 * Math.tan(step / 4);
    let a = a0;
    for (let i = 0; i < n; i++) {
      const b = a + step, c0 = Math.cos(a), s0 = Math.sin(a), c1 = Math.cos(b), s1 = Math.sin(b);
      this.bezierCurveTo(cx + r * (c0 - k * s0), cy + r * (s0 + k * c0), cx + r * (c1 + k * s1), cy + r * (s1 - k * c1), cx + r * c1, cy + r * s1);
      a = b;
    }
  }
  ellipse(cx, cy, rx, ry, rot, a0, a1, ccw) { this.save(); this.translate(cx, cy); this.rotate(rot); this.scale(rx, ry); this.arc(0, 0, 1, a0, a1, ccw); this.restore(); }
  arcTo(x1, y1, x2, y2, r) {
    if (!this._cur) { this.moveTo(x1, y1); return; }
    const [x0, y0] = this._cur;
    const v1 = [x0 - x1, y0 - y1], v2 = [x2 - x1, y2 - y1], l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
    if (!r || !l1 || !l2) { this.lineTo(x1, y1); return; }
    const u1 = [v1[0] / l1, v1[1] / l1], u2 = [v2[0] / l2, v2[1] / l2];
    const cross = u1[0] * u2[1] - u1[1] * u2[0], cos = u1[0] * u2[0] + u1[1] * u2[1];
    if (Math.abs(cross) < 1e-12) { this.lineTo(x1, y1); return; }
    const half = Math.acos(Math.max(-1, Math.min(1, cos))) / 2, d = r / Math.tan(half);
    const t1 = [x1 + u1[0] * d, y1 + u1[1] * d], t2 = [x1 + u2[0] * d, y1 + u2[1] * d];
    const bis = [u1[0] + u2[0], u1[1] + u2[1]], bl = Math.hypot(...bis), h = r / Math.sin(half);
    const c = [x1 + bis[0] / bl * h, y1 + bis[1] / bl * h];
    this.lineTo(...t1);
    this.arc(c[0], c[1], r, Math.atan2(t1[1] - c[1], t1[0] - c[0]), Math.atan2(t2[1] - c[1], t2[0] - c[0]), cross > 0);
  }

  // ── painting ──
  _paint(kind, style) {
    if (!this._path.length) return;
    const s = scaleOf(this._t);
    this.items.push({ kind: 'path', d: this._path.map(c => [...c]), mode: kind, color: this._color(style), alpha: this.globalAlpha, lw: this.lineWidth * s, cap: this.lineCap, join: this.lineJoin, dash: this._dash.map(v => v * s) });
  }
  fill() { this._paint('fill', this.fillStyle); }
  stroke() { this._paint('stroke', this.strokeStyle); }
  fillRect(x, y, w, h) { const p = this._path, c = this._cur, st = this._start; this.beginPath(); this.rect(x, y, w, h); this.fill(); this._path = p; this._cur = c; this._start = st; }
  strokeRect(x, y, w, h) { const p = this._path, c = this._cur, st = this._start; this.beginPath(); this.rect(x, y, w, h); this.stroke(); this._path = p; this._cur = c; this._start = st; }
  clearRect() { /* vector output starts empty */ }
  isPointInPath() { return false; }
  isPointInStroke() { return false; }

  /** Normalise any CSS colour to { hex, a }. */
  _color(c) {
    if (c && typeof c === 'object') c = c._stops?.[0] || '#000000';
    let s = String(c || '#000000');
    if (this._m) { this._m.fillStyle = '#000000'; this._m.fillStyle = s; s = String(this._m.fillStyle); }
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
    if (short) s = `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
    const named = { white: '#ffffff', black: '#000000', red: '#ff0000', blue: '#0000ff', green: '#008000', gray: '#808080', grey: '#808080' };
    if (named[s.toLowerCase()]) s = named[s.toLowerCase()];
    let m = /^#([0-9a-f]{6})$/i.exec(s);
    if (m) return { hex: `#${m[1].toLowerCase()}`, a: 1 };
    m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(s);
    if (m) {
      const h = v => Math.round(Number(v)).toString(16).padStart(2, '0');
      const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
      return { hex: `#${h(m[1])}${h(m[2])}${h(m[3])}`, a };
    }
    if (s === 'transparent') return { hex: '#000000', a: 0 };
    return { hex: '#000000', a: 1 };
  }

  // ── text ──
  measureText(text) {
    if (this._m) { this._m.font = this.font; return this._m.measureText(String(text)); }
    const f = parseFont(this.font);
    return { width: String(text).length * f.size * 0.55, fontBoundingBoxAscent: f.size * 0.8, fontBoundingBoxDescent: f.size * 0.2 };
  }
  _text(text, x, y, mode) {
    text = String(text ?? '');
    if (!text) return;
    const f = parseFont(this.font), m = this.measureText(text);
    const asc = m.fontBoundingBoxAscent ?? f.size * 0.8, desc = m.fontBoundingBoxDescent ?? f.size * 0.2;
    const align = this.textAlign === 'start' ? 'left' : this.textAlign === 'end' ? 'right' : this.textAlign;
    const dx = align === 'center' ? -m.width / 2 : align === 'right' ? -m.width : 0;
    const bl = this.textBaseline;
    const dy = bl === 'top' || bl === 'hanging' ? asc : bl === 'middle' ? (asc - desc) / 2 : bl === 'bottom' || bl === 'ideographic' ? -desc : 0;
    const t = mul(this._t, [1, 0, 0, 1, x + dx, y + dy]);
    const s = scaleOf(t);
    this.items.push({
      kind: 'text', text, mode, x: t[4], y: t[5], angle: Math.atan2(t[1], t[0]), size: f.size * s, width: m.width * s,
      family: f.family, weight: f.weight, style: f.style, color: this._color(mode === 'fill' ? this.fillStyle : this.strokeStyle),
      alpha: this.globalAlpha, lw: this.lineWidth * s, join: this.lineJoin,
    });
  }
  fillText(text, x, y) { this._text(text, x, y, 'fill'); }
  strokeText(text, x, y) { this._text(text, x, y, 'stroke'); }

  // ── images ──
  drawImage(img, ...a) {
    let sx = 0, sy = 0, sw = img.width, sh = img.height, dx, dy, dw, dh;
    if (a.length === 2) [dx, dy] = a, dw = img.width, dh = img.height;
    else if (a.length === 4) [dx, dy, dw, dh] = a;
    else [sx, sy, sw, sh, dx, dy, dw, dh] = a;
    let src = img;
    // an SVG picture drawn whole (img.vectorData = its data URL) is embedded as SVG in SVG output; PDF uses its pixels
    const vector = img.vectorData && !sx && !sy && Math.abs(sw - img.width) < 1 && Math.abs(sh - img.height) < 1;
    if (vector) { this.items.push({ kind: 'image', m: mul(this._t, [dw, 0, 0, dh, dx, dy]), source: img, svg: img.vectorData, alpha: this.globalAlpha }); return; }
    if (typeof document !== 'undefined' && (sx || sy || sw !== img.width || sh !== img.height || !img.toDataURL)) {
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw)); c.height = Math.max(1, Math.round(sh));
      c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height); src = c;
    }
    this.items.push({ kind: 'image', m: mul(this._t, [dw, 0, 0, dh, dx, dy]), source: src, alpha: this.globalAlpha });
  }

  // ── SVG ──
  /** SVG document; widthPt/heightPt set the printed size (defaults: 1 px = 0.75 pt). */
  toSVG({ widthPt = this.width * 0.75, heightPt = this.height * 0.75, title = '' } = {}) {
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const out = [`<?xml version="1.0" encoding="UTF-8"?>`, `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${r4(widthPt)}pt" height="${r4(heightPt)}pt" viewBox="0 0 ${r4(this.width)} ${r4(this.height)}" version="1.1">`];
    if (title) out.push(`<title>${esc(title)}</title>`);
    for (const it of this.items) {
      const op = it.color ? it.color.a * it.alpha : it.alpha;   // images have no colour
      if (it.kind === 'path') {
        if (op <= 0) continue;
        const d = it.d.map(c => (c[0] === 'Z' ? 'Z' : c[0] + c.slice(1).map(r4).join(' '))).join('');
        out.push(it.mode === 'fill'
          ? `<path d="${d}" fill="${it.color.hex}"${op < 1 ? ` fill-opacity="${r4(op)}"` : ''}/>`
          : `<path d="${d}" fill="none" stroke="${it.color.hex}" stroke-width="${r4(it.lw)}" stroke-linecap="${it.cap}" stroke-linejoin="${it.join}"${it.dash.length ? ` stroke-dasharray="${it.dash.map(r4).join(' ')}"` : ''}${op < 1 ? ` stroke-opacity="${r4(op)}"` : ''}/>`);
      } else if (it.kind === 'text') {
        if (op <= 0) continue;
        const rot = Math.abs(it.angle) > 1e-9 ? ` transform="rotate(${r4(it.angle * 180 / Math.PI)} ${r4(it.x)} ${r4(it.y)})"` : '';
        const paint = it.mode === 'fill' ? `fill="${it.color.hex}"${op < 1 ? ` fill-opacity="${r4(op)}"` : ''}` : `fill="none" stroke="${it.color.hex}" stroke-width="${r4(it.lw)}" stroke-linejoin="${it.join}"${op < 1 ? ` stroke-opacity="${r4(op)}"` : ''}`;
        out.push(`<text x="${r4(it.x)}" y="${r4(it.y)}" font-family="${esc(it.family)}" font-size="${r4(it.size)}"${it.weight !== 'normal' ? ` font-weight="${it.weight}"` : ''}${it.style !== 'normal' ? ` font-style="${it.style}"` : ''} ${paint}${rot} xml:space="preserve">${esc(it.text)}</text>`);
      } else if (it.kind === 'image') {
        const url = it.svg || (it.source.toDataURL ? it.source.toDataURL('image/png') : '');
        const [a, b, c, d, e, f] = it.m;
        out.push(`<image width="1" height="1" preserveAspectRatio="none" transform="matrix(${[a, b, c, d, e, f].map(r4).join(' ')})"${it.alpha < 1 ? ` opacity="${r4(it.alpha)}"` : ''} xlink:href="${url}" href="${url}"/>`);
      }
    }
    out.push('</svg>');
    return out.join('\n');
  }

  /** SVG pictures (graphs sent to the Figure Maker) become real paths and text, so the PDF keeps them vector. */
  _expandVectorImages() {
    const out = [];
    for (const it of this.items) {
      if (it.kind !== 'image' || !it.svg) { out.push(it); continue; }
      const text = svgTextOf(it.svg), box = text ? svgBox(text) : null;
      const sub = box && box[2] > 0 && box[3] > 0 ? new VectorContext(box[2], box[3], this._m) : null;
      let ok; try { ok = sub ? replaySvg(sub, text) : false; } catch { ok = false; }
      if (!ok) { out.push(it); continue; }
      const M = mul(it.m, [1 / box[2], 0, 0, 1 / box[3], 0, 0]), s = Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])), rot = Math.atan2(M[1], M[0]);
      for (const q of sub.items) {
        if (q.kind === 'path') out.push({ ...q, d: q.d.map(c => (c[0] === 'Z' ? ['Z'] : [c[0], ...c.slice(1).reduce((acc, v, i, arr) => { if (i % 2 === 0) acc.push(...apply(M, v, arr[i + 1])); return acc; }, [])])), lw: q.lw * s, dash: q.dash.map(v => v * s), alpha: q.alpha * it.alpha });
        else if (q.kind === 'text') { const [x, y] = apply(M, q.x, q.y); out.push({ ...q, x, y, angle: q.angle + rot, size: q.size * s, width: q.width * s, lw: q.lw * s, alpha: q.alpha * it.alpha }); }
        else out.push({ ...q, m: mul(M, q.m), alpha: q.alpha * it.alpha });
      }
    }
    this.items = out;
  }

  // ── PDF ──
  /** PDF file bytes (Uint8Array). widthPt/heightPt set the page size. */
  async toPDF({ widthPt = this.width * 0.75, heightPt = this.height * 0.75, title = '' } = {}) {
    const k = widthPt / this.width, ky = heightPt / this.height;
    this._expandVectorImages();
    const fonts = new Map(), alphas = new Map(), images = [];
    const fontRes = name => { if (!fonts.has(name)) fonts.set(name, `F${fonts.size + 1}`); return fonts.get(name); };
    const gs = (fa, sa) => { const key = `${r4(fa)}/${r4(sa)}`; if (!alphas.has(key)) alphas.set(key, { name: `GS${alphas.size + 1}`, fa, sa }); return alphas.get(key).name; };
    const n = v => (Math.abs(v) < 1e-9 ? '0' : r4(v).toString());
    const rgb = hex => [1, 3, 5].map(i => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
    const ops = [`${n(k)} 0 0 ${n(-ky)} 0 ${n(heightPt)} cm`];
    for (const it of this.items) {
      const op = it.color ? it.color.a * it.alpha : it.alpha;
      if (op <= 0) continue;
      if (it.kind === 'path') {
        ops.push('q');
        if (op < 1) ops.push(`/${gs(op, op)} gs`);
        const d = it.d.map(c => (c[0] === 'M' ? `${n(c[1])} ${n(c[2])} m` : c[0] === 'L' ? `${n(c[1])} ${n(c[2])} l` : c[0] === 'C' ? `${c.slice(1).map(n).join(' ')} c` : 'h')).join('\n');
        if (it.mode === 'fill') ops.push(`${rgb(it.color.hex)} rg`, d, 'f');
        else ops.push(`${rgb(it.color.hex)} RG`, `${n(it.lw)} w`, `${{ butt: 0, round: 1, square: 2 }[it.cap] ?? 0} J`, `${{ miter: 0, round: 1, bevel: 2 }[it.join] ?? 0} j`, `[${it.dash.map(n).join(' ')}] 0 d`, d, 'S');
        ops.push('Q');
      } else if (it.kind === 'text') {
        const c = Math.cos(it.angle), s = Math.sin(it.angle);
        ops.push('q', `${n(c)} ${n(s)} ${n(-s)} ${n(c)} ${n(it.x)} ${n(it.y)} cm`, '1 0 0 -1 0 0 cm');
        if (op < 1) ops.push(`/${gs(op, op)} gs`);
        ops.push(it.mode === 'fill' ? `${rgb(it.color.hex)} rg 0 Tr` : `${rgb(it.color.hex)} RG ${n(it.lw)} w 1 j 1 Tr`);
        const main = pdfFontName(it.family.split(',')[0].replace(/["']/g, '').trim() || figureFont().name, it.weight === 'bold' || Number(it.weight) >= 600, it.style !== 'normal');
        ops.push('BT', '0 0 Td');
        for (const run of pdfRuns(it.text)) {
          const fname = run.symbol ? 'Symbol' : main, size = run.sub || run.sup ? it.size * 0.7 : it.size;
          ops.push(`/${fontRes(fname)} ${n(size)} Tf`, `${n(run.sub ? -0.18 * it.size : run.sup ? 0.36 * it.size : 0)} Ts`, `(${run.bytes}) Tj`);
        }
        ops.push('ET', 'Q');
      } else if (it.kind === 'image') {
        const name = `Im${images.length + 1}`;
        images.push({ name, source: it.source });
        const [a, b, c, d, e, f] = it.m;
        // Image space is bottom-up in PDF: flip inside the unit square
        ops.push('q', it.alpha < 1 ? `/${gs(it.alpha, it.alpha)} gs` : '', `${[a, b, c, d, e, f].map(n).join(' ')} cm`, '1 0 0 -1 0 1 cm', `/${name} Do`, 'Q');
      }
    }
    const content = await deflate(new TextEncoder().encode(ops.filter(Boolean).join('\n')));
    // ── objects ──
    const objs = [];
    const add = body => { objs.push(body); return objs.length; };
    const catalogId = add(null), pagesId = add(null), pageId = add(null);
    const contentId = add({ dict: `<< /Length ${content.length} /Filter /FlateDecode >>`, stream: content });
    const fontIds = [...fonts].map(([base, res]) => [res, add(base === 'Symbol' ? `<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>` : `<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`)]);
    const gsIds = [...alphas.values()].map(g => [g.name, add(`<< /Type /ExtGState /ca ${n(g.fa)} /CA ${n(g.sa)} >>`)]);
    const imgIds = [];
    for (const im of images) {
      const px = await imagePixels(im.source);
      const rgbData = await deflate(px.rgb), smask = px.alpha ? await deflate(px.alpha) : null;
      const sId = smask ? add({ dict: `<< /Type /XObject /Subtype /Image /Width ${px.w} /Height ${px.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${smask.length} >>`, stream: smask }) : null;
      imgIds.push([im.name, add({ dict: `<< /Type /XObject /Subtype /Image /Width ${px.w} /Height ${px.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode${sId ? ` /SMask ${sId} 0 R` : ''} /Length ${rgbData.length} >>`, stream: rgbData })]);
    }
    const res = `<< /Font << ${fontIds.map(([r, id]) => `/${r} ${id} 0 R`).join(' ')} >> /ExtGState << ${gsIds.map(([r, id]) => `/${r} ${id} 0 R`).join(' ')} >> /XObject << ${imgIds.map(([r, id]) => `/${r} ${id} 0 R`).join(' ')} >> >>`;
    const infoId = add(`<< /Producer (Padarthkhoj Tools) /Creator (Padarthkhoj Tools)${title ? ` /Title (${pdfString(title)})` : ''} >>`);
    objs[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`;
    objs[pageId - 1] = `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${n(widthPt)} ${n(heightPt)}] /Contents ${contentId} 0 R /Resources ${res} >>`;
    // ── serialise ──
    const enc = new TextEncoder(), parts = [enc.encode('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')], offsets = [];
    let len = parts[0].length;
    objs.forEach((o, i) => {
      offsets.push(len);
      const chunks = typeof o === 'string' ? [enc.encode(`${i + 1} 0 obj\n${o}\nendobj\n`)] : [enc.encode(`${i + 1} 0 obj\n${o.dict}\nstream\n`), o.stream, enc.encode('\nendstream\nendobj\n')];
      chunks.forEach(c => { parts.push(c); len += c.length; });
    });
    const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${len}\n%%EOF\n`;
    parts.push(enc.encode(xref));
    const out = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
    let o = 0; parts.forEach(p => { out.set(p, o); o += p.length; });
    return out;
  }
}

// ── PDF text helpers ──────────────────────────────────────────────────────────
// The Adobe Symbol font (standard in every PDF reader): Greek, operators, relations, arrows and math signs.
const SYMBOL = (() => {
  const m = {};
  const up = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ', lo = 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ';
  [...up].forEach((c, k) => { m[c] = 0x41 + k; }); [...lo].forEach((c, k) => { m[c] = 0x61 + k; });
  Object.assign(m, { 'ϵ': 0x65, 'ε': 0x65, 'φ': 0x66, 'ϕ': 0x6a, 'ϱ': 0x72, 'ϰ': 0x6b, '∀': 0x22, '∃': 0x24, '∋': 0x27, '∗': 0x2a, '−': 0x2d, '≅': 0x40, '∴': 0x5c, '⊥': 0x5e, '∼': 0x7e, 'ϒ': 0xa1, '′': 0xa2, '≤': 0xa3, '⁄': 0xa4, '∞': 0xa5, '♣': 0xa7, '♢': 0xa8, '♡': 0xa9, '♠': 0xaa, '↔': 0xab, '←': 0xac, '↑': 0xad, '→': 0xae, '↓': 0xaf, '″': 0xb2, '≥': 0xb3, '×': 0xb4, '∝': 0xb5, '∂': 0xb6, '÷': 0xb8, '≠': 0xb9, '≡': 0xba, '≈': 0xbb, '↵': 0xbf, 'ℵ': 0xc0, 'ℑ': 0xc1, 'ℜ': 0xc2, '℘': 0xc3, '⊗': 0xc4, '⊕': 0xc5, '∅': 0xc6, '∩': 0xc7, '∪': 0xc8, '⊃': 0xc9, '⊇': 0xca, '⊄': 0xcb, '⊂': 0xcc, '⊆': 0xcd, '∈': 0xce, '∉': 0xcf, '∠': 0xd0, '∇': 0xd1, '∏': 0xd5, '√': 0xd6, '·': 0xd7, '⋅': 0xd7, '∧': 0xd9, '∨': 0xda, '⇔': 0xdb, '⇐': 0xdc, '⇑': 0xdd, '⇒': 0xde, '⇓': 0xdf, '◊': 0xe0, '⟨': 0xe1, '〈': 0xe1, '∑': 0xe5, '⟩': 0xf1, '〉': 0xf1, '∫': 0xf2, '⇌': 0xab, '±': 0xb1 });
  return m;
})();
// Characters neither font has: the nearest that one has (PDF only; the screen, PNG and SVG keep the real character)
const PDF_NEAR = { '↺': '↑', '↻': '↓', '⇝': '→', '‵': '′', 'Ł': 'L', 'ł': 'l', '⨆': '∪', '≪': '«', '≫': '»', '∘': '°', '↦': '→', '⟶': '→', '⟵': '←', '⟷': '↔', '⟹': '⇒', '⟸': '⇐', '⟺': '⇔', '≃': '≅', '≲': '≤', '≳': '≥', '⩽': '≤', '⩾': '≥', '∮': '∫', '∬': '∫∫', '∭': '∫∫∫', 'ℓ': 'l', '⋯': '…', '⋮': '…', '⋱': '…', '∖': '\\', '∥': '||', '‖': '||', '∣': '|', 'ı': 'i', 'ȷ': 'j', '⇄': '↔', '⇆': '↔', '⇋': '↔', '⇀': '→', '⇁': '→', '↼': '←', '↽': '←', '↗': '↑', '↘': '↓', '↙': '↓', '↖': '↑', '⇉': '→', '⇇': '←', '↪': '→', '↩': '←', '↕': '↕', '℃': '°C', 'ℝ': 'R', 'ℕ': 'N', 'ℤ': 'Z', 'ℚ': 'Q', 'ℂ': 'C', '≐': '=', '≍': '≈', '≔': ':=', '≜': '=', '≊': '≈', '⋆': '*', '•': '•', '⊖': '⊕', '⊘': '⊗', '⊙': '⊕', '∓': '±', 'ℏ': 'h', '△': 'Δ', '□': '◊', '■': '◊', '✓': '√', '⊤': '⊥', '∵': '∴', '♯': '#', '∄': '∃', '¬': '¬', '⊎': '∪', '⊔': '∪', '⊓': '∩', '⨿': '∏', '∐': '∏', '⋃': '∪', '⋂': '∩', '⨁': '⊕', '⨂': '⊗', '⋁': '∨', '⋀': '∧', '⊢': '|', '⊣': '|', '⊨': '|=', '≺': '<', '≻': '>', '⪯': '≤', '⪰': '≥', '⊑': '⊆', '⊒': '⊇', '≇': '≠', '≁': '≠', '≰': '≠', '≱': '≠', '≮': '≠', '≯': '≠', '∤': '|', '⌈': '[', '⌉': ']', '⌊': '[', '⌋': ']', 'ϝ': 'F', '℧': 'Ω', 'Ⅎ': 'F', '∁': 'C', '∡': '∠', '★': '*', '◯': 'O', '⋄': '◊', '◁': '<', '▷': '>', '≀': '~', '⌣': '~', '⌢': '~', '⋈': '|><|', '╱': '/', '╲': '\\', '♭': 'b', '♮': '#', '♀': 'o', '♂': 'o', 'ℶ': 'b' };
/** True when a character prints in PDF exports (the standard fonts or Symbol, or a near character). */
export const pdfPrintable = ch => SYMBOL[ch] !== undefined || PDF_NEAR[ch] !== undefined || (() => { const c = ch.codePointAt(0); return c < 128 || (c >= 0xa0 && c <= 0xff); })() || WINANSI_EXTRA[ch] !== undefined || SUB.includes(ch) || SUP.includes(ch);
const WINANSI_EXTRA = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const SUB = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎', SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾', PLAIN = '0123456789+-=()';
const escByte = b => (b === 0x28 || b === 0x29 || b === 0x5c ? `\\${String.fromCharCode(b)}` : b < 32 || b > 126 ? `\\${b.toString(8).padStart(3, '0')}` : String.fromCharCode(b));
const pdfString = s => [...String(s)].map(ch => { const c = ch.codePointAt(0); return escByte(c < 256 ? c : 0x3f); }).join('');

/** Split text into runs for the main font, the Symbol font, and subscript/superscript digits. */
export function pdfRuns(text) {
  const runs = [];
  for (const ch of [...String(text)].flatMap(c => (SYMBOL[c] === undefined && WINANSI_EXTRA[c] === undefined && PDF_NEAR[c] !== undefined ? [...PDF_NEAR[c]] : [c]))) {
    let kind = 'main', b;
    const sub = SUB.indexOf(ch), sup = SUP.indexOf(ch);
    if (sub >= 0) { kind = 'sub'; b = PLAIN.charCodeAt(sub); }
    else if (sup >= 0) { kind = 'sup'; b = PLAIN.charCodeAt(sup); }
    else if (SYMBOL[ch] !== undefined) { kind = 'symbol'; b = SYMBOL[ch]; }
    else { const c = ch.codePointAt(0); b = c < 128 || (c >= 0xa0 && c <= 0xff) ? c : WINANSI_EXTRA[ch] ?? 0x3f; }
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) last.bytes += escByte(b);
    else runs.push({ kind, symbol: kind === 'symbol', sub: kind === 'sub', sup: kind === 'sup', bytes: escByte(b) });
  }
  return runs;
}

async function deflate(bytes) {
  if (typeof CompressionStream === 'undefined') {
    const zlib = await import(/* @vite-ignore */ 'node:zlib');
    return new Uint8Array(zlib.deflateSync(bytes));
  }
  const cs = new CompressionStream('deflate');
  const buf = await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer();
  return new Uint8Array(buf);
}

async function imagePixels(source) {
  const c = document.createElement('canvas'); c.width = source.width; c.height = source.height;
  const ctx = c.getContext('2d'); ctx.drawImage(source, 0, 0);
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const rgb = new Uint8Array(c.width * c.height * 3), alpha = new Uint8Array(c.width * c.height);
  let anyAlpha = false;
  for (let i = 0, j = 0, k = 0; i < data.length; i += 4) { rgb[j++] = data[i]; rgb[j++] = data[i + 1]; rgb[j++] = data[i + 2]; alpha[k++] = data[i + 3]; if (data[i + 3] < 255) anyAlpha = true; }
  return { w: c.width, h: c.height, rgb, alpha: anyAlpha ? alpha : null };
}
