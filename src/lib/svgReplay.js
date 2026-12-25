// ─────────────────────────────────────────────────────────────────────────────
// Draw an SVG drawing onto any canvas-like context (canvas 2D or VectorContext), so graphs sent to the Figure Maker
// stay vector inside the PDF. Covers what the app's own plotters write: paths (all commands, arcs included), lines,
// polylines, polygons, rects, circles, ellipses, text with tspans (sub/superscripts), groups with transforms, styles
// and opacity. Pictures inside an SVG (<image>) are not replayed: replaySvg then returns false and the caller keeps
// the picture as pixels. No DOM needed (own small XML reader), so it runs in node tests too.
// ─────────────────────────────────────────────────────────────────────────────

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unent = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m));

/** Minimal XML → { tag, attrs, children: (node | string)[] }. */
export function parseXml(text) {
  const src = String(text), root = { tag: '#root', attrs: {}, children: [] }, stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.children.push(m[1]);
    else if (m[2]) { while (stack.length > 1 && stack.pop().tag !== m[2]) { /* close up to the match */ } }
    else if (m[3]) {
      const attrs = {};
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unent(a[3] ?? a[4] ?? '');
      const node = { tag: m[3].replace(/^svg:/, ''), attrs, children: [] };
      top.children.push(node); if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined && !/^\s*$/.test(m[6])) top.children.push(unent(m[6]));
    else if (m[6] !== undefined && stack.length > 1 && /^(text|tspan)$/.test(top.tag)) top.children.push(unent(m[6]));
  }
  return root;
}

