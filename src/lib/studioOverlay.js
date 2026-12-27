// ─────────────────────────────────────────────────────────────────────────────
// Structure Image Studio — 2D overlay (labels, measurements, notes, axis triad,
// scale bar, colour bar). Drawn the same way on screen and into exported images:
// all sizes are relative to a 1000-px-wide frame, so a figure looks identical
// at any resolution.
// ─────────────────────────────────────────────────────────────────────────────

import { COLOUR_MAPS } from './studioModel.js';
import { figureFont } from './figureStyle.js';
import { drawElementKey } from './elementKey.js';
import { drawGroupLegend } from './highlightGroups.js';

/** Fonts offered for figure text (the shared figure font list). Bookman and Calibri fall back to a close match if not installed. */
export const STUDIO_FONTS = {
  arial: { label: 'Arial / Helvetica', stack: figureFont('Arial').stack },
  times: { label: 'Times New Roman', stack: figureFont('Times New Roman').stack },
  bookman: { label: 'Bookman Old Style', stack: figureFont('Bookman Old Style').stack },
  calibri: { label: 'Calibri', stack: figureFont('Calibri').stack },
  inter: { label: 'Inter', stack: figureFont('Inter').stack },
};
export const fontStack = key => (STUDIO_FONTS[key] || STUDIO_FONTS.arial).stack;

/**
 * ctx: CanvasRenderingContext2D. rect: {x,y,w,h} frame in canvas px.
 * o: { project(p)->{x,y}, text:{size,colour,bold}, labels, measures, notes, triad, scaleBar, colourBar, darkBackground }
 */
export function drawOverlay(ctx, rect, o) {
  const s = rect.w / 1000;
  const halo = o.darkBackground ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.9)';
  ctx.save();
  ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
  const FONT = fontStack(o.text?.font);
  const font = (px, bold) => `${bold ? 'bold ' : ''}${Math.max(1, px * s).toFixed(2)}px ${FONT}`;
  const text = (str, x, y, size, colour, align = 'left', bold = false, baseline = 'middle') => {
    ctx.font = font(size, bold); ctx.textAlign = align; ctx.textBaseline = baseline;
    ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(1, 3.2 * s); ctx.strokeStyle = halo; ctx.strokeText(str, x, y);
    ctx.fillStyle = colour; ctx.fillText(str, x, y);
  };
  const T = o.text || { size: 14, colour: '#111111', bold: false };

  // Measurements
  (o.measures || []).forEach(m => {
    const pts = m.points.map(o.project);
    ctx.save();
    ctx.setLineDash([6 * s, 4 * s]); ctx.lineWidth = Math.max(1, 1.6 * s); ctx.strokeStyle = m.colour || T.colour;
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    ctx.restore();
    const at = pts.length === 3 ? pts[1] : { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    text(m.text, at.x + 6 * s, at.y - 10 * s, T.size * 0.9, m.colour || T.colour, 'left', T.bold);
  });

  // Atom labels
  (o.labels || []).forEach(l => {
    const p = o.project(l.pos);
    text(l.text, p.x + (l.dx || 0) * s, p.y + (l.dy || 0) * s, l.size || T.size, l.colour || T.colour, 'center', T.bold);
  });

  // Free notes (positions as fractions of the frame)
  (o.notes || []).forEach(n => {
    text(n.text, rect.x + n.x * rect.w, rect.y + n.y * rect.h, n.size || T.size * 1.2, n.colour || T.colour, n.align || 'left', n.bold ?? T.bold);
  });

  // Element key: ball + symbol boxes (dragged anywhere; positions are fractions of the frame)
  let keyHits = [];
  if (o.elementKey?.items?.length) keyHits = drawElementKey(ctx, rect, o.elementKey, { ...o.elementKey.env, fontStack: FONT, textColour: T.colour, darkBackground: o.darkBackground });

  // Legend of the highlight groups
  let legendBox = null;
  if (o.groupLegend?.entries.length) {
    const L = o.groupLegend;
    legendBox = drawGroupLegend(ctx, rect, L, { ...L.env, fontStack: FONT, text: (str, x, y) => text(str, x, y, L.textSize || 16, T.colour, 'left', L.bold) });
  }

  // Axis triad
  if (o.triad) {
    const size = 55 * (o.triad.size || 1) * s, pad = 22 * s + size;
    const cx = o.triad.corner?.includes('r') ? rect.x + rect.w - pad : rect.x + pad;
    const cy = o.triad.corner?.includes('t') ? rect.y + pad : rect.y + rect.h - pad;
    o.triad.axes.forEach(ax => {
      const len = Math.hypot(ax.dx, ax.dy); if (len < 1e-6) return;
      const ex = cx + ax.dx * size, ey = cy - ax.dy * size;
      ctx.strokeStyle = ax.colour; ctx.fillStyle = ax.colour; ctx.lineWidth = Math.max(1.2, 3 * s); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ex, ey); ctx.stroke();
      const ang = Math.atan2(ey - cy, ex - cx), hl = 9 * s;
      ctx.beginPath(); ctx.moveTo(ex + Math.cos(ang) * hl * 0.4, ey + Math.sin(ang) * hl * 0.4);
      ctx.lineTo(ex - Math.cos(ang - 0.45) * hl, ey - Math.sin(ang - 0.45) * hl); ctx.lineTo(ex - Math.cos(ang + 0.45) * hl, ey - Math.sin(ang + 0.45) * hl); ctx.closePath(); ctx.fill();
      const lx = ex + (ax.dx / len) * 13 * s, ly = ey - (ax.dy / len) * 13 * s;
      text(ax.label, lx, ly, 15 * (o.triad.size || 1), ax.colour, 'center', true);
    });
  }

  // Scale bar (bottom right)
  if (o.scaleBar && o.scaleBar.pxPerA > 0) {
    const len = o.scaleBar.length * o.scaleBar.pxPerA, x1 = rect.x + rect.w - 30 * s, x0 = x1 - len, y = rect.y + rect.h - 30 * s;
    ctx.strokeStyle = T.colour; ctx.lineWidth = Math.max(1.5, 4 * s); ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    text(`${o.scaleBar.length} Å`, (x0 + x1) / 2, y - 10 * s, T.size, T.colour, 'center', T.bold, 'bottom');
  }

  // Colour bar (right edge)
  if (o.colourBar) {
    const cb = o.colourBar, stops = (COLOUR_MAPS[cb.map] || COLOUR_MAPS.viridis).stops;
    const h = Math.min(rect.h * 0.45, 260 * s), w = 16 * s, x = rect.x + rect.w - 70 * s, y = rect.y + 40 * s + (o.scaleBar ? 0 : 0);
    const grad = ctx.createLinearGradient(0, y + h, 0, y);
    stops.forEach((c, i) => grad.addColorStop(i / (stops.length - 1), c));
    ctx.fillStyle = grad; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = T.colour; ctx.lineWidth = Math.max(1, 1.2 * s); ctx.strokeRect(x, y, w, h);
    const fmt = v => (Math.abs(v) >= 100 || Number.isInteger(v) ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));
    text(fmt(cb.max), x + w + 6 * s, y, T.size * 0.85, T.colour, 'left', false);
    text(fmt(cb.min), x + w + 6 * s, y + h, T.size * 0.85, T.colour, 'left', false);
    if (cb.label) text(cb.label, x + w / 2, y - 14 * s, T.size * 0.85, T.colour, 'center', T.bold, 'bottom');
  }
  ctx.restore();
  return { keyHits, legendBox };
}
