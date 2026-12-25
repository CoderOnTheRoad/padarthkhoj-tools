// Structure Image Studio benchmark: figure files and model geometry.
// Image files are checked with readers written here (zlib CRC/inflate for PNG, a separate TIFF
// IFD reader and libtiff-style LZW decoder), not with the encoder's own helpers.
import { Buffer } from 'node:buffer';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

import { encodeTiff, jpegDpi, jpegWithDpi, pngDpi, pngWithDpi } from '../../src/lib/imageEncode.js';
import { exportPixels, normaliseStructure, parseValues, slabCell, SIZE_PRESETS } from '../../src/lib/studioModel.js';
import { arrangeKey, autoBallSize, defaultKeyStyle, drawElementKey, keyItem } from '../../src/lib/elementKey.js';
import { VectorContext } from '../../src/lib/vectorCanvas.js';
import { elementKeyObjects, parseElementList } from '../../src/lib/figureElementKey.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = [], cases = [];
const check = (scope, rule, passed, detail) => rules.push({ scope, rule, status: passed ? 'pass' : 'fail', detail });
const time = (name, fn) => { const t = performance.now(); const r = fn(); cases.push({ case: name, ...r, runtime_ms: +(performance.now() - t).toFixed(3) }); };

// ── Test images ──────────────────────────────────────────────────────────────
const image = (w, h, fill) => { const px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const [r, g, b, a] = fill(x, y); px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a; } return px; };
let seed = 12345; const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const images = [
  { id: 'flat-white-64', w: 64, h: 64, px: image(64, 64, () => [255, 255, 255, 255]) },
  { id: 'gradient-300x200', w: 300, h: 200, px: image(300, 200, (x, y) => [x % 256, y % 256, (x + y) % 256, 255]) },
  { id: 'noise-257x129', w: 257, h: 129, px: image(257, 129, () => [rand() * 256 | 0, rand() * 256 | 0, rand() * 256 | 0, 255]) },
  { id: 'transparent-atoms-160', w: 160, h: 160, px: image(160, 160, (x, y) => { const d = Math.hypot(x - 80, y - 80); return d < 50 ? [200, 30, 30, 255] : d < 52 ? [0, 0, 0, 128] : [0, 0, 0, 0]; }) },
];

// ── Independent readers ──────────────────────────────────────────────────────
function pngChunks(bytes) {
  const out = []; let pos = 8;
  while (pos < bytes.length) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset + pos), len = dv.getUint32(0);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8)), data = bytes.subarray(pos + 8, pos + 8 + len);
    out.push({ type, data, crcOk: dv.getUint32(8 + len) === zlib.crc32(bytes.subarray(pos + 4, pos + 8 + len)) });
    pos += 12 + len;
  }
  return out;
}
function makePng(w, h, px) {
  const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); Buffer.from(data).copy(out, 8); out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(h * (1 + w * 4)); for (let y = 0; y < h; y++) Buffer.from(px.buffer, y * w * 4, w * 4).copy(raw, y * (1 + w * 4) + 1);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
