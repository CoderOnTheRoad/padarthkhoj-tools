import { paletteMap } from './figurePalettes.js';
import { channelSpin, isSmoothing, isTotalChannel, smoothCached, totalCurve } from './dosAnalysis.js';
import { defaultDosAnalysisSettings, pickDosAnalysisSettings } from './dosWindowControls.js';

// Shared palettes (figurePalettes.js); old names such as 'vivid' and
// 'monochrome' still resolve so saved templates keep working.
export const DOS_PALETTES = Object.freeze(paletteMap());

/**
 * `#` header lines written by the PDOS Analyzer (and any tool that follows the same form):
 *   # key: value              → meta[key] = value
 *   # label <column>: <text>  → labels[column] = text (legend text for that column)
 * Lines without "key: value" are ignored. Returns { meta, labels }.
 */
export function parseExportHeader(text) {
  const meta = {}, labels = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (!line.startsWith('#')) break;                      // the header is the block of # lines on top
    const body = line.replace(/^#+\s*/, '');
    const label = /^label\s+(\S+)\s*:\s*(.*)$/i.exec(body);
    if (label) { labels[label[1]] = label[2].trim(); continue; }
    const kv = /^([^:]{1,60}):\s*(.*)$/.exec(body);
    if (kv) meta[kv[1].trim()] = kv[2].trim();
  }
  return { meta, labels };
}

export function parseDosCsv(text, filename = 'dos.csv') {
  const { meta, labels } = parseExportHeader(text);
  const lines = String(text).split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  if (lines.length < 2) throw new Error(`${filename} does not contain a header and numerical data`);
  const delimiter = lines[0].includes(',') ? ',' : lines[0].includes('\t') ? '\t' : null;
  const split = line => delimiter ? line.split(delimiter).map(value => value.trim()) : line.split(/\s+/);
  const headers = split(lines[0]);
  if (headers.length < 2) throw new Error(`${filename} needs an energy column and at least one DOS channel`);
  const normalized = headers.map(header => header.toLowerCase().replace(/[\s-]+/g, '_'));
  const energyIndex = normalized.findIndex(header => ['energy_ev', 'energy', 'e_ev', 'e'].includes(header));
  if (energyIndex < 0) throw new Error(`${filename} has no recognizable energy column`);
  if (new Set(headers).size !== headers.length) throw new Error(`${filename} contains duplicate column names`);
  const rows = lines.slice(1).map((line, rowIndex) => {
    const parts = split(line);
    if (parts.length !== headers.length) throw new Error(`${filename}, row ${rowIndex + 2}: expected ${headers.length} columns`);
    const values = parts.map(Number);
    if (values.some(value => !Number.isFinite(value))) throw new Error(`${filename}, row ${rowIndex + 2}: non-numeric value`);
    return values;
  });
  const energy = rows.map(row => row[energyIndex]);
  for (let index = 1; index < energy.length; index += 1) {
    if (energy[index] <= energy[index - 1]) throw new Error(`${filename} energy values must be strictly increasing`);
  }
  const channels = {};
  headers.forEach((header, index) => {
    if (index !== energyIndex) channels[header] = rows.map(row => row[index]);
  });
  const names = Object.keys(channels);
  const spinMode = names.some(name => /(?:^|_)up$/i.test(name)) && names.some(name => /(?:^|_)down$/i.test(name)) ? 'spin' : 'non-spin';
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    filename,
    name: (meta.title || filename.replace(/\.[^.]+$/, '')).slice(0, 80),
    energy,
    channels,
    spinMode,
    pointCount: energy.length,
    meta,
    labels: Object.fromEntries(Object.entries(labels).filter(([column]) => column in channels)),
  };
}

