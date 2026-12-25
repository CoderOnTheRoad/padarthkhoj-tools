// Schematic canvas for the Data Plotter (T24 of the SAC plotter brief): a free drawing page without axes for
// orbital pictures and energy-box diagrams. Shapes live in fig.canvas.shapes with positions in cm from the top-left
// corner of the page; drawn with the same canvas / vector context as the plots, so layouts and every export work.

import { DASHES, drawRich } from './plotCore.js';

const PT_PER_CM = 72 / 2.54;
export const SCHEMATIC_KINDS = Object.freeze({ ellipse: 'Ellipse', circle: 'Circle', rect: 'Rectangle', line: 'Line', arrow: 'Arrow', text: 'Text', ebox: 'Energy boxes' });

/** A blank schematic page (merged into a new figure). */
export function newSchematic(w = 17.8, h = 9) {
  return { page: 'custom', widthCm: w, heightCm: h, font: 'DejaVu Sans', fontSize: 9, lineWidth: 1, canvas: { shapes: [] }, legend: { show: false, pos: 'tr', frame: false } };
}

/** A new shape of a kind, placed near (x, y) cm. */
export function newShape(kind, x = 2, y = 2) {
  const base = { kind, stroke: '#0b0b0b', fill: 'none', alpha: 1, width: 1, dash: 'solid', rot: 0 };
  switch (kind) {
    case 'ellipse': return { ...base, x, y, w: 2.4, h: 1.2, fill: '#86b6ef', alpha: 0.5 };
    case 'circle': return { ...base, x, y, w: 1, fill: '#eda100', alpha: 0.9 };
    case 'rect': return { ...base, x, y, w: 2.5, h: 1.5 };
    case 'line': return { ...base, x1: x, y1: y, x2: x + 2.5, y2: y };
    case 'arrow': return { ...base, x1: x, y1: y, x2: x + 2.5, y2: y, curve: 0, head: 'end' };
    case 'text': return { kind, x, y, text: 'Text', size: 9, color: '#0b0b0b', align: 'left', rot: 0, bold: false };
    case 'ebox': return { kind, x, y, rows: parseBoxRows('d_{x²−y²} |  |\nd_{z²} | ↑ |\nd_{xz} | ↑ |\nd_{yz} | ↑↓ | #fff1b8\nd_{xy} | ↑↓ |'), bw: 1.1, bh: 0.55, gap: 0.12, size: 8, stroke: '#0b0b0b', width: 0.8, title: '' };
    default: throw new Error(`Unknown shape “${kind}”.`);
  }
}

/**
 * Rows of an energy-box diagram as text, one row per line, top row first: "label | spins | fill", where spins is
 * ↑, ↓, ↑↓ (or u, d, ud) and fill an optional colour, e.g. "d_{z²} | ↑↓ | #fff1b8".
 */
export function parseBoxRows(text) {
  return String(text ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const [label = '', spins = '', fill = ''] = l.split('|').map(s => s.trim());
    const sp = spins.toLowerCase();
    return { label, up: /↑|u/.test(sp), down: /↓|d/.test(sp), fill: /^#[0-9a-f]{3,8}$/i.test(fill) ? fill : '' };
  });
}
/** The text form of energy-box rows (inverse of parseBoxRows). */
export const boxRowsText = rows => (rows || []).map(r => `${r.label} | ${r.up ? '↑' : ''}${r.down ? '↓' : ''} |${r.fill ? ` ${r.fill}` : ''}`).join('\n');

const toRad = d => (Number(d) || 0) * Math.PI / 180;
const rotPts = (pts, cx, cy, a) => pts.map(([x, y]) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)]);
const box = pts => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
const paint = (ctx, h, lw, fill = true) => {
  if (fill && h.fill && h.fill !== 'none') { ctx.globalAlpha = h.alpha ?? 1; ctx.fillStyle = h.fill; ctx.fill(); ctx.globalAlpha = 1; }
  if (h.stroke && h.stroke !== 'none' && (Number(h.width ?? 1) > 0)) { ctx.strokeStyle = h.stroke; ctx.lineWidth = Number(h.width ?? 1) * lw; ctx.setLineDash((DASHES[h.dash] || []).map(v => v * ctx.lineWidth)); ctx.stroke(); ctx.setLineDash([]); }
};
/** Arrow head at (x, y) pointing along angle a. */
const head = (ctx, x, y, a, L) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - L * Math.cos(a - 0.38), y - L * Math.sin(a - 0.38)); ctx.lineTo(x - L * Math.cos(a + 0.38), y - L * Math.sin(a + 0.38)); ctx.closePath(); ctx.fill(); };

