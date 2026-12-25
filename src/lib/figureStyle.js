// ─────────────────────────────────────────────────────────────────────────────
// Shared figure style: one font list for every plotting tool (Free Energy, DOS
// Plotter, PDOS Analyzer, Structure Image Studio), so figures from different
// tools look like they belong in the same paper. Colour palettes are shared
// through figurePalettes.js.
// ─────────────────────────────────────────────────────────────────────────────

export const DEFAULT_FIGURE_FONT = 'Arial';

/** name: what is stored in settings; stack: CSS/canvas font list; pdf: standard PDF font used in vector PDF export. */
export const FIGURE_FONTS = [
  { name: 'Arial', label: 'Arial / Helvetica', stack: "Arial, Helvetica, 'Liberation Sans', sans-serif", pdf: 'Helvetica' },
  { name: 'Times New Roman', label: 'Times New Roman', stack: "'Times New Roman', Times, 'Liberation Serif', serif", pdf: 'Times' },
  { name: 'Bookman Old Style', label: 'Bookman Old Style', stack: "'Bookman Old Style', Bookman, 'URW Bookman', 'URW Bookman L', Georgia, serif", pdf: 'Times' },
  { name: 'Calibri', label: 'Calibri', stack: "Calibri, Carlito, 'Segoe UI', Arial, sans-serif", pdf: 'Helvetica' },
  { name: 'Inter', label: 'Inter', stack: "Inter, 'Helvetica Neue', Arial, sans-serif", pdf: 'Helvetica' },
];

const byName = new Map(FIGURE_FONTS.map(f => [f.name.toLowerCase(), f]));
// Older settings used these names; keep them working
const ALIASES = { helvetica: 'Arial', arial: 'Arial', times: 'Times New Roman', georgia: 'Times New Roman', bookman: 'Bookman Old Style', 'space grotesk': 'Inter', 'jetbrains mono': 'Arial', 'courier new': 'Arial' };

/** The shared font entry for a stored family name (falls back to Arial). */
export function figureFont(name) {
  const key = String(name || '').toLowerCase();
  return byName.get(key) || byName.get((ALIASES[key] || '').toLowerCase()) || byName.get('arial');
}

/** Font list to use in canvas `ctx.font` or CSS for a stored family name. Unknown names are kept first. */
export function figureFontStack(name) {
  const known = byName.get(String(name || '').toLowerCase());
  if (known) return known.stack;
  const fallback = figureFont(name);
  return name ? `"${String(name).replace(/"/g, '')}", ${fallback.stack}` : fallback.stack;
}

/** <option> list for a font menu; an older custom value is kept at the end so nothing is lost. */
export function figureFontOptions(current = DEFAULT_FIGURE_FONT) {
  const cur = String(current || DEFAULT_FIGURE_FONT);
  const opts = FIGURE_FONTS.map(f => `<option value="${f.name}" style="font-family:${f.stack.replace(/"/g, "'")}" ${f.name.toLowerCase() === cur.toLowerCase() ? 'selected' : ''}>${f.label}</option>`);
  if (!byName.has(cur.toLowerCase())) opts.push(`<option value="${cur.replace(/"/g, '&quot;')}" selected>${cur.replace(/</g, '&lt;')} (older choice)</option>`);
  return opts.join('');
}

/** Standard PDF base font for a family, weight and style (used by the vector PDF writer). */
export function pdfFontName(name, bold = false, italic = false) {
  const base = figureFont(name).pdf;
  if (base === 'Times') return bold && italic ? 'Times-BoldItalic' : bold ? 'Times-Bold' : italic ? 'Times-Italic' : 'Times-Roman';
  return bold && italic ? 'Helvetica-BoldOblique' : bold ? 'Helvetica-Bold' : italic ? 'Helvetica-Oblique' : 'Helvetica';
}
