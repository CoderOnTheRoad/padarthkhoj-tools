// ─────────────────────────────────────────────────────────────────────────────
// Figure Maker extras (mixed into FigureMakerPage): linked graphs (edit in tool, source data, matching style,
// colour-vision preview), diagrams from numbers, live structures, tables, per-panel export, the combined caption,
// the figure set, same size and free-space placement.
// ─────────────────────────────────────────────────────────────────────────────
import JSZip from 'jszip';
import { newObject, bounds, walk, isImage, isPanel, panelOrder, panelLetters, moveObject, unionBox, followPins, parseDoc, serialiseDoc, CM_PER_PT, newDoc } from '../../lib/figureModel.js';
import { drawDoc, FIG_FONTS, tableLayout } from '../../lib/figureDraw.js';
import { sourceDataFiles, svgFromDataUrl, svgToDataUrl, svgTextStyle, setSvgFont, graphTextPt } from '../../lib/figureLinks.js';
import { CVD_LABELS, cvdFilterMatrix, confusablePairs, simulate } from '../../lib/figureColour.js';
import { figureColours } from '../../lib/figureExport.js';
import { bandAlignment, crystalField, CF_GEOMETRIES, diatomicDiagram, DIATOMIC_VALENCE, catalyticCycle, periodicHeatmap, parseElementValues, PT_SUBSETS, CMAP_NAMES, bzDiagram } from '../../lib/figureDiagrams.js';
import { axisView, turn, structureFromText, rotFromCamera, structScale, boxAtScale, projectStruct, structElements, MAX_STRUCT_ATOMS } from '../../lib/figureStructure.js';
import { freeSpot, matchSize, combinedCaption, panelDoc, setLabels } from '../../lib/figureTools.js';
import { editInTool } from '../../lib/figureHandoff.js';
import { storeSet, loadSet } from '../../lib/figureStore.js';
import { STRUCTURE_ACCEPT } from '../../lib/structureFormats.js';
import { showMessage } from '../../lib/notify.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r3 = v => Math.round(v * 1000) / 1000;
const fmt = (v, d = 2) => (Number.isFinite(v) ? String(Math.round(v * 10 ** d) / 10 ** d) : '');
const safe = s => String(s || 'figure').trim().replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_') || 'figure';
const CVD_FILTER_ID = t => `pk-fm-cvd-${t}`;

/** Lattice presets for the Brillouin zone: primitive vectors (rows, Å). */
const LATTICES = {
  cP: { label: 'Simple cubic', p: ['a'], rows: ({ a }) => [[a, 0, 0], [0, a, 0], [0, 0, a]] },
  cF: { label: 'Face-centred cubic (fcc)', p: ['a'], rows: ({ a }) => [[0, a / 2, a / 2], [a / 2, 0, a / 2], [a / 2, a / 2, 0]] },
  cI: { label: 'Body-centred cubic (bcc)', p: ['a'], rows: ({ a }) => [[-a / 2, a / 2, a / 2], [a / 2, -a / 2, a / 2], [a / 2, a / 2, -a / 2]] },
  hP: { label: 'Hexagonal', p: ['a', 'c'], rows: ({ a, c }) => [[a, 0, 0], [-a / 2, a * Math.sqrt(3) / 2, 0], [0, 0, c]] },
  tP: { label: 'Simple tetragonal', p: ['a', 'c'], rows: ({ a, c }) => [[a, 0, 0], [0, a, 0], [0, 0, c]] },
  tI: { label: 'Body-centred tetragonal', p: ['a', 'c'], rows: ({ a, c }) => [[-a / 2, a / 2, c / 2], [a / 2, -a / 2, c / 2], [a / 2, a / 2, -c / 2]] },
  oP: { label: 'Simple orthorhombic', p: ['a', 'b', 'c'], rows: ({ a, b, c }) => [[a, 0, 0], [0, b, 0], [0, 0, c]] },
};
const DIAGRAMS = { band: 'Band alignment', cf: 'Crystal-field splitting', mo: 'MO diagram (diatomic)', cycle: 'Catalytic cycle', ptable: 'Periodic-table heatmap', bz: 'Brillouin zone + k-path', table: 'Table', struct: 'Structure (live, vector)' };