// ── numbers, transforms, paths ──
const nums = s => (String(s ?? '').match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) || []).map(Number);
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
/** SVG transform attribute → matrix [a b c d e f]. */
export function parseTransform(t) {
  let M = [1, 0, 0, 1, 0, 0];
  for (const m of String(t || '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const v = nums(m[2]); let T;
    if (m[1] === 'matrix') T = v.length >= 6 ? v.slice(0, 6) : [1, 0, 0, 1, 0, 0];
    else if (m[1] === 'translate') T = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
    else if (m[1] === 'scale') T = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
    else if (m[1] === 'rotate') {
      const a = (v[0] || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), cx = v[1] || 0, cy = v[2] || 0;
      T = mul(mul([1, 0, 0, 1, cx, cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
    } else if (m[1] === 'skewX') T = [1, 0, Math.tan((v[0] || 0) * Math.PI / 180), 1, 0, 0];
    else T = [1, Math.tan((v[0] || 0) * Math.PI / 180), 0, 1, 0, 0];
    M = mul(M, T);
  }
  return M;
}

/** Path data → absolute commands [['M',x,y] | ['L',x,y] | ['C',x1,y1,x2,y2,x,y] | ['Z']] (arcs become curves). */
export function parsePath(d) {
  const toks = String(d || '').match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) || [];
  const out = []; let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null;
  const n = () => Number(toks[i++]);
  const isNum = () => i < toks.length && !/^[a-z]$/i.test(toks[i]);
  while (i < toks.length) {
    if (/^[a-z]$/i.test(toks[i])) cmd = toks[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === 'Z') { out.push(['Z']); x = sx; y = sy; lc = lq = null; cmd = ''; continue; }
    if (!isNum()) { cmd = ''; continue; }
    if (C === 'M') { x = (rel ? x : 0) + n(); y = (rel ? y : 0) + n(); sx = x; sy = y; out.push(['M', x, y]); cmd = rel ? 'l' : 'L'; lc = lq = null; }
    else if (C === 'L') { x = (rel ? x : 0) + n(); y = (rel ? y : 0) + n(); out.push(['L', x, y]); lc = lq = null; }
    else if (C === 'H') { x = (rel ? x : 0) + n(); out.push(['L', x, y]); lc = lq = null; }
    else if (C === 'V') { y = (rel ? y : 0) + n(); out.push(['L', x, y]); lc = lq = null; }
    else if (C === 'C' || C === 'S') {
      let x1, y1;
      if (C === 'C') { x1 = (rel ? x : 0) + n(); y1 = (rel ? y : 0) + n(); } else { x1 = lc ? 2 * x - lc[0] : x; y1 = lc ? 2 * y - lc[1] : y; }
      const x2 = (rel ? x : 0) + n(), y2 = (rel ? y : 0) + n(), ex = (rel ? x : 0) + n(), ey = (rel ? y : 0) + n();
      out.push(['C', x1, y1, x2, y2, ex, ey]); lc = [x2, y2]; lq = null; x = ex; y = ey;
    } else if (C === 'Q' || C === 'T') {
      let qx, qy;
      if (C === 'Q') { qx = (rel ? x : 0) + n(); qy = (rel ? y : 0) + n(); } else { qx = lq ? 2 * x - lq[0] : x; qy = lq ? 2 * y - lq[1] : y; }
      const ex = (rel ? x : 0) + n(), ey = (rel ? y : 0) + n();
      out.push(['C', x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), ex + 2 / 3 * (qx - ex), ey + 2 / 3 * (qy - ey), ex, ey]); lq = [qx, qy]; lc = null; x = ex; y = ey;
    } else if (C === 'A') {
      const rx = Math.abs(n()), ry = Math.abs(n()), rot = n(), large = n(), sweep = n(), ex = (rel ? x : 0) + n(), ey = (rel ? y : 0) + n();
      arcToCurves(x, y, rx, ry, rot, large, sweep, ex, ey).forEach(c => out.push(c)); x = ex; y = ey; lc = lq = null;
    } else i++;
  }
  return out;
}
/** SVG elliptical arc → cubic curves (SVG implementation notes, F.6). */
function arcToCurves(x1, y1, rx, ry, phiDeg, fa, fs, x2, y2) {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [['L', x2, y2]];
  const phi = phiDeg * Math.PI / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
  const lam = x1p ** 2 / rx ** 2 + y1p ** 2 / ry ** 2; if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const sgn = fa === fs ? -1 : 1, num = rx ** 2 * ry ** 2 - rx ** 2 * y1p ** 2 - ry ** 2 * x1p ** 2, den = rx ** 2 * y1p ** 2 + ry ** 2 * x1p ** 2;
  const co = sgn * Math.sqrt(Math.max(0, num / den)), cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry); let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
  const segs = Math.ceil(Math.abs(dt) / (Math.PI / 2)), d = dt / segs, k = 4 / 3 * Math.tan(d / 4), out = [];
  const P = (t) => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
  const D = (t) => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
  for (let s = 0; s < segs; s++) {
    const a = t1 + s * d, b = a + d, [ax, ay] = P(a), [bx, by] = P(b), [dax, day] = D(a), [dbx, dby] = D(b);
    out.push(['C', ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, bx, by]);
  }
  out[out.length - 1][5] = x2; out[out.length - 1][6] = y2;
  return out;
}

// ── styles ──
const INHERIT = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'fill-opacity', 'stroke-opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline', 'color', 'visibility'];
function styleOf(node, parent) {
  const st = { ...parent }, a = { ...node.attrs };
  for (const part of String(a.style || '').split(';')) { const [k, ...v] = part.split(':'); if (k && v.length) a[k.trim()] = v.join(':').trim(); }
  for (const k of INHERIT) if (a[k] !== undefined && a[k] !== 'inherit') st[k] = a[k];
  st.opacity = (parent.opacity ?? 1) * (a.opacity !== undefined ? Number(a.opacity) : 1);
  st.display = a.display;
  return st;
}
function paint(ctx, value, st, alpha) {
  let v = String(value ?? '').trim();
  if (!v || v === 'none' || v === 'transparent') return null;
  if (v === 'currentColor') v = st.color || '#000000';
  if (/^url\(/.test(v)) v = '#808080';
  const c = ctx._color ? ctx._color(v) : null;
  if (c) { const r = parseInt(c.hex.slice(1, 3), 16), g = parseInt(c.hex.slice(3, 5), 16), b = parseInt(c.hex.slice(5, 7), 16); return `rgba(${r},${g},${b},${+(c.a * alpha).toFixed(4)})`; }
  return v;
}
const len = (v, fallback) => { const x = Number.parseFloat(v); return Number.isFinite(x) ? x : fallback; };

/** Replay an SVG onto ctx (in SVG user units). Returns false (nothing drawn) when it holds pictures. */
export function replaySvg(ctx, text) {
  const root = parseXml(text), svg = root.children.find(c => typeof c === 'object' && c.tag === 'svg');
  if (!svg) return false;
  if (/<image\b|<foreignObject\b/i.test(text)) return false;
  const vb = nums(svg.attrs.viewBox);
  ctx.save();
  if (vb.length === 4) ctx.translate(-vb[0], -vb[1]);
  walkNode(ctx, svg, { fill: '#000000', stroke: 'none', 'stroke-width': '1', 'font-size': '16', 'font-family': 'Arial', opacity: 1 });
  ctx.restore();
  return true;
}
function walkNode(ctx, node, parentSt) {
  for (const ch of node.children) {
    if (typeof ch !== 'object') continue;
    if (/^(defs|clipPath|mask|title|desc|style|metadata|marker|pattern|linearGradient|radialGradient|symbol|script)$/.test(ch.tag)) continue;
    const st = styleOf(ch, parentSt);
    if (st.display === 'none' || st.visibility === 'hidden') continue;
    ctx.save();
    if (ch.attrs.transform) { const [a, b, c, d, e, f] = parseTransform(ch.attrs.transform); ctx.transform(a, b, c, d, e, f); }
    if (ch.tag === 'g' || ch.tag === 'svg' || ch.tag === 'a') walkNode(ctx, ch, st);
    else if (ch.tag === 'text') drawText(ctx, ch, st);
    else drawShape(ctx, ch, st);
    ctx.restore();
  }
}
function setStroke(ctx, st) {
  const s = paint(ctx, st.stroke, st, st.opacity * (st['stroke-opacity'] !== undefined ? Number(st['stroke-opacity']) : 1)); if (!s) return false;
  ctx.strokeStyle = s; ctx.lineWidth = len(st['stroke-width'], 1); ctx.lineCap = st['stroke-linecap'] || 'butt'; ctx.lineJoin = st['stroke-linejoin'] || 'miter';
  const dash = st['stroke-dasharray'] && st['stroke-dasharray'] !== 'none' ? nums(st['stroke-dasharray']) : [];
  ctx.setLineDash(dash.length % 2 ? [...dash, ...dash] : dash);
  return true;
}
function drawShape(ctx, n, st) {
  const A = n.attrs, P = k => len(A[k], 0);
  let cmds = null;
  if (n.tag === 'path') cmds = parsePath(A.d);
  else if (n.tag === 'line') cmds = [['M', P('x1'), P('y1')], ['L', P('x2'), P('y2')]];
  else if (n.tag === 'polyline' || n.tag === 'polygon') { const v = nums(A.points); cmds = []; for (let i = 0; i + 1 < v.length; i += 2) cmds.push([i ? 'L' : 'M', v[i], v[i + 1]]); if (n.tag === 'polygon' && cmds.length) cmds.push(['Z']); }
  else if (n.tag === 'rect') { const x = P('x'), y = P('y'), w = P('width'), h = P('height'); if (w <= 0 || h <= 0) return; cmds = [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']]; }
  else if (n.tag === 'circle' || n.tag === 'ellipse') {
    const cx = P('cx'), cy = P('cy'), rx = n.tag === 'circle' ? P('r') : P('rx'), ry = n.tag === 'circle' ? P('r') : P('ry'); if (rx <= 0 || ry <= 0) return;
    cmds = [['M', cx + rx, cy], ...arcToCurves(cx + rx, cy, rx, ry, 0, 0, 1, cx - rx, cy), ...arcToCurves(cx - rx, cy, rx, ry, 0, 0, 1, cx + rx, cy), ['Z']];
  }
  if (!cmds?.length) return;
  const build = () => { ctx.beginPath(); for (const c of cmds) { if (c[0] === 'M') ctx.moveTo(c[1], c[2]); else if (c[0] === 'L') ctx.lineTo(c[1], c[2]); else if (c[0] === 'C') ctx.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]); else ctx.closePath(); } };
  const fill = n.tag === 'line' ? null : paint(ctx, st.fill, st, st.opacity * (st['fill-opacity'] !== undefined ? Number(st['fill-opacity']) : 1));
  if (fill) { build(); ctx.fillStyle = fill; ctx.fill(); }
  if (setStroke(ctx, st)) { build(); ctx.stroke(); }
}
function fontOf(st, size) {
  const w = st['font-weight'] && st['font-weight'] !== 'normal' ? `${st['font-weight']} ` : '', i = st['font-style'] === 'italic' ? 'italic ' : '';
  return `${i}${w}${+size.toFixed(3)}px ${st['font-family'] || 'Arial'}`;
}
/** Text with tspans: runs placed one after another; x/y/dx/dy and baseline-shift move them; text-anchor applies to the line. */
function drawText(ctx, n, st) {
  const runs = []; let x = len(nums(n.attrs.x)[0], 0), y = len(nums(n.attrs.y)[0], 0);
  x += len(nums(n.attrs.dx)[0], 0); y += len(nums(n.attrs.dy)[0], 0);
  const collect = (node, s, shift) => {
    for (const ch of node.children) {
      if (typeof ch === 'string') { const size = len(s['font-size'], 16); runs.push({ text: ch, st: s, size, x: null, y: null, shift }); continue; }
      if (ch.tag !== 'tspan') continue;
      const s2 = styleOf(ch, s), size = len(s2['font-size'], 16), A = ch.attrs, bs = A['baseline-shift'] || (String(A.style || '').match(/baseline-shift\s*:\s*([^;]+)/) || [])[1];
      let sh = shift; if (bs === 'super') sh = shift - size * 0.4; else if (bs === 'sub') sh = shift + size * 0.25; else if (bs && Number.isFinite(Number.parseFloat(bs))) sh = shift - Number.parseFloat(bs);
      const mark = { x: A.x !== undefined ? nums(A.x)[0] : null, y: A.y !== undefined ? nums(A.y)[0] : null, dx: len(nums(A.dx)[0], 0), dy: len(nums(A.dy)[0], 0) };
      runs.push({ mark }); collect(ch, s2, sh); runs.push({ end: true, dy: mark.dy, yWas: mark.y });
    }
  };
  collect(n, st, 0);
  // place the runs
  let cx = x, cy = y; const placed = [];
  for (const r of runs) {
    if (r.mark) { if (r.mark.x !== null) cx = r.mark.x; if (r.mark.y !== null) cy = r.mark.y; cx += r.mark.dx; cy += r.mark.dy; continue; }
    if (r.end) continue;
    ctx.font = fontOf(r.st, r.size); const w = ctx.measureText(r.text).width;
    placed.push({ ...r, x: cx, y: cy + r.shift, w }); cx += w;
  }
  if (!placed.length) return;
  const anchor = st['text-anchor'], total = placed[placed.length - 1].x + placed[placed.length - 1].w - placed[0].x;
  const off = anchor === 'middle' ? -total / 2 : anchor === 'end' ? -total : 0;
  const base = st['dominant-baseline'], bl = base === 'middle' || base === 'central' ? 'middle' : base === 'hanging' || base === 'text-before-edge' ? 'top' : 'alphabetic';
  for (const r of placed) {
    const fill = paint(ctx, r.st.fill, r.st, r.st.opacity * (r.st['fill-opacity'] !== undefined ? Number(r.st['fill-opacity']) : 1)); if (!fill || !r.text.trim()) continue;
    ctx.font = fontOf(r.st, r.size); ctx.fillStyle = fill; ctx.textAlign = 'left'; ctx.textBaseline = bl;
    ctx.fillText(r.text.replace(/\s+/g, ' '), r.x + off, r.y);
  }
}

/** Text of an SVG stored as a data URL (base64 or plain). */
export function svgTextOf(dataUrl) {
  const m = /^data:image\/svg\+xml(;charset=[^;,]+)?(;base64)?,(.*)$/s.exec(String(dataUrl || ''));
  if (!m) return null;
  if (!m[2]) return decodeURIComponent(m[3]);
  const bin = typeof atob === 'function' ? atob(m[3]) : globalThis.Buffer.from(m[3], 'base64').toString('binary');
  return decodeURIComponent(escape(bin));
}
/** Size of an SVG in user units: [vbX, vbY, w, h]. */
export function svgBox(text) {
  const head = /<svg\b[^>]*>/i.exec(text)?.[0] || '', vb = nums(/viewBox\s*=\s*["']([^"']*)/i.exec(head)?.[1]);
  if (vb.length === 4) return vb;
  return [0, 0, Number.parseFloat(/\swidth\s*=\s*["']([\d.]+)/i.exec(head)?.[1]) || 0, Number.parseFloat(/\sheight\s*=\s*["']([\d.]+)/i.exec(head)?.[1]) || 0];
}
