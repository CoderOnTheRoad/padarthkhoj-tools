// ─────────────────────────────────────────────────────────────────────────────
// Element key: a ball and its symbol per element, each a separate box that can be
// dragged anywhere on the picture. Shared, DOM-free drawing so other tools
// (Bader, PDOS, Figure Maker, pathways) can reuse it.
//
// Sizes are in "frame units" (a 1000-unit-wide frame, like the Image Studio overlay),
// positions are fractions of the frame, so the key looks the same at any export size.
// The balls follow the material: finish (glossy / matte / flat) and outline.
// ─────────────────────────────────────────────────────────────────────────────

export const KEY_LAYOUTS = { row: 'Horizontal row', column: 'Vertical column' };
export const KEY_CORNERS = { tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' };
export const KEY_TEXT_POS = { right: 'Right of the ball', left: 'Left of the ball', below: 'Below the ball', inside: 'Inside the ball' };

export function defaultKeyStyle() {
  return { layout: 'row', corner: 'tl', textPos: 'right', textSize: 16, textColour: '', bold: true, ballScale: 1, gap: 1 };
}
export function keyItem(el, extra = {}) {
  return { el, text: el, x: 0.05, y: 0.08, size: null, autoSize: null, colour: '', textColour: '', textSize: null, bold: null, textPos: '', ...extra };
}

/** Elements in the order they first appear. */
export function keyElements(elements) { return [...new Set(elements.filter(Boolean))]; }

/** Ball radius in frame units from the atom's radius in Å and the picture's scale (px per Å, frame width px). */
export function autoBallSize(radiusA, pxPerA, frameWidthPx) {
  if (!(radiusA > 0) || !(pxPerA > 0) || !(frameWidthPx > 0)) return 14;
  return Math.max(6, Math.min(45, radiusA * pxPerA * 1000 / frameWidthPx));
}

const textWidth = (text, size) => String(text).length * size * 0.6;

/** Size of one box in frame units: ball radius r, text placement. */
export function itemBox(item, style, r) {
  const pos = item.textPos || style.textPos, size = item.textSize || style.textSize, w = textWidth(item.text, size), pad = 0.45 * size;
  if (pos === 'inside') return { w: 2 * r, h: 2 * r };
  if (pos === 'below') return { w: Math.max(2 * r, w), h: 2 * r + pad + size };
  return { w: 2 * r + pad + w, h: Math.max(2 * r, size) };
}

/**
 * Put the boxes in a tidy row or column in a corner. aspect = frame width / height; radius(item) → ball radius (frame units).
 * Positions are the ball centres as fractions of the frame.
 */
export function arrangeKey(items, style, aspect, radius) {
  const W = 1000, H = 1000 / (aspect || 1), margin = 28, gap = 14 * (style.gap || 1);
  const boxes = items.map(it => ({ it, r: radius(it), b: itemBox(it, style, radius(it)) }));
  const total = style.layout === 'column' ? boxes.reduce((s, x) => s + x.b.h, 0) + gap * Math.max(0, boxes.length - 1) : boxes.reduce((s, x) => s + x.b.w, 0) + gap * Math.max(0, boxes.length - 1);
  const across = style.layout === 'column' ? Math.max(0, ...boxes.map(x => x.b.w)) : Math.max(0, ...boxes.map(x => x.b.h));
  const right = String(style.corner).includes('r'), bottom = String(style.corner).includes('b'), maxR = Math.max(0, ...boxes.map(x => x.r));
  let cursor = 0;
  boxes.forEach(({ it, r, b }) => {
    const pos = it.textPos || style.textPos;
    // left edge / top edge of this box
    let x0, y0;
    if (style.layout === 'column') { x0 = right ? W - margin - across : margin; y0 = bottom ? H - margin - total + cursor : margin + cursor; cursor += b.h + gap; }
    else { x0 = right ? W - margin - total + cursor : margin + cursor; y0 = bottom ? H - margin - across : margin; cursor += b.w + gap; }
    let cx, cy;
    if (style.layout === 'column') {   // balls on one vertical line
      cx = pos === 'left' ? x0 + across - maxR : pos === 'below' || pos === 'inside' ? x0 + across / 2 : x0 + maxR;
      cy = pos === 'below' ? y0 + r : y0 + b.h / 2;
    } else {                            // balls on one horizontal line
      cx = pos === 'left' ? x0 + b.w - r : pos === 'below' || pos === 'inside' ? x0 + b.w / 2 : x0 + r;
      cy = pos === 'below' ? y0 + maxR : y0 + across / 2;
    }
    it.x = +(cx / W).toFixed(4); it.y = +(cy / H).toFixed(4);
  });
  return items;
}

function shade(hex, f) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return hex;
  const n = parseInt(m[1], 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; } else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}
