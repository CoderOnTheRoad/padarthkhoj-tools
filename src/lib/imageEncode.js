// ─────────────────────────────────────────────────────────────────────────────
// Image files for journal figures: PNG and JPEG with the resolution (DPI)
// written into the file, and baseline TIFF (RGB or RGBA, uncompressed or LZW).
// Journals check the DPI field, so a 3150-px-wide PNG saved at 600 dpi opens in
// Word/Illustrator/Photoshop at exactly 13.3 cm.
// ─────────────────────────────────────────────────────────────────────────────

// ── CRC32 (PNG chunks) ───────────────────────────────────────────────────────
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Insert (or replace) the pHYs chunk of a PNG so it carries `dpi`. */
export function pngWithDpi(png, dpi) {
  const src = png instanceof Uint8Array ? png : new Uint8Array(png);
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, ppm); view.setUint32(12, ppm); chunk[16] = 1; // unit: metre
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  // Walk chunks: keep everything except an existing pHYs; insert ours after IHDR.
  const parts = [src.subarray(0, 8)];
  let pos = 8, inserted = false;
  while (pos < src.length) {
    const len = new DataView(src.buffer, src.byteOffset + pos, 4).getUint32(0);
    const type = String.fromCharCode(...src.subarray(pos + 4, pos + 8));
    const end = pos + 12 + len;
    if (type !== 'pHYs') parts.push(src.subarray(pos, end));
    if (type === 'IHDR' && !inserted) { parts.push(chunk); inserted = true; }
    pos = end;
  }
  return concat(parts);
}

/** Read the DPI stored in a PNG (null if none). */
export function pngDpi(png) {
  const src = png instanceof Uint8Array ? png : new Uint8Array(png);
  let pos = 8;
  while (pos < src.length) {
    const dv = new DataView(src.buffer, src.byteOffset + pos);
    const len = dv.getUint32(0), type = String.fromCharCode(...src.subarray(pos + 4, pos + 8));
    if (type === 'pHYs' && src[pos + 16] === 1) return dv.getUint32(8) * 0.0254;
    pos += 12 + len;
  }
  return null;
}

/** Set the JFIF density of a baseline JPEG (adds a JFIF header if missing). */
export function jpegWithDpi(jpeg, dpi) {
  const src = jpeg instanceof Uint8Array ? jpeg : new Uint8Array(jpeg);
  const d = Math.max(1, Math.min(65535, Math.round(dpi)));
  if (src[2] === 0xff && src[3] === 0xe0 && String.fromCharCode(...src.subarray(6, 10)) === 'JFIF') {
    const out = src.slice();
    out[13] = 1; out[14] = d >> 8; out[15] = d & 255; out[16] = d >> 8; out[17] = d & 255;
    return out;
  }
  const app0 = new Uint8Array([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, d >> 8, d & 255, d >> 8, d & 255, 0, 0]);
  return concat([src.subarray(0, 2), app0, src.subarray(2)]);
}

export function jpegDpi(jpeg) {
  const src = jpeg instanceof Uint8Array ? jpeg : new Uint8Array(jpeg);
  if (src[3] !== 0xe0 || src[13] !== 1) return null;
  return (src[14] << 8) | src[15];
}

// ── TIFF ─────────────────────────────────────────────────────────────────────

/** LZW as used by TIFF (MSB-first codes, 9–12 bits, early change). */
export function tiffLzw(data) {
  const out = [];
  let bitBuf = 0, bitCount = 0, codeSize = 9;
  const write = code => {
    bitBuf = (bitBuf << codeSize) | code; bitCount += codeSize;
    while (bitCount >= 8) { out.push((bitBuf >>> (bitCount - 8)) & 255); bitCount -= 8; }
    bitBuf &= (1 << bitCount) - 1;
  };
  const CLEAR = 256, EOI = 257;
  let dict = new Map(), next = 258;
  write(CLEAR);
  let prefix = -1;
  for (let i = 0; i < data.length; i++) {
    const byte = data[i];
    if (prefix < 0) { prefix = byte; continue; }
    const key = prefix * 256 + byte;
    const hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    write(prefix);
    dict.set(key, next++);
    // Same order as libtiff: clear when the table is full, otherwise widen codes.
    if (next >= 4094) { write(CLEAR); dict = new Map(); next = 258; codeSize = 9; } else if (next > (1 << codeSize) - 1 && codeSize < 12) codeSize++;
    prefix = byte;
  }
  if (prefix >= 0) write(prefix);
  next++; // the decoder adds one more entry before reading EOI
  if (next > (1 << codeSize) - 1 && codeSize < 12) codeSize++;
  write(EOI);
  if (bitCount > 0) out.push((bitBuf << (8 - bitCount)) & 255);
  return Uint8Array.from(out);
}

/**
 * Baseline TIFF from RGBA pixels (Uint8ClampedArray, row-major).
 * options: { dpi=300, alpha=false, compression:'lzw'|'none', rowsPerStrip=64 }
 */
