// Figure Maker F6: journal presets, the pre-export checks and the export itself (PDF / SVG vector, PNG / TIFF at a
// chosen DPI, transparent or white), plus templates. Checks and presets are plain data so they can be tested.
//
// Journal numbers were taken from each publisher's figure guide (links in `source`); journals change them, so the
// dialog shows the link and says to confirm. "approx" marks numbers from secondary summaries.

import { walk, isImage, isPanel, isPath, isGroup, bounds, croppedPx, panelOrder, CM_PER_PT } from './figureModel.js';
import { confusablePairs, lab, CVD_LABELS } from './figureColour.js';
import { svgFromDataUrl } from './figureLinks.js';

export const JOURNALS = Object.freeze({
  nature: { label: 'Nature family', widths: { single: 8.9, onehalf: 12, onehalf2: 13.6, double: 18.3 }, maxH: 17, text: [5, 7], line: [0.25, 1], dpi: 300,
    source: 'https://research-figure-guide.nature.com/figures/building-and-exporting-figure-panels/', note: 'Text 5–7 pt, panel letters 8 pt bold; lines 0.25–1 pt; max height 17 cm (room for the legend).' },
  acs: { label: 'ACS journals', widths: { single: 8.25, double: 17.78 }, maxH: 23.3, text: [4.5, null], line: [0.25, null], dpi: 300,
    source: 'https://researcher-resources.acs.org/publish/author_guidelines', note: 'Single column 3.25 in, double 7 in; lettering no smaller than 4.5 pt; max depth 9.17 in including the caption.' },
  rsc: { label: 'RSC journals', widths: { single: 8.3, double: 17.1 }, maxH: 23.3, text: [7, null], line: [0.5, null], dpi: 600,
    source: 'https://www.rsc.org/journals-books-databases/author-and-reviewer-hub/authors-information/prepare-and-format/figures-graphics-images', note: 'Single 8.3 cm, double 17.1 cm, max 23.3 cm long; labels Arial/Helvetica 7 pt; bond width 0.5 pt; photographs ≥ 600 dpi.' },
  elsevier: { label: 'Elsevier', widths: { single: 9, onehalf: 14, double: 19 }, maxH: 24, text: [7, null], line: [0.25, null], dpi: 300,
    source: 'https://www.elsevier.com/about/policies-and-standards/author/artwork-and-media-instructions/artwork-sizing', note: 'About 90 / 140 / 190 mm; text 7 pt (6 pt for sub/superscripts); lines ≥ 0.25 pt; 300 dpi photos, 500 combination, 1000 line art.' },
  wiley: { label: 'Wiley (Adv. Mater., AFM…) · approx', widths: { single: 8.5, double: 17.8 }, maxH: 23, text: [6, null], line: [0.25, null], dpi: 300,
    source: 'https://advanced.onlinelibrary.wiley.com/hub/journal/15214095/author-guidelines', note: 'Approximate (8.5 / 17.8 cm); confirm in the journal’s current author guidelines.' },
  science: { label: 'Science (AAAS) · approx', widths: { single: 5.7, onehalf: 12.1, double: 18.4 }, maxH: 22, text: [6, null], line: [0.25, null], dpi: 300,
    source: 'https://www.science.org/content/page/instructions-preparing-initial-manuscript', note: 'Approximate (5.7 / 12.1 / 18.4 cm); confirm in the current Science instructions.' },
  none: { label: 'No journal (general checks only)', widths: {}, maxH: null, text: [5, null], line: [0.25, null], dpi: 300, source: '', note: 'Common minimums: text ≥ 5 pt, lines ≥ 0.25 pt, photos ≥ 300 dpi.' },
});
export const JOURNAL_FONTS = ['Arial', 'Helvetica', 'Times New Roman', 'Times', 'Symbol', 'Courier', 'Courier New'];
const WIDTH_NAMES = { single: 'single column', onehalf: '1.5 column', onehalf2: '1.5 column', double: 'double column' };

/** Text sizes (pt) an object shows, with what they are. */
function textSizes(o, doc) {
  const out = [];
  if (o.type === 'text' && String(o.text || '').trim()) out.push(Number(o.size) || 10);
  if (o.type === 'scalebar' && o.label !== 'none') out.push(Number(o.size) || 8);
  if (o.type === 'sci' && o.params && String(o.params.label ?? o.params.top ?? o.params.bottom ?? '').trim()) out.push(Number(o.params.size) || 8);
  if (isPanel(o) && o.caption) out.push(Number(doc.letters?.captionSize) || 8);
  if (o.type === 'table' && String(o.cells || '').trim()) out.push(Number(o.size) || 8);
  return out;
}
/** Line widths (pt) an object draws. */
function lineWidths(o) {
  if (o.type === 'text' || isGroup(o) || isImage(o) || o.type === 'scalebar' || o.type === 'struct') return [];
  if (isPanel(o)) return o.stroke && o.stroke !== 'none' ? [Number(o.width) || 0] : [];
  const stroked = isPath(o) || o.type === 'sci' || o.type === 'zoombox' || (o.stroke && o.stroke !== 'none');
  return stroked && o.stroke !== 'none' && !o.hidden ? [Number(o.width) || 0] : [];
}

