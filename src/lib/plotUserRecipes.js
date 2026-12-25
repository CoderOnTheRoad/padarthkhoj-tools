// "Save as recipe" (G5): any graph, layout page or recipe result becomes a reusable recipe whose columns are roles.
// Two kinds:
//  - figures: graphs made by hand. Their column references become roles (one per column used); the figures are kept
//    with tokens in place of sheets and columns (@s0, @r3, @label:r3). A series split by a category (one series per
//    value) is kept as one prototype and repeated for the categories of the new data.
//  - recipe: graphs made by a built-in recipe (and maybe restyled afterwards). The recipe, its options and style are
//    kept, with a full template of each graph, applied by order after the recipe is built again.
// Saved recipes are plain JSON ({ kind: USER_RECIPE_KIND }); toRecipe() turns one into a recipe object for the
// Recipes window (id "U:<name>", group "mine").

import { findColumn, plainLabel } from './plotCore.js';
import { colLetter } from './dataImport.js';
import { levels } from './dataTransform.js';
import { applyTemplate, makeTemplate } from './plotTemplates.js';
import { paramDefault, recipeById, sacColour, withRecipeStyle } from './plotRecipes.js';

export const USER_RECIPE_KIND = 'padarthkhoj-user-recipe';
const COL_KEYS = ['x', 'y', 'yerr', 'xerr', 'yerrLo', 'z', 'colorBy', 'colorByCat', 'sizeBy', 'spansBy', 'meansBy', 'fillTo', 'labelCol', 'pointLabels', 'tipCol', 'shapeBy'];
const clone = v => JSON.parse(JSON.stringify(v));
const without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const uid = () => Math.random().toString(36).slice(2, 9);
const isText = c => Boolean(c && (c.text || c.values.some(v => typeof v === 'string' && v !== '')));
const reEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The graphs a recipe would be saved from: a layout page with its cells, or one graph. */
function graphsOf(graphs, mainId) {
  const main = graphs.find(g => g.id === mainId); if (!main) return [];
  const cells = main.figure.layout ? main.figure.layout.cells.map(id => graphs.find(g => g.id === id)).filter(Boolean) : [];
  return [...cells, main];
}

/**
 * What saving would make, for the Save window: { mode, roles: [{ key, from, label, kind, sheet }], sheets, problems }.
 * getSheet(id) → sheet. A graph made by a recipe is saved as that recipe (all graphs of its result).
 */
export function analyseForRecipe(graphs, mainId, getSheet) {
  const main = graphs.find(g => g.id === mainId);
  if (!main) return { mode: 'none', roles: [], sheets: 0, problems: ['No graph.'] };
  if (main.figure.canvas) return { mode: 'none', roles: [], sheets: 0, problems: ['A schematic page has no data: save it as a template instead.'] };
  const sp = main.recipeSpec, base = sp && recipeById(sp.id);
  if (base && !base.user) {
    const roles = base.roles.map(r => ({ key: r.key, from: Array.isArray(sp.map[r.key]) ? sp.map[r.key].join(', ') : sp.map[r.key] || '', label: r.label, kind: r.kind, sheet: r.sheet || 0, optional: r.optional }));
    return { mode: 'recipe', roles, sheets: base.sheets === 2 ? 2 : 1, problems: [] };
  }
  const gs = graphsOf(graphs, mainId), sheetIds = [], roles = [], problems = [];
  const role = (sheetId, ref) => {
    const sh = getSheet(sheetId), c = findColumn(sh, ref); if (!c) return null;
    let k = sheetIds.indexOf(sheetId); if (k < 0) { sheetIds.push(sheetId); k = sheetIds.length - 1; }
    let r = roles.find(q => q.sheet === k && q.from === c.name);
    if (!r) { r = { key: `r${roles.length}`, from: c.name, label: c.name, kind: isText(c) ? 'text' : 'num', sheet: k }; roles.push(r); }
    return r;
  };
  gs.forEach(g => {
    const f = g.figure;
    (f.series || []).forEach(s => { COL_KEYS.forEach(k => { if (s[k]) role(s.sheet, s[k]); }); if (s.group?.col) role(s.sheet, s.group.col); });
    [...(f.texts || []).map(t => t.metrics), f.titleRightMetrics?.metrics].filter(Boolean).forEach(m => ['act', 'pred', 'by'].forEach(k => { if (m[k]) role(m.sheet, m[k]); }));
  });
  if (!roles.length) problems.push('This graph uses no columns yet.');
  if (sheetIds.length > 2) problems.push('It uses columns of more than two sheets: a recipe takes one or two.');
  return { mode: 'figures', roles, sheets: Math.min(2, sheetIds.length), sheetIds, problems };
}

