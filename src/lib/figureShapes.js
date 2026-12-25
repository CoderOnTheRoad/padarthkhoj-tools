// Figure Maker building blocks: small, single drawing pieces (like PowerPoint shapes) for building science
// pictures yourself — orbital lobes, energy levels, spin arrows, well walls, bands, reaction arrows, atoms and bonds,
// physics marks, lab glassware and devices, and general annotation shapes. All drawn by our own code (no outside
// artwork); each piece is an ordinary object with a few settings, and has snap points so pieces click together.

import { CM_PER_PT, newObject } from './figureModel.js';
import { drawTex } from './texText.js';
import { moreShapes } from './figureShapesMore.js';

export const SHAPE_CATS = Object.freeze({
  orbitals: 'Orbital pieces', energy: 'Energy diagrams', potential: 'Wells & bands', reactions: 'Reactions',
  structure: 'Atoms & crystals', physics: 'Physics', lab: 'Lab & devices', general: 'General & annotation',
  molecules: 'Molecules & adsorbates', materials: 'Materials & catalysts', compute: 'Computational', electro: 'Electrochemistry & energy',
  instruments: 'Characterisation', plots: 'Mini plots', conditions: 'Conditions & process',
});

const POS = '#4a8fd8', NEG = '#e0605a', GREY = '#8a8f98';
const TAU = Math.PI * 2;

// ── drawing helpers (ctx is centred on the piece; W, H in px) ───────────────────────────────────────────────
function paint(ctx, S, fill, stroke = S.stroke, lw = S.lw) {
  if (fill && fill !== 'none') { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke && stroke !== 'none' && lw > 0) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}
function shade(ctx, x, y, r, on) {
  if (!on || typeof ctx.createRadialGradient !== 'function') return;
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.55, 'rgba(255,255,255,0.08)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g; ctx.fill();
}
const line = (ctx, S, x1, y1, x2, y2, { colour = S.stroke, lw = S.lw, dash = null, cap = 'round' } = {}) => {
  ctx.save(); ctx.lineCap = cap; if (dash) ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); paint(ctx, S, 'none', colour, lw); ctx.restore();
};
/** Arrow head with its tip at (x, y) pointing along a; half = harpoon; open = two strokes. */
function head(ctx, S, x, y, a, L, colour, { half = false, wide = 0.42, open = false, flip = false } = {}) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a); if (flip) ctx.scale(1, -1);
  ctx.beginPath();
  if (open) { ctx.moveTo(-L, -L * wide); ctx.lineTo(0, 0); if (!half) ctx.lineTo(-L, L * wide); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; paint(ctx, S, 'none', colour, S.lw); }
  else { ctx.moveTo(0, 0); ctx.lineTo(-L, -L * wide); ctx.lineTo(-L * 0.8, 0); if (!half) ctx.lineTo(-L, L * wide); ctx.closePath(); ctx.fillStyle = colour; ctx.fill(); }
  ctx.restore();
}
const headLen = S => Math.max(5, S.lw * 4.5);
/**
 * A solid arrow drawn as one filled outline (shaft and head join cleanly at any size). kind: full | half (harpoon,
 * barb on the left of the direction) | open (two strokes).
 */
function arrowPoly(ctx, x1, y1, x2, y2, { lw = 1, L = 6, wide = 0.42, kind = 'full', colour = '#111' } = {}) {
  const len = Math.hypot(x2 - x1, y2 - y1); if (len < 0.5) return;
  L = Math.min(L, len * 0.9); const h = lw / 2, back = -L * 0.78;
  ctx.save(); ctx.translate(x2, y2); ctx.rotate(Math.atan2(y2 - y1, x2 - x1)); ctx.fillStyle = colour; ctx.strokeStyle = colour; ctx.setLineDash([]);
  ctx.beginPath();
  if (kind === 'open') { ctx.rect(-len, -h, len - lw * 0.6, lw); ctx.fill(); ctx.beginPath(); ctx.moveTo(-L, -L * wide); ctx.lineTo(0, 0); ctx.lineTo(-L, L * wide); ctx.lineWidth = lw; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt'; ctx.stroke(); }
  else if (kind === 'half') { ctx.moveTo(-len, h); ctx.lineTo(0, h); ctx.lineTo(-L, -L * wide); ctx.lineTo(back, -h); ctx.lineTo(-len, -h); ctx.closePath(); ctx.fill(); }
  else { ctx.moveTo(-len, h); ctx.lineTo(back, h); ctx.lineTo(-L, L * wide); ctx.lineTo(0, 0); ctx.lineTo(-L, -L * wide); ctx.lineTo(back, -h); ctx.lineTo(-len, -h); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}
/** A straight arrow from (x1, y1) to (x2, y2). heads: end | start | both | none. Solid arrows are one clean outline. */
function arrow(ctx, S, x1, y1, x2, y2, { colour = S.stroke, lw = S.lw, heads = 'end', half = false, dash = null, open = false, L = null } = {}) {
  const a = Math.atan2(y2 - y1, x2 - x1), h = L ?? Math.max(5, lw * 4.5), kind = open ? 'open' : half ? 'half' : 'full';
  if (!dash && heads !== 'none') {
    if (heads === 'both') { const mx = (x1 + x2) / 2, my = (y1 + y2) / 2; arrowPoly(ctx, mx, my, x2, y2, { lw, L: h, kind, colour }); arrowPoly(ctx, mx, my, x1, y1, { lw, L: h, kind, colour }); }
    else if (heads === 'start') arrowPoly(ctx, x2, y2, x1, y1, { lw, L: h, kind, colour });
    else arrowPoly(ctx, x1, y1, x2, y2, { lw, L: h, kind, colour });
    return;
  }
  const pull = open ? 0 : h * 0.7, s = heads === 'start' || heads === 'both', e = heads === 'end' || heads === 'both';
  line(ctx, S, x1 + (s ? Math.cos(a) * pull : 0), y1 + (s ? Math.sin(a) * pull : 0), x2 - (e ? Math.cos(a) * pull : 0), y2 - (e ? Math.sin(a) * pull : 0), { colour, lw, dash, cap: 'butt' });
  if (e) head(ctx, S, x2, y2, a, h, colour, { half, open });
  if (s) head(ctx, S, x1, y1, a + Math.PI, h, colour, { half, open });
}
/** Arrow-head choice used by arrow pieces. */
const HEADS = { filled: 'Filled', open: 'Open', half: 'Harpoon (half)' };
const headOpt = p => ({ open: p.head === 'open', half: p.head === 'half' });
/** A teardrop lobe from (0, 0) pointing along +x, length L, half-width w. */
function lobePath(ctx, L, w) {
  ctx.beginPath(); ctx.moveTo(0, 0);
  ctx.bezierCurveTo(L * 0.04, -w * 1.2, L * 1.12, -w * 1.05, L, 0);
  ctx.bezierCurveTo(L * 1.12, w * 1.05, L * 0.04, w * 1.2, 0, 0); ctx.closePath();
}
function lobe(ctx, S, L, w, colour, p, dir = 1) {
  ctx.save(); if (dir < 0) ctx.scale(-1, 1);
  lobePath(ctx, L, w); ctx.save(); ctx.globalAlpha *= 0.9; paint(ctx, S, colour, 'none'); ctx.restore();
  lobePath(ctx, L, w); paint(ctx, S, 'none', p.outline === false ? 'none' : S.stroke, S.lw * 0.8);
  if (p.shade) { lobePath(ctx, L, w); shade(ctx, L * 0.6, 0, L * 0.55, true); }
  ctx.restore();
}
/** Spin arrow centred at (x, y), height h: thin shaft (follows the line width), head scaled with the arrow. */
function spin(ctx, S, x, y, h, up, colour, full = true) {
  const lw = Math.max(0.8, S.lw * 1.15), L = Math.max(4, Math.min(h * 0.3, lw * 9)), y1 = y + (up ? h / 2 : -h / 2), y2 = y - (up ? h / 2 : -h / 2);
  arrowPoly(ctx, x, y1, x, y2, { lw, L, kind: full ? 'full' : 'half', wide: full ? 0.4 : 0.55, colour });
}
/** Spins in a box or on a level: '0', 'u', 'd', 'ud'. */
function spins(ctx, S, cx, cy, h, what, colour, full = true) {
  const w = String(what || '').toLowerCase(), u = /u|↑/.test(w), d = /d|↓/.test(w), off = h * 0.28;
  if (u) spin(ctx, S, cx - (d ? off : 0), cy, h, true, colour, full);
  if (d) spin(ctx, S, cx + (u ? off : 0), cy, h, false, colour, full);
}
function ball(ctx, S, x, y, rx, ry, colour, sh = true) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, TAU); paint(ctx, S, colour, S.stroke, Math.max(0.4, S.lw * 0.6)); if (sh) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, TAU); shade(ctx, x, y, Math.max(rx, ry), true); } }
/** Hatch marks along a segment on one side (walls, mirrors). */
function hatch(ctx, S, x1, y1, x2, y2, side, n = 8, len = 6) {
  const a = Math.atan2(y2 - y1, x2 - x1), nx = -Math.sin(a) * side, ny = Math.cos(a) * side;
  for (let i = 0; i <= n; i++) { const t = i / n, x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t; line(ctx, S, x, y, x + (nx - Math.cos(a)) * len * 0.7, y + (ny - Math.sin(a)) * len * 0.7, { lw: Math.max(0.5, S.lw * 0.7) }); }
}
const light = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); if (!m) return true; const n = parseInt(m[1], 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) > 140; };
const roundRect = (ctx, x, y, w, h, r) => { r = Math.max(0, Math.min(r, w / 2, h / 2)); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };
const wavePath = (ctx, x0, x1, yc, amp, cycles, damp = 0) => { ctx.beginPath(); for (let i = 0; i <= 160; i++) { const t = i / 160, x = x0 + (x1 - x0) * t, y = yc - amp * Math.exp(-damp * t) * Math.sin(TAU * cycles * t); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); } };

// ── settings shared by many pieces ──
const phase = [['pos', 'Positive phase', 'color'], ['neg', 'Negative phase', 'color'], ['shade', 'Shading', 'check'], ['outline', 'Outline', 'check']];
const SPIN = { '0': 'Empty', u: '↑ up', d: '↓ down', ud: '↑↓ pair' };
const SPIN_HEAD = { full: 'Full ↑↓', half: 'Half ↿⇂' };
const TXT = [['label', 'Label', 'text'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]];

