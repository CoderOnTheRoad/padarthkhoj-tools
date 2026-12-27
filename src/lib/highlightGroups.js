// ─────────────────────────────────────────────────────────────────────────────
// Structure Image Studio — highlight groups: sets of atoms, each with its own halo
// colour and/or atom colour, and the legend that names them. No DOM.
// state.groups = [{ id, name, halo, haloColour, paint, colour }]; an atom belongs to
// one group: state.atoms[key].highlight = id. Before groups existed it was `true`.
// ─────────────────────────────────────────────────────────────────────────────
import { drawBall } from './elementKey.js';

export const GROUP_COLOURS = ['#ffcc00', '#e53935', '#1e88e5', '#43a047', '#8e24aa', '#fb8c00', '#00acc1', '#ec407a'];
export const LEGEND_LAYOUTS = { column: 'Column', row: 'Row' };
export const defaultLegend = () => ({ show: false, layout: 'column', textSize: 16, bold: false, x: 0.76, y: 0.05 });   // x, y: top left corner, fractions of the picture

const groupsOf = state => (state.groups ||= []);
const drop = (state, key) => { const o = state.atoms[key]; if (!o) return; delete o.highlight; if (!Object.keys(o).length) delete state.atoms[key]; };
export const groupKeys = (state, id) => Object.keys(state.atoms).filter(key => state.atoms[key].highlight === id);

function newGroup(state, haloColour) {
  const groups = groupsOf(state), used = new Set(groups.map(g => g.haloColour)), names = new Set(groups.map(g => g.name));
  const colour = haloColour || GROUP_COLOURS.find(c => !used.has(c)) || GROUP_COLOURS[groups.length % GROUP_COLOURS.length];
  let n = 1; while (names.has(`Group ${n}`)) n++;
  const group = { id: Math.max(0, ...groups.map(g => g.id)) + 1, name: `Group ${n}`, halo: true, haloColour: colour, paint: false, colour };
  groups.push(group); return group;
}

/** Highlights of older projects become one group in the old halo colour; groups without atoms disappear. */
export function tidyGroups(state) {
  const known = new Set(groupsOf(state).map(g => g.id)), loose = Object.keys(state.atoms).filter(key => { const h = state.atoms[key].highlight; return h && !known.has(h); });
  if (loose.length) { const { id } = newGroup(state, state.global.highlight?.colour); loose.forEach(key => { state.atoms[key].highlight = id; }); }
  const filled = new Set(Object.values(state.atoms).map(o => o.highlight));
  state.groups = state.groups.filter(g => filled.has(g.id));
  return state;
}

/** Put atoms in a group (id), or in a new one. Atoms leave the group they were in. Returns the group; the same atoms again keep theirs. */
export function groupAtoms(state, keys, id = null) {
  if (!keys.length) return null;
  const first = state.atoms[keys[0]]?.highlight;
  if (id === null && first && keys.every(key => state.atoms[key]?.highlight === first) && groupKeys(state, first).length === keys.length) return groupsOf(state).find(g => g.id === first) || null;
  const group = id === null ? newGroup(state) : groupsOf(state).find(g => g.id === id); if (!group) return null;
  keys.forEach(key => { (state.atoms[key] ||= {}).highlight = group.id; });
  tidyGroups(state); return group;
}
export function ungroupAtoms(state, keys) { keys.forEach(key => drop(state, key)); tidyGroups(state); }
export const removeGroup = (state, id) => ungroupAtoms(state, groupKeys(state, id));

/** What the group of an atom changes in its look. */
export function groupLook(state, highlight) {
  if (!highlight) return { halo: null, colour: null };
  const group = (state.groups || []).find(g => g.id === highlight);
  if (!group) return { halo: state.global.highlight?.colour || GROUP_COLOURS[0], colour: null };
  return { halo: group.halo ? group.haloColour : null, colour: group.paint ? group.colour : null };
}

/** Legend entries: groups that change something and have a visible atom. A painted group with a halo shows both. */
export function legendEntries(state, visibleIds) {
  return (state.groups || []).filter(g => visibleIds.has(g.id) && (g.halo || g.paint) && String(g.name).trim())
    .map(g => ({ text: String(g.name).trim(), colour: g.paint ? g.colour : g.haloColour, ring: g.paint && g.halo ? g.haloColour : null }));
}

/** Places of the entries in px from the corner of the legend. widths: text widths in px. A row that is too long continues below. */
export function legendLayout(widths, layout, size, maxWidth) {
  const r = size * 0.52, pad = size * 0.35, gap = size * 1.1, line = size * 1.65, places = []; let x = 0, y = 0, w = 0;
  widths.forEach(tw => {
    const own = 2 * r + 2 * pad + tw;
    if (layout === 'row' && x > 0 && x + own > maxWidth) { x = 0; y += line; }
    places.push({ x: x + pad / 2 + r, y: y + line / 2, tx: x + 1.5 * pad + 2 * r }); w = Math.max(w, x + own);
    if (layout === 'row') x += own + gap; else y += line;
  });
  return { r, places, w, h: widths.length ? y + (layout === 'row' ? line : 0) : 0 };
}

/** Draws the legend and returns its box in px: { x0, y0, x1, y1 }. It always stays inside the picture. text(str, x, y) draws a name. */
export function drawGroupLegend(ctx, rect, legend, env) {
  const s = rect.w / 1000, size = (legend.textSize || 16) * s;
  ctx.save(); ctx.font = `${legend.bold ? 'bold ' : ''}${Math.max(1, size).toFixed(2)}px ${env.fontStack}`;
  const at = legendLayout(legend.entries.map(e => ctx.measureText(e.text).width), legend.layout, size, rect.w * 0.94); ctx.restore();
  const x0 = rect.x + Math.max(0, Math.min(rect.w - at.w, legend.x * rect.w)), y0 = rect.y + Math.max(0, Math.min(rect.h - at.h, legend.y * rect.h));
  legend.entries.forEach((e, i) => {
    const p = at.places[i], r = e.ring ? at.r * 0.74 : at.r;
    if (e.ring) { ctx.save(); ctx.globalAlpha = 0.6; ctx.fillStyle = e.ring; ctx.beginPath(); ctx.arc(x0 + p.x, y0 + p.y, at.r * 1.15, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
    drawBall(ctx, x0 + p.x, y0 + p.y, r, e.colour, env.finish, env.outline);
    env.text(e.text, x0 + p.tx, y0 + p.y);
  });
  return { x0, y0, x1: x0 + at.w, y1: y0 + at.h };
}
