// ─────────────────────────────────────────────────────────────────────────────
// Figure Maker: graphs linked to their tools — source data, fonts inside sent graphs, text sizes.
// DOM-free (tested in node).
// ─────────────────────────────────────────────────────────────────────────────
import { bounds, isImage, isPanel, panelLetters, walk } from './figureModel.js';

// ── SVG pictures (stored as base64 data URLs) ──
export function svgFromDataUrl(data) {
  const m = /^data:image\/svg\+xml(;charset=[^;,]+)?(;base64)?,(.*)$/s.exec(String(data || ''));
  if (!m) return null;
  if (!m[2]) return decodeURIComponent(m[3]);
  const bin = typeof atob === 'function' ? atob(m[3]) : globalThis.Buffer.from(m[3], 'base64').toString('binary');
  return decodeURIComponent(escape(bin));
}
export function svgToDataUrl(text) {
  const bin = unescape(encodeURIComponent(text));
  return `data:image/svg+xml;base64,${typeof btoa === 'function' ? btoa(bin) : globalThis.Buffer.from(bin, 'binary').toString('base64')}`;
}
/** The SVG's own width in its user units (viewBox width, else width attribute). */
export function svgUserWidth(text) {
  const head = /<svg\b[^>]*>/i.exec(text)?.[0] || '';
  const vb = /viewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e+]+)/i.exec(head);
  if (vb) return Number(vb[1]);
  const w = /\swidth\s*=\s*["']([\d.]+)/i.exec(head); return w ? Number(w[1]) : 0;
}

/** Font families and font sizes (user units) used by the text of an SVG. */
export function svgTextStyle(text) {
  const families = new Set(), sizes = [];
  const fam = v => String(v).split(',')[0].replace(/["']/g, '').trim();
  for (const m of String(text).matchAll(/<(text|tspan)\b([^>]*)>/gi)) {
    const attrs = m[2], style = /style\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] || '';
    const f = /font-family\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] || /font-family\s*:\s*([^;]+)/i.exec(style)?.[1];
    const s = /font-size\s*=\s*"([\d.]+)/i.exec(attrs)?.[1] || /font-size\s*:\s*([\d.]+)/i.exec(style)?.[1];
    if (f) families.add(fam(f));
    if (s && m[1].toLowerCase() === 'text') sizes.push(Number(s));
  }
  // an inherited font on <svg> or <g>
  for (const m of String(text).matchAll(/<(svg|g)\b[^>]*font-family\s*=\s*"([^"]*)"/gi)) families.add(fam(m[2]));
  for (const m of String(text).matchAll(/<(svg|g)\b[^>]*font-size\s*=\s*"([\d.]+)/gi)) sizes.push(Number(m[2]));
  return { families: [...families], sizes };
}

/** The same SVG with every font family set to `family` (sizes and positions untouched). */
export function setSvgFont(text, family) {
  const f = String(family).replace(/"/g, '');
  const stack = /times|bookman|georgia|serif/i.test(f) && !/sans/i.test(f) ? `${f}, Times New Roman, serif` : `${f}, Arial, Helvetica, sans-serif`;
  return String(text)
    .replace(/font-family\s*=\s*"[^"]*"/gi, `font-family="${stack.replace(/"/g, "'")}"`)
    .replace(/font-family\s*=\s*'[^']*'/gi, `font-family="${stack.replace(/"/g, "'")}"`)
    .replace(/font-family\s*:\s*[^;"]+/gi, `font-family:${stack.replace(/"/g, "'")}`);
}

/**
 * Text sizes in points of a sent graph as it sits on the page: user-unit size × (true width / user width) × (shown
 * width / true width). trueW in cm (the graph's own width), shownW in cm.
 */
export function graphTextPt(text, trueW, shownW = trueW) {
  const W = svgUserWidth(text); if (!W || !trueW) return [];
  const ptPerUnit = trueW * 72 / 2.54 / W, k = shownW / trueW;
  return svgTextStyle(text).sizes.map(s => +(s * ptPerUnit * k).toFixed(2));
}

/** Linked graphs and pictures of a figure: [{ o, asset, link }]. */
export function linkedItems(doc) {
  return [...walk(doc.objects)].filter(o => isImage(o) && o.link && !o.zoomOf).map(o => ({ o, asset: doc.assets?.[o.asset], link: o.link }));
}

const safe = s => String(s || 'data').replace(/[^\w.\-()]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'data';

/**
 * Source-data files of a figure: every linked graph's numbers (and any object carrying `data`), named by the panel it
 * sits on: "a_DOS_plot_plotted.csv". Returns { files: [{ path, text }], missing: [names], readme }.
 */
export function sourceDataFiles(doc, measure) {
  const letters = panelLetters(doc), panels = doc.objects.filter(p => isPanel(p) && !p.hidden);
  const panelOf = o => { const b = bounds(o, measure), cx = b.x + b.w / 2, cy = b.y + b.h / 2; return [...panels].reverse().find(p => cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h) || null; };
  const files = [], missing = [], rows = [], used = new Set();
  const items = [...walk(doc.objects)].filter(o => !o.zoomOf && ((isImage(o) && o.link) || (Array.isArray(o.data) && o.data.length)));
  for (const o of items) {
    const list = (o.link?.data || o.data || []).filter(d => d && typeof d.text === 'string' && d.text.length);
    const p = panelOf(o), L = p ? String(letters.get(p.id) || '').replace(/[()]/g, '') : '';
    if (!list.length) { missing.push(o.name || o.link?.name || 'graph'); continue; }
    for (const d of list) {
      let path = `${L ? `${L}_` : ''}${safe(d.name)}`; if (!/\.\w{2,4}$/.test(path)) path += '.csv';
      let k = 2; while (used.has(path)) path = path.replace(/(\.\w+)$/, `_${k++}$1`);
      used.add(path); files.push({ path, text: d.text });
      rows.push(`${L ? `(${L})` : '(no panel)'}\t${path}\t${o.name || o.link?.name || ''}\t${o.link?.label || 'Figure Maker'}`);
    }
  }
  const readme = [`Source data — ${doc.name || 'Figure'}`, `Made with Padarthkhoj Tools (Figure Maker), ${new Date().toISOString().slice(0, 10)}.`, '',
    'panel\tfile\titem\tmade in', ...rows, ...(missing.length ? ['', `No numbers stored for: ${missing.join(', ')} (pictures, or graphs sent before source data existed — send them again).`] : [])].join('\n');
  return { files, missing, readme };
}