function lzwDecode(bytes) { // libtiff semantics (early change), MSB-first
  let bit = 0, size = 9, table, prev; const out = [];
  const read = () => { let v = 0; for (let i = 0; i < size; i++) { v = (v << 1) | (((bytes[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1); bit++; } return v; };
  const reset = () => { table = []; for (let i = 0; i < 256; i++) table.push([i]); table.push(null, null); size = 9; prev = null; };
  reset();
  for (;;) {
    const code = read();
    if (code === 257) break;
    if (code === 256) { reset(); continue; }
    const entry = code < table.length ? table[code] : code === table.length && prev ? [...prev, prev[0]] : null;
    if (!entry) throw new Error(`bad LZW code ${code}`);
    out.push(...entry); if (prev) table.push([...prev, entry[0]]); prev = entry;
    if (table.length >= (1 << size) - 1 && size < 12) size++;
  }
  return Uint8Array.from(out);
}
function readTiff(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset), le = bytes[0] === 0x49;
  const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
  if (u16(2) !== 42) throw new Error('not a TIFF');
  const ifd = u32(4), n = u16(ifd), tags = {};
  for (let i = 0; i < n; i++) {
    const p = ifd + 2 + i * 12, tag = u16(p), type = u16(p + 2), count = u32(p + 4), sz = { 3: 2, 4: 4, 5: 8 }[type] * count, at = sz > 4 ? u32(p + 8) : p + 8;
    const vals = [];
    for (let k = 0; k < count; k++) vals.push(type === 3 ? u16(at + 2 * k) : type === 4 ? u32(at + 4 * k) : u32(at + 8 * k) / u32(at + 8 * k + 4));
    tags[tag] = vals;
  }
  const w = tags[256][0], h = tags[257][0], spp = tags[277][0], rps = tags[278][0], lzw = tags[259][0] === 5, pred = tags[317]?.[0] === 2;
  const pixels = new Uint8Array(w * h * spp);
  tags[273].forEach((off, s) => {
    let strip = bytes.subarray(off, off + tags[279][s]);
    if (lzw) strip = lzwDecode(strip);
    const rows = Math.min(rps, h - s * rps);
    if (pred) for (let y = 0; y < rows; y++) for (let x = 1; x < w; x++) for (let c = 0; c < spp; c++) { const i = (y * w + x) * spp + c; strip[i] = (strip[i] + strip[i - spp]) & 255; }
    pixels.set(strip.subarray(0, rows * w * spp), s * rps * w * spp);
  });
  return { w, h, spp, tags, pixels };
}

// ── 1. PNG resolution ────────────────────────────────────────────────────────
time('png-dpi', () => {
  const img = images[1], base = makePng(img.w, img.h, img.px), baseIdat = pngChunks(base).find(c => c.type === 'IDAT').data;
  for (const dpi of [72, 150, 300, 600, 1200]) {
    const out = pngWithDpi(base, dpi), chunks = pngChunks(out), phys = chunks.filter(c => c.type === 'pHYs');
    check('PNG', `${dpi} DPI stored`, phys.length === 1 && Math.abs(new DataView(phys[0].data.buffer, phys[0].data.byteOffset).getUint32(0) * 0.0254 - dpi) < 0.02 && phys[0].data[8] === 1, `${phys.length} pHYs chunk(s)`);
    check('PNG', `${dpi} DPI: every chunk CRC valid (zlib)`, chunks.every(c => c.crcOk), chunks.map(c => c.type).join(' '));
    check('PNG', `${dpi} DPI: pixels unchanged`, Buffer.compare(Buffer.from(zlib.inflateSync(chunks.find(c => c.type === 'IDAT').data)), Buffer.from(zlib.inflateSync(baseIdat))) === 0 && pngDpi(out) !== null, 'IDAT inflates to the same rows');
  }
  const twice = pngWithDpi(pngWithDpi(base, 600), 300);
  check('PNG', 're-saving replaces the old resolution', pngChunks(twice).filter(c => c.type === 'pHYs').length === 1 && Math.abs(pngDpi(twice) - 300) < 0.02, `${pngDpi(twice).toFixed(2)} DPI`);
  return { format: 'PNG', images: 1, checks: 16 };
});

// ── 2. JPEG resolution ───────────────────────────────────────────────────────
time('jpeg-dpi', () => {
  const jfif = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  const bare = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0, 4, 0, 0, 0xff, 0xd9]);
  for (const dpi of [72, 300, 600, 1200]) {
    const a = jpegWithDpi(jfif, dpi), b = jpegWithDpi(bare, dpi);
    check('JPEG', `${dpi} DPI in existing JFIF header`, a[13] === 1 && ((a[14] << 8) | a[15]) === dpi && ((a[16] << 8) | a[17]) === dpi && a.length === jfif.length, `unit ${a[13]}, ${(a[14] << 8) | a[15]}×${(a[16] << 8) | a[17]}`);
    check('JPEG', `${dpi} DPI: JFIF header added when missing`, String.fromCharCode(...b.subarray(6, 10)) === 'JFIF' && jpegDpi(b) === dpi && b[b.length - 1] === 0xd9, `${b.length} bytes`);
  }
  return { format: 'JPEG', images: 2, checks: 8 };
});

