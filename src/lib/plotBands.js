// Shaded bands shared by the Free Energy plotter (stripes behind states) and the Data Plotter (shade groups):
// solid or gradient fill, direction, reach, colours A/B or by category, opacity and per-group overrides.

/** Layers used to draw a fading band. */
export const GRADIENT_STEPS = 48;

/**
 * One band, solid or fading linearly to nothing at `reach` % of its length. The fade is built from layers that all
 * start at the strong edge, with opacities solved so the stack composites to the linear ramp. No two layers share an
 * inner edge, so there are no seams, and it looks the same on screen, in PNG, SVG and PDF.
 * st: { fill: 'solid' | 'gradient', dir: 'up' | 'down' | 'left' | 'right' (towards the faint end), reach: 5…100 }
 */
export function fillBand(ctx, x, y, w, h, color, st = {}) {
  ctx.fillStyle = color;
  if (st.fill !== 'gradient') { ctx.fillRect(x, y, w, h); return; }
  const dir = st.dir || 'up', vertical = dir === 'up' || dir === 'down', len = vertical ? h : w;
  const N = GRADIENT_STEPS, reach = len * Math.min(1, Math.max(0.05, (Number(st.reach) || 100) / 100));
  const t = k => (k > N ? 0 : 1 - (k - 0.5) / N);            // wanted opacity in slice k (1 = next to the strong edge)
  const base = ctx.globalAlpha;
  for (let k = N; k >= 1; k--) {
    const a = 1 - (1 - t(k)) / (1 - t(k + 1));                // layer k reaches from the strong edge to slice k
    const depth = reach * k / N;
    ctx.globalAlpha = base * a;
    if (dir === 'down') ctx.fillRect(x, y, w, depth);         // strong at the top, fading downward
    else if (dir === 'up') ctx.fillRect(x, y + h - depth, w, depth);   // strong at the bottom, fading upward
    else if (dir === 'right') ctx.fillRect(x, y, depth, h);   // strong at the left
    else ctx.fillRect(x + w - depth, y, depth, h);            // strong at the right
  }
  ctx.globalAlpha = base;
}

/** "Fe=#eda100; Cu=hide" → { Fe: { color: '#eda100' }, Cu: { hidden: true } } (also one per line). */
export function parseBandOverrides(text) {
  const out = {};
  String(text || '').split(/[;\n]/).forEach(part => {
    const m = part.match(/^\s*(.+?)\s*=\s*(.+?)\s*$/); if (!m) return;
    out[m[1]] = /^(hide|hidden|none|off)$/i.test(m[2]) ? { hidden: true } : { color: m[2] };
  });
  return out;
}

/** Ready-made looks for group shading (Data Plotter). Only these keys are set; the grouping column stays. */
export const BAND_PRESETS = Object.freeze({
  subtle: { label: 'Subtle grey (alternate)', spanMode: 'alternate', spanColor: '#eeeeec', spanColor2: '', spanAlpha: 1, spanFill: 'solid', spanWidth: 1 },
  fade: { label: 'Gradient fade (alternate)', spanMode: 'alternate', spanColor: '#dde4ee', spanColor2: '', spanAlpha: 1, spanFill: 'gradient', spanDir: 'up', spanReach: 100, spanWidth: 1 },
  category: { label: 'Category colours, fading', spanMode: 'category', spanAlpha: 0.16, spanFill: 'gradient', spanDir: 'up', spanReach: 80, spanWidth: 1 },
});

/**
 * Colour of band i (group key g), or null for no band. mode: 'alternate' (A, B, A, …; B empty = none),
 * 'all' (every band A) or 'category' (the group's category colour). Overrides win.
 */
export function bandColour(i, g, st, catColourOf, overrides = {}) {
  const own = overrides[g];
  if (own?.hidden) return null;
  if (own?.color) return own.color;
  const A = st.color || '#eeeeec';
  if (st.mode === 'category') return catColourOf(g);
  if (st.mode === 'all') return A;
  return i % 2 === 0 ? A : st.color2 || null;
}
