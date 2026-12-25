// ─────────────────────────────────────────────────────────────────────────────
// Figure Maker: diagrams made from your numbers (computational chemistry / materials).
// Each function returns { objects: [group], data: [{ name, text }], info } — the drawing is made of ordinary
// lines, boxes, arrows and texts (so every part can be changed afterwards) and `data` is its source data.
// DOM-free (tested in node). Lengths in cm, text sizes in pt.
// ─────────────────────────────────────────────────────────────────────────────
import { newObject, estimateText } from './figureModel.js';
import { bandPathForCell, labelName, reciprocal } from './bandPath.js';

const r3 = v => Math.round(v * 1000) / 1000;
const fmt = (v, d = 2) => (Number.isFinite(v) ? (v < 0 ? `−${Math.abs(v).toFixed(d)}` : v.toFixed(d)) : '');
const csvq = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = rows => rows.map(r => r.map(csvq).join(',')).join('\n') + '\n';

function T(text0, x, y, { size = 8, align = 'left', color = '#111111', bold = false, italic = false, vmid = true } = {}) {
  const text = String(text0).replace(/(^|[^\\])\*/g, '$1\\*').replace(/(^|[^\\])\*/g, '$1\\*');   // * (adsorbates, antibonding) is a star, not italics
  const h = estimateText({ text, size }).h;
  return newObject('text', { text, x: r3(x), y: r3(vmid ? y - h / 2 : y), size, color, bold, italic, align });
}
const L = (x1, y1, x2, y2, o = {}) => newObject(o.arrow ? 'arrow' : 'line', { points: [[x1, y1], [x2, y2]], stroke: o.stroke || '#111111', width: o.width ?? 1, dash: o.dash || 'solid', arrowStart: o.both ? 'triangle' : 'none', arrowEnd: o.arrow ? 'triangle' : 'none', headSize: o.head ?? 0.8 });
const R = (x, y, w, h, o = {}) => newObject('rect', { x: r3(x), y: r3(y), w: r3(w), h: r3(h), fill: o.fill || 'none', stroke: o.stroke || '#111111', width: o.width ?? 0.75 });
const group = (name, children, extra = {}) => ({ ...newObject('group', { name, children }), ...extra });

// ═══ Band alignment ══════════════════════════════════════════════════════════
export const E_NHE_VAC = -4.44;   // E(vacuum) of the standard hydrogen electrode, eV (Trasatti 1986)
export const NERNST = 0.0591;     // V per pH unit at 298 K
/** Potential vs NHE (V) ↔ energy vs vacuum (eV). */
export const vacToNhe = E => -E + E_NHE_VAC;
export const nheToVac = U => -U + E_NHE_VAC;
/** Water redox levels (eV vs vacuum) at a pH: H⁺/H₂ (0 V vs RHE) and O₂/H₂O (1.23 V vs RHE). */
export const waterLevels = (pH = 0) => ({ h2: nheToVac(-NERNST * pH), o2: nheToVac(1.229 - NERNST * pH) });

/** Band-alignment type of two materials (I straddling, II staggered, III broken gap). */
export function alignmentType(a, b) {
  if (a.cbm < b.vbm || b.cbm < a.vbm) return 'III';
  const inA = b.cbm <= a.cbm && b.vbm >= a.vbm, inB = a.cbm <= b.cbm && a.vbm >= b.vbm;
  return inA || inB ? 'I' : 'II';
}

/**
 * rows: [{ name, vbm, cbm }] in eV vs vacuum (input 'vacuum') or in V vs NHE (input 'nhe': vbm = VB potential, the
 * more positive number). opts: { input, pH, water, axis 'vacuum' | 'nhe' | 'rhe', x, y, width, height, size }.
 */