// ── 3. TIFF (LZW and uncompressed) ───────────────────────────────────────────
for (const img of images) {
  time(`tiff-${img.id}`, () => {
    let ratio = null;
    for (const [compression, alpha] of [['lzw', false], ['lzw', true], ['none', false]]) {
      const tif = encodeTiff(img.px, img.w, img.h, { dpi: 600, alpha, compression }), t = readTiff(tif), spp = alpha ? 4 : 3;
      const label = `${img.id} ${compression}${alpha ? ' +alpha' : ''}`;
      check('TIFF', `${label}: size and samples`, t.w === img.w && t.h === img.h && t.spp === spp && t.tags[258].every(v => v === 8), `${t.w}×${t.h}, ${t.spp} samples`);
      check('TIFF', `${label}: 600 DPI in inches`, t.tags[282][0] === 600 && t.tags[283][0] === 600 && t.tags[296][0] === 2, `${t.tags[282][0]}×${t.tags[283][0]}`);
      let same = true;
      for (let p = 0; p < img.w * img.h && same; p++) for (let c = 0; c < spp; c++) if (t.pixels[p * spp + c] !== img.px[p * 4 + c]) { same = false; break; }
      check('TIFF', `${label}: every pixel decodes exactly`, same, compression === 'lzw' ? 'independent LZW decoder + predictor' : 'raw strips');
      if (compression === 'lzw' && !alpha) ratio = +(img.w * img.h * 3 / tif.length).toFixed(2);
    }
    return { format: 'TIFF', images: 1, checks: 9, lzw_compression_ratio: ratio };
  });
}

// ── 4. Print sizes ───────────────────────────────────────────────────────────
time('print-sizes', () => {
  for (const [key, p] of Object.entries(SIZE_PRESETS)) {
    if (!p.widthCm) continue;
    for (const dpi of [300, 600]) {
      const h = p.aspect ? p.widthCm / p.aspect : p.widthCm * 0.75, px = exportPixels(p.widthCm, h, dpi);
      const expW = Math.round(p.widthCm / 2.54 * dpi), expH = Math.round(h / 2.54 * dpi);
      check('Print size', `${key} at ${dpi} DPI`, px.width === expW && px.height === expH, `${px.width}×${px.height} px (${p.widthCm} cm)`);
    }
  }
  return { format: 'size presets', images: 0, checks: 8 };
});

