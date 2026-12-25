// ─────────────────────────────────────────────────────────────────────────────
// Shared colour palettes for every figure and every colour option in the app.
// The same names appear in PDOS Analyzer, DOS Plotter, Free Energy Diagram
// Studio and in the swatch pop-up of every colour picker.
// ─────────────────────────────────────────────────────────────────────────────

export const FIGURE_PALETTES = Object.freeze({
  scientific: { label: 'Scientific', colours: ['#1F77B4', '#D62728', '#2CA02C', '#FF7F0E', '#9467BD', '#8C564B', '#17BECF', '#E377C2'] },
  colorblind: { label: 'Colour-blind safe (Okabe–Ito)', colours: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#F0E442', '#000000'] },
  contrast: { label: 'High contrast', colours: ['#0057FF', '#FF2D2D', '#00B86B', '#9C27FF', '#FF8A00', '#00A6A6', '#E6007A', '#6B7B00'] },
  warmcool: { label: 'Warm / cool', colours: ['#2166AC', '#B2182B', '#67A9CF', '#EF8A62', '#053061', '#67001F', '#4393C3', '#D6604D'] },
  pastel: { label: 'Pastel', colours: ['#8DA0CB', '#FC8D62', '#66C2A5', '#E78AC3', '#A6D854', '#E5C494', '#FFD92F', '#B3B3B3'] },
  greyscale: { label: 'Greyscale (print)', colours: ['#111111', '#3B3B3B', '#626262', '#858585', '#A3A3A3', '#BDBDBD', '#D0D0D0', '#E2E2E2'] },
  viridis: { label: 'Viridis (sequential)', colours: ['#440154', '#46327E', '#365C8D', '#277F8E', '#1FA187', '#4AC16D', '#A0DA39', '#FDE725'] },
});

/** Older names kept so saved templates keep working. */
const ALIASES = { monochrome: 'greyscale' };
const LEGACY = { vivid: ['#246BFD', '#F04438', '#12B76A', '#7A5AF8', '#F79009', '#06AED4', '#EE46BC', '#667085'] };

export const PALETTE_NAMES = Object.freeze(Object.keys(FIGURE_PALETTES));
export const DEFAULT_PALETTE = 'scientific';

export function paletteName(name) {
  const key = ALIASES[name] || name;
  return FIGURE_PALETTES[key] || LEGACY[key] ? key : DEFAULT_PALETTE;
}

/** Colours of a palette (unknown names fall back to the default). */
export function paletteColours(name) {
  const key = paletteName(name);
  return [...(FIGURE_PALETTES[key]?.colours || LEGACY[key])];
}

export function paletteLabel(name) {
  return FIGURE_PALETTES[paletteName(name)]?.label || name;
}

/** <option> list for a palette <select>. */
export function paletteOptions(selected = DEFAULT_PALETTE) {
  const current = paletteName(selected);
  return PALETTE_NAMES.map(name => `<option value="${name}"${name === current ? ' selected' : ''}>${FIGURE_PALETTES[name].label}</option>`).join('');
}

/** Object of name → colours, for code that expects a plain map (incl. old names). */
export function paletteMap() {
  const map = Object.fromEntries(PALETTE_NAMES.map(name => [name, paletteColours(name)]));
  Object.keys(ALIASES).forEach(alias => { map[alias] = paletteColours(alias); });
  Object.keys(LEGACY).forEach(name => { map[name] = [...LEGACY[name]]; });
  return map;
}
