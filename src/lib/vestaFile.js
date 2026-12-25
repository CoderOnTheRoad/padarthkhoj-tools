// ─────────────────────────────────────────────────────────────────────────────
// VESTA project files (.vesta, plain text): the structure and the look of a VESTA figure.
//   CELLP   a b c α β γ                       SYMOP   t1 t2 t3  r11 … r33  (ends with -1)
//   STRUC   n El label occ x y z …            ATOMT   n El radius R G B …   (element colours, 0–255)
//   SITET   n label radius R G B …            SBOND   n A1 A2 dmin dmax … radius width R G B
//   BOUND   x0 x1 y0 y1 z0 z1                 SCENE   4 × 4 view matrix
// The structure is handed to the CIF reader (symmetry expansion included), so atoms come out exactly as from a
// CIF of the same crystal. DOM-free; tested in node.
// ─────────────────────────────────────────────────────────────────────────────
import { ELEMENTS } from '../data/elements.js';

const num = s => Number(String(s).replace(/\(\d+\)$/, ''));
const isInt = s => /^-?\d+$/.test(s);
const elementOf = s => { const m = /^([A-Z][a-z]?)/.exec(String(s || '')); return m && ELEMENTS[m[1]] ? m[1] : (m && ELEMENTS[m[1][0]] ? m[1][0] : null); };
export const rgbHex = (r, g, b) => `#${[r, g, b].map(v => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, '0')).join('')}`;
export const isVesta = (name, text) => /\.vesta$/i.test(String(name || '')) || /^\s*#VESTA_FORMAT_VERSION/.test(String(text || '').slice(0, 200));