export function encodeTiff(rgba, width, height, { dpi = 300, alpha = false, compression = 'lzw', rowsPerStrip = 64 } = {}) {
  const spp = alpha ? 4 : 3;
  const strips = [];
  for (let y0 = 0; y0 < height; y0 += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, height - y0);
    const raw = new Uint8Array(rows * width * spp);
    for (let y = 0; y < rows; y++) for (let x = 0; x < width; x++) {
      const s = ((y0 + y) * width + x) * 4, d = (y * width + x) * spp;
      raw[d] = rgba[s]; raw[d + 1] = rgba[s + 1]; raw[d + 2] = rgba[s + 2];
      if (alpha) raw[d + 3] = rgba[s + 3];
    }
    strips.push(compression === 'lzw' ? tiffLzw(horizontalDifference(raw, width, rows, spp)) : raw);
  }
  const entries = [];
  const add = (tag, type, count, value) => entries.push({ tag, type, count, value });
  const SHORT = 3, LONG = 4, RATIONAL = 5;
  add(256, LONG, 1, width);
  add(257, LONG, 1, height);
  add(258, SHORT, spp, new Array(spp).fill(8));
  add(259, SHORT, 1, compression === 'lzw' ? 5 : 1);
  add(262, SHORT, 1, 2); // RGB
  add(273, LONG, strips.length, null); // StripOffsets (filled below)
  add(277, SHORT, 1, spp);
  add(278, LONG, 1, rowsPerStrip);
  add(279, LONG, strips.length, strips.map(s => s.length));
  add(282, RATIONAL, 1, [Math.round(dpi * 100), 100]);
  add(283, RATIONAL, 1, [Math.round(dpi * 100), 100]);
  add(284, SHORT, 1, 1); // chunky
  add(296, SHORT, 1, 2); // inches
  if (compression === 'lzw') add(317, SHORT, 1, 2); // horizontal predictor
  if (alpha) add(338, SHORT, 1, 2); // unassociated alpha
  entries.sort((a, b) => a.tag - b.tag);

  const ifdSize = 2 + entries.length * 12 + 4;
  // Out-of-line data: arrays longer than 4 bytes and rationals.
  const size = (e) => ({ 3: 2, 4: 4, 5: 8 }[e.type]) * e.count;
  let extraOffset = 8 + ifdSize;
  const extras = [];
  entries.forEach(e => { if (size(e) > 4) { e.offset = extraOffset; extraOffset += size(e) + (size(e) % 2); extras.push(e); } });
  let dataOffset = extraOffset;
  const stripOffsets = strips.map(s => { const o = dataOffset; dataOffset += s.length; return o; });
  entries.find(e => e.tag === 273).value = stripOffsets;

  const out = new Uint8Array(dataOffset);
  const dv = new DataView(out.buffer);
  out.set([0x49, 0x49, 42, 0]); dv.setUint32(4, 8, true); // little-endian, IFD at 8
  dv.setUint16(8, entries.length, true);
  entries.forEach((e, i) => {
    const p = 10 + i * 12;
    dv.setUint16(p, e.tag, true); dv.setUint16(p + 2, e.type, true); dv.setUint32(p + 4, e.count, true);
    const values = Array.isArray(e.value) ? e.value : [e.value];
    const writeValues = (offset) => {
      if (e.type === SHORT) values.forEach((v, k) => dv.setUint16(offset + 2 * k, v, true));
      else if (e.type === LONG) values.forEach((v, k) => dv.setUint32(offset + 4 * k, v, true));
      else if (e.type === RATIONAL) { dv.setUint32(offset, values[0], true); dv.setUint32(offset + 4, values[1], true); }
    };
    if (size(e) > 4) { dv.setUint32(p + 8, e.offset, true); writeValues(e.offset); } else writeValues(p + 8);
  });
  dv.setUint32(10 + entries.length * 12, 0, true);
  strips.forEach((s, i) => out.set(s, stripOffsets[i]));
  return out;
}

function horizontalDifference(raw, width, rows, spp) {
  const out = raw.slice();
  for (let y = 0; y < rows; y++) {
    const row = y * width * spp;
    for (let x = width - 1; x > 0; x--) for (let c = 0; c < spp; c++) {
      const i = row + x * spp + c;
      out[i] = (raw[i] - raw[i - spp]) & 255;
    }
  }
  return out;
}

function concat(parts) {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0; parts.forEach(p => { out.set(p, o); o += p.length; });
  return out;
}

/** Encode a canvas to the requested format with DPI. Returns a Blob. */
export async function canvasToFile(canvas, { format = 'png', dpi = 300, quality = 0.95, transparent = false, tiffCompression = 'lzw' }) {
  if (format === 'tiff') {
    const ctx = canvas.getContext('2d');
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return new Blob([encodeTiff(data, canvas.width, canvas.height, { dpi, alpha: transparent, compression: tiffCompression })], { type: 'image/tiff' });
  }
  let source = canvas;
  if (format === 'jpg') { // JPEG has no transparency: flatten on white
    source = document.createElement('canvas');
    source.width = canvas.width; source.height = canvas.height;
    const c = source.getContext('2d'); c.fillStyle = '#ffffff'; c.fillRect(0, 0, canvas.width, canvas.height); c.drawImage(canvas, 0, 0);
  }
  const type = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const blob = await new Promise((resolve, reject) => source.toBlob(b => (b ? resolve(b) : reject(new Error('The image is too large for this browser.'))), type, quality));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const fixed = format === 'jpg' ? jpegWithDpi(bytes, dpi) : pngWithDpi(bytes, dpi);
  return new Blob([fixed], { type });
}
