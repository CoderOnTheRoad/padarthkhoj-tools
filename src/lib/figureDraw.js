// Figure Maker drawing: paints a document onto a 2D canvas context or the vector context (vectorCanvas.js), so
// the screen and every export come from the same code. Coordinates: cm on the page → px with scale k (px per cm)
// and the page origin at (ox, oy).

import { CM_PER_PT, DASH_STYLES, LETTER_DEFAULTS, isGroup, isPanel, isImage, isPath, localBox, pathPoints, curveBeziers, panelLetters, letterBox, walk } from './figureModel.js';
import { drawTex, texLayout } from './texText.js';
import { drawScience } from './figureShapes.js';
import { drawStruct } from './figureStructure.js';

const FONT_STACKS = { Arial: 'Arial, Helvetica, sans-serif', Helvetica: 'Helvetica, Arial, sans-serif', 'Times New Roman': '"Times New Roman", Times, serif', 'DejaVu Sans': '"DejaVu Sans", Arial, sans-serif', Calibri: 'Calibri, Arial, sans-serif', 'Courier New': '"Courier New", monospace' };
export const FIG_FONTS = Object.freeze(Object.keys(FONT_STACKS));
export const fontStack = f => FONT_STACKS[f] || FONT_STACKS.Arial;

/** A text measurer in cm for the model: (o) → { w, h }. Cached by content. */
export function textMeasurer(ctx, doc) {
  const cache = new Map();
  return o => {
    const fam = fontStack(o.font || doc?.font), key = `${o.text}|${o.size}|${fam}|${o.bold}|${o.italic}`;
    if (cache.has(key)) return cache.get(key);
    const L = texLayout(ctx, String(o.text ?? ''), { size: Number(o.size) || 9, family: fam, weight: o.bold ? 'bold' : 'normal', italic: Boolean(o.italic) });
    const m = { w: Math.max(L.w, (Number(o.size) || 9) * 0.3) * CM_PER_PT, h: L.h * CM_PER_PT };
    if (cache.size > 500) cache.clear();
    cache.set(key, m); return m;
  };
}