/**
 * Make the saved form. labels: { roleKey: label }, optional: { roleKey: true }. Returns the JSON object.
 */
export function makeUserRecipe(graphs, mainId, getSheet, { name, note = '', labels = {}, optional = {} } = {}) {
  const a = analyseForRecipe(graphs, mainId, getSheet);
  if (a.problems.length) throw new Error(a.problems.join(' '));
  const roles = a.roles.map(r => ({ ...r, label: String(labels[r.key] ?? r.label).trim() || r.from, optional: Boolean(optional[r.key] ?? r.optional) }));
  const out = { kind: USER_RECIPE_KIND, version: 1, name: String(name || 'My recipe').trim(), note, created: new Date().toISOString().slice(0, 10), mode: a.mode, roles, sheets: a.sheets };
  const main = graphs.find(g => g.id === mainId);
  if (a.mode === 'recipe') {
    const sp = main.recipeSpec, gs = graphs.filter(g => g.recipeSpec?.group === sp.group);
    out.base = { id: sp.id, params: clone(sp.params || {}), style: sp.style || 'sac' };
    out.templates = gs.map(g => makeTemplate(g.figure, { name: g.name }));
    out.names = gs.map(g => g.name);
    return out;
  }
  // figures: tokens in place of sheets and columns
  const gs = graphsOf(graphs, mainId), tok = (sheetId, ref) => {
    const c = findColumn(getSheet(sheetId), ref), k = a.sheetIds.indexOf(sheetId);
    const r = c && roles.find(q => q.sheet === k && q.from === c.name); return r ? `@${r.key}` : '';
  };
  const sTok = id => `@s${Math.max(0, a.sheetIds.indexOf(id))}`;
  out.figures = gs.map((g, gi) => {
    const f = clone(g.figure), first = (f.series || [])[0];
    // axis titles that are just the column's name follow the new column
    const axisCol = { x: first?.x, y: first?.y };
    ['x', 'y'].forEach(ax => { const c = first && findColumn(getSheet(first.sheet), axisCol[ax]); if (c && f[ax] && f[ax].label === plainLabel(c.name)) f[ax].label = `@label:${tok(first.sheet, axisCol[ax]).slice(1)}`; });
    // series split by a category: one prototype, repeated for the new data's categories
    const series = [], seen = new Map();
    (f.series || []).forEach(s => {
      const t = { ...s }; COL_KEYS.forEach(k => { if (t[k]) t[k] = tok(s.sheet, s[k]); });
      if (s.group?.col) t.group = { ...s.group, col: tok(s.sheet, s.group.col) };
      t.sheet = sTok(s.sheet);
      if (t.group?.col) {
        const key = JSON.stringify([t.sheet, t.x, t.y, t.type, t.group.col]), proto = seen.get(key);
        const look = { color: s.color, fillColor: s.fillColor, symbol: s.symbol, label: s.label };
        if (proto) { proto.byValue[String(s.group.value)] = look; return; }
        t.split = true; t.byValue = { [String(s.group.value)]: look }; seen.set(key, t);
      }
      series.push(t);
    });
    f.series = series;
    [...(f.texts || []).map(t => t.metrics), f.titleRightMetrics?.metrics].filter(Boolean).forEach(m => { const sid = m.sheet; ['act', 'pred', 'by'].forEach(k => { if (m[k]) m[k] = tok(sid, m[k]); }); m.sheet = sTok(sid); });
    if (f.layout) f.layout.cells = f.layout.cells.map(id => { const k = gs.findIndex(x => x.id === id); return k >= 0 ? `@g${k}` : '__empty__u'; });
    return { ref: `g${gi}`, name: g.name, figure: f };
  });
  return out;
}

/** Problems with a saved recipe, in words; [] when it can be used. */
export function checkUserRecipe(o) {
  if (!o || typeof o !== 'object' || o.kind !== USER_RECIPE_KIND) return ['This file is not a saved recipe.'];
  const out = [];
  if (!o.name) out.push('It has no name.');
  if (!Array.isArray(o.roles)) out.push('It has no column roles.');
  if (o.mode === 'recipe' && !recipeById(o.base?.id)) out.push(`It is based on recipe “${o.base?.id}”, which this version does not have.`);
  if (o.mode === 'figures' && !Array.isArray(o.figures)) out.push('It has no figures.');
  if (!['recipe', 'figures'].includes(o.mode)) out.push('Unknown kind of recipe.');
  return out;
}

