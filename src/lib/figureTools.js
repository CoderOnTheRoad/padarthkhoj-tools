// ─────────────────────────────────────────────────────────────────────────────
// Figure Maker helpers without the page (tested in node): free space for new items, same width / height / size,
// one panel as its own page, the combined caption, and figure-set labels.
// ─────────────────────────────────────────────────────────────────────────────
import { bounds, isPanel, isImage, isGroup, moveObject, scaleObject, panelOrder, panelLetters, estimateText, walk } from './figureModel.js';

const r3 = v => Math.round(v * 1000) / 1000;
const overlaps = (a, b, g = 0) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;

/**
 * Top-left corner of a free w × h spot on the page (no overlap with visible objects; panels count only when they
 * hold something or have a border), scanning rows top → bottom. Returns null when nothing fits.
 */
export function freeSpot(doc, w, h, { measure = estimateText, gap = 0.2, step = 0.25, taken = [] } = {}) {
  const P = doc.page, boxes = [...taken];
  for (const o of doc.objects) {
    if (o.hidden) continue;
    if (isPanel(o)) { if ((o.stroke && o.stroke !== 'none') || (o.fill && o.fill !== 'none')) boxes.push({ x: o.x, y: o.y, w: o.w, h: o.h }); continue; }
    const b = bounds(o, measure); if (b) boxes.push(b);
  }
  if (w > P.w - 2 * gap || h > P.h - 2 * gap) return null;
  for (let y = gap; y + h <= P.h - gap + 1e-9; y += step) for (let x = gap; x + w <= P.w - gap + 1e-9; x += step) {
    const c = { x, y, w, h }; if (!boxes.some(b => overlaps(c, b, gap * 0.5))) return [r3(x), r3(y)];
  }
  return null;
}

/** Keeps its shape when only one side is set (pictures, groups, texts, structures). */
const keepsRatio = o => isImage(o) || isGroup(o) || o.type === 'text' || o.type === 'struct' || o.type === 'sci';
/**
 * Give objects the width / height / size ('w' | 'h' | 'both') of a reference object (the first selected). The
 * top-left corner of each stays. Returns the changed objects.
 */
export function matchSize(objs, ref, mode = 'w', measure = estimateText) {
  const R = bounds(ref, measure), out = [];
  for (const o of objs) {
    if (o === ref || o.locked) continue;
    const b = bounds(o, measure); if (!b || !b.w || !b.h) continue;
    let w = b.w, h = b.h;
    if (mode === 'w') { w = R.w; if (keepsRatio(o)) h = b.h * R.w / b.w; }
    else if (mode === 'h') { h = R.h; if (keepsRatio(o)) w = b.w * R.h / b.h; }
    else { w = R.w; h = R.h; if (keepsRatio(o)) { const k = Math.min(R.w / b.w, R.h / b.h); w = b.w * k; h = b.h * k; } }
    scaleObject(o, b, { x: b.x, y: b.y, w, h }, measure); out.push(o);
  }
  return out;
}

/** The combined caption: "(a) … (b) …" from the panels' captions in reading order, with the figure title first. */
export function combinedCaption(doc, { title = '', style = '(a)' } = {}) {
  const L = panelLetters(doc), parts = [];
  for (const p of panelOrder(doc)) {
    const cap = String(p.caption || '').trim(); if (!cap) continue;
    const raw = String(L?.get(p.id) || '').replace(/[()]/g, ''), letter = style === 'a' ? `${raw}` : style === '(a)' ? `(${raw})` : `${raw})`;
    parts.push(`${raw ? `${letter} ` : ''}${cap.replace(/[.;\s]+$/, '')}`);
  }
  const t = String(title || '').trim();
  return `${t}${t && !/[.!?:]$/.test(t) ? '.' : ''}${t && parts.length ? ' ' : ''}${parts.join('; ')}${parts.length ? '.' : ''}`;
}

/** A copy of the document showing one panel as its own page (everything shifted; panel letter kept). */
export function panelDoc(doc, panel) {
  const d = JSON.parse(JSON.stringify(doc));
  d.objects.forEach(o => moveObject(o, -panel.x, -panel.y));
  d.page = { ...d.page, preset: 'custom', w: r3(panel.w), h: r3(panel.h) };
  d.guides = [];
  return d;
}

/** Labels of a figure set: main figures 1…n, then supplementary S1…Sm. */
export function setLabels(items) {
  let n = 0, s = 0;
  return items.map(it => (it.supp ? `Figure S${++s}` : `Figure ${++n}`));
}
/** Every object of a type (walks groups). */
export const objectsOfType = (doc, type) => [...walk(doc.objects)].filter(o => o.type === type);
