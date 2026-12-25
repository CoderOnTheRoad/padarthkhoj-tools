// Colour-vision simulation for figures (Machado, Oliveira & Fernandes 2009, severity 1.0, applied in linear RGB)
// and a check for colour pairs that people with red–green or blue–yellow colour blindness cannot tell apart.

export const CVD = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};
export const CVD_LABELS = { none: 'Normal colour vision', deuteranopia: 'Deuteranopia (red–green, most common)', protanopia: 'Protanopia (red–green)', tritanopia: 'Tritanopia (blue–yellow)', grey: 'Greyscale (black-and-white print)' };

const toLin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp = v => Math.min(1, Math.max(0, v));
export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map(c => c + c).join('') : m[1];
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
}
export const rgbToHex = rgb => `#${rgb.map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('')}`;

/** How a colour looks with a colour-vision deficiency (or in greyscale). type: keyof CVD | 'grey'. */
export function simulate(hex, type) {
  const rgb = hexToRgb(hex); if (!rgb) return hex;
  const lin = rgb.map(toLin);
  if (type === 'grey') { const y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]; return rgbToHex([y, y, y].map(toSrgb)); }
  const M = CVD[type]; if (!M) return rgbToHex(rgb);
  return rgbToHex(M.map(r => toSrgb(clamp(r[0] * lin[0] + r[1] * lin[1] + r[2] * lin[2]))));
}

/** CIELAB (D65) of an sRGB hex colour. */
export function lab(hex) {
  const [r, g, b] = (hexToRgb(hex) || [0, 0, 0]).map(toLin);
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047, Y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b, Z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
  const f = t => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
export const deltaE = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/**
 * Pairs of colours that are clearly different for normal vision (ΔE ≥ 20) but close for a colour-vision deficiency
 * (ΔE < 10). Returns [{ a, b, type, normal, seen }] (worst first).
 */
export function confusablePairs(colours, types = ['deuteranopia', 'protanopia', 'tritanopia']) {
  const list = [...new Set(colours.map(c => String(c || '').toLowerCase()).filter(c => hexToRgb(c)))], out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const normal = deltaE(list[i], list[j]); if (normal < 20) continue;
    for (const t of types) { const seen = deltaE(simulate(list[i], t), simulate(list[j], t)); if (seen < 10) { out.push({ a: list[i], b: list[j], type: t, normal: +normal.toFixed(1), seen: +seen.toFixed(1) }); break; } }
  }
  return out.sort((p, q) => p.seen - q.seen);
}

/** feColorMatrix values (4×5, row-major) for the on-screen preview filter. */
export function cvdFilterMatrix(type) {
  const M = CVD[type]; if (!M) return null;
  return [...M[0], 0, 0, ...M[1], 0, 0, ...M[2], 0, 0, 0, 0, 0, 1, 0].map(v => +v.toFixed(6)).join(' ');
}