/** Size in cm of an energy-box diagram (labels to the left of the boxes). */
export function eboxSize(h) {
  const n = (h.rows || []).length, bw = Number(h.bw) || 1, bh = Number(h.bh) || 0.5, gap = Number.isFinite(Number(h.gap)) ? Number(h.gap) : 0.1, lab = (Number(h.size) || 8) / PT_PER_CM * 3.2;
  return { w: lab + bw, h: n * bh + Math.max(0, n - 1) * gap + (h.title ? (Number(h.size) || 8) / PT_PER_CM * 1.6 : 0), lab };
}

/**
 * Draw a schematic page. Returns a layout like drawFigure's: { regions (one per shape, with resize handles), texts,
 * points, plot, schematic: true }. The page scales to the area given (so it fits a layout cell).
 */
export function drawSchematic(ctx, fig, W, H, opts = {}) {
  const fw = (fig.widthCm || 17.8) * PT_PER_CM, fh = (fig.heightCm || 9) * PT_PER_CM, k = Math.min(W / fw, H / fh), u = PT_PER_CM * k;
  const fam = fig.fontStack || fig.font || 'Arial', lw = (fig.lineWidth || 1) * k, ox = (W - fw * k) / 2, oy = (H - fh * k) / 2;
  const P = (x, y) => [ox + x * u, oy + y * u];
  if (opts.measureOnly) return { margins: { l: 0, r: 0, t: 0, b: 0 }, plot: { x: 0, y: 0, w: W, h: H }, xr: [0, 1], yr: [0, 1], cats: true, zRange: null, legendItems: [] };
  if (!fig.transparent) { ctx.fillStyle = fig.background || '#ffffff'; ctx.fillRect(0, 0, W, H); }
  const regions = [];
  (fig.canvas?.shapes || []).forEach((h, i) => {
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    let reg = null;
    if (h.kind === 'ellipse' || h.kind === 'circle') {
      const [cx, cy] = P(h.x, h.y), rx = (Number(h.w) || 1) * u / 2, ry = (h.kind === 'circle' ? Number(h.w) || 1 : Number(h.h) || 1) * u / 2, a = toRad(h.rot);
      ctx.beginPath(); for (let q = 0; q <= 72; q++) { const t = q / 72 * 2 * Math.PI, px = rx * Math.cos(t), py = ry * Math.sin(t), X = cx + px * Math.cos(a) - py * Math.sin(a), Y = cy + px * Math.sin(a) + py * Math.cos(a); if (q) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); } ctx.closePath();
      paint(ctx, h, lw);
      const c = rotPts([[cx + rx, cy + ry]], cx, cy, a)[0];
      reg = { ...box(rotPts([[cx - rx, cy - ry], [cx + rx, cy - ry], [cx + rx, cy + ry], [cx - rx, cy + ry]], cx, cy, a)), handles: [{ set: 'size', x: c[0], y: c[1] }], c: [cx, cy], top: ry };
    } else if (h.kind === 'rect') {
      const [x0, y0] = P(h.x, h.y), w = (Number(h.w) || 1) * u, hh = (Number(h.h) || 1) * u, a = toRad(h.rot), cx = x0 + w / 2, cy = y0 + hh / 2;
      const pts = rotPts([[x0, y0], [x0 + w, y0], [x0 + w, y0 + hh], [x0, y0 + hh]], cx, cy, a);
      ctx.beginPath(); pts.forEach((p, q) => (q ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); paint(ctx, h, lw);
      reg = { ...box(pts), handles: [{ set: 'size', x: pts[2][0], y: pts[2][1] }], c: [cx, cy], top: hh / 2 };
    } else if (h.kind === 'line' || h.kind === 'arrow') {
      const [x1, y1] = P(h.x1, h.y1), [x2, y2] = P(h.x2, h.y2), rad = Number(h.curve) || 0, cx = (x1 + x2) / 2 + rad * (y2 - y1), cy = (y1 + y2) / 2 - rad * (x2 - x1);
      ctx.beginPath(); ctx.moveTo(x1, y1);
      if (rad) ctx.quadraticCurveTo(cx, cy, x2, y2); else ctx.lineTo(x2, y2);
      paint(ctx, { ...h, fill: 'none' }, lw, false);
      if (h.kind === 'arrow') {
        const L = Math.max(4 * k, Number(h.width ?? 1) * lw * 5); ctx.fillStyle = h.stroke || '#000';
        head(ctx, x2, y2, rad ? Math.atan2(y2 - cy, x2 - cx) : Math.atan2(y2 - y1, x2 - x1), L);
        if (h.head === 'both') head(ctx, x1, y1, rad ? Math.atan2(y1 - cy, x1 - cx) : Math.atan2(y1 - y2, x1 - x2), L);
      }
      reg = { ...box([[x1, y1], [x2, y2], [cx, cy]]), seg: [x1, y1, x2, y2], handles: [{ set: 'p1', x: x1, y: y1 }, { set: 'p2', x: x2, y: y2 }] };
    } else if (h.kind === 'text') {
      const [x, y] = P(h.x, h.y), size = (Number(h.size) || fig.fontSize || 9) * k;
      const r = drawRich(ctx, String(h.text ?? ''), x, y, { size, family: fam, color: h.color || '#000', align: h.align || 'left', rotate: toRad(h.rot), weight: h.bold ? 'bold' : 'normal', italic: Boolean(h.italic) });
      const tw = Number.isFinite(r) && r > 0 ? r : String(h.text ?? '').length * size * 0.55, x0 = h.align === 'center' ? x - tw / 2 : h.align === 'right' ? x - tw : x;
      reg = { ...box(rotPts([[x0, y - size * 0.6], [x0 + tw, y - size * 0.6], [x0 + tw, y + size * 0.6], [x0, y + size * 0.6]], x, y, toRad(h.rot))), handles: [], c: [x, y], top: size * 0.6, size };
    } else if (h.kind === 'ebox') {
      const s = eboxSize(h), size = (Number(h.size) || 8) * k, [x0, y0] = P(h.x, h.y), bw = (Number(h.bw) || 1) * u, bh = (Number(h.bh) || 0.5) * u, gap = (Number.isFinite(Number(h.gap)) ? Number(h.gap) : 0.1) * u, lab = s.lab * u, top = h.title ? size * 1.6 : 0;
      if (h.title) drawRich(ctx, h.title, x0 + lab + bw / 2, y0 + size * 0.9, { size, family: fam, color: '#000', align: 'center', weight: 'bold' });
      (h.rows || []).forEach((r, j) => {
        const bx = x0 + lab, by = y0 + top + j * (bh + gap);
        ctx.beginPath(); ctx.rect(bx, by, bw, bh); paint(ctx, { fill: r.fill || 'none', stroke: h.stroke || '#000', width: h.width ?? 0.8, alpha: 1 }, lw);
        drawRich(ctx, r.label, bx - size * 0.4, by + bh / 2, { size, family: fam, color: '#000', align: 'right' });
        // spin arrows as drawn lines (vector-clean): up on the left third, down on the right third
        const al = bh * 0.72, ah = Math.min(bh * 0.28, bw * 0.12); ctx.strokeStyle = '#000'; ctx.fillStyle = '#000'; ctx.lineWidth = Math.max(0.6 * k, lw * 0.9);
        const spin = (sx, upw) => { const ya = by + (bh - al) / 2, yb = ya + al; ctx.beginPath(); ctx.moveTo(sx, upw ? yb : ya); ctx.lineTo(sx, upw ? ya + ah * 0.6 : yb - ah * 0.6); ctx.stroke(); head(ctx, sx, upw ? ya : yb, upw ? -Math.PI / 2 : Math.PI / 2, ah); };
        if (r.up) spin(bx + bw * (r.down ? 0.35 : 0.5), true);
        if (r.down) spin(bx + bw * (r.up ? 0.65 : 0.5), false);
      });
      reg = { x: x0, y: y0, w: s.w * u, h: s.h * u, handles: [{ set: 'size', x: x0 + s.w * u, y: y0 + s.h * u }] };
    }
    ctx.restore();
    if (reg) {
      // a round handle above the shape turns it (rectangles, ellipses, texts)
      if (reg.c && ['ellipse', 'rect', 'text'].includes(h.kind)) { const a = toRad(h.rot), d = reg.top + 12; reg.handles.push({ set: 'rot', x: reg.c[0] + d * Math.sin(a), y: reg.c[1] - d * Math.cos(a), round: true }); }
      regions.push({ kind: 'sch', index: i, ...reg });
    }
  });
  // selection: every selected shape outlined; handles only when one is selected
  const sel = opts.selected;
  if (sel?.kind === 'sch') {
    const ids = schSelected(sel), one = ids.length === 1;
    ctx.save(); ctx.strokeStyle = '#2f81f7'; ctx.lineWidth = 1;
    ids.forEach(id => {
      const r = regions.find(g => g.index === id); if (!r) return;
      ctx.setLineDash([3, 2]); ctx.strokeRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4); ctx.setLineDash([]);
      if (!one) return;
      r.handles.forEach(q => {
        ctx.fillStyle = '#ffffff';
        if (q.round) { ctx.beginPath(); ctx.moveTo(r.c[0], r.c[1]); ctx.lineTo(q.x, q.y); ctx.globalAlpha = 0.5; ctx.stroke(); ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(q.x, q.y, 3.2, 0, 2 * Math.PI); ctx.fill(); ctx.stroke(); }
        else { ctx.fillRect(q.x - 2.6, q.y - 2.6, 5.2, 5.2); ctx.strokeRect(q.x - 2.6, q.y - 2.6, 5.2, 5.2); }
      });
    });
    ctx.restore();
  }
  // snap guides while dragging, and the selection box
  if (opts.guides?.length) { ctx.save(); ctx.strokeStyle = '#d6336c'; ctx.lineWidth = 0.6; ctx.setLineDash([2, 2]); opts.guides.forEach(g => { ctx.beginPath(); if ('x' in g) { ctx.moveTo(g.x, 0); ctx.lineTo(g.x, H); } else { ctx.moveTo(0, g.y); ctx.lineTo(W, g.y); } ctx.stroke(); }); ctx.restore(); }
  if (opts.box) { const b = opts.box; ctx.save(); ctx.strokeStyle = '#2f81f7'; ctx.lineWidth = 0.8; ctx.setLineDash([3, 2]); ctx.fillStyle = 'rgba(47,129,247,0.06)'; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.strokeRect(b.x, b.y, b.w, b.h); ctx.restore(); }
  return { regions, texts: [], points: [], plot: { x: 0, y: 0, w: W, h: H }, schematic: true, dropped: 0, legendItems: [], scale: { u, ox, oy } };
}

