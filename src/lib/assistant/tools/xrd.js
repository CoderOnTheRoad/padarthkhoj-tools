// ✦ Assistant — what the Powder XRD tool lets the assistant change (spec) and how it is applied (apply).
import { applyToControls, selectOptions } from '../domActions.js';
import { opt, num, yes, range, finish } from './common.js';

// ═══ Powder XRD Simulator (its settings are form controls; no undo history → "undo this") ═══
const XRD_META = {
  source: ['Radiation', ['source', 'radiation', 'tube', 'cu', 'mo', 'co', 'wavelength', 'anode', 'λ'], 'Mo Kα radiation'],
  wavelength: ['Radiation', ['wavelength', 'λ', 'lambda', 'custom', 'synchrotron'], 'wavelength 0.7 Å'],
  ka2: ['Radiation', ['kα2', 'ka2', 'alpha2', 'doublet'], 'no Kα2'],
  range: ['Pattern', ['range', '2θ', '2theta', 'angle', 'axes', 'zoom', 'from', 'to'], '2θ from 20 to 80'],
  step: ['Pattern', ['step', 'resolution', 'points'], 'step 0.01°'],
  axis: ['Pattern', ['axis', 'd', 'q', 'd-spacing', '2θ', 'units'], 'show d-spacing'],
  layout: ['Pattern', ['stacked', 'overlay', 'overlaid', 'layout', 'compare'], 'overlay the patterns'],
  peaks: ['Peaks', ['broadening', 'fwhm', 'width', 'caglioti', 'sharp', 'sharper', 'broad', 'broader', 'peaks'], 'sharper peaks: U 0.01, V −0.005, W 0.01'],
  crystallite: ['Peaks', ['crystallite', 'size', 'scherrer', 'nm', 'grain', 'strain'], 'crystallite size 20 nm'],
  threshold: ['Peaks', ['threshold', 'table', 'list', 'intensity', 'minimum'], 'list peaks above 1 %'],
  palette: ['Look', ['palette', 'colours', 'colors'], 'colour-blind palette'],
};
export const xrdTool = {
  spec(page) {
    const s = page.settings, root = page.container, sel = k => root.querySelector(`[data-k="${k}"]`);
    const actions = [
      { id: 'source', label: 'X-ray source', params: [{ name: 'source', type: 'enum', options: selectOptions(sel('source')) }] },
      { id: 'wavelength', label: 'Custom wavelength', params: [num('lambda', 'λ', { unit: 'Å', min: 0.05, max: 5 })] },
      { id: 'ka2', label: 'Kα2 line', params: [yes()] },
      { id: 'range', label: '2θ range', params: [num('min', 'from', { unit: '°', min: 0, max: 180 }), num('max', 'to', { unit: '°', min: 0, max: 180 })], check: range },
      { id: 'step', label: '2θ step', params: [num('step', 'step', { unit: '°', min: 0.001, max: 1 })] },
      { id: 'axis', label: 'Horizontal axis', params: [{ name: 'axis', type: 'enum', options: selectOptions(sel('axis')) }] },
      { id: 'layout', label: 'Layout', params: [{ name: 'layout', type: 'enum', options: selectOptions(sel('layout')) }] },
      { id: 'peaks', label: 'Peak width (Caglioti U, V, W)', params: [opt(num('U', 'U')), opt(num('V', 'V')), opt(num('W', 'W'))] },
      { id: 'crystallite', label: 'Crystallite size and strain', params: [opt(num('size', 'size', { unit: 'nm', min: 1, max: 10000 })), opt(num('strain', 'strain', { unit: '%', min: 0, max: 10 }))] },
      { id: 'threshold', label: 'Peak table threshold', params: [num('value', 'minimum intensity', { unit: '%', min: 0, max: 100 })] },
      { id: 'palette', label: 'Colour palette', params: [{ name: 'palette', type: 'enum', options: selectOptions(sel('palette')) }] },
    ].filter(a => a.params.every(p => p.type !== 'enum' || p.options.length));
    const cur = { source: { source: s.source }, wavelength: { lambda: s.customLambda }, ka2: { on: s.ka2 }, range: { min: s.min, max: s.max }, step: { step: s.step }, axis: { axis: s.axis }, layout: { layout: s.layout }, peaks: { U: s.U, V: s.V, W: s.W }, crystallite: { size: s.size === '' ? undefined : Number(s.size), strain: s.strain }, threshold: { value: s.threshold }, palette: { palette: s.palette } };
    return { actions: finish(actions, XRD_META, cur), state: { structures: page.items.map(i => i.name), settings: { source: s.source, min: s.min, max: s.max, axis: s.axis, layout: s.layout } } };
  },
  apply(page, changes) {
    const k = key => `[data-k="${key}"]`;
    return applyToControls(page.container, {
      source: a => [[k('source'), a.source]], wavelength: a => [[k('source'), 'custom'], [k('customLambda'), a.lambda]], ka2: a => [[k('ka2'), a.on]],
      range: a => [[k('min'), a.min], [k('max'), a.max]], step: a => [[k('step'), a.step]], axis: a => [[k('axis'), a.axis]], layout: a => [[k('layout'), a.layout]],
      peaks: a => ['U', 'V', 'W'].filter(x => a[x] !== undefined).map(x => [k(x), a[x]]),
      crystallite: a => [...(a.size !== undefined ? [[k('size'), a.size]] : []), ...(a.strain !== undefined ? [[k('strain'), a.strain]] : [])],
      threshold: a => [[k('threshold'), a.value]], palette: a => [[k('palette'), a.palette]],
    }, changes);
  },
};
