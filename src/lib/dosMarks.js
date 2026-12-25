// ─────────────────────────────────────────────────────────────────────────────
// DOS Plotter: occupation (∫DOS in the integration window) and band-centre values
// as marks on the plot — text boxes and centre lines that stay linked to the data.
//
//   p (no spin)  p_{occ}[−2, 0] = 3.42      ε_{p} = −1.95 eV
//   p↑ / p↓      p↑_{occ}[…] = 1.71          ε_{p↑} = −1.95 eV
//   p↑+↓         p↑+↓_{occ}[…] = 3.40        ε_{p↑+↓} = −1.93 eV
//   total        tot_{occ}, tot↑_{occ} …     ε_{tot}
//   components   d_{xy}↑_{occ}               ε_{d_{xy}↑}
// Values from the raw data (no smoothing), spin-down as |↓|, like the PDOS Analyzer's band analysis.
// ─────────────────────────────────────────────────────────────────────────────
import { channelSpin, interpolateAt, isTotalChannel } from './dosAnalysis.js';

/**
 * Area, centre and width of |ρ| in [eMin, eMax] (trapezoid on the raw grid, window ends interpolated) —
 * the same numbers as the PDOS Analyzer's band analysis (pdosStructure.bandMoments).
 */
export function windowMoments(energy, values, eMin, eMax) {
  const n = Math.min(energy.length, values.length), v = i => Math.abs(values[i]);
  const lo = Math.max(Math.min(eMin, eMax), energy[0]), hi = Math.min(Math.max(eMin, eMax), energy[n - 1]);
  if (!(n > 1) || !(hi > lo)) return { area: 0, centre: null, width: null };
  const pts = [[lo, Math.abs(interpolateAt(energy, values, lo))]];
  for (let i = 0; i < n; i += 1) if (energy[i] > lo && energy[i] < hi) pts.push([energy[i], v(i)]);
  pts.push([hi, Math.abs(interpolateAt(energy, values, hi))]);
  let area = 0, m1 = 0;
  for (let i = 1; i < pts.length; i += 1) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], dx = x1 - x0; area += dx * (y0 + y1) / 2; m1 += dx * (x0 * y0 + x1 * y1) / 2; }
  if (!(Math.abs(area) > 1e-14)) return { area, centre: null, width: null };
  const centre = m1 / area; let m2 = 0;
  for (let i = 1; i < pts.length; i += 1) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; m2 += (x1 - x0) * ((x0 - centre) ** 2 * y0 + (x1 - centre) ** 2 * y1) / 2; }
  return { area, centre, width: Math.sqrt(Math.max(0, m2 / area)) };
}

const ARROW = { none: '', up: '↑', down: '↓', sum: '↑+↓' };
const SUB = { dz2: 'd_{z^2}', 'dx2-y2': 'd_{x^2-y^2}', 'dx2y2': 'd_{x^2-y^2}' };

/** Orbital name in LaTeX-style text: s, p, d_{xy}, d_{z^2}, p_{x}, tot; anything else kept literally. */
export function orbitalName(base) {
  const b = String(base || '');
  if (isTotalChannel(b) || /^(ldos|total|tdos|dos)$/i.test(b)) return 'tot';
  if (SUB[b.toLowerCase()]) return SUB[b.toLowerCase()];
  const m = /^([spdf])([a-z0-9][a-z0-9-]*)$/i.exec(b);
  if (m) return `${m[1]}_{${m[2]}}`;
  if (/^[spdf]$/i.test(b)) return b;
  const cut = b.lastIndexOf('_');
  if (cut > 0) return `${b.slice(0, cut)} ${orbitalName(b.slice(cut + 1))}`;
  return b.replace(/[_^{}\\]/g, '');
}
/** Plain version for tables and file headers (no LaTeX marks). */
export const plainName = tex => String(tex).replace(/\\(.)/g, '$1').replace(/[_^{}]/g, '');

const trim = (v, d = 2) => { const s = Number(v).toFixed(d).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s.replace('-', '−'); };
const fmt = (v, d) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : Number(v).toFixed(d).replace('-', '−'));