// ── 5. Surface slabs ─────────────────────────────────────────────────────────
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const det = m => dot([m[0][0], m[1][0], m[2][0]], cross([m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]));
const structs = {
  NaCl: (() => { const a = 5.6402; return normaliseStructure({ mat: [[a, 0, 0], [0, a, 0], [0, 0, a]], atoms: [[0, 0, 0, 'Na'], [0, 0.5, 0.5, 'Na'], [0.5, 0, 0.5, 'Na'], [0.5, 0.5, 0, 'Na'], [0.5, 0.5, 0.5, 'Cl'], [0.5, 0, 0, 'Cl'], [0, 0.5, 0, 'Cl'], [0, 0, 0.5, 'Cl']].map(([fx, fy, fz, el]) => ({ el, fx, fy, fz })) }, 'NaCl'); })(),
  rutile: (() => { const a = 4.594, c = 2.959, u = 0.3053; return normaliseStructure({ mat: [[a, 0, 0], [0, a, 0], [0, 0, c]], atoms: [['Ti', 0, 0, 0], ['Ti', 0.5, 0.5, 0.5], ['O', u, u, 0], ['O', 1 - u, 1 - u, 0], ['O', 0.5 + u, 0.5 - u, 0.5], ['O', 0.5 - u, 0.5 + u, 0.5]].map(([el, fx, fy, fz]) => ({ el, fx, fy, fz })) }, 'rutile'); })(),
  hexagonal: (() => { const a = 3.25, c = 5.21, g = 120 * Math.PI / 180; return normaliseStructure({ mat: [[a, a * Math.cos(g), 0], [0, a * Math.sin(g), 0], [0, 0, c]], atoms: [['Zn', 1 / 3, 2 / 3, 0], ['Zn', 2 / 3, 1 / 3, 0.5], ['O', 1 / 3, 2 / 3, 0.382], ['O', 2 / 3, 1 / 3, 0.882]].map(([el, fx, fy, fz]) => ({ el, fx, fy, fz })) }, 'ZnO'); })(),
};
time('slabs', () => {
  let n = 0;
  for (const [name, s] of Object.entries(structs)) {
    for (const hkl of [[1, 0, 0], [1, 1, 0], [1, 1, 1], [2, 1, 1], [0, 0, 1]]) {
      const sl = slabCell(s, hkl), col = k => [0, 1, 2].map(r => sl.mat[r][k]), nrm = sl.slab.normal;
      const label = `${name} (${hkl.join(' ')})`;
      check('Slab', `${label}: same volume and atom count as bulk`, Math.abs(Math.abs(det(sl.mat)) - Math.abs(det(s.mat))) < 1e-6 && sl.atoms.length === s.atoms.length, `${sl.atoms.length} atoms`);
      check('Slab', `${label}: surface vectors lie in the plane`, Math.abs(dot(col(0), nrm)) < 1e-9 && Math.abs(dot(col(1), nrm)) < 1e-9, 'a·n = b·n = 0');
      // Independent layer spacing: d = 1 / |h a* + k b* + l c*|
      const inv = (() => { const m = s.mat, d = det(m), c0 = [m[0][0], m[1][0], m[2][0]], c1 = [m[0][1], m[1][1], m[2][1]], c2 = [m[0][2], m[1][2], m[2][2]]; return [cross(c1, c2), cross(c2, c0), cross(c0, c1)].map(v => v.map(x => x / d)); })();
      const g = [0, 1, 2].map(k => hkl[0] * inv[0][k] + hkl[1] * inv[1][k] + hkl[2] * inv[2][k]), dHkl = 1 / Math.hypot(...g);
      check('Slab', `${label}: stacking height and layer spacing equal d(hkl)`, Math.abs(Math.abs(dot(col(2), nrm)) - dHkl) < 1e-9 && Math.abs(sl.slab.layerSpacing - dHkl) < 1e-9, `d = ${dHkl.toFixed(5)} Å, c·n = ${Math.abs(dot(col(2), nrm)).toFixed(5)} Å`);
      n++;
    }
  }
  return { format: 'slab cells', images: 0, checks: n * 3 };
});

// ── 6. Values files ──────────────────────────────────────────────────────────
time('values-files', () => {
  const acf = `    #         X           Y           Z       CHARGE      MIN DIST   ATOMIC VOL\n -----\n    1    0.0    0.0    0.0    10.2100     1.0500    12.3000\n    2    2.3    2.3    1.48    6.9000     0.9000    14.1000\n -----\n    VACUUM CHARGE:  0.0000\n    NUMBER OF ELECTRONS:  40.0000`;
  const cases2 = [
    ['Bader ACF.dat uses the CHARGE column', acf, 2, [10.21, 6.9]],
    ['plain column', '1.5\n-0.7\n0.2', 3, [1.5, -0.7, 0.2]],
    ['word heading does not shift values', 'charge\n1.5\n-0.7', 2, [1.5, -0.7]],
    ['# heading and comments skipped', '# Bader charge (e)\n1.5\n% note\n-0.7', 2, [1.5, -0.7]],
    ['atom number + value', '2 -0.7\n1 1.5', 2, [1.5, -0.7]],
    ['atom number + element + value', '1 Ti 1.5\n2 O -0.7', 2, [1.5, -0.7]],
    ['comma separated', '1,1.5\n2,-0.7', 2, [1.5, -0.7]],
    ['missing atoms stay empty', '1 1.5\n3 0.2', 3, [1.5, NaN, 0.2]],
  ];
  for (const [rule, text, count, exp] of cases2) {
    const got = [...parseValues(text, count)];
    check('Values file', rule, got.length === exp.length && got.every((v, i) => (Number.isNaN(exp[i]) ? Number.isNaN(v) : Math.abs(v - exp[i]) < 1e-12)), JSON.stringify(got));
  }
  let rejected = false; try { parseValues('no numbers here', 2); } catch { rejected = true; }
  check('Values file', 'file without numbers is rejected', rejected, 'error shown to the user');
  return { format: 'values files', images: 0, checks: 9 };
});

