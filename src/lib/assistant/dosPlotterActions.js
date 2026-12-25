// ✦ Assistant — what the DOS Plotter lets the assistant change, and how the checked changes are applied.
// The page calls dosAssistantSpec(this) / dosAssistantApply(this, changes); everything is applied in one go
// and recorded as one undo step.
import { channelSpin } from '../dosAnalysis.js';
import { SMOOTHING_METHODS } from '../dosAnalysis.js';

const ARROW = { up: '↑', down: '↓' };
const SPINWORD = { up: ['up', 'spin up', 'α', 'alpha', 'majority'], down: ['down', 'spin down', 'β', 'beta', 'minority'] };
const LAYOUTS = [
  { value: 'individual', aliases: ['single', 'one', 'separate'] },
  { value: 'overlay', aliases: ['compare', 'together', 'same plot', 'overlay selected'] },
  { value: 'multipanel', aliases: ['panels', 'grid', 'side by side', 'multi panel'] },
  { value: 'stacked', aliases: ['stack', 'stacked panels', 'shared energy axis', 'vertical'] },
];
const DASHES = ['solid', 'dashed', 'dotted', 'dashdot'];
const LEGEND_POS = [{ value: 'top-right', aliases: ['top right', 'upper right'] }, { value: 'top-left', aliases: ['top left', 'upper left'] }, { value: 'bottom-right', aliases: ['bottom right', 'lower right'] }, { value: 'bottom-left', aliases: ['bottom left', 'lower left'] }, { value: 'outside-right', aliases: ['outside', 'outside right', 'right side'] }, { value: 'outside-bottom', aliases: ['below', 'outside bottom', 'under the plot'] }];

/** Group, extra search words and an example sentence for each action (shown in "What can I do here?"). */
const META = {
  layout: ['Layout', ['overlay', 'stacked', 'multipanel', 'individual', 'panels', 'compare', 'plot'], 'overlay the datasets'],
  activeDataset: ['Layout', ['dataset', 'switch', 'shown', 'next'], 'show the second dataset'],
  includeDatasets: ['Layout', ['datasets', 'include', 'tick', 'select'], 'include all datasets'],
  energyRange: ['Axes', ['axes', 'axis', 'x', 'xlim', 'limits', 'zoom', 'energy', 'range'], 'energy range −6 to 2 eV'],
  dosRange: ['Axes', ['axes', 'axis', 'y', 'ylim', 'limits', 'dos', 'range'], 'DOS axis from −3 to 3'],
  autoRange: ['Axes', ['auto', 'automatic', 'reset', 'fit'], 'automatic axis ranges'],
  axisLabels: ['Axes', ['axes', 'axis', 'title', 'label', 'xlabel', 'ylabel'], 'energy axis title E − E_F (eV)'],
  rotate: ['Axes', ['rotate', 'vertical', 'swap', 'axes', 'axis'], 'energy axis vertical'],
  mirrorSpinDown: ['Axes', ['spin', 'down', 'mirror', 'negative', 'below'], 'draw spin down below zero'],
  grid: ['Axes', ['grid', 'gridlines', 'axes'], 'grid off'],
  showCurves: ['Curves', ['curves', 'show', 'visible', 'only', 'orbital', 'plot'], 'show only p up and p down'],
  hideCurves: ['Curves', ['curves', 'hide', 'remove', 'invisible'], 'hide the total'],
  curveColour: ['Curves', ['colour', 'color', 'curve', 'red', 'blue', 'green', 'orange', 'black', 'purple', 'grey', 'gray'], 'make p up red'],
  curveLine: ['Curves', ['line', 'dashed', 'dotted', 'style', 'width', 'thick'], 'p down dashed, width 2'],
  fillCurves: ['Curves', ['fill', 'shade', 'area'], 'fill under the d curves'],
  lineWidth: ['Curves', ['width', 'thick', 'thicker', 'thin', 'lines'], 'all lines 1.5 wide'],
  fontSize: ['Text & legend', ['font', 'text', 'size', 'bigger', 'smaller'], 'font size 14'],
  legend: ['Text & legend', ['legend', 'key', 'position', 'columns'], 'legend outside on the right'],
  addText: ['Text & legend', ['text', 'label', 'annotation', 'write'], 'write “Fe d” at −2 eV'],
  fermiLine: ['Marks', ['fermi', 'ef', 'line', 'zero'], 'Fermi line black, solid'],
  energyLine: ['Marks', ['line', 'vertical', 'reference', 'mark', 'energy'], 'line at −1.5 eV'],
  peakLabels: ['Marks', ['peaks', 'peak', 'maxima', 'labels'], 'label the 3 highest peaks'],
  markValues: ['Marks', ['occupation', 'occupancy', 'occ', 'isw', 'weight', 'centre', 'center', 'band', 'value', 'integral'], 'add the p occupation and centre line'],
  smoothing: ['Analysis', ['smooth', 'smoothing', 'sigma', 'σ', 'broadening', 'gaussian', 'lorentzian'], 'Gaussian smoothing σ 0.15'],
  integrationWindow: ['Analysis', ['integrate', 'integration', 'window', 'occupation', 'integral'], 'integrate from −3 to 0'],
  integrationOff: ['Analysis', ['integration', 'off', 'window'], 'integration window off'],
  figureSize: ['Figure', ['size', 'width', 'height', 'dpi', 'export', 'cm', 'inch'], 'figure 8.3 × 6 cm, 600 dpi'],
};