/** Build the graphs of a saved recipe from sheets and a mapping { roleKey: column name (or names) }. */
export function buildUserRecipe(o, sheets, map) {
  if (o.mode === 'recipe') {
    const base = recipeById(o.base.id), p = { ...Object.fromEntries((base.params || []).map(q => [q.key, paramDefault(q, o.base.style === 'sac' ? 'sac' : 'neutral')])), ...(o.base.params || {}) };
    const res = withRecipeStyle(o.base.style === 'sac' ? 'sac' : 'neutral', () => base.build(sheets, map, p));
    (res.graphs || []).forEach((g, k) => { const t = o.templates?.[k]; if (t && !g.figure.canvas) applyTemplate(g.figure, t); if (o.names?.[k]) g.name = o.names[k]; });
    return res;
  }
  const letter = r => { const sh = sheets[r.sheet || 0], n = map[r.key], k = sh ? sh.columns.findIndex(c => c.name === n) : -1; return k < 0 ? '' : colLetter(k); };
  const R = Object.fromEntries(o.roles.map(r => [r.key, r]));
  const sub = v => {
    if (typeof v === 'string') {
      if (/^@s\d$/.test(v)) return sheets[+v.slice(2)]?.id || sheets[0].id;
      if (/^@r\d+$/.test(v)) return R[v.slice(1)] ? letter(R[v.slice(1)]) : '';
      if (/^@label:r\d+$/.test(v)) { const n = map[v.slice(7)]; return n ? plainLabel(n) : ''; }
      return v;
    }
    if (Array.isArray(v)) return v.map(sub);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sub(x)]));
    return v;
  };
  const ids = o.figures.map(() => uid());
  const graphs = o.figures.map((g, gi) => {
    const raw = clone(g.figure), unmapped = v => typeof v === 'string' && /^@r\d+$/.test(v) && !(Array.isArray(map[v.slice(1)]) ? map[v.slice(1)].length : map[v.slice(1)]);
    raw.series = (raw.series || []).filter(s => !['x', 'y', 'z'].some(k => unmapped(s[k])));   // a plot whose x, y or z was left out (optional role) goes
    const f = sub(raw), out = [];
    (f.series || []).forEach(s => {
      if (!s.split) { out.push(s); return; }
      const sh = sheets.find(q => q.id === s.sheet), ki = sh ? sh.columns.findIndex((c, k) => colLetter(k) === s.group.col) : -1;
      if (ki < 0) { out.push(without(s, ['split', 'byValue', 'group'])); return; }
      const C = sh.columns[ki], vals = levels(C.values, C.order || null), hadOwn = Object.keys(s.byValue || {});
      vals.forEach(v => {
        const own = s.byValue?.[v], base = without(s, ['split', 'byValue']);
        const colour = own?.color || withRecipeStyle('neutral', () => sacColour(v, vals));
        out.push({ ...base, group: { ...s.group, value: v }, color: colour, fillColor: own?.fillColor || (base.fillColor ? colour : base.fillColor), symbol: own?.symbol || base.symbol, label: own?.label && hadOwn.includes(v) ? own.label : plainLabel(v) });
      });
    });
    f.series = out;
    if (f.layout) f.layout.cells = f.layout.cells.map(c => (/^@g\d+$/.test(c) ? ids[+c.slice(2)] : c));
    return { id: ids[gi], name: g.name, figure: f };
  });
  return { graphs, sheets: [] };
}

/** A saved recipe as a recipe object for the Recipes window. */
export function toRecipe(o) {
  const roles = o.roles.map(r => ({ key: r.key, label: r.label, kind: r.kind === 'nums' ? 'nums' : r.kind, guess: o.mode === 'figures' ? [new RegExp(`^${reEsc(r.from)}$`, 'i')] : (recipeById(o.base?.id)?.roles.find(q => q.key === r.key)?.guess || []), optional: Boolean(r.optional), sheet: r.sheet || 0 }));
  return {
    id: `U:${o.name}`, group: 'mine', type: o.name, variant: '', name: o.name, user: true, saved: o, sheets: o.sheets === 2 ? 2 : 1, figures: '',
    text: o.note || (o.mode === 'recipe' ? `Your version of “${recipeById(o.base?.id)?.type || o.base?.id}” (its options, style and your changes to the graphs).` : `Your graph${o.figures.length > 1 ? 's' : ''}, made again from the columns you choose.`),
    roles, params: [],
    build: (sheets, map) => buildUserRecipe(o, sheets, map),
  };
}