export function bandAlignment(rows, opts = {}) {
  const o = { input: 'vacuum', pH: 0, water: true, axis: 'nhe', x: 1, y: 1, width: 8, height: 6.5, size: 8, ...opts };
  const mats = rows.map(r => {
    const vbm = o.input === 'nhe' ? nheToVac(Number(r.vbm)) : Number(r.vbm), cbm = o.input === 'nhe' ? nheToVac(Number(r.cbm)) : Number(r.cbm);
    return { name: String(r.name || '').trim() || 'material', vbm: Math.min(vbm, cbm), cbm: Math.max(vbm, cbm) };
  }).filter(m => Number.isFinite(m.vbm) && Number.isFinite(m.cbm));
  if (!mats.length) throw new Error('Give at least one material with VBM and CBM.');
  const w = waterLevels(o.pH);
  const lo = Math.min(...mats.map(m => m.vbm), ...(o.water ? [w.o2] : [])) - 0.6, hi = Math.max(...mats.map(m => m.cbm), ...(o.water ? [w.h2] : [])) + 0.6;
  const left = o.x + 1.4, right = o.x + o.width - (o.axis === 'vacuum' ? 0.3 : 1.4), top = o.y + (rows.length === 2 ? 0.8 : 0.3), bottom = o.y + o.height - 0.9;
  const Y = E => top + (hi - E) / (hi - lo) * (bottom - top);
  const kids = [];
  // axes: left energy vs vacuum, right potential vs NHE / RHE
  kids.push(L(left, top, left, bottom));
  const step = hi - lo > 4 ? 1 : 0.5;
  for (let e = Math.ceil(lo / step) * step; e <= hi + 1e-9; e += step) { kids.push(L(left - 0.12, Y(e), left, Y(e))); kids.push(T(fmt(e, step < 1 ? 1 : 0), left - 0.18, Y(e), { size: o.size - 1, align: 'right' })); }
  kids.push({ ...T('E vs vacuum (eV)', o.x + 0.1, (top + bottom) / 2, { size: o.size, align: 'center' }), rot: -90 });
  if (o.axis !== 'vacuum') {
    const pot = E => (o.axis === 'rhe' ? vacToNhe(E) + NERNST * o.pH : vacToNhe(E));
    kids.push(L(right, top, right, bottom));
    const p0 = Math.ceil(pot(hi) / step) * step;
    for (let u = p0; u <= pot(lo) + 1e-9; u += step) { const E = o.axis === 'rhe' ? nheToVac(u - NERNST * o.pH) : nheToVac(u); kids.push(L(right, Y(E), right + 0.12, Y(E))); kids.push(T(fmt(u, step < 1 ? 1 : 0), right + 0.18, Y(E), { size: o.size - 1 })); }
    kids.push({ ...T(`U vs ${o.axis === 'rhe' ? 'RHE' : 'NHE'} (V)`, o.x + o.width - 0.15, (top + bottom) / 2, { size: o.size, align: 'center' }), rot: 90 });
  }
  // materials
  const n = mats.length, slot = (right - left) / n, bw = Math.min(1.6, slot * 0.62), cap = 0.45;
  mats.forEach((m, i) => {
    const cx = left + slot * (i + 0.5), x = cx - bw / 2;
    kids.push(R(x, Y(m.cbm) - cap, bw, cap, { fill: '#bcd7f2', stroke: '#2b6cb0' }));
    kids.push(R(x, Y(m.vbm), bw, cap, { fill: '#f6cfa6', stroke: '#c05621' }));
    kids.push(T(fmt(m.cbm), cx, Y(m.cbm) - cap - 0.22, { size: o.size - 1, align: 'center' }));
    kids.push(T(fmt(m.vbm), cx, Y(m.vbm) + cap + 0.22, { size: o.size - 1, align: 'center' }));
    kids.push(L(cx, Y(m.cbm) + 0.05, cx, Y(m.vbm) - 0.05, { both: true, arrow: true, width: 0.6, head: 0.6 }));
    kids.push(T(`${(m.cbm - m.vbm).toFixed(2)} eV`, cx + 0.1, (Y(m.cbm) + Y(m.vbm)) / 2, { size: o.size - 1 }));
    kids.push(T(m.name, cx, bottom + 0.45, { size: o.size, align: 'center' }));
  });
  if (o.water) {
    [['h2', 'H⁺/H₂'], ['o2', 'O₂/H₂O']].forEach(([k, label]) => {
      kids.push(L(left, Y(w[k]), right, Y(w[k]), { dash: 'dash', stroke: '#2f855a', width: 0.75 }));
      kids.push(T(label, left + 0.08, Y(w[k]) - 0.2, { size: o.size - 1, color: '#2f855a' }));
    });
  }
  const type = n === 2 ? alignmentType(mats[0], mats[1]) : null;
  if (type) kids.push(T(`Type ${type} (${{ I: 'straddling', II: 'staggered', III: 'broken gap' }[type]})`, (left + right) / 2, o.y + 0.3, { size: o.size, align: 'center', italic: true }));
  const data = [['material', 'VBM_eV_vs_vacuum', 'CBM_eV_vs_vacuum', 'gap_eV', 'VB_V_vs_NHE', 'CB_V_vs_NHE', `VB_V_vs_RHE_pH${o.pH}`, `CB_V_vs_RHE_pH${o.pH}`],
    ...mats.map(m => [m.name, m.vbm.toFixed(4), m.cbm.toFixed(4), (m.cbm - m.vbm).toFixed(4), vacToNhe(m.vbm).toFixed(4), vacToNhe(m.cbm).toFixed(4), (vacToNhe(m.vbm) + NERNST * o.pH).toFixed(4), (vacToNhe(m.cbm) + NERNST * o.pH).toFixed(4)]),
    [], [`# E(vacuum) of NHE = ${E_NHE_VAC} eV; RHE = NHE + ${NERNST} V × pH; water levels at pH ${o.pH}: H+/H2 ${w.h2.toFixed(3)} eV, O2/H2O ${w.o2.toFixed(3)} eV vs vacuum`]];
  return { objects: [group('Band alignment', kids)], data: [{ name: 'band_alignment.csv', text: csv(data) }], info: { type, water: w, mats } };
}