export const isDarkColour = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) return false; const n = parseInt(m[1], 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) < 140; };

/** One ball in the look of the 3D atoms: glossy (highlight + shading), matte (soft shading) or flat (cartoon, two tones); optional outline. */
export function drawBall(ctx, x, y, r, colour, finish = 'glossy', outline = null) {
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  if (finish === 'flat') {
    ctx.fillStyle = colour; ctx.fill();
    ctx.save(); ctx.clip(); ctx.beginPath(); ctx.arc(x - r * 0.28, y - r * 0.28, r * 0.98, 0, Math.PI * 2); ctx.arc(x, y, r * 1.2, 0, Math.PI * 2, true);
    ctx.fillStyle = shade(colour, -0.28); ctx.fill('evenodd'); ctx.restore();
  } else {
    const g = ctx.createRadialGradient(x - r * 0.38, y - r * 0.42, r * 0.05, x, y, r);
    if (finish === 'matte') { g.addColorStop(0, shade(colour, 0.3)); g.addColorStop(0.55, colour); g.addColorStop(1, shade(colour, -0.35)); }
    else { g.addColorStop(0, '#ffffff'); g.addColorStop(0.18, shade(colour, 0.45)); g.addColorStop(0.6, colour); g.addColorStop(1, shade(colour, -0.45)); }
    ctx.fillStyle = g; ctx.fill();
  }
  if (outline?.on) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.lineWidth = Math.max(0.75, outline.width * r * 0.12); ctx.strokeStyle = outline.colour || '#111111'; ctx.stroke(); }
  ctx.restore();
}

/**
 * Draw every box. rect = frame in canvas px. env: { colourOf(el), radiusOf(item) (frame units), finish, outline, fontStack, textColour, darkBackground }.
 * Returns hit boxes in canvas px: [{ i, x0, y0, x1, y1 }].
 */
export function drawElementKey(ctx, rect, key, env) {
  const style = { ...defaultKeyStyle(), ...(key.style || {}) }, s = rect.w / 1000, hits = [];
  (key.items || []).forEach((it, i) => {
    const r = env.radiusOf(it) * s, colour = it.colour || env.colourOf(it.el), pos = it.textPos || style.textPos;
    const size = (it.textSize || style.textSize) * s, bold = it.bold ?? style.bold;
    const cx = rect.x + it.x * rect.w, cy = rect.y + it.y * rect.h;
    drawBall(ctx, cx, cy, r, colour, env.finish, env.outline ? { ...env.outline, width: env.outline.width } : null);
    if (!it.text) { hits.push({ i, x0: cx - r, x1: cx + r, y0: cy - r, y1: cy + r }); return; }
    ctx.save(); ctx.font = `${bold ? 'bold ' : ''}${Math.max(1, size).toFixed(2)}px ${env.fontStack}`; ctx.textBaseline = 'middle';
    const tc = it.textColour || style.textColour || (pos === 'inside' ? (isDarkColour(colour) ? '#ffffff' : '#111111') : env.textColour || '#111111');
    const w = ctx.measureText(it.text).width, pad = 0.45 * size;
    let tx = cx + r + pad, ty = cy; ctx.textAlign = 'left';
    if (pos === 'left') { tx = cx - r - pad; ctx.textAlign = 'right'; }
    if (pos === 'below') { tx = cx; ty = cy + r + pad + size / 2; ctx.textAlign = 'center'; }
    if (pos === 'inside') { tx = cx; ctx.textAlign = 'center'; }
    ctx.fillStyle = tc; ctx.fillText(it.text, tx, ty); ctx.restore();
    const x0 = Math.min(cx - r, pos === 'left' ? tx - w : pos === 'below' || pos === 'inside' ? tx - w / 2 : cx - r);
    const x1 = Math.max(cx + r, pos === 'right' ? tx + w : pos === 'below' || pos === 'inside' ? tx + w / 2 : cx + r);
    const m = 3 * s;   // grab margin, scaled with the picture
    hits.push({ i, x0: x0 - m, x1: x1 + m, y0: Math.min(cy - r, ty - size / 2) - m, y1: Math.max(cy + r, ty + size / 2) + m });
  });
  return hits;
}