/** Curve choices: channel names with friendly aliases (p_up → "p up", "p↑", "p spin up"). */
export function curveOptions(datasets) {
  const seen = new Map();
  for (const d of datasets) for (const name of Object.keys(d.channels || {})) {
    if (seen.has(name)) continue;
    const { base, spin } = channelSpin(name);
    const aliases = [name.replace(/_/g, ' '), d.channelStyles?.[name]?.label].filter(Boolean);
    if (ARROW[spin]) { aliases.push(`${base}${ARROW[spin]}`, `${base} ${ARROW[spin]}`, base); SPINWORD[spin].forEach(w => aliases.push(`${base} ${w}`, `${base}-${w}`)); }
    if (/^total|^tdos|^dos$/i.test(base)) aliases.push(spin && ARROW[spin] ? `tot ${spin}` : 'tot', spin && ARROW[spin] ? `total ${spin}` : 'total dos');
    seen.set(name, { value: name, aliases });
  }
  return [...seen.values()];
}
/** Mark rows (occupation / centre): key with aliases "p↑", "p up", "p up+down", "p sum". */
function markOptions(rows) {
  return rows.map(r => {
    const base = r.base, w = { up: ['↑', ' up'], down: ['↓', ' down'], sum: ['↑+↓', ' up+down', ' sum', ' both spins', ' total'], none: ['', ''] }[r.spin] || ['', ''];
    return { value: r.key, aliases: [r.label, `${base}${w[0]}`, ...w.slice(1).map(x => `${base}${x}`), ...(r.spin === 'sum' ? [base, r.name] : r.spin === 'none' ? [r.name] : [])].filter(Boolean) };
  });
}

