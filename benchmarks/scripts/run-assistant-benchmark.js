// ✦ Assistant — checks that need no model (src/lib/assistant/*). The model itself is not tested here: what
// matters is that whatever it answers, only allowed, well-typed changes can reach a tool.
//  1. Plan checking (fuzz): 3000 random plans — wrong names, wrong types, out-of-range numbers, unknown curves,
//     prototype tricks — against the DOS Plotter's action list built from the real spin DOSCAR. Every change that
//     passes must be a listed action with arguments of the stated type, inside the stated range and options.
//  2. Model answers in the shapes small models produce (fences, text around JSON, set-shorthand, bare lists).
//  3. Going to a tool without a model: "open the <tool name>" finds every tool of the site.
//  4. DOS Plotter: applying a checked plan changes exactly the requested settings (one undo step).
//  5. PDOS Analyzer: "centre" by element or atom numbers on a real structure.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { answerSchema, checkValue, classifyLicence, cleanAssistantSettings, isVague, navigationIntent, quickParse, relevantSpec, suggestActions, parseModelReply, validatePlan } from '../../src/lib/assistant/assistantCore.js';
import { assistantPages } from '../../src/lib/assistant/assistantPanel.js';
import { dosAssistantApply, dosAssistantSpec } from '../../src/lib/assistant/dosPlotterActions.js';
import { centreAtoms, pdosAssistantSpec } from '../../src/lib/assistant/pdosActions.js';
import { askModel, ollamaModels } from '../../src/lib/assistant/providers.js';
import { dataPlotterTool } from '../../src/lib/assistant/tools/dataPlotter.js';
import { freeEnergyTool } from '../../src/lib/assistant/tools/freeEnergy.js';
import { xrdTool } from '../../src/lib/assistant/tools/xrd.js';
import { imageStudioTool } from '../../src/lib/assistant/tools/imageStudio.js';
import { figureMakerTool } from '../../src/lib/assistant/tools/figureMaker.js';
import { baderTool } from '../../src/lib/assistant/tools/bader.js';
import { newFigure, newSeries } from '../../src/lib/plotCore.js';
import { defaultAxisConfig, defaultStyleConfig } from '../../src/lib/freeEnergyPlot.js';
import { defaultReaction } from '../../src/lib/freeEnergyScience.js';
import { createState } from '../../src/lib/studioModel.js';
import { newDoc } from '../../src/lib/figureModel.js';
import { SENTENCES, matches as sentenceMatches, toolSpecs } from './assistant-sentences.js';
import { WEBLLM_MODELS } from '../../src/lib/assistant/assistantCore.js';
import { parsePdosUpload, sumPdosRecords } from '../../src/lib/pdosAnalysis.js';
import { defaultDosStyle } from '../../src/lib/scientificDosPlot.js';
import { readStructure } from '../../src/lib/structureFormats.js';
import { checkPwInput, paramsIn, PW_PARAMS } from '../../src/lib/qeInputHelp.js';
import { explainQeError, looksLikeQeError, QE_ERRORS } from '../../src/lib/qeErrors.js';
import { writeCaption, writingIntent } from '../../src/lib/assistant/writing.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), project = path.resolve(root, '..');
const rules = [], cases = [];
const check = (scope, rule, passed, detail = '') => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail });
const run = async (name, fn) => { const t = performance.now(), n0 = rules.length; await fn(); cases.push({ case: name, rules: rules.length - n0, runtime_ms: +(performance.now() - t).toFixed(3) }); };
let fuzzPlans = 0, fuzzActions = 0, accepted = 0, navTools = 0;

// A DOS Plotter page with the real spin DOSCAR (only the parts the assistant uses).
const dos = parsePdosUpload('DOSCAR', await readFile(path.join(root, 'fixtures/dos-pipeline/vasp-real/spin-001/DOSCAR'), 'utf8'));
const summed = sumPdosRecords(dos.records, { fermiEnergy: 0 });
const channels = Object.fromEntries(Object.entries(summed.channels).filter(([n]) => !/^LDOS/i.test(n)));
const fakePage = () => {
  const ds = [0, 1].map(i => ({ id: `d${i}`, name: `spin-${i}`, energy: summed.energy, channels, channelStyles: Object.fromEntries(Object.keys(channels).map(n => [n, { visible: true, color: '#0072b2', lineStyle: 'solid', label: n }])), selected: true, spinMode: 'spin', style: defaultDosStyle() }));
  const page = {
    datasets: ds, activeIndex: 0, layoutMode: 'individual', multi: { style: defaultDosStyle() }, overlay: { style: null }, recorded: 0, refreshed: 0,
    container: { querySelector: () => null },
    _selectedForLayout() { return this.layoutMode === 'individual' ? [this.datasets[this.activeIndex]] : this.datasets.filter(d => d.selected); },
    _overlayStyle() { return (this.overlay.style ||= defaultDosStyle()); },
    _figureTarget() { return this.layoutMode === 'overlay' ? this._overlayStyle() : this.datasets[this.activeIndex].style; },
    _figureStyle() { return this._figureTarget(); },
    _setAnalysis(patch) { Object.assign(this._figureTarget(), patch); },
    _currentMarkRows: () => null, _syncModeUi() {}, _refresh() { this.refreshed += 1; },
    undo: { record() { page.recorded += 1; } },
  };
  return page;
};