export function defaultDosStyle() {
  return {
    palette: 'scientific', lineWidth: 2, fontSize: 12, titleSize: 16,
    axisTitleSize: 13, tickLabelSize: 11, legendTextSize: 11, axisTitleGap: 6,
    fontFamily: 'Arial', fontWeight: 'normal', fontStyle: 'normal',
    background: 'white', foreground: '#17202a', grid: true, minorGrid: false,
    mirrorSpinDown: true, showFermiLine: true, showZeroLine: true, showLegend: true,
    legendPosition: 'top-right', legendX: 72, legendY: 8,
    xLabel: 'E − E_F (eV)', yLabel: 'PDOS (states eV⁻¹)',
    xMin: '', xMax: '', yMin: '', yMax: '',
    xTickCount: 5, xMinorTickCount: 1, xShowMajorTicks: true, xShowMinorTicks: true,
    xTickDirection: 'out', xMajorTickLength: 6, xMinorTickLength: 3, xTickWidth: 1, xDecimals: 2,
    yTickCount: 5, yMinorTickCount: 1, yShowMajorTicks: true, yShowMinorTicks: true,
    yTickDirection: 'out', yMajorTickLength: 6, yMinorTickLength: 3, yTickWidth: 1, yDecimals: 2,
    widthIn: 6, heightIn: 4, dpi: 300, sizeUnit: 'in', lockRatio: false, previewFit: true,
    legendColumns: 1, legendFrame: false, legendMaxChars: 24, matchSpin: true,
    // reference lines and marks
    fermiPos: 0, fermiColor: '#e69f00', fermiWidth: 1, fermiDash: 'dashed', fermiLabel: '',
    refLines: [], regions: [], annotations: [],
    peaks: { enabled: false, from: -5, to: 5, count: 3, source: 'total', minGap: 0.3 },
    // axes and frame
    frame: 'box', mirrorTicks: false, axisWidth: 1, hideYValues: false, rotate: false,
    inset: { enabled: false, xMin: -1, xMax: 1, corner: 'top-left', size: 0.38 },
    // stacked layout
    stackGap: 0, panelLetters: true, letterStyle: '(a)',
    // Smoothing + integration window (display smoothing; integrals use raw data).
    ...defaultDosAnalysisSettings(),
  };
}

/**
 * Pixel plan of a PNG export. The figure is laid out at its true size in CSS pixels (96 per inch, as the
 * SVG export and the screen) and the canvas is scaled by dpi/96, so fonts, lines and ticks keep their size
 * at any DPI and the PNG matches the SVG.
 */
export function exportPixelPlan(style = {}) {
  const widthIn = Math.max(0.5, Number(style.widthIn) || 6), heightIn = Math.max(0.5, Number(style.heightIn) || 4);
  const dpi = Math.min(2400, Math.max(30, Number(style.dpi) || 300));
  return { cssWidth: widthIn * 96, cssHeight: heightIn * 96, pixelWidth: Math.round(widthIn * dpi), pixelHeight: Math.round(heightIn * dpi), scale: dpi / 96, dpi, widthIn, heightIn };
}

export function createDatasetView(dataset, paletteName = 'scientific') {
  const palette = DOS_PALETTES[paletteName] || DOS_PALETTES.scientific;
  return {
    ...dataset,
    selected: true,
    style: defaultDosStyle(),
    channelStyles: Object.fromEntries(Object.keys(dataset.channels).map((name, index) => [name, {
      visible: true, color: palette[index % palette.length], label: dataset.labels?.[name] || name, lineStyle: name.toLowerCase().endsWith('_down') ? 'dashed' : 'solid',
      fillEnabled: false, fillColor: null, fillOpacity: 0.3, fillRangeEnabled: false, fillXMin: '', fillXMax: '',
      width: null, scale: 1, offset: 0, opacity: 1, inLegend: true, z: 0,
    }])),
  };
}

export function getDosFillPoints(energy, values, rangeEnabled = false, requestedMin = '', requestedMax = '') {
  if (!energy.length || energy.length !== values.length) return [];
  let min = rangeEnabled && requestedMin !== '' ? Number(requestedMin) : -Infinity;
  let max = rangeEnabled && requestedMax !== '' ? Number(requestedMax) : Infinity;
  if (Number.isNaN(min) || Number.isNaN(max) || min >= max) return [];
  min = Math.max(min, energy[0]); max = Math.min(max, energy.at(-1));
  if (min > max) return [];
  const interpolate = x => {
    if (x <= energy[0]) return values[0];
    if (x >= energy.at(-1)) return values.at(-1);
    let upper = 1; while (energy[upper] < x) upper += 1;
    const ratio = (x - energy[upper - 1]) / (energy[upper] - energy[upper - 1]);
    return values[upper - 1] + ratio * (values[upper] - values[upper - 1]);
  };
  const points = [{ x: min, y: interpolate(min) }];
  for (let index = 0; index < energy.length; index += 1) if (energy[index] > min && energy[index] < max) points.push({ x: energy[index], y: values[index] });
  if (max > min) points.push({ x: max, y: interpolate(max) });
  return points;
}

