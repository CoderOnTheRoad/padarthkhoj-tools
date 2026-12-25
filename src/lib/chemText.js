// ─────────────────────────────────────────────────────────────────────────────
// Chemical text for figures: "CO2 + *" → CO₂ + *, "*C2H4" → *C₂H₄, "H+ + e-" → H⁺ + e⁻.
// Works on a canvas context and on the vector (SVG/PDF) context, which share the
// same API (font, fillText, measureText).
//
//   Automatic rules (chem = true):
//     • digits right after a letter, ) or ] are subscripts (CO2, Fe(OH)2), but a number that starts
//       a word stays normal (2H2O → 2H₂O, "step 2")
//     • + or − right after a letter, digit or ) and followed by a space, the end, or another sign is a
//       charge and goes up (H+, e-, SO4 2- written as SO4^{2-})
//   Explicit marks (always): _x or _{xy} subscript, ^x or ^{xy} superscript, \_ \^ for literal _ ^
// ─────────────────────────────────────────────────────────────────────────────

const SUB = 'sub', SUP = 'sup';

/** Split text into runs [{ text, shift: '' | 'sub' | 'sup' }]. */
export function chemRuns(text, { chem = true } = {}) {
  const s = String(text ?? '');
  const runs = [];
  Object.defineProperties(runs, { source: { value: s }, chem: { value: chem } });   // for drawing with the LaTeX engine
  const push = (t, shift = '') => {
    if (!t) return;
    const last = runs[runs.length - 1];
    if (last && last.shift === shift) last.text += t; else runs.push({ text: t, shift });
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], prev = s[i - 1] ?? '', next = s[i + 1] ?? '';
    if (ch === '\\' && (next === '_' || next === '^')) { push(next); i++; continue; }
    if (ch === '_' || ch === '^') {
      const shift = ch === '_' ? SUB : SUP;
      if (next === '{') {
        const end = s.indexOf('}', i + 2);
        if (end > i) { push(s.slice(i + 2, end), shift); i = end; continue; }
      } else if (next) { push(next, shift); i++; continue; }
      push(ch); continue;
    }
    if (chem && /\d/.test(ch) && /[A-Za-z)\]]/.test(prev)) {
      let j = i; while (j < s.length && /\d/.test(s[j])) j++;
      push(s.slice(i, j), SUB); i = j - 1; continue;
    }
    if (chem && (ch === '+' || ch === '-' || ch === '−') && /[A-Za-z0-9)\]]/.test(prev) && (next === '' || /[\s+\-−,;)]/.test(next))) {
      push(ch === '-' ? '−' : ch, SUP); continue;
    }
    push(ch);
  }
  return runs;
}

/** Plain text with the marks removed (for tooltips, file names and accessibility). */
export function chemPlain(text, opts) { return chemRuns(text, opts).map(r => r.text).join(''); }

// Drawing goes through the shared LaTeX-style engine (texText.js): chemistry rules plus every LaTeX command,
// nested and stacked scripts. Simple labels are drawn exactly as before.
import { texLayout, drawTex } from './texText.js';

/** The plotter's font function with italic / bold / family changes for a run. */
const fontOfFn = font => (size, st) => {
  let f = font(size);
  if (st.fam === 'tt') f = f.replace(/[\d.]+px\s+.*$/, m => `${m.split('px')[0]}px "Courier New", monospace`);
  else if (st.fam === 'sf') f = f.replace(/[\d.]+px\s+.*$/, m => `${m.split('px')[0]}px Arial, Helvetica, sans-serif`);
  if (st.bf) f = `bold ${f.replace(/^(italic\s+)?(normal|bold|bolder|lighter|[1-9]00)\s+/, '$1')}`;
  if (st.it && !/^italic\s/.test(f)) f = `italic ${f}`;
  return f;
};
const sourceOf = (runs, text) => (runs && runs.source !== undefined ? runs.source : runs ? runs.map(r => (r.shift === SUB ? `_{${r.text}}` : r.shift === SUP ? `^{${r.text}}` : r.text)).join('') : text);

/**
 * Measure rich text. `font(sizePx)` returns a CSS font string for a size. Returns { width, ascent, descent } in pixels.
 */
export function measureChem(ctx, runs, sizePx, font) {
  const chem = runs?.chem !== false, L = texLayout(ctx, sourceOf(runs), { size: sizePx, mode: 'alphabetic', fontOf: fontOfFn(font), chem: chem && runs?.source !== undefined, bare: true, stars: false });
  const box = L.lines[0]?.box || { up: 0, down: 0 };
  const hasSub = runs.some?.(r => r.shift === SUB), hasSup = runs.some?.(r => r.shift === SUP);
  return { width: L.w, ascent: Math.max(sizePx * (hasSup ? 0.95 : 0.75), box.up), descent: Math.max(sizePx * (hasSub ? 0.42 : 0.22), box.down + (L.lines.length - 1) * L.lineH) };
}

/** align: 'left' | 'center' | 'right'; baseline: 'alphabetic' | 'middle' | 'top' | 'bottom'. */
export function drawChem(ctx, text, x, y, { sizePx, font, align = 'left', baseline = 'alphabetic', chem = true, runs = null, halo = null } = {}) {
  const rs = runs || chemRuns(text, { chem });
  const m = measureChem(ctx, rs, sizePx, font);
  const by = baseline === 'middle' ? y + sizePx * 0.35 : baseline === 'top' ? y + m.ascent : baseline === 'bottom' ? y - m.descent : y;
  const src = sourceOf(rs, text), useChem = rs.source !== undefined ? rs.chem !== false : false;
  const L = texLayout(ctx, src, { size: sizePx, mode: 'alphabetic', fontOf: fontOfFn(font), chem: useChem, bare: true, stars: false });
  ctx.save();
  drawTex(ctx, src, x, by, { layout: L, align, mode: 'alphabetic', halo, color: ctx.fillStyle });
  ctx.restore();
  return m;
}