// Element key (ball + symbol boxes): same look at any export size, tidy group, every box placed alone.
{
  const items = ['C', 'N', 'H', 'Fe'].map(el => keyItem(el)), style = defaultKeyStyle();
  const draw = (w, h) => { const vc = new VectorContext(w, h); const hits = drawElementKey(vc, { x: 0, y: 0, w, h }, { items, style }, { colourOf: () => '#909090', radiusOf: () => 14, finish: 'glossy', outline: null, fontStack: 'Arial' }); return hits.map(b => [b.x0 / w, b.y0 / h, b.x1 / w, b.y1 / h]); };
  arrangeKey(items, style, 4 / 3, () => 14);
  const a = draw(1000, 750), b = draw(3543, 2657.25);
  const dev = Math.max(...a.flatMap((box, i) => box.map((v, k) => Math.abs(v - b[i][k]))));
  check('Element key', 'boxes keep their place and size relative to the picture at 1000 px and at 3543 px (30 cm at 300 DPI)', dev < 1e-3, `largest difference ${dev.toExponential(2)} of the frame`);
  const row = a.every((box, i) => !i || box[0] > a[i - 1][2]);
  check('Element key', 'arranged as a row: boxes left to right without overlapping', row);
  arrangeKey(items, { ...style, layout: 'column', corner: 'tr' }, 4 / 3, () => 14);
  const c = draw(1000, 750), col = c.every((box, i) => !i || box[1] > c[i - 1][3]) && c.every(box => box[2] <= 1);
  check('Element key', 'arranged as a column in the top-right corner: top to bottom, inside the frame, no overlap', col);
  check('Element key', 'ball size follows the atoms: radius in Å × px per Å, the same fraction of the frame at any size', Math.abs(autoBallSize(0.66, 52, 1200) * 1200 / 1000 - 0.66 * 52) < 1e-9 && autoBallSize(0.66, 104, 2400) === autoBallSize(0.66, 52, 1200));
}
// Element key reused in the Figure Maker: one group of atom balls + symbols, coloured like the structure tools.
{
  const els = parseElementList('fe n c O xx'), [g] = elementKeyObjects(els, { layout: 'row' }), [gc] = elementKeyObjects(els, { layout: 'column' });
  const balls = g.children.filter(o => o.kind === 'atom'), texts = g.children.filter(o => o.type === 'text');
  check('Element key', 'Figure Maker key: known elements only (Fe N C O), one ball + one symbol each, as one group', els.join(' ') === 'Fe N C O' && g.type === 'group' && balls.length === 4 && texts.map(t => t.text).join(' ') === 'Fe N C O');
  const rowOk = balls.every((b, i) => !i || b.x > texts[i - 1].x), colOk = gc.children.filter(o => o.kind === 'atom').every((b, i, L) => !i || (b.y > L[i - 1].y && b.x === L[0].x));
  check('Element key', 'Figure Maker key: a row goes left to right, a column top to bottom on one line', rowOk && colOk);
}
const passed = rules.filter(r => r.status === 'pass').length;
const report = {
  schemaVersion: 1,
  benchmarkType: 'Structure Image Studio — figure files (PNG/JPEG/TIFF), print sizes, surface slabs and values files',
  scopeNote: 'WebGL rendering itself needs a browser and is not part of this headless suite; it is checked separately in browser tests during development.',
  environment: { timestampUtc: new Date().toISOString(), node: process.version, platform: process.platform, architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? 'unavailable' },
  summary: { images: images.length, imageFormats: 3, slabCells: 15, rules: rules.length, passed, failed: rules.length - passed },
  rules, cases,
};
const keys = [...new Set(cases.flatMap(c => Object.keys(c)))];
const csv = [keys, ...cases.map(c => keys.map(k => c[k]))].map(row => row.map(v => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',')).join('\n') + '\n';
const results = path.join(root, 'results');
await mkdir(results, { recursive: true });
await Promise.all([writeFile(path.join(results, 'latest-image-export.json'), JSON.stringify(report, null, 2) + '\n'), writeFile(path.join(results, 'latest-image-export-cases.csv'), csv)]);
console.log(`Structure Image Studio benchmark: ${passed}/${rules.length} rules passed (3 image formats, 15 slab cells, 9 values-file cases).`);
if (passed !== rules.length) process.exitCode = 1;