/** The action list for the DOS Plotter in its current state. */
export function dosAssistantSpec(page) {
  const all = page.datasets || [];
  if (!all.length) return { actions: [], state: { datasets: 0, note: 'No data loaded yet — upload DOS tables first.' } };
  const shown = page._selectedForLayout?.() || [];
  const curves = curveOptions(page.layoutMode === 'individual' ? [all[page.activeIndex] || all[0]] : (shown.length ? shown : all));
  const curveList = { name: 'curves', type: 'list', options: curves, allowAll: true, label: 'curves' };
  const curveOne = { name: 'curve', type: 'enum', options: curves, label: 'curve' };
  let markRows; try { markRows = page._currentMarkRows?.()?.rows || []; } catch { markRows = []; }
  const num = (name, label, extra = {}) => ({ name, type: 'number', label, ...extra });
  const opt = p => ({ ...p, optional: true });
  const actions = [
    { id: 'layout', label: 'Layout', help: 'how datasets are shown', params: [{ name: 'mode', type: 'enum', options: LAYOUTS }] },
    { id: 'activeDataset', label: 'Shown dataset', help: 'which dataset is shown / edited', params: [{ name: 'dataset', type: 'enum', options: all.map(d => d.name) }] },
    { id: 'includeDatasets', label: 'Datasets included', help: 'datasets in the overlay / panels', params: [{ name: 'datasets', type: 'list', options: all.map(d => d.name), allowAll: true }] },
    { id: 'energyRange', label: 'Energy range', help: 'energy axis limits in eV', params: [num('min', 'from', { unit: 'eV', min: -200, max: 200 }), num('max', 'to', { unit: 'eV', min: -200, max: 200 })], check: a => (a.min >= a.max ? 'Energy range: “from” must be below “to”.' : '') },
    { id: 'dosRange', label: 'DOS range', help: 'DOS axis limits', params: [num('min', 'from', { min: -1e6, max: 1e6 }), num('max', 'to', { min: -1e6, max: 1e6 })], check: a => (a.min >= a.max ? 'DOS range: “from” must be below “to”.' : '') },
    { id: 'autoRange', label: 'Automatic axis ranges', help: 'clear fixed energy and DOS limits', params: [] },
    { id: 'showCurves', label: 'Show curves', help: 'make curves visible; only=true hides all others', params: [curveList, opt({ name: 'only', type: 'boolean', label: 'only these' })] },
    { id: 'hideCurves', label: 'Hide curves', params: [curveList] },
    { id: 'curveColour', label: 'Curve colour', params: [curveOne, { name: 'colour', type: 'colour' }] },
    { id: 'curveLine', label: 'Curve line', help: 'line style and width of one curve', params: [curveOne, opt({ name: 'style', type: 'enum', options: DASHES }), opt(num('width', 'width', { min: 0.25, max: 10 }))] },
    { id: 'fillCurves', label: 'Fill under curves', params: [curveList, { name: 'on', type: 'boolean' }] },
    { id: 'lineWidth', label: 'Line width (all curves)', params: [num('value', 'width', { min: 0.25, max: 10 })] },
    { id: 'fontSize', label: 'Font size', help: 'base font size in px; titles and ticks scale with it', params: [num('value', 'size', { min: 6, max: 40 })] },
    { id: 'axisLabels', label: 'Axis titles', help: 'LaTeX-style text, e.g. E − E_F (eV)', params: [opt({ name: 'energy', type: 'string', label: 'energy axis' }), opt({ name: 'dos', type: 'string', label: 'DOS axis' })] },
    { id: 'legend', label: 'Legend', params: [{ name: 'show', type: 'boolean' }, opt({ name: 'position', type: 'enum', options: LEGEND_POS }), opt({ name: 'columns', type: 'integer', min: 1, max: 4 })] },
    { id: 'fermiLine', label: 'Fermi line', params: [{ name: 'show', type: 'boolean' }, opt({ name: 'colour', type: 'colour' }), opt(num('width', 'width', { min: 0.25, max: 8 })), opt({ name: 'style', type: 'enum', options: DASHES }), opt({ name: 'label', type: 'string' })] },
    { id: 'energyLine', label: 'Energy line', help: 'vertical reference line at an energy', params: [num('energy', 'at', { unit: 'eV', min: -200, max: 200 }), opt({ name: 'colour', type: 'colour' }), opt({ name: 'label', type: 'string' })] },
    { id: 'addText', label: 'Text on the plot', help: 'a draggable text; energy/dos place it (default: top left)', params: [{ name: 'text', type: 'string' }, opt(num('energy', 'at energy', { unit: 'eV' })), opt(num('dos', 'at DOS'))] },
    { id: 'smoothing', label: 'Smoothing', params: [{ name: 'method', type: 'enum', options: SMOOTHING_METHODS.map(m => ({ value: m.id, aliases: [m.label] })) }, opt(num('sigma', 'σ', { unit: 'eV', min: 0.001, max: 2 }))] },
    { id: 'integrationWindow', label: 'Integration window', help: 'turn on ∫DOS over an energy window', params: [num('from', 'from', { unit: 'eV', min: -200, max: 200 }), num('to', 'to', { unit: 'eV', min: -200, max: 200 })], check: a => (a.from >= a.to ? 'Integration window: “from” must be below “to”.' : '') },
    { id: 'integrationOff', label: 'Integration window off', params: [] },
    { id: 'figureSize', label: 'Figure size', params: [num('width', 'width', { min: 0.5, max: 100 }), num('height', 'height', { min: 0.5, max: 100 }), opt({ name: 'unit', type: 'enum', options: [{ value: 'in', aliases: ['inch', 'inches'] }, { value: 'cm', aliases: ['centimetre', 'centimeter'] }] }), opt({ name: 'dpi', type: 'integer', min: 30, max: 2400 })] },
    { id: 'rotate', label: 'Energy axis vertical', params: [{ name: 'on', type: 'boolean' }] },
    { id: 'mirrorSpinDown', label: 'Spin down drawn below zero', params: [{ name: 'on', type: 'boolean' }] },
    { id: 'grid', label: 'Grid', params: [{ name: 'on', type: 'boolean' }] },
    { id: 'peakLabels', label: 'Peak labels', params: [{ name: 'on', type: 'boolean' }, opt({ name: 'count', type: 'integer', min: 1, max: 20 })] },
  ];
  const rowName = new Map(markRows.map(r => [r.key, r.label]));
  const KIND = { occ: 'occupation text', centre: 'centre text', both: 'occupation + centre texts', centreLine: 'centre line' };
  if (markRows.length) actions.push({ id: 'markValues', label: 'Occupation / centre on the plot', describe: a => `${KIND[a.kind]} → ${a.curves[0] === '*' ? 'all curves' : a.curves.map(k => rowName.get(k) || k).join(', ')}`, help: 'add occupation text, band-centre text, both, or the centre line for curves in the integration window', params: [{ name: 'kind', type: 'enum', options: [{ value: 'occ', aliases: ['occupation', 'occupancy', 'integral', 'filling', 'ISW', 'integrated weight', 'integrated_weight', 'integrated spectral weight', 'spectral weight'] }, { value: 'centre', aliases: ['center', 'band centre', 'band center', 'd-band centre'] }, { value: 'both', exactOnly: true, aliases: ['occupation and centre', 'occupation and center', 'occ and centre', 'occupation + centre', 'occupancy and centre', 'ISW and centre', 'integrated weight and centre'] }, { value: 'centreLine', aliases: ['centre line', 'center line', 'line'] }] }, { name: 'curves', type: 'list', options: markOptions(markRows), allowAll: true, describe: `list of curve names such as ${[...new Set(markRows.map(r => JSON.stringify(r.label.split(' (')[0])))].slice(0, 30).join('|')} (a name without arrow = both spins), or ["all"]` }] });
  const style = page._figureStyle?.() || {};
  const active = all[page.activeIndex] || all[0];
  // what the form fields start with: the figure's current values
  const cur = { energyRange: { min: style.xMin, max: style.xMax }, dosRange: { min: style.yMin, max: style.yMax }, axisLabels: { energy: style.xLabel, dos: style.yLabel },
    legend: { show: style.showLegend, position: style.legendPosition, columns: style.legendColumns }, fermiLine: { show: style.showFermiLine, colour: style.fermiColor, width: style.fermiWidth, style: style.fermiDash, label: style.fermiLabel },
    smoothing: { method: style.smoothMethod, sigma: style.smoothSigma }, integrationWindow: { from: style.intMin, to: style.intMax }, figureSize: { width: style.widthIn, height: style.heightIn, unit: 'in', dpi: style.dpi },
    lineWidth: { value: style.lineWidth }, fontSize: { value: style.fontSize }, rotate: { on: style.rotate }, mirrorSpinDown: { on: style.mirrorSpinDown }, grid: { on: style.grid },
    peakLabels: { on: style.peaks?.enabled, count: style.peaks?.count }, layout: { mode: page.layoutMode }, activeDataset: { dataset: active?.name } };
  for (const a of actions) {
    const [group, keywords, example] = META[a.id] || ['Other', [], ''];
    Object.assign(a, { group, keywords, example });
    for (const p of a.params || []) { const v = cur[a.id]?.[p.name]; if (v !== undefined && v !== '' && v !== null) p.current = v; }
  }
  return {
    actions,
    state: {
      layout: page.layoutMode, shownDataset: active?.name, datasets: all.map(d => ({ name: d.name, included: d.selected, spin: d.spinMode })),
      curves: curves.map(c => c.value), visibleCurves: Object.entries(active?.channelStyles || {}).filter(([, s]) => s.visible).map(([n]) => n),
      energyRange: [style.xMin === '' ? 'auto' : style.xMin, style.xMax === '' ? 'auto' : style.xMax], dosRange: [style.yMin === '' ? 'auto' : style.yMin, style.yMax === '' ? 'auto' : style.yMax],
      integration: style.intEnabled ? [style.intMin, style.intMax] : 'off', smoothing: `${style.smoothMethod} σ=${style.smoothSigma}`, figure: `${style.widthIn} × ${style.heightIn} in, ${style.dpi} dpi`,
      markRows: markRows.map(r => r.label),
    },
    examples: [
      { user: 'show only d up and d down from -6 to 2 eV', answer: { reply: 'Showing d↑ and d↓ from −6 to 2 eV.', goto: null, actions: [{ action: 'showCurves', curves: ['d_up', 'd_down'], only: true }, { action: 'energyRange', min: -6, max: 2 }] } },
      { user: 'overlay all datasets and put the legend outside', answer: { reply: 'Overlaying all datasets with the legend on the right.', goto: null, actions: [{ action: 'includeDatasets', datasets: ['all'] }, { action: 'layout', mode: 'overlay' }, { action: 'legend', show: true, position: 'outside-right' }] } },
      { user: 'integrate from -3 to 0 and add the p occupation and centre line', answer: { reply: 'Window −3…0 eV with p occupation and centre line.', goto: null, actions: [{ action: 'integrationWindow', from: -3, to: 0 }, { action: 'markValues', kind: 'occ', curves: ['p'] }, { action: 'markValues', kind: 'centreLine', curves: ['p'] }] } },
    ],
  };
}

