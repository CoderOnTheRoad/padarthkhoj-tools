// Figure Maker document model: a page in cm with free objects (lines, arrows, polylines, curves, rectangles,
// ellipses, polygons, text, groups), plus the geometry the canvas needs — bounds, hit testing, move, resize,
// rotate, flip, snapping, align / distribute, order, group / ungroup, copy, history and the project file.
// Everything is in cm from the top-left corner of the page; line widths and font sizes are in pt.

export const CM_PER_PT = 2.54 / 72;
export const PX_PER_CM = 96 / 2.54;          // 100 % zoom = true size on a 96-dpi screen
export const FIG_VERSION = 1;

/** Page sizes (cm). Heights are starting values; the user can change them. */
export const PAGE_PRESETS = Object.freeze({
  single: { label: 'Single column (8.5 cm)', w: 8.5, h: 6.5 },
  onehalf: { label: '1.5 column (14 cm)', w: 14, h: 9 },
  double: { label: 'Double column (17.8 cm)', w: 17.8, h: 12 },
  a4: { label: 'A4 portrait', w: 21, h: 29.7 },
  a4l: { label: 'A4 landscape', w: 29.7, h: 21 },
  slide: { label: 'Slide 16:9', w: 33.867, h: 19.05 },
  // table-of-contents / graphical-abstract boxes (publisher guides, checked Dec 2026; confirm before submitting)
  tocAcs: { label: 'TOC graphic — ACS (3.25 × 1.75 in)', w: 8.25, h: 4.45, toc: 'https://axial.acs.org/publishing/graphics-and-tables' },
  tocRsc: { label: 'TOC graphic — RSC (max 8 × 4 cm)', w: 8, h: 4, toc: 'https://www.rsc.org/journals-books-databases/author-and-reviewer-hub/authors-information/prepare-and-format/figures-graphics-images' },
  gaElsevier: { label: 'Graphical abstract — Elsevier (5 : 2, ≥ 1328 × 531 px)', w: 11.25, h: 4.5, toc: 'https://www.elsevier.com/authors/journal-authors/graphical-abstract' },
  custom: { label: 'Custom', w: null, h: null },
});

/** What the tools draw. */
export const OBJECT_TYPES = Object.freeze({
  line: 'Line', arrow: 'Arrow', polyline: 'Polyline', curve: 'Curve', rect: 'Rectangle', roundrect: 'Rounded box',
  ellipse: 'Ellipse', polygon: 'Polygon', text: 'Text', group: 'Group', panel: 'Panel',
  image: 'Picture', scalebar: 'Scale bar', zoombox: 'Zoom box', sci: 'Science shape', table: 'Table', struct: 'Structure',
});
/** Length units for scale bars and picture calibration, in nm. */
export const LENGTH_UNITS = Object.freeze({ 'Å': 0.1, nm: 1, 'µm': 1000, mm: 1e6 });
export const IMAGE_MASKS = Object.freeze({ none: 'None', rounded: 'Rounded corners', circle: 'Circle / ellipse' });
export const ZOOM_SHAPES = Object.freeze({ rect: 'Rectangle', rounded: 'Rounded rectangle', circle: 'Circle / ellipse' });
/** How panel letters are written. */
export const LETTER_STYLES = Object.freeze({ a: 'a, b, c', '(a)': '(a), (b), (c)', 'a)': 'a), b), c)', A: 'A, B, C', '(A)': '(A), (B), (C)', i: 'i, ii, iii', '(i)': '(i), (ii), (iii)' });
export const LETTER_DEFAULTS = Object.freeze({ show: true, style: 'a', bold: true, italic: false, font: '', size: 10, color: '#000000', pos: 'tl', place: 'inside', dx: 0.15, dy: 0.12, order: 'rows', captionSize: 8, contents: true });
/**
 * Ready-made panel layouts. Grid layouts give rows × cols; the others list cells [col, row, colSpan, rowSpan] on a
 * rows × cols grid.
 */
export const PANEL_LAYOUTS = Object.freeze({
  '1x1': { label: 'One panel', rows: 1, cols: 1 },
  '1x2': { label: '1 × 2 (side by side)', rows: 1, cols: 2 },
  '2x1': { label: '2 × 1 (stacked)', rows: 2, cols: 1 },
  '2x2': { label: '2 × 2', rows: 2, cols: 2 },
  '1x3': { label: '1 × 3 (in a row)', rows: 1, cols: 3 },
  '3x1': { label: '3 × 1 (in a column)', rows: 3, cols: 1 },
  '2x3': { label: '2 × 3', rows: 2, cols: 3 },
  '3x2': { label: '3 × 2', rows: 3, cols: 2 },
  '3x3': { label: '3 × 3', rows: 3, cols: 3 },
  'big-left': { label: 'Big left + 2', rows: 2, cols: 3, cells: [[0, 0, 2, 2], [2, 0, 1, 1], [2, 1, 1, 1]] },
  'big-right': { label: '2 + big right', rows: 2, cols: 3, cells: [[0, 0, 1, 1], [0, 1, 1, 1], [1, 0, 2, 2]] },
  'top-2': { label: 'Wide top + 2', rows: 2, cols: 2, cells: [[0, 0, 2, 1], [0, 1, 1, 1], [1, 1, 1, 1]] },
  'bottom-2': { label: '2 + wide bottom', rows: 2, cols: 2, cells: [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 2, 1]] },
  'top-3': { label: 'Wide top + 3', rows: 2, cols: 3, cells: [[0, 0, 3, 1], [0, 1, 1, 1], [1, 1, 1, 1], [2, 1, 1, 1]] },
});
export const DASH_STYLES = Object.freeze({ solid: [], dash: [4, 2.5], dot: [0.8, 2], dashdot: [4, 2, 0.8, 2], long: [8, 3] });
export const ARROW_HEADS = Object.freeze({ none: 'None', triangle: 'Triangle', open: 'Open', stealth: 'Stealth', bar: 'Bar', dot: 'Dot' });

const PATH_TYPES = new Set(['line', 'arrow', 'polyline', 'curve']);
export const isPath = o => PATH_TYPES.has(o?.type);
export const isGroup = o => o?.type === 'group';
export const isPanel = o => o?.type === 'panel';
export const isImage = o => o?.type === 'image';
const r3 = v => Math.round(v * 1000) / 1000;
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const rad = d => (Number(d) || 0) * Math.PI / 180;
const clone = v => JSON.parse(JSON.stringify(v));

let SEQ = 0;
export const newId = () => `o${Date.now().toString(36)}${(SEQ++).toString(36)}`;