await run('plan-fuzz', () => {
  const spec = dosAssistantSpec(fakePage()), defs = new Map(spec.actions.map(a => [a.id, a]));
  let seed = 20261202; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = list => list[Math.floor(rnd() * list.length)];
  const junk = () => pick([undefined, null, '', 'abc', -1e9, 1e9, NaN, '12', '−3.5', true, 'yes', 'off', [], ['all'], { a: 1 }, '#zzz', 'red', 'p up', 'f_up', '__proto__', 'constructor', 'x'.repeat(500)]);
  const curveNames = Object.keys(channels);
  let bad = 0, where = '';
  for (let n = 0; n < 3000; n++) {
    const actions = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => {
      const def = rnd() < 0.85 ? pick(spec.actions) : { id: pick(['__proto__', 'constructor', 'deleteAll', 'eval', '']) , params: [] };
      const a = { action: rnd() < 0.1 ? def.id.toUpperCase() : def.id };
      for (const p of def.params || []) {
        const r = rnd();
        a[p.name] = r < 0.35 ? junk() : p.type === 'number' || p.type === 'integer' ? (rnd() - 0.5) * 600 : p.type === 'boolean' ? rnd() < 0.5 : p.type === 'colour' ? pick(['red', '#123456', '#abc', 'nope']) : p.type === 'enum' ? (typeof p.options[0] === 'object' ? pick(p.options).value : pick(p.options)) : p.type === 'list' ? [pick(curveNames), pick(['px up', 'dz2↓', 'zz', 'all'])] : 'text';
      }
      return a;
    });
    fuzzPlans += 1; fuzzActions += actions.length;
    const v = validatePlan({ reply: '', goto: rnd() < 0.1 ? 'nowhere' : null, actions }, spec, {});
    for (const c of v.changes) {
      accepted += 1;
      const def = defs.get(c.id);
      if (!def) { bad += 1; where = `unknown ${c.id}`; continue; }
      for (const [k, val] of Object.entries(c.args)) {
        const p = def.params.find(q => q.name === k);
        if (!p) { bad += 1; where = `${c.id}.${k} not a parameter`; continue; }
        const again = checkValue(p, val);
        const inRange = (p.type !== 'number' && p.type !== 'integer') || ((p.min === undefined || val >= p.min) && (p.max === undefined || val <= p.max) && Number.isFinite(val) && (p.type !== 'integer' || Number.isInteger(val)));
        const opts = p.options ? p.options.map(o => (typeof o === 'object' ? o.value : o)) : null;
        const inOptions = !opts || (p.type === 'enum' ? opts.includes(val) : p.type === 'list' ? val.every(x => x === '*' || opts.includes(x)) : true);
        if (!again.ok || again.value !== val && JSON.stringify(again.value) !== JSON.stringify(val) || !inRange || !inOptions) { bad += 1; where = `${c.id}.${k} = ${String(val)} (${typeof val}) again=${JSON.stringify(again)}`; }
      }
      if (def.check && def.check(c.args)) { bad += 1; where = `${c.id} passed although its own check fails`; }
    }
    if (v.goto) { bad += 1; where = 'unknown page accepted'; }
  }
  check('Plan checking', `${fuzzPlans} random plans (${fuzzActions} actions, ${accepted} accepted): every accepted change is a listed action with arguments of the right type, range and options`, bad === 0 && accepted > 1000, where);
  const v = validatePlan({ goto: 'constructor', actions: [{ action: '__proto__', value: 1 }, { action: 'constructor' }, { action: 'toString' }, { action: 'grid', on: 'constructor' }, { action: 'energyLine', energy: 0, colour: 'constructor' }] }, spec, {});
  check('Plan checking', 'prototype names (__proto__, constructor, toString) are never actions, pages, colours or yes/no values', v.changes.length === 0 && v.goto === null && v.notes.length === 6, v.notes.join(' | '));
  const range = validatePlan({ actions: [{ action: 'energyRange', min: 2, max: -6 }, { action: 'lineWidth', value: 999 }] }, spec, {});
  check('Plan checking', 'a reversed range is refused; a too large number is lowered to the maximum with a note', range.changes.length === 1 && range.changes[0].args.value === 10 && range.notes.length === 2);
});