// ═══ Crystal-field splitting and MO diagrams ═════════════════════════════════
/** Relative d-orbital energies (units of Δo) for common geometries (angular-overlap / textbook values, schematic). */
export const CF_GEOMETRIES = {
  octahedral: { label: 'Octahedral (Oh)', delta: 'Δ_{o}', levels: [['t_{2g}', -0.4, ['d_{xy}', 'd_{xz}', 'd_{yz}']], ['e_{g}', 0.6, ['d_{z^{2}}', 'd_{x^{2}−y^{2}}']]] },
  tetrahedral: { label: 'Tetrahedral (Td)', delta: 'Δ_{t}', levels: [['e', -0.267, ['d_{z^{2}}', 'd_{x^{2}−y^{2}}']], ['t_{2}', 0.178, ['d_{xy}', 'd_{xz}', 'd_{yz}']]] },
  'square-planar': { label: 'Square planar (D4h)', delta: 'Δ', levels: [['e_{g}', -0.514, ['d_{xz}', 'd_{yz}']], ['a_{1g}', -0.428, ['d_{z^{2}}']], ['b_{2g}', 0.228, ['d_{xy}']], ['b_{1g}', 1.228, ['d_{x^{2}−y^{2}}']]] },
  'square-pyramidal': { label: 'Square pyramidal (C4v)', delta: 'Δ', levels: [['e', -0.457, ['d_{xz}', 'd_{yz}']], ['b_{2}', -0.086, ['d_{xy}']], ['a_{1}', 0.086, ['d_{z^{2}}']], ['b_{1}', 0.914, ['d_{x^{2}−y^{2}}']]] },
  'trigonal-bipyramidal': { label: 'Trigonal bipyramidal (D3h)', delta: 'Δ', levels: [["e''", -0.272, ['d_{xz}', 'd_{yz}']], ["e'", -0.082, ['d_{xy}', 'd_{x^{2}−y^{2}}']], ["a_{1}'", 0.707, ['d_{z^{2}}']]] },
  'free-ion': { label: 'Free ion (spherical)', delta: '', levels: [['d', 0, ['d', 'd', 'd', 'd', 'd']]] },
};

/**
 * Fill n d electrons into the levels. spin 'high': one electron in every orbital (lowest first) before pairing;
 * 'low': each level is filled (Hund's rule inside it) before the next. Returns [{ level, occ: [0|1|2…] }] and counts.
 */
export function fillD(geometry, n, spin = 'high') {
  const G = CF_GEOMETRIES[geometry]; if (!G) throw new Error(`Unknown geometry “${geometry}”.`);
  const N = Math.max(0, Math.min(10, Math.round(Number(n) || 0)));
  const levels = [...G.levels].sort((a, b) => a[1] - b[1]).map(([name, e, orbs]) => ({ name, e, orbs, occ: orbs.map(() => 0) }));
  let left = N;
  if (spin === 'low') {
    for (const L2 of levels) { for (let pass = 0; pass < 2; pass++) L2.occ.forEach((_, i) => { if (left > 0 && L2.occ[i] === pass) { L2.occ[i]++; left--; } }); }
  } else {
    for (let pass = 0; pass < 2; pass++) for (const L2 of levels) L2.occ.forEach((_, i) => { if (left > 0 && L2.occ[i] === pass) { L2.occ[i]++; left--; } });
  }
  const unpaired = levels.reduce((t, L2) => t + L2.occ.filter(v => v === 1).length, 0);
  return { levels, unpaired, muSpinOnly: Math.sqrt(unpaired * (unpaired + 2)), cfse: Math.round(levels.reduce((t, L2) => t + L2.e * L2.occ.reduce((a, b) => a + b, 0), 0) * 1e6) / 1e6 || 0 };
}

function spinPair(kids, cx, y, occ, h = 0.42) {
  const off = 0.11;
  if (occ >= 1) kids.push(L(cx - (occ === 2 ? off : 0), y - 0.04, cx - (occ === 2 ? off : 0), y - h, { arrow: true, width: 0.9, head: 0.55 }));
  if (occ === 2) kids.push(L(cx + off, y - h, cx + off, y - 0.04, { arrow: true, width: 0.9, head: 0.55 }));
}