export function serializeDosTemplate(name, style, channelPolicy = {}) {
  return JSON.stringify({
    format: 'padarthkhoj-dos-template', version: 1, name: String(name || 'DOS template'),
    style: { ...defaultDosStyle(), ...style }, channelPolicy,
  }, null, 2);
}

export function parseDosTemplate(text) {
  let value;
  try { value = JSON.parse(text); } catch { throw new Error('Template is not valid JSON'); }
  if (value?.format !== 'padarthkhoj-dos-template' || value.version !== 1 || !value.style) throw new Error('Unsupported DOS template file');
  return { ...value, style: { ...defaultDosStyle(), ...value.style } };
}

export function applyDosTemplate(dataset, template) {
  const palette = DOS_PALETTES[template.style.palette] || DOS_PALETTES.scientific;
  dataset.style = { ...dataset.style, ...template.style };
  Object.keys(dataset.channelStyles).forEach((name, index) => {
    const semantic = name.toLowerCase().endsWith('_down') ? 'down' : name.toLowerCase().endsWith('_up') ? 'up' : 'other';
    const policy = template.channelPolicy?.byName?.[name] || template.channelPolicy?.byIndex?.[index] || template.channelPolicy?.[semantic];
    dataset.channelStyles[name] = {
      ...dataset.channelStyles[name],
      color: policy?.color || palette[index % palette.length],
      lineStyle: policy?.lineStyle || (semantic === 'down' ? 'dashed' : 'solid'),
      ...(policy ? {
        fillEnabled: Boolean(policy.fillEnabled), fillColor: policy.fillColor || null,
        fillOpacity: Number.isFinite(Number(policy.fillOpacity)) ? Number(policy.fillOpacity) : 0.3,
        fillRangeEnabled: Boolean(policy.fillRangeEnabled), fillXMin: policy.fillXMin ?? '', fillXMax: policy.fillXMax ?? '',
      } : {}),
    };
  });
  return dataset;
}

/**
 * Visible curves of one figure panel, ready to draw: `values` is the displayed
 * (optionally broadened) curve, `raw` the unsmoothed data, both with the
 * spin-down mirroring applied. Broadening never changes the stored data.
 */
export function buildDosCurves(datasets, style) {
  const analysis = pickDosAnalysisSettings(style); const curves = [];
  datasets.forEach(dataset => Object.entries(dataset.channels).forEach(([name, data]) => {
    const channelStyle = dataset.channelStyles[name]; if (!channelStyle?.visible) return;
    const down = name.toLowerCase().endsWith('_down');
    const sign = style.mirrorSpinDown && down ? -1 : 1;
    // One spin convention for every file: spin-down stored as negative numbers is drawn like positive ones.
    const conv = down && style.matchSpin !== false ? v => Math.abs(v) : v => v;
    const smooth = smoothCached(dataset.energy, data, analysis);
    curves.push({ dataset, name, base: channelSpin(name).base, isTotal: isTotalChannel(name), style: channelStyle, raw: data.map(value => sign * conv(value)), values: smooth.map(value => sign * conv(value)), smoothed: isSmoothing(analysis) });
  }));
  // A dashed total (sum of channels) so "shade the total" works for data without a total channel.
  if (analysis.intEnabled && analysis.shadeTarget === 'total') datasets.forEach(dataset => {
    if (curves.some(curve => curve.dataset === dataset && curve.isTotal)) return;
    const total = totalCurve(dataset.energy, dataset.channels); const colour = style.background === 'dark' ? '#e8eef5' : (style.foreground || '#17202a');
    const parts = total.up ? [['total_up', total.up, 1], ['total_down', total.down, style.mirrorSpinDown ? -1 : 1]] : [['total', total.values, 1]];
    parts.forEach(([name, data, sign]) => curves.push({ dataset, name, base: 'total', isTotal: true, synthetic: true, style: { visible: true, color: colour, label: name === 'total_down' ? 'total (sum) ↓' : name === 'total_up' ? 'total (sum) ↑' : 'total (sum)', lineStyle: 'dashed' }, raw: data.map(v => sign * v), values: smoothCached(dataset.energy, data, analysis).map(v => sign * v), smoothed: isSmoothing(analysis) }));
  });
  return curves;
}