/** "p↑_{occ}[−2, 0] = 1.71" (range optional). sub: the chosen name for ∫DOS on a plot, occ or ISW (integralName.js). */
export function occText(name, spin, value, { eMin, eMax, decimals = 2, range = true, suffix = '', sub = 'occ' } = {}) {
  return `${name}${ARROW[spin] || ''}_{${sub}}${suffix}${range ? `[${trim(eMin)}, ${trim(eMax)}]` : ''} = ${fmt(value, decimals)}`;
}
/** "ε_{p↑} = −1.95 eV". */
export function centreText(name, spin, value, { decimals = 2, suffix = '' } = {}) {
  return `ε_{${name}${ARROW[spin] || ''}}${suffix} = ${fmt(value, decimals)} eV`;
}

/**
 * Occupation, centre and width per curve of a panel, in the integration window. curves: the drawn curves
 * ({ key, name, energy, dataset, color, source? }); source = unsmoothed values before the curve's scale/offset
 * (else the dataset channel). Original values are used (overlay scale undone).
 * Rows: per dataset and orbital — one row without spin, or ↑, ↓ and ↑+↓.
 */
export function curveStats(curves, eMin, eMax, { shortNames = null } = {}) {
  const groups = new Map();
  for (const c of curves) {
    const data = c.source || c.dataset?.channels?.[c.name];
    if (c.key === 'diff' || !c.dataset || !data) continue;
    const { base, spin } = channelSpin(c.name);
    const id = c.dataset.id ?? c.dataset.name, gk = `${id}|${base}`;
    const f = c.dataset.overlayFactor || 1, raw = data.map(v => Math.abs(v / f));
    const g = groups.get(gk) || { id, datasetName: c.dataset.name, base, energy: c.energy, parts: {}, color: c.color };
    g.parts[spin === 'up' || spin === 'down' ? spin : 'none'] = { values: raw, color: c.color };
    if (spin !== 'down') g.color = c.color;
    groups.set(gk, g);
  }
  const rows = [];
  const names = [...groups.values()].map(g => orbitalName(g.base));
  for (const g of groups.values()) {
    const name = orbitalName(g.base);
    const clash = names.filter(n => n === name).length > 1;
    const suffix = clash ? `(${shortNames?.[g.id] ?? g.datasetName})` : '';
    const add = (spin, values, color) => {
      const m = windowMoments(g.energy, values, eMin, eMax);
      rows.push({ key: `${g.id}|${g.base}|${spin}`, datasetId: g.id, datasetName: g.datasetName, base: g.base, spin, name, suffix, color, occ: m.area, centre: m.centre, width: m.width, label: `${plainName(name)}${ARROW[spin]}${suffix ? ` ${suffix}` : ''}` });
    };
    if (g.parts.none) add('none', g.parts.none.values, g.parts.none.color);
    if (g.parts.up) add('up', g.parts.up.values, g.parts.up.color);
    if (g.parts.down) add('down', g.parts.down.values, g.parts.down.color);
    if (g.parts.up && g.parts.down) add('sum', g.parts.up.values.map((v, i) => v + (g.parts.down.values[i] ?? 0)), g.parts.up.color);
  }
  return rows;
}

/**
 * Bring linked marks up to date: occupation / centre texts (unless the text was edited by hand) and centre lines.
 * style.annotations[i].link = { kind: 'occ' | 'centre', key, edited }; style.refLines[i].link = { kind: 'centreLine', key, labelled }.
 */
export function refreshLinkedMarks(style, rows, { eMin, eMax, decimals = 2, range = true, sub = 'occ' } = {}) {
  const byKey = new Map(rows.map(r => [r.key, r]));
  let changed = false;
  (style.annotations || []).forEach(a => {
    if (!a.link || a.link.edited) return; const r = byKey.get(a.link.key); if (!r) return;
    const text = a.link.kind === 'centre' ? centreText(r.name, r.spin, r.centre, { decimals, suffix: r.suffix }) : occText(r.name, r.spin, r.occ, { eMin, eMax, decimals, range, suffix: r.suffix, sub });
    if (a.text !== text) { a.text = text; a.link.auto = text; changed = true; }
  });
  (style.refLines || []).forEach(l => {
    if (l.link?.kind !== 'centreLine') return; const r = byKey.get(l.link.key); if (!r || r.centre === null) return;
    const value = +r.centre.toFixed(4), label = l.link.labelled ? centreText(r.name, r.spin, r.centre, { decimals, suffix: r.suffix }) : '';
    if (l.value !== value || l.label !== label) { l.value = value; l.label = label; changed = true; }
  });
  return changed;
}