/** Crystal-field splitting diagram. opts: { x, y, width, height, size, title, ion } (ion e.g. "Fe²⁺"). */
export function crystalField(geometry, n, spin = 'high', opts = {}) {
  const o = { x: 1, y: 1, width: 7, height: 5.5, size: 8, ...opts }, G = CF_GEOMETRIES[geometry];
  const r = fillD(geometry, n, spin), es = r.levels.map(l => l.e), lo = Math.min(...es), hi = Math.max(...es);
  const top = o.y + 0.9, bottom = o.y + o.height - 0.9, span = hi - lo || 1;
  const Y = e => (hi === lo ? (top + bottom) / 2 : bottom - (e - lo) / span * (bottom - top));
  const kids = [], ow = 0.7, gap = 0.18, x0 = o.x + 1.3;
  r.levels.forEach(l => {
    const total = l.orbs.length * ow + (l.orbs.length - 1) * gap, sx = x0 + (o.width - 3.2 - total) / 2;
    l.orbs.forEach((name, i) => {
      const x = sx + i * (ow + gap), y = Y(l.e);
      kids.push(L(x, y, x + ow, y, { width: 1.25 }));
      spinPair(kids, x + ow / 2, y, l.occ[i]);
      kids.push(T(name, x + ow / 2, y + 0.25, { size: o.size - 2, align: 'center' }));
    });
    kids.push(T(l.name, sx + total + 0.25, Y(l.e), { size: o.size }));
  });
  if (G.delta && r.levels.length > 1) {
    const bx = o.x + 0.75; kids.push(L(bx, Y(hi), bx, Y(lo), { arrow: true, both: true, width: 0.75, head: 0.6 })); kids.push(T(G.delta, bx - 0.12, (Y(hi) + Y(lo)) / 2, { size: o.size, align: 'right' }));
  }
  const head = `${o.ion ? `${o.ion}, ` : ''}d^{${r.levels.reduce((t, l) => t + l.occ.reduce((a, b) => a + b, 0), 0)}}${geometry === 'free-ion' ? '' : `, ${spin} spin`} — ${G.label}`;
  kids.push(T(head, o.x + o.width / 2, o.y + 0.35, { size: o.size, align: 'center', bold: true }));
  kids.push(T(`${r.unpaired} unpaired e⁻ · μ_{so} = ${r.muSpinOnly.toFixed(2)} μ_{B}${geometry === 'octahedral' || geometry === 'tetrahedral' ? ` · CFSE = ${fmt(r.cfse, 1)} ${G.delta.replace(/[{}_]/g, '')}` : ''}`, o.x + o.width / 2, bottom + 0.6, { size: o.size - 1, align: 'center' }));
  const data = [['level', 'relative_energy_Delta_o', 'orbitals', 'electrons'], ...r.levels.map(l => [l.name.replace(/[{}_]/g, ''), l.e, l.orbs.join(' ').replace(/[{}_]/g, ''), l.occ.join(' ')]), [], [`# ${G.label}, d${n}, ${spin} spin: ${r.unpaired} unpaired, spin-only moment ${r.muSpinOnly.toFixed(3)} BM. Energies are schematic (angular-overlap values).`]];
  return { objects: [group('Crystal-field diagram', kids)], data: [{ name: 'crystal_field.csv', text: csv(data) }], info: r };
}

