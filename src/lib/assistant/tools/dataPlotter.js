// ✦ Assistant — what the Data Plotter tool lets the assistant change (spec) and how it is applied (apply).
import { JOURNAL_STYLES, PAGE_PRESETS as PLOT_PAGES, SERIES_TYPES, SYMBOLS, applyJournalStyle } from '../../plotCore.js';
import { PALETTE_NAMES, paletteColours } from '../../figurePalettes.js';
import { opt, num, yes, enumOf, DASH4, range, finish } from './common.js';

// ═══ Data Plotter ════════════════════════════════════════════════════════════
const DP_META = {
  graph: ['Graph', ['graph', 'switch', 'figure', 'next'], 'show graph 2'],
  title: ['Graph', ['title', 'heading', 'name'], 'title “Band gaps”'],
  axisRange: ['Axes', ['axes', 'axis', 'range', 'limits', 'zoom', 'xlim', 'ylim', 'min', 'max'], 'x axis from 0 to 10'],
  autoRange: ['Axes', ['auto', 'automatic', 'reset', 'fit', 'axes'], 'automatic axis ranges'],
  axisTitle: ['Axes', ['axes', 'axis', 'title', 'label', 'xlabel', 'ylabel'], 'y axis title “Energy (eV)”'],
  axisScale: ['Axes', ['log', 'logarithmic', 'linear', 'scale', 'axes'], 'log scale on y'],
  grid: ['Axes', ['grid', 'gridlines'], 'grid on'],
  seriesType: ['Data', ['type', 'scatter', 'line', 'bar', 'column', 'symbols', 'plot'], 'make all series scatter'],
  seriesColour: ['Data', ['colour', 'color', 'red', 'blue', 'green', 'black'], 'series 1 red'],
  seriesLine: ['Data', ['line', 'dashed', 'dotted', 'width', 'thick'], 'series 2 dashed'],
  seriesSymbol: ['Data', ['symbol', 'marker', 'points', 'size'], 'squares, size 5'],
  showSeries: ['Data', ['show', 'hide', 'visible', 'series'], 'hide series 3'],
  palette: ['Look', ['palette', 'colours', 'colors', 'scheme'], 'colour-blind palette'],
  journal: ['Look', ['journal', 'style', 'acs', 'rsc', 'nature', 'aps', 'elsevier', 'publication'], 'ACS style'],
  font: ['Look', ['font', 'text', 'size', 'bigger', 'smaller'], 'font size 9'],
  lineWidth: ['Look', ['width', 'thick', 'thicker', 'lines'], 'lines 1 pt'],
  legend: ['Look', ['legend', 'key', 'position'], 'legend outside'],
  size: ['Page', ['size', 'width', 'height', 'cm', 'column', 'page', 'journal'], 'double column'],
};
const seriesOptions = fig => (fig.series || []).map((s, i) => ({ value: String(i), aliases: [s.label || '', `series ${i + 1}`, s.y && s.y.length > 1 ? s.y : ''].filter(Boolean) }));
export const dataPlotterTool = {
  spec(page) {
    const g = page.graph, fig = g?.figure;
    if (!fig) return { actions: [], state: { note: 'Make a graph first.' } };
    const S = seriesOptions(fig), sList = { name: 'series', type: 'list', options: S, allowAll: true, optional: true, label: 'series (empty = all)', describe: `series values ${S.map(o => JSON.stringify(o.value)).join('|')} (named ${S.map(o => o.aliases[0]).join(', ')}), or ["all"]` }, sOne = { name: 'series', type: 'enum', options: S };
    const axis = { name: 'axis', type: 'enum', options: [{ value: 'x', aliases: ['horizontal', 'bottom'] }, { value: 'y', aliases: ['vertical', 'left'] }, ...(fig.y2?.enabled ? [{ value: 'y2', aliases: ['right'] }] : [])] };
    const actions = [
      { id: 'graph', label: 'Show graph', params: [{ name: 'graph', type: 'enum', options: page.project.graphs.map((x, i) => ({ value: x.id, aliases: [x.name, `graph ${i + 1}`] })) }] },
      { id: 'title', label: 'Graph title', params: [{ name: 'text', type: 'string' }] },
      { id: 'axisRange', label: 'Axis range', params: [axis, num('min', 'from'), num('max', 'to')], check: range },
      { id: 'autoRange', label: 'Automatic axis ranges', params: [opt({ ...axis, label: 'axis (empty = both)' })] },
      { id: 'axisTitle', label: 'Axis title', params: [axis, { name: 'text', type: 'string' }] },
      { id: 'axisScale', label: 'Axis scale', params: [axis, { name: 'scale', type: 'enum', options: [{ value: 'linear' }, { value: 'log', aliases: ['logarithmic'] }] }] },
      { id: 'grid', label: 'Grid lines', params: [yes(), opt(axis)] },
      { id: 'seriesType', label: 'Plot type', params: [sList, { ...enumOf('type', SERIES_TYPES, 'type'), options: enumOf('type', SERIES_TYPES).options.map(o => ({ ...o, aliases: [...o.aliases, ...({ linesym: ['lines with symbols', 'line and symbols', 'line with markers', 'lines and points'], column: ['bar', 'bars', 'bar chart', 'columns'], scatter: ['symbols only', 'points only', 'dots'], line: ['lines', 'line plot'], barh: ['horizontal bars'], hist: ['histogram'] }[o.value] || [])] })) }] },
      { id: 'seriesColour', label: 'Series colour', params: [sOne, { name: 'colour', type: 'colour' }] },
      { id: 'seriesLine', label: 'Series line', params: [sList, opt({ name: 'dash', type: 'enum', options: DASH4 }), opt(num('width', 'width (pt)', { min: 0.1, max: 10 }))] },
      { id: 'seriesSymbol', label: 'Series symbols', params: [sList, opt(enumOf('symbol', SYMBOLS, 'symbol')), opt(num('size', 'size', { min: 1, max: 30 }))] },
      { id: 'showSeries', label: 'Show / hide series', params: [sList, yes('show', 'show')] },
      { id: 'palette', label: 'Colour palette', params: [{ name: 'palette', type: 'enum', options: PALETTE_NAMES.map(v => ({ value: v, aliases: [v.replace(/-/g, ' ')] })) }] },
      { id: 'journal', label: 'Journal style', help: 'fonts, line widths, ticks and frame for a journal', params: [enumOf('style', JOURNAL_STYLES, 'journal')] },
      { id: 'font', label: 'Font', params: [opt(num('size', 'size (pt)', { min: 4, max: 40 })), opt({ name: 'family', type: 'enum', options: ['Arial', 'Helvetica', 'Times New Roman', 'Calibri', 'Cambria'] })] },
      { id: 'lineWidth', label: 'Line width (all)', params: [num('value', 'width (pt)', { min: 0.1, max: 10 })] },
      { id: 'legend', label: 'Legend', params: [yes('show', 'show'), opt({ name: 'pos', type: 'enum', options: [{ value: 'tr', aliases: ['top right'] }, { value: 'tl', aliases: ['top left'] }, { value: 'br', aliases: ['bottom right'] }, { value: 'bl', aliases: ['bottom left'] }, { value: 'outside', aliases: ['outside right', 'right'] }, { value: 'below', aliases: ['bottom', 'under'] }] })] },
      { id: 'size', label: 'Figure size', params: [opt({ ...enumOf('page', PLOT_PAGES, 'journal page'), options: Object.entries(PLOT_PAGES).map(([value, p]) => ({ value, aliases: [p.label, p.label.replace(/\s*·\s*/, ' ').replace(/\s*\(.*\)$/, '')] })) }), opt(num('width', 'width (cm)', { min: 2, max: 60 })), opt(num('height', 'height (cm)', { min: 2, max: 60 }))] },
    ];
    const cur = { title: { text: fig.title }, legend: { show: fig.legend?.show, pos: fig.legend?.pos }, font: { size: fig.fontSize, family: fig.font }, lineWidth: { value: fig.lineWidth }, size: { page: fig.page, width: fig.widthCm, height: fig.heightCm }, palette: { palette: fig.palette }, graph: { graph: g.id } };
    return { actions: finish(actions, DP_META, cur), state: { graph: g.name, graphs: page.project.graphs.map(x => x.name), series: (fig.series || []).map((s, i) => `${i + 1}: ${s.label || s.y} (${s.type})`), x: fig.x.label, y: fig.y.label } };
  },
  apply(page, changes) {
    page._snap();
    let fig = page.fig;
    const each = (list, fn) => (!list || list[0] === '*' ? fig.series : list.map(i => fig.series[Number(i)])).filter(Boolean).forEach(fn);
    for (const { id, args: a } of changes) {
      switch (id) {
        case 'graph': page.project.graph = a.graph; fig = page.fig; break;
        case 'title': fig.title = a.text; break;
        case 'axisRange': Object.assign(fig[a.axis], { min: a.min, max: a.max }); break;
        case 'autoRange': (a.axis ? [a.axis] : ['x', 'y']).forEach(k => { if (fig[k]) Object.assign(fig[k], { min: null, max: null }); }); break;
        case 'axisTitle': fig[a.axis].label = a.text; break;
        case 'axisScale': fig[a.axis].scale = a.scale; break;
        case 'grid': (a.axis ? [a.axis] : ['x', 'y']).forEach(k => { fig[k].grid = a.on; }); break;
        case 'seriesType': each(a.series, s => { s.type = a.type; }); break;
        case 'seriesColour': each([a.series], s => { s.color = a.colour; }); break;
        case 'seriesLine': each(a.series, s => { if (a.dash) s.dash = a.dash; if (a.width !== undefined) s.width = a.width; }); break;
        case 'seriesSymbol': each(a.series, s => { if (a.symbol) s.symbol = a.symbol; if (a.size !== undefined) s.size = a.size; if (s.type === 'line' && a.symbol && a.symbol !== 'none') s.type = 'linesym'; }); break;
        case 'showSeries': each(a.series, s => { s.visible = a.show; }); break;
        case 'palette': { fig.palette = a.palette; const c = paletteColours(a.palette); fig.series.forEach((s, i) => { s.color = c[i % c.length]; }); break; }
        case 'journal': applyJournalStyle(fig, a.style); break;
        case 'font': if (a.size !== undefined) fig.fontSize = a.size; if (a.family) fig.font = a.family; break;
        case 'lineWidth': fig.lineWidth = a.value; fig.series.forEach(s => { s.width = null; }); break;
        case 'legend': fig.legend = { ...fig.legend, show: a.show, ...(a.pos ? { pos: a.pos } : {}) }; break;
        case 'size': if (a.page) { const p = PLOT_PAGES[a.page]; Object.assign(fig, { page: a.page, widthCm: p.w, heightCm: p.h }); } if (a.width !== undefined) Object.assign(fig, { widthCm: a.width, page: 'custom' }); if (a.height !== undefined) fig.heightCm = a.height; break;
        default: break;
      }
    }
    page._changed();
    return '';
  },
};