/** The shape under (x, y) on a drawn schematic: the top-most one, lines by distance. Returns its index or -1. */
export function schematicAt(layout, x, y, tol = 4) {
  const R = layout?.regions || [];
  for (let i = R.length - 1; i >= 0; i--) {
    const r = R[i];
    if (r.seg) { const [x1, y1, x2, y2] = r.seg, dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / ((dx * dx + dy * dy) || 1))); if (Math.hypot(x - x1 - t * dx, y - y1 - t * dy) <= tol) return r.index; continue; }
    if (x >= r.x - tol && x <= r.x + r.w + tol && y >= r.y - tol && y <= r.y + r.h + tol) return r.index;
  }
  return -1;
}

/** Move a shape by (dx, dy) cm, from a copy of its state before the drag. */
export function moveShape(h, orig, dx, dy) {
  if ('x1' in orig) Object.assign(h, { x1: orig.x1 + dx, y1: orig.y1 + dy, x2: orig.x2 + dx, y2: orig.y2 + dy });
  else Object.assign(h, { x: orig.x + dx, y: orig.y + dy });
  return h;
}
/** Resize with a handle ('size' = the far corner, 'p1' / 'p2' = line ends) dragged by (dx, dy) cm. */
export function resizeShape(h, orig, handle, dx, dy) {
  const r = v => +Math.max(0.05, v).toFixed(3);
  if (handle === 'p1') Object.assign(h, { x1: orig.x1 + dx, y1: orig.y1 + dy });
  else if (handle === 'p2') Object.assign(h, { x2: orig.x2 + dx, y2: orig.y2 + dy });
  else if (h.kind === 'circle') h.w = r(orig.w + Math.max(dx, dy) * 2);
  else if (h.kind === 'ellipse') Object.assign(h, { w: r(orig.w + dx * 2), h: r(orig.h + dy * 2) });
  else if (h.kind === 'rect') Object.assign(h, { w: r(orig.w + dx), h: r(orig.h + dy) });
  else if (h.kind === 'ebox') { const s = eboxSize(orig), f = Math.max(0.2, Math.min((s.w + dx) / s.w, (s.h + dy) / s.h)); Object.assign(h, { bw: r(orig.bw * f), bh: r(orig.bh * f), gap: +(orig.gap * f).toFixed(3) }); }
  return h;
}