/** Homonuclear second-row diatomics: MO order (s–p mixing up to N₂), valence electrons, bond order, unpaired. */
export const DIATOMIC_VALENCE = { Li: 1, Be: 2, B: 3, C: 4, N: 5, O: 6, F: 7, Ne: 8 };
export function diatomicMO(element, charge = 0) {
  const v = DIATOMIC_VALENCE[element]; if (!v) throw new Error('Choose Li, Be, B, C, N, O, F or Ne.');
  const mixed = ['Li', 'Be', 'B', 'C', 'N'].includes(element);
  const order = mixed
    ? [['σ_{2s}', 1, 1], ['σ*_{2s}', 1, -1], ['π_{2p}', 2, 1], ['σ_{2p}', 1, 1], ['π*_{2p}', 2, -1], ['σ*_{2p}', 1, -1]]
    : [['σ_{2s}', 1, 1], ['σ*_{2s}', 1, -1], ['σ_{2p}', 1, 1], ['π_{2p}', 2, 1], ['π*_{2p}', 2, -1], ['σ*_{2p}', 1, -1]];
  let left = Math.max(0, Math.min(16, 2 * v - Math.round(Number(charge) || 0)));
  const total = left;
  const mos = order.map(([name, deg, bond]) => ({ name, deg, bond, occ: Array(deg).fill(0) }));
  for (const m of mos) for (let pass = 0; pass < 2; pass++) m.occ.forEach((_, i) => { if (left > 0 && m.occ[i] === pass) { m.occ[i]++; left--; } });
  const bonding = mos.filter(m => m.bond > 0).reduce((t, m) => t + m.occ.reduce((a, b) => a + b, 0), 0), anti = total - bonding;
  return { element, charge: Number(charge) || 0, electrons: total, mos, mixed, bondOrder: (bonding - anti) / 2, unpaired: mos.reduce((t, m) => t + m.occ.filter(x => x === 1).length, 0) };
}
/** MO diagram of a homonuclear diatomic (valence shell). */
export function diatomicDiagram(element, charge = 0, opts = {}) {
  const o = { x: 1, y: 1, width: 8, height: 7, size: 8, ...opts }, r = diatomicMO(element, charge);
  const E = { 'σ_{2s}': 0, 'σ*_{2s}': 1.1, ...(r.mixed ? { 'π_{2p}': 3.0, 'σ_{2p}': 3.6 } : { 'σ_{2p}': 3.0, 'π_{2p}': 3.6 }), 'π*_{2p}': 5.0, 'σ*_{2p}': 6.0 };
  const AO = { '2s': 0.55, '2p': 4.3 }, top = o.y + 0.8, bottom = o.y + o.height - 0.8, Y = e => bottom - e / 6.2 * (bottom - top);
  const kids = [], cx = o.x + o.width / 2, ow = 0.55, gap = 0.15, lx = o.x + 0.9, rx = o.x + o.width - 0.9 - (3 * ow + 2 * gap);
  // atomic orbitals each side (each atom brings half the valence electrons; ions keep the charge in the MOs only)
  const atomOcc = v => { const s = Math.min(2, v), p = Math.max(0, v - 2), po = [0, 0, 0]; let q = p; for (let pass = 0; pass < 2; pass++) po.forEach((_, i) => { if (q > 0 && po[i] === pass) { po[i]++; q--; } }); return { s, p: po }; };
  const ao = atomOcc(DIATOMIC_VALENCE[element]);
  [lx, rx].forEach(x0 => {
    const sx = x0 + ow + gap; kids.push(L(sx, Y(AO['2s']), sx + ow, Y(AO['2s']), { width: 1.25 })); spinPair(kids, sx + ow / 2, Y(AO['2s']), ao.s);
    for (let i = 0; i < 3; i++) { const x = x0 + i * (ow + gap); kids.push(L(x, Y(AO['2p']), x + ow, Y(AO['2p']), { width: 1.25 })); spinPair(kids, x + ow / 2, Y(AO['2p']), ao.p[i]); }
  });
  kids.push(T('2s', lx - 0.15, Y(AO['2s']), { size: o.size, align: 'right' }), T('2p', lx - 0.15, Y(AO['2p']), { size: o.size, align: 'right' }));
  r.mos.forEach(m => {
    const tot = m.deg * ow + (m.deg - 1) * gap, sx = cx - tot / 2, y = Y(E[m.name]);
    m.occ.forEach((occ, i) => { const x = sx + i * (ow + gap); kids.push(L(x, y, x + ow, y, { width: 1.25 })); spinPair(kids, x + ow / 2, y, occ); });
    kids.push(T(m.name, sx + tot + 0.15, y, { size: o.size - 1 }));
    const ae = m.name.includes('2s') ? AO['2s'] : AO['2p'];
    kids.push(L(lx + 3 * ow + 2 * gap + 0.05, Y(ae), sx - 0.05, y, { dash: 'dash', width: 0.5, stroke: '#666666' }));
    kids.push(L(rx - 0.05, Y(ae), sx + tot + 0.05, y, { dash: 'dash', width: 0.5, stroke: '#666666' }));
  });
  const name = `${element}₂${r.charge ? (r.charge > 0 ? `${r.charge > 1 ? r.charge : ''}⁺` : `${r.charge < -1 ? -r.charge : ''}⁻`) : ''}`;
  kids.push(T(`${element}`, lx + 1, o.y + 0.35, { size: o.size, align: 'center', bold: true }), T(`${element}`, rx + 1, o.y + 0.35, { size: o.size, align: 'center', bold: true }), T(name, cx, o.y + 0.35, { size: o.size, align: 'center', bold: true }));
  kids.push(T(`bond order ${r.bondOrder} · ${r.unpaired} unpaired e⁻${r.unpaired ? ' (paramagnetic)' : ' (diamagnetic)'}`, cx, bottom + 0.55, { size: o.size - 1, align: 'center' }));
  const data = [['MO', 'bonding', 'electrons'], ...r.mos.map(m => [m.name.replace(/[{}_]/g, ''), m.bond > 0 ? 'bonding' : 'antibonding', m.occ.reduce((a, b) => a + b, 0)]), [], [`# ${name}: ${r.electrons} valence electrons, bond order ${r.bondOrder}, ${r.unpaired} unpaired${r.mixed ? ' (s–p mixing order, π below σ2p)' : ''}`]];
  return { objects: [group(`MO diagram ${name}`, kids)], data: [{ name: `mo_${element}2.csv`, text: csv(data) }], info: r };
}

