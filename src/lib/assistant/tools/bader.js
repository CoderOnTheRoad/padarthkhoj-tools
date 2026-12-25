// ✦ Assistant — what the Bader tool lets the assistant change (spec) and how it is applied (apply).
import { applyToControls, selectOptions } from '../domActions.js';
import { opt, num, yes, finish } from './common.js';

// ═══ Bader Charge Studio (form controls; no undo history → "undo this") ═══
const BADER_META = {
  atomsShown: ['Atoms', ['atoms', 'show', 'filter', 'all', 'species', 'numbers', 'which'], 'show all atoms'],
  atomNumbers: ['Atoms', ['atoms', 'numbers', 'range', 'only', 'select'], 'only atoms 1–20'],
  others: ['Atoms', ['others', 'unselected', 'grey', 'hide', 'rest'], 'grey out the other atoms'],
  representation: ['Look', ['rings', 'ring', 'colour', 'color', 'atoms', 'representation', 'style'], 'colour atoms by charge'],
  colours: ['Look', ['gradient', 'solid', 'red', 'green', 'colours', 'colors'], 'gradient by charge'],
  glow: ['Look', ['glow', 'ring', 'sharp', 'faded'], 'sharp rings'],
  labels: ['Labels', ['labels', 'label', 'charge', 'number', 'type', 'text'], 'atom type + charge labels'],
  labelPlace: ['Labels', ['labels', 'position', 'centre', 'outside', 'place'], 'labels at the atom centre'],
  labelShow: ['Labels', ['labels', 'all', 'dynamic', 'rotation', 'always'], 'show all labels'],
  labelSize: ['Labels', ['label', 'size', 'font', 'bigger', 'smaller'], 'label size 14'],
  exportSize: ['Export', ['export', 'size', 'width', 'height', 'dpi', 'png', 'transparent'], 'export 2400 × 1800 px, 600 dpi'],
};
export const baderTool = {
  spec(page) {
    const root = page.container, q = s => root.querySelector(s);
    if (!page.records?.length) return { actions: [], state: { note: 'Load ACF.dat (and the structure) first.' } };
    if (!q('#bca-viz-controls') || q('#bca-viz-controls').hidden) return { actions: [], state: { note: 'Choose “Visualize + Excel” and load the structure to change the picture.' } };
    const so = id => selectOptions(q(id));
    const rangeEl = q('#bca-label-size');
    const actions = [
      { id: 'atomsShown', label: 'Which atoms', params: [{ name: 'mode', type: 'enum', options: so('#bca-filter-mode') }] },
      { id: 'atomNumbers', label: 'Only these atom numbers', params: [{ name: 'atoms', type: 'string', label: 'atoms (e.g. 1-20, 25)' }] },
      { id: 'others', label: 'Other atoms', params: [{ name: 'mode', type: 'enum', options: so('#bca-unselected-mode') }] },
      { id: 'representation', label: 'Representation', params: [{ name: 'mode', type: 'enum', options: so('#bca-representation') }] },
      { id: 'colours', label: 'Charge colours', params: [{ name: 'mode', type: 'enum', options: so('#bca-colour-style') }] },
      { id: 'glow', label: 'Ring style', params: [{ name: 'mode', type: 'enum', options: so('#bca-glow-style') }] },
      { id: 'labels', label: 'Labels', params: [{ name: 'mode', type: 'enum', options: so('#bca-label-mode') }] },
      { id: 'labelPlace', label: 'Label position', params: [{ name: 'mode', type: 'enum', options: so('#bca-label-placement') }] },
      { id: 'labelShow', label: 'Label visibility', params: [{ name: 'mode', type: 'enum', options: so('#bca-label-visibility') }] },
      { id: 'labelSize', label: 'Label size', params: [num('size', 'size', { min: Number(rangeEl?.min) || 6, max: Number(rangeEl?.max) || 40 })] },
      { id: 'exportSize', label: 'Export size', params: [opt({ name: 'width', type: 'integer', min: 100, max: 20000 }), opt({ name: 'height', type: 'integer', min: 100, max: 20000 }), opt({ name: 'dpi', type: 'integer', min: 72, max: 2400 }), opt(yes('transparent', 'transparent'))] },
    ].filter(a => a.params.every(p => p.type !== 'enum' || p.options.length));
    const v = s => q(s)?.value;
    const cur = { atomsShown: { mode: v('#bca-filter-mode') }, atomNumbers: { atoms: v('#bca-atom-filter') }, others: { mode: v('#bca-unselected-mode') }, representation: { mode: v('#bca-representation') }, colours: { mode: v('#bca-colour-style') }, glow: { mode: v('#bca-glow-style') }, labels: { mode: v('#bca-label-mode') }, labelPlace: { mode: v('#bca-label-placement') }, labelShow: { mode: v('#bca-label-visibility') }, labelSize: { size: Number(v('#bca-label-size')) || undefined }, exportSize: { width: Number(v('#bca-width')) || undefined, height: Number(v('#bca-height')) || undefined, dpi: Number(v('#bca-dpi')) || undefined, transparent: q('#bca-transparent')?.checked } };
    return { actions: finish(actions, BADER_META, cur), state: { atoms: page.records.length, elements: [...new Set(page.records.map(r => r.element).filter(Boolean))] } };
  },
  apply(page, changes) {
    return applyToControls(page.container, {
      atomsShown: a => [['#bca-filter-mode', a.mode]], atomNumbers: a => [['#bca-filter-mode', 'numbers'], ['#bca-atom-filter', a.atoms]], others: a => [['#bca-unselected-mode', a.mode]],
      representation: a => [['#bca-representation', a.mode]], colours: a => [['#bca-colour-style', a.mode]], glow: a => [['#bca-glow-style', a.mode]], labels: a => [['#bca-label-mode', a.mode]],
      labelPlace: a => [['#bca-label-placement', a.mode]], labelShow: a => [['#bca-label-visibility', a.mode]], labelSize: a => [['#bca-label-size', a.size]],
      exportSize: a => [...(a.width ? [['#bca-width', a.width]] : []), ...(a.height ? [['#bca-height', a.height]] : []), ...(a.dpi ? [['#bca-dpi', a.dpi]] : []), ...(a.transparent !== undefined ? [['#bca-transparent', a.transparent]] : [])],
    }, changes);
  },
};
