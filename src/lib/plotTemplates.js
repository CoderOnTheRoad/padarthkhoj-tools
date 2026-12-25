// Figure templates for the Data Plotter: the look of a graph without its data, saved in parts so the user chooses
// what to keep when saving and what to use when applying (like Origin's graph templates, but selective).
// Pure functions on the figure model; storage and dialogs live in DataPlotter.js.

const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Axis settings that are style (everything but the title). */
const AXIS_TITLE_KEYS = ['label', 'labelStyle'];
/** Series fields that point at data (columns, groups) — never part of a template. */
const DATA_KEYS = ['sheet', 'x', 'y', 'yerr', 'xerr', 'yerrLo', 'z', 'group', 'colorBy', 'colorByCat', 'sizeBy', 'spansBy', 'meansBy', 'fillTo', 'labelCol', 'pointLabels', 'tipCol', 'shapeBy', 'label', 'gen'];
/** Figure keys that are worked out when drawing, or are data, and never saved. */
const NEVER = ['series', 'catPalette', 'fontStack', 'layout'];

/** The parts of a template, in the order shown. keys: top-level figure keys of the part. */
export const TEMPLATE_PARTS = Object.freeze([
  { key: 'page', label: 'Page: size, background, transparency, export format', keys: ['page', 'widthCm', 'heightCm', 'sizeUnit', 'background', 'transparent', 'dpi', 'exportFormat'] },
  { key: 'fonts', label: 'Fonts, line widths, frame and spines', keys: ['font', 'fontSize', 'lineWidth', 'frameWidth', 'spineColor', 'spines', 'style'] },
  { key: 'axes', label: 'Axes: ranges, log / linear, ticks, formats, rotation, breaks', keys: [] },
  { key: 'axisTitles', label: 'Axis titles and their styles (and the colour-bar title)', keys: ['zLabel', 'zLabelStyle'] },
  { key: 'plots', label: 'Plot styles: colours, symbols, sizes, lines, bars, edges, point styles', keys: [] },
  { key: 'maps', label: 'Colour maps, colour range, colour bar, bar mode, aspect', keys: ['colormap', 'zMin', 'zMax', 'zSym', 'colorbar', 'barMode', 'barWidth', 'barEdge', 'labelMinShare', 'zeroLine', 'waterfall', 'aspect', 'sameRange', 'polar', 'polarLabelAngle'] },
  { key: 'legend', label: 'Legend: place, columns, frame, extra entries, text styles', keys: ['legend'] },
  { key: 'titles', label: 'Figure title and panel titles (left / right)', keys: ['title', 'titleLeft', 'titleRight', 'titleLeftSize', 'titleRightSize', 'titleRightColor', 'titleStyle', 'titleLeftStyle', 'titleRightStyle', 'titlePad'] },
  { key: 'texts', label: 'Text boxes and metrics boxes', keys: ['texts'] },
  { key: 'shapes', label: 'Reference lines, bands, arrows and boxes', keys: ['shapes'] },
  { key: 'palette', label: 'Colour palette of new plots', keys: ['palette'] },
  { key: 'catColours', label: 'Category colours (models, metals, site types) of the project', keys: [] },
  { key: 'layout', label: 'Layout page: grid, ratios, gaps, shared axes, figure title, and its panels’ looks', keys: [] },
  { key: 'schematic', label: 'Schematic shapes', keys: ['canvas'] },
  { key: 'other', label: 'Everything else (other settings of the graph)', keys: [] },
]);
const CLAIMED = new Set([...TEMPLATE_PARTS.flatMap(p => p.keys), 'x', 'y', 'y2', ...NEVER]);

/** The parts that mean something for a figure (what the Save window offers). */
export function partsFor(fig) {
  const out = ['page', 'fonts'];
  if (fig.canvas) return [...out, 'schematic', 'catColours'];
  if (fig.layout) return [...out, 'layout', 'catColours'];
  out.push('axes', 'axisTitles', 'plots', 'maps', 'legend', 'titles');
  if (fig.texts?.length) out.push('texts');
  if (fig.shapes?.length) out.push('shapes');
  out.push('palette', 'catColours');
  if (Object.keys(fig).some(k => !CLAIMED.has(k) && fig[k] !== undefined)) out.push('other');
  return out;
}

/**
 * A template from a figure. parts: the part keys to keep (default: every part the figure has). ctx: { project }
 * for category colours, { getFigure(id) } for the panels of a layout page.
 */
export function makeTemplate(fig, { parts = partsFor(fig), name = '', note = '', project = null, getFigure = null } = {}) {
  const want = new Set(parts), P = {};
  TEMPLATE_PARTS.forEach(part => {
    if (!want.has(part.key)) return;
    const o = {};
    part.keys.forEach(k => { if (fig[k] !== undefined) o[k] = clone(fig[k]); });
    if (part.key === 'axes') ['x', 'y', 'y2'].forEach(a => { if (fig[a]) { o[a] = clone(fig[a]); AXIS_TITLE_KEYS.forEach(k => delete o[a][k]); } });
    if (part.key === 'axisTitles') ['x', 'y', 'y2'].forEach(a => { if (fig[a]) o[a] = Object.fromEntries(AXIS_TITLE_KEYS.filter(k => fig[a][k] !== undefined).map(k => [k, clone(fig[a][k])])); });
    if (part.key === 'plots') o.series = (fig.series || []).map(s => { const st = clone(s); DATA_KEYS.forEach(k => delete st[k]); return { name: s.label || '', style: st }; });
    if (part.key === 'catColours' && project) { o.palettes = clone(project.palettes || {}); o.palUse = clone(project.palUse || {}); }
    if (part.key === 'layout' && fig.layout) {
      const { cells, ...settings } = fig.layout;
      o.settings = clone(settings);
      o.panels = getFigure ? (cells || []).map(id => { const f = getFigure(id); return f ? makeTemplate(f, { parts: parts.filter(q => q !== 'layout' && q !== 'catColours'), getFigure }) : null; }) : [];
    }
    if (part.key === 'other') Object.keys(fig).forEach(k => { if (!CLAIMED.has(k) && fig[k] !== undefined) o[k] = clone(fig[k]); });
    if (Object.keys(o).length) P[part.key] = o;
  });
  return { v: 2, name, note, parts: P, savedAt: new Date().toISOString() };
}