// ═══ Catalytic cycle ═════════════════════════════════════════════════════════
/** steps: [{ label, value? }] in order. opts: { cx, cy, r, clockwise, unit, size, showValues }. */
export function catalyticCycle(steps, opts = {}) {
  const o = { cx: 5, cy: 4.5, r: 3, clockwise: true, unit: 'eV', size: 8, showValues: true, ...opts };
  const S = steps.filter(s => String(s.label || '').trim()); if (S.length < 2) throw new Error('A cycle needs at least two steps.');
  const n = S.length, dir = o.clockwise ? 1 : -1, ang = i => -Math.PI / 2 + dir * 2 * Math.PI * i / n;
  const P = (a, rr = o.r) => [o.cx + rr * Math.cos(a), o.cy + rr * Math.sin(a)];
  const kids = [];
  S.forEach((s, i) => {
    const [x, y] = P(ang(i)); kids.push(T(s.label, x, y, { size: o.size + 1, align: 'center', bold: true }));
    // arc to the next state, leaving room for the labels
    const a0 = ang(i) + dir * 0.32, a1 = ang(i + 1) - dir * 0.32, pts = [];
    for (let k = 0; k <= 16; k++) pts.push(P(a0 + (a1 - a0) * k / 16).map(r3));
    kids.push(newObject('polyline', { points: pts, stroke: '#333333', width: 1, arrowEnd: 'triangle', headSize: 0.9 }));
    if (o.showValues && Number.isFinite(Number(s.value)) && String(s.value).trim() !== '') {
      const am = (a0 + a1) / 2, [vx, vy] = P(am, o.r + 0.65), v = Number(s.value);
      kids.push(T(`${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} ${o.unit}`, vx, vy, { size: o.size - 1, align: 'center', color: v > 0 ? '#c53030' : '#2f855a' }));
    }
  });
  const vals = S.map(s => Number(s.value)).filter(Number.isFinite);
  const data = [['step', 'from', 'to', `dG_${o.unit}`], ...S.map((s, i) => [i + 1, s.label, S[(i + 1) % n].label, s.value ?? ''])];
  const info = vals.length === n ? { sum: vals.reduce((a, b) => a + b, 0), largest: Math.max(...vals) } : null;
  if (info) data.push([], [`# sum of steps ${info.sum.toFixed(3)} ${o.unit}; largest step ${info.largest.toFixed(3)} ${o.unit}`]);
  return { objects: [group('Catalytic cycle', kids)], data: [{ name: 'catalytic_cycle.csv', text: csv(data) }], info };
}

// ═══ Periodic-table heatmap ══════════════════════════════════════════════════
const PT_ROWS = [
  'H . . . . . . . . . . . . . . . . He', 'Li Be . . . . . . . . . . B C N O F Ne', 'Na Mg . . . . . . . . . . Al Si P S Cl Ar',
  'K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr', 'Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe',
  'Cs Ba La Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn', 'Fr Ra Ac Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og',
];
const F_ROWS = ['Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu', 'Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr'];
/** Element → [row, column] (0-based; lanthanides/actinides on rows 8–9 from column 3). */
export const PT_POS = (() => {
  const m = {};
  PT_ROWS.forEach((r, i) => r.split(' ').forEach((s, j) => { if (s !== '.') m[s] = [i, j]; }));
  F_ROWS.forEach((r, i) => r.split(' ').forEach((s, j) => { m[s] = [8 + i, 3 + j]; }));
  return m;
})();
export const PT_SUBSETS = { all: 'Whole table', d: 'd block (transition metals)', '3d': '3d metals', '4d': '4d metals', '5d': '5d metals', main: 'Main groups (s + p)' };
const inSubset = (el, sub) => {
  const p = PT_POS[el]; if (!p) return false; const [r, c] = p;
  if (sub === 'd') return r >= 3 && r <= 6 && c >= 2 && c <= 11;
  if (sub === '3d' || sub === '4d' || sub === '5d') return r === { '3d': 3, '4d': 4, '5d': 5 }[sub] && c >= 2 && c <= 11;
  if (sub === 'main') return r <= 6 && (c <= 1 || c >= 12);
  return true;
};
const CMAPS = {
  viridis: ['#440154', '#482878', '#3e4a89', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'],
  magma: ['#000004', '#180f3d', '#440f76', '#721f81', '#9e2f7f', '#cd4071', '#f1605d', '#fd9668', '#feca8d', '#fcfdbf'],
  coolwarm: ['#3b4cc0', '#5977e3', '#7b9ff9', '#9ebeff', '#c0d4f5', '#dddcdc', '#f2cbb7', '#f7ac8e', '#ee8468', '#d65244', '#b40426'],
};
export const CMAP_NAMES = { viridis: 'Viridis (colour-blind safe)', magma: 'Magma', coolwarm: 'Cool–warm (diverging)' };
/** Colour of t ∈ [0, 1] on a map (linear between stops). */
export function cmapColour(name, t) {
  const S = CMAPS[name] || CMAPS.viridis, x = Math.min(1, Math.max(0, Number(t) || 0)) * (S.length - 1), i = Math.min(S.length - 2, Math.floor(x)), f = x - i;
  const a = S[i], b = S[i + 1], c = k => Math.round(parseInt(a.slice(k, k + 2), 16) * (1 - f) + parseInt(b.slice(k, k + 2), 16) * f).toString(16).padStart(2, '0');
  return `#${c(1)}${c(3)}${c(5)}`;
}
const lightText = hex => { const v = [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16) / 255); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] < 0.45; };
/** "Fe, 0.32" / "Fe 0.32" lines → { Fe: 0.32 } (unknown symbols reported). */
export function parseElementValues(text) {
  const values = {}, unknown = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*([A-Z][a-z]?)\s*[,;\t ]\s*([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)/.exec(line); if (!m) continue;
    if (PT_POS[m[1]]) values[m[1]] = Number(m[2]); else unknown.push(m[1]);
  }
  return { values, unknown };
}
/** values: { El: number }. opts: { x, y, cell, subset, cmap, label, decimals, min, max, size, fRows }. */
export function periodicHeatmap(values, opts = {}) {
  const o = { x: 1, y: 1, cell: 0.8, subset: 'all', cmap: 'viridis', label: 'value', decimals: 2, size: 7, ...opts };
  const els = Object.keys(PT_POS).filter(el => inSubset(el, o.subset) && (o.subset === 'all' ? (o.fRows ?? Object.keys(values).some(e => PT_POS[e]?.[0] >= 8)) || PT_POS[el][0] < 8 : true));
  const vals = Object.entries(values).filter(([el, v]) => PT_POS[el] && Number.isFinite(v));
  if (!vals.length) throw new Error('Give values as “Fe, 0.32” (one element per line).');
  const vmin = Number.isFinite(o.min) ? o.min : Math.min(...vals.map(v => v[1])), vmax = Number.isFinite(o.max) ? o.max : Math.max(...vals.map(v => v[1]));
  const rows = els.map(e => PT_POS[e][0]), cols = els.map(e => PT_POS[e][1]), r0 = Math.min(...rows), c0 = Math.min(...cols);
  const kids = [], c = o.cell;
  for (const el of els) {
    const [r, col] = PT_POS[el], x = o.x + (col - c0) * c, y = o.y + (r - r0 + (r >= 8 ? 0.35 : 0)) * c, v = values[el], has = Number.isFinite(v);
    const fill = has ? cmapColour(o.cmap, vmax > vmin ? (v - vmin) / (vmax - vmin) : 0.5) : '#f2f2f2', txt = has && lightText(fill) ? '#ffffff' : '#111111';
    kids.push(R(x, y, c * 0.94, c * 0.94, { fill, stroke: has ? '#ffffff' : '#cccccc', width: 0.5 }));
    kids.push(T(el, x + c * 0.47, y + c * (has ? 0.34 : 0.47), { size: o.size, align: 'center', color: has ? txt : '#999999', bold: has }));
    if (has) kids.push(T(v.toFixed(o.decimals), x + c * 0.47, y + c * 0.7, { size: Math.max(5, o.size - 2), align: 'center', color: txt }));
  }
  // colour bar
  const W = (Math.max(...cols) - c0 + 1) * c, H = (Math.max(...rows.map(r => r + (r >= 8 ? 0.35 : 0))) - r0 + 1) * c, by = o.y + H + 0.35, bw = Math.min(W * 0.6, 7), bx = o.x + (W - bw) / 2;
  for (let i = 0; i < 40; i++) kids.push(R(bx + bw * i / 40, by, bw / 40 + 0.005, 0.25, { fill: cmapColour(o.cmap, i / 39), stroke: 'none', width: 0 }));
  kids.push(R(bx, by, bw, 0.25, { stroke: '#111111', width: 0.5 }));
  kids.push(T(vmin.toFixed(o.decimals), bx, by + 0.45, { size: o.size - 1, align: 'center' }), T(vmax.toFixed(o.decimals), bx + bw, by + 0.45, { size: o.size - 1, align: 'center' }), T(o.label, bx + bw / 2, by + 0.5, { size: o.size, align: 'center' }));
  const data = [['element', o.label], ...vals.sort((a, b) => (PT_POS[a[0]][0] - PT_POS[b[0]][0]) || (PT_POS[a[0]][1] - PT_POS[b[0]][1])).map(([e, v]) => [e, v])];
  return { objects: [group('Periodic-table heatmap', kids, { cvdOk: true })], data: [{ name: 'periodic_table_values.csv', text: csv(data) }], info: { min: vmin, max: vmax, shown: els.length } };
}