await run('model-answers', () => {
  const shapes = [
    ['plain JSON', '{"reply":"ok","actions":[{"action":"grid","on":true}]}'],
    ['```json fence', '```json\n{"actions":[{"action":"grid","on":true}]}\n```'],
    ['text around JSON', 'Sure, here you go: {"actions":[{"action":"grid","on":true}]} Hope it helps!'],
    ['set-shorthand', '{"set":{"grid":true}}'],
    ['bare list', '[{"action":"grid","on":true}]'],
    ['"do" instead of "actions"', '{"do":[{"action":"grid","on":"yes"}]}'],
    ['arguments under "args"', '{"actions":[{"action":"grid","args":{"on":true}}]}'],
    ['single action object', '{"actions":{"action":"grid","on":true}}'],
  ];
  const spec = { actions: [{ id: 'grid', label: 'Grid', params: [{ name: 'on', type: 'boolean' }] }] };
  const ok = shapes.filter(([, text]) => { const v = validatePlan(parseModelReply(text), spec, {}); return v.changes.length === 1 && v.changes[0].args.on === true; });
  check('Model answers', `all ${shapes.length} answer shapes small models give are read (${shapes.map(s => s[0]).join(', ')})`, ok.length === shapes.length, shapes.filter(s => !ok.includes(s)).map(s => s[0]).join(', '));
  const words = parseModelReply('I am not sure what you mean.');
  check('Model answers', 'an answer in plain words is shown as text and changes nothing', words.reply.startsWith('I am not') && words.actions.length === 0);
});