/** Apply checked changes (from validatePlan) to the DOS Plotter; one undo step. Returns a short note. */
export function dosAssistantApply(page, changes) {
  const all = page.datasets;
  const selected = () => (page._selectedForLayout?.() || []);
  /** Style objects a key is written to: the overlay, the shown dataset, or (multipanel / stacked) the shared figure or every panel. */
  const styles = key => {
    if (page.layoutMode === 'overlay') return [page._overlayStyle()];
    if (page.layoutMode === 'individual') return [all[page.activeIndex]?.style].filter(Boolean);
    const t = page._figureTarget(key); return t === page.multi.style ? [t] : selected().map(d => d.style);
  };
  const set = (key, value) => styles(key).forEach(s => { s[key] = value; });
  const channelTargets = () => (page.layoutMode === 'individual' ? [all[page.activeIndex]] : selected()).filter(Boolean);
  const eachCurve = (names, fn) => {
    let n = 0;
    for (const d of channelTargets()) for (const [name, cs] of Object.entries(d.channelStyles || {})) if (names[0] === '*' || names.includes(name)) { fn(cs, name, d); n += 1; }
    return n;
  };
  const notes = []; let layoutChanged = false, marks = [];
  for (const { id, args: a } of changes) {
    switch (id) {
      case 'layout': page.layoutMode = a.mode; layoutChanged = true; break;
      case 'activeDataset': { const i = all.findIndex(d => d.name === a.dataset); if (i >= 0) page.activeIndex = i; break; }
      case 'includeDatasets': all.forEach(d => { d.selected = a.datasets[0] === '*' || a.datasets.includes(d.name); }); if (!all.some(d => d.selected)) all[0].selected = true; break;
      case 'energyRange': set('xMin', a.min); set('xMax', a.max); break;
      case 'dosRange': set('yMin', a.min); set('yMax', a.max); break;
      case 'autoRange': ['xMin', 'xMax', 'yMin', 'yMax'].forEach(k => set(k, '')); break;
      case 'showCurves': {
        if (a.only) eachCurve(['*'], cs => { cs.visible = false; });
        if (!eachCurve(a.curves, cs => { cs.visible = true; })) notes.push(`no ${a.curves.join(', ')} curve in the shown data`);
        break;
      }
      case 'hideCurves': eachCurve(a.curves, cs => { cs.visible = false; }); break;
      case 'curveColour': eachCurve([a.curve], cs => { cs.color = a.colour; if (cs.fillColor) cs.fillColor = a.colour; }); break;
      case 'curveLine': eachCurve([a.curve], cs => { if (a.style) cs.lineStyle = a.style; if (a.width !== undefined) cs.width = a.width; }); break;
      case 'fillCurves': eachCurve(a.curves, cs => { cs.fillEnabled = a.on; }); break;
      case 'lineWidth': set('lineWidth', a.value); eachCurve(['*'], cs => { delete cs.width; }); break;
      case 'fontSize': { const r = a.value / 12; set('fontSize', a.value); set('titleSize', Math.round(16 * r)); set('axisTitleSize', Math.round(13 * r)); set('tickLabelSize', Math.round(11 * r)); set('legendTextSize', Math.round(11 * r)); break; }
      case 'axisLabels': if (a.energy !== undefined) set('xLabel', a.energy); if (a.dos !== undefined) set('yLabel', a.dos); break;
      case 'legend': set('showLegend', a.show); if (a.position) set('legendPosition', a.position); if (a.columns) set('legendColumns', a.columns); break;
      case 'fermiLine': set('showFermiLine', a.show); if (a.colour) set('fermiColor', a.colour); if (a.width !== undefined) set('fermiWidth', a.width); if (a.style) set('fermiDash', a.style); if (a.label !== undefined) set('fermiLabel', a.label); break;
      case 'energyLine': { const t = page._figureTarget('refLines'); (t.refLines ||= []).push({ axis: 'E', value: a.energy, color: a.colour || '#555555', width: 1, dash: 'dashed', label: a.label || '' }); break; }
      case 'addText': {
        const t = page._figureTarget('annotations'), R = page._panels?.[0]?.ranges || { e0: -5, e1: 5, d0: 0, d1: 1 };
        const e = a.energy ?? +(R.e0 + (R.e1 - R.e0) * 0.05).toFixed(3), d = a.dos ?? +(R.d1 - (R.d1 - R.d0) * 0.1).toFixed(3);
        (t.annotations ||= []).push({ text: a.text, e, d, size: t.legendTextSize || 11, color: t.foreground || '#17202a', arrow: false, ae: e, ad: d, width: 1 }); break;
      }
      case 'smoothing': page._setAnalysis({ smoothMethod: a.method, ...(a.sigma !== undefined ? { smoothSigma: a.sigma } : {}) }); break;
      case 'integrationWindow': page._setAnalysis({ intEnabled: true, intMin: a.from, intMax: a.to }); break;
      case 'integrationOff': page._setAnalysis({ intEnabled: false }); break;
      case 'figureSize': { const f = a.unit === 'cm' ? 1 / 2.54 : 1; set('widthIn', +(a.width * f).toFixed(4)); set('heightIn', +(a.height * f).toFixed(4)); set('sizeUnit', a.unit || 'in'); if (a.dpi) set('dpi', a.dpi); break; }
      case 'rotate': set('rotate', a.on); break;
      case 'mirrorSpinDown': set('mirrorSpinDown', a.on); break;
      case 'grid': set('grid', a.on); break;
      case 'peakLabels': styles('peaks').forEach(s => { s.peaks = { ...(s.peaks || {}), enabled: a.on, ...(a.count ? { count: a.count } : {}) }; }); break;
      case 'markValues': marks.push(a); break;
      default: notes.push(`skipped ${id}`);
    }
  }
  // occupation / centre marks after the window and layout are set, so they use the new rows
  if (marks.length) {
    page._markSig = null;
    if (layoutChanged) { page._syncModeUi(); page._draw(false); }
    const m = page._currentMarkRows?.();
    if (m) for (const a of marks) {
      const wanted = a.curves.map(k => k.split('|').slice(-2).join('|')); // orbital|spin, so a layout change (more datasets) is followed
      const rows = m.rows.filter(r => a.curves[0] === '*' || wanted.includes(`${r.base}|${r.spin}`));
      const kinds = a.kind === 'both' ? ['occ', 'centre'] : [a.kind];
      const notes2 = page._figureTarget('annotations').annotations ||= [], lines = page._figureTarget('refLines').refLines ||= [];
      for (const r of rows) for (const k of kinds) {
        if (k !== 'occ' && r.centre === null) continue;
        const list = k === 'centreLine' ? lines : notes2;
        if (!list.some(x => x.link?.kind === k && x.link.key === r.key)) page._newMark(k, r, m.opts);
      }
    }
  }
  const select = page.container.querySelector('#sdp-layout-mode'); if (select) select.value = page.layoutMode;
  page._syncModeUi(); page._markSig = null; page._refresh();
  page.undo?.record();
  return notes.join('; ');
}
