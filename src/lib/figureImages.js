// Pictures for the Figure Maker: read PNG / JPG / GIF / WebP / BMP / SVG / TIFF / PDF (first page) into an asset
// { name, mime, data (data URL), w, h } that the document keeps once and image objects point to.
// TIFF uses UTIF (MIT) and PDF uses pdf.js (Apache-2.0); both load only when such a file is opened.

export const PICTURE_ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.bmp,.svg,.tif,.tiff,.pdf,image/*,application/pdf';
const MAX_SIDE = 6000;          // larger pictures are scaled down to this many pixels on the long side
const MAX_AREA = 16e6;          // … and to at most 16 million pixels: Safari cannot make a bigger canvas (it comes out blank)
const PDF_DPI = 300;

const ext = name => (/\.([a-z0-9]+)$/i.exec(name || '')?.[1] || '').toLowerCase();
/** What kind of picture a file is: raster | svg | tiff | pdf | null. */
export function pictureKind(file) {
  const e = ext(file?.name), t = String(file?.type || '').toLowerCase();
  if (e === 'pdf' || t === 'application/pdf') return 'pdf';
  if (e === 'tif' || e === 'tiff' || t === 'image/tiff') return 'tiff';
  if (e === 'svg' || t === 'image/svg+xml') return 'svg';
  if (/^(png|jpe?g|gif|webp|bmp|avif)$/.test(e) || /^image\//.test(t)) return 'raster';
  return null;
}

const readAs = (file, how) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error(`Could not read “${file.name}”.`)); r[how](file); });
/** Load a data URL as an <img>; resolves with it once decoded. */
export function loadImage(src) {
  return new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = () => reject(new Error('The picture could not be decoded.')); im.src = src; });
}
/** Width and height an SVG asks for (width/height attributes, else the viewBox), in px. */
export function svgSize(text) {
  const head = /<svg\b[^>]*>/i.exec(text)?.[0] || '', attr = n => new RegExp(`\\b${n}\\s*=\\s*["']([^"']+)["']`, 'i').exec(head)?.[1];
  const unit = v => { const m = /^\s*([\d.]+)\s*(px|pt|mm|cm|in)?\s*$/i.exec(v || ''); if (!m) return null; const f = { px: 1, pt: 96 / 72, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[(m[2] || 'px').toLowerCase()]; return +m[1] * f; };
  const vb = (attr('viewBox') || '').split(/[\s,]+/).map(Number);
  let w = unit(attr('width')), h = unit(attr('height'));
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) { if (!w && !h) { w = vb[2]; h = vb[3]; } else if (!h) h = w * vb[3] / vb[2]; else if (!w) w = h * vb[2] / vb[3]; }
  return { w: Math.round(w || 300), h: Math.round(h || 150) };
}
/** A canvas scaled down so its long side is at most MAX_SIDE. */
export const shrinkFactor = (w, h) => Math.min(1, MAX_SIDE / Math.max(w, h), Math.sqrt(MAX_AREA / (w * h)));
function limit(canvas) {
  const s = shrinkFactor(canvas.width, canvas.height); if (s >= 1) return canvas;
  const c = document.createElement('canvas'); c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, c.width, c.height); return c;
}
const toCanvas = (im, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h); return c; };

/** SVG text → asset (stays vector). Also gives its natural size in cm (sizeCm) from its width/height or viewBox. */
export async function pictureFromSvg(name, text) {
  const size = svgSize(text);
  // give it an explicit, generous size so every browser draws the whole drawing sharply (an SVG with only a viewBox
  // is otherwise drawn at 300 × 150 px and cropped)
  const f = Math.max(1, 2000 / Math.max(size.w, size.h)), w = Math.round(size.w * f), h = Math.round(size.h * f);
  const sized = text.replace(/<svg\b([^>]*)>/i, (m, attrs) => `<svg${attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '')} width="${w}" height="${h}"${/viewBox/i.test(attrs) ? '' : ` viewBox="0 0 ${size.w} ${size.h}"`}>`);
  const data = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(sized)))}`;
  await loadImage(data);                                   // fails early on a broken SVG
  return { name, mime: 'image/svg+xml', data, w, h, sizeCm: { w: size.w * 2.54 / 96, h: size.h * 2.54 / 96 } };
}
/** A raster data URL → asset (scaled down past MAX_SIDE). */
export async function pictureFromDataUrl(name, data, mime = 'image/png') {
  const im = await loadImage(data);
  const w = im.naturalWidth, h = im.naturalHeight;
  const s = shrinkFactor(w, h);
  if (s < 1) {   // draw straight into the smaller canvas: a full-size canvas of a huge picture fails in Safari
    const c = toCanvas(im, Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))), out = c.toDataURL('image/png');
    if (!out || out.length < 100) throw new Error(`“${name}” (${w} × ${h} px) is too large for this browser to read. Save it smaller (e.g. 4000 px wide) and try again.`);
    return { name, mime: 'image/png', data: out, w: c.width, h: c.height, shrunkFrom: [w, h] };
  }
  return { name, mime: mime || 'image/png', data, w, h };
}
/** Read one picture file into an asset. */
export async function readPicture(file) {
  const kind = pictureKind(file), name = file.name || 'picture';
  if (!kind) throw new Error(`“${name}” is not a picture this tool can open (PNG, JPG, GIF, WebP, BMP, SVG, TIFF or PDF).`);
  if (kind === 'svg') return pictureFromSvg(name, await readAs(file, 'readAsText'));
  if (kind === 'raster') return pictureFromDataUrl(name, await readAs(file, 'readAsDataURL'), file.type);
  if (kind === 'tiff') return readTiff(name, await readAs(file, 'readAsArrayBuffer'));
  return readPdf(name, await readAs(file, 'readAsArrayBuffer'));
}

/** The first image of a TIFF (8/16-bit, grey or colour, any common compression) as a PNG asset. */
export async function readTiff(name, buffer) {
  const UTIF = (await import('utif')).default || await import('utif');
  const ifds = UTIF.decode(buffer);
  const page = ifds.find(d => d.t256 && d.t257) || ifds[0];
  if (!page) throw new Error(`“${name}” has no image in it.`);
  UTIF.decodeImage(buffer, page, ifds);
  const rgba = UTIF.toRGBA8(page), w = page.width, h = page.height;
  if (!w || !h || !rgba?.length) throw new Error(`“${name}” uses a TIFF layout that cannot be read.`);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, w * h * 4), w, h), 0, 0);
  const out = limit(c);
  return { name, mime: 'image/png', data: out.toDataURL('image/png'), w: out.width, h: out.height };
}

/** The first page of a PDF, drawn at 300 dpi (at most MAX_SIDE px), as a PNG asset. */
export async function readPdf(name, buffer) {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false }).promise;
  try {
    const page = await doc.getPage(1), base = page.getViewport({ scale: 1 });
    const scale = Math.min(PDF_DPI / 72, MAX_SIDE / Math.max(base.width, base.height), Math.sqrt(MAX_AREA / (base.width * base.height))), vp = page.getViewport({ scale });
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    const g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, canvas: c, viewport: vp }).promise;
    return { name: `${name}${doc.numPages > 1 ? ' (page 1)' : ''}`, mime: 'image/png', data: c.toDataURL('image/png'), w: c.width, h: c.height, pages: doc.numPages };
  } finally { doc.destroy?.(); }
}

/** A picture pasted from the clipboard (ClipboardEvent), or null. */
export function clipboardPictures(event) {
  return [...(event.clipboardData?.items || [])].filter(it => it.kind === 'file' && /^image\//.test(it.type)).map(it => it.getAsFile()).filter(Boolean);
}