await run('navigation', async () => {
  const main = await readFile(path.join(project, 'src/main.js'), 'utf8');
  const config = {};
  for (const m of main.matchAll(/'([a-z-]+)': \{\s*hint: '([^']*)',\s*title: '([^']*)'/g)) config[m[1]] = { hint: m[2], title: m[3] };
  const pages = assistantPages(config), ids = Object.keys(pages);
  navTools = ids.length;
  const miss = ids.filter(id => navigationIntent(`open the ${pages[id].title}`, pages) !== id);
  check('Navigation', `"open the <tool name>" finds each of the ${ids.length} tools without a model`, miss.length === 0 && ids.length >= 18, miss.join(', '));
  const phrases = [['take me to bader charges', 'bader-charge-analysis'], ['I want to simulate an XRD pattern', 'xrd-simulator'], ['open the free energy diagram', 'free-energy-plotter'], ['go to the pdos analyzer', 'pdos-analysis'], ['open zpe calculator', 'zpe-ts-calculator'], ['switch to the slab builder', 'structure-builder']];
  const wrong = phrases.filter(([t, id]) => navigationIntent(t, pages) !== id);
  check('Navigation', `${phrases.length} everyday requests go to the right tool`, wrong.length === 0, wrong.map(w => w[0]).join('; '));
  check('Navigation', 'a request that is not about going somewhere opens nothing', ['make the lines thicker', 'what is the d-band centre?', 'energy range -5 to 2'].every(t => navigationIntent(t, pages) === null));
});

await run('dos-apply', () => {
  const page = fakePage(), spec = dosAssistantSpec(page);
  const v = validatePlan(parseModelReply(JSON.stringify({ actions: [
    { action: 'showCurves', curves: ['dxy up', 'dxy↓'], only: true }, { action: 'energyRange', min: -6, max: 2 }, { action: 'curveColour', curve: 'dxy spin up', colour: 'red' },
    { action: 'integrationWindow', from: -3, to: 0 }, { action: 'figureSize', width: 8.3, height: 6, unit: 'cm' }, { action: 'legend', show: true, position: 'outside-right' },
  ] })), spec, {});
  dosAssistantApply(page, v.changes);
  const st = page.datasets[0].style, cs = page.datasets[0].channelStyles;
  const visible = Object.entries(cs).filter(([, s]) => s.visible).map(([n]) => n).sort();
  check('DOS Plotter apply', 'show only dxy↑ and dxy↓: exactly those two curves stay visible, the other dataset is untouched', JSON.stringify(visible) === JSON.stringify(['dxy_down', 'dxy_up']) && Object.values(page.datasets[1].channelStyles).every(s => s.visible), visible.join(','));
  check('DOS Plotter apply', 'energy range, colour, integration window, legend and 8.3 × 6 cm size are set as asked', st.xMin === -6 && st.xMax === 2 && cs.dxy_up.color === '#d62728' && st.intEnabled && st.intMin === -3 && st.intMax === 0 && Math.abs(st.widthIn - 8.3 / 2.54) < 1e-4 && st.sizeUnit === 'cm' && st.legendPosition === 'outside-right');
  check('DOS Plotter apply', 'one apply = one undo step and one redraw', page.recorded === 1 && page.refreshed === 1);
  const page2 = fakePage(); dosAssistantApply(page2, validatePlan({ actions: [{ action: 'layout', mode: 'compare' }, { action: 'energyRange', min: -4, max: 1 }] }, dosAssistantSpec(page2), {}).changes);
  check('DOS Plotter apply', 'in the overlay the range goes to the overlay’s own style, not to the datasets', page2.layoutMode === 'overlay' && page2.overlay.style.xMin === -4 && page2.datasets.every(d => d.style.xMin === ''));
});

await run('pdos-centres', async () => {
  const text = await readFile(path.join(root, 'fixtures/dos-pipeline/vasp-real/spin-001/CONTCAR'), 'utf8').catch(() => null);
  if (!text) { check('PDOS centres', 'real structure available', false, 'spin-001/CONTCAR missing'); return; }
  const s = readStructure('CONTCAR', text), model = { atomCount: s.atoms.length, atoms: s.atoms.map((a, i) => ({ el: a.el || a.element, index: i + 1 })) };
  const els = [...new Set(model.atoms.map(a => a.el))];
  const okEl = els.every(el => JSON.stringify(centreAtoms(model, el.toLowerCase())) === JSON.stringify(model.atoms.filter(a => a.el === el).map(a => a.index)));
  check('PDOS centres', `centre by element (${els.join(', ')}; any letter case) = every atom of that element`, okEl);
  check('PDOS centres', 'centre by numbers and ranges; numbers outside the structure are ignored', JSON.stringify(centreAtoms(model, `1, 3-4, ${model.atomCount + 5}`)) === JSON.stringify([1, 3, 4].filter(n => n <= model.atomCount)));
});

await run('suggestions', () => {
  // Every action must be findable without a model: its own example sentence puts it in the top 3 suggestions,
  // and everyday one-word requests show the right settings.
  const fp = fakePage(); fp._currentMarkRows = () => ({ rows: [{ key: 'd0|dxy|up', label: 'dxy↑', base: 'dxy', spin: 'up', name: 'd_{xy}', centre: -1 }] });
  const spec = dosAssistantSpec(fp);
  const miss = spec.actions.filter(a => !suggestActions(a.example, spec, 3).some(x => x.id === a.id));
  check('Suggestions', `DOS Plotter: each of the ${spec.actions.length} actions has a group and an example, and its example finds it in the top 3 suggestions`, miss.length === 0 && spec.actions.every(a => a.group && a.example), miss.map(a => a.id).join(', '));
  const words = { axes: 'energyRange', zoom: 'energyRange', legend: 'legend', 'thicker lines': 'lineWidth', colour: 'curveColour', fermi: 'fermiLine', smooth: 'smoothing', occupation: 'markValues', overlay: 'layout', peaks: 'peakLabels', 'hide total': 'hideCurves', 'figure size': 'figureSize' };
  const wrong = Object.entries(words).filter(([w, id]) => !suggestActions(w, spec, 3).some(a => a.id === id));
  check('Suggestions', `${Object.keys(words).length} everyday words (axes, zoom, legend, thicker lines, colour …) show the right setting in the top 3`, wrong.length === 0, wrong.map(w => w[0]).join(', '));
  const pdosPage = {
    records: [{ atomNumber: 1, species: 'Fe', orbitals: ['d'] }, { atomNumber: 2, species: 'O', orbitals: ['p'] }], structure: null, viewRange: null, _visualReady: () => false,
    _pdosState: () => ({ selection: { mode: 'all', picked: [], species: [], manual: '' }, curves: { total: true, orbital: true, component: false }, orbitals: [], spinView: 'mirror', analysis: { smoothMethod: 'gaussian', smoothSigma: 0.1, intEnabled: false, intMin: -1, intMax: 0 } }),
  };
  let pspec; try { pspec = pdosAssistantSpec(pdosPage); } catch (e) { pspec = { actions: [] }; check('Suggestions', 'PDOS spec builds', false, e.message); }
  const pmiss = pspec.actions.filter(a => !suggestActions(a.example, pspec, 3).some(x => x.id === a.id));
  check('Suggestions', `PDOS Analyzer: each of the ${pspec.actions.length} actions has a group and an example that finds it`, pspec.actions.length >= 10 && pmiss.length === 0 && pspec.actions.every(a => a.group && a.example), pmiss.map(a => a.id).join(', '));
  check('Suggestions', 'one- or two-word requests are treated as “which setting?” (forms offered), full sentences go to the model', ['axes', 'plot', 'legend', 'overlay'].every(isVague) && !['energy range -6 to 2', 'overlay all the datasets', 'make p up red'].some(isVague));
  const cur = Object.fromEntries(spec.actions.map(a => [a.id, Object.fromEntries((a.params || []).filter(p => 'current' in p).map(p => [p.name, p.current]))]));
  check('Suggestions', 'forms start from the figure’s current values (legend, Fermi line, smoothing, window, size, fonts)', cur.legend.show === true && cur.fermiLine.colour === '#e69f00' && cur.smoothing.method === 'gaussian' && cur.integrationWindow.from === -1 && cur.figureSize.width === 6 && cur.fontSize.value === 12);
});

await run('other-tools', () => {
  // The six other tools: every action has a group and an example that finds it, and applying a plan changes
  // exactly what was asked (one undo step, or an "undo this" for tools that keep settings in form controls).
  const calls = { snap: 0, changed: 0, refresh: 0, commit: 0, record: 0 };
  const fig = newFigure(); fig.series = [newSeries('s1', 'A', 'B', 0), newSeries('s1', 'A', 'C', 1)]; fig.series[0].label = 'Fe'; fig.series[1].label = 'Co';
  const dp = { project: { graphs: [{ id: 'g1', name: 'Graph1', figure: fig }], graph: 'g1' }, get graph() { return this.project.graphs[0]; }, get fig() { return this.graph.figure; }, _snap() { calls.snap += 1; }, _changed() { calls.changed += 1; } };
  const fe = { _state: { rows: [{ subBranch: 'OER' }], styleConfig: defaultStyleConfig(), axisConfig: defaultAxisConfig(), reaction: defaultReaction(), exportConfig: { dpi: 300, widthIn: 8.3 / 2.54, heightIn: 8.3 / 2.54 / 1.5 } }, _renderTab() {}, _refreshPlot() { calls.refresh += 1; } };
  const is = { structure: { name: 'x', atoms: [{ el: 'Fe' }, { el: 'O' }] }, state: createState(), _rebuild() {}, _syncAll() {}, _commit() { calls.commit += 1; }, _viewAxis(a) { this.viewed = a; }, _fit() {}, _keyAddAll() { this.state.annotations.key = [{ el: 'Fe' }, { el: 'O' }]; }, _redraw() {} };
  const fm = { doc: newDoc('double'), _record() { calls.record += 1; }, _changed() { calls.changed += 1; } };
  // form controls for XRD and Bader: a tiny stand-in for the page's DOM
  const control = (value, options) => ({ value, type: options ? 'select-one' : 'number', checked: Boolean(value), disabled: false, isConnected: true, options: (options || []).map(v => ({ value: v, textContent: v, disabled: false })), events: [], dispatchEvent(e) { this.events.push(e.type); } });
  const root = map => ({ querySelector: sel => map[sel.match(/"([^"]+)"/)?.[1] ?? sel] || null });
  const xrdControls = { source: control('Cu', ['Cu', 'Mo', 'Co']), customLambda: control(1.5406), ka2: { ...control(true), type: 'checkbox' }, min: control(10), max: control(90), step: control(0.02), axis: control('2theta', ['2theta', 'd', 'q']), layout: control('stack', ['stack', 'overlay']), U: control(0.004), V: control(-0.002), W: control(0.004), size: control(''), strain: control(0), threshold: control(0.5), palette: control('scientific', ['scientific', 'colourblind']) };
  const xrd = { settings: { source: 'Cu', min: 10, max: 90, layout: 'stack' }, items: [], container: root(xrdControls) };
  const bControls = { '#bca-viz-controls': { hidden: false }, '#bca-filter-mode': control('all', ['all', 'species', 'numbers']), '#bca-unselected-mode': control('keep', ['keep', 'grey', 'hide']), '#bca-representation': control('ring', ['ring', 'atom']), '#bca-colour-style': control('solid', ['solid', 'gradient']), '#bca-glow-style': control('faded', ['faded', 'sharp']), '#bca-label-mode': control('both', ['both', 'charge', 'none']), '#bca-label-placement': control('outside', ['outside', 'centre']), '#bca-label-visibility': control('dynamic', ['dynamic', 'all']), '#bca-label-size': control(12), '#bca-atom-filter': control(''), '#bca-width': control(1600), '#bca-height': control(1200), '#bca-dpi': control(300), '#bca-transparent': { ...control(false), type: 'checkbox' } };
  const bader = { records: [{ element: 'C' }, { element: 'N' }], container: root(bControls) };
  const tools = [['Data Plotter', dataPlotterTool, dp], ['Free Energy', freeEnergyTool, fe], ['XRD', xrdTool, xrd], ['Image Studio', imageStudioTool, is], ['Figure Maker', figureMakerTool, fm], ['Bader', baderTool, bader]];
  let total = 0; const bad = [];
  for (const [name, tool, page] of tools) {
    const sp = tool.spec(page); total += sp.actions.length;
    if (!sp.actions.length) bad.push(`${name}: no actions`);
    sp.actions.forEach(a => { if (!a.group || !a.example || !suggestActions(a.example, sp, 3).some(x => x.id === a.id)) bad.push(`${name}.${a.id}`); });
  }
  check('Other tools', `6 more tools (Data Plotter, Free Energy, XRD, Image Studio, Figure Maker, Bader): all ${total} actions have a group and an example that finds them`, bad.length === 0 && total >= 70, bad.join(', '));
  const plan = (tool, page, actions) => { const v = validatePlan({ actions }, tool.spec(page), {}); return { v, r: tool.apply(page, v.changes) }; };
  let r = plan(dataPlotterTool, dp, [{ action: 'axisRange', axis: 'x', min: 0, max: 5 }, { action: 'seriesColour', series: 'Co', colour: 'red' }, { action: 'seriesType', series: ['all'], type: 'scatter' }, { action: 'journal', style: 'acs' }]);
  check('Other tools', 'Data Plotter: x range, colour of the series named “Co”, all series scatter, ACS style — one undo step', fig.x.min === 0 && fig.x.max === 5 && fig.series[1].color === '#d62728' && fig.series.every(x => x.type === 'scatter') && fig.style === 'acs' && calls.snap === 1 && calls.changed === 1 && r.v.changes.length === 4);
  plan(freeEnergyTool, fe, [{ action: 'energyRange', min: -1, max: 3 }, { action: 'potential', U: 1.23, scale: 'RHE' }, { action: 'dgLabels', mode: 'every step' }, { action: 'size', width: 8.3, height: 6 }]);
  const st = fe._state;
  check('Other tools', 'Free Energy: energy axis, U = 1.23 V vs RHE, ΔG on every step, 8.3 × 6 cm — redrawn once (the redraw records the undo step)', st.axisConfig.left.auto === false && st.axisConfig.left.min === -1 && st.reaction.U === 1.23 && st.reaction.dg.mode === 'all' && Math.abs(st.exportConfig.widthIn * 2.54 - 8.3) < 1e-9 && calls.refresh === 1);
  r = plan(xrdTool, xrd, [{ action: 'source', source: 'Mo' }, { action: 'range', min: 20, max: 60 }, { action: 'wavelength', lambda: 0.7 }]);
  const touched = ['source', 'min', 'max', 'customLambda'].every(k => xrdControls[k].events.join() === 'input,change' || xrdControls[k].events.join() === 'input,change,input,change');
  check('Other tools', 'XRD: the page’s own controls are set and fire input + change (the tool reacts as to a click)', xrdControls.source.value === 'custom' && xrdControls.min.value === '20' && xrdControls.max.value === '60' && xrdControls.customLambda.value === '0.7' && touched);
  r.r.undo();
  check('Other tools', 'XRD: “undo this” puts every touched control back (no undo history in this tool)', xrdControls.source.value === 'Cu' && xrdControls.min.value === '10' && xrdControls.max.value === '90' && xrdControls.customLambda.value === '1.5406');
  plan(imageStudioTool, is, [{ action: 'style', style: 'space-filling' }, { action: 'background', background: 'transparent' }, { action: 'repeat', a: 2, b: 2, c: 1 }, { action: 'view', axis: 'c' }, { action: 'elementKey', do: 'add' }]);
  const g = is.state.global;
  check('Other tools', 'Image Studio: space-filling, transparent background, 2×2×1, view along c, element key — one undo step', g.style === 'space' && g.background === 'transparent' && JSON.stringify(g.repeat) === '[2,2,1]' && is.viewed === 'c' && is.state.annotations.key.length === 2 && calls.commit === 1);
  plan(figureMakerTool, fm, [{ action: 'layout', layout: '2 × 2' }, { action: 'letters', show: true, style: '(a), (b), (c)' }, { action: 'addArrow', x1: 1, y1: 1, x2: 4, y2: 1, colour: 'red' }, { action: 'addText', text: 'Fe–N₄', x: 2, y: 3 }]);
  const types = fm.doc.objects.map(o => o.type);
  check('Other tools', 'Figure Maker: 2 × 2 panels, letters (a), a red arrow and a text — one undo step', types.filter(t => t === 'panel').length === 4 && types.includes('arrow') && types.includes('text') && fm.doc.letters.style === '(a)' && fm.doc.objects.find(o => o.type === 'arrow').stroke === '#d62728' && calls.record === 1);
  r = plan(baderTool, bader, [{ action: 'labels', mode: 'charge' }, { action: 'atomNumbers', atoms: '1-20' }]);
  check('Other tools', 'Bader: labels and an atom range set through the page’s controls; “undo this” restores them', bControls['#bca-label-mode'].value === 'charge' && bControls['#bca-filter-mode'].value === 'numbers' && bControls['#bca-atom-filter'].value === '1-20' && (r.r.undo(), bControls['#bca-label-mode'].value === 'both' && bControls['#bca-filter-mode'].value === 'all'));
});

let sentenceCount = 0, quickRead = 0;
await run('request-set', () => {
  // The everyday request set (also used by `npm run assistant:eval` with a real model).
  const specs = toolSpecs(), per = {};
  let wrong = [], kept = 0, sizes = 0;
  for (const s of SENTENCES) {
    const sp = specs[s.tool], r = per[s.tool] ||= { n: 0, read: 0 }; r.n += 1; sentenceCount += 1;
    const small = relevantSpec(sp, s.text, 10); sizes += small.actions.length; if (small.actions.some(a => a.id === s.expect.action)) kept += 1;
    const q = quickParse(s.text, sp); if (!q) continue;
    r.read += 1; quickRead += 1;
    const v = validatePlan(q, sp, {});
    if (!(v.changes.length && v.changes.every(c => c.id === v.changes[0].id) && sentenceMatches(v.changes[0], s.expect))) wrong.push(`${s.tool}: ${s.text}`);
  }
  const low = Object.entries(per).filter(([, r]) => r.read / r.n < 0.7).map(([t, r]) => `${t} ${r.read}/${r.n}`);
  check('Request set', `${SENTENCES.length} everyday requests over 8 tools: whenever the no-model quick reader answers (${quickRead}), it is the expected change`, wrong.length === 0, wrong.slice(0, 5).join(' | '));
  check('Request set', `the quick reader handles ≥ 85 % of them at once (${Math.round((100 * quickRead) / SENTENCES.length)} %), and ≥ 70 % in every tool`, quickRead / SENTENCES.length >= 0.85 && !low.length, low.join(', '));
  check('Request set', `the shortened prompt keeps the needed action for every request (${kept}/${SENTENCES.length}) with ${(sizes / SENTENCES.length).toFixed(1)} actions on average instead of all`, kept === SENTENCES.length && sizes / SENTENCES.length <= 10.5);
  const sp = specs['scientific-dos-plotter'], schema = answerSchema(sp);
  check('Request set', 'the answer schema lists exactly the tool’s action ids (the model cannot name another)', JSON.stringify(schema.properties.actions.items.properties.action.enum) === JSON.stringify(sp.actions.map(a => a.id)) && schema.required.includes('actions'));
  const multi = quickParse('energy range -6 to 2; legend outside and grid off', sp);
  check('Request set', 'several requests in one sentence (“;”, “and”, “then”) become several changes', multi?.actions.map(a => a.action).join() === 'energyRange,legend,grid');
});

await run('licences', async () => {
  const APACHE = 'Apache License\n Version 2.0, January 2004\n http://www.apache.org/licenses/', MIT = 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy';
  const cases = [
    [APACHE, true], [MIT, true], ['BSD 3-Clause License\nRedistribution and use in source and binary forms', true],
    ['LLAMA 3.1 COMMUNITY LICENSE AGREEMENT … Meta Platforms', false], ['Gemma Terms of Use', false], ['Qwen RESEARCH LICENSE AGREEMENT', false],
    ['Tongyi Qianwen LICENSE AGREEMENT', false], ['CreativeML OpenRAIL-M', false], ['Attribution-NonCommercial 4.0 International (CC BY-NC 4.0)', false],
    ['DEEPSEEK LICENSE AGREEMENT', false], [`${APACHE}\n\nLLAMA 2 COMMUNITY LICENSE AGREEMENT`, false], ['', false], ['Custom terms, ask us', false],
  ];
  const wrong = cases.filter(([t, free]) => classifyLicence(t).free !== free);
  check('Licences', `${cases.length} licence texts: only Apache-2.0, MIT and BSD count as free; Llama, Gemma, Qwen Research/Qwen, OpenRAIL, non-commercial, DeepSeek, mixed, missing and unknown do not`, wrong.length === 0, wrong.map(w => w[0].slice(0, 30)).join(' | '));
  const free = WEBLLM_MODELS.every(m => ['Apache-2.0', 'MIT'].includes(m.licence));
  check('Licences', `all ${WEBLLM_MODELS.length} in-browser models have a free licence (Apache-2.0 or MIT)`, free);
  const texts = { 'qwen2.5:7b': APACHE, 'qwen3:8b': APACHE, 'phi3:mini': MIT, 'llama3.2:3b': 'LLAMA 3.2 COMMUNITY LICENSE AGREEMENT', 'gemma3:4b': 'Gemma Terms of Use', 'qwen2.5:3b': 'Qwen RESEARCH LICENSE AGREEMENT', 'odd:1b': '' };
  const old = globalThis.fetch; let chatCalls = 0;
  globalThis.fetch = async (url, opts) => {
    if (url.endsWith('/api/tags')) return { ok: true, json: async () => ({ models: Object.keys(texts).map(name => ({ name, details: {} })) }) };
    if (url.endsWith('/api/show')) return { ok: true, json: async () => ({ license: texts[JSON.parse(opts.body).model] }) };
    chatCalls += 1; return { ok: true, text: async () => '{"message":{"content":"{\\"reply\\":\\"hi\\"}"},"done":true}\n' };
  };
  try {
    const r = await ollamaModels('http://x:1');
    check('Licences', 'Ollama list: Apache/MIT models shown, Llama, Gemma, Qwen-3B and unlicensed models hidden (with the reason)', JSON.stringify(r.models.map(m => m.name)) === JSON.stringify(['qwen2.5:7b', 'qwen3:8b', 'phi3:mini']) && r.hidden.length === 4 && r.hidden.every(h => h.why));
    let refused = 0;
    for (const model of ['llama3.2:3b', 'gemma3:4b', 'qwen2.5:3b', 'odd:1b']) await askModel(cleanAssistantSettings({ provider: 'ollama', ollamaUrl: 'http://x:1', ollamaModel: model }), []).catch(() => { refused += 1; });
    const okText = await askModel(cleanAssistantSettings({ provider: 'ollama', ollamaUrl: 'http://x:1', ollamaModel: 'qwen3:8b' }), []);
    check('Licences', 'a model with a restricted licence is never asked, even if it was chosen before; a free one is', refused === 4 && chatCalls === 1 && okText.includes('hi'), `refused ${refused}, chat calls ${chatCalls}`);
  } finally { globalThis.fetch = old; }
});

// ── Helpers (item 4): pw.x input checks, QE error explainer, caption text ──
{
  const inputs = ['public/examples/halfc1_scf.in', 'public/examples/2NCB_Ag_vcrelax.in', 'benchmarks/fixtures/bader/qe-real-001/full_scf.in', 'benchmarks/fixtures/bader/qe-real-002/halfc1_scf.in'];
  const texts = await Promise.all(inputs.map(f => readFile(path.join(project, f), 'utf8')));
  const falseErr = texts.map(t => checkPwInput(t).filter(x => x.level === 'error').length);
  check('Helpers', `pw.x input check: the ${inputs.length} real inputs in the repo give no errors`, falseErr.every(n => n === 0), falseErr.join(', '));
  const base = texts[1];
  const MUT = [
    ['nat wrong', t => t.replace(/nat\s*=\s*49/, 'nat = 48'), 'nat'], ['ntyp wrong', t => t.replace(/ntyp\s*=\s*4/, 'ntyp = 3'), 'ntyp'],
    ['ecutrho < 4 ecutwfc', t => t.replace(/ecutrho\s*=\s*[\d.e+]+/, 'ecutrho = 1.0e+02'), 'ecutrho'], ['no &IONS in vc-relax', t => t.replace(/&IONS[\s\S]*?\n\/\n/, ''), 'ion_dynamics'],
    ['no &CELL in vc-relax', t => t.replace(/&CELL[\s\S]*?\n\/\n/, ''), 'cell_dynamics'], ['smearing without degauss', t => t.replace(/degauss\s*=.*\n/, ''), 'degauss'],
    ['no starting magnetisation', t => t.replace(/starting_magnetization\(3\)\s*=\s*[\d.e+-]+/, 'starting_magnetization(3) = 0'), 'starting_magnetization(i)'], ['mixing_beta > 1', t => t.replace(/mixing_beta\s*=\s*[\d.e+-]+/, 'mixing_beta = 1.5'), 'mixing_beta'],
    ['loose conv_thr', t => t.replace(/(?<![a-z_])conv_thr\s*=\s*[\d.e+-]+/, 'conv_thr = 1.0e-3'), 'conv_thr'], ['no K_POINTS', t => t.replace(/K_POINTS[\s\S]*?\n[^\n]*\n/, ''), 'K_POINTS'],
  ];
  const found = MUT.filter(([, f, param]) => checkPwInput(f(base)).some(x => x.param === param && x.level !== 'tip'));
  check('Helpers', `pw.x input check: ${MUT.length} planted mistakes in a real vc-relax input are each reported`, found.length === MUT.length, MUT.filter(m => !found.includes(m)).map(m => m[0]).join(', ') || `${found.length}/${MUT.length}`);
  check('Helpers', `pw.x parameter help: every one of the ${Object.keys(PW_PARAMS).length} parameters is found by its own name`, Object.keys(PW_PARAMS).every(k => paramsIn(`what is ${k}`)[0]?.name === k));
  const SAMPLES = { 'scf-not-converged': '     convergence NOT achieved after 100 iterations: stopping', cholesky: ' Error in routine cdiaghg (159):\n problems computing cholesky', 'too-close': ' atoms 3 and 7 are too close', 'bfgs-failed': ' bfgs failed after 3 resets', 'wall-time': ' Maximum CPU time exceeded', memory: ' Cannot allocate memory', 'pseudo-missing': ' Error in routine readpp (1): file Fe.pbe.UPF not found', 'wrong-ntyp': ' ntyp too large', 'wrong-nat': ' wrong number of atoms', namelist: ' Error in routine read_namelists (1): bad line in namelist &system', symmetry: ' fractional translation not allowed', 'charge-wrong': ' integrated charge is wrong', 'smearing-needed': ' the system is metallic, specify occupations', 'k-points': ' too many k-points', mpi: ' MPI_ABORT was invoked on rank 3', restart: ' Error reading xml data file' };
  const hit = QE_ERRORS.filter(([id]) => explainQeError(SAMPLES[id] || '')[0]?.id === id);
  check('Helpers', `QE error explainer: each of the ${QE_ERRORS.length} known messages is recognised first in a sample line`, hit.length === QE_ERRORS.length, QE_ERRORS.filter(e => !hit.includes(e)).map(e => e[0]).join(', ') || `${hit.length}/${QE_ERRORS.length}`);
  const notErr = SENTENCES.filter(x => looksLikeQeError(x.text) || writingIntent(x.text));
  check('Helpers', `none of the ${SENTENCES.length} settings requests is taken as an error log or a caption request`, notErr.length === 0, notErr.map(x => x.text).slice(0, 3).join(' | '));
  const specs = toolSpecs(), caps = Object.keys(specs).map(id => writeCaption(id, specs[id]));
  check('Helpers', `caption + methods text written for all ${caps.length} tools from their settings, numbers only from the page`, caps.every(c => c.caption.length > 20 && c.methods.length > 20 && !/undefined|NaN|null/.test(c.caption + c.methods)), caps.map(c => c.caption.slice(0, 40)).join(' | '));
}
const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1, benchmarkType: '✦ Assistant — plan checking, navigation and applying',
  scopeNote: 'No language model runs here: the checks cover everything between the model’s text and the tool (parsing, checking, navigation, applying). Real models are tried by hand with Ollama / WebLLM.',
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { cases: cases.length, sentences: sentenceCount, quickRead, fuzzPlans, fuzzActions, acceptedChanges: accepted, tools: navTools, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
await mkdir(path.join(root, 'results'), { recursive: true });
await writeFile(path.join(root, 'results/latest-assistant.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`Assistant benchmark: ${passed}/${rules.length} rules passed (${fuzzPlans} random plans, ${accepted} accepted changes all valid; ${navTools} tools found by name).`);
rules.filter(r => r.status !== 'pass').forEach(r => console.log(`FAIL  ${r.scope}: ${r.rule} — ${r.detail}`));
if (passed !== rules.length) process.exitCode = 1;
