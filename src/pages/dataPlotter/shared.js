// Data Plotter: constants and small helpers shared by the page and its parts.
import { formatDate } from '../../lib/dataImport.js';
import { newFigure } from '../../lib/plotCore.js';
import { regenGridSheet } from '../../lib/plotStats.js';
import { parseBoxRows } from '../../lib/plotSchematic.js';

export const STORE = 'pk-dataplotter-v1', TEMPLATES = 'pk-dataplotter-templates-v1', FOLDS = 'pk-dataplotter-folds-v1', SCHCLIP = 'pk-dataplotter-shapes-clip';
export const PLOT_ICONS = {
  line: '<path d="M4 17l5-6 4 3 7-8"/>', scatter: '<circle cx="6" cy="16" r="1.6"/><circle cx="10" cy="11" r="1.6"/><circle cx="14" cy="13" r="1.6"/><circle cx="18" cy="7" r="1.6"/>',
  linesym: '<path d="M5 17l5-6 4 3 6-8"/><circle cx="10" cy="11" r="1.6"/><circle cx="14" cy="14" r="1.6"/>', column: '<path d="M6 19v-7M10 19V8M14 19v-5M18 19V6"/>',
  area: '<path d="M4 19l5-7 4 3 7-8v12z"/>', step: '<path d="M4 18h4v-5h4v-4h4V6h4"/>', hist: '<path d="M4 20V13h3v7M7 20V8h3v12M10 20V5h3v15M13 20V10h3v10M16 20v-5h3v5"/>',
  box: '<rect x="5" y="8" width="5" height="8" rx="1"/><path d="M7.5 4v4M7.5 16v4M6 12h3"/><rect x="14" y="6" width="5" height="7" rx="1"/><path d="M16.5 3v3M16.5 13v5M15 9.5h3"/>', violin: '<path d="M12 3c-3 4-5 6-5 9s2 5 5 9c3-4 5-6 5-9s-2-5-5-9z"/>',
  stem: '<path d="M4 12h16M7 12V6M11 12v5M15 12V8M19 12v3"/><circle cx="7" cy="6" r="1.4"/><circle cx="11" cy="17" r="1.4"/><circle cx="15" cy="8" r="1.4"/>',
  barh: '<path d="M4 4v16M4 7h10M4 11h15M4 15h7M4 19h12"/>', dotrow: '<path d="M3 7h18M3 12h18M3 17h18" opacity=".35"/><circle cx="9" cy="7" r="1.6"/><circle cx="14" cy="12" r="1.6"/><circle cx="7" cy="17" r="1.6"/><path d="M12 5.2l1.8 1.8-1.8 1.8-1.8-1.8z"/>',
  strip: '<circle cx="7" cy="9" r="1.2"/><circle cx="8.5" cy="13" r="1.2"/><circle cx="6" cy="15" r="1.2"/><circle cx="16" cy="6" r="1.2"/><circle cx="17.5" cy="10" r="1.2"/><circle cx="15" cy="12" r="1.2"/><path d="M4 12h6M13 9h6"/>',
  heatmap: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 10h16M4 15h16M9.5 4v16M15 4v16"/>', contour: '<ellipse cx="12" cy="12" rx="8" ry="6"/><ellipse cx="12" cy="12" rx="4.5" ry="3"/><circle cx="12" cy="12" r="1"/>',
};
/** Category colours of the study (§8 of the SAC plotter brief); edited in Page → Category colours. */
export const PALETTE_PRESETS = {
  model: { label: 'Models', text: 'MLR=#2a78d6; SVR=#eb6834; RFR=#1baf7a; Symbolic=#eda100; sym=#eda100' },
  metal: { label: 'Metals', text: 'V=#6250d6; Cr=#2a78d6; Mn=#1baf7a; Fe=#eda100; Co=#eb6834; Ni=#e34948; Cu=#8a5a2b' },
  site: { label: 'Site types', text: 'C4=#2a78d6; N4=#eb6834; N3C=#1baf7a; N2C2=#eda100; NC3=#e87ba4; pc_system=#008300; pc_amine=#6250d6; tcnq=#e34948' },
  set: { label: 'Data sets', text: 'train=#cfcfcb; test=#0d366b; hold-out=#e34948; kept=#86b6ef; outlier=#e34948' },
};
export const SHORTCUTS = [['Ctrl/⌘ + Z', 'Undo'], ['Ctrl/⌘ + Shift + Z, Ctrl + Y', 'Redo'], ['Ctrl/⌘ + S', 'Save the project file'], ['Ctrl/⌘ + E', 'Export the figure'], ['Ctrl/⌘ + Shift + P', 'Plot setup'], ['Ctrl/⌘ + Shift + C', 'Copy the figure (PNG)'],
  ['R', 'Rescale to the data'], ['Z', 'Zoom box on / off'], ['1 · 2 · 3', 'Show sheet · both · graph'], ['Delete', 'Remove the selected plot, text or shape (or the selected columns / cells in the sheet)'],
  ['Esc', 'Leave zoom, clear the selection'], ['Right-click', 'Menu for a column, cells or the graph'], ['?', 'This list']];
