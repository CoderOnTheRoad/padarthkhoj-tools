import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, encodeTiff, jpegDpi, jpegWithDpi, pngDpi, pngWithDpi, tiffLzw } from '../src/lib/imageEncode.js';

// Minimal TIFF-LZW decoder with libtiff semantics, used only to check the encoder.
function lzwDecode(bytes) {
  let bit = 0, codeSize = 9;
  const read = () => {
    let v = 0;
    for (let i = 0; i < codeSize; i++) { const byte = bytes[(bit >> 3)] ?? 0; v = (v << 1) | ((byte >> (7 - (bit & 7))) & 1); bit++; }
    return v;
  };
  const out = [];
  let table, prev = null;
  const reset = () => { table = []; for (let i = 0; i < 256; i++) table.push([i]); table.push(null, null); codeSize = 9; prev = null; };
  reset();
  for (;;) {
    const code = read();
    if (code === 257) break;
    if (code === 256) { reset(); continue; }
    let entry;
    if (code < table.length) entry = table[code];
    else if (code === table.length && prev) entry = [...prev, prev[0]];
    else throw new Error(`bad code ${code}`);
    out.push(...entry);
    if (prev) table.push([...prev, entry[0]]);
    prev = entry;
    if (table.length >= (1 << codeSize) - 1 && codeSize < 12) codeSize++;
  }
  return Uint8Array.from(out);
}

test('TIFF LZW round-trips through a libtiff-style decoder', () => {
  const data = new Uint8Array(50000);
  for (let i = 0; i < data.length; i++) data[i] = i % 7 === 0 ? (i * 31) & 255 : (i >> 6) & 255;
  for (let i = 0; i < 3000; i++) data[(i * 7919) % data.length] = (i * 13) & 255; // noise forces table resets
  assert.deepEqual(lzwDecode(tiffLzw(data)), data);
});

test('TIFF header, size and resolution tags', () => {
  const w = 5, h = 3, rgba = new Uint8ClampedArray(w * h * 4).fill(200);
  const tif = encodeTiff(rgba, w, h, { dpi: 600, compression: 'none' });
  const dv = new DataView(tif.buffer);
  assert.equal(String.fromCharCode(tif[0], tif[1]), 'II');
  assert.equal(dv.getUint16(2, true), 42);
  const ifd = dv.getUint32(4, true), n = dv.getUint16(ifd, true);
  const tags = {};
  for (let i = 0; i < n; i++) { const p = ifd + 2 + i * 12; tags[dv.getUint16(p, true)] = p; }
  assert.equal(dv.getUint32(tags[256] + 8, true), 5);
  assert.equal(dv.getUint32(tags[257] + 8, true), 3);
  const xres = dv.getUint32(tags[282] + 8, true);
  assert.equal(dv.getUint32(xres, true) / dv.getUint32(xres + 4, true), 600);
});

test('PNG and JPEG carry the requested DPI', () => {
  // Smallest valid PNG skeleton: signature + IHDR + IEND (CRC-correct).
  const chunk = (type, data) => {
    const body = new Uint8Array(4 + data.length); body.set([...type].map(c => c.charCodeAt(0))); body.set(data, 4);
    const out = new Uint8Array(12 + data.length); const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length); out.set(body, 4); dv.setUint32(8 + data.length, crc32(body)); return out;
  };
  const ihdr = new Uint8Array(13); new DataView(ihdr.buffer).setUint32(0, 1); new DataView(ihdr.buffer).setUint32(4, 1); ihdr[8] = 8; ihdr[9] = 6;
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', ihdr), ...chunk('IEND', new Uint8Array(0))]);
  const out = pngWithDpi(png, 600);
  assert.ok(Math.abs(pngDpi(out) - 600) < 0.1);
  assert.ok(Math.abs(pngDpi(pngWithDpi(out, 300)) - 300) < 0.1); // replaced, not duplicated
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  assert.equal(jpegDpi(jpegWithDpi(jpeg, 1200)), 1200);
});