/** A new, empty document. */
export function newDoc(preset = 'double') {
  const p = PAGE_PRESETS[preset] || PAGE_PRESETS.double;
  return {
    version: FIG_VERSION, name: 'Figure',
    page: { preset: PAGE_PRESETS[preset] ? preset : 'double', w: p.w ?? 17.8, h: p.h ?? 12, background: '#ffffff', transparent: false },
    grid: { show: false, step: 0.5, snap: false },
    snap: { objects: true, page: true, guides: true },
    letters: { ...LETTER_DEFAULTS },
    assets: {},
    guides: [],
    font: 'Arial',
    objects: [],
  };
}

const STYLE = { fill: 'none', stroke: '#111111', width: 1, dash: 'solid', opacity: 1 };

/** A new object of a type. Box shapes take (x, y, w, h); paths take points. */
export function newObject(type, opts = {}) {
  const id = newId(), name = opts.name || OBJECT_TYPES[type] || type;
  const x = num(opts.x, 1), y = num(opts.y, 1);
  switch (type) {
    case 'line': case 'arrow': case 'polyline': case 'curve': {
      const points = (opts.points || [[x, y], [x + 3, y]]).map(([a, b]) => [r3(a), r3(b)]);
      return { id, type, name, points, ...STYLE, arrowStart: 'none', arrowEnd: type === 'arrow' ? 'triangle' : 'none', headSize: 1, closed: false, ...pick(opts, ['stroke', 'width', 'dash', 'opacity', 'fill', 'arrowStart', 'arrowEnd', 'headSize', 'closed']) };
    }
    case 'rect': case 'roundrect': case 'ellipse': case 'polygon':
      return { id, type, name, x, y, w: num(opts.w, 3), h: num(opts.h, 2), rot: 0, flipX: false, flipY: false, ...STYLE, fill: type === 'ellipse' || type === 'polygon' ? '#cfe3f7' : 'none', radius: type === 'roundrect' ? 0.3 : 0, sides: 6, star: 0, ...pick(opts, ['w', 'h', 'rot', 'stroke', 'width', 'dash', 'opacity', 'fill', 'radius', 'sides', 'star']) };
    case 'text':
      return { id, type, name, x, y, rot: 0, text: opts.text ?? 'Text', size: num(opts.size, 9), font: opts.font || '', color: opts.color || '#111111', bold: Boolean(opts.bold), italic: Boolean(opts.italic), align: opts.align || 'left', opacity: 1, flipX: false, flipY: false };
    case 'group':
      return { id, type, name, children: opts.children || [] };
    case 'image':
      return { id, type, name: opts.name || 'Picture', x, y, w: num(opts.w, 5), h: num(opts.h, 4), rot: 0, flipX: false, flipY: false, asset: opts.asset || null, crop: { x: 0, y: 0, w: 1, h: 1, ...opts.crop }, mask: 'none', radius: 0.3, opacity: 1, brightness: 100, contrast: 100, gray: false, fill: 'none', stroke: 'none', width: 0.75, dash: 'solid', calib: null, ...pick(opts, ['zoomOf', 'calib', 'link']) };
    case 'scalebar':
      return { id, type, name, x, y, w: num(opts.w, 2), h: 0.5, rot: 0, length: num(opts.length, 100), unit: opts.unit || 'nm', image: opts.image || null, pin: opts.image || null, thick: 3, color: opts.color || '#ffffff', label: 'above', size: 8, bold: true, box: false };
    case 'zoombox':
      return { id, type, name, x, y, w: num(opts.w, 1.5), h: num(opts.h, 1.5), rot: 0, image: opts.image || null, pin: opts.image || null, inset: opts.inset || null, fill: 'none', stroke: opts.stroke || '#e5484d', width: 1, dash: 'solid', opacity: 1, connectors: true, shape: ZOOM_SHAPES[opts.shape] ? opts.shape : 'rect', radius: 0.15, square: false };
    case 'sci':
      return { id, type, name: opts.name || 'Shape', kind: opts.kind, x, y, w: num(opts.w, 3), h: num(opts.h, 2), rot: 0, flipX: false, flipY: false, stroke: '#111111', width: 1, opacity: 1, params: { ...(opts.params || {}) } };
    case 'panel':
      return { id, type, name, x, y, w: num(opts.w, 5), h: num(opts.h, 4), rot: 0, flipX: false, flipY: false, fill: 'none', stroke: 'none', width: 0.75, dash: 'solid', opacity: 1, letter: '', showLetter: true, caption: '', ...pick(opts, ['fill', 'stroke', 'width', 'letter', 'showLetter', 'caption']) };
    case 'table':
      return { id, type, name, x, y, w: num(opts.w, 6), h: num(opts.h, 2.4), rot: 0, cells: opts.cells ?? 'Material, Gap (eV), ΔG (eV)\nA, 1.20, 0.35\nB, 2.05, −0.12', header: opts.header ?? true, rules: opts.rules || 'booktabs', size: num(opts.size, 8), font: opts.font || '', color: opts.color || '#111111', cellAlign: opts.cellAlign || 'center', firstLeft: opts.firstLeft ?? true, stroke: '#111111', width: 0.75, dash: 'solid', fill: 'none', opacity: 1 };
    case 'struct':
      return { id, type, name: opts.name || 'Structure', x, y, w: num(opts.w, 5), h: num(opts.h, 5), rot: 0, structure: opts.structure || { mat: null, atoms: [], name: '' }, view: opts.view || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], cell: opts.cell ?? true, bonds: opts.bonds ?? true, atomScale: num(opts.atomScale, 0.4), bondWidth: num(opts.bondWidth, 3), outline: true, shade: true, opacity: 1 };
    default: throw new Error(`Unknown object type “${type}”.`);
  }
}
function pick(o, keys) { const out = {}; keys.forEach(k => { if (o[k] !== undefined) out[k] = o[k]; }); return out; }

// ── walking the tree ─────────────────────────────────────────────────────────
/** Every object, depth first (groups and their children). */
export function* walk(objects) { for (const o of objects || []) { yield o; if (isGroup(o)) yield* walk(o.children); } }
export const findObject = (doc, id) => { for (const o of walk(doc.objects)) if (o.id === id) return o; return null; };
/** The top-level objects with these ids, in drawing order. */
export const topLevel = (doc, ids) => doc.objects.filter(o => ids.includes(o.id));

// ── geometry ─────────────────────────────────────────────────────────────────
/** Estimated text size (cm) when no canvas is at hand (tests, workers). */
export function estimateText(o) {
  const lines = String(o.text ?? '').split(/\\\\|\n/);
  const s = num(o.size, 9) * CM_PER_PT;
  return { w: Math.max(...lines.map(l => l.replace(/\\[a-zA-Z]+|[{}_^$]/g, 'x').length)) * s * 0.55, h: lines.length * s * 1.25 };
}

