// ─────────────────────────────────────────────────────────────────────────────
// Pictures placed on figures (structure snapshots on free-energy diagrams):
// read an uploaded image as a PNG data URL and trim empty transparent margins.
// ─────────────────────────────────────────────────────────────────────────────

/** Bounding box of pixels with alpha above `threshold`, or null when the canvas is empty. */
export function opaqueBounds(canvas, threshold = 8) {
  const { width: w, height: h } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > threshold) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** A copy of the canvas cut to its visible content, with a small margin (fraction of the larger side). */
export function cropTransparent(canvas, margin = 0.03) {
  const b = opaqueBounds(canvas);
  if (!b) return canvas;
  const m = Math.round(Math.max(b.w, b.h) * margin);
  const x = Math.max(0, b.x - m), y = Math.max(0, b.y - m);
  const w = Math.min(canvas.width - x, b.w + 2 * m), h = Math.min(canvas.height - y, b.h + 2 * m);
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  out.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
  return out;
}

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('This file could not be read as an image.'));
  img.src = src;
});

/**
 * Read an image file (PNG, JPG, WebP, SVG) as a PNG data URL, at most `maxSide` pixels on its longer side.
 * SVG drawings are drawn at that size so they stay sharp in print.
 */
export async function imageFileToPng(file, { maxSide = 1600 } = {}) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    let w = img.naturalWidth || 800, h = img.naturalHeight || 800;
    const isSvg = /svg/i.test(file.type) || /\.svg$/i.test(file.name);
    const scale = isSvg ? maxSide / Math.max(w, h) : Math.min(1, maxSide / Math.max(w, h));
    w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}
