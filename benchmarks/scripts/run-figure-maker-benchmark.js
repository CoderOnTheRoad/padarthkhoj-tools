// Figure Maker benchmark (synthetic data only; no user files).
//  1. Layouts: every preset and custom grids tile the page exactly (gaps, margins, no overlap, nothing outside).
//  2. Panel letters: reading order by rows / columns and every letter style.
//  3. Building blocks: all pieces draw as vectors; snap points follow position, turning and flips (exact geometry).
//  4. Pictures: fit / fill / crop arithmetic, calibration and scale-bar length, true-size placement, linked updates.
//  5. Export: page size in pt (vector) and pixels (raster) for every journal width × 300/600/1200 dpi; graphs stay
//     vector in SVG; text stays text.
//  6. Journal checks: planted problems are found (sensitivity) and clean figures raise nothing (specificity), for
//     every journal preset.
//  7. Project files and undo: .pkfig round trips bit-for-bit, damaged / foreign / newer files are refused, and a
//     random walk of edits, undos and redos follows a reference history.
//  8. Linked graphs and diagrams: source data = the data each tool plotted; SVG graphs replayed into the PDF land
//     where the picture was; colour-vision simulation against the published matrices; diagram numbers against hand
//     values; Brillouin zones against the band-path module; live structures, free space, same size and captions.
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  newDoc, newObject, PANEL_LAYOUTS, layoutBoxes, applyLayout, panelLetters, letterFor, addAsset, newImage, fitImage, cropTo, fullBox,
  calibrate, syncLinked, placeAtSize, swapAsset, serialiseDoc, parseDoc, FigHistory, CM_PER_PT, LETTER_STYLES,
} from '../../src/lib/figureModel.js';
import { SHAPES, newScience, shapeAnchors, drawScience } from '../../src/lib/figureShapes.js';
import { JOURNALS, checkFigure, pagePixels, templateOf } from '../../src/lib/figureExport.js';
import { addToInbox } from '../../src/lib/figureHandoff.js';
import { drawDoc } from '../../src/lib/figureDraw.js';
import { VectorContext } from '../../src/lib/vectorCanvas.js';
import { sourceDataFiles, svgToDataUrl } from '../../src/lib/figureLinks.js';
import { replaySvg } from '../../src/lib/svgReplay.js';
import { CVD, simulate, confusablePairs } from '../../src/lib/figureColour.js';
import * as DG from '../../src/lib/figureDiagrams.js';
import { reciprocal, bandPathForCell } from '../../src/lib/bandPath.js';
import { projectStruct, structScale, boxAtScale, axisView, turn } from '../../src/lib/figureStructure.js';
import { freeSpot, matchSize, combinedCaption, panelDoc } from '../../src/lib/figureTools.js';
import { bounds } from '../../src/lib/figureModel.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = [], cases = [];
const check = (scope, rule, passed, detail = '') => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail });
const run = async (name, fn) => { const t = performance.now(), n0 = rules.length; await fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };
const measure = o => ({ w: String(o.text ?? '').length * (Number(o.size) || 9) * 0.02, h: (Number(o.size) || 9) * 0.035 });
const textMeasure = { font: '10px Arial', save() {}, restore() {}, measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
let maxGeom = 0;
const err = (a, b) => { const e = Math.abs(a - b); maxGeom = Math.max(maxGeom, e); return e; };

// ── 1. layouts ───────────────────────────────────────────────────────────────────────────────────────────────
await run('layouts', () => {
  const pages = [[8.9, 6.7], [17.8, 12], [18.3, 17], [21, 29.7]];
  let tiled = 0;
  for (const [w, h] of pages) for (const key of [...Object.keys(PANEL_LAYOUTS), 'custom']) for (const [gap, margin] of [[0, 0], [0.3, 0], [0.25, 0.4]]) {
    const B = layoutBoxes({ w, h }, key, { gap, margin, rows: 3, cols: 4 });
    const inside = B.every(b => b.x >= margin - 1e-3 && b.y >= margin - 1e-3 && b.x + b.w <= w - margin + 2e-3 && b.y + b.h <= h - margin + 2e-3);
    const overlap = B.some((a, i) => B.some((b, j) => j > i && a.x < b.x + b.w - 2e-3 && b.x < a.x + a.w - 2e-3 && a.y < b.y + b.h - 2e-3 && b.y < a.y + a.h - 2e-3));
    // area: panels + gaps fill the content box (each layout is a grid of equal cells)
    const L = PANEL_LAYOUTS[key] || { rows: 3, cols: 4 }, R = key === 'custom' ? 3 : L.rows, C = key === 'custom' ? 4 : L.cols;
    const cw = (w - 2 * margin - (C - 1) * gap) / C, ch = (h - 2 * margin - (R - 1) * gap) / R;
    const filled = Math.round(B.reduce((s, b) => s + Math.round((b.w + gap) / (cw + gap)) * Math.round((b.h + gap) / (ch + gap)), 0)) === R * C;
    if (inside && !overlap && filled) tiled++;
    else check('Layouts', `${key} on ${w} × ${h} cm (gap ${gap}, margin ${margin})`, false, `inside ${inside}, overlap ${overlap}, filled ${filled}`);
  }
  const total = pages.length * (Object.keys(PANEL_LAYOUTS).length + 1) * 3;
  check('Layouts', `all ${Object.keys(PANEL_LAYOUTS).length} presets + a custom 3 × 4 grid tile the page inside the margins, no overlaps, every cell used (${pages.length} page sizes × 3 gap/margin settings)`, tiled === total, `${tiled}/${total}`);
  const d = newDoc('double'), b = layoutBoxes(d.page, '1x2', { gap: 0.3 });
  check('Layouts', '1 × 2 on 17.8 cm with a 0.3 cm gap gives two 8.75 cm panels', err(b[0].w, 8.75) < 1e-9 && err(b[1].x, 9.05) < 1e-9);
  let threw = false; try { layoutBoxes({ w: 2, h: 2 }, '3x3', { gap: 1 }); } catch { threw = true; }
  check('Layouts', 'a gap that leaves no room is refused with a message', threw);
});

// ── 2. panel letters ─────────────────────────────────────────────────────────────────────────────────────────
await run('letters', () => {
  const d = newDoc('double'); applyLayout(d, '2x3', { gap: 0.3 });
  const rowsOrder = [...panelLetters(d).values()];
  check('Letters', '2 × 3 panels read a b c / d e f by rows', rowsOrder.join('') === 'abcdef', rowsOrder.join(' '));
  d.letters.order = 'cols';
  const P = d.objects.filter(o => o.type === 'panel').sort((p, q) => p.x - q.x || p.y - q.y);
  const byCols = P.map(p => panelLetters(d).get(p.id)).join('');
  check('Letters', 'by columns the first column is a b, the second c d, the third e f', byCols === 'abcdef', byCols);
  const want = { a: ['a', 'b', 'z', 'aa'], '(a)': ['(a)', '(b)', '(z)', '(aa)'], 'a)': ['a)', 'b)', 'z)', 'aa)'], A: ['A', 'B', 'Z', 'AA'], '(A)': ['(A)', '(B)', '(Z)', '(AA)'], i: ['i', 'ii', 'xxvi', 'xxvii'], '(i)': ['(i)', '(ii)', '(xxvi)', '(xxvii)'] };
  let ok = 0; for (const st of Object.keys(LETTER_STYLES)) if ([0, 1, 25, 26].map(i => letterFor(i, st)).join(',') === want[st].join(',')) ok++;
  check('Letters', `every letter style (${Object.keys(LETTER_STYLES).length}) gives the 1st, 2nd, 26th and 27th letter right`, ok === Object.keys(LETTER_STYLES).length, `${ok} styles`);
  d.letters.order = 'rows'; P[0].letter = 'X';
  check('Letters', 'a panel’s own letter replaces the automatic one; the others keep counting', panelLetters(d).get(P[0].id) === 'X');
});

// ── 3. building blocks ───────────────────────────────────────────────────────────────────────────────────────
let pieces = 0;
await run('building-blocks', () => {
  const k = 1 / CM_PER_PT; let drew = 0, inBox = 0, snapOk = 0, snapTotal = 0;
  for (const s of SHAPES) {
    pieces++;
    const V = new VectorContext(400, 300, textMeasure);
    drawScience(V, { kind: s.id, x: 1, y: 1, w: s.w, h: s.h, params: {}, stroke: '#111111', width: 1 }, k, (x, y) => [x * k, y * k]);
    if (V.items.length) drew++;
    const o = s.make ? null : newScience(s.id, 2, 3);
    if (!o) { inBox++; continue; }
    const A = shapeAnchors(o);
    if (A.every(([x, y]) => x >= o.x - 1e-9 && x <= o.x + o.w + 1e-9 && y >= o.y - 1e-9 && y <= o.y + o.h + 1e-9)) inBox++;
    // turning by θ about the centre and flipping must move every anchor exactly like the rigid transform
    for (const [rot, fx, fy] of [[90, false, false], [37, true, false], [180, false, true], [-63, true, true]]) {
      const t = { ...o, rot, flipX: fx, flipY: fy }, B = shapeAnchors(t), cx = o.x + o.w / 2, cy = o.y + o.h / 2, a = rot * Math.PI / 180;
      A.forEach(([x, y], i) => {
        snapTotal++;
        const lx = (x - cx) * (fx ? -1 : 1), ly = (y - cy) * (fy ? -1 : 1), ex = cx + lx * Math.cos(a) - ly * Math.sin(a), ey = cy + lx * Math.sin(a) + ly * Math.cos(a);
        if (err(B[i][0], ex) < 1e-9 && err(B[i][1], ey) < 1e-9) snapOk++;
      });
    }
  }
  check('Building blocks', `all ${SHAPES.length} pieces draw as vectors with their default settings`, drew === SHAPES.length, `${drew}/${SHAPES.length}`);
  check('Building blocks', 'every snap point lies on or inside its piece', inBox === SHAPES.length, `${inBox}/${SHAPES.length}`);
  check('Building blocks', `snap points follow turning and flips exactly (${snapTotal} points × 4 transforms)`, snapOk === snapTotal, `${snapOk}/${snapTotal}`);
  const conn = newScience('connector', 1, 1);
  check('Building blocks', 'the connector is a real two-point line (its ends snap like any line)', conn.type === 'line' && conn.points.length === 2);
});

// ── 4. pictures ──────────────────────────────────────────────────────────────────────────────────────────────
await run('pictures', () => {
  const d = newDoc('double');
  const id = addAsset(d, { name: 'sem', mime: 'image/png', data: 'data:a', w: 2048, h: 1536 });
  const o = newImage(d, id, { x: 1, y: 1, w: 8, h: 8 }, 'fit');
  check('Pictures', 'fit keeps the 4:3 shape and centres it in the box', err(o.w, 8) < 1e-3 && err(o.h, 6) < 1e-3 && err(o.y, 2) < 1e-3, `${o.w} × ${o.h} at y ${o.y}`);
  fitImage(d, o, { x: 0, y: 0, w: 6, h: 6 }, 'fill');
  check('Pictures', 'fill covers a square box and crops the sides equally (crop w = 0.75, x = 0.125)', err(o.crop.w, 0.75) < 1e-3 && err(o.crop.x, 0.125) < 1e-3 && o.crop.h === 1);
  const F = fullBox(o);
  check('Pictures', 'the whole picture behind a crop keeps the scale (8 cm wide at 6 cm visible)', err(F.w, 8) < 1e-3 && err(F.h, 6) < 1e-3);
  cropTo(o, { x: 1, y: 1, w: 2, h: 3 });
  check('Pictures', 'cropping to a box shows exactly that box', err(o.x, 1) < 1e-3 && err(o.w, 2) < 1e-3 && err(o.h, 3) < 1e-3);
  // calibration and scale bar: 2048 px = 10 µm → 1 µm bar on an 8 cm picture is 0.8 cm
  const im = newImage(d, id, { x: 0, y: 0, w: 8, h: 6 }); d.objects.push(im);
  calibrate(im, 2048, 10, 'µm');
  const sb = newObject('scalebar', { image: im.id, length: 1, w: 1 }); sb.unit = 'µm'; d.objects.push(sb);
  syncLinked(d);
  check('Pictures', 'a 1 µm scale bar on a 10 µm-wide picture shown 8 cm wide is 0.8 cm long', err(sb.w, 0.8) < 1e-3, `${sb.w} cm`);
  sb.length = 500; sb.unit = 'nm'; syncLinked(d);
  check('Pictures', 'the same bar as 500 nm is 0.4 cm (units convert)', err(sb.w, 0.4) < 1e-3, `${sb.w} cm`);
  im.w = 16; im.h = 12; syncLinked(d);
  check('Pictures', 'when the picture is enlarged ×2 the bar follows (0.8 cm)', err(sb.w, 0.8) < 1e-3, `${sb.w} cm`);
  let bad = 0; for (const [l, v, u] of [[0, 1, 'nm'], [10, -1, 'nm'], [10, 1, 'furlong']]) { try { calibrate(im, l, v, u); } catch { bad++; } }
  check('Pictures', 'zero length, negative size and unknown units are refused', bad === 3);
  // true-size placement and linked updates (F5)
  let exact = 0, shrunk = 0;
  for (const [W, H] of [[8.5, 6], [16, 8], [18, 9], [4, 20]]) {
    const q = { x: 0, y: 0, w: 1, h: 1 }, k = placeAtSize(q, { x: 0.3, y: 0.3, w: 17.2, h: 11.4 }, { w: W, h: H });
    if (k === 1 && err(q.w, W) < 1e-3 && err(q.h, H) < 1e-3) exact++;
    else if (k < 1 && (Math.abs(q.w - 17.2) < 1e-3 || Math.abs(q.h - 11.4) < 1e-3) && Math.abs(q.w / q.h - W / H) < 1e-2) shrunk++;
  }
  check('Pictures', 'graphs that fit keep their true size; larger ones shrink to the space keeping their shape', exact === 2 && shrunk === 2, `${exact} true size, ${shrunk} shrunk`);
  const g = newImage(d, addAsset(d, { name: 'g', mime: 'image/svg+xml', data: 'data:g1', w: 2000, h: 1000 }), { x: 2, y: 3, w: 8, h: 4 });
  swapAsset(d, g, addAsset(d, { name: 'g', mime: 'image/svg+xml', data: 'data:g2', w: 2000, h: 1600 }));
  check('Pictures', 'a re-sent graph keeps its place and width; the height follows its new shape', g.x === 2 && g.y === 3 && g.w === 8 && err(g.h, 6.4) < 1e-3);
  let inbox = []; for (const key of ['xrd', 'dos', 'xrd', 'xrd', 'pdos']) inbox = addToInbox(inbox, { name: key, source: { key } });
  check('Pictures', 'the send inbox keeps one waiting copy per graph, the newest', inbox.map(i => i.name).join(',') === 'dos,xrd,pdos');
});

// ── 5. export sizes ──────────────────────────────────────────────────────────────────────────────────────────
let sizes = 0;
await run('export-sizes', async () => {
  let pxOk = 0, pxTotal = 0, ptOk = 0, ptTotal = 0;
  for (const J of Object.values(JOURNALS)) for (const w of Object.values(J.widths)) {
    const d = newDoc('custom'); d.page.w = w; d.page.h = +(w * 0.7).toFixed(2);
    for (const dpi of [300, 600, 1200]) { pxTotal++; const px = pagePixels(d, dpi); if (px.w === Math.round(w / 2.54 * dpi) && px.h === Math.round(d.page.h / 2.54 * dpi)) pxOk++; }
    const k = 72 / 2.54, vc = new VectorContext(w * k, d.page.h * k, textMeasure);
    drawDoc(vc, d, { k, measure, clip: true });
    const svg = vc.toSVG({ widthPt: w * k, heightPt: d.page.h * k }), m = /width="([\d.]+)pt" height="([\d.]+)pt"/.exec(svg);
    ptTotal++; if (m && Math.abs(+m[1] / 72 * 2.54 - w) < 1e-3 && Math.abs(+m[2] / 72 * 2.54 - d.page.h) < 1e-3) ptOk++;
    sizes++;
  }
  check('Export', `raster size = page cm × dpi / 2.54 for every journal width at 300 / 600 / 1200 dpi (${pxTotal} sizes)`, pxOk === pxTotal, `${pxOk}/${pxTotal}`);
  check('Export', `SVG pages are exactly the page size in points (${ptTotal} journal widths)`, ptOk === ptTotal, `${ptOk}/${ptTotal}`);
  const d = newDoc('double');
  d.objects.push(newObject('text', { x: 1, y: 1, text: 'ΔG (eV)', size: 7 }), newObject('rect', { x: 2, y: 2, w: 3, h: 2 }));
  const gid = addAsset(d, { name: 'graph', mime: 'image/svg+xml', data: 'data:image/svg+xml;base64,PHN2Zy8+', w: 200, h: 100 });
  d.objects.push(newImage(d, gid, { x: 6, y: 1, w: 8, h: 4 }));
  const k = 72 / 2.54, vc = new VectorContext(d.page.w * k, d.page.h * k, textMeasure), img = { width: 200, height: 100, naturalWidth: 200, naturalHeight: 100 };
  drawDoc(vc, d, { k, measure, clip: true, images: () => img });
  const svg = vc.toSVG({ widthPt: d.page.w * k, heightPt: d.page.h * k });
  check('Export', 'a graph sent from a tool is embedded as SVG (stays vector) in SVG export', svg.includes('data:image/svg+xml;base64,PHN2Zy8+'));
  check('Export', 'text stays text in SVG export (searchable, editable)', /<text[^>]*>[^<]*G/.test(svg) || svg.includes('ΔG'));
  // PDF (Node has no canvas for picture pixels, so this page holds the text and drawing only)
  const vp = new VectorContext(d.page.w * k, d.page.h * k, textMeasure);
  drawDoc(vp, { ...d, objects: d.objects.filter(o => o.type !== 'image') }, { k, measure, clip: true });
  const pdf = await vp.toPDF({ widthPt: d.page.w * k, heightPt: d.page.h * k }).catch(e => { check('Export', 'PDF is written', false, e.message); return null; });
  if (pdf) { const head = new TextDecoder().decode(pdf.slice(0, 1200)); const mb = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(new TextDecoder('latin1').decode(pdf)); check('Export', 'PDF page (MediaBox) is the page size in points', head.startsWith('%PDF') && mb && Math.abs(+mb[1] - d.page.w * k) < 0.01 && Math.abs(+mb[2] - d.page.h * k) < 0.01, mb ? `${mb[1]} × ${mb[2]} pt` : 'no MediaBox'); }
});

// ── 6. journal checks ────────────────────────────────────────────────────────────────────────────────────────
let planted = 0, found = 0, cleanFigs = 0, falseAlarms = 0;
await run('journal-checks', () => {
  for (const [jid, J] of Object.entries(JOURNALS)) {
    const widths = Object.values(J.widths);
    // a clean figure at each width: nothing but ok
    for (const w of widths.length ? widths : [17.8]) {
      const d = newDoc('custom'); d.page.w = w; d.page.h = Math.min(J.maxH || 12, 8);
      d.objects.push(newObject('text', { x: 0.5, y: 0.5, text: 'label', size: J.text[0] }));
      const ln = newObject('line', { points: [[0.5, 2], [3, 2]] }); ln.width = J.line[0]; d.objects.push(ln);
      const big = Math.ceil(w / 2.54 * J.dpi) + 10, a = addAsset(d, { name: 'photo', mime: 'image/png', data: 'data:x', w: big, h: big });
      d.objects.push(newImage(d, a, { x: 0, y: 3, w: Math.min(w, 4), h: Math.min(w, 4) }));
      cleanFigs++;
      const bad = checkFigure(d, jid, measure).filter(c => c.level !== 'ok' && c.level !== 'info');
      if (bad.length) { falseAlarms++; check('Journal checks', `${J.label}: clean ${w} cm figure`, false, bad.map(c => c.id).join(', ')); }
    }
    // one planted problem at a time
    const base = () => { const d = newDoc('custom'); d.page.w = widths[0] || 17.8; d.page.h = Math.min(J.maxH || 12, 8); return d; };
    const plants = {
      text: d => { d.objects.push(newObject('text', { x: 1, y: 1, text: 'tiny', size: J.text[0] - 0.5 })); },
      lines: d => { const l = newObject('line', { points: [[1, 1], [2, 1]] }); l.width = J.line[0] * 0.5; d.objects.push(l); },
      dpi: d => { const a = addAsset(d, { name: 'low', mime: 'image/png', data: 'data:l', w: 100, h: 100 }); d.objects.push(newImage(d, a, { x: 0, y: 0, w: 4, h: 4 })); },
      outside: d => { d.objects.push(newObject('rect', { x: d.page.w - 1, y: 1, w: 3, h: 1 })); },
      missing: d => { const a = addAsset(d, { name: 'gone', mime: 'image/png', data: 'data:g', w: 4000, h: 4000 }); d.objects.push(newImage(d, a, { x: 0, y: 0, w: 3, h: 3 })); delete d.assets[a]; },
      scaled: d => { const a = addAsset(d, { name: 'graph', mime: 'image/svg+xml', data: 'data:s', w: 2000, h: 1000 }); const g = newImage(d, a, { x: 0, y: 0, w: 4, h: 2 }); g.trueW = 8; d.objects.push(g); },
      fonts: d => { d.font = 'Comic Sans MS'; },
      cvd: d => { d.objects.push(newObject('rect', { x: 1, y: 1, w: 1, h: 1, stroke: '#d62728' }), newObject('rect', { x: 3, y: 1, w: 1, h: 1, stroke: '#2ca02c' })); },
      ...(widths.length ? { width: d => { d.page.w = widths[0] + 1.3; } } : {}),
      ...(J.maxH ? { height: d => { d.page.h = J.maxH + 2; } } : {}),
    };
    for (const [id, plant] of Object.entries(plants)) {
      const d = base(); plant(d); planted++;
      const hit = checkFigure(d, jid, measure).find(c => c.id === id && (c.level === 'warn' || c.level === 'error'));
      if (hit) found++; else check('Journal checks', `${J.label}: planted “${id}” problem`, false, 'not reported');
    }
  }
  check('Journal checks', `every planted problem is reported (${planted} problems across ${Object.keys(JOURNALS).length} presets)`, found === planted, `${found}/${planted}`);
  check('Journal checks', `clean figures at every journal width raise no warnings (${cleanFigs} figures)`, falseAlarms === 0, `${falseAlarms} false alarms`);
  const d = newDoc('double'); d.page.w = 17.5; const w = checkFigure(d, 'nature', measure).find(c => c.id === 'width');
  check('Journal checks', 'an off width offers the nearest journal width as a one-click fix (17.5 → 18.3 cm for Nature)', w?.fix?.value === 18.3);
});

// ── 7. project files and undo ────────────────────────────────────────────────────────────────────────────────
let walkSteps = 0;
await run('project-and-undo', () => {
  const d = newDoc('double'); applyLayout(d, '2x2', { gap: 0.3 });
  const a = addAsset(d, { name: 'p', mime: 'image/png', data: 'data:image/png;base64,iVBORw0KGgo=', w: 640, h: 480 });
  const im = newImage(d, a, { x: 0.2, y: 0.2, w: 8, h: 6 }); im.link = { tool: 'xrd', key: 'xrd', label: 'XRD Simulator', name: 'XRD', sent: 1 }; im.trueW = 15.9; d.objects.push(im);
  d.objects.push(newObject('text', { x: 1, y: 1, text: '$\\Delta G_{N_2}$', size: 7 }), newScience('spin-pair', 3, 3), newScience('m-co2', 5, 5));
  d.export = { journal: 'nature', format: 'pdf', dpi: 600, transparent: false };
  const text = serialiseDoc(d), back = parseDoc(text);
  check('Project file', '.pkfig round trip is exact (objects, pictures, links, letters, export settings)', serialiseDoc(back) === text);
  const t = templateOf(d);
  check('Project file', 'a template keeps the panels, text and pieces but no pictures', Object.keys(t.assets).length === 0 && !t.objects.some(o => o.type === 'image') && t.objects.filter(o => o.type === 'panel').length === 4);
  const refuse = [['{"kind":"padarthkhoj-figure"}', /not a Figure Maker/], ['{"kind":"other","objects":[]}', /not a Figure Maker/], [JSON.stringify({ kind: 'padarthkhoj-figure', version: 99, objects: [] }), /newer version/], [JSON.stringify({ kind: 'padarthkhoj-figure', version: 1, objects: [{ type: 'teapot' }] }), /Unknown object/], ['{broken', /JSON|Unexpected|position/]];
  let refused = 0; for (const [s, re] of refuse) { try { parseDoc(s); } catch (e) { if (re.test(e.message)) refused++; } }
  check('Project file', 'damaged, foreign, newer and unknown-object files are refused with a readable message', refused === refuse.length, `${refused}/${refuse.length}`);
  const dup = JSON.parse(text); dup.objects[1].id = dup.objects[0].id;
  const fixed = parseDoc(dup);
  check('Project file', 'duplicate ids in a hand-edited file get new unique ids', new Set(fixed.objects.map(o => o.id)).size === fixed.objects.length);
  // undo random walk against a reference list
  let seed = 4242; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let doc = newDoc('single'); const H = new FigHistory(30); let hist = [JSON.stringify(doc.objects)], idx = 0, ok = true, where = '';
  for (let n = 0; n < 500 && ok; n++) {
    const r = rnd();
    if (r < 0.5) { H.record(doc); doc = { ...doc, objects: [...doc.objects, newObject('rect', { x: n % 7, y: n % 5 })] }; hist = hist.slice(0, idx + 1); hist.push(JSON.stringify(doc.objects)); if (hist.length > 31) hist.shift(); idx = hist.length - 1; }
    else if (r < 0.75) { const u = H.undo(doc); if (Boolean(u) !== idx > 0) { ok = false; where = `undo at ${n}`; } if (u) { doc = u; idx--; } }
    else { const u = H.redo(doc); if (Boolean(u) !== idx < hist.length - 1) { ok = false; where = `redo at ${n}`; } if (u) { doc = u; idx++; } }
    if (JSON.stringify(doc.objects) !== hist[idx]) { ok = false; where = `state after step ${n}`; }
    walkSteps++;
  }
  check('Undo', '500 random edits, undos and redos follow the reference history (30-step limit)', ok, where || `${walkSteps} steps`);
});

// ── 8. linked graphs, colour vision, diagrams, structures ───────────────────────────────────────────────────
const det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
await run('linked-graphs', async () => {
  // source data: every byte of what each tool sent, one file per panel item, named by panel letter
  const d = newDoc('double'); applyLayout(d, '2x2', { gap: 0.3 });
  const panels = d.objects.filter(o => o.type === 'panel'), sent = [];
  panels.forEach((p, i) => {
    const csv = `x,y\n${Array.from({ length: 50 }, (_, j) => `${j},${Math.sin(j * (i + 1)).toFixed(6)}`).join('\n')}\n`; sent.push(csv);
    const a = addAsset(d, { name: `g${i}`, mime: 'image/svg+xml', data: svgToDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 ${i + 5}"/>`), w: 10, h: 5 });
    const g = newImage(d, a, { x: p.x + 0.2, y: p.y + 0.2, w: p.w - 0.4, h: p.h - 0.4 }); g.link = { tool: 't', key: `k${i}`, label: 'Tool', data: [{ name: 'plotted.csv', text: csv }] }; d.objects.push(g);
  });
  const S = sourceDataFiles(d, measure);
  check('Source data', 'four linked graphs on a 2 × 2 layout give a_, b_, c_, d_ files with exactly the data each tool plotted', S.files.map(f => f.path).join() === 'a_plotted.csv,b_plotted.csv,c_plotted.csv,d_plotted.csv' && S.files.every((f, i) => f.text === sent[i]), S.files.map(f => f.path).join());
  // replay: an SVG line from (0,0) to (100,0) in a 200 × 100 viewBox drawn into a 4 × 2 cm box at (1, 1) cm
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><line x1="0" y1="50" x2="100" y2="50" stroke="#000" stroke-width="2"/><text x="10" y="20" font-size="10">Q</text></svg>';
  const pd = newDoc('custom'); pd.page.w = 6; pd.page.h = 4; const a = addAsset(pd, { name: 'g', mime: 'image/svg+xml', data: svgToDataUrl(svg), w: 200, h: 100 });
  pd.objects.push(newImage(pd, a, { x: 1, y: 1, w: 4, h: 2 }, 'fit'));
  const k = 72 / 2.54, vc = new VectorContext(pd.page.w * k, pd.page.h * k); drawDoc(vc, pd, { k, measure, images: () => ({ width: 200, height: 100, vectorData: svgToDataUrl(svg) }) });
  await vc.toPDF({ widthPt: pd.page.w * k, heightPt: pd.page.h * k });
  const path0 = vc.items.find(i => i.kind === 'path' && i.mode === 'stroke' && i.d.length === 2), pts = path0 ? path0.d.filter(c => c[0] !== 'Z').map(c => c.slice(-2)) : [];
  const want = [[1 * k, 2 * k], [3 * k, 2 * k]], posOk = pts.length >= 2 && err(pts[0][0], want[0][0]) < 1e-6 && err(pts[0][1], want[0][1]) < 1e-6 && err(pts.at(-1)[0], want[1][0]) < 1e-6;
  check('Vector PDF', 'an SVG graph replayed into the PDF lands where the picture was (line end points exact) and keeps text as text', posOk && vc.items.some(i => i.kind === 'text' && i.text === 'Q') && !vc.items.some(i => i.kind === 'image'), pts.map(p => p.map(v => v.toFixed(3)).join(',')).join(' '));
  const lw = path0?.lw; check('Vector PDF', 'line widths scale with the picture (2 units of 200 over 4 cm = 0.04 cm)', lw != null && err(lw, 0.04 * k) < 1e-6, `${lw}`);
  check('Vector PDF', 'an SVG with embedded bitmaps is left as a picture (not replayed)', replaySvg(new VectorContext(10, 10), '<svg viewBox="0 0 10 10"><image href="x.png" width="10" height="10"/></svg>') === false);
});
await run('colour-vision', () => {
  const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), srgb = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055), cl = v => Math.min(1, Math.max(0, v));
  const palette = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf', '#000000', '#ffffff', '#440154', '#fde725', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff'];
  let worst = 0;
  for (const [t, M] of Object.entries(CVD)) for (const hex of palette) {
    const c = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255)), want = M.map(r => Math.round(cl(srgb(cl(r[0] * c[0] + r[1] * c[1] + r[2] * c[2])) ) * 255));
    const got = simulate(hex, t).slice(1).match(/../g).map(h => parseInt(h, 16)); got.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - want[i])); });
  }
  check('Colour vision', `simulation equals the Machado et al. (2009) matrices in linear RGB (${palette.length} colours × 3 deficiencies, ≤ 1 level)`, worst <= 1, `max ${worst} levels`);
  const P = confusablePairs(['#d62728', '#2ca02c']), Q = confusablePairs(['#0072b2', '#e69f00', '#009e73', '#cc79a7'].slice(0, 2));
  check('Colour vision', 'the classic red/green pair is flagged; the Okabe–Ito blue/orange pair is not', P.length === 1 && Q.length === 0, `${P.length} / ${Q.length}`);
});
await run('diagrams', () => {
  const high = [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 0], low = [0, 1, 2, 3, 2, 1, 0, 1, 2, 1, 0], cfseHigh = [0, -0.4, -0.8, -1.2, -0.6, 0, -0.4, -0.8, -1.2, -0.6, 0], cfseLow = [0, -0.4, -0.8, -1.2, -1.6, -2, -2.4, -1.8, -1.2, -0.6, 0];
  let ok = 0; for (let n = 0; n <= 10; n++) { const H = DG.fillD('octahedral', n, 'high'), Lo = DG.fillD('octahedral', n, 'low'); if (H.unpaired === high[n] && Lo.unpaired === low[n] && err(H.cfse, cfseHigh[n]) < 1e-9 && err(Lo.cfse, cfseLow[n]) < 1e-9) ok++; }
  check('Diagrams', 'octahedral d0–d10: unpaired electrons and CFSE (Δo) for high and low spin match the textbook table', ok === 11, `${ok}/11`);
  const tet = [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 0].every((u, n) => DG.fillD('tetrahedral', n, 'high').unpaired === u);
  check('Diagrams', 'tetrahedral d0–d10 (high spin) unpaired electrons', tet);
  const bo = { Li: [1, 0], Be: [0, 0], B: [1, 2], C: [2, 0], N: [3, 0], O: [2, 2], F: [1, 0], Ne: [0, 0] }, boOk = Object.entries(bo).every(([e, [b, u]]) => { const r = DG.diatomicMO(e); return r.bondOrder === b && r.unpaired === u; });
  check('Diagrams', 'second-row diatomics Li₂…Ne₂: bond order and unpaired electrons (O₂ paramagnetic, B₂ paramagnetic)', boOk && DG.diatomicMO('O', 1).bondOrder === 2.5 && DG.diatomicMO('O', -2).bondOrder === 1);
  const w = DG.waterLevels(14);
  check('Diagrams', 'band alignment scale: 0 V vs NHE = −4.44 eV; H⁺/H₂ and O₂/H₂O move −0.0591 V per pH and stay 1.229 V apart', DG.vacToNhe(-4.44) === 0 && err(w.h2, -4.44 + 0.0591 * 14) < 1e-9 && err(w.h2 - w.o2, 1.229) < 1e-9);
  check('Diagrams', 'alignment types I / II / III are named from the band edges', DG.alignmentType({ vbm: -7, cbm: -3 }, { vbm: -6, cbm: -4 }) === 'I' && DG.alignmentType({ vbm: -7, cbm: -4 }, { vbm: -6, cbm: -3 }) === 'II' && DG.alignmentType({ vbm: -6, cbm: -5 }, { vbm: -4.8, cbm: -3 }) === 'III');
  const pt = Object.keys(DG.PT_POS).length, cyc = DG.catalyticCycle([{ label: 'a', value: 0.3 }, { label: 'b', value: 1.2 }, { label: 'c', value: -0.5 }]);
  check('Diagrams', 'periodic table has all 118 elements in distinct cells; catalytic-cycle sum and largest step', pt === 118 && new Set(Object.values(DG.PT_POS).map(p => p.join())).size === 118 && err(cyc.info.sum, 1) < 1e-12 && cyc.info.largest === 1.2);
});
await run('brillouin-zones', () => {
  const a = 4, cells = {
    cP: [[a, 0, 0], [0, a, 0], [0, 0, a]], cF: [[0, a / 2, a / 2], [a / 2, 0, a / 2], [a / 2, a / 2, 0]], cI: [[-a / 2, a / 2, a / 2], [a / 2, -a / 2, a / 2], [a / 2, a / 2, -a / 2]],
    hP: [[3, 0, 0], [-1.5, 1.5 * Math.sqrt(3), 0], [0, 0, 5]], tP: [[3, 0, 0], [0, 3, 0], [0, 0, 5]], tI: [[-1.5, 1.5, 2.5], [1.5, -1.5, 2.5], [1.5, 1.5, -2.5]], oP: [[3, 0, 0], [0, 4, 0], [0, 0, 5]],
  };
  let vol = 0, inside = 0, labels = 0, total = 0, faces = '';
  for (const [name, A] of Object.entries(cells)) {
    const z = DG.brillouinZone(A), B = reciprocal(A); total++; faces += `${name}:${z.faces.length} `;
    if (Math.abs(DG.polyVolume(z.faces) - Math.abs(det3(B))) < 1e-6 * Math.abs(det3(B)) * 1e3) vol++;
    const path = bandPathForCell(A), G = []; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let l = -2; l <= 2; l++) if (i || j || l) G.push([0, 1, 2].map(c => i * B[0][c] + j * B[1][c] + l * B[2][c]));
    const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const pts = [...new Set(path.segments.flat())].map(l => [0, 1, 2].map(c => path.points[l].reduce((s, f, i) => s + f * B[i][c], 0)));
    labels += pts.length;
    if (pts.every(k => G.every(g => dot(k, g) <= dot(g, g) / 2 + 1e-9))) inside++;
  }
  check('Brillouin zone', `zone volume = reciprocal-cell volume for ${total} lattices (cubic P/F/I, hexagonal, tetragonal P/I, orthorhombic)`, vol === total, faces);
  check('Brillouin zone', `every high-symmetry point of the band-path module's k-path lies in or on the zone (${labels} points)`, inside === total, `${inside}/${total}`);
});
await run('structures-and-editing', () => {
  const st = { mat: [[5, 0, 0], [0, 6, 0], [0, 0, 7]], atoms: [{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 0.96, y: 0, z: 0 }, { el: 'Fe', x: 2.5, y: 3, z: 3.5 }] };
  const o = newObject('struct', { structure: st, view: axisView(st.mat, 'c'), w: 5, h: 5 });
  let orth = true; for (const ax of ['x', 'y', 'z']) for (const deg of [15, 90, -37]) { const V = turn(o.view, ax, deg); if (Math.abs(det3(V) - 1) > 1e-9) orth = false; }
  const p0 = projectStruct(o), dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), A = st.atoms;
  const kept = p0.atoms.every((p, i) => p0.atoms.every((q, j) => Math.abs(dist(p, q) - Math.hypot(A[i].x - A[j].x, A[i].y - A[j].y, A[i].z - A[j].z)) < 1e-9));
  check('Structures', 'views and turns are rotations (det = 1) and the projection keeps interatomic distances', orth && kept);
  const o2 = newObject('struct', { structure: st, view: turn(o.view, 'x', -90), w: 3, h: 2 }), s = structScale(o); Object.assign(o2, boxAtScale(o2, s));
  check('Structures', '“same Å scale”: a side view gets the same cm per Å as the top view (boxes kept to 0.001 cm)', Math.abs(structScale(o2) / s - 1) < 1e-3, `${structScale(o2)} vs ${s}`);
  // free space: 12 items of random sizes never overlap what is on the page or each other
  const d = newDoc('double'); d.objects.push(newObject('rect', { x: 0, y: 0, w: 9, h: 6 })); const taken = [];
  let rnd = 7; const R = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
  let clash = 0, placed = 0;
  for (let i = 0; i < 12; i++) { const w = 1 + R() * 3, h = 1 + R() * 2, at = freeSpot(d, w, h, { measure, taken }); if (!at) continue; const b = { x: at[0], y: at[1], w, h }; placed++; if ([bounds(d.objects[0], measure), ...taken].some(q => b.x < q.x + q.w && q.x < b.x + b.w && b.y < q.y + q.h && q.y < b.y + b.h) || b.x + w > d.page.w || b.y + h > d.page.h) clash++; taken.push(b); }
  check('Editing', `free-space placement: ${placed} items of random size, no overlap and nothing off the page`, clash === 0 && placed >= 6, `${placed} placed, ${clash} clashes`);
  const ref = newObject('rect', { x: 0, y: 0, w: 4, h: 3 }), r2 = newObject('rect', { x: 5, y: 0, w: 1, h: 1 }); matchSize([ref, r2], ref, 'both', measure);
  check('Editing', '“same size” copies width and height of the first selected; the corner stays', r2.w === 4 && r2.h === 3 && r2.x === 5);
  const cd = newDoc('double'); const pA = newObject('panel', { x: 0, y: 0, w: 8, h: 5, caption: 'PDOS' }), pB = newObject('panel', { x: 9, y: 0, w: 8, h: 5, caption: 'ΔG diagram' }); cd.objects.push(pA, pB);
  check('Editing', 'combined caption reads “Title. (a) …; (b) ….” in panel order', combinedCaption(cd, { title: 'T' }) === 'T. (a) PDOS; (b) ΔG diagram.', combinedCaption(cd, { title: 'T' }));
  const pdoc = panelDoc(cd, pB); check('Editing', 'one panel exported alone has the panel’s size and its contents at the origin', pdoc.page.w === 8 && pdoc.page.h === 5 && pdoc.objects[1].x === 0);
});

const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Figure Maker — layouts, building blocks, pictures, export and journal checks',
  scopeNote: 'Synthetic figures only (no user files). Drawing on screen, dialogs and file downloads are checked in the browser, not here. Journal numbers come from the publishers’ guides linked in src/lib/figureExport.js; Wiley and Science are marked approximate.',
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, pieces, journals: Object.keys(JOURNALS).length, exportSizes: sizes, plantedProblems: planted, foundProblems: found, cleanFigures: cleanFigs, falseAlarms, undoSteps: walkSteps, maximumGeometryError: maxGeom, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
await mkdir(path.join(root, 'results'), { recursive: true });
await writeFile(path.join(root, 'results/latest-figure-maker.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`Figure Maker benchmark: ${passed}/${rules.length} rules passed (${pieces} pieces, ${planted} planted problems found ${found}, ${cleanFigs} clean figures with ${falseAlarms} false alarms, max geometry error ${maxGeom.toExponential(2)} cm).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