/** The unrotated box of a box shape or text (cm). measure(o) → { w, h } for texts. */
export function localBox(o, measure = estimateText) {
  if (o.type === 'text') { const m = measure(o); const x = o.align === 'center' ? o.x - m.w / 2 : o.align === 'right' ? o.x - m.w : o.x; return { x, y: o.y, w: m.w, h: m.h }; }
  return { x: o.x, y: o.y, w: o.w, h: o.h };
}
const centreOf = b => [b.x + b.w / 2, b.y + b.h / 2];
const rotPt = ([x, y], cx, cy, a) => { const c = Math.cos(a), s = Math.sin(a); return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]; };
/** Corners of a box shape, rotated. */
export function corners(o, measure) {
  const b = localBox(o, measure), [cx, cy] = centreOf(b), a = rad(o.rot);
  return [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(p => rotPt(p, cx, cy, a));
}
const boxOfPts = pts => { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; };
/** Axis-aligned bounds (cm) of any object. */
export function bounds(o, measure = estimateText) {
  if (isPath(o)) return boxOfPts(o.points);
  if (isGroup(o)) return unionBox((o.children || []).map(c => bounds(c, measure)));
  return boxOfPts(corners(o, measure));
}
export function unionBox(boxes) {
  const B = boxes.filter(Boolean); if (!B.length) return null;
  const x = Math.min(...B.map(b => b.x)), y = Math.min(...B.map(b => b.y));
  return { x, y, w: Math.max(...B.map(b => b.x + b.w)) - x, h: Math.max(...B.map(b => b.y + b.h)) - y };
}
const segDist = (px, py, [x1, y1], [x2, y2]) => { const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / ((dx * dx + dy * dy) || 1))); return Math.hypot(px - x1 - t * dx, py - y1 - t * dy); };

/** The points a path is drawn through: curves are smoothed (Catmull-Rom sampled). */
export function pathPoints(o, samples = 12) {
  const P = o.points || [];
  if (o.type !== 'curve' || P.length < 3) return o.closed && P.length > 2 ? [...P, P[0]] : P;
  const pts = o.closed ? [P[P.length - 1], ...P, P[0], P[1]] : [P[0], ...P, P[P.length - 1]], out = [];
  for (let i = 1; i < pts.length - 2; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]];
    for (let k = 0; k < samples; k++) {
      const t = k / samples, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(j => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(o.closed ? P[0] : P[P.length - 1]);
  return out;
}
/** Bézier segments of a smooth curve through the points (for clean vector output). */
export function curveBeziers(o) {
  const P = o.points || [], n = P.length; if (n < 2) return [];
  const get = i => (o.closed ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))]);
  const segs = [], last = o.closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    segs.push([p1, [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6], p2]);
  }
  return segs;
}

/** Is (x, y) on this object? tol in cm. Filled shapes are hit inside, open ones near the outline or inside the box. */
export function hitObject(o, x, y, tol = 0.1, measure = estimateText) {
  if (o.hidden) return false;
  if (isGroup(o)) return (o.children || []).some(c => hitObject(c, x, y, tol, measure));
  if (isPath(o)) {
    const P = pathPoints(o);
    for (let i = 1; i < P.length; i++) if (segDist(x, y, P[i - 1], P[i]) <= tol + num(o.width, 1) * CM_PER_PT / 2) return true;
    return o.closed && o.fill && o.fill !== 'none' && inPoly(x, y, P);
  }
  const b = localBox(o, measure), [cx, cy] = centreOf(b), [lx, ly] = rotPt([x, y], cx, cy, -rad(o.rot));
  if (o.type === 'zoombox' && o.shape === 'circle') { const rx = b.w / 2, ry = b.h / 2, rho = Math.hypot((lx - cx) / rx, (ly - cy) / ry); return Math.abs(rho - 1) * Math.min(rx, ry) <= Math.max(tol * 1.5, 0.06); }
  if (o.type === 'zoombox') { const inside = lx >= b.x - tol && lx <= b.x + b.w + tol && ly >= b.y - tol && ly <= b.y + b.h + tol; return inside && Math.min(Math.abs(lx - b.x), Math.abs(b.x + b.w - lx), Math.abs(ly - b.y), Math.abs(b.y + b.h - ly)) <= Math.max(tol * 1.5, 0.06); }
  if (o.type === 'ellipse') { const rx = b.w / 2 + tol, ry = b.h / 2 + tol; return ((lx - cx) / rx) ** 2 + ((ly - cy) / ry) ** 2 <= 1; }
  return lx >= b.x - tol && lx <= b.x + b.w + tol && ly >= b.y - tol && ly <= b.y + b.h + tol;
}
function inPoly(x, y, P) { let inside = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; }

/** The top-most visible, unlocked top-level object under (x, y), or null. Panels are hit on their edge, their letter, or inside when filled. */
export function hitTest(doc, x, y, tol = 0.1, measure = estimateText) {
  let letters = null;
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const o = doc.objects[i]; if (o.locked || o.hidden) continue;
    if (isPanel(o)) {
      letters ??= panelLetters(doc);
      const t = letters.get(o.id), lb = t ? letterBox(doc, o, t, measure) : null;
      if (lb && x >= lb.x - tol && x <= lb.x + lb.w + tol && y >= lb.y - tol && y <= lb.y + lb.h + tol) return o;
      const inside = x >= o.x - tol && x <= o.x + o.w + tol && y >= o.y - tol && y <= o.y + o.h + tol;
      if (inside && ((o.fill && o.fill !== 'none') || Math.min(Math.abs(x - o.x), Math.abs(o.x + o.w - x), Math.abs(y - o.y), Math.abs(o.y + o.h - y)) <= Math.max(tol * 1.5, 0.06))) return o;
      continue;
    }
    if (hitObject(o, x, y, tol, measure)) return o;
  }
  return null;
}
/** Top-level objects whose bounds lie fully inside a box (marquee selection). */
export function objectsInBox(doc, box, measure = estimateText) {
  return doc.objects.filter(o => !o.hidden && !o.locked).filter(o => { const b = bounds(o, measure); return b && b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h; });
}

// ── editing ──────────────────────────────────────────────────────────────────
export function moveObject(o, dx, dy) {
  if (isGroup(o)) o.children.forEach(c => moveObject(c, dx, dy));
  else if (isPath(o)) o.points = o.points.map(([x, y]) => [r3(x + dx), r3(y + dy)]);
  else { o.x = r3(o.x + dx); o.y = r3(o.y + dy); }
  return o;
}