/**
 * D5 starter (T24): an orbital picture of the metal site (dz² lobes and ring, dyz lobes) and open-shell vs
 * closed-shell energy-box diagrams. Everything is an ordinary shape to edit.
 */
export function d5Starter() {
  const S = [];
  const add = o => S.push(o);
  add({ ...newShape('text', 0.6, 0.8), text: '(a) Metal site orbitals', bold: true, size: 10 });
  // dz²: two lobes along z and a ring
  add({ ...newShape('ellipse', 3.6, 2.6), w: 1.2, h: 2.2, fill: '#86b6ef', alpha: 0.55 });
  add({ ...newShape('ellipse', 3.6, 6.2), w: 1.2, h: 2.2, fill: '#86b6ef', alpha: 0.55 });
  add({ ...newShape('ellipse', 3.6, 4.4), w: 3.2, h: 0.9, fill: '#86b6ef', alpha: 0.35 });
  // dyz: four lobes on the diagonals of the y–z plane
  [[45, 1.2, 1.2], [-45, -1.2, 1.2]].forEach(([a, dx, dy]) => { add({ ...newShape('ellipse', 3.6 + dx * 1.1, 4.4 - dy * 1.1), w: 0.8, h: 1.7, rot: a, fill: '#eda100', alpha: 0.45 }); add({ ...newShape('ellipse', 3.6 - dx * 1.1, 4.4 + dy * 1.1), w: 0.8, h: 1.7, rot: a, fill: '#eda100', alpha: 0.45 }); });
  add({ ...newShape('circle', 3.6, 4.4), w: 0.55, fill: '#6250d6', alpha: 1 });
  add({ ...newShape('text', 3.85, 1.15), text: 'z', size: 9, color: '#52514e' });
  add({ ...newShape('arrow', 3.6, 8.2), x2: 3.6, y2: 1.0, width: 0.6, stroke: '#52514e', dash: 'dash' });
  add({ ...newShape('text', 0.6, 8.6), text: 'd_{z²} (blue), d_{yz} (orange)', size: 8, color: '#52514e' });
  // energy boxes: open shell vs closed shell
  add({ ...newShape('text', 7.4, 0.8), text: '(b) d-orbital filling', bold: true, size: 10 });
  add({ ...newShape('ebox', 8.2, 1.4), title: 'Open shell (V, Cr, Mn)', rows: parseBoxRows('d_{x²−y²} |  |\nd_{z²} | ↑ | #dcebfb\nd_{xz} | ↑ |\nd_{yz} |  | #fff1b8\nd_{xy} | ↑ |') });
  add({ ...newShape('ebox', 12.8, 1.4), title: 'Closed shell (Ni, Cu)', rows: parseBoxRows('d_{x²−y²} | ↑ |\nd_{z²} | ↑↓ | #dcebfb\nd_{xz} | ↑↓ |\nd_{yz} | ↑↓ | #fff1b8\nd_{xy} | ↑↓ |') });
  add({ ...newShape('arrow', 10.6, 6.2), x2: 13.2, y2: 6.2, curve: -0.25, stroke: '#e34948', width: 1 });
  add({ ...newShape('text', 11.9, 7.4), text: 'filling d_{z²} / d_{yz} → lower activity', align: 'center', size: 8, color: '#e34948' });
  return S;
}