// ═══ Brillouin zone and k-path of a real cell ═══════════════════════════════
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossV = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/**
 * First Brillouin zone (Wigner–Seitz cell of the reciprocal lattice, units 1/Å without 2π) as faces (vertex loops).
 * Built by cutting a big cube with the planes k·G = |G|²/2 of the nearby reciprocal-lattice points.
 */
export function brillouinZone(A) {
  const B = reciprocal(A), Gs = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) if (i || j || k) Gs.push([0, 1, 2].map(c => i * B[0][c] + j * B[1][c] + k * B[2][c]));
  Gs.sort((a, b) => dot(a, a) - dot(b, b));
  const big = 2 * Math.sqrt(dot(Gs[Gs.length - 1], Gs[Gs.length - 1]));
  const cube = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(v => v.map(x => x * big));
  let faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]].map(f => f.map(i => cube[i]));
  const eps = 1e-9;
  for (const G of Gs) {
    const d = dot(G, G) / 2; if (faces.every(f => f.every(p => dot(p, G) <= d + eps))) continue;
    const cut = [];
    faces = faces.map(f => {
      const out = [];
      for (let i = 0; i < f.length; i++) {
        const p = f[i], q = f[(i + 1) % f.length], dp = dot(p, G) - d, dq = dot(q, G) - d;
        if (dp <= eps) out.push(p);
        if ((dp < -eps && dq > eps) || (dp > eps && dq < -eps)) { const t = dp / (dp - dq), x = [0, 1, 2].map(c => p[c] + t * (q[c] - p[c])); out.push(x); cut.push(x); }
        else if (Math.abs(dp) <= eps) cut.push(p);
      }
      return out;
    }).filter(f => f.length >= 3);
    if (cut.length >= 3) {
      const c = cut.reduce((a, p) => a.map((v, i) => v + p[i] / cut.length), [0, 0, 0]), n = G.map(v => v / Math.sqrt(dot(G, G)));
      const u = sub(cut[0], c), un = u.map(v => v / Math.sqrt(dot(u, u) || 1)), w = crossV(n, un);
      const uniq = []; for (const p of cut) if (!uniq.some(q => Math.hypot(...sub(p, q)) < 1e-7)) uniq.push(p);
      uniq.sort((a, b) => Math.atan2(dot(sub(a, c), w), dot(sub(a, c), un)) - Math.atan2(dot(sub(b, c), w), dot(sub(b, c), un)));
      if (uniq.length >= 3) faces.push(uniq);
    }
  }
  return { faces, B };
}
/** Volume of a convex polyhedron from its faces (for checks: equals the reciprocal-cell volume). */
export function polyVolume(faces) {
  let v = 0;
  for (const f of faces) for (let i = 1; i + 1 < f.length; i++) v += dot(f[0], crossV(f[i], f[i + 1])) / 6;
  return Math.abs(v);
}
/** BZ wireframe + standard k-path drawing for a cell A (rows, Å). opts: { x, y, size (cm), yaw, pitch, fontSize }. */
export function bzDiagram(A, opts = {}) {
  const o = { x: 1, y: 1, size: 6, yaw: 25, pitch: 18, fontSize: 8, ...opts };
  const { faces, B } = brillouinZone(A), path = bandPathForCell(A);
  const ya = o.yaw * Math.PI / 180, pa = o.pitch * Math.PI / 180;
  const rot = p => { const x1 = Math.cos(ya) * p[0] + Math.sin(ya) * p[1], y1 = -Math.sin(ya) * p[0] + Math.cos(ya) * p[1]; return [x1, Math.cos(pa) * y1 - Math.sin(pa) * p[2], Math.sin(pa) * y1 + Math.cos(pa) * p[2]]; };
  const all = faces.flat().map(rot), R2 = Math.max(...all.map(p => Math.hypot(p[0], p[2]))) || 1, k = o.size / 2 / R2 * 0.92, cx = o.x + o.size / 2, cy = o.y + o.size / 2;
  const P = p => { const q = rot(p); return [r3(cx + q[0] * k), r3(cy - q[2] * k)]; };
  const kids = [], seen = new Map();
  for (const f of faces) {
    const nrm = crossV(sub(f[1], f[0]), sub(f[2], f[0])), front = rot(nrm)[1] < 0 === (dot(nrm, f[0]) > 0);   // faces whose outward normal points at the viewer
    for (let i = 0; i < f.length; i++) {
      const a = f[i], b = f[(i + 1) % f.length], key = [a, b].map(p => p.map(v => v.toFixed(6)).join(',')).sort().join('|');
      seen.set(key, { a, b, front: (seen.get(key)?.front || false) || front });
    }
  }
  for (const { a, b, front } of seen.values()) kids.push(newObject('line', { points: [P(a), P(b)], stroke: front ? '#333333' : '#9a9a9a', width: front ? 0.9 : 0.6, dash: front ? 'solid' : 'dash' }));
  const cart = f => [0, 1, 2].map(c => f[0] * B[0][c] + f[1] * B[1][c] + f[2] * B[2][c]);
  for (const seg of path.segments) {
    for (let i = 0; i + 1 < seg.length; i++) kids.push(newObject('line', { points: [P(cart(path.points[seg[i]])), P(cart(path.points[seg[i + 1]]))], stroke: '#d1373f', width: 1.4 }));
  }
  const labels = [...new Set(path.segments.flat())];
  for (const lab of labels) {
    const [x, y] = P(cart(path.points[lab]));
    kids.push(newObject('ellipse', { x: r3(x - 0.06), y: r3(y - 0.06), w: 0.12, h: 0.12, fill: '#d1373f', stroke: 'none' }));
    kids.push(T(labelName(lab, path.variant), x + 0.12, y - 0.18, { size: o.fontSize, color: '#d1373f', bold: true }));
  }
  kids.push(T(`${path.name}${path.variant && path.variant !== path.lattice ? ` (${path.variant})` : ''}: ${path.pathText}`, cx, o.y + o.size + 0.3, { size: o.fontSize - 1, align: 'center' }));
  const data = [['label', 'k1_frac', 'k2_frac', 'k3_frac', 'kx_1/A', 'ky_1/A', 'kz_1/A'], ...labels.map(l => { const f = path.points[l], c = cart(f); return [labelName(l, path.variant), ...f.map(v => v.toFixed(6)), ...c.map(v => v.toFixed(6))]; }), [], [`# ${path.name}; path ${path.pathText}; reciprocal vectors without 2π (1/Å)`]];
  return { objects: [group('Brillouin zone', kids)], data: [{ name: 'brillouin_zone_kpath.csv', text: csv(data) }], info: { path, faces: faces.length } };
}