/** Scale an object from one box to another (multi-selection and group resizing). Line widths stay. */
export function scaleObject(o, from, to, measure = estimateText) {
  const sx = from.w ? to.w / from.w : 1, sy = from.h ? to.h / from.h : 1;
  const map = ([x, y]) => [r3(to.x + (x - from.x) * sx), r3(to.y + (y - from.y) * sy)];
  if (isGroup(o)) o.children.forEach(c => scaleObject(c, from, to, measure));
  else if (isPath(o)) o.points = o.points.map(map);
  else if (o.type === 'text') { const b = localBox(o, measure), [cx, cy] = map(centreOf(b)); o.size = r3(Math.max(1, o.size * Math.sqrt(Math.abs(sx * sy)))); const m = measure(o); o.x = r3(o.align === 'center' ? cx : o.align === 'right' ? cx + m.w / 2 : cx - m.w / 2); o.y = r3(cy - m.h / 2); }
  else { const [cx, cy] = map(centreOf(o)), w = Math.max(0.02, Math.abs(o.w * sx)), h = Math.max(0.02, Math.abs(o.h * sy)); Object.assign(o, { x: r3(cx - w / 2), y: r3(cy - h / 2), w: r3(w), h: r3(h) }); }
  return o;
}

/**
 * Resize one box shape with a handle dragged to (px, py) cm. handle: n s e w ne nw se sw. The opposite side stays put,
 * also for rotated shapes. keep: keep the aspect ratio; centre: grow from the centre.
 */
export function resizeBox(o, orig, handle, px, py, { keep = false, centre = false } = {}) {
  const a = rad(orig.rot), b = { x: orig.x, y: orig.y, w: orig.w, h: orig.h }, [cx, cy] = centreOf(b);
  const [lx, ly] = rotPt([px, py], cx, cy, -a);
  let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
  if (handle.includes('w')) x0 = lx; if (handle.includes('e')) x1 = lx;
  if (handle.includes('n')) y0 = ly; if (handle.includes('s')) y1 = ly;
  if (centre) { if (handle.includes('w')) x1 = 2 * cx - x0; if (handle.includes('e')) x0 = 2 * cx - x1; if (handle.includes('n')) y1 = 2 * cy - y0; if (handle.includes('s')) y0 = 2 * cy - y1; }
  let w = x1 - x0, h = y1 - y0;
  if (keep && b.w && b.h) {
    const ratio = b.w / b.h, corner = handle.length === 2;
    if (corner) { if (Math.abs(w) / b.w > Math.abs(h) / b.h) h = Math.sign(h || 1) * Math.abs(w) / ratio; else w = Math.sign(w || 1) * Math.abs(h) * ratio; }
    else if (handle === 'n' || handle === 's') w = Math.abs(h) * ratio; else h = Math.abs(w) / ratio;
    if (handle.includes('w')) x0 = x1 - w; else if (handle.includes('e') || corner) x1 = x0 + w; else { x0 = cx - w / 2; x1 = cx + w / 2; }
    if (handle.includes('n')) y0 = y1 - h; else if (handle.includes('s') || corner) y1 = y0 + h; else { y0 = cy - h / 2; y1 = cy + h / 2; }
    if (centre) { x0 = cx - w / 2; x1 = cx + w / 2; y0 = cy - h / 2; y1 = cy + h / 2; }
  }
  const nx = Math.min(x0, x1), ny = Math.min(y0, y1), nw = Math.max(0.02, Math.abs(x1 - x0)), nh = Math.max(0.02, Math.abs(y1 - y0));
  // keep the unchanged corner fixed in world space: rotate the new centre about the old one
  const [wcx, wcy] = rotPt([nx + nw / 2, ny + nh / 2], cx, cy, a);
  Object.assign(o, { x: r3(wcx - nw / 2), y: r3(wcy - nh / 2), w: r3(nw), h: r3(nh) });
  if (x1 < x0) o.flipX = !orig.flipX; if (y1 < y0) o.flipY = !orig.flipY;
  return o;
}

/** Turn an object by deg about (cx, cy). Paths turn their points; boxes turn about the pivot and add to rot. */
export function rotateObject(o, deg, cx, cy) {
  const a = rad(deg);
  if (isGroup(o)) o.children.forEach(c => rotateObject(c, deg, cx, cy));
  else if (isPath(o)) o.points = o.points.map(p => rotPt(p, cx, cy, a).map(r3));
  else if (o.type === 'text') { const [nx, ny] = rotPt([o.x, o.y], cx, cy, a); o.x = r3(nx); o.y = r3(ny); o.rot = normDeg((o.rot || 0) + deg); }
  else { const [ox, oy] = centreOf(o), [nx, ny] = rotPt([ox, oy], cx, cy, a); o.x = r3(nx - o.w / 2); o.y = r3(ny - o.h / 2); if (isPanel(o)) { if (Math.abs(Math.round(deg / 90) * 90 - deg) < 1e-9 && Math.round(deg / 90) % 2) { const w = o.w; o.w = o.h; o.h = w; o.x = r3(nx - o.w / 2); o.y = r3(ny - o.h / 2); } } else o.rot = normDeg((o.rot || 0) + deg); }
  return o;
}
const normDeg = d => { let v = ((d % 360) + 360) % 360; if (v > 180) v -= 360; return r3(v); };

/** Mirror an object across the vertical (axis 'x') or horizontal ('y') line through c. */
export function flipObject(o, axis, c, measure = estimateText) {
  const m = v => r3(2 * c - v);
  if (isGroup(o)) o.children.forEach(k => flipObject(k, axis, c, measure));
  else if (isPath(o)) o.points = o.points.map(([x, y]) => (axis === 'x' ? [m(x), y] : [x, m(y)]));
  else {
    const b = localBox(o, measure), [cx, cy] = centreOf(b);
    if (axis === 'x') { const ncx = m(cx); if (o.type === 'text') o.x = r3(o.x + ncx - cx); else o.x = r3(ncx - o.w / 2); if (o.type !== 'text') o.flipX = !o.flipX; }
    else { const ncy = m(cy); o.y = r3(o.y + ncy - cy); if (o.type !== 'text') o.flipY = !o.flipY; }
    o.rot = normDeg(-(o.rot || 0));
  }
  return o;
}

/** Move one vertex of a path. */
export function movePoint(o, index, x, y) { if (isPath(o) && o.points[index]) o.points[index] = [r3(x), r3(y)]; return o; }

// ── snapping ─────────────────────────────────────────────────────────────────
/**
 * Snap a box being moved (already offset by dx, dy). Candidates: page edges and centre, guides, other objects'
 * edges and centres, and the grid. Returns { dx, dy, guides: [{ x } | { y }] } with the corrected offset.
 */
