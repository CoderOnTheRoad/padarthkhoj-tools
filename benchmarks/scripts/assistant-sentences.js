// ✦ Assistant — a set of everyday requests per tool with the change each one should give.
// Used by the benchmark (the no-model quick reader: how many it reads, and that it is right when it does) and by
// `npm run assistant:eval`, which sends the same requests to a real model (Ollama on your computer) and scores it.
// The tool pages are small stand-ins with realistic names (curves, series, elements), so no files are needed.
import { dosAssistantSpec } from '../../src/lib/assistant/dosPlotterActions.js';
import { pdosAssistantSpec } from '../../src/lib/assistant/pdosActions.js';
import { dataPlotterTool } from '../../src/lib/assistant/tools/dataPlotter.js';
import { freeEnergyTool } from '../../src/lib/assistant/tools/freeEnergy.js';
import { xrdTool } from '../../src/lib/assistant/tools/xrd.js';
import { imageStudioTool } from '../../src/lib/assistant/tools/imageStudio.js';
import { figureMakerTool } from '../../src/lib/assistant/tools/figureMaker.js';
import { baderTool } from '../../src/lib/assistant/tools/bader.js';
import { defaultDosStyle } from '../../src/lib/scientificDosPlot.js';
import { newFigure, newSeries } from '../../src/lib/plotCore.js';
import { defaultAxisConfig, defaultStyleConfig } from '../../src/lib/freeEnergyPlot.js';
import { defaultReaction } from '../../src/lib/freeEnergyScience.js';
import { createState } from '../../src/lib/studioModel.js';
import { newDoc } from '../../src/lib/figureModel.js';

