// ✦ Assistant — what the Free Energy tool lets the assistant change (spec) and how it is applied (apply).
import { opt, num, yes, range, finish } from './common.js';

// ═══ Free Energy Diagram Studio ══════════════════════════════════════════════
const FE_META = {
  energyRange: ['Axes', ['axes', 'axis', 'range', 'energy', 'limits', 'zoom', 'y'], 'energy axis from −1 to 3 eV'],
  autoRange: ['Axes', ['auto', 'automatic', 'reset', 'fit', 'axes'], 'automatic energy axis'],
  axisTitles: ['Axes', ['axes', 'axis', 'title', 'label'], 'y axis title “ΔG (eV)”'],
  grid: ['Axes', ['grid', 'gridlines'], 'grid on'],
  lines: ['Look', ['line', 'lines', 'dashed', 'solid', 'dotted', 'width', 'connecting'], 'solid connecting lines, width 1.5'],
  levels: ['Look', ['levels', 'sticks', 'bars', 'steps', 'width'], 'level bars 0.5 wide'],
  points: ['Look', ['points', 'symbols', 'markers', 'circle', 'square'], 'square symbols'],
  legend: ['Look', ['legend', 'key', 'position'], 'legend top left'],
  fonts: ['Look', ['font', 'text', 'size', 'bigger', 'smaller'], 'bigger fonts, axis titles 10 pt'],
  title: ['Labels', ['title', 'heading'], 'title “OER on Fe–N–C”'],
  letter: ['Labels', ['letter', 'panel', '(a)'], 'panel letter (a)'],
  stateLabels: ['Labels', ['state', 'names', 'labels', 'intermediates'], 'state names under the x-axis'],
  dgLabels: ['Labels', ['δg', 'dg', 'step', 'values', 'energies', 'numbers'], 'show ΔG of every step'],
  potential: ['Electrochemistry', ['potential', 'u', 'volt', 'rhe', 'she', 'ph', 'bias'], 'U = 1.23 V vs RHE'],
  stripes: ['Look', ['stripes', 'bands', 'shading', 'background'], 'stripes on'],
  size: ['Figure', ['size', 'width', 'height', 'dpi', 'cm', 'export'], 'figure 8.3 × 6 cm, 600 dpi'],
};
export const freeEnergyTool = {
  spec(page) {
    const st = page._state, sc = st.styleConfig, ac = st.axisConfig, fc = sc.fontConfig, rx = st.reaction, ex = st.exportConfig;
    if (!st.rows?.length) return { actions: [], state: { note: 'Add or load pathway data first.' } };
    const DASH3 = ['solid', 'dashed', 'dotted'];
    const actions = [
      { id: 'energyRange', label: 'Energy axis range', params: [num('min', 'from', { unit: 'eV' }), num('max', 'to', { unit: 'eV' })], check: range },
      { id: 'autoRange', label: 'Automatic energy axis', params: [] },
      { id: 'axisTitles', label: 'Axis titles', params: [opt({ name: 'x', type: 'string', label: 'x axis' }), opt({ name: 'y', type: 'string', label: 'y axis' })] },
      { id: 'grid', label: 'Grid lines', params: [yes()] },
      { id: 'lines', label: 'Connecting lines', params: [opt({ name: 'style', type: 'enum', options: DASH3 }), opt(num('width', 'width', { min: 0.2, max: 8 }))] },
      { id: 'levels', label: 'Level bars', params: [opt(yes('show', 'show bars')), opt(num('width', 'bar width', { min: 0.05, max: 1 }))] },
      { id: 'points', label: 'Symbols on levels', params: [opt({ name: 'shape', type: 'enum', options: [{ value: 'circle', aliases: ['circles', 'round'] }, { value: 'square' }, { value: 'triangle' }, { value: 'diamond' }, { value: 'none', aliases: ['no symbols', 'no markers', 'no points', 'without symbols'] }] }), opt(num('size', 'size', { min: 1, max: 30 }))] },
      { id: 'legend', label: 'Legend', params: [yes('show', 'show'), opt({ name: 'pos', type: 'enum', options: [{ value: 'top-right', aliases: ['top right'] }, { value: 'top-left', aliases: ['top left'] }, { value: 'bottom-right', aliases: ['bottom right'] }, { value: 'bottom-left', aliases: ['bottom left'] }] })] },
      { id: 'fonts', label: 'Font sizes', params: [opt(num('axis', 'axis titles (pt)', { min: 4, max: 40 })), opt(num('ticks', 'tick numbers (pt)', { min: 4, max: 40 })), opt(num('legend', 'legend (pt)', { min: 4, max: 40 }))] },
      { id: 'title', label: 'Title', params: [{ name: 'text', type: 'string' }, opt({ name: 'pos', type: 'enum', options: [{ value: 'inside-tl', aliases: ['inside top left'] }, { value: 'inside-tr', aliases: ['inside top right'] }, { value: 'above', aliases: ['above the plot', 'top'] }] })] },
      { id: 'letter', label: 'Panel letter', params: [{ name: 'text', type: 'string' }] },
      { id: 'stateLabels', label: 'State names', params: [{ name: 'mode', type: 'enum', options: [{ value: 'off' }, { value: 'points', aliases: ['beside each level', 'beside'] }, { value: 'axis', aliases: ['under the x-axis', 'under'] }, { value: 'both' }] }] },
      { id: 'dgLabels', label: 'ΔG values on steps', params: [{ name: 'mode', type: 'enum', options: [{ value: 'off' }, { value: 'pds', aliases: ['potential-determining step', 'pds only'] }, { value: 'all', aliases: ['every step', 'all steps'] }] }] },
      { id: 'potential', label: 'Electrode potential', params: [num('U', 'U (V)', { min: -5, max: 5 }), opt({ name: 'scale', type: 'enum', options: ['RHE', 'SHE'] }), opt(num('pH', 'pH', { min: 0, max: 14 }))] },
      { id: 'stripes', label: 'Stripes behind steps', params: [yes(), opt({ name: 'colour', type: 'colour', label: 'colour' })] },
      { id: 'size', label: 'Figure size', params: [opt(num('width', 'width (cm)', { min: 2, max: 60 })), opt(num('height', 'height (cm)', { min: 2, max: 60 })), opt({ name: 'dpi', type: 'integer', min: 72, max: 2400 })] },
    ];
    const cur = { energyRange: { min: ac.left.min, max: ac.left.max }, axisTitles: { x: ac.bottom.label, y: ac.left.label }, grid: { on: sc.gridLines }, lines: { style: sc.lineType, width: sc.lineWidth }, levels: { show: sc.showSticks, width: sc.barWidth },
      points: { shape: sc.pointShape, size: sc.pointSize }, legend: { show: sc.showLegend, pos: fc.legendPos }, fonts: { axis: fc.axisLabel.size, ticks: fc.tickNumber.size, legend: fc.legend.size }, title: { text: sc.title?.text, pos: sc.title?.pos },
      letter: { text: sc.panelLetter?.text }, stateLabels: { mode: sc.stateLabels?.mode }, dgLabels: { mode: rx.dg?.mode }, potential: { U: rx.U, scale: rx.scale, pH: rx.pH }, stripes: { on: sc.stripes?.on }, size: { width: +(ex.widthIn * 2.54).toFixed(2), height: +(ex.heightIn * 2.54).toFixed(2), dpi: ex.dpi } };
    return { actions: finish(actions, FE_META, cur), state: { pathways: [...new Set(st.rows.map(r => r.subBranch || r.branch || r.path).filter(Boolean))].slice(0, 20), steps: st.rows.length, U: rx.U, scale: rx.scale } };
  },
  apply(page, changes) {
    const st = page._state, sc = st.styleConfig, ac = st.axisConfig, fc = sc.fontConfig, rx = st.reaction, ex = st.exportConfig;
    for (const { id, args: a } of changes) {
      switch (id) {
        case 'energyRange': Object.assign(ac.left, { auto: false, min: a.min, max: a.max }); break;
        case 'autoRange': Object.assign(ac.left, { auto: true, min: null, max: null }); break;
        case 'axisTitles': if (a.x !== undefined) ac.bottom.label = a.x; if (a.y !== undefined) ac.left.label = a.y; break;
        case 'grid': sc.gridLines = a.on; break;
        case 'lines': if (a.style) sc.lineType = a.style; if (a.width !== undefined) sc.lineWidth = a.width; break;
        case 'levels': if (a.show !== undefined) sc.showSticks = a.show; if (a.width !== undefined) sc.barWidth = a.width; break;
        case 'points': if (a.shape) sc.pointShape = a.shape; if (a.size !== undefined) sc.pointSize = a.size; break;
        case 'legend': sc.showLegend = a.show; if (a.pos) { fc.legendPos = a.pos; fc.legendX = null; fc.legendY = null; } break;
        case 'fonts': if (a.axis !== undefined) fc.axisLabel.size = a.axis; if (a.ticks !== undefined) fc.tickNumber.size = a.ticks; if (a.legend !== undefined) fc.legend.size = a.legend; break;
        case 'title': sc.title = { ...sc.title, text: a.text, ...(a.pos ? { pos: a.pos } : {}) }; break;
        case 'letter': sc.panelLetter = { ...sc.panelLetter, text: a.text }; break;
        case 'stateLabels': sc.stateLabels = { ...sc.stateLabels, mode: a.mode }; break;
        case 'dgLabels': rx.dg = { ...rx.dg, mode: a.mode }; break;
        case 'potential': rx.U = a.U; if (a.scale) rx.scale = a.scale; if (a.pH !== undefined) rx.pH = a.pH; break;
        case 'stripes': sc.stripes = { ...sc.stripes, on: a.on, ...(a.colour ? { color: a.colour } : {}) }; break;
        case 'size': if (a.width !== undefined) ex.widthIn = a.width / 2.54; if (a.height !== undefined) ex.heightIn = a.height / 2.54; if (a.dpi) ex.dpi = a.dpi; ex.unitMode = 'cm'; if (a.width !== undefined || a.height !== undefined) ex.journal = 'custom'; break;
        default: break;
      }
    }
    page._renderTab(); page._refreshPlot();   // the redraw records one undo step
    return '';
  },
};