export function snapMove(doc, box, dx, dy, { exclude = [], tol = 0.15, measure = estimateText } = {}) {
  const xs = [], ys = [], S = doc.snap || {};
  if (S.page !== false) { xs.push(0, doc.page.w / 2, doc.page.w); ys.push(0, doc.page.h / 2, doc.page.h); }
  if (S.guides !== false) (doc.guides || []).forEach(g => (g.axis === 'x' ? xs : ys).push(g.pos));
  if (S.objects !== false) doc.objects.forEach(o => { if (exclude.includes(o.id) || o.hidden) return; const b = bounds(o, measure); if (!b) return; xs.push(b.x, b.x + b.w / 2, b.x + b.w); ys.push(b.y, b.y + b.h / 2, b.y + b.h); });
  const best = (edges, lines) => { let d = null; edges.forEach(e => lines.forEach(l => { const v = l - e; if (Math.abs(v) <= tol && (d === null || Math.abs(v) < Math.abs(d.v))) d = { v, at: l }; })); return d; };
  const bx = box.x + dx, by = box.y + dy;
  const sx = best([bx, bx + box.w / 2, bx + box.w], xs), sy = best([by, by + box.h / 2, by + box.h], ys);
  let ox = sx ? sx.v : 0, oy = sy ? sy.v : 0;
  const guides = [];
  if (sx) guides.push({ x: sx.at }); if (sy) guides.push({ y: sy.at });
  if (doc.grid?.snap && doc.grid.step > 0) { const g = doc.grid.step; if (!sx) ox = Math.round(bx / g) * g - bx; if (!sy) oy = Math.round(by / g) * g - by; }
  return { dx: r3(dx + ox), dy: r3(dy + oy), guides };
}
/** Snap a single point (drawing, vertex dragging): grid, guides and page lines. */
export function snapPoint(doc, x, y, tol = 0.15) {
  const xs = [0, doc.page.w / 2, doc.page.w, ...(doc.guides || []).filter(g => g.axis === 'x').map(g => g.pos)];
  const ys = [0, doc.page.h / 2, doc.page.h, ...(doc.guides || []).filter(g => g.axis === 'y').map(g => g.pos)];
  const near = (v, L) => L.reduce((b, l) => (Math.abs(l - v) <= tol && (b === null || Math.abs(l - v) < Math.abs(b - v)) ? l : b), null);
  let nx = near(x, xs), ny = near(y, ys);
  if (doc.grid?.snap && doc.grid.step > 0) { const g = doc.grid.step; nx ??= Math.round(x / g) * g; ny ??= Math.round(y / g) * g; }
  return [r3(nx ?? x), r3(ny ?? y)];
}

// ── arrange ──────────────────────────────────────────────────────────────────
/** Align objects: left / hcenter / right / top / vcenter / bottom, to the selection's box or to the page. */
export function alignObjects(doc, ids, mode, to = 'selection', measure = estimateText) {
  const objs = topLevel(doc, ids).filter(o => !o.locked); if (!objs.length) return;
  const B = objs.map(o => bounds(o, measure)), ref = to === 'page' || objs.length === 1 ? { x: 0, y: 0, w: doc.page.w, h: doc.page.h } : unionBox(B);
  objs.forEach((o, i) => {
    const b = B[i]; let dx = 0, dy = 0;
    if (mode === 'left') dx = ref.x - b.x; else if (mode === 'right') dx = ref.x + ref.w - b.x - b.w; else if (mode === 'hcenter') dx = ref.x + ref.w / 2 - b.x - b.w / 2;
    else if (mode === 'top') dy = ref.y - b.y; else if (mode === 'bottom') dy = ref.y + ref.h - b.y - b.h; else if (mode === 'vcenter') dy = ref.y + ref.h / 2 - b.y - b.h / 2;
    moveObject(o, dx, dy);
  });
}
/** Equal gaps between three or more objects along x ('h') or y ('v'). */
export function distributeObjects(doc, ids, axis = 'h', measure = estimateText) {
  const objs = topLevel(doc, ids).filter(o => !o.locked); if (objs.length < 3) return;
  const k = axis === 'h' ? 'x' : 'y', s = axis === 'h' ? 'w' : 'h';
  const items = objs.map(o => ({ o, b: bounds(o, measure) })).sort((p, q) => p.b[k] - q.b[k]);
  const first = items[0].b, last = items[items.length - 1].b, total = items.reduce((t, it) => t + it.b[s], 0);
  const gap = (last[k] + last[s] - first[k] - total) / (items.length - 1);
  let pos = first[k] + first[s] + gap;
  items.slice(1, -1).forEach(({ o, b }) => { moveObject(o, k === 'x' ? pos - b.x : 0, k === 'y' ? pos - b.y : 0); pos += b[s] + gap; });
}
/** Drawing order: front, back, forward (one step), backward. */
export function reorder(doc, ids, op) {
  const sel = doc.objects.filter(o => ids.includes(o.id)), rest = doc.objects.filter(o => !ids.includes(o.id));
  if (!sel.length) return;
  if (op === 'front') doc.objects = [...rest, ...sel];
  else if (op === 'back') doc.objects = [...sel, ...rest];
  else {
    const L = [...doc.objects], step = op === 'forward' ? 1 : -1, order = op === 'forward' ? [...L.keys()].reverse() : [...L.keys()];
    order.forEach(i => { if (!ids.includes(L[i].id)) return; const j = i + step; if (j < 0 || j >= L.length || ids.includes(L[j].id)) return; [L[i], L[j]] = [L[j], L[i]]; });
    doc.objects = L;
  }
}
/** Move one top-level object to a new index (layers panel drag). */
export function moveToIndex(doc, id, index) {
  const i = doc.objects.findIndex(o => o.id === id); if (i < 0) return;
  const [o] = doc.objects.splice(i, 1); doc.objects.splice(Math.max(0, Math.min(doc.objects.length, index)), 0, o);
}
/** Group top-level objects; the group takes the place of the top-most one. Returns the group. */
export function groupObjects(doc, ids) {
  const sel = doc.objects.filter(o => ids.includes(o.id)); if (sel.length < 2) return null;
  const at = Math.max(...sel.map(o => doc.objects.indexOf(o))) - sel.length + 1;
  const g = newObject('group', { children: sel });
  doc.objects = doc.objects.filter(o => !ids.includes(o.id)); doc.objects.splice(at, 0, g);
  return g;
}
/** Ungroup; returns the ids of the freed objects. */
export function ungroupObject(doc, id) {
  const i = doc.objects.findIndex(o => o.id === id && isGroup(o)); if (i < 0) return [];
  const kids = doc.objects[i].children; doc.objects.splice(i, 1, ...kids);
  return kids.map(k => k.id);
}
/** Fresh ids for a copied object tree. */
export function reId(o) { const c = clone(o); for (const k of walk([c])) k.id = newId(); return c; }
/** Copies of the objects, offset; added on top. Returns their ids. */
export function duplicate(doc, ids, offset = 0.3) {
  const copies = topLevel(doc, ids).map(o => moveObject(reId(o), offset, offset));
  doc.objects.push(...copies); return copies.map(o => o.id);
}
export function removeObjects(doc, ids) { doc.objects = doc.objects.filter(o => !ids.includes(o.id) || o.locked); }