/** Read the sections of a .vesta file. Throws a readable error when it has no structure. */
export function parseVesta(text) {
  const lines = String(text || '').split(/\r?\n/);
  const sections = new Map();   // KEY → following lines up to the next section keyword
  let cur = null, titleNext = false, title = '';
  for (const raw of lines) {
    if (titleNext) { title = raw.trim(); titleNext = false; continue; }   // a title may be in capitals: never a keyword
    const m = /^([A-Z][A-Z0-9_]+)(\s.*)?$/.exec(raw);
    if (m && !/^\s/.test(raw)) { cur = m[1]; sections.set(cur, { head: (m[2] || '').trim(), body: [] }); if (cur === 'TITLE') titleNext = true; continue; }
    if (cur) sections.get(cur).body.push(raw);
  }
  const body = k => (sections.get(k)?.body || []).map(l => l.trim()).filter(Boolean);
  const tok = l => l.split(/\s+/);
  const out = { version: /#VESTA_FORMAT_VERSION\s+(\S+)/.exec(text)?.[1] || '', title };
  // cell
  const cp = body('CELLP')[0]; if (!cp) throw new Error('This .vesta file has no cell (CELLP).');
  const c = tok(cp).map(num); if (c.length < 6 || c.slice(0, 6).some(v => !Number.isFinite(v))) throw new Error('The cell (CELLP) of this .vesta file is not readable.');
  out.cell = { a: c[0], b: c[1], c: c[2], alpha: c[3], beta: c[4], gamma: c[5] };
  // symmetry operations (translation, then the 3 × 3 matrix by rows)
  out.symops = [];
  for (const l of body('SYMOP')) {
    const t = tok(l).map(Number); if (t[0] === -1 || t.length < 12 || t.some(v => !Number.isFinite(v))) break;
    out.symops.push({ t: t.slice(0, 3), R: [t.slice(3, 6), t.slice(6, 9), t.slice(9, 12)] });
  }
  if (!out.symops.length) out.symops.push({ t: [0, 0, 0], R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
  // sites
  out.sites = [];
  for (const l of body('STRUC')) {
    const t = tok(l); if (t.length < 7 || !isInt(t[0]) || Number(t[0]) <= 0) continue;
    const el = elementOf(t[1]); if (!el) continue;
    out.sites.push({ el, label: t[2], occ: num(t[3]), fx: num(t[4]), fy: num(t[5]), fz: num(t[6]) });
  }
  if (!out.sites.length) throw new Error('This .vesta file holds no atoms (STRUC).');
  // looks
  out.elements = {};
  for (const l of body('ATOMT')) { const t = tok(l); if (t.length < 6 || !isInt(t[0]) || Number(t[0]) <= 0) continue; const el = elementOf(t[1]); if (el) out.elements[el] = { radius: num(t[2]), colour: rgbHex(t[3], t[4], t[5]) }; }
  out.siteLooks = {};
  for (const l of body('SITET')) { const t = tok(l); if (t.length < 6 || !isInt(t[0]) || Number(t[0]) <= 0) continue; out.siteLooks[t[1]] = { radius: num(t[2]), colour: rgbHex(t[3], t[4], t[5]) }; }
  out.bonds = [];
  for (const l of body('SBOND')) {
    const t = tok(l); if (t.length < 5 || !isInt(t[0]) || Number(t[0]) <= 0) continue;
    const b = { a: t[1], b: t[2], min: num(t[3]), max: num(t[4]) };
    if (t.length >= 15) Object.assign(b, { radius: num(t[10]), width: num(t[11]), colour: rgbHex(t[12], t[13], t[14]) });
    out.bonds.push(b);
  }
  const bd = body('BOUND')[0]; if (bd) { const v = tok(bd).map(Number); if (v.length >= 6 && v.every(Number.isFinite)) out.bound = { x: [v[0], v[1]], y: [v[2], v[3]], z: [v[4], v[5]] }; }
  const sc = body('SCENE').slice(0, 3).map(l => tok(l).map(Number)); if (sc.length === 3 && sc.every(r => r.length >= 3 && r.slice(0, 3).every(Number.isFinite))) out.scene = sc.map(r => r.slice(0, 3));
  return out;
}

const term = (v, s) => (Math.abs(v) < 1e-9 ? '' : `${v < 0 ? '-' : '+'}${Math.abs(Math.abs(v) - 1) < 1e-9 ? '' : +Math.abs(v).toFixed(6)}${s}`);
const frac = v => { if (Math.abs(v) < 1e-9) return ''; for (const d of [2, 3, 4, 6, 8, 12]) { const n = Math.round(v * d); if (Math.abs(n / d - v) < 1e-6) return `${n < 0 ? '-' : '+'}${Math.abs(n)}/${d}`; } return `${v < 0 ? '-' : '+'}${Math.abs(v)}`; };
/** "x,y,z"-style text of a symmetry operation. */
export function symopText(op) {
  return op.R.map((row, i) => { const s = `${term(row[0], 'x')}${term(row[1], 'y')}${term(row[2], 'z')}${frac(op.t[i])}`.replace(/^\+/, ''); return s || '0'; }).join(',');
}

/** The structure of a parsed .vesta file as CIF text (symmetry included). */
export function vestaToCif(v) {
  const L = ['data_' + (v.title || 'vesta').replace(/\s+/g, '_'), `_cell_length_a ${v.cell.a}`, `_cell_length_b ${v.cell.b}`, `_cell_length_c ${v.cell.c}`,
    `_cell_angle_alpha ${v.cell.alpha}`, `_cell_angle_beta ${v.cell.beta}`, `_cell_angle_gamma ${v.cell.gamma}`,
    'loop_', '_symmetry_equiv_pos_as_xyz', ...v.symops.map(op => `'${symopText(op)}'`),
    'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_occupancy', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z',
    ...v.sites.map(s => `${s.label} ${s.el} ${Number.isFinite(s.occ) ? s.occ : 1} ${s.fx} ${s.fy} ${s.fz}`)];
  return `${L.join('\n')}\n`;
}

/**
 * The look of a VESTA figure for Image Studio: element colours, relative ball sizes (scale factors against our
 * default ball radius, normalised so the median element keeps its size), per-site colours where a site differs from
 * its element, bond pair rules (min/max distance, colour) and the viewing direction.
 */
export function vestaLook(v, ballRadius) {
  const els = Object.keys(v.elements).filter(el => v.sites.some(s => s.el === el));
  const ratios = els.map(el => ballRadius(el) / (v.elements[el].radius || 1)).filter(Number.isFinite).sort((a, b) => a - b);
  const k = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 1;
  const elements = Object.fromEntries(els.map(el => [el, { colour: v.elements[el].colour, scale: +((k * (v.elements[el].radius || 1)) / ballRadius(el)).toFixed(3) }]));
  const siteColours = Object.fromEntries(v.sites.filter(s => v.siteLooks[s.label] && v.elements[s.el] && v.siteLooks[s.label].colour !== v.elements[s.el].colour).map(s => [s.label, v.siteLooks[s.label].colour]));
  const pairs = {};
  for (const b of v.bonds) {
    const A = elementOf(b.a), B = elementOf(b.b); if (!A || !B || !(b.max > 0)) continue;
    const key = [A, B].sort().join('|'), old = pairs[key];
    pairs[key] = { min: old ? Math.min(old.min, b.min || 0) : b.min || 0, max: old ? Math.max(old.max, b.max) : b.max, ...(b.colour && b.colour !== '#7f7f7f' ? { colour: b.colour } : {}) };
  }
  let orientation = null;
  if (v.scene) {   // VESTA's view matrix: rows = screen right, up, towards the viewer (in the crystal's Cartesian frame)
    const R = v.scene, n = r => { const l = Math.hypot(...r) || 1; return r.map(x => x / l); };
    orientation = { dir: n(R[2]).map(x => (x ? -x : 0)), up: n(R[1]) };
  }
  return { elements, siteColours, pairs, orientation, colours: Object.fromEntries(els.map(el => [el, v.elements[el].colour])) };
}