/** Templates saved before parts existed ({ look, series, texts }) as parts. */
export function upgradeTemplate(t) {
  if (!t || t.v === 2) return t;
  const fig = { ...(t.look || {}), series: (t.series || []).map(s => ({ ...s })), texts: t.texts || [] };
  const parts = partsFor(fig).filter(p => p !== 'catColours' && p !== 'axisTitles');
  const out = makeTemplate(fig, { parts });
  return { ...out, savedAt: t.savedAt || null };
}
/** Part keys a template holds. */
export const templateParts = t => Object.keys(upgradeTemplate(t)?.parts || {});

/**
 * Apply chosen parts of a template to a figure (in place). opts: parts (default all held), match: 'order' (plot k
 * gets style k, cycling) or 'name' (a plot gets the style saved under its own name; others keep theirs),
 * project (for category colours), getFigure (for the panels of a layout page). Returns the figure.
 */
export function applyTemplate(fig, tpl, { parts = null, match = 'order', project = null, getFigure = null } = {}) {
  const t = upgradeTemplate(tpl), P = t?.parts || {}, want = new Set(parts || Object.keys(P));
  const held = k => want.has(k) && P[k];
  for (const part of TEMPLATE_PARTS) {
    const o = held(part.key); if (!o) continue;
    if (part.key === 'axes') { ['x', 'y', 'y2'].forEach(a => { if (o[a] && fig[a]) { const keep = Object.fromEntries(AXIS_TITLE_KEYS.filter(k => fig[a][k] !== undefined).map(k => [k, fig[a][k]])); fig[a] = { ...clone(o[a]), ...keep }; } }); continue; }
    if (part.key === 'axisTitles') { ['x', 'y', 'y2'].forEach(a => { if (o[a] && fig[a]) Object.assign(fig[a], clone(o[a])); }); ['zLabel', 'zLabelStyle'].forEach(k => { if (k in o) fig[k] = clone(o[k]); }); continue; }
    if (part.key === 'plots') {
      const S = o.series || [];
      if (!S.length) continue;
      (fig.series || []).forEach((s, k) => {
        const st = match === 'name' ? S.find(q => q.name && q.name === s.label)?.style : S[k % S.length].style;
        if (st) Object.assign(s, clone(st));
      });
      continue;
    }
    if (part.key === 'catColours') { if (project) { project.palettes = clone(o.palettes || {}); project.palUse = clone(o.palUse || {}); } continue; }
    if (part.key === 'layout') {
      if (!fig.layout) continue;
      fig.layout = { ...fig.layout, ...clone(o.settings || {}), cells: fig.layout.cells };
      if (getFigure) fig.layout.cells.forEach((id, k) => { const f = getFigure(id), pt = (o.panels || [])[k]; if (f && pt) applyTemplate(f, pt, { parts: [...want].filter(q => q !== 'layout' && q !== 'catColours'), match, getFigure }); });
      continue;
    }
    if (part.key === 'texts') {
      // a metrics box measures the data of the graph it is applied to: actual = x and prediction = y of its first
      // plot, subsets from that plot's group column (if any) — never the data of the graph the template came from
      const s0 = (fig.series || [])[0];
      fig.texts = clone(o.texts || []).filter(t => !t.metrics || s0).map(t => (t.metrics ? { ...t, metrics: { ...t.metrics, sheet: s0.sheet, act: s0.x, pred: s0.y, by: t.metrics.by ? s0.group?.col || '' : '' } } : t));
      continue;
    }
    Object.keys(o).forEach(k => { fig[k] = clone(o[k]); });
  }
  return fig;
}

/** A template file (.json) and back; readable errors for anything else. */
export const TEMPLATE_FILE_KIND = 'padarthkhoj-figure-template';
export const templateFile = (name, t) => ({ kind: TEMPLATE_FILE_KIND, version: 2, name, template: upgradeTemplate(t) });
export function readTemplateFile(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('This file is not a figure template.');
  if (obj.kind === TEMPLATE_FILE_KIND) { if (!obj.template?.parts) throw new Error('The template file has no settings in it.'); return { name: String(obj.name || obj.template.name || 'Template'), template: upgradeTemplate(obj.template) }; }
  if (obj.v === 2 && obj.parts) return { name: String(obj.name || 'Template'), template: obj };
  if (obj.look) return { name: String(obj.name || 'Template'), template: upgradeTemplate(obj) };
  throw new Error('This file is not a figure template (a Data Plotter template is a .json file saved with “Download .json”).');
}