/** The pieces. anchors: snap points as [x, y] in −1…1 of the half width / half height. */
export const SHAPES = [
  // ── orbital pieces ──
  { id: 'lobe', cat: 'orbitals', name: 'Lobe', keys: 'orbital lobe teardrop p d hybrid phase', w: 3, h: 1.1, params: { phase: '+', pos: POS, neg: NEG, shade: true, outline: true, fat: 0.85 },
    schema: [['phase', 'Phase', 'select', { '+': 'Positive', '−': 'Negative' }], ['fat', 'Width (0.3–1)', 'number', { min: 0.3, max: 1, step: 0.05 }], ...phase],
    note: 'The lobe grows from the centre of its box, so turning it turns it about its base (snap the base to a nucleus).',
    anchors: [[0, 0], [1, 0]], draw(ctx, p, W, H, S) { lobe(ctx, S, W / 2, H / 2 * Math.max(0.3, Math.min(1, p.fat)), p.phase === '−' ? p.neg : p.pos, p); } },
  { id: 'lobe-pair', cat: 'orbitals', name: 'Lobe pair (p)', keys: 'p orbital dumbbell lobes', w: 3, h: 1.1, params: { pos: POS, neg: NEG, shade: true, outline: true, fat: 0.85 },
    schema: [['fat', 'Width (0.3–1)', 'number', { min: 0.3, max: 1, step: 0.05 }], ...phase], anchors: [[0, 0], [-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const w = H / 2 * Math.max(0.3, Math.min(1, p.fat)); lobe(ctx, S, W / 2, w, p.pos, p); lobe(ctx, S, W / 2, w, p.neg, p, -1); } },
  { id: 'sphere', cat: 'orbitals', name: 'Sphere (s)', keys: 's orbital sphere ball', w: 1.6, h: 1.6, params: { colour: POS, shade: true, outline: true }, schema: [['colour', 'Colour', 'color'], ['shade', 'Shading', 'check'], ['outline', 'Outline', 'check']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); ctx.ellipse(0, 0, W / 2, H / 2, 0, 0, TAU); paint(ctx, S, p.colour, p.outline ? S.stroke : 'none'); ctx.beginPath(); ctx.ellipse(0, 0, W / 2, H / 2, 0, 0, TAU); shade(ctx, 0, 0, Math.min(W, H) / 2, p.shade); } },
  { id: 'torus-back', cat: 'orbitals', name: 'Ring, back half', keys: 'torus ring dz2 donut back', w: 3, h: 0.9, params: { colour: NEG, thick: 0.45, outline: true }, schema: [['colour', 'Colour', 'color'], ['thick', 'Thickness (0.1–0.9)', 'number', { min: 0.1, max: 0.9, step: 0.05 }], ['outline', 'Outline', 'check']], anchors: [[0, 0]],
    note: 'Put the lobes between the back half and the front half (Layers or [ ]) for a d_z² orbital.',
    draw(ctx, p, W, H, S) { torus(ctx, S, W, H, p, false); } },
  { id: 'torus-front', cat: 'orbitals', name: 'Ring, front half', keys: 'torus ring dz2 donut front', w: 3, h: 0.9, params: { colour: NEG, thick: 0.45, outline: true }, schema: [['colour', 'Colour', 'color'], ['thick', 'Thickness (0.1–0.9)', 'number', { min: 0.1, max: 0.9, step: 0.05 }], ['outline', 'Outline', 'check']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { torus(ctx, S, W, H, p, true); } },
  { id: 'nucleus', cat: 'orbitals', name: 'Nucleus / centre dot', keys: 'nucleus dot centre atom centre', w: 0.35, h: 0.35, params: { colour: '#333333' }, schema: [['colour', 'Colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); ctx.ellipse(0, 0, W / 2, H / 2, 0, 0, TAU); paint(ctx, S, p.colour, 'none'); } },
  { id: 'node-plane', cat: 'orbitals', name: 'Nodal plane', keys: 'node nodal plane dashed ellipse', w: 3, h: 1, params: { fill: '#e8eef6' }, schema: [['fill', 'Fill', 'color', { none: true }]], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { ctx.save(); ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.ellipse(0, 0, W / 2, H / 2, 0, 0, TAU); ctx.globalAlpha *= 0.8; paint(ctx, S, p.fill); ctx.restore(); } },
  { id: 'phase-sign', cat: 'orbitals', name: 'Phase sign ⊕ ⊖', keys: 'phase sign plus minus', w: 0.5, h: 0.5, params: { sign: '+', filled: false }, schema: [['sign', 'Sign', 'select', { '+': '+', '−': '−' }], ['filled', 'Filled', 'check']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { const r = Math.min(W, H) / 2 * 0.92; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); paint(ctx, S, p.filled ? S.stroke : '#ffffff'); const c = p.filled ? '#fff' : S.stroke; line(ctx, S, -r * 0.55, 0, r * 0.55, 0, { colour: c, lw: Math.max(S.lw, r * 0.16) }); if (p.sign === '+') line(ctx, S, 0, -r * 0.55, 0, r * 0.55, { colour: c, lw: Math.max(S.lw, r * 0.16) }); } },

  // ── energy-diagram pieces ──
  { id: 'level', cat: 'energy', name: 'Energy level', keys: 'level line orbital energy state', w: 1.6, h: 0.5, params: { label: '', side: 'right', thick: 1.6, size: 8 },
    schema: [...TXT, ['side', 'Label side', 'select', { right: 'Right', left: 'Left', above: 'Above', below: 'Below' }], ['thick', 'Line weight (× line width)', 'number', { min: 0.5, max: 5, step: 0.1 }]],
    anchors: [[-1, 0], [0, 0], [1, 0], [-0.5, 0], [0.5, 0]],
    draw(ctx, p, W, H, S) { line(ctx, S, -W / 2, 0, W / 2, 0, { lw: S.lw * (p.thick || 1.6), cap: 'butt' }); levelLabel(S, p, W, H); } },
  { id: 'degenerate', cat: 'energy', name: 'Degenerate levels', keys: 'degenerate levels set p d f orbitals lines', w: 3.6, h: 0.5, params: { n: 3, gap: 0.25, label: '', side: 'right', thick: 1.6, size: 8 },
    schema: [['n', 'Number of levels', 'select', { 2: '2', 3: '3', 4: '4', 5: '5', 7: '7' }], ['gap', 'Gap (0–0.6 of each)', 'number', { min: 0, max: 0.6, step: 0.05 }], ...TXT, ['side', 'Label side', 'select', { right: 'Right', left: 'Left', above: 'Above', below: 'Below' }], ['thick', 'Line weight', 'number', { min: 0.5, max: 5, step: 0.1 }]],
    anchors: p => { const n = Number(p.n) || 3, out = [[-1, 0], [1, 0]]; for (let i = 0; i < n; i++) out.push([-1 + (2 * i + 1) / n, 0]); return out; },
    draw(ctx, p, W, H, S) { const n = Number(p.n) || 3, seg = W / n, g = seg * Math.max(0, Math.min(0.6, Number(p.gap) || 0)); for (let i = 0; i < n; i++) line(ctx, S, -W / 2 + i * seg + g / 2, 0, -W / 2 + (i + 1) * seg - g / 2, 0, { lw: S.lw * (p.thick || 1.6), cap: 'butt' }); levelLabel(S, p, W, H); } },
  { id: 'spin-up', cat: 'energy', name: 'Spin up ↑', keys: 'spin up electron arrow harpoon', w: 0.3, h: 0.8, params: { colour: '#111111', head: 'full' }, schema: [['head', 'Head', 'select', SPIN_HEAD], ['colour', 'Colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { spin(ctx, S, 0, 0, H, true, p.colour, p.head !== 'half'); } },
  { id: 'spin-down', cat: 'energy', name: 'Spin down ↓', keys: 'spin down electron arrow harpoon', w: 0.3, h: 0.8, params: { colour: '#111111', head: 'full' }, schema: [['head', 'Head', 'select', SPIN_HEAD], ['colour', 'Colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { spin(ctx, S, 0, 0, H, false, p.colour, p.head !== 'half'); } },
  { id: 'spin-pair', cat: 'energy', name: 'Spin pair ↑↓', keys: 'spin pair paired electrons arrows', w: 0.6, h: 0.8, params: { colour: '#111111', head: 'full' }, schema: [['head', 'Head', 'select', SPIN_HEAD], ['colour', 'Colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { spin(ctx, S, -W * 0.22, 0, H, true, p.colour, p.head !== 'half'); spin(ctx, S, W * 0.22, 0, H, false, p.colour, p.head !== 'half'); } },
  { id: 'spin-full', cat: 'energy', name: 'Arrow ↑ / ↓', keys: 'spin arrow full head up down electron', w: 0.3, h: 0.8, params: { dir: 'up', colour: '#111111' }, schema: [['dir', 'Direction', 'select', { up: '↑ up', down: '↓ down' }], ['colour', 'Colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { spin(ctx, S, 0, 0, H, p.dir !== 'down', p.colour, true); } },
  { id: 'orbital-box', cat: 'energy', name: 'Orbital box', keys: 'orbital box electron configuration filling', w: 0.8, h: 0.6, params: { fill: 'none', spin: 'ud', colour: '#111111', head: 'full' }, schema: [['spin', 'Electrons', 'select', SPIN], ['head', 'Arrow head', 'select', SPIN_HEAD], ['fill', 'Fill', 'color', { none: true }], ['colour', 'Arrow colour', 'color']], anchors: [[0, 0], [-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); ctx.rect(-W / 2, -H / 2, W, H); paint(ctx, S, p.fill); spins(ctx, S, 0, 0, H * 0.72, p.spin, p.colour, p.head !== 'half'); } },
  { id: 'box-row', cat: 'energy', name: 'Box row', keys: 'orbital boxes row degenerate d p configuration', w: 2.4, h: 0.6, params: { n: 3, spins: 'u u u', fill: 'none', colour: '#111111', head: 'full' },
    schema: [['n', 'Boxes', 'select', { 2: '2', 3: '3', 5: '5', 7: '7' }], ['spins', 'Electrons per box (0, u, d, ud)', 'text'], ['head', 'Arrow head', 'select', SPIN_HEAD], ['fill', 'Fill', 'color', { none: true }], ['colour', 'Arrow colour', 'color']],
    anchors: p => { const n = Number(p.n) || 3, out = [[-1, 0], [1, 0]]; for (let i = 0; i < n; i++) out.push([-1 + (2 * i + 1) / n, 0]); return out; },
    draw(ctx, p, W, H, S) { const n = Number(p.n) || 3, bw = W / n, E = String(p.spins || '').trim().split(/\s+/); for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.rect(-W / 2 + i * bw, -H / 2, bw, H); paint(ctx, S, p.fill); spins(ctx, S, -W / 2 + (i + 0.5) * bw, 0, H * 0.72, E[i] || '0', p.colour, p.head !== 'half'); } } },
  { id: 'connector', cat: 'energy', name: 'Dashed connector', keys: 'connector dashed line mo correlation link', w: 2, h: 0.8, params: {}, schema: [],
    note: 'A two-point line: drag its ends onto the ends of levels (they snap).',
    make: (x, y) => newObject('line', { points: [[x, y + 0.8], [x + 2, y]], dash: 'dash', stroke: GREY, width: 0.75, name: 'Dashed connector' }),
    draw(ctx, p, W, H, S) { line(ctx, S, -W / 2, H / 2, W / 2, -H / 2, { colour: GREY, dash: [S.lw * 4, S.lw * 3] }); } },
  { id: 'energy-axis', cat: 'energy', name: 'Energy axis', keys: 'energy axis arrow E vertical', w: 0.6, h: 4, params: { label: 'E', size: 9 }, schema: TXT, anchors: [[0, 1], [0, -1]],
    draw(ctx, p, W, H, S) { arrow(ctx, S, 0, H / 2, 0, -H / 2 + S.pt(p.size * 1.3)); S.text(p.label, 0, -H / 2 + S.pt(p.size * 0.55), { size: p.size, align: 'center', italic: true }); } },
  { id: 'gap-arrow', cat: 'energy', name: 'Gap arrow ΔE', keys: 'gap difference double arrow delta energy splitting', w: 1, h: 2, params: { label: 'ΔE', size: 8 }, schema: TXT, anchors: [[-1, -1], [-1, 1]],
    draw(ctx, p, W, H, S) { const x = -W / 2 + S.lw * 2; arrow(ctx, S, x, H / 2, x, -H / 2, { heads: 'both' }); S.text(p.label, x + S.pt(4), 0, { size: p.size }); } },
  { id: 'split-bracket', cat: 'energy', name: 'Splitting bracket Δ', keys: 'crystal field splitting bracket delta', w: 0.9, h: 2, params: { label: 'Δ_{o}', size: 8 }, schema: TXT, anchors: [[-1, -1], [-1, 1]],
    draw(ctx, p, W, H, S) { const t = W * 0.3; ctx.beginPath(); ctx.moveTo(-W / 2, -H / 2); ctx.lineTo(-W / 2 + t, -H / 2); ctx.lineTo(-W / 2 + t, H / 2); ctx.lineTo(-W / 2, H / 2); paint(ctx, S, 'none'); S.text(p.label, -W / 2 + t + S.pt(3), 0, { size: p.size }); } },

  // ── wells & bands ──
  { id: 'well-wall', cat: 'potential', name: 'Well wall', keys: 'potential wall barrier infinite hatched', w: 0.4, h: 3, params: { side: 'left' }, schema: [['side', 'Hatching on', 'select', { left: 'Left (outside of a left wall)', right: 'Right' }]], anchors: [[0, -1], [0, 1]],
    draw(ctx, p, W, H, S) { line(ctx, S, 0, -H / 2, 0, H / 2, { lw: S.lw * 1.4, cap: 'butt' }); hatch(ctx, S, 0, -H / 2, 0, H / 2, p.side === 'left' ? 1 : -1, Math.max(3, Math.round(H / S.pt(8))), Math.min(W, S.pt(7))); } },
  { id: 'well-floor', cat: 'potential', name: 'Well floor', keys: 'potential floor ground hatched step', w: 3, h: 0.4, params: { hatch: true }, schema: [['hatch', 'Hatching below', 'check']], anchors: [[-1, 0], [1, 0], [0, 0]],
    draw(ctx, p, W, H, S) { line(ctx, S, -W / 2, 0, W / 2, 0, { lw: S.lw * 1.4, cap: 'butt' }); if (p.hatch) hatch(ctx, S, W / 2, 0, -W / 2, 0, 1, Math.max(3, Math.round(W / S.pt(8))), Math.min(H, S.pt(7))); } },
  { id: 'parabola', cat: 'potential', name: 'Parabola (harmonic)', keys: 'harmonic potential parabola oscillator', w: 3, h: 2.6, params: {}, schema: [], anchors: [[0, 1], [-1, -1], [1, -1]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); for (let i = 0; i <= 60; i++) { const t = -1 + i / 30; if (i) ctx.lineTo(t * W / 2, H / 2 - t * t * H); else ctx.moveTo(t * W / 2, H / 2 - t * t * H); } paint(ctx, S, 'none', S.stroke, S.lw * 1.3); } },
  { id: 'double-well', cat: 'potential', name: 'Double well / Morse', keys: 'double well morse potential anharmonic bond', w: 3.6, h: 2.6, params: { type: 'double' }, schema: [['type', 'Curve', 'select', { double: 'Double well', morse: 'Morse (bond)' }]], anchors: [[-1, -1], [1, -1]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); for (let i = 0; i <= 120; i++) { const t = i / 120; let y; if (p.type === 'morse') { const r = 0.12 + t * 0.88, v = (1 - Math.exp(-6 * (r - 0.28))) ** 2; y = H / 2 - Math.min(1, v) * H; } else { const x = -1 + 2 * t; y = H / 2 - Math.min(1, 1.6 * ((x * x - 0.45) ** 2) / 0.45 * 1.15) * H; } if (i) ctx.lineTo(-W / 2 + W * t, y); else ctx.moveTo(-W / 2 + W * t, y); } paint(ctx, S, 'none', S.stroke, S.lw * 1.3); } },
  { id: 'wavefunction', cat: 'potential', name: 'Wavefunction humps', keys: 'wavefunction psi standing wave humps particle box', w: 3, h: 0.9, params: { n: 1, colour: POS }, schema: [['n', 'Humps (n)', 'number', { min: 1, max: 8, step: 1 }], ['colour', 'Colour', 'color']], anchors: [[-1, 0], [1, 0], [0, 0]],
    draw(ctx, p, W, H, S) { const n = Math.max(1, Math.min(8, Math.round(p.n))); ctx.beginPath(); for (let i = 0; i <= 120; i++) { const t = i / 120, y = -H / 2 * Math.sin(n * Math.PI * t); if (i) ctx.lineTo(-W / 2 + W * t, y); else ctx.moveTo(-W / 2, y); } paint(ctx, S, 'none', p.colour); } },
  { id: 'probability', cat: 'potential', name: 'Probability |ψ|²', keys: 'probability density psi squared cloud shaded', w: 3, h: 0.9, params: { n: 1, colour: POS }, schema: [['n', 'Humps (n)', 'number', { min: 1, max: 8, step: 1 }], ['colour', 'Colour', 'color']], anchors: [[-1, 1], [1, 1]],
    draw(ctx, p, W, H, S) { const n = Math.max(1, Math.min(8, Math.round(p.n))); ctx.beginPath(); ctx.moveTo(-W / 2, H / 2); for (let i = 0; i <= 120; i++) { const t = i / 120; ctx.lineTo(-W / 2 + W * t, H / 2 - H * Math.sin(n * Math.PI * t) ** 2); } ctx.lineTo(W / 2, H / 2); ctx.closePath(); ctx.save(); ctx.globalAlpha *= 0.45; paint(ctx, S, p.colour, 'none'); ctx.restore(); ctx.beginPath(); for (let i = 0; i <= 120; i++) { const t = i / 120; ctx[i ? 'lineTo' : 'moveTo'](-W / 2 + W * t, H / 2 - H * Math.sin(n * Math.PI * t) ** 2); } paint(ctx, S, 'none', p.colour); } },
  { id: 'band', cat: 'potential', name: 'Band block', keys: 'band valence conduction block semiconductor', w: 3, h: 1, params: { fill: '#9ec5ee', edge: 'flat', bend: 0.3, label: '', size: 8 },
    schema: [['fill', 'Fill', 'color'], ['edge', 'Top edge', 'select', { flat: 'Flat', up: 'Bends up (left)', down: 'Bends down (left)' }], ['bend', 'Bending (0–1)', 'number', { min: 0, max: 1, step: 0.05 }], ...TXT], anchors: [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]],
    draw(ctx, p, W, H, S) { const b = p.edge === 'flat' ? 0 : (p.edge === 'up' ? -1 : 1) * Math.max(0, Math.min(1, Number(p.bend) || 0)) * H * 0.6, top = x => -H / 2 + b * Math.max(0, 1 - (x + W / 2) / (W * 0.5)) ** 2; ctx.beginPath(); ctx.moveTo(-W / 2, H / 2); for (let i = 0; i <= 40; i++) { const x = -W / 2 + W * i / 40; ctx.lineTo(x, top(x)); } ctx.lineTo(W / 2, H / 2); ctx.closePath(); paint(ctx, S, p.fill); if (p.label) S.text(p.label, 0, H * 0.08, { size: p.size, align: 'center', bold: true }); } },
  { id: 'fermi', cat: 'potential', name: 'Fermi / reference line', keys: 'fermi level reference dashed line EF vacuum', w: 3, h: 0.4, params: { label: 'E_{F}', side: 'right', size: 8, thick: 1 }, schema: [...TXT, ['side', 'Label side', 'select', { right: 'Right', left: 'Left', above: 'Above', below: 'Below' }]], anchors: [[-1, 0], [1, 0], [0, 0]],
    draw(ctx, p, W, H, S) { line(ctx, S, -W / 2, 0, W / 2, 0, { dash: [S.lw * 5, S.lw * 3.5], cap: 'butt' }); levelLabel(S, p, W, H); } },
  { id: 'electron', cat: 'potential', name: 'Electron e⁻', keys: 'electron dot carrier e minus', w: 0.3, h: 0.3, params: { label: false, size: 7 }, schema: [['label', 'Show e⁻', 'check'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); ctx.ellipse(0, 0, W / 2, H / 2, 0, 0, TAU); paint(ctx, S, S.stroke, 'none'); if (p.label) S.text('e^{−}', W / 2 + S.pt(1.5), -H / 2, { size: p.size }); } },
  { id: 'hole', cat: 'potential', name: 'Hole h⁺', keys: 'hole open circle carrier h plus', w: 0.3, h: 0.3, params: { label: false, size: 7 }, schema: [['label', 'Show h⁺', 'check'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); ctx.ellipse(0, 0, W / 2 - S.lw / 2, H / 2 - S.lw / 2, 0, 0, TAU); paint(ctx, S, '#ffffff', S.stroke, Math.max(S.lw, W * 0.1)); if (p.label) S.text('h^{+}', W / 2 + S.pt(1.5), -H / 2, { size: p.size }); } },
  { id: 'photon', cat: 'potential', name: 'Photon hν', keys: 'photon light wavy arrow h nu excitation', w: 2, h: 0.7, params: { colour: '#d97706', label: 'hν', cycles: 3, size: 8 }, schema: [['colour', 'Colour', 'color'], ['cycles', 'Waves', 'number', { min: 1, max: 12, step: 0.5 }], ...TXT], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const hl = headLen(S), yc = p.label ? H * 0.15 : 0; wavePath(ctx, -W / 2, W / 2 - hl * 0.8, yc, H * (p.label ? 0.25 : 0.4), Number(p.cycles) || 3); paint(ctx, S, 'none', p.colour); head(ctx, S, W / 2, yc, 0, hl, p.colour); if (p.label) S.text(p.label, 0, -H / 2 + S.pt(p.size * 0.5), { size: p.size, align: 'center', color: p.colour }); } },
  { id: 'excitation', cat: 'potential', name: 'Excitation arrow', keys: 'excitation transition arrow vertical absorption emission', w: 0.4, h: 2, params: { colour: '#111111', dash: false, head: 'filled' }, schema: [['colour', 'Colour', 'color'], ['head', 'Head', 'select', HEADS], ['dash', 'Dashed (emission / relaxation)', 'check']], anchors: [[0, 1], [0, -1]],
    draw(ctx, p, W, H, S) { arrow(ctx, S, 0, H / 2, 0, -H / 2, { colour: p.colour, dash: p.dash ? [S.lw * 3, S.lw * 2.5] : null, ...headOpt(p) }); } },

  // ── reactions ──
  { id: 'r-arrow', cat: 'reactions', name: 'Reaction arrow →', keys: 'reaction arrow forward yields', w: 2.4, h: 0.8, params: { top: '', bottom: '', size: 8, head: 'filled' }, schema: [['top', 'Above', 'text'], ['bottom', 'Below', 'text'], ['head', 'Head', 'select', HEADS], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { arrow(ctx, S, -W / 2, 0, W / 2, 0, headOpt(p)); arrowTexts(S, p, H); } },
  { id: 'r-equilibrium', cat: 'reactions', name: 'Equilibrium ⇌', keys: 'equilibrium reversible harpoons', w: 2.4, h: 0.8, params: { top: '', bottom: '', size: 8 }, schema: [['top', 'Above', 'text'], ['bottom', 'Below', 'text'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const d = Math.max(2.5, S.lw * 2.6); arrow(ctx, S, -W / 2, -d, W / 2, -d, { half: true }); ctx.save(); ctx.scale(-1, -1); arrow(ctx, S, -W / 2, -d, W / 2, -d, { half: true }); ctx.restore(); arrowTexts(S, p, H, d); } },
  { id: 'r-resonance', cat: 'reactions', name: 'Resonance ↔', keys: 'resonance double headed arrow', w: 2, h: 0.4, params: {}, schema: [], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { arrow(ctx, S, -W / 2, 0, W / 2, 0, { heads: 'both' }); } },
  { id: 'r-curly', cat: 'reactions', name: 'Curly arrow (2 e⁻)', keys: 'curly arrow mechanism electron pair pushing', w: 2.2, h: 1, params: { bend: 0.8 }, schema: [['bend', 'Curvature (−1 to 1)', 'number', { min: -1, max: 1, step: 0.1 }]], anchors: [[-1, 1], [1, 1]],
    draw(ctx, p, W, H, S) { curly(ctx, S, p, W, H, false); } },
  { id: 'r-fishhook', cat: 'reactions', name: 'Fish-hook arrow (1 e⁻)', keys: 'fishhook single electron radical half arrow', w: 2.2, h: 1, params: { bend: 0.8 }, schema: [['bend', 'Curvature (−1 to 1)', 'number', { min: -1, max: 1, step: 0.1 }]], anchors: [[-1, 1], [1, 1]],
    draw(ctx, p, W, H, S) { curly(ctx, S, p, W, H, true); } },
  { id: 'r-arc', cat: 'reactions', name: 'Arc arrow (cycle part)', keys: 'arc circular arrow cycle catalytic loop', w: 2.4, h: 2.4, params: { sweep: 90, colour: '#4a8fd8' }, schema: [['sweep', 'Arc angle (°)', 'number', { min: 10, max: 350, step: 5 }], ['colour', 'Colour', 'color']],
    note: 'Copy and turn arcs to make a catalytic cycle (e.g. four 80° arcs turned 0°, 90°, 180°, 270°).', anchors: p => { const a1 = -Math.PI / 2, a2 = a1 + (Number(p.sweep) || 90) * Math.PI / 180; return [[Math.cos(a1), Math.sin(a1)], [Math.cos(a2), Math.sin(a2)], [0, 0]]; },
    draw(ctx, p, W, H, S) { const a1 = -Math.PI / 2, a2 = a1 + (Number(p.sweep) || 90) * Math.PI / 180, rx = W / 2, ry = H / 2, hl = headLen(S) * 1.2; ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, a1, a2 - hl * 0.6 / Math.max(rx, ry)); paint(ctx, S, 'none', p.colour, S.lw * 1.4); head(ctx, S, rx * Math.cos(a2), ry * Math.sin(a2), Math.atan2(ry * Math.cos(a2), -rx * Math.sin(a2)), hl, p.colour); } },
  { id: 'ts-hump', cat: 'reactions', name: 'Transition-state hump', keys: 'transition state barrier hump energy profile peak', w: 2.4, h: 1.6, params: { label: 'TS', size: 8, colour: '#111111', right: 0 }, schema: [...TXT, ['right', 'Right foot height (−1 to 1)', 'number', { min: -1, max: 1, step: 0.1 }], ['colour', 'Colour', 'color']],
    anchors: p => [[-1, 1], [1, 1 - Math.max(-1, Math.min(1, Number(p.right) || 0)) * 0.9], [0, -0.7]],
    draw(ctx, p, W, H, S) { const yR = H / 2 - Math.max(-1, Math.min(1, Number(p.right) || 0)) * H * 0.45, top = -H / 2 + S.pt(p.label ? p.size * 1.4 : 2); ctx.beginPath(); ctx.moveTo(-W / 2, H / 2); ctx.bezierCurveTo(-W * 0.2, H / 2, -W * 0.15, top, 0, top); ctx.bezierCurveTo(W * 0.15, top, W * 0.2, yR, W / 2, yR); paint(ctx, S, 'none', p.colour, S.lw * 1.4); if (p.label) S.text(p.label, 0, top - S.pt(p.size * 0.7), { size: p.size, align: 'center' }); } },
  { id: 'plateau', cat: 'reactions', name: 'Intermediate plateau', keys: 'plateau intermediate state level energy profile', w: 1.2, h: 0.5, params: { label: '', size: 8, colour: '#111111' }, schema: [...TXT, ['colour', 'Colour', 'color']], anchors: [[-1, 0], [1, 0], [0, 0]],
    draw(ctx, p, W, H, S) { line(ctx, S, -W / 2, 0, W / 2, 0, { colour: p.colour, lw: S.lw * 2, cap: 'butt' }); if (p.label) S.text(p.label, 0, -S.pt(p.size * 0.75), { size: p.size, align: 'center' }); } },
  { id: 'r-blocked', cat: 'reactions', name: 'Blocked arrow ✕', keys: 'no reaction blocked forbidden crossed arrow', w: 2.4, h: 0.6, params: {}, schema: [], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { arrow(ctx, S, -W / 2, 0, W / 2, 0, { dash: [S.lw * 4, S.lw * 3] }); const r = Math.min(H / 2, W * 0.1); line(ctx, S, -r, -r, r, r, { colour: '#d32f2f', lw: S.lw * 1.6 }); line(ctx, S, -r, r, r, -r, { colour: '#d32f2f', lw: S.lw * 1.6 }); } },
  { id: 'r-retro', cat: 'reactions', name: 'Retrosynthesis ⇒', keys: 'retrosynthesis double arrow implies', w: 2.4, h: 0.6, params: {}, schema: [], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const d = Math.max(2, S.lw * 2.2), L = Math.max(7, H * 0.7); line(ctx, S, -W / 2, -d, W / 2 - L * 0.45, -d, { cap: 'butt' }); line(ctx, S, -W / 2, d, W / 2 - L * 0.45, d, { cap: 'butt' }); head(ctx, S, W / 2, 0, 0, L, S.stroke, { open: true, wide: 0.6 }); } },
  { id: 'site-star', cat: 'reactions', name: 'Active site *', keys: 'asterisk star active site adsorption catalyst', w: 0.5, h: 0.5, params: { colour: '#111111' }, schema: [['colour', 'Colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { const r = Math.min(W, H) / 2; for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3 + Math.PI / 2; line(ctx, S, -r * Math.cos(a), -r * Math.sin(a), r * Math.cos(a), r * Math.sin(a), { colour: p.colour, lw: Math.max(S.lw, r * 0.22) }); } } },

  // ── atoms & crystals ──
  { id: 'atom', cat: 'structure', name: 'Atom', keys: 'atom ball sphere element', w: 0.9, h: 0.9, params: { colour: '#9aa5b1', label: '', size: 7, shade: true }, schema: [['colour', 'Colour', 'color'], ['label', 'Element', 'text'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }], ['shade', 'Shading', 'check']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { ball(ctx, S, 0, 0, W / 2 * 0.96, H / 2 * 0.96, p.colour, p.shade); if (p.label) S.text(p.label, 0, 0, { size: p.size, align: 'center', bold: true, color: light(p.colour) ? '#111' : '#fff' }); } },
  { id: 'bond', cat: 'structure', name: 'Bond', keys: 'bond single double triple dashed wedge hashed', w: 1.4, h: 0.5, params: { style: 'single' }, schema: [['style', 'Bond', 'select', { single: 'Single', double: 'Double (inner line, as in rings)', 'double-c': 'Double (centred)', triple: 'Triple', aromatic: 'Aromatic (line + dashes)', dashed: 'Dashed (partial)', wedge: 'Wedge (towards you)', hashed: 'Hashed (away)' }]], anchors: [[-1, 0], [1, 0], [0, 0]],
    draw(ctx, p, W, H, S) { const lw = Math.max(S.lw * 1.3, 1), x1 = -W / 2, x2 = W / 2;
      if (p.style === 'wedge') { ctx.beginPath(); ctx.moveTo(x1, -lw * 0.25); ctx.lineTo(x2, -H * 0.3); ctx.lineTo(x2, H * 0.3); ctx.lineTo(x1, lw * 0.25); ctx.closePath(); paint(ctx, S, S.stroke, 'none'); return; }
      const sp = Math.max(lw * 2.6, H * 0.2), inset = (x2 - x1) * 0.12;
      if (p.style === 'double' || p.style === 'aromatic') { line(ctx, S, x1, 0, x2, 0, { lw, cap: 'butt' }); line(ctx, S, x1 + inset, sp, x2 - inset, sp, { lw, cap: 'butt', dash: p.style === 'aromatic' ? [lw * 2.5, lw * 2] : null }); return; }
      if (p.style === 'hashed') { for (let i = 1; i <= 7; i++) { const t = i / 7, x = x1 + (x2 - x1) * t; line(ctx, S, x, -H * 0.3 * t, x, H * 0.3 * t, { lw: lw * 0.8, cap: 'butt' }); } return; }
      const n = p.style === 'double-c' ? 2 : p.style === 'triple' ? 3 : 1;
      for (let i = 0; i < n; i++) line(ctx, S, x1, (i - (n - 1) / 2) * sp, x2, (i - (n - 1) / 2) * sp, { lw, cap: 'butt', dash: p.style === 'dashed' ? [lw * 2.5, lw * 2] : null }); } },
  { id: 'hbond', cat: 'structure', name: 'H-bond / interaction', keys: 'hydrogen bond interaction dotted van der waals', w: 1.4, h: 0.3, params: {}, schema: [], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { line(ctx, S, -W / 2, 0, W / 2, 0, { dash: [S.lw * 0.1, S.lw * 2.6], lw: S.lw * 1.4 }); } },
  { id: 'hexagon', cat: 'structure', name: 'Hexagon ring', keys: 'hexagon ring cyclohexane six', w: 1.6, h: 1.6, params: { aromatic: false }, schema: [['aromatic', 'Aromatic circle', 'check']],
    anchors: () => Array.from({ length: 6 }, (_, i) => [Math.cos(-Math.PI / 2 + i * Math.PI / 3), Math.sin(-Math.PI / 2 + i * Math.PI / 3)]).concat([[0, 0]]),
    draw(ctx, p, W, H, S) { const P = i => [W / 2 * Math.cos(-Math.PI / 2 + i * Math.PI / 3), H / 2 * Math.sin(-Math.PI / 2 + i * Math.PI / 3)]; ctx.beginPath(); for (let i = 0; i <= 6; i++) ctx[i ? 'lineTo' : 'moveTo'](...P(i % 6)); ctx.closePath(); paint(ctx, S, 'none'); if (p.aromatic) { ctx.beginPath(); ctx.ellipse(0, 0, W / 2 * 0.55, H / 2 * 0.55, 0, 0, TAU); paint(ctx, S, 'none'); } } },
  { id: 'aromatic', cat: 'structure', name: 'Aromatic ring', keys: 'benzene aromatic ring circle', w: 1.6, h: 1.6, params: {}, schema: [],
    anchors: () => Array.from({ length: 6 }, (_, i) => [Math.cos(-Math.PI / 2 + i * Math.PI / 3), Math.sin(-Math.PI / 2 + i * Math.PI / 3)]).concat([[0, 0]]),
    draw(ctx, p, W, H, S) { SHAPES.find(s => s.id === 'hexagon').draw(ctx, { aromatic: true }, W, H, S); } },
  { id: 'cube', cat: 'structure', name: 'Cube (unit cell)', keys: 'cube unit cell box lattice 3d', w: 2.2, h: 2.2, params: { depth: 0.35 }, schema: [['depth', 'Depth (0.1–0.6)', 'number', { min: 0.1, max: 0.6, step: 0.05 }]],
    anchors: p => { const d = Math.max(0.1, Math.min(0.6, Number(p.depth) || 0.35)), s = 2 / (1 + d), out = []; for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) out.push([-1 + i * s + k * s * d, 1 - j * s - k * s * d]); return out; },
    draw(ctx, p, W, H, S) { const d = Math.max(0.1, Math.min(0.6, Number(p.depth) || 0.35)), sx = W / (1 + d), sy = H / (1 + d), v = (i, j, k) => [-W / 2 + i * sx + k * sx * d, H / 2 - j * sy - k * sy * d];
      const E = [[0, 0, 0, 1, 0, 0], [0, 0, 0, 0, 1, 0], [0, 0, 0, 0, 0, 1], [1, 1, 1, 0, 1, 1], [1, 1, 1, 1, 0, 1], [1, 1, 1, 1, 1, 0], [1, 0, 0, 1, 1, 0], [1, 0, 0, 1, 0, 1], [0, 1, 0, 1, 1, 0], [0, 1, 0, 0, 1, 1], [0, 0, 1, 1, 0, 1], [0, 0, 1, 0, 1, 1]];
      const back = (i, j, k) => i === 0 && j === 0 && k === 1;
      E.forEach(e => line(ctx, S, ...v(e[0], e[1], e[2]), ...v(e[3], e[4], e[5]), { dash: back(e[0], e[1], e[2]) || back(e[3], e[4], e[5]) ? [3, 3] : null })); } },
  { id: 'cell2d', cat: 'structure', name: 'Parallelogram cell', keys: '2d cell lattice parallelogram oblique hexagonal', w: 2.4, h: 1.6, params: { angle: 60 }, schema: [['angle', 'Angle (°)', 'number', { min: 30, max: 90, step: 5 }]],
    anchors: p => { const s = 1 / Math.tan((Number(p.angle) || 60) * Math.PI / 180) * 0.9; return [[-1, 1], [1 - s, 1], [1, -1], [-1 + s, -1]]; },
    draw(ctx, p, W, H, S) { const off = Math.min(W * 0.45, H / Math.tan(Math.max(30, Math.min(90, Number(p.angle) || 60)) * Math.PI / 180)); ctx.beginPath(); ctx.moveTo(-W / 2, H / 2); ctx.lineTo(W / 2 - off, H / 2); ctx.lineTo(W / 2, -H / 2); ctx.lineTo(-W / 2 + off, -H / 2); ctx.closePath(); paint(ctx, S, 'none'); } },
  { id: 'lattice', cat: 'structure', name: 'Lattice of dots', keys: 'lattice grid points dots array', w: 3, h: 2, params: { rows: 4, cols: 6, colour: '#555555', dot: 0.18 }, schema: [['rows', 'Rows', 'number', { min: 1, max: 30, step: 1 }], ['cols', 'Columns', 'number', { min: 1, max: 30, step: 1 }], ['dot', 'Dot size (0.05–0.8 of spacing)', 'number', { min: 0.05, max: 0.8, step: 0.05 }], ['colour', 'Colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { const R = Math.max(1, Math.min(30, Math.round(p.rows))), C = Math.max(1, Math.min(30, Math.round(p.cols))), dx = W / C, dy = H / R, r = Math.min(dx, dy) * Math.max(0.05, Math.min(0.8, Number(p.dot) || 0.18)) / 2; for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { ctx.beginPath(); ctx.arc(-W / 2 + (j + 0.5) * dx, -H / 2 + (i + 0.5) * dy, r, 0, TAU); paint(ctx, S, p.colour, 'none'); } } },
  { id: 'atom-row', cat: 'structure', name: 'Atom row (surface layer)', keys: 'surface layer row atoms slab metal', w: 4, h: 0.5, params: { n: 8, colour: '#9aa5b1', shade: true }, schema: [['n', 'Atoms', 'number', { min: 1, max: 40, step: 1 }], ['colour', 'Colour', 'color'], ['shade', 'Shading', 'check']],
    anchors: p => { const n = Math.max(1, Math.min(40, Math.round(p.n))); return Array.from({ length: n }, (_, i) => [-1 + (2 * i + 1) / n, 0]).concat(Array.from({ length: Math.max(0, n - 1) }, (_, i) => [-1 + (2 * i + 2) / n, -1])); },
    note: 'Copy a row, shift it by half an atom and stack it to build a slab; atoms of the next row snap into the hollows.',
    draw(ctx, p, W, H, S) { const n = Math.max(1, Math.min(40, Math.round(p.n))), d = W / n; for (let i = 0; i < n; i++) ball(ctx, S, -W / 2 + (i + 0.5) * d, 0, d / 2 * 0.98, H / 2 * 0.98, p.colour, p.shade); } },
  { id: 'vacancy', cat: 'structure', name: 'Vacancy', keys: 'vacancy defect missing atom dashed circle', w: 0.9, h: 0.9, params: {}, schema: [], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { ctx.save(); ctx.setLineDash([3, 2.5]); ctx.beginPath(); ctx.ellipse(0, 0, W / 2 * 0.95, H / 2 * 0.95, 0, 0, TAU); paint(ctx, S, 'none'); ctx.restore(); } },
  { id: 'dative', cat: 'structure', name: 'Coordination bond →', keys: 'dative coordination bond donor acceptor arrow ligand', w: 1.4, h: 0.4, params: {}, schema: [], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { arrow(ctx, S, -W / 2, 0, W / 2, 0, { lw: Math.max(S.lw * 1.2, 1) }); } },
  { id: 'lone-pair', cat: 'structure', name: 'Lone pair ··', keys: 'lone pair electrons dots', w: 0.5, h: 0.2, params: {}, schema: [], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { const r = Math.min(H / 2, W * 0.14); [-W / 4, W / 4].forEach(x => { ctx.beginPath(); ctx.arc(x, 0, r, 0, TAU); paint(ctx, S, S.stroke, 'none'); }); } },
  { id: 'charge', cat: 'structure', name: 'Charge mark δ+ ⊕ •', keys: 'charge partial delta plus minus radical dot', w: 0.6, h: 0.5, params: { mark: 'δ+', size: 9 }, schema: [['mark', 'Mark', 'select', { 'δ+': 'δ+', 'δ−': 'δ−', '⊕': '⊕', '⊖': '⊖', '•': '• radical', '+': '+', '−': '−', '2+': '2+', '2−': '2−' }], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { if (p.mark === '•') { ctx.beginPath(); ctx.arc(0, 0, Math.min(W, H) * 0.18, 0, TAU); paint(ctx, S, S.stroke, 'none'); return; } S.text(p.mark === 'δ+' ? 'δ^{+}' : p.mark === 'δ−' ? 'δ^{−}' : p.mark, 0, 0, { size: p.size, align: 'center', color: S.stroke }); } },

  // ── physics ──
  { id: 'vector', cat: 'physics', name: 'Vector', keys: 'vector arrow thick force momentum', w: 2, h: 0.5, params: { colour: '#111111', label: '', size: 8, head: 'filled' }, schema: [['colour', 'Colour', 'color'], ['head', 'Head', 'select', HEADS], ...TXT], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { arrow(ctx, S, -W / 2, 0, W / 2, 0, { colour: p.colour, lw: S.lw * 2.2, L: Math.max(8, S.lw * 8), ...headOpt(p) }); if (p.label) S.text(p.label, 0, -H / 2, { size: p.size, align: 'center', bold: true, italic: true }); } },
  { id: 'field-line', cat: 'physics', name: 'Field line', keys: 'field line electric magnetic curved arrow', w: 3, h: 1, params: { bend: 0, colour: '#111111' }, schema: [['bend', 'Curve (−1 to 1)', 'number', { min: -1, max: 1, step: 0.1 }], ['colour', 'Colour', 'color']], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const b = (Number(p.bend) || 0) * H; ctx.beginPath(); ctx.moveTo(-W / 2, 0); ctx.quadraticCurveTo(0, -2 * b * 0.5 * 2, W / 2, 0); paint(ctx, S, 'none', p.colour); head(ctx, S, 0, -b, 0, headLen(S), p.colour); } },
  { id: 'spring', cat: 'physics', name: 'Spring', keys: 'spring coil oscillator', w: 3, h: 0.6, params: { coils: 8 }, schema: [['coils', 'Coils', 'number', { min: 2, max: 40, step: 1 }]], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const n = Math.max(2, Math.round(p.coils)), lead = W * 0.08; ctx.beginPath(); ctx.moveTo(-W / 2, 0); ctx.lineTo(-W / 2 + lead, 0); for (let i = 0; i <= n * 20; i++) { const t = i / (n * 20); ctx.lineTo(-W / 2 + lead + (W - 2 * lead) * t, -H / 2 * 0.9 * Math.sin(TAU * n * t)); } ctx.lineTo(W / 2, 0); paint(ctx, S, 'none'); } },
  { id: 'wave', cat: 'physics', name: 'Wave', keys: 'wave sine oscillation damped', w: 3, h: 0.8, params: { cycles: 3, damping: 0, colour: '#111111' }, schema: [['cycles', 'Cycles', 'number', { min: 0.5, max: 30, step: 0.5 }], ['damping', 'Damping (0–5)', 'number', { min: 0, max: 5, step: 0.25 }], ['colour', 'Colour', 'color']], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { wavePath(ctx, -W / 2, W / 2, 0, H / 2 * 0.95, Number(p.cycles) || 1, Number(p.damping) || 0); paint(ctx, S, 'none', p.colour); } },
  { id: 'lens', cat: 'physics', name: 'Lens', keys: 'lens optics convex concave', w: 0.7, h: 2.6, params: { type: 'convex', fill: '#d6ebfa' }, schema: [['type', 'Lens', 'select', { convex: 'Convex', concave: 'Concave' }], ['fill', 'Glass', 'color', { none: true }]], anchors: [[0, 0], [0, -1], [0, 1]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); if (p.type === 'concave') { ctx.moveTo(-W / 2, -H / 2); ctx.lineTo(W / 2, -H / 2); ctx.quadraticCurveTo(0, 0, W / 2, H / 2); ctx.lineTo(-W / 2, H / 2); ctx.quadraticCurveTo(0, 0, -W / 2, -H / 2); } else { ctx.moveTo(0, -H / 2); ctx.quadraticCurveTo(W, 0, 0, H / 2); ctx.quadraticCurveTo(-W, 0, 0, -H / 2); } ctx.closePath(); paint(ctx, S, p.fill); } },
  { id: 'mirror', cat: 'physics', name: 'Mirror', keys: 'mirror reflector optics hatched', w: 0.4, h: 2.4, params: {}, schema: [], anchors: [[0, 0], [0, -1], [0, 1]],
    draw(ctx, p, W, H, S) { line(ctx, S, 0, -H / 2, 0, H / 2, { lw: S.lw * 1.6, cap: 'butt' }); hatch(ctx, S, 0, -H / 2, 0, H / 2, 1, Math.max(3, Math.round(H / S.pt(7))), Math.min(W, S.pt(6))); } },
  { id: 'ray', cat: 'physics', name: 'Light ray / beam', keys: 'light ray beam laser arrow glow', w: 3, h: 0.4, params: { colour: '#e0605a', glow: false, head: 'filled' }, schema: [['colour', 'Colour', 'color'], ['head', 'Head', 'select', HEADS], ['glow', 'Glow', 'check']], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { if (p.glow) { ctx.save(); ctx.globalAlpha *= 0.25; line(ctx, S, -W / 2, 0, W / 2 - headLen(S), 0, { colour: p.colour, lw: Math.max(S.lw * 5, H * 0.7), cap: 'butt' }); ctx.restore(); } arrow(ctx, S, -W / 2, 0, W / 2, 0, { colour: p.colour, lw: S.lw * 1.4, ...headOpt(p) }); } },
  { id: 'moment', cat: 'physics', name: 'Magnetic moment', keys: 'magnetic moment spin vector circle', w: 1.2, h: 1.2, params: { colour: '#d32f2f' }, schema: [['colour', 'Arrow colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); ctx.ellipse(0, 0, W / 2 * 0.9, H / 2 * 0.9, 0, 0, TAU); paint(ctx, S, '#ffffff'); arrow(ctx, S, 0, H / 2 * 0.6, 0, -H / 2 * 0.65, { colour: p.colour, lw: S.lw * 1.8 }); } },
  { id: 'xyz', cat: 'physics', name: 'xyz axes', keys: 'axes triad coordinate x y z', w: 1.8, h: 1.8, params: { x: 'x', y: 'y', z: 'z', size: 8 }, schema: [['x', 'Right axis', 'text'], ['z', 'Up axis', 'text'], ['y', 'Diagonal axis', 'text'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]], anchors: [[-0.4, 0.4]],
    draw(ctx, p, W, H, S) { const o = [-W / 2 + W * 0.3, H / 2 - H * 0.3]; arrow(ctx, S, ...o, W / 2 - S.pt(6), o[1]); arrow(ctx, S, ...o, o[0], -H / 2 + S.pt(6)); arrow(ctx, S, ...o, -W / 2 + S.pt(2), H / 2 - S.pt(2)); S.text(p.x, W / 2, o[1] + S.pt(p.size * 0.9), { size: p.size, align: 'right', italic: true }); S.text(p.z, o[0] + S.pt(4), -H / 2 + S.pt(4), { size: p.size, italic: true }); S.text(p.y, -W / 2 + S.pt(9), H / 2 - S.pt(3), { size: p.size, italic: true }); } },
  { id: 'angle-arc', cat: 'physics', name: 'Angle arc θ', keys: 'angle arc theta degrees', w: 1.6, h: 1.6, params: { sweep: 60, label: 'θ', size: 8, legs: true }, schema: [['sweep', 'Angle (°)', 'number', { min: 5, max: 355, step: 5 }], ...TXT, ['legs', 'Draw the two sides', 'check']], anchors: [[-1, 1]],
    draw(ctx, p, W, H, S) { const o = [-W / 2, H / 2], a = (Number(p.sweep) || 60) * Math.PI / 180, R = Math.min(W, H), r = R * 0.45; if (p.legs) { line(ctx, S, ...o, o[0] + R, o[1]); line(ctx, S, ...o, o[0] + R * Math.cos(-a), o[1] + R * Math.sin(-a)); } ctx.beginPath(); ctx.arc(o[0], o[1], r, -a, 0); paint(ctx, S, 'none'); S.text(p.label, o[0] + (r + S.pt(5)) * Math.cos(-a / 2), o[1] + (r + S.pt(5)) * Math.sin(-a / 2), { size: p.size, italic: true }); } },
  { id: 'dimension', cat: 'physics', name: 'Dimension line', keys: 'dimension length measure distance ticks', w: 3, h: 0.6, params: { label: '1.2 nm', size: 8 }, schema: TXT, anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const t = H * 0.3; line(ctx, S, -W / 2, -t, -W / 2, t); line(ctx, S, W / 2, -t, W / 2, t); arrow(ctx, S, -W / 2, 0, W / 2, 0, { heads: 'both', L: Math.max(4, S.lw * 4) }); if (p.label) S.text(p.label, 0, -t - S.pt(p.size * 0.4), { size: p.size, align: 'center' }); } },

  // ── lab & devices ──
  { id: 'beaker', cat: 'lab', name: 'Beaker', keys: 'beaker glassware', w: 1.8, h: 2.2, params: { marks: true }, schema: [['marks', 'Graduations', 'check']], anchors: [[0, 1], [-0.85, -1], [0.95, -1]],
    draw(ctx, p, W, H, S) { const lip = W * 0.08, x0 = -W / 2 + lip, x1 = W / 2 - lip * 0.3; ctx.beginPath(); ctx.moveTo(-W / 2, -H / 2); ctx.quadraticCurveTo(x0, -H / 2, x0, -H / 2 + lip); ctx.lineTo(x0, H / 2); ctx.lineTo(x1, H / 2); ctx.lineTo(x1, -H / 2); paint(ctx, S, 'none', S.stroke, S.lw * 1.2); if (p.marks) for (let i = 1; i <= 4; i++) line(ctx, S, x1, H / 2 - H * 0.18 * i, x1 - W * 0.14, H / 2 - H * 0.18 * i, { lw: S.lw * 0.7 }); } },
  { id: 'flask', cat: 'lab', name: 'Conical flask', keys: 'erlenmeyer conical flask', w: 2, h: 2.4, params: {}, schema: [], anchors: [[0, 1], [0, -1]],
    draw(ctx, p, W, H, S) { const n = W * 0.14, yn = -H / 2 + H * 0.32; ctx.beginPath(); ctx.moveTo(-n, -H / 2); ctx.lineTo(-n, yn); ctx.lineTo(-W / 2, H / 2); ctx.lineTo(W / 2, H / 2); ctx.lineTo(n, yn); ctx.lineTo(n, -H / 2); paint(ctx, S, 'none', S.stroke, S.lw * 1.2); } },
  { id: 'rb-flask', cat: 'lab', name: 'Round-bottom flask', keys: 'round bottom flask', w: 1.8, h: 2.4, params: {}, schema: [], anchors: [[0, 1], [0, -1]],
    draw(ctx, p, W, H, S) { const r = Math.min(W / 2, H * 0.36), cy = H / 2 - r, n = W * 0.12, a = Math.asin(Math.min(1, n / r)); ctx.beginPath(); ctx.moveTo(-n, -H / 2); ctx.lineTo(-n, cy - r * Math.cos(a)); ctx.arc(0, cy, r, -Math.PI / 2 - a, -Math.PI / 2 + a, true); ctx.lineTo(n, -H / 2); paint(ctx, S, 'none', S.stroke, S.lw * 1.2); } },
  { id: 'test-tube', cat: 'lab', name: 'Test tube', keys: 'test tube vial', w: 0.7, h: 2.6, params: {}, schema: [], anchors: [[0, 1], [0, -1]],
    draw(ctx, p, W, H, S) { const r = W / 2, yb = H / 2 - r; ctx.beginPath(); ctx.moveTo(-r, -H / 2); ctx.lineTo(-r, yb); ctx.arc(0, yb, r, Math.PI, 0, true); ctx.lineTo(r, -H / 2); paint(ctx, S, 'none', S.stroke, S.lw * 1.2); } },
  { id: 'liquid', cat: 'lab', name: 'Liquid fill', keys: 'liquid solution electrolyte fill water', w: 1.6, h: 1, params: { colour: '#9ec5ee', top: 'flat' }, schema: [['colour', 'Colour', 'color'], ['top', 'Surface', 'select', { flat: 'Flat', wavy: 'Wavy' }]], anchors: [[0, 1], [-1, 1], [1, 1]],
    note: 'Put it inside glassware and send it backward ([) so the glass outline stays on top.',
    draw(ctx, p, W, H, S) { ctx.beginPath(); ctx.moveTo(-W / 2, H / 2); ctx.lineTo(-W / 2, -H / 2); if (p.top === 'wavy') for (let i = 0; i <= 40; i++) ctx.lineTo(-W / 2 + W * i / 40, -H / 2 + Math.sin(i / 40 * TAU * 3) * Math.min(H * 0.06, S.pt(1.5))); else ctx.lineTo(W / 2, -H / 2); ctx.lineTo(W / 2, H / 2); ctx.closePath(); paint(ctx, S, p.colour, 'none'); } },
  { id: 'bubbles', cat: 'lab', name: 'Gas bubbles', keys: 'gas bubbles evolution h2 o2', w: 0.8, h: 1.4, params: { n: 7 }, schema: [['n', 'Bubbles', 'number', { min: 2, max: 30, step: 1 }]], anchors: [[0, 1]],
    draw(ctx, p, W, H, S) { const n = Math.max(2, Math.min(30, Math.round(p.n))); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = Math.sin(i * 2.4) * W * 0.3, y = H / 2 - t * H, r = Math.min(W, H) * (0.06 + 0.1 * t); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); paint(ctx, S, '#ffffff', S.stroke, Math.max(0.5, S.lw * 0.7)); } } },
  { id: 'electrode', cat: 'lab', name: 'Electrode', keys: 'electrode plate anode cathode working counter', w: 0.3, h: 2.2, params: { colour: '#3f4a57', label: '', size: 8 }, schema: [['colour', 'Colour', 'color'], ...TXT], anchors: [[0, -1], [0, 1]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); ctx.rect(-W / 2, -H / 2, W, H); paint(ctx, S, p.colour); if (p.label) S.text(p.label, 0, H / 2 + S.pt(p.size * 0.8), { size: p.size, align: 'center' }); } },
  { id: 'wire', cat: 'lab', name: 'Wire with joints', keys: 'wire connection circuit joint dot', w: 2.4, h: 0.3, params: { ends: true }, schema: [['ends', 'Joint dots at the ends', 'check']], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { line(ctx, S, -W / 2, 0, W / 2, 0); if (p.ends) [-W / 2, W / 2].forEach(x => { ctx.beginPath(); ctx.arc(x, 0, Math.max(1.5, S.lw * 1.8), 0, TAU); paint(ctx, S, S.stroke, 'none'); }); } },
  { id: 'meter', cat: 'lab', name: 'Meter / source', keys: 'meter voltmeter ammeter source potentiostat circle V A', w: 0.8, h: 0.8, params: { text: 'V', size: 9 }, schema: [['text', 'Inside', 'select', { V: 'V (voltmeter)', A: 'A (ammeter)', '~': '~ (AC source)', 'G': 'G', 'P': 'P (potentiostat)' }], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]], anchors: [[-1, 0], [1, 0], [0, -1], [0, 1]],
    draw(ctx, p, W, H, S) { ctx.beginPath(); ctx.ellipse(0, 0, W / 2 * 0.95, H / 2 * 0.95, 0, 0, TAU); paint(ctx, S, '#ffffff'); S.text(p.text, 0, 0, { size: p.size, align: 'center', bold: true, color: S.stroke }); } },
  { id: 'battery', cat: 'lab', name: 'Battery cell', keys: 'battery cell circuit symbol', w: 1.6, h: 0.8, params: { signs: true }, schema: [['signs', '+ / − signs', 'check']], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const g = W * 0.1; line(ctx, S, -W / 2, 0, -g / 2, 0); line(ctx, S, g / 2, 0, W / 2, 0); line(ctx, S, -g / 2, -H * 0.42, -g / 2, H * 0.42, { lw: S.lw * 1.2, cap: 'butt' }); line(ctx, S, g / 2, -H * 0.22, g / 2, H * 0.22, { lw: S.lw * 2.4, cap: 'butt' }); if (p.signs) { S.text('+', -g * 1.6, -H * 0.36, { size: 8, align: 'center' }); S.text('−', g * 1.6, -H * 0.36, { size: 8, align: 'center' }); } } },
  { id: 'resistor', cat: 'lab', name: 'Resistor', keys: 'resistor resistance zigzag circuit load', w: 1.8, h: 0.5, params: {}, schema: [], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const L = W * 0.2; ctx.beginPath(); ctx.moveTo(-W / 2, 0); ctx.lineTo(-W / 2 + L, 0); for (let i = 0; i <= 6; i++) ctx.lineTo(-W / 2 + L + (W - 2 * L) * (i + 0.5) / 7, (i % 2 ? 1 : -1) * H / 2 * 0.85); ctx.lineTo(W / 2 - L, 0); ctx.lineTo(W / 2, 0); paint(ctx, S, 'none'); } },
  { id: 'membrane', cat: 'lab', name: 'Membrane / separator', keys: 'membrane separator nafion dashed', w: 0.2, h: 2.2, params: {}, schema: [], anchors: [[0, -1], [0, 1]],
    draw(ctx, p, W, H, S) { line(ctx, S, 0, -H / 2, 0, H / 2, { lw: Math.max(S.lw * 2, W * 0.5), dash: [S.lw * 4, S.lw * 3], cap: 'butt' }); } },
  { id: 'light-source', cat: 'lab', name: 'Light source', keys: 'sun lamp light rays illumination', w: 1.6, h: 1.6, params: { rays: 12, colour: '#f5b301' }, schema: [['rays', 'Rays', 'number', { min: 4, max: 32, step: 1 }], ['colour', 'Colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { const R = Math.min(W, H) / 2, n = Math.max(4, Math.min(32, Math.round(p.rays))); ctx.beginPath(); ctx.arc(0, 0, R * 0.42, 0, TAU); paint(ctx, S, p.colour, 'none'); for (let i = 0; i < n; i++) { const a = i * TAU / n; line(ctx, S, R * 0.55 * Math.cos(a), R * 0.55 * Math.sin(a), R * 0.95 * Math.cos(a), R * 0.95 * Math.sin(a), { colour: p.colour, lw: Math.max(1, S.lw * 1.4) }); } } },
  { id: 'laser', cat: 'lab', name: 'Laser box', keys: 'laser source box', w: 1.6, h: 0.8, params: { label: 'Laser', size: 7 }, schema: TXT, anchors: [[1, 0]],
    draw(ctx, p, W, H, S) { roundRect(ctx, -W / 2, -H / 2, W, H, Math.min(W, H) * 0.12); paint(ctx, S, '#3f4a57'); ctx.beginPath(); ctx.rect(W / 2 - W * 0.06, -H * 0.12, W * 0.06, H * 0.24); paint(ctx, S, '#e0605a', 'none'); if (p.label) S.text(p.label, -W * 0.03, 0, { size: p.size, align: 'center', color: '#fff' }); } },
  { id: 'detector', cat: 'lab', name: 'Detector', keys: 'detector sensor box camera spectrometer', w: 1.4, h: 0.9, params: { label: 'Detector', size: 7 }, schema: TXT, anchors: [[-1, 0]],
    draw(ctx, p, W, H, S) { roundRect(ctx, -W / 2, -H / 2, W, H, Math.min(W, H) * 0.1); paint(ctx, S, '#e9edf2'); ctx.beginPath(); ctx.rect(-W / 2, -H * 0.18, W * 0.08, H * 0.36); paint(ctx, S, '#3f4a57', 'none'); if (p.label) S.text(p.label, W * 0.04, 0, { size: p.size, align: 'center' }); } },
  { id: 'thermometer', cat: 'lab', name: 'Thermometer', keys: 'thermometer temperature heat', w: 0.5, h: 2.2, params: { level: 0.6, colour: '#d32f2f' }, schema: [['level', 'Level (0–1)', 'number', { min: 0, max: 1, step: 0.05 }], ['colour', 'Colour', 'color']], anchors: [[0, 1]],
    draw(ctx, p, W, H, S) { const r = W / 2 * 0.95, tw = W * 0.32, yb = H / 2 - r, top = -H / 2 + tw / 2, lv = yb - (yb - top) * Math.max(0, Math.min(1, Number(p.level) || 0)); ctx.beginPath(); ctx.rect(-tw / 4, lv, tw / 2, yb - lv); paint(ctx, S, p.colour, 'none'); ctx.beginPath(); ctx.arc(0, yb, r * 0.7, 0, TAU); paint(ctx, S, p.colour, 'none'); ctx.beginPath(); ctx.moveTo(-tw / 2, yb - r * 0.75); ctx.lineTo(-tw / 2, top); ctx.arc(0, top, tw / 2, Math.PI, 0); ctx.lineTo(tw / 2, yb - r * 0.75); ctx.arc(0, yb, r, -Math.PI / 2 + 0.45, -Math.PI / 2 - 0.45 + TAU); ctx.closePath(); paint(ctx, S, 'none'); } },
  { id: 'flame', cat: 'lab', name: 'Heat (flame)', keys: 'flame heat fire burner temperature', w: 0.9, h: 1.3, params: { colour: '#f57c00' }, schema: [['colour', 'Colour', 'color']], anchors: [[0, 1]],
    draw(ctx, p, W, H, S) { const f = (s, c) => { ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.bezierCurveTo(-W / 2 * s, H / 2, -W / 2 * s, -H * 0.05 * s, 0, -H / 2 * s); ctx.bezierCurveTo(W / 2 * s * 0.6, -H * 0.15 * s, W / 2 * s, H / 2, 0, H / 2); ctx.closePath(); paint(ctx, S, c, 'none'); }; f(1, p.colour); f(0.55, '#ffd54f'); } },
  { id: 'cylinder', cat: 'lab', name: 'Gas cylinder', keys: 'gas cylinder bottle tank n2 h2 co2', w: 0.8, h: 2.4, params: { label: 'N_{2}', colour: '#78909c', size: 8 }, schema: [['colour', 'Colour', 'color'], ...TXT], anchors: [[0, 1], [0, -1]],
    draw(ctx, p, W, H, S) { const r = W / 2, top = -H / 2 + H * 0.12; ctx.beginPath(); ctx.moveTo(-r, H / 2); ctx.lineTo(-r, top + r); ctx.arc(0, top + r, r, Math.PI, 0); ctx.lineTo(r, H / 2); ctx.closePath(); paint(ctx, S, p.colour); ctx.beginPath(); ctx.rect(-r * 0.25, -H / 2, r * 0.5, H * 0.12 + S.lw); paint(ctx, S, '#cfd8dc'); if (p.label) S.text(p.label, 0, H * 0.1, { size: p.size, align: 'center', color: light(p.colour) ? '#111' : '#fff', bold: true }); } },

  // ── general & annotation ──
  { id: 'bracket', cat: 'general', name: 'Bracket', keys: 'bracket square curly round brace parenthesis label', w: 0.6, h: 2.4, params: { type: 'curly', side: 'right', label: '', size: 8 }, schema: [['type', 'Bracket', 'select', { square: '[ ]', curly: '{ }', round: '( )' }], ['side', 'Opens to the', 'select', { right: 'Right ( [ {', left: 'Left ) ] }' }], ...TXT], anchors: [[-1, -1], [-1, 1], [1, 0]],
    draw(ctx, p, W, H, S) { ctx.save(); if (p.side === 'left') ctx.scale(-1, 1); const x0 = -W / 2, x1 = W / 2 * 0.2; ctx.beginPath();
      if (p.type === 'square') { ctx.moveTo(x1, -H / 2); ctx.lineTo(x0, -H / 2); ctx.lineTo(x0, H / 2); ctx.lineTo(x1, H / 2); }
      else if (p.type === 'round') { ctx.moveTo(x1, -H / 2); ctx.quadraticCurveTo(x0 - W * 0.3, 0, x1, H / 2); }
      else { const m = (x0 + x1) / 2; ctx.moveTo(x1, -H / 2); ctx.quadraticCurveTo(m, -H / 2, m, -H / 4); ctx.quadraticCurveTo(m, 0, x0, 0); ctx.quadraticCurveTo(m, 0, m, H / 4); ctx.quadraticCurveTo(m, H / 2, x1, H / 2); }
      paint(ctx, S, 'none'); ctx.restore(); if (p.label) S.text(p.label, p.side === 'left' ? -W / 2 - S.pt(2) : W / 2 * 0.2 + S.pt(3), 0, { size: p.size, align: p.side === 'left' ? 'right' : 'left' }); } },
  { id: 'callout', cat: 'general', name: 'Callout', keys: 'callout speech bubble note pointer label', w: 3, h: 1.4, params: { text: 'Note', size: 8, fill: '#ffffff', tail: 'bottom-left' }, schema: [['text', 'Text', 'text'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }], ['fill', 'Fill', 'color', { none: true }], ['tail', 'Pointer', 'select', { 'bottom-left': 'Bottom left', 'bottom-right': 'Bottom right', 'top-left': 'Top left', 'top-right': 'Top right' }]],
    anchors: p => [[p.tail?.includes('right') ? 0.55 : -0.55, p.tail?.startsWith('top') ? -1 : 1]],
    draw(ctx, p, W, H, S) { const bh = H * 0.72, top = p.tail?.startsWith('top'), y0 = top ? -H / 2 + (H - bh) : -H / 2, r = Math.min(W, bh) * 0.18, tx = (p.tail?.includes('right') ? 1 : -1) * W * 0.28, tipX = (p.tail?.includes('right') ? 1 : -1) * W * 0.275 * 2;
      ctx.beginPath(); ctx.moveTo(-W / 2 + r, y0); ctx.lineTo(W / 2 - r, y0); ctx.arcTo(W / 2, y0, W / 2, y0 + r, r); ctx.lineTo(W / 2, y0 + bh - r); ctx.arcTo(W / 2, y0 + bh, W / 2 - r, y0 + bh, r); ctx.lineTo(-W / 2 + r, y0 + bh); ctx.arcTo(-W / 2, y0 + bh, -W / 2, y0 + bh - r, r); ctx.lineTo(-W / 2, y0 + r); ctx.arcTo(-W / 2, y0, -W / 2 + r, y0, r); ctx.closePath(); paint(ctx, S, p.fill);
      ctx.beginPath(); if (top) { ctx.moveTo(tx - W * 0.08, y0); ctx.lineTo(tipX / 2, -H / 2); ctx.lineTo(tx + W * 0.08, y0); } else { ctx.moveTo(tx - W * 0.08, y0 + bh); ctx.lineTo(tipX / 2, H / 2); ctx.lineTo(tx + W * 0.08, y0 + bh); } paint(ctx, S, p.fill); ctx.beginPath(); ctx.rect(tx - W * 0.08 + S.lw, (top ? y0 : y0 + bh) - S.lw * 1.2, W * 0.16 - 2 * S.lw, S.lw * 2.4); if (p.fill !== 'none') { ctx.fillStyle = p.fill; ctx.fill(); }
      S.text(p.text, 0, y0 + bh / 2, { size: p.size, align: 'center' }); } },
  { id: 'tag', cat: 'general', name: 'Label tag', keys: 'tag pill badge label', w: 1.8, h: 0.6, params: { text: 'Label', size: 8, fill: '#e8f0fb' }, schema: [['text', 'Text', 'text'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }], ['fill', 'Fill', 'color', { none: true }]], anchors: [[-1, 0], [1, 0], [0, -1], [0, 1]],
    draw(ctx, p, W, H, S) { roundRect(ctx, -W / 2, -H / 2, W, H, H / 2); paint(ctx, S, p.fill); S.text(p.text, 0, 0, { size: p.size, align: 'center' }); } },
  { id: 'block-arrow', cat: 'general', name: 'Block arrow', keys: 'block arrow big fat right left up down u-turn circular', w: 2.2, h: 1.2, params: { dir: 'right', fill: '#4a8fd8', text: '', size: 8 }, schema: [['dir', 'Shape', 'select', { right: '→ Right', left: '← Left', up: '↑ Up', down: '↓ Down', uturn: '↩ U-turn', circular: '↻ Circular' }], ['fill', 'Fill', 'color'], ['text', 'Text', 'text'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]], anchors: [[-1, 0], [1, 0], [0, -1], [0, 1]],
    draw(ctx, p, W, H, S) { blockArrow(ctx, S, p, W, H); if (p.text) S.text(p.text, 0, 0, { size: p.size, align: 'center', color: light(p.fill) ? '#111' : '#fff', bold: true }); } },
  { id: 'chevron', cat: 'general', name: 'Chevron / step', keys: 'chevron process step stage', w: 2.2, h: 0.9, params: { fill: '#e8f0fb', text: 'Step', size: 8 }, schema: [['fill', 'Fill', 'color'], ['text', 'Text', 'text'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }]], anchors: [[-1, 0], [1, 0]],
    draw(ctx, p, W, H, S) { const t = Math.min(W * 0.3, H * 0.5); ctx.beginPath(); ctx.moveTo(-W / 2, -H / 2); ctx.lineTo(W / 2 - t, -H / 2); ctx.lineTo(W / 2, 0); ctx.lineTo(W / 2 - t, H / 2); ctx.lineTo(-W / 2, H / 2); ctx.lineTo(-W / 2 + t, 0); ctx.closePath(); paint(ctx, S, p.fill); S.text(p.text, t * 0.3, 0, { size: p.size, align: 'center' }); } },
  { id: 'mark', cat: 'general', name: 'Star / cross / tick', keys: 'star cross tick check mark yes no', w: 0.7, h: 0.7, params: { mark: 'star', colour: '#f5b301' }, schema: [['mark', 'Mark', 'select', { star: '★ Star', cross: '✕ Cross', tick: '✓ Tick' }], ['colour', 'Colour', 'color']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { const R = Math.min(W, H) / 2;
      if (p.mark === 'cross') { line(ctx, S, -R * 0.7, -R * 0.7, R * 0.7, R * 0.7, { colour: p.colour, lw: R * 0.28 }); line(ctx, S, -R * 0.7, R * 0.7, R * 0.7, -R * 0.7, { colour: p.colour, lw: R * 0.28 }); return; }
      if (p.mark === 'tick') { ctx.beginPath(); ctx.moveTo(-R * 0.75, 0); ctx.lineTo(-R * 0.2, R * 0.6); ctx.lineTo(R * 0.8, -R * 0.65); ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; paint(ctx, S, 'none', p.colour, R * 0.28); ctx.restore(); return; }
      ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? R * 0.42 : R; ctx[i ? 'lineTo' : 'moveTo'](r * Math.cos(a), r * Math.sin(a)); } ctx.closePath(); paint(ctx, S, p.colour, 'none'); } },
  { id: 'sign', cat: 'general', name: 'Plus / equals', keys: 'plus equals sign math picture equation', w: 0.6, h: 0.6, params: { sign: '+' }, schema: [['sign', 'Sign', 'select', { '+': '+', '=': '=', '−': '−', '×': '×', '→': '→' }]], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { const R = Math.min(W, H) / 2 * 0.8, lw = Math.max(S.lw * 1.6, R * 0.2);
      if (p.sign === '=') { line(ctx, S, -R, -R * 0.32, R, -R * 0.32, { lw }); line(ctx, S, -R, R * 0.32, R, R * 0.32, { lw }); }
      else if (p.sign === '×') { line(ctx, S, -R * 0.75, -R * 0.75, R * 0.75, R * 0.75, { lw }); line(ctx, S, -R * 0.75, R * 0.75, R * 0.75, -R * 0.75, { lw }); }
      else if (p.sign === '→') arrow(ctx, S, -R, 0, R, 0, { lw });
      else { line(ctx, S, -R, 0, R, 0, { lw }); if (p.sign === '+') line(ctx, S, 0, -R, 0, R, { lw }); } } },
  { id: 'highlight', cat: 'general', name: 'Highlight ellipse', keys: 'highlight circle ellipse emphasis dashed ring', w: 2, h: 1.2, params: { colour: '#d32f2f', dashed: true }, schema: [['colour', 'Colour', 'color'], ['dashed', 'Dashed', 'check']], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { ctx.save(); if (p.dashed) ctx.setLineDash([S.lw * 4, S.lw * 3]); ctx.beginPath(); ctx.ellipse(0, 0, W / 2 * 0.97, H / 2 * 0.97, 0, 0, TAU); paint(ctx, S, 'none', p.colour, S.lw * 1.4); ctx.restore(); } },
  { id: 'break', cat: 'general', name: 'Break mark //', keys: 'axis break mark slash', w: 0.6, h: 0.6, params: {}, schema: [], anchors: [[0, 0]],
    draw(ctx, p, W, H, S) { const g = W * 0.18; [-g, g].forEach(dx => { ctx.beginPath(); ctx.moveTo(dx - W * 0.2, H / 2); ctx.lineTo(dx + W * 0.2, -H / 2); ctx.save(); ctx.strokeStyle = '#fff'; ctx.lineWidth = S.lw * 3; ctx.stroke(); ctx.restore(); paint(ctx, S, 'none'); }); } },
  { id: 'free-scale', cat: 'general', name: 'Scale bar (typed)', keys: 'scale bar length free standing', w: 2, h: 0.5, params: { label: '10 nm', size: 8, colour: '#111111' }, schema: [['label', 'Length text', 'text'], ['size', 'Text size (pt)', 'number', { min: 4, step: 0.5 }], ['colour', 'Colour', 'color']], anchors: [[-1, 1], [1, 1]],
    note: 'For pictures, use the picture\'s own "Add scale bar": its length follows the picture.',
    draw(ctx, p, W, H, S) { const th = Math.max(S.pt(2.5), S.lw * 2); ctx.beginPath(); ctx.rect(-W / 2, H / 2 - th, W, th); paint(ctx, S, p.colour, 'none'); if (p.label) S.text(p.label, 0, H / 2 - th - S.pt(p.size * 0.7), { size: p.size, align: 'center', bold: true, color: p.colour }); } },
];

function torus(ctx, S, W, H, p, front) {
  const t = Math.max(0.1, Math.min(0.9, Number(p.thick) || 0.45)), a0 = front ? 0 : Math.PI, a1 = front ? Math.PI : TAU;
  ctx.beginPath(); ctx.ellipse(0, 0, W / 2, H / 2, 0, a0, a1); ctx.ellipse(0, 0, W / 2 * (1 - t * 0.5), H / 2 * (1 - t), 0, a1, a0, true); ctx.closePath();
  paint(ctx, S, p.colour, p.outline ? S.stroke : 'none');
}
function levelLabel(S, p, W, H) {
  if (!p.label) return;
  const s = p.size || 8, side = p.side || 'right';
  if (side === 'left') S.text(p.label, -W / 2 - S.pt(3), 0, { size: s, align: 'right' });
  else if (side === 'above') S.text(p.label, 0, -S.pt(s * 0.75), { size: s, align: 'center' });
  else if (side === 'below') S.text(p.label, 0, S.pt(s * 0.75), { size: s, align: 'center' });
  else S.text(p.label, W / 2 + S.pt(3), 0, { size: s });
  void H;
}
function arrowTexts(S, p, H, d = 0) { if (p.top) S.text(p.top, 0, -d - S.pt(p.size * 0.85), { size: p.size, align: 'center' }); if (p.bottom) S.text(p.bottom, 0, d + S.pt(p.size * 0.85), { size: p.size, align: 'center' }); void H; }
function curly(ctx, S, p, W, H, half) {
  const b = (Number(p.bend) || 0) * H, hl = headLen(S), x1 = -W / 2 + S.lw, x2 = W / 2 - S.lw, y = b >= 0 ? H / 2 - S.lw * 2 : -H / 2 + S.lw * 2, cy = y - 2 * b;
  const a = Math.atan2(y - cy, x2), ex = x2 - Math.cos(a) * hl * 0.7, ey = y - Math.sin(a) * hl * 0.7;
  ctx.beginPath(); ctx.moveTo(x1, y); ctx.quadraticCurveTo(0, cy, ex, ey); paint(ctx, S, 'none');
  head(ctx, S, x2, y, a, hl, S.stroke, { half, flip: b < 0 });
}
function blockArrow(ctx, S, p, W, H) {
  ctx.save();
  if (p.dir === 'circular') { const R = Math.min(W, H) / 2, th = R * 0.32; ctx.beginPath(); ctx.arc(0, 0, R * 0.85, -Math.PI * 0.95, Math.PI * 0.35); ctx.arc(0, 0, R * 0.85 - th, Math.PI * 0.35, -Math.PI * 0.95, true); ctx.closePath(); paint(ctx, S, p.fill); const a = Math.PI * 0.35, cx = (R * 0.85 - th / 2) * Math.cos(a), cy = (R * 0.85 - th / 2) * Math.sin(a); ctx.save(); ctx.translate(cx, cy); ctx.rotate(a + Math.PI / 2); ctx.beginPath(); ctx.moveTo(-th, 0); ctx.lineTo(th, 0); ctx.lineTo(0, th * 1.1); ctx.closePath(); ctx.restore(); paint(ctx, S, p.fill); ctx.restore(); return; }
  if (p.dir === 'uturn') { const t = H * 0.3; ctx.beginPath(); ctx.moveTo(W / 2 - t * 0.2, H / 2); ctx.lineTo(W / 2 - t * 0.2, -H / 2 + H * 0.35); ctx.arc(W / 2 - t * 0.2 - H * 0.35, -H / 2 + H * 0.35, H * 0.35, 0, Math.PI, true); ctx.lineTo(-W / 2 + W * 0.25 + t * 0.8, H * 0.05); ctx.lineTo(-W / 2, H * 0.05); ctx.lineTo(-W / 2 + W * 0.25, H / 2); ctx.lineTo(-W / 2 + W * 0.5, H * 0.05); ctx.lineTo(-W / 2 + W * 0.25 + t * 0.2 + t * 0.8 - t, H * 0.05); ctx.arc(W / 2 - t * 0.2 - H * 0.35, -H / 2 + H * 0.35, H * 0.35 - t, Math.PI, 0); ctx.lineTo(W / 2 - t * 1.2, H / 2); ctx.closePath(); paint(ctx, S, p.fill); ctx.restore(); return; }
  const rot = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[p.dir] || 0, L = rot % Math.PI === 0 ? W : H, T = rot % Math.PI === 0 ? H : W;
  ctx.rotate(rot); const hw = Math.min(L * 0.4, T * 0.7);
  ctx.beginPath(); ctx.moveTo(-L / 2, -T * 0.25); ctx.lineTo(L / 2 - hw, -T * 0.25); ctx.lineTo(L / 2 - hw, -T / 2); ctx.lineTo(L / 2, 0); ctx.lineTo(L / 2 - hw, T / 2); ctx.lineTo(L / 2 - hw, T * 0.25); ctx.lineTo(-L / 2, T * 0.25); ctx.closePath(); paint(ctx, S, p.fill);
  ctx.restore();
}

SHAPES.push(...moreShapes({ paint, line, arrow, arrowPoly, head, ball, shade, roundRect, wavePath, hatch, light, TAU, HEADS, headOpt, TXT }));

export const shapeById = id => SHAPES.find(s => s.id === id) || null;

/** A building block of a kind at (x, y) cm with its default size. */
export function newScience(kind, x = 1, y = 1, params = {}) {
  const d = shapeById(kind); if (!d) throw new Error(`Unknown shape “${kind}”.`);
  if (d.make) return d.make(x, y);   // pieces that are plain lines (their ends snap to other pieces)
  return newObject('sci', { kind, name: d.name, x, y, w: d.w, h: d.h, params: { ...params } });
}

/** Search the library by words (name, category, keywords). */
export function findShapes(query = '', cat = '') {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return SHAPES.filter(s => (!cat || s.cat === cat) && words.every(w => `${s.name} ${s.keys} ${SHAPE_CATS[s.cat]}`.toLowerCase().includes(w)));
}

/** Snap points of a building block on the page (cm), rotation and flips included. */
export function shapeAnchors(o) {
  const d = shapeById(o.kind); if (!d) return [];
  const p = { ...d.params, ...o.params }, A = typeof d.anchors === 'function' ? d.anchors(p) : d.anchors || [[0, 0]];
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2, a = (Number(o.rot) || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return A.map(([u, v]) => { const lx = u * (o.flipX ? -1 : 1) * o.w / 2, ly = v * (o.flipY ? -1 : 1) * o.h / 2; return [cx + lx * c - ly * s, cy + lx * s + ly * c]; });
}

/** No ready-made pictures: everything is built from the pieces (kept for the panel's API). */
export const EXAMPLES = [];

/**
 * Draw a building block. o: { kind, params, x, y, w, h, rot, flipX, flipY, stroke, width, opacity }, P maps cm → px,
 * k = px per cm, fam = font family. Missing settings fall back to the piece's defaults.
 */
export function drawScience(ctx, o, k, P, fam = 'Arial, sans-serif') {
  const def = shapeById(o.kind); if (!def) return;
  const [x0, y0] = P(o.x, o.y), W = o.w * k, H = o.h * k, p = { ...def.params, ...o.params };
  const S = {
    k, stroke: o.stroke && o.stroke !== 'none' ? o.stroke : '#111111', lw: Math.max(0.3, (Number(o.width) || 1) * CM_PER_PT * k),
    pt: v => v * CM_PER_PT * k,
    // text in a flipped piece is mirrored back so it reads normally (its anchor stays where the flip put it)
    text: (t, x, y, { size = 8, align = 'left', color = '#111', bold = false, italic = false } = {}) => {
      if (t == null || t === '' || t === false) return;
      const fx = o.flipX ? -1 : 1, fy = o.flipY ? -1 : 1, al = fx < 0 ? ({ left: 'right', right: 'left' }[align] || align) : align;
      ctx.save(); ctx.translate(x, y); ctx.scale(fx, fy);
      drawTex(ctx, String(t), 0, 0, { size: size * CM_PER_PT * k, family: fam, weight: bold ? 'bold' : 'normal', italic, color, align: al, mode: 'middle' });
      ctx.restore();
    },
  };
  ctx.save(); ctx.globalAlpha *= Math.max(0, Math.min(1, Number(o.opacity ?? 1)));
  ctx.translate(x0 + W / 2, y0 + H / 2); if (o.rot) ctx.rotate(o.rot * Math.PI / 180); ctx.scale(o.flipX ? -1 : 1, o.flipY ? -1 : 1);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  def.draw(ctx, p, W, H, S);
  ctx.restore();
}