export const ROLES = { X: 'X', Y: 'Y', Z: 'Z', yEr: 'yEr', xEr: 'xEr', L: 'Label', N: '—' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
export const fmt = v => (typeof v === 'number' ? (Math.abs(v) >= 1e6 || (Math.abs(v) < 1e-4 && v !== 0) ? v.toExponential(4) : String(+v.toPrecision(10))) : v ?? '');
/** A cell as shown: the column's number format (auto, fixed decimals or scientific). */
export const fmtCell = (v, c) => (c?.bool && typeof v === 'number' ? (v ? 'True' : 'False') : c?.date && typeof v === 'number' ? formatDate(v) : typeof v !== 'number' || !c?.format || c.format === 'auto' ? fmt(v) : c.format === 'sci' ? v.toExponential(c.digits ?? 3) : v.toFixed(c.digits ?? 3));
export const uid = () => Math.random().toString(36).slice(2, 9);
export const opts = (map, cur) => Object.entries(map).map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(cur) ? 'selected' : ''}>${esc(l)}</option>`).join('');
export const download = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
export const loadJSZip = () => import('jszip').then(m => m.default || m);
export const MAX_ROWS_SHOWN = 1000;

/** Page position → data value for an axis map (handles log, reversed and broken axes). */
export function invertMap(lay, scale, px, map) {
  if (!map || !lay) return null;
  const N = 400, lo = lay.lo, hi = lay.hi;
  const at = t => (scale === 'log' ? 10 ** (Math.log10(lo) + t * (Math.log10(hi) - Math.log10(lo))) : lo + t * (hi - lo));
  let best = null;
  for (let i = 0; i <= N; i++) { const v = at(i / N), q = map(v); if (Number.isFinite(q) && (!best || Math.abs(q - px) < best.d)) best = { d: Math.abs(q - px), v, i }; }
  if (!best) return null;
  // refine between neighbours
  let a = at(Math.max(0, best.i - 1) / N), b = at(Math.min(N, best.i + 1) / N);
  for (let k = 0; k < 40; k++) { const m = (a + b) / 2, qa = map(a), qm = map(m); if (!Number.isFinite(qm) || !Number.isFinite(qa)) break; if ((qa - px) * (qm - px) <= 0) b = m; else a = m; }
  return (a + b) / 2;
}

export function newGraph(name, figure = newFigure()) { return { id: uid(), name, figure }; }
/** Older projects had one figure; now a project has graphs. */
export function normaliseProject(p) {
  // every other field (category colours, markup rule, …) is kept as it is; projects saved before the rule changed
  // (no shortMarkup field) keep bare _x / ^x as sub/superscripts until the user switches
  const out = { ...p, shortMarkup: p.shortMarkup ?? true, reports: p.reports || [], log: p.log || [], sheets: p.sheets, graphs: p.graphs?.length ? p.graphs : [newGraph('Graph1', { ...newFigure(), ...(p.figure || {}) })], active: p.active, graph: p.graph, savedAt: p.savedAt || 0 };
  out.graphs.forEach(g => { g.figure = { ...newFigure(), ...g.figure }; ['x', 'y', 'y2'].forEach(a => { if (g.figure[a].mirror === true) g.figure[a].mirror = 'ticks'; else if (g.figure[a].mirror === false) g.figure[a].mirror = 'off'; }); });
  out.sheets.forEach(regenGridSheet);   // grids are saved as formula + range
  if (!out.sheets.some(s => s.id === out.active)) out.active = out.sheets[0].id;
  if (!out.graphs.some(g => g.id === out.graph)) out.graph = out.graphs[0].id;
  return out;
}
/** Tiny IndexedDB key–value store for the project (no size limit worth worrying about). */
export function idb(op, value) {
  return new Promise(resolve => {
    try {
      const req = indexedDB.open('pk-dataplotter', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result, tx = db.transaction('kv', op === 'get' ? 'readonly' : 'readwrite'), st = tx.objectStore('kv');
        const r = op === 'get' ? st.get('project') : op === 'put' ? st.put(value, 'project') : st.delete('project');
        r.onsuccess = () => resolve(op === 'get' ? r.result : true); r.onerror = () => resolve(null);
        tx.oncomplete = () => db.close();
      };
    } catch { resolve(null); }
  });
}

export function newSheet(name, columns = []) { return { id: uid(), name, columns }; }
export function newColumn(role = 'Y', values = []) { return { name: '', units: '', comment: '', role, values, formula: '' }; }
/** Energy-box rows from the panel's text (the textarea of the selected diagram). */
export function parseBoxRowsKeep(text, old) { const rows = parseBoxRows(text); return rows.length ? rows : old; }

/** Roles after an import: first numeric column X, the rest Y, text columns Label. */
export function assignRoles(columns) {
  let x = false;
  const ERR = /(^|[^a-z])(err|error|errors|σ|sigma|std|stdev|sd|s\.d\.|uncert|uncertainty|±|noise|dev)([^a-z]|$)/i;
  columns.forEach(c => {
    if (c.text) c.role = 'L';
    else if (!x) { c.role = 'X'; x = true; }
    else c.role = ERR.test(c.name || '') ? 'yEr' : 'Y';
  });
  return columns;
}