/**
 * Checks before export. Returns [{ level: 'ok' | 'warn' | 'error' | 'info', id, text, ids?, fix? }].
 * fix: { kind: 'width', value } for a one-click page-width change.
 */
export function checkFigure(doc, journalId = 'none', measure) {
  const J = JOURNALS[journalId] || JOURNALS.none, out = [], all = [...walk(doc.objects)].filter(o => !o.hidden);
  const push = (level, id, text, extra = {}) => out.push({ level, id, text, ...extra });
  // page width / height
  const W = doc.page.w, H = doc.page.h, widths = Object.entries(J.widths);
  if (widths.length) {
    const near = widths.map(([k, v]) => [k, v, Math.abs(v - W)]).sort((a, b) => a[2] - b[2])[0];
    if (near[2] <= 0.15) push('ok', 'width', `Width ${W} cm matches the ${WIDTH_NAMES[near[0]]} (${near[1]} cm).`);
    else push('warn', 'width', `Width ${W} cm is not a ${J.label.replace(' · approx', '')} width (${widths.filter(([k]) => k !== 'onehalf2').map(([k, v]) => `${WIDTH_NAMES[k]} ${v}${k === 'onehalf' && J.widths.onehalf2 ? `–${J.widths.onehalf2}` : ''} cm`).join(', ')}). The journal will scale it, and text and lines with it.`, { fix: { kind: 'width', value: near[1], label: `Use ${near[1]} cm` } });
  }
  if (J.maxH) push(H <= J.maxH + 0.05 ? 'ok' : 'warn', 'height', H <= J.maxH + 0.05 ? `Height ${H} cm is within ${J.maxH} cm.` : `Height ${H} cm is more than ${J.maxH} cm.`);
  // text
  const texts = [], big = [];
  if (doc.letters?.show !== false && panelOrder(doc).length) { const s = Number(doc.letters?.size) || 10; if (s < J.text[0]) texts.push(['panel letters', s, null]); }
  for (const o of all) for (const s of textSizes(o, doc)) { if (s < J.text[0] - 1e-6) texts.push([o.name || o.type, s, o.id]); if (J.text[1] && s > J.text[1] + 1e-6 && o.type === 'text') big.push(o.id); }
  if (texts.length) push('warn', 'text', `${texts.length} text item${texts.length === 1 ? ' is' : 's are'} smaller than ${J.text[0]} pt (smallest ${Math.min(...texts.map(t => t[1]))} pt).`, { ids: texts.map(t => t[2]).filter(Boolean) });
  else push('ok', 'text', `All text is at least ${J.text[0]} pt.`);
  if (big.length) push('info', 'text-big', `${big.length} text item${big.length === 1 ? ' is' : 's are'} larger than ${J.text[1]} pt (this journal’s guide sets ${J.text[0]}–${J.text[1]} pt for labels).`, { ids: big });
  // lines
  const thin = all.filter(o => lineWidths(o).some(w => w > 0 && w < J.line[0] - 1e-6));
  if (thin.length) push('warn', 'lines', `${thin.length} line${thin.length === 1 ? ' is' : 's are'} thinner than ${J.line[0]} pt and may vanish in print.`, { ids: thin.map(o => o.id) });
  else push('ok', 'lines', `All lines are at least ${J.line[0]} pt.`);
  // pictures
  const lowRes = [], scaled = [], missing = [];
  for (const o of all.filter(isImage)) {
    const a = doc.assets?.[o.asset]; if (!a) { missing.push(o.id); continue; }
    if (a.mime === 'image/svg+xml') { if (o.trueW && o.w < o.trueW * 0.9) scaled.push([o, o.w / o.trueW]); continue; }
    const dpi = croppedPx(doc, o).w / (o.w / 2.54); if (dpi < J.dpi - 0.5) lowRes.push([o, dpi]);
  }
  if (missing.length) push('error', 'missing', `${missing.length} picture${missing.length === 1 ? ' has' : 's have'} no picture data (replace ${missing.length === 1 ? 'it' : 'them'}).`, { ids: missing });
  if (lowRes.length) push('warn', 'dpi', `${lowRes.length} picture${lowRes.length === 1 ? ' is' : 's are'} below ${J.dpi} dpi at ${lowRes.length === 1 ? 'its' : 'their'} size (${lowRes.map(([o, d]) => `“${o.name}” ${Math.round(d)} dpi`).join(', ')}). Make ${lowRes.length === 1 ? 'it' : 'them'} smaller or use a larger original.`, { ids: lowRes.map(([o]) => o.id) });
  else if (all.some(isImage)) push('ok', 'dpi', `Photos and pictures are at least ${J.dpi} dpi at their size.`);
  if (scaled.length) push('warn', 'scaled', `${scaled.length} graph${scaled.length === 1 ? ' was' : 's were'} shrunk (${scaled.map(([o, k]) => `“${o.name}” to ${Math.round(k * 100)} %`).join(', ')}): the text inside is smaller than set in its tool (an 8 pt label is now ${(8 * Math.min(...scaled.map(s => s[1]))).toFixed(1)} pt).`, { ids: scaled.map(([o]) => o.id) });
  // outside the page
  const outside = doc.objects.filter(o => !o.hidden && !isPanel(o)).filter(o => { const b = bounds(o, measure); return b.x < -0.05 || b.y < -0.05 || b.x + b.w > W + 0.05 || b.y + b.h > H + 0.05; });
  if (outside.length) push('warn', 'outside', `${outside.length} object${outside.length === 1 ? ' is' : 's are'} partly outside the page and will be cut off.`, { ids: outside.map(o => o.id) });
  // colours that people with colour-vision deficiency may not tell apart (shapes, text and vector graphs)
  const pairs = confusablePairs(figureColours(doc));
  if (pairs.length) push('warn', 'cvd', `${pairs.length} colour pair${pairs.length === 1 ? '' : 's'} may look alike with colour-vision deficiency: ${pairs.slice(0, 3).map(p => `${p.a} / ${p.b} (${CVD_LABELS[p.type].split(' (')[0]})`).join('; ')}${pairs.length > 3 ? '…' : ''}. Add line styles, markers or labels, or use a colour-blind-safe palette; Style › Colour vision shows the figure as seen.`, { pairs });
  else push('ok', 'cvd', 'No colour pairs that look alike with colour-vision deficiency.');
  // fonts
  const fonts = new Set([doc.font || 'Arial', ...all.filter(o => o.type === 'text' && o.font).map(o => o.font)]);
  const odd = [...fonts].filter(f => !JOURNAL_FONTS.includes(f));
  if (odd.length) push('warn', 'fonts', `Font${odd.length === 1 ? '' : 's'} ${odd.join(', ')}: journals ask for Arial, Helvetica, Times or Symbol. PDF export uses Helvetica/Times in place of other fonts; SVG keeps the name.`);
  else push('ok', 'fonts', `Fonts: ${[...fonts].join(', ')}.`);
  return out;
}