// ── Overlay figure and canvas size ───────────────────────────────────────────
// The overlay is one plot with its own style; datasets only bring their curves. Per-dataset overlay
// settings (channels, shift, scale, offset …) live in overlay.members[datasetId] and never change the dataset.

export const DASH_CYCLE = ['solid', 'dashed', 'dotted', 'dashdot'];
/** Style keys shared by every panel of a multipanel figure (the rest — axes, ticks, legend — stay per panel). */
export const FIGURE_KEYS = ['fontFamily', 'fontWeight', 'fontStyle', 'fontSize', 'titleSize', 'axisTitleSize', 'axisTitleGap', 'tickLabelSize', 'legendTextSize', 'background', 'lineWidth', 'widthIn', 'heightIn', 'dpi', 'sizeUnit', 'lockRatio', 'previewFit', 'stackGap', 'panelLetters', 'letterStyle', 'rotate', 'frame', 'axisWidth', 'mirrorTicks'];
export const SIZE_PRESETS = [
  { id: 'single33', label: 'Single column (3.3 in)', widthIn: 3.3 },
  { id: 'single', label: 'Single column (8.3 cm)', widthIn: 8.3 / 2.54 },
  { id: 'onehalf', label: '1.5 column (12 cm)', widthIn: 12 / 2.54 },
  { id: 'double', label: 'Double column (17.4 cm)', widthIn: 17.4 / 2.54 },
  { id: 'double7', label: 'Double column (7 in)', widthIn: 7 },
  { id: 'slide', label: 'Slide (10 in)', widthIn: 10 },
];
export const RATIO_PRESETS = [{ id: '4:3', r: 4 / 3 }, { id: '3:2', r: 3 / 2 }, { id: '16:9', r: 16 / 9 }, { id: '1:1', r: 1 }, { id: '3:4', r: 3 / 4 }];

/** Inches → shown unit (in, cm, or px at the export DPI) and back. */
export function toSizeUnit(inches, unit, dpi = 300) { return unit === 'cm' ? inches * 2.54 : unit === 'px' ? inches * dpi : inches; }
export function fromSizeUnit(value, unit, dpi = 300) { const v = Number(value); return unit === 'cm' ? v / 2.54 : unit === 'px' ? v / (Number(dpi) || 300) : v; }

export function defaultOverlay() {
  return {
    style: null, title: 'DOS comparison', colourBy: 'own', shortNames: true, legendGroup: false, stackStep: 0,
    order: [], members: {}, diff: { enabled: false, a: '', b: '', channel: '', colour: '#111111', fill: false, posColour: '#d55e00', negColour: '#0072b2' },
  };
}
export function defaultMember() { return { channels: null, shift: 0, scale: 1, normalise: 'none', atoms: 1, fillOpacity: null, legendName: '' }; }

/** Split a name into word tokens, keeping the separators, e.g. "2NCB_Fe_d.csv" → ["2NCB","_","Fe","_","d"]. */
function tokens(name) { return String(name).replace(/\.(csv|txt)$/i, '').split(/([_\s.\-·]+)/).filter(t => t !== ''); }

/** Legend names without the words every dataset name shares (start and end), e.g. 2NCB_Fe_atom29_d_pdos / …_pd_pdos → d / pd. */
export function shortDatasetNames(names) {
  if (names.length < 2) return names.map(n => String(n));
  const lists = names.map(tokens);
  let start = 0, end = 0;
  const minLen = Math.min(...lists.map(l => l.length));
  while (start < minLen && lists.every(l => l[start] === lists[0][start])) start += 1;
  while (end < minLen - start && lists.every(l => l[l.length - 1 - end] === lists[0][lists[0].length - 1 - end])) end += 1;
  return lists.map((l, i) => {
    const mid = l.slice(start, l.length - end).join('').replace(/^[_\s.\-·]+|[_\s.\-·]+$/g, '');
    return mid || String(names[i]);
  });
}

/**
 * Shorten a long legend name in the middle, keeping its start and its (usually distinguishing) end:
 * "2NCB_Fe_atom29_d_pdos_long_name" (max 16) → "2NCB_Fe…ong_name". max 0 / empty = no shortening.
 */