/** Indices of the selected shapes: sel = { kind: 'sch', index, multi? }. */
export function schSelected(sel) {
  if (sel?.kind !== 'sch') return [];
  const m = Array.isArray(sel.multi) && sel.multi.length ? sel.multi : [sel.index];
  return [...new Set(m)].filter(i => Number.isInteger(i) && i >= 0);
}

/**
 * Snap a moving box to the edges and centres of the other boxes and to the page centre (all in drawing units).
 * Returns the correction { dx, dy } to add and the guide lines [{ x } | { y }] to show.
 */
export function snapBox(b, others, tol, page = null) {
  const xs = [], ys = [];
  others.forEach(o => { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); });
  if (page) { xs.push(page.w / 2); ys.push(page.h / 2); }
  const best = (mine, lines) => { let r = null; mine.forEach(m => lines.forEach(l => { const d = l - m; if (Math.abs(d) <= tol && (!r || Math.abs(d) < Math.abs(r.d))) r = { d, at: l }; })); return r; };
  const bx = best([b.x, b.x + b.w / 2, b.x + b.w], xs), by = best([b.y, b.y + b.h / 2, b.y + b.h], ys);
  return { dx: bx ? bx.d : 0, dy: by ? by.d : 0, guides: [...(bx ? [{ x: bx.at }] : []), ...(by ? [{ y: by.at }] : [])] };
}