/** Coloured (not grey) colours used in the figure: shapes, text, tables, building blocks and vector graphs. */
export function figureColours(doc) {
  const out = new Set(), add = c => { const v = String(c || '').toLowerCase(); if (/^#[0-9a-f]{6}$/.test(v)) { const L = lab(v); if (Math.hypot(L[1], L[2]) >= 12) out.add(v); } };
  const skip = new Set();   // ordered colour scales (heatmaps) are meant to vary smoothly: not checked pair by pair
  for (const o of walk(doc.objects)) if (o.cvdOk) for (const c of walk([o])) skip.add(c);
  for (const o of walk(doc.objects)) {
    if (o.hidden || skip.has(o)) continue;
    ['stroke', 'fill', 'color'].forEach(k => add(o[k]));
    if (o.type === 'sci') Object.values(o.params || {}).forEach(add);
    if (isImage(o) && doc.assets?.[o.asset]?.mime === 'image/svg+xml') {
      const t = svgFromDataUrl(doc.assets[o.asset].data) || '';
      for (const m of t.matchAll(/(?:fill|stroke|color)\s*[:=]\s*["']?(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g)) add(m[1].length === 4 ? `#${[...m[1].slice(1)].map(c => c + c).join('')}` : m[1]);
    }
  }
  return [...out];
}

/** Pixels for a page at a DPI. */
export const pagePixels = (doc, dpi) => ({ w: Math.max(1, Math.round(doc.page.w / 2.54 * dpi)), h: Math.max(1, Math.round(doc.page.h / 2.54 * dpi)) });
export const MAX_PIXELS = 64e6;

// ── templates (layout without pictures) ─────────────────────────────────────────────────────────────────────
/** A copy of the document that keeps page, panels, letters, text and drawings but no pictures. */
export function templateOf(doc) {
  const keep = o => !isImage(o) && o.type !== 'scalebar' && o.type !== 'zoombox';
  const strip = list => list.filter(keep).map(o => (isGroup(o) ? { ...o, children: strip(o.children || []) } : o));
  const t = JSON.parse(JSON.stringify({ ...doc, assets: {}, objects: strip(doc.objects) }));
  delete t.savedAt; return t;
}
/** Starting pages for New: each journal's widths (height chosen to look like a typical figure). */
export function journalPages() {
  const out = [];
  for (const [id, J] of Object.entries(JOURNALS)) for (const [k, w] of Object.entries(J.widths)) {
    if (k === 'onehalf2') continue;
    out.push({ id: `${id}:${k}`, journal: id, label: `${J.label.replace(' · approx', '')} — ${WIDTH_NAMES[k]} (${w} cm)`, w, h: +(k === 'single' ? w * 0.75 : w * 0.6).toFixed(2) });
  }
  return out;
}
void CM_PER_PT;