export const fmExtras = {
  // ── toolbar actions and panel commands ─────────────────────────────────
  _extraAct(act) {
    if (act === 'diagrams') { this.diagramsDialog(); return true; }
    if (act === 'style') { this.styleDialog(); return true; }
    if (act === 'set') { this.figureSetDialog(); return true; }
    return false;
  },
  _extraCmd(cmd, arg) {
    const o = this._one();
    if (cmd === 'editintool') { if (!o?.link) return true; if (!editInTool(o.link)) this._toast(`The ${o.link.label || 'tool'} sent no project with this graph. Send it again from there (newer versions keep the project) to edit it from here.`); return true; }
    if (cmd === 'srcdata') { this.sourceDataZip(); return true; }
    if (cmd === 'size') { this.sameSize(arg); return true; }
    if (cmd === 'truesize') { const t = this.doc.objects.find(q => q.id === arg) || o; if (!isImage(t) || !t.trueW) return true; this._record(); const b = bounds(t, this.measure), k = t.trueW / t.w; t.w = r3(t.trueW); t.h = r3(t.h * k); followPins(this.doc, t.id, b, bounds(t, this.measure), this.measure); this._changed(); return true; }
    if (cmd === 'stview' || cmd === 'stturn' || cmd === 'stsame' || cmd === 'stside' || cmd === 'stkey' || cmd === 'stfit') { this._structCmd(cmd, arg, o); return true; }
    if (cmd === 'tblfit') { if (o?.type !== 'table') return true; this._record(); const rows = tableLayout(o, this.measure).rows.length || 1; o.h = r3(rows * (o.size || 8) * CM_PER_PT * 1.9); this._changed(); return true; }
    return false;
  },
  sameSize(mode) {
    const ref = this.doc.objects.find(q => q.id === this.sel[0]), objs = this._selObjs(); if (!ref || objs.length < 2) return;
    this._record(); const done = matchSize(objs, ref, mode, this.measure); this._changed();
    this._toast(`${done.length} object${done.length === 1 ? '' : 's'} now ${{ w: 'as wide as', h: 'as tall as', both: 'the size of' }[mode]} “${ref.name}” (the first selected). Pictures and groups keep their shape.`);
  },
  _sameSizeHtml(n) {
    if (n < 2) return '';
    return `<div class="fm-btns" title="Match the first selected object"><button type="button" class="btn btn-ghost" data-cmd="size:w">Same width</button><button type="button" class="btn btn-ghost" data-cmd="size:h">Same height</button><button type="button" class="btn btn-ghost" data-cmd="size:both">Same size</button></div>`;
  },

  // ── linked graphs ──────────────────────────────────────────────────────
  _linkHtml(o) {
    if (!o.link) return '';
    const L = o.link, n = (L.data || []).length, shown = o.trueW ? Math.round(o.w / o.trueW * 100) : null;
    const pts = isImage(o) && this.doc.assets[o.asset]?.mime === 'image/svg+xml' ? graphTextPt(svgFromDataUrl(this.doc.assets[o.asset].data) || '', o.trueW || o.w, o.w) : [];
    return `<div class="fm-note fm-link">From the ${esc(L.label || L.tool)} · linked: send it again from there and this copy updates (place and width stay).
      ${pts.length ? `<br>Text in the graph: ${fmt(Math.min(...pts), 1)}–${fmt(Math.max(...pts), 1)} pt${shown && shown !== 100 ? ` (shown at ${shown} %)` : ''}.` : ''}
      ${n ? `<br>Source data: ${n} file${n === 1 ? '' : 's'} (${(L.data || []).map(f => esc(f.name)).join(', ')}).` : '<br>No source data came with it.'}
      <div class="fm-btns">${L.page ? `<button type="button" class="btn btn-ghost" data-cmd="editintool" ${L.project ? '' : 'disabled'} title="${L.project ? `Open the ${esc(L.label)} with this graph; “Send back” there updates it here` : 'No project came with this graph: send it again from the tool'}">Edit in ${esc(L.label || 'the tool')}</button>` : ''}
      ${o.trueW && Math.abs(o.w - o.trueW) > 0.01 ? `<button type="button" class="btn btn-ghost" data-cmd="truesize" title="The size set in the tool, so its text has the point size set there">True size</button>` : ''}
      ${n ? '<button type="button" class="btn btn-ghost" data-cmd="srcdata" title="Every panel’s data as CSV files in one ZIP">Source data (ZIP)</button>' : ''}
      <button type="button" class="btn btn-ghost" data-cmd="unlink" title="Keep this copy as it is; later sends add a new picture">Unlink</button></div></div>`;
  },
  /** All source data (one CSV per panel item) in a ZIP, with a README. */
  async sourceDataZip() {
    const { files, missing, readme } = sourceDataFiles(this.doc, this.measure);
    if (!files.length) { showMessage('No source data on this figure yet. Graphs sent from the plotters (and diagrams made here) carry their data; send them again if they were added before.', 'info'); return; }
    const zip = new JSZip(); files.forEach(f => zip.file(f.path, f.text)); zip.file('README.txt', readme);
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), name = `${safe(this.doc.name)}_source_data.zip`;
    this._download(blob, name);
    this._toast(`Saved “${name}”: ${files.length} file${files.length === 1 ? '' : 's'}${missing.length ? `; no data for ${missing.join(', ')}` : ''}.`);
  },

  // ── Style: one font, graph text sizes, colour vision ───────────────────
  styleDialog() {
    const d = this.doc, graphs = [...walk(d.objects)].filter(o => isImage(o) && !o.zoomOf && d.assets[o.asset]?.mime === 'image/svg+xml');
    const row = o => {
      const t = svgFromDataUrl(d.assets[o.asset].data) || '', st = svgTextStyle(t), pts = graphTextPt(t, o.trueW || o.w, o.w), shown = o.trueW ? Math.round(o.w / o.trueW * 100) : 100;
      return `<tr><td>${esc(o.name)}${o.link ? `<br><small>${esc(o.link.label || '')}</small>` : ''}</td><td>${esc([...st.families].join(', ') || '—')}</td><td>${pts.length ? `${fmt(Math.min(...pts), 1)}–${fmt(Math.max(...pts), 1)}` : '—'}</td><td class="${shown < 90 ? 'fm-warn' : ''}">${shown} %</td>
        <td>${o.trueW && Math.abs(o.w - o.trueW) > 0.01 ? `<button type="button" class="btn btn-ghost" data-st-true="${o.id}">True size</button>` : ''}${o.link?.project ? `<button type="button" class="btn btn-ghost" data-st-edit="${o.id}">Edit</button>` : ''}</td></tr>`;
    };
    const pairs = confusablePairs(figureColours(d));
    const m = this._dialog('Style of the figure', `
      <h4>One font everywhere</h4>
      <div class="fm-row2"><label class="fm-f"><span>Font</span><select data-st-font data-focus>${FIG_FONTS.map(f => `<option ${d.font === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label><span></span></div>
      <div class="fm-checks"><label><input type="checkbox" data-st-texts checked> Text, tables and letters on the page</label><label><input type="checkbox" data-st-graphs ${graphs.length ? 'checked' : 'disabled'}> Text inside graphs (${graphs.length} vector graph${graphs.length === 1 ? '' : 's'})</label></div>
      <div class="fm-btns"><button type="button" class="btn btn-primary" data-st-apply>Apply font</button></div>
      <h4>Graphs on the page</h4>
      ${graphs.length ? `<table class="fm-sttable"><thead><tr><th>Graph</th><th>Font</th><th>Text (pt, as shown)</th><th>Shown at</th><th></th></tr></thead><tbody>${graphs.map(row).join('')}</tbody></table>
      <div class="fm-row2"><label class="fm-f"><span>Scale graphs so their main text is</span><input type="number" data-st-pt value="7" min="4" max="14" step="0.5"></label><button type="button" class="btn btn-ghost" data-st-scale>Scale graphs</button></div>
      <p class="fm-note">Graphs keep their shape; their width changes so that their most common text size becomes this size.</p>` : '<p class="fm-note">No vector graphs yet. Send graphs from the plotters (Send to Figure Maker).</p>'}
      <h4>Colour vision</h4>
      <div class="fm-seg fm-wrap" role="radiogroup" aria-label="Preview">${Object.entries(CVD_LABELS).map(([k, l]) => `<label><input type="radio" name="fm-cvd" value="${k}" ${(this.cvd || 'none') === k ? 'checked' : ''}><span>${esc(l.split(' (')[0])}</span></label>`).join('')}</div>
      <p class="fm-note">Shows the page as seen with that colour-vision deficiency (or printed in grey). Only the screen changes; exports are not affected.</p>
      ${pairs.length ? `<div class="fm-cvdpairs">${pairs.slice(0, 8).map(p => `<div><span class="fm-sw" style="background:${p.a}"></span><span class="fm-sw" style="background:${p.b}"></span> look alike with ${esc(CVD_LABELS[p.type].split(' (')[0].toLowerCase())}: <span class="fm-sw" style="background:${simulate(p.a, p.type)}"></span><span class="fm-sw" style="background:${simulate(p.b, p.type)}"></span></div>`).join('')}</div>` : '<p class="fm-note">✓ No colour pairs that look alike with colour-vision deficiency.</p>'}`,
    '<span></span><button type="button" class="btn btn-ghost" data-close>Close</button>', 'fm-styledlg');
    m.el.addEventListener('change', e => { if (e.target.name === 'fm-cvd') this.setColourVision(e.target.value); });
    m.el.addEventListener('click', e => {
      const q = s => m.el.querySelector(s);
      if (e.target.closest('[data-st-apply]')) { this.applyFigureFont(q('[data-st-font]').value, { texts: q('[data-st-texts]').checked, graphs: q('[data-st-graphs]').checked }); m.close(); this.styleDialog(); return; }
      const tr = e.target.closest('[data-st-true]'); if (tr) { this._extraCmd('truesize', tr.dataset.stTrue); m.close(); this.styleDialog(); return; }
      const ed = e.target.closest('[data-st-edit]'); if (ed) { const o = [...walk(d.objects)].find(x => x.id === ed.dataset.stEdit); m.close(); if (o) editInTool(o.link); return; }
      if (e.target.closest('[data-st-scale]')) { this.scaleGraphsToPt(Number(q('[data-st-pt]').value) || 7); m.close(); this.styleDialog(); }
    });
  },
  /** One font for the figure: the page font, every text and table, and (optionally) the text inside SVG graphs. */
  applyFigureFont(font, { texts = true, graphs = true } = {}) {
    const d = this.doc; this._record(); d.font = font;
    let nt = 0, ng = 0;
    if (texts) for (const o of walk(d.objects)) if ((o.type === 'text' || o.type === 'table') && o.font) { o.font = ''; nt++; }
    if (texts) d.letters = { ...d.letters, font: '' };
    if (graphs) {
      const done = new Map();
      for (const o of walk(d.objects)) {
        const a = isImage(o) ? d.assets[o.asset] : null; if (a?.mime !== 'image/svg+xml') continue;
        if (!done.has(o.asset)) { const t = svgFromDataUrl(a.data); if (t) { d.assets[o.asset] = { ...a, data: svgToDataUrl(setSvgFont(t, font)) }; this.imgs.delete(o.asset); ng++; } done.set(o.asset, true); }
      }
    }
    this.measure = this._measurer ? this._measurer() : this.measure;
    this._changed();
    this._toast(`Font set to ${font}${nt ? `; ${nt} text item${nt === 1 ? '' : 's'} now follow it` : ''}${ng ? `; text in ${ng} graph${ng === 1 ? '' : 's'} changed (sending a graph again brings back its own font)` : ''}.`);
  },
  scaleGraphsToPt(pt) {
    const d = this.doc, graphs = [...walk(d.objects)].filter(o => isImage(o) && !o.zoomOf && d.assets[o.asset]?.mime === 'image/svg+xml');
    if (!graphs.length) return; this._record(); let n = 0;
    for (const o of graphs) {
      const pts = graphTextPt(svgFromDataUrl(d.assets[o.asset].data) || '', o.trueW || o.w, o.w); if (!pts.length) continue;
      const count = new Map(); pts.forEach(p => count.set(p, (count.get(p) || 0) + 1));
      const main = [...count.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0], k = pt / main; if (Math.abs(k - 1) < 0.005) continue;
      const b = bounds(o, this.measure); o.w = r3(o.w * k); o.h = r3(o.h * k); followPins(d, o.id, b, bounds(o, this.measure), this.measure); n++;
    }
    this._changed(); this._toast(n ? `${n} graph${n === 1 ? '' : 's'} resized so their main text is ${pt} pt. Check the layout.` : `The graphs' main text is already ${pt} pt.`);
  },
  /** On-screen colour-vision preview of the page (CSS/SVG filter on the canvas). */
  setColourVision(type = 'none') {
    this.cvd = type;
    if (typeof document !== 'undefined' && !document.getElementById('pk-fm-cvd-defs')) {
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.id = 'pk-fm-cvd-defs'; s.setAttribute('width', '0'); s.setAttribute('height', '0'); s.setAttribute('aria-hidden', 'true'); s.style.position = 'absolute';
      s.innerHTML = ['deuteranopia', 'protanopia', 'tritanopia'].map(t => `<filter id="${CVD_FILTER_ID(t)}" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="${cvdFilterMatrix(t)}"/></filter>`).join('');
      document.body.appendChild(s);
    }
    if (this.canvas) this.canvas.style.filter = type === 'grey' ? 'grayscale(1)' : type && type !== 'none' ? `url(#${CVD_FILTER_ID(type)})` : '';
    this.container.querySelector('[data-act="style"]')?.setAttribute('aria-pressed', String(type !== 'none'));
    const h = this.container.querySelector('[data-hint]'); if (h && type !== 'none') h.textContent = `Preview: ${CVD_LABELS[type]} — Style › Colour vision to turn it off`;
    else this._hint();
  },

  // ── diagrams from numbers ──────────────────────────────────────────────
  diagramsDialog(kind = this._diagKind || 'band') {
    this._diagKind = kind;
    const S = this._diagState ||= {
      band: { rows: 'TiO2 (anatase), -7.25, -4.05\ng-C3N4, -6.10, -3.40', input: 'vacuum', pH: 0, axis: 'nhe', water: true },
      cf: { geometry: 'octahedral', n: 6, spin: 'high', ion: 'Fe^{2+}' },
      mo: { el: 'O', charge: 0 },
      cycle: { steps: '*, 0.52\n*OH, 1.35\n*O, 1.60\n*OOH, 1.45', unit: 'eV', clockwise: true },
      ptable: { values: 'Fe, 1.20\nCo, 0.95\nNi, 0.62\nCu, 0.30\nRu, 1.45\nRh, 1.10\nPd, 0.55\nIr, 1.30\nPt, 0.75', subset: 'd', cmap: 'viridis', label: 'ΔG_{O\\ast} (eV)', decimals: 2 },
      bz: { lattice: 'cF', a: 5.43, b: 5.43, c: 5.43, yaw: 25, pitch: 18, from: 'preset' },
      table: { cells: 'Site, ΔG_{H*} (eV), Bader charge (e)\nTop, 0.12, −0.31\nBridge, −0.05, −0.42\nHollow, −0.21, −0.55', rules: 'booktabs' },
      struct: {},
    };
    const s = S[kind], sel = (k, opts, v) => `<select data-dg="${k}">${Object.entries(opts).map(([a, b]) => `<option value="${esc(a)}" ${String(v) === String(a) ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
    const num = (k, v, extra = '') => `<input type="number" data-dg="${k}" value="${esc(v)}" step="any" ${extra}>`;
    const f = (label, ctl) => `<label class="fm-f${ctl.startsWith('<textarea') ? ' fm-col' : ''}"><span>${label}</span>${ctl}</label>`;
    const structs = [...walk(this.doc.objects)].filter(o => o.type === 'struct' && o.structure?.mat);
    const form = {
      band: `${f('Materials: name, VBM, CBM (one per line)', `<textarea data-dg="rows" rows="5">${esc(s.rows)}</textarea>`)}
        <div class="fm-row2">${f('Numbers are', sel('input', { vacuum: 'eV vs vacuum', nhe: 'V vs NHE (VB, CB potentials)' }, s.input))}${f('pH', num('pH', s.pH, 'min="0" max="14"'))}</div>
        <div class="fm-row2">${f('Right axis', sel('axis', { nhe: 'V vs NHE', rhe: 'V vs RHE', vacuum: 'none' }, s.axis))}<label class="fm-check"><input type="checkbox" data-dg="water" ${s.water ? 'checked' : ''}> Water redox levels</label></div>
        <p class="fm-note">E(vacuum) = −4.44 eV − e·U(NHE); RHE = NHE + 0.0591 V × pH. Two materials: type I / II / III is named.</p>`,
      cf: `<div class="fm-row2">${f('Geometry', sel('geometry', Object.fromEntries(Object.entries(CF_GEOMETRIES).map(([k, g]) => [k, g.label])), s.geometry))}${f('d electrons', num('n', s.n, 'min="0" max="10"'))}</div>
        <div class="fm-row2">${f('Spin', sel('spin', { high: 'High spin', low: 'Low spin' }, s.spin))}${f('Ion (optional, LaTeX)', `<input type="text" data-dg="ion" value="${esc(s.ion)}">`)}</div>
        <p class="fm-note">Level energies are schematic (angular-overlap values in Δo); the unpaired count, spin-only moment and CFSE follow from the filling.</p>`,
      mo: `<div class="fm-row2">${f('Element (X₂)', sel('el', Object.fromEntries(Object.keys(DIATOMIC_VALENCE).map(k => [k, `${k}₂`])), s.el))}${f('Charge', num('charge', s.charge, 'min="-2" max="2" step="1"'))}</div>
        <p class="fm-note">Valence MOs of second-row homonuclear diatomics; Li₂–N₂ use the s–p-mixed order (π below σ2p). Bond order and unpaired electrons are written under it.</p>`,
      cycle: `${f('Steps in order: state, ΔG to the next (optional)', `<textarea data-dg="steps" rows="5">${esc(s.steps)}</textarea>`)}
        <div class="fm-row2">${f('Unit', `<input type="text" data-dg="unit" value="${esc(s.unit)}">`)}<label class="fm-check"><input type="checkbox" data-dg="clockwise" ${s.clockwise ? 'checked' : ''}> Clockwise</label></div>`,
      ptable: `${f('Values: element, number (one per line, or paste two CSV columns)', `<textarea data-dg="values" rows="6">${esc(s.values)}</textarea>`)}
        <div class="fm-row2">${f('Show', sel('subset', PT_SUBSETS, s.subset))}${f('Colours', sel('cmap', CMAP_NAMES, s.cmap))}</div>
        <div class="fm-row2">${f('Colour-bar label', `<input type="text" data-dg="label" value="${esc(s.label)}">`)}${f('Decimals', num('decimals', s.decimals, 'min="0" max="4" step="1"'))}</div>`,
      bz: `<div class="fm-row2">${f('Cell', sel('from', { preset: 'Lattice type', ...(structs.length ? { struct: 'A structure on the figure' } : {}) }, s.from))}${s.from === 'struct' ? f('Structure', sel('structId', Object.fromEntries(structs.map(o => [o.id, o.name])), s.structId || structs[0]?.id)) : f('Lattice', sel('lattice', Object.fromEntries(Object.entries(LATTICES).map(([k, L]) => [k, L.label])), s.lattice))}</div>
        ${s.from === 'struct' ? '<p class="fm-note">The zone of the cell as given: use the primitive cell (a conventional fcc cell gives the simple-cubic zone).</p>' : `<div class="fm-row3">${(LATTICES[s.lattice]?.p || []).map(k => f(`${k} (Å)`, num(k, s[k], 'min="0.5"'))).join('')}</div>`}
        <div class="fm-row2">${f('Turn (°)', num('yaw', s.yaw))}${f('Tilt (°)', num('pitch', s.pitch))}</div>
        <p class="fm-note">Zone from the Wigner–Seitz construction of the reciprocal lattice; the k-path and labels are the band-path module's (same as the band-structure tools).</p>`,
      table: `${f('Cells (comma, tab or | between cells; first row = header; LaTeX works)', `<textarea data-dg="cells" rows="6">${esc(s.cells)}</textarea>`)}
        <div class="fm-row2">${f('Lines', sel('rules', { booktabs: 'Top, header and bottom rules', grid: 'Full grid', none: 'None' }, s.rules))}<span></span></div>`,
      struct: `<label class="btn btn-ghost">Open a structure file…<input type="file" data-dg-file accept="${STRUCTURE_ACCEPT}" hidden></label>
        <p class="fm-note">CIF, POSCAR/CONTCAR, Quantum ESPRESSO input/output, XSF, XYZ or MOL (up to ${MAX_STRUCT_ATOMS} atoms). Or use “Send to Figure Maker” in any 3D viewer. The drawing is vector (ball-and-stick); turn it, show the cell, use the same Å scale in several panels, or add a side view, in Properties.</p>`,
    }[kind];
    const m = this._dialog('Add a diagram', `<div class="fm-diag">
      <nav class="fm-diagnav" aria-label="Diagram type">${Object.entries(DIAGRAMS).map(([k, l]) => `<button type="button" class="${k === kind ? 'on' : ''}" data-dkind="${k}">${esc(l)}</button>`).join('')}</nav>
      <div class="fm-diagform">${form}<p class="fm-note fm-warn" data-dg-err hidden></p></div>
      <div class="fm-diagprev"><canvas data-dg-prev></canvas><p class="fm-note" data-dg-info></p></div></div>`,
    `<span class="fm-note">Made of ordinary lines, boxes and text you can change; its numbers go into Source data.</span><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-dg-add ${kind === 'struct' ? 'hidden' : ''}>Add to figure</button>`, 'fm-diagdlg');
    const q = x => m.el.querySelector(x);
    const build = () => this._buildDiagram(kind, s);
    const preview = () => {
      const err = q('[data-dg-err]'), info = q('[data-dg-info]'), cv = q('[data-dg-prev]'); if (!cv) return;
      try {
        const r = build(); err.hidden = true;
        const objs = r.objects, b = unionBox(objs.map(o => bounds(o, this.measure))), k = Math.min(360 / b.w, 300 / b.h, 60), dpr = window.devicePixelRatio || 1;
        cv.width = Math.round(b.w * k * dpr) + 2; cv.height = Math.round(b.h * k * dpr) + 2; cv.style.width = `${Math.round(b.w * k)}px`; cv.style.height = `${Math.round(b.h * k)}px`;
        const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawDoc(ctx, { ...newDoc('custom'), font: this.doc.font, page: { w: b.w, h: b.h, background: '#ffffff' }, objects: objs.map(o => moveObject(JSON.parse(JSON.stringify(o)), -b.x, -b.y)), letters: { show: false } }, { k, measure: this.measure });
        info.textContent = `${fmt(b.w)} × ${fmt(b.h)} cm${r.note ? ` · ${r.note}` : ''}`;
      } catch (e) { err.textContent = e.message || String(e); err.hidden = false; }
    };
    m.el.addEventListener('input', e => {
      const k = e.target.dataset.dg; if (!k) return;
      s[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? Number(e.target.value) : e.target.value;
      if (e.target.tagName === 'SELECT' && (k === 'lattice' || k === 'from')) { this.diagramsDialog(kind); return; }
      preview();
    });
    m.el.addEventListener('change', async e => {
      if (e.target.matches('[data-dg-file]')) {
        const file = e.target.files?.[0]; if (!file) return;
        try { const st = structureFromText(file.name, await file.text()); m.close(); this.addStructure(st, { name: st.name || file.name }); }
        catch (err) { showMessage(err.message || 'Could not read the structure.'); }
      } else if (e.target.dataset.dg && e.target.tagName === 'SELECT') m.el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    m.el.addEventListener('click', e => {
      const t = e.target.closest('[data-dkind]'); if (t) { this.diagramsDialog(t.dataset.dkind); return; }
      if (e.target.closest('[data-dg-add]')) {
        try { const r = build(); m.close(); this._insertDiagram(r, DIAGRAMS[kind]); }
        catch (err) { showMessage(err.message || String(err)); }
      }
    });
    if (kind !== 'struct') preview(); else { const p = q('.fm-diagprev'); if (p) p.hidden = true; }
  },
  _buildDiagram(kind, s) {
    if (kind === 'band') {
      const rows = String(s.rows).split(/\r?\n/).map(l => l.split(/[,;\t]/).map(c => c.trim())).filter(r => r.length >= 3 && r[0]).map(r => ({ name: r[0], vbm: Number(r[1].replace('−', '-')), cbm: Number(r[2].replace('−', '-')) }));
      const r = bandAlignment(rows, { input: s.input, pH: Number(s.pH) || 0, axis: s.axis, water: s.water });
      return { ...r, note: r.info.type ? `type ${r.info.type}` : '' };
    }
    if (kind === 'cf') { const r = crystalField(s.geometry, s.n, s.spin, { ion: s.ion }); return { ...r, note: `${r.info.unpaired} unpaired, μ = ${r.info.muSpinOnly.toFixed(2)} μB` }; }
    if (kind === 'mo') { const r = diatomicDiagram(s.el, s.charge); return { ...r, note: `bond order ${r.info.bondOrder}` }; }
    if (kind === 'cycle') {
      const steps = String(s.steps).split(/\r?\n/).filter(l => l.trim()).map(l => { const i = l.lastIndexOf(','); const v = i > 0 ? l.slice(i + 1).trim().replace('−', '-') : ''; return i > 0 && v !== '' && Number.isFinite(Number(v)) ? { label: l.slice(0, i).trim(), value: Number(v) } : { label: l.trim() }; });
      const r = catalyticCycle(steps, { unit: s.unit, clockwise: s.clockwise }); return { ...r, note: r.info ? `largest step ${r.info.largest.toFixed(2)} ${s.unit}` : '' };
    }
    if (kind === 'ptable') { const { values, unknown } = parseElementValues(String(s.values).replace(/−/g, '-')); const r = periodicHeatmap(values, { subset: s.subset, cmap: s.cmap, label: s.label, decimals: Number(s.decimals) || 0 }); return { ...r, note: `${Object.keys(values).length} values${unknown.length ? `; unknown: ${unknown.join(', ')}` : ''}` }; }
    if (kind === 'bz') {
      let A;
      if (s.from === 'struct') { const o = [...walk(this.doc.objects)].find(x => x.id === (s.structId || '') && x.type === 'struct') || [...walk(this.doc.objects)].find(x => x.type === 'struct' && x.structure?.mat); if (!o) throw new Error('No structure with a cell on the figure.'); const M = o.structure.mat; A = [0, 1, 2].map(j => [M[0][j], M[1][j], M[2][j]]); }
      else { const L = LATTICES[s.lattice]; A = L.rows({ a: Number(s.a) || 1, b: Number(s.b) || Number(s.a) || 1, c: Number(s.c) || Number(s.a) || 1 }); }
      const r = bzDiagram(A, { yaw: Number(s.yaw) || 0, pitch: Number(s.pitch) || 0 }); return { ...r, note: r.info.path.name };
    }
    if (kind === 'table') { const o = newObject('table', { cells: s.cells, rules: s.rules }); const rows = tableLayout(o, this.measure).rows; if (!rows.length) throw new Error('Type the table cells.'); o.h = r3(rows.length * o.size * CM_PER_PT * 1.9); o.w = r3(Math.max(4, tableLayout({ ...o, w: 1 }, this.measure).cols.length * 2.2)); return { objects: [o], data: [{ name: 'table.csv', text: rows.map(r => r.map(c => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n') + '\n' }] }; }
    throw new Error('Unknown diagram.');
  },
  /** Put a diagram on the figure: in the selected panel, else in free space, else the middle of the page. */
  _insertDiagram(r, label) {
    this._record();
    const objs = r.objects, b = unionBox(objs.map(o => bounds(o, this.measure)));
    const panel = this._selObjs().find(isPanel);
    let at;
    if (panel) at = [panel.x + panel.w / 2 - b.w / 2, panel.y + panel.h / 2 - b.h / 2];
    else at = freeSpot(this.doc, b.w, b.h, { measure: this.measure }) || [this.doc.page.w / 2 - b.w / 2, this.doc.page.h / 2 - b.h / 2];
    objs.forEach(o => moveObject(o, at[0] - b.x, at[1] - b.y));
    if (r.data?.length) objs[0].data = r.data;
    this.doc.objects.push(...objs); this.sel = objs.map(o => o.id); this.tab = 'props'; this._changed();
    const fits = !panel || (b.w <= panel.w && b.h <= panel.h);
    this._toast(`${label} added (${fmt(b.w)} × ${fmt(b.h)} cm)${fits ? '' : ' — larger than the panel: scale it with the corner handles (Shift keeps the shape)'}. Ungroup to change single parts; its numbers are in Source data.`);
  },

  // ── live structures ────────────────────────────────────────────────────
  /** Add a live structure. opts: { name, view, orientation:{dir, up}, at, w } */
  addStructure(structure, opts = {}) {
    if (!structure?.atoms?.length) { showMessage('This structure has no atoms.'); return null; }
    const st = { mat: structure.mat || null, atoms: structure.atoms.slice(0, MAX_STRUCT_ATOMS).map(a => ({ el: a.el, x: +a.x, y: +a.y, z: +a.z })), name: structure.name || opts.name || 'structure' };
    const view = opts.orientation?.dir ? rotFromCamera(opts.orientation.dir, opts.orientation.up || [0, 1, 0]) : st.mat ? axisView(st.mat, 'c') : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const o = newObject('struct', { name: opts.name || st.name, structure: st, view });
    const pr = projectStruct(o), panel = this._selObjs().find(isPanel);
    const target = panel ? { w: panel.w - 0.2, h: panel.h - 0.2 } : { w: Math.min(6, this.doc.page.w * 0.45), h: Math.min(6, this.doc.page.h * 0.6) };
    const k = Math.min(target.w / pr.w, target.h / pr.h); Object.assign(o, boxAtScale(o, k * 0.92, pr));
    const at = opts.at || (panel ? [panel.x + panel.w / 2 - o.w / 2, panel.y + panel.h / 2 - o.h / 2] : freeSpot(this.doc, o.w, o.h, { measure: this.measure }) || [this.doc.page.w / 2 - o.w / 2, this.doc.page.h / 2 - o.h / 2]);
    o.x = r3(at[0]); o.y = r3(at[1]);
    o.data = [{ name: `${safe(o.name)}.xyz`, text: `${st.atoms.length}\n${st.mat ? `Lattice="${[0, 1, 2].flatMap(j => [0, 1, 2].map(i => st.mat[i][j].toFixed(6))).join(' ')}" ` : ''}Properties=species:S:1:pos:R:3 ${st.name}\n${st.atoms.map(a => `${a.el} ${a.x.toFixed(6)} ${a.y.toFixed(6)} ${a.z.toFixed(6)}`).join('\n')}\n` }];
    this._record(); this.doc.objects.push(o); this.sel = [o.id]; this.tab = 'props'; this._changed();
    if (structure.atoms.length > MAX_STRUCT_ATOMS) this._toast(`Only the first ${MAX_STRUCT_ATOMS} of ${structure.atoms.length} atoms are drawn.`);
    return o;
  },
  _structHtml(o) {
    const s = structScale(o), b = (cmd, label, title = '') => `<button type="button" class="btn btn-ghost" data-cmd="${cmd}" ${title ? `title="${esc(title)}"` : ''}>${label}</button>`;
    const others = [...walk(this.doc.objects)].filter(x => x.type === 'struct' && x !== o).length;
    return this._sec('Structure', `<p class="fm-note">${esc(o.structure?.name || '')} · ${o.structure?.atoms?.length || 0} atoms · 1 Å = ${fmt(s, 3)} cm (${fmt(1 / s, 2)} Å per cm)</p>
      <div class="fm-btns">${o.structure?.mat ? `${b('stview:a', 'Along a')}${b('stview:b', 'Along b')}${b('stview:c', 'Along c')}` : `${b('stview:a', 'Along x')}${b('stview:b', 'Along y')}${b('stview:c', 'Along z')}`}</div>
      <div class="fm-btns">${b('stturn:y-15', '⟵ 15°', 'Turn left')}${b('stturn:y15', '15° ⟶', 'Turn right')}${b('stturn:x-15', '↑ 15°', 'Tilt up')}${b('stturn:x15', '↓ 15°', 'Tilt down')}${b('stturn:z15', '⟲ 15°', 'Turn in the page')}${b('stturn:x-90', 'Top ↔ side', 'Turn 90° about the horizontal')}</div>
      <div class="fm-checks"><label><input type="checkbox" data-k="o.cell" ${o.cell !== false ? 'checked' : ''} ${o.structure?.mat ? '' : 'disabled'}> Unit cell</label><label><input type="checkbox" data-k="o.bonds" ${o.bonds !== false ? 'checked' : ''}> Bonds</label><label><input type="checkbox" data-k="o.outline" ${o.outline !== false ? 'checked' : ''}> Outlines</label><label><input type="checkbox" data-k="o.shade" ${o.shade !== false ? 'checked' : ''}> Shading</label></div>
      <div class="fm-row2"><label class="fm-f"><span>Atom size</span><input type="number" data-k="o.atomScale" value="${o.atomScale ?? 0.4}" min="0.1" max="1.2" step="0.05"></label><label class="fm-f"><span>Bond width (pt)</span><input type="number" data-k="o.bondWidth" value="${o.bondWidth ?? 3}" min="0.5" max="10" step="0.5"></label></div>
      <div class="fm-btns">${b('stfit', 'Fit box', 'Shrink the box to the drawing (same scale)')}${others ? b('stsame', 'Same Å scale for all', 'Every structure on the figure gets this one’s cm per Å (centres stay)') : ''}${b('stside', 'Add side view', 'A copy turned 90°, at the same scale, next to it')}${b('stkey', 'Add element key')}</div>
      <p class="fm-note">Vector drawing: stays sharp in PDF/SVG. Resize the box to change the scale; the atoms keep their proportions.</p>`);
  },
  _structCmd(cmd, arg, o) {
    if (o?.type !== 'struct') return;
    if (cmd === 'stkey') { this.addElementKey(structElements(o), 'row'); return; }
    this._record();
    if (cmd === 'stview') { const s = structScale(o); o.view = axisView(o.structure.mat, arg); this._refit(o, s); }
    else if (cmd === 'stturn') { const ax = arg[0], deg = Number(arg.slice(1)); const s = structScale(o); o.view = turn(o.view, ax, deg); this._refit(o, s); }
    else if (cmd === 'stfit') this._refit(o, structScale(o));
    else if (cmd === 'stsame') { const s = structScale(o); [...walk(this.doc.objects)].filter(x => x.type === 'struct' && x !== o).forEach(x => this._refit(x, s)); this._toast(`All structures now at 1 Å = ${fmt(s, 3)} cm.`); }
    else if (cmd === 'stside') {
      const c = JSON.parse(JSON.stringify(o)); c.id = `o${Date.now().toString(36)}s`; c.name = `${o.name} (side)`; c.view = turn(o.view, 'x', -90); delete c.data;
      this._refit(c, structScale(o)); const at = freeSpot(this.doc, c.w, c.h, { measure: this.measure }); c.x = r3(at ? at[0] : o.x + o.w + 0.3); c.y = r3(at ? at[1] : o.y);
      if (!at && c.x + c.w > this.doc.page.w) { c.x = o.x; c.y = r3(o.y + o.h + 0.3); }
      this.doc.objects.push(c); this.sel = [c.id];
    }
    this._changed();
  },
  /** Box of a structure at a scale (cm per Å), keeping its centre. */
  _refit(o, s) { const cx = o.x + o.w / 2, cy = o.y + o.h / 2, B = boxAtScale(o, s); Object.assign(o, { w: B.w, h: B.h, x: r3(cx - B.w / 2), y: r3(cy - B.h / 2) }); },
  _tableHtml(o) {
    const sel = (k, opts, v) => `<select data-k="o.${k}">${Object.entries(opts).map(([a, b]) => `<option value="${a}" ${v === a ? 'selected' : ''}>${b}</option>`).join('')}</select>`;
    return this._sec('Table', `<label class="fm-f fm-col"><span>Cells (comma, tab or | between cells; one row per line; LaTeX works)</span><textarea data-k="o.cells" rows="5" data-tex>${esc(o.cells)}</textarea></label>
      <div class="fm-row2"><label class="fm-f"><span>Font</span><select data-k="o.font"><option value="">Figure font (${esc(this.doc.font)})</option>${FIG_FONTS.map(f => `<option ${o.font === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label><label class="fm-f"><span>Size (pt)</span><input type="number" data-k="o.size" value="${o.size}" min="4" step="0.5"></label></div>
      <div class="fm-row2"><label class="fm-f"><span>Lines</span>${sel('rules', { booktabs: 'Top, header, bottom', grid: 'Full grid', none: 'None' }, o.rules)}</label><label class="fm-f"><span>Cells</span>${sel('cellAlign', { center: 'Centred', left: 'Left', right: 'Right' }, o.cellAlign)}</label></div>
      <div class="fm-checks"><label><input type="checkbox" data-k="o.header" ${o.header ? 'checked' : ''}> First row is the header (bold)</label><label><input type="checkbox" data-k="o.firstLeft" ${o.firstLeft ? 'checked' : ''}> First column left</label></div>
      <div class="fm-row2"><label class="fm-f"><span>Text colour</span><input type="color" data-k="o.color" value="${esc(o.color || '#111111')}"></label><button type="button" class="btn btn-ghost" data-cmd="tblfit">Fit height to rows</button></div>
      <p class="fm-note">Columns share the width by their widest cell. Line colour and width are in Style.</p>`);
  },
  _extraProps(one) { if (one?.type === 'struct') return this._structHtml(one); if (one?.type === 'table') return this._tableHtml(one); return ''; },
  /** Structures sent from the 3D viewers become live structure objects. */
  _takeStructures(items) {
    const added = items.map(it => this.addStructure(it.structure, { name: it.name, orientation: it.orientation })).filter(Boolean);
    if (added.length) this._toast(`${added.length === 1 ? `“${added[0].name}”` : `${added.length} structures`} added as a live structure (vector). Turn it, show the cell or add a side view in Properties.`);
  },

  // ── export extras ──────────────────────────────────────────────────────
  _exportExtrasHtml() {
    const panels = panelOrder(this.doc).length, src = sourceDataFiles(this.doc, this.measure).files.length;
    return `<h4 class="fm-sub">Also</h4><div class="fm-btns">
      <button type="button" class="btn btn-ghost" data-extra="srcdata" ${src ? '' : 'disabled'} title="${src ? `${src} CSV file${src === 1 ? '' : 's'}: the data behind the graphs and diagrams, named by panel` : 'Graphs sent from the plotters carry their data'}">Source data (ZIP)</button>
      <button type="button" class="btn btn-ghost" data-extra="panels" ${panels ? '' : 'disabled'} title="Each panel as its own file, in the format above">Each panel (ZIP)</button>
      <button type="button" class="btn btn-ghost" data-extra="caption" title="“(a) … (b) …” from the panel captions">Caption text…</button>
      <button type="button" class="btn btn-ghost" data-extra="set" title="Figures 1…n and S1…Sn, exported together">Figure set…</button></div>`;
  },
  async _exportExtra(kind, opt) {
    if (kind === 'srcdata') return this.sourceDataZip();
    if (kind === 'caption') { this._modal?.close(); return this.captionDialog(); }
    if (kind === 'set') { this._modal?.close(); return this.figureSetDialog(); }
    if (kind === 'panels') return this.panelsZip(opt);
    return null;
  },
  /** Every panel as its own file (format of the export dialog) in a ZIP. */
  async panelsZip({ format = 'pdf', dpi = 600, transparent = false } = {}) {
    const L = panelLetters(this.doc), zip = new JSZip(); let n = 0;
    for (const p of panelOrder(this.doc)) {
      const d = panelDoc(this.doc, p), { blob, ext } = await this.exportBlob({ format, dpi, transparent, doc: d });
      zip.file(`${safe(this.doc.name)}_${String(L.get(p.id) || ++n).replace(/[()]/g, '') || n}.${ext}`, blob); n++;
    }
    const out = await zip.generateAsync({ type: 'blob' }), name = `${safe(this.doc.name)}_panels.zip`; this._download(out, name); this._toast(`Saved “${name}” (${n} panel${n === 1 ? '' : 's'}).`);
  },
  captionDialog() {
    const d = this.doc, st = d.letters?.style || 'a', make = () => combinedCaption(d, { title: d.captionTitle || '', style: /^\(/.test(st) ? '(a)' : st.endsWith(')') ? 'a)' : '(a)' });
    const caps = panelOrder(d).filter(p => String(p.caption || '').trim()).length;
    const m = this._dialog('Figure caption', `<label class="fm-f fm-col"><span>Title sentence</span><input type="text" data-cap-title value="${esc(d.captionTitle || '')}" placeholder="e.g. Oxygen evolution on Fe–N–C" data-focus></label>
      <label class="fm-f fm-col"><span>Caption (from the ${caps} panel caption${caps === 1 ? '' : 's'}; edit freely before copying)</span><textarea data-cap rows="6">${esc(make())}</textarea></label>
      <p class="fm-note">Panel captions are set per panel (Properties › Panel). LaTeX commands are copied as typed.</p>`,
    '<span></span><button type="button" class="btn btn-ghost" data-cap-txt>Save .txt</button><button type="button" class="btn btn-primary" data-cap-copy>Copy</button>', 'fm-capdlg');
    m.el.addEventListener('input', e => { if (e.target.matches('[data-cap-title]')) { d.captionTitle = e.target.value; this._save(); m.el.querySelector('[data-cap]').value = make(); } });
    m.el.addEventListener('click', async e => {
      const t = m.el.querySelector('[data-cap]').value;
      if (e.target.closest('[data-cap-copy]')) { try { await navigator.clipboard.writeText(t); this._toast('Caption copied.'); } catch { m.el.querySelector('[data-cap]').select(); this._toast('Select and copy the text (the clipboard is blocked here).'); } }
      if (e.target.closest('[data-cap-txt]')) this._download(new Blob([t], { type: 'text/plain' }), `${safe(d.name)}_caption.txt`);
    });
  },

  // ── figure set ─────────────────────────────────────────────────────────
  async figureSetDialog() {
    const list = await loadSet(), labels = setLabels(list), cur = this.doc.setId;
    const m = this._dialog('Figure set', `
      <p class="fm-note">Keep the paper's figures together — main figures 1…n and supplementary S1…Sn — and export them all at once. They are kept in this browser; Save (.pkfig) for a file.</p>
      ${list.length ? `<ol class="fm-setlist">${list.map((it, i) => `<li class="${it.id === cur ? 'on' : ''}"><b>${esc(labels[i])}</b> <span>${esc(it.name)}</span><small>${new Date(it.savedAt).toLocaleString()}</small>
        <span class="fm-btnrow"><button type="button" class="btn btn-ghost" data-set="open:${i}">Open</button><button type="button" class="btn btn-ghost" data-set="supp:${i}" title="Main ↔ supplementary">${it.supp ? '→ main' : '→ S'}</button><button type="button" class="fm-lb" data-set="up:${i}" ${i ? '' : 'disabled'} aria-label="Move up">↑</button><button type="button" class="fm-lb" data-set="down:${i}" ${i < list.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button><button type="button" class="fm-lb" data-set="del:${i}" aria-label="Remove">✕</button></span></li>`).join('')}</ol>` : '<p class="fm-note">Empty. Add the current figure to start.</p>'}
      <div class="fm-btns">${cur && list.some(it => it.id === cur) ? '<button type="button" class="btn btn-primary" data-set="update">Update this figure in the set</button>' : ''}<button type="button" class="btn btn-ghost" data-set="add">Add the current figure</button><button type="button" class="btn btn-ghost" data-set="addS">Add as supplementary</button></div>
      <h4 class="fm-sub">Export all</h4>
      <div class="fm-row2"><label class="fm-f"><span>Format</span><select data-set-fmt>${['pdf', 'svg', 'png', 'tiff'].map(f => `<option value="${f}" ${(this.exportOpt.format || 'pdf') === f ? 'selected' : ''}>${f.toUpperCase()}</option>`).join('')}</select></label><button type="button" class="btn btn-primary" data-set="export" ${list.length ? '' : 'disabled'}>Export the set (ZIP)</button></div>`,
    '<span></span><button type="button" class="btn btn-ghost" data-close>Close</button>', 'fm-setdlg');
    m.el.addEventListener('click', async e => {
      const b = e.target.closest('[data-set]'); if (!b) return;
      const [act, iS] = b.dataset.set.split(':'), i = Number(iS), L = await loadSet();
      const snap = () => { const c = JSON.parse(JSON.stringify(this.doc)); return serialiseDoc(c); };
      if (act === 'add' || act === 'addS') { const id = `f${Date.now().toString(36)}`; this.doc.setId = id; L.push({ id, name: this.doc.name || 'Figure', supp: act === 'addS', doc: snap(), savedAt: Date.now() }); }
      else if (act === 'update') { const it = L.find(x => x.id === this.doc.setId); if (it) Object.assign(it, { name: this.doc.name || it.name, doc: snap(), savedAt: Date.now() }); }
      else if (act === 'open') {
        const it = L[i]; if (!it) return;
        if (this.doc.objects.length && this.doc.setId !== it.id && !confirm(`Open “${it.name}”? The current figure is replaced (Undo brings it back${this.doc.setId ? '; update it in the set first to keep changes there' : ''}).`)) return;
        try { const d = parseDoc(it.doc); this._record(); d.assets = { ...this.doc.assets, ...d.assets }; d.setId = it.id; this.doc = d; this.sel = []; this.fit(); this._changed(); m.close(); this._toast(`Opened ${setLabels(L)[i]} “${it.name}”.`); } catch (err) { showMessage(err.message); }
        return;
      }
      else if (act === 'supp') L[i].supp = !L[i].supp;
      else if (act === 'up' && i > 0) [L[i - 1], L[i]] = [L[i], L[i - 1]];
      else if (act === 'down' && i < L.length - 1) [L[i + 1], L[i]] = [L[i], L[i + 1]];
      else if (act === 'del') { if (!confirm(`Remove “${L[i].name}” from the set? (The figure file itself is not deleted.)`)) return; L.splice(i, 1); }
      else if (act === 'export') {
        b.disabled = true; b.textContent = 'Exporting…';
        try {
          const fmtSel = m.el.querySelector('[data-set-fmt]').value, zip = new JSZip(), labs = setLabels(L);
          for (let k = 0; k < L.length; k++) { const d = parseDoc(L[k].doc), { blob, ext } = await this.exportBlob({ ...this.exportOpt, format: fmtSel, doc: d }); zip.file(`${safe(labs[k])}_${safe(L[k].name)}.${ext}`, blob); }
          const out = await zip.generateAsync({ type: 'blob' }), name = `${safe(this.doc.name || 'figures')}_set.zip`; this._download(out, name); this._toast(`Saved “${name}” (${L.length} figure${L.length === 1 ? '' : 's'}).`);
        } catch (err) { showMessage(err.message || 'Export failed.'); }
        b.disabled = false; b.textContent = 'Export the set (ZIP)'; return;
      }
      if (!(await storeSet(L))) { showMessage('Could not keep the set (browser storage is off or full).'); return; }
      this._save(); m.close(); this.figureSetDialog();
    });
  },
};

/** Free spot for a picture of a size, avoiding what is on the page and the pictures placed just before. */
export function freeBoxFor(doc, w, h, taken, measure) {
  const at = freeSpot(doc, w, h, { measure, taken }); return at ? { x: at[0], y: at[1], w, h } : null;
}