/**
 * Align or distribute shapes (in place). boxes: { index: { x, y, w, h } } in cm (from the drawn page).
 * mode: left | hcenter | right | top | vcenter | bottom | hdist | vdist (equal gaps; needs three shapes).
 */
export function alignShapes(shapes, ids, boxes, mode) {
  const B = ids.map(i => ({ i, ...boxes[i] })).filter(b => shapes[b.i] && Number.isFinite(b.x));
  if (B.length < 2 || (/dist$/.test(mode) && B.length < 3)) return 0;
  const L = Math.min(...B.map(b => b.x)), R = Math.max(...B.map(b => b.x + b.w)), T = Math.min(...B.map(b => b.y)), Bo = Math.max(...B.map(b => b.y + b.h));
  const shift = (b, dx, dy) => { const h = shapes[b.i]; moveShape(h, JSON.parse(JSON.stringify(h)), +dx.toFixed(4), +dy.toFixed(4)); };
  if (mode === 'hdist' || mode === 'vdist') {
    const hz = mode === 'hdist', S = [...B].sort((a, b) => (hz ? a.x + a.w / 2 - b.x - b.w / 2 : a.y + a.h / 2 - b.y - b.h / 2));
    const gap = ((hz ? R - L : Bo - T) - S.reduce((a, b) => a + (hz ? b.w : b.h), 0)) / (S.length - 1);
    let at = hz ? L : T;
    S.forEach(b => { if (hz) shift(b, at - b.x, 0); else shift(b, 0, at - b.y); at += (hz ? b.w : b.h) + gap; });
    return S.length;
  }
  B.forEach(b => {
    const dx = mode === 'left' ? L - b.x : mode === 'right' ? R - b.x - b.w : mode === 'hcenter' ? (L + R) / 2 - b.x - b.w / 2 : 0;
    const dy = mode === 'top' ? T - b.y : mode === 'bottom' ? Bo - b.y - b.h : mode === 'vcenter' ? (T + Bo) / 2 - b.y - b.h / 2 : 0;
    shift(b, dx, dy);
  });
  return B.length;
}

/** Copies of shapes for the clipboard and their pasted form, shifted by (dx, dy) cm. */
export const copyShapes = (shapes, ids) => ids.filter(i => shapes[i]).map(i => JSON.parse(JSON.stringify(shapes[i])));
export const pasteShapes = (clip, dx = 0.4, dy = 0.4) => (clip || []).map(h => { const c = JSON.parse(JSON.stringify(h)); return moveShape(c, h, dx, dy); });

/** Turn a shape to point its rotation handle at (px, py) around its centre (cx, cy); steps of 15° unless free. */
export function rotateShape(h, cx, cy, px, py, free = false) {
  let deg = Math.atan2(px - cx, -(py - cy)) * 180 / Math.PI;
  if (!free) deg = Math.round(deg / 15) * 15;
  h.rot = +(((deg + 540) % 360) - 180).toFixed(2);
  return h;
}