export function clipName(name, max) {
  const s = String(name ?? ''), n = Math.floor(Number(max) || 0);
  if (n <= 0 || s.length <= n) return s;
  if (n < 5) return `${s.slice(0, Math.max(1, n - 1))}…`;
  const tail = Math.ceil((n - 1) / 2), head = n - 1 - tail;
  return `${s.slice(0, head)}…${s.slice(s.length - tail)}`;
}

/** A dataset as drawn in the overlay: chosen channels, energy shift, normalisation and scale (a new object; the dataset is untouched). */
export function overlayDataset(dataset, member = defaultMember()) {
  const m = { ...defaultMember(), ...member };
  const names = Object.keys(dataset.channels).filter(name => (m.channels ? m.channels.includes(name) : dataset.channelStyles?.[name]?.visible !== false));
  let factor = Number(m.scale) || 1;
  if (m.normalise === 'atoms') factor /= Math.max(1, Number(m.atoms) || 1);
  if (m.normalise === 'peak') {
    const peak = Math.max(0, ...names.flatMap(name => dataset.channels[name].map(Math.abs)));
    if (peak > 0) factor /= peak;
  }
  const shift = Number(m.shift) || 0;
  const channels = Object.fromEntries(names.map(name => [name, factor === 1 ? dataset.channels[name] : dataset.channels[name].map(v => v * factor)]));
  const channelStyles = Object.fromEntries(names.map(name => [name, { ...dataset.channelStyles[name], visible: true }]));
  return { ...dataset, energy: shift ? dataset.energy.map(e => e + shift) : dataset.energy, channels, channelStyles, overlayFactor: factor, overlayShift: shift };
}

/** A − B on A's energy points inside B's range (B linearly interpolated). */
export function datasetDifference(eA, vA, eB, vB) {
  const energy = [], values = [];
  if (!eB.length) return { energy, values };
  let j = 0;
  for (let i = 0; i < eA.length; i += 1) {
    const x = eA[i]; if (x < eB[0] || x > eB.at(-1)) continue;
    while (j < eB.length - 2 && eB[j + 1] < x) j += 1;
    const x0 = eB[j], x1 = eB[j + 1] ?? x0, t = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
    const b = x === x0 ? vB[j] : x === x1 ? vB[j + 1] : vB[j] + t * (vB[j + 1] - vB[j]);   // exact on shared grid points
    energy.push(x); values.push(vA[i] - b);
  }
  return { energy, values };
}

/** Colour and dash of a curve in the overlay: own (as in the dataset), by dataset (dash = orbital) or by orbital (dash = dataset). */
export function overlayLook(colourBy, { palette, datasetIndex, orbitalIndex, own }) {
  if (colourBy === 'dataset') return { color: palette[datasetIndex % palette.length], lineStyle: DASH_CYCLE[orbitalIndex % DASH_CYCLE.length] };
  if (colourBy === 'orbital') return { color: palette[orbitalIndex % palette.length], lineStyle: DASH_CYCLE[datasetIndex % DASH_CYCLE.length] };
  return { color: own.color, lineStyle: own.lineStyle };
}

/** Panel letter k (0-based) in a style: (a), a), a, A, (A). */
export function panelLetter(k, form = '(a)') {
  const c = String.fromCharCode(97 + (k % 26)), C = c.toUpperCase();
  return { '(a)': `(${c})`, 'a)': `${c})`, a: c, A: C, '(A)': `(${C})` }[form] || `(${c})`;
}

/** The curves exactly as drawn, as CSV: one energy column + one value column per curve (each curve may have its own energies). */
export function plottedCurvesCsv(curves, { title = '', notes = [] } = {}) {
  const lines = ['# padarthkhoj: dos-plotted v1', title ? `# title: ${title}` : null, '# values as drawn: after shift, scale, normalising, offset, mirroring and smoothing', ...notes.map(n => `# ${String(n).replace(/\n/g, ' ')}`)].filter(Boolean);
  const names = curves.map((c, i) => String(c.legendPlain || c.name || `curve${i + 1}`).replace(/[",\n]/g, ' ').trim());
  lines.push(names.flatMap(n => [`E (${n})`, n]).join(','));
  const rows = Math.max(0, ...curves.map(c => c.energy.length));
  for (let r = 0; r < rows; r += 1) lines.push(curves.flatMap(c => (r < c.energy.length ? [c.energy[r], c.values[r]] : ['', ''])).join(','));
  return `${lines.join('\n')}\n`;
}