// ── panels and letters ───────────────────────────────────────────────────────
const alpha = i => { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(97 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const roman = n => { const V = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]; let s = ''; for (const [v, r] of V) while (n >= v) { s += r; n -= v; } return s; };
/** The letter of the i-th panel (0-based) in a style: a, (a), a), A, (A), i, (i). */
export function letterFor(i, style = 'a') {
  const core = style.replace(/[()]/g, ''), t = core === 'A' ? alpha(i).toUpperCase() : core === 'i' ? roman(i + 1) : alpha(i);
  return style.startsWith('(') ? `(${t})` : style.endsWith(')') ? `${t})` : t;
}
/** Panels in reading order: by rows (left to right, then down) or by columns (top to bottom, then right). */
export function panelOrder(doc) {
  const P = doc.objects.filter(o => isPanel(o) && !o.hidden), byCols = doc.letters?.order === 'cols';
  const a = byCols ? 'x' : 'y', b = byCols ? 'y' : 'x', s = byCols ? 'w' : 'h';
  const sorted = [...P].sort((p, q) => p[a] - q[a] || p[b] - q[b]), bands = [];
  sorted.forEach(p => { const band = bands.find(B => Math.abs(B.at - p[a]) < 0.5 * Math.min(B.size, p[s])); if (band) band.items.push(p); else bands.push({ at: p[a], size: p[s], items: [p] }); });
  return bands.sort((p, q) => p.at - q.at).flatMap(B => B.items.sort((p, q) => p[b] - q[b]));
}
/** Map panel id → its letter text (own text if set; panels with the letter hidden are skipped in the count). */
export function panelLetters(doc) {
  const L = { ...LETTER_DEFAULTS, ...doc.letters }, out = new Map(); if (!L.show) return out;
  let i = 0;
  panelOrder(doc).forEach(p => { if (p.showLetter === false) return; const auto = letterFor(i++, L.style); out.set(p.id, String(p.letter || '').trim() || auto); });
  return out;
}
/** Where a panel's letter goes (cm box). place: inside / above / left. */
export function letterBox(doc, p, text, measure = estimateText) {
  const L = { ...LETTER_DEFAULTS, ...doc.letters }, m = measure({ type: 'text', text, size: L.size, font: L.font || doc.font, bold: L.bold, italic: L.italic });
  const right = L.pos === 'tr' || L.pos === 'br', bottom = L.pos === 'bl' || L.pos === 'br';
  let x, y;
  if (L.place === 'above') { x = right ? p.x + p.w - m.w : p.x; y = bottom ? p.y + p.h + L.dy : p.y - L.dy - m.h; }
  else if (L.place === 'left') { x = right ? p.x + p.w + L.dx : p.x - L.dx - m.w; y = bottom ? p.y + p.h - m.h : p.y; }
  else { x = right ? p.x + p.w - L.dx - m.w : p.x + L.dx; y = bottom ? p.y + p.h - L.dy - m.h : p.y + L.dy; }
  return { x, y, w: m.w, h: m.h };
}
/** Boxes (cm) of a layout on the page. opts: rows, cols (custom grid), gap, margin. */
export function layoutBoxes(page, key, { rows, cols, gap = 0.3, margin = 0 } = {}) {
  const L = PANEL_LAYOUTS[key] || { rows: Math.max(1, Math.round(rows) || 1), cols: Math.max(1, Math.round(cols) || 1) };
  const R = key === 'custom' ? Math.max(1, Math.min(12, Math.round(rows) || 1)) : L.rows, C = key === 'custom' ? Math.max(1, Math.min(12, Math.round(cols) || 1)) : L.cols;
  const cells = key !== 'custom' && L.cells ? L.cells : Array.from({ length: R * C }, (_, i) => [i % C, Math.floor(i / C), 1, 1]);
  const g = Math.max(0, Number(gap) || 0), m = Math.max(0, Number(margin) || 0);
  const cw = (page.w - 2 * m - (C - 1) * g) / C, ch = (page.h - 2 * m - (R - 1) * g) / R;
  if (cw <= 0.1 || ch <= 0.1) throw new Error('The gap and margin leave no room for the panels.');
  return cells.map(([c, r, cs, rs]) => ({ x: r3(m + c * (cw + g)), y: r3(m + r * (ch + g)), w: r3(cs * cw + (cs - 1) * g), h: r3(rs * ch + (rs - 1) * g) }));
}
/** Put a layout on the page: new panels at the bottom of the drawing order. replace: remove the old panels first. */
export function applyLayout(doc, key, opts = {}) {
  const boxes = layoutBoxes(doc.page, key, opts);
  if (opts.replace !== false) doc.objects = doc.objects.filter(o => !isPanel(o));
  const panels = boxes.map(b => newObject('panel', b));
  const at = doc.objects.filter(isPanel).length;
  doc.objects.splice(at, 0, ...panels);
  return panels.map(p => p.id);
}
/** Join panels into one covering them all (the first keeps its settings). Returns its id. */
export function mergePanels(doc, ids) {
  const P = doc.objects.filter(o => isPanel(o) && ids.includes(o.id)); if (P.length < 2) return null;
  const b = unionBox(P.map(p => ({ x: p.x, y: p.y, w: p.w, h: p.h })));
  Object.assign(P[0], { x: r3(b.x), y: r3(b.y), w: r3(b.w), h: r3(b.h) });
  doc.objects = doc.objects.filter(o => !P.slice(1).includes(o));
  return P[0].id;
}
/** Split a panel into rows × cols with a gap; returns the new ids. */
export function splitPanel(doc, id, rows = 1, cols = 2, gap = 0.3) {
  const i = doc.objects.findIndex(o => o.id === id && isPanel(o)); if (i < 0) return [];
  const p = doc.objects[i], boxes = layoutBoxes({ w: p.w, h: p.h }, 'custom', { rows, cols, gap });
  const parts = boxes.map(b => newObject('panel', { ...b, x: p.x + b.x, y: p.y + b.y, fill: p.fill, stroke: p.stroke, width: p.width }));
  doc.objects.splice(i, 1, ...parts);
  return parts.map(q => q.id);
}
/** Top-level objects (not panels) whose centre lies inside the panel: they move with it. */
export function contentsOf(doc, p, measure = estimateText) {
  return doc.objects.filter(o => !isPanel(o) && o.id !== p.id).filter(o => { const b = bounds(o, measure); if (!b) return false; const cx = b.x + b.w / 2, cy = b.y + b.h / 2; return cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h; });
}

// ── pictures ─────────────────────────────────────────────────────────────────
/** Add a picture's data to the document once (same data → same asset). Returns the asset id. */
export function addAsset(doc, a) {
  doc.assets ||= {};
  const same = Object.entries(doc.assets).find(([, v]) => v.data === a.data); if (same) return same[0];
  const id = `a${Date.now().toString(36)}${(SEQ++).toString(36)}`;
  doc.assets[id] = { name: a.name || 'picture', mime: a.mime || 'image/png', data: a.data, w: a.w, h: a.h };
  return id;
}
/** Drop assets no picture uses any more. */
export function pruneAssets(doc) {
  const used = new Set([...walk(doc.objects)].filter(isImage).map(o => o.asset));
  Object.keys(doc.assets || {}).forEach(k => { if (!used.has(k)) delete doc.assets[k]; });
}
/** The natural size (px) of the visible (cropped) part of a picture. */
export function croppedPx(doc, o) { const a = doc.assets?.[o.asset]; return a ? { w: a.w * o.crop.w, h: a.h * o.crop.h } : { w: o.w, h: o.h }; }
/** A new picture of an asset placed in a box: 'fit' keeps it whole inside, 'fill' covers the box and crops the rest. */
export function newImage(doc, assetId, box, mode = 'fit') {
  const a = doc.assets[assetId], o = newObject('image', { asset: assetId, name: a?.name?.replace(/\.[^.]+$/, '') || 'Picture', ...box });
  fitImage(doc, o, box, mode); return o;
}
export function fitImage(doc, o, box, mode = 'fit') {
  const a = doc.assets?.[o.asset]; if (!a) return o;
  if (mode === 'fill') {
    const target = box.w / box.h, ar = a.w / a.h;
    const crop = ar > target ? { w: target / ar, h: 1 } : { w: 1, h: ar / target };
    o.crop = { x: r3((1 - crop.w) / 2), y: r3((1 - crop.h) / 2), w: r3(crop.w), h: r3(crop.h) };
    Object.assign(o, { x: r3(box.x), y: r3(box.y), w: r3(box.w), h: r3(box.h) });
  } else {
    const px = croppedPx(doc, o), s = Math.min(box.w / px.w, box.h / px.h), w = px.w * s, h = px.h * s;
    Object.assign(o, { x: r3(box.x + (box.w - w) / 2), y: r3(box.y + (box.h - h) / 2), w: r3(w), h: r3(h) });
  }
  o.rot = 0; return o;
}
/**
 * Place a picture at its true size (cm) centred in a box; if it does not fit, scale it down to fit.
 * Returns the scale used (1 = true size, so a graph's text keeps its point size).
 */
export function placeAtSize(o, box, size) {
  const s = Math.min(1, box.w / size.w, box.h / size.h), w = size.w * s, h = size.h * s;
  Object.assign(o, { x: r3(box.x + (box.w - w) / 2), y: r3(box.y + (box.h - h) / 2), w: r3(w), h: r3(h), rot: 0 });
  return s;
}
/** Swap a picture's asset for a newer version: keeps its place and width (height follows the new shape), drops the crop. */
export function swapAsset(doc, o, assetId) {
  const a = doc.assets?.[assetId]; if (!a) return o;
  o.asset = assetId; o.crop = { x: 0, y: 0, w: 1, h: 1 };
  if (a.w > 0 && a.h > 0) o.h = r3(o.w * a.h / a.w);
  return o;
}
/** The crop as seen on the page (a flipped picture shows its crop mirrored). */
export const shownCrop = o => ({ x: o.flipX ? 1 - o.crop.x - o.crop.w : o.crop.x, y: o.flipY ? 1 - o.crop.y - o.crop.h : o.crop.y, w: o.crop.w, h: o.crop.h });
const setShownCrop = (o, c) => { o.crop = { x: o.flipX ? 1 - c.x - c.w : c.x, y: o.flipY ? 1 - c.y - c.h : c.y, w: c.w, h: c.h }; };
/** The whole (uncropped) picture's box for a cropped one, in cm (pictures that are not turned). */
export function fullBox(o) { const c = shownCrop(o), FW = o.w / c.w, FH = o.h / c.h; return { x: o.x - c.x * FW, y: o.y - c.y * FH, w: FW, h: FH }; }
/** Crop a picture to a box (cm) inside its whole extent; the picture's scale stays. */
export function cropTo(o, box) {
  const F = fullBox(o), x0 = Math.max(F.x, Math.min(box.x, box.x + box.w)), y0 = Math.max(F.y, Math.min(box.y, box.y + box.h));
  const x1 = Math.min(F.x + F.w, Math.max(box.x, box.x + box.w)), y1 = Math.min(F.y + F.h, Math.max(box.y, box.y + box.h));
  if (x1 - x0 < 0.05 || y1 - y0 < 0.05) return o;
  setShownCrop(o, { x: (x0 - F.x) / F.w, y: (y0 - F.y) / F.h, w: (x1 - x0) / F.w, h: (y1 - y0) / F.h });
  Object.assign(o, { x: r3(x0), y: r3(y0), w: r3(x1 - x0), h: r3(y1 - y0) });
  return o;
}
/** Slide the picture inside its crop window by (dx, dy) cm (crop position changes, the box stays). */
export function panCrop(o, dx, dy) {
  const F = fullBox(o), c = shownCrop(o);
  c.x = Math.max(0, Math.min(1 - c.w, c.x - dx / F.w)); c.y = Math.max(0, Math.min(1 - c.h, c.y - dy / F.h));
  setShownCrop(o, c); return o;
}
/** Picture calibration from a measured line: lengthPx natural pixels = value unit. */
export function calibrate(o, lengthPx, value, unit) {
  if (!(lengthPx > 0) || !(value > 0) || !LENGTH_UNITS[unit]) throw new Error('Give a positive length and a unit (Å, nm, µm or mm).');
  o.calib = { size: value / lengthPx, unit }; return o;
}
/** Read "50 nm", "2.5 µm", "10 um", "3 A" → { value, unit }. */
export function parseLength(text) {
  const m = /^\s*([\d.]+(?:e[-+]?\d+)?)\s*(å|a|angstrom|nm|µm|μm|um|micron|mm)?\s*$/i.exec(String(text || '')); if (!m) return null;
  const u = (m[2] || 'nm').toLowerCase(), unit = /^(å|a|angstrom)$/.test(u) ? 'Å' : /^(µm|μm|um|micron)$/.test(u) ? 'µm' : u === 'mm' ? 'mm' : 'nm';
  return Number(m[1]) > 0 ? { value: Number(m[1]), unit } : null;
}
/** A round scale-bar length (1, 2, 5 × 10ⁿ) about a quarter of the picture's width. */
export function niceBarLength(doc, img) {
  if (!img.calib) return { length: 100, unit: 'nm' };
  const px = croppedPx(doc, img), widthNm = px.w * img.calib.size * LENGTH_UNITS[img.calib.unit], target = widthNm / 4;
  const units = Object.entries(LENGTH_UNITS).sort((a, b) => b[1] - a[1]), [unit, f] = units.find(([, v]) => target / v >= 1) || units[units.length - 1];
  const v = target / f, p = 10 ** Math.floor(Math.log10(v)), n = v / p, step = n >= 5 ? 5 : n >= 2 ? 2 : 1;
  return { length: step * p, unit };
}
/** Keep scale bars as long as their picture says and zoom insets showing what their box covers. */
export function syncLinked(doc, measure = estimateText) {
  const byId = new Map([...walk(doc.objects)].map(o => [o.id, o]));
  for (const o of walk(doc.objects)) {
    if (o.type === 'scalebar') {
      const img = byId.get(o.image);
      if (isImage(img) && img.calib && doc.assets?.[img.asset]) {
        const cmPerPx = img.w / croppedPx(doc, img).w, lengthPx = (o.length * LENGTH_UNITS[o.unit]) / (img.calib.size * LENGTH_UNITS[img.calib.unit]);
        o.w = r3(Math.max(0.02, lengthPx * cmPerPx));
      }
      o.h = r3(o.thick * CM_PER_PT + (o.label !== 'none' ? o.size * CM_PER_PT * 1.35 : 0) + (o.box ? 0.16 : 0));
      void measure;
    } else if (o.type === 'zoombox') {
      const img = byId.get(o.image), inset = byId.get(o.inset);
      if (!isImage(img) || !isImage(inset)) continue;
      const [cx, cy] = centreOf(img), [zx, zy] = rotPt([o.x + o.w / 2, o.y + o.h / 2], cx, cy, -rad(img.rot));
      const fx = (zx - o.w / 2 - img.x) / img.w, fy = (zy - o.h / 2 - img.y) / img.h, fw = o.w / img.w, fh = o.h / img.h, c = shownCrop(img);
      inset.asset = img.asset; inset.flipX = img.flipX; inset.flipY = img.flipY; inset.rot = 0;
      const sc = { x: Math.max(0, c.x + fx * c.w), y: Math.max(0, c.y + fy * c.h), w: Math.min(1, fw * c.w), h: Math.min(1, fh * c.h) };
      sc.w = Math.max(0.001, Math.min(sc.w, 1 - sc.x)); sc.h = Math.max(0.001, Math.min(sc.h, 1 - sc.y));
      setShownCrop(inset, sc);
      const h = r3(inset.w * (o.h / o.w)); if (Math.abs(h - inset.h) > 1e-3) inset.h = h;
      // the enlarged copy takes the box's shape
      inset.mask = o.shape === 'circle' ? 'circle' : o.shape === 'rounded' ? 'rounded' : 'none';
      if (o.shape === 'rounded') inset.radius = r3((Number(o.radius) || 0) * inset.w / (o.w || 1));
    }
  }
}
/** Objects pinned to a picture (labels, arrows, scale bars, zoom boxes). */
export const pinnedTo = (doc, id) => doc.objects.filter(o => o.pin === id && o.id !== id);
/** After a picture moved or changed size (before → after box), move what is pinned to it along. */
export function followPins(doc, id, before, after, measure = estimateText) {
  pinnedTo(doc, id).forEach(o => {
    if (o.type === 'zoombox') { scaleObject(o, before, after, measure); return; }
    const b = bounds(o, measure), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const nx = after.x + (cx - before.x) / (before.w || 1) * after.w, ny = after.y + (cy - before.y) / (before.h || 1) * after.h;
    moveObject(o, nx - cx, ny - cy);
  });
}

// ── history ──────────────────────────────────────────────────────────────────
/** Undo / redo over JSON snapshots of the document. */
/** Picture data is left out of the snapshots (it never changes; unused data is pruned when saving). */
const snap = doc => JSON.stringify({ ...doc, assets: undefined });
const back = (text, doc) => ({ ...JSON.parse(text), assets: doc.assets || {} });
export class FigHistory {
  constructor(limit = 120) { this.limit = limit; this.past = []; this.future = []; }
  record(doc) { const s = snap(doc); if (this.past[this.past.length - 1] === s) return; this.past.push(s); if (this.past.length > this.limit) this.past.shift(); this.future = []; }
  undo(doc) { if (!this.past.length) return null; this.future.push(snap(doc)); return back(this.past.pop(), doc); }
  redo(doc) { if (!this.future.length) return null; this.past.push(snap(doc)); return back(this.future.pop(), doc); }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
}

// ── project file ─────────────────────────────────────────────────────────────
export function serialiseDoc(doc) { return JSON.stringify({ kind: 'padarthkhoj-figure', ...doc, version: FIG_VERSION }, null, 1); }
/** Read a saved figure; fills in anything missing so old or hand-edited files still open. */
export function parseDoc(text) {
  const d = typeof text === 'string' ? JSON.parse(text) : text;
  if (!d || d.kind !== 'padarthkhoj-figure' || !Array.isArray(d.objects)) throw new Error('This file is not a Figure Maker project.');
  if (Number(d.version) > FIG_VERSION) throw new Error('This figure was saved by a newer version of Figure Maker.');
  const base = newDoc(d.page?.preset || 'double');
  const doc = { ...base, ...d, page: { ...base.page, ...d.page }, grid: { ...base.grid, ...d.grid }, snap: { ...base.snap, ...d.snap }, letters: { ...LETTER_DEFAULTS, ...d.letters }, assets: d.assets && typeof d.assets === 'object' ? d.assets : {}, guides: Array.isArray(d.guides) ? d.guides : [] };
  delete doc.kind;
  const ids = new Set();
  for (const o of walk(doc.objects)) { if (!o.id || ids.has(o.id)) o.id = newId(); ids.add(o.id); if (!OBJECT_TYPES[o.type]) throw new Error(`Unknown object “${o.type}” in the file.`); }
  return doc;
}