/** Arrow head of a style at the tip (x, y) pointing along angle a; L = length in px, lw = line width in px. */
function arrowHead(ctx, style, x, y, a, L, lw, color) {
  if (!style || style === 'none') return;
  ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.setLineDash([]); ctx.lineJoin = 'miter';
  const W = L * 0.42;
  ctx.beginPath();
  if (style === 'triangle') { ctx.moveTo(0, 0); ctx.lineTo(-L, -W); ctx.lineTo(-L, W); ctx.closePath(); ctx.fill(); }
  else if (style === 'stealth') { ctx.moveTo(0, 0); ctx.lineTo(-L, -W); ctx.lineTo(-L * 0.62, 0); ctx.lineTo(-L, W); ctx.closePath(); ctx.fill(); }
  else if (style === 'open') { ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.moveTo(-L * 0.9, -W); ctx.lineTo(0, 0); ctx.lineTo(-L * 0.9, W); ctx.stroke(); }
  else if (style === 'bar') { ctx.moveTo(0, -W); ctx.lineTo(0, W); ctx.stroke(); }
  else if (style === 'dot') { ctx.arc(-W * 0.6, 0, W * 0.6, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}
/** How far a line is pulled back from its tip so it does not poke through the head. */
const pullBack = (style, L) => (style === 'triangle' ? L * 0.85 : style === 'stealth' ? L * 0.6 : style === 'dot' ? L * 0.5 : 0);

function strokeFill(ctx, o, k) {
  const lw = (Number(o.width) || 0) * CM_PER_PT * k;
  if (o.fill && o.fill !== 'none') { ctx.fillStyle = o.fill; ctx.fill(); }
  if (o.stroke && o.stroke !== 'none' && lw > 0) { ctx.strokeStyle = o.stroke; ctx.lineWidth = lw; ctx.setLineDash((DASH_STYLES[o.dash] || []).map(v => v * Math.max(lw, 0.5))); ctx.stroke(); ctx.setLineDash([]); }
}

/** Points of a regular polygon or star inscribed in a w × h box centred at 0. */
export function polygonPoints(o, w, h) {
  const n = Math.max(3, Math.min(64, Math.round(Number(o.sides) || 6))), star = Math.max(0, Math.min(0.95, Number(o.star) || 0)), pts = [];
  const m = star ? n * 2 : n;
  for (let i = 0; i < m; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / m, r = star && i % 2 ? 1 - star : 1; pts.push([Math.cos(a) * r * w / 2, Math.sin(a) * r * h / 2]); }
  return pts;
}

/** Draw one object (recursively for groups). P maps cm → px. */
function drawObject(ctx, o, k, P, env) {
  const { measure, doc, skip, screen } = env;
  if (o.hidden || skip?.has(o.id)) return;
  if (isGroup(o)) { (o.children || []).forEach(c => drawObject(ctx, c, k, P, env)); return; }
  if (isPanel(o)) { drawPanel(ctx, o, k, P, doc, screen); return; }
  if (isImage(o)) { drawImage(ctx, o, k, P, env); return; }
  if (o.type === 'scalebar') { drawScaleBar(ctx, o, k, P, doc); return; }
  if (o.type === 'zoombox') { drawZoomBox(ctx, o, k, P, env); return; }
  if (o.type === 'sci') { drawScience(ctx, o, k, P, fontStack(env.doc?.font)); return; }
  if (o.type === 'struct') { drawStruct(ctx, o, k, P); return; }
  if (o.type === 'table') { drawTable(ctx, o, k, P, env); return; }
  ctx.save();
  ctx.globalAlpha *= Math.max(0, Math.min(1, Number(o.opacity ?? 1)));
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (isPath(o)) {
    const lw = (Number(o.width) || 0) * CM_PER_PT * k, col = o.stroke && o.stroke !== 'none' ? o.stroke : '#000';
    const L = Math.max(3, (Number(o.headSize) || 1) * (3.2 + (Number(o.width) || 1) * 3) * CM_PER_PT * k);
    const pts = (o.type === 'curve' ? pathPoints(o, 16) : pathPoints(o)).map(p => P(...p));
    if (pts.length >= 2) {
      const n = pts.length, aEnd = Math.atan2(pts[n - 1][1] - pts[n - 2][1], pts[n - 1][0] - pts[n - 2][0]), aStart = Math.atan2(pts[0][1] - pts[1][1], pts[0][0] - pts[1][0]);
      const open = !o.closed, endPull = open ? pullBack(o.arrowEnd, L) : 0, startPull = open ? pullBack(o.arrowStart, L) : 0;
      ctx.beginPath();
      if (o.type === 'curve' && o.points.length >= 3) {
        const B = curveBeziers(o).map(s => s.map(p => P(...p)));
        if (startPull) B[0][0] = [B[0][0][0] - Math.cos(aStart) * startPull, B[0][0][1] - Math.sin(aStart) * startPull];
        if (endPull) { const s = B[B.length - 1]; s[3] = [s[3][0] - Math.cos(aEnd) * endPull, s[3][1] - Math.sin(aEnd) * endPull]; }
        ctx.moveTo(...B[0][0]); B.forEach(s => ctx.bezierCurveTo(...s[1], ...s[2], ...s[3]));
        if (o.closed) ctx.closePath();
      } else {
        const Q = pts.map(p => [...p]);
        if (startPull) Q[0] = [Q[0][0] - Math.cos(aStart) * startPull, Q[0][1] - Math.sin(aStart) * startPull];
        if (endPull) Q[n - 1] = [Q[n - 1][0] - Math.cos(aEnd) * endPull, Q[n - 1][1] - Math.sin(aEnd) * endPull];
        ctx.moveTo(...Q[0]); Q.slice(1).forEach(p => ctx.lineTo(...p));
        if (o.closed && o.type === 'polyline') ctx.closePath();
      }
      strokeFill(ctx, o.closed ? o : { ...o, fill: 'none' }, k);
      if (open) { arrowHead(ctx, o.arrowEnd, ...pts[n - 1], aEnd, L, lw, col); arrowHead(ctx, o.arrowStart, ...pts[0], aStart, L, lw, col); }
    }
  } else if (o.type === 'text') {
    const b = localBox(o, measure), [x0, y0] = P(b.x, b.y), w = b.w * k, h = b.h * k, size = (Number(o.size) || 9) * CM_PER_PT * k;
    ctx.translate(x0 + w / 2, y0 + h / 2); if (o.rot) ctx.rotate(o.rot * Math.PI / 180);
    const ax = o.align === 'center' ? 0 : o.align === 'right' ? w / 2 : -w / 2;
    drawTex(ctx, String(o.text ?? ''), ax, 0, { size, family: fontStack(o.font || doc?.font), weight: o.bold ? 'bold' : 'normal', italic: Boolean(o.italic), color: o.color || '#000', align: o.align || 'left', mode: 'middle' });
  } else {
    const [x0, y0] = P(o.x, o.y), w = o.w * k, h = o.h * k;
    ctx.translate(x0 + w / 2, y0 + h / 2); if (o.rot) ctx.rotate(o.rot * Math.PI / 180); ctx.scale(o.flipX ? -1 : 1, o.flipY ? -1 : 1);
    ctx.beginPath();
    if (o.type === 'ellipse') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    else if (o.type === 'polygon') { const pts = polygonPoints(o, w, h); ctx.moveTo(...pts[0]); pts.slice(1).forEach(p => ctx.lineTo(...p)); ctx.closePath(); }
    else { const r = Math.min(Math.max(0, Number(o.radius) || 0) * k, w / 2, h / 2); if (r > 0) roundRectPath(ctx, -w / 2, -h / 2, w, h, r); else ctx.rect(-w / 2, -h / 2, w, h); }
    ctx.lineJoin = o.type === 'rect' ? 'miter' : 'round';
    strokeFill(ctx, o, k);
  }
  ctx.restore();
}
// ── tables ──
/** Cells of a table: rows split on new lines, cells on tabs, else commas (quotes allowed), else |. */
export function tableCells(text) {
  const lines = String(text ?? '').split(/\r?\n/).filter(l => l.trim() !== '');
  const sep = lines.some(l => l.includes('\t')) ? '\t' : lines.some(l => l.includes(',')) ? ',' : '|';
  const split = l => { if (sep !== ',') return l.split(sep).map(c => c.trim()); const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return out; };
  const rows = lines.map(split), n = Math.max(0, ...rows.map(r => r.length));
  return rows.map(r => [...r, ...Array(n - r.length).fill('')]);
}
/** Column widths (cm) of a table that fits its width: in proportion to the widest cell of each column. */
export function tableLayout(o, measure) {
  const rows = tableCells(o.cells), n = rows[0]?.length || 0, pad = 0.25;
  const need = Array.from({ length: n }, (_, j) => Math.max(0.3, ...rows.map((r, i) => (measure ? measure({ text: r[j], size: o.size, font: o.font, bold: o.header && i === 0 }).w : String(r[j]).length * (o.size || 8) * 0.0194 * 0.55))) + pad);
  const tot = need.reduce((a, b) => a + b, 0) || 1;
  return { rows, cols: need.map(v => v / tot * o.w), rowH: rows.length ? o.h / rows.length : o.h };
}
function drawTable(ctx, o, k, P, env) {
  const { rows, cols, rowH } = tableLayout(o, env.measure); if (!rows.length) return;
  const [x0, y0] = P(o.x, o.y), W = o.w * k, H = o.h * k, lw = Math.max(0.2, (Number(o.width) || 0.75) * CM_PER_PT * k), size = (Number(o.size) || 8) * CM_PER_PT * k;
  ctx.save(); ctx.globalAlpha *= Math.max(0, Math.min(1, Number(o.opacity ?? 1)));
  ctx.translate(x0 + W / 2, y0 + H / 2); if (o.rot) ctx.rotate(o.rot * Math.PI / 180); ctx.translate(-W / 2, -H / 2);
  if (o.fill && o.fill !== 'none') { ctx.fillStyle = o.fill; ctx.fillRect(0, 0, W, H); }
  const line = (ax, ay, bx, by, w = lw) => { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.strokeStyle = o.stroke && o.stroke !== 'none' ? o.stroke : '#111111'; ctx.lineWidth = w; ctx.stroke(); };
  const rh = rowH * k, xs = cols.reduce((a, c) => [...a, a[a.length - 1] + c * k], [0]);
  if (o.stroke !== 'none' && o.rules !== 'none') {
    if (o.rules === 'grid') { for (let i = 0; i <= rows.length; i++) line(0, i * rh, W, i * rh); xs.forEach(x => line(x, 0, x, H)); }
    else { line(0, 0, W, 0, lw * 1.5); if (o.header && rows.length > 1) line(0, rh, W, rh, lw * 0.75); line(0, H, W, H, lw * 1.5); }
  }
  rows.forEach((r, i) => r.forEach((t, j) => {
    const al = j === 0 && o.firstLeft ? 'left' : o.cellAlign || 'center', p = 0.12 * k;
    const x = al === 'left' ? xs[j] + p : al === 'right' ? xs[j + 1] - p : (xs[j] + xs[j + 1]) / 2;
    drawTex(ctx, String(t).replace(/(^|[^\\])\*/g, '$1\\*').replace(/(^|[^\\])\*/g, '$1\\*'), x, (i + 0.5) * rh, { size, family: fontStack(o.font || env.doc?.font), weight: o.header && i === 0 ? 'bold' : 'normal', italic: false, color: o.color || '#111111', align: al, mode: 'middle' });
  }));
  ctx.restore();
}
// ── pictures ──
const PREP = new WeakMap();   // decoded picture → Map(key → prepared canvas)
/** The visible part of a picture with its adjustments and mask baked in (so exports carry them too). */
function prepared(src, o, a) {
  const nw = src.naturalWidth || src.width, nh = src.naturalHeight || src.height, c = o.crop || { x: 0, y: 0, w: 1, h: 1 };
  const sx = c.x * nw, sy = c.y * nh, sw = Math.max(1, c.w * nw), sh = Math.max(1, c.h * nh);
  const adjust = (o.brightness ?? 100) !== 100 || (o.contrast ?? 100) !== 100 || o.gray, mask = o.mask && o.mask !== 'none';
  if ((!adjust && !mask) || typeof document === 'undefined') return { src, sx, sy, sw, sh };
  const key = [c.x, c.y, c.w, c.h, o.brightness, o.contrast, o.gray, o.mask, o.radius, o.w, o.h].join('|');
  let m = PREP.get(src); if (!m) { m = new Map(); PREP.set(src, m); }
  if (m.has(key)) { const cv = m.get(key); return { src: cv, sx: 0, sy: 0, sw: cv.width, sh: cv.height }; }
  const s = Math.min(1, 4000 / Math.max(sw, sh)), cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(sw * s)); cv.height = Math.max(1, Math.round(sh * s));
  const g = cv.getContext('2d');
  if (mask) {
    g.beginPath();
    if (o.mask === 'circle') g.ellipse(cv.width / 2, cv.height / 2, cv.width / 2, cv.height / 2, 0, 0, Math.PI * 2);
    else { const r = Math.min(cv.width / 2, cv.height / 2, (Number(o.radius) || 0) / (o.w || 1) * cv.width); roundRectPath(g, 0, 0, cv.width, cv.height, r); }
    g.clip();
  }
  g.drawImage(src, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  if (adjust) {
    const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data, b = (o.brightness ?? 100) / 100, k = (o.contrast ?? 100) / 100;
    for (let i = 0; i < p.length; i += 4) {
      let r = p[i] * b, gg = p[i + 1] * b, bl = p[i + 2] * b;
      r = (r - 127.5) * k + 127.5; gg = (gg - 127.5) * k + 127.5; bl = (bl - 127.5) * k + 127.5;
      if (o.gray) { const y = 0.2126 * r + 0.7152 * gg + 0.0722 * bl; r = gg = bl = y; }
      p[i] = r; p[i + 1] = gg; p[i + 2] = bl;     // Uint8ClampedArray clamps to 0–255
    }
    g.putImageData(d, 0, 0);
  }
  if (m.size > 12) m.clear();
  m.set(key, cv);
  void a;
  return { src: cv, sx: 0, sy: 0, sw: cv.width, sh: cv.height };
}
function drawImage(ctx, o, k, P, env) {
  const [x0, y0] = P(o.x, o.y), w = o.w * k, h = o.h * k, a = env.doc.assets?.[o.asset], src = env.images?.(o.asset);
  ctx.save(); ctx.globalAlpha *= Math.max(0, Math.min(1, Number(o.opacity ?? 1)));
  ctx.translate(x0 + w / 2, y0 + h / 2); if (o.rot) ctx.rotate(o.rot * Math.PI / 180); ctx.scale(o.flipX ? -1 : 1, o.flipY ? -1 : 1);
  if (src) {
    const p = prepared(src, o, a);
    if (a?.mime === 'image/svg+xml' && p.src === src) src.vectorData = a.data;   // SVG export embeds the graph itself (stays vector)
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(p.src, p.sx, p.sy, p.sw, p.sh, -w / 2, -h / 2, w, h); }
  else if (env.screen) {   // still loading, or the picture data is missing
    ctx.fillStyle = '#e9edf2'; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeStyle = '#9aa7b6'; ctx.lineWidth = 1; ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#6b7785'; ctx.font = '12px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(a ? 'Loading picture…' : 'Picture missing', 0, 0);
  }
  if (o.stroke && o.stroke !== 'none' && Number(o.width) > 0) {
    ctx.beginPath();
    if (o.mask === 'circle') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    else if (o.mask === 'rounded') roundRectPath(ctx, -w / 2, -h / 2, w, h, Math.min(w / 2, h / 2, (Number(o.radius) || 0) * k));
    else ctx.rect(-w / 2, -h / 2, w, h);
    strokeFill(ctx, { ...o, fill: 'none' }, k);
  }
  ctx.restore();
}
const light = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return false; const n = parseInt(m[1], 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) > 150; };
/** A scale bar: a bar of the right length for its picture and its label ("100 nm"). */
function drawScaleBar(ctx, o, k, P, doc) {
  const [x, y] = P(o.x, o.y), w = o.w * k, th = o.thick * CM_PER_PT * k, size = o.size * CM_PER_PT * k, lab = o.label !== 'none';
  const text = `${+Number(o.length).toPrecision(6)} ${o.unit}`, pad = o.box ? 0.08 * k : 0;
  ctx.save();
  if (o.box) { ctx.fillStyle = light(o.color) ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.85)'; ctx.fillRect(x - pad, y - pad, w + 2 * pad, o.h * k); }
  const barY = lab && o.label === 'above' ? y + size * 1.35 : y;
  ctx.fillStyle = o.color || '#000'; ctx.fillRect(x, barY, w, th);
  if (lab) drawTex(ctx, text, x + w / 2, o.label === 'above' ? y + size * 0.65 : barY + th + size * 0.7, { size, family: fontStack(doc.font), weight: o.bold ? 'bold' : 'normal', color: o.color || '#000', align: 'center', mode: 'middle' });
  ctx.restore();
}
/** A zoom box on a picture and the two lines to its enlarged copy. */
function drawZoomBox(ctx, o, k, P, env) {
  const [x, y] = P(o.x, o.y), w = o.w * k, h = o.h * k, shape = o.shape || 'rect';
  // the outline of the box (or of the copy) in its shape
  const outline = (X, Y, W, H, rad) => {
    ctx.beginPath();
    if (shape === 'circle') ctx.ellipse(X + W / 2, Y + H / 2, W / 2, H / 2, 0, 0, Math.PI * 2);
    else if (shape === 'rounded' && rad > 0) roundRectPath(ctx, X, Y, W, H, Math.min(rad, W / 2, H / 2));
    else ctx.rect(X, Y, W, H);
  };
  ctx.save(); ctx.globalAlpha *= Number(o.opacity ?? 1); ctx.lineJoin = 'miter';
  outline(x, y, w, h, (Number(o.radius) || 0) * k); strokeFill(ctx, o, k);
  const inset = env.byId.get(o.inset);
  if (o.connectors !== false && inset && !inset.hidden) {
    const [ix, iy] = P(inset.x, inset.y), iw = inset.w * k, ih = inset.h * k;
    const pairs = shape === 'circle' ? tangentLines(x, y, w, h, ix, iy, iw, ih) : cornerLines(x, y, w, h, ix, iy, iw, ih, shape === 'rounded' ? Math.min((Number(o.radius) || 0) * k, w / 2, h / 2) : 0, shape === 'rounded' ? Math.min((Number(inset.radius) || 0) * k, iw / 2, ih / 2) : 0);
    ctx.beginPath(); pairs.forEach(([a, b, c, d]) => { ctx.moveTo(a, b); ctx.lineTo(c, d); });
    strokeFill(ctx, { ...o, fill: 'none', width: Math.max(0.5, (Number(o.width) || 1) * 0.75) }, k);
    outline(ix, iy, iw, ih, (Number(inset.radius) || 0) * k); strokeFill(ctx, { ...o, fill: 'none' }, k);
  }
  ctx.restore();
}

/** Two lines from the corners of one box to the facing corners of the other (rounded corners: from the arc). */
function cornerLines(x, y, w, h, ix, iy, iw, ih, r1 = 0, r2 = 0) {
  const dx = ix + iw / 2 - (x + w / 2), dy = iy + ih / 2 - (y + h / 2), c1 = r1 * (1 - Math.SQRT1_2), c2 = r2 * (1 - Math.SQRT1_2);
  // corner points pulled onto the rounded arc (45°) when the corners are rounded
  const A = (px, py, sx, sy, c) => [px + sx * c, py + sy * c];
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0
    ? [[...A(x + w, y, -1, 1, c1), ...A(ix, iy, 1, 1, c2)], [...A(x + w, y + h, -1, -1, c1), ...A(ix, iy + ih, 1, -1, c2)]]
    : [[...A(x, y, 1, 1, c1), ...A(ix + iw, iy, -1, 1, c2)], [...A(x, y + h, 1, -1, c1), ...A(ix + iw, iy + ih, -1, -1, c2)]];
  return dy > 0
    ? [[...A(x, y + h, 1, -1, c1), ...A(ix, iy, 1, 1, c2)], [...A(x + w, y + h, -1, -1, c1), ...A(ix + iw, iy, -1, 1, c2)]]
    : [[...A(x, y, 1, 1, c1), ...A(ix, iy + ih, 1, -1, c2)], [...A(x + w, y, -1, 1, c1), ...A(ix + iw, iy + ih, -1, -1, c2)]];
}
/** The two outer tangent lines between two circles (ellipses: the same angles on each ellipse). */
export function tangentLines(x, y, w, h, ix, iy, iw, ih) {
  const c1 = [x + w / 2, y + h / 2], c2 = [ix + iw / 2, iy + ih / 2], r1 = (w + h) / 4, r2 = (iw + ih) / 4;
  const d = Math.hypot(c2[0] - c1[0], c2[1] - c1[1]); if (d <= Math.abs(r1 - r2) + 1e-6) return [];
  const phi = Math.atan2(c2[1] - c1[1], c2[0] - c1[0]), alpha = Math.acos((r1 - r2) / d);
  return [phi + alpha, phi - alpha].map(t => [c1[0] + (w / 2) * Math.cos(t), c1[1] + (h / 2) * Math.sin(t), c2[0] + (iw / 2) * Math.cos(t), c2[1] + (ih / 2) * Math.sin(t)]);
}

/** A panel: optional fill and border; on screen a faint dashed frame when it has no border; its caption below. */
function drawPanel(ctx, o, k, P, doc, screen) {
  const [x, y] = P(o.x, o.y), w = o.w * k, h = o.h * k;
  ctx.save(); ctx.globalAlpha *= Math.max(0, Math.min(1, Number(o.opacity ?? 1)));
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.lineJoin = 'miter';
  strokeFill(ctx, o, k);
  if (screen && (!o.stroke || o.stroke === 'none' || !(Number(o.width) > 0))) { ctx.globalAlpha = 1; ctx.strokeStyle = 'rgba(70,110,170,0.55)'; ctx.lineWidth = 1; ctx.setLineDash([5, 4]); ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1); ctx.setLineDash([]); }
  if (o.caption) {
    const L = { ...LETTER_DEFAULTS, ...doc.letters }, size = (Number(L.captionSize) || 8) * CM_PER_PT * k;
    drawTex(ctx, String(o.caption), x + w / 2, y + h + size * 0.9, { size, family: fontStack(L.font || doc?.font), color: '#000', align: 'center', mode: 'middle' });
  }
  ctx.restore();
}
/** Every panel letter, drawn last so it sits on top of pictures and shapes. */
function drawLetters(ctx, doc, k, P, measure, skip) {
  const L = { ...LETTER_DEFAULTS, ...doc.letters }, letters = panelLetters(doc); if (!letters.size) return;
  const size = (Number(L.size) || 10) * CM_PER_PT * k, fam = fontStack(L.font || doc.font);
  doc.objects.forEach(p => {
    const t = letters.get(p.id); if (!t || skip?.has(`letter:${p.id}`)) return;
    const b = letterBox(doc, p, t, measure), [x, y] = P(b.x, b.y);
    drawTex(ctx, t, x, y + b.h * k / 2, { size, family: fam, weight: L.bold ? 'bold' : 'normal', italic: Boolean(L.italic), color: L.color || '#000', align: 'left', mode: 'middle' });
  });
}
function roundRectPath(ctx, x, y, w, h, r) { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

/**
 * Draw the document. opts: { k (px per cm), ox, oy (px of the page's top-left), measure, clip (only the page),
 * background (paint the page), skip (Set of ids not to draw, e.g. the text being edited), screen (draw on-screen
 * helpers such as the dashed frames of borderless panels; off for exports), images (asset id → a decoded picture
 * or null while it loads) }.
 */
export function drawDoc(ctx, doc, { k = 37.8, ox = 0, oy = 0, measure, clip = false, background = true, skip = null, screen = false, images = null } = {}) {
  const P = (x, y) => [ox + x * k, oy + y * k], pw = doc.page.w * k, ph = doc.page.h * k;
  const m = measure || textMeasurer(ctx, doc);
  ctx.save();
  if (background && !doc.page.transparent) { ctx.fillStyle = doc.page.background || '#ffffff'; ctx.fillRect(ox, oy, pw, ph); }
  if (clip) { ctx.beginPath(); ctx.rect(ox, oy, pw, ph); ctx.clip(); }
  const env = { measure: m, doc, skip, screen, images, byId: new Map([...walk(doc.objects)].map(o => [o.id, o])) };
  doc.objects.forEach(o => drawObject(ctx, o, k, P, env));
  drawLetters(ctx, doc, k, P, m, skip);
  ctx.restore();
}