const sel = (value, options) => ({ value, type: 'select-one', options: options.map(v => ({ value: v, textContent: v, disabled: false })), dispatchEvent() {}, disabled: false, isConnected: true });
const box = value => ({ value, type: 'number', dispatchEvent() {}, disabled: false, isConnected: true });
const root = map => ({ querySelector: q => map[q.match(/"([^"]+)"/)?.[1] ?? q] || null });

/** The eight tools' action lists, built on stand-in pages. */
export function toolSpecs() {
  const ch = Object.fromEntries(['total_up', 'total_down', 's_up', 's_down', 'p_up', 'p_down', 'd_up', 'd_down', 'dxy_up', 'dxy_down', 'dz2_up', 'dz2_down'].map(n => [n, [0, 1, 0]]));
  const ds = ['Fe', 'Co'].map((name, i) => ({ id: `d${i}`, name, energy: [-1, 0, 1], channels: ch, channelStyles: Object.fromEntries(Object.keys(ch).map(n => [n, { visible: true, color: '#0072b2' }])), selected: true, spinMode: 'spin', style: defaultDosStyle() }));
  const dos = { datasets: ds, activeIndex: 0, layoutMode: 'individual', multi: { style: defaultDosStyle() }, overlay: { style: null }, _selectedForLayout() { return [this.datasets[0]]; }, _figureStyle() { return this.datasets[0].style; },
    _currentMarkRows: () => ({ rows: ['p', 'd'].flatMap(b => ['up', 'down', 'sum'].map(sp => ({ key: `d0|${b}|${sp}`, label: `${b}${{ up: '↑', down: '↓', sum: '↑+↓' }[sp]}`, base: b, spin: sp, name: b, centre: -1 }))) }) };
  const atoms = [['Fe', 1], ['N', 2], ['N', 3], ['C', 4], ['O', 5], ['O', 6]].map(([el, index]) => ({ el, index }));
  const pdos = { records: [[1, 'Fe', 's'], [1, 'Fe', 'p'], [1, 'Fe', 'd'], [2, 'N', 's'], [2, 'N', 'p'], [4, 'C', 's'], [4, 'C', 'p'], [5, 'O', 's'], [5, 'O', 'p']].map(([atomNumber, species, orbital]) => ({ atomNumber, species, orbital })),
    structure: { atomCount: 6, atoms }, viewRange: null, _visualReady: () => true,
    _pdosState: () => ({ selection: { mode: 'all', picked: [], species: [], manual: '' }, curves: { total: true, orbital: true, component: false }, orbitals: ['d'], spinView: 'mirror', analysis: { smoothMethod: 'gaussian', smoothSigma: 0.1, intEnabled: false, intMin: -1, intMax: 0 } }) };
  const fig = newFigure(); fig.series = [newSeries('s1', 'A', 'B', 0), newSeries('s1', 'A', 'C', 1), newSeries('s1', 'A', 'D', 2)]; ['Fe', 'Co', 'Ni'].forEach((l, i) => { fig.series[i].label = l; });
  const dp = { project: { graphs: [{ id: 'g1', name: 'Graph1', figure: fig }, { id: 'g2', name: 'Graph2', figure: newFigure() }], graph: 'g1' }, get graph() { return this.project.graphs[0]; }, get fig() { return this.graph.figure; } };
  const fe = { _state: { rows: [{ subBranch: 'OER' }], styleConfig: defaultStyleConfig(), axisConfig: defaultAxisConfig(), reaction: defaultReaction(), exportConfig: { dpi: 300, widthIn: 3.27, heightIn: 2.2 } } };
  const xrd = { settings: { source: 'Cu', min: 10, max: 90 }, items: [], container: root({ source: sel('Cu', ['Cu', 'Mo', 'Co', 'Fe', 'Cr', 'Ag', 'custom']), customLambda: box(1.5406), ka2: { ...box(true), type: 'checkbox', checked: true }, min: box(10), max: box(90), step: box(0.02), axis: sel('2theta', ['2theta', 'd', 'q']), layout: sel('stack', ['stack', 'overlay']), U: box(0.004), V: box(-0.002), W: box(0.004), size: box(''), strain: box(0), threshold: box(0.5), palette: sel('scientific', ['scientific', 'colourblind', 'mono']) }) };
  const is = { structure: { name: 'x', atoms: [{ el: 'Fe' }, { el: 'N' }] }, state: createState(), _keyAddAll() {} };
  const fm = { doc: newDoc('double') };
  const bader = { records: [{ element: 'C' }, { element: 'N' }], container: root({ '#bca-viz-controls': { hidden: false }, '#bca-filter-mode': sel('all', ['all', 'species', 'numbers']), '#bca-unselected-mode': sel('keep', ['keep', 'grey', 'hide']), '#bca-representation': sel('ring', ['ring', 'atom']), '#bca-colour-style': sel('solid', ['solid', 'gradient']), '#bca-glow-style': sel('faded', ['faded', 'sharp']), '#bca-label-mode': { ...sel('both', ['both', 'charge', 'type', 'none']), options: [['both', 'Type + charge'], ['charge', 'Charge'], ['type', 'Type'], ['none', 'None']].map(([value, textContent]) => ({ value, textContent, disabled: false })) }, '#bca-label-placement': sel('outside', ['outside', 'centre']), '#bca-label-visibility': sel('dynamic', ['dynamic', 'all']), '#bca-label-size': box(12), '#bca-atom-filter': box(''), '#bca-width': box(1600), '#bca-height': box(1200), '#bca-dpi': box(300), '#bca-transparent': { ...box(false), type: 'checkbox' } }) };
  return {
    'scientific-dos-plotter': dosAssistantSpec(dos), 'pdos-analysis': pdosAssistantSpec(pdos), 'data-plotter': dataPlotterTool.spec(dp), 'free-energy-plotter': freeEnergyTool.spec(fe),
    'xrd-simulator': xrdTool.spec(xrd), 'image-studio': imageStudioTool.spec(is), 'figure-maker': figureMakerTool.spec(fm), 'bader-charge-analysis': baderTool.spec(bader),
  };
}

// Each template: [request with {a} {b} slots, expected { action, …args }]; every template is expanded with several values.
const R = [[-6, 2], [-5, 1], [-8, 3], [-3, 0.5]], N = [10, 12, 14], W = [1, 1.5, 2];
const T = {
  'scientific-dos-plotter': [
    ...R.flatMap(([a, b]) => [[`energy range ${a} to ${b}`, { action: 'energyRange', min: a, max: b }], [`set the energy axis from ${a} to ${b} eV`, { action: 'energyRange', min: a, max: b }], [`zoom to ${a} … ${b} eV`, { action: 'energyRange', min: a, max: b }], [`integrate from ${a} to ${b}`, { action: 'integrationWindow', from: a, to: b }], [`integration window ${a} to ${b} eV`, { action: 'integrationWindow', from: a, to: b }]]),
    ...[[0, 5], [-3, 3], [-2, 6]].flatMap(([a, b]) => [[`dos range ${a} to ${b}`, { action: 'dosRange', min: a, max: b }], [`DOS axis from ${a} to ${b}`, { action: 'dosRange', min: a, max: b }]]),
    ...N.flatMap(n => [[`font size ${n}`, { action: 'fontSize', value: n }], [`make the text ${n} px`, { action: 'fontSize', value: n }]]),
    ...W.flatMap(w => [[`line width ${w}`, { action: 'lineWidth', value: w }], [`all lines ${w} wide`, { action: 'lineWidth', value: w }]]),
    ...[['red', '#d62728'], ['blue', '#1f77b4'], ['green', '#2ca02c'], ['black', '#000000']].flatMap(([c, h]) => [[`make p up ${c}`, { action: 'curveColour', curve: 'p_up', colour: h }], [`colour d down ${c}`, { action: 'curveColour', curve: 'd_down', colour: h }]]),
    ['legend outside', { action: 'legend', show: true, position: 'outside-right' }], ['legend off', { action: 'legend', show: false }], ['put the legend top left', { action: 'legend', position: 'top-left' }], ['legend below the plot', { action: 'legend', position: 'outside-bottom' }], ['hide the legend', { action: 'legend', show: false }],
    ['grid off', { action: 'grid', on: false }], ['grid on', { action: 'grid', on: true }], ['turn on grid lines', { action: 'grid', on: true }],
    ['fermi line off', { action: 'fermiLine', show: false }], ['show the fermi line', { action: 'fermiLine', show: true }], ['fermi line dashed', { action: 'fermiLine', style: 'dashed' }],
    ['overlay', { action: 'layout', mode: 'overlay' }], ['layout stacked', { action: 'layout', mode: 'stacked' }], ['show them side by side in panels', { action: 'layout', mode: 'multipanel' }], ['one dataset at a time', { action: 'layout', mode: 'individual' }],
    ['show only p up and p down', { action: 'showCurves', curves: ['p_up', 'p_down'], only: true }], ['hide total', { action: 'hideCurves', curves: ['total_up', 'total_down'] }], ['hide s up', { action: 'hideCurves', curves: ['s_up'] }], ['show d up', { action: 'showCurves', curves: ['d_up'] }],
    ['rotate on', { action: 'rotate', on: true }], ['energy axis vertical', { action: 'rotate', on: true }], ['automatic axis ranges', { action: 'autoRange' }], ['peak labels on', { action: 'peakLabels', on: true }], ['label the 3 highest peaks', { action: 'peakLabels', on: true, count: 3 }],
    ['integration window off', { action: 'integrationOff' }], ['gaussian smoothing 0.2', { action: 'smoothing', method: 'gaussian', sigma: 0.2 }], ['lorentzian smoothing 0.1', { action: 'smoothing', method: 'lorentzian', sigma: 0.1 }],
    ['figure size 8.3 x 6 cm', { action: 'figureSize', width: 8.3, height: 6, unit: 'cm' }], ['figure 3.3 by 2.5 inch', { action: 'figureSize', width: 3.3, height: 2.5 }], ['energy line at -1.5', { action: 'energyLine', energy: -1.5 }], ['vertical line at 0.5 eV', { action: 'energyLine', energy: 0.5 }],
    ['add text "Fe d" at -2', { action: 'addText', text: 'Fe d', energy: -2 }], ['add the p occupation', { action: 'markValues', kind: 'occ' }], ['draw the d centre line', { action: 'markValues', kind: 'centreLine' }], ['fill under the d curves', { action: 'fillCurves', on: true }], ['p down dashed', { action: 'curveLine', curve: 'p_down', style: 'dashed' }],
  ],
  'pdos-analysis': [
    ['select all atoms', { action: 'selectAll' }], ['all atoms', { action: 'selectAll' }],
    ...['Fe', 'N', 'O', 'C'].flatMap(e => [[`only the ${e} atoms`, { action: 'selectElements', elements: [e] }], [`select ${e}`, { action: 'selectElements', elements: [e] }]]),
    ...[['1-3', [1, 2, 3]], ['2, 4', [2, 4]], ['5 to 6', [5, 6]]].flatMap(([t, l]) => [[`atoms ${t}`, { action: 'selectAtoms', atoms: l }], [`select atoms ${t}`, { action: 'selectAtoms', atoms: l }]]),
    ...[2, 2.5, 3].flatMap(r => [[`all N within ${r} Å of Fe`, { action: 'selectNear', centre: 'Fe', radius: r, only: ['N'] }], [`atoms near Fe within ${r} Å`, { action: 'selectNear', centre: 'Fe', radius: r }]]),
    ...['s', 'p', 'd'].flatMap(o => [[`only ${o} orbitals`, { action: 'orbitals', orbitals: [o] }], [`show the ${o} orbital`, { action: 'orbitals', orbitals: [o] }]]),
    ['spin up and down', { action: 'spin', view: 'both' }], ['spin up only', { action: 'spin', view: 'up' }], ['mirror spin down', { action: 'spin', view: 'mirror' }], ['sum the spins', { action: 'spin', view: 'sum' }], ['spin down only', { action: 'spin', view: 'down' }],
    ...[0.1, 0.2, 0.05].flatMap(sg => [[`gaussian smoothing ${sg}`, { action: 'smoothing', method: 'gaussian', sigma: sg }], [`smooth with sigma ${sg}`, { action: 'smoothing', sigma: sg }]]),
    ...R.flatMap(([a, b]) => [[`energy range ${a} to ${b}`, { action: 'energyRange', min: a, max: b }], [`integrate from ${a} to ${b}`, { action: 'integrationWindow', from: a, to: b }]]),
    ['show the whole energy range', { action: 'fullRange' }], ['integration off', { action: 'integrationOff' }], ['show total and orbital curves', { action: 'curves', total: true, orbital: true }], ['component curves on', { action: 'curves', component: true }],
  ],
  'data-plotter': [
    ...[[0, 10], [1, 5], [-2, 2]].flatMap(([a, b]) => [[`x axis from ${a} to ${b}`, { action: 'axisRange', axis: 'x', min: a, max: b }], [`y axis ${a} to ${b}`, { action: 'axisRange', axis: 'y', min: a, max: b }], [`set x range ${a} to ${b}`, { action: 'axisRange', axis: 'x', min: a, max: b }]]),
    ['log scale on y', { action: 'axisScale', axis: 'y', scale: 'log' }], ['linear x axis', { action: 'axisScale', axis: 'x', scale: 'linear' }], ['logarithmic x axis', { action: 'axisScale', axis: 'x', scale: 'log' }],
    ['grid on', { action: 'grid', on: true }], ['grid off', { action: 'grid', on: false }], ['automatic axis ranges', { action: 'autoRange' }],
    ...[['Fe', '0'], ['Co', '1'], ['Ni', '2']].flatMap(([n, i]) => [[`make ${n} red`, { action: 'seriesColour', series: i, colour: '#d62728' }], [`colour ${n} blue`, { action: 'seriesColour', series: i, colour: '#1f77b4' }], [`hide ${n}`, { action: 'showSeries', series: [i], show: false }], [`${n} dashed`, { action: 'seriesLine', series: [i], dash: 'dash' }]]),
    ['make all series scatter', { action: 'seriesType', type: 'scatter' }], ['plot type line', { action: 'seriesType', type: 'line' }], ['plot type column', { action: 'seriesType', type: 'column' }],
    ...['acs', 'rsc', 'nature', 'aps'].map(j => [`${j} style`, { action: 'journal', style: j }]),
    ...[8, 9, 10, 12].map(n => [`font size ${n}`, { action: 'font', size: n }]), ['font Arial', { action: 'font', family: 'Arial' }], ['font Times New Roman', { action: 'font', family: 'Times New Roman' }],
    ...W.map(w => [`line width ${w}`, { action: 'lineWidth', value: w }]),
    ['legend outside', { action: 'legend', show: true, pos: 'outside' }], ['legend off', { action: 'legend', show: false }], ['legend top left', { action: 'legend', pos: 'tl' }], ['legend below', { action: 'legend', pos: 'below' }],
    ['title "Band gaps"', { action: 'title', text: 'Band gaps' }], ['y axis title "Energy (eV)"', { action: 'axisTitle', axis: 'y', text: 'Energy (eV)' }], ['x axis title "Strain (%)"', { action: 'axisTitle', axis: 'x', text: 'Strain (%)' }],
    ['figure size 8.3 by 6 cm', { action: 'size', width: 8.3, height: 6 }], ['show graph 2', { action: 'graph', graph: 'g2' }], ['squares, size 5', { action: 'seriesSymbol', symbol: 'square', size: 5 }],
  ],
  'free-energy-plotter': [
    ...R.flatMap(([a, b]) => [[`energy axis from ${a} to ${b}`, { action: 'energyRange', min: a, max: b }], [`y range ${a} to ${b} eV`, { action: 'energyRange', min: a, max: b }]]),
    ...[0, 1.23, 0.8, -0.5].flatMap(u => [[`U = ${u} V`, { action: 'potential', U: u }], [`potential ${u} V vs RHE`, { action: 'potential', U: u, scale: 'RHE' }]]),
    ['grid on', { action: 'grid', on: true }], ['grid off', { action: 'grid', on: false }], ['automatic energy axis', { action: 'autoRange' }],
    ['solid connecting lines', { action: 'lines', style: 'solid' }], ['dashed lines', { action: 'lines', style: 'dashed' }], ['dotted lines width 2', { action: 'lines', style: 'dotted', width: 2 }],
    ['square symbols', { action: 'points', shape: 'square' }], ['circle symbols size 8', { action: 'points', shape: 'circle', size: 8 }], ['no symbols', { action: 'points', shape: 'none' }],
    ['legend off', { action: 'legend', show: false }], ['legend top left', { action: 'legend', show: true, pos: 'top-left' }], ['legend bottom right', { action: 'legend', pos: 'bottom-right' }],
    ['show ΔG of every step', { action: 'dgLabels', mode: 'all' }], ['dg labels off', { action: 'dgLabels', mode: 'off' }], ['only the potential-determining step', { action: 'dgLabels', mode: 'pds' }],
    ['state names under the x-axis', { action: 'stateLabels', mode: 'axis' }], ['state labels off', { action: 'stateLabels', mode: 'off' }], ['state names beside each level', { action: 'stateLabels', mode: 'points' }],
    ['title "OER on Fe–N–C"', { action: 'title', text: 'OER on Fe–N–C' }], ['panel letter "(a)"', { action: 'letter', text: '(a)' }], ['stripes on', { action: 'stripes', on: true }], ['stripes off', { action: 'stripes', on: false }],
    ['figure 8.3 x 6 cm', { action: 'size', width: 8.3, height: 6 }], ['600 dpi', { action: 'size', dpi: 600 }], ['axis titles 10 pt', { action: 'fonts', axis: 10 }], ['level bars 0.5 wide', { action: 'levels', width: 0.5 }],
  ],
  'xrd-simulator': [
    ...['Mo', 'Cu', 'Co', 'Cr'].flatMap(x => [[`${x} radiation`, { action: 'source', source: x }], [`use a ${x} tube`, { action: 'source', source: x }]]),
    ...[[20, 80], [10, 60], [5, 90]].flatMap(([a, b]) => [[`2θ from ${a} to ${b}`, { action: 'range', min: a, max: b }], [`range ${a} to ${b} degrees`, { action: 'range', min: a, max: b }], [`2theta ${a}-${b}`, { action: 'range', min: a, max: b }]]),
    ['wavelength 0.7 Å', { action: 'wavelength', lambda: 0.7 }], ['wavelength 1.0', { action: 'wavelength', lambda: 1 }], ['no kα2', { action: 'ka2', on: false }], ['kα2 on', { action: 'ka2', on: true }],
    ['step 0.01', { action: 'step', step: 0.01 }], ['step 0.05 degrees', { action: 'step', step: 0.05 }], ['show d-spacing', { action: 'axis', axis: 'd' }], ['axis q', { action: 'axis', axis: 'q' }], ['axis 2theta', { action: 'axis', axis: '2theta' }],
    ['overlay the patterns', { action: 'layout', layout: 'overlay' }], ['stack the patterns', { action: 'layout', layout: 'stack' }], ['crystallite size 20 nm', { action: 'crystallite', size: 20 }], ['crystallite size 50 nm', { action: 'crystallite', size: 50 }],
    ['list peaks above 1 %', { action: 'threshold', value: 1 }], ['peak threshold 5 %', { action: 'threshold', value: 5 }], ['palette colourblind', { action: 'palette', palette: 'colourblind' }],
  ],
  'image-studio': [
    ['ball and stick style', { action: 'style', style: 'ball' }], ['space-filling', { action: 'style', style: 'space' }], ['stick style', { action: 'style', style: 'stick' }],
    ...[0.8, 1.2, 1.5].map(x => [`atom size ${x}`, { action: 'atomSize', scale: x }]), ['hide bonds', { action: 'bonds', show: false }], ['bond thickness 0.1', { action: 'bonds', radius: 0.1 }],
    ['matte finish', { action: 'finish', finish: 'matte' }], ['glossy finish', { action: 'finish', finish: 'glossy' }], ['flat cartoon look', { action: 'finish', finish: 'flat' }],
    ['outline on', { action: 'outline', on: true }], ['black outline', { action: 'outline', on: true, colour: '#000000' }], ['outline off', { action: 'outline', on: false }],
    ['soft light', { action: 'light', light: 'soft' }], ['dramatic lighting', { action: 'light', light: 'dramatic' }], ['studio light', { action: 'light', light: 'studio' }],
    ['transparent background', { action: 'background', background: 'transparent' }], ['white background', { action: 'background', background: 'white' }], ['black background', { action: 'background', background: 'black' }],
    ['perspective view', { action: 'projection', projection: 'persp' }], ['orthographic projection', { action: 'projection', projection: 'ortho' }],
    ...['a', 'b', 'c'].map(x => [`view along ${x}`, { action: 'view', axis: x }]), ['cell lines off', { action: 'cell', show: false }], ['dashed cell lines', { action: 'cell', show: true, dashed: true }],
    ['2 x 2 x 1 supercell', { action: 'repeat', a: 2, b: 2, c: 1 }], ['repeat 3 3 1', { action: 'repeat', a: 3, b: 3, c: 1 }], ['hide the axis triad', { action: 'triad', show: false }], ['scale bar 5 Å', { action: 'scaleBar', show: true, length: 5 }], ['add the element key', { action: 'elementKey', do: 'add' }], ['remove the element key', { action: 'elementKey', do: 'remove' }],
  ],
  'figure-maker': [
    ['2 x 2 panels', { action: 'layout', layout: '2x2' }], ['panel letters on', { action: 'letters', show: true }], ['panel letters off', { action: 'letters', show: false }],
    ['show the grid', { action: 'grid', show: true }], ['hide the grid', { action: 'grid', show: false }], ['transparent background', { action: 'background', transparent: true }],
    ['page 17.8 x 10 cm', { action: 'pageSize', width: 17.8, height: 10 }], ['page 8.3 by 8 cm', { action: 'pageSize', width: 8.3, height: 8 }], ['font Helvetica', { action: 'font', family: 'Helvetica' }], ['font Arial', { action: 'font', family: 'Arial' }],
    ['add text "Fe–N4" at 2, 3', { action: 'addText', text: 'Fe–N4', x: 2, y: 3 }], ['add text "(i)"', { action: 'addText', text: '(i)' }], ['arrow from 1 1 to 4 1', { action: 'addArrow', x1: 1, y1: 1, x2: 4, y2: 1 }], ['red arrow from 2 2 to 5 2', { action: 'addArrow', x1: 2, y1: 2, x2: 5, y2: 2, colour: '#d62728' }],
    ['add a rectangle', { action: 'addShape', shape: 'rect' }], ['add a circle', { action: 'addShape', shape: 'ellipse' }], ['rounded box at 1 1', { action: 'addShape', shape: 'roundrect', x: 1, y: 1 }],
    ['add a beaker', { action: 'addBlock', block: 'beaker' }], ['add a battery icon', { action: 'addBlock', block: 'battery' }], ['insert the volcano plot drawing', { action: 'addBlock', block: 'p-volcano' }], ['add a light bulb', { action: 'addBlock', block: 'c-bulb' }],
    ['add a test tube at 3 2', { action: 'addBlock', block: 'test-tube', x: 3, y: 2 }], ['element key for "Fe N C"', { action: 'elementKey', elements: 'Fe N C' }], ['element key "Co O H" in a column', { action: 'elementKey', elements: 'Co O H', layout: 'column' }],
  ],
  'bader-charge-analysis': [
    ['show all atoms', { action: 'atomsShown', mode: 'all' }], ['only atoms 1-20', { action: 'atomNumbers', atoms: '1-20' }], ['grey out the other atoms', { action: 'others', mode: 'grey' }], ['hide the other atoms', { action: 'others', mode: 'hide' }],
    ['colour atoms by charge', { action: 'representation', mode: 'atom' }], ['rings', { action: 'representation', mode: 'ring' }], ['gradient colours', { action: 'colours', mode: 'gradient' }], ['solid colours', { action: 'colours', mode: 'solid' }], ['sharp rings', { action: 'glow', mode: 'sharp' }],
    ['charge labels', { action: 'labels', mode: 'charge' }], ['labels off', { action: 'labels', mode: 'none' }], ['labels at the centre', { action: 'labelPlace', mode: 'centre' }], ['show all labels', { action: 'labelShow', mode: 'all' }],
    ...[10, 14, 18].map(n => [`label size ${n}`, { action: 'labelSize', size: n }]), ['export 2400 x 1800', { action: 'exportSize', width: 2400, height: 1800 }], ['export 600 dpi', { action: 'exportSize', dpi: 600 }],
  ],
};

// More phrasings — including ones only a model can read (no setting name in them), to score models fairly.
const MORE = {
  'scientific-dos-plotter': [
    ...[[-4, 1], [-7, 2], [-10, 5]].flatMap(([a, b]) => [[`show me from ${a} eV up to ${b} eV`, { action: 'energyRange', min: a, max: b }], [`limit the x axis to ${a}…${b}`, { action: 'energyRange', min: a, max: b }]]),
    ['I only want to see the d states with both spins', { action: 'showCurves', curves: ['d_up', 'd_down'], only: true }], ['remove the total dos curve', { action: 'hideCurves', curves: ['total_up', 'total_down'] }], ['put both datasets on top of each other', { action: 'layout', mode: 'overlay' }],
    ['make the legend go away', { action: 'legend', show: false }], ['bigger text please, 16', { action: 'fontSize', value: 16 }], ['thicker lines, 2.5', { action: 'lineWidth', value: 2.5 }], ['spin down curves below zero', { action: 'mirrorSpinDown', on: true }],
    ['how many electrons between -5 and 0: integrate', { action: 'integrationWindow', from: -5, to: 0 }], ['no smoothing', { action: 'smoothing', method: 'none' }], ['make it a single-column figure 8.3 cm wide and 6 cm high', { action: 'figureSize', width: 8.3, height: 6 }],
    ...[['orange', '#ff7f0e'], ['purple', '#9467bd']].flatMap(([c, h]) => [[`change the colour of p up to ${c}`, { action: 'curveColour', curve: 'p_up', colour: h }], [`dxy up in ${c}`, { action: 'curveColour', curve: 'dxy_up', colour: h }]]),
    ['dotted p up', { action: 'curveLine', curve: 'p_up', style: 'dotted' }], ['legend in the bottom left corner', { action: 'legend', position: 'bottom-left' }], ['two columns in the legend', { action: 'legend', columns: 2 }],
  ],
  'pdos-analysis': [
    ...['Fe', 'O', 'C'].flatMap(e => [[`just the ${e}`, { action: 'selectElements', elements: [e] }], [`I want the ${e} atoms only`, { action: 'selectElements', elements: [e] }]]),
    ...[[1, 6], [2, 5]].flatMap(([a, b]) => [[`pick atoms ${a} to ${b}`, { action: 'selectAtoms', atoms: Array.from({ length: b - a + 1 }, (_, i) => a + i) }], [`atom numbers ${a}-${b}`, { action: 'selectAtoms', atoms: Array.from({ length: b - a + 1 }, (_, i) => a + i) }]]),
    ...[1.8, 2.2, 3.5].flatMap(r => [[`the O atoms within ${r} Å of Fe`, { action: 'selectNear', centre: 'Fe', radius: r, only: ['O'] }], [`neighbours of Fe within ${r} Å`, { action: 'selectNear', centre: 'Fe', radius: r }]]),
    ['nitrogen around the iron within 2 Å', { action: 'selectNear', centre: 'Fe', radius: 2, only: ['N'] }], ['both spins separately', { action: 'spin', view: 'both' }], ['add up and down', { action: 'spin', view: 'sum' }], ['majority spin only', { action: 'spin', view: 'up' }], ['minority spin', { action: 'spin', view: 'down' }],
    ...[0.15, 0.3].flatMap(sg => [[`broaden with ${sg} eV`, { action: 'smoothing', sigma: sg }], [`lorentzian smoothing ${sg}`, { action: 'smoothing', method: 'lorentzian', sigma: sg }]]),
    ...[[-6, 2], [-4, 0]].flatMap(([a, b]) => [[`zoom to ${a} … ${b} eV`, { action: 'energyRange', min: a, max: b }], [`occupation between ${a} and ${b} eV`, { action: 'integrationWindow', from: a, to: b }]]),
    ['only p and d', { action: 'orbitals', orbitals: ['p', 'd'] }], ['all orbitals', { action: 'orbitals', orbitals: ['s', 'p', 'd'] }], ['reset the zoom', { action: 'fullRange' }], ['total curve off', { action: 'curves', total: false }],
    ['atoms 2 and 3', { action: 'selectAtoms', atoms: [2, 3] }],
  ],
  'data-plotter': [
    ...[[0, 100], [0.5, 2.5], [-10, 10]].flatMap(([a, b]) => [[`show x between ${a} and ${b}`, { action: 'axisRange', axis: 'x', min: a, max: b }], [`limit y to ${a}…${b}`, { action: 'axisRange', axis: 'y', min: a, max: b }]]),
    ...[['Fe', '0'], ['Co', '1'], ['Ni', '2']].flatMap(([n, i]) => [[`${n} in green`, { action: 'seriesColour', series: i, colour: '#2ca02c' }], [`show ${n} again`, { action: 'showSeries', series: [i], show: true }], [`${n} as circles`, { action: 'seriesSymbol', series: [i], symbol: 'circle' }], [`dotted ${n}`, { action: 'seriesLine', series: [i], dash: 'dot' }]]),
    ['make everything a bar chart', { action: 'seriesType', type: 'column' }], ['lines with symbols', { action: 'seriesType', type: 'linesym' }], ['use the colour-blind palette', { action: 'palette' }], ['format it for Nature', { action: 'journal', style: 'nature' }], ['ACS single column', { action: 'size', page: 'acs-1' }],
    ['bigger fonts, 11 pt', { action: 'font', size: 11 }], ['thinner lines, 0.5', { action: 'lineWidth', value: 0.5 }], ['put the legend outside on the right', { action: 'legend', pos: 'outside' }], ['legend bottom right', { action: 'legend', pos: 'br' }],
    ['no grid', { action: 'grid', on: false }], ['y on a log scale', { action: 'axisScale', axis: 'y', scale: 'log' }], ['call the graph "XRD fits"', { action: 'title', text: 'XRD fits' }], ['label the x axis "Time (s)"', { action: 'axisTitle', axis: 'x', text: 'Time (s)' }],
    ['width 12 cm height 9 cm', { action: 'size', width: 12, height: 9 }], ['reset the axes', { action: 'autoRange' }], ['go to Graph2', { action: 'graph', graph: 'g2' }], ['hide all series', { action: 'showSeries', show: false }],
  ],
  'free-energy-plotter': [
    ...[[-2, 4], [-0.5, 2.5], [0, 5]].flatMap(([a, b]) => [[`ΔG axis from ${a} to ${b}`, { action: 'energyRange', min: a, max: b }], [`zoom the energies to ${a} … ${b}`, { action: 'energyRange', min: a, max: b }]]),
    ...[1.23, 0.4].flatMap(u => [[`apply ${u} V`, { action: 'potential', U: u }], [`at an electrode potential of ${u} V vs SHE`, { action: 'potential', U: u, scale: 'SHE' }]]), ['pH 7', { action: 'potential', pH: 7 }],
    ['no legend', { action: 'legend', show: false }], ['legend upper right', { action: 'legend', pos: 'top-right' }], ['thicker connecting lines, 2.5', { action: 'lines', width: 2.5 }], ['triangle symbols', { action: 'points', shape: 'triangle' }], ['diamonds size 6', { action: 'points', shape: 'diamond', size: 6 }],
    ['show the ΔG of each step', { action: 'dgLabels', mode: 'all' }], ['hide the state names', { action: 'stateLabels', mode: 'off' }], ['names beside the levels', { action: 'stateLabels', mode: 'points' }], ['both state labels', { action: 'stateLabels', mode: 'both' }],
    ['title "ORR, U = 0 V"', { action: 'title', text: 'ORR, U = 0 V' }], ['letter "(b)"', { action: 'letter', text: '(b)' }], ['no stripes', { action: 'stripes', on: false }], ['grey stripes', { action: 'stripes', on: true }],
    ['tick numbers 9 pt', { action: 'fonts', ticks: 9 }], ['legend text 8 pt', { action: 'fonts', legend: 8 }], ['make it 17.8 cm wide and 8 cm high', { action: 'size', width: 17.8, height: 8 }], ['bars 0.6 wide', { action: 'levels', width: 0.6 }], ['hide the level bars', { action: 'levels', show: false }],
    ['y axis title "ΔG (eV)"', { action: 'axisTitles', y: 'ΔG (eV)' }], ['x title "Reaction coordinate"', { action: 'axisTitles', x: 'Reaction coordinate' }], ['remove the grid', { action: 'grid', on: false }], ['fit the axis automatically', { action: 'autoRange' }],
  ],
  'xrd-simulator': [
    ...['Mo', 'Cu', 'Ag', 'Fe'].flatMap(x => [[`switch to ${x} Kα`, { action: 'source', source: x }], [`simulate with ${x}`, { action: 'source', source: x }]]),
    ...[[15, 75], [30, 120]].flatMap(([a, b]) => [[`show 2θ ${a} to ${b}°`, { action: 'range', min: a, max: b }], [`angles between ${a} and ${b}`, { action: 'range', min: a, max: b }]]),
    ['synchrotron 0.5 Å', { action: 'wavelength', lambda: 0.5 }], ['remove the Kα2 doublet', { action: 'ka2', on: false }], ['finer step 0.005', { action: 'step', step: 0.005 }], ['d spacing on the x axis', { action: 'axis', axis: 'd' }], ['use q instead of 2θ', { action: 'axis', axis: 'q' }],
    ['patterns on top of each other', { action: 'layout', layout: 'overlay' }], ['stacked patterns', { action: 'layout', layout: 'stack' }], ['grains of 10 nm', { action: 'crystallite', size: 10 }], ['strain 0.2 %', { action: 'crystallite', strain: 0.2 }], ['sharper peaks: U 0.01, V −0.005, W 0.01', { action: 'peaks', U: 0.01, V: -0.005, W: 0.01 }],
    ['table threshold 2 %', { action: 'threshold', value: 2 }], ['mono palette', { action: 'palette', palette: 'mono' }],
  ],
  'image-studio': [
    ['make the atoms bigger, 1.3', { action: 'atomSize', scale: 1.3 }], ['smaller atoms 0.6', { action: 'atomSize', scale: 0.6 }], ['show the bonds', { action: 'bonds', show: true }], ['thicker bonds 0.2', { action: 'bonds', radius: 0.2 }], ['wireframe', { action: 'style', style: 'wire' }],
    ['shiny atoms', { action: 'finish', finish: 'glossy' }], ['print lighting', { action: 'light', light: 'flat' }], ['no background', { action: 'background', background: 'transparent' }], ['grey outline width 2', { action: 'outline', on: true, colour: '#7f7f7f', width: 2 }],
    ['look down the c axis', { action: 'view', axis: 'c' }], ['view from a', { action: 'view', axis: 'a' }], ['parallel projection', { action: 'projection', projection: 'ortho' }], ['hide the unit cell', { action: 'cell', show: false }], ['show the cell in red', { action: 'cell', show: true, colour: '#d62728' }],
    ['3 x 3 x 1 supercell', { action: 'repeat', a: 3, b: 3, c: 1 }], ['single cell 1 1 1', { action: 'repeat', a: 1, b: 1, c: 1 }], ['axes triad bottom right', { action: 'triad', show: true, corner: 'br' }], ['scale bar 10 Å', { action: 'scaleBar', show: true, length: 10 }], ['no scale bar', { action: 'scaleBar', show: false }], ['element legend with balls', { action: 'elementKey', do: 'add' }],
  ],
  'figure-maker': [
    ...['1x2', '2x1', '1x3', '3x1'].filter(Boolean).map(l => [`${l.replace('x', ' x ')} panels`, { action: 'layout', layout: l }]),
    ['letters (A)', { action: 'letters', show: true }], ['bigger panel letters 12', { action: 'letters', show: true, size: 12 }], ['snap to grid', { action: 'grid', snap: true }], ['grid step 0.5 cm', { action: 'grid', step: 0.5 }],
    ['white page background', { action: 'background', colour: '#ffffff' }], ['page 12 x 9 cm', { action: 'pageSize', width: 12, height: 9 }], ['font Times New Roman', { action: 'font', family: 'Times New Roman' }],
    ['add text "H*" at 5, 2', { action: 'addText', text: 'H*', x: 5, y: 2 }], ['write "U = 0 V"', { action: 'addText', text: 'U = 0 V' }], ['blue arrow from 0 0 to 3 3', { action: 'addArrow', x1: 0, y1: 0, x2: 3, y2: 3, colour: '#1f77b4' }],
    ['add an ellipse at 2 2', { action: 'addShape', shape: 'ellipse', x: 2, y: 2 }], ['box 4 by 2 cm at 1 1', { action: 'addShape', shape: 'rect' }], ['red rectangle', { action: 'addShape', shape: 'rect' }],
  ],
  'bader-charge-analysis': [
    ['only atoms 5-30', { action: 'atomNumbers', atoms: '5-30' }], ['atoms 1, 4, 9', { action: 'atomNumbers', atoms: '1, 4, 9' }], ['keep the other atoms as they are', { action: 'others', mode: 'keep' }],
    ['charge rings', { action: 'representation', mode: 'ring' }], ['faded rings', { action: 'glow', mode: 'faded' }], ['label type and charge', { action: 'labels', mode: 'both' }], ['atom type labels', { action: 'labels', mode: 'type' }],
    ['labels outside the atoms', { action: 'labelPlace', mode: 'outside' }], ['labels that follow rotation', { action: 'labelShow', mode: 'dynamic' }], ['bigger labels 16', { action: 'labelSize', size: 16 }], ['export transparent', { action: 'exportSize', transparent: true }], ['export 3000 x 2000 px at 300 dpi', { action: 'exportSize', width: 3000, height: 2000, dpi: 300 }],
  ],
};

/** All requests: { tool, text, expect }. */
export const SENTENCES = Object.keys(T).flatMap(tool => [...T[tool], ...(MORE[tool] || [])].map(([text, expect]) => ({ tool, text, expect })));

/** Does a checked change match what was expected? Numbers within 1e-6; lists as sets (all ⇒ any). */
export function matches(change, expect) {
  if (!change || change.id !== expect.action) return false;
  return Object.entries(expect).every(([k, v]) => {
    if (k === 'action') return true;
    const got = change.args[k];
    if (typeof v === 'number') return typeof got === 'number' && Math.abs(got - v) < 1e-6;
    if (Array.isArray(v)) return Array.isArray(got) && (got[0] === '*' || (v.length === got.length && v.every(x => got.includes(x))));
    return String(got).toLowerCase() === String(v).toLowerCase();
  });
}
